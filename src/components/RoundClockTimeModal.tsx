import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronLeft, Clock, X } from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { useInAppBackHandler } from '../utils/inAppHistory';

export interface ClockTimeValue {
  hour: number; // 1..12
  minute: number; // 0..59
  ampm: 'AM' | 'PM';
}

interface RoundClockTimeModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  value: ClockTimeValue;
  lang: Language;
  onConfirm: (next: ClockTimeValue) => void;
  onClose: () => void;
}

const HOUR_NUMBERS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const MINUTE_NUMBERS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const;

const DIAL_SIZE = 256;
const DIAL_CENTER = DIAL_SIZE / 2;
const BUTTON_RADIUS = 96;
const HAND_LENGTH = 76;

export const RoundClockTimeModal: React.FC<RoundClockTimeModalProps> = ({
  open,
  title,
  subtitle,
  value,
  lang,
  onConfirm,
  onClose,
}) => {
  const [step, setStep] = useState<'hour' | 'minute'>('hour');
  const [draftHour, setDraftHour] = useState<number>(value.hour);
  const [draftMinute, setDraftMinute] = useState<number>(value.minute);
  const [draftAmpm, setDraftAmpm] = useState<'AM' | 'PM'>(value.ampm);
  const transitionTimerRef = useRef<number | null>(null);

  useInAppBackHandler(open, onClose);

  useEffect(() => {
    if (open) {
      setStep('hour');
      setDraftHour(value.hour);
      setDraftMinute(value.minute);
      setDraftAmpm(value.ampm);
    }
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
    };
  }, [open, value.hour, value.minute, value.ampm]);

  const clearPendingTimer = () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  };

  const handleSelectHour = (h: number) => {
    clearPendingTimer();
    setDraftHour(h);
    transitionTimerRef.current = window.setTimeout(() => {
      setStep('minute');
      transitionTimerRef.current = null;
    }, 220);
  };

  const handleSelectMinute = (m: number) => {
    clearPendingTimer();
    setDraftMinute(m);
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null;
      onConfirm({ hour: draftHour, minute: m, ampm: draftAmpm });
      onClose();
    }, 200);
  };

  const handleDoneNow = () => {
    clearPendingTimer();
    onConfirm({ hour: draftHour, minute: draftMinute, ampm: draftAmpm });
    onClose();
  };

  const handAngleDeg =
    step === 'hour' ? (draftHour % 12) * 30 : (draftMinute % 60) * 6;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-pr-modal="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[125] bg-black/65 backdrop-blur-[3px] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[336px] rounded-[28px] border-2 border-[#DBA92F]/80 bg-white dark:bg-[#13151D] text-[#0D0D10] dark:text-white shadow-[0_26px_70px_rgba(0,0,0,0.48)] overflow-hidden"
          >
            {/* TOP HEADER + DIGITAL READOUT */}
            <div className="px-4 pt-3.5 pb-3 bg-gradient-to-b from-[#FFF9E8] to-white dark:from-[#1B1E2A] dark:to-[#13151D] border-b border-[#EDE4C8] dark:border-zinc-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="pr-no-recolor w-8 h-8 rounded-full bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[13.5px] font-black leading-tight truncate">{title}</h3>
                    <p className="text-[10.5px] font-bold text-[#9A6E08] dark:text-[#F1CA64] leading-tight truncate">
                      {subtitle ||
                        (step === 'hour'
                          ? tr(lang, 'Step 1: Tap Hour', 'پہلے گھنٹہ منتخب کریں')
                          : tr(lang, 'Step 2: Tap Minute (auto-saves)', 'اب منٹ منتخب کریں (خود سیو ہوگا)'))}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={tr(lang, 'Close clock', 'گھڑی بند کریں')}
                  className="pr-no-3d w-8 h-8 rounded-full border border-[#DDD5C1] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer hover:border-[#DBA92F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* INTERACTIVE DIGITAL CLOCK DISPLAY + AM/PM */}
              <div dir="ltr" className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingTimer();
                      setStep('hour');
                    }}
                    className={`pr-no-3d min-w-[66px] h-12 px-2.5 rounded-2xl border-2 font-mono text-2xl font-black tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                      step === 'hour'
                        ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-md scale-[1.03]'
                        : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-zinc-200 hover:border-[#DBA92F]'
                    }`}
                  >
                    {String(draftHour).padStart(2, '0')}
                  </button>
                  <span className="font-mono text-2xl font-black text-[#9A6E08] dark:text-[#F5D680] select-none">
                    :
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingTimer();
                      setStep('minute');
                    }}
                    className={`pr-no-3d min-w-[66px] h-12 px-2.5 rounded-2xl border-2 font-mono text-2xl font-black tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                      step === 'minute'
                        ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] text-[#F5D680] shadow-md scale-[1.03]'
                        : 'bg-ds-surface-alt dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-zinc-200 hover:border-[#DBA92F]'
                    }`}
                  >
                    {String(draftMinute).padStart(2, '0')}
                  </button>
                </div>

                {/* AM / PM TOGGLE */}
                <div className="grid grid-cols-1 gap-1 p-1 rounded-2xl bg-[#EFE8D5] dark:bg-zinc-900 border border-[#D8CEB3] dark:border-zinc-700">
                  {(['AM', 'PM'] as const).map((period) => {
                    const active = draftAmpm === period;
                    return (
                      <button
                        key={period}
                        type="button"
                        onClick={() => setDraftAmpm(period)}
                        className={`pr-no-3d px-3 py-1 rounded-xl font-mono text-[11px] font-black leading-none transition-all cursor-pointer ${
                          active
                            ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-[#0D0D10] dark:hover:text-white'
                        }`}
                      >
                        {period}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* ROUND ANALOG CLOCK FACE */}
            <div className="py-5 px-4 flex flex-col items-center justify-center">
              <div
                dir="ltr"
                className="relative rounded-full border-2 border-[#DBA92F]/70 bg-gradient-to-b from-[#FFFDF7] to-[#F3ECDA] dark:from-[#1B1E2A] dark:to-[#11131B] shadow-[inset_0_2px_12px_rgba(13,13,16,0.08),0_10px_28px_rgba(219,169,47,0.16)] select-none"
                style={{ width: DIAL_SIZE, height: DIAL_SIZE }}
              >
                {/* Inner decorative ring */}
                <div className="pointer-events-none absolute inset-4 rounded-full border border-dashed border-[#D8C794]/60 dark:border-zinc-700/60" />

                {/* Rotating gold clock hand */}
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 origin-bottom transition-transform duration-200 ease-out"
                  style={{
                    width: 3,
                    height: HAND_LENGTH,
                    marginLeft: -1.5,
                    marginTop: -HAND_LENGTH,
                    transform: `rotate(${handAngleDeg}deg)`,
                  }}
                >
                  <div className="w-full h-full rounded-full bg-gradient-to-t from-[#0D0D10] via-[#DBA92F] to-[#F3CA52] dark:from-[#F5D680] dark:to-[#DBA92F]" />
                  <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#DBA92F] ring-2 ring-[#0D0D10] dark:ring-white shadow-sm" />
                </div>

                {/* Center pivot cap */}
                <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#0D0D10] dark:bg-[#F5D680] border-2 border-[#DBA92F] z-20 shadow-sm" />

                {/* 12 Circular Tactile Number Buttons */}
                {(step === 'hour' ? HOUR_NUMBERS : MINUTE_NUMBERS).map((num, idx) => {
                  const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
                  const x = DIAL_CENTER + BUTTON_RADIUS * Math.cos(angleRad);
                  const y = DIAL_CENTER + BUTTON_RADIUS * Math.sin(angleRad);
                  const isSelected =
                    step === 'hour' ? draftHour === num : draftMinute === num;
                  const labelText = step === 'hour' ? String(num) : String(num).padStart(2, '0');

                  return (
                    <button
                      key={`${step}-${num}`}
                      type="button"
                      onClick={() =>
                        step === 'hour' ? handleSelectHour(num) : handleSelectMinute(num)
                      }
                      style={{
                        left: x,
                        top: y,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className={`pr-no-3d absolute z-10 w-[42px] h-[42px] rounded-full font-mono text-[14px] font-black tabular-nums flex items-center justify-center transition-all duration-150 cursor-pointer active:scale-90 ${
                        isSelected
                          ? 'pr-no-recolor bg-[#0D0D10] text-[#F5D680] border-2 border-[#DBA92F] shadow-[0_6px_16px_rgba(219,169,47,0.45)] scale-110'
                          : 'bg-white/95 dark:bg-[#232736] text-[#0D0D10] dark:text-zinc-100 border border-[#DFD5BC] dark:border-zinc-700 shadow-xs hover:border-[#DBA92F] hover:bg-[#FFF6DA] dark:hover:bg-[#2D3245]'
                      }`}
                    >
                      {labelText}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FOOTER ACTIONS */}
            <div className="px-4 pb-3.5 pt-2 border-t border-[#EFE8D5] dark:border-zinc-800 flex items-center justify-between gap-2 bg-[#FCFBF7] dark:bg-[#101219]">
              {step === 'minute' ? (
                <button
                  type="button"
                  onClick={() => {
                    clearPendingTimer();
                    setStep('hour');
                  }}
                  className="pr-no-3d min-h-[38px] px-3 rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-extrabold text-[#0D0D10] dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                  <span>{tr(lang, 'Hour', 'گھنٹہ')}</span>
                </button>
              ) : (
                <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Tap hour → minute', 'گھنٹہ پھر منٹ دبائیں')}
                </span>
              )}

              <button
                type="button"
                onClick={handleDoneNow}
                className="pr-no-3d pr-no-recolor min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] font-black text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                <span>{tr(lang, 'Set Time', 'ٹائم سیٹ کریں')}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
