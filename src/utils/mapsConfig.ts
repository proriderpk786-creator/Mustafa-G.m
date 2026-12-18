export function getGoogleMapsApiKey(): string {
  const key = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  return key;
}

export function isGoogleMapsEnabled(): boolean {
  return Boolean(getGoogleMapsApiKey());
}
