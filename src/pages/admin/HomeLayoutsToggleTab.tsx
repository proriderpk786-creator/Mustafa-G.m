import React, { useMemo, useState } from 'react';
import {
  Check,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  Power,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { DEFAULT_UI_CONTROLS } from '../../config/defaultConfig';
import { PASSENGER_HOME_STYLES, useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import type {
  AppThemeId,
  AuthLayoutId,
  HomeLayoutId,
  Language,
  PassengerHomeStyleId,
  UiControlsConfig,
} from '../../types';

interface HomeLayoutsToggleTabProps {
  lang: Language;
  onSaveGlobalLayout: (payload: {
    themeId: AppThemeId;
    homeLayout: HomeLayoutId;
    authLayout: AuthLayoutId;
    forceGlobal: boolean;
    uiControls: UiControlsConfig;
    updatedAt: number;
  }) => Promise<void>;
  onOpenFullStudio?: () => void;
}

export const HomeLayoutsToggleTab: React.FC<HomeLayoutsToggleTabProps> = ({
  lang,
  onSaveGlobalLayout,
  onOpenFullStudio,
}) => {
  const {
    uiControls,
    adminDefaultConfig,
    enabledPassengerHomeStyles,
    setThemeId,
    setHomeLayout,
    setAuthLayout,
  } = useTheme();
  const toast = useToast();
  const [savingId, setSavingId] = useState<string | null>(null);

  const activeDefaultStyle: PassengerHomeStyleId = useMemo(() => {
    const raw = uiControls.passengerHomeStyle || 'lite';
    return enabledPassengerHomeStyles.includes(raw)
      ? raw
      : enabledPassengerHomeStyles[0] || 'lite';
  }, [uiControls.passengerHomeStyle, enabledPassengerHomeStyles]);

  const applyUpdate = async (
    actionKey: string,
    nextEnabled: PassengerHomeStyleId[],
    nextDefault: PassengerHomeStyleId
  ) => {
    setSavingId(actionKey);
    const updatedAt = Date.now();
    const targetTheme = adminDefaultConfig.themeId || 'classic-ivory';
    const targetHome = adminDefaultConfig.homeLayout || 'onboarding';
    const targetAuth = adminDefaultConfig.authLayout || 'pro-obsidian';

    const mergedControls: UiControlsConfig = {
      ...DEFAULT_UI_CONTROLS,
      ...uiControls,
      enabledPassengerHomeStyles: nextEnabled,
      passengerHomeStyle: nextDefault,
    };

    try {
      try {
        localStorage.setItem('pr_admin_config_lock_until', String(updatedAt + 25000));
      } catch {
        // ignore storage errors
      }
      setThemeId(targetTheme);
      setHomeLayout(targetHome);
      setAuthLayout(targetAuth);

      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeConfig: {
              themeId: targetTheme,
              homeLayout: targetHome,
              authLayout: targetAuth,
              forceGlobal: true,
              updatedAt,
            },
            uiControls: mergedControls,
          },
        })
      );

      await onSaveGlobalLayout({
        themeId: targetTheme,
        homeLayout: targetHome,
        authLayout: targetAuth,
        forceGlobal: true,
        uiControls: mergedControls,
        updatedAt,
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleLayout = async (styleId: PassengerHomeStyleId) => {
    const currentlyOn = enabledPassengerHomeStyles.includes(styleId);
    if (currentlyOn && enabledPassengerHomeStyles.length <= 1) {
      toast.warning(
        tr(
          lang,
          'At least one Home Layout must stay ON so passengers can use the app.',
          'کم از کم ایک ہوم لے آؤٹ آن رہنا ضروری ہے تاکہ مسافر ایپ استعمال کر سکیں۔'
        )
      );
      return;
    }

    const nextEnabled: PassengerHomeStyleId[] = currentlyOn
      ? enabledPassengerHomeStyles.filter((id) => id !== styleId)
      : [...enabledPassengerHomeStyles, styleId];

    const nextDefault: PassengerHomeStyleId = nextEnabled.includes(activeDefaultStyle)
      ? activeDefaultStyle
      : nextEnabled[0];

    await applyUpdate(`toggle-${styleId}`, nextEnabled, nextDefault);
  };

  const handleSetDefault = async (styleId: PassengerHomeStyleId) => {
    const nextEnabled: PassengerHomeStyleId[] = enabledPassengerHomeStyles.includes(styleId)
      ? enabledPassengerHomeStyles
      : [...enabledPassengerHomeStyles, styleId];
    await applyUpdate(`default-${styleId}`, nextEnabled, styleId);
  };

  const handleEnableAll = async () => {
    await applyUpdate('enable-all', ['classic', 'map_express', 'lite'], activeDefaultStyle);
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-800 flex items-center gap-1.5">
              <LayoutTemplate className="w-3.5 h-3.5 text-ds-gold-deep" />
              <span>{tr(lang, 'Global Passenger Home Control', 'پیسنجر ہوم لے آؤٹس کا گلوبل کنٹرول')}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-ds-text">
              {tr(lang, '3 Home Layouts — ON / OFF Manager', '3 ہوم لے آؤٹس — آن / آف کنٹرول')}
            </h1>
            <p className="text-xs text-zinc-600 max-w-2xl leading-relaxed">
              {tr(
                lang,
                'Turn Classic, Pro Express Map, and Pro Lite ON or OFF individually across the entire app. Any layout turned OFF is hidden from Passenger Settings immediately and active users switch automatically to the Global Default.',
                'یہاں سے کلاسک، پرو ایکسپریس میپ اور پرو لائٹ کو الگ الگ آن یا آف کریں۔ جس لے آؤٹ کو آپ آف کریں گے وہ پوری ایپ اور یوزر سیٹنگز سے فوری غائب ہو جائے گا اور یوزرز خودکار طور پر ڈیفالٹ لے آؤٹ پر منتقل ہو جائیں گے۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={savingId !== null || enabledPassengerHomeStyles.length === 3}
              onClick={handleEnableAll}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-bold text-ds-text whitespace-nowrap disabled:opacity-50"
            >
              <Check className="w-4 h-4 text-emerald-600" />
              <span>{tr(lang, 'Turn All 3 ON', 'تینوں آن کریں')}</span>
            </button>
            {onOpenFullStudio && (
              <button
                type="button"
                onClick={onOpenFullStudio}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright hover:bg-zinc-800 text-xs font-bold whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>{tr(lang, 'Full Layout Studio', 'مکمل لے آؤٹ اسٹوڈیو')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Crisp Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-100">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Active Layouts Enabled', 'آن کیے گئے لے آؤٹس')}
            </div>
            <div className="text-lg font-extrabold text-ds-text tabular-nums mt-0.5">
              {enabledPassengerHomeStyles.length} / 3
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Current Global Default', 'موجودہ گلوبل ڈیفالٹ')}
            </div>
            <div className="text-sm font-extrabold text-ds-text mt-1 truncate">
              {(() => {
                const found = PASSENGER_HOME_STYLES.find((s) => s.id === activeDefaultStyle);
                return found ? tr(lang, found.nameEn, found.nameUr) : activeDefaultStyle;
              })()}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
            <div className="text-[11px] font-semibold text-zinc-500">
              {tr(lang, 'Minimum Safety Guard', 'سیفٹی اصول')}
            </div>
            <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5 mt-1">
              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{tr(lang, 'At least 1 layout stays ON', 'کم از کم 1 لے آؤٹ آن رہے گا')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3 Individual Layout Control Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {PASSENGER_HOME_STYLES.map((style) => {
          const isOn = enabledPassengerHomeStyles.includes(style.id);
          const isDefault = activeDefaultStyle === style.id;
          const isLastActive = isOn && enabledPassengerHomeStyles.length <= 1;
          const busy = savingId === `toggle-${style.id}` || savingId === `default-${style.id}`;

          return (
            <div
              key={style.id}
              className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                isOn
                  ? isDefault
                    ? 'border-ds-gold bg-amber-50/40'
                    : 'border-zinc-200 bg-white'
                  : 'border-zinc-200 bg-zinc-50/80 opacity-85'
              }`}
            >
              <div className="space-y-4">
                {/* Top Title + Direct ON/OFF Switch */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
                      {tr(lang, style.badgeEn, style.badgeUr)}
                    </div>
                    <h2 className="font-display text-lg font-extrabold text-ds-text mt-0.5">
                      {tr(lang, style.nameEn, style.nameUr)}
                    </h2>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    disabled={savingId !== null}
                    onClick={() => handleToggleLayout(style.id)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                      isOn
                        ? 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
                        : 'bg-zinc-200 border-zinc-300 text-zinc-700 hover:bg-zinc-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{isOn ? tr(lang, 'ON', 'آن') : tr(lang, 'OFF', 'آف')}</span>
                  </button>
                </div>

                {/* Mini Wireframe Preview */}
                <div className="h-28 rounded-xl border border-zinc-200 bg-[#F8F5EE] p-3 flex flex-col justify-between overflow-hidden">
                  {style.id === 'classic' && (
                    <>
                      <div className="h-6 rounded-lg bg-gradient-to-r from-[#12151C] via-[#272215] to-[#D4A017]" />
                      <div className="grid grid-cols-4 gap-1.5">
                        <span className="h-5 rounded bg-zinc-300/80" />
                        <span className="h-5 rounded bg-zinc-300/80" />
                        <span className="h-5 rounded bg-zinc-300/80" />
                        <span className="h-5 rounded bg-zinc-300/80" />
                      </div>
                      <div className="h-4 rounded-full bg-gradient-to-r from-white via-emerald-500 to-[#E5B72B] border border-zinc-300" />
                    </>
                  )}
                  {style.id === 'map_express' && (
                    <>
                      <div className="h-3.5 rounded-full bg-white border border-zinc-300/90" />
                      <div className="flex-1 my-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 relative overflow-hidden">
                        <span className="absolute inset-x-3 top-1/2 h-[2px] bg-[#D4A017] -rotate-6" />
                        <span className="absolute left-4 top-2.5 w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="absolute right-5 bottom-2.5 w-2 h-2 rounded-full bg-[#D4A017]" />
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

                <p className="text-xs text-zinc-600 leading-relaxed">
                  {tr(lang, style.descEn, style.descUr)}
                </p>
              </div>

              {/* Footer Actions */}
              <div className="space-y-2 pt-3 border-t border-zinc-100">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-500">
                  <span>{tr(lang, 'Status in App Settings:', 'ایپ سیٹنگز میں حالت:')}</span>
                  <span className={isOn ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
                    {isOn ? tr(lang, 'Visible & Active', 'ظاہر اور فعال') : tr(lang, 'Hidden (Turned OFF)', 'چھپا ہوا (بند)')}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={savingId !== null || (!isOn && busy)}
                  onClick={() => handleSetDefault(style.id)}
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 ${
                    isDefault
                      ? 'bg-[#0D0D10] text-[#F5D061]'
                      : 'bg-ds-gold hover:bg-ds-gold-bright text-[#0D0D10]'
                  }`}
                >
                  {isDefault ? <ShieldCheck className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
                  <span>
                    {busy
                      ? tr(lang, 'Updating Globally...', 'اپڈیٹ ہو رہا ہے...')
                      : isDefault
                      ? tr(lang, 'Global Default Active', 'پوری ایپ کا ڈیفالٹ فعال ہے')
                      : isOn
                      ? tr(lang, 'Set As Global Default', 'پوری ایپ کا ڈیفالٹ بنائیں')
                      : tr(lang, 'Turn ON & Set Default', 'آن کر کے ڈیفالٹ بنائیں')}
                  </span>
                </button>

                {isLastActive && (
                  <p className="text-[11px] text-amber-800 font-medium text-center">
                    {tr(lang, 'Turn another layout ON before turning this OFF.', 'اسے آف کرنے سے پہلے دوسرا لے آؤٹ آن کریں۔')}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
