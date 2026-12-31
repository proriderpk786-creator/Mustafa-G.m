import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyAuthToken, type UserRole } from './auth.ts';
import { db } from './db.ts';
import { createLiveGeminiSession, sanitizePakistaniUrdu, type AiPersona } from './gemini.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  role: UserRole;
  isAlive: boolean;
  connectedAt: number;
  lastSeenAt: number;
}

type DispatchAckHandler = (partnerId: string, dispatchId: string, bookingId: string, ackSource: 'ws' | 'http') => void;
let dispatchAckHandler: DispatchAckHandler | null = null;

export function setDispatchAckHandler(handler: DispatchAckHandler) {
  dispatchAckHandler = handler;
}

export function getWsHealthMetrics() {
  const uniquePartners = new Set<string>();
  const uniquePassengers = new Set<string>();
  const uniqueAdmins = new Set<string>();
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    if (c.role === 'partner') uniquePartners.add(c.userId);
    else if (c.role === 'passenger') uniquePassengers.add(c.userId);
    else if (c.role === 'admin') uniqueAdmins.add(c.userId);
  }
  return {
    totalSockets: clients.size,
    onlinePartnersConnected: uniquePartners.size,
    onlinePassengersConnected: uniquePassengers.size,
    onlineAdminsConnected: uniqueAdmins.size,
    heartbeatIntervalMs: 25_000,
  };
}

export function isPartnerSocketOpen(userId: string): boolean {
  const userSet = clientsByUser.get(userIndexKey('partner', userId));
  if (!userSet) return false;
  for (const c of userSet) {
    if (c.ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

export function getConnectedPartnerIds(): string[] {
  const partnerSockets = clientsByRole.get('partner');
  if (!partnerSockets || partnerSockets.size === 0) return [];
  const ids = new Set<string>();
  for (const c of partnerSockets) {
    if (c.ws.readyState === WebSocket.OPEN && c.userId) {
      ids.add(c.userId);
    }
  }
  return Array.from(ids);
}

const clients = new Set<ConnectedClient>();
const clientsByUser = new Map<string, Set<ConnectedClient>>();
const clientsByRole = new Map<UserRole, Set<ConnectedClient>>([
  ['passenger', new Set()],
  ['partner', new Set()],
  ['admin', new Set()],
]);
const activeCallBookingByUser = new Map<string, string>();
const lastLocationWriteAt = new Map<string, number>();
const lastPublicRadarBroadcastAt = new Map<string, number>();

const MAX_SOCKETS_PER_USER = 5;
const MAX_WS_BUFFERED_BYTES = 512 * 1024;
const LOCATION_DB_THROTTLE_MS = 2_500;
const PUBLIC_RADAR_THROTTLE_MS = 5_000;

function userIndexKey(role: UserRole, userId: string): string {
  return `${role}:${userId}`;
}

function safeWsSend(ws: WebSocket, payload: string): boolean {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) return false;
  try {
    ws.send(payload);
    return true;
  } catch {
    return false;
  }
}

function registerClient(client: ConnectedClient) {
  const key = userIndexKey(client.role, client.userId);
  let userSet = clientsByUser.get(key);
  if (!userSet) {
    userSet = new Set<ConnectedClient>();
    clientsByUser.set(key, userSet);
  }
  // Evict oldest stale socket if user exceeds per-account socket cap
  if (userSet.size >= MAX_SOCKETS_PER_USER) {
    const oldest = userSet.values().next().value as ConnectedClient | undefined;
    if (oldest) {
      unregisterClient(oldest);
      try {
        oldest.ws.close(4008, 'Replaced by newer session');
      } catch {
        // ignore
      }
    }
  }
  clients.add(client);
  userSet.add(client);
  clientsByRole.get(client.role)?.add(client);
}

function unregisterClient(client: ConnectedClient) {
  clients.delete(client);
  const key = userIndexKey(client.role, client.userId);
  const userSet = clientsByUser.get(key);
  if (userSet) {
    userSet.delete(client);
    if (userSet.size === 0) {
      clientsByUser.delete(key);
      if (activeCallBookingByUser.has(client.userId)) {
        activeCallBookingByUser.delete(client.userId);
      }
      lastLocationWriteAt.delete(key);
      lastPublicRadarBroadcastAt.delete(client.userId);
    }
  }
  clientsByRole.get(client.role)?.delete(client);
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const DEVA_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'अः': 'ah',
  'ऑ': 'o', 'ऍ': 'e',
};
const DEVA_MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
  'ं': 'n', 'ँ': 'n', 'ः': 'h',
};
const DEVA_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'q', 'ख़': 'kh',
  'ग़': 'gh', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
};
const DEVA_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

function sanitizeNoDevanagari(text: string): string {
  if (!text || !DEVANAGARI_RE.test(text)) return text;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    if (code < 0x0900 || code > 0x097f) {
      out += ch;
      continue;
    }
    if (ch === '।') {
      out += '. ';
      continue;
    }
    if (ch === '॥') {
      out += '. ';
      continue;
    }
    if (DEVA_DIGITS[ch]) {
      out += DEVA_DIGITS[ch];
      continue;
    }
    if (DEVA_VOWELS[ch]) {
      out += DEVA_VOWELS[ch];
      continue;
    }
    const next = text[i + 1] || '';
    const withNukta = next === '़' ? ch + next : ch;
    if (DEVA_CONSONANTS[withNukta]) {
      if (next === '़') i++;
      out += DEVA_CONSONANTS[withNukta];
      const after = text[i + 1] || '';
      if (after === '्') {
        i++;
      } else if (DEVA_MATRAS[after]) {
        out += DEVA_MATRAS[after];
        i++;
      } else if (after && after !== ' ' && DEVANAGARI_RE.test(after) && !['ं', 'ँ', 'ः', '।', '॥'].includes(after)) {
        out += 'a';
      }
      continue;
    }
    if (DEVA_MATRAS[ch]) {
      out += DEVA_MATRAS[ch];
      continue;
    }
  }
  return out.replace(/[\u0900-\u097F]/g, '').replace(/\s{2,}/g, ' ');
}

function haversineKmWs(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface ComputedMapViewport {
  centerLat: number;
  centerLng: number;
  zoom: number;
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
  distanceKm: number;
}

export function computeRecommendedMapViewport(
  latA?: number | null,
  lngA?: number | null,
  latB?: number | null,
  lngB?: number | null
): ComputedMapViewport | null {
  const aLat = Number(latA);
  const aLng = Number(lngA);
  const bLat = Number(latB);
  const bLng = Number(lngB);
  if (
    !Number.isFinite(aLat) ||
    !Number.isFinite(aLng) ||
    !Number.isFinite(bLat) ||
    !Number.isFinite(bLng) ||
    (Math.abs(aLat) < 0.001 && Math.abs(aLng) < 0.001) ||
    (Math.abs(bLat) < 0.001 && Math.abs(bLng) < 0.001)
  ) {
    return null;
  }

  const minLat = Math.min(aLat, bLat);
  const maxLat = Math.max(aLat, bLat);
  const minLng = Math.min(aLng, bLng);
  const maxLng = Math.max(aLng, bLng);
  const latPad = Math.max(0.0025, (maxLat - minLat) * 0.18);
  const lngPad = Math.max(0.0025, (maxLng - minLng) * 0.18);
  const distanceKm = Math.round(haversineKmWs(aLat, aLng, bLat, bLng) * 100) / 100;

  let zoom = 14;
  if (distanceKm < 0.35) zoom = 16;
  else if (distanceKm < 1.0) zoom = 15;
  else if (distanceKm < 2.8) zoom = 14;
  else if (distanceKm < 6.5) zoom = 13;
  else if (distanceKm < 14.0) zoom = 12;
  else if (distanceKm < 32.0) zoom = 11;
  else zoom = 10;

  return {
    centerLat: Number(((minLat + maxLat) / 2).toFixed(6)),
    centerLng: Number(((minLng + maxLng) / 2).toFixed(6)),
    zoom,
    swLat: Number((minLat - latPad).toFixed(6)),
    swLng: Number((minLng - lngPad).toFixed(6)),
    neLat: Number((maxLat + latPad).toFixed(6)),
    neLng: Number((maxLng + lngPad).toFixed(6)),
    distanceKm,
  };
}

function isPartnerBusyInDb(partnerId: string, excludeBookingId?: string): boolean {
  const row = excludeBookingId
    ? db
        .prepare(
          `SELECT 1 FROM bookings
           WHERE partner_id = ? AND id != ?
             AND (
               (booking_mode = 'go_now' AND status IN ('confirmed', 'on_the_way', 'arrived', 'started') AND datetime(created_at) > datetime('now', '-6 hours'))
               OR (booking_mode != 'go_now' AND status IN ('on_the_way', 'arrived', 'started'))
             )
           LIMIT 1`
        )
        .get(partnerId, excludeBookingId)
    : db
        .prepare(
          `SELECT 1 FROM bookings
           WHERE partner_id = ?
             AND (
               (booking_mode = 'go_now' AND status IN ('confirmed', 'on_the_way', 'arrived', 'started') AND datetime(created_at) > datetime('now', '-6 hours'))
               OR (booking_mode != 'go_now' AND status IN ('on_the_way', 'arrived', 'started'))
             )
           LIMIT 1`
        )
        .get(partnerId);
  return Boolean(row);
}

const FLEET_ALIAS_MAP: Record<string, string> = {
  'fleet-economy': 'fleet-economy',
  economy: 'fleet-economy',
  'fleet-comfort': 'fleet-comfort',
  comfort: 'fleet-comfort',
  'fleet-comfort-plus': 'fleet-comfort-plus',
  'comfort-plus': 'fleet-comfort-plus',
  comfort_plus: 'fleet-comfort-plus',
  comfortplus: 'fleet-comfort-plus',
  'fleet-sedan': 'fleet-sedan',
  sedan: 'fleet-sedan',
  'fleet-suv': 'fleet-suv',
  suv: 'fleet-suv',
  'fleet-premium': 'fleet-premium',
  premium: 'fleet-premium',
  'fleet-luxury': 'fleet-luxury',
  luxury: 'fleet-luxury',
  'fleet-van-7': 'fleet-van-7',
  'van-7': 'fleet-van-7',
  van_7: 'fleet-van-7',
  van7: 'fleet-van-7',
  'fleet-van-12': 'fleet-van-12',
  'van-12': 'fleet-van-12',
  van_12: 'fleet-van-12',
  van12: 'fleet-van-12',
  hiace: 'fleet-van-12',
  'fleet-van-15': 'fleet-van-15',
  'van-15': 'fleet-van-15',
  van_15: 'fleet-van-15',
  van15: 'fleet-van-15',
  'fleet-coaster': 'fleet-coaster',
  coaster: 'fleet-coaster',
  'fleet-bike': 'fleet-bike',
  bike: 'fleet-bike',
  moto: 'fleet-bike',
  motorcycle: 'fleet-bike',
  'fleet-rickshaw': 'fleet-rickshaw',
  rickshaw: 'fleet-rickshaw',
};

function matchFleetString(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (FLEET_ALIAS_MAP[s]) return FLEET_ALIAS_MAP[s];
  if (/comfort[\s_-]*plus|کمفرٹ\s*پلس/.test(s)) return 'fleet-comfort-plus';
  if (/15[\s_-]*seater|van[\s_-]*15|grand\s*cabin/.test(s)) return 'fleet-van-15';
  if (/12[\s_-]*seater|van[\s_-]*12|hiace/.test(s)) return 'fleet-van-12';
  if (/7[\s_-]*seater|van[\s_-]*7|\bapv\b|\bevery\b/.test(s)) return 'fleet-van-7';
  if (/coaster|28[\s_-]*seater|کوسٹر/.test(s)) return 'fleet-coaster';
  if (/rickshaw|chingchi|auto[\s_-]*rickshaw|3-wheel|رکشہ/.test(s)) return 'fleet-rickshaw';
  if (/\bbike\b|motorcycle|\bmoto\b|2-wheel|honda\s*70|cd\s*70|cg\s*125|ybr|موٹر\s*سائیکل/.test(s)) {
    return 'fleet-bike';
  }
  if (/luxury|لگژری/.test(s)) return 'fleet-luxury';
  if (/premium|پریمیم/.test(s)) return 'fleet-premium';
  if (/\bsuv\b|ایس\s*یو\s*وی|sportage|tucson|fortuner|br-v/.test(s)) return 'fleet-suv';
  if (/comfort|کمفرٹ/.test(s)) return 'fleet-comfort';
  if (/sedan|سیڈان/.test(s)) return 'fleet-sedan';
  if (/economy|اکانومی/.test(s)) return 'fleet-economy';
  return '';
}

export function enforceVehicleTierConstraints(
  categoryId?: string | null,
  vehicleLabel?: string | null
): string {
  const rawText = `${String(categoryId || '')} ${String(vehicleLabel || '')}`.toLowerCase();
  if (/\b(cd\s*70|cd70|cg\s*125|cg125|pridor|ybr|gs\s*150|cb\s*150|motorcycle|motor\s*bike|bike|scooter)\b|موٹر\s*سائیکل|بائیک/.test(rawText)) {
    return 'fleet-bike';
  }
  if (/\b(rickshaw|chingchi|qingqi|auto\s*rickshaw|tuk[\s-]*tuk|three[\s-]*wheel)\b|رکشہ/.test(rawText)) {
    return 'fleet-rickshaw';
  }
  if (/mehran|مہران|alto|آلٹو|mira|wagon\s*r|wagonr|cuore|santro|khyber|dayz|move|n[\s-]*one/.test(rawText)) {
    return 'fleet-economy';
  }
  if (/cultus|کلٹس/.test(rawText)) {
    const yrMatch = rawText.match(/\b(19\d{2}|20[0-3]\d)\b/);
    if (yrMatch && Number(yrMatch[1]) < 2015) return 'fleet-economy';
    return 'fleet-comfort';
  }
  const ccMatch = rawText.match(/\b(\d{3,4})\s*cc\b/);
  if (ccMatch) {
    const cc = Number(ccMatch[1]);
    if (cc > 1800) return 'fleet-premium';
    if (cc > 1300) return 'fleet-comfort-plus';
    if (cc > 1000) return 'fleet-comfort';
    if (cc >= 500) return 'fleet-economy';
  }
  const fromId = categoryId ? matchFleetString(String(categoryId)) : '';
  const fromLabel = vehicleLabel ? matchFleetString(String(vehicleLabel)) : '';
  return fromId || fromLabel;
}

export function normalizeFleetCategoryId(categoryId?: string | null, vehicleLabel?: string | null): string {
  return enforceVehicleTierConstraints(categoryId, vehicleLabel);
}

export function isSameFleetCategory(
  catA?: string | null,
  labelA?: string | null,
  catB?: string | null,
  labelB?: string | null
): boolean {
  const a = normalizeFleetCategoryId(catA, labelA);
  const b = normalizeFleetCategoryId(catB, labelB);
  return Boolean(a && b && a === b);
}

export function isMonthlyPickAndDropRide(
  bookingMode?: string | null,
  serviceType?: string | null
): boolean {
  const mode = String(bookingMode || '').trim().toLowerCase();
  const service = String(serviceType || '').trim().toLowerCase();
  return mode === 'schedule' && service === 'pick_and_drop';
}

export interface ServerRideEligibilityParams {
  bookingMode?: string | null;
  serviceType?: string | null;
  rideCategoryId?: string | null;
  rideCategoryName?: string | null;
  partnerCategoryId?: string | null;
  partnerVehicleName?: string | null;
  allowUncategorizedForOpenPickAndDrop?: boolean;
  partnerAcceptLowerCategories?: boolean;
}

const SERVER_TIER_RANKS: Record<string, number> = {
  'fleet-economy': 1,
  'fleet-bike': 1,
  'fleet-rickshaw': 1,
  'fleet-comfort': 2,
  'fleet-comfort-plus': 3,
  'fleet-sedan': 4,
  'fleet-suv': 5,
  'fleet-premium': 6,
  'fleet-luxury': 7,
  'fleet-van-7': 3,
  'fleet-van-12': 4,
  'fleet-van-15': 4,
  'fleet-coaster': 5,
};

export function isRideEligibleForPartner(params: ServerRideEligibilityParams): boolean {
  const partnerCat = normalizeFleetCategoryId(params.partnerCategoryId, params.partnerVehicleName);
  const rideCat = normalizeFleetCategoryId(params.rideCategoryId, params.rideCategoryName);

  if (isMonthlyPickAndDropRide(params.bookingMode, params.serviceType)) {
    if (partnerCat === 'fleet-bike' || partnerCat === 'fleet-rickshaw') {
      return false;
    }
    if (!partnerCat) {
      return Boolean(params.allowUncategorizedForOpenPickAndDrop);
    }
    return true;
  }

  if (
    isSameFleetCategory(
      params.partnerCategoryId,
      params.partnerVehicleName,
      params.rideCategoryId,
      params.rideCategoryName
    )
  ) {
    return true;
  }

  if (params.partnerAcceptLowerCategories && partnerCat && rideCat) {
    const pRank = SERVER_TIER_RANKS[partnerCat] || 1;
    const rRank = SERVER_TIER_RANKS[rideCat] || 1;
    if (pRank > rRank) {
      return true;
    }
  }

  return false;
}

export const DRIVER_STARTING_RATING = 2.5;
export const DRIVER_RATING_PRIOR_WEIGHT = 8;

export function computeOrganicDriverRating(
  ratingCount?: number | null,
  ratingSum?: number | null
): number {
  const count = Math.max(0, Number(ratingCount) || 0);
  const sum = Math.max(0, Number(ratingSum) || 0);
  if (count === 0) return DRIVER_STARTING_RATING;
  const raw =
    (DRIVER_STARTING_RATING * DRIVER_RATING_PRIOR_WEIGHT + sum) /
    (DRIVER_RATING_PRIOR_WEIGHT + count);
  const clamped = Math.max(1.0, Math.min(5.0, raw));
  return Math.round(clamped * 10) / 10;
}

export type CaptainTierId = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface CaptainTierInfo {
  tier: CaptainTierId;
  priorityRank: 1 | 2 | 3 | 4;
  progressPct: number;
}

export function computeCaptainTier(completedTrips: number, avgRating: number | null): CaptainTierInfo {
  const trips = Math.max(0, Number(completedTrips) || 0);
  const rating =
    avgRating !== null && avgRating !== undefined && Number.isFinite(Number(avgRating)) && Number(avgRating) > 0
      ? Number(avgRating)
      : DRIVER_STARTING_RATING;
  const tripScore = Math.min(60, trips * 1.2);
  const ratingScore = Math.max(0, Math.min(40, ((rating - DRIVER_STARTING_RATING) / 2.5) * 40));
  const progressPct = Math.max(8, Math.min(100, Math.round(tripScore + ratingScore)));

  if (progressPct >= 85) {
    return { tier: 'platinum', priorityRank: 4, progressPct };
  }
  if (progressPct >= 60) {
    return { tier: 'gold', priorityRank: 3, progressPct };
  }
  if (progressPct >= 30) {
    return { tier: 'silver', priorityRank: 2, progressPct };
  }
  return { tier: 'bronze', priorityRank: 1, progressPct };
}

export interface ServerSeatPricingBreakdown {
  seats: number;
  multiplier: number;
  discountPct: number;
}

export function computeSeatFareMultiplier(seatsRequested?: number | null): ServerSeatPricingBreakdown {
  const seats = Math.max(1, Math.min(28, Math.round(Number(seatsRequested) || 1)));
  if (seats >= 3) {
    return {
      seats,
      multiplier: Number((seats * 0.95).toFixed(4)),
      discountPct: 5,
    };
  }
  return {
    seats,
    multiplier: seats,
    discountPct: 0,
  };
}

export function attachWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const liveWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  // 25s heartbeat sweeper cleans up dead 4G mobile sockets so RAM & file descriptors stay rock-solid
  const HEARTBEAT_INTERVAL_MS = 25_000;
  const heartbeatTimer = setInterval(() => {
    const nowMs = Date.now();
    for (const c of clients) {
      const staleBySilence = nowMs - c.lastSeenAt > HEARTBEAT_INTERVAL_MS * 2 + 10_000;
      if ((!c.isAlive && staleBySilence) || c.ws.readyState !== WebSocket.OPEN) {
        unregisterClient(c);
        try {
          c.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      c.isAlive = false;
      try {
        c.ws.ping();
      } catch {
        unregisterClient(c);
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (url.pathname === '/live') {
      liveWss.handleUpgrade(req, socket, head, (ws) => {
        liveWss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token');
    const payload = token ? verifyAuthToken(token) : null;

    if (!payload) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const nowConnected = Date.now();
    const client: ConnectedClient = {
      ws,
      userId: payload.sub,
      role: payload.role,
      isAlive: true,
      connectedAt: nowConnected,
      lastSeenAt: nowConnected,
    };
    registerClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
      client.lastSeenAt = Date.now();
    });

    ws.on('error', () => {
      unregisterClient(client);
    });

    safeWsSend(
      ws,
      JSON.stringify({
        event: 'ws:connected',
        data: {
          userId: payload.sub,
          role: payload.role,
          serverTime: Date.now(),
          heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
        },
      })
    );

    ws.on('message', (raw) => {
      client.isAlive = true;
      client.lastSeenAt = Date.now();
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; data?: Record<string, unknown> };
        if (msg.event === 'ws:ping') {
          safeWsSend(
            ws,
            JSON.stringify({
              event: 'ws:pong',
              data: {
                ts: typeof msg.data?.ts === 'number' ? msg.data.ts : Date.now(),
                serverTime: Date.now(),
              },
            })
          );
          return;
        }
        if (msg.event === 'dispatch:ack' && client.role === 'partner' && msg.data) {
          const dispatchId = typeof msg.data.dispatchId === 'string' ? msg.data.dispatchId.trim().slice(0, 80) : '';
          const bookingId = typeof msg.data.bookingId === 'string' ? msg.data.bookingId.trim().slice(0, 80) : '';
          if (bookingId && dispatchAckHandler) {
            dispatchAckHandler(client.userId, dispatchId, bookingId, 'ws');
          }
          safeWsSend(
            ws,
            JSON.stringify({
              event: 'dispatch:ack_ok',
              data: { dispatchId, bookingId, serverTime: Date.now() },
            })
          );
          return;
        }
        if (msg.event === 'partner:location' && client.role === 'partner' && msg.data) {
          const locKey = userIndexKey('partner', client.userId);
          const nowMs = Date.now();
          if (nowMs - (lastLocationWriteAt.get(locKey) || 0) < LOCATION_DB_THROTTLE_MS) {
            return;
          }
          lastLocationWriteAt.set(locKey, nowMs);

          const lat = Number(msg.data.lat);
          const lng = Number(msg.data.lng);
          if (
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            Math.abs(lat) <= 90 &&
            Math.abs(lng) <= 180 &&
            (Math.abs(lat) >= 0.001 || Math.abs(lng) >= 0.001)
          ) {
            const partner = db
              .prepare('SELECT verification_status, is_online, vehicle_category_id, vehicle_name FROM partner_profiles WHERE user_id = ?')
              .get(client.userId) as
              | { verification_status: string; is_online: number; vehicle_category_id: string | null; vehicle_name: string | null }
              | undefined;
            if (partner && !['rejected', 'suspended'].includes(String(partner.verification_status || '').toLowerCase())) {
              db.prepare(
                'UPDATE partner_profiles SET current_lat = ?, current_lng = ?, last_location_at = datetime(\'now\') WHERE user_id = ?'
              ).run(lat, lng, client.userId);

              db.prepare(
                `UPDATE bookings SET partner_lat = ?, partner_lng = ?, updated_at = datetime('now')
                 WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
              ).run(lat, lng, client.userId);

              const activeTrips = db
                .prepare(
                  `SELECT id, passenger_id, pickup_lat, pickup_lng, passenger_lat_live, passenger_lng_live
                   FROM bookings
                   WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
                )
                .all(client.userId) as Array<{
                id: string;
                passenger_id: string;
                pickup_lat: number;
                pickup_lng: number;
                passenger_lat_live: number | null;
                passenger_lng_live: number | null;
              }>;

              for (const trip of activeTrips) {
                const paxLat = Number(trip.passenger_lat_live || trip.pickup_lat);
                const paxLng = Number(trip.passenger_lng_live || trip.pickup_lng);
                const mapViewport = computeRecommendedMapViewport(paxLat, paxLng, lat, lng);
                emitToUser(trip.passenger_id, 'passenger', 'partner:location', {
                  bookingId: trip.id,
                  partnerId: client.userId,
                  lat,
                  lng,
                  mapViewport,
                  vehicleCategoryId: partner.vehicle_category_id || '',
                  vehicle: partner.vehicle_name || '',
                  timestamp: new Date().toISOString(),
                });
              }
              emitToRole('admin', 'partner:location', {
                partnerId: client.userId,
                lat,
                lng,
                isBusy: activeTrips.length > 0,
                vehicleCategoryId: partner.vehicle_category_id || '',
                vehicle: partner.vehicle_name || '',
                timestamp: new Date().toISOString(),
              });
              // Only broadcast idle radar pings with 5s throttle & fan-out safety guard so 5k-10k users never cause an O(N^2) storm
              const passengerSocketsCount = clientsByRole.get('passenger')?.size || 0;
              if (
                activeTrips.length === 0 &&
                passengerSocketsCount > 0 &&
                passengerSocketsCount <= 1500 &&
                nowMs - (lastPublicRadarBroadcastAt.get(client.userId) || 0) >= PUBLIC_RADAR_THROTTLE_MS
              ) {
                lastPublicRadarBroadcastAt.set(client.userId, nowMs);
                emitToRole('passenger', 'partner:location', {
                  partnerId: client.userId,
                  lat,
                  lng,
                  vehicleCategoryId: partner.vehicle_category_id || '',
                  vehicle: partner.vehicle_name || '',
                  timestamp: new Date().toISOString(),
                });
              }
            }
          }
        } else if (msg.event === 'passenger:location' && client.role === 'passenger' && msg.data) {
          const paxLocKey = userIndexKey('passenger', client.userId);
          const paxNowMs = Date.now();
          if (paxNowMs - (lastLocationWriteAt.get(paxLocKey) || 0) < LOCATION_DB_THROTTLE_MS) {
            return;
          }
          lastLocationWriteAt.set(paxLocKey, paxNowMs);

          const lat = Number(msg.data.lat);
          const lng = Number(msg.data.lng);
          const requestedBookingId = typeof msg.data.bookingId === 'string' ? msg.data.bookingId.trim() : '';
          if (
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            Math.abs(lat) <= 90 &&
            Math.abs(lng) <= 180 &&
            (Math.abs(lat) >= 0.001 || Math.abs(lng) >= 0.001)
          ) {
            const activeTrips = requestedBookingId
              ? (db
                  .prepare(
                    `SELECT b.id, b.partner_id, b.partner_lat, b.partner_lng, pp.current_lat, pp.current_lng
                     FROM bookings b
                     LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
                     WHERE b.id = ? AND b.passenger_id = ? AND b.status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
                  )
                  .all(requestedBookingId, client.userId) as any[])
              : (db
                  .prepare(
                    `SELECT b.id, b.partner_id, b.partner_lat, b.partner_lng, pp.current_lat, pp.current_lng
                     FROM bookings b
                     LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
                     WHERE b.passenger_id = ? AND b.status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
                  )
                  .all(client.userId) as any[]);

            for (const trip of activeTrips) {
              db.prepare(
                `UPDATE bookings SET passenger_lat_live = ?, passenger_lng_live = ?, passenger_location_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
              ).run(lat, lng, trip.id);
              const drvLat = Number(trip.partner_lat || trip.current_lat);
              const drvLng = Number(trip.partner_lng || trip.current_lng);
              const mapViewport = computeRecommendedMapViewport(lat, lng, drvLat, drvLng);
              if (trip.partner_id) {
                emitToUser(trip.partner_id, 'partner', 'passenger:location', {
                  bookingId: trip.id,
                  passengerId: client.userId,
                  lat,
                  lng,
                  mapViewport,
                  timestamp: new Date().toISOString(),
                });
              }
              if (mapViewport) {
                emitToUser(client.userId, 'passenger', 'map:viewport', {
                  bookingId: trip.id,
                  mapViewport,
                  timestamp: new Date().toISOString(),
                });
              }
            }
          }
        } else if (
          msg.event &&
          [
            'call:offer',
            'call:answer',
            'call:ice',
            'call:hangup',
            'call:reject',
            'call:ringing',
            'call:ready',
            'ride:chat_typing',
          ].includes(msg.event) &&
          msg.data &&
          typeof msg.data.bookingId === 'string'
        ) {
          const bookingId = String(msg.data.bookingId).trim();
          const booking = db
            .prepare('SELECT id, passenger_id, partner_id, status FROM bookings WHERE id = ?')
            .get(bookingId) as
            | { id: string; passenger_id: string; partner_id: string | null; status: string }
            | undefined;

          if (booking && booking.partner_id) {
            let targetUserId: string | null = null;
            let targetRole: UserRole | null = null;
            if (client.role === 'passenger' && booking.passenger_id === client.userId) {
              targetUserId = booking.partner_id;
              targetRole = 'partner';
            } else if (client.role === 'partner' && booking.partner_id === client.userId) {
              targetUserId = booking.passenger_id;
              targetRole = 'passenger';
            }

            if (targetUserId && targetRole) {
              if (msg.event === 'call:offer') {
                const targetCallBooking = activeCallBookingByUser.get(targetUserId);
                const partnerBusyDifferentTrip =
                  targetRole === 'partner' &&
                  (isPartnerBusyInDb(targetUserId, bookingId) ||
                    ['completed', 'cancelled'].includes(booking.status));
                if ((targetCallBooking && targetCallBooking !== bookingId) || partnerBusyDifferentTrip) {
                  emitToUser(client.userId, client.role, 'call:busy', {
                    bookingId,
                    reason: partnerBusyDifferentTrip ? 'driver_on_active_ride' : 'recipient_busy_on_call',
                    timestamp: new Date().toISOString(),
                  });
                  return;
                }
                activeCallBookingByUser.set(client.userId, bookingId);
              } else if (msg.event === 'call:answer') {
                activeCallBookingByUser.set(client.userId, bookingId);
                activeCallBookingByUser.set(targetUserId, bookingId);
              } else if (msg.event === 'call:hangup' || msg.event === 'call:reject') {
                if (activeCallBookingByUser.get(client.userId) === bookingId) {
                  activeCallBookingByUser.delete(client.userId);
                }
                if (activeCallBookingByUser.get(targetUserId) === bookingId) {
                  activeCallBookingByUser.delete(targetUserId);
                }
              }

              emitToUser(targetUserId, targetRole, msg.event, {
                ...msg.data,
                bookingId,
                fromUserId: client.userId,
                fromRole: client.role,
                timestamp: new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // ignore malformed WS frames
      }
    });

    ws.on('close', () => {
      unregisterClient(client);
    });
  });

  // ===========================================================================
  // GEMINI LIVE API BIDIRECTIONAL VOICE BRIDGE (/live)
  // ===========================================================================
  liveWss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/live', 'http://localhost');
    const rawPersona = url.searchParams.get('persona');
    const persona: AiPersona =
      rawPersona === 'partner' ? 'partner' : rawPersona === 'passenger' ? 'passenger' : 'general';
    const lang = url.searchParams.get('lang') === 'ur' ? 'ur' : 'en';

    let session: any = null;
    let baseSystemInstruction = '';
    let closed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (!closed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    try {
      const created = await createLiveGeminiSession({
        persona,
        lang,
        onAudio: (data) => safeSend({ type: 'audio', data }),
        onInputTranscript: (text) => {
          const clean = sanitizePakistaniUrdu(sanitizeNoDevanagari(text), true);
          if (clean) safeSend({ type: 'inputTranscript', text: clean });
        },
        onOutputTranscript: (text) => {
          const clean = sanitizePakistaniUrdu(sanitizeNoDevanagari(text), true);
          if (clean) safeSend({ type: 'outputTranscript', text: clean });
        },
        onToolCall: (calls) => safeSend({ type: 'toolCall', calls }),
        onInteractionStatus: (status) => safeSend({ type: 'interactionStatus', status }),
        onTurnComplete: () => safeSend({ type: 'turnComplete' }),
        onInterrupted: () => safeSend({ type: 'interrupted' }),
        onError: (message) => safeSend({ type: 'error', message }),
        onClose: () => safeSend({ type: 'closed' }),
      });
      session = created.session;
      baseSystemInstruction = created.baseSystemInstruction;
      safeSend({ type: 'ready' });
    } catch (err: any) {
      safeSend({ type: 'error', message: err?.message || 'Unable to connect Gemini Live voice session' });
      ws.close();
      return;
    }

    let lastCtxSent = '';
    ws.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          data?: string;
          text?: string;
          id?: string;
          name?: string;
          response?: Record<string, unknown>;
          systemInstruction?: string;
        };
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (
          (msg.type === 'text' || msg.type === 'dispatchAlert') &&
          typeof msg.text === 'string' &&
          msg.text.trim()
        ) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim() }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'contextUpdate' && typeof msg.systemInstruction === 'string' && msg.systemInstruction.trim()) {
          const nextCtx = msg.systemInstruction.trim();
          if (nextCtx === lastCtxSent) return;
          lastCtxSent = nextCtx;
          try {
            session.sendContextUpdate({
              systemInstruction: `${baseSystemInstruction}\n\n[APP_LIVE_CONTEXT]\n${nextCtx}`,
            });
          } catch {
            // ignore if model/session doesn't support mid-session context update
          }
        } else if (msg.type === 'toolResponse' && msg.name) {
          session.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: msg.name,
                response: msg.response || { ok: true },
              },
            ],
          });
        }
      } catch {
        // ignore malformed audio/control frame
      }
    });

    ws.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // ignore
      }
    });
  });

  return wss;
}

export function emitToUser(userId: string, role: UserRole, event: string, data: unknown): number {
  const userSet = clientsByUser.get(userIndexKey(role, userId));
  if (!userSet || userSet.size === 0) return 0;
  const payload = JSON.stringify({ event, data });
  let sentCount = 0;
  for (const c of userSet) {
    if (safeWsSend(c.ws, payload)) {
      sentCount += 1;
    }
  }
  return sentCount;
}

export function emitToRole(role: UserRole, event: string, data: unknown) {
  const roleSet = clientsByRole.get(role);
  if (!roleSet || roleSet.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const c of roleSet) {
    safeWsSend(c.ws, payload);
  }
}

export interface PartnerEmitOptions {
  bookingMode?: string | null;
  serviceType?: string | null;
  rideCategoryName?: string | null;
  openReach?: boolean;
}

export function emitToApprovedOnlinePartners(
  event: string,
  data: unknown,
  requiredVehicleCategoryId?: string | null,
  excludeBusy: boolean = event === 'booking:created',
  options?: PartnerEmitOptions
): number {
  const partnerSockets = clientsByRole.get('partner');
  if (!partnerSockets || partnerSockets.size === 0) return 0;

  const connectedPartnerIds = Array.from(
    new Set(
      Array.from(partnerSockets)
        .filter((c) => c.ws.readyState === WebSocket.OPEN)
        .map((c) => c.userId)
    )
  );
  if (connectedPartnerIds.length === 0) return 0;

  const dataObj = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
  const bookingMode = String(options?.bookingMode ?? dataObj.booking_mode ?? dataObj.bookingMode ?? '').trim();
  const serviceType = String(options?.serviceType ?? dataObj.service_type ?? dataObj.serviceType ?? '').trim();
  const rideCategoryName = String(
    options?.rideCategoryName ?? dataObj.vehicle_category_name ?? dataObj.vehicleCategoryName ?? ''
  ).trim();
  const isOpenDispatch = options?.openReach ?? event === 'booking:created';
  const isPickAndDropMonthly = isMonthlyPickAndDropRide(bookingMode, serviceType);

  // Query ONLY currently connected partners in chunks of 400 (avoids full-table scan across 10k+ historical drivers)
  const profileByUserId = new Map<
    string,
    {
      user_id: string;
      vehicle_category_id: string | null;
      vehicle_name: string | null;
      is_busy: number;
      verification_status: string | null;
      accept_lower_categories: number;
      user_status: string | null;
      has_active_trip: number;
    }
  >();

  for (let i = 0; i < connectedPartnerIds.length; i += 400) {
    const chunk = connectedPartnerIds.slice(i, i + 400);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT pp.user_id, pp.vehicle_category_id, pp.vehicle_name, pp.is_busy, pp.verification_status,
                COALESCE(pp.accept_lower_categories, 1) AS accept_lower_categories,
                COALESCE(u.status, 'active') AS user_status,
                EXISTS(
                  SELECT 1 FROM bookings b
                  WHERE b.partner_id = pp.user_id
                    AND (
                      (b.booking_mode = 'go_now' AND b.status IN ('confirmed', 'on_the_way', 'arrived', 'started') AND datetime(b.created_at) > datetime('now', '-6 hours'))
                      OR (b.booking_mode != 'go_now' AND b.status IN ('on_the_way', 'arrived', 'started'))
                    )
                ) AS has_active_trip
         FROM partner_profiles pp
         LEFT JOIN users u ON u.id = pp.user_id
         WHERE pp.user_id IN (${placeholders})`
      )
      .all(...chunk) as Array<{
      user_id: string;
      vehicle_category_id: string | null;
      vehicle_name: string | null;
      is_busy: number;
      verification_status: string | null;
      accept_lower_categories: number;
      user_status: string | null;
      has_active_trip: number;
    }>;
    for (const r of rows) profileByUserId.set(r.user_id, r);
  }

  let broadcastAllRides = true;
  try {
    const uiCtrlRow = db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get('ui_controls_json') as { value?: string } | undefined;
    if (uiCtrlRow?.value) {
      const parsedCtrl = JSON.parse(uiCtrlRow.value);
      if (parsedCtrl && parsedCtrl.broadcastAllRidesToAllDrivers === false) {
        broadcastAllRides = false;
      }
    }
  } catch {
    // default true
  }

  const targetCat = requiredVehicleCategoryId
    ? normalizeFleetCategoryId(requiredVehicleCategoryId, rideCategoryName)
    : '';

  const payload = JSON.stringify({ event, data });
  let sentCount = 0;
  for (const c of partnerSockets) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;

    const prof = profileByUserId.get(c.userId);
    if (prof) {
      if (prof.user_status === 'suspended' || ['rejected', 'suspended'].includes(prof.verification_status || '')) {
        continue;
      }
      if (
        excludeBusy &&
        bookingMode !== 'schedule' &&
        prof.has_active_trip === 1
      ) {
        continue;
      }
      if (!broadcastAllRides && (targetCat || isPickAndDropMonthly)) {
        const eligible = isRideEligibleForPartner({
          bookingMode,
          serviceType,
          rideCategoryId: targetCat || requiredVehicleCategoryId,
          rideCategoryName,
          partnerCategoryId: prof.vehicle_category_id,
          partnerVehicleName: prof.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: isOpenDispatch,
          partnerAcceptLowerCategories: prof.accept_lower_categories !== 0,
        });
        if (!eligible) continue;
      }
    } else {
      // Unprofiled newly logged-in partner tab: allow open Pick & Drop or global broadcast
      if (!broadcastAllRides) {
        if (!isOpenDispatch && !isPickAndDropMonthly && targetCat) continue;
        if (bookingMode === 'go_now' && targetCat) continue;
      }
    }

    if (safeWsSend(c.ws, payload)) {
      sentCount += 1;
    }
  }
  return sentCount;
}

export function emitToAll(event: string, data: unknown) {
  if (clients.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const c of clients) {
    safeWsSend(c.ws, payload);
  }
}
