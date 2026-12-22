import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Car,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Route as RouteIcon,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Booking, DriverRoute, Language } from '../types';
import { extractShortAreaName, formatShortcutDaysRange, triggerExternalUrl } from '../utils/bookingExpiry';
import {
  computeGlobalMonthlyAutoMatches,
  getAdminContactInfo,
  type MonthlyAutoMatchPair,
  type MonthlyRouteMatch,
} from '../utils/monthlyAutoMatcher';

interface MonthlyAutoMatchHubProps {
  bookings: Booking[];
  driverRoutes: DriverRoute[];
  partners: any[];
  lang: Language;
  adminPhone?: string;
  onConnectPair: (booking: Booking, match: MonthlyRouteMatch) => Promise<boolean>;
  onBatchConnectAll: (pairs: MonthlyAutoMatchPair[]) => Promise<{ connected: number; failed: number }>;
  onOpenBookingDetails?: (booking: Booking) => void;
}

export const MonthlyAutoMatchHub: React.FC<MonthlyAutoMatchHubProps> = ({
  bookings,
  driverRoutes,
  partners,
  lang,
  adminPhone,
  onConnectPair,
  onBatchConnectAll,
  onOpenBookingDetails,
}) => {
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [selectedAltByBooking, setSelectedAltByBooking] = useState<Record<string, MonthlyRouteMatch>>({});
  const [minScoreFilter, setMinScoreFilter] = useState<number>(45);

  const adminContact = useMemo(() => getAdminContactInfo(adminPhone), [adminPhone]);

  const { unmatchedMonthlyBookings, pairs, unpairableBookings, avgScore } = useMemo(
    () => computeGlobalMonthlyAutoMatches(bookings, driverRoutes, partners),
    [bookings, driverRoutes, partners]
  );

  const visiblePairs = useMemo(
    () =>
      pairs.filter((p) => {
        const chosen = selectedAltByBooking[p.booking.id] || p.bestMatch;
        return chosen.score >= minScoreFilter;
      }),
    [pairs, selectedAltByBooking, minScoreFilter]
  );

  const highConfidencePairs = useMemo(
    () =>
      visiblePairs
        .map((p) => ({
          ...p,
          bestMatch: selectedAltByBooking[p.booking.id] || p.bestMatch,
        }))
        .filter((p) => p.bestMatch.score >= 55),
    [visiblePairs, selectedAltByBooking]
  );

  const activeRoutesCount = useMemo(
    () => (driverRoutes || []).filter((r) => r?.is_active !== false && Number(r.available_seats_count ?? 0) > 0).length,
    [driverRoutes]
  );

  const handleSingleConnect = async (booking: Booking, match: MonthlyRouteMatch) => {
    setBusyBookingId(booking.id);
    try {
      await onConnectPair(booking, match);
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConnectAll = async () => {
    if (highConfidencePairs.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      await onBatchConnectAll(highConfidencePairs);
    } finally {
      setBatchBusy(false);
    }
  };

  const scoreTone = (score: number) => {
    if (score >= 78) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    if (score >= 60) return 'bg-amber-100 text-amber-900 border-amber-300';
    return 'bg-blue-100 text-blue-800 border-blue-300';
  };

  return (
    <div className="space-y-5">
      {/* Header Banner + 1-Click Auto-Match All */}
      <div className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-amber-50/60 p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-black uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              {tr(lang, 'Monthly Pick & Drop Auto-Matching Engine', 'ماہانہ پک اینڈ ڈراپ آٹو میچنگ الگورتھم')}
            </div>
            <h2 className="font-display text-xl font-black text-ds-text">
              {tr(
                lang,
                'Automatic Route, Timing & Seat Pairing',
                'روٹ، ٹائمنگ اور سیٹوں کی بنیاد پر خودکار جوڑ'
              )}
            </h2>
            <p className="text-xs text-zinc-600 max-w-2xl">
              {tr(
                lang,
                'Scores every unassigned Monthly Pick & Drop passenger against active Driver Routes (corridor distance, direction, pickup/return time, schedule days & free seats). Connect individually or pair all in 1 click.',
                'ہر غیر منسلک ماہانہ مسافر کو فعال ڈرائیور روٹس (راستے کا فاصلہ، سمت، صبح/واپسی کی ٹائمنگ، شیڈول دن اور خالی سیٹیں) کے ساتھ خودکار میچ کرتا ہے۔ ایک کلک میں سب کو جوڑیں۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={batchBusy || highConfidencePairs.length === 0}
              onClick={() => void handleConnectAll()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm disabled:opacity-45"
            >
              {batchBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              <span>
                {tr(
                  lang,
                  `Auto-Match & Connect All (${highConfidencePairs.length})`,
                  `سب کو خودکار جوڑیں (${highConfidencePairs.length})`
                )}
              </span>
            </button>

            <a
              href={adminContact.telHref}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-bold text-zinc-800"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-600" />
              <span>{tr(lang, `Admin Line: ${adminContact.displayPhone}`, `ایڈمن نمبر: ${adminContact.displayPhone}`)}</span>
            </a>
          </div>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-zinc-200 bg-white px-3.5 py-3">
            <div className="text-[10.5px] font-bold uppercase text-zinc-500">
              {tr(lang, 'Pending Monthly', 'انتظار میں مسافر')}
            </div>
            <div className="font-mono text-2xl font-black text-ds-text mt-0.5">
              {unmatchedMonthlyBookings.length}
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-white px-3.5 py-3">
            <div className="text-[10.5px] font-bold uppercase text-emerald-700">
              {tr(lang, 'Auto-Matches Ready', 'آٹو میچ تیار')}
            </div>
            <div className="font-mono text-2xl font-black text-emerald-700 mt-0.5">
              {pairs.length}
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white px-3.5 py-3">
            <div className="text-[10.5px] font-bold uppercase text-zinc-500">
              {tr(lang, 'Active Driver Routes', 'فعال ڈرائیور روٹس')}
            </div>
            <div className="font-mono text-2xl font-black text-ds-text mt-0.5">
              {activeRoutesCount}
            </div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-white px-3.5 py-3">
            <div className="text-[10.5px] font-bold uppercase text-amber-800">
              {tr(lang, 'Avg Match Quality', 'اوسط میچ معیار')}
            </div>
            <div className="font-mono text-2xl font-black text-amber-700 mt-0.5">
              {avgScore > 0 ? `${avgScore}%` : '—'}
            </div>
          </div>
        </div>

        {/* Confidence Filter */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-bold text-zinc-500">
            {tr(lang, 'Minimum Match Score:', 'کم از کم میچ اسکور:')}
          </span>
          {[
            { val: 45, label: tr(lang, 'All Matches (45%+)', 'تمام میچز (45%+)') },
            { val: 60, label: tr(lang, 'Good+ (60%+)', 'اچھے میچز (60%+)') },
            { val: 78, label: tr(lang, 'Exact Route & Time (78%+)', 'عین روٹ اور وقت (78%+)') },
          ].map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => setMinScoreFilter(opt.val)}
              className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${
                minScoreFilter === opt.val
                  ? 'bg-ds-obsidian text-white border-ds-obsidian'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Auto-Matched Pairs List */}
      {visiblePairs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-8 text-center space-y-2">
          <RouteIcon className="w-9 h-9 text-zinc-400 mx-auto" />
          <h3 className="font-display text-base font-bold text-ds-text">
            {unmatchedMonthlyBookings.length === 0
              ? tr(lang, 'All Monthly Pick & Drop Passengers Are Assigned!', 'تمام ماہانہ مسافر پہلے ہی ڈرائیورز کے ساتھ جُڑ چکے ہیں!')
              : tr(lang, 'No Route/Timing Auto-Matches Above Filter', 'اس فلٹر کے مطابق ابھی کوئی روٹ/ٹائمنگ میچ نہیں ملا')}
          </h3>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            {tr(
              lang,
              'Ask verified drivers to publish their daily Pick & Drop routes (start, stops, drop-off & morning/return times) so the algorithm pairs incoming passengers automatically.',
              'تصدیق شدہ ڈرائیورز سے کہیں کہ اپنا روزانہ پک اینڈ ڈراپ روٹ اور ٹائمنگ پبلش کریں تاکہ الگورتھم مسافروں کو خودکار جوڑ سکے۔'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visiblePairs.map(({ booking, bestMatch, alternatives }) => {
            const activeMatch = selectedAltByBooking[booking.id] || bestMatch;
            const isBusy = busyBookingId === booking.id || batchBusy;
            const allChoices = [bestMatch, ...alternatives];
            const pickShort = extractShortAreaName(booking.pickup_address, tr(lang, 'Pickup', 'پک اپ'), lang);
            const dropShort = extractShortAreaName(booking.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang);

            return (
              <div
                key={booking.id}
                className="rounded-3xl border border-zinc-200 bg-white p-4 sm:p-5 shadow-xs space-y-3.5"
              >
                {/* Top Row: Score Badge + Source + Action */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-black font-mono ${scoreTone(
                        activeMatch.score
                      )}`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {activeMatch.score}% {tr(lang, 'MATCH', 'میچ')}
                    </span>
                    <span className="font-mono text-xs font-extrabold text-ds-text">{booking.id}</span>
                    <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 text-[11px] font-bold">
                      {activeMatch.source === 'driver_route'
                        ? tr(lang, 'Route + Timing Match', 'روٹ + ٹائمنگ میچ')
                        : activeMatch.source === 'partner_application'
                        ? tr(lang, 'Driver Applied Match', 'ڈرائیور درخواست میچ')
                        : tr(lang, 'Nearby Approved Captain', 'قریبی تصدیق شدہ کیپٹن')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {onOpenBookingDetails && (
                      <button
                        type="button"
                        onClick={() => onOpenBookingDetails(booking)}
                        className="px-3 py-1.5 rounded-xl border border-zinc-200 text-xs font-bold text-zinc-700 hover:bg-zinc-50"
                      >
                        {tr(lang, 'Inspect', 'تفصیل')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSingleConnect(booking, activeMatch)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{tr(lang, 'Connect Passenger & Driver', 'مسافر اور ڈرائیور جوڑیں')}</span>
                    </button>
                  </div>
                </div>

                {/* Paired Cards: Passenger <-> Driver Route */}
                <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-3 items-stretch">
                  {/* Passenger Side */}
                  <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-black uppercase tracking-wider text-blue-700">
                        {tr(lang, 'Passenger Request', 'مسافر کی درخواست')}
                      </span>
                      <span className="text-xs font-mono font-extrabold text-ds-text">
                        Rs. {Number(booking.proposed_fare_pkr || booking.total_bill_pkr || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="font-bold text-sm text-ds-text flex items-center justify-between gap-2">
                      <span className="truncate">{booking.passenger_name || tr(lang, 'Passenger', 'مسافر')}</span>
                      {booking.passenger_phone && (
                        <a
                          href={`tel:${booking.passenger_phone}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-blue-200 text-[11px] font-mono font-bold text-blue-700 hover:bg-blue-50 shrink-0"
                        >
                          <Phone className="w-3 h-3" />
                          {booking.passenger_phone}
                        </a>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-zinc-700 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate">{pickShort} → {dropShort}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-zinc-600">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-zinc-200">
                        <Clock className="w-3 h-3 text-blue-600" />
                        {booking.pickup_time || '08:30 AM'}
                        {booking.return_journey && booking.expected_dropoff_time ? ` ↔ ${booking.expected_dropoff_time}` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-zinc-200">
                        <CalendarDays className="w-3 h-3 text-zinc-500" />
                        {formatShortcutDaysRange(booking.schedule_days, lang)}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-zinc-200">
                        <Users className="w-3 h-3 text-zinc-500" />
                        {booking.seats_requested || 1} {tr(lang, 'seat', 'سیٹ')}
                      </span>
                    </div>
                  </div>

                  {/* Connector Arrow */}
                  <div className="hidden lg:flex flex-col items-center justify-center px-1">
                    <div className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                      <ArrowRight className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-mono font-black text-emerald-700 mt-1">
                      {activeMatch.pickupDetourKm} km
                    </span>
                  </div>

                  {/* Matched Driver Route Side */}
                  <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/40 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-black uppercase tracking-wider text-emerald-700">
                        {tr(lang, 'Auto-Matched Driver & Route', 'آٹو میچ شدہ ڈرائیور اور روٹ')}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-emerald-800">
                        {activeMatch.seatsAvailable} {tr(lang, 'seats free', 'سیٹیں خالی')}
                      </span>
                    </div>
                    <div className="font-bold text-sm text-ds-text flex items-center justify-between gap-2">
                      <span className="truncate">
                        {activeMatch.partnerName} · {activeMatch.partnerVehicleName}
                        {activeMatch.partnerVehicleNumber ? ` (${activeMatch.partnerVehicleNumber})` : ''}
                      </span>
                      {activeMatch.partnerPhone && (
                        <a
                          href={`tel:${activeMatch.partnerPhone}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-[11px] font-mono font-bold text-emerald-700 hover:bg-emerald-50 shrink-0"
                        >
                          <Phone className="w-3 h-3" />
                          {activeMatch.partnerPhone}
                        </a>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-zinc-700 flex items-center gap-1.5">
                      <Car className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{activeMatch.routeTitle}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(lang === 'ur' ? activeMatch.reasonsUr : activeMatch.reasonsEn).map((reason, rIdx) => (
                        <span
                          key={rIdx}
                          className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10.5px] font-bold text-emerald-800"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Alternative Matched Drivers Switcher (if 2+ options exist) */}
                {allChoices.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] font-bold text-zinc-500">
                      {tr(lang, 'Switch Match:', 'متبادل ڈرائیور منتخب کریں:')}
                    </span>
                    {allChoices.map((choice) => {
                      const isSel =
                        choice.partnerId === activeMatch.partnerId && choice.routeId === activeMatch.routeId;
                      return (
                        <button
                          key={`${choice.partnerId}-${choice.routeId || 'app'}`}
                          type="button"
                          onClick={() =>
                            setSelectedAltByBooking((prev) => ({
                              ...prev,
                              [booking.id]: choice,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                            isSel
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          {choice.partnerName} ({choice.score}%)
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Unpairable Monthly Passengers (Needs New Driver Route or Admin Call) */}
      {unpairableBookings.length > 0 && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-amber-950">
              {tr(
                lang,
                `Needs New Route / Manual Follow-up (${unpairableBookings.length})`,
                `نئے روٹ یا ایڈمن رابطے کے منتظر (${unpairableBookings.length})`
              )}
            </h3>
            <span className="text-[11px] font-semibold text-amber-800">
              {tr(lang, 'No active route within 10 km & matching time yet', 'ابھی 10 کلومیٹر اور مطابقت وقت میں کوئی روٹ دستیاب نہیں')}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {unpairableBookings.map((ub) => (
              <div
                key={ub.id}
                className="rounded-2xl border border-amber-200 bg-white p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-ds-text truncate">
                    {ub.passenger_name || 'Passenger'} · <span className="font-mono">{ub.id}</span>
                  </div>
                  <div className="text-[11px] text-zinc-600 truncate">
                    {extractShortAreaName(ub.pickup_address, 'Pickup', lang)} → {extractShortAreaName(ub.dropoff_address, 'Drop-off', lang)} · {ub.pickup_time || '08:30 AM'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {ub.passenger_phone && (
                    <a
                      href={`tel:${ub.passenger_phone}`}
                      className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                      title={tr(lang, 'Call Passenger', 'مسافر کو کال کریں')}
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      triggerExternalUrl(
                        adminContact.buildWhatsappUrl(
                          `Pro Rider Monthly Pick & Drop Follow-up\nBooking: ${ub.id}\nPassenger: ${ub.passenger_name || ''}\nRoute: ${ub.pickup_address} -> ${ub.dropoff_address}\nTime: ${ub.pickup_time || ''}`
                        )
                      )
                    }
                    className="p-2 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 hover:bg-amber-200"
                    title={tr(lang, 'Share on WhatsApp', 'واٹس ایپ پر شیئر کریں')}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
