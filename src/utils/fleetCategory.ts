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

export function enforceVehicleTierConstraints(
  categoryId?: string | null,
  vehicleLabel?: string | null
): CanonicalFleetCategoryId | '' {
  const rawText = `${String(categoryId || '')} ${String(vehicleLabel || '')}`.toLowerCase();

  // Bikes & Rickshaws must NEVER be switched to Car tiers
  if (/\b(cd\s*70|cd70|cg\s*125|cg125|pridor|ybr|gs\s*150|cb\s*150|motorcycle|motor\s*bike|bike|scooter)\b|موٹر\s*سائیکل|بائیک/.test(rawText)) {
    return 'fleet-bike';
  }
  if (/\b(rickshaw|chingchi|qingqi|auto\s*rickshaw|tuk[\s-]*tuk|three[\s-]*wheel)\b|رکشہ/.test(rawText)) {
    return 'fleet-rickshaw';
  }

  // Strictly Economy (<1000cc Pakistan hatchbacks)
  if (/mehran|مہران|alto|آلٹو|mira|wagon\s*r|wagonr|cuore|santro|khyber|dayz|move|n[\s-]*one/.test(rawText)) {
    return 'fleet-economy';
  }

  // Suzuki Cultus older than 2015 automatically maps to Economy
  if (/cultus|کلٹس/.test(rawText)) {
    const yrMatch = rawText.match(/\b(19\d{2}|20[0-3]\d)\b/);
    if (yrMatch && Number(yrMatch[1]) < 2015) {
      return 'fleet-economy';
    }
    return 'fleet-comfort';
  }

  // Explicit engine CC lock when CC is present in text label
  const ccMatch = rawText.match(/\b(\d{3,4})\s*cc\b/);
  if (ccMatch) {
    const cc = Number(ccMatch[1]);
    if (cc > 1800) return 'fleet-premium';
    if (cc > 1300) return 'fleet-comfort-plus';
    if (cc > 1000) return 'fleet-comfort';
    if (cc >= 500) return 'fleet-economy';
  }

  const base = matchFleetText(String(categoryId || '')) || matchFleetText(String(vehicleLabel || ''));
  return base;
}

/**
 * Normalizes any category ID/slug or vehicle label into one of the canonical fleet IDs.
 */
export function normalizeFleetCategoryId(
  categoryId?: string | null,
  vehicleLabel?: string | null
): CanonicalFleetCategoryId | '' {
  return enforceVehicleTierConstraints(categoryId, vehicleLabel);
}

/**
 * Strict 1-to-1 category equality across all fleet categories.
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
 */
export function isMonthlyPickAndDropRide(
  bookingMode?: string | null,
  serviceType?: string | null
): boolean {
  const mode = String(bookingMode || '').trim().toLowerCase();
  const service = String(serviceType || '').trim().toLowerCase();
  return mode === 'schedule' && service === 'pick_and_drop';
}

/**
 * Large multi-seat group vehicles (7-Seater Van, 12-Seater HiAce, 15-Seater Van, 28-Seater Coaster)
 * are strictly eligible for Pick & Drop (never Ride Sharing or Fuel Sharing).
 */
export function isPickAndDropOnlyLargeVehicle(
  categoryId?: string | null,
  vehicleLabel?: string | null
): boolean {
  const canonical = normalizeFleetCategoryId(categoryId, vehicleLabel);
  return (
    canonical === 'fleet-van-7' ||
    canonical === 'fleet-van-12' ||
    canonical === 'fleet-van-15' ||
    canonical === 'fleet-coaster'
  );
}

export interface RideEligibilityParams {
  bookingMode?: string | null;
  serviceType?: string | null;
  rideCategoryId?: string | null;
  rideCategoryName?: string | null;
  partnerCategoryId?: string | null;
  partnerVehicleName?: string | null;
  allowUncategorizedForOpenPickAndDrop?: boolean;
  partnerAcceptLowerCategories?: boolean;
}

const TIER_RANKS: Record<CanonicalFleetCategoryId, number> = {
  'fleet-economy': 1,
  'fleet-bike': 1,
  'fleet-rickshaw': 1,
  'fleet-comfort': 2,
  'fleet-comfort-plus': 3,
  'fleet-sedan': 4,
  'fleet-suv': 5,
  'fleet-premium': 6,
  'fleet-luxury': 7,
  'fleet-van-7': 3,
  'fleet-van-12': 4,
  'fleet-van-15': 4,
  'fleet-coaster': 5,
};

type VehicleKind = 'bike' | 'rickshaw' | 'van' | 'car';

function getVehicleKind(cat: CanonicalFleetCategoryId | ''): VehicleKind {
  if (cat === 'fleet-bike') return 'bike';
  if (cat === 'fleet-rickshaw') return 'rickshaw';
  if (cat === 'fleet-van-7' || cat === 'fleet-van-12' || cat === 'fleet-van-15' || cat === 'fleet-coaster') {
    return 'van';
  }
  return 'car';
}

/**
 * Unified partner dispatch & visibility rule with Lower Category / Free Picker mode support.
 */
export function isRideEligibleForPartner(params: RideEligibilityParams): boolean {
  const partnerCat = normalizeFleetCategoryId(params.partnerCategoryId, params.partnerVehicleName);
  const rideCat = normalizeFleetCategoryId(params.rideCategoryId, params.rideCategoryName);

  if (isMonthlyPickAndDropRide(params.bookingMode, params.serviceType)) {
    if (partnerCat === 'fleet-bike' || partnerCat === 'fleet-rickshaw') {
      return false;
    }
    if (!partnerCat) {
      return Boolean(params.allowUncategorizedForOpenPickAndDrop);
    }
    return true;
  }

  if (!rideCat) {
    return true;
  }

  if (!partnerCat) {
    return Boolean(params.allowUncategorizedForOpenPickAndDrop);
  }

  if (isSameFleetCategory(params.partnerCategoryId, params.partnerVehicleName, params.rideCategoryId, params.rideCategoryName)) {
    return true;
  }

  const pKind = getVehicleKind(partnerCat);
  const rKind = getVehicleKind(rideCat);
  if (pKind !== rKind) {
    return false;
  }

  if (params.partnerAcceptLowerCategories !== false) {
    const pRank = TIER_RANKS[partnerCat] || 1;
    const rRank = TIER_RANKS[rideCat] || 1;
    if (pRank >= rRank) {
      return true;
    }
  }

  return false;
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

export function resolveInstantVehicleCommissionPct(
  vehicle?: { id?: string; commission_pct?: number; commission_enabled?: number } | null,
  config?: {
    instantCommissionEnabled?: boolean;
    instantCommissionPct?: number;
    useGlobalInstantCommission?: boolean;
    uiControls?: {
      instantCommissionEnabled?: boolean;
      instantCommissionPct?: number;
      instantCommissionFleetMap?: Record<string, number>;
    };
  } | null
): number {
  const ui = config?.uiControls;
  const masterEnabled =
    typeof ui?.instantCommissionEnabled === 'boolean'
      ? ui.instantCommissionEnabled
      : Boolean(config?.instantCommissionEnabled);
  if (!masterEnabled) return 0;

  const globalPct = Math.max(
    0,
    Math.min(50, Number(ui?.instantCommissionPct ?? config?.instantCommissionPct ?? 0) || 0)
  );
  if (config?.useGlobalInstantCommission) {
    return globalPct;
  }

  const fleetMap = ui?.instantCommissionFleetMap;
  if (vehicle?.id && fleetMap && Object.prototype.hasOwnProperty.call(fleetMap, vehicle.id)) {
    const mapped = Number(fleetMap[vehicle.id]);
    return Number.isFinite(mapped) && mapped > 0 ? Math.min(50, mapped) : 0;
  }

  if (vehicle?.commission_enabled !== undefined && Number(vehicle.commission_enabled) !== 1) {
    return 0;
  }
  const pct = Number(vehicle?.commission_pct ?? 0);
  return Number.isFinite(pct) && pct > 0 ? Math.min(50, pct) : globalPct;
}

