import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  CalendarDays,
  CarFront,
  CheckCircle2,
  ChevronDown,
  Cigarette,
  CigaretteOff,
  Clock,
  Crosshair,
  HeartHandshake,
  Loader2,
  Luggage,
  MapPin,
  Minus,
  Music,
  Plus,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { formatVehicleLabel, tr, trDay } from '../i18n/translations';
import type { DriverRoute, DriverRouteAmenities, Language, MapPoint, PartnerProfile } from '../types';
import { extractShortAreaName, formatShortcutDaysRange } from '../utils/bookingExpiry';
import { LocationAutocomplete } from './LocationAutocomplete';
import { RidePolicyAgreementModal } from './RidePolicyAgreementModal';
import { StreetMap } from './StreetMap';

type PopupRideServiceId = 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';

export interface PopupWaypointDraft {
  id: string;
  point: MapPoint | null;
  time: string;
}

export interface DriverRoutePublishPopupProps {
  open: boolean;
  lang: Language;
  isDark: boolean;
  profile: PartnerProfile;
  driverVehiclePhotoUrl?: string;
  editingRouteId: string | null;
  step: number;
  onChangeStep: (next: 1 | 2 | 3) => void;
  pickupPoint: MapPoint | null;
  onChangePickupPoint: (pt: MapPoint | null) => void;
  endPoint: MapPoint | null;
  onChangeEndPoint: (pt: MapPoint | null) => void;
  onOpenPinPicker: (target: { kind: 'pickup' } | { kind: 'dropoff' } | { kind: 'waypoint'; id: string; index: number }) => void;
  polyline: Array<[number, number]>;
  totalDistanceKm: number;
  estimatedDurationMin: number;
  detectingRoute: boolean;
  isRoundTrip: boolean;
  onChangeIsRoundTrip: (val: boolean) => void;
  pickupTime: string;
  onChangePickupTime: (val: string) => void;
  returnDepartureTime: string;
  onChangeReturnDepartureTime: (val: string) => void;
  onOpenClock: (kind: 'pickup' | 'returnDeparture') => void;
  scheduleDays: string[];
  onChangeScheduleDays: (days: string[], pkgDays: number) => void;
  daysDropdownOpen: boolean;
  onToggleDaysDropdown: () => void;
  totalSeats: number;
  onChangeTotalSeats: (nextCap: number) => void;
  perPassengerFarePkr?: number;
  onChangePerPassengerFarePkr?: (fare: number) => void;
  waypoints: PopupWaypointDraft[];
  onAddWaypoint: () => void;
  onRemoveWaypoint: (id: string) => void;
  onUpdateWaypointPoint: (id: string, pt: MapPoint | null) => void;
  onAutoDetectStops: () => void;
  serviceTypes: PopupRideServiceId[];
  onToggleServiceType: (id: PopupRideServiceId) => void;
  vehicleAmenities: DriverRouteAmenities;
  onChangeVehicleAmenities: (next: DriverRouteAmenities) => void;
  saving: boolean;
  onSaveRoute: () => void;
  publishedSummary: { route: DriverRoute } | null;
  onPublishAnother: () => void;
  onClose: () => void;
}

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const SERVICE_CHIPS: Array<{ id: PopupRideServiceId; en: string; ur: string }> = [
  { id: 'pick_and_drop', en: 'Pick & Drop', ur: 'پک اینڈ ڈراپ' },
  { id: 'ride_sharing', en: 'Ride Sharing', ur: 'رائیڈ شیئرنگ' },
  { id: 'fuel_sharing', en: 'Fuel Sharing', ur: 'فیول شیئرنگ' },
];

export const DriverRoutePublishPopup: React.FC<DriverRoutePublishPopupProps> = ({
  open,
  lang,
  isDark,
  profile,
  driverVehiclePhotoUrl,
  editingRouteId,
  step,
  onChangeStep,
  pickupPoint,
  onChangePickupPoint,
  endPoint,
  onChangeEndPoint,
  onOpenPinPicker,
  polyline,
  totalDistanceKm,
  estimatedDurationMin,
  detectingRoute,
  isRoundTrip,
  onChangeIsRoundTrip,
  pickupTime,
  onChangePickupTime,
  returnDepartureTime,
  onChangeReturnDepartureTime,
  onOpenClock,
  scheduleDays,
  onChangeScheduleDays,
  daysDropdownOpen,
  onToggleDaysDropdown,
  totalSeats,
  onChangeTotalSeats,
  perPassengerFarePkr = 0,
  onChangePerPassengerFarePkr,
  waypoints,
  onAddWaypoint,
  onRemoveWaypoint,
  onUpdateWaypointPoint,
  onAutoDetectStops,
  serviceTypes,
  onToggleServiceType,
  vehicleAmenities,
  onChangeVehicleAmenities,
  saving,
  onSaveRoute,
  publishedSummary,
  onPublishAnother,
  onClose,
}) => {
  const [offersOpen, setOffersOpen] = useState(false);
  const [agreementOpen, setAgreementOpen] = useState(false);

  if (!open) return null;

  const activeStep: 1 | 2 | 3 = step <= 1 ? 1 : step === 2 ? 2 : 3;
  const canContinueStep1 = Boolean(pickupPoint && endPoint);
  const amenitiesSummary = [
    vehicleAmenities.ac ? tr(lang, 'AC On', 'اے سی آن') : tr(lang, 'Non-AC', 'بغیر اے سی'),
    vehicleAmenities.smoking === 'allowed'
      ? tr(lang, 'Smoking Allowed', 'سگریٹ اجازت')
      : tr(lang, 'No Smoking', 'سگریٹ منع'),
    ...(vehicleAmenities.ladies_friendly ? [tr(lang, 'Ladies Safe', 'خواتین محفوظ')] : []),
    ...(vehicleAmenities.luggage ? [tr(lang, 'Trunk', 'ڈگی')] : []),
    ...(vehicleAmenities.music ? [tr(lang, 'Music', 'میوزک')] : []),
    ...(vehicleAmenities.charger ? [tr(lang, 'Charger', 'چارجر')] : []),
  ].join(' · ');

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        className={`w-full sm:max-w-xl h-[93dvh] sm:h-auto sm:max-h-[90dvh] rounded-t-3xl sm:rounded-3xl border overflow-hidden shadow-2xl flex flex-col ${
          isDark
            ? 'bg-[#0F1014] border-ds-gold/40 text-white'
            : 'bg-[#FAF8F2] border-[#E4D5B3] text-[#0D0D10]'
        }`}
      >
        {/* Popup Header + Compact 3-Step Indicator */}
        <div
          className={`px-4 sm:px-5 py-3.5 border-b space-y-3 shrink-0 ${
            isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-black truncate">
                {publishedSummary
                  ? tr(lang, 'Route Published!', 'روٹ پبلش ہو گیا!')
                  : editingRouteId
                  ? tr(lang, 'Update Route', 'روٹ اپڈیٹ کریں')
                  : tr(lang, 'Publish Driver Route', 'نیا ڈرائیور روٹ پبلش کریں')}
              </h2>
              <p className="text-[11px] text-ds-text-muted font-semibold truncate mt-0.5 tabular-nums">
                {publishedSummary
                  ? `${publishedSummary.route.total_distance_km} km · ~${publishedSummary.route.estimated_duration_min} min`
                  : activeStep === 1
                  ? tr(lang, 'Step 1 of 3 · Pickup & Drop-off', 'مرحلہ 1 از 3 · پک اپ اور ڈراپ آف')
                  : activeStep === 2
                  ? tr(lang, 'Step 2 of 3 · Timings & Days', 'مرحلہ 2 از 3 · اوقات اور دن')
                  : tr(lang, 'Step 3 of 3 · Seats, Stops & Publish', 'مرحلہ 3 از 3 · سیٹیں، اسٹاپس اور پبلش')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Close', 'بند کریں')}
              className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                isDark
                  ? 'border-white/15 bg-zinc-900 text-zinc-300 hover:text-white'
                  : 'border-zinc-200 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!publishedSummary && (
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { s: 1 as const, label: tr(lang, '1. Route', '1. روٹ') },
                { s: 2 as const, label: tr(lang, '2. Timing', '2. وقت') },
                { s: 3 as const, label: tr(lang, '3. Publish', '3. پبلش') },
              ].map((item) => {
                const active = activeStep === item.s;
                const done = activeStep > item.s;
                const locked = item.s > 1 && !canContinueStep1;
                return (
                  <button
                    key={item.s}
                    type="button"
                    disabled={locked}
                    onClick={() => onChangeStep(item.s)}
                    className={`pr-no-3d py-1.5 px-2 rounded-xl text-[11px] font-extrabold text-center transition-all disabled:opacity-40 cursor-pointer ${
                      active
                        ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] dark:bg-ds-gold dark:text-[#0D0D10] shadow-xs'
                        : done
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : isDark
                        ? 'bg-zinc-900 text-zinc-400'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {done ? '✓ ' : ''}
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Popup Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* STEP 1: PICKUP -> DROP-OFF (AUTO-ADVANCES TO TIMINGS WHEN BOTH SET!) */}
          {!publishedSummary && activeStep === 1 && (
            <div className="space-y-3.5">
              <div
                className={`rounded-2xl border p-3.5 space-y-3 shadow-2xs ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                      <span>{tr(lang, 'Pickup Starting Point', 'پک اپ (شروع کا مقام)')}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => onOpenPinPicker({ kind: 'pickup' })}
                      className="text-[11px] font-extrabold text-[#B58918] dark:text-[#F1CA64] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Pin on Map', 'میپ پن')}</span>
                    </button>
                  </div>
                  <LocationAutocomplete
                    placeholder={tr(lang, 'Enter pickup area, sector or stop...', 'پک اپ علاقہ، سیکٹر یا چوک لکھیں...')}
                    value={pickupPoint}
                    pinColor="green"
                    cityLockName={profile?.operating_city || 'Islamabad'}
                    onSelect={(pt) => onChangePickupPoint(pt)}
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-dashed border-zinc-200 dark:border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 shrink-0" />
                      <span>{tr(lang, 'Final Drop-off Point', 'ڈراپ آف (آخری منزل)')}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => onOpenPinPicker({ kind: 'dropoff' })}
                      className="text-[11px] font-extrabold text-[#B58918] dark:text-[#F1CA64] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Pin on Map', 'میپ پن')}</span>
                    </button>
                  </div>
                  <LocationAutocomplete
                    placeholder={tr(lang, 'Enter destination area or office hub...', 'آخری منزل یا آفس ایریا لکھیں...')}
                    value={endPoint}
                    pinColor="red"
                    cityLockName={profile?.operating_city || 'Islamabad'}
                    onSelect={(pt) => {
                      onChangeEndPoint(pt);
                      if (pt && pickupPoint) {
                        onChangeStep(2);
                      }
                    }}
                  />
                </div>
              </div>

              {/* Compact Route Preview Map */}
              <div className="rounded-2xl overflow-hidden border border-ds-border h-48 sm:h-56 relative bg-zinc-900">
                <StreetMap
                  center={
                    pickupPoint
                      ? [pickupPoint.lat, pickupPoint.lng]
                      : endPoint
                      ? [endPoint.lat, endPoint.lng]
                      : [33.6844, 73.0479]
                  }
                  pickup={pickupPoint}
                  dropoff={endPoint}
                  route={
                    polyline.length >= 2
                      ? {
                          distanceKm: totalDistanceKm || 12,
                          durationMin: estimatedDurationMin || 25,
                          coordinates: polyline,
                        }
                      : null
                  }
                  zoom={12}
                  showDemandLayer={false}
                  controlsLayout="review-zoom"
                  heightClass="h-full"
                />
                {pickupPoint && endPoint && (
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 pointer-events-none flex justify-center">
                    <span className="px-3 py-1 rounded-full bg-[#0D0D10]/90 text-[#F5D680] border border-[#D4A017]/50 text-[11px] font-mono font-bold shadow-md tabular-nums">
                      {detectingRoute
                        ? tr(lang, 'Calculating route...', 'روٹ چیک ہو رہا ہے...')
                        : `${totalDistanceKm || '—'} km · ~${estimatedDurationMin || '—'} min`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: DEPARTURE & RETURN TIMINGS + PRE-SELECTED MON–FRI DAYS */}
          {!publishedSummary && activeStep === 2 && (
            <div className="space-y-3.5">
              <div
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <span className="font-extrabold truncate">
                  {extractShortAreaName(pickupPoint?.label, 'Pickup', lang)} →{' '}
                  {extractShortAreaName(endPoint?.label, 'Drop-off', lang)}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeStep(1)}
                  className="text-[11px] font-extrabold text-[#B58918] dark:text-[#F1CA64] shrink-0 cursor-pointer"
                >
                  {tr(lang, 'Edit', 'بدلیں')}
                </button>
              </div>

              <div className="grid grid-cols-2 p-1 rounded-xl border bg-[#F2F3F5] dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => onChangeIsRoundTrip(true)}
                  className={`pr-no-3d py-2 px-3 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                    isRoundTrip
                      ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] dark:bg-ds-gold dark:text-[#0D0D10] shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {tr(lang, '2-Way (Go + Return)', 'دو طرفہ (صبح + واپسی)')}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeIsRoundTrip(false)}
                  className={`pr-no-3d py-2 px-3 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                    !isRoundTrip
                      ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] dark:bg-ds-gold dark:text-[#0D0D10] shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {tr(lang, '1-Way Only', 'صرف یک طرفہ')}
                </button>
              </div>

              {/* Morning Departure Time (Pre-selected + 1-Tap Quick Chips + Watch) */}
              <div
                className={`rounded-2xl border p-3.5 space-y-2.5 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                      {tr(lang, 'Departure Time (Morning)', 'روانگی کا وقت (صبح)')}
                    </span>
                    <span className="font-mono text-lg font-black tabular-nums">{pickupTime}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenClock('pickup')}
                    className="pr-no-3d px-3 py-1.5 rounded-xl border border-[#DFB44B]/60 bg-[#FFFBEB] dark:bg-zinc-900 text-[#8A6306] dark:text-[#F1CA64] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Watch', 'گھڑی')}</span>
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {['7:00 AM', '7:30 AM', '8:00 AM', '8:30 AM'].map((t) => {
                    const active = pickupTime === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onChangePickupTime(t)}
                        className={`pr-no-3d py-1.5 rounded-xl font-mono text-[11px] font-extrabold border transition-all cursor-pointer tabular-nums ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-[#0D0D10] dark:bg-ds-gold dark:text-[#0D0D10] dark:border-ds-gold'
                            : isDark
                            ? 'bg-zinc-900 border-zinc-800 text-zinc-300'
                            : 'bg-[#FAF9F5] border-zinc-200 text-zinc-700'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Evening Return Time */}
              {isRoundTrip && (
                <div
                  className={`rounded-2xl border p-3.5 space-y-2.5 ${
                    isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Return / Drop-off Time (Evening)', 'واپسی کا وقت (شام)')}
                      </span>
                      <span className="font-mono text-lg font-black tabular-nums">{returnDepartureTime}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenClock('returnDeparture')}
                      className="pr-no-3d px-3 py-1.5 rounded-xl border border-[#DFB44B]/60 bg-[#FFFBEB] dark:bg-zinc-900 text-[#8A6306] dark:text-[#F1CA64] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Watch', 'گھڑی')}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {['4:00 PM', '5:00 PM', '5:30 PM', '6:00 PM'].map((t) => {
                      const active = returnDepartureTime === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => onChangeReturnDepartureTime(t)}
                          className={`pr-no-3d py-1.5 rounded-xl font-mono text-[11px] font-extrabold border transition-all cursor-pointer tabular-nums ${
                            active
                              ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-[#0D0D10] dark:bg-ds-gold dark:text-[#0D0D10] dark:border-ds-gold'
                              : isDark
                              ? 'bg-zinc-900 border-zinc-800 text-zinc-300'
                              : 'bg-[#FAF9F5] border-zinc-200 text-zinc-700'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pre-selected Days Dropdown (Mon–Fri Active by Default) */}
              <div
                className={`rounded-2xl border p-3.5 space-y-2.5 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <button
                  type="button"
                  onClick={onToggleDaysDropdown}
                  className="w-full flex items-center justify-between gap-2 text-start cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CalendarDays className="w-4 h-4 text-[#C89B22] shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Operating Days (Pre-selected)', 'روٹ کے دن (پہلے سے منتخب)')}
                      </span>
                      <span className="block text-xs sm:text-sm font-extrabold truncate">
                        {formatShortcutDaysRange(scheduleDays, lang)} ({scheduleDays.length}{' '}
                        {tr(lang, 'days/wk', 'دن/ہفتہ')})
                      </span>
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-ds-text-muted transition-transform shrink-0 ${
                      daysDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {daysDropdownOpen && (
                  <div className="pt-2 border-t border-zinc-200/70 dark:border-white/10 space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        {
                          label: tr(lang, 'Mon–Fri', 'پیر تا جمعہ'),
                          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                          pkg: 22,
                        },
                        {
                          label: tr(lang, 'Mon–Sat', 'پیر تا ہفتہ'),
                          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
                          pkg: 26,
                        },
                        {
                          label: tr(lang, 'All 7 Days', 'پورا ہفتہ'),
                          days: [...WEEK_DAYS],
                          pkg: 30,
                        },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => onChangeScheduleDays(preset.days, preset.pkg)}
                          className="py-1.5 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-bold hover:border-[#D4A017] cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {WEEK_DAYS.map((day) => {
                        const active = scheduleDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? scheduleDays.length > 1
                                  ? scheduleDays.filter((d) => d !== day)
                                  : scheduleDays
                                : WEEK_DAYS.filter((d) => d === day || scheduleDays.includes(d));
                              onChangeScheduleDays(next, next.length >= 7 ? 30 : next.length === 6 ? 26 : 22);
                            }}
                            className={`py-2 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
                              active
                                ? 'pr-no-recolor bg-[#FFD000] border-[#D4A017] text-[#0D0D10]'
                                : isDark
                                ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                            }`}
                          >
                            {lang === 'ur' ? trDay(lang, day).slice(0, 3) : day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: CONFIRM & PUBLISH — EMPTY SEATS -/+ STEPPER + PROMINENT + ADD STOP */}
          {!publishedSummary && activeStep === 3 && (
            <div className="space-y-3.5">
              {/* Auto-filled Vehicle & Route Summary */}
              <div
                className={`rounded-2xl border p-3.5 flex items-center gap-3 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="w-16 h-12 rounded-xl bg-[#FAF5E8] dark:bg-[#F5F4F0] border border-[#DFB44B]/45 flex items-center justify-center p-1 shrink-0">
                  {driverVehiclePhotoUrl ? (
                    <img
                      src={driverVehiclePhotoUrl}
                      alt={profile.vehicle_name || 'Vehicle'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <CarFront className="w-6 h-6 text-[#C89B22]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-black truncate">
                    {extractShortAreaName(pickupPoint?.label, 'Pickup', lang)} →{' '}
                    {extractShortAreaName(endPoint?.label, 'Drop-off', lang)}
                  </div>
                  <div className="text-[11px] text-ds-text-muted font-semibold truncate mt-0.5 tabular-nums">
                    {profile.vehicle_name
                      ? formatVehicleLabel(profile.vehicle_name, lang)
                      : tr(lang, 'Your Vehicle', 'آپ کی گاڑی')}
                    {profile.vehicle_number ? ` · ${profile.vehicle_number}` : ''} · {pickupTime}
                    {isRoundTrip ? ` / ${returnDepartureTime}` : ''}
                  </div>
                </div>
              </div>

              {/* Available Empty Seats (- / +) Stepper */}
              <div
                className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#DFB44B]/15 border border-[#DFB44B]/40 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5 text-[#B58918] dark:text-[#F1CA64]" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-black leading-tight">
                      {tr(lang, 'Empty Seats Open for Passengers', 'مسافروں کے لیے خالی سیٹیں')}
                    </span>
                    <span className="block text-[11px] text-ds-text-muted mt-0.5">
                      {tr(lang, 'Other seats in your car will show as Booked ✓', 'باقی سیٹیں گاڑی میں بک شدہ ✓ نظر آئیں گی')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onChangeTotalSeats(totalSeats - 1)}
                    disabled={totalSeats <= 1}
                    aria-label={tr(lang, 'Decrease seats', 'سیٹیں کم کریں')}
                    className={`pr-no-3d w-10 h-10 rounded-full border-2 flex items-center justify-center font-black disabled:opacity-35 cursor-pointer active:scale-95 ${
                      isDark
                        ? 'border-zinc-700 bg-zinc-900 text-white'
                        : 'border-zinc-300 bg-white text-[#0D0D10]'
                    }`}
                  >
                    <Minus className="w-4 h-4 stroke-[2.75]" />
                  </button>
                  <span className="font-mono text-xl font-black w-7 text-center tabular-nums">
                    {totalSeats}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeTotalSeats(totalSeats + 1)}
                    disabled={totalSeats >= 28}
                    aria-label={tr(lang, 'Increase seats', 'سیٹیں بڑھائیں')}
                    className="pr-no-3d pr-no-recolor w-10 h-10 rounded-full bg-[#0D0D10] text-[#F5D680] dark:bg-ds-gold dark:text-[#0D0D10] flex items-center justify-center font-black disabled:opacity-35 cursor-pointer active:scale-95 shadow-xs"
                  >
                    <Plus className="w-4 h-4 stroke-[2.75]" />
                  </button>
                </div>
              </div>

              {/* Per Passenger Fare (PKR) — Editable Before Publishing */}
              {onChangePerPassengerFarePkr && (
                <div
                  className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                    isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-black leading-tight">
                      {tr(lang, 'Per Passenger Fare (PKR)', 'فی مسافر کرایہ (روپے)')}
                    </span>
                    <span className="block text-[11px] text-ds-text-muted mt-0.5">
                      {tr(
                        lang,
                        'Package rate per seat (leave 0 for auto km-based rate)',
                        'فی سیٹ پیکج کرایہ (خودکار ریٹ کے لیے 0 رہنے دیں)'
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-extrabold text-ds-text-muted">Rs.</span>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      step={100}
                      value={perPassengerFarePkr > 0 ? perPassengerFarePkr : ''}
                      onChange={(e) => {
                        const v = Math.max(0, Math.round(Number(e.target.value) || 0));
                        onChangePerPassengerFarePkr(v);
                      }}
                      placeholder="Auto"
                      className={`w-24 px-2.5 py-2 rounded-xl border text-right font-mono text-sm font-black tabular-nums focus:outline-none focus:border-[#D4A017] ${
                        isDark
                          ? 'bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500'
                          : 'bg-[#FAF9F5] border-zinc-300 text-[#0D0D10] placeholder:text-zinc-400'
                      }`}
                    />
                  </div>
                </div>
              )}

              {/* PROMINENT + ADD STOP BUTTON & INLINE STOP LIST */}
              <div
                className={`rounded-2xl border p-3.5 space-y-3 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#C89B22]" />
                    <span>
                      {tr(lang, 'Route Stops', 'راستے کے اسٹاپس')}{' '}
                      <span className="text-ds-text-muted font-semibold">({waypoints.length})</span>
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={detectingRoute}
                    onClick={onAutoDetectStops}
                    className="text-[11px] font-extrabold text-[#B58918] dark:text-[#F1CA64] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Auto-Fill Stops', 'خودکار اسٹاپس')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onAddWaypoint}
                  className="pr-no-3d w-full min-h-[46px] px-4 py-2.5 rounded-xl border-2 border-dashed border-[#D4A017] bg-[#FFFBEB] dark:bg-ds-gold/10 text-[#7A5700] dark:text-[#F5D680] hover:bg-[#FDF3C7] dark:hover:bg-ds-gold/20 text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>{tr(lang, 'Add Stop Along Route', 'نیا اسٹاپ شامل کریں (+ Add Stop)')}</span>
                </button>

                {waypoints.length > 0 && (
                  <div className="space-y-2">
                    {waypoints.map((wp, idx) => (
                      <div
                        key={wp.id}
                        className={`rounded-xl border p-2.5 space-y-2 ${
                          isDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-[#FAF9F5] border-zinc-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-[#B58918] dark:text-[#F1CA64]">
                            {tr(lang, `Stop #${idx + 1}`, `اسٹاپ #${idx + 1}`)} · {wp.time}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenPinPicker({ kind: 'waypoint', id: wp.id, index: idx })}
                              className="text-[10.5px] font-bold text-ds-text-muted hover:text-ds-gold inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" />
                              <span>{tr(lang, 'Map', 'میپ')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveWaypoint(wp.id)}
                              aria-label={tr(lang, 'Remove stop', 'اسٹاپ ہٹائیں')}
                              className="p-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <LocationAutocomplete
                          compactBar
                          placeholder={tr(lang, 'Search stop chowk or landmark...', 'اسٹاپ یا چوک کا نام لکھیں...')}
                          value={wp.point}
                          pinColor="green"
                          cityLockName={profile?.operating_city || 'Islamabad'}
                          onSelect={(pt) => onUpdateWaypointPoint(wp.id, pt)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact Ride Service Types */}
              <div
                className={`rounded-2xl border p-3.5 space-y-2 ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <span className="block text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                  {tr(lang, 'Ride Services Offered', 'سروس کی اقسام')}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {SERVICE_CHIPS.map((opt) => {
                    const active = serviceTypes.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onToggleServiceType(opt.id)}
                        className={`pr-no-3d py-2 px-2 rounded-xl border text-[11px] font-extrabold text-center transition-all cursor-pointer truncate ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-[#0D0D10] dark:bg-ds-gold dark:text-[#0D0D10] dark:border-ds-gold'
                            : isDark
                            ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                            : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                        }`}
                      >
                        {tr(lang, opt.en, opt.ur)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Collapsible Vehicle Offers & Facilities Dropdown */}
              <div
                className={`rounded-2xl border overflow-hidden transition-colors ${
                  isDark ? 'bg-[#14161B] border-white/12' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOffersOpen((o) => !o)}
                  aria-expanded={offersOpen}
                  className="pr-no-3d w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-start cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[#DFB44B]/15 border border-[#DFB44B]/40 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-[#B58918] dark:text-[#F1CA64]" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs sm:text-sm font-black leading-tight">
                        {tr(lang, 'Vehicle Offers & Facilities', 'گاڑی کی سہولیات اور آفرز')}
                      </span>
                      <span className="block text-[11px] text-ds-text-muted truncate mt-0.5">
                        {amenitiesSummary}
                      </span>
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-ds-text-muted shrink-0 transition-transform duration-200 ${
                      offersOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {offersOpen && (
                  <div
                    className={`px-3.5 pb-3.5 pt-2.5 border-t space-y-3 ${
                      isDark ? 'border-white/10' : 'border-[#EFE8D7]'
                    }`}
                  >
                    {/* Smoking Policy 2-Choice Selector */}
                    <div className="space-y-1.5">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Smoking Policy', 'سگریٹ نوشی کی پالیسی')}
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeVehicleAmenities({ ...vehicleAmenities, smoking: 'no_smoking' })
                          }
                          className={`pr-no-3d py-2 px-2.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            vehicleAmenities.smoking !== 'allowed'
                              ? 'pr-no-recolor bg-emerald-600 text-white border-emerald-600'
                              : isDark
                              ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                          }`}
                        >
                          <CigaretteOff className="w-3.5 h-3.5 shrink-0" />
                          <span>{tr(lang, 'No Smoking', 'سگریٹ منع ہے')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeVehicleAmenities({ ...vehicleAmenities, smoking: 'allowed' })
                          }
                          className={`pr-no-3d py-2 px-2.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            vehicleAmenities.smoking === 'allowed'
                              ? 'pr-no-recolor bg-amber-600 text-white border-amber-600'
                              : isDark
                              ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                          }`}
                        >
                          <Cigarette className="w-3.5 h-3.5 shrink-0" />
                          <span>{tr(lang, 'Allowed', 'اجازت ہے')}</span>
                        </button>
                      </div>
                    </div>

                    {/* Facility On/Off Toggles */}
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        {
                          key: 'ac' as const,
                          Icon: Snowflake,
                          label: vehicleAmenities.ac
                            ? tr(lang, 'AC: ON', 'اے سی: آن')
                            : tr(lang, 'AC: OFF', 'اے سی: بند'),
                          active: vehicleAmenities.ac,
                        },
                        {
                          key: 'ladies_friendly' as const,
                          Icon: HeartHandshake,
                          label: tr(lang, 'Ladies & Family', 'خواتین و فیملی'),
                          active: vehicleAmenities.ladies_friendly,
                        },
                        {
                          key: 'luggage' as const,
                          Icon: Luggage,
                          label: tr(lang, 'Trunk / Luggage', 'ڈگی / سامان'),
                          active: vehicleAmenities.luggage,
                        },
                        {
                          key: 'music' as const,
                          Icon: Music,
                          label: vehicleAmenities.music
                            ? tr(lang, 'Music: ON', 'میوزک: آن')
                            : tr(lang, 'Quiet Ride', 'خاموش سفر'),
                          active: vehicleAmenities.music,
                        },
                        {
                          key: 'charger' as const,
                          Icon: BatteryCharging,
                          label: tr(lang, 'Mobile Charger', 'موبائل چارجر'),
                          active: vehicleAmenities.charger,
                        },
                      ].map(({ key, Icon, label, active }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            onChangeVehicleAmenities({
                              ...vehicleAmenities,
                              [key]: !vehicleAmenities[key],
                            })
                          }
                          className={`pr-no-3d px-2.5 py-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-[#0D0D10] dark:bg-ds-gold dark:text-[#0D0D10] dark:border-ds-gold'
                              : isDark
                              ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{label}</span>
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              active ? 'bg-emerald-400' : 'bg-zinc-400/50'
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    {/* Optional 1-Line Custom Offer */}
                    <div className="space-y-1">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Extra Offer Note (Optional)', 'اضافی آفر یا سہولت (اختیاری)')}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={vehicleAmenities.custom_offer || ''}
                        onChange={(e) =>
                          onChangeVehicleAmenities({
                            ...vehicleAmenities,
                            custom_offer: e.target.value,
                          })
                        }
                        placeholder={tr(
                          lang,
                          'e.g. Door-to-door pickup, chilled water, clean cabin...',
                          'مثلاً گھر سے پک اپ، صاف گاڑی، ٹھنڈا پانی...'
                        )}
                        className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold outline-none focus:border-ds-gold ${
                          isDark
                            ? 'bg-zinc-900 border-zinc-800 text-white placeholder:text-zinc-500'
                            : 'bg-[#FAF9F5] border-zinc-200 text-[#111216] placeholder:text-zinc-400'
                        }`}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Mandatory Safety & Policy Notice Cue */}
              <div
                className={`rounded-xl border px-3 py-2 flex items-center gap-2 text-[11px] font-semibold ${
                  isDark
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {tr(
                    lang,
                    'Next step shows mandatory payment rules, ladies safety & legal agreement before going live.',
                    'روٹ لائیو ہونے سے پہلے ادائیگی کے اصول، خواتین کے تحفظ اور قانونی شرائط کی منظوری لازمی ہے۔'
                  )}
                </span>
              </div>
            </div>
          )}

          {/* PUBLISHED CONFIRMATION VIEW */}
          {publishedSummary && (
            <div className="rounded-2xl border-2 border-emerald-500/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-5 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-black">
                  {tr(lang, 'Your Route Is Now Live!', 'آپ کا روٹ کامیابی سے لائیو ہو گیا!')}
                </h3>
                <p className="text-xs text-ds-text-muted font-semibold">
                  {extractShortAreaName(publishedSummary.route.start_address, 'Pickup', lang)} →{' '}
                  {extractShortAreaName(publishedSummary.route.end_address, 'Drop-off', lang)}
                </p>
                <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {publishedSummary.route.available_seats_count}/{publishedSummary.route.total_seats}{' '}
                  {tr(lang, 'seats open', 'سیٹیں خالی')} ·{' '}
                  {formatShortcutDaysRange(publishedSummary.route.schedule_days, lang)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onPublishAnother}
                  className="min-h-ds-touch px-3 py-2.5 rounded-xl border border-ds-border bg-ds-surface text-xs font-black text-ds-text cursor-pointer"
                >
                  {tr(lang, 'Publish Another', 'ایک اور روٹ')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="pr-no-recolor min-h-ds-touch px-3 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-black cursor-pointer"
                >
                  {tr(lang, 'Done · View Routes', 'مکمل · روٹس دیکھیں')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Popup Footer Bar */}
        {!publishedSummary && (
          <div
            className={`px-4 sm:px-5 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] border-t flex items-center gap-2.5 shrink-0 ${
              isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                if (activeStep === 1) {
                  onClose();
                } else {
                  onChangeStep((activeStep - 1) as 1 | 2 | 3);
                }
              }}
              className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                isDark
                  ? 'border-white/15 bg-zinc-900 text-white'
                  : 'border-zinc-300 bg-white text-[#111216]'
              }`}
            >
              <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              <span>
                {activeStep === 1 ? tr(lang, 'Cancel', 'منسوخ') : tr(lang, 'Back', 'پیچھے')}
              </span>
            </button>

            {activeStep < 3 ? (
              <button
                type="button"
                disabled={activeStep === 1 && !canContinueStep1}
                onClick={() => onChangeStep((activeStep + 1) as 1 | 2 | 3)}
                className="pr-no-recolor min-h-[46px] flex-1 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-45 cursor-pointer active:scale-[0.98]"
              >
                <span>
                  {activeStep === 1
                    ? tr(lang, 'Next: Timing & Days', 'اگلا: وقت اور دن')
                    : tr(lang, 'Next: Seats & Publish', 'اگلا: سیٹیں اور پبلش')}
                </span>
                <ArrowRight className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setAgreementOpen(true)}
                className="pr-no-recolor min-h-[46px] flex-1 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shadow-md disabled:opacity-55 cursor-pointer active:scale-[0.98]"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>
                  {editingRouteId
                    ? tr(lang, 'Review Policy & Update Route', 'شرائط دیکھیں اور اپڈیٹ کریں')
                    : tr(lang, 'Review Policy & Publish Route', 'شرائط دیکھیں اور پبلش کریں')}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Mandatory Captain Payment, Conduct & Ladies Safety Agreement Modal */}
      <RidePolicyAgreementModal
        open={agreementOpen}
        role="driver"
        lang={lang}
        isDark={isDark}
        busy={saving}
        onCancel={() => setAgreementOpen(false)}
        onConfirm={() => {
          setAgreementOpen(false);
          onSaveRoute();
        }}
      />
    </div>
  );
};
