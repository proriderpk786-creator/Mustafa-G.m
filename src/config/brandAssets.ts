import type { Language } from '../types';
import serviceCityRidesImg from '../assets/images/service_city_rides_1797444125356.webp';
import serviceCityToCityImg from '../assets/images/service_city_to_city_1797444122607.webp';
import serviceCourierParcelImg from '../assets/images/service_courier_parcel_1797444124759.webp';
import servicePickDropImg from '../assets/images/service_pick_drop_1797444125641.webp';
import fleetBikeLightImg from '../assets/images/fleet_bike_1797237225540.webp';
import fleetComfortPlusLightImg from '../assets/images/fleet_comfort_plus_1797237226107.webp';
import fleetSedanLightImg from '../assets/images/fleet_sedan_1794584048087.webp';
import fleetSuvLightImg from '../assets/images/fleet_suv_1797237223388.webp';
import fleetEconomyLightImg from '../assets/images/fleet_economy_1794584047757.webp';
import travelFuelSharingImg from '../assets/images/travel_fuel_sharing_1797489058508.webp';
import travelSameDayCourierImg from '../assets/images/travel_same_day_courier_1797489059328.webp';
import travelIntercityHighwayImg from '../assets/images/travel_intercity_highway_1797489063208.webp';
import travelFamilyGroupVanImg from '../assets/images/travel_family_group_van_1797489061722.webp';
import travelCommuterPassImg from '../assets/images/travel_commuter_pass_1797489062305.webp';
import travelComfortSedanImg from '../assets/images/travel_comfort_sedan_1797596208916.webp';
import travelBikeExpressImg from '../assets/images/travel_bike_express_1797596238152.webp';
import classicHeroShowcaseImg from '../assets/images/classic_hero_showcase_1797518907862.webp';
import classicSvcCityImg from '../assets/images/classic_svc_city_1797518911482.webp';
import classicSvcIntercityImg from '../assets/images/classic_svc_intercity_1797518914712.webp';
import classicSvcCourierImg from '../assets/images/classic_svc_courier_1797518914773.webp';
import classicSvcPickDropImg from '../assets/images/classic_svc_pickdrop_1797518918800.webp';
import classicBikeServiceImg from '../assets/images/classic_bike_service_1797592281976.webp';

/**
 * Lightweight WebP Studio PRO RIDER AI Vehicle Cutouts (max 640px, 7-25 KB each)
 */
export const STUDIO_FLEET_IMAGES = {
  economy: '/assets/fleet/economy.webp',
  comfort: '/assets/fleet/comfort.webp',
  comfortPlus: '/assets/fleet/comfort_plus.webp',
  sedan: '/assets/fleet/sedan.webp',
  premium: '/assets/fleet/premium.webp',
  luxurySedan: '/assets/fleet/luxury.webp',
  suv: '/assets/fleet/suv.webp',
  van7: '/assets/fleet/van7.webp',
  van12: '/assets/fleet/van12.webp',
  van15: '/assets/fleet/van15.webp',
  coaster: '/assets/fleet/coaster.webp',
  bike: '/assets/fleet/bike.webp',
  rickshaw: '/assets/fleet/rickshaw.webp',
  courier: '/assets/fleet/courier.webp',
  fastback: '/assets/fleet/fastback.webp',
} as const;

/**
 * Curated Classic Mode Hero & Branded PRO RIDER AI Studio Vehicle Showcases
 */
export const CLASSIC_HOME_VISUALS = {
  heroCity: STUDIO_FLEET_IMAGES.comfortPlus,
  heroPickDrop: STUDIO_FLEET_IMAGES.suv,
  heroCourier: STUDIO_FLEET_IMAGES.courier,
  heroIntercity: STUDIO_FLEET_IMAGES.sedan,
  heroFastback: STUDIO_FLEET_IMAGES.fastback,
  svcCity: STUDIO_FLEET_IMAGES.comfortPlus,
  svcIntercity: STUDIO_FLEET_IMAGES.sedan,
  svcCourier: STUDIO_FLEET_IMAGES.courier,
  svcPickDrop: STUDIO_FLEET_IMAGES.comfort,
  svcFuelShare: STUDIO_FLEET_IMAGES.suv,
  svcBike: STUDIO_FLEET_IMAGES.bike,
  svcRickshaw: STUDIO_FLEET_IMAGES.rickshaw,
  svcGroupVan: STUDIO_FLEET_IMAGES.van12,
  svcBikeLight: classicBikeServiceImg,
  svcComfortAcLight: fleetComfortPlusLightImg,
  svcEconomyLight: fleetEconomyLightImg,
  classicFallbackHero: classicHeroShowcaseImg,
  classicFallbackCity: classicSvcCityImg,
  classicFallbackIntercity: classicSvcIntercityImg,
  classicFallbackCourier: classicSvcCourierImg,
  classicFallbackPickDrop: classicSvcPickDropImg,
} as const;

/**
 * Bright Light Studio Edge-Cropped Service Tiles (side-entering vehicles without dark borders)
 */
export const SERVICE_TILE_IMAGES = {
  cityRides: serviceCityRidesImg,
  cityToCity: serviceCityToCityImg,
  couriers: serviceCourierParcelImg,
  pickAndDrop: servicePickDropImg,
} as const;

/**
 * Dual-Theme Transparent Glass Service Artworks
 */
export const SERVICE_DUAL_IMAGES = {
  cityRides: { light: fleetComfortPlusLightImg, dark: STUDIO_FLEET_IMAGES.comfortPlus },
  cityToCity: { light: fleetSedanLightImg, dark: STUDIO_FLEET_IMAGES.sedan },
  carpooling: { light: fleetSuvLightImg, dark: STUDIO_FLEET_IMAGES.suv },
  pickAndDrop: { light: fleetEconomyLightImg, dark: STUDIO_FLEET_IMAGES.van7 },
  couriers: { light: serviceCourierParcelImg, dark: STUDIO_FLEET_IMAGES.courier },
} as const;

const STUDIO_BLACK_FILENAMES = [
  '/assets/fleet/economy.webp',
  '/assets/fleet/comfort.webp',
  '/assets/fleet/comfort_plus.webp',
  '/assets/fleet/sedan.webp',
  '/assets/fleet/premium.webp',
  '/assets/fleet/luxury.webp',
  '/assets/fleet/suv.webp',
  '/assets/fleet/van7.webp',
  '/assets/fleet/van12.webp',
  '/assets/fleet/coaster.webp',
  '/assets/fleet/bike.webp',
  '/assets/fleet/rickshaw.webp',
  '/assets/fleet/courier.webp',
  '/assets/fleet/fastback.webp',
  'bdc66892.jpg',
  '07f55188.jpg',
  '41da016d.jpg',
  '69428081.jpg',
  'c0a1f9c4.jpg',
  '0098bb35.jpg',
  '5738bcef.jpg',
  '870b3d87.jpg',
  '490eae0d.jpg',
  'c7652efa.jpg',
  '3f8f2fd2.jpg',
  'c909eb12.jpg',
  'f0892ee4.jpg',
  'fleet_coaster_cutout',
];

export function isStudioBlackVehicleImage(src?: string | null): boolean {
  if (!src) return false;
  for (const token of STUDIO_BLACK_FILENAMES) {
    if (src.includes(token)) return true;
  }
  return false;
}

export function isStudioWhiteVehicleImage(src?: string | null): boolean {
  if (!src) return false;
  return src.includes('/assets/fleet/van15.webp') || src.includes('fleet_van15_cutout');
}

export function getStudioFleetImageBySlug(slug?: string, name?: string): string {
  const key = `${slug || ''} ${name || ''}`.toLowerCase();
  if (key.includes('courier') || key.includes('parcel')) return STUDIO_FLEET_IMAGES.courier;
  if (key.includes('rickshaw') || key.includes('auto')) return STUDIO_FLEET_IMAGES.rickshaw;
  if (key.includes('bike') || key.includes('motor')) return STUDIO_FLEET_IMAGES.bike;
  if (key.includes('coaster') || key.includes('bus') || key.includes('28-seater')) return STUDIO_FLEET_IMAGES.coaster;
  if (
    key.includes('van-15') ||
    key.includes('15-seater') ||
    key.includes('15 seater') ||
    key.includes('grand cabin')
  ) {
    return STUDIO_FLEET_IMAGES.van15;
  }
  if (key.includes('van-12') || key.includes('12-seater') || key.includes('hiace')) {
    return STUDIO_FLEET_IMAGES.van12;
  }
  if (key.includes('van-7') || key.includes('7-seater') || key.includes('karvaan') || key.includes('apv')) {
    return STUDIO_FLEET_IMAGES.van7;
  }
  if (key.includes('luxury')) return STUDIO_FLEET_IMAGES.luxurySedan;
  if (key.includes('premium') || key.includes('executive')) return STUDIO_FLEET_IMAGES.premium;
  if (key.includes('suv') || key.includes('sportage') || key.includes('tucson') || key.includes('br-v')) {
    return STUDIO_FLEET_IMAGES.suv;
  }
  if (key.includes('comfort-plus') || key.includes('comfort plus')) return STUDIO_FLEET_IMAGES.comfortPlus;
  if (key.includes('sedan') || key.includes('corolla') || key.includes('civic')) return STUDIO_FLEET_IMAGES.sedan;
  if (key.includes('comfort') || key.includes('every')) return STUDIO_FLEET_IMAGES.comfort;
  if (key.includes('economy') || key.includes('mini') || key.includes('alto')) {
    return STUDIO_FLEET_IMAGES.economy;
  }
  return STUDIO_FLEET_IMAGES.comfortPlus;
}

export type PromoBannerAction =
  | 'instant_search'
  | 'schedule_ride'
  | 'route_browser'
  | 'courier_parcel'
  | 'vehicle_category';

export interface BrandPromoBanner {
  id: string;
  imageUrl: string;
  darkImageUrl?: string;
  eyebrowEn?: string;
  eyebrowUr?: string;
  accent?: 'gold' | 'emerald';
  highlightsEn?: string[];
  highlightsUr?: string[];
  titleEn: string;
  titleUr: string;
  subtitleEn: string;
  subtitleUr: string;
  ctaEn: string;
  ctaUr: string;
  action: PromoBannerAction;
  vehicleSlug?: string;
  isStudioCutout?: boolean;
}

/**
 * Borderless Seamless Hero Slides (Light: bright studio vehicle · Dark: gold-livery PRO RIDER AI vehicle)
 */
export const HERO_SHOWCASE_BANNERS: BrandPromoBanner[] = [
  {
    id: 'hero-pick-drop',
    imageUrl: serviceCityRidesImg,
    darkImageUrl: STUDIO_FLEET_IMAGES.comfortPlus,
    eyebrowEn: 'Smart AI Ride & Delivery',
    eyebrowUr: 'اسمارٹ اے آئی رائیڈ اور ڈلیوری',
    titleEn: 'Where can we take you?',
    titleUr: 'آپ کہاں جانا چاہتے ہیں؟',
    subtitleEn: 'Offer your fair fare & ride in minutes',
    subtitleUr: 'اپنا کرایہ خود تجویز کریں اور فوری سفر کریں',
    ctaEn: 'Book a ride',
    ctaUr: 'رائیڈ بُک کریں',
    action: 'instant_search',
  },
  {
    id: 'hero-ride-sharing',
    imageUrl: servicePickDropImg,
    darkImageUrl: STUDIO_FLEET_IMAGES.premium,
    eyebrowEn: 'Smart AI Pick & Drop',
    eyebrowUr: 'ماہانہ پک اینڈ ڈراپ و شیئرنگ',
    titleEn: 'Share your ride, split the cost!',
    titleUr: 'سفر بانٹیں، کرایہ آدھا کریں!',
    subtitleEn: 'Monthly office, school & fuel-sharing plans',
    subtitleUr: 'دفتر، اسکول اور فیول شیئرنگ کے ماہانہ پلان',
    ctaEn: 'Schedule plan',
    ctaUr: 'ماہانہ شیڈول',
    action: 'schedule_ride',
  },
  {
    id: 'hero-couriers',
    imageUrl: serviceCourierParcelImg,
    darkImageUrl: STUDIO_FLEET_IMAGES.courier,
    eyebrowEn: 'Fast & Secure Couriers',
    eyebrowUr: 'تیز اور محفوظ کوریئر سروس',
    titleEn: 'Send parcels anytime, anywhere!',
    titleUr: 'کسی بھی وقت پارسل بھیجیں!',
    subtitleEn: 'Door-to-door bike & car delivery with GPS',
    subtitleUr: 'بائیک اور کار سے محفوظ پارسل ترسیل',
    ctaEn: 'Send parcel',
    ctaUr: 'پارسل بھیجیں',
    action: 'courier_parcel',
  },
  {
    id: 'hero-intercity',
    imageUrl: serviceCityToCityImg,
    darkImageUrl: STUDIO_FLEET_IMAGES.suv,
    eyebrowEn: 'Comfortable Intercity Travel',
    eyebrowUr: 'آرام دہ انٹرسٹی سفر',
    titleEn: 'Travel city to city with ease!',
    titleUr: 'ایک شہر سے دوسرے شہر آسانی سے جائیں!',
    subtitleEn: 'Verified captain routes across Pakistan',
    subtitleUr: 'پاکستان بھر میں تصدیق شدہ کیپٹن روٹس',
    ctaEn: 'View routes',
    ctaUr: 'روٹس دیکھیں',
    action: 'route_browser',
  },
];

/**
 * Clean Editorial & Scenic Lifestyle Showcase Cards for "Travel More with PRO RIDER AI"
 */
export const PROMO_BANNERS: BrandPromoBanner[] = [
  {
    id: 'pick-fuel-sharing',
    imageUrl: travelFuelSharingImg,
    eyebrowEn: 'Daily Commute · Save 50%',
    eyebrowUr: 'روزانہ سفر · 50 فیصد بچت',
    accent: 'gold',
    titleEn: 'Pick & Fuel Sharing',
    titleUr: 'پک اینڈ فیول شیئرنگ',
    subtitleEn: 'Share your daily route and split monthly fuel costs.',
    subtitleUr: 'روزانہ سفر میں پٹرول کا خرچہ بانٹیں اور بچت کریں۔',
    ctaEn: 'Start Fuel Sharing',
    ctaUr: 'فیول شیئرنگ شروع کریں',
    action: 'schedule_ride',
  },
  {
    id: 'courier-parcel',
    imageUrl: travelSameDayCourierImg,
    eyebrowEn: 'Express · Door to Door',
    eyebrowUr: 'ایکسپریس · دہلیز تک',
    accent: 'emerald',
    titleEn: 'Same-Day Courier',
    titleUr: 'فوری کوریئر اور پارسل',
    subtitleEn: 'Fast city parcel delivery with live GPS tracking.',
    subtitleUr: 'لائیو جی پی ایس ٹریکنگ کے ساتھ محفوظ پارسل ترسیل۔',
    ctaEn: 'Send Parcel',
    ctaUr: 'پارسل بھیجیں',
    action: 'courier_parcel',
  },
  {
    id: 'intercity-travel',
    imageUrl: travelIntercityHighwayImg,
    eyebrowEn: 'Intercity · Fixed Fare',
    eyebrowUr: 'انٹرسٹی · طے شدہ کرایہ',
    accent: 'gold',
    titleEn: 'City to City Travel',
    titleUr: 'ایک شہر سے دوسرا شہر',
    subtitleEn: 'Verified intercity captains with upfront seat or car fares.',
    subtitleUr: 'تصدیق شدہ کیپٹنز کے ساتھ آرام دہ انٹرسٹی سفر۔',
    ctaEn: 'Explore Routes',
    ctaUr: 'روٹس دیکھیں',
    action: 'route_browser',
  },
  {
    id: 'commuter-pass',
    imageUrl: travelCommuterPassImg,
    eyebrowEn: 'Monthly Pass · No Surge',
    eyebrowUr: 'ماہانہ پاس · فکسڈ ریٹ',
    accent: 'gold',
    titleEn: 'Commuter Savings Pass',
    titleUr: 'ماہانہ کمیوٹر پاس',
    subtitleEn: 'Lock fixed fares for daily office and campus commutes.',
    subtitleUr: 'دفتر اور یونیورسٹی کے روزانہ سفر کے لیے فکسڈ کرایہ۔',
    ctaEn: 'Schedule Plan',
    ctaUr: 'شیڈول بنائیں',
    action: 'schedule_ride',
  },
  {
    id: 'family-van',
    imageUrl: travelFamilyGroupVanImg,
    eyebrowEn: 'Group & Family · 7 Seater',
    eyebrowUr: 'فیملی اور گروپ · 7 سیٹر',
    accent: 'emerald',
    titleEn: 'Family & Group Travel',
    titleUr: 'فیملی اور گروپ سفر',
    subtitleEn: 'Spacious AC vans for family outings and airport pickups.',
    subtitleUr: 'خاندان اور ائیرپورٹ سفر کے لیے کشادہ اے سی وین۔',
    ctaEn: 'Book Family Van',
    ctaUr: 'فیملی وین بُک کریں',
    action: 'vehicle_category',
    vehicleSlug: 'van-7',
  },
  {
    id: 'sedan-ride',
    imageUrl: travelComfortSedanImg,
    eyebrowEn: 'Comfort Plus · AC Sedan',
    eyebrowUr: 'کمفرٹ پلس · اے سی سیڈان',
    accent: 'gold',
    titleEn: 'Comfort Plus Sedan',
    titleUr: 'کمفرٹ پلس سیڈان',
    subtitleEn: 'Corolla, Yaris & City with chilled AC and roomy comfort.',
    subtitleUr: 'کرولا، یارس اور سٹی — آرام دہ اور ٹھنڈا سفر۔',
    ctaEn: 'Book Sedan',
    ctaUr: 'سیڈان بُک کریں',
    action: 'vehicle_category',
    vehicleSlug: 'comfort-plus',
  },
  {
    id: 'bike-ride',
    imageUrl: travelBikeExpressImg,
    eyebrowEn: 'Quick Hop · Lowest Fare',
    eyebrowUr: 'تیز سفر · سب سے سستا',
    accent: 'emerald',
    titleEn: 'Bike Express',
    titleUr: 'بائیک ایکسپریس',
    subtitleEn: 'Beat rush-hour traffic at the lowest per-km city rates.',
    subtitleUr: 'رش کے اوقات میں تیز اور کم خرچ شہری سفر۔',
    ctaEn: 'Book Bike',
    ctaUr: 'بائیک بُک کریں',
    action: 'vehicle_category',
    vehicleSlug: 'bike',
  },
];

export function getPromoTitle(banner: BrandPromoBanner, lang: Language): string {
  return lang === 'ur' ? banner.titleUr : banner.titleEn;
}

export function getPromoSubtitle(banner: BrandPromoBanner, lang: Language): string {
  return lang === 'ur' ? banner.subtitleUr : banner.subtitleEn;
}

export function getPromoCta(banner: BrandPromoBanner, lang: Language): string {
  return lang === 'ur' ? banner.ctaUr : banner.ctaEn;
}
