import { useEffect, useRef, useState } from 'react';
import { fetchRoadRoute } from '../utils/roadRoute';

export interface LiveRoadDistanceInfo {
  distanceKm: number;
  durationMin: number;
  isOfficialRoad: boolean;
  updatedAtMs: number;
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidCoord(lat?: number | null, lng?: number | null): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) > 0.001 &&
    Math.abs(nLng) > 0.001 &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180
  );
}

/**
 * Throttled, privacy-safe road distance & ETA tracker strictly for an active ride pair.
 * Only calls official road routing when endpoints move >= 200m or >= 45s elapsed.
 */
export function useLiveRoadDistance(params: {
  fromLat?: number | null;
  fromLng?: number | null;
  toLat?: number | null;
  toLng?: number | null;
  enabled: boolean;
}): LiveRoadDistanceInfo | null {
  const { fromLat, fromLng, toLat, toLng, enabled } = params;
  const [info, setInfo] = useState<LiveRoadDistanceInfo | null>(null);
  const lastFetchRef = useRef<{
    fromLat: number;
    fromLng: number;
    toLat: number;
    toLng: number;
    ts: number;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !isValidCoord(fromLat, fromLng) || !isValidCoord(toLat, toLng)) {
      lastFetchRef.current = null;
      setInfo(null);
      return;
    }

    const fLat = Number(fromLat);
    const fLng = Number(fromLng);
    const tLat = Number(toLat);
    const tLng = Number(toLng);
    const now = Date.now();
    const prev = lastFetchRef.current;

    const movedFromKm = prev ? haversineKm(prev.fromLat, prev.fromLng, fLat, fLng) : Infinity;
    const movedToKm = prev ? haversineKm(prev.toLat, prev.toLng, tLat, tLng) : Infinity;
    const elapsedMs = prev ? now - prev.ts : Infinity;

    // Skip network calls if both endpoints barely moved (<200m) and <45s elapsed
    if (prev && movedFromKm < 0.2 && movedToKm < 0.2 && elapsedMs < 45000) {
      return;
    }

    // Immediate approximate value so AI co-pilot always has an instant answer
    const estKm = Math.max(0.2, Math.round(haversineKm(fLat, fLng, tLat, tLng) * 1.25 * 10) / 10);
    const estMin = Math.max(1, Math.round((estKm / 28) * 60));
    setInfo((old) =>
      old && old.isOfficialRoad && movedFromKm < 0.5 && movedToKm < 0.5
        ? old
        : { distanceKm: estKm, durationMin: estMin, isOfficialRoad: false, updatedAtMs: now }
    );

    let cancelled = false;
    lastFetchRef.current = { fromLat: fLat, fromLng: fLng, toLat: tLat, toLng: tLng, ts: now };

    void fetchRoadRoute(fLat, fLng, tLat, tLng)
      .then((res) => {
        if (cancelled || !res || !(res.distanceKm > 0)) return;
        setInfo({
          distanceKm: Math.round(res.distanceKm * 10) / 10,
          durationMin: Math.max(1, Math.round(res.durationMin || (res.distanceKm / 28) * 60)),
          isOfficialRoad: true,
          updatedAtMs: Date.now(),
        });
      })
      .catch(() => {
        // keep approximate estimate cleanly on transient network/map errors
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, fromLat, fromLng, toLat, toLng]);

  return info;
}
