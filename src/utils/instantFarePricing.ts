export interface InstantPricingVehicle {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  base_fare_pkr?: number | null;
  per_km_min_pkr?: number | null;
  per_km_max_pkr?: number | null;
}

export const ECONOMY_INSTANT_RATE_PER_KM = 55;
export const ECONOMY_INSTANT_MIN_FARE_PKR = 300;
export const BIKE_INSTANT_DEFAULT_BASE_PKR = 60;
export const RICKSHAW_INSTANT_DEFAULT_BASE_PKR = 120;

function resolveSlugKey(vehicle?: InstantPricingVehicle | null): string {
  const slug = String(vehicle?.slug || '').toLowerCase().trim();
  if (slug) return slug;
  const id = String(vehicle?.id || '').toLowerCase().trim();
  if (id) return id;
  return String(vehicle?.name || '').toLowerCase().trim();
}

/**
 * Per-km rate table for Instant Booking (`go_now`).
 */
export function getGoNowRatePerKm(vehicle?: InstantPricingVehicle | null): number {
  const key = resolveSlugKey(vehicle);
  if (key.includes('bike') || key.includes('motor')) return 25;
  if (key.includes('rickshaw')) return 30;
  if (key.includes('economy') || key.includes('mini')) return ECONOMY_INSTANT_RATE_PER_KM;
  if (key.includes('comfort-plus') || key.includes('comfort plus')) return 80;
  if (key === 'comfort' || key.includes('comfort')) return 65;
  if (key.includes('sedan')) return 100;
  if (key.includes('suv')) return 120;
  if (key.includes('premium')) return 140;
  if (key.includes('luxury')) return 160;
  if (key.includes('van-7') || key.includes('7-seater')) return 180;
  if (key.includes('van-12') || key.includes('12-seater')) return 200;
  if (key.includes('van-15') || key.includes('15-seater')) return 220;
  if (key.includes('coaster')) return 250;

  const minR = Number(vehicle?.per_km_min_pkr || 0);
  const maxR = Number(vehicle?.per_km_max_pkr || minR || 60);
  return (minR + maxR) / 2 || 60;
}

/**
 * Minimum Instant Booking fare floor per vehicle tier (PKR).
 * - Economy & Mini: locked strictly at >= Rs. 300.
 * - Higher car / van tiers: percentage-scaled above Economy's Rs. 300 lock using rate/55.
 * - Motorbike (`bike`): unlocked from the Rs. 300 car lock — activates its own base fare on short trips.
 * - City Rickshaw (`rickshaw`): stays light on its own base fare.
 */
export function getGoNowMinFareFloor(vehicle?: InstantPricingVehicle | null): number {
  const key = resolveSlugKey(vehicle);
  const configuredBase = Math.max(0, Math.round(Number(vehicle?.base_fare_pkr || 0)));

  if (key.includes('bike') || key.includes('motor')) {
    return Math.max(BIKE_INSTANT_DEFAULT_BASE_PKR, configuredBase || BIKE_INSTANT_DEFAULT_BASE_PKR);
  }

  if (key.includes('rickshaw')) {
    return Math.max(RICKSHAW_INSTANT_DEFAULT_BASE_PKR, configuredBase || RICKSHAW_INSTANT_DEFAULT_BASE_PKR);
  }

  const ratePerKm = getGoNowRatePerKm(vehicle);
  const ratio = Math.max(1, ratePerKm / ECONOMY_INSTANT_RATE_PER_KM);
  const scaledCarFloor = Math.round((ECONOMY_INSTANT_MIN_FARE_PKR * ratio) / 10) * 10;

  return Math.max(ECONOMY_INSTANT_MIN_FARE_PKR, scaledCarFloor, configuredBase);
}

/**
 * Calculates recommended Instant Booking fare, automatically activating the
 * category's base/minimum floor on short trips.
 */
export function calculateGoNowEstimate(
  vehicle: InstantPricingVehicle | null | undefined,
  distanceKm: number
): number {
  const dist = Math.max(1, Number(distanceKm || 6.5));
  const ratePerKm = getGoNowRatePerKm(vehicle);
  const minFloor = getGoNowMinFareFloor(vehicle);
  return Math.max(minFloor, Math.round(dist * ratePerKm));
}

/**
 * Computes Passenger offer bounds (`minFare`..`maxFare`) for Instant Booking,
 * guaranteeing Economy/Mini never dip below Rs. 300 and scaled cars stay locked
 * at their category floor, while Bike stays flexible down to its base fare.
 */
export function getGoNowOfferBounds(
  vehicle: InstantPricingVehicle | null | undefined,
  estimatedFare: number,
  minOfferPct = 0.8,
  maxOfferPct = 1.35
): { minFare: number; maxFare: number; minFloor: number } {
  const minFloor = getGoNowMinFareFloor(vehicle);
  const pctMin = Math.ceil(estimatedFare * minOfferPct);
  const minFare = Math.max(minFloor, pctMin);
  const rawMax = Math.floor(estimatedFare * maxOfferPct);
  const maxFare = Math.max(minFare, rawMax);
  return { minFare, maxFare, minFloor };
}
