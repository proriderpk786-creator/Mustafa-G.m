import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  PAKISTAN_ARTERIAL_CORRIDORS,
  PAKISTAN_EXPRESS_AREA_LABELS,
  PAKISTAN_TRAFFIC_SIGNALS,
  computeTrafficColorForSegment,
  estimateSignalLightState,
  sanitizePakistanAreaLabel,
} from '../utils/pakistanExpressMapData';
import {
  formatShortCaptainName,
  getTopDownVehicleSvgMarkup,
  resolveMapVehicleKind,
  resolveMarkerHeadingDeg,
} from '../utils/mapVehicleSvg';
import { fetchRoadRoute } from '../utils/roadRoute';
import type { DemandHotspot, MapPoint, RouteResult } from '../types';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

export interface MapLibre3DExpressMapProps {
  center: [number, number];
  zoom?: number;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: Array<{ lat: number; lng: number; order?: number; label?: string; title?: string }>;
  route?: RouteResult | null;
  partnerMarkers?: Array<any>;
  partnerDisplayMode?: 'public_minimal' | 'public_category' | 'admin_full';
  livePartner?: {
    lat: number;
    lng: number;
    label?: string;
    vehicleName?: string;
    vehicle?: string;
    vehicleCategoryId?: string;
  } | null;
  passengerLive?: { lat: number; lng: number; label?: string } | null;
  hotspots?: DemandHotspot[];
  pickMode?: 'pickup' | 'dropoff' | 'stop' | null;
  centerPinMode?: boolean;
  fitFocusMode?: 'route' | 'passenger_driver';
  liveRouteTarget?: 'pickup' | 'dropoff' | 'none';
  focusTarget?: { lat: number; lng: number; zoom?: number; ts?: number } | null;
  fitPadding?: { top?: number; bottom?: number; left?: number; right?: number } | null;
  searchingRadarPickup?: { lat: number; lng: number } | null;
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  actionsRef?: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    locateMe: () => void;
  } | null>;
  showTrafficLayer?: boolean;
  showSignalsLayer?: boolean;
  showAreaLabelsLayer?: boolean;
  lang?: 'en' | 'ur';
  onFallbackToFast3D?: () => void;
}

export const MapLibre3DExpressMap: React.FC<MapLibre3DExpressMapProps> = ({
  center,
  zoom = 15,
  pickup,
  dropoff,
  routeStops = [],
  route,
  partnerMarkers = [],
  livePartner,
  passengerLive,
  hotspots = [],
  pickMode = null,
  centerPinMode = false,
  fitFocusMode = 'route',
  liveRouteTarget = 'pickup',
  focusTarget = null,
  fitPadding = null,
  searchingRadarPickup = null,
  onMapPick,
  onCenterChange,
  onMoveStateChange,
  onLocateUser,
  actionsRef,
  showTrafficLayer = true,
  showSignalsLayer = true,
  showAreaLabelsLayer = true,
  lang = 'en',
  onFallbackToFast3D,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const overlayMarkersRef = useRef<maplibregl.Marker[]>([]);
  const [styleLoaded, setStyleLoaded] = useState(false);
  const [loadingTiles, setLoadingTiles] = useState(true);
  const [signalTick, setSignalTick] = useState(0);
  const [viewportRevision, setViewportRevision] = useState(0);
  const [resolvedRoadCoords, setResolvedRoadCoords] = useState<Array<[number, number]> | null>(null);
  const [resolvedLiveApproachCoords, setResolvedLiveApproachCoords] = useState<Array<[number, number]> | null>(null);

  const onMapPickRef = useRef(onMapPick);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onLocateUserRef = useRef(onLocateUser);
  const onFallbackRef = useRef(onFallbackToFast3D);
  const pickModeRef = useRef(pickMode);
  const centerPinModeRef = useRef(centerPinMode);
  const lastFocusTsRef = useRef<number>(0);
  const programmaticMoveUntilRef = useRef<number>(0);

  onMapPickRef.current = onMapPick;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onLocateUserRef.current = onLocateUser;
  onFallbackRef.current = onFallbackToFast3D;
  pickModeRef.current = pickMode;
  centerPinModeRef.current = centerPinMode;

  // Initialize MapLibre GL with 100% free OpenFreeMap Liberty 3D buildings vector style
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!isWebGLAvailable()) {
      onFallbackRef.current?.();
      return;
    }

    let fallbackTimer: number | null = null;
    let map: maplibregl.Map | null = null;

    try {
      if (typeof window !== 'undefined' && maplibreWorkerUrl && typeof maplibregl.setWorkerUrl === 'function') {
        const resolvedWorkerUrl = new URL(maplibreWorkerUrl, window.location.origin).href;
        maplibregl.setWorkerUrl(resolvedWorkerUrl);
      }

      const safeLat = Number.isFinite(center?.[0]) ? Number(center[0]) : 33.6844;
      const safeLng = Number.isFinite(center?.[1]) ? Number(center[1]) : 73.0479;

      map = new maplibregl.Map({
        container: el,
        style: OPENFREEMAP_LIBERTY_STYLE,
        center: [safeLng, safeLat],
        zoom: Math.max(12.5, Math.min(18.5, Number(zoom) || 15)),
        pitch: 52,
        bearing: -14,
        attributionControl: false,
        dragRotate: true,
        touchPitch: true,
        fadeDuration: 0,
        refreshExpiredTiles: false,
        maxTileCacheSize: 96,
      });

      mapRef.current = map;

      // Safety timeout: if vector style cannot load on slow mobile data within 4.5s, switch cleanly to Fast 3D
      fallbackTimer = window.setTimeout(() => {
        if (!mapRef.current || !mapRef.current.isStyleLoaded()) {
          onFallbackRef.current?.();
        }
      }, 4500);

      map.on('load', () => {
        if (fallbackTimer) {
          window.clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        setStyleLoaded(true);
        setLoadingTiles(false);
        setViewportRevision((v) => v + 1);

        // Polish 3D building extrusion layer for crisp architectural depth
        try {
          const style = map?.getStyle();
          const bldLayer = style?.layers?.find(
            (l: any) => l.type === 'fill-extrusion' || String(l.id || '').toLowerCase().includes('building-3d')
          );
          if (bldLayer && map) {
            map.setPaintProperty(bldLayer.id, 'fill-extrusion-opacity', 0.88);
          }
        } catch {
          // ignore if style layer name differs
        }
      });

      map.on('idle', () => {
        setLoadingTiles(false);
      });

      map.on('error', (ev: any) => {
        const msg = String(ev?.error?.message || '').toLowerCase();
        if (msg.includes('webgl') || msg.includes('worker') || (msg.includes('failed to fetch') && !map?.isStyleLoaded())) {
          onFallbackRef.current?.();
        }
      });

      map.on('click', (e: any) => {
        if (pickModeRef.current && onMapPickRef.current && e?.lngLat) {
          onMapPickRef.current(e.lngLat.lat, e.lngLat.lng);
        }
      });

      map.on('movestart', () => {
        if (centerPinModeRef.current && Date.now() >= programmaticMoveUntilRef.current) {
          onMoveStateChangeRef.current?.(true);
        }
      });

      map.on('moveend', () => {
        setViewportRevision((v) => v + 1);
        if (centerPinModeRef.current) {
          onMoveStateChangeRef.current?.(false);
          if (Date.now() >= programmaticMoveUntilRef.current && map) {
            const c = map.getCenter();
            onCenterChangeRef.current?.(c.lat, c.lng);
          }
        }
      });
    } catch {
      onFallbackRef.current?.();
      return;
    }

    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && el) {
      resizeObs = new ResizeObserver(() => {
        try {
          mapRef.current?.resize();
        } catch {
          // ignore
        }
      });
      resizeObs.observe(el);
    }

    return () => {
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      resizeObs?.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      overlayMarkersRef.current.forEach((m) => m.remove());
      overlayMarkersRef.current = [];
      try {
        map?.remove();
      } catch {
        // ignore
      }
      mapRef.current = null;
      setStyleLoaded(false);
    };
  }, []);

  // Wire map zoom/locate actions
  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = {
      zoomIn: () => {
        const m = mapRef.current;
        if (!m) return;
        programmaticMoveUntilRef.current = Date.now() + 450;
        m.zoomIn({ duration: 240 });
      },
      zoomOut: () => {
        const m = mapRef.current;
        if (!m) return;
        programmaticMoveUntilRef.current = Date.now() + 450;
        m.zoomOut({ duration: 240 });
      },
      locateMe: () => {
        if (!navigator.geolocation) return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude } = pos.coords;
            const m = mapRef.current;
            if (m) {
              programmaticMoveUntilRef.current = Date.now() + 800;
              m.flyTo({ center: [longitude, latitude], zoom: 16.4, pitch: 54, duration: 680 });
            }
            onLocateUserRef.current?.(latitude, longitude);
          },
          () => {},
          { enableHighAccuracy: true, timeout: 7500, maximumAge: 15000 }
        );
      },
    };
  }, [actionsRef]);

  // Explicit focusTarget flyTo
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !focusTarget) return;
    if (focusTarget.ts && focusTarget.ts === lastFocusTsRef.current) return;
    lastFocusTsRef.current = focusTarget.ts || Date.now();
    programmaticMoveUntilRef.current = Date.now() + 850;
    m.flyTo({
      center: [Number(focusTarget.lng), Number(focusTarget.lat)],
      zoom: Math.max(13, Math.min(18, Number(focusTarget.zoom) || 16.2)),
      pitch: 52,
      duration: 650,
    });
  }, [focusTarget?.ts, focusTarget?.lat, focusTarget?.lng, focusTarget?.zoom]);

  // Upgrade straight 2-point fallback routes via OSRM
  useEffect(() => {
    const incomingCoords = route?.coordinates || (route as any)?.route_polyline;
    if (Array.isArray(incomingCoords) && incomingCoords.length > 2) {
      setResolvedRoadCoords(null);
      return;
    }
    if (!pickup || !dropoff || centerPinMode) {
      setResolvedRoadCoords(null);
      return;
    }
    let cancelled = false;
    fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng).then((res) => {
      if (!cancelled && res && Array.isArray(res.coordinates) && res.coordinates.length > 2) {
        setResolvedRoadCoords(res.coordinates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, route?.coordinates, (route as any)?.route_polyline, centerPinMode]);

  const liveApproachTargetPoint =
    liveRouteTarget === 'pickup'
      ? pickup
      : liveRouteTarget === 'dropoff'
      ? dropoff
      : null;

  useEffect(() => {
    if (
      centerPinMode ||
      !livePartner ||
      !Number.isFinite(livePartner.lat) ||
      !Number.isFinite(livePartner.lng) ||
      !liveApproachTargetPoint ||
      !Number.isFinite(liveApproachTargetPoint.lat) ||
      !Number.isFinite(liveApproachTargetPoint.lng) ||
      liveRouteTarget === 'none'
    ) {
      setResolvedLiveApproachCoords(null);
      return;
    }
    let cancelled = false;
    fetchRoadRoute(
      Number(livePartner.lat),
      Number(livePartner.lng),
      Number(liveApproachTargetPoint.lat),
      Number(liveApproachTargetPoint.lng)
    ).then((res) => {
      if (!cancelled && res && Array.isArray(res.coordinates) && res.coordinates.length >= 2) {
        setResolvedLiveApproachCoords(res.coordinates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    centerPinMode,
    liveRouteTarget,
    livePartner?.lat ? Number(livePartner.lat).toFixed(4) : '',
    livePartner?.lng ? Number(livePartner.lng).toFixed(4) : '',
    liveApproachTargetPoint?.lat ? Number(liveApproachTargetPoint.lat).toFixed(4) : '',
    liveApproachTargetPoint?.lng ? Number(liveApproachTargetPoint.lng).toFixed(4) : '',
  ]);

  // Traffic signal animation tick
  useEffect(() => {
    if (!showSignalsLayer) return;
    const id = window.setInterval(() => {
      setSignalTick((t) => (t + 1) % 60);
    }, 6000);
    return () => window.clearInterval(id);
  }, [showSignalsLayer]);

  // Draw route, live Driver <-> Target approach, & traffic GeoJSON lines on MapLibre style
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !styleLoaded) return;

    const ROUTE_SRC = 'pr-3d-route-src';
    const TRAFFIC_SRC = 'pr-3d-traffic-src';
    const LIVE_APPROACH_SRC = 'pr-3d-live-approach-src';

    const rawPolyCoords = route?.coordinates || (route as any)?.route_polyline;
    const routePts: Array<[number, number]> | null =
      Array.isArray(rawPolyCoords) && rawPolyCoords.length > 1
        ? rawPolyCoords.map((pt: any) => [Number(pt[1]), Number(pt[0])] as [number, number])
        : resolvedRoadCoords && resolvedRoadCoords.length > 1
        ? resolvedRoadCoords.map(([lat, lng]) => [lng, lat] as [number, number])
        : pickup && dropoff && !centerPinMode
        ? [
            [Number(pickup.lng), Number(pickup.lat)],
            [Number(dropoff.lng), Number(dropoff.lat)],
          ]
        : null;

    const routeGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features:
        routePts && routePts.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: routePts },
              },
            ]
          : [],
    };

    const trafficFeatures: GeoJSON.Feature[] = [];
    if (showTrafficLayer) {
      if (routePts && routePts.length >= 4) {
        const chunkSize = Math.max(2, Math.floor(routePts.length / 8));
        for (let i = 0; i < routePts.length - 1; i += chunkSize) {
          const slice = routePts.slice(i, Math.min(routePts.length, i + chunkSize + 1));
          if (slice.length < 2) continue;
          const mid = slice[Math.floor(slice.length / 2)];
          const segState = computeTrafficColorForSegment(mid[1], mid[0], i, hotspots);
          trafficFeatures.push({
            type: 'Feature',
            properties: { color: segState.color },
            geometry: { type: 'LineString', coordinates: slice },
          });
        }
      }
      for (const cor of PAKISTAN_ARTERIAL_CORRIDORS) {
        for (let i = 0; i < cor.coords.length - 1; i++) {
          const a = cor.coords[i];
          const b = cor.coords[i + 1];
          const segState = computeTrafficColorForSegment(
            (a[0] + b[0]) / 2,
            (a[1] + b[1]) / 2,
            i + cor.baseCongestion,
            hotspots
          );
          trafficFeatures.push({
            type: 'Feature',
            properties: { color: segState.color },
            geometry: {
              type: 'LineString',
              coordinates: [
                [a[1], a[0]],
                [b[1], b[0]],
              ],
            },
          });
        }
      }
    }

    const trafficGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: trafficFeatures,
    };

    try {
      if (m.getSource(TRAFFIC_SRC)) {
        (m.getSource(TRAFFIC_SRC) as maplibregl.GeoJSONSource).setData(trafficGeoJson);
      } else {
        m.addSource(TRAFFIC_SRC, { type: 'geojson', data: trafficGeoJson });
        m.addLayer({
          id: 'pr-3d-traffic-casing',
          type: 'line',
          source: TRAFFIC_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0D0D10', 'line-width': 7, 'line-opacity': 0.28 },
        });
        m.addLayer({
          id: 'pr-3d-traffic-line',
          type: 'line',
          source: TRAFFIC_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.9 },
        });
      }

      if (m.getSource(ROUTE_SRC)) {
        (m.getSource(ROUTE_SRC) as maplibregl.GeoJSONSource).setData(routeGeoJson);
      } else {
        m.addSource(ROUTE_SRC, { type: 'geojson', data: routeGeoJson });
        m.addLayer({
          id: 'pr-3d-route-shadow',
          type: 'line',
          source: ROUTE_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0D0D10', 'line-width': 11, 'line-opacity': 0.3, 'line-translate': [0, 3] },
        });
        m.addLayer({
          id: 'pr-3d-route-casing',
          type: 'line',
          source: ROUTE_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#F4C430', 'line-width': 8, 'line-opacity': 0.85 },
        });
        m.addLayer({
          id: 'pr-3d-route-core',
          type: 'line',
          source: ROUTE_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0D0D10', 'line-width': 4.5, 'line-opacity': 0.98 },
        });
      }

      const hasLiveApproach =
        !centerPinMode &&
        Boolean(livePartner && Number.isFinite(livePartner.lat) && Number.isFinite(livePartner.lng)) &&
        Boolean(
          liveApproachTargetPoint &&
            Number.isFinite(liveApproachTargetPoint.lat) &&
            Number.isFinite(liveApproachTargetPoint.lng)
        ) &&
        liveRouteTarget !== 'none';

      const liveApproachPts: Array<[number, number]> | null = hasLiveApproach
        ? resolvedLiveApproachCoords && resolvedLiveApproachCoords.length >= 2
          ? resolvedLiveApproachCoords.map(([lat, lng]) => [lng, lat] as [number, number])
          : [
              [Number(livePartner!.lng), Number(livePartner!.lat)],
              [Number(liveApproachTargetPoint!.lng), Number(liveApproachTargetPoint!.lat)],
            ]
        : null;

      const liveApproachGeoJson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features:
          liveApproachPts && liveApproachPts.length >= 2
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: liveApproachPts },
                },
              ]
            : [],
      };

      if (m.getSource(LIVE_APPROACH_SRC)) {
        (m.getSource(LIVE_APPROACH_SRC) as maplibregl.GeoJSONSource).setData(liveApproachGeoJson);
      } else {
        m.addSource(LIVE_APPROACH_SRC, { type: 'geojson', data: liveApproachGeoJson });
        m.addLayer({
          id: 'pr-3d-live-approach-casing',
          type: 'line',
          source: LIVE_APPROACH_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0D0D10', 'line-width': 9, 'line-opacity': 0.8 },
        });
        m.addLayer({
          id: 'pr-3d-live-approach-line',
          type: 'line',
          source: LIVE_APPROACH_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#F59E0B', 'line-width': 5.5, 'line-opacity': 0.98 },
        });
      }

      // Fit camera bounds cleanly for live driver approach OR pickup-dropoff route
      if (
        fitFocusMode === 'passenger_driver' &&
        liveApproachPts &&
        liveApproachPts.length >= 2 &&
        !centerPinMode &&
        !searchingRadarPickup
      ) {
        const bounds = new maplibregl.LngLatBounds();
        for (const pt of liveApproachPts) bounds.extend(pt);
        programmaticMoveUntilRef.current = Date.now() + 900;
        m.fitBounds(bounds, {
          padding: {
            top: Math.max(44, fitPadding?.top ?? 72),
            bottom: Math.max(44, fitPadding?.bottom ?? 220),
            left: Math.max(32, fitPadding?.left ?? 40),
            right: Math.max(32, fitPadding?.right ?? 64),
          },
          pitch: 46,
          maxZoom: 16.2,
          duration: 650,
        });
      } else if (routePts && routePts.length >= 2 && pickup && dropoff && !centerPinMode && !searchingRadarPickup) {
        const bounds = new maplibregl.LngLatBounds();
        for (const pt of routePts) bounds.extend(pt);
        programmaticMoveUntilRef.current = Date.now() + 900;
        m.fitBounds(bounds, {
          padding: {
            top: Math.max(40, fitPadding?.top ?? 64),
            bottom: Math.max(40, fitPadding?.bottom ?? 220),
            left: Math.max(28, fitPadding?.left ?? 36),
            right: Math.max(28, fitPadding?.right ?? 64),
          },
          pitch: 48,
          maxZoom: 16.5,
          duration: 650,
        });
      }
    } catch {
      // ignore transient map style update errors
    }
  }, [
    styleLoaded,
    route,
    resolvedRoadCoords,
    resolvedLiveApproachCoords,
    livePartner?.lat,
    livePartner?.lng,
    liveRouteTarget,
    fitFocusMode,
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    centerPinMode,
    searchingRadarPickup,
    showTrafficLayer,
    hotspots,
    fitPadding?.top,
    fitPadding?.bottom,
    fitPadding?.left,
    fitPadding?.right,
  ]);

  // Render Pickup, Dropoff, Stops, Passenger GPS & Captain Markers
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;

    markersRef.current.forEach((mk) => mk.remove());
    markersRef.current = [];

    const addHtmlMarker = (lng: number, lat: number, html: string, anchor: maplibregl.PositionAnchor = 'center') => {
      const el = document.createElement('div');
      el.innerHTML = html;
      const mk = new maplibregl.Marker({ element: el, anchor }).setLngLat([lng, lat]).addTo(m);
      markersRef.current.push(mk);
    };

    if (!centerPinMode && pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)) {
      addHtmlMarker(
        Number(pickup.lng),
        Number(pickup.lat),
        `<div style="display:flex;flex-direction:column;align-items:center;">
          <div style="width:22px;height:22px;border-radius:9999px;background:radial-gradient(circle at 35% 30%,#6ee7b7,#059669);border:2px solid #ffffff;box-shadow:0 4px 12px rgba(5,150,105,0.55);display:flex;align-items:center;justify-content:center;">
            <span style="width:7px;height:7px;border-radius:9999px;background:#ffffff;display:block;"></span>
          </div>
          <div style="width:2px;height:16px;background:linear-gradient(to bottom,#10b981,#065f46,#18181b);border-radius:0 0 9999px 9999px;margin-top:-1px;"></div>
        </div>`,
        'bottom'
      );
    }

    if (!centerPinMode && dropoff && Number.isFinite(dropoff.lat) && Number.isFinite(dropoff.lng)) {
      addHtmlMarker(
        Number(dropoff.lng),
        Number(dropoff.lat),
        `<div style="display:flex;flex-direction:column;align-items:center;">
          <div style="width:22px;height:22px;border-radius:9999px;background:radial-gradient(circle at 35% 30%,#fda4af,#e11d48);border:2px solid #ffffff;box-shadow:0 4px 12px rgba(225,29,72,0.55);display:flex;align-items:center;justify-content:center;">
            <span style="width:7px;height:7px;border-radius:9999px;background:#ffffff;display:block;"></span>
          </div>
          <div style="width:2px;height:16px;background:linear-gradient(to bottom,#f43f5e,#be123c,#18181b);border-radius:0 0 9999px 9999px;margin-top:-1px;"></div>
        </div>`,
        'bottom'
      );
    }

    if (!centerPinMode && Array.isArray(routeStops)) {
      routeStops.forEach((st, idx) => {
        if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) return;
        const num = Number(st.order || idx + 1);
        addHtmlMarker(
          Number(st.lng),
          Number(st.lat),
          `<div style="display:flex;flex-direction:column;align-items:center;">
            <div style="width:24px;height:24px;border-radius:9999px;background:#0d0d10;border:2px solid #f4c430;color:#f4c430;font-weight:900;font-size:11px;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 10px rgba(0,0,0,0.4);">${num}</div>
          </div>`,
          'bottom'
        );
      });
    }

    if (passengerLive && Number.isFinite(passengerLive.lat) && Number.isFinite(passengerLive.lng)) {
      addHtmlMarker(
        Number(passengerLive.lng),
        Number(passengerLive.lat),
        `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
          <span style="position:absolute;width:24px;height:24px;border-radius:9999px;background:rgba(59,130,246,0.28);"></span>
          <span style="width:13px;height:13px;border-radius:9999px;background:#2563eb;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
        </div>`
      );
    }

    if (livePartner && Number.isFinite(livePartner.lat) && Number.isFinite(livePartner.lng)) {
      const liveSvg = getTopDownVehicleSvgMarkup(
        resolveMapVehicleKind(livePartner.vehicleCategoryId, livePartner.vehicle || livePartner.vehicleName),
        { accent: 'gold', sizePx: 28 }
      );
      addHtmlMarker(
        Number(livePartner.lng),
        Number(livePartner.lat),
        `<div style="display:flex;flex-direction:column;align-items:center;">
          <div>${liveSvg}</div>
          <span style="margin-top:1px;background:#0d0d10;color:#f4c430;border:1px solid rgba(244,196,48,0.7);border-radius:9999px;padding:1px 6px;font-size:9.5px;font-weight:800;white-space:nowrap;">${escapeHtml(
            livePartner.label || livePartner.vehicleName || 'LIVE'
          )}</span>
        </div>`
      );
    }

    (partnerMarkers || []).forEach((pm) => {
      if (!pm || !Number.isFinite(pm.lat) || !Number.isFinite(pm.lng)) return;
      const kind = resolveMapVehicleKind(pm.vehicleCategoryId, pm.vehicle || pm.vehicleName);
      const headingDeg = resolveMarkerHeadingDeg(String(pm.id || `${pm.lat},${pm.lng}`), pm.heading);
      const dispatchState = pm.dispatchState as 'calling' | 'viewing' | 'notified' | 'offer' | undefined;
      const accent =
        dispatchState === 'calling'
          ? 'calling'
          : dispatchState === 'viewing'
          ? 'viewing'
          : dispatchState === 'offer'
          ? 'gold'
          : 'silver';
      const vehicleSvg = getTopDownVehicleSvgMarkup(kind, { accent });
      const shortName = escapeHtml(formatShortCaptainName(pm.name));
      const pill =
        dispatchState === 'offer'
          ? `<div style="margin-bottom:2px;background:#d8f328;color:#0d0d10;border-radius:9999px;padding:1px 6px;font-size:9.5px;font-weight:900;white-space:nowrap;">${
              pm.offerAmountPkr ? `Rs ${Number(pm.offerAmountPkr).toLocaleString()} · ` : ''
            }${shortName}</div>`
          : '';
      addHtmlMarker(
        Number(pm.lng),
        Number(pm.lat),
        `<div style="display:flex;flex-direction:column;align-items:center;">
          ${pill}
          <div style="transform:rotate(${headingDeg}deg);">${vehicleSvg}</div>
        </div>`
      );
    });
  }, [pickup, dropoff, routeStops, passengerLive, livePartner, partnerMarkers, centerPinMode]);

  // Render Express Map Pakistani Traffic Signals & Bilingual Area Name Badges
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;

    overlayMarkersRef.current.forEach((mk) => mk.remove());
    overlayMarkersRef.current = [];

    const bounds = m.getBounds();
    const currentZoom = m.getZoom();

    if (showSignalsLayer && currentZoom >= 11.2) {
      const visibleSignals = PAKISTAN_TRAFFIC_SIGNALS.filter((sig) =>
        bounds ? bounds.contains([sig.lng, sig.lat]) : true
      ).slice(0, 14);

      for (const sig of visibleSignals) {
        const state = estimateSignalLightState(sig.phaseOffset, signalTick);
        const redDot = state === 'red' ? '#EF4444' : 'rgba(239,68,68,0.22)';
        const amberDot = state === 'amber' ? '#F59E0B' : 'rgba(245,158,11,0.22)';
        const greenDot = state === 'green' ? '#10B981' : 'rgba(16,185,129,0.22)';
        const el = document.createElement('div');
        el.style.pointerEvents = 'none';
        el.innerHTML = `<div style="background:#0D0D10;border:1.5px solid rgba(255,255,255,0.85);border-radius:9999px;padding:3px 4px;display:flex;flex-direction:column;gap:2px;box-shadow:0 3px 10px rgba(0,0,0,0.45);">
          <span style="width:5px;height:5px;border-radius:9999px;background:${redDot};display:block;"></span>
          <span style="width:5px;height:5px;border-radius:9999px;background:${amberDot};display:block;"></span>
          <span style="width:5px;height:5px;border-radius:9999px;background:${greenDot};display:block;"></span>
        </div>`;
        const mk = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([sig.lng, sig.lat])
          .addTo(m);
        overlayMarkersRef.current.push(mk);
      }
    }

    if (showAreaLabelsLayer && currentZoom >= 10.8) {
      const minSepDeg = currentZoom >= 15 ? 0.006 : currentZoom >= 13.5 ? 0.01 : 0.018;
      const placed: Array<{ lat: number; lng: number }> = [];
      const candidates = PAKISTAN_EXPRESS_AREA_LABELS.filter((ar) =>
        bounds ? bounds.contains([ar.lng, ar.lat]) : true
      ).sort((a, b) => a.priority - b.priority);

      for (const ar of candidates) {
        if (placed.length >= 12) break;
        if (placed.some((p) => Math.hypot(p.lat - ar.lat, p.lng - ar.lng) < minSepDeg)) continue;
        placed.push({ lat: ar.lat, lng: ar.lng });

        const cleanEn = sanitizePakistanAreaLabel(ar.en);
        const cleanUr = sanitizePakistanAreaLabel(ar.ur);
        const labelHtml =
          lang === 'ur' && cleanUr
            ? `<span style="font-weight:800;color:#F4C430;">${escapeHtml(cleanUr)}</span><span style="opacity:0.75;margin:0 3px;">·</span><span>${escapeHtml(cleanEn)}</span>`
            : cleanUr
            ? `<span style="font-weight:800;">${escapeHtml(cleanEn)}</span><span style="opacity:0.72;margin:0 3px;">·</span><span style="color:#F4C430;font-weight:700;">${escapeHtml(cleanUr)}</span>`
            : `<span style="font-weight:800;">${escapeHtml(cleanEn)}</span>`;

        const el = document.createElement('div');
        el.style.pointerEvents = 'none';
        el.innerHTML = `<div style="background:rgba(13,13,16,0.82);backdrop-filter:blur(4px);color:#ffffff;border:1px solid rgba(244,196,48,0.42);border-radius:8px;padding:2px 7px;font-size:10px;line-height:1.25;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.28);display:inline-flex;align-items:center;">${labelHtml}</div>`;
        const mk = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([ar.lng, ar.lat])
          .addTo(m);
        overlayMarkersRef.current.push(mk);
      }
    }
  }, [showSignalsLayer, showAreaLabelsLayer, signalTick, viewportRevision, lang]);

  return (
    <div className="relative w-full h-full bg-[#E8EEF3]">
      <div ref={containerRef} className="w-full h-full" />
      {loadingTiles && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-[#0D0D10]/85 text-[#F4C430] text-[10.5px] font-extrabold border border-[#F4C430]/40 shadow-md">
          {lang === 'ur' ? 'اصلی 3D عمارتیں لوڈ ہو رہی ہیں...' : 'Loading Real 3D Buildings...'}
        </div>
      )}
    </div>
  );
};
