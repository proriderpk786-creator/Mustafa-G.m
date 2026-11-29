import React, { useEffect, useState } from 'react';
import { CalendarDays, Check, CheckCheck, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import type { Booking, Language, MonthlyAttendanceDay } from '../types';

export function resolvePackageTotalDays(booking: Booking): 22 | 26 {
  const pkg = String(booking.package_id || '').toLowerCase();
  if (pkg.includes('26')) return 26;
  return 22;
}

interface MonthlyAttendanceCalendarProps {
  booking: Booking;
  role: 'passenger' | 'partner' | 'admin';
  lang?: Language;
  onClose?: () => void;
}

export const MonthlyAttendanceCalendar: React.FC<MonthlyAttendanceCalendarProps> = ({
  booking,
  role,
  lang = 'en',
  onClose,
}) => {
  const { isDark: themeIsDark } = useTheme();
  const isDark = role === 'admin' ? false : themeIsDark;
  const toast = useToast();
  const { subscribeRideAttendance, toggleRideAttendanceDay } = useFirebase();
  const [days, setDays] = useState<MonthlyAttendanceDay[]>([]);
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [adminActionField, setAdminActionField] = useState<
    'adminVerified' | 'driverCompleted' | 'passengerConfirmed'
  >('adminVerified');

  const totalDays = resolvePackageTotalDays(booking);

  useEffect(() => {
    if (!booking?.id) return;
    const unsub = subscribeRideAttendance(booking.id, role, (nextDays) => {
      setDays(nextDays);
    });
    return () => unsub();
  }, [booking?.id, role, subscribeRideAttendance]);

  const dayMap = new Map<number, MonthlyAttendanceDay>();
  for (const item of days) {
    dayMap.set(Number(item.dayNumber), item);
  }

  const driverDoneCount = Array.from({ length: totalDays }, (_, idx) => idx + 1).filter(
    (n) => dayMap.get(n)?.driverCompleted
  ).length;
  const passengerDoneCount = Array.from({ length: totalDays }, (_, idx) => idx + 1).filter(
    (n) => dayMap.get(n)?.passengerConfirmed
  ).length;
  const verifiedBothCount = Array.from({ length: totalDays }, (_, idx) => idx + 1).filter((n) => {
    const entry = dayMap.get(n);
    return (entry?.driverCompleted && entry?.passengerConfirmed) || entry?.adminVerified;
  }).length;

  const completedRatio = Math.round(
    ((role === 'partner' ? driverDoneCount : role === 'passenger' ? passengerDoneCount : Math.max(driverDoneCount, passengerDoneCount)) /
      totalDays) *
      100
  );

  const handleDayClick = async (dayNumber: number) => {
    if (role === 'partner' && !booking.partner_id) {
      toast.info(
        tr(
          lang,
          'Calendar activates once Admin assigns you to this scheduled ride.',
          'ایڈمن کی جانب سے یہ رائیڈ تفویض ہونے کے بعد کیلنڈر فعال ہو گا۔'
        )
      );
      return;
    }
    setBusyDay(dayNumber);
    try {
      const updated = await toggleRideAttendanceDay(
        booking,
        dayNumber,
        role,
        role === 'admin' ? adminActionField : undefined
      );
      setDays(updated);
      const item = updated.find((d) => Number(d.dayNumber) === dayNumber);
      if (role === 'partner') {
        toast.success(
          item?.driverCompleted
            ? tr(lang, `Day ${dayNumber} marked completed!`, `دن ${dayNumber} مکمل درج کر دیا گیا!`)
            : tr(lang, `Day ${dayNumber} unmarked.`, `دن ${dayNumber} کا نشان ہٹا دیا گیا۔`)
        );
      } else if (role === 'passenger') {
        toast.success(
          item?.passengerConfirmed
            ? tr(lang, `Day ${dayNumber} attendance recorded!`, `دن ${dayNumber} کی حاضری محفوظ ہو گئی!`)
            : tr(lang, `Day ${dayNumber} confirmation removed.`, `دن ${dayNumber} کی تصدیق ہٹا دی گئی۔`)
        );
      }
    } finally {
      setBusyDay(null);
    }
  };

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3.5 ${
        isDark
          ? 'bg-[#16171F] border-[#D4A017]/35 text-zinc-100'
          : 'bg-[#FFFDF8] border-[#D4A017]/40 text-[#0D0D10]'
      }`}
    >
      {/* Top Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#D4A017]/15 border border-[#D4A017]/40 flex items-center justify-center shrink-0">
            <CalendarDays className="w-4 h-4 text-[#D4A017]" />
          </div>
          <div className="min-w-0">
            <h4 className="font-display font-bold text-xs sm:text-sm truncate">
              {tr(
                lang,
                `${totalDays}-Day Monthly Commute Calendar`,
                `${totalDays} دن کا ماہانہ حاضری کیلنڈر`
              )}
            </h4>
            <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {role === 'partner'
                ? tr(lang, 'Tap a day when daily ride completes', 'روزانہ رائیڈ مکمل ہونے پر دن پر ٹک لگائیں')
                : role === 'passenger'
                ? tr(lang, 'Tap any day to confirm your ride attendance', 'اپنی رائیڈ حاضری درج کرنے کے لیے دن پر کلک کریں')
                : tr(lang, 'Live Driver & Passenger attendance audit', 'ڈرائیور اور مسافر کی لائیو حاضری کا ریکارڈ')}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Close calendar', 'کیلنڈر بند کریں')}
            className={`p-1 rounded-lg ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-black'}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Live Progress Counters */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div
          className={`rounded-xl border px-2 py-2 ${
            isDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-white border-zinc-200'
          }`}
        >
          <div className="text-[10px] font-semibold text-zinc-400">
            {tr(lang, 'Driver Done', 'ڈرائیور ٹک')}
          </div>
          <div className="font-mono text-xs sm:text-sm font-extrabold text-amber-500 tabular-nums">
            {driverDoneCount} / {totalDays}
          </div>
        </div>
        <div
          className={`rounded-xl border px-2 py-2 ${
            isDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-white border-zinc-200'
          }`}
        >
          <div className="text-[10px] font-semibold text-zinc-400">
            {tr(lang, 'Passenger Tick', 'مسافر ٹک')}
          </div>
          <div className="font-mono text-xs sm:text-sm font-extrabold text-sky-500 tabular-nums">
            {passengerDoneCount} / {totalDays}
          </div>
        </div>
        <div
          className={`rounded-xl border px-2 py-2 ${
            isDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-white border-zinc-200'
          }`}
        >
          <div className="text-[10px] font-semibold text-zinc-400">
            {tr(lang, 'Matched', 'تصدیق شدہ')}
          </div>
          <div className="font-mono text-xs sm:text-sm font-extrabold text-emerald-500 tabular-nums">
            {verifiedBothCount} / {totalDays}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
          <div
            className="h-full bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-emerald-500 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, completedRatio))}%` }}
          />
        </div>
      </div>

      {/* Admin Action Mode Selector */}
      {role === 'admin' && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mr-1">
            {tr(lang, 'Click action:', 'کلک موڈ:')}
          </span>
          {(
            [
              { id: 'adminVerified', label: tr(lang, 'Admin Verify', 'ایڈمن تصدیق') },
              { id: 'driverCompleted', label: tr(lang, 'Toggle Driver', 'ڈرائیور ٹک') },
              { id: 'passengerConfirmed', label: tr(lang, 'Toggle Passenger', 'مسافر ٹک') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAdminActionField(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                adminActionField === opt.id
                  ? 'bg-[#0D0D10] text-[#F4C430] border-[#D4A017]'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* 22 / 26 Day Interactive Grid */}
      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-7 gap-2">
        {Array.from({ length: totalDays }, (_, idx) => idx + 1).map((dayNum) => {
          const entry = dayMap.get(dayNum);
          const driverDone = Boolean(entry?.driverCompleted);
          const passengerDone = Boolean(entry?.passengerConfirmed);
          const adminDone = Boolean(entry?.adminVerified);
          const bothDone = (driverDone && passengerDone) || adminDone;
          const myTicked =
            role === 'partner' ? driverDone : role === 'passenger' ? passengerDone : bothDone;
          const isBusy = busyDay === dayNum;

          return (
            <button
              key={dayNum}
              type="button"
              disabled={isBusy}
              onClick={() => void handleDayClick(dayNum)}
              title={
                `Day ${dayNum}` +
                (driverDone ? ' · Driver Completed' : '') +
                (passengerDone ? ' · Passenger Confirmed' : '') +
                (adminDone ? ' · Admin Verified' : '')
              }
              className={`relative rounded-xl border p-2 flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                bothDone
                  ? isDark
                    ? 'bg-emerald-950/50 border-emerald-500/70 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                    : 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs'
                  : myTicked
                  ? isDark
                    ? 'bg-[#2B2310] border-[#F4C430] text-[#F4C430]'
                    : 'bg-amber-50 border-[#D4A017] text-amber-950'
                  : driverDone || passengerDone
                  ? isDark
                    ? 'bg-sky-950/35 border-sky-500/50 text-sky-300'
                    : 'bg-sky-50 border-sky-300 text-sky-900'
                  : isDark
                  ? 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-[#D4A017]/50'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:border-[#D4A017]'
              } ${isBusy ? 'opacity-60' : ''}`}
            >
              <span className="font-mono text-xs font-extrabold leading-none">D{dayNum}</span>
              <div className="flex items-center gap-0.5 text-[9px] font-bold leading-none">
                {bothDone ? (
                  <CheckCheck className="w-3.5 h-3.5 text-emerald-500" />
                ) : driverDone ? (
                  <span className="inline-flex items-center gap-0.5 text-amber-500">
                    <Check className="w-2.5 h-2.5" />D
                  </span>
                ) : passengerDone ? (
                  <span className="inline-flex items-center gap-0.5 text-sky-500">
                    <Check className="w-2.5 h-2.5" />P
                  </span>
                ) : (
                  <span className="opacity-35">—</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className={`flex flex-wrap items-center gap-3 pt-1 text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
        <span className="inline-flex items-center gap-1">
          <CheckCheck className="w-3 h-3 text-emerald-500" />
          {tr(lang, 'Both / Verified', 'دونوں کی تصدیق')}
        </span>
        <span className="inline-flex items-center gap-1">
          <UserCheck className="w-3 h-3 text-amber-500" />
          {tr(lang, 'D = Driver Completed', 'D = ڈرائیور مکمل')}
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3 h-3 text-sky-500" />
          {tr(lang, 'P = Passenger Confirmed', 'P = مسافر تصدیق')}
        </span>
      </div>
    </div>
  );
};
