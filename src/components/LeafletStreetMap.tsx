import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPoint, DemandHotspot } from '../types';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';
import {
  formatShortCaptainName,
  getTopDownVehicleSvgMarkup,
  resolveMapVehicleKind,
  resolveMarkerHeadingDeg,
} from '../utils/mapVehicleSvg';
import { fetchRoadRoute } from '../utils/roadRoute';

interface LeafletStreetMapProps {
  center?: [number, number];
  zoom?: number;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: Array<{ lat: number; lng: number; title?: string; order?: number }>;
  route?: any | null;
  partnerMarkers?: any[];
  partnerDisplayMode?: 'public_minimal' | 'public_category' | 'admin_full';
  onPartnerSelect?: (partner: any) => void;
  livePartner?: { lat: number; lng: number; vehicleName?: string } | null;
  passengerLive?: { lat: number; lng: number } | null;
  searchingRadarPickup?: { lat: number; lng: number } | null;
  centerPinMode?: boolean;
  zones?: any[];
  hotspots?: DemandHotspot[];
  pickMode?: string | null;
  focusTarget?: { lat: number; lng: number; zoom?: number; ts: number } | null;
  cinematicIntro?: boolean;
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onMoveStateChange?: (moving: boolean) => void;
  onLocateUser?: (lat: number, lng: number) => void;
  mapStyleMode?: 'street' | 'satellite';
  actionsRef?: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    locateMe: () => void;
  } | null>;
  className?: string;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatLeafletDriverLabel(fullName: string, plate?: string): string {
  const parts = String(fullName || 'Partner').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Partner';
  const common = new Set([
    'muhammad', 'mohammad', 'mohammed', 'md', 'malik', 'syed', 'raja',
    'chaudhry', 'ch', 'sheikh', 'haji', 'mirza', 'rana', 'sardar', 'mian', 'qazi',
  ]);
  const first = parts[0];
  if (parts.length >= 2 && common.has(first.toLowerCase())) {
    const combined = `${first[0].toUpperCase()}. ${parts[1]}`;
    return combined.length > 15 ? `${combined.slice(0, 14)}…` : combined;
  }
  if (parts.length >= 2 && `${first} ${parts[1]}`.length <= 14) {
    return `${first} ${parts[1]}`;
  }
  if (plate && first.length <= 8) {
    return `${first} · ${plate.replace(/\s+/g, '').slice(-4)}`;
  }
  return first.length > 14 ? `${first.slice(0, 13)}…` : first;
}

function resolvePublicCategoryLabel(vehicleCategoryId?: string | null, vehicleLabel?: string | null): string {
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

function formatLeafletPartnerBadge(
  pm: any,
  mode: 'public_minimal' | 'public_category' | 'admin_full'
): string {
  if (mode === 'admin_full') {
    return formatLeafletDriverLabel(pm?.name || pm?.vehicleName || pm?.vehicle || 'Partner', pm?.plate);
  }
  if (mode === 'public_category') {
    const cat = resolvePublicCategoryLabel(pm?.vehicleCategoryId, pm?.vehicle || pm?.vehicleName);
    return cat ? `PRO · ${cat}` : 'PRO';
  }
  return 'PRO';
}

export const LeafletStreetMap: React.FC<LeafletStreetMapProps> = ({
  center = [33.6844, 73.0479],
  zoom = 16,
  pickup,
  dropoff,
  routeStops = [],
  route,
  partnerMarkers = [],
  partnerDisplayMode = 'public_minimal',
  onPartnerSelect,
  livePartner,
  passengerLive,
  searchingRadarPickup = null,
  centerPinMode = false,
  focusTarget,
  cinematicIntro = false,
  onMapPick,
  onCenterChange,
  onMoveStateChange,
  onLocateUser,
  mapStyleMode = 'street',
  actionsRef,
  className = 'w-full h-full min-h-[22rem]',
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const polylineLayerRef = useRef<L.LayerGroup | null>(null);
  const radarLayerRef = useRef<L.LayerGroup | null>(null);
  const onPartnerSelectRef = useRef(onPartnerSelect);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onMapPickRef = useRef(onMapPick);
  const onLocateUserRef = useRef(onLocateUser);
  const lastFocusTsRef = useRef<number>(0);
  const lastFittedBoundsKeyRef = useRef<string>('');
  const glideTimerRef = useRef<number>(0);
  const syncedCenterRef = useRef<{ lat: number; lng: number }>({
    lat: Number.isFinite(center[0]) ? center[0] : 33.6844,
    lng: Number.isFinite(center[1]) ? center[1] : 73.0479,
  });
  const programmaticUntilRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const lastUserDragEndRef = useRef<number>(0);
  const centerPinModeRef = useRef<boolean>(centerPinMode);
  const [glidePinPhase, setGlidePinPhase] = useState<'idle' | 'gliding' | 'landed'>('idle');
  const [resolvedRoadCoords, setResolvedRoadCoords] = useState<Array<[number, number]> | null>(null);

  centerPinModeRef.current = centerPinMode;
  onPartnerSelectRef.current = onPartnerSelect;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onMapPickRef.current = onMapPick;
  onLocateUserRef.current = onLocateUser;

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const initialLat =
      searchingRadarPickup && Number.isFinite(searchingRadarPickup.lat)
        ? Number(searchingRadarPickup.lat)
        : Number.isFinite(center[0])
        ? center[0]
        : 33.6844;
    const initialLng =
      searchingRadarPickup && Number.isFinite(searchingRadarPickup.lng)
        ? Number(searchingRadarPickup.lng)
        : Number.isFinite(center[1])
        ? center[1]
        : 73.0479;
    const startZoom = cinematicIntro && !searchingRadarPickup ? Math.max(12.2, zoom - 2.8) : zoom;
    const startLat = initialLat;
    const startLng = initialLng;

    const map = L.map(mapContainerRef.current, {
      center: [startLat, startLng],
      zoom: startZoom,
      attributionControl: false,
      zoomControl: false,
      zoomSnap: 0.25,
    });

    // 100% free OpenStreetMap street tiles (never requires an API key on any domain)
    tileLayerRef.current = L.tileLayer(
      mapStyleMode === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, keepBuffer: 4 }
    ).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    polylineLayerRef.current = L.layerGroup().addTo(map);
    radarLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (centerPinModeRef.current) {
        // Keep map dragging 100% finger-controlled in centerPinMode without accidental click jumps
        return;
      }
      onMapPickRef.current?.(e.latlng.lat, e.latlng.lng);
    });

    map.on('dragstart', () => {
      isDraggingRef.current = true;
      programmaticUntilRef.current = 0;
      onMoveStateChangeRef.current?.(true);
    });

    map.on('dragend', () => {
      isDraggingRef.current = false;
      lastUserDragEndRef.current = Date.now();
      onMoveStateChangeRef.current?.(false);
      const c = map.getCenter();
      syncedCenterRef.current = { lat: c.lat, lng: c.lng };
      onCenterChangeRef.current?.(c.lat, c.lng);
    });

    map.on('moveend', () => {
      if (!centerPinModeRef.current) return;
      if (isDraggingRef.current) return;
      if (Date.now() < programmaticUntilRef.current) return;
      const c = map.getCenter();
      const prev = syncedCenterRef.current;
      if (Math.abs(c.lat - prev.lat) > 0.00008 || Math.abs(c.lng - prev.lng) > 0.00008) {
        lastUserDragEndRef.current = Date.now();
        syncedCenterRef.current = { lat: c.lat, lng: c.lng };
        onCenterChangeRef.current?.(c.lat, c.lng);
      }
    });

    mapInstanceRef.current = map;

    let introTimer = 0;
    const rafId = window.requestAnimationFrame(() => {
      try {
        map.invalidateSize({ pan: false });
        if (cinematicIntro && !searchingRadarPickup) {
          if (!centerPinMode) setGlidePinPhase('gliding');
          introTimer = window.setTimeout(() => {
            if (!mapInstanceRef.current) return;
            programmaticUntilRef.current = Date.now() + 980;
            syncedCenterRef.current = { lat: initialLat, lng: initialLng };
            map.flyTo([initialLat, initialLng], zoom, {
              animate: true,
              duration: 0.78,
              easeLinearity: 0.16,
            });
            glideTimerRef.current = window.setTimeout(() => {
              if (!centerPinMode) {
                setGlidePinPhase('landed');
                glideTimerRef.current = window.setTimeout(() => setGlidePinPhase('idle'), 320);
              } else {
                setGlidePinPhase('idle');
              }
            }, 780);
          }, 50);
        }
      } catch {
        // ignore
      }
    });

    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObs = new ResizeObserver(() => {
        try {
          map.invalidateSize({ pan: false });
        } catch {
          // ignore
        }
      });
      resizeObs.observe(mapContainerRef.current);
    }

    if (actionsRef) {
      actionsRef.current = {
        zoomIn: () => {
          try {
            map.zoomIn();
          } catch {
            // ignore
          }
        },
        zoomOut: () => {
          try {
            map.zoomOut();
          } catch {
            // ignore
          }
        },
        locateMe: () => {
          if (typeof navigator === 'undefined' || !navigator.geolocation) return;
          const applyPos = (pos: GeolocationPosition) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            programmaticUntilRef.current = Date.now() + 900;
            syncedCenterRef.current = { lat, lng };
            try {
              map.flyTo([lat, lng], Math.max(map.getZoom(), 16), { animate: true, duration: 0.6 });
            } catch {
              // ignore
            }
            onLocateUserRef.current?.(lat, lng);
            if (centerPinModeRef.current) {
              onCenterChangeRef.current?.(lat, lng);
            }
          };
          navigator.geolocation.getCurrentPosition(
            applyPos,
            (err) => {
              if (err.code === err.PERMISSION_DENIED) return;
              navigator.geolocation.getCurrentPosition(
                applyPos,
                () => {
                  // ignore final failure
                },
                { enableHighAccuracy: false, timeout: 10000, maximumAge: 180000 }
              );
            },
            { enableHighAccuracy: true, timeout: 7500, maximumAge: 10000 }
          );
        },
      };
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      if (introTimer) window.clearTimeout(introTimer);
      if (glideTimerRef.current) window.clearTimeout(glideTimerRef.current);
      resizeObs?.disconnect();
      if (actionsRef) actionsRef.current = null;
      tileLayerRef.current = null;
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Switch between 100% free OpenStreetMap street tiles and Satellite imagery smoothly
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const nextUrl =
      mapStyleMode === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    if (tileLayerRef.current) {
      try {
        map.removeLayer(tileLayerRef.current);
      } catch {
        // ignore
      }
    }
    tileLayerRef.current = L.tileLayer(nextUrl, {
      maxZoom: 19,
      keepBuffer: 4,
    }).addTo(map);
  }, [mapStyleMode]);

  // Automatically upgrade any 2-point straight fallback route into a real curved road route via OSRM
  useEffect(() => {
    const incomingCoords = route?.coordinates || route?.route_polyline;
    if (Array.isArray(incomingCoords) && incomingCoords.length > 2) {
      setResolvedRoadCoords(null);
      return;
    }
    if (
      !pickup ||
      !dropoff ||
      !Number.isFinite(pickup.lat) ||
      !Number.isFinite(pickup.lng) ||
      !Number.isFinite(dropoff.lat) ||
      !Number.isFinite(dropoff.lng) ||
      centerPinMode
    ) {
      setResolvedRoadCoords(null);
      return;
    }

    let cancelled = false;
    fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng).then((res) => {
      if (!cancelled && res && res.coordinates.length > 2) {
        setResolvedRoadCoords(res.coordinates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    route?.coordinates?.length,
    centerPinMode,
  ]);

  // Lock camera cleanly onto the REAL pickup point when Searching Radar is active
  useEffect(() => {
    const map = mapInstanceRef.current;
    const radarGroup = radarLayerRef.current;
    if (!map || !radarGroup) return;

    radarGroup.clearLayers();
    if (
      !searchingRadarPickup ||
      !Number.isFinite(searchingRadarPickup.lat) ||
      !Number.isFinite(searchingRadarPickup.lng)
    ) {
      return;
    }

    const rLat = Number(searchingRadarPickup.lat);
    const rLng = Number(searchingRadarPickup.lng);

    L.circle([rLat, rLng], {
      radius: 1100,
      color: '#10b981',
      weight: 1.5,
      opacity: 0.55,
      fillColor: '#10b981',
      fillOpacity: 0.08,
    }).addTo(radarGroup);

    L.circle([rLat, rLng], {
      radius: 480,
      color: '#f4c430',
      weight: 2,
      opacity: 0.75,
      fillColor: '#f4c430',
      fillOpacity: 0.14,
    }).addTo(radarGroup);

    programmaticUntilRef.current = Date.now() + 1200;
    map.setView([rLat, rLng], 14.5, { animate: true });

    const t1 = window.setTimeout(() => {
      if (!mapInstanceRef.current) return;
      programmaticUntilRef.current = Date.now() + 900;
      map.flyTo([rLat, rLng], 13.75, { animate: true, duration: 0.9 });
    }, 3200);

    return () => {
      window.clearTimeout(t1);
    };
  }, [searchingRadarPickup?.lat, searchingRadarPickup?.lng]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !focusTarget || searchingRadarPickup) return;
    if (focusTarget.ts && focusTarget.ts === lastFocusTsRef.current) return;
    lastFocusTsRef.current = focusTarget.ts || Date.now();
    const targetLat = Number(focusTarget.lat);
    const targetLng = Number(focusTarget.lng);
    if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) return;
    const targetZoom = focusTarget.zoom || zoom || 16;
    if (glideTimerRef.current) window.clearTimeout(glideTimerRef.current);
    try {
      programmaticUntilRef.current = Date.now() + 920;
      syncedCenterRef.current = { lat: targetLat, lng: targetLng };
      if (!centerPinMode) setGlidePinPhase('gliding');
      map.flyTo([targetLat, targetLng], targetZoom, {
        animate: true,
        duration: 0.65,
        easeLinearity: 0.16,
      });
      glideTimerRef.current = window.setTimeout(() => {
        if (!centerPinMode) {
          setGlidePinPhase('landed');
          glideTimerRef.current = window.setTimeout(() => setGlidePinPhase('idle'), 320);
        } else {
          setGlidePinPhase('idle');
        }
      }, 660);
    } catch {
      map.setView([targetLat, targetLng], targetZoom);
      setGlidePinPhase('idle');
    }
  }, [focusTarget?.ts, focusTarget?.lat, focusTarget?.lng, focusTarget?.zoom, zoom, searchingRadarPickup, centerPinMode]);

  // In centerPinMode, the user owns 100% of map dragging — intentional camera jumps use focusTarget only.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !centerPinMode || searchingRadarPickup || isDraggingRef.current) return;
    const cur = map.getCenter();
    syncedCenterRef.current = { lat: cur.lat, lng: cur.lng };
  }, [centerPinMode, searchingRadarPickup]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = markersLayerRef.current;
    const polyGroup = polylineLayerRef.current;
    if (!map || !layerGroup || !polyGroup) return;

    layerGroup.clearLayers();
    polyGroup.clearLayers();

    const latLngs: Array<[number, number]> = [];

    if (pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)) {
      const pLat = Number(pickup.lat);
      const pLng = Number(pickup.lng);
      latLngs.push([pLat, pLng]);
      if (glidePinPhase === 'idle' && !centerPinMode) {
        const greenIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="position:relative;width:28px;height:44px;pointer-events:auto;">
            <div style="position:absolute;left:14px;top:40px;width:0;height:0;">
              <span class="pr-pin-ground-ripple" style="position:absolute;left:0;top:0;width:16px;height:16px;border-radius:9999px;border:1px solid rgba(52,211,153,0.85);background:rgba(52,211,153,0.2);"></span>
              <span style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:7px;height:7px;border-radius:9999px;background:#10b981;border:1.5px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.35);"></span>
              <div style="position:absolute;left:0;bottom:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;">
                <div class="pr-pin-head-pickup" style="width:22px;height:22px;border-radius:9999px;border:1.75px solid #ffffff;display:flex;align-items:center;justify-content:center;">
                  <span class="pr-pin-bulb-core" style="width:8px;height:8px;border-radius:9999px;background:#ffffff;box-shadow:0 0 8px 2px rgba(255,255,255,0.95);"></span>
                </div>
                <div style="width:2px;height:18px;background:linear-gradient(to bottom,#10b981,#047857,#18181b);border-radius:0 0 9999px 9999px;margin-top:-1px;"></div>
              </div>
            </div>
          </div>`,
          iconSize: [28, 44],
          iconAnchor: [14, 40],
        });
        L.marker([pLat, pLng], { icon: greenIcon, zIndexOffset: 650 })
          .addTo(layerGroup)
          .bindPopup(`<b>Pickup:</b> ${escapeHtml(pickup.label || 'Pickup Location')}`);
      }
    }

    if (dropoff && Number.isFinite(dropoff.lat) && Number.isFinite(dropoff.lng)) {
      const dLat = Number(dropoff.lat);
      const dLng = Number(dropoff.lng);
      latLngs.push([dLat, dLng]);
      if (!centerPinMode) {
        const redIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="position:relative;width:28px;height:44px;pointer-events:auto;">
            <div style="position:absolute;left:14px;top:40px;width:0;height:0;">
              <span style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:7px;height:7px;border-radius:9999px;background:#f43f5e;border:1.5px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.35);"></span>
              <div style="position:absolute;left:0;bottom:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;">
                <div class="pr-pin-head-dropoff" style="width:22px;height:22px;border-radius:9999px;border:1.75px solid #ffffff;display:flex;align-items:center;justify-content:center;">
                  <span class="pr-pin-bulb-core" style="width:8px;height:8px;border-radius:9999px;background:#ffffff;box-shadow:0 0 8px 2px rgba(255,255,255,0.95);"></span>
                </div>
                <div style="width:2px;height:18px;background:linear-gradient(to bottom,#f43f5e,#be123c,#18181b);border-radius:0 0 9999px 9999px;margin-top:-1px;"></div>
              </div>
            </div>
          </div>`,
          iconSize: [28, 44],
          iconAnchor: [14, 40],
        });
        L.marker([dLat, dLng], { icon: redIcon, zIndexOffset: 620 })
          .addTo(layerGroup)
          .bindPopup(`<b>Drop-off:</b> ${escapeHtml(dropoff.label || 'Drop-off Location')}`);
      }
    }

    if (Array.isArray(routeStops) && routeStops.length > 0 && !centerPinMode) {
      routeStops.forEach((st, idx) => {
        if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lng)) return;
        const num = Number(st.order || idx + 1);
        const stopIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="width:26px;height:26px;border-radius:9999px;background:#0d0d10;border:2px solid #f4c430;color:#f4c430;font-weight:900;font-size:11px;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 10px rgba(0,0,0,0.35);">${num}</div>
            <div style="width:2px;height:8px;background:#0d0d10;margin-top:-1px;"></div>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker([Number(st.lat), Number(st.lng)], { icon: stopIcon, zIndexOffset: 615 })
          .addTo(layerGroup)
          .bindPopup(`<b>Stop #${num}:</b> ${escapeHtml(st.title || (st as any).label || 'Route Stop')}`);
      });
    }

    if (passengerLive && Number.isFinite(passengerLive.lat) && Number.isFinite(passengerLive.lng)) {
      const paxIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%);">
          <span style="position:absolute;width:24px;height:24px;border-radius:9999px;background:rgba(59,130,246,0.28);"></span>
          <span style="width:13px;height:13px;border-radius:9999px;background:#2563eb;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([passengerLive.lat, passengerLive.lng], { icon: paxIcon, zIndexOffset: 645 }).addTo(layerGroup);
    }

    if (livePartner && Number.isFinite(livePartner.lat) && Number.isFinite(livePartner.lng)) {
      const liveSvg = getTopDownVehicleSvgMarkup(
        resolveMapVehicleKind((livePartner as any).vehicleCategoryId, livePartner.vehicleName),
        { accent: 'gold', sizePx: 28 }
      );
      const carIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div>${liveSvg}</div>
          <span style="margin-top:1px;background:#0d0d10;color:#f4c430;border:1px solid rgba(244,196,48,0.7);border-radius:9999px;padding:1px 6px;font-size:9.5px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${escapeHtml(livePartner.vehicleName || 'LIVE')}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([livePartner.lat, livePartner.lng], { icon: carIcon, zIndexOffset: 650 }).addTo(layerGroup);
      latLngs.push([livePartner.lat, livePartner.lng]);
    }

    partnerMarkers.forEach((pm) => {
      if (pm && Number.isFinite(pm.lat) && Number.isFinite(pm.lng)) {
        const isAdmin = partnerDisplayMode === 'admin_full';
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

        let statusPillHtml = '';
        if (!isAdmin && dispatchState === 'calling') {
          statusPillHtml = `<div style="margin-bottom:3px;background:rgba(6,95,70,0.95);color:#ffffff;border:1px solid #34d399;border-radius:9999px;padding:2px 7px;font-size:9.5px;font-weight:800;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.32);display:inline-flex;align-items:center;gap:4px;"><span style="width:6px;height:6px;border-radius:9999px;background:#34d399;display:inline-block;"></span>Calling · ${shortName}</div>`;
        } else if (!isAdmin && dispatchState === 'viewing') {
          statusPillHtml = `<div style="margin-bottom:3px;background:rgba(255,255,255,0.96);color:#0d0d10;border:1px solid rgba(217,119,6,0.65);border-radius:9999px;padding:2px 7px;font-size:9.5px;font-weight:800;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.22);display:inline-flex;align-items:center;gap:4px;"><span style="width:6px;height:6px;border-radius:9999px;background:#f59e0b;display:inline-block;"></span>Viewing · ${shortName}</div>`;
        } else if (!isAdmin && dispatchState === 'offer') {
          const offerAmt = pm.offerAmountPkr ? `Rs ${Number(pm.offerAmountPkr).toLocaleString()} · ` : '';
          statusPillHtml = `<div style="margin-bottom:3px;background:#d8f328;color:#0d0d10;border:1px solid #84cc16;border-radius:9999px;padding:2px 7px;font-size:9.5px;font-weight:900;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.25);">${escapeHtml(offerAmt)}${shortName}</div>`;
        }

        const adminBadgeHtml = isAdmin
          ? `<span style="margin-top:2px;background:rgba(13,13,16,0.92);color:#f4c430;border:1px solid rgba(244,196,48,0.55);border-radius:5px;padding:1px 5px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${escapeHtml(formatLeafletPartnerBadge(pm, partnerDisplayMode))}</span>`
          : '';

        const pIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:${isAdmin ? 'pointer' : 'default'};">
            ${statusPillHtml}
            <div style="transform:rotate(${headingDeg}deg);transition:transform 0.4s ease;">${vehicleSvg}</div>
            ${adminBadgeHtml}
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        const marker = L.marker([pm.lat, pm.lng], {
          icon: pIcon,
          zIndexOffset: dispatchState === 'offer' ? 640 : dispatchState === 'calling' || dispatchState === 'viewing' ? 610 : 400,
        }).addTo(layerGroup);
        if (isAdmin) {
          marker.on('click', () => {
            onPartnerSelectRef.current?.(pm);
          });
          if (!onPartnerSelectRef.current) {
            marker.bindPopup(
              `<b>${escapeHtml(pm.name || 'Pro Partner')}</b><br/>${escapeHtml(pm.vehicle || pm.vehicleName || '')}${pm.phone ? `<br/>${escapeHtml(pm.phone)}` : ''}`
            );
          }
        }
      }
    });

    const rawPolyCoords = route?.coordinates || route?.route_polyline;
    const effectiveRoadCoords: Array<[number, number]> | null =
      Array.isArray(rawPolyCoords) && rawPolyCoords.length > 2
        ? rawPolyCoords.map((pt: any) => [Number(pt[0]), Number(pt[1])] as [number, number])
        : resolvedRoadCoords && resolvedRoadCoords.length > 2
        ? resolvedRoadCoords
        : null;

    if (effectiveRoadCoords && effectiveRoadCoords.length >= 2) {
      // Soft dark-navy outer casing + crisp navigation blue road line
      L.polyline(effectiveRoadCoords, { color: '#1e3a8a', weight: 8, opacity: 0.35, lineCap: 'round', lineJoin: 'round' }).addTo(polyGroup);
      L.polyline(effectiveRoadCoords, { color: '#2563eb', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(polyGroup);

      if (!searchingRadarPickup && !centerPinMode) {
        const boundsKey = `${effectiveRoadCoords[0][0].toFixed(3)},${effectiveRoadCoords[0][1].toFixed(3)}:${effectiveRoadCoords[effectiveRoadCoords.length - 1][0].toFixed(3)},${effectiveRoadCoords[effectiveRoadCoords.length - 1][1].toFixed(3)}:${effectiveRoadCoords.length}`;
        if (lastFittedBoundsKeyRef.current !== boundsKey) {
          lastFittedBoundsKeyRef.current = boundsKey;
          try {
            programmaticUntilRef.current = Date.now() + 900;
            map.fitBounds(L.latLngBounds(effectiveRoadCoords), {
              paddingTopLeft: [40, 78],
              paddingBottomRight: [40, 96],
              maxZoom: 15.5,
              animate: true,
            });
          } catch {
            // ignore fitBounds errors
          }
        }
      }
    } else if (latLngs.length >= 2) {
      // Subtle dashed preview while road route resolves (<1s)
      L.polyline(latLngs, { color: '#2563eb', weight: 4, opacity: 0.65, dashArray: '6, 8' }).addTo(polyGroup);
      if (!searchingRadarPickup && !centerPinMode) {
        const boundsKey = `${latLngs[0][0].toFixed(3)},${latLngs[0][1].toFixed(3)}:${latLngs[1][0].toFixed(3)},${latLngs[1][1].toFixed(3)}:preview`;
        if (lastFittedBoundsKeyRef.current !== boundsKey) {
          lastFittedBoundsKeyRef.current = boundsKey;
          try {
            programmaticUntilRef.current = Date.now() + 900;
            map.fitBounds(L.latLngBounds(latLngs), {
              paddingTopLeft: [40, 78],
              paddingBottomRight: [40, 96],
              maxZoom: 15,
              animate: true,
            });
          } catch {
            // ignore
          }
        }
      }
    }
  }, [
    pickup,
    dropoff,
    routeStops,
    route,
    resolvedRoadCoords,
    livePartner,
    passengerLive,
    partnerMarkers,
    partnerDisplayMode,
    searchingRadarPickup,
    centerPinMode,
    glidePinPhase,
  ]);

  return (
    <div className={`relative ${className}`}>
      <div
        ref={mapContainerRef}
        className={`w-full h-full z-10 ${cinematicIntro ? 'pr-map-cinema-enter' : ''} ${
          mapStyleMode !== 'satellite'
            ? '[&_.leaflet-tile-pane]:brightness-[1.04] [&_.leaflet-tile-pane]:saturate-[0.55] [&_.leaflet-tile-pane]:contrast-[0.94]'
            : ''
        }`}
      />
      {!centerPinMode && glidePinPhase !== 'idle' && (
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
    </div>
  );
};
