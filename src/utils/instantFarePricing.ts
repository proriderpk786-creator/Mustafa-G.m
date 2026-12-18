export interface InstantPricingVehicle {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  base_fare_pkr?: number | null;
  per_km_min_pkr?: number | null;
  per_km_max_pkr?: number | null;
}

export interface InstantRateProfile {
  baseFarePkr: number;
  minPerKm: number;
  maxPerKm: number;
  midPerKm: number;
  /** When true, fare = baseFarePkr + distanceKm * ratePerKm; otherwise max(floor, distanceKm * ratePerKm). */
  usesAdditiveBaseFare: boolean;
}

export const ECONOMY_INSTANT_BASE_FARE_PKR = 120;
export const ECONOMY_INSTANT_RATE_MIN_PER_KM = 45;
export const ECONOMY_INSTANT_RATE_MAX_PER_KM = 55;
export const ECONOMY_INSTANT_RATE_PER_KM = 50;
export const ECONOMY_INSTANT_MIN_FARE_PKR = 120;

export const COMFORT_INSTANT_BASE_FARE_PKR = 200;
export const COMFORT_INSTANT_RATE_MIN_PER_KM = 50;
export const COMFORT_INSTANT_RATE_MAX_PER_KM = 60;
export const COMFORT_INSTANT_RATE_PER_KM = 55;

export const COMFORT_PLUS_INSTANT_BASE_FARE_PKR = 300;
export const COMFORT_PLUS_INSTANT_RATE_MIN_PER_KM = 60;
export const COMFORT_PLUS_INSTANT_RATE_MAX_PER_KM = 80;
export const COMFORT_PLUS_INSTANT_RATE_PER_KM = 70;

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
 * Exact Instant Booking (`go_now`) base fare & per-km rate profile per vehicle tier.
 * - Economy / Mini: Base Rs. 120 + Rs. 45–55/km (suggested Rs. 50/km)
 * - Comfort: Base Rs. 200 + Rs. 50–60/km (suggested Rs. 55/km)
 * - Comfort Plus: Base Rs. 300 + Rs. 60–80/km (suggested Rs. 70/km)
 * - Luxury & other tiers: preserved existing calculation
 */
export function getGoNowRateProfile(vehicle?: InstantPricingVehicle | null): InstantRateProfile {
  const key = resolveSlugKey(vehicle);

  if (key.includes('bike') || key.includes('motor')) {
    const base = Math.max(BIKE_INSTANT_DEFAULT_BASE_PKR, Math.round(Number(vehicle?.base_fare_pkr || 0)) || BIKE_INSTANT_DEFAULT_BASE_PKR);
    return { baseFarePkr: base, minPerKm: 20, maxPerKm: 30, midPerKm: 25, usesAdditiveBaseFare: false };
  }

  if (key.includes('rickshaw')) {
    const base = Math.max(RICKSHAW_INSTANT_DEFAULT_BASE_PKR, Math.round(Number(vehicle?.base_fare_pkr || 0)) || RICKSHAW_INSTANT_DEFAULT_BASE_PKR);
    return { baseFarePkr: base, minPerKm: 25, maxPerKm: 35, midPerKm: 30, usesAdditiveBaseFare: false };
  }

  if (key.includes('comfort-plus') || key.includes('comfort plus')) {
    return {
      baseFarePkr: COMFORT_PLUS_INSTANT_BASE_FARE_PKR,
      minPerKm: COMFORT_PLUS_INSTANT_RATE_MIN_PER_KM,
      maxPerKm: COMFORT_PLUS_INSTANT_RATE_MAX_PER_KM,
      midPerKm: COMFORT_PLUS_INSTANT_RATE_PER_KM,
      usesAdditiveBaseFare: true,
    };
  }

  if (key === 'comfort' || key.includes('comfort')) {
    return {
      baseFarePkr: COMFORT_INSTANT_BASE_FARE_PKR,
      minPerKm: COMFORT_INSTANT_RATE_MIN_PER_KM,
      maxPerKm: COMFORT_INSTANT_RATE_MAX_PER_KM,
      midPerKm: COMFORT_INSTANT_RATE_PER_KM,
      usesAdditiveBaseFare: true,
    };
  }

  if (key.includes('economy') || key.includes('mini')) {
    return {
      baseFarePkr: ECONOMY_INSTANT_BASE_FARE_PKR,
      minPerKm: ECONOMY_INSTANT_RATE_MIN_PER_KM,
      maxPerKm: ECONOMY_INSTANT_RATE_MAX_PER_KM,
      midPerKm: ECONOMY_INSTANT_RATE_PER_KM,
      usesAdditiveBaseFare: true,
    };
  }

  if (key.includes('sedan')) return { baseFarePkr: 350, minPerKm: 85, maxPerKm: 115, midPerKm: 100, usesAdditiveBaseFare: false };
  if (key.includes('suv')) return { baseFarePkr: 450, minPerKm: 105, maxPerKm: 135, midPerKm: 120, usesAdditiveBaseFare: false };
  if (key.includes('premium')) return { baseFarePkr: 550, minPerKm: 120, maxPerKm: 160, midPerKm: 140, usesAdditiveBaseFare: false };
  if (key.includes('luxury')) return { baseFarePkr: 870, minPerKm: 140, maxPerKm: 180, midPerKm: 160, usesAdditiveBaseFare: false };
  if (key.includes('van-7') || key.includes('7-seater')) return { baseFarePkr: 980, minPerKm: 160, maxPerKm: 200, midPerKm: 180, usesAdditiveBaseFare: false };
  if (key.includes('van-12') || key.includes('12-seater')) return { baseFarePkr: 1090, minPerKm: 180, maxPerKm: 220, midPerKm: 200, usesAdditiveBaseFare: false };
  if (key.includes('van-15') || key.includes('15-seater')) return { baseFarePkr: 1200, minPerKm: 200, maxPerKm: 240, midPerKm: 220, usesAdditiveBaseFare: false };
  if (key.includes('coaster')) return { baseFarePkr: 1360, minPerKm: 220, maxPerKm: 280, midPerKm: 250, usesAdditiveBaseFare: false };

  const minR = Number(vehicle?.per_km_min_pkr || 45);
  const maxR = Number(vehicle?.per_km_max_pkr || minR || 60);
  const midR = Math.round(((minR + maxR) / 2) * 10) / 10 || 60;
  const base = Math.max(120, Math.round(Number(vehicle?.base_fare_pkr || 120)));
  return { baseFarePkr: base, minPerKm: minR, maxPerKm: maxR, midPerKm: midR, usesAdditiveBaseFare: false };
}

/**
 * Per-km rate table for Instant Booking (`go_now`).
 */
export function getGoNowRatePerKm(vehicle?: InstantPricingVehicle | null): number {
  return getGoNowRateProfile(vehicle).midPerKm;
}

/**
 * Base fare for Instant Booking (`go_now`).
 */
export function getGoNowBaseFare(vehicle?: InstantPricingVehicle | null): number {
  return getGoNowRateProfile(vehicle).baseFarePkr;
}

/**
 * Minimum Instant Booking fare floor per vehicle tier (PKR).
 */
export function getGoNowMinFareFloor(vehicle?: InstantPricingVehicle | null): number {
  const profile = getGoNowRateProfile(vehicle);

  if (profile.usesAdditiveBaseFare) {
    // Economy (Rs 120), Comfort (Rs 200), Comfort Plus (Rs 300) base fare floor
    return profile.baseFarePkr;
  }

  const key = resolveSlugKey(vehicle);
  const configuredBase = Math.max(0, Math.round(Number(vehicle?.base_fare_pkr || 0)));

  if (key.includes('bike') || key.includes('motor')) {
    return Math.max(BIKE_INSTANT_DEFAULT_BASE_PKR, configuredBase || BIKE_INSTANT_DEFAULT_BASE_PKR);
  }

  if (key.includes('rickshaw')) {
    return Math.max(RICKSHAW_INSTANT_DEFAULT_BASE_PKR, configuredBase || RICKSHAW_INSTANT_DEFAULT_BASE_PKR);
  }

  const ratio = Math.max(1, profile.midPerKm / 55);
  const scaledCarFloor = Math.round((300 * ratio) / 10) * 10;

  return Math.max(300, scaledCarFloor, profile.baseFarePkr, configuredBase);
}

/**
 * Calculates recommended Instant Booking fare.
 * - Economy: Rs. 120 base + distance * Rs. 50/km (range Rs. 45–55/km)
 * - Comfort: Rs. 200 base + distance * Rs. 55/km (range Rs. 50–60/km)
 * - Comfort Plus: Rs. 300 base + distance * Rs. 70/km (range Rs. 60–80/km)
 * - Luxury & others: max(minFloor, distance * ratePerKm)
 */
export function calculateGoNowEstimate(
  vehicle: InstantPricingVehicle | null | undefined,
  distanceKm: number
): number {
  const dist = Math.max(1, Number(distanceKm || 5));
  const profile = getGoNowRateProfile(vehicle);

  if (profile.usesAdditiveBaseFare) {
    return Math.round(profile.baseFarePkr + dist * profile.midPerKm);
  }

  const minFloor = getGoNowMinFareFloor(vehicle);
  return Math.max(minFloor, Math.round(dist * profile.midPerKm));
}

/**
 * Computes Passenger offer bounds (`minFare`..`maxFare`) for Instant Booking.
 * For additive base-fare tiers (Economy, Comfort, Comfort Plus), enforces exact
 * `[base + dist * minPerKm .. max(base + dist * maxPerKm, est * maxOfferPct)]`.
 */
export function getGoNowOfferBounds(
  vehicle: InstantPricingVehicle | null | undefined,
  estimatedFare: number,
  minOfferPct = 0.8,
  maxOfferPct = 1.35,
  distanceKm?: number
): { minFare: number; maxFare: number; minFloor: number } {
  const profile = getGoNowRateProfile(vehicle);
  const minFloor = getGoNowMinFareFloor(vehicle);

  if (profile.usesAdditiveBaseFare) {
    const inferredDist =
      Number.isFinite(Number(distanceKm)) && Number(distanceKm) > 0
        ? Math.max(1, Number(distanceKm))
        : Math.max(1, (Math.max(profile.baseFarePkr, estimatedFare) - profile.baseFarePkr) / profile.midPerKm);

    const exactMin = Math.max(profile.baseFarePkr, Math.round(profile.baseFarePkr + inferredDist * profile.minPerKm));
    const exactMax = Math.round(profile.baseFarePkr + inferredDist * profile.maxPerKm);
    const maxFare = Math.max(exactMax, Math.floor(estimatedFare * maxOfferPct));
    return {
      minFare: exactMin,
      maxFare: Math.max(exactMin, maxFare),
      minFloor: exactMin,
    };
  }

  const pctMin = Math.ceil(estimatedFare * minOfferPct);
  const minFare = Math.max(minFloor, pctMin);
  const rawMax = Math.floor(estimatedFare * maxOfferPct);
  const maxFare = Math.max(minFare, rawMax);
  return { minFare, maxFare, minFloor };
}
