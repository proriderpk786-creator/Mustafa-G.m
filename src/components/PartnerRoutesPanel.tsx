import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Power,
  Route as RouteIcon,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { tr, trDay, trService } from '../i18n/translations';
import type {
  DriverRoute,
  DriverRouteSeat,
  DriverRouteStop,
  Language,
  MapPoint,
  PartnerProfile,
  RouteResult,
  SeatGender,
} from '../types';
import { apiRequest } from '../utils/api';
import { LocationAutocomplete } from './LocationAutocomplete';
import { SeatMapSelector, normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap } from './StreetMap';

interface PartnerRoutesPanelProps {
  lang?: Language;
  profile: PartnerProfile;
  onRefreshDashboard?: () => Promise<void> | void;
}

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

export const PartnerRoutesPanel: React.FC<PartnerRoutesPanelProps> = ({
  lang = 'en',
  profile,
  onRefreshDashboard,
}) => {
  const toast = useToast();
  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);

  // Editor State
  const [title, setTitle] = useState('');
  const [serviceTypes, setServiceTypes] = useState<Array<'pick_and_drop' | 'ride_sharing' | 'fuel_sharing'>>([
    'pick_and_drop',
    'ride_sharing',
    'fuel_sharing',
  ]);
  const [startPoint, setStartPoint] = useState<MapPoint | null>(null);
  const [endPoint, setEndPoint] = useState<MapPoint | null>(null);
  const [leaveHomeTime, setLeaveHomeTime] = useState('08:30 AM');
  const [pickupFirstTime, setPickupFirstTime] = useState('08:40 AM');
  const [endArrivalTime, setEndArrivalTime] = useState('09:30 AM');
  const [isRoundTrip, setIsRoundTrip] = useState(true);
  const [returnDepartureTime, setReturnDepartureTime] = useState('05:30 PM');
  const [returnArrivalTime, setReturnArrivalTime] = useState('06:30 PM');
  const [scheduleDays, setScheduleDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [packageDays, setPackageDays] = useState<number>(22);
  const [totalSeats, setTotalSeats] = useState<number>(
    Math.max(1, Math.min(28, Number(profile.seating_capacity || 4)))
  );
  const [stops, setStops] = useState<DriverRouteStop[]>([]);
  const [customStopDraft, setCustomStopDraft] = useState<MapPoint | null>(null);
  const [polyline, setPolyline] = useState<Array<[number, number]>>([]);
  const [totalDistanceKm, setTotalDistanceKm] = useState<number>(0);
  const [estimatedDurationMin, setEstimatedDurationMin] = useState<number>(0);
  const [seats, setSeats] = useState<DriverRouteSeat[]>(() =>
    normalizeSeatGrid([], Math.max(1, Math.min(28, Number(profile.seating_capacity || 4))))
  );

  const [detectingRoute, setDetectingRoute] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ routes: DriverRoute[] }>('/api/partner/routes', {
        role: 'partner',
      });
      const list = Array.isArray(data?.routes) ? data.routes : [];
      setRoutes(list);
      if (list.length === 0) {
        setEditorOpen(true);
      }
    } catch {
      setRoutes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoutes();
  }, [loadRoutes]);

  const resetForm = (baseSeatsCount?: number) => {
    const cap = Math.max(1, Math.min(28, Number(baseSeatsCount || profile.seating_capacity || 4)));
    setEditingRouteId(null);
    setTitle('');
    setServiceTypes(['pick_and_drop', 'ride_sharing', 'fuel_sharing']);
    setStartPoint(null);
    setEndPoint(null);
    setLeaveHomeTime('08:30 AM');
    setPickupFirstTime('08:40 AM');
    setEndArrivalTime('09:30 AM');
    setIsRoundTrip(true);
    setReturnDepartureTime('05:30 PM');
    setReturnArrivalTime('06:30 PM');
    setScheduleDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(22);
    setTotalSeats(cap);
    setStops([]);
    setCustomStopDraft(null);
    setPolyline([]);
    setTotalDistanceKm(0);
    setEstimatedDurationMin(0);
    setSeats(normalizeSeatGrid([], cap));
  };

  const openEditRoute = (r: DriverRoute) => {
    setEditingRouteId(r.id);
    setTitle(r.title || '');
    setServiceTypes(r.service_types?.length ? r.service_types : ['pick_and_drop', 'ride_sharing']);
    setStartPoint({ label: r.start_address, lat: r.start_lat, lng: r.start_lng });
    setEndPoint({ label: r.end_address, lat: r.end_lat, lng: r.end_lng });
    setLeaveHomeTime(r.leave_home_time || '08:30 AM');
    setPickupFirstTime(r.pickup_first_time || r.leave_home_time || '08:40 AM');
    setEndArrivalTime(r.end_arrival_time || '09:30 AM');
    setIsRoundTrip(Boolean(r.is_round_trip));
    setReturnDepartureTime(r.return_departure_time || '05:30 PM');
    setReturnArrivalTime(r.return_arrival_time || '06:30 PM');
    setScheduleDays(r.schedule_days?.length ? r.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPackageDays(r.package_days || 22);
    setTotalSeats(r.total_seats || 4);
    setStops(Array.isArray(r.stops) ? r.stops : []);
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
          leaveHomeTime,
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
        if (lastEta?.eta_time) {
          setEndArrivalTime(lastEta.eta_time);
        }
        if (lastEta?.return_eta_time) {
          setReturnArrivalTime(lastEta.return_eta_time);
        }
      }

      if (autoDetectStops && Array.isArray(res.suggestedStops) && res.suggestedStops.length > 0) {
        setStops(res.suggestedStops);
        setPickupFirstTime(res.suggestedStops[0].eta_time || leaveHomeTime);
        toast.success(
          tr(
            lang,
            `${res.suggestedStops.length} road stops auto-detected along your ${res.distanceKm} km route!`,
            `آپ کے ${res.distanceKm} کلومیٹر روٹ پر ${res.suggestedStops.length} اسٹاپس خودکار شامل کر دیے گئے!`
          )
        );
      } else if (!autoDetectStops && currentStops.length > 0 && Array.isArray(res.stopEtas)) {
        // Update ETAs for manually ordered stops (indices 1..currentStops.length)
        const updatedStops = currentStops.map((st, idx) => {
          const etaObj = res.stopEtas[idx + 1];
          return etaObj
            ? {
                ...st,
                order: idx + 1,
                km_from_start: etaObj.km_from_start,
                eta_time: etaObj.eta_time,
                return_eta_time: etaObj.return_eta_time,
              }
            : st;
        });
        setStops(updatedStops);
        if (updatedStops[0]?.eta_time) {
          setPickupFirstTime(updatedStops[0].eta_time);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to compute road route preview.', 'روٹ کا حساب لگانے میں مسئلہ آیا۔'));
    } finally {
      setDetectingRoute(false);
    }
  };

  const handleAutoDetectClick = () => {
    if (!startPoint || !endPoint) {
      toast.warning(tr(lang, 'Please select both Start Location and End Point first.', 'پہلے اسٹارٹ لوکیشن اور اینڈ پوائنٹ منتخب کریں۔'));
      return;
    }
    void runRoutePreview(startPoint, endPoint, stops, true);
  };

  const handleAddCustomStop = (pt: MapPoint | null) => {
    if (!pt) return;
    const newStop: DriverRouteStop = {
      id: `STP-${Date.now()}`,
      order: stops.length + 1,
      address: pt.label,
      lat: pt.lat,
      lng: pt.lng,
      eta_time: leaveHomeTime,
      return_eta_time: returnDepartureTime,
      km_from_start: 0,
      is_auto_detected: false,
    };
    const nextStops = [...stops, newStop];
    setStops(nextStops);
    setCustomStopDraft(null);
    if (startPoint && endPoint) {
      void runRoutePreview(startPoint, endPoint, nextStops, false);
    }
  };

  const handleRemoveStop = (stopId: string) => {
    const nextStops = stops.filter((s) => s.id !== stopId).map((s, idx) => ({ ...s, order: idx + 1 }));
    setStops(nextStops);
    if (startPoint && endPoint) {
      void runRoutePreview(startPoint, endPoint, nextStops, false);
    }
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
    try {
      const res = await apiRequest<{ seats: DriverRouteSeat[] }>(`/api/partner/routes/${routeId}/seats`, {
        method: 'PATCH',
        role: 'partner',
        body: { seatNumber, status: nextStatus, gender },
      });
      setRoutes((prev) =>
        prev.map((r) => (r.id === routeId ? { ...r, seats: res.seats } : r))
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not update seat status.', 'سیٹ اسٹیٹس اپڈیٹ نہیں ہو سکا۔'));
    }
  };

  const handleSaveRoute = async () => {
    if (!startPoint || !endPoint) {
      toast.error(tr(lang, 'Please select both Start Location and End Point.', 'اسٹارٹ اور اینڈ پوائنٹ دونوں منتخب کریں۔'));
      return;
    }
    if (serviceTypes.length === 0) {
      toast.error(tr(lang, 'Select at least one service type.', 'کم از کم ایک سروس منتخب کریں۔'));
      return;
    }

    setSaving(true);
    try {
      await apiRequest('/api/partner/routes', {
        method: 'POST',
        role: 'partner',
        body: {
          id: editingRouteId || undefined,
          title: title.trim() || `${startPoint.label.split(',')[0]} → ${endPoint.label.split(',')[0]}`,
          serviceTypes,
          startAddress: startPoint.label,
          startLat: startPoint.lat,
          startLng: startPoint.lng,
          endAddress: endPoint.label,
          endLat: endPoint.lat,
          endLng: endPoint.lng,
          leaveHomeTime,
          pickupFirstTime: stops[0]?.eta_time || pickupFirstTime || leaveHomeTime,
          endArrivalTime,
          returnDepartureTime,
          returnArrivalTime,
          isRoundTrip,
          scheduleDays,
          packageDays,
          totalDistanceKm,
          estimatedDurationMin,
          vehicleCategoryId: profile.vehicle_category_id,
          vehicleName: profile.vehicle_name,
          vehicleNumber: profile.vehicle_number,
          totalSeats,
          routePolyline: polyline,
          stops,
          seats,
        },
      });
      toast.success(
        editingRouteId
          ? tr(lang, 'Route updated and live for passengers!', 'آپ کا روٹ اپڈیٹ ہو کر مسافروں کے لیے لائیو ہو گیا!')
          : tr(lang, 'Daily route registered! Passengers along this corridor can now book your seats.', 'آپ کا روزانہ روٹ رجسٹر ہو گیا! اب مسافر اس روٹ پر سیٹ بک کر سکتے ہیں۔')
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
    try {
      const res = await apiRequest<{ is_active: boolean }>(`/api/partner/routes/${routeId}/toggle`, {
        method: 'PATCH',
        role: 'partner',
      });
      setRoutes((prev) =>
        prev.map((r) => (r.id === routeId ? { ...r, is_active: res.is_active } : r))
      );
      toast.success(
        res.is_active
          ? tr(lang, 'Route is now LIVE for passengers.', 'روٹ اب مسافروں کے لیے آن ہے۔')
          : tr(lang, 'Route paused.', 'روٹ عارضی طور پر بند کر دیا گیا ہے۔')
      );
    } catch (err: any) {
      toast.error(err?.message || 'Toggle failed');
    }
  };

  const handleDeleteRoute = async (routeId: string) => {
    try {
      await apiRequest(`/api/partner/routes/${routeId}`, { method: 'DELETE', role: 'partner' });
      setRoutes((prev) => prev.filter((r) => r.id !== routeId));
      toast.success(tr(lang, 'Route deleted.', 'روٹ ختم کر دیا گیا۔'));
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed');
    }
  };

  const mapPreviewRoute = useMemo<RouteResult | null>(() => {
    if (!startPoint || !endPoint) return null;
    const coords: Array<[number, number]> =
      polyline.length >= 2
        ? polyline
        : [[startPoint.lat, startPoint.lng], ...stops.map((s) => [s.lat, s.lng] as [number, number]), [endPoint.lat, endPoint.lng]];
    return {
      distanceKm: totalDistanceKm || 5,
      durationMin: estimatedDurationMin || 15,
      coordinates: coords,
    };
  }, [startPoint, endPoint, polyline, stops, totalDistanceKm, estimatedDurationMin]);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="pr-no-recolor rounded-2xl bg-[#0D0D10] border border-[#D4A017]/50 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0">
              <RouteIcon className="w-4 h-4" />
            </span>
            <h1 className="font-display text-lg sm:text-xl font-black tracking-tight text-[#F4C430]">
              {tr(lang, 'My Daily Routes & Live Seat Map', 'میرا روزانہ روٹ اور سیٹ پلان')}
            </h1>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            {tr(
              lang,
              'Register your morning departure, stops, return timings, and mark Ladies (Pink ✓) or Gents (Blue ✓) seats. Passengers on your route see ETAs & pay 10% to Company to book your seat.',
              'اپنا صبح نکلنے کا وقت، اسٹاپس، واپسی ٹائم اور خواتین (پنک ✓) یا مرد (بلو ✓) کی سیٹیں سیٹ کریں۔ مسافر 10% کمپنی فیس ادا کر کے فوری سیٹ بک کر سکتے ہیں۔'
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
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] text-xs font-black flex items-center gap-1.5 shadow-sm hover:brightness-105 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>
            {editorOpen
              ? tr(lang, 'Close Route Form', 'فارم بند کریں')
              : tr(lang, 'Register New Route', 'نیا روٹ رجسٹر کریں')}
          </span>
        </button>
      </div>

      {/* Route Registration / Editor Form */}
      {editorOpen && (
        <div className="rounded-2xl border-2 border-[#D4A017]/50 bg-white text-[#0D0D10] p-4 sm:p-6 space-y-5 shadow-md">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5DECD]">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0D0D10]">
              {editingRouteId
                ? tr(lang, 'Edit Registered Route & Stops', 'رجسٹرڈ روٹ اور اسٹاپس ایڈٹ کریں')
                : tr(lang, 'Register Daily Route & Stops', 'روزانہ روٹ اور اسٹاپس رجسٹر کریں')}
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#FFF8E1] border border-[#D4A017]/40 text-[#8C6504]">
              {profile.vehicle_name || tr(lang, 'Vehicle Ready', 'گاڑی تیار')}
            </span>
          </div>

          {/* 1. Services & Route Name */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#0D0D10]">
                {tr(lang, 'Route Name / Title (Optional)', 'روٹ کا نام (اختیاری)')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tr(lang, 'e.g. Bahria Phase 7 → Blue Area Morning Office', 'مثلاً بحریہ ٹاؤن تا بلیو ایریا صبح 9 بجے')}
                className="w-full h-11 px-3.5 rounded-xl border border-[#D4A017]/40 bg-[#FAF7F2] text-xs font-semibold text-[#0D0D10] outline-none focus:border-[#D4A017]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#0D0D10]">
                {tr(lang, 'Services Accepting on This Route', 'اس روٹ پر دستیاب سروسز')}
              </label>
              <div className="flex flex-wrap gap-1.5">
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
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                          : 'bg-[#FAF7F2] border-[#E5DECD] text-zinc-600'
                      }`}
                    >
                      {tr(lang, opt.en, opt.ur)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Start & End Locations + Timings */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/30 p-3.5 space-y-3">
              <LocationAutocomplete
                label={tr(lang, 'Start Location (Home / First Origin)', 'شروع کا مقام (گھر / پہلا اسٹاپ)')}
                placeholder={tr(lang, 'Search start sector, phase, town...', 'شروع کا علاقہ یا سیکٹر تلاش کریں...')}
                value={startPoint}
                pinColor="green"
                onSelect={(pt) => setStartPoint(pt)}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-emerald-900 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {tr(lang, 'Leave Home Time', 'گھر سے نکلنے کا وقت')}
                  </label>
                  <select
                    value={leaveHomeTime}
                    onChange={(e) => setLeaveHomeTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-emerald-400 bg-white text-xs font-bold text-[#0D0D10]"
                  >
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-emerald-900 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {tr(lang, '1st Pickup Time', 'پہلا پک اپ وقت')}
                  </label>
                  <select
                    value={pickupFirstTime}
                    onChange={(e) => setPickupFirstTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-emerald-400 bg-white text-xs font-bold text-[#0D0D10]"
                  >
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-rose-300 bg-rose-50/30 p-3.5 space-y-3">
              <LocationAutocomplete
                label={tr(lang, 'End Point (Final Destination)', 'آخری منزل (اینڈ پوائنٹ)')}
                placeholder={tr(lang, 'Search final destination area...', 'آخری منزل کا علاقہ تلاش کریں...')}
                value={endPoint}
                pinColor="red"
                onSelect={(pt) => setEndPoint(pt)}
              />
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-rose-900 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {tr(lang, 'Reach End Point Time', 'منزل پر پہنچنے کا وقت')}
                  </label>
                  <select
                    value={endArrivalTime}
                    onChange={(e) => setEndArrivalTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-rose-400 bg-white text-xs font-bold text-[#0D0D10]"
                  >
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-zinc-700">
                    {tr(lang, 'Trip Direction', 'سفر کی قسم')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsRoundTrip((v) => !v)}
                    className={`w-full h-10 px-2.5 rounded-xl border text-xs font-extrabold transition-colors ${
                      isRoundTrip
                        ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                        : 'bg-white border-zinc-300 text-zinc-700'
                    }`}
                  >
                    {isRoundTrip
                      ? tr(lang, 'Two-Way (Morning + Return)', 'دو طرفہ (آنا + جانا)')
                      : tr(lang, 'One-Way Only', 'صرف ایک طرف')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Return Timing + Days */}
          <div className="rounded-xl border border-[#E5DECD] bg-[#FAF7F2] p-3.5 space-y-3">
            {isRoundTrip && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2 border-b border-[#E5DECD]">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#0D0D10]">
                    {tr(lang, 'Return Departure Time (From End Point)', 'واپسی روانگی کا وقت (شام)')}
                  </label>
                  <select
                    value={returnDepartureTime}
                    onChange={(e) => setReturnDepartureTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-[#D4A017]/50 bg-white text-xs font-bold text-[#0D0D10]"
                  >
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#0D0D10]">
                    {tr(lang, 'Return Reach Home Time', 'واپسی گھر پہنچنے کا وقت')}
                  </label>
                  <select
                    value={returnArrivalTime}
                    onChange={(e) => setReturnArrivalTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-[#D4A017]/50 bg-white text-xs font-bold text-[#0D0D10]"
                  >
                    {TIME_OPTIONS.map((tOpt) => (
                      <option key={tOpt} value={tOpt}>
                        {tOpt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-[#0D0D10] flex items-center gap-1">
                  <CalendarDays className="w-3.5 h-3.5 text-[#D4A017]" />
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
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${
                          active
                            ? 'bg-[#D4A017] border-[#B8860B] text-[#0D0D10]'
                            : 'bg-white border-zinc-300 text-zinc-600'
                        }`}
                      >
                        {trDay(lang, d)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-[#0D0D10]">
                  {tr(lang, 'Monthly Package Days', 'ماہانہ پیکیج دن')}
                </label>
                <div className="flex gap-1.5">
                  {[22, 26, 30].map((pkg) => (
                    <button
                      key={pkg}
                      type="button"
                      onClick={() => setPackageDays(pkg)}
                      className={`px-3 py-1 rounded-lg border text-[11px] font-mono font-bold ${
                        packageDays === pkg
                          ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                          : 'bg-white border-zinc-300 text-zinc-700'
                      }`}
                    >
                      {pkg}d
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Auto-Detect Stops & Road Map Preview */}
          <div className="rounded-2xl border border-[#D4A017]/50 bg-[#FFFDF7] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-[#0D0D10] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#D4A017]" />
                  {tr(lang, 'Road Route & Auto-Detected Intermediate Stops', 'سڑک کا روٹ اور خودکار اسٹاپس')}
                </h3>
                <p className="text-[11px] text-zinc-600">
                  {tr(
                    lang,
                    'Press Auto-Detect to fetch major stops along your road route with exact pickup & return ETAs, or add stops manually.',
                    'روٹ پر موجود اہم اسٹاپس اور وقت خودکار نکالنے کے لیے بٹن دبائیں، یا خود اسٹاپ شامل کریں۔'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={detectingRoute || !startPoint || !endPoint}
                onClick={handleAutoDetectClick}
                className="pr-no-recolor px-3.5 py-2 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
              >
                {detectingRoute ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
                <span>{tr(lang, 'Auto-Detect Stops & Times', 'اسٹاپس اور وقت خودکار نکالیں')}</span>
              </button>
            </div>

            {startPoint && endPoint && (
              <div className="rounded-xl overflow-hidden border border-[#E5DECD]">
                <StreetMap
                  center={[startPoint.lat, startPoint.lng]}
                  zoom={12}
                  pickup={startPoint}
                  dropoff={endPoint}
                  route={mapPreviewRoute}
                  showDemandLayer={false}
                  heightClass="h-52 sm:h-60"
                />
              </div>
            )}

            {/* Add Custom Stop Search */}
            <div className="pt-1">
              <LocationAutocomplete
                label={tr(lang, 'Add Another Pickup/Drop Stop Along Route', 'روٹ کے بیچ میں مزید اسٹاپ شامل کریں')}
                placeholder={tr(lang, 'Search intermediate stop area or chowk...', 'درمیانی اسٹاپ یا چوک تلاش کریں...')}
                value={customStopDraft}
                onSelect={handleAddCustomStop}
              />
            </div>

            {/* Stops Timeline */}
            <div className="space-y-2">
              {startPoint && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      A
                    </span>
                    <span className="font-bold text-emerald-950 truncate">{startPoint.label}</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-800 shrink-0">{leaveHomeTime}</span>
                </div>
              )}

              {stops.map((st, idx) => (
                <div
                  key={st.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-[#D4A017]/40 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="w-5 h-5 rounded-full bg-[#F4C430] text-[#0D0D10] font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-[#0D0D10] truncate">{st.address}</p>
                      <p className="text-[10px] text-zinc-500 font-mono">
                        {st.km_from_start} km {st.is_auto_detected ? '· Auto' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={st.eta_time}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStops((prev) => prev.map((x) => (x.id === st.id ? { ...x, eta_time: val } : x)));
                      }}
                      className="h-8 px-2 rounded-lg border border-zinc-300 bg-[#FAF7F2] text-[11px] font-mono font-bold text-[#0D0D10]"
                    >
                      {!TIME_OPTIONS.includes(st.eta_time) && (
                        <option value={st.eta_time}>{st.eta_time}</option>
                      )}
                      {TIME_OPTIONS.map((tOpt) => (
                        <option key={tOpt} value={tOpt}>
                          {tOpt}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleRemoveStop(st.id)}
                      className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                      aria-label="Remove stop"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {endPoint && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-300 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-rose-600 text-white font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      B
                    </span>
                    <span className="font-bold text-rose-950 truncate">{endPoint.label}</span>
                  </div>
                  <span className="font-mono font-bold text-rose-800 shrink-0">{endArrivalTime}</span>
                </div>
              )}
            </div>
          </div>

          {/* 4. Vehicle Seats & Pink/Blue Occupancy Setup */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-[#0D0D10] flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#D4A017]" />
                  {tr(lang, 'Passenger Seat Capacity & Current Occupancy', 'مسافروں کی سیٹیں اور موجودہ اسٹیٹس')}
                </h3>
                <p className="text-[11px] text-zinc-600">
                  {tr(
                    lang,
                    'Mark seats already filled by Ladies (Pink ✓) or Gents (Blue ✓). Remaining seats stay Available for app passengers.',
                    'پہلے سے موجود خواتین (پنک ✓) یا مرد (بلو ✓) کی سیٹیں نشان زد کریں۔ باقی سیٹیں ایپ مسافروں کے لیے خالی رہیں گی۔'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-zinc-600">{tr(lang, 'Seats:', 'سیٹیں:')}</span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={totalSeats}
                  onChange={(e) => handleCapacityChange(Number(e.target.value || 1))}
                  className="w-16 h-9 px-2 rounded-xl border border-[#D4A017]/50 bg-[#FAF7F2] text-center font-mono text-xs font-black text-[#0D0D10]"
                />
              </div>
            </div>

            <SeatMapSelector
              seats={seats}
              totalSeats={totalSeats}
              lang={lang}
              mode="driver"
              onDriverToggleSeat={handleEditorSeatToggle}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#E5DECD]">
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                resetForm();
              }}
              className="px-4 py-2.5 rounded-xl border border-zinc-300 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-50"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveRoute()}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] text-xs font-black flex items-center gap-2 shadow-sm hover:brightness-105 disabled:opacity-60"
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

      {/* Registered Routes List */}
      {loading ? (
        <div className="p-8 rounded-2xl border border-[#E5DECD] bg-white flex items-center justify-center gap-2 text-xs font-bold text-zinc-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#D4A017]" />
          <span>{tr(lang, 'Loading your routes...', 'آپ کے روٹس لوڈ ہو رہے ہیں...')}</span>
        </div>
      ) : routes.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-[#D4A017]/50 bg-white text-center space-y-2">
          <MapPin className="w-8 h-8 text-[#D4A017] mx-auto" />
          <p className="text-sm font-extrabold text-[#0D0D10]">
            {tr(lang, 'No Daily Routes Registered Yet', 'ابھی کوئی روزانہ روٹ رجسٹر نہیں ہے')}
          </p>
          <p className="text-xs text-zinc-500">
            {tr(
              lang,
              'Register your route above so passengers can discover your timings, stops, and available seats automatically.',
              'اوپر فارم میں اپنا روٹ رجسٹر کریں تاکہ مسافر آپ کے اوقات اور خالی سیٹیں دیکھ سکیں۔'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {routes.map((rt) => {
            const availSeats = (rt.seats || []).filter((s) => s.status === 'available').length;
            return (
              <div
                key={rt.id}
                className="rounded-2xl border border-[#D4A017]/45 bg-white text-[#0D0D10] p-4 sm:p-5 space-y-4 shadow-xs"
              >
                {/* Route Card Top Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          rt.is_active
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-zinc-100 text-zinc-600 border border-zinc-300'
                        }`}
                      >
                        {rt.is_active ? tr(lang, 'LIVE', 'لائیو') : tr(lang, 'PAUSED', 'بند')}
                      </span>
                      <span className="font-mono text-xs font-extrabold text-[#B8860B]">
                        {rt.leave_home_time} → {rt.end_arrival_time}
                      </span>
                      {rt.is_round_trip && (
                        <span className="text-[11px] font-mono text-zinc-600">
                          · {tr(lang, 'Return', 'واپسی')}: {rt.return_departure_time}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base font-black text-[#0D0D10] truncate">{rt.title}</h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-zinc-600">
                      <span className="truncate max-w-[210px]">{rt.start_address}</span>
                      <ArrowRight className="w-3 h-3 text-[#D4A017] shrink-0" />
                      <span className="truncate max-w-[210px]">{rt.end_address}</span>
                      <span className="font-mono font-bold text-[#0D0D10]">· {rt.total_distance_km} km</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleRouteActive(rt.id)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 ${
                        rt.is_active
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-zinc-100 border-zinc-300 text-zinc-700'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{rt.is_active ? tr(lang, 'Active', 'آن') : tr(lang, 'Paused', 'بند')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditRoute(rt)}
                      className="px-2.5 py-1.5 rounded-xl border border-[#D4A017]/50 bg-[#FFF8E1] text-[#8C6504] text-[11px] font-bold"
                    >
                      {tr(lang, 'Edit Route', 'ایڈٹ')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRoute(rt.id)}
                      className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                      aria-label="Delete route"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Days & Services */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                  <span className="px-2 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] font-mono">
                    {availSeats}/{rt.total_seats} {tr(lang, 'Seats Available', 'سیٹیں خالی')}
                  </span>
                  {rt.schedule_days.map((d) => (
                    <span key={d} className="px-2 py-0.5 rounded bg-[#FAF7F2] border border-[#E5DECD] text-[#0D0D10]">
                      {trDay(lang, d)}
                    </span>
                  ))}
                  {rt.service_types.map((st) => (
                    <span key={st} className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
                      {trService(lang, st)}
                    </span>
                  ))}
                </div>

                {/* Interactive Stops Strip */}
                {rt.stops && rt.stops.length > 0 && (
                  <div className="rounded-xl bg-[#FAF7F2] border border-[#E5DECD] p-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-black text-[#8C6504] uppercase text-[10px]">
                      {tr(lang, 'Route Stops:', 'اسٹاپس:')}
                    </span>
                    {rt.stops.map((st, idx) => (
                      <span
                        key={st.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#E5DECD] font-semibold"
                      >
                        <span className="text-[#B8860B] font-mono font-bold">{idx + 1}.</span>
                        <span className="truncate max-w-[160px]">{st.address}</span>
                        <span className="font-mono text-[10px] text-zinc-500">({st.eta_time})</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Live Pink / Blue Seat Map */}
                <SeatMapSelector
                  seats={rt.seats}
                  totalSeats={rt.total_seats}
                  lang={lang}
                  mode="driver"
                  showPassengerNames
                  compact
                  onDriverToggleSeat={(seatNum, status, gender) =>
                    void handleSavedRouteSeatToggle(rt.id, seatNum, status, gender)
                  }
                />

                {/* Confirmed Passenger Seat Bookings */}
                {rt.seat_bookings && rt.seat_bookings.length > 0 && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50/40 p-3 space-y-2">
                    <h4 className="text-xs font-black text-emerald-900">
                      {tr(lang, 'Confirmed Seat Passengers', 'کنفرم شدہ سیٹ مسافر')} ({rt.seat_bookings.length})
                    </h4>
                    <div className="space-y-1.5">
                      {rt.seat_bookings.map((sb) => (
                        <div
                          key={sb.id}
                          className="rounded-lg bg-white border border-emerald-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-[#0D0D10]">{sb.passenger_name || 'Passenger'}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  sb.passenger_gender === 'ladies'
                                    ? 'bg-pink-100 text-pink-800'
                                    : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                Seat #{(sb.seat_numbers || []).join(', ')} ({sb.passenger_gender === 'ladies' ? 'Ladies' : 'Gents'})
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-600 truncate">
                              {sb.matched_pickup_stop} ({sb.pickup_eta}) → {sb.matched_dropoff_stop} ({sb.dropoff_eta})
                            </p>
                          </div>
                          <div className="text-right font-mono text-[11px] shrink-0">
                            <div className="font-bold text-emerald-700">
                              {sb.payment_plan === 'full_wallet'
                                ? tr(lang, '100% Wallet Paid', '100% والیٹ ادا')
                                : `${tr(lang, 'Collect from Rider:', 'مسافر سے لیں:')} Rs. ${Number(sb.driver_remaining_pkr || 0).toLocaleString()}`}
                            </div>
                            {sb.passenger_phone && (
                              <a
                                href={`tel:${sb.passenger_phone}`}
                                className="text-[#B8860B] font-bold hover:underline"
                              >
                                {sb.passenger_phone}
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
