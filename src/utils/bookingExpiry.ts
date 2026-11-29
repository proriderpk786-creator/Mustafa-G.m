import type { Booking, Language } from '../types';

export const SCHEDULED_VALIDITY_HOURS = 60;
export const SCHEDULED_VALIDITY_MS = SCHEDULED_VALIDITY_HOURS * 60 * 60 * 1000;
export const OFFICIAL_WHATSAPP_E164 = '923125007782';
export const OFFICIAL_WHATSAPP_DISPLAY = '03125007782';

export function isScheduledPendingExpired(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!booking) return false;
  if (booking.booking_mode !== 'schedule') return false;
  if (booking.partner_id) return false;
  const status = String(booking.status || '').toLowerCase();
  if (!['searching', 'negotiating', 'pending'].includes(status)) return false;

  const createdMs = booking.created_at ? Date.parse(booking.created_at) : NaN;
  if (!Number.isFinite(createdMs) || createdMs <= 0) return false;
  return nowMs - createdMs >= SCHEDULED_VALIDITY_MS;
}

export function getScheduledWindowInfo(
  booking: Pick<Booking, 'booking_mode' | 'status' | 'partner_id' | 'created_at'> | null | undefined,
  lang: Language = 'en',
  nowMs: number = Date.now()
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

  const createdMs = booking.created_at ? Date.parse(booking.created_at) : NaN;
  if (!Number.isFinite(createdMs) || createdMs <= 0) {
    return {
      active: true,
      expired: false,
      hoursLeft: SCHEDULED_VALIDITY_HOURS,
      minutesLeft: 0,
      label: lang === 'ur' ? '60 گھنٹے تک فعال' : '60h validity',
    };
  }

  const remainingMs = SCHEDULED_VALIDITY_MS - (nowMs - createdMs);
  if (remainingMs <= 0) {
    return {
      active: false,
      expired: true,
      hoursLeft: 0,
      minutesLeft: 0,
      label: lang === 'ur' ? '60 گھنٹے کی مدت ختم' : 'Expired (60h limit)',
    };
  }

  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const hoursLeft = Math.floor(totalMinutes / 60);
  const minutesLeft = totalMinutes % 60;
  const label =
    lang === 'ur'
      ? `${hoursLeft} گھنٹے ${minutesLeft} منٹ باقی (60h)`
      : `${hoursLeft}h ${minutesLeft}m left · 60h`;

  return {
    active: true,
    expired: false,
    hoursLeft,
    minutesLeft,
    label,
  };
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

export function getGoogleMapsPinUrl(lat?: number | null, lng?: number | null, fallbackQuery?: string): string {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (Number.isFinite(nLat) && Number.isFinite(nLng) && (Math.abs(nLat) > 0.001 || Math.abs(nLng) > 0.001)) {
    return `https://maps.google.com/?q=${nLat.toFixed(6)},${nLng.toFixed(6)}`;
  }
  return `https://maps.google.com/?q=${encodeURIComponent(fallbackQuery || 'Islamabad Pakistan')}`;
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
