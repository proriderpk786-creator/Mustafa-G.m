import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Briefcase,
  Calendar,
  CarFront,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  CigaretteOff,
  Clock,
  Crosshair,
  Edit3,
  HeartHandshake,
  Info,
  Loader2,
  MapPin,
  Maximize2,
  Mic,
  Minus,
  Music,
  Navigation,
  PhoneOff,
  Plus,
  PlusCircle,
  Radio,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type {
  Booking,
  DriverRoute,
  FleetCategory,
  Language,
  MapPoint,
  PublicConfig,
  RouteResult,
} from '../types';
import { apiRequest } from '../utils/api';
import { extractShortAreaName } from '../utils/bookingExpiry';
import {
  calculateGoNowEstimate,
  getGoNowOfferBounds,
  getGoNowRatePerKm,
} from '../utils/instantFarePricing';
import { VehicleImage } from './BrandMark';
import { DriverRouteCard, DriverRouteDetailModal } from './DriverRouteSharedViews';
import { LocationAutocomplete, reverseGeocodePakistan, type RecentPlaceOption } from './LocationAutocomplete';
import { StationaryMapPin } from './StationaryMapPin';
import { StreetMap, type MapFocusTarget } from './StreetMap';

interface OnlineCaptainItem {
  id: string;
  name: string;
  vehicle: string;
  vehicleCategoryId: string;
  vehicleNumber: string;
  lat: number;
  lng: number;
}

export interface HomeBookingHandoff {
  pickup: MapPoint | null;
  dropoff: MapPoint | null;
  route: RouteResult | null;
  vehicleId: string;
  proposedFarePkr?: number;
  launchImmediate?: boolean;
}

export interface PassengerHomeScreenProps {
  lang: Language;
  config: PublicConfig | null;
  passengerName: string;
  passengerBookings?: Booking[];
  activeTripsCount?: number;
  qrLoading?: boolean;
  submittingInstant?: boolean;
  passengerLiveLocation?: { lat: number; lng: number } | null;
  initialPickup?: MapPoint | null;
  initialDropoff?: MapPoint | null;
  resetNonce?: number;
  onStartInstantBooking: (handoff?: HomeBookingHandoff) => void;
  onStartScheduleRide: (handoff?: HomeBookingHandoff) => void;
  onPublishCustomRide: (searchHint?: string) => void;
  onSelectDriverRoute: (route: DriverRoute) => void;
  onOpenRouteBrowser: () => void;
  onGoToBookings: () => void;
}

type SheetSnap = 'collapsed' | 'default' | 'expanded';

const DEFAULT_PAKISTAN_CENTER: [number, number] = [33.6844, 73.0479];

const QUICK_POPULAR_PLACES: Array<{ id: string; short: string; label: string; lat: number; lng: number }> = [
  { id: 'q_airport', short: 'Islamabad Airport', label: 'Islamabad International Airport', lat: 33.5607, lng: 72.8516 },
  { id: 'q_blue', short: 'Blue Area', label: 'Blue Area, Jinnah Avenue, Islamabad', lat: 33.7077, lng: 73.0501 },
  { id: 'q_faizabad', short: 'Faizabad', label: 'Faizabad Interchange, Islamabad / Rawalpindi', lat: 33.664963, lng: 73.087013 },
  { id: 'q_f10', short: 'F-10 Markaz', label: 'F-10 Markaz, Islamabad', lat: 33.6968, lng: 73.0125 },
  { id: 'q_centaurus', short: 'Centaurus Mall', label: 'The Centaurus Mall, F-8 / Blue Area, Islamabad', lat: 33.7079, lng: 73.0499 },
  { id: 'q_bahria', short: 'Bahria Town', label: 'Bahria Town Phase 7, Rawalpindi', lat: 33.5245, lng: 73.0972 },
  { id: 'q_dha2', short: 'DHA Phase 2', label: 'DHA Phase 2 Central Avenue, Islamabad', lat: 33.5284, lng: 73.1582 },
  { id: 'q_saddar', short: 'Saddar RWP', label: 'Saddar Bazar, Rawalpindi', lat: 33.5973, lng: 73.0479 },
];

function estimateVehicleFare(
  vehicle: Pick<FleetCategory, 'id' | 'slug' | 'name' | 'base_fare_pkr' | 'per_km_min_pkr' | 'per_km_max_pkr'>,
  distanceKm: number
): number {
  return calculateGoNowEstimate(vehicle, distanceKm);
}

function estimateVehicleEta(index: number): number {
  const presets = [3, 5, 7, 4, 6, 8, 10];
  return presets[index % presets.length];
}

function isPlaceholderFaizabad(pt: MapPoint | null | undefined): boolean {
  if (!pt) return true;
  return (
    Math.abs(pt.lat - 33.664963) < 0.0005 &&
    Math.abs(pt.lng - 73.087013) < 0.0005 &&
    (pt.label || '').toLowerCase().includes('faizabad')
  );
}

function haversineEstKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const PassengerHomeScreen: React.FC<PassengerHomeScreenProps> = ({
  lang,
  config,
  passengerBookings = [],
  activeTripsCount = 0,
  qrLoading = false,
  submittingInstant = false,
  passengerLiveLocation = null,
  initialPickup = null,
  initialDropoff = null,
  resetNonce = 0,
  onStartInstantBooking,
  onStartScheduleRide,
  onPublishCustomRide,
  onSelectDriverRoute,
  onOpenRouteBrowser,
  onGoToBookings,
}) => {
  const { isDark, layoutConfig, uiControls } = useTheme();
  const showInlineAiBtn = uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled;
  const homeModeLayout = layoutConfig.passengerHomeModeLayout;
  const swipeStartXRef = useRef<number | null>(null);
  const [liveVoiceState, setLiveVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');

  useEffect(() => {
    const onVoiceState = (ev: Event) => {
      const next = (ev as CustomEvent<{ state?: 'idle' | 'connecting' | 'live' | 'error' }>)?.detail?.state;
      if (next) setLiveVoiceState(next);
    };
    window.addEventListener('prorider-live-voice-state', onVoiceState as EventListener);
    return () => window.removeEventListener('prorider-live-voice-state', onVoiceState as EventListener);
  }, []);

  const fleetCategories = useMemo<FleetCategory[]>(() => {
    return (config?.fleet || []).filter((f) => f && Number(f.is_active) !== 0);
  }, [config?.fleet]);

  const displayedFleet = useMemo(() => {
    if (fleetCategories.length > 0) return fleetCategories;
    return [
      {
        id: 'fleet-economy',
        slug: 'economy',
        name: 'Economy',
        base_fare_pkr: 300,
        per_km_min_pkr: 35,
        image_url: '',
      },
      {
        id: 'fleet-comfort',
        slug: 'comfort',
        name: 'Comfort',
        base_fare_pkr: 350,
        per_km_min_pkr: 48,
        image_url: '',
      },
      {
        id: 'fleet-mini',
        slug: 'mini',
        name: 'Mini / Alto',
        base_fare_pkr: 300,
        per_km_min_pkr: 26,
        image_url: '',
      },
    ] as unknown as FleetCategory[];
  }, [fleetCategories]);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    () => fleetCategories[0]?.id || 'fleet-economy'
  );
  const [pickup, setPickup] = useState<MapPoint | null>(
    initialPickup && !isPlaceholderFaizabad(initialPickup) ? initialPickup : null
  );
  const [dropoff, setDropoff] = useState<MapPoint | null>(initialDropoff);
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [onlineCaptains, setOnlineCaptains] = useState<OnlineCaptainItem[]>([]);
  const [liveGpsCoords, setLiveGpsCoords] = useState<{ lat: number; lng: number } | null>(
    passengerLiveLocation || null
  );
  const userManuallyPickedPickupRef = useRef<boolean>(false);
  const initialGpsCenteredRef = useRef<boolean>(false);

  // Interactive draggable home bottom sheet state (collapsed | default | expanded)
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('default');
  const dragStartYRef = useRef<number | null>(null);
  const dragDeltaYRef = useRef<number>(0);
  const [dragOffsetPx, setDragOffsetPx] = useState<number>(0);

  // Full-Screen Map Search Mode (Step 1: Pickup -> Step 2: Drop-off with BOTH typing + live center map pin)
  const [fullSearchStep, setFullSearchStep] = useState<'pickup' | 'dropoff' | null>(null);
  const [searchPinCoords, setSearchPinCoords] = useState<[number, number]>(DEFAULT_PAKISTAN_CENTER);
  const [searchPinLabel, setSearchPinLabel] = useState<string>('');
  const [searchPinMoving, setSearchPinMoving] = useState<boolean>(false);
  const [searchPinResolving, setSearchPinResolving] = useState<boolean>(false);
  const [searchFocusTarget, setSearchFocusTarget] = useState<MapFocusTarget | null>(null);
  const [searchDraftPickup, setSearchDraftPickup] = useState<MapPoint | null>(null);
  const [searchDraftDropoff, setSearchDraftDropoff] = useState<MapPoint | null>(null);
  const [searchInputFocused, setSearchInputFocused] = useState<boolean>(false);
  const [visualViewportH, setVisualViewportH] = useState<number>(() =>
    typeof window !== 'undefined' ? window.visualViewport?.height || window.innerHeight || 720 : 720
  );
  const searchGeocodeSeqRef = useRef<number>(0);

  // Track visual viewport height cleanly while search overlay is open so dropdown scrolls inside free space above keypad
  useEffect(() => {
    if (!fullSearchStep) {
      setSearchInputFocused(false);
      return;
    }
    const updateVv = () => {
      const h = window.visualViewport?.height || window.innerHeight || 720;
      setVisualViewportH(Math.round(h));
    };
    updateVv();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateVv);
    window.addEventListener('resize', updateVv);
    return () => {
      vv?.removeEventListener('resize', updateVv);
      window.removeEventListener('resize', updateVv);
    };
  }, [fullSearchStep]);

  // Logged-in passenger's own past ride locations & recent routes for instant 1-tap reuse in Search
  const { recentPlacesForStep, recentTripShortcuts } = useMemo(() => {
    const sorted = [...(Array.isArray(passengerBookings) ? passengerBookings : [])].sort((a, b) =>
      String(b.created_at || '').localeCompare(String(a.created_at || ''))
    );

    const placeList: RecentPlaceOption[] = [];
    const seenPlaces = new Set<string>();
    const addPlace = (label?: string, lat?: number, lng?: number, subLabel?: string, badge?: string) => {
      const clean = (label || '').trim();
      if (!clean || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
      const key = clean.toLowerCase().slice(0, 64);
      if (seenPlaces.has(key)) return;
      seenPlaces.add(key);
      placeList.push({
        id: `hist-${placeList.length}-${key.slice(0, 12)}`,
        label: clean,
        lat: Number(lat),
        lng: Number(lng),
        subLabel,
        badge,
      });
    };

    const tripShortcuts: Array<{
      id: string;
      pickup: MapPoint;
      dropoff: MapPoint;
      shortRoute: string;
      farePkr: number;
    }> = [];
    const seenTrips = new Set<string>();

    for (const b of sorted) {
      const fare = Number(b.agreed_fare_pkr || b.total_bill_pkr || b.proposed_fare_pkr || 0);
      const fareBadge = fare > 0 ? `Rs. ${fare.toLocaleString()}` : tr(lang, 'Past Ride', 'پرانی رائیڈ');
      const pShort = extractShortAreaName(b.pickup_address, '', lang);
      const dShort = extractShortAreaName(b.dropoff_address, '', lang);

      if (fullSearchStep === 'pickup') {
        addPlace(
          b.pickup_address,
          b.pickup_lat,
          b.pickup_lng,
          dShort ? `${tr(lang, 'To', 'تک')}: ${dShort}` : tr(lang, 'Previous pickup', 'پچھلا پک اپ'),
          fareBadge
        );
        addPlace(
          b.dropoff_address,
          b.dropoff_lat,
          b.dropoff_lng,
          pShort ? `${tr(lang, 'From', 'از')}: ${pShort}` : tr(lang, 'Previous drop-off', 'پچھلی منزل'),
          tr(lang, 'Drop-off', 'منزل')
        );
      } else {
        addPlace(
          b.dropoff_address,
          b.dropoff_lat,
          b.dropoff_lng,
          pShort ? `${tr(lang, 'From', 'از')}: ${pShort}` : tr(lang, 'Previous destination', 'پچھلی منزل'),
          fareBadge
        );
        addPlace(
          b.pickup_address,
          b.pickup_lat,
          b.pickup_lng,
          dShort ? `${tr(lang, 'To', 'تک')}: ${dShort}` : tr(lang, 'Previous pickup', 'پچھلا پک اپ'),
          tr(lang, 'Pickup', 'پک اپ')
        );
      }

      if (
        b.pickup_address &&
        b.dropoff_address &&
        Number.isFinite(Number(b.pickup_lat)) &&
        Number.isFinite(Number(b.pickup_lng)) &&
        Number.isFinite(Number(b.dropoff_lat)) &&
        Number.isFinite(Number(b.dropoff_lng))
      ) {
        const tripKey = `${b.pickup_address.toLowerCase().trim()}__${b.dropoff_address.toLowerCase().trim()}`;
        if (!seenTrips.has(tripKey) && tripShortcuts.length < 6) {
          seenTrips.add(tripKey);
          tripShortcuts.push({
            id: b.id,
            pickup: {
              label: b.pickup_address,
              lat: Number(b.pickup_lat),
              lng: Number(b.pickup_lng),
            },
            dropoff: {
              label: b.dropoff_address,
              lat: Number(b.dropoff_lat),
              lng: Number(b.dropoff_lng),
            },
            shortRoute: `${pShort || 'Pickup'} → ${dShort || 'Drop-off'}`,
            farePkr: fare,
          });
        }
      }
    }

    return {
      recentPlacesForStep: placeList.slice(0, 12),
      recentTripShortcuts: tripShortcuts,
    };
  }, [passengerBookings, fullSearchStep, lang]);

  // Full-Width Vertical Scrollable Vehicle Strip Mode (opens immediately after confirming Pickup & Drop-off)
  const [vehicleStripOpen, setVehicleStripOpen] = useState<boolean>(false);
  const [customOfferFare, setCustomOfferFare] = useState<number | null>(null);
  const [expandedMapPill, setExpandedMapPill] = useState<'you' | 'rides' | 'captain' | 'pin' | 'gps' | null>(null);
  const [previewDriverRoute, setPreviewDriverRoute] = useState<DriverRoute | null>(null);
  const [expandedVehicle, setExpandedVehicle] = useState<FleetCategory | null>(null);

  useEffect(() => {
    if (!expandedMapPill) return;
    const timer = window.setTimeout(() => setExpandedMapPill(null), 4500);
    return () => window.clearTimeout(timer);
  }, [expandedMapPill]);

  useEffect(() => {
    if (!resetNonce) return;
    setDropoff(null);
    setRouteResult(null);
    setVehicleStripOpen(false);
    setFullSearchStep(null);
    setCustomOfferFare(null);
    setExpandedVehicle(null);
    setPreviewDriverRoute(null);
    setSheetSnap('default');
    setExpandedMapPill(null);
  }, [resetNonce]);

  // Expanded home drawer: live published driver routes across Pakistan
  const [liveDriverRoutes, setLiveDriverRoutes] = useState<DriverRoute[]>([]);
  const [loadingRoutes, setLoadingRoutes] = useState<boolean>(false);

  useEffect(() => {
    if (fleetCategories.length > 0 && !fleetCategories.some((f) => f.id === selectedVehicleId)) {
      setSelectedVehicleId(fleetCategories[0].id);
    }
  }, [fleetCategories, selectedVehicleId]);

  // Fetch live online captains to display on the map
  useEffect(() => {
    let active = true;
    apiRequest<{ drivers: OnlineCaptainItem[] }>('/api/drivers/nearby')
      .then((res) => {
        if (active && Array.isArray(res?.drivers)) {
          setOnlineCaptains(res.drivers);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Fetch live published driver routes when user pulls sheet UP to expanded view
  useEffect(() => {
    if (sheetSnap !== 'expanded') return;
    let active = true;
    setLoadingRoutes(true);
    const params = new URLSearchParams();
    if (pickup?.label) params.set('pickup', pickup.label.split(',')[0].trim());
    if (dropoff?.label) params.set('dropoff', dropoff.label.split(',')[0].trim());
    apiRequest<{ routes?: DriverRoute[] }>(`/api/routes/search?${params.toString()}`)
      .then((res) => {
        if (active && Array.isArray(res?.routes)) {
          setLiveDriverRoutes(res.routes.slice(0, 8));
        }
      })
      .catch(() => {
        if (active) setLiveDriverRoutes([]);
      })
      .finally(() => {
        if (active) setLoadingRoutes(false);
      });
    return () => {
      active = false;
    };
  }, [sheetSnap, pickup?.label, dropoff?.label]);

  const applyLiveGpsFix = useCallback(
    async (lat: number, lng: number, forceFly: boolean, updateSearchPin = false) => {
      setLiveGpsCoords({ lat, lng });
      if (forceFly) {
        setFocusTarget({ lat, lng, zoom: 16, ts: Date.now() });
      }
      if (updateSearchPin) {
        setSearchPinCoords([lat, lng]);
        setSearchFocusTarget({ lat, lng, zoom: 16, ts: Date.now() });
      }
      let resolvedLabel = tr(lang, 'Current Location', 'موجودہ لوکیشن');
      try {
        const geo = await reverseGeocodePakistan(lat, lng);
        if (geo) resolvedLabel = geo;
      } catch {
        // fallback label
      }
      const gpsPoint: MapPoint = { label: resolvedLabel, lat, lng };
      if (updateSearchPin) {
        setSearchPinLabel(resolvedLabel);
        setSearchDraftPickup(gpsPoint);
      } else if (!userManuallyPickedPickupRef.current || forceFly) {
        setPickup(gpsPoint);
      }
    },
    [lang]
  );

  const locateCurrentUser = useCallback(
    (forceCenter = true, forSearchOverlay = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (!pickup) {
          setPickup({
            label: 'Islamabad / Rawalpindi',
            lat: DEFAULT_PAKISTAN_CENTER[0],
            lng: DEFAULT_PAKISTAN_CENTER[1],
          });
        }
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          initialGpsCenteredRef.current = true;
          await applyLiveGpsFix(lat, lng, forceCenter, forSearchOverlay);
          setLocating(false);
        },
        () => {
          if (!pickup && !forSearchOverlay) {
            setPickup({
              label: 'Islamabad / Rawalpindi',
              lat: DEFAULT_PAKISTAN_CENTER[0],
              lng: DEFAULT_PAKISTAN_CENTER[1],
            });
          }
          setLocating(false);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
      );
    },
    [pickup, applyLiveGpsFix]
  );

  // Immediately center map straight onto passenger's REAL live GPS pin on open!
  useEffect(() => {
    if (passengerLiveLocation && !initialGpsCenteredRef.current && !userManuallyPickedPickupRef.current) {
      initialGpsCenteredRef.current = true;
      void applyLiveGpsFix(passengerLiveLocation.lat, passengerLiveLocation.lng, true, false);
    }
  }, [passengerLiveLocation?.lat, passengerLiveLocation?.lng, applyLiveGpsFix]);

  useEffect(() => {
    if (!initialGpsCenteredRef.current) {
      locateCurrentUser(true, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Compute approximate route immediately when pickup & dropoff are set so vehicle fares are accurate
  useEffect(() => {
    if (!pickup || !dropoff) {
      setRouteResult(null);
      return;
    }
    const straight = haversineEstKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
    const estKm = Math.max(1.2, Math.round(straight * 1.25 * 10) / 10);
    setRouteResult((prev) =>
      prev && prev.distanceKm > 0
        ? prev
        : {
            distanceKm: estKm,
            durationMin: Math.max(4, Math.round(estKm * 2)),
            coordinates: [
              [pickup.lat, pickup.lng],
              [dropoff.lat, dropoff.lng],
            ],
          }
    );
    let cancelled = false;
    apiRequest<RouteResult>(
      `/api/map/route?fromLat=${pickup.lat}&fromLng=${pickup.lng}&toLat=${dropoff.lat}&toLng=${dropoff.lng}`
    )
      .then((res) => {
        if (!cancelled && res && res.distanceKm) {
          setRouteResult(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  // Open Full-Screen Interactive Map Search (Step 1: Pickup -> Step 2: Drop-off)
  const openFullScreenSearch = useCallback(
    (initialStep: 'pickup' | 'dropoff' = 'pickup') => {
      const seedPickup =
        pickup ||
        (liveGpsCoords
          ? {
              label: tr(lang, 'Current Location', 'موجودہ لوکیشن'),
              lat: liveGpsCoords.lat,
              lng: liveGpsCoords.lng,
            }
          : {
              label: 'Islamabad / Rawalpindi',
              lat: DEFAULT_PAKISTAN_CENTER[0],
              lng: DEFAULT_PAKISTAN_CENTER[1],
            });
      setSearchDraftPickup(seedPickup);
      setSearchDraftDropoff(dropoff);

      const activeSeed =
        initialStep === 'pickup' ? seedPickup : dropoff || seedPickup;
      setFullSearchStep(initialStep);
      setSearchPinCoords([activeSeed.lat, activeSeed.lng]);
      setSearchPinLabel(
        initialStep === 'dropoff' && !dropoff
          ? tr(lang, 'Search destination or drag map pin', 'منزل لکھیں یا میپ پن ہلائیں')
          : activeSeed.label
      );
      setSearchFocusTarget({ lat: activeSeed.lat, lng: activeSeed.lng, zoom: 16, ts: Date.now() });
    },
    [pickup, dropoff, liveGpsCoords, lang]
  );

  const handleSearchPinCenterChange = useCallback(
    async (lat: number, lng: number) => {
      setSearchPinCoords([lat, lng]);
      const seq = ++searchGeocodeSeqRef.current;
      setSearchPinResolving(true);
      try {
        const resolved = await reverseGeocodePakistan(lat, lng);
        if (seq === searchGeocodeSeqRef.current) {
          const finalLabel = resolved || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
          setSearchPinLabel(finalLabel);
          const pt: MapPoint = { label: finalLabel, lat, lng };
          if (fullSearchStep === 'pickup') {
            setSearchDraftPickup(pt);
          } else if (fullSearchStep === 'dropoff') {
            setSearchDraftDropoff(pt);
          }
        }
      } catch {
        if (seq === searchGeocodeSeqRef.current) {
          const fallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
          setSearchPinLabel(fallback);
          const pt: MapPoint = { label: fallback, lat, lng };
          if (fullSearchStep === 'pickup') {
            setSearchDraftPickup(pt);
          } else if (fullSearchStep === 'dropoff') {
            setSearchDraftDropoff(pt);
          }
        }
      } finally {
        if (seq === searchGeocodeSeqRef.current) {
          setSearchPinResolving(false);
        }
      }
    },
    [fullSearchStep]
  );

  const handleSearchAutocompletePick = (pt: MapPoint | null) => {
    if (!pt) return;
    setSearchPinCoords([pt.lat, pt.lng]);
    setSearchPinLabel(pt.label);
    setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
    if (fullSearchStep === 'pickup') {
      setSearchDraftPickup(pt);
    } else if (fullSearchStep === 'dropoff') {
      setSearchDraftDropoff(pt);
    }
  };

  const handleConfirmSearchStep = () => {
    if (fullSearchStep === 'pickup') {
      const confirmedPickup: MapPoint = searchDraftPickup || {
        label: searchPinLabel || tr(lang, 'Selected Pickup Pin', 'منتخب پک اپ پن'),
        lat: searchPinCoords[0],
        lng: searchPinCoords[1],
      };
      userManuallyPickedPickupRef.current = true;
      setPickup(confirmedPickup);
      setSearchDraftPickup(confirmedPickup);
      // Advance immediately to Step 2: Drop-off on the same full-screen map
      const dropSeed = searchDraftDropoff || dropoff || confirmedPickup;
      setFullSearchStep('dropoff');
      setSearchPinCoords([dropSeed.lat, dropSeed.lng]);
      setSearchPinLabel(
        searchDraftDropoff?.label ||
          dropoff?.label ||
          tr(lang, 'Search destination or move map pin', 'منزل لکھیں یا میپ پر پن لگائیں')
      );
      setSearchFocusTarget({ lat: dropSeed.lat, lng: dropSeed.lng, zoom: 15, ts: Date.now() });
      return;
    }

    if (fullSearchStep === 'dropoff') {
      const confirmedPickup: MapPoint = searchDraftPickup ||
        pickup || {
          label: 'Islamabad / Rawalpindi',
          lat: DEFAULT_PAKISTAN_CENTER[0],
          lng: DEFAULT_PAKISTAN_CENTER[1],
        };
      const confirmedDropoff: MapPoint = searchDraftDropoff || {
        label: searchPinLabel || `${searchPinCoords[0].toFixed(4)}, ${searchPinCoords[1].toFixed(4)}`,
        lat: searchPinCoords[0],
        lng: searchPinCoords[1],
      };
      userManuallyPickedPickupRef.current = true;
      setPickup(confirmedPickup);
      setDropoff(confirmedDropoff);
      setFullSearchStep(null);
      setCustomOfferFare(null);
      // Immediately open the Full-Width Vertical Scrollable Vehicle Strip!
      setVehicleStripOpen(true);
      const midLat = (confirmedPickup.lat + confirmedDropoff.lat) / 2;
      const midLng = (confirmedPickup.lng + confirmedDropoff.lng) / 2;
      setFocusTarget({ lat: midLat, lng: midLng, zoom: 13, ts: Date.now() });
    }
  };

  // Drag handle pointer handlers for home sheet
  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    dragDeltaYRef.current = 0;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    dragDeltaYRef.current = delta;
    setDragOffsetPx(Math.max(-90, Math.min(90, delta)));
  };

  const handleSheetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = dragDeltaYRef.current;
    dragStartYRef.current = null;
    dragDeltaYRef.current = 0;
    setDragOffsetPx(0);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (Math.abs(delta) < 12) {
      setSheetSnap((prev) =>
        prev === 'default' ? 'expanded' : prev === 'expanded' ? 'collapsed' : 'default'
      );
      return;
    }

    if (delta < -28) {
      setSheetSnap((prev) => (prev === 'collapsed' ? 'default' : 'expanded'));
    } else if (delta > 28) {
      setSheetSnap((prev) => (prev === 'expanded' ? 'default' : 'collapsed'));
    }
  };

  const nearestCaptain = onlineCaptains[0] || null;
  const mapCenter: [number, number] = liveGpsCoords
    ? [liveGpsCoords.lat, liveGpsCoords.lng]
    : pickup
    ? [pickup.lat, pickup.lng]
    : DEFAULT_PAKISTAN_CENTER;

  const partnerMarkers = useMemo(
    () =>
      onlineCaptains
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng))
        .slice(0, 14)
        .map((d) => ({
          id: d.id,
          name: d.name,
          lat: d.lat,
          lng: d.lng,
          vehicle: d.vehicle,
          vehicleCategoryId: d.vehicleCategoryId,
        })),
    [onlineCaptains]
  );

  const pickupShort = pickup
    ? extractShortAreaName(pickup.label, tr(lang, 'Current Location', 'موجودہ لوکیشن'), lang)
    : tr(lang, 'Detecting your exact GPS...', 'آپ کی درست لوکیشن تلاش ہو رہی ہے...');

  const dropoffShort = dropoff
    ? extractShortAreaName(dropoff.label, tr(lang, 'Destination', 'منزل'), lang)
    : '';

  const estimatedDistanceKm = routeResult?.distanceKm || 6.5;
  const selectedVehicleIdx = Math.max(
    0,
    displayedFleet.findIndex((v) => v.id === selectedVehicleId)
  );
  const selectedVehicle = displayedFleet[selectedVehicleIdx] || displayedFleet[0];
  const nextPreviewVehicle =
    displayedFleet[(selectedVehicleIdx + 1) % Math.max(1, displayedFleet.length)] || selectedVehicle;
  const standardVehicleFare = estimateVehicleFare(selectedVehicle, estimatedDistanceKm);
  const { minFare: minAllowedFare, maxFare: maxAllowedFare } = getGoNowOfferBounds(
    selectedVehicle,
    standardVehicleFare,
    (config?.goNowMinOfferPct ?? 80) / 100,
    (config?.goNowMaxOfferPct ?? 135) / 100
  );
  const activeOfferFare = Math.max(
    minAllowedFare,
    Math.min(maxAllowedFare, customOfferFare ?? standardVehicleFare)
  );

  const cycleSelectedVehicle = useCallback(
    (delta: -1 | 1) => {
      if (displayedFleet.length <= 1) return;
      const nextIdx = (selectedVehicleIdx + delta + displayedFleet.length) % displayedFleet.length;
      setSelectedVehicleId(displayedFleet[nextIdx].id);
    },
    [displayedFleet, selectedVehicleIdx]
  );

  // Reset custom fare offer when vehicle changes
  useEffect(() => {
    setCustomOfferFare(null);
  }, [selectedVehicleId, estimatedDistanceKm]);

  const handleLaunchInstantSearchNow = () => {
    if (!dropoff) {
      openFullScreenSearch('dropoff');
      return;
    }
    onStartInstantBooking({
      pickup:
        pickup || {
          label: 'Islamabad / Rawalpindi',
          lat: DEFAULT_PAKISTAN_CENTER[0],
          lng: DEFAULT_PAKISTAN_CENTER[1],
        },
      dropoff,
      route: routeResult,
      vehicleId: selectedVehicleId,
      proposedFarePkr: activeOfferFare,
      launchImmediate: true,
    });
  };

  const handleScheduleRideClick = () => {
    onStartScheduleRide({
      pickup:
        pickup || {
          label: 'Islamabad / Rawalpindi',
          lat: DEFAULT_PAKISTAN_CENTER[0],
          lng: DEFAULT_PAKISTAN_CENTER[1],
        },
      dropoff,
      route: routeResult,
      vehicleId: selectedVehicleId,
    });
  };

  return (
    <div className="relative flex-1 min-h-0 w-full h-[calc(100dvh-7rem)] sm:h-[calc(100dvh-7.5rem)] md:h-[calc(100dvh-3.5rem)] min-h-[calc(100dvh-7rem)] sm:min-h-[calc(100dvh-7.5rem)] md:min-h-[calc(100dvh-3.5rem)] overflow-hidden select-none flex flex-col">
      {/* FULL-BLEED INTERACTIVE LIVE MAP CANVAS */}
      <div className="absolute inset-0 w-full h-full z-0">
        <StreetMap
          center={mapCenter}
          zoom={15}
          pickup={pickup}
          dropoff={dropoff}
          route={routeResult}
          onRouteComputed={setRouteResult}
          passengerLive={
            liveGpsCoords
              ? {
                  lat: liveGpsCoords.lat,
                  lng: liveGpsCoords.lng,
                  label: tr(lang, 'YOU', 'آپ'),
                }
              : pickup
              ? {
                  lat: pickup.lat,
                  lng: pickup.lng,
                  label: tr(lang, 'YOU', 'آپ'),
                }
              : null
          }
          partnerMarkers={partnerMarkers}
          focusTarget={focusTarget}
          fullBleed
          heightClass="h-full w-full"
          controlsLayout="side-rail"
          sideRailClass="left-3 top-[38%] -translate-y-1/2"
          onMapPick={async (lat, lng) => {
            if (fullSearchStep) return;
            setExpandedMapPill(null);
            const label =
              (await reverseGeocodePakistan(lat, lng)) ||
              `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
            setDropoff({ label, lat, lng });
            setVehicleStripOpen(true);
          }}
        />
      </div>

      {/* FLOATING RIGHT-SIDE COMPACT CIRCULAR CONTROLS ON HOME MAP (Pin Map + GPS) */}
      {!fullSearchStep && (
        <div
          className={`absolute right-3 ${
            vehicleStripOpen ? 'top-[28%]' : 'top-[38%]'
          } -translate-y-1/2 z-30 flex flex-col items-end gap-2 pointer-events-none`}
        >
          <button
            type="button"
            onClick={() => {
              if (expandedMapPill === 'pin') {
                setExpandedMapPill(null);
                openFullScreenSearch('dropoff');
              } else {
                setExpandedMapPill('pin');
              }
            }}
            aria-label={tr(lang, 'Pin destination on map', 'میپ پر منزل پن کریں')}
            title={tr(lang, 'Pin Map', 'میپ پن')}
            className={`pr-no-3d pointer-events-auto h-10 rounded-full shadow-lg border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text flex items-center justify-center hover:border-ds-gold transition-all ${
              expandedMapPill === 'pin' ? 'px-3.5 gap-1.5 text-ds-xs font-extrabold' : 'w-10'
            }`}
          >
            <MapPin className="w-4 h-4 text-ds-gold shrink-0" />
            {expandedMapPill === 'pin' && (
              <span className="whitespace-nowrap">{tr(lang, 'Pin Map', 'میپ پن')}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              locateCurrentUser(true, false);
              setExpandedMapPill('gps');
            }}
            aria-label={tr(lang, 'Locate me', 'میری لوکیشن دکھائیں')}
            title={tr(lang, 'My GPS Location', 'میری لوکیشن')}
            className={`pr-no-3d pointer-events-auto h-10 rounded-full shadow-lg border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text flex items-center justify-center hover:border-ds-gold transition-all ${
              expandedMapPill === 'gps' ? 'px-3.5 gap-1.5 text-ds-xs font-extrabold' : 'w-10'
            }`}
          >
            {locating ? (
              <Loader2 className="w-4 h-4 animate-spin text-ds-gold shrink-0" />
            ) : (
              <Crosshair className="w-4 h-4 text-ds-text shrink-0" />
            )}
            {expandedMapPill === 'gps' && (
              <span className="whitespace-nowrap">{tr(lang, 'My GPS', 'میری لوکیشن')}</span>
            )}
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* FULL-SCREEN INTERACTIVE MAP SEARCH OVERLAY (STEP 1 PICKUP -> STEP 2 DROP-OFF) */}
      {/* Supports BOTH typing in dropdown AND placing live pin on full-screen map! */}
      {/* =================================================================== */}
      {fullSearchStep && (
        <div
          className="fixed top-0 left-0 right-0 z-[90] bg-ds-obsidian overflow-hidden"
          style={{ height: '100lvh' }}
        >
          {/* 100% Full-Screen Live Map with Center Pin */}
          <div className="absolute inset-0 z-0">
            <StreetMap
              center={searchPinCoords}
              zoom={16}
              centerPinMode
              hideMarkers
              onCenterChange={handleSearchPinCenterChange}
              onMoveStateChange={setSearchPinMoving}
              passengerLive={
                liveGpsCoords
                  ? { lat: liveGpsCoords.lat, lng: liveGpsCoords.lng, label: tr(lang, 'YOU', 'آپ') }
                  : null
              }
              focusTarget={searchFocusTarget}
              controlsLayout="side-rail"
              sideRailClass="left-3 top-1/2 -translate-y-1/2"
              fullBleed
              heightClass="h-full w-full"
            />
          </div>

          {/* Compact, Stylish, Strictly Stationary Center Pin */}
          <StationaryMapPin
            variant={fullSearchStep === 'pickup' ? 'pickup' : 'dropoff'}
            glyph={fullSearchStep === 'pickup' ? 'A' : 'B'}
            label={
              fullSearchStep === 'pickup'
                ? tr(lang, 'Pickup', 'پک اپ')
                : tr(lang, 'Drop-off', 'منزل')
            }
          />

          {/* TOP FLOATING FULL-SCREEN SEARCH BAR (LOCKED AT TOP; SCROLLS ONLY INSIDE DROPDOWN ABOVE KEYBOARD) */}
          <div className="fixed top-0 left-0 right-0 z-40 w-full max-w-2xl mx-auto px-3 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-2 pointer-events-none">
            <div className="pr-preserve-light pointer-events-auto rounded-ds-2xl shadow-2xl border border-ds-border bg-ds-surface text-ds-text p-3 space-y-2.5">
              {/* Header Row: Back + Step Indicator + Step Pills */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (fullSearchStep === 'dropoff') {
                      const prevPickup = searchDraftPickup || pickup;
                      setFullSearchStep('pickup');
                      if (prevPickup) {
                        setSearchPinCoords([prevPickup.lat, prevPickup.lng]);
                        setSearchPinLabel(prevPickup.label);
                        setSearchFocusTarget({ lat: prevPickup.lat, lng: prevPickup.lng, zoom: 16, ts: Date.now() });
                      }
                    } else {
                      setFullSearchStep(null);
                    }
                  }}
                  className="pr-no-3d w-9 h-9 rounded-full bg-zinc-100 text-ds-text flex items-center justify-center shrink-0"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
                </button>

                <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFullSearchStep('pickup');
                      const pt = searchDraftPickup || pickup;
                      if (pt) {
                        setSearchPinCoords([pt.lat, pt.lng]);
                        setSearchPinLabel(pt.label);
                        setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
                      }
                    }}
                    className={`pr-no-3d px-3 py-1 rounded-full text-xs font-extrabold transition-colors ${
                      fullSearchStep === 'pickup'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    1. {tr(lang, 'Pickup', 'پک اپ')}
                  </button>
                  <ArrowRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      setFullSearchStep('dropoff');
                      const pt = searchDraftDropoff || dropoff || searchDraftPickup || pickup;
                      if (pt) {
                        setSearchPinCoords([pt.lat, pt.lng]);
                        setSearchPinLabel(
                          searchDraftDropoff?.label ||
                            dropoff?.label ||
                            tr(lang, 'Search destination or move map pin', 'منزل لکھیں یا میپ پن ہلائیں')
                        );
                        setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 15, ts: Date.now() });
                      }
                    }}
                    className={`pr-no-3d px-3 py-1 rounded-full text-xs font-extrabold transition-colors ${
                      fullSearchStep === 'dropoff'
                        ? 'bg-ds-obsidian text-ds-gold-bright'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    2. {tr(lang, 'Drop-off', 'منزل')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setFullSearchStep(null)}
                  className="pr-no-3d w-9 h-9 rounded-full bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Typing Search Autocomplete Input (Shows Ride History on Focus + Scrolls Internally Without Moving Page) */}
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <LocationAutocomplete
                    key={`full-search-${fullSearchStep}`}
                    compactBar
                    hideInlineMapPick
                    pinColor={fullSearchStep === 'pickup' ? 'green' : 'red'}
                    placeholder={
                      fullSearchStep === 'pickup'
                        ? tr(lang, 'Type Pickup address or drag map pin...', 'پک اپ کا پتہ لکھیں یا میپ پن ہلائیں...')
                        : tr(lang, 'Type Drop-off destination or drag map pin...', 'منزل کا پتہ لکھیں یا میپ پن ہلائیں...')
                    }
                    value={fullSearchStep === 'pickup' ? searchDraftPickup : searchDraftDropoff}
                    recentPlaces={recentPlacesForStep}
                    recentHeaderLabel={tr(lang, 'Your Previous Rides History', 'آپ کی پچھلی رائڈز کی ہسٹری')}
                    onFocusChange={setSearchInputFocused}
                    dropdownMaxHeightPx={Math.max(175, Math.min(340, visualViewportH - 185))}
                    onSelect={handleSearchAutocompletePick}
                  />
                </div>
                {fullSearchStep === 'pickup' && (
                  <button
                    type="button"
                    onClick={() => locateCurrentUser(true, true)}
                    title={tr(lang, 'Use My Live GPS', 'میری لائیو لوکیشن')}
                    className="pr-no-3d shrink-0 h-11 px-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    {locating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Crosshair className="w-4 h-4" />
                    )}
                    <span>{tr(lang, 'GPS', 'جی پی ایس')}</span>
                  </button>
                )}
              </div>

              {/* Quick 1-Tap Past Rides Strip (Repeat Previous Route Immediately) */}
              {!searchInputFocused && recentTripShortcuts.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5 overscroll-contain">
                  {recentTripShortcuts.map((trip) => (
                    <button
                      key={`trip-hist-${trip.id}`}
                      type="button"
                      onClick={() => {
                        userManuallyPickedPickupRef.current = true;
                        setPickup(trip.pickup);
                        setDropoff(trip.dropoff);
                        setSearchDraftPickup(trip.pickup);
                        setSearchDraftDropoff(trip.dropoff);
                        setFullSearchStep(null);
                        setCustomOfferFare(null);
                        setVehicleStripOpen(true);
                        setFocusTarget({
                          lat: (trip.pickup.lat + trip.dropoff.lat) / 2,
                          lng: (trip.pickup.lng + trip.dropoff.lng) / 2,
                          zoom: 13,
                          ts: Date.now(),
                        });
                      }}
                      className="pr-no-3d shrink-0 px-3 py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 border border-ds-gold/45 text-ds-text text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Clock className="w-3.5 h-3.5 text-ds-gold-deep shrink-0" />
                      <span className="truncate max-w-[14rem]">{trip.shortRoute}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Popular Quick Destinations (1-Tap on Drop-off Step) */}
              {!searchInputFocused && fullSearchStep === 'dropoff' && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5 overscroll-contain">
                  {QUICK_POPULAR_PLACES.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() =>
                        handleSearchAutocompletePick({
                          label: place.label,
                          lat: place.lat,
                          lng: place.lng,
                        })
                      }
                      className="pr-no-3d shrink-0 px-3 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-ds-text text-xs font-bold inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5 text-ds-gold" />
                      <span>{place.short}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT-SIDE FLOATING GPS BUTTON ON FULL-SCREEN SEARCH MAP */}
          {!searchInputFocused && (
            <div className="fixed right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => locateCurrentUser(true, true)}
                aria-label="Center on my GPS"
                className="pr-preserve-light pr-no-3d w-11 h-11 rounded-xl shadow-xl border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text flex items-center justify-center hover:border-ds-gold transition-colors"
              >
                {locating ? (
                  <Loader2 className="w-5 h-5 animate-spin text-ds-gold" />
                ) : (
                  <Crosshair className="w-5 h-5 text-ds-text" />
                )}
              </button>
            </div>
          )}

          {/* BOTTOM FLOATING CONFIRMATION CARD ON FULL-SCREEN MAP (Anchored cleanly at bottom, hidden while typing so keyboard never pushes it up) */}
          <div
            className={`fixed bottom-0 left-0 right-0 z-30 w-full max-w-2xl mx-auto px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] transition-opacity duration-150 ${
              searchInputFocused ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="rounded-ds-3xl border border-ds-border bg-ds-surface/92 text-ds-text p-3.5 sm:p-4 shadow-2xl space-y-3 backdrop-blur-md">
              <div className="flex items-start gap-3">
                <span
                  className={`w-10 h-10 rounded-ds-xl flex items-center justify-center shrink-0 border ${
                    fullSearchStep === 'pickup'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                      : 'bg-ds-gold/15 border-ds-gold/30 text-ds-gold'
                  }`}
                >
                  <MapPin className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-ds-micro font-extrabold uppercase tracking-wider text-ds-gold">
                    {fullSearchStep === 'pickup'
                      ? tr(lang, 'Step 1 · Drag Map or Type Pickup', 'مرحلہ 1 · پک اپ کے لیے میپ ہلائیں یا لکھیں')
                      : tr(lang, 'Step 2 · Drag Map or Type Drop-off', 'مرحلہ 2 · منزل کے لیے میپ ہلائیں یا لکھیں')}
                  </span>
                  <p className="text-ds-sm sm:text-ds-base font-extrabold leading-snug line-clamp-2 text-ds-text">
                    {searchPinResolving
                      ? tr(lang, 'Resolving exact street address...', 'درست پتہ معلوم کیا جا رہا ہے...')
                      : searchPinLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleConfirmSearchStep}
                className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-5 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm sm:text-ds-base flex items-center justify-center gap-2 shadow-md transition-colors active:scale-[0.98]"
              >
                <Check className="w-5 h-5 stroke-[2.75]" />
                <span>
                  {fullSearchStep === 'pickup'
                    ? tr(lang, 'Confirm Pickup → Select Drop-off', 'پک اپ کنفرم کریں ← منزل چنیں')
                    : tr(lang, 'Confirm Drop-off & View Vehicles', 'منزل کنفرم کریں اور گاڑیاں دیکھیں')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOP FLOATING "WHERE TO?" SEARCH BAR (ON HOME MAP)                   */}
      {/* =================================================================== */}
      {!fullSearchStep && !vehicleStripOpen && (
        <div className="absolute top-2.5 left-3 right-3 z-30 max-w-xl mx-auto space-y-2 pointer-events-none">
          {qrLoading && (
            <div className="pointer-events-auto rounded-2xl bg-ds-obsidian text-white px-4 py-3 flex items-center gap-3 shadow-xl border border-ds-gold/50">
              <Loader2 className="w-4 h-4 text-ds-gold-bright animate-spin shrink-0" />
              <span className="text-xs font-bold text-ds-gold-bright">
                {tr(lang, 'Loading Captain QR Profile...', 'کیپٹن کی QR تصدیق لوڈ ہو رہی ہے...')}
              </span>
            </div>
          )}

          <div className="pr-preserve-light pointer-events-auto rounded-ds-2xl bg-ds-surface text-ds-text shadow-[0_10px_30px_rgba(13,27,42,0.18)] border border-ds-border overflow-visible">
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openFullScreenSearch('pickup')}
                className="pr-no-3d flex-1 min-w-0 flex items-center gap-2.5 text-start py-1"
              >
                <span className="w-9 h-9 rounded-full bg-zinc-100 text-ds-text flex items-center justify-center shrink-0">
                  <Search className="w-4 h-4 stroke-[2.5]" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-ds-body font-extrabold leading-tight text-ds-text truncate">
                    {dropoffShort || tr(lang, 'Where to?', 'کہاں جانا ہے؟')}
                  </span>
                  <span className="block text-xs font-medium text-zinc-500 truncate mt-0.5">
                    {dropoffShort
                      ? `${tr(lang, 'From', 'از')}: ${pickupShort}`
                      : tr(lang, 'Search Pickup & Drop-off', 'پک اپ اور منزل منتخب کریں')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={handleScheduleRideClick}
                className="pr-no-3d pr-no-recolor shrink-0 min-h-ds-touch-sm px-3 py-1.5 rounded-full bg-ds-obsidian text-ds-gold-bright text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs border border-ds-gold/80"
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(lang, 'Schedule', 'شیڈول')}</span>
              </button>
            </div>
          </div>

          {/* FLOATING COMPACT CIRCULAR STATUS CONTROLS OVER MAP (tap once to see label, tap again to open) */}
          <div className="flex items-center justify-between gap-2 px-0.5 pointer-events-none">
            <button
              type="button"
              onClick={() => {
                if (expandedMapPill === 'you') {
                  setExpandedMapPill(null);
                  openFullScreenSearch('pickup');
                } else {
                  setExpandedMapPill('you');
                }
              }}
              aria-label={tr(lang, 'Your location', 'آپ کی لوکیشن')}
              className={`pr-preserve-light pr-no-3d pointer-events-auto h-10 rounded-full shadow-md border border-zinc-200/90 flex items-center text-start transition-all ${
                expandedMapPill === 'you'
                  ? 'max-w-[66%] px-2.5 gap-2'
                  : 'w-10 justify-center'
              }`}
              style={{ backgroundColor: 'rgba(255,255,255,0.96)', color: '#0D1B2A' }}
            >
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Navigation className="w-3.5 h-3.5 fill-white" />
              </span>
              {expandedMapPill === 'you' && (
                <div className="min-w-0 pr-1">
                  <span className="block text-ds-2xs font-black uppercase tracking-wider text-blue-700 leading-none">
                    {tr(lang, 'YOU', 'آپ')}
                  </span>
                  <span className="block text-xs font-bold text-ds-text truncate mt-0.5">
                    {pickupShort}
                  </span>
                </div>
              )}
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {nearestCaptain && (
                <button
                  type="button"
                  onClick={() => {
                    if (expandedMapPill === 'captain') {
                      setExpandedMapPill(null);
                      onOpenRouteBrowser();
                    } else {
                      setExpandedMapPill('captain');
                    }
                  }}
                  aria-label={tr(lang, 'Nearby Captain', 'قریبی کیپٹن')}
                  className={`pr-preserve-light pr-no-3d pointer-events-auto relative h-10 rounded-full shadow-md border border-zinc-200/90 flex items-center text-start transition-all ${
                    expandedMapPill === 'captain' ? 'px-3 gap-2' : 'w-10 justify-center'
                  }`}
                  style={{ backgroundColor: 'rgba(255,255,255,0.96)', color: '#0D1B2A' }}
                >
                  <CarFront className="w-4 h-4 text-emerald-600 shrink-0" />
                  {expandedMapPill === 'captain' ? (
                    <div className="min-w-0">
                      <span className="block text-ds-micro font-extrabold text-ds-text leading-tight whitespace-nowrap">
                        {nearestCaptain.name.split(' ')[0]} ·{' '}
                        <span className="text-emerald-600">4 min</span>
                      </span>
                      <span className="block text-ds-2xs font-semibold text-zinc-500 leading-tight whitespace-nowrap">
                        {tr(lang, 'Nearby Captain', 'قریبی کیپٹن')}
                      </span>
                    </div>
                  ) : (
                    <span className="absolute -bottom-1 -right-1 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-black leading-tight shadow-xs">
                      4m
                    </span>
                  )}
                </button>
              )}

              {activeTripsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (expandedMapPill === 'rides') {
                      setExpandedMapPill(null);
                      onGoToBookings();
                    } else {
                      setExpandedMapPill('rides');
                    }
                  }}
                  aria-label={tr(lang, `My Rides (${activeTripsCount})`, `میری سواریاں (${activeTripsCount})`)}
                  className={`pr-no-recolor pr-no-3d pointer-events-auto relative h-10 rounded-full shadow-md border border-ds-gold/75 bg-ds-obsidian text-ds-gold-bright text-ds-xs font-extrabold shrink-0 flex items-center transition-all ${
                    expandedMapPill === 'rides' ? 'px-3.5 gap-1.5' : 'w-10 justify-center'
                  }`}
                >
                  <CarFront className="w-4 h-4 text-ds-gold-bright shrink-0" />
                  {expandedMapPill === 'rides' ? (
                    <span className="whitespace-nowrap">
                      {tr(lang, `My Rides (${activeTripsCount})`, `میری سواریاں (${activeTripsCount})`)}
                    </span>
                  ) : (
                    <span className="absolute -top-1 -right-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center leading-none shadow-xs">
                      {activeTripsCount > 9 ? '9+' : activeTripsCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* FULL-WIDTH VERTICAL SCROLLABLE VEHICLE STRIP (AFTER CONFIRMING ROUTE) */}
      {/* 100% Left-to-Right Full Width Cards, Scroll Up/Down Through ALL Vehicles */}
      {/* =================================================================== */}
      {!fullSearchStep && vehicleStripOpen && dropoff ? (
        <>
          {/* Compact Top Route Bar over Map Preview */}
          <div className="absolute top-2.5 left-3 right-3 z-30 max-w-2xl mx-auto">
            <div className="rounded-ds-2xl shadow-xl border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text px-3.5 py-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setVehicleStripOpen(false)}
                className="pr-no-3d w-9 h-9 rounded-full bg-ds-surface-alt border border-ds-border text-ds-text flex items-center justify-center shrink-0"
                aria-label="Back to map"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
              </button>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 text-ds-xs font-bold text-emerald-600 dark:text-emerald-400 truncate">
                  <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                  <span className="truncate">{pickupShort}</span>
                </div>
                <div className="flex items-center gap-2 text-ds-xs font-extrabold text-ds-text truncate">
                  <span className="w-2 h-2 rounded-sm bg-ds-gold shrink-0" />
                  <span className="truncate">{dropoffShort}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openFullScreenSearch('pickup')}
                className="pr-no-3d shrink-0 min-h-ds-touch-xs px-3 py-1.5 rounded-ds-lg bg-ds-surface-alt border border-ds-border hover:border-ds-gold text-ds-text text-ds-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5 text-ds-gold" />
                <span>{tr(lang, 'Edit', 'بدلیں')}</span>
              </button>
            </div>
          </div>

          {/* Full-Width Rising Bottom Vehicle Strip with Direct Inline -/+ Fare & Instant Confirm */}
          <div className="absolute bottom-0 left-0 right-0 z-30 w-full flex flex-col">
            <div className="w-full max-w-2xl mx-auto rounded-t-ds-sheet border-t sm:border border-ds-border bg-ds-surface/98 backdrop-blur-md text-ds-text shadow-[0_-14px_45px_rgba(0,0,0,0.28)] flex flex-col max-h-[60dvh]">
              {/* Header Bar */}
              <div className="px-4 sm:px-5 pt-2 pb-3 border-b border-ds-border shrink-0">
                <div className="flex items-center justify-center gap-1.5 mb-2">
                  <ChevronsUp className="w-3.5 h-3.5 text-ds-gold animate-bounce shrink-0" />
                  <div className="w-12 h-1.5 rounded-full bg-ds-border-strong" />
                  <ChevronsUp className="w-3.5 h-3.5 text-ds-gold animate-bounce shrink-0" />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-ds-base sm:text-ds-lg font-extrabold leading-tight text-ds-text">
                      {tr(lang, 'Choose Vehicle & Fare', 'گاڑی اور کرایہ منتخب کریں')}
                    </h2>
                    <p className="text-ds-2xs text-ds-text-muted mt-0.5 leading-snug">
                      {tr(
                        lang,
                        'Adjust fare with - / + right inside the card and confirm directly',
                        'کارڈ میں ہی - / + سے کرایہ سیٹ کر کے براہِ راست رائیڈ کنفرم کریں'
                      )}
                    </p>
                  </div>
                  {routeResult && (
                    <span className="px-2.5 py-1 rounded-ds-lg text-ds-xs font-mono font-bold bg-ds-surface-alt border border-ds-border text-ds-text shrink-0 tabular-nums">
                      {routeResult.distanceKm} km · ~{routeResult.durationMin}m
                    </span>
                  )}
                </div>
              </div>

              {/* Scrollable Vehicle Cards with Direct Inline -/+ Fare Controls */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-2.5">
                {displayedFleet.map((veh, idx) => {
                  const isSelected = selectedVehicleId === veh.id;
                  const etaMin = estimateVehicleEta(idx);
                  const seats = Number((veh as any).seating_capacity || (veh as any).seats || 4);
                  const vehFare = estimateVehicleFare(veh, estimatedDistanceKm);
                  const cleanVehicleTitle =
                    lang === 'ur'
                      ? veh.name
                      : veh.name.split('·')[0].trim();
                  return (
                    <div
                      key={veh.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedVehicleId(veh.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedVehicleId(veh.id);
                        }
                      }}
                      className={`pr-no-3d cursor-pointer w-full rounded-ds-2xl border-2 p-3 sm:p-3.5 transition-colors space-y-2.5 ${
                        isSelected
                          ? 'border-ds-gold bg-ds-surface-gold/55 shadow-sm'
                          : 'border-ds-border bg-ds-surface-alt hover:border-ds-border-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        {/* Vehicle Image — Full uncropped framing + tap to expand showcase */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedVehicleId(veh.id);
                            setExpandedVehicle(veh);
                          }}
                          aria-label={tr(lang, `View ${cleanVehicleTitle} details`, `${cleanVehicleTitle} کی تفصیل دیکھیں`)}
                          className="pr-no-3d relative w-24 h-16 sm:w-28 sm:h-16 rounded-ds-xl bg-ds-surface/80 border border-ds-border/80 flex items-center justify-center shrink-0 p-1.5 hover:border-ds-gold transition-colors"
                        >
                          {veh.image_url ? (
                            <VehicleImage
                              src={veh.image_url}
                              alt={veh.name}
                              categorySlug={veh.slug}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <CarFront
                              className={`w-6 h-6 ${
                                isSelected ? 'text-ds-gold-deep dark:text-ds-gold-bright' : 'text-ds-text-muted'
                              }`}
                            />
                          )}
                          <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-ds-surface/90 border border-ds-border flex items-center justify-center text-ds-text-muted">
                            <Maximize2 className="w-2.5 h-2.5" />
                          </span>
                        </button>

                        {/* Vehicle Name & Meta */}
                        <div className="min-w-0 flex-1 space-y-0.5 text-start">
                          <div className="flex items-center gap-1.5">
                            <span className="block font-display text-ds-sm sm:text-ds-base font-extrabold leading-tight truncate text-ds-text">
                              {cleanVehicleTitle}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedVehicleId(veh.id);
                                setExpandedVehicle(veh);
                              }}
                              className="pr-no-3d shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-ds-surface border border-ds-border text-[10px] font-bold text-ds-gold-deep dark:text-ds-gold-bright hover:border-ds-gold"
                            >
                              <Info className="w-2.5 h-2.5" />
                              <span>{tr(lang, 'Details', 'تفصیل')}</span>
                            </button>
                          </div>
                          <span className="block text-ds-2xs font-semibold text-ds-text-muted">
                            {seats} {tr(lang, 'seats', 'سیٹیں')} · {etaMin}m · Rs {getGoNowRatePerKm(veh)}/km
                          </span>
                        </div>

                        {/* Price or Check */}
                        <div className="shrink-0 flex items-center gap-2">
                          {!isSelected && (
                            <span className="font-mono font-black text-ds-xs sm:text-ds-sm text-ds-text tabular-nums">
                              Rs. {vehFare.toLocaleString()}
                            </span>
                          )}
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-colors ${
                              isSelected
                                ? 'bg-ds-gold border-ds-gold-deep text-ds-ink'
                                : 'border-ds-border-strong bg-transparent'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                        </div>
                      </div>

                      {/* Direct Inline - / + Fare Controls Inside Selected Card */}
                      {isSelected && (
                        <div className="pt-2 border-t border-ds-border/70 flex items-center justify-between gap-2">
                          <div className="min-w-0 text-start">
                            <span className="block text-ds-2xs font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                              {tr(lang, 'Your Fare Offer', 'آپ کا کرایہ')}
                            </span>
                            <span className="block text-[10px] font-mono text-ds-text-muted tabular-nums">
                              Rs {minAllowedFare.toLocaleString()} – Rs {maxAllowedFare.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50));
                              }}
                              aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                              className="pr-no-3d w-9 h-9 rounded-xl border border-ds-border-strong bg-ds-surface hover:border-ds-gold text-ds-text flex items-center justify-center font-black disabled:opacity-40 transition-colors active:scale-95"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="font-display text-ds-base sm:text-ds-lg font-black tabular-nums min-w-[5.25rem] text-center text-ds-text">
                              Rs {activeOfferFare.toLocaleString()}
                            </span>
                            <button
                              type="button"
                              disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50));
                              }}
                              aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                              className="pr-no-3d w-9 h-9 rounded-xl border border-ds-border-strong bg-ds-surface hover:border-ds-gold text-ds-text flex items-center justify-center font-black disabled:opacity-40 transition-colors active:scale-95"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Sticky Direct Confirm CTA (Skips any extra bill screen) */}
              <div className="px-4 sm:px-5 py-3 border-t border-ds-border bg-ds-surface shrink-0 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={submittingInstant}
                  onClick={handleLaunchInstantSearchNow}
                  className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-5 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm sm:text-ds-base flex items-center justify-center gap-2 shadow-sm transition-colors active:scale-[0.98] disabled:opacity-55"
                >
                  {submittingInstant ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                      <span>{tr(lang, 'Confirming Ride...', 'رائیڈ کنفرم ہو رہی ہے...')}</span>
                    </>
                  ) : (
                    <>
                      <Zap className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {tr(
                          lang,
                          `Confirm Ride · Rs. ${activeOfferFare.toLocaleString()}`,
                          `رائیڈ کنفرم کریں · Rs. ${activeOfferFare.toLocaleString()}`
                        )}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* =================================================================== */}
      {/* PASSENGER HOME MODE 2 & 3: CENTER HERO + STEPS  /  CURVED PODIUM    */}
      {/* Full-bleed map visible behind + floating controls + inline -/+ fare */}
      {/* =================================================================== */}
      {!fullSearchStep && !vehicleStripOpen && homeModeLayout !== 'classic' && (
        <div
          className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none"
          onTouchStart={(e) => {
            swipeStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (swipeStartXRef.current === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? swipeStartXRef.current) - swipeStartXRef.current;
            swipeStartXRef.current = null;
            if (Math.abs(dx) >= 38) {
              cycleSelectedVehicle(dx < 0 ? 1 : -1);
            }
          }}
        >
          <div className="max-w-xl mx-auto w-full px-0 sm:px-3">
            {homeModeLayout === 'center_hero_steps' ? (
              <div className="pr-no-3d pointer-events-auto relative rounded-t-[2rem] sm:rounded-3xl sm:mb-2 border-t sm:border border-ds-border bg-[#FAF5E8]/98 dark:bg-[#101218]/98 backdrop-blur-md text-ds-text shadow-[0_-14px_40px_rgba(13,27,42,0.22)] px-4 pt-4 pb-3.5 space-y-3">
                {/* Clean Unclipped Center Vehicle Hero Card */}
                <div className="relative mx-auto max-w-[20.5rem] w-full rounded-3xl bg-white dark:bg-[#171922] border-2 border-[#E5C158]/80 shadow-[0_14px_34px_rgba(0,0,0,0.18)] p-3.5 text-center space-y-2 overflow-hidden">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => cycleSelectedVehicle(-1)}
                      aria-label={tr(lang, 'Previous vehicle', 'پچھلی گاڑی')}
                      className="pr-no-3d w-8 h-8 rounded-full border border-ds-border bg-ds-surface-alt flex items-center justify-center text-ds-text hover:border-ds-gold shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedVehicle(selectedVehicle)}
                      aria-label={tr(lang, 'View vehicle details & offers', 'گاڑی کی تفصیل اور آفرز دیکھیں')}
                      className="pr-no-3d h-22 flex-1 flex items-center justify-center p-1.5 rounded-2xl overflow-hidden bg-ds-surface-alt/65 dark:bg-[#11131B] hover:bg-ds-surface-alt transition-colors"
                    >
                      {selectedVehicle.image_url ? (
                        <VehicleImage
                          src={selectedVehicle.image_url}
                          alt={selectedVehicle.name}
                          categorySlug={selectedVehicle.slug}
                          className="h-20 w-full max-w-[10.5rem] object-contain"
                        />
                      ) : (
                        <CarFront className="w-10 h-10 text-ds-gold" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => cycleSelectedVehicle(1)}
                      aria-label={tr(lang, 'Next vehicle', 'اگلی گاڑی')}
                      className="pr-no-3d w-8 h-8 rounded-full border border-ds-border bg-ds-surface-alt flex items-center justify-center text-ds-text hover:border-ds-gold shrink-0"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <h3 className="font-display text-base sm:text-lg font-extrabold text-ds-text truncate">
                      {lang === 'ur' ? selectedVehicle.name : selectedVehicle.name.split('·')[0].trim()}
                    </h3>

                    {/* Inline - / + Fare Adjuster Inside Hero Card */}
                    <div className="mt-1.5 flex items-center justify-center gap-2.5">
                      <button
                        type="button"
                        disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                        onClick={() => setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50))}
                        aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                        className="pr-no-3d w-8 h-8 rounded-xl border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-35 active:scale-95"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-display text-xl sm:text-2xl font-black text-ds-text tabular-nums">
                        Rs. {activeOfferFare.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                        onClick={() => setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50))}
                        aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                        className="pr-no-3d w-8 h-8 rounded-xl border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-35 active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold text-ds-text-muted">
                    <span className="px-2 py-0.5 rounded-full bg-ds-surface-alt border border-ds-border">
                      {Number((selectedVehicle as any).seating_capacity || (selectedVehicle as any).seats || 4)} {tr(lang, 'Seats', 'سیٹیں')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-ds-surface-alt border border-ds-border">
                      {estimateVehicleEta(selectedVehicleIdx)} min
                    </span>
                    <span className="px-3 py-0.5 rounded-full bg-[#FDE68A] text-[#0D0D10] font-extrabold">
                      {tr(lang, 'Selected', 'منتخب')}
                    </span>
                  </div>
                </div>

                {/* 3-Step Mini Journey Timeline */}
                <div className="grid grid-cols-3 gap-2 items-center text-center pt-0.5">
                  <button
                    type="button"
                    onClick={() => openFullScreenSearch('pickup')}
                    className="pr-no-3d flex flex-col items-center gap-1"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#FDE68A] border border-[#D4A017]/60 text-[#0D0D10] flex items-center justify-center">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-extrabold text-ds-text leading-none">
                      {tr(lang, 'Step 1 · Map', 'مرحلہ 1 · میپ')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => cycleSelectedVehicle(1)}
                    className="pr-no-3d flex flex-col items-center gap-1"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#F4C430] border border-[#B8860B] text-[#0D0D10] flex items-center justify-center shadow-xs">
                      <CarFront className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-extrabold text-ds-text leading-none">
                      {tr(lang, 'Step 2 · Car', 'مرحلہ 2 · گاڑی')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => (dropoff ? handleLaunchInstantSearchNow() : openFullScreenSearch('dropoff'))}
                    className="pr-no-3d flex flex-col items-center gap-1"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#FDE68A] border border-[#D4A017]/60 text-[#0D0D10] flex items-center justify-center">
                      <Check className="w-4 h-4 stroke-[2.75]" />
                    </span>
                    <span className="text-[11px] font-extrabold text-ds-text leading-none">
                      {tr(lang, 'Step 3 · Confirm', 'مرحلہ 3 · کنفرم')}
                    </span>
                  </button>
                </div>

                {/* Swipe Hint + Next Car Preview Chip */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowLeft className="w-4 h-4 text-[#D4A017] shrink-0" />
                    <span className="text-xs font-black uppercase tracking-wide text-ds-text truncate">
                      {tr(lang, 'Swipe or tap to change car', 'گاڑی بدلنے کے لیے سوائپ یا کلک کریں')}
                    </span>
                  </div>

                  {displayedFleet.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSelectedVehicleId(nextPreviewVehicle.id)}
                      className="pr-no-3d shrink-0 rounded-xl bg-white dark:bg-[#171922] border border-ds-border px-2.5 py-1.5 flex items-center gap-2 shadow-xs hover:border-ds-gold"
                    >
                      <span className="w-11 h-7 flex items-center justify-center overflow-hidden">
                        {nextPreviewVehicle.image_url ? (
                          <VehicleImage
                            src={nextPreviewVehicle.image_url}
                            alt={nextPreviewVehicle.name}
                            categorySlug={nextPreviewVehicle.slug}
                            className="w-11 h-7 object-contain"
                          />
                        ) : (
                          <CarFront className="w-4 h-4 text-ds-gold" />
                        )}
                      </span>
                      <div className="text-start leading-tight">
                        <span className="block text-[10px] font-bold text-ds-text-muted">
                          {tr(lang, 'Next', 'اگلی')}: {nextPreviewVehicle.name.split('·')[0].trim()}
                        </span>
                        <span className="block font-mono text-[10px] font-extrabold text-ds-text">
                          Rs. {estimateVehicleFare(nextPreviewVehicle, estimatedDistanceKm).toLocaleString()}
                        </span>
                      </div>
                    </button>
                  )}
                </div>

                {/* Direct Confirm CTA */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0 flex">
                    <button
                      type="button"
                      disabled={submittingInstant}
                      onClick={() => (dropoff ? handleLaunchInstantSearchNow() : openFullScreenSearch('pickup'))}
                      className={`pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-ds-cta ${
                        showInlineAiBtn ? 'ps-4 pe-28' : 'px-5'
                      } py-3 rounded-2xl bg-[#F4C430] hover:bg-[#FFD84D] text-[#09090C] font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-md active:scale-[0.98] disabled:opacity-55`}
                    >
                      {submittingInstant ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>{tr(lang, 'Confirming Ride...', 'رائیڈ کنفرم ہو رہی ہے...')}</span>
                        </>
                      ) : (
                        <span>
                          {dropoff
                            ? tr(
                                lang,
                                `Confirm Ride · Rs. ${activeOfferFare.toLocaleString()}`,
                                `رائیڈ کنفرم کریں · Rs. ${activeOfferFare.toLocaleString()}`
                              )
                            : tr(lang, 'Set Pickup & Drop-off', 'پک اپ اور منزل منتخب کریں')}
                        </span>
                      )}
                    </button>
                    {showInlineAiBtn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'));
                        }}
                        aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس')}
                        className={`pr-no-3d pr-no-recolor absolute end-1.5 top-1/2 -translate-y-[54%] z-10 min-w-[4.75rem] px-3.5 py-2 rounded-xl border text-sm font-black inline-flex items-center justify-center gap-1.5 shadow-[0_6px_14px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,225,125,0.45)] hover:brightness-110 active:translate-y-[-48%] active:scale-95 transition-all ${
                          liveVoiceState === 'live'
                            ? 'border-white bg-red-600 text-white animate-pulse'
                            : liveVoiceState === 'connecting'
                            ? 'border-white bg-amber-400 text-[#09090C]'
                            : 'border-[#FFE17D] bg-[#0D0D10] text-[#F4C430]'
                        }`}
                      >
                        {liveVoiceState === 'connecting' ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : liveVoiceState === 'live' ? (
                          <PhoneOff className="w-4 h-4 shrink-0" />
                        ) : (
                          <Mic className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {liveVoiceState === 'live'
                            ? tr(lang, 'Stop', 'بند')
                            : tr(lang, 'AI', 'اے آئی')}
                        </span>
                      </button>
                    )}
                  </div>
                  {dropoff && (
                    <button
                      type="button"
                      onClick={() => setVehicleStripOpen(true)}
                      className="pr-no-3d min-h-ds-cta px-3.5 rounded-2xl border border-ds-border-strong bg-ds-surface text-ds-text text-xs font-extrabold shrink-0"
                    >
                      {tr(lang, 'All', 'سب')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* CURVED PODIUM MODE — 5-Car Stepped 3D Arc Showcase (Attachment 5) */
              <div
                onTouchStart={(e) => {
                  (e.currentTarget as HTMLDivElement & { _swipeStartX?: number })._swipeStartX =
                    e.touches[0]?.clientX ?? 0;
                }}
                onTouchEnd={(e) => {
                  const startX =
                    (e.currentTarget as HTMLDivElement & { _swipeStartX?: number })._swipeStartX ?? 0;
                  const endX = e.changedTouches[0]?.clientX ?? 0;
                  const dx = endX - startX;
                  if (Math.abs(dx) >= 36 && displayedFleet.length > 1) {
                    const nextIdx =
                      (selectedVehicleIdx + (dx < 0 ? 1 : -1) + displayedFleet.length) %
                      displayedFleet.length;
                    setSelectedVehicleId(displayedFleet[nextIdx].id);
                  }
                }}
                className="pr-no-3d pointer-events-auto relative rounded-t-[2rem] sm:rounded-3xl sm:mb-2 border-t sm:border border-[#E8D8B5]/80 dark:border-ds-border bg-gradient-to-b from-[#FAF5EA] via-[#F7EFE0] to-[#F4EBD7] dark:from-[#12141B] dark:via-[#0E1016] dark:to-[#0A0B0F] text-ds-text shadow-[0_-16px_42px_rgba(13,27,42,0.22)] px-2 sm:px-4 pt-4 sm:pt-6 pb-3 space-y-2 overflow-hidden"
              >
                {/* 5-Slot Cleanly Aligned Vehicle Podium (Straight, unclipped top borders) */}
                <div className="relative flex items-stretch justify-center gap-1 sm:gap-2 px-0.5">
                  {[-2, -1, 0, 1, 2].map((offset) => {
                    const count = displayedFleet.length;
                    if (count === 0) return null;
                    if (count < 5 && Math.abs(offset) > Math.floor((count - 1) / 2)) {
                      return null;
                    }
                    const idx = (selectedVehicleIdx + offset + count) % count;
                    const veh = displayedFleet[idx];
                    const isCenter = offset === 0;
                    const vehPrice = estimateVehicleFare(veh, estimatedDistanceKm);
                    const baseName = veh.name.split('·')[0].trim();
                    const urduPart = veh.name.includes('·') ? veh.name.split('·')[1]?.trim() : '';
                    const seatCount = Number((veh as any).seating_capacity || (veh as any).seats || 4);
                    const hasAc = !veh.slug.includes('bike') && !veh.slug.includes('rickshaw');
                    const bagsCount = veh.slug.includes('suv') || veh.slug.includes('van') ? 4 : veh.slug.includes('bike') ? 1 : 3;

                    if (isCenter) {
                      return (
                        <div
                          key={`podium-center-${veh.id}`}
                          className="z-30 w-[12.25rem] sm:w-[15rem] shrink-0 rounded-[1.5rem] bg-white dark:bg-[#171A24] border border-[#EFE2C2] dark:border-[#E5C158]/50 shadow-[0_18px_38px_-12px_rgba(15,23,42,0.24)] px-2.5 sm:px-3.5 pt-2.5 pb-3 text-center space-y-1.5 relative overflow-hidden"
                        >
                          {/* Contained Center Vehicle Image — Tap to view full showcase & offers */}
                          <button
                            type="button"
                            onClick={() => setExpandedVehicle(veh)}
                            aria-label={tr(lang, 'View vehicle details & offers', 'گاڑی کی تفصیل اور آفرز دیکھیں')}
                            className="pr-no-3d h-20 sm:h-24 w-full flex items-center justify-center overflow-hidden rounded-xl bg-ds-surface-alt/65 dark:bg-[#11131B] p-1.5"
                          >
                            {veh.image_url ? (
                              <VehicleImage
                                src={veh.image_url}
                                alt={veh.name}
                                categorySlug={veh.slug}
                                className="h-full w-full object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.18)]"
                              />
                            ) : (
                              <CarFront className="w-10 h-10 text-ds-gold" />
                            )}
                          </button>

                          {/* Vehicle Name (English • Urdu) */}
                          <span className="block font-display text-[13px] sm:text-[15px] font-extrabold text-ds-text truncate leading-tight">
                            {urduPart ? `${baseName} • ${urduPart}` : baseName}
                          </span>

                          {/* Bold Price + Inline - / + Offer Adjuster */}
                          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                            <button
                              type="button"
                              disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                              onClick={() => setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50))}
                              aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                              className="pr-no-3d w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-35 active:scale-95"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-display text-lg sm:text-[1.45rem] font-black text-ds-text tabular-nums tracking-tight leading-none">
                              Rs. {activeOfferFare.toLocaleString()}
                            </span>
                            <button
                              type="button"
                              disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                              onClick={() => setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50))}
                              aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                              className="pr-no-3d w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-35 active:scale-95"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          {/* Spec Chips Row: Seats | AC | Bags */}
                          <div className="flex items-center justify-center gap-1 text-[9.5px] sm:text-[10.5px] font-bold text-ds-text-muted flex-wrap">
                            <span className="px-1.5 py-0.5 rounded-md bg-[#F4F2EC] dark:bg-white/10 text-ds-text/80">
                              {seatCount} {tr(lang, 'Seats', 'سیٹیں')}
                            </span>
                            {hasAc && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[#F4F2EC] dark:bg-white/10 text-ds-text/80">
                                AC
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded-md bg-[#F4F2EC] dark:bg-white/10 text-ds-text/80">
                              {bagsCount} {tr(lang, 'Bags', 'بیگ')}
                            </span>
                          </div>

                          {/* Warm Gold Selected Pill */}
                          <div className="pt-0.5 flex justify-center">
                            <span className="inline-flex items-center px-3.5 py-0.5 rounded-full bg-[#FBE08B] text-[#1A160C] text-[10.5px] font-extrabold shadow-xs">
                              {tr(lang, 'Selected', 'منتخب')}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const isOuter = Math.abs(offset) === 2;
                    return (
                      <button
                        key={`podium-side-${offset}-${veh.id}`}
                        type="button"
                        onClick={() => setSelectedVehicleId(veh.id)}
                        className={`pr-no-3d relative rounded-2xl bg-[#FFFDF8]/92 dark:bg-[#171A24]/90 border border-[#EAE0C9] dark:border-white/12 shadow-[0_10px_22px_-10px_rgba(0,0,0,0.2)] px-1.5 py-2 text-center transition-all hover:border-ds-gold flex flex-col items-center justify-center overflow-hidden ${
                          isOuter
                            ? 'z-10 w-[3.6rem] sm:w-[5.25rem] opacity-85 shrink'
                            : 'z-20 w-[4.45rem] sm:w-[6rem] opacity-95 shrink-0'
                        }`}
                      >
                        <div className="h-11 sm:h-13 w-full flex items-center justify-center rounded-xl overflow-hidden bg-ds-surface-alt/55 dark:bg-[#11131B] p-0.5">
                          {veh.image_url ? (
                            <VehicleImage
                              src={veh.image_url}
                              alt={veh.name}
                              categorySlug={veh.slug}
                              className="h-full w-full object-contain drop-shadow-xs"
                            />
                          ) : (
                            <CarFront className="w-5 h-5 text-ds-text-muted" />
                          )}
                        </div>
                        <span className="block text-[9.5px] sm:text-[11px] font-extrabold text-ds-text truncate max-w-full mt-1 leading-tight">
                          {baseName}
                        </span>
                        <span className="block font-mono text-[8.5px] sm:text-[10px] font-bold text-ds-text-muted tabular-nums leading-tight">
                          Rs. {vehPrice.toLocaleString()}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Delicate Curved Golden Arc Line */}
                <div className="relative h-3 w-full overflow-hidden pointer-events-none -mt-1">
                  <svg viewBox="0 0 360 18" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
                    <path
                      d="M 10 15 Q 180 -3 350 15"
                      fill="none"
                      stroke="#D4A017"
                      strokeOpacity="0.55"
                      strokeWidth="1.4"
                    />
                  </svg>
                </div>

                <p className="text-center text-[11px] sm:text-xs font-semibold text-ds-text-muted -mt-1">
                  ← {tr(lang, 'Swipe Left to see more cars', 'مزید گاڑیاں دیکھنے کے لیے بائیں سوائپ کریں')}
                </p>

                <div className="flex items-center gap-2 pt-0.5">
                  <div className="relative flex-1 min-w-0 flex">
                    <button
                      type="button"
                      disabled={submittingInstant}
                      onClick={() => (dropoff ? handleLaunchInstantSearchNow() : openFullScreenSearch('pickup'))}
                      className={`pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-ds-cta ${
                        showInlineAiBtn ? 'ps-4 pe-28' : 'px-5'
                      } py-3 rounded-full bg-gradient-to-r from-[#F9DD82] via-[#F4C847] to-[#E9B930] hover:brightness-105 text-[#14120C] font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(212,160,23,0.55)] active:scale-[0.98] disabled:opacity-55 transition-all`}
                    >
                      {submittingInstant ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>{tr(lang, 'Confirming Ride...', 'رائیڈ کنفرم ہو رہی ہے...')}</span>
                        </>
                      ) : (
                        <span>
                          {dropoff
                            ? tr(
                                lang,
                                `Confirm & View Fare · Rs. ${activeOfferFare.toLocaleString()}`,
                                `کنفرم کریں اور کرایہ دیکھیں · Rs. ${activeOfferFare.toLocaleString()}`
                              )
                            : tr(lang, 'Confirm & View Fare', 'پک اپ اور منزل منتخب کریں')}
                        </span>
                      )}
                    </button>
                    {showInlineAiBtn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'));
                        }}
                        aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس')}
                        className={`pr-no-3d pr-no-recolor absolute end-1.5 top-1/2 -translate-y-[54%] z-10 min-w-[4.75rem] px-3.5 py-2 rounded-full border text-sm font-black inline-flex items-center justify-center gap-1.5 shadow-[0_6px_14px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,225,125,0.45)] hover:brightness-110 active:translate-y-[-48%] active:scale-95 transition-all ${
                          liveVoiceState === 'live'
                            ? 'border-white bg-red-600 text-white animate-pulse'
                            : liveVoiceState === 'connecting'
                            ? 'border-white bg-amber-400 text-[#09090C]'
                            : 'border-[#FFE17D] bg-[#0D0D10] text-[#F4C430]'
                        }`}
                      >
                        {liveVoiceState === 'connecting' ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : liveVoiceState === 'live' ? (
                          <PhoneOff className="w-4 h-4 shrink-0" />
                        ) : (
                          <Mic className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {liveVoiceState === 'live'
                            ? tr(lang, 'Stop', 'بند')
                            : tr(lang, 'AI', 'اے آئی')}
                        </span>
                      </button>
                    )}
                  </div>
                  {dropoff && (
                    <button
                      type="button"
                      onClick={() => setVehicleStripOpen(true)}
                      className="pr-no-3d min-h-ds-cta px-3.5 rounded-full border border-ds-border-strong bg-ds-surface text-ds-text text-xs font-extrabold shrink-0"
                    >
                      {tr(lang, 'All', 'سب')}
                    </button>
                  )}
                </div>

                {/* Carousel Pagination Dots */}
                <div className="flex items-center justify-center gap-1.5 pt-0.5">
                  {displayedFleet.slice(0, 6).map((v) => (
                    <button
                      key={`dot-${v.id}`}
                      type="button"
                      aria-label={v.name}
                      onClick={() => setSelectedVehicleId(v.id)}
                      className={`h-1.5 rounded-full transition-all ${
                        v.id === selectedVehicle.id ? 'w-4 bg-[#E6B830]' : 'w-1.5 bg-zinc-400/55'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* DEFAULT HOME BOTTOM DRAGGABLE SHEET (CLASSIC MODE)                   */}
      {/* =================================================================== */}
      {!fullSearchStep && !vehicleStripOpen && homeModeLayout === 'classic' && (
        <div
          className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none transition-transform duration-200 ease-out"
          style={{
            transform: dragOffsetPx !== 0 ? `translateY(${dragOffsetPx}px)` : undefined,
          }}
        >
          <div className="max-w-xl mx-auto w-full px-0 sm:px-3">
            {/* DRAGGABLE / EXPANDABLE SELECT RIDE BOTTOM SHEET */}
            <div
              className={`pr-no-3d pointer-events-auto w-full rounded-t-ds-sheet sm:rounded-ds-3xl sm:mb-2 shadow-[0_-10px_35px_rgba(13,27,42,0.22)] border-t sm:border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text flex flex-col transition-all duration-250 ease-out ${
                sheetSnap === 'expanded' ? 'max-h-[72dvh]' : ''
              }`}
            >
              {/* INTERACTIVE DRAG HANDLE BAR */}
              <div
                onPointerDown={handleSheetPointerDown}
                onPointerMove={handleSheetPointerMove}
                onPointerUp={handleSheetPointerUp}
                onPointerCancel={handleSheetPointerUp}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSheetSnap((prev) =>
                      prev === 'default' ? 'expanded' : prev === 'expanded' ? 'collapsed' : 'default'
                    );
                  }
                }}
                aria-label={tr(lang, 'Slide sheet up or down', 'شیٹ کو اوپر یا نیچے سلائیڈ کریں')}
                className="touch-none cursor-grab active:cursor-grabbing w-full pt-2 pb-1 flex flex-col items-center justify-center gap-0.5 shrink-0"
              >
                <div className="flex items-center justify-center gap-1.5">
                  <ChevronsUp className="w-3.5 h-3.5 text-ds-gold animate-bounce shrink-0" />
                  <div className="w-12 h-1.5 rounded-full bg-ds-border-strong" />
                  <ChevronsUp className="w-3.5 h-3.5 text-ds-gold animate-bounce shrink-0" />
                </div>
              </div>

              {sheetSnap === 'collapsed' ? (
                <div className="px-4 sm:px-5 pb-4 pt-1 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSheetSnap('default')}
                    className="pr-no-3d flex-1 min-w-0 flex items-center gap-3 text-start"
                  >
                    <div className="w-10 h-10 rounded-ds-xl bg-ds-surface-gold border border-ds-gold/40 flex items-center justify-center shrink-0">
                      <ChevronsUp className="w-5 h-5 text-ds-gold-deep dark:text-ds-gold-bright animate-bounce" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-ds-sm font-extrabold leading-tight truncate text-ds-text">
                        {selectedVehicle.name.split('·')[0].split('(')[0].trim()} · Rs {activeOfferFare.toLocaleString()}
                      </span>
                      <span className="block text-ds-micro text-ds-text-muted truncate mt-0.5">
                        {tr(lang, 'Swipe up for vehicles & drivers', 'گاڑیاں اور ڈرائیورز کے لیے اوپر کھینچیں')}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={submittingInstant}
                    onClick={() => (dropoff ? handleLaunchInstantSearchNow() : openFullScreenSearch('pickup'))}
                    className="pr-no-3d pr-no-recolor pr-on-accent shrink-0 min-h-ds-touch px-4 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-xs inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-55"
                  >
                    <span>
                      {dropoff
                        ? tr(lang, 'Confirm', 'کنفرم')
                        : tr(lang, 'Continue', 'جاری رکھیں')}
                    </span>
                    <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              ) : (
                <div className="px-4 sm:px-5 pb-3.5 space-y-3 overflow-y-auto overscroll-contain">
                  {/* Sheet Header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <h2 className="font-display text-ds-md sm:text-ds-lg font-extrabold tracking-tight leading-tight text-ds-text">
                        {tr(lang, 'Select Ride', 'سواری منتخب کریں')}
                      </h2>
                      {dropoff && routeResult && (
                        <span className="text-ds-micro font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                          {routeResult.distanceKm} km · ~{routeResult.durationMin}m
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {dropoff && (
                        <button
                          type="button"
                          onClick={() => setVehicleStripOpen(true)}
                          className="pr-no-3d min-h-ds-touch-xs px-2.5 py-1 rounded-ds-lg border border-ds-gold/60 bg-ds-surface-gold text-ds-text text-ds-micro font-extrabold inline-flex items-center gap-1 transition-colors"
                        >
                          <CarFront className="w-3.5 h-3.5 text-ds-gold-deep dark:text-ds-gold-bright" />
                          <span>{tr(lang, 'List', 'لسٹ')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setSheetSnap((prev) => (prev === 'expanded' ? 'default' : 'expanded'))
                        }
                        className="pr-no-3d min-h-ds-touch-xs px-3 py-1 rounded-ds-lg border border-ds-border bg-ds-surface-alt text-ds-text text-ds-micro font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <RouteIcon className="w-3.5 h-3.5 text-ds-gold" />
                        <span>{tr(lang, 'Drivers', 'ڈرائیورز')}</span>
                        {sheetSnap === 'expanded' ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setSheetSnap('collapsed')}
                        aria-label={tr(lang, 'Minimize sheet to view open map', 'میپ دیکھنے کے لیے نیچے کریں')}
                        className="pr-no-3d w-8 h-8 rounded-ds-lg border border-ds-border bg-ds-surface-alt text-ds-text flex items-center justify-center transition-colors"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Horizontal Preview Cards — Uncropped Car Framing + Tap-to-Expand Details & Offers */}
                  <div className="flex gap-2.5 overflow-x-auto pb-1.5 -mx-1 px-2 scroll-px-2 snap-x">
                    {displayedFleet.map((veh, idx) => {
                      const selected = selectedVehicleId === veh.id;
                      const etaMin = estimateVehicleEta(idx);
                      const vehFare = estimateVehicleFare(veh, estimatedDistanceKm);
                      const shortName = veh.name.split('·')[0].split('(')[0].trim();
                      return (
                        <div
                          key={veh.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            if (selected) {
                              setExpandedVehicle(veh);
                            } else {
                              setSelectedVehicleId(veh.id);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (selected) {
                                setExpandedVehicle(veh);
                              } else {
                                setSelectedVehicleId(veh.id);
                              }
                            }
                          }}
                          className={`pr-no-3d snap-start cursor-pointer relative ${
                            selected ? 'min-w-[12.25rem]' : 'min-w-[9.5rem]'
                          } flex-1 rounded-ds-2xl border-2 p-2.5 text-start transition-all shrink-0 space-y-1.5 ${
                            selected
                              ? 'border-ds-gold bg-ds-surface-gold/55 shadow-xs'
                              : 'border-ds-border bg-ds-surface-alt hover:border-ds-border-strong'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="h-14 w-24 flex items-center justify-center shrink-0 p-0.5">
                              {veh.image_url ? (
                                <VehicleImage
                                  src={veh.image_url}
                                  alt={veh.name}
                                  categorySlug={veh.slug}
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <CarFront
                                  className={`w-7 h-7 ${
                                    selected ? 'text-ds-gold-deep dark:text-ds-gold-bright' : 'text-ds-text-muted'
                                  }`}
                                />
                              )}
                            </div>

                            <div className="flex flex-col items-end justify-between gap-1.5 shrink-0">
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center border-2 shrink-0 ${
                                  selected
                                    ? 'bg-ds-gold border-ds-gold-deep text-ds-ink'
                                    : 'border-ds-border-strong bg-transparent'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                              {selected && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedVehicle(veh);
                                  }}
                                  className="pr-no-3d inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-ds-surface border border-ds-gold/60 text-[10px] font-extrabold text-ds-gold-deep dark:text-ds-gold-bright hover:bg-ds-surface-gold transition-colors"
                                >
                                  <Maximize2 className="w-2.5 h-2.5" />
                                  <span>{tr(lang, 'Offers', 'تفصیل')}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-display text-ds-xs font-extrabold leading-tight truncate text-ds-text">
                                {shortName}
                              </span>
                              <span className="text-[10px] font-semibold text-ds-text-muted shrink-0">
                                {etaMin}m
                              </span>
                            </div>

                            {selected && dropoff ? (
                              <div className="flex items-center justify-between gap-1 pt-0.5">
                                <button
                                  type="button"
                                  disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50));
                                  }}
                                  aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                                  className="pr-no-3d w-7 h-7 rounded-lg border border-ds-border-strong bg-ds-surface text-ds-text flex items-center justify-center disabled:opacity-40 active:scale-95"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="font-mono font-black text-ds-xs text-ds-text tabular-nums">
                                  Rs {activeOfferFare.toLocaleString()}
                                </span>
                                <button
                                  type="button"
                                  disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50));
                                  }}
                                  aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                                  className="pr-no-3d w-7 h-7 rounded-lg border border-ds-border-strong bg-ds-surface text-ds-text flex items-center justify-center disabled:opacity-40 active:scale-95"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="block font-mono font-black text-ds-2xs text-ds-text tabular-nums leading-tight">
                                Rs. {vehFare.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* SINGLE FULL-WIDTH DIRECT CONFIRM / CONTINUE BUTTON + INLINE AI LAUNCHER */}
                  <div className="relative w-full">
                    <button
                      type="button"
                      disabled={submittingInstant}
                      onClick={() => (dropoff ? handleLaunchInstantSearchNow() : openFullScreenSearch('pickup'))}
                      className={`pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta ${
                        showInlineAiBtn ? 'ps-4 pe-28' : 'px-5'
                      } py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm sm:text-ds-base flex items-center justify-center gap-2 shadow-sm transition-colors active:scale-[0.98] disabled:opacity-55`}
                    >
                      {submittingInstant ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>{tr(lang, 'Confirming Ride...', 'رائیڈ کنفرم ہو رہی ہے...')}</span>
                        </>
                      ) : (
                        <>
                          <span>
                            {dropoff
                              ? tr(
                                  lang,
                                  `Confirm Ride · Rs. ${activeOfferFare.toLocaleString()}`,
                                  `رائیڈ کنفرم کریں · Rs. ${activeOfferFare.toLocaleString()}`
                                )
                              : tr(lang, 'Set Pickup & Drop-off', 'پک اپ اور منزل منتخب کریں')}
                          </span>
                          <ArrowRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </>
                      )}
                    </button>
                    {showInlineAiBtn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'));
                        }}
                        aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس')}
                        className={`pr-no-3d pr-no-recolor absolute end-1.5 top-1/2 -translate-y-[54%] z-10 min-w-[4.75rem] px-3.5 py-2 rounded-xl border text-sm font-black inline-flex items-center justify-center gap-1.5 shadow-[0_6px_14px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,225,125,0.45)] hover:brightness-110 active:translate-y-[-48%] active:scale-95 transition-all ${
                          liveVoiceState === 'live'
                            ? 'border-white bg-red-600 text-white animate-pulse'
                            : liveVoiceState === 'connecting'
                            ? 'border-white bg-amber-400 text-[#09090C]'
                            : 'border-[#FFE17D] bg-[#0D0D10] text-[#F4C430]'
                        }`}
                      >
                        {liveVoiceState === 'connecting' ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : liveVoiceState === 'live' ? (
                          <PhoneOff className="w-4 h-4 shrink-0" />
                        ) : (
                          <Mic className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {liveVoiceState === 'live'
                            ? tr(lang, 'Stop', 'بند')
                            : tr(lang, 'AI', 'اے آئی')}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* EXPANDED DRAWER CONTENT */}
                  {sheetSnap === 'expanded' && (
                    <div className="pt-2 border-t border-zinc-200/70 dark:border-white/10 space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={onOpenRouteBrowser}
                          className={`pr-no-3d rounded-2xl border p-3 text-start space-y-1 ${
                            isDark
                              ? 'bg-ds-obsidian-elevated border-white/10 text-white'
                              : 'bg-zinc-50 border-zinc-200 text-ds-text'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-ds-gold">
                            <Users className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Browse All Routes', 'تمام روٹس دیکھیں')}</span>
                          </div>
                          <p className="text-ds-micro text-zinc-400 leading-snug">
                            {tr(lang, 'Compare verified captains & seats', 'تصدیق شدہ کیپٹنز اور سیٹیں دیکھیں')}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => onPublishCustomRide(dropoff?.label || pickup?.label)}
                          className={`pr-no-3d rounded-2xl border p-3 text-start space-y-1 ${
                            isDark
                              ? 'bg-ds-obsidian-elevated border-white/10 text-white'
                              : 'bg-zinc-50 border-zinc-200 text-ds-text'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-500">
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Publish Your Ride', 'اپنی سواری پبلش کریں')}</span>
                          </div>
                          <p className="text-ds-micro text-zinc-400 leading-snug">
                            {tr(lang, 'Let nearby captains send offers', 'قریبی کیپٹنز سے آفرز حاصل کریں')}
                          </p>
                        </button>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5 tabular-nums">
                            <Sparkles className="w-3.5 h-3.5 text-[#D4A017]" />
                            {tr(
                              lang,
                              `Active Driver Routes (${liveDriverRoutes.length})`,
                              `فعال ڈرائیور روٹس (${liveDriverRoutes.length})`
                            )}
                          </span>
                          {loadingRoutes && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4A017]" />}
                        </div>

                        {liveDriverRoutes.length > 0 ? (
                          <div className="space-y-2.5">
                            {liveDriverRoutes.map((rt) => (
                              <DriverRouteCard
                                key={rt.id}
                                route={rt}
                                lang={lang}
                                mode="passenger"
                                fleetCategories={config?.fleet || []}
                                onViewDetails={(selected) => setPreviewDriverRoute(selected)}
                              />
                            ))}
                          </div>
                        ) : !loadingRoutes ? (
                          <div
                            className={`rounded-2xl border p-3.5 text-center space-y-2 ${
                              isDark
                                ? 'bg-ds-obsidian-elevated border-white/10 text-zinc-300'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                            }`}
                          >
                            <p className="text-xs font-semibold">
                              {tr(
                                lang,
                                'No fixed driver route matched yet. Tap Continue or Schedule to request instant captains.',
                                'ابھی کوئی فکس روٹ نہیں ملا۔ فوری کیپٹن یا شیڈول کے لیے جاری رکھیں دبائیں۔'
                              )}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expanded Vehicle Showcase & Offers Modal */}
      {expandedVehicle && (() => {
        const veh = expandedVehicle;
        const vehIndex = Math.max(0, displayedFleet.findIndex((f) => f.id === veh.id));
        const etaMin = estimateVehicleEta(vehIndex);
        const seats = Number((veh as any).seating_capacity || (veh as any).seats || 4);
        const isBikeOrRickshaw = veh.slug.includes('bike') || veh.slug.includes('rickshaw');
        const luggageCount = veh.slug.includes('suv') || veh.slug.includes('van') ? 4 : isBikeOrRickshaw ? 1 : 3;
        const ratePerKm = getGoNowRatePerKm(veh);
        const vehEstimate = estimateVehicleFare(veh, estimatedDistanceKm);
        const isSelectedVeh = selectedVehicleId === veh.id;
        const displayFare = isSelectedVeh ? activeOfferFare : vehEstimate;
        const matchingRoutes = liveDriverRoutes.filter(
          (rt) => rt.vehicle_category_id === veh.id || rt.vehicle_name.toLowerCase().includes(veh.slug.toLowerCase())
        );

        return (
          <div
            className="fixed inset-0 z-[1300] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setExpandedVehicle(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-ds-surface text-ds-text border border-ds-border-strong shadow-2xl flex flex-col"
            >
              {/* Drag indicator on mobile */}
              <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                <div className="w-10 h-1 rounded-full bg-ds-border-strong" />
              </div>

              {/* Header */}
              <div className="px-5 pt-3.5 pb-2 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 pr-2 space-y-0.5">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                    {tr(lang, 'Vehicle Showcase & Ride Offers', 'گاڑی کی مکمل تفصیل اور آفرز')}
                  </span>
                  <h3 className="font-display text-base sm:text-lg font-black text-ds-text leading-snug break-words">
                    {veh.name}
                  </h3>
                  {veh.models && (
                    <p className="text-[11px] text-ds-text-muted leading-tight">{veh.models}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedVehicle(null)}
                  aria-label={tr(lang, 'Close', 'بند کریں')}
                  className="pr-no-3d w-9 h-9 rounded-full border border-ds-border bg-ds-surface-alt text-ds-text flex items-center justify-center shrink-0 hover:border-ds-gold"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Full-Bleed Balanced Vehicle Display (Edge-to-Edge Even Framing) */}
              <div className="mx-5 my-2 rounded-2xl border border-ds-border bg-ds-surface dark:bg-[#12141E] aspect-[16/10] overflow-hidden relative flex items-center justify-center shadow-2xs">
                {veh.image_url ? (
                  <VehicleImage
                    src={veh.image_url}
                    alt={veh.name}
                    categorySlug={veh.slug}
                    className="w-full h-full object-cover object-center !rounded-none"
                  />
                ) : (
                  <CarFront className="w-16 h-16 text-ds-gold" />
                )}
              </div>

              {/* Specs Strip */}
              <div className="px-5 py-2 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-ds-border bg-ds-surface-alt p-2.5 text-center">
                  <span className="block text-[10px] font-bold uppercase text-ds-text-muted">
                    {tr(lang, 'Seats', 'سیٹیں')}
                  </span>
                  <span className="font-display text-sm font-black text-ds-text">{seats}</span>
                </div>
                <div className="rounded-xl border border-ds-border bg-ds-surface-alt p-2.5 text-center">
                  <span className="block text-[10px] font-bold uppercase text-ds-text-muted">
                    {tr(lang, 'Luggage', 'سامان')}
                  </span>
                  <span className="font-display text-sm font-black text-ds-text">
                    {luggageCount} {tr(lang, 'bags', 'بیگ')}
                  </span>
                </div>
                <div className="rounded-xl border border-ds-border bg-ds-surface-alt p-2.5 text-center">
                  <span className="block text-[10px] font-bold uppercase text-ds-text-muted">
                    {tr(lang, 'Rate / ETA', 'ریٹ / آمد')}
                  </span>
                  <span className="font-mono text-xs font-black text-ds-text">
                    Rs {ratePerKm}/km · {etaMin}m
                  </span>
                </div>
              </div>

              {/* Included Ride Standards & Facilities */}
              <div className="px-5 py-2.5 space-y-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-ds-text-muted">
                  {tr(lang, 'What This Ride Offers', 'اس رائیڈ میں شامل سہولیات')}
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2 rounded-xl border border-ds-border bg-ds-surface-alt px-3 py-2">
                    <Snowflake className="w-4 h-4 text-sky-500 shrink-0" />
                    <span className="font-semibold text-ds-text">
                      {isBikeOrRickshaw
                        ? tr(lang, 'Open Air Express', 'اوپن ایئر ایکسپریس')
                        : tr(lang, 'Full AC Climate', 'فل اے سی کیبن')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-ds-border bg-ds-surface-alt px-3 py-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="font-semibold text-ds-text">
                      {tr(lang, 'CNIC Verified Pro', 'شناختی کارڈ تصدیق شدہ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-ds-border bg-ds-surface-alt px-3 py-2">
                    <HeartHandshake className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="font-semibold text-ds-text">
                      {tr(lang, 'Ladies & Family Safe', 'خواتین و فیملی محفوظ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-ds-border bg-ds-surface-alt px-3 py-2">
                    <Briefcase className="w-4 h-4 text-ds-gold-deep dark:text-ds-gold-bright shrink-0" />
                    <span className="font-semibold text-ds-text">
                      {tr(lang, `${luggageCount} Bags Trunk Space`, `${luggageCount} بیگ کی جگہ`)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Live Published Captain Route Offers for This Category */}
              {matchingRoutes.length > 0 && (
                <div className="px-5 py-2 space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                    {tr(
                      lang,
                      `Live Captain Offers (${matchingRoutes.length})`,
                      `لائیو کیپٹن آفرز (${matchingRoutes.length})`
                    )}
                  </h4>
                  <div className="space-y-2">
                    {matchingRoutes.slice(0, 3).map((rt) => {
                      const am = rt.vehicle_amenities;
                      return (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => {
                            setExpandedVehicle(null);
                            setPreviewDriverRoute(rt);
                          }}
                          className="pr-no-3d w-full rounded-xl border border-ds-border bg-ds-surface-alt hover:border-ds-gold p-3 text-start space-y-1.5 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-ds-text truncate">
                              {rt.partner_name} · {rt.vehicle_name}
                            </span>
                            <span className="font-mono text-xs font-black text-ds-gold-deep dark:text-ds-gold-bright shrink-0">
                              Rs {rt.rate_per_km_pkr}/km
                            </span>
                          </div>
                          <p className="text-[11px] text-ds-text-muted truncate">
                            {rt.title}
                          </p>
                          {am && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] font-bold text-ds-text-muted">
                              <span>{am.ac ? tr(lang, 'AC On', 'اے سی آن') : tr(lang, 'Non-AC', 'بغیر اے سی')}</span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <CigaretteOff className="w-3 h-3" />
                                {am.smoking === 'allowed'
                                  ? tr(lang, 'Smoking Allowed', 'سگریٹ اجازت')
                                  : tr(lang, 'No Smoking', 'سگریٹ منع')}
                              </span>
                              {am.ladies_friendly && (
                                <>
                                  <span>·</span>
                                  <span>{tr(lang, 'Ladies Safe', 'خواتین محفوظ')}</span>
                                </>
                              )}
                              {am.music && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Music className="w-3 h-3" />
                                    {tr(lang, 'Music', 'میوزک')}
                                  </span>
                                </>
                              )}
                              {am.charger && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <BatteryCharging className="w-3 h-3" />
                                    {tr(lang, 'Charger', 'چارجر')}
                                  </span>
                                </>
                              )}
                            </div>
                          )}
                          {am?.custom_offer && (
                            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              “{am.custom_offer}”
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer: Fare Control + Select / Confirm CTA */}
              <div className="sticky bottom-0 mt-2 px-5 py-4 border-t border-ds-border bg-ds-surface space-y-3">
                {dropoff && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-ds-text-muted">
                      {tr(lang, 'Your Fare Offer', 'آپ کا کرایہ')}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submittingInstant || (isSelectedVeh && activeOfferFare <= minAllowedFare)}
                        onClick={() => {
                          if (!isSelectedVeh) {
                            setSelectedVehicleId(veh.id);
                            setCustomOfferFare(Math.max(50, vehEstimate - 50));
                          } else {
                            setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50));
                          }
                        }}
                        className="pr-no-3d w-8 h-8 rounded-lg border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-40"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-display text-lg font-black text-ds-text tabular-nums min-w-[5.25rem] text-center">
                        Rs. {displayFare.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        disabled={submittingInstant || (isSelectedVeh && activeOfferFare >= maxAllowedFare)}
                        onClick={() => {
                          if (!isSelectedVeh) {
                            setSelectedVehicleId(veh.id);
                            setCustomOfferFare(vehEstimate + 50);
                          } else {
                            setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50));
                          }
                        }}
                        className="pr-no-3d w-8 h-8 rounded-lg border border-ds-border-strong bg-ds-surface-alt text-ds-text flex items-center justify-center font-black disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submittingInstant}
                  onClick={() => {
                    setSelectedVehicleId(veh.id);
                    setExpandedVehicle(null);
                    if (dropoff) {
                      if (isSelectedVeh) {
                        handleLaunchInstantSearchNow();
                      }
                    } else {
                      openFullScreenSearch('pickup');
                    }
                  }}
                  className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-5 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98]"
                >
                  <span>
                    {dropoff
                      ? isSelectedVeh
                        ? tr(
                            lang,
                            `Confirm ${veh.name.split('·')[0].trim()} · Rs. ${displayFare.toLocaleString()}`,
                            `${veh.name.split('·')[0].trim()} کنفرم کریں · Rs. ${displayFare.toLocaleString()}`
                          )
                        : tr(
                            lang,
                            `Select ${veh.name.split('·')[0].trim()} · Rs. ${displayFare.toLocaleString()}`,
                            `${veh.name.split('·')[0].trim()} منتخب کریں · Rs. ${displayFare.toLocaleString()}`
                          )
                      : tr(lang, 'Select & Set Pickup / Drop-off', 'منتخب کریں اور لوکیشن درج کریں')}
                  </span>
                  <ArrowRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Unified Route Details Modal from Passenger Home Screen */}
      <DriverRouteDetailModal
        route={previewDriverRoute}
        onClose={() => setPreviewDriverRoute(null)}
        lang={lang}
        mode="passenger"
        fleetCategories={config?.fleet || []}
        onBookSeats={({ route: selected }) => {
          setPreviewDriverRoute(null);
          onSelectDriverRoute(selected);
        }}
      />
    </div>
  );
};
