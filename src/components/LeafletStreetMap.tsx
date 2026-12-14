import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPoint, DemandHotspot } from '../types';

interface LeafletStreetMapProps {
  center?: [number, number];
  zoom?: number;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  routeStops?: Array<{ lat: number; lng: number; title?: string; order?: number }>;
  route?: any | null;
  partnerMarkers?: any[];
  onPartnerSelect?: (partner: any) => void;
  livePartner?: { lat: number; lng: number; vehicleName?: string } | null;
  passengerLive?: { lat: number; lng: number } | null;
  zones?: any[];
  hotspots?: DemandHotspot[];
  pickMode?: string | null;
  onMapPick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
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

export const LeafletStreetMap: React.FC<LeafletStreetMapProps> = ({
  center = [33.6844, 73.0479],
  zoom = 16,
  pickup,
  dropoff,
  routeStops = [],
  route,
  partnerMarkers = [],
  onPartnerSelect,
  livePartner,
  passengerLive,
  pickMode,
  onMapPick,
  onCenterChange,
  className = 'w-full h-full min-h-[22rem]',
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const polylineLayerRef = useRef<L.Polyline | null>(null);
  const onPartnerSelectRef = useRef(onPartnerSelect);
  onPartnerSelectRef.current = onPartnerSelect;

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const lat = Number.isFinite(center[0]) ? center[0] : 33.6844;
    const lng = Number.isFinite(center[1]) ? center[1] : 73.0479;

    const map = L.map(mapContainerRef.current, {
      center: [lat, lng],
      zoom: zoom,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: ['a', 'b', 'c'],
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    markersLayerRef.current = layerGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (onMapPick) {
        onMapPick(e.latlng.lat, e.latlng.lng);
      }
    });

    map.on('dragend', () => {
      const c = map.getCenter();
      onCenterChange?.(c.lat, c.lng);
    });

    mapInstanceRef.current = map;

    const rafId = window.requestAnimationFrame(() => {
      try {
        map.invalidateSize({ pan: false });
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
      resizeObs?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = markersLayerRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    if (polylineLayerRef.current) {
      polylineLayerRef.current.remove();
      polylineLayerRef.current = null;
    }

    const latLngs: L.LatLngExpression[] = [];

    if (pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)) {
      const pLat = Number(pickup.lat);
      const pLng = Number(pickup.lng);
      latLngs.push([pLat, pLng]);
      const greenIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color:#16a34a;width:26px;height:26px;border-radius:50%;border:3px solid white;box-shadow:0 4px 8px rgba(0,0,0,0.4);"></div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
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
        html: `<div style="background-color:#dc2626;width:26px;height:26px;border-radius:50%;border:3px solid white;box-shadow:0 4px 8px rgba(0,0,0,0.4);"></div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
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
        const label = escapeHtml(formatLeafletDriverLabel(pm.name || pm.vehicleName || 'Partner', pm.plate));
        const borderCol = pm.isBusy ? '#f59e0b' : '#f4c430';
        const pIcon = L.divIcon({
          className: 'custom-div-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;">
            <div style="background:#0d0d10;color:${borderCol};width:28px;height:28px;border-radius:10px;border:2px solid ${borderCol};display:flex;align-items:center;justify-content:center;font-size:13px;box-shadow:0 4px 10px rgba(0,0,0,0.45);">🚗</div>
            <span style="margin-top:2px;background:rgba(13,13,16,0.92);color:#f4c430;border:1px solid rgba(244,196,48,0.55);border-radius:5px;padding:1px 5px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${label}</span>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        const marker = L.marker([pm.lat, pm.lng], { icon: pIcon }).addTo(layerGroup);
        marker.on('click', () => {
          onPartnerSelectRef.current?.(pm);
        });
        if (!onPartnerSelectRef.current) {
          marker.bindPopup(
            `<b>${escapeHtml(pm.name || 'Pro Partner')}</b><br/>${escapeHtml(pm.vehicle || pm.vehicleName || '')}${pm.phone ? `<br/>${escapeHtml(pm.phone)}` : ''}`
          );
        }
      }
    });

    const polyCoords = route?.coordinates || route?.route_polyline;
    if (Array.isArray(polyCoords) && polyCoords.length >= 2) {
      const formatted = polyCoords.map((pt: any) => [Number(pt[0]), Number(pt[1])] as [number, number]);
      const polyline = L.polyline(formatted, { color: '#2563eb', weight: 6, opacity: 0.9 }).addTo(map);
      polylineLayerRef.current = polyline;
    } else if (latLngs.length >= 2) {
      const polyline = L.polyline(latLngs, { color: '#2563eb', weight: 6, opacity: 0.9, dashArray: '6, 6' }).addTo(map);
      polylineLayerRef.current = polyline;
    }
  }, [pickup, dropoff, route, livePartner, partnerMarkers]);

  return <div ref={mapContainerRef} className={`${className} z-10`} />;
};
