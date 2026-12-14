import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import type { MapPoint } from '../types';
import { apiRequest } from '../utils/api';
import { isGoogleMapsEnabled } from '../utils/mapsConfig';
import { VoiceTranscribeButton } from './VoiceTranscribeButton';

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
}

interface SearchOption {
  id: string;
  label: string;
  lat?: number;
  lng?: number;
  suggestion?: google.maps.places.AutocompleteSuggestion;
}

export async function reverseGeocodePakistan(lat: number, lng: number): Promise<string> {
  try {
    const rev = await apiRequest<{ label: string }>(`/api/map/reverse?lat=${lat}&lng=${lng}`);
    if (rev?.label && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(rev.label.trim())) {
      return rev.label;
    }
  } catch {
    // Fallback below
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
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || (value && trimmed === value.label)) {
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
    return (
      <div ref={wrapRef} className="relative">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            disabled={disabled}
            value={query}
            placeholder={placeholder}
            onFocus={(e) => {
              setOpen(true);
              if (value?.label && e.currentTarget.value === value.label) {
                e.currentTarget.select();
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            className="w-full pl-9 pr-24 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-ds-obsidian-soft text-xs font-medium text-ds-text dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-ds-gold shadow-2xs"
          />
          <div className="absolute right-2 flex items-center gap-1">
            {(loading || gpsLoading) && <Loader2 className="w-4 h-4 text-ds-gold animate-spin" />}
            <VoiceTranscribeButton
              disabled={disabled}
              title="Speak location name"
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
                  setResults([]);
                }}
                aria-label="Clear search"
                className="p-1 text-zinc-400 hover:text-zinc-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {open && (results.length > 0 || (query.trim().length >= 2 && !loading)) && (
          <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-2xl border border-zinc-200 bg-white shadow-2xl max-h-60 overflow-y-auto divide-y divide-zinc-100">
            {results.length === 0 ? (
              <div className="px-4 py-3 text-xs text-zinc-500">
                No matching places found. Drag the map pin to exact spot.
              </div>
            ) : (
              results.map((item) => (
                <button
                  key={item.id}
                  type="button"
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
            disabled={disabled}
            title="Speak location name"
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

      {open && (results.length > 0 || (query.trim().length >= 2 && !loading)) && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border-2 border-ds-gold/40 bg-white shadow-2xl max-h-60 overflow-y-auto divide-y divide-zinc-100">
          {results.length === 0 ? (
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
