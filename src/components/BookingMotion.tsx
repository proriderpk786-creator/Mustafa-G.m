import React from 'react';
import { AnimatePresence, motion, type Transition, type Variants } from 'motion/react';
import { ArrowRight, CheckCircle2, Clock, Sparkles, X, XCircle } from 'lucide-react';
import { tr, trBookingStatus } from '../i18n/translations';
import type { Language } from '../types';

export const BOOKING_CARD_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.85,
};

export const bookingCardVariants: Variants = {
  initial: {
    opacity: 0,
    y: 16,
    scale: 0.97,
  },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
  },
  exit: {
    opacity: 0,
    y: -10,
    scale: 0.96,
    transition: {
      duration: 0.2,
      ease: 'easeInOut',
    },
  },
};

export type BookingStageBucket = 'pending' | 'active' | 'completed' | 'cancelled';

export function resolveBookingStageBucket(status?: string): BookingStageBucket {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'completed';
  if (s === 'cancelled') return 'cancelled';
  if (['confirmed', 'accepted', 'assigned', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(s)) {
    return 'active';
  }
  return 'pending';
}

export const AnimatedStatusBadge: React.FC<{
  status: string;
  lang?: Language;
  className?: string;
}> = ({ status, lang = 'en', className = '' }) => {
  const bucket = resolveBookingStageBucket(status);

  const badgeTone =
    bucket === 'pending'
      ? 'bg-amber-100 text-amber-800 border border-amber-300'
      : bucket === 'active'
      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
      : bucket === 'completed'
      ? 'bg-zinc-900 text-ds-gold-bright border border-ds-gold/60'
      : 'bg-red-100 text-red-700 border border-red-200';

  const dotColor =
    bucket === 'pending'
      ? 'bg-amber-500'
      : bucket === 'active'
      ? 'bg-emerald-500'
      : bucket === 'completed'
      ? 'bg-ds-gold-bright'
      : 'bg-red-500';

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={String(status || 'searching').toLowerCase()}
        initial={{ opacity: 0, y: -5, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 5, scale: 0.9 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-ds-2xs font-bold uppercase ${badgeTone} ${className}`}
      >
        <span className="relative flex h-1.5 w-1.5 shrink-0">
          {(bucket === 'pending' || bucket === 'active') && (
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${dotColor}`}
            />
          )}
          <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${dotColor}`} />
        </span>
        <span>{trBookingStatus(lang, status)}</span>
      </motion.span>
    </AnimatePresence>
  );
};

export interface BookingTransitionEvent {
  id: string;
  bookingId: string;
  fromStage: BookingStageBucket;
  toStage: BookingStageBucket;
  rawStatus: string;
}

export const BookingStateShiftBanner: React.FC<{
  event: BookingTransitionEvent | null;
  lang?: Language;
  onAction?: (targetStage: BookingStageBucket) => void;
  onDismiss: () => void;
}> = ({ event, lang = 'en', onAction, onDismiss }) => {
  const stageLabel = (stage: BookingStageBucket) => {
    if (stage === 'pending') return tr(lang, 'Pending', 'پینڈنگ');
    if (stage === 'active') return tr(lang, 'Active', 'ایکٹیو');
    if (stage === 'completed') return tr(lang, 'Completed', 'مکمل');
    return tr(lang, 'Cancelled', 'منسوخ');
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {event && (
        <motion.div
          key={event.id}
          initial={{ opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.97 }}
          transition={BOOKING_CARD_SPRING}
          className={`rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm ${
            event.toStage === 'active'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : event.toStage === 'completed'
              ? 'bg-ds-obsidian border-ds-gold text-white'
              : event.toStage === 'cancelled'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                event.toStage === 'active'
                  ? 'bg-emerald-600 text-white'
                  : event.toStage === 'completed'
                  ? 'bg-ds-gold-bright text-ds-text'
                  : event.toStage === 'cancelled'
                  ? 'bg-red-600 text-white'
                  : 'bg-amber-400 text-ds-text'
              }`}
            >
              {event.toStage === 'active' ? (
                <Sparkles className="w-4 h-4" />
              ) : event.toStage === 'completed' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : event.toStage === 'cancelled' ? (
                <XCircle className="w-4 h-4" />
              ) : (
                <Clock className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap text-xs font-extrabold">
                <span className="font-mono">{event.bookingId}</span>
                <span className="opacity-70">{stageLabel(event.fromStage)}</span>
                <ArrowRight className="w-3 h-3 shrink-0 rtl:rotate-180" />
                <span>{stageLabel(event.toStage)}</span>
              </div>
              <p
                className={`text-ds-micro mt-0.5 ${
                  event.toStage === 'completed' ? 'text-zinc-300' : 'opacity-85'
                }`}
              >
                {event.toStage === 'active'
                  ? tr(
                      lang,
                      'Ride confirmed and moved to Active status.',
                      'رائیڈ کنفرم ہو کر ایکٹیو حالت میں منتقل ہو گئی۔'
                    )
                  : event.toStage === 'completed'
                  ? tr(
                      lang,
                      'Trip completed and moved to Completed history.',
                      'سفر مکمل ہو کر مکمل ٹرپس میں منتقل ہو گیا۔'
                    )
                  : tr(
                      lang,
                      `Status updated to ${trBookingStatus(lang, event.rawStatus)}.`,
                      `حالت "${trBookingStatus(lang, event.rawStatus)}" میں تبدیل ہو گئی۔`
                    )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onAction && (
              <button
                type="button"
                onClick={() => onAction(event.toStage)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  event.toStage === 'completed'
                    ? 'bg-ds-gold-bright text-ds-text hover:bg-ds-gold-soft'
                    : event.toStage === 'active'
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-ds-obsidian text-white hover:bg-zinc-800'
                }`}
              >
                {tr(lang, `Open ${stageLabel(event.toStage)}`, `${stageLabel(event.toStage)} دیکھیں`)}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label={tr(lang, 'Dismiss status notice', 'نوٹس بند کریں')}
              className={`p-1 rounded-lg transition-colors ${
                event.toStage === 'completed' ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-black/10'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
