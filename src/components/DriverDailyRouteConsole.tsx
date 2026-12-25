import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Headphones,
  History,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Radio,
  RotateCcw,
  Route as RouteIcon,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Booking, DriverRoute, DriverRouteSeat, Language, PartnerProfile, SeatGender } from '../types';
import { extractShortAreaName, getGoogleMapsRouteUrl, triggerExternalUrl } from '../utils/bookingExpiry';
import {
  formatShortClockLabel,
  getSeatPositionLabel,
  parseRouteSeatTag,
} from '../utils/routeSeatMeta';
import { CarCabinSeatDiagram } from './CarCabinSeatDiagram';
import { RouteMiniMapPreview } from './DriverRouteSharedViews';
import { normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap } from './StreetMap';

type DailyShiftKey = 'morning' | 'return' | 'summary';
type StopLegStage = 'waiting' | 'picked_up' | 'in_transit' | 'dropped_off';

interface DailyLegPersistence {
  dateKey: string;
  activeShift: DailyShiftKey;
  busyInTransit: boolean;
  goingStartedAt?: string | null;
  goingEndedAt?: string | null;
  returnStartedAt?: string | null;
  returnEndedAt?: string | null;
  stopStages: Record<string, StopLegStage>;
}

interface RosterPassengerRow {
  rowKey: string;
  seatNumber: number;
  seatPosition: string;
  passengerName: string;
  gender: SeatGender;
  pickupShort: string;
  dropoffShort: string;
  stopTime: string;
  farePkr: number;
  trip?: Booking;
  stage: StopLegStage;
}

interface DriverDailyRouteConsoleProps {
  lang?: Language;
  dark?: boolean;
  profile?: PartnerProfile | null;
  routes: DriverRoute[];
  trips: Booking[];
  requestedRides?: Booking[];
  driverGps?: { lat: number; lng: number } | null;
  gpsSharing: boolean;
  onToggleOnline?: (desiredOnline?: boolean) => Promise<void> | void;
  onToggleGpsSharing: () => void;
  onRefresh: () => Promise<void> | void;
  onTransitionTrip?: (tripId: string, nextStatus: string) => Promise<void> | void;
  onOpenComm?: (booking: Booking, tab: 'call' | 'chat') => void;
  onOpenFullHistory: () => void;
  onOpenSupport: () => void;
  onOpenRoutes?: () => void;
}

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatClockNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRouteDaysSummary(days: string[] | undefined, lang: Language): string {
  const clean = Array.isArray(days) ? days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  if (clean.length >= 7) return tr(lang, 'Daily (7 Days)', 'روزانہ (7 دن)');
  if (clean.length === 6) return tr(lang, 'Mon–Sat', 'پیر تا ہفتہ');
  if (clean.length === 5 && clean.includes('Mon') && clean.includes('Fri')) {
    return tr(lang, 'Mon–Fri', 'پیر تا جمعہ');
  }
  return clean.slice(0, 4).join(', ');
}

export const DriverDailyRouteConsole: React.FC<DriverDailyRouteConsoleProps> = ({
  lang = 'en',
  dark = false,
  profile = null,
  routes,
  trips,
  driverGps = null,
  gpsSharing,
  onToggleOnline,
  onToggleGpsSharing,
  onTransitionTrip,
  onOpenComm,
  onOpenFullHistory,
  onOpenSupport,
  onOpenRoutes,
}) => {
  const todayKey = getTodayDateKey();

  const activeScheduleTrips = useMemo(
    () =>
      (trips || []).filter(
        (t) =>
          t &&
          t.booking_mode === 'schedule' &&
          ['confirmed', 'on_the_way', 'arrived', 'started', 'completed'].includes(
            String(t.status || '').toLowerCase()
          )
      ),
    [trips]
  );

  // Build route choices: real published DriverRoutes, or fallback synthetic corridor from active schedule trip
  const routeChoices = useMemo<DriverRoute[]>(() => {
    const activeOnes = (routes || []).filter((r) => r.is_active !== false);
    const list = activeOnes.length > 0 ? activeOnes : routes || [];
    if (list.length > 0) return list;

    if (activeScheduleTrips.length > 0) {
      const firstTrip = activeScheduleTrips[0];
      const cap = Math.max(4, Number(profile?.seating_capacity || 4));
      return [
        {
          id: `schedule-corridor-${firstTrip.id}`,
          partner_id: profile?.user_id || firstTrip.partner_id || 'partner',
          partner_name: profile?.owner_name,
          title: `${extractShortAreaName(firstTrip.pickup_address, 'Pickup', lang)} → ${extractShortAreaName(firstTrip.dropoff_address, 'Drop-off', lang)}`,
          service_types: [firstTrip.service_type || 'pick_and_drop'],
          start_address: firstTrip.pickup_address,
          start_lat: firstTrip.pickup_lat,
          start_lng: firstTrip.pickup_lng,
          end_address: firstTrip.dropoff_address,
          end_lat: firstTrip.dropoff_lat,
          end_lng: firstTrip.dropoff_lng,
          leave_home_time: firstTrip.pickup_time || '08:00',
          pickup_first_time: firstTrip.pickup_time || '08:00',
          end_arrival_time: firstTrip.expected_dropoff_time || '08:45',
          return_departure_time: '17:30',
          return_arrival_time: '18:15',
          is_round_trip: Boolean(firstTrip.return_journey),
          schedule_days:
            Array.isArray(firstTrip.schedule_days) && firstTrip.schedule_days.length > 0
              ? firstTrip.schedule_days
              : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          package_days: 22,
          total_distance_km: Number(firstTrip.distance_km || 8),
          estimated_duration_min: Number(firstTrip.duration_min || 25),
          vehicle_category_id: profile?.vehicle_category_id || firstTrip.vehicle_category_id || 'economy',
          vehicle_name: profile?.vehicle_name || 'Verified Vehicle',
          vehicle_number: profile?.vehicle_number || '',
          total_seats: cap,
          rate_per_km_pkr: 40,
          route_polyline: [
            [firstTrip.pickup_lat, firstTrip.pickup_lng],
            [firstTrip.dropoff_lat, firstTrip.dropoff_lng],
          ],
          stops: [],
          seats: normalizeSeatGrid([], cap),
          available_seats_count: cap,
          booked_ladies_count: 0,
          booked_gents_count: 0,
          is_active: true,
          created_at: firstTrip.created_at,
          updated_at: firstTrip.created_at,
        },
      ];
    }
    return [];
  }, [routes, activeScheduleTrips, profile, lang]);

  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const selectedRoute = useMemo(
    () => routeChoices.find((r) => r.id === selectedRouteId) || routeChoices[0] || null,
    [routeChoices, selectedRouteId]
  );

  useEffect(() => {
    if (!selectedRouteId && routeChoices.length > 0) {
      setSelectedRouteId(routeChoices[0].id);
    }
  }, [routeChoices, selectedRouteId]);

  const storageKey = useMemo(
    () =>
      `pr_driver_daily_console_${profile?.user_id || selectedRoute?.partner_id || 'drv'}_${
        selectedRoute?.id || 'none'
      }_${todayKey}`,
    [profile?.user_id, selectedRoute?.partner_id, selectedRoute?.id, todayKey]
  );

  const [dailyState, setDailyState] = useState<DailyLegPersistence>({
    dateKey: todayKey,
    activeShift: 'morning',
    busyInTransit: false,
    goingStartedAt: null,
    goingEndedAt: null,
    returnStartedAt: null,
    returnEndedAt: null,
    stopStages: {},
  });

  const [showCabinPreview, setShowCabinPreview] = useState<boolean>(true);
  const [showFullMapModal, setShowFullMapModal] = useState<boolean>(false);

  // Load persisted daily run state when route changes
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as DailyLegPersistence;
        if (parsed && parsed.dateKey === todayKey) {
          setDailyState(parsed);
          return;
        }
      }
    } catch {
      // ignore
    }
    setDailyState({
      dateKey: todayKey,
      activeShift: 'morning',
      busyInTransit: false,
      goingStartedAt: null,
      goingEndedAt: null,
      returnStartedAt: null,
      returnEndedAt: null,
      stopStages: {},
    });
  }, [storageKey, todayKey]);

  const updateDailyState = (updater: (prev: DailyLegPersistence) => DailyLegPersistence) => {
    setDailyState((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Match real bookings belonging to the selected route
  const routeLinkedTrips = useMemo(() => {
    if (!selectedRoute) return [];
    return (trips || []).filter((t) => {
      if (!t || !['confirmed', 'on_the_way', 'arrived', 'started', 'completed'].includes(String(t.status || '').toLowerCase())) {
        return false;
      }
      const parsed = parseRouteSeatTag(t.notes);
      if (parsed?.routeId === selectedRoute.id) return true;
      if (routeChoices.length <= 1 && t.booking_mode === 'schedule') return true;
      return false;
    });
  }, [selectedRoute, trips, routeChoices.length]);

  const activeShift = dailyState.activeShift;
  const isReturnMode = activeShift === 'return';

  // Assemble real passenger pickup / drop-off roster from booked route seats + real trips
  const passengerRows = useMemo<RosterPassengerRow[]>(() => {
    if (!selectedRoute) return [];
    const totalSeats = Math.max(2, Number(selectedRoute.total_seats || 4));
    const normalizedSeats = normalizeSeatGrid(selectedRoute.seats || [], totalSeats);
    const rows: RosterPassengerRow[] = [];
    const usedTripIds = new Set<string>();

    // First pass: map seats from the route definition that are booked for this leg
    normalizedSeats.forEach((seat: DriverRouteSeat) => {
      const legBooked = isReturnMode
        ? seat.return_status === 'booked' || (seat.status === 'booked' && !seat.morning_status)
        : seat.morning_status === 'booked' || seat.status === 'booked';

      const matchedTrip = routeLinkedTrips.find((t) => {
        const tag = parseRouteSeatTag(t.notes);
        if (seat.booking_id && t.id === seat.booking_id) return true;
        if (seat.seat_booking_id && t.id === seat.seat_booking_id) return true;
        if (tag?.seatNumbers?.includes(seat.seat_number)) return true;
        return false;
      });

      if (!legBooked && !matchedTrip) return;
      if (matchedTrip) usedTripIds.add(matchedTrip.id);

      const tag = matchedTrip ? parseRouteSeatTag(matchedTrip.notes) : null;
      const gender: SeatGender =
        (isReturnMode ? seat.return_gender : seat.morning_gender) ||
        seat.gender ||
        tag?.gender ||
        'gents';

      const rawStart = matchedTrip?.pickup_address || selectedRoute.start_address;
      const rawEnd = matchedTrip?.dropoff_address || selectedRoute.end_address;
      const pickupShort = extractShortAreaName(
        isReturnMode ? rawEnd : rawStart,
        tr(lang, 'Pick-up', 'پک اپ'),
        lang
      );
      const dropoffShort = extractShortAreaName(
        isReturnMode ? rawStart : rawEnd,
        tr(lang, 'Drop-off', 'منزل'),
        lang
      );

      const rowKey = matchedTrip
        ? `${activeShift}:trip:${matchedTrip.id}:s${seat.seat_number}`
        : `${activeShift}:seat:${seat.seat_number}`;

      let derivedStage: StopLegStage = dailyState.stopStages[rowKey] || 'waiting';
      if (!dailyState.stopStages[rowKey] && matchedTrip) {
        const st = String(matchedTrip.status || '').toLowerCase();
        if (st === 'completed') derivedStage = 'dropped_off';
        else if (st === 'started') derivedStage = 'in_transit';
        else if (st === 'arrived') derivedStage = 'picked_up';
      }

      const pkgDays = Math.max(1, tag?.packageDays || selectedRoute.package_days || 22);
      const tripTotalFare = Number(
        matchedTrip?.agreed_fare_pkr ||
          matchedTrip?.total_bill_pkr ||
          matchedTrip?.proposed_fare_pkr ||
          selectedRoute.per_passenger_fare_pkr ||
          selectedRoute.auto_fare_pkr ||
          0
      );
      const dailyFarePkr =
        tag?.bookingPackageType === 'daily'
          ? Math.round(tripTotalFare)
          : Math.max(1, Math.round(tripTotalFare / pkgDays));

      rows.push({
        rowKey,
        seatNumber: seat.seat_number,
        seatPosition: getSeatPositionLabel(seat.seat_number, totalSeats, lang),
        passengerName:
          matchedTrip?.passenger_name ||
          seat.passenger_name ||
          tr(lang, `Booked Passenger #${seat.seat_number}`, `بک شدہ مسافر #${seat.seat_number}`),
        gender,
        pickupShort,
        dropoffShort,
        stopTime: formatShortClockLabel(
          isReturnMode
            ? selectedRoute.return_departure_time || selectedRoute.end_arrival_time
            : matchedTrip?.pickup_time || selectedRoute.pickup_first_time || selectedRoute.leave_home_time
        ),
        farePkr: dailyFarePkr,
        trip: matchedTrip,
        stage: derivedStage,
      });
    });

    // Second pass: include any active route trips not yet mapped to a seat slot
    routeLinkedTrips.forEach((trip, idx) => {
      if (usedTripIds.has(trip.id)) return;
      const tag = parseRouteSeatTag(trip.notes);
      const seatNum = tag?.seatNumbers?.[0] || idx + 1;
      const rowKey = `${activeShift}:trip:${trip.id}`;
      let derivedStage: StopLegStage = dailyState.stopStages[rowKey] || 'waiting';
      if (!dailyState.stopStages[rowKey]) {
        const st = String(trip.status || '').toLowerCase();
        if (st === 'completed') derivedStage = 'dropped_off';
        else if (st === 'started') derivedStage = 'in_transit';
        else if (st === 'arrived') derivedStage = 'picked_up';
      }
      const pkgDays = Math.max(1, tag?.packageDays || selectedRoute.package_days || 22);
      const totalFare = Number(trip.agreed_fare_pkr || trip.total_bill_pkr || trip.proposed_fare_pkr || 0);
      rows.push({
        rowKey,
        seatNumber: seatNum,
        seatPosition: getSeatPositionLabel(seatNum, totalSeats, lang),
        passengerName: trip.passenger_name || tr(lang, 'Passenger', 'مسافر'),
        gender: tag?.gender || 'gents',
        pickupShort: extractShortAreaName(
          isReturnMode ? trip.dropoff_address : trip.pickup_address,
          tr(lang, 'Pick-up', 'پک اپ'),
          lang
        ),
        dropoffShort: extractShortAreaName(
          isReturnMode ? trip.pickup_address : trip.dropoff_address,
          tr(lang, 'Drop-off', 'منزل'),
          lang
        ),
        stopTime: formatShortClockLabel(
          isReturnMode ? selectedRoute.return_departure_time : trip.pickup_time
        ),
        farePkr: tag?.bookingPackageType === 'daily' ? Math.round(totalFare) : Math.max(1, Math.round(totalFare / pkgDays)),
        trip,
        stage: derivedStage,
      });
    });

    return rows.sort((a, b) => a.seatNumber - b.seatNumber);
  }, [selectedRoute, routeLinkedTrips, activeShift, isReturnMode, dailyState.stopStages, lang]);

  const totalSeats = Math.max(2, Number(selectedRoute?.total_seats || 4));
  const bookedSeatsCount = Math.max(
    passengerRows.length,
    (selectedRoute?.seats || []).filter((s) => s.status === 'booked').length
  );

  // Merge route seats + linked trips for accurate cabin display
  const cabinSeats = useMemo<DriverRouteSeat[]>(() => {
    if (!selectedRoute) return [];
    const base = normalizeSeatGrid(selectedRoute.seats || [], totalSeats);
    return base.map((seat) => {
      const matched = passengerRows.find((r) => r.seatNumber === seat.seat_number);
      if (matched) {
        return {
          ...seat,
          status: 'booked',
          gender: matched.gender,
          passenger_name: matched.passengerName,
          booking_id: matched.trip?.id || seat.booking_id,
        };
      }
      return seat;
    });
  }, [selectedRoute, totalSeats, passengerRows]);

  const isDriverOnline = Boolean(profile?.is_online);
  const startLabel = selectedRoute
    ? extractShortAreaName(selectedRoute.start_address, tr(lang, 'Start Point', 'شروعات'), lang)
    : '';
  const endLabel = selectedRoute
    ? extractShortAreaName(selectedRoute.end_address, tr(lang, 'Destination', 'منزل'), lang)
    : '';
  const activeStartLabel = isReturnMode ? endLabel : startLabel;
  const activeEndLabel = isReturnMode ? startLabel : endLabel;

  const isGoingRunning = Boolean(dailyState.goingStartedAt && !dailyState.goingEndedAt);
  const isReturnRunning = Boolean(dailyState.returnStartedAt && !dailyState.returnEndedAt);
  const isActiveBusy = dailyState.busyInTransit || isGoingRunning || isReturnRunning;

  const droppedOffCount = passengerRows.filter((r) => r.stage === 'dropped_off').length;
  const totalDailyFarePkr = passengerRows.reduce((acc, r) => acc + Math.max(0, r.farePkr), 0);

  const cycleRowStage = (row: RosterPassengerRow) => {
    const order: StopLegStage[] = ['waiting', 'picked_up', 'in_transit', 'dropped_off'];
    const currentIdx = order.indexOf(row.stage);
    const nextStage = order[(currentIdx + 1) % order.length];
    updateDailyState((prev) => ({
      ...prev,
      busyInTransit: nextStage === 'picked_up' || nextStage === 'in_transit' ? true : prev.busyInTransit,
      stopStages: {
        ...prev.stopStages,
        [row.rowKey]: nextStage,
      },
    }));
  };

  const handleStartGoingLeg = async () => {
    if (!isDriverOnline && onToggleOnline) {
      await onToggleOnline(true);
    }
    if (!gpsSharing) {
      onToggleGpsSharing();
    }
    updateDailyState((prev) => ({
      ...prev,
      activeShift: 'morning',
      busyInTransit: true,
      goingStartedAt: prev.goingStartedAt || formatClockNow(),
      goingEndedAt: null,
    }));
    // Advance confirmed route trips to on_the_way seamlessly if applicable
    if (onTransitionTrip) {
      const confirmedTrips = routeLinkedTrips.filter((t) => t.status === 'confirmed');
      if (confirmedTrips.length > 0) {
        try {
          await Promise.resolve(onTransitionTrip(confirmedTrips[0].id, 'on_the_way'));
        } catch {
          // ignore
        }
      }
    }
  };

  const handleCompleteGoingLeg = () => {
    const nowTime = formatClockNow();
    const updatedStages = { ...dailyState.stopStages };
    passengerRows.forEach((r) => {
      updatedStages[r.rowKey] = 'dropped_off';
    });
    updateDailyState((prev) => ({
      ...prev,
      goingStartedAt: prev.goingStartedAt || nowTime,
      goingEndedAt: nowTime,
      busyInTransit: false,
      activeShift: selectedRoute?.is_round_trip ? 'return' : 'summary',
      stopStages: updatedStages,
    }));
  };

  const handleStartReturnLeg = async () => {
    if (!isDriverOnline && onToggleOnline) {
      await onToggleOnline(true);
    }
    if (!gpsSharing) {
      onToggleGpsSharing();
    }
    updateDailyState((prev) => ({
      ...prev,
      activeShift: 'return',
      busyInTransit: true,
      returnStartedAt: prev.returnStartedAt || formatClockNow(),
      returnEndedAt: null,
    }));
  };

  const handleCompleteReturnLeg = () => {
    const nowTime = formatClockNow();
    const updatedStages = { ...dailyState.stopStages };
    passengerRows.forEach((r) => {
      updatedStages[r.rowKey] = 'dropped_off';
    });
    updateDailyState((prev) => ({
      ...prev,
      returnStartedAt: prev.returnStartedAt || nowTime,
      returnEndedAt: nowTime,
      busyInTransit: false,
      activeShift: 'summary',
      stopStages: updatedStages,
    }));
  };

  const handleOpenGpsNav = () => {
    if (!selectedRoute) return;
    const oLat = isReturnMode ? selectedRoute.end_lat : selectedRoute.start_lat;
    const oLng = isReturnMode ? selectedRoute.end_lng : selectedRoute.start_lng;
    const dLat = isReturnMode ? selectedRoute.start_lat : selectedRoute.end_lat;
    const dLng = isReturnMode ? selectedRoute.start_lng : selectedRoute.end_lng;
    const url = getGoogleMapsRouteUrl(
      driverGps?.lat ?? oLat,
      driverGps?.lng ?? oLng,
      dLat,
      dLng,
      activeStartLabel,
      activeEndLabel,
      (selectedRoute.stops || []).map((s) => ({ lat: s.lat, lng: s.lng, address: s.address }))
    );
    triggerExternalUrl(url);
  };

  // Fallback empty state when driver hasn't published a route or accepted a schedule trip yet
  if (!selectedRoute) {
    return (
      <div
        className={`rounded-3xl border p-8 text-center space-y-4 ${
          dark ? 'bg-[#12151E] border-white/15 text-white' : 'bg-white border-ds-border-warm text-ds-text'
        }`}
      >
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0F766E] to-[#1D4ED8] text-white flex items-center justify-center mx-auto shadow-md">
          <RouteIcon className="w-7 h-7" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-lg font-black">
            {tr(lang, 'No Active Route Assigned Yet', 'ابھی کوئی فعال روٹ موجود نہیں')}
          </h3>
          <p className={`text-xs sm:text-sm ${dark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            {tr(
              lang,
              'Publish your daily route in My Routes so you can manage Morning Going & Evening Return seats and passenger pickup order from this clean dashboard.',
              'اپنا روزانہ کا روٹ "میرے روٹس" میں شائع کریں تاکہ صبح اور واپسی کے مسافروں کی فہرست اور سیٹیں یہاں آسانی سے چلا سکیں۔'
            )}
          </p>
        </div>
        {onOpenRoutes && (
          <button
            type="button"
            onClick={onOpenRoutes}
            className="pr-no-recolor px-5 py-3 rounded-2xl bg-[#1E3A5F] text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 shadow-sm hover:brightness-110"
          >
            <CarFront className="w-4 h-4" />
            <span>{tr(lang, 'Open My Routes & Publish', 'میرے روٹس کھولیں')}</span>
          </button>
        )}
      </div>
    );
  }

  const stagePillMeta: Record<StopLegStage, { label: string; cls: string }> = {
    waiting: {
      label: tr(lang, 'Waiting', 'انتظار'),
      cls: dark ? 'bg-white/10 text-zinc-200 border-white/15' : 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]',
    },
    picked_up: {
      label: tr(lang, 'Picked Up', 'سوار ہو گئے'),
      cls: 'pr-no-recolor bg-[#DCFCE7] text-[#166534] border-[#86EFAC]',
    },
    in_transit: {
      label: tr(lang, 'In Transit', 'سفر میں'),
      cls: 'pr-no-recolor bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]',
    },
    dropped_off: {
      label: tr(lang, 'Dropped Off ✓', 'اتار دیے گئے ✓'),
      cls: 'pr-no-recolor bg-[#059669] text-white border-[#047857]',
    },
  };

  return (
    <div className="space-y-4">
      {/* Multi-Route Switcher when driver runs >1 route */}
      {routeChoices.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {routeChoices.map((rt) => {
            const active = rt.id === selectedRoute.id;
            return (
              <button
                key={rt.id}
                type="button"
                onClick={() => setSelectedRouteId(rt.id)}
                className={`pr-no-recolor shrink-0 px-3.5 py-2 rounded-2xl border text-xs font-extrabold transition-all ${
                  active
                    ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] shadow-xs'
                    : dark
                    ? 'bg-ds-obsidian-soft border-white/15 text-zinc-300'
                    : 'bg-white border-zinc-300 text-zinc-700'
                }`}
              >
                {extractShortAreaName(rt.start_address, 'Start', lang)} →{' '}
                {extractShortAreaName(rt.end_address, 'End', lang)}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Mockup 1 Card Frame */}
      <div
        className={`rounded-3xl border overflow-hidden shadow-md ${
          dark ? 'bg-[#12151E] border-white/15 text-white' : 'bg-white border-[#CBD5E1] text-[#0F172A]'
        }`}
      >
        {/* Top Branded Header Bar (Matching Mockup 1 Screens 1, 3, 4) */}
        <div className="pr-no-recolor bg-gradient-to-r from-[#0F766E] via-[#0E7490] to-[#1D4ED8] text-white px-4 py-3.5 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black tracking-tight">
              {activeShift === 'summary'
                ? tr(lang, 'Full Route Summary & Completed', 'مکمل روٹ اور سفر کی تکمیل')
                : activeShift === 'return'
                ? tr(lang, 'Driver Return Route & Busy Status', 'واپسی کا روٹ اور مصروف اسٹیٹس')
                : tr(lang, 'Driver Dashboard - Active', 'ڈرائیور ڈیش بورڈ — ایکٹیو')}
            </h3>
            <p className="text-[11px] text-white/85 font-semibold">
              {activeShift === 'summary'
                ? tr(lang, 'آج کا مکمل دو طرفہ سفر ریکارڈ', 'Today’s Complete Both-Ways Report')
                : activeShift === 'return'
                ? tr(lang, 'واپسی کا سفر · Drop-off Order', 'Return Corridor · Drop-off Order')
                : tr(lang, 'آن لائن اسٹیٹس اور صبح کا روٹ', 'Morning Outbound & Passenger Pickup Order')}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-black tabular-nums">
            {bookedSeatsCount}/{totalSeats} {tr(lang, 'Seats', 'سیٹیں')}
          </span>
        </div>

        {/* SCREEN 4: FULL ROUTE SUMMARY & COMPLETED VIEW */}
        {activeShift === 'summary' ? (
          <div className="p-4 sm:p-5 space-y-3.5">
            <div
              className={`rounded-2xl border p-4 text-center space-y-1.5 ${
                dark ? 'bg-emerald-950/35 border-emerald-500/40' : 'bg-[#ECFDF5] border-[#6EE7B7]'
              }`}
            >
              <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-xs">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm sm:text-base font-black text-[#065F46] dark:text-emerald-200">
                {selectedRoute.is_round_trip
                  ? tr(lang, 'Return Trip Completed Successfully!', 'واپسی کا سفر مکمل ہو گیا!')
                  : tr(lang, 'Today’s Route Completed Successfully!', 'آج کا روٹ کامیابی سے مکمل ہو گیا!')}
              </p>
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {startLabel} ⇄ {endLabel}
              </p>
            </div>

            {/* Both Ways Summary */}
            <div
              className={`rounded-2xl border p-3.5 space-y-2 ${
                dark ? 'bg-white/5 border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
              }`}
            >
              <p className="text-xs font-black uppercase tracking-wider opacity-75">
                {tr(lang, 'Both Ways Summary', 'آنے اور جانے کا خلاصہ')}
              </p>
              <div className="space-y-1.5 text-xs font-bold">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <ArrowRight className="w-3.5 h-3.5" />
                    {tr(lang, 'Going (جانا):', 'جانا:')}
                  </span>
                  <span className="tabular-nums">
                    {dailyState.goingStartedAt || formatShortClockLabel(selectedRoute.pickup_first_time)} –{' '}
                    {dailyState.goingEndedAt || formatShortClockLabel(selectedRoute.end_arrival_time)}{' '}
                    ({tr(lang, 'Complete', 'مکمل')})
                  </span>
                </div>
                {selectedRoute.is_round_trip && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400">
                      <ArrowLeft className="w-3.5 h-3.5" />
                      {tr(lang, 'Return (واپسی):', 'واپسی:')}
                    </span>
                    <span className="tabular-nums">
                      {dailyState.returnStartedAt || formatShortClockLabel(selectedRoute.return_departure_time)} –{' '}
                      {dailyState.returnEndedAt || formatShortClockLabel(selectedRoute.return_arrival_time)}{' '}
                      ({dailyState.returnEndedAt ? tr(lang, 'Complete', 'مکمل') : tr(lang, 'Pending', 'باقی')})
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/10 dark:border-white/10">
                  <span className="opacity-75">{tr(lang, 'Total Distance:', 'کل فاصلہ:')}</span>
                  <span className="font-black tabular-nums">
                    {(
                      Number(selectedRoute.total_distance_km || 0) *
                      (selectedRoute.is_round_trip ? 2 : 1)
                    ).toFixed(1)}{' '}
                    km ({selectedRoute.is_round_trip ? tr(lang, 'Round Trip', 'دو طرفہ') : tr(lang, 'One Way', 'یک طرفہ')})
                  </span>
                </div>
              </div>
            </div>

            {/* Driver Daily Report & Passenger Attendance */}
            <div className="grid grid-cols-2 gap-2.5">
              <div
                className={`rounded-2xl border p-3 ${
                  dark ? 'bg-white/5 border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
                }`}
              >
                <p className="text-[11px] font-bold opacity-70">
                  {tr(lang, 'Driver Status', 'ڈرائیور اسٹیٹس')}
                </p>
                <p className="text-sm font-black mt-0.5">
                  {isDriverOnline ? tr(lang, 'Online & Ready', 'آن لائن') : tr(lang, 'Now Offline', 'آف لائن')}
                </p>
              </div>
              <div
                className={`rounded-2xl border p-3 ${
                  dark ? 'bg-white/5 border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
                }`}
              >
                <p className="text-[11px] font-bold opacity-70">
                  {tr(lang, 'Passenger Attendance', 'مسافروں کی حاضری')}
                </p>
                <p className="text-sm font-black mt-0.5 tabular-nums">
                  {droppedOffCount}/{Math.max(bookedSeatsCount, passengerRows.length)}{' '}
                  {tr(lang, 'Safe Drop-off', 'بحفاظت پہنچ گئے')}
                </p>
              </div>
            </div>

            {/* Estimated Daily Earnings */}
            {totalDailyFarePkr > 0 && (
              <div
                className={`rounded-2xl border p-3.5 flex items-center justify-between ${
                  dark ? 'bg-emerald-950/25 border-emerald-500/30' : 'bg-[#ECFDF5] border-[#A7F3D0]'
                }`}
              >
                <span className="text-xs font-extrabold">
                  {tr(lang, 'Today’s Route Seat Fare', 'آج کے روٹ کا مجموعی کرایہ')}
                </span>
                <span className="text-base font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                  Rs. {totalDailyFarePkr.toLocaleString()}
                </span>
              </div>
            )}

            {/* Shift Switch + Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenFullHistory}
                className="pr-no-recolor py-3 px-4 rounded-2xl bg-[#1E3A5F] text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-sm hover:brightness-110"
              >
                <History className="w-4 h-4" />
                <span>{tr(lang, 'View Full Trip History', 'مکمل ہسٹری دیکھیں')}</span>
              </button>
              <button
                type="button"
                onClick={onOpenSupport}
                className="py-3 px-4 rounded-2xl border border-rose-300 bg-rose-50 text-rose-700 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 hover:bg-rose-100"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>{tr(lang, 'Report Issue / Support', 'مسئلہ رپورٹ / ہیلپ لائن')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                updateDailyState((prev) => ({
                  ...prev,
                  activeShift: 'morning',
                  goingStartedAt: null,
                  goingEndedAt: null,
                  returnStartedAt: null,
                  returnEndedAt: null,
                  stopStages: {},
                }))
              }
              className="w-full py-2.5 rounded-xl border border-dashed border-zinc-400 text-xs font-bold opacity-80 hover:opacity-100 flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Start / Switch Shift Again', 'آج کا روٹ دوبارہ شروع کریں')}</span>
            </button>
          </div>
        ) : (
          /* SCREENS 1 & 3: MORNING OUTBOUND OR EVENING RETURN BUSY CONSOLE */
          <div className="p-4 sm:p-5 space-y-4">
            {/* STATUS / ONLINE & BUSY BANNER */}
            {isReturnMode && isActiveBusy ? (
              /* Mockup 1 Screen 3: Amber BUSY - IN TRANSIT Card */
              <div className="pr-no-recolor rounded-2xl border-2 border-[#F59E0B] bg-[#FFFBEB] text-[#78350F] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-[#D97706] animate-pulse shrink-0" />
                    <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                      {tr(lang, 'Status: BUSY - IN TRANSIT', 'اسٹیٹس: مصروف — واپسی کا سفر')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateDailyState((prev) => ({ ...prev, busyInTransit: false }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-900"
                  >
                    {tr(lang, 'Pause Busy', 'پاز کریں')}
                  </button>
                </div>
                <p className="text-[11px] font-bold opacity-90">
                  {tr(
                    lang,
                    'Busy Mode Auto-Enabled during active ride. New instant pings are paused.',
                    'واپسی کے سفر کے دوران مصروف موڈ خودکار فعال ہے تاکہ نئی فوری کالز تنگ نہ کریں۔'
                  )}
                </p>
              </div>
            ) : (
              /* Mockup 1 Screen 1: ONLINE & ACTIVE + Shift Switch */
              <div
                className={`rounded-2xl border p-3.5 space-y-3 ${
                  isDriverOnline
                    ? dark
                      ? 'bg-emerald-950/30 border-emerald-500/40'
                      : 'bg-[#ECFDF5] border-[#6EE7B7]'
                    : dark
                    ? 'bg-white/5 border-white/15'
                    : 'bg-[#F8FAFC] border-[#CBD5E1]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                        isDriverOnline ? 'bg-emerald-500 shadow-[0_0_10px_#10b981]' : 'bg-zinc-400'
                      }`}
                    />
                    <div>
                      <p className="text-xs sm:text-sm font-black tracking-tight">
                        {isDriverOnline
                          ? tr(lang, 'ONLINE & ACTIVE (آن لائن اور ایکٹیو)', 'آن لائن اور ایکٹیو')
                          : tr(lang, 'OFFLINE — Tap Switch to Go Online', 'آف لائن — آن لائن ہونے کے لیے بٹن دبائیں')}
                      </p>
                      <p className="text-[11px] font-semibold opacity-75">
                        {isActiveBusy
                          ? tr(lang, 'Status: Busy with Passengers (سواریوں کے ساتھ مصروف)', 'سواریوں کے ساتھ مصروف')
                          : tr(lang, 'Status: Ready on Scheduled Route', 'روٹ کے لیے تیار')}
                      </p>
                    </div>
                  </div>

                  {onToggleOnline && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isDriverOnline}
                      onClick={() => void onToggleOnline(!isDriverOnline)}
                      className={`pr-no-recolor w-13 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 ${
                        isDriverOnline ? 'bg-[#16A34A] justify-end' : 'bg-zinc-400 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                    </button>
                  )}
                </div>

                {/* Morning Going vs Evening Return Shift Toggle */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateDailyState((prev) => ({ ...prev, activeShift: 'morning' }))
                    }
                    className={`pr-no-recolor py-2 px-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                      activeShift === 'morning'
                        ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                        : dark
                        ? 'bg-white/5 border-white/15 text-zinc-300'
                        : 'bg-white border-zinc-300 text-zinc-700'
                    }`}
                  >
                    {tr(lang, 'Morning (Going)', 'صبح (جانا)')}
                  </button>
                  {selectedRoute.is_round_trip && (
                    <button
                      type="button"
                      onClick={() =>
                        updateDailyState((prev) => ({ ...prev, activeShift: 'return' }))
                      }
                      className={`pr-no-recolor py-2 px-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                        activeShift === 'return'
                          ? 'bg-[#D97706] text-white border-[#B45309]'
                          : dark
                          ? 'bg-white/5 border-white/15 text-zinc-300'
                          : 'bg-white border-zinc-300 text-zinc-700'
                      }`}
                    >
                      {tr(lang, 'Evening (Return)', 'شام (واپسی)')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateDailyState((prev) => ({ ...prev, activeShift: 'summary' }))
                    }
                    className={`col-span-2 sm:col-span-1 py-2 px-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                      dark
                        ? 'bg-white/5 border-white/15 text-zinc-300 hover:bg-white/10'
                        : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    {tr(lang, 'Today Summary', 'آج کا خلاصہ')}
                  </button>
                </div>
              </div>
            )}

            {/* Today's Ride Summary + Map / Cabin Preview (Mockup 1 S1 + Mockup 3 S2) */}
            <div
              className={`rounded-2xl border p-3.5 space-y-3 ${
                dark ? 'bg-white/5 border-white/12' : 'bg-[#F8FAFC] border-[#E2E8F0]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    {isReturnMode
                      ? tr(lang, 'Evening Return Corridor', 'شام واپسی کا روٹ')
                      : tr(lang, 'Today’s Route Summary', 'آج کا روٹ')}
                  </p>
                  <h4 className="text-sm sm:text-base font-black flex items-center gap-1.5 mt-0.5">
                    <span>{activeStartLabel}</span>
                    <ArrowRight className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>{activeEndLabel}</span>
                  </h4>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-bold">
                  <Radio className="w-3 h-3" />
                  {gpsSharing
                    ? tr(lang, 'Active & Tracking', 'لائیو ٹریکنگ فعال')
                    : tr(lang, 'Scheduled', 'شیڈولڈ')}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div
                  className={`rounded-xl border p-2 ${
                    dark ? 'bg-black/20 border-white/10' : 'bg-white border-zinc-200'
                  }`}
                >
                  <p className="text-[10px] font-bold opacity-65 flex items-center gap-1">
                    <CalendarDays className="w-3 h-3" />
                    {tr(lang, 'Date', 'دن')}
                  </p>
                  <p className="text-xs font-black mt-0.5">
                    {formatRouteDaysSummary(selectedRoute.schedule_days, lang)}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-2 ${
                    dark ? 'bg-black/20 border-white/10' : 'bg-white border-zinc-200'
                  }`}
                >
                  <p className="text-[10px] font-bold opacity-65 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {tr(lang, 'Shift', 'وقت')}
                  </p>
                  <p className="text-xs font-black mt-0.5 tabular-nums">
                    {formatShortClockLabel(
                      isReturnMode
                        ? selectedRoute.return_departure_time || selectedRoute.end_arrival_time
                        : selectedRoute.pickup_first_time || selectedRoute.leave_home_time
                    )}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-2 ${
                    dark ? 'bg-black/20 border-white/10' : 'bg-white border-zinc-200'
                  }`}
                >
                  <p className="text-[10px] font-bold opacity-65 flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    {tr(lang, 'Distance', 'فاصلہ')}
                  </p>
                  <p className="text-xs font-black mt-0.5 tabular-nums">
                    {Number(selectedRoute.total_distance_km || 0).toFixed(1)} km
                  </p>
                </div>
              </div>

              {/* Compact Route Map Preview + Toggle Cabin Seat View */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowFullMapModal((v) => !v)}
                  className="text-xs font-extrabold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5 hover:underline"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showFullMapModal
                      ? tr(lang, 'Minimize Live Map', 'میپ چھوٹا کریں')
                      : tr(lang, 'Show Route Map', 'روٹ میپ دیکھیں')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCabinPreview((v) => !v)}
                  className="text-xs font-extrabold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5 hover:underline"
                >
                  <CarFront className="w-3.5 h-3.5" />
                  <span>
                    {showCabinPreview
                      ? tr(lang, 'Hide Cabin View', 'سیٹ خاکہ چھپائیں')
                      : tr(lang, 'Show Seat Cabin', 'سیٹ خاکہ دکھائیں')}
                  </span>
                </button>
              </div>

              {showFullMapModal ? (
                <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-white/15">
                  <StreetMap
                    pickup={{
                      lat: isReturnMode ? selectedRoute.end_lat : selectedRoute.start_lat,
                      lng: isReturnMode ? selectedRoute.end_lng : selectedRoute.start_lng,
                      label: activeStartLabel,
                    }}
                    dropoff={{
                      lat: isReturnMode ? selectedRoute.start_lat : selectedRoute.end_lat,
                      lng: isReturnMode ? selectedRoute.start_lng : selectedRoute.end_lng,
                      label: activeEndLabel,
                    }}
                    routeStops={(selectedRoute.stops || []).map((s) => ({
                      label: s.address,
                      lat: s.lat,
                      lng: s.lng,
                      eta: s.eta_time,
                      order: s.order,
                    }))}
                    livePartner={
                      driverGps
                        ? {
                            lat: driverGps.lat,
                            lng: driverGps.lng,
                            label: tr(lang, 'Driver', 'ڈرائیور'),
                            vehicleCategoryId: selectedRoute.vehicle_category_id,
                            vehicle: selectedRoute.vehicle_name,
                          }
                        : null
                    }
                    lang={lang}
                    heightClass="h-44"
                  />
                </div>
              ) : (
                <RouteMiniMapPreview
                  isDark={dark}
                  stopCount={(selectedRoute.stops || []).length + 2}
                />
              )}

              {showCabinPreview && (
                <CarCabinSeatDiagram
                  seats={cabinSeats}
                  totalSeats={totalSeats}
                  lang={lang}
                  mode="status"
                  showPassengerNames
                  dark={dark}
                  title={tr(
                    lang,
                    `Seat Cabin (${bookedSeatsCount}/${totalSeats} Booked)`,
                    `گاڑی کی نشستیں (${bookedSeatsCount}/${totalSeats} بک شدہ)`
                  )}
                />
              )}
            </div>

            {/* PASSENGER LIST: PICKUP ORDER / RETURN DROP-OFF ORDER (Mockup 1 S1/S3 + Mockup 3 S2) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-black flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-sky-600" />
                  <span>
                    {isReturnMode
                      ? tr(
                          lang,
                          `Return Drop-off List (${passengerRows.length}/${totalSeats})`,
                          `واپسی اتارنے کی ترتیب (${passengerRows.length}/${totalSeats})`
                        )
                      : tr(
                          lang,
                          `Passenger List: Pickup Order (${passengerRows.length}/${totalSeats} Booked)`,
                          `مسافروں کی فہرست (${passengerRows.length}/${totalSeats} سیٹیں بک)`
                        )}
                  </span>
                </h4>
                <span className="text-[11px] font-bold opacity-70">
                  {tr(lang, 'Tap status to update', 'اپڈیٹ کے لیے ٹیپ کریں')}
                </span>
              </div>

              {passengerRows.length === 0 ? (
                <div
                  className={`rounded-2xl border border-dashed p-5 text-center space-y-1.5 ${
                    dark ? 'border-white/15 bg-white/[0.02]' : 'border-[#CBD5E1] bg-[#F8FAFC]'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-black">
                    {tr(lang, `0/${totalSeats} Seats Booked Yet`, `ابھی 0/${totalSeats} سیٹیں بک ہیں`)}
                  </p>
                  <p className="text-xs opacity-75">
                    {tr(
                      lang,
                      'Open seats on this route are live for passengers to book.',
                      'اس روٹ کی خالی سیٹیں مسافروں کی بکنگ کے لیے لائیو ہیں۔'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {passengerRows.map((row, idx) => {
                    const pill = stagePillMeta[row.stage];
                    const isLadies = row.gender === 'ladies';
                    return (
                      <div
                        key={row.rowKey}
                        className={`rounded-2xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                          isLadies
                            ? dark
                              ? 'bg-pink-950/20 border-pink-500/35'
                              : 'bg-[#FDF2F8]/70 border-[#F9A8D4]'
                            : dark
                            ? 'bg-white/5 border-white/12'
                            : 'bg-white border-[#E2E8F0]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`pr-no-recolor w-7 h-7 rounded-full text-xs font-black flex items-center justify-center shrink-0 mt-0.5 ${
                              isLadies
                                ? 'bg-[#DB2777] text-white'
                                : row.stage === 'dropped_off'
                                ? 'bg-[#059669] text-white'
                                : 'bg-[#2563EB] text-white'
                            }`}
                          >
                            {row.stage === 'dropped_off' ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-black truncate">
                                {row.passengerName}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                  isLadies
                                    ? 'pr-no-recolor bg-[#FCE7F3] text-[#9D174D] border-[#F472B6]'
                                    : dark
                                    ? 'bg-white/10 text-zinc-200 border-white/15'
                                    : 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]'
                                }`}
                              >
                                {tr(lang, `Seat ${row.seatNumber}`, `سیٹ ${row.seatNumber}`)} ({row.seatPosition})
                              </span>
                            </div>
                            <p className="text-[11px] font-semibold opacity-75 truncate mt-0.5">
                              {isReturnMode ? tr(lang, 'Drop-off:', 'واپسی:') : tr(lang, 'Pickup:', 'پِک اپ:')}{' '}
                              {row.pickupShort} → {row.dropoffShort} · {row.stopTime}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-1.5 shrink-0">
                          {row.trip && onOpenComm && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenComm(row.trip!, 'call')}
                                title={tr(lang, 'Call Passenger', 'کال کریں')}
                                className="w-9 h-9 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-700 flex items-center justify-center hover:bg-emerald-100"
                              >
                                <Phone className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenComm(row.trip!, 'chat')}
                                title={tr(lang, 'Chat / Voice', 'چیٹ')}
                                className="w-9 h-9 rounded-xl border border-sky-300 bg-sky-50 text-sky-700 flex items-center justify-center hover:bg-sky-100"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => cycleRowStage(row)}
                            className={`px-3 py-2 rounded-xl border text-xs font-extrabold transition-all active:scale-95 ${pill.cls}`}
                          >
                            {pill.label}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Primary Leg Action & GPS Navigation */}
            <div className="space-y-2 pt-1">
              {isReturnMode ? (
                !dailyState.returnStartedAt ? (
                  <button
                    type="button"
                    onClick={() => void handleStartReturnLeg()}
                    className="pr-no-recolor w-full py-3.5 px-4 rounded-2xl bg-[#D97706] text-white text-sm font-black flex items-center justify-center gap-2 shadow-sm hover:brightness-110"
                  >
                    <Navigation className="w-4 h-4" />
                    <span>{tr(lang, 'Start Return Trip / واپسی کا سفر شروع کریں', 'واپسی کا سفر شروع کریں')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCompleteReturnLeg}
                    className="pr-no-recolor w-full py-3.5 px-4 rounded-2xl bg-[#059669] text-white text-sm font-black flex items-center justify-center gap-2 shadow-sm hover:brightness-110"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{tr(lang, 'Complete Return & View Summary', 'واپسی مکمل کریں اور خلاصہ دیکھیں')}</span>
                  </button>
                )
              ) : !dailyState.goingStartedAt ? (
                <button
                  type="button"
                  onClick={() => void handleStartGoingLeg()}
                  className="pr-no-recolor w-full py-3.5 px-4 rounded-2xl bg-[#1E3A5F] text-white text-sm font-black flex items-center justify-center gap-2 shadow-sm hover:brightness-110"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{tr(lang, 'Start Trip / سفر شروع کریں', 'سفر شروع کریں')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCompleteGoingLeg}
                  className="pr-no-recolor w-full py-3.5 px-4 rounded-2xl bg-[#059669] text-white text-sm font-black flex items-center justify-center gap-2 shadow-sm hover:brightness-110"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {selectedRoute.is_round_trip
                      ? tr(lang, 'Complete Going Leg → Prepare Return', 'صبح کا روٹ مکمل کریں ← واپسی')
                      : tr(lang, 'Complete Today’s Route', 'آج کا روٹ مکمل کریں')}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleOpenGpsNav}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                    dark
                      ? 'bg-white/5 border-white/15 text-white hover:bg-white/10'
                      : 'bg-white border-zinc-300 text-[#0F172A] hover:bg-zinc-50'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5 text-sky-600" />
                  <span>{tr(lang, 'Navigate with GPS', 'جی پی ایس نیویگیشن')}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSupport}
                  className="py-2.5 px-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-rose-100"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Emergency / Support', 'ہیلپ لائن / سپورٹ')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
