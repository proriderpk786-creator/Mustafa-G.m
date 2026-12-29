import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  CigaretteOff,
  Clock,
  Crosshair,
  ExternalLink,
  Loader2,
  Luggage,
  Map as MapIcon,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Repeat,
  Route as RouteIcon,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatVehicleLabel, tr, trDay, trService } from '../i18n/translations';
import type {
  Booking,
  DriverRoute,
  DriverRouteAmenities,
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
import {
  clearPendingPartnerRouteAiCommand,
  peekPendingPartnerRouteAiCommand,
  subscribePartnerRouteAiCommand,
  type PartnerRouteAiCommand,
} from '../utils/partnerAiBridge';
import { AnalogClockPicker } from './AnalogClockPicker';
import { VehicleImage } from './BrandMark';
import { DriverRoutePublishPopup } from './DriverRoutePublishPopup';
import { DriverRouteCard, DriverRouteDetailModal } from './DriverRouteSharedViews';
import { LocationAutocomplete, reverseGeocodePakistan } from './LocationAutocomplete';
import { SeatMapSelector, normalizeSeatGrid } from './SeatMapSelector';
import { StationaryMapPin, type StationaryMapPinVariant } from './StationaryMapPin';
import { StreetMap, type MapFocusTarget } from './StreetMap';

interface PartnerRoutesPanelProps {
  lang?: Language;
  profile: PartnerProfile;
  documents?: PartnerDocument[];
  fleetCategories?: FleetCategory[];
  onRefreshDashboard?: () => Promise<void> | void;
  pendingRequests?: Booking[];
  onOpenPendingSeatRequests?: () => void;
  onOpenDailyConsole?: () => void;
}

type WorkflowStep = 1 | 2 | 3 | 4 | 5;
type ScheduleMode = 'daily' | 'weekly' | 'one_time';
type RideServiceId = 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';

interface WaypointDraft {
  id: string;
  point: MapPoint | null;
  time: string;
}

type PinTarget =
  | { kind: 'pickup' }
  | { kind: 'dropoff' }
  | { kind: 'waypoint'; id: string; index: number };

type ClockTarget =
  | { kind: 'pickup' }
  | { kind: 'dropoff' }
  | { kind: 'returnDeparture' }
  | { kind: 'returnArrival' }
  | { kind: 'dualGoReturn' }
  | { kind: 'waypoint'; id: string; index: number };

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_WAYPOINTS = 8;

const SERVICE_OPTIONS: Array<{
  id: RideServiceId;
  en: string;
  ur: string;
  descEn: string;
  descUr: string;
}> = [
  {
    id: 'pick_and_drop',
    en: 'Pick & Drop',
    ur: 'پِک اینڈ ڈراپ',
    descEn: 'Scheduled monthly & daily commute',
    descUr: 'روزانہ اور ماہانہ پک اینڈ ڈراپ',
  },
  {
    id: 'ride_sharing',
    en: 'Ride Sharing',
    ur: 'رائیڈ شیئرنگ',
    descEn: 'Per-seat shared passenger ride',
    descUr: 'مشترکہ سیٹ پر سفر',
  },
  {
    id: 'fuel_sharing',
    en: 'Fuel Sharing',
    ur: 'فیول شیئرنگ',
    descEn: 'Split fuel cost along your route',
    descUr: 'راستے میں فیول شیئرنگ',
  },
];

const SCHEDULE_MODES: Array<{
  id: ScheduleMode;
  en: string;
  ur: string;
  subEn: string;
  subUr: string;
}> = [
  {
    id: 'daily',
    en: 'Daily Commute',
    ur: 'روزانہ روٹ',
    subEn: 'Mon–Fri or custom days',
    subUr: 'ہفتہ وار مقررہ دن',
  },
  {
    id: 'weekly',
    en: 'Weekly Plan',
    ur: 'ہفتہ وار شیڈول',
    subEn: 'Selected days every week',
    subUr: 'منتخب دن ہر ہفتے',
  },
  {
    id: 'one_time',
    en: 'Single Date',
    ur: 'ایک دن کا سفر',
    subEn: 'One specific travel date',
    subUr: 'کسی ایک تاریخ کے لیے',
  },
];

const WORKFLOW_STEPS: Array<{
  step: WorkflowStep;
  en: string;
  ur: string;
}> = [
  { step: 1, en: 'Setup', ur: 'بنیادی' },
  { step: 2, en: 'Time', ur: 'وقت' },
  { step: 3, en: 'Vehicle', ur: 'گاڑی' },
  { step: 4, en: 'Stops', ur: 'اسٹاپس' },
  { step: 5, en: 'Publish', ur: 'پبلش' },
];

function getIsoDateOffset(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getNextMondayIso(): string {
  const d = new Date();
  const day = d.getDay();
  const delta = day === 0 ? 1 : 8 - day;
  return getIsoDateOffset(delta);
}

function formatReadableDate(iso: string, lang: Language): string {
  if (!iso) return tr(lang, 'Select date', 'تاریخ منتخب کریں');
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(lang === 'ur' ? 'ur-PK' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function addMinutesToTimeLabel(timeStr: string, addMinutes: number): string {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec((timeStr || '').trim());
  if (!match) return timeStr || '08:45 AM';
  let h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  const total = (h * 60 + m + addMinutes + 24 * 60) % (24 * 60);
  const nextH24 = Math.floor(total / 60);
  const nextM = total % 60;
  const nextAmpm = nextH24 >= 12 ? 'PM' : 'AM';
  const nextH12 = nextH24 % 12 || 12;
  return `${nextH12}:${String(nextM).padStart(2, '0')} ${nextAmpm}`;
}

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
  pendingRequests = [],
  onOpenPendingSeatRequests,
  onOpenDailyConsole,
}) => {
  const toast = useToast();
  const { isDark, uiControls } = useTheme();
  const driverScheduleEnabled = uiControls?.driverScheduleEnabled !== false;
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
  const [workflowStep, setWorkflowStep] = useState<WorkflowStep>(1);

  // Published confirmation summary state
  const [publishedSummary, setPublishedSummary] = useState<{
    route: DriverRoute;
    scheduleMode: ScheduleMode;
    startDate: string;
  } | null>(null);

  // Saved Route Unified Details Modal
  const [guideRouteId, setGuideRouteId] = useState<string | null>(null);
  const [routeFilter, setRouteFilter] = useState<'all' | RideServiceId>('all');

  // Step 2 & Step 3 UI controls (Days Dropdown, Timing Flexibility, Date Range, Preferences)
  const [daysDropdownOpen, setDaysDropdownOpen] = useState(false);
  const [flexDropdownOpen, setFlexDropdownOpen] = useState(false);
  const [timingFlexibility, setTimingFlexibility] = useState<'exact' | 'flex15' | 'flex30'>('flex15');
  const [endDateMode, setEndDateMode] = useState<'ongoing' | 'date'>('ongoing');
  const [endDate, setEndDate] = useState<string>('');
  const [repeatWeekly, setRepeatWeekly] = useState<boolean>(true);
  const [vehicleAmenities, setVehicleAmenities] = useState<DriverRouteAmenities>({
    ac: true,
    smoking: 'no_smoking',
    music: false,
    ladies_friendly: true,
    luggage: true,
    charger: false,
    custom_offer: '',
  });

  // Map Pin Picker Modal State (strictly stationary center pin)
  const [pinTarget, setPinTarget] = useState<PinTarget | null>(null);
  const [pinDraft, setPinDraft] = useState<MapPoint | null>(null);
  const [pinFocus, setPinFocus] = useState<MapFocusTarget | null>(null);
  const [pinResolving, setPinResolving] = useState(false);
  const pinReverseSeqRef = useRef(0);
  const pinTimerRef = useRef<number | null>(null);

  // Global AnalogClockPicker modal target
  const [clockTarget, setClockTarget] = useState<ClockTarget | null>(null);

  // Workflow Form State
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('daily');
  const [startDate, setStartDate] = useState<string>(() => getIsoDateOffset(0));
  const [title, setTitle] = useState('');
  const [serviceTypes, setServiceTypes] = useState<RideServiceId[]>([
    'pick_and_drop',
    'ride_sharing',
  ]);
  const [pickupPoint, setPickupPoint] = useState<MapPoint | null>(null);
  const [pickupTime, setPickupTime] = useState('8:30 AM');
  const [endPoint, setEndPoint] = useState<MapPoint | null>(null);
  const [endArrivalTime, setEndArrivalTime] = useState('9:15 AM');
  const [waypoints, setWaypoints] = useState<WaypointDraft[]>([]);

  const [isRoundTrip, setIsRoundTrip] = useState(true);
  const [returnDepartureTime, setReturnDepartureTime] = useState('5:30 PM');
  const [returnArrivalTime, setReturnArrivalTime] = useState('6:15 PM');
  const [scheduleDays, setScheduleDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [packageDays, setPackageDays] = useState<number>(22);
  const [perPassengerFarePkr, setPerPassengerFarePkr] = useState<number>(0);

  const [totalSeats, setTotalSeats] = useState<number>(
    Math.max(1, Math.min(28, Number(profile.seating_capacity || 4)))
  );
  const [seats, setSeats] = useState<DriverRouteSeat[]>(() =>
    normalizeSeatGrid([], Math.max(1, Math.min(28, Number(profile.seating_capacity || 4))))
  );

  const [polyline, setPolyline] = useState<Array<[number, number]>>([]);
  const [totalDistanceKm, setTotalDistanceKm] = useState<number>(0);
  const [estimatedDurationMin, setEstimatedDurationMin] = useState<number>(0);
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
      if (list.length === 0 && myPartnerRoutes.length === 0 && !peekPendingPartnerRouteAiCommand()) {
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
    const onSeatUpdated = () => {
      void loadRoutes();
    };
    window.addEventListener('pr:route-seat-updated', onSeatUpdated);
    return () => window.removeEventListener('pr:route-seat-updated', onSeatUpdated);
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

  const filteredPublishedRoutes = useMemo(() => {
    if (routeFilter === 'all') return mergedRoutes;
    return mergedRoutes.filter((r) => (r.service_types || []).includes(routeFilter));
  }, [mergedRoutes, routeFilter]);

  // Build compacted intermediate stops from dynamic waypoints
  const compactStops = useMemo<DriverRouteStop[]>(() => {
    return waypoints
      .filter((w): w is WaypointDraft & { point: MapPoint } => Boolean(w.point))
      .map((item, idx) => ({
        id: item.id || `STP-${idx + 1}`,
        order: idx + 1,
        address: item.point.label,
        lat: item.point.lat,
        lng: item.point.lng,
        eta_time: item.time || pickupTime,
        return_eta_time: returnDepartureTime,
        km_from_start: pickupPoint
          ? Number(haversineKm(pickupPoint.lat, pickupPoint.lng, item.point.lat, item.point.lng).toFixed(1))
          : 0,
        is_auto_detected: false,
      }));
  }, [waypoints, pickupPoint, pickupTime, returnDepartureTime]);

  const resetForm = (baseSeatsCount?: number) => {
    const cap = Math.max(1, Math.min(28, Number(baseSeatsCount || profile.seating_capacity || 4)));
    setEditingRouteId(null);
    setWorkflowStep(1);
    setPublishedSummary(null);
    setScheduleMode('daily');
    setStartDate(getIsoDateOffset(0));
    setTitle('');
    setServiceTypes(['pick_and_drop', 'ride_sharing']);
    setPickupPoint(null);
    setPickupTime('8:30 AM');
    setEndPoint(null);
    setEndArrivalTime('9:15 AM');
    setWaypoints([]);
    setIsRoundTrip(true);
    setReturnDepartureTime('5:30 PM');
    setReturnArrivalTime('6:15 PM');
    setScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(22);
    setPerPassengerFarePkr(0);
    setTotalSeats(cap);
    setPolyline([]);
    setTotalDistanceKm(0);
    setEstimatedDurationMin(0);
    setSeats(normalizeSeatGrid([], cap));
    setVehicleAmenities({
      ac: true,
      smoking: 'no_smoking',
      music: false,
      ladies_friendly: true,
      luggage: true,
      charger: false,
      custom_offer: '',
    });
  };

  const openEditRoute = (r: DriverRoute) => {
    const rawStops = Array.isArray(r.stops) ? r.stops : [];
    setEditingRouteId(r.id);
    setPublishedSummary(null);
    setWorkflowStep(1);
    setScheduleMode(r.package_days === 1 ? 'one_time' : (r.schedule_days?.length || 0) >= 5 ? 'daily' : 'weekly');
    setStartDate(getIsoDateOffset(0));
    setTitle(r.title || '');
    setServiceTypes(
      r.service_types?.length
        ? (r.service_types.filter(
            (s): s is RideServiceId => s === 'pick_and_drop' || s === 'ride_sharing' || s === 'fuel_sharing'
          ) as RideServiceId[])
        : ['pick_and_drop', 'ride_sharing']
    );
    setPickupPoint({ label: r.start_address, lat: r.start_lat, lng: r.start_lng });
    setPickupTime(r.pickup_first_time || r.leave_home_time || '8:30 AM');
    setEndPoint({ label: r.end_address, lat: r.end_lat, lng: r.end_lng });
    setEndArrivalTime(r.end_arrival_time || '9:15 AM');
    setWaypoints(
      rawStops.slice(0, MAX_WAYPOINTS).map((st, idx) => ({
        id: st.id || `WP-${Date.now()}-${idx}`,
        point: { label: st.address, lat: Number(st.lat), lng: Number(st.lng) },
        time: st.eta_time || addMinutesToTimeLabel(r.pickup_first_time || '8:30 AM', (idx + 1) * 10),
      }))
    );
    setIsRoundTrip(Boolean(r.is_round_trip));
    setReturnDepartureTime(r.return_departure_time || '5:30 PM');
    setReturnArrivalTime(r.return_arrival_time || '6:15 PM');
    setScheduleDays(r.schedule_days?.length ? r.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(r.package_days || 22);
    setPerPassengerFarePkr(Math.max(0, Math.round(Number(r.per_passenger_fare_pkr || 0))));
    setTotalSeats(r.total_seats || 4);
    setPolyline(Array.isArray(r.route_polyline) ? r.route_polyline : []);
    setTotalDistanceKm(Number(r.total_distance_km || 0));
    setEstimatedDurationMin(Number(r.estimated_duration_min || 0));
    setSeats(normalizeSeatGrid(r.seats || [], r.total_seats || 4));
    setVehicleAmenities(
      r.vehicle_amenities
        ? {
            ac: Boolean(r.vehicle_amenities.ac),
            smoking: r.vehicle_amenities.smoking === 'allowed' ? 'allowed' : 'no_smoking',
            music: Boolean(r.vehicle_amenities.music),
            ladies_friendly: Boolean(r.vehicle_amenities.ladies_friendly),
            luggage: Boolean(r.vehicle_amenities.luggage),
            charger: Boolean(r.vehicle_amenities.charger),
            custom_offer: r.vehicle_amenities.custom_offer || '',
          }
        : {
            ac: true,
            smoking: 'no_smoking',
            music: false,
            ladies_friendly: true,
            luggage: true,
            charger: false,
            custom_offer: '',
          }
    );
    setEditorOpen(true);
  };

  const applyAiRouteCommand = useCallback(
    (cmd: PartnerRouteAiCommand, currentMerged: DriverRoute[]) => {
      if (cmd.type === 'open_route_builder') {
        clearPendingPartnerRouteAiCommand();
        setGuideRouteId(null);
        resetForm();
        setEditorOpen(true);
        return;
      }
      if (cmd.type === 'prefill_route_builder') {
        clearPendingPartnerRouteAiCommand();
        const d = cmd.draft;
        setGuideRouteId(null);
        setEditingRouteId(null);
        setPublishedSummary(null);
        setWorkflowStep(1);
        setScheduleMode(d.scheduleDays.length >= 5 ? 'daily' : 'weekly');
        setTitle(d.title || '');
        setServiceTypes(d.serviceTypes.length > 0 ? d.serviceTypes : ['pick_and_drop', 'ride_sharing']);
        setPickupPoint(d.pickup);
        setEndPoint(d.dropoff);
        setWaypoints(
          (d.waypoints || []).slice(0, MAX_WAYPOINTS).map((w, idx) => ({
            id: `WP-AI-${Date.now()}-${idx}`,
            point: w.point,
            time: w.time,
          }))
        );
        setPickupTime(d.pickupTime);
        setEndArrivalTime(d.endArrivalTime);
        setReturnDepartureTime(d.returnDepartureTime);
        setReturnArrivalTime(d.returnArrivalTime);
        setIsRoundTrip(d.isRoundTrip);
        setScheduleDays(d.scheduleDays);
        setPackageDays(d.packageDays);
        setPerPassengerFarePkr(Math.max(0, Math.round(Number(d.perPassengerFarePkr || 0))));
        setTotalSeats(d.totalSeats);
        setSeats(d.seats);
        setTotalDistanceKm(d.distanceKm);
        setEstimatedDurationMin(d.durationMin);
        setPolyline(d.polyline);
        setEditorOpen(true);
        return;
      }
      if (cmd.type === 'refresh_routes') {
        clearPendingPartnerRouteAiCommand();
        void loadRoutes();
        if (cmd.highlightRouteId) {
          setGuideRouteId(cmd.highlightRouteId);
        }
        return;
      }
      if (cmd.type === 'open_route_details') {
        const found = currentMerged.find((r) => r.id === cmd.routeId) || cmd.route;
        if (found) {
          clearPendingPartnerRouteAiCommand();
          if (!currentMerged.some((r) => r.id === found.id)) {
            setRoutes((prev) => [found, ...prev.filter((r) => r.id !== found.id)]);
          }
          setEditorOpen(false);
          setGuideRouteId(found.id);
        }
        return;
      }
      if (cmd.type === 'edit_route') {
        const found = currentMerged.find((r) => r.id === cmd.routeId) || cmd.route;
        if (found) {
          clearPendingPartnerRouteAiCommand();
          setGuideRouteId(null);
          openEditRoute(found);
        }
      }
    },
    [loadRoutes]
  );

  const mergedRoutesRef = useRef<DriverRoute[]>(mergedRoutes);
  mergedRoutesRef.current = mergedRoutes;

  useEffect(() => {
    const pending = peekPendingPartnerRouteAiCommand();
    if (pending) {
      applyAiRouteCommand(pending, mergedRoutes);
    }
  }, [mergedRoutes, applyAiRouteCommand]);

  useEffect(() => {
    return subscribePartnerRouteAiCommand((cmd) => {
      applyAiRouteCommand(cmd, mergedRoutesRef.current);
    });
  }, [applyAiRouteCommand]);

  const handleScheduleModeChange = (mode: ScheduleMode) => {
    setScheduleMode(mode);
    if (mode === 'daily') {
      setScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
      setPackageDays(22);
    } else if (mode === 'weekly') {
      if (scheduleDays.length === 0) setScheduleDays(['Mon', 'Wed', 'Fri']);
      setPackageDays(26);
    } else {
      const parsed = new Date(`${startDate}T12:00:00`);
      const dayName = WEEK_DAYS[(parsed.getDay() + 6) % 7] || 'Mon';
      setScheduleDays([dayName]);
      setPackageDays(1);
    }
  };

  const handleDateChange = (nextIso: string) => {
    setStartDate(nextIso);
    if (scheduleMode === 'one_time' && nextIso) {
      const parsed = new Date(`${nextIso}T12:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        const dayName = WEEK_DAYS[(parsed.getDay() + 6) % 7] || 'Mon';
        setScheduleDays([dayName]);
      }
    }
  };

  const handleCapacityChange = (nextCap: number) => {
    const clean = Math.max(1, Math.min(28, nextCap));
    setTotalSeats(clean);
    setSeats((prev) => normalizeSeatGrid(prev, clean));
  };

  const handleAddWaypoint = () => {
    if (waypoints.length >= MAX_WAYPOINTS) {
      toast.warning(
        tr(
          lang,
          `Maximum ${MAX_WAYPOINTS} intermediate stops supported per route.`,
          `فی روٹ زیادہ سے زیادہ ${MAX_WAYPOINTS} درمیانی اسٹاپس شامل ہو سکتے ہیں۔`
        )
      );
      return;
    }
    const suggestedTime = addMinutesToTimeLabel(pickupTime, (waypoints.length + 1) * 10);
    setWaypoints((prev) => [
      ...prev,
      {
        id: `WP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        point: null,
        time: suggestedTime,
      },
    ]);
  };

  const handleRemoveWaypoint = (id: string) => {
    setWaypoints((prev) => prev.filter((w) => w.id !== id));
  };

  const handleMoveWaypoint = (index: number, direction: -1 | 1) => {
    setWaypoints((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  };

  const handleUpdateWaypointPoint = (id: string, pt: MapPoint | null) => {
    setWaypoints((prev) => prev.map((w) => (w.id === id ? { ...w, point: pt } : w)));
  };

  const handleUpdateWaypointTime = (id: string, nextTime: string) => {
    setWaypoints((prev) => prev.map((w) => (w.id === id ? { ...w, time: nextTime } : w)));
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
          leaveHomeTime: pickupTime,
          returnDepartureTime,
          autoDetectStops,
        },
      });

      if (Array.isArray(res.coordinates) && res.coordinates.length >= 2) {
        setPolyline(res.coordinates);
      }
      if (Number(res.distanceKm || 0) > 0) {
        setTotalDistanceKm(Number(res.distanceKm));
      }
      if (Number(res.durationMin || 0) > 0) {
        setEstimatedDurationMin(Number(res.durationMin));
      }

      if (Array.isArray(res.stopEtas) && res.stopEtas.length >= 2) {
        const lastEta = res.stopEtas[res.stopEtas.length - 1];
        if (lastEta?.eta_time) setEndArrivalTime(lastEta.eta_time);
        if (lastEta?.return_eta_time) setReturnArrivalTime(lastEta.return_eta_time);
      }

      if (autoDetectStops && Array.isArray(res.suggestedStops) && res.suggestedStops.length > 0) {
        const picked = res.suggestedStops.slice(0, 4);
        setWaypoints(
          picked.map((st, idx) => ({
            id: `WP-AUTO-${Date.now()}-${idx}`,
            point: { label: st.address, lat: st.lat, lng: st.lng },
            time: st.eta_time || addMinutesToTimeLabel(pickupTime, (idx + 1) * 10),
          }))
        );
        toast.success(
          tr(
            lang,
            `${picked.length} intermediate stops auto-filled along your route.`,
            `آپ کے روٹ پر ${picked.length} درمیانی اسٹاپس خودکار شامل ہو گئے۔`
          )
        );
      }
    } catch {
      // Fallback gracefully — StreetMap also calculates routes live via Google Maps Routes API
    } finally {
      setDetectingRoute(false);
    }
  };

  // Automatic road preview when pickup, drop-off, or waypoints change
  const previewTriggerKey = useMemo(() => {
    if (!pickupPoint || !endPoint) return '';
    return [
      pickupPoint.lat.toFixed(4),
      pickupPoint.lng.toFixed(4),
      compactStops.map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join(';'),
      endPoint.lat.toFixed(4),
      endPoint.lng.toFixed(4),
    ].join('|');
  }, [pickupPoint, compactStops, endPoint]);

  useEffect(() => {
    if (!editorOpen || !previewTriggerKey || !pickupPoint || !endPoint) return;
    const t = window.setTimeout(() => {
      void runRoutePreview(pickupPoint, endPoint, compactStops, false);
    }, 350);
    return () => window.clearTimeout(t);
  }, [editorOpen, previewTriggerKey]);

  const handleAutoDetectClick = () => {
    if (!pickupPoint || !endPoint) {
      toast.warning(
        tr(
          lang,
          'Set Pickup and Final Drop-off first to auto-detect stops.',
          'اسٹاپس خودکار بھرنے کے لیے پہلے پک اپ اور آخری منزل منتخب کریں۔'
        )
      );
      return;
    }
    void runRoutePreview(pickupPoint, endPoint, compactStops, true);
  };

  // Stationary Map Pin Picker helpers
  const getPinTargetLabel = (target: PinTarget): string => {
    if (target.kind === 'pickup') return tr(lang, 'Stop #1 · Pickup Location', 'اسٹاپ 1 · پک اپ مقام');
    if (target.kind === 'dropoff') {
      return tr(
        lang,
        `Stop #${compactStops.length + 2} · Final Drop-off`,
        `اسٹاپ ${compactStops.length + 2} · آخری منزل`
      );
    }
    return tr(lang, `Stop #${target.index + 2} · Waypoint`, `اسٹاپ ${target.index + 2} · درمیانی اسٹاپ`);
  };

  const getPinTargetVariant = (target: PinTarget): StationaryMapPinVariant => {
    if (target.kind === 'pickup') return 'pickup';
    if (target.kind === 'dropoff') return 'dropoff';
    return 'waypoint';
  };

  const getPinTargetGlyph = (target: PinTarget): string => {
    if (target.kind === 'pickup') return '1';
    if (target.kind === 'dropoff') return String(compactStops.length + 2);
    return String(target.index + 2);
  };

  const openPinPickerFor = (target: PinTarget) => {
    let existing: MapPoint | null = null;
    if (target.kind === 'pickup') existing = pickupPoint;
    else if (target.kind === 'dropoff') existing = endPoint;
    else existing = waypoints.find((w) => w.id === target.id)?.point || null;

    const fallbackCenter: MapPoint = existing ||
      pickupPoint ||
      endPoint || {
        label: 'Faizabad Interchange, Islamabad / Rawalpindi',
        lat: 33.664963,
        lng: 73.087013,
      };

    setPinTarget(target);
    setPinDraft(existing || { label: fallbackCenter.label, lat: fallbackCenter.lat, lng: fallbackCenter.lng });
    setPinFocus({ lat: fallbackCenter.lat, lng: fallbackCenter.lng, zoom: 15, ts: Date.now() });
    setPinResolving(false);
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
    if (pinTarget.kind === 'pickup') setPickupPoint(cleanPoint);
    else if (pinTarget.kind === 'dropoff') {
      setEndPoint(cleanPoint);
      if (pickupPoint && workflowStep === 1) {
        setWorkflowStep(2);
      }
    } else handleUpdateWaypointPoint(pinTarget.id, cleanPoint);

    const confirmedName = getPinTargetLabel(pinTarget);
    setPinTarget(null);
    toast.success(`${confirmedName} ${tr(lang, 'confirmed.', 'کنفرم ہو گیا۔')}`);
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

  const canAdvanceFromStep = (step: WorkflowStep): boolean => {
    if (step === 1) return Boolean(pickupPoint && endPoint);
    if (step === 2) return Boolean(pickupTime && endArrivalTime && scheduleDays.length > 0);
    if (step === 3) return serviceTypes.length > 0 && totalSeats >= 1;
    return true;
  };

  const goToStep = (next: WorkflowStep) => {
    if (next > 1 && (!pickupPoint || !endPoint)) {
      toast.warning(
        tr(
          lang,
          'Please select both Pickup and Drop-off locations first.',
          'آگے بڑھنے سے پہلے پک اپ اور ڈراپ آف دونوں مقامات منتخب کریں۔'
        )
      );
      return;
    }
    if (next > 3 && serviceTypes.length === 0) {
      toast.warning(tr(lang, 'Select at least one ride type.', 'کم از کم ایک رائیڈ ٹائپ منتخب کریں۔'));
      return;
    }
    setWorkflowStep(next);
  };

  const handleSaveRoute = async () => {
    if (!driverScheduleEnabled) {
      toast.warning(
        tr(
          lang,
          'Driver Route Scheduling is currently paused by Admin.',
          'ڈرائیور روٹ شیڈولنگ اس وقت ایڈمن کی طرف سے عارضی طور پر بند ہے۔'
        )
      );
      return;
    }
    if (!pickupPoint || !endPoint) {
      toast.error(
        tr(
          lang,
          'Please set Pickup and Final Drop-off before publishing.',
          'روٹ پبلش کرنے سے پہلے پک اپ اور آخری منزل منتخب کریں۔'
        )
      );
      setWorkflowStep(1);
      return;
    }
    if (serviceTypes.length === 0) {
      toast.error(tr(lang, 'Select at least one ride type.', 'کم از کم ایک سروس منتخب کریں۔'));
      setWorkflowStep(3);
      return;
    }

    const fallbackPolyline: Array<[number, number]> =
      polyline.length >= 2
        ? polyline
        : [
            [pickupPoint.lat, pickupPoint.lng],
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
      title.trim() || `${pickupPoint.label.split(',')[0]} → ${endPoint.label.split(',')[0]}`;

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
            startAddress: pickupPoint.label,
            startLat: pickupPoint.lat,
            startLng: pickupPoint.lng,
            endAddress: endPoint.label,
            endLat: endPoint.lat,
            endLng: endPoint.lng,
            leaveHomeTime: pickupTime,
            pickupFirstTime: pickupTime,
            endArrivalTime,
            returnDepartureTime,
            returnArrivalTime,
            isRoundTrip,
            scheduleDays,
            packageDays,
            perPassengerFarePkr,
            totalDistanceKm: fallbackDist,
            estimatedDurationMin: fallbackDuration,
            vehicleCategoryId: profile.vehicle_category_id,
            vehicleName: profile.vehicle_name,
            vehicleNumber: profile.vehicle_number,
            vehicleAmenities,
            totalSeats,
            routePolyline: fallbackPolyline,
            stops: compactStops,
            seats,
          },
        });
        if (res?.route) {
          savedRoute = {
            ...res.route,
            vehicle_amenities: res.route.vehicle_amenities || vehicleAmenities,
          };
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
        start_address: pickupPoint.label,
        start_lat: pickupPoint.lat,
        start_lng: pickupPoint.lng,
        end_address: endPoint.label,
        end_lat: endPoint.lat,
        end_lng: endPoint.lng,
        leave_home_time: pickupTime,
        pickup_first_time: pickupTime,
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
        vehicle_amenities: vehicleAmenities,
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

      setRoutes((prev) => [firestorePayload, ...prev.filter((r) => r.id !== firestorePayload.id)]);

      toast.success(
        editingRouteId
          ? tr(lang, 'Route updated and synced live for passengers.', 'آپ کا روٹ اپڈیٹ ہو کر مسافروں کے لیے لائیو ہو گیا۔')
          : tr(lang, 'Route published live! Summary ready below.', 'آپ کا روٹ لائیو پبلش ہو گیا! مکمل خلاصہ نیچے موجود ہے۔')
      );

      setPublishedSummary({
        route: firestorePayload,
        scheduleMode,
        startDate,
      });
      setWorkflowStep(5);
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
          ? tr(lang, 'Route is now live for passengers.', 'روٹ اب مسافروں کے لیے آن ہے۔')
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
      if (publishedSummary?.route.id === routeId) setPublishedSummary(null);
      toast.success(tr(lang, 'Route deleted.', 'روٹ ختم کر دیا گیا۔'));
    } else {
      toast.error(tr(lang, 'Delete failed', 'روٹ ختم نہیں ہو سکا'));
    }
  };

  const mapPreviewRoute = useMemo<RouteResult | null>(() => {
    if (!pickupPoint || !endPoint) return null;
    const coords: Array<[number, number]> =
      polyline.length >= 2
        ? polyline
        : [
            [pickupPoint.lat, pickupPoint.lng],
            ...compactStops.map((s) => [s.lat, s.lng] as [number, number]),
            [endPoint.lat, endPoint.lng],
          ];
    return {
      distanceKm: totalDistanceKm || 5,
      durationMin: estimatedDurationMin || 15,
      coordinates: coords,
    };
  }, [pickupPoint, endPoint, polyline, compactStops, totalDistanceKm, estimatedDurationMin]);

  const editorMapCenter = useMemo<[number, number]>(() => {
    if (pickupPoint) return [pickupPoint.lat, pickupPoint.lng];
    if (endPoint) return [endPoint.lat, endPoint.lng];
    if (compactStops[0]) return [compactStops[0].lat, compactStops[0].lng];
    return [33.6844, 73.0479];
  }, [pickupPoint, endPoint, compactStops]);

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

  // Full sequential manifest for review & summary
  const sequentialManifest = useMemo(() => {
    const list: Array<{
      number: number;
      role: 'pickup' | 'waypoint' | 'dropoff';
      address: string;
      time: string;
    }> = [];
    if (pickupPoint) {
      list.push({
        number: 1,
        role: 'pickup',
        address: pickupPoint.label,
        time: pickupTime,
      });
    }
    compactStops.forEach((st, idx) => {
      list.push({
        number: idx + 2,
        role: 'waypoint',
        address: st.address,
        time: st.eta_time,
      });
    });
    if (endPoint) {
      list.push({
        number: compactStops.length + 2,
        role: 'dropoff',
        address: endPoint.label,
        time: endArrivalTime,
      });
    }
    return list;
  }, [pickupPoint, pickupTime, compactStops, endPoint, endArrivalTime]);

  const editorSeatSummary = useMemo(
    () => buildSeatStatusSummary(seats, totalSeats),
    [seats, totalSeats]
  );

  const editorTimeSummary = formatSimpleTimeRange(
    pickupTime,
    isRoundTrip ? returnArrivalTime : endArrivalTime,
    lang,
    pickupTime
  );
  const editorDaysSummary =
    scheduleMode === 'one_time'
      ? formatReadableDate(startDate, lang)
      : formatShortcutDaysRange(scheduleDays, lang);

  // Active clock picker value & title resolver
  const clockMeta = useMemo(() => {
    if (!clockTarget) return null;
    if (clockTarget.kind === 'pickup') {
      return {
        value: pickupTime,
        title: tr(lang, 'Departure Time', 'روانگی کا وقت'),
        dualMode: false,
      };
    }
    if (clockTarget.kind === 'dropoff') {
      return {
        value: endArrivalTime,
        title: tr(lang, 'Destination Arrival Time', 'منزل پر پہنچنے کا وقت'),
        dualMode: false,
      };
    }
    if (clockTarget.kind === 'returnDeparture') {
      return {
        value: returnDepartureTime,
        title: tr(lang, 'Return Departure Time', 'واپسی روانگی کا وقت'),
        dualMode: false,
      };
    }
    if (clockTarget.kind === 'returnArrival') {
      return {
        value: returnArrivalTime,
        title: tr(lang, 'Return Arrival Time', 'واپسی پہنچنے کا وقت'),
        dualMode: false,
      };
    }
    if (clockTarget.kind === 'dualGoReturn') {
      return {
        value: pickupTime,
        title: tr(lang, 'Go & Return Departure Times', 'جانے اور واپسی کے اوقات'),
        dualMode: true,
      };
    }
    const wp = waypoints.find((w) => w.id === clockTarget.id);
    return {
      value: wp?.time || pickupTime,
      title: tr(lang, `Stop #${clockTarget.index + 2} Pickup Time`, `اسٹاپ ${clockTarget.index + 2} کا وقت`),
      dualMode: false,
    };
  }, [clockTarget, pickupTime, endArrivalTime, returnDepartureTime, returnArrivalTime, waypoints, lang]);

  return (
    <div className="space-y-4 overflow-x-clip pb-28 md:pb-10 text-ds-text">
      {/* Compact Studio Title Bar — Keeps Active Routes Immediately Visible Above the Fold */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] border border-[#D4A017]/55 text-[#F5D680] flex items-center justify-center shrink-0">
            <RouteIcon className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-black tracking-tight text-ds-text truncate">
              {tr(lang, 'Route Publication Studio', 'روٹ پبلیکیشن اسٹوڈیو')}
            </h1>
            <p className="text-[11px] sm:text-xs text-ds-text-muted font-semibold truncate">
              {profile.vehicle_name ? formatVehicleLabel(profile.vehicle_name, lang) : tr(lang, 'Driver Vehicle', 'ڈرائیور گاڑی')}
              {profile.vehicle_number ? ` · ${profile.vehicle_number}` : ''} · {mergedRoutes.length}{' '}
              {tr(lang, mergedRoutes.length === 1 ? 'route' : 'routes', 'روٹس')}
            </p>
          </div>
        </div>

        {editorOpen && (
          <button
            type="button"
            onClick={() => {
              setEditorOpen(false);
              setPublishedSummary(null);
            }}
            className="pr-no-recolor px-3 py-1.5 rounded-full text-xs font-black inline-flex items-center gap-1.5 bg-ds-surface-alt border border-ds-border-strong text-ds-text hover:bg-ds-surface-warm whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{tr(lang, 'Close', 'بند کریں')}</span>
          </button>
        )}
      </div>

      {/* FAST 3-STEP FULL-SCREEN POPUP DRIVER ROUTE PUBLISHER (5–6 CLICKS TOTAL) */}
      <DriverRoutePublishPopup
        open={editorOpen}
        lang={lang}
        isDark={isDark}
        profile={profile}
        driverVehiclePhotoUrl={driverVehiclePhotoUrl}
        editingRouteId={editingRouteId}
        step={workflowStep}
        onChangeStep={(next) => setWorkflowStep(next)}
        pickupPoint={pickupPoint}
        onChangePickupPoint={(pt) => setPickupPoint(pt)}
        endPoint={endPoint}
        onChangeEndPoint={(pt) => setEndPoint(pt)}
        onOpenPinPicker={(target) => openPinPickerFor(target)}
        polyline={polyline}
        totalDistanceKm={totalDistanceKm}
        estimatedDurationMin={estimatedDurationMin}
        detectingRoute={detectingRoute}
        isRoundTrip={isRoundTrip}
        onChangeIsRoundTrip={(val) => setIsRoundTrip(val)}
        pickupTime={pickupTime}
        onChangePickupTime={(t) => {
          setPickupTime(t);
          setEndArrivalTime(addMinutesToTimeLabel(t, estimatedDurationMin || 45));
        }}
        returnDepartureTime={returnDepartureTime}
        onChangeReturnDepartureTime={(t) => {
          setReturnDepartureTime(t);
          setReturnArrivalTime(addMinutesToTimeLabel(t, estimatedDurationMin || 45));
        }}
        onOpenClock={(kind) => setClockTarget({ kind })}
        scheduleDays={scheduleDays}
        onChangeScheduleDays={(days, pkg) => {
          setScheduleDays(days);
          setPackageDays(pkg);
        }}
        daysDropdownOpen={daysDropdownOpen}
        onToggleDaysDropdown={() => setDaysDropdownOpen((o) => !o)}
        totalSeats={totalSeats}
        onChangeTotalSeats={(nextCap) => handleCapacityChange(nextCap)}
        perPassengerFarePkr={perPassengerFarePkr}
        onChangePerPassengerFarePkr={(fare) => setPerPassengerFarePkr(fare)}
        waypoints={waypoints}
        onAddWaypoint={handleAddWaypoint}
        onRemoveWaypoint={handleRemoveWaypoint}
        onUpdateWaypointPoint={handleUpdateWaypointPoint}
        onAutoDetectStops={handleAutoDetectClick}
        serviceTypes={serviceTypes}
        onToggleServiceType={(id) =>
          setServiceTypes((prev) =>
            prev.includes(id)
              ? prev.length > 1
                ? prev.filter((x) => x !== id)
                : prev
              : [...prev, id]
          )
        }
        vehicleAmenities={vehicleAmenities}
        onChangeVehicleAmenities={setVehicleAmenities}
        saving={saving}
        onSaveRoute={() => void handleSaveRoute()}
        publishedSummary={publishedSummary}
        onPublishAnother={() => {
          resetForm();
          setEditorOpen(true);
        }}
        onClose={() => {
          setPublishedSummary(null);
          setEditorOpen(false);
          resetForm();
        }}
      />

      {/* ACTIVE DRIVER ROUTES FEED — Unified Design with Black "+ Publish Route" Pill in Filter Bar */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-ds-text tabular-nums">
            {tr(lang, `Active Driver Routes (${filteredPublishedRoutes.length})`, `فعال ڈرائیور روٹس (${filteredPublishedRoutes.length})`)}
          </h2>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full">
            {driverScheduleEnabled ? (
              <button
                type="button"
                onClick={() => {
                  if (editorOpen) {
                    setEditorOpen(false);
                    setPublishedSummary(null);
                  } else {
                    resetForm();
                    setEditorOpen(true);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="pr-no-3d pr-no-recolor px-3 py-1.5 rounded-full bg-[#0D0D10] text-[#F5D680] border border-[#D4A017]/65 text-[11px] font-black whitespace-nowrap shrink-0 inline-flex items-center gap-1 shadow-xs hover:brightness-110 active:scale-95 transition-all"
              >
                {editorOpen ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.75]" />}
                <span>
                  {editorOpen
                    ? tr(lang, 'Close Builder', 'بند کریں')
                    : tr(lang, 'Publish Route', 'نیا روٹ')}
                </span>
              </button>
            ) : (
              <span className="px-3 py-1.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold whitespace-nowrap shrink-0">
                {tr(lang, 'Route Schedule Paused by Admin', 'روٹ شیڈول ایڈمن نے بند کیا ہے')}
              </span>
            )}

            {onOpenDailyConsole && mergedRoutes.length > 0 && (
              <button
                type="button"
                onClick={onOpenDailyConsole}
                className="pr-no-3d pr-no-recolor px-3 py-1.5 rounded-full bg-[#1E3A5F] text-white border border-[#1E3A5F] text-[11px] font-black whitespace-nowrap shrink-0 inline-flex items-center gap-1 shadow-xs hover:brightness-110 active:scale-95 transition-all"
              >
                <Navigation className="w-3 h-3" />
                <span>{tr(lang, 'Daily Activity', 'آج کا روٹ شروع کریں')}</span>
              </button>
            )}

            {(
              [
                { id: 'all', en: 'All', ur: 'تمام' },
                { id: 'pick_and_drop', en: 'Pick & Drop', ur: 'پک اینڈ ڈراپ' },
                { id: 'ride_sharing', en: 'Shared', ur: 'شیئرڈ' },
                { id: 'fuel_sharing', en: 'Fuel Share', ur: 'فیول شیئر' },
              ] as const
            ).map((f) => {
              const active = routeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRouteFilter(f.id)}
                  className={`pr-no-recolor px-3 py-1.5 rounded-full border text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? isDark
                        ? 'bg-ds-gold text-ds-obsidian border-ds-gold'
                        : 'bg-[#141519] text-white border-[#141519]'
                      : isDark
                      ? 'bg-ds-obsidian-soft border-white/15 text-zinc-300 hover:border-ds-gold/50'
                      : 'bg-white border-zinc-300 text-zinc-700 hover:border-[#C59B38]'
                  }`}
                >
                  {tr(lang, f.en, f.ur)}
                </button>
              );
            })}
          </div>
        </div>

        {loading && mergedRoutes.length === 0 ? (
          <div className="pr-raised-card p-8 rounded-ds-3xl border border-ds-border bg-ds-surface flex items-center justify-center gap-2 text-ds-sm font-bold text-ds-text-muted">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{tr(lang, 'Loading your published routes...', 'آپ کے روٹس لوڈ ہو رہے ہیں...')}</span>
          </div>
        ) : filteredPublishedRoutes.length === 0 ? (
          <div className="pr-raised-card p-8 rounded-ds-3xl border border-dashed border-ds-border-strong bg-ds-surface text-center space-y-2.5">
            <MapPin className="w-7 h-7 mx-auto text-ds-gold" />
            <p className="text-ds-base font-black text-ds-text">
              {mergedRoutes.length === 0
                ? tr(lang, 'No Published Routes Yet', 'ابھی کوئی روٹ پبلش نہیں ہوا')
                : tr(lang, 'No Routes in This Category', 'اس کیٹیگری میں کوئی روٹ نہیں')}
            </p>
            <p className="text-ds-xs sm:text-ds-sm text-ds-text-muted max-w-md mx-auto">
              {tr(
                lang,
                'Publish your route with pickup, drop-off, clock timings, and seats so passengers can view and book with you.',
                'پک اپ، منزل، وقت اور سیٹوں کے ساتھ اپنا روٹ پبلش کریں تاکہ مسافر آپ کے ساتھ بکنگ کر سکیں۔'
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {filteredPublishedRoutes.map((rt) => {
              const routePendingCount = (pendingRequests || []).filter((req) => {
                if (!req || !['searching', 'negotiating'].includes(req.status)) return false;
                return String(req.notes || '').includes(`[RouteSeat:${rt.id}`);
              }).length;
              return (
                <DriverRouteCard
                  key={rt.id}
                  route={{
                    ...rt,
                    partner_name: rt.partner_name || profile.owner_name || firebaseUser?.displayName || undefined,
                    partner_avatar_url: rt.partner_avatar_url || profile.avatar_url,
                    partner_rating: rt.partner_rating ?? profile.avg_rating,
                    vehicle_photo_url: rt.vehicle_photo_url || driverVehiclePhotoUrl,
                  }}
                  lang={lang}
                  mode="driver"
                  fleetCategories={fleetCategories}
                  pendingSeatRequestsCount={routePendingCount}
                  onOpenPendingSeatRequests={() => onOpenPendingSeatRequests?.()}
                  onViewDetails={(selected) => setGuideRouteId(selected.id)}
                  onToggleActive={(selected) => void handleToggleRouteActive(selected.id)}
                  onEdit={(selected) => openEditRoute(selected)}
                  onDelete={(selected) => void handleDeleteRoute(selected.id)}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* UNIFIED ROUTE DETAILS MODAL (Identical to Attachment 1 & Passenger View) */}
      <DriverRouteDetailModal
        route={
          activeGuideRoute
            ? {
                ...activeGuideRoute,
                partner_name:
                  activeGuideRoute.partner_name || profile.owner_name || firebaseUser?.displayName || undefined,
                partner_avatar_url: activeGuideRoute.partner_avatar_url || profile.avatar_url,
                partner_rating: activeGuideRoute.partner_rating ?? profile.avg_rating,
                vehicle_photo_url: activeGuideRoute.vehicle_photo_url || driverVehiclePhotoUrl,
              }
            : null
        }
        onClose={() => setGuideRouteId(null)}
        lang={lang}
        mode="driver"
        fleetCategories={fleetCategories}
        onDriverToggleSeat={(rt, seatNum) => {
          const grid = normalizeSeatGrid(rt.seats || [], rt.total_seats || 4);
          const current = grid.find((s) => s.seat_number === seatNum);
          if (!current || current.status === 'available') {
            void handleSavedRouteSeatToggle(rt.id, seatNum, 'booked', 'ladies');
          } else if (current.gender === 'ladies') {
            void handleSavedRouteSeatToggle(rt.id, seatNum, 'booked', 'gents');
          } else {
            void handleSavedRouteSeatToggle(rt.id, seatNum, 'available', null);
          }
        }}
        onDriverEditRoute={(rt) => openEditRoute(rt)}
        onDriverToggleActive={(rt) => void handleToggleRouteActive(rt.id)}
      />

      {/* FULL-SCREEN MAP PIN PICKER MODAL (COMPACT, STYLISH, STRICTLY STATIONARY PIN) */}
      {pinTarget && (
        <div className="fixed inset-0 z-[80] bg-ds-obsidian flex flex-col">
          <div className="px-3.5 py-3 bg-ds-surface border-b border-ds-border space-y-2.5 z-30 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setPinTarget(null)}
                  className="w-9 h-9 rounded-full border border-ds-border bg-ds-surface-alt text-ds-text flex items-center justify-center shrink-0"
                  aria-label="Cancel pin picker"
                >
                  <X className="w-4 h-4" />
                </button>
                <span className="font-display text-ds-sm font-black text-ds-text truncate">
                  {getPinTargetLabel(pinTarget)}
                </span>
              </div>
              <span className="text-ds-2xs font-bold text-ds-text-muted shrink-0">
                {tr(lang, 'Pan map under stationary pin', 'پن کے نیچے نقشہ گھمائیں')}
              </span>
            </div>

            <LocationAutocomplete
              compactBar
              placeholder={tr(lang, 'Search area, chowk, sector, society...', 'علاقہ، چوک، سیکٹر یا سوسائٹی تلاش کریں...')}
              value={pinDraft}
              pinColor={pinTarget.kind === 'dropoff' ? 'red' : 'green'}
              cityLockName={profile?.operating_city || 'Islamabad'}
              onSelect={(pt) => {
                if (pt) {
                  setPinDraft(pt);
                  setPinFocus({ lat: pt.lat, lng: pt.lng, zoom: 15, ts: Date.now() });
                }
              }}
            />
          </div>

          {/* Full Map Canvas + Strictly Stationary Compact Pin */}
          <div className="relative flex-1 min-h-[20rem]">
            <div className="absolute inset-0">
              <StreetMap
                center={pinDraft ? [pinDraft.lat, pinDraft.lng] : [33.664963, 73.087013]}
                zoom={15}
                focusTarget={pinFocus}
                centerPinMode
                hideMarkers
                fullBleed
                controlsLayout="compact-picker"
                showDemandLayer={false}
                heightClass="h-full"
                onCenterChange={(lat, lng) => handlePinMapCenterChange(lat, lng)}
                onLocateUser={(lat, lng) => handlePinMapCenterChange(lat, lng)}
              />
            </div>

            <StationaryMapPin
              variant={getPinTargetVariant(pinTarget)}
              glyph={getPinTargetGlyph(pinTarget)}
            />
          </div>

          {/* Bottom Confirm Bar */}
          <div className="px-4 pt-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] bg-ds-surface border-t border-ds-border space-y-3 shrink-0">
            <div className="min-w-0">
              <p className="text-ds-2xs font-bold text-ds-text-muted">
                {getPinTargetLabel(pinTarget)}
              </p>
              <p className="font-bold text-ds-sm text-ds-text flex items-center gap-2 truncate mt-0.5">
                {pinResolving && <Loader2 className="w-4 h-4 animate-spin text-ds-gold shrink-0" />}
                <span className="truncate">
                  {pinDraft?.label || tr(lang, 'Selected Map Pin', 'منتخب شدہ مقام')}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPinTarget(null)}
                className="min-h-ds-touch py-3 px-4 rounded-ds-xl border border-ds-border bg-ds-surface-alt text-ds-sm font-black text-ds-text"
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
              <button
                type="button"
                disabled={!pinDraft}
                onClick={confirmPinPickerLocation}
                className="pr-no-recolor min-h-ds-touch py-3 px-4 rounded-ds-xl bg-ds-obsidian border border-ds-gold/60 text-ds-gold-bright text-ds-sm font-black shadow-md disabled:opacity-50"
              >
                {tr(lang, 'Confirm Location', 'لوکیشن کنفرم کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GLOBAL INTERACTIVE ANALOG CLOCK PICKER */}
      {clockTarget && clockMeta && (
        <AnalogClockPicker
          value={clockMeta.value}
          title={clockMeta.title}
          lang={lang}
          dualMode={clockMeta.dualMode}
          returnEnabled={isRoundTrip}
          pickupValue={pickupTime}
          dropoffValue={returnDepartureTime}
          onConfirmDual={(goFormatted, returnFormatted) => {
            setPickupTime(goFormatted);
            if (returnFormatted) {
              setReturnDepartureTime(returnFormatted);
              setReturnArrivalTime(addMinutesToTimeLabel(returnFormatted, estimatedDurationMin || 45));
            }
          }}
          onChange={(formatted) => {
            if (clockTarget.kind === 'pickup') {
              setPickupTime(formatted);
              if (estimatedDurationMin > 0) {
                setEndArrivalTime(addMinutesToTimeLabel(formatted, estimatedDurationMin));
              }
            } else if (clockTarget.kind === 'dropoff') {
              setEndArrivalTime(formatted);
            } else if (clockTarget.kind === 'returnDeparture') {
              setReturnDepartureTime(formatted);
              if (estimatedDurationMin > 0) {
                setReturnArrivalTime(addMinutesToTimeLabel(formatted, estimatedDurationMin));
              }
            } else if (clockTarget.kind === 'returnArrival') {
              setReturnArrivalTime(formatted);
            } else if (clockTarget.kind === 'waypoint') {
              handleUpdateWaypointTime(clockTarget.id, formatted);
            }
          }}
          onClose={() => setClockTarget(null)}
        />
      )}
    </div>
  );
};
