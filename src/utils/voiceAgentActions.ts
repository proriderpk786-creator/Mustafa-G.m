import type { Booking, FleetCategory, MapPoint, PublicConfig, RouteResult, ServiceType } from '../types';
import { computeSeatFareMultiplier } from './fleetCategory';

export interface FrequentRouteSummary {
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  count: number;
  lastServiceType: ServiceType;
  lastBookingMode: 'go_now' | 'schedule';
  lastVehicleCategoryId: string;
  lastFarePkr: number;
}

export interface VoicePreparedRideDraft {
  bookingMode: 'go_now' | 'schedule';
  serviceType: ServiceType;
  pickup: MapPoint;
  dropoff: MapPoint;
  route: RouteResult;
  vehicleCategoryId: string;
  vehicleCategoryName: string;
  seatsRequested: number;
  returnJourney: boolean;
  packageDays: number;
  pickupTime: string;
  dropoffTime: string;
  estimatedFarePkr: number;
  ratePerKmPkr: number;
  proposedFarePkr?: number;
  autoSubmit?: boolean;
  openReviewModal?: boolean;
}

export interface AiUiActionDetail {
  action:
    | 'open_instant_mode'
    | 'open_schedule_mode'
    | 'open_review_modal'
    | 'confirm_booking_now'
    | 'select_vehicle'
    | 'set_offer_fare'
    | 'open_active_trip_map'
    | 'open_cancel_modal'
    | 'reset_gps_pickup';
  bookingMode?: 'go_now' | 'schedule';
  serviceType?: ServiceType;
  vehicleCategoryId?: string;
  vehiclePreference?: string;
  farePkr?: number;
}

export interface LiveToolCallPayload {
  id?: string;
  name: string;
  args: Record<string, any>;
}

export type LiveToolExecutor = (
  name: string,
  args: Record<string, any>
) => Promise<Record<string, unknown>>;

const KNOWN_PK_LANDMARKS: Array<{
  keywords: string[];
  searchHint: string;
  label: string;
  lat: number;
  lng: number;
}> = [
  {
    keywords: ['faizabad', 'فیض آباد', 'فیض اباد'],
    searchHint: 'Faizabad Interchange Islamabad',
    label: 'Faizabad Interchange, Islamabad / Rawalpindi',
    lat: 33.664963,
    lng: 73.087013,
  },
  {
    keywords: ['blue area', 'jinnah avenue', 'بلیو ایریا', 'جناح ایونیو'],
    searchHint: 'Blue Area Jinnah Avenue Islamabad',
    label: 'Blue Area, Jinnah Avenue, Islamabad',
    lat: 33.7077,
    lng: 73.0501,
  },
  {
    keywords: ['centaurus', 'سینٹورس', 'سنٹورس'],
    searchHint: 'Centaurus Mall Islamabad',
    label: 'Centaurus Mall, Islamabad',
    lat: 33.7082,
    lng: 73.0499,
  },
  {
    keywords: ['zero point', 'زیرو پوائنٹ'],
    searchHint: 'Zero Point Interchange Islamabad',
    label: 'Zero Point Interchange, Islamabad',
    lat: 33.6881,
    lng: 73.0586,
  },
  {
    keywords: ['pims', 'پمز', 'pims hospital'],
    searchHint: 'PIMS Hospital G-8/3 Islamabad',
    label: 'PIMS Hospital, G-8/3, Islamabad',
    lat: 33.7031,
    lng: 73.0528,
  },
  {
    keywords: ['f-10', 'f10', 'ایف 10', 'ایف دس'],
    searchHint: 'F-10 Markaz Islamabad',
    label: 'F-10 Markaz, Islamabad',
    lat: 33.6967,
    lng: 73.0114,
  },
  {
    keywords: ['f-11', 'f11', 'ایف 11', 'ایف گیارہ'],
    searchHint: 'F-11 Markaz Islamabad',
    label: 'F-11 Markaz, Islamabad',
    lat: 33.6841,
    lng: 72.9886,
  },
  {
    keywords: ['f-8', 'f8', 'ایف 8', 'ایف آٹھ'],
    searchHint: 'F-8 Markaz Islamabad',
    label: 'F-8 Markaz, Islamabad',
    lat: 33.7115,
    lng: 73.0402,
  },
  {
    keywords: ['f-7', 'f7', 'jinnah super', 'ایف 7', 'ایف سات', 'جناح سپر'],
    searchHint: 'F-7 Markaz Jinnah Super Islamabad',
    label: 'F-7 Markaz (Jinnah Super), Islamabad',
    lat: 33.7209,
    lng: 73.0566,
  },
  {
    keywords: ['f-6', 'f6', 'super market', 'ایف 6', 'ایف چھ', 'سپر مارکیٹ'],
    searchHint: 'F-6 Markaz Super Market Islamabad',
    label: 'F-6 Markaz (Super Market), Islamabad',
    lat: 33.7305,
    lng: 73.0764,
  },
  {
    keywords: ['e-11', 'e11', 'ای 11', 'ای گیارہ'],
    searchHint: 'E-11 Markaz Islamabad',
    label: 'E-11 Markaz, Islamabad',
    lat: 33.7037,
    lng: 72.9765,
  },
  {
    keywords: ['d-12', 'd12', 'ڈی 12', 'ڈی بارہ'],
    searchHint: 'D-12 Markaz Islamabad',
    label: 'D-12 Markaz, Islamabad',
    lat: 33.6978,
    lng: 72.9465,
  },
  {
    keywords: ['g-6', 'g6', 'aabpara', 'آبپارہ', 'جی 6', 'جی چھ'],
    searchHint: 'Aabpara Market G-6 Islamabad',
    label: 'Aabpara Market, G-6, Islamabad',
    lat: 33.7124,
    lng: 73.0846,
  },
  {
    keywords: ['g-7', 'g7', 'sitara market', 'ستارہ مارکیٹ', 'جی 7', 'جی سات'],
    searchHint: 'Sitara Market G-7 Islamabad',
    label: 'Sitara Market, G-7, Islamabad',
    lat: 33.7054,
    lng: 73.0686,
  },
  {
    keywords: ['g-8', 'g8', 'جی 8', 'جی آٹھ'],
    searchHint: 'G-8 Markaz Islamabad',
    label: 'G-8 Markaz, Islamabad',
    lat: 33.6987,
    lng: 73.0539,
  },
  {
    keywords: ['g-9', 'g9', 'karachi company', 'کراچی کمپنی', 'جی 9', 'جی نو'],
    searchHint: 'G-9 Markaz Karachi Company Islamabad',
    label: 'G-9 Markaz (Karachi Company), Islamabad',
    lat: 33.6897,
    lng: 73.0338,
  },
  {
    keywords: ['g-10', 'g10', 'جی 10', 'جی دس'],
    searchHint: 'G-10 Markaz Islamabad',
    label: 'G-10 Markaz, Islamabad',
    lat: 33.6793,
    lng: 73.0145,
  },
  {
    keywords: ['g-11', 'g11', 'جی 11', 'جی گیارہ'],
    searchHint: 'G-11 Markaz Islamabad',
    label: 'G-11 Markaz, Islamabad',
    lat: 33.6695,
    lng: 72.9992,
  },
  {
    keywords: ['g-13', 'g13', 'جی 13', 'جی تیرہ'],
    searchHint: 'G-13 Markaz Islamabad',
    label: 'G-13 Markaz, Islamabad',
    lat: 33.6512,
    lng: 72.9685,
  },
  {
    keywords: ['i-8', 'i8', 'آئی 8', 'آئی آٹھ'],
    searchHint: 'I-8 Markaz Islamabad',
    label: 'I-8 Markaz, Islamabad',
    lat: 33.6685,
    lng: 73.0748,
  },
  {
    keywords: ['i-9', 'i9', 'آئی 9', 'آئی نو'],
    searchHint: 'I-9 Markaz Islamabad',
    label: 'I-9 Markaz, Islamabad',
    lat: 33.6584,
    lng: 73.0563,
  },
  {
    keywords: ['i-10', 'i10', 'آئی 10', 'آئی دس'],
    searchHint: 'I-10 Markaz Islamabad',
    label: 'I-10 Markaz, Islamabad',
    lat: 33.6494,
    lng: 73.0365,
  },
  {
    keywords: ['h-12', 'h12', 'nust', 'نسٹ'],
    searchHint: 'NUST H-12 Islamabad',
    label: 'NUST University, H-12, Islamabad',
    lat: 33.6425,
    lng: 72.9906,
  },
  {
    keywords: ['faisal mosque', 'فیصل مسجد'],
    searchHint: 'Faisal Mosque Islamabad',
    label: 'Faisal Mosque, Islamabad',
    lat: 33.7295,
    lng: 73.0372,
  },
  {
    keywords: ['serena', 'سرینا', 'pak secretariat', 'سیکرٹریٹ'],
    searchHint: 'Serena Hotel Islamabad',
    label: 'Serena Hotel / Diplomatic Enclave, Islamabad',
    lat: 33.7202,
    lng: 73.1032,
  },
  {
    keywords: ['islamabad airport', 'new airport', 'airport', 'ہوائی اڈہ', 'ایئرپورٹ', 'ائیرپورٹ'],
    searchHint: 'Islamabad International Airport',
    label: 'Islamabad International Airport',
    lat: 33.5499,
    lng: 72.8256,
  },
  {
    keywords: ['saddar', 'صدر', 'rawalpindi saddar'],
    searchHint: 'Saddar Rawalpindi',
    label: 'Saddar, Rawalpindi',
    lat: 33.5975,
    lng: 73.0528,
  },
  {
    keywords: ['commercial market', 'کمرشل مارکیٹ', 'satellite town', 'سیٹلائٹ ٹاؤن'],
    searchHint: 'Commercial Market Satellite Town Rawalpindi',
    label: 'Commercial Market, Satellite Town, Rawalpindi',
    lat: 33.6384,
    lng: 73.0715,
  },
  {
    keywords: ['6th road', 'sixth road', 'سکس روڈ', 'سکسٹھ روڈ'],
    searchHint: '6th Road Murree Road Rawalpindi',
    label: '6th Road, Murree Road, Rawalpindi',
    lat: 33.6421,
    lng: 73.0772,
  },
  {
    keywords: ['chandni chowk', 'چاندنی چوک'],
    searchHint: 'Chandni Chowk Murree Road Rawalpindi',
    label: 'Chandni Chowk, Murree Road, Rawalpindi',
    lat: 33.6317,
    lng: 73.0695,
  },
  {
    keywords: ['committee chowk', 'کمیٹی چوک'],
    searchHint: 'Committee Chowk Rawalpindi',
    label: 'Committee Chowk, Rawalpindi',
    lat: 33.6064,
    lng: 73.0598,
  },
  {
    keywords: ['raja bazar', 'raja bazaar', 'راجہ بازار'],
    searchHint: 'Raja Bazaar Rawalpindi',
    label: 'Raja Bazaar, Rawalpindi',
    lat: 33.6152,
    lng: 73.0568,
  },
  {
    keywords: ['chaklala', 'چکلالہ'],
    searchHint: 'Chaklala Scheme 3 Rawalpindi',
    label: 'Chaklala Scheme III, Rawalpindi',
    lat: 33.5923,
    lng: 73.0894,
  },
  {
    keywords: ['bahria town', 'بحریہ ٹاؤن', 'بحریہ'],
    searchHint: 'Bahria Town Phase 7 Rawalpindi',
    label: 'Bahria Town Phase 7, Rawalpindi / Islamabad',
    lat: 33.5245,
    lng: 73.0958,
  },
  {
    keywords: ['dha phase 2', 'dha', 'ڈی ایچ اے'],
    searchHint: 'DHA Phase 2 Islamabad',
    label: 'DHA Phase 2, Islamabad',
    lat: 33.5276,
    lng: 73.1538,
  },
  {
    keywords: ['giga mall', 'گیگا مال'],
    searchHint: 'Giga Mall DHA Phase 2 Islamabad',
    label: 'Giga Mall, GT Road, DHA Phase 2, Islamabad',
    lat: 33.5206,
    lng: 73.1621,
  },
  {
    keywords: ['gulshanabad', 'gulshan abad', 'gulshan-e-abad', 'گلشن آباد'],
    searchHint: 'Gulshanabad Adiala Road Rawalpindi',
    label: 'Gulshanabad, Rawalpindi',
    lat: 33.5416,
    lng: 73.0638,
  },
  {
    keywords: ['gulberg greens', 'gulberg green', 'gulberg islamabad', 'گلبرگ گرین', 'گلبرگ گرینز'],
    searchHint: 'Gulberg Greens Islamabad Expressway Islamabad',
    label: 'Gulberg Greens, Islamabad',
    lat: 33.6063,
    lng: 73.1628,
  },
  {
    keywords: ['ghauri town', 'ghouri town', 'غوری ٹاؤن'],
    searchHint: 'Ghauri Town Islamabad',
    label: 'Ghauri Town, Islamabad',
    lat: 33.6386,
    lng: 73.1198,
  },
  {
    keywords: ['barakahu', 'bhara kahu', 'bara kahu', 'بارہ کہو'],
    searchHint: 'Bhara Kahu Murree Road Islamabad',
    label: 'Bhara Kahu, Islamabad',
    lat: 33.7437,
    lng: 73.1757,
  },
  {
    keywords: ['pwd', 'pwd housing', 'پی ڈبلیو ڈی'],
    searchHint: 'PWD Housing Society Islamabad',
    label: 'PWD Housing Society, Islamabad',
    lat: 33.5707,
    lng: 73.1449,
  },
  {
    keywords: ['soan garden', 'سوان گارڈن'],
    searchHint: 'Soan Garden Islamabad',
    label: 'Soan Garden, Islamabad',
    lat: 33.5625,
    lng: 73.1516,
  },
  {
    keywords: ['korang town', 'کورنگ ٹاؤن'],
    searchHint: 'Korang Town Islamabad',
    label: 'Korang Town, Islamabad',
    lat: 33.5698,
    lng: 73.1337,
  },
  {
    keywords: ['adiala road', 'adyala road', 'ادیالہ روڈ'],
    searchHint: 'Adiala Road Rawalpindi',
    label: 'Adiala Road, Rawalpindi',
    lat: 33.5515,
    lng: 73.0468,
  },
  {
    keywords: ['khanna pul', 'khana pul', 'کھنہ پل'],
    searchHint: 'Khanna Pul Rawalpindi',
    label: 'Khanna Pul, Rawalpindi / Islamabad',
    lat: 33.6317,
    lng: 73.1095,
  },
  {
    keywords: ['b-17', 'b17', 'multi gardens', 'بی 17'],
    searchHint: 'Multi Gardens B-17 Islamabad',
    label: 'Multi Gardens B-17, Islamabad',
    lat: 33.6881,
    lng: 72.8266,
  },
  {
    keywords: ['park view city', 'park view', 'پارک ویو'],
    searchHint: 'Park View City Islamabad',
    label: 'Park View City, Islamabad',
    lat: 33.7044,
    lng: 73.2266,
  },
  {
    keywords: ['chak shahzad', 'چک شہزاد'],
    searchHint: 'Chak Shahzad Islamabad',
    label: 'Chak Shahzad, Islamabad',
    lat: 33.6695,
    lng: 73.1566,
  },
  {
    keywords: ['tramri', 'tramri chowk', 'ترامڑی'],
    searchHint: 'Tramri Chowk Islamabad',
    label: 'Tramri Chowk, Islamabad',
    lat: 33.6531,
    lng: 73.1714,
  },
  {
    keywords: ['top city', 'top city-1', 'ٹاپ سٹی'],
    searchHint: 'Top City-1 Islamabad',
    label: 'Top City-1, Islamabad',
    lat: 33.5776,
    lng: 72.8851,
  },
  {
    keywords: ['g-15', 'g15', 'جی 15'],
    searchHint: 'G-15 Islamabad',
    label: 'Sector G-15, Islamabad',
    lat: 33.6311,
    lng: 72.9277,
  },
  {
    keywords: ['gulberg lahore', 'gulberg iii', 'gulberg 3', 'gulberg ii', 'gulberg 2', 'گلبرگ لاہور'],
    searchHint: 'Gulberg III Main Boulevard Lahore',
    label: 'Gulberg III Main Boulevard, Lahore',
    lat: 31.5102,
    lng: 74.3441,
  },
  {
    keywords: ['johar town', 'جوہر ٹاؤن'],
    searchHint: 'Johar Town Lahore',
    label: 'Johar Town, Lahore',
    lat: 31.4697,
    lng: 74.2728,
  },
  {
    keywords: ['model town lahore', 'ماڈل ٹاؤن لاہور'],
    searchHint: 'Model Town Lahore',
    label: 'Model Town, Lahore',
    lat: 31.4805,
    lng: 74.3239,
  },
  {
    keywords: ['liberty market', 'liberty lahore', 'لبرٹی مارکیٹ'],
    searchHint: 'Liberty Market Gulberg Lahore',
    label: 'Liberty Market, Gulberg III, Lahore',
    lat: 31.5117,
    lng: 74.3416,
  },
  {
    keywords: ['clifton', 'کلفٹن'],
    searchHint: 'Clifton Block 5 Karachi',
    label: 'Clifton Block 5, Karachi',
    lat: 24.8138,
    lng: 67.0299,
  },
  {
    keywords: ['gulshan-e-iqbal', 'gulshan e iqbal', 'gulshan karachi', 'گلشن اقبال'],
    searchHint: 'Gulshan-e-Iqbal Karachi',
    label: 'Gulshan-e-Iqbal, Karachi',
    lat: 24.918,
    lng: 67.0971,
  },
  {
    keywords: ['shahrah-e-faisal', 'شاہراہ فیصل'],
    searchHint: 'Shahrah-e-Faisal Karachi',
    label: 'Shahrah-e-Faisal, Karachi',
    lat: 24.8668,
    lng: 67.0725,
  },
];

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isValidFiniteCoord(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) > 0.001 &&
    Math.abs(lng) > 0.001 &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isGpsPickupAlias(query?: string | null): boolean {
  const lower = String(query || '').trim().toLowerCase();
  if (!lower) return true;
  const exactMatches = new Set([
    'current_location',
    'current location',
    'my location',
    'my current location',
    'here',
    'current',
    'gps',
    'live gps',
    'yahan',
    'yahan se',
    'meri location',
    'maujooda location',
    'موجودہ جگہ',
    'موجودہ لوکیشن',
    'میری لوکیشن',
    'یہاں سے',
    'یہاں',
    'ابھی والی جگہ',
  ]);
  if (exactMatches.has(lower)) return true;
  return (
    lower.includes('current_location') ||
    lower.includes('current location') ||
    lower.includes('my location') ||
    lower.includes('موجودہ لوکیشن') ||
    lower.includes('میری لوکیشن') ||
    lower.includes('موجودہ جگہ') ||
    lower.includes('یہاں سے')
  );
}

function getApiBaseUrl(): string {
  return (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || '';
}

export async function getCurrentGpsPosition(
  cachedGps?: { lat: number; lng: number } | null
): Promise<{ lat: number; lng: number } | null> {
  if (cachedGps && isValidFiniteCoord(cachedGps.lat, cachedGps.lng)) {
    return { lat: cachedGps.lat, lng: cachedGps.lng };
  }
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }
  return await new Promise<{ lat: number; lng: number } | null>((resolve) => {
    let settled = false;
    const finish = (val: { lat: number; lng: number } | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 3200);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer);
        if (isValidFiniteCoord(pos.coords.latitude, pos.coords.longitude)) {
          finish({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        } else {
          finish(null);
        }
      },
      () => {
        window.clearTimeout(timer);
        finish(null);
      },
      { enableHighAccuracy: false, timeout: 3000, maximumAge: 120000 }
    );
  });
}

export async function reverseGeocodeCoordinates(lat: number, lng: number): Promise<string> {
  if (!isValidFiniteCoord(lat, lng)) return 'Current GPS Location';
  try {
    const baseUrl = getApiBaseUrl();
    const res = await fetch(`${baseUrl}/api/map/reverse?lat=${lat}&lng=${lng}`, {
      signal: AbortSignal.timeout(3200),
    });
    if (res.ok) {
      const json = (await res.json()) as { label?: string };
      const label = String(json?.label || '').trim();
      const isRawCoords = /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(label);
      if (label && !isRawCoords) {
        return label;
      }
    }
  } catch {
    // Fallback below
  }

  let closest: { label: string; dist: number } | null = null;
  for (const lm of KNOWN_PK_LANDMARKS) {
    const d = haversineDistanceKm(lat, lng, lm.lat, lm.lng);
    if (d <= 2.5 && (!closest || d < closest.dist)) {
      closest = { label: `Near ${lm.label}`, dist: d };
    }
  }
  if (closest) return closest.label;
  return `GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
}

export function extractFrequentDailyRoutes(bookings: Booking[]): FrequentRouteSummary[] {
  const map = new Map<string, FrequentRouteSummary>();
  for (const b of bookings || []) {
    if (!b?.pickup_address || !b?.dropoff_address) continue;
    const pLat = Number(b.pickup_lat);
    const pLng = Number(b.pickup_lng);
    const dLat = Number(b.dropoff_lat);
    const dLng = Number(b.dropoff_lng);
    if (!Number.isFinite(pLat) || !Number.isFinite(pLng) || !Number.isFinite(dLat) || !Number.isFinite(dLng)) {
      continue;
    }
    const key = `${b.pickup_address.toLowerCase().slice(0, 32)}->${b.dropoff_address.toLowerCase().slice(0, 32)}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        pickupAddress: b.pickup_address,
        pickupLat: pLat,
        pickupLng: pLng,
        dropoffAddress: b.dropoff_address,
        dropoffLat: dLat,
        dropoffLng: dLng,
        count: 1,
        lastServiceType: (b.service_type as ServiceType) || 'pick_and_drop',
        lastBookingMode: b.booking_mode === 'go_now' ? 'go_now' : 'schedule',
        lastVehicleCategoryId: b.vehicle_category_id || 'fleet-economy',
        lastFarePkr: Number(b.agreed_fare_pkr || b.proposed_fare_pkr || 400),
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
}

export async function resolvePakistanPlaceQuery(
  query: string,
  fallbackGps?: { lat: number; lng: number } | null
): Promise<MapPoint | null> {
  const q = String(query || '').trim();
  if (!q) return null;
  const lower = q.toLowerCase();

  if (isGpsPickupAlias(q)) {
    const gps = await getCurrentGpsPosition(fallbackGps);
    if (gps) {
      const label = await reverseGeocodeCoordinates(gps.lat, gps.lng);
      return {
        label,
        lat: gps.lat,
        lng: gps.lng,
      };
    }
    return null;
  }

  const coordMatch = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (isValidFiniteCoord(lat, lng)) {
      const label = await reverseGeocodeCoordinates(lat, lng);
      return { label, lat, lng };
    }
  }

  const isInsidePakistan = (lat: number, lng: number) =>
    isValidFiniteCoord(lat, lng) && lat >= 23.5 && lat <= 37.3 && lng >= 60.8 && lng <= 77.6;

  // Detect explicit city mention so Islamabad/Rawalpindi queries NEVER jump to Karachi/Lahore
  const mentionedCities: string[] = [];
  if (/rawalpindi|pindi|راولپنڈی|پنڈی/i.test(lower)) mentionedCities.push('rawalpindi', 'islamabad');
  if (/islamabad|isb|اسلام آباد/i.test(lower)) mentionedCities.push('islamabad', 'rawalpindi');
  if (/lahore|lhr|لاہور/i.test(lower)) mentionedCities.push('lahore');
  if (/karachi|khi|کراچی/i.test(lower)) mentionedCities.push('karachi');
  if (/peshawar|پشاور/i.test(lower)) mentionedCities.push('peshawar');
  if (/multan|ملتان/i.test(lower)) mentionedCities.push('multan');
  if (/faisalabad|فیصل آباد/i.test(lower)) mentionedCities.push('faisalabad');

  // Check well-known Pakistan landmarks/sectors using longest-keyword-first matching + city consistency
  let landmarkMatch: (typeof KNOWN_PK_LANDMARKS)[number] | undefined;
  let bestKwLen = 0;
  for (const lm of KNOWN_PK_LANDMARKS) {
    if (mentionedCities.length > 0) {
      const lmLabelLower = `${lm.label} ${lm.searchHint}`.toLowerCase();
      if (!mentionedCities.some((c) => lmLabelLower.includes(c))) {
        continue;
      }
    }
    for (const kw of lm.keywords) {
      const kwLower = kw.toLowerCase();
      if (lower.includes(kwLower) && kwLower.length > bestKwLen) {
        bestKwLen = kwLower.length;
        landmarkMatch = lm;
      }
    }
  }

  // If the query is very close to a known landmark or contains Urdu script, use searchHint for Nominatim or return exact landmark
  const searchQuery = landmarkMatch ? landmarkMatch.searchHint : `${q}${mentionedCities.length === 0 ? ', Pakistan' : ''}`;

  try {
    const baseUrl = getApiBaseUrl();
    const biasParams =
      fallbackGps && isInsidePakistan(fallbackGps.lat, fallbackGps.lng)
        ? `&lat=${fallbackGps.lat}&lng=${fallbackGps.lng}`
        : '&lat=33.6844&lng=73.0479';
    const res = await fetch(
      `${baseUrl}/api/map/search?q=${encodeURIComponent(searchQuery)}${biasParams}`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (res.ok) {
      const json = (await res.json()) as { results?: Array<{ label: string; lat: number; lng: number }> };
      const rawResults = Array.isArray(json?.results) ? json.results : [];
      const results = rawResults.filter((r) => isInsidePakistan(r.lat, r.lng));
      if (results.length > 0) {
        let candidates = results;
        if (mentionedCities.length > 0) {
          const cityFiltered = results.filter((r) =>
            mentionedCities.some((c) => String(r.label || '').toLowerCase().includes(c))
          );
          if (cityFiltered.length > 0) candidates = cityFiltered;
        }
        let best = candidates[0];
        if (fallbackGps && isInsidePakistan(fallbackGps.lat, fallbackGps.lng) && candidates.length > 1) {
          const sorted = [...candidates].sort(
            (a, b) =>
              haversineDistanceKm(fallbackGps.lat, fallbackGps.lng, a.lat, a.lng) -
              haversineDistanceKm(fallbackGps.lat, fallbackGps.lng, b.lat, b.lng)
          );
          if (haversineDistanceKm(fallbackGps.lat, fallbackGps.lng, sorted[0].lat, sorted[0].lng) < 80) {
            best = sorted[0];
          }
        }
        if (best && isInsidePakistan(best.lat, best.lng)) {
          return {
            label: landmarkMatch ? landmarkMatch.label : String(best.label).split(',').slice(0, 4).join(',').trim(),
            lat: best.lat,
            lng: best.lng,
          };
        }
      }
    }
  } catch {
    // Fallback to dictionary below
  }

  if (landmarkMatch) {
    return { label: landmarkMatch.label, lat: landmarkMatch.lat, lng: landmarkMatch.lng };
  }

  return null;
}

export async function resolvePickupPoint(
  pickupQuery: string | undefined,
  cachedGps?: { lat: number; lng: number } | null,
  onGpsResolved?: (pt: { lat: number; lng: number }) => void
): Promise<MapPoint | null> {
  const raw = String(pickupQuery || '').trim();
  if (isGpsPickupAlias(raw)) {
    const gps = await getCurrentGpsPosition(cachedGps);
    if (!gps) return null;
    onGpsResolved?.(gps);
    const label = await reverseGeocodeCoordinates(gps.lat, gps.lng);
    return { label, lat: gps.lat, lng: gps.lng };
  }
  return await resolvePakistanPlaceQuery(raw, cachedGps);
}

export async function fetchRoadRoute(pickup: MapPoint, dropoff: MapPoint): Promise<RouteResult> {
  const straight = haversineDistanceKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
  const fallbackDist = Math.max(1.2, Math.round(straight * 1.25 * 10) / 10);
  const fallbackRoute: RouteResult = {
    distanceKm: fallbackDist,
    durationMin: Math.max(4, Math.round(fallbackDist * 1.9)),
    coordinates: [
      [pickup.lat, pickup.lng],
      [dropoff.lat, dropoff.lng],
    ],
  };

  try {
    const baseUrl = getApiBaseUrl();
    const res = await fetch(
      `${baseUrl}/api/map/route?fromLat=${pickup.lat}&fromLng=${pickup.lng}&toLat=${dropoff.lat}&toLng=${dropoff.lng}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (res.ok) {
      const data = (await res.json()) as RouteResult;
      if (data?.distanceKm && Array.isArray(data?.coordinates) && data.coordinates.length >= 2) {
        return data;
      }
    }
  } catch {
    // Use fallback Haversine estimate when backend route proxy is offline
  }

  return fallbackRoute;
}

export function matchFleetCategory(
  fleet: FleetCategory[],
  preference?: string
): FleetCategory | null {
  if (!Array.isArray(fleet) || fleet.length === 0) return null;
  const pref = String(preference || 'economy').toLowerCase().trim();
  const findBy = (terms: string[]) =>
    fleet.find((f) => {
      const s = `${f.id} ${f.slug} ${f.name}`.toLowerCase();
      return terms.some((t) => s.includes(t));
    });

  if (pref.includes('bike') || pref.includes('moto') || pref.includes('موٹر') || pref.includes('بائیک')) {
    return findBy(['bike']) || fleet[0];
  }
  if (pref.includes('rickshaw') || pref.includes('auto') || pref.includes('رکشہ')) {
    return findBy(['rickshaw', 'auto']) || fleet[0];
  }
  if (pref.includes('suv') || pref.includes('fortuner') || pref.includes('prado') || pref.includes('4x4')) {
    return findBy(['suv', '4x4']) || fleet[0];
  }
  if (pref.includes('sedan') || pref.includes('corolla') || pref.includes('civic') || pref.includes('سیڈان')) {
    return findBy(['sedan']) || fleet[0];
  }
  if (pref.includes('comfort') || pref.includes('کمفرٹ')) {
    return findBy(['comfort']) || fleet[0];
  }
  if (pref.includes('van') || pref.includes('hiace') || pref.includes('وین') || pref.includes('ہائی ایس')) {
    return findBy(['van-7', 'van-12', 'van-15', 'van']) || fleet[0];
  }
  if (pref.includes('coaster') || pref.includes('bus') || pref.includes('کوسٹر')) {
    return findBy(['coaster']) || fleet[0];
  }
  return findBy(['economy']) || fleet[0];
}

export function computeVoiceEstimate(params: {
  pickup: MapPoint;
  dropoff: MapPoint;
  distanceKmOverride?: number;
  durationMinOverride?: number;
  fleet: FleetCategory | null;
  bookingMode: 'go_now' | 'schedule';
  serviceType: ServiceType;
  seatsRequested: number;
  returnJourney: boolean;
  packageDays: number;
  config?: PublicConfig | null;
}): { distanceKm: number; durationMin: number; farePkr: number; ratePerKmPkr: number } {
  const straight = haversineDistanceKm(
    params.pickup.lat,
    params.pickup.lng,
    params.dropoff.lat,
    params.dropoff.lng
  );
  const distanceKm =
    typeof params.distanceKmOverride === 'number' && params.distanceKmOverride > 0
      ? Math.max(1, Math.round(params.distanceKmOverride * 10) / 10)
      : Math.max(1.5, Math.round(straight * 1.28 * 10) / 10);
  const durationMin =
    typeof params.durationMinOverride === 'number' && params.durationMinOverride > 0
      ? Math.max(3, Math.round(params.durationMinOverride))
      : Math.max(5, Math.round(distanceKm * 2.1));
  const slug = String(params.fleet?.slug || 'economy').toLowerCase();

  if (params.bookingMode === 'go_now') {
    let rate = 55;
    if (slug.includes('bike')) rate = 25;
    else if (slug.includes('rickshaw')) rate = 30;
    else if (slug.includes('economy')) rate = 55;
    else if (slug === 'comfort') rate = 65;
    else if (slug.includes('comfort-plus')) rate = 80;
    else if (slug.includes('sedan')) rate = 100;
    else if (slug.includes('suv')) rate = 120;
    else if (slug.includes('van-7')) rate = 180;
    else if (slug.includes('coaster')) rate = 250;
    const farePkr = Math.max(150, Math.round(distanceKm * rate));
    return { distanceKm, durationMin, farePkr, ratePerKmPkr: rate };
  }

  let rate = 25;
  if (slug.includes('economy')) {
    rate = params.serviceType === 'pick_and_drop' ? 25 : params.serviceType === 'ride_sharing' ? 20 : 18;
  } else if (slug.includes('comfort-plus')) {
    rate = params.serviceType === 'pick_and_drop' ? 40 : params.serviceType === 'ride_sharing' ? 24 : 21;
  } else if (slug === 'comfort') {
    rate = params.serviceType === 'pick_and_drop' ? 30 : params.serviceType === 'ride_sharing' ? 22 : 19;
  } else if (slug.includes('sedan')) {
    rate = params.serviceType === 'pick_and_drop' ? 60 : params.serviceType === 'ride_sharing' ? 25 : 22;
  } else if (slug.includes('suv')) {
    rate = params.serviceType === 'pick_and_drop' ? 70 : params.serviceType === 'ride_sharing' ? 28 : 24;
  } else if (slug.includes('van-7')) {
    rate = params.serviceType === 'pick_and_drop' ? 22.5 : params.serviceType === 'ride_sharing' ? 19 : 17;
  } else if (slug.includes('coaster')) {
    rate = params.serviceType === 'pick_and_drop' ? 17.25 : params.serviceType === 'ride_sharing' ? 15 : 13.5;
  } else if (slug.includes('bike')) rate = 12;
  else if (slug.includes('rickshaw')) rate = 16;

  const dailyTrips = params.returnJourney ? 2 : 1;
  const totalKm = distanceKm * dailyTrips * params.packageDays;
  const seatPricing = computeSeatFareMultiplier(params.seatsRequested);
  const farePkr = Math.max(500, Math.round(totalKm * rate * seatPricing.multiplier));
  return { distanceKm, durationMin, farePkr, ratePerKmPkr: rate };
}
