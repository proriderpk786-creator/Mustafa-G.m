import { tr } from '../i18n/translations';
import type { Language, SeatGender } from '../types';

export interface ParsedRouteSeatTag {
  routeId: string;
  seatNumbers: number[];
  gender: SeatGender;
  tripDirection: 'morning' | 'return' | 'both';
  bookingPackageType: 'daily' | 'monthly';
  packageDays: number;
}

const ROUTE_SEAT_TAG_RE = /\[RouteSeat:([^#\]]+)#([0-9,]+):([^:\]]+):([^:\]]+):([^:\]]+):([0-9]+)\]/;

export function parseRouteSeatTag(notes?: string | null): ParsedRouteSeatTag | null {
  if (!notes) return null;
  const m = String(notes).match(ROUTE_SEAT_TAG_RE);
  if (!m) return null;
  const seatNumbers = m[2]
    .split(',')
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (seatNumbers.length === 0) return null;
  const gender: SeatGender = m[3] === 'ladies' ? 'ladies' : 'gents';
  const tripDirection =
    m[4] === 'return' || m[4] === 'both' ? m[4] : 'morning';
  const bookingPackageType = m[5] === 'daily' ? 'daily' : 'monthly';
  const packageDays = Math.max(1, Number(m[6]) || 22);
  return {
    routeId: m[1].trim(),
    seatNumbers,
    gender,
    tripDirection,
    bookingPackageType,
    packageDays,
  };
}

export function buildRouteSeatTag(info: ParsedRouteSeatTag): string {
  const cleanSeats = Array.from(
    new Set(info.seatNumbers.map((n) => Math.max(1, Number(n) || 1)))
  ).sort((a, b) => a - b);
  return `[RouteSeat:${info.routeId}#${cleanSeats.join(',')}:${info.gender}:${info.tripDirection}:${info.bookingPackageType}:${info.packageDays}]`;
}

export function stripTechnicalTags(notes?: string | null): string {
  if (!notes) return '';
  return String(notes)
    .replace(/\[RouteSeat:[^\]]+\]/g, '')
    .replace(/\[PriorityCaptain:[^\]]+\]/g, '')
    .trim();
}

export function getSeatPositionLabel(
  seatNumber: number,
  totalSeats = 4,
  lang: Language = 'en'
): string {
  const n = Math.max(1, Number(seatNumber) || 1);
  if (totalSeats <= 1) return tr(lang, 'Passenger Seat', 'مسافر سیٹ');
  if (totalSeats <= 2) {
    return n === 1
      ? tr(lang, 'Front Passenger', 'اگلی سیٹ')
      : tr(lang, 'Rear Passenger', 'پچھلی سیٹ');
  }
  if (n === 1) return tr(lang, 'Front Seat', 'فرنٹ سیٹ');
  if (totalSeats <= 4) {
    if (n === 2) return tr(lang, 'Rear Left', 'پچھلی بائیں');
    if (n === 3) return tr(lang, 'Rear Middle', 'پچھلی درمیانی');
    if (n === 4) return tr(lang, 'Rear Right', 'پچھلی دائیں');
  }
  return tr(lang, `Seat #${n}`, `نشست نمبر ${n}`);
}

export function formatShortClockLabel(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '08:00 AM';
  const match = val.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return val;
  const h = Number(match[1]);
  const m = match[2];
  if (!Number.isFinite(h)) return val;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${suffix}`;
}
