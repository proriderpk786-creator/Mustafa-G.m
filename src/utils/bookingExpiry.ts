import type { Booking, Language } from '../types';

export const INSTANT_VALIDITY_MINUTES = 2;
export const INSTANT_VALIDITY_MS = INSTANT_VALIDITY_MINUTES * 60 * 1000;
export const SCHEDULED_VALIDITY_HOURS = 24;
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

export function isInstantBookingExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking || booking.booking_mode !== 'go_now') return false;
  const status = String(booking.status || '').toLowerCase();
  const isOngoingTrip =
    Boolean(booking.partner_id) &&
    ['confirmed', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(status);
  if (isOngoingTrip) return false;

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs >= INSTANT_VALIDITY_MS;
}

export function isScheduledPendingExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): boolean {
  if (!booking) return false;
  if (booking.booking_mode !== 'schedule') return false;
  if (booking.partner_id) return false;
  const status = String(booking.status || '').toLowerCase();
  if (!['searching', 'negotiating', 'pending'].includes(status)) return false;

  const createdMs = parseBookingCreatedMs(booking.created_at);
  if (!Number.isFinite(createdMs)) return false;
  const windowMs = Math.max(1, expiryHours) * 60 * 60 * 1000;
  return nowMs - createdMs >= windowMs;
}

export function isScheduledHistoryPurged(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now(),
  expiryHours: number = SCHEDULED_VALIDITY_HOURS
): boolean {
  if (!booking || booking.booking_mode !== 'schedule') return false;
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
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking) return true;
  if (booking.booking_mode === 'go_now') {
    return isInstantBookingExpired(booking, nowMs);
  }
  return isScheduledPendingExpired(booking, nowMs) || isScheduledHistoryPurged(booking, nowMs);
}

export function isBookingCompleted(
  booking: Pick<Booking, 'status'> | null | undefined
): boolean {
  if (!booking) return false;
  return String(booking.status || '').toLowerCase() === 'completed';
}

export function isPassengerRideRetentionExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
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

export function extractShortAreaName(address?: string, fallback = 'Selected Location'): string {
  const clean = String(address || '').trim();
  if (!clean) return fallback;
  const parts = clean
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^pakistan$/i.test(p));
  if (parts.length === 0) return clean.slice(0, 60);
  if (parts.length === 1) return parts[0].slice(0, 65);
  return `${parts[0]}, ${parts[parts.length - 1]}`.slice(0, 72);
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
      (lang === 'ur' ? 'پیر تا جمعہ (Mon – Fri)' : 'Monday to Friday (Mon – Fri)')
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
    return lang === 'ur' ? 'پیر تا جمعہ (Mon – Fri)' : 'Monday to Friday (Mon – Fri)';
  }

  const hasMonToSat =
    normalizedSet.size === 6 &&
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].every((d) => normalizedSet.has(d));
  if (hasMonToSat) {
    return lang === 'ur' ? 'پیر تا ہفتہ (Mon – Sat)' : 'Monday to Saturday (Mon – Sat)';
  }

  const hasAll7 =
    normalizedSet.size === 7 && WEEKDAY_ORDER.every((d) => normalizedSet.has(d));
  if (hasAll7) {
    return lang === 'ur' ? 'روزانہ · پیر تا اتوار (7 دن)' : 'Every Day (Mon – Sun)';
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
  dropoffLabel?: string
): string {
  const pLat = Number(pickupLat);
  const pLng = Number(pickupLng);
  const dLat = Number(dropoffLat);
  const dLng = Number(dropoffLng);
  const hasOrigin = Number.isFinite(pLat) && Number.isFinite(pLng) && (Math.abs(pLat) > 0.001 || Math.abs(pLng) > 0.001);
  const hasDest = Number.isFinite(dLat) && Number.isFinite(dLng) && (Math.abs(dLat) > 0.001 || Math.abs(dLng) > 0.001);
  const origin = hasOrigin ? `${pLat.toFixed(6)},${pLng.toFixed(6)}` : encodeURIComponent(pickupLabel || 'Islamabad');
  const destination = hasDest ? `${dLat.toFixed(6)},${dLng.toFixed(6)}` : encodeURIComponent(dropoffLabel || 'Rawalpindi');
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving`;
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
  try {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch {
    try {
      window.location.assign(url);
    } catch {
      // ignore
    }
  }
}
