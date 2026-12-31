import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { db } from './db.ts';
import { computeCaptainTier, isMonthlyPickAndDropRide, isRideEligibleForPartner } from './ws.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');

let vapidConfigured = false;
let cachedPublicKey = '';
let cachedPrivateKey = '';

function getSetting(key: string): string {
  const row = db.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? String(row.value || '').trim() : '';
}

function setSetting(key: string, value: string): void {
  db.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)').run(key, value);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function ensureVapidReady(): { publicKey: string; privateKey: string } {
  if (vapidConfigured && cachedPublicKey && cachedPrivateKey) {
    return { publicKey: cachedPublicKey, privateKey: cachedPrivateKey };
  }

  let publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim() || getSetting('vapid_public_key');
  let privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim() || getSetting('vapid_private_key');

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    setSetting('vapid_public_key', publicKey);
    setSetting('vapid_private_key', privateKey);
  }

  webpush.setVapidDetails('mailto:ProRider.pk786@gmail.com', publicKey, privateKey);
  cachedPublicKey = publicKey;
  cachedPrivateKey = privateKey;
  vapidConfigured = true;
  return { publicKey, privateKey };
}

export function getVapidPublicKey(): string {
  return ensureVapidReady().publicKey;
}

export interface PushSubInput {
  userId: string;
  role: 'passenger' | 'partner' | 'admin';
  endpoint: string;
  keys: { p256dh: string; auth: string };
  lat?: number | null;
  lng?: number | null;
  city?: string | null;
  vehicleCategoryId?: string | null;
  vehicleName?: string | null;
  isOnline?: boolean;
  isLoggedIn?: boolean;
  notifyPush?: boolean;
}

export function savePushSubscription(input: PushSubInput): void {
  const endpoint = String(input.endpoint || '').trim();
  const p256dh = String(input.keys?.p256dh || '').trim();
  const auth = String(input.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !auth || !input.userId) return;
  if (endpoint.length > 2048 || p256dh.length > 512 || auth.length > 256) return;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return;
  } catch {
    return;
  }

  const latVal =
    Number.isFinite(Number(input.lat)) && Math.abs(Number(input.lat)) > 0.001
      ? Number(input.lat)
      : null;
  const lngVal =
    Number.isFinite(Number(input.lng)) && Math.abs(Number(input.lng)) > 0.001
      ? Number(input.lng)
      : null;

  const existing = db
    .prepare('SELECT id, lat, lng FROM push_subscriptions WHERE endpoint = ?')
    .get(endpoint) as { id: string; lat: number | null; lng: number | null } | undefined;

  const id = existing?.id || `PSB-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  db.prepare(`
    INSERT INTO push_subscriptions (
      id, user_id, role, endpoint, p256dh, auth, lat, lng, city,
      vehicle_category_id, vehicle_name, is_online, is_logged_in, notify_push, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(endpoint) DO UPDATE SET
      user_id = excluded.user_id,
      role = excluded.role,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      lat = COALESCE(excluded.lat, push_subscriptions.lat),
      lng = COALESCE(excluded.lng, push_subscriptions.lng),
      city = COALESCE(NULLIF(excluded.city, ''), push_subscriptions.city),
      vehicle_category_id = COALESCE(NULLIF(excluded.vehicle_category_id, ''), push_subscriptions.vehicle_category_id),
      vehicle_name = COALESCE(NULLIF(excluded.vehicle_name, ''), push_subscriptions.vehicle_name),
      is_online = excluded.is_online,
      is_logged_in = excluded.is_logged_in,
      notify_push = excluded.notify_push,
      updated_at = datetime('now')
  `).run(
    id,
    input.userId,
    input.role,
    endpoint,
    p256dh,
    auth,
    latVal ?? existing?.lat ?? null,
    lngVal ?? existing?.lng ?? null,
    String(input.city || 'Islamabad').trim(),
    String(input.vehicleCategoryId || '').trim(),
    String(input.vehicleName || '').trim(),
    input.isOnline === false ? 0 : 1,
    input.isLoggedIn === false ? 0 : 1,
    input.notifyPush === false ? 0 : 1
  );
}

export function updatePushDeviceState(params: {
  endpoint?: string | null;
  userId?: string | null;
  role?: 'passenger' | 'partner' | 'admin';
  isOnline?: boolean;
  isLoggedIn?: boolean;
  lat?: number | null;
  lng?: number | null;
  notifyPush?: boolean;
}): void {
  const endpoint = String(params.endpoint || '').trim();
  const userId = String(params.userId || '').trim();
  if (!endpoint && !userId) return;

  const setParts: string[] = ["updated_at = datetime('now')"];
  const args: unknown[] = [];

  if (typeof params.isOnline === 'boolean') {
    setParts.push('is_online = ?');
    args.push(params.isOnline ? 1 : 0);
  }
  if (typeof params.isLoggedIn === 'boolean') {
    setParts.push('is_logged_in = ?');
    args.push(params.isLoggedIn ? 1 : 0);
  }
  if (typeof params.notifyPush === 'boolean') {
    setParts.push('notify_push = ?');
    args.push(params.notifyPush ? 1 : 0);
  }
  if (
    Number.isFinite(Number(params.lat)) &&
    Number.isFinite(Number(params.lng)) &&
    (Math.abs(Number(params.lat)) > 0.001 || Math.abs(Number(params.lng)) > 0.001)
  ) {
    setParts.push('lat = ?', 'lng = ?');
    args.push(Number(params.lat), Number(params.lng));
  }

  if (setParts.length <= 1) return;

  if (endpoint) {
    args.push(endpoint);
    db.prepare(`UPDATE push_subscriptions SET ${setParts.join(', ')} WHERE endpoint = ?`).run(...args);
  } else if (userId && params.role) {
    args.push(userId, params.role);
    db.prepare(`UPDATE push_subscriptions SET ${setParts.join(', ')} WHERE user_id = ? AND role = ?`).run(...args);
  } else if (userId) {
    args.push(userId);
    db.prepare(`UPDATE push_subscriptions SET ${setParts.join(', ')} WHERE user_id = ?`).run(...args);
  }
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  bookingId?: string;
  bookingMode?: string;
  pickupAddress?: string;
  dropoffAddress?: string;
  proposedFarePkr?: number;
  distanceKm?: number;
  urgent?: boolean;
  isOfflineNotice?: boolean;
  playSound?: boolean;
  callAlertEnabled?: boolean;
  ringDurationSec?: number;
  callType?: 'in_app_call' | 'ride_dispatch';
}

function sanitizePushTopic(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = String(raw)
    .replace(/[^A-Za-z0-9\-_]/g, '')
    .slice(0, 32);
  return cleaned || undefined;
}

async function deliverToRow(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: PushNotificationPayload
): Promise<{ ok: boolean; pruned: boolean }> {
  ensureVapidReady();
  const isUrgent = payload.urgent !== false;
  const topic = sanitizePushTopic(payload.tag || (payload.bookingId ? `pr-${payload.bookingId}` : undefined));
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify({
        ...payload,
        priority: isUrgent ? 'high' : 'normal',
        androidPriority: isUrgent ? 'high' : 'normal',
        apnsPriority: isUrgent ? 10 : 5,
        sentAtMs: Date.now(),
      }),
      {
        TTL: isUrgent ? 60 : 300,
        urgency: isUrgent ? 'high' : 'normal',
        timeout: 8000,
        ...(topic ? { topic } : {}),
        headers: {
          Urgency: isUrgent ? 'high' : 'normal',
          ...(topic ? { Topic: topic } : {}),
        },
      }
    );
    return { ok: true, pruned: false };
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || 0);
    if (statusCode === 404 || statusCode === 410) {
      try {
        db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      } catch {
        // ignore
      }
      return { ok: false, pruned: true };
    }
    console.warn(
      `[PUSH] delivery failed id=${sub.id} status=${statusCode || 'err'} msg=${String(err?.body || err?.message || err).slice(0, 140)}`
    );
    return { ok: false, pruned: false };
  }
}

const PUSH_BATCH_CONCURRENCY = 20;

async function runInBatches<T, R>(items: T[], batchSize: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const settled = await Promise.all(chunk.map(worker));
    results.push(...settled);
  }
  return results;
}

export async function sendPushToUser(
  userId: string,
  role: 'passenger' | 'partner' | 'admin',
  payload: PushNotificationPayload
): Promise<number> {
  const rows = db
    .prepare(
      `SELECT id, endpoint, p256dh, auth
       FROM push_subscriptions
       WHERE user_id = ? AND role = ? AND notify_push = 1`
    )
    .all(userId, role) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;

  if (rows.length === 0) return 0;
  const results = await runInBatches(rows, PUSH_BATCH_CONCURRENCY, (r) => deliverToRow(r, payload));
  return results.filter((r) => r.ok).length;
}

export function getPushSubscriptionStats() {
  try {
    const rows = db
      .prepare(
        `SELECT role, COUNT(*) AS total, SUM(CASE WHEN is_online = 1 AND is_logged_in = 1 THEN 1 ELSE 0 END) AS online_count
         FROM push_subscriptions
         WHERE notify_push = 1
         GROUP BY role`
      )
      .all() as Array<{ role: string; total: number; online_count: number }>;
    const byRole: Record<string, { total: number; online: number }> = {
      partner: { total: 0, online: 0 },
      passenger: { total: 0, online: 0 },
      admin: { total: 0, online: 0 },
    };
    let grandTotal = 0;
    for (const r of rows) {
      byRole[r.role] = { total: Number(r.total || 0), online: Number(r.online_count || 0) };
      grandTotal += Number(r.total || 0);
    }
    return { grandTotal, byRole };
  } catch {
    return {
      grandTotal: 0,
      byRole: {
        partner: { total: 0, online: 0 },
        passenger: { total: 0, online: 0 },
        admin: { total: 0, online: 0 },
      },
    };
  }
}

export async function sendPushBroadcastAll(params: {
  title: string;
  body: string;
  url?: string;
  targetRole?: 'all' | 'partner' | 'passenger';
  urgent?: boolean;
}): Promise<{ targeted: number; sent: number; failed: number; pruned: number }> {
  const targetRole = params.targetRole || 'all';
  const rows = (
    targetRole === 'all'
      ? db
          .prepare(`SELECT id, endpoint, p256dh, auth, role FROM push_subscriptions WHERE notify_push = 1`)
          .all()
      : db
          .prepare(`SELECT id, endpoint, p256dh, auth, role FROM push_subscriptions WHERE notify_push = 1 AND role = ?`)
          .all(targetRole)
  ) as Array<{ id: string; endpoint: string; p256dh: string; auth: string; role: string }>;

  if (rows.length === 0) {
    return { targeted: 0, sent: 0, failed: 0, pruned: 0 };
  }

  const tag = `prorider-bcast-${Date.now()}`;
  const results = await runInBatches(rows, PUSH_BATCH_CONCURRENCY, (row) =>
    deliverToRow(row, {
      title: params.title,
      body: params.body,
      tag,
      url: params.url || (row.role === 'partner' ? '/?portal=partner' : '/?portal=passenger'),
      urgent: params.urgent !== false,
      playSound: true,
      callAlertEnabled: false,
    })
  );

  const sent = results.filter((r) => r.ok).length;
  const pruned = results.filter((r) => r.pruned).length;
  const failed = results.length - sent;
  console.log(`[PUSH] broadcast role=${targetRole} targeted=${rows.length} sent=${sent} failed=${failed} pruned=${pruned}`);
  return { targeted: rows.length, sent, failed, pruned };
}

export async function sendPushToPartnerDispatch(
  booking: {
    id: string;
    booking_mode?: string;
    service_type?: string;
    vehicle_category_id?: string | null;
    pickup_address?: string;
    dropoff_address?: string;
    pickup_lat?: number;
    pickup_lng?: number;
    proposed_fare_pkr?: number;
    distance_km?: number;
  },
  fleetName?: string | null,
  _radiusKm = 10
): Promise<{ sentOnline: number; sentOffline: number; eligibleDrivers: number }> {
  const pickupLat = Number(booking.pickup_lat);
  const pickupLng = Number(booking.pickup_lng);
  const hasPickupGps =
    Number.isFinite(pickupLat) &&
    Number.isFinite(pickupLng) &&
    (Math.abs(pickupLat) > 0.001 || Math.abs(pickupLng) > 0.001);

  const isPickAndDrop = isMonthlyPickAndDropRide(booking.booking_mode, booking.service_type);

  const rows = db
    .prepare(
      `SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth,
              ps.lat AS sub_lat, ps.lng AS sub_lng,
              ps.vehicle_category_id AS sub_cat_id, ps.vehicle_name AS sub_veh_name,
              ps.is_online AS sub_is_online, ps.is_logged_in AS sub_is_logged_in,
              pp.current_lat AS prof_lat, pp.current_lng AS prof_lng,
              pp.vehicle_category_id AS prof_cat_id, pp.vehicle_name AS prof_veh_name,
              pp.is_online AS prof_is_online, pp.verification_status,
              COALESCE(pp.accept_lower_categories, 1) AS accept_lower_categories,
              (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ps.user_id AND cb.status = 'completed') AS completed_trips,
              (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ps.user_id) AS avg_rating,
              u.status AS user_status
       FROM push_subscriptions ps
       LEFT JOIN partner_profiles pp ON pp.user_id = ps.user_id
       LEFT JOIN users u ON u.id = ps.user_id
       WHERE ps.role = 'partner' AND ps.notify_push = 1`
    )
    .all() as Array<{
    id: string;
    user_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    sub_lat: number | null;
    sub_lng: number | null;
    sub_cat_id: string | null;
    sub_veh_name: string | null;
    sub_is_online: number;
    sub_is_logged_in: number;
    prof_lat: number | null;
    prof_lng: number | null;
    prof_cat_id: string | null;
    prof_veh_name: string | null;
    prof_is_online: number | null;
    verification_status: string | null;
    accept_lower_categories: number;
    completed_trips: number;
    avg_rating: number | null;
    user_status: string | null;
  }>;

  const fareLabel = Number(booking.proposed_fare_pkr || 0).toLocaleString();
  const pickupLabel = String(booking.pickup_address || 'Pickup').slice(0, 48);
  const dropoffLabel = String(booking.dropoff_address || 'Dropoff').slice(0, 48);

  let broadcastAllRides = true;
  try {
    const uiCtrlRaw = getSetting('ui_controls_json');
    if (uiCtrlRaw) {
      const parsedCtrl = JSON.parse(uiCtrlRaw);
      if (parsedCtrl && parsedCtrl.broadcastAllRidesToAllDrivers === false) {
        broadcastAllRides = false;
      }
    }
  } catch {
    // default true
  }

  const rankedEligible = rows
    .filter((row) => {
      if (row.user_status === 'suspended' || ['rejected', 'suspended'].includes(row.verification_status || '')) {
        return false;
      }
      if (broadcastAllRides) return true;
      const driverCat = row.prof_cat_id || row.sub_cat_id || '';
      const driverVeh = row.prof_veh_name || row.sub_veh_name || '';
      return isRideEligibleForPartner({
        bookingMode: booking.booking_mode,
        serviceType: booking.service_type,
        rideCategoryId: booking.vehicle_category_id,
        rideCategoryName: fleetName || '',
        partnerCategoryId: driverCat,
        partnerVehicleName: driverVeh,
        allowUncategorizedForOpenPickAndDrop: true,
        partnerAcceptLowerCategories: row.accept_lower_categories !== 0,
      });
    })
    .map((row) => {
      const lat = Number(row.prof_lat ?? row.sub_lat ?? 0);
      const lng = Number(row.prof_lng ?? row.sub_lng ?? 0);
      const hasDriverGps =
        Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 0.001 || Math.abs(lng) > 0.001);
      const distKm =
        hasPickupGps && hasDriverGps ? Math.round(haversineKm(pickupLat, pickupLng, lat, lng) * 10) / 10 : null;
      const tierInfo = computeCaptainTier(Number(row.completed_trips || 0), row.avg_rating);
      return {
        row,
        distKm,
        priorityRank: tierInfo.priorityRank,
      };
    })
    .sort((a, b) => {
      if (b.priorityRank !== a.priorityRank) return b.priorityRank - a.priorityRank;
      return (a.distKm ?? 9999) - (b.distKm ?? 9999);
    });

  let sentOnline = 0;
  let sentOffline = 0;
  const eligibleDrivers = rankedEligible.length;

  const callAlertEnabled = getSetting('driver_call_alert_enabled') !== '0';
  const rawRingSec = Number(getSetting('driver_ring_duration_sec') || '10');
  const ringDurationSec = callAlertEnabled
    ? [5, 10, 15, 20].includes(rawRingSec)
      ? rawRingSec
      : 10
    : 0;

  const startedMs = Date.now();
  const results = await runInBatches(rankedEligible, PUSH_BATCH_CONCURRENCY, async (item) => {
    const { row, distKm } = item;
    const isOnlineAndLoggedIn =
      row.sub_is_logged_in === 1 && (row.prof_is_online === 1 || row.sub_is_online === 1);
    const distBadge = distKm !== null ? `${distKm} km` : isPickAndDrop ? 'پک اینڈ ڈراپ' : 'نئی رائیڈ';

    const targetUrl = isPickAndDrop
      ? `/?portal=partner&tab=trips&section=requests&rideId=${encodeURIComponent(booking.id)}`
      : `/?portal=partner&rideId=${encodeURIComponent(booking.id)}`;

    if (isOnlineAndLoggedIn) {
      const res = await deliverToRow(row, {
        title: isPickAndDrop
          ? `📅 نئی پک اینڈ ڈراپ رائیڈ (${distBadge}) · Rs. ${fareLabel}`
          : `📞 نئی گو ناؤ رائیڈ کال (${distBadge}) · Rs. ${fareLabel}`,
        body: `${pickupLabel} → ${dropoffLabel} — قبول کرنے کے لیے ابھی ٹیپ کریں`,
        tag: `prorider-ride-${booking.id}`,
        url: targetUrl,
        bookingId: booking.id,
        bookingMode: booking.booking_mode || (isPickAndDrop ? 'schedule' : 'go_now'),
        pickupAddress: pickupLabel,
        dropoffAddress: dropoffLabel,
        proposedFarePkr: Number(booking.proposed_fare_pkr || 0),
        distanceKm: Number(booking.distance_km || 0),
        urgent: true,
        isOfflineNotice: false,
        playSound: callAlertEnabled,
        callAlertEnabled,
        ringDurationSec,
        callType: 'ride_dispatch',
      });
      return { isOnline: true, ok: res.ok };
    }

    const res = await deliverToRow(row, {
      title: isPickAndDrop
        ? `📅 پک اینڈ ڈراپ رائیڈ دستیاب ہے · Rs. ${fareLabel}`
        : distKm !== null
        ? `🚗 نئی رائیڈز آپ کے ${distKm} km میں دستیاب ہیں`
        : `🚗 نئی رائیڈ دستیاب ہے · Rs. ${fareLabel}`,
      body: `Rs. ${fareLabel} · ${pickupLabel} → ${dropoffLabel} — ایپ کھول کر قبول کریں`,
      tag: `prorider-offline-ride-${booking.id}`,
      url: targetUrl,
      bookingId: booking.id,
      bookingMode: booking.booking_mode || (isPickAndDrop ? 'schedule' : 'go_now'),
      pickupAddress: pickupLabel,
      dropoffAddress: dropoffLabel,
      proposedFarePkr: Number(booking.proposed_fare_pkr || 0),
      distanceKm: Number(booking.distance_km || 0),
      urgent: true,
      isOfflineNotice: true,
      playSound: callAlertEnabled,
      callAlertEnabled,
      ringDurationSec,
      callType: 'ride_dispatch',
    });
    return { isOnline: false, ok: res.ok };
  });

  for (const r of results) {
    if (!r.ok) continue;
    if (r.isOnline) sentOnline += 1;
    else sentOffline += 1;
  }

  console.log(
    `[PUSH] dispatch booking=${booking.id} eligible=${eligibleDrivers} sentOnline=${sentOnline} sentOffline=${sentOffline} elapsedMs=${Date.now() - startedMs}`
  );
  return { sentOnline, sentOffline, eligibleDrivers };
}
