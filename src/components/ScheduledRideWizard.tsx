import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Check,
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
import { RoundClockTimeModal } from './RoundClockTimeModal';

export type ScheduleWizardSubStep =
  | 'days'
  | 'pickup_time'
  | 'dropoff_time'
  | 'trip_type'
  | 'time'
  | 'calendar';

type NormalizedSubStep = 'days' | 'pickup_time' | 'dropoff_time' | 'trip_type';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const PICKUP_QUICK_TIMES: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '7:00 AM', hour: 7, minute: 0, ampm: 'AM' },
  { label: '7:30 AM', hour: 7, minute: 30, ampm: 'AM' },
  { label: '8:00 AM', hour: 8, minute: 0, ampm: 'AM' },
  { label: '8:30 AM', hour: 8, minute: 30, ampm: 'AM' },
  { label: '9:00 AM', hour: 9, minute: 0, ampm: 'AM' },
  { label: '9:30 AM', hour: 9, minute: 30, ampm: 'AM' },
  { label: '10:00 AM', hour: 10, minute: 0, ampm: 'AM' },
  { label: '11:00 AM', hour: 11, minute: 0, ampm: 'AM' },
  { label: '12:00 PM', hour: 12, minute: 0, ampm: 'PM' },
];

const RETURN_QUICK_TIMES: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '1:30 PM', hour: 1, minute: 30, ampm: 'PM' },
  { label: '2:00 PM', hour: 2, minute: 0, ampm: 'PM' },
  { label: '3:00 PM', hour: 3, minute: 0, ampm: 'PM' },
  { label: '4:00 PM', hour: 4, minute: 0, ampm: 'PM' },
  { label: '5:00 PM', hour: 5, minute: 0, ampm: 'PM' },
  { label: '5:30 PM', hour: 5, minute: 30, ampm: 'PM' },
  { label: '6:00 PM', hour: 6, minute: 0, ampm: 'PM' },
  { label: '6:30 PM', hour: 6, minute: 30, ampm: 'PM' },
  { label: '7:00 PM', hour: 7, minute: 0, ampm: 'PM' },
];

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
  subStep,
  onChangeSubStep,
  pickupLabel,
  dropoffLabel,
  distanceKm,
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
  const [customDaysOpen, setCustomDaysOpen] = useState(false);
  const [clockModalTarget, setClockModalTarget] = useState<'pickup' | 'dropoff' | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  const activeStep: NormalizedSubStep =
    subStep === 'pickup_time' || subStep === 'dropoff_time' || subStep === 'trip_type'
      ? subStep
      : 'days';

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const cancelAutoAdvance = () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  };

  const scheduleAutoAdvance = (fn: () => void, delayMs = 170) => {
    cancelAutoAdvance();
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      fn();
    }, delayMs);
  };

  const pickupParts = useMemo(
    () => parseTimeString(pickupTime || '09:00 AM', 9, 0, 'AM'),
    [pickupTime]
  );
  const dropoffParts = useMemo(
    () => parseTimeString(dropoffTime || '06:00 PM', 6, 0, 'PM'),
    [dropoffTime]
  );

  const ensureScheduleDefaults = () => {
    if (!startDate) {
      const now = new Date();
      onChangeStartDate(
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')}`
      );
    }
    if (passengersCount < 1) onChangePassengersCount(1);
    if (!pickupTime) onChangePickupTime(formatTimeParts(pickupParts));
    if (!dropoffTime) onChangeDropoffTime(formatTimeParts(dropoffParts));
  };

  const packagePresets = useMemo(
    () => [
      {
        days: 22,
        title: tr(lang, '22 Days', '22 دن'),
        subtitle: tr(lang, 'Mon – Fri', 'پیر تا جمعہ'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      },
      {
        days: 26,
        title: tr(lang, '26 Days', '26 دن'),
        subtitle: tr(lang, 'Mon – Sat', 'پیر تا ہفتہ'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      },
      {
        days: 30,
        title: tr(lang, '30 Days', '30 دن'),
        subtitle: tr(lang, 'All 7 Days', 'روزانہ (پورا مہینہ)'),
        list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      },
    ],
    [lang]
  );

  const selectedDaysLabel = useMemo(() => {
    const sorted = WEEK_DAYS.filter((d) => travelDays.includes(d));
    if (sorted.length === 5 && sorted.join(',') === 'Mon,Tue,Wed,Thu,Fri') {
      return tr(lang, 'Mon–Fri', 'پیر تا جمعہ');
    }
    if (sorted.length === 6 && sorted.join(',') === 'Mon,Tue,Wed,Thu,Fri,Sat') {
      return tr(lang, 'Mon–Sat', 'پیر تا ہفتہ');
    }
    if (sorted.length === 7) {
      return tr(lang, 'Daily', 'روزانہ');
    }
    if (sorted.length === 0) {
      return tr(lang, 'Pick days', 'دن چنیں');
    }
    return sorted.map((d) => trDay(lang, d)).join(', ');
  }, [travelDays, lang]);

  const stepsMeta: Array<{ id: NormalizedSubStep; label: string }> = [
    { id: 'days', label: tr(lang, 'Days', 'دن') },
    { id: 'pickup_time', label: tr(lang, 'Pick-up', 'پک اپ') },
    { id: 'dropoff_time', label: tr(lang, 'Return', 'واپسی') },
    { id: 'trip_type', label: tr(lang, 'Trip', 'سفر') },
  ];
  const activeIndex = stepsMeta.findIndex((s) => s.id === activeStep);

  const handleBackStep = () => {
    cancelAutoAdvance();
    if (activeStep === 'days') {
      onBackToDropoff();
    } else if (activeStep === 'pickup_time') {
      onChangeSubStep('days');
    } else if (activeStep === 'dropoff_time') {
      onChangeSubStep('pickup_time');
    } else {
      onChangeSubStep('dropoff_time');
    }
  };

  const handleNextStep = () => {
    cancelAutoAdvance();
    ensureScheduleDefaults();
    if (activeStep === 'days') {
      if (travelDays.length === 0) {
        onSelectPackagePreset(22, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
      }
      onChangeSubStep('pickup_time');
    } else if (activeStep === 'pickup_time') {
      onChangeSubStep('dropoff_time');
    } else if (activeStep === 'dropoff_time') {
      onChangeSubStep('trip_type');
    } else {
      onProceedToVehicles();
    }
  };

  return (
    <div className="w-full min-h-[100dvh] bg-[var(--ds-bg)] dark:bg-ds-obsidian text-[#0D0D10] dark:text-white">
      <div
        className={`w-full max-w-xl mx-auto flex flex-col px-3.5 sm:px-5 pb-32 md:pb-28 space-y-4 ${
          hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-5'
        }`}
      >
        {/* COMPACT ROUTE LINE + CLEAN 4-STEP PROGRESS */}
        <div className="rounded-2xl border border-ds-border dark:border-zinc-700/90 bg-white dark:bg-[#14151B] px-3.5 py-3 space-y-2.5 shadow-[0_3px_12px_rgba(13,13,16,0.045)]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-[15px] font-black truncate">
                {pickupLabel} → {dropoffLabel}
              </p>
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                {distanceKm.toFixed(1)} km · {selectedDaysLabel} · {formatTimeParts(pickupParts)}
              </p>
            </div>
            {onCheckMatchingRoutes && (
              <button
                type="button"
                disabled={checkingMatchingRoutes}
                onClick={onCheckMatchingRoutes}
                className="pr-no-3d px-2.5 py-1.5 rounded-xl border border-[#E5CF8B] bg-[#FFF9E6] dark:bg-zinc-900 text-[#7A5700] dark:text-[#F5D680] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Route className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {matchingRoutesCount && matchingRoutesCount > 0
                    ? tr(lang, `${matchingRoutesCount} Routes`, `${matchingRoutesCount} روٹس`)
                    : tr(lang, 'Routes', 'روٹس')}
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {stepsMeta.map((step, idx) => {
              const isCurrent = idx === activeIndex;
              const isDone = idx < activeIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    cancelAutoAdvance();
                    onChangeSubStep(step.id);
                  }}
                  className={`pr-no-3d py-1.5 px-1 rounded-xl text-[11px] font-extrabold text-center transition-all cursor-pointer border ${
                    isCurrent
                      ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                      : isDone
                      ? 'bg-[#E7F8F0] dark:bg-emerald-950/50 border-[#0B9F6E]/35 text-[#087F5B] dark:text-emerald-300'
                      : 'bg-ds-surface-alt dark:bg-zinc-900 border-transparent text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {isDone ? `✓ ${step.label}` : step.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* STEP 1 OF SCHEDULE: TRAVEL DAYS */}
        {activeStep === 'days' && (
          <div className="rounded-3xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-4 sm:p-5 space-y-4 shadow-[0_4px_16px_rgba(13,13,16,0.05)]">
            <div className="flex items-center gap-2.5">
              <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-display text-base sm:text-lg font-black leading-tight">
                  {tr(lang, 'Select Travel Days', 'سفر کے دن منتخب کریں')}
                </h2>
                <p className="text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Tap a plan to go to Pick-up Time', 'پیکیج چنتے ہی پک اپ ٹائم کھل جائے گا')}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {packagePresets.map((p) => {
                const active = selectedPackageDays === p.days && travelDays.length === p.list.length;
                return (
                  <button
                    key={p.days}
                    type="button"
                    onClick={() => {
                      ensureScheduleDefaults();
                      onSelectPackagePreset(p.days, p.list);
                      scheduleAutoAdvance(() => onChangeSubStep('pickup_time'));
                    }}
                    className={`pr-no-3d w-full min-h-[58px] px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-start transition-all cursor-pointer active:scale-[0.985] ${
                      active
                        ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-white shadow-md'
                        : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 hover:border-[#DBA92F]'
                    }`}
                  >
                    <div>
                      <span className="block font-display text-[15px] font-black">{p.title}</span>
                      <span
                        className={`block text-xs font-semibold ${
                          active ? 'text-[#F5D680]' : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {p.subtitle}
                      </span>
                    </div>
                    <ArrowRight
                      className={`w-4.5 h-4.5 shrink-0 ${
                        active ? 'text-[#F5D680]' : 'text-zinc-400'
                      } ${lang === 'ur' ? 'rotate-180' : ''}`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setCustomDaysOpen((v) => !v)}
                className="text-xs font-extrabold text-[#9A6E08] dark:text-[#F5D680] hover:underline cursor-pointer"
              >
                {customDaysOpen
                  ? tr(lang, 'Hide Custom Days', 'کسٹم دن چھپائیں')
                  : tr(lang, 'Choose Specific Days (Mon–Sun)', 'اپنی مرضی کے دن چنیں')}
              </button>

              {customDaysOpen && (
                <div className="mt-2.5 grid grid-cols-7 gap-1.5">
                  {WEEK_DAYS.map((day) => {
                    const active = travelDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => onToggleTravelDay(day)}
                        className={`pr-no-3d min-h-[42px] rounded-xl text-[11px] font-mono font-extrabold border transition-all cursor-pointer flex items-center justify-center ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                            : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {lang === 'ur' ? trDay(lang, day).slice(0, 3) : day}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 2 OF SCHEDULE: PICK-UP TIME */}
        {activeStep === 'pickup_time' && (
          <div className="rounded-3xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-4 sm:p-5 space-y-4 shadow-[0_4px_16px_rgba(13,13,16,0.05)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-black leading-tight">
                    {tr(lang, 'Pick-up Time', 'پک اپ کا وقت')}
                  </h2>
                  <p className="text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Tap time to set Return Time next', 'وقت چنتے ہی واپسی کا وقت کھل جائے گا')}
                  </p>
                </div>
              </div>

              <div
                dir="ltr"
                className="inline-flex p-0.5 rounded-xl bg-[#EAE4D3] dark:bg-zinc-950 border border-[#D4CBB4] dark:border-zinc-700 shrink-0"
              >
                {(['AM', 'PM'] as const).map((period) => {
                  const active = pickupParts.ampm === period;
                  return (
                    <button
                      key={`pu-${period}`}
                      type="button"
                      onClick={() => onChangePickupTime(formatTimeParts({ ...pickupParts, ampm: period }))}
                      className={`pr-no-3d px-2.5 py-1.5 rounded-lg font-mono text-xs font-black transition-colors cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680]'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {period}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick 1-Tap Pick-up Time Buttons */}
            <div dir="ltr" className="grid grid-cols-3 gap-2">
              {PICKUP_QUICK_TIMES.map((preset) => {
                const active =
                  pickupParts.hour === preset.hour &&
                  pickupParts.minute === preset.minute &&
                  pickupParts.ampm === preset.ampm;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      ensureScheduleDefaults();
                      onChangePickupTime(formatTimeParts(preset));
                      scheduleAutoAdvance(() => onChangeSubStep('dropoff_time'));
                    }}
                    className={`pr-no-3d min-h-[48px] px-2 py-2.5 rounded-xl border font-mono text-sm font-black tabular-nums transition-all cursor-pointer active:scale-95 ${
                      active
                        ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-sm'
                        : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-white hover:border-[#DBA92F]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setClockModalTarget('pickup')}
              className="pr-no-3d w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-dashed border-[#C89B22] bg-[#FFFDF7] dark:bg-zinc-900/70 text-xs font-extrabold text-[#8A6104] dark:text-[#F5D680] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {tr(
                  lang,
                  `Other Time (${formatTimeParts(pickupParts)})`,
                  `کوئی اور وقت منتخب کریں (${formatTimeParts(pickupParts)})`
                )}
              </span>
            </button>
          </div>
        )}

        {/* STEP 3 OF SCHEDULE: DROP-OFF / RETURN TIME */}
        {activeStep === 'dropoff_time' && (
          <div className="rounded-3xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-4 sm:p-5 space-y-4 shadow-[0_4px_16px_rgba(13,13,16,0.05)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-black leading-tight">
                    {tr(lang, 'Drop-off / Return Time', 'ڈراپ آف / واپسی کا وقت')}
                  </h2>
                  <p className="text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Tap time to choose 1-Way or 2-Way next', 'وقت چنتے ہی 1-Way / 2-Way کھل جائے گا')}
                  </p>
                </div>
              </div>

              <div
                dir="ltr"
                className="inline-flex p-0.5 rounded-xl bg-[#EAE4D3] dark:bg-zinc-950 border border-[#D4CBB4] dark:border-zinc-700 shrink-0"
              >
                {(['AM', 'PM'] as const).map((period) => {
                  const active = dropoffParts.ampm === period;
                  return (
                    <button
                      key={`ret-${period}`}
                      type="button"
                      onClick={() => onChangeDropoffTime(formatTimeParts({ ...dropoffParts, ampm: period }))}
                      className={`pr-no-3d px-2.5 py-1.5 rounded-lg font-mono text-xs font-black transition-colors cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680]'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {period}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick 1-Tap Return / Drop-off Time Buttons */}
            <div dir="ltr" className="grid grid-cols-3 gap-2">
              {RETURN_QUICK_TIMES.map((preset) => {
                const active =
                  dropoffParts.hour === preset.hour &&
                  dropoffParts.minute === preset.minute &&
                  dropoffParts.ampm === preset.ampm;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      ensureScheduleDefaults();
                      onChangeDropoffTime(formatTimeParts(preset));
                      scheduleAutoAdvance(() => onChangeSubStep('trip_type'));
                    }}
                    className={`pr-no-3d min-h-[48px] px-2 py-2.5 rounded-xl border font-mono text-sm font-black tabular-nums transition-all cursor-pointer active:scale-95 ${
                      active
                        ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-sm'
                        : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-white hover:border-[#DBA92F]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setClockModalTarget('dropoff')}
              className="pr-no-3d w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-dashed border-[#C89B22] bg-[#FFFDF7] dark:bg-zinc-900/70 text-xs font-extrabold text-[#8A6104] dark:text-[#F5D680] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {tr(
                  lang,
                  `Other Time (${formatTimeParts(dropoffParts)})`,
                  `کوئی اور وقت منتخب کریں (${formatTimeParts(dropoffParts)})`
                )}
              </span>
            </button>
          </div>
        )}

        {/* STEP 4 OF SCHEDULE: ONE-WAY / TWO-WAY + SEATS -> AUTO-OPENS VEHICLES */}
        {activeStep === 'trip_type' && (
          <div className="rounded-3xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] p-4 sm:p-5 space-y-4 shadow-[0_4px_16px_rgba(13,13,16,0.05)]">
            <div className="flex items-center gap-2.5">
              <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 flex items-center justify-center shrink-0">
                <ArrowLeftRight className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-display text-base sm:text-lg font-black leading-tight">
                  {tr(lang, 'One-Way or Two-Way', 'یک طرفہ یا دو طرفہ سفر')}
                </h2>
                <p className="text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Tap your choice to open vehicles', 'منتخب کرتے ہی گاڑیوں کی فہرست کھل جائے گی')}
                </p>
              </div>
            </div>

            {/* Compact Seats Row */}
            <div className="rounded-2xl border border-[#EAE2CF] dark:border-zinc-800 bg-ds-surface-alt dark:bg-zinc-900/75 px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64]" />
                <span className="text-xs font-extrabold">
                  {tr(lang, 'Seats Needed', 'کتنی سیٹیں چاہیے؟')}
                </span>
              </div>
              <div className="inline-flex items-center rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-white dark:bg-zinc-950 overflow-hidden">
                <button
                  type="button"
                  onClick={() => onChangePassengersCount(Math.max(1, passengersCount - 1))}
                  disabled={passengersCount <= 1}
                  className="pr-no-3d w-9 h-9 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  aria-label={tr(lang, 'Decrease seats', 'سیٹ کم کریں')}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-9 h-9 flex items-center justify-center border-x border-[#DDD5C1] dark:border-zinc-700 font-mono text-sm font-black tabular-nums">
                  {Math.max(1, passengersCount)}
                </span>
                <button
                  type="button"
                  onClick={() => onChangePassengersCount(Math.min(12, passengersCount + 1))}
                  disabled={passengersCount >= 12}
                  className="pr-no-3d w-9 h-9 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  aria-label={tr(lang, 'Increase seats', 'سیٹ بڑھائیں')}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Two Big 1-Tap Trip Cards */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  ensureScheduleDefaults();
                  onChangeReturnJourney(true);
                  scheduleAutoAdvance(onProceedToVehicles);
                }}
                className={`pr-no-3d w-full min-h-[64px] px-4 py-3.5 rounded-2xl border flex items-center justify-between gap-3 text-start transition-all cursor-pointer active:scale-[0.985] ${
                  returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-white shadow-md'
                    : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 hover:border-[#DBA92F]'
                }`}
              >
                <div>
                  <span className="block font-display text-base font-black">
                    {tr(lang, '2-Way (Pick-up & Return)', 'دو طرفہ (آنا جانا · 2-Way)')}
                  </span>
                  <span
                    dir="ltr"
                    className={`block font-mono text-xs font-bold mt-0.5 tabular-nums ${
                      returnJourney ? 'text-[#F5D680]' : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {formatTimeParts(pickupParts)} ↔ {formatTimeParts(dropoffParts)}
                  </span>
                </div>
                {returnJourney ? (
                  <Check className="w-5 h-5 text-[#F5D680] shrink-0" />
                ) : (
                  <ArrowRight className={`w-4.5 h-4.5 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  ensureScheduleDefaults();
                  onChangeReturnJourney(false);
                  scheduleAutoAdvance(onProceedToVehicles);
                }}
                className={`pr-no-3d w-full min-h-[64px] px-4 py-3.5 rounded-2xl border flex items-center justify-between gap-3 text-start transition-all cursor-pointer active:scale-[0.985] ${
                  !returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-white shadow-md'
                    : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 hover:border-[#DBA92F]'
                }`}
              >
                <div>
                  <span className="block font-display text-base font-black">
                    {tr(lang, '1-Way Only', 'یک طرفہ (صرف جانا · 1-Way)')}
                  </span>
                  <span
                    dir="ltr"
                    className={`block font-mono text-xs font-bold mt-0.5 tabular-nums ${
                      !returnJourney ? 'text-[#F5D680]' : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {formatTimeParts(pickupParts)}
                  </span>
                </div>
                {!returnJourney ? (
                  <Check className="w-5 h-5 text-[#F5D680] shrink-0" />
                ) : (
                  <ArrowRight className={`w-4.5 h-4.5 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* OPTIONAL ROUND CLOCK MODAL FOR CUSTOM TIMES (AUTO-ADVANCES ON CONFIRM) */}
      <RoundClockTimeModal
        open={clockModalTarget !== null}
        title={
          clockModalTarget === 'dropoff'
            ? tr(lang, 'Return Time', 'واپسی کا وقت')
            : tr(lang, 'Pick-up Time', 'پک اپ کا وقت')
        }
        value={clockModalTarget === 'dropoff' ? dropoffParts : pickupParts}
        lang={lang}
        onConfirm={(next) => {
          ensureScheduleDefaults();
          const target = clockModalTarget;
          if (target === 'dropoff') {
            onChangeDropoffTime(formatTimeParts(next));
            scheduleAutoAdvance(() => onChangeSubStep('trip_type'));
          } else {
            onChangePickupTime(formatTimeParts(next));
            scheduleAutoAdvance(() => onChangeSubStep('dropoff_time'));
          }
        }}
        onClose={() => setClockModalTarget(null)}
      />

      {/* PINNED BOTTOM ACTION BAR */}
      <div className="fixed bottom-0 left-0 right-0 md:left-64 z-30 bg-white/96 dark:bg-ds-obsidian/96 border-t border-ds-border dark:border-zinc-800 px-3.5 pt-2.5 pb-[max(0.8rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleBackStep}
            className="pr-no-3d min-h-[46px] px-4 py-2.5 rounded-xl border border-ds-border-strong dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-ds-surface-alt text-[#0D0D10] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <ChevronLeft className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            <span>{tr(lang, 'Back', 'واپس')}</span>
          </button>

          <button
            type="button"
            onClick={handleNextStep}
            className="pr-no-3d pr-no-recolor flex-1 min-h-[46px] px-4 py-2.5 rounded-xl font-extrabold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] border border-[#C69218]/60 shadow-[0_6px_18px_rgba(212,160,23,0.34)]"
          >
            <span>
              {activeStep === 'days'
                ? tr(lang, 'Next: Pick-up Time', 'اگلا: پک اپ وقت')
                : activeStep === 'pickup_time'
                ? tr(lang, 'Next: Return Time', 'اگلا: واپسی کا وقت')
                : activeStep === 'dropoff_time'
                ? tr(lang, 'Next: Trip Type', 'اگلا: سفر کی نوعیت')
                : tr(lang, 'Choose Vehicle & Fare', 'گاڑی اور کرایہ دیکھیں')}
            </span>
            <ArrowRight className={`w-4 h-4 stroke-[2.5] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );
};
