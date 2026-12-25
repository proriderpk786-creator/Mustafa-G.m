export const PAKISTAN_BOUNDS = {
  minLat: 23.5,
  maxLat: 37.3,
  minLng: 60.8,
  maxLng: 77.6,
} as const;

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
