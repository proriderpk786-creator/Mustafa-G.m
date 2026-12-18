import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPoint, DemandHotspot } from '../types';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';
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
  route,
  partnerMarkers = [],
  partnerDisplayMode = 'public_minimal',
  onPartnerSelect,
  livePartner,
  searchingRadarPickup = null,
  centerPinMode = false,
  focusTarget,
  cinematicIntro = false,
  onMapPick,
  onCenterChange,
  onMoveStateChange,
  className = 'w-full h-full min-h-[22rem]',
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const polylineLayerRef = useRef<L.LayerGroup | null>(null);
  const radarLayerRef = useRef<L.LayerGroup | null>(null);
  const onPartnerSelectRef = useRef(onPartnerSelect);
  const onCenterChangeRef = useRef(onCenterChange);
  const onMoveStateChangeRef = useRef(onMoveStateChange);
  const onMapPickRef = useRef(onMapPick);
  const lastFocusTsRef = useRef<number>(0);
  const lastFittedBoundsKeyRef = useRef<string>('');
  const glideTimerRef = useRef<number>(0);
  const syncedCenterRef = useRef<{ lat: number; lng: number }>({
    lat: Number.isFinite(center[0]) ? center[0] : 33.6844,
    lng: Number.isFinite(center[1]) ? center[1] : 73.0479,
  });
  const programmaticUntilRef = useRef<number>(0);
  const [glidePinPhase, setGlidePinPhase] = useState<'idle' | 'gliding' | 'landed'>('idle');
  const [resolvedRoadCoords, setResolvedRoadCoords] = useState<Array<[number, number]> | null>(null);

  onPartnerSelectRef.current = onPartnerSelect;
  onCenterChangeRef.current = onCenterChange;
  onMoveStateChangeRef.current = onMoveStateChange;
  onMapPickRef.current = onMapPick;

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
    const startZoom = cinematicIntro && !searchingRadarPickup ? Math.max(10, zoom - 4.5) : zoom;
    const startLat = cinematicIntro && !searchingRadarPickup ? initialLat + 0.032 : initialLat;
    const startLng = cinematicIntro && !searchingRadarPickup ? initialLng - 0.042 : initialLng;

    const map = L.map(mapContainerRef.current, {
      center: [startLat, startLng],
      zoom: startZoom,
      attributionControl: false,
      zoomControl: false,
      zoomSnap: 0.25,
    });

    // Clean, high-contrast street tiles (Carto Voyager) with automatic OSM fallback on tile error
    const primaryTiles = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      {
        maxZoom: 19,
        subdomains: ['a', 'b', 'c', 'd'],
      }
    );
    let fallbackAdded = false;
    primaryTiles.on('tileerror', () => {
      if (fallbackAdded || !mapInstanceRef.current) return;
      fallbackAdded = true;
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        subdomains: ['a', 'b', 'c'],
      }).addTo(map);
    });
    primaryTiles.addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    polylineLayerRef.current = L.layerGroup().addTo(map);
    radarLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapPickRef.current?.(e.latlng.lat, e.latlng.lng);
    });

    map.on('dragstart', () => {
      onMoveStateChangeRef.current?.(true);
    });

    map.on('dragend', () => {
      onMoveStateChangeRef.current?.(false);
      if (Date.now() < programmaticUntilRef.current) return;
      const c = map.getCenter();
      syncedCenterRef.current = { lat: c.lat, lng: c.lng };
      onCenterChangeRef.current?.(c.lat, c.lng);
    });

    mapInstanceRef.current = map;

    let introTimer = 0;
    const rafId = window.requestAnimationFrame(() => {
      try {
        map.invalidateSize({ pan: false });
        if (cinematicIntro && !searchingRadarPickup) {
          setGlidePinPhase('gliding');
          introTimer = window.setTimeout(() => {
            if (!mapInstanceRef.current) return;
            programmaticUntilRef.current = Date.now() + 950;
            syncedCenterRef.current = { lat: initialLat, lng: initialLng };
            map.flyTo([initialLat, initialLng], zoom, {
              animate: true,
              duration: 0.85,
              easeLinearity: 0.14,
            });
            glideTimerRef.current = window.setTimeout(() => {
              setGlidePinPhase('landed');
              glideTimerRef.current = window.setTimeout(() => setGlidePinPhase('idle'), 440);
            }, 850);
          }, 60);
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

    return () => {
      window.cancelAnimationFrame(rafId);
      if (introTimer) window.clearTimeout(introTimer);
      if (glideTimerRef.current) window.clearTimeout(glideTimerRef.current);
      resizeObs?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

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
      const cur = map.getCenter();
      const distDeg = Math.hypot(targetLat - cur.lat, targetLng - cur.lng);
      programmaticUntilRef.current = Date.now() + 920;
      syncedCenterRef.current = { lat: targetLat, lng: targetLng };
      if (distDeg < 0.006 && centerPinMode) {
        map.setView([targetLat + 0.0095, targetLng - 0.019], Math.max(13.5, targetZoom - 1.5), {
          animate: false,
        });
      }
      setGlidePinPhase('gliding');
      map.flyTo([targetLat, targetLng], targetZoom, {
        animate: true,
        duration: 0.8,
        easeLinearity: 0.14,
      });
      glideTimerRef.current = window.setTimeout(() => {
        setGlidePinPhase('landed');
        glideTimerRef.current = window.setTimeout(() => setGlidePinPhase('idle'), 440);
      }, 810);
    } catch {
      map.setView([targetLat, targetLng], targetZoom);
      setGlidePinPhase('idle');
    }
  }, [focusTarget?.ts, focusTarget?.lat, focusTarget?.lng, focusTarget?.zoom, zoom, searchingRadarPickup, centerPinMode]);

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
      const greenIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:#16a34a;width:24px;height:24px;border-radius:50%;border:3px solid white;box-shadow:0 4px 10px rgba(0,0,0,0.38);"></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([pLat, pLng], { icon: greenIcon })
        .addTo(layerGroup)
        .bindPopup(`<b>Pickup:</b> ${escapeHtml(pickup.label || 'Pickup Location')}`);
    }

    if (dropoff && Number.isFinite(dropoff.lat) && Number.isFinite(dropoff.lng)) {
      const dLat = Number(dropoff.lat);
      const dLng = Number(dropoff.lng);
      latLngs.push([dLat, dLng]);
      const redIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:#dc2626;width:24px;height:24px;border-radius:50%;border:3px solid white;box-shadow:0 4px 10px rgba(0,0,0,0.38);"></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([dLat, dLng], { icon: redIcon })
        .addTo(layerGroup)
        .bindPopup(`<b>Drop-off:</b> ${escapeHtml(dropoff.label || 'Drop-off Location')}`);
    }

    if (livePartner && Number.isFinite(livePartner.lat) && Number.isFinite(livePartner.lng)) {
      const carIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:#f4c430;color:#0d0d10;font-weight:bold;padding:4px 8px;border-radius:8px;border:2px solid #0d0d10;box-shadow:0 4px 6px rgba(0,0,0,0.3);font-size:11px;white-space:nowrap;">🚗 ${escapeHtml(livePartner.vehicleName || 'Pro Partner')}</div>`,
        iconSize: [80, 32],
        iconAnchor: [40, 16],
      });
      L.marker([livePartner.lat, livePartner.lng], { icon: carIcon }).addTo(layerGroup);
      latLngs.push([livePartner.lat, livePartner.lng]);
    }

    partnerMarkers.forEach((pm) => {
      if (pm && Number.isFinite(pm.lat) && Number.isFinite(pm.lng)) {
        const label = escapeHtml(formatLeafletPartnerBadge(pm, partnerDisplayMode));
        const borderCol = pm.isBusy ? '#f59e0b' : '#f4c430';
        const isAdmin = partnerDisplayMode === 'admin_full';
        const pIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:${isAdmin ? 'pointer' : 'default'};">
            <div style="background:#0d0d10;color:${borderCol};width:28px;height:28px;border-radius:10px;border:2px solid ${borderCol};display:flex;align-items:center;justify-content:center;font-size:13px;box-shadow:0 4px 10px rgba(0,0,0,0.45);">🚗</div>
            <span style="margin-top:2px;background:rgba(13,13,16,0.92);color:#f4c430;border:1px solid rgba(244,196,48,0.55);border-radius:5px;padding:1px 5px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${label}</span>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        const marker = L.marker([pm.lat, pm.lng], { icon: pIcon }).addTo(layerGroup);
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
    route,
    resolvedRoadCoords,
    livePartner,
    partnerMarkers,
    partnerDisplayMode,
    searchingRadarPickup,
    centerPinMode,
  ]);

  return (
    <div className={`relative ${className}`}>
      <div ref={mapContainerRef} className={`w-full h-full z-10 ${cinematicIntro ? 'pr-map-cinema-enter' : ''}`} />
      {glidePinPhase !== 'idle' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full z-30 flex flex-col items-center"
        >
          <div className="flex flex-col items-center">
            <div className="w-8 h-8 rounded-full bg-[#15803D] border-[2.5px] border-white shadow-[0_8px_20px_rgba(0,0,0,0.36)] flex items-center justify-center ring-2 ring-[#F4C430]/75">
              <span className="w-2.5 h-2.5 rounded-full bg-white shadow-inner" />
            </div>
            <div className="w-[3px] h-3 bg-gradient-to-b from-[#15803D] to-[#0D0D10] rounded-b-full -mt-0.5 shadow-sm" />
          </div>
          <div className="relative flex items-center justify-center -mt-1">
            <span className="block w-3 h-1.5 rounded-full bg-black/35 blur-[1px] opacity-80" />
            {glidePinPhase === 'landed' && (
              <span className="absolute w-10 h-10 rounded-full border-2 border-emerald-500 bg-emerald-400/20 animate-ping" />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
