import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Route as RouteIcon,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatVehicleLabel, tr, trDay, trService } from '../i18n/translations';
import type {
  DriverRoute,
  Language,
  MapPoint,
  PublicConfig,
  RouteResult,
  SeatGender,
  ServiceType,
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
import { SeatMapSelector, normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap } from './StreetMap';

export interface RouteSeatHandoffSelection {
  route: DriverRoute;
  seatNumbers: number[];
  gender: SeatGender;
  serviceType: ServiceType;
}

interface PassengerRouteBrowserModalProps {
  open: boolean;
  onClose: () => void;
  lang?: Language;
  config?: PublicConfig | null;
  pickup: MapPoint | null;
  dropoff: MapPoint | null;
  serviceType: ServiceType;
  packageDays: number;
  isRoundTrip: boolean;
  onSelectSeatForStandardBooking?: (selection: RouteSeatHandoffSelection) => void;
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

function enrichRouteCorridor(
  rt: DriverRoute,
  pickup: MapPoint | null,
  dropoff: MapPoint | null
): DriverRoute {
  const firstTime = rt.pickup_first_time || rt.leave_home_time || '08:30 AM';
  const pts: Array<{ address: string; lat: number; lng: number; eta: string }> = [
    {
      address: rt.start_address,
      lat: Number(rt.start_lat),
      lng: Number(rt.start_lng),
      eta: firstTime,
    },
    ...(rt.stops || []).map((s) => ({
      address: s.address,
      lat: Number(s.lat),
      lng: Number(s.lng),
      eta: s.eta_time || firstTime,
    })),
    {
      address: rt.end_address,
      lat: Number(rt.end_lat),
      lng: Number(rt.end_lng),
      eta: rt.end_arrival_time || '09:30 AM',
    },
  ];

  let matchedPickup = pts[0];
  let matchedDropoff = pts[pts.length - 1];
  let pickupDist = 0;
  let dropoffDist = 0;

  if (pickup) {
    let bestD = Infinity;
    for (const p of pts) {
      const d = haversineKm(pickup.lat, pickup.lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        matchedPickup = p;
      }
    }
    pickupDist = Number(bestD.toFixed(1));
  }
  if (dropoff) {
    let bestD = Infinity;
    for (const p of pts) {
      const d = haversineKm(dropoff.lat, dropoff.lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        matchedDropoff = p;
      }
    }
    dropoffDist = Number(bestD.toFixed(1));
  }

  return {
    ...rt,
    seats: normalizeSeatGrid(rt.seats || [], rt.total_seats || 4),
    matched_pickup_stop: rt.matched_pickup_stop || matchedPickup.address,
    matched_dropoff_stop: rt.matched_dropoff_stop || matchedDropoff.address,
    matched_pickup_eta: rt.matched_pickup_eta || matchedPickup.eta,
    matched_dropoff_eta: rt.matched_dropoff_eta || matchedDropoff.eta,
    pickup_distance_to_route_km: rt.pickup_distance_to_route_km ?? pickupDist,
    dropoff_distance_to_route_km: rt.dropoff_distance_to_route_km ?? dropoffDist,
  };
}

export const PassengerRouteBrowserModal: React.FC<PassengerRouteBrowserModalProps> = ({
  open,
  onClose,
  lang = 'en',
  config,
  pickup,
  dropoff,
  serviceType,
  packageDays,
  isRoundTrip,
  onSelectSeatForStandardBooking,
}) => {
  const toast = useToast();
  const { isDark } = useTheme();
  const { driverRoutes } = useFirebase();

  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');

  // Detail & Way-Out 3-Step View State
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [detailStep, setDetailStep] = useState<1 | 2 | 3>(1);
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [passengerGender, setPassengerGender] = useState<SeatGender>('ladies');
  const [chosenService, setChosenService] = useState<ServiceType>(serviceType);

  const loadMatchingRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (pickup && dropoff) {
        qs.set('pickupLat', String(pickup.lat));
        qs.set('pickupLng', String(pickup.lng));
        qs.set('dropoffLat', String(dropoff.lat));
        qs.set('dropoffLng', String(dropoff.lng));
      }
      qs.set('serviceType', serviceType);
      qs.set('seatsRequested', '1');
      qs.set('packageDays', String(packageDays || 22));
      qs.set('isRoundTrip', isRoundTrip ? '1' : '0');

      const data = await apiRequest<{ routes: DriverRoute[] }>(`/api/routes/search?${qs.toString()}`);
      setRoutes(Array.isArray(data?.routes) ? data.routes : []);
    } catch {
      setRoutes([]);
    } finally {
      setLoading(false);
    }
  }, [pickup, dropoff, serviceType, packageDays, isRoundTrip]);

  useEffect(() => {
    if (!open) return;
    setSelectedRouteId(null);
    setDetailStep(1);
    setSelectedSeats([]);
    setChosenService(serviceType);
    void loadMatchingRoutes();
  }, [open, serviceType, loadMatchingRoutes]);

  const combinedRoutes = useMemo(() => {
    const byId = new Map<string, DriverRoute>();
    for (const r of routes) {
      if (!r?.id || r.is_active === false) continue;
      byId.set(r.id, enrichRouteCorridor(r, pickup, dropoff));
    }
    for (const cr of driverRoutes) {
      if (!cr?.id || cr.is_active === false) continue;
      const existing = byId.get(cr.id);
      if (existing) {
        byId.set(
          cr.id,
          enrichRouteCorridor(
            {
              ...existing,
              seats: Array.isArray(cr.seats) && cr.seats.length > 0 ? cr.seats : existing.seats,
            },
            pickup,
            dropoff
          )
        );
      } else {
        byId.set(cr.id, enrichRouteCorridor(cr, pickup, dropoff));
      }
    }

    return Array.from(byId.values())
      .filter((rt) =>
        serviceFilter === 'all' ? true : (rt.service_types || []).includes(serviceFilter)
      )
      .sort((a, b) => {
        const distA = Number(a.pickup_distance_to_route_km || 0) + Number(a.dropoff_distance_to_route_km || 0);
        const distB = Number(b.pickup_distance_to_route_km || 0) + Number(b.dropoff_distance_to_route_km || 0);
        if (pickup && dropoff && distA !== distB) return distA - distB;
        return Number(b.available_seats_count || 0) - Number(a.available_seats_count || 0);
      });
  }, [routes, driverRoutes, pickup, dropoff, serviceFilter]);

  const selectedRoute = useMemo(
    () => combinedRoutes.find((r) => r.id === selectedRouteId) || null,
    [combinedRoutes, selectedRouteId]
  );

  const fleetList = config?.fleet || [];
  const resolveFleetForRoute = useCallback(
    (rt: DriverRoute) => {
      const canon = normalizeFleetCategoryId(rt.vehicle_category_id, rt.vehicle_name);
      return (
        fleetList.find(
          (f) => f.id === rt.vehicle_category_id || f.id === canon || f.slug === canon
        ) || null
      );
    },
    [fleetList]
  );

  const openRouteGuide = (rt: DriverRoute) => {
    setSelectedRouteId(rt.id);
    setDetailStep(1);
    setSelectedSeats([]);
    const allowedServices = rt.service_types?.length
      ? rt.service_types
      : (['pick_and_drop', 'ride_sharing', 'fuel_sharing'] as ServiceType[]);
    setChosenService(allowedServices.includes(serviceType) ? serviceType : allowedServices[0]);
  };

  const handleProceedWithSelectedSeats = () => {
    if (!selectedRoute) return;
    if (selectedSeats.length === 0) {
      toast.warning(
        tr(
          lang,
          'Please tap at least one open (○) seat first.',
          'پہلے کم از کم ایک خالی (○) سیٹ منتخب کریں۔'
        )
      );
      return;
    }
    if (onSelectSeatForStandardBooking) {
      onSelectSeatForStandardBooking({
        route: selectedRoute,
        seatNumbers: selectedSeats,
        gender: passengerGender,
        serviceType: chosenService,
      });
    }
    onClose();
  };

  if (!open) return null;

  const primaryBtnStyle = isDark
    ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
    : { backgroundColor: '#0D0D10', color: '#FFFFFF' };

  const secondaryBtnStyle = isDark
    ? { backgroundColor: '#1E1E28', color: '#FFFFFF', borderColor: 'rgba(255,255,255,0.2)' }
    : { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#D4D4D8' };

  const selectedStopPins = selectedRoute
    ? (selectedRoute.stops || []).slice(0, 3).map((st, idx) => ({
        label: st.address,
        lat: st.lat,
        lng: st.lng,
        eta: st.eta_time,
        order: idx + 2,
      }))
    : [];

  const selectedRouteResult: RouteResult | null = selectedRoute
    ? {
        distanceKm: Number(selectedRoute.total_distance_km || 8),
        durationMin: Number(selectedRoute.estimated_duration_min || 20),
        coordinates:
          Array.isArray(selectedRoute.route_polyline) && selectedRoute.route_polyline.length >= 2
            ? selectedRoute.route_polyline
            : [
                [selectedRoute.start_lat, selectedRoute.start_lng],
                ...selectedStopPins.map((s) => [s.lat, s.lng] as [number, number]),
                [selectedRoute.end_lat, selectedRoute.end_lng],
              ],
      }
    : null;

  const selectedFleet = selectedRoute ? resolveFleetForRoute(selectedRoute) : null;
  const selectedAllowedServices: ServiceType[] = selectedRoute?.service_types?.length
    ? selectedRoute.service_types
    : ['pick_and_drop', 'ride_sharing', 'fuel_sharing'];

  const selectedStartShort = selectedRoute
    ? extractShortAreaName(selectedRoute.start_address, tr(lang, 'Start', 'آغاز'), lang)
    : '';
  const selectedEndShort = selectedRoute
    ? extractShortAreaName(selectedRoute.end_address, tr(lang, 'End', 'منزل'), lang)
    : '';
  const selectedVehicleLabel = selectedRoute
    ? formatVehicleLabel(selectedRoute.vehicle_name || selectedFleet?.name, lang)
    : '';
  const selectedPickup1Clock = selectedRoute
    ? selectedRoute.pickup_first_time || selectedRoute.leave_home_time || '08:30 AM'
    : '08:30 AM';
  const selectedSimpleTime = selectedRoute
    ? formatSimpleTimeRange(
        selectedPickup1Clock,
        selectedRoute.is_round_trip && selectedRoute.return_arrival_time
          ? selectedRoute.return_arrival_time
          : selectedRoute.end_arrival_time,
        lang,
        selectedPickup1Clock
      )
    : '';
  const selectedShortcutDays = selectedRoute
    ? formatShortcutDaysRange(selectedRoute.schedule_days, lang)
    : '';

  const selectedWayOutPoints = selectedRoute
    ? [
        {
          id: 'start',
          stepLabel: '1',
          roleLabel: tr(lang, 'Pickup 1 · Start', 'پہلا پک اپ · آغاز'),
          shortName: selectedStartShort,
          fullAddress: selectedRoute.start_address,
          time: selectedPickup1Clock,
          kind: 'start' as const,
        },
        ...(selectedRoute.stops || []).slice(0, 3).map((st, idx) => ({
          id: st.id || `stop-${idx}`,
          stepLabel: String(idx + 2),
          roleLabel: tr(lang, `Pickup ${idx + 2}`, `پک اپ ${idx + 2}`),
          shortName: extractShortAreaName(st.address, tr(lang, `Stop ${idx + 2}`, `اسٹاپ ${idx + 2}`), lang),
          fullAddress: st.address,
          time: st.eta_time || selectedPickup1Clock,
          kind: 'stop' as const,
        })),
        {
          id: 'end',
          stepLabel: 'B',
          roleLabel: tr(lang, 'Final End Point', 'آخری منزل'),
          shortName: selectedEndShort,
          fullAddress: selectedRoute.end_address,
          time: selectedRoute.end_arrival_time || '',
          kind: 'end' as const,
        },
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4">
      <div
        style={
          !isDark
            ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
            : { backgroundColor: '#0E0E13', color: '#FFFFFF' }
        }
        className={`w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-3xl sm:rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${
          isDark ? 'border-white/15' : 'border-zinc-200'
        }`}
      >
        {/* Top Modal Header (Black Top Navigation Bar) */}
        <div
          style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
          className="pr-no-recolor px-4 py-3.5 border-b border-white/15 flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedRoute ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedRouteId(null);
                  setSelectedSeats([]);
                }}
                style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#FFFFFF', borderColor: 'rgba(255,255,255,0.28)' }}
                className="pr-no-recolor w-9 h-9 rounded-full border flex items-center justify-center shrink-0 hover:opacity-85 transition-opacity"
                aria-label={tr(lang, 'Back to routes', 'واپس روٹس پر جائیں')}
              >
                <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            ) : (
              <span
                style={{ backgroundColor: '#FFFFFF', color: '#0D0D10' }}
                className="pr-no-recolor w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              >
                <RouteIcon className="w-4 h-4" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-black text-white truncate">
                {selectedRoute
                  ? selectedRoute.title || `${selectedStartShort} → ${selectedEndShort}`
                  : tr(lang, 'Driver Routes & Active Vehicles', 'ڈرائیور روٹس اور گاڑیاں')}
              </h2>
              <p className="text-[11px] font-semibold text-zinc-300 truncate">
                {selectedRoute
                  ? `${selectedVehicleLabel} · ${tr(
                      lang,
                      `${selectedRoute.total_distance_km} km · ~${selectedRoute.estimated_duration_min} min`,
                      `${selectedRoute.total_distance_km} کلومیٹر · ~${selectedRoute.estimated_duration_min} منٹ`
                    )}`
                  : tr(
                      lang,
                      `${combinedRoutes.length} route(s) available · Tap any card for stops, vehicle & seats`,
                      `${combinedRoutes.length} روٹ دستیاب · اسٹاپس، گاڑی اور سیٹوں کے لیے کارڈ کھولیں`
                    )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#FFFFFF', borderColor: 'rgba(255,255,255,0.28)' }}
            className="pr-no-recolor w-9 h-9 rounded-full border flex items-center justify-center shrink-0 hover:opacity-85 transition-opacity"
            aria-label={tr(lang, 'Close modal', 'بند کریں')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* LIST VIEW: Clean Pure White Raised Cards Showing Route + Vehicle + Schedule + Seats */}
        {!selectedRoute && (
          <>
            {/* Service Filter Bar — Clean White Strip in Light Mode */}
            <div
              className={`px-4 py-2.5 border-b flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 ${
                isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-zinc-200'
              }`}
            >
              {(
                [
                  { id: 'all', en: 'All Routes', ur: 'تمام روٹس' },
                  { id: 'pick_and_drop', en: 'Pick & Drop', ur: 'پِک اینڈ ڈراپ' },
                  { id: 'ride_sharing', en: 'Ride Sharing', ur: 'رائیڈ شیئرنگ' },
                  { id: 'fuel_sharing', en: 'Fuel Sharing', ur: 'فیول شیئرنگ' },
                ] as const
              ).map((f) => {
                const isActive = serviceFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setServiceFilter(f.id)}
                    style={
                      isActive
                        ? primaryBtnStyle
                        : isDark
                        ? { backgroundColor: '#1D1D26', color: '#E4E4E7', borderColor: 'rgba(255,255,255,0.16)' }
                        : { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#E4E4E7' }
                    }
                    className="pr-no-recolor px-3.5 py-2 rounded-xl border text-xs font-extrabold whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
                  >
                    {tr(lang, f.en, f.ur)}
                  </button>
                );
              })}
            </div>

            <div
              className={`flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3.5 ${
                isDark ? 'bg-[#0E0E13]' : 'bg-zinc-50/70'
              }`}
            >
              {loading && combinedRoutes.length === 0 ? (
                <div className={`py-12 flex flex-col items-center justify-center gap-2 text-xs font-bold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span>{tr(lang, 'Finding verified driver routes...', 'تصدیق شدہ ڈرائیور روٹس تلاش کیے جا رہے ہیں...')}</span>
                </div>
              ) : combinedRoutes.length === 0 ? (
                <div
                  style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                  className={`pr-raised-card rounded-3xl border border-dashed p-8 text-center space-y-3 ${
                    isDark ? 'bg-[#14141A] border-white/20 text-white' : 'bg-white border-zinc-300 text-[#0D0D10]'
                  }`}
                >
                  <MapPin className="w-9 h-9 mx-auto text-emerald-600" />
                  <h3 className="text-sm sm:text-base font-black">
                    {tr(lang, 'No Registered Driver Routes Match Right Now', 'ابھی اس فلٹر پر کوئی رجسٹرڈ روٹ موجود نہیں')}
                  </h3>
                  <p className={`text-xs max-w-md mx-auto leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(
                      lang,
                      'You can continue using the booking map to send your Pick & Drop, Ride Sharing, or Fuel Sharing request to verified captains.',
                      'آپ بکنگ میپ پر اپنا پِک اپ اور ڈراپ آف لگا کر تصدیق شدہ ڈرائیورز کو عام درخواست بھیج سکتے ہیں۔'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    style={primaryBtnStyle}
                    className="pr-no-recolor px-5 py-2.5 rounded-xl text-xs font-black shadow-sm"
                  >
                    {tr(lang, 'Back to Booking Map', 'بکنگ میپ پر واپس جائیں')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {combinedRoutes.map((rt) => {
                    const grid = normalizeSeatGrid(rt.seats || [], rt.total_seats || 4);
                    const availCount = grid.filter((s) => s.status === 'available').length;
                    const ladiesCount = grid.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
                    const gentsCount = grid.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
                    const fleet = resolveFleetForRoute(rt);
                    const vehicleSrc = rt.vehicle_photo_url || fleet?.image_url;
                    const vehicleLabel = formatVehicleLabel(rt.vehicle_name || fleet?.name, lang);
                    const pickup1Clock = rt.pickup_first_time || rt.leave_home_time || '08:30 AM';
                    const routeSimpleTime = formatSimpleTimeRange(
                      pickup1Clock,
                      rt.is_round_trip && rt.return_arrival_time ? rt.return_arrival_time : rt.end_arrival_time,
                      lang,
                      pickup1Clock
                    );
                    const routeShortcutDays = formatShortcutDaysRange(rt.schedule_days, lang);
                    const startShort = extractShortAreaName(rt.start_address, tr(lang, 'Start', 'آغاز'), lang);
                    const endShort = extractShortAreaName(rt.end_address, tr(lang, 'End', 'منزل'), lang);
                    const stopCount = (rt.stops || []).length;

                    return (
                      <div
                        key={rt.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openRouteGuide(rt)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openRouteGuide(rt);
                          }
                        }}
                        style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                        className={`pr-raised-card rounded-3xl border p-4 sm:p-5 space-y-3.5 cursor-pointer active:scale-[0.992] transition-all flex flex-col justify-between ${
                          isDark
                            ? 'bg-[#14141A] border-white/15 text-white hover:border-white/35'
                            : 'bg-white border-zinc-200 text-[#0D0D10] hover:border-zinc-400'
                        }`}
                      >
                        <div className="space-y-3">
                          {/* 1. Quiet Top Metadata Line (No Badge Sandwich) + Captain Header */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {rt.partner_avatar_url ? (
                                <img
                                  src={rt.partner_avatar_url}
                                  alt={rt.partner_name || 'Captain'}
                                  referrerPolicy="no-referrer"
                                  className={`w-10 h-10 rounded-xl object-cover border shrink-0 ${
                                    isDark ? 'border-white/20' : 'border-zinc-200'
                                  }`}
                                />
                              ) : (
                                <div
                                  style={primaryBtnStyle}
                                  className="pr-no-recolor w-10 h-10 rounded-xl font-display font-black text-xs flex items-center justify-center shrink-0"
                                >
                                  {(rt.partner_name || 'PR').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <span className="font-display text-sm font-black truncate">
                                    {rt.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن')}
                                  </span>
                                  {rt.partner_verification_status === 'approved' && (
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  )}
                                </div>
                                <div className={`flex items-center gap-1.5 text-[11px] font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                                  <span className="tabular-nums">{rt.partner_rating || '4.9'}</span>
                                  <span>·</span>
                                  <span>{rt.is_round_trip ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ')}</span>
                                  {stopCount > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>{tr(lang, `${stopCount + 2} stops`, `${stopCount + 2} اسٹاپس`)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <span className="text-[11px] font-black text-emerald-600 dark:text-emerald-400 shrink-0 tabular-nums">
                              {availCount} {tr(lang, 'open', 'خالی')}
                            </span>
                          </div>

                          {/* 2. Vehicle Showcase Box: Shows Exactly What Vehicle Runs on This Route */}
                          <div
                            style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                            className={`pr-raised-box rounded-2xl border p-2.5 flex items-center gap-3 ${
                              isDark ? 'bg-[#1B1B24] border-white/12' : 'bg-white border-zinc-200'
                            }`}
                          >
                            <VehicleImage
                              src={vehicleSrc}
                              alt={vehicleLabel}
                              categorySlug={fleet?.slug}
                              className={`w-20 h-14 rounded-xl border shrink-0 object-cover ${
                                isDark ? 'border-white/15' : 'border-zinc-200'
                              }`}
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-black truncate">{vehicleLabel}</span>
                                {rt.vehicle_number && (
                                  <span className={`font-mono text-[11px] font-black shrink-0 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                    {rt.vehicle_number}
                                  </span>
                                )}
                              </div>
                              <p className={`text-[11px] font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                {tr(lang, `${rt.total_seats + 1}-Seat Cabin`, `${rt.total_seats + 1} سیٹ گاڑی`)} · {rt.total_distance_km} {tr(lang, 'km', 'کلومیٹر')}
                              </p>
                              <p className={`text-[10.5px] font-medium truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {(rt.service_types || ['pick_and_drop', 'ride_sharing']).map((s) => trService(lang, s)).join(' · ')}
                              </p>
                            </div>
                          </div>

                          {/* 3. Clean Route Start → End Corridor & Proximity */}
                          <div className="space-y-1 px-0.5">
                            <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-black">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                              <span className="truncate">{startShort}</span>
                              <ArrowRight className={`w-3.5 h-3.5 shrink-0 opacity-60 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                              <span className="truncate">{endShort}</span>
                            </div>
                            {pickup && dropoff && (
                              <p className={`text-[11px] font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tr(
                                  lang,
                                  `~${rt.pickup_distance_to_route_km ?? 0} km from pickup · ~${rt.dropoff_distance_to_route_km ?? 0} km to drop-off`,
                                  `پِک اپ سے ~${rt.pickup_distance_to_route_km ?? 0} کلومیٹر · ڈراپ آف سے ~${rt.dropoff_distance_to_route_km ?? 0} کلومیٹر`
                                )}
                              </p>
                            )}
                          </div>

                          {/* 4. Prominent Raised Simple Time + Shortcut Days Strip */}
                          <div
                            style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                            className={`pr-raised-box rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 ${
                              isDark ? 'bg-[#1B1B24] border-white/12' : 'bg-white border-zinc-200'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Clock className="w-4 h-4 shrink-0" />
                              <span className="text-xs sm:text-sm font-black tracking-tight truncate tabular-nums">
                                {routeSimpleTime}
                              </span>
                            </div>
                            <span
                              style={primaryBtnStyle}
                              className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black tracking-wide shrink-0"
                            >
                              <CalendarDays className="w-3 h-3 shrink-0" />
                              <span>{routeShortcutDays}</span>
                            </span>
                          </div>

                          {/* 5. Compact Pink Ladies / Blue Gents / Open Seat Chips */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {grid.map((s) => {
                              const isLadies = s.status === 'booked' && s.gender === 'ladies';
                              const isGents = s.status === 'booked' && s.gender === 'gents';
                              return (
                                <span
                                  key={s.seat_number}
                                  className={`pr-no-recolor inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-extrabold font-mono ${
                                    isLadies
                                      ? 'bg-pink-100 border-pink-400 text-pink-900'
                                      : isGents
                                      ? 'bg-blue-100 border-blue-400 text-blue-900'
                                      : 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                  }`}
                                >
                                  <span>#{s.seat_number}</span>
                                  {isLadies ? (
                                    <Check className="w-2.5 h-2.5 text-pink-700 stroke-[3]" />
                                  ) : isGents ? (
                                    <Check className="w-2.5 h-2.5 text-blue-700 stroke-[3]" />
                                  ) : (
                                    <span>○</span>
                                  )}
                                </span>
                              );
                            })}
                            <span className={`ml-auto text-[11px] font-bold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {ladiesCount}L / {gentsCount}G
                            </span>
                          </div>
                        </div>

                        {/* 6. Crisp Primary Card Action */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRouteGuide(rt);
                          }}
                          style={primaryBtnStyle}
                          className="pr-no-recolor w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-between shadow-sm hover:opacity-90 transition-opacity"
                        >
                          <span>{tr(lang, 'View Route, Way-Out & Seats', 'روٹ، تفصیل اور سیٹیں دیکھیں')}</span>
                          <ArrowRight className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* DETAIL & WAY-OUT VIEW */}
        {selectedRoute && (
          <>
            {/* 3-Step Tab Switcher — Reference 4 White Tab Strip */}
            <div
              className={`px-4 py-2.5 border-b grid grid-cols-3 gap-2 shrink-0 ${
                isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-zinc-200'
              }`}
            >
              {[
                { step: 1 as const, en: '1. Way-Out & Map', ur: '1. روٹ اور میپ' },
                { step: 2 as const, en: '2. Stops & Vehicle', ur: '2. اسٹاپس و گاڑی' },
                { step: 3 as const, en: '3. Select Seat', ur: '3. سیٹ منتخب' },
              ].map((t) => {
                const isActive = detailStep === t.step;
                return (
                  <button
                    key={t.step}
                    type="button"
                    onClick={() => setDetailStep(t.step)}
                    style={
                      isActive
                        ? primaryBtnStyle
                        : isDark
                        ? { backgroundColor: '#1D1D26', color: '#E4E4E7', borderColor: 'rgba(255,255,255,0.16)' }
                        : { backgroundColor: '#FFFFFF', color: '#0D0D10', borderColor: '#E4E4E7' }
                    }
                    className="pr-no-recolor py-2.5 px-2 rounded-xl border text-[11px] sm:text-xs font-extrabold transition-opacity hover:opacity-90 truncate shadow-2xs"
                  >
                    {tr(lang, t.en, t.ur)}
                  </button>
                );
              })}
            </div>

            <div className={`flex-1 min-h-0 overflow-y-auto p-4 space-y-4 ${isDark ? 'bg-[#0E0E13]' : 'bg-zinc-50/70'}`}>
              {/* Hero Compact Summary Card (Vehicle + Schedule + Route) */}
              <div
                style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                className={`pr-raised-card rounded-2xl border p-3.5 flex items-center gap-3 ${
                  isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                }`}
              >
                <VehicleImage
                  src={selectedRoute.vehicle_photo_url || selectedFleet?.image_url}
                  alt={selectedVehicleLabel}
                  categorySlug={selectedFleet?.slug}
                  className={`w-20 h-14 rounded-xl border shrink-0 object-cover ${
                    isDark ? 'border-white/15' : 'border-zinc-200'
                  }`}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black truncate">{selectedVehicleLabel}</span>
                    <span
                      style={primaryBtnStyle}
                      className="pr-no-recolor px-2 py-0.5 rounded-md text-[10.5px] font-black shrink-0"
                    >
                      {selectedShortcutDays}
                    </span>
                  </div>
                  <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    <span>{selectedRoute.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن')}</span>
                    {selectedRoute.vehicle_number && (
                      <>
                        <span>·</span>
                        <span className="font-mono font-bold">{selectedRoute.vehicle_number}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="tabular-nums">{selectedSimpleTime}</span>
                  </div>
                </div>
              </div>

              {/* STEP 1: Interactive Way-Out Map + Quick Route Breakdown */}
              {detailStep === 1 && (
                <div className="space-y-3.5">
                  <div className={`rounded-2xl overflow-hidden border ${isDark ? 'border-white/15' : 'border-zinc-200'}`}>
                    <StreetMap
                      center={[selectedRoute.start_lat, selectedRoute.start_lng]}
                      zoom={12}
                      pickup={{
                        label: selectedRoute.start_address,
                        lat: selectedRoute.start_lat,
                        lng: selectedRoute.start_lng,
                      }}
                      dropoff={{
                        label: selectedRoute.end_address,
                        lat: selectedRoute.end_lat,
                        lng: selectedRoute.end_lng,
                      }}
                      routeStops={selectedStopPins}
                      routeSeatsOverlay={selectedRoute.seats}
                      route={selectedRouteResult}
                      showDemandLayer={false}
                      heightClass="h-60 sm:h-72"
                    />
                  </div>

                  {/* Quick Way-Out Breakdown + Google Maps Launcher */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-4 space-y-3 ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <span className={`text-[10.5px] font-black uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {tr(lang, 'Route Way-Out Sequence', 'روٹ کا مکمل راستہ')}
                        </span>
                        <div className="text-sm font-black truncate">
                          {selectedStartShort} → {selectedEndShort}
                        </div>
                        <div className={`font-mono text-[11px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          {selectedRoute.total_distance_km} {tr(lang, 'km', 'کلومیٹر')} · ~{selectedRoute.estimated_duration_min} {tr(lang, 'min', 'منٹ')}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          triggerExternalUrl(
                            getGoogleMapsRouteUrl(
                              selectedRoute.start_lat,
                              selectedRoute.start_lng,
                              selectedRoute.end_lat,
                              selectedRoute.end_lng,
                              selectedRoute.start_address,
                              selectedRoute.end_address,
                              selectedRoute.stops
                            )
                          )
                        }
                        style={primaryBtnStyle}
                        className="pr-no-recolor px-3.5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 shadow-xs hover:opacity-90"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Open Way-Out in Maps', 'گوگل میپس میں دیکھیں')}</span>
                      </button>
                    </div>

                    {/* Visual Compact Stop-by-Stop Way-Out Strip */}
                    <div className={`pt-2.5 border-t space-y-2 ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                      {selectedWayOutPoints.map((pt) => (
                        <div key={pt.id} className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`pr-no-recolor w-5 h-5 rounded-full font-mono text-[10px] font-black flex items-center justify-center shrink-0 ${
                                pt.kind === 'start'
                                  ? 'bg-emerald-600 text-white'
                                  : pt.kind === 'end'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-[#D4A017] text-white'
                              }`}
                            >
                              {pt.stepLabel}
                            </span>
                            <span dir="auto" className="font-bold truncate">{pt.shortName}</span>
                            <span dir="auto" className={`text-[10.5px] truncate hidden sm:inline ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              · {pt.fullAddress}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] font-black shrink-0 tabular-nums">{pt.time}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Full Way-Out Timeline (Pickups 1–4 & End), Return Timing & Vehicle Photo */}
              {detailStep === 2 && (
                <div className="space-y-4">
                  {/* Full Vertical Way-Out Stops Card */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-4 space-y-3 ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs sm:text-sm font-black flex items-center gap-1.5">
                        <Navigation className="w-4 h-4 text-emerald-600" />
                        <span>{tr(lang, 'Complete Route Stops & Arrival Times', 'مکمل روٹ اسٹاپس اور اوقات')}</span>
                      </h4>
                      <span className={`text-[11px] font-mono font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {selectedWayOutPoints.length} {tr(lang, 'points', 'پوائنٹس')}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {selectedWayOutPoints.map((pt) => (
                        <div
                          key={pt.id}
                          style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                          className={`pr-raised-box rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 ${
                            pt.kind === 'start'
                              ? isDark
                                ? 'bg-[#171E1B] border-emerald-500/45'
                                : 'bg-white border-emerald-300'
                              : pt.kind === 'end'
                              ? isDark
                                ? 'bg-[#20171B] border-rose-500/45'
                                : 'bg-white border-rose-300'
                              : isDark
                              ? 'bg-[#1B1B24] border-white/12'
                              : 'bg-white border-zinc-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`pr-no-recolor w-7 h-7 rounded-full font-mono text-xs font-black flex items-center justify-center shrink-0 ${
                                pt.kind === 'start'
                                  ? 'bg-emerald-600 text-white'
                                  : pt.kind === 'end'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-[#D4A017] text-white'
                              }`}
                            >
                              {pt.stepLabel}
                            </span>
                            <div className="min-w-0">
                              <div
                                dir="auto"
                                className={`text-[10.5px] font-black ${
                                  pt.kind === 'start'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : pt.kind === 'end'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : isDark
                                    ? 'text-zinc-400'
                                    : 'text-zinc-500'
                                }`}
                              >
                                {pt.roleLabel} · {pt.shortName}
                              </div>
                              <div dir="auto" className="text-xs font-bold break-words">{pt.fullAddress}</div>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-black shrink-0 tabular-nums">{pt.time}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Morning, Return & Days Schedule Box */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-4 space-y-3 text-xs ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-black tabular-nums">{selectedSimpleTime}</span>
                      </div>
                      <span
                        style={primaryBtnStyle}
                        className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black"
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        <span>{selectedShortcutDays}</span>
                      </span>
                    </div>

                    {selectedRoute.is_round_trip && selectedRoute.return_departure_time && (
                      <div className={`flex items-center justify-between gap-2 pt-2 border-t ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                        <span className="font-bold">{tr(lang, 'Return Journey:', 'واپسی کا وقت:')}</span>
                        <span className="font-mono font-black tabular-nums">
                          {selectedRoute.return_departure_time} → {selectedRoute.return_arrival_time}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {(selectedRoute.schedule_days || []).map((d) => (
                        <span
                          key={d}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            isDark ? 'bg-[#1B1B24] border-white/15 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-[#0D0D10]'
                          }`}
                        >
                          {trDay(lang, d)}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Full Vehicle Showcase Card */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-card rounded-2xl border overflow-hidden ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <div className={`px-4 py-2.5 border-b flex items-center justify-between ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <CarFront className="w-4 h-4" />
                        {tr(lang, 'Vehicle Running on This Route', 'اس روٹ پر چلنے والی گاڑی')}
                      </span>
                      {selectedRoute.vehicle_number && (
                        <span className="font-mono text-xs font-black">{selectedRoute.vehicle_number}</span>
                      )}
                    </div>
                    <div className={`relative h-48 sm:h-56 w-full ${isDark ? 'bg-[#1B1B24]' : 'bg-zinc-100'}`}>
                      <VehicleImage
                        src={selectedRoute.vehicle_photo_url || selectedFleet?.image_url}
                        alt={selectedVehicleLabel}
                        categorySlug={selectedFleet?.slug}
                        className="w-full h-full object-cover rounded-none"
                      />
                      <div className="pr-no-recolor absolute bottom-2.5 left-2.5 right-2.5 rounded-xl bg-[#0D0D10]/85 backdrop-blur px-3.5 py-2 text-white flex items-center justify-between text-xs">
                        <span className="font-black truncate">{selectedVehicleLabel}</span>
                        <span className="font-mono text-[11px] text-zinc-200 shrink-0">
                          {tr(lang, `${selectedRoute.total_seats + 1}-Seat Cabin`, `${selectedRoute.total_seats + 1} سیٹ گاڑی`)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: Service Selection + Interactive Cabin Seat Selector */}
              {detailStep === 3 && (
                <div className="space-y-4">
                  {/* Choose Service Type */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-4 space-y-2.5 ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <label className="text-xs sm:text-sm font-black flex items-center gap-1.5">
                      <Users className="w-4 h-4" />
                      {tr(lang, 'Choose Your Booking Service', 'اپنی بکنگ سروس منتخب کریں')}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {selectedAllowedServices.map((st) => {
                        const active = chosenService === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setChosenService(st)}
                            style={active ? primaryBtnStyle : secondaryBtnStyle}
                            className="pr-no-recolor py-2.5 px-2 rounded-xl border text-[11px] sm:text-xs font-extrabold transition-opacity hover:opacity-90 truncate"
                          >
                            {trService(lang, st)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Interactive Cabin Seat Map */}
                  <SeatMapSelector
                    seats={selectedRoute.seats}
                    totalSeats={selectedRoute.total_seats}
                    lang={lang}
                    mode="passenger"
                    dark={isDark}
                    selectedSeats={selectedSeats}
                    onChangeSelectedSeats={setSelectedSeats}
                    passengerGender={passengerGender}
                    onChangePassengerGender={setPassengerGender}
                  />

                  {/* Automatic Map Fare & Approval Notice */}
                  <div
                    style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-3.5 flex items-start gap-2.5 text-xs ${
                      isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-black">
                        {tr(
                          lang,
                          'Automatic Fare & Captain + Admin Approval',
                          'خودکار کرایہ اور ڈرائیور + ایڈمن منظوری'
                        )}
                      </p>
                      <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {tr(
                          lang,
                          'Next, confirm your Pickup & Drop-off pins on the booking map. Your fare calculates automatically and your seat request goes directly to this Captain & Admin.',
                          'اگلے مرحلے میں بکنگ میپ پر اپنا پِک اپ اور ڈراپ آف پن کنفرم کریں۔ کرایہ خودکار نکل آئے گا اور سیٹ کی درخواست سیدھی کیپٹن اور ایڈمن کو جائے گی۔'
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom 2-Button Navigation Footer */}
            <div
              className={`px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t grid grid-cols-2 gap-2.5 shrink-0 ${
                isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-zinc-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (detailStep === 1) {
                    setSelectedRouteId(null);
                    setSelectedSeats([]);
                  } else {
                    setDetailStep((s) => (s === 3 ? 2 : 1));
                  }
                }}
                style={secondaryBtnStyle}
                className="pr-no-recolor py-3.5 px-4 rounded-xl border text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 hover:opacity-90"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                <span>
                  {detailStep === 1
                    ? tr(lang, 'All Routes', 'تمام روٹس')
                    : tr(lang, 'Back', 'پیچھے')}
                </span>
              </button>

              {detailStep < 3 ? (
                <button
                  type="button"
                  onClick={() => setDetailStep((s) => (s === 1 ? 2 : 3))}
                  style={primaryBtnStyle}
                  className="pr-no-recolor py-3.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 shadow-sm hover:opacity-90"
                >
                  <span>
                    {detailStep === 1
                      ? tr(lang, 'Next: Stops & Car', 'اگلا: اسٹاپس اور گاڑی')
                      : tr(lang, 'Next: Select Seat', 'اگلا: سیٹ منتخب کریں')}
                  </span>
                  <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedSeats.length === 0}
                  onClick={handleProceedWithSelectedSeats}
                  style={primaryBtnStyle}
                  className="pr-no-recolor py-3.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 shadow-md disabled:opacity-45 disabled:cursor-not-allowed hover:opacity-90"
                >
                  <span>
                    {selectedSeats.length > 0
                      ? tr(
                          lang,
                          `Continue with Seat #${selectedSeats.join(', #')}`,
                          `سیٹ #${selectedSeats.join(', #')} کے ساتھ آگے بڑھیں`
                        )
                      : tr(lang, 'Select Open Seat', 'خالی سیٹ منتخب کریں')}
                  </span>
                  <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
