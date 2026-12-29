import type { Booking, FleetCategory, MapPoint, PublicConfig, RouteResult, ServiceType } from '../types';
import { calculateGoNowEstimate, getGoNowMinFareFloor, getGoNowRatePerKm } from './instantFarePricing';
import { calculateMonthlyScheduleFare } from './scheduledFarePricing';
import {
  detectExplicitCityZonesInQuery,
  isInsidePakistanCoords,
  isPointInsideCityZone,
  resolveEffectiveCityLock,
  type PakistanCityZone,
} from './pakistanGeo';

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
  rawEstimatedFarePkr?: number;
  minFloorApplied?: boolean;
  minFloorPkr?: number;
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
    | 'booking_cancelled'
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
    keywords: ['chaklala scheme 1', 'chaklala scheme i', 'چکلالہ اسکیم 1', 'چکلالہ سکیم 1'],
    searchHint: 'Chaklala Scheme 1 Rawalpindi',
    label: 'Chaklala Scheme 1, Rawalpindi',
    lat: 33.5988,
    lng: 73.0815,
  },
  {
    keywords: ['chaklala scheme 2', 'chaklala scheme ii', 'چکلالہ اسکیم 2', 'چکلالہ سکیم 2'],
    searchHint: 'Chaklala Scheme 2 Rawalpindi',
    label: 'Chaklala Scheme 2, Rawalpindi',
    lat: 33.5955,
    lng: 73.0846,
  },
  {
    keywords: ['chaklala scheme 3', 'chaklala scheme iii', 'چکلالہ اسکیم 3', 'چکلالہ سکیم 3'],
    searchHint: 'Chaklala Scheme 3 Rawalpindi',
    label: 'Chaklala Scheme III, Rawalpindi',
    lat: 33.5923,
    lng: 73.0894,
  },
  {
    keywords: ['bahria civic center', 'civic center bahria', 'bahria phase 4 civic center'],
    searchHint: 'Civic Center Bahria Town Phase 4 Rawalpindi',
    label: 'Civic Center, Bahria Town Phase 4, Rawalpindi',
    lat: 33.5494,
    lng: 73.1223,
  },
  {
    keywords: ['bahria town phase 1', 'bahria phase 1', 'بحریہ ٹاؤن فیز 1', 'بحریہ فیز 1'],
    searchHint: 'Bahria Town Phase 1 Rawalpindi',
    label: 'Bahria Town Phase 1, Rawalpindi',
    lat: 33.5621,
    lng: 73.1182,
  },
  {
    keywords: ['bahria town phase 2', 'bahria phase 2', 'بحریہ ٹاؤن فیز 2', 'بحریہ فیز 2'],
    searchHint: 'Bahria Town Phase 2 Rawalpindi',
    label: 'Bahria Town Phase 2, Rawalpindi',
    lat: 33.5533,
    lng: 73.1246,
  },
  {
    keywords: ['bahria town phase 3', 'bahria phase 3', 'بحریہ ٹاؤن فیز 3', 'بحریہ فیز 3'],
    searchHint: 'Bahria Town Phase 3 Rawalpindi',
    label: 'Bahria Town Phase 3, Rawalpindi',
    lat: 33.5517,
    lng: 73.1338,
  },
  {
    keywords: ['bahria town phase 4', 'bahria phase 4', 'بحریہ ٹاؤن فیز 4', 'بحریہ فیز 4'],
    searchHint: 'Bahria Town Phase 4 Rawalpindi',
    label: 'Bahria Town Phase 4, Rawalpindi',
    lat: 33.5469,
    lng: 73.1205,
  },
  {
    keywords: ['bahria town phase 5', 'bahria phase 5', 'بحریہ ٹاؤن فیز 5', 'بحریہ فیز 5'],
    searchHint: 'Bahria Town Phase 5 Rawalpindi',
    label: 'Bahria Town Phase 5, Rawalpindi',
    lat: 33.5396,
    lng: 73.1112,
  },
  {
    keywords: ['bahria town phase 6', 'bahria phase 6', 'بحریہ ٹاؤن فیز 6', 'بحریہ فیز 6'],
    searchHint: 'Bahria Town Phase 6 Rawalpindi',
    label: 'Bahria Town Phase 6, Rawalpindi',
    lat: 33.5322,
    lng: 73.1028,
  },
  {
    keywords: ['bahria town phase 7', 'bahria phase 7', 'بحریہ ٹاؤن فیز 7', 'بحریہ فیز 7'],
    searchHint: 'Bahria Town Phase 7 Rawalpindi',
    label: 'Bahria Town Phase 7, Rawalpindi / Islamabad',
    lat: 33.5245,
    lng: 73.0958,
  },
  {
    keywords: ['bahria town phase 8', 'bahria phase 8', 'بحریہ ٹاؤن فیز 8', 'بحریہ فیز 8', 'bahria safari valley', 'bahria springs'],
    searchHint: 'Bahria Town Phase 8 Rawalpindi',
    label: 'Bahria Town Phase 8, Rawalpindi',
    lat: 33.4895,
    lng: 73.0953,
  },
  {
    keywords: ['bahria enclave', 'بحریہ انکلیو'],
    searchHint: 'Bahria Enclave Islamabad',
    label: 'Bahria Enclave, Islamabad',
    lat: 33.6946,
    lng: 73.2143,
  },
  {
    keywords: ['bahria town lahore', 'bahria lahore', 'بحریہ ٹاؤن لاہور'],
    searchHint: 'Bahria Town Lahore',
    label: 'Bahria Town, Lahore',
    lat: 31.3688,
    lng: 74.1818,
  },
  {
    keywords: ['bahria town karachi', 'bahria karachi', 'بحریہ ٹاؤن کراچی'],
    searchHint: 'Bahria Town Karachi',
    label: 'Bahria Town, Karachi',
    lat: 25.0044,
    lng: 67.3186,
  },
  {
    keywords: ['dha phase 1', 'dha phase 1 islamabad', 'dha phase 1 rawalpindi', 'ڈی ایچ اے فیز 1'],
    searchHint: 'DHA Phase 1 Islamabad Rawalpindi',
    label: 'DHA Phase 1, Islamabad / Rawalpindi',
    lat: 33.5376,
    lng: 73.1118,
  },
  {
    keywords: ['dha phase 2', 'dha phase 2 islamabad', 'ڈی ایچ اے فیز 2'],
    searchHint: 'DHA Phase 2 Islamabad',
    label: 'DHA Phase 2, Islamabad',
    lat: 33.5276,
    lng: 73.1538,
  },
  {
    keywords: ['dha phase 3', 'dha phase 3 islamabad', 'dha phase 3 rawalpindi', 'ڈی ایچ اے فیز 3'],
    searchHint: 'DHA Phase 3 Islamabad Rawalpindi',
    label: 'DHA Phase 3, Islamabad / Rawalpindi',
    lat: 33.5055,
    lng: 73.1368,
  },
  {
    keywords: ['dha phase 4', 'dha phase 4 islamabad', 'dha phase 4 rawalpindi', 'ڈی ایچ اے فیز 4'],
    searchHint: 'DHA Phase 4 Islamabad Rawalpindi',
    label: 'DHA Phase 4, Islamabad / Rawalpindi',
    lat: 33.5162,
    lng: 73.1194,
  },
  {
    keywords: ['dha phase 5', 'dha phase 5 islamabad', 'ڈی ایچ اے فیز 5'],
    searchHint: 'DHA Phase 5 Islamabad',
    label: 'DHA Phase 5, Islamabad',
    lat: 33.5247,
    lng: 73.2044,
  },
  {
    keywords: ['dha phase 6', 'dha phase 6 islamabad', 'ڈی ایچ اے فیز 6'],
    searchHint: 'DHA Phase 6 Islamabad',
    label: 'DHA Phase 6, Islamabad / Rawalpindi',
    lat: 33.5382,
    lng: 73.2194,
  },
  {
    keywords: ['dha lahore', 'dha phase 5 lahore', 'ڈی ایچ اے لاہور'],
    searchHint: 'DHA Lahore',
    label: 'DHA, Lahore',
    lat: 31.4718,
    lng: 74.4063,
  },
  {
    keywords: ['dha karachi', 'dha phase 6 karachi', 'dha phase 8 karachi', 'ڈی ایچ اے کراچی'],
    searchHint: 'DHA Karachi',
    label: 'DHA, Karachi',
    lat: 24.8045,
    lng: 67.0588,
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
    keywords: ['ghauri town', 'ghouri town', 'ghori town', 'غوری ٹاؤن', 'گوری ٹاؤن', 'گھوڑی ٹاؤن', 'گھوری ٹاؤن'],
    searchHint: 'Ghauri Town Islamabad',
    label: 'Ghauri Town, Islamabad',
    lat: 33.6185,
    lng: 73.133,
  },
  {
    keywords: ['ghauri town phase 1', 'ghauri phase 1', 'غوری ٹاؤن فیز 1'],
    searchHint: 'Ghauri Town Phase 1 Islamabad',
    label: 'Ghauri Town Phase 1, Islamabad',
    lat: 33.6205,
    lng: 73.1215,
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
    keywords: ['d-17', 'd17', 'ڈی 17'],
    searchHint: 'Sector D-17 Islamabad',
    label: 'Sector D-17, Islamabad',
    lat: 33.6665,
    lng: 72.8124,
  },
  {
    keywords: ['f-17', 'f17', 'ایف 17'],
    searchHint: 'Sector F-17 Islamabad',
    label: 'Sector F-17, Islamabad',
    lat: 33.6455,
    lng: 72.8615,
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
    keywords: ['bani gala', 'بنی گالہ'],
    searchHint: 'Bani Gala Islamabad',
    label: 'Bani Gala, Islamabad',
    lat: 33.7132,
    lng: 73.1616,
  },
  {
    keywords: ['burma town', 'برما ٹاؤن'],
    searchHint: 'Burma Town Islamabad',
    label: 'Burma Town, Islamabad',
    lat: 33.6347,
    lng: 73.1335,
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
    keywords: ['g-12', 'g12', 'جی 12'],
    searchHint: 'G-12 Islamabad',
    label: 'Sector G-12, Islamabad',
    lat: 33.6606,
    lng: 72.9822,
  },
  {
    keywords: ['g-14', 'g14', 'جی 14'],
    searchHint: 'G-14 Islamabad',
    label: 'Sector G-14, Islamabad',
    lat: 33.6435,
    lng: 72.9502,
  },
  {
    keywords: ['g-15', 'g15', 'جی 15'],
    searchHint: 'G-15 Islamabad',
    label: 'Sector G-15, Islamabad',
    lat: 33.6311,
    lng: 72.9277,
  },
  {
    keywords: ['i-11', 'i11', 'آئی 11'],
    searchHint: 'I-11 Islamabad',
    label: 'Sector I-11, Islamabad',
    lat: 33.6398,
    lng: 73.0172,
  },
  {
    keywords: ['i-12', 'i12', 'آئی 12'],
    searchHint: 'I-12 Islamabad',
    label: 'Sector I-12, Islamabad',
    lat: 33.6305,
    lng: 72.9994,
  },
  {
    keywords: ['i-14', 'i14', 'آئی 14'],
    searchHint: 'I-14 Islamabad',
    label: 'Sector I-14, Islamabad',
    lat: 33.6194,
    lng: 72.9619,
  },
  {
    keywords: ['i-16', 'i16', 'آئی 16'],
    searchHint: 'I-16 Islamabad',
    label: 'Sector I-16, Islamabad',
    lat: 33.6001,
    lng: 72.9422,
  },
  {
    keywords: ['h-8', 'h8', 'ایچ 8'],
    searchHint: 'H-8 Islamabad',
    label: 'Sector H-8, Islamabad',
    lat: 33.6813,
    lng: 73.0668,
  },
  {
    keywords: ['h-9', 'h9', 'ایچ 9'],
    searchHint: 'H-9 Islamabad',
    label: 'Sector H-9, Islamabad',
    lat: 33.6691,
    lng: 73.0468,
  },
  {
    keywords: ['h-10', 'h10', 'iiui', 'ایچ 10'],
    searchHint: 'Sector H-10 Islamabad',
    label: 'Sector H-10 / IIUI, Islamabad',
    lat: 33.6584,
    lng: 73.0259,
  },
  {
    keywords: ['h-11', 'h11', 'ایچ 11'],
    searchHint: 'H-11 Islamabad',
    label: 'Sector H-11, Islamabad',
    lat: 33.6496,
    lng: 73.0055,
  },
  {
    keywords: ['shamsabad', 'شمس آباد'],
    searchHint: 'Shamsabad Murree Road Rawalpindi',
    label: 'Shamsabad, Murree Road, Rawalpindi',
    lat: 33.6502,
    lng: 73.0788,
  },
  {
    keywords: ['westridge', 'ویسٹ رج'],
    searchHint: 'Westridge Rawalpindi',
    label: 'Westridge, Rawalpindi',
    lat: 33.6056,
    lng: 73.0238,
  },
  {
    keywords: ['tench bhatta', 'ٹینچ بھٹہ'],
    searchHint: 'Tench Bhatta Rawalpindi',
    label: 'Tench Bhatta, Rawalpindi',
    lat: 33.5882,
    lng: 73.0315,
  },
  {
    keywords: ['morgah', 'مورگاہ'],
    searchHint: 'Morgah Rawalpindi',
    label: 'Morgah, Rawalpindi',
    lat: 33.5539,
    lng: 73.0842,
  },
  {
    keywords: ['sowan camp', 'soan camp', 'سوان کیمپ'],
    searchHint: 'Soan Camp GT Road Rawalpindi',
    label: 'Soan Camp, GT Road, Rawalpindi',
    lat: 33.5413,
    lng: 73.1128,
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
    keywords: ['wapda town', 'واپڈا ٹاؤن'],
    searchHint: 'Wapda Town Lahore',
    label: 'Wapda Town, Lahore',
    lat: 31.4309,
    lng: 74.2654,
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
    keywords: ['thokar niaz baig', 'ٹھوکر نیاز بیگ'],
    searchHint: 'Thokar Niaz Baig Lahore',
    label: 'Thokar Niaz Baig, Lahore',
    lat: 31.4914,
    lng: 74.2384,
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
    keywords: ['gulistan-e-johar', 'gulistan e johar', 'گلستان جوہر'],
    searchHint: 'Gulistan-e-Johar Karachi',
    label: 'Gulistan-e-Johar, Karachi',
    lat: 24.9204,
    lng: 67.1344,
  },
  {
    keywords: ['north nazimabad', 'نارتھ ناظم آباد'],
    searchHint: 'North Nazimabad Karachi',
    label: 'North Nazimabad, Karachi',
    lat: 24.9372,
    lng: 67.0422,
  },
  {
    keywords: ['shahrah-e-faisal', 'شاہراہ فیصل'],
    searchHint: 'Shahrah-e-Faisal Karachi',
    label: 'Shahrah-e-Faisal, Karachi',
    lat: 24.8668,
    lng: 67.0725,
  },
  {
    keywords: ['hayatabad', 'حیات آباد'],
    searchHint: 'Hayatabad Peshawar',
    label: 'Hayatabad, Peshawar',
    lat: 33.9912,
    lng: 71.4488,
  },
  {
    keywords: ['university road peshawar', 'saddar peshawar', 'پشاور یونیورسٹی روڈ'],
    searchHint: 'University Road Saddar Peshawar',
    label: 'University Road / Saddar, Peshawar',
    lat: 34.0083,
    lng: 71.5055,
  },
  {
    keywords: ['cantt multan', 'bosan road', 'ملتان کینٹ'],
    searchHint: 'Cantt Bosan Road Multan',
    label: 'Cantt / Bosan Road, Multan',
    lat: 30.1978,
    lng: 71.4697,
  },
  {
    keywords: ['d ground', 'peoples colony faisalabad', 'ڈی گراؤنڈ فیصل آباد'],
    searchHint: 'D Ground Peoples Colony Faisalabad',
    label: 'D Ground / Peoples Colony, Faisalabad',
    lat: 31.4108,
    lng: 73.1072,
  },
  {
    keywords: ['quetta', 'jinnah road quetta', 'کوئٹہ'],
    searchHint: 'Jinnah Road Cantt Quetta',
    label: 'Jinnah Road / Cantt, Quetta',
    lat: 30.1841,
    lng: 67.0014,
  },
  {
    keywords: ['gujranwala', 'گوجرانوالہ'],
    searchHint: 'Satellite Town Gujranwala',
    label: 'Satellite Town / GT Road, Gujranwala',
    lat: 32.1617,
    lng: 74.1883,
  },
  {
    keywords: ['sialkot', 'سیالکوٹ'],
    searchHint: 'Cantt Paris Road Sialkot',
    label: 'Cantt / Paris Road, Sialkot',
    lat: 32.4972,
    lng: 74.5361,
  },
  {
    keywords: ['hyderabad', 'latifabad', 'qasimabad', 'حیدرآباد'],
    searchHint: 'Latifabad Qasimabad Hyderabad',
    label: 'Latifabad / Qasimabad, Hyderabad',
    lat: 25.3792,
    lng: 68.3683,
  },
  {
    keywords: ['abbottabad', 'ایبٹ آباد'],
    searchHint: 'Mansehra Road Supply Abbottabad',
    label: 'Mansehra Road / Supply, Abbottabad',
    lat: 34.1688,
    lng: 73.2215,
  },
  {
    keywords: ['bahawalpur', 'بہاولپور'],
    searchHint: 'Model Town Bahawalpur',
    label: 'Model Town / University Chowk, Bahawalpur',
    lat: 29.3956,
    lng: 71.6836,
  },
  {
    keywords: ['sargodha', 'سرگودھا'],
    searchHint: 'Satellite Town Sargodha',
    label: 'Satellite Town, Sargodha',
    lat: 32.074,
    lng: 72.6861,
  },
  {
    keywords: ['sukkur', 'سکھر'],
    searchHint: 'Barrage Road Sukkur',
    label: 'Barrage Road / Military Road, Sukkur',
    lat: 27.7052,
    lng: 68.8574,
  },
  {
    keywords: ['mardan', 'مردان'],
    searchHint: 'Bank Road Mardan',
    label: 'Bank Road, Mardan',
    lat: 34.1986,
    lng: 72.0404,
  },
  {
    keywords: ['swat', 'mingora', 'سوات', 'مینگورہ'],
    searchHint: 'Mingora Swat',
    label: 'Mingora, Swat',
    lat: 34.7717,
    lng: 72.36,
  },
  {
    keywords: ['wah cantt', 'taxila', 'واہ کینٹ', 'ٹیکسلا'],
    searchHint: 'Wah Cantt Taxila',
    label: 'Wah Cantt / Taxila',
    lat: 33.766,
    lng: 72.7511,
  },
  {
    keywords: ['mirpur', 'میرپور'],
    searchHint: 'Sector F-1 Mirpur Azad Kashmir',
    label: 'Sector F-1, Mirpur AJK',
    lat: 33.148,
    lng: 73.7537,
  },
  {
    keywords: ['muzaffarabad', 'مظفرآباد'],
    searchHint: 'Chehla Bank Square Muzaffarabad',
    label: 'Chehla / Bank Square, Muzaffarabad',
    lat: 34.3553,
    lng: 73.4769,
  },
  {
    keywords: ['khanna dak', 'کھنہ ڈاک'],
    searchHint: 'Khanna Dak Islamabad',
    label: 'Khanna Dak, Islamabad',
    lat: 33.6355,
    lng: 73.1205,
  },
  {
    keywords: ['tarlai', 'tarlai kalan', 'ترلائی'],
    searchHint: 'Tarlai Kalan Islamabad',
    label: 'Tarlai Kalan, Islamabad',
    lat: 33.6421,
    lng: 73.1388,
  },
  {
    keywords: [
      'pir wadhai',
      'pirwadhai',
      'peer wadhai',
      'pir wadhai adda',
      'pir wadhai mor',
      'pir wadhai morr',
      'پیر ودھائی',
      'پیرودھائی',
      'پیر ودھائ',
      'اڈہ پیر ودھائی',
    ],
    searchHint: 'Pir Wadhai General Bus Stand Rawalpindi',
    label: 'Pir Wadhai (General Bus Stand), Rawalpindi',
    lat: 33.6331,
    lng: 73.0309,
  },
  {
    keywords: ['mandi mor', 'mandi morr', 'sabzi mandi', 'منڈی موڑ', 'منڈی مور', 'سبزی منڈی'],
    searchHint: 'Mandi Mor IJP Road Islamabad Rawalpindi',
    label: 'Mandi Mor, IJP Road, Islamabad / Rawalpindi',
    lat: 33.6384,
    lng: 73.0168,
  },
  {
    keywords: ['ijp road', 'ijp', 'آئی جے پی روڈ', 'آئی جے پی'],
    searchHint: 'IJP Road Islamabad Rawalpindi',
    label: 'IJP Road, Islamabad / Rawalpindi',
    lat: 33.6432,
    lng: 73.0425,
  },
  {
    keywords: ['peshawar mor', 'peshawar morr', 'پشاور موڑ', 'پشاور مور'],
    searchHint: 'Peshawar Mor G-9 Islamabad',
    label: 'Peshawar Mor (Srinagar Highway), Islamabad',
    lat: 33.6811,
    lng: 73.0372,
  },
  {
    keywords: ['26 number chungi', 'chungi 26', 'chungi number 26', '26 نمبر چونگی', 'چونگی نمبر 26'],
    searchHint: '26 Number Chungi Islamabad',
    label: '26 Number Chungi, Islamabad',
    lat: 33.6288,
    lng: 72.9395,
  },
  {
    keywords: ['chungi 22', 'chungi number 22', '22 number chungi', '22 نمبر چونگی', 'چونگی نمبر 22'],
    searchHint: 'Chungi No 22 Rawalpindi',
    label: 'Chungi No. 22, Rawalpindi',
    lat: 33.5829,
    lng: 73.0372,
  },
  {
    keywords: ['liaquat bagh', 'لیاقت باغ'],
    searchHint: 'Liaquat Bagh Murree Road Rawalpindi',
    label: 'Liaquat Bagh, Rawalpindi',
    lat: 33.6119,
    lng: 73.0637,
  },
  {
    keywords: ['mareer chowk', 'mareer hassan', 'مریڑ چوک'],
    searchHint: 'Mareer Chowk Rawalpindi',
    label: 'Mareer Chowk, Rawalpindi',
    lat: 33.6008,
    lng: 73.0622,
  },
  {
    keywords: ['waris khan', 'وارث خان'],
    searchHint: 'Waris Khan Murree Road Rawalpindi',
    label: 'Waris Khan, Murree Road, Rawalpindi',
    lat: 33.6227,
    lng: 73.0668,
  },
  {
    keywords: ['golra mor', 'golra morr', 'golra sharif', 'گولڑہ موڑ', 'گولڑہ'],
    searchHint: 'Golra Mor Islamabad',
    label: 'Golra Mor, Islamabad',
    lat: 33.6534,
    lng: 72.9818,
  },
  {
    keywords: ['tarnol', 'ترنول'],
    searchHint: 'Tarnol GT Road Islamabad',
    label: 'Tarnol, Islamabad',
    lat: 33.6478,
    lng: 72.9056,
  },
  {
    keywords: ['sangjani', 'سنگجانی'],
    searchHint: 'Sangjani GT Road Islamabad',
    label: 'Sangjani, Islamabad',
    lat: 33.6667,
    lng: 72.8382,
  },
  {
    keywords: ['taxila', 'ٹیکسلا'],
    searchHint: 'Taxila Rawalpindi',
    label: 'Taxila, Rawalpindi Region',
    lat: 33.7463,
    lng: 72.7897,
  },
  {
    keywords: ['hasanabdal', 'hassan abdal', 'حسن ابدال'],
    searchHint: 'Hasanabdal',
    label: 'Hasanabdal, Rawalpindi / Attock Region',
    lat: 33.8195,
    lng: 72.689,
  },
  {
    keywords: ['rawat', 't chowk', 't-chowk', 'روات', 'ٹی چوک'],
    searchHint: 'Rawat T-Chowk GT Road',
    label: 'Rawat T-Chowk, Islamabad / Rawalpindi',
    lat: 33.5035,
    lng: 73.1925,
  },
  {
    keywords: ['mandra', 'مندرہ'],
    searchHint: 'Mandra GT Road Rawalpindi',
    label: 'Mandra, Rawalpindi Region',
    lat: 33.3688,
    lng: 73.2498,
  },
  {
    keywords: ['gujar khan', 'گوجر خان'],
    searchHint: 'Gujar Khan Rawalpindi',
    label: 'Gujar Khan, Rawalpindi Region',
    lat: 33.2541,
    lng: 73.3045,
  },
  {
    keywords: ['kahuta', 'کہوٹہ'],
    searchHint: 'Kahuta Rawalpindi',
    label: 'Kahuta, Rawalpindi Region',
    lat: 33.5919,
    lng: 73.3894,
  },
  {
    keywords: ['murree', 'مری'],
    searchHint: 'Murree Mall Road',
    label: 'Murree, Rawalpindi Region',
    lat: 33.907,
    lng: 73.3943,
  },
  {
    keywords: ['fateh jang', 'فتح جنگ'],
    searchHint: 'Fateh Jang',
    label: 'Fateh Jang, Islamabad / Attock Region',
    lat: 33.5673,
    lng: 72.6427,
  },
  {
    keywords: ['kalma chowk', 'کلمہ چوک'],
    searchHint: 'Kalma Chowk Lahore',
    label: 'Kalma Chowk, Lahore',
    lat: 31.5035,
    lng: 74.3315,
  },
  {
    keywords: ['badami bagh', 'lari adda lahore', 'بادامی باغ', 'لاری اڈہ لاہور'],
    searchHint: 'Badami Bagh Lari Adda Lahore',
    label: 'Badami Bagh (Lari Adda), Lahore',
    lat: 31.5944,
    lng: 74.3095,
  },
  {
    keywords: ['sohrab goth', 'سہراب گوٹھ'],
    searchHint: 'Sohrab Goth Karachi',
    label: 'Sohrab Goth, Karachi',
    lat: 24.9436,
    lng: 67.0882,
  },
  {
    keywords: ['haji camp', 'حاجی کیمپ'],
    searchHint: 'Haji Camp Adda Peshawar',
    label: 'Haji Camp Adda, Peshawar',
    lat: 34.0068,
    lng: 71.5844,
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

const VOICE_GPS_STORAGE_KEY = 'pr_last_gps_coords';

export function getStoredLastGpsCoords(): { lat: number; lng: number } | null {
  try {
    const raw =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(VOICE_GPS_STORAGE_KEY)) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem(VOICE_GPS_STORAGE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: number; lng?: number };
    if (isValidFiniteCoord(parsed?.lat, parsed?.lng)) {
      return { lat: Number(parsed.lat), lng: Number(parsed.lng) };
    }
  } catch {
    // ignore
  }
  return null;
}

function persistLastGpsCoords(lat: number, lng: number): void {
  if (!isValidFiniteCoord(lat, lng)) return;
  try {
    const payload = JSON.stringify({ lat, lng, ts: Date.now() });
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(VOICE_GPS_STORAGE_KEY, payload);
    if (typeof localStorage !== 'undefined') localStorage.setItem(VOICE_GPS_STORAGE_KEY, payload);
  } catch {
    // ignore
  }
}

export async function getCurrentGpsPosition(
  cachedGps?: { lat: number; lng: number } | null
): Promise<{ lat: number; lng: number } | null> {
  if (cachedGps && isValidFiniteCoord(cachedGps.lat, cachedGps.lng)) {
    persistLastGpsCoords(cachedGps.lat, cachedGps.lng);
    return { lat: cachedGps.lat, lng: cachedGps.lng };
  }
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return getStoredLastGpsCoords();
  }
  return await new Promise<{ lat: number; lng: number } | null>((resolve) => {
    let settled = false;
    const finish = (val: { lat: number; lng: number } | null) => {
      if (settled) return;
      settled = true;
      if (val) persistLastGpsCoords(val.lat, val.lng);
      resolve(val || getStoredLastGpsCoords());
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
  persistLastGpsCoords(lat, lng);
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
      closest = { label: d <= 0.85 ? lm.label : `Near ${lm.label}`, dist: d };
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

const URDU_DIGIT_MAP: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function replaceUrduBoundaryWord(input: string, pattern: string, replacement: string): string {
  const re = new RegExp(`(^|[\\s,/\\-()،۔])(?:${pattern})(?=$|[\\s,/\\-()،۔])`, 'gi');
  return input.replace(re, `$1${replacement}`);
}

export function normalizePakistanPlaceQuery(rawQuery: string): string {
  let s = String(rawQuery || '').trim();
  if (!s) return '';

  // 1. Convert Urdu / Arabic numerals to ASCII digits
  s = s.replace(/[۰-۹٠-٩]/g, (ch) => URDU_DIGIT_MAP[ch] || ch);

  // 2. Convert spoken Urdu & Roman-Urdu number words into digits
  const numberWords: Array<[string, string]> = [
    ['ایک|ون', '1'],
    ['دو|ٹو', '2'],
    ['تین|تھری', '3'],
    ['چار|فور|chaar', '4'],
    ['پانچ|فائیو|paanch', '5'],
    ['چھ|سکس|cheh', '6'],
    ['سات|سیون|saat', '7'],
    ['آٹھ|اٹھ|ایٹ|aath', '8'],
    ['نو|نائن|nau', '9'],
    ['دس|ٹین|das', '10'],
    ['گیارہ|gyarah', '11'],
    ['بارہ|barah', '12'],
    ['تیرہ|terah', '13'],
    ['چودہ|chaudah', '14'],
    ['پندرہ|pandrah', '15'],
    ['سولہ|solah', '16'],
    ['سترہ|satrah', '17'],
  ];
  for (const [pat, num] of numberWords) {
    s = replaceUrduBoundaryWord(s, pat, num);
  }

  // 3. Normalize common Pakistani society / sector / phase terms across Urdu & Roman-Urdu
  s = replaceUrduBoundaryWord(s, 'بحریہ\\s*انکلیو', 'Bahria Enclave');
  s = replaceUrduBoundaryWord(s, 'بحریہ\\s*ٹاؤن|بحریہ\\s*ٹاون|بحریہ', 'Bahria Town');
  s = replaceUrduBoundaryWord(s, 'ڈی\\s*ایچ\\s*اے|ڈیفنس', 'DHA');
  s = replaceUrduBoundaryWord(s, 'چکلالہ\\s*اسکیم|چکلالہ\\s*سکیم', 'Chaklala Scheme');
  s = replaceUrduBoundaryWord(s, 'چکلالہ', 'Chaklala');
  s = replaceUrduBoundaryWord(s, 'فیز|phaiz|phaze', 'Phase');
  // Protect Faizabad Interchange (Islamabad/Rawalpindi) from ever being parsed as "Phase" or confused with Faisalabad
  s = replaceUrduBoundaryWord(s, 'فیض\\s*آباد|فیض\\s*اباد', 'Faizabad');
  s = s.replace(/\bfaiz\s+abad\b/gi, 'Faizabad');
  // Spoken Urdu "فیض" followed by a number (never touch "فیض آباد" / "Faizabad")
  s = s.replace(/(^|[\s,/\-()،۔])فیض\s+(\d+[a-z]?)(?=$|[\s,/\-()،۔])/gi, '$1Phase $2');

  s = replaceUrduBoundaryWord(s, 'سیکٹر|سیکتر', 'Sector');
  s = replaceUrduBoundaryWord(s, 'بلاک', 'Block');
  s = replaceUrduBoundaryWord(s, 'اسٹریٹ|سٹریٹ|گلی', 'Street');
  s = replaceUrduBoundaryWord(s, 'مرکز', 'Markaz');
  s = replaceUrduBoundaryWord(s, 'مارکیٹ', 'Market');
  s = replaceUrduBoundaryWord(s, 'چوک', 'Chowk');
  s = replaceUrduBoundaryWord(s, 'موڑ', 'Morr');
  s = replaceUrduBoundaryWord(s, 'روڈ', 'Road');
  s = replaceUrduBoundaryWord(s, 'ٹاؤن|ٹاون', 'Town');
  s = replaceUrduBoundaryWord(s, 'کالونی', 'Colony');
  s = replaceUrduBoundaryWord(s, 'ہسپتال', 'Hospital');
  s = replaceUrduBoundaryWord(s, 'یونیورسٹی', 'University');
  s = replaceUrduBoundaryWord(s, 'ائیرپورٹ|ایئرپورٹ|ہوائی\\s*اڈہ', 'Airport');
  s = replaceUrduBoundaryWord(s, 'انکلیو', 'Enclave');
  s = replaceUrduBoundaryWord(s, 'اسکیم|سکیم', 'Scheme');

  // Major Pakistani areas, bus stands & cities in Urdu (including Pir Wadhai, Mandi Mor, Burma Town & Ghauri Town)
  s = replaceUrduBoundaryWord(s, 'پیر\\s*ودھائی|پیرودھائی|پیر\\s*ودھائ|peer\\s*wadhai|pirwadhai', 'Pir Wadhai Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'منڈی\\s*موڑ|منڈی\\s*مور', 'Mandi Mor IJP Road');
  s = replaceUrduBoundaryWord(s, 'پشاور\\s*(?:موڑ|مور)', 'Peshawar Mor Islamabad');
  s = replaceUrduBoundaryWord(s, 'پشاور\\s*روڈ', 'Peshawar Road Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'آئی\\s*جے\\s*پی(?:\\s*روڈ)?', 'IJP Road');
  s = replaceUrduBoundaryWord(s, '26\\s*نمبر\\s*چونگی|چونگی\\s*نمبر\\s*26|چھبیس\\s*نمبر\\s*چونگی', '26 Number Chungi Islamabad');
  s = replaceUrduBoundaryWord(s, '22\\s*نمبر\\s*چونگی|چونگی\\s*نمبر\\s*22', 'Chungi No 22 Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'گولڑہ\\s*موڑ|گولڑہ', 'Golra Mor Islamabad');
  s = replaceUrduBoundaryWord(s, 'ترنول', 'Tarnol Islamabad');
  s = replaceUrduBoundaryWord(s, 'سنگجانی', 'Sangjani Islamabad');
  s = replaceUrduBoundaryWord(s, 'لیاقت\\s*باغ', 'Liaquat Bagh Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'مریڑ\\s*چوک', 'Mareer Chowk Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'وارث\\s*خان', 'Waris Khan Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'روات', 'Rawat');
  s = replaceUrduBoundaryWord(s, 'ٹی\\s*چوک', 'T-Chowk Rawat');
  s = replaceUrduBoundaryWord(s, 'مندرہ', 'Mandra Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'گوجر\\s*خان', 'Gujar Khan');
  s = replaceUrduBoundaryWord(s, 'کہوٹہ', 'Kahuta');
  s = replaceUrduBoundaryWord(s, 'حسن\\s*ابدال', 'Hasanabdal');
  s = replaceUrduBoundaryWord(s, 'فتح\\s*جنگ', 'Fateh Jang');
  s = replaceUrduBoundaryWord(s, 'مری', 'Murree');
  s = replaceUrduBoundaryWord(s, 'کلمہ\\s*چوک', 'Kalma Chowk Lahore');
  s = replaceUrduBoundaryWord(s, 'بادامی\\s*باغ', 'Badami Bagh Lahore');
  s = replaceUrduBoundaryWord(s, 'سہراب\\s*گوٹھ', 'Sohrab Goth Karachi');
  s = replaceUrduBoundaryWord(s, 'حاجی\\s*کیمپ', 'Haji Camp Peshawar');
  s = replaceUrduBoundaryWord(s, 'برما\\s*ٹاؤن|برما\\s*ٹاون', 'Burma Town');
  s = replaceUrduBoundaryWord(s, '(?:غوری|گوری|گھوڑی|گھوری)\\s*(?:ٹاؤن|ٹاون)', 'Ghauri Town');
  s = replaceUrduBoundaryWord(s, 'اسلام\\s*آباد|اسلام\\s*اباد', 'Islamabad');
  s = replaceUrduBoundaryWord(s, 'راولپنڈی|پنڈی', 'Rawalpindi');
  s = replaceUrduBoundaryWord(s, 'لاہور', 'Lahore');
  s = replaceUrduBoundaryWord(s, 'کراچی', 'Karachi');
  s = replaceUrduBoundaryWord(s, 'پشاور', 'Peshawar');
  s = replaceUrduBoundaryWord(s, 'ملتان', 'Multan');
  s = replaceUrduBoundaryWord(s, 'فیصل\\s*آباد|فیصل\\s*اباد', 'Faisalabad');
  s = replaceUrduBoundaryWord(s, 'کوئٹہ', 'Quetta');
  s = replaceUrduBoundaryWord(s, 'گوجرانوالہ', 'Gujranwala');
  s = replaceUrduBoundaryWord(s, 'سیالکوٹ', 'Sialkot');
  s = replaceUrduBoundaryWord(s, 'حیدر\\s*آباد|حیدر\\s*اباد', 'Hyderabad');
  s = replaceUrduBoundaryWord(s, 'ایبٹ\\s*آباد|ایبٹ\\s*اباد', 'Abbottabad');
  s = replaceUrduBoundaryWord(s, 'بہاولپور', 'Bahawalpur');
  s = replaceUrduBoundaryWord(s, 'سرگودھا', 'Sargodha');
  s = replaceUrduBoundaryWord(s, 'سکھر', 'Sukkur');
  s = replaceUrduBoundaryWord(s, 'مردان', 'Mardan');
  s = replaceUrduBoundaryWord(s, 'سوات|مینگورہ', 'Swat');
  s = replaceUrduBoundaryWord(s, 'واہ\\s*کینٹ', 'Wah Cantt');
  s = replaceUrduBoundaryWord(s, 'ٹیکسلا', 'Taxila');
  s = replaceUrduBoundaryWord(s, 'میرپور', 'Mirpur');
  s = replaceUrduBoundaryWord(s, 'مظفر\\s*آباد|مظفر\\s*اباد', 'Muzaffarabad');
  s = replaceUrduBoundaryWord(s, 'گلگت', 'Gilgit');
  s = replaceUrduBoundaryWord(s, 'سکردو', 'Skardu');

  // Phonetic Roman-Urdu spelling fixes for Bahria
  s = s.replace(/\b(behria|behrria|bariya|bahriya)\s+enclave\b/gi, 'Bahria Enclave');
  s = s.replace(/\b(behria|behrria|bariya|bahriya)\b/gi, 'Bahria');
  s = s.replace(/\bbahria\s+town\s+town\b/gi, 'Bahria Town');

  // Convert Urdu sector letter + number (e.g. "ایف 10", "جی 14", "آئی 14") -> "F-10", "G-14", "I-14"
  const urduSectorMap: Array<[string, string]> = [
    ['ایف', 'F'],
    ['جی', 'G'],
    ['آئی|ائی', 'I'],
    ['ایچ', 'H'],
    ['ای', 'E'],
    ['ڈی', 'D'],
    ['بی', 'B'],
  ];
  for (const [urLetter, enLetter] of urduSectorMap) {
    const secRe = new RegExp(`(^|[\\s,/\\-()،۔])(?:${urLetter})\\s*[- ]?\\s*(\\d+(?:\\/\\d+)?)`, 'gi');
    s = s.replace(secRe, `$1${enLetter}-$2`);
  }

  // Convert Urdu letter names right after Sector / Block / Phase / Gate (e.g. "Sector ای" -> "Sector E")
  const urduAlphaMap: Array<[string, string]> = [
    ['اے|ے', 'A'],
    ['بی', 'B'],
    ['سی', 'C'],
    ['ڈی', 'D'],
    ['ای', 'E'],
    ['ایف', 'F'],
    ['جی', 'G'],
    ['ایچ', 'H'],
    ['جے', 'J'],
    ['کے', 'K'],
  ];
  for (const [urAlpha, enAlpha] of urduAlphaMap) {
    const alphaRe = new RegExp(`\\b(Sector|Block|Phase|Gate)\\s+(?:${urAlpha})(?=$|[\\s,/\\-()،۔])`, 'gi');
    s = s.replace(alphaRe, `$1 ${enAlpha}`);
  }

  // Urdu slash ("بٹا" / "بٹہ") between numbers, e.g. "G-9 بٹا 4" -> "G-9/4"
  s = s.replace(/(\d+)\s*(?:بٹا|بٹہ|by|slash)\s*(\d+)/gi, '$1/$2');

  // Normalize "Bahria 4" or "Bahria Town 8" -> "Bahria Town Phase 4" / "Bahria Town Phase 8"
  s = s.replace(/\bbahria(?:\s+town)?\s+(\d+)\b/gi, 'Bahria Town Phase $1');
  s = s.replace(/\bbahria\s+phase\s+(\d+)\b/gi, 'Bahria Town Phase $1');
  // Normalize "DHA 5" -> "DHA Phase 5"
  s = s.replace(/\bdha\s+(\d+)\b/gi, 'DHA Phase $1');

  return s.replace(/\s{2,}/g, ' ').trim();
}

export interface PlaceResolveOptions {
  cityLockName?: string | null;
  strictCityLock?: boolean;
}

export async function resolvePakistanPlaceQuery(
  query: string,
  fallbackGps?: { lat: number; lng: number } | null,
  options?: PlaceResolveOptions
): Promise<MapPoint | null> {
  const rawQ = String(query || '').trim();
  if (!rawQ) return null;

  if (isGpsPickupAlias(rawQ)) {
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

  const normalizedQ = normalizePakistanPlaceQuery(rawQ) || rawQ;
  const rawLower = rawQ.toLowerCase();
  const normLower = normalizedQ.toLowerCase();

  const effectiveBias =
    fallbackGps && isInsidePakistanCoords(fallbackGps.lat, fallbackGps.lng)
      ? fallbackGps
      : getStoredLastGpsCoords();

  // Resolve active City Geofence Lock:
  // - If user explicitly named a Pakistani city (e.g. "Lahore", "Peshawar"), switch lock to that city.
  // - Otherwise lock strictly to the user's/driver's home city zone (e.g. 100km Twin Cities for Pindi/Islamabad).
  const {
    zone: lockedZone,
    isExplicitCityInQuery,
    explicitZones,
  } = resolveEffectiveCityLock({
    query: normalizedQ,
    homeCityName: options?.cityLockName,
    gpsCoords: effectiveBias,
    strictCityLock: options?.strictCityLock,
  });

  const coordMatch = normalizedQ.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (isInsidePakistanCoords(lat, lng)) {
      const label = await reverseGeocodeCoordinates(lat, lng);
      return { label, lat, lng };
    }
    return null;
  }

  const isInsidePakistan = (lat: number, lng: number) =>
    isValidFiniteCoord(lat, lng) && isInsidePakistanCoords(lat, lng);

  const isAllowedByCityLock = (lat: number, lng: number): boolean => {
    if (!lockedZone) return true;
    if (explicitZones.length > 1) {
      return explicitZones.some((z) => isPointInsideCityZone(lat, lng, z));
    }
    return isPointInsideCityZone(lat, lng, lockedZone);
  };

  // Detect explicit city names cleanly (compound phrases like "Karachi Company" or "Peshawar Mor" are ignored)
  const detectedZonesForFilter = detectExplicitCityZonesInQuery(normalizedQ);
  const mentionedCities: string[] = [];
  for (const z of detectedZonesForFilter) {
    mentionedCities.push(...z.aliases);
  }
  if (/gilgit|گلگت/i.test(normLower)) mentionedCities.push('gilgit');
  if (/skardu|سکردو/i.test(normLower)) mentionedCities.push('skardu');

  // Extract explicit phase / sector / scheme / sub-location qualifiers so generic landmarks NEVER override them
  const explicitPhaseMatch = normLower.match(/\bphase\s*(\d+[a-z]?)\b/i);
  const explicitPhaseToken = explicitPhaseMatch ? explicitPhaseMatch[1].toLowerCase() : null;
  const explicitSectorMatch = normLower.match(/\b([efghidb])-?(\d+(?:\/\d+)?)\b/i);
  const explicitSectorToken = explicitSectorMatch
    ? `${explicitSectorMatch[1]}-${explicitSectorMatch[2]}`.toLowerCase()
    : null;
  const explicitSchemeMatch = normLower.match(/\bscheme\s*(\d+|i{1,3})\b/i);
  const explicitSchemeToken = explicitSchemeMatch ? explicitSchemeMatch[1].toLowerCase() : null;
  const hasGranularSubQualifier =
    /\b(block\s+[a-z0-9]+|street\s*\d+|st\s*\d+|lane\s*\d+|house\s*\d+|plot\s*\d+|civic\s*center|hospital|plaza|mall|masjid|mosque|school|college|university|gate\s*\d*)\b/i.test(
      normLower
    ) ||
    /\/\d+/.test(normLower) ||
    Boolean(explicitSectorToken && explicitSectorToken.includes('/'));

  // Boundary-aware keyword matching across both normalized and raw query
  const keywordMatchesQuery = (text: string, kwLower: string): boolean => {
    if (/^[a-z0-9\s\-/]+$/i.test(kwLower)) {
      const escaped = kwLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i');
      return re.test(text);
    }
    return text.includes(kwLower);
  };

  let landmarkMatch: (typeof KNOWN_PK_LANDMARKS)[number] | undefined;
  let bestKwLen = 0;
  for (const lm of KNOWN_PK_LANDMARKS) {
    if (!isAllowedByCityLock(lm.lat, lm.lng)) {
      continue;
    }
    const lmTextLower = `${lm.label} ${lm.searchHint}`.toLowerCase();
    if (mentionedCities.length > 0 && !mentionedCities.some((c) => lmTextLower.includes(c))) {
      continue;
    }
    // Never pick a landmark whose phase, sector, or scheme conflicts with what the user explicitly spoke
    if (explicitPhaseToken) {
      const lmPhase = lmTextLower.match(/\bphase\s*(\d+[a-z]?)\b/i)?.[1]?.toLowerCase();
      if (!lmPhase || lmPhase !== explicitPhaseToken) continue;
    }
    if (explicitSectorToken && explicitSectorToken.includes('/')) {
      const lmSector = lmTextLower.match(/\b([efghidb]-?\d+(?:\/\d+)?)\b/i)?.[1]?.toLowerCase();
      if (!lmSector || lmSector !== explicitSectorToken) continue;
    }
    if (explicitSchemeToken) {
      const lmScheme = lmTextLower.match(/\bscheme\s*(\d+|i{1,3})\b/i)?.[1]?.toLowerCase();
      if (!lmScheme || lmScheme !== explicitSchemeToken) continue;
    }
    for (const kw of lm.keywords) {
      const kwLower = kw.toLowerCase();
      if (
        (keywordMatchesQuery(normLower, kwLower) || keywordMatchesQuery(rawLower, kwLower)) &&
        kwLower.length > bestKwLen
      ) {
        bestKwLen = kwLower.length;
        landmarkMatch = lm;
      }
    }
  }

  // Always preserve user's normalized place query so phases/blocks/streets/sub-sectors are NEVER stripped away!
  // When locked inside a city zone and the user did NOT name another city, append the locked city context so search anchors locally.
  const lockedCitySuffix =
    lockedZone && !isExplicitCityInQuery && mentionedCities.length === 0
      ? `, ${lockedZone.primaryQueryCity}, Pakistan`
      : mentionedCities.length === 0 && !/pakistan/i.test(normLower)
      ? ', Pakistan'
      : '';
  const searchQuery =
    landmarkMatch && !hasGranularSubQualifier && normLower.length <= landmarkMatch.searchHint.length + 12
      ? landmarkMatch.searchHint
      : `${normalizedQ}${lockedCitySuffix}`;

  const ROMAN_PHASE_MAP: Record<string, string> = {
    '1': 'i', '2': 'ii', '3': 'iii', '4': 'iv', '5': 'v', '6': 'vi', '7': 'vii', '8': 'viii',
  };

  const matchesExplicitQualifiers = (candidateLabel: string): boolean => {
    const lbl = candidateLabel.toLowerCase();
    if (explicitPhaseToken) {
      const roman = ROMAN_PHASE_MAP[explicitPhaseToken];
      const phasePattern = roman ? `(?:${explicitPhaseToken}|${roman})` : explicitPhaseToken;
      const hasPhase = new RegExp(`\\bphase[\\s-]*${phasePattern}\\b`, 'i').test(lbl);
      const hasAnyOtherPhase = /\bphase[\s-]*(\d+[a-z]?|i{1,3}|iv|vi{0,3})\b/i.test(lbl);
      if (hasAnyOtherPhase && !hasPhase) return false;
      if (!hasPhase && /\bbahria|dha\b/i.test(normLower)) return false;
    }
    if (explicitSectorToken) {
      const bareSector = explicitSectorToken.replace('-', '');
      const hasSector = lbl.includes(explicitSectorToken) || lbl.replace(/[-\s]/g, '').includes(bareSector);
      if (!hasSector) return false;
    }
    return true;
  };

  try {
    const baseUrl = getApiBaseUrl();
    const biasAnchor = lockedZone
      ? { lat: lockedZone.centerLat, lng: lockedZone.centerLng }
      : effectiveBias;
    const biasParams =
      biasAnchor && isInsidePakistan(biasAnchor.lat, biasAnchor.lng)
        ? `&lat=${biasAnchor.lat}&lng=${biasAnchor.lng}`
        : '';
    const lockParams = lockedZone
      ? `&lockCity=${encodeURIComponent(lockedZone.id)}&lockLat=${lockedZone.centerLat}&lockLng=${lockedZone.centerLng}&lockRadiusKm=${lockedZone.radiusKm}`
      : '';
    const res = await fetch(
      `${baseUrl}/api/map/search?q=${encodeURIComponent(searchQuery)}${biasParams}${lockParams}`,
      { signal: AbortSignal.timeout(7500) }
    );
    if (res.ok) {
      const json = (await res.json()) as { results?: Array<{ label: string; lat: number; lng: number }> };
      const rawResults = Array.isArray(json?.results) ? json.results : [];
      const results = rawResults.filter(
        (r) => isInsidePakistan(r.lat, r.lng) && isAllowedByCityLock(r.lat, r.lng)
      );
      if (results.length > 0) {
        let candidates = results;
        if (mentionedCities.length > 0) {
          const cityFiltered = candidates.filter((r) =>
            mentionedCities.some((c) => String(r.label || '').toLowerCase().includes(c))
          );
          if (cityFiltered.length > 0) candidates = cityFiltered;
        }
        const qualifierMatched = candidates.filter((r) => matchesExplicitQualifiers(String(r.label || '')));
        if (qualifierMatched.length > 0) {
          candidates = qualifierMatched;
        } else if (
          landmarkMatch &&
          isAllowedByCityLock(landmarkMatch.lat, landmarkMatch.lng) &&
          (explicitPhaseToken || explicitSectorToken || explicitSchemeToken)
        ) {
          // Map search returned wrong phase/sector (e.g. Phase 7 instead of Phase 4): trust verified exact landmarkMatch
          return { label: landmarkMatch.label, lat: landmarkMatch.lat, lng: landmarkMatch.lng };
        }

        let best = candidates[0];
        const sortAnchor =
          effectiveBias && isAllowedByCityLock(effectiveBias.lat, effectiveBias.lng)
            ? effectiveBias
            : lockedZone
            ? { lat: lockedZone.centerLat, lng: lockedZone.centerLng }
            : null;
        if (sortAnchor && candidates.length > 1) {
          const sorted = [...candidates].sort(
            (a, b) =>
              haversineDistanceKm(sortAnchor.lat, sortAnchor.lng, a.lat, a.lng) -
              haversineDistanceKm(sortAnchor.lat, sortAnchor.lng, b.lat, b.lng)
          );
          best = sorted[0];
        }
        if (best && isInsidePakistan(best.lat, best.lng) && isAllowedByCityLock(best.lat, best.lng)) {
          const resolvedLabel = String(best.label).split(',').slice(0, 4).join(',').trim();
          return {
            label: resolvedLabel || landmarkMatch?.label || normalizedQ,
            lat: best.lat,
            lng: best.lng,
          };
        }
      }
    }
  } catch {
    // Fallback to verified exact dictionary entry below
  }

  if (landmarkMatch && isAllowedByCityLock(landmarkMatch.lat, landmarkMatch.lng)) {
    return { label: landmarkMatch.label, lat: landmarkMatch.lat, lng: landmarkMatch.lng };
  }

  return null;
}

export async function resolvePickupPoint(
  pickupQuery: string | undefined,
  cachedGps?: { lat: number; lng: number } | null,
  onGpsResolved?: (pt: { lat: number; lng: number }) => void,
  options?: PlaceResolveOptions
): Promise<MapPoint | null> {
  const raw = String(pickupQuery || '').trim();
  if (isGpsPickupAlias(raw)) {
    const gps = await getCurrentGpsPosition(cachedGps);
    if (!gps) return null;
    onGpsResolved?.(gps);
    const label = await reverseGeocodeCoordinates(gps.lat, gps.lng);
    return { label, lat: gps.lat, lng: gps.lng };
  }
  return await resolvePakistanPlaceQuery(raw, cachedGps, options);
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
  if (pref.includes('coaster') || pref.includes('bus') || pref.includes('کوسٹر')) {
    return findBy(['coaster']) || fleet[0];
  }
  if (pref.includes('van') || pref.includes('hiace') || pref.includes('apv') || pref.includes('every') || pref.includes('وین') || pref.includes('ہائی ایس')) {
    if (pref.includes('15')) return findBy(['van-15', '15']) || findBy(['van']) || fleet[0];
    if (pref.includes('12')) return findBy(['van-12', '12']) || findBy(['van']) || fleet[0];
    return findBy(['van-7', 'van-12', 'van-15', 'van']) || fleet[0];
  }
  if (pref.includes('suv') || pref.includes('fortuner') || pref.includes('prado') || pref.includes('4x4')) {
    return findBy(['suv', '4x4']) || findBy(['premium', 'sedan']) || fleet[0];
  }
  if (pref.includes('premium') || pref.includes('corolla') || pref.includes('civic') || pref.includes('grande') || pref.includes('پریمیم')) {
    return findBy(['premium']) || findBy(['sedan']) || fleet[0];
  }
  if (
    pref.includes('comfort-plus') ||
    pref.includes('comfort_plus') ||
    pref.includes('comfort plus') ||
    pref.includes('yaris') ||
    pref.includes('city') ||
    pref.includes('alsvin') ||
    pref.includes('کمفرٹ پلس')
  ) {
    return findBy(['comfort-plus', 'comfort plus']) || findBy(['comfort']) || fleet[0];
  }
  if (pref.includes('sedan') || pref.includes('سیڈان')) {
    return findBy(['comfort-plus', 'sedan', 'premium']) || fleet[0];
  }
  if (
    pref.includes('comfort') ||
    pref.includes('swift') ||
    pref.includes('vitz') ||
    pref.includes('passo') ||
    pref.includes('aqua') ||
    pref.includes('کمفرٹ')
  ) {
    return findBy(['comfort']) || fleet[0];
  }
  if (
    pref.includes('mini') ||
    pref.includes('go') ||
    pref.includes('economy') ||
    pref.includes('alto') ||
    pref.includes('mehran') ||
    pref.includes('mira') ||
    pref.includes('wagonr') ||
    pref.includes('cultus') ||
    pref.includes('اکانومی') ||
    pref.includes('منی')
  ) {
    return findBy(['economy']) || fleet[0];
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
}): {
  distanceKm: number;
  durationMin: number;
  farePkr: number;
  ratePerKmPkr: number;
  rawFarePkr: number;
  minFloorApplied: boolean;
  minFloorPkr: number;
} {
  const straight = haversineDistanceKm(
    params.pickup.lat,
    params.pickup.lng,
    params.dropoff.lat,
    params.dropoff.lng
  );
  const distanceKm =
    typeof params.distanceKmOverride === 'number' && params.distanceKmOverride > 0
      ? Math.max(1, Math.round(params.distanceKmOverride * 10) / 10)
      : Math.max(1, Math.round(straight * 1.25 * 10) / 10);
  const durationMin =
    typeof params.durationMinOverride === 'number' && params.durationMinOverride > 0
      ? Math.max(3, Math.round(params.durationMinOverride))
      : Math.max(4, Math.round(distanceKm * 1.8));

  if (params.bookingMode === 'go_now') {
    const rate = getGoNowRatePerKm(params.fleet, distanceKm);
    const minFloorPkr = getGoNowMinFareFloor(params.fleet);
    const farePkr = calculateGoNowEstimate(params.fleet, distanceKm);
    const rawFarePkr = farePkr;
    return {
      distanceKm,
      durationMin,
      farePkr,
      ratePerKmPkr: rate,
      rawFarePkr,
      minFloorApplied: rawFarePkr < minFloorPkr,
      minFloorPkr,
    };
  }

  const monthlyCalc = calculateMonthlyScheduleFare({
    vehicle: params.fleet,
    distanceKm,
    serviceType: params.serviceType,
    returnJourney: params.returnJourney,
    packageDays: params.packageDays,
    seatsRequested: params.seatsRequested,
    customMinLocks: params.config?.uiControls?.monthlyPickDropMinLocks,
  });
  return {
    distanceKm,
    durationMin,
    farePkr: monthlyCalc.totalPrice,
    ratePerKmPkr: monthlyCalc.ratePerKm,
    rawFarePkr: monthlyCalc.rawTotalPrice,
    minFloorApplied: monthlyCalc.minFloorApplied,
    minFloorPkr: monthlyCalc.minFloorPkr,
  };
}
