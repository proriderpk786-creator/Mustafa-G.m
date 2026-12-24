import crypto from 'node:crypto';
import { db } from './db.ts';
import { emitToUser, getConnectedPartnerIds, isPartnerSocketOpen, setDispatchAckHandler } from './ws.ts';
import { sendPushToUser } from './push.ts';

export const DISPATCH_ACK_TIMEOUT_MS = 4_000;

export interface DispatchCandidate {
  partnerId: string;
  distanceKm: number | null;
  priorityRank?: number;
}

export interface EnqueueDispatchInput {
  booking: Record<string, any>;
  fleetName: string;
  candidates: DispatchCandidate[];
  enqueuedAtMs?: number;
}

interface ActiveDispatchJob {
  bookingId: string;
  booking: Record<string, any>;
  fleetName: string;
  candidates: DispatchCandidate[];
  enqueuedAtMs: number;
  cursor: number;
  attemptedIds: Set<string>;
  currentDispatchId: string | null;
  currentPartnerId: string | null;
  currentSentAtMs: number;
  ackedPartnerIds: Set<string>;
  timer: ReturnType<typeof setTimeout> | null;
  finished: boolean;
}

const activeJobs = new Map<string, ActiveDispatchJob>();
const ackLookupByDispatchId = new Map<string, { bookingId: string; partnerId: string; sentAtMs: number }>();

let queueChain: Promise<void> = Promise.resolve();
let queuedDepth = 0;

// Rolling telemetry metrics (bounded ring buffer)
const latencySamplesMs: number[] = [];
const MAX_SAMPLES = 200;
let totalDispatched = 0;
let totalAcked = 0;
let totalTimeouts = 0;
let totalFailovers = 0;
let totalDeduplicated = 0;
let lastLatencyMs: number | null = null;
let lastDispatchAt: string | null = null;

function pushLatencySample(ms: number) {
  const clamped = Math.max(0, Math.round(ms));
  lastLatencyMs = clamped;
  latencySamplesMs.push(clamped);
  if (latencySamplesMs.length > MAX_SAMPLES) {
    latencySamplesMs.shift();
  }
}

function genDispatchId(): string {
  return `DSP-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function isBookingStillDispatchable(bookingId: string): boolean {
  try {
    const row = db
      .prepare('SELECT status, partner_id FROM bookings WHERE id = ?')
      .get(bookingId) as { status?: string; partner_id?: string | null } | undefined;
    if (!row) return false;
    if (row.partner_id) return false;
    return row.status === 'searching' || row.status === 'negotiating';
  } catch {
    return false;
  }
}

function isPartnerCurrentlyAvailable(partnerId: string): boolean {
  try {
    const row = db
      .prepare(
        `SELECT pp.is_online, pp.verification_status, COALESCE(u.status, 'active') AS user_status,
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
         WHERE pp.user_id = ?`
      )
      .get(partnerId) as
      | {
          is_online: number;
          verification_status: string | null;
          user_status: string;
          has_active_trip: number;
        }
      | undefined;
    if (!row) return false;
    if (row.user_status === 'suspended') return false;
    if (['rejected', 'suspended'].includes(row.verification_status || '')) return false;
    if (row.has_active_trip === 1) return false;
    return true;
  } catch {
    return false;
  }
}

function recordDispatchAttempt(params: {
  dispatchId: string;
  bookingId: string;
  partnerId: string;
  attemptNumber: number;
  channel: 'ws' | 'push';
  status: 'sent' | 'offline_push';
  distanceKm: number | null;
  sentAtMs: number;
}): boolean {
  try {
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO dispatch_queue_logs (
           id, booking_id, partner_id, attempt_number, channel, status, distance_km, sent_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.dispatchId,
        params.bookingId,
        params.partnerId,
        params.attemptNumber,
        params.channel,
        params.status,
        params.distanceKm,
        params.sentAtMs
      );
    return res.changes === 1;
  } catch {
    return false;
  }
}

function updateDispatchLogStatus(params: {
  dispatchId?: string | null;
  bookingId: string;
  partnerId: string;
  status: 'acked' | 'timeout' | 'cancelled' | 'accepted';
  latencyMs?: number | null;
  ackSource?: string;
}) {
  const now = Date.now();
  try {
    if (params.dispatchId) {
      db.prepare(
        `UPDATE dispatch_queue_logs
         SET status = ?, latency_ms = COALESCE(?, latency_ms), ack_source = COALESCE(NULLIF(?, ''), ack_source), resolved_at_ms = ?
         WHERE id = ?`
      ).run(
        params.status,
        typeof params.latencyMs === 'number' ? Math.max(0, Math.round(params.latencyMs)) : null,
        params.ackSource || '',
        now,
        params.dispatchId
      );
    } else {
      db.prepare(
        `UPDATE dispatch_queue_logs
         SET status = ?, latency_ms = COALESCE(?, latency_ms), ack_source = COALESCE(NULLIF(?, ''), ack_source), resolved_at_ms = ?
         WHERE booking_id = ? AND partner_id = ?`
      ).run(
        params.status,
        typeof params.latencyMs === 'number' ? Math.max(0, Math.round(params.latencyMs)) : null,
        params.ackSource || '',
        now,
        params.bookingId,
        params.partnerId
      );
    }
  } catch {
    // non-fatal audit update
  }
}

function sendTargetedHighPriorityPush(booking: Record<string, any>, partnerId: string, distanceKm: number | null) {
  const fareLabel = Number(booking.proposed_fare_pkr || 0).toLocaleString();
  const pickupLabel = String(booking.pickup_address || 'Pickup').slice(0, 48);
  const dropoffLabel = String(booking.dropoff_address || 'Dropoff').slice(0, 48);
  const distBadge = distanceKm !== null ? `${distanceKm} km` : 'فوری';
  void sendPushToUser(partnerId, 'partner', {
    title: `🔔 ترجیحی رائیڈ الرٹ (${distBadge}) · Rs. ${fareLabel}`,
    body: `${pickupLabel} → ${dropoffLabel} — فوراً ایپ کھول کر قبول کریں`,
    tag: `prorider-priority-${booking.id}`,
    url: `/?portal=partner&rideId=${encodeURIComponent(String(booking.id))}`,
    bookingId: String(booking.id),
    urgent: true,
    playSound: true,
    callAlertEnabled: true,
    ringDurationSec: 15,
    callType: 'ride_dispatch',
  }).catch(() => {});
}

function finishJob(job: ActiveDispatchJob, reason: string) {
  if (job.finished) return;
  job.finished = true;
  if (job.timer) {
    clearTimeout(job.timer);
    job.timer = null;
  }
  if (job.currentDispatchId) {
    ackLookupByDispatchId.delete(job.currentDispatchId);
  }
  activeJobs.delete(job.bookingId);
  console.log(
    `[DISPATCH] finished booking=${job.bookingId} reason=${reason} attempts=${job.attemptedIds.size} acked=${job.ackedPartnerIds.size}`
  );
}

function shouldBroadcastParallel(): boolean {
  try {
    const row = db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get('ui_controls_json') as { value?: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (parsed && parsed.broadcastAllRidesToAllDrivers === false) {
        return false;
      }
    }
  } catch {
    // default true
  }
  return true;
}

function dispatchNextCandidate(job: ActiveDispatchJob) {
  if (job.finished) return;

  if (!isBookingStillDispatchable(job.bookingId)) {
    finishJob(job, 'booking_no_longer_open');
    return;
  }

  const parallelBroadcast = shouldBroadcastParallel();
  if (parallelBroadcast) {
    // Merge any live partner WebSocket sessions that weren't in the static candidate list
    const existingIds = new Set(job.candidates.map((c) => c.partnerId));
    for (const livePid of getConnectedPartnerIds()) {
      if (livePid && !existingIds.has(livePid)) {
        existingIds.add(livePid);
        job.candidates.push({ partnerId: livePid, distanceKm: null, priorityRank: 1 });
      }
    }
  }

  while (job.cursor < job.candidates.length) {
    const candidate = job.candidates[job.cursor];
    job.cursor += 1;

    if (!candidate.partnerId || job.attemptedIds.has(candidate.partnerId)) {
      continue;
    }
    if (!isPartnerCurrentlyAvailable(candidate.partnerId)) {
      continue;
    }

    const attemptNumber = job.attemptedIds.size + 1;
    const dispatchId = genDispatchId();
    const sentAtMs = Date.now();
    const wsOpen = isPartnerSocketOpen(candidate.partnerId);

    const inserted = recordDispatchAttempt({
      dispatchId,
      bookingId: job.bookingId,
      partnerId: candidate.partnerId,
      attemptNumber,
      channel: wsOpen ? 'ws' : 'push',
      status: wsOpen ? 'sent' : 'offline_push',
      distanceKm: candidate.distanceKm,
      sentAtMs,
    });

    if (!inserted) {
      totalDeduplicated += 1;
      continue;
    }

    job.attemptedIds.add(candidate.partnerId);

    if (!wsOpen) {
      // Driver socket isn't open — fire high-priority Web Push right away & don't stall the queue
      sendTargetedHighPriorityPush(job.booking, candidate.partnerId, candidate.distanceKm);
      totalDispatched += 1;
      lastDispatchAt = new Date().toISOString();
      continue;
    }

    const payload = {
      ...job.booking,
      vehicle_category_name: job.fleetName,
      is_priority_for_me: true,
      driver_distance_km: candidate.distanceKm,
      dispatchId,
      attemptNumber,
      requireAck: true,
      dispatchedAtMs: sentAtMs,
      ackTimeoutMs: DISPATCH_ACK_TIMEOUT_MS,
    };

    const deliveredCount = emitToUser(candidate.partnerId, 'partner', 'booking:priority', payload);
    if (deliveredCount <= 0) {
      sendTargetedHighPriorityPush(job.booking, candidate.partnerId, candidate.distanceKm);
      continue;
    }

    totalDispatched += 1;
    lastDispatchAt = new Date().toISOString();
    job.currentDispatchId = dispatchId;
    job.currentPartnerId = candidate.partnerId;
    job.currentSentAtMs = sentAtMs;
    ackLookupByDispatchId.set(dispatchId, {
      bookingId: job.bookingId,
      partnerId: candidate.partnerId,
      sentAtMs,
    });

    const queueLatencyMs = sentAtMs - job.enqueuedAtMs;
    console.log(
      `[DISPATCH] sent booking=${job.bookingId} driver=${candidate.partnerId} attempt=${attemptNumber} parallel=${parallelBroadcast} queueLatencyMs=${queueLatencyMs} ackTimeoutMs=${DISPATCH_ACK_TIMEOUT_MS}`
    );

    // When broadcast-all is active (default), fan out booking:priority + push to EVERY online available captain simultaneously
    if (parallelBroadcast) {
      continue;
    }

    if (job.timer) clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      if (job.finished || job.currentDispatchId !== dispatchId) return;
      if (job.ackedPartnerIds.has(candidate.partnerId)) return;

      totalTimeouts += 1;
      updateDispatchLogStatus({
        dispatchId,
        bookingId: job.bookingId,
        partnerId: candidate.partnerId,
        status: 'timeout',
      });
      ackLookupByDispatchId.delete(dispatchId);

      // Backup high-priority push in case phone entered Doze Mode / screen locked
      sendTargetedHighPriorityPush(job.booking, candidate.partnerId, candidate.distanceKm);

      console.log(
        `[DISPATCH] ACK_TIMEOUT booking=${job.bookingId} missedDriver=${candidate.partnerId} attempt=${attemptNumber} -> failing over`
      );

      if (job.cursor < job.candidates.length && isBookingStillDispatchable(job.bookingId)) {
        totalFailovers += 1;
        dispatchNextCandidate(job);
      } else {
        finishJob(job, 'queue_exhausted_after_timeout');
      }
    }, DISPATCH_ACK_TIMEOUT_MS);

    if (typeof job.timer.unref === 'function') {
      job.timer.unref();
    }
    return;
  }

  finishJob(job, 'all_candidates_notified');
}

export function enqueueRideDispatch(input: EnqueueDispatchInput): {
  queued: boolean;
  deduplicated: boolean;
  candidateCount: number;
} {
  const bookingId = String(input.booking?.id || '').trim();
  if (!bookingId) {
    return { queued: false, deduplicated: false, candidateCount: 0 };
  }

  if (activeJobs.has(bookingId)) {
    totalDeduplicated += 1;
    return { queued: false, deduplicated: true, candidateCount: 0 };
  }

  const seen = new Set<string>();
  const dedupedCandidates: DispatchCandidate[] = [];
  for (const c of input.candidates) {
    const pid = String(c.partnerId || '').trim();
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    dedupedCandidates.push({
      partnerId: pid,
      distanceKm: c.distanceKm ?? null,
      priorityRank: c.priorityRank ?? 1,
    });
  }

  const enqueuedAtMs = input.enqueuedAtMs || Date.now();
  const job: ActiveDispatchJob = {
    bookingId,
    booking: input.booking,
    fleetName: input.fleetName,
    candidates: dedupedCandidates,
    enqueuedAtMs,
    cursor: 0,
    attemptedIds: new Set(),
    currentDispatchId: null,
    currentPartnerId: null,
    currentSentAtMs: 0,
    ackedPartnerIds: new Set(),
    timer: null,
    finished: false,
  };

  activeJobs.set(bookingId, job);
  queuedDepth += 1;

  // Serialize dispatch execution via FIFO promise chain so concurrent requests never collide or drop
  queueChain = queueChain
    .then(() => {
      queuedDepth = Math.max(0, queuedDepth - 1);
      if (!job.finished) {
        dispatchNextCandidate(job);
      }
    })
    .catch((err) => {
      queuedDepth = Math.max(0, queuedDepth - 1);
      console.error(`[DISPATCH] queue error booking=${bookingId}:`, err?.message || err);
    });

  return {
    queued: true,
    deduplicated: false,
    candidateCount: dedupedCandidates.length,
  };
}

export function acknowledgeDispatch(
  partnerId: string,
  dispatchId: string,
  bookingId: string,
  ackSource: 'ws' | 'http' = 'ws'
): { accepted: boolean; latencyMs: number | null } {
  const cleanPartnerId = String(partnerId || '').trim();
  const cleanBookingId = String(bookingId || '').trim();
  const cleanDispatchId = String(dispatchId || '').trim();
  if (!cleanPartnerId || !cleanBookingId) {
    return { accepted: false, latencyMs: null };
  }

  const now = Date.now();
  const lookup = cleanDispatchId ? ackLookupByDispatchId.get(cleanDispatchId) : undefined;
  const job = activeJobs.get(cleanBookingId);

  let sentAtMs = lookup?.sentAtMs || (job && job.currentPartnerId === cleanPartnerId ? job.currentSentAtMs : 0);
  if (!sentAtMs) {
    try {
      const row = db
        .prepare(
          `SELECT sent_at_ms FROM dispatch_queue_logs WHERE booking_id = ? AND partner_id = ? LIMIT 1`
        )
        .get(cleanBookingId, cleanPartnerId) as { sent_at_ms?: number } | undefined;
      if (row?.sent_at_ms) sentAtMs = Number(row.sent_at_ms);
    } catch {
      // ignore
    }
  }

  const latencyMs = sentAtMs > 0 ? Math.max(0, now - sentAtMs) : null;
  if (latencyMs !== null) {
    pushLatencySample(latencyMs);
  }
  totalAcked += 1;

  updateDispatchLogStatus({
    dispatchId: cleanDispatchId || (job && job.currentPartnerId === cleanPartnerId ? job.currentDispatchId : null),
    bookingId: cleanBookingId,
    partnerId: cleanPartnerId,
    status: 'acked',
    latencyMs,
    ackSource,
  });

  if (cleanDispatchId) {
    ackLookupByDispatchId.delete(cleanDispatchId);
  }

  if (job) {
    job.ackedPartnerIds.add(cleanPartnerId);
    if (job.currentPartnerId === cleanPartnerId && job.timer) {
      clearTimeout(job.timer);
      job.timer = null;
    }
    console.log(
      `[DISPATCH] ACK booking=${cleanBookingId} driver=${cleanPartnerId} source=${ackSource} latencyMs=${latencyMs ?? 'n/a'}`
    );
  }

  return { accepted: true, latencyMs };
}

export function cancelRideDispatch(bookingId: string, acceptedByPartnerId?: string) {
  const cleanId = String(bookingId || '').trim();
  if (!cleanId) return;

  const job = activeJobs.get(cleanId);
  if (job) {
    finishJob(job, acceptedByPartnerId ? `accepted_by_${acceptedByPartnerId}` : 'cancelled');
  }

  if (acceptedByPartnerId) {
    updateDispatchLogStatus({
      bookingId: cleanId,
      partnerId: acceptedByPartnerId,
      status: 'accepted',
    });
  }
  try {
    db.prepare(
      `UPDATE dispatch_queue_logs SET status = 'cancelled', resolved_at_ms = ? WHERE booking_id = ? AND status = 'sent'`
    ).run(Date.now(), cleanId);
  } catch {
    // ignore
  }
}

export function getDispatchHealthSnapshot() {
  const avgLatencyMs =
    latencySamplesMs.length > 0
      ? Math.round(latencySamplesMs.reduce((sum, v) => sum + v, 0) / latencySamplesMs.length)
      : null;
  const maxLatencyMs = latencySamplesMs.length > 0 ? Math.max(...latencySamplesMs) : null;
  const ackRatePct =
    totalDispatched > 0 ? Math.min(100, Math.round((totalAcked / totalDispatched) * 100)) : 100;

  let dbStats = { totalLogged: 0, last24hAcked: 0, last24hTimeouts: 0, activePushSubscriptions: 0 };
  try {
    const logged = (db.prepare(`SELECT COUNT(*) as c FROM dispatch_queue_logs`).get() as any)?.c || 0;
    const acked24 =
      (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM dispatch_queue_logs WHERE status IN ('acked', 'accepted') AND created_at > datetime('now', '-24 hours')`
          )
          .get() as any
      )?.c || 0;
    const timeout24 =
      (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM dispatch_queue_logs WHERE status = 'timeout' AND created_at > datetime('now', '-24 hours')`
          )
          .get() as any
      )?.c || 0;
    const pushCount =
      (
        db
          .prepare(`SELECT COUNT(*) as c FROM push_subscriptions WHERE notify_push = 1`)
          .get() as any
      )?.c || 0;
    dbStats = {
      totalLogged: Number(logged),
      last24hAcked: Number(acked24),
      last24hTimeouts: Number(timeout24),
      activePushSubscriptions: Number(pushCount),
    };
  } catch {
    // ignore
  }

  return {
    ackTimeoutMs: DISPATCH_ACK_TIMEOUT_MS,
    activeDispatchCount: activeJobs.size,
    queueDepth: queuedDepth,
    totalDispatched,
    totalAcked,
    totalTimeouts,
    totalFailovers,
    totalDeduplicated,
    ackRatePct,
    avgLatencyMs,
    maxLatencyMs,
    lastLatencyMs,
    lastDispatchAt,
    ...dbStats,
  };
}

// Register WebSocket ACK callback immediately on module load
setDispatchAckHandler((partnerId, dispatchId, bookingId, ackSource) => {
  acknowledgeDispatch(partnerId, dispatchId, bookingId, ackSource);
});
