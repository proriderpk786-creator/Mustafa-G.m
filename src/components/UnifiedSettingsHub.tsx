import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  Car,
  Check,
  ChevronRight,
  CreditCard,
  Globe,
  HelpCircle,
  Info,
  Lock,
  MapPin,
  MessageCircle,
  Moon,
  Palette,
  Phone,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  LS_UI_SCALE,
  USER_VISIBLE_THEMES,
  applyGlobalUiScale,
  readSavedUiScale,
  useTheme,
} from '../contexts/ThemeContext';
import { UI_SCALE_SPECS } from '../styles/designTokens';
import { useToast } from '../contexts/ToastContext';
import type { AppThemeId, Language } from '../types';
import { tr } from '../i18n/translations';

export type HubSection = 'none' | 'settings' | 'help' | 'about';

type SettingsSubPage =
  | 'menu'
  | 'account'
  | 'location'
  | 'notifications'
  | 'app_prefs'
  | 'privacy'
  | 'security'
  | 'driving'
  | 'payment'
  | 'language';

interface StoredPrefs {
  gpsHighAccuracy: boolean;
  homeAddress: string;
  workAddress: string;
  notifyRequests: boolean;
  notifyBookings: boolean;
  notifyPayments: boolean;
  notifySound: boolean;
  notifyVibration: boolean;
  fontSize: 'small' | 'normal' | 'large';
  defaultScreen: 'home' | 'routes' | 'rides';
  mapStyle: 'auto' | 'light' | 'dark' | 'satellite';
  profilePublic: boolean;
  maskPhoneUntilBooking: boolean;
  shareLocationDuringTrip: boolean;
  securityAlerts: boolean;
  drivePickDrop: boolean;
  driveRideShare: boolean;
  driveFuelShare: boolean;
  driveAutoAccept: boolean;
  driveDaysPreset: 'mon_fri' | 'mon_sat' | 'full_week';
  preferredPayment: 'cash' | 'jazzcash' | 'easypaisa' | 'bank';
  payoutAccount: string;
  primaryCity: string;
  timeFormat: '12h' | '24h';
}

const PREFS_KEY = 'prorider_unified_settings_v1';

const DEFAULT_PREFS: StoredPrefs = {
  gpsHighAccuracy: true,
  homeAddress: '',
  workAddress: '',
  notifyRequests: true,
  notifyBookings: true,
  notifyPayments: true,
  notifySound: true,
  notifyVibration: true,
  fontSize: 'small',
  defaultScreen: 'home',
  mapStyle: 'auto',
  profilePublic: true,
  maskPhoneUntilBooking: true,
  shareLocationDuringTrip: true,
  securityAlerts: true,
  drivePickDrop: true,
  driveRideShare: true,
  driveFuelShare: true,
  driveAutoAccept: false,
  driveDaysPreset: 'mon_fri',
  preferredPayment: 'cash',
  payoutAccount: '',
  primaryCity: 'Islamabad',
  timeFormat: '12h',
};

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const savedScale = readSavedUiScale();
    if (!raw) return { ...DEFAULT_PREFS, fontSize: savedScale };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) || {}), fontSize: savedScale };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(next: StoredPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export interface UnifiedSettingsHubProps {
  role: 'passenger' | 'partner';
  lang: Language;
  activeSection: HubSection;
  onChangeSection: (section: HubSection) => void;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  userCity?: string;
  profilePublished?: boolean;
  onToggleProfilePublished?: () => void;
  onChangeLang?: (next: Language) => void;
  onOpenEditProfile?: () => void;
  onOpenChangePassword?: () => void;
  onOpenNotifications?: () => void;
  onOpenSupport?: () => void;
  onOpenPaymentMethods?: () => void;
  onOpenSavedPlaces?: () => void;
}

const ToggleRow: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  isDark: boolean;
}> = ({ label, desc, checked, onChange, isDark }) => (
  <label className="flex items-center justify-between gap-3 py-3 cursor-pointer select-none">
    <div className="min-w-0">
      <div className={`text-sm font-semibold ${isDark ? 'text-zinc-100' : 'text-ds-text'}`}>{label}</div>
      {desc && <div className={`text-xs mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{desc}</div>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.preventDefault();
        onChange(!checked);
      }}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-ds-gold' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </label>
);

export const SwitchModeCard: React.FC<{
  role: 'passenger' | 'partner';
  lang: Language;
  variant?: 'default' | 'navy' | 'footer';
}> = ({ role, lang, variant = 'default' }) => {
  const { isDark } = useTheme();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const targetIsDriver = role === 'passenger';
  const title = targetIsDriver
    ? tr(lang, 'Switch to Driver Mode', 'ڈرائیور موڈ پر جائیں')
    : tr(lang, 'Switch to Passenger Mode', 'مسافر موڈ پر جائیں');
  const compactTitle = targetIsDriver
    ? tr(lang, 'Switch to Driver', 'ڈرائیور موڈ')
    : tr(lang, 'Switch to Passenger', 'مسافر موڈ');
  const subtitle = targetIsDriver
    ? tr(lang, 'Publish routes & earn with verified commuters', 'اپنا روٹ پبلش کریں اور مسافروں کے ساتھ سفر کریں')
    : tr(lang, 'Find matching drivers & book scheduled rides', 'میچنگ ڈرائیور تلاش کریں اور رائیڈ بک کریں');

  const handleConfirmSwitch = () => {
    setConfirmOpen(false);
    try {
      sessionStorage.setItem('pr_mode_switch_intent', targetIsDriver ? 'partner' : 'passenger');
    } catch {
      // ignore storage errors
    }
    const targetPath = targetIsDriver ? '/partner' : '/passenger';
    window.history.pushState({}, '', targetPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <>
      {variant === 'footer' ? (
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="pr-theme-btn w-full min-h-[48px] px-4 py-3 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2"
        >
          <ArrowLeftRight className="w-4 h-4 text-ds-gold-bright shrink-0" />
          <span className="truncate">{compactTitle}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="pr-theme-btn w-full p-4 rounded-2xl flex items-center justify-between gap-3 text-start min-h-ds-cta"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/12 border border-white/20 text-ds-gold-bright flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{title}</div>
              <div className="text-xs truncate opacity-80">{subtitle}</div>
            </div>
          </div>
          <ChevronRight className={`w-4 h-4 text-ds-gold-bright shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
        </button>
      )}

      {confirmOpen && (
        <div
          data-pr-modal="true"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 overscroll-contain"
        >
          <div
            className={`w-full max-w-sm rounded-3xl border overflow-hidden shadow-2xl divide-y ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800 divide-zinc-800 text-white'
                : 'bg-white border-zinc-200 divide-zinc-100 text-ds-text'
            }`}
          >
            <div className="px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center">
                  <ArrowLeftRight className="w-4 h-4" />
                </div>
                <h3 className="font-display font-bold text-base">{title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className={`p-1.5 rounded-xl transition-colors ${
                  isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {targetIsDriver
                  ? tr(
                      lang,
                      'You are switching to Driver / Captain Mode. Your passenger profile and bookings stay completely safe.',
                      'آپ ڈرائیور / کیپٹن موڈ پر جا رہے ہیں۔ آپ کا مسافر پروفائل اور تمام بکنگز محفوظ رہیں گی۔'
                    )
                  : tr(
                      lang,
                      'You are switching to Passenger Mode. Your driver routes, vehicle details, and documents remain safely saved.',
                      'آپ مسافر موڈ پر جا رہے ہیں۔ آپ کے ڈرائیور روٹس، گاڑی اور دستاویزات محفوظ رہیں گی۔'
                    )}
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className={`min-h-[44px] py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors ${
                    isDark
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  {tr(lang, 'Cancel', 'منسوخ کریں')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSwitch}
                  className="pr-theme-btn min-h-[44px] py-2.5 px-3 rounded-2xl text-xs font-extrabold"
                >
                  {tr(lang, 'Switch Now', 'ابھی تبدیل کریں')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const UnifiedSettingsHub: React.FC<UnifiedSettingsHubProps> = ({
  role,
  lang,
  activeSection,
  onChangeSection,
  userName,
  userEmail,
  userPhone,
  userCity,
  profilePublished,
  onToggleProfilePublished,
  onChangeLang,
  onOpenEditProfile,
  onOpenChangePassword,
  onOpenNotifications,
  onOpenSupport,
  onOpenPaymentMethods,
  onOpenSavedPlaces,
}) => {
  const { isDark, themeId, setThemeId, themeMeta } = useTheme();
  const toast = useToast();
  const [subPage, setSubPage] = useState<SettingsSubPage>('menu');
  const [prefs, setPrefs] = useState<StoredPrefs>(() => ({
    ...loadPrefs(),
    primaryCity: userCity || loadPrefs().primaryCity,
  }));
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [reportText, setReportText] = useState('');

  useEffect(() => {
    if (activeSection !== 'settings') {
      setSubPage('menu');
    }
    if (activeSection !== 'none') {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }, [activeSection]);

  useEffect(() => {
    if (activeSection === 'none') return;
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [subPage, activeSection]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_UI_SCALE, prefs.fontSize);
    } catch {
      // ignore storage errors
    }
    applyGlobalUiScale(prefs.fontSize);
    window.dispatchEvent(new CustomEvent('pr-ui-scale-changed', { detail: { scale: prefs.fontSize } }));
  }, [prefs.fontSize]);

  const updatePref = <K extends keyof StoredPrefs>(key: K, value: StoredPrefs[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      savePrefs(next);
      return next;
    });
  };

  if (activeSection === 'none') return null;

  const shellClass = isDark
    ? 'bg-ds-obsidian-soft border-zinc-800/90 divide-zinc-800/70 text-zinc-100 shadow-xl'
    : 'bg-white border-zinc-200/90 divide-zinc-100 text-ds-text shadow-sm';

  const rowHover = isDark ? 'hover:bg-zinc-800/40' : 'hover:bg-zinc-50';
  const inputClass = `w-full px-3.5 py-2.5 rounded-2xl border text-sm transition-colors focus:outline-none focus:border-ds-gold ${
    isDark
      ? 'bg-ds-obsidian-elevated border-zinc-700 text-white placeholder:text-zinc-500'
      : 'bg-zinc-50 border-zinc-200 text-ds-text placeholder:text-zinc-400'
  }`;
  const primaryBtnClass =
    'pr-theme-btn w-full min-h-[46px] px-4 py-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2';
  const secondaryBtnClass = `min-h-[44px] px-4 py-2.5 rounded-2xl border text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
    isDark
      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
      : 'border-zinc-200 bg-zinc-50 text-ds-text hover:border-ds-gold/60 hover:bg-ds-surface-warm'
  }`;

  const goBack = () => {
    if (activeSection === 'settings' && subPage !== 'menu') {
      setSubPage('menu');
    } else {
      onChangeSection('none');
    }
  };

  const getHeaderTitle = () => {
    if (activeSection === 'help') return tr(lang, 'Help & Support', 'مدد اور سپورٹ');
    if (activeSection === 'about') return tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں');
    switch (subPage) {
      case 'account':
        return tr(lang, 'Account Settings', 'اکاؤنٹ سیٹنگز');
      case 'location':
        return tr(lang, 'Location Settings', 'لوکیشن سیٹنگز');
      case 'notifications':
        return tr(lang, 'Notification Settings', 'نوٹیفکیشن سیٹنگز');
      case 'app_prefs':
        return tr(lang, 'App Preferences', 'ایپ ترجیحات');
      case 'privacy':
        return tr(lang, 'Privacy Settings', 'پرائیویسی سیٹنگز');
      case 'security':
        return tr(lang, 'Security Settings', 'سکیورٹی سیٹنگز');
      case 'driving':
        return tr(lang, 'Driving Preferences', 'ڈرائیونگ ترجیحات');
      case 'payment':
        return tr(lang, 'Payment Settings', 'ادائیگی سیٹنگز');
      case 'language':
        return tr(lang, 'Language & Region', 'زبان اور علاقہ');
      default:
        return tr(lang, 'Settings', 'سیٹنگز');
    }
  };

  const allSettingsMenuItems: Array<{
    id: SettingsSubPage;
    icon: React.ComponentType<{ className?: string }>;
    titleEn: string;
    titleUr: string;
    subEn: string;
    subUr: string;
    driverOnly?: boolean;
  }> = [
    {
      id: 'account',
      icon: UserIcon,
      titleEn: 'Account Settings',
      titleUr: 'اکاؤنٹ سیٹنگز',
      subEn: 'Personal details, password & account control',
      subUr: 'ذاتی معلومات، پاس ورڈ اور اکاؤنٹ کنٹرول',
    },
    {
      id: 'location',
      icon: MapPin,
      titleEn: 'Location Settings',
      titleUr: 'لوکیشن سیٹنگز',
      subEn: 'GPS accuracy & saved Home / Work places',
      subUr: 'جی پی ایس اور محفوظ گھر / دفتر کے پتے',
    },
    {
      id: 'notifications',
      icon: Bell,
      titleEn: 'Notification Settings',
      titleUr: 'نوٹیفکیشن سیٹنگز',
      subEn: 'Ride alerts, bell sound & vibration',
      subUr: 'رائیڈ الرٹس، بیل ساؤنڈ اور وائبریشن',
    },
    {
      id: 'app_prefs',
      icon: Palette,
      titleEn: 'App Preferences',
      titleUr: 'ایپ ترجیحات',
      subEn: `Theme (${themeMeta.nameEn}), text size & map`,
      subUr: `تھیم (${themeMeta.nameUr})، فونٹ اور میپ`,
    },
    {
      id: 'privacy',
      icon: Lock,
      titleEn: 'Privacy Settings',
      titleUr: 'پرائیویسی سیٹنگز',
      subEn: 'Profile visibility & contact protection',
      subUr: 'پروفائل اور موبائل نمبر کی حفاظت',
    },
    {
      id: 'security',
      icon: ShieldCheck,
      titleEn: 'Security Settings',
      titleUr: 'سکیورٹی سیٹنگز',
      subEn: 'OTP verification, permissions & alerts',
      subUr: 'او ٹی پی، ایپ پرمیشنز اور سکیورٹی الرٹس',
    },
    {
      id: 'driving',
      icon: Car,
      titleEn: 'Driving Preferences',
      titleUr: 'ڈرائیونگ ترجیحات',
      subEn: 'Pick & Drop, Ride Share, Fuel Share & days',
      subUr: 'پک اینڈ ڈراپ، رائیڈ شیئرنگ اور شیڈول دن',
      driverOnly: true,
    },
    {
      id: 'payment',
      icon: CreditCard,
      titleEn: 'Payment Settings',
      titleUr: 'ادائیگی سیٹنگز',
      subEn: 'Cash, JazzCash, EasyPaisa & bank transfer',
      subUr: 'نقد، جاز کیش، ایزی پیسہ اور بینک',
    },
    {
      id: 'language',
      icon: Globe,
      titleEn: 'Language & Region',
      titleUr: 'زبان اور علاقہ',
      subEn: lang === 'ur' ? 'اردو · پاکستان · PKR' : 'English · Pakistan · PKR',
      subUr: lang === 'ur' ? 'اردو · پاکستان · PKR' : 'انگلش · پاکستان · PKR',
    },
  ];
  const settingsMenuItems = allSettingsMenuItems.filter((item) => !item.driverOnly || role === 'partner');

  const faqs = [
    {
      qEn: 'How does Pick & Drop monthly matching work?',
      qUr: 'پک اینڈ ڈراپ ماہانہ روٹ میچنگ کیسے کام کرتی ہے؟',
      aEn: 'Select your pickup, drop-off, morning/return time, and package days (22, 26, or 30). Matching verified drivers on the exact same corridor receive your request automatically.',
      aUr: 'اپنا پک اپ، ڈراپ آف، صبح و شام کا وقت اور دن (22، 26 یا 30) منتخب کریں۔ اسی روٹ کے تصدیق شدہ ڈرائیورز کو آپ کی درخواست خودکار مل جاتی ہے۔',
    },
    {
      qEn: 'Can I send my final bill as a PDF on WhatsApp?',
      qUr: 'کیا میں اپنا فائنل بل پی ڈی ایف کی صورت میں واٹس ایپ پر بھیج سکتا ہوں؟',
      aEn: 'Yes. On the Final Bill screen, tap "Send PDF on WhatsApp" to generate your complete digital invoice PDF and share it directly.',
      aUr: 'جی ہاں۔ فائنل بل اسکرین پر "واٹس ایپ پر PDF بھیجیں" دبائیں، مکمل ڈیجیٹل بل PDF بن کر شیئر ہو جائے گا۔',
    },
    {
      qEn: 'How long does my scheduled ride stay active?',
      qUr: 'میری شیڈول رائیڈ کتنی دیر تک ایکٹیو رہتی ہے؟',
      aEn: 'Scheduled Pick & Drop, Ride Sharing, and Fuel Sharing requests remain active for 60 hours so verified drivers on your corridor have ample time to respond.',
      aUr: 'شیڈول پک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ کی درخواستیں 60 گھنٹے تک ایکٹیو رہتی ہیں۔',
    },
    {
      qEn: 'How can I contact official PRO RIDER AI support?',
      qUr: 'پرو رائڈر اے آئی کی آفیشل سپورٹ سے رابطہ کیسے کریں؟',
      aEn: 'You can message our 24/7 support desk directly on WhatsApp at 0312 5007782 or submit a complaint below.',
      aUr: 'آپ 24/7 سپورٹ کے لیے 03125007782 پر واٹس ایپ کریں یا نیچے شکایت درج کروائیں۔',
    },
  ];

  const handleSendSupportReport = () => {
    const clean = reportText.trim();
    if (!clean) {
      toast.info(tr(lang, 'Please write a short message first.', 'براہ کرم پہلے مختصر پیغام لکھیں۔'));
      return;
    }
    const msg = encodeURIComponent(
      `PRO RIDER AI Support (${role.toUpperCase()})\nName: ${userName || 'User'}\nPhone: ${userPhone || 'N/A'}\nIssue: ${clean}`
    );
    window.location.href = `https://wa.me/923125007782?text=${msg}`;
    setReportText('');
    toast.success(tr(lang, 'Opening official WhatsApp support...', 'آفیشل واٹس ایپ سپورٹ کھل رہا ہے...'));
  };

  return (
    <div className="max-w-2xl mx-auto pb-24 md:pb-8">
      <div className={`rounded-3xl border divide-y overflow-hidden ${shellClass}`}>
        {/* Unified Sub-Page Top Header */}
        <div
          className={`px-5 py-4 flex items-center gap-3.5 ${
            isDark ? 'bg-ds-obsidian-soft text-white' : 'bg-white text-ds-text'
          }`}
        >
          <button
            type="button"
            onClick={goBack}
            aria-label={tr(lang, 'Back', 'واپس')}
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
              isDark
                ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold/60'
                : 'bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-ds-gold/60'
            }`}
          >
            <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-black text-lg truncate">{getHeaderTitle()}</h2>
            <p className={`text-ds-micro truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {role === 'partner' ? tr(lang, 'Driver · Captain Account', 'ڈرائیور · کیپٹن اکاؤنٹ') : tr(lang, 'Passenger Account', 'مسافر اکاؤنٹ')}
            </p>
          </div>
        </div>

        {/* SETTINGS HUB */}
        {activeSection === 'settings' && subPage === 'menu' && (
          <div className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
            {settingsMenuItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSubPage(item.id)}
                  className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-start transition-colors min-h-[58px] ${rowHover}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{tr(lang, item.titleEn, item.titleUr)}</div>
                      <div className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tr(lang, item.subEn, item.subUr)}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              );
            })}
          </div>
        )}

        {/* 1. Account Settings */}
        {activeSection === 'settings' && subPage === 'account' && (
          <>
            <div className="px-5 py-4 space-y-1.5">
              <div className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                {tr(lang, 'Account Summary', 'اکاؤنٹ کا خلاصہ')}
              </div>
              <div className="text-sm font-bold">{userName || 'PRO RIDER User'}</div>
              <div className={`text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {[userPhone, userEmail].filter(Boolean).join(' · ') || tr(lang, 'Active verified account', 'تصدیق شدہ اکاؤنٹ')}
              </div>
            </div>

            {onOpenEditProfile && (
              <button
                type="button"
                onClick={() => {
                  onChangeSection('none');
                  onOpenEditProfile();
                }}
                className={`w-full px-5 py-3.5 flex items-center justify-between text-start min-h-[54px] ${rowHover}`}
              >
                <span className="text-sm font-semibold">{tr(lang, 'Edit Personal Information', 'ذاتی معلومات درست کریں')}</span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}
            {onOpenChangePassword && (
              <button
                type="button"
                onClick={() => {
                  onChangeSection('none');
                  onOpenChangePassword();
                }}
                className={`w-full px-5 py-3.5 flex items-center justify-between text-start min-h-[54px] ${rowHover}`}
              >
                <span className="text-sm font-semibold">{tr(lang, 'Change Password', 'پاس ورڈ تبدیل کریں')}</span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}
            <div className="p-5">
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', '/delete-account');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
                className="w-full min-h-[46px] px-4 py-3 rounded-2xl border border-rose-500/35 bg-rose-500/8 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{tr(lang, 'Request Account Deletion', 'اکاؤنٹ حذف کرنے کی درخواست')}</span>
              </button>
            </div>
          </>
        )}

        {/* 2. Location Settings */}
        {activeSection === 'settings' && subPage === 'location' && (
          <>
            <div className="px-5 py-1">
              <ToggleRow
                label={tr(lang, 'High-Accuracy Pakistan GPS', 'ہائی ایکوریسی پاکستان جی پی ایس')}
                desc={tr(lang, 'Prioritize Twin Cities & Pakistan streets for pickup search', 'پک اپ تلاش میں پاکستان اور جڑواں شہروں کو ترجیح دیں')}
                checked={prefs.gpsHighAccuracy}
                onChange={(v) => updatePref('gpsHighAccuracy', v)}
                isDark={isDark}
              />
            </div>

            <div className="p-5 space-y-3.5">
              <div className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                {tr(lang, 'Saved Places (Home & Work)', 'محفوظ مقامات (گھر اور دفتر)')}
              </div>
              <div className="space-y-1.5">
                <label className={`block text-xs font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Home Address', 'گھر کا پتہ')}
                </label>
                <input
                  type="text"
                  value={prefs.homeAddress}
                  onChange={(e) => updatePref('homeAddress', e.target.value)}
                  placeholder={tr(lang, 'e.g. Ghauri Town Phase 1, Islamabad', 'مثلاً غوری ٹاؤن فیز 1، اسلام آباد')}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className={`block text-xs font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Work / University Address', 'دفتر / یونیورسٹی کا پتہ')}
                </label>
                <input
                  type="text"
                  value={prefs.workAddress}
                  onChange={(e) => updatePref('workAddress', e.target.value)}
                  placeholder={tr(lang, 'e.g. Blue Area / Sector G-9, Islamabad', 'مثلاً بلیو ایریا / سیکٹر G-9، اسلام آباد')}
                  className={inputClass}
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => toast.success(tr(lang, 'Saved places updated.', 'محفوظ مقامات اپڈیٹ ہو گئے۔'))}
                  className={`${primaryBtnClass} flex-1`}
                >
                  {tr(lang, 'Save Addresses', 'پتے محفوظ کریں')}
                </button>
                {onOpenSavedPlaces && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSection('none');
                      onOpenSavedPlaces();
                    }}
                    className={secondaryBtnClass}
                  >
                    {tr(lang, 'Manage', 'مزید')}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {/* 3. Notification Settings */}
        {activeSection === 'settings' && subPage === 'notifications' && (
          <>
            <div className={`px-5 divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
              <ToggleRow
                label={tr(lang, 'Route & Ride Requests', 'روٹ اور رائیڈ کی درخواستیں')}
                desc={tr(lang, 'Instant alert when a matching driver or passenger connects', 'میچنگ ڈرائیور یا مسافر ملنے پر فوری الرٹ')}
                checked={prefs.notifyRequests}
                onChange={(v) => updatePref('notifyRequests', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Booking Updates', 'بکنگ اپڈیٹس')}
                desc={tr(lang, 'Confirmations, driver arrival and trip completion alerts', 'تصدیق، آمد اور سفر مکمل ہونے کے الرٹس')}
                checked={prefs.notifyBookings}
                onChange={(v) => updatePref('notifyBookings', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Payments & Invoices', 'ادائیگی اور بلز')}
                checked={prefs.notifyPayments}
                onChange={(v) => updatePref('notifyPayments', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Notification Bell Sound', 'نوٹیفکیشن بیل ساؤنڈ')}
                checked={prefs.notifySound}
                onChange={(v) => updatePref('notifySound', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Vibration Alerts', 'وائبریشن الرٹ')}
                checked={prefs.notifyVibration}
                onChange={(v) => updatePref('notifyVibration', v)}
                isDark={isDark}
              />
            </div>
            {onOpenNotifications && (
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => {
                    onChangeSection('none');
                    onOpenNotifications();
                  }}
                  className={primaryBtnClass}
                >
                  {tr(lang, 'Open Notifications Inbox', 'نوٹیفکیشن ان باکس کھولیں')}
                </button>
              </div>
            )}
          </>
        )}

        {/* 4. App Preferences (Theme, Font Size, Default Screen, Map Style) */}
        {activeSection === 'settings' && subPage === 'app_prefs' && (
          <>
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold">{tr(lang, 'App Theme', 'ایپ تھیم')}</div>
                <span className="text-xs font-semibold text-ds-gold">
                  {lang === 'ur' ? themeMeta.nameUr : themeMeta.nameEn}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {USER_VISIBLE_THEMES.map((t) => {
                  const selected = themeId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setThemeId(t.id as AppThemeId);
                        toast.success(
                          tr(lang, `Theme locked to ${t.nameEn}`, `تھیم ${t.nameUr} پر سیٹ ہو گیا`)
                        );
                      }}
                      className={`w-full p-3 rounded-2xl border flex items-center justify-between gap-3 text-start transition-colors ${
                        selected
                          ? 'border-ds-gold bg-ds-gold/12'
                          : isDark
                          ? 'border-zinc-800 bg-ds-obsidian-elevated hover:border-zinc-600'
                          : 'border-zinc-200 bg-zinc-50 hover:border-ds-gold/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-8 h-8 rounded-xl border border-zinc-400/40 flex items-center justify-center shrink-0"
                          style={{ backgroundColor: t.bgHex, color: t.accentHex }}
                        >
                          {t.isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{lang === 'ur' ? t.nameUr : t.nameEn}</div>
                          <div className={`text-ds-micro truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {lang === 'ur' ? t.descUr : t.descEn}
                          </div>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-ds-gold shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <div className="text-sm font-extrabold">{tr(lang, 'App Size & Layout', 'ایپ اور بٹن کا سائز')}</div>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(
                    lang,
                    'Proportionally scales all typography, spacing, buttons, cards, and icons across Passenger & Driver.',
                    'پوری ایپ کے تمام بٹن، کارڈز، فاصلے اور لکھائی کو متناسب (Small / Medium / Large) انداز میں ایڈجسٹ کریں۔'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['small', 'normal', 'large'] as const).map((scaleId) => {
                  const spec = UI_SCALE_SPECS[scaleId];
                  const active = prefs.fontSize === scaleId;
                  return (
                    <button
                      key={spec.id}
                      type="button"
                      onClick={() => {
                        updatePref('fontSize', spec.id);
                        toast.success(
                          tr(
                            lang,
                            `App size set to ${spec.labelEn} (${spec.badge})`,
                            `ایپ کا سائز "${spec.labelUr}" (${spec.badge}) سیٹ ہو گیا`
                          )
                        );
                      }}
                      className={`min-h-[48px] py-2.5 px-2 rounded-2xl border text-xs font-extrabold transition-all flex flex-col items-center justify-center gap-0.5 ${
                        active
                          ? 'bg-ds-gold border-ds-gold text-ds-ink shadow-xs'
                          : isDark
                          ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-ds-gold/60'
                      }`}
                    >
                      <span>{tr(lang, spec.labelEn, spec.labelUr)}</span>
                      <span className={`font-mono text-ds-2xs tabular-nums ${active ? 'text-ds-ink/80' : 'text-zinc-500'}`}>
                        {spec.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-5 space-y-3">
              <div className="text-sm font-bold">{tr(lang, 'Map Display Mode', 'میپ ڈسپلے انداز')}</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'auto', en: 'Auto (Follow Theme)', ur: 'آٹو (تھیم کے مطابق)' },
                    { id: 'light', en: 'Light Street Map', ur: 'لائٹ اسٹریٹ میپ' },
                    { id: 'dark', en: 'Night Map', ur: 'نائٹ میپ' },
                    { id: 'satellite', en: 'Satellite View', ur: 'سیٹلائٹ ویو' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePref('mapStyle', opt.id)}
                    className={`min-h-[44px] py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors ${
                      prefs.mapStyle === opt.id
                        ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                        : isDark
                        ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300 hover:border-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    {tr(lang, opt.en, opt.ur)}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* 5. Privacy Settings */}
        {activeSection === 'settings' && subPage === 'privacy' && (
          <div className={`px-5 divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
            {role === 'partner' && onToggleProfilePublished && (
              <ToggleRow
                label={tr(lang, 'Public Driver Profile', 'پبلک ڈرائیور پروفائل')}
                desc={tr(lang, 'Allow matching passengers to see your verified profile & vehicle', 'میچنگ مسافروں کو آپ کا پروفائل اور گاڑی دکھائیں')}
                checked={Boolean(profilePublished)}
                onChange={() => onToggleProfilePublished()}
                isDark={isDark}
              />
            )}
            <ToggleRow
              label={tr(lang, 'Hide Phone Until Confirmed', 'تصدیق تک موبائل نمبر خفیہ رکھیں')}
              desc={tr(lang, 'Only share direct contact after booking confirmation', 'صرف بکنگ کنفرم ہونے کے بعد نمبر شیئر ہو')}
              checked={prefs.maskPhoneUntilBooking}
              onChange={(v) => updatePref('maskPhoneUntilBooking', v)}
              isDark={isDark}
            />
            <ToggleRow
              label={tr(lang, 'Location Only During Active Ride', 'لوکیشن صرف ایکٹیو رائیڈ کے دوران')}
              desc={tr(lang, 'Stop live GPS broadcasting once trip ends', 'سفر ختم ہوتے ہی لائیو جی پی ایس بند ہو جائے')}
              checked={prefs.shareLocationDuringTrip}
              onChange={(v) => updatePref('shareLocationDuringTrip', v)}
              isDark={isDark}
            />
          </div>
        )}

        {/* 6. Security Settings */}
        {activeSection === 'settings' && subPage === 'security' && (
          <>
            <div className="px-5">
              <ToggleRow
                label={tr(lang, 'Security & Login Alerts', 'سکیورٹی اور لاگ ان الرٹس')}
                desc={tr(lang, 'Notify me of new sign-ins or password changes', 'نئے لاگ ان یا پاس ورڈ تبدیلی پر اطلاع دیں')}
                checked={prefs.securityAlerts}
                onChange={(v) => updatePref('securityAlerts', v)}
                isDark={isDark}
              />
            </div>
            <div className="p-5 space-y-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold">{tr(lang, 'Trusted Device Active', 'محفوظ ڈیوائس ایکٹیو ہے')}</div>
                  <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Your session is protected with verified cloud authentication.', 'آپ کا سیشن محفوظ کلاؤڈ آتھنٹیکیشن سے محفوظ ہے۔')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
                className={`${secondaryBtnClass} w-full`}
              >
                {tr(lang, 'Manage App Permissions (GPS, Mic, Notifications)', 'ایپ پرمیشنز منظم کریں')}
              </button>
            </div>
          </>
        )}

        {/* 7. Driving Preferences (Partner Only) */}
        {activeSection === 'settings' && subPage === 'driving' && role === 'partner' && (
          <>
            <div className={`px-5 divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
              <ToggleRow
                label={tr(lang, 'Pick & Drop (Monthly Commute)', 'پک اینڈ ڈراپ (ماہانہ کموٹ)')}
                checked={prefs.drivePickDrop}
                onChange={(v) => updatePref('drivePickDrop', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Ride Sharing (Shared Seats)', 'رائیڈ شیئرنگ (مشترکہ سیٹیں)')}
                checked={prefs.driveRideShare}
                onChange={(v) => updatePref('driveRideShare', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Fuel Sharing (Cost Split)', 'فیول شیئرنگ (فیول تقسیم)')}
                checked={prefs.driveFuelShare}
                onChange={(v) => updatePref('driveFuelShare', v)}
                isDark={isDark}
              />
              <ToggleRow
                label={tr(lang, 'Auto-Accept Instant Rides', 'انسٹنٹ رائیڈز خودکار قبول کریں')}
                checked={prefs.driveAutoAccept}
                onChange={(v) => updatePref('driveAutoAccept', v)}
                isDark={isDark}
              />
            </div>

            <div className="p-5 space-y-3">
              <div className="text-sm font-bold">{tr(lang, 'Preferred Working Schedule', 'پسندیدہ ہفتہ وار شیڈول')}</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'mon_fri', en: '22d Mon–Fri', ur: '22 دن (پیر-جمعہ)' },
                    { id: 'mon_sat', en: '26d Mon–Sat', ur: '26 دن (پیر-ہفتہ)' },
                    { id: 'full_week', en: '30d Full Week', ur: '30 دن (پورا ہفتہ)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePref('driveDaysPreset', opt.id)}
                    className={`min-h-[44px] py-2.5 px-2 rounded-2xl border text-ds-micro font-bold transition-colors ${
                      prefs.driveDaysPreset === opt.id
                        ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                        : isDark
                        ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                    }`}
                  >
                    {tr(lang, opt.en, opt.ur)}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* 8. Payment Settings */}
        {activeSection === 'settings' && subPage === 'payment' && (
          <div className="p-5 space-y-4">
            <div className="text-sm font-bold">{tr(lang, 'Default Payment Method', 'بنیادی طریقہ ادائیگی')}</div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'cash', en: 'Cash', ur: 'نقد (کیش)' },
                  { id: 'jazzcash', en: 'JazzCash', ur: 'جاز کیش' },
                  { id: 'easypaisa', en: 'EasyPaisa', ur: 'ایزی پیسہ' },
                  { id: 'bank', en: 'Bank Transfer', ur: 'بینک ٹرانسفر' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    updatePref('preferredPayment', opt.id);
                    toast.success(tr(lang, 'Default payment method updated.', 'طریقہ ادائیگی محفوظ ہو گیا۔'));
                  }}
                  className={`min-h-[44px] py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors ${
                    prefs.preferredPayment === opt.id
                      ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                      : isDark
                      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                  }`}
                >
                  {tr(lang, opt.en, opt.ur)}
                </button>
              ))}
            </div>

            {role === 'partner' && (
              <div className="space-y-1.5 pt-1">
                <label className={`block text-xs font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Payout Account / IBAN / Mobile', 'پے آؤٹ اکاؤنٹ / موبائل نمبر')}
                </label>
                <input
                  type="text"
                  value={prefs.payoutAccount}
                  onChange={(e) => updatePref('payoutAccount', e.target.value)}
                  placeholder="03XX-XXXXXXX / PKXX..."
                  className={`${inputClass} font-mono`}
                />
              </div>
            )}

            {onOpenPaymentMethods && (
              <button
                type="button"
                onClick={() => {
                  onChangeSection('none');
                  onOpenPaymentMethods();
                }}
                className={primaryBtnClass}
              >
                {tr(lang, 'Open Saved Payment Cards', 'محفوظ کارڈز اور اکاؤنٹس دیکھیں')}
              </button>
            )}
          </div>
        )}

        {/* 9. Language & Region */}
        {activeSection === 'settings' && subPage === 'language' && (
          <>
            <div className="p-5 space-y-3">
              <div className="text-sm font-bold">{tr(lang, 'App Language', 'ایپ کی زبان')}</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onChangeLang?.('en');
                    toast.info('Language set to English');
                  }}
                  className={`min-h-[44px] py-3 rounded-2xl border text-xs font-bold transition-colors ${
                    lang === 'en'
                      ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                      : isDark
                      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeLang?.('ur');
                    toast.info('زبان اردو سیٹ کر دی گئی');
                  }}
                  className={`min-h-[44px] py-3 rounded-2xl border text-xs font-bold transition-colors ${
                    lang === 'ur'
                      ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                      : isDark
                      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                  }`}
                >
                  اردو (Urdu)
                </button>
              </div>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>{tr(lang, 'Country', 'ملک')}</span>
                <span className="font-bold">Pakistan</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>{tr(lang, 'Currency', 'کرنسی')}</span>
                <span className="font-bold font-mono">PKR (Rs.)</span>
              </div>
              <div className="space-y-1.5 pt-1">
                <label className={`block text-xs font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Primary City', 'بنیادی شہر')}
                </label>
                <select
                  value={prefs.primaryCity}
                  onChange={(e) => updatePref('primaryCity', e.target.value)}
                  className={inputClass}
                >
                  <option value="Islamabad">Islamabad</option>
                  <option value="Rawalpindi">Rawalpindi</option>
                  <option value="Lahore">Lahore</option>
                  <option value="Karachi">Karachi</option>
                  <option value="Peshawar">Peshawar</option>
                </select>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className={`text-xs font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Time Format', 'وقت کا انداز')}
                </span>
                <div className="flex gap-1.5">
                  {(['12h', '24h'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => updatePref('timeFormat', fmt)}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        prefs.timeFormat === fmt
                          ? 'bg-ds-gold border-ds-gold text-ds-ink font-extrabold'
                          : isDark
                          ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* HELP & SUPPORT HUB */}
        {activeSection === 'help' && (
          <>
            <div className="p-5 space-y-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold">{tr(lang, '24/7 Official WhatsApp Support', '24/7 آفیشل واٹس ایپ سپورٹ')}</div>
                  <div className={`text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>0312 5007782</div>
                </div>
                <a
                  href="https://wa.me/923125007782"
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[40px] px-4 py-2 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  {tr(lang, 'Chat', 'چیٹ')}
                </a>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <a href="tel:+923125007782" className={secondaryBtnClass}>
                  <Phone className="w-3.5 h-3.5 text-ds-gold" />
                  <span>{tr(lang, 'Call Support', 'کال کریں')}</span>
                </a>
                {onOpenSupport && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSection('none');
                      onOpenSupport();
                    }}
                    className={secondaryBtnClass}
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-ds-gold" />
                    <span>{tr(lang, 'Support Tickets', 'ٹکٹ کھولیں')}</span>
                  </button>
                )}
              </div>
            </div>

            <div className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
              <div className="px-5 py-3 text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                {tr(lang, 'Frequently Asked Questions', 'عام سوالات')}
              </div>
              {faqs.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div key={idx} className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? null : idx)}
                      className="w-full flex items-center justify-between gap-3 text-start min-h-[36px]"
                    >
                      <span className="text-xs sm:text-sm font-bold">{tr(lang, item.qEn, item.qUr)}</span>
                      <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
                    </button>
                    {open && (
                      <p className={`text-xs leading-relaxed mt-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {tr(lang, item.aEn, item.aUr)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-5 space-y-3">
              <div className="text-sm font-bold">{tr(lang, 'Report a Problem / Submit Complaint', 'مسئلہ یا شکایت درج کروائیں')}</div>
              <textarea
                rows={3}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder={tr(lang, 'Describe your issue, booking ID, or feedback...', 'اپنا مسئلہ، بکنگ آئی ڈی یا تجویز لکھیں...')}
                className={inputClass}
              />
              <button
                type="button"
                onClick={handleSendSupportReport}
                className={primaryBtnClass}
              >
                {tr(lang, 'Send to Official Support', 'آفیشل سپورٹ کو بھیجیں')}
              </button>
            </div>
          </>
        )}

        {/* ABOUT PRO RIDER AI HUB */}
        {activeSection === 'about' && (
          <>
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-ds-gold/15 border border-ds-gold/40 text-ds-gold flex items-center justify-center font-serif font-black text-lg shrink-0">
                  PR
                </div>
                <div>
                  <h3 className="font-display font-black text-base">PRO RIDER AI</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Version 2.0 · Pakistan Mobility Platform', 'ورژن 2.0 · پاکستان موبلٹی پلیٹ فارم')}
                  </p>
                </div>
              </div>
              <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {tr(
                  lang,
                  'PRO RIDER AI connects daily commuters with verified drivers across Islamabad, Rawalpindi, Lahore, and Karachi for monthly Pick & Drop, Ride Sharing, and Fuel Sharing.',
                  'پرو رائڈر اے آئی اسلام آباد، راولپنڈی، لاہور اور کراچی میں روزانہ سفر کرنے والے مسافروں کو تصدیق شدہ ڈرائیورز کے ساتھ پک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ کے لیے جوڑتا ہے۔'
                )}
              </p>
            </div>

            {[
              {
                titleEn: 'Pick & Drop Service',
                titleUr: 'پک اینڈ ڈراپ سروس',
                descEn: 'Dedicated monthly office, school & university schedules (22, 26, or 30 days) with verified captains.',
                descUr: 'دفتر، اسکول اور یونیورسٹی کے لیے 22، 26 یا 30 دن کے تصدیق شدہ ماہانہ شیڈولز۔',
              },
              {
                titleEn: 'Ride Sharing',
                titleUr: 'رائیڈ شیئرنگ',
                descEn: 'Share comfortable AC seats with passengers travelling along the same daily corridor.',
                descUr: 'ایک ہی روٹ پر سفر کرنے والے مسافروں کے ساتھ آرام دہ اے سی سیٹیں شیئر کریں۔',
              },
              {
                titleEn: 'Fuel Sharing',
                titleUr: 'فیول شیئرنگ',
                descEn: 'Transparent per-kilometer fuel cost split for intercity and daily commutes.',
                descUr: 'روزانہ اور انٹرسٹی سفر کے لیے شفاف فی کلومیٹر فیول شیئرنگ۔',
              },
              {
                titleEn: 'Safety, Privacy & Community Guidelines',
                titleUr: 'حفاظت، پرائیویسی اور کمیونٹی قوانین',
                descEn: 'Every captain is CNIC, licence, and vehicle-registration verified. Respectful conduct and punctuality are mandatory for all riders.',
                descUr: 'ہر کیپٹن کا شناختی کارڈ، لائسنس اور گاڑی کی رجسٹریشن تصدیق شدہ ہوتی ہے۔ وقت کی پابندی اور احترام سب کے لیے لازم ہے۔',
              },
            ].map((block, idx) => (
              <div key={idx} className="px-5 py-4 space-y-1">
                <div className="text-xs sm:text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                  <span>{tr(lang, block.titleEn, block.titleUr)}</span>
                </div>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, block.descEn, block.descUr)}
                </p>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};

export const ProfileHubQuickRows: React.FC<{
  lang: Language;
  isDark: boolean;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onOpenAbout: () => void;
  embedded?: boolean;
}> = ({ lang, isDark, onOpenSettings, onOpenHelp, onOpenAbout, embedded = false }) => {
  const rowClass = `w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${
    isDark ? 'hover:bg-zinc-800/45 text-zinc-100' : 'hover:bg-zinc-50 text-ds-text'
  }`;

  const rows = (
    <>
      <button type="button" onClick={onOpenSettings} className={rowClass}>
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
            <Settings className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold">{tr(lang, 'Settings', 'سیٹنگز')}</div>
            <div className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(lang, 'Theme, Location, Notifications, Privacy, Payment & Language', 'تھیم، لوکیشن، نوٹیفکیشن، پرائیویسی، ادائیگی اور زبان')}
            </div>
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
      </button>

      <button type="button" onClick={onOpenHelp} className={rowClass}>
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold">{tr(lang, 'Help & Support', 'مدد اور سپورٹ')}</div>
            <div className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(lang, 'FAQs, WhatsApp Support 0312 5007782 & Complaints', 'عام سوالات، واٹس ایپ سپورٹ اور شکایات')}
            </div>
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
      </button>

      <button type="button" onClick={onOpenAbout} className={rowClass}>
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold">{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</div>
            <div className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(lang, 'Services, Safety Guidelines & App Info', 'سروسز، حفاظتی قوانین اور ایپ معلومات')}
            </div>
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
      </button>
    </>
  );

  if (embedded) {
    return (
      <div className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
        {rows}
      </div>
    );
  }

  return (
    <div
      className={`rounded-3xl border divide-y overflow-hidden ${
        isDark ? 'bg-ds-obsidian-soft border-zinc-800/90 divide-zinc-800/70' : 'bg-white border-zinc-200/90 divide-zinc-100 shadow-sm'
      }`}
    >
      {rows}
    </div>
  );
};
