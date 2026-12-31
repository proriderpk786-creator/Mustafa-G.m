import type { CaptainTierId, CaptainTierInfo, Language } from '../types';

export interface ResolvedCaptainTier extends CaptainTierInfo {
  labelEn: string;
  labelUr: string;
  badgeClasses: string;
  barClasses: string;
  nextTierEn: string | null;
  nextTierUr: string | null;
  priorityNoteEn: string;
  priorityNoteUr: string;
}

const TIER_METADATA: Record<
  CaptainTierId,
  {
    labelEn: string;
    labelUr: string;
    badgeClasses: string;
    barClasses: string;
    nextTierEn: string | null;
    nextTierUr: string | null;
    priorityNoteEn: string;
    priorityNoteUr: string;
  }
> = {
  bronze: {
    labelEn: 'Bronze',
    labelUr: 'برونز',
    badgeClasses: 'bg-amber-900/15 text-amber-800 border-amber-700/30',
    barClasses: 'from-amber-700 via-amber-600 to-amber-500',
    nextTierEn: 'Silver',
    nextTierUr: 'سلور',
    priorityNoteEn: 'Standard Dispatch',
    priorityNoteUr: 'معیاری ترجیح',
  },
  silver: {
    labelEn: 'Silver',
    labelUr: 'سلور',
    badgeClasses: 'bg-slate-200 text-slate-800 border-slate-400/50',
    barClasses: 'from-slate-400 via-slate-500 to-slate-600',
    nextTierEn: 'Gold',
    nextTierUr: 'گولڈ',
    priorityNoteEn: '+1.2 km Priority Boost',
    priorityNoteUr: 'تیز تر رائیڈ ترجیح',
  },
  gold: {
    labelEn: 'Gold',
    labelUr: 'گولڈ',
    badgeClasses: 'bg-amber-400/20 text-amber-800 border-amber-500/50',
    barClasses: 'from-amber-400 via-yellow-500 to-amber-600',
    nextTierEn: 'Platinum',
    nextTierUr: 'پلاٹینم',
    priorityNoteEn: '+2.4 km High Priority',
    priorityNoteUr: 'ہائی ترجیح رائیڈز',
  },
  platinum: {
    labelEn: 'Platinum',
    labelUr: 'پلاٹینم',
    badgeClasses: 'bg-sky-500/15 text-sky-800 border-sky-500/40',
    barClasses: 'from-cyan-500 via-sky-500 to-indigo-600',
    nextTierEn: null,
    nextTierUr: null,
    priorityNoteEn: 'Top Priority Captain',
    priorityNoteUr: 'ٹاپ ترجیح کیپٹن',
  },
};

export const DRIVER_STARTING_RATING = 2.5;
export const DRIVER_RATING_PRIOR_WEIGHT = 8;

export function computeOrganicDriverRating(
  ratingCount?: number | null,
  ratingSum?: number | null
): number {
  const count = Math.max(0, Number(ratingCount) || 0);
  const sum = Math.max(0, Number(ratingSum) || 0);
  if (count === 0) return DRIVER_STARTING_RATING;
  const raw =
    (DRIVER_STARTING_RATING * DRIVER_RATING_PRIOR_WEIGHT + sum) /
    (DRIVER_RATING_PRIOR_WEIGHT + count);
  const clamped = Math.max(1.0, Math.min(5.0, raw));
  return Math.round(clamped * 10) / 10;
}

export function resolveDisplayDriverRating(avgRating?: number | null): number {
  const num = Number(avgRating);
  if (Number.isFinite(num) && num > 0) {
    return Math.round(Math.max(1.0, Math.min(5.0, num)) * 10) / 10;
  }
  return DRIVER_STARTING_RATING;
}

export function computeCaptainTierClient(
  completedTrips?: number | null,
  avgRating?: number | null,
  precomputed?: CaptainTierInfo | null
): ResolvedCaptainTier {
  const trips = Math.max(0, Number(completedTrips) || 0);
  const rating = resolveDisplayDriverRating(avgRating);

  let tier: CaptainTierId;
  let priorityRank: 1 | 2 | 3 | 4;
  let progressPct: number;

  if (precomputed && precomputed.tier) {
    tier = precomputed.tier;
    priorityRank = precomputed.priorityRank;
    progressPct = precomputed.progressPct;
  } else {
    const tripScore = Math.min(60, trips * 1.2);
    const ratingScore = Math.max(0, Math.min(40, ((rating - DRIVER_STARTING_RATING) / 2.5) * 40));
    progressPct = Math.max(8, Math.min(100, Math.round(tripScore + ratingScore)));
    if (progressPct >= 85) {
      tier = 'platinum';
      priorityRank = 4;
    } else if (progressPct >= 60) {
      tier = 'gold';
      priorityRank = 3;
    } else if (progressPct >= 30) {
      tier = 'silver';
      priorityRank = 2;
    } else {
      tier = 'bronze';
      priorityRank = 1;
    }
  }

  return {
    tier,
    priorityRank,
    progressPct,
    ...TIER_METADATA[tier],
  };
}

export function getTierDisplayLabel(tier: ResolvedCaptainTier, lang: Language): string {
  return lang === 'ur' ? tier.labelUr : tier.labelEn;
}
