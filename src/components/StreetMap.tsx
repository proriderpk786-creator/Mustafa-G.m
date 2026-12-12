import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { CarFront, Crosshair, Flame, Layers, Maximize2, Minimize2, Minus, Plus, X } from 'lucide-react';
import { D3DemandLayer } from './D3DemandLayer';
import { ErrorBoundary } from './ErrorBoundary';
import type { DemandHotspot, DemandMapData, DemandPoint, DriverRouteSeat, MapPoint, RouteResult, ServiceZone } from '../types';
import { isValidGpsCoord } from '../utils/bookingExpiry';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';

export interface RouteStopPin {
  label: string;
  lat: number;
  lng: number;
  eta?: string;
  order?: number;
}

interface PartnerMarker {
  id: string;
  name: string;
  lat: number;
  lng: number;
  vehicle?: string;
  vehicleCategoryId?: string;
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
  liveRouteTarget?: 'pickup' | 'dropoff' | null;
  partnerMarkers?: PartnerMarker[];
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
  controlsLayout?: 'default' | 'compact-picker';
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  heightClass?: string;
  fullBleed?: boolean;
  routeError?: string | null;
  onNavMetrics?: (metrics: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => void;
}

function getHeatTierColor(score: number, openRequests = 0): {
  stroke: string;
  fill: string;
  opacity: number;
  badgeBg: string;
  isHot: boolean;
} {
  if (score >= 82 || openRequests >= 3) {
    return { stroke: '#991B1B', fill: '#DC2626', opacity: 0.34, badgeBg: '#991B1B', isHot: true };
  }
  if (score >= 65 || openRequests >= 1) {
    return { stroke: '#DC2626', fill: '#EF4444', opacity: 0.27, badgeBg: '#DC2626', isHot: true };
  }
  if (score >= 45) {
    return { stroke: '#EA580C', fill: '#F97316', opacity: 0.2, badgeBg: '#C2410C', isHot: false };
  }
  return { stroke: '#16A34A', fill: '#22C55E', opacity: 0.14, badgeBg: '#15803D', isHot: false };
}

function isQuotaError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  const status = (err as any)?.status || (err as any)?.code;
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuota')
  );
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

function getVehicleSvgHtml(kind: VehicleMarkerKind, size = 18): string {
  if (kind === 'bike') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="5.5" cy="17" r="3"/>
      <circle cx="18.5" cy="17" r="3"/>
      <path d="M5.5 17L9 10h4l2 3.5h3.5"/>
      <path d="M12 10l-1.5-3.5H8"/>
      <path d="M15 6.5h2.5L19 10"/>
    </svg>`;
  }
  if (kind === 'rickshaw') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="6" cy="18" r="2.2"/>
      <circle cx="18" cy="18" r="2.2"/>
      <path d="M4 15V9a3 3 0 0 1 3-3h7l3 5v4H4z"/>
      <path d="M11 6v9"/>
      <path d="M17 11h2.5"/>
    </svg>`;
  }
  if (kind === 'coaster') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 16V7a2 2 0 0 1 2-2h13a3 3 0 0 1 3 3v8H3z"/>
      <path d="M3 11h18"/>
      <path d="M7 5v6"/>
      <path d="M12 5v6"/>
      <path d="M16 5v6"/>
      <circle cx="7" cy="17.5" r="2"/>
      <circle cx="17" cy="17.5" r="2"/>
    </svg>`;
  }
  if (kind === 'van') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2 16V8a2 2 0 0 1 2-2h11l4 4v6H2z"/>
      <path d="M10 6v5h9"/>
      <path d="M6 6v5h4"/>
      <circle cx="7" cy="17" r="2"/>
      <circle cx="17" cy="17" r="2"/>
    </svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
    <circle cx="7" cy="17" r="2"/>
    <path d="M9 17h6"/>
    <circle cx="17" cy="17" r="2"/>
  </svg>`;
}

const VehicleGlyph: React.FC<{ kind: VehicleMarkerKind; className?: string }> = ({ kind, className = 'w-4 h-4' }) => {
  if (kind === 'bike') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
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
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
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
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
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
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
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

function spreadCoincidentMarkers(markers: PartnerMarker[]): PartnerMarker[] {
  const placed: Array<{ lat: number; lng: number }> = [];
  return markers.map((pm) => {
    const baseLat = Number(pm.lat);
    const baseLng = Number(pm.lng);
    let collisionCount = 0;
    for (const prev of placed) {
      if (Math.abs(prev.lat - baseLat) < 0.00022 && Math.abs(prev.lng - baseLng) < 0.00022) {
        collisionCount += 1;
      }
    }
    if (collisionCount === 0) {
      placed.push({ lat: baseLat, lng: baseLng });
      return { ...pm, lat: baseLat, lng: baseLng };
    }
    const angle = collisionCount * 2.39996;
    const radius = 0.00028 * Math.ceil(collisionCount / 2);
    const nextLat = baseLat + Math.sin(angle) * radius;
    const nextLng = baseLng + Math.cos(angle) * radius;
    placed.push({ lat: nextLat, lng: nextLng });
    return { ...pm, lat: nextLat, lng: nextLng };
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

function interpolateLineCoords(from: [number, number], to: [number, number], steps = 10): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
  }
  return pts;
}

function buildTrafficSegmentsFromCoords(
  coords: [number, number][],
  speeds: number[] | null | undefined,
  distances: number[] | null | undefined,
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
    const spd = speeds && typeof speeds[i] === 'number' ? speeds[i] : null;
    const dst = distances && typeof distances[i] === 'number' ? distances[i] : null;
    const midLat = (a[0] + b[0]) / 2;
    const midLng = (a[1] + b[1]) / 2;

    const osrmSlow = spd !== null && (dst === null || dst > 15) && spd > 0 && spd < 4.5;
    const nearCongestionZone = congestedZones.some(
      (z) => haversineKmQuick(midLat, midLng, z.lat, z.lng) <= 0.65
    );
    const isCongested = Boolean(osrmSlow || nearCongestionZone);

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
  livePartner?: { lat: number; lng: number; label?: string; vehicleCategoryId?: string; vehicle?: string } | null;
  passengerLive?: { lat: number; lng: number; label?: string } | null;
  fitFocusMode?: 'route' | 'passenger_driver';
  liveRouteTarget?: 'pickup' | 'dropoff' | null;
  zones: ServiceZone[];
  hotspots: DemandHotspot[];
  d3Active: boolean;
  focusTarget?: MapFocusTarget | null;
  isFullscreen: boolean;
  centerPinMode?: boolean;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  setGpsNotice: (msg: string | null) => void;
  onNavMetrics?: (metrics: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => void;
  mapActionsRef: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    locateMe: () => void;
  } | null>;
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
  isFullscreen,
  centerPinMode,
  onCenterChange,
  onMoveStateChange,
  onLocateUser,
  setGpsNotice,
  onNavMetrics,
  mapActionsRef,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const liveNavPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const circlesRef = useRef<google.maps.Circle[]>([]);
  const trafficLayerRef = useRef<any>(null);
  const fallbackPolylineRef = useRef<google.maps.Polyline | null>(null);
  const liveNavFallbackRef = useRef<google.maps.Polyline | null>(null);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onNavMetricsRef = useRef(onNavMetrics);
  const syncedCenterRef = useRef<{ lat: number; lng: number }>({ lat: center[0], lng: center[1] });
  const userGestureActiveRef = useRef(false);
  const programmaticMoveUntilRef = useRef<number>(0);
  onRouteComputedRef.current = onRouteComputed;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onNavMetricsRef.current = onNavMetrics;

  useEffect(() => {
    if (!map || !mapsLib || !(mapsLib as any).TrafficLayer) return;
    const showTraffic = Boolean(liveRouteTarget || fitFocusMode === 'passenger_driver');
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
  }, [map, mapsLib, liveRouteTarget, fitFocusMode]);

  useEffect(() => {
    if (!map || !centerPinMode) return;
    const gEvent = (window as any).google?.maps?.event;
    if (!gEvent) return;
    const dragStartL = gEvent.addListener(map, 'dragstart', () => {
      userGestureActiveRef.current = true;
      onMoveStateChangeRef.current?.(true);
    });
    const idleL = gEvent.addListener(map, 'idle', () => {
      onMoveStateChangeRef.current?.(false);
      const c = map.getCenter();
      if (!c) return;
      const lat = c.lat();
      const lng = c.lng();
      const prev = syncedCenterRef.current;
      const isProgrammatic = Date.now() < programmaticMoveUntilRef.current;
      const moved = Math.abs(lat - prev.lat) > 0.00025 || Math.abs(lng - prev.lng) > 0.00025;
      if (userGestureActiveRef.current || (!isProgrammatic && moved)) {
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

  useEffect(() => {
    if (!map || !centerPinMode) return;
    const targetLat = center[0];
    const targetLng = center[1];
    const prev = syncedCenterRef.current;
    const current = map.getCenter();
    const matchesSynced =
      Math.abs(prev.lat - targetLat) < 0.00005 && Math.abs(prev.lng - targetLng) < 0.00005;
    const matchesMap =
      current &&
      Math.abs(current.lat() - targetLat) < 0.00005 &&
      Math.abs(current.lng() - targetLng) < 0.00005;
    if (matchesSynced || matchesMap) return;
    userGestureActiveRef.current = false;
    programmaticMoveUntilRef.current = Date.now() + 900;
    syncedCenterRef.current = { lat: targetLat, lng: targetLng };
    map.panTo({ lat: targetLat, lng: targetLng });
    if ((map.getZoom() ?? 12) < 15) {
      map.setZoom(15);
    }
  }, [map, center[0], center[1], centerPinMode]);

  useEffect(() => {
    mapActionsRef.current = {
      zoomIn: () => {
        if (!map) return;
        programmaticMoveUntilRef.current = Date.now() + 500;
        map.setZoom((map.getZoom() ?? 12) + 1);
      },
      zoomOut: () => {
        if (!map) return;
        programmaticMoveUntilRef.current = Date.now() + 500;
        map.setZoom(Math.max(3, (map.getZoom() ?? 12) - 1));
      },
      locateMe: () => {
        setGpsNotice(null);
        if (!navigator.geolocation) {
          setGpsNotice('GPS geolocation is not supported by this browser.');
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude } = pos.coords;
            userGestureActiveRef.current = false;
            programmaticMoveUntilRef.current = Date.now() + 900;
            syncedCenterRef.current = { lat: latitude, lng: longitude };
            map?.panTo({ lat: latitude, lng: longitude });
            map?.setZoom(15);
            onLocateUser?.(latitude, longitude);
          },
          (err) => {
            setGpsNotice(
              err.code === err.PERMISSION_DENIED
                ? 'Location permission denied. Enable GPS access or search address manually.'
                : 'Unable to determine current GPS coordinates.'
            );
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      },
    };
  }, [map, onLocateUser, setGpsNotice, mapActionsRef]);

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    if (focusTarget.zoom) {
      map.setZoom(focusTarget.zoom);
    }
  }, [map, focusTarget?.ts]);

  useEffect(() => {
    const gEvent = (window as any).google?.maps?.event;
    if (!map || !gEvent) return;
    const timer = setTimeout(() => {
      gEvent.trigger(map, 'resize');
    }, 120);
    return () => clearTimeout(timer);
  }, [map, isFullscreen]);

  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map || !mapsLib || d3Active) return;

    for (const z of zones) {
      const color = z.demand_level === 'high' ? '#DC2626' : z.demand_level === 'medium' ? '#D4A017' : '#16A34A';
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

  useEffect(() => {
    if (!map) return;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
    liveNavPolylinesRef.current = [];
    if (fallbackPolylineRef.current) {
      fallbackPolylineRef.current.setMap(null);
      fallbackPolylineRef.current = null;
    }
    if (liveNavFallbackRef.current) {
      liveNavFallbackRef.current.setMap(null);
      liveNavFallbackRef.current = null;
    }

    if (centerPinMode) {
      return;
    }

    const activeNavTarget =
      liveRouteTarget === 'dropoff' && dropoff
        ? { lat: dropoff.lat, lng: dropoff.lng }
        : liveRouteTarget === 'pickup' && pickup
        ? { lat: pickup.lat, lng: pickup.lng }
        : null;

    let cancelled = false;

    const fitWithLivePartner = (extraCoords?: Array<[number, number]>, routeViewport?: any) => {
      const BoundsCtor = coreLib?.LatLngBounds || (window as any).google?.maps?.LatLngBounds;
      if (BoundsCtor) {
        const bounds = new BoundsCtor();
        let hasBoundsPts = false;
        const extendPt = (pt: { lat: number; lng: number }) => {
          bounds.extend(pt);
          hasBoundsPts = true;
        };

        if (activeNavTarget && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
          extendPt({ lat: livePartner.lat, lng: livePartner.lng });
          extendPt(activeNavTarget);
          if (liveRouteTarget === 'pickup' && passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
            extendPt({ lat: passengerLive.lat, lng: passengerLive.lng });
          }
        } else if (fitFocusMode === 'passenger_driver' && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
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
          if (Array.isArray(routeStops)) {
            routeStops.forEach((st) => {
              if (isValidGpsCoord(st.lat, st.lng)) extendPt({ lat: st.lat, lng: st.lng });
            });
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
        if (hasBoundsPts) {
          map.fitBounds(bounds, 64);
          const gEvent = (window as any).google?.maps?.event;
          if (gEvent?.addListenerOnce) {
            gEvent.addListenerOnce(map, 'bounds_changed', () => {
              if ((map.getZoom() ?? 15) > 16) {
                map.setZoom(16);
              }
            });
          }
        }
      } else if (routeViewport) {
        map.fitBounds(routeViewport, 56);
      }
    };

    const drawTrafficColoredNavCoords = (
      coords: [number, number][],
      speedIntervals?: Array<{ startPolylinePointIndex?: number; endPolylinePointIndex?: number; speed?: string }>,
      speeds?: number[] | null,
      distances?: number[] | null,
      explicitDistanceKm?: number,
      explicitDurationMin?: number
    ) => {
      if (!mapsLib || coords.length < 2) return;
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
          const segLine = new mapsLib.Polyline({
            path: slice.map(([lat, lng]) => ({ lat, lng })),
            strokeColor: congested ? '#DC2626' : '#111827',
            strokeWeight: congested ? 6 : 5.5,
            strokeOpacity: 0.98,
            zIndex: congested ? 28 : 25,
            map,
          });
          created.push(segLine);
        }
      } else {
        const segs = buildTrafficSegmentsFromCoords(coords, speeds, distances, hotspots);
        for (const seg of segs) {
          if (seg.congested) hasTraffic = true;
          const segLine = new mapsLib.Polyline({
            path: seg.coords.map(([lat, lng]) => ({ lat, lng })),
            strokeColor: seg.congested ? '#DC2626' : '#111827',
            strokeWeight: seg.congested ? 6 : 5.5,
            strokeOpacity: 0.98,
            zIndex: seg.congested ? 28 : 25,
            map,
          });
          created.push(segLine);
        }
      }
      liveNavPolylinesRef.current = created;
      if (activeNavTarget && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
        const km =
          typeof explicitDistanceKm === 'number' && explicitDistanceKm > 0
            ? explicitDistanceKm
            : Number(haversineKmQuick(livePartner.lat, livePartner.lng, activeNavTarget.lat, activeNavTarget.lng).toFixed(2));
        const mins =
          typeof explicitDurationMin === 'number' && explicitDurationMin > 0
            ? explicitDurationMin
            : Math.max(1, Math.round((km / 30) * 60));
        onNavMetricsRef.current?.({ distanceKm: km, durationMin: mins, hasTraffic });
      }
      fitWithLivePartner();
    };

    const drawDirectNavFallback = () => {
      if (!activeNavTarget || !livePartner || !isValidGpsCoord(livePartner.lat, livePartner.lng) || !mapsLib) {
        return;
      }
      const pts = interpolateLineCoords([livePartner.lat, livePartner.lng], [activeNavTarget.lat, activeNavTarget.lng], 10);
      drawTrafficColoredNavCoords(pts);
    };

    const fetchServerRoadNavRoute = () => {
      if (!activeNavTarget || !livePartner || !isValidGpsCoord(livePartner.lat, livePartner.lng)) {
        return;
      }
      const apiUrl = `/api/map/route?fromLat=${livePartner.lat}&fromLng=${livePartner.lng}&toLat=${activeNavTarget.lat}&toLng=${activeNavTarget.lng}`;
      fetch(apiUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (cancelled) return;
          if (Array.isArray(json?.coordinates) && json.coordinates.length >= 2) {
            drawTrafficColoredNavCoords(
              json.coordinates,
              undefined,
              json.speeds,
              json.distances,
              Number(json.distanceKm || 0),
              Number(json.durationMin || 0)
            );
            return;
          }
          return fetch(
            `https://router.project-osrm.org/route/v1/driving/${livePartner.lng},${livePartner.lat};${activeNavTarget.lng},${activeNavTarget.lat}?overview=full&geometries=geojson&annotations=speed,distance`
          )
            .then((r2) => (r2.ok ? r2.json() : null))
            .then((osrmJson) => {
              if (cancelled) return;
              const primary = osrmJson?.routes?.[0];
              const coords = primary?.geometry?.coordinates;
              if (Array.isArray(coords) && coords.length >= 2) {
                const ann = primary?.legs?.[0]?.annotation;
                drawTrafficColoredNavCoords(
                  coords.map((c: [number, number]) => [Number(c[1]), Number(c[0])]),
                  undefined,
                  ann?.speed,
                  ann?.distance,
                  primary.distance ? Number((primary.distance / 1000).toFixed(2)) : undefined,
                  primary.duration ? Math.max(1, Math.round(primary.duration / 60)) : undefined
                );
              } else {
                drawDirectNavFallback();
              }
            });
        })
        .catch(() => {
          if (!cancelled) drawDirectNavFallback();
        });
    };

    if (activeNavTarget && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
      if (routesLib && (routesLib as any).Route) {
        const navReqWithTraffic = {
          origin: { lat: livePartner.lat, lng: livePartner.lng },
          destination: activeNavTarget,
          travelMode: 'DRIVING',
          routingPreference: 'TRAFFIC_AWARE',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'travelAdvisory.speedReadingIntervals'],
        };
        const navReqBasic = {
          origin: { lat: livePartner.lat, lng: livePartner.lng },
          destination: activeNavTarget,
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        };
        const applyNavRoute = (navPrimary: any) => {
          const navPolys = navPrimary.createPolylines() as google.maps.Polyline[];
          const pts: [number, number][] = [];
          for (const poly of navPolys) {
            const arr = poly.getPath()?.getArray?.() || [];
            for (const p of arr) pts.push([p.lat(), p.lng()]);
          }
          const intervals = navPrimary.travelAdvisory?.speedReadingIntervals;
          const gDistKm = navPrimary.distanceMeters ? Number((Number(navPrimary.distanceMeters) / 1000).toFixed(2)) : undefined;
          const gDurMin = navPrimary.durationMillis ? Math.max(1, Math.round(Number(navPrimary.durationMillis) / 60000)) : undefined;
          if (pts.length >= 2) {
            drawTrafficColoredNavCoords(pts, intervals, null, null, gDistKm, gDurMin);
            return;
          }
          navPolys.forEach((polyline) => {
            polyline.setOptions({
              strokeColor: '#111827',
              strokeWeight: 6,
              strokeOpacity: 0.98,
              zIndex: 25,
            });
            polyline.setMap(map);
          });
          liveNavPolylinesRef.current = navPolys;
          if (gDistKm && gDurMin) {
            onNavMetricsRef.current?.({ distanceKm: gDistKm, durationMin: gDurMin, hasTraffic: false });
          }
          fitWithLivePartner();
        };

        ((routesLib as any).Route.computeRoutes(navReqWithTraffic) as Promise<{ routes?: any[] }>)
          .then((res) => {
            if (cancelled) return;
            const navPrimary = res?.routes?.[0];
            if (!navPrimary) {
              fetchServerRoadNavRoute();
              return;
            }
            applyNavRoute(navPrimary);
          })
          .catch(() =>
            ((routesLib as any).Route.computeRoutes(navReqBasic) as Promise<{ routes?: any[] }>)
              .then((res2) => {
                if (cancelled) return;
                const navPrimary = res2?.routes?.[0];
                if (!navPrimary) {
                  fetchServerRoadNavRoute();
                  return;
                }
                applyNavRoute(navPrimary);
              })
              .catch(() => {
                if (!cancelled) fetchServerRoadNavRoute();
              })
          );
      } else {
        fetchServerRoadNavRoute();
      }
    } else {
      onNavMetricsRef.current?.(null);
    }

    if (!pickup || !dropoff) {
      if (!activeNavTarget) {
        const BoundsCtor = coreLib?.LatLngBounds || (window as any).google?.maps?.LatLngBounds;
        if (pickup && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng) && BoundsCtor) {
          const bounds = new BoundsCtor();
          bounds.extend({ lat: pickup.lat, lng: pickup.lng });
          bounds.extend({ lat: livePartner.lat, lng: livePartner.lng });
          map.fitBounds(bounds, 64);
        } else if (pickup && !dropoff) {
          map.panTo({ lat: pickup.lat, lng: pickup.lng });
          map.setZoom(14);
        } else if (dropoff && !pickup) {
          map.panTo({ lat: dropoff.lat, lng: dropoff.lng });
          map.setZoom(14);
        } else if (livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
          map.panTo({ lat: livePartner.lat, lng: livePartner.lng });
          map.setZoom(15);
        }
      }
      return () => {
        cancelled = true;
        liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
        liveNavPolylinesRef.current = [];
        if (liveNavFallbackRef.current) {
          liveNavFallbackRef.current.setMap(null);
          liveNavFallbackRef.current = null;
        }
      };
    }

    const drawFallbackRoute = () => {
      if (!mapsLib || !route || route.coordinates.length < 2) {
        fitWithLivePartner();
        return;
      }
      const line = new mapsLib.Polyline({
        path: route.coordinates.map(([lat, lng]) => ({ lat, lng })),
        strokeColor: activeNavTarget ? '#9CA3AF' : '#1E40AF',
        strokeWeight: activeNavTarget ? 4 : 5,
        strokeOpacity: activeNavTarget ? 0.65 : 0.9,
        map,
      });
      fallbackPolylineRef.current = line;
      fitWithLivePartner(route.coordinates);
    };

    if (!routesLib || !(routesLib as any).Route) {
      drawFallbackRoute();
      return () => {
        cancelled = true;
      };
    }

    const validIntermediates = (routeStops || [])
      .filter((s) => isValidGpsCoord(s.lat, s.lng))
      .slice(0, 8)
      .map((s) => ({ location: { lat: s.lat, lng: s.lng } }));

    const request: any = {
      origin: { lat: pickup.lat, lng: pickup.lng },
      destination: { lat: dropoff.lat, lng: dropoff.lng },
      ...(validIntermediates.length > 0 ? { intermediates: validIntermediates } : {}),
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    ((routesLib as any).Route.computeRoutes(request) as Promise<{ routes?: any[] }>)
      .then((res) => {
        if (cancelled) return;
        const primaryRoute = res?.routes?.[0];
        if (!primaryRoute) {
          drawFallbackRoute();
          return;
        }
        const createdPolylines = primaryRoute.createPolylines() as google.maps.Polyline[];
        createdPolylines.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: activeNavTarget ? '#64748B' : '#1E40AF',
            strokeWeight: activeNavTarget ? 4 : 5,
            strokeOpacity: activeNavTarget ? 0.55 : 0.92,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = createdPolylines;

        const pathCoords: [number, number][] = [];
        for (const poly of createdPolylines) {
          const pts = poly.getPath().getArray();
          for (const pt of pts) {
            pathCoords.push([pt.lat(), pt.lng()]);
          }
        }
        fitWithLivePartner(pathCoords, primaryRoute.viewport);
        const distMeters = Number(primaryRoute.distanceMeters || 0);
        const durMillis = Number(primaryRoute.durationMillis || 0);
        if (distMeters > 0 && onRouteComputedRef.current) {
          onRouteComputedRef.current({
            distanceKm: Number((distMeters / 1000).toFixed(2)),
            durationMin: Math.max(1, Math.round(durMillis / 60000)),
            coordinates: pathCoords.length > 1 ? pathCoords : [
              [pickup.lat, pickup.lng],
              [dropoff.lat, dropoff.lng],
            ],
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        drawFallbackRoute();
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      liveNavPolylinesRef.current.forEach((p) => p.setMap(null));
      liveNavPolylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
      if (liveNavFallbackRef.current) {
        liveNavFallbackRef.current.setMap(null);
        liveNavFallbackRef.current = null;
      }
    };
  }, [
    map,
    routesLib,
    mapsLib,
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    livePartner?.lat,
    livePartner?.lng,
    passengerLive?.lat,
    passengerLive?.lng,
    fitFocusMode,
    liveRouteTarget,
    hotspots,
    routeStops,
  ]);

  return null;
};

// Leaflet interactive street map canvas when Google Maps key is omitted or quota limited
const LeafletFallbackMap: React.FC<{
  center: [number, number];
  zoom: number;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: RouteStopPin[];
  route?: RouteResult | null;
  livePartner?: { lat: number; lng: number; label?: string; vehicleCategoryId?: string; vehicle?: string } | null;
  passengerLive?: { lat: number; lng: number; label?: string } | null;
  fitFocusMode?: 'route' | 'passenger_driver';
  liveRouteTarget?: 'pickup' | 'dropoff' | null;
  partnerMarkers: PartnerMarker[];
  hotspots: DemandHotspot[];
  demandPoints: DemandPoint[];
  demandAudience: 'partner' | 'passenger';
  showHotspots: boolean;
  onSelectHotspot?: (hotspot: DemandHotspot) => void;
  pickMode?: 'pickup' | 'dropoff' | 'stop' | null;
  centerPinMode?: boolean;
  hideMarkers?: boolean;
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  isFullscreen: boolean;
  focusTarget?: MapFocusTarget | null;
  onLocateUser?: (lat: number, lng: number) => void;
  setGpsNotice: (msg: string | null) => void;
  onNavMetrics?: (metrics: { distanceKm: number; durationMin: number; hasTraffic: boolean } | null) => void;
  mapActionsRef: React.MutableRefObject<{ zoomIn: () => void; zoomOut: () => void; locateMe: () => void } | null>;
}> = ({
  center,
  zoom,
  pickup,
  dropoff,
  routeStops = [],
  route,
  livePartner,
  passengerLive,
  fitFocusMode = 'route',
  liveRouteTarget = null,
  partnerMarkers,
  hotspots,
  demandPoints,
  demandAudience,
  showHotspots,
  onSelectHotspot,
  pickMode,
  centerPinMode,
  hideMarkers,
  onMapPick,
  onCenterChange,
  onMoveStateChange,
  isFullscreen,
  focusTarget,
  onLocateUser,
  setGpsNotice,
  onNavMetrics,
  mapActionsRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [liveNavData, setLiveNavData] = useState<{
    coords: [number, number][];
    speeds: number[] | null;
    distances: number[] | null;
    distanceKm?: number;
    durationMin?: number;
  } | null>(null);
  const lastLiveNavOriginRef = useRef<{ lat: number; lng: number; target: string } | null>(null);
  const onMapPickRef = useRef(onMapPick);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onLocateUserRef = useRef(onLocateUser);
  const onNavMetricsRef = useRef(onNavMetrics);
  const pickModeRef = useRef(pickMode);
  const centerPinModeRef = useRef(centerPinMode);
  const syncedCenterRef = useRef<{ lat: number; lng: number }>({ lat: center[0], lng: center[1] });
  const userGestureActiveRef = useRef(false);
  const programmaticMoveUntilRef = useRef<number>(0);

  onMapPickRef.current = onMapPick;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onLocateUserRef.current = onLocateUser;
  onNavMetricsRef.current = onNavMetrics;
  pickModeRef.current = pickMode;
  centerPinModeRef.current = centerPinMode;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initCenter: [number, number] = centerPinModeRef.current ? center : pickup ? [pickup.lat, pickup.lng] : center;
    syncedCenterRef.current = { lat: initCenter[0], lng: initCenter[1] };
    const map = L.map(containerRef.current, {
      center: initCenter,
      zoom,
      zoomControl: false,
      dragging: true,
    });
    // Crisp Google Street Map tiles matching clean Pakistan sector/road view, with Carto Voyager fallback
    const googleTiles = L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      attribution: 'Map data &copy; Google',
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
    }).addTo(map);

    let switchedFallback = false;
    googleTiles.on('tileerror', () => {
      if (switchedFallback || !mapRef.current) return;
      switchedFallback = true;
      map.removeLayer(googleTiles);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 19,
      }).addTo(map);
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('dragstart', () => {
      userGestureActiveRef.current = true;
      onMoveStateChangeRef.current?.(true);
    });

    map.on('movestart', () => {
      if (centerPinModeRef.current) {
        onMoveStateChangeRef.current?.(true);
      }
    });

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (centerPinModeRef.current) {
        userGestureActiveRef.current = false;
        syncedCenterRef.current = { lat: ev.latlng.lat, lng: ev.latlng.lng };
        onCenterChangeRef.current?.(ev.latlng.lat, ev.latlng.lng);
        map.panTo([ev.latlng.lat, ev.latlng.lng], { animate: true });
        return;
      }
      if (pickModeRef.current && onMapPickRef.current) {
        onMapPickRef.current(ev.latlng.lat, ev.latlng.lng);
      }
    });

    map.on('moveend', () => {
      onMoveStateChangeRef.current?.(false);
      if (centerPinModeRef.current && onCenterChangeRef.current) {
        const c = map.getCenter();
        const prev = syncedCenterRef.current;
        const isProgrammatic = Date.now() < programmaticMoveUntilRef.current;
        const moved = Math.abs(c.lat - prev.lat) > 0.00025 || Math.abs(c.lng - prev.lng) > 0.00025;
        if (userGestureActiveRef.current || (!isProgrammatic && moved)) {
          userGestureActiveRef.current = false;
          syncedCenterRef.current = { lat: c.lat, lng: c.lng };
          onCenterChangeRef.current(c.lat, c.lng);
        } else {
          userGestureActiveRef.current = false;
        }
      }
    });

    mapActionsRef.current = {
      zoomIn: () => {
        programmaticMoveUntilRef.current = Date.now() + 500;
        map.zoomIn();
      },
      zoomOut: () => {
        programmaticMoveUntilRef.current = Date.now() + 500;
        map.zoomOut();
      },
      locateMe: () => {
        setGpsNotice(null);
        if (!navigator.geolocation) {
          setGpsNotice('GPS geolocation is not supported by this browser.');
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude } = pos.coords;
            userGestureActiveRef.current = false;
            programmaticMoveUntilRef.current = Date.now() + 900;
            syncedCenterRef.current = { lat: latitude, lng: longitude };
            map.flyTo([latitude, longitude], 16, { duration: 0.5 });
            if (onLocateUserRef.current) {
              onLocateUserRef.current(latitude, longitude);
            } else if (centerPinModeRef.current) {
              onCenterChangeRef.current?.(latitude, longitude);
            }
          },
          () => setGpsNotice('Location permission denied or GPS unavailable.'),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      },
    };

    // Ensure Leaflet immediately measures container dimensions accurately (prevents blank canvas in flex layouts)
    const initTimer = setTimeout(() => {
      programmaticMoveUntilRef.current = Date.now() + 400;
      map.invalidateSize();
    }, 60);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        programmaticMoveUntilRef.current = Date.now() + 400;
        map.invalidateSize();
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      clearTimeout(initTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t1 = setTimeout(() => map.invalidateSize({ pan: false }), 40);
    const t2 = setTimeout(() => map.invalidateSize({ pan: false }), 180);
    const t3 = setTimeout(() => map.invalidateSize({ pan: false }), 380);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [isFullscreen]);

  // Smoothly pan/fly map ONLY when center changes externally (e.g., Search result or GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !centerPinMode) return;
    const targetLat = center[0];
    const targetLng = center[1];
    const prev = syncedCenterRef.current;
    const currentCenter = map.getCenter();
    const matchesSynced =
      Math.abs(prev.lat - targetLat) < 0.00005 &&
      Math.abs(prev.lng - targetLng) < 0.00005;
    const matchesMap =
      Math.abs(currentCenter.lat - targetLat) < 0.00005 &&
      Math.abs(currentCenter.lng - targetLng) < 0.00005;
    if (matchesSynced || matchesMap) {
      return;
    }
    userGestureActiveRef.current = false;
    programmaticMoveUntilRef.current = Date.now() + 900;
    syncedCenterRef.current = { lat: targetLat, lng: targetLng };
    const dist = Math.hypot(currentCenter.lat - targetLat, currentCenter.lng - targetLng);
    if (dist > 0.02 || map.getZoom() < 14) {
      map.flyTo([targetLat, targetLng], Math.max(map.getZoom(), 15), { duration: 0.45 });
    } else {
      map.panTo([targetLat, targetLng], { animate: true });
    }
  }, [center[0], center[1], centerPinMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.setView([focusTarget.lat, focusTarget.lng], focusTarget.zoom || 13);
  }, [focusTarget?.ts]);

  useEffect(() => {
    const navTarget =
      liveRouteTarget === 'dropoff' && dropoff
        ? dropoff
        : liveRouteTarget === 'pickup' && pickup
        ? pickup
        : null;
    if (!liveRouteTarget || !navTarget || !livePartner || !isValidGpsCoord(livePartner.lat, livePartner.lng) || centerPinMode) {
      setLiveNavData(null);
      lastLiveNavOriginRef.current = null;
      onNavMetricsRef.current?.(null);
      return;
    }
    const targetKey = `${liveRouteTarget}:${navTarget.lat.toFixed(4)},${navTarget.lng.toFixed(4)}`;
    const prev = lastLiveNavOriginRef.current;
    if (
      prev &&
      prev.target === targetKey &&
      Math.abs(prev.lat - livePartner.lat) < 0.00045 &&
      Math.abs(prev.lng - livePartner.lng) < 0.00045
    ) {
      return;
    }
    lastLiveNavOriginRef.current = { lat: livePartner.lat, lng: livePartner.lng, target: targetKey };
    let cancelled = false;
    const directFallback = interpolateLineCoords(
      [livePartner.lat, livePartner.lng],
      [navTarget.lat, navTarget.lng],
      10
    );
    const directKm = Number(haversineKmQuick(livePartner.lat, livePartner.lng, navTarget.lat, navTarget.lng).toFixed(2));
    const directMin = Math.max(1, Math.round((directKm / 30) * 60));

    fetch(
      `/api/map/route?fromLat=${livePartner.lat}&fromLng=${livePartner.lng}&toLat=${navTarget.lat}&toLng=${navTarget.lng}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((apiJson) => {
        if (cancelled) return;
        if (Array.isArray(apiJson?.coordinates) && apiJson.coordinates.length >= 2) {
          setLiveNavData({
            coords: apiJson.coordinates,
            speeds: Array.isArray(apiJson.speeds) ? apiJson.speeds : null,
            distances: Array.isArray(apiJson.distances) ? apiJson.distances : null,
            distanceKm: Number(apiJson.distanceKm || directKm),
            durationMin: Number(apiJson.durationMin || directMin),
          });
          return;
        }
        return fetch(
          `https://router.project-osrm.org/route/v1/driving/${livePartner.lng},${livePartner.lat};${navTarget.lng},${navTarget.lat}?overview=full&geometries=geojson&annotations=speed,distance`
        )
          .then((r2) => (r2.ok ? r2.json() : null))
          .then((json) => {
            if (cancelled) return;
            const primary = json?.routes?.[0];
            const coords = primary?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
              const ann = primary?.legs?.[0]?.annotation;
              setLiveNavData({
                coords: coords.map((c: [number, number]) => [Number(c[1]), Number(c[0])]),
                speeds: Array.isArray(ann?.speed) ? ann.speed : null,
                distances: Array.isArray(ann?.distance) ? ann.distance : null,
                distanceKm: primary.distance ? Number((primary.distance / 1000).toFixed(2)) : directKm,
                durationMin: primary.duration ? Math.max(1, Math.round(primary.duration / 60)) : directMin,
              });
            } else {
              setLiveNavData({
                coords: directFallback,
                speeds: null,
                distances: null,
                distanceKm: directKm,
                durationMin: directMin,
              });
            }
          });
      })
      .catch(() => {
        if (!cancelled) {
          setLiveNavData({
            coords: directFallback,
            speeds: null,
            distances: null,
            distanceKm: directKm,
            durationMin: directMin,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    liveRouteTarget,
    livePartner?.lat,
    livePartner?.lng,
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    centerPinMode,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (showHotspots && !centerPinMode) {
      hotspots.forEach((hs) => {
        const tier = getHeatTierColor(hs.demandScore, hs.openRequests);
        const radiusM = Math.max(1200, hs.radiusKm * 320);

        L.circle([hs.lat, hs.lng], {
          radius: radiusM * 1.35,
          color: tier.stroke,
          weight: 0.8,
          opacity: 0.35,
          fillColor: tier.fill,
          fillOpacity: tier.opacity * 0.45,
        }).addTo(group);

        const coreCircle = L.circle([hs.lat, hs.lng], {
          radius: radiusM * 0.78,
          color: tier.stroke,
          weight: tier.isHot ? 2 : 1.4,
          dashArray: tier.isHot ? undefined : '5 4',
          fillColor: tier.fill,
          fillOpacity: tier.opacity,
        }).addTo(group);
        coreCircle.on('click', () => onSelectHotspot?.(hs));

        const label =
          demandAudience === 'partner' && hs.openRequests > 0
            ? `${hs.surgeMultiplier.toFixed(1)}x · ${hs.openRequests} req`
            : `${hs.surgeMultiplier.toFixed(1)}x · ${hs.areaName.split('/')[0].trim().slice(0, 13)}`;
        const badgeIcon = L.divIcon({
          className: 'pr-heat-badge',
          html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:8px;background:${tier.badgeBg};color:#FFFFFF;border:1.5px solid #FFFFFF;font-size:10px;font-weight:800;font-family:ui-monospace,monospace;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.3);">${label}</div>`,
          iconSize: [110, 22],
          iconAnchor: [55, 11],
        });
        L.marker([hs.lat, hs.lng], { icon: badgeIcon })
          .on('click', () => onSelectHotspot?.(hs))
          .addTo(group);
      });

      demandPoints
        .filter((pt) => pt.isLiveBooking)
        .forEach((pt) => {
          L.circleMarker([pt.lat, pt.lng], {
            radius: 6,
            color: '#FFFFFF',
            weight: 2,
            fillColor: '#DC2626',
            fillOpacity: 0.95,
          })
            .bindPopup(`<b>Live Demand:</b> ${pt.areaName}`)
            .addTo(group);
        });
    }

    if (hideMarkers) {
      return;
    }

    const boundsPts: [number, number][] = [];

    const activeNavTarget =
      liveRouteTarget === 'dropoff' && dropoff
        ? dropoff
        : liveRouteTarget === 'pickup' && pickup
        ? pickup
        : null;

    if (route && route.coordinates.length >= 2) {
      L.polyline(route.coordinates, {
        color: activeNavTarget ? '#64748B' : '#111827',
        weight: activeNavTarget ? 4 : 5,
        opacity: activeNavTarget ? 0.55 : 0.92,
      }).addTo(group);
    }

    if (activeNavTarget && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
      const navCoords: [number, number][] =
        liveNavData && liveNavData.coords.length >= 2
          ? liveNavData.coords
          : interpolateLineCoords(
              [livePartner.lat, livePartner.lng],
              [activeNavTarget.lat, activeNavTarget.lng],
              10
            );
      const navSegs = buildTrafficSegmentsFromCoords(
        navCoords,
        liveNavData?.speeds,
        liveNavData?.distances,
        hotspots
      );
      const hasTraffic = navSegs.some((s) => s.congested);
      L.polyline(navCoords, { color: '#F4C430', weight: 9, opacity: 0.72 }).addTo(group);
      navSegs.forEach((seg) => {
        L.polyline(seg.coords, {
          color: seg.congested ? '#DC2626' : '#111827',
          weight: seg.congested ? 6.5 : 5.5,
          opacity: 0.98,
        }).addTo(group);
      });
      const fallbackKm = Number(
        haversineKmQuick(livePartner.lat, livePartner.lng, activeNavTarget.lat, activeNavTarget.lng).toFixed(2)
      );
      onNavMetricsRef.current?.({
        distanceKm: liveNavData?.distanceKm || fallbackKm,
        durationMin: liveNavData?.durationMin || Math.max(1, Math.round((fallbackKm / 30) * 60)),
        hasTraffic,
      });
    }

    if (pickup) {
      const iconA = L.divIcon({
        className: 'pr-marker-a',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#F4C430;border:2.5px solid #FFFFFF;color:#0D0D10;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.35);">A</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([pickup.lat, pickup.lng], { icon: iconA })
        .bindPopup(`<b>Pickup (A):</b> ${pickup.label}`)
        .addTo(group);
      boundsPts.push([pickup.lat, pickup.lng]);
    }

    if (dropoff && !centerPinMode) {
      const iconB = L.divIcon({
        className: 'pr-marker-b',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#DC2626;border:2.5px solid #FFFFFF;color:#FFFFFF;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.35);">B</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([dropoff.lat, dropoff.lng], { icon: iconB })
        .bindPopup(`<b>Drop-off (B):</b> ${dropoff.label}`)
        .addTo(group);
      boundsPts.push([dropoff.lat, dropoff.lng]);
    }

    if (Array.isArray(routeStops) && !centerPinMode) {
      routeStops.forEach((st, idx) => {
        if (!isValidGpsCoord(st.lat, st.lng)) return;
        const num = st.order ?? idx + 1;
        const stopIcon = L.divIcon({
          className: 'pr-marker-stop',
          html: `<div style="width:24px;height:24px;border-radius:9999px;background:#0D0D10;border:2.5px solid #F4C430;color:#F4C430;font-weight:900;font-size:11px;font-family:ui-monospace,monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,0.45);">${num}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        L.marker([st.lat, st.lng], { icon: stopIcon, zIndexOffset: 1200 })
          .bindPopup(`<b>Stop #${num}:</b> ${st.label}${st.eta ? `<br/>ETA: ${st.eta}` : ''}`)
          .addTo(group);
        boundsPts.push([st.lat, st.lng]);
      });
    }

    if (livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
      const liveKind = resolveVehicleIconType(livePartner.vehicleCategoryId, livePartner.vehicle);
      const liveCarIcon = L.divIcon({
        className: 'pr-live-partner-icon',
        html: `<div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
          <div style="position:absolute;top:-4px;left:50%;transform:translateX(-50%);width:42px;height:42px;background:rgba(212,160,23,0.3);border-radius:50%;animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>
          <div style="width:36px;height:36px;border-radius:12px;background:#0D0D10;border:2.5px solid #F4C430;display:flex;align-items:center;justify-content:center;color:#F4C430;box-shadow:0 6px 16px rgba(0,0,0,0.6);position:relative;z-index:2;">
            ${getVehicleSvgHtml(liveKind, 20)}
          </div>
          <div style="margin-top:2px;background:#0D0D10;color:#F4C430;border:1px solid #F4C430;border-radius:6px;padding:1px 6px;font-size:10px;font-weight:900;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.5);position:relative;z-index:2;">
            ${livePartner.label || 'Captain Live'}
          </div>
        </div>`,
        iconSize: [44, 52],
        iconAnchor: [22, 26],
      });
      L.marker([livePartner.lat, livePartner.lng], { icon: liveCarIcon, zIndexOffset: 2000 })
        .bindPopup(`<b>${livePartner.label || 'Pro Captain'}</b><br/>${livePartner.vehicle || 'Live GPS Vehicle Tracking'}`)
        .addTo(group);
      boundsPts.push([livePartner.lat, livePartner.lng]);
    }

    if (passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
      const paxIcon = L.divIcon({
        className: 'pr-live-passenger-icon',
        html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
          <div style="position:absolute;width:28px;height:28px;border-radius:9999px;background:rgba(37,99,235,0.28);animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>
          <div style="width:14px;height:14px;border-radius:9999px;background:#2563EB;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(37,99,235,0.6);"></div>
        </div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([passengerLive.lat, passengerLive.lng], { icon: paxIcon, zIndexOffset: 1900 })
        .bindPopup(`<b>${passengerLive.label || 'You (Live GPS)'}</b>`)
        .addTo(group);
      boundsPts.push([passengerLive.lat, passengerLive.lng]);
    }

    partnerMarkers.forEach((pm) => {
      if (isValidGpsCoord(pm.lat, pm.lng)) {
        const pmKind = resolveVehicleIconType(pm.vehicleCategoryId, pm.vehicle);
        const carIcon = L.divIcon({
          className: 'pr-partner-car-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
            <div style="width:32px;height:32px;border-radius:10px;background:#0D0D10;border:2px solid #F4C430;display:flex;align-items:center;justify-content:center;color:#F4C430;box-shadow:0 4px 12px rgba(0,0,0,0.45);">
              ${getVehicleSvgHtml(pmKind, 18)}
            </div>
            <div style="margin-top:2px;padding:2px 6px;border-radius:6px;background:rgba(13,13,16,0.92);border:1px solid #D4A017;color:#F4C430;font-size:9px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3);">
              ${(pm.name || 'Captain').split(' ')[0]}
            </div>
          </div>`,
          iconSize: [32, 48],
          iconAnchor: [16, 24],
        });
        L.marker([pm.lat, pm.lng], { icon: carIcon })
          .bindPopup(`<b>${pm.name || 'Captain'}</b><br/>${pm.vehicle || 'Pro Partner'}`)
          .addTo(group);
      }
    });

    if (!centerPinMode) {
      let fitPts: [number, number][] = [...boundsPts];
      if (activeNavTarget && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
        fitPts = [
          [livePartner.lat, livePartner.lng],
          [activeNavTarget.lat, activeNavTarget.lng],
        ];
        if (liveRouteTarget === 'pickup' && passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
          fitPts.push([passengerLive.lat, passengerLive.lng]);
        }
      } else if (fitFocusMode === 'passenger_driver' && livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)) {
        fitPts = [[livePartner.lat, livePartner.lng]];
        if (passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)) {
          fitPts.push([passengerLive.lat, passengerLive.lng]);
        }
        if (pickup) {
          fitPts.push([pickup.lat, pickup.lng]);
        }
      } else if (route && route.coordinates.length >= 2) {
        route.coordinates.forEach((c) => fitPts.push(c));
      }
      if (fitPts.length >= 2) {
        map.fitBounds(fitPts as L.LatLngBoundsExpression, { padding: [60, 60], maxZoom: 16, animate: true });
      } else if (fitPts.length === 1) {
        map.setView(fitPts[0], 15);
      }
    }
  }, [
    pickup,
    dropoff,
    routeStops,
    route,
    livePartner,
    passengerLive,
    fitFocusMode,
    liveRouteTarget,
    liveNavData,
    partnerMarkers,
    hotspots,
    demandPoints,
    demandAudience,
    showHotspots,
    centerPinMode,
    hideMarkers,
    onSelectHotspot,
  ]);

  return <div ref={containerRef} className="absolute inset-0 w-full h-full z-10" />;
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
  controlsLayout = 'default',
  onMapPick = undefined,
  onCenterChange = undefined,
  onMoveStateChange = undefined,
  onLocateUser = undefined,
  heightClass = 'h-[360px] md:h-[420px]',
  fullBleed = false,
  routeError = null,
  onNavMetrics = undefined,
}) => {
  const hasGoogleKey = Boolean((import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim().length > 10);
  const [useFallbackMap, setUseFallbackMap] = useState(!hasGoogleKey);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [navMetrics, setNavMetrics] = useState<{ distanceKm: number; durationMin: number; hasTraffic: boolean } | null>(null);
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
  const [activeInfo, setActiveInfo] = useState<{ title: string; subtitle: string; lat: number; lng: number } | null>(
    null
  );
  const mapActionsRef = useRef<{ zoomIn: () => void; zoomOut: () => void; locateMe: () => void } | null>(null);

  const safeCenter: [number, number] = isValidGpsCoord(center?.[0], center?.[1])
    ? [Number(center[0]), Number(center[1])]
    : [33.6844, 73.0479];
  const safePickup = React.useMemo(
    () =>
      pickup && isValidGpsCoord(pickup.lat, pickup.lng)
        ? { ...pickup, lat: Number(pickup.lat), lng: Number(pickup.lng) }
        : null,
    [pickup]
  );
  const safeDropoff = React.useMemo(
    () =>
      dropoff && isValidGpsCoord(dropoff.lat, dropoff.lng)
        ? { ...dropoff, lat: Number(dropoff.lat), lng: Number(dropoff.lng) }
        : null,
    [dropoff]
  );
  const safeRouteStops = React.useMemo(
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
  const safeLivePartner = React.useMemo(
    () =>
      livePartner && isValidGpsCoord(livePartner.lat, livePartner.lng)
        ? { ...livePartner, lat: Number(livePartner.lat), lng: Number(livePartner.lng) }
        : null,
    [livePartner]
  );
  const safePassengerLive = React.useMemo(
    () =>
      passengerLive && isValidGpsCoord(passengerLive.lat, passengerLive.lng)
        ? { ...passengerLive, lat: Number(passengerLive.lat), lng: Number(passengerLive.lng) }
        : null,
    [passengerLive]
  );
  const safePartnerMarkers = React.useMemo(
    () =>
      spreadCoincidentMarkers(
        (partnerMarkers || [])
          .filter((pm) => pm && isValidGpsCoord(pm.lat, pm.lng))
          .map((pm) => ({ ...pm, lat: Number(pm.lat), lng: Number(pm.lng) }))
      ),
    [partnerMarkers]
  );
  const safeFocusTarget = React.useMemo(
    () =>
      focusTarget && isValidGpsCoord(focusTarget.lat, focusTarget.lng)
        ? { ...focusTarget, lat: Number(focusTarget.lat), lng: Number(focusTarget.lng) }
        : null,
    [focusTarget]
  );

  useEffect(() => {
    const onQuota = () => setUseFallbackMap(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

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

  const resolvedHotspots: DemandHotspot[] = React.useMemo(() => {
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

  const resolvedPoints: DemandPoint[] = React.useMemo(() => {
    if (demandData && Array.isArray(demandData.points) && demandData.points.length > 0) return demandData.points;
    return resolvedHotspots.map((hs) => ({
      lat: hs.lat,
      lng: hs.lng,
      weight: hs.demandScore / 45,
      areaName: hs.areaName,
      isLiveBooking: false,
    }));
  }, [demandData, resolvedHotspots]);

  const peakHotspot = React.useMemo(() => {
    if (resolvedHotspots.length === 0) return null;
    return [...resolvedHotspots].sort(
      (a, b) => b.demandScore + b.openRequests * 12 - (a.demandScore + a.openRequests * 12)
    )[0];
  }, [resolvedHotspots]);

  const peakHeatScore = peakHotspot ? peakHotspot.demandScore + peakHotspot.openRequests * 10 : 0;

  const hasDemandOverlay = resolvedHotspots.length > 0 || resolvedPoints.length > 0;
  const d3Visible = Boolean(layerEnabled && hasDemandOverlay);
  const inspectedHotspot = selectedHotspot || hoveredHotspot;

  const mapNode = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[9990] w-screen h-[100dvh] bg-zinc-100 flex flex-col overflow-hidden'
          : `relative overflow-hidden bg-zinc-100 ${
              fullBleed ? `w-full ${heightClass}` : `rounded-2xl border border-zinc-200 ${heightClass}`
            }`
      }
    >
      {isFullscreen && (
        <div className="bg-[#0D0D10] text-white px-3 sm:px-4 h-12 flex items-center justify-between gap-2 shrink-0 border-b border-zinc-800 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
            <span className="font-display text-xs sm:text-sm font-bold truncate">
              PRO RIDER · Full Map {peakHotspot ? `· 🔥 ${peakHotspot.areaName.split('/')[0].trim()}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasDemandOverlay && (
              <button
                type="button"
                onClick={() => setLayerEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  d3Visible
                    ? peakHeatScore >= 65
                      ? 'bg-red-600 text-white'
                      : 'bg-[#D4A017] text-[#0D0D10]'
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
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-[#0D0D10] text-[11px] font-bold"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>
      )}

      <div className={`relative flex-1 w-full h-full ${pickMode ? 'cursor-crosshair' : ''}`}>
        {useFallbackMap ? (
          <LeafletFallbackMap
            center={safeCenter}
            zoom={zoom}
            pickup={safePickup}
            dropoff={safeDropoff}
            routeStops={safeRouteStops}
            route={route}
            livePartner={safeLivePartner}
            passengerLive={safePassengerLive}
            fitFocusMode={fitFocusMode}
            liveRouteTarget={liveRouteTarget}
            partnerMarkers={safePartnerMarkers}
            hotspots={resolvedHotspots}
            demandPoints={resolvedPoints}
            demandAudience={demandAudience}
            showHotspots={d3Visible}
            onSelectHotspot={(hs) => {
              setSelectedHotspot(hs);
              onHotspotSelect?.(hs);
            }}
            pickMode={pickMode}
            centerPinMode={centerPinMode}
            hideMarkers={hideMarkers}
            onMapPick={onMapPick}
            onCenterChange={onCenterChange}
            onMoveStateChange={onMoveStateChange}
            isFullscreen={isFullscreen}
            focusTarget={safeFocusTarget}
            onLocateUser={onLocateUser}
            setGpsNotice={setGpsNotice}
            onNavMetrics={handleNavMetrics}
            mapActionsRef={mapActionsRef}
          />
        ) : (
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={{ lat: safeCenter[0], lng: safeCenter[1] }}
              defaultZoom={zoom}
              gestureHandling="greedy"
              disableDefaultUI
              style={{ width: '100%', height: '100%' }}
              onClick={(ev) => {
                if (centerPinMode && onCenterChange && ev.detail.latLng) {
                  onCenterChange(ev.detail.latLng.lat, ev.detail.latLng.lng);
                } else if (pickMode && onMapPick && ev.detail.latLng) {
                  onMapPick(ev.detail.latLng.lat, ev.detail.latLng.lng);
                } else {
                  setActiveInfo(null);
                  setSelectedHotspot(null);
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
                liveRouteTarget={liveRouteTarget}
                zones={zones}
                hotspots={resolvedHotspots}
                d3Active={d3Visible}
                focusTarget={safeFocusTarget}
                isFullscreen={isFullscreen}
                centerPinMode={centerPinMode}
                onCenterChange={onCenterChange}
                onMoveStateChange={onMoveStateChange}
                onLocateUser={onLocateUser}
                setGpsNotice={setGpsNotice}
                onNavMetrics={handleNavMetrics}
                mapActionsRef={mapActionsRef}
              />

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

              {!hideMarkers && safePickup && (
                <AdvancedMarker
                  position={{ lat: safePickup.lat, lng: safePickup.lng }}
                  onClick={() =>
                    setActiveInfo({
                      title: 'Pickup Point',
                      subtitle: safePickup.label,
                      lat: safePickup.lat,
                      lng: safePickup.lng,
                    })
                  }
                >
                  <Pin background="#15803D" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {!hideMarkers && !centerPinMode && safeDropoff && (
                <AdvancedMarker
                  position={{ lat: safeDropoff.lat, lng: safeDropoff.lng }}
                  onClick={() =>
                    setActiveInfo({
                      title: 'Drop-off Point',
                      subtitle: safeDropoff.label,
                      lat: safeDropoff.lat,
                      lng: safeDropoff.lng,
                    })
                  }
                >
                  <Pin background="#DC2626" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {!hideMarkers && !centerPinMode && safeRouteStops.map((st, idx) => {
                const num = st.order ?? idx + 1;
                return (
                  <AdvancedMarker
                    key={`stop-${num}-${st.lat}-${st.lng}`}
                    position={{ lat: st.lat, lng: st.lng }}
                    onClick={() =>
                      setActiveInfo({
                        title: `Stop #${num}${st.eta ? ` · ${st.eta}` : ''}`,
                        subtitle: st.label,
                        lat: st.lat,
                        lng: st.lng,
                      })
                    }
                  >
                    <div className="w-6 h-6 rounded-full bg-[#0D0D10] border-2 border-[#F4C430] text-[#F4C430] font-mono text-[11px] font-black flex items-center justify-center shadow-lg">
                      {num}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {safePassengerLive && (
                <AdvancedMarker
                  position={{ lat: safePassengerLive.lat, lng: safePassengerLive.lng }}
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
                    <div className="w-9 h-9 rounded-xl bg-[#0D0D10] border-2 border-[#F4C430] flex items-center justify-center text-[#F4C430] shadow-xl">
                      <VehicleGlyph
                        kind={resolveVehicleIconType(safeLivePartner.vehicleCategoryId, safeLivePartner.vehicle)}
                        className="w-5 h-5"
                      />
                    </div>
                    <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] text-[9px] font-extrabold border border-[#D4A017] whitespace-nowrap shadow-md">
                      {safeLivePartner.label || 'PR LIVE'}
                    </span>
                  </div>
                </AdvancedMarker>
              )}

              {safePartnerMarkers.map(
                (pm) =>
                  isValidGpsCoord(pm.lat, pm.lng) && (
                    <AdvancedMarker
                      key={pm.id}
                      position={{ lat: pm.lat, lng: pm.lng }}
                      onClick={() =>
                        setActiveInfo({
                          title: pm.name,
                          subtitle: pm.vehicle || 'Verified Pro Partner',
                          lat: pm.lat,
                          lng: pm.lng,
                        })
                      }
                    >
                      <div className="flex flex-col items-center pointer-events-auto">
                        <div className="w-8 h-8 rounded-xl bg-[#0D0D10] border-2 border-[#F4C430] flex items-center justify-center text-[#F4C430] shadow-xl">
                          <VehicleGlyph
                            kind={resolveVehicleIconType(pm.vehicleCategoryId, pm.vehicle)}
                            className="w-4 h-4 stroke-[2.2]"
                          />
                        </div>
                        <span className="mt-0.5 px-1.5 py-0.5 rounded bg-black/90 text-[#F4C430] text-[9px] font-bold border border-[#D4A017]/60 whitespace-nowrap shadow-md">
                          {pm.name.split(' ')[0]}
                        </span>
                      </div>
                    </AdvancedMarker>
                  )
              )}

              {activeInfo && (
                <InfoWindow
                  position={{ lat: activeInfo.lat, lng: activeInfo.lng }}
                  onCloseClick={() => setActiveInfo(null)}
                >
                  <div className="text-xs text-[#0D0D10] max-w-[200px]">
                    <p className="font-bold">{activeInfo.title}</p>
                    <p className="text-zinc-600 mt-0.5">{activeInfo.subtitle}</p>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          )}

        {/* D3 Demand & Surge Layer Control + Live Heat Banner */}
        {hasDemandOverlay && !pickMode && !(gpsNotice || routeError) && (
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100%-5.5rem)]">
            <button
              type="button"
              onClick={() => setLayerEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border shadow-sm transition-colors ${
                d3Visible
                  ? peakHeatScore >= 80
                    ? 'bg-[#991B1B] text-white border-red-400 animate-pulse'
                    : peakHeatScore >= 65
                    ? 'bg-red-600 text-white border-red-400'
                    : 'bg-[#0D0D10] text-[#D4A017] border-[#0D0D10]'
                  : 'bg-white/95 text-zinc-700 border-zinc-200 hover:bg-white'
              }`}
            >
              {d3Visible ? <Flame className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
              <span>
                {demandAudience === 'partner' ? 'Heatmap' : 'Surge Zones'}: {d3Visible ? 'Live' : 'Off'}
              </span>
            </button>

            {d3Visible && (
              <div className="hidden sm:inline-flex items-center gap-2.5 rounded-xl bg-white/95 backdrop-blur border border-zinc-200 px-2.5 py-1.5 shadow-sm text-[10px] font-semibold text-[#0D0D10]">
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
        {d3Visible && inspectedHotspot && !pickMode && (
          <div className="absolute bottom-4 left-3 z-20 max-w-[270px] rounded-xl bg-[#0D0D10]/95 text-white border border-red-500/60 px-3.5 py-2.5 shadow-lg text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display font-bold text-[#F4C430] leading-tight">
                  {inspectedHotspot.areaName}, {inspectedHotspot.city}
                </div>
                <div className="font-mono text-[11px] text-zinc-200 mt-0.5 tabular-nums">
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
            <p className="text-[11px] text-zinc-300 mt-1.5 leading-snug">
              {demandAudience === 'partner'
                ? `${inspectedHotspot.openRequests} open request(s) · ${inspectedHotspot.activeBookings} active trip(s). Move toward this red zone for faster ride dispatches.`
                : inspectedHotspot.demandLevel === 'high'
                ? `Peak booking demand (${inspectedHotspot.activeBookings} active trips). Fares reflect live demand.`
                : `Moderate-to-normal demand (${inspectedHotspot.activeBookings} active trips). Standard availability.`}
            </p>
          </div>
        )}

        {liveRouteTarget && navMetrics && !pickMode && !centerPinMode && (
          <div className="absolute bottom-4 left-3 z-20 inline-flex items-center gap-2 rounded-xl bg-[#0D0D10]/95 text-white border border-[#F4C430]/60 px-3 py-1.5 shadow-lg text-[11px] font-bold">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${navMetrics.hasTraffic ? 'bg-red-500 animate-pulse' : 'bg-emerald-400'}`} />
            <span className="font-mono tabular-nums">
              {navMetrics.distanceKm} km · ~{navMetrics.durationMin} min
            </span>
            <span className="text-[#F4C430] uppercase text-[10px]">
              {liveRouteTarget === 'dropoff' ? '→ B' : '→ Pickup'}
            </span>
            {navMetrics.hasTraffic && (
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase">
                Traffic
              </span>
            )}
          </div>
        )}

        {route && !(liveRouteTarget && navMetrics) && controlsLayout !== 'compact-picker' && !(d3Visible && inspectedHotspot && !pickMode) && (
          <div className="absolute bottom-4 left-3 z-20 rounded-xl bg-white/95 backdrop-blur border border-[#0D0D10]/20 px-3 py-1.5 shadow text-[11px] font-bold text-[#0D0D10] font-mono tabular-nums">
            {route.distanceKm} km · ~{route.durationMin} min
          </div>
        )}

        {Array.isArray(routeSeatsOverlay) && routeSeatsOverlay.length > 0 && !pickMode && !centerPinMode && (
          <div className="pr-no-recolor absolute top-3 right-3 z-20 rounded-xl bg-[#0D0D10]/92 backdrop-blur border border-[#D4A017]/65 px-2.5 py-1.5 shadow-lg flex items-center gap-1.5">
            {routeSeatsOverlay.slice(0, 6).map((s) => {
              const isBooked = s.status === 'booked';
              const isLadies = isBooked && s.gender === 'ladies';
              const isGents = isBooked && s.gender === 'gents';
              return (
                <span
                  key={s.seat_number}
                  title={`Seat #${s.seat_number}: ${isLadies ? 'Ladies' : isGents ? 'Gents' : 'Available'}`}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-mono text-[10px] font-black border ${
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
          <div className="pr-no-recolor absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-[#0D0D10] text-[#F4C430] px-4 py-2 rounded-xl text-xs font-bold shadow-lg border border-[#D4A017]">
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

        {/* Map Controls */}
        {!hideMapControls && (controlsLayout === 'compact-picker' ? (
          <>
            {centerPinMode && (
              <button
                type="button"
                onClick={() => mapActionsRef.current?.locateMe()}
                aria-label="Locate current GPS position"
                title="Current GPS Location"
                className="absolute left-3 bottom-3 z-20 w-11 h-11 rounded-full bg-white border border-zinc-200 shadow-lg flex items-center justify-center text-[#0D0D10] hover:bg-zinc-50 active:scale-95"
              >
                <Crosshair className="w-5 h-5" />
              </button>
            )}
            <div className={`absolute ${centerPinMode ? 'right-3 bottom-3' : 'left-3 top-3'} z-20 flex flex-col gap-1.5`}>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomIn()}
                aria-label="Zoom in"
                className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-md flex items-center justify-center text-[#0D0D10] hover:bg-zinc-50 font-bold"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mapActionsRef.current?.zoomOut()}
                aria-label="Zoom out"
                className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-md flex items-center justify-center text-[#0D0D10] hover:bg-zinc-50 font-bold"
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
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomIn()}
              aria-label="Zoom in"
              className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-[#0D0D10] hover:bg-zinc-50"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomOut()}
              aria-label="Zoom out"
              className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-[#0D0D10] hover:bg-zinc-50"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapActionsRef.current?.locateMe()}
              aria-label="Locate current GPS position"
              title="Current GPS Location"
              className="w-10 h-10 rounded-xl bg-white border border-zinc-200 shadow-sm flex items-center justify-center text-[#D4A017] hover:bg-zinc-50"
            >
              <Crosshair className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              aria-label="Toggle Fullscreen Map"
              title="Full-Screen Map"
              className="w-10 h-10 rounded-xl bg-[#0D0D10] border border-[#0D0D10] shadow-sm flex items-center justify-center text-white hover:bg-zinc-800"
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
        <div className={`rounded-2xl border border-zinc-200 bg-zinc-100 flex items-center justify-center p-6 text-xs text-zinc-600 ${heightClass}`}>
          Interactive Map view could not initialize cleanly. Pickup and drop-off inputs above remain active.
        </div>
      }
    >
      {isFullscreen && typeof document !== 'undefined' ? createPortal(mapNode, document.body) : mapNode}
    </ErrorBoundary>
  );
};
