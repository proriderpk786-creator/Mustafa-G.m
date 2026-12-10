import type { Booking, MonthlyAttendanceDay } from '../types';

export type AttendanceShift = 'morning' | 'evening';

export type ParsedProRiderQr =
  | {
      kind: 'partner_qr';
      partnerId: string;
      raw: string;
    }
  | {
      kind: 'monthly_attendance_qr';
      bookingId: string;
      passengerId?: string;
      partnerId?: string;
      shift?: AttendanceShift;
      raw: string;
    }
  | {
      kind: 'booking_id';
      bookingId: string;
      raw: string;
    }
  | {
      kind: 'unknown';
      raw: string;
    };

export function getDefaultAttendanceShift(now = new Date()): AttendanceShift {
  return now.getHours() < 13 ? 'morning' : 'evening';
}

export function isMonthlyAttendanceEligibleBooking(booking: Booking | null | undefined): boolean {
  if (!booking?.id) return false;
  if (booking.booking_mode !== 'schedule') return false;
  const service = String(booking.service_type || '').toLowerCase();
  const isMonthlyService =
    service === 'pick_and_drop' || service === 'ride_sharing' || service === 'fuel_sharing';
  if (!isMonthlyService) return false;
  const status = String(booking.status || '').toLowerCase();
  return ['confirmed', 'accepted', 'assigned', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(status);
}

export function buildDriverQrUrl(partnerId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://prorider.ai';
  return `${origin}/?portal=passenger&qr=1&partnerId=${encodeURIComponent(partnerId.trim())}`;
}

export function buildPassengerAttendanceQrValue(booking: Booking, passengerUid?: string): string {
  const params = new URLSearchParams();
  params.set('bookingId', booking.id);
  const pid = passengerUid || booking.passenger_id;
  if (pid) params.set('passengerId', pid);
  if (booking.partner_id) params.set('partnerId', booking.partner_id);
  return `pr-attendance://v1?${params.toString()}`;
}

export function parseProRiderQrValue(rawInput: string): ParsedProRiderQr {
  const raw = String(rawInput || '').trim();
  if (!raw) return { kind: 'unknown', raw: '' };

  if (raw.toLowerCase().startsWith('pr-attendance://')) {
    try {
      const qIdx = raw.indexOf('?');
      const params = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
      const bookingId = (params.get('bookingId') || '').trim();
      const passengerId = (params.get('passengerId') || '').trim() || undefined;
      const partnerId = (params.get('partnerId') || '').trim() || undefined;
      const rawShift = (params.get('shift') || '').trim().toLowerCase();
      const shift: AttendanceShift | undefined =
        rawShift === 'morning' || rawShift === 'evening' ? rawShift : undefined;
      if (bookingId) {
        return { kind: 'monthly_attendance_qr', bookingId, passengerId, partnerId, shift, raw };
      }
    } catch {
      // fall through
    }
  }

  if (raw.toLowerCase().startsWith('pr-driver://')) {
    const cleanId = raw.slice('pr-driver://'.length).split(/[/?#]/)[0].trim();
    if (cleanId) return { kind: 'partner_qr', partnerId: cleanId, raw };
  }

  if (/^https?:\/\//i.test(raw) || raw.startsWith('/?')) {
    try {
      const url = new URL(raw.startsWith('/?') ? `https://prorider.local${raw}` : raw);
      const attendanceFlag = url.searchParams.get('attendance');
      const bookingId = (url.searchParams.get('bookingId') || '').trim();
      const partnerId = (url.searchParams.get('partnerId') || url.searchParams.get('driverId') || '').trim();
      const passengerId = (url.searchParams.get('passengerId') || '').trim() || undefined;
      if (attendanceFlag === '1' && bookingId) {
        return { kind: 'monthly_attendance_qr', bookingId, passengerId, partnerId: partnerId || undefined, raw };
      }
      if (partnerId) {
        return { kind: 'partner_qr', partnerId, raw };
      }
      if (bookingId) {
        return { kind: 'booking_id', bookingId, raw };
      }
    } catch {
      // ignore invalid URL
    }
  }

  if (/^(BK|BKG)-?[A-Za-z0-9_-]{3,}$/i.test(raw)) {
    return { kind: 'booking_id', bookingId: raw, raw };
  }

  if (/^[A-Za-z0-9_-]{5,64}$/.test(raw)) {
    return { kind: 'partner_qr', partnerId: raw, raw };
  }

  return { kind: 'unknown', raw };
}

export interface DecodedShiftNote {
  morningDriverAt: string | null;
  morningPassengerAt: string | null;
  eveningDriverAt: string | null;
  eveningPassengerAt: string | null;
  plainNote: string;
}

const SHIFT_TAG_REGEX = /\[SHIFT\|MD=([^|\]]*)\|MP=([^|\]]*)\|ED=([^|\]]*)\|EP=([^|\]]*)\]/;

export function decodeShiftNote(note?: string | null): DecodedShiftNote {
  const raw = String(note || '');
  const match = raw.match(SHIFT_TAG_REGEX);
  if (!match) {
    return {
      morningDriverAt: null,
      morningPassengerAt: null,
      eveningDriverAt: null,
      eveningPassengerAt: null,
      plainNote: raw.trim(),
    };
  }
  const clean = (v?: string) => (v && v !== '-' ? v : null);
  return {
    morningDriverAt: clean(match[1]),
    morningPassengerAt: clean(match[2]),
    eveningDriverAt: clean(match[3]),
    eveningPassengerAt: clean(match[4]),
    plainNote: raw.replace(SHIFT_TAG_REGEX, '').trim(),
  };
}

export function encodeShiftNote(shifts: {
  morningDriverAt?: string | null;
  morningPassengerAt?: string | null;
  eveningDriverAt?: string | null;
  eveningPassengerAt?: string | null;
  plainNote?: string;
}): string {
  const toVal = (v?: string | null) => (v ? v.slice(0, 24) : '-');
  const tag = `[SHIFT|MD=${toVal(shifts.morningDriverAt)}|MP=${toVal(shifts.morningPassengerAt)}|ED=${toVal(shifts.eveningDriverAt)}|EP=${toVal(shifts.eveningPassengerAt)}]`;
  const plain = String(shifts.plainNote || '').trim();
  const combined = plain ? `${tag} ${plain}` : tag;
  return combined.slice(0, 200);
}

function toPktDateKey(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  // PKT is UTC+5
  const pkt = new Date(ms + 5 * 60 * 60 * 1000);
  return pkt.toISOString().slice(0, 10);
}

export function resolveActiveAttendanceDayNumber(
  days: MonthlyAttendanceDay[],
  totalDays: number,
  now = new Date()
): number {
  const todayPkt = toPktDateKey(now.toISOString());
  const byDay = new Map<number, MonthlyAttendanceDay>();
  for (const d of days) {
    if (d?.dayNumber) byDay.set(Number(d.dayNumber), d);
  }

  // 1. If any day already has activity recorded today (PKT), stay on that same day so morning+evening pair cleanly
  if (todayPkt) {
    for (let n = 1; n <= totalDays; n++) {
      const entry = byDay.get(n);
      if (!entry) continue;
      const decoded = decodeShiftNote(entry.note);
      const timestamps = [
        entry.morningDriverAt,
        entry.morningPassengerAt,
        entry.eveningDriverAt,
        entry.eveningPassengerAt,
        decoded.morningDriverAt,
        decoded.morningPassengerAt,
        decoded.eveningDriverAt,
        decoded.eveningPassengerAt,
        entry.driverCompletedAt,
        entry.passengerConfirmedAt,
      ];
      if (timestamps.some((ts) => toPktDateKey(ts) === todayPkt)) {
        return n;
      }
    }
  }

  // 2. Otherwise pick the earliest day not yet completed by both or settled
  for (let n = 1; n <= totalDays; n++) {
    const entry = byDay.get(n);
    if (!entry) return n;
    if (entry.payoutReleased) continue;
    if (!(entry.driverCompleted && entry.passengerConfirmed) && !entry.adminVerified) {
      return n;
    }
  }

  return totalDays;
}
