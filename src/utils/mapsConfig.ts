let runtimeGoogleMapsKey = '';
const listeners = new Set<() => void>();

export function getGoogleMapsApiKey(): string {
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
