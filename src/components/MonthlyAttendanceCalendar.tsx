import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  CheckCheck,
  Lock,
  ScanLine,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import { apiRequest, isNotFoundOrOfflineError } from '../utils/api';
import { decodeShiftNote } from '../utils/qrAttendance';
import type {
  Booking,
  Language,
  MonthlyAttendanceDay,
  MonthlyScheduleSummary,
} from '../types';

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
  onScheduleChanged?: () => Promise<void> | void;
}

export const MonthlyAttendanceCalendar: React.FC<MonthlyAttendanceCalendarProps> = ({
  booking,
  role,
  lang = 'en',
  onClose,
  onScheduleChanged,
}) => {
  const { isDark: themeIsDark } = useTheme();
  const isDark = role === 'admin' ? false : themeIsDark;
  const toast = useToast();
  const { subscribeRideAttendance, toggleRideAttendanceDay } = useFirebase();
  const [days, setDays] = useState<MonthlyAttendanceDay[]>([]);
  const [serverSummary, setServerSummary] = useState<MonthlyScheduleSummary | null>(null);
  const [usingBackend, setUsingBackend] = useState(true);
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [showLedgerDetails, setShowLedgerDetails] = useState<boolean>(role === 'admin');
  const [adminActionField, setAdminActionField] = useState<
    'adminVerified' | 'driverCompleted' | 'passengerConfirmed'
  >('adminVerified');

  const totalDays = serverSummary?.totalDays || resolvePackageTotalDays(booking);

  const loadScheduleFromServer = useCallback(async () => {
    if (!booking?.id) return;
    try {
      const res = await apiRequest<{
        summary: MonthlyScheduleSummary;
        days: MonthlyAttendanceDay[];
      }>(`/api/bookings/${booking.id}/monthly-schedule`, { role });
      if (res && Array.isArray(res.days)) {
        setUsingBackend(true);
        setServerSummary(res.summary || null);
        setDays(res.days);
      }
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        setUsingBackend(false);
      }
    }
  }, [
    booking?.id,
    booking?.escrow_balance_pkr,
    booking?.escrow_released_pkr,
    booking?.amount_paid_pkr,
    booking?.status,
    booking?.partner_id,
    role,
  ]);

  useEffect(() => {
    void loadScheduleFromServer();
  }, [loadScheduleFromServer]);

  useEffect(() => {
    if (!booking?.id || usingBackend) return;
    const unsub = subscribeRideAttendance(booking.id, role, (nextDays) => {
      setDays(nextDays);
    });
    return () => unsub();
  }, [booking?.id, role, usingBackend, subscribeRideAttendance]);

  const dayMap = useMemo(() => {
    const map = new Map<number, MonthlyAttendanceDay>();
    for (const item of days) {
      map.set(Number(item.dayNumber), item);
    }
    return map;
  }, [days]);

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
  const paidDaysCount =
    serverSummary?.paidDaysCount ??
    Array.from({ length: totalDays }, (_, idx) => idx + 1).filter(
      (n) => dayMap.get(n)?.payoutReleased
    ).length;

  const totalFarePkr =
    serverSummary?.totalFarePkr ??
    Math.max(0, Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0));
  const commissionPct =
    serverSummary?.commissionPct ??
    (Number(booking.commission_pct) > 0 && Number(booking.commission_pct) <= 50
      ? Number(booking.commission_pct)
      : 10);
  const driverSharePct = serverSummary?.driverSharePct ?? Math.max(0, 100 - commissionPct);
  const dailyGrossPkr =
    serverSummary?.dailyGrossPkr ?? (totalDays > 0 ? Math.round(totalFarePkr / totalDays) : 0);
  const dailyCommissionPkr =
    serverSummary?.dailyCommissionPkr ?? Math.round((dailyGrossPkr * commissionPct) / 100);
  const dailyDriverNetPkr =
    serverSummary?.dailyDriverNetPkr ?? Math.max(0, dailyGrossPkr - dailyCommissionPkr);

  const escrowHeldPkr =
    serverSummary?.escrowHeldPkr ?? Math.max(0, Number(booking.escrow_balance_pkr || 0));
  const escrowReleasedToDriverPkr =
    serverSummary?.escrowReleasedToDriverPkr ??
    Math.max(0, Number(booking.escrow_released_pkr || 0));
  const escrowCommissionDeductedPkr =
    serverSummary?.escrowCommissionDeductedPkr ??
    Math.max(0, Number(booking.escrow_commission_pkr || 0));

  const nextDriverIncompleteDay = useMemo(() => {
    for (let n = 1; n <= totalDays; n++) {
      if (!dayMap.get(n)?.driverCompleted) return n;
    }
    return null;
  }, [dayMap, totalDays]);

  const nextPassengerConfirmDay = useMemo(() => {
    for (let n = 1; n <= totalDays; n++) {
      const entry = dayMap.get(n);
      if (entry?.driverCompleted && !entry?.passengerConfirmed && !entry?.adminVerified) return n;
    }
    return null;
  }, [dayMap, totalDays]);

  const completedRatio = Math.round(
    ((role === 'partner'
      ? driverDoneCount
      : role === 'passenger'
      ? passengerDoneCount
      : Math.max(driverDoneCount, verifiedBothCount)) /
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

    const existingEntry = dayMap.get(dayNumber);
    if (existingEntry?.payoutReleased && role !== 'admin') {
      toast.info(
        tr(
          lang,
          `Day ${dayNumber} is already verified & settled into Driver Wallet (${existingEntry.payoutTxRef || 'Paid'}).`,
          `دن ${dayNumber} کی تصدیق اور ڈرائیور والیٹ ادائیگی مکمل ہو چکی ہے۔`
        )
      );
      return;
    }

    setBusyDay(dayNumber);
    try {
      const res = await apiRequest<{
        summary: MonthlyScheduleSummary;
        days: MonthlyAttendanceDay[];
        settledNow?: {
          settledDays: number[];
          releasedNetPkr: number;
          commissionDeductedPkr: number;
        };
      }>(`/api/bookings/${booking.id}/monthly-schedule/day`, {
        method: 'POST',
        role,
        body: {
          dayNumber,
          field: role === 'admin' ? adminActionField : undefined,
        },
      });
      setUsingBackend(true);
      setServerSummary(res.summary || null);
      setDays(res.days || []);
      const item = (res.days || []).find((d) => Number(d.dayNumber) === dayNumber);
      const released = res.settledNow?.releasedNetPkr || 0;

      if (released > 0) {
        toast.success(
          tr(
            lang,
            `Day ${dayNumber} verified! Rs. ${released.toLocaleString()} (${driverSharePct}%) transferred to Driver Wallet (App fee ${commissionPct}%).`,
            `دن ${dayNumber} کی تصدیق ہو گئی! Rs. ${released.toLocaleString()} (${driverSharePct}%) ڈرائیور والیٹ میں منتقل ہو گئے (ایپ کمیشن ${commissionPct}%)۔`
          )
        );
      } else if (role === 'partner') {
        toast.success(
          item?.driverCompleted
            ? tr(
                lang,
                `Day ${dayNumber} duty marked complete! Awaiting passenger confirmation to release Rs. ${dailyDriverNetPkr.toLocaleString()}.`,
                `دن ${dayNumber} کی ڈیوٹی مکمل درج ہو گئی! مسافر کی تصدیق پر Rs. ${dailyDriverNetPkr.toLocaleString()} والیٹ میں آ جائیں گے۔`
              )
            : tr(lang, `Day ${dayNumber} unmarked.`, `دن ${dayNumber} کا نشان ہٹا دیا گیا۔`)
        );
      } else if (role === 'passenger') {
        toast.success(
          item?.passengerConfirmed
            ? tr(lang, `Day ${dayNumber} attendance confirmed!`, `دن ${dayNumber} کی حاضری تصدیق ہو گئی!`)
            : tr(lang, `Day ${dayNumber} confirmation removed.`, `دن ${dayNumber} کی تصدیق ہٹا دی گئی۔`)
        );
      } else {
        toast.success(tr(lang, `Day ${dayNumber} updated by Admin.`, `ایڈمن نے دن ${dayNumber} اپڈیٹ کر دیا۔`));
      }

      if (onScheduleChanged) {
        await onScheduleChanged();
      }
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        setUsingBackend(false);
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
      } else {
        toast.error(err?.message || tr(lang, 'Could not update schedule day.', 'شیڈول دن اپڈیٹ نہیں ہو سکا۔'));
      }
    } finally {
      setBusyDay(null);
    }
  };

  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 space-y-3.5 ${
        isDark
          ? 'bg-ds-obsidian-soft border-ds-gold/40 text-zinc-100'
          : 'bg-ds-surface-warm border-ds-gold/45 text-ds-text'
      }`}
    >
      {/* Clean Digital Attendance Header (No duplicate QR clutter — use main bottom Scanner) */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-ds-gold/15 border border-ds-gold/40 flex items-center justify-center shrink-0">
            <CalendarDays className="w-4 h-4 text-ds-gold" />
          </div>
          <div className="min-w-0">
            <h4 className="font-display font-bold text-xs sm:text-sm truncate">
              {tr(
                lang,
                `${totalDays}-Day Digital Attendance`,
                `${totalDays} دن کی ڈیجیٹل حاضری`
              )}
            </h4>
            <p className={`text-ds-micro truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(
                lang,
                'Auto-ticks Day 1 → ' + totalDays + ' via bottom QR Scanner (Morning & Evening)',
                'نیچے والے مین QR سکینر سے روزانہ خودکار حاضری (دن 1 تا ' + totalDays + ')'
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLedgerDetails((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
              isDark
                ? 'border-zinc-700 bg-zinc-900 text-zinc-300'
                : 'border-[#DFC06B]/60 bg-white text-zinc-700'
            }`}
          >
            {showLedgerDetails ? tr(lang, 'Hide Ledger', 'حساب چھپائیں') : tr(lang, 'Escrow', 'حساب')}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Close calendar', 'کیلنڈر بند کریں')}
              className={`p-1 rounded-lg cursor-pointer ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-black'}`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Mockup 3-S1 Control & Auto-Renewal Progress Card */}
      <div
        className={`rounded-xl border p-3 space-y-2 ${
          isDark ? 'bg-[#10121A] border-white/10' : 'bg-white border-zinc-200'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold">
            {tr(lang, 'Route Control & Auto-Renewal:', 'روٹ کنٹرول اور آٹو تجدید:')}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10.5px] font-black">
            {tr(lang, 'Enabled ✓', 'فعال ✓')}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-black tabular-nums">
            {tr(
              lang,
              `Day ${Math.max(driverDoneCount, verifiedBothCount)} of ${totalDays} Completed`,
              `${totalDays} میں سے ${Math.max(driverDoneCount, verifiedBothCount)} دن مکمل`
            )}
          </span>
          <span className={`text-[11px] font-semibold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {Math.max(0, totalDays - Math.max(driverDoneCount, verifiedBothCount))}{' '}
            {tr(lang, 'Days Remaining', 'دن باقی')}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-200 dark:border-white/10 text-[11px]">
          <span className="font-bold tabular-nums">
            {tr(lang, 'Total Fare:', 'کل کرایہ:')}{' '}
            <strong className="font-mono">Rs. {totalFarePkr.toLocaleString()}</strong>
          </span>
          <span className="font-bold truncate">
            {tr(lang, 'Captain:', 'کیپٹن:')}{' '}
            <strong>{booking.partner_name || tr(lang, 'Assigning', 'تفویض جاری')}</strong>
          </span>
        </div>
      </div>

      {/* Collapsible Auto-Calculated Escrow & Commission Ledger */}
      {showLedgerDetails && (
        <div
          className={`rounded-xl border p-3 space-y-2.5 ${
            isDark ? 'bg-[#101118] border-ds-gold/30' : 'bg-[#FAF5E8] border-ds-gold/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-ds-micro">
            <span className="inline-flex items-center gap-1.5 font-bold text-ds-gold">
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>
                {tr(
                  lang,
                  `Rs. ${dailyGrossPkr.toLocaleString()}/day · ${driverSharePct}% Driver (Rs. ${dailyDriverNetPkr.toLocaleString()}) · ${commissionPct}% App Fee`,
                  `روزانہ Rs. ${dailyGrossPkr.toLocaleString()} · ڈرائیور ${driverSharePct}% (Rs. ${dailyDriverNetPkr.toLocaleString()}) · ایپ کمیشن ${commissionPct}%`
                )}
              </span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-ds-2xs font-bold border ${
                escrowHeldPkr > 0
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                  : isDark
                  ? 'bg-zinc-800 text-zinc-400 border-zinc-700'
                  : 'bg-white text-zinc-600 border-zinc-300'
              }`}
            >
              {escrowHeldPkr > 0
                ? tr(lang, 'Escrow Funded', 'ایسکرو فنڈڈ')
                : tr(lang, 'Awaiting Escrow Deposit', 'ایسکرو ڈپازٹ درکار')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div
              className={`rounded-lg border px-2 py-1.5 ${
                isDark ? 'bg-[#181924] border-zinc-800' : 'bg-white border-ds-border-warm'
              }`}
            >
              <div className="text-ds-2xs font-semibold text-zinc-400 truncate">
                {tr(lang, 'Held in App', 'ایپ میں محفوظ')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-black text-ds-gold tabular-nums">
                Rs. {escrowHeldPkr.toLocaleString()}
              </div>
            </div>
            <div
              className={`rounded-lg border px-2 py-1.5 ${
                isDark ? 'bg-[#181924] border-zinc-800' : 'bg-white border-ds-border-warm'
              }`}
            >
              <div className="text-ds-2xs font-semibold text-zinc-400 truncate">
                {tr(lang, `Driver Wallet (${driverSharePct}%)`, `ڈرائیور والیٹ (${driverSharePct}%)`)}
              </div>
              <div className="font-mono text-xs sm:text-sm font-black text-emerald-500 tabular-nums">
                Rs. {escrowReleasedToDriverPkr.toLocaleString()}
              </div>
            </div>
            <div
              className={`rounded-lg border px-2 py-1.5 ${
                isDark ? 'bg-[#181924] border-zinc-800' : 'bg-white border-ds-border-warm'
              }`}
            >
              <div className="text-ds-2xs font-semibold text-zinc-400 truncate">
                {tr(lang, `App Fee (${commissionPct}%)`, `ایپ کمیشن (${commissionPct}%)`)}
              </div>
              <div className="font-mono text-xs sm:text-sm font-black text-sky-500 tabular-nums">
                Rs. {escrowCommissionDeductedPkr.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Primary Quick Action Button */}
      {role === 'partner' && nextDriverIncompleteDay !== null && booking.partner_id && (
        <button
          type="button"
          disabled={busyDay === nextDriverIncompleteDay}
          onClick={() => void handleDayClick(nextDriverIncompleteDay)}
          className="pr-no-recolor w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm hover:brightness-105 disabled:opacity-60 transition-all"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>
            {tr(
              lang,
              `Complete Duty Day ${nextDriverIncompleteDay}/${totalDays} (+Rs. ${dailyDriverNetPkr.toLocaleString()} Net)`,
              `آج کی ڈیوٹی مکمل کریں: دن ${nextDriverIncompleteDay}/${totalDays} (+Rs. ${dailyDriverNetPkr.toLocaleString()})`
            )}
          </span>
        </button>
      )}

      {role === 'passenger' && nextPassengerConfirmDay !== null && (
        <button
          type="button"
          disabled={busyDay === nextPassengerConfirmDay}
          onClick={() => void handleDayClick(nextPassengerConfirmDay)}
          className="pr-no-recolor w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition-all"
        >
          <CheckCheck className="w-4 h-4 shrink-0" />
          <span>
            {tr(
              lang,
              `Confirm Duty Day ${nextPassengerConfirmDay}/${totalDays} & Release Rs. ${dailyDriverNetPkr.toLocaleString()}`,
              `دن ${nextPassengerConfirmDay}/${totalDays} کی تصدیق کریں اور Rs. ${dailyDriverNetPkr.toLocaleString()} جاری کریں`
            )}
          </span>
        </button>
      )}

      {/* Live Progress Counters */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div
          className={`rounded-xl border px-2 py-2 ${
            isDark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-white border-zinc-200'
          }`}
        >
          <div className="text-ds-2xs font-semibold text-zinc-400">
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
          <div className="text-ds-2xs font-semibold text-zinc-400">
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
          <div className="text-ds-2xs font-semibold text-zinc-400">
            {tr(lang, 'Settled / Paid', 'والیٹ منتقل')}
          </div>
          <div className="font-mono text-xs sm:text-sm font-extrabold text-emerald-500 tabular-nums">
            {paidDaysCount} / {verifiedBothCount} {tr(lang, 'd', 'دن')}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
          <div
            className="h-full bg-gradient-to-r from-ds-gold via-ds-gold-bright to-emerald-500 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, completedRatio))}%` }}
          />
        </div>
      </div>

      {/* Admin Action Mode Selector */}
      {role === 'admin' && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-ds-2xs font-bold uppercase tracking-wider text-zinc-500 mr-1">
            {tr(lang, 'Click action:', 'کلک موڈ:')}
          </span>
          {(
            [
              { id: 'adminVerified', label: tr(lang, 'Admin Verify & Release', 'ایڈمن تصدیق و ریلیز') },
              { id: 'driverCompleted', label: tr(lang, 'Toggle Driver', 'ڈرائیور ٹک') },
              { id: 'passengerConfirmed', label: tr(lang, 'Toggle Passenger', 'مسافر ٹک') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAdminActionField(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-ds-2xs font-bold border transition-colors ${
                adminActionField === opt.id
                  ? 'bg-ds-obsidian text-ds-gold-bright border-ds-gold'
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
          const decodedShift = decodeShiftNote(entry?.note);
          const hasMorning = Boolean(
            entry?.morningDriverAt ||
              entry?.morningPassengerAt ||
              decodedShift.morningDriverAt ||
              decodedShift.morningPassengerAt
          );
          const hasEvening = Boolean(
            entry?.eveningDriverAt ||
              entry?.eveningPassengerAt ||
              decodedShift.eveningDriverAt ||
              decodedShift.eveningPassengerAt
          );
          const morningBoth = Boolean(
            (entry?.morningDriverAt || decodedShift.morningDriverAt) &&
              (entry?.morningPassengerAt || decodedShift.morningPassengerAt)
          );
          const eveningBoth = Boolean(
            (entry?.eveningDriverAt || decodedShift.eveningDriverAt) &&
              (entry?.eveningPassengerAt || decodedShift.eveningPassengerAt)
          );
          const driverDone = Boolean(entry?.driverCompleted);
          const passengerDone = Boolean(entry?.passengerConfirmed);
          const adminDone = Boolean(entry?.adminVerified);
          const payoutReleased = Boolean(entry?.payoutReleased);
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
                (hasMorning ? ' · Morning QR' : '') +
                (hasEvening ? ' · Evening QR' : '') +
                (adminDone ? ' · Admin Verified' : '') +
                (payoutReleased ? ` · Paid Rs. ${entry?.netDriverDayPkr || dailyDriverNetPkr}` : '')
              }
              className={`relative rounded-xl border p-2 flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                bothDone
                  ? isDark
                    ? 'bg-emerald-950/50 border-emerald-500/70 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                    : 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs'
                  : myTicked
                  ? isDark
                    ? 'bg-[#2B2310] border-ds-gold-bright text-ds-gold-bright'
                    : 'bg-amber-50 border-ds-gold text-amber-950'
                  : driverDone || passengerDone
                  ? isDark
                    ? 'bg-sky-950/35 border-sky-500/50 text-sky-300'
                    : 'bg-sky-50 border-sky-300 text-sky-900'
                  : isDark
                  ? 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-ds-gold/50'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:border-ds-gold'
              } ${isBusy ? 'opacity-60' : ''}`}
            >
              {payoutReleased && (
                <span
                  title={tr(lang, 'Settled to Driver Wallet', 'والیٹ میں ادائیگی ہو چکی')}
                  className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-500"
                />
              )}
              <span className="font-mono text-xs font-extrabold leading-none">D{dayNum}</span>
              <div className="flex items-center gap-0.5 text-ds-3xs font-bold leading-none">
                {payoutReleased ? (
                  <span className="inline-flex items-center gap-0.5 text-emerald-500">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Paid</span>
                  </span>
                ) : bothDone ? (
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
              {(hasMorning || hasEvening) && (
                <div className="flex items-center gap-1 text-ds-3xs font-mono font-bold leading-none">
                  {hasMorning && (
                    <span
                      className={`px-1 py-0.2 rounded ${
                        morningBoth ? 'bg-amber-500/20 text-amber-500' : 'bg-amber-500/10 text-amber-500/80'
                      }`}
                    >
                      {tr(lang, 'AM', 'صبح')}
                    </span>
                  )}
                  {hasEvening && (
                    <span
                      className={`px-1 py-0.2 rounded ${
                        eveningBoth ? 'bg-indigo-500/20 text-indigo-400' : 'bg-indigo-500/10 text-indigo-400/80'
                      }`}
                    >
                      {tr(lang, 'PM', 'شام')}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className={`flex flex-wrap items-center gap-3 pt-1 text-ds-2xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
        <span className="inline-flex items-center gap-1">
          <Lock className="w-3 h-3 text-emerald-500" />
          {tr(lang, 'Paid = Settled to Wallet', 'Paid = والیٹ میں منتقل')}
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCheck className="w-3 h-3 text-emerald-500" />
          {tr(lang, 'Both Verified', 'دونوں تصدیق')}
        </span>
        <span className="inline-flex items-center gap-1">
          <UserCheck className="w-3 h-3 text-amber-500" />
          {tr(lang, 'D = Driver', 'D = ڈرائیور')}
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3 h-3 text-sky-500" />
          {tr(lang, 'P = Passenger', 'P = مسافر')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="px-1 rounded bg-amber-500/20 text-amber-500 font-bold">{tr(lang, 'AM/PM', 'صبح/شام')}</span>
          {tr(lang, 'Morning & Evening QR Scan', 'صبح و شام کیو آر حاضری')}
        </span>
      </div>
    </div>
  );
};
