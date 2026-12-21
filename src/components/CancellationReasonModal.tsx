import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldAlert, X } from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Booking, Language, PublicConfig } from '../types';

export interface CancellationReasonOption {
  code: string;
  en: string;
  ur: string;
}

export const PASSENGER_CANCEL_REASONS: CancellationReasonOption[] = [
  {
    code: 'too_long_no_driver',
    en: 'Taking too long to find a Captain',
    ur: 'کیپٹن ملنے میں زیادہ دیر لگ رہی ہے',
  },
  {
    code: 'driver_demanded_extra_fare',
    en: 'Driver demanded extra payment / higher fare',
    ur: 'ڈرائیور نے زیادہ کرایہ / اضافی پیسے مانگے',
  },
  {
    code: 'driver_not_moving',
    en: 'Driver is not moving toward pickup / too slow',
    ur: 'ڈرائیور اپنی جگہ سے ہل نہیں رہا / دیر کر رہا ہے',
  },
  {
    code: 'want_different_vehicle',
    en: 'Want a different car / change vehicle',
    ur: 'مجھے یہ گاڑی نہیں چاہیے / گاڑی تبدیل کرنی ہے',
  },
  {
    code: 'location_issue',
    en: 'Pickup or drop-off location issue',
    ur: 'پِک اپ یا ڈراپ آف لوکیشن کا مسئلہ ہے',
  },
  {
    code: 'plans_changed',
    en: 'Plans changed / No longer need this ride',
    ur: 'پروگرام تبدیل ہو گیا / اب رائیڈ کی ضرورت نہیں',
  },
];

export const DRIVER_CANCEL_REASONS: CancellationReasonOption[] = [
  {
    code: 'passenger_unreachable',
    en: 'Passenger not answering call or messages',
    ur: 'مسافر کال یا میسج کا جواب نہیں دے رہا',
  },
  {
    code: 'pickup_location_issue',
    en: 'Wrong pickup pin or road inaccessible',
    ur: 'پِک اپ لوکیشن غلط ہے یا راستہ بند ہے',
  },
  {
    code: 'vehicle_issue',
    en: 'Vehicle mechanical, tyre, or fuel issue',
    ur: 'گاڑی میں فنی خرابی، پنکچر یا فیول کا مسئلہ ہے',
  },
  {
    code: 'heavy_traffic_blockage',
    en: 'Severe traffic jam / emergency blockage',
    ur: 'شدید ٹریفک جام یا ہنگامی رکاوٹ ہے',
  },
  {
    code: 'passenger_requested_cancel',
    en: 'Passenger asked to cancel / luggage or seats overload',
    ur: 'مسافر نے منسوخ کرنے کا کہا / مسافر یا سامان زیادہ ہے',
  },
];

function parseUtcTimestampMs(ts?: string | null): number | null {
  if (!ts) return null;
  const raw = String(ts).trim();
  if (!raw) return null;
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

interface CancellationReasonModalProps {
  isOpen: boolean;
  role: 'passenger' | 'partner';
  booking: Booking | null;
  config?: PublicConfig | null;
  lang: Language;
  busy?: boolean;
  onClose: () => void;
  onConfirmCancel: (reasonCode: string, reasonText: string) => Promise<void> | void;
}

export const CancellationReasonModal: React.FC<CancellationReasonModalProps> = ({
  isOpen,
  role,
  booking,
  config,
  lang,
  busy = false,
  onClose,
  onConfirmCancel,
}) => {
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isOpen) {
      setSelectedCode('');
      return;
    }
    const defaultCode =
      role === 'partner'
        ? DRIVER_CANCEL_REASONS[0].code
        : booking?.partner_id
        ? 'plans_changed'
        : PASSENGER_CANCEL_REASONS[0].code;
    setSelectedCode(defaultCode);
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, booking?.id, booking?.partner_id, role]);

  if (!isOpen || !booking) return null;

  const options = role === 'partner' ? DRIVER_CANCEL_REASONS : PASSENGER_CANCEL_REASONS;
  const selectedOption = options.find((o) => o.code === selectedCode) || options[0];

  const penaltyEnabled = config?.cancellationPenaltyEnabled !== false;
  const graceSec = Math.max(0, Number(config?.cancellationGraceSec ?? 10) || 10);
  const penaltyPkr = Math.max(0, Math.round(Number(config?.cancellationPenaltyPkr ?? 100) || 100));

  const hasAcceptedDriver = Boolean(booking.partner_id);
  const acceptedMs = parseUtcTimestampMs(booking.confirmed_at) ?? parseUtcTimestampMs(booking.created_at);
  const elapsedSec =
    hasAcceptedDriver && acceptedMs !== null ? Math.max(0, Math.floor((nowMs - acceptedMs) / 1000)) : 0;
  const remainingFreeSec = Math.max(0, graceSec - elapsedSec);

  const passengerWillIncurPenalty =
    role === 'passenger' && penaltyEnabled && hasAcceptedDriver && elapsedSec >= graceSec && penaltyPkr > 0;
  const passengerInGracePeriod =
    role === 'passenger' && penaltyEnabled && hasAcceptedDriver && elapsedSec < graceSec && penaltyPkr > 0;
  const driverWillIncurPenalty =
    role === 'partner' && penaltyEnabled && hasAcceptedDriver && penaltyPkr > 0;

  const willIncurPenalty = passengerWillIncurPenalty || driverWillIncurPenalty;

  return (
    <div
      className="pr-preserve-light fixed inset-0 z-[9998] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white text-ds-text border-2 border-ds-gold/50 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-ds-obsidian text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold truncate">
                {role === 'partner'
                  ? tr(lang, 'Cancel Accepted Ride', 'قبول شدہ رائیڈ منسوخ کریں')
                  : tr(lang, 'Cancel Ride Request', 'رائیڈ منسوخ کریں')}
              </h3>
              <p className="text-ds-micro text-zinc-400 truncate font-mono">{booking.id}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white shrink-0"
            aria-label={tr(lang, 'Close', 'بند کریں')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Dynamic Penalty / Grace Countdown Notice */}
          {willIncurPenalty ? (
            <div className="rounded-2xl border-2 border-red-400 bg-red-50 p-3.5 text-red-950 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-black text-red-700">
                <ShieldAlert className="w-4 h-4 shrink-0 text-red-600" />
                <span>
                  {tr(
                    lang,
                    `Rs. ${penaltyPkr} Cancellation Penalty Applies!`,
                    `خبردار: آپ کو ${penaltyPkr} روپے کی پینلٹی پڑے گی!`
                  )}
                </span>
              </div>
              <p className="text-xs leading-relaxed font-semibold text-red-900">
                {role === 'passenger'
                  ? tr(
                      lang,
                      `More than ${graceSec} seconds (${elapsedSec}s) have passed since Captain accepted your ride. Cancelling now charges a Rs. ${penaltyPkr} penalty.`,
                      `ڈرائیور کے رائیڈ قبول کرنے کے ${graceSec} سیکنڈ (${elapsedSec}s) گزر چکے ہیں۔ اب منسوخ کرنے پر تمہیں ${penaltyPkr} روپے کی پینلٹی پڑے گی۔`
                    )
                  : tr(
                      lang,
                      `Cancelling a ride after accepting it charges a Rs. ${penaltyPkr} penalty to your Partner Wallet.`,
                      `رائیڈ قبول کرنے کے بعد منسوخ کرنے پر آپ کے پارٹنر والیٹ سے ${penaltyPkr} روپے کی پینلٹی کاٹی جائے گی۔`
                    )}
              </p>
            </div>
          ) : passengerInGracePeriod ? (
            <div className="rounded-2xl border border-amber-400 bg-amber-50 p-3 text-amber-950 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed font-semibold">
                {tr(
                  lang,
                  `Free cancellation ends in ${remainingFreeSec}s. After ${graceSec} seconds of driver acceptance, a Rs. ${penaltyPkr} penalty will apply.`,
                  `مفت منسوخی ختم ہونے میں ${remainingFreeSec} سیکنڈ باقی ہیں۔ ${graceSec} سیکنڈ کے بعد منسوخ کرنے پر ${penaltyPkr} روپے کی پینلٹی پڑے گی۔`
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-900 flex items-center gap-2 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {tr(
                  lang,
                  'No penalty applies right now (before driver acceptance).',
                  'ابھی کوئی پینلٹی نہیں لگے گی (ڈرائیور قبول کرنے سے پہلے)۔'
                )}
              </span>
            </div>
          )}

          {/* Mandatory Reason Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-700">
              {tr(
                lang,
                'Why do you want to cancel? (Select 1 reason)',
                'آپ رائیڈ کیوں منسوخ کرنا چاہتے ہیں؟ (ایک وجہ منتخب کریں)'
              )}
            </label>
            <div className="space-y-2">
              {options.map((opt) => {
                const isSelected = selectedCode === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    disabled={busy}
                    onClick={() => setSelectedCode(opt.code)}
                    className={`pr-no-recolor w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-[#FFF7DC] border-ds-gold text-ds-text ring-2 ring-ds-gold/30'
                        : 'bg-white border-zinc-200 text-zinc-800 hover:border-ds-gold/60 hover:bg-zinc-50'
                    }`}
                  >
                    <span className="leading-snug">{lang === 'ur' ? opt.ur : opt.en}</span>
                    <span
                      className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected ? 'border-ds-gold bg-ds-gold' : 'border-zinc-300'
                      }`}
                    >
                      {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-ds-obsidian" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3.5 bg-zinc-50 border-t border-zinc-200 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="pr-no-recolor px-4 py-2.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-100 disabled:opacity-50"
          >
            {tr(lang, 'Keep Ride', 'رائیڈ جاری رکھیں')}
          </button>
          <button
            type="button"
            disabled={busy || !selectedOption}
            onClick={() => {
              if (!selectedOption) return;
              const label = lang === 'ur' ? `${selectedOption.en} (${selectedOption.ur})` : selectedOption.en;
              void onConfirmCancel(selectedOption.code, label);
            }}
            className="pr-no-recolor px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {willIncurPenalty
                ? tr(lang, `Confirm Cancel (Rs. ${penaltyPkr} Penalty)`, `منسوخ کریں (${penaltyPkr} روپے پینلٹی)`)
                : tr(lang, 'Confirm Cancellation', 'رائیڈ منسوخ کریں')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
