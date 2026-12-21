import { normalizePakistanPlaceQuery } from './voiceAgentActions';

export interface PakistanSignalNode {
  id: string;
  name: string;
  urduName: string;
  city: string;
  lat: number;
  lng: number;
  phaseOffset: number;
}

export interface PakistanAreaLabelNode {
  id: string;
  en: string;
  ur: string;
  city: string;
  lat: number;
  lng: number;
  priority: 1 | 2 | 3;
}

export interface PakistanArterialCorridor {
  id: string;
  name: string;
  city: string;
  baseCongestion: 0 | 1 | 2;
  coords: Array<[number, number]>;
}

export function sanitizePakistanAreaLabel(raw: string): string {
  return String(raw || '')
    .replace(/گھوڑی\s*ٹا[ؤو]ن/g, 'غوری ٹاؤن')
    .replace(/گھوری\s*ٹا[ؤو]ن/g, 'غوری ٹاؤن')
    .replace(/گوری\s*ٹا[ؤو]ن/g, 'غوری ٹاؤن')
    .replace(/\bghori\s*town\b/gi, 'Ghauri Town')
    .replace(/\bghouri\s*town\b/gi, 'Ghauri Town')
    .trim();
}

export const PAKISTAN_TRAFFIC_SIGNALS: PakistanSignalNode[] = [
  // Islamabad & Twin Cities
  { id: 'sig-isb-zero', name: 'Zero Point Chowk', urduName: 'زیرو پوائنٹ چوک', city: 'Islamabad', lat: 33.6881, lng: 73.0586, phaseOffset: 0 },
  { id: 'sig-isb-faizabad', name: 'Faizabad Interchange', urduName: 'فیض آباد چوک', city: 'Islamabad', lat: 33.6650, lng: 73.0870, phaseOffset: 2 },
  { id: 'sig-isb-bluearea', name: 'Blue Area / D-Chowk Signal', urduName: 'بلیو ایریا سگنل', city: 'Islamabad', lat: 33.7116, lng: 73.0551, phaseOffset: 1 },
  { id: 'sig-isb-f10', name: 'F-10 Markaz Signal', urduName: 'ایف-10 سگنل', city: 'Islamabad', lat: 33.6967, lng: 73.0114, phaseOffset: 3 },
  { id: 'sig-isb-g9', name: 'Karachi Co. / G-9 Signal', urduName: 'جی-9 کراچی کمپنی', city: 'Islamabad', lat: 33.6897, lng: 73.0338, phaseOffset: 4 },
  { id: 'sig-isb-serena', name: 'Serena / Kashmir Chowk', urduName: 'کشمیر چوک', city: 'Islamabad', lat: 33.7186, lng: 73.1036, phaseOffset: 1 },
  { id: 'sig-isb-khanna', name: 'Khanna Pul Signal', urduName: 'کھنہ پل سگنل', city: 'Islamabad', lat: 33.6358, lng: 73.1128, phaseOffset: 2 },
  { id: 'sig-isb-burma', name: 'Burma Town / Lehtrar Chowk', urduName: 'برما ٹاؤن چوک', city: 'Islamabad', lat: 33.6316, lng: 73.1445, phaseOffset: 0 },
  { id: 'sig-isb-ghauri', name: 'Ghauri Town / Korang Signal', urduName: 'غوری ٹاؤن سگنل', city: 'Islamabad', lat: 33.6212, lng: 73.1246, phaseOffset: 3 },
  { id: 'sig-isb-pwd', name: 'PWD / Expressway Signal', urduName: 'پی ڈبلیو ڈی سگنل', city: 'Islamabad', lat: 33.5754, lng: 73.1415, phaseOffset: 4 },
  // Rawalpindi
  { id: 'sig-rwp-chandni', name: 'Chandni Chowk Signal', urduName: 'چاندنی چوک', city: 'Rawalpindi', lat: 33.6317, lng: 73.0695, phaseOffset: 2 },
  { id: 'sig-rwp-6th', name: '6th Road Chowk', urduName: 'سکس روڈ چوک', city: 'Rawalpindi', lat: 33.6421, lng: 73.0772, phaseOffset: 1 },
  { id: 'sig-rwp-committee', name: 'Committee Chowk Signal', urduName: 'کمیٹی چوک', city: 'Rawalpindi', lat: 33.6064, lng: 73.0598, phaseOffset: 0 },
  { id: 'sig-rwp-saddar', name: 'Saddar GPO / Mall Signal', urduName: 'صدر جی پی او سگنل', city: 'Rawalpindi', lat: 33.5975, lng: 73.0528, phaseOffset: 3 },
  { id: 'sig-rwp-kutchery', name: 'Kutchery Chowk Signal', urduName: 'کچہری چوک', city: 'Rawalpindi', lat: 33.5887, lng: 73.0685, phaseOffset: 4 },
  { id: 'sig-rwp-chaklala', name: 'Chaklala Scheme III Signal', urduName: 'چکلالہ اسکیم 3', city: 'Rawalpindi', lat: 33.5923, lng: 73.0894, phaseOffset: 2 },
  // Lahore
  { id: 'sig-lhr-kalma', name: 'Kalma Chowk Signal', urduName: 'کلمہ چوک', city: 'Lahore', lat: 31.5037, lng: 74.3316, phaseOffset: 1 },
  { id: 'sig-lhr-liberty', name: 'Liberty Chowk Signal', urduName: 'لبرٹی چوک', city: 'Lahore', lat: 31.5112, lng: 74.3422, phaseOffset: 2 },
  { id: 'sig-lhr-thokar', name: 'Thokar Niaz Baig Chowk', urduName: 'ٹھوکر نیاز بیگ', city: 'Lahore', lat: 31.4728, lng: 74.2422, phaseOffset: 3 },
  { id: 'sig-lhr-mall', name: 'Mall Road GPO Signal', urduName: 'مال روڈ سگنل', city: 'Lahore', lat: 31.5637, lng: 74.3168, phaseOffset: 0 },
  { id: 'sig-lhr-shahdara', name: 'Shahdara Chowk', urduName: 'شاہدرہ چوک', city: 'Lahore', lat: 31.6177, lng: 74.2942, phaseOffset: 4 },
  { id: 'sig-lhr-allahhoo', name: 'Allah Hoo Chowk', urduName: 'اللہ ہو چوک', city: 'Lahore', lat: 31.4694, lng: 74.2878, phaseOffset: 2 },
  // Karachi
  { id: 'sig-khi-teentalwar', name: 'Teen Talwar Clifton Signal', urduName: 'تین تلوار سگنل', city: 'Karachi', lat: 24.8318, lng: 67.0329, phaseOffset: 0 },
  { id: 'sig-khi-nursery', name: 'Nursery / Shahrah-e-Faisal', urduName: 'نرسری سگنل', city: 'Karachi', lat: 24.8632, lng: 67.0604, phaseOffset: 2 },
  { id: 'sig-khi-gulshan', name: 'Gulshan Chowrangi Signal', urduName: 'گلشن چورنگی', city: 'Karachi', lat: 24.9189, lng: 67.0972, phaseOffset: 1 },
  { id: 'sig-khi-hasan', name: 'Hasan Square Signal', urduName: 'حسن اسکوائر', city: 'Karachi', lat: 24.8955, lng: 67.0748, phaseOffset: 3 },
  { id: 'sig-khi-empress', name: 'Saddar Empress Signal', urduName: 'صدر ایمپریس سگنل', city: 'Karachi', lat: 24.8617, lng: 67.0286, phaseOffset: 4 },
  { id: 'sig-khi-sohrab', name: 'Sohrab Goth Chowk', urduName: 'سہراب گوٹھ', city: 'Karachi', lat: 24.9482, lng: 67.0872, phaseOffset: 1 },
  // Peshawar
  { id: 'sig-pew-uni', name: 'University Town Chowk', urduName: 'یونیورسٹی ٹاؤن چوک', city: 'Peshawar', lat: 33.9985, lng: 71.4912, phaseOffset: 2 },
  { id: 'sig-pew-saddar', name: 'Saddar Aman Chowk', urduName: 'صدر امن چوک', city: 'Peshawar', lat: 34.0012, lng: 71.5453, phaseOffset: 0 },
  { id: 'sig-pew-hayatabad', name: 'Hayatabad Bagh-e-Naran', urduName: 'حیات آباد سگنل', city: 'Peshawar', lat: 33.9806, lng: 71.4547, phaseOffset: 3 },
  // Multan / Faisalabad / Quetta
  { id: 'sig-mux-kumhar', name: 'Kumharanwala Chowk', urduName: 'کمہاراں والا چوک', city: 'Multan', lat: 30.1815, lng: 71.4832, phaseOffset: 1 },
  { id: 'sig-mux-chungi9', name: 'Chungi No. 9 Signal', urduName: 'چنگی نمبر 9', city: 'Multan', lat: 30.2072, lng: 71.4578, phaseOffset: 4 },
  { id: 'sig-fsd-clock', name: 'Ghanta Ghar Chowk', urduName: 'گھنٹہ گھر چوک', city: 'Faisalabad', lat: 31.4181, lng: 73.0791, phaseOffset: 0 },
  { id: 'sig-fsd-abdullahpur', name: 'Abdullahpur Chowk', urduName: 'عبداللہ پور چوک', city: 'Faisalabad', lat: 31.4192, lng: 73.1045, phaseOffset: 2 },
  { id: 'sig-uet-bacha', name: 'Bacha Khan Chowk', urduName: 'باچا خان چوک', city: 'Quetta', lat: 30.1972, lng: 67.0114, phaseOffset: 1 },
];

export const PAKISTAN_EXPRESS_AREA_LABELS: PakistanAreaLabelNode[] = [
  // Islamabad — explicit Burma Town & Ghauri Town precision
  { id: 'ar-burma', en: 'Burma Town', ur: 'برما ٹاؤن', city: 'Islamabad', lat: 33.6312, lng: 73.1495, priority: 1 },
  { id: 'ar-ghauri', en: 'Ghauri Town', ur: 'غوری ٹاؤن', city: 'Islamabad', lat: 33.6185, lng: 73.1330, priority: 1 },
  { id: 'ar-ghauri1', en: 'Ghauri Town Ph 1', ur: 'غوری ٹاؤن 1', city: 'Islamabad', lat: 33.6205, lng: 73.1215, priority: 2 },
  { id: 'ar-khanna', en: 'Khanna Dak', ur: 'کھنہ ڈاک', city: 'Islamabad', lat: 33.6355, lng: 73.1205, priority: 2 },
  { id: 'ar-tarlai', en: 'Tarlai Kalan', ur: 'ترلائی کلاں', city: 'Islamabad', lat: 33.6421, lng: 73.1388, priority: 2 },
  { id: 'ar-shakrial', en: 'Shakrial', ur: 'شکریال', city: 'Rawalpindi', lat: 33.6312, lng: 73.1018, priority: 2 },
  { id: 'ar-gulberg-isb', en: 'Gulberg Greens', ur: 'گلبرگ گرینز', city: 'Islamabad', lat: 33.6063, lng: 73.1628, priority: 1 },
  { id: 'ar-faizabad', en: 'Faizabad', ur: 'فیض آباد', city: 'Islamabad', lat: 33.6649, lng: 73.0870, priority: 1 },
  { id: 'ar-bluearea', en: 'Blue Area', ur: 'بلیو ایریا', city: 'Islamabad', lat: 33.7077, lng: 73.0501, priority: 1 },
  { id: 'ar-f6', en: 'F-6 Markaz', ur: 'ایف-6', city: 'Islamabad', lat: 33.7294, lng: 73.0761, priority: 2 },
  { id: 'ar-f7', en: 'F-7 Markaz', ur: 'ایف-7', city: 'Islamabad', lat: 33.7215, lng: 73.0569, priority: 2 },
  { id: 'ar-f10', en: 'F-10 Markaz', ur: 'ایف-10', city: 'Islamabad', lat: 33.6967, lng: 73.0114, priority: 1 },
  { id: 'ar-g9', en: 'G-9 Markaz', ur: 'جی-9', city: 'Islamabad', lat: 33.6897, lng: 73.0338, priority: 1 },
  { id: 'ar-g11', en: 'G-11 Markaz', ur: 'جی-11', city: 'Islamabad', lat: 33.6695, lng: 72.9992, priority: 2 },
  { id: 'ar-i8', en: 'I-8 Markaz', ur: 'آئی-8', city: 'Islamabad', lat: 33.6685, lng: 73.0748, priority: 1 },
  { id: 'ar-bharakahu', en: 'Bhara Kahu', ur: 'بارہ کہو', city: 'Islamabad', lat: 33.7437, lng: 73.1757, priority: 2 },
  { id: 'ar-pwd', en: 'PWD Society', ur: 'پی ڈبلیو ڈی', city: 'Islamabad', lat: 33.5707, lng: 73.1449, priority: 1 },
  { id: 'ar-dha2-isb', en: 'DHA Phase 2', ur: 'ڈی ایچ اے 2', city: 'Islamabad', lat: 33.5276, lng: 73.1538, priority: 2 },
  // Rawalpindi
  { id: 'ar-saddar-rwp', en: 'Saddar', ur: 'صدر راولپنڈی', city: 'Rawalpindi', lat: 33.5975, lng: 73.0528, priority: 1 },
  { id: 'ar-satellitetown', en: 'Satellite Town', ur: 'سیٹلائٹ ٹاؤن', city: 'Rawalpindi', lat: 33.6384, lng: 73.0715, priority: 1 },
  { id: 'ar-chaklala', en: 'Chaklala III', ur: 'چکلالہ 3', city: 'Rawalpindi', lat: 33.5923, lng: 73.0894, priority: 2 },
  { id: 'ar-bahria-rwp', en: 'Bahria Town', ur: 'بحریہ ٹاؤن', city: 'Rawalpindi', lat: 33.5469, lng: 73.1205, priority: 1 },
  // Lahore
  { id: 'ar-gulberg-lhr', en: 'Gulberg III', ur: 'گلبرگ لاہور', city: 'Lahore', lat: 31.5112, lng: 74.3422, priority: 1 },
  { id: 'ar-dha-lhr', en: 'DHA Lahore', ur: 'ڈی ایچ اے لاہور', city: 'Lahore', lat: 31.4718, lng: 74.4063, priority: 1 },
  { id: 'ar-johar-lhr', en: 'Johar Town', ur: 'جوہر ٹاؤن', city: 'Lahore', lat: 31.4697, lng: 74.2728, priority: 1 },
  { id: 'ar-model-lhr', en: 'Model Town', ur: 'ماڈل ٹاؤن', city: 'Lahore', lat: 31.4839, lng: 74.3257, priority: 2 },
  { id: 'ar-bahria-lhr', en: 'Bahria Town LHR', ur: 'بحریہ ٹاؤن', city: 'Lahore', lat: 31.3688, lng: 74.1818, priority: 2 },
  // Karachi
  { id: 'ar-clifton', en: 'Clifton', ur: 'کلفٹن', city: 'Karachi', lat: 24.8138, lng: 67.0299, priority: 1 },
  { id: 'ar-dha-khi', en: 'DHA Karachi', ur: 'ڈی ایچ اے کراچی', city: 'Karachi', lat: 24.8045, lng: 67.0588, priority: 1 },
  { id: 'ar-gulshan', en: 'Gulshan-e-Iqbal', ur: 'گلشن اقبال', city: 'Karachi', lat: 24.9204, lng: 67.0906, priority: 1 },
  { id: 'ar-pechs', en: 'PECHS', ur: 'پی ای سی ایچ ایس', city: 'Karachi', lat: 24.8719, lng: 67.0596, priority: 2 },
  { id: 'ar-nazimabad', en: 'North Nazimabad', ur: 'نارتھ ناظم آباد', city: 'Karachi', lat: 24.9372, lng: 67.0422, priority: 2 },
  // Peshawar / Multan / Faisalabad / Quetta
  { id: 'ar-hayatabad', en: 'Hayatabad', ur: 'حیات آباد', city: 'Peshawar', lat: 33.9765, lng: 71.4452, priority: 1 },
  { id: 'ar-unitown', en: 'University Town', ur: 'یونیورسٹی ٹاؤن', city: 'Peshawar', lat: 33.9985, lng: 71.4912, priority: 1 },
  { id: 'ar-cantt-mux', en: 'Multan Cantt', ur: 'ملتان کینٹ', city: 'Multan', lat: 30.1965, lng: 71.4485, priority: 1 },
  { id: 'ar-dground', en: 'D-Ground', ur: 'ڈی گراؤنڈ', city: 'Faisalabad', lat: 31.4102, lng: 73.1066, priority: 1 },
  { id: 'ar-cantt-qta', en: 'Quetta Cantt', ur: 'کوئٹہ کینٹ', city: 'Quetta', lat: 30.1995, lng: 67.0221, priority: 1 },
];

export const PAKISTAN_ARTERIAL_CORRIDORS: PakistanArterialCorridor[] = [
  {
    id: 'cor-isb-exp',
    name: 'Islamabad Expressway',
    city: 'Islamabad',
    baseCongestion: 1,
    coords: [
      [33.6881, 73.0586],
      [33.6650, 73.0870],
      [33.6358, 73.1128],
      [33.6063, 73.1338],
      [33.5754, 73.1415],
    ],
  },
  {
    id: 'cor-lehtrar-burma',
    name: 'Lehtrar Rd · Khanna → Burma Town',
    city: 'Islamabad',
    baseCongestion: 1,
    coords: [
      [33.6358, 73.1128],
      [33.6345, 73.1285],
      [33.6316, 73.1445],
      [33.6312, 73.1560],
    ],
  },
  {
    id: 'cor-ghauri-korang',
    name: 'Korang Rd · Ghauri Town',
    city: 'Islamabad',
    baseCongestion: 2,
    coords: [
      [33.6355, 73.1205],
      [33.6212, 73.1246],
      [33.6185, 73.1330],
    ],
  },
  {
    id: 'cor-isb-jinnah',
    name: 'Jinnah Avenue · Blue Area',
    city: 'Islamabad',
    baseCongestion: 0,
    coords: [
      [33.7192, 73.0772],
      [33.7116, 73.0551],
      [33.7024, 73.0382],
      [33.6967, 73.0114],
    ],
  },
  {
    id: 'cor-rwp-murree',
    name: 'Murree Road · Faizabad → Saddar',
    city: 'Rawalpindi',
    baseCongestion: 2,
    coords: [
      [33.6650, 73.0870],
      [33.6421, 73.0772],
      [33.6317, 73.0695],
      [33.6064, 73.0598],
      [33.5975, 73.0528],
    ],
  },
  {
    id: 'cor-lhr-canal',
    name: 'Canal Bank Road · Lahore',
    city: 'Lahore',
    baseCongestion: 1,
    coords: [
      [31.5382, 74.3642],
      [31.5194, 74.3358],
      [31.5037, 74.3316],
      [31.4841, 74.2945],
      [31.4728, 74.2422],
    ],
  },
  {
    id: 'cor-khi-faisal',
    name: 'Shahrah-e-Faisal · Karachi',
    city: 'Karachi',
    baseCongestion: 2,
    coords: [
      [24.8536, 67.0322],
      [24.8632, 67.0604],
      [24.8721, 67.0894],
      [24.8886, 67.1312],
    ],
  },
];

function getPakistanHour(): number {
  const now = new Date();
  const utcHour = now.getUTCHours();
  return (utcHour + 5) % 24;
}

export function isPakistanPeakTrafficHour(): boolean {
  const h = getPakistanHour();
  return (h >= 8 && h <= 10) || (h >= 13 && h <= 15) || (h >= 17 && h <= 21);
}

export function estimateSignalLightState(
  phaseOffset: number,
  tickStep: number,
  demandLevel?: number
): 'green' | 'amber' | 'red' {
  const cycle = (tickStep + phaseOffset) % 6;
  if (demandLevel && demandLevel >= 65 && cycle === 3) return 'red';
  if (cycle === 0 || cycle === 1 || cycle === 2) return 'green';
  if (cycle === 3) return 'amber';
  return 'red';
}

export function computeTrafficColorForSegment(
  lat: number,
  lng: number,
  index: number,
  hotspots: Array<{ lat: number; lng: number; demandScore?: number; demandLevel?: string }> = []
): { color: string; level: 'smooth' | 'moderate' | 'heavy' } {
  const peak = isPakistanPeakTrafficHour();
  for (const hs of hotspots) {
    if (!Number.isFinite(hs.lat) || !Number.isFinite(hs.lng)) continue;
    const distApproxKm = Math.hypot((lat - hs.lat) * 111, (lng - hs.lng) * 92);
    if (distApproxKm <= 1.25 && (hs.demandLevel === 'high' || Number(hs.demandScore || 0) >= 65)) {
      return { color: '#EF4444', level: 'heavy' };
    }
    if (distApproxKm <= 1.5 && (hs.demandLevel === 'medium' || Number(hs.demandScore || 0) >= 42)) {
      return { color: '#F59E0B', level: 'moderate' };
    }
  }
  const slot = Math.abs(Math.round(lat * 1000) + Math.round(lng * 1000) + index) % 7;
  if (peak && slot === 0) return { color: '#EF4444', level: 'heavy' };
  if ((peak && slot <= 2) || slot === 1) return { color: '#F59E0B', level: 'moderate' };
  return { color: '#10B981', level: 'smooth' };
}

export interface OverpassLocalMapData {
  signals: PakistanSignalNode[];
  areas: PakistanAreaLabelNode[];
}

const overpassMemoryCache = new Map<string, { ts: number; data: OverpassLocalMapData }>();
const OVERPASS_CACHE_TTL_MS = 10 * 60 * 1000;

export async function fetchNearbyOverpassTrafficAndAreas(
  lat: number,
  lng: number
): Promise<OverpassLocalMapData> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { signals: [], areas: [] };
  }
  const gridKey = `${(Math.round(lat * 16) / 16).toFixed(3)},${(Math.round(lng * 16) / 16).toFixed(3)}`;
  const cached = overpassMemoryCache.get(gridKey);
  if (cached && Date.now() - cached.ts < OVERPASS_CACHE_TTL_MS) {
    return cached.data;
  }

  const radiusMeters = 3200;
  const query = `[out:json][timeout:4];(node["highway"="traffic_signals"](around:${radiusMeters},${lat.toFixed(4)},${lng.toFixed(4)});node["place"~"suburb|neighbourhood|quarter"](around:${radiusMeters + 1600},${lat.toFixed(4)},${lng.toFixed(4)}););out body 28;`;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3200);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return { signals: [], areas: [] };
    }
    const json = (await res.json()) as { elements?: any[] };
    const signals: PakistanSignalNode[] = [];
    const areas: PakistanAreaLabelNode[] = [];

    for (const el of json?.elements || []) {
      const eLat = Number(el?.lat);
      const eLng = Number(el?.lon);
      if (!Number.isFinite(eLat) || !Number.isFinite(eLng)) continue;
      const tags = el?.tags || {};
      if (tags.highway === 'traffic_signals') {
        const rawName = sanitizePakistanAreaLabel(tags['name:en'] || tags.name || 'Traffic Signal');
        const urName = sanitizePakistanAreaLabel(tags['name:ur'] || 'ٹریفک سگنل');
        signals.push({
          id: `osm-sig-${el.id}`,
          name: rawName,
          urduName: urName,
          city: '',
          lat: eLat,
          lng: eLng,
          phaseOffset: Number(el.id || 0) % 6,
        });
      } else if (tags.place && (tags.name || tags['name:en'])) {
        const en = sanitizePakistanAreaLabel(tags['name:en'] || tags.name || '');
        const ur = sanitizePakistanAreaLabel(tags['name:ur'] || '');
        if (!en || en.length > 26) continue;
        areas.push({
          id: `osm-area-${el.id}`,
          en,
          ur: ur && ur !== en ? ur : '',
          city: '',
          lat: eLat,
          lng: eLng,
          priority: tags.place === 'suburb' ? 1 : 2,
        });
      }
    }

    const result: OverpassLocalMapData = {
      signals: signals.slice(0, 14),
      areas: areas.slice(0, 14),
    };
    overpassMemoryCache.set(gridKey, { ts: Date.now(), data: result });
    return result;
  } catch {
    return { signals: [], areas: [] };
  }
}

export interface ExpressVoicePickupDropoffParse {
  pickupQuery: string | null;
  dropoffQuery: string | null;
  normalizedTranscript: string;
}

function cleanSpokenPlaceSegment(segment: string): string {
  let s = String(segment || '')
    .replace(/[۔،؟?!.]+/g, ' ')
    .replace(/\b(jana hai|jaana hai|chalna hai|chalo|book karo|karo|ride|please|plz|mujhe|mjhe|hum ko)\b/gi, ' ')
    .replace(/(?:جانا\s*ہے|چلنا\s*ہے|چلو|بک\s*کرو|بک\s*کریں|برائے\s*مہربانی|مجھے|پلیز|رائیڈ|تک|پر)/g, ' ')
    .replace(/^(?:from|pickup|pick up|pick|at|to|drop off|dropoff|drop|پک\s*اپ|منزل|ڈراپ\s*آف)\s*[:\-]?\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  s = sanitizePakistanAreaLabel(s);
  return normalizePakistanPlaceQuery(s) || s;
}

export function parseExpressVoicePickupDropoff(rawTranscript: string): ExpressVoicePickupDropoffParse {
  const cleanedRaw = sanitizePakistanAreaLabel(String(rawTranscript || '').trim());
  const normalizedTranscript = normalizePakistanPlaceQuery(cleanedRaw) || cleanedRaw;
  if (!cleanedRaw) {
    return { pickupQuery: null, dropoffQuery: null, normalizedTranscript: '' };
  }

  // Pattern 1: Explicit English pickup + dropoff keywords: "pickup X drop(off) Y"
  const explicitKeyMatch = cleanedRaw.match(
    /(?:pickup|pick\s*up|پک\s*اپ)\s+(.+?)\s+(?:drop\s*off|dropoff|drop|منزل|ڈراپ\s*آف|to)\s+(.+)$/i
  );
  if (explicitKeyMatch) {
    const p = cleanSpokenPlaceSegment(explicitKeyMatch[1]);
    const d = cleanSpokenPlaceSegment(explicitKeyMatch[2]);
    if (p && d) {
      return { pickupQuery: p, dropoffQuery: d, normalizedTranscript };
    }
  }

  // Pattern 2: "from X to Y"
  const fromToMatch = cleanedRaw.match(/^(?:from\s+)?(.+?)\s+\bto\b\s+(.+)$/i);
  if (fromToMatch) {
    const p = cleanSpokenPlaceSegment(fromToMatch[1]);
    const d = cleanSpokenPlaceSegment(fromToMatch[2]);
    if (p && d) {
      return { pickupQuery: p, dropoffQuery: d, normalizedTranscript };
    }
  }

  // Pattern 3: Urdu / Roman-Urdu "X سے Y" / "X se Y" / "X تا Y"
  const urduSeMatch = cleanedRaw.match(/^(.+?)\s+(?:سے|تا|se)\s+(.+)$/i);
  if (urduSeMatch) {
    const p = cleanSpokenPlaceSegment(urduSeMatch[1]);
    const d = cleanSpokenPlaceSegment(urduSeMatch[2]);
    if (p && d) {
      return { pickupQuery: p, dropoffQuery: d, normalizedTranscript };
    }
  }

  // Single destination spoken (e.g. "Blue Area", "برما ٹاؤن جانا ہے")
  const singleDest = cleanSpokenPlaceSegment(cleanedRaw);
  return {
    pickupQuery: null,
    dropoffQuery: singleDest || normalizedTranscript,
    normalizedTranscript,
  };
}
