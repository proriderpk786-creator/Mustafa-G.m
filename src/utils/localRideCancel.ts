import type { Booking } from '../types';

const CANCELLED_IDS_STORAGE_KEY = 'pr_cancelled_booking_ids_v1';
const CANCELLED_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface CancelledRecord {
  ts: number;
  reasonCode?: string;
  reasonText?: string;
  penaltyPkr?: number;
}

function readCancelledMap(): Record<string, CancelledRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CANCELLED_IDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, CancelledRecord> = {};
    for (const [id, rec] of Object.entries(parsed)) {
      const r = rec as CancelledRecord;
      if (id && r && typeof r.ts === 'number' && now - r.ts < CANCELLED_TTL_MS) {
        cleaned[id] = r;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeCancelledMap(map: Record<string, CancelledRecord>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CANCELLED_IDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function isBookingCancelledLocally(bookingId?: string | null): boolean {
  if (!bookingId) return false;
  const map = readCancelledMap();
  return Boolean(map[String(bookingId).trim()]);
}

export function getLocalCancellationMeta(bookingId?: string | null): CancelledRecord | null {
  if (!bookingId) return null;
  const map = readCancelledMap();
  return map[String(bookingId).trim()] || null;
}

export function markBookingCancelledLocally(
  bookingOrId: Booking | string,
  options?: {
    reasonCode?: string;
    reasonText?: string;
    penaltyPkr?: number;
    dispatchEvent?: boolean;
  }
): void {
  if (typeof window === 'undefined') return;
  const bookingId =
    typeof bookingOrId === 'string' ? bookingOrId.trim() : String(bookingOrId?.id || '').trim();
  if (!bookingId) return;

  const bookingObj = typeof bookingOrId === 'string' ? null : bookingOrId;
  const reasonCode = options?.reasonCode || '';
  const reasonText = options?.reasonText || '';
  const penaltyPkr = Number(options?.penaltyPkr || 0);

  // 1. Persist durable cancellation tombstone so stale snapshots can NEVER resurrect this ride
  const map = readCancelledMap();
  map[bookingId] = {
    ts: Date.now(),
    reasonCode: reasonCode || map[bookingId]?.reasonCode || '',
    reasonText: reasonText || map[bookingId]?.reasonText || '',
    penaltyPkr: penaltyPkr || map[bookingId]?.penaltyPkr || 0,
  };
  writeCancelledMap(map);

  // 2. Patch EVERY passenger local booking cache key (and upsert if missing)
  try {
    let patchedAnyKey = false;
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith('pr_local_bookings_passenger_')) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const list = JSON.parse(raw) as Booking[];
      if (!Array.isArray(list)) continue;
      let foundInList = false;
      const updated = list.map((item) => {
        if (item?.id === bookingId) {
          foundInList = true;
          patchedAnyKey = true;
          return {
            ...item,
            status: 'cancelled' as const,
            cancelled_by_role: 'passenger' as const,
            cancellation_reason: reasonText || reasonCode || item.cancellation_reason || '',
            cancellation_penalty_pkr: penaltyPkr || item.cancellation_penalty_pkr || 0,
          };
        }
        return item;
      });
      if (foundInList) {
        window.localStorage.setItem(k, JSON.stringify(updated));
      }
    }

    // If the booking came straight from server/cloud and was not yet in localStorage, upsert it
    if (!patchedAnyKey && bookingObj) {
      const uid = String(bookingObj.passenger_id || '').trim();
      if (uid && uid !== 'guest' && uid !== 'local-passenger') {
        const key = `pr_local_bookings_passenger_${uid}`;
        const raw = window.localStorage.getItem(key);
        const existing = raw ? (JSON.parse(raw) as Booking[]) : [];
        const cancelledEntry: Booking = {
          ...bookingObj,
          status: 'cancelled',
          cancelled_by_role: 'passenger',
          cancellation_reason: reasonText || reasonCode || bookingObj.cancellation_reason || '',
          cancellation_penalty_pkr: penaltyPkr || bookingObj.cancellation_penalty_pkr || 0,
        };
        const nextList = [
          cancelledEntry,
          ...(Array.isArray(existing) ? existing.filter((b) => b?.id !== bookingId) : []),
        ].slice(0, 50);
        window.localStorage.setItem(key, JSON.stringify(nextList));
      }
    }
  } catch {
    // ignore storage quota errors
  }

  // 3. Broadcast immediate local cancellation event so PassengerApp & active views sync in <20ms
  if (options?.dispatchEvent !== false) {
    window.dispatchEvent(
      new CustomEvent('pr:booking-cancelled-locally', {
        detail: {
          bookingId,
          reasonCode,
          reasonText,
          penaltyPkr,
        },
      })
    );
  }
}
