import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  Minus,
  Plus,
  Route,
  Users,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr, trDay } from '../i18n/translations';
import type { Language } from '../types';

export type ScheduleWizardSubStep = 'time' | 'calendar' | 'days';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const TIME_SLOTS_12H: Array<{ label: string; hour: number; minute: number }> = [
  { label: '05:00', hour: 5, minute: 0 },
  { label: '05:30', hour: 5, minute: 30 },
  { label: '06:00', hour: 6, minute: 0 },
  { label: '06:30', hour: 6, minute: 30 },
  { label: '07:00', hour: 7, minute: 0 },
  { label: '07:30', hour: 7, minute: 30 },
  { label: '08:00', hour: 8, minute: 0 },
  { label: '08:30', hour: 8, minute: 30 },
  { label: '09:00', hour: 9, minute: 0 },
  { label: '09:30', hour: 9, minute: 30 },
  { label: '10:00', hour: 10, minute: 0 },
  { label: '10:30', hour: 10, minute: 30 },
  { label: '11:00', hour: 11, minute: 0 },
  { label: '11:30', hour: 11, minute: 30 },
  { label: '12:00', hour: 12, minute: 0 },
  { label: '12:30', hour: 12, minute: 30 },
  { label: '01:00', hour: 1, minute: 0 },
  { label: '01:30', hour: 1, minute: 30 },
  { label: '02:00', hour: 2, minute: 0 },
  { label: '02:30', hour: 2, minute: 30 },
  { label: '03:00', hour: 3, minute: 0 },
  { label: '03:30', hour: 3, minute: 30 },
  { label: '04:00', hour: 4, minute: 0 },
  { label: '04:30', hour: 4, minute: 30 },
];

const PICKUP_QUICK_HOURS: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '8:00', hour: 8, minute: 0, ampm: 'AM' },
  { label: '9:00', hour: 9, minute: 0, ampm: 'AM' },
  { label: '10:00', hour: 10, minute: 0, ampm: 'AM' },
];

const RETURN_QUICK_HOURS: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '5:00', hour: 5, minute: 0, ampm: 'PM' },
  { label: '6:00', hour: 6, minute: 0, ampm: 'PM' },
  { label: '7:00', hour: 7, minute: 0, ampm: 'PM' },
];

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTimeString(
  val: string,
  fallbackHour = 9,
  fallbackMinute = 0,
  fallbackPeriod: 'AM' | 'PM' = 'AM'
): { hour: number; minute: number; ampm: 'AM' | 'PM' } {
  let raw = (val || '').trim();
  if (!raw) return { hour: fallbackHour, minute: fallbackMinute, ampm: fallbackPeriod };
  let ampm: 'AM' | 'PM' = fallbackPeriod;
  if (raw.toUpperCase().includes('PM')) {
    ampm = 'PM';
    raw = raw.replace(/PM/i, '').trim();
  } else if (raw.toUpperCase().includes('AM')) {
    ampm = 'AM';
    raw = raw.replace(/AM/i, '').trim();
  }
  const parts = raw.split(':').map((p) => Number.parseInt(p, 10));
  let hour = !Number.isNaN(parts[0]) ? parts[0] : fallbackHour;
  const minute = !Number.isNaN(parts[1]) ? Math.min(59, Math.max(0, parts[1])) : fallbackMinute;
  if (hour > 12) {
    hour -= 12;
    ampm = 'PM';
  } else if (hour === 0) {
    hour = 12;
  }
  return { hour: Math.min(12, Math.max(1, hour)), minute, ampm };
}

function formatTimeParts(t: { hour: number; minute: number; ampm: 'AM' | 'PM' }): string {
  return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')} ${t.ampm}`;
}

function formatClockDisplay(t: { hour: number; minute: number }): string {
  return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

function DayBadgeIcon({ days, active }: { days: number; active: boolean }) {
  return (
    <span
      className={`inline-flex flex-col items-center justify-center w-6 h-6 rounded-md border text-[10px] font-mono font-black leading-none tabular-nums ${
        active
          ? 'border-[#F5D680]/75 bg-[#1B1C22] text-[#F5D680]'
          : 'border-ds-border dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-800 text-[#0D0D10] dark:text-zinc-100'
      }`}
    >
      <span
        className={`w-full h-1 rounded-t-[4px] mb-0.5 ${
          active ? 'bg-[#DBA92F]' : 'bg-[#D9C794] dark:bg-zinc-600'
        }`}
      />
      <span>{days}</span>
    </span>
  );
}

export interface ScheduledRideWizardProps {
  lang: Language;
  subStep: ScheduleWizardSubStep;
  onChangeSubStep: (next: ScheduleWizardSubStep) => void;
  pickupLabel: string;
  dropoffLabel: string;
  distanceKm: number;
  durationMin: number;
  serviceType: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
  onChangeServiceType: (svc: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing') => void;
  returnJourney: boolean;
  onChangeReturnJourney: (isTwoWay: boolean) => void;
  pickupTime: string;
  dropoffTime: string;
  onChangePickupTime: (val: string) => void;
  onChangeDropoffTime: (val: string) => void;
  startDate: string;
  onChangeStartDate: (iso: string) => void;
  selectedPackageDays: number;
  travelDays: string[];
  onSelectPackagePreset: (daysCount: number, daysList: string[]) => void;
  onToggleTravelDay: (day: string) => void;
  passengersCount: number;
  onChangePassengersCount: (count: number) => void;
  onBackToDropoff: () => void;
  onProceedToVehicles: () => void;
  onCheckMatchingRoutes?: () => void;
  checkingMatchingRoutes?: boolean;
  matchingRoutesCount?: number | null;
}

export const ScheduledRideWizard: React.FC<ScheduledRideWizardProps> = ({
  lang,
  pickupLabel,
  dropoffLabel,
  distanceKm,
  durationMin,
  returnJourney,
  onChangeReturnJourney,
  pickupTime,
  dropoffTime,
  onChangePickupTime,
  onChangeDropoffTime,
  startDate,
  onChangeStartDate,
  selectedPackageDays,
  travelDays,
  onSelectPackagePreset,
  onToggleTravelDay,
  passengersCount,
  onChangePassengersCount,
  onBackToDropoff,
  onProceedToVehicles,
  onCheckMatchingRoutes,
  checkingMatchingRoutes = false,
  matchingRoutesCount = null,
}) => {
  const { passengerHomeStyle } = useTheme();
  const hasFixedTopHeader = passengerHomeStyle !== 'lite';
  const [daysDropdownOpen, setDaysDropdownOpen] = useState(false);
  const [openTimeMenu, setOpenTimeMenu] = useState<'pickup' | 'dropoff' | null>(null);
  const [scheduleObjectionModalOpen, setScheduleObjectionModalOpen] = useState(false);
  const [pendingActionAfterObjection, setPendingActionAfterObjection] = useState<'vehicles' | 'routes'>('vehicles');
  const [scheduleValidationError, setScheduleValidationError] = useState<string | null>(null);
  const timingBoxRef = useRef<HTMLDivElement | null>(null);

  const resetScheduleReviewPrompt = () => {
    setScheduleValidationError(null);
    setScheduleObjectionModalOpen(false);
  };

  const pickupParts = useMemo(() => parseTimeString(pickupTime || '09:00 AM', 9, 0, 'AM'), [pickupTime]);
  const dropoffParts = useMemo(() => parseTimeString(dropoffTime || '06:00 PM', 6, 0, 'PM'), [dropoffTime]);

  const todayIso = useMemo(() => {
    const now = new Date();
    return formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  }, []);

  useEffect(() => {
    if (!openTimeMenu) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (timingBoxRef.current && !timingBoxRef.current.contains(ev.target as Node)) {
        setOpenTimeMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openTimeMenu]);

  const packagePresets = useMemo(
    () => [
      {
        days: 22,
        title: tr(lang, '22 Days', '22 دن'),
        subtitle: tr(lang, 'Mon–Fri', 'پیر تا جمعہ'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      },
      {
        days: 26,
        title: tr(lang, '26 Days', '26 دن'),
        subtitle: tr(lang, 'Mon–Sat', 'پیر تا ہفتہ'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      },
      {
        days: 30,
        title: tr(lang, '30 Days', '30 دن'),
        subtitle: tr(lang, 'Full Month', 'پورا مہینہ'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      },
    ],
    [lang]
  );

  const selectedDaysSummary = useMemo(() => {
    const sorted = WEEK_DAYS.filter((d) => travelDays.includes(d));
    if (sorted.length === 5 && sorted.join(',') === 'Mon,Tue,Wed,Thu,Fri') {
      return tr(lang, 'Monday to Friday (Mon – Fri)', 'پیر تا جمعہ (5 دن)');
    }
    if (sorted.length === 6 && sorted.join(',') === 'Mon,Tue,Wed,Thu,Fri,Sat') {
      return tr(lang, 'Monday to Saturday (Mon – Sat)', 'پیر تا ہفتہ (6 دن)');
    }
    if (sorted.length === 7) {
      return tr(lang, 'Monday to Sunday (All 7 Days)', 'پیر تا اتوار (7 دن)');
    }
    if (sorted.length === 0) {
      return tr(lang, 'Select Travel Days', 'سفر کے دن منتخب کریں');
    }
    return sorted.map((d) => trDay(lang, d)).join(', ');
  }, [travelDays, lang]);

  const validateAndOpenObjection = (targetAction: 'vehicles' | 'routes') => {
    const effectivePickup = pickupTime || formatTimeParts(pickupParts);
    const effectiveDropoff = dropoffTime || formatTimeParts(dropoffParts);
    if (!pickupTime) onChangePickupTime(effectivePickup);
    if (returnJourney && !dropoffTime) onChangeDropoffTime(effectiveDropoff);
    if (!startDate) onChangeStartDate(todayIso);
    if (passengersCount < 1) onChangePassengersCount(1);

    if (travelDays.length === 0) {
      setScheduleValidationError(
        tr(
          lang,
          'Please select at least 1 travel day before continuing.',
          'آگے بڑھنے سے پہلے کم از کم 1 سفر کا دن منتخب کریں۔'
        )
      );
      setDaysDropdownOpen(true);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (returnJourney && formatTimeParts(pickupParts) === formatTimeParts(dropoffParts)) {
      setScheduleValidationError(
        tr(
          lang,
          'Pick-up time and Return time cannot be the same for a 2-Way ride. Please set your return time.',
          'دو طرفہ (2-Way) سفر میں پک اپ اور واپسی کا وقت ایک جیسا نہیں ہو سکتا۔ براہِ کرم واپسی کا درست وقت منتخب کریں۔'
        )
      );
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setScheduleValidationError(null);
    setPendingActionAfterObjection(targetAction);
    setScheduleObjectionModalOpen(true);
  };

  const handlePrimaryNext = () => {
    validateAndOpenObjection('vehicles');
  };

  const handleConfirmObjectionAndProceed = () => {
    setScheduleObjectionModalOpen(false);
    if (pendingActionAfterObjection === 'routes' && onCheckMatchingRoutes) {
      onCheckMatchingRoutes();
      return;
    }
    onProceedToVehicles();
  };

  return (
    <div className="w-full min-h-[100dvh] bg-[var(--ds-bg)] dark:bg-ds-obsidian text-[#0D0D10] dark:text-white">
      <div
        className={`w-full max-w-xl mx-auto flex flex-col px-3.5 sm:px-5 pb-32 md:pb-28 space-y-3.5 ${
          hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-5'
        }`}
      >
        {/* TOP ROUTE SUMMARY CARD (PRO RIDER AI Brand Frame) */}
        <div className="rounded-2xl border border-ds-border dark:border-zinc-700/90 bg-white dark:bg-[#14151B] px-3 py-2.5 flex items-center justify-between gap-2.5 shadow-[0_3px_12px_rgba(13,13,16,0.045)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="pr-no-recolor w-9 h-9 rounded-xl border border-[#DBA92F]/80 bg-[#0D0D10] flex items-center justify-center shrink-0 shadow-2xs">
              <Clock className="w-4 h-4 text-[#F5D680]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] sm:text-base font-extrabold tracking-tight leading-tight truncate">
                {tr(lang, 'Monthly Ride Schedule', 'ماہانہ رائیڈ شیڈول')}
              </h2>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                {distanceKm.toFixed(1)} km · ~{durationMin} {tr(lang, 'min', 'منٹ')} · {pickupLabel.split(',')[0]} → {dropoffLabel.split(',')[0]}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg border border-[#0B9F6E]/35 bg-[#E7F8F0] dark:bg-emerald-950/60 text-[#087F5B] dark:text-emerald-300 text-[10.5px] font-extrabold shrink-0 whitespace-nowrap">
            {tr(lang, 'Ready ✓', 'تیار ✓')}
          </span>
        </div>

        {scheduleValidationError && (
          <div
            role="alert"
            className="rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/45 px-3.5 py-3 shadow-sm flex items-start gap-2.5"
          >
            <span className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-display text-[13px] font-black text-rose-800 dark:text-rose-200 leading-snug">
                {tr(lang, 'Please fix your schedule first', 'براہِ کرم پہلے شیڈول درست کریں')}
              </p>
              <p className="text-[11.5px] font-semibold text-rose-700 dark:text-rose-300 leading-relaxed">
                {scheduleValidationError}
              </p>
            </div>
          </div>
        )}

        {/* CARD 1: MONTHLY PACKAGE (22 | 26 | 30 Days) + SELECT DAYS DROPDOWN */}
        <div className="rounded-2xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-3 space-y-2.5 shadow-[0_3px_12px_rgba(13,13,16,0.045)]">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EFEAD9] dark:border-zinc-800/90">
            <div className="flex items-center gap-1.5 min-w-0">
              <Calendar className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64] shrink-0" />
              <span className="text-[13px] font-extrabold tracking-tight truncate">
                {tr(lang, 'Monthly Package', 'ماہانہ پیکیج')}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-md border border-[#E5CF8B] bg-[#FFF9E6] dark:bg-zinc-900 font-mono text-[10px] font-extrabold text-[#7A5700] dark:text-[#F5D680] tabular-nums shrink-0">
              {selectedPackageDays} {tr(lang, 'Days', 'دن')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {packagePresets.map((p) => {
              const active = selectedPackageDays === p.days;
              return (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => {
                    resetScheduleReviewPrompt();
                    onSelectPackagePreset(p.days, p.list);
                  }}
                  className={`pr-no-3d px-2 py-2.5 rounded-xl border flex flex-col items-center justify-center text-center gap-1 transition-all cursor-pointer ${
                    active
                      ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] ring-1 ring-[#DBA92F]/40 text-white shadow-[0_6px_14px_rgba(13,13,16,0.16)]'
                      : 'bg-ds-surface-alt dark:bg-zinc-900/80 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-white hover:border-[#C89B22]'
                  }`}
                >
                  <DayBadgeIcon days={p.days} active={active} />
                  <span className={`block font-display text-[13px] font-extrabold leading-none ${active ? 'text-white' : ''}`}>
                    {p.title}
                  </span>
                  <span className={`block text-[10px] font-semibold leading-none ${active ? 'text-zinc-300' : 'text-zinc-500 dark:text-zinc-400'}`}>
                    {p.subtitle}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Digital Select Days Dropdown */}
          <div className="rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900/75 overflow-hidden">
            <button
              type="button"
              onClick={() => setDaysDropdownOpen((o) => !o)}
              aria-expanded={daysDropdownOpen}
              className="pr-no-3d w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-start cursor-pointer hover:bg-[#F3EFE2] dark:hover:bg-zinc-900 transition-colors"
            >
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-tight">
                  {tr(lang, 'Select Days', 'سفر کے دن منتخب کریں')}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs sm:text-[13px] font-extrabold text-[#0D0D10] dark:text-white truncate">
                  <Calendar className="w-3.5 h-3.5 text-[#9A6E08] dark:text-[#F1CA64] shrink-0" />
                  <span className="truncate">{selectedDaysSummary}</span>
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-md border border-[#E5CF8B] bg-white dark:bg-zinc-950 text-[11px] font-mono font-extrabold text-[#7A5700] dark:text-[#F5D680] tabular-nums">
                <span>{travelDays.length}/7</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300 transition-transform duration-150 ${
                    daysDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {daysDropdownOpen && (
              <div className="px-3 pb-3 pt-2.5 border-t border-[#E5DEC9] dark:border-zinc-800 bg-white dark:bg-zinc-950/75 space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {packagePresets.map((p) => {
                    const isExact =
                      travelDays.length === p.list.length &&
                      p.list.every((d) => travelDays.includes(d));
                    return (
                      <button
                        key={`dd-${p.days}`}
                        type="button"
                        onClick={() => {
                          resetScheduleReviewPrompt();
                          onSelectPackagePreset(p.days, p.list);
                          setDaysDropdownOpen(false);
                        }}
                        className={`pr-no-3d py-1.5 px-2 rounded-lg border text-[11px] font-extrabold text-center transition-all cursor-pointer ${
                          isExact
                            ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                            : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-[#C89B22]'
                        }`}
                      >
                        {p.subtitle}
                      </button>
                    );
                  })}
                </div>

                {/* Individual Digital Day Toggles (Mon–Sun) */}
                <div className="grid grid-cols-7 gap-1">
                  {WEEK_DAYS.map((day) => {
                    const active = travelDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          resetScheduleReviewPrompt();
                          onToggleTravelDay(day);
                        }}
                        className={`pr-no-3d min-h-[38px] rounded-lg text-[11px] font-mono font-extrabold border transition-all cursor-pointer flex items-center justify-center ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-2xs'
                            : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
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

        {/* CARD 3 (ABOVE SEATS & TRIP): SELECT TIMING — DIGITAL PICKUP & RETURN MODULES */}
        <div
          ref={timingBoxRef}
          className="relative z-20 rounded-2xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-3 space-y-2.5 shadow-[0_3px_12px_rgba(13,13,16,0.045)]"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EFEAD9] dark:border-zinc-800/90">
            <div className="flex items-center gap-1.5 min-w-0">
              <Clock className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64] shrink-0" />
              <span className="text-[13px] font-extrabold tracking-tight truncate">
                {tr(lang, 'Select Timing', 'سفر کا وقت منتخب کریں')}
              </span>
            </div>
            <span
              dir="ltr"
              className="pr-no-recolor px-2 py-0.5 rounded-md border border-[#DBA92F]/70 bg-[#0D0D10] text-[#F5D680] text-[10px] font-mono font-bold tabular-nums shrink-0 whitespace-nowrap"
            >
              {formatTimeParts(pickupParts)}
              {returnJourney ? ` ↔ ${formatTimeParts(dropoffParts)}` : ''}
            </span>
          </div>

          <div
            className={`grid gap-2.5 ${
              returnJourney ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {/* LEFT DIGITAL BOX: PICK-UP TIME (Default 09:00 AM) */}
            <div className="relative rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900/75 p-2.5 space-y-2">
              {/* Top Row: Label + Corner Digital AM/PM Toggle */}
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-extrabold text-[#0D0D10] dark:text-zinc-100 truncate">
                  {tr(lang, 'Pick-up Time', 'پِک اپ وقت')}
                </span>
                <div
                  dir="ltr"
                  className="inline-flex p-0.5 rounded-lg bg-[#EAE4D3] dark:bg-zinc-950 border border-[#D4CBB4] dark:border-zinc-700 shrink-0"
                >
                  {(['AM', 'PM'] as const).map((period) => {
                    const active = pickupParts.ampm === period;
                    return (
                      <button
                        key={`pu-${period}`}
                        type="button"
                        onClick={() => {
                          resetScheduleReviewPrompt();
                          onChangePickupTime(formatTimeParts({ ...pickupParts, ampm: period }));
                        }}
                        className={`pr-no-3d px-1.5 py-0.5 rounded-md font-mono text-[10px] font-black leading-none transition-colors cursor-pointer ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] shadow-2xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10] dark:hover:text-white'
                        }`}
                      >
                        {period}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Independent Digital Time Dropdown Trigger */}
              <button
                type="button"
                onClick={() => setOpenTimeMenu((m) => (m === 'pickup' ? null : 'pickup'))}
                aria-expanded={openTimeMenu === 'pickup'}
                className={`pr-no-3d w-full min-h-[44px] px-2.5 py-1.5 rounded-xl border bg-white dark:bg-zinc-950 flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                  openTimeMenu === 'pickup'
                    ? 'border-[#DBA92F] ring-2 ring-[#DBA92F]/25 shadow-xs'
                    : 'border-[#D5CCB4] dark:border-zinc-700 hover:border-[#C89B22]'
                }`}
              >
                <div dir="ltr" className="flex items-baseline gap-1 min-w-0">
                  <span className="font-mono text-lg font-black tracking-tight tabular-nums text-[#0D0D10] dark:text-white">
                    {formatClockDisplay(pickupParts)}
                  </span>
                  <span className="font-mono text-[10px] font-extrabold text-[#9A6E08] dark:text-[#F5D680]">
                    {pickupParts.ampm}
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-150 ${
                    openTimeMenu === 'pickup' ? 'rotate-180 text-[#9A6E08]' : ''
                  }`}
                />
              </button>

              {/* Independent Dropdown Menu for Pick-up (z-40, opens cleanly over Seats & Trip) */}
              {openTimeMenu === 'pickup' && (
                <div
                  dir="ltr"
                  className="absolute left-0 right-0 top-[86px] z-40 max-h-48 overflow-y-auto rounded-xl border border-[#DBA92F] bg-white dark:bg-[#14151B] shadow-[0_12px_28px_rgba(13,13,16,0.18)] p-1.5 grid grid-cols-2 gap-1"
                >
                  {TIME_SLOTS_12H.map((slot) => {
                    const isSelected =
                      pickupParts.hour === slot.hour && pickupParts.minute === slot.minute;
                    return (
                      <button
                        key={`pu-slot-${slot.label}`}
                        type="button"
                        onClick={() => {
                          resetScheduleReviewPrompt();
                          onChangePickupTime(
                            formatTimeParts({
                              hour: slot.hour,
                              minute: slot.minute,
                              ampm: pickupParts.ampm,
                            })
                          );
                          setOpenTimeMenu(null);
                        }}
                        className={`pr-no-3d py-1.5 px-1 rounded-lg border font-mono text-[11px] font-extrabold tabular-nums text-center cursor-pointer transition-colors ${
                          isSelected
                            ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                            : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#EAE3CE] dark:border-zinc-800 text-[#0D0D10] dark:text-zinc-200 hover:bg-[#FFF5D6] dark:hover:bg-zinc-800'
                        }`}
                      >
                        {slot.label} {pickupParts.ampm}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Quick 1-Tap Digital Presets: 8:00 · 9:00 · 10:00 */}
              <div dir="ltr" className="grid grid-cols-3 gap-1">
                {PICKUP_QUICK_HOURS.map((preset) => {
                  const active =
                    pickupParts.hour === preset.hour &&
                    pickupParts.minute === preset.minute &&
                    pickupParts.ampm === preset.ampm;
                  return (
                    <button
                      key={`pu-q-${preset.label}`}
                      type="button"
                      onClick={() => {
                        resetScheduleReviewPrompt();
                        onChangePickupTime(formatTimeParts(preset));
                        setOpenTimeMenu(null);
                      }}
                      className={`pr-no-3d py-1.5 px-1 rounded-lg border font-mono text-[11px] font-extrabold tabular-nums transition-all cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-2xs'
                          : 'bg-white dark:bg-zinc-950 border-[#DDD5C1] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-[#C89B22]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* RIGHT DIGITAL BOX: RETURN TIME (Default 06:00 PM — Shown for 2-Way) */}
            {returnJourney && (
              <div className="relative rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900/75 p-2.5 space-y-2">
                {/* Top Row: Label + Corner Digital AM/PM Toggle */}
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-extrabold text-[#0D0D10] dark:text-zinc-100 truncate">
                    {tr(lang, 'Return Time', 'واپسی کا وقت')}
                  </span>
                  <div
                    dir="ltr"
                    className="inline-flex p-0.5 rounded-lg bg-[#EAE4D3] dark:bg-zinc-950 border border-[#D4CBB4] dark:border-zinc-700 shrink-0"
                  >
                    {(['AM', 'PM'] as const).map((period) => {
                      const active = dropoffParts.ampm === period;
                      return (
                        <button
                          key={`ret-${period}`}
                          type="button"
                          onClick={() => {
                            resetScheduleReviewPrompt();
                            onChangeDropoffTime(formatTimeParts({ ...dropoffParts, ampm: period }));
                          }}
                          className={`pr-no-3d px-1.5 py-0.5 rounded-md font-mono text-[10px] font-black leading-none transition-colors cursor-pointer ${
                            active
                              ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] shadow-2xs'
                              : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10] dark:hover:text-white'
                          }`}
                        >
                          {period}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Independent Digital Time Dropdown Trigger */}
                <button
                  type="button"
                  onClick={() => setOpenTimeMenu((m) => (m === 'dropoff' ? null : 'dropoff'))}
                  aria-expanded={openTimeMenu === 'dropoff'}
                  className={`pr-no-3d w-full min-h-[44px] px-2.5 py-1.5 rounded-xl border bg-white dark:bg-zinc-950 flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                    openTimeMenu === 'dropoff'
                      ? 'border-[#DBA92F] ring-2 ring-[#DBA92F]/25 shadow-xs'
                      : 'border-[#D5CCB4] dark:border-zinc-700 hover:border-[#C89B22]'
                  }`}
                >
                  <div dir="ltr" className="flex items-baseline gap-1 min-w-0">
                    <span className="font-mono text-lg font-black tracking-tight tabular-nums text-[#0D0D10] dark:text-white">
                      {formatClockDisplay(dropoffParts)}
                    </span>
                    <span className="font-mono text-[10px] font-extrabold text-[#9A6E08] dark:text-[#F5D680]">
                      {dropoffParts.ampm}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-150 ${
                      openTimeMenu === 'dropoff' ? 'rotate-180 text-[#9A6E08]' : ''
                    }`}
                  />
                </button>

                {/* Independent Dropdown Menu for Return (z-40) */}
                {openTimeMenu === 'dropoff' && (
                  <div
                    dir="ltr"
                    className="absolute left-0 right-0 top-[86px] z-40 max-h-48 overflow-y-auto rounded-xl border border-[#DBA92F] bg-white dark:bg-[#14151B] shadow-[0_12px_28px_rgba(13,13,16,0.18)] p-1.5 grid grid-cols-2 gap-1"
                  >
                    {TIME_SLOTS_12H.map((slot) => {
                      const isSelected =
                        dropoffParts.hour === slot.hour && dropoffParts.minute === slot.minute;
                      return (
                        <button
                          key={`ret-slot-${slot.label}`}
                          type="button"
                          onClick={() => {
                            resetScheduleReviewPrompt();
                            onChangeDropoffTime(
                              formatTimeParts({
                                hour: slot.hour,
                                minute: slot.minute,
                                ampm: dropoffParts.ampm,
                              })
                            );
                            setOpenTimeMenu(null);
                          }}
                          className={`pr-no-3d py-1.5 px-1 rounded-lg border font-mono text-[11px] font-extrabold tabular-nums text-center cursor-pointer transition-colors ${
                            isSelected
                              ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                              : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#EAE3CE] dark:border-zinc-800 text-[#0D0D10] dark:text-zinc-200 hover:bg-[#FFF5D6] dark:hover:bg-zinc-800'
                          }`}
                        >
                          {slot.label} {dropoffParts.ampm}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Quick 1-Tap Digital Presets: 5:00 · 6:00 · 7:00 */}
                <div dir="ltr" className="grid grid-cols-3 gap-1">
                  {RETURN_QUICK_HOURS.map((preset) => {
                    const active =
                      dropoffParts.hour === preset.hour &&
                      dropoffParts.minute === preset.minute &&
                      dropoffParts.ampm === preset.ampm;
                    return (
                      <button
                        key={`ret-q-${preset.label}`}
                        type="button"
                        onClick={() => {
                          resetScheduleReviewPrompt();
                          onChangeDropoffTime(formatTimeParts(preset));
                          setOpenTimeMenu(null);
                        }}
                        className={`pr-no-3d py-1.5 px-1 rounded-lg border font-mono text-[11px] font-extrabold tabular-nums transition-all cursor-pointer ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-2xs'
                            : 'bg-white dark:bg-zinc-950 border-[#DDD5C1] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-[#C89B22]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CARD 4 (BELOW SELECT TIMING): SEATS & TRIP (Digital Stepper [ - 1 + ] + Digital 2-Way / 1-Way Toggle) */}
        <div className="rounded-2xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-3 space-y-2.5 shadow-[0_3px_12px_rgba(13,13,16,0.045)]">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EFEAD9] dark:border-zinc-800/90">
            <div className="flex items-center gap-1.5 min-w-0">
              <Users className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64] shrink-0" />
              <span className="text-[13px] font-extrabold tracking-tight truncate">
                {tr(lang, 'Seats & Trip', 'سیٹیں اور سفر کی نوعیت')}
              </span>
            </div>

            {onCheckMatchingRoutes && (
              <button
                type="button"
                disabled={checkingMatchingRoutes}
                onClick={() => validateAndOpenObjection('routes')}
                className="pr-no-3d min-h-[28px] px-2.5 py-1 rounded-lg border border-[#E5CF8B] bg-[#FFF9E6] dark:bg-zinc-950 text-[#7A5700] dark:text-[#F5D680] text-[10.5px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[#FEF2C8] transition-colors"
              >
                <Route className="w-3 h-3 shrink-0" />
                <span className="whitespace-nowrap">
                  {checkingMatchingRoutes
                    ? tr(lang, 'Checking...', 'چیکنگ...')
                    : matchingRoutesCount && matchingRoutesCount > 0
                    ? tr(
                        lang,
                        `View ${matchingRoutesCount} Shared Route${matchingRoutesCount > 1 ? 's' : ''}`,
                        `${matchingRoutesCount} شیئرڈ روٹ دیکھیں`
                      )
                    : tr(lang, 'Shared Routes', 'شیئرڈ روٹس')}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2.5 flex-wrap sm:flex-nowrap">
            {/* Digital Seat Stepper (Default 1) */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex items-center rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-950 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    resetScheduleReviewPrompt();
                    onChangePassengersCount(Math.max(1, passengersCount - 1));
                  }}
                  disabled={passengersCount <= 1}
                  className="pr-no-3d w-9 h-10 flex items-center justify-center text-[#0D0D10] dark:text-white hover:bg-[#EFEAD9] dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer transition-colors"
                  aria-label={tr(lang, 'Decrease seats', 'سیٹ کم کریں')}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-9 h-10 flex items-center justify-center border-x border-[#DDD5C1] dark:border-zinc-700 bg-white dark:bg-zinc-900 font-mono text-sm font-black tabular-nums">
                  {Math.max(1, passengersCount)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetScheduleReviewPrompt();
                    onChangePassengersCount(Math.min(12, passengersCount + 1));
                  }}
                  disabled={passengersCount >= 12}
                  className="pr-no-3d w-9 h-10 flex items-center justify-center text-[#0D0D10] dark:text-white hover:bg-[#EFEAD9] dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer transition-colors"
                  aria-label={tr(lang, 'Increase seats', 'سیٹ بڑھائیں')}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="leading-tight">
                <span className="block text-[10.5px] font-extrabold text-[#0D0D10] dark:text-zinc-200">
                  {tr(lang, 'Seats', 'سیٹیں')}
                </span>
                <span className="block text-[10px] font-bold text-[#9A6E08] dark:text-[#F1CA64]">
                  {passengersCount >= 3
                    ? tr(lang, '5% off', '5% رعایت')
                    : tr(lang, 'Max 12', 'حد 12')}
                </span>
              </div>
            </div>

            {/* Digital 2-Way / 1-Way Segmented Switch (2-Way Auto-Selected) */}
            <div className="flex-1 min-w-[168px] grid grid-cols-2 p-1 rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-950">
              <button
                type="button"
                onClick={() => {
                  resetScheduleReviewPrompt();
                  onChangeReturnJourney(true);
                }}
                className={`pr-no-3d min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                  returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] border border-[#DBA92F]/80 text-[#F5D680] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10] dark:hover:text-white'
                }`}
              >
                {returnJourney && <Check className="w-3 h-3 shrink-0" />}
                <span>{tr(lang, '2-Way', 'آنا جانا (2-Way)')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetScheduleReviewPrompt();
                  onChangeReturnJourney(false);
                  if (openTimeMenu === 'dropoff') setOpenTimeMenu(null);
                }}
                className={`pr-no-3d min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                  !returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] border border-[#DBA92F]/80 text-[#F5D680] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10] dark:hover:text-white'
                }`}
              >
                {!returnJourney && <Check className="w-3 h-3 shrink-0" />}
                <span>{tr(lang, '1-Way', 'یک طرفہ (1-Way)')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SCHEDULE CONFIRMATION OBJECTION MODAL — PREVENTS ACCIDENTAL SKIP OF TIMINGS / DAYS / 2-WAY */}
      {scheduleObjectionModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3.5"
          onClick={() => setScheduleObjectionModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border-2 border-[#D4A017] bg-white dark:bg-[#14161F] text-[#0D0D10] dark:text-white p-4 sm:p-5 shadow-[0_24px_60px_rgba(0,0,0,0.45)] space-y-4"
          >
            <div className="flex items-start gap-3">
              <span className="pr-no-recolor w-10 h-10 rounded-2xl bg-[#0D0D10] text-[#F5D061] border border-[#D4A017]/70 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h3 className="font-display text-base font-black leading-snug">
                  {tr(lang, 'Confirm Schedule Before Proceeding', 'آگے بڑھنے سے پہلے شیڈول کنفرم کریں')}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {tr(
                    lang,
                    'Please verify your travel days, timings, seats, and 2-Way / 1-Way trip selection:',
                    'براہِ کرم اپنے دن، اوقات، سیٹیں اور آنا جانا / یک طرفہ انتخاب چیک کر لیں:'
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E5DEC9] dark:border-zinc-800 bg-ds-surface-alt dark:bg-zinc-900/80 divide-y divide-[#ECE6D6] dark:divide-zinc-800 text-xs">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Package & Days', 'پیکیج اور دن')}
                </span>
                <span className="font-extrabold text-end">
                  {selectedPackageDays} {tr(lang, 'Days', 'دن')} · {selectedDaysSummary}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Pick-up Time', 'پک اپ وقت')}
                </span>
                <span dir="ltr" className="font-mono font-black tabular-nums">
                  {formatTimeParts(pickupParts)}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Trip Type', 'سفر کی نوعیت')}
                </span>
                <span className="font-extrabold text-[#9A6E08] dark:text-[#F5D061]">
                  {returnJourney
                    ? tr(lang, `2-Way · Return ${formatTimeParts(dropoffParts)}`, `آنا جانا (2-Way) · واپسی ${formatTimeParts(dropoffParts)}`)
                    : tr(lang, '1-Way Only (No Return)', 'صرف یک طرفہ (1-Way)')}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Seats', 'سیٹیں')}
                </span>
                <span className="font-extrabold tabular-nums">
                  {Math.max(1, passengersCount)} {tr(lang, passengersCount > 1 ? 'Seats' : 'Seat', 'سیٹ')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setScheduleObjectionModalOpen(false)}
                className="pr-no-3d min-h-[46px] px-3 py-2.5 rounded-xl border border-[#D4CBB4] dark:border-zinc-700 bg-white dark:bg-zinc-900 font-extrabold text-xs sm:text-sm text-[#0D0D10] dark:text-white cursor-pointer"
              >
                {tr(lang, 'Edit Schedule', 'تبدیل کریں')}
              </button>
              <button
                type="button"
                onClick={handleConfirmObjectionAndProceed}
                className="pr-no-3d pr-no-recolor min-h-[46px] px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] font-black text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.8] shrink-0" />
                <span>
                  {pendingActionAfterObjection === 'routes'
                    ? tr(lang, 'View Shared Routes', 'روٹس دیکھیں')
                    : tr(lang, 'Yes, Continue', 'جی ہاں، آگے بڑھیں')}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PINNED SINGLE-TAP BOTTOM ACTION BAR */}
      <div className="fixed bottom-0 left-0 right-0 md:left-64 z-30 bg-white/96 dark:bg-ds-obsidian/96 border-t border-ds-border dark:border-zinc-800 px-3.5 pt-2.5 pb-[max(0.8rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToDropoff}
            className="pr-no-3d min-h-[46px] px-4 py-2.5 rounded-xl border border-ds-border-strong dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-ds-surface-alt text-[#0D0D10] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <ChevronLeft className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            <span>{tr(lang, 'Back', 'واپس')}</span>
          </button>

          <button
            type="button"
            onClick={handlePrimaryNext}
            className="pr-no-3d pr-no-recolor flex-1 min-h-[46px] px-4 py-2.5 rounded-xl font-extrabold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] border border-[#C69218]/60 shadow-[0_6px_18px_rgba(212,160,23,0.34)]"
          >
            <span>{tr(lang, 'Choose Vehicle & Fare', 'گاڑی اور کرایہ دیکھیں')}</span>
            <ArrowRight className={`w-4 h-4 stroke-[2.5] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );
};
