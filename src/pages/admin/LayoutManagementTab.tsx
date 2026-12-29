import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Car,
  Check,
  Clock,
  Eye,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  Mic,
  Navigation,
  Palette,
  Power,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { AdminSlidingToggle } from '../../components/AdminSlidingToggle';
import {
  APP_THEMES,
  AUTH_LAYOUTS,
  DRIVER_HOME_STYLES,
  HOME_LAYOUTS,
  PASSENGER_HOME_STYLES,
  USER_VISIBLE_THEMES,
  useTheme,
} from '../../contexts/ThemeContext';
import { DEFAULT_UI_CONTROLS } from '../../config/defaultConfig';
import { tr } from '../../i18n/translations';
import type {
  AppThemeId,
  AuthLayoutId,
  CalendarLayoutId,
  DriverSurfaceStyleId,
  FleetStepLayoutId,
  HomeLayoutId,
  Language,
  MasterLayoutPackId,
  PassengerHomeModeLayoutId,
  TimePickerLayoutId,
  TripTypeLayoutId,
  UiControlsConfig,
} from '../../types';

interface LayoutManagementTabProps {
  lang?: Language;
  onSaveGlobalLayout: (payload: {
    themeId: AppThemeId;
    homeLayout: HomeLayoutId;
    authLayout: AuthLayoutId;
    forceGlobal: boolean;
    uiControls: UiControlsConfig;
    updatedAt: number;
  }) => Promise<void>;
}

interface MasterPackDef {
  id: MasterLayoutPackId;
  titleEn: string;
  titleUr: string;
  descEn: string;
  descUr: string;
  badgeEn: string;
  badgeUr: string;
  preset: {
    passengerHomeModeLayout: PassengerHomeModeLayoutId;
    fleetStepLayout: FleetStepLayoutId;
    timePickerLayout: TimePickerLayoutId;
    calendarLayout: CalendarLayoutId;
    tripTypeLayout: TripTypeLayoutId;
    driverSurfaceStyle: DriverSurfaceStyleId;
  };
}

const MASTER_LAYOUT_PACKS: MasterPackDef[] = [
  {
    id: 'gold_studio_pro',
    titleEn: '#1 3D Curved Podium + 5-Car Arc (Active)',
    titleUr: '#1 تھری ڈی کروڈ پوڈیم + 5 کار آرک (فعال)',
    descEn: '5-Car Curved Warm Podium on BOTH Passenger Home & Schedule Fleet, round Analog Watch dial, and live map untouched.',
    descUr: 'پیسنجر ہوم اور شیڈول فلیٹ دونوں پر 5 گاڑیوں والا تھری ڈی آرک، گول اینالاگ گھڑی اور اصل میپ۔',
    badgeEn: '#1 Active Default',
    badgeUr: '#1 فعال ڈیفالٹ',
    preset: {
      passengerHomeModeLayout: 'curved_podium',
      fleetStepLayout: 'studio_lineup',
      timePickerLayout: 'classic',
      calendarLayout: 'dark_gold_grid',
      tripTypeLayout: 'dark_gold_glow',
      driverSurfaceStyle: 'default',
    },
  },
  {
    id: 'classic_current',
    titleEn: '#2 Classic Preserved + Voice Clock',
    titleUr: '#2 کلاسک محفوظ + وائس کلاک',
    descEn: 'Restores the classic horizontal vehicle strip on Passenger Home & standard fleet cards on Schedule Step.',
    descUr: 'پرانا کلاسک پیسنجر ہوم کارڈ اور سادہ فلیٹ لسٹ واپس فعال کرتا ہے۔',
    badgeEn: '#2 Classic',
    badgeUr: '#2 کلاسک',
    preset: {
      passengerHomeModeLayout: 'classic',
      fleetStepLayout: 'classic',
      timePickerLayout: 'auto_voice',
      calendarLayout: 'dark_gold_grid',
      tripTypeLayout: 'dark_gold_glow',
      driverSurfaceStyle: 'default',
    },
  },
  {
    id: 'obsidian_digital',
    titleEn: '#3 Center Hero + 3D Orbital Ring',
    titleUr: '#3 سینٹر ہیرو + آربیٹل رنگ',
    descEn: 'Center Hero 3-Step Passenger Home, 3D Orbital Ring Fleet Carousel, and Dual-Scroll AM/PM Timing.',
    descUr: 'سینٹر ہیرو 3 اسٹیپ ہوم، تھری ڈی آربیٹل فلیٹ اور ڈوئل اسکرول ٹائمنگ۔',
    badgeEn: '#3 Orbital',
    badgeUr: '#3 آربیٹل',
    preset: {
      passengerHomeModeLayout: 'center_hero_steps',
      fleetStepLayout: 'carousel_arc',
      timePickerLayout: 'dual_scroll',
      calendarLayout: 'dark_gold_grid',
      tripTypeLayout: 'dark_gold_glow',
      driverSurfaceStyle: 'obsidian_gold',
    },
  },
  {
    id: 'compact_grid',
    titleEn: '#4 Center Hero + 4-Car Bottom Grid',
    titleUr: '#4 سینٹر ہیرو + 4 کار گرڈ',
    descEn: 'Step-bar Center Hero Home paired with Top Hero + 4-Column Quick Vehicle Grid on Schedule Step.',
    descUr: 'تھری اسٹیپ ہوم اور اوپر ہیرو کارڈ کے نیچے 4 گاڑیوں کی تیز گرڈ۔',
    badgeEn: '#4 Fast Pick',
    badgeUr: '#4 تیز انتخاب',
    preset: {
      passengerHomeModeLayout: 'center_hero_steps',
      fleetStepLayout: 'hero_grid_4',
      timePickerLayout: 'classic',
      calendarLayout: 'dark_gold_grid',
      tripTypeLayout: 'dark_gold_glow',
      driverSurfaceStyle: 'studio_clean',
    },
  },
];

type PreviewTarget =
  | { kind: 'theme'; id: AppThemeId; titleEn: string; titleUr: string; descEn: string; descUr: string }
  | { kind: 'pack'; pack: MasterPackDef }
  | { kind: 'home_mode'; id: PassengerHomeModeLayoutId; titleEn: string; titleUr: string; descEn: string; descUr: string }
  | { kind: 'fleet_step'; id: FleetStepLayoutId; titleEn: string; titleUr: string; descEn: string; descUr: string };

export const LayoutManagementTab: React.FC<LayoutManagementTabProps> = ({
  lang = 'en',
  onSaveGlobalLayout,
}) => {
  const { uiControls, adminDefaultConfig, setThemeId, setHomeLayout, setAuthLayout } = useTheme();

  const isDirtyRef = useRef(false);
  const lastSyncedSigRef = useRef('');

  const [draftTheme, setDraftTheme] = useState<AppThemeId>(adminDefaultConfig.themeId || 'classic-ivory');
  const [draftHome, setDraftHome] = useState<HomeLayoutId>(adminDefaultConfig.homeLayout || 'onboarding');
  const [draftAuth, setDraftAuth] = useState<AuthLayoutId>(adminDefaultConfig.authLayout || 'onboarding-carousel');
  const [draftControls, setDraftControls] = useState<UiControlsConfig>(() => ({
    ...DEFAULT_UI_CONTROLS,
    ...uiControls,
  }));
  const [saving, setSaving] = useState(false);
  const [justSavedAt, setJustSavedAt] = useState<number | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);

  useEffect(() => {
    const sig = JSON.stringify({
      themeId: adminDefaultConfig.themeId,
      homeLayout: adminDefaultConfig.homeLayout,
      authLayout: adminDefaultConfig.authLayout,
      heroWelcomePortalEnabled: uiControls.heroWelcomePortalEnabled === true,
      layoutOverridesEnabled: uiControls.layoutOverridesEnabled,
      masterLayoutPack: uiControls.masterLayoutPack,
      passengerHomeModeLayout: uiControls.passengerHomeModeLayout,
      passengerHomeStyle: uiControls.passengerHomeStyle || 'classic',
      enabledPassengerHomeStyles: uiControls.enabledPassengerHomeStyles || ['classic', 'map_express', 'lite'],
      classicNavBarTone: uiControls.classicNavBarTone || 'glass',
      driverHomeStyle: uiControls.driverHomeStyle || 'general',
      enabledDriverHomeStyles: uiControls.enabledDriverHomeStyles || ['general', 'lite', 'pro_express'],
      fleetStepLayout: uiControls.fleetStepLayout,
      timePickerLayout: uiControls.timePickerLayout,
      calendarLayout: uiControls.calendarLayout,
      tripTypeLayout: uiControls.tripTypeLayout,
      driverSurfaceStyle: uiControls.driverSurfaceStyle,
      profileHeaderStyle: uiControls.profileHeaderStyle,
      servicePickDropEnabled: uiControls.servicePickDropEnabled !== false,
      serviceRideSharingEnabled: uiControls.serviceRideSharingEnabled !== false,
      serviceFuelSharingEnabled: uiControls.serviceFuelSharingEnabled !== false,
      driverScheduleEnabled: uiControls.driverScheduleEnabled !== false,
      updatedAt: adminDefaultConfig.updatedAt,
    });
    if (isDirtyRef.current || sig === lastSyncedSigRef.current) return;
    lastSyncedSigRef.current = sig;
    setDraftTheme(adminDefaultConfig.themeId || 'classic-ivory');
    setDraftHome(adminDefaultConfig.homeLayout || 'onboarding');
    setDraftAuth(adminDefaultConfig.authLayout || 'onboarding-carousel');
    setDraftControls({ ...DEFAULT_UI_CONTROLS, ...uiControls });
  }, [adminDefaultConfig, uiControls]);

  const updateField = <K extends keyof UiControlsConfig>(key: K, value: UiControlsConfig[K]) => {
    isDirtyRef.current = true;
    setJustSavedAt(null);
    setDraftControls((prev) => ({ ...prev, [key]: value }));
  };

  const applyMasterPack = (pack: MasterPackDef) => {
    isDirtyRef.current = true;
    setJustSavedAt(null);
    setDraftControls((prev) => ({
      ...prev,
      layoutOverridesEnabled: true,
      masterLayoutPack: pack.id,
      ...pack.preset,
    }));
  };

  const handleSaveAndApply = async (overrideTheme?: AppThemeId, overrideControls?: UiControlsConfig) => {
    setSaving(true);
    const updatedAt = Date.now();
    const targetTheme = overrideTheme || draftTheme || adminDefaultConfig.themeId || 'classic-ivory';
    const mergedControls: UiControlsConfig = {
      ...DEFAULT_UI_CONTROLS,
      ...uiControls,
      ...(overrideControls || draftControls),
    };
    try {
      try {
        localStorage.setItem('pr_admin_config_lock_until', String(updatedAt + 25000));
      } catch {
        // ignore storage errors
      }
      setThemeId(targetTheme);
      setHomeLayout(draftHome);
      setAuthLayout(draftAuth);
      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeConfig: {
              themeId: targetTheme,
              homeLayout: draftHome,
              authLayout: draftAuth,
              forceGlobal: true,
              updatedAt,
            },
            uiControls: mergedControls,
          },
        })
      );
      lastSyncedSigRef.current = JSON.stringify({
        themeId: targetTheme,
        homeLayout: draftHome,
        authLayout: draftAuth,
        heroWelcomePortalEnabled: mergedControls.heroWelcomePortalEnabled === true,
        layoutOverridesEnabled: mergedControls.layoutOverridesEnabled,
        masterLayoutPack: mergedControls.masterLayoutPack,
        passengerHomeModeLayout: mergedControls.passengerHomeModeLayout,
        passengerHomeStyle: mergedControls.passengerHomeStyle || 'lite',
        enabledPassengerHomeStyles: mergedControls.enabledPassengerHomeStyles || ['classic', 'map_express', 'lite'],
        driverHomeStyle: mergedControls.driverHomeStyle || 'general',
        enabledDriverHomeStyles: mergedControls.enabledDriverHomeStyles || ['general', 'lite', 'pro_express'],
        fleetStepLayout: mergedControls.fleetStepLayout,
        timePickerLayout: mergedControls.timePickerLayout,
        calendarLayout: mergedControls.calendarLayout,
        tripTypeLayout: mergedControls.tripTypeLayout,
        driverSurfaceStyle: mergedControls.driverSurfaceStyle,
        profileHeaderStyle: mergedControls.profileHeaderStyle,
        servicePickDropEnabled: mergedControls.servicePickDropEnabled !== false,
        serviceRideSharingEnabled: mergedControls.serviceRideSharingEnabled !== false,
        serviceFuelSharingEnabled: mergedControls.serviceFuelSharingEnabled !== false,
        driverScheduleEnabled: mergedControls.driverScheduleEnabled !== false,
        updatedAt,
      });
      isDirtyRef.current = false;

      await onSaveGlobalLayout({
        themeId: targetTheme,
        homeLayout: draftHome,
        authLayout: draftAuth,
        forceGlobal: true,
        uiControls: mergedControls,
        updatedAt,
      });
      setJustSavedAt(updatedAt);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPreviewTarget = async (applyImmediately: boolean) => {
    if (!previewTarget) return;
    let nextTheme = draftTheme;
    let nextControls = { ...draftControls };
    if (previewTarget.kind === 'theme') {
      isDirtyRef.current = true;
      setJustSavedAt(null);
      setDraftTheme(previewTarget.id);
      nextTheme = previewTarget.id;
    } else if (previewTarget.kind === 'pack') {
      applyMasterPack(previewTarget.pack);
      nextControls = {
        ...draftControls,
        layoutOverridesEnabled: true,
        masterLayoutPack: previewTarget.pack.id,
        ...previewTarget.pack.preset,
      };
    } else if (previewTarget.kind === 'home_mode') {
      updateField('passengerHomeModeLayout', previewTarget.id);
      nextControls = { ...draftControls, passengerHomeModeLayout: previewTarget.id };
    } else if (previewTarget.kind === 'fleet_step') {
      updateField('fleetStepLayout', previewTarget.id);
      nextControls = { ...draftControls, fleetStepLayout: previewTarget.id };
    }
    setPreviewTarget(null);
    if (applyImmediately) {
      await handleSaveAndApply(nextTheme, nextControls);
    }
  };

  const overridesOn = draftControls.layoutOverridesEnabled !== false;

  return (
    <div className="space-y-6">
      {/* Top Executive Layout Header + Master ON/OFF + Instant Apply Bar */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-amber-50 border border-ds-gold/40 text-amber-800 text-xs font-bold uppercase tracking-wider mb-2">
              <LayoutGrid className="w-3.5 h-3.5 text-ds-gold-deep" />
              {tr(lang, 'Global Layout Control Folder', 'گلوبل لے آؤٹ کنٹرول فولڈر')}
            </div>
            <h1 className="font-display text-2xl font-bold text-ds-text">
              {tr(lang, 'App Layout & Screen Modes Studio', 'ایپ لے آؤٹ اور اسکرین موڈز اسٹوڈیو')}
            </h1>
            <p className="text-xs text-zinc-500 mt-1 max-w-2xl">
              {tr(
                lang,
                'Switch Passenger Home, Schedule Ride Cards, Timing Dial, Calendar, Trip Type & Front Page designs here. Changes stay locked permanently until you edit them again.',
                'یہاں سے پیسنجر ہوم، شیڈول رائیڈ کارڈز، ٹائمنگ، کیلنڈر، ٹرپ ٹائپ اور فرنٹ پیج کا ڈیزائن تبدیل کریں۔ سیو کرنے کے بعد سیٹنگ مستقل لاگو رہے گی۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {/* Master ON / OFF Switch */}
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-2xl border border-zinc-200 bg-zinc-50">
              <Power className={`w-4 h-4 ${overridesOn ? 'text-blue-600' : 'text-zinc-400'}`} />
              <span className="text-xs font-bold text-ds-text">
                {overridesOn
                  ? tr(lang, 'Layouts: ON', 'لے آؤٹس: آن')
                  : tr(lang, 'Layouts: OFF (Classic)', 'لے آؤٹس: آف (کلاسک)')}
              </span>
              <AdminSlidingToggle
                checked={overridesOn}
                disabled={saving}
                onLabel={tr(lang, 'ON', 'آن')}
                offLabel={tr(lang, 'OFF', 'آف')}
                onToggle={async () => {
                  const nextControls = { ...draftControls, layoutOverridesEnabled: !overridesOn };
                  setDraftControls(nextControls);
                  await handleSaveAndApply(undefined, nextControls);
                }}
              />
            </div>

            {/* Primary Save & Apply Globally Button */}
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndApply()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-ds-gold text-ds-text text-xs font-extrabold hover:bg-ds-gold-soft shadow-sm min-h-ds-touch disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {saving
                ? tr(lang, 'Saving & Locking...', 'محفوظ ہو رہا ہے...')
                : tr(lang, 'Save & Apply Globally', 'محفوظ کریں اور پوری ایپ پر لاگو کریں')}
            </button>
          </div>
        </div>

        {justSavedAt && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {tr(
                lang,
                'Saved & locked across all Passenger, Driver & Web screens. Auto-reset disabled.',
                'پوری ایپ پر محفوظ اور لاک کر دیا گیا ہے۔ اب یہ سیٹنگ خود بخود واپس نہیں بدلے گی۔'
              )}
            </span>
          </div>
        )}
      </div>

      {/* CORE SERVICES FEATURE TOGGLES CARD */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
            <Layers className="w-5 h-5 text-ds-gold-deep" />
            {tr(lang, 'Core Services Feature Toggles', 'بنیادی سروسز کے فیچر ٹاگلس (آن/آف)')}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {tr(
              lang,
              'Enable or temporarily disable core travel modes platform-wide. When turned off, the service is hidden from passenger booking and partner dispatch.',
              'پوری ایپ پر کسی بھی سروس کو عارضی طور پر بند یا آن کریں۔ بند کرنے پر وہ سروس پیسنجر اور ڈرائیور اسکرین سے چھپ جائے گی۔'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Pick & Drop */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Pick & Drop Service', 'پِک اینڈ ڈراپ سروس')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Monthly & Instant P&D', 'ماہانہ اور انسٹنٹ پِک اینڈ ڈراپ')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.servicePickDropEnabled !== false}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  servicePickDropEnabled: draftControls.servicePickDropEnabled === false,
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>

          {/* Ride Sharing */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Ride Sharing Service', 'رائیڈ شیئرنگ سروس')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Shared Commuter Pooling', 'اشتراکی سفر اور پولنگ')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.serviceRideSharingEnabled !== false}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  serviceRideSharingEnabled: draftControls.serviceRideSharingEnabled === false,
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>

          {/* Fuel Sharing */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Fuel Sharing Service', 'فیول شیئرنگ سروس')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Fuel Cost Split Travel', 'اخراجات کی تقسیم')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.serviceFuelSharingEnabled !== false}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  serviceFuelSharingEnabled: draftControls.serviceFuelSharingEnabled === false,
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>

          {/* Driver Route Schedule ON/OFF */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Driver Route Schedule', 'ڈرائیور روٹ شیڈول')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Publish Driver Daily Routes', 'ڈرائیور کا شیڈول روٹ پبلش')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.driverScheduleEnabled !== false}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  driverScheduleEnabled: draftControls.driverScheduleEnabled === false,
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>

          {/* Strict Driver KYC & Online Gate ON/OFF */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Strict Driver KYC & Online Lock', 'سخت ڈرائیور ویریفیکیشن')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Live Selfie + Docs Before Online', 'تصدیق کے بغیر آن لائن بند')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.strictDriverVerificationEnabled !== false}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  strictDriverVerificationEnabled: draftControls.strictDriverVerificationEnabled === false,
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>

          {/* Police Character Certificate ON/OFF */}
          <div className="rounded-2xl border border-zinc-200 p-4 flex items-center justify-between gap-3 bg-zinc-50/50">
            <div className="min-w-0">
              <p className="font-bold text-xs text-ds-text">
                {tr(lang, 'Police Character Certificate', 'پولیس کریکٹر سرٹیفیکیٹ')}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {tr(lang, 'Mandatory for Driver Online', 'ڈرائیور آن لائن کے لیے لازمی')}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.characterCertificateRequired === true}
              disabled={saving}
              onLabel={tr(lang, 'ON', 'آن')}
              offLabel={tr(lang, 'OFF', 'آف')}
              onToggle={async () => {
                const nextControls = {
                  ...draftControls,
                  characterCertificateRequired: !(draftControls.characterCertificateRequired === true),
                };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
            />
          </div>
        </div>
      </div>

      {/* PASSENGER HOME LAYOUT MODES (#1 CLASSIC / #2 EXPRESS MAP / #3 SIMPLE LITE) */}
      <div className="rounded-3xl border-2 border-ds-gold/45 bg-gradient-to-br from-amber-50/55 via-white to-white p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <LayoutTemplate className="w-5 h-5 text-ds-gold-deep" />
              {tr(
                lang,
                'Passenger Home Layout Mode (Global Default)',
                'پیسنجر ہوم لے آؤٹ موڈ (پوری ایپ کے لیے گلوبل کنٹرول)'
              )}
            </h2>
            <p className="text-xs text-zinc-600 mt-0.5">
              {tr(
                lang,
                'Choose the global Passenger Home layout across the entire app. Mode #1 Classic keeps the original design completely untouched. Passengers can also switch inside App Settings → App Layout.',
                'پوری ایپ کے لیے پیسنجر ہوم کا لے آؤٹ یہاں سے تبدیل کریں۔ موڈ #1 کلاسک اصل ڈیزائن کو بالکل محفوظ رکھتا ہے۔ یوزرز ایپ سیٹنگز → ایپ لے آؤٹ سے بھی بدل سکتے ہیں۔'
              )}
            </p>
          </div>
          <span className="px-3 py-1 rounded-xl bg-amber-100 border border-amber-300/70 text-amber-950 text-xs font-extrabold">
            {(() => {
              const currentStyle =
                PASSENGER_HOME_STYLES.find(
                  (s) => s.id === (draftControls.passengerHomeStyle || 'lite')
                ) || PASSENGER_HOME_STYLES[2];
              return tr(
                lang,
                `Active: ${currentStyle.nameEn}`,
                `فعال: ${currentStyle.nameUr}`
              );
            })()}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {PASSENGER_HOME_STYLES.map((style) => {
            const active = (draftControls.passengerHomeStyle || 'lite') === style.id;
            return (
              <div
                key={style.id}
                className={`rounded-2xl border-2 p-4 transition-all flex flex-col justify-between gap-3.5 ${
                  active
                    ? 'border-ds-gold bg-amber-50/80 ring-2 ring-ds-gold/25 shadow-sm'
                    : 'border-zinc-200 bg-white hover:border-ds-gold/55'
                }`}
              >
                <div
                  onClick={() => updateField('passengerHomeStyle', style.id)}
                  className="cursor-pointer space-y-3"
                >
                  {/* Visual Wireframe Preview */}
                  <div className="h-24 rounded-xl border border-zinc-200 bg-[#F8F5EE] p-2.5 flex flex-col justify-between overflow-hidden">
                    {style.id === 'classic' && (
                      <>
                        <div className="h-6 rounded-lg bg-gradient-to-r from-[#12151C] via-[#272215] to-[#D4A017]" />
                        <div className="grid grid-cols-4 gap-1.5">
                          <span className="h-4 rounded bg-zinc-300/80" />
                          <span className="h-4 rounded bg-zinc-300/80" />
                          <span className="h-4 rounded bg-zinc-300/80" />
                          <span className="h-4 rounded bg-zinc-300/80" />
                        </div>
                        <div className="h-4 rounded-full bg-gradient-to-r from-white via-emerald-500 to-[#E5B72B] border border-zinc-300" />
                      </>
                    )}
                    {style.id === 'map_express' && (
                      <>
                        <div className="h-3.5 rounded-full bg-white border border-zinc-300/90" />
                        <div className="flex-1 my-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 relative overflow-hidden">
                          <span className="absolute inset-x-3 top-1/2 h-[2px] bg-[#D4A017] -rotate-6" />
                          <span className="absolute left-4 top-2.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/30" />
                          <span className="absolute right-5 bottom-2.5 w-2 h-2 rounded-full bg-[#D4A017] ring-2 ring-[#D4A017]/30" />
                        </div>
                        <div className="h-4 rounded-full bg-gradient-to-r from-white via-emerald-500 to-[#E5B72B] border border-zinc-300" />
                      </>
                    )}
                    {style.id === 'lite' && (
                      <>
                        <div className="h-3 w-24 rounded bg-zinc-400/50" />
                        <div className="grid grid-cols-2 gap-1.5 flex-1 my-1.5">
                          <span className="rounded-lg bg-gradient-to-br from-[#F4C430] to-[#C89614]" />
                          <span className="rounded-lg bg-white border border-zinc-300" />
                          <span className="rounded-lg bg-white border border-zinc-300" />
                          <span className="rounded-lg bg-white border border-zinc-300" />
                        </div>
                        <div className="h-3 rounded-full bg-zinc-300/75" />
                      </>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-extrabold text-sm text-ds-text">
                        {tr(lang, style.nameEn, style.nameUr)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                        {tr(lang, style.badgeEn, style.badgeUr)}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-zinc-600 leading-snug">
                      {tr(lang, style.descEn, style.descUr)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const nextControls: UiControlsConfig = {
                        ...draftControls,
                        passengerHomeStyle: style.id,
                      };
                      setDraftControls(nextControls);
                      await handleSaveAndApply(undefined, nextControls);
                    }}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'bg-[#0D0D10] text-[#F5D061]'
                        : 'bg-ds-gold hover:bg-ds-gold-bright text-[#0D0D10]'
                    }`}
                  >
                    {active ? <Check className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>
                      {active
                        ? tr(lang, 'Active Globally · Re-Apply', 'پوری ایپ پر فعال · دوبارہ لاگو کریں')
                        : tr(lang, 'Apply Globally Now', 'پوری ایپ پر ابھی لاگو کریں')}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Classic Bottom Navigation Bar Glass Color Selector (Classic Glass / Blue Glass / Gold Glass) */}
        <div className="rounded-2xl border border-ds-gold/35 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold text-ds-text">
              {tr(lang, 'Classic Bottom Navigation Bar Color', 'کلاسک نیچے والی نیویگیشن بار کا رنگ')}
            </p>
            <p className="text-[11px] text-zinc-600 mt-0.5">
              {tr(
                lang,
                'Choose Classic Glass, Blue Glass, or Gold Glass for the full-width bottom bar in Classic mode.',
                'کلاسک موڈ میں فل چوڑائی گلاسی نیویگیشن بار کے لیے کلاسک گلاس، بلو گلاس یا گولڈ گلاس منتخب کریں۔'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const nextControls = { ...draftControls, classicNavBarTone: 'glass' as const };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-60 bg-white/80 backdrop-blur-md text-[#111318] ${
                (draftControls.classicNavBarTone || 'glass') === 'glass'
                  ? 'border-[#111318] ring-2 ring-[#D4A017]/50 shadow-sm'
                  : 'border-zinc-300 opacity-80 hover:opacity-100'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white border border-zinc-400" />
              <span>{tr(lang, 'Classic Glass', 'کلاسک گلاس')}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const nextControls = { ...draftControls, classicNavBarTone: 'blue' as const };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-60 bg-[#DBEAFE]/80 text-[#0C1E4A] ${
                draftControls.classicNavBarTone === 'blue'
                  ? 'border-[#2563EB] ring-2 ring-[#3B82F6]/45 shadow-sm'
                  : 'border-[#93C5FD]/60 opacity-80 hover:opacity-100'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6] border border-white/90" />
              <span>{tr(lang, 'Blue Glass', 'بلو گلاس')}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const nextControls = { ...draftControls, classicNavBarTone: 'gold' as const };
                setDraftControls(nextControls);
                await handleSaveAndApply(undefined, nextControls);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-60 bg-[#FEF3C7]/85 text-[#111318] ${
                draftControls.classicNavBarTone === 'gold'
                  ? 'border-[#B8860B] ring-2 ring-[#D4AF37]/55 shadow-sm'
                  : 'border-[#D4A017]/50 opacity-80 hover:opacity-100'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#D4A017] border border-[#FFF7DA]" />
              <span>{tr(lang, 'Gold Glass', 'گولڈ گلاس')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Driver Home Layout Mode (Global Default: #1 General Mode / #2 Pro Lite / #3 Pro Express) */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <Car className="w-5 h-5 text-ds-gold" />
              {tr(
                lang,
                'Driver Home Layout Mode (Global Default)',
                'ڈرائیور ہوم لے آؤٹ موڈ (گلوبل ڈیفالٹ)'
              )}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Switch the default Driver ride feed globally between #1 General Mode, #2 Pro Lite (ultra-clean 3-column cards), and #3 Pro Express (bottom-up Captain OS with live Rs/km telemetry). Drivers can also switch inside App Settings → App Layout.',
                'پوری ایپ کے ڈرائیورز کے لیے ڈیفالٹ ہوم موڈ منتخب کریں: #1 جنرل موڈ، #2 پرو لائٹ یا #3 پرو ایکسپریس (نیچے سے اوپر کھلنے والا کیپٹن سسٹم)۔ ڈرائیور خود بھی سیٹنگز سے بدل سکتے ہیں۔'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-ds-2xs font-bold">
            {(() => {
              const curr =
                DRIVER_HOME_STYLES.find((s) => s.id === (draftControls.driverHomeStyle || 'general')) ||
                DRIVER_HOME_STYLES[0];
              return tr(lang, `Selected: ${curr.nameEn}`, `منتخب: ${curr.nameUr}`);
            })()}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {DRIVER_HOME_STYLES.map((style) => {
            const enabledList = Array.isArray(draftControls.enabledDriverHomeStyles) && draftControls.enabledDriverHomeStyles.length > 0
              ? draftControls.enabledDriverHomeStyles
              : (['general', 'lite', 'pro_express'] as const);
            const isOn = enabledList.includes(style.id);
            const isLastOn = isOn && enabledList.length <= 1;
            const active = (draftControls.driverHomeStyle || 'general') === style.id;
            return (
              <div
                key={style.id}
                className={`rounded-2xl border-2 p-4 transition-all flex flex-col justify-between gap-3 ${
                  !isOn
                    ? 'border-zinc-200 bg-zinc-50/70 opacity-80'
                    : active
                    ? 'border-ds-gold bg-amber-50/75 ring-2 ring-ds-gold/25'
                    : 'border-zinc-200 bg-zinc-50/50 hover:border-zinc-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-zinc-200/70">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-amber-800">
                    {tr(lang, style.badgeEn, style.badgeUr)}
                  </span>
                  <AdminSlidingToggle
                    checked={isOn}
                    size="sm"
                    disabled={saving || isLastOn}
                    onLabel={tr(lang, 'ON', 'آن')}
                    offLabel={tr(lang, 'OFF', 'آف')}
                    onToggle={async () => {
                      if (isLastOn) return;
                      const nextEnabled = isOn
                        ? enabledList.filter((id) => id !== style.id)
                        : [...enabledList, style.id];
                      const nextDefault = nextEnabled.includes(draftControls.driverHomeStyle || 'general')
                        ? draftControls.driverHomeStyle || 'general'
                        : nextEnabled[0];
                      const nextControls: UiControlsConfig = {
                        ...draftControls,
                        enabledDriverHomeStyles: nextEnabled,
                        driverHomeStyle: nextDefault,
                      };
                      setDraftControls(nextControls);
                      await handleSaveAndApply(undefined, nextControls);
                    }}
                  />
                </div>

                <div
                  onClick={() => updateField('driverHomeStyle', style.id)}
                  className="cursor-pointer space-y-3"
                >
                  {/* Visual Mini Wireframe */}
                  <div
                    className={`h-24 rounded-xl border p-2.5 flex flex-col justify-between overflow-hidden ${
                      style.id === 'pro_express'
                        ? 'border-[#D4A017]/50 bg-[#0A0C12]'
                        : 'border-zinc-200 bg-[#F8F5EE]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="w-4 h-4 rounded-full bg-emerald-500" />
                      <span className="px-3 h-4 rounded-md bg-[#12141B] border border-[#D4A017]" />
                      <span className="w-4 h-4 rounded-full bg-[#12141B] border border-[#D4A017]" />
                    </div>
                    {style.id === 'general' ? (
                      <div className="flex-1 my-1.5 rounded-lg border border-zinc-300 overflow-hidden flex">
                        <div className="flex-1 bg-white p-1.5 flex flex-col justify-center gap-1">
                          <span className="h-1.5 w-2/3 rounded bg-zinc-300" />
                          <span className="h-1.5 w-1/2 rounded bg-emerald-500/40" />
                        </div>
                        <div className="w-14 bg-[#12141B] p-1.5 flex flex-col items-center justify-center gap-1">
                          <span className="h-1.5 w-8 rounded bg-[#F4C430]/80" />
                          <span className="h-3 w-10 rounded bg-[#F4C430]" />
                        </div>
                      </div>
                    ) : style.id === 'pro_express' ? (
                      <div className="flex-1 my-1.5 rounded-lg border border-[#F4C430]/40 bg-[#141720] p-1.5 flex items-center justify-between gap-2">
                        <div className="flex-1 flex flex-col gap-1">
                          <span className="h-1.5 w-3/4 rounded bg-[#F4C430]/85" />
                          <span className="h-1.5 w-1/2 rounded bg-emerald-400/70" />
                        </div>
                        <div className="px-2 py-1 rounded-md bg-[#F4C430] text-[8px] font-black text-[#0B0C10]">
                          PRO
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 my-1.5 rounded-lg border border-zinc-300 bg-white p-1.5 grid grid-cols-3 gap-1.5">
                        <div className="flex flex-col justify-center gap-1">
                          <span className="h-1.5 w-full rounded bg-emerald-500/45" />
                          <span className="h-1.5 w-3/4 rounded bg-zinc-300" />
                        </div>
                        <div className="flex flex-col justify-center gap-1">
                          <span className="h-2 w-full rounded bg-zinc-200" />
                          <span className="h-2 w-2/3 rounded bg-zinc-800" />
                        </div>
                        <div className="rounded-md bg-[#FAF6EC] border border-[#E5D3A6] flex items-center justify-center">
                          <span className="h-3 w-8 rounded bg-[#0D0D10]" />
                        </div>
                      </div>
                    )}
                    <div
                      className={`h-2.5 rounded-full border ${
                        style.id === 'pro_express'
                          ? 'bg-[#171B26] border-[#F4C430]/60'
                          : 'bg-white border-[#D4A017]/50'
                      }`}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-extrabold text-sm text-ds-text">
                        {tr(lang, style.nameEn, style.nameUr)}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${isOn ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-800'}`}>
                        {isOn ? tr(lang, 'Visible', 'ظاہر') : tr(lang, 'Hidden', 'بند')}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-zinc-600 leading-snug">
                      {tr(lang, style.descEn, style.descUr)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const nextEnabled = enabledList.includes(style.id)
                        ? [...enabledList]
                        : [...enabledList, style.id];
                      const nextControls: UiControlsConfig = {
                        ...draftControls,
                        enabledDriverHomeStyles: nextEnabled,
                        driverHomeStyle: style.id,
                      };
                      setDraftControls(nextControls);
                      await handleSaveAndApply(undefined, nextControls);
                    }}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'bg-[#0D0D10] text-[#F5D061]'
                        : 'bg-ds-gold hover:bg-ds-gold-bright text-[#0D0D10]'
                    }`}
                  >
                    {active ? <Check className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>
                      {active
                        ? tr(lang, 'Active Globally · Re-Apply', 'پوری ایپ پر فعال · دوبارہ لاگو کریں')
                        : isOn
                        ? tr(lang, 'Apply Globally Now', 'پوری ایپ پر ابھی لاگو کریں')
                        : tr(lang, 'Turn ON & Apply Now', 'آن کر کے ابھی لاگو کریں')}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 0. Global App Visual Themes (3 Core + 3 Colors) with Live Preview Before Confirm */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <Palette className="w-5 h-5 text-ds-gold" />
              {tr(
                lang,
                '0. Global App Themes (Light, Golden, Dark + 3 Colors)',
                '0. گلوبل ایپ تھیمز (لائٹ، گولڈن، ڈارک + 3 کلرز)'
              )}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Every theme applies smoothly across Passenger, Driver & Admin screens. Tap Preview to inspect before confirming.',
                'ہر تھیم پیسنجر، ڈرائیور اور ایڈمن پوری ایپ پر محفوظ طریقے سے لاگو ہوتی ہے۔ کنفرم کرنے سے پہلے ویو دیکھیں۔'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-ds-2xs font-bold">
            {tr(lang, `Selected: ${draftTheme}`, `منتخب: ${draftTheme}`)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {USER_VISIBLE_THEMES.map((theme, idx) => {
            const active = draftTheme === theme.id;
            return (
              <div
                key={theme.id}
                className={`rounded-2xl border p-3.5 transition-all flex flex-col justify-between gap-3 ${
                  active
                    ? 'border-ds-gold bg-amber-50/75 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 bg-zinc-50/50 hover:border-zinc-400'
                }`}
              >
                <div
                  onClick={() => {
                    isDirtyRef.current = true;
                    setJustSavedAt(null);
                    setDraftTheme(theme.id);
                  }}
                  className="cursor-pointer space-y-2"
                >
                  {/* Mini Theme Swatch Bar */}
                  <div
                    className="h-14 rounded-xl border p-2 flex items-center justify-between"
                    style={{
                      backgroundColor: theme.bgHex,
                      borderColor: theme.accentHex,
                      color: theme.textHex,
                    }}
                  >
                    <div className="space-y-1">
                      <span
                        className="inline-block px-1.5 py-0.5 rounded text-[9px] font-black"
                        style={{ backgroundColor: theme.accentHex, color: theme.id === 'emerald-noir' ? '#ffffff' : '#09090C' }}
                      >
                        #{idx + 1}
                      </span>
                      <div className="text-[10px] font-extrabold leading-none">PRO RIDER</div>
                    </div>
                    <div
                      className="px-2 py-1 rounded-lg text-[9px] font-bold border"
                      style={{
                        backgroundColor: theme.surfaceHex,
                        borderColor: theme.accentHex,
                        color: theme.textHex,
                      }}
                    >
                      Rs 730
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-extrabold text-ds-text">
                      {lang === 'ur' ? theme.nameUr : theme.nameEn}
                    </span>
                    {active && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-2xs text-zinc-600 leading-snug">
                    {lang === 'ur' ? theme.descUr : theme.descEn}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-200/70">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewTarget({
                        kind: 'theme',
                        id: theme.id,
                        titleEn: theme.nameEn,
                        titleUr: theme.nameUr,
                        descEn: theme.descEn,
                        descUr: theme.descUr,
                      })
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-[11px] font-bold hover:border-ds-gold transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-ds-gold-deep" />
                    <span>{tr(lang, 'Preview', 'ویو دیکھیں')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      isDirtyRef.current = true;
                      setJustSavedAt(null);
                      setDraftTheme(theme.id);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-colors ${
                      active
                        ? 'bg-ds-gold text-ds-ink'
                        : 'bg-zinc-900 text-white hover:bg-zinc-800'
                    }`}
                  >
                    {active ? tr(lang, 'Active', 'منتخب') : tr(lang, 'Select', 'چنیں')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 1. Master Layout Packs (1-Click Full Mode Presets) */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <Sparkles className="w-5 h-5 text-ds-gold" />
              {tr(lang, '1. Complete App Mode Packs (#1–#4 · 1-Click Preset)', '1. مکمل ایپ موڈ پیکس (#1 تا #4 · ایک کلک تبدیلی)')}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Apply a cohesive layout mode across Home, Fleet Step, Timing & Modals, or preview before confirming.',
                'ایک کلک میں پوری ایپ کا موڈ بدلیں یا کنفرم کرنے سے پہلے ویو دیکھیں۔'
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MASTER_LAYOUT_PACKS.map((pack) => {
            const active = draftControls.masterLayoutPack === pack.id && overridesOn;
            return (
              <div
                key={pack.id}
                className={`rounded-2xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                  active
                    ? 'border-ds-gold bg-amber-50/70 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-400'
                }`}
              >
                <div onClick={() => applyMasterPack(pack)} className="cursor-pointer space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-ds-obsidian text-ds-gold-bright text-ds-2xs font-bold">
                      {lang === 'ur' ? pack.badgeUr : pack.badgeEn}
                    </span>
                    {active && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <div className="text-sm font-bold text-ds-text">
                    {lang === 'ur' ? pack.titleUr : pack.titleEn}
                  </div>
                  <p className="text-ds-micro text-zinc-600 leading-snug">
                    {lang === 'ur' ? pack.descUr : pack.descEn}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 pt-2 border-t border-zinc-200/70">
                  <button
                    type="button"
                    onClick={() => setPreviewTarget({ kind: 'pack', pack })}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-[11px] font-bold hover:border-ds-gold"
                  >
                    <Eye className="w-3.5 h-3.5 text-ds-gold-deep" />
                    <span>{tr(lang, 'Preview', 'ویو دیکھیں')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMasterPack(pack)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${
                      active ? 'bg-ds-gold text-ds-ink' : 'bg-zinc-900 text-white'
                    }`}
                  >
                    {active ? tr(lang, 'Selected', 'منتخب') : tr(lang, 'Select', 'چنیں')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Timing Modal Folder (Pickup / Return Clock Style) */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <Clock className="w-5 h-5 text-ds-gold" />
              {tr(lang, '2. Schedule Timing Modal Layout', '2. شیڈول ٹائمنگ پاپ اپ لے آؤٹ')}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Controls the Pickup & Return time picker popup inside Schedule Ride.',
                'شیڈول رائیڈ میں پک اپ اور ریٹرن ٹائم منتخب کرنے والا پاپ اپ۔'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-ds-2xs font-bold">
            {tr(lang, `Active: ${draftControls.timePickerLayout || 'auto_voice'}`, `فعال: ${draftControls.timePickerLayout || 'auto_voice'}`)}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {(
            [
              {
                id: 'auto_voice' as TimePickerLayoutId,
                titleEn: 'Style 2 • Auto & Voice (Default)',
                titleUr: 'اسٹائل 2 • آٹو اور وائس (ڈیفالٹ)',
                descEn: 'Same as Yesterday 1-tap repeat + Voice Speak Time mic button + Custom.',
                descUr: 'گزشتہ کل جیسا ٹائم بٹن + آواز سے ٹائم بولنے والا مائیک بٹن۔',
                preview: (
                  <div className="h-24 rounded-xl bg-[#09090C] border border-amber-500/60 p-2.5 flex flex-col justify-between text-white">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] font-bold text-white">Select Time</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#F4C430] text-[8px] font-bold text-zinc-950">
                        Active Default
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 items-center">
                      <div className="rounded-lg bg-[#F4C430] p-1.5 text-[8px] font-extrabold text-zinc-950 text-center">
                        Use Same Time
                      </div>
                      <div className="rounded-lg bg-white/10 border border-amber-400/50 p-1.5 flex items-center justify-center gap-1 text-[8px] font-bold text-white">
                        <Mic className="w-3 h-3 text-[#F4C430]" />
                        Speak Time
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                id: 'dual_scroll' as TimePickerLayoutId,
                titleEn: 'Dual Column Scroll (AM / PM)',
                titleUr: 'ڈوئل کالم اسکرول (AM / PM)',
                descEn: 'Dark gold dual scroll list with Pickup AM & Return PM columns + Custom link.',
                descUr: 'ڈارک گولڈ اسکرول لسٹ (پک اپ AM اور واپسی PM کالمز) + کسٹم بٹن۔',
                preview: (
                  <div className="h-24 rounded-xl bg-[#0A0A0D] border border-amber-500/40 p-2.5 flex flex-col justify-between text-white">
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="h-4 rounded bg-[#F4C430] text-[#09090C] text-[9px] font-bold flex items-center justify-center">
                        Pickup 8:30 AM
                      </div>
                      <div className="h-4 rounded border border-white/50 text-[9px] font-semibold flex items-center justify-center">
                        Return 5:30 PM
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 flex-1 mt-1.5">
                      <div className="rounded bg-white/10 border border-[#F4C430] flex items-center justify-center text-[9px] font-bold">
                        8:30 AM
                      </div>
                      <div className="rounded bg-white/10 border border-[#F4C430] flex items-center justify-center text-[9px] font-bold">
                        5:30 PM
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                id: 'classic' as TimePickerLayoutId,
                titleEn: 'Classic Analog Watch Dial',
                titleUr: 'کلاسک اینالاگ گھڑی ڈائل',
                descEn: 'Traditional interactive circular clock hand picker.',
                descUr: 'روایتی گول گھڑی والا ٹائم سلیکٹر۔',
                preview: (
                  <div className="h-24 rounded-xl bg-zinc-100 border border-zinc-300 p-2.5 flex items-center justify-center gap-3">
                    <div className="w-14 h-14 rounded-full border-2 border-zinc-800 bg-white flex items-center justify-center text-[10px] font-bold text-zinc-800">
                      12:00
                    </div>
                    <div className="text-[9px] font-semibold text-zinc-600">Dial Face</div>
                  </div>
                ),
              },
            ] as const
          ).map((item) => {
            const selected = draftControls.timePickerLayout === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => updateField('timePickerLayout', item.id)}
                className={`text-start rounded-2xl border p-3.5 space-y-2.5 transition-all ${
                  selected
                    ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 bg-white hover:border-zinc-400'
                }`}
              >
                {item.preview}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ds-text">
                    {lang === 'ur' ? item.titleUr : item.titleEn}
                  </span>
                  {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                </div>
                <p className="text-ds-micro text-zinc-500 leading-snug">
                  {lang === 'ur' ? item.descUr : item.descEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Calendar & Trip Type Modals Folder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-3.5">
          <h2 className="font-display text-base font-bold flex items-center gap-2 text-ds-text">
            <Calendar className="w-4 h-4 text-ds-gold" />
            {tr(lang, '3A. Schedule Calendar Modal Style', '3A. شیڈول کیلنڈر پاپ اپ اسٹائل')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  id: 'dark_gold_grid' as CalendarLayoutId,
                  titleEn: 'Dark Gold Grid (Default)',
                  titleUr: 'ڈارک گولڈ گرڈ (ڈیفالٹ)',
                  descEn: 'Black sheet with Today / Tomorrow / Next Mon cards & glowing gold grid.',
                  descUr: 'سیاہ اور سنہری بارڈر والا کیلنڈر اور 3 فوری کارڈز۔',
                  darkCard: true,
                },
                {
                  id: 'classic' as CalendarLayoutId,
                  titleEn: 'Classic Clean Sheet',
                  titleUr: 'کلاسک صاف شیٹ',
                  descEn: 'Original light bordered date grid.',
                  descUr: 'سادہ سفید کیلنڈر شیٹ۔',
                  darkCard: false,
                },
              ] as const
            ).map((opt) => {
              const selected = draftControls.calendarLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('calendarLayout', opt.id)}
                  className={`text-start rounded-2xl border p-3.5 space-y-2 transition-all ${
                    selected
                      ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                      : 'border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div
                    className={`h-14 rounded-xl p-2 flex flex-col justify-between border ${
                      opt.darkCard
                        ? 'bg-[#09090C] border-amber-500/60 text-white'
                        : 'bg-zinc-50 border-zinc-300 text-zinc-800'
                    }`}
                  >
                    <div className="grid grid-cols-3 gap-1">
                      <span className="h-3 rounded border border-amber-400/60 text-[7px] flex items-center justify-center">
                        Today
                      </span>
                      <span className="h-3 rounded border border-amber-400/60 text-[7px] flex items-center justify-center">
                        Tmrw
                      </span>
                      <span className="h-3 rounded bg-[#F4C430] text-[#09090C] text-[7px] font-bold flex items-center justify-center">
                        Mon
                      </span>
                    </div>
                    <div className="h-3 rounded bg-amber-400/20 border border-amber-400/40" />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-ds-text">
                      {lang === 'ur' ? opt.titleUr : opt.titleEn}
                    </span>
                    {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? opt.descUr : opt.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-3.5">
          <h2 className="font-display text-base font-bold flex items-center gap-2 text-ds-text">
            <Layers className="w-4 h-4 text-ds-gold" />
            {tr(lang, '3B. Trip Type Popup Style (1-Way / 2-Way)', '3B. ٹرپ ٹائپ پاپ اپ اسٹائل')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  id: 'dark_gold_glow' as TripTypeLayoutId,
                  titleEn: 'Obsidian Gold Glow (Default)',
                  titleUr: 'اوبسیڈین گولڈ گلو (ڈیفالٹ)',
                  descEn: 'Dark glowing yellow-bordered 2-Way Return & 1-Way modal.',
                  descUr: 'چمکتے سنہری بارڈر والا 2-Way اور 1-Way پاپ اپ۔',
                  darkCard: true,
                },
                {
                  id: 'classic' as TripTypeLayoutId,
                  titleEn: 'Classic White Dialog',
                  titleUr: 'کلاسک سفید ڈائیلاگ',
                  descEn: 'Original light two-option selector dialog.',
                  descUr: 'سادہ سفید دو آپشن والا کارڈ۔',
                  darkCard: false,
                },
              ] as const
            ).map((opt) => {
              const selected = draftControls.tripTypeLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('tripTypeLayout', opt.id)}
                  className={`text-start rounded-2xl border p-3.5 space-y-2 transition-all ${
                    selected
                      ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                      : 'border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div
                    className={`h-14 rounded-xl p-2 flex flex-col justify-between border ${
                      opt.darkCard
                        ? 'bg-[#12141A] border-amber-400 text-white'
                        : 'bg-zinc-50 border-zinc-300 text-zinc-800'
                    }`}
                  >
                    <div className="h-4 rounded border border-[#F4C430] bg-amber-400/15 px-1.5 text-[7px] font-bold flex items-center">
                      2-Way (Return Trip)
                    </div>
                    <div className="h-3.5 rounded border border-zinc-500/40 px-1.5 text-[7px] flex items-center opacity-75">
                      1-Way Trip
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-ds-text">
                      {lang === 'ur' ? opt.titleUr : opt.titleEn}
                    </span>
                    {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? opt.descUr : opt.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Passenger Home Map Screen Modes */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
            <Navigation className="w-5 h-5 text-ds-gold" />
            {tr(lang, '4. Passenger Home Map Mode Layout', '4. پیسنجر ہوم میپ اسکرین موڈ')}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {tr(
              lang,
              'All modes keep full-bleed map, floating Pin/GPS controls, inline -/+ fare adjusters, and instant Confirm.',
              'تمام موڈز میں پورا میپ، سائیڈ کنٹرولز، -/+ کرایہ ایڈجسٹر اور براہِ راست کنفرم بٹن محفوظ رہتے ہیں۔'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {(
            [
              {
                id: 'curved_podium' as PassengerHomeModeLayoutId,
                titleEn: '#1 3D Curved Podium Lineup (Active)',
                titleUr: '#1 تھری ڈی کروڈ پوڈیم لائن اپ (فعال)',
                descEn: '5 stepped cars with elevated center Hero, floating car, golden arc, and live map untouched.',
                descUr: '5 گاڑیوں کا تھری ڈی خم دار پوڈیم، ابھرا ہوا مرکزی کارڈ اور اصل لائیو میپ۔',
                preview: (
                  <div className="h-24 rounded-xl bg-[#FAF4E4] border border-amber-300 p-2 flex flex-col justify-between">
                    <div className="flex items-end justify-center gap-1 pt-2">
                      <span className="w-6 h-5 rounded bg-white/80 border border-zinc-200" />
                      <span className="w-7 h-7 rounded bg-white/90 border border-zinc-200" />
                      <span className="w-12 h-10 rounded-lg bg-white border-2 border-[#F4C430] flex items-center justify-center text-[7px] font-bold">
                        Hero
                      </span>
                      <span className="w-7 h-7 rounded bg-white/90 border border-zinc-200" />
                      <span className="w-6 h-5 rounded bg-white/80 border border-zinc-200" />
                    </div>
                    <div className="h-4 rounded-full bg-[#F4C430] text-[8px] font-extrabold text-zinc-950 flex items-center justify-center">
                      Confirm & View Fare
                    </div>
                  </div>
                ),
              },
              {
                id: 'classic' as PassengerHomeModeLayoutId,
                titleEn: '#2 Classic Full Map & Sheet',
                titleUr: '#2 کلاسک فل میپ اور شیٹ',
                descEn: 'Original full-bleed map with floating side Pin/GPS/AI buttons & horizontal vehicle strip.',
                descUr: 'پرانا کلاسک فل میپ، فلوٹنگ سائیڈ بٹن اور براہِ راست کرایہ کنفرم کارڈ۔',
                preview: (
                  <div className="h-24 rounded-xl bg-emerald-50 border border-zinc-300 p-2 flex flex-col justify-between">
                    <div className="flex justify-between items-center">
                      <span className="px-2 py-0.5 rounded-full bg-white text-[8px] font-bold border border-zinc-200">
                        Where to?
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300 text-[7px] font-bold">
                        GPS
                      </span>
                    </div>
                    <div className="rounded-lg bg-white border border-zinc-200 p-1.5 flex items-center justify-between text-[8px] font-bold">
                      <span>Economy · Comfort · Sedan</span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-white">Go</span>
                    </div>
                  </div>
                ),
              },
              {
                id: 'center_hero_steps' as PassengerHomeModeLayoutId,
                titleEn: '#3 Center Hero + 3-Step Strip',
                titleUr: '#3 سینٹر ہیرو کارڈ + 3 اسٹیپ بار',
                descEn: 'Overlapping white center Hero vehicle card with -/+, Step 1-2-3 progress strip & Next Car swipe.',
                descUr: 'مرکزی سفید ہیرو گاڑی کارڈ (-/+ بٹن)، 3 اسٹیپس اور اگلی گاڑی سوائپ۔',
                preview: (
                  <div className="h-24 rounded-xl bg-amber-50/70 border border-amber-300 p-2 flex flex-col justify-between">
                    <div className="mx-auto w-28 rounded-lg bg-white border border-zinc-200 shadow-xs p-1 text-center text-[8px] font-bold">
                      Economy · -/+ · Selected
                    </div>
                    <div className="text-[7px] text-center font-semibold text-zinc-600">
                      Step 1 Map · Step 2 Swipe · Step 3 Confirm
                    </div>
                    <div className="h-4 rounded bg-[#F4C430] text-[8px] font-extrabold text-zinc-950 flex items-center justify-center">
                      Confirm Ride
                    </div>
                  </div>
                ),
              },
            ] as const
          ).map((mode) => {
            const selected = draftControls.passengerHomeModeLayout === mode.id;
            return (
              <div
                key={mode.id}
                className={`rounded-2xl border p-3.5 space-y-2.5 transition-all flex flex-col justify-between ${
                  selected
                    ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 bg-white hover:border-zinc-400'
                }`}
              >
                <div onClick={() => updateField('passengerHomeModeLayout', mode.id)} className="cursor-pointer space-y-2">
                  {mode.preview}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ds-text">
                      {lang === 'ur' ? mode.titleUr : mode.titleEn}
                    </span>
                    {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? mode.descUr : mode.descEn}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 pt-2 border-t border-zinc-200/70">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewTarget({
                        kind: 'home_mode',
                        id: mode.id,
                        titleEn: mode.titleEn,
                        titleUr: mode.titleUr,
                        descEn: mode.descEn,
                        descUr: mode.descUr,
                      })
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-[11px] font-bold hover:border-ds-gold"
                  >
                    <Eye className="w-3.5 h-3.5 text-ds-gold-deep" />
                    <span>{tr(lang, 'Preview', 'ویو دیکھیں')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField('passengerHomeModeLayout', mode.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${
                      selected ? 'bg-ds-gold text-ds-ink' : 'bg-zinc-900 text-white'
                    }`}
                  >
                    {selected ? tr(lang, 'Active', 'فعال') : tr(lang, 'Select', 'چنیں')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Schedule Ride Last Step (Choose Fleet Vehicle Card Layouts) */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
            <Car className="w-5 h-5 text-ds-gold" />
            {tr(lang, '5. Schedule Ride Fleet Step Layout (Step 2 of 2 Card)', '5. شیڈول رائیڈ آخری گاڑی کارڈ لے آؤٹ')}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {tr(
              lang,
              'Choose how vehicle cards appear after pickup, drop-off, date, time & seats. Every layout includes inline -/+ fare & direct Confirm.',
              'پک اپ، ڈراپ آف اور ٹائم کے بعد گاڑی منتخب کرنے والے آخری صفحے کا ڈیزائن منتخب کریں۔'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              {
                id: 'studio_lineup' as FleetStepLayoutId,
                titleEn: '#1 5-Car 3D Curved Podium (Active)',
                titleUr: '#1 5 کار تھری ڈی کروڈ پوڈیم (فعال)',
                descEn: '5 stepped cars on a golden arc with floating center car, inline -/+ fare & swipe.',
                descUr: 'سنہری آرک پر 5 گاڑیاں، ابھرا ہوا مرکزی کارڈ، -/+ کرایہ اور سوائپ۔',
                tag: '#1 Active',
              },
              {
                id: 'classic' as FleetStepLayoutId,
                titleEn: '#2 Classic Cards List',
                titleUr: '#2 کلاسک کارڈز لسٹ',
                descEn: 'Original full list of fleet cards with -/+ fare & instant Confirm.',
                descUr: 'پرانی کلاسک گاڑی کارڈز کی فہرست اور براہِ راست کنفرم۔',
                tag: '#2 Classic',
              },
              {
                id: 'carousel_arc' as FleetStepLayoutId,
                titleEn: '#3 3D Orbital Arc Carousel',
                titleUr: '#3 تھری ڈی آربیٹل آرک کیروسل',
                descEn: 'Dotted orbital ring around 3 overlapping cards with elevated gold center hero.',
                descUr: 'گول مدار والی لائن کے ساتھ مرکز میں سنہری بارڈر والا ہیرو کارڈ۔',
                tag: '#3 Orbital',
              },
              {
                id: 'hero_grid_4' as FleetStepLayoutId,
                titleEn: '#4 Top Hero + 4-Car Grid',
                titleUr: '#4 اوپر ہیرو + 4 کار گرڈ',
                descEn: 'Large featured top vehicle card with 4 compact square mini-cards underneath.',
                descUr: 'اوپر بڑا ہیرو کارڈ اور نیچے 4 چوکور منی کارڈز۔',
                tag: '#4 Grid 4',
              },
            ] as const
          ).map((item) => {
            const selected = draftControls.fleetStepLayout === item.id;
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-3.5 space-y-2.5 transition-all flex flex-col justify-between ${
                  selected
                    ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-400'
                }`}
              >
                <div onClick={() => updateField('fleetStepLayout', item.id)} className="cursor-pointer space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-zinc-900 text-amber-300 text-[9px] font-bold">
                      {item.tag}
                    </span>
                    {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                  </div>
                  <div className="text-xs font-bold text-ds-text">
                    {lang === 'ur' ? item.titleUr : item.titleEn}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? item.descUr : item.descEn}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 pt-2 border-t border-zinc-200/70">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewTarget({
                        kind: 'fleet_step',
                        id: item.id,
                        titleEn: item.titleEn,
                        titleUr: item.titleUr,
                        descEn: item.descEn,
                        descUr: item.descUr,
                      })
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-[11px] font-bold hover:border-ds-gold"
                  >
                    <Eye className="w-3.5 h-3.5 text-ds-gold-deep" />
                    <span>{tr(lang, 'Preview', 'ویو دیکھیں')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField('fleetStepLayout', item.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${
                      selected ? 'bg-ds-gold text-ds-ink' : 'bg-zinc-900 text-white'
                    }`}
                  >
                    {selected ? tr(lang, 'Active', 'فعال') : tr(lang, 'Select', 'چنیں')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6. Front Entrance Page & Driver Surface Style */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2 text-ds-text">
                <LayoutTemplate className="w-4 h-4 text-ds-gold" />
                {tr(lang, '6A. Front Entrance & Legacy Hero Portal', '6A. فرنٹ ہوم پیج اور ویلکم ہیرو پورٹل')}
              </h2>
              <p className="text-ds-2xs text-zinc-500 mt-0.5">
                {tr(
                  lang,
                  'Default is OFF (5-Card Auto-Carousel + Pill Sign-In). Turn ON anytime to restore the Mercedes / Faisal Mosque Welcome Hero page.',
                  'ڈیفالٹ OFF ہے (نیا آٹو کیروسل سائن اِن مین پیج رہے گا)۔ پرانا ویلکم ہیرو پیج واپس لانے کے لیے آن کریں۔'
                )}
              </p>
            </div>
            <AdminSlidingToggle
              checked={draftControls.heroWelcomePortalEnabled === true && draftHome !== 'onboarding'}
              disabled={saving}
              onLabel={tr(lang, 'Welcome Hero: ON', 'ویلکم ہیرو: آن')}
              offLabel={tr(lang, 'Welcome Hero: OFF', 'ویلکم ہیرو: آف')}
              onToggle={async () => {
                const currentlyOn = draftControls.heroWelcomePortalEnabled === true && draftHome !== 'onboarding';
                isDirtyRef.current = true;
                setJustSavedAt(null);
                const nextHome: HomeLayoutId = currentlyOn
                  ? 'onboarding'
                  : draftHome === 'onboarding'
                  ? 'sovereign'
                  : draftHome;
                const nextControls = {
                  ...draftControls,
                  heroWelcomePortalEnabled: !currentlyOn,
                };
                setDraftHome(nextHome);
                setDraftControls(nextControls);
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {HOME_LAYOUTS.map((hl) => {
              const effectiveSelected =
                hl.id === 'onboarding'
                  ? draftControls.heroWelcomePortalEnabled !== true || draftHome === 'onboarding'
                  : draftControls.heroWelcomePortalEnabled === true && draftHome === hl.id;
              return (
                <button
                  key={hl.id}
                  type="button"
                  onClick={() => {
                    isDirtyRef.current = true;
                    setJustSavedAt(null);
                    setDraftHome(hl.id);
                    setDraftControls((prev) => ({
                      ...prev,
                      heroWelcomePortalEnabled: hl.id !== 'onboarding',
                    }));
                  }}
                  className={`text-start rounded-2xl border p-3 transition-all ${
                    effectiveSelected
                      ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                      : 'border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-ds-text">
                      {lang === 'ur' ? hl.nameUr : hl.nameEn}
                    </span>
                    {effectiveSelected && <Check className="w-3.5 h-3.5 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-2xs text-zinc-500 mt-1 leading-snug">
                    {lang === 'ur' ? hl.descUr : hl.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-3.5">
          <h2 className="font-display text-base font-bold flex items-center gap-2 text-ds-text">
            <Car className="w-4 h-4 text-ds-gold" />
            {tr(lang, '6B. Driver Portal Surface Accent', '6B. ڈرائیور پورٹل سرفیس اسٹائل')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'default' as DriverSurfaceStyleId,
                  titleEn: 'Classic Pro',
                  titleUr: 'کلاسک پرو',
                  descEn: 'Original driver surface.',
                  descUr: 'اصل ڈرائیور اسٹائل۔',
                },
                {
                  id: 'obsidian_gold' as DriverSurfaceStyleId,
                  titleEn: 'Obsidian Gold Trim',
                  titleUr: 'اوبسیڈین گولڈ ٹرم',
                  descEn: 'Gold top accent bar & dark gold highlights.',
                  descUr: 'اوپر سنہری بار اور گولڈ ہائی لائٹس۔',
                },
                {
                  id: 'studio_clean' as DriverSurfaceStyleId,
                  titleEn: 'Studio Clean',
                  titleUr: 'اسٹوڈیو کلین',
                  descEn: 'Crisp high-contrast warm cards.',
                  descUr: 'صاف ستھرے ہائی کنٹراسٹ کارڈز۔',
                },
              ] as const
            ).map((opt) => {
              const selected = draftControls.driverSurfaceStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('driverSurfaceStyle', opt.id)}
                  className={`text-start rounded-2xl border p-3 transition-all ${
                    selected
                      ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                      : 'border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-ds-text">
                      {lang === 'ur' ? opt.titleUr : opt.titleEn}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-amber-700 shrink-0" />}
                  </div>
                  <p className="text-ds-2xs text-zinc-500 mt-1 leading-snug">
                    {lang === 'ur' ? opt.descUr : opt.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 6C. Profile Header Banner & Theme-Reactive Action Buttons */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <ShieldCheck className="w-5 h-5 text-ds-gold" />
              {tr(lang, '6C. Profile Header & Theme-Reactive Buttons', '6C. پروفائل ہیڈر اور تھیم بٹن اسٹائل')}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Keeps the unified Profile body while making only the top identity header distinct and syncing all action buttons across all 5 App Themes.',
                'پروفائل کا متحد باکس برقرار رکھتے ہوئے صرف اوپر والے پروفائل ہیڈر کو نمایاں بناتا ہے اور تمام بٹنوں کو 5 تھیمز کے مطابق ہم آہنگ کرتا ہے۔'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-ds-2xs font-bold shrink-0">
            {draftControls.profileHeaderStyle === 'classic'
              ? tr(lang, 'Classic', 'کلاسک')
              : tr(lang, 'Midnight Banner', 'مڈنائٹ ہیڈر')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              {
                id: 'midnight_banner' as const,
                titleEn: 'Distinct Midnight Header + Theme Buttons (Default)',
                titleUr: 'نمایاں مڈنائٹ پروفائل ہیڈر + تھیم بٹن (ڈیفالٹ)',
                descEn: 'Rich top identity banner with verified badges, unified list container below, and bevel theme-synced Login/Logout/Switch buttons.',
                descUr: 'اوپر الگ نمایاں مڈنائٹ پروفائل ہیڈر، نیچے متحد فہرست اور تھیم کے مطابق لاگ آؤٹ / سوئچ بٹن۔',
              },
              {
                id: 'classic' as const,
                titleEn: 'Minimal Matching Header',
                titleUr: 'سادہ ہم آہنگ ہیڈر',
                descEn: 'Subtle top profile header blending with the unified card background while keeping theme-synced action buttons.',
                descUr: 'کارڈ کے ساتھ ہم آہنگ سادہ اوپر والا پروفائل ہیڈر۔',
              },
            ] as const
          ).map((opt) => {
            const selected = (draftControls.profileHeaderStyle || 'midnight_banner') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateField('profileHeaderStyle', opt.id)}
                className={`text-start rounded-2xl border p-4 space-y-2 transition-all ${
                  selected
                    ? 'border-ds-gold bg-amber-50/60 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div
                  className={`h-12 rounded-xl p-2 flex items-center justify-between border ${
                    opt.id === 'midnight_banner'
                      ? 'bg-[#071538] border-blue-400/40 text-white'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[9px] font-black ${
                        opt.id === 'midnight_banner' ? 'bg-white text-[#071538]' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      PR
                    </span>
                    <span className="text-[10px] font-bold">PRO RIDER</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[8px] font-bold ${
                      opt.id === 'midnight_banner' ? 'bg-white/15 text-amber-300' : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    Verified
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ds-text">
                    {lang === 'ur' ? opt.titleUr : opt.titleEn}
                  </span>
                  {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                </div>
                <p className="text-ds-micro text-zinc-500 leading-snug">
                  {lang === 'ur' ? opt.descUr : opt.descEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 6D. Sign-In & Onboarding Flow Layout Selector */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2 text-ds-text">
              <Sparkles className="w-5 h-5 text-ds-gold" />
              {tr(lang, '6D. Sign-In & Onboarding Experience', '6D. سائن ان اور آن بورڈنگ لے آؤٹ')}
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Controls Passenger & Pro Partner onboarding slides and sign-in design while keeping the main Home Hero unchanged.',
                'مسافر اور ڈرائیور کے سائن ان اور تعارفی سلائیڈز کا ڈیزائن منتخب کریں (مین ہیرو پیج برقرار رہے گا)۔'
              )}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-ds-2xs font-bold shrink-0">
            {draftAuth}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {AUTH_LAYOUTS.map((al) => {
            const selected = draftAuth === al.id;
            return (
              <button
                key={al.id}
                type="button"
                onClick={() => {
                  isDirtyRef.current = true;
                  setJustSavedAt(null);
                  setDraftAuth(al.id);
                }}
                className={`text-start rounded-2xl border p-4 space-y-2 transition-all ${
                  selected
                    ? 'border-ds-gold bg-amber-50/70 ring-2 ring-ds-gold/30'
                    : 'border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ds-text">
                    {lang === 'ur' ? al.nameUr : al.nameEn}
                  </span>
                  {selected && <Check className="w-4 h-4 text-amber-700 shrink-0" />}
                </div>
                <p className="text-ds-micro text-zinc-500 leading-snug">
                  {lang === 'ur' ? al.descUr : al.descEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Sticky Save Footer */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="text-xs text-zinc-600">
          <span className="font-bold text-ds-text">
            {tr(lang, 'Ready to publish globally?', 'پوری ایپ پر لاگو کرنے کے لیے تیار ہیں؟')}
          </span>{' '}
          {tr(
            lang,
            'All selected layouts sync to Passenger, Schedule & Driver screens immediately.',
            'منتخب کردہ تمام لے آؤٹس فوری طور پر مسافر، شیڈول اور ڈرائیور اسکرینز پر لاگو ہو جائیں گے۔'
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSaveAndApply()}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-ds-gold text-ds-text text-xs font-extrabold hover:bg-ds-gold-soft shadow-sm min-h-ds-touch shrink-0 disabled:opacity-60"
        >
          <ShieldCheck className="w-4 h-4" />
          {saving
            ? tr(lang, 'Saving & Locking...', 'محفوظ ہو رہا ہے...')
            : tr(lang, 'Save & Apply Globally', 'محفوظ کریں اور پوری ایپ پر لاگو کریں')}
        </button>
      </div>

      {/* Interactive Live Preview Modal — Inspect Theme or Layout Before Confirming */}
      {previewTarget && (
        <div className="fixed inset-0 z-[1500] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 bg-zinc-50">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-700">
                  <Eye className="w-3.5 h-3.5" />
                  {tr(lang, 'Live View Before Confirming', 'کنفرم کرنے سے پہلے لائیو ویو')}
                </div>
                <h3 className="font-display text-base font-extrabold text-zinc-900 truncate mt-0.5">
                  {previewTarget.kind === 'pack'
                    ? lang === 'ur'
                      ? previewTarget.pack.titleUr
                      : previewTarget.pack.titleEn
                    : lang === 'ur'
                    ? previewTarget.titleUr
                    : previewTarget.titleEn}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                aria-label={tr(lang, 'Close preview', 'ویو بند کریں')}
                className="w-9 h-9 rounded-full border border-zinc-200 bg-white flex items-center justify-center text-zinc-600 hover:text-zinc-900 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Realistic Phone Screen Mockup */}
            <div className="p-5 overflow-y-auto space-y-4">
              {previewTarget.kind === 'theme' ? (() => {
                const t = APP_THEMES.find((x) => x.id === previewTarget.id) || APP_THEMES[0];
                const isGlass = t.id === 'frosted-glass';
                const isEmerald = t.id === 'emerald-noir';
                return (
                  <div
                    className="mx-auto w-full max-w-[290px] rounded-[2rem] border-4 border-zinc-900 p-3.5 shadow-xl space-y-3"
                    style={{
                      background: isGlass
                        ? 'linear-gradient(155deg, #eef2f7 0%, #d5dee9 100%)'
                        : t.bgHex,
                      color: t.textHex,
                    }}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold opacity-80">
                      <span>PRO RIDER AI</span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[9px] font-extrabold"
                        style={{
                          backgroundColor: isEmerald ? '#18C964' : t.accentHex,
                          color: isEmerald ? '#FFFFFF' : '#09090C',
                        }}
                      >
                        {tr(lang, 'Passenger & Driver', 'پیسنجر اور ڈرائیور')}
                      </span>
                    </div>

                    <div
                      className="rounded-2xl p-3 space-y-2 border"
                      style={{
                        backgroundColor: isGlass ? 'rgba(255,255,255,0.78)' : t.surfaceHex,
                        borderColor: isGlass ? 'rgba(255,255,255,0.9)' : t.accentHex,
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-extrabold">Searching Nearby...</div>
                          <div className="text-[10px] opacity-70">Bahria Town → Blue Area</div>
                        </div>
                        <div
                          className="font-mono text-sm font-black"
                          style={{ color: isEmerald ? '#F3D37A' : t.accentHex }}
                        >
                          Rs 730
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden bg-black/15">
                        <div
                          className="h-full w-3/4 rounded-full"
                          style={{ backgroundColor: isEmerald ? '#18C964' : t.accentHex }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div
                        className="rounded-xl p-2 text-center text-[10px] font-extrabold"
                        style={{
                          backgroundColor: isEmerald ? '#18C964' : t.accentHex,
                          color: isEmerald ? '#FFFFFF' : '#09090C',
                        }}
                      >
                        Confirm in App
                      </div>
                      <div
                        className="rounded-xl p-2 text-center text-[10px] font-bold border"
                        style={{
                          backgroundColor: isGlass ? 'rgba(255,255,255,0.65)' : t.surfaceHex,
                          borderColor: t.accentHex,
                        }}
                      >
                        Edit Schedule
                      </div>
                    </div>
                  </div>
                );
              })() : (
                <div className="mx-auto w-full max-w-[300px] rounded-[2rem] border-4 border-zinc-900 overflow-hidden shadow-xl bg-[#FAF5EA]">
                  {/* Mock Live Map Area (Untouched) */}
                  <div className="h-28 bg-gradient-to-br from-emerald-100 via-sky-100 to-amber-50 p-3 flex flex-col justify-between relative">
                    <div className="rounded-full bg-white/95 border border-zinc-200 px-3 py-1 text-[10px] font-bold text-zinc-700 flex items-center justify-between shadow-xs">
                      <span>Where to? · Pickup to Drop-off</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#FBE08B] text-[9px] font-black text-zinc-900">
                        Schedule
                      </span>
                    </div>
                    <div className="text-[10px] font-bold text-emerald-900 bg-white/85 self-start px-2 py-0.5 rounded-full">
                      Live Map (Untouched)
                    </div>
                  </div>

                  {/* Mock Selected Car Showcase */}
                  <div className="p-3 space-y-2.5 text-center bg-gradient-to-b from-[#FAF5EA] to-[#F3E9D4]">
                    {(previewTarget.kind === 'home_mode' && previewTarget.id === 'classic') ||
                    (previewTarget.kind === 'fleet_step' && previewTarget.id === 'classic') ||
                    (previewTarget.kind === 'pack' && previewTarget.pack.id === 'classic_current') ? (
                      <div className="space-y-2 text-left">
                        {['Economy · Rs 730', 'Comfort · Rs 890', 'Sedan · Rs 1,050'].map((row, idx) => (
                          <div
                            key={row}
                            className={`rounded-xl px-3 py-2 text-[11px] font-bold flex items-center justify-between border ${
                              idx === 0 ? 'bg-white border-[#E5C158] shadow-xs' : 'bg-white/80 border-zinc-200'
                            }`}
                          >
                            <span>{row}</span>
                            {idx === 0 && <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300">Selected</span>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-end justify-center gap-1 pt-2">
                          <div className="w-10 rounded-lg bg-white/80 border border-amber-200/70 py-1.5 text-[7px] font-bold text-zinc-600">
                            SUV
                          </div>
                          <div className="w-12 rounded-xl bg-white/90 border border-amber-200/80 py-2 text-[8px] font-bold text-zinc-700 -translate-y-1">
                            Comfort
                          </div>
                          <div className="w-28 rounded-2xl bg-white border-2 border-[#E5C158] shadow-md p-2 space-y-1 z-10">
                            <div className="text-[10px] font-black text-zinc-900">Economy • اکانومی</div>
                            <div className="text-xs font-black text-zinc-950">Rs. 33,595</div>
                            <div className="text-[8px] text-zinc-500">4 Seats · AC · 3 Bags</div>
                            <span className="inline-block px-2 py-0.5 rounded-full bg-[#FBE08B] text-[8px] font-black text-zinc-900">
                              Selected
                            </span>
                          </div>
                          <div className="w-12 rounded-xl bg-white/90 border border-amber-200/80 py-2 text-[8px] font-bold text-zinc-700 -translate-y-1">
                            Plus
                          </div>
                          <div className="w-10 rounded-lg bg-white/80 border border-amber-200/70 py-1.5 text-[7px] font-bold text-zinc-600">
                            Sedan
                          </div>
                        </div>
                        <div className="h-2 border-t border-[#D4A017]/50 rounded-t-[100%]" />
                        <div className="rounded-full bg-gradient-to-r from-[#F9DD82] via-[#F4C847] to-[#E9B930] py-2 text-[11px] font-black text-zinc-950 shadow-sm">
                          Confirm & View Fare
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <p className="text-xs text-zinc-600 text-center leading-relaxed">
                {previewTarget.kind === 'pack'
                  ? lang === 'ur'
                    ? previewTarget.pack.descUr
                    : previewTarget.pack.descEn
                  : lang === 'ur'
                  ? previewTarget.descUr
                  : previewTarget.descEn}
              </p>
            </div>

            {/* Modal Footer: Close vs Confirm & Apply */}
            <div className="px-5 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-zinc-300 bg-white text-zinc-700 text-xs font-bold hover:bg-zinc-100"
              >
                {tr(lang, 'Close', 'بند کریں')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleConfirmPreviewTarget(false)}
                className="px-3.5 py-2.5 rounded-xl border border-zinc-900 bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800"
              >
                {tr(lang, 'Select Draft', 'منتخب کریں')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleConfirmPreviewTarget(true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-ds-gold text-ds-ink text-xs font-black hover:bg-ds-gold-soft shadow-sm disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                <span>{tr(lang, 'Confirm & Apply Now', 'کنفرم اور لاگو کریں')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
