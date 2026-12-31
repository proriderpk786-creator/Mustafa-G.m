import type { Booking, Language } from '../types';

export const INSTANT_VALIDITY_MINUTES = 2;
export const INSTANT_VALIDITY_MS = INSTANT_VALIDITY_MINUTES * 60 * 1000;
export const INSTANT_RETENTION_MINUTES = 15;
export const INSTANT_RETENTION_MS = INSTANT_RETENTION_MINUTES * 60 * 1000;
export const SCHEDULED_VALIDITY_HOURS = 60;
export const SCHEDULED_VALIDITY_MS = SCHEDULED_VALIDITY_HOURS * 60 * 60 * 1000;
export const CLEAN_SLATE_STORAGE_FLAG = 'pr_clean_slate_20261130_r3';
export const OFFICIAL_WHATSAPP_E164 = '923125007782';
export const OFFICIAL_WHATSAPP_DISPLAY = '03125007782';

export function parseBookingCreatedMs(createdAt?: string | null): number {
  if (!createdAt) return NaN;
  const raw = String(createdAt).trim();
  if (!raw) return NaN;
  // Handle SQLite UTC format "YYYY-MM-DD HH:MM:SS" cleanly
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms > 0 ? ms : NaN;
}

function isEffectiveScheduledBooking(
  booking: Partial<Pick<Booking, 'booking_mode' | 'package_id' | 'schedule_days' | 'expected_dropoff_time'>> | null | undefined
): boolean {
  if (!booking) return false;
  if (booking.booking_mode === 'schedule') return true;
  if (booking.package_id) return true;
  if (booking.booking_mode === 'go_now') return false;
  if (Array.isArray(booking.schedule_days) && booking.schedule_days.length > 0) return true;
  return false;
}

export function isInstantBookingExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> & Partial<Pick<Booking, 'package_id' | 'schedule_days'>> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking || isEffectiveScheduledBooking(booking) || booking.booking_mode !== 'go_now') return false;
  const status = String(booking.status || '').toLowerCase();
  const isOngoingTrip =
    Boolean(booking.partner_id) &&
    ['confirmed', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(status);
  if (isOngoingTrip) return false;

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) return false;
  // Keep searching/negotiating instant rides alive up to 15m so passengers can tap Extend +2 Min or Boost without auto-dismissal
  return nowMs - createdMs >= INSTANT_RETENTION_MS;
}

export function isScheduledPendingExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> & Partial<Pick<Booking, 'package_id' | 'schedule_days'>> | null | undefined,
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): boolean {
  if (!booking) return false;
  if (!isEffectiveScheduledBooking(booking)) return false;
  if (booking.partner_id) return false;
  const status = String(booking.status || '').toLowerCase();
  if (!['searching', 'negotiating', 'pending'].includes(status)) return false;

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) return false;
  const windowMs = Math.max(1, expiryHours) * 60 * 60 * 1000;
  return nowMs - createdMs >= windowMs;
}

export function isScheduledHistoryPurged(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> & Partial<Pick<Booking, 'package_id' | 'schedule_days'>> | null | undefined,
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): boolean {
  if (!booking || !isEffectiveScheduledBooking(booking)) return false;
  const status = String(booking.status || '').toLowerCase();
  const isOngoingMonthly =
    Boolean(booking.partner_id) &&
    ['confirmed', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(status);
  if (isOngoingMonthly) return false;

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) return false;
  const windowMs = Math.max(1, expiryHours) * 60 * 60 * 1000;
  return nowMs - createdMs >= windowMs;
}

export function isRidePurged(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> & Partial<Pick<Booking, 'package_id' | 'schedule_days'>> | null | undefined,
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): boolean {
  if (!booking) return true;
  if (!isEffectiveScheduledBooking(booking) && booking.booking_mode === 'go_now') {
    return isInstantBookingExpired(booking, nowMs);
  }
  return isScheduledPendingExpired(booking, nowMs, expiryHours) || isScheduledHistoryPurged(booking, nowMs, expiryHours);
}

export function isBookingCompleted(
  booking: Pick<Booking, 'status'> | null | undefined
): boolean {
  if (!booking) return false;
  return String(booking.status || '').toLowerCase() === 'completed';
}

export function isPassengerRideRetentionExpired(
  booking: (Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> & Partial<Pick<Booking, 'package_id' | 'schedule_days'>>) | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking) return true;
  // Preserve completed trips so passengers can review them & download invoices in Ride History
  if (isBookingCompleted(booking)) return false;
  return isRidePurged(booking, nowMs);
}

export function isBookingCancelledOrExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking) return false;
  const status = String(booking.status || '').toLowerCase();
  return (
    status === 'cancelled' ||
    isScheduledPendingExpired(booking, nowMs) ||
    isInstantBookingExpired(booking, nowMs)
  );
}

export function isBookingHistorical(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  return isBookingCompleted(booking) || isBookingCancelledOrExpired(booking, nowMs);
}

export function isBookingActiveOnDashboard(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking || isRidePurged(booking, nowMs) || isBookingHistorical(booking, nowMs)) return false;
  const status = String(booking.status || '').toLowerCase();
  return [
    'searching',
    'negotiating',
    'pending',
    'confirmed',
    'accepted',
    'assigned',
    'on_the_way',
    'arrived',
    'started',
    'in_progress',
  ].includes(status);
}

export function partitionBookingsByActiveAndHistory<T extends Booking>(
  bookings: T[],
  nowMs: number = Date.now()
): {
  activeDashboardBookings: T[];
  historyBookings: T[];
  completedBookings: T[];
  cancelledOrExpiredBookings: T[];
} {
  const activeDashboardBookings: T[] = [];
  const historyBookings: T[] = [];
  const completedBookings: T[] = [];
  const cancelledOrExpiredBookings: T[] = [];

  for (const b of bookings || []) {
    if (!b?.id) continue;
    // Purge expired instant rides (>5m) and expired/old schedule rides (>60h), while keeping completed rides for Ride History
    if (isPassengerRideRetentionExpired(b, nowMs)) continue;

    if (isBookingCompleted(b)) {
      completedBookings.push(b);
      historyBookings.push(b);
    } else if (isBookingCancelledOrExpired(b, nowMs)) {
      cancelledOrExpiredBookings.push(b);
      historyBookings.push(b);
    } else if (isBookingActiveOnDashboard(b, nowMs)) {
      activeDashboardBookings.push(b);
    }
  }

  return {
    activeDashboardBookings,
    historyBookings,
    completedBookings,
    cancelledOrExpiredBookings,
  };
}

export function getInstantWindowInfo(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  lang: Language = 'en',
  nowMs: number = Date.now()
): {
  active: boolean;
  expired: boolean;
  secondsLeft: number;
  progressPct: number;
  label: string;
} {
  if (!booking || booking.booking_mode !== 'go_now') {
    return { active: false, expired: false, secondsLeft: 0, progressPct: 0, label: '' };
  }
  const status = String(booking.status || '').toLowerCase();
  if (booking.partner_id || !['searching', 'negotiating', 'pending'].includes(status)) {
    return { active: false, expired: false, secondsLeft: 0, progressPct: 0, label: '' };
  }

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) {
    return {
      active: true,
      expired: false,
      secondsLeft: INSTANT_VALIDITY_MINUTES * 60,
      progressPct: 100,
      label: lang === 'ur' ? '02:00 منٹ باقی' : '02:00 left',
    };
  }

  const remainingMs = INSTANT_VALIDITY_MS - (nowMs - createdMs);
  if (remainingMs <= 0) {
    return {
      active: false,
      expired: true,
      secondsLeft: 0,
      progressPct: 0,
      label: lang === 'ur' ? '2 منٹ کا وقت ختم' : 'Expired (2m limit)',
    };
  }

  const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const progressPct = Math.max(0, Math.min(100, (remainingMs / INSTANT_VALIDITY_MS) * 100));

  return {
    active: true,
    expired: false,
    secondsLeft,
    progressPct,
    label: lang === 'ur' ? `${formatted} باقی` : `${formatted} left`,
  };
}

export function getScheduledWindowInfo(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  lang: Language = 'en',
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): {
  active: boolean;
  expired: boolean;
  hoursLeft: number;
  minutesLeft: number;
  label: string;
} {
  if (!booking || booking.booking_mode !== 'schedule') {
    return { active: false, expired: false, hoursLeft: 0, minutesLeft: 0, label: '' };
  }
  const status = String(booking.status || '').toLowerCase();
  if (booking.partner_id || !['searching', 'negotiating', 'pending'].includes(status)) {
    return { active: false, expired: false, hoursLeft: 0, minutesLeft: 0, label: '' };
  }

  const hours = Math.max(1, Math.round(expiryHours));
  const windowMs = hours * 60 * 60 * 1000;
  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) {
    return {
      active: true,
      expired: false,
      hoursLeft: hours,
      minutesLeft: 0,
      label: lang === 'ur' ? `${hours} گھنٹے تک فعال` : `${hours}h validity`,
    };
  }

  const remainingMs = windowMs - (nowMs - createdMs);
  if (remainingMs <= 0) {
    return {
      active: false,
      expired: true,
      hoursLeft: 0,
      minutesLeft: 0,
      label: lang === 'ur' ? `${hours} گھنٹے کی مدت ختم` : `Expired (${hours}h limit)`,
    };
  }

  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const hoursLeft = Math.floor(totalMinutes / 60);
  const minutesLeft = totalMinutes % 60;
  const label =
    lang === 'ur'
      ? `${hoursLeft} گھنٹے ${minutesLeft} منٹ باقی (${hours}h)`
      : `${hoursLeft}h ${minutesLeft}m left · ${hours}h`;

  return {
    active: true,
    expired: false,
    hoursLeft,
    minutesLeft,
    label,
  };
}

export function purgeAllLocalRidesCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith('pr_local_bookings_') ||
        k.startsWith('pr_trips_partner_') ||
        k.startsWith('pr_attendance_') ||
        k.startsWith('pr_active_booking_') ||
        (k.startsWith('pr_clean_slate_') && k !== CLEAN_SLATE_STORAGE_FLAG)
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access issues
  }
  try {
    const draftKeys = [
      'pr_initial_service',
      'pr_initial_mode',
      'pr_initial_package_days',
      'pr_initial_vehicle',
    ];
    for (const k of draftKeys) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // ignore sessionStorage access issues
  }
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      void window.caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter((name) => /api|runtime/i.test(name))
              .map((name) => window.caches.delete(name))
          )
        )
        .catch(() => {});
    }
  } catch {
    // ignore CacheStorage access issues
  }
}

export const MOBILE_CACHE_REFRESH_KEY = 'pr_client_cache_version';
export const MOBILE_CACHE_REFRESH_VERSION = '20261231_v30';

export function runOneTimeCleanSlatePurge(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(CLEAN_SLATE_STORAGE_FLAG) === '1') {
      return false;
    }
    purgeAllLocalRidesCache();
    window.localStorage.setItem(CLEAN_SLATE_STORAGE_FLAG, '1');
    return true;
  } catch {
    return false;
  }
}

export function runMobileCacheRefreshPurge(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(MOBILE_CACHE_REFRESH_KEY) === MOBILE_CACHE_REFRESH_VERSION) {
      return false;
    }
    // Clear stale cached config, legacy UI layout keys & media/workbox caches — NEVER delete pr_token_*, pr_user_*, or persistent login keys
    const staleKeys = [
      'pr_cached_public_config',
      'pr_cached_public_config_sig',
      'pr_cached_public_config_build',
      'pr_admin_config_lock_until',
      'pr_client_cache_version_prev',
      'pr_user_home_layout',
      'pr_user_auth_layout',
      'pr_last_crash_diag',
    ];
    for (const k of staleKeys) {
      window.localStorage.removeItem(k);
    }

    try {
      window.sessionStorage.removeItem('pr_sw_reloaded_ver');
      window.sessionStorage.removeItem('pr_dismissed_update_ver');
    } catch {
      // ignore sessionStorage errors
    }

    if ('caches' in window && typeof window.caches?.keys === 'function') {
      void window.caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter((name) => !/fonts/i.test(name))
              .map((name) => window.caches.delete(name))
          )
        )
        .catch(() => {});
    }

    if ('serviceWorker' in navigator && typeof navigator.serviceWorker?.getRegistrations === 'function') {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) {
            void reg.update().catch(() => {});
          }
        })
        .catch(() => {});
    }

    window.localStorage.setItem(MOBILE_CACHE_REFRESH_KEY, MOBILE_CACHE_REFRESH_VERSION);
    return true;
  } catch {
    return false;
  }
}

const URDU_CHAR_RE = /[\u0600-\u06FF]/;

const CITY_COUNTRY_TAIL_RE =
  /^(pakistan|پاکستان|rawalpindi|راولپنڈی|islamabad|اسلام\s*آباد|lahore|لاہور|karachi|کراچی|punjab|پنجاب|sindh|سندھ|kpk|ict|cantt|cantonment|\d{4,6})$/i;

const GENERIC_SUB_UNIT_RE =
  /^(phase|ph|sector|sec|block|blk|street|st|lane|avenue|ave|plot|house|road|rd|گلی|سیکٹر|فیز|بلاک)\b/i;

function pickSegmentForLanguage(raw: string, lang: Language): string {
  const parts = raw
    .split(/\s*[·/|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return raw;
  const urduPart = parts.find((p) => URDU_CHAR_RE.test(p));
  const latinPart = parts.find((p) => !URDU_CHAR_RE.test(p));
  if (lang === 'ur' && urduPart) return urduPart;
  if (lang === 'en' && latinPart) return latinPart;
  return parts[0];
}

function toUrduSectorCode(code: string): string {
  const letterMap: Record<string, string> = {
    E: 'ای',
    F: 'ایف',
    G: 'جی',
    H: 'ایچ',
    I: 'آئی',
    D: 'ڈی',
  };
  const m = code.trim().match(/^([DEFGHI])[- ]?(\d{1,2})(?:\/(\d))?$/i);
  if (!m) return code;
  const urLetter = letterMap[m[1].toUpperCase()] || m[1].toUpperCase();
  return `${urLetter} ${m[2]}${m[3] ? `/${m[3]}` : ''}`;
}

function toUrduInitial(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return '';
  const first = trimmed[0];
  const map: Record<string, string> = {
    'ب': 'بی',
    'پ': 'پی',
    'ت': 'ٹی',
    'ج': 'جے',
    'چ': 'سی',
    'د': 'ڈی',
    'ڈ': 'ڈی',
    'ر': 'آر',
    'ز': 'زی',
    'س': 'ایس',
    'ش': 'ایس',
    'ع': 'اے',
    'غ': 'جی',
    'ف': 'ایف',
    'ک': 'کے',
    'ق': 'کیو',
    'گ': 'جی',
    'ل': 'ایل',
    'م': 'ایم',
    'ن': 'این',
    'و': 'ڈبلیو',
    'ہ': 'ایچ',
    'ح': 'ایچ',
  };
  return map[first] || first;
}

const NOISE_STREET_PREFIX_RE =
  /^(house|h\.?\s*no|plot|flat|apt|apartment|shop|office|floor|street|st\.?|gali|lane|rd|road|block|blk|mohalla|village|union council|tehsil|district|گلی|مکان|پلاٹ|بلاک|سڑک)\b[\s#.:-]*[\da-z-]*$/i;

function formatAreaShortcut(rawArea: string, lang: Language): string {
  let text = rawArea.replace(/\s+/g, ' ').trim();
  if (!text) return text;

  // Compact parenthetical notes e.g. "F-7 Markaz (Jinnah Super)" -> "F-7 Markaz"
  text = text.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

  // Extract phase suffix if present so landmarks keep e.g. "Bahria Town Ph 8"
  const phaseMatch = text.match(/\b(?:phase|ph|فیز)\s*[-#:]?\s*(\d+[a-z]?|[ivx]+)\b/i);
  const phaseSuffixEn = phaseMatch ? ` Ph ${phaseMatch[1].toUpperCase()}` : '';
  const phaseSuffixUr = phaseMatch ? ` ${phaseMatch[1].toUpperCase()}` : '';

  const lower = text.toLowerCase();

  // Prominent Pakistani landmarks & towns (clear recognizable names)
  if (/\bbahria\s*enclave\b|بحریہ\s*انکلیو/i.test(text)) {
    return lang === 'ur' ? 'بحریہ انکلیو' : 'Bahria Enclave';
  }
  if (/\bbahria\s*town\b|بحریہ\s*ٹاؤن/i.test(text)) {
    if (/civic\s*center/i.test(text)) {
      return lang === 'ur' ? 'بحریہ سول سینٹر' : 'Bahria Civic Ctr';
    }
    if (/safari/i.test(text)) {
      return lang === 'ur' ? 'بحریہ سفاری' : 'Bahria Safari';
    }
    return lang === 'ur' ? `بحریہ ٹاؤن${phaseSuffixUr}` : `Bahria Town${phaseSuffixEn}`;
  }
  if (/\bgh?[ao]u?ri\s*town\b|(?:غوری|گوری|گھوڑی|گھوری)\s*ٹا[ؤو]ن/i.test(text)) {
    return lang === 'ur' ? `غوری ٹاؤن${phaseSuffixUr}` : `Ghauri Town${phaseSuffixEn}`;
  }
  if (/\bgulberg\s*greens?\b|گلبرگ\s*گرینز/i.test(text)) {
    return lang === 'ur' ? 'گلبرگ گرینز' : 'Gulberg Greens';
  }
  if (/\bjohar\s*town\b|جوہر\s*ٹاؤن/i.test(text)) {
    return lang === 'ur' ? `جوہر ٹاؤن${phaseSuffixUr}` : `Johar Town${phaseSuffixEn}`;
  }
  if (/\bmodel\s*town\b|ماڈل\s*ٹاؤن/i.test(text)) {
    return lang === 'ur' ? 'ماڈل ٹاؤن' : 'Model Town';
  }
  if (/\bsatellite\s*town\b|سیٹلائٹ\s*ٹاؤن/i.test(text)) {
    return lang === 'ur' ? 'سیٹلائٹ ٹاؤن' : 'Satellite Town';
  }
  if (/\bfaisal\s*town\b|فیصل\s*ٹاؤن/i.test(text)) {
    return lang === 'ur' ? 'فیصل ٹاؤن' : 'Faisal Town';
  }
  if (/\bkorang\s*town\b|کورنگ\s*ٹاؤن/i.test(text)) {
    return lang === 'ur' ? 'کورنگ ٹاؤن' : 'Korang Town';
  }
  if (/\bchaklala\s*scheme\b|چکلالہ\s*اسکیم/i.test(text)) {
    const num = text.match(/\b(iii|ii|i|3|2|1)\b/i)?.[1]?.toUpperCase() || '';
    const numTxt = num ? ` ${num}` : '';
    return lang === 'ur' ? `چکلالہ اسکیم${numTxt}` : `Chaklala Scheme${numTxt}`;
  }
  if (/\bs[ao]a?wa?n\s*garden\b|سوان\s*گارڈن/i.test(text)) {
    return lang === 'ur' ? 'سوان گارڈن' : 'Sawan Garden';
  }
  if (/\bt[-\s]?chowk\b|ٹی\s*چوک/i.test(text)) {
    return lang === 'ur' ? 'ٹی چوک' : 'T-Chowk';
  }
  if (/\bblue\s*area\b|بلیو\s*ایریا/i.test(text)) {
    return lang === 'ur' ? 'بلیو ایریا' : 'Blue Area';
  }
  if (/\bcentaurus\b|سینٹورس/i.test(text)) {
    return lang === 'ur' ? 'سینٹورس' : 'Centaurus';
  }
  if (/\bfaizabad\b|فیض\s*آباد/i.test(text)) {
    return lang === 'ur' ? 'فیض آباد' : 'Faizabad';
  }
  if (/\bzero\s*point\b|زیرو\s*پوائنٹ/i.test(text)) {
    return lang === 'ur' ? 'زیرو پوائنٹ' : 'Zero Point';
  }
  if (/\bpwd\b|پی\s*ڈبلیو\s*ڈی/i.test(text)) {
    return lang === 'ur' ? 'پی ڈبلیو ڈی' : 'PWD';
  }
  if (/\bdha\b|ڈی\s*ایچ\s*اے/i.test(text)) {
    return lang === 'ur' ? `ڈی ایچ اے${phaseSuffixUr}` : `DHA${phaseSuffixEn}`;
  }
  if (/\bsaddar\b|صدر/i.test(text)) {
    return lang === 'ur' ? 'صدر' : 'Saddar';
  }
  if (/\bgiga\s*mall\b|گیگا\s*مال/i.test(text)) {
    return lang === 'ur' ? 'گیگا مال' : 'Giga Mall';
  }
  if (/\bcommercial\s*market\b|کمرشل\s*مارکیٹ/i.test(text)) {
    return lang === 'ur' ? 'کمرشل مارکیٹ' : 'Commercial Market';
  }
  if (/\bcommittee\s*chowk\b|کمیٹی\s*چوک/i.test(text)) {
    return lang === 'ur' ? 'کمیٹی چوک' : 'Committee Chowk';
  }
  if (/\braja\s*baza+r\b|راجہ\s*بازار/i.test(text)) {
    return lang === 'ur' ? 'راجہ بازار' : 'Raja Bazar';
  }
  if (/\bshamsabad\b|شمس\s*آباد/i.test(text)) {
    return lang === 'ur' ? 'شمس آباد' : 'Shamsabad';
  }
  if (/\bmurree\s*road\b|مری\s*روڈ/i.test(text)) {
    return lang === 'ur' ? 'مری روڈ' : 'Murree Road';
  }
  if (/\bairport\b|ایئرپورٹ/i.test(text)) {
    return lang === 'ur' ? 'ایئرپورٹ' : 'Airport';
  }
  if (/\bpims\b|پمز/i.test(text)) {
    return lang === 'ur' ? 'پمز ہسپتال' : 'PIMS';
  }
  if (/\bnust\b|نسٹ/i.test(text)) {
    return lang === 'ur' ? 'نسٹ' : 'NUST';
  }
  if (/\bcomsats\b|کامسیٹس/i.test(text)) {
    return lang === 'ur' ? 'کامسیٹس' : 'COMSATS';
  }
  if (/\brawat\b|روات/i.test(text)) {
    return lang === 'ur' ? 'روات' : 'Rawat';
  }

  // Islamabad Sectors e.g. F-7 Markaz, G-11/3, I-8 Markaz
  const sectorMatch = text.match(/\b([DEFGHI][-\s]?\d{1,2}(?:\/\d)?)\b/i);
  if (sectorMatch) {
    const rawCode = sectorMatch[1].toUpperCase().replace(/\s+/g, '-');
    const hasMarkaz = /\bmarkaz\b|مرکز/i.test(lower);
    if (lang === 'ur') {
      return `${toUrduSectorCode(rawCode)}${hasMarkaz ? ' مرکز' : ''}`;
    }
    return `${rawCode}${hasMarkaz ? ' Markaz' : ''}`;
  }

  // Fallback tidy formatting
  if (lang === 'en') {
    return text
      .replace(/\bPhase\b/gi, 'Ph')
      .replace(/\bSector\b/gi, 'Sec')
      .replace(/\bFlyover\b/gi, '')
      .replace(/\bInterchange\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28);
  }

  return text
    .replace(/\bPhase\b/gi, 'فیز')
    .replace(/\bSector\b/gi, 'سیکٹر')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

const FAMOUS_LANDMARK_HINT_RE =
  /\b(bahria|dha|blue\s*area|faizabad|zero\s*point|saddar|gulberg|ghauri|gauri|faisal\s*town|satellite\s*town|chaklala|johar\s*town|model\s*town|korang|sawan|pwd|giga\s*mall|centaurus|airport|nust|comsats|pims|commercial\s*market|committee\s*chowk|raja\s*baza+r|shamsabad|murree\s*road|rawat|t[-\s]?chowk|[defghi][-\s]?\d{1,2})\b|بحریہ|ڈی\s*ایچ\s*اے|بلیو\s*ایریا|فیض\s*آباد|صدر|سیٹلائٹ|چکلالہ|غوری|گلبرگ|ایئرپورٹ/i;

export function extractShortAreaName(
  address?: string,
  fallback = 'Selected Location',
  lang: Language = 'en'
): string {
  const raw = String(address || '').trim();
  if (!raw) return fallback;
  const clean = pickSegmentForLanguage(raw, lang);
  const parts = clean
    .split(/[,،]/)
    .map((p) => p.replace(/\b\d{4,6}\b/g, '').trim())
    .filter((p) => p && !CITY_COUNTRY_TAIL_RE.test(p));

  // Scan the entire cleaned address first if a prominent Pakistani landmark / sector appears anywhere
  if (FAMOUS_LANDMARK_HINT_RE.test(clean)) {
    const landmarkPart = parts.find((p) => FAMOUS_LANDMARK_HINT_RE.test(p));
    if (landmarkPart) {
      const idx = parts.indexOf(landmarkPart);
      const nextPart = idx >= 0 ? parts[idx + 1] : '';
      const combined =
        nextPart && /\b(phase|ph|civic|markaz|فیز|مرکز|\d+)\b/i.test(nextPart)
          ? `${landmarkPart} ${nextPart}`
          : landmarkPart;
      return formatAreaShortcut(combined, lang) || fallback;
    }
    return formatAreaShortcut(clean, lang) || fallback;
  }

  // Filter out house/street/plot numbers so cards highlight area/locality name
  const areaParts = parts.filter((p) => !NOISE_STREET_PREFIX_RE.test(p));
  const pool = areaParts.length > 0 ? areaParts : parts;

  if (pool.length === 0) {
    const firstPart = clean.split(/[,،]/)[0]?.trim() || clean;
    return formatAreaShortcut(firstPart, lang) || fallback;
  }

  let candidate = pool[0];
  if (pool.length >= 2 && GENERIC_SUB_UNIT_RE.test(pool[0])) {
    candidate = `${pool[1]} ${pool[0]}`;
  } else if (pool.length >= 2 && /\b(phase|ph|civic|markaz|فیز|مرکز)\b/i.test(pool[1])) {
    candidate = `${pool[0]} ${pool[1]}`;
  }

  return formatAreaShortcut(candidate, lang) || fallback;
}

export function isValidGpsCoord(lat?: unknown, lng?: unknown): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === 'string' && lat.trim() === '') return false;
  if (typeof lng === 'string' && lng.trim() === '') return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (Math.abs(nLat) > 90 || Math.abs(nLng) > 180) return false;
  // Reject Null Island (0, 0) in Atlantic Ocean off West Africa
  if (Math.abs(nLat) < 0.001 && Math.abs(nLng) < 0.001) return false;
  return true;
}

export function extractValidGpsCoord(
  lat?: unknown,
  lng?: unknown
): { lat: number; lng: number } | null {
  if (!isValidGpsCoord(lat, lng)) return null;
  return { lat: Number(lat), lng: Number(lng) };
}

export function getGoogleMapsPinUrl(lat?: number | null, lng?: number | null, fallbackQuery?: string): string {
  const valid = extractValidGpsCoord(lat, lng);
  if (valid) {
    return `https://maps.google.com/?q=${valid.lat.toFixed(6)},${valid.lng.toFixed(6)}`;
  }
  return `https://maps.google.com/?q=${encodeURIComponent(fallbackQuery || 'Islamabad Pakistan')}`;
}

export function getGoogleMapsPointUrl(lat?: number | null, lng?: number | null, fallbackQuery?: string): string {
  const valid = extractValidGpsCoord(lat, lng);
  if (valid) {
    return `https://www.google.com/maps/search/?api=1&query=${valid.lat.toFixed(6)},${valid.lng.toFixed(6)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackQuery || 'Islamabad Pakistan')}`;
}

const WEEKDAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const WEEKDAY_FULL_EN: Record<string, string> = {
  mon: 'Monday',
  monday: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  tuesday: 'Tuesday',
  wed: 'Wednesday',
  wednesday: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  thursday: 'Thursday',
  fri: 'Friday',
  friday: 'Friday',
  sat: 'Saturday',
  saturday: 'Saturday',
  sun: 'Sunday',
  sunday: 'Sunday',
};

const WEEKDAY_FULL_UR: Record<string, string> = {
  mon: 'پیر',
  monday: 'پیر',
  tue: 'منگل',
  tues: 'منگل',
  tuesday: 'منگل',
  wed: 'بدھ',
  wednesday: 'بدھ',
  thu: 'جمعرات',
  thur: 'جمعرات',
  thurs: 'جمعرات',
  thursday: 'جمعرات',
  fri: 'جمعہ',
  friday: 'جمعہ',
  sat: 'ہفتہ',
  saturday: 'ہفتہ',
  sun: 'اتوار',
  sunday: 'اتوار',
};

export function formatScheduleDaysLabel(
  days?: string[] | null,
  lang: Language = 'en',
  fallback?: string
): string {
  const cleanList = Array.isArray(days)
    ? days.map((d) => String(d || '').trim()).filter(Boolean)
    : [];
  if (cleanList.length === 0) {
    return (
      fallback ||
      (lang === 'ur' ? 'پیر تا جمعہ' : 'Monday to Friday')
    );
  }

  const normalizedSet = new Set(
    cleanList.map((d) => {
      const k = d.toLowerCase();
      return WEEKDAY_ORDER.find((w) => k.startsWith(w.toLowerCase())) || d;
    })
  );

  const hasMonToFri =
    normalizedSet.size === 5 &&
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].every((d) => normalizedSet.has(d));
  if (hasMonToFri) {
    return lang === 'ur' ? 'پیر تا جمعہ' : 'Monday to Friday';
  }

  const hasMonToSat =
    normalizedSet.size === 6 &&
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].every((d) => normalizedSet.has(d));
  if (hasMonToSat) {
    return lang === 'ur' ? 'پیر تا ہفتہ' : 'Monday to Saturday';
  }

  const hasAll7 =
    normalizedSet.size === 7 && WEEKDAY_ORDER.every((d) => normalizedSet.has(d));
  if (hasAll7) {
    return lang === 'ur' ? 'روزانہ · پیر تا اتوار' : 'Every Day (Mon – Sun)';
  }

  const dict = lang === 'ur' ? WEEKDAY_FULL_UR : WEEKDAY_FULL_EN;
  return cleanList
    .map((d) => dict[d.toLowerCase()] || d)
    .join(lang === 'ur' ? '، ' : ', ');
}

export function getGoogleMapsRouteUrl(
  pickupLat?: number | null,
  pickupLng?: number | null,
  dropoffLat?: number | null,
  dropoffLng?: number | null,
  pickupLabel?: string,
  dropoffLabel?: string,
  waypoints?: Array<{ lat?: number | null; lng?: number | null; address?: string }>
): string {
  const pLat = Number(pickupLat);
  const pLng = Number(pickupLng);
  const dLat = Number(dropoffLat);
  const dLng = Number(dropoffLng);
  const hasOrigin = Number.isFinite(pLat) && Number.isFinite(pLng) && (Math.abs(pLat) > 0.001 || Math.abs(pLng) > 0.001);
  const hasDest = Number.isFinite(dLat) && Number.isFinite(dLng) && (Math.abs(dLat) > 0.001 || Math.abs(dLng) > 0.001);
  const origin = hasOrigin ? `${pLat.toFixed(6)},${pLng.toFixed(6)}` : encodeURIComponent(pickupLabel || 'Islamabad');
  const destination = hasDest ? `${dLat.toFixed(6)},${dLng.toFixed(6)}` : encodeURIComponent(dropoffLabel || 'Rawalpindi');
  const validWaypoints = Array.isArray(waypoints)
    ? waypoints
        .slice(0, 10)
        .map((w) => {
          const wLat = Number(w?.lat);
          const wLng = Number(w?.lng);
          if (Number.isFinite(wLat) && Number.isFinite(wLng) && (Math.abs(wLat) > 0.001 || Math.abs(wLng) > 0.001)) {
            return `${wLat.toFixed(6)},${wLng.toFixed(6)}`;
          }
          if (w?.address?.trim()) return encodeURIComponent(w.address.trim());
          return '';
        })
        .filter(Boolean)
    : [];
  const waypointsParam = validWaypoints.length > 0 ? `&waypoints=${validWaypoints.join('|')}` : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${waypointsParam}&travelmode=driving`;
}

export function getGoogleMapsNavigationUrl(
  destLat?: number | null,
  destLng?: number | null,
  fallbackDestLabel?: string,
  originLat?: number | null,
  originLng?: number | null
): string {
  const dLat = Number(destLat);
  const dLng = Number(destLng);
  const hasDest =
    Number.isFinite(dLat) && Number.isFinite(dLng) && (Math.abs(dLat) > 0.001 || Math.abs(dLng) > 0.001);
  const destination = hasDest
    ? `${dLat.toFixed(6)},${dLng.toFixed(6)}`
    : encodeURIComponent(fallbackDestLabel || 'Islamabad Pakistan');

  const oLat = Number(originLat);
  const oLng = Number(originLng);
  const hasOrigin =
    Number.isFinite(oLat) && Number.isFinite(oLng) && (Math.abs(oLat) > 0.001 || Math.abs(oLng) > 0.001);
  const originParam = hasOrigin ? `&origin=${oLat.toFixed(6)},${oLng.toFixed(6)}` : '';

  return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${destination}&travelmode=driving`;
}

export function buildBookingShareText(
  booking: Booking,
  extras?: {
    packageDays?: number;
    travelDays?: string[];
    vehicleName?: string;
    passengerName?: string;
    passengerPhone?: string;
  }
): string {
  const isInstant = booking.booking_mode === 'go_now';
  const serviceName = isInstant
    ? 'Instant Ride'
    : booking.service_type === 'pick_and_drop'
    ? 'Pick & Drop'
    : booking.service_type === 'ride_sharing'
    ? 'Ride Sharing'
    : 'Fuel Sharing';

  const pickupArea = extractShortAreaName(booking.pickup_address, 'Pickup Point');
  const dropoffArea = extractShortAreaName(booking.dropoff_address, 'Drop-off Point');
  const pickupMapUrl = getGoogleMapsPinUrl(booking.pickup_lat, booking.pickup_lng, booking.pickup_address);
  const dropoffMapUrl = getGoogleMapsPinUrl(booking.dropoff_lat, booking.dropoff_lng, booking.dropoff_address);
  const liveRouteUrl = getGoogleMapsRouteUrl(
    booking.pickup_lat,
    booking.pickup_lng,
    booking.dropoff_lat,
    booking.dropoff_lng,
    booking.pickup_address,
    booking.dropoff_address
  );

  const days =
    extras?.travelDays && extras.travelDays.length > 0
      ? extras.travelDays
      : Array.isArray(booking.schedule_days)
      ? booking.schedule_days
      : [];
  const fareAmount = Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr || booking.total_bill_pkr || 0);
  const vehicleLabel = (extras?.vehicleName || booking.vehicle_category_name || 'Standard').split('·')[0].trim();
  const passengerLabel = extras?.passengerName || booking.passenger_name || 'Passenger';
  const passengerContact = extras?.passengerPhone || booking.passenger_phone || '';

  const scheduleBlock = isInstant
    ? `Timing: Immediate`
    : [
        `Schedule: ${booking.pickup_date || 'Today'} | ${booking.pickup_time || 'Morning'} -> ${booking.expected_dropoff_time || 'Evening'}`,
        `Package: ${extras?.packageDays ? `${extras.packageDays} Days | ` : ''}${booking.return_journey ? 'Two-Way (Return)' : 'One-Way'}`,
        days.length > 0 ? `Days: ${days.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join('\n');

  return `*PRO RIDER AI — ${serviceName.toUpperCase()}*
ID: ${booking.id} | Fare: Rs. ${fareAmount.toLocaleString()}

*Pickup:* ${pickupArea}
${booking.pickup_address}
Google Map: ${pickupMapUrl}

*Drop-off:* ${dropoffArea}
${booking.dropoff_address}
Google Map: ${dropoffMapUrl}

*Live Route:* ${liveRouteUrl}

${scheduleBlock}
Vehicle: ${vehicleLabel} (${booking.seats_requested || 1} Seat) | ${booking.distance_km} km
Passenger: ${passengerLabel}${passengerContact ? ` (${passengerContact})` : ''}`;
}

export function buildBookingWhatsAppUrl(
  booking: Booking,
  extras?: {
    packageDays?: number;
    travelDays?: string[];
    vehicleName?: string;
    passengerName?: string;
    passengerPhone?: string;
  }
): string {
  const summaryText = buildBookingShareText(booking, extras);
  return `https://wa.me/${OFFICIAL_WHATSAPP_E164}?text=${encodeURIComponent(summaryText)}`;
}

export function triggerExternalUrl(url: string): void {
  if (typeof document === 'undefined' || !url) return;
  const trimmed = String(url).trim();
  if (!trimmed) return;
  if (/^(tel:|mailto:)/i.test(trimmed)) {
    try {
      window.location.href = trimmed;
    } catch {
      // ignore
    }
    return;
  }
  try {
    const a = document.createElement('a');
    a.href = trimmed;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch {
    try {
      window.open(trimmed, '_blank', 'noopener,noreferrer');
    } catch {
      // ignore safely without replacing current SPA window
    }
  }
}

export function isFemaleBooking(
  booking: (Partial<Booking> & Record<string, any>) | null | undefined
): boolean {
  if (!booking) return false;
  const pGender = String(booking.passenger_gender || '').toLowerCase().trim();
  const sGender = String(booking.seat_gender || '').toLowerCase().trim();
  if (pGender === 'female' || pGender === 'ladies' || sGender === 'female' || sGender === 'ladies') {
    return true;
  }
  if (Boolean(booking.female_only)) return true;
  const notes = String(booking.notes || '');
  return /:ladies\b|\bfemale[\s_-]?only\b|\bladies[\s_-]?only\b|\bfemale passenger\b/i.test(notes);
}

interface ParsedClock {
  hour12: number;
  minute: number;
  ampm: 'AM' | 'PM';
}

function parseClockString(raw?: string | null): ParsedClock | null {
  if (!raw) return null;
  const cleaned = String(raw).trim();
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) return null;

  let ampm: 'AM' | 'PM';
  if (match[3]) {
    ampm = match[3].toUpperCase() === 'PM' ? 'PM' : 'AM';
    if (hour === 0) hour = 12;
    if (hour > 12) {
      ampm = hour >= 12 ? 'PM' : 'AM';
      hour = ((hour - 1) % 12) + 1;
    }
  } else {
    if (hour > 23) return null;
    ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 === 0 ? 12 : hour % 12;
  }

  return { hour12: hour, minute, ampm };
}

function formatClockCompact(clock: ParsedClock): string {
  return clock.minute === 0
    ? String(clock.hour12)
    : `${clock.hour12}:${String(clock.minute).padStart(2, '0')}`;
}

export function formatSimpleTimeRange(
  startTime?: string | null,
  endTime?: string | null,
  lang: Language = 'en',
  fallback?: string
): string {
  const activeLang: Language = lang === 'ur' ? 'ur' : 'en';
  const defaultFallback = activeLang === 'ur' ? '9 تا 6 شام' : '9 to 6 PM';
  const resolvedFallback = fallback || defaultFallback;

  const start = parseClockString(startTime);
  const end = parseClockString(endTime);

  if (activeLang === 'ur') {
    const amLabel = 'صبح';
    const pmLabel = 'شام';
    if (start && end) {
      const sText = formatClockCompact(start);
      const eText = formatClockCompact(end);
      if (start.ampm === 'PM' && end.ampm === 'AM') {
        return `${sText} ${pmLabel} تا ${eText} ${amLabel}`;
      }
      return `${sText} تا ${eText} ${end.ampm === 'AM' ? amLabel : pmLabel}`;
    }
    if (start) {
      return `${formatClockCompact(start)} ${start.ampm === 'AM' ? amLabel : pmLabel}`;
    }
    const rawStart = String(startTime || '').trim();
    if (!rawStart) return resolvedFallback;
    if (/immediate|فوری/i.test(rawStart)) return 'فوری';
    return rawStart
      .replace(/\bAM\b/gi, amLabel)
      .replace(/\bPM\b/gi, pmLabel);
  }

  if (start && end) {
    const sText = formatClockCompact(start);
    const eText = formatClockCompact(end);
    if (start.ampm === 'PM' && end.ampm === 'AM') {
      return `${sText} PM to ${eText} AM`;
    }
    return `${sText} to ${eText} ${end.ampm}`;
  }

  if (start) {
    return `${formatClockCompact(start)} ${start.ampm}`;
  }

  const rawStart = String(startTime || '').trim();
  return rawStart || resolvedFallback;
}

const SHORT_WEEKDAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const SHORT_WEEKDAY_LABELS_EN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
const SHORT_WEEKDAY_LABELS_UR = ['پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ', 'اتوار'] as const;

export function formatShortcutDaysRange(
  days?: string[] | null,
  lang: Language = 'en',
  fallback?: string
): string {
  const activeLang: Language = lang === 'ur' ? 'ur' : 'en';
  const labels = activeLang === 'ur' ? SHORT_WEEKDAY_LABELS_UR : SHORT_WEEKDAY_LABELS_EN;
  const arrow = activeLang === 'ur' ? ' ← ' : ' → ';
  const defaultFallback = activeLang === 'ur' ? 'پیر ← جمعہ' : 'MON → FRI';
  const resolvedFallback = fallback || defaultFallback;

  if (!Array.isArray(days) || days.length === 0) return resolvedFallback;

  const indices = Array.from(
    new Set(
      days
        .map((d) => String(d || '').trim().toLowerCase().slice(0, 3))
        .map((abbr) => SHORT_WEEKDAY_ORDER.indexOf(abbr as (typeof SHORT_WEEKDAY_ORDER)[number]))
        .filter((idx) => idx >= 0)
    )
  ).sort((a, b) => a - b);

  if (indices.length === 0) {
    if (activeLang === 'ur') {
      return (
        days
          .map((d) => {
            const k = String(d || '').trim().toLowerCase();
            return WEEKDAY_FULL_UR[k] || String(d).trim();
          })
          .filter(Boolean)
          .join(' · ') || resolvedFallback
      );
    }
    return days.map((d) => String(d).trim().slice(0, 3).toUpperCase()).filter(Boolean).join(' · ') || resolvedFallback;
  }
  if (indices.length === 1) {
    return labels[indices[0]];
  }
  const first = indices[0];
  const last = indices[indices.length - 1];
  if (last - first + 1 === indices.length) {
    return `${labels[first]}${arrow}${labels[last]}`;
  }
  return indices.map((idx) => labels[idx]).join(' · ');
}
