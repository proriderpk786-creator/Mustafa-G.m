import type { RouteResult } from '../types';
import { apiRequest } from './api';

const routeCache = new Map<string, RouteResult>();

function buildCacheKey(fromLat: number, fromLng: number, toLat: number, toLng: number): string {
  return `${fromLat.toFixed(4)},${fromLng.toFixed(4)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
}

async function fetchDirectOsrmRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RouteResult | null> {
  const endpoints = [
    `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`,
  ];

  for (const url of endpoints) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), 7500) : null;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer !== null) window.clearTimeout(timer);
      if (!res.ok) continue;

      const json = (await res.json()) as {
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const best = json?.routes?.[0];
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
    } catch {
      // Try next public OSRM mirror
    }
  }
  return null;
}

/**
 * Fetches a real road-following route between two GPS coordinates.
 * 1. Tries backend `/api/map/route` (used on AI Studio / Cloud Run).
 * 2. Automatically falls back to browser-direct OSRM routing (so Vercel / static hosting
 *    always draws real curved Pakistani roads instead of a straight line).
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

  // 1. Try backend proxy first
  try {
    const res = await apiRequest<RouteResult>(
      `/api/map/route?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`,
      { timeoutMs: 6500 }
    );
    if (res && res.distanceKm > 0 && Array.isArray(res.coordinates) && res.coordinates.length > 2) {
      routeCache.set(key, res);
      return res;
    }
  } catch {
    // Backend unavailable (e.g. static Vercel deploy) -> fall through to direct OSRM
  }

  // 2. Direct browser OSRM fallback (CORS-enabled real road geometry)
  const osrm = await fetchDirectOsrmRoute(fromLat, fromLng, toLat, toLng);
  if (osrm) {
    routeCache.set(key, osrm);
    return osrm;
  }

  return null;
}
