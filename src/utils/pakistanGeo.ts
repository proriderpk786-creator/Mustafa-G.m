export const PAKISTAN_BOUNDS = {
  minLat: 23.5,
  maxLat: 37.3,
  minLng: 60.8,
  maxLng: 77.6,
} as const;

export interface PakistanCityZone {
  id: string;
  label: string;
  primaryQueryCity: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  aliases: string[];
  /** Terms matched only when checking explicit user query text (e.g. "Lahore", "لاہور") */
  queryPatterns: RegExp[];
}

export const PAKISTAN_CITY_ZONES: PakistanCityZone[] = [
  {
    id: 'islamabad_rawalpindi',
    label: 'Islamabad / Rawalpindi (Twin Cities)',
    primaryQueryCity: 'Islamabad Rawalpindi',
    centerLat: 33.635,
    centerLng: 73.055,
    radiusKm: 100,
    aliases: ['islamabad', 'rawalpindi', 'isb', 'rwp', 'pindi', 'twin cities', 'wah cantt', 'taxila', 'rawat', 'murree', 'gujar khan', 'attock', 'fateh jang', 'hasanabdal'],
    queryPatterns: [
      /\b(?:islamabad|isb|rawalpindi|pindi|rwp|twin\s*cities|wah\s*cantt|taxila|rawat|mandra|gujar\s*khan|hasanabdal|hassan\s*abdal|fateh\s*jang|murree|kahuta|kallar\s*syedan|attock)\b/i,
      /(?:اسلام\s*آباد|اسلام\s*اباد|راولپنڈی|پنڈی|واہ\s*کینٹ|ٹیکسلا|روات|مندرہ|گوجر\s*خان|حسن\s*ابدال|فتح\s*جنگ|مری|کہوٹہ|کلر\s*سیداں|اٹک)/i,
    ],
  },
  {
    id: 'lahore',
    label: 'Lahore',
    primaryQueryCity: 'Lahore',
    centerLat: 31.5204,
    centerLng: 74.3587,
    radiusKm: 65,
    aliases: ['lahore', 'lhr', 'raiwind', 'muridke', 'sheikhupura', 'kasur'],
    queryPatterns: [
      /\b(?:lahore|lhr|raiwind|muridke|kala\s*shah\s*kaku|sheikhupura|kasur)\b/i,
      /(?:لاہور|رائے\s*ونڈ|مریدکے|شیخوپورہ|قصور)/i,
    ],
  },
  {
    id: 'karachi',
    label: 'Karachi',
    primaryQueryCity: 'Karachi',
    centerLat: 24.89,
    centerLng: 67.08,
    radiusKm: 80,
    aliases: ['karachi', 'khi', 'malir', 'korangi', 'landhi', 'hub'],
    queryPatterns: [
      /\b(?:karachi|khi)\b/i,
      /کراچی/i,
    ],
  },
  {
    id: 'peshawar',
    label: 'Peshawar',
    primaryQueryCity: 'Peshawar',
    centerLat: 34.0151,
    centerLng: 71.5249,
    radiusKm: 65,
    aliases: ['peshawar', 'psh', 'hayatabad', 'charsadda', 'nowshera'],
    queryPatterns: [
      /\b(?:peshawar|psh|charsadda|nowshera)\b/i,
      /(?:پشاور|چارسدہ|نوشہرہ)/i,
    ],
  },
  {
    id: 'faisalabad',
    label: 'Faisalabad',
    primaryQueryCity: 'Faisalabad',
    centerLat: 31.4504,
    centerLng: 73.135,
    radiusKm: 70,
    aliases: ['faisalabad', 'fsd', 'lyallpur', 'jaranwala', 'chiniot'],
    queryPatterns: [
      /\b(?:faisalabad|fsd|lyallpur|jaranwala|chiniot)\b/i,
      /(?:فیصل\s*آباد|فیصل\s*اباد|جڑانوالہ|چنیوٹ)/i,
    ],
  },
  {
    id: 'multan',
    label: 'Multan',
    primaryQueryCity: 'Multan',
    centerLat: 30.1575,
    centerLng: 71.5249,
    radiusKm: 75,
    aliases: ['multan', 'mux', 'muzaffargarh', 'shujabad', 'khanewal'],
    queryPatterns: [
      /\b(?:multan|mux|muzaffargarh|shujabad|khanewal)\b/i,
      /(?:ملتان|مظفرگڑھ|شجاع\s*آباد|خانیوال)/i,
    ],
  },
  {
    id: 'gujranwala',
    label: 'Gujranwala',
    primaryQueryCity: 'Gujranwala',
    centerLat: 32.1877,
    centerLng: 74.1945,
    radiusKm: 55,
    aliases: ['gujranwala', 'grw', 'kamoke', 'wazirabad'],
    queryPatterns: [
      /\b(?:gujranwala|grw|kamoke|wazirabad)\b/i,
      /(?:گوجرانوالہ|کامونکی|وزیرآباد)/i,
    ],
  },
  {
    id: 'sialkot',
    label: 'Sialkot',
    primaryQueryCity: 'Sialkot',
    centerLat: 32.4945,
    centerLng: 74.5229,
    radiusKm: 50,
    aliases: ['sialkot', 'skt', 'daska', 'sambrial'],
    queryPatterns: [
      /\b(?:sialkot|skt|daska|sambrial)\b/i,
      /(?:سیالکوٹ|ڈسکہ|سمبڑیال)/i,
    ],
  },
  {
    id: 'hyderabad',
    label: 'Hyderabad',
    primaryQueryCity: 'Hyderabad',
    centerLat: 25.396,
    centerLng: 68.3578,
    radiusKm: 65,
    aliases: ['hyderabad', 'hdd', 'jamshoro', 'kotri'],
    queryPatterns: [
      /\b(?:hyderabad|hdd|jamshoro|kotri)\b/i,
      /(?:حیدر\s*آباد|حیدر\s*اباد|جامشورو|کوٹری)/i,
    ],
  },
  {
    id: 'quetta',
    label: 'Quetta',
    primaryQueryCity: 'Quetta',
    centerLat: 30.1798,
    centerLng: 66.975,
    radiusKm: 75,
    aliases: ['quetta', 'uet'],
    queryPatterns: [
      /\b(?:quetta)\b/i,
      /کوئٹہ/i,
    ],
  },
  {
    id: 'abbottabad',
    label: 'Abbottabad',
    primaryQueryCity: 'Abbottabad',
    centerLat: 34.1688,
    centerLng: 73.2215,
    radiusKm: 55,
    aliases: ['abbottabad', 'haripur', 'mansehra', 'havelian'],
    queryPatterns: [
      /\b(?:abbottabad|haripur|mansehra|havelian)\b/i,
      /(?:ایبٹ\s*آباد|ایبٹ\s*اباد|ہری\s*پور|مانسہرہ|حویلیاں)/i,
    ],
  },
  {
    id: 'bahawalpur',
    label: 'Bahawalpur',
    primaryQueryCity: 'Bahawalpur',
    centerLat: 29.3956,
    centerLng: 71.6836,
    radiusKm: 70,
    aliases: ['bahawalpur'],
    queryPatterns: [/\bbahawalpur\b/i, /بہاولپور/i],
  },
  {
    id: 'sargodha',
    label: 'Sargodha',
    primaryQueryCity: 'Sargodha',
    centerLat: 32.074,
    centerLng: 72.6861,
    radiusKm: 65,
    aliases: ['sargodha'],
    queryPatterns: [/\bsargodha\b/i, /سرگودھا/i],
  },
  {
    id: 'sukkur',
    label: 'Sukkur',
    primaryQueryCity: 'Sukkur',
    centerLat: 27.7052,
    centerLng: 68.8574,
    radiusKm: 65,
    aliases: ['sukkur', 'rohri'],
    queryPatterns: [/\b(?:sukkur|rohri)\b/i, /(?:سکھر|روہڑی)/i],
  },
  {
    id: 'mardan',
    label: 'Mardan',
    primaryQueryCity: 'Mardan',
    centerLat: 34.1986,
    centerLng: 72.0404,
    radiusKm: 50,
    aliases: ['mardan'],
    queryPatterns: [/\bmardan\b/i, /مردان/i],
  },
  {
    id: 'swat',
    label: 'Swat / Mingora',
    primaryQueryCity: 'Mingora Swat',
    centerLat: 34.7717,
    centerLng: 72.36,
    radiusKm: 65,
    aliases: ['swat', 'mingora'],
    queryPatterns: [/\b(?:swat|mingora)\b/i, /(?:سوات|مینگورہ)/i],
  },
  {
    id: 'jhelum',
    label: 'Jhelum',
    primaryQueryCity: 'Jhelum',
    centerLat: 32.9425,
    centerLng: 73.7257,
    radiusKm: 50,
    aliases: ['jhelum'],
    queryPatterns: [/\bjhelum\b/i, /جہلم/i],
  },
  {
    id: 'mirpur',
    label: 'Mirpur AJK',
    primaryQueryCity: 'Mirpur Azad Kashmir',
    centerLat: 33.148,
    centerLng: 73.7537,
    radiusKm: 50,
    aliases: ['mirpur'],
    queryPatterns: [/\bmirpur\b/i, /میرپور/i],
  },
  {
    id: 'muzaffarabad',
    label: 'Muzaffarabad',
    primaryQueryCity: 'Muzaffarabad',
    centerLat: 34.3553,
    centerLng: 73.4769,
    radiusKm: 55,
    aliases: ['muzaffarabad'],
    queryPatterns: [/\bmuzaffarabad\b/i, /(?:مظفر\s*آباد|مظفر\s*اباد)/i],
  },
  {
    id: 'gujrat',
    label: 'Gujrat',
    primaryQueryCity: 'Gujrat',
    centerLat: 32.5731,
    centerLng: 74.1005,
    radiusKm: 45,
    aliases: ['gujrat'],
    queryPatterns: [/\bgujrat\b/i, /گجرات/i],
  },
  {
    id: 'sahiwal',
    label: 'Sahiwal',
    primaryQueryCity: 'Sahiwal',
    centerLat: 30.6682,
    centerLng: 73.1114,
    radiusKm: 55,
    aliases: ['sahiwal'],
    queryPatterns: [/\bsahiwal\b/i, /ساہیوال/i],
  },
  {
    id: 'okara',
    label: 'Okara',
    primaryQueryCity: 'Okara',
    centerLat: 30.809,
    centerLng: 73.4508,
    radiusKm: 50,
    aliases: ['okara'],
    queryPatterns: [/\bokara\b/i, /اوکاڑہ/i],
  },
];

export function isInsidePakistanCoords(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= PAKISTAN_BOUNDS.minLat &&
    nLat <= PAKISTAN_BOUNDS.maxLat &&
    nLng >= PAKISTAN_BOUNDS.minLng &&
    nLng <= PAKISTAN_BOUNDS.maxLng
  );
}

export function isValidPakistanMapPoint(
  point: { lat?: unknown; lng?: unknown } | null | undefined
): boolean {
  if (!point) return false;
  return isInsidePakistanCoords(point.lat, point.lng);
}

export function geoHaversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findCityZoneByName(cityName?: string | null): PakistanCityZone | null {
  const clean = String(cityName || '').trim().toLowerCase();
  if (!clean) return null;
  for (const z of PAKISTAN_CITY_ZONES) {
    if (z.id === clean) return z;
  }
  for (const z of PAKISTAN_CITY_ZONES) {
    if (z.aliases.some((a) => clean.includes(a)) || z.queryPatterns.some((re) => re.test(clean))) {
      return z;
    }
  }
  return null;
}

/**
 * Strip local road/market names that include another city's name (e.g., "Karachi Company" in Islamabad,
 * "Peshawar Mor" / "Peshawar Road" in Rawalpindi, "Multan Road" in Lahore) before detecting explicit city overrides.
 */
function stripLocalCityCompoundPhrases(rawQuery: string): string {
  return String(rawQuery || '')
    .replace(/\bkarachi\s*company\b/gi, 'G-9 Markaz')
    .replace(/کراچی\s*کمپنی/g, 'G-9 Markaz')
    .replace(/\bpeshawar\s*(?:road|rd|mor|morr|chowk|pul)\b/gi, 'local_road')
    .replace(/پشاور\s*(?:روڈ|موڑ|مور|چوک)/g, 'local_road')
    .replace(/\bmultan\s*(?:road|rd|chungi|chowk)\b/gi, 'local_road')
    .replace(/ملتان\s*(?:روڈ|چونگی|چوک)/g, 'local_road')
    .replace(/\bfaisal\s*(?:mosque|masjid|avenue|town)\b/gi, 'local_landmark')
    .replace(/فیصل\s*(?:مسجد|ایونیو|ٹاؤن)/g, 'local_landmark')
    .replace(/\bhyderabad\s*(?:colony|town)\b/gi, 'local_colony')
    .replace(/حیدر\s*آباد\s*(?:کالونی|ٹاؤن)/g, 'local_colony')
    .replace(/\bsargodha\s*road\b/gi, 'local_road');
}

export function detectExplicitCityZonesInQuery(rawQuery: string): PakistanCityZone[] {
  const scrubbed = stripLocalCityCompoundPhrases(rawQuery);
  if (!scrubbed.trim()) return [];
  const matched: PakistanCityZone[] = [];
  for (const zone of PAKISTAN_CITY_ZONES) {
    if (zone.queryPatterns.some((re) => re.test(scrubbed))) {
      matched.push(zone);
    }
  }
  return matched;
}

export function findCityZoneForCoords(lat: unknown, lng: unknown): PakistanCityZone | null {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!isInsidePakistanCoords(nLat, nLng)) return null;
  let bestZone: PakistanCityZone | null = null;
  let bestDist = Infinity;
  for (const zone of PAKISTAN_CITY_ZONES) {
    const d = geoHaversineDistanceKm(nLat, nLng, zone.centerLat, zone.centerLng);
    if (d <= zone.radiusKm && d < bestDist) {
      bestDist = d;
      bestZone = zone;
    }
  }
  return bestZone;
}

export function isPointInsideCityZone(
  lat: unknown,
  lng: unknown,
  zone: PakistanCityZone
): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!isInsidePakistanCoords(nLat, nLng)) return false;
  return geoHaversineDistanceKm(nLat, nLng, zone.centerLat, zone.centerLng) <= zone.radiusKm;
}

export function getCityZoneBoundingBox(zone: PakistanCityZone): {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
} {
  const latDelta = zone.radiusKm / 111.0;
  const lngDelta = zone.radiusKm / (111.0 * Math.max(0.5, Math.cos((zone.centerLat * Math.PI) / 180)));
  return {
    minLat: Math.max(PAKISTAN_BOUNDS.minLat, Number((zone.centerLat - latDelta).toFixed(5))),
    maxLat: Math.min(PAKISTAN_BOUNDS.maxLat, Number((zone.centerLat + latDelta).toFixed(5))),
    minLng: Math.max(PAKISTAN_BOUNDS.minLng, Number((zone.centerLng - lngDelta).toFixed(5))),
    maxLng: Math.min(PAKISTAN_BOUNDS.maxLng, Number((zone.centerLng + lngDelta).toFixed(5))),
  };
}

export function resolveEffectiveCityLock(params: {
  query?: string | null;
  homeCityName?: string | null;
  gpsCoords?: { lat: number; lng: number } | null;
  strictCityLock?: boolean;
}): {
  zone: PakistanCityZone | null;
  isExplicitCityInQuery: boolean;
  explicitZones: PakistanCityZone[];
} {
  const explicitZones = detectExplicitCityZonesInQuery(String(params.query || ''));
  if (explicitZones.length > 0) {
    return {
      zone: explicitZones[0],
      isExplicitCityInQuery: true,
      explicitZones,
    };
  }
  const byName = findCityZoneByName(params.homeCityName);
  const byGps =
    params.gpsCoords && isInsidePakistanCoords(params.gpsCoords.lat, params.gpsCoords.lng)
      ? findCityZoneForCoords(params.gpsCoords.lat, params.gpsCoords.lng)
      : null;
  const resolved = byName || byGps || null;
  return {
    zone: params.strictCityLock === false ? null : resolved,
    isExplicitCityInQuery: false,
    explicitZones: [],
  };
}
