import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Megaphone } from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import { apiRequest, isExpressBackendKnownOffline } from '../utils/api';
import type {
  Language,
  SponsoredAd,
  SponsoredAdAccentTone,
  SponsoredAdCardShape,
  SponsoredAdDisplayMode,
} from '../types';

interface SponsoredAdsSectionProps {
  lang: Language;
  configAds?: SponsoredAd[] | null;
  audience?: 'passenger' | 'partner';
  visible?: boolean;
  compact?: boolean;
  className?: string;
}

const TONE_CLASSES: Record<
  SponsoredAdAccentTone,
  { border: string; cta: string; label: string }
> = {
  gold: {
    border: 'border-[#D4A017]/50',
    cta: 'bg-[#D4A017] text-[#0D0D10] hover:bg-[#C29010]',
    label: 'text-[#9A6F00] dark:text-[#F5D061]',
  },
  emerald: {
    border: 'border-emerald-500/45',
    cta: 'bg-emerald-600 text-white hover:bg-emerald-700',
    label: 'text-emerald-700 dark:text-emerald-300',
  },
  blue: {
    border: 'border-blue-500/45',
    cta: 'bg-blue-600 text-white hover:bg-blue-700',
    label: 'text-blue-700 dark:text-blue-300',
  },
  obsidian: {
    border: 'border-zinc-800/40 dark:border-white/20',
    cta: 'bg-[#11131A] text-[#F5D061] dark:bg-[#F5D061] dark:text-[#0D0D10]',
    label: 'text-[#0D0D10] dark:text-zinc-100',
  },
};

function getAdCtaHref(ad: SponsoredAd): string {
  if (ad.cta_type === 'phone') {
    return `tel:${ad.cta_value.replace(/[^\d+]/g, '')}`;
  }
  if (ad.cta_type === 'url') {
    return ad.cta_value;
  }
  const rawDigits = ad.cta_value.replace(/\D/g, '');
  const intl = rawDigits.startsWith('0') ? `92${rawDigits.slice(1)}` : rawDigits;
  const msg = `Assalam-o-Alaikum, I saw your offer "${ad.headline}" on PRO RIDER AI.`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
}

function getNormalizedShape(ad: SponsoredAd): SponsoredAdCardShape {
  return ad.card_shape === 'box' || ad.card_shape === 'tall' ? ad.card_shape : 'standard';
}

export const SponsoredAdsSection: React.FC<SponsoredAdsSectionProps> = ({
  lang,
  configAds,
  audience = 'passenger',
  visible = true,
  compact = false,
  className = '',
}) => {
  const { sponsoredAdsCloud } = useFirebase();
  const { uiControls, isDark } = useTheme();
  const [marqueePaused, setMarqueePaused] = useState(false);
  const [brokenImgIds, setBrokenImgIds] = useState<Record<string, boolean>>({});
  const trackedViewsRef = useRef<Set<string>>(new Set());

  const audienceEnabled =
    audience === 'partner'
      ? uiControls.partnerAdsEnabled !== false
      : uiControls.sponsoredAdsEnabled !== false;

  const activeAds = useMemo<SponsoredAd[]>(() => {
    if (!visible || !audienceEnabled) return [];
    const nowMs = Date.now();
    const map = new Map<string, SponsoredAd>();
    for (const ad of [...(sponsoredAdsCloud || []), ...(configAds || [])]) {
      if (!ad || !ad.id) continue;
      if (Number(ad.is_active) === 0) continue;
      if (ad.expires_at) {
        const expMs = Date.parse(ad.expires_at);
        if (Number.isFinite(expMs) && expMs <= nowMs) continue;
      }
      const adAudience =
        ad.target_audience === 'partner' || ad.target_audience === 'both'
          ? ad.target_audience
          : 'passenger';
      if (adAudience !== 'both' && adAudience !== audience) continue;

      if (!map.has(ad.id)) {
        map.set(ad.id, ad);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => (a.sort_order - b.sort_order) || (b.created_at || '').localeCompare(a.created_at || '')
    );
  }, [visible, audienceEnabled, sponsoredAdsCloud, configAds, audience]);

  const rawAudienceMode =
    audience === 'partner' ? uiControls.partnerAdsDisplayMode : uiControls.sponsoredAdsDisplayMode;

  const adsDisplayMode: SponsoredAdDisplayMode =
    rawAudienceMode === 'landing' || rawAudienceMode === 'both' ? rawAudienceMode : 'slider';

  const trackSponsoredAdEvent = useCallback((adId: string, type: 'view' | 'click') => {
    if (!adId || isExpressBackendKnownOffline()) return;
    if (type === 'view') {
      if (trackedViewsRef.current.has(adId)) return;
      trackedViewsRef.current.add(adId);
    }
    apiRequest(`/api/ads/${encodeURIComponent(adId)}/track`, {
      method: 'POST',
      body: { type },
      timeoutMs: 2500,
    }).catch(() => {
      // silent telemetry fail-safe
    });
  }, []);

  useEffect(() => {
    if (!visible || activeAds.length === 0) return;
    activeAds.slice(0, 6).forEach((ad) => {
      trackSponsoredAdEvent(ad.id, 'view');
    });
  }, [visible, activeAds, trackSponsoredAdEvent]);

  if (!visible || activeAds.length === 0) return null;

  const sliderAds =
    adsDisplayMode === 'slider' || adsDisplayMode === 'both'
      ? activeAds.filter((ad) => ad.display_placement === 'slider' || ad.display_placement === 'both')
      : [];
  const landingAds =
    adsDisplayMode === 'landing' || adsDisplayMode === 'both'
      ? activeAds.filter((ad) => ad.display_placement === 'landing' || ad.display_placement === 'both')
      : [];

  if (sliderAds.length === 0 && landingAds.length === 0) return null;

  const cardSurfaceCls = isDark
    ? 'bg-[#171A26] text-white'
    : 'bg-white text-[#0D0D10]';
  const mutedTextCls = isDark ? 'text-zinc-400' : 'text-zinc-600';

  const sliderHeaderTitle =
    audience === 'partner'
      ? tr(lang, 'Driver Partner Offers', 'ڈرائیور و پارٹنر آفرز')
      : tr(lang, 'Featured Partner Offers', 'اسپانسرڈ کمپنی آفرز');
  const landingHeaderTitle =
    audience === 'partner'
      ? tr(lang, 'Partner Business Showcase', 'ڈرائیور آفرز و اشتہارات')
      : tr(lang, 'Partner Showcase', 'پارٹنر شوکیس');

  const renderSliderAdCard = (ad: SponsoredAd, keySuffix: string) => {
    const tone = TONE_CLASSES[ad.accent_tone || 'gold'];
    const shape = getNormalizedShape(ad);
    const href = getAdCtaHref(ad);
    const isBroken = Boolean(brokenImgIds[ad.id]);

    if (shape === 'box') {
      return (
        <div
          key={`pr-ad-slider-${audience}-${ad.id}-${keySuffix}`}
          className={`w-[214px] shrink-0 rounded-2xl border p-2.5 flex flex-col justify-between gap-2 shadow-xs ${cardSurfaceCls} ${tone.border}`}
        >
          <div className="space-y-2">
            <div className="w-full h-28 rounded-xl overflow-hidden bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-950/70 flex items-center justify-center">
              {ad.image_url && !isBroken ? (
                <img
                  src={ad.image_url}
                  alt={ad.headline}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenImgIds((prev) => ({ ...prev, [ad.id]: true }))}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Megaphone className="w-6 h-6 text-[#F5D061]" />
              )}
            </div>
            <div className="space-y-0.5">
              <div className={`text-[9.5px] font-extrabold uppercase tracking-wider truncate ${tone.label}`}>
                {tr(lang, 'Sponsored', 'اسپانسرڈ')} · {ad.company_name}
              </div>
              <div className="font-display text-[12.5px] font-black line-clamp-2 leading-tight">
                {ad.headline}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className={`text-[10px] font-semibold truncate ${mutedTextCls}`}>
              {ad.target_city}
            </span>
            <a
              href={href}
              target={ad.cta_type === 'phone' ? undefined : '_blank'}
              rel={ad.cta_type === 'phone' ? undefined : 'noopener noreferrer'}
              onClick={() => trackSponsoredAdEvent(ad.id, 'click')}
              className={`pr-no-recolor px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors ${tone.cta}`}
            >
              <span>{ad.cta_label}</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      );
    }

    if (shape === 'tall') {
      return (
        <div
          key={`pr-ad-slider-${audience}-${ad.id}-${keySuffix}`}
          className={`w-[228px] shrink-0 rounded-2xl border p-2.5 flex flex-col justify-between gap-2.5 shadow-xs ${cardSurfaceCls} ${tone.border}`}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[9.5px] font-extrabold">
              <span className={`uppercase tracking-wider truncate ${tone.label}`}>
                {tr(lang, 'Sponsored', 'اسپانسرڈ')} · {ad.company_name}
              </span>
              <span className={`shrink-0 ${mutedTextCls}`}>{ad.target_city}</span>
            </div>
            <div className="w-full h-44 rounded-xl overflow-hidden bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-950/70 flex items-center justify-center">
              {ad.image_url && !isBroken ? (
                <img
                  src={ad.image_url}
                  alt={ad.headline}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenImgIds((prev) => ({ ...prev, [ad.id]: true }))}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Megaphone className="w-6 h-6 text-[#F5D061]" />
              )}
            </div>
            <div className="space-y-0.5">
              <div className="font-display text-[13px] font-black line-clamp-2 leading-tight">
                {ad.headline}
              </div>
              <p className={`text-[10.5px] line-clamp-2 leading-snug ${mutedTextCls}`}>
                {ad.description}
              </p>
            </div>
          </div>

          <a
            href={href}
            target={ad.cta_type === 'phone' ? undefined : '_blank'}
            rel={ad.cta_type === 'phone' ? undefined : 'noopener noreferrer'}
            onClick={() => trackSponsoredAdEvent(ad.id, 'click')}
            className={`pr-no-recolor w-full py-2 px-3 rounded-xl text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors ${tone.cta}`}
          >
            <span>{ad.cta_label}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      );
    }

    return (
      <div
        key={`pr-ad-slider-${audience}-${ad.id}-${keySuffix}`}
        className={`w-[272px] shrink-0 rounded-2xl border p-2.5 flex gap-2.5 items-center shadow-xs ${cardSurfaceCls} ${tone.border}`}
      >
        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-950/70 flex items-center justify-center">
          {ad.image_url && !isBroken ? (
            <img
              src={ad.image_url}
              alt={ad.headline}
              referrerPolicy="no-referrer"
              onError={() => setBrokenImgIds((prev) => ({ ...prev, [ad.id]: true }))}
              className="w-full h-full object-cover"
            />
          ) : (
            <Megaphone className="w-5 h-5 text-[#F5D061]" />
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className={`text-[9.5px] font-extrabold uppercase tracking-wider truncate ${tone.label}`}>
            {tr(lang, 'Sponsored', 'اسپانسرڈ')} · {ad.company_name}
          </div>
          <div className="font-display text-[12.5px] font-black truncate leading-tight">
            {ad.headline}
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className={`text-[10px] font-semibold truncate ${mutedTextCls}`}>
              {ad.target_city}
            </span>
            <a
              href={href}
              target={ad.cta_type === 'phone' ? undefined : '_blank'}
              rel={ad.cta_type === 'phone' ? undefined : 'noopener noreferrer'}
              onClick={() => trackSponsoredAdEvent(ad.id, 'click')}
              className={`pr-no-recolor px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors ${tone.cta}`}
            >
              <span>{ad.cta_label}</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      </div>
    );
  };

  const renderLandingAdCard = (ad: SponsoredAd) => {
    const tone = TONE_CLASSES[ad.accent_tone || 'gold'];
    const shape = getNormalizedShape(ad);
    const href = getAdCtaHref(ad);
    const isBroken = Boolean(brokenImgIds[ad.id]);

    const imgHeightCls =
      shape === 'tall'
        ? compact
          ? 'h-52 sm:h-60'
          : 'h-60 sm:h-72'
        : shape === 'box'
        ? compact
          ? 'h-44 sm:h-48'
          : 'h-48 sm:h-52'
        : compact
        ? 'h-24 sm:h-28'
        : 'h-28 sm:h-32';

    return (
      <div
        key={`pr-ad-landing-${audience}-${ad.id}`}
        className={`rounded-2xl border p-3 space-y-2.5 shadow-xs ${cardSurfaceCls} ${tone.border}`}
      >
        <div className="flex items-center justify-between gap-2 text-[10.5px] font-extrabold">
          <span className={`uppercase tracking-wider truncate ${tone.label}`}>
            {tr(lang, 'Sponsored', 'اسپانسرڈ')} · {ad.company_name}
          </span>
          <span className={`shrink-0 ${mutedTextCls}`}>{ad.target_city}</span>
        </div>

        <div className={`w-full ${imgHeightCls} rounded-xl overflow-hidden bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-950/70 flex items-center justify-center`}>
          {ad.image_url && !isBroken ? (
            <img
              src={ad.image_url}
              alt={ad.headline}
              referrerPolicy="no-referrer"
              onError={() => setBrokenImgIds((prev) => ({ ...prev, [ad.id]: true }))}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex items-center gap-2 text-[#F5D061] text-xs font-bold px-3">
              <Megaphone className="w-4 h-4 shrink-0" />
              <span className="truncate">{ad.company_name}</span>
            </div>
          )}
        </div>

        {shape === 'tall' ? (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="font-display text-[15px] font-black leading-snug">
                {ad.headline}
              </div>
              <p className={`text-[11.5px] leading-relaxed ${mutedTextCls}`}>
                {ad.description}
              </p>
            </div>
            <a
              href={href}
              target={ad.cta_type === 'phone' ? undefined : '_blank'}
              rel={ad.cta_type === 'phone' ? undefined : 'noopener noreferrer'}
              onClick={() => trackSponsoredAdEvent(ad.id, 'click')}
              className={`pr-no-recolor w-full py-2.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors ${tone.cta}`}
            >
              <span>{ad.cta_label}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : (
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="font-display text-[13.5px] font-black leading-tight truncate">
                {ad.headline}
              </div>
              <p className={`text-[11px] line-clamp-2 leading-snug ${mutedTextCls}`}>
                {ad.description}
              </p>
            </div>
            <a
              href={href}
              target={ad.cta_type === 'phone' ? undefined : '_blank'}
              rel={ad.cta_type === 'phone' ? undefined : 'noopener noreferrer'}
              onClick={() => trackSponsoredAdEvent(ad.id, 'click')}
              className={`pr-no-recolor px-3 py-2 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1.5 shrink-0 transition-colors ${tone.cta}`}
            >
              <span>{ad.cta_label}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`space-y-2.5 pt-1 ${className}`}>
      {sliderAds.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className={`text-[11px] font-black uppercase tracking-wider ${mutedTextCls}`}>
              {sliderHeaderTitle}
            </span>
            <span className={`text-[10px] font-bold tabular-nums ${mutedTextCls}`}>
              {sliderAds.length} {tr(lang, 'offers', 'آفرز')}
            </span>
          </div>

          {sliderAds.length >= 2 ? (
            <div
              dir="ltr"
              className="pr-marquee-viewport py-0.5"
              onTouchStart={() => setMarqueePaused(true)}
              onTouchEnd={() => setMarqueePaused(false)}
              onTouchCancel={() => setMarqueePaused(false)}
            >
              <div
                className={`pr-ads-marquee-track items-stretch gap-2.5 pr-2.5 ${
                  marqueePaused ? 'pr-marquee-paused' : ''
                }`}
              >
                {sliderAds.map((ad) => renderSliderAdCard(ad, 'a'))}
                {sliderAds.map((ad) => renderSliderAdCard(ad, 'b'))}
              </div>
            </div>
          ) : (
            <div dir="ltr" className="flex overflow-x-auto pr-hide-scrollbar">
              {renderSliderAdCard(sliderAds[0], 'single')}
            </div>
          )}
        </div>
      )}

      {landingAds.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className={`text-[11px] font-black uppercase tracking-wider ${mutedTextCls}`}>
              {landingHeaderTitle}
            </span>
            <span className={`text-[10px] font-bold tabular-nums ${mutedTextCls}`}>
              {landingAds.length} {tr(lang, 'campaigns', 'اشتہارات')}
            </span>
          </div>
          <div className="space-y-2.5">
            {landingAds.map((ad) => renderLandingAdCard(ad))}
          </div>
        </div>
      )}
    </div>
  );
};
