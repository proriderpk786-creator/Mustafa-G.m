import type { RouteResult } from '../types';
import { apiRequest } from './api';

const routeCache = new Map<string, RouteResult>();

function buildCacheKey(fromLat: number, fromLng: number, toLat: number, toLng: number): string {
  return `${fromLat.toFixed(4)},${fromLng.toFixed(4)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
}

const ARTERIAL_ROAD_RE =
  /\b(expressway|motorway|highway|boulevard|avenue|shahrah|shahra|jinnah|srinagar|kashmir|margalla|murree\s*road|gt\s*road|grand\s*trunk|ring\s*road|mall\s*road|canal|ijp|lehtrar|park\s*road|islamabad\s*hwy|faisal\s*avenue|constitution|club\s*road|khayaban|korangi\s*road|mai\s*kolachi|jail\s*road|ferozepur|multan\s*road|university\s*road|jamrud|chiltan|sariab|main\s*road)\b|\b[MN]-\d+\b/i;

function selectMainRoadOsrmRoute(routes: any[]): any | null {
  if (!Array.isArray(routes) || routes.length === 0) return null;
  if (routes.length === 1) return routes[0];

  const valid = routes.filter(
    (r) => Array.isArray(r?.geometry?.coordinates) && r.geometry.coordinates.length >= 2
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];

  const fastestDur = Math.min(...valid.map((r) => Number(r.duration || Infinity)));
  const shortestDist = Math.min(...valid.map((r) => Number(r.distance || Infinity)));

  let bestRoute = valid[0];
  let bestScore = -Infinity;

  for (const r of valid) {
    const dist = Math.max(100, Number(r.distance || 0));
    const dur = Math.max(10, Number(r.duration || 0));
    // Exclude outer loops (>18% slower or >18% longer than shortest/fastest route)
    if (Number.isFinite(fastestDur) && dur > fastestDur * 1.18) continue;
    if (Number.isFinite(shortestDist) && dist > shortestDist * 1.18) continue;

    const steps: any[] = Array.isArray(r.legs)
      ? r.legs.flatMap((leg: any) => (Array.isArray(leg?.steps) ? leg.steps : []))
      : [];
    let arterialDist = 0;
    let smallStreetTurns = 0;
    for (const st of steps) {
      const stDist = Number(st?.distance || 0);
      const nameStr = `${st?.name || ''} ${st?.ref || ''}`.trim();
      if (ARTERIAL_ROAD_RE.test(nameStr)) {
        arterialDist += stDist;
      } else if (stDist < 220 && st?.maneuver?.type && st.maneuver.type !== 'depart' && st.maneuver.type !== 'arrive') {
        smallStreetTurns += 1;
      }
      if (st?.maneuver?.modifier === 'uturn') {
        smallStreetTurns += 2;
      }
    }

    const arterialRatio = arterialDist / dist;
    const avgSpeedKmh = (dist / 1000) / (dur / 3600);
    const turnsPerKm = smallStreetTurns / Math.max(0.5, dist / 1000);
    const durationRatioPenalty = Number.isFinite(fastestDur) && fastestDur > 0 ? (dur / fastestDur - 1) * 42 : 0;
    const distanceRatioPenalty = Number.isFinite(shortestDist) && shortestDist > 0 ? (dist / shortestDist - 1) * 45 : 0;

    // Prefer clean main boulevards/avenues without forcing long outer highway loops
    const score =
      arterialRatio * 48 +
      Math.min(70, avgSpeedKmh) * 0.35 -
      turnsPerKm * 3.5 -
      durationRatioPenalty -
      distanceRatioPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestRoute = r;
    }
  }

  return bestRoute;
}

async function fetchDirectOsrmRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RouteResult | null> {
  const qs = 'overview=full&geometries=geojson&alternatives=true&continue_straight=true&steps=true';
  const endpoints = [
    `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?${qs}`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?${qs}`,
  ];

  const attemptFetch = async (url: string): Promise<RouteResult> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 4200) : null;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) throw new Error('osrm_http_error');
      const json = (await res.json()) as {
        routes?: Array<{
          distance?: number;
          duration?: number;
          legs?: any[];
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const best = selectMainRoadOsrmRoute(json?.routes || []) || json?.routes?.[0];
      const rawCoords = best?.geometry?.coordinates;
      if (best && Array.isArray(rawCoords) && rawCoords.length >= 2) {
        const coordinates: Array<[number, number]> = rawCoords
          .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
          .map(([lng, lat]) => [lat, lng]);
        if (coordinates.length >= 2) {
          const distanceKm = Math.max(0.5, Math.round((Number(best.distance || 0) / 1000) * 100) / 100);
          const durationMin = Math.max(2, Math.round(Number(best.duration || 0) / 60));
          return { distanceKm, durationMin, coordinates };
        }
      }
      throw new Error('osrm_empty');
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  };

  try {
    return await Promise.any(endpoints.map((u) => attemptFetch(u)));
  } catch {
    return null;
  }
}

/**
 * Fetches a real road-following route between two GPS coordinates.
 * 1. Tries backend `/api/map/route` (used on AI Studio / Cloud Run / Railway).
 * 2. Automatically falls back to browser-direct OSRM routing in parallel (so Vercel / static hosting
 *    always draws real curved Pakistani roads fast instead of waiting sequentially).
 */
export async function fetchRoadRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RouteResult | null> {
  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLng) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLng)
  ) {
    return null;
  }

  const key = buildCacheKey(fromLat, fromLng, toLat, toLng);
  const cached = routeCache.get(key);
  if (cached && cached.coordinates.length > 2) {
    return cached;
  }

  // 1. Try backend proxy with tight timeout
  try {
    const res = await apiRequest<RouteResult>(
      `/api/map/route?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`,
      { timeoutMs: 3800 }
    );
    if (res && res.distanceKm > 0 && Array.isArray(res.coordinates) && res.coordinates.length > 2) {
      routeCache.set(key, res);
      return res;
    }
  } catch {
    // Backend unavailable (e.g. static Vercel deploy) -> fall through to direct OSRM race
  }

  // 2. Direct browser OSRM parallel fallback
  const osrm = await fetchDirectOsrmRoute(fromLat, fromLng, toLat, toLng);
  if (osrm) {
    routeCache.set(key, osrm);
    return osrm;
  }

  return null;
}
