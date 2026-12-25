import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Car,
  Check,
  ChevronRight,
  CreditCard,
  Download,
  ExternalLink,
  Globe,
  HelpCircle,
  Info,
  LayoutGrid,
  Lock,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  COLOR_THEME_IDS,
  CORE_THEME_IDS,
  DRIVER_HOME_STYLES,
  PASSENGER_HOME_STYLES,
  USER_VISIBLE_THEMES,
  readSavedUiScale,
  useTheme,
  type AppUiScale,
} from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import { playNotificationBell, RIDE_BELL_OPTIONS, type RideBellSoundId } from '../utils/rideBell';
import type { Language } from '../types';

export type DrawerPageId =
  | 'main'
  | 'settings'
  | 'layout'
  | 'bell'
  | 'map'
  | 'privacy'
  | 'payment'
  | 'driving'
  | 'backup'
  | 'help'
  | 'about';

const PREFS_KEY = 'prorider_unified_settings_v1';

interface DrawerPrefs {
  gpsHighAccuracy: boolean;
  mapStyle: 'auto' | 'light' | 'dark' | 'satellite';
  primaryCity: string;
  timeFormat: '12h' | '24h';
  maskPhoneUntilBooking: boolean;
  shareLocationDuringTrip: boolean;
  securityAlerts: boolean;
  preferredPayment: 'cash' | 'jazzcash' | 'easypaisa' | 'bank';
  payoutAccount: string;
  drivePickDrop: boolean;
  driveRideShare: boolean;
  driveFuelShare: boolean;
  driveAutoAccept: boolean;
  driveDaysPreset: 'mon_fri' | 'mon_sat' | 'full_week';
}

const DEFAULT_DRAWER_PREFS: DrawerPrefs = {
  gpsHighAccuracy: true,
  mapStyle: 'auto',
  primaryCity: 'Islamabad',
  timeFormat: '12h',
  maskPhoneUntilBooking: true,
  shareLocationDuringTrip: true,
  securityAlerts: true,
  preferredPayment: 'cash',
  payoutAccount: '',
  drivePickDrop: true,
  driveRideShare: true,
  driveFuelShare: true,
  driveAutoAccept: false,
  driveDaysPreset: 'mon_fri',
};

function readDrawerPrefs(): DrawerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_DRAWER_PREFS;
    return { ...DEFAULT_DRAWER_PREFS, ...(JSON.parse(raw) || {}) };
  } catch {
    return DEFAULT_DRAWER_PREFS;
  }
}

function writeDrawerPrefs(next: DrawerPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

interface SoftSwitchRowProps {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  isDark: boolean;
}

const SoftSwitchRow: React.FC<SoftSwitchRowProps> = ({ label, desc, checked, onChange, isDark }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`pr-no-3d w-full min-h-[54px] px-3.5 py-3 rounded-2xl flex items-center justify-between gap-3 text-start transition-colors ${
      isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100/70'
    }`}
  >
    <div className="min-w-0 flex-1">
      <div className={`text-[13.5px] font-bold ${isDark ? 'text-zinc-100' : 'text-ds-text'}`}>{label}</div>
      {desc && (
        <div className={`text-[11px] leading-snug mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{desc}</div>
      )}
    </div>
    <span
      className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 ${
        checked ? 'bg-ds-gold' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

export interface DrawerSubPageProps {
  role: 'passenger' | 'partner';
  lang: Language;
  page: Exclude<DrawerPageId, 'main' | 'bell'>;
  bellSound: RideBellSoundId;
  aiEnabled?: boolean;
  profilePublished?: boolean;
  onToggleProfilePublished?: () => void;
  onChangePage: (page: DrawerPageId) => void;
  onCloseDrawer: () => void;
  onChangeLang?: (next: Language) => void;
  onOpenWallet?: () => void;
  onOpenSupport?: () => void;
  onNavigateRoute?: (path: string) => void;
  installButtonSlot?: React.ReactNode;
  embedded?: boolean;
}

export const DrawerSubPageContent: React.FC<DrawerSubPageProps> = ({
  role,
  lang,
  page,
  bellSound,
  aiEnabled = false,
  profilePublished,
  onToggleProfilePublished,
  onChangePage,
  onCloseDrawer,
  onChangeLang,
  onOpenWallet,
  onOpenSupport,
  onNavigateRoute,
  installButtonSlot,
  embedded = false,
}) => {
  const {
    isDark,
    themeId,
    themeMeta,
    setThemeId,
    uiScale,
    setUiScale,
    passengerHomeStyle,
    enabledPassengerHomeStyles,
    hasLocalHomeStyleOverride,
    setPassengerHomeStyle,
    resetPassengerHomeStyleToAdmin,
    classicNavBarTone,
    setClassicNavBarTone,
    driverHomeStyle,
    enabledDriverHomeStyles,
    hasLocalDriverHomeStyleOverride,
    setDriverHomeStyle,
    resetDriverHomeStyleToAdmin,
    uiControls,
  } = useTheme();
  const toast = useToast();
  const [prefs, setPrefs] = useState<DrawerPrefs>(() => readDrawerPrefs());
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [themesExpanded, setThemesExpanded] = useState(false);
  const [sizeExpanded, setSizeExpanded] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
    if (embedded && typeof window !== 'undefined') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }, [page, role, embedded]);

  const updatePref = <K extends keyof DrawerPrefs>(key: K, val: DrawerPrefs[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: val };
      writeDrawerPrefs(next);
      return next;
    });
  };

  const backTarget: DrawerPageId =
    page === 'settings' || page === 'help' || page === 'about' ? 'main' : 'settings';

  const pageTitle = (() => {
    switch (page) {
      case 'settings':
        return tr(lang, 'App Settings', 'ایپ سیٹنگز');
      case 'layout':
        return tr(lang, 'App Layout', 'ایپ لے آؤٹ');
      case 'map':
        return tr(lang, 'Map & Navigation', 'میپ اور لوکیشن');
      case 'privacy':
        return tr(lang, 'Privacy & Security', 'پرائیویسی اور سکیورٹی');
      case 'payment':
        return tr(lang, 'Payment & Wallet', 'ادائیگی اور والیٹ');
      case 'driving':
        return tr(lang, 'Driving Preferences', 'ڈرائیونگ سیٹنگز');
      case 'backup':
        return tr(lang, 'Backup, Cache & Reset', 'بیک اپ، کیش اور ری سیٹ');
      case 'help':
        return tr(lang, 'Help & FAQs', 'مدد اور عام سوالات');
      case 'about':
        return tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں');
    }
  })();

  const faqs =
    role === 'passenger'
      ? [
          {
            qEn: 'How does Pick & Drop Monthly lock pricing work?',
            qUr: 'ماہانہ پک اینڈ ڈراپ کا فکس کرایہ کیسے کام کرتا ہے؟',
            aEn: 'Monthly Pick & Drop packages guarantee verified daily captains for 22, 26, or 30 working days with transparent upfront PKR pricing.',
            aUr: 'ماہانہ پک اینڈ ڈراپ پیکج میں 22، 26 یا 30 دن کے لیے تصدیق شدہ کیپٹن اور واضح کرایہ پہلے سے طے ہوتا ہے۔',
          },
          {
            qEn: 'Can I negotiate or choose my own fare?',
            qUr: 'کیا میں خود کرایہ تجویز کر سکتا ہوں؟',
            aEn: 'Yes. Tap "Where to & for how much?" on Home, adjust your fare offer, and verified nearby drivers reply right away.',
            aUr: 'جی ہاں! ہوم پیج پر اپنا روٹ اور کرایہ درج کریں، قریبی ڈرائیورز فوری آفر بھیجیں گے۔',
          },
          {
            qEn: 'How do Ride Sharing and Fuel Sharing save money?',
            qUr: 'رائیڈ شیئرنگ اور فیول شیئرنگ سے بچت کیسے ہوتی ہے؟',
            aEn: 'Daily commuters going along the same corridor share AC seats and split fuel cost transparently per seat.',
            aUr: 'ایک ہی روٹ پر جانے والے مسافر اے سی گاڑی کی سیٹ اور فیول کا خرچ آپس میں تقسیم کر لیتے ہیں۔',
          },
          {
            qEn: 'Is my phone number kept private?',
            qUr: 'کیا میرا فون نمبر خفیہ رہتا ہے؟',
            aEn: 'Yes. Your number stays masked until a captain or ride booking is confirmed, and you can tighten privacy anytime inside Privacy Settings.',
            aUr: 'جی ہاں! بکنگ کنفرم ہونے تک آپ کا نمبر خفیہ رہتا ہے اور آپ پرائیویسی سیٹنگز سے اسے کنٹرول کر سکتے ہیں۔',
          },
          {
            qEn: 'What payment methods can I use?',
            qUr: 'میں کن طریقوں سے ادائیگی کر سکتا ہوں؟',
            aEn: 'Pay by Cash, JazzCash, EasyPaisa, Bank Transfer, or directly through your PRO RIDER PKR Wallet.',
            aUr: 'آپ نقد کیش، جاز کیش، ایزی پیسہ، بینک ٹرانسفر یا پرو رائیڈر والیٹ سے ادائیگی کر سکتے ہیں۔',
          },
        ]
      : [
          {
            qEn: 'How do I accept or counter-offer a ride request?',
            qUr: 'رائیڈ درخواست قبول یا جوابی آفر کیسے بھیجیں؟',
            aEn: 'Tap any live card on the feed to view pickup, drop-off, distance, and route map, then tap Accept or adjust your offer.',
            aUr: 'کسی بھی لائیو کارڈ کو کھولیں، نقشہ اور تفصیل دیکھ کر قبول کریں یا اپنی آفر بھیجیں۔',
          },
          {
            qEn: 'How does the 90% Driver / 10% Platform split work?',
            qUr: 'ڈرائیور 90% اور ایپ 10% حصہ کیسے کام کرتا ہے؟',
            aEn: 'You keep 90% of confirmed monthly & ride fares. Escrow releases directly to your Driver Wallet as trips complete.',
            aUr: 'تصدیق شدہ کرایے کا 90% حصہ ڈرائیور کو ملتا ہے اور سفر مکمل ہونے پر والیٹ میں منتقل ہو جاتا ہے۔',
          },
          {
            qEn: 'How can passengers book seats on my daily route?',
            qUr: 'مسافر میرے روزانہ روٹ پر سیٹ کیسے بُک کرتے ہیں؟',
            aEn: 'Publish your daily morning/evening corridor in "My Routes & Seats". Passengers searching that corridor can view and reserve seats immediately.',
            aUr: 'اپنے روزانہ روٹ اور وقت کو "میرے روٹس اور سیٹیں" میں پبلش کریں، مسافر براہِ راست سیٹ ریزرو کر سکیں گے۔',
          },
          {
            qEn: 'Can I change ringtone or enable background ride alerts?',
            qUr: 'کیا میں رنگ ٹون اور بیک گراؤنڈ الرٹ سیٹ کر سکتا ہوں؟',
            aEn: 'Yes. Open App Settings → Ride Bell / Ringtone and press Test to enable loud ringtone alerts & push notifications.',
            aUr: 'جی ہاں، ایپ سیٹنگز میں جا کر "رائیڈ بیل رنگ ٹون" منتخب کریں اور ٹیسٹ دبائیں۔',
          },
        ];

  const handleExportBackup = () => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        role,
        uiScale: readSavedUiScale(),
        preferences: prefs,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `prorider-backup-${role}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(tr(lang, 'Backup downloaded!', 'بیک اپ فائل محفوظ ہو گئی!'));
    } catch {
      toast.error(tr(lang, 'Unable to export backup on this device.', 'اس ڈیوائس پر بیک اپ نہیں بن سکا۔'));
    }
  };

  const handleClearCache = () => {
    try {
      const keysToClear: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('pr_route_cache') || k.startsWith('pr_geo_cache') || k.startsWith('pr_map_')) {
          keysToClear.push(k);
        }
      }
      for (const k of keysToClear) {
        localStorage.removeItem(k);
      }
      toast.success(tr(lang, 'Temporary map & route cache cleared.', 'عارضی میپ اور روٹ کیش صاف ہو گیا۔'));
    } catch {
      toast.success(tr(lang, 'Cache refreshed.', 'کیش ریفریش ہو گیا۔'));
    }
  };

  const handleResetPreferences = () => {
    setPrefs(DEFAULT_DRAWER_PREFS);
    writeDrawerPrefs(DEFAULT_DRAWER_PREFS);
    setUiScale('small');
    resetPassengerHomeStyleToAdmin();
    resetDriverHomeStyleToAdmin();
    toast.success(tr(lang, 'App settings restored to default.', 'ایپ کی سیٹنگز ڈیفالٹ پر بحال ہو گئیں۔'));
  };

  const rowBtnClass =
    'pr-pop-btn w-full min-h-[52px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14px] font-medium hover:bg-zinc-100/75 dark:hover:bg-white/5 transition-colors text-start';

  const iconBoxClass = isDark
    ? 'w-9 h-9 rounded-xl bg-white/8 text-ds-gold-bright flex items-center justify-center shrink-0'
    : 'w-9 h-9 rounded-xl bg-[#FFF8E1] text-ds-gold-deep flex items-center justify-center shrink-0';

  const neutralIconBoxClass = isDark
    ? 'w-9 h-9 rounded-xl bg-white/8 text-zinc-300 flex items-center justify-center shrink-0'
    : 'w-9 h-9 rounded-xl bg-[#F3F4F6] text-zinc-700 flex items-center justify-center shrink-0';

  return (
    <div key={`drawer-sub-${role}-${page}`} className="pr-step-slide flex-1 flex flex-col min-h-0">
      {/* Unified Step Header: Back <- Title -> Close */}
      <div
        className={`px-5 ${
          embedded ? 'pt-4' : 'pt-[max(1.5rem,env(safe-area-inset-top))]'
        } pb-4 border-b border-zinc-200/70 dark:border-white/10 flex items-center justify-between gap-3 shrink-0`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onChangePage(backTarget)}
            aria-label={tr(lang, 'Back', 'واپس')}
            className="pr-pop-btn w-10 h-10 rounded-full bg-zinc-100/90 dark:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
          </button>
          <h3 className="font-display font-extrabold text-base truncate">{pageTitle}</h3>
        </div>
        {!embedded && (
          <button
            type="button"
            onClick={() => {
              onCloseDrawer();
              onChangePage('main');
            }}
            aria-label={tr(lang, 'Close Menu', 'مینو بند کریں')}
            className="pr-pop-btn w-10 h-10 rounded-full hover:bg-zinc-100 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div
        ref={bodyRef}
        className="flex-1 overflow-y-auto px-4 py-3.5 space-y-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        {/* STEP 2: APP SETTINGS HUB */}
        {page === 'settings' && (
          <>
            <button type="button" onClick={() => onChangePage('bell')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={iconBoxClass}>
                  {bellSound === 'muted' ? (
                    <VolumeX className="w-[18px] h-[18px] text-zinc-400" />
                  ) : (
                    <Volume2 className="w-[18px] h-[18px]" />
                  )}
                </span>
                <span className="truncate">{tr(lang, 'Ride Bell Tone', 'رائیڈ بیل آواز')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => onChangeLang?.(lang === 'ur' ? 'en' : 'ur')}
              className={rowBtnClass}
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={iconBoxClass}>
                  <Globe className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Language', 'زبان')}</span>
              </span>
              <span className="text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright shrink-0">
                {lang === 'ur' ? 'اردو' : 'English'}
              </span>
            </button>

            {/* Collapsible Single-Line Themes List (With Right Arrow -> Opens Vertical Line-by-Line List) */}
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setThemesExpanded((prev) => !prev)}
                aria-expanded={themesExpanded}
                className={rowBtnClass}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={iconBoxClass}>
                    <Palette className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'App Themes', 'ایپ تھیمز')}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-white/60 shadow-2xs shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${themeMeta.bgHex} 0%, ${themeMeta.accentHex} 100%)`,
                    }}
                  />
                  <span className="text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright max-w-[115px] truncate">
                    {(lang === 'ur' ? themeMeta.nameUr : themeMeta.nameEn).replace(/^#\d+\s*/, '')}
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                      themesExpanded ? 'rotate-90 text-ds-gold' : lang === 'ur' ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {themesExpanded && (
                <div
                  className={`mx-1.5 rounded-2xl border p-2 space-y-2.5 ${
                    isDark ? 'bg-white/[0.04] border-white/10' : 'bg-zinc-50/90 border-zinc-200/80'
                  }`}
                >
                  {/* 3 Core Modes: Light, Golden, Dark */}
                  <div className="space-y-1.5">
                    <div className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      {tr(lang, 'Core Modes', 'بنیادی موڈز')}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CORE_THEME_IDS.map((cid) => {
                        const item = USER_VISIBLE_THEMES.find((t) => t.id === cid);
                        if (!item) return null;
                        const selected = themeId === item.id;
                        const cleanLabel = (lang === 'ur' ? item.nameUr : item.nameEn).replace(/^#\d+\s*/, '');
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setThemeId(item.id);
                              toast.success(tr(lang, `Theme: ${cleanLabel}`, `تھیم: ${cleanLabel}`));
                            }}
                            className={`pr-no-3d min-h-[54px] px-2 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-center transition-all cursor-pointer border ${
                              selected
                                ? isDark
                                  ? 'bg-ds-gold/22 border-ds-gold text-white shadow-xs'
                                  : 'bg-white border-ds-gold text-ds-text shadow-xs ring-1 ring-ds-gold/50'
                                : isDark
                                ? 'bg-white/[0.04] border-white/10 text-zinc-200 hover:border-ds-gold/40'
                                : 'bg-white/90 border-zinc-200 text-ds-text hover:border-ds-gold/50'
                            }`}
                          >
                            <span
                              className="w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: item.bgHex,
                                borderColor: item.accentHex,
                              }}
                            >
                              {selected ? (
                                <Check
                                  className="w-3.5 h-3.5 stroke-[3]"
                                  style={{ color: item.isDark ? '#F5D061' : item.accentHex }}
                                />
                              ) : (
                                <span
                                  className="w-2.5 h-2.5 rounded-full"
                                  style={{ backgroundColor: item.accentHex }}
                                />
                              )}
                            </span>
                            <span className="text-[11px] font-extrabold leading-tight truncate max-w-full">
                              {cleanLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3 Color Themes: Blue Dark, Light Blue, Green Fresh */}
                  <div className="space-y-1">
                    <div className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      {tr(lang, 'Color Themes', 'کلر تھیمز')}
                    </div>
                    {COLOR_THEME_IDS.map((cid) => {
                      const item = USER_VISIBLE_THEMES.find((t) => t.id === cid);
                      if (!item) return null;
                      const selected = themeId === item.id;
                      const cleanLabel = (lang === 'ur' ? item.nameUr : item.nameEn).replace(/^#\d+\s*/, '');
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setThemeId(item.id);
                            toast.success(tr(lang, `Theme: ${cleanLabel}`, `تھیم: ${cleanLabel}`));
                          }}
                          className={`pr-no-3d w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-start transition-all cursor-pointer ${
                            selected
                              ? isDark
                                ? 'bg-ds-gold/20 border border-ds-gold/55 text-white'
                                : 'bg-white border border-ds-gold shadow-2xs text-ds-text'
                              : isDark
                              ? 'hover:bg-white/[0.06] text-zinc-200 border border-transparent'
                              : 'hover:bg-white text-ds-text border border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-7 h-7 rounded-full border-2 shrink-0 flex items-center justify-center shadow-xs"
                              style={{
                                backgroundColor: item.bgHex,
                                borderColor: item.accentHex,
                              }}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full"
                                style={{ backgroundColor: item.accentHex }}
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13px] font-extrabold leading-tight truncate">
                                {cleanLabel}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                {lang === 'ur' ? item.descUr : item.descEn}
                              </div>
                            </div>
                          </div>
                          {selected && (
                            <span
                              className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white"
                              style={{ backgroundColor: item.accentHex }}
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {role !== 'partner' && passengerHomeStyle === 'classic' && (
              <div className="px-3 py-2.5 rounded-2xl bg-zinc-100/55 dark:bg-white/4 space-y-2">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="text-[13.5px] font-bold">
                    {tr(lang, 'Classic Navigation Bar Color', 'کلاسک نیویگیشن بار کلر')}
                  </div>
                  <span className="text-[10.5px] font-bold text-zinc-500 dark:text-zinc-400">
                    {classicNavBarTone === 'blue'
                      ? tr(lang, 'Blue Glass', 'بلو گلاس')
                      : classicNavBarTone === 'gold'
                      ? tr(lang, 'Gold Glass', 'گولڈ گلاس')
                      : tr(lang, 'Classic Glass', 'کلاسک گلاس')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setClassicNavBarTone('glass');
                      toast.success(tr(lang, 'Classic bar set to Classic Glass', 'کلاسک نیویگیشن بار کلاسک گلاس ہو گئی'));
                    }}
                    className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-white/75 dark:bg-white/15 backdrop-blur-md text-[#111318] dark:text-white border ${
                      classicNavBarTone === 'glass'
                        ? 'border-[#111318] dark:border-white ring-2 ring-[#D4A017]/55 shadow-sm'
                        : 'border-zinc-300/80 dark:border-white/25 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-white border border-zinc-400 shadow-inner shrink-0" />
                    <span className="truncate">{tr(lang, 'Classic Glass', 'کلاسک گلاس')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClassicNavBarTone('blue');
                      toast.success(tr(lang, 'Classic bar set to Blue Glass', 'کلاسک نیویگیشن بار بلو گلاس ہو گئی'));
                    }}
                    className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-[#DBEAFE]/80 dark:bg-[#1D4ED8]/75 backdrop-blur-md text-[#0C1E4A] dark:text-white border ${
                      classicNavBarTone === 'blue'
                        ? 'border-[#2563EB] dark:border-[#93C5FD] ring-2 ring-[#3B82F6]/55 shadow-sm'
                        : 'border-[#93C5FD]/60 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6] border border-white/90 shrink-0" />
                    <span className="truncate">{tr(lang, 'Blue Glass', 'بلو گلاس')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClassicNavBarTone('gold');
                      toast.success(tr(lang, 'Classic bar set to Gold Glass', 'کلاسک نیویگیشن بار گولڈ گلاس ہو گئی'));
                    }}
                    className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-[#FEF3C7]/85 dark:bg-[#5E4510]/70 backdrop-blur-md text-[#111318] dark:text-white border ${
                      classicNavBarTone === 'gold'
                        ? 'border-[#B8860B] ring-2 ring-[#D4AF37]/65 shadow-sm'
                        : 'border-[#D4A017]/50 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D4A017] border border-[#FFF7DA] shrink-0" />
                    <span className="truncate">{tr(lang, 'Gold Glass', 'گولڈ گلاس')}</span>
                  </button>
                </div>
              </div>
            )}

            <button type="button" onClick={() => onChangePage('layout')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={iconBoxClass}>
                  <LayoutGrid className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'App Layout', 'ایپ لے آؤٹ')}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright">
                  {role === 'partner'
                    ? (() => {
                        const activeDriverStyle =
                          DRIVER_HOME_STYLES.find((s) => s.id === driverHomeStyle) ||
                          DRIVER_HOME_STYLES[0];
                        return tr(lang, activeDriverStyle.nameEn, activeDriverStyle.nameUr);
                      })()
                    : (() => {
                        const activeStyle =
                          PASSENGER_HOME_STYLES.find((s) => s.id === passengerHomeStyle) ||
                          PASSENGER_HOME_STYLES[0];
                        return tr(lang, activeStyle.nameEn, activeStyle.nameUr);
                      })()}
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {/* Collapsible Single-Line Font & Display Size Selector (Small / Medium / Large) */}
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setSizeExpanded((prev) => !prev)}
                aria-expanded={sizeExpanded}
                className={rowBtnClass}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={neutralIconBoxClass}>
                    <Type className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Font & Display Size', 'فونٹ اور ایپ سائز')}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright">
                    {uiScale === 'small'
                      ? tr(lang, 'Small', 'سمال')
                      : uiScale === 'large'
                      ? tr(lang, 'Large', 'لارج')
                      : tr(lang, 'Medium', 'میڈیم')}
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                      sizeExpanded ? 'rotate-90 text-ds-gold' : lang === 'ur' ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {sizeExpanded && (
                <div
                  className={`mx-1.5 rounded-2xl border p-1.5 space-y-1 ${
                    isDark ? 'bg-white/[0.04] border-white/10' : 'bg-zinc-50/90 border-zinc-200/80'
                  }`}
                >
                  {(
                    [
                      {
                        id: 'small' as AppUiScale,
                        en: 'Small (Compact)',
                        ur: 'سمال (کمپیکٹ)',
                        descEn: 'Clean compact text & buttons (85%)',
                        descUr: 'چھوٹا اور صاف سائز (85%)',
                      },
                      {
                        id: 'normal' as AppUiScale,
                        en: 'Medium (Standard)',
                        ur: 'میڈیم (معیاری)',
                        descEn: 'Balanced everyday reading size (100%)',
                        descUr: 'درمیانہ اور متوازن سائز (100%)',
                      },
                      {
                        id: 'large' as AppUiScale,
                        en: 'Large (Comfort)',
                        ur: 'لارج (بڑا)',
                        descEn: 'Extra readable larger text & buttons (115%)',
                        descUr: 'بڑا اور واضح سائز (115%)',
                      },
                    ] as const
                  ).map((sz) => {
                    const active = uiScale === sz.id;
                    return (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => {
                          setUiScale(sz.id);
                          toast.success(tr(lang, `Size: ${sz.en}`, `سائز: ${sz.ur}`));
                        }}
                        className={`pr-no-3d w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-start transition-all cursor-pointer ${
                          active
                            ? isDark
                              ? 'bg-ds-gold/20 border border-ds-gold/55 text-white'
                              : 'bg-white border border-ds-gold shadow-2xs text-ds-text'
                            : isDark
                            ? 'hover:bg-white/[0.06] text-zinc-200 border border-transparent'
                            : 'hover:bg-white text-ds-text border border-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-extrabold leading-tight">
                            {tr(lang, sz.en, sz.ur)}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {tr(lang, sz.descEn, sz.descUr)}
                          </div>
                        </div>
                        {active && (
                          <span className="w-5 h-5 rounded-full bg-ds-gold text-ds-ink flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button type="button" onClick={() => onChangePage('map')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={neutralIconBoxClass}>
                  <MapPin className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Map & Navigation', 'میپ اور لوکیشن')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button type="button" onClick={() => onChangePage('privacy')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
                  }`}
                >
                  <Lock className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Privacy & Security', 'پرائیویسی اور سکیورٹی')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button type="button" onClick={() => onChangePage('payment')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={neutralIconBoxClass}>
                  <CreditCard className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Payment Preferences', 'ادائیگی کی سیٹنگز')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {role === 'partner' && (
              <button type="button" onClick={() => onChangePage('driving')} className={rowBtnClass}>
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={iconBoxClass}>
                    <Car className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Driving & Ride Types', 'ڈرائیونگ اور سروسز')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}

            <button type="button" onClick={() => onChangePage('backup')} className={rowBtnClass}>
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={neutralIconBoxClass}>
                  <Download className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Backup, Cache & Reset', 'بیک اپ، کیش اور ری سیٹ')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                onCloseDrawer();
                onChangePage('main');
                window.dispatchEvent(new CustomEvent('open-prorider-permissions'));
              }}
              className={rowBtnClass}
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
                  }`}
                >
                  <ShieldCheck className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'App Permissions', 'ایپ پرمیشنز')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {aiEnabled && (
              <button
                type="button"
                onClick={() => {
                  onCloseDrawer();
                  onChangePage('main');
                  window.dispatchEvent(new CustomEvent('open-prorider-ai-copilot'));
                }}
                className={rowBtnClass}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={iconBoxClass}>
                    <Sparkles className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'AI Assistant', 'اے آئی اسسٹنٹ')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}

            {installButtonSlot && <div className="pt-2 px-1">{installButtonSlot}</div>}
          </>
        )}

        {/* SUB-PAGE: APP LAYOUT MODE SELECTOR (PASSENGER 3 MODES / DRIVER 2 MODES) */}
        {page === 'layout' && role === 'partner' && (
          <div className="space-y-3">
            <div className="rounded-2xl p-3.5 bg-zinc-100/70 dark:bg-white/5 border border-zinc-200/70 dark:border-white/10">
              <p className="text-xs font-bold text-zinc-700 dark:text-zinc-200 leading-relaxed">
                {tr(
                  lang,
                  'Choose your Driver Home feed style. Both modes keep floating Go Now, AI Assistant, and Online/Offline controls pinned cleanly at the top.',
                  'ڈرائیور ہوم اسکرین کا لے آؤٹ منتخب کریں۔ دونوں موڈز میں اوپر Go Now، AI اور Online/Offline بٹنز فکس رہیں گے۔'
                )}
              </p>
            </div>

            <div className="space-y-2.5">
              {DRIVER_HOME_STYLES.filter((s) => enabledDriverHomeStyles.includes(s.id)).map((style) => {
                const active = driverHomeStyle === style.id;
                const isAdminDefault = (uiControls.driverHomeStyle || 'general') === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => {
                      setDriverHomeStyle(style.id);
                      toast.success(
                        tr(
                          lang,
                          `Driver layout switched to ${style.nameEn}`,
                          `ڈرائیور لے آؤٹ "${style.nameUr}" فعال ہو گیا`
                        )
                      );
                    }}
                    className={`pr-pop-btn w-full rounded-2xl p-3.5 text-start border-2 transition-all space-y-2.5 ${
                      active
                        ? 'border-ds-gold bg-ds-surface-gold/55 dark:bg-[#241E0F] shadow-sm'
                        : isDark
                        ? 'border-white/10 bg-white/4 hover:border-ds-gold/40'
                        : 'border-zinc-200/90 bg-white hover:border-ds-gold/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      {/* Mini Driver Layout Wireframe */}
                      <div
                        className={`w-14 h-16 rounded-xl border p-1.5 flex flex-col justify-between shrink-0 overflow-hidden ${
                          style.id === 'pro_express'
                            ? 'bg-[#080B13] border-[#D4A017]/70'
                            : isDark
                            ? 'bg-[#0B0D12] border-white/15'
                            : 'bg-[#F8F5EE] border-zinc-300/90'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                          <span className="w-4 h-2.5 rounded bg-[#14161E] border border-[#D4A017]" />
                          <span className="w-2.5 h-2.5 rounded-full bg-[#14161E] border border-[#D4A017]" />
                        </div>
                        {style.id === 'general' ? (
                          <div className="flex-1 my-1 rounded-md overflow-hidden border border-zinc-300/80 flex">
                            <span className="flex-1 bg-white dark:bg-zinc-800" />
                            <span className="w-4 bg-[#12141B] flex items-center justify-center">
                              <span className="w-2.5 h-1.5 rounded-xs bg-[#F4C430]" />
                            </span>
                          </div>
                        ) : style.id === 'pro_express' ? (
                          <div className="flex-1 my-1 rounded-md border border-[#D4A017]/50 bg-[#121725] p-0.5 flex flex-col justify-between">
                            <span className="h-2 rounded-xs bg-emerald-400/40" />
                            <span className="h-2 rounded-xs bg-[#F4C430]/75" />
                          </div>
                        ) : (
                          <div className="flex-1 my-1 rounded-md border border-zinc-300/80 bg-white dark:bg-zinc-800 p-0.5 grid grid-cols-3 gap-0.5">
                            <span className="rounded-xs bg-emerald-500/25" />
                            <span className="rounded-xs bg-zinc-300/50" />
                            <span className="rounded-xs bg-[#FAF6EC] border border-[#E5D3A6]" />
                          </div>
                        )}
                        <div
                          className={`h-2 rounded-full border border-[#D4A017]/60 ${
                            style.id === 'pro_express' ? 'bg-[#141A2A]' : 'bg-white/90 dark:bg-white/20'
                          }`}
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="font-display text-[14.5px] font-extrabold leading-tight">
                            {tr(lang, style.nameEn, style.nameUr)}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-ds-gold/20 text-ds-gold-deep dark:text-ds-gold-bright">
                            {tr(lang, style.badgeEn, style.badgeUr)}
                          </span>
                          {isAdminDefault && (
                            <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                              {tr(lang, 'Global', 'گلوبل')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400 leading-snug">
                          {tr(lang, style.descEn, style.descUr)}
                        </p>
                      </div>

                      <span
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                          active
                            ? 'bg-ds-gold border-ds-gold text-[#0D0D10]'
                            : 'border-zinc-300 dark:border-white/25'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {hasLocalDriverHomeStyleOverride && (
              <button
                type="button"
                onClick={() => {
                  resetDriverHomeStyleToAdmin();
                  toast.success(tr(lang, 'Restored Admin global driver layout.', 'ایڈمن کا گلوبل ڈرائیور لے آؤٹ بحال ہو گیا۔'));
                }}
                className="pr-pop-btn w-full min-h-[44px] rounded-2xl border border-zinc-300 dark:border-white/15 bg-zinc-100/70 dark:bg-white/5 text-xs font-extrabold flex items-center justify-center gap-2 hover:border-ds-gold/60 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Use Admin Default Layout', 'ایڈمن کا ڈیفالٹ لے آؤٹ استعمال کریں')}</span>
              </button>
            )}
          </div>
        )}

        {page === 'layout' && role !== 'partner' && (
          <div className="space-y-3">
            <div className="rounded-2xl p-3.5 bg-zinc-100/70 dark:bg-white/5 border border-zinc-200/70 dark:border-white/10">
              <p className="text-xs font-bold text-zinc-700 dark:text-zinc-200 leading-relaxed">
                {tr(
                  lang,
                  'Choose how your Home screen looks. All booking, voice, and route features work seamlessly in every mode.',
                  'اپنی ہوم اسکرین کا لے آؤٹ منتخب کریں۔ بکنگ، وائس اور روٹس کی تمام سہولیات ہر موڈ میں مکمل کام کرتی ہیں۔'
                )}
              </p>
            </div>

            <div className="space-y-2.5">
              {PASSENGER_HOME_STYLES.filter((s) =>
                enabledPassengerHomeStyles.includes(s.id)
              ).map((style) => {
                const active = passengerHomeStyle === style.id;
                const isAdminDefault = (uiControls.passengerHomeStyle || 'lite') === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => {
                      setPassengerHomeStyle(style.id);
                      toast.success(
                        tr(
                          lang,
                          `Layout switched to ${style.nameEn}`,
                          `لے آؤٹ "${style.nameUr}" فعال ہو گیا`
                        )
                      );
                    }}
                    className={`pr-pop-btn w-full rounded-2xl p-3.5 text-start border-2 transition-all space-y-2.5 ${
                      active
                        ? 'border-ds-gold bg-ds-surface-gold/55 dark:bg-[#241E0F] shadow-sm'
                        : isDark
                        ? 'border-white/10 bg-white/4 hover:border-ds-gold/40'
                        : 'border-zinc-200/90 bg-white hover:border-ds-gold/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      {/* Mini Layout Wireframe Preview */}
                      <div
                        className={`w-14 h-16 rounded-xl border p-1.5 flex flex-col justify-between shrink-0 overflow-hidden ${
                          isDark ? 'bg-[#0B0D12] border-white/15' : 'bg-[#F8F5EE] border-zinc-300/90'
                        }`}
                      >
                        {style.id === 'classic' && (
                          <>
                            <div className="h-3.5 rounded bg-gradient-to-r from-[#E5B72B]/70 to-[#181A20]/60" />
                            <div className="grid grid-cols-3 gap-0.5">
                              <span className="h-2.5 rounded bg-zinc-400/40" />
                              <span className="h-2.5 rounded bg-zinc-400/40" />
                              <span className="h-2.5 rounded bg-zinc-400/40" />
                            </div>
                            <div className="h-2 rounded bg-zinc-400/30" />
                            <div className="h-2.5 rounded-full bg-[#E5B72B]" />
                          </>
                        )}
                        {style.id === 'map_express' && (
                          <>
                            <div className="h-2 rounded-full bg-white/80 dark:bg-white/20" />
                            <div className="flex-1 my-1 rounded bg-emerald-500/20 border border-emerald-500/40 relative overflow-hidden">
                              <span className="absolute inset-x-1 top-1/2 h-[1.5px] bg-[#E5B72B] -rotate-12" />
                              <span className="absolute left-2 top-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            </div>
                            <div className="h-2.5 rounded-full bg-[#E5B72B]" />
                          </>
                        )}
                        {style.id === 'lite' && (
                          <>
                            <div className="h-2 w-8 rounded bg-zinc-400/50" />
                            <div className="grid grid-cols-2 gap-1 flex-1 my-1">
                              <span className="rounded bg-[#E5B72B]" />
                              <span className="rounded bg-zinc-400/40" />
                              <span className="rounded bg-zinc-400/40" />
                              <span className="rounded bg-zinc-400/40" />
                            </div>
                            <div className="h-2 rounded-full bg-zinc-500/40" />
                          </>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="font-display text-[14.5px] font-extrabold leading-tight">
                            {tr(lang, style.nameEn, style.nameUr)}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-ds-gold/20 text-ds-gold-deep dark:text-ds-gold-bright">
                            {tr(lang, style.badgeEn, style.badgeUr)}
                          </span>
                          {isAdminDefault && (
                            <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                              {tr(lang, 'Global', 'گلوبل')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400 leading-snug">
                          {tr(lang, style.descEn, style.descUr)}
                        </p>
                      </div>

                      <span
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                          active
                            ? 'bg-ds-gold border-ds-gold text-[#0D0D10]'
                            : 'border-zinc-300 dark:border-white/25'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/75 dark:bg-white/[0.04] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-ds-text">
                  {tr(lang, 'Classic Bottom Bar Color', 'کلاسک نیچے والی بار کا رنگ')}
                </span>
                <span className="text-[11px] font-bold text-ds-text-muted">
                  {classicNavBarTone === 'blue'
                    ? tr(lang, 'Blue Glass', 'بلو گلاس')
                    : classicNavBarTone === 'gold'
                    ? tr(lang, 'Gold Glass', 'گولڈ گلاس')
                    : tr(lang, 'Classic Glass', 'کلاسک گلاس')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setClassicNavBarTone('glass');
                    toast.success(tr(lang, 'Classic bar: Classic Glass', 'کلاسک بار: کلاسک گلاس'));
                  }}
                  className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-white/75 dark:bg-white/15 backdrop-blur-md text-[#111318] dark:text-white border ${
                    classicNavBarTone === 'glass'
                      ? 'border-[#111318] dark:border-white ring-2 ring-[#D4A017]/55 shadow-sm'
                      : 'border-zinc-300/80 dark:border-white/25 opacity-85 hover:opacity-100'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-white border border-zinc-400 shadow-inner shrink-0" />
                  <span className="truncate">{tr(lang, 'Classic Glass', 'کلاسک گلاس')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClassicNavBarTone('blue');
                    toast.success(tr(lang, 'Classic bar: Blue Glass', 'کلاسک بار: بلو گلاس'));
                  }}
                  className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-[#DBEAFE]/80 dark:bg-[#1D4ED8]/75 backdrop-blur-md text-[#0C1E4A] dark:text-white border ${
                    classicNavBarTone === 'blue'
                      ? 'border-[#2563EB] dark:border-[#93C5FD] ring-2 ring-[#3B82F6]/55 shadow-sm'
                      : 'border-[#93C5FD]/60 opacity-85 hover:opacity-100'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6] border border-white/90 shrink-0" />
                  <span className="truncate">{tr(lang, 'Blue Glass', 'بلو گلاس')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClassicNavBarTone('gold');
                    toast.success(tr(lang, 'Classic bar: Gold Glass', 'کلاسک بار: گولڈ گلاس'));
                  }}
                  className={`pr-no-3d pr-no-recolor min-h-[42px] rounded-xl px-2 flex items-center justify-center gap-1.5 text-[11px] font-extrabold transition-all cursor-pointer bg-[#FEF3C7]/85 dark:bg-[#5E4510]/70 backdrop-blur-md text-[#111318] dark:text-white border ${
                    classicNavBarTone === 'gold'
                      ? 'border-[#B8860B] ring-2 ring-[#D4AF37]/65 shadow-sm'
                      : 'border-[#D4A017]/50 opacity-85 hover:opacity-100'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D4A017] border border-[#FFF7DA] shrink-0" />
                  <span className="truncate">{tr(lang, 'Gold Glass', 'گولڈ گلاس')}</span>
                </button>
              </div>
            </div>

            {hasLocalHomeStyleOverride && (
              <button
                type="button"
                onClick={() => {
                  resetPassengerHomeStyleToAdmin();
                  toast.success(tr(lang, 'Restored Admin global layout.', 'ایڈمن کا گلوبل لے آؤٹ بحال ہو گیا۔'));
                }}
                className="pr-pop-btn w-full min-h-[44px] rounded-2xl border border-zinc-300 dark:border-white/15 bg-zinc-100/70 dark:bg-white/5 text-xs font-extrabold flex items-center justify-center gap-2 hover:border-ds-gold/60 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Use Admin Default Layout', 'ایڈمن کا ڈیفالٹ لے آؤٹ استعمال کریں')}</span>
              </button>
            )}
          </div>
        )}

        {/* STEP 3: MAP & NAVIGATION */}
        {page === 'map' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 px-1">
                {tr(lang, 'Map Display Style', 'میپ دکھانے کا انداز')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'auto', en: 'Auto Theme', ur: 'آٹو تھیم' },
                    { id: 'light', en: 'Light Street', ur: 'لائٹ میپ' },
                    { id: 'dark', en: 'Night Map', ur: 'نائٹ میپ' },
                    { id: 'satellite', en: 'Satellite View', ur: 'سیٹلائٹ ویو' },
                  ] as const
                ).map((opt) => {
                  const active = prefs.mapStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updatePref('mapStyle', opt.id);
                        toast.success(tr(lang, `Map style: ${opt.en}`, `میپ: ${opt.ur}`));
                      }}
                      className={`pr-pop-btn min-h-[46px] px-3 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                          : isDark
                          ? 'bg-white/5 border-white/10 text-zinc-200'
                          : 'bg-white border-zinc-200/80 text-zinc-700'
                      }`}
                    >
                      <span>{tr(lang, opt.en, opt.ur)}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-zinc-100/50 dark:bg-white/4 divide-y divide-zinc-200/60 dark:divide-white/8">
              <SoftSwitchRow
                label={tr(lang, 'High-Accuracy GPS', 'درست لائیو جی پی ایس')}
                desc={tr(lang, 'Improve pickup pin & turn-by-turn precision', 'پِک اپ پن اور روٹ کی درستگی بہتر بنائیں')}
                checked={prefs.gpsHighAccuracy}
                onChange={(v) => updatePref('gpsHighAccuracy', v)}
                isDark={isDark}
              />
            </div>

            <div className="space-y-2 px-1">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {tr(lang, 'Primary Operating City', 'بنیادی شہر')}
              </label>
              <select
                value={prefs.primaryCity}
                onChange={(e) => {
                  updatePref('primaryCity', e.target.value);
                  toast.success(tr(lang, `City set to ${e.target.value}`, `شہر ${e.target.value} سیٹ ہو گیا`));
                }}
                className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl border text-sm font-bold outline-none ${
                  isDark
                    ? 'bg-white/5 border-white/15 text-white'
                    : 'bg-white border-zinc-200 text-ds-text'
                }`}
              >
                <option value="Islamabad">Islamabad</option>
                <option value="Rawalpindi">Rawalpindi</option>
                <option value="Lahore">Lahore</option>
                <option value="Karachi">Karachi</option>
                <option value="Peshawar">Peshawar</option>
              </select>
            </div>

            <div className="flex items-center justify-between px-1 pt-1">
              <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                {tr(lang, 'Time Display', 'وقت کا انداز')}
              </span>
              <div className="flex gap-1.5">
                {(['12h', '24h'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => updatePref('timeFormat', fmt)}
                    className={`min-h-[38px] px-4 rounded-xl border text-xs font-extrabold transition-colors ${
                      prefs.timeFormat === fmt
                        ? 'bg-ds-gold border-ds-gold text-ds-ink'
                        : isDark
                        ? 'bg-white/5 border-white/10 text-zinc-300'
                        : 'bg-white border-zinc-200 text-zinc-700'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: PRIVACY & SECURITY */}
        {page === 'privacy' && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-zinc-100/50 dark:bg-white/4 divide-y divide-zinc-200/60 dark:divide-white/8">
              {role === 'partner' && onToggleProfilePublished && (
                <SoftSwitchRow
                  label={tr(lang, 'Public Driver Profile', 'پبلک ڈرائیور پروفائل')}
                  desc={tr(lang, 'Allow matching passengers to view your verified profile', 'مسافروں کو آپ کا تصدیق شدہ پروفائل دکھائیں')}
                  checked={Boolean(profilePublished)}
                  onChange={() => onToggleProfilePublished()}
                  isDark={isDark}
                />
              )}
              <SoftSwitchRow
                label={tr(lang, 'Hide Phone Until Confirmed', 'تصدیق تک فون نمبر خفیہ رکھیں')}
                desc={tr(lang, 'Keep phone private before ride acceptance', 'بکنگ کنفرم ہونے تک نمبر شیئر نہ ہو')}
                checked={prefs.maskPhoneUntilBooking}
                onChange={(v) => updatePref('maskPhoneUntilBooking', v)}
                isDark={isDark}
              />
              <SoftSwitchRow
                label={tr(lang, 'Live GPS Only During Ride', 'لوکیشن صرف سفر کے دوران')}
                desc={tr(lang, 'Automatically stop sharing when trip finishes', 'سفر ختم ہوتے ہی لائیو لوکیشن بند ہو جائے')}
                checked={prefs.shareLocationDuringTrip}
                onChange={(v) => updatePref('shareLocationDuringTrip', v)}
                isDark={isDark}
              />
              <SoftSwitchRow
                label={tr(lang, 'Security & Sign-In Alerts', 'سکیورٹی اور لاگ ان الرٹس')}
                desc={tr(lang, 'Alert me on new device login or account updates', 'نئے لاگ ان یا تبدیلی پر فوری اطلاع دیں')}
                checked={prefs.securityAlerts}
                onChange={(v) => updatePref('securityAlerts', v)}
                isDark={isDark}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                onCloseDrawer();
                onChangePage('main');
                window.dispatchEvent(new CustomEvent('open-prorider-permissions'));
              }}
              className={`pr-pop-btn w-full min-h-[48px] px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between ${
                isDark ? 'bg-white/5 border-white/10 text-zinc-100' : 'bg-white border-zinc-200/80 text-ds-text'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Shield className="w-4 h-4 text-ds-gold" />
                <span>{tr(lang, 'Manage Device Permissions', 'ڈیوائس پرمیشنز منظم کریں')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {onNavigateRoute && (
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onChangePage('main');
                    onNavigateRoute('/privacy');
                  }}
                  className={`pr-pop-btn w-full min-h-[46px] px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between ${
                    isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-white border-zinc-200/80 text-zinc-700'
                  }`}
                >
                  <span>{tr(lang, 'Read Privacy Policy', 'پرائیویسی پالیسی پڑھیں')}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onChangePage('main');
                    onNavigateRoute('/delete-account');
                  }}
                  className="pr-pop-btn w-full min-h-[46px] px-4 py-2.5 rounded-2xl border border-rose-500/25 bg-rose-500/8 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-between"
                >
                  <span>{tr(lang, 'Account Deletion Request', 'اکاؤنٹ ڈیلیٹ درخواست')}</span>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: PAYMENT & WALLET */}
        {page === 'payment' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 px-1">
                {tr(lang, 'Default Payment Method', 'بنیادی طریقہ ادائیگی')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'cash', en: 'Cash', ur: 'نقد (کیش)' },
                    { id: 'jazzcash', en: 'JazzCash', ur: 'جاز کیش' },
                    { id: 'easypaisa', en: 'EasyPaisa', ur: 'ایزی پیسہ' },
                    { id: 'bank', en: 'Bank Transfer', ur: 'بینک ٹرانسفر' },
                  ] as const
                ).map((opt) => {
                  const active = prefs.preferredPayment === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updatePref('preferredPayment', opt.id);
                        toast.success(tr(lang, 'Default payment method updated.', 'طریقہ ادائیگی محفوظ ہو گیا۔'));
                      }}
                      className={`pr-pop-btn min-h-[46px] px-3 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                          : isDark
                          ? 'bg-white/5 border-white/10 text-zinc-200'
                          : 'bg-white border-zinc-200/80 text-zinc-700'
                      }`}
                    >
                      <span>{tr(lang, opt.en, opt.ur)}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {role === 'partner' && (
              <div className="space-y-1.5 px-1">
                <label className="block text-xs font-bold text-zinc-500 dark:text-zinc-400">
                  {tr(lang, 'Payout Account / IBAN / Mobile', 'پے آؤٹ اکاؤنٹ / موبائل نمبر')}
                </label>
                <input
                  type="text"
                  value={prefs.payoutAccount}
                  onChange={(e) => updatePref('payoutAccount', e.target.value)}
                  placeholder="03XX-XXXXXXX / PKXX..."
                  className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl border font-mono text-xs font-bold outline-none ${
                    isDark
                      ? 'bg-white/5 border-white/15 text-white placeholder:text-zinc-500'
                      : 'bg-white border-zinc-200 text-ds-text placeholder:text-zinc-400'
                  }`}
                />
              </div>
            )}

            {onOpenWallet && (
              <button
                type="button"
                onClick={() => {
                  onCloseDrawer();
                  onChangePage('main');
                  onOpenWallet();
                }}
                className="pr-no-3d pr-pop-btn w-full min-h-[48px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold flex items-center justify-center gap-2"
              >
                <CreditCard className="w-4 h-4" />
                <span>{tr(lang, 'Open Full Wallet & Top-ups', 'والیٹ اور بیلنس کھولیں')}</span>
              </button>
            )}
          </div>
        )}

        {/* STEP 3: DRIVING PREFERENCES (PARTNER ONLY) */}
        {page === 'driving' && role === 'partner' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-zinc-100/50 dark:bg-white/4 divide-y divide-zinc-200/60 dark:divide-white/8">
              <SoftSwitchRow
                label={tr(lang, 'Pick & Drop Monthly', 'پک اینڈ ڈراپ (ماہانہ)')}
                checked={prefs.drivePickDrop}
                onChange={(v) => updatePref('drivePickDrop', v)}
                isDark={isDark}
              />
              <SoftSwitchRow
                label={tr(lang, 'Ride Sharing Seats', 'رائیڈ شیئرنگ سیٹیں')}
                checked={prefs.driveRideShare}
                onChange={(v) => updatePref('driveRideShare', v)}
                isDark={isDark}
              />
              <SoftSwitchRow
                label={tr(lang, 'Fuel Sharing Split', 'فیول شیئرنگ')}
                checked={prefs.driveFuelShare}
                onChange={(v) => updatePref('driveFuelShare', v)}
                isDark={isDark}
              />
              <SoftSwitchRow
                label={tr(lang, 'Auto-Accept Instant Rides', 'فوری رائیڈز خودکار قبول')}
                checked={prefs.driveAutoAccept}
                onChange={(v) => updatePref('driveAutoAccept', v)}
                isDark={isDark}
              />
            </div>

            <div className="space-y-2 px-1">
              <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {tr(lang, 'Preferred Monthly Schedule', 'پسندیدہ ماہانہ شیڈول')}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'mon_fri', en: '22d Mon–Fri', ur: '22 دن' },
                    { id: 'mon_sat', en: '26d Mon–Sat', ur: '26 دن' },
                    { id: 'full_week', en: '30d Daily', ur: '30 دن' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePref('driveDaysPreset', opt.id)}
                    className={`min-h-[42px] px-2 py-2 rounded-xl border text-[11px] font-extrabold transition-colors ${
                      prefs.driveDaysPreset === opt.id
                        ? 'bg-ds-gold border-ds-gold text-ds-ink'
                        : isDark
                        ? 'bg-white/5 border-white/10 text-zinc-300'
                        : 'bg-white border-zinc-200 text-zinc-700'
                    }`}
                  >
                    {tr(lang, opt.en, opt.ur)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: BACKUP, CACHE & RESET */}
        {page === 'backup' && (
          <div className="space-y-2.5">
            <div className={`p-3.5 rounded-2xl border text-xs leading-relaxed ${
              isDark ? 'bg-white/4 border-white/10 text-zinc-300' : 'bg-[#FFFDF7] border-zinc-200/80 text-zinc-600'
            }`}>
              {tr(
                lang,
                'Download a personal backup of your settings, or clear temporary map caches without affecting your account.',
                'اپنی سیٹنگز کا بیک اپ محفوظ کریں یا بغیر لاگ آؤٹ ہوئے عارضی کیش صاف کریں۔'
              )}
            </div>

            <button
              type="button"
              onClick={handleExportBackup}
              className={`pr-pop-btn w-full min-h-[52px] px-4 py-3 rounded-2xl border flex items-center justify-between text-start ${
                isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-white border-zinc-200/80 text-ds-text'
              }`}
            >
              <span className="flex items-center gap-3">
                <Download className="w-4 h-4 text-ds-gold shrink-0" />
                <span>
                  <span className="block text-[13.5px] font-bold">{tr(lang, 'Download Settings Backup', 'سیٹنگز بیک اپ ڈاؤن لوڈ کریں')}</span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Save preferences as JSON file', 'ترجیحات بطور فائل محفوظ کریں')}
                  </span>
                </span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleClearCache}
              className={`pr-pop-btn w-full min-h-[52px] px-4 py-3 rounded-2xl border flex items-center justify-between text-start ${
                isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-white border-zinc-200/80 text-ds-text'
              }`}
            >
              <span className="flex items-center gap-3">
                <RefreshCw className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <span className="block text-[13.5px] font-bold">{tr(lang, 'Clear Map & Route Cache', 'میپ اور روٹ کیش صاف کریں')}</span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Fixes stale pins & refreshes routes', 'پرانے پن صاف کر کے نیا ڈیٹا لوڈ کریں')}
                  </span>
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={handleResetPreferences}
              className="pr-pop-btn w-full min-h-[52px] px-4 py-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 text-amber-700 dark:text-amber-300 flex items-center gap-3 text-start"
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span>
                <span className="block text-[13.5px] font-bold">{tr(lang, 'Reset App Preferences', 'سیٹنگز ڈیفالٹ پر بحال کریں')}</span>
                <span className="block text-[11px] opacity-80">
                  {tr(lang, 'Restores standard size, map & notifications', 'اسٹینڈرڈ سائز، میپ اور آواز بحال کریں')}
                </span>
              </span>
            </button>
          </div>
        )}

        {/* STEP 2: HELP & FAQs */}
        {page === 'help' && (
          <div className="space-y-3.5">
            <div className={`p-4 rounded-2xl border space-y-3 ${
              isDark ? 'bg-white/5 border-white/10' : 'bg-white border-zinc-200/80'
            }`}>
              <div className="flex items-center gap-3">
                <span className={iconBoxClass}>
                  <MessageCircle className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold">{tr(lang, '24/7 WhatsApp Support', '24/7 واٹس ایپ سپورٹ')}</div>
                  <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">0312 5007782</div>
                </div>
                <a
                  href="https://wa.me/923125007782"
                  target="_blank"
                  rel="noreferrer"
                  className="pr-pop-btn min-h-[40px] px-4 rounded-xl bg-ds-gold text-ds-ink text-xs font-extrabold inline-flex items-center justify-center shrink-0"
                >
                  {tr(lang, 'Chat', 'چیٹ')}
                </a>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href="tel:+923125007782"
                  className={`pr-pop-btn min-h-[42px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5 text-ds-gold" />
                  <span>{tr(lang, 'Call Support', 'کال کریں')}</span>
                </a>
                {onOpenSupport && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseDrawer();
                      onChangePage('main');
                      onOpenSupport();
                    }}
                    className={`pr-pop-btn min-h-[42px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-ds-gold" />
                    <span>{tr(lang, 'Support Tickets', 'ٹکٹ کھولیں')}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                {tr(lang, 'Frequently Asked Questions', 'عام سوالات و جوابات')}
              </div>
              <div className={`rounded-2xl border divide-y overflow-hidden ${
                isDark ? 'bg-white/4 border-white/10 divide-white/8' : 'bg-white border-zinc-200/80 divide-zinc-100'
              }`}>
                {faqs.map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div key={idx} className="px-3.5 py-3">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        className="w-full flex items-center justify-between gap-2.5 text-start min-h-[38px]"
                      >
                        <span className="text-[13px] font-bold leading-snug">
                          {tr(lang, item.qEn, item.qUr)}
                        </span>
                        <ChevronRight
                          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-90 text-ds-gold' : lang === 'ur' ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 pt-1.5">
                          {tr(lang, item.aEn, item.aUr)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: ABOUT PRO RIDER AI */}
        {page === 'about' && (
          <div className="space-y-3">
            <div className={`p-4 rounded-2xl border space-y-2.5 ${
              isDark ? 'bg-white/5 border-white/10' : 'bg-white border-zinc-200/80'
            }`}>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-ds-gold text-ds-ink flex items-center justify-center font-serif font-black text-base shrink-0">
                  PR
                </div>
                <div>
                  <h4 className="font-display font-black text-base">PRO RIDER AI</h4>
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Pakistan Smart Mobility Platform', 'پاکستان اسمارٹ موبلٹی پلیٹ فارم')}
                  </p>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                {tr(
                  lang,
                  'PRO RIDER AI connects daily commuters and intercity travelers with CNIC-verified captains for Instant Rides, Pick & Drop Monthly Plans, Ride Sharing, Fuel Sharing, and Express Couriers.',
                  'پرو رائیڈر اے آئی روزانہ مسافروں اور انٹر سٹی مسافروں کو تصدیق شدہ کیپٹنز کے ساتھ فوری رائیڈ، ماہانہ پک اینڈ ڈراپ، رائیڈ شیئرنگ، فیول شیئرنگ اور کوریئر سروس کے لیے جوڑتا ہے۔'
                )}
              </p>
            </div>

            {[
              {
                enTitle: 'City & Instant Rides',
                urTitle: 'فوری سٹی رائیڈز',
                enDesc: 'Set your destination, offer your own fare, and pick from AC cars, bikes, or vans.',
                urDesc: 'اپنی منزل اور کرایہ تجویز کریں اور قریبی اے سی کار، بائیک یا وین سے فوری سفر کریں۔',
              },
              {
                enTitle: 'Pick & Drop Monthly',
                urTitle: 'ماہانہ پک اینڈ ڈراپ',
                enDesc: '22, 26, or 30 working days schedules for offices, schools, and universities.',
                urDesc: 'دفتر، اسکول اور یونیورسٹی کے لیے 22، 26 یا 30 دن کے بااعتماد ماہانہ شیڈول۔',
              },
              {
                enTitle: 'Safety & CNIC Verification',
                urTitle: 'سیفٹی اور شناختی تصدیق',
                enDesc: 'Verified drivers, masked phone numbers until confirmation, and 24/7 emergency assistance.',
                urDesc: 'تصدیق شدہ ڈرائیورز، محفوظ نمبر سسٹم اور 24/7 ہیلپ لائن کی سہولت۔',
              },
            ].map((block, i) => (
              <div
                key={i}
                className={`p-3.5 rounded-2xl border space-y-1 ${
                  isDark ? 'bg-white/4 border-white/10' : 'bg-white border-zinc-200/80'
                }`}
              >
                <div className="text-xs font-extrabold flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                  <span>{tr(lang, block.enTitle, block.urTitle)}</span>
                </div>
                <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {tr(lang, block.enDesc, block.urDesc)}
                </p>
              </div>
            ))}

            {onNavigateRoute && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onChangePage('main');
                    onNavigateRoute('/about');
                  }}
                  className={`pr-pop-btn min-h-[44px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-white border-zinc-200/80 text-zinc-800'
                  }`}
                >
                  <span>{tr(lang, 'Full About Page', 'مکمل تعارف')}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    onChangePage('main');
                    onNavigateRoute('/privacy');
                  }}
                  className={`pr-pop-btn min-h-[44px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    isDark ? 'bg-white/5 border-white/10 text-zinc-200' : 'bg-white border-zinc-200/80 text-zinc-800'
                  }`}
                >
                  <span>{tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const DrawerBellPicker: React.FC<{
  lang: Language;
  bellSound: RideBellSoundId;
  onChangeBellSound: (id: RideBellSoundId) => void;
  onBack: () => void;
  embedded?: boolean;
}> = ({ lang, bellSound, onChangeBellSound, onBack, embedded = false }) => {
  const { isDark } = useTheme();
  const bellBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (bellBodyRef.current) {
      bellBodyRef.current.scrollTop = 0;
    }
    if (embedded && typeof window !== 'undefined') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }, [embedded]);

  return (
    <div key="drawer-bell-picker" className="pr-step-slide flex-1 flex flex-col">
      <div
        className={`px-5 ${
          embedded ? 'pt-4' : 'pt-[max(1.5rem,env(safe-area-inset-top))]'
        } pb-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={tr(lang, 'Back to Settings', 'سیٹنگز پر واپس')}
            className="pr-pop-btn w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
          </button>
          <h3 className="font-display font-extrabold text-base truncate">
            {tr(lang, 'Ride Bell Tone', 'رائیڈ بیل آواز')}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => playNotificationBell(bellSound === 'muted' ? 'soft_gold' : bellSound, 3)}
          className="pr-pop-btn px-3.5 py-1.5 rounded-full bg-ds-gold text-ds-ink text-xs font-extrabold shrink-0 cursor-pointer"
        >
          {tr(lang, 'Test', 'ٹیسٹ')}
        </button>
      </div>

      <div ref={bellBodyRef} className="px-4 py-3 space-y-1.5 flex-1 overflow-y-auto">
        {RIDE_BELL_OPTIONS.map((opt) => {
          const active = bellSound === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeBellSound(opt.id)}
              className={`pr-pop-btn w-full min-h-[48px] px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-start text-[14.5px] transition-colors cursor-pointer ${
                active
                  ? isDark
                    ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                    : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                  : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
              }`}
            >
              <span>{lang === 'ur' ? opt.labelUr : opt.labelEn}</span>
              {active && <Check className="w-4 h-4 shrink-0" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
