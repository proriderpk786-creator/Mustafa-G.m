import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Clock, Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import type { Language, MapPoint } from '../types';
import { apiRequest } from '../utils/api';
import { isGoogleMapsEnabled } from '../utils/mapsConfig';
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

export async function reverseGeocodePakistan(lat: number, lng: number): Promise<string> {
  // 1. Browser-native Google Maps JS Geocoder (works with HTTP-referrer-restricted Web API keys!)
  try {
    const gMaps = typeof window !== 'undefined' ? (window as any).google?.maps : null;
    if (gMaps && typeof gMaps.Geocoder === 'function') {
      const geocoder = new gMaps.Geocoder();
      const googleLabel = await new Promise<string | null>((resolve) => {
        const timer = window.setTimeout(() => resolve(null), 4000);
        geocoder.geocode(
          { location: { lat, lng } },
          (results: Array<{ formatted_address?: string; types?: string[] }> | null, status: string) => {
            window.clearTimeout(timer);
            if (status === 'OK' && Array.isArray(results) && results.length > 0) {
              // Prefer street/route/neighborhood result over raw Plus Code
              const best =
                results.find(
                  (r) =>
                    r.formatted_address &&
                    !/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,3}/i.test(r.formatted_address.trim())
                ) || results[0];
              const raw = String(best?.formatted_address || '').trim();
              if (raw) {
                const clean = raw
                  .replace(/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,3},?\s*/i, '')
                  .split(',')
                  .slice(0, 3)
                  .join(',')
                  .trim();
                resolve(clean || raw);
                return;
              }
            }
            resolve(null);
          }
        );
      });
      if (googleLabel && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(googleLabel)) {
        return googleLabel;
      }
    }
  } catch {
    // Fall through to backend / Nominatim
  }

  // 2. Backend /api/map/reverse (ignore hardcoded generic fallback so Nominatim can resolve real street)
  try {
    const rev = await apiRequest<{ label: string; provider?: string }>(
      `/api/map/reverse?lat=${lat}&lng=${lng}`,
      { timeoutMs: 5500 }
    );
    if (
      rev?.label &&
      rev.provider !== 'fallback' &&
      !rev.label.includes('Main Street, Sector Area') &&
      !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(rev.label.trim())
    ) {
      return rev.label;
    }
  } catch {
    // Fallback to direct Nominatim below
  }

  // 3. Direct OpenStreetMap Nominatim reverse geocoding (real road/colony/sector name)
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 5000) : null;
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
        addr.neighbourhood || addr.suburb || addr.quarter || addr.village || addr.city_district || '',
        addr.city || addr.town || addr.county || '',
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean);
      const uniqueParts = parts.filter((p, idx) => parts.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx);
      if (uniqueParts.length > 0) {
        return uniqueParts.slice(0, 3).join(', ');
      }
      if (data?.display_name) {
        return data.display_name.split(',').slice(0, 3).join(',').trim();
      }
    }
  } catch {
    // Region fallback below
  }

  if (lat >= 33.50 && lat <= 33.80 && lng >= 72.95 && lng <= 73.20) {
    if (lat >= 33.68 && lat <= 33.74 && lng >= 73.02 && lng <= 73.10) return 'Blue Area / Jinnah Avenue, Islamabad';
    if (lat >= 33.68 && lat <= 33.72 && lng >= 73.05 && lng <= 73.08) return 'Hanna Road, Near PIMS Hospital, Islamabad';
    if (lat >= 33.63 && lat <= 33.67 && lng >= 73.04 && lng <= 73.08) return 'Faizabad Interchange, Islamabad';
    if (lat >= 33.55 && lat <= 33.64 && lng >= 73.02 && lng <= 73.07) return 'Saddar / Murree Road, Rawalpindi';
    return 'Islamabad Capital Territory';
  }
  return 'Main Road Location, Pakistan';
}

const RAW_COORDS_RE = /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/;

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
    const filtered = showingAllOnFocus
      ? recentPlaces
      : recentPlaces.filter(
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
    if (value.label && !RAW_COORDS_RE.test(value.label.trim())) {
      setQuery(value.label);
    } else if (typeof value.lat === 'number' && typeof value.lng === 'number') {
      const coordStr = `${value.lat.toFixed(4)}, ${value.lng.toFixed(4)}`;
      setQuery(coordStr);
      let active = true;
      reverseGeocodePakistan(value.lat, value.lng).then((resolved) => {
        if (active && resolved && !RAW_COORDS_RE.test(resolved.trim())) {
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

      // 1. Primary: Official Google Maps Places API (New) AutocompleteSuggestion
      try {
        if (hasGoogleKey && placesLib?.AutocompleteSuggestion && placesLib?.AutocompleteSessionToken) {
          if (!sessionTokenRef.current) {
            sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
          }
          const req: google.maps.places.AutocompleteRequest = {
            input: trimmed,
            sessionToken: sessionTokenRef.current || undefined,
            includedRegionCodes: ['pk'],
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
            setResults(list);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to backend Google Places Text Search proxy
      }

      // 2. Secondary: Backend proxy backed by Google Places API (New) places:searchText
      try {
        const biasParams =
          value && Number.isFinite(value.lat) && Number.isFinite(value.lng)
            ? `&lat=${value.lat}&lng=${value.lng}`
            : '';
        const res = await apiRequest<{
          results: Array<{ id: string; label: string; lat: number; lng: number }>;
        }>(`/api/map/search?q=${encodeURIComponent(trimmed)}${biasParams}`);
        if (!cancelled && Array.isArray(res.results) && res.results.length > 0) {
          setResults(res.results);
          setLoading(false);
          return;
        }
      } catch {
        // No places returned
      }

      if (!cancelled) {
        setResults([]);
        setLoading(false);
      }
    }, 240);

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
          const displayLabel = place.formattedAddress || place.displayName || item.label;
          onSelect({ label: displayLabel, lat, lng });
          setQuery(displayLabel);
          setOpen(false);
          onFocusChange?.(false);
          setLoading(false);
          return;
        }
      } catch {
        setErrorMsg('Unable to resolve place details right now.');
      } finally {
        setLoading(false);
      }
    }

    const latNum = Number(item.lat);
    const lngNum = Number(item.lng);
    if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
      onSelect({ label: item.label, lat: latNum, lng: lngNum });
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
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        try {
          const resolvedLabel = await reverseGeocodePakistan(lat, lng);
          onSelect({ label: resolvedLabel, lat, lng });
          setQuery(resolvedLabel);
          setOpen(false);
        } finally {
          setGpsLoading(false);
        }
      },
      () => {
        setGpsLoading(false);
        setErrorMsg('GPS permission denied. Please search street name or pick on map.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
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
