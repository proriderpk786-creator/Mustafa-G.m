import React from 'react';
import {
  ArrowRight,
  CalendarDays,
  CarFront,
  CheckCircle2,
  Clock,
  Headphones,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { tr, trService } from '../i18n/translations';
import type { Booking, DriverRoute, DriverRouteSeat, Language } from '../types';
import { extractShortAreaName } from '../utils/bookingExpiry';
import {
  formatShortClockLabel,
  getSeatPositionLabel,
  parseRouteSeatTag,
} from '../utils/routeSeatMeta';
import { CarCabinSeatDiagram } from './CarCabinSeatDiagram';
import { normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap } from './StreetMap';

interface SeatBookingStatusSheetProps {
  booking: Booking;
  route?: DriverRoute | null;
  lang?: Language;
  dark?: boolean;
  /** Live counters for Monthly Progress (e.g. Day 12 of 22 Completed) */
  completedDaysCount?: number;
  totalDaysCount?: number;
  onViewDetails?: () => void;
  onTrackLive?: () => void;
  onCallAction?: () => void;
  onChatAction?: () => void;
  onAdminDesk?: () => void;
  onRateDriver?: () => void;
  onReportSupport?: () => void;
}

export const SeatBookingStatusSheet: React.FC<SeatBookingStatusSheetProps> = ({
  booking,
  route = null,
  lang = 'en',
  dark = false,
  completedDaysCount = 0,
  totalDaysCount,
  onViewDetails,
  onTrackLive,
  onCallAction,
  onChatAction,
  onAdminDesk,
  onRateDriver,
  onReportSupport,
}) => {
  const parsedTag = parseRouteSeatTag(booking.notes);
  const status = String(booking.status || 'searching').toLowerCase();
  const isAccepted = ['confirmed', 'on_the_way', 'arrived', 'in_progress'].includes(status);
  const isCompleted = status === 'completed';
  const isCancelled = status === 'cancelled';

  const totalDays =
    totalDaysCount ||
    parsedTag?.packageDays ||
    (String(booking.package_id || '').includes('26')
      ? 26
      : String(booking.package_id || '').includes('30')
      ? 30
      : 22);

  const pkgDays = Math.max(1, totalDays);
  const fareTotal = Math.round(
    Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0)
  );
  const dailyFare = Math.max(1, Math.round(fareTotal / pkgDays));

  const totalSeats = Math.max(
    4,
    route?.total_seats || (Array.isArray(route?.seats) ? route.seats.length : 4)
  );
  const userSeats = parsedTag?.seatNumbers?.length
    ? parsedTag.seatNumbers
    : Array.from({ length: Math.max(1, Number(booking.seats_requested || 1)) }, (_, i) => i + 1);

  const baseSeats: DriverRouteSeat[] = normalizeSeatGrid(route?.seats || [], totalSeats).map((s) => {
    if (userSeats.includes(s.seat_number)) {
      return {
        ...s,
        status: 'booked',
        gender: parsedTag?.gender || s.gender || 'gents',
        booking_id: booking.id,
      };
    }
    return s;
  });

  const primarySeatNum = userSeats[0] || 1;
  const seatSummaryText = userSeats
    .map((n) => `Seat ${n} (${getSeatPositionLabel(n, totalSeats, lang)})`)
    .join(', ');

  const pickupShort = extractShortAreaName(
    booking.pickup_address,
    tr(lang, 'Pick-up Point', 'پک اپ پوائنٹ'),
    lang
  );
  const dropoffShort = extractShortAreaName(
    booking.dropoff_address,
    tr(lang, 'Drop-off Point', 'ڈراپ آف پوائنٹ'),
    lang
  );

  const driverName =
    booking.partner_name ||
    route?.partner_name ||
    tr(lang, 'Assigned Pro Captain', 'مقرر شدہ پرو کیپٹن');
  const vehicleTitle =
    booking.partner_vehicle_name ||
    route?.vehicle_name ||
    booking.vehicle_category_name ||
    tr(lang, 'Verified Vehicle', 'تصدیق شدہ گاڑی');
  const contactUnlocked = Boolean(booking.contact_unlocked);

  const daysRangeLabel =
    Array.isArray(booking.schedule_days) && booking.schedule_days.length >= 6
      ? tr(lang, 'Mon to Sat', 'پیر تا ہفتہ')
      : tr(lang, 'Mon to Fri', 'پیر تا جمعہ');
  const progressPct = Math.min(100, Math.round((completedDaysCount / pkgDays) * 100));

  // Mockup 3 Screen 4: Completed State ("Route Ended - Safe Drop-off")
  if (isCompleted) {
    return (
      <div
        className={`rounded-3xl border overflow-hidden shadow-md text-left ${
          dark ? 'bg-[#12151E] border-emerald-500/35 text-white' : 'bg-white border-[#CBD5E1] text-[#0F172A]'
        }`}
      >
        <div className="pr-no-recolor bg-gradient-to-r from-[#0F766E] to-[#1D4ED8] text-white px-4 py-3 flex items-center justify-between gap-2">
          <span className="text-sm font-black tracking-tight">
            {tr(lang, 'Route Ended - Safe Drop-off', 'روٹ مکمل — بحفاظت واپسی')}
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold">
            {tr(lang, 'سفر مکمل ہوا', 'سفر مکمل ہوا')}
          </span>
        </div>

        <div className="p-4 space-y-3.5">
          <div
            className={`rounded-2xl border p-4 text-center space-y-1.5 ${
              dark ? 'bg-emerald-950/35 border-emerald-500/40' : 'bg-[#ECFDF5] border-[#6EE7B7]'
            }`}
          >
            <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-xs">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {tr(lang, 'Arrived at Destination:', 'منزل پر پہنچ گئے:')}
            </p>
            <h4 className="text-base font-black">{dropoffShort}</h4>
            <p className="text-[11px] font-bold opacity-80">
              {tr(lang, "✓ Today's Ride Completed · آج کا سفر مکمل", 'آج کا سفر بحفاظت مکمل ہوا ✓')}
            </p>
          </div>

          {/* Monthly Progress */}
          <div
            className={`rounded-2xl border p-3.5 space-y-2 ${
              dark ? 'bg-white/[0.04] border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-black">
              <span>{tr(lang, 'Monthly Progress', 'ماہانہ پیش رفت')}</span>
              <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                {tr(
                  lang,
                  `Day ${Math.max(1, completedDaysCount)} of ${pkgDays} Completed`,
                  `${pkgDays} میں سے ${Math.max(1, completedDaysCount)} دن مکمل`
                )}
              </span>
            </div>
            <div className={`w-full h-2.5 rounded-full overflow-hidden ${dark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-blue-600 rounded-full transition-all"
                style={{ width: `${Math.max(8, progressPct)}%` }}
              />
            </div>
            <p className={`text-[11px] font-semibold ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {Math.max(0, pkgDays - completedDaysCount)}{' '}
              {tr(lang, 'rides remaining this month', 'سفر اس مہینے باقی ہیں')}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap text-xs px-1">
            <span className="font-bold opacity-80">
              {tr(lang, 'Next Ride:', 'اگلا سفر:')}{' '}
              <strong className="opacity-100">
                {tr(lang, 'Tomorrow', 'کل')} · {formatShortClockLabel(booking.pickup_time)}
              </strong>
            </span>
            <span className="font-mono font-black tabular-nums">Rs. {fareTotal.toLocaleString()}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {onRateDriver && (
              <button
                type="button"
                onClick={onRateDriver}
                className="pr-no-recolor py-3 px-3 rounded-xl bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
              >
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{tr(lang, 'Rate Captain', 'کیپٹن کو ریٹنگ دیں')}</span>
              </button>
            )}
            {onReportSupport && (
              <button
                type="button"
                onClick={onReportSupport}
                className={`py-3 px-3 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-1.5 ${
                  dark ? 'border-rose-500/40 bg-rose-950/30 text-rose-200' : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <span>{tr(lang, 'Report Issue / Support', 'شکایت / سپورٹ')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Mockup 4 ("Booking Confirmed & Status | سیٹ بک ہو گئی") + Mockup 2-S1 ("Booking Accepted")
  return (
    <div
      className={`rounded-3xl border overflow-hidden shadow-md text-left ${
        dark ? 'bg-[#12151E] border-white/15 text-white' : 'bg-white border-[#CBD5E1] text-[#0F172A]'
      }`}
    >
      {/* Top Status Banner matching Mockup 4 & Mockup 2-S1 */}
      <div
        className={`pr-no-recolor px-4 py-3 text-white flex items-center justify-between gap-2 ${
          isAccepted
            ? 'bg-gradient-to-r from-[#0F766E] to-[#0E7490]'
            : isCancelled
            ? 'bg-gradient-to-r from-rose-700 to-rose-900'
            : 'bg-gradient-to-r from-[#0F172A] to-[#0E7490]'
        }`}
      >
        <div className="min-w-0">
          <h3 className="text-sm sm:text-[15px] font-black truncate">
            {isAccepted
              ? tr(lang, 'Booking Confirmed & Active', 'بکنگ قبول و فعال ہو گئی')
              : isCancelled
              ? tr(lang, 'Booking Cancelled', 'بکنگ منسوخ')
              : tr(lang, 'Booking Confirmed & Status', 'سیٹ بکنگ اور اسٹیٹس')}
          </h3>
          <p className="text-[10.5px] font-semibold text-white/80 truncate">
            {isAccepted
              ? tr(lang, 'Accepted by Driver (قبول شدہ)', 'ڈرائیور نے قبول کر لیا ✓')
              : tr(lang, 'Your Seat Request Sent to Driver', 'ڈرائیور کو درخواست بھیج دی گئی ہے')}
          </p>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-lg bg-white text-[#065F46] text-[10.5px] font-black">
          {isAccepted ? tr(lang, '✓ فعال شیڈول', '✓ فعال شیڈول') : tr(lang, '✓ سیٹ بک ہو گئی', '✓ سیٹ بک ہو گئی')}
        </span>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* Route Mini Map (Mockup 4 Top Map) */}
        {!isCancelled && (
          <div className="relative rounded-2xl overflow-hidden border border-zinc-200 dark:border-white/10">
            <StreetMap
              center={[Number(booking.pickup_lat) || 33.6844, Number(booking.pickup_lng) || 73.0479]}
              zoom={12}
              pickup={{
                label: pickupShort,
                lat: Number(booking.pickup_lat) || 33.6844,
                lng: Number(booking.pickup_lng) || 73.0479,
              }}
              dropoff={{
                label: dropoffShort,
                lat: Number(booking.dropoff_lat) || 33.7077,
                lng: Number(booking.dropoff_lng) || 73.0501,
              }}
              showDemandLayer={false}
              heightClass="h-40 sm:h-44"
            />
            <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-[400] px-2.5 py-1 rounded-xl bg-white/95 text-[#0F172A] shadow-md text-[10.5px] font-black">
              {isAccepted
                ? tr(lang, 'Driver En Route · Active', 'ڈرائیور روٹ فعال')
                : tr(lang, 'Monthly Route Reserved', 'ماہانہ روٹ محفوظ')}
            </div>
          </div>
        )}

        {/* Green Confirmation Pill Banner */}
        {!isCancelled && (
          <div
            className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-center gap-2 text-center ${
              dark
                ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-200'
                : 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span className="text-xs sm:text-sm font-black">
              {isAccepted
                ? tr(
                    lang,
                    `${driverName} has accepted your ride!`,
                    `${driverName} نے آپ کی رائیڈ قبول کر لی ہے!`
                  )
                : tr(lang, 'Booking Confirmed! (سیٹ بک ہو چکی ہے)', 'سیٹ بک ہو چکی ہے!')}
            </span>
          </div>
        )}

        {/* Bold Blue Seat Highlight Strip (Mockup 2-S1 & Mockup 4) */}
        <div className="pr-no-recolor rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white px-4 py-3 flex items-center justify-between gap-2 shadow-sm">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold text-blue-100 uppercase tracking-wide">
              {tr(lang, 'Your Seat', 'آپ کی نشست')}
            </p>
            <p className="text-sm font-black truncate">{seatSummaryText}</p>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg bg-white/20 text-[11px] font-black">
            {tr(lang, `Seat #${primarySeatNum}`, `نشست #${primarySeatNum}`)}
          </span>
        </div>

        {/* Route & Schedule Summary */}
        <div
          className={`rounded-2xl border p-3 space-y-2.5 ${
            dark ? 'bg-white/[0.03] border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
          }`}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs">
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" />
                {tr(lang, 'Pick-up', 'پک اپ')}
              </span>
              <p className="font-black truncate mt-0.5">{pickupShort}</p>
            </div>
            <ArrowRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-rose-600 flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" />
                {tr(lang, 'Drop-off', 'ڈراپ آف')}
              </span>
              <p className="font-black truncate mt-0.5">{dropoffShort}</p>
            </div>
          </div>

          <div className="pt-2 border-t border-zinc-200 dark:border-white/10 grid grid-cols-3 gap-2 text-[11px]">
            <div className="flex items-center gap-1 font-bold truncate">
              <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="tabular-nums truncate">{formatShortClockLabel(booking.pickup_time)}</span>
            </div>
            <div className="flex items-center gap-1 font-bold truncate">
              <CalendarDays className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">
                {daysRangeLabel} ({pkgDays}d)
              </span>
            </div>
            <div className="flex items-center gap-1 font-bold truncate">
              <CarFront className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">{vehicleTitle}</span>
            </div>
          </div>
        </div>

        {/* Visual Car Cabin Diagram showing YOUR SEAT (BOOKED) ✓ */}
        <CarCabinSeatDiagram
          seats={baseSeats}
          totalSeats={totalSeats}
          vehicleCategoryId={booking.vehicle_category_id || route?.vehicle_category_id}
          lang={lang}
          mode="status"
          bookedByUserSeats={userSeats}
          dark={dark}
          title={tr(lang, 'Seat Position in Vehicle', 'گاڑی میں آپ کی نشست')}
        />

        {/* Driver Details & Booking Breakdown */}
        <div
          className={`rounded-2xl border p-3.5 space-y-2.5 ${
            dark ? 'bg-white/[0.03] border-white/10' : 'bg-white border-[#E2E8F0]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-wider opacity-65">
                {tr(lang, 'Captain & Fare Breakdown', 'کیپٹن اور کرائے کی تفصیل')}
              </p>
              <p className="text-sm font-black truncate mt-0.5">{driverName}</p>
              <p className="text-[11px] font-semibold opacity-75 truncate">{vehicleTitle}</p>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10.5px] font-black shrink-0 inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              {contactUnlocked ? tr(lang, 'Unlocked', 'رابطہ فعال') : tr(lang, 'Verified', 'تصدیق شدہ')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-200 dark:border-white/10 text-center">
            <div>
              <p className="text-[10px] font-bold opacity-65">{tr(lang, 'Service', 'سروس')}</p>
              <p className="text-xs font-black truncate">{trService(lang, booking.service_type)}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold opacity-65">{tr(lang, 'Daily Fare', 'یومیہ کرایہ')}</p>
              <p className="font-mono text-xs font-black tabular-nums">Rs. {dailyFare.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold opacity-65">
                {tr(lang, `Total (${pkgDays}d)`, `کل (${pkgDays} دن)`)}
              </p>
              <p className="font-mono text-xs font-black tabular-nums">Rs. {fareTotal.toLocaleString()}</p>
            </div>
          </div>

          <div
            className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold ${
              dark ? 'bg-emerald-950/30 text-emerald-300' : 'bg-[#ECFDF5] text-[#065F46]'
            }`}
          >
            <span>
              {isAccepted
                ? tr(lang, '✓ Active Schedule Confirmed', '✓ فعال شیڈول شروع ہے')
                : tr(lang, '✓ Sent to Driver for Acceptance', '✓ ڈرائیور کو قبولیت کے لیے بھیج دی گئی')}
            </span>
            <span className="font-mono text-[10px] opacity-80">{booking.id}</span>
          </div>
        </div>

        {/* Bottom Action Row */}
        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
          {onTrackLive && isAccepted ? (
            <button
              type="button"
              onClick={onTrackLive}
              className="pr-no-recolor py-3 px-3 rounded-xl bg-[#0F172A] hover:bg-black text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Track Live Route', 'لائیو روٹ ٹریک کریں')}</span>
            </button>
          ) : onViewDetails ? (
            <button
              type="button"
              onClick={onViewDetails}
              className="pr-no-recolor py-3 px-3 rounded-xl bg-[#0F172A] hover:bg-black text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
            >
              <span>{tr(lang, 'View Seat & Ride Details', 'سیٹ و رائیڈ کی تفصیل')}</span>
            </button>
          ) : null}

          {isAccepted && onCallAction ? (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onCallAction}
                className={`py-3 px-2 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-1 ${
                  dark ? 'border-white/15 bg-white/5 text-white' : 'border-[#CBD5E1] bg-white text-[#0F172A]'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Call', 'کال')}</span>
              </button>
              <button
                type="button"
                onClick={onChatAction || onCallAction}
                className={`py-3 px-2 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-1 ${
                  dark ? 'border-white/15 bg-white/5 text-white' : 'border-[#CBD5E1] bg-white text-[#0F172A]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Chat', 'چیٹ')}</span>
              </button>
            </div>
          ) : onAdminDesk ? (
            <button
              type="button"
              onClick={onAdminDesk}
              className={`py-3 px-3 rounded-xl border text-xs font-black inline-flex items-center justify-center gap-1.5 ${
                dark ? 'border-ds-gold/40 bg-ds-gold/10 text-ds-gold-bright' : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Admin Desk', 'ایڈمن ڈیسک')}</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};
