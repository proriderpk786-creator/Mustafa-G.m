import React, { useEffect, useState } from 'react';
import { Car, Check, Copy, Download, ExternalLink, Globe, Moon, Smartphone, Sun, WifiOff, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import { usePWAInstall } from '../utils/pwaInstall';
import economyImg from '../assets/images/fleet_economy_1794584047757.jpg';
import comfortImg from '../assets/images/fleet_comfort_1794584048991.jpg';
import comfortPlusImg from '../assets/images/fleet_comfort_plus_1797237226107.jpg';
import sedanImg from '../assets/images/fleet_sedan_1794584048087.jpg';
import premiumImg from '../assets/images/fleet_premium_1794584050155.jpg';
import suvImg from '../assets/images/fleet_suv_1797237223388.jpg';
import luxuryImg from '../assets/images/fleet_luxury_1797237225312.jpg';
import bikeImg from '../assets/images/fleet_bike_1797237225540.jpg';
import heroMobilityImg from '../assets/images/hero_mobility_pakistan_1794584048013.jpg';
import type { Language } from '../types';

export const OFFICIAL_BRAND_LOGO =
  '/assets/aistudio/Meta_AI_PR_original_under256_20261119_212845_a3de6f23.png';

export const BrandLogo: React.FC<{ dark?: boolean; compact?: boolean; lang?: Language }> = ({
  dark,
  compact = false,
  lang = 'en',
}) => {
  const { isDark } = useTheme();
  const effectiveDark = dark ?? isDark;
  return (
    <div className={`inline-flex items-center ${compact ? 'gap-2' : 'gap-2.5'} select-none shrink-0`}>
      <LuxuryMonogram size={compact ? 'sm' : 'md'} dark={effectiveDark} />
      <div className="flex flex-col leading-none">
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            className={`pr-no-recolor pr-wordmark-gold-black font-display font-black tracking-tight leading-none ${
              compact ? 'text-[19px] sm:text-[21px]' : 'text-[22px] sm:text-[24px]'
            }`}
          >
            PRO RIDER
          </span>
          <span className="pr-no-recolor inline-flex items-center justify-center px-1.5 py-[2px] rounded-md bg-[#0D0D10] border border-[#D4A017]/75 text-[#F5D266] font-display font-black text-[9.5px] sm:text-[10px] leading-none tracking-wider shadow-[0_2px_6px_rgba(0,0,0,0.28)]">
            AI
          </span>
        </div>
        {!compact && (
          <span
            className={`text-ds-micro font-semibold tracking-wide mt-0.5 whitespace-nowrap ${
              effectiveDark ? '!text-[#D8C79B]' : '!text-zinc-600'
            }`}
          >
            {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر کریں')}
          </span>
        )}
      </div>
    </div>
  );
};

export const LuxuryMonogram: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  dark?: boolean;
  className?: string;
}> = ({ size = 'md', dark, className = '' }) => {
  const { isDark } = useTheme();
  const effectiveDark = dark ?? isDark;
  const sizeClasses =
    size === 'sm'
      ? 'w-9 h-9 rounded-xl'
      : size === 'lg'
      ? 'w-12 h-12 rounded-2xl'
      : 'w-10 h-10 rounded-xl';

  return (
    <div
      className={`pr-no-recolor relative inline-flex items-center justify-center overflow-hidden border select-none shrink-0 bg-[#050507] transition-transform active:scale-95 ${sizeClasses} ${
        effectiveDark
          ? 'border-[#DFB44B]/80 shadow-[0_0_16px_rgba(218,170,50,0.32)]'
          : 'border-[#C99B2E]/90 shadow-[0_4px_12px_rgba(13,13,16,0.22)]'
      } ${className}`}
    >
      <img
        src={OFFICIAL_BRAND_LOGO}
        alt="PRO RIDER AI"
        className="w-full h-full object-cover scale-[1.06]"
      />
    </div>
  );
};


export const ThemeModeToggle: React.FC<{
  dark?: boolean;
  lang?: Language;
}> = ({ dark, lang = 'en' }) => {
  const { isDark, setThemeId } = useTheme();
  const effectiveDark = dark ?? isDark;

  const toggleTheme = () => {
    if (isDark) {
      setThemeId('classic-ivory');
    } else {
      setThemeId('obsidian-gold');
    }
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? tr(lang, 'Switch to Light Ivory Gold mode', 'لائٹ گولڈ موڈ آن کریں') : tr(lang, 'Switch to Dark Gold mode', 'ڈارک گولڈ موڈ آن کریں')}
      aria-label={isDark ? tr(lang, 'Switch to Light Ivory Gold mode', 'لائٹ گولڈ موڈ آن کریں') : tr(lang, 'Switch to Dark Gold mode', 'ڈارک گولڈ موڈ آن کریں')}
      className={`pr-preserve-light inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg border text-xs font-bold shrink-0 transition-all min-h-ds-touch-xs ${
        effectiveDark
          ? 'bg-zinc-900 border-zinc-700 text-ds-gold-bright hover:bg-zinc-800'
          : 'bg-zinc-100 border-zinc-300 text-ds-text hover:bg-zinc-200'
      }`}
    >
      {isDark ? <Sun className="w-3.5 h-3.5 text-ds-gold-bright" /> : <Moon className="w-3.5 h-3.5 text-ds-text" />}
      <span className="hidden sm:inline text-ds-micro font-bold whitespace-nowrap">
        {isDark ? tr(lang, 'Light', 'لائٹ') : tr(lang, 'Dark', 'ڈارک')}
      </span>
    </button>
  );
};

export const LanguageToggle: React.FC<{
  lang: Language;
  onChange: (lang: Language) => void;
  dark?: boolean;
}> = ({ lang, onChange, dark }) => {
  const { isDark } = useTheme();
  const effectiveDark = dark ?? isDark;
  return (
    <div
      className={`pr-preserve-light inline-flex items-center rounded-lg p-0.5 border text-ds-micro sm:text-xs font-semibold shrink-0 ${
        effectiveDark ? 'bg-zinc-900 border-zinc-700 text-zinc-200' : 'bg-zinc-100 border-zinc-300 text-ds-text'
      }`}
    >
      <Globe className="hidden sm:block w-3.5 h-3.5 mx-1.5 text-ds-gold" />
      <button
        type="button"
        onClick={() => onChange('en')}
        className={`px-1.5 sm:px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          lang === 'en' ? 'bg-ds-obsidian text-white font-bold' : 'hover:text-ds-gold'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => onChange('ur')}
        className={`px-1.5 sm:px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          lang === 'ur' ? 'bg-ds-gold text-ds-text font-bold' : 'hover:text-ds-gold'
        }`}
      >
        اردو
      </button>
    </div>
  );
};

const PWAInstallGuideModal: React.FC<{
  open: boolean;
  onClose: () => void;
  lang: Language;
  isIOS: boolean;
  isInAppBrowser: boolean;
}> = ({ open, onClose, lang, isIOS, isInAppBrowser }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const handleCopy = () => {
    if (!currentUrl || !navigator.clipboard) return;
    navigator.clipboard.writeText(currentUrl).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111116] text-white p-5 border border-ds-gold/50 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src={OFFICIAL_BRAND_LOGO}
              alt="PRO RIDER AI"
              className="w-10 h-10 rounded-xl bg-black border border-[#DFB44B]/65 object-cover shrink-0"
            />
            <div>
              <h3 className="text-sm font-bold font-display text-ds-gold-bright">
                {tr(lang, 'Install PRO RIDER AI App', 'PRO RIDER AI ایپ انسٹال کریں')}
              </h3>
              <p className="text-ds-micro text-zinc-400">
                {tr(lang, 'Add directly to your home screen', 'اپنے موبائل کی ہوم اسکرین پر لگائیں')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInAppBrowser ? (
          <div className="rounded-xl bg-amber-500/10 border border-ds-gold/40 p-3.5 text-xs text-zinc-200 space-y-2 leading-relaxed">
            <p className="font-bold text-ds-gold-bright flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5" />
              {tr(lang, 'Opened inside WhatsApp / In-App Browser', 'لنک واٹس ایپ براؤزر کے اندر کھلا ہے')}
            </p>
            <p>
              {tr(
                lang,
                '1. Tap the top-right (⋮) or Share button and select "Open in Chrome" or "Open in Safari".',
                '1. اوپر دائیں کونے میں (⋮) یا Share پر کلک کر کے "Open in Chrome" یا "Open in Safari" منتخب کریں۔'
              )}
            </p>
            <p>
              {tr(
                lang,
                '2. Once opened in Chrome/Safari, tap "Install App" to add it to your phone screen.',
                '2. کروم یا سفاری میں کھلنے کے بعد "ایپ انسٹال کریں" بٹن دبائیں۔'
              )}
            </p>
          </div>
        ) : isIOS ? (
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-xs text-zinc-200 space-y-2 leading-relaxed">
            <p>
              {tr(
                lang,
                '1. Tap the Share button at the bottom/top bar of Safari.',
                '1. سفاری براؤزر میں نیچے یا اوپر Share آئیکن پر کلک کریں۔'
              )}
            </p>
            <p>
              {tr(
                lang,
                '2. Scroll down and tap "Add to Home Screen" then tap "Add".',
                '2. نیچے "Add to Home Screen" منتخب کر کے "Add" پر کلک کریں۔'
              )}
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-xs text-zinc-200 space-y-2 leading-relaxed">
            <p>
              {tr(
                lang,
                '1. Tap the browser menu (⋮) in the top-right corner of Chrome / Edge.',
                '1. کروم / براؤزر کے اوپر دائیں کونے میں مینو (⋮) پر کلک کریں۔'
              )}
            </p>
            <p>
              {tr(
                lang,
                '2. Select "Install app" or "Add to Home screen" to put PRO RIDER AI on your screen.',
                '2. وہاں سے "Install app" یا "Add to Home screen" منتخب کر کے انسٹال کریں۔'
              )}
            </p>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-ds-gold/50 bg-zinc-900 py-2.5 text-xs font-semibold text-ds-gold-bright hover:bg-zinc-800"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? tr(lang, 'Link Copied', 'لنک کاپی ہو گیا') : tr(lang, 'Copy App Link', 'ایپ لنک کاپی کریں')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-gradient-to-r from-ds-gold-bright to-ds-gold py-2.5 text-xs font-extrabold text-ds-text"
          >
            {tr(lang, 'Got It', 'ٹھیک ہے')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC<{
  dark?: boolean;
  lang?: Language;
  compact?: boolean;
  fullWidth?: boolean;
}> = ({ dark, lang = 'en', compact = false, fullWidth = false }) => {
  const { isDark } = useTheme();
  const effectiveDark = dark ?? isDark;
  const { hasNativePrompt, isInstalled, isIOS, isInAppBrowser, triggerNativeInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={tr(lang, 'Install App', 'ایپ انسٹال کریں')}
        className={`pr-no-recolor inline-flex items-center justify-center gap-1.5 rounded-lg font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
          fullWidth
            ? 'w-full py-2.5 px-3.5 text-xs rounded-xl'
            : compact
            ? 'px-2 sm:px-2.5 py-1.5 text-ds-2xs sm:text-xs min-h-ds-touch-xs'
            : 'px-3 py-1.5 text-xs min-h-ds-touch-sm'
        } ${
          effectiveDark
            ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold text-ds-text hover:brightness-105 shadow-sm'
            : 'bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 hover:bg-zinc-900 shadow-sm'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>
          {compact ? tr(lang, 'Install', 'انسٹال') : tr(lang, 'Install App', 'ایپ انسٹال کریں')}
        </span>
      </button>

      <PWAInstallGuideModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        lang={lang}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </>
  );
};

export const PWAInstallBanner: React.FC<{ lang?: Language; routePath?: string }> = ({
  lang = 'en',
  routePath = '/',
}) => {
  const {
    hasNativePrompt,
    isInstalled,
    isIOS,
    isInAppBrowser,
    shouldShowBanner,
    triggerNativeInstall,
    dismissBanner,
  } = usePWAInstall();
  const [readyAfterSplash, setReadyAfterSplash] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setReadyAfterSplash(true), 2200);
    return () => window.clearTimeout(timer);
  }, []);

  const eligibleRoute = ['/', '/website', '/passenger', '/partner'].includes(routePath);
  if (!eligibleRoute || !readyAfterSplash || isInstalled || !shouldShowBanner) {
    return (
      <PWAInstallGuideModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        lang={lang}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    );
  }

  const hasBottomNav = routePath === '/passenger' || routePath === '/partner';

  const handleInstallClick = async () => {
    if (hasNativePrompt) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className={`fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.25rem)] max-w-md ${
          hasBottomNav ? 'bottom-[74px] sm:bottom-5' : 'bottom-3 sm:bottom-5'
        }`}
      >
        <div className="pr-no-recolor rounded-2xl bg-ds-obsidian/95 backdrop-blur-md border-2 border-ds-gold/75 shadow-[0_12px_36px_rgba(0,0,0,0.65)] px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={OFFICIAL_BRAND_LOGO}
              alt="PRO RIDER AI"
              className="w-9 h-9 rounded-xl bg-black border border-[#DFB44B]/70 object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-ds-gold-bright flex items-center gap-1 truncate">
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                {tr(lang, 'Install PRO RIDER AI App', 'PRO RIDER AI ایپ انسٹال کریں')}
              </div>
              <p className="text-ds-2xs text-zinc-300 truncate">
                {tr(
                  lang,
                  'Add to home screen for instant rides',
                  'فوری رائیڈ بکنگ کے لیے ہوم اسکرین پر لگائیں'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#FEF08A] via-ds-gold-bright to-ds-gold text-ds-text text-xs font-extrabold shadow-md hover:brightness-105 cursor-pointer whitespace-nowrap"
            >
              {tr(lang, 'Install', 'انسٹال')}
            </button>
            <button
              type="button"
              onClick={dismissBanner}
              aria-label={tr(lang, 'Dismiss install indicator', 'بند کریں')}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <PWAInstallGuideModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        lang={lang}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </>
  );
};

export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      {tr(lang, 'Offline Mode — Cached views active', 'آف لائن موڈ — محفوظ شدہ صفحات فعال ہیں')}
    </div>
  );
};

const BUNDLED_IMAGE_MAP: Record<string, string> = {
  '/src/assets/images/fleet_economy_1794584047757.jpg': economyImg,
  '/src/assets/images/fleet_comfort_1794584048991.jpg': comfortImg,
  '/src/assets/images/fleet_comfort_plus_1797237226107.jpg': comfortPlusImg,
  '/src/assets/images/fleet_sedan_1794584048087.jpg': sedanImg,
  '/src/assets/images/fleet_premium_1794584050155.jpg': premiumImg,
  '/src/assets/images/fleet_suv_1797237223388.jpg': suvImg,
  '/src/assets/images/fleet_luxury_1797237225312.jpg': luxuryImg,
  '/src/assets/images/fleet_bike_1797237225540.jpg': bikeImg,
  '/src/assets/images/hero_mobility_pakistan_1794584048013.jpg': heroMobilityImg,
};

function resolveFallbackFleetImage(alt?: string, slug?: string): string | undefined {
  const key = `${slug || ''} ${alt || ''}`.toLowerCase();
  if (key.includes('bike') || key.includes('motorcycle') || key.includes('cd70') || key.includes('cg125') || key.includes('ybr')) {
    return bikeImg;
  }
  if (key.includes('suv') || key.includes('fortuner') || key.includes('prado') || key.includes('land cruiser')) {
    return suvImg;
  }
  if (key.includes('luxury') || key.includes('executive') || key.includes('grande') || key.includes('mercedes') || key.includes('bmw')) {
    return luxuryImg;
  }
  if (key.includes('premium') || key.includes('accord') || key.includes('camry')) {
    return premiumImg;
  }
  if (key.includes('comfort-plus') || key.includes('comfort plus') || key.includes('comfortplus') || key.includes('brv') || key.includes('starex')) {
    return comfortPlusImg;
  }
  if (key.includes('sedan') || key.includes('corolla') || key.includes('civic') || key.includes('city') || key.includes('yaris')) {
    return sedanImg;
  }
  if (key.includes('comfort') || key.includes('van') || key.includes('coaster') || key.includes('hiace') || key.includes('every')) {
    return comfortImg;
  }
  if (key.includes('economy') || key.includes('alto') || key.includes('cultus') || key.includes('wagon') || key.includes('rickshaw')) {
    return economyImg;
  }
  return comfortImg;
}

export const VehicleImage: React.FC<{ src?: string; alt: string; className?: string; categorySlug?: string }> = ({
  src,
  alt,
  className = 'w-24 h-16',
  categorySlug,
}) => {
  const { isDark } = useTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const directSrc = src ? BUNDLED_IMAGE_MAP[src] || src : undefined;
  const fallbackSrc = resolveFallbackFleetImage(alt, categorySlug);
  const effectiveSrc = !failed && directSrc ? directSrc : fallbackSrc;

  if (!effectiveSrc) {
    return (
      <div
        className={`${className} rounded-lg border flex items-center justify-center shrink-0 ${
          isDark
            ? 'bg-gradient-to-br from-ds-obsidian-elevated to-[#111218] border-zinc-800 text-zinc-400'
            : 'bg-gradient-to-br from-zinc-100 to-zinc-200 border-zinc-200 text-zinc-500'
        }`}
      >
        <Car className="w-6 h-6 text-ds-gold" />
      </div>
    );
  }
  const hasExplicitObjectFit = /\bobject-(contain|cover|fill|none|scale-down)\b/.test(className);
  const isObjectCover = /\bobject-cover\b/.test(className);
  const isLocalStudioFleet =
    typeof effectiveSrc === 'string' &&
    (effectiveSrc.includes('fleet_') ||
      effectiveSrc.startsWith('/assets/fleet') ||
      effectiveSrc.startsWith('data:image'));
  const hasPrintedStudioFrame =
    typeof effectiveSrc === 'string' &&
    (effectiveSrc.includes('fleet_economy') ||
      effectiveSrc.includes('fleet_comfort') ||
      effectiveSrc.includes('fleet_sedan') ||
      effectiveSrc.includes('fleet_luxury') ||
      effectiveSrc.includes('fleet_premium') ||
      effectiveSrc.includes('fleet_suv') ||
      effectiveSrc.includes('fleet_bike'));

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (!failed) setFailed(true);
      }}
      className={`${className} ${hasExplicitObjectFit ? '' : 'object-cover object-center'} ${
        isObjectCover && hasPrintedStudioFrame ? 'scale-[1.13]' : ''
      } rounded-xl shrink-0 select-none ${
        isObjectCover
          ? 'bg-transparent'
          : isDark
          ? isLocalStudioFleet
            ? 'bg-[#EAE6DC]/95 border border-white/10'
            : 'bg-transparent'
          : isLocalStudioFleet
          ? 'mix-blend-multiply bg-transparent'
          : 'bg-transparent'
      }`}
    />
  );
};
