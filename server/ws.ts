import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyAuthToken, type UserRole } from './auth.ts';
import { db } from './db.ts';
import { createLiveGeminiSession, type AiPersona } from './gemini.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  role: UserRole;
}

const clients = new Set<ConnectedClient>();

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

export function normalizeFleetCategoryId(categoryId?: string | null, vehicleLabel?: string | null): string {
  const fromId = categoryId ? matchFleetString(String(categoryId)) : '';
  if (fromId) return fromId;
  return vehicleLabel ? matchFleetString(String(vehicleLabel)) : '';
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

export function attachWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const liveWss = new WebSocketServer({ noServer: true });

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

    const client: ConnectedClient = {
      ws,
      userId: payload.sub,
      role: payload.role,
    };
    clients.add(client);

    ws.send(JSON.stringify({ event: 'ws:connected', data: { userId: payload.sub, role: payload.role } }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; data?: Record<string, unknown> };
        if (msg.event === 'partner:location' && client.role === 'partner' && msg.data) {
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
            if (partner && partner.verification_status === 'approved') {
              db.prepare(
                'UPDATE partner_profiles SET current_lat = ?, current_lng = ?, last_location_at = datetime(\'now\') WHERE user_id = ?'
              ).run(lat, lng, client.userId);

              db.prepare(
                `UPDATE bookings SET partner_lat = ?, partner_lng = ?, updated_at = datetime('now')
                 WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
              ).run(lat, lng, client.userId);

              const activeTrips = db
                .prepare(
                  `SELECT id, passenger_id FROM bookings WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')`
                )
                .all(client.userId) as Array<{ id: string; passenger_id: string }>;

              for (const trip of activeTrips) {
                emitToUser(trip.passenger_id, 'passenger', 'partner:location', {
                  bookingId: trip.id,
                  partnerId: client.userId,
                  lat,
                  lng,
                  vehicleCategoryId: partner.vehicle_category_id || '',
                  vehicle: partner.vehicle_name || '',
                  timestamp: new Date().toISOString(),
                });
              }
              emitToRole('admin', 'partner:location', {
                partnerId: client.userId,
                lat,
                lng,
                vehicleCategoryId: partner.vehicle_category_id || '',
                vehicle: partner.vehicle_name || '',
                timestamp: new Date().toISOString(),
              });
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
        } else if (
          msg.event &&
          [
            'call:offer',
            'call:answer',
            'call:ice',
            'call:hangup',
            'call:reject',
            'call:ringing',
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
      clients.delete(client);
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
    let closed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (!closed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    try {
      session = await createLiveGeminiSession({
        persona,
        lang,
        onAudio: (data) => safeSend({ type: 'audio', data }),
        onInputTranscript: (text) => safeSend({ type: 'inputTranscript', text }),
        onOutputTranscript: (text) => safeSend({ type: 'outputTranscript', text }),
        onTurnComplete: () => safeSend({ type: 'turnComplete' }),
        onInterrupted: () => safeSend({ type: 'interrupted' }),
        onError: (message) => safeSend({ type: 'error', message }),
        onClose: () => safeSend({ type: 'closed' }),
      });
      safeSend({ type: 'ready' });
    } catch (err: any) {
      safeSend({ type: 'error', message: err?.message || 'Unable to connect Gemini Live voice session' });
      ws.close();
      return;
    }

    ws.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; data?: string; text?: string };
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim() }] }],
            turnComplete: true,
          });
        }
      } catch {
        // ignore malformed audio frame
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

export function emitToUser(userId: string, role: UserRole, event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const c of clients) {
    if (c.userId === userId && c.role === role && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

export function emitToRole(role: UserRole, event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const c of clients) {
    if (c.role === role && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

export function emitToApprovedOnlinePartners(
  event: string,
  data: unknown,
  requiredVehicleCategoryId?: string | null
) {
  const approvedOnline = db
    .prepare(
      `SELECT user_id, vehicle_category_id, vehicle_name FROM partner_profiles WHERE verification_status = 'approved' AND is_online = 1`
    )
    .all() as Array<{ user_id: string; vehicle_category_id: string | null; vehicle_name: string | null }>;
  const targetCat = requiredVehicleCategoryId
    ? normalizeFleetCategoryId(requiredVehicleCategoryId)
    : '';
  const allowedIds = new Set(
    approvedOnline
      .filter((r) => {
        if (!targetCat) return true;
        return normalizeFleetCategoryId(r.vehicle_category_id, r.vehicle_name) === targetCat;
      })
      .map((r) => r.user_id)
  );
  const payload = JSON.stringify({ event, data });
  for (const c of clients) {
    if (c.role === 'partner' && allowedIds.has(c.userId) && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

export function emitToAll(event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}
