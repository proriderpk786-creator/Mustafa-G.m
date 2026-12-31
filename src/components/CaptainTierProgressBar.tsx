import React from 'react';
import { Award, Star, TrendingUp } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { CaptainTierId, CaptainTierInfo, Language } from '../types';
import { computeCaptainTierClient, getTierDisplayLabel } from '../utils/partnerTier';

interface CaptainTierProgressBarProps {
  completedTrips?: number | null;
  avgRating?: number | null;
  ratingCount?: number | null;
  precomputed?: CaptainTierInfo | null;
  lang?: Language;
  compact?: boolean;
  className?: string;
}

const MILESTONES: Array<{
  id: CaptainTierId;
  threshold: number;
  en: string;
  ur: string;
}> = [
  { id: 'bronze', threshold: 0, en: 'Bronze', ur: 'برونز' },
  { id: 'silver', threshold: 30, en: 'Silver', ur: 'سلور' },
  { id: 'gold', threshold: 60, en: 'Gold', ur: 'گولڈ' },
  { id: 'platinum', threshold: 85, en: 'Platinum', ur: 'پلاٹینم' },
];

const TIER_FILL_HEX: Record<CaptainTierId, string> = {
  bronze: '#D97706',
  silver: '#64748B',
  gold: '#F4C430',
  platinum: '#0EA5E9',
};

export const CaptainTierProgressBar: React.FC<CaptainTierProgressBarProps> = ({
  completedTrips = 0,
  avgRating = null,
  ratingCount = 0,
  precomputed = null,
  lang = 'en',
  compact = false,
  className = '',
}) => {
  const { isDark } = useTheme();
  const tierInfo = computeCaptainTierClient(completedTrips, avgRating, precomputed);
  const trips = Math.max(0, Number(completedTrips) || 0);
  const displayRating =
    avgRating !== null && avgRating !== undefined && Number.isFinite(Number(avgRating)) && Number(avgRating) > 0
      ? Number(avgRating)
      : 2.5;
  const ratingText = displayRating.toFixed(1);
  const fillColor = TIER_FILL_HEX[tierInfo.tier];

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className={`rounded-2xl border transition-colors ${
        compact ? 'px-3 py-2' : 'p-3'
      } ${
        isDark
          ? 'bg-zinc-900/70 border-zinc-800 text-zinc-100'
          : 'bg-zinc-50 border-zinc-200 text-ds-text'
      } ${className}`}
    >
      {/* Top Tier Badge + Rating + Trips */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-ds-2xs font-extrabold uppercase tracking-wider border ${tierInfo.badgeClasses}`}
          >
            <Award className="w-3 h-3" />
            {getTierDisplayLabel(tierInfo, lang)}
          </span>
          {!compact && (
            <span className={`text-ds-2xs font-semibold inline-flex items-center gap-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              <TrendingUp className="w-3 h-3 text-emerald-500" />
              {lang === 'ur' ? tierInfo.priorityNoteUr : tierInfo.priorityNoteEn}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-ds-micro font-bold">
          <span className="inline-flex items-center gap-0.5 text-amber-600">
            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
            <span dir="ltr">{ratingText}</span>
            {Number(ratingCount || 0) > 0 && (
              <span className={`text-ds-2xs font-normal ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                ({ratingCount})
              </span>
            )}
          </span>
          <span className={`text-ds-2xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {trips} {tr(lang, 'trips', 'سفر')}
          </span>
        </div>
      </div>

      {/* Continuous SVG Rating Progress Bar */}
      <div className="w-full" dir="ltr">
        <svg
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}
          aria-label={`Captain rating progress ${tierInfo.progressPct}%`}
        >
          <rect
            x="0"
            y="0"
            width={Math.max(4, tierInfo.progressPct)}
            height="4"
            rx="2"
            fill={fillColor}
          />
        </svg>
      </div>

      {/* Four Milestone Markers */}
      <div className="mt-1.5 flex items-center justify-between gap-1 text-ds-3xs font-bold uppercase tracking-wide" dir="ltr">
        {MILESTONES.map((m) => {
          const reached = tierInfo.progressPct >= m.threshold;
          const isCurrent = tierInfo.tier === m.id;
          return (
            <div
              key={m.id}
              className={`flex items-center gap-1 ${
                isCurrent
                  ? isDark
                    ? 'text-amber-300 font-extrabold'
                    : 'text-ds-gold-dark font-extrabold'
                  : reached
                  ? isDark
                    ? 'text-zinc-300'
                    : 'text-zinc-700'
                  : isDark
                  ? 'text-zinc-600'
                  : 'text-zinc-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isCurrent
                    ? 'bg-amber-400 ring-2 ring-amber-400/30'
                    : reached
                    ? 'bg-emerald-500'
                    : isDark
                    ? 'bg-zinc-700'
                    : 'bg-zinc-300'
                }`}
              />
              <span>{lang === 'ur' ? m.ur : m.en}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
