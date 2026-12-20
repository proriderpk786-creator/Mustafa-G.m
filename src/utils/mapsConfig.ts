/**
 * Primary map mode toggle:
 * When true, the entire app immediately uses free OpenStreetMap (Leaflet) Street Map + OSRM routing + OSM search,
 * preventing any blank/white map screen caused by Google Maps API key restrictions or billing errors.
 * Flip back to false only after a Google Maps JavaScript API key is verified with Websites restriction.
 */
export const FORCE_STREET_MAP_PRIMARY = false;

let runtimeGoogleMapsKey = '';
const listeners = new Set<() => void>();

export function getGoogleMapsApiKey(): string {
  if (FORCE_STREET_MAP_PRIMARY) return '';
  if (typeof window !== 'undefined') {
    const winAny = window as any;
    const fromInjected =
      typeof winAny.__PR_PUBLIC_CONFIG__?.googleMapsApiKey === 'string'
        ? winAny.__PR_PUBLIC_CONFIG__.googleMapsApiKey.trim()
        : '';
    if (fromInjected) return fromInjected;
    const fromGlobal =
      typeof winAny.__PR_PUBLIC_MAPS_KEY__ === 'string' ? winAny.__PR_PUBLIC_MAPS_KEY__.trim() : '';
    if (fromGlobal) return fromGlobal;
  }
  if (runtimeGoogleMapsKey) return runtimeGoogleMapsKey;
  return (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
}

export function setRuntimeGoogleMapsApiKey(key?: string | null): void {
  const clean = typeof key === 'string' ? key.trim() : '';
  if (!clean || clean === runtimeGoogleMapsKey) return;
  runtimeGoogleMapsKey = clean;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeGoogleMapsKey(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isGoogleMapsEnabled(): boolean {
  return Boolean(getGoogleMapsApiKey());
}

const MAPS_BLOCKED_SS_KEY = 'pr_gmaps_client_blocked_until';
const MAPS_BLOCKED_TTL_MS = 5 * 60_000;
let clientMapsBlockedUntilMemory = 0;

export function isGoogleClientMapsBlocked(): boolean {
  const now = Date.now();
  if (now < clientMapsBlockedUntilMemory) return true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = Number(sessionStorage.getItem(MAPS_BLOCKED_SS_KEY) || 0);
      if (Number.isFinite(raw) && raw > now) {
        clientMapsBlockedUntilMemory = raw;
        return true;
      }
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function markGoogleClientMapsBlocked(_reason?: string): void {
  const until = Date.now() + MAPS_BLOCKED_TTL_MS;
  clientMapsBlockedUntilMemory = until;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(MAPS_BLOCKED_SS_KEY, String(until));
    }
  } catch {
    // ignore storage errors
  }
}

export function isLikelyGoogleBillingOrAuthError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message.toLowerCase()
      : typeof err === 'string'
      ? err.toLowerCase()
      : String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('billing') ||
    msg.includes('request_denied') ||
    msg.includes('permission_denied') ||
    msg.includes('api key') ||
    msg.includes('not authorized') ||
    msg.includes('referer') ||
    msg.includes('quota')
  );
}

