import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  Power,
  Route as RouteIcon,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatVehicleLabel, tr, trDay, trService } from '../i18n/translations';
import type {
  DriverRoute,
  DriverRouteSeat,
  DriverRouteStop,
  FleetCategory,
  Language,
  MapPoint,
  PartnerDocument,
  PartnerProfile,
  RouteResult,
  SeatGender,
} from '../types';
import { apiRequest } from '../utils/api';
import {
  extractShortAreaName,
  formatShortcutDaysRange,
  formatSimpleTimeRange,
  getGoogleMapsRouteUrl,
  triggerExternalUrl,
} from '../utils/bookingExpiry';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';
import { VehicleImage } from './BrandMark';
import { LocationAutocomplete, reverseGeocodePakistan } from './LocationAutocomplete';
import { SeatMapSelector, normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap, type MapFocusTarget } from './StreetMap';

interface PartnerRoutesPanelProps {
  lang?: Language;
  profile: PartnerProfile;
  documents?: PartnerDocument[];
  fleetCategories?: FleetCategory[];
  onRefreshDashboard?: () => Promise<void> | void;
}

type PinSlotTarget = 'pickup1' | 'pickup2' | 'pickup3' | 'pickup4' | 'end';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SERVICE_OPTIONS: Array<{ id: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing'; en: string; ur: string }> = [
  { id: 'pick_and_drop', en: 'Pick & Drop', ur: 'پِک اینڈ ڈراپ' },
  { id: 'ride_sharing', en: 'Ride Sharing', ur: 'رائیڈ شیئرنگ' },
  { id: 'fuel_sharing', en: 'Fuel Sharing', ur: 'فیول شیئرنگ' },
];

function generateTimeOptions(): string[] {
  const opts: string[] = [];
  for (let mins = 5 * 60; mins <= 23 * 60 + 30; mins += 15) {
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    opts.push(`${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`);
  }
  return opts;
}

const TIME_OPTIONS = generateTimeOptions();

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function getSlotLabel(slot: PinSlotTarget, lang: Language): string {
  if (slot === 'pickup1') return tr(lang, 'Pickup 1 Location', 'پہلا پک اپ مقام');
  if (slot === 'pickup2') return tr(lang, 'Pickup 2 Location', 'دوسرا پک اپ مقام');
  if (slot === 'pickup3') return tr(lang, 'Pickup 3 Location', 'تیسرا پک اپ مقام');
  if (slot === 'pickup4') return tr(lang, 'Pickup 4 Location', 'چوتھا پک اپ مقام');
  return tr(lang, 'Final End Point', 'آخری منزل (اینڈ پوائنٹ)');
}

function buildSeatStatusSummary(seats: DriverRouteSeat[], totalSeats: number) {
  const grid = normalizeSeatGrid(seats, totalSeats);
  const avail = grid.filter((s) => s.status === 'available').length;
  const ladies = grid.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
  const gents = grid.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
  return { grid, avail, ladies, gents };
}

export const PartnerRoutesPanel: React.FC<PartnerRoutesPanelProps> = ({
  lang = 'en',
  profile,
  documents = [],
  fleetCategories = [],
  onRefreshDashboard,
}) => {
  const toast = useToast();
  const { isDark } = useTheme();
  const {
    firebaseUser,
    myPartnerRoutes,
    myPartnerDocsCloud,
    syncDriverRouteToFirestore,
    toggleDriverRouteSeatInFirestore,
    toggleDriverRouteActiveInFirestore,
    deleteDriverRouteFromFirestore,
  } = useFirebase();

  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);

  // Saved Route Multi-Step Guide Modal
  const [guideRouteId, setGuideRouteId] = useState<string | null>(null);
  const [guideStep, setGuideStep] = useState<1 | 2 | 3>(1);

  // Map Pin Picker Modal State (for Pickup 1..4 & End Point)
  const [pinTarget, setPinTarget] = useState<PinSlotTarget | null>(null);
  const [pinDraft, setPinDraft] = useState<MapPoint | null>(null);
  const [pinFocus, setPinFocus] = useState<MapFocusTarget | null>(null);
  const [pinMoving, setPinMoving] = useState(false);
  const [pinResolving, setPinResolving] = useState(false);
  const pinReverseSeqRef = useRef(0);
  const pinTimerRef = useRef<number | null>(null);

  // Editor State: Explicit 4 Pickups + End Point + Return Timings + 5-Seat Cabin
  const [title, setTitle] = useState('');
  const [serviceTypes, setServiceTypes] = useState<Array<'pick_and_drop' | 'ride_sharing' | 'fuel_sharing'>>([
    'pick_and_drop',
    'ride_sharing',
    'fuel_sharing',
  ]);
  const [pickup1Point, setPickup1Point] = useState<MapPoint | null>(null);
  const [pickup1Time, setPickup1Time] = useState('08:30 AM');
  const [pickup2Point, setPickup2Point] = useState<MapPoint | null>(null);
  const [pickup2Time, setPickup2Time] = useState('08:40 AM');
  const [pickup3Point, setPickup3Point] = useState<MapPoint | null>(null);
  const [pickup3Time, setPickup3Time] = useState('08:50 AM');
  const [pickup4Point, setPickup4Point] = useState<MapPoint | null>(null);
  const [pickup4Time, setPickup4Time] = useState('09:00 AM');
  const [endPoint, setEndPoint] = useState<MapPoint | null>(null);
  const [endArrivalTime, setEndArrivalTime] = useState('09:30 AM');

  const [isRoundTrip, setIsRoundTrip] = useState(true);
  const [returnDepartureTime, setReturnDepartureTime] = useState('05:30 PM');
  const [returnArrivalTime, setReturnArrivalTime] = useState('06:30 PM');
  const [scheduleDays, setScheduleDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [packageDays, setPackageDays] = useState<number>(22);
  const [totalSeats, setTotalSeats] = useState<number>(
    Math.max(1, Math.min(28, Number(profile.seating_capacity || 4)))
  );
  const [polyline, setPolyline] = useState<Array<[number, number]>>([]);
  const [totalDistanceKm, setTotalDistanceKm] = useState<number>(0);
  const [estimatedDurationMin, setEstimatedDurationMin] = useState<number>(0);
  const [seats, setSeats] = useState<DriverRouteSeat[]>(() =>
    normalizeSeatGrid([], Math.max(1, Math.min(28, Number(profile.seating_capacity || 4))))
  );

  const [detectingRoute, setDetectingRoute] = useState(false);
  const [saving, setSaving] = useState(false);

  // Resolve partner's own vehicle photo & fleet fallback
  const driverVehiclePhotoUrl = useMemo(() => {
    const localDoc = (Array.isArray(documents) ? documents : []).find(
      (d) => d.doc_type === 'vehicle_photo' && d.file_data_url
    );
    if (localDoc?.file_data_url) return localDoc.file_data_url;
    const cloudDoc = (Array.isArray(myPartnerDocsCloud) ? myPartnerDocsCloud : []).find(
      (d) => d.docType === 'vehicle_photo' && d.fileDataUrl
    );
    if (cloudDoc?.fileDataUrl) return cloudDoc.fileDataUrl;
    return undefined;
  }, [documents, myPartnerDocsCloud]);

  const driverFleetCategory = useMemo(() => {
    const canon = normalizeFleetCategoryId(profile.vehicle_category_id, profile.vehicle_name);
    return (
      fleetCategories.find((f) => f.id === profile.vehicle_category_id || f.id === canon || f.slug === canon) ||
      null
    );
  }, [fleetCategories, profile.vehicle_category_id, profile.vehicle_name]);

  const loadRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ routes: DriverRoute[] }>('/api/partner/routes', {
        role: 'partner',
      });
      const list = Array.isArray(data?.routes) ? data.routes : [];
      setRoutes(list);
      if (list.length === 0 && myPartnerRoutes.length === 0) {
        setEditorOpen(true);
      }
    } catch {
      setRoutes([]);
    } finally {
      setLoading(false);
    }
  }, [myPartnerRoutes.length]);

  useEffect(() => {
    void loadRoutes();
  }, [loadRoutes]);

  useEffect(() => {
    return () => {
      if (pinTimerRef.current !== null) {
        window.clearTimeout(pinTimerRef.current);
      }
    };
  }, []);

  const mergedRoutes = useMemo(() => {
    const map = new Map<string, DriverRoute>();
    for (const r of myPartnerRoutes) {
      if (r?.id) map.set(r.id, r);
    }
    for (const r of routes) {
      if (!r?.id) continue;
      const cloud = map.get(r.id);
      if (!cloud) {
        map.set(r.id, r);
      } else {
        map.set(r.id, {
          ...r,
          seats: Array.isArray(cloud.seats) && cloud.seats.length > 0 ? cloud.seats : r.seats,
          is_active: cloud.is_active !== undefined ? cloud.is_active : r.is_active,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || ''))
    );
  }, [routes, myPartnerRoutes]);

  const activeGuideRoute = useMemo(
    () => mergedRoutes.find((r) => r.id === guideRouteId) || null,
    [mergedRoutes, guideRouteId]
  );

  // Build compacted intermediate stops from optional Pickups 2, 3, 4
  const compactStops = useMemo<DriverRouteStop[]>(() => {
    const entries: Array<{ slot: 2 | 3 | 4; point: MapPoint; time: string }> = [];
    if (pickup2Point) entries.push({ slot: 2, point: pickup2Point, time: pickup2Time });
    if (pickup3Point) entries.push({ slot: 3, point: pickup3Point, time: pickup3Time });
    if (pickup4Point) entries.push({ slot: 4, point: pickup4Point, time: pickup4Time });

    return entries.map((item, idx) => ({
      id: `STP-${item.slot}`,
      order: idx + 1,
      address: item.point.label,
      lat: item.point.lat,
      lng: item.point.lng,
      eta_time: item.time || pickup1Time,
      return_eta_time: returnDepartureTime,
      km_from_start: pickup1Point
        ? Number(haversineKm(pickup1Point.lat, pickup1Point.lng, item.point.lat, item.point.lng).toFixed(1))
        : 0,
      is_auto_detected: false,
    }));
  }, [pickup1Point, pickup1Time, pickup2Point, pickup2Time, pickup3Point, pickup3Time, pickup4Point, pickup4Time, returnDepartureTime]);

  const resetForm = (baseSeatsCount?: number) => {
    const cap = Math.max(1, Math.min(28, Number(baseSeatsCount || profile.seating_capacity || 4)));
    setEditingRouteId(null);
    setTitle('');
    setServiceTypes(['pick_and_drop', 'ride_sharing', 'fuel_sharing']);
    setPickup1Point(null);
    setPickup1Time('08:30 AM');
    setPickup2Point(null);
    setPickup2Time('08:40 AM');
    setPickup3Point(null);
    setPickup3Time('08:50 AM');
    setPickup4Point(null);
    setPickup4Time('09:00 AM');
    setEndPoint(null);
    setEndArrivalTime('09:30 AM');
    setIsRoundTrip(true);
    setReturnDepartureTime('05:30 PM');
    setReturnArrivalTime('06:30 PM');
    setScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(22);
    setTotalSeats(cap);
    setPolyline([]);
    setTotalDistanceKm(0);
    setEstimatedDurationMin(0);
    setSeats(normalizeSeatGrid([], cap));
  };

  const openEditRoute = (r: DriverRoute) => {
    const rawStops = Array.isArray(r.stops) ? r.stops : [];
    setEditingRouteId(r.id);
    setTitle(r.title || '');
    setServiceTypes(r.service_types?.length ? r.service_types : ['pick_and_drop', 'ride_sharing']);
    setPickup1Point({ label: r.start_address, lat: r.start_lat, lng: r.start_lng });
    setPickup1Time(r.pickup_first_time || r.leave_home_time || '08:30 AM');

    setPickup2Point(
      rawStops[0]
        ? { label: rawStops[0].address, lat: Number(rawStops[0].lat), lng: Number(rawStops[0].lng) }
        : null
    );
    setPickup2Time(rawStops[0]?.eta_time || '08:40 AM');

    setPickup3Point(
      rawStops[1]
        ? { label: rawStops[1].address, lat: Number(rawStops[1].lat), lng: Number(rawStops[1].lng) }
        : null
    );
    setPickup3Time(rawStops[1]?.eta_time || '08:50 AM');

    setPickup4Point(
      rawStops[2]
        ? { label: rawStops[2].address, lat: Number(rawStops[2].lat), lng: Number(rawStops[2].lng) }
        : null
    );
    setPickup4Time(rawStops[2]?.eta_time || '09:00 AM');

    setEndPoint({ label: r.end_address, lat: r.end_lat, lng: r.end_lng });
    setEndArrivalTime(r.end_arrival_time || '09:30 AM');
    setIsRoundTrip(Boolean(r.is_round_trip));
    setReturnDepartureTime(r.return_departure_time || '05:30 PM');
    setReturnArrivalTime(r.return_arrival_time || '06:30 PM');
    setScheduleDays(r.schedule_days?.length ? r.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(r.package_days || 22);
    setTotalSeats(r.total_seats || 4);
    setPolyline(Array.isArray(r.route_polyline) ? r.route_polyline : []);
    setTotalDistanceKm(Number(r.total_distance_km || 0));
    setEstimatedDurationMin(Number(r.estimated_duration_min || 0));
    setSeats(normalizeSeatGrid(r.seats || [], r.total_seats || 4));
    setEditorOpen(true);
  };

  const handleCapacityChange = (nextCap: number) => {
    const clean = Math.max(1, Math.min(28, nextCap));
    setTotalSeats(clean);
    setSeats((prev) => normalizeSeatGrid(prev, clean));
  };

  const runRoutePreview = async (
    currentStart: MapPoint,
    currentEnd: MapPoint,
    currentStops: DriverRouteStop[],
    autoDetectStops: boolean
  ) => {
    setDetectingRoute(true);
    try {
      const points = [
        { address: currentStart.label, lat: currentStart.lat, lng: currentStart.lng },
        ...(!autoDetectStops
          ? currentStops.map((s) => ({ address: s.address, lat: s.lat, lng: s.lng }))
          : []),
        { address: currentEnd.label, lat: currentEnd.lat, lng: currentEnd.lng },
      ];
      const res = await apiRequest<{
        coordinates: Array<[number, number]>;
        distanceKm: number;
        durationMin: number;
        stopEtas: Array<{ km_from_start: number; eta_time: string; return_eta_time: string }>;
        suggestedStops: DriverRouteStop[];
      }>('/api/map/route-preview', {
        method: 'POST',
        role: 'partner',
        body: {
          points,
          leaveHomeTime: pickup1Time,
          returnDepartureTime,
          autoDetectStops,
        },
      });

      if (Array.isArray(res.coordinates) && res.coordinates.length >= 2) {
        setPolyline(res.coordinates);
      }
      setTotalDistanceKm(Number(res.distanceKm || 0));
      setEstimatedDurationMin(Number(res.durationMin || 0));

      if (Array.isArray(res.stopEtas) && res.stopEtas.length >= 2) {
        const lastEta = res.stopEtas[res.stopEtas.length - 1];
        if (lastEta?.eta_time) setEndArrivalTime(lastEta.eta_time);
        if (lastEta?.return_eta_time) setReturnArrivalTime(lastEta.return_eta_time);
      }

      if (autoDetectStops && Array.isArray(res.suggestedStops) && res.suggestedStops.length > 0) {
        const picked = res.suggestedStops.slice(0, 3);
        if (picked[0]) {
          setPickup2Point({ label: picked[0].address, lat: picked[0].lat, lng: picked[0].lng });
          if (picked[0].eta_time) setPickup2Time(picked[0].eta_time);
        }
        if (picked[1]) {
          setPickup3Point({ label: picked[1].address, lat: picked[1].lat, lng: picked[1].lng });
          if (picked[1].eta_time) setPickup3Time(picked[1].eta_time);
        }
        if (picked[2]) {
          setPickup4Point({ label: picked[2].address, lat: picked[2].lat, lng: picked[2].lng });
          if (picked[2].eta_time) setPickup4Time(picked[2].eta_time);
        }
        toast.success(
          tr(
            lang,
            `${picked.length} pickups auto-filled along your ${res.distanceKm} km road route!`,
            `آپ کے ${res.distanceKm} کلومیٹر روٹ پر ${picked.length} پک اپ پوائنٹس خودکار شامل ہو گئے!`
          )
        );
      }
    } catch {
      // Fallback gracefully when map server is unavailable
    } finally {
      setDetectingRoute(false);
    }
  };

  // Automatic road line calculation whenever Pickup 1 & End Point are set
  const previewTriggerKey = useMemo(() => {
    if (!pickup1Point || !endPoint) return '';
    return [
      pickup1Point.lat.toFixed(4),
      pickup1Point.lng.toFixed(4),
      pickup2Point ? `${pickup2Point.lat.toFixed(4)},${pickup2Point.lng.toFixed(4)}` : 'none',
      pickup3Point ? `${pickup3Point.lat.toFixed(4)},${pickup3Point.lng.toFixed(4)}` : 'none',
      pickup4Point ? `${pickup4Point.lat.toFixed(4)},${pickup4Point.lng.toFixed(4)}` : 'none',
      endPoint.lat.toFixed(4),
      endPoint.lng.toFixed(4),
    ].join('|');
  }, [pickup1Point, pickup2Point, pickup3Point, pickup4Point, endPoint]);

  useEffect(() => {
    if (!editorOpen || !previewTriggerKey || !pickup1Point || !endPoint) return;
    const t = window.setTimeout(() => {
      void runRoutePreview(pickup1Point, endPoint, compactStops, false);
    }, 350);
    return () => window.clearTimeout(t);
  }, [editorOpen, previewTriggerKey]);

  const handleAutoDetectClick = () => {
    if (!pickup1Point || !endPoint) {
      toast.warning(
        tr(
          lang,
          'Please set Pickup 1 and Final End Point first.',
          'پہلے پہلا پک اپ اور آخری منزل منتخب کریں۔'
        )
      );
      return;
    }
    void runRoutePreview(pickup1Point, endPoint, compactStops, true);
  };

  // Open Map Pin Picker Modal for Pickup 1..4 or End Point
  const openPinPickerFor = (target: PinSlotTarget) => {
    const existing =
      target === 'pickup1'
        ? pickup1Point
        : target === 'pickup2'
        ? pickup2Point
        : target === 'pickup3'
        ? pickup3Point
        : target === 'pickup4'
        ? pickup4Point
        : endPoint;

    const fallbackCenter =
      existing ||
      pickup4Point ||
      pickup3Point ||
      pickup2Point ||
      pickup1Point ||
      endPoint || {
        label: 'Faizabad Interchange, Islamabad / Rawalpindi',
        lat: 33.664963,
        lng: 73.087013,
      };

    setPinTarget(target);
    setPinDraft(existing || { label: fallbackCenter.label, lat: fallbackCenter.lat, lng: fallbackCenter.lng });
    setPinFocus({ lat: fallbackCenter.lat, lng: fallbackCenter.lng, zoom: 14, ts: Date.now() });
    setPinResolving(false);
    setPinMoving(false);
  };

  const handlePinMapCenterChange = (lat: number, lng: number) => {
    setPinDraft((prev) => ({
      label: prev?.label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      lat,
      lng,
    }));
    if (pinTimerRef.current !== null) {
      window.clearTimeout(pinTimerRef.current);
    }
    const seq = ++pinReverseSeqRef.current;
    setPinResolving(true);
    pinTimerRef.current = window.setTimeout(async () => {
      try {
        const resolved = await reverseGeocodePakistan(lat, lng);
        if (pinReverseSeqRef.current === seq) {
          setPinDraft({ label: resolved, lat, lng });
        }
      } finally {
        if (pinReverseSeqRef.current === seq) {
          setPinResolving(false);
        }
      }
    }, 320);
  };

  const confirmPinPickerLocation = () => {
    if (!pinTarget || !pinDraft) return;
    const cleanPoint: MapPoint = {
      label: pinDraft.label || `${pinDraft.lat.toFixed(5)}, ${pinDraft.lng.toFixed(5)}`,
      lat: pinDraft.lat,
      lng: pinDraft.lng,
    };
    if (pinTarget === 'pickup1') setPickup1Point(cleanPoint);
    else if (pinTarget === 'pickup2') setPickup2Point(cleanPoint);
    else if (pinTarget === 'pickup3') setPickup3Point(cleanPoint);
    else if (pinTarget === 'pickup4') setPickup4Point(cleanPoint);
    else setEndPoint(cleanPoint);

    setPinTarget(null);
    toast.success(
      tr(lang, `${getSlotLabel(pinTarget, 'en')} pinned!`, `${getSlotLabel(pinTarget, 'ur')} کنفرم ہو گیا!`)
    );
  };

  const handleEditorSeatToggle = (seatNumber: number, nextStatus: 'available' | 'booked', gender: SeatGender | null) => {
    setSeats((prev) =>
      prev.map((s) =>
        s.seat_number === seatNumber
          ? {
              ...s,
              status: nextStatus,
              gender,
              manual_override: nextStatus === 'booked',
            }
          : s
      )
    );
  };

  const handleSavedRouteSeatToggle = async (
    routeId: string,
    seatNumber: number,
    nextStatus: 'available' | 'booked',
    gender: SeatGender | null
  ) => {
    const target = mergedRoutes.find((r) => r.id === routeId);
    const optimisticSeats = normalizeSeatGrid(target?.seats || [], target?.total_seats || 4).map((s) =>
      s.seat_number === seatNumber
        ? {
            ...s,
            status: nextStatus,
            gender,
            manual_override: nextStatus === 'booked',
          }
        : s
    );

    let syncedAny = false;
    let finalSeats = optimisticSeats;
    try {
      const res = await apiRequest<{ seats: DriverRouteSeat[] }>(`/api/partner/routes/${routeId}/seats`, {
        method: 'PATCH',
        role: 'partner',
        body: { seatNumber, status: nextStatus, gender },
      });
      if (Array.isArray(res?.seats)) {
        finalSeats = res.seats;
      }
      syncedAny = true;
    } catch {
      // Fallback cleanly to Firestore sync
    }

    const fbOk = await toggleDriverRouteSeatInFirestore(routeId, finalSeats);
    if (fbOk) syncedAny = true;

    if (syncedAny) {
      setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, seats: finalSeats } : r)));
    } else {
      toast.error(tr(lang, 'Could not update seat status.', 'سیٹ اسٹیٹس اپڈیٹ نہیں ہو سکا۔'));
    }
  };

  const handleSaveRoute = async () => {
    if (!pickup1Point || !endPoint) {
      toast.error(
        tr(
          lang,
          'Please set Pickup 1 and Final End Point before publishing.',
          'روٹ پبلش کرنے سے پہلے پہلا پک اپ اور آخری منزل منتخب کریں۔'
        )
      );
      return;
    }
    if (serviceTypes.length === 0) {
      toast.error(tr(lang, 'Select at least one service type.', 'کم از کم ایک سروس منتخب کریں۔'));
      return;
    }

    const fallbackPolyline: Array<[number, number]> =
      polyline.length >= 2
        ? polyline
        : [
            [pickup1Point.lat, pickup1Point.lng],
            ...compactStops.map((s) => [s.lat, s.lng] as [number, number]),
            [endPoint.lat, endPoint.lng],
          ];
    let fallbackDist = totalDistanceKm;
    if (!fallbackDist || fallbackDist <= 0) {
      let sum = 0;
      for (let i = 1; i < fallbackPolyline.length; i += 1) {
        sum += haversineKm(
          fallbackPolyline[i - 1][0],
          fallbackPolyline[i - 1][1],
          fallbackPolyline[i][0],
          fallbackPolyline[i][1]
        );
      }
      fallbackDist = Number(Math.max(1, sum * 1.2).toFixed(1));
    }
    const fallbackDuration =
      estimatedDurationMin > 0 ? estimatedDurationMin : Math.max(10, Math.round(fallbackDist * 2.2));
    const draftRouteId = editingRouteId || `DRT-${Date.now()}`;
    const routeTitle =
      title.trim() || `${pickup1Point.label.split(',')[0]} → ${endPoint.label.split(',')[0]}`;

    setSaving(true);
    try {
      let savedRoute: DriverRoute | null = null;
      try {
        const res = await apiRequest<{ route: DriverRoute }>('/api/partner/routes', {
          method: 'POST',
          role: 'partner',
          body: {
            id: editingRouteId || undefined,
            title: routeTitle,
            serviceTypes,
            startAddress: pickup1Point.label,
            startLat: pickup1Point.lat,
            startLng: pickup1Point.lng,
            endAddress: endPoint.label,
            endLat: endPoint.lat,
            endLng: endPoint.lng,
            leaveHomeTime: pickup1Time,
            pickupFirstTime: pickup1Time,
            endArrivalTime,
            returnDepartureTime,
            returnArrivalTime,
            isRoundTrip,
            scheduleDays,
            packageDays,
            totalDistanceKm: fallbackDist,
            estimatedDurationMin: fallbackDuration,
            vehicleCategoryId: profile.vehicle_category_id,
            vehicleName: profile.vehicle_name,
            vehicleNumber: profile.vehicle_number,
            totalSeats,
            routePolyline: fallbackPolyline,
            stops: compactStops,
            seats,
          },
        });
        if (res?.route) {
          savedRoute = res.route;
        }
      } catch {
        // Fallback smoothly to Firestore if local server SQLite session is unavailable
      }

      const availCount = seats.filter((s) => s.status === 'available').length;
      const ladiesCount = seats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
      const gentsCount = seats.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
      const firestorePayload: DriverRoute = savedRoute || {
        id: draftRouteId,
        partner_id: firebaseUser?.uid || profile.user_id,
        partner_name: firebaseUser?.displayName || profile.owner_name || 'Pro Partner',
        partner_avatar_url: profile.avatar_url || null,
        partner_verification_status: profile.verification_status,
        title: routeTitle,
        service_types: serviceTypes,
        start_address: pickup1Point.label,
        start_lat: pickup1Point.lat,
        start_lng: pickup1Point.lng,
        end_address: endPoint.label,
        end_lat: endPoint.lat,
        end_lng: endPoint.lng,
        leave_home_time: pickup1Time,
        pickup_first_time: pickup1Time,
        end_arrival_time: endArrivalTime,
        return_departure_time: returnDepartureTime,
        return_arrival_time: returnArrivalTime,
        is_round_trip: isRoundTrip,
        schedule_days: scheduleDays,
        package_days: packageDays,
        total_distance_km: fallbackDist,
        estimated_duration_min: fallbackDuration,
        vehicle_category_id: profile.vehicle_category_id || 'fleet-comfort',
        vehicle_name: profile.vehicle_name || 'Verified Car',
        vehicle_number: profile.vehicle_number || '',
        total_seats: totalSeats,
        rate_per_km_pkr: 30,
        route_polyline: fallbackPolyline,
        stops: compactStops,
        seats,
        available_seats_count: availCount,
        booked_ladies_count: ladiesCount,
        booked_gents_count: gentsCount,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const cloudSynced = await syncDriverRouteToFirestore(firestorePayload);
      if (!savedRoute && !cloudSynced) {
        throw new Error(tr(lang, 'Failed to save driver route.', 'روٹ محفوظ کرنے میں خرابی آئی۔'));
      }

      toast.success(
        editingRouteId
          ? tr(lang, 'Route updated and synced live for passengers!', 'آپ کا روٹ اپڈیٹ ہو کر مسافروں کے لیے لائیو ہو گیا!')
          : tr(
              lang,
              'Daily route registered & synced! Passengers can now view your route & request seats.',
              'آپ کا روزانہ روٹ رجسٹر اور لائیو ہو گیا! اب مسافر آپ کی سیٹ کی درخواست بھیج سکتے ہیں۔'
            )
      );
      setEditorOpen(false);
      resetForm();
      await loadRoutes();
      await onRefreshDashboard?.();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to save driver route.', 'روٹ محفوظ کرنے میں خرابی آئی۔'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRouteActive = async (routeId: string) => {
    const existing = mergedRoutes.find((r) => r.id === routeId);
    const nextFallback = !(existing?.is_active !== false);
    let nextState = nextFallback;
    let ok = false;
    try {
      const res = await apiRequest<{ is_active: boolean }>(`/api/partner/routes/${routeId}/toggle`, {
        method: 'PATCH',
        role: 'partner',
      });
      nextState = Boolean(res.is_active);
      ok = true;
    } catch {
      // ignore if route lives in Firestore only
    }
    const fbOk = await toggleDriverRouteActiveInFirestore(routeId, nextState);
    if (fbOk) ok = true;

    if (ok) {
      setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, is_active: nextState } : r)));
      toast.success(
        nextState
          ? tr(lang, 'Route is now LIVE for passengers.', 'روٹ اب مسافروں کے لیے آن ہے۔')
          : tr(lang, 'Route paused.', 'روٹ عارضی طور پر بند کر دیا گیا ہے۔')
      );
    } else {
      toast.error(tr(lang, 'Toggle failed', 'اسٹیٹس تبدیل نہیں ہو سکا'));
    }
  };

  const handleDeleteRoute = async (routeId: string) => {
    let ok = false;
    try {
      await apiRequest(`/api/partner/routes/${routeId}`, { method: 'DELETE', role: 'partner' });
      ok = true;
    } catch {
      // continue to delete in Firestore
    }
    const fbOk = await deleteDriverRouteFromFirestore(routeId);
    if (fbOk) ok = true;

    if (ok) {
      setRoutes((prev) => prev.filter((r) => r.id !== routeId));
      if (guideRouteId === routeId) setGuideRouteId(null);
      toast.success(tr(lang, 'Route deleted.', 'روٹ ختم کر دیا گیا۔'));
    } else {
      toast.error(tr(lang, 'Delete failed', 'روٹ ختم نہیں ہو سکا'));
    }
  };

  const mapPreviewRoute = useMemo<RouteResult | null>(() => {
    if (!pickup1Point || !endPoint) return null;
    const coords: Array<[number, number]> =
      polyline.length >= 2
        ? polyline
        : [
            [pickup1Point.lat, pickup1Point.lng],
            ...compactStops.map((s) => [s.lat, s.lng] as [number, number]),
            [endPoint.lat, endPoint.lng],
          ];
    return {
      distanceKm: totalDistanceKm || 5,
      durationMin: estimatedDurationMin || 15,
      coordinates: coords,
    };
  }, [pickup1Point, endPoint, polyline, compactStops, totalDistanceKm, estimatedDurationMin]);

  const editorMapCenter = useMemo<[number, number]>(() => {
    if (pickup1Point) return [pickup1Point.lat, pickup1Point.lng];
    if (endPoint) return [endPoint.lat, endPoint.lng];
    if (compactStops[0]) return [compactStops[0].lat, compactStops[0].lng];
    return [33.6844, 73.0479];
  }, [pickup1Point, endPoint, compactStops]);

  const editorRouteStops = useMemo(
    () =>
      compactStops.map((s, idx) => ({
        label: s.address,
        lat: s.lat,
        lng: s.lng,
        eta: s.eta_time,
        order: idx + 2,
      })),
    [compactStops]
  );

  const pickupSlots: Array<{
    key: 'pickup1' | 'pickup2' | 'pickup3' | 'pickup4';
    num: 1 | 2 | 3 | 4;
    required: boolean;
    point: MapPoint | null;
    setPoint: (pt: MapPoint | null) => void;
    time: string;
    setTime: (t: string) => void;
    titleEn: string;
    titleUr: string;
    timeEn: string;
    timeUr: string;
    placeholderEn: string;
    placeholderUr: string;
  }> = [
    {
      key: 'pickup1',
      num: 1,
      required: true,
      point: pickup1Point,
      setPoint: setPickup1Point,
      time: pickup1Time,
      setTime: setPickup1Time,
      titleEn: 'Pickup 1 (Required)',
      titleUr: 'پہلا پک اپ (لازمی)',
      timeEn: 'Pickup 1 Time',
      timeUr: 'پہلا پک اپ وقت',
      placeholderEn: 'Search or pin Pickup 1...',
      placeholderUr: 'پہلا پک اپ تلاش یا پن کریں...',
    },
    {
      key: 'pickup2',
      num: 2,
      required: false,
      point: pickup2Point,
      setPoint: setPickup2Point,
      time: pickup2Time,
      setTime: setPickup2Time,
      titleEn: 'Pickup 2 (Optional)',
      titleUr: 'دوسرا پک اپ (اختیاری)',
      timeEn: 'Pickup 2 Time',
      timeUr: 'دوسرا پک اپ وقت',
      placeholderEn: 'Search / pin Pickup 2 (optional)',
      placeholderUr: 'دوسرا پک اپ (اختیاری)',
    },
    {
      key: 'pickup3',
      num: 3,
      required: false,
      point: pickup3Point,
      setPoint: setPickup3Point,
      time: pickup3Time,
      setTime: setPickup3Time,
      titleEn: 'Pickup 3 (Optional)',
      titleUr: 'تیسرا پک اپ (اختیاری)',
      timeEn: 'Pickup 3 Time',
      timeUr: 'تیسرا پک اپ وقت',
      placeholderEn: 'Search / pin Pickup 3 (optional)',
      placeholderUr: 'تیسرا پک اپ (اختیاری)',
    },
    {
      key: 'pickup4',
      num: 4,
      required: false,
      point: pickup4Point,
      setPoint: setPickup4Point,
      time: pickup4Time,
      setTime: setPickup4Time,
      titleEn: 'Pickup 4 (Optional)',
      titleUr: 'چوتھا پک اپ (اختیاری)',
      timeEn: 'Pickup 4 Time',
      timeUr: 'چوتھا پک اپ وقت',
      placeholderEn: 'Search / pin Pickup 4 (optional)',
      placeholderUr: 'چوتھا پک اپ (اختیاری)',
    },
  ];

  const editorTimeSummary = formatSimpleTimeRange(
    pickup1Time,
    isRoundTrip ? returnArrivalTime : endArrivalTime,
    lang,
    pickup1Time
  );
  const editorDaysSummary = formatShortcutDaysRange(scheduleDays, lang);

  return (
    <div className="space-y-5 overflow-x-clip pb-24 md:pb-8">
      {/* Header Banner — Pure White Raised Card */}
      <div
        style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
        className={`pr-raised-card rounded-3xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
          isDark ? 'bg-[#141419] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
        }`}
      >
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] text-white flex items-center justify-center shrink-0">
              <RouteIcon className="w-5 h-5" />
            </span>
            <h1 className="font-display text-lg sm:text-xl font-black tracking-tight">
              {tr(lang, 'My Daily Routes & 5-Seat Plan', 'میرا روزانہ روٹ اور سیٹ پلان')}
            </h1>
          </div>
          <p className={`text-xs sm:text-[13px] font-semibold leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            {tr(
              lang,
              'Add Pickups 1–4 & End Point, set return timing, and update your 5-seat cabin (Pink = Ladies ✓, Blue = Gents ✓). Matching passengers send bookings directly to you & Admin.',
              'پک اپ 1 تا 4 اور آخری منزل درج کریں، واپسی کا وقت سیٹ کریں اور گاڑی کی سیٹیں (پنک = خواتین ✓، بلو = مرد ✓) دکھائیں۔ مسافر کی درخواست سیدھی آپ اور ایڈمن کے پاس آتی ہے۔'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (editorOpen) {
              setEditorOpen(false);
            } else {
              resetForm();
              setEditorOpen(true);
            }
          }}
          style={
            editorOpen
              ? !isDark
                ? {
                    backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                    color: 'var(--pr-btn-secondary-text, #0D0D10)',
                  }
                : undefined
              : isDark
              ? {
                  backgroundColor: '#FFFFFF',
                  color: '#0D0D10',
                }
              : {
                  backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                  color: 'var(--pr-btn-primary-text, #FFFFFF)',
                }
          }
          className={`pr-no-recolor px-4 py-3 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 shadow-sm transition-colors shrink-0 ${
            editorOpen
              ? isDark
                ? 'bg-[#262630] border-2 border-white/25 text-white hover:bg-white/10'
                : 'bg-white border-2 border-[#0D0D10] text-[#0D0D10] hover:bg-zinc-50'
              : 'bg-[#0D0D10] text-white hover:opacity-90'
          }`}
        >
          {editorOpen ? <X className="w-4 h-4 stroke-[2.5]" /> : <Plus className="w-4 h-4 stroke-[2.75]" />}
          <span>
            {editorOpen
              ? tr(lang, 'Close Route Form', 'فارم بند کریں')
              : tr(lang, 'Register New Route', 'نیا روٹ رجسٹر کریں')}
          </span>
        </button>
      </div>

      {/* Route Registration / Editor Form */}
      {editorOpen && (
        <div
          style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
          className={`pr-raised-card rounded-3xl border p-4 sm:p-6 space-y-5 ${
            isDark ? 'bg-[#141419] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
          }`}
        >
          <div className={`flex flex-wrap items-center justify-between gap-2 pb-3 border-b ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
            <h2 className="font-display text-lg sm:text-xl font-black">
              {editingRouteId
                ? tr(lang, 'Edit Route · Pickups 1–4 & End Point', 'روٹ ایڈٹ کریں · پک اپ 1 تا 4 اور منزل')
                : tr(lang, 'Register Route · Pickups 1–4 & End Point', 'نیا روٹ · پک اپ 1 تا 4 اور منزل')}
            </h2>
            <span className={`text-xs font-extrabold px-3 py-1.5 rounded-xl border ${
              isDark ? 'bg-white/10 border-white/15 text-white' : 'bg-zinc-50 border-zinc-300 text-[#0D0D10]'
            }`}>
              {profile.vehicle_name ? formatVehicleLabel(profile.vehicle_name, lang) : tr(lang, 'Vehicle Ready', 'گاڑی تیار')}
            </span>
          </div>

          {/* 1. Route Title & Accepted Services */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs sm:text-sm font-black">
                {tr(lang, 'Route Name / Title (Optional)', 'روٹ کا نام (اختیاری)')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tr(lang, 'e.g. Bahria Phase 7 → Blue Area Office', 'مثلاً بحریہ ٹاؤن تا بلیو ایریا')}
                className={`w-full h-12 px-4 rounded-xl border text-sm sm:text-[15px] font-bold placeholder:font-medium outline-none transition-colors ${
                  isDark
                    ? 'bg-[#1B1B22] border-white/20 text-white focus:border-white'
                    : 'bg-white border-zinc-300 text-[#0D0D10] focus:border-[#0D0D10]'
                }`}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs sm:text-sm font-black">
                {tr(lang, 'Services Accepting on This Route', 'اس روٹ پر دستیاب سروسز')}
              </label>
              <div className="flex flex-wrap gap-2">
                {SERVICE_OPTIONS.map((opt) => {
                  const active = serviceTypes.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setServiceTypes((prev) =>
                          prev.includes(opt.id)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== opt.id)
                              : prev
                            : [...prev, opt.id]
                        );
                      }}
                      style={
                        active
                          ? isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#FFFFFF' }
                            : { backgroundColor: '#0D0D10', color: '#FFFFFF', borderColor: '#0D0D10' }
                          : undefined
                      }
                      className={`pr-no-recolor px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-black transition-colors ${
                        active
                          ? 'shadow-xs'
                          : isDark
                          ? 'bg-[#1B1B22] border-white/15 text-zinc-300'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {tr(lang, opt.en, opt.ur)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Explicit 4 Pickups (Pickup 1 Required, Pickups 2-4 Optional) + Map Pin Action */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-emerald-600" />
                  {tr(lang, 'Pickup Points (1 to 4)', 'پک اپ پوائنٹس (1 تا 4)')}
                </h3>
                <p className={`text-xs sm:text-[13px] font-semibold leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(
                    lang,
                    'Search or Pin on Map for each pickup. When filled, set the exact pickup time directly below it. Leave Pickups 2–4 blank if not needed.',
                    'ہر پک اپ کے لیے نام لکھ کر تلاش کریں یا میپ پر پن لگائیں۔ پوائنٹ لگانے کے بعد نیچے ٹائم منتخب کریں۔ ضرورت نہ ہو تو پک اپ 2 تا 4 خالی چھوڑ دیں۔'
                  )}
                </p>
              </div>
              {pickup1Point && endPoint && (
                <button
                  type="button"
                  disabled={detectingRoute}
                  onClick={handleAutoDetectClick}
                  style={
                    isDark
                      ? {
                          backgroundColor: '#FFFFFF',
                          color: '#0D0D10',
                        }
                      : {
                          backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                          color: 'var(--pr-btn-primary-text, #FFFFFF)',
                        }
                  }
                  className="pr-no-recolor px-3.5 py-2.5 rounded-xl bg-[#0D0D10] text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 shrink-0 shadow-xs"
                >
                  {detectingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{tr(lang, 'Auto-Fill Pickups 2–4', 'پک اپ 2 تا 4 خودکار بھریں')}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {pickupSlots.map((slot) => {
                const isSet = Boolean(slot.point);
                return (
                  <div
                    key={slot.key}
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-4 space-y-3 ${
                      isDark
                        ? slot.required
                          ? 'bg-[#1A1B22] border-emerald-500/70'
                          : isSet
                          ? 'bg-[#1A1B22] border-white/40'
                          : 'bg-[#1A1B22] border-white/15'
                        : slot.required
                        ? 'bg-white border-emerald-500'
                        : isSet
                        ? 'bg-white border-[#0D0D10]'
                        : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-h-[36px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-full font-mono text-sm font-black flex items-center justify-center shrink-0 ${
                            slot.required
                              ? 'bg-emerald-600 text-white'
                              : isSet
                              ? 'bg-[#0D0D10] text-white'
                              : isDark
                              ? 'bg-zinc-700 text-zinc-200'
                              : 'bg-zinc-200 text-zinc-800'
                          }`}
                        >
                          {slot.num}
                        </span>
                        <span className="text-sm sm:text-[15px] font-black truncate">
                          {tr(lang, slot.titleEn, slot.titleUr)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!slot.required && isSet && (
                          <button
                            type="button"
                            onClick={() => slot.setPoint(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-xs font-black hover:bg-rose-100"
                          >
                            {tr(lang, 'Clear', 'خالی کریں')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openPinPickerFor(slot.key)}
                          style={
                            isDark
                              ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                              : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                          }
                          className="pr-no-recolor px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 hover:opacity-90"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Pin Map', 'پن کریں')}</span>
                        </button>
                      </div>
                    </div>

                    <LocationAutocomplete
                      largeBold
                      hideInlineMapPick
                      placeholder={tr(lang, slot.placeholderEn, slot.placeholderUr)}
                      value={slot.point}
                      pinColor="green"
                      onRequestMapPick={() => openPinPickerFor(slot.key)}
                      onSelect={(pt) => slot.setPoint(pt)}
                    />

                    {/* Time selector right below this pickup once a location is set */}
                    <div className="min-h-[48px] flex items-center">
                      {isSet ? (
                        <div className="w-full flex items-center justify-between gap-3">
                          <label className="text-xs sm:text-[13px] font-black flex items-center gap-1.5 shrink-0">
                            <Clock className="w-4 h-4" />
                            {tr(lang, slot.timeEn, slot.timeUr)}
                          </label>
                          <select
                            value={slot.time}
                            onChange={(e) => slot.setTime(e.target.value)}
                            className={`flex-1 max-w-[175px] h-11 px-3 rounded-xl border text-sm font-mono font-black ${
                              isDark
                                ? 'bg-[#121217] border-white/25 text-white'
                                : 'bg-white border-zinc-300 text-[#0D0D10]'
                            }`}
                          >
                            {!TIME_OPTIONS.includes(slot.time) && (
                              <option value={slot.time}>{slot.time}</option>
                            )}
                            {TIME_OPTIONS.map((tOpt) => (
                              <option key={tOpt} value={tOpt}>
                                {tOpt}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <p className={`text-xs font-semibold leading-snug ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {slot.required
                            ? tr(
                                lang,
                                'Select location above to set Pickup 1 time.',
                                'پہلے پک اپ کی لوکیشن لگائیں تو نیچے ٹائم کھل جائے گا۔'
                              )
                            : tr(
                                lang,
                                'Optional · Currently empty (leave blank if no stop here).',
                                'اختیاری · ابھی خالی ہے (ضرورت نہ ہو تو خالی چھوڑ دیں)۔'
                              )}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Final End Point Card */}
            <div
              style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
              className={`pr-raised-box rounded-2xl border p-4 space-y-3 ${
                isDark ? 'bg-[#1A1B22] border-rose-500/70' : 'bg-white border-rose-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 min-h-[36px]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-full bg-rose-600 text-white font-mono text-sm font-black flex items-center justify-center shrink-0">
                    B
                  </span>
                  <span className="text-sm sm:text-[15px] font-black truncate">
                    {tr(lang, 'Final End Point (Required Destination)', 'آخری منزل / اینڈ پوائنٹ (لازمی)')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openPinPickerFor('end')}
                  style={
                    isDark
                      ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                      : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                  }
                  className="pr-no-recolor px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 hover:opacity-90 shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Pin Map', 'پن کریں')}</span>
                </button>
              </div>

              <LocationAutocomplete
                largeBold
                hideInlineMapPick
                placeholder={tr(lang, 'Search final end point or pin...', 'آخری منزل تلاش یا پن کریں...')}
                value={endPoint}
                pinColor="red"
                onRequestMapPick={() => openPinPickerFor('end')}
                onSelect={(pt) => setEndPoint(pt)}
              />

              <div className="min-h-[48px] flex items-center">
                {endPoint ? (
                  <div className="w-full flex flex-wrap items-center justify-between gap-3">
                    <label className="text-xs sm:text-[13px] font-black flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-rose-600" />
                      {tr(lang, 'Reach End Point Time', 'منزل پر پہنچنے کا وقت')}
                    </label>
                    <select
                      value={endArrivalTime}
                      onChange={(e) => setEndArrivalTime(e.target.value)}
                      className={`w-44 h-11 px-3 rounded-xl border text-sm font-mono font-black ${
                        isDark
                          ? 'bg-[#121217] border-white/25 text-white'
                          : 'bg-white border-zinc-300 text-[#0D0D10]'
                      }`}
                    >
                      {!TIME_OPTIONS.includes(endArrivalTime) && (
                        <option value={endArrivalTime}>{endArrivalTime}</option>
                      )}
                      {TIME_OPTIONS.map((tOpt) => (
                        <option key={tOpt} value={tOpt}>
                          {tOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className={`text-xs font-semibold leading-snug ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(
                      lang,
                      'Set your final destination above to pick arrival time.',
                      'اوپر آخری منزل منتخب کریں تو پہنچنے کا وقت کھل جائے گا۔'
                    )}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3. Return Timings, Days & Package — Pure White Raised Box */}
          <div
            style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
            className={`pr-raised-box rounded-2xl border p-4 sm:p-5 space-y-4 ${
              isDark ? 'bg-[#1A1B22] border-white/15' : 'bg-white border-zinc-200'
            }`}
          >
            {/* Front-and-center live Schedule Summary Bar */}
            <div className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
              isDark ? 'bg-[#121217] border-white/15' : 'bg-zinc-50 border-zinc-200'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 shrink-0" />
                <span className="text-sm sm:text-base font-black tracking-tight truncate">
                  {editorTimeSummary}
                </span>
              </div>
              <span
                style={
                  isDark
                    ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                    : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                }
                className="pr-no-recolor inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black tracking-wide shrink-0"
              >
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                <span>{editorDaysSummary}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  {tr(lang, 'Return Timings & Weekly Schedule', 'واپسی کا وقت اور ہفتہ وار شیڈول')}
                </h3>
                <p className={`text-xs sm:text-[13px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Set return departure if you drive back the same route.', 'اگر اسی روٹ پر واپسی کرتے ہیں تو واپسی کا وقت سیٹ کریں۔')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRoundTrip((v) => !v)}
                style={
                  isRoundTrip
                    ? isDark
                      ? { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#FFFFFF' }
                      : { backgroundColor: '#0D0D10', color: '#FFFFFF', borderColor: '#0D0D10' }
                    : undefined
                }
                className={`pr-no-recolor px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-black transition-colors ${
                  isRoundTrip
                    ? ''
                    : isDark
                    ? 'bg-[#121217] border-white/20 text-zinc-200'
                    : 'bg-white border-zinc-300 text-[#0D0D10]'
                }`}
              >
                {isRoundTrip
                  ? tr(lang, 'Two-Way (Go + Return)', 'دو طرفہ (جانا + واپسی)')
                  : tr(lang, 'One-Way Only', 'صرف ایک طرف')}
              </button>
            </div>

            {isRoundTrip && (
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1 pb-3 border-b ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                <div className="space-y-1.5">
                  <label className="block text-xs sm:text-[13px] font-black">
                    {tr(lang, 'Return Departure Time (From End Point)', 'واپسی روانگی کا وقت (منزل سے)')}
                  </label>
                  <select
                    value={returnDepartureTime}
                    onChange={(e) => setReturnDepartureTime(e.target.value)}
                    className={`w-full h-11 px-3 rounded-xl border text-sm font-mono font-black ${
                      isDark
                        ? 'bg-[#121217] border-white/25 text-white'
                        : 'bg-white border-zinc-300 text-[#0D0D10]'
                    }`}
                  >
                    {!TIME_OPTIONS.includes(returnDepartureTime) && (
                      <option value={returnDepartureTime}>{returnDepartureTime}</option>
                    )}
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs sm:text-[13px] font-black">
                    {tr(lang, 'Return Reach Pickup 1 Area Time', 'واپسی پک اپ 1 علاقے پہنچنے کا وقت')}
                  </label>
                  <select
                    value={returnArrivalTime}
                    onChange={(e) => setReturnArrivalTime(e.target.value)}
                    className={`w-full h-11 px-3 rounded-xl border text-sm font-mono font-black ${
                      isDark
                        ? 'bg-[#121217] border-white/25 text-white'
                        : 'bg-white border-zinc-300 text-[#0D0D10]'
                    }`}
                  >
                    {!TIME_OPTIONS.includes(returnArrivalTime) && (
                      <option value={returnArrivalTime}>{returnArrivalTime}</option>
                    )}
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-2">
                <label className="text-xs sm:text-[13px] font-black flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4" />
                  {tr(lang, 'Operating Days', 'روٹ چلنے کے دن')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEK_DAYS.map((d) => {
                    const active = scheduleDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setScheduleDays((prev) =>
                            prev.includes(d)
                              ? prev.length > 1
                                ? prev.filter((x) => x !== d)
                                : prev
                              : [...prev, d]
                          )
                        }
                        style={
                          active
                            ? isDark
                              ? { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#FFFFFF' }
                              : { backgroundColor: '#0D0D10', color: '#FFFFFF', borderColor: '#0D0D10' }
                            : undefined
                        }
                        className={`pr-no-recolor px-3 py-1.5 rounded-xl border text-xs sm:text-[13px] font-black transition-colors ${
                          active
                            ? ''
                            : isDark
                            ? 'bg-[#121217] border-white/20 text-zinc-300'
                            : 'bg-white border-zinc-300 text-zinc-700'
                        }`}
                      >
                        {trDay(lang, d)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs sm:text-[13px] font-black">
                  {tr(lang, 'Monthly Package Days', 'ماہانہ پیکیج دن')}
                </label>
                <div className="flex gap-2">
                  {[22, 26, 30].map((pkg) => (
                    <button
                      key={pkg}
                      type="button"
                      onClick={() => setPackageDays(pkg)}
                      style={
                        packageDays === pkg
                          ? isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#FFFFFF' }
                            : { backgroundColor: '#0D0D10', color: '#FFFFFF', borderColor: '#0D0D10' }
                          : undefined
                      }
                      className={`pr-no-recolor px-3.5 py-1.5 rounded-xl border text-xs sm:text-[13px] font-mono font-black transition-colors ${
                        packageDays === pkg
                          ? ''
                          : isDark
                          ? 'bg-[#121217] border-white/20 text-zinc-300'
                          : 'bg-white border-zinc-300 text-[#0D0D10]'
                      }`}
                    >
                      {pkg}d
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4. Live Road Map Preview — Pure White Raised Box */}
          <div
            style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
            className={`pr-raised-box rounded-2xl border p-4 space-y-3 ${
              isDark ? 'bg-[#1A1B22] border-white/15' : 'bg-white border-zinc-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Navigation className="w-4 h-4" />
                <span className="text-sm font-black">
                  {tr(lang, 'Live Route Map Preview', 'روٹ میپ کا لائیو جائزہ')}
                </span>
                {mapPreviewRoute && (
                  <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    · {mapPreviewRoute.distanceKm} km (~{mapPreviewRoute.durationMin} min)
                  </span>
                )}
              </div>
              {pickup1Point && endPoint && (
                <button
                  type="button"
                  onClick={() =>
                    triggerExternalUrl(
                      getGoogleMapsRouteUrl(
                        pickup1Point.lat,
                        pickup1Point.lng,
                        endPoint.lat,
                        endPoint.lng,
                        pickup1Point.label,
                        endPoint.label,
                        compactStops
                      )
                    )
                  }
                  style={
                    isDark
                      ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                      : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                  }
                  className="pr-no-recolor px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 hover:opacity-90"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Open on Google Maps', 'گوگل میپس میں کھولیں')}</span>
                </button>
              )}
            </div>

            <div className={`rounded-xl overflow-hidden border ${isDark ? 'border-white/15' : 'border-zinc-200'}`}>
              <StreetMap
                center={editorMapCenter}
                zoom={12}
                pickup={pickup1Point}
                dropoff={endPoint}
                routeStops={editorRouteStops}
                routeSeatsOverlay={seats}
                route={mapPreviewRoute}
                showDemandLayer={false}
                heightClass="h-52 sm:h-60"
              />
            </div>
          </div>

          {/* 5. Vehicle Full Photo & 5-Seat Cabin Visual — Pure White Raised Box */}
          <div
            style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
            className={`pr-raised-box rounded-2xl border p-4 sm:p-5 space-y-4 ${
              isDark ? 'bg-[#1A1B22] border-white/15' : 'bg-white border-zinc-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
                  <CarFront className="w-4 h-4" />
                  {tr(lang, 'Your Vehicle Photo & 5-Seat Cabin', 'آپ کی گاڑی کی تصویر اور 5 سیٹوں کا نقشہ')}
                </h3>
                <p className={`text-xs font-semibold mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(
                    lang,
                    'Passengers see your vehicle photo & cabin seats: Pink ✓ = Ladies, Blue ✓ = Gents, ○ = Open.',
                    'مسافر آپ کی گاڑی کی پوری تصویر اور سیٹیں دیکھتے ہیں: پنک ✓ = خواتین، بلو ✓ = مرد، ○ = خالی۔'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-black">{tr(lang, 'Passenger Seats:', 'مسافر سیٹیں:')}</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={totalSeats}
                  onChange={(e) => handleCapacityChange(Number(e.target.value || 1))}
                  className={`w-16 h-11 px-2 rounded-xl border text-center font-mono text-sm font-black ${
                    isDark
                      ? 'bg-[#121217] border-white/25 text-white'
                      : 'bg-white border-zinc-300 text-[#0D0D10]'
                  }`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className={`lg:col-span-5 rounded-2xl border overflow-hidden flex flex-col ${
                isDark ? 'border-white/15 bg-[#121217]' : 'border-zinc-200 bg-white'
              }`}>
                <div className="relative h-44 sm:h-52 w-full bg-zinc-100">
                  <VehicleImage
                    src={driverVehiclePhotoUrl || driverFleetCategory?.image_url}
                    alt={profile.vehicle_name || 'Vehicle'}
                    categorySlug={driverFleetCategory?.slug}
                    className="w-full h-full object-cover rounded-none"
                  />
                  <div className="pr-no-recolor absolute bottom-2 left-2 right-2 rounded-xl bg-[#0D0D10]/85 backdrop-blur px-3 py-2 flex items-center justify-between gap-2 text-white">
                    <span className="text-xs sm:text-sm font-black truncate">
                      {profile.vehicle_name
                        ? formatVehicleLabel(profile.vehicle_name, lang)
                        : driverFleetCategory?.name
                        ? formatVehicleLabel(driverFleetCategory.name, lang)
                        : tr(lang, 'Verified Vehicle', 'تصدیق شدہ گاڑی')}
                    </span>
                    {profile.vehicle_number && (
                      <span className="px-2 py-0.5 rounded bg-white/15 font-mono text-[11px] font-extrabold shrink-0">
                        {profile.vehicle_number}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <SeatMapSelector
                  seats={seats}
                  totalSeats={totalSeats}
                  lang={lang}
                  mode="driver"
                  dark={isDark}
                  onDriverToggleSeat={handleEditorSeatToggle}
                />
              </div>
            </div>
          </div>

          <div className={`flex flex-wrap items-center justify-end gap-3 pt-3 border-t ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                resetForm();
              }}
              style={
                !isDark
                  ? {
                      backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                      color: 'var(--pr-btn-secondary-text, #0D0D10)',
                    }
                  : undefined
              }
              className={`pr-no-recolor px-5 py-3 rounded-xl border-2 text-sm font-black transition-colors ${
                isDark
                  ? 'border-white/20 bg-[#22222C] text-white hover:bg-white/10'
                  : 'border-zinc-300 bg-white text-[#0D0D10] hover:bg-zinc-50'
              }`}
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveRoute()}
              style={
                isDark
                  ? {
                      backgroundColor: '#FFFFFF',
                      color: '#0D0D10',
                    }
                  : {
                      backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                      color: 'var(--pr-btn-primary-text, #FFFFFF)',
                    }
              }
              className="pr-no-recolor px-6 py-3 rounded-xl bg-[#0D0D10] text-white text-sm font-black flex items-center gap-2 shadow-md hover:opacity-90 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>
                {editingRouteId
                  ? tr(lang, 'Update Route & Go Live', 'روٹ اپڈیٹ کریں')
                  : tr(lang, 'Publish Route & Go Live', 'روٹ پبلش کریں')}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Compact Registered Routes List — Pure White Raised Cards */}
      {loading && mergedRoutes.length === 0 ? (
        <div
          style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
          className={`pr-raised-card p-8 rounded-3xl border flex items-center justify-center gap-2 text-sm font-black ${
            isDark ? 'bg-[#141419] border-white/15 text-zinc-200' : 'bg-white border-zinc-200 text-zinc-700'
          }`}
        >
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{tr(lang, 'Loading your routes...', 'آپ کے روٹس لوڈ ہو رہے ہیں...')}</span>
        </div>
      ) : mergedRoutes.length === 0 ? (
        <div
          style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
          className={`pr-raised-card p-8 rounded-3xl border-2 border-dashed text-center space-y-2 ${
            isDark ? 'bg-[#141419] border-white/20 text-white' : 'bg-white border-zinc-300 text-[#0D0D10]'
          }`}
        >
          <MapPin className="w-8 h-8 mx-auto text-emerald-600" />
          <p className="text-base font-black">
            {tr(lang, 'No Daily Routes Registered Yet', 'ابھی کوئی روزانہ روٹ رجسٹر نہیں ہے')}
          </p>
          <p className={`text-xs sm:text-sm font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
            {tr(
              lang,
              'Register your route above with Pickups 1–4 & End Point so matching passengers can see your schedule and send seat bookings.',
              'اوپر پک اپ 1 تا 4 اور منزل درج کریں تاکہ مسافر آپ کے اوقات اور سیٹیں دیکھ کر بکنگ بھیج سکیں۔'
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {mergedRoutes.map((rt) => {
            const { grid, avail, ladies, gents } = buildSeatStatusSummary(rt.seats || [], rt.total_seats || 4);
            const vehicleSrc = rt.vehicle_photo_url || driverVehiclePhotoUrl || driverFleetCategory?.image_url;
            const pickup1Clock = rt.pickup_first_time || rt.leave_home_time || '08:30 AM';
            const routeSimpleTime = formatSimpleTimeRange(
              pickup1Clock,
              rt.is_round_trip && rt.return_arrival_time ? rt.return_arrival_time : rt.end_arrival_time,
              lang,
              pickup1Clock
            );
            const routeShortcutDays = formatShortcutDaysRange(rt.schedule_days, lang);
            const routeStartShort = extractShortAreaName(rt.start_address, tr(lang, 'Start', 'آغاز'), lang);
            const routeEndShort = extractShortAreaName(rt.end_address, tr(lang, 'End', 'منزل'), lang);

            return (
              <div
                key={rt.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setGuideRouteId(rt.id);
                  setGuideStep(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setGuideRouteId(rt.id);
                    setGuideStep(1);
                  }
                }}
                style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                className={`pr-raised-card rounded-3xl border p-4 sm:p-5 space-y-3.5 cursor-pointer select-none flex flex-col justify-between ${
                  isDark
                    ? 'bg-[#141419] border-white/15 text-white'
                    : 'bg-white border-zinc-200 text-[#0D0D10]'
                }`}
              >
                <div className="space-y-3">
                  {/* Top Row: LIVE Status + Quick Controls */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-black uppercase ${
                          rt.is_active
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : isDark
                            ? 'bg-zinc-800 text-zinc-300 border border-white/15'
                            : 'bg-zinc-100 text-zinc-600 border border-zinc-300'
                        }`}
                      >
                        {rt.is_active ? tr(lang, 'LIVE', 'لائیو') : tr(lang, 'PAUSED', 'بند')}
                      </span>
                      <span className={`text-[11px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {rt.is_round_trip ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleRouteActive(rt.id);
                        }}
                        className={`p-1.5 rounded-lg border text-[11px] font-bold ${
                          rt.is_active
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : isDark
                            ? 'bg-zinc-800 border-white/15 text-zinc-300'
                            : 'bg-zinc-100 border-zinc-300 text-zinc-600'
                        }`}
                        title={rt.is_active ? tr(lang, 'Pause route', 'بند کریں') : tr(lang, 'Activate route', 'آن کریں')}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditRoute(rt);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-black ${
                          isDark
                            ? 'bg-[#22222C] border-white/20 text-white'
                            : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-50'
                        }`}
                      >
                        {tr(lang, 'Edit', 'ایڈٹ')}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteRoute(rt.id);
                        }}
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                        aria-label="Delete route"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Title & From -> To */}
                  <div className="flex items-center gap-3">
                    <VehicleImage
                      src={vehicleSrc}
                      alt={formatVehicleLabel(rt.vehicle_name || driverFleetCategory?.name, lang)}
                      categorySlug={driverFleetCategory?.slug}
                      className={`w-16 h-12 rounded-xl border shrink-0 ${isDark ? 'border-white/15' : 'border-zinc-200'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-base font-black leading-snug">
                        {rt.title || `${routeStartShort} → ${routeEndShort}`}
                      </h3>
                      <p className={`text-xs font-bold leading-snug ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {routeStartShort} → {routeEndShort}
                      </p>
                      <p className={`text-xs font-mono font-extrabold mt-0.5 tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {formatVehicleLabel(rt.vehicle_name || driverFleetCategory?.name, lang)}
                        {rt.vehicle_number ? ` · ${rt.vehicle_number}` : ''} · {rt.total_distance_km} {tr(lang, 'km', 'کلومیٹر')}
                      </p>
                    </div>
                  </div>

                  {/* Prominent Split Raised Bar: Simple Time (Left) + Shortcut Days (Right) */}
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                      isDark ? 'bg-[#1B1B22] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span className="text-sm font-black tracking-tight truncate">
                        {routeSimpleTime}
                      </span>
                    </div>
                    <span
                      style={
                        isDark
                          ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                          : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                      }
                      className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black tracking-wide shrink-0 shadow-xs"
                    >
                      <CalendarDays className="w-3 h-3 shrink-0" />
                      <span>{routeShortcutDays}</span>
                    </span>
                  </div>

                  {/* Compact Seat Pills (#1..#N) — Pink Ladies / Blue Gents / Emerald Open */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {grid.map((s) => {
                      const isLadies = s.status === 'booked' && s.gender === 'ladies';
                      const isGents = s.status === 'booked' && s.gender === 'gents';
                      return (
                        <span
                          key={s.seat_number}
                          className={`pr-no-recolor inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-[11px] font-black font-mono ${
                            isLadies
                              ? 'bg-pink-100 border-pink-400 text-pink-900'
                              : isGents
                              ? 'bg-blue-100 border-blue-400 text-blue-900'
                              : 'bg-emerald-50 border-emerald-400 text-emerald-900'
                          }`}
                        >
                          <span>#{s.seat_number}</span>
                          {isLadies ? (
                            <Check className="w-3 h-3 text-pink-700 stroke-[3]" />
                          ) : isGents ? (
                            <Check className="w-3 h-3 text-blue-700 stroke-[3]" />
                          ) : (
                            <span>○</span>
                          )}
                        </span>
                      );
                    })}
                    <span className={`ml-auto text-xs font-black ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                      {avail} {tr(lang, 'open', 'خالی')} · {ladies}L / {gents}G
                    </span>
                  </div>
                </div>

                {/* Card Footer CTA -> Opens Fullscreen 3-Step Guide */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setGuideRouteId(rt.id);
                    setGuideStep(1);
                  }}
                  style={
                    isDark
                      ? {
                          backgroundColor: '#FFFFFF',
                          color: '#0D0D10',
                        }
                      : {
                          backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                          color: 'var(--pr-btn-primary-text, #FFFFFF)',
                        }
                  }
                  className="pr-no-recolor w-full py-3 px-3.5 rounded-xl bg-[#0D0D10] text-white text-xs sm:text-sm font-black flex items-center justify-between hover:opacity-90 transition-all shadow-sm"
                >
                  <span className="flex items-center gap-2">
                    <MapIcon className="w-4 h-4" />
                    <span>{tr(lang, 'Open Full Route, Vehicle & Seats', 'پورا روٹ، گاڑی اور سیٹیں کھولیں')}</span>
                  </span>
                  <ArrowRight className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* FULLSCREEN MULTI-STEP SAVED ROUTE GUIDE MODAL — Pure White Raised Style */}
      {activeGuideRoute && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4">
          <div
            style={!isDark ? { backgroundColor: 'var(--pr-bg, #FFFFFF)' } : undefined}
            className={`w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-3xl flex flex-col overflow-hidden border shadow-2xl ${
              isDark ? 'bg-[#0E0E13] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
            }`}
          >
            {/* Modal Header (Black Top Navigation Bar) */}
            <div
              style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
              className="pr-no-recolor px-4 py-3 border-b border-white/15 flex items-center justify-between gap-2 shrink-0"
            >
              <div className="min-w-0">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-300">
                  {tr(lang, `Route Guide · Step ${guideStep} of 3`, `روٹ گائیڈ · مرحلہ ${guideStep} / 3`)}
                </span>
                <h3 className="font-display text-sm sm:text-base font-black text-white truncate">
                  {activeGuideRoute.title || `${activeGuideRoute.start_address} → ${activeGuideRoute.end_address}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideRouteId(null)}
                style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#FFFFFF', borderColor: 'rgba(255,255,255,0.28)' }}
                className="pr-no-recolor w-8 h-8 rounded-full border flex items-center justify-center shrink-0 hover:opacity-85 transition-opacity"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Step Switcher Tabs — Crisp White Strip in Light Mode matching Reference 4 */}
            <div
              className={`px-4 py-2.5 border-b grid grid-cols-3 gap-2 shrink-0 ${
                isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-zinc-200'
              }`}
            >
              {[
                { step: 1 as const, en: '1. Route Map', ur: '1. روٹ میپ' },
                { step: 2 as const, en: '2. Pickups & Return', ur: '2. پک اپ اور واپسی' },
                { step: 3 as const, en: '3. Vehicle & Seats', ur: '3. گاڑی اور سیٹیں' },
              ].map((t) => {
                const isActive = guideStep === t.step;
                return (
                  <button
                    key={t.step}
                    type="button"
                    onClick={() => setGuideStep(t.step)}
                    style={
                      isActive
                        ? isDark
                          ? { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#FFFFFF' }
                          : { backgroundColor: '#0D0D10', color: '#FFFFFF', borderColor: '#0D0D10' }
                        : isDark
                        ? { backgroundColor: '#1D1D26', color: '#E4E4E7', borderColor: 'rgba(255,255,255,0.16)' }
                        : { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#E4E4E7' }
                    }
                    className="pr-no-recolor py-2 px-2 rounded-xl border text-[11px] font-extrabold transition-all truncate shadow-2xs"
                  >
                    {tr(lang, t.en, t.ur)}
                  </button>
                );
              })}
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {guideStep === 1 && (
                <div className="space-y-3">
                  <div className={`rounded-2xl overflow-hidden border ${isDark ? 'border-white/15' : 'border-zinc-200'}`}>
                    <StreetMap
                      center={[activeGuideRoute.start_lat, activeGuideRoute.start_lng]}
                      zoom={12}
                      pickup={{
                        label: activeGuideRoute.start_address,
                        lat: activeGuideRoute.start_lat,
                        lng: activeGuideRoute.start_lng,
                      }}
                      dropoff={{
                        label: activeGuideRoute.end_address,
                        lat: activeGuideRoute.end_lat,
                        lng: activeGuideRoute.end_lng,
                      }}
                      routeStops={(activeGuideRoute.stops || []).slice(0, 3).map((st, idx) => ({
                        label: st.address,
                        lat: st.lat,
                        lng: st.lng,
                        eta: st.eta_time,
                        order: idx + 2,
                      }))}
                      routeSeatsOverlay={activeGuideRoute.seats}
                      route={{
                        distanceKm: Number(activeGuideRoute.total_distance_km || 5),
                        durationMin: Number(activeGuideRoute.estimated_duration_min || 15),
                        coordinates:
                          Array.isArray(activeGuideRoute.route_polyline) &&
                          activeGuideRoute.route_polyline.length >= 2
                            ? activeGuideRoute.route_polyline
                            : [
                                [activeGuideRoute.start_lat, activeGuideRoute.start_lng],
                                ...(activeGuideRoute.stops || []).map((s) => [s.lat, s.lng] as [number, number]),
                                [activeGuideRoute.end_lat, activeGuideRoute.end_lng],
                              ],
                      }}
                      showDemandLayer={false}
                      heightClass="h-64 sm:h-80"
                    />
                  </div>

                  <div className={`pr-raised-box rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    isDark ? 'bg-[#1A1B22] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                  }`}>
                    <div className="font-bold">
                      {activeGuideRoute.total_distance_km} {tr(lang, 'km', 'کلومیٹر')} · ~{activeGuideRoute.estimated_duration_min} {tr(lang, 'min', 'منٹ')}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        triggerExternalUrl(
                          getGoogleMapsRouteUrl(
                            activeGuideRoute.start_lat,
                            activeGuideRoute.start_lng,
                            activeGuideRoute.end_lat,
                            activeGuideRoute.end_lng,
                            activeGuideRoute.start_address,
                            activeGuideRoute.end_address,
                            activeGuideRoute.stops
                          )
                        )
                      }
                      style={
                        isDark
                          ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                          : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                      }
                      className="pr-no-recolor px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Open Full Route on Google Maps', 'گوگل میپس میں روٹ کھولیں')}</span>
                    </button>
                  </div>
                </div>
              )}

              {guideStep === 2 && (
                <div className="space-y-3">
                  {/* Pickups 1-4 + End Point Timeline */}
                  <div className={`pr-raised-box rounded-2xl border p-3.5 space-y-2.5 ${
                    isDark ? 'bg-[#1A1B22] border-white/15' : 'bg-white border-zinc-200'
                  }`}>
                    <h4 className={`text-xs font-black uppercase tracking-wide ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Morning Route · Pickups & End Point', 'صبح کا روٹ · پک اپ پوائنٹس اور منزل')}
                    </h4>

                    <div className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      isDark ? 'bg-[#121217] border-emerald-500/50' : 'bg-white border-emerald-300'
                    }`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-emerald-600 text-white font-mono text-[11px] font-black flex items-center justify-center shrink-0">
                          1
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10px] font-black text-emerald-700 dark:text-emerald-400">
                            {tr(lang, 'Pickup 1', 'پہلا پک اپ')}
                          </div>
                          <div className="font-bold truncate">{activeGuideRoute.start_address}</div>
                        </div>
                      </div>
                      <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                        {activeGuideRoute.pickup_first_time || activeGuideRoute.leave_home_time}
                      </span>
                    </div>

                    {(activeGuideRoute.stops || []).slice(0, 3).map((st, idx) => (
                      <div
                        key={st.id || idx}
                        className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                          isDark ? 'bg-[#121217] border-white/15' : 'bg-white border-zinc-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-[#0D0D10] text-white font-mono text-[11px] font-black flex items-center justify-center shrink-0">
                            {idx + 2}
                          </span>
                          <div className="min-w-0">
                            <div className={`text-[10px] font-black ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {tr(lang, `Pickup ${idx + 2}`, `پک اپ ${idx + 2}`)}
                            </div>
                            <div className="font-bold truncate">{st.address}</div>
                          </div>
                        </div>
                        <span className="font-mono font-black shrink-0">{st.eta_time}</span>
                      </div>
                    ))}

                    <div className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      isDark ? 'bg-[#121217] border-rose-500/50' : 'bg-white border-rose-300'
                    }`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-rose-600 text-white font-mono text-[11px] font-black flex items-center justify-center shrink-0">
                          B
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10px] font-black text-rose-600 dark:text-rose-400">
                            {tr(lang, 'Final End Point', 'آخری منزل')}
                          </div>
                          <div className="font-bold truncate">{activeGuideRoute.end_address}</div>
                        </div>
                      </div>
                      <span className="font-mono font-black text-rose-700 dark:text-rose-400 shrink-0">
                        {activeGuideRoute.end_arrival_time}
                      </span>
                    </div>
                  </div>

                  {/* Timings + Shortcut Days Prominent Strip */}
                  <div className={`pr-raised-box rounded-2xl border p-3.5 space-y-2.5 text-xs ${
                    isDark ? 'bg-[#1A1B22] border-white/15' : 'bg-white border-zinc-200'
                  }`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-black">
                          {formatSimpleTimeRange(
                            activeGuideRoute.pickup_first_time || activeGuideRoute.leave_home_time,
                            activeGuideRoute.is_round_trip && activeGuideRoute.return_arrival_time
                              ? activeGuideRoute.return_arrival_time
                              : activeGuideRoute.end_arrival_time,
                            lang
                          )}
                        </span>
                      </div>
                      <span
                        style={
                          isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                            : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                        }
                        className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black tracking-wide shrink-0"
                      >
                        <CalendarDays className="w-3 h-3 shrink-0" />
                        <span>{formatShortcutDaysRange(activeGuideRoute.schedule_days, lang)}</span>
                      </span>
                    </div>

                    {activeGuideRoute.is_round_trip && (
                      <div className={`flex items-center justify-between gap-2 pt-2 border-t ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                        <span className="font-bold">
                          {tr(lang, 'Return Timings:', 'واپسی کا وقت:')}
                        </span>
                        <span className="font-mono font-extrabold">
                          {activeGuideRoute.return_departure_time} → {activeGuideRoute.return_arrival_time}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {(activeGuideRoute.service_types || []).map((st) => (
                        <span
                          key={st}
                          className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                            isDark ? 'bg-[#121217] border-white/15 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-[#0D0D10]'
                          }`}
                        >
                          {trService(lang, st)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {guideStep === 3 && (
                <div className="space-y-4">
                  {/* Full Vehicle Photo */}
                  <div className={`rounded-2xl border overflow-hidden ${isDark ? 'border-white/15 bg-[#121217]' : 'border-zinc-200 bg-zinc-100'}`}>
                    <div className="relative h-48 sm:h-56 w-full">
                      <VehicleImage
                        src={
                          activeGuideRoute.vehicle_photo_url ||
                          driverVehiclePhotoUrl ||
                          driverFleetCategory?.image_url
                        }
                        alt={activeGuideRoute.vehicle_name || 'Vehicle'}
                        categorySlug={driverFleetCategory?.slug}
                        className="w-full h-full object-cover rounded-none"
                      />
                      <div className="pr-no-recolor absolute bottom-2 left-2 right-2 rounded-xl bg-[#0D0D10]/85 px-3 py-2 flex items-center justify-between gap-2 text-white">
                        <span className="text-xs font-black truncate">
                          {formatVehicleLabel(activeGuideRoute.vehicle_name || driverFleetCategory?.name, lang)}
                        </span>
                        {activeGuideRoute.vehicle_number && (
                          <span className="px-2 py-0.5 rounded bg-white/15 font-mono text-[10px] font-bold shrink-0">
                            {activeGuideRoute.vehicle_number}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Interactive 5-Seat Cabin */}
                  <SeatMapSelector
                    seats={activeGuideRoute.seats}
                    totalSeats={activeGuideRoute.total_seats}
                    lang={lang}
                    mode="driver"
                    dark={isDark}
                    showPassengerNames
                    onDriverToggleSeat={(seatNum, status, gender) =>
                      void handleSavedRouteSeatToggle(activeGuideRoute.id, seatNum, status, gender)
                    }
                  />
                </div>
              )}
            </div>

            {/* Footer Next/Back Navigation */}
            <div className={`px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t grid grid-cols-2 gap-2.5 shrink-0 ${
              isDark ? 'bg-[#141419] border-white/15' : 'bg-white border-zinc-200'
            }`}>
              <button
                type="button"
                onClick={() => {
                  if (guideStep === 1) {
                    setGuideRouteId(null);
                  } else {
                    setGuideStep((s) => (s === 3 ? 2 : 1));
                  }
                }}
                style={
                  !isDark
                    ? {
                        backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                        color: 'var(--pr-btn-secondary-text, #0D0D10)',
                      }
                    : undefined
                }
                className={`pr-no-recolor py-3 px-4 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                  isDark ? 'border-white/20 bg-[#22222C] text-white' : 'border-zinc-300 bg-white text-[#0D0D10]'
                }`}
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                <span>
                  {guideStep === 1 ? tr(lang, 'Close', 'بند کریں') : tr(lang, 'Back', 'پیچھے')}
                </span>
              </button>

              {guideStep < 3 ? (
                <button
                  type="button"
                  onClick={() => setGuideStep((s) => (s === 1 ? 2 : 3))}
                  style={
                    isDark
                      ? {
                          backgroundColor: '#FFFFFF',
                          color: '#0D0D10',
                        }
                      : {
                          backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                          color: 'var(--pr-btn-primary-text, #FFFFFF)',
                        }
                  }
                  className="pr-no-recolor py-3 px-4 rounded-xl bg-[#0D0D10] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <span>
                    {guideStep === 1
                      ? tr(lang, 'Next: Pickups & Return', 'اگلا: پک اپ اور واپسی')
                      : tr(lang, 'Next: Vehicle & Seats', 'اگلا: گاڑی اور سیٹیں')}
                  </span>
                  <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    openEditRoute(activeGuideRoute);
                    setGuideRouteId(null);
                  }}
                  style={
                    isDark
                      ? {
                          backgroundColor: '#FFFFFF',
                          color: '#0D0D10',
                        }
                      : {
                          backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                          color: 'var(--pr-btn-primary-text, #FFFFFF)',
                        }
                  }
                  className="pr-no-recolor py-3 px-4 rounded-xl bg-[#0D0D10] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <span>{tr(lang, 'Edit This Route', 'روٹ ایڈٹ کریں')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FULL-SCREEN MAP PIN PICKER MODAL (FOR PICKUPS 1-4 OR END POINT) */}
      {pinTarget && (
        <div className="fixed inset-0 z-[60] bg-[#0D0D10] flex flex-col">
          {/* Top Search & Header */}
          <div className="px-3 py-2.5 bg-white border-b border-zinc-200 space-y-2 z-30 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setPinTarget(null)}
                  className="w-8 h-8 rounded-full border border-zinc-300 text-zinc-700 flex items-center justify-center shrink-0"
                  aria-label="Cancel pin picker"
                >
                  <X className="w-4 h-4" />
                </button>
                <span className="font-display text-xs sm:text-sm font-black text-[#0D0D10] truncate">
                  {getSlotLabel(pinTarget, lang)}
                </span>
              </div>
              <span className="text-[10.5px] font-bold text-zinc-600 shrink-0">
                {tr(lang, 'Move map to place pin', 'پن لگانے کے لیے نقشہ گھمائیں')}
              </span>
            </div>

            <LocationAutocomplete
              compactBar
              placeholder={tr(lang, 'Search area, chowk, sector, society...', 'علاقہ، چوک، سیکٹر یا سوسائٹی تلاش کریں...')}
              value={pinDraft}
              pinColor={pinTarget === 'end' ? 'red' : 'green'}
              onSelect={(pt) => {
                if (pt) {
                  setPinDraft(pt);
                  setPinFocus({ lat: pt.lat, lng: pt.lng, zoom: 15, ts: Date.now() });
                }
              }}
            />
          </div>

          {/* Full Map Canvas + Center Pin Overlay */}
          <div className="relative flex-1 min-h-[320px]">
            <div className="absolute inset-0">
              <StreetMap
                center={
                  pinDraft
                    ? [pinDraft.lat, pinDraft.lng]
                    : [33.664963, 73.087013]
                }
                zoom={14}
                focusTarget={pinFocus}
                centerPinMode
                hideMarkers
                fullBleed
                controlsLayout="compact-picker"
                showDemandLayer={false}
                heightClass="h-full"
                onCenterChange={(lat, lng) => handlePinMapCenterChange(lat, lng)}
                onMoveStateChange={(moving) => setPinMoving(moving)}
                onLocateUser={(lat, lng) => handlePinMapCenterChange(lat, lng)}
              />
            </div>

            <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
              <div className="relative flex flex-col items-center -translate-y-4">
                <div
                  className={`flex flex-col items-center transition-transform duration-150 ${
                    pinMoving ? '-translate-y-2.5 scale-110' : 'translate-y-0 scale-100'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-full border-[3px] flex items-center justify-center shadow-lg ${
                      pinTarget === 'end'
                        ? 'bg-red-600 border-white text-white'
                        : pinTarget === 'pickup1'
                        ? 'bg-emerald-600 border-white text-white'
                        : 'bg-[#0D0D10] border-white text-white'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div className="w-0.5 h-3.5 bg-[#0D0D10] rounded-full -mt-0.5" />
                </div>
                <div
                  className={`rounded-full bg-[#0D0D10]/70 transition-all duration-150 ${
                    pinMoving ? 'w-2.5 h-1 opacity-50 mt-1' : 'w-2 h-2 opacity-90 -mt-0.5 border border-white'
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Bottom Confirm Bar */}
          <div className="px-4 pt-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] bg-white border-t border-zinc-200 space-y-2.5 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-wider text-zinc-500">
                {getSlotLabel(pinTarget, lang)}
              </p>
              <p className="font-black text-sm text-[#0D0D10] flex items-center gap-2 truncate mt-0.5">
                {pinResolving && <Loader2 className="w-4 h-4 animate-spin text-[#0D0D10] shrink-0" />}
                <span className="truncate">
                  {pinDraft?.label || tr(lang, 'Selected Map Pin', 'منتخب شدہ مقام')}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPinTarget(null)}
                className="py-3.5 px-4 rounded-xl border-2 border-zinc-300 bg-white text-sm font-black text-[#0D0D10]"
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
              <button
                type="button"
                disabled={!pinDraft}
                onClick={confirmPinPickerLocation}
                className="pr-no-recolor py-3.5 px-4 rounded-xl bg-[#0D0D10] text-white text-sm font-black shadow-md disabled:opacity-50"
              >
                {tr(lang, 'Confirm Location', 'لوکیشن کنفرم کریں')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
