import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  CarFront,
  Check,
  ChevronLeft,
  Clock,
  Fuel,
  Minus,
  Plus,
  Route,
  Users,
} from 'lucide-react';
import { tr, trDay } from '../i18n/translations';
import type { Language } from '../types';

export type ScheduleWizardSubStep = 'time' | 'calendar' | 'days';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const PICKUP_QUICK_PRESETS: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '7:00 AM', hour: 7, minute: 0, ampm: 'AM' },
  { label: '8:00 AM', hour: 8, minute: 0, ampm: 'AM' },
  { label: '9:00 AM', hour: 9, minute: 0, ampm: 'AM' },
  { label: '10:00 AM', hour: 10, minute: 0, ampm: 'AM' },
];

const RETURN_QUICK_PRESETS: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [
  { label: '4:00 PM', hour: 4, minute: 0, ampm: 'PM' },
  { label: '5:00 PM', hour: 5, minute: 0, ampm: 'PM' },
  { label: '6:00 PM', hour: 6, minute: 0, ampm: 'PM' },
  { label: '7:00 PM', hour: 7, minute: 0, ampm: 'PM' },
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
  durationMin,
  serviceType,
  onChangeServiceType,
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
  // Fast 1-tap Round Watch state — smart defaults already pre-selected & ready!
  const [activeSlot, setActiveSlot] = useState<'pickup' | 'dropoff'>('pickup');
  const [dialMode, setDialMode] = useState<'hour' | 'minute'>('hour');
  const dialRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  const pickupParts = useMemo(() => parseTimeString(pickupTime || '09:00 AM', 9, 0, 'AM'), [pickupTime]);
  const dropoffParts = useMemo(() => parseTimeString(dropoffTime || '06:00 PM', 6, 0, 'PM'), [dropoffTime]);

  const activeParts = returnJourney && activeSlot === 'dropoff' ? dropoffParts : pickupParts;

  const todayIso = useMemo(() => {
    const now = new Date();
    return formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  }, []);

  const commitActiveParts = (next: { hour: number; minute: number; ampm: 'AM' | 'PM' }) => {
    const formatted = formatTimeParts(next);
    if (returnJourney && activeSlot === 'dropoff') {
      onChangeDropoffTime(formatted);
    } else {
      onChangePickupTime(formatted);
    }
  };

  // Round Analog Watch Geometry
  const dialHours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const dialMinutes = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

  const selectionDeg =
    dialMode === 'hour'
      ? (activeParts.hour === 12 ? 0 : activeParts.hour) * 30
      : activeParts.minute * 6;

  // Tapping an hour snaps cleanly to :00 without forcing extra minute taps!
  // Users can still tap the :MM pill anytime if they want exact minutes.
  const updateClockFromClientXY = (clientX: number, clientY: number) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;

    if (dialMode === 'hour') {
      const idx = Math.round(deg / 30) % 12;
      const nextHour = idx === 0 ? 12 : idx;
      commitActiveParts({ ...activeParts, hour: nextHour, minute: 0 });
    } else {
      const snappedMin = ((Math.round(deg / 30) * 5) % 60 + 60) % 60;
      commitActiveParts({ ...activeParts, minute: snappedMin });
    }
  };

  // Calendar step removed per user request — 2 clean fast steps only (time -> days)
  const effectiveSubStep: 'time' | 'days' = subStep === 'time' ? 'time' : 'days';

  const handleBack = () => {
    if (effectiveSubStep === 'time') {
      onBackToDropoff();
    } else {
      onChangeSubStep('time');
    }
  };

  const handlePrimaryNext = () => {
    if (effectiveSubStep === 'time') {
      if (!pickupTime) onChangePickupTime(formatTimeParts(pickupParts));
      if (returnJourney && !dropoffTime) onChangeDropoffTime(formatTimeParts(dropoffParts));
      if (!startDate) onChangeStartDate(todayIso);
      onChangeSubStep('days');
      return;
    }
    if (!startDate) onChangeStartDate(todayIso);
    if (passengersCount < 1) onChangePassengersCount(1);
    onProceedToVehicles();
  };

  const primaryCtaLabel =
    effectiveSubStep === 'time'
      ? tr(lang, 'Confirm Time', 'وقت کنفرم کریں')
      : tr(lang, 'Choose Vehicle & Fare', 'گاڑی اور کرایہ دیکھیں');

  const stepIndex = effectiveSubStep === 'time' ? 1 : 2;

  const packagePresets = [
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
      subtitle: tr(lang, 'All 7 Days', 'پورا ہفتہ'),
      list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
  ];

  const activePresets =
    returnJourney && activeSlot === 'dropoff' ? RETURN_QUICK_PRESETS : PICKUP_QUICK_PRESETS;

  return (
    <div className="w-full max-w-lg mx-auto min-h-[calc(100dvh-7.5rem)] flex flex-col justify-between bg-white dark:bg-ds-obsidian text-[#0D0D10] dark:text-white px-3.5 sm:px-5 pt-2 pb-36 md:pb-24">
      {/* Subtle 2-Segment Step Progress Bar (Fast 5–6 Click Flow) */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1.5">
          {[1, 2].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full transition-all ${
                n <= stepIndex
                  ? 'bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216]'
                  : 'bg-zinc-200 dark:bg-zinc-800'
              }`}
            />
          ))}
        </div>

        {/* =================================================================== */}
        {/* SUB-STEP 1: 1-TAP SMART TIME & ROUND WATCH (ZERO MINUTE CLUTTER)    */}
        {/* =================================================================== */}
        {effectiveSubStep === 'time' && (
          <div className="space-y-2.5">
            {/* Compact Boxed Header */}
            <div className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-[#FAF9F5] dark:bg-zinc-900/75 px-3 py-2 flex items-center justify-between gap-2.5 shadow-2xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg border border-[#DFB44B]/50 bg-white dark:bg-zinc-950 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64]" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-[15px] sm:text-base font-extrabold tracking-tight leading-tight">
                    {tr(lang, 'Select Ride Time', 'رائیڈ کا وقت منتخب کریں')}
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {distanceKm.toFixed(1)} km · ~{durationMin} {tr(lang, 'min', 'منٹ')} · {pickupLabel.split(',')[0]} → {dropoffLabel.split(',')[0]}
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                {tr(lang, 'Ready ✓', 'تیار ✓')}
              </span>
            </div>

            {/* Compact 2-Way / 1-Way Segmented Switch (Pre-selected!) */}
            <div className="grid grid-cols-2 p-1 rounded-xl border bg-[#F2F3F5] dark:bg-zinc-900 border-zinc-200/80 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => onChangeReturnJourney(true)}
                className={`pr-no-3d min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] dark:bg-gradient-to-r dark:from-[#F3D37A] dark:to-[#C7931E] dark:text-[#0D0D10] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(lang, '2-Way (Return)', 'دو طرفہ (2-Way)')}</span>
                {returnJourney && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeReturnJourney(false);
                  setActiveSlot('pickup');
                }}
                className={`pr-no-3d min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  !returnJourney
                    ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] dark:bg-gradient-to-r dark:from-[#F3D37A] dark:to-[#C7931E] dark:text-[#0D0D10] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10]'
                }`}
              >
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(lang, '1-Way Trip', 'یک طرفہ (1-Way)')}</span>
                {!returnJourney && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>

            {/* Pickup & Return Time Cards */}
            <div className={`grid gap-2 ${returnJourney ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={() => {
                  setActiveSlot('pickup');
                  setDialMode('hour');
                }}
                className={`pr-no-3d rounded-xl px-3 py-2 border-2 text-start transition-all cursor-pointer ${
                  activeSlot === 'pickup'
                    ? 'border-[#0D0D10] dark:border-[#DFB44B] bg-[#FFFBEB] dark:bg-zinc-900 shadow-xs'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Pickup Time', 'پِک اپ وقت')}
                  </span>
                  <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">✓</span>
                </div>
                <span className="block font-mono text-base sm:text-lg font-black tabular-nums mt-0.5">
                  {formatTimeParts(pickupParts)}
                </span>
              </button>

              {returnJourney && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlot('dropoff');
                    setDialMode('hour');
                  }}
                  className={`pr-no-3d rounded-xl px-3 py-2 border-2 text-start transition-all cursor-pointer ${
                    activeSlot === 'dropoff'
                      ? 'border-[#0D0D10] dark:border-[#DFB44B] bg-[#FFFBEB] dark:bg-zinc-900 shadow-xs'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      {tr(lang, 'Return Time', 'واپسی کا وقت')}
                    </span>
                    <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">✓</span>
                  </div>
                  <span className="block font-mono text-base sm:text-lg font-black tabular-nums mt-0.5">
                    {formatTimeParts(dropoffParts)}
                  </span>
                </button>
              )}
            </div>

            {/* 1-Tap Quick Commute Time Presets */}
            <div className="grid grid-cols-4 gap-1.5">
              {activePresets.map((preset) => {
                const isSelected =
                  activeParts.hour === preset.hour &&
                  activeParts.minute === preset.minute &&
                  activeParts.ampm === preset.ampm;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      commitActiveParts({
                        hour: preset.hour,
                        minute: preset.minute,
                        ampm: preset.ampm,
                      });
                      setDialMode('hour');
                      if (returnJourney && activeSlot === 'pickup') {
                        setActiveSlot('dropoff');
                      }
                    }}
                    className={`pr-no-3d py-1.5 px-1.5 rounded-xl text-[11px] font-mono font-extrabold border transition-all cursor-pointer tabular-nums ${
                      isSelected
                        ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-[#0D0D10] dark:bg-[#DFB44B] dark:text-[#0D0D10] dark:border-[#DFB44B] shadow-2xs'
                        : 'bg-[#FAF9F5] dark:bg-zinc-900/80 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#DFB44B]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Compact Digital Hour : Minute + AM / PM Selector */}
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div dir="ltr" className="flex items-center gap-1 font-mono tabular-nums">
                <button
                  type="button"
                  onClick={() => setDialMode('hour')}
                  className={`pr-no-3d px-2.5 py-1 rounded-xl text-lg font-black border-2 transition-colors cursor-pointer ${
                    dialMode === 'hour'
                      ? 'bg-[#0D0D10] text-[#F1CA64] border-[#0D0D10] dark:bg-[#DFB44B] dark:text-[#0D0D10] dark:border-[#DFB44B]'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-transparent'
                  }`}
                >
                  {String(activeParts.hour).padStart(2, '0')}
                </button>
                <span className="text-lg font-black text-zinc-400">:</span>
                <button
                  type="button"
                  onClick={() => setDialMode('minute')}
                  className={`pr-no-3d px-2.5 py-1 rounded-xl text-lg font-black border-2 transition-colors cursor-pointer ${
                    dialMode === 'minute'
                      ? 'bg-[#0D0D10] text-[#F1CA64] border-[#0D0D10] dark:bg-[#DFB44B] dark:text-[#0D0D10] dark:border-[#DFB44B]'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-transparent'
                  }`}
                >
                  {String(activeParts.minute).padStart(2, '0')}
                </button>
              </div>

              <div className="inline-flex p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                {(['AM', 'PM'] as const).map((period) => {
                  const active = activeParts.ampm === period;
                  return (
                    <button
                      key={period}
                      type="button"
                      onClick={() => commitActiveParts({ ...activeParts, ampm: period })}
                      className={`pr-no-3d px-3 py-1 rounded-lg font-mono text-xs font-black transition-colors cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] shadow-xs'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-[#0D0D10]'
                      }`}
                    >
                      {period}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ROUND ANALOG WATCH DIAL — SINGLE-TAP HOUR SETS :00 AUTOMATICALLY */}
            <div className="w-full flex flex-col items-center justify-center pt-0.5 pb-1">
              <div
                ref={dialRef}
                dir="ltr"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  draggingRef.current = true;
                  updateClockFromClientXY(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!draggingRef.current) return;
                  updateClockFromClientXY(e.clientX, e.clientY);
                }}
                onPointerUp={(e) => {
                  if (!draggingRef.current) return;
                  draggingRef.current = false;
                  updateClockFromClientXY(e.clientX, e.clientY);
                }}
                onPointerCancel={() => {
                  draggingRef.current = false;
                }}
                className="relative w-[min(58vw,206px)] h-[min(58vw,206px)] rounded-full bg-[#FAF9F5] dark:bg-[#14161D] border-[2.5px] border-[#E4D5B3] dark:border-zinc-700 shadow-[inset_0_2px_10px_rgba(0,0,0,0.05),0_8px_22px_rgba(0,0,0,0.08)] select-none touch-none cursor-pointer flex items-center justify-center"
              >
                <div className="absolute inset-2 rounded-full border border-zinc-200/70 dark:border-zinc-800 pointer-events-none" />

                {Array.from({ length: 60 }).map((_, idx) => {
                  const isMajor = idx % 5 === 0;
                  return (
                    <span
                      key={idx}
                      style={{ transform: `rotate(${idx * 6}deg)` }}
                      className="absolute inset-0 pointer-events-none flex justify-center"
                    >
                      <span
                        className={`mt-1 rounded-full ${
                          isMajor
                            ? 'w-0.5 h-1.5 bg-zinc-400 dark:bg-zinc-500'
                            : 'w-px h-1 bg-zinc-300/80 dark:bg-zinc-700'
                        }`}
                      />
                    </span>
                  );
                })}

                <div
                  style={{ transform: `rotate(${selectionDeg}deg)` }}
                  className="absolute inset-0 pointer-events-none transition-transform duration-150 ease-out flex items-start justify-center"
                >
                  <div className="mt-[12px] w-8 h-8 rounded-full bg-gradient-to-br from-[#F6DC8A] via-[#DFB03C] to-[#B78216] shadow-[0_3px_10px_rgba(212,160,23,0.45)]" />
                  <div className="absolute top-[38px] bottom-1/2 w-[2.5px] rounded-full bg-[#0D0D10] dark:bg-[#F1CA64]" />
                </div>

                <div className="relative z-20 w-3 h-3 rounded-full bg-[#0D0D10] dark:bg-[#F1CA64] ring-4 ring-[#DFB03C]/35 pointer-events-none" />

                {(dialMode === 'hour' ? dialHours : dialMinutes).map((num, idx) => {
                  const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
                  const radiusPct = 36.5;
                  const leftPct = 50 + radiusPct * Math.cos(angleRad);
                  const topPct = 50 + radiusPct * Math.sin(angleRad);
                  const isSelected =
                    dialMode === 'hour'
                      ? activeParts.hour === num
                      : activeParts.minute === num;

                  return (
                    <button
                      key={`${dialMode}-${num}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dialMode === 'hour') {
                          commitActiveParts({ ...activeParts, hour: num, minute: 0 });
                        } else {
                          commitActiveParts({ ...activeParts, minute: num });
                          setDialMode('hour');
                        }
                      }}
                      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                      className={`pr-no-3d absolute -translate-x-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full font-mono text-xs sm:text-sm font-extrabold tabular-nums flex items-center justify-center transition-colors ${
                        isSelected
                          ? 'text-[#0D0D10] scale-110'
                          : 'text-[#18181B] dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10'
                      }`}
                    >
                      {dialMode === 'minute' ? String(num).padStart(2, '0') : num}
                    </button>
                  );
                })}
              </div>

              <p className="mt-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 text-center">
                {dialMode === 'hour'
                  ? tr(
                      lang,
                      'Tap any hour (auto-sets :00) or tap :00 above for exact minutes',
                      'کسی بھی گھنٹے پر ٹیپ کریں (:00 خود لگ جائے گا) یا منٹ کے لیے اوپر :00 دبائیں'
                    )
                  : tr(
                      lang,
                      `Tap dial for minutes (${formatTimeParts(activeParts)})`,
                      `منٹ سیٹ کرنے کے لیے گھڑی پر ٹیپ کریں (${formatTimeParts(activeParts)})`
                    )}
              </p>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* SUB-STEP 2: COMPACT SERVICE TYPE, PACKAGE & SEATS (1-SCREEN FIT)    */}
        {/* =================================================================== */}
        {effectiveSubStep === 'days' && (
          <div className="space-y-3.5">
            {/* Compact Header */}
            <div className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-[#FAF9F5] dark:bg-zinc-900/75 px-3 py-2.5 flex items-center gap-2.5 shadow-2xs">
              <span className="w-8 h-8 rounded-lg border border-[#DFB44B]/50 bg-white dark:bg-zinc-950 flex items-center justify-center shrink-0">
                <CalendarDays className="w-4 h-4 text-[#9A6E08] dark:text-[#F1CA64]" />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-[15px] sm:text-base font-extrabold tracking-tight leading-tight">
                  {tr(lang, 'Ride Type, Package & Seats', 'سروس کی قسم، پیکیج اور سیٹیں')}
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {pickupTime || '09:00 AM'}
                  {returnJourney ? ` ↔ ${dropoffTime || '06:00 PM'}` : ''} · {selectedPackageDays} {tr(lang, 'Days', 'دن')}
                </p>
              </div>
            </div>

            {/* Service Type Selector: Ride Sharing | Fuel Sharing | Pick & Drop */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 px-0.5">
                {tr(lang, 'Select Ride Service', 'سروس منتخب کریں')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'pick_and_drop',
                      label: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'),
                      sub: tr(lang, 'Dedicated', 'مکمل گاڑی'),
                      Icon: CarFront,
                    },
                    {
                      id: 'ride_sharing',
                      label: tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ'),
                      sub: tr(lang, 'Per Seat', 'فی سیٹ'),
                      Icon: Users,
                    },
                    {
                      id: 'fuel_sharing',
                      label: tr(lang, 'Fuel Sharing', 'فیول شیئرنگ'),
                      sub: tr(lang, 'Split Fuel', 'فیول تقسیم'),
                      Icon: Fuel,
                    },
                  ] as const
                ).map(({ id, label, sub, Icon }) => {
                  const active = serviceType === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChangeServiceType(id)}
                      className={`pr-no-3d py-2.5 px-2 rounded-2xl border-2 flex flex-col items-center justify-center text-center gap-1 transition-all cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#0D0D10] border-[#0D0D10] text-white dark:border-[#FFD000] shadow-sm'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-[#0D0D10] dark:text-zinc-200 hover:border-[#DFB44B]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-[#FFD000]' : 'text-[#9A6E08] dark:text-[#F1CA64]'}`} />
                      <span className="text-[11px] font-extrabold leading-tight">{label}</span>
                      <span className={`text-[9.5px] font-semibold ${active ? 'text-zinc-300' : 'text-zinc-500 dark:text-zinc-400'}`}>
                        {sub}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Monthly Package Presets (Compact 3-Column Row) */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 px-0.5">
                {tr(lang, 'Monthly Package', 'ماہانہ پیکیج')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {packagePresets.map((p) => {
                  const active = selectedPackageDays === p.days;
                  return (
                    <button
                      key={p.days}
                      type="button"
                      onClick={() => onSelectPackagePreset(p.days, p.list)}
                      className={`pr-no-3d px-2.5 py-2.5 rounded-2xl border-2 text-center transition-all cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#0D0D10] border-[#0D0D10] text-white dark:border-[#FFD000] shadow-sm'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-[#0D0D10] dark:text-white hover:border-zinc-400'
                      }`}
                    >
                      <span className={`block font-display text-sm font-extrabold ${active ? 'text-[#FFD000]' : ''}`}>
                        {p.title}
                      </span>
                      <span className={`block text-[10px] mt-0.5 ${active ? 'text-zinc-300' : 'text-zinc-500 dark:text-zinc-400'}`}>
                        {p.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Customize Exact Weekdays */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Travel Days', 'سفر کے دن')}
                </span>
                <span className="text-[11px] font-bold text-[#9A6E08] dark:text-[#FFD000]">
                  {travelDays.length}/7 {tr(lang, 'selected', 'منتخب')}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEK_DAYS.map((day) => {
                  const active = travelDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => onToggleTravelDay(day)}
                      className={`pr-no-3d min-h-[40px] rounded-xl text-[11px] font-extrabold border-2 flex items-center justify-center transition-all cursor-pointer ${
                        active
                          ? 'pr-no-recolor bg-[#FFD000] border-[#D4A017] text-[#0D0D10] shadow-2xs'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {lang === 'ur' ? trDay(lang, day).slice(0, 3) : day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Seats Stepper + Matching Routes Button */}
            <div className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-[#FAF9F5] dark:bg-zinc-900/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div>
                    <span className="block text-xs font-extrabold leading-tight">
                      {tr(lang, 'Seats Needed', 'درکار سیٹیں')}
                    </span>
                    <span className="block text-[10.5px] text-zinc-500 dark:text-zinc-400">
                      {passengersCount >= 3
                        ? tr(lang, '5% multi-seat discount active', '5% رعایت لاگو ہے')
                        : tr(lang, '3+ seats get 5% off', '3+ سیٹوں پر 5% رعایت')}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onChangePassengersCount(Math.max(1, passengersCount - 1))}
                    className="pr-no-3d w-9 h-9 rounded-full border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 flex items-center justify-center cursor-pointer"
                    aria-label="Decrease seats"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-mono font-black text-base w-6 text-center tabular-nums">
                    {Math.max(1, passengersCount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangePassengersCount(Math.min(28, passengersCount + 1))}
                    className="pr-no-3d pr-no-recolor w-9 h-9 rounded-full bg-[#0D0D10] text-white dark:bg-[#FFD000] dark:text-[#0D0D10] flex items-center justify-center cursor-pointer"
                    aria-label="Increase seats"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {onCheckMatchingRoutes && (
                <button
                  type="button"
                  disabled={checkingMatchingRoutes}
                  onClick={onCheckMatchingRoutes}
                  className="pr-no-3d w-full py-2 px-3 rounded-xl border border-[#D4A017]/50 bg-[#FFFBEB] dark:bg-zinc-950 text-[#7A5700] dark:text-[#FFD000] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Route className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {checkingMatchingRoutes
                      ? tr(lang, 'Checking matching routes...', 'میچنگ روٹس چیک ہو رہے ہیں...')
                      : matchingRoutesCount && matchingRoutesCount > 0
                      ? tr(lang, `View ${matchingRoutesCount} Matching Shared Routes`, `${matchingRoutesCount} میچنگ روٹس دیکھیں`)
                      : tr(lang, 'Check Matching Captain Routes', 'میچنگ کیپٹن روٹس چیک کریں')}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* CONSISTENT PINNED BOTTOM BAR */}
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-ds-obsidian/95 backdrop-blur-md border-t border-zinc-200/80 dark:border-zinc-800 px-3.5 py-2.5">
        <div className="max-w-lg mx-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleBack}
            className="pr-no-3d min-h-[46px] px-4 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-900 hover:bg-zinc-100 text-[#0D0D10] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <ChevronLeft className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            <span>{tr(lang, 'Back', 'واپس')}</span>
          </button>

          <button
            type="button"
            onClick={handlePrimaryNext}
            className="pr-no-3d pr-no-recolor flex-1 min-h-[46px] px-4 py-2.5 rounded-xl font-extrabold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] shadow-[0_6px_18px_rgba(212,160,23,0.34)]"
          >
            <span>{primaryCtaLabel}</span>
            <ArrowRight className={`w-4 h-4 stroke-[2.5] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );
};
