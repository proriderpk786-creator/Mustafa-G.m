import React, { useState } from 'react';
import { Check, Lock, ShieldCheck, UserCheck, X } from 'lucide-react';
import { tr } from '../i18n/translations';
import type { DriverRouteSeat, Language, SeatGender } from '../types';

interface SeatMapSelectorProps {
  seats: DriverRouteSeat[];
  totalSeats?: number;
  lang?: Language;
  mode: 'driver' | 'passenger' | 'readonly';
  selectedSeats?: number[];
  onChangeSelectedSeats?: (seatNumbers: number[]) => void;
  passengerGender?: SeatGender;
  onChangePassengerGender?: (gender: SeatGender) => void;
  onDriverToggleSeat?: (seatNumber: number, nextStatus: 'available' | 'booked', gender: SeatGender | null) => void;
  showPassengerNames?: boolean;
  dark?: boolean;
  compact?: boolean;
  flat?: boolean;
}

export function normalizeSeatGrid(seats: DriverRouteSeat[], totalSeats?: number): DriverRouteSeat[] {
  const count = Math.max(1, Math.min(28, Number(totalSeats || seats?.length || 4)));
  const out: DriverRouteSeat[] = [];
  for (let n = 1; n <= count; n += 1) {
    const found = Array.isArray(seats) ? seats.find((s) => Number(s.seat_number) === n) : undefined;
    out.push(
      found
        ? {
            ...found,
            seat_number: n,
            label: found.label || (n === 1 ? 'Front Seat' : `Seat ${n}`),
            row_position: found.row_position || (n === 1 ? 'front' : n <= 4 ? 'middle' : 'rear'),
          }
        : {
            seat_number: n,
            label: n === 1 ? 'Front Seat' : `Seat ${n}`,
            row_position: n === 1 ? 'front' : n <= 4 ? 'middle' : 'rear',
            status: 'available',
            gender: null,
          }
    );
  }
  return out;
}

export const SeatMapSelector: React.FC<SeatMapSelectorProps> = ({
  seats,
  totalSeats,
  lang = 'en',
  mode,
  selectedSeats = [],
  onChangeSelectedSeats,
  passengerGender = 'gents',
  onChangePassengerGender,
  onDriverToggleSeat,
  showPassengerNames = false,
  dark = false,
  compact = false,
  flat = false,
}) => {
  const [driverBrush, setDriverBrush] = useState<'ladies' | 'gents' | 'available'>('ladies');
  const gridSeats = normalizeSeatGrid(seats, totalSeats);

  const availableCount = gridSeats.filter((s) => s.status === 'available').length;
  const ladiesCount = gridSeats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
  const gentsCount = gridSeats.filter((s) => s.status === 'booked' && s.gender === 'gents').length;

  const frontSeat = gridSeats[0] || null;
  const rearSeats = gridSeats.slice(1);
  const colsPerRow = gridSeats.length <= 4 ? 3 : gridSeats.length <= 7 ? 3 : 4;
  const rearRows: DriverRouteSeat[][] = [];
  for (let i = 0; i < rearSeats.length; i += colsPerRow) {
    rearRows.push(rearSeats.slice(i, i + colsPerRow));
  }

  const handleSeatPress = (seat: DriverRouteSeat) => {
    if (mode === 'readonly') return;

    if (mode === 'driver') {
      if (!onDriverToggleSeat) return;
      if (seat.booking_id || seat.seat_booking_id) return; // app-confirmed booking cannot be overwritten manually
      if (driverBrush === 'available') {
        onDriverToggleSeat(seat.seat_number, 'available', null);
      } else {
        // Clicking an already matching booked seat clears it back to available cleanly
        if (seat.status === 'booked' && seat.gender === driverBrush) {
          onDriverToggleSeat(seat.seat_number, 'available', null);
        } else {
          onDriverToggleSeat(seat.seat_number, 'booked', driverBrush);
        }
      }
      return;
    }

    if (mode === 'passenger') {
      if (seat.status !== 'available' || !onChangeSelectedSeats) return;
      const exists = selectedSeats.includes(seat.seat_number);
      if (exists) {
        onChangeSelectedSeats(selectedSeats.filter((n) => n !== seat.seat_number));
      } else {
        onChangeSelectedSeats([...selectedSeats, seat.seat_number].sort((a, b) => a - b));
      }
    }
  };

  const renderSeatButton = (seat: DriverRouteSeat) => {
    const isBooked = seat.status === 'booked';
    const isLadies = isBooked && seat.gender === 'ladies';
    const isGents = isBooked && seat.gender === 'gents';
    const isAppLocked = Boolean(seat.booking_id || seat.seat_booking_id);
    const isSelected = mode === 'passenger' && selectedSeats.includes(seat.seat_number);

    let cardClass = '';
    if (isSelected) {
      cardClass =
        passengerGender === 'ladies'
          ? 'pr-no-recolor bg-pink-600 text-white border-pink-800 ring-2 ring-ds-gold-bright shadow-md'
          : 'pr-no-recolor bg-blue-600 text-white border-blue-800 ring-2 ring-ds-gold-bright shadow-md';
    } else if (isLadies) {
      cardClass = 'pr-no-recolor bg-pink-500/20 border-pink-600 text-pink-950 dark:text-pink-100 shadow-2xs';
    } else if (isGents) {
      cardClass = 'pr-no-recolor bg-blue-500/20 border-blue-600 text-blue-950 dark:text-blue-100 shadow-2xs';
    } else if (passengerGender === 'ladies' && mode === 'passenger') {
      cardClass = dark
        ? 'bg-pink-950/35 border-pink-500/75 text-pink-200 hover:border-pink-400 hover:bg-pink-900/45'
        : 'bg-pink-50/80 border-pink-400 text-pink-900 hover:border-pink-600 hover:bg-pink-100/80';
    } else if (mode === 'passenger') {
      cardClass = dark
        ? 'bg-blue-950/35 border-blue-500/75 text-blue-200 hover:border-blue-400 hover:bg-blue-900/45'
        : 'bg-blue-50/80 border-blue-400 text-blue-900 hover:border-blue-600 hover:bg-blue-100/80';
    } else {
      cardClass = dark
        ? 'bg-ds-obsidian-elevated border-emerald-500/75 text-emerald-300 hover:border-ds-gold-bright hover:bg-[#1E1D15]'
        : 'bg-white border-emerald-500/80 text-emerald-900 hover:border-ds-gold hover:bg-amber-50/40';
    }

    const disabled =
      mode === 'readonly' ||
      (mode === 'passenger' && isBooked) ||
      (mode === 'driver' && isAppLocked);

    return (
      <button
        key={seat.seat_number}
        type="button"
        disabled={disabled}
        onClick={() => handleSeatPress(seat)}
        className={`relative rounded-xl border-2 transition-all flex flex-col items-center justify-center text-center ${
          compact ? 'px-2 py-2 min-h-ds-cta' : 'px-2.5 py-2.5 min-h-[4.125rem]'
        } ${disabled ? 'cursor-default' : 'cursor-pointer active:scale-95'} ${cardClass}`}
      >
        <div className="flex items-center justify-center gap-1.5">
          <span className="font-mono text-ds-micro font-black leading-none">
            #{seat.seat_number}
          </span>
          {isBooked || isSelected ? (
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center ${
                isSelected
                  ? 'bg-white/25 text-white'
                  : isLadies
                  ? 'bg-pink-600 text-white'
                  : 'bg-blue-600 text-white'
              }`}
            >
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
          ) : (
            <span
              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                mode === 'passenger'
                  ? passengerGender === 'ladies'
                    ? 'border-pink-600 text-pink-600 dark:border-pink-400 dark:text-pink-300'
                    : 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-300'
                  : 'border-emerald-600 text-emerald-600 dark:border-emerald-400 dark:text-emerald-300'
              }`}
            >
              <X className="w-2.5 h-2.5 stroke-[3]" />
            </span>
          )}
        </div>

        <span className="text-ds-2xs font-extrabold leading-tight mt-1 truncate max-w-full">
          {isSelected
            ? tr(lang, 'Selected', 'منتخب شدہ')
            : isLadies
            ? tr(lang, 'Female ✓', 'فیمیل ✓')
            : isGents
            ? tr(lang, 'Male ✓', 'میل ✓')
            : tr(lang, 'Open ×', 'خالی ×')}
        </span>

        {seat.seat_number === 1 && (
          <span className={`text-ds-3xs font-bold opacity-80 ${isSelected ? 'text-white' : ''}`}>
            {tr(lang, 'Front', 'فرنٹ')}
          </span>
        )}

        {showPassengerNames && isBooked && seat.passenger_name && (
          <span className="text-ds-3xs font-semibold truncate max-w-[4.875rem] mt-0.5 opacity-90">
            {seat.passenger_name}
          </span>
        )}

        {mode === 'driver' && isAppLocked && (
          <span
            title={tr(lang, 'Booked & locked via app payment', 'ایپ پیمنٹ سے بک شدہ')}
            className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-ds-obsidian text-ds-gold-bright border border-ds-gold flex items-center justify-center"
          >
            <Lock className="w-2.5 h-2.5" />
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      style={!dark && !flat ? { backgroundColor: '#FFFFFF' } : undefined}
      className={
        flat
          ? `space-y-3 ${dark ? 'text-white' : 'text-ds-text'}`
          : `pr-raised-card rounded-2xl border p-3 sm:p-4 space-y-3 ${
              dark ? 'bg-ds-obsidian-soft border-white/15 text-white' : 'bg-white border-zinc-200 text-ds-text'
            }`
      }
    >
      {/* Top Legend & Live Counts */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-ds-2xs font-bold">
          <span className="pr-no-recolor inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-emerald-500/80 text-emerald-900">
            <X className="w-3 h-3 text-emerald-700 stroke-[3]" />
            {tr(lang, `Open (${availableCount})`, `خالی (${availableCount})`)}
          </span>
          <span className="pr-no-recolor inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-100 border border-pink-500 text-pink-950">
            <Check className="w-3 h-3 text-pink-700 stroke-[3]" />
            {tr(lang, `Female (${ladiesCount})`, `فیمیل (${ladiesCount})`)}
          </span>
          <span className="pr-no-recolor inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 border border-blue-500 text-blue-950">
            <Check className="w-3 h-3 text-blue-700 stroke-[3]" />
            {tr(lang, `Male (${gentsCount})`, `میل (${gentsCount})`)}
          </span>
        </div>
        <span className="text-ds-2xs font-mono font-bold opacity-75">
          {tr(lang, `${gridSeats.length}-Seat Cabin`, `${gridSeats.length} سیٹ گاڑی`)}
        </span>
      </div>

      {/* Mode Specific Controls */}
      {mode === 'driver' && (
        <div
          className={
            flat
              ? 'space-y-1.5'
              : `rounded-xl border p-2.5 space-y-2 ${
                  dark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-zinc-50 border-zinc-200'
                }`
          }
        >
          <p className={`text-[11px] font-semibold ${dark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            {tr(
              lang,
              'Choose status, then tap any seat below:',
              'اسٹیٹس چنیں اور نیچے کسی بھی سیٹ پر کلک کریں:'
            )}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setDriverBrush('ladies')}
              className={`pr-no-recolor py-2 px-2 rounded-xl border text-ds-micro font-extrabold flex items-center justify-center gap-1 transition-all ${
                driverBrush === 'ladies'
                  ? 'bg-pink-600 border-pink-700 text-white shadow-xs'
                  : 'bg-pink-50 border-pink-300 text-pink-900 hover:bg-pink-100'
              }`}
            >
              <Check className="w-3 h-3" />
              <span>{tr(lang, 'Female', 'فیمیل')}</span>
            </button>
            <button
              type="button"
              onClick={() => setDriverBrush('gents')}
              className={`pr-no-recolor py-2 px-2 rounded-xl border text-ds-micro font-extrabold flex items-center justify-center gap-1 transition-all ${
                driverBrush === 'gents'
                  ? 'bg-blue-600 border-blue-700 text-white shadow-xs'
                  : 'bg-blue-50 border-blue-300 text-blue-900 hover:bg-blue-100'
              }`}
            >
              <Check className="w-3 h-3" />
              <span>{tr(lang, 'Male', 'میل')}</span>
            </button>
            <button
              type="button"
              onClick={() => setDriverBrush('available')}
              className={`pr-no-recolor py-2 px-2 rounded-xl border text-ds-micro font-extrabold flex items-center justify-center gap-1 transition-all ${
                driverBrush === 'available'
                  ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
              }`}
            >
              <span>{tr(lang, 'Open ×', 'خالی ×')}</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'passenger' && (
        <div className={`rounded-xl border p-2.5 space-y-2 ${dark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-zinc-50 border-zinc-200'}`}>
          <p className={`text-ds-micro font-bold ${dark ? 'text-zinc-200' : 'text-ds-text'}`}>
            {tr(
              lang,
              '1. Select Female (Pink) or Male (Blue) · 2. Tap Available Seat(s):',
              '1. فیمیل (پنک) یا میل (نیلی) منتخب کریں · 2. خالی سیٹ پر کلک کریں:'
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangePassengerGender?.('ladies')}
              className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                passengerGender === 'ladies'
                  ? 'bg-pink-600 border-pink-700 text-white shadow-sm'
                  : dark
                  ? 'bg-[#1F1620] border-pink-500/40 text-pink-300'
                  : 'bg-pink-50 border-pink-300 text-pink-900 hover:bg-pink-100'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Female Seat (Pink ✓)', 'فیمیل سیٹ (پنک ✓)')}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangePassengerGender?.('gents')}
              className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                passengerGender === 'gents'
                  ? 'bg-blue-600 border-blue-700 text-white shadow-sm'
                  : dark
                  ? 'bg-[#151A24] border-blue-500/40 text-blue-300'
                  : 'bg-blue-50 border-blue-300 text-blue-900 hover:bg-blue-100'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Male Seat (Blue ✓)', 'میل سیٹ (نیلی ✓)')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Vehicle Cabin Layout */}
      <div
        className={`rounded-2xl border p-2.5 sm:p-3 space-y-2.5 ${
          flat
            ? dark
              ? 'bg-ds-obsidian-elevated border-white/12'
              : 'bg-[#FAF9F5] border-[#EAE3D2]'
            : dark
            ? 'bg-ds-obsidian border-white/20 border-2'
            : 'bg-white border-zinc-300 border-2'
        }`}
      >
        {/* Front Cabin Row: Driver + Front Seat #1 */}
        <div className={`grid grid-cols-2 gap-2.5 pb-2 border-b border-dashed ${dark ? 'border-white/15' : 'border-zinc-300'}`}>
          <div
            className={`rounded-xl border px-2.5 py-2 flex items-center justify-center gap-2 ${
              dark ? 'bg-zinc-900 border-white/15 text-zinc-200' : 'bg-zinc-100 border-zinc-300 text-zinc-800'
            }`}
          >
            <ShieldCheck className={`w-4 h-4 shrink-0 ${dark ? 'text-white' : 'text-ds-text'}`} />
            <div className="text-left min-w-0">
              <div className="text-ds-2xs font-black uppercase tracking-wide truncate">
                {tr(lang, 'Driver', 'ڈرائیور')}
              </div>
              <div className="text-ds-3xs text-zinc-500 font-semibold">
                {tr(lang, 'Steering', 'اسٹیئرنگ')}
              </div>
            </div>
          </div>

          {frontSeat ? renderSeatButton(frontSeat) : <div />}
        </div>

        {/* Rear Rows */}
        {rearRows.length > 0 && (
          <div className="space-y-2">
            {rearRows.map((rowSeats, rIdx) => (
              <div
                key={rIdx}
                className={`grid gap-2 ${colsPerRow === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}
              >
                {rowSeats.map((seat) => renderSeatButton(seat))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
