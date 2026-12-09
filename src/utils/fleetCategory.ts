export const CANONICAL_FLEET_CATEGORY_IDS = [
  'fleet-economy',
  'fleet-comfort',
  'fleet-comfort-plus',
  'fleet-sedan',
  'fleet-suv',
  'fleet-premium',
  'fleet-luxury',
  'fleet-van-7',
  'fleet-van-12',
  'fleet-van-15',
  'fleet-coaster',
  'fleet-bike',
  'fleet-rickshaw',
] as const;

export type CanonicalFleetCategoryId = (typeof CANONICAL_FLEET_CATEGORY_IDS)[number];

const EXACT_ALIAS_MAP: Record<string, CanonicalFleetCategoryId> = {
  'fleet-economy': 'fleet-economy',
  economy: 'fleet-economy',
  'fleet-comfort': 'fleet-comfort',
  comfort: 'fleet-comfort',
  'fleet-comfort-plus': 'fleet-comfort-plus',
  'comfort-plus': 'fleet-comfort-plus',
  comfort_plus: 'fleet-comfort-plus',
  comfortplus: 'fleet-comfort-plus',
  'fleet-sedan': 'fleet-sedan',
  sedan: 'fleet-sedan',
  'fleet-suv': 'fleet-suv',
  suv: 'fleet-suv',
  'fleet-premium': 'fleet-premium',
  premium: 'fleet-premium',
  'fleet-luxury': 'fleet-luxury',
  luxury: 'fleet-luxury',
  'fleet-van-7': 'fleet-van-7',
  'van-7': 'fleet-van-7',
  van_7: 'fleet-van-7',
  van7: 'fleet-van-7',
  'fleet-van-12': 'fleet-van-12',
  'van-12': 'fleet-van-12',
  van_12: 'fleet-van-12',
  van12: 'fleet-van-12',
  hiace: 'fleet-van-12',
  'fleet-van-15': 'fleet-van-15',
  'van-15': 'fleet-van-15',
  van_15: 'fleet-van-15',
  van15: 'fleet-van-15',
  'fleet-coaster': 'fleet-coaster',
  coaster: 'fleet-coaster',
  'fleet-bike': 'fleet-bike',
  bike: 'fleet-bike',
  moto: 'fleet-bike',
  motorcycle: 'fleet-bike',
  'fleet-rickshaw': 'fleet-rickshaw',
  rickshaw: 'fleet-rickshaw',
};

function matchFleetText(raw: string): CanonicalFleetCategoryId | '' {
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  if (EXACT_ALIAS_MAP[s]) return EXACT_ALIAS_MAP[s];

  // Specific multi-word / higher-specificity checks FIRST
  if (/comfort[\s_-]*plus|کمفرٹ\s*پلس/.test(s)) return 'fleet-comfort-plus';
  if (/15[\s_-]*seater|van[\s_-]*15|grand\s*cabin/.test(s)) return 'fleet-van-15';
  if (/12[\s_-]*seater|van[\s_-]*12|hiace/.test(s)) return 'fleet-van-12';
  if (/7[\s_-]*seater|van[\s_-]*7|\bapv\b|\bevery\b/.test(s)) return 'fleet-van-7';
  if (/coaster|28[\s_-]*seater|کوسٹر/.test(s)) return 'fleet-coaster';
  if (/rickshaw|chingchi|auto[\s_-]*rickshaw|3-wheel|رکشہ/.test(s)) return 'fleet-rickshaw';
  if (/\bbike\b|motorcycle|\bmoto\b|2-wheel|honda\s*70|cd\s*70|cg\s*125|ybr|موٹر\s*سائیکل/.test(s)) {
    return 'fleet-bike';
  }
  if (/luxury|لگژری/.test(s)) return 'fleet-luxury';
  if (/premium|پریمیم/.test(s)) return 'fleet-premium';
  if (/\bsuv\b|ایس\s*یو\s*وی|sportage|tucson|fortuner|br-v/.test(s)) return 'fleet-suv';
  if (/comfort|کمفرٹ/.test(s)) return 'fleet-comfort';
  if (/sedan|سیڈان/.test(s)) return 'fleet-sedan';
  if (/economy|اکانومی/.test(s)) return 'fleet-economy';

  return '';
}

/**
 * Normalizes any category ID/slug or vehicle label into one of the 13 canonical fleet IDs.
 * Always resolves `categoryId` first so an explicit selection never gets overridden by model text.
 */
export function normalizeFleetCategoryId(
  categoryId?: string | null,
  vehicleLabel?: string | null
): CanonicalFleetCategoryId | '' {
  const fromId = categoryId ? matchFleetText(String(categoryId)) : '';
  if (fromId) return fromId;
  const fromLabel = vehicleLabel ? matchFleetText(String(vehicleLabel)) : '';
  return fromLabel;
}

/**
 * Strict 1-to-1 category equality across all 13 fleet categories.
 * Returns false if either side has no resolvable category.
 */
export function isSameFleetCategory(
  catA?: string | null,
  labelA?: string | null,
  catB?: string | null,
  labelB?: string | null
): boolean {
  const a = normalizeFleetCategoryId(catA, labelA);
  const b = normalizeFleetCategoryId(catB, labelB);
  return Boolean(a && b && a === b);
}

/**
 * Returns true ONLY for Monthly Pick & Drop (booking_mode === 'schedule' && service_type === 'pick_and_drop').
 * Note: Instant Booking ('go_now') also stores service_type = 'pick_and_drop', so checking both fields is critical.
 */
export function isMonthlyPickAndDropRide(
  bookingMode?: string | null,
  serviceType?: string | null
): boolean {
  const mode = String(bookingMode || '').trim().toLowerCase();
  const service = String(serviceType || '').trim().toLowerCase();
  return mode === 'schedule' && service === 'pick_and_drop';
}

export interface RideEligibilityParams {
  bookingMode?: string | null;
  serviceType?: string | null;
  rideCategoryId?: string | null;
  rideCategoryName?: string | null;
  partnerCategoryId?: string | null;
  partnerVehicleName?: string | null;
  allowUncategorizedForOpenPickAndDrop?: boolean;
}

/**
 * Unified partner dispatch & visibility rule:
 * - Monthly Pick & Drop (schedule + pick_and_drop): ALL categories EXCEPT fleet-bike and fleet-rickshaw.
 * - Instant Booking (go_now) & Ride/Fuel Sharing: Strict 1-to-1 category match (e.g. Bike -> Bike only).
 */
export function isRideEligibleForPartner(params: RideEligibilityParams): boolean {
  const partnerCat = normalizeFleetCategoryId(params.partnerCategoryId, params.partnerVehicleName);

  if (isMonthlyPickAndDropRide(params.bookingMode, params.serviceType)) {
    if (partnerCat === 'fleet-bike' || partnerCat === 'fleet-rickshaw') {
      return false;
    }
    if (!partnerCat) {
      return Boolean(params.allowUncategorizedForOpenPickAndDrop);
    }
    return true;
  }

  return isSameFleetCategory(
    params.partnerCategoryId,
    params.partnerVehicleName,
    params.rideCategoryId,
    params.rideCategoryName
  );
}

export interface SeatPricingBreakdown {
  seats: number;
  multiplier: number;
  discountPct: number;
}

/**
 * Multi-seat pricing rule for scheduled rides:
 * - 1 seat: 1x single-seat fare
 * - 2 seats: 2x exact double fare
 * - 3+ seats: 5% multi-seat discount applied across all seats (seats * 0.95)
 */
export function computeSeatFareMultiplier(seatsRequested?: number | null): SeatPricingBreakdown {
  const seats = Math.max(1, Math.min(28, Math.round(Number(seatsRequested) || 1)));
  if (seats >= 3) {
    return {
      seats,
      multiplier: Number((seats * 0.95).toFixed(4)),
      discountPct: 5,
    };
  }
  return {
    seats,
    multiplier: seats,
    discountPct: 0,
  };
}

const SHORT_LABELS: Record<CanonicalFleetCategoryId, { en: string; ur: string }> = {
  'fleet-economy': { en: 'Economy', ur: 'اکانومی' },
  'fleet-comfort': { en: 'Comfort', ur: 'کمفرٹ' },
  'fleet-comfort-plus': { en: 'Comfort Plus', ur: 'کمفرٹ پلس' },
  'fleet-sedan': { en: 'Sedan', ur: 'سیڈان' },
  'fleet-suv': { en: 'SUV', ur: 'ایس یو وی' },
  'fleet-premium': { en: 'Premium', ur: 'پریمیم' },
  'fleet-luxury': { en: 'Luxury', ur: 'لگژری' },
  'fleet-van-7': { en: '7-Seater Van', ur: '7 سیٹر وین' },
  'fleet-van-12': { en: '12-Seater HiAce', ur: '12 سیٹر ہائی ایس' },
  'fleet-van-15': { en: '15-Seater Van', ur: '15 سیٹر وین' },
  'fleet-coaster': { en: 'Coaster', ur: 'کوسٹر' },
  'fleet-bike': { en: 'Bike', ur: 'بائیک' },
  'fleet-rickshaw': { en: 'Rickshaw', ur: 'رکشہ' },
};

export function getFleetCategoryShortLabel(
  categoryId?: string | null,
  vehicleLabel?: string | null,
  lang: 'en' | 'ur' = 'en'
): string {
  const canonical = normalizeFleetCategoryId(categoryId, vehicleLabel);
  if (canonical && SHORT_LABELS[canonical]) {
    return SHORT_LABELS[canonical][lang];
  }
  const cleanLabel = String(vehicleLabel || '').split('·')[0].trim();
  return cleanLabel || (lang === 'ur' ? 'فلیٹ' : 'Captain');
}
