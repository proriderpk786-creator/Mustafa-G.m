import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Clock, Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import type { Language, MapPoint } from '../types';
import { apiRequest, isExpressBackendKnownOffline } from '../utils/api';
import {
  isGoogleClientMapsBlocked,
  isGoogleMapsEnabled,
  isLikelyGoogleBillingOrAuthError,
  markGoogleClientMapsBlocked,
} from '../utils/mapsConfig';
import {
  getCityZoneBoundingBox,
  isInsidePakistanCoords,
  isPointInsideCityZone,
  resolveEffectiveCityLock,
  type PakistanCityZone,
} from '../utils/pakistanGeo';
import { normalizePakistanPlaceQuery } from '../utils/voiceAgentActions';
import { VoiceTranscribeButton } from './VoiceTranscribeButton';

export interface RecentPlaceOption {
  id: string;
  label: string;
  lat: number;
  lng: number;
  subLabel?: string;
  badge?: string;
}

interface LocationAutocompleteProps {
  label?: string;
  placeholder: string;
  value: MapPoint | null;
  onSelect: (pt: MapPoint | null) => void;
  onUserPick?: (pt: MapPoint) => void;
  onRequestMapPick?: () => void;
  pinColor?: 'green' | 'red';
  disabled?: boolean;
  compactBar?: boolean;
  largeBold?: boolean;
  hideInlineMapPick?: boolean;
  recentPlaces?: RecentPlaceOption[];
  recentHeaderLabel?: string;
  onFocusChange?: (focused: boolean) => void;
  dropdownMaxHeightPx?: number;
  searchBarLg?: boolean;
  clearResetsValue?: boolean;
  lang?: Language;
  voiceSearchQuery?: string | null;
  dropdownDirection?: 'down' | 'up';
  hideVoiceButton?: boolean;
  cityLockName?: string | null;
  strictCityLock?: boolean;
}

interface SearchOption {
  id: string;
  label: string;
  lat?: number;
  lng?: number;
  subLabel?: string;
  badge?: string;
  isHistory?: boolean;
  suggestion?: google.maps.places.AutocompleteSuggestion;
}

const reverseGeocodeInFlight = new Map<string, Promise<string>>();
const reverseGeocodeCache = new Map<string, { label: string; ts: number }>();

const LAST_GPS_STORAGE_KEY = 'pr_last_gps_coords';

export function readStoredLastGps(): { lat: number; lng: number } | null {
  try {
    const raw =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(LAST_GPS_STORAGE_KEY)) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem(LAST_GPS_STORAGE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: number; lng?: number };
    const lat = Number(parsed?.lat);
    const lng = Number(parsed?.lng);
    if (isInsidePakistanCoords(lat, lng)) {
      return { lat, lng };
    }
  } catch {
    // ignore
  }
  return null;
}

export function writeStoredLastGps(lat: number, lng: number): void {
  if (!isInsidePakistanCoords(lat, lng)) return;
  try {
    const payload = JSON.stringify({ lat, lng, ts: Date.now() });
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(LAST_GPS_STORAGE_KEY, payload);
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_GPS_STORAGE_KEY, payload);
  } catch {
    // ignore
  }
}

const PAKISTAN_LOCAL_AREAS: Array<{ label: string; lat: number; lng: number; maxKm: number }> = [
  { label: 'Blue Area / Jinnah Avenue, Islamabad', lat: 33.7077, lng: 73.0485, maxKm: 3.0 },
  { label: 'Sector F-6 Markaz, Islamabad', lat: 33.7294, lng: 73.0751, maxKm: 2.4 },
  { label: 'Sector F-7 Markaz, Islamabad', lat: 33.7215, lng: 73.0566, maxKm: 2.3 },
  { label: 'Sector F-8 Markaz, Islamabad', lat: 33.7115, lng: 73.0414, maxKm: 2.4 },
  { label: 'Sector F-10 Markaz, Islamabad', lat: 33.6968, lng: 73.0125, maxKm: 2.5 },
  { label: 'Sector F-11 Markaz, Islamabad', lat: 33.6838, lng: 72.9892, maxKm: 2.6 },
  { label: 'Sector E-11, Islamabad', lat: 33.7014, lng: 72.9766, maxKm: 3.0 },
  { label: 'Sector D-12 Markaz, Islamabad', lat: 33.7031, lng: 72.9482, maxKm: 3.6 },
  { label: 'Sector G-6 / Aabpara, Islamabad', lat: 33.7165, lng: 73.0894, maxKm: 2.4 },
  { label: 'Sector G-7, Islamabad', lat: 33.7019, lng: 73.0652, maxKm: 2.3 },
  { label: 'Sector G-8 / PIMS, Islamabad', lat: 33.7056, lng: 73.0558, maxKm: 2.3 },
  { label: 'Sector G-9 Markaz, Islamabad', lat: 33.6892, lng: 73.0355, maxKm: 2.4 },
  { label: 'Sector G-10 Markaz, Islamabad', lat: 33.6795, lng: 73.0155, maxKm: 2.4 },
  { label: 'Sector G-11 Markaz, Islamabad', lat: 33.6682, lng: 72.9968, maxKm: 2.5 },
  { label: 'Sector G-13, Islamabad', lat: 33.6531, lng: 72.9612, maxKm: 3.0 },
  { label: 'Sector H-8 / Zero Point, Islamabad', lat: 33.6876, lng: 73.0659, maxKm: 2.4 },
  { label: 'Sector I-8 Markaz, Islamabad', lat: 33.6685, lng: 73.0748, maxKm: 2.4 },
  { label: 'Sector I-9, Islamabad', lat: 33.6598, lng: 73.0544, maxKm: 2.4 },
  { label: 'Sector I-10 Markaz, Islamabad', lat: 33.6494, lng: 73.0366, maxKm: 2.5 },
  { label: 'Faizabad Interchange, Islamabad', lat: 33.6649, lng: 73.0870, maxKm: 2.4 },
  // Precise Zone 4 / Lehtrar Road / Expressway & Rawalpindi Murree Road corridors
  { label: 'Burma Town, Islamabad', lat: 33.6347, lng: 73.1335, maxKm: 1.35 },
  { label: 'Burma Bridge / Lehtrar Road, Islamabad', lat: 33.6318, lng: 73.1245, maxKm: 0.95 },
  { label: 'Khanna Link Road, Islamabad', lat: 33.6295, lng: 73.1275, maxKm: 0.9 },
  { label: 'Tarlai Kalan, Islamabad', lat: 33.6421, lng: 73.1388, maxKm: 1.35 },
  { label: 'Ali Pur Farash, Islamabad', lat: 33.6438, lng: 73.1535, maxKm: 1.6 },
  { label: 'Chatha Bakhtawar, Islamabad', lat: 33.6585, lng: 73.1415, maxKm: 1.8 },
  { label: 'Park View City, Islamabad', lat: 33.7118, lng: 73.2185, maxKm: 3.5 },
  { label: 'Khanna Dak, Islamabad', lat: 33.6355, lng: 73.1205, maxKm: 1.15 },
  { label: 'Zia Masjid, Islamabad', lat: 33.6305, lng: 73.1275, maxKm: 0.95 },
  { label: 'Raja Town, Islamabad', lat: 33.6322, lng: 73.1088, maxKm: 1.0 },
  { label: 'Shakrial, Islamabad / Rawalpindi', lat: 33.6275, lng: 73.1112, maxKm: 1.2 },
  { label: 'Sohan, Islamabad', lat: 33.6448, lng: 73.0955, maxKm: 1.6 },
  { label: 'Dhoke Kala Khan, Rawalpindi', lat: 33.6382, lng: 73.0985, maxKm: 1.3 },
  { label: 'Dhoke Paracha, Rawalpindi', lat: 33.6428, lng: 73.0858, maxKm: 1.25 },
  { label: 'Shamsabad, Rawalpindi', lat: 33.6485, lng: 73.0802, maxKm: 1.45 },
  { label: 'Allama Iqbal Park / Double Road, Rawalpindi', lat: 33.6512, lng: 73.0762, maxKm: 1.15 },
  { label: 'Rehmanabad / Murree Road, Rawalpindi', lat: 33.6385, lng: 73.0748, maxKm: 1.3 },
  { label: '6th Road, Rawalpindi', lat: 33.6426, lng: 73.0744, maxKm: 1.15 },
  { label: 'Chandni Chowk, Rawalpindi', lat: 33.6292, lng: 73.0718, maxKm: 1.35 },
  { label: 'Commercial Market, Rawalpindi', lat: 33.6358, lng: 73.0695, maxKm: 1.3 },
  { label: 'Benazir Bhutto Hospital, Rawalpindi', lat: 33.6258, lng: 73.0728, maxKm: 1.2 },
  { label: 'Committee Chowk, Rawalpindi', lat: 33.6075, lng: 73.0588, maxKm: 1.8 },
  { label: 'Gangal, Islamabad', lat: 33.6192, lng: 73.1125, maxKm: 1.1 },
  { label: 'Fazaiya Colony, Islamabad', lat: 33.6145, lng: 73.1180, maxKm: 1.15 },
  { label: 'Ghauri Town Phase 1, Islamabad', lat: 33.6205, lng: 73.1215, maxKm: 1.05 },
  { label: 'Ghauri Town, Islamabad', lat: 33.6185, lng: 73.1330, maxKm: 1.15 },
  { label: 'Ghauri Town Phase 4 & 5, Islamabad', lat: 33.6118, lng: 73.1275, maxKm: 1.45 },
  { label: 'Khanna Pul, Islamabad', lat: 33.6338, lng: 73.1045, maxKm: 1.5 },
  { label: 'Koral Chowk, Islamabad', lat: 33.6062, lng: 73.1242, maxKm: 2.2 },
  { label: 'Gulberg Greens, Islamabad', lat: 33.6058, lng: 73.1642, maxKm: 4.2 },
  { label: 'Chak Shahzad, Islamabad', lat: 33.6625, lng: 73.1495, maxKm: 3.8 },
  { label: 'Bani Gala, Islamabad', lat: 33.7132, lng: 73.1538, maxKm: 4.0 },
  { label: 'Tramri Chowk, Islamabad', lat: 33.6502, lng: 73.1755, maxKm: 3.6 },
  { label: 'PWD Housing Society, Islamabad', lat: 33.5683, lng: 73.1449, maxKm: 2.6 },
  { label: 'Korang Town, Islamabad', lat: 33.5635, lng: 73.1325, maxKm: 2.5 },
  { label: 'Soan Garden, Islamabad', lat: 33.5502, lng: 73.1525, maxKm: 3.0 },
  { label: 'DHA Phase 2, Islamabad', lat: 33.5284, lng: 73.1582, maxKm: 4.2 },
  { label: 'Islamabad International Airport', lat: 33.5602, lng: 72.8526, maxKm: 6.5 },
  { label: 'Satellite Town, Rawalpindi', lat: 33.6368, lng: 73.0685, maxKm: 2.6 },
  { label: 'Saddar / Murree Road, Rawalpindi', lat: 33.5973, lng: 73.0479, maxKm: 2.6 },
  { label: 'Chaklala Scheme III, Rawalpindi', lat: 33.5882, lng: 73.0825, maxKm: 3.2 },
  { label: 'Bahria Town Phase 1, Rawalpindi', lat: 33.5674, lng: 73.1292, maxKm: 2.5 },
  { label: 'Bahria Town Phase 2, Rawalpindi', lat: 33.5625, lng: 73.1332, maxKm: 2.5 },
  { label: 'Bahria Town Phase 3, Rawalpindi', lat: 33.5592, lng: 73.1295, maxKm: 2.5 },
  { label: 'Bahria Town Phase 4, Rawalpindi', lat: 33.5565, lng: 73.1225, maxKm: 3.0 },
  { label: 'Bahria Town Phase 5, Rawalpindi', lat: 33.5515, lng: 73.1165, maxKm: 2.8 },
  { label: 'Bahria Town Phase 6, Rawalpindi', lat: 33.5468, lng: 73.1112, maxKm: 2.8 },
  { label: 'Bahria Town Phase 7, Rawalpindi', lat: 33.5245, lng: 73.0972, maxKm: 3.5 },
  { label: 'Bahria Town Phase 8, Rawalpindi', lat: 33.4892, lng: 73.0885, maxKm: 5.5 },
  { label: 'Bahria Enclave, Islamabad', lat: 33.6889, lng: 73.2145, maxKm: 4.0 },
  { label: 'DHA Phase 1, Islamabad', lat: 33.5256, lng: 73.1035, maxKm: 3.2 },
  { label: 'DHA Phase 5, Islamabad', lat: 33.5168, lng: 73.1872, maxKm: 3.8 },
  { label: 'Giga Mall, DHA Phase 2, Islamabad', lat: 33.5218, lng: 73.1566, maxKm: 1.5 },
  { label: 'Centaurus Mall, F-8, Islamabad', lat: 33.7077, lng: 73.0501, maxKm: 1.5 },
  { label: 'PIMS Hospital, G-8, Islamabad', lat: 33.7024, lng: 73.0528, maxKm: 1.5 },
  { label: 'Shifa International Hospital, H-8, Islamabad', lat: 33.6754, lng: 73.0672, maxKm: 1.5 },
  { label: 'B-17 Multi Gardens, Islamabad', lat: 33.6848, lng: 72.8254, maxKm: 3.8 },
  // Lahore
  { label: 'Gulberg III / MM Alam Road, Lahore', lat: 31.5098, lng: 74.3491, maxKm: 4.8 },
  { label: 'DHA Phase 5 / Cantt, Lahore', lat: 31.4712, lng: 74.3825, maxKm: 6.5 },
  { label: 'Johar Town, Lahore', lat: 31.4697, lng: 74.2728, maxKm: 5.0 },
  { label: 'Model Town, Lahore', lat: 31.4805, lng: 74.3239, maxKm: 4.5 },
  { label: 'Wapda Town, Lahore', lat: 31.4309, lng: 74.2654, maxKm: 4.5 },
  { label: 'Bahria Town, Lahore', lat: 31.3679, lng: 74.1815, maxKm: 6.0 },
  { label: 'Allama Iqbal International Airport, Lahore', lat: 31.5216, lng: 74.4036, maxKm: 5.5 },
  // Karachi
  { label: 'Clifton / Defence, Karachi', lat: 24.8138, lng: 67.0299, maxKm: 6.5 },
  { label: 'Shahrah-e-Faisal / PECHS, Karachi', lat: 24.8668, lng: 67.0725, maxKm: 6.5 },
  { label: 'Gulshan-e-Iqbal, Karachi', lat: 24.918, lng: 67.0971, maxKm: 6.0 },
  { label: 'Gulistan-e-Johar, Karachi', lat: 24.9204, lng: 67.1344, maxKm: 6.5 },
  { label: 'North Nazimabad, Karachi', lat: 24.9372, lng: 67.0422, maxKm: 6.5 },
  { label: 'Jinnah International Airport, Karachi', lat: 24.9065, lng: 67.1607, maxKm: 7.5 },
  // Peshawar, Multan, Faisalabad, Quetta & All Major Pakistani Cities
  { label: 'Hayatabad, Peshawar', lat: 33.9912, lng: 71.4488, maxKm: 6.0 },
  { label: 'University Road / Saddar, Peshawar', lat: 34.0083, lng: 71.5055, maxKm: 7.5 },
  { label: 'Cantt / Bosan Road, Multan', lat: 30.1978, lng: 71.4697, maxKm: 10.0 },
  { label: 'D Ground / Peoples Colony, Faisalabad', lat: 31.4108, lng: 73.1072, maxKm: 10.0 },
  { label: 'Jinnah Road / Cantt, Quetta', lat: 30.1841, lng: 67.0014, maxKm: 12.0 },
  { label: 'Satellite Town / GT Road, Gujranwala', lat: 32.1617, lng: 74.1883, maxKm: 10.0 },
  { label: 'Cantt / Paris Road, Sialkot', lat: 32.4972, lng: 74.5361, maxKm: 10.0 },
  { label: 'Latifabad / Qasimabad, Hyderabad', lat: 25.3792, lng: 68.3683, maxKm: 11.0 },
  { label: 'Mansehra Road / Supply, Abbottabad', lat: 34.1688, lng: 73.2215, maxKm: 9.0 },
  { label: 'Model Town / University Chowk, Bahawalpur', lat: 29.3956, lng: 71.6836, maxKm: 10.0 },
  { label: 'Satellite Town / University Road, Sargodha', lat: 32.074, lng: 72.6861, maxKm: 10.0 },
  { label: 'Barrage Road / Military Road, Sukkur', lat: 27.7052, lng: 68.8574, maxKm: 10.0 },
  { label: 'Wah Cantt / Taxila', lat: 33.766, lng: 72.7511, maxKm: 8.5 },
  { label: 'Pir Wadhai (General Bus Stand), Rawalpindi', lat: 33.6331, lng: 73.0309, maxKm: 2.0 },
  { label: 'Mandi Mor, IJP Road, Islamabad / Rawalpindi', lat: 33.6384, lng: 73.0168, maxKm: 2.0 },
  { label: 'Peshawar Mor (Srinagar Highway), Islamabad', lat: 33.6811, lng: 73.0372, maxKm: 2.0 },
  { label: '26 Number Chungi, Islamabad', lat: 33.6288, lng: 72.9395, maxKm: 2.5 },
  { label: 'Golra Mor, Islamabad', lat: 33.6534, lng: 72.9818, maxKm: 2.2 },
  { label: 'Tarnol, Islamabad', lat: 33.6478, lng: 72.9056, maxKm: 3.0 },
  { label: 'Taxila, Rawalpindi Region', lat: 33.7463, lng: 72.7897, maxKm: 5.5 },
  { label: 'Rawat T-Chowk, Islamabad / Rawalpindi', lat: 33.5035, lng: 73.1925, maxKm: 4.5 },
  { label: 'Gujar Khan, Rawalpindi Region', lat: 33.2541, lng: 73.3045, maxKm: 6.0 },
  { label: 'Liaquat Bagh, Rawalpindi', lat: 33.6119, lng: 73.0637, maxKm: 1.5 },
  { label: 'Mareer Chowk, Rawalpindi', lat: 33.6008, lng: 73.0622, maxKm: 1.5 },
  { label: 'Kalma Chowk, Lahore', lat: 31.5035, lng: 74.3315, maxKm: 2.5 },
  { label: 'Badami Bagh (Lari Adda), Lahore', lat: 31.5944, lng: 74.3095, maxKm: 3.0 },
  { label: 'Sohrab Goth, Karachi', lat: 24.9436, lng: 67.0882, maxKm: 3.0 },
  { label: 'Haji Camp Adda, Peshawar', lat: 34.0068, lng: 71.5844, maxKm: 2.5 },
  { label: 'Bank Road, Mardan', lat: 34.1986, lng: 72.0404, maxKm: 9.0 },
  { label: 'Mingora, Swat', lat: 34.7717, lng: 72.36, maxKm: 10.0 },
  { label: 'Sector F-1, Mirpur AJK', lat: 33.148, lng: 73.7537, maxKm: 9.0 },
  { label: 'Chehla / Bank Square, Muzaffarabad', lat: 34.3553, lng: 73.4769, maxKm: 9.0 },
];

const RAW_COORDS_RE = /^-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)?$/;
const BARE_CITY_ONLY_RE =
  /^(?:islamabad|rawalpindi|lahore|karachi|peshawar|multan|faisalabad|quetta|gujranwala|sialkot|hyderabad|abbottabad|bahawalpur|sargodha|sukkur|mardan|swat|mirpur|muzaffarabad|pakistan|punjab|sindh|balochistan|khyber pakhtunkhwa|islamabad capital territory)(?:\s*,\s*(?:pakistan|punjab|sindh|islamabad capital territory))?$/i;

export function isRawCoordinateLabel(label?: string | null): boolean {
  const trimmed = String(label || '').trim();
  if (!trimmed) return true;
  return RAW_COORDS_RE.test(trimmed);
}

function searchLocalPakistanAreas(rawQuery: string, lockedZone?: PakistanCityZone | null): SearchOption[] {
  const normalized = normalizePakistanPlaceQuery(rawQuery) || rawQuery;
  const q = normalized.trim().toLowerCase().replace(/[-,]+/g, ' ').replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const tokens = q.split(' ').filter(Boolean);
  const scored: Array<{ area: (typeof PAKISTAN_LOCAL_AREAS)[number]; score: number }> = [];
  for (const area of PAKISTAN_LOCAL_AREAS) {
    if (lockedZone && !isPointInsideCityZone(area.lat, area.lng, lockedZone)) {
      continue;
    }
    const hay = area.label.toLowerCase().replace(/[-,]+/g, ' ');
    let score = 0;
    if (hay.startsWith(q)) score += 100;
    else if (hay.includes(q)) score += 70;
    else {
      const matched = tokens.filter((t) => hay.includes(t)).length;
      if (matched === tokens.length) score += 55;
      else if (tokens.length >= 2 && matched >= tokens.length - 1) score += 25;
    }
    if (score > 0) scored.push({ area, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ area }, idx) => ({
      id: `pk_local_${idx}_${area.lat.toFixed(4)}`,
      label: area.label,
      lat: area.lat,
      lng: area.lng,
    }));
}

function nearestPakistanAreaMatch(
  lat: number,
  lng: number
): { label: string; distKm: number; withinMax: boolean } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let bestWithin: { label: string; distKm: number } | null = null;
  let closestOverall: { label: string; distKm: number } | null = null;
  for (const area of PAKISTAN_LOCAL_AREAS) {
    const dLat = (lat - area.lat) * 111.32;
    const dLng = (lng - area.lng) * 111.32 * Math.cos((lat * Math.PI) / 180);
    const distKm = Math.hypot(dLat, dLng);
    if (distKm <= area.maxKm && (!bestWithin || distKm < bestWithin.distKm)) {
      bestWithin = { label: area.label, distKm };
    }
    if (!closestOverall || distKm < closestOverall.distKm) {
      closestOverall = { label: area.label, distKm };
    }
  }
  if (bestWithin) return { ...bestWithin, withinMax: true };
  if (closestOverall) return { ...closestOverall, withinMax: false };
  return null;
}

/**
 * Synchronous 0ms human-readable Pakistani area/city label for map pins.
 * NEVER returns raw numeric GPS coordinates (e.g. "33.6513, 73.0767").
 */
export function getInstantPakistanAreaLabel(lat: number, lng: number): string {
  const match = nearestPakistanAreaMatch(lat, lng);
  if (!match) return 'Islamabad, Pakistan';
  if (match.withinMax) {
    return match.distKm <= 1.15 ? match.label : `Near ${match.label}`;
  }
  // Outside exact neighborhood radius: extract clean city/region instead of raw numbers
  const parts = match.label.split(',').map((s) => s.trim()).filter(Boolean);
  const city = parts.length > 1 ? parts[parts.length - 1] : match.label;
  return match.distKm <= 25 ? `Near ${match.label}` : `${city} Region`;
}

function nearestPakistanAreaLabel(lat: number, lng: number): string {
  return getInstantPakistanAreaLabel(lat, lng);
}

function refineClientReverseLabel(lat: number, lng: number, rawLbl: string): string {
  const trimmed = String(rawLbl || '').trim();
  if (!trimmed || isRawCoordinateLabel(trimmed)) {
    return getInstantPakistanAreaLabel(lat, lng);
  }
  const match = nearestPakistanAreaMatch(lat, lng);
  if (match && match.withinMax) {
    const cleanNearest = match.label.replace(/^Near\s+/i, '');
    // Upgrade vague bare city responses (e.g. "Islamabad" / "Rawalpindi") to the actual local area
    if (BARE_CITY_ONLY_RE.test(trimmed)) {
      return cleanNearest;
    }
    // Fix neighboring Zone 4 misattributions
    if (/burma\s*town|burma\s*bridge|khanna\s*link/i.test(cleanNearest) && /ghauri\s*town/i.test(trimmed)) {
      return cleanNearest;
    }
  }
  return trimmed;
}

let googlePlacesAutocompleteBlocked = false;

async function resolveReverseGeocodeLabel(lat: number, lng: number): Promise<string> {
  // 1. Backend /api/map/reverse proxy (only if backend is reachable)
  let serverFallbackLabel = '';
  if (!isExpressBackendKnownOffline()) {
    try {
      const rev = await apiRequest<{ label: string; provider?: string }>(
        `/api/map/reverse?lat=${lat}&lng=${lng}`,
        { timeoutMs: 2500 }
      );
      if (
        rev?.label &&
        !rev.label.includes('Main Street, Sector Area') &&
        !rev.label.includes('Main Road Location') &&
        !isRawCoordinateLabel(rev.label)
      ) {
        const refined = refineClientReverseLabel(lat, lng, rev.label);
        if (rev.provider && rev.provider !== 'fallback' && !BARE_CITY_ONLY_RE.test(rev.label.trim())) {
          return refined;
        }
        serverFallbackLabel = refined;
      }
    } catch {
      // Fallback to browser providers below
    }
  }

  // 2. Direct OpenStreetMap Nominatim reverse geocoding (real road/colony/sector name)
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 4000) : null;
    const nomRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`,
      {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      }
    );
    if (timer !== null) window.clearTimeout(timer);
    if (nomRes.ok) {
      const data = (await nomRes.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string>;
      };
      const addr = data?.address || {};
      const parts = [
        data?.name && !/^\d+$/.test(data.name) ? data.name : '',
        addr.road || addr.residential || addr.pedestrian || '',
        addr.hamlet || addr.quarter || addr.neighbourhood || addr.village || addr.suburb || addr.city_district || '',
        addr.city || addr.town || addr.county || '',
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean);
      const uniqueParts = parts.filter((p, idx) => parts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx);
      if (uniqueParts.length > 0) {
        return refineClientReverseLabel(lat, lng, uniqueParts.slice(0, 3).join(', '));
      }
      if (data?.display_name) {
        return refineClientReverseLabel(lat, lng, data.display_name.split(',').slice(0, 3).join(',').trim());
      }
    }
  } catch {
    // Fall through to Photon
  }

  // 3. Photon (Komoot) direct reverse geocoder
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 3500) : null;
    const pRes = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`, {
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (timer !== null) window.clearTimeout(timer);
    if (pRes.ok) {
      const pData = (await pRes.json()) as {
        features?: Array<{
          properties?: { name?: string; street?: string; district?: string; locality?: string; city?: string };
        }>;
      };
      const props = pData?.features?.[0]?.properties;
      if (props) {
        const pParts = [
          props.name && !/^\d+$/.test(props.name) ? props.name : '',
          props.street || '',
          props.district || props.locality || '',
          props.city || '',
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        const uniquePhoton = pParts.filter((p, idx) => pParts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx);
        if (uniquePhoton.length > 0) {
          return refineClientReverseLabel(lat, lng, uniquePhoton.slice(0, 3).join(', '));
        }
      }
    }
  } catch {
    // Fall through to BigDataCloud
  }

  // 4. BigDataCloud free reverse geocoder
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 3000) : null;
    const bRes = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
      {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      }
    );
    if (timer !== null) window.clearTimeout(timer);
    if (bRes.ok) {
      const bdc = (await bRes.json()) as { locality?: string; city?: string };
      const bParts = [bdc.locality || '', bdc.city || '']
        .map((s) => String(s || '').trim())
        .filter(Boolean);
      const uniqueBdc = bParts.filter((p, idx) => pPartsClean(bParts, p, idx));
      if (uniqueBdc.length > 0) {
        return refineClientReverseLabel(lat, lng, uniqueBdc.join(', '));
      }
    }
  } catch {
    // Fall through
  }

  return serverFallbackLabel || nearestPakistanAreaLabel(lat, lng);
}

function pPartsClean(arr: string[], p: string, idx: number): boolean {
  return arr.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx;
}

export async function reverseGeocodePakistan(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return 'Islamabad, Pakistan';
  }
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseGeocodeCache.get(key);
  if (cached && Date.now() - cached.ts < 45_000 && !isRawCoordinateLabel(cached.label)) {
    return cached.label;
  }
  const existing = reverseGeocodeInFlight.get(key);
  if (existing) {
    return existing;
  }
  const pending = resolveReverseGeocodeLabel(lat, lng)
    .then((label) => {
      const safeLabel =
        label && !isRawCoordinateLabel(label) ? label : getInstantPakistanAreaLabel(lat, lng);
      reverseGeocodeCache.set(key, { label: safeLabel, ts: Date.now() });
      return safeLabel;
    })
    .finally(() => {
      reverseGeocodeInFlight.delete(key);
    });
  reverseGeocodeInFlight.set(key, pending);
  return pending;
}

const LocationAutocompleteInner: React.FC<
  LocationAutocompleteProps & {
    hasGoogleKey: boolean;
    placesLib: ReturnType<typeof useMapsLibrary>;
  }
> = ({
  label,
  placeholder,
  value,
  onSelect,
  onUserPick,
  onRequestMapPick,
  pinColor = 'green',
  disabled = false,
  compactBar = false,
  largeBold = false,
  hideInlineMapPick = false,
  recentPlaces = [],
  recentHeaderLabel = 'Your Ride History',
  onFocusChange,
  dropdownMaxHeightPx,
  searchBarLg = false,
  clearResetsValue = false,
  lang = 'en',
  voiceSearchQuery = null,
  dropdownDirection = 'down',
  hideVoiceButton = false,
  cityLockName = null,
  strictCityLock = true,
  hasGoogleKey,
  placesLib,
}) => {
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  const initialCleanLabel = value?.label && !RAW_COORDS_RE.test(value.label.trim()) ? value.label : '';
  const [query, setQuery] = useState(initialCleanLabel);
  const [results, setResults] = useState<SearchOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const compactInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = String(voiceSearchQuery || '').trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setOpen(true);
    onFocusChange?.(true);
    window.requestAnimationFrame(() => compactInputRef.current?.focus());
  }, [voiceSearchQuery, onFocusChange]);

  const matchingRecentPlaces: SearchOption[] = React.useMemo(() => {
    if (!recentPlaces || recentPlaces.length === 0) return [];
    const trimmed = query.trim().toLowerCase();
    const showingAllOnFocus = !trimmed || (value?.label && trimmed === value.label.trim().toLowerCase());
    const pkRecent = recentPlaces.filter((p) => p && isInsidePakistanCoords(p.lat, p.lng));
    const filtered = showingAllOnFocus
      ? pkRecent
      : pkRecent.filter(
          (p) =>
            p.label.toLowerCase().includes(trimmed) ||
            (p.subLabel && p.subLabel.toLowerCase().includes(trimmed))
        );
    return filtered.slice(0, 8).map((p) => ({
      id: p.id,
      label: p.label,
      lat: p.lat,
      lng: p.lng,
      subLabel: p.subLabel,
      badge: p.badge,
      isHistory: true,
    }));
  }, [recentPlaces, query, value?.label]);

  useEffect(() => {
    if (!value) {
      setQuery('');
      return;
    }
    if (value.label && !isRawCoordinateLabel(value.label)) {
      setQuery(value.label);
    } else if (typeof value.lat === 'number' && typeof value.lng === 'number') {
      const instantName = getInstantPakistanAreaLabel(value.lat, value.lng);
      setQuery(instantName);
      let active = true;
      reverseGeocodePakistan(value.lat, value.lng).then((resolved) => {
        if (active && resolved && !isRawCoordinateLabel(resolved)) {
          setQuery(resolved);
          onSelect({ ...value, label: resolved });
        }
      }).catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [value?.lat, value?.lng, value?.label]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        onFocusChange?.(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('touchstart', onDocClick, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('touchstart', onDocClick);
    };
  }, [onFocusChange]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || (value && trimmed === value.label)) {
      if (!trimmed || (value && trimmed === value.label)) {
        setResults([]);
        setLoading(false);
      }
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);

      const storedGps = readStoredLastGps();
      const effectiveBias =
        value && Number.isFinite(value.lat) && Number.isFinite(value.lng)
          ? { lat: value.lat, lng: value.lng }
          : storedGps;
      const normalizedTrimmed = normalizePakistanPlaceQuery(trimmed) || trimmed;
      const { zone: lockedZone, isExplicitCityInQuery } = resolveEffectiveCityLock({
        query: normalizedTrimmed,
        homeCityName: cityLockName,
        gpsCoords: effectiveBias,
        strictCityLock,
      });

      // Instant local Pakistan matches shown immediately while cloud providers resolve
      const instantLocal = searchLocalPakistanAreas(trimmed, lockedZone);
      if (!cancelled && instantLocal.length > 0) {
        setResults(instantLocal);
      }

      const isAllowedResult = (lat?: number, lng?: number) => {
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
        if (!isInsidePakistanCoords(lat, lng)) return false;
        return !lockedZone || isPointInsideCityZone(lat, lng, lockedZone);
      };

      const mergeWithLocal = (primary: SearchOption[]): SearchOption[] => {
        const merged: SearchOption[] = [];
        const seen = new Set<string>();
        for (const item of [...primary, ...instantLocal]) {
          if (!isAllowedResult(item.lat, item.lng)) continue;
          const norm = item.label.trim().toLowerCase();
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          merged.push(item);
          if (merged.length >= 8) break;
        }
        return merged;
      };

      // 1. Primary: Official Google Maps Places API (New) AutocompleteSuggestion
      try {
        if (
          hasGoogleKey &&
          !googlePlacesAutocompleteBlocked &&
          !isGoogleClientMapsBlocked() &&
          placesLib?.AutocompleteSuggestion &&
          placesLib?.AutocompleteSessionToken
        ) {
          if (!sessionTokenRef.current) {
            sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
          }
          const gBbox = lockedZone ? getCityZoneBoundingBox(lockedZone) : null;
          const req: google.maps.places.AutocompleteRequest = {
            input: lockedZone && !isExplicitCityInQuery ? `${normalizedTrimmed}, ${lockedZone.primaryQueryCity}` : normalizedTrimmed,
            sessionToken: sessionTokenRef.current || undefined,
            includedRegionCodes: ['pk'],
            ...(gBbox
              ? {
                  locationRestriction: {
                    north: gBbox.maxLat,
                    south: gBbox.minLat,
                    east: gBbox.maxLng,
                    west: gBbox.minLng,
                  },
                }
              : {}),
          };
          const res = (await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(req)) as {
            suggestions?: google.maps.places.AutocompleteSuggestion[];
          };
          const list: SearchOption[] = (res?.suggestions || [])
            .filter((s: google.maps.places.AutocompleteSuggestion) => Boolean(s.placePrediction))
            .map((s: google.maps.places.AutocompleteSuggestion, idx: number) => ({
              id: s.placePrediction?.placeId || `gp_${idx}`,
              label: s.placePrediction?.text?.text || '',
              suggestion: s,
            }))
            .filter((x: SearchOption) => x.label.length > 0);
          if (!cancelled && list.length > 0) {
            setResults(mergeWithLocal(list));
            setLoading(false);
            return;
          }
        }
      } catch (placesErr) {
        if (isLikelyGoogleBillingOrAuthError(placesErr)) {
          googlePlacesAutocompleteBlocked = true;
        }
      }

      // 2. Backend proxy (when Railway backend is online)
      if (!isExpressBackendKnownOffline()) {
        try {
          const biasAnchor = lockedZone
            ? { lat: lockedZone.centerLat, lng: lockedZone.centerLng }
            : effectiveBias;
          const biasParams = biasAnchor ? `&lat=${biasAnchor.lat}&lng=${biasAnchor.lng}` : '';
          const lockParams = lockedZone
            ? `&lockCity=${encodeURIComponent(lockedZone.id)}&lockLat=${lockedZone.centerLat}&lockLng=${lockedZone.centerLng}&lockRadiusKm=${lockedZone.radiusKm}`
            : '';
          const res = await apiRequest<{
            results: Array<{ id: string; label: string; lat: number; lng: number }>;
          }>(`/api/map/search?q=${encodeURIComponent(normalizedTrimmed)}${biasParams}${lockParams}`, { timeoutMs: 2500 });
          if (!cancelled && Array.isArray(res.results) && res.results.length > 0) {
            const pkResults = res.results.filter((x) => isAllowedResult(x.lat, x.lng));
            if (pkResults.length > 0) {
              setResults(mergeWithLocal(pkResults));
              setLoading(false);
              return;
            }
          }
        } catch {
          // Fall through to direct browser Photon / Nominatim search
        }
      }

      // 4. Direct browser Photon (Komoot) search anchored & bounded to lockedZone
      try {
        const bbox = lockedZone ? getCityZoneBoundingBox(lockedZone) : null;
        const biasAnchor = lockedZone
          ? { lat: lockedZone.centerLat, lng: lockedZone.centerLng }
          : effectiveBias;
        const biasQuery = biasAnchor ? `&lat=${biasAnchor.lat}&lon=${biasAnchor.lng}` : '';
        const bboxQuery = bbox ? `&bbox=${bbox.minLng},${bbox.minLat},${bbox.maxLng},${bbox.maxLat}` : '';
        const photonSearchQ =
          lockedZone && !isExplicitCityInQuery
            ? `${normalizedTrimmed} ${lockedZone.primaryQueryCity} Pakistan`
            : `${normalizedTrimmed} Pakistan`;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tId = ctrl ? window.setTimeout(() => ctrl.abort(), 3200) : null;
        const pRes = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(photonSearchQ)}${biasQuery}${bboxQuery}&limit=7`,
          { headers: { Accept: 'application/json' }, ...(ctrl ? { signal: ctrl.signal } : {}) }
        );
        if (tId !== null) window.clearTimeout(tId);
        if (pRes.ok) {
          const pData = (await pRes.json()) as {
            features?: Array<{
              geometry?: { coordinates?: [number, number] };
              properties?: { name?: string; street?: string; district?: string; locality?: string; city?: string; countrycode?: string };
            }>;
          };
          const photonList: SearchOption[] = (pData?.features || [])
            .filter((f) => !f.properties?.countrycode || f.properties.countrycode.toUpperCase() === 'PK')
            .map((f, idx) => {
              const p = f.properties || {};
              const coords = f.geometry?.coordinates;
              const parts = [p.name, p.street, p.district || p.locality, p.city]
                .map((s) => String(s || '').trim())
                .filter(Boolean);
              const unique = parts.filter((item, i) => pPartsClean(parts, item, i));
              return {
                id: `ph_${idx}_${coords?.[1] || 0}`,
                label: unique.slice(0, 3).join(', '),
                lat: Array.isArray(coords) ? Number(coords[1]) : NaN,
                lng: Array.isArray(coords) ? Number(coords[0]) : NaN,
              };
            })
            .filter((x) => x.label.length > 0 && isAllowedResult(x.lat, x.lng));
          if (!cancelled && photonList.length > 0) {
            setResults(mergeWithLocal(photonList));
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to Nominatim
      }

      // 5. Direct OpenStreetMap Nominatim search restricted to lockedZone / Pakistan
      try {
        const bbox = lockedZone ? getCityZoneBoundingBox(lockedZone) : null;
        const viewboxQuery = bbox
          ? `&viewbox=${bbox.minLng},${bbox.maxLat},${bbox.maxLng},${bbox.minLat}&bounded=1`
          : '';
        const nomSearchQ =
          lockedZone && !isExplicitCityInQuery
            ? `${normalizedTrimmed}, ${lockedZone.primaryQueryCity}`
            : normalizedTrimmed;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tId = ctrl ? window.setTimeout(() => ctrl.abort(), 3200) : null;
        const nRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=pk&limit=6${viewboxQuery}&q=${encodeURIComponent(nomSearchQ)}`,
          { headers: { Accept: 'application/json' }, ...(ctrl ? { signal: ctrl.signal } : {}) }
        );
        if (tId !== null) window.clearTimeout(tId);
        if (nRes.ok) {
          const nData = (await nRes.json()) as Array<{ place_id?: number; display_name?: string; lat?: string; lon?: string }>;
          const nomList: SearchOption[] = (Array.isArray(nData) ? nData : [])
            .map((item, idx) => ({
              id: `nom_${item.place_id || idx}`,
              label: String(item.display_name || '')
                .split(',')
                .slice(0, 3)
                .join(', ')
                .trim(),
              lat: Number(item.lat),
              lng: Number(item.lon),
            }))
            .filter((x) => x.label.length > 0 && isAllowedResult(x.lat, x.lng));
          if (!cancelled && nomList.length > 0) {
            setResults(mergeWithLocal(nomList));
            setLoading(false);
            return;
          }
        }
      } catch {
        // Keep local results if any
      }

      if (!cancelled) {
        setResults(instantLocal);
        setLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, value?.label, value?.lat, value?.lng, placesLib, hasGoogleKey]);

  const handleSelectOption = async (item: SearchOption) => {
    if (item.suggestion?.placePrediction) {
      setLoading(true);
      try {
        const place = item.suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        sessionTokenRef.current = null;
        if (place.location) {
          const lat = place.location.lat();
          const lng = place.location.lng();
          if (!isInsidePakistanCoords(lat, lng)) {
            setErrorMsg(
              lang === 'ur'
                ? 'صرف پاکستان کے اندر کی لوکیشن منتخب کی جا سکتی ہے۔'
                : 'Only locations inside Pakistan can be selected.'
            );
            setLoading(false);
            return;
          }
          const displayLabel = place.formattedAddress || place.displayName || item.label;
          const pickedPt = { label: displayLabel, lat, lng };
          onSelect(pickedPt);
          onUserPick?.(pickedPt);
          setQuery(displayLabel);
          setOpen(false);
          onFocusChange?.(false);
          setLoading(false);
          return;
        }
      } catch (placeDetailsErr) {
        if (isLikelyGoogleBillingOrAuthError(placeDetailsErr)) {
          markGoogleClientMapsBlocked('places_details');
        }
        setErrorMsg('Unable to resolve place details right now.');
      } finally {
        setLoading(false);
      }
    }

    const latNum = Number(item.lat);
    const lngNum = Number(item.lng);
    if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
      if (!isInsidePakistanCoords(latNum, lngNum)) {
        setErrorMsg(
          lang === 'ur'
            ? 'صرف پاکستان کے اندر کی لوکیشن منتخب کی جا سکتی ہے۔'
            : 'Only locations inside Pakistan can be selected.'
        );
        return;
      }
      const pickedPt = { label: item.label, lat: latNum, lng: lngNum };
      onSelect(pickedPt);
      onUserPick?.(pickedPt);
      setQuery(item.label);
      setOpen(false);
      onFocusChange?.(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Geolocation unavailable in this browser.');
      return;
    }
    setGpsLoading(true);
    setErrorMsg(null);
    const applyPosition = async (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      writeStoredLastGps(lat, lng);
      try {
        const resolvedLabel = await reverseGeocodePakistan(lat, lng);
        const pickedPt = { label: resolvedLabel, lat, lng };
        onSelect(pickedPt);
        onUserPick?.(pickedPt);
        setQuery(resolvedLabel);
        setOpen(false);
      } finally {
        setGpsLoading(false);
      }
    };
    navigator.geolocation.getCurrentPosition(
      applyPosition,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsLoading(false);
          setErrorMsg('GPS permission denied. Please search street name or pick on map.');
          return;
        }
        navigator.geolocation.getCurrentPosition(
          applyPosition,
          (retryErr) => {
            setGpsLoading(false);
            setErrorMsg(
              retryErr.code === retryErr.PERMISSION_DENIED
                ? 'GPS permission denied. Please search street name or pick on map.'
                : 'GPS signal is weak indoors. Please type your sector/area name or pick on the map.'
            );
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 180000 }
        );
      },
      { enableHighAccuracy: true, timeout: 7500, maximumAge: 15000 }
    );
  };

  if (compactBar) {
    const hasSearchQuery = query.trim().length >= 2 && !(value?.label && query.trim() === value.label.trim());
    const showDropdown =
      open && (matchingRecentPlaces.length > 0 || results.length > 0 || hasSearchQuery || loading);

    return (
      <div ref={wrapRef} className="relative">
        <div className="relative flex items-center">
          <Search
            className={`${
              searchBarLg ? 'w-4.5 h-4.5 text-zinc-500 start-3.5' : 'w-4 h-4 text-zinc-400 left-3.5'
            } absolute pointer-events-none`}
          />
          <input
            ref={compactInputRef}
            type="text"
            disabled={disabled}
            value={query}
            placeholder={placeholder}
            onFocus={(e) => {
              setOpen(true);
              onFocusChange?.(true);
              if (value?.label && e.currentTarget.value === value.label) {
                e.currentTarget.select();
              }
            }}
            onBlur={() => {
              window.setTimeout(() => {
                if (wrapRef.current && !wrapRef.current.contains(document.activeElement)) {
                  onFocusChange?.(false);
                }
              }, 180);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              onFocusChange?.(true);
              if (clearResetsValue && !e.target.value.trim()) {
                onSelect(null);
              }
            }}
            className={
              searchBarLg
                ? 'w-full ps-10 pe-20 py-3 rounded-2xl border border-black/10 dark:border-white/15 bg-zinc-100/95 dark:bg-[#171B26] text-[14.5px] font-bold text-ds-text dark:text-white placeholder:font-semibold placeholder:text-zinc-500 focus:outline-none focus:border-ds-gold focus:bg-white dark:focus:bg-[#1C2130] shadow-inner transition-colors'
                : 'w-full pl-9 pr-24 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-ds-obsidian-soft text-xs font-medium text-ds-text dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-ds-gold shadow-2xs'
            }
          />
          <div className={`absolute ${searchBarLg ? 'end-2.5' : 'right-2'} flex items-center gap-1`}>
            {(loading || gpsLoading) && <Loader2 className="w-4 h-4 text-ds-gold animate-spin" />}
            {!hideVoiceButton && (
              <VoiceTranscribeButton
                lang={lang}
                disabled={disabled}
                title={lang === 'ur' ? 'جگہ کا نام بولیں' : 'Speak location name'}
                onInterimTranscript={(interim) => {
                  setQuery(interim);
                  setOpen(true);
                  onFocusChange?.(true);
                  setErrorMsg(null);
                }}
                onTranscript={(text) => {
                  setQuery(text);
                  setOpen(true);
                  onFocusChange?.(true);
                  setErrorMsg(null);
                  window.requestAnimationFrame(() => compactInputRef.current?.focus());
                }}
                onError={(msg) => setErrorMsg(msg)}
              />
            )}
            {query && !disabled && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  if (clearResetsValue) {
                    onSelect(null);
                  }
                  setOpen(true);
                  onFocusChange?.(true);
                }}
                aria-label="Clear search"
                className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <p className="mt-1 px-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
            {errorMsg}
          </p>
        )}

        {showDropdown && (
          <div
            style={dropdownMaxHeightPx ? { maxHeight: `${dropdownMaxHeightPx}px` } : undefined}
            className={`absolute left-0 right-0 z-50 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#141722] shadow-2xl max-h-60 overflow-y-auto overscroll-contain divide-y divide-zinc-100 dark:divide-white/10 ${
              dropdownDirection === 'up' ? 'bottom-full mb-2' : 'mt-1.5'
            }`}
          >
            {loading && hasSearchQuery && (
              <div className="px-4 py-3 text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>
                  {lang === 'ur'
                    ? `"${query.trim()}" کی تمام لوکیشنز تلاش ہو رہی ہیں...`
                    : `Finding matching places for "${query.trim()}"...`}
                </span>
              </div>
            )}
            {matchingRecentPlaces.length > 0 && (
              <div className="bg-amber-50/55">
                <div className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-amber-800 flex items-center gap-1.5 sticky top-0 bg-amber-50/95 backdrop-blur-xs border-b border-amber-200/60">
                  <Clock className="w-3 h-3 text-ds-gold-deep shrink-0" />
                  <span>{recentHeaderLabel}</span>
                </div>
                <div className="divide-y divide-zinc-100">
                  {matchingRecentPlaces.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        void handleSelectOption(item);
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-amber-50 flex items-start gap-2.5 transition-colors bg-white/85"
                    >
                      <Clock className="w-4 h-4 text-ds-gold-deep mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-ds-text leading-snug truncate">
                            {item.label}
                          </span>
                          {item.badge && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9.5px] font-extrabold">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        {item.subLabel && (
                          <span className="block text-[10.5px] text-zinc-500 truncate mt-0.5">
                            {item.subLabel}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {results.length === 0 && hasSearchQuery && !loading && matchingRecentPlaces.length === 0 ? (
              <div className="px-4 py-3 text-xs text-zinc-500">
                No matching places found. Drag the map pin to exact spot.
              </div>
            ) : (
              results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    void handleSelectOption(item);
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-amber-50/50 flex items-start gap-2.5 transition-colors"
                >
                  <MapPin className="w-4 h-4 text-ds-gold mt-0.5 shrink-0" />
                  <span className="text-xs font-medium text-ds-text leading-snug">{item.label}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex items-center justify-between mb-1.5">
        {label ? (
          <label
            className={
              largeBold ? 'text-sm font-black text-ds-text' : 'text-xs font-semibold text-zinc-700'
            }
          >
            {label}
          </label>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={disabled || gpsLoading}
            onClick={handleUseGps}
            className={`inline-flex items-center gap-1 disabled:opacity-40 ${
              largeBold
                ? 'text-xs font-black text-ds-gold-dark hover:text-ds-text'
                : 'text-ds-micro font-semibold text-ds-gold-deep hover:text-ds-text'
            }`}
          >
            {gpsLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
            Current GPS
          </button>
          {onRequestMapPick && !hideInlineMapPick && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRequestMapPick}
              className="inline-flex items-center gap-1 text-ds-micro font-semibold text-zinc-600 hover:text-ds-text disabled:opacity-40"
            >
              <MapPin className="w-3 h-3" />
              Pick on Map
            </button>
          )}
        </div>
      </div>

      <div className="relative flex items-center">
        <span
          className={`absolute left-3.5 rounded-full ${
            largeBold ? 'w-3 h-3' : 'w-2.5 h-2.5'
          } ${pinColor === 'green' ? 'bg-emerald-600' : 'bg-red-600'}`}
        />
        <input
          type="text"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (!e.target.value.trim()) {
              onSelect(null);
            }
          }}
          className={
            largeBold
              ? 'w-full pl-9 pr-24 py-3 rounded-xl border-2 border-ds-gold/55 bg-white text-ds-body font-extrabold text-ds-text placeholder:font-semibold placeholder:text-zinc-400 focus:outline-none focus:border-ds-gold shadow-2xs disabled:bg-zinc-100 disabled:text-zinc-400'
              : 'w-full pl-8 pr-24 py-2.5 rounded-xl border border-zinc-200 bg-white text-sm text-ds-text placeholder:text-zinc-400 focus:outline-none focus:border-ds-gold disabled:bg-zinc-100 disabled:text-zinc-400'
          }
        />
        <div className="absolute right-2 flex items-center gap-1">
          {loading && <Loader2 className="w-4 h-4 text-ds-gold animate-spin" />}
          <VoiceTranscribeButton
            lang={lang}
            disabled={disabled}
            title={lang === 'ur' ? 'جگہ کا نام بولیں' : 'Speak location name'}
            onInterimTranscript={(interim) => {
              setQuery(interim);
              setOpen(true);
              setErrorMsg(null);
            }}
            onTranscript={(text) => {
              setQuery(text);
              setOpen(true);
              setErrorMsg(null);
            }}
            onError={(msg) => setErrorMsg(msg)}
          />
          {query && !disabled && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onSelect(null);
                setResults([]);
              }}
              aria-label="Clear address"
              className="p-1 text-zinc-400 hover:text-zinc-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <Search className="w-4 h-4 text-zinc-400 mr-1" />
        </div>
      </div>

      {errorMsg && (
        <p className={`mt-1.5 ${largeBold ? 'text-xs font-bold text-amber-800' : 'text-ds-micro text-amber-700'}`}>
          {errorMsg}
        </p>
      )}

      {open && (results.length > 0 || loading || query.trim().length >= 2) && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border-2 border-ds-gold/40 bg-white shadow-2xl max-h-60 overflow-y-auto divide-y divide-zinc-100">
          {loading && results.length === 0 ? (
            <div className="px-4 py-3 text-xs font-bold text-emerald-700 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                {lang === 'ur'
                  ? `"${query.trim()}" کی لوکیشنز تلاش ہو رہی ہیں...`
                  : `Searching matching places for "${query.trim()}"...`}
              </span>
            </div>
          ) : results.length === 0 ? (
            <div className={`px-4 py-3 ${largeBold ? 'text-xs font-bold text-zinc-600' : 'text-xs text-zinc-500'}`}>
              No matching places found in Pakistan. Try sector/landmark name or tap Pin Map.
            </div>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleSelectOption(item)}
                className="w-full text-left px-3.5 py-3 hover:bg-amber-50/50 flex items-start gap-2.5 transition-colors"
              >
                <MapPin className="w-4 h-4 text-ds-gold mt-0.5 shrink-0" />
                <span
                  className={
                    largeBold
                      ? 'text-sm font-extrabold text-ds-text leading-snug'
                      : 'text-xs text-ds-text leading-snug'
                  }
                >
                  {item.label}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

const GoogleLocationAutocomplete: React.FC<LocationAutocompleteProps> = (props) => {
  const placesLib = useMapsLibrary('places');
  return <LocationAutocompleteInner {...props} hasGoogleKey placesLib={placesLib} />;
};

export const LocationAutocomplete: React.FC<LocationAutocompleteProps> = (props) => {
  if (isGoogleMapsEnabled()) {
    return <GoogleLocationAutocomplete {...props} />;
  }
  return <LocationAutocompleteInner {...props} hasGoogleKey={false} placesLib={null} />;
};
