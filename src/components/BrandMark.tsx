import React, { useEffect, useState } from 'react';
import { Car, Check, Copy, Download, ExternalLink, Globe, Moon, Smartphone, Sun, WifiOff, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import { usePWAInstall } from '../utils/pwaInstall';
import heroMobilityImg from '../assets/images/hero_mobility_pakistan_1794584048013.webp';
import {
  getStudioFleetImageBySlug,
  isStudioBlackVehicleImage,
  isStudioWhiteVehicleImage,
  STUDIO_FLEET_IMAGES,
} from '../config/brandAssets';
import type { Language } from '../types';

export const OFFICIAL_BRAND_LOGO =
  '/assets/aistudio/Meta_AI_PR_original_under256_20261119_212845_a3de6f23.png';

export const BrandWordmark: React.FC<{
  dark?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ dark, size = 'md', className = '' }) => {
  const { isDark } = useTheme();
  const effectiveDark = dark ?? isDark;
  const textSize =
    size === 'sm'
      ? 'text-[17px] sm:text-[19px]'
      : size === 'lg'
      ? 'text-[23px] sm:text-[26px]'
      : 'text-[19px] sm:text-[21px]';

  return (
    <span
      className={`pr-no-recolor inline-flex items-baseline gap-1 font-display font-extrabold tracking-[-0.025em] leading-none whitespace-nowrap select-none ${textSize} ${className}`}
    >
      <span className={effectiveDark ? 'text-[#F6D778]' : 'text-[#A8750C]'}>PRO</span>
      <span className={effectiveDark ? 'text-white' : 'text-[#111318]'}>RIDER</span>
      <span
        className={`text-[0.76em] font-black tracking-[0.06em] ${
          effectiveDark ? 'text-[#F4C430]' : 'text-[#C68E12]'
        }`}
      >
        AI
      </span>
    </span>
  );
};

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
        <BrandWordmark dark={effectiveDark} size={compact ? 'sm' : 'md'} />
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
      ? 'w-7 h-7 rounded-full border'
      : size === 'lg'
      ? 'w-10 h-10 rounded-full border-[1.25px]'
      : 'w-8 h-8 rounded-full border';

  return (
    <div
      className={`pr-no-recolor relative inline-flex items-center justify-center overflow-hidden select-none shrink-0 bg-[#05060A] transition-transform active:scale-95 ${sizeClasses} ${
        effectiveDark
          ? 'border-[#E6BE53]/80 shadow-[0_0_12px_rgba(229,184,59,0.28)]'
          : 'border-[#C99B2E]/90 shadow-[0_2px_8px_rgba(13,13,16,0.16)]'
      } ${className}`}
    >
      <img
        src={OFFICIAL_BRAND_LOGO}
        alt="PRO RIDER AI"
        className="w-full h-full object-cover scale-[1.02]"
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
    const timer = window.setTimeout(() => setReadyAfterSplash(true), 4500);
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
  '/assets/fleet/economy.webp': STUDIO_FLEET_IMAGES.economy,
  '/assets/fleet/comfort.webp': STUDIO_FLEET_IMAGES.comfort,
  '/assets/fleet/comfort_plus.webp': STUDIO_FLEET_IMAGES.comfortPlus,
  '/assets/fleet/sedan.webp': STUDIO_FLEET_IMAGES.sedan,
  '/assets/fleet/premium.webp': STUDIO_FLEET_IMAGES.premium,
  '/assets/fleet/luxury.webp': STUDIO_FLEET_IMAGES.luxurySedan,
  '/assets/fleet/suv.webp': STUDIO_FLEET_IMAGES.suv,
  '/assets/fleet/van7.webp': STUDIO_FLEET_IMAGES.van7,
  '/assets/fleet/van12.webp': STUDIO_FLEET_IMAGES.van12,
  '/assets/fleet/van15.webp': STUDIO_FLEET_IMAGES.van15,
  '/assets/fleet/coaster.webp': STUDIO_FLEET_IMAGES.coaster,
  '/assets/fleet/bike.webp': STUDIO_FLEET_IMAGES.bike,
  '/assets/fleet/rickshaw.webp': STUDIO_FLEET_IMAGES.rickshaw,
  '/src/assets/images/fleet_economy_1794584047757.jpg': STUDIO_FLEET_IMAGES.economy,
  '/src/assets/images/fleet_comfort_1794584048991.jpg': STUDIO_FLEET_IMAGES.comfort,
  '/src/assets/images/fleet_comfort_plus_1797237226107.jpg': STUDIO_FLEET_IMAGES.comfortPlus,
  '/src/assets/images/fleet_sedan_1794584048087.jpg': STUDIO_FLEET_IMAGES.sedan,
  '/src/assets/images/fleet_premium_1794584050155.jpg': STUDIO_FLEET_IMAGES.premium,
  '/src/assets/images/fleet_suv_1797237223388.jpg': STUDIO_FLEET_IMAGES.suv,
  '/src/assets/images/fleet_luxury_1797237225312.jpg': STUDIO_FLEET_IMAGES.luxurySedan,
  '/src/assets/images/fleet_bike_1797237225540.jpg': STUDIO_FLEET_IMAGES.bike,
  '/assets/aistudio/IMG_20261216_212002_456_62d315d8.jpg': STUDIO_FLEET_IMAGES.coaster,
  '/assets/aistudio/IMG_20261122_060330_306_a2637dae.jpg': STUDIO_FLEET_IMAGES.van12,
  '/assets/aistudio/IMG_20261122_060311_220_97064aac.jpg': STUDIO_FLEET_IMAGES.coaster,
  '/src/assets/images/hero_mobility_pakistan_1794584048013.jpg': heroMobilityImg,
};

function upgradeLegacyFleetUrl(src?: string, slug?: string, alt?: string): string | undefined {
  if (!src) return undefined;
  if (BUNDLED_IMAGE_MAP[src]) return BUNDLED_IMAGE_MAP[src];
  if (src.includes('62d315d8') || src.includes('IMG_20261122_060311')) return STUDIO_FLEET_IMAGES.coaster;
  if (src.includes('IMG_20261122_060330')) return STUDIO_FLEET_IMAGES.van12;
  if (src.includes('925784482')) return STUDIO_FLEET_IMAGES.van7;
  if (src.includes('916953855')) return STUDIO_FLEET_IMAGES.rickshaw;
  if (src.includes('bdc66892')) return STUDIO_FLEET_IMAGES.economy;
  if (src.includes('07f55188')) return STUDIO_FLEET_IMAGES.comfort;
  if (src.includes('41da016d')) return STUDIO_FLEET_IMAGES.comfortPlus;
  if (src.includes('69428081')) return STUDIO_FLEET_IMAGES.sedan;
  if (src.includes('c0a1f9c4')) return STUDIO_FLEET_IMAGES.premium;
  if (src.includes('0098bb35')) return STUDIO_FLEET_IMAGES.luxurySedan;
  if (src.includes('5738bcef')) return STUDIO_FLEET_IMAGES.suv;
  if (src.includes('870b3d87')) return STUDIO_FLEET_IMAGES.van7;
  if (src.includes('490eae0d')) {
    const key = `${slug || ''} ${alt || ''}`.toLowerCase();
    return key.includes('15') || key.includes('grand cabin') ? STUDIO_FLEET_IMAGES.van15 : STUDIO_FLEET_IMAGES.van12;
  }
  if (src.includes('c7652efa')) return STUDIO_FLEET_IMAGES.bike;
  if (src.includes('3f8f2fd2')) return STUDIO_FLEET_IMAGES.rickshaw;
  if (src.includes('c909eb12')) return STUDIO_FLEET_IMAGES.courier;
  if (src.includes('f0892ee4')) return STUDIO_FLEET_IMAGES.fastback;
  if (src.includes('fca14c88.jpg') || src.includes('45238946.jpg')) {
    return getStudioFleetImageBySlug(slug, alt);
  }
  if (src.includes('fleet_economy') || src.includes('/assets/fleet/economy')) return STUDIO_FLEET_IMAGES.economy;
  if (src.includes('fleet_comfort_plus') || src.includes('/assets/fleet/comfort_plus')) return STUDIO_FLEET_IMAGES.comfortPlus;
  if (src.includes('fleet_comfort') || src.includes('/assets/fleet/comfort')) return STUDIO_FLEET_IMAGES.comfort;
  if (src.includes('fleet_luxury') || src.includes('/assets/fleet/luxury')) return STUDIO_FLEET_IMAGES.luxurySedan;
  if (src.includes('fleet_premium') || src.includes('/assets/fleet/premium')) return STUDIO_FLEET_IMAGES.premium;
  if (src.includes('fleet_sedan') || src.includes('/assets/fleet/sedan')) return STUDIO_FLEET_IMAGES.sedan;
  if (src.includes('fleet_suv') || src.includes('/assets/fleet/suv')) return STUDIO_FLEET_IMAGES.suv;
  if (src.includes('/assets/fleet/van7')) return STUDIO_FLEET_IMAGES.van7;
  if (src.includes('/assets/fleet/van12')) return STUDIO_FLEET_IMAGES.van12;
  if (src.includes('/assets/fleet/van15')) return STUDIO_FLEET_IMAGES.van15;
  if (src.includes('/assets/fleet/coaster')) return STUDIO_FLEET_IMAGES.coaster;
  if (src.includes('fleet_bike') || src.includes('/assets/fleet/bike')) return STUDIO_FLEET_IMAGES.bike;
  if (src.includes('/assets/fleet/rickshaw')) return STUDIO_FLEET_IMAGES.rickshaw;
  if (src.startsWith('/src/assets/') || src.startsWith('/assets/fleet_')) {
    return getStudioFleetImageBySlug(slug, alt);
  }
  return src;
}

function resolveFallbackFleetImage(alt?: string, slug?: string): string | undefined {
  return getStudioFleetImageBySlug(slug, alt);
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

  const directSrc = upgradeLegacyFleetUrl(src, categorySlug, alt);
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
  const isObsidianCutout = isStudioBlackVehicleImage(effectiveSrc);
  const isWhiteStudioCutout = isStudioWhiteVehicleImage(effectiveSrc);

  if (isWhiteStudioCutout) {
    return (
      <div
        style={{ background: 'linear-gradient(180deg, #FFFFFF 0%, #F7F9FC 65%, #EAEEF5 100%)' }}
        className={`${className} pr-no-recolor relative overflow-hidden rounded-xl shrink-0 select-none flex items-center justify-center`}
      >
        <img
          src={effectiveSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!failed) setFailed(true);
          }}
          className="relative z-10 w-full h-full object-contain object-center mix-blend-multiply scale-[1.2] -translate-y-[3.5%] select-none pointer-events-none"
        />
      </div>
    );
  }

  if (isObsidianCutout) {
    return (
      <div
        style={{ background: 'linear-gradient(180deg, #1B1D24 0%, #101218 65%, #090A0E 100%)' }}
        className={`${className} pr-no-recolor relative overflow-hidden rounded-xl shrink-0 select-none flex items-center justify-center`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 18%, rgba(244,196,48,0.16) 0%, rgba(255,255,255,0.06) 40%, rgba(0,0,0,0) 72%)',
          }}
        />
        <img
          src={effectiveSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!failed) setFailed(true);
          }}
          className="relative z-10 w-full h-full object-contain object-center brightness-[1.06] contrast-[1.04] scale-[1.06] select-none pointer-events-none"
        />
      </div>
    );
  }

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
      className={`${className} ${
        hasExplicitObjectFit ? 'object-center bg-[#F8F6F0]' : '!object-contain object-center bg-[#F8F6F0]'
      } rounded-xl shrink-0 select-none`}
    />
  );
};
