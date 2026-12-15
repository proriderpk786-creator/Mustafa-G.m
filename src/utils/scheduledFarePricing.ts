import type { ServiceType } from '../types';
import { computeSeatFareMultiplier, type SeatPricingBreakdown } from './fleetCategory';

export interface ScheduledPricingVehicle {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  per_km_min_pkr?: number | null;
  per_km_max_pkr?: number | null;
}

export const PICK_AND_DROP_MIN_MONTHLY_FARE_PKR = 15000;
export const SHARED_SCHEDULE_MIN_MONTHLY_FARE_PKR = 500;

function resolveSlugKey(vehicle?: ScheduledPricingVehicle | null): string {
  const slug = String(vehicle?.slug || '').toLowerCase().trim();
  if (slug) return slug;
  const id = String(vehicle?.id || '').toLowerCase().trim();
  if (id) return id;
  return String(vehicle?.name || '').toLowerCase().trim();
}

export function getMonthlyScheduleRatePerKm(
  vehicle: ScheduledPricingVehicle | null | undefined,
  serviceType: ServiceType,
  isDriverRouteSeat = false
): number {
  const slug = resolveSlugKey(vehicle);
  const minR = Number(vehicle?.per_km_min_pkr || 0);
  const maxR = Number(vehicle?.per_km_max_pkr || minR || 35);
  let ratePerKm = (minR + maxR) / 2 || 25;

  if (isDriverRouteSeat) {
    if (slug.includes('economy') || slug.includes('mini')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
    } else if (slug.includes('comfort-plus') || slug.includes('comfort plus')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 27 : serviceType === 'ride_sharing' ? 22 : 19;
    } else if (slug === 'comfort' || slug.includes('comfort')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 26 : serviceType === 'ride_sharing' ? 21 : 18.5;
    } else if (slug.includes('sedan')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 28 : serviceType === 'ride_sharing' ? 22 : 19;
    } else if (slug.includes('suv')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 24 : 20;
    } else if (slug.includes('premium')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 34 : serviceType === 'ride_sharing' ? 27 : 23;
    } else if (slug.includes('luxury')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 38 : serviceType === 'ride_sharing' ? 30 : 25;
    } else if (slug.includes('van-7') || slug.includes('7-seater')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 22.5 : serviceType === 'ride_sharing' ? 19 : 17;
    } else if (slug.includes('van-12') || slug.includes('12-seater') || slug.includes('hiace')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 21.25 : serviceType === 'ride_sharing' ? 18 : 16;
    } else if (slug.includes('van-15') || slug.includes('15-seater')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 20.5 : serviceType === 'ride_sharing' ? 17.5 : 15.5;
    } else if (slug.includes('coaster')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 17.25 : serviceType === 'ride_sharing' ? 15 : 13.5;
    } else if (slug.includes('bike') || slug.includes('motor')) {
      ratePerKm = 12;
    } else if (slug.includes('rickshaw')) {
      ratePerKm = 16;
    }
    return ratePerKm;
  }

  if (slug.includes('economy') || slug.includes('mini')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
  } else if (slug.includes('comfort-plus') || slug.includes('comfort plus')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 40 : serviceType === 'ride_sharing' ? 24 : 21;
  } else if (slug === 'comfort' || slug.includes('comfort')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 22 : 19;
  } else if (slug.includes('sedan')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 60 : serviceType === 'ride_sharing' ? 25 : 22;
  } else if (slug.includes('suv')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 70 : serviceType === 'ride_sharing' ? 28 : 24;
  } else if (slug.includes('premium')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 75 : serviceType === 'ride_sharing' ? 32 : 28;
  } else if (slug.includes('luxury')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 100 : serviceType === 'ride_sharing' ? 38 : 32;
  } else if (slug.includes('van-7') || slug.includes('7-seater')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 22.5 : serviceType === 'ride_sharing' ? 19 : 17;
  } else if (slug.includes('van-12') || slug.includes('12-seater') || slug.includes('hiace')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 21.25 : serviceType === 'ride_sharing' ? 18 : 16;
  } else if (slug.includes('van-15') || slug.includes('15-seater')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 20.5 : serviceType === 'ride_sharing' ? 17.5 : 15.5;
  } else if (slug.includes('coaster')) {
    ratePerKm = serviceType === 'pick_and_drop' ? 17.25 : serviceType === 'ride_sharing' ? 15 : 13.5;
  } else if (slug.includes('bike') || slug.includes('motor')) {
    ratePerKm = 12;
  } else if (slug.includes('rickshaw')) {
    ratePerKm = 16;
  }

  return ratePerKm;
}

export function getMonthlyScheduleMinFloorPkr(
  serviceType: ServiceType,
  isDriverRouteSeat = false
): number {
  if (serviceType === 'pick_and_drop' && !isDriverRouteSeat) {
    return PICK_AND_DROP_MIN_MONTHLY_FARE_PKR;
  }
  return SHARED_SCHEDULE_MIN_MONTHLY_FARE_PKR;
}

export interface MonthlyScheduleFareResult {
  ratePerKm: number;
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
}): MonthlyScheduleFareResult {
  const isDriverRouteSeat = Boolean(params.isDriverRouteSeat);
  const dist = Math.max(0.5, Number(params.distanceKm) || 3.5);
  const dailyTrips = params.returnJourney ? 2 : 1;
  const days = Math.max(1, Math.round(Number(params.packageDays) || 22));
  const totalKm = Math.round(dist * dailyTrips * days * 10) / 10;
  const ratePerKm = getMonthlyScheduleRatePerKm(params.vehicle, params.serviceType, isDriverRouteSeat);
  const seatPricing = computeSeatFareMultiplier(params.seatsRequested);
  const minFloorPkr = getMonthlyScheduleMinFloorPkr(params.serviceType, isDriverRouteSeat);

  const rawSingleSeatTotal = Math.round(totalKm * ratePerKm);
  const rawSeatsTotal = Math.round(totalKm * ratePerKm * seatPricing.seats);
  const rawTotalPrice = Math.round(totalKm * ratePerKm * seatPricing.multiplier);
  const totalPrice = Math.max(minFloorPkr, rawTotalPrice);
  const singleSeatTotal = Math.max(minFloorPkr, rawSingleSeatTotal);

  return {
    ratePerKm,
    totalKm,
    rawSingleSeatTotal,
    singleSeatTotal,
    rawSeatsTotal,
    rawTotalPrice,
    totalPrice,
    discountSavings: Math.max(0, rawSeatsTotal - rawTotalPrice),
    minFloorPkr,
    minFloorApplied: params.serviceType === 'pick_and_drop' && !isDriverRouteSeat && rawTotalPrice < minFloorPkr,
    seatPricing,
  };
}

export function getMonthlyOfferMinFare(
  serviceType: ServiceType,
  referenceFare: number,
  isDriverRouteSeat = false,
  minOfferPct = 0.9
): number {
  const minFloor = getMonthlyScheduleMinFloorPkr(serviceType, isDriverRouteSeat);
  return Math.max(minFloor, Math.round(referenceFare * minOfferPct));
}
