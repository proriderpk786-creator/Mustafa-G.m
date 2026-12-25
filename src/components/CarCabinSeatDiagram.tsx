import React, { useState } from 'react';
import { Check, Lock, Plus, UserCheck, Users } from 'lucide-react';
import { tr } from '../i18n/translations';
import type { DriverRouteSeat, Language, SeatGender } from '../types';
import { getSeatPositionLabel } from '../utils/routeSeatMeta';
import { normalizeSeatGrid } from './SeatMapSelector';

interface CarCabinSeatDiagramProps {
  seats: DriverRouteSeat[];
  totalSeats?: number;
  vehicleCategoryId?: string;
  lang?: Language;
  mode: 'booking' | 'status' | 'driver' | 'compact';
  selectedSeats?: number[];
  bookedByUserSeats?: number[];
  passengerGender?: SeatGender;
  onChangePassengerGender?: (gender: SeatGender) => void;
  onToggleSelectSeat?: (seatNumber: number) => void;
  onDriverToggleSeat?: (
    seatNumber: number,
    nextStatus: 'available' | 'booked',
    gender: SeatGender | null
  ) => void;
  showPassengerNames?: boolean;
  showGenderToggle?: boolean;
  dark?: boolean;
  embedded?: boolean;
  title?: string;
}

export const CarCabinSeatDiagram: React.FC<CarCabinSeatDiagramProps> = ({
  seats,
  totalSeats,
  vehicleCategoryId,
  lang = 'en',
  mode,
  selectedSeats = [],
  bookedByUserSeats = [],
  passengerGender = 'gents',
  onChangePassengerGender,
  onToggleSelectSeat,
  onDriverToggleSeat,
  showPassengerNames = false,
  showGenderToggle = mode === 'booking',
  dark = false,
  embedded = false,
  title,
}) => {
  const [driverBrush, setDriverBrush] = useState<'ladies' | 'gents' | 'available'>('ladies');
  const rawCat = String(vehicleCategoryId || '').toLowerCase();
  const isSmallNonCar = rawCat.includes('bike') || rawCat.includes('rickshaw');
  const baseSeatCount = Math.max(1, Math.min(28, Number(totalSeats || seats?.length || 4)));
  const rawGrid = normalizeSeatGrid(seats, baseSeatCount);
  const displaySeatCount = !isSmallNonCar && baseSeatCount < 4 ? 4 : baseSeatCount;
  const gridSeats: DriverRouteSeat[] = [...rawGrid];
  for (let n = rawGrid.length + 1; n <= displaySeatCount; n += 1) {
    gridSeats.push({
      seat_number: n,
      label: n === 1 ? 'Front Seat' : `Seat ${n}`,
      row_position: n === 1 ? 'front' : n <= 4 ? 'middle' : 'rear',
      status: 'booked',
      gender: 'gents',
      booking_id: 'pre_occupied',
    });
  }
  const count = gridSeats.length;

  const frontSeat = gridSeats[0] || null;
  const rearSeats = gridSeats.slice(1);
  const colsPerRow = count <= 4 ? 3 : count <= 7 ? 3 : 4;
  const rearRows: DriverRouteSeat[][] = [];
  for (let i = 0; i < rearSeats.length; i += colsPerRow) {
    rearRows.push(rearSeats.slice(i, i + colsPerRow));
  }

  const handleSeatClick = (seat: DriverRouteSeat) => {
    if (mode === 'status' || mode === 'compact') return;

    if (mode === 'driver') {
      if (!onDriverToggleSeat) return;
      if (seat.booking_id || seat.seat_booking_id) return;
      if (driverBrush === 'available') {
        onDriverToggleSeat(seat.seat_number, 'available', null);
      } else if (seat.status === 'booked' && seat.gender === driverBrush) {
        onDriverToggleSeat(seat.seat_number, 'available', null);
      } else {
        onDriverToggleSeat(seat.seat_number, 'booked', driverBrush);
      }
      return;
    }

    if (mode === 'booking') {
      if (seat.status !== 'available' || !onToggleSelectSeat) return;
      onToggleSelectSeat(seat.seat_number);
    }
  };

  const renderSeatTile = (seat: DriverRouteSeat) => {
    const isBooked = seat.status === 'booked';
    const isLadies = isBooked && seat.gender === 'ladies';
    const isUserOwned =
      bookedByUserSeats.includes(seat.seat_number) ||
      (mode === 'booking' && selectedSeats.includes(seat.seat_number));
    const isCompact = mode === 'compact';

    let bgClass = '';
    let borderClass = '';
    let textClass = '';
    let badgeNode: React.ReactNode = null;
    let labelMain = '';
    let labelSub = '';

    if (isUserOwned) {
      bgClass =
        mode === 'booking' && passengerGender === 'ladies'
          ? 'pr-no-recolor bg-gradient-to-b from-[#EC4899] to-[#DB2777]'
          : 'pr-no-recolor bg-gradient-to-b from-[#2563EB] to-[#1D4ED8]';
      borderClass =
        mode === 'booking' && passengerGender === 'ladies'
          ? 'border-[#BE185D] ring-2 ring-[#F9A8D4]'
          : 'border-[#1E40AF] ring-2 ring-[#93C5FD]';
      textClass = 'text-white';
      badgeNode = (
        <span className="w-5 h-5 rounded-full bg-white/25 text-white flex items-center justify-center shrink-0">
          <Check className="w-3 h-3 stroke-[3]" />
        </span>
      );
      labelMain =
        mode === 'status'
          ? tr(lang, 'YOUR SEAT ✓', 'آپ کی نشست ✓')
          : tr(lang, 'Selected ✓', 'منتخب ✓');
      labelSub =
        mode === 'status'
          ? tr(lang, `(Booked) #${seat.seat_number}`, `بک شدہ #${seat.seat_number}`)
          : `#${seat.seat_number}`;
    } else if (isBooked) {
      bgClass = 'pr-no-recolor bg-[#DCFCE7]';
      borderClass = 'border-[#4ADE80]';
      textClass = 'text-[#166534]';
      badgeNode = (
        <span className="w-5 h-5 rounded-full bg-[#16A34A] text-white flex items-center justify-center shrink-0">
          <Check className="w-3 h-3 stroke-[3]" />
        </span>
      );
      labelMain = tr(lang, 'Booked ✓', 'بک شدہ ✓');
      labelSub =
        showPassengerNames && seat.passenger_name
          ? seat.passenger_name
          : isLadies
          ? tr(lang, `Female · #${seat.seat_number}`, `فیمیل · #${seat.seat_number}`)
          : `#${seat.seat_number}`;
    } else if (seat.gender === 'ladies' || (mode === 'booking' && passengerGender === 'ladies')) {
      bgClass = dark ? 'bg-[#2B1524] hover:bg-[#3A1B30]' : 'pr-no-recolor bg-[#FCE7F3] hover:bg-[#FBCFE8]';
      borderClass = dark ? 'border-pink-500/55' : 'border-[#F472B6]';
      textClass = dark ? 'text-pink-100' : 'text-[#9D174D]';
      badgeNode = (
        <span className="w-5 h-5 rounded-full bg-[#EC4899] text-white flex items-center justify-center shrink-0">
          <UserCheck className="w-3 h-3" />
        </span>
      );
      labelMain = tr(lang, 'Female', 'فیمیل (خالی)');
      labelSub = `#${seat.seat_number}`;
    } else {
      bgClass = dark ? 'bg-[#161B26] hover:bg-[#1E2638]' : 'pr-no-recolor bg-[#EFF6FF] hover:bg-[#DBEAFE]';
      borderClass = dark ? 'border-[#3B82F6]/45' : 'border-[#93C5FD]';
      textClass = dark ? 'text-sky-100' : 'text-[#1E3A8A]';
      badgeNode = (
        <span
          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
            dark ? 'border-sky-400/60 text-sky-300 bg-sky-950/50' : 'border-[#60A5FA] text-[#2563EB] bg-white'
          }`}
        >
          <Plus className="w-3 h-3 stroke-[2.7]" />
        </span>
      );
      labelMain = tr(lang, 'Male', 'میل (خالی)');
      labelSub = `#${seat.seat_number}`;
    }

    const isAppLocked = Boolean(seat.booking_id || seat.seat_booking_id);
    const disabled =
      mode === 'status' ||
      mode === 'compact' ||
      (mode === 'booking' && isBooked) ||
      (mode === 'driver' && isAppLocked);

    if (isCompact) {
      return (
        <div
          key={seat.seat_number}
          title={`#${seat.seat_number} ${getSeatPositionLabel(seat.seat_number, count, lang)}`}
          className={`rounded-lg border px-1 py-1.5 flex flex-col items-center justify-center text-center ${bgClass} ${borderClass} ${textClass}`}
        >
          <span className="text-[9px] font-black leading-none">
            {isUserOwned ? '✓' : isLadies ? '♀' : isBooked ? '✓' : `#${seat.seat_number}`}
          </span>
        </div>
      );
    }

    return (
      <button
        key={seat.seat_number}
        type="button"
        disabled={disabled}
        onClick={() => handleSeatClick(seat)}
        className={`relative rounded-2xl border-2 px-2 py-2.5 min-h-[4.35rem] flex flex-col items-center justify-center text-center gap-1 transition-all shadow-2xs ${
          disabled ? 'cursor-default' : 'cursor-pointer active:scale-95'
        } ${bgClass} ${borderClass} ${textClass}`}
      >
        <div className="flex items-center justify-center gap-1">
          {badgeNode}
        </div>
        <span className="text-[11px] font-black leading-tight tracking-tight">
          {labelMain}
        </span>
        <span className={`text-[10px] font-bold leading-none truncate max-w-full ${isUserOwned ? 'text-white/90' : 'opacity-75'}`}>
          {labelSub}
        </span>

        {mode === 'driver' && isAppLocked && (
          <span
            title={tr(lang, 'Booked & locked via app', 'ایپ بکنگ سے محفوظ')}
            className="pr-no-recolor absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#111216] text-[#F2C94C] border border-[#D4A017] flex items-center justify-center"
          >
            <Lock className="w-2.5 h-2.5" />
          </span>
        )}
      </button>
    );
  };

  if (mode === 'compact') {
    return (
      <div
        className={`relative rounded-2xl border p-2 w-28 shrink-0 ${
          dark ? 'bg-[#12141B] border-white/15' : 'bg-[#F8FAFC] border-[#CBD5E1]'
        }`}
      >
        <div className="grid grid-cols-2 gap-1 mb-1">
          <div
            className={`rounded-lg border px-1 py-1.5 flex items-center justify-center ${
              dark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-[#E2E8F0] border-[#94A3B8] text-[#334155]'
            }`}
          >
            <Lock className="w-2.5 h-2.5" />
          </div>
          {frontSeat ? renderSeatTile(frontSeat) : <div />}
        </div>
        {rearRows.length > 0 && (
          <div className="space-y-1">
            {rearRows.slice(0, 2).map((row, idx) => (
              <div key={idx} className={`grid gap-1 ${colsPerRow === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {row.map((seat) => renderSeatTile(seat))}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? `p-3.5 sm:p-4 space-y-3 ${dark ? 'text-white' : 'text-[#0F172A]'}`
          : `rounded-2xl border p-3.5 sm:p-4 space-y-3 ${
              dark ? 'bg-[#141720] border-white/12 text-white' : 'bg-white border-[#E2E8F0] text-[#0F172A]'
            }`
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs sm:text-sm font-black tracking-tight flex items-center gap-1.5">
          <Users className="w-4 h-4 text-[#2563EB]" />
          <span>
            {title ||
              tr(
                lang,
                `Vehicle Seats (${count + (!isSmallNonCar ? 1 : 0)} Seats)`,
                `گاڑی کی نشستیں (${count + (!isSmallNonCar ? 1 : 0)} سیٹیں)`
              )}
          </span>
        </h4>
        <span
          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
            dark ? 'bg-white/10 text-zinc-200' : 'bg-[#F1F5F9] text-[#334155]'
          }`}
        >
          {gridSeats.filter((s) => s.status === 'available').length}/{count}{' '}
          {tr(lang, 'Empty', 'خالی')}
        </span>
      </div>

      {/* Male / Female Toggle for Passenger Selection */}
      {mode === 'booking' && showGenderToggle && onChangePassengerGender && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangePassengerGender('gents')}
            className={`pr-no-recolor min-h-[42px] py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              passengerGender === 'gents'
                ? 'bg-[#2563EB] border-[#1D4ED8] text-white shadow-xs'
                : dark
                ? 'bg-[#1A202E] border-white/15 text-zinc-300'
                : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Male (Blue)', 'میل (نیلی)')}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangePassengerGender('ladies')}
            className={`pr-no-recolor min-h-[42px] py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              passengerGender === 'ladies'
                ? 'bg-[#DB2777] border-[#BE185D] text-white shadow-xs'
                : dark
                ? 'bg-[#261623] border-white/15 text-pink-200'
                : 'bg-[#FDF2F8] border-[#FBCFE8] text-[#9D174D]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Female (Pink)', 'فیمیل (پنک)')}</span>
          </button>
        </div>
      )}

      {/* Driver Brush Controls */}
      {mode === 'driver' && (
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setDriverBrush('ladies')}
            className={`pr-no-recolor py-2 px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 ${
              driverBrush === 'ladies'
                ? 'bg-[#DB2777] border-[#BE185D] text-white'
                : 'bg-[#FDF2F8] border-[#F9A8D4] text-[#9D174D]'
            }`}
          >
            <span>{tr(lang, 'Female', 'فیمیل')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDriverBrush('gents')}
            className={`pr-no-recolor py-2 px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 ${
              driverBrush === 'gents'
                ? 'bg-[#16A34A] border-[#15803D] text-white'
                : 'bg-[#DCFCE7] border-[#86EFAC] text-[#166534]'
            }`}
          >
            <span>{tr(lang, 'Booked', 'بک شدہ')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDriverBrush('available')}
            className={`pr-no-recolor py-2 px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 ${
              driverBrush === 'available'
                ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
                : 'bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]'
            }`}
          >
            <span>{tr(lang, 'Empty', 'خالی')}</span>
          </button>
        </div>
      )}

      {/* Stylized Top-Down Car Frame + Windshield + Mirrors */}
      <div className="relative px-3 pt-2 pb-1">
        {/* Left & Right Side Mirrors */}
        <div
          aria-hidden="true"
          className={`hidden sm:block absolute left-0 top-12 w-3.5 h-7 rounded-l-lg border ${
            dark ? 'bg-[#1E2430] border-white/15' : 'bg-[#F1F5F9] border-[#CBD5E1]'
          }`}
        />
        <div
          aria-hidden="true"
          className={`hidden sm:block absolute right-0 top-12 w-3.5 h-7 rounded-r-lg border ${
            dark ? 'bg-[#1E2430] border-white/15' : 'bg-[#F1F5F9] border-[#CBD5E1]'
          }`}
        />

        <div
          className={`relative rounded-[28px] border-2 px-3 pt-3 pb-3.5 space-y-3 overflow-hidden ${
            dark ? 'bg-[#0F1219] border-white/15' : 'bg-[#F8FAFC] border-[#CBD5E1]'
          }`}
        >
          {/* Curved Windshield Hood + Steering Indicator */}
          <div className="relative flex items-center justify-between px-4 pb-1">
            <div
              className={`w-full h-5 rounded-t-[20px] border-t-2 border-x ${
                dark
                  ? 'bg-gradient-to-b from-sky-950/50 to-transparent border-sky-400/30'
                  : 'bg-gradient-to-b from-[#E2E8F0]/90 to-transparent border-[#CBD5E1]'
              }`}
            />
          </div>

          {/* Front Cabin Row: Driver (Locked) w/ Steering Icon + Front Passenger Seat */}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className={`rounded-2xl border-2 px-2 py-2.5 min-h-[4.35rem] flex flex-col items-center justify-center text-center gap-1 ${
                dark
                  ? 'bg-[#1E2430] border-white/15 text-zinc-200'
                  : 'bg-[#E2E8F0] border-[#94A3B8] text-[#334155]'
              }`}
            >
              <div className="flex items-center justify-center gap-1">
                {/* Inline Steering Wheel SVG */}
                <svg
                  viewBox="0 0 24 24"
                  className="w-4 h-4 opacity-80"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                >
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="2.2" />
                  <path d="M3.5 11h6.3M14.2 11h6.3M12 14.2V21" />
                </svg>
                <Lock className="w-3 h-3 opacity-80" />
              </div>
              <span className="text-[11px] font-black leading-tight">
                {tr(lang, 'Driver', 'ڈرائیور')}
              </span>
              <span className="text-[10px] font-bold opacity-75 leading-none">
                {tr(lang, '(Locked)', '(مقفل)')}
              </span>
            </div>

            {frontSeat ? renderSeatTile(frontSeat) : <div />}
          </div>

          {/* Rear Seats */}
          {rearRows.length > 0 && (
            <div className="space-y-2.5">
              {rearRows.map((rowSeats, rIdx) => (
                <div
                  key={rIdx}
                  className={`grid gap-2 ${colsPerRow === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}
                >
                  {rowSeats.map((seat) => renderSeatTile(seat))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Legend (Matching Mockups 4 & 5) */}
      <div
        className={`flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 pt-1 text-[11px] font-bold ${
          dark ? 'text-zinc-300' : 'text-[#475569]'
        }`}
      >
        <span className="inline-flex items-center gap-1">
          <span className="w-3.5 h-3.5 rounded-full bg-[#94A3B8] text-white flex items-center justify-center">
            <Lock className="w-2 h-2" />
          </span>
          {tr(lang, 'Driver', 'ڈرائیور')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-3.5 h-3.5 rounded-full bg-[#16A34A] text-white flex items-center justify-center">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </span>
          {tr(lang, 'Booked', 'بک شدہ')}
        </span>
        {(bookedByUserSeats.length > 0 || selectedSeats.length > 0) && (
          <span className="inline-flex items-center gap-1">
            <span className="w-3.5 h-3.5 rounded-full bg-[#2563EB] text-white flex items-center justify-center">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
            {tr(lang, 'Your Seat', 'آپ کی نشست')}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="w-3.5 h-3.5 rounded-full bg-[#DBEAFE] border border-[#60A5FA] text-[#2563EB] flex items-center justify-center">
            <Plus className="w-2.5 h-2.5 stroke-[3]" />
          </span>
          {tr(lang, 'Male', 'میل')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-3.5 h-3.5 rounded-full bg-[#FCE7F3] border border-[#F472B6] text-[#DB2777] flex items-center justify-center">
            <UserCheck className="w-2 h-2" />
          </span>
          {tr(lang, 'Female', 'فیمیل')}
        </span>
      </div>
    </div>
  );
};
