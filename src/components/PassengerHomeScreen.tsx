import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  CigaretteOff,
  Clock,
  Crosshair,
  Edit3,
  Globe,
  HeartHandshake,
  Home as HomeIcon,
  Info,
  Loader2,
  MapPin,
  Maximize2,
  Menu,
  Mic,
  Minus,
  Music,
  Navigation,
  Package,
  Phone,
  PhoneOff,
  Plane,
  Plus,
  RotateCcw,
  Route,
  ScanQrCode,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Star,
  Trash2,
  User,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeVisualPalette } from '../utils/themePalette';
import { tr } from '../i18n/translations';
import type {
  Booking,
  DriverRoute,
  FleetCategory,
  Language,
  MapPoint,
  PublicConfig,
  RouteResult,
  ServiceType,
} from '../types';
import { useFirebase } from '../contexts/FirebaseContext';
import { useToast } from '../contexts/ToastContext';
import { apiRequest, isExpressBackendKnownOffline } from '../utils/api';
import { extractShortAreaName } from '../utils/bookingExpiry';
import { useInAppBackHandler } from '../utils/inAppHistory';
import { isInsidePakistanCoords, isValidPakistanMapPoint } from '../utils/pakistanGeo';
import { fetchRoadRoute } from '../utils/roadRoute';
import {
  calculateGoNowEstimate,
  getGoNowOfferBounds,
  getGoNowRatePerKm,
} from '../utils/instantFarePricing';
import {
  CLASSIC_HOME_VISUALS,
  getPromoCta,
  getPromoSubtitle,
  getPromoTitle,
  PROMO_BANNERS,
  SERVICE_DUAL_IMAGES,
  SERVICE_TILE_IMAGES,
  STUDIO_FLEET_IMAGES,
  type BrandPromoBanner,
} from '../config/brandAssets';
import { VehicleImage } from './BrandMark';
import {
  DriverRouteDetailModal,
  formatShortDaysArrow,
  getRouteEstimatedPerRideFare,
} from './DriverRouteSharedViews';
import {
  getInstantPakistanAreaLabel,
  isRawCoordinateLabel,
  LocationAutocomplete,
  reverseGeocodePakistan,
  type RecentPlaceOption,
} from './LocationAutocomplete';
import { StationaryMapPin } from './StationaryMapPin';
import { SponsoredAdsSection } from './SponsoredAdsSection';
import { StreetMap, type MapFocusTarget } from './StreetMap';
import { VoiceTranscribeButton } from './VoiceTranscribeButton';
import {
  parseExpressVoicePickupDropoff,
  sanitizePakistanAreaLabel,
} from '../utils/pakistanExpressMapData';
import {
  normalizePakistanPlaceQuery,
  resolvePakistanPlaceQuery,
} from '../utils/voiceAgentActions';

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
  notesOverride?: string;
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
  onSelectDriverRoute: (
    route: DriverRoute,
    selection?: {
      seatNumbers: number[];
      gender: 'ladies' | 'gents';
      serviceType?: ServiceType;
      proposedFarePerRidePkr?: number;
      tripDirection?: 'morning' | 'return' | 'both';
      bookingPackageType?: 'daily' | 'monthly';
      packageDays?: number;
      directConfirmBooked?: boolean;
    }
  ) => void;
  onOpenRouteBrowser: () => void;
  onGoToBookings: () => void;
}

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

const AiVoiceFaceIcon: React.FC<{ className?: string; color?: string }> = ({
  className = 'w-[24px] h-[24px]',
  color = '#F7DC84',
}) => (
  <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
    {/* Clear AI human-bot head silhouette with visible eye, nose, and open speaking mouth */}
    <path
      d="M7.5 27.5C7.8 24.4 9.2 22.8 11.4 22V20.2C9.2 19.3 8 17.2 8 14.3C8 10 11 7 15.1 7C18.2 7 20.3 8.9 20.6 11.8L22.2 14.2C22.6 14.8 22.2 15.6 21.4 15.8L20.4 16.1L19.1 17.5L21.3 18.7C21.8 19 21.8 19.7 21.2 20L19.6 20.7C19.3 22 18.2 22.9 16.7 23H15.6V24.6C15.6 25.7 16.6 26.6 18 27.4"
      stroke={color}
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Expressive eye dot */}
    <circle cx="15.8" cy="12.6" r="1.15" fill={color} />
    {/* Open speaking mouth glow */}
    <path
      d="M18.9 16.9C19.8 16.8 20.7 17.2 21.1 17.9C20.6 18.6 19.7 18.9 18.8 18.6C18.3 18.2 18.4 17.2 18.9 16.9Z"
      fill="#7DD3FC"
      fillOpacity="0.95"
    />
    {/* Flowing luminous vapor / mist & voice puffs emerging right out of the open mouth */}
    <path
      d="M22.4 17.6C24.1 17.4 24.8 16.1 26.4 15.8C27.9 15.5 28.9 14.4 29.7 13"
      stroke="#7DD3FC"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
    <path
      d="M22.9 18.9C24.7 19.1 25.9 18.2 27.6 18.2C29.1 18.2 30.3 17.3 31.3 16.1"
      stroke={color}
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeOpacity="0.95"
    />
    <path
      d="M22.5 20.2C24.2 20.9 25.6 21.4 27.4 21.1C28.8 20.9 29.8 20.2 30.6 19.3"
      stroke="#93C5FD"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeOpacity="0.82"
    />
    {/* Soft AI vapor puff dots */}
    <circle cx="31.5" cy="12.6" r="1.1" fill="#7DD3FC" fillOpacity="0.9" />
    <circle cx="32.4" cy="18.1" r="0.95" fill={color} fillOpacity="0.85" />
  </svg>
);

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
  const { themeId, uiControls, isDark, passengerHomeStyle, classicNavBarTone } = useTheme();
  const themePalette = useMemo(() => getThemeVisualPalette(themeId, isDark), [themeId, isDark]);
  const showInlineAiBtn = uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled;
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
    initialPickup && !isPlaceholderFaizabad(initialPickup) && isValidPakistanMapPoint(initialPickup)
      ? initialPickup
      : null
  );
  const [dropoff, setDropoff] = useState<MapPoint | null>(
    initialDropoff && isValidPakistanMapPoint(initialDropoff) ? initialDropoff : null
  );
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const [onlineCaptains, setOnlineCaptains] = useState<OnlineCaptainItem[]>([]);
  const [liveGpsCoords, setLiveGpsCoords] = useState<{ lat: number; lng: number } | null>(
    passengerLiveLocation || null
  );
  const userManuallyPickedPickupRef = useRef<boolean>(false);
  const initialGpsCenteredRef = useRef<boolean>(false);
  const [expressVoiceBusy, setExpressVoiceBusy] = useState<boolean>(false);
  const [expressVoiceListening, setExpressVoiceListening] = useState<boolean>(false);
  const [expressVoiceStatus, setExpressVoiceStatus] = useState<string | null>(null);
  const expressVoiceTimerRef = useRef<number | null>(null);

  // Connected Services silky-smooth 60fps infinite momentum scroll ref (zero page horizontal bounce)
  const serviceScrollRef = useRef<HTMLDivElement | null>(null);
  const serviceLoopAdjustingRef = useRef<boolean>(false);

  useEffect(() => {
    const el = serviceScrollRef.current;
    if (!el) return;
    const initCenter = () => {
      const oneSet = el.scrollWidth / 3;
      if (oneSet > 0) {
        el.scrollLeft = oneSet;
      }
    };
    initCenter();
    const raf = window.requestAnimationFrame(initCenter);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Travel More continuous left marquee gentle pause on touch
  const [marqueePaused, setMarqueePaused] = useState<boolean>(false);
  const marqueeResumeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (marqueeResumeTimerRef.current) {
        window.clearTimeout(marqueeResumeTimerRef.current);
      }
    };
  }, []);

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
  const [stepLocationSelected, setStepLocationSelected] = useState<boolean>(true);
  const [voiceListening, setVoiceListening] = useState<boolean>(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [expressVehiclePicked, setExpressVehiclePicked] = useState<boolean>(true);
  const [liteMapOpen, setLiteMapOpen] = useState<boolean>(false);
  const [liteMapTarget, setLiteMapTarget] = useState<'dropoff' | 'pickup'>('dropoff');
  const [proLiteStep, setProLiteStep] = useState<'pickup' | 'dropoff' | 'confirm'>('pickup');
  const [proLiteDropoffDraft, setProLiteDropoffDraft] = useState<MapPoint | null>(null);
  const [proLiteSheetState, setProLiteSheetState] = useState<'peek' | 'compact' | 'expanded'>('compact');
  const [proLiteRoutesPaused, setProLiteRoutesPaused] = useState<boolean>(false);
  const [proLitePeekHintActive, setProLitePeekHintActive] = useState<boolean>(false);
  const proLiteUserInteractedRef = useRef<boolean>(false);
  const proLiteSheetDragYRef = useRef<number | null>(null);
  const proLiteSheetDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const proLiteSheetDragActiveRef = useRef<boolean>(false);
  const proLiteBodyRef = useRef<HTMLDivElement | null>(null);
  const [proLiteDragPreviewPx, setProLiteDragPreviewPx] = useState<number>(0);
  const [liteSearchFocused, setLiteSearchFocused] = useState<boolean>(false);
  const [liteVoiceQuery, setLiteVoiceQuery] = useState<string | null>(null);
  const [classicStepMode, setClassicStepMode] = useState<'vehicles' | 'bento'>('vehicles');
  const [stepSheetPos, setStepSheetPos] = useState<'collapsed' | 'half' | 'full'>('half');
  const liteMapDragStartYRef = useRef<number | null>(null);
  const [visualViewportH, setVisualViewportH] = useState<number>(() =>
    typeof window !== 'undefined' ? window.visualViewport?.height || window.innerHeight || 720 : 720
  );
  const searchGeocodeSeqRef = useRef<number>(0);
  const liteGeocodeSeqRef = useRef<number>(0);
  const gpsProgrammaticFlyUntilRef = useRef<number>(0);
  const proLiteGeocodeTimerRef = useRef<number | null>(null);
  const searchOpenedAtRef = useRef<number>(0);
  const stepVoiceRecRef = useRef<any>(null);
  const expressPullStartYRef = useRef<number | null>(null);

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
      if (!clean || !isInsidePakistanCoords(lat, lng)) return;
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
        isInsidePakistanCoords(b.pickup_lat, b.pickup_lng) &&
        isInsidePakistanCoords(b.dropoff_lat, b.dropoff_lng)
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
  const [vehicleSheetFull, setVehicleSheetFull] = useState<boolean>(false);
  const [sheetDragY, setSheetDragY] = useState<number>(0);
  const sheetDragStartRef = useRef<{ y: number; startFull: boolean } | null>(null);
  const vehicleListScrollRef = useRef<HTMLDivElement | null>(null);
  const stepVehicleStripRef = useRef<HTMLDivElement | null>(null);
  const stepVehicleBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [stepVoiceQuery, setStepVoiceQuery] = useState<string | null>(null);
  const [customOfferFare, setCustomOfferFare] = useState<number | null>(null);
  const [previewDriverRoute, setPreviewDriverRoute] = useState<DriverRoute | null>(null);
  const [expandedVehicle, setExpandedVehicle] = useState<FleetCategory | null>(null);
  const [openGuideId, setOpenGuideId] = useState<string | null>(null);

  // Keep floating bottom-left PassengerApp menu button hidden across Home Discovery (integrated in dock),
  // Full Search, and Vehicle Strip (prevents overlap on Confirm Ride CTA)
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('pr:home-dock-active', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('pr:home-dock-active', { detail: false }));
    };
  }, []);

  const vehicleCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Keep vehicle list in its natural stable order so tapping any vehicle expands calmly in place (no dizzying list jump)
  const orderedFleet = useMemo(() => displayedFleet, [displayedFleet]);

  const handleSelectVehicleWithPop = useCallback((vehId: string) => {
    setSelectedVehicleId(vehId);
    setExpressVehiclePicked(true);
    window.requestAnimationFrame(() => {
      const cardEl = vehicleCardRefs.current[vehId];
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }, []);

  const handleSelectStepVehicle = useCallback((vehId: string) => {
    setSelectedVehicleId(vehId);
    window.requestAnimationFrame(() => {
      const btn = stepVehicleBtnRefs.current[vehId];
      if (btn) {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
      }
    });
  }, []);

  // Express Courier / Parcel Delivery & Discovery Hub State
  const [courierMode, setCourierMode] = useState<boolean>(false);
  const [parcelFormOpen, setParcelFormOpen] = useState<boolean>(false);
  const [parcelQuantity, setParcelQuantity] = useState<number>(1);
  const [parcelCategory, setParcelCategory] = useState<string>('Box / Package');
  const [parcelQuality, setParcelQuality] = useState<'standard' | 'careful' | 'urgent'>('standard');
  const [parcelNote, setParcelNote] = useState<string>('');
  const [receiverPhone, setReceiverPhone] = useState<string>('');
  const [savedPlacesOpen, setSavedPlacesOpen] = useState<boolean>(false);

  // Gentle 3-cycle upward peek hint on Pro Lite compact sheet to show Schedule Ride & Live Driver Routes below
  useEffect(() => {
    if (passengerHomeStyle !== 'lite' || liteMapOpen || proLiteSheetState !== 'compact') {
      setProLitePeekHintActive(false);
      return;
    }
    if (proLiteUserInteractedRef.current) return;
    const timers: number[] = [];
    const pulseStarts = [2400, 6400, 10400];
    pulseStarts.forEach((startMs) => {
      timers.push(
        window.setTimeout(() => {
          if (!proLiteUserInteractedRef.current) setProLitePeekHintActive(true);
        }, startMs)
      );
      timers.push(
        window.setTimeout(() => {
          setProLitePeekHintActive(false);
        }, startMs + 1350)
      );
    });
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      setProLitePeekHintActive(false);
    };
  }, [passengerHomeStyle, liteMapOpen, proLiteSheetState]);

  // Native phone/system Back button support across Express Map Vehicle Strip, Search, Pro Lite Sheet & Modals
  useInAppBackHandler(proLiteSheetState === 'expanded' && passengerHomeStyle === 'lite' && !liteMapOpen, () => {
    proLiteUserInteractedRef.current = true;
    setProLiteSheetState('compact');
  });
  useInAppBackHandler(liteMapOpen, () => {
    setLiteSearchFocused(false);
    if (passengerHomeStyle === 'lite') {
      if (proLiteStep === 'confirm') {
        setProLiteStep('dropoff');
        return;
      }
      if (proLiteStep === 'dropoff') {
        setProLiteStep('pickup');
        return;
      }
    }
    setLiteMapOpen(false);
  });
  useInAppBackHandler(Boolean(fullSearchStep), () => {
    if (fullSearchStep === 'dropoff') {
      setFullSearchStep('pickup');
    } else {
      setFullSearchStep(null);
    }
  });
  useInAppBackHandler(vehicleStripOpen, () => {
    setVehicleSheetFull(false);
    setVehicleStripOpen(false);
  });
  useInAppBackHandler(Boolean(previewDriverRoute), () => {
    setPreviewDriverRoute(null);
  });
  useInAppBackHandler(savedPlacesOpen, () => {
    setSavedPlacesOpen(false);
  });
  useInAppBackHandler(Boolean(expandedVehicle), () => {
    setExpandedVehicle(null);
  });
  useInAppBackHandler(parcelFormOpen, () => {
    setParcelFormOpen(false);
  });
  const [newSavedPlaceKind, setNewSavedPlaceKind] = useState<'home' | 'office' | 'favorite'>('favorite');
  const [newSavedPlacePoint, setNewSavedPlacePoint] = useState<MapPoint | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<
    Array<{ id: string; kind: 'home' | 'office' | 'favorite'; name: string; label: string; lat: number; lng: number }>
  >(() => {
    try {
      const raw = localStorage.getItem('pr_passenger_saved_places');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const pkSaved = parsed.filter((p: any) => isInsidePakistanCoords(p?.lat, p?.lng));
          if (pkSaved.length > 0) return pkSaved;
        }
      }
    } catch {
      // ignore storage failure
    }
    return [
      {
        id: 'sp-airport',
        kind: 'favorite',
        name: 'Islamabad Airport',
        label: 'Islamabad International Airport',
        lat: 33.5607,
        lng: 72.8516,
      },
      {
        id: 'sp-bluearea',
        kind: 'office',
        name: 'Blue Area',
        label: 'Blue Area, Jinnah Avenue, Islamabad',
        lat: 33.7077,
        lng: 73.0501,
      },
    ];
  });

  useEffect(() => {
    try {
      localStorage.setItem('pr_passenger_saved_places', JSON.stringify(savedPlaces));
    } catch {
      // ignore storage quota errors
    }
  }, [savedPlaces]);

  useEffect(() => {
    if (!resetNonce) return;
    setDropoff(null);
    setRouteResult(null);
    setVehicleStripOpen(false);
    setVehicleSheetFull(false);
    setSheetDragY(0);
    setFullSearchStep(null);
    setLiteMapOpen(false);
    setLiteMapTarget('dropoff');
    setLiteSearchFocused(false);
    setLiteVoiceQuery(null);
    setClassicStepMode('vehicles');
    setStepSheetPos('half');
    setCustomOfferFare(null);
    setExpandedVehicle(null);
    setPreviewDriverRoute(null);
    setCourierMode(false);
    setParcelFormOpen(false);
    setParcelQuantity(1);
    setParcelCategory('Box / Package');
    setParcelQuality('standard');
    setParcelNote('');
    setReceiverPhone('');
    setSavedPlacesOpen(false);
    setLiteSheetLevel('half');
  }, [resetNonce]);

  // Pro Lite 3-state expandable bottom sheet ('collapsed' | 'half' | 'full') + touch drag tracking
  const [liteSheetLevel, setLiteSheetLevel] = useState<'collapsed' | 'half' | 'full'>('half');
  const litePullStartYRef = useRef<number | null>(null);
  const liteRoutesSectionRef = useRef<HTMLDivElement | null>(null);

  // Classic Home smooth services scroller, collapsed guide dropdown & inline voice destination search
  const classicServicesScrollRef = useRef<HTMLDivElement | null>(null);
  const classicMicRecRef = useRef<any>(null);
  const [classicMicListening, setClassicMicListening] = useState(false);
  const [classicMicFeedback, setClassicMicFeedback] = useState<string | null>(null);
  const [guideSectionOpen, setGuideSectionOpen] = useState(false);
  const [classicHeroMarqueePaused, setClassicHeroMarqueePaused] = useState(false);
  const classicHeroMarqueeResumeRef = useRef<number | null>(null);
  const classicRoutesScrollRef = useRef<HTMLDivElement | null>(null);
  const classicRoutesPausedRef = useRef<boolean>(false);
  const classicRoutesResumeRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (classicMicRecRef.current) {
        try {
          classicMicRecRef.current.stop();
        } catch {
          // ignore
        }
        classicMicRecRef.current = null;
      }
      if (classicHeroMarqueeResumeRef.current) {
        window.clearTimeout(classicHeroMarqueeResumeRef.current);
        classicHeroMarqueeResumeRef.current = null;
      }
      if (classicRoutesResumeRef.current) {
        window.clearTimeout(classicRoutesResumeRef.current);
        classicRoutesResumeRef.current = null;
      }
    };
  }, []);

  const {
    driverRoutes: firestoreDriverRoutes,
    driverRoutesSyncReady,
    onlinePartners: firestoreOnlinePartners,
  } = useFirebase();
  const toast = useToast();

  // Live published driver routes across Pakistan — seeded immediately from Firebase/cache (0ms) + silent background API merge
  const [liveDriverRoutes, setLiveDriverRoutes] = useState<DriverRoute[]>([]);
  const [apiDriverRoutes, setApiDriverRoutes] = useState<DriverRoute[]>([]);
  const [apiRoutesResolved, setApiRoutesResolved] = useState<boolean>(() => isExpressBackendKnownOffline());
  const [apiNearbyCaptains, setApiNearbyCaptains] = useState<OnlineCaptainItem[]>([]);

  useEffect(() => {
    if (fleetCategories.length > 0 && !fleetCategories.some((f) => f.id === selectedVehicleId)) {
      setSelectedVehicleId(fleetCategories[0].id);
    }
  }, [fleetCategories, selectedVehicleId]);

  useEffect(() => {
    if (isExpressBackendKnownOffline()) {
      setApiRoutesResolved(true);
      return;
    }
    let active = true;
    apiRequest<{ routes?: DriverRoute[] }>('/api/routes/search?includeAll=1', { timeoutMs: 3500 })
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.routes)) {
          setApiDriverRoutes(res.routes);
        }
      })
      .catch(() => {
        // Non-blocking: Firestore driver_routes already renders instantaneously
      })
      .finally(() => {
        if (active) setApiRoutesResolved(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const homeDriverRoutes = useMemo<DriverRoute[]>(() => {
    const seen = new Set<string>();
    const out: DriverRoute[] = [];
    for (const r of [...firestoreDriverRoutes, ...apiDriverRoutes]) {
      if (!r || !r.id) continue;
      const key = String(r.id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
    return out;
  }, [firestoreDriverRoutes, apiDriverRoutes]);

  const homeRoutesLoading = useMemo<boolean>(
    () => homeDriverRoutes.length === 0 && !driverRoutesSyncReady && !apiRoutesResolved,
    [homeDriverRoutes.length, driverRoutesSyncReady, apiRoutesResolved]
  );

  // Smooth continuous right-to-left auto-slide for Classic Driver Routes (pauses instantly on hand scroll/touch)
  useEffect(() => {
    if (passengerHomeStyle !== 'classic' || liteMapOpen || homeDriverRoutes.length < 2) {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    let rafId = 0;
    let lastTs = 0;
    let fractional = 0;

    const tick = (ts: number) => {
      const el = classicRoutesScrollRef.current;
      if (el && !classicRoutesPausedRef.current) {
        if (lastTs > 0) {
          const dt = Math.min(48, Math.max(0, ts - lastTs));
          fractional += dt * 0.042; // ~42px/sec silky left-glide
          if (fractional >= 1) {
            const stepPx = Math.floor(fractional);
            fractional -= stepPx;
            const halfWidth = el.scrollWidth / 2;
            if (halfWidth > 0) {
              const nextLeft = el.scrollLeft + stepPx;
              el.scrollLeft = nextLeft >= halfWidth ? nextLeft - halfWidth : nextLeft;
            }
          }
        }
        lastTs = ts;
      } else {
        lastTs = 0;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [passengerHomeStyle, liteMapOpen, homeDriverRoutes.length]);

  // Fetch nearby captains from backend once silently (with short 3.5s timeout), never blocking live Firebase captains
  useEffect(() => {
    if (isExpressBackendKnownOffline()) return;
    let active = true;
    apiRequest<{ drivers: OnlineCaptainItem[] }>('/api/drivers/nearby', { timeoutMs: 3500 })
      .then((res) => {
        if (!active) return;
        const apiList = Array.isArray(res?.drivers) ? res.drivers : [];
        if (apiList.length > 0) {
          setApiNearbyCaptains(apiList);
        }
      })
      .catch(() => {
        // Firestore online_partners streams immediately
      });
    return () => {
      active = false;
    };
  }, []);

  // Merge live Firebase online_partners immediately at 0ms + background API drivers
  useEffect(() => {
    const map = new Map<string, OnlineCaptainItem>();
    for (const p of firestoreOnlinePartners) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      map.set(p.uid, {
        id: p.uid,
        name: p.displayName || 'Pro Captain',
        vehicle: p.vehicleName || 'Verified Vehicle',
        vehicleCategoryId: p.vehicleCategoryId || 'fleet-economy',
        vehicleNumber: '',
        lat: Number(p.lat),
        lng: Number(p.lng),
      });
    }
    for (const d of apiNearbyCaptains) {
      if (!d?.id || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) continue;
      if (!map.has(d.id)) {
        map.set(d.id, d);
      }
    }
    setOnlineCaptains(Array.from(map.values()));
  }, [firestoreOnlinePartners, apiNearbyCaptains]);

  // Fetch live published driver routes when opening vehicle offers modal or vehicle strip
  useEffect(() => {
    if (!expandedVehicle && !vehicleStripOpen) return;
    let active = true;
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
      });
    return () => {
      active = false;
    };
  }, [expandedVehicle, vehicleStripOpen, pickup?.label, dropoff?.label]);

  const applyLiveGpsFix = useCallback(
    async (
      lat: number,
      lng: number,
      forceFly: boolean,
      updateSearchPin = false,
      allowOverwriteManual = false
    ) => {
      setLiveGpsCoords({ lat, lng });
      if (!updateSearchPin && !allowOverwriteManual && userManuallyPickedPickupRef.current) {
        return;
      }
      if (forceFly) {
        if (allowOverwriteManual) {
          userManuallyPickedPickupRef.current = false;
        }
        gpsProgrammaticFlyUntilRef.current = Date.now() + 1800;
        setFocusTarget({ lat, lng, zoom: 16, ts: Date.now() });
      }
      if (updateSearchPin) {
        setSearchPinCoords([lat, lng]);
        setSearchFocusTarget({ lat, lng, zoom: 16, ts: Date.now() });
      }
      const immediateLabel = tr(lang, 'Current Location', 'موجودہ لوکیشن');
      const immediatePoint: MapPoint = { label: immediateLabel, lat, lng };
      if (updateSearchPin) {
        setSearchPinLabel(immediateLabel);
        if (fullSearchStep === 'dropoff') {
          setSearchDraftDropoff(immediatePoint);
        } else {
          setSearchDraftPickup(immediatePoint);
        }
        setStepLocationSelected(true);
      } else if (allowOverwriteManual || !userManuallyPickedPickupRef.current) {
        setPickup(immediatePoint);
      }

      let resolvedLabel = immediateLabel;
      try {
        const geo = await reverseGeocodePakistan(lat, lng);
        if (geo) resolvedLabel = geo;
      } catch {
        // fallback label
      }
      const gpsPoint: MapPoint = { label: resolvedLabel, lat, lng };
      if (updateSearchPin) {
        setSearchPinLabel(resolvedLabel);
        if (fullSearchStep === 'dropoff') {
          setSearchDraftDropoff(gpsPoint);
        } else {
          setSearchDraftPickup(gpsPoint);
        }
        setStepLocationSelected(true);
      } else if (allowOverwriteManual || !userManuallyPickedPickupRef.current) {
        setPickup(gpsPoint);
      }
    },
    [lang, fullSearchStep]
  );

  const locateCurrentUser = useCallback(
    (forceCenter = true, forSearchOverlay = false, userTriggered = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (userTriggered) {
          toast.error(
            tr(
              lang,
              'GPS is not supported in this browser.',
              'اس براؤزر میں GPS لوکیشن دستیاب نہیں ہے۔'
            )
          );
        }
        if (!pickup) {
          setPickup({
            label: 'Islamabad / Rawalpindi',
            lat: DEFAULT_PAKISTAN_CENTER[0],
            lng: DEFAULT_PAKISTAN_CENTER[1],
          });
        }
        return;
      }

      const handleSuccess = async (pos: GeolocationPosition) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        initialGpsCenteredRef.current = true;
        await applyLiveGpsFix(lat, lng, forceCenter, forSearchOverlay, userTriggered);
        setLocating(false);
      };

      const handleFinalFailure = (err?: GeolocationPositionError) => {
        // If parent watchPosition already captured a valid live GPS fix, use it immediately
        if (passengerLiveLocation && Number.isFinite(passengerLiveLocation.lat) && Number.isFinite(passengerLiveLocation.lng)) {
          initialGpsCenteredRef.current = true;
          void applyLiveGpsFix(passengerLiveLocation.lat, passengerLiveLocation.lng, forceCenter, forSearchOverlay, userTriggered).finally(() =>
            setLocating(false)
          );
          return;
        }
        if (userTriggered) {
          if (err?.code === 1) {
            toast.error(
              tr(
                lang,
                'Location permission is blocked. Open Phone Settings → Apps → PRO RIDER AI → Permissions → Allow Location.',
                'لوکیشن کی اجازت بند ہے۔ موبائل سیٹنگز → Apps → PRO RIDER AI → Permissions میں جا کر Location کو Allow کریں۔'
              )
            );
          } else {
            toast.info(
              tr(
                lang,
                'Could not lock GPS. Turn ON phone Location/GPS and tap the blue arrow again.',
                'لوکیشن لاک نہیں ہو سکی۔ موبائل کا GPS / Location آن کریں اور دوبارہ نیلے تیر پر کلک کریں۔'
              )
            );
          }
        }
        if (!pickup && !forSearchOverlay) {
          setPickup({
            label: 'Islamabad / Rawalpindi',
            lat: DEFAULT_PAKISTAN_CENTER[0],
            lng: DEFAULT_PAKISTAN_CENTER[1],
          });
        }
        setLocating(false);
      };

      setLocating(true);
      // Fast-first GPS lock: coarse/network location locks in <1s indoors & outdoors, then refines with high accuracy
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void handleSuccess(pos);
          if (Number(pos.coords.accuracy || 0) > 65) {
            navigator.geolocation.getCurrentPosition(
              (precisePos) => {
                if (!userManuallyPickedPickupRef.current) {
                  void applyLiveGpsFix(
                    precisePos.coords.latitude,
                    precisePos.coords.longitude,
                    false,
                    forSearchOverlay,
                    false
                  );
                }
              },
              () => {},
              { enableHighAccuracy: true, timeout: 7000, maximumAge: 10000 }
            );
          }
        },
        (firstErr) => {
          if (firstErr?.code === 1) {
            handleFinalFailure(firstErr);
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              void handleSuccess(pos);
            },
            (secondErr) => {
              handleFinalFailure(secondErr || firstErr);
            },
            { enableHighAccuracy: true, timeout: 7500, maximumAge: 60000 }
          );
        },
        { enableHighAccuracy: false, timeout: 4500, maximumAge: userTriggered ? 30000 : 180000 }
      );
    },
    [pickup, applyLiveGpsFix, passengerLiveLocation, lang, toast]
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
      locateCurrentUser(true, false, false);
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
    const estKm = Math.max(1, Math.round(straight * 1.25 * 10) / 10);
    setRouteResult({
      distanceKm: estKm,
      durationMin: Math.max(4, Math.round(estKm * 1.8)),
      coordinates: [
        [pickup.lat, pickup.lng],
        [dropoff.lat, dropoff.lng],
      ],
    });
    let cancelled = false;
    fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng)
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
    (initialStep: 'pickup' | 'dropoff' = 'pickup', freshInput = false) => {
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
      setSearchDraftPickup(freshInput && initialStep === 'pickup' ? null : seedPickup);
      setSearchDraftDropoff(freshInput ? null : dropoff);

      const activeSeed =
        initialStep === 'pickup' ? seedPickup : (!freshInput && dropoff) || seedPickup;
      searchOpenedAtRef.current = Date.now();
      setStepLocationSelected(passengerHomeStyle !== 'map_express');
      setVoiceFeedback(null);
      setVehicleSheetFull(false);
      setFullSearchStep(initialStep);
      setSearchPinCoords([activeSeed.lat, activeSeed.lng]);
      setSearchPinLabel(
        initialStep === 'dropoff' && (!dropoff || freshInput)
          ? tr(lang, 'Speak, search destination or drag map pin', 'منزل بولیں، لکھیں یا میپ پن ہلائیں')
          : freshInput && initialStep === 'pickup'
          ? tr(lang, 'Speak, search pickup or drag map pin', 'پک اپ بولیں، لکھیں یا میپ پن ہلائیں')
          : activeSeed.label
      );
      setSearchFocusTarget({ lat: activeSeed.lat, lng: activeSeed.lng, zoom: 16, ts: Date.now() });
    },
    [pickup, dropoff, liveGpsCoords, lang, passengerHomeStyle]
  );

  // Stop active voice recognition cleanly when search overlay closes
  useEffect(() => {
    if (!fullSearchStep && stepVoiceRecRef.current) {
      try {
        stepVoiceRecRef.current.stop();
      } catch {
        // ignore
      }
      stepVoiceRecRef.current = null;
      setVoiceListening(false);
    }
  }, [fullSearchStep]);

  const showTransientExpressVoiceStatus = useCallback((msg: string | null, clearAfterMs = 4500) => {
    if (expressVoiceTimerRef.current !== null) {
      window.clearTimeout(expressVoiceTimerRef.current);
      expressVoiceTimerRef.current = null;
    }
    setExpressVoiceStatus(msg);
    if (msg && clearAfterMs > 0) {
      expressVoiceTimerRef.current = window.setTimeout(() => {
        setExpressVoiceStatus(null);
      }, clearAfterMs);
    }
  }, []);

  const resolveSpokenExpressPlace = useCallback(
    async (rawPlace: string, anchor: { lat: number; lng: number }): Promise<MapPoint | null> => {
      const cleaned = sanitizePakistanAreaLabel(rawPlace);
      if (!cleaned) return null;
      const direct = await resolvePakistanPlaceQuery(cleaned, anchor);
      if (direct && Number.isFinite(direct.lat) && Number.isFinite(direct.lng)) {
        return {
          ...direct,
          label: sanitizePakistanAreaLabel(direct.label),
        };
      }
      const norm = normalizePakistanPlaceQuery(cleaned) || cleaned;
      try {
        const res = await apiRequest<{
          results?: Array<{ id: string; label: string; lat: number; lng: number }>;
        }>(
          `/api/map/search?q=${encodeURIComponent(norm)}&lat=${anchor.lat}&lng=${anchor.lng}`
        );
        const pkResults = (Array.isArray(res?.results) ? res.results : []).filter((r) =>
          isInsidePakistanCoords(r.lat, r.lng)
        );
        const top = pkResults.length > 0 ? pkResults[0] : null;
        if (top && isInsidePakistanCoords(top.lat, top.lng)) {
          return {
            label: sanitizePakistanAreaLabel(top.label),
            lat: Number(top.lat),
            lng: Number(top.lng),
          };
        }
      } catch {
        // ignore network lookup failure
      }
      return null;
    },
    []
  );

  const handleExpressVoicePickupDropoff = useCallback(
    async (spokenText: string) => {
      const raw = String(spokenText || '').trim();
      if (!raw) return;
      const anchor = liveGpsCoords || (pickup ? { lat: pickup.lat, lng: pickup.lng } : { lat: 33.6844, lng: 73.0479 });
      const parsed = parseExpressVoicePickupDropoff(raw);

      setExpressVoiceBusy(true);
      showTransientExpressVoiceStatus(
        tr(lang, `Finding "${raw}"...`, `"${raw}" تلاش کیا جا رہا ہے...`),
        0
      );

      try {
        if (parsed.pickupQuery && parsed.dropoffQuery) {
          const [resolvedPickup, resolvedDropoff] = await Promise.all([
            resolveSpokenExpressPlace(parsed.pickupQuery, anchor),
            resolveSpokenExpressPlace(parsed.dropoffQuery, anchor),
          ]);

          if (resolvedPickup && resolvedDropoff) {
            userManuallyPickedPickupRef.current = true;
            setPickup(resolvedPickup);
            setDropoff(resolvedDropoff);
            setCourierMode(false);
            setCustomOfferFare(null);
            setExpressVehiclePicked(false);
            setFullSearchStep(null);
            setFocusTarget(null);
            setVehicleStripOpen(true);
            showTransientExpressVoiceStatus(
              `${resolvedPickup.label.split(',')[0]} → ${resolvedDropoff.label.split(',')[0]}`,
              5000
            );
            return;
          }
          if (resolvedDropoff) {
            setDropoff(resolvedDropoff);
            setCourierMode(false);
            setExpressVehiclePicked(false);
            setFullSearchStep(null);
            setVehicleStripOpen(true);
            showTransientExpressVoiceStatus(
              `→ ${resolvedDropoff.label.split(',')[0]}`,
              4500
            );
            return;
          }
        } else if (parsed.dropoffQuery) {
          const resolvedDropoff = await resolveSpokenExpressPlace(parsed.dropoffQuery, anchor);
          if (resolvedDropoff) {
            if (!pickup && liveGpsCoords) {
              const gpsLabel =
                (await reverseGeocodePakistan(liveGpsCoords.lat, liveGpsCoords.lng)) ||
                tr(lang, 'Current Location', 'موجودہ لوکیشن');
              setPickup({
                label: sanitizePakistanAreaLabel(gpsLabel),
                lat: liveGpsCoords.lat,
                lng: liveGpsCoords.lng,
              });
            }
            setDropoff(resolvedDropoff);
            setCourierMode(false);
            setCustomOfferFare(null);
            setExpressVehiclePicked(false);
            setFullSearchStep(null);
            setVehicleStripOpen(true);
            showTransientExpressVoiceStatus(
              `→ ${resolvedDropoff.label.split(',')[0]}`,
              4500
            );
            return;
          }
        }

        showTransientExpressVoiceStatus(
          tr(
            lang,
            'Could not find that Pakistan location — try area name like "Burma Town to Blue Area"',
            'یہ جگہ نہیں ملی — علاقے کا نام واضح بولیں، مثلاً "برما ٹاؤن سے فیض آباد"'
          ),
          5500
        );
      } finally {
        setExpressVoiceBusy(false);
      }
    },
    [lang, liveGpsCoords, pickup, resolveSpokenExpressPlace, showTransientExpressVoiceStatus]
  );

  // Compact Voice Search Mic inside Full-Screen Search (Step 1 Pickup & Step 2 Drop-off)
  const startStepVoiceSearch = useCallback(() => {
    if (voiceListening && stepVoiceRecRef.current) {
      try {
        stepVoiceRecRef.current.stop();
      } catch {
        // ignore
      }
      stepVoiceRecRef.current = null;
      setVoiceListening(false);
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setVoiceFeedback(
        tr(lang, 'Voice search unavailable here — type above or drag map pin', 'وائس سرچ دستیاب نہیں — اوپر لکھیں یا میپ ہلائیں')
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = lang === 'ur' ? 'ur-PK' : 'en-PK';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      stepVoiceRecRef.current = rec;
      setVoiceListening(true);
      setVoiceFeedback(
        fullSearchStep === 'pickup'
          ? tr(lang, 'Listening for pickup location...', 'پک اپ لوکیشن سن رہا ہے...')
          : tr(lang, 'Listening for destination...', 'منزل سن رہا ہے...')
      );

      rec.onresult = async (ev: any) => {
        const spoken = String(ev?.results?.[0]?.[0]?.transcript || '').trim();
        setVoiceListening(false);
        stepVoiceRecRef.current = null;
        if (!spoken) {
          setVoiceFeedback(tr(lang, 'Could not hear clearly — tap mic to try again', 'آواز واضح نہیں آئی — دوبارہ بولیں'));
          return;
        }
        setVoiceFeedback(`"${spoken}"`);
        if (passengerHomeStyle === 'map_express') {
          const parsed = parseExpressVoicePickupDropoff(spoken);
          if (parsed.pickupQuery && parsed.dropoffQuery) {
            await handleExpressVoicePickupDropoff(spoken);
            setVoiceFeedback(null);
            return;
          }
          const singleResolved = await resolveSpokenExpressPlace(
            parsed.dropoffQuery || spoken,
            { lat: searchPinCoords[0], lng: searchPinCoords[1] }
          );
          if (singleResolved) {
            setSearchPinCoords([singleResolved.lat, singleResolved.lng]);
            setSearchPinLabel(singleResolved.label);
            setSearchFocusTarget({ lat: singleResolved.lat, lng: singleResolved.lng, zoom: 16, ts: Date.now() });
            if (fullSearchStep === 'pickup') {
              setSearchDraftPickup(singleResolved);
            } else if (fullSearchStep === 'dropoff') {
              setSearchDraftDropoff(singleResolved);
            }
            setStepLocationSelected(true);
            setVoiceFeedback(null);
            return;
          }
        }
        try {
          const res = await apiRequest<{
            results?: Array<{ id: string; label: string; lat: number; lng: number }>;
          }>(
            `/api/map/search?q=${encodeURIComponent(spoken)}&lat=${searchPinCoords[0]}&lng=${searchPinCoords[1]}`
          );
          const pkResults = (Array.isArray(res?.results) ? res.results : []).filter((r) =>
            isInsidePakistanCoords(r.lat, r.lng)
          );
          const top = pkResults.length > 0 ? pkResults[0] : null;
          if (top && isInsidePakistanCoords(top.lat, top.lng)) {
            const pt: MapPoint = { label: top.label, lat: top.lat, lng: top.lng };
            setSearchPinCoords([pt.lat, pt.lng]);
            setSearchPinLabel(pt.label);
            setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
            if (fullSearchStep === 'pickup') {
              setSearchDraftPickup(pt);
            } else if (fullSearchStep === 'dropoff') {
              setSearchDraftDropoff(pt);
            }
            setStepLocationSelected(true);
            setVoiceFeedback(null);
            return;
          }
        } catch {
          // fallback below
        }
        const fallbackPt: MapPoint = {
          label: spoken,
          lat: searchPinCoords[0],
          lng: searchPinCoords[1],
        };
        setSearchPinLabel(spoken);
        if (fullSearchStep === 'pickup') {
          setSearchDraftPickup(fallbackPt);
        } else if (fullSearchStep === 'dropoff') {
          setSearchDraftDropoff(fallbackPt);
        }
        setStepLocationSelected(true);
        setVoiceFeedback(null);
      };

      rec.onerror = () => {
        setVoiceListening(false);
        stepVoiceRecRef.current = null;
        setVoiceFeedback(
          tr(lang, 'Tap mic & speak place name, or type above', 'مائیک دبائیں اور جگہ کا نام بولیں یا اوپر لکھیں')
        );
      };

      rec.onend = () => {
        setVoiceListening(false);
        stepVoiceRecRef.current = null;
      };

      rec.start();
    } catch {
      setVoiceListening(false);
      stepVoiceRecRef.current = null;
    }
  }, [
    voiceListening,
    lang,
    fullSearchStep,
    searchPinCoords,
    passengerHomeStyle,
    handleExpressVoicePickupDropoff,
    resolveSpokenExpressPlace,
  ]);

  const handleSearchPinCenterChange = useCallback(
    async (lat: number, lng: number) => {
      setSearchPinCoords([lat, lng]);
      const userDragged = Date.now() - searchOpenedAtRef.current > 950;
      const seq = ++searchGeocodeSeqRef.current;
      const instantLabel = getInstantPakistanAreaLabel(lat, lng);
      // Instantly show real Pakistani area name at 0ms while dragging (never raw GPS numbers)
      setSearchPinLabel(instantLabel);
      const instantPt: MapPoint = { label: instantLabel, lat, lng };
      if (fullSearchStep === 'pickup') {
        setSearchDraftPickup(instantPt);
      } else if (fullSearchStep === 'dropoff') {
        setSearchDraftDropoff(instantPt);
      }
      if (userDragged) {
        setStepLocationSelected(true);
      }
      setSearchPinResolving(true);
      try {
        const resolved = await reverseGeocodePakistan(lat, lng);
        if (seq === searchGeocodeSeqRef.current) {
          const finalLabel =
            resolved && !isRawCoordinateLabel(resolved) ? resolved : instantLabel;
          setSearchPinLabel(finalLabel);
          const pt: MapPoint = { label: finalLabel, lat, lng };
          if (fullSearchStep === 'pickup') {
            setSearchDraftPickup(pt);
          } else if (fullSearchStep === 'dropoff') {
            setSearchDraftDropoff(pt);
          }
          if (userDragged) {
            setStepLocationSelected(true);
          }
        }
      } catch {
        if (seq === searchGeocodeSeqRef.current) {
          setSearchPinLabel(instantLabel);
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
    setStepLocationSelected(true);
    setVoiceFeedback(null);
  };

  const handleConfirmSearchStep = () => {
    const sanitizePointLabel = (pt: MapPoint): MapPoint => ({
      ...pt,
      label:
        pt.label && !isRawCoordinateLabel(pt.label)
          ? pt.label
          : getInstantPakistanAreaLabel(pt.lat, pt.lng),
    });

    if (fullSearchStep === 'pickup') {
      const confirmedPickup: MapPoint = sanitizePointLabel(
        searchDraftPickup || {
          label:
            searchPinLabel && !isRawCoordinateLabel(searchPinLabel)
              ? searchPinLabel
              : getInstantPakistanAreaLabel(searchPinCoords[0], searchPinCoords[1]),
          lat: searchPinCoords[0],
          lng: searchPinCoords[1],
        }
      );
      userManuallyPickedPickupRef.current = true;
      setPickup(confirmedPickup);
      setSearchDraftPickup(confirmedPickup);
      // Advance immediately to Step 2: Drop-off on the same full-screen map
      const dropSeed = searchDraftDropoff || dropoff || confirmedPickup;
      searchOpenedAtRef.current = Date.now();
      setStepLocationSelected(passengerHomeStyle !== 'map_express');
      setVoiceFeedback(null);
      setFullSearchStep('dropoff');
      setSearchPinCoords([dropSeed.lat, dropSeed.lng]);
      setSearchPinLabel(
        searchDraftDropoff?.label ||
          dropoff?.label ||
          tr(lang, 'Speak, search destination or drag map pin', 'منزل بولیں، لکھیں یا میپ پن ہلائیں')
      );
      setSearchFocusTarget({ lat: dropSeed.lat, lng: dropSeed.lng, zoom: 15, ts: Date.now() });
      return;
    }

    if (fullSearchStep === 'dropoff') {
      const confirmedPickup: MapPoint = sanitizePointLabel(
        searchDraftPickup ||
          pickup || {
            label: 'Islamabad / Rawalpindi',
            lat: DEFAULT_PAKISTAN_CENTER[0],
            lng: DEFAULT_PAKISTAN_CENTER[1],
          }
      );
      const confirmedDropoff: MapPoint = sanitizePointLabel(
        searchDraftDropoff || {
          label:
            searchPinLabel && !isRawCoordinateLabel(searchPinLabel)
              ? searchPinLabel
              : getInstantPakistanAreaLabel(searchPinCoords[0], searchPinCoords[1]),
          lat: searchPinCoords[0],
          lng: searchPinCoords[1],
        }
      );
      userManuallyPickedPickupRef.current = true;
      setPickup(confirmedPickup);
      setDropoff(confirmedDropoff);
      setFullSearchStep(null);
      setCustomOfferFare(null);
      setExpressVehiclePicked(passengerHomeStyle !== 'map_express');
      // Immediately open the compact Vehicle Strip and let StreetMap fitBounds frame the full route cleanly above the sheet
      setVehicleStripOpen(true);
      setFocusTarget(null);
    }
  };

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
          name: 'PRO',
          lat: d.lat,
          lng: d.lng,
          vehicle: d.vehicleCategoryId ? undefined : d.vehicle,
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

  const fallbackRoadKm =
    pickup && dropoff
      ? Math.max(1, Math.round(haversineEstKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng) * 1.25 * 10) / 10)
      : 6.5;
  const estimatedDistanceKm = routeResult?.distanceKm && routeResult.distanceKm > 0 ? routeResult.distanceKm : fallbackRoadKm;
  const selectedVehicleIdx = Math.max(
    0,
    displayedFleet.findIndex((v) => v.id === selectedVehicleId)
  );
  const selectedVehicle = displayedFleet[selectedVehicleIdx] || displayedFleet[0];
  const standardVehicleFare = estimateVehicleFare(selectedVehicle, estimatedDistanceKm);
  const { minFare: minAllowedFare, maxFare: maxAllowedFare } = getGoNowOfferBounds(
    selectedVehicle,
    standardVehicleFare,
    (config?.goNowMinOfferPct ?? 80) / 100,
    (config?.goNowMaxOfferPct ?? 135) / 100,
    estimatedDistanceKm
  );
  const activeOfferFare = Math.max(
    minAllowedFare,
    Math.min(maxAllowedFare, customOfferFare ?? standardVehicleFare)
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
    const courierSummary = courierMode
      ? `[PARCEL / COURIER]${parcelNote.trim() ? ` Parcel: ${parcelNote.trim()}` : ''}${
          receiverPhone.trim() ? ` | Receiver: ${receiverPhone.trim()}` : ''
        }`
      : undefined;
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
      notesOverride: courierSummary,
    });
  };

  const handleScheduleRideClick = useCallback(() => {
    setCourierMode(false);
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
  }, [onStartScheduleRide, pickup, dropoff, routeResult, selectedVehicleId]);

  const openSmartRouteSearch = useCallback(
    (asCourier = false) => {
      if (asCourier) {
        setCourierMode(true);
        const courierPreferred =
          displayedFleet.find(
            (v) => v.slug.includes('bike') || v.slug.includes('economy') || v.slug.includes('mini')
          ) || displayedFleet[0];
        if (courierPreferred) setSelectedVehicleId(courierPreferred.id);
      }
      const hasReadyPickup = Boolean(pickup && !isPlaceholderFaizabad(pickup));
      if ((passengerHomeStyle === 'lite' || passengerHomeStyle === 'classic') && !asCourier) {
        setClassicStepMode('vehicles');
        setStepSheetPos('half');
        setLiteMapTarget(hasReadyPickup ? 'dropoff' : 'pickup');
        setLiteMapOpen(true);
        return;
      }
      openFullScreenSearch(hasReadyPickup ? 'dropoff' : 'pickup');
    },
    [pickup, openFullScreenSearch, displayedFleet, passengerHomeStyle]
  );

  // Drawer custom events: Couriers, Saved Places (Schedule Ride handled authoritatively in PassengerBookingFlow)
  useEffect(() => {
    const onOpenCourier = () => openSmartRouteSearch(true);
    const onOpenSaved = () => setSavedPlacesOpen(true);
    window.addEventListener('pr:open-courier-booking', onOpenCourier);
    window.addEventListener('pr:open-saved-places', onOpenSaved);
    return () => {
      window.removeEventListener('pr:open-courier-booking', onOpenCourier);
      window.removeEventListener('pr:open-saved-places', onOpenSaved);
    };
  }, [openSmartRouteSearch]);

  const handleResetProLite = useCallback(() => {
    userManuallyPickedPickupRef.current = false;
    setDropoff(null);
    setRouteResult(null);
    setCustomOfferFare(null);
    setCourierMode(false);
    setParcelNote('');
    setReceiverPhone('');
    setExpandedVehicle(null);
    setVehicleStripOpen(false);
    setFullSearchStep(null);
    setLiteMapTarget('dropoff');
    setLiteSearchFocused(false);
    setLiteVoiceQuery(null);
    setClassicStepMode('vehicles');
    setStepSheetPos('half');
    if (fleetCategories[0]?.id) {
      setSelectedVehicleId(fleetCategories[0].id);
    }
    locateCurrentUser(true, false);
  }, [fleetCategories, locateCurrentUser]);

  const launchDestinationDirectly = useCallback(
    (dest: MapPoint) => {
      if (!isValidPakistanMapPoint(dest)) return;
      userManuallyPickedPickupRef.current = true;
      const readyPickup =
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
      setPickup(readyPickup);
      setDropoff(dest);
      setSearchDraftPickup(readyPickup);
      setSearchDraftDropoff(dest);
      setCustomOfferFare(null);
      setFullSearchStep(null);
      if (passengerHomeStyle === 'lite' || passengerHomeStyle === 'classic') {
        setClassicStepMode('vehicles');
        setStepSheetPos('half');
        setLiteMapTarget('dropoff');
        setLiteMapOpen(true);
        setVehicleStripOpen(false);
      } else {
        setVehicleStripOpen(true);
      }
      setFocusTarget(null);
    },
    [pickup, liveGpsCoords, lang, passengerHomeStyle]
  );

  // Classic Pill Bar Gold Mic: instant voice destination search -> resolves place & launches ride directly
  const startClassicHomeVoiceSearch = useCallback(() => {
    if (classicMicListening && classicMicRecRef.current) {
      try {
        classicMicRecRef.current.stop();
      } catch {
        // ignore
      }
      classicMicRecRef.current = null;
      setClassicMicListening(false);
      setClassicMicFeedback(null);
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setCourierMode(false);
      openSmartRouteSearch(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = lang === 'ur' ? 'ur-PK' : 'en-PK';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      classicMicRecRef.current = rec;
      setClassicMicListening(true);
      setClassicMicFeedback(
        tr(lang, 'Listening… say your destination', 'سن رہا ہے… منزل کا نام بولیں')
      );

      rec.onresult = async (ev: any) => {
        const spoken = String(ev?.results?.[0]?.[0]?.transcript || '').trim();
        setClassicMicListening(false);
        classicMicRecRef.current = null;
        if (!spoken) {
          setClassicMicFeedback(null);
          return;
        }
        setClassicMicFeedback(`"${spoken}"`);
        const originLat = liveGpsCoords?.lat ?? pickup?.lat ?? 33.6844;
        const originLng = liveGpsCoords?.lng ?? pickup?.lng ?? 73.0479;
        try {
          const res = await apiRequest<{
            results?: Array<{ id: string; label: string; lat: number; lng: number }>;
          }>(
            `/api/map/search?q=${encodeURIComponent(spoken)}&lat=${originLat}&lng=${originLng}`
          );
          const pkResults = (Array.isArray(res?.results) ? res.results : []).filter((r) =>
            isInsidePakistanCoords(r.lat, r.lng)
          );
          const top = pkResults.length > 0 ? pkResults[0] : null;
          if (top && isInsidePakistanCoords(top.lat, top.lng)) {
            setClassicMicFeedback(null);
            launchDestinationDirectly({ label: top.label, lat: top.lat, lng: top.lng });
            return;
          }
        } catch {
          // fallback to smart search
        }
        setClassicMicFeedback(null);
        setCourierMode(false);
        openSmartRouteSearch(false);
      };

      rec.onerror = () => {
        setClassicMicListening(false);
        classicMicRecRef.current = null;
        setClassicMicFeedback(null);
      };

      rec.onend = () => {
        setClassicMicListening(false);
        classicMicRecRef.current = null;
      };

      rec.start();
    } catch {
      setClassicMicListening(false);
      classicMicRecRef.current = null;
      setClassicMicFeedback(null);
      setCourierMode(false);
      openSmartRouteSearch(false);
    }
  }, [classicMicListening, lang, liveGpsCoords, pickup, launchDestinationDirectly, openSmartRouteSearch]);

  const handlePromoBannerClick = useCallback(
    (banner: BrandPromoBanner) => {
      if (banner.action === 'instant_search') {
        setCourierMode(false);
        openSmartRouteSearch(false);
        return;
      }
      if (banner.action === 'courier_parcel') {
        openSmartRouteSearch(true);
        return;
      }
      if (banner.action === 'schedule_ride') {
        handleScheduleRideClick();
        return;
      }
      if (banner.action === 'route_browser') {
        onOpenRouteBrowser();
        return;
      }
      if (banner.action === 'vehicle_category' && banner.vehicleSlug) {
        setCourierMode(false);
        const slug = banner.vehicleSlug.toLowerCase();
        const target =
          displayedFleet.find(
            (v) =>
              v.slug.toLowerCase() === slug ||
              v.id.toLowerCase().includes(slug) ||
              v.name.toLowerCase().includes(slug)
          ) ||
          (config?.fleet || []).find((v) => v.slug.toLowerCase() === slug) ||
          displayedFleet[0];
        if (target) {
          setSelectedVehicleId(target.id);
        }
        if (dropoff) {
          setVehicleStripOpen(true);
        } else {
          openSmartRouteSearch(false);
        }
      }
    },
    [displayedFleet, config?.fleet, dropoff, openSmartRouteSearch, onOpenRouteBrowser, handleScheduleRideClick]
  );

  const discoveryRecentPlaces = useMemo(() => {
    const items: Array<{ id: string; short: string; point: MapPoint; mins: number }> = [];
    const seen = new Set<string>();
    const origin = liveGpsCoords || (pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
    for (const b of [...(Array.isArray(passengerBookings) ? passengerBookings : [])].sort((a, b2) =>
      String(b2.created_at || '').localeCompare(String(a.created_at || ''))
    )) {
      if (!b?.dropoff_address || !isInsidePakistanCoords(b.dropoff_lat, b.dropoff_lng)) {
        continue;
      }
      const short = extractShortAreaName(b.dropoff_address, '', lang) || b.dropoff_address.split(',')[0].trim();
      const key = short.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const lat = Number(b.dropoff_lat);
      const lng = Number(b.dropoff_lng);
      const mins =
        b.duration_min && b.duration_min > 0
          ? Math.round(b.duration_min)
          : origin
          ? Math.max(6, Math.round(haversineEstKm(origin.lat, origin.lng, lat, lng) * 2.2))
          : 18;
      items.push({ id: b.id, short, point: { label: b.dropoff_address, lat, lng }, mins });
      if (items.length >= 3) break;
    }
    if (items.length === 0) {
      const defaults = [
        { id: 'rec-pwd', short: 'PWD Housing Society', label: 'PWD Housing Society, Islamabad Expressway', lat: 33.5683, lng: 73.1449, mins: 20 },
        { id: 'rec-airport', short: 'Islamabad Airport', label: 'Islamabad International Airport', lat: 33.5607, lng: 72.8516, mins: 28 },
        { id: 'rec-blue', short: 'Blue Area', label: 'Blue Area, Jinnah Avenue, Islamabad', lat: 33.7077, lng: 73.0501, mins: 12 },
      ];
      for (const d of defaults) {
        items.push({ id: d.id, short: d.short, point: { label: d.label, lat: d.lat, lng: d.lng }, mins: d.mins });
      }
    }
    return items;
  }, [passengerBookings, liveGpsCoords, pickup, lang]);

  return (
    <div
      className={
        fullSearchStep ||
        vehicleStripOpen ||
        passengerHomeStyle === 'map_express' ||
        passengerHomeStyle === 'lite' ||
        (passengerHomeStyle === 'classic' && liteMapOpen)
          ? 'relative flex-1 min-h-0 w-full h-[100dvh] overflow-hidden flex flex-col'
          : 'relative w-full min-h-[100dvh] flex flex-col touch-pan-y'
      }
    >
      {/* INTERACTIVE LIVE MAP CANVAS (Active when selecting route or choosing vehicle/fare) */}
      {(vehicleStripOpen && !fullSearchStep) && (
        <div className="absolute inset-0 w-full h-full z-0">
          <StreetMap
            center={mapCenter}
            zoom={14}
            pickup={pickup}
            dropoff={dropoff}
            route={routeResult}
            onRouteComputed={setRouteResult}
            fitPadding={
              !vehicleSheetFull
                ? {
                    top: 126,
                    bottom: Math.round((typeof window !== 'undefined' ? window.innerHeight : 760) * 0.48),
                    left: 32,
                    right: 32,
                  }
                : null
            }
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
            partnerDisplayMode={dropoff || courierMode ? 'public_category' : 'public_minimal'}
            focusTarget={focusTarget}
            fullBleed
            heightClass="h-full w-full"
            hideMapControls={passengerHomeStyle === 'map_express'}
            expressMapEnhanced={passengerHomeStyle === 'map_express'}
            expressRailPositionClass="right-3 top-28"
            lang={lang}
            controlsLayout="side-rail"
            sideRailClass="left-3 top-[28%] -translate-y-1/2"
            onMapPick={async (lat, lng) => {
              if (fullSearchStep || !isInsidePakistanCoords(lat, lng)) return;
              const instant = getInstantPakistanAreaLabel(lat, lng);
              setDropoff({ label: instant, lat, lng });
              setVehicleStripOpen(true);
              const resolved = await reverseGeocodePakistan(lat, lng);
              if (resolved && !isRawCoordinateLabel(resolved)) {
                setDropoff({ label: resolved, lat, lng });
              }
            }}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* FULL-SCREEN INTERACTIVE MAP SEARCH OVERLAY WITH 60FPS AERIAL FLY-IN */}
      {/* =================================================================== */}
      {fullSearchStep && (
        <div
          className="pr-bloom-open fixed top-0 left-0 right-0 z-[90] bg-ds-obsidian overflow-hidden"
          style={{ height: '100lvh' }}
        >
          {/* 100% Full-Screen Live Map with Center Pin + Cinematic Fly-In */}
          <div className="absolute inset-0 z-0">
            <StreetMap
              center={searchPinCoords}
              zoom={16}
              cinematicIntro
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
              hideMapControls={passengerHomeStyle === 'map_express'}
              expressMapEnhanced={passengerHomeStyle === 'map_express'}
              expressRailPositionClass="left-3 top-28"
              lang={lang}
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

          {/* TOP FLOATING COMPACT FROSTED SEARCH BAR (Express Map has Search + Schedule; Classic & Lite keep clean original GPS/Close) */}
          <div className="fixed top-0 left-0 right-0 z-40 w-full max-w-2xl mx-auto px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pointer-events-none">
            <div
              className={`pr-preserve-light pointer-events-auto shadow-[0_10px_28px_rgba(13,13,16,0.16)] text-ds-text px-2.5 py-2 space-y-1.5 ${
                passengerHomeStyle === 'map_express'
                  ? 'rounded-[1.35rem] border border-[#D4A017]/30 bg-white/98'
                  : 'rounded-2xl border border-black/[0.08] bg-white/96'
              }`}
            >
              {/* Single Compact Action Row */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (fullSearchStep === 'dropoff') {
                      const prevPickup = searchDraftPickup || pickup;
                      searchOpenedAtRef.current = Date.now();
                      setFullSearchStep('pickup');
                      setStepLocationSelected(passengerHomeStyle !== 'map_express' || Boolean(prevPickup));
                      if (prevPickup) {
                        setSearchPinCoords([prevPickup.lat, prevPickup.lng]);
                        setSearchPinLabel(prevPickup.label);
                        setSearchFocusTarget({ lat: prevPickup.lat, lng: prevPickup.lng, zoom: 16, ts: Date.now() });
                      }
                    } else {
                      setFullSearchStep(null);
                    }
                  }}
                  className="pr-no-3d w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-zinc-100/90 hover:bg-zinc-200/80 text-ds-text flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                </button>

                {/* Step 1 / 2 Toggle Badge */}
                <button
                  type="button"
                  onClick={() => {
                    searchOpenedAtRef.current = Date.now();
                    if (fullSearchStep === 'pickup') {
                      setFullSearchStep('dropoff');
                      setStepLocationSelected(passengerHomeStyle !== 'map_express' || Boolean(searchDraftDropoff));
                      const pt = searchDraftDropoff || dropoff || searchDraftPickup || pickup;
                      if (pt) {
                        setSearchPinCoords([pt.lat, pt.lng]);
                        setSearchPinLabel(
                          searchDraftDropoff?.label ||
                            dropoff?.label ||
                            tr(lang, 'Search destination or drag map pin', 'منزل لکھیں یا میپ پن ہلائیں')
                        );
                        setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 15, ts: Date.now() });
                      }
                    } else {
                      setFullSearchStep('pickup');
                      setStepLocationSelected(passengerHomeStyle !== 'map_express' || Boolean(searchDraftPickup));
                      const pt = searchDraftPickup || pickup;
                      if (pt) {
                        setSearchPinCoords([pt.lat, pt.lng]);
                        setSearchPinLabel(pt.label);
                        setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
                      }
                    }
                  }}
                  title={
                    fullSearchStep === 'pickup'
                      ? tr(lang, 'Step 1: Pickup (tap to switch to Drop-off)', 'مرحلہ 1: پک اپ (منزل کے لیے دبائیں)')
                      : tr(lang, 'Step 2: Drop-off (tap to switch to Pickup)', 'مرحلہ 2: منزل (پک اپ کے لیے دبائیں)')
                  }
                  className={`pr-no-3d w-7 h-7 rounded-full text-xs font-black flex items-center justify-center shrink-0 shadow-sm transition-colors cursor-pointer ${
                    fullSearchStep === 'pickup'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}
                >
                  {fullSearchStep === 'pickup' ? '1' : '2'}
                </button>

                {/* Clean Inline Autocomplete Search Input */}
                <div className="flex-1 min-w-0">
                  <LocationAutocomplete
                    key={`full-search-${fullSearchStep}`}
                    lang={lang}
                    compactBar
                    hideInlineMapPick
                    pinColor={fullSearchStep === 'pickup' ? 'green' : 'red'}
                    voiceSearchQuery={stepVoiceQuery}
                    placeholder={
                      fullSearchStep === 'pickup'
                        ? tr(lang, 'Search pickup...', 'پک اپ لکھیں...')
                        : tr(lang, 'Search drop-off...', 'منزل لکھیں...')
                    }
                    value={fullSearchStep === 'pickup' ? searchDraftPickup : searchDraftDropoff}
                    recentPlaces={recentPlacesForStep}
                    recentHeaderLabel={tr(lang, 'Recent & Popular Places', 'حالیہ اور مشہور مقامات')}
                    onFocusChange={setSearchInputFocused}
                    dropdownMaxHeightPx={Math.max(190, Math.min(360, visualViewportH - 165))}
                    onSelect={(pt) => {
                      setStepVoiceQuery(null);
                      handleSearchAutocompletePick(pt);
                    }}
                  />
                </div>

                {/* Right Action: Express Map shows sleek slim Schedule pill; Classic & Lite keep original GPS / Close */}
                {passengerHomeStyle === 'map_express' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFullSearchStep(null);
                      handleScheduleRideClick();
                    }}
                    className="pr-no-3d pr-no-recolor pr-pop-btn shrink-0 h-8 px-2.5 rounded-full bg-[#12151C] text-[#F5D061] border border-[#D4A017]/50 text-[11px] font-bold flex items-center gap-1 shadow-xs cursor-pointer"
                  >
                    <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr(lang, 'Schedule', 'شیڈول')}</span>
                  </button>
                ) : fullSearchStep === 'pickup' ? (
                  <button
                    type="button"
                    onClick={() => locateCurrentUser(true, true, true)}
                    title={tr(lang, 'Use My Live GPS', 'میری لائیو لوکیشن')}
                    className="pr-no-3d shrink-0 w-9 h-9 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="Live GPS"
                  >
                    {locating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Crosshair className="w-4 h-4" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFullSearchStep(null)}
                    className="pr-no-3d w-9 h-9 rounded-full bg-zinc-100/90 hover:bg-zinc-200/80 text-zinc-700 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    aria-label="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Clean Single-Line Route Context Strip */}
              <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] leading-tight">
                {fullSearchStep === 'dropoff' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const prevPickup = searchDraftPickup || pickup;
                        searchOpenedAtRef.current = Date.now();
                        setFullSearchStep('pickup');
                        setStepLocationSelected(passengerHomeStyle !== 'map_express' || Boolean(prevPickup));
                        if (prevPickup) {
                          setSearchPinCoords([prevPickup.lat, prevPickup.lng]);
                          setSearchPinLabel(prevPickup.label);
                          setSearchFocusTarget({ lat: prevPickup.lat, lng: prevPickup.lng, zoom: 16, ts: Date.now() });
                        }
                      }}
                      className="pr-no-3d min-w-0 flex-1 text-start truncate text-zinc-600 hover:text-ds-text cursor-pointer"
                    >
                      <span className="font-extrabold text-emerald-700 me-1">A:</span>
                      <span>{(searchDraftPickup || pickup)?.label || tr(lang, 'Pickup point', 'پک اپ مقام')}</span>
                    </button>
                    <span className="shrink-0 font-extrabold text-ds-text">
                      {tr(lang, 'Set drop-off pin', 'منزل پن لگائیں')}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate text-zinc-600">
                      <span className="font-extrabold text-emerald-700 me-1">1:</span>
                      {passengerHomeStyle === 'map_express'
                        ? tr(lang, 'Search, speak or drag map pin', 'لکھیں، بولیں یا میپ پن ہلائیں')
                        : tr(lang, 'Move map or search pickup point', 'میپ ہلائیں یا پک اپ لکھیں')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        searchOpenedAtRef.current = Date.now();
                        setFullSearchStep('dropoff');
                        setStepLocationSelected(passengerHomeStyle !== 'map_express' || Boolean(searchDraftDropoff));
                        const pt = searchDraftDropoff || dropoff || searchDraftPickup || pickup;
                        if (pt) {
                          setSearchPinCoords([pt.lat, pt.lng]);
                          setSearchFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 15, ts: Date.now() });
                        }
                      }}
                      className="pr-no-3d shrink-0 font-extrabold text-rose-600 hover:underline cursor-pointer"
                    >
                      {tr(lang, '2. Drop-off →', '2. منزل ←')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT-SIDE FLOATING GPS BUTTON ON FULL-SCREEN SEARCH MAP */}
          {!searchInputFocused && (
            <div className="fixed right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => locateCurrentUser(true, true, true)}
                aria-label="Center on my GPS"
                className="pr-preserve-light pr-no-3d w-11 h-11 rounded-full shadow-xl border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text flex items-center justify-center hover:border-ds-gold transition-colors cursor-pointer"
              >
                {locating ? (
                  <Loader2 className="w-5 h-5 animate-spin text-ds-gold" />
                ) : (
                  <Crosshair className="w-5 h-5 text-ds-text" />
                )}
              </button>
            </div>
          )}

          {/* BOTTOM BAR: Slim Floating Voice Capsule ONLY on Express Map until location picked -> Slides Up Confirm */}
          <div
            className={`fixed bottom-0 left-0 right-0 z-30 w-full max-w-2xl mx-auto px-3 pb-[max(0.95rem,env(safe-area-inset-bottom))] transition-opacity duration-150 ${
              searchInputFocused ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <AnimatePresence mode="wait">
              {passengerHomeStyle === 'map_express' && !stepLocationSelected ? (
                <motion.div
                  key={`voice-capsule-${fullSearchStep}`}
                  initial={{ y: 20, opacity: 0, scale: 0.96 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: 18, opacity: 0, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                  className="flex flex-col items-center gap-2"
                >
                  {voiceFeedback && (
                    <div className="px-3 py-1 rounded-full bg-[#12151C]/96 text-[#F5D061] text-[11.5px] font-bold shadow-lg border border-[#D4A017]/40">
                      {voiceFeedback}
                    </div>
                  )}

                  {/* Slim, Compact Floating Capsule Pill */}
                  <div className="inline-flex items-center gap-1.5 p-1.5 rounded-full border border-black/10 dark:border-[#D4A017]/30 bg-white/97 dark:bg-[#11131A]/97 shadow-[0_10px_28px_rgba(0,0,0,0.22)]">
                    <VoiceTranscribeButton
                      lang={lang}
                      compact={false}
                      autoStopOnSilence
                      title={
                        fullSearchStep === 'pickup'
                          ? tr(lang, 'Speak Pickup', 'پک اپ بولیں')
                          : tr(lang, 'Speak Drop-off', 'منزل بولیں')
                      }
                      onListeningChange={(active) => {
                        setVoiceListening(active);
                        if (active) {
                          setVoiceFeedback(
                            fullSearchStep === 'pickup'
                              ? tr(lang, 'Listening for pickup location...', 'پک اپ لوکیشن سن رہا ہے...')
                              : tr(lang, 'Listening for destination...', 'منزل سن رہا ہے...')
                          );
                        }
                      }}
                      onInterimTranscript={(interim) => {
                        setVoiceFeedback(`"${interim}"`);
                      }}
                      onTranscript={(spoken) => {
                        if (passengerHomeStyle === 'map_express') {
                          const parsed = parseExpressVoicePickupDropoff(spoken);
                          if (parsed.pickupQuery && parsed.dropoffQuery) {
                            setVoiceFeedback(null);
                            void handleExpressVoicePickupDropoff(spoken);
                            return;
                          }
                          setVoiceFeedback(null);
                          setStepVoiceQuery(parsed.dropoffQuery || spoken);
                          setSearchInputFocused(true);
                          return;
                        }
                        setVoiceFeedback(null);
                        setStepVoiceQuery(spoken);
                        setSearchInputFocused(true);
                      }}
                      onError={(msg) => setVoiceFeedback(msg)}
                    />

                    {fullSearchStep === 'pickup' && (
                      <button
                        type="button"
                        onClick={() => locateCurrentUser(true, true, true)}
                        className="pr-no-3d pr-pop-btn h-9 px-3 rounded-full bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {locating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Crosshair className="w-3.5 h-3.5" />
                        )}
                        <span>{tr(lang, 'GPS', 'GPS')}</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key={`confirm-card-${fullSearchStep}`}
                  initial={{ y: 38, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 30, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="rounded-ds-3xl border border-ds-border bg-ds-surface/98 text-ds-text p-3.5 sm:p-4 shadow-2xl space-y-3"
                >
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
                    {passengerHomeStyle === 'map_express' && (
                      <button
                        type="button"
                        onClick={startStepVoiceSearch}
                        aria-label={tr(lang, 'Speak again', 'دوبارہ بولیں')}
                        className={`pr-no-3d w-8 h-8 rounded-full flex items-center justify-center shrink-0 border cursor-pointer ${
                          voiceListening
                            ? 'bg-red-600 border-red-500 text-white animate-pulse'
                            : 'bg-zinc-100 dark:bg-white/10 border-black/10 dark:border-white/15 text-ds-text'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleConfirmSearchStep}
                    className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-5 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm sm:text-ds-base flex items-center justify-center gap-2 shadow-md transition-colors active:scale-[0.98] cursor-pointer"
                  >
                    <Check className="w-5 h-5 stroke-[2.75]" />
                    <span>
                      {fullSearchStep === 'pickup'
                        ? tr(lang, 'Confirm Pickup → Select Drop-off', 'پک اپ کنفرم کریں ← منزل چنیں')
                        : tr(lang, 'Confirm Drop-off & View Vehicles', 'منزل کنفرم کریں اور گاڑیاں دیکھیں')}
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* Removed legacy floating map-first Top Bar (supplanted by sleek Discovery Hub) */}

      {/* =================================================================== */}
      {/* FULL-WIDTH VERTICAL SCROLLABLE VEHICLE STRIP (AFTER CONFIRMING ROUTE) */}
      {/* 100% Left-to-Right Full Width Cards, Scroll Up/Down Through ALL Vehicles */}
      {/* =================================================================== */}
      {!fullSearchStep && vehicleStripOpen && dropoff ? (
        <>
          {/* Clean Floating Top 2-Row Route Bar (Sculpted Obsidian-Gold Capsule on Express Map) */}
          {!vehicleSheetFull && (
            <div className="absolute top-14 sm:top-16 left-3 right-3 z-20 max-w-2xl mx-auto flex items-center gap-2.5">
              {uiControls?.servicePickDropEnabled !== false && (
                <button
                  type="button"
                  onClick={() => handleScheduleRideClick()}
                  className={`pr-no-3d pr-pop-btn px-2.5 py-2 rounded-2xl border shadow-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                    passengerHomeStyle === 'map_express'
                      ? 'bg-[#12151C]/95 border-[#D4A017]/55 text-[#F5D061] hover:bg-[#1A1E28]'
                      : 'bg-white/95 dark:bg-[#141720]/95 border-black/10 dark:border-white/15 text-ds-text hover:border-ds-gold/60'
                  }`}
                  aria-label={tr(lang, 'Schedule Ride', 'شیڈول رائیڈ')}
                  title={tr(lang, 'Schedule Ride', 'شیڈول رائیڈ')}
                >
                  <CalendarDays className="w-4.5 h-4.5 shrink-0" />
                  <span className="text-[10px] font-bold leading-none whitespace-nowrap">
                    {tr(lang, 'Schedule', 'شیڈول')}
                  </span>
                </button>
              )}

              <div
                className={`flex-1 min-w-0 shadow-xl overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08] ${
                  passengerHomeStyle === 'map_express'
                    ? 'rounded-[1.4rem] bg-white/98 dark:bg-[#0D0F16]/98 border border-[#D4A017]/35'
                    : 'rounded-2xl bg-white/98 dark:bg-[#141720]/98 border border-black/8 dark:border-white/12'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openFullScreenSearch('pickup')}
                  className="pr-no-3d w-full px-3.5 py-2 flex items-center gap-2.5 text-start hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <span className="w-6 h-6 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <MapPin className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-medium text-ds-text-muted leading-none">
                      {tr(lang, 'From', 'پِک اپ')}
                    </span>
                    <span className="block text-[13px] font-bold text-ds-text truncate mt-0.5 leading-tight">
                      {pickupShort}
                    </span>
                  </div>
                </button>

                <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openFullScreenSearch('dropoff')}
                    className="pr-no-3d flex-1 min-w-0 flex items-center gap-2.5 text-start cursor-pointer"
                  >
                    <span className="w-6 h-6 rounded-full bg-ds-gold/15 text-ds-gold-deep dark:text-ds-gold-bright flex items-center justify-center shrink-0">
                      <Navigation className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block text-[10.5px] font-medium text-ds-text-muted leading-none tabular-nums">
                        {tr(lang, 'To', 'منزل')}
                        {routeResult
                          ? ` · ${routeResult.durationMin} ${tr(lang, 'min', 'منٹ')} · ${routeResult.distanceKm} km`
                          : ''}
                      </span>
                      <span className="block text-[13px] font-bold text-ds-text truncate mt-0.5 leading-tight">
                        {dropoffShort}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => openFullScreenSearch('dropoff')}
                    aria-label={tr(lang, 'Edit route', 'روٹ بدلیں')}
                    className="pr-no-3d w-8 h-8 rounded-full bg-zinc-100 dark:bg-white/10 text-ds-text flex items-center justify-center shrink-0 hover:bg-ds-surface-gold/50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Clean Flagship Bottom Vehicle & Fare Sheet */}
          <div
            className={`pr-bloom-open left-0 right-0 bottom-0 w-full flex flex-col justify-end ${
              vehicleSheetFull ? 'fixed inset-x-0 top-0 z-50 bg-black/35 backdrop-blur-[2px]' : 'absolute z-30'
            }`}
          >
            <div
              style={{
                transform: sheetDragY !== 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
              }}
              className={`w-full max-w-2xl mx-auto border-t sm:border text-ds-text shadow-[0_-18px_48px_rgba(0,0,0,0.26)] flex flex-col transition-[height,max-height,border-radius] duration-300 ease-out ${
                passengerHomeStyle === 'map_express'
                  ? 'border-[#D4A017]/35 bg-white/98 dark:bg-[#0B0D13]/98'
                  : 'border-black/8 dark:border-white/12 bg-white dark:bg-[#11131A]'
              } ${
                vehicleSheetFull
                  ? 'h-[95dvh] max-h-[100dvh] rounded-t-3xl'
                  : passengerHomeStyle === 'map_express'
                  ? 'max-h-[52dvh] rounded-t-[2rem]'
                  : 'max-h-[50dvh] rounded-t-[1.75rem]'
              }`}
            >
              {/* Minimal Drag Handle Header */}
              <div
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement)?.closest('button')) return;
                  sheetDragStartRef.current = { y: e.clientY, startFull: vehicleSheetFull };
                }}
                onPointerMove={(e) => {
                  if (!sheetDragStartRef.current) return;
                  const dy = e.clientY - sheetDragStartRef.current.y;
                  if (!sheetDragStartRef.current.startFull && dy < 0) {
                    setSheetDragY(Math.max(-90, dy * 0.45));
                  } else if (sheetDragStartRef.current.startFull && dy > 0) {
                    setSheetDragY(Math.min(120, dy * 0.5));
                  }
                }}
                onPointerUp={(e) => {
                  if (!sheetDragStartRef.current) return;
                  const dy = e.clientY - sheetDragStartRef.current.y;
                  if (!sheetDragStartRef.current.startFull && dy < -42) {
                    setVehicleSheetFull(true);
                  } else if (sheetDragStartRef.current.startFull && dy > 48) {
                    setVehicleSheetFull(false);
                  }
                  sheetDragStartRef.current = null;
                  setSheetDragY(0);
                }}
                onPointerCancel={() => {
                  sheetDragStartRef.current = null;
                  setSheetDragY(0);
                }}
                className="px-4 pt-2 pb-1.5 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
              >
                <div className="flex flex-col items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() => setVehicleSheetFull((v) => !v)}
                    aria-label={
                      vehicleSheetFull
                        ? tr(lang, 'Collapse to map view', 'نقشہ دکھائیں')
                        : tr(lang, 'Expand to full screen', 'پوری اسکرین کھولیں')
                    }
                    className="pr-no-3d inline-flex flex-col items-center justify-center gap-1 px-4 py-0.5 rounded-xl hover:bg-zinc-100/80 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/25 block" />
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ds-text-muted">
                      {vehicleSheetFull ? (
                        <>
                          <ChevronDown className="w-3.5 h-3.5 text-ds-gold-deep dark:text-ds-gold-bright" />
                          <span>{tr(lang, 'Show Map', 'میپ دیکھیں')}</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp className="w-3.5 h-3.5 text-ds-gold-deep dark:text-ds-gold-bright" />
                          <span>{tr(lang, 'All Vehicles', 'تمام گاڑیاں دیکھیں')}</span>
                        </>
                      )}
                    </span>
                  </button>
                </div>

                {vehicleSheetFull && (
                  <div className="mt-1.5 mb-1 flex items-center justify-between gap-2 rounded-2xl bg-zinc-100/90 dark:bg-white/[0.06] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setVehicleSheetFull(false)}
                      className="pr-no-3d w-8 h-8 rounded-full bg-white dark:bg-white/10 text-ds-text flex items-center justify-center shrink-0"
                      aria-label={tr(lang, 'Minimize sheet', 'شیٹ چھوٹی کریں')}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    <div className="min-w-0 flex-1 text-start">
                      <span className="block text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                        {pickupShort}
                      </span>
                      <span className="block text-xs font-bold text-ds-text truncate">
                        → {dropoffShort}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openFullScreenSearch('pickup')}
                      className="pr-no-3d px-3 py-1 rounded-xl bg-white dark:bg-white/10 text-xs font-semibold text-ds-text shrink-0"
                    >
                      {tr(lang, 'Edit', 'بدلیں')}
                    </button>
                  </div>
                )}

                {courierMode && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ds-text">
                        {tr(lang, 'Courier & Parcel Details', 'کوریئر اور پارسل تفصیل')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCourierMode(false)}
                        className="text-xs font-semibold text-ds-gold-deep dark:text-ds-gold-bright hover:underline"
                      >
                        {tr(lang, 'Switch to Ride', 'رائیڈ پر جائیں')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={parcelNote}
                        onChange={(e) => setParcelNote(e.target.value)}
                        placeholder={tr(lang, 'Parcel details (e.g. Box, Documents)', 'پارسل کی تفصیل (مثلاً دستاویزات، باکس)')}
                        className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.05] text-xs font-medium text-ds-text focus:outline-none focus:border-ds-gold"
                      />
                      <div className="relative flex items-center">
                        <Phone className="w-3.5 h-3.5 text-ds-gold absolute start-3 pointer-events-none" />
                        <input
                          type="tel"
                          value={receiverPhone}
                          onChange={(e) => setReceiverPhone(e.target.value)}
                          placeholder={tr(lang, 'Receiver mobile (03XX...)', 'وصول کنندہ کا نمبر (03XX...)')}
                          className="w-full ps-8 pe-3 py-2 rounded-xl border border-zinc-200 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.05] text-xs font-medium text-ds-text focus:outline-none focus:border-ds-gold"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Ultra-Clean Vehicle List — Selected Expands with Inline - / PKR / + Fare Tray */}
              <div
                ref={vehicleListScrollRef}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-4 py-1.5 space-y-2"
              >
                {orderedFleet.map((veh, idx) => {
                  const isSelected =
                    selectedVehicleId === veh.id &&
                    (passengerHomeStyle !== 'map_express' || expressVehiclePicked);
                  const etaMin = routeResult?.durationMin || estimateVehicleEta(idx);
                  const seats = Number((veh as any).seating_capacity || (veh as any).seats || 4);
                  const vehFare = estimateVehicleFare(veh, estimatedDistanceKm);
                  const cleanVehicleTitle =
                    lang === 'ur'
                      ? veh.name
                      : veh.name.split('·')[0].trim();

                  if (!isSelected) {
                    return (
                      <div
                        key={veh.id}
                        ref={(el) => {
                          vehicleCardRefs.current[veh.id] = el;
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectVehicleWithPop(veh.id)}
                          className="pr-no-3d pr-tap cursor-pointer w-full rounded-2xl border border-zinc-200/85 dark:border-white/10 bg-white dark:bg-[#171A23] hover:border-ds-gold/60 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-16 h-11 rounded-xl bg-white border border-zinc-200/80 dark:border-[#D4A017]/30 flex items-center justify-center shrink-0 overflow-hidden">
                              <VehicleImage
                                src={veh.image_url}
                                alt={veh.name}
                                categorySlug={veh.slug || veh.id}
                                className="w-full h-full !rounded-xl"
                              />
                            </div>
                            <div className="min-w-0 flex-1 text-start">
                              <span className="block font-display text-[14.5px] font-bold leading-tight truncate text-ds-text">
                                {cleanVehicleTitle}
                              </span>
                              <span className="flex items-center gap-1 text-[11.5px] font-medium text-ds-text-muted tabular-nums truncate mt-0.5">
                                <Users className="w-3 h-3 shrink-0" />
                                <span>{seats} · {etaMin} {tr(lang, 'min', 'منٹ')}</span>
                              </span>
                            </div>
                          </div>

                          <span className="font-display font-bold text-[14.5px] text-ds-text tabular-nums shrink-0">
                            PKR {vehFare.toLocaleString()}
                          </span>
                        </button>
                      </div>
                    );
                  }

                  return (
                    <motion.div
                      ref={(el) => {
                        vehicleCardRefs.current[veh.id] = el;
                      }}
                      initial={{ opacity: 0.94, scale: 0.99 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      key={veh.id}
                      className="pr-no-3d w-full rounded-[1.35rem] border-2 border-ds-gold bg-white dark:bg-[#171922] shadow-[0_10px_28px_-12px_rgba(212,160,23,0.34)] relative z-10 p-3 space-y-2.5"
                    >
                      {/* Top Vehicle Summary Row */}
                      <div className="flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setExpandedVehicle(veh)}
                          aria-label={tr(lang, `View ${cleanVehicleTitle} details`, `${cleanVehicleTitle} کی تفصیل دیکھیں`)}
                          className="pr-no-3d w-18 h-12 rounded-xl bg-white border border-[#D4A017]/40 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer"
                        >
                          <VehicleImage
                            src={veh.image_url}
                            alt={veh.name}
                            categorySlug={veh.slug || veh.id}
                            className="w-full h-full !rounded-xl"
                          />
                        </button>

                        <div className="min-w-0 flex-1 text-start">
                          <span className="block font-display text-[16px] font-bold leading-tight truncate text-ds-text">
                            {cleanVehicleTitle}
                          </span>
                          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ds-text-muted tabular-nums mt-0.5">
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span>{seats} · {etaMin} {tr(lang, 'min', 'منٹ')}</span>
                            <span>· Rs {getGoNowRatePerKm(veh, dropoff ? estimatedDistanceKm : undefined)}/km</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedVehicle(veh)}
                          aria-label={tr(lang, 'Vehicle details', 'گاڑی کی تفصیل')}
                          className="pr-no-3d w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 hover:bg-ds-surface-gold/50 text-ds-text flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Clean InDrive-Style Centered Fare Adjuster Tray */}
                      <div className="rounded-2xl bg-zinc-100/85 dark:bg-white/[0.06] px-2.5 py-2 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                          onClick={() => setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50))}
                          aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                          className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center shadow-xs disabled:opacity-35 active:scale-95 transition-all cursor-pointer"
                        >
                          <Minus className="w-4 h-4 stroke-[2.5]" />
                        </button>

                        <div className="flex-1 min-w-0 text-center">
                          <span className="block font-display text-[20px] sm:text-[22px] font-bold text-ds-text tabular-nums leading-tight">
                            PKR {activeOfferFare.toLocaleString()}
                          </span>
                          <span className="block text-[11px] font-medium text-ds-text-muted mt-0.5">
                            {activeOfferFare === vehFare
                              ? tr(lang, 'Recommended fare', 'تجویز کردہ کرایہ')
                              : tr(
                                  lang,
                                  `Range PKR ${minAllowedFare.toLocaleString()} – ${maxAllowedFare.toLocaleString()}`,
                                  `حد PKR ${minAllowedFare.toLocaleString()} – ${maxAllowedFare.toLocaleString()}`
                                )}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                          onClick={() => setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50))}
                          aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                          className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center shadow-xs disabled:opacity-35 active:scale-95 transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Clean Sticky Footer: Slides Up When Vehicle Selected in Express Map */}
              <AnimatePresence mode="wait">
                {passengerHomeStyle === 'map_express' && !expressVehiclePicked ? (
                  <motion.div
                    key="pick-vehicle-hint"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 16 }}
                    className="px-4 py-2.5 border-t border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#11131A] shrink-0 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2"
                  >
                    <span className="text-xs font-bold text-ds-text-muted">
                      {tr(lang, 'Tap any vehicle above to open fare & confirm', 'کرایہ دیکھنے اور کنفرم کرنے کے لیے اوپر کسی گاڑی پر کلک کریں')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setVehicleSheetFull(false);
                        setVehicleStripOpen(false);
                      }}
                      className="pr-no-3d pr-no-recolor w-full h-11 rounded-2xl bg-[#11131A] hover:bg-[#1C202E] text-[#F5D061] border-2 border-[#D4A017]/75 dark:bg-[#F5D061] dark:hover:bg-[#FCE28B] dark:text-[#0D0D10] dark:border-[#FEF08A] text-[13px] font-black flex items-center justify-center gap-2 shadow-[0_8px_20px_-8px_rgba(13,13,16,0.45)] transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4 stroke-[2.6] rtl:rotate-180" />
                      <span>{tr(lang, 'Back to Map', 'واپس میپ پر جائیں')}</span>
                    </button>
                  </motion.div>
                ) : (
                  <motion.div
                    key="confirm-ride-cta"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 16 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    className="px-3.5 sm:px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#11131A] shrink-0 flex flex-col gap-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="h-12 px-3 rounded-2xl bg-zinc-100 dark:bg-white/[0.07] text-ds-text text-xs font-semibold flex items-center gap-1.5 shrink-0">
                        <Sparkles className="w-3.5 h-3.5 text-ds-gold-deep dark:text-ds-gold-bright" />
                        <span>{tr(lang, 'Cash', 'کیش')}</span>
                      </div>

                      <button
                        type="button"
                        disabled={submittingInstant}
                        onClick={handleLaunchInstantSearchNow}
                        className="pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink font-bold text-[14.5px] flex items-center justify-center gap-2 shadow-sm transition-colors active:scale-[0.98] disabled:opacity-55 cursor-pointer"
                      >
                        {submittingInstant ? (
                          <>
                            <Loader2 className="w-4.5 h-4.5 animate-spin shrink-0" />
                            <span>{tr(lang, 'Finding Driver...', 'ڈرائیور تلاش ہو رہا ہے...')}</span>
                          </>
                        ) : (
                          <span className="truncate">
                            {courierMode
                              ? tr(
                                  lang,
                                  `Send Parcel · PKR ${activeOfferFare.toLocaleString()}`,
                                  `پارسل بھیجیں · PKR ${activeOfferFare.toLocaleString()}`
                                )
                              : tr(
                                  lang,
                                  `Confirm & Find Driver · PKR ${activeOfferFare.toLocaleString()}`,
                                  `کنفرم کریں اور ڈرائیور تلاش کریں · PKR ${activeOfferFare.toLocaleString()}`
                                )}
                          </span>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setVehicleSheetFull(false);
                        setVehicleStripOpen(false);
                      }}
                      className="pr-no-3d pr-no-recolor w-full h-11 rounded-2xl bg-[#11131A] hover:bg-[#1C202E] text-[#F5D061] border-2 border-[#D4A017]/75 dark:bg-[#F5D061] dark:hover:bg-[#FCE28B] dark:text-[#0D0D10] dark:border-[#FEF08A] text-[13px] font-black flex items-center justify-center gap-2 shadow-[0_8px_20px_-8px_rgba(13,13,16,0.45)] transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                      <span>{tr(lang, 'Back', 'واپس جائیں')}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </>
      ) : null}

      {/* =================================================================== */}
      {/* PASSENGER DISCOVERY HUB (PK-DRIVE-SURPASSING HOME EXPERIENCE)       */}
      {/* Clean Hero Carousel -> 4 Bright Studio Services -> "Where to & for  */}
      {/* how much?" Split Card -> Recent Places -> Horizontal Rich Offers     */}
      {/* =================================================================== */}
      {!fullSearchStep && !vehicleStripOpen && (
        <>
        {/* DEDICATED PRO LITE FULL-SCREEN 3-STEP MAP FLOW (ONLY: TYPE, SPEAK, OR DRAG MAP PIN -> PICKUP -> DROP-OFF -> CONFIRM) */}
        <AnimatePresence>
        {passengerHomeStyle === 'lite' && liteMapOpen && (() => {
          const activeStepVeh = selectedVehicle || displayedFleet[0];
          const activeStepName = activeStepVeh
            ? (lang === 'ur' ? activeStepVeh.name : activeStepVeh.name.split('·')[0].trim())
            : tr(lang, 'Economy', 'اکانومی');
          const activeStepPickupPoint: MapPoint = pickup || {
            label: liveGpsCoords ? tr(lang, 'Current Location', 'موجودہ لوکیشن') : 'Islamabad / Rawalpindi',
            lat: liveGpsCoords?.lat ?? DEFAULT_PAKISTAN_CENTER[0],
            lng: liveGpsCoords?.lng ?? DEFAULT_PAKISTAN_CENTER[1],
          };
          const activeDropoffCandidate = proLiteStep === 'confirm' ? dropoff : (proLiteDropoffDraft || dropoff);
          const isPinStep = proLiteStep === 'pickup' || proLiteStep === 'dropoff';

          const moveProLiteToDropoff = (confirmedPickup: MapPoint) => {
            setPickup(confirmedPickup);
            setLiteSearchFocused(false);
            setLiteVoiceQuery(null);
            // Never auto-lock drop-off onto pickup — user drags freely or searches & presses Confirm Drop-off
            setProLiteDropoffDraft(dropoff);
            setProLiteStep('dropoff');
            gpsProgrammaticFlyUntilRef.current = Date.now() + 900;
            setFocusTarget({
              lat: dropoff ? dropoff.lat : confirmedPickup.lat,
              lng: dropoff ? dropoff.lng : confirmedPickup.lng,
              zoom: 15,
              ts: Date.now(),
            });
          };

          const moveProLiteToConfirm = (confirmedDropoff: MapPoint) => {
            if (!isValidPakistanMapPoint(confirmedDropoff)) return;
            setDropoff(confirmedDropoff);
            setProLiteDropoffDraft(confirmedDropoff);
            setLiteSearchFocused(false);
            setLiteVoiceQuery(null);
            setProLiteStep('confirm');
          };

          const handleProLiteBack = () => {
            setLiteSearchFocused(false);
            if (proLiteStep === 'confirm') {
              setProLiteStep('dropoff');
              if (dropoff) {
                setFocusTarget({ lat: dropoff.lat, lng: dropoff.lng, zoom: 15, ts: Date.now() });
              }
              return;
            }
            if (proLiteStep === 'dropoff') {
              setProLiteStep('pickup');
              setFocusTarget({
                lat: activeStepPickupPoint.lat,
                lng: activeStepPickupPoint.lng,
                zoom: 16,
                ts: Date.now(),
              });
              return;
            }
            setLiteMapOpen(false);
          };

          return (
            <motion.div
              key="pro-lite-fullscreen-map-flow"
              initial={{ opacity: 0.94, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-0 md:left-64 z-50 w-full md:w-[calc(100%-16rem)] h-[100dvh] bg-ds-surface-alt overflow-hidden select-none"
            >
              {/* FULL-SCREEN INTERACTIVE MAP (100% VIEWPORT — CONTINUOUS SMOOTH DRAGGING) */}
              <div className="absolute inset-0 w-full h-full">
                <StreetMap
                  center={
                    proLiteStep === 'pickup'
                      ? [activeStepPickupPoint.lat, activeStepPickupPoint.lng]
                      : activeDropoffCandidate
                      ? [activeDropoffCandidate.lat, activeDropoffCandidate.lng]
                      : [activeStepPickupPoint.lat, activeStepPickupPoint.lng]
                  }
                  zoom={proLiteStep === 'pickup' ? 16 : 15}
                  cinematicIntro={false}
                  centerPinMode={isPinStep}
                  hideMarkers={isPinStep}
                  pickup={activeStepPickupPoint}
                  dropoff={proLiteStep === 'confirm' ? dropoff : null}
                  route={proLiteStep === 'confirm' ? routeResult : null}
                  onRouteComputed={setRouteResult}
                  fitPadding={
                    proLiteStep === 'confirm' && dropoff
                      ? { top: 48, bottom: 250, left: 32, right: 32 }
                      : null
                  }
                  passengerLive={
                    liveGpsCoords
                      ? {
                          lat: liveGpsCoords.lat,
                          lng: liveGpsCoords.lng,
                          label: tr(lang, 'YOU', 'آپ'),
                        }
                      : null
                  }
                  partnerMarkers={partnerMarkers}
                  partnerDisplayMode="public_minimal"
                  focusTarget={focusTarget}
                  fullBleed
                  heightClass="h-full w-full"
                  hideMapControls
                  onCenterChange={
                    isPinStep
                      ? (lat, lng) => {
                          if (Date.now() < gpsProgrammaticFlyUntilRef.current) {
                            return;
                          }
                          if (proLiteGeocodeTimerRef.current !== null) {
                            window.clearTimeout(proLiteGeocodeTimerRef.current);
                          }
                          const seq = ++liteGeocodeSeqRef.current;
                          const stepSnapshot = proLiteStep;
                          // Debounce 280ms so continuous multi-swipe dragging stays 60fps with ZERO lag or snap-back
                          proLiteGeocodeTimerRef.current = window.setTimeout(async () => {
                            proLiteGeocodeTimerRef.current = null;
                            if (seq !== liteGeocodeSeqRef.current) return;
                            const instantLabel = getInstantPakistanAreaLabel(lat, lng);
                            if (stepSnapshot === 'pickup') {
                              userManuallyPickedPickupRef.current = true;
                              setPickup({ label: instantLabel, lat, lng });
                              try {
                                const resolved = await reverseGeocodePakistan(lat, lng);
                                if (seq === liteGeocodeSeqRef.current && resolved && !isRawCoordinateLabel(resolved)) {
                                  setPickup({ label: resolved, lat, lng });
                                }
                              } catch {
                                // Keep instant Pakistani area name
                              }
                            } else {
                              setProLiteDropoffDraft({ label: instantLabel, lat, lng });
                              try {
                                const resolved = await reverseGeocodePakistan(lat, lng);
                                if (seq === liteGeocodeSeqRef.current && resolved && !isRawCoordinateLabel(resolved)) {
                                  setProLiteDropoffDraft({ label: resolved, lat, lng });
                                }
                              } catch {
                                // Keep instant Pakistani area name
                              }
                            }
                          }, 280);
                        }
                      : undefined
                  }
                />

                {/* CENTER STATIONARY PIN (CONVERTS SEAMLESSLY FROM PICKUP A TO DROP-OFF B) */}
                {proLiteStep === 'pickup' && (
                  <StationaryMapPin
                    variant="pickup"
                    glyph="A"
                    label={tr(lang, 'Pickup', 'پک اپ')}
                  />
                )}
                {proLiteStep === 'dropoff' && (
                  <StationaryMapPin
                    variant="dropoff"
                    glyph="B"
                    label={tr(lang, 'Drop-off', 'منزل')}
                  />
                )}
              </div>

              {/* TOP FLOATING CONTROLS: CLEAN SEARCH BAR (TYPE) + SEPARATE STANDALONE MIC BUTTON (SPEAK) */}
              {isPinStep && (
                <div className="absolute inset-x-0 top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))] px-3 pointer-events-none">
                  <div className="max-w-xl mx-auto flex items-start gap-2">
                    <div className="pointer-events-auto flex-1 min-w-0 rounded-2xl bg-white/98 dark:bg-[#141722]/98 border border-black/10 dark:border-white/15 shadow-xl">
                      {proLiteStep === 'pickup' ? (
                        <LocationAutocomplete
                          key="pro-lite-step-pickup-input"
                          lang={lang}
                          compactBar
                          searchBarLg
                          clearResetsValue
                          hideInlineMapPick
                          hideVoiceButton
                          pinColor="green"
                          voiceSearchQuery={liteVoiceQuery}
                          placeholder={tr(lang, 'Type pickup address...', 'پک اپ کا پتہ لکھیں...')}
                          value={pickup}
                          recentPlaces={recentPlacesForStep}
                          recentHeaderLabel={tr(lang, 'Recent Locations', 'حالیہ مقامات')}
                          onFocusChange={setLiteSearchFocused}
                          dropdownMaxHeightPx={260}
                          onSelect={(pt) => {
                            if (pt) {
                              userManuallyPickedPickupRef.current = true;
                              setPickup(pt);
                              setLiteVoiceQuery(null);
                              setLiteSearchFocused(false);
                              gpsProgrammaticFlyUntilRef.current = Date.now() + 1000;
                              setFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
                            }
                          }}
                        />
                      ) : (
                        <LocationAutocomplete
                          key="pro-lite-step-dropoff-input"
                          lang={lang}
                          compactBar
                          searchBarLg
                          clearResetsValue
                          hideInlineMapPick
                          hideVoiceButton
                          pinColor="red"
                          voiceSearchQuery={liteVoiceQuery}
                          placeholder={tr(lang, 'Type drop-off address...', 'منزل کا پتہ لکھیں...')}
                          value={proLiteDropoffDraft}
                          recentPlaces={recentPlacesForStep}
                          recentHeaderLabel={tr(lang, 'Recent & Popular Places', 'حالیہ اور مشہور مقامات')}
                          onFocusChange={setLiteSearchFocused}
                          dropdownMaxHeightPx={260}
                          onSelect={(pt) => {
                            if (pt) {
                              setProLiteDropoffDraft(pt);
                              setLiteVoiceQuery(null);
                              setLiteSearchFocused(false);
                              gpsProgrammaticFlyUntilRef.current = Date.now() + 1000;
                              setFocusTarget({ lat: pt.lat, lng: pt.lng, zoom: 16, ts: Date.now() });
                            } else {
                              setProLiteDropoffDraft(null);
                              setDropoff(null);
                              setRouteResult(null);
                            }
                          }}
                        />
                      )}
                    </div>

                    {/* SEPARATE STANDALONE VOICE MIC BUTTON OUTSIDE SEARCH BAR */}
                    <div className="pointer-events-auto h-[48px] w-[48px] rounded-2xl bg-ds-obsidian dark:bg-gradient-to-br dark:from-[#F4C430] dark:to-[#D4A017] border border-ds-gold/60 shadow-xl flex items-center justify-center shrink-0">
                      <VoiceTranscribeButton
                        lang={lang}
                        variant={isDark ? 'on-light' : 'on-dark'}
                        title={
                          proLiteStep === 'pickup'
                            ? tr(lang, 'Speak pickup location', 'پک اپ لوکیشن بولیں')
                            : tr(lang, 'Speak drop-off location', 'منزل بولیں')
                        }
                        onInterimTranscript={(interim) => {
                          if (interim.trim()) {
                            setLiteVoiceQuery(interim.trim());
                            setLiteSearchFocused(true);
                          }
                        }}
                        onTranscript={(text) => {
                          const clean = text.trim();
                          if (clean) {
                            setLiteVoiceQuery(clean);
                            setLiteSearchFocused(true);
                          }
                        }}
                        onError={(msg) => toast.warning(msg)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* BOTTOM FLOATING ACTION CARD (COMPACT — BACK ARROW ON LEFT BESIDE CONFIRM BUTTON) */}
              {!liteSearchFocused && (
                <div className="absolute inset-x-0 bottom-0 z-30 px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] pointer-events-none">
                  <div className="max-w-xl mx-auto space-y-2.5">
                    {/* Floating GPS Recenter Button on Pickup & Drop-off steps */}
                    {isPinStep && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            if (proLiteStep === 'dropoff' && liveGpsCoords) {
                              setFocusTarget({ lat: liveGpsCoords.lat, lng: liveGpsCoords.lng, zoom: 16, ts: Date.now() });
                              return;
                            }
                            locateCurrentUser(true, false, true);
                          }}
                          aria-label={tr(lang, 'My GPS Location', 'میری لوکیشن')}
                          className="pr-no-3d pr-pop-btn pointer-events-auto w-11 h-11 rounded-full bg-white/95 dark:bg-[#141722]/95 border border-black/10 dark:border-white/15 shadow-lg text-blue-600 dark:text-sky-400 flex items-center justify-center cursor-pointer"
                        >
                          {locating ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            <Crosshair className="w-5 h-5" />
                          )}
                        </button>
                      </div>
                    )}

                    {/* Clean Compact Card */}
                    <div className="pointer-events-auto rounded-3xl bg-white/98 dark:bg-[#11131B]/98 backdrop-blur-md border border-black/10 dark:border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.22)] p-4 space-y-3">
                      {proLiteStep === 'pickup' && (
                        <>
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <span>{tr(lang, 'Pickup Location', 'پک اپ لوکیشن')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-ds-text-muted">{activeStepName}</span>
                            </div>
                            <p className="font-display text-[15px] font-extrabold text-ds-text truncate">
                              {activeStepPickupPoint.label}
                            </p>
                            <p className="text-xs text-ds-text-muted">
                              {tr(lang, 'Drag map freely, type above, or tap mic to speak', 'میپ گھسیٹیں، اوپر لکھیں یا مائیک دبا کر بولیں')}
                            </p>
                          </div>

                          <div dir="ltr" className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={handleProLiteBack}
                              aria-label={tr(lang, 'Back', 'واپس')}
                              className="pr-no-3d pr-pop-btn w-12 h-[50px] rounded-2xl bg-zinc-100 dark:bg-white/10 border border-black/10 dark:border-white/15 text-ds-text flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
                            >
                              <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveProLiteToDropoff(activeStepPickupPoint)}
                              className="pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-[50px] px-4 rounded-2xl bg-gradient-to-r from-[#EAB92E] via-[#DDA91E] to-[#C89412] text-[#0D0D10] font-display font-black text-[15px] flex items-center justify-center gap-2 shadow-md active:scale-[0.98] cursor-pointer"
                            >
                              <span>{tr(lang, 'Confirm Pickup', 'پک اپ کنفرم کریں')}</span>
                              <ArrowRight className={`w-4.5 h-4.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </>
                      )}

                      {proLiteStep === 'dropoff' && (
                        <>
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                              <span>{tr(lang, 'Drop-off Location', 'منزل (ڈراپ آف)')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-ds-text-muted truncate">{pickupShort}</span>
                            </div>
                            <p className="font-display text-[15px] font-extrabold text-ds-text truncate">
                              {proLiteDropoffDraft
                                ? proLiteDropoffDraft.label
                                : tr(lang, 'Drag map freely, type above, or tap mic to speak', 'میپ گھسیٹیں، اوپر لکھیں یا مائیک دبا کر منزل بولیں')}
                            </p>
                          </div>

                          <div dir="ltr" className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={handleProLiteBack}
                              aria-label={tr(lang, 'Back to Pickup', 'پک اپ پر واپس')}
                              className="pr-no-3d pr-pop-btn w-12 h-[50px] rounded-2xl bg-zinc-100 dark:bg-white/10 border border-black/10 dark:border-white/15 text-ds-text flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
                            >
                              <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
                            </button>
                            <button
                              type="button"
                              disabled={!proLiteDropoffDraft}
                              onClick={() => {
                                if (proLiteDropoffDraft) {
                                  moveProLiteToConfirm(proLiteDropoffDraft);
                                }
                              }}
                              className="pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-[50px] px-4 rounded-2xl bg-gradient-to-r from-[#EAB92E] via-[#DDA91E] to-[#C89412] text-[#0D0D10] font-display font-black text-[15px] flex items-center justify-center gap-2 shadow-md active:scale-[0.98] disabled:opacity-45 cursor-pointer"
                            >
                              <span>{tr(lang, 'Confirm Drop-off', 'منزل کنفرم کریں')}</span>
                              <ArrowRight className={`w-4.5 h-4.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </>
                      )}

                      {proLiteStep === 'confirm' && dropoff && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-ds-text-muted tabular-nums">
                                <span className="font-extrabold text-ds-text">{activeStepName}</span>
                                <span aria-hidden="true">·</span>
                                <span>{estimatedDistanceKm} km</span>
                                <span aria-hidden="true">·</span>
                                <span>~{routeResult?.durationMin || Math.max(5, Math.round(estimatedDistanceKm * 1.8))} {tr(lang, 'min', 'منٹ')}</span>
                              </div>
                              <p className="text-[13px] font-bold text-ds-text truncate mt-0.5">
                                {pickupShort} → {dropoffShort}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setProLiteStep('dropoff')}
                              className="pr-no-3d px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-white/10 text-xs font-bold text-ds-text shrink-0 cursor-pointer"
                            >
                              {tr(lang, 'Edit', 'بدلیں')}
                            </button>
                          </div>

                          <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] px-3 py-2 flex items-center justify-between gap-3">
                            <button
                              type="button"
                              disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                              onClick={() => setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50))}
                              aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                              className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center disabled:opacity-35 cursor-pointer"
                            >
                              <Minus className="w-4 h-4 stroke-[2.5]" />
                            </button>
                            <div className="text-center">
                              <span className="block font-display text-[20px] font-black text-ds-text tabular-nums leading-tight">
                                PKR {activeOfferFare.toLocaleString()}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                              onClick={() => setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50))}
                              aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                              className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center disabled:opacity-35 cursor-pointer"
                            >
                              <Plus className="w-4 h-4 stroke-[2.5]" />
                            </button>
                          </div>

                          <div dir="ltr" className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={handleProLiteBack}
                              aria-label={tr(lang, 'Back to Drop-off', 'منزل پر واپس')}
                              className="pr-no-3d pr-pop-btn w-12 h-[52px] rounded-2xl bg-zinc-100 dark:bg-white/10 border border-black/10 dark:border-white/15 text-ds-text flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
                            >
                              <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
                            </button>
                            <button
                              type="button"
                              disabled={submittingInstant}
                              onClick={() => {
                                setLiteMapOpen(false);
                                handleLaunchInstantSearchNow();
                              }}
                              className="pr-no-3d pr-no-recolor pr-on-accent flex-1 min-h-[52px] px-4 rounded-2xl bg-gradient-to-r from-[#EAB92E] via-[#DDA91E] to-[#C89412] text-[#0D0D10] font-display font-black text-[15.5px] flex items-center justify-center gap-2 shadow-[0_10px_24px_-10px_rgba(212,160,23,0.65)] active:scale-[0.98] disabled:opacity-55 cursor-pointer"
                            >
                              {submittingInstant ? (
                                <>
                                  <Loader2 className="w-4.5 h-4.5 animate-spin shrink-0" />
                                  <span>{tr(lang, 'Sending Ride...', 'رائیڈ بھیجی جا رہی ہے...')}</span>
                                </>
                              ) : (
                                <>
                                  <Check className="w-5 h-5 stroke-[3] shrink-0" />
                                  <span>{tr(lang, 'Confirm Ride', 'رائیڈ کنفرم کریں')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          );
        })()}
        </AnimatePresence>

        {/* CLASSIC MODE STEP 2: INTERACTIVE MAP + PRE-PINNED PICKUP + VEHICLE STRIP + SEARCH + HISTORY */}
        <AnimatePresence>
        {passengerHomeStyle === 'classic' && liteMapOpen && (() => {
          const activeStepVeh = selectedVehicle || displayedFleet[0];
          const activeStepName = activeStepVeh
            ? (lang === 'ur' ? activeStepVeh.name : activeStepVeh.name.split('·')[0].trim())
            : tr(lang, 'Economy', 'اکانومی');
          const activeStepPickupPoint: MapPoint = pickup || {
            label: liveGpsCoords ? tr(lang, 'Current Location', 'موجودہ لوکیشن') : 'Islamabad / Rawalpindi',
            lat: liveGpsCoords?.lat ?? DEFAULT_PAKISTAN_CENTER[0],
            lng: liveGpsCoords?.lng ?? DEFAULT_PAKISTAN_CENTER[1],
          };

          const stepHistoryList = (() => {
            const originLat = activeStepPickupPoint.lat;
            const originLng = activeStepPickupPoint.lng;
            const list: Array<{ id: string; title: string; point: MapPoint; kmAway: number }> = [];
            const seen = new Set<string>();
            const addDest = (id: string, title: string, point: MapPoint) => {
              const key = title.trim().toLowerCase();
              if (!key || seen.has(key)) return;
              seen.add(key);
              const kmAway = Math.max(
                0.5,
                Math.round(haversineEstKm(originLat, originLng, point.lat, point.lng) * 1.2 * 10) / 10
              );
              list.push({ id, title, point, kmAway });
            };
            for (const item of discoveryRecentPlaces) {
              addDest(item.id, item.short, item.point);
            }
            for (const qp of QUICK_POPULAR_PLACES) {
              if (list.length >= 6) break;
              addDest(qp.id, qp.short, { label: qp.label, lat: qp.lat, lng: qp.lng });
            }
            return list;
          })();

          return (
            <motion.div
              key="classic-lite-map-overlay"
              initial={{ opacity: 0.92, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 26 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 md:left-64 z-50 flex flex-col bg-white dark:bg-[#0D0F16] overflow-hidden"
            >
              {/* Top Interactive Map Area */}
              <div
                className={`relative w-full shrink-0 transition-[height] duration-300 ease-out ${
                  liteSearchFocused
                    ? 'h-[22dvh]'
                    : stepSheetPos === 'collapsed'
                    ? 'h-[82dvh]'
                    : stepSheetPos === 'full'
                    ? 'h-[22dvh]'
                    : dropoff
                    ? 'h-[40dvh]'
                    : 'h-[44dvh]'
                }`}
              >
                <StreetMap
                  center={
                    liteMapTarget === 'pickup'
                      ? [activeStepPickupPoint.lat, activeStepPickupPoint.lng]
                      : dropoff
                      ? [dropoff.lat, dropoff.lng]
                      : [activeStepPickupPoint.lat, activeStepPickupPoint.lng]
                  }
                  zoom={15}
                  cinematicIntro
                  centerPinMode={liteMapTarget === 'pickup'}
                  hideMarkers={liteMapTarget === 'pickup'}
                  pickup={activeStepPickupPoint}
                  dropoff={dropoff}
                  route={routeResult}
                  onRouteComputed={setRouteResult}
                  fitPadding={
                    dropoff
                      ? { top: 68, bottom: 36, left: 28, right: 28 }
                      : null
                  }
                  passengerLive={
                    liveGpsCoords
                      ? {
                          lat: liveGpsCoords.lat,
                          lng: liveGpsCoords.lng,
                          label: tr(lang, 'YOU', 'آپ'),
                        }
                      : {
                          lat: activeStepPickupPoint.lat,
                          lng: activeStepPickupPoint.lng,
                          label: tr(lang, 'YOU', 'آپ'),
                        }
                  }
                  partnerMarkers={partnerMarkers}
                  partnerDisplayMode={dropoff || courierMode ? 'public_category' : 'public_minimal'}
                  focusTarget={focusTarget}
                  fullBleed
                  heightClass="h-full w-full"
                  hideMapControls
                  onCenterChange={
                    liteMapTarget === 'pickup'
                      ? async (lat, lng) => {
                          userManuallyPickedPickupRef.current = true;
                          const seq = ++liteGeocodeSeqRef.current;
                          const immediateLabel = getInstantPakistanAreaLabel(lat, lng);
                          setPickup({ label: immediateLabel, lat, lng });
                          try {
                            const resolved = await reverseGeocodePakistan(lat, lng);
                            if (seq === liteGeocodeSeqRef.current && resolved && !isRawCoordinateLabel(resolved)) {
                              setPickup({ label: resolved, lat, lng });
                            }
                          } catch {
                            // Keep instant Pakistani area name cleanly
                          }
                        }
                      : undefined
                  }
                  onMapPick={async (lat, lng) => {
                    if (!isInsidePakistanCoords(lat, lng)) return;
                    const instant = getInstantPakistanAreaLabel(lat, lng);
                    const picked: MapPoint = { label: instant, lat, lng };
                    if (liteMapTarget === 'pickup') {
                      userManuallyPickedPickupRef.current = true;
                      setPickup(picked);
                    } else {
                      setDropoff(picked);
                    }
                    const resolved = await reverseGeocodePakistan(lat, lng);
                    if (resolved && !isRawCoordinateLabel(resolved)) {
                      const refined: MapPoint = { label: resolved, lat, lng };
                      if (liteMapTarget === 'pickup') {
                        setPickup(refined);
                      } else {
                        setDropoff(refined);
                      }
                    }
                  }}
                />

                {liteMapTarget === 'pickup' && (
                  <StationaryMapPin
                    variant="pickup"
                    glyph="A"
                    label={tr(lang, 'Pickup', 'پک اپ')}
                  />
                )}

                {/* Top Map Floating Bar: Back | Pickup Pill | Reset */}
                <div className="absolute inset-x-0 top-0 z-20 pt-[max(0.75rem,env(safe-area-inset-top))] px-3 flex items-center justify-between gap-2 pointer-events-none">
                  <button
                    type="button"
                    onClick={() => {
                      setLiteSearchFocused(false);
                      setLiteMapOpen(false);
                    }}
                    aria-label={tr(lang, 'Back', 'واپس')}
                    className="pr-no-3d pr-pop-btn pointer-events-auto w-10 h-10 rounded-full bg-white/96 dark:bg-[#141722]/96 border border-black/10 dark:border-white/15 shadow-lg text-ds-text flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
                  </button>

                  {/* Floating Pickup Point Chip (Tap to Switch Pickup) */}
                  <button
                    type="button"
                    onClick={() =>
                      setLiteMapTarget((prev) => (prev === 'pickup' ? 'dropoff' : 'pickup'))
                    }
                    className={`pr-no-3d pointer-events-auto max-w-[58%] h-10 px-3 rounded-2xl border shadow-lg flex items-center gap-2 text-start transition-colors cursor-pointer ${
                      liteMapTarget === 'pickup'
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-white/96 dark:bg-[#141722]/96 text-ds-text border-black/10 dark:border-white/15'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        liteMapTarget === 'pickup' ? 'bg-white' : 'bg-emerald-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block text-[9.5px] font-bold leading-none ${
                          liteMapTarget === 'pickup' ? 'text-emerald-100' : 'text-ds-text-muted'
                        }`}
                      >
                        {liteMapTarget === 'pickup'
                          ? tr(lang, 'Editing Pickup', 'پک اپ تبدیل ہو رہا ہے')
                          : tr(lang, 'Pickup point', 'پک اپ مقام')}
                      </span>
                      <span className="block text-[12px] font-extrabold truncate leading-tight mt-0.5">
                        {pickupShort}
                      </span>
                    </div>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 ${
                        liteMapTarget === 'pickup' ? 'text-white' : 'text-ds-text-muted'
                      } ${lang === 'ur' ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {/* Reset Locations Button */}
                  <button
                    type="button"
                    onClick={handleResetProLite}
                    aria-label={tr(lang, 'Reset locations', 'ری سیٹ کریں')}
                    className="pr-no-3d pr-pop-btn pointer-events-auto h-10 px-3 rounded-full bg-white/96 dark:bg-[#141722]/96 border border-black/10 dark:border-white/15 shadow-lg text-ds-text text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#B8860B] dark:text-[#F5D061]" />
                    <span>{tr(lang, 'Reset', 'ری سیٹ')}</span>
                  </button>
                </div>

                {/* GPS Recenter Floating Button on Bottom-Right of Map */}
                <button
                  type="button"
                  onClick={() => locateCurrentUser(true, false, true)}
                  aria-label={tr(lang, 'My GPS Location', 'میری لوکیشن')}
                  className="pr-no-3d pr-pop-btn absolute end-3 bottom-7 z-20 w-10 h-10 rounded-full bg-white/96 dark:bg-[#141722]/96 border border-black/10 dark:border-white/15 shadow-lg text-blue-600 dark:text-sky-400 flex items-center justify-center cursor-pointer"
                >
                  {locating ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  ) : (
                    <Navigation className="w-4.5 h-4.5 fill-current" />
                  )}
                </button>
              </div>

              {/* Bottom Sheet: Dual Up/Down Sheet Arrows -> Selected Vehicle Strip / Bento -> Search Bar -> Recent History / Book */}
              <motion.div
                initial={{ y: 46, opacity: 0.96 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="flex-1 min-h-0 -mt-5 relative z-30 rounded-t-[1.75rem] bg-white dark:bg-[#11131B] border-t border-zinc-200/80 dark:border-white/12 shadow-[0_-14px_38px_rgba(0,0,0,0.14)] flex flex-col"
              >
                {/* Dual Up / Down Sheet Arrow Controls + Touch Drag Bar */}
                <div
                  onTouchStart={(e) => {
                    liteMapDragStartYRef.current = e.touches[0]?.clientY ?? null;
                  }}
                  onTouchEnd={(e) => {
                    const startY = liteMapDragStartYRef.current;
                    const endY = e.changedTouches[0]?.clientY ?? null;
                    liteMapDragStartYRef.current = null;
                    if (startY !== null && endY !== null) {
                      const diff = startY - endY;
                      if (diff > 20) {
                        setStepSheetPos((prev) => (prev === 'collapsed' ? 'half' : 'full'));
                      } else if (diff < -20) {
                        setStepSheetPos((prev) => (prev === 'full' ? 'half' : 'collapsed'));
                      }
                    }
                  }}
                  className="flex items-center justify-center gap-2.5 pt-2 pb-1.5 px-4 shrink-0 touch-none"
                >
                  <button
                    type="button"
                    disabled={stepSheetPos === 'collapsed'}
                    onClick={() =>
                      setStepSheetPos((prev) => (prev === 'full' ? 'half' : 'collapsed'))
                    }
                    aria-label={tr(lang, 'Move sheet down to show more map', 'میپ دیکھنے کے لیے شیٹ نیچے کریں')}
                    className={`pr-no-3d w-8 h-6 rounded-full border flex items-center justify-center transition-all cursor-pointer disabled:opacity-30 disabled:cursor-default ${
                      stepSheetPos === 'collapsed'
                        ? 'border-zinc-200 dark:border-white/10 text-zinc-400'
                        : 'border-zinc-200/90 dark:border-white/15 bg-zinc-50 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 hover:border-[#D4A017] active:scale-95'
                    }`}
                  >
                    <ChevronDown className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <span
                    onClick={() =>
                      setStepSheetPos((prev) => (prev === 'collapsed' ? 'half' : prev === 'half' ? 'full' : 'half'))
                    }
                    className="w-9 h-1 rounded-full bg-zinc-300 dark:bg-white/25 cursor-pointer"
                  />

                  <button
                    type="button"
                    disabled={stepSheetPos === 'full'}
                    onClick={() =>
                      setStepSheetPos((prev) => (prev === 'collapsed' ? 'half' : 'full'))
                    }
                    aria-label={tr(lang, 'Move sheet up for more options', 'مزید آپشنز کے لیے شیٹ اوپر کریں')}
                    className={`pr-no-3d w-8 h-6 rounded-full border flex items-center justify-center transition-all cursor-pointer disabled:opacity-30 disabled:cursor-default ${
                      stepSheetPos === 'full'
                        ? 'border-zinc-200 dark:border-white/10 text-zinc-400'
                        : 'border-zinc-200/90 dark:border-white/15 bg-zinc-50 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 hover:border-[#D4A017] active:scale-95'
                    }`}
                  >
                    <ChevronUp className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* Compact Interactive Bar when Sheet is Collapsed (prevents blank white box) */}
                {stepSheetPos === 'collapsed' && (
                  <div className="px-3.5 pb-3 pt-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStepSheetPos('half')}
                      className="pr-no-3d w-full h-11 px-3.5 rounded-2xl border border-zinc-200/90 dark:border-white/12 bg-white dark:bg-[#181B25] flex items-center justify-between gap-2 text-start shadow-sm cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Search className="w-4 h-4 text-[#B8860B] dark:text-[#F5D061] shrink-0" />
                        <span className="text-[13px] font-extrabold text-ds-text truncate">
                          {dropoff
                            ? `${activeStepName} · ${dropoff.label.split(',')[0]}`
                            : tr(lang, 'Where to? Tap to choose vehicle & drop-off', 'کہاں جانا ہے؟ گاڑی اور منزل منتخب کریں')}
                        </span>
                      </span>
                      <ChevronUp className="w-4 h-4 text-[#B8860B] dark:text-[#F5D061] shrink-0" />
                    </button>
                  </div>
                )}

                {/* Inline-Expanding Auto-Scrolling Horizontal Vehicle Strip (Clicked car glides to lead left slot & expands in place) */}
                {stepSheetPos !== 'collapsed' && !(passengerHomeStyle === 'classic' && classicStepMode === 'bento' && !dropoff) && (
                <div
                  ref={stepVehicleStripRef}
                  className="px-3.5 pt-1 pb-2 shrink-0 flex items-center gap-2 overflow-x-auto no-scrollbar scroll-smooth snap-x"
                >
                  {displayedFleet.map((veh, idx) => {
                    const isSel = selectedVehicleId === veh.id;
                    const cleanTitle = lang === 'ur' ? veh.name : veh.name.split('·')[0].trim();
                    const seats = Number((veh as any).seating_capacity || (veh as any).seats || 4);
                    const vehFare = estimateVehicleFare(veh, estimatedDistanceKm);
                    const etaMin = routeResult?.durationMin || estimateVehicleEta(idx);

                    return (
                      <button
                        key={`step-map-veh-${veh.id}`}
                        ref={(el) => {
                          stepVehicleBtnRefs.current[veh.id] = el;
                        }}
                        type="button"
                        onClick={() => handleSelectStepVehicle(veh.id)}
                        className={`pr-no-3d shrink-0 snap-start rounded-2xl border-2 flex items-center text-start transition-all duration-200 cursor-pointer ${
                          isSel
                            ? 'border-[#D4A017] bg-white dark:from-[#26200F] dark:to-[#18150C] dark:bg-gradient-to-br px-3 py-2 gap-2.5 shadow-[0_8px_20px_-8px_rgba(212,160,23,0.38)]'
                            : 'border-zinc-200/85 dark:border-white/10 bg-zinc-50/90 dark:bg-white/[0.04] px-2.5 py-2 gap-2 opacity-90 hover:opacity-100'
                        }`}
                      >
                        <div
                          className={`shrink-0 flex items-center justify-center overflow-hidden rounded-xl transition-all duration-200 ${
                            isSel
                              ? 'w-16 h-11 bg-white dark:bg-[#0D0F16] border border-[#D4A017]/35 p-1'
                              : 'w-11 h-8'
                          }`}
                        >
                          <VehicleImage
                            src={veh.image_url}
                            alt={veh.name}
                            categorySlug={veh.slug || veh.id}
                            className="w-full h-full object-contain !rounded-none"
                          />
                        </div>
                        <div className="min-w-0">
                          <span
                            className={`block font-display font-extrabold text-ds-text leading-tight whitespace-nowrap ${
                              isSel ? 'text-[14px]' : 'text-[12px]'
                            }`}
                          >
                            {cleanTitle}
                          </span>
                          <span
                            className={`block font-extrabold tabular-nums whitespace-nowrap mt-0.5 ${
                              isSel
                                ? 'text-[12.5px] text-[#8A6100] dark:text-[#F5D061]'
                                : 'text-[10.5px] font-bold text-ds-text-muted'
                            }`}
                          >
                            {dropoff
                              ? `Rs ${vehFare.toLocaleString()}`
                              : `${seats} ${tr(lang, 'seats', 'سیٹ')} · ${etaMin}m`}
                          </span>
                          {isSel && dropoff && (
                            <span className="block text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 tabular-nums whitespace-nowrap mt-0.5">
                              {seats} {tr(lang, 'seats', 'سیٹ')} · ~{etaMin} {tr(lang, 'min', 'منٹ')}
                            </span>
                          )}
                        </div>
                        {isSel && (
                          <span className="w-5 h-5 rounded-full bg-[#D4A017] text-[#0D0D10] flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                )}

                {/* Search Bar Always Right Below Vehicle Strip (Classic Clean Screenshot Layout + Voice Dropdown) */}
                {stepSheetPos !== 'collapsed' && (
                <div className="px-3.5 pb-2.5 shrink-0">
                  {liteMapTarget === 'pickup' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-extrabold px-1">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {tr(lang, 'Set Pickup Location (type or tap map)', 'پک اپ مقام منتخب کریں (لکھیں یا میپ دبائیں)')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLiteMapTarget('dropoff')}
                          className="text-[#9A6F00] dark:text-[#F5D061] hover:underline cursor-pointer"
                        >
                          {tr(lang, 'Done → Drop-off', 'مکمل ← منزل')}
                        </button>
                      </div>
                      <LocationAutocomplete
                        key="lite-map-pickup-input"
                        lang={lang}
                        compactBar
                        searchBarLg
                        clearResetsValue
                        hideInlineMapPick
                        pinColor="green"
                        placeholder={tr(lang, 'Search pickup address...', 'پک اپ کا پتہ لکھیں...')}
                        value={pickup}
                        recentPlaces={recentPlacesForStep}
                        recentHeaderLabel={tr(lang, 'Recent Locations', 'حالیہ مقامات')}
                        onFocusChange={setLiteSearchFocused}
                        dropdownMaxHeightPx={260}
                        onSelect={(pt) => {
                          if (pt) {
                            userManuallyPickedPickupRef.current = true;
                            setPickup(pt);
                            setLiteMapTarget('dropoff');
                            setLiteSearchFocused(false);
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <LocationAutocomplete
                      key="lite-map-dropoff-input"
                      lang={lang}
                      compactBar
                      searchBarLg
                      clearResetsValue
                      hideInlineMapPick
                      pinColor="red"
                      voiceSearchQuery={liteVoiceQuery}
                      placeholder={tr(lang, 'Where to? · Search or speak drop-off...', 'کہاں جانا ہے؟ · منزل لکھیں یا بولیں...')}
                      value={dropoff}
                      recentPlaces={recentPlacesForStep}
                      recentHeaderLabel={tr(lang, 'Recent & Popular Places', 'حالیہ اور مشہور مقامات')}
                      onFocusChange={(focused) => {
                        setLiteSearchFocused(focused);
                        if (focused) setStepSheetPos((prev) => (prev === 'collapsed' ? 'half' : prev));
                      }}
                      dropdownMaxHeightPx={260}
                      onSelect={(pt) => {
                        setDropoff(pt);
                        setLiteVoiceQuery(null);
                        if (!pt) {
                          setRouteResult(null);
                          setCustomOfferFare(null);
                        } else {
                          setLiteSearchFocused(false);
                          setStepSheetPos((prev) => (prev === 'collapsed' ? 'half' : prev));
                        }
                      }}
                    />
                  )}
                </div>
                )}

                {/* Body: History List (Before Drop-off) OR Clean Route + Fare + Book CTA (After Drop-off) */}
                {(stepSheetPos !== 'collapsed' || liteSearchFocused || liteMapTarget === 'pickup') && (
                <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
                  {liteMapTarget === 'pickup' ? (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!pickup) {
                            setPickup(activeStepPickupPoint);
                          }
                          setLiteMapTarget('dropoff');
                          setLiteSearchFocused(false);
                        }}
                        className="pr-no-3d pr-no-recolor pr-pop-btn w-full py-3 rounded-2xl bg-[#0D0D10] dark:bg-gradient-to-r dark:from-[#F4C430] dark:to-[#D4A017] text-[#F5D061] dark:text-[#0D0D10] font-display font-extrabold text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>
                          {tr(
                            lang,
                            'Confirm Pickup → Set Drop-off',
                            'پک اپ کنفرم کریں ← منزل منتخب کریں'
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          locateCurrentUser(true, false, true);
                          setLiteMapTarget('dropoff');
                        }}
                        className="pr-no-3d w-full rounded-2xl border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-4 py-3 flex items-center gap-3 text-start cursor-pointer"
                      >
                        <Crosshair className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-extrabold text-ds-text">
                            {tr(lang, 'Use My Current Live GPS', 'میری موجودہ لائیو لوکیشن استعمال کریں')}
                          </span>
                          <span className="block text-xs text-ds-text-muted truncate">
                            {pickupShort}
                          </span>
                        </div>
                      </button>
                    </div>
                  ) : !dropoff ? (
                    passengerHomeStyle === 'classic' && classicStepMode === 'bento' ? (
                      <div className="space-y-2.5 pt-0.5">
                        {/* Exact 2-Left Stacked + 1-Right Full-Height Full-Bleed PRO RIDER Bento Cards */}
                        <div className="grid grid-cols-2 gap-2.5 items-stretch">
                          <div className="flex flex-col gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setLiteMapOpen(false);
                                onOpenRouteBrowser();
                              }}
                              aria-label={tr(lang, 'Share your rides', 'شیئر یور رائیڈ')}
                              className="pr-no-3d pr-no-recolor pr-pop-btn w-full aspect-[1154/524] rounded-2xl border border-[#D4AF37]/85 bg-[#FAF8F2] p-0 shadow-[0_6px_16px_-6px_rgba(13,13,16,0.14)] overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block"
                            >
                              <img
                                src="/assets/aistudio/card_share_rides_bento.webp"
                                alt={tr(lang, 'Share your rides', 'شیئر یور رائیڈ')}
                                decoding="async"
                                className="w-full h-full object-cover object-center pointer-events-none select-none block"
                              />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setCourierMode(true);
                                const parcelPreferred =
                                  displayedFleet.find(
                                    (v) => v.slug.includes('bike') || v.slug.includes('rickshaw') || v.slug.includes('economy')
                                  ) || displayedFleet[0];
                                if (parcelPreferred) setSelectedVehicleId(parcelPreferred.id);
                                setParcelFormOpen(true);
                              }}
                              aria-label={tr(lang, 'Send a parcel', 'پارسل بھیجیں')}
                              className="pr-no-3d pr-no-recolor pr-pop-btn w-full aspect-[1154/526] rounded-2xl border border-[#D4AF37]/85 bg-[#FAF8F2] p-0 shadow-[0_6px_16px_-6px_rgba(13,13,16,0.14)] overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block"
                            >
                              <img
                                src="/assets/aistudio/card_send_parcel_bento.webp"
                                alt={tr(lang, 'Send a parcel', 'پارسل بھیجیں')}
                                decoding="async"
                                className="w-full h-full object-cover object-center pointer-events-none select-none block"
                              />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setClassicStepMode('vehicles')}
                            aria-label={tr(lang, 'Request a car', 'رائیڈ بُک کریں')}
                            className="pr-no-3d pr-no-recolor pr-pop-btn w-full h-full rounded-2xl border border-[#D4AF37]/85 bg-[#FAF8F2] p-0 shadow-[0_6px_16px_-6px_rgba(13,13,16,0.14)] overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block"
                          >
                            <img
                              src="/assets/aistudio/card_request_car_bento.webp"
                              alt={tr(lang, 'Request a car', 'رائیڈ بُک کریں')}
                              decoding="async"
                              className="w-full h-full object-cover object-bottom pointer-events-none select-none block"
                            />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setLiteMapOpen(false);
                            onOpenRouteBrowser();
                          }}
                          className="pr-no-3d w-full rounded-2xl border border-[#D4AF37]/40 bg-[#FFFDF5] dark:bg-[#191C26] px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-extrabold text-[#9A6F00] dark:text-[#F5D061] cursor-pointer"
                        >
                          <span>{tr(lang, 'Browse Published Driver Routes', 'دستیاب ڈرائیور روٹس دیکھیں')}</span>
                          <ChevronRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-extrabold text-ds-text-muted">
                          {tr(lang, 'Recent places', 'حالیہ مقامات')}
                        </span>
                        <span className="text-[11px] font-semibold text-ds-text-muted">
                          {tr(lang, 'Tap any to set drop-off', 'منزل کے لیے دبائیں')}
                        </span>
                      </div>
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                        {stepHistoryList.map((item) => (
                          <button
                            key={`lite-hist-${item.id}`}
                            type="button"
                            onClick={() => {
                              setDropoff(item.point);
                              setLiteSearchFocused(false);
                            }}
                            className="pr-no-3d w-full py-3 px-1.5 flex items-center justify-between gap-3 text-start hover:bg-zinc-50 dark:hover:bg-white/[0.03] rounded-xl transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <span className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                                <Clock className="w-4.5 h-4.5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <span className="block font-display text-[14.5px] font-bold text-ds-text truncate leading-snug">
                                  {item.title}
                                </span>
                                <span className="block text-[11.5px] font-medium text-ds-text-muted truncate mt-0.5">
                                  {item.kmAway} {tr(lang, 'km away', 'کلومیٹر دور')}
                                </span>
                              </div>
                            </div>
                            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </button>
                        ))}
                      </div>
                    </div>
                    )
                  ) : (
                    <div className="space-y-2.5 pt-0.5">
                      {/* Clean 1-Row Route Summary + Change Trigger */}
                      <div className="rounded-2xl border border-black/[0.08] dark:border-white/[0.1] bg-zinc-50/80 dark:bg-white/[0.04] px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <span className="block text-[12px] font-extrabold text-emerald-700 dark:text-emerald-400 truncate">
                            {pickupShort} → {dropoffShort}
                          </span>
                          <span className="block font-display text-[13.5px] font-black text-ds-text tabular-nums mt-0.5">
                            {estimatedDistanceKm} km · ~{routeResult?.durationMin || Math.max(5, Math.round(estimatedDistanceKm * 1.8))} {tr(lang, 'min', 'منٹ')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLiteMapTarget('pickup')}
                          className="pr-no-3d px-3 py-1.5 rounded-xl bg-white dark:bg-white/10 border border-black/8 dark:border-white/12 text-xs font-extrabold text-ds-text shrink-0 cursor-pointer"
                        >
                          {tr(lang, 'Change', 'بدلیں')}
                        </button>
                      </div>

                      {/* Clean Compact Fare Offer Tray (- / PKR / +) */}
                      <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.05] dark:border-white/[0.08] px-3 py-2.5 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          disabled={activeOfferFare <= minAllowedFare || submittingInstant}
                          onClick={() => setCustomOfferFare(Math.max(minAllowedFare, activeOfferFare - 50))}
                          aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                          className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center shadow-xs disabled:opacity-35 active:scale-95 cursor-pointer"
                        >
                          <Minus className="w-4 h-4 stroke-[2.5]" />
                        </button>

                        <div className="flex-1 min-w-0 text-center">
                          <span className="block font-display text-[21px] font-black text-ds-text tabular-nums leading-tight">
                            PKR {activeOfferFare.toLocaleString()}
                          </span>
                          <span className="block text-[11px] font-semibold text-ds-text-muted truncate mt-0.5">
                            {activeStepName} · {tr(lang, 'Cash ride', 'کیش رائیڈ')}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={activeOfferFare >= maxAllowedFare || submittingInstant}
                          onClick={() => setCustomOfferFare(Math.min(maxAllowedFare, activeOfferFare + 50))}
                          aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                          className="pr-no-3d w-10 h-10 rounded-full bg-white dark:bg-[#232734] border border-black/8 dark:border-white/12 text-ds-text flex items-center justify-center shadow-xs disabled:opacity-35 active:scale-95 cursor-pointer"
                        >
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                        </button>
                      </div>

                      {/* Instant 1-Tap Confirm & Search Driver Button */}
                      <button
                        type="button"
                        disabled={submittingInstant}
                        onClick={handleLaunchInstantSearchNow}
                        className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-[50px] px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#EAB92E] via-[#DDA91E] to-[#C89412] text-[#0D0D10] font-display font-black text-[15px] flex items-center justify-center gap-2 shadow-[0_10px_24px_-10px_rgba(212,160,23,0.65)] active:scale-[0.98] disabled:opacity-55 cursor-pointer"
                      >
                        {submittingInstant ? (
                          <>
                            <Loader2 className="w-4.5 h-4.5 animate-spin shrink-0" />
                            <span>{tr(lang, 'Finding Driver...', 'ڈرائیور تلاش ہو رہا ہے...')}</span>
                          </>
                        ) : (
                          <>
                            <span>
                              {tr(
                                lang,
                                `Book ${activeStepName} · PKR ${activeOfferFare.toLocaleString()}`,
                                `${activeStepName} بُک کریں · PKR ${activeOfferFare.toLocaleString()}`
                              )}
                            </span>
                            <ArrowRight className={`w-4.5 h-4.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
                )}
              </motion.div>
            </motion.div>
          );
        })()}
        </AnimatePresence>

        {/* MODE #1 — CLASSIC (CLEAN THEME-MATCHED CANVAS -> FAST GLIDING CARDS -> AUTO-SLIDING DRIVER ROUTES -> FLOATING DOCK) */}
        {passengerHomeStyle === 'classic' && !liteMapOpen && (
        <div
          className={`flex-1 w-full touch-pan-y text-ds-text transition-colors ${themePalette.classicCanvasBg}`}
        >
          <div className="max-w-xl mx-auto px-4 pt-[4.65rem] pb-32 space-y-5">
            {/* Active QR or Live Trip Status Banners */}
            {qrLoading && (
              <div className={`${themePalette.activeRideBanner} cursor-default`}>
                <Loader2 className={`w-4 h-4 animate-spin shrink-0 ${themePalette.activeRideIcon}`} />
                <span className="text-xs font-extrabold">
                  {tr(lang, 'Loading Captain QR Profile...', 'کیپٹن کی QR تصدیق لوڈ ہو رہی ہے...')}
                </span>
              </div>
            )}

            {activeTripsCount > 0 && (
              <button
                type="button"
                onClick={onGoToBookings}
                className={themePalette.activeRideBanner}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CarFront className={`w-4 h-4 shrink-0 ${themePalette.activeRideIcon}`} />
                  <span className="text-xs sm:text-sm font-black truncate">
                    {tr(
                      lang,
                      `${activeTripsCount} active ride${activeTripsCount > 1 ? 's' : ''} in progress · Track Live`,
                      `${activeTripsCount} فعال رائیڈ جاری ہے · لائیو ٹریکنگ دیکھیں`
                    )}
                  </span>
                </div>
                <ArrowRight className={`w-4 h-4 shrink-0 ${themePalette.activeRideIcon} ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}

            {/* 1. Borderless Fast-Gliding 3 Gold Cards Strip (Exact Aspect Framing — Zero Text/Image Cropping) */}
            <section aria-label={tr(lang, 'Quick Ride & Delivery Actions', 'فوری رائیڈ اور ڈلیوری سروسز')} className="-mx-4">
              <div
                dir="ltr"
                className="pr-marquee-viewport px-4 py-1.5"
                onTouchStart={() => {
                  if (classicHeroMarqueeResumeRef.current) {
                    window.clearTimeout(classicHeroMarqueeResumeRef.current);
                    classicHeroMarqueeResumeRef.current = null;
                  }
                  setClassicHeroMarqueePaused(true);
                }}
                onTouchEnd={() => {
                  classicHeroMarqueeResumeRef.current = window.setTimeout(() => {
                    setClassicHeroMarqueePaused(false);
                  }, 2200);
                }}
                onTouchCancel={() => {
                  setClassicHeroMarqueePaused(false);
                }}
              >
                <div
                  className={`pr-marquee-track pr-marquee-track-fast ${
                    classicHeroMarqueePaused ? 'pr-marquee-paused' : ''
                  }`}
                >
                  {[0, 1].map((dupIdx) => (
                    <div key={`classic-hero-dup-${dupIdx}`} className="flex items-stretch gap-3 shrink-0 pr-3">
                      {/* 1. Share your rides -> Schedule Route Flow */}
                      <button
                        type="button"
                        onClick={() => handleScheduleRideClick()}
                        aria-label={tr(lang, 'Share your rides', 'شیئر یور رائیڈ')}
                        className={`pr-no-3d pr-no-recolor pr-pop-btn shrink-0 h-[7.75rem] sm:h-[8.5rem] w-[16.5rem] sm:w-[18.25rem] rounded-2xl border p-1 overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block ${themePalette.heroCardBorder}`}
                      >
                        <img
                          src="/assets/aistudio/card_share_rides_bento.webp"
                          alt={tr(lang, 'Share your rides', 'شیئر یور رائیڈ')}
                          decoding="async"
                          className="w-full h-full object-contain object-center pointer-events-none select-none block rounded-xl"
                        />
                      </button>

                      {/* 2. Send a parcel -> Full Parcel Delivery Form */}
                      <button
                        type="button"
                        onClick={() => {
                          setCourierMode(true);
                          const parcelPreferred =
                            displayedFleet.find(
                              (v) => v.slug.includes('bike') || v.slug.includes('rickshaw') || v.slug.includes('economy')
                            ) || displayedFleet[0];
                          if (parcelPreferred) setSelectedVehicleId(parcelPreferred.id);
                          setParcelFormOpen(true);
                        }}
                        aria-label={tr(lang, 'Send a parcel', 'پارسل بھیجیں')}
                        className={`pr-no-3d pr-no-recolor pr-pop-btn shrink-0 h-[7.75rem] sm:h-[8.5rem] w-[16.5rem] sm:w-[18.25rem] rounded-2xl border p-1 overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block ${themePalette.heroCardBorder}`}
                      >
                        <img
                          src="/assets/aistudio/card_send_parcel_bento.webp"
                          alt={tr(lang, 'Send a parcel', 'پارسل بھیجیں')}
                          decoding="async"
                          className="w-full h-full object-contain object-center pointer-events-none select-none block rounded-xl"
                        />
                      </button>

                      {/* 3. Request a car -> Map + Vehicle + Search Flow */}
                      <button
                        type="button"
                        onClick={() => {
                          setCourierMode(false);
                          const ridePreferred =
                            displayedFleet.find(
                              (v) => v.id === 'fleet-economy' || (v.slug || '').includes('economy') || (v.slug || '').includes('mini')
                            ) || displayedFleet[0];
                          if (ridePreferred) setSelectedVehicleId(ridePreferred.id);
                          openSmartRouteSearch(false);
                        }}
                        aria-label={tr(lang, 'Request a car', 'رائیڈ بُک کریں')}
                        className={`pr-no-3d pr-no-recolor pr-pop-btn shrink-0 h-[7.75rem] sm:h-[8.5rem] w-[16.5rem] sm:w-[18.25rem] rounded-2xl border p-1 overflow-hidden active:scale-[0.98] transition-transform cursor-pointer block ${themePalette.heroCardBorder}`}
                      >
                        <img
                          src="/assets/aistudio/card_request_car_landscape.webp"
                          alt={tr(lang, 'Request a car', 'رائیڈ بُک کریں')}
                          decoding="async"
                          className="w-full h-full object-contain object-center pointer-events-none select-none block rounded-xl"
                        />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 2. Compact Shining White Classic Services Row (~25% Smaller Sleek Cards) */}
            {(() => {
              const serviceItems: Array<{
                id: string;
                title: string;
                subtitle: string;
                img: string;
                imgClass: string;
                onTap: () => void;
              }> = [
                {
                  id: 'svc-bike',
                  title: tr(lang, 'Bike', 'بائیک'),
                  subtitle: tr(lang, 'Quick & affordable', 'تیز اور کم خرچ'),
                  img: CLASSIC_HOME_VISUALS.svcBikeLight,
                  imgClass: 'inset-0 w-full h-full object-contain p-1 brightness-[1.03] contrast-[1.03]',
                  onTap: () => {
                    setCourierMode(false);
                    const bikeVeh = displayedFleet.find((v) => v.id === 'fleet-bike' || (v.slug || '').includes('bike'));
                    if (bikeVeh) setSelectedVehicleId(bikeVeh.id);
                    openSmartRouteSearch(false);
                  },
                },
                {
                  id: 'svc-city',
                  title: tr(lang, 'City Rides', 'سٹی رائیڈز'),
                  subtitle: tr(lang, 'Quick rides around city', 'تیز اور آسان سفر'),
                  img: SERVICE_TILE_IMAGES.cityRides,
                  imgClass: 'inset-0 w-full h-full object-cover object-right-bottom brightness-[1.09] contrast-[1.05]',
                  onTap: () => {
                    setCourierMode(false);
                    const econVeh = displayedFleet.find((v) => v.id === 'fleet-economy' || (v.slug || '').includes('economy'));
                    if (econVeh) setSelectedVehicleId(econVeh.id);
                    openSmartRouteSearch(false);
                  },
                },
                {
                  id: 'svc-intercity',
                  title: tr(lang, 'City to City', 'دوسرے شہر'),
                  subtitle: tr(lang, 'Intercity routes', 'انٹر سٹی سفر'),
                  img: SERVICE_TILE_IMAGES.cityToCity,
                  imgClass: 'inset-0 w-full h-full object-cover object-center brightness-[1.09] contrast-[1.05]',
                  onTap: () => {
                    setCourierMode(false);
                    setClassicStepMode('bento');
                    setStepSheetPos('half');
                    setLiteMapTarget('dropoff');
                    setLiteMapOpen(true);
                  },
                },
                {
                  id: 'svc-courier',
                  title: tr(lang, 'Couriers', 'کوریئر'),
                  subtitle: tr(lang, 'Send any parcel', 'فوری پارسل بھیجیں'),
                  img: SERVICE_TILE_IMAGES.couriers,
                  imgClass: 'inset-0 w-full h-full object-cover object-center brightness-[1.09] contrast-[1.05]',
                  onTap: () => {
                    setCourierMode(true);
                    const parcelPreferred =
                      displayedFleet.find(
                        (v) => v.slug.includes('bike') || v.slug.includes('rickshaw') || v.slug.includes('economy')
                      ) || displayedFleet[0];
                    if (parcelPreferred) setSelectedVehicleId(parcelPreferred.id);
                    setParcelFormOpen(true);
                  },
                },
                ...(uiControls?.servicePickDropEnabled !== false
                  ? [
                      {
                        id: 'svc-monthly',
                        title: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'),
                        subtitle: tr(lang, 'Monthly plans', 'ماہانہ پلان'),
                        img: SERVICE_TILE_IMAGES.pickAndDrop,
                        imgClass: 'inset-0 w-full h-full object-cover object-center brightness-[1.09] contrast-[1.05]',
                        onTap: () => handleScheduleRideClick(),
                      },
                    ]
                  : []),
              ];

              const scrollNextClassicService = () => {
                const el = classicServicesScrollRef.current;
                if (!el) return;
                const maxScroll = el.scrollWidth - el.clientWidth;
                if (el.scrollLeft >= maxScroll - 16) {
                  el.scrollTo({ left: 0, behavior: 'smooth' });
                } else {
                  el.scrollBy({ left: 130, behavior: 'smooth' });
                }
              };

              return (
                <section className="space-y-2.5 pb-3.5 border-b border-black/[0.06] dark:border-white/[0.08]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[19px] sm:text-[20px] font-extrabold tracking-tight text-ds-text">
                      {tr(lang, 'Services', 'سروسز')}
                    </h2>
                    <button
                      type="button"
                      onClick={scrollNextClassicService}
                      aria-label={tr(lang, 'Next service', 'اگلی سروس')}
                      className={`pr-no-3d pr-no-recolor inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full text-[12.5px] font-bold transition-colors cursor-pointer ${themePalette.serviceNextBtn}`}
                    >
                      <span>{tr(lang, 'Next', 'اگلا')}</span>
                      <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  <div
                    ref={classicServicesScrollRef}
                    className="flex items-start gap-2.5 overflow-x-auto overscroll-x-contain snap-x snap-mandatory touch-pan-x touch-pan-y pr-hide-scrollbar -mx-4 px-4 pb-1"
                  >
                    {serviceItems.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={svc.onTap}
                        className="pr-no-3d pr-pop-btn snap-start shrink-0 w-[6.5rem] sm:w-[7.2rem] text-start group cursor-pointer"
                      >
                        <div className={`pr-no-recolor relative w-full aspect-[10/9] rounded-[1.1rem] overflow-hidden ${themePalette.serviceTileCard}`}>
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute inset-x-2.5 top-0 h-[1.5px] bg-gradient-to-r from-transparent ${themePalette.serviceTileShine} to-transparent z-20`}
                          />
                          <img
                            src={svc.img}
                            alt={svc.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            className={`absolute z-10 max-w-none group-hover:scale-[1.04] transition-transform duration-300 select-none pointer-events-none ${svc.imgClass}`}
                          />
                        </div>
                        <div className="pt-1.5 px-0.5 space-y-0.5">
                          <span className="block font-display text-[13px] font-extrabold text-ds-text truncate leading-snug">
                            {svc.title}
                          </span>
                          <span className="block text-[11px] font-medium text-ds-text-muted truncate leading-snug">
                            {svc.subtitle}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* 4. Elevated Recent Places + Saved Places */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-[19px] sm:text-[20px] font-extrabold tracking-tight text-ds-text">
                  {tr(lang, 'Recent places', 'حالیہ مقامات')}
                </h2>
                <button
                  type="button"
                  onClick={() => setSavedPlacesOpen(true)}
                  className={`pr-no-3d pr-no-recolor inline-flex items-center gap-1.5 min-h-[36px] px-1.5 rounded-lg text-[13.5px] font-bold hover:underline cursor-pointer ${themePalette.savedPlacesLink}`}
                >
                  <Bookmark className="w-4 h-4 stroke-[2.2]" />
                  <span>{tr(lang, 'Saved Places', 'محفوظ مقامات')}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {discoveryRecentPlaces.map((place) => {
                  const parts = String(place.point?.label || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const cityHint =
                    parts.length > 1
                      ? parts.find(
                          (p) =>
                            p.toLowerCase() !== place.short.toLowerCase() &&
                            p.toLowerCase() !== 'pakistan'
                        ) || tr(lang, 'Islamabad', 'اسلام آباد')
                      : tr(lang, 'Islamabad', 'اسلام آباد');

                  return (
                    <button
                      key={place.id}
                      type="button"
                      onClick={() => launchDestinationDirectly(place.point)}
                      className={`pr-no-3d pr-no-recolor pr-pop-btn w-full rounded-[1.25rem] px-3.5 py-3 flex items-center justify-between gap-3 transition-all text-start cursor-pointer ${themePalette.recentCard}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${themePalette.recentClockWrap}`}>
                          <Clock className="w-5 h-5 stroke-[2.1]" />
                        </span>
                        <div className="min-w-0">
                          <span className="block font-display text-[15.5px] font-extrabold text-ds-text truncate leading-snug">
                            {place.short}
                          </span>
                          <span className="block text-[12px] font-medium text-ds-text-muted truncate mt-0.5">
                            {cityHint} · {tr(lang, 'Recent destination', 'حالیہ منزل')}
                          </span>
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1.5 text-[14px] font-extrabold tabular-nums shrink-0 ${themePalette.recentEtaText}`}>
                        <CarFront className="w-4 h-4 shrink-0" />
                        <span>
                          {place.mins} {tr(lang, 'min', 'منٹ')}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 4B. Crisp Horizontal Snap-Scroll Available Driver Routes (Zero Clipping, Readable Captain & Route) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-[17px] sm:text-[18px] font-extrabold tracking-tight text-ds-text">
                    {tr(lang, 'Available Driver Routes', 'دستیاب ڈرائیور روٹس')}
                  </h2>
                  <p className="text-[11.5px] font-medium text-ds-text-muted truncate">
                    {tr(
                      lang,
                      'Daily city & intercity corridors by verified captains',
                      'تصدیق شدہ ڈرائیوروں کے روزانہ اور انٹر سٹی روٹس'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenRouteBrowser}
                  className={`pr-no-3d pr-no-recolor pr-pop-btn shrink-0 min-h-[38px] px-2.5 rounded-xl inline-flex items-center gap-1 text-xs font-extrabold transition-colors cursor-pointer ${themePalette.viewAllBtn}`}
                >
                  <span>{tr(lang, 'View All', 'تمام دیکھیں')}</span>
                  <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {homeRoutesLoading ? (
                <div className="flex gap-3 overflow-x-auto overscroll-x-contain pr-hide-scrollbar -mx-4 px-4 pb-1">
                  {[0, 1].map((idx) => (
                    <div
                      key={`route-skel-${idx}`}
                      className="pr-shimmer shrink-0 w-[18.25rem] sm:w-[19.5rem] h-[11rem] rounded-[1.35rem] bg-white/80 dark:bg-white/[0.05] border border-black/[0.06] dark:border-white/[0.08]"
                    />
                  ))}
                </div>
              ) : homeDriverRoutes.length > 0 ? (
                <div
                  ref={classicRoutesScrollRef}
                  dir="ltr"
                  onTouchStart={() => {
                    if (classicRoutesResumeRef.current) {
                      window.clearTimeout(classicRoutesResumeRef.current);
                      classicRoutesResumeRef.current = null;
                    }
                    classicRoutesPausedRef.current = true;
                  }}
                  onTouchEnd={() => {
                    if (classicRoutesResumeRef.current) {
                      window.clearTimeout(classicRoutesResumeRef.current);
                    }
                    classicRoutesResumeRef.current = window.setTimeout(() => {
                      classicRoutesPausedRef.current = false;
                      classicRoutesResumeRef.current = null;
                    }, 2400);
                  }}
                  onTouchCancel={() => {
                    classicRoutesPausedRef.current = false;
                  }}
                  onPointerDown={() => {
                    if (classicRoutesResumeRef.current) {
                      window.clearTimeout(classicRoutesResumeRef.current);
                      classicRoutesResumeRef.current = null;
                    }
                    classicRoutesPausedRef.current = true;
                  }}
                  onPointerUp={() => {
                    if (classicRoutesResumeRef.current) {
                      window.clearTimeout(classicRoutesResumeRef.current);
                    }
                    classicRoutesResumeRef.current = window.setTimeout(() => {
                      classicRoutesPausedRef.current = false;
                      classicRoutesResumeRef.current = null;
                    }, 2400);
                  }}
                  onMouseEnter={() => {
                    classicRoutesPausedRef.current = true;
                  }}
                  onMouseLeave={() => {
                    classicRoutesPausedRef.current = false;
                  }}
                  onWheel={() => {
                    classicRoutesPausedRef.current = true;
                    if (classicRoutesResumeRef.current) {
                      window.clearTimeout(classicRoutesResumeRef.current);
                    }
                    classicRoutesResumeRef.current = window.setTimeout(() => {
                      classicRoutesPausedRef.current = false;
                      classicRoutesResumeRef.current = null;
                    }, 2400);
                  }}
                  className="flex items-stretch gap-3 overflow-x-auto overscroll-x-contain touch-pan-x touch-pan-y pr-hide-scrollbar -mx-4 px-4 pb-1.5"
                >
                  {(homeDriverRoutes.length >= 2
                    ? [...homeDriverRoutes, ...homeDriverRoutes]
                    : homeDriverRoutes
                  ).map((rt, routeIdx) => {
                    const estFare = getRouteEstimatedPerRideFare(rt);
                    const startShort = extractShortAreaName(
                      rt.start_address,
                      rt.start_address.split(',')[0].trim(),
                      lang
                    );
                    const endShort = extractShortAreaName(
                      rt.end_address,
                      rt.end_address.split(',')[0].trim(),
                      lang
                    );
                    const seatsLeft = Math.max(0, Number(rt.available_seats_count ?? 0));
                    const departTime = rt.pickup_first_time || rt.leave_home_time || '8:00 AM';
                    const returnTime =
                      rt.is_round_trip && rt.return_departure_time ? rt.return_departure_time : '';
                    const driverRating = Number(rt.partner_rating || 4.9).toFixed(1);
                    const driverName = (
                      rt.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن')
                    ).trim();
                    const driverInitials =
                      driverName
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0] || '')
                        .join('')
                        .toUpperCase() || 'PR';
                    const cleanVehicleName = (
                      rt.vehicle_name || tr(lang, 'AC Ride', 'اے سی گاڑی')
                    )
                      .split('·')[0]
                      .trim();
                    const daysLabel = formatShortDaysArrow(rt.schedule_days);

                    return (
                      <button
                        key={`home-route-${rt.id}-${routeIdx}`}
                        type="button"
                        dir={lang === 'ur' ? 'rtl' : 'ltr'}
                        onClick={() => setPreviewDriverRoute(rt)}
                        className="pr-no-3d pr-pop-btn shrink-0 w-[18.25rem] sm:w-[19.75rem] rounded-[1.35rem] bg-white/92 dark:bg-[#141722] backdrop-blur-md border border-[#DFBE68]/75 dark:border-white/[0.1] shadow-[0_10px_24px_-10px_rgba(176,126,12,0.28),inset_0_1px_0_rgba(255,255,255,0.92)] dark:shadow-[0_12px_26px_-10px_rgba(0,0,0,0.72)] p-3.5 text-start flex flex-col justify-between gap-2.5 hover:border-[#D4AF37] transition-all group cursor-pointer"
                      >
                        {/* Band 1: Full Readable Captain + Vehicle on Left, Highlighted Fare on Right */}
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {rt.partner_avatar_url ? (
                              <img
                                src={rt.partner_avatar_url}
                                alt={driverName}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-9 h-9 rounded-full object-cover border border-[#D4A017]/65 shrink-0"
                              />
                            ) : (
                              <span className="pr-no-recolor w-9 h-9 rounded-full bg-gradient-to-br from-[#F5D061] via-[#D4A017] to-[#9E720B] text-[#0D0D10] font-display font-black text-xs flex items-center justify-center shrink-0">
                                {driverInitials}
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="block text-[13px] font-extrabold text-ds-text truncate leading-tight">
                                {driverName}
                              </span>
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-ds-text-muted mt-0.5 truncate">
                                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300 tabular-nums shrink-0">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500 shrink-0" />
                                  {driverRating}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#9A6E08] dark:text-[#F5D061] truncate">
                                  <CarFront className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{cleanVehicleName}</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 rounded-xl bg-[#FFF8E2] dark:bg-[#231D0F] border border-[#D4A017]/40 px-2.5 py-1.5 text-end">
                            <span className="block font-display text-[13.5px] font-black text-[#9A6E08] dark:text-[#F5D061] tabular-nums leading-none">
                              Rs {estFare.toLocaleString()}
                            </span>
                            <span className="block text-[9.5px] font-bold text-ds-text-muted leading-none mt-1">
                              {tr(lang, 'Per seat', 'فی سیٹ')}
                            </span>
                          </div>
                        </div>

                        {/* Band 2: Clean Full-Width Pickup -> Drop-off Corridor */}
                        <div className="rounded-xl bg-zinc-50/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] px-3 py-2 flex items-start gap-2.5">
                          <div className="flex flex-col items-center pt-1.5 shrink-0">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
                            <span className="w-[1.5px] h-5 my-0.5 bg-gradient-to-b from-emerald-400 to-[#D4A017]" />
                            <span className="w-2.5 h-2.5 rounded-full bg-[#D4A017] ring-2 ring-[#D4A017]/20" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[12.5px] font-extrabold text-ds-text truncate">
                                {startShort}
                              </span>
                              <span className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 shrink-0">
                                {tr(lang, 'Pickup', 'پِک اپ')}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[12.5px] font-extrabold text-ds-text truncate">
                                {endShort}
                              </span>
                              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#9A6E08] dark:text-[#F5D061] shrink-0">
                                {tr(lang, 'Drop-off', 'منزل')}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Band 3: Time, Days, Seats Left & Open Action */}
                        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-bold text-ds-text-muted">
                          <div className="flex items-center gap-2 min-w-0 truncate">
                            <span className="inline-flex items-center gap-1 text-ds-text font-extrabold tabular-nums truncate">
                              <Clock className="w-3 h-3 shrink-0 text-[#C89614] dark:text-[#F5D061]" />
                              <span className="truncate">
                                {returnTime ? `${departTime} · ${returnTime}` : departTime}
                              </span>
                            </span>
                            <span aria-hidden="true" className="shrink-0">·</span>
                            <span className="text-[10.5px] font-extrabold uppercase tracking-tight text-[#9A6E08] dark:text-[#F5D061] shrink-0">
                              {daysLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="inline-flex items-center gap-1 text-[#9A6E08] dark:text-[#F5D061] font-extrabold tabular-nums">
                              <Users className="w-3 h-3 shrink-0" />
                              {seatsLeft} {tr(lang, 'left', 'باقی')}
                            </span>
                            <ChevronRight
                              className={`w-3.5 h-3.5 text-[#D4A017] group-hover:translate-x-0.5 transition-transform ${
                                lang === 'ur' ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenRouteBrowser}
                  className="pr-no-3d pr-pop-btn pr-sleek-glass w-full rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-ds-surface-gold dark:bg-[#2A2312] text-ds-gold-deep dark:text-ds-gold-bright flex items-center justify-center shrink-0">
                      <Navigation className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-extrabold text-ds-text truncate">
                        {tr(lang, 'Explore Captain Daily & City Routes', 'ڈرائیوروں کے روزانہ اور انٹر سٹی روٹس دیکھیں')}
                      </span>
                      <span className="block text-[11px] text-ds-text-muted truncate">
                        {tr(lang, 'Tap to search matching corridors & reserve seats', 'اپنے روٹ کے مطابق سیٹ بُک کریں')}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className={`w-4 h-4 text-ds-gold shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}
            </section>

            {/* 5. Travel More with PRO RIDER AI — Restored Bright Scenic Editorial Cards & Smooth Auto-Gliding Marquee */}
            <section className="space-y-2.5 overflow-hidden">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[17px] sm:text-[18px] font-extrabold tracking-tight text-ds-text">
                  {tr(lang, 'Travel More with PRO RIDER AI', 'پرو رائیڈر اے آئی کے ساتھ مزید سہولیات')}
                </h2>
              </div>

              <div
                dir="ltr"
                className="pr-marquee-viewport py-1"
                onTouchStart={() => {
                  if (marqueeResumeTimerRef.current) {
                    window.clearTimeout(marqueeResumeTimerRef.current);
                    marqueeResumeTimerRef.current = null;
                  }
                  setMarqueePaused(true);
                }}
                onTouchEnd={() => {
                  marqueeResumeTimerRef.current = window.setTimeout(() => {
                    setMarqueePaused(false);
                  }, 2400);
                }}
                onTouchCancel={() => {
                  setMarqueePaused(false);
                }}
              >
                <div className={`pr-marquee-track ${marqueePaused ? 'pr-marquee-paused' : ''}`}>
                  {[0, 1].map((dupIdx) => (
                    <div
                      key={`marquee-group-${dupIdx}`}
                      aria-hidden={dupIdx === 1 ? true : undefined}
                      className="flex shrink-0 items-stretch gap-3 pe-3"
                    >
                      {PROMO_BANNERS.map((banner) => {
                        const cardImg = isDark && banner.darkImageUrl ? banner.darkImageUrl : banner.imageUrl;

                        return (
                          <div
                            key={`marquee-${dupIdx}-${banner.id}`}
                            dir={lang === 'ur' ? 'rtl' : 'ltr'}
                            role="button"
                            tabIndex={dupIdx === 0 ? 0 : -1}
                            onClick={() => handlePromoBannerClick(banner)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handlePromoBannerClick(banner);
                              }
                            }}
                            className="pr-no-3d pr-pop-btn pr-sleek-glass shrink-0 w-[16.25rem] sm:w-[18.25rem] rounded-[1.3rem] overflow-hidden flex flex-col cursor-pointer group select-none"
                          >
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-8 top-0 h-[1px] z-10 bg-gradient-to-r from-transparent via-[#F5D061]/80 to-transparent"
                            />

                            <div className="relative w-full aspect-[16/9] overflow-hidden bg-zinc-100 dark:bg-black/30">
                              <img
                                src={cardImg}
                                alt={getPromoTitle(banner, lang)}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover object-center group-hover:scale-[1.04] transition-transform duration-300 select-none pointer-events-none"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/20 to-transparent"
                              />
                            </div>

                            <div className="px-3.5 py-3 flex-1 flex flex-col justify-between gap-1.5 text-start">
                              <div className="space-y-0.5">
                                <h3 className="font-display text-[14px] sm:text-[15px] font-extrabold text-ds-text leading-snug truncate">
                                  {getPromoTitle(banner, lang)}
                                </h3>
                                <p className="text-[11.5px] font-medium text-ds-text-muted leading-snug line-clamp-1">
                                  {getPromoSubtitle(banner, lang)}
                                </p>
                              </div>
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-extrabold text-[#9A6E08] dark:text-[#F5D061] group-hover:underline self-start">
                                <span>{getPromoCta(banner, lang)}</span>
                                <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 7. Collapsed Master Dropdown for "How PRO RIDER AI Works" (Opens cleanly only on tap) */}
            <section className="pt-1">
              <div className="pr-sleek-glass relative rounded-[1.5rem] overflow-hidden border border-black/[0.06] dark:border-white/[0.08]">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-6 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#E5B72B]/70 to-transparent"
                />

                <button
                  type="button"
                  onClick={() => setGuideSectionOpen((prev) => !prev)}
                  aria-expanded={guideSectionOpen}
                  className="pr-no-3d w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="block text-[10px] font-black uppercase tracking-[0.16em] text-[#9A6E08] dark:text-[#F5D061]">
                      {tr(lang, 'PRO RIDER AI · GUIDE', 'پرو رائیڈر اے آئی · رہنمائی')}
                    </span>
                    <h2 className="font-display text-[16.5px] sm:text-[17.5px] font-extrabold tracking-tight text-ds-text leading-snug mt-0.5 truncate">
                      {tr(lang, 'How PRO RIDER AI Works', 'پرو رائیڈر اے آئی کیسے کام کرتا ہے')}
                    </h2>
                  </div>
                  <span className="w-9 h-9 rounded-full bg-[#FAF2DE] dark:bg-white/[0.06] border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                    <ChevronDown
                      className={`w-4.5 h-4.5 text-[#9A6E08] dark:text-[#F5D061] transition-transform duration-250 ${
                        guideSectionOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {guideSectionOpen && (
                    <motion.div
                      key="classic-master-guide-panel"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden border-t border-black/[0.06] dark:border-white/[0.08]"
                    >
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                        {[
                          {
                            id: 'what',
                            icon: Sparkles,
                            title: tr(lang, 'What does PRO RIDER AI do?', 'پرو رائیڈر اے آئی کیا کرتا ہے؟'),
                            summary: tr(
                              lang,
                              'City rides, intercity, pick & drop, parcels & AI voice',
                              'سٹی رائیڈز، انٹرسٹی، پک اینڈ ڈراپ، پارسل اور اے آئی وائس'
                            ),
                            body: tr(
                              lang,
                              'PRO RIDER AI connects passengers and verified captains across Pakistan for instant AC city rides, city-to-city intercity travel, monthly office & university Pick & Drop, fuel-sharing carpools, and same-day express couriers — with bilingual English & Urdu AI Voice booking.',
                              'پرو رائیڈر اے آئی پاکستان بھر میں مسافروں اور تصدیق شدہ کیپٹنز کو جوڑتا ہے — فوری AC سٹی رائیڈز، شہر سے شہر انٹرسٹی سفر، ماہانہ آفس و یونیورسٹی پک اینڈ ڈراپ، فیول شیئرنگ اور سیم ڈے پارسل کوریئر کے لیے، انگلش اور اردو اے آئی وائس بکنگ کے ساتھ۔'
                            ),
                          },
                          {
                            id: 'passenger',
                            icon: Users,
                            title: tr(lang, 'How Passengers ride', 'مسافر (پسنجر) کیسے سفر کرتے ہیں؟'),
                            summary: tr(
                              lang,
                              'Set pickup & drop-off, offer your fare, track live',
                              'پک اپ اور ڈراپ آف چنیں، اپنا کرایہ دیں اور لائیو ٹریک کریں'
                            ),
                            body: tr(
                              lang,
                              'Tap "Where to?" below or use AI Voice. Choose your pickup and destination, select a vehicle category (or tap any daily Driver Route), propose a fair upfront fare, and pick from nearby captains. Scan your captain’s QR badge at pickup for verified safety and live GPS tracking.',
                              'نیچے "کہاں جانا ہے؟" پر ٹیپ کریں یا اے آئی وائس سے بولیں۔ اپنا پک اپ اور منزل منتخب کریں، گاڑی چنیں (یا دستیاب ڈرائیور روٹ کھولیں)، اپنا مناسب کرایہ تجویز کریں اور قریبی کیپٹنز کی آفر قبول کریں۔ سوار ہوتے وقت کیپٹن کا QR کوڈ اسکین کریں اور لائیو میپ پر سفر ٹریک کریں۔'
                            ),
                          },
                          {
                            id: 'driver',
                            icon: CarFront,
                            title: tr(lang, 'How Drivers (Captains) work', 'ڈرائیور (کیپٹن) کیسے کام کرتے ہیں؟'),
                            summary: tr(
                              lang,
                              'Accept ride bids or publish daily routes to earn',
                              'قریبی رائیڈز قبول کریں یا روزانہ روٹ لگا کر کمائیں'
                            ),
                            body: tr(
                              lang,
                              'Open Driver Mode to register with your CNIC, driving license, and vehicle photos. Once approved, go online to receive live passenger fare offers with zero hidden fees, counter-offer freely, or publish your own daily city/intercity Pick & Drop route so regular commuters book your empty seats.',
                              'ڈرائیور موڈ کھولیں اور اپنے شناختی کارڈ، لائسنس اور گاڑی کی تصاویر کے ساتھ رجسٹر کریں۔ منظوری کے بعد آن لائن ہو کر قریبی مسافروں کی کرایہ آفرز وصول کریں، خود مناسب کرایہ بتائیں یا اپنا روزانہ سٹی اور انٹرسٹی پک اینڈ ڈراپ روٹ شائع کریں تاکہ باقاعدہ مسافر آپ کی خالی سیٹیں بک کر سکیں۔'
                            ),
                          },
                          {
                            id: 'safety',
                            icon: ShieldCheck,
                            title: tr(lang, 'Upfront Fares & QR Safety', 'شفاف کرایہ اور QR سیفٹی'),
                            summary: tr(
                              lang,
                              'No surprise surge, QR captain check & live route map',
                              'کوئی خفیہ چارجز نہیں، QR تصدیق اور لائیو روٹ میپ'
                            ),
                            body: tr(
                              lang,
                              'Every ride shows an upfront distance-based fare before you confirm — no surprise surge multipliers. Every captain carries a unique verifiable QR card, and every trip runs on real-time GPS tracking with one-tap support.',
                              'ہر رائیڈ کنفرم کرنے سے پہلے فاصلے کے مطابق شفاف کرایہ سامنے آتا ہے — کوئی خفیہ اضافی چارج نہیں۔ ہر کیپٹن کے پاس تصدیق شدہ QR کارڈ ہوتا ہے اور ہر سفر لائیو GPS ٹریکنگ اور فوری سپورٹ کے ساتھ محفوظ رہتا ہے۔'
                            ),
                          },
                        ].map((item) => {
                          const isOpen = openGuideId === item.id;
                          const Icon = item.icon;
                          return (
                            <div key={item.id}>
                              <button
                                type="button"
                                onClick={() => setOpenGuideId((prev) => (prev === item.id ? null : item.id))}
                                aria-expanded={isOpen}
                                className="pr-no-3d w-full px-4 py-3.5 flex items-center gap-3 text-start hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                              >
                                <span className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 border ${themePalette.guideIconWrap}`}>
                                  <Icon className="w-4 h-4 stroke-[2.2]" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <span className="block font-display text-[13.5px] sm:text-[14px] font-extrabold text-ds-text leading-snug">
                                    {item.title}
                                  </span>
                                  <span className="block text-[11px] font-medium text-ds-text-muted truncate mt-0.5">
                                    {item.summary}
                                  </span>
                                </div>
                                <ChevronDown
                                  className={`w-4 h-4 text-ds-text-muted shrink-0 transition-transform duration-250 ${
                                    isOpen ? `rotate-180 ${themePalette.guideOpenChevron}` : ''
                                  }`}
                                />
                              </button>

                              <AnimatePresence initial={false}>
                                {isOpen && (
                                  <motion.div
                                    key={`${item.id}-content`}
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                  >
                                    <div className="px-4 pb-4 pt-0.5 ps-[4rem] text-[12.5px] leading-relaxed font-medium text-ds-text-muted">
                                      {item.body}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>

                      <div className="p-3.5 border-t border-black/[0.06] dark:border-white/[0.08] bg-white/40 dark:bg-white/[0.025] space-y-3">
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              window.dispatchEvent(new CustomEvent('pr:navigate-app', { detail: '/website' }))
                            }
                            className={`pr-no-3d pr-pop-btn px-3.5 py-2.5 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] border text-ds-text flex items-center justify-center gap-2 text-[12px] font-extrabold transition-all cursor-pointer ${themePalette.guideSecondaryBtn}`}
                          >
                            <Globe className={`w-4 h-4 shrink-0 ${themePalette.guideOpenChevron}`} />
                            <span className="truncate">{tr(lang, 'Visit Website', 'ویب سائٹ وزٹ کریں')}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              import('../utils/inAppHistory').then((m) => m.switchToPortal('partner'));
                            }}
                            className={`pr-no-3d pr-no-recolor pr-pop-btn px-3.5 py-2.5 rounded-2xl border flex items-center justify-center gap-2 text-[12px] font-extrabold transition-all cursor-pointer ${themePalette.guidePrimaryBtn}`}
                          >
                            <CarFront className="w-4 h-4 shrink-0" />
                            <span className="truncate">{tr(lang, 'Driver Mode', 'ڈرائیور موڈ')}</span>
                          </button>
                        </div>

                        <p className="text-center text-[10.5px] font-semibold tracking-wide text-ds-text-muted/80">
                          {tr(lang, 'PRO RIDER AI · Smart Mobility Across Pakistan', 'پرو رائیڈر اے آئی · پاکستان بھر میں اسمارٹ سفر')}
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>

          {/* Clean Theme-Matched Floating Classic Navigation Dock (Always Visible Above Phone System Bar) */}
          <nav
            aria-label={tr(lang, 'Classic Navigation Bar', 'کلاسک نیویگیشن بار')}
            className={`pr-no-recolor fixed inset-x-3 md:left-[calc(16rem+0.75rem)] md:right-3 bottom-[max(0.85rem,env(safe-area-inset-bottom))] z-40 rounded-[1.45rem] border-2 backdrop-blur-2xl overflow-hidden transition-colors ${
              themePalette.key === 'light-clean' && classicNavBarTone === 'blue'
                ? 'bg-[#EFF6FF]/92 border-[#60A5FA]/70 text-[#0C1E4A] shadow-[0_14px_34px_rgba(12,30,74,0.20)]'
                : themePalette.dockContainer
            }`}
          >
            <div className="relative z-10 max-w-2xl mx-auto px-2.5 sm:px-4 py-2 flex items-center gap-2 sm:gap-2.5">
              {/* Left: Unmistakable Talking AI Voice Companion Pill (Speaking Face + Flowing Vapor + Clear AI Label) */}
              {showInlineAiBtn && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                  aria-label={
                    liveVoiceState === 'live'
                      ? tr(lang, 'Stop PRO RIDER AI Voice', 'اے آئی وائس بند کریں')
                      : tr(lang, 'Talk to PRO RIDER AI Voice', 'پرو رائیڈر اے آئی سے بات کریں')
                  }
                  className={`pr-no-3d pr-no-recolor pr-pop-btn relative h-[44px] px-2.5 rounded-2xl shrink-0 flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    liveVoiceState === 'live'
                      ? 'bg-red-600 text-white border border-red-200 ring-2 ring-red-400/50 shadow-[0_0_18px_rgba(239,68,68,0.6)] animate-pulse'
                      : liveVoiceState === 'connecting'
                      ? 'bg-amber-400 text-[#111318] border border-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.5)]'
                      : themePalette.dockAiBtn
                  }`}
                >
                  {liveVoiceState === 'connecting' ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin shrink-0" />
                  ) : liveVoiceState === 'live' ? (
                    <PhoneOff className="w-4.5 h-4.5 shrink-0" />
                  ) : (
                    <AiVoiceFaceIcon
                      className={`w-[27px] h-[27px] shrink-0 ${lang === 'ur' ? '-scale-x-100' : ''}`}
                      color={themePalette.dockAiIconColor}
                    />
                  )}
                  <span
                    className={`text-[12px] font-black tracking-tight leading-none ${
                      liveVoiceState === 'live'
                        ? 'text-white'
                        : liveVoiceState === 'connecting'
                        ? 'text-[#111318]'
                        : themePalette.dockAiLabelClass
                    }`}
                  >
                    AI
                  </span>
                </button>
              )}

              {/* High-Sensitivity Voice Mic */}
              <div className="shrink-0">
                <VoiceTranscribeButton
                  lang={lang}
                  variant={
                    themePalette.key === 'blue-dark'
                      ? 'on-blue'
                      : isDark
                      ? 'on-dark'
                      : 'on-glass'
                  }
                  autoStopOnSilence
                  title={tr(lang, 'Speak destination (shows matching places)', 'منزل بولیں (تمام لوکیشنز کھلیں گی)')}
                  onListeningChange={(active) => {
                    setClassicMicListening(active);
                    setClassicMicFeedback(
                      active ? tr(lang, 'Listening… speak place name', 'سن رہا ہے… جگہ کا نام بولیں') : null
                    );
                  }}
                  onInterimTranscript={(interim) => {
                    setClassicMicFeedback(`"${interim}"`);
                  }}
                  onTranscript={(spoken) => {
                    setClassicMicFeedback(null);
                    setCourierMode(false);
                    setClassicStepMode('vehicles');
                    setStepSheetPos('half');
                    setLiteMapTarget('dropoff');
                    setLiteVoiceQuery(spoken);
                    setLiteSearchFocused(true);
                    setLiteMapOpen(true);
                  }}
                  onError={(msg) => setClassicMicFeedback(msg)}
                />
              </div>

              {/* Center High-Contrast Search Navigation Trigger */}
              <button
                type="button"
                onClick={() => {
                  setCourierMode(false);
                  openSmartRouteSearch(false);
                }}
                className={`pr-no-3d pr-no-recolor flex-1 min-w-0 min-h-[42px] px-2.5 rounded-xl flex items-center gap-2 text-start cursor-pointer ${themePalette.dockSearchBg}`}
              >
                <Search className={`w-4.5 h-4.5 shrink-0 stroke-[2.5] ${themePalette.dockSearchIcon}`} />
                <span className={`block w-full text-[14.5px] sm:text-[15.5px] font-extrabold truncate leading-tight ${themePalette.dockSearchText}`}>
                  {classicMicFeedback ||
                    tr(lang, 'Where to? · Search', 'کہاں جانا ہے؟ · سرچ')}
                </span>
              </button>

              {/* Right: Clear Menu Button (Unmistakable Hamburger Icon + Active Badge) */}
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('pr:open-passenger-drawer'))}
                aria-label={tr(lang, 'Open Menu', 'مینو کھولیں')}
                className={`pr-no-3d pr-no-recolor relative h-[42px] px-3 rounded-[13px] shrink-0 flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer ${themePalette.dockMenuBtn}`}
              >
                <Menu className="w-4.5 h-4.5 stroke-[2.5]" />
                <span className="text-[11.5px] font-black leading-none">{tr(lang, 'Menu', 'مینو')}</span>
                {activeTripsCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center leading-none ring-2 ring-white dark:ring-[#11141F]">
                    {activeTripsCount > 9 ? '9+' : activeTripsCount}
                  </span>
                )}
              </button>
            </div>
          </nav>
        </div>
        )}

        {/* MODE #2 — EXPRESS MAP (ULTRA-CLEAN FULL-SCREEN MAP + BOTTOM "WHERE ARE YOU?" + PULL-UP TRAY) */}
        {passengerHomeStyle === 'map_express' && (
          <div className="relative flex-1 w-full h-full overflow-hidden">
            {/* Full-Bleed Live Interactive Street Map (Zero Top Clutter) */}
            <div className="absolute inset-0 w-full h-full z-0">
              <StreetMap
                center={mapCenter}
                zoom={15}
                cinematicIntro={false}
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
                partnerDisplayMode={dropoff || courierMode ? 'public_category' : 'public_minimal'}
                focusTarget={focusTarget}
                fullBleed
                heightClass="h-full w-full"
                hideMapControls
                expressMapEnhanced
                expressRailPositionClass="right-3 bottom-[13.75rem]"
                lang={lang}
                onMapPick={async (lat, lng) => {
                  if (!isInsidePakistanCoords(lat, lng)) return;
                  const instant = getInstantPakistanAreaLabel(lat, lng);
                  setDropoff({ label: instant, lat, lng });
                  setCourierMode(false);
                  setExpressVehiclePicked(false);
                  setVehicleStripOpen(true);
                  const resolved = await reverseGeocodePakistan(lat, lng);
                  if (resolved && !isRawCoordinateLabel(resolved)) {
                    setDropoff({ label: resolved, lat, lng });
                  }
                }}
              />
            </div>

            {qrLoading && (
              <div className="fixed inset-x-0 top-16 z-30 px-4 pointer-events-none">
                <div className="max-w-xl mx-auto pointer-events-auto pr-no-recolor rounded-2xl bg-[#12151C]/95 dark:bg-[#F4C430] text-[#F5D061] dark:text-[#0D0D10] px-3.5 py-2.5 flex items-center gap-2.5 shadow-lg border border-[#E5B72B]/50">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="text-xs font-extrabold">
                    {tr(lang, 'Loading Captain QR Profile...', 'کیپٹن کی QR تصدیق لوڈ ہو رہی ہے...')}
                  </span>
                </div>
              </div>
            )}

            {/* Single Clean Bottom-Left Circular GPS Target Button Above Bottom Sheet */}
            <button
              type="button"
              onClick={() => locateCurrentUser(true, false)}
              aria-label={tr(lang, 'My GPS Location', 'میری لوکیشن')}
              className="pr-no-3d pr-pop-btn fixed left-3.5 bottom-[13.75rem] z-30 w-11 h-11 rounded-full bg-white/96 dark:bg-[#141720]/95 border border-black/10 dark:border-white/15 shadow-[0_6px_20px_rgba(0,0,0,0.22)] text-[#0D0D10] dark:text-white flex items-center justify-center cursor-pointer"
            >
              {locating ? (
                <Loader2 className="w-4.5 h-4.5 animate-spin text-ds-gold" />
              ) : (
                <Crosshair className="w-5 h-5 stroke-[2.2]" />
              )}
            </button>

            {/* Elevated Luxury Express Map Bottom Dock: "Where are you?" + Voice Pickup & Drop-off + Floating Glass Pull-Up Navigation */}
            <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none">
              {(expressVoiceListening || expressVoiceBusy || expressVoiceStatus) && (
                <div className="max-w-xl mx-auto px-4 pb-2 flex justify-center pointer-events-none">
                  <div className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#0D0D10]/94 text-[#F5D061] border border-[#F4C430]/45 shadow-lg text-xs font-bold backdrop-blur-md">
                    {expressVoiceBusy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    <span className="truncate max-w-[18rem] sm:max-w-[24rem]">
                      {expressVoiceStatus ||
                        tr(
                          lang,
                          'Speak route: e.g. "Burma Town to Faizabad"',
                          'روٹ بولیں: مثلاً "برما ٹاؤن سے فیض آباد"'
                        )}
                    </span>
                  </div>
                </div>
              )}

              <div
                onTouchStart={(e) => {
                  expressPullStartYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(e) => {
                  const startY = expressPullStartYRef.current;
                  const endY = e.changedTouches[0]?.clientY ?? null;
                  expressPullStartYRef.current = null;
                  if (startY !== null && endY !== null && startY - endY > 24) {
                    window.dispatchEvent(new CustomEvent('pr:open-passenger-drawer'));
                  }
                }}
                className="max-w-xl mx-auto pointer-events-auto rounded-t-[2rem] bg-white/98 dark:bg-[#0A0B0F]/98 border-t sm:border-x border-black/10 dark:border-[#D4A017]/22 shadow-[0_-18px_46px_rgba(0,0,0,0.26)] pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] px-3.5 space-y-2"
              >
                {/* Subtle Gold-Tinted Handle Bar */}
                <div className="flex justify-center">
                  <span className="w-10 h-1 rounded-full bg-zinc-300/90 dark:bg-[#D4A017]/35" />
                </div>

                {/* Primary Search Bar + Express Voice Pickup & Drop-off Mic */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCourierMode(false);
                      openFullScreenSearch('pickup', true);
                    }}
                    className="pr-no-3d flex-1 min-w-0 rounded-[1.35rem] bg-zinc-100/95 dark:bg-[#151822] border border-black/10 dark:border-white/12 px-3 py-2.5 flex items-center justify-between gap-2.5 text-start shadow-inner hover:border-[#D4A017]/65 active:scale-[0.99] transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-8 h-8 rounded-full bg-white dark:bg-white/[0.07] border border-black/6 dark:border-white/10 flex items-center justify-center shrink-0 shadow-2xs">
                        <Search className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block font-display text-[14.5px] sm:text-[15px] font-bold text-[#0D0D10] dark:text-white truncate">
                          {tr(lang, 'Where are you? / آپ کہاں ہیں؟', 'آپ کہاں ہیں؟ / Where are you?')}
                        </span>
                        <span className="block text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                          {tr(
                            lang,
                            'Tap mic: "Burma Town to Blue Area"',
                            'بولیں: "برما ٹاؤن سے فیض آباد جانا ہے"'
                          )}
                        </span>
                      </div>
                    </div>
                    <span className="w-7 h-7 rounded-full bg-[#D4A017]/12 dark:bg-[#F5C542]/14 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4 text-[#C89614] dark:text-[#F5C542] fill-[#D4A017]/20" />
                    </span>
                  </button>

                  {/* Express Voice Pickup & Drop-off Mic */}
                  <div className="shrink-0 [&_button]:min-h-[44px] [&_button]:rounded-[1.2rem]">
                    <VoiceTranscribeButton
                      lang={lang}
                      compact={false}
                      autoStopOnSilence
                      disabled={expressVoiceBusy}
                      variant="on-dark"
                      title={tr(
                        lang,
                        'Voice Pickup & Drop-off (e.g. Burma Town to Blue Area)',
                        'وائس پک اپ اور منزل (مثلاً برما ٹاؤن سے فیض آباد)'
                      )}
                      onListeningChange={(active) => {
                        setExpressVoiceListening(active);
                        if (active) {
                          showTransientExpressVoiceStatus(
                            tr(
                              lang,
                              'Listening: speak Pickup & Drop-off...',
                              'سن رہا ہے: پک اپ اور منزل بولیں...'
                            ),
                            0
                          );
                        } else if (!expressVoiceBusy) {
                          setExpressVoiceStatus((prev) =>
                            prev && (prev.includes('Listening') || prev.includes('سن رہا ہے')) ? null : prev
                          );
                        }
                      }}
                      onInterimTranscript={(interim) => {
                        showTransientExpressVoiceStatus(`"${interim}"`, 0);
                      }}
                      onTranscript={(spoken) => {
                        void handleExpressVoicePickupDropoff(spoken);
                      }}
                      onError={(msg) => showTransientExpressVoiceStatus(msg, 4500)}
                    />
                  </div>
                </div>

                {/* Signature Pro Express Floating Capsule Navigation Strip (Tap or Swipe Up for Full-Screen Bottom-Up Menu) */}
                <div className="rounded-[1.4rem] bg-gradient-to-b from-zinc-50 to-zinc-100/90 dark:from-[#161924] dark:to-[#11131B] border border-black/8 dark:border-[#D4A017]/22 shadow-[0_8px_22px_-10px_rgba(0,0,0,0.25)] p-1.5 flex items-center justify-between gap-2">
                  {/* Signature Pro Express Obsidian/Gold Menu Trigger */}
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('pr:open-passenger-drawer'))}
                    aria-label={tr(lang, 'Open Pro Express Menu', 'پرو ایکسپریس مینو کھولیں')}
                    className="pr-no-3d pr-no-recolor pr-pop-btn relative w-10 h-10 rounded-full bg-[#12151C] dark:bg-white/[0.08] border border-[#D4A017]/45 text-[#F5D061] flex items-center justify-center shrink-0 shadow-xs cursor-pointer"
                  >
                    <Menu className="w-4.5 h-4.5 stroke-[2.3]" />
                    {activeTripsCount > 0 && (
                      <span className="absolute top-1 end-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#12151C]" />
                    )}
                  </button>

                  {/* Center Elevated Pull-Up Menu Pill */}
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('pr:open-passenger-drawer'))}
                    className="pr-no-3d flex-1 min-w-0 py-1 px-2 rounded-full hover:bg-black/[0.04] dark:hover:bg-white/[0.05] flex flex-col items-center justify-center gap-0.5 text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <ChevronUp className="w-4 h-4 text-[#C89614] dark:text-[#F5C542]" />
                    <span className="text-[11.5px] sm:text-[12px] font-bold tracking-tight truncate">
                      {tr(lang, 'Slide up for Pro Express Menu', 'پرو ایکسپریس مینو کے لیے اوپر کریں')}
                    </span>
                  </button>

                  {/* Right Compact AI Sparkle Orb */}
                  {showInlineAiBtn ? (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                      aria-label={tr(lang, 'PRO RIDER AI Voice', 'پرو رائیڈر اے آئی')}
                      className={`pr-no-3d pr-no-recolor pr-pop-btn w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                        liveVoiceState === 'live'
                          ? 'bg-red-600 text-white animate-pulse shadow-md'
                          : liveVoiceState === 'connecting'
                          ? 'bg-ds-gold text-[#0D0D10]'
                          : 'bg-gradient-to-br from-[#F4C430]/20 to-[#D4A017]/30 dark:from-[#F4C430]/20 dark:to-[#D4A017]/10 border border-[#D4A017]/45 text-[#9A6F00] dark:text-[#F5D061]'
                      }`}
                    >
                      {liveVoiceState === 'connecting' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : liveVoiceState === 'live' ? (
                        <PhoneOff className="w-4 h-4" />
                      ) : (
                        <Sparkles className="w-4.5 h-4.5" />
                      )}
                    </button>
                  ) : (
                    <span className="w-10 shrink-0" />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODE #3 — PRO LITE (MAP-FIRST + GOLD DOUBLE-ARROW DRAGGABLE VEHICLE SHEET + BROWSE/PUBLISH + RIGHT-TO-LEFT LIVE DRIVER ROUTES MARQUEE) */}
        {passengerHomeStyle === 'lite' && !liteMapOpen && (() => {
          const activeLiteVeh = selectedVehicle || displayedFleet[0];
          const activeLiteName = activeLiteVeh
            ? (lang === 'ur' ? activeLiteVeh.name : activeLiteVeh.name.split('·')[0].trim())
            : tr(lang, 'Economy', 'اکانومی');
          const activePickupPoint: MapPoint = pickup || {
            label: liveGpsCoords ? tr(lang, 'Current Location', 'موجودہ لوکیشن') : 'Islamabad / Rawalpindi',
            lat: liveGpsCoords?.lat ?? DEFAULT_PAKISTAN_CENTER[0],
            lng: liveGpsCoords?.lng ?? DEFAULT_PAKISTAN_CENTER[1],
          };
          const isSheetExpanded = proLiteSheetState === 'expanded';
          const isSheetPeek = proLiteSheetState === 'peek';

          const openProLiteMapFlow = (targetStep: 'pickup' | 'dropoff' | 'confirm' = dropoff ? 'confirm' : 'pickup') => {
            proLiteUserInteractedRef.current = true;
            setProLitePeekHintActive(false);
            setCourierMode(false);
            setPickup(activePickupPoint);
            setProLiteDropoffDraft(dropoff);
            setProLiteStep(targetStep);
            setLiteMapTarget(targetStep === 'dropoff' ? 'dropoff' : 'pickup');
            setLiteSearchFocused(false);
            setFocusTarget({
              lat: activePickupPoint.lat,
              lng: activePickupPoint.lng,
              zoom: 16,
              ts: Date.now(),
            });
            setLiteMapOpen(true);
            if (!pickup || isPlaceholderFaizabad(pickup) || !liveGpsCoords) {
              locateCurrentUser(true, false, false);
            }
          };

          const handleToggleSheetHandle = () => {
            proLiteUserInteractedRef.current = true;
            setProLitePeekHintActive(false);
            setProLiteSheetState((prev) => (prev === 'expanded' ? 'compact' : 'expanded'));
          };

          const handleCycleCollapseChevron = () => {
            proLiteUserInteractedRef.current = true;
            setProLitePeekHintActive(false);
            setProLiteSheetState((prev) => {
              if (prev === 'expanded') return 'compact';
              if (prev === 'compact') return 'peek';
              return 'compact';
            });
          };

          const handleSheetTouchStart = (e: React.TouchEvent, fromBody = false) => {
            proLiteUserInteractedRef.current = true;
            setProLitePeekHintActive(false);
            const x = e.touches[0]?.clientX ?? 0;
            const y = e.touches[0]?.clientY ?? 0;
            proLiteSheetDragYRef.current = y;
            proLiteSheetDragStartRef.current = { x, y };
            if (!fromBody) {
              proLiteSheetDragActiveRef.current = true;
              return;
            }
            const scrollTop = proLiteBodyRef.current?.scrollTop ?? 0;
            // Allow immediate drag capture when compact/peek (user pulls up by hand) or at very top when expanded
            proLiteSheetDragActiveRef.current = proLiteSheetState !== 'expanded' || scrollTop <= 2;
          };

          const handleSheetTouchMove = (e: React.TouchEvent, fromBody = false) => {
            const start = proLiteSheetDragStartRef.current;
            const startY = proLiteSheetDragYRef.current;
            if (!start || startY === null) return;
            const curX = e.touches[0]?.clientX;
            const curY = e.touches[0]?.clientY;
            if (typeof curX !== 'number' || typeof curY !== 'number') return;
            const deltaX = curX - start.x;
            const deltaY = curY - startY;

            // CRITICAL FIX: If horizontal movement is greater than vertical movement (e.g. swiping vehicle cards left/right),
            // NEVER trigger vertical sheet dragging/collapsing!
            if (Math.abs(deltaX) > Math.abs(deltaY) || Math.abs(deltaX) > 8) {
              proLiteSheetDragActiveRef.current = false;
              setProLiteDragPreviewPx(0);
              return;
            }

            if (fromBody && !proLiteSheetDragActiveRef.current) {
              const scrollTop = proLiteBodyRef.current?.scrollTop ?? 0;
              if (scrollTop <= 2 && deltaY > 12) {
                proLiteSheetDragActiveRef.current = true;
                proLiteSheetDragYRef.current = curY;
              }
              return;
            }

            if (fromBody && proLiteSheetState === 'expanded') {
              const scrollTop = proLiteBodyRef.current?.scrollTop ?? 0;
              // If user is already expanded and swiping UP to scroll cards/routes inside, release sheet drag smoothly
              if (deltaY < -6 || scrollTop > 2) {
                proLiteSheetDragActiveRef.current = false;
                setProLiteDragPreviewPx(0);
                return;
              }
            }

            const clamped = Math.max(-72, Math.min(72, deltaY * 0.55));
            setProLiteDragPreviewPx(clamped);
          };

          const handleSheetTouchEnd = (e: React.TouchEvent) => {
            const startY = proLiteSheetDragYRef.current;
            const wasActive = proLiteSheetDragActiveRef.current;
            proLiteSheetDragYRef.current = null;
            proLiteSheetDragStartRef.current = null;
            proLiteSheetDragActiveRef.current = false;
            setProLiteDragPreviewPx(0);
            if (startY === null || !wasActive) return;
            const endY = e.changedTouches[0]?.clientY ?? startY;
            const deltaY = endY - startY;
            // Require deliberate vertical movement (> 35px) to change sheet state
            if (deltaY < -35) {
              setProLiteSheetState((prev) => (prev === 'peek' ? 'compact' : 'expanded'));
            } else if (deltaY > 35) {
              setProLiteSheetState((prev) => (prev === 'expanded' ? 'compact' : 'peek'));
            }
          };

          const openExpandedRoutes = () => {
            proLiteUserInteractedRef.current = true;
            setProLitePeekHintActive(false);
            setProLiteSheetState('expanded');
            window.setTimeout(() => {
              liteRoutesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 140);
          };

          const renderCompactDriverRouteCard = (rt: DriverRoute, keySuffix: string) => {
            const estFare = getRouteEstimatedPerRideFare(rt);
            const startShort = extractShortAreaName(
              rt.start_address,
              rt.start_address.split(',')[0].trim(),
              lang
            );
            const endShort = extractShortAreaName(
              rt.end_address,
              rt.end_address.split(',')[0].trim(),
              lang
            );
            const seatsGrid = Array.isArray(rt.seats) && rt.seats.length > 0 ? rt.seats : [];
            const seatsLeft = Math.max(0, Number(rt.available_seats_count ?? 0));
            const totalS = Math.max(4, Number(rt.total_seats || seatsGrid.length || 4));
            const ladiesOpen = seatsGrid.some((s) => s.status === 'available' && s.gender === 'ladies') || Boolean(rt.vehicle_amenities?.ladies_friendly);
            const departTime = rt.pickup_first_time || rt.leave_home_time || '8:00 AM';
            const driverRating = Number(rt.partner_rating || 4.9).toFixed(1);
            const driverName = (
              rt.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن')
            ).trim();
            const driverInitials =
              driverName
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0] || '')
                .join('')
                .toUpperCase() || 'PR';
            const cleanVehicleName = (
              rt.vehicle_name || tr(lang, 'AC Ride', 'اے سی گاڑی')
            )
              .split('·')[0]
              .trim();
            const daysLabel = formatShortDaysArrow(rt.schedule_days);

            return (
              <button
                key={`lite-marquee-rt-${rt.id}-${keySuffix}`}
                type="button"
                onClick={() => setPreviewDriverRoute(rt)}
                className="pr-no-3d w-[262px] shrink-0 rounded-2xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#171A26] p-3 text-start shadow-[0_6px_18px_-10px_rgba(13,13,16,0.22)] hover:border-[#D4A017] transition-all cursor-pointer flex flex-col justify-between gap-2"
              >
                {/* Top Meta Row */}
                <div className="flex items-center justify-between gap-1.5 text-[10px] font-extrabold">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[#9A6F00] dark:text-[#F5D061] truncate uppercase tracking-tight">
                      {rt.is_round_trip ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ')} · {daysLabel}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300 shrink-0 tabular-nums">
                    <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                    {driverRating}
                  </span>
                </div>

                {/* Driver & Fare Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {rt.partner_avatar_url ? (
                      <img
                        src={rt.partner_avatar_url}
                        alt={driverName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-[#D4A017]/60 shrink-0"
                      />
                    ) : (
                      <span className="pr-no-recolor w-8 h-8 rounded-full bg-gradient-to-br from-[#F5D061] to-[#C89614] text-[#0D0D10] font-display font-black text-[11px] flex items-center justify-center shrink-0">
                        {driverInitials}
                      </span>
                    )}
                    <div className="min-w-0">
                      <span className="block font-display text-[12.5px] font-extrabold text-ds-text truncate leading-tight">
                        {driverName}
                      </span>
                      <span className="block text-[10.5px] font-semibold text-ds-text-muted truncate leading-tight mt-0.5">
                        {cleanVehicleName}
                      </span>
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <span className="block font-display text-[13.5px] font-black text-[#9A6F00] dark:text-[#F5D061] tabular-nums leading-tight">
                      Rs {estFare.toLocaleString()}
                    </span>
                    <span className="block text-[9.5px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {seatsLeft}/{totalS} {tr(lang, 'open', 'خالی')}
                    </span>
                  </div>
                </div>

                {/* Compact Route Strip + Visual 4-Seat Status */}
                <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.045] border border-black/6 dark:border-white/8 px-2.5 py-1.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold text-ds-text truncate">{startShort}</span>
                    <ArrowRight className={`w-3 h-3 text-[#C89614] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    <span className="text-[11px] font-bold text-ds-text truncate">{endShort}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-ds-text-muted">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-2.5 h-2.5 text-[#C89614]" />
                      {departTime}
                    </span>
                    <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                      {[1, 2, 3, 4].map((num) => {
                        const found = seatsGrid.find((s) => s.seat_number === num);
                        const isBooked = found ? found.status === 'booked' : num > seatsLeft;
                        const isWomen = !isBooked && (found?.gender === 'ladies' || ladiesOpen);
                        return (
                          <span
                            key={num}
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[8px] font-black border ${
                              isBooked
                                ? 'bg-[#DCFCE7] border-[#4ADE80] text-[#166534]'
                                : isWomen
                                ? 'bg-[#FCE7F3] border-[#F472B6] text-[#9D174D]'
                                : 'bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]'
                            }`}
                          >
                            {isBooked ? '✓' : num}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </button>
            );
          };

          return (
            <div className="relative flex-1 min-h-0 w-full h-[100dvh] overflow-hidden bg-zinc-100 dark:bg-[#090B11] text-ds-text">
              {/* 1. FULL-BLEED LIVE INTERACTIVE STREET MAP (Clean Open View — Zero Clutter) */}
              <div className="absolute inset-0 z-0 w-full h-full">
                <StreetMap
                  center={[activePickupPoint.lat, activePickupPoint.lng]}
                  zoom={15}
                  cinematicIntro={false}
                  expressMapEnhanced={false}
                  pickup={pickup}
                  dropoff={dropoff}
                  route={routeResult}
                  onRouteComputed={setRouteResult}
                  fitPadding={
                    dropoff
                      ? { top: 96, bottom: isSheetPeek ? 150 : 340, left: 28, right: 28 }
                      : null
                  }
                  passengerLive={
                    liveGpsCoords
                      ? {
                          lat: liveGpsCoords.lat,
                          lng: liveGpsCoords.lng,
                          label: tr(lang, 'YOU', 'آپ'),
                        }
                      : null
                  }
                  partnerMarkers={partnerMarkers}
                  partnerDisplayMode="public_minimal"
                  focusTarget={focusTarget}
                  fullBleed
                  heightClass="h-full w-full"
                  controlsLayout="side-rail"
                  sideRailClass="right-3 top-[34%] -translate-y-1/2"
                />
              </div>

              {/* 2. MINIMAL TOP FLOATING MAP CONTROLS: GPS Locate (Left) + Bell (Right) */}
              <div className="relative z-20 pointer-events-none max-w-xl mx-auto px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => locateCurrentUser(true, false, true)}
                    aria-label={tr(lang, 'Center on my GPS location', 'میری موجودہ لوکیشن دکھائیں')}
                    className="pr-no-3d pr-pop-btn pointer-events-auto w-10 h-10 rounded-full bg-white/96 dark:bg-[#141722]/96 border border-black/10 dark:border-white/14 shadow-[0_6px_16px_rgba(0,0,0,0.16)] text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    {locating ? (
                      <Loader2 className="w-4.5 h-4.5 animate-spin" />
                    ) : (
                      <Navigation className="w-4.5 h-4.5 fill-current" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('pr:switch-passenger-tab', { detail: 'notifications' })
                      )
                    }
                    aria-label={tr(lang, 'Notifications', 'نوٹیفکیشنز')}
                    className="pr-no-3d pr-pop-btn pointer-events-auto relative w-11 h-11 rounded-full bg-white/96 dark:bg-[#141722]/96 border border-black/10 dark:border-white/14 shadow-[0_6px_18px_rgba(0,0,0,0.16)] text-[#0D0D10] dark:text-white flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Bell className="w-5 h-5 stroke-[2.1]" />
                    {activeTripsCount > 0 && (
                      <span className="absolute -top-0.5 -end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center leading-none ring-2 ring-white dark:ring-[#141722]">
                        {activeTripsCount > 9 ? '9+' : activeTripsCount}
                      </span>
                    )}
                  </button>
                </div>

                {qrLoading && (
                  <div className="pr-no-recolor pointer-events-auto rounded-2xl bg-[#12151C] dark:bg-[#F4C430] text-[#F5D061] dark:text-[#0D0D10] px-3.5 py-2 flex items-center gap-2 shadow-md border border-[#E5B72B]/50">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span className="text-xs font-extrabold">
                      {tr(lang, 'Loading Captain QR Profile...', 'کیپٹن کی QR تصدیق لوڈ ہو رہی ہے...')}
                    </span>
                  </div>
                )}
              </div>

              {/* 3. DRAGGABLE / EXPANDABLE BOTTOM SHEET WITH GOLD DOUBLE-UP ARROWS & AUTO-PEEK SCHEDULE HINT */}
              <div
                className={`fixed inset-x-0 md:left-64 bottom-[58px] z-30 flex justify-center pointer-events-none transition-transform duration-500 ease-out ${
                  proLitePeekHintActive && !isSheetExpanded && !isSheetPeek ? '-translate-y-3' : 'translate-y-0'
                }`}
              >
                <div
                  style={
                    proLiteDragPreviewPx !== 0
                      ? { transform: `translateY(${proLiteDragPreviewPx}px)`, transition: 'none' }
                      : undefined
                  }
                  className={`pointer-events-auto w-full max-w-xl rounded-t-[1.75rem] bg-white/98 dark:bg-[#11131A]/98 border-t border-x border-black/10 dark:border-[#E5B83E]/25 shadow-[0_-14px_38px_rgba(0,0,0,0.18)] flex flex-col transition-all duration-300 ease-out ${
                    isSheetExpanded ? 'max-h-[76dvh]' : isSheetPeek ? 'max-h-[116px]' : 'max-h-[52dvh]'
                  }`}
                >
                  {/* Top 3-Zone Sheet Header: Left AI Pill | Center Drag Handle & Cue | Right Vertical Auto-Flip Toggle */}
                  <div
                    onTouchStart={(e) => handleSheetTouchStart(e, false)}
                    onTouchMove={(e) => handleSheetTouchMove(e, false)}
                    onTouchEnd={handleSheetTouchEnd}
                    onTouchCancel={handleSheetTouchEnd}
                    className="shrink-0 pt-2.5 pb-2 px-3.5 select-none touch-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {/* Left Corner: Sculpted Talking AI Voice Pill (Always Reachable Even When Minimized) */}
                      {showInlineAiBtn ? (
                        <button
                          type="button"
                          onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                          aria-label={
                            liveVoiceState === 'live'
                              ? tr(lang, 'Stop PRO RIDER AI Voice', 'اے آئی وائس بند کریں')
                              : tr(lang, 'Talk to PRO RIDER AI Assistant', 'پرو رائیڈر اے آئی سے بات کریں')
                          }
                          className={`pr-no-3d pr-no-recolor pr-pop-btn h-10 px-2.5 rounded-2xl shrink-0 inline-flex items-center justify-center gap-1.5 font-display text-[12px] font-black transition-all cursor-pointer ${
                            liveVoiceState === 'live'
                              ? 'bg-red-600 text-white border border-red-200 ring-2 ring-red-400/50 shadow-[0_0_16px_rgba(239,68,68,0.55)] animate-pulse'
                              : liveVoiceState === 'connecting'
                              ? 'bg-amber-400 text-[#0D0D10] border border-amber-200'
                              : themePalette.proLiteAiBtn
                          }`}
                        >
                          {liveVoiceState === 'connecting' ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : liveVoiceState === 'live' ? (
                            <PhoneOff className="w-4 h-4 shrink-0" />
                          ) : (
                            <AiVoiceFaceIcon
                              className={`w-[24px] h-[24px] shrink-0 ${lang === 'ur' ? '-scale-x-100' : ''}`}
                              color={themePalette.proLiteAiIconColor}
                            />
                          )}
                          <span>{liveVoiceState === 'live' ? tr(lang, 'Stop', 'بند') : 'AI'}</span>
                        </button>
                      ) : (
                        <span className="w-9 shrink-0" aria-hidden="true" />
                      )}

                      {/* Center: Interactive Drag Handle + Gentle Auto-Peek Cue */}
                      <button
                        type="button"
                        onClick={handleToggleSheetHandle}
                        aria-label={
                          isSheetExpanded
                            ? tr(lang, 'Slide down panel', 'پینل نیچے کریں')
                            : tr(lang, 'Slide up for schedule & live driver routes', 'شیڈول رائیڈ اور ڈرائیور روٹس کے لیے اوپر کریں')
                        }
                        className="pr-no-3d flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-0.5 cursor-pointer group"
                      >
                        <div className="flex items-center justify-center gap-2.5">
                          {isSheetExpanded ? (
                            <ChevronsDown className={`w-3.5 h-3.5 ${themePalette.proLiteSearchIcon}`} />
                          ) : (
                            <ChevronsUp className={`w-3.5 h-3.5 ${themePalette.proLiteSearchIcon} pr-chevron-nudge-up`} />
                          )}
                          <span className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600 group-hover:bg-ds-gold transition-colors" />
                          {isSheetExpanded ? (
                            <ChevronsDown className={`w-3.5 h-3.5 ${themePalette.proLiteSearchIcon}`} />
                          ) : (
                            <ChevronsUp className={`w-3.5 h-3.5 ${themePalette.proLiteSearchIcon} pr-chevron-nudge-up`} />
                          )}
                        </div>

                        {isSheetPeek ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-ds-text truncate max-w-full">
                            {tr(lang, 'Tap to open rides & routes', 'رائیڈز اور روٹس کھولیں')}
                          </span>
                        ) : !isSheetExpanded ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold transition-all duration-300 max-w-full truncate ${
                              proLitePeekHintActive
                                ? 'bg-ds-surface-gold text-ds-text border border-ds-border-strong shadow-xs scale-[1.02]'
                                : 'bg-transparent text-ds-text-muted border border-transparent'
                            }`}
                          >
                            <Calendar className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">
                              {tr(
                                lang,
                                'Slide up · Schedule & Routes',
                                'شیڈول اور روٹس کے لیے اوپر کریں'
                              )}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-ds-text-muted">
                            {tr(lang, 'Slide down to return', 'واپس نیچے کریں')}
                          </span>
                        )}
                      </button>

                      {/* Right Corner: Sleek Elongated Auto-Flipping Up/Down Collapse Pill */}
                      <button
                        type="button"
                        onClick={handleCycleCollapseChevron}
                        aria-label={
                          isSheetPeek
                            ? tr(lang, 'Expand ride panel', 'پینل اوپر کھولیں')
                            : tr(lang, 'Minimize to view map', 'میپ دیکھنے کے لیے نیچے کریں')
                        }
                        className={`pr-no-3d pr-no-recolor pr-pop-btn w-9 h-10 rounded-full shrink-0 border flex flex-col items-center justify-center transition-all cursor-pointer ${
                          themePalette.key === 'blue-dark'
                            ? 'bg-[#0E2454] border-[#38BDF8]/45 text-[#7DD3FC] shadow-[0_4px_12px_rgba(37,99,235,0.3)] hover:border-[#38BDF8]'
                            : themePalette.key === 'light-blue'
                            ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D5CE5] shadow-xs hover:bg-[#DBEAFE]'
                            : themePalette.key === 'green-fresh'
                            ? 'bg-[#ECFDF3] border-[#86EFAC] text-[#15803D] shadow-xs hover:bg-[#DCFCE7]'
                            : isDark
                            ? 'bg-[#181B26] border-[#E5BC46]/45 text-[#F5D061] shadow-xs hover:border-[#F5D061]'
                            : 'bg-zinc-100/95 border-black/10 text-[#111318] shadow-xs hover:border-[#D4A017]/60'
                        }`}
                      >
                        <ChevronDown
                          className={`w-4.5 h-4.5 stroke-[2.5] transition-transform duration-300 ease-out ${
                            isSheetPeek ? 'rotate-180' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Sheet Body (Hidden cleanly when minimized to 'peek' so passenger sees full map) */}
                  {!isSheetPeek && (
                    <div
                      ref={proLiteBodyRef}
                      onTouchStart={(e) => handleSheetTouchStart(e, true)}
                      onTouchMove={(e) => handleSheetTouchMove(e, true)}
                      onTouchEnd={handleSheetTouchEnd}
                      onTouchCancel={handleSheetTouchEnd}
                      className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3.5 pb-4 space-y-2.5"
                    >
                      {/* A. SPACIOUS FULL-WIDTH NAVIGATION BAR (VOICE MIC + WIDE "WHERE TO?" CTA) */}
                      <div className={`pr-no-recolor rounded-[1.35rem] border-2 p-1.5 flex items-center gap-2 ${themePalette.proLiteCmdWrap}`}>
                        {/* Left: Crisp High-Sensitivity Voice Destination Mic */}
                        {!dropoff && (
                          <div className="shrink-0">
                            <VoiceTranscribeButton
                              lang={lang}
                              variant={themePalette.key === 'blue-dark' ? 'on-blue' : isDark ? 'on-dark' : 'on-glass'}
                              autoStopOnSilence
                              title={tr(lang, 'Speak destination', 'منزل بولیں')}
                              onTranscript={(spoken) => {
                                const cleaned = spoken.trim();
                                if (!cleaned) return;
                                openProLiteMapFlow('dropoff');
                                setLiteVoiceQuery(cleaned);
                              }}
                            />
                          </div>
                        )}

                        {/* Full-Width Bold Elevated "Where to?" Primary Search / Confirm CTA */}
                        <button
                          type="button"
                          disabled={submittingInstant}
                          onClick={() => {
                            if (dropoff) {
                              handleLaunchInstantSearchNow();
                            } else {
                              openProLiteMapFlow('pickup');
                            }
                          }}
                          className={`pr-no-3d pr-no-recolor pr-pop-btn flex-1 min-w-0 min-h-[48px] px-4 rounded-2xl font-display font-black text-[15.5px] flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                            dropoff ? themePalette.proLiteConfirmBtn : themePalette.proLiteWhereBtn
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0 truncate">
                            {!dropoff && (
                              <Search className={`w-4.5 h-4.5 stroke-[2.6] shrink-0 ${themePalette.proLiteSearchIcon}`} />
                            )}
                            <span className="truncate">
                              {dropoff
                                ? tr(
                                    lang,
                                    `Book ${activeLiteName} · Rs ${activeOfferFare.toLocaleString()}`,
                                    `${activeLiteName} بُک کریں · Rs ${activeOfferFare.toLocaleString()}`
                                  )
                                : tr(lang, 'Where to?', 'کہاں جانا ہے؟')}
                            </span>
                          </span>
                          <span
                            className={`w-7.5 h-7.5 rounded-xl flex items-center justify-center shrink-0 ${
                              dropoff
                                ? 'bg-black/15 text-current'
                                : themePalette.key === 'light-blue'
                                ? 'bg-[#1D5CE5] text-white'
                                : themePalette.key === 'green-fresh'
                                ? 'bg-[#15803D] text-white'
                                : themePalette.key === 'blue-dark'
                                ? 'bg-[#38BDF8] text-[#040B1B]'
                                : 'bg-[#0D0D10] dark:bg-[#F5D061] text-[#F5D061] dark:text-[#0D0D10]'
                            }`}
                          >
                            <ArrowRight className={`w-3.5 h-3.5 stroke-[2.7] ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </span>
                        </button>

                        {dropoff && (
                          <button
                            type="button"
                            onClick={() => {
                              setDropoff(null);
                              setProLiteDropoffDraft(null);
                              setRouteResult(null);
                              setCustomOfferFare(null);
                            }}
                            aria-label={tr(lang, 'Clear destination', 'منزل صاف کریں')}
                            className="pr-no-3d w-10 h-[48px] rounded-2xl bg-zinc-100 dark:bg-white/[0.08] border border-black/10 dark:border-white/14 text-ds-text flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <X className="w-4.5 h-4.5" />
                          </button>
                        )}
                      </div>

                      {/* B. CLEAN ROW BELOW "WHERE TO?": SELECT RIDE (LEFT) + DRIVERS (N) (FLUSH RIGHT) */}
                      <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
                        <h2 className="font-display text-[16.5px] font-black text-ds-text tracking-tight leading-tight">
                          {tr(lang, 'Select Ride', 'رائیڈ منتخب کریں')}
                        </h2>

                        <button
                          type="button"
                          onClick={openExpandedRoutes}
                          className={`pr-no-3d pr-no-recolor pr-pop-btn h-8 px-3 rounded-full border text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${themePalette.serviceNextBtn}`}
                        >
                          <span>{tr(lang, 'Drivers', 'ڈرائیورز')}</span>
                          <span className="font-mono text-[11px]">({homeDriverRoutes.length})</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-200 ${
                              isSheetExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>

                      {/* B. HORIZONTAL LEFT-TO-RIGHT SCROLLABLE VEHICLES STRIP (CLEANLY BELOW "WHERE TO?") */}
                      <div
                        dir="ltr"
                        className="flex gap-2.5 overflow-x-auto pr-hide-scrollbar pb-1 snap-x snap-mandatory"
                      >
                        {displayedFleet.map((veh, idx) => {
                          const isSelected = selectedVehicleId === veh.id;
                          const vehFare = estimateVehicleFare(veh, estimatedDistanceKm);
                          const vehEta = estimateVehicleEta(idx);
                          const cleanTitle = lang === 'ur' ? veh.name : veh.name.split('·')[0].trim();

                          return (
                            <button
                              key={`lite-carousel-veh-${veh.id}`}
                              type="button"
                              onClick={() => {
                                proLiteUserInteractedRef.current = true;
                                if (isSelected) {
                                  openProLiteMapFlow(dropoff ? 'confirm' : 'pickup');
                                } else {
                                  setSelectedVehicleId(veh.id);
                                }
                              }}
                              className={`pr-no-3d pr-pop-btn w-[156px] sm:w-[166px] shrink-0 snap-start rounded-[1.15rem] border-2 p-2.5 text-start transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                                isSelected
                                  ? 'border-[#D4A017] bg-white dark:bg-[#1A1C27] shadow-[0_6px_18px_-8px_rgba(212,160,23,0.45)]'
                                  : 'border-zinc-200/85 dark:border-white/10 bg-white dark:bg-[#151822] hover:border-[#D4A017]/55'
                              }`}
                            >
                              {isSelected && (
                                <span className="pr-no-recolor absolute top-2 right-2 w-5 h-5 rounded-full bg-[#D4A017] text-[#0D0D10] flex items-center justify-center z-10 shadow-xs">
                                  <Check className="w-3 h-3 stroke-[3]" />
                                </span>
                              )}

                              {isSelected && (
                                <span className="pr-no-recolor absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#11131A]/85 dark:bg-[#0D0D10]/90 text-[#F5D061] border border-[#E5B83E]/45 text-[9.5px] font-extrabold z-10">
                                  {tr(lang, 'Offers', 'آفرز')}
                                </span>
                              )}

                              <div
                                className={`w-full h-[66px] rounded-xl border flex items-center justify-center overflow-hidden ${
                                  isSelected
                                    ? 'border-[#D4A017]/55 bg-[#FFFDF7] dark:bg-[#11131B]'
                                    : 'border-zinc-200/75 dark:border-white/10 bg-zinc-50 dark:bg-[#11131B]'
                                }`}
                              >
                                <VehicleImage
                                  src={veh.image_url}
                                  alt={veh.name}
                                  categorySlug={veh.slug || veh.id}
                                  className="w-full h-full !rounded-xl"
                                />
                              </div>

                              <div className="pt-2 space-y-0.5">
                                <span className="block font-display text-[13px] font-black text-ds-text truncate leading-tight">
                                  {cleanTitle}
                                </span>
                                <div className="flex items-center justify-between gap-1 pt-0.5">
                                  <span className="text-[12px] font-extrabold text-[#9A6F00] dark:text-[#F5D061] tabular-nums leading-none">
                                    Rs {vehFare.toLocaleString()}
                                  </span>
                                  <span className="text-[11px] font-bold text-ds-text-muted tabular-nums leading-none">
                                    {vehEta}m
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* C. EXPANDED DRAWER CONTENT (Revealed smoothly when user slides/taps gold ^^ arrows up) */}
                      {isSheetExpanded && (
                        <div className="space-y-3.5 pt-1 animate-fade-in">
                          {/* 3 Crisp Action Boxes: Schedule Ride | Browse Routes | Publish Ride */}
                          {(uiControls?.servicePickDropEnabled !== false ||
                            uiControls?.serviceRideSharingEnabled !== false ||
                            uiControls?.serviceFuelSharingEnabled !== false ||
                            uiControls?.driverScheduleEnabled !== false) && (
                            <div className="grid grid-cols-3 gap-2">
                              {uiControls?.servicePickDropEnabled !== false && (
                                <button
                                  type="button"
                                  onClick={() => handleScheduleRideClick()}
                                  className="pr-no-3d pr-pop-btn rounded-2xl border border-[#D4A017]/50 bg-gradient-to-br from-[#FFFDF4] to-[#FAF0CF] dark:from-[#1F1A0F] dark:to-[#15120B] p-2.5 text-center flex flex-col items-center justify-center gap-1.5 hover:border-[#D4A017] transition-colors cursor-pointer"
                                >
                                  <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#11131A] text-[#F5D061] border border-[#E5B83E]/45 flex items-center justify-center shrink-0">
                                    <Calendar className="w-4.5 h-4.5" />
                                  </span>
                                  <span className="block font-display text-[11.5px] font-black text-ds-text leading-tight">
                                    {tr(lang, 'Schedule Ride', 'شیڈول رائیڈ')}
                                  </span>
                                </button>
                              )}

                              {uiControls?.driverScheduleEnabled !== false && (
                                <button
                                  type="button"
                                  onClick={onOpenRouteBrowser}
                                  className="pr-no-3d pr-pop-btn rounded-2xl border border-black/10 dark:border-white/12 bg-zinc-50/95 dark:bg-[#171A26] p-2.5 text-center flex flex-col items-center justify-center gap-1.5 hover:border-[#D4A017]/65 transition-colors cursor-pointer"
                                >
                                  <span className="w-9 h-9 rounded-xl bg-[#FFF6DC] dark:bg-[#F5D061]/15 text-[#B8860B] dark:text-[#F5D061] flex items-center justify-center shrink-0">
                                    <SlidersHorizontal className="w-4.5 h-4.5" />
                                  </span>
                                  <span className="block font-display text-[11.5px] font-black text-ds-text leading-tight">
                                    {tr(lang, 'Browse Routes', 'تمام روٹس')}
                                  </span>
                                </button>
                              )}

                              {(uiControls?.serviceRideSharingEnabled !== false ||
                                uiControls?.serviceFuelSharingEnabled !== false ||
                                uiControls?.servicePickDropEnabled !== false) && (
                                <button
                                  type="button"
                                  onClick={() => onPublishCustomRide('')}
                                  className="pr-no-3d pr-pop-btn rounded-2xl border border-black/10 dark:border-white/12 bg-zinc-50/95 dark:bg-[#171A26] p-2.5 text-center flex flex-col items-center justify-center gap-1.5 hover:border-[#D4A017]/65 transition-colors cursor-pointer"
                                >
                                  <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#11131A] text-[#F5D061] border border-[#E5B83E]/40 flex items-center justify-center shrink-0">
                                    <Plus className="w-4.5 h-4.5 stroke-[2.5]" />
                                  </span>
                                  <span className="block font-display text-[11.5px] font-black text-ds-text leading-tight">
                                    {tr(lang, 'Publish Ride', 'روٹ پبلش')}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* LIVE DRIVER ROUTES: AUTO-SCROLLING RIGHT-TO-LEFT SLIDER + VIEW ALL BUTTON */}
                          <div ref={liteRoutesSectionRef} className="space-y-2 pt-0.5">
                            <div className="flex items-center justify-between gap-2 px-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                                <span className="text-[11.5px] font-black uppercase tracking-wider text-ds-text truncate">
                                  {tr(
                                    lang,
                                    `Live Driver Routes (${homeDriverRoutes.length})`,
                                    `ڈرائیوروں کے لائیو روٹس (${homeDriverRoutes.length})`
                                  )}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={onOpenRouteBrowser}
                                className="pr-no-3d pr-pop-btn h-7 px-2.5 rounded-full bg-[#FFF7DF] dark:bg-[#F5D061]/15 border border-[#D4A017]/50 text-[#9A6F00] dark:text-[#F5D061] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <span>{tr(lang, 'View All', 'سب دیکھیں')}</span>
                                <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                              </button>
                            </div>

                            {homeRoutesLoading ? (
                              <div className="flex gap-2.5 overflow-hidden">
                                {[0, 1].map((idx) => (
                                  <div
                                    key={`lite-marquee-skel-${idx}`}
                                    className="pr-shimmer w-[258px] h-[132px] shrink-0 rounded-2xl border border-black/6 dark:border-white/10"
                                  />
                                ))}
                              </div>
                            ) : homeDriverRoutes.length >= 2 ? (
                              <div
                                dir="ltr"
                                className="pr-marquee-viewport py-0.5"
                                onTouchStart={() => setProLiteRoutesPaused(true)}
                                onTouchEnd={() => setProLiteRoutesPaused(false)}
                                onTouchCancel={() => setProLiteRoutesPaused(false)}
                              >
                                <div
                                  className={`pr-routes-marquee-track gap-2.5 pr-2.5 ${
                                    proLiteRoutesPaused ? 'pr-marquee-paused' : ''
                                  }`}
                                >
                                  {homeDriverRoutes.map((rt) => renderCompactDriverRouteCard(rt, 'a'))}
                                  {homeDriverRoutes.map((rt) => renderCompactDriverRouteCard(rt, 'b'))}
                                </div>
                              </div>
                            ) : homeDriverRoutes.length === 1 ? (
                              <div dir="ltr" className="flex">
                                {renderCompactDriverRouteCard(homeDriverRoutes[0], 'single')}
                              </div>
                            ) : (
                              <div className="rounded-2xl border border-black/8 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.04] p-4 text-center space-y-2">
                                <CarFront className="w-6 h-6 text-[#C89614] mx-auto" />
                                <p className="text-xs font-bold text-ds-text">
                                  {tr(lang, 'No live driver routes posted right now', 'ابھی کوئی لائیو ڈرائیور روٹ موجود نہیں')}
                                </p>
                                <button
                                  type="button"
                                  onClick={onOpenRouteBrowser}
                                  className="pr-no-3d pr-no-recolor px-3.5 py-1.5 rounded-xl bg-[#D4A017] text-[#0D0D10] text-[11.5px] font-extrabold cursor-pointer"
                                >
                                  {tr(lang, 'View All Routes', 'تمام روٹس دیکھیں')}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* D. ADMIN-CONTROLLED SPONSORED ADS: SLIDING (RIGHT -> LEFT) & VERTICAL LANDING FEED */}
                      <SponsoredAdsSection
                        lang={lang}
                        configAds={config?.sponsoredAds}
                        audience="passenger"
                        visible={passengerHomeStyle === 'lite' && !liteMapOpen}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 4. FIXED 5-TAB BOTTOM NAVIGATION BAR: Home | Rides | Scanner | Wallet | Profile */}
              <nav
                aria-label={tr(lang, 'Pro Lite Navigation', 'پرو لائٹ نیویگیشن')}
                className="fixed inset-x-0 md:left-64 bottom-0 z-40 bg-white/98 dark:bg-[#0D0F16]/98 border-t border-black/8 dark:border-white/12 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)]"
              >
                <div className="max-w-xl mx-auto grid grid-cols-5 items-end gap-1">
                  <button
                    type="button"
                    onClick={() => setProLiteSheetState('compact')}
                    className="pr-no-3d flex flex-col items-center justify-center gap-0.5 py-1 text-[#B8860B] dark:text-[#F5D061] cursor-pointer"
                  >
                    <HomeIcon className="w-5 h-5 stroke-[2.3]" />
                    <span className="text-[10px] font-extrabold leading-none">
                      {tr(lang, 'Home', 'ہوم')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onGoToBookings?.()}
                    className="pr-no-3d relative flex flex-col items-center justify-center gap-0.5 py-1 text-zinc-500 dark:text-zinc-400 hover:text-ds-text cursor-pointer"
                  >
                    <span className="relative">
                      <CarFront className="w-5 h-5 stroke-[2]" />
                      {activeTripsCount > 0 && (
                        <span className="absolute -top-1 -end-2 min-w-[15px] h-[15px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center leading-none">
                          {activeTripsCount > 9 ? '9+' : activeTripsCount}
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] font-bold leading-none">
                      {tr(lang, 'Rides', 'رائیڈز')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('pr:open-qr-scanner'))}
                    className="pr-no-3d pr-no-recolor pr-pop-btn -mt-4 flex flex-col items-center justify-center gap-1 cursor-pointer"
                  >
                    <span className={`w-12 h-12 rounded-full flex items-center justify-center ${themePalette.proLiteScannerBadge}`}>
                      <ScanQrCode className="w-5 h-5 stroke-[2.2]" />
                    </span>
                    <span className="text-[10px] font-extrabold text-ds-text leading-none">
                      {tr(lang, 'Scanner', 'سکینر')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('pr:switch-passenger-tab', { detail: 'wallet' })
                      )
                    }
                    className="pr-no-3d flex flex-col items-center justify-center gap-0.5 py-1 text-zinc-500 dark:text-zinc-400 hover:text-ds-text cursor-pointer"
                  >
                    <Wallet className="w-5 h-5 stroke-[2]" />
                    <span className="text-[10px] font-bold leading-none">
                      {tr(lang, 'Wallet', 'والیٹ')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('pr:switch-passenger-tab', { detail: 'profile' })
                      )
                    }
                    className="pr-no-3d flex flex-col items-center justify-center gap-0.5 py-1 text-zinc-500 dark:text-zinc-400 hover:text-ds-text cursor-pointer"
                  >
                    <User className="w-5 h-5 stroke-[2]" />
                    <span className="text-[10px] font-bold leading-none">
                      {tr(lang, 'Profile', 'پروفائل')}
                    </span>
                  </button>
                </div>
              </nav>
            </div>
          );
        })()}

        </>
      )}

      {/* Saved Places Quick Picker & Manager Sheet */}
      {savedPlacesOpen && (
        <div
          className="pr-fade-scale fixed inset-0 z-[1200] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSavedPlacesOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="pr-sheet-up w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-ds-surface text-ds-text border border-ds-border-strong p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-ds-surface-gold border border-ds-gold/40 text-ds-gold-deep dark:text-ds-gold-bright flex items-center justify-center">
                  <Bookmark className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-display font-extrabold text-base sm:text-lg">
                    {tr(lang, 'Saved Places', 'محفوظ مقامات')}
                  </h3>
                  <p className="text-xs text-ds-text-muted">
                    {tr(lang, '1-tap destinations for instant rides', 'فوری بُکنگ کے لیے اپنے پسندیدہ مقامات محفوظ کریں')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSavedPlacesOpen(false)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-ds-gold"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {savedPlaces.map((sp) => (
                <div
                  key={sp.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-ds-border bg-ds-surface-alt px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSavedPlacesOpen(false);
                      launchDestinationDirectly({ label: sp.label, lat: sp.lat, lng: sp.lng });
                    }}
                    className="flex-1 min-w-0 flex items-center gap-3 text-start"
                  >
                    <span className="w-9 h-9 rounded-xl bg-ds-surface-gold border border-ds-gold/30 text-ds-gold-deep dark:text-ds-gold-bright flex items-center justify-center shrink-0">
                      {sp.kind === 'home' ? (
                        <HomeIcon className="w-4 h-4" />
                      ) : sp.kind === 'office' ? (
                        <Building2 className="w-4 h-4" />
                      ) : (
                        <Plane className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-sm font-extrabold text-ds-text truncate">{sp.name}</span>
                      <span className="block text-[11px] text-ds-text-muted truncate">{sp.label}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavedPlaces((prev) => prev.filter((item) => item.id !== sp.id))}
                    aria-label={tr(lang, 'Remove saved place', 'حذف کریں')}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add New Saved Place */}
            <div className="pt-2 border-t border-ds-border space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-ds-text">
                  {tr(lang, 'Add New Place', 'نیا مقام شامل کریں')}
                </span>
                <div className="flex items-center gap-1">
                  {(['home', 'office', 'favorite'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setNewSavedPlaceKind(k)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                        newSavedPlaceKind === k
                          ? 'bg-ds-gold border-ds-gold text-ds-ink'
                          : 'bg-ds-surface-alt border-ds-border text-ds-text-muted'
                      }`}
                    >
                      {k === 'home'
                        ? tr(lang, 'Home', 'گھر')
                        : k === 'office'
                        ? tr(lang, 'Office', 'دفتر')
                        : tr(lang, 'Favorite', 'پسندیدہ')}
                    </button>
                  ))}
                </div>
              </div>

              <LocationAutocomplete
                compactBar
                hideInlineMapPick
                pinColor="green"
                placeholder={tr(lang, 'Search address to save...', 'محفوظ کرنے کے لیے پتہ لکھیں...')}
                value={newSavedPlacePoint}
                onSelect={(pt) => {
                  if (!pt) return;
                  const shortTitle =
                    newSavedPlaceKind === 'home'
                      ? tr(lang, 'Home', 'گھر')
                      : newSavedPlaceKind === 'office'
                      ? tr(lang, 'Office', 'دفتر')
                      : extractShortAreaName(pt.label, pt.label.split(',')[0].trim(), lang);
                  setSavedPlaces((prev) => [
                    {
                      id: `sp-${Date.now()}`,
                      kind: newSavedPlaceKind,
                      name: shortTitle,
                      label: pt.label,
                      lat: pt.lat,
                      lng: pt.lng,
                    },
                    ...prev.slice(0, 9),
                  ]);
                  setNewSavedPlacePoint(null);
                }}
              />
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
        const ratePerKm = getGoNowRatePerKm(veh, dropoff ? estimatedDistanceKm : undefined);
        const vehEstimate = estimateVehicleFare(veh, estimatedDistanceKm);
        const isSelectedVeh = selectedVehicleId === veh.id;
        const displayFare = isSelectedVeh ? activeOfferFare : vehEstimate;
        const combinedRoutes = liveDriverRoutes.length > 0 ? liveDriverRoutes : homeDriverRoutes;
        const matchingRoutes = combinedRoutes.filter(
          (rt) => rt.vehicle_category_id === veh.id || rt.vehicle_name.toLowerCase().includes(veh.slug.toLowerCase())
        );

        return (
          <div
            className="pr-fade-scale fixed inset-0 z-[1300] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setExpandedVehicle(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="pr-sheet-up w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-ds-surface text-ds-text border border-ds-border-strong shadow-2xl flex flex-col"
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
                  className="pr-no-3d pr-tap w-9 h-9 rounded-full border border-ds-border bg-ds-surface-alt text-ds-text flex items-center justify-center shrink-0 hover:border-ds-gold"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Full-Bleed Illuminated Showroom Vehicle Display */}
              <div className="mx-5 my-2 rounded-2xl border border-[#D4A017]/35 pr-studio-pedestal aspect-[16/10] overflow-hidden relative flex items-center justify-center shadow-md">
                {veh.image_url ? (
                  <VehicleImage
                    src={veh.image_url}
                    alt={veh.name}
                    categorySlug={veh.slug}
                    className="w-full h-full object-contain !rounded-none"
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

      {/* Complete Parcel / Courier Delivery Form Modal (Triggered by Send a Parcel card) */}
      {parcelFormOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setParcelFormOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-white dark:bg-[#12151E] text-ds-text border border-[#D4A017]/40 shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 px-5 py-4 bg-white/95 dark:bg-[#12151E]/95 backdrop-blur-md border-b border-black/8 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-[#11131A] text-[#F5D061] border border-[#D4A017]/45 flex items-center justify-center shrink-0">
                  <Package className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-black truncate">
                    {tr(lang, 'Send a Parcel', 'پارسل بھیجیں')}
                  </h3>
                  <p className="text-[11px] font-medium text-ds-text-muted truncate">
                    {tr(lang, 'Fast door-to-door pick & drop delivery', 'تیز پک اینڈ ڈراپ پارسل ڈلیوری')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setParcelFormOpen(false)}
                aria-label={tr(lang, 'Close', 'بند کریں')}
                className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Pickup & Drop-off Locations */}
              <div className="space-y-3">
                <LocationAutocomplete
                  lang={lang}
                  compactBar
                  searchBarLg
                  clearResetsValue
                  hideInlineMapPick
                  pinColor="green"
                  label={tr(lang, 'Pickup Location', 'پک اپ لوکیشن (کہاں سے اٹھانا ہے)')}
                  placeholder={tr(lang, 'Enter parcel pickup address...', 'پارسل اٹھانے کا پتہ لکھیں...')}
                  value={pickup}
                  recentPlaces={recentPlacesForStep}
                  onSelect={(pt) => {
                    if (pt) userManuallyPickedPickupRef.current = true;
                    setPickup(pt);
                  }}
                />

                <LocationAutocomplete
                  lang={lang}
                  compactBar
                  searchBarLg
                  clearResetsValue
                  hideInlineMapPick
                  pinColor="red"
                  label={tr(lang, 'Drop-off Location', 'ڈراپ آف لوکیشن (کہاں پہنچانا ہے)')}
                  placeholder={tr(lang, 'Enter parcel drop-off address...', 'پارسل پہنچانے کی منزل لکھیں...')}
                  value={dropoff}
                  recentPlaces={recentPlacesForStep}
                  onSelect={(pt) => setDropoff(pt)}
                />
              </div>

              {/* Number of Parcels & Quality */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-black/10 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.04] p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-bold text-ds-text-muted">
                      {tr(lang, 'Number of Parcels', 'کتنے پارسل ہیں؟')}
                    </span>
                    <span className="block text-sm font-black text-ds-text">
                      {parcelQuantity} {parcelQuantity === 1 ? tr(lang, 'Parcel', 'پارسل') : tr(lang, 'Parcels', 'پارسلز')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setParcelQuantity((q) => Math.max(1, q - 1))}
                      aria-label={tr(lang, 'Decrease quantity', 'تعداد کم کریں')}
                      className="w-8 h-8 rounded-full bg-white dark:bg-[#1D2130] border border-black/10 dark:border-white/15 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center font-display font-black text-sm tabular-nums">
                      {parcelQuantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setParcelQuantity((q) => Math.min(20, q + 1))}
                      aria-label={tr(lang, 'Increase quantity', 'تعداد بڑھائیں')}
                      className="w-8 h-8 rounded-full bg-white dark:bg-[#1D2130] border border-black/10 dark:border-white/15 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-black/10 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.04] p-3 space-y-1.5">
                  <span className="block text-[11px] font-bold text-ds-text-muted">
                    {tr(lang, 'Parcel Quality / Care', 'کوالٹی اور حفاظت')}
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'standard', en: 'Standard', ur: 'عام' },
                        { id: 'careful', en: 'Fragile', ur: 'نازک' },
                        { id: 'urgent', en: 'Urgent', ur: 'فوری' },
                      ] as const
                    ).map((qOpt) => {
                      const active = parcelQuality === qOpt.id;
                      return (
                        <button
                          key={qOpt.id}
                          type="button"
                          onClick={() => setParcelQuality(qOpt.id)}
                          className={`py-1.5 px-1 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#11131A] text-[#F5D061] border border-[#D4A017]/50'
                              : 'bg-white dark:bg-white/[0.06] text-ds-text border border-black/8 dark:border-white/10'
                          }`}
                        >
                          {tr(lang, qOpt.en, qOpt.ur)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* What is inside? */}
              <div className="space-y-1.5">
                <span className="block text-xs font-extrabold text-ds-text">
                  {tr(lang, 'What are you sending?', 'کیا چیز بھیج رہے ہیں؟')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'Documents', en: 'Documents', ur: 'دستاویزات' },
                    { id: 'Box / Package', en: 'Box / Carton', ur: 'باکس / کارٹن' },
                    { id: 'Food / Bakery', en: 'Food / Bakery', ur: 'کھانا / بیکری' },
                    { id: 'Electronics', en: 'Electronics', ur: 'الیکٹرانکس' },
                    { id: 'Clothes / Gift', en: 'Clothes / Gift', ur: 'کپڑے / تحفہ' },
                    { id: 'Other', en: 'Other', ur: 'دیگر' },
                  ].map((cat) => {
                    const active = parcelCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setParcelCategory(cat.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFF7DC] dark:bg-[#231D0F] border-[#D4A017] text-[#9A6F00] dark:text-[#F5D061]'
                            : 'bg-zinc-50 dark:bg-white/[0.04] border-black/10 dark:border-white/10 text-ds-text'
                        }`}
                      >
                        {tr(lang, cat.en, cat.ur)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Parcel Details + Receiver Phone */}
              <div className="space-y-2.5">
                <textarea
                  rows={2}
                  value={parcelNote}
                  onChange={(e) => setParcelNote(e.target.value)}
                  placeholder={tr(
                    lang,
                    'Item details, approximate weight, or instructions...',
                    'پارسل کی مکمل تفصیل، وزن، یا خاص ہدایت لکھیں...'
                  )}
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-black/12 dark:border-white/15 bg-zinc-50 dark:bg-white/[0.05] text-xs sm:text-sm font-medium text-ds-text focus:outline-none focus:border-ds-gold resize-none"
                />

                <div className="relative flex items-center">
                  <Phone className="w-4 h-4 text-[#B8860B] dark:text-[#F5D061] absolute start-3.5 pointer-events-none" />
                  <input
                    type="tel"
                    value={receiverPhone}
                    onChange={(e) => setReceiverPhone(e.target.value)}
                    placeholder={tr(lang, 'Receiver mobile number (03XX-XXXXXXX)', 'وصول کنندہ کا موبائل نمبر (03XX-XXXXXXX)')}
                    className="w-full ps-10 pe-3.5 py-2.5 rounded-2xl border border-black/12 dark:border-white/15 bg-zinc-50 dark:bg-white/[0.05] text-xs sm:text-sm font-semibold text-ds-text focus:outline-none focus:border-ds-gold"
                  />
                </div>
              </div>

              {/* Vehicle Choice for Parcel */}
              <div className="space-y-1.5">
                <span className="block text-xs font-extrabold text-ds-text">
                  {tr(lang, 'Select Delivery Vehicle', 'ڈلیوری گاڑی منتخب کریں')}
                </span>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {displayedFleet.slice(0, 6).map((veh) => {
                    const isSel = selectedVehicleId === veh.id;
                    const cleanTitle = lang === 'ur' ? veh.name : veh.name.split('·')[0].trim();
                    const estFare = estimateVehicleFare(veh, estimatedDistanceKm);
                    return (
                      <button
                        key={`parcel-veh-${veh.id}`}
                        type="button"
                        onClick={() => setSelectedVehicleId(veh.id)}
                        className={`shrink-0 rounded-2xl border px-3 py-2 flex items-center gap-2 text-start transition-all cursor-pointer ${
                          isSel
                            ? 'border-[#D4A017] bg-[#FFF8E2] dark:bg-[#231D0F]'
                            : 'border-black/10 dark:border-white/12 bg-zinc-50 dark:bg-white/[0.04]'
                        }`}
                      >
                        <div className="w-9 h-7 flex items-center justify-center overflow-hidden">
                          <VehicleImage
                            src={veh.image_url}
                            alt={veh.name}
                            categorySlug={veh.slug || veh.id}
                            className="w-full h-full object-contain !rounded-none"
                          />
                        </div>
                        <div>
                          <span className="block text-[11.5px] font-extrabold text-ds-text whitespace-nowrap">
                            {cleanTitle}
                          </span>
                          <span className="block text-[10px] font-bold text-[#9A6F00] dark:text-[#F5D061] tabular-nums">
                            {dropoff ? `Rs ${estFare.toLocaleString()}` : `Rs ${getGoNowRatePerKm(veh)}/km`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="button"
                disabled={submittingInstant || !dropoff}
                onClick={() => {
                  if (!dropoff) return;
                  const summary = `[PARCEL / COURIER] Qty: ${parcelQuantity} | Type: ${parcelCategory} (${parcelQuality})${
                    parcelNote.trim() ? ` | Details: ${parcelNote.trim()}` : ''
                  }${receiverPhone.trim() ? ` | Receiver: ${receiverPhone.trim()}` : ''}`;
                  setCourierMode(true);
                  setParcelFormOpen(false);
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
                    notesOverride: summary,
                  });
                }}
                className="pr-no-3d pr-no-recolor w-full min-h-[52px] px-4 py-3 rounded-2xl bg-gradient-to-r from-[#EAB92E] via-[#DDA91E] to-[#C89412] text-[#0D0D10] font-display font-black text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-45 cursor-pointer"
              >
                <span>
                  {!dropoff
                    ? tr(lang, 'Enter Drop-off Location First', 'پہلے پارسل پہنچانے کی منزل درج کریں')
                    : tr(
                        lang,
                        `Submit Parcel Request · PKR ${activeOfferFare.toLocaleString()}`,
                        `پارسل درخواست بھیجیں · PKR ${activeOfferFare.toLocaleString()}`
                      )}
                </span>
                {dropoff && <ArrowRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Route Details Modal from Passenger Home Screen */}
      <DriverRouteDetailModal
        route={previewDriverRoute}
        onClose={() => setPreviewDriverRoute(null)}
        lang={lang}
        mode="passenger"
        fleetCategories={config?.fleet || []}
        passengerPickup={pickup}
        passengerDropoff={dropoff}
        onBookSeats={({
          route: selected,
          seatNumbers,
          gender,
          serviceType: chosenSvc,
          proposedFarePerRidePkr,
          tripDirection,
          bookingPackageType,
          packageDays,
          directConfirmBooked,
        }) => {
          setPreviewDriverRoute(null);
          onSelectDriverRoute(selected, {
            seatNumbers,
            gender,
            serviceType: chosenSvc,
            proposedFarePerRidePkr,
            tripDirection,
            bookingPackageType,
            packageDays,
            directConfirmBooked,
          });
        }}
      />
    </div>
  );
};
