import type { ServiceType } from '../types';
import { computeSeatFareMultiplier, type SeatPricingBreakdown } from './fleetCategory';

export interface ScheduledPricingVehicle {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  per_km_min_pkr?: number | null;
  per_km_max_pkr?: number | null;
}

export interface ScheduledRateRange {
  minPerKm: number;
  maxPerKm: number;
  midPerKm: number;
}

export const PICK_AND_DROP_MIN_MONTHLY_FARE_PKR = 15000;
export const SHARED_SCHEDULE_MIN_MONTHLY_FARE_PKR = 500;

/**
 * Per-seat monthly minimum fare floor for Pick & Drop:
 * - Cars stay on the proven affordable baseline (Economy 15k, Comfort 18k, Comfort Plus 21k, etc.)
 * - Large group vehicles (7/12/15-seater & 28-seater Coaster, Pick & Drop ONLY) sit BELOW Economy per seat
 *   because seats are shared across 7–28 passengers.
 */
export const DEFAULT_PICK_AND_DROP_MIN_LOCKS: Record<string, number> = {
  economy: 15000,
  comfort: 18000,
  'comfort-plus': 21000,
  sedan: 25000,
  suv: 30000,
  premium: 35000,
  luxury: 45000,
  'van-7': 9000,
  'van-12': 9000,
  'van-15': 7500,
  coaster: 5500,
};

/**
 * Legacy pre-fix van/coaster locks that previously inflated per-seat group fares above Economy.
 * If Firestore still holds these exact legacy numbers, fall back to the corrected per-seat defaults.
 */
const LEGACY_INFLATED_GROUP_LOCKS: Record<string, number> = {
  'van-7': 24000,
  'van-12': 30000,
  'van-15': 35000,
  coaster: 45000,
};

function resolveSlugKey(vehicle?: ScheduledPricingVehicle | null): string {
  const slug = String(vehicle?.slug || '').toLowerCase().trim();
  if (slug) return slug;
  const id = String(vehicle?.id || '').toLowerCase().trim();
  if (id) return id;
  return String(vehicle?.name || '').toLowerCase().trim();
}

export function resolveCategoryLockKey(vehicle?: ScheduledPricingVehicle | null): string {
  const slug = resolveSlugKey(vehicle);
  if (!slug) return 'economy';
  if (slug.includes('comfort-plus') || slug.includes('comfort plus')) return 'comfort-plus';
  if (slug === 'comfort' || slug.includes('comfort')) return 'comfort';
  if (slug.includes('sedan') || slug.includes('corolla') || slug.includes('civic') || slug.includes('city')) return 'sedan';
  if (slug.includes('suv') || slug.includes('sportage') || slug.includes('tucson') || slug.includes('br-v')) return 'suv';
  if (slug.includes('premium') || slug.includes('executive')) return 'premium';
  if (slug.includes('luxury')) return 'luxury';
  if (slug.includes('coaster') || slug.includes('28-seater') || slug.includes('28 seater')) return 'coaster';
  if (slug.includes('van-15') || slug.includes('15-seater') || slug.includes('15 seater') || slug.includes('grand cabin')) return 'van-15';
  if (slug.includes('van-12') || slug.includes('12-seater') || slug.includes('12 seater') || slug.includes('hiace')) return 'van-12';
  if (slug.includes('van-7') || slug.includes('7-seater') || slug.includes('7 seater') || slug.includes('apv') || slug.includes('bolan')) return 'van-7';
  if (slug.includes('economy') || slug.includes('mini')) return 'economy';
  return 'economy';
}

/**
 * Pick & Drop / Scheduled Commute Per-KM Rates:
 * - Cars restored to the original affordable PRO RIDER tariff:
 *   Economy:      Pick & Drop 25/km (range 25–35) | Ride Share 20/km | Fuel Share 18/km
 *   Comfort:      Pick & Drop 30/km (range 30–40) | Ride Share 22/km | Fuel Share 19/km
 *   Comfort Plus: Pick & Drop 40/km (range 40–50) | Ride Share 24/km | Fuel Share 21/km
 *   Sedan: 60 | SUV: 70 | Premium: 75 | Luxury: 100
 * - Large Group Vehicles (Pick & Drop ONLY, strictly cheaper per seat than Economy's 25/km):
 *   7-Seater Van:      20/km (range 20–30)
 *   12-Seater HiAce:   20/km (range 20–30)
 *   15-Seater Van:     15/km (range 15–25)
 *   28-Seater Coaster: 10/km (range 10–20)
 */
export function getMonthlyScheduleRateRange(
  vehicle: ScheduledPricingVehicle | null | undefined,
  serviceType: ServiceType,
  isDriverRouteSeat = false
): ScheduledRateRange {
  const slug = resolveSlugKey(vehicle);

  // Large group vehicles (Pick & Drop only, per-seat rate strictly below Economy's 25/km)
  if (slug.includes('coaster') || slug.includes('28-seater') || slug.includes('28 seater')) {
    return { minPerKm: 10, maxPerKm: 20, midPerKm: 10 };
  }
  if (slug.includes('van-15') || slug.includes('15-seater') || slug.includes('15 seater') || slug.includes('grand cabin')) {
    return { minPerKm: 15, maxPerKm: 25, midPerKm: 15 };
  }
  if (slug.includes('van-12') || slug.includes('12-seater') || slug.includes('12 seater') || slug.includes('hiace')) {
    return { minPerKm: 20, maxPerKm: 30, midPerKm: 20 };
  }
  if (slug.includes('van-7') || slug.includes('7-seater') || slug.includes('7 seater') || slug.includes('apv') || slug.includes('bolan')) {
    return { minPerKm: 20, maxPerKm: 30, midPerKm: 20 };
  }

  if (slug.includes('bike') || slug.includes('motor')) {
    return { minPerKm: 10, maxPerKm: 15, midPerKm: 12 };
  }
  if (slug.includes('rickshaw')) {
    return { minPerKm: 14, maxPerKm: 20, midPerKm: 16 };
  }

  // Driver Route seat reservations
  if (isDriverRouteSeat) {
    if (slug.includes('economy') || slug.includes('mini')) {
      const r = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug.includes('comfort-plus') || slug.includes('comfort plus')) {
      const r = serviceType === 'pick_and_drop' ? 27 : serviceType === 'ride_sharing' ? 22 : 19;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug === 'comfort' || slug.includes('comfort')) {
      const r = serviceType === 'pick_and_drop' ? 26 : serviceType === 'ride_sharing' ? 21 : 18.5;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug.includes('sedan')) {
      const r = serviceType === 'pick_and_drop' ? 28 : serviceType === 'ride_sharing' ? 22 : 19;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug.includes('suv')) {
      const r = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 24 : 20;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug.includes('premium')) {
      const r = serviceType === 'pick_and_drop' ? 34 : serviceType === 'ride_sharing' ? 27 : 23;
      return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
    }
    if (slug.includes('luxury')) {
      const r = serviceType === 'pick_and_drop' ? 38 : serviceType === 'ride_sharing' ? 30 : 25;
      return { minPerKm: r, maxPerKm: r + 12, midPerKm: r };
    }
  }

  // Standard monthly cars — original proven affordable PRO RIDER rates
  if (slug.includes('economy') || slug.includes('mini')) {
    const r = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
    return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
  }
  if (slug.includes('comfort-plus') || slug.includes('comfort plus')) {
    const r = serviceType === 'pick_and_drop' ? 40 : serviceType === 'ride_sharing' ? 24 : 21;
    return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
  }
  if (slug === 'comfort' || slug.includes('comfort')) {
    const r = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 22 : 19;
    return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
  }
  if (slug.includes('sedan')) {
    const r = serviceType === 'pick_and_drop' ? 60 : serviceType === 'ride_sharing' ? 25 : 22;
    return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
  }
  if (slug.includes('suv')) {
    const r = serviceType === 'pick_and_drop' ? 70 : serviceType === 'ride_sharing' ? 28 : 24;
    return { minPerKm: r, maxPerKm: r + 10, midPerKm: r };
  }
  if (slug.includes('premium') || slug.includes('executive')) {
    const r = serviceType === 'pick_and_drop' ? 75 : serviceType === 'ride_sharing' ? 32 : 28;
    return { minPerKm: r, maxPerKm: r + 15, midPerKm: r };
  }
  if (slug.includes('luxury')) {
    const r = serviceType === 'pick_and_drop' ? 100 : serviceType === 'ride_sharing' ? 38 : 32;
    return { minPerKm: r, maxPerKm: r + 20, midPerKm: r };
  }

  const minR = Number(vehicle?.per_km_min_pkr || 25);
  const maxR = Number(vehicle?.per_km_max_pkr || minR + 10);
  return { minPerKm: minR, maxPerKm: maxR, midPerKm: minR };
}

export function getMonthlyScheduleRatePerKm(
  vehicle: ScheduledPricingVehicle | null | undefined,
  serviceType: ServiceType,
  isDriverRouteSeat = false
): number {
  return getMonthlyScheduleRateRange(vehicle, serviceType, isDriverRouteSeat).midPerKm;
}

export function getMonthlyScheduleMinFloorPkr(
  serviceType: ServiceType,
  isDriverRouteSeat = false,
  vehicle?: ScheduledPricingVehicle | null,
  customLocks?: Record<string, number | string> | null
): number {
  if (serviceType === 'pick_and_drop' && !isDriverRouteSeat) {
    const lockKey = resolveCategoryLockKey(vehicle);
    const flatSettingKey = `min_lock_${lockKey.replace(/-/g, '_')}`;
    const customVal = Number(
      customLocks?.[lockKey] ?? customLocks?.[flatSettingKey] ?? 0
    );
    const legacyInflated = LEGACY_INFLATED_GROUP_LOCKS[lockKey];
    // Ignore stale legacy inflated van/coaster locks (>= 24k/30k/35k/45k) left over in Firestore
    if (
      Number.isFinite(customVal) &&
      customVal >= 1000 &&
      !(legacyInflated && customVal >= legacyInflated)
    ) {
      return Math.round(customVal);
    }
    return DEFAULT_PICK_AND_DROP_MIN_LOCKS[lockKey] ?? PICK_AND_DROP_MIN_MONTHLY_FARE_PKR;
  }
  return SHARED_SCHEDULE_MIN_MONTHLY_FARE_PKR;
}

export interface MonthlyScheduleFareResult {
  ratePerKm: number;
  rateMinPerKm: number;
  rateMaxPerKm: number;
  totalKm: number;
  rawSingleSeatTotal: number;
  singleSeatTotal: number;
  rawSeatsTotal: number;
  rawTotalPrice: number;
  totalPrice: number;
  discountSavings: number;
  minFloorPkr: number;
  minFloorApplied: boolean;
  seatPricing: SeatPricingBreakdown;
}

export function calculateMonthlyScheduleFare(params: {
  vehicle: ScheduledPricingVehicle | null | undefined;
  distanceKm: number;
  serviceType: ServiceType;
  returnJourney: boolean;
  packageDays: number;
  seatsRequested: number;
  isDriverRouteSeat?: boolean;
  customMinLocks?: Record<string, number | string> | null;
}): MonthlyScheduleFareResult {
  const isDriverRouteSeat = Boolean(params.isDriverRouteSeat);
  const dist = Math.max(0.5, Number(params.distanceKm) || 3.5);
  const dailyTrips = params.returnJourney ? 2 : 1;
  const days = Math.max(1, Math.round(Number(params.packageDays) || 22));
  const totalKm = Math.round(dist * dailyTrips * days * 10) / 10;
  const rateRange = getMonthlyScheduleRateRange(
    params.vehicle,
    params.serviceType,
    isDriverRouteSeat
  );
  const ratePerKm = rateRange.midPerKm;
  const seatPricing = computeSeatFareMultiplier(params.seatsRequested);
  const singleSeatMinFloorPkr = getMonthlyScheduleMinFloorPkr(
    params.serviceType,
    isDriverRouteSeat,
    params.vehicle,
    params.customMinLocks
  );

  // Per-seat calculation first (respecting category minimum floor per seat), then exact
  // multi-seat scaling: 1 seat = 1x, 2 seats = 2x, 3+ seats = 5% discount across all seats.
  const rawSingleSeatTotal = Math.round(totalKm * ratePerKm);
  const singleSeatTotal = Math.max(singleSeatMinFloorPkr, rawSingleSeatTotal);
  const rawSeatsTotal = Math.round(singleSeatTotal * seatPricing.seats);
  const rawTotalPrice = Math.round(rawSingleSeatTotal * seatPricing.multiplier);
  const minFloorPkr = Math.round(singleSeatMinFloorPkr * seatPricing.multiplier);
  const totalPrice = Math.max(minFloorPkr, Math.round(singleSeatTotal * seatPricing.multiplier));

  return {
    ratePerKm,
    rateMinPerKm: rateRange.minPerKm,
    rateMaxPerKm: rateRange.maxPerKm,
    totalKm,
    rawSingleSeatTotal,
    singleSeatTotal,
    rawSeatsTotal,
    rawTotalPrice,
    totalPrice,
    discountSavings: Math.max(0, rawSeatsTotal - totalPrice),
    minFloorPkr,
    minFloorApplied: params.serviceType === 'pick_and_drop' && !isDriverRouteSeat && rawSingleSeatTotal < singleSeatMinFloorPkr,
    seatPricing,
  };
}

export function getMonthlyOfferMinFare(
  serviceType: ServiceType,
  referenceFare: number,
  isDriverRouteSeat = false,
  minOfferPct = 0.9,
  vehicle?: ScheduledPricingVehicle | null,
  customMinLocks?: Record<string, number | string> | null,
  seatsRequested = 1
): number {
  const singleSeatFloor = getMonthlyScheduleMinFloorPkr(
    serviceType,
    isDriverRouteSeat,
    vehicle,
    customMinLocks
  );
  const seatPricing = computeSeatFareMultiplier(seatsRequested);
  const minFloor = Math.round(singleSeatFloor * seatPricing.multiplier);
  return Math.max(minFloor, Math.round(referenceFare * minOfferPct));
}
