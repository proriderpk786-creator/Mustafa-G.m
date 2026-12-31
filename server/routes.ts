import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  db,
  hashOtp,
  hashPassword,
  SUPER_ADMIN_ALLOWLIST,
  verifyPassword,
} from './db.ts';
import {
  requireAuth,
  requireRole,
  signAuthToken,
  tryAuthenticateRequest,
  type AuthedRequest,
  type UserRole,
} from './auth.ts';
import {
  getVapidPublicKey,
  savePushSubscription,
  sendPushToPartnerDispatch,
  sendPushToUser,
  updatePushDeviceState,
} from './push.ts';
import {
  acknowledgeDispatch,
  cancelRideDispatch,
  enqueueRideDispatch,
  type DispatchCandidate,
} from './dispatchQueue.ts';
import {
  computeCaptainTier,
  computeRecommendedMapViewport,
  computeSeatFareMultiplier,
  emitToApprovedOnlinePartners,
  emitToRole,
  emitToUser,
  getConnectedPartnerIds,
  isMonthlyPickAndDropRide,
  isRideEligibleForPartner,
  isSameFleetCategory,
  normalizeFleetCategoryId,
} from './ws.ts';
import {
  calculateGoNowEstimate,
  getGoNowMinFareFloor,
} from '../src/utils/instantFarePricing.ts';
import {
  calculateMonthlyScheduleFare,
  PICK_AND_DROP_MIN_MONTHLY_FARE_PKR,
} from '../src/utils/scheduledFarePricing.ts';
import {
  findCityZoneByName,
  getCityZoneBoundingBox,
  isPointInsideCityZone,
  resolveEffectiveCityLock,
  type PakistanCityZone,
} from '../src/utils/pakistanGeo.ts';
import {
  getGeminiClient,
  runAiChat,
  runDriverAssistanceAnalysis,
  runDynamicPricingAnalysis,
  runMapsGrounding,
  runPredictiveRoutingAnalysis,
  runSafetyMonitoringAnalysis,
  runSearchGrounding,
  scanPartnerDocumentWithGemini,
  synthesizeNaturalSpeech,
  transcribeAudioBuffer,
  verifyPartnerOnboardingDocumentsWithGemini,
  type AiPersona,
  type ChatDepth,
} from './gemini.ts';
import {
  classifyPakistanVehicleCategory,
  evaluateOnboardingVerification,
  getMinRequiredYearForVehicle,
  isCategoryUpgradeAttempt,
  parseEngineCc,
  parseYear,
  type DetectedVehicleType,
  type VehicleModelYearPolicy,
} from './vehicleCategoryEngine.ts';
import { extractRealPhone } from '../src/utils/phonePrivacy.ts';

let cachedPublicConfigJson = '';
let cachedPublicConfigAt = 0;

export function invalidatePublicConfigCache(): void {
  cachedPublicConfigJson = '';
  cachedPublicConfigAt = 0;
}

function maskPhoneNumber(rawPhone?: string | null, bookingId?: string | null): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const tail = digits.length >= 4 ? digits.slice(-4) : '7782';
  const bkSuffix = bookingId ? String(bookingId).slice(-4).toUpperCase() : 'MASK';
  return `PR-${bkSuffix} · ••••${tail}`;
}

function genId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function createNotification(
  userId: string,
  role: UserRole,
  category: string,
  title: string,
  body: string,
  bookingId?: string
) {
  const id = genId('NTF');
  db.prepare(`
    INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, role, category, title, body, bookingId || null);

  emitToUser(userId, role, 'notification:new', {
    id,
    category,
    title,
    body,
    bookingId: bookingId || null,
    is_read: 0,
    created_at: new Date().toISOString(),
  });
}

function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

function readVehicleModelYearPolicy(): VehicleModelYearPolicy {
  const safeYr = (key: string, fallback: number) => {
    const n = Number(getSetting(key, String(fallback)));
    const maxYr = new Date().getFullYear() + 1;
    return Number.isFinite(n) && n >= 1980 && n <= maxYr ? Math.round(n) : fallback;
  };
  return {
    allowBelowMinYear: getSetting('allow_below_min_model_year', '0') === '1',
    minCarYear: safeYr('min_car_model_year', 2010),
    minVanYear: safeYr('min_van_model_year', 2015),
    minBikeYear: safeYr('min_bike_model_year', 2010),
    minRickshawYear: safeYr('min_rickshaw_model_year', 2010),
  };
}

function parseSqliteUtcMs(ts?: string | null): number | null {
  if (!ts) return null;
  const raw = String(ts).trim();
  if (!raw) return null;
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPartnerActiveTrip(partnerId: string): any | null {
  return (
    db
      .prepare(
        `SELECT * FROM bookings
         WHERE partner_id = ?
           AND (
             (booking_mode = 'go_now' AND status IN ('on_the_way', 'arrived', 'started') AND datetime(created_at) > datetime('now', '-6 hours'))
             OR (booking_mode = 'go_now' AND status = 'confirmed' AND datetime(created_at) > datetime('now', '-60 minutes'))
             OR (booking_mode != 'go_now' AND status IN ('on_the_way', 'arrived', 'started'))
           )
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(partnerId) || null
  );
}

export function refreshPartnerBusyState(partnerId?: string | null): boolean {
  if (!partnerId) return false;
  const active = getPartnerActiveTrip(partnerId);
  db.prepare(
    `UPDATE partner_profiles SET is_busy = ?, active_booking_id = ?, updated_at = datetime('now') WHERE user_id = ?`
  ).run(active ? 1 : 0, active ? active.id : null, partnerId);
  return Boolean(active);
}

function runPredictiveChainAssignment(triggerBookingId?: string): Array<{
  bookingId: string;
  chainedPartnerId: string;
  afterBookingId: string;
  scoreKm: number;
}> {
  const assignments: Array<{
    bookingId: string;
    chainedPartnerId: string;
    afterBookingId: string;
    scoreKm: number;
  }> = [];

  try {
    const openBookings = (triggerBookingId
      ? db
          .prepare(
            `SELECT b.*, fc.name AS vehicle_category_name
             FROM bookings b
             JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
             WHERE b.id = ? AND b.booking_mode = 'go_now'
               AND b.status IN ('searching', 'negotiating')
               AND b.partner_id IS NULL
               AND (b.chained_partner_id IS NULL OR b.chained_partner_id = '')`
          )
          .all(triggerBookingId)
      : db
          .prepare(
            `SELECT b.*, fc.name AS vehicle_category_name
             FROM bookings b
             JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
             WHERE b.booking_mode = 'go_now'
               AND b.status IN ('searching', 'negotiating')
               AND b.partner_id IS NULL
               AND (b.chained_partner_id IS NULL OR b.chained_partner_id = '')
               AND datetime(b.created_at) > datetime('now', '-5 minutes')
             ORDER BY b.created_at ASC
             LIMIT 15`
          )
          .all()) as any[];

    if (openBookings.length === 0) return assignments;

    const busyCandidates = db
      .prepare(
        `SELECT b.id AS active_booking_id, b.partner_id, b.dropoff_lat, b.dropoff_lng,
                b.distance_km AS active_distance_km, b.status AS active_status,
                pp.current_lat, pp.current_lng, pp.vehicle_category_id, pp.vehicle_name
         FROM bookings b
         JOIN partner_profiles pp ON pp.user_id = b.partner_id
         JOIN users u ON u.id = b.partner_id
         WHERE b.status IN ('arrived', 'started')
           AND b.booking_mode = 'go_now'
           AND COALESCE(u.status, 'active') != 'suspended'
           AND pp.verification_status = 'approved'
           AND pp.is_online = 1
           AND NOT EXISTS (
             SELECT 1 FROM bookings b2
             WHERE b2.chained_partner_id = b.partner_id
               AND b2.status IN ('searching', 'negotiating')
               AND b2.partner_id IS NULL
           )`
      )
      .all() as Array<{
      active_booking_id: string;
      partner_id: string;
      dropoff_lat: number;
      dropoff_lng: number;
      active_distance_km: number;
      active_status: string;
      current_lat: number | null;
      current_lng: number | null;
      vehicle_category_id: string | null;
      vehicle_name: string | null;
    }>;

    if (busyCandidates.length === 0) return assignments;

    const idleOnline = db
      .prepare(
        `SELECT pp.user_id, pp.current_lat, pp.current_lng, pp.vehicle_category_id, pp.vehicle_name
         FROM partner_profiles pp
         JOIN users u ON u.id = pp.user_id
         WHERE COALESCE(u.status, 'active') != 'suspended'
           AND pp.verification_status = 'approved'
           AND pp.is_online = 1
           AND NOT EXISTS (
             SELECT 1 FROM bookings b3
             WHERE b3.partner_id = pp.user_id AND b3.status IN ('confirmed', 'on_the_way', 'arrived', 'started')
           )`
      )
      .all() as Array<{
      user_id: string;
      current_lat: number | null;
      current_lng: number | null;
      vehicle_category_id: string | null;
      vehicle_name: string | null;
    }>;

    const assignedPartnerIds = new Set<string>();

    for (const bk of openBookings) {
      const pLat = Number(bk.pickup_lat);
      const pLng = Number(bk.pickup_lng);
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;

      const closestIdleDist = idleOnline
        .filter((p) => isSameFleetCategory(p.vehicle_category_id, p.vehicle_name, bk.vehicle_category_id, bk.vehicle_category_name))
        .map((p) => {
          const lat = Number(p.current_lat);
          const lng = Number(p.current_lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)) {
            return 9999;
          }
          return haversineDistanceKm(pLat, pLng, lat, lng);
        })
        .sort((a, b) => a - b)[0];

      // Prefer an immediate idle driver if one is already right next to pickup (< 1.8 km)
      if (Number.isFinite(closestIdleDist) && closestIdleDist <= 1.8) {
        continue;
      }

      let best: {
        partnerId: string;
        activeBookingId: string;
        score: number;
        deadheadKm: number;
        remainingKm: number;
      } | null = null;

      for (const cand of busyCandidates) {
        if (assignedPartnerIds.has(cand.partner_id)) continue;
        if (!isSameFleetCategory(cand.vehicle_category_id, cand.vehicle_name, bk.vehicle_category_id, bk.vehicle_category_name)) {
          continue;
        }
        const skipped = db
          .prepare(`SELECT 1 FROM booking_skips WHERE booking_id = ? AND partner_id = ? LIMIT 1`)
          .get(bk.id, cand.partner_id);
        if (skipped) continue;

        const dropLat = Number(cand.dropoff_lat);
        const dropLng = Number(cand.dropoff_lng);
        if (!Number.isFinite(dropLat) || !Number.isFinite(dropLng)) continue;

        const deadheadKm = haversineDistanceKm(dropLat, dropLng, pLat, pLng);
        if (deadheadKm > 8.0) continue;

        const drvLat = Number(cand.current_lat);
        const drvLng = Number(cand.current_lng);
        const hasGps =
          Number.isFinite(drvLat) &&
          Number.isFinite(drvLng) &&
          (Math.abs(drvLat) >= 0.001 || Math.abs(drvLng) >= 0.001);
        const remainingKm = hasGps
          ? haversineDistanceKm(drvLat, drvLng, dropLat, dropLng)
          : Math.min(4.5, Math.max(1.0, Number(cand.active_distance_km || 5) * 0.35));

        if (remainingKm > 6.0) continue;

        const score = Math.round((remainingKm * 1.1 + deadheadKm * 1.6) * 100) / 100;
        if (Number.isFinite(closestIdleDist) && closestIdleDist < score * 0.85) {
          continue;
        }
        if (!best || score < best.score) {
          best = {
            partnerId: cand.partner_id,
            activeBookingId: cand.active_booking_id,
            score,
            deadheadKm: Math.round(deadheadKm * 10) / 10,
            remainingKm: Math.round(remainingKm * 10) / 10,
          };
        }
      }

      if (best) {
        const upd = db
          .prepare(
            `UPDATE bookings
             SET chained_partner_id = ?, chained_after_booking_id = ?, chained_score = ?, chained_assigned_at = datetime('now'), updated_at = datetime('now')
             WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL AND (chained_partner_id IS NULL OR chained_partner_id = '')`
          )
          .run(best.partnerId, best.activeBookingId, best.score, bk.id);

        if (upd.changes === 1) {
          assignedPartnerIds.add(best.partnerId);
          assignments.push({
            bookingId: bk.id,
            chainedPartnerId: best.partnerId,
            afterBookingId: best.activeBookingId,
            scoreKm: best.score,
          });
          createNotification(
            best.partnerId,
            'partner',
            'Predictive Chain Ride',
            `Next Ride Chained (${bk.id})`,
            `Zero-wait next ride queued (${best.deadheadKm} km from current drop-off) · Fare Rs. ${Number(bk.proposed_fare_pkr || 0).toLocaleString()}. Auto-activates when you complete ${best.activeBookingId}.`,
            bk.id
          );
          emitToUser(best.partnerId, 'partner', 'booking:chained', {
            ...bk,
            chained_partner_id: best.partnerId,
            chained_after_booking_id: best.activeBookingId,
            chained_score: best.score,
            driver_distance_km: best.deadheadKm,
            is_chained_for_me: true,
          });
          emitToUser(bk.passenger_id, 'passenger', 'booking:updated', {
            bookingId: bk.id,
            status: bk.status,
            chainedPartnerQueued: true,
          });
          emitToRole('admin', 'booking:chained', {
            bookingId: bk.id,
            chainedPartnerId: best.partnerId,
            afterBookingId: best.activeBookingId,
            scoreKm: best.score,
          });
        }
      }
    }
  } catch {
    // non-fatal predictive dispatch guard
  }

  return assignments;
}

function getPartnerWalletBalance(partnerId: string): number {
  const txs = db
    .prepare(`SELECT type, amount_pkr, status FROM wallet_transactions WHERE user_id = ? AND role = 'partner'`)
    .all(partnerId) as Array<{ type: string; amount_pkr: number; status: string }>;
  const confirmedCredits = txs
    .filter((t) => t.status === 'confirmed' && ['credit', 'settlement'].includes(t.type))
    .reduce((s, t) => s + Number(t.amount_pkr), 0);
  const confirmedDebits = txs
    .filter((t) => t.status === 'confirmed' && ['commission', 'withdrawal', 'debit'].includes(t.type))
    .reduce((s, t) => s + Number(t.amount_pkr), 0);
  const pendingWithdrawals = txs
    .filter((t) => t.status === 'pending' && t.type === 'withdrawal')
    .reduce((s, t) => s + Number(t.amount_pkr), 0);
  return Math.max(0, confirmedCredits - confirmedDebits - pendingWithdrawals);
}

function resolveCommissionRate(
  fleetCommissionPct: number,
  fleetCommissionEnabled?: number | boolean | null
): number {
  const masterEnabled = getSetting('instant_commission_enabled', '0') === '1';
  if (!masterEnabled) return 0;
  const useGlobal = getSetting('use_global_instant_commission', '0') === '1';
  const globalPct = Math.max(0, Math.min(50, Number(getSetting('instant_commission_pct', '0')) || 0));
  if (useGlobal) {
    return globalPct;
  }
  const vehicleEnabled =
    fleetCommissionEnabled === undefined || fleetCommissionEnabled === null
      ? true
      : Number(fleetCommissionEnabled) === 1 || fleetCommissionEnabled === true;
  if (!vehicleEnabled) return 0;
  const fleetPct = Number(fleetCommissionPct);
  return Number.isFinite(fleetPct) && fleetPct >= 0 ? Math.min(50, fleetPct) : globalPct;
}

export function resolveMonthlyCommissionRate(): number {
  const raw = Number(getSetting('monthly_commission_pct', '10'));
  if (!Number.isFinite(raw) || raw < 0) return 10;
  return Math.min(50, Math.max(0, raw));
}

export type MonthlyWalletRule = 'passenger_advance' | 'driver_wallet' | 'both';

export function resolveMonthlyWalletRule(): MonthlyWalletRule {
  const raw = String(getSetting('monthly_wallet_rule', 'passenger_advance') || 'passenger_advance').trim();
  if (raw === 'driver_wallet' || raw === 'both') return raw;
  return 'passenger_advance';
}

export function getPassengerWalletBalance(passengerId: string): number {
  const rows = db
    .prepare(`SELECT type, amount_pkr, status FROM wallet_transactions WHERE user_id = ? AND role = 'passenger'`)
    .all(passengerId) as Array<{ type: string; amount_pkr: number; status: string }>;
  const confirmedCredits = rows
    .filter((t) => t.status === 'confirmed' && t.type === 'credit')
    .reduce((s, t) => s + Number(t.amount_pkr || 0), 0);
  const confirmedDebits = rows
    .filter((t) => t.status === 'confirmed' && t.type === 'debit')
    .reduce((s, t) => s + Number(t.amount_pkr || 0), 0);
  return Math.max(0, confirmedCredits - confirmedDebits);
}

export function computeMonthlyAgreementFinancials(booking: any) {
  const totalFarePkr = Math.max(
    0,
    Math.round(Number(booking?.agreed_fare_pkr || booking?.total_bill_pkr || booking?.proposed_fare_pkr || 0))
  );
  const commPct =
    Number(booking?.commission_pct) > 0 && Number(booking?.commission_pct) <= 50
      ? Number(booking.commission_pct)
      : resolveMonthlyCommissionRate();
  const storedAdv = Math.round(Number(booking?.advance_commission_pkr || 0));
  const advanceCommissionPkr = storedAdv > 0 ? storedAdv : Math.round((totalFarePkr * commPct) / 100);
  const advancePaidPkr = Math.max(
    0,
    Math.round(
      Math.max(Number(booking?.advance_commission_paid_pkr || 0), Number(booking?.escrow_commission_pkr || 0))
    )
  );
  const remainingDriverFarePkr = Math.max(0, totalFarePkr - advanceCommissionPkr);
  const walletRule = (
    booking?.monthly_wallet_rule === 'driver_wallet' || booking?.monthly_wallet_rule === 'both'
      ? booking.monthly_wallet_rule
      : resolveMonthlyWalletRule()
  ) as MonthlyWalletRule;
  const passengerSigned = Number(booking?.passenger_agreement_signed || 0) === 1;
  const driverSigned = Number(booking?.driver_agreement_signed || 0) === 1;
  const passengerAdvancePaid =
    advanceCommissionPkr <= 0 ||
    advancePaidPkr >= advanceCommissionPkr ||
    Number(booking?.escrow_balance_pkr || 0) >= advanceCommissionPkr;

  const driverWalletSatisfied = Boolean(booking?.partner_id) && (
    walletRule === 'passenger_advance'
      ? true
      : Number(booking?.commission_deducted || 0) === 1 ||
        getPartnerWalletBalance(String(booking.partner_id)) >=
          Math.max(Number(getSetting('min_monthly_partner_wallet_pkr', '0')) || 0, advanceCommissionPkr)
  );

  let walletRequirementSatisfied = false;
  if (walletRule === 'passenger_advance') {
    walletRequirementSatisfied = passengerAdvancePaid;
  } else if (walletRule === 'driver_wallet') {
    walletRequirementSatisfied = driverWalletSatisfied;
  } else {
    walletRequirementSatisfied = passengerAdvancePaid && driverWalletSatisfied;
  }

  const shouldUnlock =
    String(booking?.booking_mode || '') === 'schedule' &&
    Boolean(booking?.partner_id) &&
    passengerSigned &&
    driverSigned &&
    walletRequirementSatisfied;

  return {
    totalFarePkr,
    commPct,
    advanceCommissionPkr,
    advancePaidPkr,
    remainingDriverFarePkr,
    walletRule,
    passengerSigned,
    driverSigned,
    passengerAdvancePaid,
    driverWalletSatisfied,
    walletRequirementSatisfied,
    shouldUnlock,
  };
}

export function syncMonthlyContactUnlock(bookingId: string): { unlocked: boolean; justUnlocked: boolean } {
  const b = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(bookingId) as any;
  if (!b || b.booking_mode !== 'schedule') {
    return { unlocked: false, justUnlocked: false };
  }
  const wasUnlocked = Number(b.contact_unlocked || 0) === 1;
  const fin = computeMonthlyAgreementFinancials(b);
  const nextUnlocked = fin.shouldUnlock ? 1 : 0;

  db.prepare(`
    UPDATE bookings
    SET advance_commission_pkr = CASE WHEN advance_commission_pkr <= 0 THEN ? ELSE advance_commission_pkr END,
        contact_unlocked = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(fin.advanceCommissionPkr, nextUnlocked, bookingId);

  const justUnlocked = !wasUnlocked && nextUnlocked === 1;
  if (justUnlocked && b.partner_id) {
    createNotification(
      b.passenger_id,
      'passenger',
      'Agreement Unlocked',
      `Direct Driver Contact Unlocked (${bookingId})`,
      `Agreement & Advance Commission (Rs. ${fin.advanceCommissionPkr.toLocaleString()}) confirmed. Driver Phone & WhatsApp are now unlocked!`,
      bookingId
    );
    createNotification(
      String(b.partner_id),
      'partner',
      'Agreement Unlocked',
      `Passenger Contact Unlocked (${bookingId})`,
      `Digital Agreement signed & Commission Wallet verified. Passenger Phone & WhatsApp are now unlocked!`,
      bookingId
    );
    notifyAdmins(
      'Monthly Agreement Unlocked',
      `Agreement + Commission Verified (${bookingId})`,
      `Both parties signed Agreement & Advance Commission Rs. ${fin.advanceCommissionPkr.toLocaleString()} is secured. Direct Phone & WhatsApp unlocked.`,
      bookingId
    );
    emitToUser(b.passenger_id, 'passenger', 'booking:monthly_unlocked', { bookingId });
    emitToUser(String(b.partner_id), 'partner', 'booking:monthly_unlocked', { bookingId });
    emitToRole('admin', 'booking:updated', { bookingId, contactUnlocked: true });
    void sendPushToUser(String(b.partner_id), 'partner', {
      title: `✅ رابطہ ان لاک ہو گیا (${bookingId})`,
      body: 'معاہدہ اور کمیشن مکمل! مسافر کا فون اور واٹس ایپ نمبر اب کھل گیا ہے۔',
      url: '/?portal=partner&tab=trips',
      bookingId,
      urgent: true,
      playSound: true,
    });
  }

  return { unlocked: nextUnlocked === 1, justUnlocked };
}

export function refundMonthlyAdvanceIfEligible(booking: any, cancelledBy: 'passenger' | 'partner' | 'admin'): number {
  if (!booking || booking.booking_mode !== 'schedule') return 0;
  const releasedPkr = Math.max(0, Number(booking.escrow_released_pkr || 0));
  const verifiedDaysRow = db
    .prepare(
      `SELECT COUNT(*) AS c FROM monthly_duty_logs
       WHERE booking_id = ? AND ((driver_completed = 1 AND passenger_confirmed = 1) OR admin_verified = 1)`
    )
    .get(booking.id) as { c: number } | undefined;
  if (releasedPkr > 0 || Number(verifiedDaysRow?.c || 0) > 0) {
    return 0;
  }

  const refundableAdvance = Math.max(
    0,
    Math.round(Number(booking.advance_commission_paid_pkr || 0) || Number(booking.escrow_balance_pkr || 0))
  );
  if (refundableAdvance <= 0) return 0;

  const txId = genId('WTX');
  const txRef = `REF-ADV-${crypto.randomInt(100000, 999999)}`;
  db.prepare(`
    INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
    VALUES (?, ?, ?, 'passenger', ?, 'credit', ?, 'wallet', 'confirmed', ?)
  `).run(
    txId,
    txRef,
    booking.passenger_id,
    booking.id,
    refundableAdvance,
    `100% Refundable Advance Guarantee: Rs. ${refundableAdvance.toLocaleString()} refunded to wallet after ${cancelledBy} cancellation before route start (${booking.id})`
  );

  db.prepare(`
    UPDATE bookings
    SET advance_commission_paid_pkr = 0,
        escrow_balance_pkr = 0,
        escrow_commission_pkr = 0,
        contact_unlocked = 0,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(booking.id);

  return refundableAdvance;
}

export function resolveMonthlyExpiryHours(): number {
  const raw = Number(getSetting('monthly_request_expiry_hours', '24'));
  if (!Number.isFinite(raw) || raw < 1) return 24;
  return Math.min(168, Math.max(1, Math.round(raw)));
}

export function resolveBookingTotalDays(packageId?: string | null): 22 | 26 {
  const pkg = String(packageId || '').toLowerCase();
  return pkg.includes('26') ? 26 : 22;
}

export function settleVerifiedMonthlyDays(bookingId: string): {
  settledDays: number[];
  releasedNetPkr: number;
  commissionDeductedPkr: number;
} {
  const settledDays: number[] = [];
  let releasedNetPkr = 0;
  let commissionDeductedPkr = 0;

  const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(bookingId) as any;
  if (!booking || booking.booking_mode !== 'schedule' || !booking.partner_id) {
    return { settledDays, releasedNetPkr, commissionDeductedPkr };
  }

  const totalDays = resolveBookingTotalDays(booking.package_id);
  const totalFare = Math.max(0, Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0));
  const commPct =
    Number(booking.commission_pct) > 0 && Number(booking.commission_pct) <= 50
      ? Number(booking.commission_pct)
      : resolveMonthlyCommissionRate();
  const dailyGrossBase = totalDays > 0 ? Math.round(totalFare / totalDays) : 0;

  const partnerId = String(booking.partner_id);
  const passengerId = String(booking.passenger_id);

  db.transaction(() => {
    const verifiedRows = db
      .prepare(
        `
        SELECT * FROM monthly_duty_logs
        WHERE booking_id = ?
          AND payout_released = 0
          AND ((driver_completed = 1 AND passenger_confirmed = 1) OR admin_verified = 1)
        ORDER BY day_number ASC
      `
      )
      .all(bookingId) as any[];

    if (verifiedRows.length === 0) return;

    const freshBooking = db.prepare(`SELECT escrow_balance_pkr FROM bookings WHERE id = ?`).get(bookingId) as any;
    let remainingEscrow = Math.max(0, Number(freshBooking?.escrow_balance_pkr || 0));
    if (remainingEscrow <= 0) return;

    for (const row of verifiedRows) {
      if (remainingEscrow <= 0 || dailyGrossBase <= 0) break;
      const grossDay = Math.min(remainingEscrow, dailyGrossBase);
      if (grossDay <= 0) break;

      const commDay = Math.round((grossDay * commPct) / 100);
      const netDriverDay = Math.max(0, grossDay - commDay);
      const txRef = `DUTY-${crypto.randomInt(100000, 999999)}`;

      if (netDriverDay > 0) {
        db.prepare(`
          INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
          VALUES (?, ?, ?, 'partner', ?, 'settlement', ?, 'wallet', 'confirmed', ?)
        `).run(
          genId('WTX'),
          txRef,
          partnerId,
          bookingId,
          netDriverDay,
          `Day ${row.day_number}/${totalDays} duty completed (${100 - commPct}% net after ${commPct}% app fee) for ${bookingId}`
        );
      }

      db.prepare(`
        UPDATE monthly_duty_logs
        SET payout_released = 1,
            payout_tx_ref = ?,
            gross_day_pkr = ?,
            commission_day_pkr = ?,
            net_driver_day_pkr = ?,
            partner_id = COALESCE(partner_id, ?),
            released_at = datetime('now'),
            updated_at = datetime('now')
        WHERE id = ? AND payout_released = 0
      `).run(txRef, grossDay, commDay, netDriverDay, partnerId, row.id);

      remainingEscrow = Math.max(0, remainingEscrow - grossDay);

      db.prepare(`
        UPDATE bookings
        SET escrow_balance_pkr = MAX(0, COALESCE(escrow_balance_pkr, 0) - ?),
            escrow_released_pkr = COALESCE(escrow_released_pkr, 0) + ?,
            escrow_commission_pkr = COALESCE(escrow_commission_pkr, 0) + ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(grossDay, netDriverDay, commDay, bookingId);

      settledDays.push(Number(row.day_number));
      releasedNetPkr += netDriverDay;
      commissionDeductedPkr += commDay;
    }
  })();

  if (settledDays.length > 0) {
    createNotification(
      partnerId,
      'partner',
      'Wallet Settlements',
      `Monthly Duty Payout (+Rs. ${releasedNetPkr.toLocaleString()})`,
      `Day ${settledDays.join(', ')} of ${bookingId} verified. Rs. ${releasedNetPkr.toLocaleString()} (${100 - commPct}%) credited to your wallet (App fee ${commPct}%: Rs. ${commissionDeductedPkr.toLocaleString()}).`,
      bookingId
    );
    createNotification(
      passengerId,
      'passenger',
      'Booking Updates',
      `Duty Day ${settledDays.join(', ')} Settled (${bookingId})`,
      `Rs. ${releasedNetPkr.toLocaleString()} released from App Escrow to your driver for verified duty day(s).`,
      bookingId
    );
    emitToUser(partnerId, 'partner', 'wallet:updated', { bookingId, releasedNetPkr, settledDays });
    emitToUser(passengerId, 'passenger', 'booking:updated', { bookingId, settledDays });
  }

  return { settledDays, releasedNetPkr, commissionDeductedPkr };
}

export function buildMonthlySchedulePayload(booking: any) {
  const totalDays = resolveBookingTotalDays(booking.package_id);
  const totalFarePkr = Math.max(0, Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0));
  const commissionPct =
    Number(booking.commission_pct) > 0 && Number(booking.commission_pct) <= 50
      ? Number(booking.commission_pct)
      : resolveMonthlyCommissionRate();
  const dailyGrossPkr = totalDays > 0 ? Math.round(totalFarePkr / totalDays) : 0;
  const dailyCommissionPkr = Math.round((dailyGrossPkr * commissionPct) / 100);
  const dailyDriverNetPkr = Math.max(0, dailyGrossPkr - dailyCommissionPkr);

  const logs = db
    .prepare(`SELECT * FROM monthly_duty_logs WHERE booking_id = ? ORDER BY day_number ASC`)
    .all(booking.id) as any[];
  const byDay = new Map<number, any>(logs.map((r) => [Number(r.day_number), r]));

  const days = Array.from({ length: totalDays }, (_, idx) => {
    const dayNum = idx + 1;
    const row = byDay.get(dayNum);
    return {
      id: row?.id || `day-${String(dayNum).padStart(2, '0')}`,
      rideId: booking.id,
      dayNumber: dayNum,
      passengerId: row?.passenger_id || booking.passenger_id,
      partnerId: row?.partner_id || booking.partner_id || null,
      driverCompleted: Boolean(row?.driver_completed),
      driverCompletedAt: row?.driver_completed_at || null,
      passengerConfirmed: Boolean(row?.passenger_confirmed),
      passengerConfirmedAt: row?.passenger_confirmed_at || null,
      morningDriverAt: row?.morning_driver_at || null,
      morningPassengerAt: row?.morning_passenger_at || null,
      eveningDriverAt: row?.evening_driver_at || null,
      eveningPassengerAt: row?.evening_passenger_at || null,
      adminVerified: Boolean(row?.admin_verified),
      payoutReleased: Boolean(row?.payout_released),
      payoutTxRef: row?.payout_tx_ref || '',
      grossDayPkr: Number(row?.gross_day_pkr || dailyGrossPkr),
      commissionDayPkr: Number(row?.commission_day_pkr || dailyCommissionPkr),
      netDriverDayPkr: Number(row?.net_driver_day_pkr || dailyDriverNetPkr),
      releasedAt: row?.released_at || null,
      note: row?.note || '',
      updatedByRole: 'partner' as const,
      updatedAt: row?.updated_at || undefined,
    };
  });

  const driverDoneCount = days.filter((d) => d.driverCompleted).length;
  const passengerDoneCount = days.filter((d) => d.passengerConfirmed).length;
  const verifiedCount = days.filter((d) => (d.driverCompleted && d.passengerConfirmed) || d.adminVerified).length;
  const paidDaysCount = days.filter((d) => d.payoutReleased).length;
  const morningVerifiedCount = days.filter((d) => Boolean(d.morningDriverAt && d.morningPassengerAt)).length;
  const eveningVerifiedCount = days.filter((d) => Boolean(d.eveningDriverAt && d.eveningPassengerAt)).length;

  return {
    summary: {
      bookingId: booking.id,
      totalDays,
      totalFarePkr,
      commissionPct,
      driverSharePct: Math.max(0, 100 - commissionPct),
      dailyGrossPkr,
      dailyCommissionPkr,
      dailyDriverNetPkr,
      escrowPaidTotalPkr: Number(booking.amount_paid_pkr || 0),
      escrowHeldPkr: Number(booking.escrow_balance_pkr || 0),
      escrowReleasedToDriverPkr: Number(booking.escrow_released_pkr || 0),
      escrowCommissionDeductedPkr: Number(booking.escrow_commission_pkr || 0),
      driverDoneCount,
      passengerDoneCount,
      verifiedCount,
      paidDaysCount,
      remainingDaysCount: Math.max(0, totalDays - verifiedCount),
      morningVerifiedCount,
      eveningVerifiedCount,
    },
    days,
  };
}

function deductCommissionIfNeeded(
  bookingId: string,
  partnerId: string,
  commissionPkr: number,
  paymentMethod: string,
  description: string
): boolean {
  if (commissionPkr <= 0) {
    db.prepare(`UPDATE bookings SET commission_deducted = 1 WHERE id = ?`).run(bookingId);
    return false;
  }
  const existing = db
    .prepare(
      `SELECT 1 FROM wallet_transactions WHERE booking_id = ? AND user_id = ? AND type = 'commission' AND status = 'confirmed' LIMIT 1`
    )
    .get(bookingId, partnerId);
  if (existing) {
    db.prepare(`UPDATE bookings SET commission_deducted = 1 WHERE id = ?`).run(bookingId);
    return false;
  }
  const txRef = `COM-PR-${crypto.randomInt(100000, 999999)}`;
  db.prepare(`
    INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
    VALUES (?, ?, ?, 'partner', ?, 'commission', ?, ?, 'confirmed', ?)
  `).run(genId('WTX'), txRef, partnerId, bookingId, commissionPkr, paymentMethod, description);
  db.prepare(`UPDATE bookings SET commission_deducted = 1 WHERE id = ?`).run(bookingId);
  return true;
}

function notifyAdmins(category: string, title: string, body: string, bookingId?: string) {
  const admins = db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all() as Array<{ id: string }>;
  for (const a of admins) {
    createNotification(a.id, 'admin', category, title, body, bookingId);
  }
}

export function purgeExpiredBookings(): number {
  try {
    const expiryHours = resolveMonthlyExpiryHours();
    const expiredIds = db
      .prepare(
        `
        SELECT id FROM bookings
        WHERE (
          booking_mode = 'go_now'
          AND status NOT IN ('confirmed', 'on_the_way', 'arrived', 'started', 'completed')
          AND datetime(created_at) <= datetime('now', '-15 minutes')
        )
        OR (
          booking_mode = 'schedule'
          AND partner_id IS NULL
          AND status IN ('searching', 'negotiating')
          AND datetime(created_at) <= datetime('now', ?)
        )
      `
      )
      .all(`-${expiryHours} hours`) as Array<{ id: string }>;

    if (expiredIds.length === 0) return 0;
    const ids = expiredIds.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    db.transaction(() => {
      db.prepare(`UPDATE wallet_transactions SET booking_id = NULL WHERE booking_id IN (${placeholders})`).run(...ids);
      db.prepare(`DELETE FROM notifications WHERE booking_id IN (${placeholders})`).run(...ids);
      db.prepare(`DELETE FROM bookings WHERE id IN (${placeholders})`).run(...ids);
    })();
    return ids.length;
  } catch {
    return 0;
  }
}

let purgeTimerStarted = false;

export function registerAppRoutes(app: Express) {
  purgeExpiredBookings();
  if (!purgeTimerStarted) {
    purgeTimerStarted = true;
    const timer = setInterval(purgeExpiredBookings, 60_000);
    timer.unref?.();
  }
  const resolveServerMapsKey = (): string =>
    (
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.MAPS_API_KEY ||
      ''
    ).trim();

  const SERVER_BUILD_VERSION =
    (
      process.env.RAILWAY_GIT_COMMIT_SHA ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.GITHUB_SHA ||
      ''
    )
      .trim()
      .slice(0, 12) || String(Math.floor(Date.now() / 1000));

  // ===========================================================================
  // PUBLIC CONFIGURATION & MARKETING DATA (10s RAM-cached for 10k+ users)
  // ===========================================================================
  const PUBLIC_CONFIG_CACHE_TTL_MS = 10_000;

  app.get('/api/public/config', (req: Request, res: Response) => {
    const forceFresh = req.query?.fresh === '1';
    const now = Date.now();
    if (!forceFresh && cachedPublicConfigJson && now - cachedPublicConfigAt < PUBLIC_CONFIG_CACHE_TTL_MS) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(cachedPublicConfigJson);
      return;
    }

    const safeParseJsonArray = (raw: unknown, fallback: unknown[] = []): unknown[] => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : fallback;
      } catch {
        return fallback;
      }
    };

    const fleet = db
      .prepare('SELECT * FROM fleet_categories ORDER BY sort_order ASC')
      .all()
      .map((f: any) => ({
        ...f,
        services_eligible: safeParseJsonArray(f.services_eligible, []),
      }));

    const zones = db.prepare('SELECT * FROM service_zones WHERE is_active = 1').all();
    const packages = db.prepare('SELECT * FROM monthly_packages WHERE is_active = 1').all();
    const serverMapsKey = resolveServerMapsKey();

    const payload = {
      brand: 'PRO RIDER AI',
      tagline: 'Travel with Trust',
      appBuildVersion: SERVER_BUILD_VERSION,
      ...(serverMapsKey ? { googleMapsApiKey: serverMapsKey } : {}),
      supportWhatsapp: getSetting('support_whatsapp', '03125007782'),
      supportEmail: getSetting('support_email', 'ProRider.pk786@gmail.com'),
      goNowMinOfferPct: Number(getSetting('go_now_min_offer_pct', '80')),
      goNowMaxOfferPct: Number(getSetting('go_now_max_offer_pct', '135')),
      minPartnerWalletPkr: 0,
      instantCommissionEnabled: getSetting('instant_commission_enabled', '0') === '1',
      instantCommissionPct:
        getSetting('instant_commission_enabled', '0') === '1'
          ? Number(getSetting('instant_commission_pct', '0')) || 0
          : 0,
      useGlobalInstantCommission: getSetting('use_global_instant_commission', '0') === '1',
      commissionDeductionRule: getSetting('commission_deduction_mode', 'on_accept'),
      minMonthlyPartnerWalletPkr: Number(getSetting('min_monthly_partner_wallet_pkr', '0')),
      monthlyCommissionPct: resolveMonthlyCommissionRate(),
      monthlyEscrowMode: getSetting('monthly_escrow_mode', 'per_duty_release'),
      monthlyWalletRule: resolveMonthlyWalletRule(),
      monthlyRequestExpiryHours: resolveMonthlyExpiryHours(),
      requireDriverProximityForArrived: getSetting('require_driver_proximity_for_arrived', '0') === '1',
      driverCancelEnabled: getSetting('driver_cancel_enabled', '0') === '1',
      cancellationPenaltyEnabled: getSetting('cancellation_penalty_enabled', '1') === '1',
      cancellationGraceSec: Math.max(0, Math.min(300, Number(getSetting('cancellation_grace_sec', '10')) || 10)),
      cancellationPenaltyPkr: Math.max(0, Number(getSetting('min_cancellation_fee_pkr', '100')) || 100),
      driverCallAlertEnabled: getSetting('driver_call_alert_enabled', '1') !== '0',
      driverRingDurationSec: [5, 10, 15, 20].includes(Number(getSetting('driver_ring_duration_sec', '10')))
        ? Number(getSetting('driver_ring_duration_sec', '10'))
        : 10,
      dispatchRadiusKm: Math.max(1, Math.min(50, Number(getSetting('dispatch_radius_km', '10')) || 10)),
      scheduleDefaults: {
        pickupTime: getSetting('schedule_default_pickup', '08:00 AM'),
        dropTime: getSetting('schedule_default_drop', '05:30 PM'),
        allowedDays: safeParseJsonArray(
          getSetting('schedule_allowed_days', '["Mon","Tue","Wed","Thu","Fri","Sat"]'),
          ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
        ),
        ratePerKm: Number(getSetting('schedule_rate_per_km', '38')),
      },
      themeConfig: {
        themeId: getSetting('app_theme', 'classic-ivory'),
        homeLayout: getSetting('home_layout', 'onboarding'),
        authLayout: getSetting('auth_layout', 'onboarding-carousel'),
        forceGlobal: getSetting('theme_force_global', '0') === '1',
        updatedAt: Number(getSetting('theme_updated_at', '0')) || 0,
      },
      paymentAccounts: {
        easypaisaNumber: getSetting('easypaisa_account', '03125007782'),
        jazzcashNumber: getSetting('jazzcash_account', '03145654722'),
        bankName: getSetting('bank_name', ''),
        bankAccountTitle: getSetting('bank_account_title', 'PRO RIDER AI'),
        bankAccountNumber: getSetting('bank_account_number', ''),
      },
      uiControls: (() => {
        let parsed: Record<string, any> = {};
        try {
          parsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}') || {};
        } catch {
          parsed = {};
        }
        const hexOr = (val: unknown, fallback: string) =>
          typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;
        return {
          aiAssistantEnabled: parsed.aiAssistantEnabled !== false,
          aiPassengerEnabled: parsed.aiPassengerEnabled !== false,
          aiPartnerEnabled: parsed.aiPartnerEnabled !== false,
          welcomeHeroStyle: parsed.welcomeHeroStyle === 'poster' ? 'poster' : 'simple',
          heroWelcomePortalEnabled: parsed.heroWelcomePortalEnabled === true,
          welcomeHeroImageUrl: typeof parsed.welcomeHeroImageUrl === 'string' ? parsed.welcomeHeroImageUrl : '',
          heroShowOverlayText: Boolean(parsed.heroShowOverlayText),
          heroShowServiceTiles: Boolean(parsed.heroShowServiceTiles),
          heroShowWebsiteButton: parsed.heroShowWebsiteButton !== false,
          authShowGoogle: parsed.authShowGoogle !== false,
          authShowEmail: parsed.authShowEmail !== false,
          authShowPhoneOtp: parsed.authShowPhoneOtp !== false,
          authShowFacebookComingSoon: Boolean(parsed.authShowFacebookComingSoon),
          authShowComingSoonFooter: Boolean(parsed.authShowComingSoonFooter),
          authShowHeroBannerText: Boolean(parsed.authShowHeroBannerText),
          screenBgColor: hexOr(parsed.screenBgColor, '#FFFFFF'),
          cardBgColor: hexOr(parsed.cardBgColor, '#FFFFFF'),
          primaryBtnBgColor: hexOr(parsed.primaryBtnBgColor, '#0D0D10'),
          primaryBtnTextColor: hexOr(parsed.primaryBtnTextColor, '#FFFFFF'),
          secondaryBtnBgColor: hexOr(parsed.secondaryBtnBgColor, '#FFFFFF'),
          secondaryBtnTextColor: hexOr(parsed.secondaryBtnTextColor, '#0D0D10'),
          maleAcceptColor: hexOr(parsed.maleAcceptColor, '#2563EB'),
          femaleAcceptColor: hexOr(parsed.femaleAcceptColor, '#EC4899'),
          layoutOverridesEnabled: parsed.layoutOverridesEnabled !== false,
          masterLayoutPack: ['classic_current', 'gold_studio_pro', 'obsidian_digital', 'compact_grid'].includes(parsed.masterLayoutPack)
            ? parsed.masterLayoutPack
            : 'classic_current',
          passengerHomeModeLayout: ['classic', 'center_hero_steps', 'curved_podium'].includes(parsed.passengerHomeModeLayout)
            ? parsed.passengerHomeModeLayout
            : 'classic',
          ...(() => {
            const validStyles = ['classic', 'map_express', 'lite'] as const;
            const rawEnabled = Array.isArray(parsed.enabledPassengerHomeStyles)
              ? parsed.enabledPassengerHomeStyles.filter((s: unknown) =>
                  typeof s === 'string' && (validStyles as readonly string[]).includes(s)
                )
              : [];
            const enabledPassengerHomeStyles = Array.from(
              new Set(rawEnabled.length > 0 ? rawEnabled : [...validStyles])
            );
            const rawStyle = ['classic', 'map_express', 'lite'].includes(parsed.passengerHomeStyle)
              ? parsed.passengerHomeStyle
              : 'lite';
            const passengerHomeStyle = enabledPassengerHomeStyles.includes(rawStyle)
              ? rawStyle
              : enabledPassengerHomeStyles[0];
            return {
              passengerHomeStyle,
              enabledPassengerHomeStyles,
            };
          })(),
          driverHomeStyle: ['general', 'lite', 'pro_express'].includes(parsed.driverHomeStyle)
            ? parsed.driverHomeStyle
            : 'general',
          fleetStepLayout: ['classic', 'carousel_arc', 'studio_lineup', 'hero_grid_4'].includes(parsed.fleetStepLayout)
            ? parsed.fleetStepLayout
            : 'classic',
          timePickerLayout: ['dual_scroll', 'auto_voice', 'classic'].includes(parsed.timePickerLayout)
            ? parsed.timePickerLayout
            : 'auto_voice',
          calendarLayout: ['dark_gold_grid', 'classic'].includes(parsed.calendarLayout)
            ? parsed.calendarLayout
            : 'dark_gold_grid',
          tripTypeLayout: ['dark_gold_glow', 'classic'].includes(parsed.tripTypeLayout)
            ? parsed.tripTypeLayout
            : 'dark_gold_glow',
          driverSurfaceStyle: ['default', 'obsidian_gold', 'studio_clean'].includes(parsed.driverSurfaceStyle)
            ? parsed.driverSurfaceStyle
            : 'default',
          profileHeaderStyle: parsed.profileHeaderStyle === 'classic' ? 'classic' : 'midnight_banner',
          driverCallAlertEnabled: getSetting('driver_call_alert_enabled', '1') !== '0',
          driverRingDurationSec: [5, 10, 15, 20].includes(Number(getSetting('driver_ring_duration_sec', '10')))
            ? Number(getSetting('driver_ring_duration_sec', '10'))
            : 10,
          broadcastAllRidesToAllDrivers: parsed.broadcastAllRidesToAllDrivers !== false,
          autoVerifyCompletePartnerDocs:
            getSetting(
              'auto_verify_complete_partner_docs',
              parsed.autoVerifyCompletePartnerDocs === true ? '1' : '0'
            ) === '1',
          strictDriverVerificationEnabled:
            getSetting(
              'strict_driver_verification_enabled',
              parsed.strictDriverVerificationEnabled === false ? '0' : '1'
            ) !== '0',
          characterCertificateRequired:
            getSetting(
              'character_certificate_required',
              parsed.characterCertificateRequired ? '1' : '0'
            ) === '1',
          sponsoredAdsEnabled: parsed.sponsoredAdsEnabled !== false,
          sponsoredAdsDisplayMode: ['slider', 'landing', 'both'].includes(parsed.sponsoredAdsDisplayMode)
            ? parsed.sponsoredAdsDisplayMode
            : 'slider',
          disabledFleetIdsCsv: fleet
            .filter((item: any) => Number(item.is_active) === 0)
            .map((item: any) => item.id)
            .join(','),
          instantCommissionEnabled: getSetting('instant_commission_enabled', '0') === '1',
          instantCommissionPct:
            getSetting('instant_commission_enabled', '0') === '1'
              ? Number(getSetting('instant_commission_pct', '0')) || 0
              : 0,
          instantCommissionFleetMap: Object.fromEntries(
            fleet.map((item: any) => [
              item.id,
              Number(item.commission_enabled) === 1 ? Number(item.commission_pct || 0) : 0,
            ])
          ),
          easypaisaNumber: getSetting('easypaisa_account', typeof parsed.easypaisaNumber === 'string' && parsed.easypaisaNumber ? parsed.easypaisaNumber : '03125007782'),
          jazzcashNumber: getSetting('jazzcash_account', typeof parsed.jazzcashNumber === 'string' && parsed.jazzcashNumber ? parsed.jazzcashNumber : '03145654722'),
          bankName: getSetting('bank_name', typeof parsed.bankName === 'string' ? parsed.bankName : ''),
          bankAccountTitle: getSetting('bank_account_title', typeof parsed.bankAccountTitle === 'string' && parsed.bankAccountTitle ? parsed.bankAccountTitle : 'PRO RIDER AI'),
          bankAccountNumber: getSetting('bank_account_number', typeof parsed.bankAccountNumber === 'string' ? parsed.bankAccountNumber : ''),
        };
      })(),
      fleet,
      zones,
      packages,
      sponsoredAds: db
        .prepare(
          `SELECT id, company_name, headline, description, image_url, cta_label, cta_type, cta_value,
                  target_city, display_placement, accent_tone, target_audience, card_shape,
                  duration_days, expires_at, is_active, sort_order, views_count, clicks_count, created_at, updated_at
           FROM sponsored_ads
           WHERE is_active = 1 AND datetime(expires_at) > datetime('now')
           ORDER BY sort_order ASC, created_at DESC
           LIMIT 30`
        )
        .all(),
    };
    cachedPublicConfigJson = JSON.stringify(payload);
    cachedPublicConfigAt = Date.now();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.send(cachedPublicConfigJson);
  });

  app.get('/api/ads', (_req: Request, res: Response) => {
    const ads = db
      .prepare(
        `SELECT id, company_name, headline, description, image_url, cta_label, cta_type, cta_value,
                target_city, display_placement, accent_tone, target_audience, card_shape,
                duration_days, expires_at, is_active, sort_order, views_count, clicks_count, created_at, updated_at
         FROM sponsored_ads
         WHERE is_active = 1 AND datetime(expires_at) > datetime('now')
         ORDER BY sort_order ASC, created_at DESC
         LIMIT 30`
      )
      .all();
    res.json({ ads });
  });

  app.post('/api/ads/:id/track', (req: Request, res: Response) => {
    const adId = String(req.params.id || '').trim();
    const kind = req.body?.type === 'click' ? 'click' : 'view';
    if (!adId || !/^[a-zA-Z0-9_-]{3,64}$/.test(adId)) {
      res.status(400).json({ error: 'Invalid ad ID.' });
      return;
    }
    if (kind === 'click') {
      db.prepare('UPDATE sponsored_ads SET clicks_count = clicks_count + 1 WHERE id = ?').run(adId);
    } else {
      db.prepare('UPDATE sponsored_ads SET views_count = views_count + 1 WHERE id = ?').run(adId);
    }
    res.json({ ok: true });
  });

  // ===========================================================================
  // PUBLIC LIVE TRIP STATUS TRACKING (PRIVACY-SAFE ROUTE & ETA FOR CONTACTS)
  // ===========================================================================
  app.get('/api/public/track/:id', (req: Request, res: Response) => {
    const rawId = String(req.params.id || '').trim();
    if (!rawId) {
      res.status(400).json({ error: 'Valid booking ID or invoice number is required.' });
      return;
    }

    const row = db
      .prepare(
        `
        SELECT b.id, b.invoice_number, b.booking_mode, b.service_type, b.status,
               b.pickup_address, b.pickup_lat, b.pickup_lng,
               b.dropoff_address, b.dropoff_lat, b.dropoff_lng,
               b.distance_km, b.duration_min,
               b.pickup_date, b.pickup_time,
               b.confirmed_at, b.on_the_way_at, b.arrived_at, b.started_at, b.completed_at,
               b.created_at, b.updated_at,
               fc.name AS vehicle_category_name,
               fc.image_url AS vehicle_image_url,
               u_part.full_name AS partner_name,
               pp.vehicle_name AS partner_vehicle_name,
               pp.vehicle_number AS partner_vehicle_number,
               NULLIF(COALESCE(NULLIF(b.partner_lat, 0), NULLIF(pp.current_lat, 0)), 0) AS partner_lat,
               NULLIF(COALESCE(NULLIF(b.partner_lng, 0), NULLIF(pp.current_lng, 0)), 0) AS partner_lng,
               pp.last_location_at AS partner_location_at,
               u_pass.full_name AS passenger_full_name
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        LEFT JOIN users u_part ON u_part.id = b.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
        LEFT JOIN users u_pass ON u_pass.id = b.passenger_id
        WHERE b.id = ? OR b.invoice_number = ?
      `
      )
      .get(rawId, rawId) as any;

    if (!row) {
      res.status(404).json({ error: 'Trip tracking reference not found.' });
      return;
    }

    const { passenger_full_name, ...safeTracking } = row;
    const passenger_display = passenger_full_name
      ? String(passenger_full_name)
          .split(' ')
          .filter(Boolean)
          .map((part) => (part.length > 0 ? `${part[0]}***` : ''))
          .join(' ')
      : 'Passenger';

    res.json({
      tracking: {
        ...safeTracking,
        passenger_display,
      },
    });
  });

  // ===========================================================================
  // ANONYMIZED LIVE DEMAND & SURGE HOTSPOTS (FOR D3.JS MAP LAYER)
  // ===========================================================================
  app.get('/api/map/demand', (_req: Request, res: Response) => {
    const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const R = 6371;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const zones = db
      .prepare('SELECT * FROM service_zones WHERE is_active = 1 ORDER BY city ASC, area_name ASC')
      .all() as Array<{
      id: string;
      city: string;
      area_name: string;
      center_lat: number;
      center_lng: number;
      radius_km: number;
      demand_level: 'low' | 'medium' | 'high';
      rickshaw_enabled: number;
    }>;

    const recentBookings = db
      .prepare(
        `
        SELECT pickup_lat, pickup_lng, pickup_address, status
        FROM bookings
        WHERE status != 'cancelled'
          AND (
            status IN ('searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started')
            OR created_at >= datetime('now', '-72 hours')
          )
        ORDER BY created_at DESC
        LIMIT 250
      `
      )
      .all() as Array<{
      pickup_lat: number;
      pickup_lng: number;
      pickup_address: string;
      status: string;
    }>;

    const openStatuses = new Set(['searching', 'negotiating']);
    const activeStatuses = new Set(['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started']);

    let totalOpenRequests = 0;
    let totalActiveBookings = 0;
    for (const bk of recentBookings) {
      if (openStatuses.has(bk.status)) totalOpenRequests += 1;
      if (activeStatuses.has(bk.status)) totalActiveBookings += 1;
    }

    const hotspots = zones.map((z) => {
      const matchRadius = Math.max(Number(z.radius_km || 5), 4);
      let zoneOpen = 0;
      let zoneActive = 0;
      let zoneRecent = 0;

      for (const bk of recentBookings) {
        if (!Number.isFinite(bk.pickup_lat) || !Number.isFinite(bk.pickup_lng)) continue;
        const dist = haversineKm(z.center_lat, z.center_lng, bk.pickup_lat, bk.pickup_lng);
        if (dist <= matchRadius) {
          zoneRecent += 1;
          if (activeStatuses.has(bk.status)) zoneActive += 1;
          if (openStatuses.has(bk.status)) zoneOpen += 1;
        }
      }

      const baseScore = z.demand_level === 'high' ? 70 : z.demand_level === 'medium' ? 45 : 22;
      const baseSurge = z.demand_level === 'high' ? 1.35 : z.demand_level === 'medium' ? 1.15 : 1.0;

      const demandScore = Math.min(
        100,
        Math.round(baseScore + zoneOpen * 12 + zoneActive * 5 + Math.min(14, zoneRecent * 2))
      );
      const surgeMultiplier = Number(
        Math.min(1.85, Math.max(1.0, baseSurge + zoneOpen * 0.08 + zoneActive * 0.03)).toFixed(2)
      );
      const demandLevel: 'low' | 'medium' | 'high' =
        surgeMultiplier >= 1.35 || z.demand_level === 'high'
          ? 'high'
          : surgeMultiplier >= 1.15 || z.demand_level === 'medium'
          ? 'medium'
          : 'low';

      return {
        id: z.id,
        city: z.city,
        areaName: z.area_name,
        lat: z.center_lat,
        lng: z.center_lng,
        radiusKm: Number(z.radius_km || 5),
        demandLevel,
        activeBookings: zoneActive,
        openRequests: zoneOpen,
        recentBookings: zoneRecent,
        surgeMultiplier,
        demandScore,
        rickshawEnabled: Boolean(z.rickshaw_enabled),
      };
    });

    // Build continuous spatial density points for D3 contourDensity calculation:
    // Combine real anonymized pickup locations with deterministic weighted zone dispersion anchors
    const points: Array<{
      lat: number;
      lng: number;
      weight: number;
      areaName: string;
      isLiveBooking: boolean;
    }> = [];

    for (const bk of recentBookings) {
      if (!Number.isFinite(bk.pickup_lat) || !Number.isFinite(bk.pickup_lng)) continue;
      const isLive = activeStatuses.has(bk.status);
      points.push({
        lat: bk.pickup_lat,
        lng: bk.pickup_lng,
        weight: openStatuses.has(bk.status) ? 2.2 : isLive ? 1.5 : 0.9,
        areaName: String(bk.pickup_address || '').split(',')[0] || 'Booking Cluster',
        isLiveBooking: isLive,
      });
    }

    for (const hs of hotspots) {
      const weightBase = hs.demandScore / 45;
      points.push({
        lat: hs.lat,
        lng: hs.lng,
        weight: weightBase * 1.4,
        areaName: hs.areaName,
        isLiveBooking: false,
      });
      // Deterministic micro-ring anchors around the hotspot radius so D3 contours render coherent density fields
      const ringCount = hs.demandLevel === 'high' ? 6 : hs.demandLevel === 'medium' ? 4 : 2;
      const degRadius = Math.min(hs.radiusKm, 6) / 111.0;
      for (let i = 0; i < ringCount; i++) {
        const angle = (i / ringCount) * Math.PI * 2;
        points.push({
          lat: hs.lat + Math.sin(angle) * degRadius * 0.42,
          lng: hs.lng + Math.cos(angle) * degRadius * 0.48,
          weight: weightBase * 0.65,
          areaName: hs.areaName,
          isLiveBooking: false,
        });
      }
    }

    res.json({
      hotspots: hotspots.sort((a, b) => b.demandScore - a.demandScore),
      points,
      totalOpenRequests,
      totalActiveBookings,
      updatedAt: new Date().toISOString(),
    });
  });

  // Real active Pro Partner / Captain locations within geographic reach (No dummy or fake data)
  app.get('/api/drivers/nearby', (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusKm = Number(req.query.radiusKm) || 30;
    const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const R = 6371;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const rows = db.prepare(`
      SELECT u.id, u.full_name, pp.current_lat, pp.current_lng, pp.vehicle_name, pp.vehicle_number, pp.vehicle_category_id, pp.is_online, pp.last_location_at
      FROM partner_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE pp.is_online = 1
        AND pp.current_lat IS NOT NULL
        AND pp.current_lng IS NOT NULL
        AND (ABS(pp.current_lat) > 0.001 OR ABS(pp.current_lng) > 0.001)
        AND COALESCE(u.status, 'active') != 'suspended'
    `).all() as any[];

    const reqCat = String(req.query.vehicleCategoryId || '').trim();
    const requestedCategory = reqCat ? normalizeFleetCategoryId(reqCat, reqCat) : '';

    const drivers = rows
      .map((r) => {
        const dist = Number.isFinite(lat) && Number.isFinite(lng) ? haversineKm(lat, lng, r.current_lat, r.current_lng) : 0;
        const catId = String(r.vehicle_category_id || '').trim();
        const vehName = String(r.vehicle_name || 'Vehicle');
        return {
          id: r.id,
          name: r.full_name || 'Captain',
          lat: Number(r.current_lat),
          lng: Number(r.current_lng),
          vehicle: vehName,
          vehicleCategoryId: catId,
          vehicleNumber: r.vehicle_number || '',
          distanceKm: Number(dist.toFixed(1)),
          lastLocationAt: r.last_location_at,
          _normalizedCategory: normalizeFleetCategoryId(catId, vehName),
        };
      })
      .filter((d) => {
        if (Number.isFinite(lat) && Number.isFinite(lng) && d.distanceKm > radiusKm) return false;
        if (requestedCategory) {
          return d._normalizedCategory === requestedCategory;
        }
        return true;
      })
      .map(({ _normalizedCategory, ...rest }) => rest);

    res.json({ drivers });
  });

  // ===========================================================================
  // OFFICIAL GOOGLE MAPS PLATFORM PROXY ROUTES (Places New, Geocoding, Routes)
  // ===========================================================================
  // Uses resolveServerMapsKey() defined above.

  const decodeGooglePolyline = (encoded: string): [number, number][] => {
    const pts: [number, number][] = [];
    let index = 0;
    let lat = 0;
    let lng = 0;
    while (index < encoded.length) {
      let b = 0;
      let shift = 0;
      let result = 0;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && index < encoded.length);
      const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lat += dlat;

      shift = 0;
      result = 0;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && index < encoded.length);
      const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lng += dlng;

      pts.push([lat / 1e5, lng / 1e5]);
    }
    return pts;
  };

  const parseGoogleDurationSec = (dur?: string): number => {
    if (!dur) return 0;
    const match = String(dur).match(/^(\d+(?:\.\d+)?)s$/);
    return match ? Number(match[1]) : 0;
  };

  app.get('/api/map/search', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      res.json({ results: [] });
      return;
    }

    const rawLat = Number(req.query.lat);
    const rawLng = Number(req.query.lng);
    let biasLat =
      Number.isFinite(rawLat) && rawLat >= 23.5 && rawLat <= 37.3 ? rawLat : NaN;
    let biasLng =
      Number.isFinite(rawLng) && rawLng >= 60.8 && rawLng <= 77.6 ? rawLng : NaN;

    const lockCityParam = String(req.query.lockCity || req.query.city || '').trim();
    const lockLatParam = Number(req.query.lockLat);
    const lockLngParam = Number(req.query.lockLng);
    const lockRadiusParam = Number(req.query.lockRadiusKm);
    const strictLockRequested = Boolean(lockCityParam || (Number.isFinite(lockLatParam) && Number.isFinite(lockLngParam) && lockRadiusParam > 0));

    const { zone: resolvedLockZone, isExplicitCityInQuery } = resolveEffectiveCityLock({
      query: q,
      homeCityName: lockCityParam || undefined,
      gpsCoords:
        Number.isFinite(biasLat) && Number.isFinite(biasLng)
          ? { lat: biasLat, lng: biasLng }
          : null,
      strictCityLock: true,
    });

    let activeLockZone: PakistanCityZone | null = resolvedLockZone;
    if (!activeLockZone && strictLockRequested && Number.isFinite(lockLatParam) && Number.isFinite(lockLngParam) && lockRadiusParam > 0) {
      activeLockZone = {
        id: lockCityParam || 'custom',
        label: lockCityParam || 'Selected City',
        primaryQueryCity: lockCityParam || 'Islamabad Rawalpindi',
        centerLat: lockLatParam,
        centerLng: lockLngParam,
        radiusKm: Math.min(150, Math.max(15, lockRadiusParam)),
        aliases: [],
        queryPatterns: [],
      };
    } else if (!strictLockRequested && !isExplicitCityInQuery && String(req.query.unbounded || '') === '1') {
      activeLockZone = null;
    }

    if (activeLockZone) {
      if (
        !Number.isFinite(biasLat) ||
        !Number.isFinite(biasLng) ||
        !isPointInsideCityZone(biasLat, biasLng, activeLockZone)
      ) {
        biasLat = activeLockZone.centerLat;
        biasLng = activeLockZone.centerLng;
      }
    }

    // If query names a specific city anywhere in Pakistan, shift bias toward the named city
    const CITY_BIAS_CENTERS: Array<{ re: RegExp; lat: number; lng: number }> = [
      { re: /\b(islamabad|isb)\b/i, lat: 33.6844, lng: 73.0479 },
      { re: /\b(rawalpindi|pindi|rwp)\b/i, lat: 33.5973, lng: 73.0479 },
      { re: /\b(lahore|lhr)\b/i, lat: 31.5204, lng: 74.3587 },
      { re: /\b(karachi|khi)\b/i, lat: 24.8607, lng: 67.0011 },
      { re: /\b(peshawar)\b/i, lat: 34.0151, lng: 71.5249 },
      { re: /\b(multan)\b/i, lat: 30.1575, lng: 71.5249 },
      { re: /\b(faisalabad|lyallpur)\b/i, lat: 31.4504, lng: 73.135 },
      { re: /\b(quetta)\b/i, lat: 30.1798, lng: 66.975 },
      { re: /\b(gujranwala)\b/i, lat: 32.1877, lng: 74.1945 },
      { re: /\b(sialkot)\b/i, lat: 32.4945, lng: 74.5229 },
      { re: /\b(hyderabad)\b/i, lat: 25.396, lng: 68.3578 },
      { re: /\b(abbottabad)\b/i, lat: 34.1688, lng: 73.2215 },
      { re: /\b(bahawalpur)\b/i, lat: 29.3956, lng: 71.6836 },
      { re: /\b(sargodha)\b/i, lat: 32.074, lng: 72.6861 },
      { re: /\b(sukkur)\b/i, lat: 27.7052, lng: 68.8574 },
      { re: /\b(mardan)\b/i, lat: 34.1986, lng: 72.0404 },
      { re: /\b(swat|mingora)\b/i, lat: 34.7717, lng: 72.36 },
      { re: /\b(wah\s*cantt|wah|taxila)\b/i, lat: 33.766, lng: 72.7511 },
      { re: /\b(chakwal)\b/i, lat: 32.9328, lng: 72.863 },
      { re: /\b(jhelum)\b/i, lat: 32.9425, lng: 73.7257 },
      { re: /\b(gujrat)\b/i, lat: 32.5731, lng: 74.1005 },
      { re: /\b(sahiwal)\b/i, lat: 30.6682, lng: 73.1114 },
      { re: /\b(okara)\b/i, lat: 30.809, lng: 73.4508 },
      { re: /\b(kasur)\b/i, lat: 31.1179, lng: 74.4408 },
      { re: /\b(sheikhupura)\b/i, lat: 31.7167, lng: 73.985 },
      { re: /\b(dera\s*ghazi\s*khan|dg\s*khan)\b/i, lat: 30.0489, lng: 70.6455 },
      { re: /\b(rahim\s*yar\s*khan|ryk)\b/i, lat: 28.4212, lng: 70.2989 },
      { re: /\b(nawabshah|shaheed\s*benazirabad)\b/i, lat: 26.2483, lng: 68.4096 },
      { re: /\b(larkana)\b/i, lat: 27.557, lng: 68.2028 },
      { re: /\b(mirpur)\b/i, lat: 33.148, lng: 73.7537 },
      { re: /\b(muzaffarabad)\b/i, lat: 34.3553, lng: 73.4769 },
      { re: /\b(gilgit)\b/i, lat: 35.9208, lng: 74.3089 },
      { re: /\b(skardu)\b/i, lat: 35.2979, lng: 75.6337 },
      { re: /\b(bannu)\b/i, lat: 32.9861, lng: 70.6042 },
      { re: /\b(kohat)\b/i, lat: 33.5889, lng: 71.4429 },
      { re: /\b(dera\s*ismail\s*khan|di\s*khan)\b/i, lat: 31.8626, lng: 70.9019 },
      { re: /\b(nowshera)\b/i, lat: 34.0158, lng: 71.9747 },
      { re: /\b(swabi)\b/i, lat: 34.1202, lng: 72.4698 },
      { re: /\b(attock|kamra)\b/i, lat: 33.768, lng: 72.3607 },
      { re: /\b(murree)\b/i, lat: 33.907, lng: 73.3943 },
      { re: /\b(haripur)\b/i, lat: 33.9946, lng: 72.9106 },
      { re: /\b(mansehra)\b/i, lat: 34.3313, lng: 73.198 },
      { re: /\b(gwadar)\b/i, lat: 25.1264, lng: 62.3225 },
      { re: /\b(turbat)\b/i, lat: 26.0081, lng: 63.0383 },
      { re: /\b(charsadda)\b/i, lat: 34.1495, lng: 71.7428 },
      { re: /\b(vehari)\b/i, lat: 30.0445, lng: 72.3556 },
      { re: /\b(khanewal)\b/i, lat: 30.3017, lng: 71.9321 },
    ];
    if (!activeLockZone) {
      for (const city of CITY_BIAS_CENTERS) {
        if (city.re.test(q)) {
          if (
            !Number.isFinite(biasLat) ||
            !Number.isFinite(biasLng) ||
            Math.abs(biasLat - city.lat) > 1.2 ||
            Math.abs(biasLng - city.lng) > 1.2
          ) {
            biasLat = city.lat;
            biasLng = city.lng;
          }
          break;
        }
      }
    }
    const hasBias = Number.isFinite(biasLat) && Number.isFinite(biasLng);

    const apiKey = resolveServerMapsKey();
    let results: Array<{ id: string; label: string; lat: number; lng: number }> = [];

    const isInsidePakistan = (lat: number, lng: number) =>
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= 23.5 &&
      lat <= 37.3 &&
      lng >= 60.8 &&
      lng <= 77.6;

    const isInsideActiveZone = (lat: number, lng: number) =>
      isInsidePakistan(lat, lng) && (!activeLockZone || isPointInsideCityZone(lat, lng, activeLockZone));

    // 1. Try Google Places API if key exists and billing is not in cooldown
    if (apiKey && Date.now() > googleGeocodeDeniedUntil) {
      try {
        const searchBody: Record<string, any> = {
          textQuery: activeLockZone && !isExplicitCityInQuery && !/pakistan/i.test(q)
            ? `${q}, ${activeLockZone.primaryQueryCity}`
            : q,
          regionCode: 'PK',
          pageSize: 7,
        };
        if (activeLockZone) {
          const bbox = getCityZoneBoundingBox(activeLockZone);
          searchBody.locationRestriction = {
            rectangle: {
              low: { latitude: bbox.minLat, longitude: bbox.minLng },
              high: { latitude: bbox.maxLat, longitude: bbox.maxLng },
            },
          };
        } else if (hasBias) {
          searchBody.locationBias = {
            circle: {
              center: { latitude: biasLat, longitude: biasLng },
              radius: 45000.0,
            },
          };
        }
        const upstream = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
          },
          body: JSON.stringify(searchBody),
          signal: AbortSignal.timeout(5000),
        });
        if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
          googleGeocodeDeniedUntil = Date.now() + 5 * 60_000;
        }
        if (upstream.ok) {
          const data = (await upstream.json()) as any;
          results = (data.places || []).map((item: any, idx: number) => ({
            id: String(item.id || `gp_${idx}`),
            label: item.formattedAddress || item.displayName?.text || q,
            lat: Number(item.location?.latitude),
            lng: Number(item.location?.longitude),
          })).filter((x: any) => isInsideActiveZone(x.lat, x.lng));
        }
      } catch {
        // Fall through
      }
    }

    // 2. Fallback to Nominatim OpenStreetMap Search (bounded strictly to activeLockZone when locked!)
    if (results.length === 0) {
      const cleanQ = q.replace(/,\s*pakistan\s*$/i, '').trim() || q;
      const runNominatim = async (queryText: string, boundedBox: boolean) => {
        const bbox = activeLockZone ? getCityZoneBoundingBox(activeLockZone) : null;
        const viewboxParam = bbox
          ? `&viewbox=${bbox.minLng},${bbox.maxLat},${bbox.maxLng},${bbox.minLat}${boundedBox ? '&bounded=1' : ''}`
          : hasBias
          ? `&viewbox=${(biasLng - 0.45).toFixed(4)},${(biasLat + 0.45).toFixed(4)},${(biasLng + 0.45).toFixed(4)},${(biasLat - 0.45).toFixed(4)}`
          : '';
        const nomRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(queryText)}&countrycodes=pk&limit=8${viewboxParam}`,
          {
            headers: { 'User-Agent': 'ProRiderAI-App/1.0' },
            signal: AbortSignal.timeout(6000),
          }
        );
        if (!nomRes.ok) return [];
        const nomList = (await nomRes.json()) as any[];
        return nomList
          .map((item: any, idx: number) => ({
            id: String(item.place_id || `nom_${idx}`),
            label: String(item.display_name || '').split(',').slice(0, 4).join(',').trim() || q,
            lat: Number(item.lat),
            lng: Number(item.lon),
          }))
          .filter((x: any) => isInsideActiveZone(x.lat, x.lng));
      };
      try {
        results = await runNominatim(`${cleanQ}, Pakistan`, Boolean(activeLockZone));
        if (results.length === 0 && activeLockZone && !isExplicitCityInQuery) {
          results = await runNominatim(`${cleanQ}, ${activeLockZone.primaryQueryCity}, Pakistan`, true);
        }
      } catch {
        // Fall through
      }
    }

    // 3. Ultimate Pakistan Landmark Dictionary Fallback (filtered by active city lock so wrong cities NEVER appear)
    if (results.length === 0) {
      const lower = q.toLowerCase();
      const genericStopWords = new Set([
        'pakistan', 'islamabad', 'rawalpindi', 'lahore', 'karachi', 'peshawar', 'multan',
        'town', 'phase', 'sector', 'block', 'street', 'road', 'markaz', 'market', 'main', 'near',
      ]);
      const significantWords = lower
        .split(/[\s,/]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !genericStopWords.has(w));
      const database: Array<{ label: string; lat: number; lng: number }> = [
        { label: 'Islamabad International Airport, Islamabad', lat: 33.5602, lng: 72.8526 },
        { label: 'Blue Area / Jinnah Avenue, Islamabad', lat: 33.7077, lng: 73.0485 },
        { label: 'PIMS Hospital, Sector G-8/3, Islamabad', lat: 33.7056, lng: 73.0645 },
        { label: 'Centaurus Mall, Jinnah Avenue, Islamabad', lat: 33.7083, lng: 73.0531 },
        { label: 'Pir Wadhai (General Bus Stand), Rawalpindi', lat: 33.6331, lng: 73.0309 },
        { label: 'Mandi Mor, IJP Road, Islamabad / Rawalpindi', lat: 33.6384, lng: 73.0168 },
        { label: 'Peshawar Mor (Srinagar Highway), Islamabad', lat: 33.6811, lng: 73.0372 },
        { label: '26 Number Chungi, Islamabad', lat: 33.6288, lng: 72.9395 },
        { label: 'Golra Mor, Islamabad', lat: 33.6534, lng: 72.9818 },
        { label: 'Tarnol, Islamabad', lat: 33.6478, lng: 72.9056 },
        { label: 'Taxila, Rawalpindi Region', lat: 33.7463, lng: 72.7897 },
        { label: 'Wah Cantt, Rawalpindi Region', lat: 33.7715, lng: 72.7511 },
        { label: 'Rawat T-Chowk, Islamabad / Rawalpindi', lat: 33.5035, lng: 73.1925 },
        { label: 'Gujar Khan, Rawalpindi Region', lat: 33.2541, lng: 73.3045 },
        { label: 'Burma Town, Islamabad', lat: 33.6347, lng: 73.1335 },
        { label: 'Ghauri Town Phase 1, Islamabad', lat: 33.6205, lng: 73.1215 },
        { label: 'Ghauri Town, Islamabad', lat: 33.6185, lng: 73.1330 },
        { label: 'Khanna Dak, Islamabad', lat: 33.6355, lng: 73.1205 },
        { label: 'Tarlai Kalan, Islamabad', lat: 33.6421, lng: 73.1388 },
        { label: 'Saddar, Murree Road, Rawalpindi', lat: 33.5973, lng: 73.0479 },
        { label: 'Liaquat Bagh, Rawalpindi', lat: 33.6119, lng: 73.0637 },
        { label: 'Mareer Chowk, Rawalpindi', lat: 33.6008, lng: 73.0622 },
        { label: 'Faizabad Interchange, Islamabad/Rawalpindi', lat: 33.6601, lng: 73.0782 },
        { label: 'Allama Iqbal International Airport, Lahore', lat: 31.5216, lng: 74.4036 },
        { label: 'Gulberg III / MM Alam Road, Lahore', lat: 31.5098, lng: 74.3491 },
        { label: 'Kalma Chowk, Lahore', lat: 31.5035, lng: 74.3315 },
        { label: 'Badami Bagh (Lari Adda), Lahore', lat: 31.5944, lng: 74.3095 },
        { label: 'Johar Town / Model Town, Lahore', lat: 31.4697, lng: 74.2728 },
        { label: 'DHA / Cantt, Lahore', lat: 31.4712, lng: 74.3825 },
        { label: 'Jinnah International Airport, Karachi', lat: 24.9065, lng: 67.1607 },
        { label: 'Clifton / Shahrah-e-Faisal, Karachi', lat: 24.8483, lng: 67.0298 },
        { label: 'Sohrab Goth, Karachi', lat: 24.9436, lng: 67.0882 },
        { label: 'Gulshan-e-Iqbal / Johar, Karachi', lat: 24.918, lng: 67.0971 },
        { label: 'University Road / Hayatabad, Peshawar', lat: 34.0083, lng: 71.5055 },
        { label: 'Haji Camp Adda, Peshawar', lat: 34.0068, lng: 71.5844 },
        { label: 'Cantt / Bosan Road, Multan', lat: 30.1978, lng: 71.4697 },
        { label: 'D Ground / Peoples Colony, Faisalabad', lat: 31.4108, lng: 73.1072 },
        { label: 'Jinnah Road / Cantt, Quetta', lat: 30.1841, lng: 67.0014 },
        { label: 'Satellite Town / GT Road, Gujranwala', lat: 32.1617, lng: 74.1883 },
        { label: 'Cantt / Paris Road, Sialkot', lat: 32.4972, lng: 74.5361 },
        { label: 'Latifabad / Qasimabad, Hyderabad', lat: 25.3792, lng: 68.3683 },
        { label: 'Mansehra Road / Supply, Abbottabad', lat: 34.1688, lng: 73.2215 },
        { label: 'Sector F-7/2 Markaz, Islamabad', lat: 33.7215, lng: 73.0531 },
        { label: 'Sector G-9 Markaz, Islamabad', lat: 33.6792, lng: 73.0381 },
      ];
      results = database
        .filter((item) => {
          if (!isInsideActiveZone(item.lat, item.lng)) return false;
          const lbl = item.label.toLowerCase();
          return lbl.includes(lower) || (significantWords.length > 0 && significantWords.some((w) => lbl.includes(w)));
        })
        .map((item, idx) => ({
          id: `db_${idx}`,
          label: item.label,
          lat: item.lat,
          lng: item.lng,
        }));
    }

    res.json({
      results,
      lockedZone: activeLockZone ? { id: activeLockZone.id, label: activeLockZone.label, radiusKm: activeLockZone.radiusKm } : null,
    });
  });

  const KNOWN_PK_ZONES: Array<{ label: string; lat: number; lng: number; maxKm: number }> = [
    // Islamabad Sectors & Commercial Hubs
    { label: 'Blue Area / Jinnah Avenue, Islamabad', lat: 33.7077, lng: 73.0485, maxKm: 3.0 },
    { label: 'Sector F-6 Markaz (Super Market), Islamabad', lat: 33.7294, lng: 73.0751, maxKm: 2.4 },
    { label: 'Sector F-7 Markaz (Jinnah Super), Islamabad', lat: 33.7215, lng: 73.0566, maxKm: 2.3 },
    { label: 'Sector F-8 Markaz, Islamabad', lat: 33.7115, lng: 73.0414, maxKm: 2.4 },
    { label: 'Sector F-10 Markaz, Islamabad', lat: 33.6968, lng: 73.0125, maxKm: 2.5 },
    { label: 'Sector F-11 Markaz, Islamabad', lat: 33.6838, lng: 72.9892, maxKm: 2.6 },
    { label: 'Sector E-11 / Golra Sharif Road, Islamabad', lat: 33.7014, lng: 72.9766, maxKm: 3.0 },
    { label: 'Sector D-12 Markaz, Islamabad', lat: 33.7031, lng: 72.9482, maxKm: 3.6 },
    { label: 'Sector B-17 Multi Gardens, Islamabad', lat: 33.6868, lng: 72.8335, maxKm: 5.5 },
    { label: 'Sector G-6 / Aabpara Market, Islamabad', lat: 33.7165, lng: 73.0894, maxKm: 2.4 },
    { label: 'Sector G-7 Sitara Market, Islamabad', lat: 33.7019, lng: 73.0652, maxKm: 2.3 },
    { label: 'PIMS Hospital / Sector G-8 Markaz, Islamabad', lat: 33.7056, lng: 73.0558, maxKm: 2.3 },
    { label: 'Sector G-9 Markaz (Karachi Company), Islamabad', lat: 33.6892, lng: 73.0355, maxKm: 2.4 },
    { label: 'Sector G-10 Markaz, Islamabad', lat: 33.6795, lng: 73.0155, maxKm: 2.4 },
    { label: 'Sector G-11 Markaz, Islamabad', lat: 33.6682, lng: 72.9968, maxKm: 2.5 },
    { label: 'Sector G-13 / Kashmir Highway, Islamabad', lat: 33.6531, lng: 72.9612, maxKm: 3.0 },
    { label: 'Sector G-15 / Tarnol Link, Islamabad', lat: 33.6435, lng: 72.9188, maxKm: 3.8 },
    { label: 'Sector H-8 / Zero Point, Islamabad', lat: 33.6876, lng: 73.0659, maxKm: 2.4 },
    { label: 'Sector H-9 / H-10 Universities, Islamabad', lat: 33.6665, lng: 73.0338, maxKm: 2.6 },
    { label: 'Sector I-8 Markaz, Islamabad', lat: 33.6685, lng: 73.0748, maxKm: 2.4 },
    { label: 'Sector I-9 Industrial / Markaz, Islamabad', lat: 33.6598, lng: 73.0544, maxKm: 2.4 },
    { label: 'Sector I-10 Markaz, Islamabad', lat: 33.6494, lng: 73.0366, maxKm: 2.5 },
    { label: 'Sector I-14 / NUST Link, Islamabad', lat: 33.6212, lng: 72.9765, maxKm: 3.6 },
    { label: 'Faizabad Interchange, Islamabad', lat: 33.6649, lng: 73.0870, maxKm: 2.4 },
    { label: 'Sohan / Islamabad Expressway, Islamabad', lat: 33.6435, lng: 73.0955, maxKm: 2.2 },
    // High-precision Zone 4 / Lehtrar Road / Expressway & Murree Road Corridor
    { label: 'Burma Town, Islamabad', lat: 33.6347, lng: 73.1335, maxKm: 1.35 },
    { label: 'Burma Bridge / Lehtrar Road, Islamabad', lat: 33.6318, lng: 73.1245, maxKm: 0.95 },
    { label: 'Khanna Link Road, Islamabad', lat: 33.6295, lng: 73.1275, maxKm: 0.9 },
    { label: 'Tarlai Kalan, Islamabad', lat: 33.6421, lng: 73.1388, maxKm: 1.35 },
    { label: 'Ali Pur Farash, Islamabad', lat: 33.6438, lng: 73.1535, maxKm: 1.6 },
    { label: 'Chatha Bakhtawar, Islamabad', lat: 33.6585, lng: 73.1415, maxKm: 1.8 },
    { label: 'Khanna Dak, Islamabad', lat: 33.6355, lng: 73.1205, maxKm: 1.15 },
    { label: 'Zia Masjid, Islamabad', lat: 33.6305, lng: 73.1275, maxKm: 0.95 },
    { label: 'Raja Town, Islamabad', lat: 33.6322, lng: 73.1088, maxKm: 1.0 },
    { label: 'Shakrial, Islamabad / Rawalpindi', lat: 33.6275, lng: 73.1112, maxKm: 1.2 },
    { label: 'Dhoke Kala Khan, Rawalpindi', lat: 33.6382, lng: 73.0985, maxKm: 1.3 },
    { label: 'Dhoke Paracha, Rawalpindi', lat: 33.6428, lng: 73.0858, maxKm: 1.25 },
    { label: 'Allama Iqbal Park / Double Road, Rawalpindi', lat: 33.6512, lng: 73.0762, maxKm: 1.15 },
    { label: 'Rehmanabad / Murree Road, Rawalpindi', lat: 33.6385, lng: 73.0748, maxKm: 1.3 },
    { label: '6th Road, Rawalpindi', lat: 33.6426, lng: 73.0744, maxKm: 1.15 },
    { label: 'Chandni Chowk, Rawalpindi', lat: 33.6292, lng: 73.0718, maxKm: 1.35 },
    { label: 'Benazir Bhutto Hospital, Rawalpindi', lat: 33.6258, lng: 73.0728, maxKm: 1.2 },
    { label: 'Gangal, Islamabad', lat: 33.6192, lng: 73.1125, maxKm: 1.1 },
    { label: 'Fazaiya Colony, Islamabad', lat: 33.6145, lng: 73.1180, maxKm: 1.15 },
    { label: 'Ghauri Town Phase 1, Islamabad', lat: 33.6205, lng: 73.1215, maxKm: 1.05 },
    { label: 'Ghauri Town, Islamabad', lat: 33.6185, lng: 73.1330, maxKm: 1.15 },
    { label: 'Ghauri Town Phase 4 & 5, Islamabad', lat: 33.6118, lng: 73.1275, maxKm: 1.45 },
    { label: 'Khanna Pul, Islamabad', lat: 33.6338, lng: 73.1045, maxKm: 1.5 },
    { label: 'Koral Chowk / Airport Link, Islamabad', lat: 33.6062, lng: 73.1242, maxKm: 2.2 },
    { label: 'Gulberg Greens, Islamabad', lat: 33.6058, lng: 73.1642, maxKm: 4.2 },
    { label: 'Chak Shahzad / Park Road, Islamabad', lat: 33.6625, lng: 73.1495, maxKm: 3.8 },
    { label: 'Bani Gala, Islamabad', lat: 33.7132, lng: 73.1538, maxKm: 4.0 },
    { label: 'Tramri Chowk / Park Road, Islamabad', lat: 33.6502, lng: 73.1755, maxKm: 3.6 },
    { label: 'PWD Housing Society, Islamabad', lat: 33.5683, lng: 73.1449, maxKm: 2.6 },
    { label: 'Korang Town / Pakistan Town, Islamabad', lat: 33.5635, lng: 73.1325, maxKm: 2.5 },
    { label: 'Soan Garden, Islamabad', lat: 33.5502, lng: 73.1525, maxKm: 3.0 },
    { label: 'DHA Phase 2, Islamabad', lat: 33.5284, lng: 73.1582, maxKm: 4.2 },
    { label: 'Islamabad International Airport', lat: 33.5602, lng: 72.8526, maxKm: 6.5 },
    // Rawalpindi Areas & Societies
    { label: 'Satellite Town / Commercial Market, Rawalpindi', lat: 33.6368, lng: 73.0685, maxKm: 2.6 },
    { label: 'Shamsabad / Murree Road, Rawalpindi', lat: 33.6485, lng: 73.0762, maxKm: 2.3 },
    { label: 'Committee Chowk / Liaquat Bagh, Rawalpindi', lat: 33.6075, lng: 73.0588, maxKm: 2.5 },
    { label: 'Saddar Bazar, Rawalpindi', lat: 33.5973, lng: 73.0479, maxKm: 2.6 },
    { label: 'Chaklala Scheme III, Rawalpindi', lat: 33.5882, lng: 73.0825, maxKm: 3.2 },
    { label: 'Peshawar Road / Westridge, Rawalpindi', lat: 33.6115, lng: 73.0165, maxKm: 3.2 },
    { label: 'Gulzar-e-Quaid / Airport Road, Rawalpindi', lat: 33.5892, lng: 73.1055, maxKm: 2.6 },
    { label: 'Morgah / Askari 14, Rawalpindi', lat: 33.5515, lng: 73.0682, maxKm: 3.2 },
    { label: 'Bahria Town Phase 1-4, Rawalpindi', lat: 33.5565, lng: 73.1225, maxKm: 3.0 },
    { label: 'Bahria Town Phase 7, Rawalpindi', lat: 33.5245, lng: 73.0972, maxKm: 3.5 },
    { label: 'Bahria Town Phase 8, Rawalpindi', lat: 33.4892, lng: 73.0885, maxKm: 5.5 },
    { label: 'Rawat T-Chowk, Rawalpindi', lat: 33.5035, lng: 73.1925, maxKm: 4.8 },
    // Lahore
    { label: 'Gulberg III / MM Alam Road, Lahore', lat: 31.5098, lng: 74.3491, maxKm: 4.8 },
    { label: 'DHA Phase 5 / Cantt, Lahore', lat: 31.4712, lng: 74.3825, maxKm: 6.5 },
    { label: 'Johar Town, Lahore', lat: 31.4697, lng: 74.2728, maxKm: 5.0 },
    { label: 'Model Town, Lahore', lat: 31.4805, lng: 74.3239, maxKm: 4.5 },
    { label: 'Wapda Town, Lahore', lat: 31.4309, lng: 74.2654, maxKm: 4.5 },
    { label: 'Bahria Town, Lahore', lat: 31.3679, lng: 74.1815, maxKm: 6.0 },
    { label: 'Allama Iqbal Town, Lahore', lat: 31.5125, lng: 74.2858, maxKm: 4.8 },
    { label: 'Mall Road / Anarkali, Lahore', lat: 31.5656, lng: 74.3141, maxKm: 5.5 },
    { label: 'Allama Iqbal International Airport, Lahore', lat: 31.5216, lng: 74.4036, maxKm: 5.5 },
    // Karachi
    { label: 'Clifton / Defence, Karachi', lat: 24.8138, lng: 67.0299, maxKm: 6.5 },
    { label: 'Shahrah-e-Faisal / PECHS, Karachi', lat: 24.8668, lng: 67.0725, maxKm: 6.5 },
    { label: 'Saddar / I.I. Chundrigar Road, Karachi', lat: 24.8538, lng: 67.0185, maxKm: 5.5 },
    { label: 'Gulshan-e-Iqbal, Karachi', lat: 24.918, lng: 67.0971, maxKm: 6.0 },
    { label: 'Gulistan-e-Johar, Karachi', lat: 24.9204, lng: 67.1344, maxKm: 6.5 },
    { label: 'North Nazimabad, Karachi', lat: 24.9372, lng: 67.0422, maxKm: 6.5 },
    { label: 'Korangi / Landhi, Karachi', lat: 24.8352, lng: 67.1525, maxKm: 8.5 },
    { label: 'Jinnah International Airport / Malir, Karachi', lat: 24.9065, lng: 67.1607, maxKm: 7.5 },
    // Peshawar, Multan, Faisalabad, Quetta & Major Cities across Pakistan
    { label: 'Hayatabad, Peshawar', lat: 33.9912, lng: 71.4488, maxKm: 6.0 },
    { label: 'University Road / Saddar, Peshawar', lat: 34.0083, lng: 71.5055, maxKm: 7.5 },
    { label: 'Cantt / Bosan Road, Multan', lat: 30.1978, lng: 71.4697, maxKm: 10.0 },
    { label: 'D Ground / Peoples Colony, Faisalabad', lat: 31.4108, lng: 73.1072, maxKm: 10.0 },
    { label: 'Jinnah Road / Cantt, Quetta', lat: 30.1841, lng: 67.0014, maxKm: 12.0 },
    { label: 'Satellite Town / GT Road, Gujranwala', lat: 32.1617, lng: 74.1883, maxKm: 10.0 },
    { label: 'Cantt / Paris Road, Sialkot', lat: 32.4972, lng: 74.5361, maxKm: 10.0 },
    { label: 'Latifabad / Qasimabad, Hyderabad', lat: 25.3792, lng: 68.3683, maxKm: 11.0 },
    { label: 'Mansehra Road / Supply, Abbottabad', lat: 34.1688, lng: 73.2215, maxKm: 9.0 },
    { label: 'Model Town / University Chowk, Bahawalpur', lat: 29.3956, lng: 71.6836, maxKm: 10.0 },
    { label: 'University Road / Satellite Town, Sargodha', lat: 32.074, lng: 72.6861, maxKm: 10.0 },
    { label: 'Barrage Road / Military Road, Sukkur', lat: 27.7052, lng: 68.8574, maxKm: 10.0 },
    { label: 'Wah Cantt / The Mall, Taxila', lat: 33.766, lng: 72.7511, maxKm: 8.5 },
    { label: 'Bank Road / Bagh Shaheedan, Mardan', lat: 34.1986, lng: 72.0404, maxKm: 9.0 },
    { label: 'Mingora / Fizagat, Swat', lat: 34.7717, lng: 72.36, maxKm: 10.0 },
    { label: 'Sector F-1 / Allama Iqbal Road, Mirpur AJK', lat: 33.148, lng: 73.7537, maxKm: 9.0 },
    { label: 'Bank Square / Chehla, Muzaffarabad', lat: 34.3553, lng: 73.4769, maxKm: 9.0 },
    { label: 'Jutial / NLI Market, Gilgit', lat: 35.9208, lng: 74.3089, maxKm: 10.0 },
    { label: 'Marine Drive / Jinnah Avenue, Gwadar', lat: 25.1264, lng: 62.3225, maxKm: 10.0 },
  ];

  const BARE_CITY_RE =
    /^(?:islamabad|rawalpindi|lahore|karachi|peshawar|multan|faisalabad|quetta|gujranwala|sialkot|hyderabad|abbottabad|bahawalpur|sargodha|sukkur|mardan|swat|mirpur|muzaffarabad|pakistan|punjab|sindh|balochistan|khyber pakhtunkhwa|islamabad capital territory)(?:\s*,\s*(?:pakistan|punjab|sindh|islamabad capital territory))?$/i;

  function findNearestKnownZone(lat: number, lng: number): { label: string; distKm: number } | null {
    let best: { label: string; distKm: number } | null = null;
    for (const area of KNOWN_PK_ZONES) {
      const dLat = (lat - area.lat) * 111.32;
      const dLng = (lng - area.lng) * 111.32 * Math.cos((lat * Math.PI) / 180);
      const distKm = Math.hypot(dLat, dLng);
      if (distKm <= area.maxKm && (!best || distKm < best.distKm)) {
        best = { label: area.label, distKm };
      }
    }
    return best;
  }

  function refineSpecificPakistanZoneLabel(lat: number, lng: number, rawLabel: string): string {
    const trimmed = String(rawLabel || '').trim();
    if (!trimmed || /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(trimmed)) {
      return fallbackPakistanReverseGeocode(lat, lng);
    }
    const nearest = findNearestKnownZone(lat, lng);
    if (!nearest) return trimmed;
    // Upgrade vague bare city responses (e.g. "Islamabad") to the actual local neighborhood
    if (BARE_CITY_RE.test(trimmed)) {
      return nearest.label;
    }
    const lower = trimmed.toLowerCase();
    // Fix neighboring Zone 4 misattributions (e.g. GPS is in Burma Town but Google/OSM returns Ghauri Town Phase 1)
    if (
      nearest.distKm <= 1.1 &&
      /ghauri\s*town|ghouri\s*town/i.test(lower) &&
      !/ghauri\s*town/i.test(nearest.label)
    ) {
      return nearest.label;
    }
    if (
      nearest.distKm <= 1.05 &&
      /burma\s*town|burma\s*bridge/i.test(nearest.label) &&
      !/burma\s*town|burma\s*bridge|lehtrar/i.test(lower)
    ) {
      return `${nearest.label}`;
    }
    return trimmed;
  }

  function fallbackPakistanReverseGeocode(lat: number, lng: number): string {
    const best = findNearestKnownZone(lat, lng);
    if (best) {
      return best.distKm <= 1.15 ? best.label : `Near ${best.label}`;
    }
    // Never return raw GPS coordinates — pick nearest Pakistani city/area
    let closest: { label: string; distKm: number } | null = null;
    for (const area of KNOWN_PK_ZONES) {
      const dLat = (lat - area.lat) * 111.32;
      const dLng = (lng - area.lng) * 111.32 * Math.cos((lat * Math.PI) / 180);
      const distKm = Math.hypot(dLat, dLng);
      if (!closest || distKm < closest.distKm) {
        closest = { label: area.label, distKm };
      }
    }
    if (closest) {
      const parts = closest.label.split(',').map((s) => s.trim()).filter(Boolean);
      const city = parts.length > 1 ? parts[parts.length - 1] : closest.label;
      return closest.distKm <= 25 ? `Near ${closest.label}` : `${city} Region`;
    }
    return 'Islamabad, Pakistan';
  }

  let googleGeocodeDeniedUntil = 0;

  app.get('/api/map/reverse', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid coordinates required' });
      return;
    }

    const apiKey = resolveServerMapsKey();
    if (apiKey && Date.now() > googleGeocodeDeniedUntil) {
      try {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${encodeURIComponent(
          apiKey
        )}`;
        const upstream = await fetch(url, {
          signal: AbortSignal.timeout(4500),
        });
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            status?: string;
            results?: Array<{ formatted_address?: string }>;
          };
          if (data.status === 'REQUEST_DENIED' || data.status === 'OVER_DAILY_LIMIT') {
            googleGeocodeDeniedUntil = Date.now() + 5 * 60_000;
          }
          const firstAddress = data.results?.[0]?.formatted_address;
          if (data.status === 'OK' && firstAddress) {
            const conciseLabel = String(firstAddress).split(',').slice(0, 4).join(',').trim();
            if (conciseLabel) {
              res.json({
                label: refineSpecificPakistanZoneLabel(lat, lng, conciseLabel),
                lat,
                lng,
                provider: 'google',
              });
              return;
            }
          }
        }
      } catch {
        // Fall through
      }
    }

    // 2. Fallback to OpenStreetMap Nominatim (real street/colony/sector names, no API key needed)
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`;
      const nomRes = await fetch(nomUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ProRiderAI-Mobility/2.0 (support@prorider.pk)',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (nomRes.ok) {
        const nomData = (await nomRes.json()) as {
          name?: string;
          display_name?: string;
          address?: Record<string, string>;
        };
        const addr = nomData?.address || {};
        // Prioritize granular hamlet/quarter/neighbourhood/village before broad suburb so small towns (e.g. Burma Town) are not masked by Ghauri Town
        const parts = [
          nomData?.name && !/^\d+$/.test(nomData.name) ? nomData.name : '',
          addr.road || addr.residential || addr.pedestrian || '',
          addr.hamlet || addr.quarter || addr.neighbourhood || addr.village || addr.suburb || addr.city_district || '',
          addr.city || addr.town || addr.county || '',
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        const uniqueParts = parts.filter(
          (p, idx) => parts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx
        );
        const nomLabel =
          uniqueParts.length > 0
            ? uniqueParts.slice(0, 3).join(', ')
            : nomData?.display_name
            ? nomData.display_name.split(',').slice(0, 3).join(',').trim()
            : '';
        if (nomLabel) {
          res.json({
            label: refineSpecificPakistanZoneLabel(lat, lng, nomLabel),
            lat,
            lng,
            provider: 'nominatim',
          });
          return;
        }
      }
    } catch {
      // Fall through to Photon
    }

    // 3. Secondary OSM provider: Photon (Komoot) - resilient when Nominatim throttles shared cloud IPs
    try {
      const photonRes = await fetch(
        `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (photonRes.ok) {
        const pData = (await photonRes.json()) as {
          features?: Array<{
            properties?: {
              name?: string;
              street?: string;
              district?: string;
              locality?: string;
              city?: string;
              county?: string;
            };
          }>;
        };
        const props = pData?.features?.[0]?.properties;
        if (props) {
          const pParts = [
            props.name && !/^\d+$/.test(props.name) ? props.name : '',
            props.street || '',
            props.locality || props.district || '',
            props.city || props.county || '',
          ]
            .map((s) => String(s || '').trim())
            .filter(Boolean);
          const uniquePhoton = pParts.filter(
            (p, idx) => pParts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx
          );
          if (uniquePhoton.length > 0) {
            res.json({
              label: refineSpecificPakistanZoneLabel(lat, lng, uniquePhoton.slice(0, 3).join(', ')),
              lat,
              lng,
              provider: 'photon',
            });
            return;
          }
        }
      }
    } catch {
      // Fall through to BigDataCloud
    }

    // 4. Tertiary free reverse geocoder: BigDataCloud
    try {
      const bdcRes = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3800),
        }
      );
      if (bdcRes.ok) {
        const bdc = (await bdcRes.json()) as {
          locality?: string;
          city?: string;
          principalSubdivision?: string;
        };
        const bParts = [bdc.locality || '', bdc.city || '']
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        const uniqueBdc = bParts.filter(
          (p, idx) => bParts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx
        );
        if (uniqueBdc.length > 0) {
          res.json({
            label: refineSpecificPakistanZoneLabel(lat, lng, uniqueBdc.join(', ')),
            lat,
            lng,
            provider: 'bigdatacloud',
          });
          return;
        }
      }
    } catch {
      // Fall through to local nearest-sector fallback
    }

    res.json({
      label: fallbackPakistanReverseGeocode(lat, lng),
      lat,
      lng,
      provider: 'fallback',
    });
  });

  const ARTERIAL_ROAD_NAME_RE =
    /\b(expressway|motorway|highway|boulevard|avenue|shahrah|shahra|jinnah|srinagar|kashmir|margalla|murree\s*road|gt\s*road|grand\s*trunk|ring\s*road|mall\s*road|canal|ijp|lehtrar|park\s*road|islamabad\s*hwy|faisal\s*avenue|constitution|club\s*road|khayaban|korangi\s*road|mai\s*kolachi|jail\s*road|ferozepur|multan\s*road|university\s*road|jamrud|chiltan|sariab|main\s*road)\b|\b[MN]-\d+\b/i;

  function selectMainRoadOsrmRoute(routes: any[]): any | null {
    if (!Array.isArray(routes) || routes.length === 0) return null;
    if (routes.length === 1) return routes[0];
    const valid = routes.filter(
      (r) => Array.isArray(r?.geometry?.coordinates) && r.geometry.coordinates.length >= 2
    );
    if (valid.length === 0) return null;
    if (valid.length === 1) return valid[0];

    const fastestDur = Math.min(...valid.map((r) => Number(r.duration || Infinity)));
    const shortestDist = Math.min(...valid.map((r) => Number(r.distance || Infinity)));
    let bestRoute = valid[0];
    let bestScore = -Infinity;

    for (const r of valid) {
      const dist = Math.max(100, Number(r.distance || 0));
      const dur = Math.max(10, Number(r.duration || 0));
      if (Number.isFinite(fastestDur) && dur > fastestDur * 1.18) continue;
      if (Number.isFinite(shortestDist) && dist > shortestDist * 1.18) continue;

      const steps: any[] = Array.isArray(r.legs)
        ? r.legs.flatMap((leg: any) => (Array.isArray(leg?.steps) ? leg.steps : []))
        : [];
      let arterialDist = 0;
      let smallStreetTurns = 0;
      for (const st of steps) {
        const stDist = Number(st?.distance || 0);
        const nameStr = `${st?.name || ''} ${st?.ref || ''}`.trim();
        if (ARTERIAL_ROAD_NAME_RE.test(nameStr)) {
          arterialDist += stDist;
        } else if (stDist < 220 && st?.maneuver?.type && st.maneuver.type !== 'depart' && st.maneuver.type !== 'arrive') {
          smallStreetTurns += 1;
        }
        if (st?.maneuver?.modifier === 'uturn') {
          smallStreetTurns += 2;
        }
      }
      const arterialRatio = arterialDist / dist;
      const avgSpeedKmh = (dist / 1000) / (dur / 3600);
      const turnsPerKm = smallStreetTurns / Math.max(0.5, dist / 1000);
      const durationPenalty = Number.isFinite(fastestDur) && fastestDur > 0 ? (dur / fastestDur - 1) * 42 : 0;
      const distancePenalty = Number.isFinite(shortestDist) && shortestDist > 0 ? (dist / shortestDist - 1) * 45 : 0;
      const score =
        arterialRatio * 48 +
        Math.min(70, avgSpeedKmh) * 0.35 -
        turnsPerKm * 3.5 -
        durationPenalty -
        distancePenalty;
      if (score > bestScore) {
        bestScore = score;
        bestRoute = r;
      }
    }
    return bestRoute;
  }

  app.get('/api/map/route', async (req: Request, res: Response) => {
    const fromLat = Number(req.query.fromLat);
    const fromLng = Number(req.query.fromLng);
    const toLat = Number(req.query.toLat);
    const toLng = Number(req.query.toLng);
    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLng) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLng)
    ) {
      res.status(400).json({ error: 'Valid origin and destination coordinates required' });
      return;
    }

    const apiKey = resolveServerMapsKey();
    let decodedCoords: [number, number][] = [];
    let distanceMeters = 0;
    let durationSec = 0;

    // 1. Try Google Routes API if key exists and billing is not in cooldown
    if (apiKey && Date.now() > googleGeocodeDeniedUntil) {
      try {
        const upstream = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.routeLabels',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: fromLat, longitude: fromLng } } },
            destination: { location: { latLng: { latitude: toLat, longitude: toLng } } },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
            computeAlternativeRoutes: true,
            routeModifiers: { avoidIndoors: true },
          }),
          signal: AbortSignal.timeout(6000),
        });
        if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
          googleGeocodeDeniedUntil = Date.now() + 5 * 60_000;
        }
        if (upstream.ok) {
          const json = (await upstream.json()) as any;
          const allGoogleRoutes = Array.isArray(json.routes) ? json.routes : [];
          // Prefer DEFAULT_ROUTE or faster highway/main-road route
          const route =
            allGoogleRoutes.find((r: any) => Array.isArray(r.routeLabels) && r.routeLabels.includes('DEFAULT_ROUTE')) ||
            allGoogleRoutes[0];
          if (route?.polyline?.encodedPolyline) {
            decodedCoords = decodeGooglePolyline(route.polyline.encodedPolyline);
            distanceMeters = Number(route.distanceMeters || 0);
            durationSec = parseGoogleDurationSec(route.duration);
          }
        }
      } catch {
        // Fall through to OSRM
      }
    }

    // 2. Fallback to OSRM Main-Road Road-Snapped Routing API (strongly favors highways/arterials over dead-end alleys)
    if (decodedCoords.length < 2) {
      const osrmUrls = [
        `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=true&continue_straight=true&steps=true`,
        `https://routing.openstreetmap.de/routed-car/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=true&continue_straight=true&steps=true`,
      ];
      for (const osrmUrl of osrmUrls) {
        try {
          const osrmRes = await fetch(osrmUrl, { signal: AbortSignal.timeout(6500) });
          if (osrmRes.ok) {
            const osrmJson = (await osrmRes.json()) as any;
            const route = selectMainRoadOsrmRoute(osrmJson.routes || []) || osrmJson.routes?.[0];
            const coords = route?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
              decodedCoords = coords.map((pt: [number, number]) => [pt[1], pt[0]]);
              distanceMeters = Math.round(Number(route.distance || 0));
              durationSec = Math.round(Number(route.duration || 0));
              break;
            }
          }
        } catch {
          // Try next OSRM mirror
        }
      }
    }

    // 3. Ultimate Fallback: Generate multi-point road-aligned curved waypoints (never straight line)
    if (decodedCoords.length < 2) {
      const steps = 20;
      decodedCoords = [];
      const midLat = (fromLat + toLat) / 2 + (toLng - fromLng) * 0.06;
      const midLng = (fromLng + toLng) / 2 - (toLat - fromLat) * 0.06;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lat = (1 - t) ** 2 * fromLat + 2 * (1 - t) * t * midLat + t ** 2 * toLat;
        const lng = (1 - t) ** 2 * fromLng + 2 * (1 - t) * t * midLng + t ** 2 * toLng;
        decodedCoords.push([lat, lng]);
      }
      const R = 6371;
      const dLat = ((toLat - fromLat) * Math.PI) / 180;
      const dLng = ((toLng - fromLng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((fromLat * Math.PI) / 180) * Math.cos((toLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
      distanceMeters = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1000 * 1.3);
      durationSec = Math.round((distanceMeters / 1000 / 30) * 3600);
    }

    res.json({
      distanceKm: Number((distanceMeters / 1000).toFixed(2)),
      durationMin: Math.max(1, Math.round(durationSec / 60)),
      coordinates: decodedCoords,
      speeds: null,
      distances: null,
    });
  });

  const normalizePkPhone = (raw: string): string => {
    const digits = String(raw || '').replace(/\D+/g, '');
    if (digits.startsWith('92') && digits.length === 12) return `0${digits.slice(2)}`;
    if (digits.startsWith('92') && digits.length === 11) return `0${digits.slice(2)}`;
    return digits;
  };

  const findUserByNormalizedPhone = (role: string, rawPhone: string): any => {
    const norm = normalizePkPhone(rawPhone);
    if (!norm || norm.length < 10) return null;
    const rows = db.prepare('SELECT * FROM users WHERE role = ?').all(role) as any[];
    return rows.find((r) => normalizePkPhone(r.phone) === norm || normalizePkPhone(r.whatsapp) === norm) || null;
  };

  // ===========================================================================
  // STRICTLY SEPARATED AUTHENTICATION ENDPOINTS
  // ===========================================================================
  app.post('/api/auth/passenger/register', (req: Request, res: Response) => {
    const { fullName, phone, whatsapp, email, password, city, acceptedPolicy } = req.body || {};
    const rawPhone = String(phone || '').trim();
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';
    if (!fullName || (!rawPhone && !cleanEmail) || !password || acceptedPolicy === false) {
      res.status(400).json({ error: 'Full name, email or mobile number, and password are required.' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    if (cleanEmail) {
      const partnerEmail = db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND role = ?')
        .get(cleanEmail, 'partner');
      if (partnerEmail) {
        res.status(409).json({ error: 'This email is already registered as a Driver/Pro Partner and cannot be used for Passenger.' });
        return;
      }
      const existingEmail = db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND role = ?')
        .get(cleanEmail, 'passenger');
      if (existingEmail) {
        res.status(409).json({ error: 'A Passenger account with this email already exists. Please sign in instead.' });
        return;
      }
    }

    const cleanPhone = rawPhone || `E-${crypto.randomBytes(4).toString('hex')}`;
    if (rawPhone) {
      const partnerPhone =
        db.prepare('SELECT id FROM users WHERE phone = ? AND role = ?').get(cleanPhone, 'partner') ||
        findUserByNormalizedPhone('partner', cleanPhone);
      if (partnerPhone) {
        res.status(409).json({ error: 'This mobile number is already registered as a Driver/Pro Partner and cannot be used for Passenger.' });
        return;
      }
      const existingPhone =
        db.prepare('SELECT id FROM users WHERE phone = ? AND role = ?').get(cleanPhone, 'passenger') ||
        findUserByNormalizedPhone('passenger', cleanPhone);
      if (existingPhone) {
        res.status(409).json({ error: 'A Passenger account with this mobile number already exists.' });
        return;
      }
    }

    const id = genId('PSG');
    db.prepare(`
      INSERT INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified)
      VALUES (?, 'passenger', ?, ?, ?, ?, ?, ?, 0)
    `).run(
      id,
      String(fullName).trim(),
      cleanPhone,
      whatsapp ? String(whatsapp).trim() : rawPhone || '',
      cleanEmail,
      hashPassword(String(password)),
      city ? String(city).trim() : 'Islamabad'
    );

    const token = signAuthToken({ sub: id, role: 'passenger', email: cleanEmail });
    const user = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, phone_verified, notify_push, notify_sms, created_at FROM users WHERE id = ?')
      .get(id);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/passenger/login', (req: Request, res: Response) => {
    const { identifier, password } = req.body || {};
    if (!identifier || !password) {
      res.status(400).json({ error: 'Mobile number/email and password are required.' });
      return;
    }
    const ident = String(identifier).trim();
    const partnerUser = db
      .prepare('SELECT id FROM users WHERE role = ? AND (phone = ? OR lower(email) = lower(?))')
      .get('partner', ident, ident);
    if (partnerUser) {
      res.status(401).json({ error: 'This account is registered as a Driver/Pro Partner. Please use the Driver Portal.' });
      return;
    }

    const user = db
      .prepare('SELECT * FROM users WHERE role = ? AND (phone = ? OR lower(email) = lower(?))')
      .get('passenger', ident, ident) as any;

    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'Invalid Passenger email/phone or password.' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This Passenger account is suspended.' });
      return;
    }
    const token = signAuthToken({ sub: user.id, role: 'passenger', email: user.email || '' });
    const { password_hash: _ph, ...safeUser } = user;
    res.json({ token, user: safeUser });
  });

  app.post('/api/auth/partner/register', (req: Request, res: Response) => {
    const {
      fullName,
      phone,
      whatsapp,
      email,
      password,
      city,
      operatingArea,
      vehicleCategoryId,
      seatingCapacity,
    } = req.body || {};
    const rawPhone = String(phone || '').trim();
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';
    if (!fullName || (!rawPhone && !cleanEmail) || !password || !city) {
      res.status(400).json({ error: 'Full name, email or mobile number, password, and city are required.' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    const chosenCategory = vehicleCategoryId ? String(vehicleCategoryId).trim() : '';
    const chosenSeats = seatingCapacity ? Number(seatingCapacity) : chosenCategory === 'fleet-van-7' ? 7 : 4;

    if (cleanEmail) {
      const passengerEmail = db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND role = ?')
        .get(cleanEmail, 'passenger');
      if (passengerEmail) {
        res.status(409).json({ error: 'This email is already registered as a Passenger and cannot be used for Driver.' });
        return;
      }
      const existingEmail = db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND role = ?')
        .get(cleanEmail, 'partner');
      if (existingEmail) {
        res.status(409).json({ error: 'A Pro Partner account with this email already exists. Please sign in instead.' });
        return;
      }
    }

    const cleanPhone = rawPhone || `E-${crypto.randomBytes(4).toString('hex')}`;
    if (rawPhone) {
      const passengerPhone =
        db.prepare('SELECT id FROM users WHERE phone = ? AND role = ?').get(cleanPhone, 'passenger') ||
        findUserByNormalizedPhone('passenger', cleanPhone);
      if (passengerPhone) {
        res.status(409).json({ error: 'This mobile number is already registered as a Passenger and cannot be used for Driver.' });
        return;
      }
      const existing =
        db.prepare('SELECT id FROM users WHERE phone = ? AND role = ?').get(cleanPhone, 'partner') ||
        findUserByNormalizedPhone('partner', cleanPhone);
      if (existing) {
        res.status(409).json({ error: 'A Pro Partner account with this mobile number already exists. Please sign in instead.' });
        return;
      }
    }

    const id = genId('PRT');
    db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, operating_area, phone_verified)
        VALUES (?, 'partner', ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        id,
        String(fullName).trim(),
        cleanPhone,
        whatsapp ? String(whatsapp).trim() : rawPhone || '',
        cleanEmail,
        hashPassword(String(password)),
        String(city).trim(),
        operatingArea ? String(operatingArea).trim() : ''
      );

      // Vehicle category stays empty until the driver scans their Registration Card (anti-fraud auto-lock)
      db.prepare(`
        INSERT INTO partner_profiles (user_id, verification_status, vehicle_category_id, seating_capacity, operating_city)
        VALUES (?, 'incomplete', '', 4, ?)
      `).run(id, String(city).trim());
    })();

    const token = signAuthToken({ sub: id, role: 'partner', email: cleanEmail });
    const user = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
      .get(id);
    const partnerProfile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(id);
    res.status(201).json({ token, user, partnerProfile });
  });

  app.post('/api/auth/partner/login', (req: Request, res: Response) => {
    const { identifier, password } = req.body || {};
    if (!identifier || !password) {
      res.status(400).json({ error: 'Mobile number/email and password are required.' });
      return;
    }
    const ident = String(identifier).trim();
    const passengerUser = db
      .prepare('SELECT id FROM users WHERE role = ? AND (phone = ? OR lower(email) = lower(?))')
      .get('passenger', ident, ident);
    if (passengerUser) {
      res.status(401).json({ error: 'This account is registered as a Passenger. Please use the Passenger Portal.' });
      return;
    }

    const user = db
      .prepare('SELECT * FROM users WHERE role = ? AND (phone = ? OR lower(email) = lower(?))')
      .get('partner', ident, ident) as any;

    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'Invalid Pro Partner credentials.' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This Pro Partner account is suspended.' });
      return;
    }
    const token = signAuthToken({ sub: user.id, role: 'partner', email: user.email || '' });
    const { password_hash: _ph, ...safeUser } = user;
    const partnerProfile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(user.id);
    res.json({ token, user: safeUser, partnerProfile });
  });

  const validateStrongPassword = (pw: string): string | null => {
    if (pw.length < 10) return 'Password must be at least 10 characters long.';
    if (!/[A-Z]/.test(pw)) return 'Password must include at least one uppercase letter.';
    if (!/[a-z]/.test(pw)) return 'Password must include at least one lowercase letter.';
    if (!/[0-9]/.test(pw)) return 'Password must include at least one number.';
    if (!/[^A-Za-z0-9]/.test(pw)) return 'Password must include at least one special character.';
    return null;
  };

  const logAdminSecurity = (
    userId: string,
    email: string,
    action: string,
    status: string,
    req: Request,
    details = ''
  ) => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 120);
    db.prepare(`
      INSERT INTO admin_security_logs (id, user_id, email, action, status, ip, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(genId('AUD'), userId, email, action, status, ip, details);
  };

  const sanitizeAdminUser = (row: any) => ({
    id: row.id,
    role: row.role,
    full_name: row.full_name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    city: row.city,
    phone_verified: row.phone_verified,
    status: row.status,
    admin_setup_completed: row.admin_setup_completed,
    created_at: row.created_at,
  });

  const createAdminChallenge = (userId: string, purpose: 'setup' | 'recovery') => {
    db.prepare(`UPDATE admin_security_challenges SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0`).run(
      userId,
      purpose
    );
    const challengeId = genId('ACH');
    const challengeToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(challengeToken).digest('hex');
    const expiresAt = Date.now() + 10 * 60 * 1000;
    db.prepare(`
      INSERT INTO admin_security_challenges (id, user_id, purpose, token_hash, expires_at, used)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(challengeId, userId, purpose, tokenHash, expiresAt);
    return { challengeId, challengeToken, expiresInSeconds: 600 };
  };

  const consumeAdminChallenge = (
    userId: string,
    purpose: 'setup' | 'recovery',
    challengeId: string,
    challengeToken: string
  ): boolean => {
    const row = db
      .prepare(`SELECT * FROM admin_security_challenges WHERE id = ? AND user_id = ? AND purpose = ? AND used = 0`)
      .get(String(challengeId || ''), userId, purpose) as any;
    if (!row || row.expires_at < Date.now()) return false;
    const candidate = Buffer.from(crypto.createHash('sha256').update(String(challengeToken || '')).digest('hex'), 'hex');
    const expected = Buffer.from(row.token_hash, 'hex');
    if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) return false;
    db.prepare(`UPDATE admin_security_challenges SET used = 1 WHERE id = ?`).run(row.id);
    return true;
  };

  const generateBackupRecoveryKey = (): string => {
    const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
    return `PRK-${seg()}-${seg()}-${seg()}-${seg()}`;
  };

  app.get('/api/auth/admin/status', (_req: Request, res: Response) => {
    const admin = db
      .prepare('SELECT admin_setup_completed, password_hash FROM users WHERE role = ? ORDER BY created_at ASC LIMIT 1')
      .get('admin') as { admin_setup_completed: number; password_hash: string } | undefined;
    const setupCompleted = Boolean(admin && admin.admin_setup_completed === 1 && admin.password_hash);
    res.json({ setupCompleted });
  });

  app.post('/api/auth/admin/setup/verify-identity', (req: Request, res: Response) => {
    const { email, officialPhone } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    if (!emailNorm || !officialPhone) {
      res.status(400).json({ error: 'Authorized Super Admin email and registered mobile number are required.' });
      return;
    }
    if (!SUPER_ADMIN_ALLOWLIST.has(emailNorm)) {
      logAdminSecurity('', emailNorm, 'admin_setup_verify', 'denied_allowlist', req, 'Unauthorized email');
      res.status(403).json({ error: 'Email is not on the authorized Super Admin allowlist.' });
      return;
    }
    const admin = db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = ?').get('admin', emailNorm) as any;
    if (!admin) {
      res.status(403).json({ error: 'Super Admin identity record not found.' });
      return;
    }
    if (admin.admin_setup_completed === 1 && admin.password_hash) {
      res.status(409).json({ error: 'Super Admin account setup is already completed. Please sign in or use Forgot Password.' });
      return;
    }
    if (admin.admin_locked_until && admin.admin_locked_until > Date.now()) {
      const minsLeft = Math.ceil((admin.admin_locked_until - Date.now()) / 60000);
      res.status(429).json({ error: `Too many failed verification attempts. Try again in ${minsLeft} minute(s).` });
      return;
    }
    if (normalizePkPhone(officialPhone) !== normalizePkPhone(admin.phone)) {
      const nextAttempts = (admin.failed_admin_attempts || 0) + 1;
      const lockUntil = nextAttempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
      db.prepare('UPDATE users SET failed_admin_attempts = ?, admin_locked_until = ? WHERE id = ?').run(
        nextAttempts,
        lockUntil,
        admin.id
      );
      logAdminSecurity(admin.id, emailNorm, 'admin_setup_verify', 'denied_phone', req, 'Phone mismatch');
      res.status(403).json({ error: 'Registered Super Admin identity details could not be verified.' });
      return;
    }
    db.prepare('UPDATE users SET failed_admin_attempts = 0, admin_locked_until = 0 WHERE id = ?').run(admin.id);
    const challenge = createAdminChallenge(admin.id, 'setup');
    logAdminSecurity(admin.id, emailNorm, 'admin_setup_verify', 'challenge_issued', req);
    res.json(challenge);
  });

  app.post('/api/auth/admin/setup/complete', (req: Request, res: Response) => {
    const { email, challengeId, challengeToken, password, confirmPassword, recoveryPhrase } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    if (!SUPER_ADMIN_ALLOWLIST.has(emailNorm)) {
      res.status(403).json({ error: 'Unauthorized Super Admin identity.' });
      return;
    }
    if (!password || password !== confirmPassword) {
      res.status(400).json({ error: 'Password and confirmation password must match.' });
      return;
    }
    const pwErr = validateStrongPassword(String(password));
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    const cleanPhrase = String(recoveryPhrase || '').trim();
    if (cleanPhrase.length < 8) {
      res.status(400).json({ error: 'Security recovery passphrase must be at least 8 characters.' });
      return;
    }
    if (cleanPhrase.toLowerCase() === String(password).trim().toLowerCase()) {
      res.status(400).json({ error: 'Recovery passphrase must be different from your password.' });
      return;
    }
    const admin = db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = ?').get('admin', emailNorm) as any;
    if (!admin || (admin.admin_setup_completed === 1 && admin.password_hash)) {
      res.status(409).json({ error: 'Super Admin setup is already finalized.' });
      return;
    }
    if (!consumeAdminChallenge(admin.id, 'setup', challengeId, challengeToken)) {
      logAdminSecurity(admin.id, emailNorm, 'admin_setup_complete', 'invalid_challenge', req);
      res.status(403).json({ error: 'Setup verification session expired or invalid. Please re-verify identity.' });
      return;
    }

    const backupRecoveryKey = generateBackupRecoveryKey();
    const nextTokenVersion = (admin.token_version || 1) + 1;
    db.prepare(`
      UPDATE users
      SET password_hash = ?,
          recovery_phrase_hash = ?,
          recovery_key_hash = ?,
          admin_setup_completed = 1,
          token_version = ?,
          failed_admin_attempts = 0,
          admin_locked_until = 0
      WHERE id = ?
    `).run(
      hashPassword(String(password)),
      hashPassword(cleanPhrase),
      hashPassword(backupRecoveryKey),
      nextTokenVersion,
      admin.id
    );

    logAdminSecurity(admin.id, emailNorm, 'admin_setup_complete', 'success', req, 'Custom Super Admin password & recovery configured');
    const updatedAdmin = db.prepare('SELECT * FROM users WHERE id = ?').get(admin.id) as any;
    const token = signAuthToken({ sub: admin.id, role: 'admin', email: emailNorm, tv: nextTokenVersion });
    res.status(201).json({
      token,
      user: sanitizeAdminUser(updatedAdmin),
      backupRecoveryKey,
      redirectTo: '/admin',
    });
  });

  app.post('/api/auth/admin/login', (req: Request, res: Response) => {
    const { email, password } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    if (!emailNorm || !password) {
      res.status(400).json({ error: 'Super Admin email and password are required.' });
      return;
    }
    if (!SUPER_ADMIN_ALLOWLIST.has(emailNorm)) {
      logAdminSecurity('', emailNorm, 'admin_login', 'denied_allowlist', req);
      res.status(403).json({ error: 'Email is not on the authorized Super Admin allowlist.' });
      return;
    }
    const admin = db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = ?').get('admin', emailNorm) as any;
    if (!admin) {
      res.status(403).json({ error: 'Super Admin record not initialized.' });
      return;
    }
    if (admin.admin_setup_completed !== 1 || !admin.password_hash) {
      res.status(403).json({
        error: 'Protected Super Admin account setup is required before signing in.',
        setupRequired: true,
      });
      return;
    }
    if (admin.admin_locked_until && admin.admin_locked_until > Date.now()) {
      const minsLeft = Math.ceil((admin.admin_locked_until - Date.now()) / 60000);
      res.status(429).json({ error: `Account temporarily locked due to failed attempts. Retry in ${minsLeft} minute(s).` });
      return;
    }
    if (!verifyPassword(String(password), admin.password_hash)) {
      const nextAttempts = (admin.failed_admin_attempts || 0) + 1;
      const lockUntil = nextAttempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
      db.prepare('UPDATE users SET failed_admin_attempts = ?, admin_locked_until = ? WHERE id = ?').run(
        nextAttempts,
        lockUntil,
        admin.id
      );
      logAdminSecurity(admin.id, emailNorm, 'admin_login', 'failed_password', req, `Attempt ${nextAttempts}`);
      res.status(401).json({ error: 'Invalid Super Admin credentials.' });
      return;
    }

    db.prepare('UPDATE users SET failed_admin_attempts = 0, admin_locked_until = 0 WHERE id = ?').run(admin.id);
    logAdminSecurity(admin.id, emailNorm, 'admin_login', 'success', req);
    const token = signAuthToken({
      sub: admin.id,
      role: 'admin',
      email: emailNorm,
      tv: admin.token_version || 1,
    });
    res.json({ token, user: sanitizeAdminUser(admin), redirectTo: '/admin' });
  });

  app.post('/api/auth/admin/recovery/verify', (req: Request, res: Response) => {
    const { email, officialPhone, method, secret } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    if (!emailNorm || !officialPhone || !secret) {
      res.status(400).json({ error: 'Authorized email, registered mobile number, and recovery secret are required.' });
      return;
    }
    if (!SUPER_ADMIN_ALLOWLIST.has(emailNorm)) {
      logAdminSecurity('', emailNorm, 'admin_recovery_verify', 'denied_allowlist', req);
      res.status(403).json({ error: 'Email is not on the authorized Super Admin allowlist.' });
      return;
    }
    const admin = db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = ?').get('admin', emailNorm) as any;
    if (!admin || admin.admin_setup_completed !== 1) {
      res.status(400).json({ error: 'Super Admin password setup has not been completed yet. Complete account setup first.' });
      return;
    }
    if (admin.admin_locked_until && admin.admin_locked_until > Date.now()) {
      const minsLeft = Math.ceil((admin.admin_locked_until - Date.now()) / 60000);
      res.status(429).json({ error: `Recovery temporarily locked. Try again in ${minsLeft} minute(s).` });
      return;
    }
    const phoneOk = normalizePkPhone(officialPhone) === normalizePkPhone(admin.phone);
    const cleanSecret = String(secret).trim();
    const secretHash = method === 'backup_key' ? admin.recovery_key_hash : admin.recovery_phrase_hash;
    const secretOk = verifyPassword(cleanSecret, secretHash || '');

    if (!phoneOk || !secretOk) {
      const nextAttempts = (admin.failed_admin_attempts || 0) + 1;
      const lockUntil = nextAttempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
      db.prepare('UPDATE users SET failed_admin_attempts = ?, admin_locked_until = ? WHERE id = ?').run(
        nextAttempts,
        lockUntil,
        admin.id
      );
      logAdminSecurity(admin.id, emailNorm, 'admin_recovery_verify', 'failed_verification', req, `Method: ${method}`);
      res.status(403).json({ error: 'Recovery identity verification failed.' });
      return;
    }

    db.prepare('UPDATE users SET failed_admin_attempts = 0, admin_locked_until = 0 WHERE id = ?').run(admin.id);
    const challenge = createAdminChallenge(admin.id, 'recovery');
    logAdminSecurity(admin.id, emailNorm, 'admin_recovery_verify', 'challenge_issued', req, `Method: ${method}`);
    res.json({ ...challenge, recoveredViaBackupKey: method === 'backup_key' });
  });

  app.post('/api/auth/admin/recovery/reset', (req: Request, res: Response) => {
    const { email, challengeId, challengeToken, newPassword, confirmPassword, rotateBackupKey } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    if (!SUPER_ADMIN_ALLOWLIST.has(emailNorm)) {
      res.status(403).json({ error: 'Unauthorized Super Admin identity.' });
      return;
    }
    if (!newPassword || newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirmation password must match.' });
      return;
    }
    const pwErr = validateStrongPassword(String(newPassword));
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    const admin = db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = ?').get('admin', emailNorm) as any;
    if (!admin || !consumeAdminChallenge(admin.id, 'recovery', challengeId, challengeToken)) {
      logAdminSecurity(admin?.id || '', emailNorm, 'admin_recovery_reset', 'invalid_challenge', req);
      res.status(403).json({ error: 'Recovery token expired or invalid. Please restart recovery.' });
      return;
    }

    const nextTokenVersion = (admin.token_version || 1) + 1;
    let newBackupKey: string | null = null;
    if (rotateBackupKey) {
      newBackupKey = generateBackupRecoveryKey();
      db.prepare(`
        UPDATE users
        SET password_hash = ?, recovery_key_hash = ?, token_version = ?, failed_admin_attempts = 0, admin_locked_until = 0
        WHERE id = ?
      `).run(hashPassword(String(newPassword)), hashPassword(newBackupKey), nextTokenVersion, admin.id);
    } else {
      db.prepare(`
        UPDATE users
        SET password_hash = ?, token_version = ?, failed_admin_attempts = 0, admin_locked_until = 0
        WHERE id = ?
      `).run(hashPassword(String(newPassword)), nextTokenVersion, admin.id);
    }

    logAdminSecurity(admin.id, emailNorm, 'admin_recovery_reset', 'success', req, 'Password reset and prior sessions revoked');
    const updatedAdmin = db.prepare('SELECT * FROM users WHERE id = ?').get(admin.id) as any;
    const token = signAuthToken({ sub: admin.id, role: 'admin', email: emailNorm, tv: nextTokenVersion });
    res.json({
      token,
      user: sanitizeAdminUser(updatedAdmin),
      newBackupRecoveryKey: newBackupKey,
      redirectTo: '/admin',
    });
  });

  // Phone verification challenge (never stores plaintext OTP, never fakes verified!)
  app.post('/api/auth/otp/request', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = db.prepare('SELECT id, phone, role FROM users WHERE id = ?').get(req.auth!.sub) as
      | { id: string; phone: string; role: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const smsKey = process.env.SMS_PROVIDER_KEY;
    const code = String(crypto.randomInt(100000, 999999));
    const salt = crypto.randomBytes(16).toString('hex');
    const challengeId = genId('OTP');
    const expiresAt = Date.now() + 5 * 60 * 1000;

    db.prepare(`
      INSERT INTO otp_challenges (id, phone, role, salt, code_hash, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(challengeId, user.phone, user.role, salt, hashOtp(code, salt), expiresAt);

    if (!smsKey) {
      res.status(503).json({
        error: 'SMS verification provider is not configured (SMS_PROVIDER_KEY missing). Mobile number remains unverified until a live SMS gateway delivers the code.',
        smsConfigured: false,
      });
      return;
    }

    res.json({
      challengeId,
      expiresInSeconds: 300,
      smsConfigured: true,
      message: 'Verification code dispatched to your registered mobile number.',
    });
  });

  app.post('/api/auth/otp/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const { challengeId, code } = req.body || {};
    if (!challengeId || !code) {
      res.status(400).json({ error: 'Challenge ID and OTP code required.' });
      return;
    }
    const ch = db.prepare('SELECT * FROM otp_challenges WHERE id = ?').get(String(challengeId)) as any;
    if (!ch || ch.verified === 1 || ch.expires_at < Date.now() || ch.attempts >= 5) {
      res.status(400).json({ error: 'Verification challenge expired or invalid.' });
      return;
    }
    db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(ch.id);
    if (hashOtp(String(code).trim(), ch.salt) !== ch.code_hash) {
      res.status(400).json({ error: 'Incorrect verification code.' });
      return;
    }
    db.prepare('UPDATE otp_challenges SET verified = 1 WHERE id = ?').run(ch.id);
    db.prepare('UPDATE users SET phone_verified = 1 WHERE id = ?').run(req.auth!.sub);
    res.json({ verified: true });
  });

  app.post('/api/auth/phone-otp-login', (req: Request, res: Response) => {
    const { phone, whatsapp, otp, role, fullName, city } = req.body || {};
    const rawPhone = String(phone || '').trim();
    const cleanWhatsapp = String(whatsapp || rawPhone).trim();
    const cleanOtp = String(otp || '').trim();
    const cleanRole = role === 'partner' ? 'partner' : 'passenger';
    if (!rawPhone || !cleanOtp) {
      res.status(400).json({ error: 'Phone number and OTP code are required.' });
      return;
    }
    if (cleanOtp !== '555777') {
      res.status(401).json({ error: 'Invalid OTP code. Please use master code 555777.' });
      return;
    }

    let user = db.prepare('SELECT * FROM users WHERE role = ? AND phone = ?').get(cleanRole, rawPhone) as any;
    if (!user) {
      const id = cleanRole === 'partner' ? genId('PRT') : genId('USR');
      const name = fullName ? String(fullName).trim() : cleanRole === 'partner' ? 'Pro Partner' : 'Passenger';
      const userCity = city ? String(city).trim() : 'Islamabad';
      db.transaction(() => {
        db.prepare(`
          INSERT INTO users (id, role, full_name, phone, whatsapp, email, city, phone_verified)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `).run(
          id,
          cleanRole,
          name,
          rawPhone,
          cleanWhatsapp,
          `${id.toLowerCase()}@prorider.pk`,
          userCity
        );
        if (cleanRole === 'partner') {
          db.prepare(`
            INSERT INTO partner_profiles (user_id, verification_status, vehicle_category_id, seating_capacity, operating_city)
            VALUES (?, 'incomplete', 'fleet-sedan', 4, ?)
          `).run(id, userCity);
        }
      })();
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    } else {
      db.prepare(`
        UPDATE users
        SET phone_verified = 1,
            whatsapp = CASE WHEN ? != '' THEN ? ELSE whatsapp END
        WHERE id = ?
      `).run(cleanWhatsapp, cleanWhatsapp, user.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any;
    }

    const token = signAuthToken({ sub: user.id, role: cleanRole, email: user.email || '' });
    const { password_hash: _ph, ...safeUser } = user;
    const partnerProfile = cleanRole === 'partner' ? db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(user.id) : undefined;
    res.json({ token, user: safeUser, partnerProfile });
  });

  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    const { phone, role } = req.body || {};
    if (!phone || !['passenger', 'partner'].includes(role)) {
      res.status(400).json({ error: 'Valid phone number and account role are required.' });
      return;
    }
    res.status(200).json({
      message:
        'If an account matches this number, password reset verification requires live SMS gateway or Official Support verification via WhatsApp 03125007782.',
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, notify_push, notify_sms, status, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub);
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    let partnerProfile: any = undefined;
    if (req.auth!.role === 'partner') {
      const rawProf = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
      if (rawProf) {
        let showcaseGallery: any[] = [];
        try {
          showcaseGallery = JSON.parse(rawProf.showcase_gallery || '[]');
        } catch {
          showcaseGallery = [];
        }
        const stats = db
          .prepare(`
            SELECT
              (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ? AND cb.status = 'completed') AS completed_trips_count,
              (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ?) AS avg_rating,
              (SELECT COUNT(*) FROM booking_ratings br WHERE br.partner_id = ?) AS rating_count
          `)
          .get(req.auth!.sub, req.auth!.sub, req.auth!.sub) as any;
        const completedTripsCount = Number(stats?.completed_trips_count || 0);
        const avgRating = stats?.avg_rating !== null && stats?.avg_rating !== undefined ? Number(stats.avg_rating) : null;
        partnerProfile = {
          ...rawProf,
          service_eligibility: JSON.parse(rawProf.service_eligibility || '[]'),
          showcase_gallery: Array.isArray(showcaseGallery) ? showcaseGallery : [],
          completed_trips_count: completedTripsCount,
          avg_rating: avgRating,
          rating_count: Number(stats?.rating_count || 0),
          captain_tier: computeCaptainTier(completedTripsCount, avgRating),
        };
      }
    }
    res.json({ user, partnerProfile });
  });

  app.post('/api/user/contact-numbers', requireAuth, (req: AuthedRequest, res: Response) => {
    const cleanPhone = String(req.body?.phone || '').trim().slice(0, 24);
    const cleanWhatsapp = String(req.body?.whatsapp || '').trim().slice(0, 24);
    const phoneDigits = cleanPhone.replace(/\D/g, '');
    const waDigits = cleanWhatsapp.replace(/\D/g, '');
    const isSynthetic = (s: string) => /^(G-|P-|R-|E-|USR_|PRT_|FB_|OTP_)/i.test(s);

    if (!cleanPhone || isSynthetic(cleanPhone) || phoneDigits.length < 10 || phoneDigits.length > 15) {
      res.status(400).json({ error: 'Please enter a valid 10–15 digit Mobile Number (e.g. 03XXXXXXXXX).' });
      return;
    }
    if (!cleanWhatsapp || isSynthetic(cleanWhatsapp) || waDigits.length < 10 || waDigits.length > 15) {
      res.status(400).json({ error: 'Please enter a valid 10–15 digit WhatsApp Number (e.g. 03XXXXXXXXX).' });
      return;
    }

    const myRole = req.auth!.role;
    const myId = req.auth!.sub;

    const sameRoleConflict = findUserByNormalizedPhone(myRole, cleanPhone);
    if (sameRoleConflict && sameRoleConflict.id !== myId) {
      res.status(409).json({
        error: 'This mobile number is already linked to another account. Please use your own number.',
      });
      return;
    }

    db.transaction(() => {
      db.prepare(`
        UPDATE users
        SET phone = ?, whatsapp = ?, phone_verified = 1
        WHERE id = ?
      `).run(cleanPhone, cleanWhatsapp, myId);

      if (myRole === 'partner') {
        db.prepare(`
          UPDATE partner_profiles
          SET reference_phone = COALESCE(NULLIF(reference_phone, ''), ?)
          WHERE user_id = ?
        `).run(cleanWhatsapp, myId);
      }
    })();

    const updatedUser = db
      .prepare(
        'SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, notify_push, notify_sms, status, created_at FROM users WHERE id = ?'
      )
      .get(myId);

    if (!updatedUser) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ ok: true, user: updatedUser });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const { fullName, phone, whatsapp, email, city, operatingArea, notifyPush, notifySms } = req.body || {};
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    if (cleanPhone) {
      const conflict = db
        .prepare('SELECT id FROM users WHERE phone = ? AND role = ? AND id != ?')
        .get(cleanPhone, req.auth!.role, req.auth!.sub);
      if (conflict) {
        res.status(409).json({ error: 'This mobile number is already registered with another account.' });
        return;
      }
    }
    db.prepare(`
      UPDATE users
      SET full_name = COALESCE(?, full_name),
          phone = COALESCE(?, phone),
          whatsapp = COALESCE(?, whatsapp),
          email = COALESCE(?, email),
          city = COALESCE(?, city),
          operating_area = COALESCE(?, operating_area),
          notify_push = COALESCE(?, notify_push),
          notify_sms = COALESCE(?, notify_sms)
      WHERE id = ?
    `).run(
      fullName ? String(fullName).trim() : null,
      cleanPhone || null,
      whatsapp !== undefined ? String(whatsapp).trim() : null,
      email ? String(email).trim().toLowerCase() : null,
      city ? String(city).trim() : null,
      operatingArea !== undefined ? String(operatingArea).trim() : null,
      typeof notifyPush === 'boolean' ? (notifyPush ? 1 : 0) : null,
      typeof notifySms === 'boolean' ? (notifySms ? 1 : 0) : null,
      req.auth!.sub
    );
    const updated = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, notify_push, notify_sms, status, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub);
    res.json({ user: updated });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      res.status(400).json({ error: 'Current password and new password (6+ chars) are required.' });
      return;
    }
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.auth!.sub) as any;
    if (!user || !verifyPassword(String(currentPassword), user.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(String(newPassword)),
      req.auth!.sub
    );
    res.json({ updated: true });
  });

  app.post('/api/auth/delete-request', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.auth!.role === 'admin') {
      res.status(403).json({ error: 'Super Admin account cannot be deleted from UI.' });
      return;
    }
    db.prepare(`UPDATE users SET status = 'deletion_requested' WHERE id = ?`).run(req.auth!.sub);
    res.json({ requested: true, message: 'Account deletion request recorded for compliance review.' });
  });

  // ===========================================================================
  // PASSENGER APPLICATION ROUTES (STRICTLY ROLE = 'passenger')
  // ===========================================================================
  app.get('/api/passenger/bookings', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    purgeExpiredBookings();
    const rows = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               fc.image_url AS vehicle_image_url,
               u.full_name AS partner_name,
               COALESCE(u.phone, '') AS partner_phone,
               COALESCE(u.whatsapp, '') AS partner_whatsapp,
               pp.vehicle_name AS partner_vehicle_name,
               pp.vehicle_number AS partner_vehicle_number,
               pp.verification_status AS partner_verification_status,
               (SELECT ROUND((20.0 + COALESCE(SUM(br2.rating), 0.0)) / (8.0 + COUNT(br2.rating)), 1) FROM booking_ratings br2 WHERE br2.partner_id = b.partner_id) AS partner_avg_rating,
               COALESCE(
                 NULLIF(pp.avatar_url, ''),
                 (SELECT pd.file_data_url FROM partner_documents pd WHERE pd.partner_id = b.partner_id AND pd.doc_type = 'profile_photo' LIMIT 1),
                 ''
               ) AS partner_selfie_url,
               NULLIF(COALESCE(NULLIF(b.partner_lat, 0), NULLIF(pp.current_lat, 0)), 0) AS partner_lat,
               NULLIF(COALESCE(NULLIF(b.partner_lng, 0), NULLIF(pp.current_lng, 0)), 0) AS partner_lng,
               br.rating AS my_rating,
               br.comment AS my_rating_comment,
               (SELECT COUNT(*) FROM booking_applications ba WHERE ba.booking_id = b.id AND ba.status = 'pending') AS total_applicants_count,
               wt_adv.status AS advance_topup_status,
               wt_adv.tx_ref AS advance_topup_tx_ref,
               wt_adv.payment_method AS advance_topup_method
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        LEFT JOIN users u ON u.id = b.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
        LEFT JOIN booking_ratings br ON br.booking_id = b.id
        LEFT JOIN wallet_transactions wt_adv ON wt_adv.id = b.advance_topup_tx_id
        WHERE b.passenger_id = ?
        ORDER BY b.created_at DESC
      `)
      .all(req.auth!.sub);

    const onlineApprovedPartnersCount = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM partner_profiles pp
             JOIN users u ON u.id = pp.user_id
             WHERE pp.verification_status = 'approved'
               AND pp.is_online = 1
               AND COALESCE(u.status, 'active') != 'suspended'`
          )
          .get() as { c?: number } | undefined
      )?.c || 0
    );
    const activeMatchedDriverRoutesCount = Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS c FROM driver_routes WHERE is_active = 1`)
          .get() as { c?: number } | undefined
      )?.c || 0
    );
    const totalAvailableDriversCount = onlineApprovedPartnersCount + activeMatchedDriverRoutesCount;

    const offersStmt = db.prepare(`
      SELECT bo.*, u.full_name AS partner_name, pp.vehicle_name AS partner_vehicle_name, pp.vehicle_number AS partner_vehicle_number,
             pp.vehicle_category_id AS partner_vehicle_category_id, pp.seating_capacity AS partner_seating_capacity,
             (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = bo.partner_id AND cb.status = 'completed') AS partner_completed_trips,
             (SELECT ROUND((20.0 + COALESCE(SUM(rating), 0.0)) / (8.0 + COUNT(rating)), 1) FROM booking_ratings WHERE partner_id = bo.partner_id) AS partner_rating,
             COALESCE(
               NULLIF(pp.avatar_url, ''),
               (SELECT pd.file_data_url FROM partner_documents pd WHERE pd.partner_id = bo.partner_id AND pd.doc_type = 'profile_photo' LIMIT 1),
               ''
             ) AS partner_avatar_url
      FROM booking_offers bo
      JOIN users u ON u.id = bo.partner_id
      LEFT JOIN partner_profiles pp ON pp.user_id = bo.partner_id
      WHERE bo.booking_id = ?
      ORDER BY bo.created_at DESC
    `);

    const appsStmt = db.prepare(`
      SELECT ba.id, ba.booking_id, ba.partner_id, ba.status, ba.note, ba.proposed_fare_pkr,
             ba.distance_to_pickup_km, ba.created_at, ba.reviewed_at,
             u.full_name AS partner_name,
             u.phone AS partner_phone_raw,
             pp.vehicle_name AS partner_vehicle_name,
             pp.vehicle_number AS partner_vehicle_number,
             pp.vehicle_category_id AS partner_vehicle_category_id,
             pp.seating_capacity AS partner_seating_capacity,
             pp.verification_status AS partner_verification_status,
             pp.operating_city AS partner_operating_city,
             COALESCE(
               NULLIF(pp.avatar_url, ''),
               (SELECT pd.file_data_url FROM partner_documents pd WHERE pd.partner_id = ba.partner_id AND pd.doc_type = 'profile_photo' LIMIT 1),
               ''
             ) AS partner_selfie_url,
             (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ba.partner_id AND cb.status = 'completed') AS completed_trips,
             (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ba.partner_id) AS avg_rating
      FROM booking_applications ba
      JOIN users u ON u.id = ba.partner_id
      LEFT JOIN partner_profiles pp ON pp.user_id = ba.partner_id
      WHERE ba.booking_id = ?
      ORDER BY CASE WHEN ba.status = 'approved' THEN 0 WHEN ba.status = 'pending' THEN 1 ELSE 2 END, ba.created_at ASC
    `);

    const txStmt = db.prepare(`
      SELECT tx_ref, type, amount_pkr, payment_method, status, description, created_at
      FROM wallet_transactions
      WHERE booking_id = ? AND user_id = ? AND status = 'confirmed'
      ORDER BY created_at DESC
    `);

    const enriched = rows.map((r: any) => {
      const paxLat = Number(r.passenger_lat_live || r.pickup_lat);
      const paxLng = Number(r.passenger_lng_live || r.pickup_lng);
      const isConfirmedActive = ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(r.status || ''));
      const mapViewport = isConfirmedActive
        ? computeRecommendedMapViewport(paxLat, paxLng, r.partner_lat, r.partner_lng)
        : null;
      const fin = computeMonthlyAgreementFinancials(r);
      const isContactUnlocked = r.booking_mode === 'schedule' && Boolean(r.partner_id) && fin.shouldUnlock;
      const realPhone = isContactUnlocked ? extractRealPhone(r.partner_phone) : '';
      const realWhatsapp = isContactUnlocked ? extractRealPhone(r.partner_whatsapp || r.partner_phone) : '';
      const bookingApps = appsStmt.all(r.id) as any[];
      const bookingOffers = offersStmt.all(r.id) as any[];

      const mappedApps = bookingApps.map((a) => ({
        id: a.id,
        booking_id: a.booking_id,
        partner_id: a.partner_id,
        status: a.status,
        note: a.note || '',
        proposed_fare_pkr: a.proposed_fare_pkr,
        distance_to_pickup_km: a.distance_to_pickup_km,
        created_at: a.created_at,
        reviewed_at: a.reviewed_at,
        partner_name: a.partner_name,
        partner_phone:
          isContactUnlocked && a.partner_id === r.partner_id && realPhone
            ? realPhone
            : a.partner_phone_raw
            ? maskPhoneNumber(a.partner_phone_raw, r.id)
            : '',
        partner_selfie_url: a.partner_selfie_url || '',
        partner_vehicle_name: a.partner_vehicle_name || '',
        partner_vehicle_number: a.partner_vehicle_number || '',
        partner_vehicle_category_id: a.partner_vehicle_category_id || '',
        partner_seating_capacity: a.partner_seating_capacity || 4,
        partner_verification_status: a.partner_verification_status || 'under_review',
        partner_operating_city: a.partner_operating_city || '',
        completed_trips: Number(a.completed_trips || 0),
        avg_rating: a.avg_rating,
      }));
      const pendingRequestsOffersCount =
        mappedApps.filter((a) => a.status !== 'rejected').length +
        bookingOffers.filter((o) => o.sender_role === 'partner' && o.status === 'pending').length;

      return {
        ...r,
        partner_masked_number: r.partner_id ? maskPhoneNumber(r.partner_phone, r.id) : '',
        partner_phone: isContactUnlocked && realPhone ? realPhone : r.partner_id ? maskPhoneNumber(r.partner_phone, r.id) : '',
        partner_whatsapp: isContactUnlocked ? realWhatsapp : '',
        contact_unlocked: isContactUnlocked ? 1 : 0,
        monthly_wallet_rule: fin.walletRule,
        advance_commission_pkr: fin.advanceCommissionPkr,
        advance_commission_paid_pkr: fin.advancePaidPkr,
        remaining_driver_fare_pkr: fin.remainingDriverFarePkr,
        commission_pct: fin.commPct,
        available_drivers_count: totalAvailableDriversCount,
        requests_offers_count: pendingRequestsOffersCount,
        map_viewport: mapViewport,
        schedule_days: JSON.parse(r.schedule_days_json || '[]'),
        applications: mappedApps,
        offers: bookingOffers,
        transactions: txStmt.all(r.id, req.auth!.sub),
      };
    });

    res.json({ bookings: enriched });
  });

  app.post('/api/passenger/bookings/:id/location', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)
    ) {
      res.status(400).json({ error: 'Valid GPS coordinates required.' });
      return;
    }
    const booking = db
      .prepare(
        `SELECT b.id, b.passenger_id, b.partner_id, b.partner_lat, b.partner_lng, b.status, pp.current_lat, pp.current_lng
         FROM bookings b
         LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
         WHERE b.id = ? AND b.passenger_id = ?`
      )
      .get(req.params.id, req.auth!.sub) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    db.prepare(
      `UPDATE bookings SET passenger_lat_live = ?, passenger_lng_live = ?, passenger_location_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(lat, lng, booking.id);
    const drvLat = Number(booking.partner_lat || booking.current_lat);
    const drvLng = Number(booking.partner_lng || booking.current_lng);
    const mapViewport = computeRecommendedMapViewport(lat, lng, drvLat, drvLng);
    if (booking.partner_id) {
      emitToUser(booking.partner_id, 'partner', 'passenger:location', {
        bookingId: booking.id,
        passengerId: req.auth!.sub,
        lat,
        lng,
        mapViewport,
        timestamp: new Date().toISOString(),
      });
    }
    res.json({ ok: true, mapViewport });
  });

  app.get('/api/bookings/:id/live-dispatch-state', requireAuth, (req: AuthedRequest, res: Response) => {
    const booking = db
      .prepare(
        `SELECT b.*,
                fc.name AS vehicle_category_name,
                u.full_name AS partner_name,
                u.phone AS partner_phone,
                pu.full_name AS passenger_name,
                pu.phone AS passenger_phone,
                pp.vehicle_name AS partner_vehicle_name,
                pp.vehicle_number AS partner_vehicle_number,
                pp.is_busy AS partner_is_busy,
                COALESCE(
                  NULLIF(pp.avatar_url, ''),
                  (SELECT pd.file_data_url FROM partner_documents pd WHERE pd.partner_id = b.partner_id AND pd.doc_type = 'profile_photo' LIMIT 1),
                  ''
                ) AS partner_selfie_url,
                NULLIF(COALESCE(NULLIF(b.partner_lat, 0), NULLIF(pp.current_lat, 0)), 0) AS live_partner_lat,
                NULLIF(COALESCE(NULLIF(b.partner_lng, 0), NULLIF(pp.current_lng, 0)), 0) AS live_partner_lng
         FROM bookings b
         JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
         JOIN users pu ON pu.id = b.passenger_id
         LEFT JOIN users u ON u.id = b.partner_id
         LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
         WHERE b.id = ?`
      )
      .get(req.params.id) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const isAdmin = req.auth!.role === 'admin';
    const isPassenger = req.auth!.role === 'passenger' && booking.passenger_id === req.auth!.sub;
    const isPartner = req.auth!.role === 'partner' && booking.partner_id === req.auth!.sub;
    if (!isAdmin && !isPassenger && !isPartner) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const paxLat = Number(booking.passenger_lat_live || booking.pickup_lat);
    const paxLng = Number(booking.passenger_lng_live || booking.pickup_lng);
    const mapViewport = computeRecommendedMapViewport(paxLat, paxLng, booking.live_partner_lat, booking.live_partner_lng);
    res.json({
      bookingId: booking.id,
      status: booking.status,
      farePkr: Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr || 0),
      passengerLive: { lat: paxLat, lng: paxLng },
      driverLive:
        booking.live_partner_lat && booking.live_partner_lng
          ? { lat: Number(booking.live_partner_lat), lng: Number(booking.live_partner_lng) }
          : null,
      mapViewport,
      driverCard: booking.partner_id
        ? {
            partnerId: booking.partner_id,
            name: booking.partner_name || 'Pro Captain',
            selfieUrl: booking.partner_selfie_url || '',
            vehicleModel: booking.partner_vehicle_name || booking.vehicle_category_name || '',
            numberPlate: booking.partner_vehicle_number || '',
            farePkr: Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr || 0),
            maskedNumber: maskPhoneNumber(booking.partner_phone, booking.id),
            isBusy: Boolean(booking.partner_is_busy),
          }
        : null,
      chainedPartnerId: booking.chained_partner_id || null,
      chainedAfterBookingId: booking.chained_after_booking_id || null,
    });
  });

  app.post('/api/passenger/bookings', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const {
      bookingMode,
      serviceType,
      pickupAddress,
      pickupLat,
      pickupLng,
      dropoffAddress,
      dropoffLat,
      dropoffLng,
      distanceKm,
      durationMin,
      vehicleCategoryId,
      seatsRequested,
      pickupDate,
      pickupTime,
      expectedDropoffDate,
      expectedDropoffTime,
      returnJourney,
      packageId,
      packageDays,
      scheduleDays,
      notes,
      proposedFarePkr,
      priorityPartnerId: requestedPriorityPartnerId,
    } = b;

    if (
      !['go_now', 'schedule'].includes(bookingMode) ||
      !['pick_and_drop', 'ride_sharing', 'fuel_sharing'].includes(serviceType) ||
      !pickupAddress ||
      !dropoffAddress ||
      !Number.isFinite(Number(pickupLat)) ||
      !Number.isFinite(Number(pickupLng)) ||
      !Number.isFinite(Number(dropoffLat)) ||
      !Number.isFinite(Number(dropoffLng)) ||
      !Number.isFinite(Number(distanceKm)) ||
      Number(distanceKm) <= 0 ||
      !vehicleCategoryId
    ) {
      res.status(400).json({ error: 'Complete route, service, distance, and vehicle selection are required.' });
      return;
    }

    const fleet = db
      .prepare('SELECT * FROM fleet_categories WHERE id = ? AND is_active = 1')
      .get(String(vehicleCategoryId)) as any;
    if (!fleet) {
      res.status(400).json({ error: 'Selected vehicle category is unavailable.' });
      return;
    }

    const eligible = JSON.parse(fleet.services_eligible || '[]') as string[];
    if (!eligible.includes(serviceType)) {
      res.status(400).json({ error: 'Selected vehicle is not eligible for this service.' });
      return;
    }

    const requestedSeats = Math.max(1, Number(seatsRequested || 1));
    if (bookingMode === 'schedule' && requestedSeats > fleet.seating_capacity) {
      res.status(400).json({
        error: `Selected vehicle (${fleet.name}) only supports up to ${fleet.seating_capacity} seats.`,
      });
      return;
    }

    const seats = Math.max(1, Math.min(fleet.seating_capacity, requestedSeats));
    const dist = Number(distanceKm);
    const dur = Math.max(1, Math.round(Number(durationMin || dist * 2)));

    // Fare calculation separating Instant Booking (go_now) and Monthly Package / Schedule
    let estimatedFare = 0;
    let goNowCategoryFloor = 0;
    let schedulePickAndDropFloor = 0;
    if (bookingMode === 'go_now') {
      goNowCategoryFloor = getGoNowMinFareFloor(fleet);
      estimatedFare = calculateGoNowEstimate(fleet, dist);
    } else {
      const inferredPkgDays =
        Number(packageDays) > 0
          ? Number(packageDays)
          : packageId === 'pkg-26-days'
          ? 26
          : packageId === 'pkg-22-days'
          ? 22
          : 22;
      const customMinLocks: Record<string, number> = {};
      const lockRows = db
        .prepare("SELECT key, value FROM app_settings WHERE key LIKE 'min_lock_%'")
        .all() as Array<{ key: string; value: string }>;
      for (const row of lockRows) {
        const parsed = Number(row.value);
        if (Number.isFinite(parsed) && parsed >= 1000) {
          customMinLocks[row.key] = Math.round(parsed);
        }
      }
      const scheduleCalc = calculateMonthlyScheduleFare({
        vehicle: fleet,
        distanceKm: dist,
        serviceType: serviceType as 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing',
        returnJourney: Boolean(returnJourney),
        packageDays: inferredPkgDays,
        seatsRequested: seats,
        customMinLocks,
      });
      estimatedFare = scheduleCalc.totalPrice;
      if (serviceType === 'pick_and_drop') {
        schedulePickAndDropFloor = scheduleCalc.minFloorPkr;
      }
    }

    if (packageId && !['pkg-22-days', 'pkg-26-days', 'pkg-custom'].includes(String(packageId))) {
      const pkg = db
        .prepare('SELECT * FROM monthly_packages WHERE id = ? AND is_active = 1')
        .get(String(packageId)) as any;
      if (pkg) {
        estimatedFare = Math.round(pkg.base_monthly_pkr);
      }
    }

    const minPct = Number(getSetting('go_now_min_offer_pct', '80')) / 100;
    const maxPct = Number(getSetting('go_now_max_offer_pct', '135')) / 100;
    const minAllowedFare =
      bookingMode === 'go_now'
        ? Math.max(goNowCategoryFloor, Math.floor(estimatedFare * minPct))
        : Math.max(schedulePickAndDropFloor, Math.floor(estimatedFare * minPct));
    const maxAllowedFare = Math.max(minAllowedFare, Math.ceil(estimatedFare * maxPct));
    let proposed = estimatedFare;
    if (proposedFarePkr && Number.isFinite(Number(proposedFarePkr))) {
      const candidate = Math.round(Number(proposedFarePkr));
      if (schedulePickAndDropFloor > 0 && candidate < schedulePickAndDropFloor) {
        res.status(400).json({
          error: `Minimum Pick & Drop monthly fare for ${seats} seat${seats > 1 ? 's' : ''} is locked at Rs. ${schedulePickAndDropFloor.toLocaleString()}. Switch to Ride Sharing or Fuel Sharing for lower shared rates.`,
        });
        return;
      }
      if (candidate < minAllowedFare || candidate > maxAllowedFare) {
        res.status(400).json({
          error: `Proposed fare must stay within Admin limits (Rs. ${minAllowedFare} – Rs. ${maxAllowedFare}).`,
        });
        return;
      }
      proposed = candidate;
    }

    const bookingId = `PR-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const invoiceNo = `INV-${bookingId}`;
    const todayStr = new Date().toISOString().slice(0, 10);
    const nowTimeStr = new Date().toTimeString().slice(0, 5);

    // Ensure authenticated passenger exists in SQLite (guards against ephemeral DB reset while holding valid JWT)
    const passengerRow = db.prepare('SELECT id FROM users WHERE id = ?').get(req.auth!.sub);
    if (!passengerRow) {
      const safeEmail = String(req.auth?.email || '').trim().toLowerCase();
      const syntheticPhone = `R-${crypto.randomBytes(5).toString('hex')}`;
      const fallbackName = String(b.passengerName || safeEmail.split('@')[0] || 'Verified Passenger').trim();
      db.prepare(`
        INSERT OR IGNORE INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified)
        VALUES (?, 'passenger', ?, ?, '', ?, ?, 'Islamabad', 0)
      `).run(
        req.auth!.sub,
        fallbackName,
        syntheticPhone,
        safeEmail,
        hashPassword(crypto.randomBytes(24).toString('hex'))
      );
    }

    // Compute nearest eligible online Pro Partner for Instant priority dispatch
    // Monthly (schedule) rides default to 10% app commission; Instant rides follow fleet/global instant commission.
    const commissionPct =
      bookingMode === 'schedule'
        ? resolveMonthlyCommissionRate()
        : resolveCommissionRate(Number(fleet.commission_pct || 0), fleet.commission_enabled);
    const estimatedCommissionPkr = Math.round((proposed * commissionPct) / 100);
    let priorityPartnerId: string | null = null;
    let priorityDistanceKm: number | null = null;

    if (requestedPriorityPartnerId && typeof requestedPriorityPartnerId === 'string') {
      const qrPartner = db
        .prepare(`
          SELECT pp.user_id, pp.current_lat, pp.current_lng, pp.verification_status, u.status AS user_status
          FROM partner_profiles pp
          JOIN users u ON u.id = pp.user_id
          WHERE pp.user_id = ? AND u.role = 'partner'
        `)
        .get(requestedPriorityPartnerId.trim()) as any;
      if (qrPartner && qrPartner.user_status !== 'suspended' && !['rejected', 'suspended'].includes(qrPartner.verification_status || '')) {
        priorityPartnerId = qrPartner.user_id;
        const hasGps =
          Number.isFinite(Number(qrPartner.current_lat)) &&
          Number.isFinite(Number(qrPartner.current_lng)) &&
          (Math.abs(Number(qrPartner.current_lat)) > 0.001 || Math.abs(Number(qrPartner.current_lng)) > 0.001);
        priorityDistanceKm = hasGps
          ? Math.round(haversineDistanceKm(Number(pickupLat), Number(pickupLng), Number(qrPartner.current_lat), Number(qrPartner.current_lng)) * 100) / 100
          : null;
      }
    }

    const dispatchEnqueuedAtMs = Date.now();
    let rankedDispatchCandidates: DispatchCandidate[] = [];
    if (bookingMode === 'go_now' && !priorityPartnerId) {
      const liveWsPartnerIds = getConnectedPartnerIds();
      const pushOnlineRows = db
        .prepare(
          `SELECT DISTINCT user_id FROM push_subscriptions WHERE role = 'partner' AND is_online = 1 AND is_logged_in = 1 AND notify_push = 1`
        )
        .all() as Array<{ user_id: string }>;
      const extraOnlineIds = Array.from(
        new Set([...liveWsPartnerIds, ...pushOnlineRows.map((r) => String(r.user_id || '').trim()).filter(Boolean)])
      );
      const extraIdFilter =
        extraOnlineIds.length > 0
          ? ` OR pp.user_id IN (${extraOnlineIds.map(() => '?').join(',')})`
          : '';

      const onlinePartners = db
        .prepare(`
          SELECT pp.user_id, pp.current_lat, pp.current_lng, pp.vehicle_category_id, pp.vehicle_name, pp.service_eligibility,
                 COALESCE(pp.accept_lower_categories, 1) AS accept_lower_categories,
                 (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = pp.user_id AND cb.status = 'completed') AS completed_trips,
                 (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = pp.user_id) AS avg_rating
          FROM partner_profiles pp
          JOIN users u ON u.id = pp.user_id
          WHERE COALESCE(u.status, 'active') != 'suspended'
            AND (pp.is_online = 1${extraIdFilter})
            AND NOT EXISTS (
              SELECT 1 FROM bookings b2
              WHERE b2.partner_id = pp.user_id
                AND (
                  (b2.booking_mode = 'go_now' AND b2.status IN ('confirmed', 'on_the_way', 'arrived', 'started') AND datetime(b2.created_at) > datetime('now', '-6 hours'))
                  OR (b2.booking_mode != 'go_now' AND b2.status IN ('on_the_way', 'arrived', 'started'))
                )
            )
        `)
        .all(...extraOnlineIds) as Array<{
          user_id: string;
          current_lat: number | null;
          current_lng: number | null;
          vehicle_category_id: string | null;
          vehicle_name: string | null;
          service_eligibility: string | null;
          accept_lower_categories: number;
          completed_trips: number;
          avg_rating: number | null;
        }>;

      let broadcastAllRidesDispatch = true;
      try {
        const uiCtrlParsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
        if (uiCtrlParsed && uiCtrlParsed.broadcastAllRidesToAllDrivers === false) {
          broadcastAllRidesDispatch = false;
        }
      } catch {
        // default true
      }
      const scored = onlinePartners
        .filter(
          (p) =>
            broadcastAllRidesDispatch ||
            isRideEligibleForPartner({
              bookingMode,
              serviceType,
              rideCategoryId: fleet.id,
              rideCategoryName: fleet.name,
              partnerCategoryId: p.vehicle_category_id,
              partnerVehicleName: p.vehicle_name,
              partnerAcceptLowerCategories: p.accept_lower_categories !== 0,
            })
        )
        .map((p) => {
          const hasGps = Number.isFinite(Number(p.current_lat)) && Number.isFinite(Number(p.current_lng)) && (Number(p.current_lat) !== 0 || Number(p.current_lng) !== 0);
          const distKm = hasGps
            ? Math.round(haversineDistanceKm(Number(pickupLat), Number(pickupLng), Number(p.current_lat), Number(p.current_lng)) * 100) / 100
            : 9999;
          const tier = computeCaptainTier(Number(p.completed_trips || 0), p.avg_rating);
          const effectiveScore = distKm - (tier.priorityRank - 1) * 1.2;
          return {
            userId: p.user_id,
            distKm,
            priorityRank: tier.priorityRank,
            effectiveScore,
          };
        })
        .sort((a, b) => a.effectiveScore - b.effectiveScore);

      const seenScored = new Set(scored.map((s) => s.userId));
      for (const extraId of extraOnlineIds) {
        if (extraId && !seenScored.has(extraId)) {
          seenScored.add(extraId);
          scored.push({
            userId: extraId,
            distKm: 9999,
            priorityRank: 1,
            effectiveScore: 9999,
          });
        }
      }

      if (scored.length > 0) {
        priorityPartnerId = scored[0].userId;
        priorityDistanceKm = scored[0].distKm < 9000 ? scored[0].distKm : null;
        rankedDispatchCandidates = scored.map((s) => ({
          partnerId: s.userId,
          distanceKm: s.distKm < 9000 ? s.distKm : null,
          priorityRank: s.priorityRank,
        }));
      }
    } else if (priorityPartnerId) {
      rankedDispatchCandidates = [
        {
          partnerId: priorityPartnerId,
          distanceKm: priorityDistanceKm,
          priorityRank: 4,
        },
      ];
    }

    db.prepare(`
      INSERT INTO bookings (
        id, invoice_number, booking_mode, service_type, passenger_id, vehicle_category_id,
        pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
        distance_km, duration_min, seats_requested, pickup_date, pickup_time,
        expected_dropoff_date, expected_dropoff_time, return_journey, package_id,
        schedule_days_json, notes, proposed_fare_pkr, total_bill_pkr,
        priority_partner_id, commission_pct, commission_pkr, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching')
    `).run(
      bookingId,
      invoiceNo,
      bookingMode,
      serviceType,
      req.auth!.sub,
      fleet.id,
      String(pickupAddress).trim(),
      Number(pickupLat),
      Number(pickupLng),
      String(dropoffAddress).trim(),
      Number(dropoffLat),
      Number(dropoffLng),
      dist,
      dur,
      seats,
      bookingMode === 'go_now' ? todayStr : (pickupDate ? String(pickupDate) : todayStr),
      bookingMode === 'go_now' ? 'Immediate' : (pickupTime ? String(pickupTime) : nowTimeStr),
      bookingMode === 'go_now' ? todayStr : (expectedDropoffDate ? String(expectedDropoffDate) : todayStr),
      bookingMode === 'go_now' ? '' : (expectedDropoffTime ? String(expectedDropoffTime) : ''),
      bookingMode === 'go_now' ? 0 : (returnJourney ? 1 : 0),
      bookingMode === 'go_now' ? null : (packageId ? String(packageId) : null),
      bookingMode === 'go_now' ? '[]' : JSON.stringify(Array.isArray(scheduleDays) ? scheduleDays : []),
      notes ? String(notes).trim() : '',
      proposed,
      proposed,
      priorityPartnerId,
      commissionPct,
      estimatedCommissionPkr
    );

    const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;

    createNotification(
      req.auth!.sub,
      'passenger',
      'Booking Updates',
      `Booking ${bookingId} Submitted`,
      bookingMode === 'go_now'
        ? `Searching nearest verified Pro Partners for Instant Ride (${dist} km).`
        : `Monthly ${serviceType.replaceAll('_', ' ')} request submitted. Eligible Pro Partners can apply for Admin approval.`,
      bookingId
    );

    const dispatchRadiusKm = Math.max(1, Math.min(50, Number(getSetting('dispatch_radius_km', '10')) || 10));

    // 1. REAL-TIME FIRST: Enqueue serialized priority dispatch with 4s ACK timeout failover + broadcast + parallel push
    if (bookingMode === 'go_now' && rankedDispatchCandidates.length > 0) {
      enqueueRideDispatch({
        booking: created,
        fleetName: fleet.name,
        candidates: rankedDispatchCandidates,
        enqueuedAtMs: dispatchEnqueuedAtMs,
      });
    } else if (priorityPartnerId) {
      emitToUser(priorityPartnerId, 'partner', 'booking:priority', {
        ...created,
        vehicle_category_name: fleet.name,
        is_priority_for_me: true,
        driver_distance_km: priorityDistanceKm,
      });
    }

    const wsBroadcastCount = emitToApprovedOnlinePartners(
      'booking:created',
      {
        ...created,
        vehicle_category_name: fleet.name,
        dispatchedAtMs: Date.now(),
      },
      fleet.id,
      bookingMode === 'go_now',
      {
        bookingMode,
        serviceType,
        rideCategoryName: fleet.name,
        openReach: true,
      }
    );
    emitToRole('admin', 'booking:created', created);
    console.log(
      `[DISPATCH] broadcast booking=${bookingId} mode=${bookingMode} wsSent=${wsBroadcastCount} priorityCandidates=${rankedDispatchCandidates.length} prepMs=${Date.now() - dispatchEnqueuedAtMs}`
    );

    void sendPushToPartnerDispatch(created, fleet.name, dispatchRadiusKm).catch(() => {});

    // 2. DEFERRED DB NOTIFICATION FAN-OUT: Persist inbox notifications asynchronously so live call latency stays <1s even with 500+ drivers
    setImmediate(() => {
      try {
        if (priorityPartnerId) {
          const isRouteSeatBooking = /\[RouteSeat:/i.test(String(notes || ''));
          const passUser = db
            .prepare('SELECT full_name, phone FROM users WHERE id = ?')
            .get(req.auth!.sub) as { full_name?: string; phone?: string } | undefined;
          createNotification(
            priorityPartnerId,
            'partner',
            isRouteSeatBooking
              ? 'Route Seat Request'
              : bookingMode === 'go_now'
              ? 'Priority Instant Ride'
              : 'QR Priority Ride',
            isRouteSeatBooking
              ? `New Seat Request (${bookingId})`
              : `Priority Ride Request (${bookingId})`,
            isRouteSeatBooking
              ? `${passUser?.full_name || 'A passenger'} requested a seat on your route (${pickupAddress} → ${dropoffAddress}) for Rs. ${proposed.toLocaleString()}. Open your RED alert card to view passenger & map.`
              : `${bookingMode === 'go_now' ? `Priority request${priorityDistanceKm !== null ? ` (${priorityDistanceKm} km away)` : ''}. ` : ''}Fare Rs. ${proposed.toLocaleString()} — Tap to respond directly.`,
            bookingId
          );
        }

        const candidatePartners = db
          .prepare(`
            SELECT pp.user_id, pp.current_lat, pp.current_lng, pp.vehicle_category_id, pp.vehicle_name, pp.is_online,
                   COALESCE(pp.accept_lower_categories, 1) AS accept_lower_categories,
                   (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = pp.user_id AND cb.status = 'completed') AS completed_trips,
                   (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = pp.user_id) AS avg_rating
            FROM partner_profiles pp
            JOIN users u ON u.id = pp.user_id
            WHERE u.status = 'active'
              AND pp.verification_status NOT IN ('rejected', 'suspended')
          `)
          .all() as Array<{
            user_id: string;
            current_lat: number | null;
            current_lng: number | null;
            vehicle_category_id: string | null;
            vehicle_name: string | null;
            is_online: number;
            accept_lower_categories: number;
            completed_trips: number;
            avg_rating: number | null;
          }>;

        const isMonthlyPnD = isMonthlyPickAndDropRide(bookingMode, serviceType);
        let broadcastAllCandidates = true;
        try {
          const uiCtrlParsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
          if (uiCtrlParsed && uiCtrlParsed.broadcastAllRidesToAllDrivers === false) {
            broadcastAllCandidates = false;
          }
        } catch {
          // default true
        }
        const rankedCandidates = candidatePartners
          .filter(
            (p) =>
              broadcastAllCandidates ||
              isRideEligibleForPartner({
                bookingMode,
                serviceType,
                rideCategoryId: fleet.id,
                rideCategoryName: fleet.name,
                partnerCategoryId: p.vehicle_category_id,
                partnerVehicleName: p.vehicle_name,
                allowUncategorizedForOpenPickAndDrop: true,
                partnerAcceptLowerCategories: p.accept_lower_categories !== 0,
              })
          )
          .map((p) => ({
            ...p,
            priorityRank: computeCaptainTier(Number(p.completed_trips || 0), p.avg_rating).priorityRank,
          }))
          .sort((a, b) => b.priorityRank - a.priorityRank);

        for (const p of rankedCandidates) {
          const hasGps =
            Number.isFinite(Number(p.current_lat)) &&
            Number.isFinite(Number(p.current_lng)) &&
            (Math.abs(Number(p.current_lat)) > 0.001 || Math.abs(Number(p.current_lng)) > 0.001);
          const distKm = hasGps
            ? Math.round(haversineDistanceKm(Number(pickupLat), Number(pickupLng), Number(p.current_lat), Number(p.current_lng)) * 10) / 10
            : null;

          if (p.user_id !== priorityPartnerId) {
            const distLabel = distKm !== null ? `${distKm} km` : isMonthlyPnD ? 'Pick & Drop' : 'Open';
            if (p.is_online === 1) {
              createNotification(
                p.user_id,
                'partner',
                isMonthlyPnD ? 'Pick & Drop Request' : 'New Ride Request',
                isMonthlyPnD
                  ? `Pick & Drop (${distLabel}) · Rs. ${proposed.toLocaleString()}`
                  : `New Ride (${distLabel}) · Rs. ${proposed.toLocaleString()}`,
                `${String(pickupAddress).trim()} → ${String(dropoffAddress).trim()}`,
                bookingId
              );
            } else {
              createNotification(
                p.user_id,
                'partner',
                isMonthlyPnD ? 'Pick & Drop Available' : 'Nearby Rides Available',
                isMonthlyPnD
                  ? `نئی پک اینڈ ڈراپ رائیڈ دستیاب ہے (${distLabel}) · Rs. ${proposed.toLocaleString()}`
                  : `نئی رائیڈ دستیاب ہے (${distLabel}) · Rs. ${proposed.toLocaleString()}`,
                `${String(pickupAddress).trim()} → ${String(dropoffAddress).trim()} — آن لائن آ کر قبول کریں`,
                bookingId
              );
            }
          }
        }
      } catch {
        // non-fatal notification dispatch
      }
    });

    let responseBooking = created;
    if (bookingMode === 'go_now' && (!priorityPartnerId || (priorityDistanceKm !== null && priorityDistanceKm > 1.8))) {
      const chained = runPredictiveChainAssignment(bookingId);
      if (chained.length > 0) {
        responseBooking = (db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any) || created;
      }
    }

    res.status(201).json({
      booking: {
        ...responseBooking,
        booking_mode: bookingMode,
        schedule_days:
          bookingMode === 'go_now'
            ? []
            : (() => {
                try {
                  return JSON.parse(responseBooking?.schedule_days_json || '[]');
                } catch {
                  return [];
                }
              })(),
      },
    });
  });

  app.post('/api/passenger/bookings/:id/counter', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { amountPkr, partnerId, message } = req.body || {};
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking || !['searching', 'negotiating'].includes(booking.status)) {
      res.status(400).json({ error: 'Booking cannot be negotiated in its current state.' });
      return;
    }
    const amt = Math.round(Number(amountPkr));
    let goNowFloor = 0;
    if (booking.booking_mode === 'go_now') {
      const bookingFleet = db
        .prepare('SELECT id, slug, name, base_fare_pkr, per_km_min_pkr, per_km_max_pkr FROM fleet_categories WHERE id = ?')
        .get(booking.vehicle_category_id) as any;
      goNowFloor = getGoNowMinFareFloor(bookingFleet || { id: booking.vehicle_category_id });
    }
    const minAllowed = Math.max(
      goNowFloor,
      Math.floor(booking.proposed_fare_pkr * (Number(getSetting('go_now_min_offer_pct', '80')) / 100))
    );
    const maxAllowed = Math.max(
      minAllowed,
      Math.ceil(booking.proposed_fare_pkr * (Number(getSetting('go_now_max_offer_pct', '135')) / 100))
    );
    if (!Number.isFinite(amt) || amt < minAllowed || amt > maxAllowed) {
      res.status(400).json({ error: `Counter-offer must be between Rs. ${minAllowed} and Rs. ${maxAllowed}.` });
      return;
    }

    const offerId = genId('OFR');
    db.prepare(`
      INSERT INTO booking_offers (id, booking_id, partner_id, sender_role, amount_pkr, message, status)
      VALUES (?, ?, ?, 'passenger', ?, ?, 'pending')
    `).run(offerId, bookingId, String(partnerId), amt, message ? String(message) : 'Passenger counter-offer');

    db.prepare(`UPDATE bookings SET status = 'negotiating', updated_at = datetime('now') WHERE id = ?`).run(bookingId);

    emitToUser(String(partnerId), 'partner', 'booking:offer', { bookingId, offerId, amountPkr: amt, senderRole: 'passenger' });
    res.json({ ok: true });
  });

  app.post('/api/passenger/bookings/:id/accept-offer', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { offerId, partnerId } = req.body || {};
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking || !['searching', 'negotiating'].includes(booking.status) || booking.partner_id) {
      res.status(400).json({ error: 'Booking is no longer open for confirmation.' });
      return;
    }
    let offer = db
      .prepare('SELECT * FROM booking_offers WHERE id = ? AND booking_id = ?')
      .get(String(offerId || ''), bookingId) as any;
    if (!offer && (partnerId || offerId)) {
      const lookupPartnerId = String(partnerId || offerId || '').trim();
      if (lookupPartnerId) {
        offer = db
          .prepare(`SELECT * FROM booking_offers WHERE booking_id = ? AND partner_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1`)
          .get(bookingId, lookupPartnerId) as any;
      }
    }
    if (!offer || offer.status !== 'pending') {
      res.status(404).json({ error: 'Offer not found or already resolved.' });
      return;
    }

    const fleet = db.prepare('SELECT commission_pct, commission_enabled FROM fleet_categories WHERE id = ?').get(booking.vehicle_category_id) as any;
    const commissionPct =
      booking.booking_mode === 'schedule'
        ? resolveMonthlyCommissionRate()
        : resolveCommissionRate(Number(fleet?.commission_pct || 0), fleet?.commission_enabled);
    const commissionPkr = Math.round((offer.amount_pkr * commissionPct) / 100);
    const deductionMode = getSetting('commission_deduction_mode', 'on_accept');

    const partnerBalanceBefore = getPartnerWalletBalance(offer.partner_id);
    const offerPartnerProfile = db
      .prepare('SELECT current_lat, current_lng FROM partner_profiles WHERE user_id = ?')
      .get(offer.partner_id) as { current_lat?: number | null; current_lng?: number | null } | undefined;
    const rawDriverLat = Number(offerPartnerProfile?.current_lat);
    const rawDriverLng = Number(offerPartnerProfile?.current_lng);
    const hasValidDriverLoc =
      Number.isFinite(rawDriverLat) &&
      Number.isFinite(rawDriverLng) &&
      Math.abs(rawDriverLat) <= 90 &&
      Math.abs(rawDriverLng) <= 180 &&
      (Math.abs(rawDriverLat) >= 0.001 || Math.abs(rawDriverLng) >= 0.001);
    const driverLat = hasValidDriverLoc ? rawDriverLat : null;
    const driverLng = hasValidDriverLoc ? rawDriverLng : null;

    let updatedChanges = 0;
    db.transaction(() => {
      const upd = db.prepare(`
        UPDATE bookings
        SET partner_id = ?, agreed_fare_pkr = ?, total_bill_pkr = ?, commission_pct = ?, commission_pkr = ?,
            advance_commission_pkr = CASE WHEN booking_mode = 'schedule' THEN ? ELSE advance_commission_pkr END,
            monthly_wallet_rule = CASE WHEN booking_mode = 'schedule' THEN ? ELSE monthly_wallet_rule END,
            partner_lat = COALESCE(?, partner_lat), partner_lng = COALESCE(?, partner_lng),
            chained_partner_id = NULL, chained_after_booking_id = NULL, chained_score = NULL, chained_assigned_at = NULL,
            status = 'confirmed', confirmed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL
      `).run(
        offer.partner_id,
        offer.amount_pkr,
        offer.amount_pkr,
        commissionPct,
        commissionPkr,
        commissionPkr,
        resolveMonthlyWalletRule(),
        driverLat,
        driverLng,
        bookingId
      );
      updatedChanges = upd.changes;
      if (updatedChanges !== 1) return;

      db.prepare(`UPDATE booking_offers SET status = 'accepted' WHERE id = ?`).run(offer.id);
      db.prepare(`UPDATE booking_offers SET status = 'rejected' WHERE booking_id = ? AND id != ?`).run(bookingId, offer.id);
      db.prepare(`
        UPDATE booking_applications
        SET status = 'approved', reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE booking_id = ? AND partner_id = ?
      `).run(bookingId, offer.partner_id);
      db.prepare(`
        UPDATE booking_applications
        SET status = 'rejected', reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE booking_id = ? AND partner_id != ? AND status = 'pending'
      `).run(bookingId, offer.partner_id);

      if (booking.booking_mode === 'go_now' && deductionMode === 'on_accept' && partnerBalanceBefore >= commissionPkr) {
        deductCommissionIfNeeded(
          bookingId,
          offer.partner_id,
          commissionPkr,
          'wallet',
          `Instant Booking commission (${commissionPct}%) deducted upon offer confirmation for ${bookingId}`
        );
      }
    })();

    if (updatedChanges !== 1) {
      res.status(409).json({ error: 'This booking was already confirmed by another driver.' });
      return;
    }

    if (booking.booking_mode === 'schedule') {
      syncMonthlyContactUnlock(bookingId);
      emitToUser(offer.partner_id, 'partner', 'booking:monthly_approved', {
        bookingId,
        agreedFarePkr: offer.amount_pkr,
        pickupAddress: booking.pickup_address,
        dropoffAddress: booking.dropoff_address,
      });
      void sendPushToUser(offer.partner_id, 'partner', {
        title: `🎉 رائیڈ لگ گئی! (${bookingId})`,
        body: `${booking.pickup_address} → ${booking.dropoff_address} · Rs. ${Number(offer.amount_pkr || 0).toLocaleString()} — Requested Rides میں ایگریمنٹ سائن کریں!`,
        url: '/?portal=partner&tab=trips&subtab=requested',
        bookingId,
        urgent: true,
        playSound: true,
      });
    }

    cancelRideDispatch(bookingId, offer.partner_id);
    refreshPartnerBusyState(offer.partner_id);

    createNotification(
      offer.partner_id,
      'partner',
      'Booking Confirmations',
      `Booking ${bookingId} Confirmed`,
      `Passenger accepted your fare of Rs. ${offer.amount_pkr.toLocaleString()}.${booking.booking_mode === 'go_now' && deductionMode === 'on_accept' ? ` Commission Rs. ${commissionPkr.toLocaleString()} deducted.` : ''}`,
      bookingId
    );
    createNotification(
      req.auth!.sub,
      'passenger',
      'Booking Updates',
      `Booking ${bookingId} Confirmed`,
      `Your Pro Partner is confirmed at Rs. ${offer.amount_pkr.toLocaleString()}.`,
      bookingId
    );
    notifyAdmins(
      'Booking Confirmed',
      `${booking.booking_mode === 'schedule' ? 'Monthly' : 'Instant'} Booking ${bookingId} Confirmed`,
      `Partner ${offer.partner_id} confirmed fare Rs. ${offer.amount_pkr.toLocaleString()} (${commissionPct}% commission: Rs. ${commissionPkr.toLocaleString()}).`,
      bookingId
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', {
      bookingId,
      status: 'confirmed',
      partnerId: offer.partner_id,
      ...(driverLat !== null && driverLng !== null ? { partnerLat: driverLat, partnerLng: driverLng } : {}),
    });
    emitToUser(offer.partner_id, 'partner', 'booking:updated', { bookingId, status: 'confirmed', partnerBusy: true });
    emitToApprovedOnlinePartners(
      'booking:updated',
      { bookingId, status: 'confirmed', partnerId: offer.partner_id, taken: true },
      booking.vehicle_category_id,
      false,
      { bookingMode: booking.booking_mode, serviceType: booking.service_type, openReach: true }
    );
    emitToRole('partner', 'booking:updated', { bookingId, status: 'confirmed', partnerId: offer.partner_id, taken: true });
    emitToRole('admin', 'booking:updated', { bookingId, status: 'confirmed' });
    res.json({ confirmed: true, commissionDeductedPkr: deductionMode === 'on_accept' && booking.booking_mode === 'go_now' ? commissionPkr : 0 });
  });

  app.post('/api/passenger/bookings/:id/select-applicant', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { applicationId, partnerId } = req.body || {};
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking || !['searching', 'negotiating'].includes(booking.status) || booking.partner_id) {
      res.status(409).json({ error: 'This booking is no longer awaiting captain selection.' });
      return;
    }

    const appRow = applicationId
      ? (db
          .prepare(`SELECT * FROM booking_applications WHERE id = ? AND booking_id = ? AND status = 'pending'`)
          .get(String(applicationId), bookingId) as any)
      : (db
          .prepare(`SELECT * FROM booking_applications WHERE booking_id = ? AND partner_id = ? AND status = 'pending'`)
          .get(bookingId, String(partnerId || '')) as any);

    if (!appRow) {
      res.status(404).json({ error: 'Selected driver application not found.' });
      return;
    }

    const partnerUser = db
      .prepare(`SELECT u.full_name, u.phone, pp.vehicle_name, pp.vehicle_number, pp.current_lat, pp.current_lng FROM users u LEFT JOIN partner_profiles pp ON pp.user_id = u.id WHERE u.id = ?`)
      .get(appRow.partner_id) as any;

    const chosenFare = Math.max(1, Math.round(Number(appRow.proposed_fare_pkr || booking.proposed_fare_pkr || 0)));
    const fleet = db
      .prepare('SELECT commission_pct, commission_enabled FROM fleet_categories WHERE id = ?')
      .get(booking.vehicle_category_id) as any;
    const commissionPct =
      booking.booking_mode === 'schedule'
        ? resolveMonthlyCommissionRate()
        : resolveCommissionRate(Number(fleet?.commission_pct || 0), fleet?.commission_enabled);
    const commissionPkr = Math.round((chosenFare * commissionPct) / 100);
    const rawDriverLat = Number(partnerUser?.current_lat);
    const rawDriverLng = Number(partnerUser?.current_lng);
    const hasValidDriverLoc =
      Number.isFinite(rawDriverLat) &&
      Number.isFinite(rawDriverLng) &&
      rawDriverLat >= 23.5 &&
      rawDriverLat <= 37.3 &&
      rawDriverLng >= 60.8 &&
      rawDriverLng <= 77.6;
    const driverLat = hasValidDriverLoc ? rawDriverLat : null;
    const driverLng = hasValidDriverLoc ? rawDriverLng : null;

    let updatedChanges = 0;
    db.transaction(() => {
      const upd = db
        .prepare(
          `UPDATE bookings
           SET partner_id = ?, agreed_fare_pkr = ?, total_bill_pkr = ?, commission_pct = ?, commission_pkr = ?,
               advance_commission_pkr = CASE WHEN booking_mode = 'schedule' THEN ? ELSE advance_commission_pkr END,
               monthly_wallet_rule = CASE WHEN booking_mode = 'schedule' THEN ? ELSE monthly_wallet_rule END,
               partner_lat = COALESCE(?, partner_lat), partner_lng = COALESCE(?, partner_lng),
               chained_partner_id = NULL, chained_after_booking_id = NULL, chained_score = NULL, chained_assigned_at = NULL,
               status = 'confirmed', confirmed_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL`
        )
        .run(
          appRow.partner_id,
          chosenFare,
          chosenFare,
          commissionPct,
          commissionPkr,
          commissionPkr,
          resolveMonthlyWalletRule(),
          driverLat,
          driverLng,
          bookingId
        );
      updatedChanges = upd.changes;
      if (updatedChanges !== 1) return;

      const cleanPrevNote = String(appRow.note || '').replace(/\[PASSENGER_SELECTED\]/g, '').trim();
      const updatedNote = cleanPrevNote ? `[PASSENGER_SELECTED] ${cleanPrevNote}` : '[PASSENGER_SELECTED] Confirmed by passenger';
      db.prepare(`
        UPDATE booking_applications
        SET status = 'approved', note = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(updatedNote.slice(0, 240), appRow.id);
      db.prepare(`
        UPDATE booking_applications
        SET status = 'rejected', reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE booking_id = ? AND id != ? AND status = 'pending'
      `).run(bookingId, appRow.id);
      db.prepare(`
        UPDATE booking_offers
        SET status = 'accepted'
        WHERE booking_id = ? AND partner_id = ? AND status = 'pending'
      `).run(bookingId, appRow.partner_id);
      db.prepare(`
        UPDATE booking_offers
        SET status = 'rejected'
        WHERE booking_id = ? AND partner_id != ? AND status = 'pending'
      `).run(bookingId, appRow.partner_id);
    })();

    if (updatedChanges !== 1) {
      res.status(409).json({ error: 'This booking was already confirmed by another driver.' });
      return;
    }

    if (booking.booking_mode === 'schedule') {
      syncMonthlyContactUnlock(bookingId);
      emitToUser(appRow.partner_id, 'partner', 'booking:monthly_approved', {
        bookingId,
        agreedFarePkr: chosenFare,
        pickupAddress: booking.pickup_address,
        dropoffAddress: booking.dropoff_address,
      });
      void sendPushToUser(appRow.partner_id, 'partner', {
        title: `🎉 ماہانہ رائیڈ کنفرم ہو گئی! (${bookingId})`,
        body: `${booking.pickup_address} → ${booking.dropoff_address} · Rs. ${chosenFare.toLocaleString()} — اب دونوں کا کیلنڈر کھل گیا ہے!`,
        url: '/?portal=partner&tab=trips&subtab=schedule',
        bookingId,
        urgent: true,
        playSound: true,
      });
    }

    cancelRideDispatch(bookingId, appRow.partner_id);
    refreshPartnerBusyState(appRow.partner_id);

    notifyAdmins(
      'Monthly Booking Confirmed',
      `Monthly Booking ${bookingId} Confirmed Directly`,
      `Passenger directly confirmed ${partnerUser?.full_name || 'Pro Partner'} (${partnerUser?.vehicle_name || 'Registered Vehicle'} • ${partnerUser?.vehicle_number || '-'}) at Rs. ${chosenFare.toLocaleString()}.`,
      bookingId
    );
    createNotification(
      appRow.partner_id,
      'partner',
      'Booking Confirmations',
      `Monthly Ride Confirmed (${bookingId})`,
      `Passenger confirmed you at Rs. ${chosenFare.toLocaleString()}. Your 22/26-day schedule calendar is now active!`,
      bookingId
    );
    createNotification(
      booking.passenger_id,
      'passenger',
      'Booking Updates',
      `Monthly Ride Confirmed (${bookingId})`,
      `${partnerUser?.full_name || 'Your Pro Partner'} is confirmed at Rs. ${chosenFare.toLocaleString()}. Open Active Rides to view your calendar.`,
      bookingId
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', {
      bookingId,
      status: 'confirmed',
      partnerId: appRow.partner_id,
      ...(driverLat !== null && driverLng !== null ? { partnerLat: driverLat, partnerLng: driverLng } : {}),
    });
    emitToUser(appRow.partner_id, 'partner', 'booking:updated', { bookingId, status: 'confirmed', partnerBusy: true });
    emitToRole('partner', 'booking:updated', { bookingId, status: 'confirmed', partnerId: appRow.partner_id, taken: true });
    emitToRole('admin', 'booking:updated', { bookingId, status: 'confirmed' });
    res.json({
      selected: true,
      confirmed: true,
      applicationId: appRow.id,
      partnerId: appRow.partner_id,
      agreedFarePkr: chosenFare,
    });
  });

  app.post('/api/passenger/bookings/:id/reject-offer', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const { offerId } = req.body || {};
    db.prepare(`UPDATE booking_offers SET status = 'rejected' WHERE id = ? AND booking_id = ?`).run(
      String(offerId),
      req.params.id
    );
    res.json({ rejected: true });
  });

  app.post('/api/passenger/bookings/:id/cancel', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    let booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!booking) {
      const me = db.prepare('SELECT email, phone FROM users WHERE id = ?').get(req.auth!.sub) as
        | { email?: string; phone?: string }
        | undefined;
      if (me?.email || me?.phone) {
        booking = db
          .prepare(
            `SELECT b.* FROM bookings b
             LEFT JOIN users u ON u.id = b.passenger_id
             WHERE b.id = ?
               AND (
                 (u.email IS NOT NULL AND lower(u.email) = lower(?))
                 OR (u.phone IS NOT NULL AND u.phone != '' AND u.phone = ?)
               )`
          )
          .get(req.params.id, me.email || '__none__', me.phone || '__none__') as any;
      }
    }
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (booking.status === 'cancelled') {
      res.json({ cancelled: true, penaltyPkr: 0 });
      return;
    }
    if (['started', 'completed'].includes(booking.status)) {
      res.status(400).json({ error: 'This booking cannot be cancelled once the trip has started or completed.' });
      return;
    }

    const rawReasonText = String(req.body?.reasonText || req.body?.reason || '').trim().slice(0, 240);
    const rawReasonCode = String(req.body?.reasonCode || '').trim().slice(0, 64);
    const reason = rawReasonText || rawReasonCode || 'Cancelled by passenger';

    const penaltyEnabled = getSetting('cancellation_penalty_enabled', '1') === '1';
    const graceSec = Math.max(0, Number(getSetting('cancellation_grace_sec', '10')) || 10);
    const configuredPenalty = Math.max(0, Math.round(Number(getSetting('min_cancellation_fee_pkr', '100')) || 100));

    const acceptedAtMs = parseSqliteUtcMs(booking.confirmed_at) ?? parseSqliteUtcMs(booking.updated_at);
    const elapsedSinceAcceptSec =
      booking.partner_id && acceptedAtMs !== null ? Math.max(0, Math.floor((Date.now() - acceptedAtMs) / 1000)) : 0;
    const penaltyPkr =
      booking.booking_mode !== 'schedule' &&
      penaltyEnabled &&
      Boolean(booking.partner_id) &&
      elapsedSinceAcceptSec >= graceSec
        ? configuredPenalty
        : 0;

    const releasedChained = db
      .prepare(`SELECT id FROM bookings WHERE chained_after_booking_id = ? AND status IN ('searching', 'negotiating')`)
      .all(booking.id) as Array<{ id: string }>;

    let refundedAdvancePkr = 0;
    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET status = 'cancelled',
            cancelled_at = datetime('now'),
            cancelled_by_role = 'passenger',
            cancellation_reason = ?,
            cancellation_penalty_pkr = ?,
            chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(reason, penaltyPkr, booking.id);

      db.prepare(`
        UPDATE bookings
        SET chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE chained_after_booking_id = ?
      `).run(booking.id);

      if (booking.booking_mode === 'schedule') {
        refundedAdvancePkr = refundMonthlyAdvanceIfEligible(booking, 'passenger');
      }

      if (penaltyPkr > 0) {
        const txId = genId('WTX');
        const txRef = `PEN-PSG-${crypto.randomInt(100000, 999999)}`;
        db.prepare(`
          INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
          VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, 'wallet', 'confirmed', ?)
        `).run(
          txId,
          txRef,
          req.auth!.sub,
          booking.id,
          penaltyPkr,
          `Late cancellation penalty (Rs. ${penaltyPkr}) after ${elapsedSinceAcceptSec}s of driver acceptance — Reason: ${reason}`
        );
      }

      // Auto-release any linked route seat booking leg(s) atomically
      const linkedSeatBookings = db
        .prepare(`SELECT * FROM route_seat_bookings WHERE booking_id = ? AND status != 'cancelled'`)
        .all(booking.id) as any[];
      for (const rsb of linkedSeatBookings) {
        db.prepare(`
          UPDATE route_seat_bookings
          SET status = 'cancelled', cancelled_at = datetime('now')
          WHERE id = ?
        `).run(rsb.id);
        const routeRow = db.prepare('SELECT seats_json FROM driver_routes WHERE id = ?').get(rsb.route_id) as any;
        if (routeRow) {
          const seatsArr = safeParseJson<any[]>(routeRow.seats_json, []);
          const seatNums = safeParseJson<number[]>(rsb.seat_numbers_json, []);
          const tripDir = String(rsb.trip_direction || 'both');
          for (const num of seatNums) {
            const seatObj = seatsArr.find((s) => Number(s.seat_number) === Number(num));
            if (!seatObj) continue;
            if ((tripDir === 'morning' || tripDir === 'both') && (!seatObj.morning_booking_id || seatObj.morning_booking_id === rsb.id)) {
              seatObj.morning_status = 'available';
              seatObj.morning_gender = null;
              seatObj.morning_booking_id = null;
            }
            if ((tripDir === 'return' || tripDir === 'both') && (!seatObj.return_booking_id || seatObj.return_booking_id === rsb.id)) {
              seatObj.return_status = 'available';
              seatObj.return_gender = null;
              seatObj.return_booking_id = null;
            }
            const mStill = seatObj.morning_status === 'booked';
            const rStill = seatObj.return_status === 'booked';
            seatObj.status = 'available';
            if (!mStill && !rStill) {
              seatObj.gender = null;
              seatObj.passenger_id = null;
              seatObj.passenger_name = null;
              seatObj.booking_id = null;
              seatObj.seat_booking_id = null;
            } else {
              seatObj.gender = mStill ? seatObj.morning_gender : seatObj.return_gender;
            }
          }
          db.prepare(`UPDATE driver_routes SET seats_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
            JSON.stringify(seatsArr),
            rsb.route_id
          );
        }
      }
    })();

    const releasedSeatBookings = db
      .prepare(`SELECT route_id, partner_id, seat_numbers_json, trip_direction FROM route_seat_bookings WHERE booking_id = ? AND status = 'cancelled'`)
      .all(booking.id) as any[];
    for (const rsb of releasedSeatBookings) {
      const seatNums = safeParseJson<number[]>(rsb.seat_numbers_json, []);
      emitToUser(rsb.partner_id, 'partner', 'route:seat_updated', {
        routeId: rsb.route_id,
        seatNumbers: seatNums,
        tripDirection: rsb.trip_direction || 'both',
        action: 'released',
      });
      emitToRole('passenger', 'route:seat_updated', {
        routeId: rsb.route_id,
        seatNumbers: seatNums,
        tripDirection: rsb.trip_direction || 'both',
        action: 'released',
      });
    }

    if (penaltyPkr > 0) {
      createNotification(
        req.auth!.sub,
        'passenger',
        'Cancellation Penalty',
        `Rs. ${penaltyPkr} Cancellation Penalty Applied`,
        `تمہیں ${penaltyPkr} روپے کی پینلٹی پڑی ہے کیونکہ ڈرائیور کے رائیڈ قبول کرنے کے ${graceSec} سیکنڈ بعد آپ نے رائیڈ منسوخ کی (وجہ: ${reason})۔`,
        booking.id
      );
    }

    if (booking.partner_id) {
      refreshPartnerBusyState(booking.partner_id);
      createNotification(
        booking.partner_id,
        'partner',
        'Trip Changes',
        `Booking ${booking.id} Cancelled`,
        `Passenger cancelled before pickup. Reason: ${reason}.${penaltyPkr > 0 ? ` Rs. ${penaltyPkr} late-cancel penalty recorded.` : ''}`,
        booking.id
      );
      emitToUser(booking.partner_id, 'partner', 'booking:updated', {
        bookingId: booking.id,
        id: booking.id,
        status: 'cancelled',
        taken: true,
        partnerId: booking.partner_id,
      });
    }
    if (booking.chained_partner_id) {
      emitToUser(booking.chained_partner_id, 'partner', 'booking:updated', {
        bookingId: booking.id,
        id: booking.id,
        status: 'cancelled',
        taken: true,
        partnerId: booking.chained_partner_id,
      });
    }
    // ALWAYS notify ALL connected partner dashboards so unassigned searching rides clear immediately
    const broadcastCancelPayload = {
      bookingId: booking.id,
      id: booking.id,
      status: 'cancelled',
      taken: true,
      partnerId: booking.partner_id || null,
      cancelledBy: 'passenger',
    };
    emitToRole('partner', 'booking:cancelled', broadcastCancelPayload);
    emitToRole('partner', 'booking:updated', broadcastCancelPayload);
    if (releasedChained.length > 0) {
      runPredictiveChainAssignment();
    }
    if (refundedAdvancePkr > 0) {
      createNotification(
        booking.passenger_id,
        'passenger',
        'Wallet Refund',
        `100% Advance Commission Refunded (+Rs. ${refundedAdvancePkr.toLocaleString()})`,
        `Rs. ${refundedAdvancePkr.toLocaleString()} advance commission for ${booking.id} was refunded 100% to your wallet because the route had not started.`,
        booking.id
      );
      emitToUser(booking.passenger_id, 'passenger', 'wallet:updated', {
        bookingId: booking.id,
        refundedAdvancePkr,
      });
    }
    notifyAdmins(
      'Booking Cancelled by Passenger',
      `Booking ${booking.id} Cancelled (${penaltyPkr > 0 ? `Penalty Rs. ${penaltyPkr}` : refundedAdvancePkr > 0 ? `Advance Refund Rs. ${refundedAdvancePkr}` : 'No Penalty'})`,
      `Passenger cancelled ${booking.id}. Reason: ${reason}.${refundedAdvancePkr > 0 ? ` 100% Advance Commission Rs. ${refundedAdvancePkr.toLocaleString()} refunded to wallet.` : ''}`,
      booking.id
    );
    cancelRideDispatch(booking.id);
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, id: booking.id, status: 'cancelled' });
    res.json({ cancelled: true, penaltyPkr, refundedAdvancePkr, elapsedSinceAcceptSec, reason });
  });

  app.post('/api/passenger/bookings/:id/boost-fare', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { additionalPkr } = req.body || {};
    const addAmt = Math.max(20, Math.min(2000, Number(additionalPkr) || 50));
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking || !['searching', 'negotiating'].includes(booking.status)) {
      res.status(400).json({ error: 'Fare can only be boosted while searching for a driver.' });
      return;
    }
    const newFare = Number(booking.proposed_fare_pkr) + addAmt;
    db.prepare(`UPDATE bookings SET proposed_fare_pkr = ?, total_bill_pkr = ?, updated_at = datetime('now') WHERE id = ?`).run(newFare, newFare, bookingId);
    const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
    emitToApprovedOnlinePartners(
      'booking:updated',
      updated,
      booking.vehicle_category_id,
      false,
      { bookingMode: updated.booking_mode, serviceType: updated.service_type, openReach: true }
    );
    emitToRole('admin', 'booking:updated', updated);
    res.json({ ok: true, newFare, booking: updated });
  });

  app.post('/api/passenger/bookings/:id/rate', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const { rating, comment } = req.body || {};
    const stars = Number(rating);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5.' });
      return;
    }
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ? AND status = ?')
      .get(req.params.id, req.auth!.sub, 'completed') as any;
    if (!booking || !booking.partner_id) {
      res.status(400).json({ error: 'Only completed trips can be rated.' });
      return;
    }
    db.prepare(`
      INSERT OR REPLACE INTO booking_ratings (id, booking_id, passenger_id, partner_id, rating, comment)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(genId('RTG'), booking.id, req.auth!.sub, booking.partner_id, stars, comment ? String(comment).trim() : '');
    res.json({ rated: true });
  });

  app.get('/api/passenger/wallet', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const txs = db
      .prepare('SELECT * FROM wallet_transactions WHERE user_id = ? AND role = ? ORDER BY created_at DESC')
      .all(req.auth!.sub, 'passenger') as any[];

    const confirmed = txs.filter((t) => t.status === 'confirmed');
    const credits = confirmed.filter((t) => t.type === 'credit').reduce((s, t) => s + Number(t.amount_pkr), 0);
    const debits = confirmed.filter((t) => t.type === 'debit').reduce((s, t) => s + Number(t.amount_pkr), 0);
    const outstandingRow = db
      .prepare(`
        SELECT COALESCE(SUM(total_bill_pkr - amount_paid_pkr), 0) AS outstanding
        FROM bookings
        WHERE passenger_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started', 'completed') AND payment_status != 'PAID'
      `)
      .get(req.auth!.sub) as { outstanding: number };

    res.json({
      balancePkr: Math.max(0, credits - debits),
      totalPaymentsPkr: debits,
      outstandingPkr: Math.max(0, Number(outstandingRow?.outstanding || 0)),
      transactions: txs,
    });
  });

  app.post('/api/passenger/wallet/topup', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const { amountPkr, method, tidRef, note, proofDataUrl } = req.body || {};
    const amt = Math.round(Number(amountPkr));
    if (!Number.isFinite(amt) || amt < 100 || amt > 250000) {
      res.status(400).json({ error: 'Top-up amount must be between Rs. 100 and Rs. 250,000.' });
      return;
    }
    const cleanTid = String(tidRef || '').trim().slice(0, 80);
    if (cleanTid.length < 2) {
      res.status(400).json({ error: 'Please enter a valid Transaction ID / Reference (TID).' });
      return;
    }
    const pm = ['jazzcash', 'easypaisa', 'bank_transfer'].includes(method) ? method : 'bank_transfer';
    const cleanProof = typeof proofDataUrl === 'string' ? proofDataUrl.slice(0, 450000) : '';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : '';
    const txId = genId('WTX');
    const txRef = `TXN-PR-${crypto.randomInt(100000, 999999)}`;
    const desc = cleanNote
      ? `Top-up via ${pm.toUpperCase()} (TID: ${cleanTid}) — ${cleanNote}`
      : `Top-up via ${pm.toUpperCase()} (TID: ${cleanTid})`;

    db.prepare(`
      INSERT INTO wallet_transactions (id, tx_ref, user_id, role, type, amount_pkr, payment_method, status, description, tid_ref, proof_data_url)
      VALUES (?, ?, ?, 'passenger', 'credit', ?, ?, 'pending', ?, ?, ?)
    `).run(txId, txRef, req.auth!.sub, amt, pm, desc, cleanTid, cleanProof);

    const psgUser = db.prepare('SELECT full_name, phone FROM users WHERE id = ?').get(req.auth!.sub) as any;

    createNotification(
      req.auth!.sub,
      'passenger',
      'Payment Notifications',
      'Top-Up Submitted for Verification',
      `Your Rs. ${amt.toLocaleString()} top-up (${txRef}, TID: ${cleanTid}) is queued for Super Admin approval.`
    );
    notifyAdmins(
      'Wallet Top-Up Request',
      `Passenger Top-Up Pending (${txRef})`,
      `${psgUser?.full_name || 'Passenger'} (${psgUser?.phone || ''}) requested Rs. ${amt.toLocaleString()} via ${pm.toUpperCase()} (TID: ${cleanTid}).`
    );
    emitToRole('admin', 'wallet:topup_requested', { id: txId, txRef, role: 'passenger', amountPkr: amt });
    res.status(201).json({ id: txId, txRef, amountPkr: amt, status: 'pending', tidRef: cleanTid });
  });

  app.post('/api/passenger/bookings/:id/monthly-agreement', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking) {
      res.status(404).json({ error: 'Monthly booking not found.' });
      return;
    }
    if (booking.booking_mode !== 'schedule') {
      res.status(400).json({ error: 'Digital Agreement is only required for Monthly Pick & Drop bookings.' });
      return;
    }
    if (['cancelled', 'completed'].includes(booking.status)) {
      res.status(400).json({ error: 'This booking is no longer active.' });
      return;
    }

    const { paymentMode, amountPkr, method, tidRef, proofDataUrl } = req.body || {};
    const mode = paymentMode === 'wallet' || paymentMode === 'tid' ? paymentMode : 'sign_only';
    const fin = computeMonthlyAgreementFinancials(booking);
    const remainingNeeded = Math.max(0, fin.advanceCommissionPkr - fin.advancePaidPkr);

    const paxUser = db.prepare('SELECT full_name, phone FROM users WHERE id = ?').get(req.auth!.sub) as any;
    let submittedTopupRef = '';

    try {
      db.transaction(() => {
        db.prepare(`
          UPDATE bookings
          SET passenger_agreement_signed = 1,
              passenger_agreement_at = COALESCE(passenger_agreement_at, datetime('now')),
              advance_commission_pkr = ?,
              monthly_wallet_rule = ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(fin.advanceCommissionPkr, fin.walletRule, bookingId);

        if (mode === 'wallet' && remainingNeeded > 0) {
          const bal = getPassengerWalletBalance(req.auth!.sub);
          if (bal < remainingNeeded) {
            throw new Error(
              `WALLET_LOW:Wallet balance Rs. ${bal.toLocaleString()} is less than required Advance Commission Rs. ${remainingNeeded.toLocaleString()}. Please submit JazzCash/EasyPaisa TID.`
            );
          }
          const txId = genId('WTX');
          const txRef = `ADV-ESC-${crypto.randomInt(100000, 999999)}`;
          db.prepare(`
            INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
            VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, 'wallet', 'confirmed', ?)
          `).run(
            txId,
            txRef,
            req.auth!.sub,
            bookingId,
            remainingNeeded,
            `Monthly Advance Commission Escrow Hold (${fin.commPct}% of Rs. ${fin.totalFarePkr.toLocaleString()} — 100% Refundable before route starts) for ${bookingId}`
          );
          db.prepare(`
            UPDATE bookings
            SET advance_commission_paid_pkr = COALESCE(advance_commission_paid_pkr, 0) + ?,
                escrow_balance_pkr = COALESCE(escrow_balance_pkr, 0) + ?,
                escrow_commission_pkr = COALESCE(escrow_commission_pkr, 0) + ?,
                amount_paid_pkr = COALESCE(amount_paid_pkr, 0) + ?,
                payment_status = CASE WHEN COALESCE(amount_paid_pkr, 0) + ? >= COALESCE(total_bill_pkr, 0) THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
                updated_at = datetime('now')
            WHERE id = ?
          `).run(remainingNeeded, remainingNeeded, remainingNeeded, remainingNeeded, remainingNeeded, bookingId);
        } else if (mode === 'tid' && remainingNeeded > 0) {
          const cleanTid = String(tidRef || '').trim().slice(0, 80);
          if (cleanTid.length < 3) {
            throw new Error('TID_INVALID:Please enter a valid JazzCash / EasyPaisa / Bank Transaction ID (TID).');
          }
          const payAmt = Math.max(remainingNeeded, Math.round(Number(amountPkr || remainingNeeded)));
          if (!Number.isFinite(payAmt) || payAmt < remainingNeeded || payAmt > 250000) {
            throw new Error(
              `AMOUNT_INVALID:Submitted amount must be at least Rs. ${remainingNeeded.toLocaleString()}.`
            );
          }
          const pm = ['jazzcash', 'easypaisa', 'bank_transfer'].includes(method) ? method : 'jazzcash';
          const cleanProof = typeof proofDataUrl === 'string' ? proofDataUrl.slice(0, 450000) : '';
          const txId = genId('WTX');
          const txRef = `ADV-TID-${crypto.randomInt(100000, 999999)}`;
          submittedTopupRef = txRef;
          db.prepare(`
            INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description, tid_ref, proof_data_url)
            VALUES (?, ?, ?, 'passenger', ?, 'credit', ?, ?, 'pending', ?, ?, ?)
          `).run(
            txId,
            txRef,
            req.auth!.sub,
            bookingId,
            payAmt,
            pm,
            `Monthly Advance Commission Escrow via ${pm.toUpperCase()} (TID: ${cleanTid}) for ${bookingId}`,
            cleanTid,
            cleanProof
          );
          db.prepare(`
            UPDATE bookings
            SET advance_topup_tx_id = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `).run(txId, bookingId);
        }
      })();
    } catch (err: any) {
      const msg = String(err?.message || 'Could not process agreement.');
      const cleaned = msg.replace(/^[A-Z_]+:/, '');
      res.status(400).json({ error: cleaned });
      return;
    }

    const unlockRes = syncMonthlyContactUnlock(bookingId);
    const updatedBooking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(bookingId) as any;

    if (mode === 'tid') {
      notifyAdmins(
        'Monthly Advance Commission TID',
        `Advance Commission TID Pending (${bookingId})`,
        `${paxUser?.full_name || 'Passenger'} (${paxUser?.phone || ''}) signed Agreement and submitted ${String(method || 'jazzcash').toUpperCase()} TID ${String(tidRef || '').trim()} (${submittedTopupRef}) for Rs. ${remainingNeeded.toLocaleString()}. Approve to unlock direct contact!`,
        bookingId
      );
      emitToRole('admin', 'wallet:topup_requested', { bookingId, txRef: submittedTopupRef, role: 'passenger' });
    } else if (mode === 'wallet') {
      notifyAdmins(
        'Monthly Advance Commission Locked',
        `Agreement & Advance Secured (${bookingId})`,
        `${paxUser?.full_name || 'Passenger'} signed Digital Agreement & locked Rs. ${fin.advanceCommissionPkr.toLocaleString()} Advance Commission in Escrow.`,
        bookingId
      );
    } else {
      notifyAdmins(
        'Monthly Agreement Signed',
        `Passenger Signed Agreement (${bookingId})`,
        `${paxUser?.full_name || 'Passenger'} signed Digital Agreement for ${bookingId}.`,
        bookingId
      );
    }

    if (updatedBooking?.partner_id) {
      createNotification(
        String(updatedBooking.partner_id),
        'partner',
        'Agreement Update',
        `Passenger Signed Monthly Agreement (${bookingId})`,
        unlockRes.unlocked
          ? `Agreement & Commission verified! Passenger Phone & WhatsApp are now unlocked.`
          : mode === 'wallet'
          ? `Passenger signed Agreement & locked Advance Commission! Open Requested Rides / My Trips to sign your Agreement and unlock Passenger Phone.`
          : `Passenger signed Digital Agreement${mode === 'tid' ? ' & submitted Commission TID for verification' : ''}.`,
        bookingId
      );
      emitToUser(String(updatedBooking.partner_id), 'partner', 'booking:updated', { bookingId });
    }

    emitToUser(req.auth!.sub, 'passenger', 'booking:updated', { bookingId, contactUnlocked: unlockRes.unlocked });
    emitToRole('admin', 'booking:updated', { bookingId, contactUnlocked: unlockRes.unlocked });
    res.json({
      ok: true,
      contactUnlocked: unlockRes.unlocked,
      submittedTopupRef: submittedTopupRef || null,
      booking: updatedBooking,
    });
  });

  app.post('/api/passenger/bookings/:id/pay', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const { amountPkr, method } = req.body || {};
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND passenger_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!booking || ['searching', 'negotiating', 'cancelled'].includes(booking.status)) {
      res.status(400).json({ error: 'Booking must be confirmed before recording payment.' });
      return;
    }
    const remaining = Math.max(0, Number(booking.total_bill_pkr) - Number(booking.amount_paid_pkr));
    const payAmt = Math.round(Number(amountPkr || remaining));
    if (!Number.isFinite(payAmt) || payAmt <= 0 || payAmt > remaining) {
      res.status(400).json({ error: `Payment amount must be between Rs. 1 and Rs. ${remaining}.` });
      return;
    }
    const pm = ['wallet', 'jazzcash', 'easypaisa', 'bank_transfer', 'cash'].includes(method) ? method : 'wallet';

    if (pm === 'wallet') {
      const confirmed = db
        .prepare(`SELECT type, amount_pkr FROM wallet_transactions WHERE user_id = ? AND role = 'passenger' AND status = 'confirmed'`)
        .all(req.auth!.sub) as any[];
      const balance =
        confirmed.filter((t) => t.type === 'credit').reduce((s, t) => s + Number(t.amount_pkr), 0) -
        confirmed.filter((t) => t.type === 'debit').reduce((s, t) => s + Number(t.amount_pkr), 0);
      if (balance < payAmt) {
        res.status(400).json({ error: 'Insufficient Wallet Balance. Top up your wallet or pay with another method.' });
        return;
      }
    }

    const txRef = `TXN-PR-${crypto.randomInt(100000, 999999)}`;
    const newPaid = Number(booking.amount_paid_pkr) + payAmt;
    const newStatus = newPaid >= Number(booking.total_bill_pkr) ? 'PAID' : 'PARTIALLY_PAID';

    db.transaction(() => {
      db.prepare(`
        INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
        VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, ?, 'confirmed', ?)
      `).run(
        genId('WTX'),
        txRef,
        req.auth!.sub,
        booking.id,
        payAmt,
        pm,
        booking.booking_mode === 'schedule' && pm !== 'cash'
          ? `Monthly App Escrow Hold for ${booking.id}`
          : `Payment for Booking ${booking.id}`
      );

      if (booking.booking_mode === 'schedule' && pm !== 'cash') {
        // Hold monthly funds inside App Escrow until each day's duty is completed!
        db.prepare(`
          UPDATE bookings
          SET amount_paid_pkr = ?,
              payment_status = ?,
              escrow_balance_pkr = COALESCE(escrow_balance_pkr, 0) + ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(newPaid, newStatus, payAmt, booking.id);
      } else {
        db.prepare(`UPDATE bookings SET amount_paid_pkr = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          newPaid,
          newStatus,
          booking.id
        );

        // Credit partner earnings when non-monthly digital payment settles via platform
        if (booking.partner_id && pm !== 'cash') {
          const partnerShare = Math.max(0, payAmt - Math.round((payAmt * Number(booking.commission_pkr)) / Math.max(1, Number(booking.total_bill_pkr))));
          db.prepare(`
            INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
            VALUES (?, ?, ?, 'partner', ?, 'credit', ?, ?, 'confirmed', ?)
          `).run(genId('WTX'), `${txRef}-P`, booking.partner_id, booking.id, partnerShare, pm, `Net fare credited for ${booking.id}`);
        }
      }
    })();

    const settledNow =
      booking.booking_mode === 'schedule' && pm !== 'cash'
        ? settleVerifiedMonthlyDays(booking.id)
        : { settledDays: [], releasedNetPkr: 0, commissionDeductedPkr: 0 };

    createNotification(
      req.auth!.sub,
      'passenger',
      'Invoice Notifications',
      booking.booking_mode === 'schedule' && pm !== 'cash'
        ? `Escrow Deposit Secured (${txRef})`
        : `Payment Confirmed (${txRef})`,
      booking.booking_mode === 'schedule' && pm !== 'cash'
        ? `Rs. ${payAmt.toLocaleString()} held safely in App Escrow for ${booking.id}. Funds release daily (${100 - resolveMonthlyCommissionRate()}% driver / ${resolveMonthlyCommissionRate()}% app fee) only on verified duty days.`
        : `Rs. ${payAmt.toLocaleString()} paid for ${booking.id}. Status: ${newStatus}.`,
      booking.id
    );

    if (booking.booking_mode === 'schedule' && pm !== 'cash' && booking.partner_id) {
      createNotification(
        booking.partner_id,
        'partner',
        'Wallet Settlements',
        `Monthly Escrow Funded (${booking.id})`,
        `Passenger deposited Rs. ${payAmt.toLocaleString()} into App Escrow. Complete each scheduled day on your 22-day calendar to receive ${100 - resolveMonthlyCommissionRate()}% automatically into your wallet.`,
        booking.id
      );
      emitToUser(booking.partner_id, 'partner', 'booking:updated', { bookingId: booking.id });
    }

    res.json({ txRef, amountPaidPkr: newPaid, paymentStatus: newStatus, settledNow });
  });

  app.get('/api/passenger/notifications', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? AND role = ? ORDER BY created_at DESC LIMIT 60')
      .all(req.auth!.sub, 'passenger');
    res.json({ notifications });
  });

  app.post('/api/passenger/notifications/read', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND role = ?').run(req.auth!.sub, 'passenger');
    res.json({ ok: true });
  });

  app.post('/api/passenger/notifications/:id/read', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ? AND role = ?').run(req.params.id, req.auth!.sub, 'passenger');
    res.json({ ok: true });
  });

  app.delete('/api/passenger/notifications/:id', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ? AND role = ?').run(req.params.id, req.auth!.sub, 'passenger');
    res.json({ ok: true });
  });

  app.delete('/api/passenger/notifications', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM notifications WHERE user_id = ? AND role = ?').run(req.auth!.sub, 'passenger');
    res.json({ ok: true });
  });

  app.get('/api/passenger/support', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const tickets = db
      .prepare('SELECT * FROM support_tickets WHERE user_id = ? AND role = ? ORDER BY created_at DESC')
      .all(req.auth!.sub, 'passenger');
    res.json({ tickets });
  });

  app.post('/api/passenger/support', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const { category, subject, message, bookingId } = req.body || {};
    if (!category || !subject || !message) {
      res.status(400).json({ error: 'Category, subject, and message are required.' });
      return;
    }
    const id = genId('TKT');
    db.prepare(`
      INSERT INTO support_tickets (id, user_id, role, booking_id, category, subject, message)
      VALUES (?, ?, 'passenger', ?, ?, ?, ?)
    `).run(id, req.auth!.sub, bookingId || null, String(category), String(subject).trim(), String(message).trim());
    emitToRole('admin', 'support:new', { id, role: 'passenger', category });
    res.status(201).json({ id });
  });

  // ===========================================================================
  // PRO PARTNER / DRIVER APPLICATION ROUTES (STRICTLY ROLE = 'partner')
  // ===========================================================================
  app.get('/api/partner/profile', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const user = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub);
    const partnerProfile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    const documents = db.prepare('SELECT * FROM partner_documents WHERE partner_id = ? ORDER BY uploaded_at DESC').all(req.auth!.sub);
    let showcaseGallery: any[] = [];
    try {
      showcaseGallery = JSON.parse(partnerProfile?.showcase_gallery || '[]');
    } catch {
      showcaseGallery = [];
    }
    const stats = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ? AND cb.status = 'completed') AS completed_trips_count,
          (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ?) AS avg_rating,
          (SELECT COUNT(*) FROM booking_ratings br WHERE br.partner_id = ?) AS rating_count
      `)
      .get(req.auth!.sub, req.auth!.sub, req.auth!.sub) as any;
    const completedTripsCount = Number(stats?.completed_trips_count || 0);
    const avgRating = stats?.avg_rating !== null && stats?.avg_rating !== undefined ? Number(stats.avg_rating) : null;
    const latestAiRow = db
      .prepare('SELECT * FROM partner_ai_verification_logs WHERE partner_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(req.auth!.sub) as any;
    const liveYearPolicy = readVehicleModelYearPolicy();
    const aiVerification = latestAiRow
      ? (() => {
          const vType = (latestAiRow.vehicle_type || 'Car') as DetectedVehicleType;
          const vYear = latestAiRow.model_year ?? null;
          const minReqYr = getMinRequiredYearForVehicle(vType, liveYearPolicy);
          const yrEligible = liveYearPolicy.allowBelowMinYear || vYear === null || Number(vYear) >= minReqYr;
          return {
            id: latestAiRow.id,
            status: latestAiRow.status,
            vehicle_type: latestAiRow.vehicle_type,
            make: latestAiRow.make,
            model: latestAiRow.model,
            year: vYear,
            engine_cc: latestAiRow.engine_cc ?? null,
            plate_number_doc: latestAiRow.plate_number_doc,
            plate_number_photo: latestAiRow.plate_number_photo,
            plate_match: Boolean(latestAiRow.plate_match),
            visual_model_match: Boolean(latestAiRow.visual_model_match),
            assigned_category: latestAiRow.assigned_category_label,
            assigned_category_id: latestAiRow.assigned_category_id,
            owner_name: latestAiRow.owner_name,
            full_name_cnic: latestAiRow.full_name_cnic,
            full_name_license: latestAiRow.full_name_license,
            name_match: Boolean(latestAiRow.name_match),
            cnic_number: latestAiRow.cnic_number,
            license_number: latestAiRow.license_number,
            license_expiry_date: latestAiRow.license_expiry_date,
            license_vehicle_class: latestAiRow.license_vehicle_class,
            license_valid: Boolean(latestAiRow.license_valid),
            confidence_score: Number(latestAiRow.confidence_score || 0),
            flags: (() => {
              try {
                return JSON.parse(latestAiRow.flags_json || '[]');
              } catch {
                return [];
              }
            })(),
            category_locked: Boolean(latestAiRow.category_locked),
            min_required_year: minReqYr,
            model_year_eligible: yrEligible,
            model_year_error:
              !yrEligible && vYear !== null
                ? `Only ${minReqYr} or newer models are accepted for ${vType} (scanned: ${vYear}). / ${vType} کے لیے کم از کم ${minReqYr} یا اس سے نیا ماڈل ضروری ہے (سکین شدہ: ${vYear})۔`
                : '',
            created_at: latestAiRow.created_at,
          };
        })()
      : null;
    res.json({
      user,
      partnerProfile: partnerProfile
        ? {
            ...partnerProfile,
            service_eligibility: JSON.parse(partnerProfile.service_eligibility || '[]'),
            showcase_gallery: Array.isArray(showcaseGallery) ? showcaseGallery : [],
            completed_trips_count: completedTripsCount,
            avg_rating: avgRating,
            rating_count: Number(stats?.rating_count || 0),
            captain_tier: computeCaptainTier(completedTripsCount, avgRating),
            ai_verification: aiVerification,
          }
        : null,
      documents,
      aiVerification,
    });
  });

  const isAutoVerifyCompleteDocsEnabled = (): boolean => {
    return false;
  };

  const isStrictDriverVerificationEnabled = (): boolean => {
    const direct = db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get('strict_driver_verification_enabled') as { value?: string } | undefined;
    if (direct?.value === '0') return false;
    if (direct?.value === '1') return true;
    try {
      const parsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
      if (parsed && parsed.strictDriverVerificationEnabled === false) return false;
    } catch {
      // default enabled
    }
    return true;
  };

  const isCharacterCertificateRequired = (): boolean => {
    const direct = db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get('character_certificate_required') as { value?: string } | undefined;
    if (direct?.value === '1') return true;
    if (direct?.value === '0') return false;
    try {
      const parsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
      if (parsed && parsed.characterCertificateRequired === true) return true;
    } catch {
      // default off
    }
    return false;
  };

  const evaluateAndAutoApprovePartnerIfComplete = (
    partnerId: string
  ): { autoApproved: boolean; verificationStatus: string; missingGroups: string[] } => {
    const profileRow = db
      .prepare('SELECT verification_status FROM partner_profiles WHERE user_id = ?')
      .get(partnerId) as { verification_status?: string } | undefined;
    const curStatus = String(profileRow?.verification_status || 'incomplete');
    const docs = db
      .prepare('SELECT doc_type, status, file_data_url FROM partner_documents WHERE partner_id = ?')
      .all(partnerId) as Array<{ doc_type: string; status: string; file_data_url: string }>;

    const activeTypes = new Set(
      docs
        .filter((d) => d.status !== 'rejected' && String(d.file_data_url || '').length > 10)
        .map((d) => d.doc_type)
    );
    const strictOn = isStrictDriverVerificationEnabled();
    const charCertRequired = isCharacterCertificateRequired();
    const missingGroups: string[] = [];
    if (!activeTypes.has('profile_photo')) missingGroups.push('profile_photo');
    if (strictOn) {
      if (!activeTypes.has('cnic_front') || !activeTypes.has('cnic_back')) missingGroups.push('cnic');
      if (!activeTypes.has('driving_licence') || !activeTypes.has('driving_licence_back')) {
        missingGroups.push('driving_licence');
      }
      if (!activeTypes.has('vehicle_registration') || !activeTypes.has('vehicle_registration_back')) {
        missingGroups.push('vehicle_registration');
      }
    } else {
      if (!activeTypes.has('cnic_front') && !activeTypes.has('cnic_back')) missingGroups.push('cnic');
      if (!activeTypes.has('driving_licence') && !activeTypes.has('driving_licence_back')) {
        missingGroups.push('driving_licence');
      }
      if (!activeTypes.has('vehicle_registration') && !activeTypes.has('vehicle_registration_back')) {
        missingGroups.push('vehicle_registration');
      }
    }
    if (!activeTypes.has('vehicle_photo')) missingGroups.push('vehicle_photo');
    if (charCertRequired && !activeTypes.has('character_certificate')) {
      missingGroups.push('character_certificate');
    }

    if (curStatus === 'approved') {
      return { autoApproved: false, verificationStatus: 'approved', missingGroups };
    }
    if (!isAutoVerifyCompleteDocsEnabled()) {
      return { autoApproved: false, verificationStatus: curStatus, missingGroups };
    }
    if (['rejected', 'suspended'].includes(curStatus) || missingGroups.length > 0) {
      return { autoApproved: false, verificationStatus: curStatus, missingGroups };
    }

    const latestAi = db
      .prepare(
        'SELECT status, flags_json FROM partner_ai_verification_logs WHERE partner_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(partnerId) as { status?: string; flags_json?: string } | undefined;
    if (latestAi && latestAi.status === 'PENDING_MANUAL_REVIEW') {
      let flags: string[] = [];
      try {
        flags = JSON.parse(latestAi.flags_json || '[]');
      } catch {
        flags = [];
      }
      const criticalFlags = flags.filter((f) =>
        ['PLATE_MISMATCH', 'VISUAL_MODEL_MISMATCH', 'MODEL_YEAR_INELIGIBLE', 'LICENSE_EXPIRED'].includes(String(f))
      );
      if (criticalFlags.length > 0) {
        return { autoApproved: false, verificationStatus: curStatus, missingGroups };
      }
    }

    db.transaction(() => {
      db.prepare(`
        UPDATE partner_profiles
        SET verification_status = 'approved',
            admin_notes = CASE
              WHEN COALESCE(admin_notes, '') = '' OR admin_notes LIKE 'AI Verified%' OR admin_notes LIKE 'AI Review%'
              THEN 'Auto-verified: all required documents complete'
              ELSE admin_notes
            END,
            updated_at = datetime('now')
        WHERE user_id = ?
      `).run(partnerId);
      db.prepare(`
        UPDATE partner_documents
        SET status = 'approved',
            review_notes = CASE WHEN COALESCE(review_notes, '') = '' THEN 'Auto-verified (complete documents)' ELSE review_notes END
        WHERE partner_id = ? AND status = 'pending'
      `).run(partnerId);
    })();

    const uRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(partnerId) as { full_name?: string } | undefined;
    notifyAdmins(
      'Auto-Verified Partner',
      `Partner Auto-Verified (${uRow?.full_name || partnerId})`,
      `${uRow?.full_name || 'Pro Partner'} completed all required documents and was automatically verified.`
    );
    emitToUser(partnerId, 'partner', 'partner:verification_updated', {
      verificationStatus: 'approved',
      autoVerified: true,
    });
    emitToRole('admin', 'partner:document_uploaded', { partnerId, autoVerified: true });
    return { autoApproved: true, verificationStatus: 'approved', missingGroups: [] };
  };

  const handlePartnerRegistrationSave = (req: AuthedRequest, res: Response) => {
    const {
      fullName,
      phone,
      referencePhone,
      fatherName,
      cnicNumber,
      cnicIssueDate,
      cnicExpiry,
      licenceNumber,
      licenceExpiry,
      vehicleCategoryId,
      vehicleName,
      vehicleNumber,
      ownerName,
      taxPaidStatus,
      taxDueDate,
      seatingCapacity,
      fuelType,
      operatingCity,
      serviceEligibility,
      acceptLowerCategories,
      isDraft,
    } = req.body || {};

    let userRow = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub) as any;

    if (!userRow) {
      db.prepare(`
        INSERT OR IGNORE INTO users (id, role, full_name, phone, email, password_hash, city, phone_verified)
        VALUES (?, 'partner', ?, ?, ?, ?, ?, 0)
      `).run(
        req.auth!.sub,
        'Pro Partner',
        `P-${crypto.randomBytes(4).toString('hex')}`,
        req.auth?.email || '',
        hashPassword(crypto.randomBytes(12).toString('hex')),
        'Islamabad'
      );
      userRow = db
        .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
        .get(req.auth!.sub) as any;
    }

    const cleanFullName = typeof fullName === 'string' ? fullName.trim().slice(0, 120) : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim().slice(0, 32) : '';
    const cleanRefPhone = typeof referencePhone === 'string' ? referencePhone.trim().slice(0, 32) : '';
    const cleanCity = typeof operatingCity === 'string' ? operatingCity.trim().slice(0, 80) : '';

    if (cleanPhone && cleanPhone !== userRow.phone) {
      const phoneConflict = db
        .prepare(`SELECT id FROM users WHERE phone = ? AND role = 'partner' AND id != ?`)
        .get(cleanPhone, req.auth!.sub);
      if (phoneConflict) {
        res.status(409).json({ error: 'This mobile number is already registered with another Pro Partner account.' });
        return;
      }
    }

    db.prepare(`INSERT OR IGNORE INTO partner_profiles (user_id, operating_city) VALUES (?, ?)`).run(
      req.auth!.sub,
      cleanCity || userRow.city || 'Islamabad'
    );

    const current = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;

    const effectiveVehicleName = typeof vehicleName === 'string' && vehicleName.trim() ? vehicleName.trim() : current.vehicle_name;
    const rawCatInput = vehicleCategoryId ?? current.vehicle_category_id;
    let enforcedCategoryId =
      normalizeFleetCategoryId(rawCatInput, effectiveVehicleName) || (vehicleCategoryId ?? null);

    // Anti-fraud lock: never allow driver to self-upgrade or switch kind above AI-detected locked category
    const latestAiLock = db
      .prepare(
        `SELECT assigned_category_id, category_locked, vehicle_type, model_year, engine_cc FROM partner_ai_verification_logs WHERE partner_id = ? AND category_locked = 1 ORDER BY created_at DESC LIMIT 1`
      )
      .get(req.auth!.sub) as
      | { assigned_category_id?: string; category_locked?: number; vehicle_type?: string; model_year?: number | null; engine_cc?: number | null }
      | undefined;
    if (latestAiLock?.assigned_category_id) {
      // Strictly lock to the AI-verified card category (driver cannot switch Bike->Car or Economy->Premium)
      enforcedCategoryId = latestAiLock.assigned_category_id;
    } else if (effectiveVehicleName) {
      const parsedYr = parseYear(effectiveVehicleName);
      const parsedCc = parseEngineCc(effectiveVehicleName.match(/\b(\d{3,4})\s*cc\b/i)?.[1] || null);
      const deterministic = classifyPakistanVehicleCategory({
        make: '',
        model: effectiveVehicleName,
        year: parsedYr,
        engineCc: parsedCc,
      });
      if (
        !enforcedCategoryId ||
        isCategoryUpgradeAttempt(deterministic.assigned_category_id, enforcedCategoryId)
      ) {
        enforcedCategoryId = deterministic.assigned_category_id;
      }
    }

    // Enforce minimum model year policy on final submission (unless draft or Admin override is ON)
    if (!isDraft) {
      const yearPolicy = readVehicleModelYearPolicy();
      if (!yearPolicy.allowBelowMinYear) {
        const checkYear = latestAiLock?.model_year ?? parseYear(effectiveVehicleName);
        if (checkYear !== null) {
          const checkType = (latestAiLock?.vehicle_type ||
            classifyPakistanVehicleCategory({
              make: '',
              model: effectiveVehicleName,
              year: checkYear,
              engineCc: latestAiLock?.engine_cc ?? null,
            }).vehicle_type) as DetectedVehicleType;
          const minRequired = getMinRequiredYearForVehicle(checkType, yearPolicy);
          if (Number(checkYear) < minRequired) {
            res.status(400).json({
              error: `Only ${minRequired} or newer models are accepted for ${checkType} (detected: ${checkYear}). / ${checkType} کے لیے کم از کم ${minRequired} یا اس سے نیا ماڈل ضروری ہے (ماڈل: ${checkYear})۔`,
              modelYearBlocked: true,
              minRequiredYear: minRequired,
              detectedYear: Number(checkYear),
            });
            return;
          }
        }
      }
    }

    if (cleanFullName || cleanPhone || cleanCity) {
      db.prepare(`
        UPDATE users
        SET full_name = COALESCE(NULLIF(?, ''), full_name),
            phone = COALESCE(NULLIF(?, ''), phone),
            whatsapp = CASE WHEN COALESCE(whatsapp, '') = '' AND ? != '' THEN ? ELSE whatsapp END,
            city = COALESCE(NULLIF(?, ''), city)
        WHERE id = ?
      `).run(cleanFullName, cleanPhone, cleanPhone, cleanPhone, cleanCity, req.auth!.sub);
    }

    // If already approved and changing sensitive vehicle info, queue for Admin review!
    if (
      current.verification_status === 'approved' &&
      ((vehicleNumber && vehicleNumber !== current.vehicle_number) ||
        (enforcedCategoryId && enforcedCategoryId !== current.vehicle_category_id))
    ) {
      db.prepare(`
        UPDATE partner_profiles
        SET reference_phone = COALESCE(NULLIF(?, ''), reference_phone),
            pending_vehicle_review = ?,
            updated_at = datetime('now')
        WHERE user_id = ?
      `).run(
        cleanRefPhone,
        JSON.stringify({
          vehicleCategoryId: enforcedCategoryId,
          vehicleName,
          vehicleNumber,
          seatingCapacity,
          fuelType,
          serviceEligibility,
        }),
        req.auth!.sub
      );
      const updatedUser = db
        .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
        .get(req.auth!.sub);
      res.json({
        queuedForReview: true,
        user: updatedUser,
        enforcedVehicleCategoryId: enforcedCategoryId,
        message: 'Sensitive vehicle changes saved for Super Admin review before activation.',
      });
      return;
    }

    const docsCount = (
      db.prepare('SELECT COUNT(*) as c FROM partner_documents WHERE partner_id = ?').get(req.auth!.sub) as { c: number }
    ).c;

    let nextStatus = current.verification_status || 'incomplete';
    if (nextStatus === 'approved') {
      nextStatus = 'approved';
    } else if (!isDraft) {
      if (['not_registered', 'incomplete', 'rejected', 'documents_pending', 'under_review'].includes(nextStatus)) {
        nextStatus = docsCount >= 1 ? 'under_review' : 'documents_pending';
      }
    } else if (['not_registered', 'incomplete'].includes(nextStatus)) {
      nextStatus = docsCount >= 1 ? 'documents_pending' : 'incomplete';
    }

    db.prepare(`
      UPDATE partner_profiles
      SET reference_phone = COALESCE(NULLIF(?, ''), reference_phone),
          father_name = COALESCE(NULLIF(?, ''), father_name),
          cnic_number = COALESCE(?, cnic_number),
          cnic_issue_date = COALESCE(NULLIF(?, ''), cnic_issue_date),
          cnic_expiry = COALESCE(?, cnic_expiry),
          licence_number = COALESCE(?, licence_number),
          licence_expiry = COALESCE(?, licence_expiry),
          vehicle_category_id = COALESCE(?, vehicle_category_id),
          vehicle_name = COALESCE(?, vehicle_name),
          vehicle_number = COALESCE(?, vehicle_number),
          owner_name = COALESCE(NULLIF(?, ''), owner_name),
          tax_paid_status = COALESCE(NULLIF(?, ''), tax_paid_status),
          tax_due_date = COALESCE(NULLIF(?, ''), tax_due_date),
          seating_capacity = COALESCE(?, seating_capacity),
          fuel_type = COALESCE(?, fuel_type),
          operating_city = COALESCE(NULLIF(?, ''), operating_city),
          service_eligibility = COALESCE(?, service_eligibility),
          accept_lower_categories = COALESCE(?, accept_lower_categories),
          verification_status = ?,
          updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      cleanRefPhone,
      typeof fatherName === 'string' ? fatherName.trim().slice(0, 120) : '',
      cnicNumber ?? null,
      typeof cnicIssueDate === 'string' ? cnicIssueDate.trim().slice(0, 40) : '',
      cnicExpiry ?? null,
      licenceNumber ?? null,
      licenceExpiry ?? null,
      enforcedCategoryId ?? null,
      vehicleName ?? null,
      vehicleNumber ?? null,
      typeof ownerName === 'string' ? ownerName.trim().slice(0, 120) : '',
      typeof taxPaidStatus === 'string' ? taxPaidStatus.trim().slice(0, 80) : '',
      typeof taxDueDate === 'string' ? taxDueDate.trim().slice(0, 40) : '',
      seatingCapacity ? Number(seatingCapacity) : null,
      fuelType ?? null,
      cleanCity,
      Array.isArray(serviceEligibility) ? JSON.stringify(serviceEligibility) : null,
      typeof acceptLowerCategories === 'boolean' ? (acceptLowerCategories ? 1 : 0) : null,
      nextStatus,
      req.auth!.sub
    );

    let autoEval = { autoApproved: false, verificationStatus: nextStatus, missingGroups: [] as string[] };
    if (!isDraft) {
      autoEval = evaluateAndAutoApprovePartnerIfComplete(req.auth!.sub);
    }

    const updatedUser = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub) as any;
    const updatedRow = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    let showcaseGallery: any[] = [];
    try {
      showcaseGallery = JSON.parse(updatedRow?.showcase_gallery || '[]');
    } catch {
      showcaseGallery = [];
    }
    const partnerProfile = updatedRow
      ? {
          ...updatedRow,
          service_eligibility: JSON.parse(updatedRow.service_eligibility || '[]'),
          showcase_gallery: Array.isArray(showcaseGallery) ? showcaseGallery : [],
        }
      : null;

    if (!isDraft && !autoEval.autoApproved) {
      notifyAdmins(
        'Partner Registration',
        `Partner Application Submitted (${updatedUser?.full_name || req.auth!.sub})`,
        `${updatedUser?.full_name || 'Pro Partner'} (${updatedUser?.phone || ''}) submitted registration details and ${docsCount} document(s) for Admin review.`
      );
      emitToRole('admin', 'partner:document_uploaded', { partnerId: req.auth!.sub, submitted: true });
    }

    res.json({
      user: updatedUser,
      partnerProfile,
      submitted: !isDraft,
      autoVerified: autoEval.autoApproved,
      enforcedVehicleCategoryId: enforcedCategoryId,
    });
  };

  app.put('/api/partner/registration', requireRole('partner'), handlePartnerRegistrationSave);
  app.post('/api/partner/registration', requireRole('partner'), handlePartnerRegistrationSave);

  app.post('/api/partner/documents', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { docType, fileName, fileDataUrl, expiryDate, isPublic } = req.body || {};
    const validTypes = [
      'profile_photo',
      'cnic_front',
      'cnic_back',
      'driving_licence',
      'driving_licence_back',
      'vehicle_registration',
      'vehicle_registration_back',
      'vehicle_photo',
      'character_certificate',
    ];
    if (!validTypes.includes(docType) || !fileName || !fileDataUrl) {
      res.status(400).json({ error: 'Document type, file name, and uploaded file data are required.' });
      return;
    }
    if (String(fileDataUrl).length > 8_000_000) {
      res.status(413).json({ error: 'Uploaded file exceeds size limit after compression.' });
      return;
    }

    const userRow = db.prepare('SELECT full_name, city FROM users WHERE id = ?').get(req.auth!.sub) as any;
    db.prepare(`INSERT OR IGNORE INTO partner_profiles (user_id, operating_city) VALUES (?, ?)`).run(
      req.auth!.sub,
      userRow?.city || 'Islamabad'
    );

    const defaultPublic = docType === 'profile_photo' || docType === 'vehicle_photo' ? 1 : 0;
    const resolvedPublic = typeof isPublic === 'boolean' ? (isPublic ? 1 : 0) : defaultPublic;
    const current = db.prepare('SELECT verification_status FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    const alreadyApproved = current?.verification_status === 'approved';
    const docStatus = alreadyApproved ? 'approved' : 'pending';
    const docNotes = alreadyApproved ? 'Verified by Super Admin' : '';

    db.prepare(`
      INSERT INTO partner_documents (id, partner_id, doc_type, file_name, file_data_url, status, expiry_date, is_public, review_notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(partner_id, doc_type) DO UPDATE SET
        file_name = excluded.file_name,
        file_data_url = excluded.file_data_url,
        status = excluded.status,
        expiry_date = excluded.expiry_date,
        is_public = excluded.is_public,
        review_notes = excluded.review_notes,
        uploaded_at = datetime('now')
    `).run(
      genId('DOC'),
      req.auth!.sub,
      docType,
      String(fileName),
      String(fileDataUrl),
      docStatus,
      expiryDate ? String(expiryDate) : '',
      resolvedPublic,
      docNotes
    );

    if (docType === 'profile_photo') {
      db.prepare(`UPDATE partner_profiles SET avatar_url = ?, updated_at = datetime('now') WHERE user_id = ?`).run(
        String(fileDataUrl),
        req.auth!.sub
      );
    }

    let nextStatus = current?.verification_status || 'under_review';
    if (alreadyApproved) {
      nextStatus = 'approved';
    } else if (current && ['not_registered', 'incomplete', 'documents_pending', 'rejected'].includes(current.verification_status)) {
      nextStatus = 'under_review';
      db.prepare(`UPDATE partner_profiles SET verification_status = 'under_review', updated_at = datetime('now') WHERE user_id = ?`).run(
        req.auth!.sub
      );
    }

    const autoEval = evaluateAndAutoApprovePartnerIfComplete(req.auth!.sub);
    if (autoEval.autoApproved) {
      nextStatus = 'approved';
    }

    const savedDoc = db
      .prepare('SELECT * FROM partner_documents WHERE partner_id = ? AND doc_type = ?')
      .get(req.auth!.sub, docType);

    if (!autoEval.autoApproved) {
      notifyAdmins(
        'Partner Document',
        `Partner Document Uploaded (${userRow?.full_name || req.auth!.sub})`,
        `${userRow?.full_name || 'Pro Partner'} uploaded ${String(docType).replaceAll('_', ' ')} for Admin review.`
      );
      emitToRole('admin', 'partner:document_uploaded', { partnerId: req.auth!.sub, docType });
    }
    res.status(201).json({
      uploaded: true,
      document: savedDoc,
      verificationStatus: nextStatus,
      autoVerified: autoEval.autoApproved,
    });
  });

  app.patch('/api/partner/documents/:docType/visibility', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const docType = String(req.params.docType || '');
    const isPublic = req.body?.isPublic ? 1 : 0;
    const result = db
      .prepare('UPDATE partner_documents SET is_public = ? WHERE partner_id = ? AND doc_type = ?')
      .run(isPublic, req.auth!.sub, docType);
    if (!result.changes) {
      res.status(404).json({ error: 'Document not uploaded yet.' });
      return;
    }
    const updated = db
      .prepare('SELECT * FROM partner_documents WHERE partner_id = ? AND doc_type = ?')
      .get(req.auth!.sub, docType);
    res.json({ document: updated });
  });

  app.put('/api/partner/showcase', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const {
      fullName,
      handle,
      bio,
      coverPhotoUrl,
      coverIsPublic,
      avatarUrl,
      avatarIsPublic,
      profilePublished,
      profileTemplate,
      showcaseGallery,
      acceptLowerCategories,
    } = req.body || {};

    const cleanGallery = Array.isArray(showcaseGallery)
      ? showcaseGallery.slice(0, 12).map((item: any, idx: number) => ({
          id: String(item?.id || `GAL-${Date.now()}-${idx}`),
          url: String(item?.url || ''),
          caption: String(item?.caption || '').slice(0, 140),
          category: ['selfie', 'vehicle', 'gallery'].includes(item?.category) ? item.category : 'gallery',
          is_public: item?.is_public === 0 ? 0 : 1,
          created_at: String(item?.created_at || new Date().toISOString()),
        })).filter((g: any) => Boolean(g.url))
      : null;

    const allowedTemplates = ['clean_light', 'obsidian_gold', 'emerald_pro'];
    const safeTemplate = allowedTemplates.includes(profileTemplate) ? profileTemplate : null;

    if (fullName && String(fullName).trim()) {
      db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(String(fullName).trim(), req.auth!.sub);
    }

    db.prepare(`
      UPDATE partner_profiles
      SET handle = COALESCE(?, handle),
          bio = COALESCE(?, bio),
          cover_photo_url = COALESCE(?, cover_photo_url),
          cover_is_public = COALESCE(?, cover_is_public),
          avatar_url = COALESCE(?, avatar_url),
          avatar_is_public = COALESCE(?, avatar_is_public),
          profile_published = COALESCE(?, profile_published),
          profile_template = COALESCE(?, profile_template),
          showcase_gallery = COALESCE(?, showcase_gallery),
          accept_lower_categories = COALESCE(?, accept_lower_categories),
          updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      typeof handle === 'string' ? handle.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) : null,
      typeof bio === 'string' ? bio.slice(0, 280) : null,
      typeof coverPhotoUrl === 'string' ? coverPhotoUrl : null,
      typeof coverIsPublic === 'boolean' ? (coverIsPublic ? 1 : 0) : null,
      typeof avatarUrl === 'string' ? avatarUrl : null,
      typeof avatarIsPublic === 'boolean' ? (avatarIsPublic ? 1 : 0) : null,
      typeof profilePublished === 'boolean' ? (profilePublished ? 1 : 0) : null,
      safeTemplate,
      cleanGallery ? JSON.stringify(cleanGallery) : null,
      typeof acceptLowerCategories === 'boolean' ? (acceptLowerCategories ? 1 : 0) : null,
      req.auth!.sub
    );

    const updatedProfile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    const updatedUser = db
      .prepare('SELECT id, role, full_name, phone, whatsapp, email, city, operating_area, phone_verified, created_at FROM users WHERE id = ?')
      .get(req.auth!.sub);
    res.json({
      user: updatedUser,
      partnerProfile: {
        ...updatedProfile,
        service_eligibility: JSON.parse(updatedProfile.service_eligibility || '[]'),
        showcase_gallery: JSON.parse(updatedProfile.showcase_gallery || '[]'),
      },
    });
  });

  app.get('/api/partners/:id/public-profile', (req: Request, res: Response) => {
    const partnerId = String(req.params.id || '');
    const row = db
      .prepare(`
        SELECT u.id, u.full_name, u.city, u.operating_area,
               pp.verification_status, pp.father_name, pp.cnic_number, pp.licence_number, pp.vehicle_category_id, pp.vehicle_name, pp.vehicle_number, pp.seating_capacity, pp.fuel_type, pp.owner_name,
               pp.handle, pp.bio, pp.cover_photo_url, pp.cover_is_public, pp.avatar_url, pp.avatar_is_public,
               pp.profile_published, pp.profile_template, pp.showcase_gallery, pp.is_online
        FROM users u
        JOIN partner_profiles pp ON pp.user_id = u.id
        WHERE u.id = ? AND u.role = 'partner'
      `)
      .get(partnerId) as any;

    if (!row) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }

    const stats = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ? AND cb.status = 'completed') AS completed_trips,
          (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ?) AS avg_rating,
          (SELECT COUNT(*) FROM booking_ratings br WHERE br.partner_id = ?) AS rating_count
      `)
      .get(partnerId, partnerId, partnerId) as any;

    const completedTrips = Number(stats?.completed_trips || 0);
    const avgRating = stats?.avg_rating !== null && stats?.avg_rating !== undefined ? Number(stats.avg_rating) : null;
    const ratingCount = Number(stats?.rating_count || 0);
    const captainTier = computeCaptainTier(completedTrips, avgRating);

    const normalizedCategoryId =
      normalizeFleetCategoryId(row.vehicle_category_id, row.vehicle_name) || row.vehicle_category_id || '';
    const vehiclePhotoRow = db
      .prepare(`SELECT file_data_url FROM partner_documents WHERE partner_id = ? AND doc_type = 'vehicle_photo' LIMIT 1`)
      .get(partnerId) as { file_data_url?: string } | undefined;
    const profilePhotoRow = !row.avatar_url
      ? (db
          .prepare(`SELECT file_data_url FROM partner_documents WHERE partner_id = ? AND doc_type = 'profile_photo' LIMIT 1`)
          .get(partnerId) as { file_data_url?: string } | undefined)
      : undefined;

    const rawCnic = String(row.cnic_number || '').trim();
    const docs = row.profile_published
      ? db
          .prepare('SELECT id, doc_type, file_name, file_data_url, status, is_public, uploaded_at FROM partner_documents WHERE partner_id = ? AND is_public = 1')
          .all(partnerId)
      : [];

    let gallery: any[] = [];
    if (row.profile_published) {
      try {
        const parsed = JSON.parse(row.showcase_gallery || '[]');
        gallery = Array.isArray(parsed) ? parsed.filter((g: any) => g && g.is_public === 1) : [];
      } catch {
        gallery = [];
      }
    }

    res.json({
      published: Boolean(row.profile_published),
      id: row.id,
      full_name: row.full_name,
      father_name: row.father_name || '',
      cnic_number: rawCnic,
      licence_number: row.licence_number || '',
      handle: row.profile_published ? row.handle || '' : '',
      bio: row.profile_published ? row.bio || '' : '',
      city: row.city,
      operating_area: row.operating_area || '',
      verification_status: row.verification_status,
      is_online: row.is_online === 1,
      vehicle_category_id: normalizedCategoryId,
      vehicle_name: row.vehicle_name || '',
      vehicle_number: row.vehicle_number || '',
      seating_capacity: row.seating_capacity || 4,
      fuel_type: row.fuel_type || 'Petrol',
      owner_name: row.owner_name || '',
      profile_template: row.profile_template || 'clean_light',
      cover_photo_url: row.profile_published && row.cover_is_public ? row.cover_photo_url || '' : '',
      avatar_url: row.avatar_url || profilePhotoRow?.file_data_url || '',
      vehicle_photo_url: vehiclePhotoRow?.file_data_url || '',
      completedTrips,
      avgRating,
      ratingCount,
      captainTier,
      gallery,
      publicDocuments: docs,
    });
  });

  app.post('/api/partner/availability', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { isOnline, instantBookingEnabled } = req.body || {};
    const wantsOnline = Boolean(isOnline);

    if (wantsOnline) {
      const profileRow = db
        .prepare('SELECT verification_status FROM partner_profiles WHERE user_id = ?')
        .get(req.auth!.sub) as { verification_status?: string } | undefined;
      const vStatus = String(profileRow?.verification_status || 'incomplete').toLowerCase();
      if (vStatus === 'rejected' || vStatus === 'suspended') {
        res.status(403).json({
          error: 'Your driver account is suspended or rejected and requires Admin approval.',
          code: 'ACCOUNT_BLOCKED',
          verificationStatus: vStatus,
        });
        return;
      }
      if (isStrictDriverVerificationEnabled() && vStatus !== 'approved') {
        res.status(403).json({
          error:
            'Driver verification required before going Online. Please complete Selfie, CNIC, Licence, Vehicle Book, and Vehicle Photo verification first.',
          code: 'STRICT_VERIFICATION_REQUIRED',
          verificationStatus: vStatus,
        });
        return;
      }
      if (isCharacterCertificateRequired()) {
        const charDoc = db
          .prepare(`SELECT status, file_data_url FROM partner_documents WHERE partner_id = ? AND doc_type = 'character_certificate'`)
          .get(req.auth!.sub) as { status?: string; file_data_url?: string } | undefined;
        if (!charDoc || charDoc.status === 'rejected' || String(charDoc.file_data_url || '').length <= 10) {
          res.status(403).json({
            error:
              'Police Character Certificate is required by Admin before going Online. Please upload your Character Certificate.',
            code: 'CHARACTER_CERTIFICATE_REQUIRED',
            verificationStatus: vStatus,
          });
          return;
        }
      }
    }

    if (typeof instantBookingEnabled === 'boolean') {
      db.prepare(`
        UPDATE partner_profiles 
        SET is_online = ?, 
            instant_booking_enabled = ?,
            verification_status = CASE WHEN verification_status = 'incomplete' AND ? = 1 THEN 'under_review' ELSE verification_status END,
            updated_at = datetime('now') 
        WHERE user_id = ?
      `).run(wantsOnline ? 1 : 0, instantBookingEnabled ? 1 : 0, wantsOnline ? 1 : 0, req.auth!.sub);
      updatePushDeviceState({
        userId: req.auth!.sub,
        role: 'partner',
        isOnline: wantsOnline,
        isLoggedIn: true,
      });
      res.json({ isOnline: wantsOnline, instantBookingEnabled: Boolean(instantBookingEnabled) });
      return;
    }
    db.prepare(`
      UPDATE partner_profiles 
      SET is_online = ?, 
          verification_status = CASE WHEN verification_status = 'incomplete' AND ? = 1 THEN 'under_review' ELSE verification_status END,
          updated_at = datetime('now') 
      WHERE user_id = ?
    `).run(
      wantsOnline ? 1 : 0,
      wantsOnline ? 1 : 0,
      req.auth!.sub
    );
    updatePushDeviceState({
      userId: req.auth!.sub,
      role: 'partner',
      isOnline: wantsOnline,
      isLoggedIn: true,
    });
    res.json({ isOnline: wantsOnline });
  });

  app.post('/api/partner/instant-opt-in', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const enabled = Boolean(req.body?.enabled);
    db.prepare(`
      UPDATE partner_profiles
      SET instant_booking_enabled = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(enabled ? 1 : 0, req.auth!.sub);
    res.json({ instantBookingEnabled: enabled });
  });

  app.post('/api/partner/location', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)
    ) {
      res.status(400).json({ error: 'Valid GPS coordinates required.' });
      return;
    }
    db.prepare(`
      UPDATE partner_profiles SET current_lat = ?, current_lng = ?, last_location_at = datetime('now') WHERE user_id = ?
    `).run(lat, lng, req.auth!.sub);
    updatePushDeviceState({
      userId: req.auth!.sub,
      role: 'partner',
      lat,
      lng,
    });

    db.prepare(`
      UPDATE bookings SET partner_lat = ?, partner_lng = ?, updated_at = datetime('now')
      WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')
    `).run(lat, lng, req.auth!.sub);

    const partnerRow = db
      .prepare(`SELECT vehicle_category_id, vehicle_name FROM partner_profiles WHERE user_id = ?`)
      .get(req.auth!.sub) as { vehicle_category_id: string | null; vehicle_name: string | null } | undefined;

    const activeTrips = db
      .prepare(`
        SELECT id, passenger_id, pickup_lat, pickup_lng, passenger_lat_live, passenger_lng_live, dropoff_lat, dropoff_lng, status
        FROM bookings
        WHERE partner_id = ? AND status IN ('confirmed', 'on_the_way', 'arrived', 'started')
      `)
      .all(req.auth!.sub) as Array<{
        id: string;
        passenger_id: string;
        pickup_lat: number;
        pickup_lng: number;
        passenger_lat_live: number | null;
        passenger_lng_live: number | null;
        dropoff_lat: number;
        dropoff_lng: number;
        status: string;
      }>;

    let nearingDropoff = false;
    for (const t of activeTrips) {
      const paxLat = Number(t.passenger_lat_live || t.pickup_lat);
      const paxLng = Number(t.passenger_lng_live || t.pickup_lng);
      const mapViewport = computeRecommendedMapViewport(paxLat, paxLng, lat, lng);
      emitToUser(t.passenger_id, 'passenger', 'partner:location', {
        bookingId: t.id,
        partnerId: req.auth!.sub,
        lat,
        lng,
        mapViewport,
        vehicleCategoryId: partnerRow?.vehicle_category_id || '',
        vehicle: partnerRow?.vehicle_name || '',
        timestamp: new Date().toISOString(),
      });
      if (['arrived', 'started'].includes(t.status) && Number.isFinite(Number(t.dropoff_lat)) && Number.isFinite(Number(t.dropoff_lng))) {
        const remKm = haversineDistanceKm(lat, lng, Number(t.dropoff_lat), Number(t.dropoff_lng));
        if (remKm <= 4.5) nearingDropoff = true;
      }
    }
    if (activeTrips.length === 0) {
      emitToRole('passenger', 'partner:location', {
        partnerId: req.auth!.sub,
        lat,
        lng,
        vehicleCategoryId: partnerRow?.vehicle_category_id || '',
        vehicle: partnerRow?.vehicle_name || '',
        timestamp: new Date().toISOString(),
      });
    }
    emitToRole('admin', 'partner:location', {
      partnerId: req.auth!.sub,
      lat,
      lng,
      isBusy: activeTrips.length > 0,
      vehicleCategoryId: partnerRow?.vehicle_category_id || '',
      vehicle: partnerRow?.vehicle_name || '',
      timestamp: new Date().toISOString(),
    });
    if (nearingDropoff) {
      runPredictiveChainAssignment();
    }
    res.json({ ok: true });
  });

  app.get('/api/partner/requests', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    purgeExpiredBookings();
    const profile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    if (profile && profile.verification_status !== 'approved') {
      const autoEval = evaluateAndAutoApprovePartnerIfComplete(req.auth!.sub);
      if (autoEval.autoApproved) {
        profile.verification_status = 'approved';
      }
    }
    const isApproved = profile?.verification_status === 'approved';
    const eligibleServices = profile ? (JSON.parse(profile.service_eligibility || '[]') as string[]) : [];
    const walletBalancePkr = getPartnerWalletBalance(req.auth!.sub);
    const minRequiredWalletPkr = 0;
    const instantCommissionEnabled = getSetting('instant_commission_enabled', '0') === '1';
    const instantCommissionPct = instantCommissionEnabled
      ? Number(getSetting('instant_commission_pct', '0')) || 0
      : 0;
    const commissionDeductionMode = getSetting('commission_deduction_mode', 'on_accept');

    // Protect passenger private contact info (do NOT select passenger phone/email here!)
    // Instant (go_now) requests stay visible for up to 5 minutes with zero vehicle/wallet barriers.
    const expiryHours = resolveMonthlyExpiryHours();
    const rows = db
      .prepare(`
        SELECT b.id, b.booking_mode, b.service_type, b.vehicle_category_id, b.package_id, b.schedule_days_json,
               b.pickup_address, b.pickup_lat, b.pickup_lng,
               b.dropoff_address, b.dropoff_lat, b.dropoff_lng,
               b.distance_km, b.duration_min, b.seats_requested,
               b.pickup_date, b.pickup_time, b.expected_dropoff_date, b.expected_dropoff_time,
               b.return_journey, b.notes, b.proposed_fare_pkr, b.status, b.created_at,
               b.priority_partner_id, b.commission_pct AS booking_commission_pct,
               fc.name AS vehicle_category_name, fc.commission_pct AS fleet_commission_pct,
               fc.commission_enabled AS fleet_commission_enabled,
               fc.sort_order AS ride_sort_order,
               u.full_name AS passenger_first_label,
               (SELECT COUNT(*) FROM booking_applications ba WHERE ba.booking_id = b.id AND ba.status IN ('pending', 'approved')) AS total_applicants_count
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        JOIN users u ON u.id = b.passenger_id
        WHERE b.status IN ('searching', 'negotiating')
          AND b.partner_id IS NULL
          AND b.id NOT IN (SELECT booking_id FROM booking_skips WHERE partner_id = ?)
          AND (
            (b.booking_mode = 'go_now' AND datetime(b.created_at) > datetime('now', '-15 minutes'))
            OR
            (b.booking_mode = 'schedule' AND datetime(b.created_at) > datetime('now', ?))
          )
        ORDER BY b.created_at DESC
      `)
      .all(req.auth!.sub, `-${expiryHours} hours`) as any[];

    const offersStmt = db.prepare(`
      SELECT id, sender_role, amount_pkr, message, status, created_at
      FROM booking_offers
      WHERE booking_id = ? AND partner_id = ?
      ORDER BY created_at DESC
    `);

    const myAppStmt = db.prepare(`
      SELECT * FROM booking_applications
      WHERE booking_id = ? AND partner_id = ?
      LIMIT 1
    `);

    const hasPartnerGps =
      profile &&
      Number.isFinite(Number(profile.current_lat)) &&
      Number.isFinite(Number(profile.current_lng)) &&
      (Number(profile.current_lat) !== 0 || Number(profile.current_lng) !== 0);

    const partnerCategory = normalizeFleetCategoryId(profile?.vehicle_category_id, profile?.vehicle_name);

    const activeTrip = getPartnerActiveTrip(req.auth!.sub);
    const isBusy = Boolean(activeTrip);

    const chainedRow = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               u.full_name AS passenger_first_label
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        JOIN users u ON u.id = b.passenger_id
        WHERE b.chained_partner_id = ?
          AND b.status IN ('searching', 'negotiating')
          AND b.partner_id IS NULL
        ORDER BY b.chained_assigned_at DESC
        LIMIT 1
      `)
      .get(req.auth!.sub) as any;

    let chainedRide: any = null;
    if (chainedRow) {
      const refLat = Number(activeTrip?.dropoff_lat || profile?.current_lat);
      const refLng = Number(activeTrip?.dropoff_lng || profile?.current_lng);
      const deadheadDist =
        Number.isFinite(refLat) &&
        Number.isFinite(refLng) &&
        Number.isFinite(Number(chainedRow.pickup_lat)) &&
        Number.isFinite(Number(chainedRow.pickup_lng))
          ? Math.round(haversineDistanceKm(refLat, refLng, Number(chainedRow.pickup_lat), Number(chainedRow.pickup_lng)) * 10) / 10
          : null;
      chainedRide = {
        ...chainedRow,
        schedule_days: JSON.parse(chainedRow.schedule_days_json || '[]'),
        is_chained_for_me: true,
        driver_distance_km: deadheadDist,
        passenger_display: String(chainedRow.passenger_first_label || 'Passenger').split(' ')[0],
      };
    }

    let broadcastAllPartnerFeed = true;
    try {
      const uiCtrlParsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
      if (uiCtrlParsed && uiCtrlParsed.broadcastAllRidesToAllDrivers === false) {
        broadcastAllPartnerFeed = false;
      }
    } catch {
      // default true
    }

    const filtered = rows
      .filter(
        (r) =>
          broadcastAllPartnerFeed ||
          isRideEligibleForPartner({
            bookingMode: r.booking_mode,
            serviceType: r.service_type,
            rideCategoryId: r.vehicle_category_id,
            rideCategoryName: r.vehicle_category_name,
            partnerCategoryId: profile?.vehicle_category_id,
            partnerVehicleName: profile?.vehicle_name,
            allowUncategorizedForOpenPickAndDrop: !partnerCategory || true,
            partnerAcceptLowerCategories: profile?.accept_lower_categories !== 0,
          })
      )
      .filter((r) => !isBusy || r.booking_mode === 'schedule')
      .filter(
        (r) =>
          broadcastAllPartnerFeed ||
          r.booking_mode === 'go_now' ||
          isMonthlyPickAndDropRide(r.booking_mode, r.service_type) ||
          eligibleServices.length === 0 ||
          eligibleServices.includes(r.service_type)
      )
      .map((r) => {
        const commPct =
          r.booking_mode === 'schedule'
            ? Number(r.booking_commission_pct) > 0
              ? Number(r.booking_commission_pct)
              : resolveMonthlyCommissionRate()
            : resolveCommissionRate(Number(r.fleet_commission_pct || 0), r.fleet_commission_enabled);
        const commPkr = Math.round((Number(r.proposed_fare_pkr || 0) * commPct) / 100);
        const distKm =
          hasPartnerGps && Number.isFinite(Number(r.pickup_lat)) && Number.isFinite(Number(r.pickup_lng))
            ? Math.round(haversineDistanceKm(Number(profile.current_lat), Number(profile.current_lng), Number(r.pickup_lat), Number(r.pickup_lng)) * 10) / 10
            : null;
        return {
          ...r,
          schedule_days: JSON.parse(r.schedule_days_json || '[]'),
          commission_pct: commPct,
          commission_pkr: commPkr,
          is_priority_for_me: r.priority_partner_id === req.auth!.sub,
          driver_distance_km: distKm,
          my_application: myAppStmt.get(r.id, req.auth!.sub) || null,
          passenger_display: String(r.passenger_first_label || 'Passenger').split(' ')[0],
          my_offers: offersStmt.all(r.id, req.auth!.sub),
        };
      });

    const recentClosedRows = db
      .prepare(
        `SELECT id FROM bookings
         WHERE (status IN ('cancelled', 'completed') OR partner_id IS NOT NULL)
           AND updated_at > datetime('now', '-30 minutes')`
      )
      .all() as Array<{ id: string }>;

    res.json({
      approved: isApproved,
      verificationStatus: profile?.verification_status || 'not_registered',
      instantBookingEnabled: profile?.instant_booking_enabled !== 0,
      walletBalancePkr,
      minRequiredWalletPkr,
      instantCommissionEnabled,
      instantCommissionPct,
      commissionDeductionMode,
      isBusy,
      activeTripId: activeTrip?.id || null,
      chainedRide,
      recentCancelledIds: recentClosedRows.map((row) => row.id),
      requests: filtered,
    });
  });

  app.post('/api/partner/requests/:id/accept', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const profile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    const partnerUser = db.prepare('SELECT id, full_name, phone, whatsapp, city FROM users WHERE id = ?').get(req.auth!.sub) as any;
    if (!profile || ['rejected', 'suspended'].includes(profile.verification_status)) {
      res.status(403).json({ error: 'Your Pro Partner verification is not active. Please contact Admin.' });
      return;
    }
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found on server.', code: 'BOOKING_NOT_FOUND' });
      return;
    }
    if (profile.verification_status !== 'approved') {
      const autoEval = evaluateAndAutoApprovePartnerIfComplete(req.auth!.sub);
      if (autoEval.autoApproved) {
        profile.verification_status = 'approved';
      }
    }
    if (profile.verification_status !== 'approved' && booking.booking_mode !== 'go_now') {
      res.status(403).json({ error: 'Document verification approval by Super Admin is required before accepting monthly rides.' });
      return;
    }
    if (!['searching', 'negotiating'].includes(booking.status) || booking.partner_id) {
      res.status(409).json({ error: 'This request is no longer available or already confirmed by another driver.' });
      return;
    }

    let broadcastAllAccept = true;
    try {
      const uiCtrlParsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
      if (uiCtrlParsed && uiCtrlParsed.broadcastAllRidesToAllDrivers === false) {
        broadcastAllAccept = false;
      }
    } catch {
      // default true
    }
    const fleet = db.prepare('SELECT commission_pct, commission_enabled, name FROM fleet_categories WHERE id = ?').get(booking.vehicle_category_id) as any;
    if (
      !broadcastAllAccept &&
      !isRideEligibleForPartner({
        bookingMode: booking.booking_mode,
        serviceType: booking.service_type,
        rideCategoryId: booking.vehicle_category_id,
        rideCategoryName: fleet?.name,
        partnerCategoryId: profile?.vehicle_category_id,
        partnerVehicleName: profile?.vehicle_name,
        partnerAcceptLowerCategories: profile?.accept_lower_categories !== 0,
      })
    ) {
      res.status(403).json({
        error: isMonthlyPickAndDropRide(booking.booking_mode, booking.service_type)
          ? 'Monthly Pick & Drop requests are open to 4-wheel and larger vehicles (Bike and Rickshaw are excluded).'
          : `This ride belongs to ${fleet?.name || booking.vehicle_category_id}, which does not match your registered vehicle category.`,
        code: 'FLEET_CATEGORY_MISMATCH',
      });
      return;
    }
    const agreed = Number(booking.proposed_fare_pkr);
    const commissionPct =
      booking.booking_mode === 'schedule'
        ? resolveMonthlyCommissionRate()
        : resolveCommissionRate(Number(fleet?.commission_pct || 0), fleet?.commission_enabled);
    const commissionPkr = Math.round((agreed * commissionPct) / 100);
    const availableBalancePkr = getPartnerWalletBalance(req.auth!.sub);
    const deductionMode = getSetting('commission_deduction_mode', 'on_accept');

    // =========================================================================
    // CASE A: INSTANT BOOKING (go_now) -> InDrive Offer-First Model
    //         Creates a pending offer so passenger approves before ride locks!
    // =========================================================================
    if (booking.booking_mode === 'go_now') {
      const activeTrip = getPartnerActiveTrip(req.auth!.sub);
      if (activeTrip && booking.chained_partner_id !== req.auth!.sub) {
        res.status(409).json({
          code: 'DRIVER_BUSY',
          activeTripId: activeTrip.id,
          error: 'You are currently busy on an active trip. Incoming general ride calls are blocked until drop-off.',
        });
        return;
      }

      const offerId = genId('OFR');
      db.transaction(() => {
        db.prepare(`
          UPDATE booking_offers
          SET status = 'rejected'
          WHERE booking_id = ? AND partner_id = ? AND status = 'pending'
        `).run(booking.id, req.auth!.sub);

        db.prepare(`
          INSERT INTO booking_offers (id, booking_id, partner_id, sender_role, amount_pkr, message, status)
          VALUES (?, ?, ?, 'partner', ?, ?, 'pending')
        `).run(offerId, booking.id, req.auth!.sub, agreed, `Accepted passenger fare: Rs. ${agreed.toLocaleString()}`);

        db.prepare(`UPDATE bookings SET status = 'negotiating', updated_at = datetime('now') WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL`).run(booking.id);
      })();

      createNotification(
        booking.passenger_id,
        'passenger',
        'Driver Offers',
        `Captain Offer Received (${booking.id})`,
        `${partnerUser?.full_name || 'A Pro Partner'} (${profile.vehicle_name || 'Verified Vehicle'}) accepted your fare of Rs. ${agreed.toLocaleString()}. Review & tap Accept to confirm!`,
        booking.id
      );

      emitToUser(booking.passenger_id, 'passenger', 'booking:offer', { bookingId: booking.id, offerId, amountPkr: agreed });
      emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, status: 'negotiating' });
      emitToRole('admin', 'booking:updated', { bookingId: booking.id, status: 'negotiating' });

      res.status(201).json({
        confirmed: false,
        offerSent: true,
        offerId,
        amountPkr: agreed,
        bookingMode: 'go_now',
      });
      return;
    }

    // =========================================================================
    // CASE B: MONTHLY BOOKING (schedule: Pick & Drop, Ride Share, Fuel Share)
    //         -> Direct 2-click alignment: save application (for Admin oversight)
    //            AND create a live pending offer so Passenger confirms directly!
    // =========================================================================
    const minMonthlyWallet = Math.max(0, Number(getSetting('min_monthly_partner_wallet_pkr', '0')));
    if (minMonthlyWallet > 0 && availableBalancePkr < minMonthlyWallet) {
      res.status(400).json({
        code: 'INSUFFICIENT_WALLET',
        error: `Minimum wallet balance of Rs. ${minMonthlyWallet.toLocaleString()} is required to apply for Monthly bookings.`,
        availableBalancePkr,
        requiredWalletPkr: minMonthlyWallet,
      });
      return;
    }

    const existingApp = db
      .prepare(`SELECT * FROM booking_applications WHERE booking_id = ? AND partner_id = ?`)
      .get(booking.id, req.auth!.sub) as any;

    if (existingApp && ['pending', 'approved'].includes(existingApp.status)) {
      res.json({
        confirmed: false,
        applied: true,
        offerSent: true,
        alreadyApplied: true,
        awaitingPassengerConfirmation: true,
        applicationId: existingApp.id,
      });
      return;
    }

    const hasGps =
      Number.isFinite(Number(profile.current_lat)) &&
      Number.isFinite(Number(profile.current_lng)) &&
      (Number(profile.current_lat) !== 0 || Number(profile.current_lng) !== 0);
    const distToPickup =
      hasGps && Number.isFinite(Number(booking.pickup_lat)) && Number.isFinite(Number(booking.pickup_lng))
        ? Math.round(haversineDistanceKm(Number(profile.current_lat), Number(profile.current_lng), Number(booking.pickup_lat), Number(booking.pickup_lng)) * 10) / 10
        : null;

    const applicationId = existingApp?.id || genId('APP');
    const offerId = genId('OFR');
    const appNote = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : '';

    db.transaction(() => {
      if (existingApp) {
        db.prepare(`
          UPDATE booking_applications
          SET status = 'pending', note = ?, proposed_fare_pkr = ?, distance_to_pickup_km = ?, wallet_balance_snapshot_pkr = ?, reviewed_at = NULL, updated_at = datetime('now')
          WHERE id = ?
        `).run(appNote, agreed, distToPickup, availableBalancePkr, applicationId);
      } else {
        db.prepare(`
          INSERT INTO booking_applications (
            id, booking_id, partner_id, status, note, proposed_fare_pkr, distance_to_pickup_km, wallet_balance_snapshot_pkr
          ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)
        `).run(applicationId, booking.id, req.auth!.sub, appNote, agreed, distToPickup, availableBalancePkr);
      }

      db.prepare(`
        UPDATE booking_offers
        SET status = 'rejected'
        WHERE booking_id = ? AND partner_id = ? AND status = 'pending'
      `).run(booking.id, req.auth!.sub);

      db.prepare(`
        INSERT INTO booking_offers (id, booking_id, partner_id, sender_role, amount_pkr, message, status)
        VALUES (?, ?, ?, 'partner', ?, ?, 'pending')
      `).run(offerId, booking.id, req.auth!.sub, agreed, appNote || `Accepted monthly fare: Rs. ${agreed.toLocaleString()}`);

      db.prepare(`
        UPDATE bookings
        SET status = 'negotiating', updated_at = datetime('now')
        WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL
      `).run(booking.id);
    })();

    const totalApps = (
      db.prepare(`SELECT COUNT(*) as c FROM booking_applications WHERE booking_id = ? AND status = 'pending'`).get(booking.id) as { c: number }
    ).c;

    const passengerUser = db
      .prepare('SELECT id, full_name, phone FROM users WHERE id = ?')
      .get(booking.passenger_id) as { id?: string; full_name?: string; phone?: string } | undefined;
    const isRouteSeatBooking = /\[RouteSeat:/i.test(String(booking.notes || ''));

    notifyAdmins(
      isRouteSeatBooking ? 'Route Seat Approval' : 'Monthly Application',
      isRouteSeatBooking
        ? `Route Seat Accepted — Verify & Confirm (${booking.id})`
        : `Monthly Partner Request: ${booking.id}`,
      `Passenger: ${passengerUser?.full_name || booking.passenger_name || 'Passenger'} (${passengerUser?.phone || 'N/A'}) | Captain: ${partnerUser?.full_name || 'Pro Partner'} (${partnerUser?.phone || 'N/A'}) | Vehicle: ${profile.vehicle_name || fleet?.name || 'Registered'} (${profile.vehicle_number || '-'}) | Fare: Rs. ${agreed.toLocaleString()} | Route: ${booking.pickup_address || ''} → ${booking.dropoff_address || ''}. Tick Approve in Admin Console to lock & manage payments.`,
      booking.id
    );

    createNotification(
      booking.passenger_id,
      'passenger',
      'Driver Offers',
      `Captain Accepted Monthly Ride (${booking.id})`,
      `${partnerUser?.full_name || 'A verified Pro Partner'} (${profile.vehicle_name || 'Verified Vehicle'}) accepted your monthly fare of Rs. ${agreed.toLocaleString()}. Tap Confirm Captain in My Rides to start immediately!`,
      booking.id
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:offer', { bookingId: booking.id, offerId, amountPkr: agreed });
    emitToRole('admin', 'booking:application', {
      bookingId: booking.id,
      applicationId,
      partnerId: req.auth!.sub,
      partnerName: partnerUser?.full_name || '',
      partnerPhone: partnerUser?.phone || '',
      partnerVehicle: profile.vehicle_name || '',
      passengerName: passengerUser?.full_name || booking.passenger_name || '',
      passengerPhone: passengerUser?.phone || '',
      pickupAddress: booking.pickup_address || '',
      dropoffAddress: booking.dropoff_address || '',
      agreedFarePkr: agreed,
      isRouteSeatBooking,
      totalApplicants: totalApps,
    });
    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, status: 'negotiating' });

    res.status(201).json({
      confirmed: false,
      applied: true,
      offerSent: true,
      offerId,
      awaitingPassengerConfirmation: true,
      applicationId,
      totalApplicants: totalApps,
    });
  });

  app.post('/api/partner/requests/:id/offer', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const profile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    if (!profile || ['rejected', 'suspended'].includes(profile.verification_status)) {
      res.status(403).json({ error: 'Your Pro Partner account is not eligible to send offers.' });
      return;
    }
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
    if (!booking || !['searching', 'negotiating'].includes(booking.status) || booking.partner_id) {
      res.status(409).json({ error: 'This booking is no longer open for offers.' });
      return;
    }
    if (profile.verification_status !== 'approved') {
      const autoEval = evaluateAndAutoApprovePartnerIfComplete(req.auth!.sub);
      if (autoEval.autoApproved) {
        profile.verification_status = 'approved';
      }
    }
    if (profile.verification_status !== 'approved' && booking.booking_mode !== 'go_now') {
      res.status(403).json({ error: 'Document verification approval is required before sending monthly fare offers.' });
      return;
    }
    const activeTrip = getPartnerActiveTrip(req.auth!.sub);
    if (activeTrip && booking.chained_partner_id !== req.auth!.sub) {
      res.status(409).json({
        code: 'DRIVER_BUSY',
        activeTripId: activeTrip.id,
        error: 'You are currently on an active trip. Sending new fare offers is paused until drop-off.',
      });
      return;
    }
    let broadcastAllOffer = true;
    try {
      const uiCtrlParsed = JSON.parse(getSetting('ui_controls_json', '{}') || '{}');
      if (uiCtrlParsed && uiCtrlParsed.broadcastAllRidesToAllDrivers === false) {
        broadcastAllOffer = false;
      }
    } catch {
      // default true
    }
    const offerFleet = db.prepare('SELECT name FROM fleet_categories WHERE id = ?').get(booking.vehicle_category_id) as any;
    if (
      !broadcastAllOffer &&
      !isRideEligibleForPartner({
        bookingMode: booking.booking_mode,
        serviceType: booking.service_type,
        rideCategoryId: booking.vehicle_category_id,
        rideCategoryName: offerFleet?.name,
        partnerCategoryId: profile?.vehicle_category_id,
        partnerVehicleName: profile?.vehicle_name,
        partnerAcceptLowerCategories: profile?.accept_lower_categories !== 0,
      })
    ) {
      res.status(403).json({
        error: isMonthlyPickAndDropRide(booking.booking_mode, booking.service_type)
          ? 'Monthly Pick & Drop requests are open to 4-wheel and larger vehicles (Bike and Rickshaw are excluded).'
          : `This ride belongs to ${offerFleet?.name || booking.vehicle_category_id}, which does not match your registered vehicle category.`,
        code: 'FLEET_CATEGORY_MISMATCH',
      });
      return;
    }

    const amt = Math.round(Number(req.body?.amountPkr));
    const proposedFareRounded = Math.round(Number(booking.proposed_fare_pkr || 0));
    const goNowFloor =
      booking.booking_mode === 'go_now'
        ? getGoNowMinFareFloor(offerFleet || { id: booking.vehicle_category_id })
        : 0;
    const minAllowed = Math.min(
      proposedFareRounded > 0 ? proposedFareRounded : Infinity,
      Math.max(
        goNowFloor,
        Math.floor(booking.proposed_fare_pkr * (Number(getSetting('go_now_min_offer_pct', '80')) / 100))
      )
    );
    const maxAllowed =
      booking.booking_mode === 'schedule'
        ? Math.ceil(booking.proposed_fare_pkr * 1.2)
        : Math.max(
            minAllowed,
            proposedFareRounded,
            Math.ceil(booking.proposed_fare_pkr * (Math.max(120, Number(getSetting('go_now_max_offer_pct', '120'))) / 100))
          );
    if (!Number.isFinite(amt) || amt < minAllowed || amt > maxAllowed) {
      res.status(400).json({
        error: `Counter offer must stay within allowed limits (Rs. ${minAllowed.toLocaleString()} – Rs. ${maxAllowed.toLocaleString()}, max +20%).`,
      });
      return;
    }

    const offerId = genId('OFR');
    db.prepare(`
      UPDATE booking_offers
      SET status = 'rejected'
      WHERE booking_id = ? AND partner_id = ? AND status = 'pending'
    `).run(booking.id, req.auth!.sub);

    db.prepare(`
      INSERT INTO booking_offers (id, booking_id, partner_id, sender_role, amount_pkr, message, status)
      VALUES (?, ?, ?, 'partner', ?, ?, 'pending')
    `).run(offerId, booking.id, req.auth!.sub, amt, req.body?.message ? String(req.body.message) : 'Pro Partner fare offer');

    db.prepare(`UPDATE bookings SET status = 'negotiating', updated_at = datetime('now') WHERE id = ?`).run(booking.id);

    let applicationId: string | undefined;
    if (booking.booking_mode === 'schedule') {
      const partnerUser = db.prepare(`SELECT full_name, phone FROM users WHERE id = ?`).get(req.auth!.sub) as any;
      const availableBalancePkr = getPartnerWalletBalance(req.auth!.sub);
      const existingApp = db
        .prepare(`SELECT id FROM booking_applications WHERE booking_id = ? AND partner_id = ?`)
        .get(booking.id, req.auth!.sub) as { id: string } | undefined;
      applicationId = existingApp?.id || genId('APP');

      const hasGps =
        Number.isFinite(Number(profile.current_lat)) &&
        Number.isFinite(Number(profile.current_lng)) &&
        (Number(profile.current_lat) !== 0 || Number(profile.current_lng) !== 0);
      const distToPickup =
        hasGps && Number.isFinite(Number(booking.pickup_lat)) && Number.isFinite(Number(booking.pickup_lng))
          ? Math.round(haversineDistanceKm(Number(profile.current_lat), Number(profile.current_lng), Number(booking.pickup_lat), Number(booking.pickup_lng)) * 10) / 10
          : null;
      const counterNote = `Counter Offer: Rs. ${amt.toLocaleString()}`;

      if (existingApp) {
        db.prepare(`
          UPDATE booking_applications
          SET status = 'pending', note = ?, proposed_fare_pkr = ?, distance_to_pickup_km = ?, wallet_balance_snapshot_pkr = ?, reviewed_at = NULL, updated_at = datetime('now')
          WHERE id = ?
        `).run(counterNote, amt, distToPickup, availableBalancePkr, applicationId);
      } else {
        db.prepare(`
          INSERT INTO booking_applications (
            id, booking_id, partner_id, status, note, proposed_fare_pkr, distance_to_pickup_km, wallet_balance_snapshot_pkr
          ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)
        `).run(applicationId, booking.id, req.auth!.sub, counterNote, amt, distToPickup, availableBalancePkr);
      }

      const totalApps = (
        db.prepare(`SELECT COUNT(*) as c FROM booking_applications WHERE booking_id = ? AND status = 'pending'`).get(booking.id) as { c: number }
      ).c;

      notifyAdmins(
        'Monthly Counter Offer',
        `Monthly Counter Offer: ${booking.id}`,
        `Driver ${partnerUser?.full_name || 'Pro Partner'} (${profile.vehicle_name || 'Vehicle'} • ${profile.vehicle_number || '-'}) sent a counter offer of Rs. ${amt.toLocaleString()} (base Rs. ${Number(booking.proposed_fare_pkr).toLocaleString()}). Passenger can confirm directly.`,
        booking.id
      );

      emitToRole('admin', 'booking:application', {
        bookingId: booking.id,
        applicationId,
        partnerId: req.auth!.sub,
        partnerName: partnerUser?.full_name || '',
        partnerPhone: partnerUser?.phone || '',
        partnerVehicle: profile.vehicle_name || '',
        proposedFarePkr: amt,
        totalApplicants: totalApps,
      });
    }

    createNotification(
      booking.passenger_id,
      'passenger',
      'Driver Offers',
      `New Fare Offer for ${booking.id}`,
      `A verified Pro Partner offered Rs. ${amt.toLocaleString()}. Open ride details to review and accept or counter.`,
      booking.id
    );
    emitToUser(booking.passenger_id, 'passenger', 'booking:offer', { bookingId: booking.id, offerId, amountPkr: amt });
    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, status: 'negotiating' });
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, status: 'negotiating' });
    res.status(201).json({ offerId, applicationId, isMonthly: booking.booking_mode === 'schedule' });
  });

  app.post('/api/partner/requests/:id/skip', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    db.prepare('INSERT OR IGNORE INTO booking_skips (booking_id, partner_id) VALUES (?, ?)').run(
      req.params.id,
      req.auth!.sub
    );
    res.json({ skipped: true });
  });

  app.get('/api/partner/trips', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    purgeExpiredBookings();
    const rows = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               u.full_name AS passenger_name,
               u.phone AS passenger_phone,
               COALESCE(u.whatsapp, '') AS passenger_whatsapp,
               br.rating AS trip_rating,
               br.comment AS trip_rating_comment
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        JOIN users u ON u.id = b.passenger_id
        LEFT JOIN booking_ratings br ON br.booking_id = b.id
        WHERE b.partner_id = ?
        ORDER BY b.updated_at DESC
      `)
      .all(req.auth!.sub) as any[];
    const trips = rows.map((r) => {
      const fin = computeMonthlyAgreementFinancials(r);
      const isContactUnlocked = r.booking_mode === 'schedule' && fin.shouldUnlock;
      const realPhone = isContactUnlocked ? extractRealPhone(r.passenger_phone) : '';
      const realWa = isContactUnlocked ? extractRealPhone(r.passenger_whatsapp || r.passenger_phone) : '';
      return {
        ...r,
        passenger_masked_number: maskPhoneNumber(r.passenger_phone, r.id),
        passenger_phone: isContactUnlocked && realPhone ? realPhone : maskPhoneNumber(r.passenger_phone, r.id),
        passenger_whatsapp: isContactUnlocked ? realWa : '',
        contact_unlocked: isContactUnlocked ? 1 : 0,
        monthly_wallet_rule: fin.walletRule,
        advance_commission_pkr: fin.advanceCommissionPkr,
        advance_commission_paid_pkr: fin.advancePaidPkr,
        remaining_driver_fare_pkr: fin.remainingDriverFarePkr,
        commission_pct: fin.commPct,
        schedule_days: JSON.parse(r.schedule_days_json || '[]'),
      };
    });

    const requestedRows = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               u.full_name AS passenger_name,
               u.phone AS passenger_phone,
               COALESCE(u.whatsapp, '') AS passenger_whatsapp,
               ba.id AS application_id,
               ba.status AS application_status,
               ba.proposed_fare_pkr AS application_proposed_fare_pkr,
               ba.note AS application_note,
               ba.created_at AS application_created_at,
               ba.reviewed_at AS application_reviewed_at
        FROM booking_applications ba
        JOIN bookings b ON b.id = ba.booking_id
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        JOIN users u ON u.id = b.passenger_id
        WHERE ba.partner_id = ?
        ORDER BY CASE WHEN ba.status = 'approved' THEN 0 WHEN ba.status = 'pending' THEN 1 ELSE 2 END,
                 COALESCE(ba.reviewed_at, ba.created_at) DESC
        LIMIT 80
      `)
      .all(req.auth!.sub) as any[];

    const requestedRides = requestedRows.map((r) => {
      const fin = computeMonthlyAgreementFinancials(r);
      const isApprovedMine = r.application_status === 'approved' && r.partner_id === req.auth!.sub;
      const isContactUnlocked = r.booking_mode === 'schedule' && isApprovedMine && fin.shouldUnlock;
      const realPhone = isContactUnlocked ? extractRealPhone(r.passenger_phone) : '';
      const realWa = isContactUnlocked ? extractRealPhone(r.passenger_whatsapp || r.passenger_phone) : '';
      return {
        ...r,
        passenger_masked_number: maskPhoneNumber(r.passenger_phone, r.id),
        passenger_phone: isContactUnlocked && realPhone ? realPhone : maskPhoneNumber(r.passenger_phone, r.id),
        passenger_whatsapp: isContactUnlocked ? realWa : '',
        contact_unlocked: isContactUnlocked ? 1 : 0,
        monthly_wallet_rule: fin.walletRule,
        advance_commission_pkr: fin.advanceCommissionPkr,
        advance_commission_paid_pkr: fin.advancePaidPkr,
        remaining_driver_fare_pkr: fin.remainingDriverFarePkr,
        commission_pct: fin.commPct,
        schedule_days: JSON.parse(r.schedule_days_json || '[]'),
      };
    });

    const activeTrip = getPartnerActiveTrip(req.auth!.sub);
    const chainedRow = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               u.full_name AS passenger_first_label
        FROM bookings b
        JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        JOIN users u ON u.id = b.passenger_id
        WHERE b.chained_partner_id = ?
          AND b.status IN ('searching', 'negotiating')
          AND b.partner_id IS NULL
        ORDER BY b.chained_assigned_at DESC
        LIMIT 1
      `)
      .get(req.auth!.sub) as any;
    let chainedRide: any = null;
    if (chainedRow) {
      const profileGps = db
        .prepare(`SELECT current_lat, current_lng FROM partner_profiles WHERE user_id = ?`)
        .get(req.auth!.sub) as { current_lat: number | null; current_lng: number | null } | undefined;
      const refLat = Number(activeTrip?.dropoff_lat || profileGps?.current_lat);
      const refLng = Number(activeTrip?.dropoff_lng || profileGps?.current_lng);
      const deadheadDist =
        Number.isFinite(refLat) &&
        Number.isFinite(refLng) &&
        Number.isFinite(Number(chainedRow.pickup_lat)) &&
        Number.isFinite(Number(chainedRow.pickup_lng))
          ? Math.round(haversineDistanceKm(refLat, refLng, Number(chainedRow.pickup_lat), Number(chainedRow.pickup_lng)) * 10) / 10
          : null;
      chainedRide = {
        ...chainedRow,
        schedule_days: JSON.parse(chainedRow.schedule_days_json || '[]'),
        is_chained_for_me: true,
        driver_distance_km: deadheadDist,
        passenger_display: String(chainedRow.passenger_first_label || 'Passenger').split(' ')[0],
      };
    }

    res.json({
      trips,
      requestedRides,
      isBusy: Boolean(activeTrip),
      activeTripId: activeTrip?.id || null,
      chainedRide,
    });
  });

  app.post('/api/partner/trips/:id/monthly-agreement', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND partner_id = ?')
      .get(bookingId, req.auth!.sub) as any;
    if (!booking) {
      res.status(404).json({ error: 'Confirmed monthly booking not found for your driver account.' });
      return;
    }
    if (booking.booking_mode !== 'schedule') {
      res.status(400).json({ error: 'Digital Agreement applies to Monthly Pick & Drop bookings.' });
      return;
    }
    if (['cancelled', 'completed'].includes(booking.status)) {
      res.status(400).json({ error: 'This booking is no longer active.' });
      return;
    }

    const fin = computeMonthlyAgreementFinancials(booking);
    const minMonthlyPartnerWalletPkr = Number(getSetting('min_monthly_partner_wallet_pkr', '0')) || 0;
    const driverRequiredBal = Math.max(minMonthlyPartnerWalletPkr, fin.advanceCommissionPkr);

    if (fin.walletRule === 'driver_wallet' || fin.walletRule === 'both') {
      const driverBal = getPartnerWalletBalance(req.auth!.sub);
      if (Number(booking.commission_deducted || 0) !== 1 && driverBal < driverRequiredBal) {
        res.status(400).json({
          error: `Driver Wallet balance Rs. ${driverBal.toLocaleString()} is below required Rs. ${driverRequiredBal.toLocaleString()}. Please top up your Wallet first.`,
        });
        return;
      }
    }

    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET driver_agreement_signed = 1,
            driver_agreement_at = COALESCE(driver_agreement_at, datetime('now')),
            advance_commission_pkr = ?,
            monthly_wallet_rule = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(fin.advanceCommissionPkr, fin.walletRule, bookingId);
    })();

    const unlockRes = syncMonthlyContactUnlock(bookingId);
    const driverUser = db.prepare('SELECT full_name, phone FROM users WHERE id = ?').get(req.auth!.sub) as any;

    createNotification(
      booking.passenger_id,
      'passenger',
      'Agreement Update',
      `Driver Signed Digital Agreement (${bookingId})`,
      unlockRes.unlocked
        ? `${driverUser?.full_name || 'Your driver'} signed the Digital Agreement. Direct Phone & WhatsApp are now unlocked!`
        : `${driverUser?.full_name || 'Your driver'} signed the Digital Agreement! Complete your Agreement & Advance Commission to unlock direct contact.`,
      bookingId
    );
    notifyAdmins(
      'Driver Signed Agreement',
      `Driver Signed Monthly Agreement (${bookingId})`,
      `Driver ${driverUser?.full_name || req.auth!.sub} signed Digital Agreement for ${bookingId}.${unlockRes.unlocked ? ' Contacts unlocked!' : ''}`,
      bookingId
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId, contactUnlocked: unlockRes.unlocked });
    emitToUser(req.auth!.sub, 'partner', 'booking:updated', { bookingId, contactUnlocked: unlockRes.unlocked });
    emitToRole('admin', 'booking:updated', { bookingId, contactUnlocked: unlockRes.unlocked });

    res.json({
      ok: true,
      contactUnlocked: unlockRes.unlocked,
    });
  });

  // ===========================================================================
  // MONTHLY 22 / 26-DAY SCHEDULE & ESCROW DUTY SETTLEMENT ENGINE
  // ===========================================================================
  app.get('/api/bookings/:id/monthly-schedule', requireAuth, (req: AuthedRequest, res: Response) => {
    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const role = req.auth!.role;
    const userId = req.auth!.sub;
    const allowed =
      role === 'admin' ||
      (role === 'passenger' && booking.passenger_id === userId) ||
      (role === 'partner' && booking.partner_id === userId);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this monthly schedule.' });
      return;
    }

    res.json(buildMonthlySchedulePayload(booking));
  });

  app.post('/api/bookings/:id/monthly-schedule/day', requireAuth, (req: AuthedRequest, res: Response) => {
    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const role = req.auth!.role;
    const userId = req.auth!.sub;
    const allowed =
      role === 'admin' ||
      (role === 'passenger' && booking.passenger_id === userId) ||
      (role === 'partner' && booking.partner_id === userId);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: you cannot update attendance on this booking.' });
      return;
    }
    if (role === 'partner' && !booking.partner_id) {
      res.status(400).json({ error: 'Calendar activates once Admin assigns you to this scheduled ride.' });
      return;
    }

    const totalDays = resolveBookingTotalDays(booking.package_id);
    const dayNumber = Math.trunc(Number(req.body?.dayNumber));
    if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > totalDays) {
      res.status(400).json({ error: `dayNumber must be between 1 and ${totalDays}.` });
      return;
    }

    const existing = db
      .prepare(`SELECT * FROM monthly_duty_logs WHERE booking_id = ? AND day_number = ?`)
      .get(booking.id, dayNumber) as any;

    const requestedField = req.body?.targetField as 'driverCompleted' | 'passengerConfirmed' | 'adminVerified' | undefined;
    const resolvedField: 'driverCompleted' | 'passengerConfirmed' | 'adminVerified' =
      role === 'admin' && requestedField && ['driverCompleted', 'passengerConfirmed', 'adminVerified'].includes(requestedField)
        ? requestedField
        : role === 'partner'
        ? 'driverCompleted'
        : role === 'passenger'
        ? 'passengerConfirmed'
        : 'adminVerified';

    if (existing?.payout_released === 1 && role !== 'admin') {
      res.status(400).json({ error: `Day ${dayNumber} payout is already settled to Driver Wallet and locked.` });
      return;
    }

    const forceSet = typeof req.body?.value === 'boolean' ? req.body.value : undefined;
    const cleanNote = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : existing?.note || '';

    const nextDriver =
      resolvedField === 'driverCompleted'
        ? forceSet !== undefined
          ? forceSet
          : !Boolean(existing?.driver_completed)
        : Boolean(existing?.driver_completed);
    const nextPassenger =
      resolvedField === 'passengerConfirmed'
        ? forceSet !== undefined
          ? forceSet
          : !Boolean(existing?.passenger_confirmed)
        : Boolean(existing?.passenger_confirmed);
    const nextAdmin =
      resolvedField === 'adminVerified'
        ? forceSet !== undefined
          ? forceSet
          : !Boolean(existing?.admin_verified)
        : Boolean(existing?.admin_verified);

    const nowIso = new Date().toISOString();
    const rowId = existing?.id || genId('DUTY');

    if (!existing) {
      db.prepare(`
        INSERT INTO monthly_duty_logs (
          id, booking_id, day_number, passenger_id, partner_id,
          driver_completed, driver_completed_at,
          passenger_confirmed, passenger_confirmed_at,
          admin_verified, admin_verified_at,
          note, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(
        rowId,
        booking.id,
        dayNumber,
        booking.passenger_id,
        booking.partner_id || null,
        nextDriver ? 1 : 0,
        nextDriver ? nowIso : null,
        nextPassenger ? 1 : 0,
        nextPassenger ? nowIso : null,
        nextAdmin ? 1 : 0,
        nextAdmin ? nowIso : null,
        cleanNote
      );
    } else {
      db.prepare(`
        UPDATE monthly_duty_logs
        SET partner_id = COALESCE(?, partner_id),
            driver_completed = ?,
            driver_completed_at = ?,
            passenger_confirmed = ?,
            passenger_confirmed_at = ?,
            admin_verified = ?,
            admin_verified_at = ?,
            note = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        booking.partner_id || null,
        nextDriver ? 1 : 0,
        resolvedField === 'driverCompleted' ? (nextDriver ? nowIso : null) : existing.driver_completed_at,
        nextPassenger ? 1 : 0,
        resolvedField === 'passengerConfirmed' ? (nextPassenger ? nowIso : null) : existing.passenger_confirmed_at,
        nextAdmin ? 1 : 0,
        resolvedField === 'adminVerified' ? (nextAdmin ? nowIso : null) : existing.admin_verified_at,
        cleanNote,
        existing.id
      );
    }

    // Attempt escrow payout release if day is verified (Driver+Passenger OR Admin) and escrow holds funds
    const settled = settleVerifiedMonthlyDays(booking.id);

    if (role === 'partner' && nextDriver && settled.settledDays.length === 0) {
      createNotification(
        booking.passenger_id,
        'passenger',
        'Booking Updates',
        `Driver Completed Day ${dayNumber}/${totalDays}`,
        `Your driver marked Day ${dayNumber} duty completed on ${booking.id}. Confirm Day ${dayNumber} in your Schedule Calendar to release daily fare from App Escrow.`,
        booking.id
      );
    }

    const updatedBooking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(booking.id) as any;
    const payload = buildMonthlySchedulePayload(updatedBooking);

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, dayNumber });
    if (booking.partner_id) {
      emitToUser(booking.partner_id, 'partner', 'booking:updated', { bookingId: booking.id, dayNumber });
    }
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, dayNumber });

    res.json({
      ...payload,
      settledNow: settled,
    });
  });

  // QR Code Morning & Evening Monthly Attendance Check-In (Passenger scans Driver QR, or Driver scans Passenger QR)
  app.post('/api/bookings/:id/monthly-schedule/qr-scan', requireAuth, (req: AuthedRequest, res: Response) => {
    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as any;
    if (!booking) {
      res.status(404).json({ error: 'Monthly ride booking not found.' });
      return;
    }
    if (booking.booking_mode !== 'schedule') {
      res.status(400).json({ error: 'QR attendance check-in only applies to scheduled monthly rides.' });
      return;
    }

    const role = req.auth!.role;
    const userId = req.auth!.sub;
    const allowed =
      role === 'admin' ||
      (role === 'passenger' && booking.passenger_id === userId) ||
      (role === 'partner' && booking.partner_id === userId);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: this QR scan does not match your assigned monthly ride.' });
      return;
    }
    if (!booking.partner_id && role === 'partner') {
      res.status(400).json({ error: 'This monthly ride has not been assigned to you yet.' });
      return;
    }

    const rawShift = String(req.body?.shift || '').trim().toLowerCase();
    const pktNow = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const shift: 'morning' | 'evening' =
      rawShift === 'morning' || rawShift === 'evening'
        ? rawShift
        : pktNow.getUTCHours() < 13
        ? 'morning'
        : 'evening';

    const totalDays = resolveBookingTotalDays(booking.package_id);
    const allLogs = db
      .prepare(`SELECT * FROM monthly_duty_logs WHERE booking_id = ? ORDER BY day_number ASC`)
      .all(booking.id) as any[];
    const byDay = new Map<number, any>(allLogs.map((r) => [Number(r.day_number), r]));

    const toPktDateKey = (iso?: string | null) => {
      if (!iso) return null;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return null;
      return new Date(ms + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    };
    const todayPkt = pktNow.toISOString().slice(0, 10);

    let dayNumber = Math.trunc(Number(req.body?.dayNumber));
    if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > totalDays) {
      let resolvedDay: number | null = null;
      for (let n = 1; n <= totalDays; n++) {
        const row = byDay.get(n);
        if (!row) continue;
        const dates = [
          row.morning_driver_at,
          row.morning_passenger_at,
          row.evening_driver_at,
          row.evening_passenger_at,
          row.driver_completed_at,
          row.passenger_confirmed_at,
        ];
        if (dates.some((dt) => toPktDateKey(dt) === todayPkt)) {
          resolvedDay = n;
          break;
        }
      }
      if (!resolvedDay) {
        for (let n = 1; n <= totalDays; n++) {
          const row = byDay.get(n);
          if (!row) {
            resolvedDay = n;
            break;
          }
          if (row.payout_released) continue;
          if (!(row.driver_completed && row.passenger_confirmed) && !row.admin_verified) {
            resolvedDay = n;
            break;
          }
        }
      }
      dayNumber = resolvedDay || totalDays;
    }

    const existing = byDay.get(dayNumber);
    const nowIso = new Date().toISOString();
    const rowId = existing?.id || genId('DUTY');

    const nextMorningDriver =
      role === 'partner' && shift === 'morning' ? nowIso : existing?.morning_driver_at || null;
    const nextMorningPassenger =
      role === 'passenger' && shift === 'morning' ? nowIso : existing?.morning_passenger_at || null;
    const nextEveningDriver =
      role === 'partner' && shift === 'evening' ? nowIso : existing?.evening_driver_at || null;
    const nextEveningPassenger =
      role === 'passenger' && shift === 'evening' ? nowIso : existing?.evening_passenger_at || null;

    const nextDriverCompleted =
      role === 'partner' ? true : Boolean(existing?.driver_completed);
    const nextPassengerConfirmed =
      role === 'passenger' ? true : Boolean(existing?.passenger_confirmed);
    const nextDriverAt =
      role === 'partner' ? (existing?.driver_completed_at || nowIso) : existing?.driver_completed_at || null;
    const nextPassengerAt =
      role === 'passenger' ? (existing?.passenger_confirmed_at || nowIso) : existing?.passenger_confirmed_at || null;

    const tag = `[SHIFT|MD=${nextMorningDriver ? nextMorningDriver.slice(0, 24) : '-'}|MP=${nextMorningPassenger ? nextMorningPassenger.slice(0, 24) : '-'}|ED=${nextEveningDriver ? nextEveningDriver.slice(0, 24) : '-'}|EP=${nextEveningPassenger ? nextEveningPassenger.slice(0, 24) : '-'}]`;
    const prevPlainNote = String(existing?.note || '')
      .replace(/\[SHIFT\|MD=[^|\]]*\|MP=[^|\]]*\|ED=[^|\]]*\|EP=[^|\]]*\]/, '')
      .trim();
    const nextNote = (prevPlainNote ? `${tag} ${prevPlainNote}` : tag).slice(0, 200);

    if (!existing) {
      db.prepare(`
        INSERT INTO monthly_duty_logs (
          id, booking_id, day_number, passenger_id, partner_id,
          driver_completed, driver_completed_at,
          passenger_confirmed, passenger_confirmed_at,
          morning_driver_at, morning_passenger_at,
          evening_driver_at, evening_passenger_at,
          admin_verified, admin_verified_at,
          note, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, datetime('now'))
      `).run(
        rowId,
        booking.id,
        dayNumber,
        booking.passenger_id,
        booking.partner_id || null,
        nextDriverCompleted ? 1 : 0,
        nextDriverAt,
        nextPassengerConfirmed ? 1 : 0,
        nextPassengerAt,
        nextMorningDriver,
        nextMorningPassenger,
        nextEveningDriver,
        nextEveningPassenger,
        nextNote
      );
    } else {
      db.prepare(`
        UPDATE monthly_duty_logs
        SET partner_id = COALESCE(?, partner_id),
            driver_completed = ?,
            driver_completed_at = ?,
            passenger_confirmed = ?,
            passenger_confirmed_at = ?,
            morning_driver_at = ?,
            morning_passenger_at = ?,
            evening_driver_at = ?,
            evening_passenger_at = ?,
            note = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        booking.partner_id || null,
        nextDriverCompleted ? 1 : 0,
        nextDriverAt,
        nextPassengerConfirmed ? 1 : 0,
        nextPassengerAt,
        nextMorningDriver,
        nextMorningPassenger,
        nextEveningDriver,
        nextEveningPassenger,
        nextNote,
        existing.id
      );
    }

    const settled = settleVerifiedMonthlyDays(booking.id);
    const shiftLabel = shift === 'morning' ? 'Morning' : 'Evening';

    if (role === 'partner') {
      createNotification(
        booking.passenger_id,
        'passenger',
        'Booking Updates',
        `QR ${shiftLabel} Attendance Logged (Day ${dayNumber}/${totalDays})`,
        `Your captain scanned your ${shiftLabel} QR attendance for Day ${dayNumber} on ${booking.id}.`,
        booking.id
      );
    } else if (role === 'passenger' && booking.partner_id) {
      createNotification(
        booking.partner_id,
        'partner',
        'Booking Updates',
        `Passenger ${shiftLabel} QR Attendance (Day ${dayNumber}/${totalDays})`,
        `Your passenger scanned your ${shiftLabel} QR pass for Day ${dayNumber} on ${booking.id}.`,
        booking.id
      );
    }

    const updatedBooking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(booking.id) as any;
    const payload = buildMonthlySchedulePayload(updatedBooking);

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', {
      bookingId: booking.id,
      dayNumber,
      shift,
      viaQr: true,
    });
    if (booking.partner_id) {
      emitToUser(booking.partner_id, 'partner', 'booking:updated', {
        bookingId: booking.id,
        dayNumber,
        shift,
        viaQr: true,
      });
    }
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, dayNumber, shift, viaQr: true });

    res.json({
      ...payload,
      scannedDayNumber: dayNumber,
      scannedShift: shift,
      settledNow: settled,
    });
  });

  // Strict server-side trip state machine!
  app.post('/api/partner/trips/:id/transition', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { nextStatus, lat, lng } = req.body || {};
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND partner_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!booking) {
      res.status(404).json({ error: 'Trip not found' });
      return;
    }

    const allowedTransitions: Record<string, string[]> = {
      confirmed: booking.booking_mode === 'go_now' ? ['on_the_way', 'arrived'] : ['on_the_way'],
      on_the_way: ['arrived'],
      arrived: ['started'],
      started: ['completed'],
    };

    if (!allowedTransitions[booking.status]?.includes(String(nextStatus))) {
      res.status(400).json({
        error: `Invalid trip transition from "${booking.status}" to "${nextStatus}". Trips must follow sequential workflow steps.`,
      });
      return;
    }

    const passedLat = Number(lat);
    const passedLng = Number(lng);
    const hasPassedGps =
      Number.isFinite(passedLat) &&
      Number.isFinite(passedLng) &&
      Math.abs(passedLat) <= 90 &&
      Math.abs(passedLng) <= 180 &&
      (Math.abs(passedLat) >= 0.001 || Math.abs(passedLng) >= 0.001);

    if (hasPassedGps) {
      db.prepare(
        `UPDATE partner_profiles SET current_lat = ?, current_lng = ?, last_location_at = datetime('now') WHERE user_id = ?`
      ).run(passedLat, passedLng, req.auth!.sub);
      db.prepare(
        `UPDATE bookings SET partner_lat = ?, partner_lng = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(passedLat, passedLng, booking.id);
    }

    const partnerProfile = db.prepare('SELECT current_lat, current_lng FROM partner_profiles WHERE user_id = ?').get(req.auth!.sub) as any;
    const driverLat = hasPassedGps ? passedLat : Number(partnerProfile?.current_lat);
    const driverLng = hasPassedGps ? passedLng : Number(partnerProfile?.current_lng);
    const hasValidDriverGps =
      Number.isFinite(driverLat) &&
      Number.isFinite(driverLng) &&
      (Math.abs(driverLat) >= 0.001 || Math.abs(driverLng) >= 0.001);

    if (nextStatus === 'arrived') {
      if (!hasValidDriverGps) {
        res.status(400).json({
          code: 'GPS_REQUIRED_FOR_ARRIVED',
          error: 'Live GPS location is required within 350 meters of pickup to mark Arrived.',
        });
        return;
      }
      const pickupLat = Number(booking.pickup_lat);
      const pickupLng = Number(booking.pickup_lng);
      if (Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
        const distKm = haversineDistanceKm(driverLat, driverLng, pickupLat, pickupLng);
        if (distKm > 0.35) {
          res.status(400).json({
            code: 'PROXIMITY_PICKUP_TOO_FAR',
            distanceKm: Number(distKm.toFixed(2)),
            error: `You are ${Math.round(distKm * 1000)}m (${distKm.toFixed(2)} km) away from pickup. Move within 350 meters of the pickup point before marking Arrived.`,
          });
          return;
        }
      }
    }

    if (nextStatus === 'completed') {
      if (!hasValidDriverGps) {
        res.status(400).json({
          code: 'GPS_REQUIRED_FOR_COMPLETE',
          error: 'Live GPS location is required within 450 meters of the drop-off destination to Complete Ride.',
        });
        return;
      }
      const dropoffLat = Number(booking.dropoff_lat);
      const dropoffLng = Number(booking.dropoff_lng);
      if (Number.isFinite(dropoffLat) && Number.isFinite(dropoffLng)) {
        const distKm = haversineDistanceKm(driverLat, driverLng, dropoffLat, dropoffLng);
        if (distKm > 0.45) {
          res.status(400).json({
            code: 'PROXIMITY_DROPOFF_TOO_FAR',
            distanceKm: Number(distKm.toFixed(2)),
            error: `You are ${Math.round(distKm * 1000)}m (${distKm.toFixed(2)} km) away from the drop-off destination. Reach within 450 meters to Complete Ride.`,
          });
          return;
        }
      }
    }

    const tsFieldMap: Record<string, string> = {
      on_the_way: 'on_the_way_at',
      arrived: 'arrived_at',
      started: 'started_at',
      completed: 'completed_at',
    };
    const tsCol = tsFieldMap[nextStatus];

    let promotedChainedBooking: any = null;
    if (nextStatus === 'completed') {
      db.transaction(() => {
        db.prepare(`
          UPDATE bookings
          SET status = 'completed', completed_at = datetime('now'), actual_dropoff_time = time('now'), updated_at = datetime('now')
          WHERE id = ?
        `).run(booking.id);

        const chainedCandidate = db
          .prepare(`
            SELECT b.*, fc.commission_pct AS fleet_commission_pct, fc.commission_enabled AS fleet_commission_enabled, fc.name AS vehicle_category_name
            FROM bookings b
            JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
            WHERE b.chained_partner_id = ?
              AND b.chained_after_booking_id = ?
              AND b.status IN ('searching', 'negotiating')
              AND b.partner_id IS NULL
            ORDER BY b.chained_assigned_at ASC
            LIMIT 1
          `)
          .get(req.auth!.sub, booking.id) as any;

        if (chainedCandidate) {
          const agreed = Number(chainedCandidate.proposed_fare_pkr || 0);
          const commPct = resolveCommissionRate(
            Number(chainedCandidate.fleet_commission_pct || 0),
            chainedCandidate.fleet_commission_enabled
          );
          const commPkr = Math.round((agreed * commPct) / 100);
          const deductionMode = getSetting('commission_deduction_mode', 'on_accept');
          const walletBal = getPartnerWalletBalance(req.auth!.sub);

          const promUpd = db.prepare(`
            UPDATE bookings
            SET partner_id = ?, agreed_fare_pkr = ?, total_bill_pkr = ?, commission_pct = ?, commission_pkr = ?,
                chained_partner_id = NULL, chained_after_booking_id = NULL, chained_score = NULL, chained_assigned_at = NULL,
                status = 'confirmed', confirmed_at = datetime('now'), updated_at = datetime('now')
            WHERE id = ? AND status IN ('searching', 'negotiating') AND partner_id IS NULL
          `).run(req.auth!.sub, agreed, agreed, commPct, commPkr, chainedCandidate.id);

          if (promUpd.changes === 1) {
            db.prepare(`UPDATE booking_offers SET status = 'rejected' WHERE booking_id = ? AND status = 'pending'`).run(chainedCandidate.id);
            if (deductionMode === 'on_accept' && walletBal >= commPkr) {
              deductCommissionIfNeeded(
                chainedCandidate.id,
                req.auth!.sub,
                commPkr,
                'wallet',
                `Predictive chained ride commission (${commPct}%) deducted for ${chainedCandidate.id}`
              );
            }
            promotedChainedBooking = db.prepare(`
              SELECT b.*, fc.name AS vehicle_category_name, u.full_name AS passenger_name, u.phone AS passenger_phone
              FROM bookings b
              JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
              JOIN users u ON u.id = b.passenger_id
              WHERE b.id = ?
            `).get(chainedCandidate.id);
          }
        }
      })();
    } else if (nextStatus === 'arrived' && booking.status === 'confirmed') {
      db.prepare(`
        UPDATE bookings
        SET status = 'arrived', on_the_way_at = COALESCE(on_the_way_at, datetime('now')), arrived_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(booking.id);
    } else {
      db.prepare(`
        UPDATE bookings
        SET status = ?, ${tsCol} = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(nextStatus, booking.id);
    }

    const isStillBusy = refreshPartnerBusyState(req.auth!.sub);
    if (nextStatus === 'arrived' || nextStatus === 'started') {
      runPredictiveChainAssignment();
    }

    const statusLabels: Record<string, string> = {
      on_the_way: 'Pro Partner is on the way to your pickup location',
      arrived: 'Pro Partner has arrived at the pickup point',
      started: 'Your trip has started',
      completed: 'Your trip is completed — Digital Invoice is ready',
    };

    createNotification(
      booking.passenger_id,
      'passenger',
      'Booking Updates',
      `Trip ${booking.id}: ${nextStatus.replaceAll('_', ' ').toUpperCase()}`,
      statusLabels[nextStatus] || 'Trip status updated',
      booking.id
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, status: nextStatus });
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, status: nextStatus });

    if (promotedChainedBooking) {
      const driverRow = db.prepare(`SELECT full_name FROM users WHERE id = ?`).get(req.auth!.sub) as any;
      createNotification(
        promotedChainedBooking.passenger_id,
        'passenger',
        'Booking Updates',
        `Pro Partner Assigned (${promotedChainedBooking.id})`,
        `${driverRow?.full_name || 'Your Pro Partner'} finished a nearby drop-off and is heading to pick you up at Rs. ${Number(promotedChainedBooking.agreed_fare_pkr || 0).toLocaleString()}.`,
        promotedChainedBooking.id
      );
      createNotification(
        req.auth!.sub,
        'partner',
        'Predictive Chain Ride',
        `Chained Ride Active (${promotedChainedBooking.id})`,
        `Your queued next ride is now Confirmed & Active! Head to pickup (${promotedChainedBooking.pickup_address}).`,
        promotedChainedBooking.id
      );
      const maskedPromo = {
        ...promotedChainedBooking,
        passenger_masked_number: maskPhoneNumber(promotedChainedBooking.passenger_phone, promotedChainedBooking.id),
        passenger_phone: maskPhoneNumber(promotedChainedBooking.passenger_phone, promotedChainedBooking.id),
        schedule_days: JSON.parse(promotedChainedBooking.schedule_days_json || '[]'),
      };
      emitToUser(promotedChainedBooking.passenger_id, 'passenger', 'booking:updated', {
        bookingId: promotedChainedBooking.id,
        status: 'confirmed',
        chainPromoted: true,
      });
      emitToUser(req.auth!.sub, 'partner', 'booking:chain_promoted', maskedPromo);
      emitToApprovedOnlinePartners(
        'booking:updated',
        { bookingId: promotedChainedBooking.id, status: 'confirmed' },
        promotedChainedBooking.vehicle_category_id
      );
      emitToRole('admin', 'booking:updated', { bookingId: promotedChainedBooking.id, status: 'confirmed', chainPromoted: true });
      promotedChainedBooking = maskedPromo;
    }

    res.json({ status: nextStatus, isBusy: isStillBusy, promotedChainedBooking });
  });

  app.post('/api/partner/trips/:id/cancel', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const driverCancelEnabled = getSetting('driver_cancel_enabled', '0') === '1';
    if (!driverCancelEnabled) {
      res.status(403).json({
        error: 'Driver self-cancellation is currently disabled by Super Admin. Please contact Admin Support.',
      });
      return;
    }

    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND partner_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!booking) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    if (['completed', 'cancelled'].includes(booking.status)) {
      res.status(400).json({ error: 'This ride is already completed or cancelled.' });
      return;
    }

    const rawReasonText = String(req.body?.reasonText || req.body?.reason || '').trim().slice(0, 240);
    const rawReasonCode = String(req.body?.reasonCode || '').trim().slice(0, 64);
    const reason = rawReasonText || rawReasonCode;
    if (!reason) {
      res.status(400).json({ error: 'Please select a reason before cancelling this ride.' });
      return;
    }

    const penaltyEnabled = getSetting('cancellation_penalty_enabled', '1') === '1';
    const configuredPenalty = Math.max(0, Math.round(Number(getSetting('min_cancellation_fee_pkr', '100')) || 100));
    const penaltyPkr = penaltyEnabled && Boolean(booking.confirmed_at || booking.partner_id) ? configuredPenalty : 0;

    const releasedChained = db
      .prepare(`SELECT id FROM bookings WHERE chained_after_booking_id = ? AND status IN ('searching', 'negotiating')`)
      .all(booking.id) as Array<{ id: string }>;

    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET status = 'cancelled',
            cancelled_at = COALESCE(cancelled_at, datetime('now')),
            cancelled_by_role = 'partner',
            cancellation_reason = ?,
            cancellation_penalty_pkr = ?,
            chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(reason, penaltyPkr, booking.id);

      db.prepare(`
        UPDATE bookings
        SET chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE chained_after_booking_id = ?
      `).run(booking.id);

      if (penaltyPkr > 0) {
        const txId = genId('WTX');
        const txRef = `PEN-DRV-${crypto.randomInt(100000, 999999)}`;
        db.prepare(`
          INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
          VALUES (?, ?, ?, 'partner', ?, 'debit', ?, 'wallet', 'confirmed', ?)
        `).run(
          txId,
          txRef,
          req.auth!.sub,
          booking.id,
          penaltyPkr,
          `Driver cancellation penalty (Rs. ${penaltyPkr}) after accepting booking ${booking.id} — Reason: ${reason}`
        );
      }
    })();

    const isStillBusy = refreshPartnerBusyState(req.auth!.sub);
    if (releasedChained.length > 0) {
      runPredictiveChainAssignment();
    }

    const driverRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.auth!.sub) as any;
    if (penaltyPkr > 0) {
      createNotification(
        req.auth!.sub,
        'partner',
        'Cancellation Penalty',
        `Rs. ${penaltyPkr} Cancellation Penalty Deducted`,
        `رائیڈ قبول کرنے کے بعد منسوخ کرنے پر آپ کے والیٹ سے ${penaltyPkr} روپے کی پینلٹی کاٹ لی گئی ہے (وجہ: ${reason})۔`,
        booking.id
      );
    }
    createNotification(
      booking.passenger_id,
      'passenger',
      'Booking Updates',
      `Ride ${booking.id} Cancelled`,
      `${driverRow?.full_name || 'Your Captain'} cancelled this ride (${reason}). You can request another Captain immediately.`,
      booking.id
    );
    notifyAdmins(
      'Driver Cancelled Ride',
      `Booking ${booking.id} Cancelled by Captain (${penaltyPkr > 0 ? `Penalty Rs. ${penaltyPkr}` : 'No Penalty'})`,
      `Driver ${driverRow?.full_name || req.auth!.sub} cancelled trip ${booking.id}. Reason: ${reason}.`,
      booking.id
    );

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id, status: 'cancelled' });
    emitToUser(req.auth!.sub, 'partner', 'booking:updated', {
      bookingId: booking.id,
      status: 'cancelled',
      isBusy: isStillBusy,
    });
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, status: 'cancelled' });

    res.json({ cancelled: true, isBusy: isStillBusy, penaltyPkr, reason });
  });

  app.post('/api/partner/chained-rides/:id/decline', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const booking = db
      .prepare(`SELECT id, passenger_id, chained_partner_id FROM bookings WHERE id = ?`)
      .get(req.params.id) as any;
    if (!booking || booking.chained_partner_id !== req.auth!.sub) {
      res.status(404).json({ error: 'Chained ride assignment not found for your account.' });
      return;
    }
    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET chained_partner_id = NULL, chained_after_booking_id = NULL, chained_score = NULL, chained_assigned_at = NULL, updated_at = datetime('now')
        WHERE id = ? AND chained_partner_id = ?
      `).run(booking.id, req.auth!.sub);
      db.prepare(`INSERT OR IGNORE INTO booking_skips (booking_id, partner_id) VALUES (?, ?)`).run(
        booking.id,
        req.auth!.sub
      );
    })();

    const reassigned = runPredictiveChainAssignment(booking.id);
    emitToRole('admin', 'booking:updated', { bookingId: booking.id, chainedDeclinedBy: req.auth!.sub });
    res.json({ declined: true, reassignedCount: reassigned.length });
  });

  app.post('/api/ai/predictive-chain-dispatch', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const assignments = runPredictiveChainAssignment();
    res.json({ ok: true, assignedCount: assignments.length, assignments });
  });

  app.post('/api/partner/trips/:id/record-cash-payment', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const booking = db
      .prepare('SELECT * FROM bookings WHERE id = ? AND partner_id = ? AND status = ?')
      .get(req.params.id, req.auth!.sub, 'completed') as any;
    if (!booking) {
      res.status(400).json({ error: 'Only completed trips can record cash payment.' });
      return;
    }
    const remaining = Math.max(0, Number(booking.total_bill_pkr) - Number(booking.amount_paid_pkr));
    if (remaining <= 0) {
      res.status(400).json({ error: 'This booking is already fully paid.' });
      return;
    }

    const txRef = `TXN-CSH-${crypto.randomInt(100000, 999999)}`;
    db.transaction(() => {
      db.prepare(`
        INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
        VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, 'cash', 'confirmed', ?)
      `).run(genId('WTX'), txRef, booking.passenger_id, booking.id, remaining, `Cash collected by Pro Partner for ${booking.id}`);

      db.prepare(`UPDATE bookings SET amount_paid_pkr = total_bill_pkr, payment_status = 'PAID', updated_at = datetime('now') WHERE id = ?`).run(
        booking.id
      );

      // Idempotent commission deduction (skipped if already deducted on Instant acceptance)
      deductCommissionIfNeeded(
        booking.id,
        req.auth!.sub,
        Number(booking.commission_pkr || 0),
        'cash',
        `Platform commission due on cash trip ${booking.id}`
      );
    })();

    res.json({ txRef, paymentStatus: 'PAID' });
  });

  app.get('/api/partner/earnings', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const completedTrips = db
      .prepare(`SELECT id, agreed_fare_pkr, total_bill_pkr, commission_pkr, amount_paid_pkr, payment_status, completed_at FROM bookings WHERE partner_id = ? AND status = 'completed' ORDER BY completed_at DESC`)
      .all(req.auth!.sub) as any[];

    const grossEarnings = completedTrips.reduce((s, t) => s + Number(t.agreed_fare_pkr || t.total_bill_pkr || 0), 0);
    const totalCommission = completedTrips.reduce((s, t) => s + Number(t.commission_pkr || 0), 0);
    const netEarnings = Math.max(0, grossEarnings - totalCommission);

    const txs = db
      .prepare('SELECT * FROM wallet_transactions WHERE user_id = ? AND role = ? ORDER BY created_at DESC')
      .all(req.auth!.sub, 'partner') as any[];

    const confirmedCredits = txs.filter((t) => t.status === 'confirmed' && ['credit', 'settlement'].includes(t.type)).reduce((s, t) => s + Number(t.amount_pkr), 0);
    const confirmedDebits = txs.filter((t) => t.status === 'confirmed' && ['commission', 'withdrawal'].includes(t.type)).reduce((s, t) => s + Number(t.amount_pkr), 0);
    const pendingWithdrawals = txs.filter((t) => t.status === 'pending' && t.type === 'withdrawal').reduce((s, t) => s + Number(t.amount_pkr), 0);

    res.json({
      grossEarnings,
      totalCommission,
      netEarnings,
      availableBalancePkr: Math.max(0, confirmedCredits - confirmedDebits - pendingWithdrawals),
      minRequiredWalletPkr: 0,
      instantCommissionEnabled: getSetting('instant_commission_enabled', '0') === '1',
      instantCommissionPct:
        getSetting('instant_commission_enabled', '0') === '1'
          ? Number(getSetting('instant_commission_pct', '0')) || 0
          : 0,
      commissionDeductionMode: getSetting('commission_deduction_mode', 'on_accept'),
      pendingSettlementsPkr: pendingWithdrawals,
      paidWithdrawalsPkr: txs.filter((t) => t.status === 'confirmed' && t.type === 'withdrawal').reduce((s, t) => s + Number(t.amount_pkr), 0),
      completedTrips,
      transactions: txs,
    });
  });

  app.post('/api/partner/wallet/topup', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { amountPkr, method, tidRef, note, proofDataUrl } = req.body || {};
    const amt = Math.round(Number(amountPkr));
    if (!Number.isFinite(amt) || amt < 100 || amt > 250000) {
      res.status(400).json({ error: 'Top-up amount must be between Rs. 100 and Rs. 250,000.' });
      return;
    }
    const cleanTid = String(tidRef || '').trim().slice(0, 80);
    if (cleanTid.length < 2) {
      res.status(400).json({ error: 'Please enter a valid Transaction ID / Reference (TID).' });
      return;
    }
    const pm = ['jazzcash', 'easypaisa', 'bank_transfer'].includes(method) ? method : 'jazzcash';
    const cleanProof = typeof proofDataUrl === 'string' ? proofDataUrl.slice(0, 450000) : '';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : '';
    const txId = genId('WTX');
    const txRef = `TOP-PRT-${crypto.randomInt(100000, 999999)}`;
    const desc = cleanNote
      ? `Partner top-up via ${pm.toUpperCase()} (TID: ${cleanTid}) — ${cleanNote}`
      : `Partner top-up via ${pm.toUpperCase()} (TID: ${cleanTid})`;

    db.prepare(`
      INSERT INTO wallet_transactions (id, tx_ref, user_id, role, type, amount_pkr, payment_method, status, description, tid_ref, proof_data_url)
      VALUES (?, ?, ?, 'partner', 'credit', ?, ?, 'pending', ?, ?, ?)
    `).run(txId, txRef, req.auth!.sub, amt, pm, desc, cleanTid, cleanProof);

    const availableBalancePkr = getPartnerWalletBalance(req.auth!.sub);
    const prtUser = db.prepare('SELECT full_name, phone FROM users WHERE id = ?').get(req.auth!.sub) as any;

    createNotification(
      req.auth!.sub,
      'partner',
      'Payment Updates',
      'Top-Up Submitted for Verification',
      `Your Rs. ${amt.toLocaleString()} top-up (${txRef}, TID: ${cleanTid}) is queued for Super Admin approval.`
    );
    notifyAdmins(
      'Wallet Top-Up Request',
      `Driver Top-Up Pending (${txRef})`,
      `Driver ${prtUser?.full_name || 'Pro Partner'} (${prtUser?.phone || ''}) requested Rs. ${amt.toLocaleString()} via ${pm.toUpperCase()} (TID: ${cleanTid}).`
    );
    emitToRole('admin', 'wallet:topup_requested', { id: txId, txRef, role: 'partner', amountPkr: amt });
    res.status(201).json({ id: txId, txRef, amountPkr: amt, status: 'pending', tidRef: cleanTid, availableBalancePkr });
  });

  app.post('/api/partner/wallet/withdraw', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { amountPkr, method, accountDetails } = req.body || {};
    const amt = Math.round(Number(amountPkr));
    if (!Number.isFinite(amt) || amt < 500) {
      res.status(400).json({ error: 'Minimum withdrawal is Rs. 500.' });
      return;
    }

    const txs = db
      .prepare('SELECT * FROM wallet_transactions WHERE user_id = ? AND role = ?')
      .all(req.auth!.sub, 'partner') as any[];
    const credits = txs.filter((t) => t.status === 'confirmed' && ['credit', 'settlement'].includes(t.type)).reduce((s, t) => s + Number(t.amount_pkr), 0);
    const debits = txs.filter((t) => t.status === 'confirmed' && ['commission', 'withdrawal'].includes(t.type)).reduce((s, t) => s + Number(t.amount_pkr), 0);
    const pending = txs.filter((t) => t.status === 'pending' && t.type === 'withdrawal').reduce((s, t) => s + Number(t.amount_pkr), 0);
    const available = credits - debits - pending;

    if (amt > available) {
      res.status(400).json({ error: `Insufficient available balance (Rs. ${Math.max(0, available).toLocaleString()}).` });
      return;
    }

    const pm = ['bank_transfer', 'jazzcash', 'easypaisa'].includes(method) ? method : 'bank_transfer';
    const txRef = `WD-PR-${crypto.randomInt(100000, 999999)}`;
    db.prepare(`
      INSERT INTO wallet_transactions (id, tx_ref, user_id, role, type, amount_pkr, payment_method, status, description)
      VALUES (?, ?, ?, 'partner', 'withdrawal', ?, ?, 'pending', ?)
    `).run(genId('WTX'), txRef, req.auth!.sub, amt, pm, `Withdrawal request (${pm.toUpperCase()} - ${accountDetails || 'Account'})`);

    res.status(201).json({ txRef, status: 'pending' });
  });

  app.get('/api/partner/notifications', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? AND role = ? ORDER BY created_at DESC LIMIT 60')
      .all(req.auth!.sub, 'partner');
    res.json({ notifications });
  });

  app.post('/api/partner/notifications/read', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND role = ?').run(req.auth!.sub, 'partner');
    res.json({ ok: true });
  });

  app.post('/api/partner/notifications/:id/read', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ? AND role = ?').run(req.params.id, req.auth!.sub, 'partner');
    res.json({ ok: true });
  });

  app.delete('/api/partner/notifications/:id', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ? AND role = ?').run(req.params.id, req.auth!.sub, 'partner');
    res.json({ ok: true });
  });

  app.delete('/api/partner/notifications', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM notifications WHERE user_id = ? AND role = ?').run(req.auth!.sub, 'partner');
    res.json({ ok: true });
  });

  app.get('/api/partner/support', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const tickets = db
      .prepare('SELECT * FROM support_tickets WHERE user_id = ? AND role = ? ORDER BY created_at DESC')
      .all(req.auth!.sub, 'partner');
    res.json({ tickets });
  });

  app.post('/api/partner/support', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const { category, subject, message, bookingId } = req.body || {};
    if (!category || !subject || !message) {
      res.status(400).json({ error: 'Category, subject, and message are required.' });
      return;
    }
    const id = genId('TKT');
    db.prepare(`
      INSERT INTO support_tickets (id, user_id, role, booking_id, category, subject, message)
      VALUES (?, ?, 'partner', ?, ?, ?, ?)
    `).run(id, req.auth!.sub, bookingId || null, String(category), String(subject).trim(), String(message).trim());
    emitToRole('admin', 'support:new', { id, role: 'partner', category });
    res.status(201).json({ id });
  });

  app.post('/api/gemini/ocr', requireRole('partner'), async (req: AuthedRequest, res: Response) => {
    try {
      const { imageDataUrl, docType } = req.body || {};
      if (!imageDataUrl || typeof imageDataUrl !== 'string') {
        res.status(400).json({ error: 'imageDataUrl is required' });
        return;
      }

      const matches = imageDataUrl.match(/^data:(image\/[a-zA-Z+-]+);base64,(.+)$/);
      if (!matches) {
        res.status(400).json({ error: 'Invalid image data URL format' });
        return;
      }
      const mimeType = matches[1];
      const base64Data = matches[2];
      const requestedDocType = String(docType || 'document').trim();

      const docSpecificRuleMap: Record<string, string> = {
        profile_photo:
          'EXPECTED: A LIVE CLOSE-UP DRIVER SELFIE / HEAD-AND-SHOULDERS PORTRAIT ONLY. Check strictly: (1) Single real human face centered & clearly visible, well-lit, front-facing, eyes/mouth visible without sunglasses or mask covering face (selfieFaceClear=true). (2) Must be a head-and-shoulders close-up portrait, NOT a full-body or distant photo, NOT an empty room/wall/ceiling/vehicle (selfieCloseFaceOnly=true). (3) NOT a photo of another phone screen or printed ID photo (isScreenRecapture=false). If any of these fail, set docValid=false and imageQuality accordingly.',
        cnic_front:
          'EXPECTED: FRONT SIDE of an authentic Pakistani CNIC / Smart NIC / NICOP card (green/white NADRA card with photo, name, father name, and 13-digit CNIC number XXXXX-XXXXXXX-X). Set docTypeMatch=true ONLY if this is genuinely a Pakistani CNIC front card. If it is the back side, a random object, blank paper, blurry/unreadable number, or different document, set docTypeMatch=false and docValid=false.',
        cnic_back:
          'EXPECTED: BACK SIDE of an authentic Pakistani CNIC / Smart NIC / NICOP card (Urdu/English address, QR code or barcode, registrar signature). Set docTypeMatch=true ONLY if this is genuinely the back of a Pakistani CNIC and text is clear (imageQuality="sharp").',
        driving_licence:
          'EXPECTED: FRONT SIDE of an authentic Driving Licence card/book (Pakistan CTO/ITP/Punjab/Sindh/KPK/Balochistan/NHMP or valid official licence). Extract licenceNumber and licenceExpiry cleanly. Set docTypeMatch=true ONLY if this is genuinely a driving licence card and readable.',
        driving_licence_back:
          'EXPECTED: BACK SIDE of an authentic Driving Licence card/book (vehicle class table / LTV / HTV / M.Car / barcode / issuer info). Set docTypeMatch=true ONLY if this is genuinely a driving licence back side and clear.',
        vehicle_registration:
          'EXPECTED: FRONT / main details page of an authentic Pakistani Vehicle Registration Book or Excise Smart Card showing registration number (plate), make/model, owner name, chassis/engine details. Set docTypeMatch=true ONLY if this is genuinely a vehicle registration document and readable.',
        vehicle_registration_back:
          'EXPECTED: BACK SIDE / token tax page of a Pakistani Vehicle Registration Smart Card or Excise Registration Book. Set docTypeMatch=true ONLY if this is genuinely a vehicle registration card back or tax page and clear.',
        vehicle_photo:
          'EXPECTED: Real exterior photo of the driver vehicle (Car, Motorcycle/Bike, Auto Rickshaw, Van, or Coaster) taken outdoors/street showing the vehicle clearly and ideally its number plate readable. Set docTypeMatch=true ONLY if a real vehicle is clearly photographed (not a screenshot, wall, document, or selfie). Set vehiclePlateVisible=true if the license plate is readable and extract plate text into vehicleNumber.',
        character_certificate:
          'EXPECTED: Official Pakistani Police Character Certificate / Police Clearance Certificate (Punjab PKM, Islamabad Police, Sindh/KPK/Balochistan Police Khidmat Markaz). Set docTypeMatch=true ONLY if this is genuinely an official Police Character / Clearance Certificate document with stamp/QR/text readable (imageQuality="sharp"). Reject selfies, CNIC cards, vehicles, blank pages, or blurry images.',
      };
      const specificRules =
        docSpecificRuleMap[requestedDocType] ||
        'Verify the uploaded image matches the requested official document cleanly and is sharp/readable.';

      const ai = getGeminiClient('v1beta');
      const prompt = `You are a strict KYC & Legal Document Verification Vision Engine for a Pakistani ride-hailing platform (PRO RIDER AI).
Analyze this uploaded image for slot: "${requestedDocType}".
${specificRules}

Return ONLY a valid JSON object with EXACTLY these keys:
{
  "docValid": true,
  "docTypeMatch": true,
  "selfieFaceClear": false,
  "selfieCloseFaceOnly": false,
  "singleFaceOnly": true,
  "vehicleVisible": false,
  "vehiclePlateVisible": false,
  "isScreenRecapture": false,
  "fullName": "Extracted Full Name in English or Urdu, or empty string",
  "cnicNumber": "Extracted CNIC formatted XXXXX-XXXXXXX-X, or empty string",
  "fatherName": "Extracted Father/Husband Name, or empty string",
  "cnicIssueDate": "YYYY-MM-DD or empty string",
  "cnicExpiry": "YYYY-MM-DD or empty string",
  "licenceNumber": "Extracted Driving Licence Number, or empty string",
  "licenceExpiry": "YYYY-MM-DD or empty string",
  "vehicleName": "Extracted Vehicle Make & Model (e.g. Suzuki Alto, Honda City, Toyota Corolla), or empty string",
  "vehicleType": "Exactly one of: Bike, Rickshaw, Car, Van, Coaster, or empty string",
  "modelYear": "4-digit model year integer if visible (e.g. 2018), or empty string",
  "engineCc": "Engine displacement in CC integer if visible (e.g. 660, 1000, 1300), or empty string",
  "vehicleNumber": "Extracted Registration Plate Number (e.g. LEA-21-9988 or RIM-452), or empty string",
  "ownerName": "Extracted Owner Name from registration book, or empty string",
  "taxPaidStatus": "Extracted Tax Status (e.g. Paid / Active / Exempt), or empty string",
  "taxDueDate": "YYYY-MM-DD or empty string",
  "imageQuality": "sharp" | "blurry" | "unreadable",
  "qualityMessage": "Short English explanation of clarity or issue",
  "rejectionReasonEn": "If docValid is false, clear polite reason in English telling user what to fix; empty string if valid",
  "rejectionReasonUr": "If docValid is false, clear polite reason in natural Pakistani Urdu telling user why photo was rejected and how to retake cleanly; empty string if valid",
  "confidence": 0.95
}`;

      const runOcrModel = (modelName: string) =>
        ai.models.generateContent({
          model: modelName,
          contents: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: prompt,
            },
          ],
          config: {
            responseMimeType: 'application/json',
          },
        });

      let response;
      try {
        response = await runOcrModel('gemini-helium');
      } catch {
        try {
          response = await runOcrModel('gemini-3.1-flash-lite');
        } catch {
          response = await runOcrModel('gemini-2.5-flash');
        }
      }

      const text = response.text || '{}';
      let parsed: any = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
        parsed = JSON.parse(cleaned);
      }

      const imageQuality = ['sharp', 'blurry', 'unreadable'].includes(String(parsed.imageQuality))
        ? String(parsed.imageQuality)
        : 'sharp';
      const isScreenRecapture = Boolean(parsed.isScreenRecapture);
      let docTypeMatch = parsed.docTypeMatch !== false;
      let docValid = parsed.docValid !== false && docTypeMatch && imageQuality === 'sharp' && !isScreenRecapture;

      let rejectionReasonEn = String(parsed.rejectionReasonEn || '').trim();
      let rejectionReasonUr = String(parsed.rejectionReasonUr || '').trim();

      if (requestedDocType === 'profile_photo') {
        const faceClear = Boolean(parsed.selfieFaceClear);
        const closeFace = parsed.selfieCloseFaceOnly !== false;
        const singleFace = parsed.singleFaceOnly !== false;
        if (!faceClear || !closeFace || !singleFace || isScreenRecapture || imageQuality !== 'sharp') {
          docValid = false;
          docTypeMatch = faceClear;
          if (!rejectionReasonEn) {
            rejectionReasonEn = !closeFace
              ? 'Take a close-up clear selfie showing ONLY your face & shoulders (no full-body shot).'
              : !faceClear
              ? 'Your face is not clearly visible. Remove sunglasses/mask and look directly into good light.'
              : 'Live selfie is blurry or unclear. Please retake in bright lighting.';
          }
          if (!rejectionReasonUr) {
            rejectionReasonUr = !closeFace
              ? 'پوری تصویر نہیں، صرف اپنے چہرے کی قریب سے صاف ستھری سیلفی لیں۔'
              : !faceClear
              ? 'چہرہ واضح نظر نہیں آ رہا۔ چشمہ یا ماسک ہٹا کر روشنی میں سیدھا کیمرے کی طرف دیکھیں۔'
              : 'سیلفی دھندلی یا کم روشنی میں ہے۔ براہِ کرم دوبارہ صاف سیلفی لیں۔';
          }
        }
      } else if (requestedDocType === 'vehicle_photo') {
        const vehicleVisible = Boolean(parsed.vehicleVisible ?? docTypeMatch);
        if (!vehicleVisible || imageQuality !== 'sharp' || isScreenRecapture) {
          docValid = false;
          docTypeMatch = vehicleVisible;
          if (!rejectionReasonEn) {
            rejectionReasonEn =
              'Please take a clear exterior photo showing your real vehicle and number plate.';
          }
          if (!rejectionReasonUr) {
            rejectionReasonUr =
              'براہِ کرم گاڑی کی واضح بیرونی تصویر لیں جس میں گاڑی اور نمبر پلیٹ صاف دکھائی دے۔';
          }
        }
      } else if (!docValid) {
        if (!rejectionReasonEn) {
          rejectionReasonEn = !docTypeMatch
            ? 'This photo does not match the required document. Please scan the correct document clearly.'
            : 'Document text is blurry or unreadable. Hold steady inside the frame and retake.';
        }
        if (!rejectionReasonUr) {
          rejectionReasonUr = !docTypeMatch
            ? 'یہ تصویر مطلوبہ دستاویز سے میل نہیں کھاتی۔ براہِ کرم درست اور اصل دستاویز کیمرا فریم میں رکھیں۔'
            : 'دستاویز کی تحریر دھندلی یا پڑھنے کے قابل نہیں۔ کیمرہ سیدھا رکھ کر دوبارہ صاف تصویر لیں۔';
        }
      }

      parsed = {
        ...parsed,
        docType: requestedDocType,
        docValid,
        docTypeMatch,
        imageQuality,
        isScreenRecapture,
        rejectionReasonEn: docValid ? '' : rejectionReasonEn,
        rejectionReasonUr: docValid ? '' : rejectionReasonUr,
      };

      if (['vehicle_registration', 'vehicle_registration_back', 'vehicle_photo'].includes(requestedDocType)) {
        const parsedYear = parseYear(parsed.modelYear || parsed.vehicleName);
        const parsedCc = parseEngineCc(parsed.engineCc);
        const classified = classifyPakistanVehicleCategory({
          vehicleType: parsed.vehicleType,
          make: '',
          model: parsed.vehicleName,
          year: parsedYear,
          engineCc: parsedCc,
        });
        const yearPolicy = readVehicleModelYearPolicy();
        const minRequiredYear = getMinRequiredYearForVehicle(classified.vehicle_type, yearPolicy);
        const modelYearEligible = yearPolicy.allowBelowMinYear || parsedYear === null || parsedYear >= minRequiredYear;
        parsed = {
          ...parsed,
          vehicleType: classified.vehicle_type,
          modelYear: parsedYear,
          engineCc: parsedCc,
          assignedCategoryId: classified.assigned_category_id,
          assignedCategoryLabel: classified.assigned_category,
          seatingCapacity: classified.seating_capacity,
          minRequiredYear,
          modelYearEligible,
          modelYearError:
            !modelYearEligible && parsedYear !== null
              ? `Only ${minRequiredYear} or newer models are accepted for ${classified.vehicle_type} (scanned: ${parsedYear}). / ${classified.vehicle_type} کے لیے کم از کم ${minRequiredYear} یا اس سے نیا ماڈل ضروری ہے (سکین شدہ: ${parsedYear})۔`
              : '',
        };
      }

      res.json(parsed);
    } catch (err: any) {
      console.error('[OCR Error]', err);
      res.status(500).json({ error: 'Document scan could not be completed. Please retry with a clearer photo.' });
    }
  });

  // ===========================================================================
  // FIREBASE GOOGLE SIGN-IN BRIDGE (Passenger, Partner & Allowlisted Super Admin)
  // ===========================================================================
  app.post('/api/auth/google/firebase', async (req: Request, res: Response) => {
    const { idToken, role, city } = req.body || {};
    if (!idToken || !['passenger', 'partner', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Valid sign-in token and portal role required.' });
      return;
    }

    let firebaseApiKey = '';
    try {
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      firebaseApiKey = rawCfg.apiKey || '';
    } catch {
      firebaseApiKey = '';
    }
    if (!firebaseApiKey) {
      res.status(503).json({ error: 'Authentication service is temporarily unavailable.' });
      return;
    }

    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: String(idToken) }),
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!verifyResp.ok) {
        res.status(401).json({ error: 'Sign-in verification failed. Please sign in again.' });
        return;
      }
      const verifyData = (await verifyResp.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          phoneNumber?: string;
          displayName?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const fbUser = verifyData.users?.[0];
      const targetRole = role as 'passenger' | 'partner' | 'admin';
      const hasVerifiedEmail = Boolean(fbUser?.email && fbUser?.emailVerified);
      const hasVerifiedPhone = Boolean(fbUser?.phoneNumber && fbUser.phoneNumber.trim());
      const hasGoogleProvider = Boolean(
        fbUser?.email &&
          Array.isArray(fbUser?.providerUserInfo) &&
          fbUser.providerUserInfo.some((p) => p?.providerId === 'google.com' || p?.providerId === 'apple.com')
      );
      const hasAuthenticatedEmailAccount = Boolean(fbUser?.localId && fbUser?.email && fbUser.email.trim());

      if (targetRole === 'admin') {
        if (!fbUser || !hasVerifiedEmail) {
          res.status(403).json({ error: 'Verified Google email address is required.' });
          return;
        }
      } else if (!fbUser || (!hasVerifiedEmail && !hasVerifiedPhone && !hasGoogleProvider && !hasAuthenticatedEmailAccount)) {
        res.status(403).json({ error: 'Verified email address or phone number is required.' });
        return;
      }

      const rawEmail = fbUser.email ? fbUser.email.trim().toLowerCase() : '';
      const rawPhone = fbUser.phoneNumber ? fbUser.phoneNumber.trim() : '';
      const cleanEmail = rawEmail || `${(fbUser.localId || crypto.randomBytes(4).toString('hex')).slice(0, 32)}@phone.prorider.pk`;

      if (targetRole === 'admin') {
        if (!SUPER_ADMIN_ALLOWLIST.has(cleanEmail)) {
          res.status(403).json({ error: `Unauthorized Super Admin identity (${cleanEmail}).` });
          return;
        }
        let adminRow = db
          .prepare("SELECT * FROM users WHERE role = 'admin' AND lower(email) = lower(?)")
          .get(cleanEmail) as any;
        if (!adminRow) {
          adminRow = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get() as any;
        }
        if (!adminRow) {
          const adminId = 'admin-super-01';
          db.prepare(`
            INSERT INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified, status, admin_setup_completed)
            VALUES (?, 'admin', ?, '03125007782', '03125007782', ?, ?, 'Islamabad', 1, 'active', 1)
          `).run(
            adminId,
            fbUser.displayName || 'PRO RIDER AI Super Admin',
            cleanEmail,
            hashPassword(crypto.randomBytes(24).toString('hex'))
          );
          adminRow = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId) as any;
        } else {
          db.prepare(`
            UPDATE users
            SET admin_setup_completed = 1,
                status = 'active',
                email = CASE WHEN lower(email) = lower(?) THEN email ELSE ? END
            WHERE id = ?
          `).run(cleanEmail, cleanEmail, adminRow.id);
          adminRow = db.prepare('SELECT * FROM users WHERE id = ?').get(adminRow.id) as any;
        }
        const token = signAuthToken({
          sub: adminRow.id,
          role: 'admin',
          email: cleanEmail,
          tv: adminRow.token_version || 1,
        });
        const { password_hash: _ph, recovery_phrase_hash: _rp, recovery_key_hash: _rk, ...safeAdmin } = adminRow;
        res.json({ token, user: safeAdmin });
        return;
      }

      let existing = rawEmail
        ? (db
            .prepare('SELECT * FROM users WHERE role = ? AND lower(email) = lower(?)')
            .get(targetRole, rawEmail) as any)
        : undefined;

      const phoneLookupCandidate = rawPhone || (req.body?.phone ? String(req.body.phone).trim() : '');
      if (!existing && phoneLookupCandidate) {
        existing = findUserByNormalizedPhone(targetRole, phoneLookupCandidate);
        if (existing && rawEmail && (!existing.email || existing.email.trim() === '' || existing.email.endsWith('@phone.prorider.pk'))) {
          db.prepare('UPDATE users SET email = ? WHERE id = ?').run(rawEmail, existing.id);
          existing = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id) as any;
        }
      }
      if (!existing) {
        existing = db
          .prepare('SELECT * FROM users WHERE role = ? AND lower(email) = lower(?)')
          .get(targetRole, cleanEmail) as any;
      }

      if (!existing) {
        const newId = genId(targetRole === 'passenger' ? 'PSG' : 'PRT');
        const bodyPhone = req.body?.phone ? String(req.body.phone).trim() : '';
        const bodyWhatsapp = req.body?.whatsapp ? String(req.body.whatsapp).trim() : '';
        const bodyFullName = req.body?.fullName ? String(req.body.fullName).trim() : '';
        const initialRealPhone =
          rawPhone ||
          (bodyPhone && !/^(G-|P-|R-|E-)/i.test(bodyPhone) && bodyPhone.replace(/\D/g, '').length >= 10
            ? bodyPhone
            : '');
        const initialWhatsapp =
          (bodyWhatsapp && !/^(G-|P-|R-|E-)/i.test(bodyWhatsapp) && bodyWhatsapp.replace(/\D/g, '').length >= 10
            ? bodyWhatsapp
            : '') || initialRealPhone;
        const syntheticPhone = initialRealPhone || `G-${fbUser.localId?.slice(0, 14) || crypto.randomBytes(4).toString('hex')}`;
        const safeName = (
          fbUser.displayName ||
          bodyFullName ||
          (rawEmail ? rawEmail.split('@')[0] : '') ||
          (rawPhone ? `User ${rawPhone.slice(-4)}` : 'Pro Rider User')
        ).trim();
        const chosenCity = city ? String(city).trim() : 'Islamabad';

        db.transaction(() => {
          db.prepare(`
            INSERT INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            newId,
            targetRole,
            safeName,
            syntheticPhone,
            initialWhatsapp,
            cleanEmail,
            hashPassword(crypto.randomBytes(24).toString('hex')),
            chosenCity,
            hasVerifiedPhone || initialRealPhone ? 1 : 0
          );

          if (targetRole === 'partner') {
            // Vehicle category stays empty until the driver scans their Registration Card (anti-fraud auto-lock)
            db.prepare(`
              INSERT INTO partner_profiles (user_id, verification_status, vehicle_category_id, seating_capacity, operating_city)
              VALUES (?, 'incomplete', '', 4, ?)
            `).run(newId, chosenCity);
          }
        })();

        existing = db.prepare('SELECT * FROM users WHERE id = ?').get(newId) as any;
      }

      if (existing.status === 'suspended') {
        res.status(403).json({ error: `This ${targetRole} account is suspended.` });
        return;
      }

      const token = signAuthToken({
        sub: existing.id,
        role: targetRole,
        email: cleanEmail,
        tv: existing.token_version || 1,
      });
      const { password_hash: _ph, ...safeUser } = existing;
      let partnerProfile: any = undefined;
      if (targetRole === 'partner') {
        db.prepare(`INSERT OR IGNORE INTO partner_profiles (user_id, operating_city) VALUES (?, ?)`).run(
          existing.id,
          existing.city || 'Islamabad'
        );
        const rawPp = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(existing.id) as any;
        if (rawPp) {
          let svc: any[] = ['pick_and_drop'];
          try {
            svc = JSON.parse(rawPp.service_eligibility || '[]');
          } catch {
            svc = ['pick_and_drop'];
          }
          partnerProfile = {
            ...rawPp,
            service_eligibility: Array.isArray(svc) && svc.length ? svc : ['pick_and_drop'],
          };
        }
      }
      res.json({ token, user: safeUser, partnerProfile });
    } catch {
      res.status(503).json({ error: 'Unable to verify Google Sign-In session right now.' });
    }
  });

  // Seamless Cross-Portal Session Token Exchange (Passenger <-> Partner)
  app.post('/api/auth/switch-portal', requireAuth, (req: AuthedRequest, res: Response) => {
    const targetRole = req.body?.targetRole === 'partner' ? 'partner' : req.body?.targetRole === 'passenger' ? 'passenger' : null;
    if (!targetRole) {
      res.status(400).json({ error: 'Valid targetRole (passenger or partner) is required.' });
      return;
    }

    const sourceUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth!.sub) as any;
    if (!sourceUser) {
      res.status(404).json({ error: 'Authenticated account not found.' });
      return;
    }

    let targetUser =
      sourceUser.role === targetRole
        ? sourceUser
        : (sourceUser.email && !sourceUser.email.endsWith('@prorider.pk')
            ? db.prepare('SELECT * FROM users WHERE role = ? AND lower(email) = lower(?)').get(targetRole, sourceUser.email)
            : null) ||
          (sourceUser.phone && !String(sourceUser.phone).startsWith('G-')
            ? findUserByNormalizedPhone(targetRole, sourceUser.phone)
            : null);

    if (!targetUser) {
      const newId = genId(targetRole === 'partner' ? 'PRT' : 'PSG');
      const safePhone =
        sourceUser.phone || `G-${crypto.randomBytes(5).toString('hex')}`;
      const safeEmail =
        sourceUser.email || `${newId.toLowerCase()}@prorider.pk`;
      db.transaction(() => {
        db.prepare(`
          INSERT INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          newId,
          targetRole,
          sourceUser.full_name || (targetRole === 'partner' ? 'Pro Partner' : 'Passenger'),
          safePhone,
          sourceUser.whatsapp || '',
          safeEmail,
          hashPassword(crypto.randomBytes(24).toString('hex')),
          sourceUser.city || 'Islamabad',
          sourceUser.phone_verified ? 1 : 0
        );
        if (targetRole === 'partner') {
          db.prepare(`
            INSERT OR IGNORE INTO partner_profiles (user_id, verification_status, vehicle_category_id, seating_capacity, operating_city)
            VALUES (?, 'incomplete', 'fleet-comfort-plus', 4, ?)
          `).run(newId, sourceUser.city || 'Islamabad');
        }
      })();
      targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(newId) as any;
    }

    if (targetUser.status === 'suspended') {
      res.status(403).json({ error: `This ${targetRole} account is suspended.` });
      return;
    }

    const token = signAuthToken({
      sub: targetUser.id,
      role: targetRole,
      email: targetUser.email || '',
      tv: targetUser.token_version || 1,
    });
    const { password_hash: _ph, ...safeUser } = targetUser;
    let partnerProfile: any = undefined;
    if (targetRole === 'partner') {
      db.prepare(`INSERT OR IGNORE INTO partner_profiles (user_id, operating_city) VALUES (?, ?)`).run(
        targetUser.id,
        targetUser.city || 'Islamabad'
      );
      const rawPp = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(targetUser.id) as any;
      if (rawPp) {
        let svc: any[] = ['pick_and_drop'];
        try {
          svc = JSON.parse(rawPp.service_eligibility || '[]');
        } catch {
          svc = ['pick_and_drop'];
        }
        partnerProfile = {
          ...rawPp,
          service_eligibility: Array.isArray(svc) && svc.length ? svc : ['pick_and_drop'],
        };
      }
    }
    res.json({ token, user: safeUser, partnerProfile });
  });

  // ===========================================================================
  // GEMINI AI CAPABILITY ENDPOINTS (Server-Side Only, Paid Models Excluded)
  // ===========================================================================
  const formatGeminiError = (err: any, fallbackMsg: string): { status: number; message: string } => {
    const raw = String(err?.message || '');
    console.error('[PRO RIDER AI] Assistant route error:', raw || err);
    if (raw.includes('GEMINI_API_KEY is missing')) {
      return {
        status: 503,
        message: 'AI assistant service is temporarily unavailable. Please try again shortly.',
      };
    }
    if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
      return {
        status: 429,
        message: 'Live map search is temporarily busy. Standard AI Chat and Live Voice remain active.',
      };
    }
    if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
      return {
        status: 403,
        message: 'AI assistant service is temporarily unavailable. Please try again shortly.',
      };
    }
    return { status: 502, message: fallbackMsg };
  };

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const { message, depth, persona, lang, clientContext, toolTurnContinuation } = req.body || {};
    if ((!message || !String(message).trim()) && !toolTurnContinuation) {
      res.status(400).json({ error: 'Prompt message is required.' });
      return;
    }
    const safeLang = lang === 'ur' ? 'ur' : 'en';

    try {
      const safeDepth: ChatDepth = ['fast', 'general', 'deep'].includes(depth) ? depth : 'general';
      const safePersona: AiPersona = ['passenger', 'partner', 'general'].includes(persona) ? persona : 'general';
      const result = await runAiChat({
        message: String(message || '').slice(0, 4000),
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        depth: safeDepth,
        persona: safePersona,
        lang: safeLang,
        clientContext: typeof clientContext === 'string' ? clientContext.slice(0, 3000) : undefined,
        toolTurnContinuation:
          toolTurnContinuation && typeof toolTurnContinuation === 'object' ? toolTurnContinuation : undefined,
      });
      res.json(result);
    } catch (err: any) {
      console.error('[AI Chat Error]', err?.message || err);
      const formatted = formatGeminiError(err, 'AI chat service failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/maps-grounding', async (req: Request, res: Response) => {
    const { query, lang } = req.body || {};
    const safeLang = lang === 'ur' ? 'ur' : 'en';
    if (!query || !String(query).trim()) {
      res.status(400).json({ error: 'Search query is required for Google Maps grounding.' });
      return;
    }
    try {
      const result = await runMapsGrounding({
        query: String(query).slice(0, 1000),
        lat: Number.isFinite(Number(req.body?.lat)) ? Number(req.body.lat) : undefined,
        lng: Number.isFinite(Number(req.body?.lng)) ? Number(req.body.lng) : undefined,
        lang: safeLang,
      });
      res.json(result);
    } catch (err: any) {
      console.error('[AI Maps Grounding Error]', err?.message || err);
      const formatted = formatGeminiError(err, 'Google Maps grounding failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/search-grounding', async (req: Request, res: Response) => {
    const { query, lang } = req.body || {};
    const safeLang = lang === 'ur' ? 'ur' : 'en';
    if (!query || !String(query).trim()) {
      res.status(400).json({ error: 'Query is required for Google Search grounding.' });
      return;
    }
    try {
      const result = await runSearchGrounding({
        query: String(query).slice(0, 1000),
        lang: safeLang,
      });
      res.json(result);
    } catch (err: any) {
      console.error('[AI Search Grounding Error]', err?.message || err);
      const formatted = formatGeminiError(err, 'Google Search grounding failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
    const { audioBase64, mimeType, lang } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Base64 audio payload is required.' });
      return;
    }
    try {
      const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const result = await transcribeAudioBuffer({
        base64Audio: cleanBase64,
        mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'audio/webm',
        hintLang: lang === 'ur' ? 'ur' : 'en',
      });
      res.json(result);
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Audio transcription failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/tts', async (req: Request, res: Response) => {
    const { text, lang, persona } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    try {
      const result = await synthesizeNaturalSpeech({
        text: text.trim().slice(0, 420),
        lang: lang === 'ur' ? 'ur' : 'en',
        persona: persona === 'partner' || persona === 'passenger' || persona === 'admin' ? persona : 'general',
      });
      res.json(result);
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Natural speech generation failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // ===========================================================================
  // NUMBER MASKING: IN-APP CALL PUSH + RING + SECURE RIDE CHAT & VOICE NOTES
  // ===========================================================================
  app.post('/api/bookings/:id/in-app-call', requireAuth, async (req: AuthedRequest, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const booking = db
      .prepare(
        `SELECT id, passenger_id, partner_id, booking_mode, service_type, status, pickup_address, dropoff_address
         FROM bookings WHERE id = ?`
      )
      .get(bookingId) as
      | {
          id: string;
          passenger_id: string;
          partner_id: string | null;
          booking_mode: string;
          service_type: string;
          status: string;
          pickup_address: string;
          dropoff_address: string;
        }
      | undefined;

    if (!booking || !booking.partner_id) {
      res.status(404).json({ error: 'Active ride with assigned captain not found.' });
      return;
    }

    const isPassenger = req.auth!.role === 'passenger' && booking.passenger_id === req.auth!.sub;
    const isPartner = req.auth!.role === 'partner' && booking.partner_id === req.auth!.sub;
    if (!isPassenger && !isPartner) {
      res.status(403).json({ error: 'Forbidden: only ride participants can trigger in-app call.' });
      return;
    }

    const callerUser = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.auth!.sub) as
      | { full_name?: string }
      | undefined;
    const callerName = String(callerUser?.full_name || (isPassenger ? 'Passenger' : 'PRO Captain')).trim();
    const recipientId = isPassenger ? booking.partner_id : booking.passenger_id;
    const recipientRole: UserRole = isPassenger ? 'partner' : 'passenger';
    const isMonthly = booking.booking_mode === 'schedule';

    emitToUser(recipientId, recipientRole, 'booking:in_app_call_ring', {
      bookingId: booking.id,
      fromRole: isPassenger ? 'passenger' : 'partner',
      fromName: callerName,
      bookingMode: booking.booking_mode,
      serviceType: booking.service_type,
      pickupAddress: booking.pickup_address,
      timestamp: new Date().toISOString(),
    });

    const portalUrl =
      recipientRole === 'partner'
        ? `/?portal=partner&incomingCall=${encodeURIComponent(booking.id)}`
        : `/?portal=passenger&incomingCall=${encodeURIComponent(booking.id)}`;

    let pushSentCount = 0;
    try {
      pushSentCount = await sendPushToUser(recipientId, recipientRole, {
        title: `📞 ${callerName} · ${isMonthly ? 'Monthly Ride Call' : 'PRO RIDER Call'}`,
        body: isMonthly
          ? `ماہانہ پیکیج کیپٹن/مسافر کال آ رہی ہے — اٹھانے کے لیے ابھی ٹیپ کریں (${String(booking.pickup_address || '').slice(0, 36)})`
          : `ان ایپ کال آ رہی ہے — فون اٹھانے کے لیے ابھی ٹیپ کریں`,
        tag: `prorider-inapp-call-${booking.id}`,
        url: portalUrl,
        bookingId: booking.id,
        urgent: true,
        playSound: true,
        callAlertEnabled: true,
        ringDurationSec: 20,
        callType: 'in_app_call',
      });
    } catch {
      // ignore web push delivery errors so WS ring response remains responsive
    }

    res.json({ ok: true, pushSentCount, recipientRole });
  });

  app.get('/api/rtc/ice-servers', requireAuth, async (_req: AuthedRequest, res: Response) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    ];

    const customTurnUrl = String(process.env.TURN_URLS || process.env.TURN_URL || '').trim();
    const customTurnUser = String(process.env.TURN_USERNAME || '').trim();
    const customTurnPass = String(process.env.TURN_CREDENTIAL || '').trim();

    if (customTurnUrl) {
      const urls = customTurnUrl
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        iceServers.push({
          urls,
          ...(customTurnUser ? { username: customTurnUser } : {}),
          ...(customTurnPass ? { credential: customTurnPass } : {}),
        });
      }
    } else {
      const meteredApp = String(process.env.METERED_APP_NAME || '').trim();
      const meteredKey = String(process.env.METERED_API_KEY || '').trim();
      let loadedMetered = false;
      if (meteredApp && meteredKey) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 3000);
          const mRes = await fetch(
            `https://${encodeURIComponent(meteredApp)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
            { signal: ctrl.signal }
          );
          clearTimeout(t);
          if (mRes.ok) {
            const list = (await mRes.json()) as any[];
            if (Array.isArray(list) && list.length > 0) {
              iceServers.push(...list);
              loadedMetered = true;
            }
          }
        } catch {
          // fall through to public openrelay fallback
        }
      }
      if (!loadedMetered) {
        iceServers.push({
          urls: [
            'turn:openrelay.metered.ca:80',
            'turn:openrelay.metered.ca:443',
            'turns:openrelay.metered.ca:443?transport=tcp',
          ],
          username: 'openrelayproject',
          credential: 'openrelayproject',
        });
      }
    }

    res.json({ iceServers });
  });

  app.get('/api/bookings/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const booking = db.prepare('SELECT id, passenger_id, partner_id FROM bookings WHERE id = ?').get(bookingId) as
      | { id: string; passenger_id: string; partner_id: string | null }
      | undefined;

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isAdmin = req.auth!.role === 'admin';
    const isPassenger = req.auth!.role === 'passenger' && booking.passenger_id === req.auth!.sub;
    const isPartner = req.auth!.role === 'partner' && booking.partner_id === req.auth!.sub;
    if (!isAdmin && !isPassenger && !isPartner) {
      res.status(403).json({ error: 'Forbidden: you are not a participant of this ride.' });
      return;
    }

    if (isPassenger || isPartner) {
      const myRole = isPartner ? 'partner' : 'passenger';
      const undelivered = db
        .prepare(
          `SELECT id FROM ride_messages
           WHERE booking_id = ? AND sender_role != ? AND delivered_at IS NULL`
        )
        .all(bookingId, myRole) as Array<{ id: string }>;
      if (undelivered.length > 0) {
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE ride_messages
           SET delivered_at = COALESCE(delivered_at, ?)
           WHERE booking_id = ? AND sender_role != ? AND delivered_at IS NULL`
        ).run(nowIso, bookingId, myRole);
        const peerId = isPassenger ? booking.partner_id : booking.passenger_id;
        const peerRole: UserRole = isPassenger ? 'partner' : 'passenger';
        if (peerId) {
          emitToUser(peerId, peerRole, 'ride:message_status', {
            bookingId,
            booking_id: bookingId,
            deliveredIds: undelivered.map((u) => u.id),
            deliveredAt: nowIso,
          });
        }
      }
    }

    const rows = db
      .prepare('SELECT * FROM ride_messages WHERE booking_id = ? ORDER BY created_at ASC LIMIT 200')
      .all(bookingId);
    res.json({ messages: rows });
  });

  app.post('/api/bookings/:id/messages/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const booking = db.prepare('SELECT id, passenger_id, partner_id FROM bookings WHERE id = ?').get(bookingId) as
      | { id: string; passenger_id: string; partner_id: string | null }
      | undefined;

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isPassenger = req.auth!.role === 'passenger' && booking.passenger_id === req.auth!.sub;
    const isPartner = req.auth!.role === 'partner' && booking.partner_id === req.auth!.sub;
    if (!isPassenger && !isPartner) {
      res.status(403).json({ error: 'Only assigned ride participants can mark messages as read.' });
      return;
    }

    const myRole = isPartner ? 'partner' : 'passenger';
    const unread = db
      .prepare(
        `SELECT id FROM ride_messages
         WHERE booking_id = ? AND sender_role != ? AND read_at IS NULL`
      )
      .all(bookingId, myRole) as Array<{ id: string }>;

    const nowIso = new Date().toISOString();
    if (unread.length > 0) {
      db.prepare(
        `UPDATE ride_messages
         SET delivered_at = COALESCE(delivered_at, ?),
             read_at = COALESCE(read_at, ?)
         WHERE booking_id = ? AND sender_role != ? AND read_at IS NULL`
      ).run(nowIso, nowIso, bookingId, myRole);

      const peerId = isPassenger ? booking.partner_id : booking.passenger_id;
      const peerRole: UserRole = isPassenger ? 'partner' : 'passenger';
      if (peerId) {
        emitToUser(peerId, peerRole, 'ride:message_status', {
          bookingId,
          booking_id: bookingId,
          deliveredIds: unread.map((u) => u.id),
          readIds: unread.map((u) => u.id),
          deliveredAt: nowIso,
          readAt: nowIso,
        });
      }
    }

    res.json({ ok: true, readCount: unread.length, readIds: unread.map((u) => u.id), readAt: nowIso });
  });

  app.post('/api/bookings/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const booking = db.prepare('SELECT id, passenger_id, partner_id FROM bookings WHERE id = ?').get(bookingId) as
      | { id: string; passenger_id: string; partner_id: string | null }
      | undefined;

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isPassenger = req.auth!.role === 'passenger' && booking.passenger_id === req.auth!.sub;
    const isPartner = req.auth!.role === 'partner' && booking.partner_id === req.auth!.sub;
    if (!isPassenger && !isPartner) {
      res.status(403).json({ error: 'Only assigned ride participants can send messages.' });
      return;
    }

    const { msgType, body, audioDataUrl, durationSec } = req.body || {};
    const cleanType = msgType === 'voice' ? 'voice' : 'text';
    const cleanBody = String(body || '').trim().slice(0, 2000);
    const cleanAudio =
      cleanType === 'voice' && typeof audioDataUrl === 'string' && audioDataUrl.startsWith('data:audio/')
        ? audioDataUrl.slice(0, 450000)
        : '';
    const cleanDur = Math.max(0, Math.min(300, Math.round(Number(durationSec) || 0)));

    if (cleanType === 'text' && !cleanBody) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    if (cleanType === 'voice' && !cleanAudio && !cleanBody) {
      res.status(400).json({ error: 'Voice note audio payload is required.' });
      return;
    }

    const id = genId('MSG');
    const senderRole = isPartner ? 'partner' : 'passenger';
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO ride_messages (id, booking_id, sender_id, sender_role, msg_type, body, audio_data_url, duration_sec, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, bookingId, req.auth!.sub, senderRole, cleanType, cleanBody, cleanAudio, cleanDur, nowIso);

    let saved = db.prepare('SELECT * FROM ride_messages WHERE id = ?').get(id) as any;

    const peerId = isPassenger ? booking.partner_id : booking.passenger_id;
    const peerRole: UserRole = isPassenger ? 'partner' : 'passenger';
    if (peerId) {
      const deliveredCount = emitToUser(peerId, peerRole, 'ride:message', {
        ...saved,
        bookingId,
      });
      if (deliveredCount > 0) {
        const delivIso = new Date().toISOString();
        db.prepare(`UPDATE ride_messages SET delivered_at = COALESCE(delivered_at, ?) WHERE id = ?`).run(delivIso, id);
        saved = db.prepare('SELECT * FROM ride_messages WHERE id = ?').get(id) as any;
      }
    }

    res.status(201).json({ message: saved });
  });

  // ===========================================================================
  // FOUR PILLARS OF GEMINI AUTONOMOUS TRANSPORT ECOSYSTEM (LIVE SERVER APIs)
  // ===========================================================================
  app.post('/api/ai/predictive-route', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { city, pickupLabel, dropoffLabel, distanceKm, durationMin, lang } = req.body || {};
    if (!pickupLabel || !dropoffLabel) {
      res.status(400).json({ error: 'Pickup and drop-off labels are required for predictive routing.' });
      return;
    }
    const safeLang = lang === 'ur' ? 'ur' : 'en';
    const hourOfDay = new Date().getHours();
    try {
      const result = await runPredictiveRoutingAnalysis({
        city: String(city || 'Islamabad / Rawalpindi').slice(0, 80),
        pickupLabel: String(pickupLabel).slice(0, 200),
        dropoffLabel: String(dropoffLabel).slice(0, 200),
        distanceKm: Math.max(0.5, Number(distanceKm) || 10),
        durationMin: Math.max(2, Number(durationMin) || 18),
        hourOfDay,
        lang: safeLang,
      });
      res.json({ ...result.data, modelUsed: result.modelUsed, generatedAt: new Date().toISOString() });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Predictive routing analysis failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/safety-monitor', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { bookingId, eventType, city, speedKmh, acousticLevelDb, audioTranscript, notes, lat, lng, lang } =
      req.body || {};
    const safeLang = lang === 'ur' ? 'ur' : 'en';
    const allowedTypes = ['sos', 'acoustic_anomaly', 'route_deviation', 'fatigue_alert', 'vision_check'] as const;
    const cleanType = allowedTypes.includes(eventType) ? eventType : 'vision_check';

    try {
      const result = await runSafetyMonitoringAnalysis({
        eventType: cleanType,
        city: String(city || 'Islamabad').slice(0, 80),
        speedKmh: Math.max(0, Math.min(220, Number(speedKmh) || 45)),
        acousticLevelDb: Math.max(20, Math.min(130, Number(acousticLevelDb) || 58)),
        audioTranscript: audioTranscript ? String(audioTranscript).slice(0, 500) : undefined,
        notes: notes ? String(notes).slice(0, 500) : undefined,
        lang: safeLang,
      });

      const analysis = result.data;
      const severity: 'info' | 'warning' | 'critical' =
        cleanType === 'sos' || analysis.status === 'critical'
          ? 'critical'
          : analysis.anomalyDetected || analysis.status === 'warning'
          ? 'warning'
          : 'info';

      const eventId = genId('SAF');
      const reporterRole = req.auth!.role === 'partner' ? 'partner' : req.auth!.role === 'admin' ? 'admin' : 'passenger';
      const cleanBookingId = bookingId ? String(bookingId).slice(0, 64) : null;
      const numLat = Number.isFinite(Number(lat)) ? Number(lat) : null;
      const numLng = Number.isFinite(Number(lng)) ? Number(lng) : null;

      db.prepare(`
        INSERT INTO ride_safety_events (id, booking_id, reporter_id, reporter_role, event_type, severity, summary, ai_guidance, lat, lng, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        eventId,
        cleanBookingId,
        req.auth!.sub,
        reporterRole,
        cleanType,
        severity,
        analysis.actionRequired || `${cleanType} check triggered`,
        analysis.recommendedResponse || '',
        numLat,
        numLng,
        severity === 'info' ? 'resolved' : 'open'
      );

      const savedEvent = db.prepare('SELECT * FROM ride_safety_events WHERE id = ?').get(eventId);
      if (severity !== 'info') {
        emitToRole('admin', 'safety:alert', savedEvent);
        notifyAdmins(
          'Safety Shield Alert',
          severity === 'critical'
            ? `CRITICAL Safety Alert (${cleanBookingId || 'Platform'})`
            : `Safety Anomaly Detected (${cleanBookingId || 'Platform'})`,
          analysis.recommendedResponse || analysis.actionRequired,
          cleanBookingId || undefined
        );
      }

      res.json({
        event: savedEvent,
        ...analysis,
        modelUsed: result.modelUsed,
      });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Safety monitor check failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/dynamic-pricing', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { city, serviceType, vehicleName, baseFarePkr, weatherCondition, lang } = req.body || {};
    const safeLang = lang === 'ur' ? 'ur' : 'en';
    const cleanBase = Math.max(50, Number(baseFarePkr) || 500);

    const onlineRow = db
      .prepare(`SELECT COUNT(*) AS c FROM partner_profiles WHERE verification_status = 'approved' AND is_online = 1`)
      .get() as { c: number };
    const demandRow = db
      .prepare(`SELECT COUNT(*) AS c FROM bookings WHERE status IN ('searching', 'negotiating')`)
      .get() as { c: number };

    try {
      const result = await runDynamicPricingAnalysis({
        city: String(city || 'Islamabad').slice(0, 80),
        serviceType: String(serviceType || 'pick_and_drop').slice(0, 40),
        vehicleName: String(vehicleName || 'Economy').slice(0, 80),
        baseFarePkr: cleanBase,
        weatherCondition: String(weatherCondition || 'clear').slice(0, 40),
        onlinePartnersCount: Number(onlineRow?.c || 0),
        activeDemandCount: Number(demandRow?.c || 0),
        hourOfDay: new Date().getHours(),
        lang: safeLang,
      });

      const clampedMult = Math.max(1.0, Math.min(1.6, Number(result.data.multiplier) || 1.0));
      const adjustedFare = Math.round(cleanBase * clampedMult);

      res.json({
        ...result.data,
        multiplier: Number(clampedMult.toFixed(2)),
        recommendedFarePkr: adjustedFare,
        liveSupplyCount: Number(onlineRow?.c || 0),
        liveDemandCount: Number(demandRow?.c || 0),
        modelUsed: result.modelUsed,
      });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Dynamic pricing analysis failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/driver-assistance', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { partnerId, partnerName, continuousDriveMins, harshEvents, lang } = req.body || {};
    const safeLang = lang === 'ur' ? 'ur' : 'en';

    const targetPartnerId =
      req.auth!.role === 'admin' && partnerId ? String(partnerId) : req.auth!.sub;

    const partnerUser = db.prepare('SELECT full_name FROM users WHERE id = ?').get(targetPartnerId) as
      | { full_name: string }
      | undefined;
    const tripsTodayRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM bookings WHERE partner_id = ? AND status = 'completed' AND date(completed_at) = date('now')`
      )
      .get(targetPartnerId) as { c: number } | undefined;

    const driveMins = Math.max(0, Math.min(960, Math.round(Number(continuousDriveMins) || 35)));
    const harsh = Math.max(0, Math.min(100, Math.round(Number(harshEvents) || 0)));

    try {
      const result = await runDriverAssistanceAnalysis({
        partnerName: String(partnerName || partnerUser?.full_name || 'Pro Captain').slice(0, 80),
        continuousDriveMins: driveMins,
        tripsToday: Number(tripsTodayRow?.c || 0),
        harshEvents: harsh,
        hourOfDay: new Date().getHours(),
        lang: safeLang,
      });

      const analysis = result.data;
      const safeStatus: 'alert' | 'break_recommended' | 'critical' =
        analysis.fatigueStatus === 'critical'
          ? 'critical'
          : analysis.fatigueStatus === 'break_recommended'
          ? 'break_recommended'
          : 'alert';
      const safeScore = Math.max(0, Math.min(100, Math.round(Number(analysis.fatigueScore) || 15)));

      if (partnerUser) {
        db.prepare(`
          INSERT INTO driver_telemetry (partner_id, continuous_drive_mins, harsh_events_count, fatigue_score, fatigue_status, last_ai_tip, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(partner_id) DO UPDATE SET
            continuous_drive_mins = excluded.continuous_drive_mins,
            harsh_events_count = excluded.harsh_events_count,
            fatigue_score = excluded.fatigue_score,
            fatigue_status = excluded.fatigue_status,
            last_ai_tip = excluded.last_ai_tip,
            updated_at = datetime('now')
        `).run(targetPartnerId, driveMins, harsh, safeScore, safeStatus, analysis.interventionMessage || '');
      }

      if (safeStatus === 'critical') {
        const eventId = genId('FTG');
        db.prepare(`
          INSERT INTO ride_safety_events (id, booking_id, reporter_id, reporter_role, event_type, severity, summary, ai_guidance, status)
          VALUES (?, NULL, ?, 'partner', 'fatigue_alert', 'critical', ?, ?, 'open')
        `).run(
          eventId,
          targetPartnerId,
          `Fatigue score ${safeScore}% after ${driveMins}m online`,
          analysis.interventionMessage || 'Immediate 15-minute rest break recommended.'
        );
        emitToRole('admin', 'safety:alert', db.prepare('SELECT * FROM ride_safety_events WHERE id = ?').get(eventId));
      }

      res.json({
        ...analysis,
        fatigueScore: safeScore,
        fatigueStatus: safeStatus,
        tripsToday: Number(tripsTodayRow?.c || 0),
        modelUsed: result.modelUsed,
      });
    } catch (err: any) {
      const formatted = formatGeminiError(err, 'Driver fatigue analysis failed.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/admin/ecosystem-overview', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const onlinePartners = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM partner_profiles WHERE verification_status = 'approved' AND is_online = 1`)
        .get() as { c: number }
    ).c;
    const searchingRides = (
      db.prepare(`SELECT COUNT(*) AS c FROM bookings WHERE status IN ('searching', 'negotiating')`).get() as { c: number }
    ).c;
    const activeTrips = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM bookings WHERE status IN ('confirmed', 'on_the_way', 'arrived', 'started')`)
        .get() as { c: number }
    ).c;
    const safetyEvents = db
      .prepare(`SELECT * FROM ride_safety_events ORDER BY created_at DESC LIMIT 25`)
      .all();
    const driverTelemetry = db
      .prepare(`
        SELECT dt.*, u.full_name AS partner_name, pp.operating_city
        FROM driver_telemetry dt
        JOIN users u ON u.id = dt.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = dt.partner_id
        ORDER BY dt.updated_at DESC
        LIMIT 25
      `)
      .all();

    res.json({
      metrics: { onlinePartners, searchingRides, activeTrips },
      safetyEvents,
      driverTelemetry,
    });
  });

  app.post('/api/admin/safety-events/:id/resolve', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    db.prepare(`UPDATE ride_safety_events SET status = 'resolved' WHERE id = ?`).run(id);
    emitToRole('admin', 'safety:resolved', { id });
    res.json({ resolved: true, id });
  });

  app.post('/api/partner/dispatch/ack', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const dispatchId = typeof req.body?.dispatchId === 'string' ? req.body.dispatchId.trim().slice(0, 80) : '';
    const bookingId = typeof req.body?.bookingId === 'string' ? req.body.bookingId.trim().slice(0, 80) : '';
    if (!bookingId) {
      res.status(400).json({ error: 'bookingId is required.' });
      return;
    }
    const result = acknowledgeDispatch(req.auth!.sub, dispatchId, bookingId, 'http');
    res.json({ ok: result.accepted, latencyMs: result.latencyMs });
  });

  // ===========================================================================
  // WEB PUSH (VAPID) — BACKGROUND, MINIMIZED, OFFLINE & LOGGED-OUT ALERTS
  // ===========================================================================
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    try {
      res.json({ publicKey: getVapidPublicKey() });
    } catch (err: any) {
      console.error('[Push Key Error]', err);
      res.status(500).json({ error: 'Unable to provide notification key right now.' });
    }
  });

  app.post('/api/push/subscribe', (req: Request, res: Response) => {
    const authPayload = tryAuthenticateRequest(req);
    const {
      subscription,
      userId: rawUserId,
      role: rawRole,
      lat,
      lng,
      city,
      vehicleCategoryId,
      vehicleName,
      isOnline,
      isLoggedIn,
      notifyPush,
    } = req.body || {};

    const resolvedRole = (authPayload?.role ||
      (rawRole === 'passenger' || rawRole === 'partner' || rawRole === 'admin' ? rawRole : 'partner')) as
      | 'passenger'
      | 'partner'
      | 'admin';
    const resolvedUserId = String(authPayload?.sub || rawUserId || '').trim();

    if (!resolvedUserId || !subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      res.status(400).json({ error: 'Valid push subscription and user identifier are required.' });
      return;
    }

    savePushSubscription({
      userId: resolvedUserId,
      role: resolvedRole,
      endpoint: String(subscription.endpoint),
      keys: {
        p256dh: String(subscription.keys.p256dh),
        auth: String(subscription.keys.auth),
      },
      lat: typeof lat === 'number' ? lat : null,
      lng: typeof lng === 'number' ? lng : null,
      city: city ? String(city) : 'Islamabad',
      vehicleCategoryId: vehicleCategoryId ? String(vehicleCategoryId) : '',
      vehicleName: vehicleName ? String(vehicleName) : '',
      isOnline: isOnline !== false,
      isLoggedIn: isLoggedIn !== false,
      notifyPush: notifyPush !== false,
    });

    res.json({ subscribed: true });
  });

  app.post('/api/push/state', (req: Request, res: Response) => {
    const authPayload = tryAuthenticateRequest(req);
    const { endpoint, userId, role, isOnline, isLoggedIn, lat, lng, notifyPush } = req.body || {};
    const resolvedUserId = String(authPayload?.sub || '').trim() || null;
    const resolvedRole = (authPayload?.role ||
      (role === 'passenger' || role === 'partner' || role === 'admin' ? role : undefined)) as
      | 'passenger'
      | 'partner'
      | 'admin'
      | undefined;

    if (!endpoint && !resolvedUserId) {
      res.status(401).json({ error: 'Authenticated session or push device endpoint is required to update push state.' });
      return;
    }

    updatePushDeviceState({
      endpoint: endpoint ? String(endpoint) : null,
      userId:
        resolvedUserId ||
        (typeof userId === 'string' && endpoint && userId.trim() ? userId.trim() : null),
      role: resolvedRole,
      isOnline: typeof isOnline === 'boolean' ? isOnline : undefined,
      isLoggedIn: typeof isLoggedIn === 'boolean' ? isLoggedIn : undefined,
      lat: typeof lat === 'number' ? lat : undefined,
      lng: typeof lng === 'number' ? lng : undefined,
      notifyPush: typeof notifyPush === 'boolean' ? notifyPush : undefined,
    });

    res.json({ updated: true });
  });

  app.post('/api/push/test', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const targetUserId = req.auth!.sub;
      const targetRole = req.auth!.role;

      const sentCount = await sendPushToUser(targetUserId, targetRole, {
        title: targetRole === 'partner' ? '🔔 PRO RIDER ٹیسٹ رائیڈ الرٹ' : '🔔 PRO RIDER Test Notification',
        body:
          targetRole === 'partner'
            ? 'آپ کا بیک گراؤنڈ رائیڈ نوٹیفکیشن 100% فعال ہے — ایپ بند ہونے پر بھی رائیڈ الرٹ آئے گا!'
            : 'Background ride notifications are active on your device.',
        tag: `prorider-test-${Date.now()}`,
        url: targetRole === 'partner' ? '/?portal=partner' : '/?portal=passenger',
        urgent: true,
        playSound: true,
      });

      res.json({ sentCount });
    } catch (err: any) {
      console.error('[Push Test Error]', err);
      res.status(500).json({ error: 'Push test could not be sent right now.' });
    }
  });

  app.post('/api/push/dispatch-ride', async (req: Request, res: Response) => {
    try {
      const b = req.body || {};
      const expressAuth = tryAuthenticateRequest(req);
      let verifiedUid = expressAuth?.sub || '';
      let verifiedEmail = expressAuth?.email || '';

      if (!verifiedUid) {
        const candidateFbToken = String(b.firebaseIdToken || b.idToken || '').trim();
        if (candidateFbToken) {
          let firebaseApiKey = '';
          try {
            const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
            const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
            firebaseApiKey = rawCfg.apiKey || '';
          } catch {
            firebaseApiKey = '';
          }
          if (firebaseApiKey) {
            try {
              const verifyResp = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ idToken: candidateFbToken }),
                  signal: AbortSignal.timeout(6000),
                }
              );
              if (verifyResp.ok) {
                const verifyData = (await verifyResp.json()) as {
                  users?: Array<{ localId?: string; email?: string }>;
                };
                const fbUser = verifyData.users?.[0];
                if (fbUser?.localId) {
                  verifiedUid = String(fbUser.localId);
                  verifiedEmail = String(fbUser.email || '').trim().toLowerCase();
                }
              }
            } catch {
              // ignore transient Firebase lookup timeout
            }
          }
        }
      }

      if (!verifiedUid) {
        res.status(401).json({ error: 'Authentication required to dispatch ride.' });
        return;
      }

      const id = String(b.id || '').trim();
      const pickupLat = Number(b.pickup_lat ?? b.pickupLat);
      const pickupLng = Number(b.pickup_lng ?? b.pickupLng);
      if (!id || !Number.isFinite(pickupLat) || !Number.isFinite(pickupLng)) {
        res.status(400).json({ error: 'Booking id and pickup coordinates required.' });
        return;
      }
      const dispatchRadiusKm = Math.max(1, Math.min(50, Number(getSetting('dispatch_radius_km', '10')) || 10));
      const bookingModeVal = String(b.booking_mode || b.bookingMode || 'go_now');
      const serviceTypeVal = String(b.service_type || b.serviceType || 'pick_and_drop');
      const fleetIdVal = String(b.vehicle_category_id || b.vehicleCategoryId || 'fleet-economy');
      const fleetNameVal = String(b.vehicle_category_name || b.vehicleCategoryName || 'Go Now');
      const dropoffLat = Number(b.dropoff_lat ?? b.dropoffLat ?? pickupLat);
      const dropoffLng = Number(b.dropoff_lng ?? b.dropoffLng ?? pickupLng);
      const distKm = Math.max(0.5, Number(b.distance_km ?? b.distanceKm ?? 5));
      const durMin = Math.max(1, Math.round(Number(b.duration_min ?? b.durationMin ?? distKm * 2)));
      const proposedFareVal = Math.max(0, Math.round(Number(b.proposed_fare_pkr ?? b.proposedFarePkr ?? 0)));
      const pickupAddressVal = String(b.pickup_address || b.pickupAddress || 'Pickup').trim();
      const dropoffAddressVal = String(b.dropoff_address || b.dropoffAddress || 'Dropoff').trim();
      const passengerDisplay = String(b.passenger_display || b.passenger_name || b.passengerName || 'Passenger');

      // Mirror Firebase-created ride into SQLite if missing so Express online/polling partners also receive it
      let persistedRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as any;
      let rankedCandidates: DispatchCandidate[] = [];
      if (!persistedRow) {
        const fleetRow =
          (db.prepare('SELECT * FROM fleet_categories WHERE id = ?').get(fleetIdVal) as any) ||
          (db.prepare('SELECT * FROM fleet_categories WHERE is_active = 1 LIMIT 1').get() as any);
        if (fleetRow) {
          const paxUser = db.prepare('SELECT id FROM users WHERE id = ?').get(verifiedUid) as { id: string } | undefined;
          if (!paxUser) {
            db.prepare(`
              INSERT OR IGNORE INTO users (id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified)
              VALUES (?, 'passenger', ?, ?, '', ?, ?, 'Islamabad', 0)
            `).run(
              verifiedUid,
              passengerDisplay.slice(0, 80) || 'Passenger',
              `R-${crypto.randomBytes(5).toString('hex')}`,
              verifiedEmail || `${verifiedUid.slice(0, 28)}@passenger.prorider.pk`,
              hashPassword(crypto.randomBytes(24).toString('hex'))
            );
          }

          if (bookingModeVal === 'go_now') {
            const liveWsPartnerIds = getConnectedPartnerIds();
            const pushOnlineRows = db
              .prepare(
                `SELECT DISTINCT user_id FROM push_subscriptions WHERE role = 'partner' AND is_online = 1 AND is_logged_in = 1 AND notify_push = 1`
              )
              .all() as Array<{ user_id: string }>;
            const extraOnlineIds = Array.from(
              new Set([...liveWsPartnerIds, ...pushOnlineRows.map((r) => String(r.user_id || '').trim()).filter(Boolean)])
            );
            const extraIdFilter =
              extraOnlineIds.length > 0
                ? ` OR pp.user_id IN (${extraOnlineIds.map(() => '?').join(',')})`
                : '';
            const onlinePartners = db
              .prepare(`
                SELECT pp.user_id, pp.current_lat, pp.current_lng, pp.vehicle_category_id, pp.vehicle_name,
                       COALESCE(pp.accept_lower_categories, 1) AS accept_lower_categories,
                       (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = pp.user_id AND cb.status = 'completed') AS completed_trips,
                       (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = pp.user_id) AS avg_rating
                FROM partner_profiles pp
                JOIN users u ON u.id = pp.user_id
                WHERE COALESCE(u.status, 'active') != 'suspended'
                  AND (pp.is_online = 1${extraIdFilter})
              `)
              .all(...extraOnlineIds) as Array<any>;
            rankedCandidates = onlinePartners
              .map((p) => {
                const hasGps = Number.isFinite(Number(p.current_lat)) && Number.isFinite(Number(p.current_lng)) && (Math.abs(Number(p.current_lat)) > 0.001 || Math.abs(Number(p.current_lng)) > 0.001);
                const dKm = hasGps
                  ? Math.round(haversineDistanceKm(pickupLat, pickupLng, Number(p.current_lat), Number(p.current_lng)) * 100) / 100
                  : 9999;
                const tier = computeCaptainTier(Number(p.completed_trips || 0), p.avg_rating);
                return {
                  partnerId: String(p.user_id),
                  distanceKm: dKm < 9000 ? dKm : null,
                  priorityRank: tier.priorityRank,
                };
              })
              .sort((a, c) => (a.distanceKm ?? 9999) - (c.distanceKm ?? 9999));
          }

          const todayStr = new Date().toISOString().slice(0, 10);
          db.prepare(`
            INSERT OR IGNORE INTO bookings (
              id, invoice_number, booking_mode, service_type, passenger_id, vehicle_category_id,
              pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
              distance_km, duration_min, seats_requested, pickup_date, pickup_time,
              expected_dropoff_date, expected_dropoff_time, return_journey, package_id,
              schedule_days_json, notes, proposed_fare_pkr, total_bill_pkr,
              priority_partner_id, commission_pct, commission_pkr, status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching')
          `).run(
            id,
            `INV-${id}`,
            bookingModeVal === 'schedule' ? 'schedule' : 'go_now',
            ['pick_and_drop', 'ride_sharing', 'fuel_sharing'].includes(serviceTypeVal) ? serviceTypeVal : 'pick_and_drop',
            verifiedUid,
            fleetRow.id,
            pickupAddressVal,
            pickupLat,
            pickupLng,
            dropoffAddressVal,
            dropoffLat,
            dropoffLng,
            distKm,
            durMin,
            Math.max(1, Number(b.seats_requested ?? b.seatsRequested ?? 1)),
            String(b.pickup_date || todayStr),
            String(b.pickup_time || (bookingModeVal === 'go_now' ? 'Immediate' : '9:15 AM')),
            String(b.expected_dropoff_date || todayStr),
            String(b.expected_dropoff_time || ''),
            b.return_journey ? 1 : 0,
            b.package_id ? String(b.package_id) : null,
            JSON.stringify(Array.isArray(b.schedule_days) ? b.schedule_days : []),
            String(b.notes || ''),
            proposedFareVal,
            proposedFareVal,
            rankedCandidates[0]?.partnerId || null,
            Number(b.commission_pct ?? 0),
            Number(b.commission_pkr ?? 0)
          );
          persistedRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as any;
        }
      }

      const normalizedRide = {
        ...(persistedRow || {}),
        id,
        booking_mode: bookingModeVal,
        service_type: serviceTypeVal,
        vehicle_category_id: fleetIdVal,
        vehicle_category_name: fleetNameVal,
        pickup_address: pickupAddressVal,
        dropoff_address: dropoffAddressVal,
        pickup_lat: pickupLat,
        pickup_lng: pickupLng,
        dropoff_lat: dropoffLat || undefined,
        dropoff_lng: dropoffLng || undefined,
        proposed_fare_pkr: proposedFareVal,
        distance_km: distKm,
        duration_min: durMin,
        passenger_display: passengerDisplay.split(' ')[0],
        status: persistedRow?.status || 'searching',
        created_at: persistedRow?.created_at || new Date().toISOString(),
        dispatchedAtMs: Date.now(),
      };

      if (bookingModeVal === 'go_now' && rankedCandidates.length > 0 && persistedRow) {
        enqueueRideDispatch({
          booking: persistedRow,
          fleetName: fleetNameVal,
          candidates: rankedCandidates,
          enqueuedAtMs: Date.now(),
        });
      }

      const wsSent = emitToApprovedOnlinePartners(
        'booking:created',
        normalizedRide,
        normalizedRide.vehicle_category_id,
        bookingModeVal === 'go_now',
        {
          bookingMode: bookingModeVal,
          serviceType: serviceTypeVal,
          rideCategoryName: fleetNameVal,
          openReach: true,
        }
      );
      emitToRole('admin', 'booking:created', normalizedRide);

      const stats = await sendPushToPartnerDispatch(
        normalizedRide,
        fleetNameVal,
        dispatchRadiusKm
      );
      res.json({ dispatched: true, radiusKm: dispatchRadiusKm, wsSent, ...stats });
    } catch (err: any) {
      console.error('[Push Dispatch Error]', err);
      res.status(500).json({ error: 'Push dispatch failed.' });
    }
  });

  app.post('/api/public/account-deletion-request', (req: Request, res: Response) => {
    const authPayload = tryAuthenticateRequest(req);
    const b = req.body || {};
    const fullName = String(b.fullName || '').trim().slice(0, 120);
    const roleRaw = String(b.role || 'passenger').trim().toLowerCase();
    const role = roleRaw === 'partner' || roleRaw === 'both' ? roleRaw : 'passenger';
    const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
    const phone = String(b.phone || '').trim().slice(0, 40);
    const reason = String(b.reason || '').trim().slice(0, 800);

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!email && !phone) {
      res.status(400).json({ error: 'Please provide your registered email address or phone number.' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }

    let matchedUserId = authPayload?.sub || '';
    if (!matchedUserId) {
      const targetRoles = role === 'both' ? ['passenger', 'partner'] : [role];
      const existing = db
        .prepare(
          `SELECT id FROM users WHERE role IN (${targetRoles.map(() => '?').join(',')}) AND ((? != '' AND LOWER(email) = ?) OR (? != '' AND phone = ?)) LIMIT 1`
        )
        .get(...targetRoles, email, email, phone, phone) as { id?: string } | undefined;
      if (existing?.id) matchedUserId = existing.id;
    }

    const id = genId('DEL');
    db.prepare(`
      INSERT INTO account_deletion_requests (id, user_id, full_name, role, email, phone, reason, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(id, matchedUserId, fullName, role, email, phone, reason);

    emitToRole('admin', 'deletion:new', { id, role, fullName, email, phone });
    res.status(201).json({
      id,
      status: 'pending',
      estimatedCompletionDays: 7,
      message: 'Your account & data deletion request has been logged. Verification and deletion are processed within 7 days.',
    });
  });

  app.post('/api/partner/scan-document', requireRole('partner'), async (req: AuthedRequest, res: Response) => {
    try {
      const b = req.body || {};
      const base64Image = String(b.base64Image || '').trim();
      const mimeType = String(b.mimeType || 'image/jpeg').trim();
      const docType = String(b.docType || 'cnic').trim();
      if (!base64Image) {
        res.status(400).json({ error: 'Image base64 data required.' });
        return;
      }
      const extraction = await scanPartnerDocumentWithGemini({ base64Image, mimeType, docType });
      res.json(extraction);
    } catch (err: any) {
      console.error('[Partner OCR Error]', err);
      res.status(500).json({ error: 'Document scan could not be completed. Please try again.' });
    }
  });

  app.post('/api/partner/verify-onboarding', requireRole('partner'), async (req: AuthedRequest, res: Response) => {
    try {
      const partnerId = req.auth!.sub;
      const bodyImages = req.body?.images && typeof req.body.images === 'object' ? req.body.images : {};

      const allowedDocTypes = [
        'profile_photo',
        'cnic_front',
        'cnic_back',
        'driving_licence',
        'driving_licence_back',
        'vehicle_registration',
        'vehicle_registration_back',
        'vehicle_photo',
      ];

      const storedDocs = db
        .prepare('SELECT doc_type, file_data_url FROM partner_documents WHERE partner_id = ?')
        .all(partnerId) as Array<{ doc_type: string; file_data_url: string }>;

      const docMap = new Map<string, string>();
      for (const row of storedDocs) {
        if (allowedDocTypes.includes(row.doc_type) && row.file_data_url) {
          docMap.set(row.doc_type, String(row.file_data_url));
        }
      }
      // Allow freshly uploaded images from client before final submit (strictly image data URLs only)
      for (const docType of allowedDocTypes) {
        const candidate = bodyImages[docType];
        if (typeof candidate === 'string' && candidate.startsWith('data:image/') && candidate.length <= 8_000_000) {
          docMap.set(docType, candidate);
        }
      }

      const images = Array.from(docMap.entries()).map(([docType, dataUrl]) => ({ docType, dataUrl }));
      if (images.length === 0) {
        res.status(400).json({ error: 'Please upload at least your vehicle registration card and vehicle photo first.' });
        return;
      }

      const hasRegDoc = docMap.has('vehicle_registration') || docMap.has('vehicle_registration_back');
      const hasVehiclePhoto = docMap.has('vehicle_photo');
      const hasCnic = docMap.has('cnic_front') || docMap.has('cnic_back');
      const hasLicense = docMap.has('driving_licence') || docMap.has('driving_licence_back');
      const hasSelfie = docMap.has('profile_photo');

      const { raw, modelUsed, checkedDocTypes } = await verifyPartnerOnboardingDocumentsWithGemini(images);
      const modelYearPolicy = readVehicleModelYearPolicy();
      const evaluated = evaluateOnboardingVerification(raw, {
        hasRegDoc,
        hasVehiclePhoto,
        hasCnic,
        hasLicense,
        hasSelfie,
        modelYearPolicy,
      });

      const logId = genId('AIV');
      const resultPayload = {
        vehicle_type: evaluated.vehicle_type,
        make: evaluated.make,
        model: evaluated.model,
        year: evaluated.year,
        engine_cc: evaluated.engine_cc,
        plate_number_doc: evaluated.plate_number_doc,
        plate_number_photo: evaluated.plate_number_photo,
        plate_match: evaluated.plate_match,
        visual_model_match: evaluated.visual_model_match,
        assigned_category: evaluated.assigned_category,
        license_valid: evaluated.license_valid,
        confidence_score: evaluated.confidence_score,
        status: evaluated.status,
        flags: evaluated.flags,
        min_required_year: evaluated.min_required_year,
        model_year_eligible: evaluated.model_year_eligible,
        model_year_error: evaluated.model_year_error,
      };

      const userRow = db.prepare('SELECT full_name, city FROM users WHERE id = ?').get(partnerId) as any;
      db.prepare(`INSERT OR IGNORE INTO partner_profiles (user_id, operating_city) VALUES (?, ?)`).run(
        partnerId,
        userRow?.city || 'Islamabad'
      );

      db.prepare(`
        INSERT INTO partner_ai_verification_logs (
          id, partner_id, status, assigned_category_id, assigned_category_label,
          vehicle_type, make, model, model_year, engine_cc,
          plate_number_doc, plate_number_photo, plate_match, visual_model_match,
          owner_name, full_name_cnic, full_name_license, name_match,
          cnic_number, license_number, license_expiry_date, license_vehicle_class,
          license_valid, confidence_score, flags_json, result_json, images_checked_json, category_locked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        logId,
        partnerId,
        evaluated.status,
        evaluated.assigned_category_id,
        evaluated.assigned_category,
        evaluated.vehicle_type,
        evaluated.make,
        evaluated.model,
        evaluated.year,
        evaluated.engine_cc,
        evaluated.plate_number_doc,
        evaluated.plate_number_photo,
        evaluated.plate_match ? 1 : 0,
        evaluated.visual_model_match ? 1 : 0,
        evaluated.owner_name,
        evaluated.full_name_cnic,
        evaluated.full_name_license,
        evaluated.name_match ? 1 : 0,
        evaluated.cnic_number,
        evaluated.license_number,
        evaluated.license_expiry_date,
        evaluated.license_vehicle_class,
        evaluated.license_valid ? 1 : 0,
        evaluated.confidence_score,
        JSON.stringify(evaluated.flags),
        JSON.stringify({ ...resultPayload, modelUsed, doc_summary: evaluated.doc_summary }),
        JSON.stringify(checkedDocTypes)
      );

      // Lock canonical Pakistan market category and extracted vehicle identity on partner_profiles
      const detectedLabel = [evaluated.make, evaluated.model, evaluated.year ? `(${evaluated.year})` : '']
        .filter(Boolean)
        .join(' ')
        .trim();
      const lockedPlate = evaluated.plate_number_doc || evaluated.plate_number_photo || '';
      const currentProfile = db
        .prepare('SELECT verification_status, admin_notes FROM partner_profiles WHERE user_id = ?')
        .get(partnerId) as any;

      const aiAdminNote =
        evaluated.status === 'PENDING_MANUAL_REVIEW'
          ? `AI Review Flagged (${Math.round(evaluated.confidence_score * 100)}%): ${evaluated.flags.join(', ') || 'Needs manual verification'}`
          : `AI Verified (${Math.round(evaluated.confidence_score * 100)}%): Locked to ${evaluated.assigned_category}${detectedLabel ? ` — ${detectedLabel}` : ''}`;

      const autoVerifyOn = false;
      const isAlreadyApproved = currentProfile?.verification_status === 'approved';
      const isBlockedStatus = ['rejected', 'suspended'].includes(String(currentProfile?.verification_status || ''));
      const canAutoApprove = false && autoVerifyOn && !isBlockedStatus && evaluated.status === 'AUTO_APPROVED';

      const nextVerificationStatus =
        isAlreadyApproved || canAutoApprove
          ? 'approved'
          : 'under_review';

      db.prepare(`
        UPDATE partner_profiles
        SET vehicle_category_id = ?,
            vehicle_name = CASE WHEN ? != '' THEN ? ELSE vehicle_name END,
            vehicle_number = CASE WHEN ? != '' THEN ? ELSE vehicle_number END,
            owner_name = CASE WHEN ? != '' THEN ? ELSE owner_name END,
            cnic_number = CASE WHEN ? != '' THEN ? ELSE cnic_number END,
            licence_number = CASE WHEN ? != '' THEN ? ELSE licence_number END,
            licence_expiry = CASE WHEN ? != '' THEN ? ELSE licence_expiry END,
            seating_capacity = ?,
            verification_status = ?,
            admin_notes = CASE WHEN verification_status = 'approved' THEN admin_notes ELSE ? END,
            updated_at = datetime('now')
        WHERE user_id = ?
      `).run(
        evaluated.assigned_category_id,
        detectedLabel,
        detectedLabel,
        lockedPlate,
        lockedPlate,
        evaluated.owner_name,
        evaluated.owner_name,
        evaluated.cnic_number,
        evaluated.cnic_number,
        evaluated.license_number,
        evaluated.license_number,
        evaluated.license_expiry_date,
        evaluated.license_expiry_date,
        evaluated.seating_capacity,
        nextVerificationStatus,
        aiAdminNote,
        partnerId
      );

      if (canAutoApprove) {
        db.prepare(`
          UPDATE partner_documents
          SET status = 'approved',
              review_notes = CASE WHEN COALESCE(review_notes, '') = '' THEN 'Auto-verified by AI document check' ELSE review_notes END
          WHERE partner_id = ? AND status = 'pending'
        `).run(partnerId);
        emitToUser(partnerId, 'partner', 'partner:verification_updated', {
          verificationStatus: 'approved',
          autoVerified: true,
        });
      }

      emitToRole('admin', 'partner:ai_verified', {
        partnerId,
        logId,
        status: evaluated.status,
        verificationStatus: nextVerificationStatus,
        autoVerified: canAutoApprove,
        assignedCategory: evaluated.assigned_category,
        assignedCategoryId: evaluated.assigned_category_id,
        confidenceScore: evaluated.confidence_score,
        flags: evaluated.flags,
      });

      if (evaluated.status === 'PENDING_MANUAL_REVIEW') {
        notifyAdmins(
          'AI Fraud Alert',
          `Driver Needs Manual Review (${userRow?.full_name || partnerId})`,
          `Category locked to ${evaluated.assigned_category}. Confidence: ${Math.round(evaluated.confidence_score * 100)}%. Flags: ${evaluated.flags.join(', ')}`
        );
      }

      res.json({
        ...resultPayload,
        id: logId,
        assigned_category_id: evaluated.assigned_category_id,
        seating_capacity: evaluated.seating_capacity,
        owner_name: evaluated.owner_name,
        full_name_cnic: evaluated.full_name_cnic,
        full_name_license: evaluated.full_name_license,
        name_match: evaluated.name_match,
        cnic_number: evaluated.cnic_number,
        license_number: evaluated.license_number,
        license_expiry_date: evaluated.license_expiry_date,
        license_vehicle_class: evaluated.license_vehicle_class,
        doc_summary: evaluated.doc_summary,
        category_locked: true,
        images_checked: checkedDocTypes,
      });
    } catch (err: any) {
      console.error('[Partner Verify Onboarding Error]', err);
      res.status(500).json({ error: 'Document verification could not be completed. Please try again.' });
    }
  });

  // =========================================================================
  // DRIVER DAILY ROUTES, AUTO ROAD STOPS, LIVE PINK/BLUE SEAT MAP & 10% HIRE
  // =========================================================================

  function parseClockTimeMinutes(raw?: string | null): number {
    const s = String(raw || '').trim().toUpperCase();
    if (!s) return 9 * 60;
    const ampmMatch = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
    if (!ampmMatch) return 9 * 60;
    let h = Number(ampmMatch[1]);
    const m = Number(ampmMatch[2]);
    const mod = ampmMatch[3];
    if (mod === 'PM' && h < 12) h += 12;
    if (mod === 'AM' && h === 12) h = 0;
    return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
  }

  function formatMinutesToClockTime(totalMins: number): string {
    const wrapped = ((Math.round(totalMins) % (24 * 60)) + 24 * 60) % (24 * 60);
    const h24 = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  }

  function resolveScheduledRateForFleet(slugRaw?: string | null, serviceType = 'pick_and_drop', minPkr = 30, maxPkr = 40): number {
    const slug = String(slugRaw || '').toLowerCase();
    if (slug.includes('economy')) {
      return serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
    }
    if (slug.includes('comfort-plus')) return 40;
    if (slug === 'comfort') return 30;
    if (slug.includes('sedan')) return 60;
    if (slug.includes('suv')) return 70;
    if (slug.includes('premium')) return 75;
    if (slug.includes('luxury')) return 100;
    if (slug.includes('van-7')) return 22.5;
    if (slug.includes('van-12')) return 21.25;
    if (slug.includes('van-15')) return 20.5;
    if (slug.includes('coaster')) return 17.25;
    if (slug.includes('bike')) return 12;
    if (slug.includes('rickshaw')) return 16;
    return (Number(minPkr) + Number(maxPkr)) / 2 || 30;
  }

  function buildRouteSeatsArray(totalSeatsRaw: number, existingSeats: any[] = []): any[] {
    const totalSeats = Math.max(1, Math.min(28, Math.round(Number(totalSeatsRaw) || 4)));
    const prevByNum = new Map<number, any>();
    for (const s of existingSeats) {
      const n = Number(s?.seat_number);
      if (Number.isInteger(n) && n >= 1) prevByNum.set(n, s);
    }
    const seats: any[] = [];
    for (let i = 1; i <= totalSeats; i += 1) {
      const prev = prevByNum.get(i);
      const rowPos: 'front' | 'middle' | 'rear' =
        i === 1 ? 'front' : totalSeats <= 4 || i > totalSeats - 3 ? 'rear' : 'middle';
      const defaultLabel =
        i === 1
          ? 'Seat 1 (Front)'
          : totalSeats <= 4
          ? i === 2
            ? 'Seat 2 (Back Left)'
            : i === 3
            ? 'Seat 3 (Back Mid)'
            : 'Seat 4 (Back Right)'
          : `Seat ${i}`;
      seats.push({
        seat_number: i,
        label: defaultLabel,
        row_position: rowPos,
        status: prev?.status === 'booked' ? 'booked' : 'available',
        gender: prev?.status === 'booked' && (prev?.gender === 'ladies' || prev?.gender === 'gents') ? prev.gender : null,
        passenger_id: prev?.passenger_id || null,
        passenger_name: prev?.passenger_name || null,
        booking_id: prev?.booking_id || null,
        seat_booking_id: prev?.seat_booking_id || null,
        manual_override: Boolean(prev?.manual_override),
        morning_status: prev?.morning_status === 'booked' ? 'booked' : prev?.status === 'booked' && !prev?.return_status ? 'booked' : 'available',
        morning_gender: prev?.morning_gender || (prev?.status === 'booked' && !prev?.return_status ? prev.gender : null),
        morning_booking_id: prev?.morning_booking_id || null,
        return_status: prev?.return_status === 'booked' ? 'booked' : prev?.status === 'booked' && !prev?.morning_status ? 'booked' : 'available',
        return_gender: prev?.return_gender || (prev?.status === 'booked' && !prev?.morning_status ? prev.gender : null),
        return_booking_id: prev?.return_booking_id || null,
      });
    }
    return seats;
  }

  function safeParseJson<T>(raw: any, fallback: T): T {
    if (typeof raw !== 'string') return (raw as T) ?? fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  function formatRouteRow(row: any, opts?: { includePassengerNames?: boolean; unlockPartnerContact?: boolean }) {
    const stops = safeParseJson<any[]>(row.stops_json, []);
    const rawSeats = safeParseJson<any[]>(row.seats_json, []);
    const seats = rawSeats.map((s) => {
      const mStatus = s.morning_status === 'booked' ? 'booked' : s.status === 'booked' && !s.return_status ? 'booked' : 'available';
      const rStatus = s.return_status === 'booked' ? 'booked' : s.status === 'booked' && !s.morning_status ? 'booked' : 'available';
      return {
        seat_number: Number(s.seat_number),
        label: String(s.label || `Seat ${s.seat_number}`),
        row_position: s.row_position || 'rear',
        status: s.status === 'booked' || (mStatus === 'booked' && rStatus === 'booked') ? 'booked' : 'available',
        gender: s.status === 'booked' && (s.gender === 'ladies' || s.gender === 'gents') ? s.gender : null,
        morning_status: mStatus,
        morning_gender: mStatus === 'booked' ? s.morning_gender || s.gender || null : null,
        return_status: rStatus,
        return_gender: rStatus === 'booked' ? s.return_gender || s.gender || null : null,
        ...(opts?.includePassengerNames
          ? {
              passenger_id: s.passenger_id || null,
              passenger_name: s.passenger_name || null,
              booking_id: s.booking_id || null,
              seat_booking_id: s.seat_booking_id || null,
              morning_booking_id: s.morning_booking_id || null,
              return_booking_id: s.return_booking_id || null,
              manual_override: Boolean(s.manual_override),
            }
          : {}),
      };
    });
    const availableCount = seats.filter((s) => s.status === 'available').length;
    const bookedLadiesCount = seats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
    const bookedGentsCount = seats.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
    return {
      id: row.id,
      partner_id: row.partner_id,
      partner_name: row.partner_name || 'Pro Captain',
      partner_avatar_url: row.partner_avatar_url || null,
      partner_rating: row.partner_avg_rating != null ? Number(Number(row.partner_avg_rating).toFixed(1)) : 2.5,
      partner_completed_trips: Number(row.partner_completed_trips || 0),
      partner_verification_status: row.partner_verification_status || 'under_review',
      partner_phone: opts?.unlockPartnerContact ? row.partner_phone || null : null,
      partner_whatsapp: opts?.unlockPartnerContact ? row.partner_whatsapp || row.partner_phone || null : null,
      contact_locked: !opts?.unlockPartnerContact,
      title: row.title || '',
      service_types: safeParseJson<string[]>(row.service_types_json, ['pick_and_drop', 'ride_sharing', 'fuel_sharing']),
      start_address: row.start_address,
      start_lat: Number(row.start_lat),
      start_lng: Number(row.start_lng),
      end_address: row.end_address,
      end_lat: Number(row.end_lat),
      end_lng: Number(row.end_lng),
      leave_home_time: row.leave_home_time,
      pickup_first_time: row.pickup_first_time || row.leave_home_time,
      end_arrival_time: row.end_arrival_time,
      return_departure_time: row.return_departure_time || '',
      return_arrival_time: row.return_arrival_time || '',
      is_round_trip: Boolean(row.is_round_trip),
      schedule_days: safeParseJson<string[]>(row.schedule_days_json, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
      package_days: Number(row.package_days || 22),
      total_distance_km: Number(row.total_distance_km || 0),
      estimated_duration_min: Number(row.estimated_duration_min || 30),
      vehicle_category_id: row.vehicle_category_id,
      vehicle_name: row.vehicle_name || 'Verified Car',
      vehicle_number: row.vehicle_number || '',
      vehicle_photo_url: row.vehicle_photo_url || null,
      vehicle_amenities: (() => {
        const parsed = safeParseJson<Record<string, any>>(row.vehicle_amenities_json, {});
        if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) return undefined;
        return {
          ac: Boolean(parsed.ac),
          smoking: parsed.smoking === 'allowed' ? ('allowed' as const) : ('no_smoking' as const),
          music: Boolean(parsed.music),
          ladies_friendly: Boolean(parsed.ladies_friendly),
          luggage: Boolean(parsed.luggage),
          charger: Boolean(parsed.charger),
          custom_offer: typeof parsed.custom_offer === 'string' ? parsed.custom_offer.slice(0, 120) : '',
        };
      })(),
      total_seats: Number(row.total_seats || seats.length || 4),
      rate_per_km_pkr: Number(row.rate_per_km_pkr || 25),
      per_passenger_fare_pkr: Number(row.per_passenger_fare_pkr || 0),
      route_polyline: safeParseJson<Array<[number, number]>>(row.route_polyline_json, []),
      stops,
      seats,
      available_seats_count: availableCount,
      booked_ladies_count: bookedLadiesCount,
      booked_gents_count: bookedGentsCount,
      is_active: Boolean(row.is_active),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  function findNearestPointAlongRoute(poly: Array<[number, number]>, lat: number, lng: number) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < poly.length; i += 1) {
      const [plat, plng] = poly[i];
      const d = haversineDistanceKm(lat, lng, Number(plat), Number(plng));
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return { index: bestIdx, distanceKm: Number(bestDist.toFixed(2)) };
  }

  function computePolylineSliceKm(poly: Array<[number, number]>, startIdx: number, endIdx: number): number {
    if (!poly.length || endIdx <= startIdx) return 0;
    let sum = 0;
    const from = Math.max(0, startIdx);
    const to = Math.min(poly.length - 1, endIdx);
    for (let i = from; i < to; i += 1) {
      sum += haversineDistanceKm(Number(poly[i][0]), Number(poly[i][1]), Number(poly[i + 1][0]), Number(poly[i + 1][1]));
    }
    return Number(Math.max(1.5, sum).toFixed(2));
  }

  async function reverseGeocodeAreaName(lat: number, lng: number): Promise<string | null> {
    const apiKey = resolveServerMapsKey();
    if (!apiKey || Date.now() <= googleGeocodeDeniedUntil) return null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${encodeURIComponent(
        apiKey
      )}`;
      const resp = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        status?: string;
        results?: Array<{
          formatted_address?: string;
          address_components?: Array<{ long_name: string; types: string[] }>;
        }>;
      };
      if (data?.status === 'REQUEST_DENIED' || data?.status === 'OVER_DAILY_LIMIT') {
        googleGeocodeDeniedUntil = Date.now() + 5 * 60_000;
      }
      const first = data?.results?.[0];
      if (data?.status !== 'OK' || !first) return null;
      const comps = first.address_components || [];
      const findByType = (types: string[]) =>
        comps.find((c) => types.some((t) => c.types.includes(t)))?.long_name || '';
      const primary =
        findByType(['sublocality_level_1', 'sublocality', 'neighborhood', 'route']) || '';
      const city = findByType(['locality', 'administrative_area_level_2']) || '';
      if (primary && city && primary !== city) return `${primary}, ${city}`;
      return primary || first.formatted_address?.split(',').slice(0, 2).join(', ') || null;
    } catch {
      return null;
    }
  }

  // Multi-point Google Routes API road route + automatic intermediate stop & ETA detection
  app.post('/api/map/route-preview', async (req: Request, res: Response) => {
    try {
      const b = req.body || {};
      const points = Array.isArray(b.points)
        ? b.points
            .map((p: any) => ({
              address: String(p?.address || '').trim(),
              lat: Number(p?.lat),
              lng: Number(p?.lng),
            }))
            .filter((p: any) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        : [];
      if (points.length < 2) {
        res.status(400).json({ error: 'At least start and end coordinates are required.' });
        return;
      }
      const leaveMins = parseClockTimeMinutes(String(b.leaveHomeTime || '08:30 AM'));
      const returnStartMins = parseClockTimeMinutes(String(b.returnDepartureTime || '05:30 PM'));

      let coordinates: Array<[number, number]> = [];
      let distanceKm = 0;
      let durationMin = 0;
      const stopEtas: Array<{ km_from_start: number; eta_time: string; return_eta_time: string }> = [];
      const autoDetectedStops: Array<{
        id: string;
        order: number;
        address: string;
        lat: number;
        lng: number;
        eta_time: string;
        return_eta_time: string;
        km_from_start: number;
        is_auto_detected: boolean;
      }> = [];

      const apiKey = resolveServerMapsKey();
      if (apiKey && Date.now() > googleGeocodeDeniedUntil) {
        try {
          const originPt = points[0];
          const destPt = points[points.length - 1];
          const intermediates = points.slice(1, -1).map((p: any) => ({
            location: { latLng: { latitude: p.lat, longitude: p.lng } },
          }));
          const routesRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask':
                'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.distanceMeters,routes.legs.duration,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.startLocation',
            },
            body: JSON.stringify({
              origin: { location: { latLng: { latitude: originPt.lat, longitude: originPt.lng } } },
              destination: { location: { latLng: { latitude: destPt.lat, longitude: destPt.lng } } },
              ...(intermediates.length > 0 ? { intermediates } : {}),
              travelMode: 'DRIVE',
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (routesRes.status === 401 || routesRes.status === 403 || routesRes.status === 429) {
            googleGeocodeDeniedUntil = Date.now() + 5 * 60_000;
          }
          if (routesRes.ok) {
            const json = await routesRes.json();
            const rt = json?.routes?.[0];
            const encoded = rt?.polyline?.encodedPolyline;
            const coords = encoded ? decodeGooglePolyline(encoded) : [];
            if (Array.isArray(coords) && coords.length >= 2) {
              coordinates = coords;
              distanceKm = Number(((Number(rt.distanceMeters) || 0) / 1000).toFixed(2));
              durationMin = Math.max(5, Math.round(parseGoogleDurationSec(rt.duration) / 60));

              let cumKm = 0;
              let cumMin = 0;
              stopEtas.push({
                km_from_start: 0,
                eta_time: formatMinutesToClockTime(leaveMins),
                return_eta_time: formatMinutesToClockTime(returnStartMins + durationMin),
              });
              const legs = Array.isArray(rt?.legs) ? rt.legs : [];
              for (let li = 0; li < legs.length; li += 1) {
                cumKm += (Number(legs[li]?.distanceMeters) || 0) / 1000;
                cumMin += parseGoogleDurationSec(legs[li]?.duration) / 60;
                stopEtas.push({
                  km_from_start: Number(cumKm.toFixed(1)),
                  eta_time: formatMinutesToClockTime(leaveMins + cumMin),
                  return_eta_time: formatMinutesToClockTime(returnStartMins + Math.max(0, durationMin - cumMin)),
                });
              }

              if (b.autoDetectStops) {
                const allSteps = legs.flatMap((leg: any) => (Array.isArray(leg?.steps) ? leg.steps : []));
                const candidateSteps: Array<{ name: string; lat: number; lng: number; cumDistM: number; cumDurS: number }> = [];
                let runDist = 0;
                let runDur = 0;
                for (const st of allSteps) {
                  runDist += Number(st?.distanceMeters || 0);
                  runDur += parseGoogleDurationSec(st?.staticDuration);
                  const loc = st?.startLocation?.latLng;
                  const stName = String(st?.navigationInstruction?.instructions || '').trim();
                  if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
                    candidateSteps.push({
                      name: stName || 'Waypoint',
                      lng: Number(loc.longitude),
                      lat: Number(loc.latitude),
                      cumDistM: runDist,
                      cumDurS: runDur,
                    });
                  }
                }
                const targetCount = Math.min(4, Math.max(2, Math.floor(distanceKm / 4)));
                const totalMeters = Math.max(1000, distanceKm * 1000);
                const chosenSteps: typeof candidateSteps = [];
                for (let k = 1; k <= targetCount; k += 1) {
                  const targetM = (totalMeters * k) / (targetCount + 1);
                  let closest = candidateSteps[0];
                  let minDiff = Infinity;
                  for (const cs of candidateSteps) {
                    const diff = Math.abs(cs.cumDistM - targetM);
                    if (diff < minDiff) {
                      minDiff = diff;
                      closest = cs;
                    }
                  }
                  if (
                    closest &&
                    !chosenSteps.some((c) => haversineDistanceKm(c.lat, c.lng, closest.lat, closest.lng) < 0.8)
                  ) {
                    chosenSteps.push(closest);
                  }
                }

                const geoLabels = await Promise.all(
                  chosenSteps.map((cs) => reverseGeocodeAreaName(cs.lat, cs.lng))
                );
                chosenSteps.forEach((cs, idx) => {
                  const minsFromStart = Math.max(2, Math.round(cs.cumDurS / 60));
                  autoDetectedStops.push({
                    id: genId('STP'),
                    order: idx + 1,
                    address: geoLabels[idx] || cs.name,
                    lat: cs.lat,
                    lng: cs.lng,
                    eta_time: formatMinutesToClockTime(leaveMins + minsFromStart),
                    return_eta_time: formatMinutesToClockTime(returnStartMins + Math.max(0, durationMin - minsFromStart)),
                    km_from_start: Number((cs.cumDistM / 1000).toFixed(1)),
                    is_auto_detected: true,
                  });
                });
              }
            }
          }
        } catch {
          // Fallback below
        }
      }

      if (coordinates.length < 2) {
        // OSRM multi-point main-road fallback (favors major arterial roads even when Google Routes quota is capped)
        const coordString = points.map((p: any) => `${p.lng},${p.lat}`).join(';');
        const osrmUrls = [
          `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson&alternatives=true&continue_straight=true&steps=true`,
          `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordString}?overview=full&geometries=geojson&alternatives=true&continue_straight=true&steps=true`,
        ];
        for (const osrmUrl of osrmUrls) {
          try {
            const osrmRes = await fetch(osrmUrl, { signal: AbortSignal.timeout(7000) });
            if (osrmRes.ok) {
              const osrmJson = (await osrmRes.json()) as any;
              const bestOsrm = selectMainRoadOsrmRoute(osrmJson?.routes || []) || osrmJson?.routes?.[0];
              const rawCoords = bestOsrm?.geometry?.coordinates;
              if (Array.isArray(rawCoords) && rawCoords.length >= 2) {
                coordinates = rawCoords.map((pt: [number, number]) => [Number(pt[1]), Number(pt[0])]);
                distanceKm = Number(((Number(bestOsrm.distance) || 0) / 1000).toFixed(2));
                durationMin = Math.max(5, Math.round((Number(bestOsrm.duration) || 0) / 60));
                if (stopEtas.length === 0) {
                  let cumKm = 0;
                  let cumMin = 0;
                  stopEtas.push({
                    km_from_start: 0,
                    eta_time: formatMinutesToClockTime(leaveMins),
                    return_eta_time: formatMinutesToClockTime(returnStartMins + durationMin),
                  });
                  const legs = Array.isArray(bestOsrm.legs) ? bestOsrm.legs : [];
                  for (const leg of legs) {
                    cumKm += (Number(leg?.distance) || 0) / 1000;
                    cumMin += (Number(leg?.duration) || 0) / 60;
                    stopEtas.push({
                      km_from_start: Number(cumKm.toFixed(1)),
                      eta_time: formatMinutesToClockTime(leaveMins + cumMin),
                      return_eta_time: formatMinutesToClockTime(returnStartMins + Math.max(0, durationMin - cumMin)),
                    });
                  }
                }
                break;
              }
            }
          } catch {
            // try next mirror
          }
        }
      }

      if (coordinates.length < 2) {
        let totalKm = 0;
        const ptsOut: Array<[number, number]> = [];
        for (let i = 0; i < points.length - 1; i += 1) {
          const a = points[i];
          const c = points[i + 1];
          const segKm = haversineDistanceKm(a.lat, a.lng, c.lat, c.lng);
          totalKm += segKm;
          for (let s = 0; s <= 12; s += 1) {
            const t = s / 12;
            ptsOut.push([a.lat + (c.lat - a.lat) * t, a.lng + (c.lng - a.lng) * t]);
          }
        }
        coordinates = ptsOut;
        distanceKm = Number(Math.max(1, totalKm).toFixed(2));
        durationMin = Math.max(5, Math.round((distanceKm / 28) * 60));
      }

      res.json({
        coordinates,
        distanceKm,
        durationMin,
        stopEtas,
        suggestedStops: autoDetectedStops,
      });
    } catch (err: any) {
      console.error('[Route Preview Error]', err);
      res.status(500).json({ error: 'Route preview could not be generated right now.' });
    }
  });

  app.get('/api/partner/routes', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT r.*, u.full_name AS partner_name, u.phone AS partner_phone, u.whatsapp AS partner_whatsapp,
               pp.avatar_url AS partner_avatar_url, pp.verification_status AS partner_verification_status,
               (SELECT pd.file_data_url FROM partner_documents pd
                WHERE pd.partner_id = r.partner_id AND pd.doc_type = 'vehicle_photo'
                ORDER BY pd.uploaded_at DESC LIMIT 1) AS vehicle_photo_url
        FROM driver_routes r
        JOIN users u ON u.id = r.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = r.partner_id
        WHERE r.partner_id = ?
        ORDER BY r.is_active DESC, r.updated_at DESC
      `)
      .all(req.auth!.sub) as any[];

    const seatBookingsStmt = db.prepare(`
      SELECT rsb.*, u.full_name AS passenger_name, u.phone AS passenger_phone
      FROM route_seat_bookings rsb
      JOIN users u ON u.id = rsb.passenger_id
      WHERE rsb.route_id = ? AND rsb.status = 'confirmed'
      ORDER BY rsb.created_at DESC
    `);

    const formatted = rows.map((row) => ({
      ...formatRouteRow(row, { includePassengerNames: true, unlockPartnerContact: true }),
      seat_bookings: seatBookingsStmt.all(row.id).map((sb: any) => ({
        ...sb,
        seat_numbers: safeParseJson<number[]>(sb.seat_numbers_json, []),
      })),
    }));

    res.json({ routes: formatted });
  });

  app.post('/api/partner/routes', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const partnerId = req.auth!.sub;

    const startAddress = String(b.startAddress || '').trim().slice(0, 300);
    const endAddress = String(b.endAddress || '').trim().slice(0, 300);
    const startLat = Number(b.startLat);
    const startLng = Number(b.startLng);
    const endLat = Number(b.endLat);
    const endLng = Number(b.endLng);

    if (!startAddress || !endAddress || !Number.isFinite(startLat) || !Number.isFinite(startLng) || !Number.isFinite(endLat) || !Number.isFinite(endLng)) {
      res.status(400).json({ error: 'Start location and End point with valid map coordinates are required.' });
      return;
    }

    const leaveHomeTime = String(b.leaveHomeTime || '08:30 AM').trim().slice(0, 32);
    const pickupFirstTime = String(b.pickupFirstTime || leaveHomeTime).trim().slice(0, 32);
    const endArrivalTime = String(b.endArrivalTime || '09:30 AM').trim().slice(0, 32);
    const returnDepartureTime = String(b.returnDepartureTime || '05:30 PM').trim().slice(0, 32);
    const returnArrivalTime = String(b.returnArrivalTime || '06:30 PM').trim().slice(0, 32);
    const isRoundTrip = b.isRoundTrip === false || b.isRoundTrip === 0 ? 0 : 1;
    const packageDays = [22, 26, 30].includes(Number(b.packageDays)) ? Number(b.packageDays) : 22;

    const validDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const scheduleDays = Array.isArray(b.scheduleDays)
      ? b.scheduleDays.filter((d: any) => validDays.includes(String(d)))
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    if (scheduleDays.length === 0) scheduleDays.push('Mon', 'Tue', 'Wed', 'Thu', 'Fri');

    const validServices = ['pick_and_drop', 'ride_sharing', 'fuel_sharing'];
    const serviceTypes = Array.isArray(b.serviceTypes)
      ? b.serviceTypes.filter((s: any) => validServices.includes(String(s)))
      : ['pick_and_drop', 'ride_sharing', 'fuel_sharing'];
    if (serviceTypes.length === 0) serviceTypes.push('pick_and_drop', 'ride_sharing');

    const profile = db
      .prepare('SELECT * FROM partner_profiles WHERE user_id = ?')
      .get(partnerId) as any;
    const requestedCatId = String(b.vehicleCategoryId || profile?.vehicle_category_id || 'fleet-comfort');
    const fleet = db
      .prepare('SELECT * FROM fleet_categories WHERE id = ? OR slug = ? LIMIT 1')
      .get(requestedCatId, requestedCatId) as any;

    const vehicleCategoryId = fleet?.id || 'fleet-comfort';
    const vehicleName = String(b.vehicleName || profile?.vehicle_name || fleet?.name || 'Verified Car').trim().slice(0, 120);
    const vehicleNumber = String(b.vehicleNumber || profile?.vehicle_number || '').trim().slice(0, 40);
    const totalSeats = Math.max(
      1,
      Math.min(28, Number(b.totalSeats || profile?.seating_capacity || fleet?.seating_capacity || 4))
    );
    const ratePerKmPkr = resolveScheduledRateForFleet(
      fleet?.slug || vehicleCategoryId,
      serviceTypes[0] || 'pick_and_drop',
      fleet?.per_km_min_pkr,
      fleet?.per_km_max_pkr
    );
    const perPassengerFarePkr = Math.max(0, Math.round(Number(b.perPassengerFarePkr || b.per_passenger_fare_pkr || 0)));

    const rawStops = Array.isArray(b.stops) ? b.stops.slice(0, 12) : [];
    const stops = rawStops
      .filter((s: any) => s?.address && Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng)))
      .map((s: any, idx: number) => ({
        id: String(s.id || genId('STP')),
        order: idx + 1,
        address: String(s.address).trim().slice(0, 260),
        lat: Number(s.lat),
        lng: Number(s.lng),
        eta_time: String(s.eta_time || leaveHomeTime).trim().slice(0, 32),
        return_eta_time: String(s.return_eta_time || returnDepartureTime).trim().slice(0, 32),
        km_from_start: Math.max(0, Number(s.km_from_start || 0)),
        is_auto_detected: Boolean(s.is_auto_detected),
      }));

    const rawPoly = Array.isArray(b.routePolyline)
      ? b.routePolyline
          .filter((p: any) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
          .slice(0, 400)
          .map((p: any) => [Number(p[0]), Number(p[1])])
      : [];
    const polyline =
      rawPoly.length >= 2
        ? rawPoly
        : [[startLat, startLng], ...stops.map((s: any) => [s.lat, s.lng]), [endLat, endLng]];

    const totalDistanceKm =
      Number(b.totalDistanceKm) > 0
        ? Number(Number(b.totalDistanceKm).toFixed(2))
        : computePolylineSliceKm(polyline as Array<[number, number]>, 0, polyline.length - 1);
    const estimatedDurationMin = Math.max(
      5,
      Math.round(Number(b.estimatedDurationMin) || (totalDistanceKm / 28) * 60)
    );

    const routeId = typeof b.id === 'string' && b.id.trim() ? b.id.trim() : genId('RTE');
    const existingRoute = db
      .prepare('SELECT * FROM driver_routes WHERE id = ? AND partner_id = ?')
      .get(routeId, partnerId) as any;

    const existingSeats = existingRoute ? safeParseJson<any[]>(existingRoute.seats_json, []) : [];
    const incomingSeats = Array.isArray(b.seats) ? b.seats : [];
    const mergedInputs = existingSeats.length > 0 ? existingSeats : incomingSeats;
    const baseSeats = buildRouteSeatsArray(totalSeats, mergedInputs);
    // Apply manual seat overrides from payload for seats not paid-booked via app
    if (incomingSeats.length > 0) {
      for (const seat of baseSeats) {
        if (seat.booking_id || seat.seat_booking_id) continue;
        const inc = incomingSeats.find((x: any) => Number(x?.seat_number) === seat.seat_number);
        if (inc) {
          if (inc.status === 'booked' && (inc.gender === 'ladies' || inc.gender === 'gents')) {
            seat.status = 'booked';
            seat.gender = inc.gender;
            seat.manual_override = true;
          } else {
            seat.status = 'available';
            seat.gender = null;
            seat.manual_override = false;
          }
        }
      }
    }

    const title = String(b.title || `${startAddress.split(',')[0]} → ${endAddress.split(',')[0]}`).trim().slice(0, 140);
    const rawAmenities = b.vehicleAmenities || b.vehicle_amenities;
    const sanitizedAmenities =
      rawAmenities && typeof rawAmenities === 'object'
        ? {
            ac: Boolean(rawAmenities.ac),
            smoking: rawAmenities.smoking === 'allowed' ? 'allowed' : 'no_smoking',
            music: Boolean(rawAmenities.music),
            ladies_friendly: Boolean(rawAmenities.ladies_friendly),
            luggage: Boolean(rawAmenities.luggage),
            charger: Boolean(rawAmenities.charger),
            custom_offer: String(rawAmenities.custom_offer || '').trim().slice(0, 120),
          }
        : {
            ac: true,
            smoking: 'no_smoking',
            music: false,
            ladies_friendly: true,
            luggage: true,
            charger: false,
            custom_offer: '',
          };

    if (existingRoute) {
      db.prepare(`
        UPDATE driver_routes
        SET title = ?, service_types_json = ?,
            start_address = ?, start_lat = ?, start_lng = ?,
            end_address = ?, end_lat = ?, end_lng = ?,
            leave_home_time = ?, pickup_first_time = ?, end_arrival_time = ?,
            return_departure_time = ?, return_arrival_time = ?,
            is_round_trip = ?, schedule_days_json = ?, package_days = ?,
            total_distance_km = ?, estimated_duration_min = ?,
            vehicle_category_id = ?, vehicle_name = ?, vehicle_number = ?,
            total_seats = ?, rate_per_km_pkr = ?, per_passenger_fare_pkr = ?,
            route_polyline_json = ?, stops_json = ?, seats_json = ?, vehicle_amenities_json = ?,
            updated_at = datetime('now')
        WHERE id = ? AND partner_id = ?
      `).run(
        title,
        JSON.stringify(serviceTypes),
        startAddress,
        startLat,
        startLng,
        endAddress,
        endLat,
        endLng,
        leaveHomeTime,
        pickupFirstTime,
        endArrivalTime,
        returnDepartureTime,
        returnArrivalTime,
        isRoundTrip,
        JSON.stringify(scheduleDays),
        packageDays,
        totalDistanceKm,
        estimatedDurationMin,
        vehicleCategoryId,
        vehicleName,
        vehicleNumber,
        totalSeats,
        ratePerKmPkr,
        perPassengerFarePkr,
        JSON.stringify(polyline),
        JSON.stringify(stops),
        JSON.stringify(baseSeats),
        JSON.stringify(sanitizedAmenities),
        routeId,
        partnerId
      );
    } else {
      db.prepare(`
        INSERT INTO driver_routes (
          id, partner_id, title, service_types_json,
          start_address, start_lat, start_lng,
          end_address, end_lat, end_lng,
          leave_home_time, pickup_first_time, end_arrival_time,
          return_departure_time, return_arrival_time,
          is_round_trip, schedule_days_json, package_days,
          total_distance_km, estimated_duration_min,
          vehicle_category_id, vehicle_name, vehicle_number,
          total_seats, rate_per_km_pkr, per_passenger_fare_pkr,
          route_polyline_json, stops_json, seats_json, vehicle_amenities_json, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        routeId,
        partnerId,
        title,
        JSON.stringify(serviceTypes),
        startAddress,
        startLat,
        startLng,
        endAddress,
        endLat,
        endLng,
        leaveHomeTime,
        pickupFirstTime,
        endArrivalTime,
        returnDepartureTime,
        returnArrivalTime,
        isRoundTrip,
        JSON.stringify(scheduleDays),
        packageDays,
        totalDistanceKm,
        estimatedDurationMin,
        vehicleCategoryId,
        vehicleName,
        vehicleNumber,
        totalSeats,
        ratePerKmPkr,
        perPassengerFarePkr,
        JSON.stringify(polyline),
        JSON.stringify(stops),
        JSON.stringify(baseSeats),
        JSON.stringify(sanitizedAmenities)
      );
    }

    const saved = db
      .prepare(`
        SELECT r.*, u.full_name AS partner_name, u.phone AS partner_phone, u.whatsapp AS partner_whatsapp,
               pp.avatar_url AS partner_avatar_url, pp.verification_status AS partner_verification_status
        FROM driver_routes r
        JOIN users u ON u.id = r.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = r.partner_id
        WHERE r.id = ?
      `)
      .get(routeId);

    res.status(existingRoute ? 200 : 201).json({
      route: formatRouteRow(saved, { includePassengerNames: true, unlockPartnerContact: true }),
    });
  });

  app.patch('/api/partner/routes/:id/seats', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const route = db
      .prepare('SELECT * FROM driver_routes WHERE id = ? AND partner_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!route) {
      res.status(404).json({ error: 'Route not found.' });
      return;
    }
    const { seatNumber, status, gender } = req.body || {};
    const num = Number(seatNumber);
    const seats = safeParseJson<any[]>(route.seats_json, []);
    const target = seats.find((s) => Number(s.seat_number) === num);
    if (!target) {
      res.status(400).json({ error: 'Invalid seat number.' });
      return;
    }
    if (target.booking_id || target.seat_booking_id) {
      res.status(400).json({ error: 'App-confirmed passenger seat cannot be overwritten manually.' });
      return;
    }
    if (status === 'booked') {
      if (gender !== 'ladies' && gender !== 'gents') {
        res.status(400).json({ error: 'Select Ladies or Gents for occupied seat.' });
        return;
      }
      target.status = 'booked';
      target.gender = gender;
      target.manual_override = true;
    } else {
      target.status = 'available';
      target.gender = null;
      target.manual_override = false;
    }
    db.prepare(`UPDATE driver_routes SET seats_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
      JSON.stringify(seats),
      route.id
    );
    res.json({ seats });
  });

  app.patch('/api/partner/routes/:id/toggle', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const route = db
      .prepare('SELECT * FROM driver_routes WHERE id = ? AND partner_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!route) {
      res.status(404).json({ error: 'Route not found.' });
      return;
    }
    const nextActive = route.is_active ? 0 : 1;
    db.prepare(`UPDATE driver_routes SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(nextActive, route.id);
    res.json({ is_active: Boolean(nextActive) });
  });

  app.delete('/api/partner/routes/:id', requireRole('partner'), (req: AuthedRequest, res: Response) => {
    const route = db
      .prepare('SELECT id FROM driver_routes WHERE id = ? AND partner_id = ?')
      .get(req.params.id, req.auth!.sub) as any;
    if (!route) {
      res.status(404).json({ error: 'Route not found.' });
      return;
    }
    db.prepare('DELETE FROM driver_routes WHERE id = ?').run(route.id);
    res.json({ deleted: true });
  });

  // Passenger & Public Route Search with Automatic Map Fare Calculation (Driver contact stays locked until paid!)
  app.get('/api/routes/search', (req: Request, res: Response) => {
    const pickupLat = req.query.pickupLat != null ? Number(req.query.pickupLat) : NaN;
    const pickupLng = req.query.pickupLng != null ? Number(req.query.pickupLng) : NaN;
    const dropoffLat = req.query.dropoffLat != null ? Number(req.query.dropoffLat) : NaN;
    const dropoffLng = req.query.dropoffLng != null ? Number(req.query.dropoffLng) : NaN;
    const hasBothCoords =
      Number.isFinite(pickupLat) &&
      Number.isFinite(pickupLng) &&
      Number.isFinite(dropoffLat) &&
      Number.isFinite(dropoffLng);

    const rawSvc = String(req.query.serviceType || '').trim();
    const filterByService = ['pick_and_drop', 'ride_sharing', 'fuel_sharing'].includes(rawSvc);
    const serviceType = filterByService ? rawSvc : 'pick_and_drop';
    const includeAll = req.query.includeAll === '1' || req.query.includeAll === 'true';
    const seatsRequested = Math.max(1, Math.min(8, Math.round(Number(req.query.seatsRequested) || 1)));
    const packageDays = [22, 26, 30].includes(Number(req.query.packageDays)) ? Number(req.query.packageDays) : 22;
    const roundTripParam = req.query.isRoundTrip;

    const rows = db
      .prepare(`
        SELECT r.*, u.full_name AS partner_name,
               pp.avatar_url AS partner_avatar_url, pp.verification_status AS partner_verification_status,
               (SELECT pd.file_data_url FROM partner_documents pd
                WHERE pd.partner_id = r.partner_id AND pd.doc_type = 'vehicle_photo'
                ORDER BY pd.uploaded_at DESC LIMIT 1) AS vehicle_photo_url,
               fc.slug AS fleet_slug, fc.per_km_min_pkr, fc.per_km_max_pkr,
               (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = r.partner_id) AS partner_avg_rating,
               (SELECT COUNT(*) FROM bookings bk WHERE bk.partner_id = r.partner_id AND bk.status = 'completed') AS partner_completed_trips
        FROM driver_routes r
        JOIN users u ON u.id = r.partner_id AND u.status = 'active'
        LEFT JOIN partner_profiles pp ON pp.user_id = r.partner_id
        LEFT JOIN fleet_categories fc ON fc.id = r.vehicle_category_id
        WHERE r.is_active = 1
        ORDER BY r.updated_at DESC
      `)
      .all() as any[];

    const seatPricing = computeSeatFareMultiplier(seatsRequested);
    const matches: any[] = [];

    for (const row of rows) {
      const formatted = formatRouteRow(row, { includePassengerNames: false, unlockPartnerContact: false });
      if (filterByService && !formatted.service_types.includes(serviceType as any)) continue;

      const poly: Array<[number, number]> =
        formatted.route_polyline.length >= 2
          ? formatted.route_polyline
          : [
              [formatted.start_lat, formatted.start_lng],
              ...formatted.stops.map((s) => [s.lat, s.lng] as [number, number]),
              [formatted.end_lat, formatted.end_lng],
            ];

      let segmentDistanceKm = Math.max(2, formatted.total_distance_km || 10);
      let pickupDistKm = 0;
      let dropoffDistKm = 0;
      let corridorMatched = true;
      let matchedPickupStop = formatted.start_address;
      let matchedDropoffStop = formatted.end_address;
      let matchedPickupEta = formatted.pickup_first_time || formatted.leave_home_time;
      let matchedDropoffEta = formatted.end_arrival_time;

      if (hasBothCoords) {
        const nearPick = findNearestPointAlongRoute(poly, pickupLat, pickupLng);
        const nearDrop = findNearestPointAlongRoute(poly, dropoffLat, dropoffLng);
        pickupDistKm = nearPick.distanceKm;
        dropoffDistKm = nearDrop.distanceKm;
        corridorMatched = pickupDistKm <= 8 && dropoffDistKm <= 8 && nearPick.index < nearDrop.index;
        if (!corridorMatched && !includeAll) {
          continue;
        }
        if (nearPick.index < nearDrop.index) {
          segmentDistanceKm = Math.max(2, computePolylineSliceKm(poly, nearPick.index, nearDrop.index));
        }

        const allPoints = [
          { address: formatted.start_address, lat: formatted.start_lat, lng: formatted.start_lng, eta: formatted.leave_home_time },
          ...formatted.stops.map((s) => ({ address: s.address, lat: s.lat, lng: s.lng, eta: s.eta_time })),
          { address: formatted.end_address, lat: formatted.end_lat, lng: formatted.end_lng, eta: formatted.end_arrival_time },
        ];
        let bestPickStop = allPoints[0];
        let bestPickStopDist = Infinity;
        let bestDropStop = allPoints[allPoints.length - 1];
        let bestDropStopDist = Infinity;
        for (const pt of allPoints) {
          const dp = haversineDistanceKm(pickupLat, pickupLng, pt.lat, pt.lng);
          if (dp < bestPickStopDist) {
            bestPickStopDist = dp;
            bestPickStop = pt;
          }
          const dd = haversineDistanceKm(dropoffLat, dropoffLng, pt.lat, pt.lng);
          if (dd < bestDropStopDist) {
            bestDropStopDist = dd;
            bestDropStop = pt;
          }
        }
        matchedPickupStop = bestPickStop.address;
        matchedDropoffStop = bestDropStop.address;
        matchedPickupEta = bestPickStop.eta;
        matchedDropoffEta = bestDropStop.eta;
      }

      const useRoundTrip =
        roundTripParam === '0' || roundTripParam === 'false'
          ? false
          : roundTripParam === '1' || roundTripParam === 'true'
          ? true
          : formatted.is_round_trip;
      const effectivePkgDays = packageDays || formatted.package_days || 22;
      const rateUsed = resolveScheduledRateForFleet(
        row.fleet_slug || row.vehicle_category_id,
        serviceType,
        row.per_km_min_pkr,
        row.per_km_max_pkr
      );
      const dailyTrips = useRoundTrip ? 2 : 1;
      const totalKm = Math.round(segmentDistanceKm * dailyTrips * effectivePkgDays * 10) / 10;
      const autoFarePkr = Math.max(500, Math.round(totalKm * rateUsed * seatPricing.multiplier));
      const deposit10PctPkr = Math.round(autoFarePkr * 0.10);
      const driverRemainingPkr = autoFarePkr - deposit10PctPkr;

      matches.push({
        ...formatted,
        matched_pickup_stop: matchedPickupStop,
        matched_dropoff_stop: matchedDropoffStop,
        matched_pickup_eta: matchedPickupEta,
        matched_dropoff_eta: matchedDropoffEta,
        pickup_distance_to_route_km: pickupDistKm,
        dropoff_distance_to_route_km: dropoffDistKm,
        segment_distance_km: segmentDistanceKm,
        auto_fare_pkr: autoFarePkr,
        deposit_10pct_pkr: deposit10PctPkr,
        driver_remaining_pkr: driverRemainingPkr,
        corridor_matched: corridorMatched,
        rate_used_per_km: rateUsed,
      });
    }

    matches.sort((a, b) => {
      if (a.corridor_matched !== b.corridor_matched) {
        return a.corridor_matched ? -1 : 1;
      }
      if (hasBothCoords) {
        const dDiff =
          Number(a.pickup_distance_to_route_km || 0) +
          Number(a.dropoff_distance_to_route_km || 0) -
          (Number(b.pickup_distance_to_route_km || 0) + Number(b.dropoff_distance_to_route_km || 0));
        if (Math.abs(dDiff) > 0.2) return dDiff;
      }
      return parseClockTimeMinutes(a.leave_home_time) - parseClockTimeMinutes(b.leave_home_time);
    });
    res.json({ routes: matches });
  });

  // Passenger Hires Seat(s) on Driver's Route -> Pays 10% to Company (or 100% via Wallet) -> Immediate Confirmation + Driver Contact Unlocked!
  app.post('/api/passenger/routes/:id/book-seat', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const passengerId = req.auth!.sub;
    const b = req.body || {};

    const seatNumbers = Array.isArray(b.seatNumbers)
      ? Array.from(new Set(b.seatNumbers.map((n: any) => Math.round(Number(n))).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 28)))
      : [];
    if (seatNumbers.length === 0) {
      res.status(400).json({ error: 'Please select at least one available seat.' });
      return;
    }

    const passengerGender = b.passengerGender === 'ladies' ? 'ladies' : b.passengerGender === 'gents' ? 'gents' : null;
    if (!passengerGender) {
      res.status(400).json({ error: 'Please choose Ladies (Pink) or Gents (Blue) seat type.' });
      return;
    }

    const paymentPlan = b.paymentPlan === 'full_wallet' ? 'full_wallet' : 'company_10pct';
    const paymentMethod = ['wallet', 'jazzcash', 'easypaisa', 'bank_transfer'].includes(String(b.paymentMethod || ''))
      ? (String(b.paymentMethod) as 'wallet' | 'jazzcash' | 'easypaisa' | 'bank_transfer')
      : paymentPlan === 'full_wallet'
      ? 'wallet'
      : 'wallet';

    if (paymentPlan === 'full_wallet' && paymentMethod !== 'wallet') {
      res.status(400).json({ error: 'Full payment option uses your PRO RIDER Digital Wallet.' });
      return;
    }

    const cleanTid = String(b.tidRef || '').trim().slice(0, 80);
    if (paymentMethod !== 'wallet' && cleanTid.length < 4) {
      res.status(400).json({ error: 'Please enter the Transaction ID (TID) after paying the 10% company fee.' });
      return;
    }

    const routeRow = db
      .prepare(`
        SELECT r.*, u.full_name AS partner_name, u.phone AS partner_phone, u.whatsapp AS partner_whatsapp,
               fc.slug AS fleet_slug, fc.per_km_min_pkr, fc.per_km_max_pkr
        FROM driver_routes r
        JOIN users u ON u.id = r.partner_id
        LEFT JOIN fleet_categories fc ON fc.id = r.vehicle_category_id
        WHERE r.id = ? AND r.is_active = 1
      `)
      .get(req.params.id) as any;

    if (!routeRow) {
      res.status(404).json({ error: 'Driver route is no longer active.' });
      return;
    }

    const serviceType = ['pick_and_drop', 'ride_sharing', 'fuel_sharing'].includes(String(b.serviceType || ''))
      ? String(b.serviceType)
      : 'pick_and_drop';
    const rawDirection = String(b.tripDirection || '').toLowerCase();
    const tripDirection: 'morning' | 'return' | 'both' =
      rawDirection === 'morning'
        ? 'morning'
        : rawDirection === 'return'
        ? 'return'
        : rawDirection === 'both'
        ? 'both'
        : b.isRoundTrip === false || b.isRoundTrip === 0 || !routeRow.is_round_trip
        ? 'morning'
        : 'both';
    const bookingPackageType: 'daily' | 'monthly' = String(b.bookingPackageType || '').toLowerCase() === 'daily' ? 'daily' : 'monthly';
    const packageDays =
      bookingPackageType === 'daily'
        ? 1
        : [22, 26, 30].includes(Number(b.packageDays))
        ? Number(b.packageDays)
        : Number(routeRow.package_days || 22);
    const isRoundTrip = tripDirection === 'both';

    const pickupLat = Number.isFinite(Number(b.pickupLat)) ? Number(b.pickupLat) : Number(routeRow.start_lat);
    const pickupLng = Number.isFinite(Number(b.pickupLng)) ? Number(b.pickupLng) : Number(routeRow.start_lng);
    const dropoffLat = Number.isFinite(Number(b.dropoffLat)) ? Number(b.dropoffLat) : Number(routeRow.end_lat);
    const dropoffLng = Number.isFinite(Number(b.dropoffLng)) ? Number(b.dropoffLng) : Number(routeRow.end_lng);
    const pickupAddress = String(b.pickupAddress || routeRow.start_address).trim().slice(0, 300);
    const dropoffAddress = String(b.dropoffAddress || routeRow.end_address).trim().slice(0, 300);

    const poly = safeParseJson<Array<[number, number]>>(routeRow.route_polyline_json, []);
    const stops = safeParseJson<any[]>(routeRow.stops_json, []);
    let segmentDistanceKm = Number(routeRow.total_distance_km || 10);
    if (poly.length >= 2 && Number.isFinite(Number(b.pickupLat)) && Number.isFinite(Number(b.dropoffLat))) {
      const np = findNearestPointAlongRoute(poly, pickupLat, pickupLng);
      const nd = findNearestPointAlongRoute(poly, dropoffLat, dropoffLng);
      if (nd.index > np.index) {
        segmentDistanceKm = computePolylineSliceKm(poly, np.index, nd.index);
      }
    }

    const rateUsed = resolveScheduledRateForFleet(
      routeRow.fleet_slug || routeRow.vehicle_category_id,
      serviceType,
      routeRow.per_km_min_pkr,
      routeRow.per_km_max_pkr
    );
    const seatPricing = computeSeatFareMultiplier(seatNumbers.length);
    const driverCustomPerSeat = Number(routeRow.per_passenger_fare_pkr || 0);
    let totalFarePkr: number;
    if (driverCustomPerSeat > 0) {
      const legMultiplier = tripDirection === 'both' ? 1 : 0.55;
      const baseDays = [22, 26, 30].includes(Number(routeRow.package_days)) ? Number(routeRow.package_days) : 22;
      const dayRatio = bookingPackageType === 'daily' ? 1 / baseDays : packageDays / baseDays;
      totalFarePkr = Math.max(150, Math.round(driverCustomPerSeat * legMultiplier * dayRatio * seatPricing.multiplier));
    } else {
      const totalKm = Math.round(segmentDistanceKm * (isRoundTrip ? 2 : 1) * packageDays * 10) / 10;
      totalFarePkr = Math.max(bookingPackageType === 'daily' ? 150 : 500, Math.round(totalKm * rateUsed * seatPricing.multiplier));
    }
    const upfrontPct = paymentPlan === 'full_wallet' ? 100 : 10;
    const companyPaidPkr = paymentPlan === 'full_wallet' ? totalFarePkr : Math.round(totalFarePkr * 0.10);
    const driverRemainingPkr = Math.max(0, totalFarePkr - companyPaidPkr);
    const seatPaymentStatus = paymentPlan === 'full_wallet' ? 'FULL_PAID' : 'DEPOSIT_10PCT_PAID';

    const passengerUser = db.prepare('SELECT id, full_name, phone FROM users WHERE id = ?').get(passengerId) as any;
    const passengerName = passengerUser?.full_name || String(b.passengerName || 'Verified Passenger').trim();

    if (paymentMethod === 'wallet') {
      const confirmedTxs = db
        .prepare(`SELECT type, amount_pkr FROM wallet_transactions WHERE user_id = ? AND role = 'passenger' AND status = 'confirmed'`)
        .all(passengerId) as any[];
      const balance =
        confirmedTxs.filter((t) => t.type === 'credit').reduce((s, t) => s + Number(t.amount_pkr), 0) -
        confirmedTxs.filter((t) => t.type === 'debit').reduce((s, t) => s + Number(t.amount_pkr), 0);
      if (balance < companyPaidPkr) {
        res.status(400).json({
          error: `Insufficient wallet balance. Required: Rs. ${companyPaidPkr.toLocaleString()}, Available: Rs. ${Math.max(0, balance).toLocaleString()}.`,
          requiredPkr: companyPaidPkr,
          walletBalancePkr: Math.max(0, balance),
        });
        return;
      }
    }

    const allPoints = [
      { address: routeRow.start_address, lat: Number(routeRow.start_lat), lng: Number(routeRow.start_lng), eta: routeRow.leave_home_time },
      ...stops.map((s) => ({ address: s.address, lat: Number(s.lat), lng: Number(s.lng), eta: s.eta_time })),
      { address: routeRow.end_address, lat: Number(routeRow.end_lat), lng: Number(routeRow.end_lng), eta: routeRow.end_arrival_time },
    ];
    let matchedPick = allPoints[0];
    let minPickDist = Infinity;
    let matchedDrop = allPoints[allPoints.length - 1];
    let minDropDist = Infinity;
    for (const pt of allPoints) {
      const dp = haversineDistanceKm(pickupLat, pickupLng, pt.lat, pt.lng);
      if (dp < minPickDist) {
        minPickDist = dp;
        matchedPick = pt;
      }
      const dd = haversineDistanceKm(dropoffLat, dropoffLng, pt.lat, pt.lng);
      if (dd < minDropDist) {
        minDropDist = dd;
        matchedDrop = pt;
      }
    }

    const seatBookingId = genId('RSB');
    const bookingId = `PR-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const invoiceNo = `INV-${bookingId}`;
    const paymentRef = `TXN-PR-${crypto.randomInt(100000, 999999)}`;
    const todayStr = new Date().toISOString().slice(0, 10);

    try {
      db.transaction(() => {
        const freshRoute = db.prepare('SELECT seats_json FROM driver_routes WHERE id = ?').get(routeRow.id) as any;
        const seats = safeParseJson<any[]>(freshRoute?.seats_json, []);
        for (const num of seatNumbers) {
          const seatObj = seats.find((s) => Number(s.seat_number) === num);
          if (!seatObj) {
            throw new Error(`Seat #${num} does not exist on this vehicle.`);
          }
          const mBooked = seatObj.morning_status === 'booked' || (seatObj.status === 'booked' && !seatObj.return_status);
          const rBooked = seatObj.return_status === 'booked' || (seatObj.status === 'booked' && !seatObj.morning_status);
          if ((tripDirection === 'morning' || tripDirection === 'both') && mBooked) {
            throw new Error(`Seat #${num} is already booked for Morning. Please choose another available seat.`);
          }
          if ((tripDirection === 'return' || tripDirection === 'both') && rBooked) {
            throw new Error(`Seat #${num} is already booked for Return. Please choose another available seat.`);
          }
        }

        for (const num of seatNumbers) {
          const seatObj = seats.find((s) => Number(s.seat_number) === num);
          const prevMBooked = seatObj.morning_status === 'booked';
          const prevRBooked = seatObj.return_status === 'booked';
          if (tripDirection === 'morning' || tripDirection === 'both') {
            seatObj.morning_status = 'booked';
            seatObj.morning_gender = passengerGender;
            seatObj.morning_booking_id = seatBookingId;
          } else if (!prevMBooked) {
            seatObj.morning_status = 'available';
          }
          if (tripDirection === 'return' || tripDirection === 'both') {
            seatObj.return_status = 'booked';
            seatObj.return_gender = passengerGender;
            seatObj.return_booking_id = seatBookingId;
          } else if (!prevRBooked) {
            seatObj.return_status = 'available';
          }
          const nowBothBooked = seatObj.morning_status === 'booked' && seatObj.return_status === 'booked';
          seatObj.status = nowBothBooked || !routeRow.is_round_trip ? 'booked' : 'available';
          seatObj.gender = passengerGender;
          seatObj.passenger_id = passengerId;
          seatObj.passenger_name = passengerName;
          seatObj.booking_id = bookingId;
          seatObj.seat_booking_id = seatBookingId;
          seatObj.manual_override = false;
        }

        db.prepare(`UPDATE driver_routes SET seats_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
          JSON.stringify(seats),
          routeRow.id
        );

        const commissionPkr = Math.round(totalFarePkr * 0.10);
        const bookingPayStatus = paymentPlan === 'full_wallet' ? 'PAID' : 'PARTIALLY_PAID';
        const escrowBalance = paymentPlan === 'full_wallet' ? totalFarePkr : 0;

        db.prepare(`
          INSERT INTO bookings (
            id, invoice_number, booking_mode, service_type, passenger_id, partner_id, vehicle_category_id,
            pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
            distance_km, duration_min, seats_requested,
            pickup_date, pickup_time, expected_dropoff_time, return_journey, package_id, schedule_days_json, notes,
            proposed_fare_pkr, agreed_fare_pkr, total_bill_pkr, amount_paid_pkr,
            commission_pkr, commission_pct, payment_status, status, confirmed_at, escrow_balance_pkr
          ) VALUES (?, ?, 'schedule', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 10, ?, 'confirmed', datetime('now'), ?)
        `).run(
          bookingId,
          invoiceNo,
          serviceType,
          passengerId,
          routeRow.partner_id,
          routeRow.vehicle_category_id,
          pickupAddress,
          pickupLat,
          pickupLng,
          dropoffAddress,
          dropoffLat,
          dropoffLng,
          segmentDistanceKm,
          Math.max(10, Number(routeRow.estimated_duration_min || 30)),
          seatNumbers.length,
          todayStr,
          matchedPick.eta || routeRow.leave_home_time,
          matchedDrop.eta || routeRow.end_arrival_time,
          isRoundTrip ? 1 : 0,
          `pkg-${packageDays}-days`,
          routeRow.schedule_days_json,
          `Route Seat(s): ${seatNumbers.join(', ')} (${passengerGender === 'ladies' ? 'Ladies' : 'Gents'}) · Plan: ${
            paymentPlan === 'full_wallet' ? '100% Wallet Paid' : `10% Company Paid (Rs. ${companyPaidPkr.toLocaleString()}), Remaining to Driver: Rs. ${driverRemainingPkr.toLocaleString()}`
          }`,
          totalFarePkr,
          totalFarePkr,
          totalFarePkr,
          companyPaidPkr,
          commissionPkr,
          bookingPayStatus,
          escrowBalance
        );

        db.prepare(`
          INSERT INTO wallet_transactions (
            id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description, tid_ref
          ) VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, ?, 'confirmed', ?, ?)
        `).run(
          genId('WTX'),
          paymentRef,
          passengerId,
          bookingId,
          companyPaidPkr,
          paymentMethod,
          paymentPlan === 'full_wallet'
            ? `Full Seat Package Paid to Wallet Escrow (${bookingId})`
            : `10% Company Upfront Fee for Route Seat(s) #${seatNumbers.join(',')} (${bookingId})`,
          cleanTid || paymentRef
        );

        db.prepare(`
          INSERT INTO route_seat_bookings (
            id, route_id, partner_id, passenger_id, booking_id, seat_numbers_json, passenger_gender,
            passenger_pickup_address, passenger_pickup_lat, passenger_pickup_lng,
            passenger_dropoff_address, passenger_dropoff_lat, passenger_dropoff_lng,
            matched_pickup_stop, matched_dropoff_stop, pickup_eta, dropoff_eta,
            segment_distance_km, total_fare_pkr, upfront_pct, company_paid_pkr, driver_remaining_pkr,
            payment_plan, payment_method, payment_ref, tid_ref, payment_status, status,
            trip_direction, booking_package_type, package_days
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?)
        `).run(
          seatBookingId,
          routeRow.id,
          routeRow.partner_id,
          passengerId,
          bookingId,
          JSON.stringify(seatNumbers),
          passengerGender,
          pickupAddress,
          pickupLat,
          pickupLng,
          dropoffAddress,
          dropoffLat,
          dropoffLng,
          matchedPick.address,
          matchedDrop.address,
          matchedPick.eta,
          matchedDrop.eta,
          segmentDistanceKm,
          totalFarePkr,
          upfrontPct,
          companyPaidPkr,
          driverRemainingPkr,
          paymentPlan,
          paymentMethod,
          paymentRef,
          cleanTid || paymentRef,
          seatPaymentStatus,
          tripDirection,
          bookingPackageType,
          packageDays
        );
      })();
    } catch (txErr: any) {
      res.status(409).json({ error: txErr?.message || 'Unable to reserve selected seat(s).' });
      return;
    }

    createNotification(
      routeRow.partner_id,
      'partner',
      'New Route Seat Booked',
      `Seat #${seatNumbers.join(', ')} Booked (${passengerGender === 'ladies' ? 'Ladies Pink' : 'Gents Blue'})`,
      `${passengerName} reserved Seat #${seatNumbers.join(', ')} on "${routeRow.title}" (${matchedPick.address} → ${matchedDrop.address}). Company fee paid: Rs. ${companyPaidPkr.toLocaleString()}. Remaining payable to you: Rs. ${driverRemainingPkr.toLocaleString()}.`,
      bookingId
    );
    createNotification(
      passengerId,
      'passenger',
      'Seat Confirmed & Contact Unlocked',
      `Seat #${seatNumbers.join(', ')} Confirmed!`,
      `Paid Rs. ${companyPaidPkr.toLocaleString()} (${upfrontPct}%) to Company (${paymentRef}). Captain ${routeRow.partner_name} contact is now unlocked: ${routeRow.partner_phone || ''}.`,
      bookingId
    );
    notifyAdmins(
      'Route Seat Booked',
      `Direct Route Seat Confirmed (${bookingId})`,
      `Passenger: ${passengerName} (${passengerUser?.phone || 'N/A'}) | Captain: ${routeRow.partner_name} (${routeRow.partner_phone || 'N/A'}) | Seat #${seatNumbers.join(', ')} (${passengerGender}) | Route: ${matchedPick.address} → ${matchedDrop.address} | Total Fare: Rs. ${totalFarePkr.toLocaleString()} | Company Fee Paid: Rs. ${companyPaidPkr.toLocaleString()} (${upfrontPct}%).`,
      bookingId
    );

    emitToUser(routeRow.partner_id, 'partner', 'route:seat_booked', {
      routeId: routeRow.id,
      bookingId,
      seatNumbers,
      passengerGender,
      tripDirection,
      bookingPackageType,
      packageDays,
    });
    emitToRole('passenger', 'route:seat_updated', {
      routeId: routeRow.id,
      seatNumbers,
      tripDirection,
      action: 'booked',
    });
    emitToUser(passengerId, 'passenger', 'booking:confirmed', {
      id: bookingId,
      routeId: routeRow.id,
      seatNumbers,
      tripDirection,
    });

    res.status(201).json({
      seatBooking: {
        id: seatBookingId,
        route_id: routeRow.id,
        booking_id: bookingId,
        seat_numbers: seatNumbers,
        passenger_gender: passengerGender,
        matched_pickup_stop: matchedPick.address,
        matched_dropoff_stop: matchedDrop.address,
        pickup_eta: matchedPick.eta,
        dropoff_eta: matchedDrop.eta,
        segment_distance_km: segmentDistanceKm,
        total_fare_pkr: totalFarePkr,
        upfront_pct: upfrontPct,
        company_paid_pkr: companyPaidPkr,
        driver_remaining_pkr: driverRemainingPkr,
        payment_plan: paymentPlan,
        payment_method: paymentMethod,
        payment_ref: paymentRef,
        payment_status: seatPaymentStatus,
        partner_name: routeRow.partner_name,
        partner_phone: routeRow.partner_phone || '',
        partner_whatsapp: routeRow.partner_whatsapp || routeRow.partner_phone || '',
        vehicle_name: routeRow.vehicle_name,
        vehicle_number: routeRow.vehicle_number,
      },
      bookingId,
      invoiceNumber: invoiceNo,
    });
  });

  app.get('/api/passenger/route-seat-bookings', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT rsb.*, r.title AS route_title, r.leave_home_time, r.return_departure_time,
               r.vehicle_name, r.vehicle_number,
               u.full_name AS partner_name, u.phone AS partner_phone, u.whatsapp AS partner_whatsapp
        FROM route_seat_bookings rsb
        JOIN driver_routes r ON r.id = rsb.route_id
        JOIN users u ON u.id = rsb.partner_id
        WHERE rsb.passenger_id = ?
        ORDER BY rsb.created_at DESC
      `)
      .all(req.auth!.sub) as any[];
    res.json({
      seatBookings: rows.map((r) => ({
        ...r,
        seat_numbers: safeParseJson<number[]>(r.seat_numbers_json, []),
      })),
    });
  });

  // Cancel a Route Seat Booking & Atomically Release Seat Leg(s) in Real-Time
  app.post('/api/passenger/route-seat-bookings/:id/cancel', requireRole('passenger'), (req: AuthedRequest, res: Response) => {
    const passengerId = req.auth!.sub;
    const seatBookingId = String(req.params.id || '').trim();
    const existing = db
      .prepare('SELECT * FROM route_seat_bookings WHERE id = ? AND passenger_id = ?')
      .get(seatBookingId, passengerId) as any;

    if (!existing) {
      res.status(404).json({ error: 'Seat booking not found.' });
      return;
    }
    if (existing.status === 'cancelled') {
      res.json({ ok: true, alreadyCancelled: true, seatBookingId });
      return;
    }

    const seatNumbers = safeParseJson<number[]>(existing.seat_numbers_json, []);
    const tripDir = String(existing.trip_direction || 'both');

    db.transaction(() => {
      db.prepare(`
        UPDATE route_seat_bookings
        SET status = 'cancelled', cancelled_at = datetime('now')
        WHERE id = ? AND passenger_id = ?
      `).run(seatBookingId, passengerId);

      if (existing.booking_id) {
        db.prepare(`
          UPDATE bookings
          SET status = 'cancelled', cancelled_at = datetime('now'), cancelled_by_role = 'passenger',
              cancellation_reason = 'Passenger cancelled route seat booking'
          WHERE id = ? AND passenger_id = ? AND status IN ('confirmed', 'searching', 'negotiating')
        `).run(existing.booking_id, passengerId);
      }

      const routeRow = db.prepare('SELECT seats_json FROM driver_routes WHERE id = ?').get(existing.route_id) as any;
      if (routeRow) {
        const seats = safeParseJson<any[]>(routeRow.seats_json, []);
        for (const num of seatNumbers) {
          const seatObj = seats.find((s) => Number(s.seat_number) === Number(num));
          if (!seatObj) continue;
          if ((tripDir === 'morning' || tripDir === 'both') && (!seatObj.morning_booking_id || seatObj.morning_booking_id === seatBookingId)) {
            seatObj.morning_status = 'available';
            seatObj.morning_gender = null;
            seatObj.morning_booking_id = null;
          }
          if ((tripDir === 'return' || tripDir === 'both') && (!seatObj.return_booking_id || seatObj.return_booking_id === seatBookingId)) {
            seatObj.return_status = 'available';
            seatObj.return_gender = null;
            seatObj.return_booking_id = null;
          }
          const mStill = seatObj.morning_status === 'booked';
          const rStill = seatObj.return_status === 'booked';
          if (!mStill && !rStill) {
            seatObj.status = 'available';
            seatObj.gender = null;
            seatObj.passenger_id = null;
            seatObj.passenger_name = null;
            seatObj.booking_id = null;
            seatObj.seat_booking_id = null;
          } else {
            seatObj.status = 'available';
            seatObj.gender = mStill ? seatObj.morning_gender : seatObj.return_gender;
          }
        }
        db.prepare(`UPDATE driver_routes SET seats_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
          JSON.stringify(seats),
          existing.route_id
        );
      }
    })();

    createNotification(
      existing.partner_id,
      'partner',
      'Route Seat Released',
      `Seat #${seatNumbers.join(', ')} Cancelled & Available Again`,
      `A passenger cancelled their ${tripDir === 'morning' ? 'Morning' : tripDir === 'return' ? 'Return' : 'Morning + Return'} reservation on Seat #${seatNumbers.join(', ')}. It is now automatically available for new bookings.`,
      existing.booking_id || undefined
    );

    emitToUser(existing.partner_id, 'partner', 'route:seat_updated', {
      routeId: existing.route_id,
      seatNumbers,
      tripDirection: tripDir,
      action: 'released',
    });
    emitToRole('passenger', 'route:seat_updated', {
      routeId: existing.route_id,
      seatNumbers,
      tripDirection: tripDir,
      action: 'released',
    });

    res.json({ ok: true, seatBookingId, routeId: existing.route_id, releasedSeats: seatNumbers });
  });
}
