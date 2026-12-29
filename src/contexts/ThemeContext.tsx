import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_UI_CONTROLS } from '../config/defaultConfig';
import { THEME_TOKENS, UI_SCALE_SPECS, type AppUiScale } from '../styles/designTokens';
import type {
  AppThemeId,
  AuthLayoutId,
  CalendarLayoutId,
  ClassicNavBarToneId,
  DriverHomeStyleId,
  DriverSurfaceStyleId,
  FleetStepLayoutId,
  HomeLayoutId,
  Language,
  MasterLayoutPackId,
  PassengerHomeModeLayoutId,
  PassengerHomeStyleId,
  PublicConfig,
  TimePickerLayoutId,
  TripTypeLayoutId,
  UiControlsConfig,
} from '../types';

export interface ThemeMeta {
  id: AppThemeId;
  nameEn: string;
  nameUr: string;
  descEn: string;
  descUr: string;
  isDark: boolean;
  bgHex: string;
  surfaceHex: string;
  accentHex: string;
  textHex: string;
}

export interface LayoutMeta<T extends string> {
  id: T;
  nameEn: string;
  nameUr: string;
  descEn: string;
  descUr: string;
}

export const APP_THEMES: ThemeMeta[] = [
  {
    id: 'classic-ivory',
    nameEn: 'Full Light',
    nameUr: 'لائٹ موڈ',
    descEn: 'Pure white screen & crisp cards with clean black buttons',
    descUr: 'خالص سفید اسکرین، صاف کارڈز اور سیاہ بٹن',
    isDark: false,
    bgHex: '#FFFFFF',
    surfaceHex: '#FFFFFF',
    accentHex: '#0D0D10',
    textHex: '#0D0D10',
  },
  {
    id: 'pearl-marble',
    nameEn: 'Golden',
    nameUr: 'گولڈن موڈ',
    descEn: 'Warm pearl-gold luxury palette with royal brushed gold accents',
    descUr: 'خوبصورت سنہری اور کریم لگژری تھیم',
    isDark: false,
    bgHex: '#F6F1E5',
    surfaceHex: '#FFFDF8',
    accentHex: '#C8941D',
    textHex: '#1A1610',
  },
  {
    id: 'obsidian-gold',
    nameEn: 'Dark Mode',
    nameUr: 'ڈارک موڈ',
    descEn: 'Pitch-black luxury dark mode with metallic gold edges & buttons',
    descUr: 'گہرا سیاہ لگژری ڈارک موڈ اور سنہری بٹن',
    isDark: true,
    bgHex: '#07080B',
    surfaceHex: '#111318',
    accentHex: '#E5BC46',
    textHex: '#FFFFFF',
  },
  {
    id: 'royal-navy',
    nameEn: 'Blue Dark',
    nameUr: 'بلیو ڈارک',
    descEn: 'Deep midnight sapphire with vivid electric blue highlights',
    descUr: 'گہرا نیوی بلیو ڈارک تھیم اور چمکتے بلیو بٹن',
    isDark: true,
    bgHex: '#040B1B',
    surfaceHex: '#091836',
    accentHex: '#2563EB',
    textHex: '#F8FAFC',
  },
  {
    id: 'light-blue',
    nameEn: 'Light Blue',
    nameUr: 'لائٹ بلیو',
    descEn: 'Crisp pure white canvas with clean royal blue buttons & accents',
    descUr: 'صاف سفید اسکرین اور جدید رائل بلیو بٹن',
    isDark: false,
    bgHex: '#F5F9FF',
    surfaceHex: '#FFFFFF',
    accentHex: '#1D5CE5',
    textHex: '#0F172A',
  },
  {
    id: 'green-fresh',
    nameEn: 'Green Fresh',
    nameUr: 'گرین فریش',
    descEn: 'Fresh pure white layout with clean emerald green highlights',
    descUr: 'تازہ صاف سفید اسکرین اور خوبصورت سبز بٹن',
    isDark: false,
    bgHex: '#F6FBF7',
    surfaceHex: '#FFFFFF',
    accentHex: '#16A34A',
    textHex: '#0F1F15',
  },
  {
    id: 'emerald-noir',
    nameEn: 'Emerald Noir',
    nameUr: 'ایمرالڈ نوائر',
    descEn: 'Deep forest emerald obsidian with vivid green CTAs',
    descUr: 'گہرا زمرد سبز نائٹ تھیم اور سبز بٹن',
    isDark: true,
    bgHex: '#06130D',
    surfaceHex: '#0C1D15',
    accentHex: '#18C964',
    textHex: '#F4FAF6',
  },
  {
    id: 'frosted-glass',
    nameEn: 'Frosted Glass',
    nameUr: 'فروسٹڈ گلاس',
    descEn: 'Airy translucent silver glass cards with warm gold buttons',
    descUr: 'شفاف سلور گلاس کارڈز اور سنہری بٹن',
    isDark: false,
    bgHex: '#E4E9F0',
    surfaceHex: '#F8FAFC',
    accentHex: '#E5B83B',
    textHex: '#12161D',
  },
  {
    id: 'sovereign-noir',
    nameEn: 'Sovereign Noir',
    nameUr: 'ساورین نوائر',
    descEn: 'Warm velvet obsidian with radiant sovereign amber glow',
    descUr: 'ویلوٹ سیاہ تھیم چمکتے سنہری گلو کے ساتھ',
    isDark: true,
    bgHex: '#080705',
    surfaceHex: '#14110C',
    accentHex: '#F4C430',
    textHex: '#FFF9EB',
  },
];

export const CORE_THEME_IDS: AppThemeId[] = ['classic-ivory', 'pearl-marble', 'obsidian-gold'];
export const COLOR_THEME_IDS: AppThemeId[] = ['royal-navy', 'light-blue', 'green-fresh'];
export const USER_VISIBLE_THEME_IDS: AppThemeId[] = [...CORE_THEME_IDS, ...COLOR_THEME_IDS];

export const USER_VISIBLE_THEMES: ThemeMeta[] = USER_VISIBLE_THEME_IDS.map((id) =>
  APP_THEMES.find((t) => t.id === id)
).filter((t): t is ThemeMeta => Boolean(t));

export const HOME_LAYOUTS: LayoutMeta<HomeLayoutId>[] = [
  {
    id: 'onboarding',
    nameEn: 'Auto-Carousel Onboarding (Default)',
    nameUr: 'آٹو سلائیڈ آن بورڈنگ سائن اِن (ڈیفالٹ)',
    descEn: '5-card auto-fading welcome carousel with Google, Email & WhatsApp pill buttons',
    descUr: '5 آٹو بدلتی سلائیڈز اور گوگل، ای میل و واٹس ایپ بٹن والی مرکزی اسکرین',
  },
  {
    id: 'classic',
    nameEn: 'Classic Split Hero',
    nameUr: 'کلاسک اسپلٹ ہیرو',
    descEn: 'Clean asymmetric split layout with direct role entry cards',
    descUr: 'آسان دو حصوں والا اصل ڈیزائن',
  },
  {
    id: 'sovereign',
    nameEn: 'Sovereign Pakistan Hero',
    nameUr: 'ساورین پاکستان ہیرو',
    descEn: 'Grand centered Faisal Mosque scenic hero with 3 service tiles',
    descUr: 'فیصل مسجد اور بڑی گاڑی کے ساتھ مرکزی ہیرو ڈیزائن',
  },
  {
    id: 'editorial',
    nameEn: 'Smart Mobility Showcase',
    nameUr: 'اسمارٹ موبلٹی شوکیس',
    descEn: 'Structured Passenger & Partner columns with city corridor strip',
    descUr: 'مسافر اور ڈرائیور سہولیات کا مکمل دو کالم والا صفحہ',
  },
  {
    id: 'executive',
    nameEn: 'Executive Gold Splash',
    nameUr: 'ایگزیکٹو گولڈ اسپلش',
    descEn: 'Executive split showcase with central website pill & dual portal deck',
    descUr: 'گولڈ رِبن اور ڈبل پورٹل کارڈز والا ایگزیکٹو ہوم پیج',
  },
];

export const AUTH_LAYOUTS: LayoutMeta<AuthLayoutId>[] = [
  {
    id: 'pro-obsidian',
    nameEn: 'PRO Obsidian Showroom (Default)',
    nameUr: 'پرو اوبسیڈین شو روم لاگ اِن (ڈیفالٹ)',
    descEn: 'Single-screen obsidian & gold showroom with 4K PRO RIDER vehicle, Passenger/Captain cards & instant Google/OTP/Email sign-in',
    descUr: 'خوبصورت سیاہ و سنہری شو روم، بڑی گاڑی، مسافر/ڈرائیور کارڈز اور فوری گوگل، فون و ای میل لاگ اِن',
  },
  {
    id: 'onboarding-carousel',
    nameEn: 'Gold Skyline Splash + Glassy Sign-In (Default)',
    nameUr: 'گولڈ اسکائی لائن اسپلیش + گلاسی سائن اِن (ڈیفالٹ)',
    descEn: '4-second circular emblem cityscape entrance followed by frosted-glass Passenger & Captain sign-in',
    descUr: 'گولڈ لوگو، اڑتے پرندے اور چلتی گاڑیوں والی 4 سیکنڈ انٹری اور گلاسی سائن اِن اسکرین',
  },
  {
    id: 'hero-sheet',
    nameEn: 'Luxury Hero Sheet',
    nameUr: 'لگژری ہیرو شیٹ',
    descEn: 'Scenic top banner with curved gold-trimmed sign-in sheet',
    descUr: 'اوپر تصویر اور نیچے گول کناروں والا جدید سائن ان کارڈ',
  },
  {
    id: 'editorial-cream',
    nameEn: 'Editorial Cream Direct Login',
    nameUr: 'ایڈیٹوریل کریم ڈائریکٹ لاگ اِن',
    descEn: 'Warm cream canvas with 2-slide ink-and-gold showcase & instant Google, Email, WhatsApp buttons',
    descUr: 'خوبصورت کریم بیک گراؤنڈ، 2 سلائیڈز اور فوری گوگل، ای میل و واٹس ایپ لاگ اِن بٹنز',
  },
  {
    id: 'classic-card',
    nameEn: 'Classic Focused Card',
    nameUr: 'کلاسک فوکسڈ کارڈ',
    descEn: 'Fast clean centered card for rapid sign-in & registration',
    descUr: 'تیز اور سادہ مرکزی سائن ان کارڈ',
  },
  {
    id: 'split-showcase',
    nameEn: 'Split Visual Showcase',
    nameUr: 'اسپلٹ ویژول شوکیس',
    descEn: 'Side-by-side scenic car gallery & gold-trimmed auth panel',
    descUr: 'سائیڈ بائی سائیڈ گاڑی تصویر اور لاگ ان پینل',
  },
];

export const PASSENGER_HOME_STYLES: Array<
  LayoutMeta<PassengerHomeStyleId> & { badgeEn: string; badgeUr: string }
> = [
  {
    id: 'classic',
    nameEn: 'Classic',
    nameUr: 'کلاسک',
    badgeEn: 'Mode #1 · Classic',
    badgeUr: 'موڈ #1 · کلاسک',
    descEn: 'Original Discovery Hub with services, recent places, driver routes, floating dock & guide.',
    descUr: 'اصل کلاسک ہوم اسکرین — سروسز، حالیہ مقامات، ڈرائیور روٹس اور نیچے فکسڈ بکنگ بار۔',
  },
  {
    id: 'map_express',
    nameEn: 'Pro Express Map',
    nameUr: 'پرو ایکسپریس میپ',
    badgeEn: 'Mode #2 · Pro Express',
    badgeUr: 'موڈ #2 · پرو ایکسپریس',
    descEn: 'Ultra-fast Pro Express experience — full-screen map, swipe-up menu, and bottom-up full-screen pages.',
    descUr: 'انتہائی تیز پرو ایکسپریس سسٹم — فل اسکرین میپ، نیچے سے اوپر کھلنے والا مینو اور تمام پرو صفحات۔',
  },
  {
    id: 'lite',
    nameEn: 'Pro Lite',
    nameUr: 'پرو لائٹ',
    badgeEn: 'Mode #3 · Default',
    badgeUr: 'موڈ #3 · ڈیفالٹ',
    descEn: 'Clean everyday map with expanding vehicles and pull-up Driver Routes & Publish Route drawer.',
    descUr: 'صاف اور ہلکا موڈ — کھلنے والی گاڑیاں اور نیچے سے اوپر نکلنے والے ڈرائیور روٹس و روٹ پبلش۔',
  },
];

export const DRIVER_HOME_STYLES: Array<
  LayoutMeta<DriverHomeStyleId> & { badgeEn: string; badgeUr: string }
> = [
  {
    id: 'general',
    nameEn: 'General Mode',
    nameUr: 'جنرل موڈ',
    badgeEn: 'Mode #1 · Flagship',
    badgeUr: 'موڈ #1 · ڈیفالٹ',
    descEn: 'Bold split cards with dark-gold fare panel, full details, and floating top & bottom controls.',
    descUr: 'خوبصورت ڈارک گولڈ کرایہ پینل، مکمل رائیڈ تفصیل اور اوپر نیچے فلوٹنگ کنٹرولز۔',
  },
  {
    id: 'lite',
    nameEn: 'Pro Lite',
    nameUr: 'پرو لائٹ',
    badgeEn: 'Mode #2 · Pro Lite',
    badgeUr: 'موڈ #2 · پرو لائٹ',
    descEn: 'Ultra-clean minimal 3-column ride cards with spacious layout and instant Open action.',
    descUr: 'بالکل صاف اور ہلکے 3 کالم والے رائیڈ کارڈز — پڑھنے اور کھولنے میں نہایت آسان۔',
  },
  {
    id: 'pro_express',
    nameEn: 'Pro Express',
    nameUr: 'پرو ایکسپریس',
    badgeEn: 'Mode #3 · Pro Express',
    badgeUr: 'موڈ #3 · پرو ایکسپریس',
    descEn: 'Full Pro Express captain OS — bottom-up sheets, live Rs/km telemetry, radar cards, and Pro profile.',
    descUr: 'مکمل پرو ایکسپریس کیپٹن سسٹم — نیچے سے اوپر کھلنے والے صفحات، فی کلومیٹر کرایہ، ریڈار اور پرو پروفائل۔',
  },
];

export interface ResolvedLayoutConfig {
  layoutOverridesEnabled: boolean;
  masterLayoutPack: MasterLayoutPackId;
  passengerHomeModeLayout: PassengerHomeModeLayoutId;
  passengerHomeStyle: PassengerHomeStyleId;
  driverHomeStyle: DriverHomeStyleId;
  fleetStepLayout: FleetStepLayoutId;
  timePickerLayout: TimePickerLayoutId;
  calendarLayout: CalendarLayoutId;
  tripTypeLayout: TripTypeLayoutId;
  driverSurfaceStyle: DriverSurfaceStyleId;
  profileHeaderStyle: 'midnight_banner' | 'classic';
}

interface ThemeContextValue {
  themeId: AppThemeId;
  themeMeta: ThemeMeta;
  isDark: boolean;
  uiScale: AppUiScale;
  uiScaleFactor: number;
  homeLayout: HomeLayoutId;
  authLayout: AuthLayoutId;
  passengerHomeStyle: PassengerHomeStyleId;
  enabledPassengerHomeStyles: PassengerHomeStyleId[];
  hasLocalHomeStyleOverride: boolean;
  classicNavBarTone: ClassicNavBarToneId;
  hasLocalClassicNavBarToneOverride: boolean;
  driverHomeStyle: DriverHomeStyleId;
  enabledDriverHomeStyles: DriverHomeStyleId[];
  hasLocalDriverHomeStyleOverride: boolean;
  uiControls: UiControlsConfig;
  layoutConfig: ResolvedLayoutConfig;
  hasLocalOverride: boolean;
  adminDefaultConfig: {
    themeId: AppThemeId;
    homeLayout: HomeLayoutId;
    authLayout: AuthLayoutId;
    forceGlobal: boolean;
    updatedAt: number;
  };
  setThemeId: (id: AppThemeId) => void;
  setUiScale: (scale: AppUiScale) => void;
  setHomeLayout: (id: HomeLayoutId) => void;
  setAuthLayout: (id: AuthLayoutId) => void;
  setPassengerHomeStyle: (id: PassengerHomeStyleId) => void;
  resetPassengerHomeStyleToAdmin: () => void;
  setClassicNavBarTone: (tone: ClassicNavBarToneId) => void;
  resetClassicNavBarToneToAdmin: () => void;
  setDriverHomeStyle: (id: DriverHomeStyleId) => void;
  resetDriverHomeStyleToAdmin: () => void;
  cycleTheme: () => void;
  resetToAdminDefault: () => void;
  getThemeLabel: (id: AppThemeId, lang: Language) => string;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const LS_THEME = 'pr_user_theme';
const LS_HOME = 'pr_user_home_layout';
const LS_AUTH = 'pr_user_auth_layout';
const LS_HOME_STYLE = 'pr_user_passenger_home_style';
const LS_HOME_STYLE_TS = 'pr_user_passenger_home_style_ts';
const LS_HOME_STYLE_ADMIN_ACK = 'pr_user_passenger_home_style_admin_ack';
const LS_CLASSIC_NAV_TONE = 'pr_user_classic_nav_tone';
const LS_DRIVER_HOME_STYLE = 'pr_user_driver_home_style';
const LS_DRIVER_HOME_STYLE_TS = 'pr_user_driver_home_style_ts';
const LS_DRIVER_HOME_STYLE_ADMIN_ACK = 'pr_user_driver_home_style_admin_ack';
const LS_SYNC_TS = 'pr_user_theme_sync_ts';
const LS_THEME_ADMIN_ACK = 'pr_user_theme_admin_ack';
const LS_THEME_ADMIN_LAST_ID = 'pr_user_theme_admin_last_id';
export const LS_UI_SCALE = 'prorider_ui_scale_v3';

export type { AppUiScale };

export function readSavedUiScale(): AppUiScale {
  try {
    const raw = localStorage.getItem(LS_UI_SCALE);
    if (raw === 'small' || raw === 'normal' || raw === 'large') return raw;
  } catch {
    // ignore storage errors
  }
  return 'small';
}

export function applyGlobalUiScale(scale: AppUiScale): void {
  const root = document.documentElement;
  const spec = UI_SCALE_SPECS[scale] || UI_SCALE_SPECS.small;
  root.setAttribute('data-ui-scale', spec.id);
  root.style.setProperty('--ds-scale', String(spec.factor));
  // Clear any legacy inline fontSize override so CSS calc(var(--ds-base-size) * var(--ds-scale)) & clamp() govern cleanly
  root.style.removeProperty('font-size');
}

const isValidTheme = (v: unknown): v is AppThemeId =>
  typeof v === 'string' && APP_THEMES.some((t) => t.id === v);

const isValidHome = (v: unknown): v is HomeLayoutId =>
  typeof v === 'string' && HOME_LAYOUTS.some((h) => h.id === v);

const isValidAuth = (v: unknown): v is AuthLayoutId =>
  typeof v === 'string' && AUTH_LAYOUTS.some((a) => a.id === v);

const isValidPassengerHomeStyle = (v: unknown): v is PassengerHomeStyleId =>
  v === 'classic' || v === 'map_express' || v === 'lite';

const isValidDriverHomeStyle = (v: unknown): v is DriverHomeStyleId =>
  v === 'general' || v === 'lite' || v === 'pro_express';

const isValidClassicNavTone = (v: unknown): v is ClassicNavBarToneId =>
  v === 'glass' || v === 'blue' || v === 'gold';

export const ThemeProvider: React.FC<{
  config: PublicConfig;
  children: React.ReactNode;
}> = ({ config, children }) => {
  const adminThemeIdRaw = config.themeConfig?.themeId;
  const adminHomeRaw = config.themeConfig?.homeLayout;
  const adminAuthRaw = config.themeConfig?.authLayout;
  const adminForceRaw = Boolean(config.themeConfig?.forceGlobal);
  const adminUpdatedRaw = Number(config.themeConfig?.updatedAt || 0);

  const adminDefault = useMemo(
    () => ({
      themeId: isValidTheme(adminThemeIdRaw) ? adminThemeIdRaw : 'classic-ivory',
      homeLayout: isValidHome(adminHomeRaw) ? adminHomeRaw : 'onboarding',
      authLayout: isValidAuth(adminAuthRaw) ? adminAuthRaw : 'onboarding-carousel',
      forceGlobal: adminForceRaw,
      updatedAt: adminUpdatedRaw,
    }),
    [adminThemeIdRaw, adminHomeRaw, adminAuthRaw, adminForceRaw, adminUpdatedRaw]
  );

  const [themeId, setThemeState] = useState<AppThemeId>(() => {
    try {
      const ss = sessionStorage.getItem(LS_THEME);
      if (isValidTheme(ss)) return ss;
      const saved = localStorage.getItem(LS_THEME);
      return isValidTheme(saved) ? saved : adminDefault.themeId;
    } catch {
      return adminDefault.themeId;
    }
  });

  const [homeLayout, setHomeState] = useState<HomeLayoutId>(() => adminDefault.homeLayout);

  const [authLayout, setAuthState] = useState<AuthLayoutId>(() => adminDefault.authLayout);

  const [uiScale, setUiScaleState] = useState<AppUiScale>(() => readSavedUiScale());

  const enabledPassengerHomeStyles = useMemo<PassengerHomeStyleId[]>(() => {
    const valid: PassengerHomeStyleId[] = ['classic', 'map_express', 'lite'];
    const rawList = config.uiControls?.enabledPassengerHomeStyles;
    if (!Array.isArray(rawList) || rawList.length === 0) return valid;
    const filtered = Array.from(
      new Set(rawList.filter((s): s is PassengerHomeStyleId => isValidPassengerHomeStyle(s)))
    );
    return filtered.length > 0 ? filtered : valid;
  }, [config.uiControls?.enabledPassengerHomeStyles]);

  const adminHomeStyleRaw = config.uiControls?.passengerHomeStyle;
  const adminHomeStyle: PassengerHomeStyleId =
    isValidPassengerHomeStyle(adminHomeStyleRaw) &&
    enabledPassengerHomeStyles.includes(adminHomeStyleRaw)
      ? adminHomeStyleRaw
      : enabledPassengerHomeStyles[0] || 'lite';

  const readSavedPassengerStyle = (): PassengerHomeStyleId | null => {
    try {
      const ss = sessionStorage.getItem(LS_HOME_STYLE);
      if (isValidPassengerHomeStyle(ss) && enabledPassengerHomeStyles.includes(ss)) return ss;
      const ls = localStorage.getItem(LS_HOME_STYLE);
      if (isValidPassengerHomeStyle(ls) && enabledPassengerHomeStyles.includes(ls)) return ls;
    } catch {
      // ignore
    }
    return null;
  };

  const [passengerHomeStyle, setPassengerHomeStyleState] = useState<PassengerHomeStyleId>(() => {
    return readSavedPassengerStyle() || adminHomeStyle;
  });

  const [hasLocalHomeStyleOverride, setHasLocalHomeStyleOverride] = useState<boolean>(() => {
    return readSavedPassengerStyle() !== null;
  });

  const adminClassicNavTone: ClassicNavBarToneId = isValidClassicNavTone(
    config.uiControls?.classicNavBarTone
  )
    ? config.uiControls!.classicNavBarTone!
    : 'glass';

  const readSavedClassicNavTone = (): ClassicNavBarToneId | null => {
    try {
      const ss = sessionStorage.getItem(LS_CLASSIC_NAV_TONE);
      if (isValidClassicNavTone(ss)) return ss;
      const ls = localStorage.getItem(LS_CLASSIC_NAV_TONE);
      if (isValidClassicNavTone(ls)) return ls;
    } catch {
      // ignore
    }
    return null;
  };

  const [classicNavBarTone, setClassicNavBarToneState] = useState<ClassicNavBarToneId>(() => {
    return readSavedClassicNavTone() || adminClassicNavTone;
  });

  const [hasLocalClassicNavBarToneOverride, setHasLocalClassicNavBarToneOverride] = useState<boolean>(
    () => readSavedClassicNavTone() !== null
  );

  const enabledDriverHomeStyles = useMemo<DriverHomeStyleId[]>(() => {
    const valid: DriverHomeStyleId[] = ['general', 'lite', 'pro_express'];
    const rawList = config.uiControls?.enabledDriverHomeStyles;
    if (!Array.isArray(rawList) || rawList.length === 0) return valid;
    const filtered = Array.from(
      new Set(rawList.filter((s): s is DriverHomeStyleId => isValidDriverHomeStyle(s)))
    );
    return filtered.length > 0 ? filtered : valid;
  }, [config.uiControls?.enabledDriverHomeStyles]);

  const adminDriverHomeStyleRaw = config.uiControls?.driverHomeStyle;
  const adminDriverHomeStyle: DriverHomeStyleId =
    isValidDriverHomeStyle(adminDriverHomeStyleRaw) &&
    enabledDriverHomeStyles.includes(adminDriverHomeStyleRaw)
      ? adminDriverHomeStyleRaw
      : enabledDriverHomeStyles[0] || 'general';

  const readSavedDriverStyle = (): DriverHomeStyleId | null => {
    try {
      const ss = sessionStorage.getItem(LS_DRIVER_HOME_STYLE);
      if (isValidDriverHomeStyle(ss) && enabledDriverHomeStyles.includes(ss)) return ss;
      const ls = localStorage.getItem(LS_DRIVER_HOME_STYLE);
      if (isValidDriverHomeStyle(ls) && enabledDriverHomeStyles.includes(ls)) return ls;
    } catch {
      // ignore
    }
    return null;
  };

  const [driverHomeStyle, setDriverHomeStyleState] = useState<DriverHomeStyleId>(() => {
    return readSavedDriverStyle() || adminDriverHomeStyle;
  });

  const [hasLocalDriverHomeStyleOverride, setHasLocalDriverHomeStyleOverride] = useState<boolean>(() => {
    return readSavedDriverStyle() !== null;
  });

  const [hasLocalOverride, setHasLocalOverride] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(LS_THEME));
    } catch {
      return false;
    }
  });

  const lastAppliedAdminHomeStyleRef = useRef<string>('');
  const lastAppliedAdminDriverStyleRef = useRef<string>('');

  const lastAppliedAdminSigRef = useRef<string>('');
  const lastAppliedAdminTsRef = useRef<number>(0);

  // Apply Admin default layout/theme ONLY when adminDefault signature/timestamp genuinely updates
  useEffect(() => {
    const sig = `${adminDefault.themeId}|${adminDefault.homeLayout}|${adminDefault.authLayout}|${adminDefault.forceGlobal ? '1' : '0'}|${adminDefault.updatedAt}`;
    if (sig === lastAppliedAdminSigRef.current) return;
    if (adminDefault.updatedAt > 0 && adminDefault.updatedAt < lastAppliedAdminTsRef.current) {
      return;
    }
    lastAppliedAdminSigRef.current = sig;
    if (adminDefault.updatedAt > lastAppliedAdminTsRef.current) {
      lastAppliedAdminTsRef.current = adminDefault.updatedAt;
    }

    setHomeState(adminDefault.homeLayout);
    setAuthState(adminDefault.authLayout);
    try {
      localStorage.removeItem(LS_HOME);
      localStorage.removeItem(LS_AUTH);
      const savedTheme = sessionStorage.getItem(LS_THEME) || localStorage.getItem(LS_THEME);
      const hasUserThemeChoice = isValidTheme(savedTheme);
      const localSyncTs = Number(localStorage.getItem(LS_SYNC_TS) || '0');
      const lastAckRaw = localStorage.getItem(LS_THEME_ADMIN_ACK);
      const lastAdminThemeId = localStorage.getItem(LS_THEME_ADMIN_LAST_ID) || '';
      const lastAckTs = Number(lastAckRaw || '0');

      if (!hasUserThemeChoice) {
        setThemeState(adminDefault.themeId);
        setHasLocalOverride(false);
        if (adminDefault.updatedAt) {
          localStorage.setItem(LS_SYNC_TS, String(adminDefault.updatedAt));
          localStorage.setItem(LS_THEME_ADMIN_ACK, String(adminDefault.updatedAt));
        }
        localStorage.setItem(LS_THEME_ADMIN_LAST_ID, adminDefault.themeId);
      } else {
        // Keep user's chosen theme locked unless Admin explicitly changed the global theme to a different theme with a strictly newer timestamp
        const adminChangedTheme =
          Boolean(lastAdminThemeId) && lastAdminThemeId !== adminDefault.themeId;
        const shouldForceTheme =
          adminDefault.forceGlobal &&
          adminDefault.updatedAt > 0 &&
          adminDefault.updatedAt > Math.max(localSyncTs, lastAckTs) &&
          adminChangedTheme;
        if (shouldForceTheme) {
          localStorage.removeItem(LS_THEME);
          sessionStorage.removeItem(LS_THEME);
          setThemeState(adminDefault.themeId);
          setHasLocalOverride(false);
          localStorage.setItem(LS_SYNC_TS, String(adminDefault.updatedAt));
          localStorage.setItem(LS_THEME_ADMIN_ACK, String(adminDefault.updatedAt));
        } else if (lastAckRaw === null) {
          localStorage.setItem(LS_THEME_ADMIN_ACK, String(adminDefault.updatedAt || 0));
        }
        localStorage.setItem(LS_THEME_ADMIN_LAST_ID, adminDefault.themeId);
      }
    } catch {
      // ignore storage errors
    }
  }, [adminDefault]);

  // Enforce Admin ON/OFF home layout toggles immediately if current layout is turned OFF
  useEffect(() => {
    if (!enabledPassengerHomeStyles.includes(passengerHomeStyle)) {
      setPassengerHomeStyleState(adminHomeStyle);
      setHasLocalHomeStyleOverride(false);
      try {
        localStorage.removeItem(LS_HOME_STYLE);
        localStorage.removeItem(LS_HOME_STYLE_TS);
        sessionStorage.removeItem(LS_HOME_STYLE);
      } catch {
        // ignore
      }
    }
  }, [enabledPassengerHomeStyles, passengerHomeStyle, adminHomeStyle]);

  // Enforce Admin ON/OFF driver home layout toggles immediately if current driver layout is turned OFF
  useEffect(() => {
    if (!enabledDriverHomeStyles.includes(driverHomeStyle)) {
      setDriverHomeStyleState(adminDriverHomeStyle);
      setHasLocalDriverHomeStyleOverride(false);
      try {
        localStorage.removeItem(LS_DRIVER_HOME_STYLE);
        localStorage.removeItem(LS_DRIVER_HOME_STYLE_TS);
        sessionStorage.removeItem(LS_DRIVER_HOME_STYLE);
      } catch {
        // ignore
      }
    }
  }, [enabledDriverHomeStyles, driverHomeStyle, adminDriverHomeStyle]);

  // Sync Admin global Passenger Home Layout Mode ONLY if user has no saved mode OR Admin publishes a genuinely new forced update after ack
  useEffect(() => {
    const sig = `${adminHomeStyle}|${enabledPassengerHomeStyles.join(',')}|${adminDefault.updatedAt}|${adminDefault.forceGlobal ? '1' : '0'}`;
    if (sig === lastAppliedAdminHomeStyleRef.current) return;
    lastAppliedAdminHomeStyleRef.current = sig;
    try {
      const savedStyle = readSavedPassengerStyle();
      if (!savedStyle || !enabledPassengerHomeStyles.includes(savedStyle)) {
        setPassengerHomeStyleState(adminHomeStyle);
        setHasLocalHomeStyleOverride(false);
        return;
      }
      // Keep sessionStorage & localStorage mirrored so refresh never loses selection
      sessionStorage.setItem(LS_HOME_STYLE, savedStyle);
      localStorage.setItem(LS_HOME_STYLE, savedStyle);

      const savedAckRaw = localStorage.getItem(LS_HOME_STYLE_ADMIN_ACK);
      if (savedAckRaw === null) {
        // Legacy saved choice without an ack token: stamp current admin timestamp without resetting the user's mode
        localStorage.setItem(LS_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt || 0));
        setPassengerHomeStyleState(savedStyle);
        setHasLocalHomeStyleOverride(true);
        return;
      }

      const savedAck = Number(savedAckRaw || '0');
      const isNewAdminForcePush =
        adminDefault.forceGlobal &&
        adminDefault.updatedAt > 0 &&
        adminDefault.updatedAt > savedAck;

      if (isNewAdminForcePush) {
        localStorage.removeItem(LS_HOME_STYLE);
        localStorage.removeItem(LS_HOME_STYLE_TS);
        localStorage.setItem(LS_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt));
        sessionStorage.removeItem(LS_HOME_STYLE);
        setPassengerHomeStyleState(adminHomeStyle);
        setHasLocalHomeStyleOverride(false);
      } else {
        setPassengerHomeStyleState(savedStyle);
        setHasLocalHomeStyleOverride(true);
      }
    } catch {
      // Keep current state safely
    }
  }, [adminHomeStyle, enabledPassengerHomeStyles, adminDefault.updatedAt, adminDefault.forceGlobal]);

  // Sync Admin global Driver Home Layout Mode ONLY if user has no saved mode OR Admin publishes a genuinely new forced update after ack
  useEffect(() => {
    const sig = `${adminDriverHomeStyle}|${enabledDriverHomeStyles.join(',')}|${adminDefault.updatedAt}|${adminDefault.forceGlobal ? '1' : '0'}`;
    if (sig === lastAppliedAdminDriverStyleRef.current) return;
    lastAppliedAdminDriverStyleRef.current = sig;
    try {
      const savedStyle = readSavedDriverStyle();
      if (!savedStyle || !enabledDriverHomeStyles.includes(savedStyle)) {
        setDriverHomeStyleState(adminDriverHomeStyle);
        setHasLocalDriverHomeStyleOverride(false);
        return;
      }
      sessionStorage.setItem(LS_DRIVER_HOME_STYLE, savedStyle);
      localStorage.setItem(LS_DRIVER_HOME_STYLE, savedStyle);

      const savedAckRaw = localStorage.getItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK);
      if (savedAckRaw === null) {
        localStorage.setItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt || 0));
        setDriverHomeStyleState(savedStyle);
        setHasLocalDriverHomeStyleOverride(true);
        return;
      }

      const savedAck = Number(savedAckRaw || '0');
      const isNewAdminForcePush =
        adminDefault.forceGlobal &&
        adminDefault.updatedAt > 0 &&
        adminDefault.updatedAt > savedAck;

      if (isNewAdminForcePush) {
        localStorage.removeItem(LS_DRIVER_HOME_STYLE);
        localStorage.removeItem(LS_DRIVER_HOME_STYLE_TS);
        localStorage.setItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt));
        sessionStorage.removeItem(LS_DRIVER_HOME_STYLE);
        setDriverHomeStyleState(adminDriverHomeStyle);
        setHasLocalDriverHomeStyleOverride(false);
      } else {
        setDriverHomeStyleState(savedStyle);
        setHasLocalDriverHomeStyleOverride(true);
      }
    } catch {
      // Keep current state safely
    }
  }, [adminDriverHomeStyle, enabledDriverHomeStyles, adminDefault.updatedAt, adminDefault.forceGlobal]);

  // Apply theme CSS effect moved below uiControls declaration

  const setThemeId = useCallback(
    (id: AppThemeId) => {
      setThemeState(id);
      setHasLocalOverride(true);
      try {
        const lockTs = Math.max(Date.now(), (adminDefault.updatedAt || 0) + 1000);
        localStorage.setItem(LS_THEME, id);
        sessionStorage.setItem(LS_THEME, id);
        localStorage.setItem(LS_SYNC_TS, String(lockTs));
        localStorage.setItem(LS_THEME_ADMIN_ACK, String(lockTs));
        localStorage.setItem(LS_THEME_ADMIN_LAST_ID, adminDefault.themeId);
      } catch {
        // ignore
      }
    },
    [adminDefault.updatedAt, adminDefault.themeId]
  );

  const setUiScale = useCallback((scale: AppUiScale) => {
    setUiScaleState(scale);
    applyGlobalUiScale(scale);
    try {
      localStorage.setItem(LS_UI_SCALE, scale);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('pr-ui-scale-changed', { detail: { scale } }));
  }, []);

  const setHomeLayout = useCallback((id: HomeLayoutId) => {
    setHomeState(id);
  }, []);

  const setAuthLayout = useCallback((id: AuthLayoutId) => {
    setAuthState(id);
  }, []);

  const setPassengerHomeStyle = useCallback((id: PassengerHomeStyleId) => {
    const safeId = enabledPassengerHomeStyles.includes(id) ? id : adminHomeStyle;
    setPassengerHomeStyleState(safeId);
    setHasLocalHomeStyleOverride(true);
    try {
      const lockTs = Math.max(Date.now(), (adminDefault.updatedAt || 0) + 1000);
      localStorage.setItem(LS_HOME_STYLE, safeId);
      localStorage.setItem(LS_HOME_STYLE_TS, String(lockTs));
      localStorage.setItem(LS_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt || 0));
      sessionStorage.setItem(LS_HOME_STYLE, safeId);
    } catch {
      // ignore
    }
  }, [adminDefault.updatedAt, enabledPassengerHomeStyles, adminHomeStyle]);

  const resetPassengerHomeStyleToAdmin = useCallback(() => {
    setPassengerHomeStyleState(adminHomeStyle);
    setHasLocalHomeStyleOverride(false);
    try {
      localStorage.removeItem(LS_HOME_STYLE);
      localStorage.removeItem(LS_HOME_STYLE_TS);
      localStorage.removeItem(LS_HOME_STYLE_ADMIN_ACK);
      sessionStorage.removeItem(LS_HOME_STYLE);
    } catch {
      // ignore
    }
  }, [adminHomeStyle]);

  useEffect(() => {
    if (!hasLocalClassicNavBarToneOverride) {
      setClassicNavBarToneState(adminClassicNavTone);
    }
  }, [adminClassicNavTone, hasLocalClassicNavBarToneOverride]);

  const setClassicNavBarTone = useCallback((tone: ClassicNavBarToneId) => {
    setClassicNavBarToneState(tone);
    setHasLocalClassicNavBarToneOverride(true);
    try {
      localStorage.setItem(LS_CLASSIC_NAV_TONE, tone);
      sessionStorage.setItem(LS_CLASSIC_NAV_TONE, tone);
    } catch {
      // ignore
    }
  }, []);

  const resetClassicNavBarToneToAdmin = useCallback(() => {
    setClassicNavBarToneState(adminClassicNavTone);
    setHasLocalClassicNavBarToneOverride(false);
    try {
      localStorage.removeItem(LS_CLASSIC_NAV_TONE);
      sessionStorage.removeItem(LS_CLASSIC_NAV_TONE);
    } catch {
      // ignore
    }
  }, [adminClassicNavTone]);

  const setDriverHomeStyle = useCallback(
    (id: DriverHomeStyleId) => {
      const safeId = enabledDriverHomeStyles.includes(id) ? id : adminDriverHomeStyle;
      setDriverHomeStyleState(safeId);
      setHasLocalDriverHomeStyleOverride(true);
      try {
        const lockTs = Math.max(Date.now(), (adminDefault.updatedAt || 0) + 1000);
        localStorage.setItem(LS_DRIVER_HOME_STYLE, safeId);
        localStorage.setItem(LS_DRIVER_HOME_STYLE_TS, String(lockTs));
        localStorage.setItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK, String(adminDefault.updatedAt || 0));
        sessionStorage.setItem(LS_DRIVER_HOME_STYLE, safeId);
      } catch {
        // ignore
      }
    },
    [adminDefault.updatedAt, enabledDriverHomeStyles, adminDriverHomeStyle]
  );

  const resetDriverHomeStyleToAdmin = useCallback(() => {
    setDriverHomeStyleState(adminDriverHomeStyle);
    setHasLocalDriverHomeStyleOverride(false);
    try {
      localStorage.removeItem(LS_DRIVER_HOME_STYLE);
      localStorage.removeItem(LS_DRIVER_HOME_STYLE_TS);
      localStorage.removeItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK);
      sessionStorage.removeItem(LS_DRIVER_HOME_STYLE);
    } catch {
      // ignore
    }
  }, [adminDriverHomeStyle]);

  const cycleTheme = useCallback(() => {
    const idx = USER_VISIBLE_THEMES.findIndex((t) => t.id === themeId);
    const next = USER_VISIBLE_THEMES[(idx + 1) % USER_VISIBLE_THEMES.length];
    setThemeId(next.id);
  }, [themeId, setThemeId]);

  const resetToAdminDefault = useCallback(() => {
    setThemeState(adminDefault.themeId);
    setHomeState(adminDefault.homeLayout);
    setAuthState(adminDefault.authLayout);
    setPassengerHomeStyleState(adminHomeStyle);
    setDriverHomeStyleState(adminDriverHomeStyle);
    setHasLocalOverride(false);
    setHasLocalHomeStyleOverride(false);
    setHasLocalDriverHomeStyleOverride(false);
    try {
      localStorage.removeItem(LS_THEME);
      sessionStorage.removeItem(LS_THEME);
      localStorage.removeItem(LS_THEME_ADMIN_ACK);
      localStorage.removeItem(LS_HOME);
      localStorage.removeItem(LS_AUTH);
      localStorage.removeItem(LS_HOME_STYLE);
      localStorage.removeItem(LS_HOME_STYLE_TS);
      localStorage.removeItem(LS_HOME_STYLE_ADMIN_ACK);
      localStorage.removeItem(LS_DRIVER_HOME_STYLE);
      localStorage.removeItem(LS_DRIVER_HOME_STYLE_TS);
      localStorage.removeItem(LS_DRIVER_HOME_STYLE_ADMIN_ACK);
      sessionStorage.removeItem(LS_HOME_STYLE);
      sessionStorage.removeItem(LS_DRIVER_HOME_STYLE);
      localStorage.setItem(LS_SYNC_TS, String(adminDefault.updatedAt || Date.now()));
    } catch {
      // ignore
    }
  }, [adminDefault, adminHomeStyle, adminDriverHomeStyle]);

  const themeMeta = useMemo(() => APP_THEMES.find((t) => t.id === themeId) || APP_THEMES[0], [themeId]);

  const rawUiControlsJson = useMemo(() => {
    try {
      return JSON.stringify(config.uiControls || {});
    } catch {
      return '{}';
    }
  }, [config.uiControls]);

  const uiControls = useMemo<UiControlsConfig>(() => {
    const raw = config.uiControls;
    if (!raw) return DEFAULT_UI_CONTROLS;
    return {
      aiAssistantEnabled: raw.aiAssistantEnabled !== false,
      aiPassengerEnabled: raw.aiPassengerEnabled !== false,
      aiPartnerEnabled: raw.aiPartnerEnabled !== false,
      welcomeHeroStyle: raw.welcomeHeroStyle === 'poster' ? 'poster' : 'simple',
      heroWelcomePortalEnabled: raw.heroWelcomePortalEnabled === true,
      welcomeHeroImageUrl: typeof raw.welcomeHeroImageUrl === 'string' ? raw.welcomeHeroImageUrl : '',
      heroShowOverlayText: Boolean(raw.heroShowOverlayText),
      heroShowServiceTiles: Boolean(raw.heroShowServiceTiles),
      heroShowWebsiteButton: raw.heroShowWebsiteButton !== false,
      authShowGoogle: raw.authShowGoogle !== false,
      authShowEmail: raw.authShowEmail !== false,
      authShowPhoneOtp: raw.authShowPhoneOtp !== false,
      authRequirePhoneAndWhatsapp: Boolean(raw.authRequirePhoneAndWhatsapp),
      authShowFacebookComingSoon: Boolean(raw.authShowFacebookComingSoon),
      authShowComingSoonFooter: Boolean(raw.authShowComingSoonFooter),
      authShowHeroBannerText: Boolean(raw.authShowHeroBannerText),
      screenBgColor: typeof raw.screenBgColor === 'string' && raw.screenBgColor ? raw.screenBgColor : DEFAULT_UI_CONTROLS.screenBgColor,
      cardBgColor: typeof raw.cardBgColor === 'string' && raw.cardBgColor ? raw.cardBgColor : DEFAULT_UI_CONTROLS.cardBgColor,
      primaryBtnBgColor: typeof raw.primaryBtnBgColor === 'string' && raw.primaryBtnBgColor ? raw.primaryBtnBgColor : DEFAULT_UI_CONTROLS.primaryBtnBgColor,
      primaryBtnTextColor: typeof raw.primaryBtnTextColor === 'string' && raw.primaryBtnTextColor ? raw.primaryBtnTextColor : DEFAULT_UI_CONTROLS.primaryBtnTextColor,
      secondaryBtnBgColor: typeof raw.secondaryBtnBgColor === 'string' && raw.secondaryBtnBgColor ? raw.secondaryBtnBgColor : DEFAULT_UI_CONTROLS.secondaryBtnBgColor,
      secondaryBtnTextColor: typeof raw.secondaryBtnTextColor === 'string' && raw.secondaryBtnTextColor ? raw.secondaryBtnTextColor : DEFAULT_UI_CONTROLS.secondaryBtnTextColor,
      maleAcceptColor: typeof raw.maleAcceptColor === 'string' && raw.maleAcceptColor ? raw.maleAcceptColor : DEFAULT_UI_CONTROLS.maleAcceptColor,
      femaleAcceptColor: typeof raw.femaleAcceptColor === 'string' && raw.femaleAcceptColor ? raw.femaleAcceptColor : DEFAULT_UI_CONTROLS.femaleAcceptColor,
      layoutOverridesEnabled: raw.layoutOverridesEnabled !== false,
      masterLayoutPack:
        raw.masterLayoutPack === 'gold_studio_pro' ||
        raw.masterLayoutPack === 'obsidian_digital' ||
        raw.masterLayoutPack === 'compact_grid'
          ? raw.masterLayoutPack
          : 'classic_current',
      passengerHomeModeLayout:
        raw.passengerHomeModeLayout === 'center_hero_steps' || raw.passengerHomeModeLayout === 'classic'
          ? raw.passengerHomeModeLayout
          : 'curved_podium',
      passengerHomeStyle: adminHomeStyle,
      enabledPassengerHomeStyles,
      classicNavBarTone: adminClassicNavTone,
      driverHomeStyle: adminDriverHomeStyle,
      enabledDriverHomeStyles,
      fleetStepLayout:
        raw.fleetStepLayout === 'carousel_arc' ||
        raw.fleetStepLayout === 'studio_lineup' ||
        raw.fleetStepLayout === 'hero_grid_4'
          ? raw.fleetStepLayout
          : 'classic',
      timePickerLayout:
        raw.timePickerLayout === 'dual_scroll' || raw.timePickerLayout === 'classic'
          ? raw.timePickerLayout
          : 'auto_voice',
      calendarLayout: raw.calendarLayout === 'classic' ? 'classic' : 'dark_gold_grid',
      tripTypeLayout: raw.tripTypeLayout === 'classic' ? 'classic' : 'dark_gold_glow',
      driverSurfaceStyle:
        raw.driverSurfaceStyle === 'obsidian_gold' || raw.driverSurfaceStyle === 'studio_clean'
          ? raw.driverSurfaceStyle
          : 'default',
      profileHeaderStyle: raw.profileHeaderStyle === 'classic' ? 'classic' : 'midnight_banner',
      driverCallAlertEnabled: raw.driverCallAlertEnabled !== false,
      driverRingDurationSec: [5, 10, 15, 20].includes(Number(raw.driverRingDurationSec))
        ? Number(raw.driverRingDurationSec)
        : 10,
      broadcastAllRidesToAllDrivers: raw.broadcastAllRidesToAllDrivers !== false,
      autoVerifyCompletePartnerDocs: raw.autoVerifyCompletePartnerDocs !== false,
      strictDriverVerificationEnabled: raw.strictDriverVerificationEnabled !== false,
      characterCertificateRequired: raw.characterCertificateRequired === true,
      sponsoredAdsEnabled: raw.sponsoredAdsEnabled !== false,
      sponsoredAdsDisplayMode:
        raw.sponsoredAdsDisplayMode === 'landing' || raw.sponsoredAdsDisplayMode === 'both'
          ? raw.sponsoredAdsDisplayMode
          : 'slider',
      partnerAdsEnabled: raw.partnerAdsEnabled !== false,
      partnerAdsDisplayMode:
        raw.partnerAdsDisplayMode === 'landing' || raw.partnerAdsDisplayMode === 'both'
          ? raw.partnerAdsDisplayMode
          : 'slider',
      disabledFleetIdsCsv:
        typeof raw.disabledFleetIdsCsv === 'string'
          ? raw.disabledFleetIdsCsv
          : DEFAULT_UI_CONTROLS.disabledFleetIdsCsv,
      monthlyPickDropMinLocks: (() => {
        const base: Record<string, number> = { ...(DEFAULT_UI_CONTROLS.monthlyPickDropMinLocks || {}) };
        const legacyInflated: Record<string, number> = {
          'van-7': 24000,
          'van-12': 30000,
          'van-15': 35000,
          coaster: 45000,
        };
        if (raw.monthlyPickDropMinLocks && typeof raw.monthlyPickDropMinLocks === 'object') {
          for (const [k, v] of Object.entries(raw.monthlyPickDropMinLocks)) {
            const num = Number(v);
            if (Number.isFinite(num) && num >= 1000) {
              if (legacyInflated[k] && num >= legacyInflated[k]) continue;
              base[k] = Math.round(num);
            }
          }
        }
        return base;
      })(),
      instantCommissionEnabled: Boolean(raw.instantCommissionEnabled),
      instantCommissionPct: Number.isFinite(Number(raw.instantCommissionPct))
        ? Math.max(0, Math.min(50, Number(raw.instantCommissionPct)))
        : 0,
      instantCommissionFleetMap:
        raw.instantCommissionFleetMap && typeof raw.instantCommissionFleetMap === 'object'
          ? Object.fromEntries(
              Object.entries(raw.instantCommissionFleetMap as Record<string, unknown>).map(([k, v]) => [
                String(k),
                Math.max(0, Math.min(50, Number(v) || 0)),
              ])
            )
          : {},
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawUiControlsJson]);

  const layoutConfig = useMemo<ResolvedLayoutConfig>(() => {
    const enabled = uiControls.layoutOverridesEnabled !== false;
    if (!enabled) {
      return {
        layoutOverridesEnabled: false,
        masterLayoutPack: uiControls.masterLayoutPack || 'classic_current',
        passengerHomeModeLayout: 'classic',
        passengerHomeStyle: uiControls.passengerHomeStyle || 'lite',
        driverHomeStyle: uiControls.driverHomeStyle || 'general',
        fleetStepLayout: 'classic',
        timePickerLayout: 'classic',
        calendarLayout: 'classic',
        tripTypeLayout: 'classic',
        driverSurfaceStyle: 'default',
        profileHeaderStyle: 'classic',
      };
    }
    return {
      layoutOverridesEnabled: true,
      masterLayoutPack: uiControls.masterLayoutPack || 'gold_studio_pro',
      passengerHomeModeLayout: uiControls.passengerHomeModeLayout || 'curved_podium',
      passengerHomeStyle: uiControls.passengerHomeStyle || 'lite',
      driverHomeStyle: uiControls.driverHomeStyle || 'general',
      fleetStepLayout: uiControls.fleetStepLayout || 'studio_lineup',
      timePickerLayout: uiControls.timePickerLayout || 'classic',
      calendarLayout: uiControls.calendarLayout || 'dark_gold_grid',
      tripTypeLayout: uiControls.tripTypeLayout || 'dark_gold_glow',
      driverSurfaceStyle: uiControls.driverSurfaceStyle || 'default',
      profileHeaderStyle: uiControls.profileHeaderStyle || 'midnight_banner',
    };
  }, [uiControls]);

  // Apply data-theme, .dark class & live Design System CSS tokens onto <html> and <body>
  useEffect(() => {
    const meta = APP_THEMES.find((t) => t.id === themeId) || APP_THEMES[0];
    const tokens = THEME_TOKENS[meta.id] || THEME_TOKENS['classic-ivory'];
    const root = document.documentElement;
    const effectiveBg =
      !meta.isDark && meta.id === 'classic-ivory' && uiControls.screenBgColor
        ? uiControls.screenBgColor
        : tokens.bg;
    const effectiveSurface =
      !meta.isDark && meta.id === 'classic-ivory' && uiControls.cardBgColor
        ? uiControls.cardBgColor
        : tokens.surface;

    root.setAttribute('data-theme', meta.id);
    root.classList.toggle('dark', meta.isDark);
    root.style.colorScheme = meta.isDark ? 'dark' : 'light';

    root.style.setProperty('--ds-bg', effectiveBg);
    root.style.setProperty('--ds-surface', effectiveSurface);
    root.style.setProperty('--ds-surface-alt', tokens.surfaceAlt);
    root.style.setProperty('--ds-surface-elevated', tokens.surfaceElevated);
    root.style.setProperty('--ds-surface-warm', tokens.surfaceWarm);
    root.style.setProperty('--ds-surface-gold', tokens.surfaceGold);
    root.style.setProperty('--ds-canvas-soft', tokens.canvasSoft);
    root.style.setProperty('--ds-text', tokens.text);
    root.style.setProperty('--ds-text-muted', tokens.textMuted);
    root.style.setProperty('--ds-border', tokens.border);
    root.style.setProperty('--ds-border-strong', tokens.borderStrong);
    root.style.setProperty('--ds-border-warm', tokens.borderWarm);
    root.style.setProperty('--ds-gold', tokens.gold);
    root.style.setProperty('--ds-gold-bright', tokens.goldBright);
    root.style.setProperty('--ds-gold-deep', tokens.goldDeep);
    root.style.setProperty('--ds-obsidian', tokens.obsidian);
    root.style.setProperty('--ds-obsidian-soft', tokens.obsidianSoft);
    root.style.setProperty('--ds-obsidian-elevated', tokens.obsidianElevated);
    root.style.setProperty('--ds-obsidian-deep', tokens.obsidianDeep);

    root.style.setProperty('--pr-bg', effectiveBg);
    root.style.setProperty('--pr-surface', effectiveSurface);
    root.style.setProperty('--pr-text', tokens.text);
    root.style.setProperty('--pr-accent', meta.accentHex);
    if (meta.id === 'classic-ivory') {
      root.style.setProperty('--pr-btn-primary-bg', uiControls.primaryBtnBgColor || '#0D0D10');
      root.style.setProperty('--pr-btn-primary-text', uiControls.primaryBtnTextColor || '#FFFFFF');
      root.style.setProperty('--pr-btn-secondary-bg', uiControls.secondaryBtnBgColor || '#FFFFFF');
      root.style.setProperty('--pr-btn-secondary-text', uiControls.secondaryBtnTextColor || '#0D0D10');
    } else {
      root.style.removeProperty('--pr-btn-primary-bg');
      root.style.removeProperty('--pr-btn-primary-text');
      root.style.removeProperty('--pr-btn-secondary-bg');
      root.style.removeProperty('--pr-btn-secondary-text');
    }
    root.style.setProperty('--ds-male', uiControls.maleAcceptColor || '#2563EB');
    root.style.setProperty('--ds-female', uiControls.femaleAcceptColor || '#EC4899');
    root.style.setProperty('--pr-male-accent', uiControls.maleAcceptColor || '#2563EB');
    root.style.setProperty('--pr-female-accent', uiControls.femaleAcceptColor || '#EC4899');
    if (document.body) {
      document.body.style.backgroundColor = effectiveBg;
      document.body.style.color = tokens.text;
    }
  }, [themeId, uiControls]);

  // Apply global app UI scale (Small / Medium / Large) immediately on load & on live settings changes
  useEffect(() => {
    const initial = readSavedUiScale();
    setUiScaleState(initial);
    applyGlobalUiScale(initial);
    const onScaleChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ scale?: AppUiScale }>)?.detail;
      const next = detail?.scale || readSavedUiScale();
      setUiScaleState(next);
      applyGlobalUiScale(next);
    };
    window.addEventListener('pr-ui-scale-changed', onScaleChanged);
    window.addEventListener('storage', onScaleChanged);
    return () => {
      window.removeEventListener('pr-ui-scale-changed', onScaleChanged);
      window.removeEventListener('storage', onScaleChanged);
    };
  }, []);

  const getThemeLabel = useCallback((id: AppThemeId, lang: Language) => {
    const found = APP_THEMES.find((t) => t.id === id);
    if (!found) return id;
    return lang === 'ur' ? found.nameUr : found.nameEn;
  }, []);

  const value: ThemeContextValue = {
    themeId,
    themeMeta,
    isDark: themeMeta.isDark,
    uiScale,
    uiScaleFactor: (UI_SCALE_SPECS[uiScale] || UI_SCALE_SPECS.normal).factor,
    homeLayout,
    authLayout,
    passengerHomeStyle,
    enabledPassengerHomeStyles,
    hasLocalHomeStyleOverride,
    classicNavBarTone,
    hasLocalClassicNavBarToneOverride,
    driverHomeStyle,
    enabledDriverHomeStyles,
    hasLocalDriverHomeStyleOverride,
    uiControls,
    layoutConfig,
    hasLocalOverride,
    adminDefaultConfig: adminDefault,
    setThemeId,
    setUiScale,
    setHomeLayout,
    setAuthLayout,
    setPassengerHomeStyle,
    resetPassengerHomeStyleToAdmin,
    setClassicNavBarTone,
    resetClassicNavBarToneToAdmin,
    setDriverHomeStyle,
    resetDriverHomeStyleToAdmin,
    cycleTheme,
    resetToAdminDefault,
    getThemeLabel,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
