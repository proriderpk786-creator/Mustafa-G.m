import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Box,
  CarFront,
  Crosshair,
  Flame,
  Globe,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Satellite,
  X,
} from 'lucide-react';
import {
  PAKISTAN_EXPRESS_AREA_LABELS,
  PAKISTAN_TRAFFIC_SIGNALS,
  estimateSignalLightState,
  sanitizePakistanAreaLabel,
} from '../utils/pakistanExpressMapData';
const D3DemandLayer = React.lazy(() =>
  import('./D3DemandLayer').then((mod) => ({ default: mod.D3DemandLayer }))
);
import { ErrorBoundary } from './ErrorBoundary';
const LeafletStreetMap = React.lazy(() =>
  import('./LeafletStreetMap').then((mod) => ({ default: mod.LeafletStreetMap }))
);
const MapLibre3DExpressMap = React.lazy(() =>
  import('./MapLibre3DExpressMap').then((mod) => ({ default: mod.MapLibre3DExpressMap }))
);
import type {
  DemandHotspot,
  DemandMapData,
  DemandPoint,
  DriverRouteSeat,
  MapPoint,
  RouteResult,
  ServiceZone,
} from '../types';
import { apiRequest } from '../utils/api';
import { isValidGpsCoord } from '../utils/bookingExpiry';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';
import {
  formatShortCaptainName,
  getTopDownVehicleSvgMarkup,
  resolveMapVehicleKind,
  resolveMarkerHeadingDeg,
} from '../utils/mapVehicleSvg';
import {
  isGoogleClientMapsBlocked,
  isGoogleMapsEnabled,
  isLikelyGoogleBillingOrAuthError,
  markGoogleClientMapsBlocked,
  subscribeGoogleMapsKey,
} from '../utils/mapsConfig';
import { fetchRoadRoute } from '../utils/roadRoute';
import { extractRealPhone, formatWhatsAppUrl } from '../utils/phonePrivacy';

export interface RouteStopPin {
  label: string;
  lat: number;
  lng: number;
  eta?: string;
  order?: number;
}

export interface PartnerMarker {
  id: string;
  name: string;
  lat: number;
  lng: number;
  vehicle?: string;
  vehicleCategoryId?: string;
  phone?: string;
  whatsapp?: string;
  city?: string;
  plate?: string;
  isBusy?: boolean;
  isOffline?: boolean;
  rating?: number;
  statusLabel?: string;
  heading?: number;
  dispatchState?: 'calling' | 'viewing' | 'notified' | 'offer';
  offerAmountPkr?: number;
  avatarUrl?: string | null;
}

function formatDistinctMarkerLabel(fullName: string, plate?: string): string {
  const parts = String(fullName || 'Partner').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Partner';
  const commonPrefixes = new Set([
    'muhammad', 'mohammad', 'mohammed', 'md', 'malik', 'syed', 'raja',
    'chaudhry', 'ch', 'sheikh', 'haji', 'mirza', 'rana', 'sardar', 'mian', 'qazi',
  ]);
  const first = parts[0];
  if (parts.length >= 2 && commonPrefixes.has(first.toLowerCase())) {
    const combined = `${first[0].toUpperCase()}. ${parts[1]}`;
    return combined.length > 15 ? `${combined.slice(0, 14)}…` : combined;
  }
  if (parts.length >= 2 && `${first} ${parts[1]}`.length <= 14) {
    return `${first} ${parts[1]}`;
  }
  if (plate && first.length <= 8) {
    const shortPlate = plate.replace(/\s+/g, '').slice(-4);
    return `${first} · ${shortPlate}`;
  }
  return first.length > 14 ? `${first.slice(0, 13)}…` : first;
}

function resolvePublicPartnerCategoryLabel(vehicleCategoryId?: string | null, vehicleLabel?: string | null): string {
  const canonical = normalizeFleetCategoryId(vehicleCategoryId, vehicleLabel);
  if (canonical === 'fleet-bike') return 'Moto';
  if (canonical === 'fleet-rickshaw') return 'Auto';
  if (canonical === 'fleet-economy') return 'Economy';
  if (canonical === 'fleet-comfort') return 'Comfort';
  if (canonical === 'fleet-comfort-plus') return 'Comfort+';
  if (canonical === 'fleet-suv') return 'SUV';
  if (canonical === 'fleet-van-7' || canonical === 'fleet-van-12' || canonical === 'fleet-van-15') return 'Van';
  if (canonical === 'fleet-coaster') return 'Coaster';
  return '';
}

function formatMapPartnerLabel(
  pm: PartnerMarker,
  mode: 'public_minimal' | 'public_category' | 'admin_full'
): string {
  if (mode === 'admin_full') {
    return formatDistinctMarkerLabel(pm.name, pm.plate);
  }
  if (mode === 'public_category') {
    const cat = resolvePublicPartnerCategoryLabel(pm.vehicleCategoryId, pm.vehicle);
    return cat ? `PRO · ${cat}` : 'PRO';
  }
  return 'PRO';
}

export interface MapFocusTarget {
  lat: number;
  lng: number;
  zoom?: number;
  ts: number;
}

interface StreetMapProps {
  center?: [number, number];
  zoom?: number;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: RouteStopPin[];
  routeSeatsOverlay?: DriverRouteSeat[];
  route?: RouteResult | null;
  onRouteComputed?: (route: RouteResult | null) => void;
  livePartner?: {
    lat: number;
    lng: number;
    label?: string;
    vehicleCategoryId?: string;
    vehicle?: string;
  } | null;
  passengerLive?: {
    lat: number;
    lng: number;
    label?: string;
  } | null;
  fitFocusMode?: 'route' | 'passenger_driver';
  liveRouteTarget?: 'pickup' | 'dropoff' | 'none' | null;
  partnerMarkers?: PartnerMarker[];
  partnerDisplayMode?: 'public_minimal' | 'public_category' | 'admin_full';
  onInspectPartnerInAdmin?: (partner: PartnerMarker) => void;
  zones?: ServiceZone[];
  demandData?: DemandMapData | null;
  demandAudience?: 'partner' | 'passenger';
  showDemandLayer?: boolean;
  externalDemandVisible?: boolean;
  onDemandLayerChange?: (enabled: boolean) => void;
  focusTarget?: MapFocusTarget | null;
  onHotspotSelect?: (hotspot: DemandHotspot) => void;
  pickMode?: 'pickup' | 'dropoff' | 'stop' | null;
  centerPinMode?: boolean;
  hideMarkers?: boolean;
  hideMapControls?: boolean;
  showMapTypeSwitcher?: boolean;
  hideDistanceOverlay?: boolean;
  controlsLayout?: 'default' | 'compact-picker' | 'side-rail' | 'review-zoom';
  sideRailClass?: string;
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  heightClass?: string;
  fullBleed?: boolean;
  routeError?: string | null;
  onNavMetrics?: (metrics: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => void;
  /** Render Pickup (1), intermediate waypoints (2..N-1), and Drop-off (N) as sequential numbered badges */
  numberedSequentialMarkers?: boolean;
  /** Play gentle intro camera settle when the map opens */
  cinematicIntro?: boolean;
  /** Optional viewport inset padding (px) so routes & pins frame cleanly above bottom sheets / below headers */
  fitPadding?: { top?: number; bottom?: number; left?: number; right?: number } | null;
  /** When set during live ride search, starts zoomed close on pickup and progressively zooms out smoothly */
  searchingRadarPickup?: { lat: number; lng: number } | null;
  /** Strictly enabled ONLY inside Passenger Express Map Mode */
  expressMapEnhanced?: boolean;
  /** Positioning classes for Express Map right-side tools rail */
  expressRailPositionClass?: string;
  /** Active UI language for bilingual Express Map area labels */
  lang?: 'en' | 'ur';
}

type VehicleMarkerKind = 'bike' | 'rickshaw' | 'van' | 'coaster' | 'car';

function resolveVehicleIconType(
  vehicleCategoryId?: string | null,
  vehicleLabel?: string | null
): VehicleMarkerKind {
  const canonical = normalizeFleetCategoryId(vehicleCategoryId, vehicleLabel);
  if (canonical === 'fleet-bike') return 'bike';
  if (canonical === 'fleet-rickshaw') return 'rickshaw';
  if (canonical === 'fleet-coaster') return 'coaster';
  if (canonical === 'fleet-van-7' || canonical === 'fleet-van-12' || canonical === 'fleet-van-15') {
    return 'van';
  }
  return 'car';
}

const VehicleGlyph: React.FC<{ kind: VehicleMarkerKind; className?: string }> = ({
  kind,
  className = 'w-4 h-4',
}) => {
  if (kind === 'bike') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      >
        <circle cx="5.5" cy="17" r="3" />
        <circle cx="18.5" cy="17" r="3" />
        <path d="M5.5 17L9 10h4l2 3.5h3.5" />
        <path d="M12 10l-1.5-3.5H8" />
        <path d="M15 6.5h2.5L19 10" />
      </svg>
    );
  }
  if (kind === 'rickshaw') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      >
        <circle cx="6" cy="18" r="2.2" />
        <circle cx="18" cy="18" r="2.2" />
        <path d="M4 15V9a3 3 0 0 1 3-3h7l3 5v4H4z" />
        <path d="M11 6v9" />
        <path d="M17 11h2.5" />
      </svg>
    );
  }
  if (kind === 'coaster') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      >
        <path d="M3 16V7a2 2 0 0 1 2-2h13a3 3 0 0 1 3 3v8H3z" />
        <path d="M3 11h18" />
        <path d="M7 5v6" />
        <path d="M12 5v6" />
        <path d="M16 5v6" />
        <circle cx="7" cy="17.5" r="2" />
        <circle cx="17" cy="17.5" r="2" />
      </svg>
    );
  }
  if (kind === 'van') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      >
        <path d="M2 16V8a2 2 0 0 1 2-2h11l4 4v6H2z" />
        <path d="M10 6v5h9" />
        <path d="M6 6v5h4" />
        <circle cx="7" cy="17" r="2" />
        <circle cx="17" cy="17" r="2" />
      </svg>
    );
  }
  return <CarFront className={className} />;
};

function spreadCoincidentMarkers(
  markers: PartnerMarker[],
  avoidPoints: Array<{ lat: number; lng: number }> = []
): PartnerMarker[] {
  const MIN_PARTNER_SPACING = 0.00062;
  const AVOID_PIN_RADIUS = 0.00095;
  const placed: Array<{ lat: number; lng: number }> = [];

  return markers.map((pm, idx) => {
    const baseLat = Number(pm.lat);
    const baseLng = Number(pm.lng);

    const isClear = (lat: number, lng: number) => {
      for (const ap of avoidPoints) {
        if (Math.hypot(ap.lat - lat, ap.lng - lng) < AVOID_PIN_RADIUS) {
          return false;
        }
      }
      for (const prev of placed) {
        if (Math.hypot(prev.lat - lat, prev.lng - lng) < MIN_PARTNER_SPACING) {
          return false;
        }
      }
      return true;
    };

    if (isClear(baseLat, baseLng)) {
      placed.push({ lat: baseLat, lng: baseLng });
      return { ...pm, lat: baseLat, lng: baseLng };
    }

    let chosenLat = baseLat;
    let chosenLng = baseLng;
    for (let attempt = 1; attempt <= 18; attempt++) {
      const angle = (attempt + idx) * 2.39996;
      const radius = AVOID_PIN_RADIUS + 0.00028 * Math.ceil(attempt / 3);
      const candLat = baseLat + Math.sin(angle) * radius;
      const candLng = baseLng + Math.cos(angle) * radius;
      if (isClear(candLat, candLng)) {
        chosenLat = candLat;
        chosenLng = candLng;
        break;
      }
      chosenLat = candLat;
      chosenLng = candLng;
    }

    placed.push({ lat: chosenLat, lng: chosenLng });
    return { ...pm, lat: chosenLat, lng: chosenLng };
  });
}

type RouteTrafficSegment = {
  coords: [number, number][];
  congested: boolean;
};

function haversineKmQuick(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function interpolateLineCoords(
  from: [number, number],
  to: [number, number],
  steps = 10
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
  }
  return pts;
}

function buildTrafficSegmentsFromCoords(
  coords: [number, number][],
  hotspots: DemandHotspot[]
): RouteTrafficSegment[] {
  if (coords.length < 2) return [];
  const congestedZones = (hotspots || []).filter(
    (h) => h && (h.demandScore >= 72 || h.demandLevel === 'high')
  );
  const segs: RouteTrafficSegment[] = [];
  let currentPts: [number, number][] = [coords[0]];
  let currentCongested: boolean | null = null;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const midLat = (a[0] + b[0]) / 2;
    const midLng = (a[1] + b[1]) / 2;
    const isCongested = congestedZones.some(
      (z) => haversineKmQuick(midLat, midLng, z.lat, z.lng) <= 0.65
    );

    if (currentCongested === null) {
      currentCongested = isCongested;
      currentPts.push(b);
    } else if (currentCongested === isCongested) {
      currentPts.push(b);
    } else {
      segs.push({ coords: currentPts, congested: currentCongested });
      currentPts = [a, b];
      currentCongested = isCongested;
    }
  }
  if (currentPts.length >= 2 && currentCongested !== null) {
    segs.push({ coords: currentPts, congested: currentCongested });
  }
  return segs;
}

const MapController: React.FC<{
  center: [number, number];
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: RouteStopPin[];
  route?: RouteResult | null;
  onRouteComputed?: (route: RouteResult | null) => void;
  livePartner?: {
    lat: number;
    lng: number;
    label?: string;
    vehicleCategoryId?: string;
    vehicle?: string;
  } | null;
  passengerLive?: { lat: number; lng: number; label?: string } | null;
  fitFocusMode?: 'route' | 'passenger_driver';
  liveRouteTarget?: 'pickup' | 'dropoff' | null;
  zones: ServiceZone[];
  hotspots: DemandHotspot[];
  d3Active: boolean;
  focusTarget?: MapFocusTarget | null;
  cinematicIntro?: boolean;
  initialZoom?: number;
  fitPadding?: { top?: number; bottom?: number; left?: number; right?: number } | null;
  searchingRadarPickup?: { lat: number; lng: number } | null;
  isFullscreen: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  centerPinMode?: boolean;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  setGpsNotice: (msg: string | null) => void;
  onNavMetrics?: (metrics: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => void;
  onGlidePinPhaseChange?: (phase: 'idle' | 'gliding' | 'landed') => void;
  mapActionsRef: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    locateMe: () => void;
  } | null>;
  expressMapEnhanced?: boolean;
  express3D?: boolean;
  expressTrafficSignals?: boolean;
}> = ({
  center,
  pickup,
  dropoff,
  routeStops = [],
  route,
  onRouteComputed,
  livePartner,
  passengerLive,
  fitFocusMode = 'route',
  liveRouteTarget = null,
  zones,
  hotspots,
  d3Active,
  focusTarget,
  cinematicIntro = false,
  initialZoom = 15,
  fitPadding = null,
  searchingRadarPickup = null,
  isFullscreen,
  containerRef,
  centerPinMode,
  onCenterChange,
  onMoveStateChange,
  onLocateUser,
  setGpsNotice,
  onNavMetrics,
  onGlidePinPhaseChange,
  mapActionsRef,
  expressMapEnhanced = false,
  express3D = false,
  expressTrafficSignals = false,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const onGlidePinPhaseChangeRef = useRef(onGlidePinPhaseChange);
  onGlidePinPhaseChangeRef.current = onGlidePinPhaseChange;
  const glideSettleTimerRef = useRef<number>(0);

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const liveNavPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const circlesRef = useRef<google.maps.Circle[]>([]);
  const trafficLayerRef = useRef<any>(null);
  const fallbackPolylineRef = useRef<google.maps.Polyline | null>(null);

  const onRouteComputedRef = useRef(onRouteComputed);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onNavMetricsRef = useRef(onNavMetrics);
  const hotspotsRef = useRef(hotspots);
  const routeRef = useRef(route);
  const routeStopsRef = useRef(routeStops);
  const syncedCenterRef = useRef<{ lat: number; lng: number }>({ lat: center[0], lng: center[1] });
  const userGestureActiveRef = useRef(false);
  const isDraggingRef = useRef(false);
  const programmaticMoveUntilRef = useRef<number>(0);
  const cameraAnimRafRef = useRef<number>(0);
  const didCinematicIntroRef = useRef<boolean>(false);
  const lastFocusTsRef = useRef<number>(0);
  const lastCameraCommandAtRef = useRef<number>(0);
  const lastSinglePointFocusKeyRef = useRef<string | null>(null);

  // Guardrail against duplicate / looping Routes API calls
  const inFlightMainKeyRef = useRef<string | null>(null);
  const lastFetchedMainKeyRef = useRef<string | null>(null);
  const inFlightNavKeyRef = useRef<string | null>(null);
  const lastFetchedNavKeyRef = useRef<string | null>(null);

  onRouteComputedRef.current = onRouteComputed;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onNavMetricsRef.current = onNavMetrics;
  hotspotsRef.current = hotspots;
  routeRef.current = route;
  routeStopsRef.current = routeStops;

  // Primitive serialized dependency keys
  const pickupKey = pickup ? `${pickup.lat.toFixed(5)},${pickup.lng.toFixed(5)}` : '';
  const dropoffKey = dropoff ? `${dropoff.lat.toFixed(5)},${dropoff.lng.toFixed(5)}` : '';
  const intermediatesKey = useMemo(
    () =>
      (routeStops || [])
        .filter((s) => isValidGpsCoord(s.lat, s.lng))
        .slice(0, 8)
        .map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`)
        .join('|'),
    [routeStops]
  );
  const livePartnerKey =
    livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)
      ? `${livePartner.lat.toFixed(4)},${livePartner.lng.toFixed(4)}`
      : '';
  const passengerLiveKey =
    passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)
      ? `${passengerLive.lat.toFixed(4)},${passengerLive.lng.toFixed(4)}`
      : '';

  const activeNavTargetLat =
    liveRouteTarget === 'dropoff' && dropoff
      ? dropoff.lat
      : liveRouteTarget === 'pickup' && pickup
      ? pickup.lat
      : null;
  const activeNavTargetLng =
    liveRouteTarget === 'dropoff' && dropoff
      ? dropoff.lng
      : liveRouteTarget === 'pickup' && pickup
      ? pickup.lng
      : null;
  const activeNavTargetKey =
    activeNavTargetLat !== null && activeNavTargetLng !== null
      ? `${liveRouteTarget}:${activeNavTargetLat.toFixed(5)},${activeNavTargetLng.toFixed(5)}`
      : '';

  // TrafficLayer when actively navigating, tracking a live ride, or Express Map Traffic toggle is ON
  useEffect(() => {
    if (!map || !mapsLib || !(mapsLib as any).TrafficLayer) return;
    const showTraffic = Boolean(
      liveRouteTarget ||
        fitFocusMode === 'passenger_driver' ||
        (expressMapEnhanced && expressTrafficSignals)
    );
    if (showTraffic) {
      if (!trafficLayerRef.current) {
        trafficLayerRef.current = new (mapsLib as any).TrafficLayer({ map });
      } else {
        trafficLayerRef.current.setMap(map);
      }
    } else if (trafficLayerRef.current) {
      trafficLayerRef.current.setMap(null);
    }
    return () => {
      if (trafficLayerRef.current) {
        trafficLayerRef.current.setMap(null);
      }
    };
  }, [map, mapsLib, liveRouteTarget, fitFocusMode, expressMapEnhanced, expressTrafficSignals]);

  // Google Maps 3D perspective tilt & subtle architectural heading strictly when Express Map 3D is active
  useEffect(() => {
    if (!map || !expressMapEnhanced) return;
    try {
      if (typeof (map as any).setTilt === 'function') {
        (map as any).setTilt(express3D ? 45 : 0);
      }
      if (typeof (map as any).setHeading === 'function') {
        (map as any).setHeading(express3D ? 12 : 0);
      }
    } catch {
      // ignore vector/raster map tilt fallback
    }
  }, [map, expressMapEnhanced, express3D]);

  const radarUserTouchedRef = useRef(false);

  // Fast, Silky Zero-Stutter Camera Glide Helper (flat 2D camera, crisp cubic ease-out, no heavy 3D tilt jank)
  const runCinematicFlyTo = React.useCallback(
    (
      targetLat: number,
      targetLng: number,
      targetZoom: number,
      options?: { aerialStart?: boolean; durationMs?: number }
    ) => {
      if (!map) return;
      if (cameraAnimRafRef.current) {
        window.cancelAnimationFrame(cameraAnimRafRef.current);
        cameraAnimRafRef.current = 0;
      }
      if (glideSettleTimerRef.current) {
        window.clearTimeout(glideSettleTimerRef.current);
        glideSettleTimerRef.current = 0;
      }
      const curCenter = map.getCenter();
      const curLat = curCenter?.lat() ?? targetLat;
      const curLng = curCenter?.lng() ?? targetLng;
      const curZoom = map.getZoom() ?? targetZoom;

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const shouldShowPinGlide = Boolean((options as any)?.pinLockGlide) && !centerPinMode;
      const alreadyClose =
        !options?.aerialStart &&
        !shouldShowPinGlide &&
        Math.abs(curLat - targetLat) < 0.00018 &&
        Math.abs(curLng - targetLng) < 0.00018 &&
        Math.abs(curZoom - targetZoom) < 0.15;

      if (prefersReduced || alreadyClose) {
        programmaticMoveUntilRef.current = Date.now() + 350;
        syncedCenterRef.current = { lat: targetLat, lng: targetLng };
        if (typeof (map as any).moveCamera === 'function') {
          (map as any).moveCamera({
            center: { lat: targetLat, lng: targetLng },
            zoom: targetZoom,
            heading: 0,
            tilt: 0,
          });
        } else {
          map.panTo({ lat: targetLat, lng: targetLng });
          map.setZoom(targetZoom);
        }
        onGlidePinPhaseChangeRef.current?.('idle');
        return;
      }

      const aerialStart = Boolean(options?.aerialStart);
      const distDegCur = Math.hypot(targetLat - curLat, targetLng - curLng);
      // Zoom smoothly straight onto exact target coordinates (no NW horizontal offset over unrelated sectors)
      const startLat = aerialStart ? targetLat : curLat;
      const startLng = aerialStart ? targetLng : curLng;
      const startZoom = aerialStart
        ? Math.max(12.6, targetZoom - 2.3)
        : curZoom;
      const distDeg = Math.hypot(targetLat - startLat, targetLng - startLng);
      const defaultDuration = aerialStart
        ? 640
        : distDeg > 0.04
        ? 780
        : distDeg > 0.01
        ? 640
        : 500;
      const durationMs = Math.min(920, options?.durationMs ?? defaultDuration);
      const zoomDip =
        !aerialStart && distDeg > 0.03
          ? Math.min(1.2, Math.max(0.4, distDeg * 14))
          : 0;
      // Strictly flat 2D camera glide (no 3D tilt/heading wobble) so the center pin never shifts off target
      const startTilt = 0;
      const startHeading = 0;

      if (shouldShowPinGlide || (distDegCur < 0.0005 && !aerialStart && !centerPinMode)) {
        if (shouldShowPinGlide) {
          onGlidePinPhaseChangeRef.current?.('gliding');
        }
      }

      const startTime = performance.now();
      lastCameraCommandAtRef.current = Date.now();
      programmaticMoveUntilRef.current = Date.now() + durationMs + 340;
      syncedCenterRef.current = { lat: targetLat, lng: targetLng };

      const tick = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        // Fast-launch quint/expo ease-out: streets race swiftly ("shrrr") under the locked pin & snap cleanly
        const ease =
          t >= 1
            ? 1
            : aerialStart
            ? 1 - Math.pow(2, -9.5 * t)
            : 1 - Math.pow(1 - t, 4.2);
        const lat = startLat + (targetLat - startLat) * ease;
        const lng = startLng + (targetLng - startLng) * ease;
        const baseZ = startZoom + (targetZoom - startZoom) * ease;
        const z = zoomDip > 0 ? Math.max(12.2, baseZ - zoomDip * Math.sin(t * Math.PI)) : baseZ;
        const tilt = startTilt > 0 ? startTilt * Math.pow(1 - t, 2.2) : 0;
        const heading = startHeading !== 0 ? startHeading * Math.pow(1 - t, 2.4) : 0;

        programmaticMoveUntilRef.current = Date.now() + 300;
        try {
          if (typeof (map as any).moveCamera === 'function') {
            (map as any).moveCamera({
              center: { lat, lng },
              zoom: z,
              heading,
              tilt,
            });
          } else {
            map.setCenter({ lat, lng });
            map.setZoom(z);
          }
        } catch {
          // ignore mid-unmount camera errors
        }

        if (t < 1) {
          cameraAnimRafRef.current = window.requestAnimationFrame(tick);
        } else {
          cameraAnimRafRef.current = 0;
          syncedCenterRef.current = { lat: targetLat, lng: targetLng };
          if (shouldShowPinGlide) {
            onGlidePinPhaseChangeRef.current?.('landed');
            glideSettleTimerRef.current = window.setTimeout(() => {
              onGlidePinPhaseChangeRef.current?.('idle');
            }, 440);
          }
        }
      };

      cameraAnimRafRef.current = window.requestAnimationFrame(tick);
    },
    [map, centerPinMode]
  );

  // Cancel camera glide & progressive radar zoom-out immediately if user touches/drags the map
  useEffect(() => {
    if (!map) return;
    const gEvent = (window as any).google?.maps?.event;
    if (!gEvent) return;
    const cancelOnDrag = gEvent.addListener(map, 'dragstart', () => {
      if (cameraAnimRafRef.current) {
        window.cancelAnimationFrame(cameraAnimRafRef.current);
        cameraAnimRafRef.current = 0;
      }
      if (glideSettleTimerRef.current) {
        window.clearTimeout(glideSettleTimerRef.current);
        glideSettleTimerRef.current = 0;
      }
      onGlidePinPhaseChangeRef.current?.('idle');
      programmaticMoveUntilRef.current = 0;
      isDraggingRef.current = true;
      userGestureActiveRef.current = true;
      radarUserTouchedRef.current = true;
    });
    return () => {
      gEvent.removeListener(cancelOnDrag);
      if (cameraAnimRafRef.current) {
        window.cancelAnimationFrame(cameraAnimRafRef.current);
        cameraAnimRafRef.current = 0;
      }
      if (glideSettleTimerRef.current) {
        window.clearTimeout(glideSettleTimerRef.current);
        glideSettleTimerRef.current = 0;
      }
    };
  }, [map]);

  // Fast 2D intro zoom: eases straight down onto the exact center coordinates
  useEffect(() => {
    if (!map || !cinematicIntro || didCinematicIntroRef.current || searchingRadarPickup) return;
    if (focusTarget?.ts) {
      lastFocusTsRef.current = focusTarget.ts;
    }
    const timer = window.setTimeout(() => {
      if (didCinematicIntroRef.current) return;
      didCinematicIntroRef.current = true;
      (runCinematicFlyTo as any)(center[0], center[1], initialZoom || 16, {
        aerialStart: true,
        pinLockGlide: !centerPinMode,
        durationMs: 640,
      });
    }, 35);
    return () => window.clearTimeout(timer);
  }, [map, cinematicIntro, center[0], center[1], initialZoom, searchingRadarPickup, centerPinMode, focusTarget?.ts, runCinematicFlyTo]);

  // Progressive Radar Zoom-Out from Pickup during Live Driver Search
  // Starts zoomed closely onto pickup (framed cleanly in visible upper map space above the bottom sheet)
  // and gently eases zoom out step-by-step so the search area opens up smoothly.
  useEffect(() => {
    if (!map || !searchingRadarPickup || !isValidGpsCoord(searchingRadarPickup.lat, searchingRadarPickup.lng)) {
      radarUserTouchedRef.current = false;
      return;
    }
    radarUserTouchedRef.current = false;
    didCinematicIntroRef.current = true;
    const pLat = Number(searchingRadarPickup.lat);
    const pLng = Number(searchingRadarPickup.lng);

    const getFramedCenter = (z: number) => {
      const topPad = Number(fitPadding?.top ?? 72);
      const bottomPad = Number(fitPadding?.bottom ?? 250);
      const offsetPx = Math.max(0, (bottomPad - topPad) * 0.5);
      const metersPerPx =
        (156543.03392 * Math.cos((pLat * Math.PI) / 180)) / Math.pow(2, z);
      const deltaLat = (offsetPx * metersPerPx) / 111320;
      return { lat: pLat - deltaLat, lng: pLng };
    };

    const zoomSteps = [16.2, 15.4, 14.6, 13.8, 13.1];
    let stepIdx = 0;

    // Step 0: immediately lock closely onto pickup in the open upper half
    const c0 = getFramedCenter(zoomSteps[0]);
    programmaticMoveUntilRef.current = Date.now() + 500;
    if (typeof (map as any).moveCamera === 'function') {
      (map as any).moveCamera({ center: c0, zoom: zoomSteps[0], heading: 0, tilt: 0 });
    } else {
      map.setCenter(c0);
      map.setZoom(zoomSteps[0]);
    }

    const interval = window.setInterval(() => {
      if (radarUserTouchedRef.current) {
        window.clearInterval(interval);
        return;
      }
      stepIdx += 1;
      if (stepIdx >= zoomSteps.length) {
        window.clearInterval(interval);
        return;
      }
      const nextZoom = zoomSteps[stepIdx];
      const nextCenter = getFramedCenter(nextZoom);
      runCinematicFlyTo(nextCenter.lat, nextCenter.lng, nextZoom, {
        aerialStart: false,
        durationMs: 520,
      });
    }, 3200);

    return () => {
      window.clearInterval(interval);
    };
  }, [
    map,
    searchingRadarPickup?.lat,
    searchingRadarPickup?.lng,
    fitPadding?.top,
    fitPadding?.bottom,
    runCinematicFlyTo,
  ]);

  // Center-pin drag listener
  useEffect(() => {
    if (!map || !centerPinMode) return;
    const gEvent = (window as any).google?.maps?.event;
    if (!gEvent) return;
    const dragStartL = gEvent.addListener(map, 'dragstart', () => {
      programmaticMoveUntilRef.current = 0;
      isDraggingRef.current = true;
      userGestureActiveRef.current = true;
      onMoveStateChangeRef.current?.(true);
    });
    const idleL = gEvent.addListener(map, 'idle', () => {
      const wasDragging = isDraggingRef.current;
      isDraggingRef.current = false;
      onMoveStateChangeRef.current?.(false);
      const c = map.getCenter();
      if (!c) return;
      const lat = c.lat();
      const lng = c.lng();
      const prev = syncedCenterRef.current;
      const isProgrammatic = Date.now() < programmaticMoveUntilRef.current;
      const moved = Math.abs(lat - prev.lat) > 0.00018 || Math.abs(lng - prev.lng) > 0.00018;
      if (wasDragging || userGestureActiveRef.current || (!isProgrammatic && moved)) {
        userGestureActiveRef.current = false;
        syncedCenterRef.current = { lat, lng };
        onCenterChangeRef.current?.(lat, lng);
      } else {
        userGestureActiveRef.current = false;
      }
    });
    return () => {
      gEvent.removeListener(dragStartL);
      gEvent.removeListener(idleL);
    };
  }, [map, centerPinMode]);

  // In centerPinMode, the user owns 100% of map dragging — intentional camera jumps use focusTarget only.
  // Keeping syncedCenterRef aligned prevents any snap-back or lag after dragging.
  useEffect(() => {
    if (!map || !centerPinMode || isDraggingRef.current) return;
    if (Date.now() < programmaticMoveUntilRef.current) return;
    const current = map.getCenter();
    if (current) {
      syncedCenterRef.current = { lat: current.lat(), lng: current.lng() };
    }
  }, [map, centerPinMode]);

  // Map toolbar actions (zoom in/out, locate GPS)
  useEffect(() => {
    mapActionsRef.current = {
      zoomIn: () => {
        if (!map) return;
        programmaticMoveUntilRef.current = Date.now() + 400;
        map.setZoom((map.getZoom() ?? 12) + 1);
      },
      zoomOut: () => {
        if (!map) return;
        programmaticMoveUntilRef.current = Date.now() + 400;
        map.setZoom(Math.max(3, (map.getZoom() ?? 12) - 1));
      },
      locateMe: () => {
        setGpsNotice(null);
        if (!navigator.geolocation) {
          setGpsNotice('GPS geolocation is not supported by this browser.');
          return;
        }
        const handleSuccess = (pos: GeolocationPosition) => {
          const { latitude, longitude } = pos.coords;
          userGestureActiveRef.current = false;
          (runCinematicFlyTo as any)(latitude, longitude, 16.2, {
            aerialStart: false,
            pinLockGlide: true,
            durationMs: 720,
          });
          onLocateUser?.(latitude, longitude);
        };
        navigator.geolocation.getCurrentPosition(
          handleSuccess,
          (err) => {
            if (err.code === err.PERMISSION_DENIED) {
              setGpsNotice('Location permission denied. Enable GPS access or search address manually.');
              return;
            }
            // Retry with network/Wi-Fi accuracy for indoor rooms where high-accuracy GPS times out
            navigator.geolocation.getCurrentPosition(
              handleSuccess,
              (retryErr) => {
                setGpsNotice(
                  retryErr.code === retryErr.PERMISSION_DENIED
                    ? 'Location permission denied. Enable GPS access or search address manually.'
                    : 'Unable to lock GPS indoors. Drag the map or search your sector manually.'
                );
              },
              { enableHighAccuracy: false, timeout: 10000, maximumAge: 180000 }
            );
          },
          { enableHighAccuracy: true, timeout: 7500, maximumAge: 15000 }
        );
      },
    };
  }, [map, onLocateUser, setGpsNotice, mapActionsRef, runCinematicFlyTo]);

  // Explicit focusTarget pan/zoom: map races swiftly underneath stationary center pin and locks onto location
  useEffect(() => {
    if (!map || !focusTarget) return;
    if (focusTarget.ts && focusTarget.ts === lastFocusTsRef.current) return;
    lastFocusTsRef.current = focusTarget.ts || Date.now();
    didCinematicIntroRef.current = true;
    (runCinematicFlyTo as any)(focusTarget.lat, focusTarget.lng, focusTarget.zoom || 16.4, {
      aerialStart: false,
      pinLockGlide: !centerPinMode,
    });
  }, [map, focusTarget?.ts, focusTarget?.lat, focusTarget?.lng, focusTarget?.zoom, centerPinMode, runCinematicFlyTo]);

  // Resize trigger when toggling fullscreen, resizing container, or changing UI scale
  useEffect(() => {
    const gEvent = (window as any).google?.maps?.event;
    if (!map || !gEvent) return;

    const triggerResize = () => {
      try {
        const currentCenter = map.getCenter();
        gEvent.trigger(map, 'resize');
        if (currentCenter) {
          programmaticMoveUntilRef.current = Date.now() + 450;
          map.setCenter(currentCenter);
        }
      } catch {
        // ignore map resize errors during teardown
      }
    };

    const timer = window.setTimeout(triggerResize, 120);

    let resizeObs: ResizeObserver | null = null;
    let rafResize = 0;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObs = new ResizeObserver(() => {
        window.cancelAnimationFrame(rafResize);
        rafResize = window.requestAnimationFrame(triggerResize);
      });
      resizeObs.observe(containerRef.current);
    }

    const onScaleChanged = () => {
      window.setTimeout(triggerResize, 80);
    };
    window.addEventListener('pr-ui-scale-changed', onScaleChanged);
    window.addEventListener('resize', onScaleChanged);

    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(rafResize);
      resizeObs?.disconnect();
      window.removeEventListener('pr-ui-scale-changed', onScaleChanged);
      window.removeEventListener('resize', onScaleChanged);
    };
  }, [map, isFullscreen, containerRef]);

  // Service zone circles when D3 demand overlay is toggled off
  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map || !mapsLib || d3Active) return;

    for (const z of zones) {
      const color =
        z.demand_level === 'high' ? '#DC2626' : z.demand_level === 'medium' ? '#D4A017' : '#16A34A';
      const circle = new mapsLib.Circle({
        map,
        center: { lat: z.center_lat, lng: z.center_lng },
        radius: z.radius_km * 350,
        strokeColor: color,
        strokeOpacity: 0.8,
        strokeWeight: 1.5,
        fillColor: color,
        fillOpacity: z.demand_level === 'high' ? 0.24 : 0.14,
      });
      circlesRef.current.push(circle);
    }

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, mapsLib, zones, d3Active]);

  // Helper to fit map bounds cleanly
  const fitMapBounds = (extraCoords?: Array<[number, number]>, routeViewport?: any) => {
    if (!map) return;
    const BoundsCtor = coreLib?.LatLngBounds || (window as any).google?.maps?.LatLngBounds;
    if (BoundsCtor) {
      const bounds = new BoundsCtor();
      let hasBoundsPts = false;
      const extendPt = (pt: { lat: number; lng: number }) => {
        bounds.extend(pt);
        hasBoundsPts = true;
      };

      const hasActiveNav = activeNavTargetLat !== null && activeNavTargetLng !== null;
      if (hasActiveNav && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
        extendPt({ lat: livePartner.lat, lng: livePartner.lng });
        extendPt({ lat: activeNavTargetLat, lng: activeNavTargetLng });
        if (
          liveRouteTarget === 'pickup' &&
          passengerLive &&
          isValidGpsCoord(passengerLive.lat, passengerLive.lng)
        ) {
          extendPt({ lat: passengerLive.lat, lng: passengerLive.lng });
        }
      } else if (
        fitFocusMode === 'passenger_driver' &&
        livePartner &&
        isValidGpsCoord(livePartner.lat, livePartner.lng)
      ) {
        const paxPoint =
          passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)
            ? { lat: passengerLive.lat, lng: passengerLive.lng }
            : pickup
            ? { lat: pickup.lat, lng: pickup.lng }
            : null;
        if (paxPoint) extendPt(paxPoint);
        extendPt({ lat: livePartner.lat, lng: livePartner.lng });
        if (pickup && passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
          extendPt({ lat: pickup.lat, lng: pickup.lng });
        }
      } else {
        if (pickup) extendPt({ lat: pickup.lat, lng: pickup.lng });
        for (const st of routeStopsRef.current || []) {
          if (isValidGpsCoord(st.lat, st.lng)) extendPt({ lat: st.lat, lng: st.lng });
        }
        if (livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
          extendPt({ lat: livePartner.lat, lng: livePartner.lng });
        }
        if (passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
          extendPt({ lat: passengerLive.lat, lng: passengerLive.lng });
        }
        if (dropoff) extendPt({ lat: dropoff.lat, lng: dropoff.lng });
        if (Array.isArray(extraCoords)) {
          extraCoords.forEach(([lat, lng]) => extendPt({ lat, lng }));
        }
      }

      if (searchingRadarPickup) return;

      const mapDiv = typeof map.getDiv === 'function' ? map.getDiv() : null;
      const containerH = mapDiv?.clientHeight || 420;
      const containerW = mapDiv?.clientWidth || 360;
      const defaultPadY = Math.max(16, Math.min(44, Math.round(containerH * 0.14)));
      const defaultPadX = Math.max(18, Math.min(48, Math.round(containerW * 0.12)));

      let padTop = fitPadding?.top !== undefined ? Math.max(12, Math.round(fitPadding.top)) : defaultPadY;
      let padBottom = fitPadding?.bottom !== undefined ? Math.max(12, Math.round(fitPadding.bottom)) : defaultPadY;
      const padLeft = fitPadding?.left !== undefined ? Math.max(12, Math.round(fitPadding.left)) : defaultPadX;
      const padRight = fitPadding?.right !== undefined ? Math.max(12, Math.round(fitPadding.right)) : defaultPadX;

      // Guarantee at least 110px of vertical visible viewport so Google Maps always computes a clean zoom
      const maxTotalPadY = Math.max(32, containerH - 110);
      if (padTop + padBottom > maxTotalPadY) {
        const scale = maxTotalPadY / Math.max(1, padTop + padBottom);
        padTop = Math.max(12, Math.round(padTop * scale));
        padBottom = Math.max(12, Math.round(padBottom * scale));
      }
      const padObj = { top: padTop, bottom: padBottom, left: padLeft, right: padRight };

      if (hasBoundsPts) {
        programmaticMoveUntilRef.current = Date.now() + 450;
        try {
          map.fitBounds(bounds, padObj);
          const gEvent = (window as any).google?.maps?.event;
          if (gEvent?.addListenerOnce) {
            gEvent.addListenerOnce(map, 'bounds_changed', () => {
              try {
                const z = map.getZoom();
                if (typeof z !== 'number') return;
                if (z > 16) {
                  map.setZoom(16);
                  return;
                }
                if (pickup && dropoff && isValidGpsCoord(pickup.lat, pickup.lng) && isValidGpsCoord(dropoff.lat, dropoff.lng)) {
                  const spanKm = haversineKmQuick(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
                  const minSafeZoom = spanKm <= 25 ? 11 : spanKm <= 75 ? 10 : 0;
                  if (minSafeZoom > 0 && z < minSafeZoom) {
                    map.setZoom(minSafeZoom);
                  }
                }
              } catch {
                // ignore mid-teardown bounds listener error
              }
            });
          }
        } catch {
          // ignore fitBounds errors during teardown
        }
      }
    } else if (routeViewport && !searchingRadarPickup) {
      try {
        map.fitBounds(routeViewport, {
          top: fitPadding?.top ?? 24,
          bottom: fitPadding?.bottom ?? 24,
          left: fitPadding?.left ?? 24,
          right: fitPadding?.right ?? 24,
        });
      } catch {
        // ignore viewport fit errors
      }
    }
  };

  // Re-frame route cleanly whenever viewport bottom-sheet padding changes (when user hasn't dragged)
  useEffect(() => {
    if (!map || !fitPadding || searchingRadarPickup || centerPinMode || userGestureActiveRef.current) return;
    if (!pickup || !dropoff) return;
    const t = window.setTimeout(() => {
      fitMapBounds(routeRef.current?.coordinates);
    }, 60);
    return () => window.clearTimeout(t);
  }, [map, fitPadding?.top, fitPadding?.bottom, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, searchingRadarPickup, centerPinMode]);

  // Continuously keep driver and active pickup/dropoff in view during live ride tracking (Google Maps mode)
  useEffect(() => {
    if (!map || searchingRadarPickup || centerPinMode || userGestureActiveRef.current) return;
    if (!(fitFocusMode === 'passenger_driver' || liveRouteTarget)) return;
    if (!livePartner || !isValidGpsCoord(livePartner.lat, livePartner.lng)) return;
    const t = window.setTimeout(() => {
      fitMapBounds(routeRef.current?.coordinates);
    }, 120);
    return () => window.clearTimeout(t);
  }, [map, livePartnerKey, passengerLiveKey, fitFocusMode, liveRouteTarget, searchingRadarPickup, centerPinMode]);

  // Effect A: Live Partner-to-Pickup / Partner-to-Dropoff Navigation Route
  useEffect(() => {
    if (!map || centerPinMode) {
      liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
      liveNavPolylinesRef.current = [];
      lastFetchedNavKeyRef.current = null;
      return;
    }

    if (!activeNavTargetKey || !livePartnerKey || activeNavTargetLat === null || activeNavTargetLng === null || !livePartner) {
      liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
      liveNavPolylinesRef.current = [];
      lastFetchedNavKeyRef.current = null;
      onNavMetricsRef.current?.(null);
      return;
    }

    const navKey = `${livePartnerKey}->${activeNavTargetKey}`;
    if (inFlightNavKeyRef.current === navKey || lastFetchedNavKeyRef.current === navKey) {
      return;
    }

    let cancelled = false;
    inFlightNavKeyRef.current = navKey;

    const clearNavLines = () => {
      liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
      liveNavPolylinesRef.current = [];
    };

    const drawTrafficColoredNavCoords = (
      coords: [number, number][],
      speedIntervals?: Array<{ startPolylinePointIndex?: number; endPolylinePointIndex?: number; speed?: string }>,
      explicitDistanceKm?: number,
      explicitDurationMin?: number
    ) => {
      if (!mapsLib || coords.length < 2 || cancelled) return;
      clearNavLines();
      const created: google.maps.Polyline[] = [];
      let hasTraffic = false;

      const casing = new mapsLib.Polyline({
        path: coords.map(([lat, lng]) => ({ lat, lng })),
        strokeColor: '#F4C430',
        strokeWeight: 9,
        strokeOpacity: 0.72,
        zIndex: 22,
        map,
      });
      created.push(casing);

      if (Array.isArray(speedIntervals) && speedIntervals.length > 0) {
        for (const iv of speedIntervals) {
          const startIdx = Math.max(0, Number(iv.startPolylinePointIndex || 0));
          const endIdx = Math.min(coords.length - 1, Number(iv.endPolylinePointIndex ?? coords.length - 1));
          if (endIdx <= startIdx) continue;
          const slice = coords.slice(startIdx, endIdx + 1);
          const congested = iv.speed === 'TRAFFIC_JAM' || iv.speed === 'SLOW';
          if (congested) hasTraffic = true;
          created.push(
            new mapsLib.Polyline({
              path: slice.map(([lat, lng]) => ({ lat, lng })),
              strokeColor: congested ? '#DC2626' : '#111827',
              strokeWeight: congested ? 6 : 5.5,
              strokeOpacity: 0.98,
              zIndex: congested ? 28 : 25,
              map,
            })
          );
        }
      } else {
        const segs = buildTrafficSegmentsFromCoords(coords, hotspotsRef.current);
        for (const seg of segs) {
          if (seg.congested) hasTraffic = true;
          created.push(
            new mapsLib.Polyline({
              path: seg.coords.map(([lat, lng]) => ({ lat, lng })),
              strokeColor: seg.congested ? '#DC2626' : '#111827',
              strokeWeight: seg.congested ? 6 : 5.5,
              strokeOpacity: 0.98,
              zIndex: seg.congested ? 28 : 25,
              map,
            })
          );
        }
      }

      liveNavPolylinesRef.current = created;
      const km =
        typeof explicitDistanceKm === 'number' && explicitDistanceKm > 0
          ? explicitDistanceKm
          : Number(
              haversineKmQuick(
                livePartner.lat,
                livePartner.lng,
                activeNavTargetLat,
                activeNavTargetLng
              ).toFixed(2)
            );
      const mins =
        typeof explicitDurationMin === 'number' && explicitDurationMin > 0
          ? explicitDurationMin
          : Math.max(1, Math.round((km / 30) * 60));
      onNavMetricsRef.current?.({ distanceKm: km, durationMin: mins, hasTraffic });
      fitMapBounds();
    };

    const fetchServerNavProxy = async () => {
      try {
        const json = await fetchRoadRoute(
          livePartner.lat,
          livePartner.lng,
          activeNavTargetLat,
          activeNavTargetLng
        );
        if (cancelled) return;
        if (Array.isArray(json?.coordinates) && json.coordinates.length >= 2) {
          drawTrafficColoredNavCoords(
            json.coordinates,
            undefined,
            Number(json.distanceKm || 0),
            Number(json.durationMin || 0)
          );
          return;
        }
      } catch {
        // Direct line fallback when offline
      }
      if (!cancelled) {
        const pts = interpolateLineCoords(
          [livePartner.lat, livePartner.lng],
          [activeNavTargetLat, activeNavTargetLng],
          10
        );
        drawTrafficColoredNavCoords(pts);
      }
    };

    const runNavRoute = async () => {
      try {
        if (routesLib && (routesLib as any).Route && !isGoogleClientMapsBlocked()) {
          const origin = { lat: livePartner.lat, lng: livePartner.lng };
          const destination = { lat: activeNavTargetLat, lng: activeNavTargetLng };
          let res: { routes?: any[] } | null = null;
          try {
            res = await (routesLib as any).Route.computeRoutes({
              origin,
              destination,
              travelMode: 'DRIVING',
              routingPreference: 'TRAFFIC_AWARE',
              fields: [
                'path',
                'distanceMeters',
                'durationMillis',
                'viewport',
                'travelAdvisory.speedReadingIntervals',
              ],
            });
          } catch {
            try {
              res = await (routesLib as any).Route.computeRoutes({
                origin,
                destination,
                travelMode: 'DRIVING',
                fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
              });
            } catch {
              // Routes API unavailable on this key; fall back silently to OSRM while keeping Google Map active
            }
          }
          if (cancelled) return;
          const navPrimary = res?.routes?.[0];
          if (navPrimary) {
            const navPolys = navPrimary.createPolylines() as google.maps.Polyline[];
            const pts: [number, number][] = [];
            for (const poly of navPolys) {
              const arr = poly.getPath()?.getArray?.() || [];
              for (const p of arr) pts.push([p.lat(), p.lng()]);
              poly.setMap(null);
            }
            const intervals = navPrimary.travelAdvisory?.speedReadingIntervals;
            const gDistKm = navPrimary.distanceMeters
              ? Number((Number(navPrimary.distanceMeters) / 1000).toFixed(2))
              : undefined;
            const gDurMin = navPrimary.durationMillis
              ? Math.max(1, Math.round(Number(navPrimary.durationMillis) / 60000))
              : undefined;
            if (pts.length >= 2) {
              drawTrafficColoredNavCoords(pts, intervals, gDistKm, gDurMin);
              lastFetchedNavKeyRef.current = navKey;
              return;
            }
          }
        }
        await fetchServerNavProxy();
        if (!cancelled) {
          lastFetchedNavKeyRef.current = navKey;
        }
      } finally {
        if (inFlightNavKeyRef.current === navKey) {
          inFlightNavKeyRef.current = null;
        }
      }
    };

    void runNavRoute();

    return () => {
      cancelled = true;
      if (inFlightNavKeyRef.current === navKey) {
        inFlightNavKeyRef.current = null;
      }
    };
  }, [
    map,
    routesLib,
    mapsLib,
    centerPinMode,
    livePartnerKey,
    activeNavTargetKey,
    liveRouteTarget,
  ]);

  // Effect B: Main Pickup -> Intermediates -> Dropoff Route (Official Google Routes API)
  useEffect(() => {
    if (!map || centerPinMode) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
      lastFetchedMainKeyRef.current = null;
      return;
    }

    if (!pickupKey || !dropoffKey || !pickup || !dropoff) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
      lastFetchedMainKeyRef.current = null;

      if (!activeNavTargetKey) {
        const BoundsCtor = coreLib?.LatLngBounds || (window as any).google?.maps?.LatLngBounds;
        if (pickup && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng) && BoundsCtor) {
          const bounds = new BoundsCtor();
          bounds.extend({ lat: pickup.lat, lng: pickup.lng });
          bounds.extend({ lat: livePartner.lat, lng: livePartner.lng });
          map.fitBounds(bounds, { top: 28, bottom: 28, left: 28, right: 28 });
        } else {
          const singlePoint =
            pickup && !dropoff
              ? { key: `p:${pickupKey}`, lat: pickup.lat, lng: pickup.lng }
              : dropoff && !pickup
              ? { key: `d:${dropoffKey}`, lat: dropoff.lat, lng: dropoff.lng }
              : livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)
              ? { key: `lp:${livePartnerKey}`, lat: livePartner.lat, lng: livePartner.lng }
              : passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)
              ? { key: `pl:${passengerLiveKey}`, lat: passengerLive.lat, lng: passengerLive.lng }
              : null;

          const cameraBusy =
            cameraAnimRafRef.current !== 0 ||
            Date.now() - lastCameraCommandAtRef.current < 1600 ||
            userGestureActiveRef.current;

          if (singlePoint && !cameraBusy && lastSinglePointFocusKeyRef.current !== singlePoint.key) {
            lastSinglePointFocusKeyRef.current = singlePoint.key;
            const targetZoom = Math.max(15, initialZoom || 15, map.getZoom() ?? 15);
            programmaticMoveUntilRef.current = Date.now() + 450;
            map.panTo({ lat: singlePoint.lat, lng: singlePoint.lng });
            if ((map.getZoom() ?? 0) < targetZoom) {
              map.setZoom(targetZoom);
            }
          }
        }
      }
      return;
    }

    const mainKey = `${pickupKey}->${intermediatesKey}->${dropoffKey}|nav:${activeNavTargetKey ? '1' : '0'}`;
    if (inFlightMainKeyRef.current === mainKey || lastFetchedMainKeyRef.current === mainKey) {
      return;
    }

    let cancelled = false;
    inFlightMainKeyRef.current = mainKey;

    const clearMainLines = () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
    };

    let delayedFitTimer: number | null = null;
    const scheduleRefit = (coords?: Array<[number, number]>) => {
      fitMapBounds(coords);
      if (delayedFitTimer !== null) window.clearTimeout(delayedFitTimer);
      delayedFitTimer = window.setTimeout(() => {
        if (!cancelled) fitMapBounds(coords);
      }, 240);
    };

    const drawStyledMainRoute = (coords: Array<[number, number]>) => {
      clearMainLines();
      if (!mapsLib || coords.length < 2) return;
      const path = coords.map(([lat, lng]) => ({ lat, lng }));
      const created: google.maps.Polyline[] = [];
      if (!activeNavTargetKey) {
        created.push(
          new mapsLib.Polyline({
            path,
            strokeColor: '#93C5FD',
            strokeWeight: 9,
            strokeOpacity: 0.7,
            zIndex: 14,
            map,
          })
        );
      }
      created.push(
        new mapsLib.Polyline({
          path,
          strokeColor: activeNavTargetKey ? '#64748B' : '#1D4ED8',
          strokeWeight: activeNavTargetKey ? 4 : 5,
          strokeOpacity: activeNavTargetKey ? 0.55 : 0.98,
          zIndex: 15,
          map,
        })
      );
      polylinesRef.current = created;
    };

    const drawPrecomputedFallback = () => {
      if (cancelled) return;
      const existing = routeRef.current;
      if (!mapsLib || !existing || existing.coordinates.length < 2) {
        // Draw direct connecting guide line between pickup and dropoff until road route resolves
        if (mapsLib && pickup && dropoff) {
          drawStyledMainRoute([
            [pickup.lat, pickup.lng],
            [dropoff.lat, dropoff.lng],
          ]);
        }
        scheduleRefit();
        return;
      }
      drawStyledMainRoute(existing.coordinates);
      scheduleRefit(existing.coordinates);
    };

    // Paint precomputed route immediately so modal maps show the blue navigation route without delay
    if (routeRef.current && routeRef.current.coordinates.length >= 2) {
      drawStyledMainRoute(routeRef.current.coordinates);
      scheduleRefit(routeRef.current.coordinates);
    }

    const runMainRoute = async () => {
      try {
        const json = await fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
        if (cancelled) return;
        if (json && Array.isArray(json.coordinates) && json.coordinates.length >= 2) {
          drawStyledMainRoute(json.coordinates);
          lastFetchedMainKeyRef.current = mainKey;
          scheduleRefit(json.coordinates);
          if (onRouteComputedRef.current && json.distanceKm > 0) {
            onRouteComputedRef.current(json);
          }
          return;
        }
        drawPrecomputedFallback();
      } catch {
        if (!cancelled) {
          drawPrecomputedFallback();
        }
      } finally {
        if (inFlightMainKeyRef.current === mainKey) {
          inFlightMainKeyRef.current = null;
        }
      }
    };

    void runMainRoute();

    return () => {
      cancelled = true;
      if (delayedFitTimer !== null) window.clearTimeout(delayedFitTimer);
      if (inFlightMainKeyRef.current === mainKey) {
        inFlightMainKeyRef.current = null;
      }
    };
  }, [
    map,
    routesLib,
    mapsLib,
    coreLib,
    centerPinMode,
    pickupKey,
    dropoffKey,
    intermediatesKey,
    livePartnerKey,
    passengerLiveKey,
    fitFocusMode,
    activeNavTargetKey,
  ]);

  // Cleanup all polylines on unmount
  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
      liveNavPolylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
    };
  }, []);

  return null;
};

export const StreetMap: React.FC<StreetMapProps> = ({
  center = [33.6844, 73.0479],
  zoom = 12,
  pickup,
  dropoff,
  routeStops = [],
  routeSeatsOverlay = [],
  route,
  onRouteComputed,
  livePartner,
  passengerLive,
  fitFocusMode = 'route',
  liveRouteTarget = null,
  partnerMarkers = [],
  partnerDisplayMode = 'public_minimal',
  onInspectPartnerInAdmin,
  zones = [],
  demandData = null,
  demandAudience = 'passenger',
  showDemandLayer = true,
  externalDemandVisible,
  onDemandLayerChange,
  focusTarget = null,
  onHotspotSelect,
  pickMode = null,
  centerPinMode = false,
  hideMarkers = false,
  hideMapControls = false,
  showMapTypeSwitcher = true,
  hideDistanceOverlay = false,
  controlsLayout = 'default',
  sideRailClass = 'left-3 top-1/2 -translate-y-1/2',
  onMapPick = undefined,
  onCenterChange = undefined,
  onMoveStateChange = undefined,
  onLocateUser = undefined,
  heightClass = 'h-[18rem] md:h-[22rem]',
  fullBleed = false,
  routeError = null,
  onNavMetrics = undefined,
  numberedSequentialMarkers = false,
  cinematicIntro = false,
  fitPadding = null,
  searchingRadarPickup = null,
  expressMapEnhanced = false,
  expressRailPositionClass = 'right-3 bottom-48',
  lang = 'en',
}) => {
  const [hasGoogleKey, setHasGoogleKey] = useState<boolean>(() => isGoogleMapsEnabled());
  const [mapAuthError, setMapAuthError] = useState<boolean>(() => isGoogleClientMapsBlocked());
  useEffect(() => {
    setHasGoogleKey(isGoogleMapsEnabled());
    if (isGoogleClientMapsBlocked()) setMapAuthError(true);
    return subscribeGoogleMapsKey(() => {
      setHasGoogleKey(isGoogleMapsEnabled());
      if (isGoogleClientMapsBlocked()) setMapAuthError(true);
    });
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [mapStyleMode, setMapStyleMode] = useState<'street' | 'satellite'>(() => {
    try {
      return localStorage.getItem('pr_map_display_mode') === 'satellite' ? 'satellite' : 'street';
    } catch {
      return 'street';
    }
  });
  const [express3DMode, setExpress3DMode] = useState<'fast3d' | 'real3d' | 'off'>(() => {
    try {
      const saved = localStorage.getItem('pr_express_3d_mode');
      if (saved === 'fast3d' || saved === 'real3d' || saved === 'off') return saved;
      return localStorage.getItem('pr_express_3d') === '0' ? 'off' : 'fast3d';
    } catch {
      return 'fast3d';
    }
  });
  const express3D = express3DMode !== 'off';
  const [expressTrafficSignals, setExpressTrafficSignals] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pr_express_traffic') !== '0';
    } catch {
      return true;
    }
  });
  const [expressAreaNames, setExpressAreaNames] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pr_express_areas') !== '0';
    } catch {
      return true;
    }
  });
  const [expressSignalTick, setExpressSignalTick] = useState<number>(0);

  useEffect(() => {
    if (!expressMapEnhanced || !expressTrafficSignals) return;
    const t = window.setInterval(() => setExpressSignalTick((s) => (s + 1) % 60), 6000);
    return () => window.clearInterval(t);
  }, [expressMapEnhanced, expressTrafficSignals]);

  const selectExpress3DMode = (mode: 'fast3d' | 'real3d') => {
    setExpress3DMode((prev) => {
      const next: 'fast3d' | 'real3d' | 'off' = prev === mode ? 'off' : mode;
      try {
        localStorage.setItem('pr_express_3d_mode', next);
        localStorage.setItem('pr_express_3d', next === 'off' ? '0' : '1');
      } catch {
        // ignore
      }
      return next;
    });
    if (mapStyleMode === 'satellite') {
      setMapStyleMode('street');
      try {
        localStorage.setItem('pr_map_display_mode', 'street');
      } catch {
        // ignore
      }
    }
  };

  const toggleExpressTrafficSignals = () => {
    setExpressTrafficSignals((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pr_express_traffic', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleExpressAreaNames = () => {
    setExpressAreaNames((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pr_express_areas', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [navMetrics, setNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);

  const handleNavMetrics = React.useCallback(
    (m: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => {
      setNavMetrics(m);
      onNavMetrics?.(m);
    },
    [onNavMetrics]
  );

  const [internalLayerEnabled, setInternalLayerEnabled] = useState(showDemandLayer);
  const layerEnabled = externalDemandVisible !== undefined ? externalDemandVisible : internalLayerEnabled;
  const setLayerEnabled = (next: boolean | ((v: boolean) => boolean)) => {
    const val = typeof next === 'function' ? next(layerEnabled) : next;
    setInternalLayerEnabled(val);
    onDemandLayerChange?.(val);
  };

  const [hoveredHotspot, setHoveredHotspot] = useState<DemandHotspot | null>(null);
  const [selectedHotspot, setSelectedHotspot] = useState<DemandHotspot | null>(null);
  const [activeInfo, setActiveInfo] = useState<{
    title: string;
    subtitle: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [selectedPartnerMarker, setSelectedPartnerMarker] = useState<PartnerMarker | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapActionsRef = useRef<{
    zoomIn: () => void;
    zoomOut: () => void;
    locateMe: () => void;
  } | null>(null);

  const safeCenter: [number, number] = isValidGpsCoord(center?.[0], center?.[1])
    ? [Number(center[0]), Number(center[1])]
    : [33.6844, 73.0479];

  const safePickup = useMemo(
    () =>
      pickup && isValidGpsCoord(pickup.lat, pickup.lng)
        ? { ...pickup, lat: Number(pickup.lat), lng: Number(pickup.lng) }
        : null,
    [pickup]
  );

  const safeDropoff = useMemo(
    () =>
      dropoff && isValidGpsCoord(dropoff.lat, dropoff.lng)
        ? { ...dropoff, lat: Number(dropoff.lat), lng: Number(dropoff.lng) }
        : null,
    [dropoff]
  );

  const safeRouteStops = useMemo(
    () =>
      (routeStops || [])
        .filter((s) => s && isValidGpsCoord(s.lat, s.lng))
        .map((s, idx) => ({
          ...s,
          lat: Number(s.lat),
          lng: Number(s.lng),
          order: s.order ?? idx + 1,
        })),
    [routeStops]
  );

  const safeLivePartner = useMemo(
    () =>
      livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)
        ? { ...livePartner, lat: Number(livePartner.lat), lng: Number(livePartner.lng) }
        : null,
    [livePartner]
  );

  const safePassengerLive = useMemo(
    () =>
      passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)
        ? { ...passengerLive, lat: Number(passengerLive.lat), lng: Number(passengerLive.lng) }
        : null,
    [passengerLive]
  );

  const safePartnerMarkers = useMemo(() => {
    const avoid: Array<{ lat: number; lng: number }> = [];
    if (safePickup) avoid.push({ lat: safePickup.lat, lng: safePickup.lng });
    if (safeDropoff) avoid.push({ lat: safeDropoff.lat, lng: safeDropoff.lng });
    if (safePassengerLive) avoid.push({ lat: safePassengerLive.lat, lng: safePassengerLive.lng });
    return spreadCoincidentMarkers(
      (partnerMarkers || [])
        .filter((pm) => pm && isValidGpsCoord(pm.lat, pm.lng))
        .map((pm) => ({ ...pm, lat: Number(pm.lat), lng: Number(pm.lng) })),
      avoid
    );
  }, [partnerMarkers, safePickup, safeDropoff, safePassengerLive]);

  const safeFocusTarget = useMemo(
    () =>
      focusTarget && isValidGpsCoord(focusTarget.lat, focusTarget.lng)
        ? { ...focusTarget, lat: Number(focusTarget.lat), lng: Number(focusTarget.lng) }
        : null,
    [focusTarget]
  );

  // Sync map style preference across tabs/settings
  useEffect(() => {
    const syncStyle = () => {
      try {
        setMapStyleMode(localStorage.getItem('pr_map_display_mode') === 'satellite' ? 'satellite' : 'street');
      } catch {
        // ignore
      }
    };
    window.addEventListener('pr-map-style-changed', syncStyle);
    window.addEventListener('storage', syncStyle);
    return () => {
      window.removeEventListener('pr-map-style-changed', syncStyle);
      window.removeEventListener('storage', syncStyle);
    };
  }, []);

  // Listen for Google Maps authentication failures, .gm-err-container, or silent load timeouts
  useEffect(() => {
    const onAuthFailure = () => {
      markGoogleClientMapsBlocked('gm_authFailure');
      setMapAuthError(true);
    };
    window.addEventListener('gmp-auth-failure', onAuthFailure);
    (window as any).gm_authFailure = () => {
      markGoogleClientMapsBlocked('gm_authFailure');
      window.dispatchEvent(new CustomEvent('gmp-auth-failure'));
    };

    let errObs: MutationObserver | null = null;
    let loadTimer: number | null = null;
    if (hasGoogleKey && !mapAuthError && mapContainerRef.current && typeof MutationObserver !== 'undefined') {
      const checkGoogleErrorDom = () => {
        const container = mapContainerRef.current;
        if (!container) return;
        if (container.querySelector('.gm-err-container, .gm-err-content')) {
          markGoogleClientMapsBlocked('gm_err_container');
          setMapAuthError(true);
        }
      };
      checkGoogleErrorDom();
      errObs = new MutationObserver(checkGoogleErrorDom);
      errObs.observe(mapContainerRef.current, { childList: true, subtree: true });

      if (!(window as any).google?.maps?.Map) {
        loadTimer = window.setTimeout(() => {
          if (!(window as any).google?.maps?.Map) {
            markGoogleClientMapsBlocked('gmaps_timeout');
            setMapAuthError(true);
          }
        }, 7500);
      }
    }

    return () => {
      window.removeEventListener('gmp-auth-failure', onAuthFailure);
      errObs?.disconnect();
      if (loadTimer !== null) window.clearTimeout(loadTimer);
    };
  }, [hasGoogleKey, mapAuthError]);

  // Fullscreen scroll lock & Escape close
  useEffect(() => {
    if (!isFullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen]);

  const toggleMapStyle = () => {
    const next = mapStyleMode === 'satellite' ? 'street' : 'satellite';
    setMapStyleMode(next);
    try {
      localStorage.setItem('pr_map_display_mode', next);
      window.dispatchEvent(new CustomEvent('pr-map-style-changed', { detail: next }));
    } catch {
      // ignore
    }
  };

  const resolvedHotspots: DemandHotspot[] = useMemo(() => {
    if (demandData && Array.isArray(demandData.hotspots) && demandData.hotspots.length > 0) {
      return demandData.hotspots.filter(Boolean);
    }
    return zones.map((z) => ({
      id: z.id,
      city: z.city,
      areaName: z.area_name,
      lat: z.center_lat,
      lng: z.center_lng,
      radiusKm: Number(z.radius_km || 5),
      demandLevel: z.demand_level,
      activeBookings: 0,
      openRequests: 0,
      recentBookings: 0,
      surgeMultiplier: z.demand_level === 'high' ? 1.35 : z.demand_level === 'medium' ? 1.15 : 1.0,
      demandScore: z.demand_level === 'high' ? 70 : z.demand_level === 'medium' ? 45 : 22,
      rickshawEnabled: Boolean(z.rickshaw_enabled),
    }));
  }, [demandData, zones]);

  const resolvedPoints: DemandPoint[] = useMemo(() => {
    if (demandData && Array.isArray(demandData.points) && demandData.points.length > 0) {
      return demandData.points;
    }
    return resolvedHotspots.map((hs) => ({
      lat: hs.lat,
      lng: hs.lng,
      weight: hs.demandScore / 45,
      areaName: hs.areaName,
      isLiveBooking: false,
    }));
  }, [demandData, resolvedHotspots]);

  const peakHotspot = useMemo(() => {
    if (resolvedHotspots.length === 0) return null;
    return [...resolvedHotspots].sort(
      (a, b) => b.demandScore + b.openRequests * 12 - (a.demandScore + a.openRequests * 12)
    )[0];
  }, [resolvedHotspots]);

  const peakHeatScore = peakHotspot ? peakHotspot.demandScore + peakHotspot.openRequests * 10 : 0;

  const hasDemandOverlay = resolvedHotspots.length > 0 || resolvedPoints.length > 0;
  const d3Visible = Boolean(layerEnabled && hasDemandOverlay);
  const inspectedHotspot = selectedHotspot || hoveredHotspot;
  const [glidePinPhase, setGlidePinPhase] = useState<'idle' | 'gliding' | 'landed'>('idle');

  const mapNode = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[9990] w-screen h-[100dvh] bg-ds-surface-alt flex flex-col overflow-hidden'
          : `relative flex flex-col overflow-hidden bg-ds-surface-alt ${
              fullBleed ? `w-full ${heightClass}` : `rounded-ds-2xl border border-ds-border shadow-xs ${heightClass}`
            }`
      }
    >
      {isFullscreen && (
        <div className="bg-ds-obsidian text-white px-3 sm:px-4 h-12 flex items-center justify-between gap-2 shrink-0 border-b border-zinc-800 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
            <span className="font-display text-xs sm:text-sm font-bold truncate">
              PRO RIDER · {!hasGoogleKey || mapAuthError ? 'Street Map' : 'Google Maps'}{' '}
              {peakHotspot ? `· ${peakHotspot.areaName.split('/')[0].trim()}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasDemandOverlay && (
              <button
                type="button"
                onClick={() => setLayerEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-ds-micro font-bold transition-colors ${
                  d3Visible
                    ? peakHeatScore >= 65
                      ? 'bg-red-600 text-white'
                      : 'bg-ds-gold text-ds-text'
                    : 'bg-zinc-800 text-zinc-200'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>{d3Visible ? 'Heat On' : 'Heat Off'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-ds-text text-ds-micro font-bold"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>
      )}

      <div ref={mapContainerRef} className={`relative flex-1 min-h-0 w-full h-full ${pickMode ? 'cursor-crosshair' : ''}`}>
        {!hasGoogleKey || mapAuthError ? (
          expressMapEnhanced && express3DMode === 'real3d' && mapStyleMode !== 'satellite' ? (
            <ErrorBoundary
              fallback={
                <React.Suspense fallback={<div className="w-full h-full bg-[#ECE7DA]/70 animate-pulse" />}>
                <LeafletStreetMap
                  center={safeCenter}
                  zoom={zoom}
                  pickup={hideMarkers || centerPinMode ? null : safePickup}
                  dropoff={hideMarkers || centerPinMode ? null : safeDropoff}
                  routeStops={safeRouteStops}
                  route={route}
                  partnerMarkers={safePartnerMarkers}
                  partnerDisplayMode={partnerDisplayMode}
                  livePartner={safeLivePartner}
                  passengerLive={safePassengerLive}
                  searchingRadarPickup={searchingRadarPickup}
                  centerPinMode={centerPinMode}
                  zones={zones}
                  hotspots={resolvedHotspots}
                  pickMode={pickMode}
                  focusTarget={safeFocusTarget}
                  cinematicIntro={cinematicIntro}
                  onMapPick={onMapPick}
                  onCenterChange={onCenterChange}
                  onMoveStateChange={onMoveStateChange}
                  onLocateUser={onLocateUser}
                  mapStyleMode={mapStyleMode}
                  fitFocusMode={fitFocusMode}
                  liveRouteTarget={liveRouteTarget}
                  fitPadding={fitPadding}
                  actionsRef={mapActionsRef}
                  expressMapEnhanced={expressMapEnhanced}
                  express3DMode={true}
                  showTrafficLayer={expressTrafficSignals}
                  showSignalsLayer={expressTrafficSignals}
                  showAreaLabelsLayer={expressAreaNames}
                  lang={lang}
                />
                </React.Suspense>
              }
            >
              <React.Suspense fallback={null}>
              <MapLibre3DExpressMap
                center={safeCenter}
                zoom={zoom}
                pickup={hideMarkers || centerPinMode ? null : safePickup}
                dropoff={hideMarkers || centerPinMode ? null : safeDropoff}
                routeStops={safeRouteStops}
                route={route}
                partnerMarkers={safePartnerMarkers}
                partnerDisplayMode={partnerDisplayMode}
                livePartner={safeLivePartner}
                passengerLive={safePassengerLive}
                hotspots={resolvedHotspots}
                pickMode={pickMode}
                centerPinMode={centerPinMode}
                focusTarget={safeFocusTarget}
                fitFocusMode={fitFocusMode}
                liveRouteTarget={liveRouteTarget ?? undefined}
                fitPadding={fitPadding}
                searchingRadarPickup={searchingRadarPickup}
                onMapPick={onMapPick}
                onCenterChange={onCenterChange}
                onMoveStateChange={onMoveStateChange}
                onLocateUser={onLocateUser}
                actionsRef={mapActionsRef}
                showTrafficLayer={expressTrafficSignals}
                showSignalsLayer={expressTrafficSignals}
                showAreaLabelsLayer={expressAreaNames}
                lang={lang}
                onFallbackToFast3D={() => {
                  setExpress3DMode('fast3d');
                  try {
                    localStorage.setItem('pr_express_3d_mode', 'fast3d');
                  } catch {
                    // ignore
                  }
                }}
              />
              </React.Suspense>
            </ErrorBoundary>
          ) : (
            <React.Suspense fallback={<div className="w-full h-full bg-[#ECE7DA]/70 animate-pulse" />}>
            <LeafletStreetMap
              center={safeCenter}
              zoom={zoom}
              pickup={hideMarkers || centerPinMode ? null : safePickup}
              dropoff={hideMarkers || centerPinMode ? null : safeDropoff}
              routeStops={safeRouteStops}
              route={route}
              partnerMarkers={safePartnerMarkers}
              partnerDisplayMode={partnerDisplayMode}
              onPartnerSelect={partnerDisplayMode === 'admin_full' ? (pm) => setSelectedPartnerMarker(pm) : undefined}
              livePartner={safeLivePartner}
              passengerLive={safePassengerLive}
              searchingRadarPickup={searchingRadarPickup}
              centerPinMode={centerPinMode}
              zones={zones}
              hotspots={resolvedHotspots}
              pickMode={pickMode}
              focusTarget={safeFocusTarget}
              cinematicIntro={cinematicIntro}
              onMapPick={onMapPick}
              onCenterChange={onCenterChange}
              onMoveStateChange={onMoveStateChange}
              onLocateUser={onLocateUser}
              mapStyleMode={mapStyleMode}
              fitFocusMode={fitFocusMode}
              liveRouteTarget={liveRouteTarget}
              fitPadding={fitPadding}
              actionsRef={mapActionsRef}
              expressMapEnhanced={expressMapEnhanced}
              express3DMode={express3DMode === 'fast3d'}
              showTrafficLayer={expressTrafficSignals}
              showSignalsLayer={expressTrafficSignals}
              showAreaLabelsLayer={expressAreaNames}
              lang={lang}
            />
            </React.Suspense>
          )
        ) : (
          <ErrorBoundary
            fallback={
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-ds-surface-alt text-ds-text-muted text-xs">
                Map view refreshed. Pickup and drop-off coordinates are active.
              </div>
            }
          >
            <GoogleMap
              mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={{ lat: safeCenter[0], lng: safeCenter[1] }}
            defaultZoom={cinematicIntro && !searchingRadarPickup ? Math.max(12.6, zoom - 2.3) : zoom}
            mapTypeId={mapStyleMode === 'satellite' ? 'hybrid' : 'roadmap'}
            gestureHandling="greedy"
            disableDefaultUI
            style={{ width: '100%', height: '100%' }}
            onClick={(ev) => {
              if (centerPinMode) {
                // Keep map dragging 100% finger-controlled in centerPinMode without accidental click jumps
                return;
              } else if (pickMode && onMapPick && ev.detail.latLng) {
                onMapPick(ev.detail.latLng.lat, ev.detail.latLng.lng);
              } else {
                setActiveInfo(null);
                setSelectedHotspot(null);
                setSelectedPartnerMarker(null);
              }
            }}
          >
            <MapController
              center={safeCenter}
              pickup={safePickup}
              dropoff={safeDropoff}
              routeStops={safeRouteStops}
              route={route}
              onRouteComputed={onRouteComputed}
              livePartner={safeLivePartner}
              passengerLive={safePassengerLive}
              fitFocusMode={fitFocusMode}
              liveRouteTarget={liveRouteTarget === 'none' ? null : liveRouteTarget}
              zones={zones}
              hotspots={resolvedHotspots}
              d3Active={d3Visible}
              focusTarget={safeFocusTarget}
              cinematicIntro={cinematicIntro}
              initialZoom={zoom}
              fitPadding={fitPadding}
              searchingRadarPickup={searchingRadarPickup}
              isFullscreen={isFullscreen}
              containerRef={mapContainerRef}
              centerPinMode={centerPinMode}
              onCenterChange={onCenterChange}
              onMoveStateChange={onMoveStateChange}
              onLocateUser={onLocateUser}
              setGpsNotice={setGpsNotice}
              onNavMetrics={handleNavMetrics}
              onGlidePinPhaseChange={setGlidePinPhase}
              mapActionsRef={mapActionsRef}
              expressMapEnhanced={expressMapEnhanced}
              express3D={express3D}
              expressTrafficSignals={expressTrafficSignals}
            />

            <React.Suspense fallback={null}>
            <D3DemandLayer
              hotspots={resolvedHotspots}
              points={resolvedPoints}
              visible={d3Visible}
              audience={demandAudience}
              interactive={!pickMode && !centerPinMode}
              selectedHotspotId={selectedHotspot?.id || null}
              onHotspotHover={setHoveredHotspot}
              onHotspotSelect={(hs) => {
                setSelectedHotspot(hs);
                onHotspotSelect?.(hs);
              }}
            />
            </React.Suspense>

            {!hideMarkers && !centerPinMode && safePickup && glidePinPhase === 'idle' && (
              <AdvancedMarker
                position={{ lat: safePickup.lat, lng: safePickup.lng }}
                title={safePickup.label || 'Pickup Point'}
                zIndex={40}
                onClick={() =>
                  setActiveInfo({
                    title: numberedSequentialMarkers ? 'Stop #1 · Pickup' : 'Pickup Point',
                    subtitle: safePickup.label,
                    lat: safePickup.lat,
                    lng: safePickup.lng,
                  })
                }
              >
                {numberedSequentialMarkers ? (
                  <div className="pr-no-recolor flex flex-col items-center">
                    <div className="w-6 h-6 rounded-full pr-pin-head-pickup border-[1.75px] border-white text-white font-mono text-[10px] font-black flex items-center justify-center shadow-lg tabular-nums">
                      1
                    </div>
                    <div className="w-[2px] h-[16px] bg-gradient-to-b from-emerald-500 via-emerald-700 to-zinc-900 rounded-b-full -mt-px" />
                    <span className="w-[6px] h-[6px] rounded-full bg-emerald-500 border border-white -mt-0.5 shadow-xs" />
                  </div>
                ) : (
                  <div className="pr-no-recolor relative flex flex-col items-center">
                    <div className="relative w-[22px] h-[22px] rounded-full pr-pin-head-pickup border-[1.75px] border-white flex items-center justify-center">
                      <span className="pr-pin-bulb-core w-2 h-2 rounded-full bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]" />
                    </div>
                    <div className="w-[2px] h-[18px] bg-gradient-to-b from-emerald-500 via-emerald-700 to-zinc-900 rounded-b-full -mt-px shadow-sm" />
                    <div className="relative w-0 h-0">
                      <span className="pr-pin-ground-ripple absolute left-0 top-0 w-4 h-4 rounded-full border border-emerald-400/80 bg-emerald-400/20" />
                      <span className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full bg-emerald-500 border-[1.5px] border-white shadow-sm" />
                    </div>
                  </div>
                )}
              </AdvancedMarker>
            )}

            {!hideMarkers && !centerPinMode && safeDropoff && (
              <AdvancedMarker
                position={{ lat: safeDropoff.lat, lng: safeDropoff.lng }}
                title={safeDropoff.label || 'Drop-off Point'}
                zIndex={38}
                onClick={() =>
                  setActiveInfo({
                    title: numberedSequentialMarkers
                      ? `Stop #${safeRouteStops.length + 2} · Drop-off`
                      : 'Drop-off Point',
                    subtitle: safeDropoff.label,
                    lat: safeDropoff.lat,
                    lng: safeDropoff.lng,
                  })
                }
              >
                {numberedSequentialMarkers ? (
                  <div className="pr-no-recolor flex flex-col items-center">
                    <div className="w-6 h-6 rounded-full pr-pin-head-dropoff border-[1.75px] border-white text-white font-mono text-[10px] font-black flex items-center justify-center shadow-lg tabular-nums">
                      {safeRouteStops.length + 2}
                    </div>
                    <div className="w-[2px] h-[16px] bg-gradient-to-b from-rose-500 via-rose-700 to-zinc-900 rounded-b-full -mt-px" />
                    <span className="w-[6px] h-[6px] rounded-full bg-rose-500 border border-white -mt-0.5 shadow-xs" />
                  </div>
                ) : (
                  <div className="pr-no-recolor relative flex flex-col items-center">
                    <div className="relative w-[22px] h-[22px] rounded-full pr-pin-head-dropoff border-[1.75px] border-white flex items-center justify-center">
                      <span className="pr-pin-bulb-core w-2 h-2 rounded-full bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]" />
                    </div>
                    <div className="w-[2px] h-[18px] bg-gradient-to-b from-rose-500 via-rose-700 to-zinc-900 rounded-b-full -mt-px shadow-sm" />
                    <div className="relative w-0 h-0">
                      <span className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full bg-rose-500 border-[1.5px] border-white shadow-sm" />
                    </div>
                  </div>
                )}
              </AdvancedMarker>
            )}

            {!hideMarkers &&
              !centerPinMode &&
              safeRouteStops.map((st, idx) => {
                const num = numberedSequentialMarkers ? idx + 2 : (st.order ?? idx + 1);
                return (
                  <AdvancedMarker
                    key={`stop-${num}-${st.lat}-${st.lng}`}
                    position={{ lat: st.lat, lng: st.lng }}
                    title={st.label || `Stop #${num}`}
                    onClick={() =>
                      setActiveInfo({
                        title: `Stop #${num}${st.eta ? ` · ${st.eta}` : ''}`,
                        subtitle: st.label,
                        lat: st.lat,
                        lng: st.lng,
                      })
                    }
                  >
                    <div className="pr-no-recolor flex flex-col items-center">
                      <div className="w-7 h-7 rounded-full bg-ds-obsidian border-2 border-ds-gold-bright text-ds-gold-bright font-mono text-ds-xs font-black flex items-center justify-center shadow-lg tabular-nums">
                        {num}
                      </div>
                      <div className="w-0.5 h-2 bg-ds-obsidian rounded-b-full -mt-px" />
                    </div>
                  </AdvancedMarker>
                );
              })}

            {safePassengerLive &&
              (fitFocusMode === 'passenger_driver' ||
                !safePickup ||
                Math.hypot(safePassengerLive.lat - safePickup.lat, safePassengerLive.lng - safePickup.lng) > 0.00025) && (
              <AdvancedMarker
                position={{ lat: safePassengerLive.lat, lng: safePassengerLive.lng }}
                title={safePassengerLive.label || 'Your Live GPS'}
                onClick={() =>
                  setActiveInfo({
                    title: safePassengerLive.label || 'Your Live GPS',
                    subtitle: 'Real-time passenger pickup position',
                    lat: safePassengerLive.lat,
                    lng: safePassengerLive.lng,
                  })
                }
              >
                <div className="relative flex items-center justify-center">
                  <span className="absolute w-7 h-7 rounded-full bg-blue-500/30 animate-ping" />
                  <span className="w-3.5 h-3.5 rounded-full bg-blue-600 border-2 border-white shadow-md" />
                </div>
              </AdvancedMarker>
            )}

            {safeLivePartner && isValidGpsCoord(safeLivePartner.lat, safeLivePartner.lng) && (
              <AdvancedMarker
                position={{ lat: safeLivePartner.lat, lng: safeLivePartner.lng }}
                title={safeLivePartner.label || 'PRO RIDER'}
                onClick={() =>
                  setActiveInfo({
                    title: safeLivePartner.label || 'Pro Partner',
                    subtitle: safeLivePartner.vehicle || 'Live verified Pro Partner location',
                    lat: safeLivePartner.lat,
                    lng: safeLivePartner.lng,
                  })
                }
              >
                <div className="flex flex-col items-center pointer-events-auto">
                  <div
                    dangerouslySetInnerHTML={{
                      __html: getTopDownVehicleSvgMarkup(
                        resolveMapVehicleKind(
                          safeLivePartner.vehicleCategoryId,
                          safeLivePartner.vehicle
                        ),
                        { accent: 'gold', sizePx: 28 }
                      ),
                    }}
                  />
                  <span className="mt-0.5 px-1.5 py-0.5 rounded-full bg-ds-obsidian text-ds-gold-bright text-[9.5px] font-extrabold border border-ds-gold whitespace-nowrap shadow-md">
                    {safeLivePartner.label || 'LIVE'}
                  </span>
                </div>
              </AdvancedMarker>
            )}

            {safePartnerMarkers.map((pm) => {
              if (!isValidGpsCoord(pm.lat, pm.lng)) return null;
              const isAdminMap = partnerDisplayMode === 'admin_full';
              const badgeLabel = formatMapPartnerLabel(pm, partnerDisplayMode);
              const kind = resolveMapVehicleKind(pm.vehicleCategoryId, pm.vehicle);
              const headingDeg = resolveMarkerHeadingDeg(String(pm.id || `${pm.lat},${pm.lng}`), pm.heading);
              const shortName = formatShortCaptainName(pm.name);
              const accent =
                pm.dispatchState === 'calling'
                  ? 'calling'
                  : pm.dispatchState === 'viewing'
                  ? 'viewing'
                  : pm.dispatchState === 'offer'
                  ? 'gold'
                  : 'silver';

              return (
                <AdvancedMarker
                  key={pm.id}
                  position={{ lat: pm.lat, lng: pm.lng }}
                  title={isAdminMap ? badgeLabel : shortName}
                  zIndex={
                    pm.dispatchState === 'offer'
                      ? 70
                      : pm.dispatchState === 'calling' || pm.dispatchState === 'viewing'
                      ? 60
                      : pm.isOffline
                      ? 10
                      : 25
                  }
                  onClick={
                    isAdminMap
                      ? () => {
                          setActiveInfo(null);
                          setSelectedPartnerMarker(pm);
                        }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    onClick={
                      isAdminMap
                        ? (e) => {
                            e.stopPropagation();
                            setActiveInfo(null);
                            setSelectedPartnerMarker(pm);
                          }
                        : undefined
                    }
                    className={`flex flex-col items-center pointer-events-auto group focus:outline-none ${
                      isAdminMap ? 'cursor-pointer' : 'cursor-default'
                    } ${pm.isOffline ? 'opacity-75' : ''}`}
                  >
                    {!isAdminMap && pm.dispatchState === 'calling' && (
                      <span className="pr-no-recolor mb-1 px-2 py-0.5 rounded-full bg-emerald-700/95 text-white border border-emerald-300 text-[9.5px] font-extrabold whitespace-nowrap shadow-md inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-ping" />
                        Calling · {shortName}
                      </span>
                    )}
                    {!isAdminMap && pm.dispatchState === 'viewing' && (
                      <span className="pr-no-recolor mb-1 px-2 py-0.5 rounded-full bg-white/95 text-[#0D0D10] border border-amber-400 text-[9.5px] font-extrabold whitespace-nowrap shadow-md inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        Viewing · {shortName}
                      </span>
                    )}
                    {!isAdminMap && pm.dispatchState === 'offer' && (
                      <span className="pr-no-recolor mb-1 px-2 py-0.5 rounded-full bg-[#D8F328] text-[#0D0D10] border border-lime-600 text-[9.5px] font-black whitespace-nowrap shadow-md">
                        {pm.offerAmountPkr ? `Rs ${pm.offerAmountPkr.toLocaleString()} · ` : ''}
                        {shortName}
                      </span>
                    )}

                    <div
                      style={{ transform: `rotate(${headingDeg}deg)` }}
                      className={`transition-transform duration-300 ${
                        pm.isOffline ? 'grayscale opacity-80' : ''
                      } ${
                        isAdminMap ? 'group-hover:scale-110' : ''
                      } ${
                        isAdminMap && selectedPartnerMarker?.id === pm.id ? 'scale-115 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]' : ''
                      }`}
                      dangerouslySetInnerHTML={{
                        __html: getTopDownVehicleSvgMarkup(kind, { accent }),
                      }}
                    />

                    {isAdminMap && (
                      <span
                        className={`mt-0.5 px-1.5 py-0.5 rounded text-ds-3xs font-bold border whitespace-nowrap shadow-md inline-flex items-center gap-1 ${
                          pm.isOffline
                            ? 'bg-zinc-900/90 text-zinc-300 border-zinc-500/70'
                            : 'bg-black/90 text-ds-gold-bright border-ds-gold/60'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            pm.isOffline ? 'bg-zinc-400' : pm.isBusy ? 'bg-amber-400' : 'bg-emerald-400'
                          }`}
                        />
                        {badgeLabel}
                      </span>
                    )}
                  </button>
                </AdvancedMarker>
              );
            })}

            {/* Express Map Mode Only: Pakistani Traffic Signals & Bilingual Pakistani Area Name Badges on Google Maps */}
            {expressMapEnhanced &&
              expressTrafficSignals &&
              PAKISTAN_TRAFFIC_SIGNALS.filter(
                (s) => Math.hypot(s.lat - safeCenter[0], s.lng - safeCenter[1]) < 0.25
              )
                .slice(0, 14)
                .map((sig) => {
                  const sigState = estimateSignalLightState(sig.phaseOffset, expressSignalTick);
                  return (
                    <AdvancedMarker
                      key={sig.id}
                      position={{ lat: sig.lat, lng: sig.lng }}
                      title={`${sig.name} · ${sig.urduName}`}
                      zIndex={32}
                      onClick={() =>
                        setActiveInfo({
                          title: `🚦 ${sig.name}`,
                          subtitle: `${sig.urduName} · ${
                            sigState === 'red' ? 'Red Signal' : sigState === 'amber' ? 'Caution' : 'Smooth Flow'
                          }`,
                          lat: sig.lat,
                          lng: sig.lng,
                        })
                      }
                    >
                      <div className="pr-no-recolor flex flex-col items-center">
                        <div className="bg-[#0D0D10] border border-white/80 rounded-full px-1 py-0.5 flex flex-col gap-0.5 shadow-md">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              sigState === 'red' ? 'bg-red-500' : 'bg-red-500/20'
                            }`}
                          />
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              sigState === 'amber' ? 'bg-amber-400' : 'bg-amber-400/20'
                            }`}
                          />
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              sigState === 'green' ? 'bg-emerald-400' : 'bg-emerald-400/20'
                            }`}
                          />
                        </div>
                      </div>
                    </AdvancedMarker>
                  );
                })}

            {expressMapEnhanced &&
              expressAreaNames &&
              PAKISTAN_EXPRESS_AREA_LABELS.filter(
                (ar) => Math.hypot(ar.lat - safeCenter[0], ar.lng - safeCenter[1]) < 0.25
              )
                .slice(0, 14)
                .map((ar) => {
                  const cleanEn = sanitizePakistanAreaLabel(ar.en);
                  const cleanUr = sanitizePakistanAreaLabel(ar.ur);
                  return (
                    <AdvancedMarker
                      key={ar.id}
                      position={{ lat: ar.lat, lng: ar.lng }}
                      title={`${cleanEn} ${cleanUr}`}
                      zIndex={18}
                    >
                      <div className="pr-no-recolor pointer-events-none rounded-lg bg-[#0D0D10]/82 backdrop-blur-xs border border-[#F4C430]/40 px-1.5 py-0.5 text-[9.5px] font-bold text-white whitespace-nowrap shadow-md">
                        {lang === 'ur' && cleanUr ? (
                          <>
                            <span className="text-[#F4C430] font-extrabold">{cleanUr}</span>
                            <span className="opacity-70 mx-1">·</span>
                            <span>{cleanEn}</span>
                          </>
                        ) : (
                          <>
                            <span>{cleanEn}</span>
                            {cleanUr && (
                              <>
                                <span className="opacity-70 mx-1">·</span>
                                <span className="text-[#F4C430]">{cleanUr}</span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </AdvancedMarker>
                  );
                })}

            {activeInfo && (
              <InfoWindow
                position={{ lat: activeInfo.lat, lng: activeInfo.lng }}
                onCloseClick={() => setActiveInfo(null)}
              >
                <div className="text-xs text-ds-text max-w-[12.5rem]">
                  <p className="font-bold">{activeInfo.title}</p>
                  <p className="text-zinc-600 mt-0.5">{activeInfo.subtitle}</p>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
          </ErrorBoundary>
        )}

        {/* Strictly Stationary Center-Locked Slim Luminous Pin Overlay: stays dead-still at exact center while map rushes up beneath */}
        {hasGoogleKey && !mapAuthError && !centerPinMode && !hideMarkers && glidePinPhase !== 'idle' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
          >
            <div className="relative w-0 h-0">
              <span className="pr-no-recolor pr-pin-ground-ripple absolute left-0 top-0 w-4 h-4 rounded-full border border-emerald-400/80 bg-emerald-400/20" />
              <span className="pr-no-recolor absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full bg-emerald-500 border-[1.5px] border-white shadow-sm" />
              <div className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center">
                <div className="pr-no-recolor relative w-[22px] h-[22px] rounded-full pr-pin-head-pickup border-[1.75px] border-white flex items-center justify-center">
                  <span className="pr-pin-bulb-core w-2 h-2 rounded-full bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.95)]" />
                </div>
                <div className="pr-no-recolor w-[2px] h-[18px] bg-gradient-to-b from-emerald-500 via-emerald-700 to-zinc-900 rounded-b-full -mt-px shadow-sm" />
              </div>
            </div>
          </div>
        )}

        {/* D3 Demand & Surge Layer Control + Live Heat Banner */}
        {hasGoogleKey && !mapAuthError && hasDemandOverlay && !pickMode && !(gpsNotice || routeError) && (
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100%-5.5rem)]">
            <button
              type="button"
              onClick={() => setLayerEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-ds-micro font-bold border shadow-sm transition-colors ${
                d3Visible
                  ? peakHeatScore >= 80
                    ? 'bg-[#991B1B] text-white border-red-400 animate-pulse'
                    : peakHeatScore >= 65
                    ? 'bg-red-600 text-white border-red-400'
                    : 'bg-ds-obsidian text-ds-gold border-ds-obsidian'
                  : 'bg-white/95 text-zinc-700 border-zinc-200 hover:bg-white'
              }`}
            >
              {d3Visible ? <Flame className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
              <span>
                {demandAudience === 'partner' ? 'Heatmap' : 'Surge Zones'}: {d3Visible ? 'Live' : 'Off'}
              </span>
            </button>

            {d3Visible && (
              <div className="hidden sm:inline-flex items-center gap-2.5 rounded-xl bg-white/95 backdrop-blur border border-zinc-200 px-2.5 py-1.5 shadow-sm text-ds-2xs font-semibold text-ds-text">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626] inline-block" />
                  <span className="font-mono">High Red 1.4x+</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#EA580C] inline-block" />
                  <span className="font-mono">Warm 1.2x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A] inline-block" />
                  <span className="font-mono">Normal 1.0x</span>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Selected / Hovered D3 Hotspot Telemetry */}
        {hasGoogleKey && !mapAuthError && d3Visible && inspectedHotspot && !pickMode && (
          <div className="absolute bottom-4 left-3 z-20 max-w-[16.875rem] rounded-xl bg-ds-obsidian/95 text-white border border-red-500/60 px-3.5 py-2.5 shadow-lg text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display font-bold text-ds-gold-bright leading-tight">
                  {inspectedHotspot.areaName}, {inspectedHotspot.city}
                </div>
                <div className="font-mono text-ds-micro text-zinc-200 mt-0.5 tabular-nums">
                  Surge {inspectedHotspot.surgeMultiplier.toFixed(2)}x · Heat {inspectedHotspot.demandScore}/100
                </div>
              </div>
              {selectedHotspot && (
                <button
                  type="button"
                  onClick={() => setSelectedHotspot(null)}
                  aria-label="Close hotspot details"
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-ds-micro text-zinc-300 mt-1.5 leading-snug">
              {demandAudience === 'partner'
                ? `${inspectedHotspot.openRequests} open request(s) · ${inspectedHotspot.activeBookings} active trip(s). Move toward this red zone for faster ride dispatches.`
                : inspectedHotspot.demandLevel === 'high'
                ? `Peak booking demand (${inspectedHotspot.activeBookings} active trips). Fares reflect live demand.`
                : `Moderate-to-normal demand (${inspectedHotspot.activeBookings} active trips). Standard availability.`}
            </p>
          </div>
        )}

        {/* Interactive Selected Captain Detail Card (Strictly Admin Portal) */}
        {selectedPartnerMarker && partnerDisplayMode === 'admin_full' && !pickMode && (() => {
          const cleanPhone = extractRealPhone(selectedPartnerMarker.phone);
          const cleanWhatsapp = extractRealPhone(selectedPartnerMarker.whatsapp) || cleanPhone;
          const waHref = formatWhatsAppUrl(
            cleanWhatsapp,
            `Assalam-o-Alaikum ${selectedPartnerMarker.name || 'Partner'}, PRO RIDER AI Admin team reaching out.`
          );
          const isOffline = Boolean(selectedPartnerMarker.isOffline);
          return (
          <div
            className={`absolute bottom-4 left-3 right-14 sm:right-auto sm:w-[23rem] z-30 rounded-2xl bg-ds-obsidian/96 backdrop-blur-md text-white border p-3.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150 ${
              isOffline ? 'border-zinc-500/80' : 'border-ds-gold-bright/70'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isOffline
                        ? 'bg-zinc-400'
                        : selectedPartnerMarker.isBusy
                        ? 'bg-amber-400'
                        : 'bg-emerald-400 animate-pulse'
                    }`}
                  />
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      isOffline ? 'text-zinc-300' : 'text-ds-gold-bright'
                    }`}
                  >
                    {selectedPartnerMarker.statusLabel ||
                      (isOffline
                        ? 'Offline'
                        : selectedPartnerMarker.isBusy
                        ? 'On Active Trip'
                        : 'Online & Available')}
                  </span>
                  {selectedPartnerMarker.rating ? (
                    <span className="text-[10px] font-bold text-amber-300">
                      ★ {Number(selectedPartnerMarker.rating).toFixed(1)}
                    </span>
                  ) : null}
                </div>
                <p className="font-display text-sm font-extrabold text-white mt-0.5 truncate">
                  {selectedPartnerMarker.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPartnerMarker(null)}
                aria-label="Close driver card"
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-2 space-y-1 text-xs text-zinc-200">
              <p className="font-semibold text-ds-gold-bright truncate">
                {selectedPartnerMarker.vehicle || 'Verified Pro Partner'}
                {selectedPartnerMarker.plate ? ` · ${selectedPartnerMarker.plate}` : ''}
              </p>
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-300">
                <span>{selectedPartnerMarker.city || 'Active Zone'}</span>
                <span className="font-mono text-[10px] text-zinc-400">
                  {selectedPartnerMarker.lat.toFixed(4)}, {selectedPartnerMarker.lng.toFixed(4)}
                </span>
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {cleanPhone ? (
                  <a
                    href={`tel:${cleanPhone}`}
                    className="px-2.5 py-1.5 rounded-lg bg-ds-gold text-ds-text text-[11px] font-extrabold hover:bg-ds-gold-soft transition-colors font-mono"
                  >
                    📞 {cleanPhone}
                  </a>
                ) : null}
                {waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-[#25D366] text-[#052e16] text-[11px] font-extrabold hover:bg-[#22c55e] transition-colors font-mono"
                  >
                    WhatsApp {cleanWhatsapp && cleanWhatsapp !== cleanPhone ? cleanWhatsapp : cleanWhatsapp || ''}
                  </a>
                ) : null}
                {!cleanPhone && !waHref && (
                  <span className="text-[11px] text-zinc-400">
                    Phone / WhatsApp pending verification
                  </span>
                )}
              </div>
              {onInspectPartnerInAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onInspectPartnerInAdmin(selectedPartnerMarker);
                    setSelectedPartnerMarker(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition-colors"
                >
                  Inspect Partner →
                </button>
              )}
            </div>
          </div>
          );
        })()}

        {hasGoogleKey && !mapAuthError && !hideDistanceOverlay && liveRouteTarget && liveRouteTarget !== 'none' && navMetrics && !pickMode && !centerPinMode && (
          <div className="absolute bottom-4 left-3 z-20 inline-flex items-center gap-2 rounded-xl bg-ds-obsidian/95 text-white border border-ds-gold-bright/60 px-3 py-1.5 shadow-lg text-ds-micro font-bold">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                navMetrics.hasTraffic ? 'bg-red-500 animate-pulse' : 'bg-emerald-400'
              }`}
            />
            <span className="font-mono tabular-nums">
              {navMetrics.distanceKm} km · ~{navMetrics.durationMin} min
            </span>
            <span className="text-ds-gold-bright uppercase text-ds-2xs">
              {liveRouteTarget === 'dropoff' ? '→ B' : '→ Pickup'}
            </span>
            {navMetrics.hasTraffic && (
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-ds-3xs font-black uppercase">
                Traffic
              </span>
            )}
          </div>
        )}

        {!hideDistanceOverlay &&
          route &&
          !(liveRouteTarget && liveRouteTarget !== 'none' && navMetrics) &&
          controlsLayout === 'default' &&
          !(d3Visible && inspectedHotspot && !pickMode) && (
            <div className="absolute bottom-4 left-3 z-20 rounded-xl bg-white/95 backdrop-blur border border-ds-obsidian/20 px-3 py-1.5 shadow text-ds-micro font-bold text-ds-text font-mono tabular-nums">
              {route.distanceKm} km · ~{route.durationMin} min
            </div>
          )}

        {Array.isArray(routeSeatsOverlay) &&
          routeSeatsOverlay.length > 0 &&
          !pickMode &&
          !centerPinMode && (
            <div className="pr-no-recolor absolute top-3 right-3 z-20 rounded-xl bg-ds-obsidian/92 backdrop-blur border border-ds-gold/65 px-2.5 py-1.5 shadow-lg flex items-center gap-1.5">
              {routeSeatsOverlay.slice(0, 6).map((s) => {
                const isBooked = s.status === 'booked';
                const isLadies = isBooked && s.gender === 'ladies';
                const isGents = isBooked && s.gender === 'gents';
                return (
                  <span
                    key={s.seat_number}
                    title={`Seat #${s.seat_number}: ${isLadies ? 'Ladies' : isGents ? 'Gents' : 'Available'}`}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-mono text-ds-2xs font-black border ${
                      isLadies
                        ? 'bg-pink-500 border-pink-300 text-white'
                        : isGents
                        ? 'bg-blue-600 border-blue-300 text-white'
                        : 'bg-zinc-900 border-emerald-400/75 text-emerald-300'
                    }`}
                  >
                    <span>#{s.seat_number}</span>
                    <span>{isLadies ? '✓' : isGents ? '✓' : '○'}</span>
                  </span>
                );
              })}
            </div>
          )}

        {pickMode && (
          <div className="pr-no-recolor absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-ds-obsidian text-ds-gold-bright px-4 py-2 rounded-xl text-xs font-bold shadow-lg border border-ds-gold">
            {pickMode === 'stop'
              ? 'Tap anywhere on the map to pin Intermediate Stop'
              : `Tap anywhere on the map to set ${pickMode === 'pickup' ? 'Pickup' : 'Drop-off'} point`}
          </div>
        )}

        {(gpsNotice || routeError) && (
          <div className="absolute top-3 left-3 right-16 z-20 bg-white/95 backdrop-blur border border-amber-300 text-amber-900 px-3 py-2 rounded-xl text-xs font-medium shadow">
            {routeError || gpsNotice}
          </div>
        )}

        {/* Express Map Floating Controls Rail (Strictly ONLY when expressMapEnhanced === true) */}
        {expressMapEnhanced && !pickMode && (
          <div
            role="group"
            aria-label={lang === 'ur' ? 'ایکسپریس میپ ٹولز' : 'Express Map Tools'}
            className={`pr-no-recolor pr-no-3d absolute ${expressRailPositionClass} z-30 flex flex-col gap-1.5`}
          >
            <div className="flex flex-col rounded-2xl bg-[#0D0D10]/92 dark:bg-[#11141E]/95 backdrop-blur-md border border-[#F4C430]/40 shadow-[0_10px_28px_rgba(0,0,0,0.32)] overflow-hidden">
              <button
                type="button"
                onClick={() => selectExpress3DMode('fast3d')}
                aria-pressed={express3DMode === 'fast3d' && mapStyleMode !== 'satellite'}
                title={lang === 'ur' ? 'تیز 3D ایکسپریس میپ (بغیر API)' : 'Fast 3D Express Street Map'}
                className={`w-[3.25rem] py-1.5 px-1 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors cursor-pointer ${
                  express3DMode === 'fast3d' && mapStyleMode !== 'satellite'
                    ? 'bg-[#F4C430] text-[#0D0D10]'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'تیز 3D' : 'Fast 3D'}</span>
              </button>
              <div className="h-px bg-white/12" />
              <button
                type="button"
                onClick={() => selectExpress3DMode('real3d')}
                aria-pressed={express3DMode === 'real3d' && mapStyleMode !== 'satellite'}
                title={lang === 'ur' ? 'اصلی 3D عمارتوں والا میپ (مفت)' : 'Real 3D Extruded Buildings Map'}
                className={`w-[3.25rem] py-1.5 px-1 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors cursor-pointer ${
                  express3DMode === 'real3d' && mapStyleMode !== 'satellite'
                    ? 'bg-gradient-to-b from-[#F5D061] to-[#D4A017] text-[#0D0D10]'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'اصلی 3D' : 'Real 3D'}</span>
              </button>
              <div className="h-px bg-white/12" />
              <button
                type="button"
                onClick={toggleExpressTrafficSignals}
                aria-pressed={expressTrafficSignals}
                title={lang === 'ur' ? 'لائیو ٹریفک اور سگنلز' : 'Live Traffic & Signals'}
                className={`w-[3.25rem] py-1.5 px-1 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors cursor-pointer ${
                  expressTrafficSignals
                    ? 'bg-emerald-500 text-white'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span className="inline-flex items-center gap-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 border border-white/60" />
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 border border-white/60" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 border border-white/60" />
                </span>
                <span>{lang === 'ur' ? 'سگنل' : 'Traffic'}</span>
              </button>
              <div className="h-px bg-white/12" />
              <button
                type="button"
                onClick={toggleExpressAreaNames}
                aria-pressed={expressAreaNames}
                title={lang === 'ur' ? 'پاکستانی علاقوں کے نام' : 'Pakistani Area Names'}
                className={`w-[3.25rem] py-1.5 px-1 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors cursor-pointer ${
                  expressAreaNames
                    ? 'bg-white text-[#0D0D10]'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === 'ur' ? 'علاقے' : 'Areas'}</span>
              </button>
              <div className="h-px bg-white/12" />
              <button
                type="button"
                onClick={toggleMapStyle}
                aria-pressed={mapStyleMode === 'satellite'}
                title={mapStyleMode === 'satellite' ? 'Switch to Street' : 'Switch to Satellite'}
                className={`w-[3.25rem] py-1.5 px-1 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors cursor-pointer ${
                  mapStyleMode === 'satellite'
                    ? 'bg-sky-500 text-white'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                {mapStyleMode === 'satellite' ? (
                  <Satellite className="w-3.5 h-3.5" />
                ) : (
                  <MapIcon className="w-3.5 h-3.5" />
                )}
                <span>{mapStyleMode === 'satellite' ? 'Sat' : 'Street'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Dual Map Switcher (Street Map vs Satellite View) — always directly reachable on interactive maps */}
        {showMapTypeSwitcher && !expressMapEnhanced && controlsLayout !== 'review-zoom' && hideMapControls && (
          <div
            role="group"
            aria-label="Map layer type"
            className={`pr-no-recolor absolute right-3 ${
              Array.isArray(routeSeatsOverlay) && routeSeatsOverlay.length > 0
                ? 'top-14'
                : 'top-1/2 -translate-y-1/2'
            } z-30 flex flex-col rounded-xl bg-white/95 dark:bg-[#141722]/95 backdrop-blur-md border border-black/10 dark:border-white/15 shadow-lg overflow-hidden`}
          >
            <button
              type="button"
              onClick={() => {
                if (mapStyleMode !== 'street') toggleMapStyle();
              }}
              aria-pressed={mapStyleMode === 'street'}
              title="Street Map"
              className={`px-2 py-1.5 inline-flex flex-col items-center gap-0.5 text-[9.5px] font-extrabold transition-colors cursor-pointer ${
                mapStyleMode === 'street'
                  ? 'bg-ds-obsidian text-ds-gold-bright'
                  : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/10'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Street</span>
            </button>
            <div className="h-px bg-black/10 dark:bg-white/10" />
            <button
              type="button"
              onClick={() => {
                if (mapStyleMode !== 'satellite') toggleMapStyle();
              }}
              aria-pressed={mapStyleMode === 'satellite'}
              title="Satellite Map"
              className={`px-2 py-1.5 inline-flex flex-col items-center gap-0.5 text-[9.5px] font-extrabold transition-colors cursor-pointer ${
                mapStyleMode === 'satellite'
                  ? 'bg-ds-obsidian text-ds-gold-bright'
                  : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/10'
              }`}
            >
              <Satellite className="w-3.5 h-3.5" />
              <span>Sat</span>
            </button>
          </div>
        )}

        {/* Map Controls */}
        {!hideMapControls &&
          (controlsLayout === 'side-rail' ? (
            <div className={`absolute ${sideRailClass} z-20 flex flex-col gap-1.5`}>
              <div
                role="group"
                aria-label="Map layer type"
                className="pr-no-recolor flex flex-col rounded-xl bg-white/95 backdrop-blur border border-zinc-200 shadow-lg overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (mapStyleMode !== 'street') toggleMapStyle();
                  }}
                  aria-pressed={mapStyleMode === 'street'}
                  title="Street Map"
                  className={`w-9 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                    mapStyleMode === 'street'
                      ? 'bg-ds-obsidian text-ds-gold-bright'
                      : 'text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Map</span>
                </button>
                <div className="h-px bg-zinc-200" />
                <button
                  type="button"
                  onClick={() => {
                    if (mapStyleMode !== 'satellite') toggleMapStyle();
                  }}
                  aria-pressed={mapStyleMode === 'satellite'}
                  title="Satellite View"
                  className={`w-9 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                    mapStyleMode === 'satellite'
                      ? 'bg-ds-obsidian text-ds-gold-bright'
                      : 'text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  <Satellite className="w-3.5 h-3.5" />
                  <span>Sat</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomIn()}
                aria-label="Zoom in"
                className="w-9 h-9 rounded-full bg-white/95 backdrop-blur border border-zinc-200 shadow-lg flex items-center justify-center text-ds-text hover:bg-white font-bold active:scale-95 transition-transform"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomOut()}
                aria-label="Zoom out"
                className="w-9 h-9 rounded-full bg-white/95 backdrop-blur border border-zinc-200 shadow-lg flex items-center justify-center text-ds-text hover:bg-white font-bold active:scale-95 transition-transform"
              >
                <Minus className="w-4 h-4" />
              </button>
            </div>
          ) : controlsLayout === 'review-zoom' ? (
            <div className="absolute right-2.5 bottom-2.5 z-20 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomIn()}
                aria-label="Zoom in"
                className="w-8 h-8 rounded-lg bg-white/95 border border-[#DDD5C1] shadow-md flex items-center justify-center text-[#0D0D10] hover:bg-white font-bold active:scale-95 transition-transform"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomOut()}
                aria-label="Zoom out"
                className="w-8 h-8 rounded-lg bg-white/95 border border-[#DDD5C1] shadow-md flex items-center justify-center text-[#0D0D10] hover:bg-white font-bold active:scale-95 transition-transform"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : controlsLayout === 'compact-picker' ? (
            <>
              {centerPinMode && (
                <button
                  type="button"
                  onClick={() => mapActionsRef.current?.locateMe()}
                  aria-label="Locate current GPS position"
                  title="Current GPS Location"
                  className="absolute left-3 bottom-3 z-20 w-11 h-11 rounded-full bg-white border border-zinc-200 shadow-lg flex items-center justify-center text-ds-text hover:bg-zinc-50 active:scale-95"
                >
                  <Crosshair className="w-5 h-5" />
                </button>
              )}
              <div
                className={`absolute ${
                  centerPinMode ? 'right-3 bottom-3' : 'left-3 top-3'
                } z-20 flex flex-col gap-1.5`}
              >
                <div
                  role="group"
                  aria-label="Map layer type"
                  className="pr-no-recolor flex flex-col rounded-xl bg-white border border-zinc-200 shadow-md overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (mapStyleMode !== 'street') toggleMapStyle();
                    }}
                    aria-pressed={mapStyleMode === 'street'}
                    title="Street Map"
                    className={`w-10 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                      mapStyleMode === 'street'
                        ? 'bg-ds-obsidian text-ds-gold-bright'
                        : 'text-ds-text hover:bg-zinc-50'
                    }`}
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    <span>Map</span>
                  </button>
                  <div className="h-px bg-zinc-200" />
                  <button
                    type="button"
                    onClick={() => {
                      if (mapStyleMode !== 'satellite') toggleMapStyle();
                    }}
                    aria-pressed={mapStyleMode === 'satellite'}
                    title="Satellite View"
                    className={`w-10 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                      mapStyleMode === 'satellite'
                        ? 'bg-ds-obsidian text-ds-gold-bright'
                        : 'text-ds-text hover:bg-zinc-50'
                    }`}
                  >
                    <Satellite className="w-3.5 h-3.5" />
                    <span>Sat</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => mapActionsRef.current?.zoomIn()}
                  aria-label="Zoom in"
                  className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-md flex items-center justify-center text-ds-text hover:bg-zinc-50 font-bold"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => mapActionsRef.current?.zoomOut()}
                  aria-label="Zoom out"
                  className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-md flex items-center justify-center text-ds-text hover:bg-white font-bold"
                >
                  <Minus className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <div className="absolute right-3 bottom-4 z-20 flex flex-col gap-1.5">
              {hasDemandOverlay && (
                <button
                  type="button"
                  onClick={() => setLayerEnabled((v) => !v)}
                  aria-label="Toggle Live Heatmap"
                  title={d3Visible ? 'Live Red Heatmap Active' : 'Show Live Heatmap'}
                  className={`w-10 h-10 rounded-xl border shadow-md flex items-center justify-center transition-all ${
                    d3Visible
                      ? peakHeatScore >= 80
                        ? 'bg-[#B91C1C] border-red-300 text-white animate-pulse'
                        : peakHeatScore >= 65
                        ? 'bg-red-600 border-red-300 text-white'
                        : 'bg-orange-500 border-orange-300 text-white'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Flame className="w-4 h-4" />
                </button>
              )}
              <div
                role="group"
                aria-label="Map layer type"
                className="pr-no-recolor flex flex-col rounded-xl bg-white border border-zinc-200 shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (mapStyleMode !== 'street') toggleMapStyle();
                  }}
                  aria-pressed={mapStyleMode === 'street'}
                  title="Street Map"
                  className={`w-10 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                    mapStyleMode === 'street'
                      ? 'bg-ds-obsidian text-ds-gold-bright'
                      : 'text-ds-text hover:bg-zinc-50'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Map</span>
                </button>
                <div className="h-px bg-zinc-200" />
                <button
                  type="button"
                  onClick={() => {
                    if (mapStyleMode !== 'satellite') toggleMapStyle();
                  }}
                  aria-pressed={mapStyleMode === 'satellite'}
                  title="Satellite View"
                  className={`w-10 py-1.5 flex flex-col items-center gap-0.5 text-[8.5px] font-extrabold transition-colors ${
                    mapStyleMode === 'satellite'
                      ? 'bg-ds-obsidian text-ds-gold-bright'
                      : 'text-ds-text hover:bg-zinc-50'
                  }`}
                >
                  <Satellite className="w-3.5 h-3.5" />
                  <span>Sat</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomIn()}
                aria-label="Zoom in"
                className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-ds-text hover:bg-zinc-50"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomOut()}
                aria-label="Zoom out"
                className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-ds-text hover:bg-zinc-50"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.locateMe()}
                aria-label="Locate current GPS position"
                title="Current GPS Location"
                className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-ds-gold hover:bg-zinc-50"
              >
                <Crosshair className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                aria-label="Toggle Fullscreen Map"
                title="Full-Screen Map"
                className="w-10 h-10 rounded-xl bg-ds-obsidian border border-ds-obsidian shadow-sm flex items-center justify-center text-white hover:bg-zinc-800"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          ))}
      </div>
    </div>
  );

  return (
    <ErrorBoundary
      fallback={
        <div
          className={`rounded-ds-2xl border border-ds-border bg-ds-surface-alt flex items-center justify-center p-5 text-ds-xs text-ds-text-muted ${heightClass}`}
        >
          Interactive Map view could not initialize cleanly. Pickup and drop-off inputs above remain active.
        </div>
      }
    >
      {isFullscreen && typeof document !== 'undefined' ? createPortal(mapNode, document.body) : mapNode}
    </ErrorBoundary>
  );
};
