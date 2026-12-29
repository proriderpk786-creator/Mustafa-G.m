import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bot,
  Check,
  ChevronRight,
  ImagePlus,
  LayoutTemplate,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AUTH_LAYOUTS,
  COLOR_THEME_IDS,
  CORE_THEME_IDS,
  HOME_LAYOUTS,
  USER_VISIBLE_THEMES,
  useTheme,
} from '../contexts/ThemeContext';
import { DEFAULT_UI_CONTROLS } from '../config/defaultConfig';
import { tr } from '../i18n/translations';
import { compressAndReadUploadFile } from '../utils/imageUpload';
import type { AppThemeId, AuthLayoutId, HomeLayoutId, Language, UiControlsConfig } from '../types';

export const ThemeQuickToggle: React.FC<{
  lang: Language;
  dark?: boolean;
  showHomeLayoutPicker?: boolean;
}> = ({ lang, dark = false, showHomeLayoutPicker = false }) => {
  const { themeId, themeMeta, homeLayout, setThemeId, setHomeLayout } = useTheme();
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  return (
    <div ref={popRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={tr(lang, 'Change Theme & Design', 'تھیم اور ڈیزائن تبدیل کریں')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap min-h-ds-touch-sm ${
          dark
            ? 'bg-zinc-900/90 border-zinc-700 text-zinc-200 hover:border-ds-gold'
            : 'bg-white/95 border-zinc-200 text-ds-text hover:border-ds-gold'
        }`}
      >
        <span
          className="w-3 h-3 rounded-full border border-white/60 shrink-0 shadow-inner"
          style={{
            background: `linear-gradient(135deg, ${themeMeta.bgHex} 0%, ${themeMeta.accentHex} 100%)`,
          }}
        />
        <Palette className="w-3.5 h-3.5 text-ds-gold" />
        <span className="hidden sm:inline">{tr(lang, 'Theme', 'تھیم')}</span>
      </button>

      {open && (
        <div
          className={`${!themeMeta.isDark ? 'pr-preserve-light' : ''} absolute ${
            lang === 'ur' ? 'left-0' : 'right-0'
          } mt-2 w-72 sm:w-80 rounded-2xl border shadow-2xl p-3.5 z-50 space-y-3 ${
            themeMeta.isDark
              ? 'bg-ds-obsidian-soft border-ds-gold/40 text-white'
              : 'bg-white border-zinc-200 text-ds-text'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-500/20">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-ds-gold" />
              {tr(lang, '6 Theme Styles', '6 تھیم اسٹائلز')}
            </span>
            <span className="text-ds-2xs font-mono text-ds-gold">PRO RIDER AI</span>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {USER_VISIBLE_THEMES.map((item) => {
              const active = themeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setThemeId(item.id)}
                  className={`h-6 px-1.5 py-0.5 rounded-md border text-left transition-all flex items-center justify-between gap-1 ${
                    active
                      ? 'border-ds-gold bg-ds-gold/15'
                      : themeMeta.isDark
                      ? 'border-zinc-800 hover:border-zinc-700'
                      : 'border-zinc-200 hover:border-ds-gold/60'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <div className="flex -space-x-1 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-zinc-400/50"
                        style={{ backgroundColor: item.bgHex }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60"
                        style={{ backgroundColor: item.accentHex }}
                      />
                    </div>
                    <span className="text-ds-2xs font-semibold truncate">
                      {lang === 'ur' ? item.nameUr : item.nameEn}
                    </span>
                  </div>
                  {active && <Check className="w-2.5 h-2.5 text-ds-gold shrink-0" />}
                </button>
              );
            })}
          </div>

          {showHomeLayoutPicker && (
            <div className="pt-2 border-t border-zinc-500/20 space-y-2">
              <div className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold flex items-center gap-1.5">
                <LayoutTemplate className="w-3.5 h-3.5" />
                {tr(lang, 'Home Page Layout', 'ہوم پیج ڈیزائن')}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {HOME_LAYOUTS.map((hl) => {
                  const active = homeLayout === hl.id;
                  return (
                    <button
                      key={hl.id}
                      type="button"
                      onClick={() => setHomeLayout(hl.id)}
                      className={`px-2.5 py-2 rounded-lg border text-ds-micro font-semibold text-center transition-colors ${
                        active
                          ? 'bg-ds-gold text-ds-text border-ds-gold font-bold'
                          : themeMeta.isDark
                          ? 'border-zinc-800 text-zinc-300 hover:border-zinc-600'
                          : 'border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {lang === 'ur' ? hl.nameUr : hl.nameEn}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ThemePickerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  lang: Language;
}> = ({ open, onClose, lang }) => {
  const { themeId, themeMeta, setThemeId, resetToAdminDefault, hasLocalOverride } = useTheme();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const isDark = themeMeta.isDark;

  return createPortal(
    <div
      data-pr-modal="true"
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      onClick={onClose}
      className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-3xl border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 overscroll-contain ${
          isDark
            ? 'bg-[#121318] border-ds-gold/50 text-white'
            : 'bg-white border-ds-border-warm text-ds-text'
        }`}
      >
        <div
          className={`px-4 py-3.5 border-b flex items-center justify-between gap-2 ${
            isDark ? 'border-zinc-800 bg-ds-obsidian' : 'border-zinc-100 bg-ds-surface-warm'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="w-4 h-4 text-ds-gold shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold truncate">
                {tr(lang, 'Choose Theme & Color', 'تھیم اور کلر منتخب کریں')}
              </h3>
              <p className={`text-ds-2xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Tap any style to apply immediately', 'کسی بھی کلر پر ٹیپ کریں')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Close themes', 'بند کریں')}
            className={`p-1.5 rounded-xl transition-colors shrink-0 ${
              isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-200/70 text-ds-text'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-3 max-h-[70vh] overflow-y-auto">
          {([
            {
              key: 'default',
              heading: tr(lang, 'Core Modes (Light · Golden · Dark)', 'بنیادی موڈز (لائٹ · گولڈن · ڈارک)'),
              items: USER_VISIBLE_THEMES.filter((t) => CORE_THEME_IDS.includes(t.id)),
            },
            {
              key: 'extra',
              heading: tr(lang, 'Color Themes', 'کلر تھیمز'),
              items: USER_VISIBLE_THEMES.filter((t) => COLOR_THEME_IDS.includes(t.id)),
            },
          ] as const).map((group) => (
            <div key={group.key} className="space-y-1.5">
              <div className={`px-1 text-[10px] font-extrabold uppercase tracking-wider ${isDark ? 'text-ds-gold-bright/85' : 'text-zinc-500'}`}>
                {group.heading}
              </div>
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const selected = themeId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setThemeId(item.id);
                        onClose();
                      }}
                      className={`w-full p-2.5 rounded-2xl border text-start transition-all flex items-center justify-between gap-3 ${
                        selected
                          ? 'border-ds-gold bg-ds-gold/15 ring-1 ring-ds-gold/60'
                          : isDark
                          ? 'border-zinc-800 bg-[#181920] hover:border-zinc-600'
                          : 'border-zinc-200 bg-white hover:border-ds-gold/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex -space-x-1.5 shrink-0">
                          <span
                            className="w-6 h-6 rounded-full border-2 border-white/70 shadow-xs"
                            style={{ backgroundColor: item.bgHex }}
                          />
                          <span
                            className="w-6 h-6 rounded-full border-2 border-white/80 shadow-xs"
                            style={{ backgroundColor: item.accentHex }}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold truncate">
                              {lang === 'ur' ? item.nameUr : item.nameEn}
                            </span>
                            <span
                              className={`text-ds-3xs font-mono font-bold px-1.5 py-0.5 rounded uppercase shrink-0 ${
                                item.isDark
                                  ? 'bg-zinc-800 text-zinc-300'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {item.isDark ? tr(lang, 'Dark', 'ڈارک') : tr(lang, 'Light', 'لائٹ')}
                            </span>
                          </div>
                          <p className={`text-ds-2xs truncate mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {lang === 'ur' ? item.descUr : item.descEn}
                          </p>
                        </div>
                      </div>
                      {selected ? (
                        <span className="w-6 h-6 rounded-full bg-ds-gold text-ds-text flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      ) : (
                        <ChevronRight className={`w-4 h-4 shrink-0 opacity-40 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {hasLocalOverride && (
          <div className={`px-3 py-2.5 border-t flex justify-end ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
            <button
              type="button"
              onClick={() => {
                resetToAdminDefault();
                onClose();
              }}
              className={`w-full py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                isDark
                  ? 'border-zinc-700 text-zinc-300 hover:border-ds-gold hover:text-white'
                  : 'border-zinc-200 text-zinc-700 hover:border-ds-gold'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5 text-ds-gold" />
              {tr(lang, 'Use Admin Default Theme', 'ایڈمن کی طے شدہ تھیم لگائیں')}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export interface ProfileCardTemplateOption {
  id: string;
  labelEn: string;
  labelUr: string;
}

export const ProfileThemeRowButton: React.FC<{
  lang: Language;
  className?: string;
  align?: 'left' | 'right';
  dark?: boolean;
  headerCompact?: boolean;
  pillStyle?: boolean;
  cardTemplates?: ProfileCardTemplateOption[];
  activeCardTemplateId?: string;
  onSelectCardTemplate?: (id: string) => void;
}> = ({
  lang,
  className = '',
  align = 'right',
  dark = false,
  headerCompact = false,
  pillStyle = false,
  cardTemplates,
  activeCardTemplateId,
  onSelectCardTemplate,
}) => {
  const { themeId, themeMeta, setThemeId, resetToAdminDefault, hasLocalOverride } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const popoverAlignClass =
    align === 'left'
      ? lang === 'ur'
        ? 'right-2 sm:right-0 sm:left-auto'
        : 'left-2 sm:left-0 sm:right-auto'
      : lang === 'ur'
      ? 'left-2 sm:left-0 sm:right-auto'
      : 'right-2 sm:right-0 sm:left-auto';

  const triggerClass = pillStyle
    ? `h-7 w-full px-1.5 rounded-full border border-ds-gold/80 bg-white hover:bg-amber-50/50 text-ds-text flex items-center justify-center gap-1 text-ds-2xs font-extrabold shadow-2xs transition-all min-w-0 ${
        menuOpen ? 'ring-1 ring-ds-gold' : ''
      }`
    : headerCompact
    ? `pr-preserve-light h-7 sm:h-8 px-2 py-0.5 rounded-lg border text-ds-2xs font-bold inline-flex items-center gap-1 transition-all whitespace-nowrap ${
        dark
          ? 'bg-zinc-900 border-zinc-700 text-ds-gold-bright hover:border-ds-gold'
          : 'bg-zinc-100 border-zinc-200 text-ds-text hover:border-ds-gold'
      } ${menuOpen ? 'border-ds-gold ring-1 ring-ds-gold/50' : ''}`
    : `h-8 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:border-ds-gold text-ds-text inline-flex items-center gap-1.5 text-ds-micro font-bold shadow-2xs transition-all whitespace-nowrap ${
        menuOpen ? 'border-ds-gold ring-1 ring-ds-gold/50' : ''
      }`;

  return (
    <div ref={containerRef} className={`relative ${pillStyle ? 'min-w-0' : 'inline-block shrink-0'} ${className}`}>
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-label={tr(lang, 'Themes & Appearance', 'تھیمز اور رنگ')}
        title={tr(lang, 'Themes & Appearance', 'تھیمز اور رنگ')}
        className={triggerClass}
      >
        <span
          className="w-2.5 h-2.5 rounded-full border border-zinc-400/60 shrink-0"
          style={{
            background: `linear-gradient(135deg, ${themeMeta.bgHex} 0%, ${themeMeta.accentHex} 100%)`,
          }}
        />
        <Palette className={`w-3 h-3 shrink-0 ${dark && headerCompact && !pillStyle ? 'text-ds-gold-bright' : 'text-ds-gold-deep'}`} />
        <span className={headerCompact && !pillStyle ? 'hidden sm:inline' : 'truncate'}>
          {tr(lang, 'Themes', 'تھیمز')}
        </span>
        {!pillStyle && (
          <ChevronRight
            className={`w-2.5 h-2.5 opacity-60 transition-transform shrink-0 ${
              menuOpen ? 'rotate-90' : lang === 'ur' ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      {menuOpen && (
        <div
          className={`pr-preserve-light fixed left-1/2 -translate-x-1/2 ${
            pillStyle ? 'top-24' : 'top-12'
          } sm:translate-x-0 sm:top-full sm:mt-1.5 sm:absolute ${popoverAlignClass} w-52 sm:w-56 rounded-xl border border-zinc-200 bg-white shadow-xl p-2 z-50 space-y-1.5 animate-in fade-in zoom-in-95`}
        >
          <div className="flex items-center justify-between gap-1 px-0.5 pb-1 border-b border-zinc-100">
            <span className="text-ds-2xs font-bold text-ds-text flex items-center gap-1">
              <Palette className="w-2.5 h-2.5 text-ds-gold" />
              {tr(lang, 'Themes', 'تھیمز')}
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Close themes menu"
              className="p-0.5 rounded text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {USER_VISIBLE_THEMES.map((item) => {
              const selected = themeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setThemeId(item.id);
                    setMenuOpen(false);
                  }}
                  className={`h-6 px-1.5 py-0.5 rounded-md border text-left transition-all flex items-center justify-between gap-1 ${
                    selected
                      ? 'border-ds-gold bg-ds-gold/15 ring-1 ring-ds-gold/60'
                      : 'border-zinc-200 hover:border-zinc-400 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <div className="flex -space-x-1 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-zinc-400/50"
                        style={{ backgroundColor: item.bgHex }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 shadow-2xs"
                        style={{ backgroundColor: item.accentHex }}
                      />
                    </div>
                    <span className="text-ds-3xs font-bold text-ds-text truncate">
                      {lang === 'ur' ? item.nameUr : item.nameEn}
                    </span>
                  </div>
                  {selected && (
                    <Check className="w-2.5 h-2.5 text-ds-gold-dark stroke-[3] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {cardTemplates && cardTemplates.length > 0 && onSelectCardTemplate && (
            <div className="pt-1 border-t border-zinc-100 space-y-1">
              <div className="text-ds-3xs font-bold uppercase tracking-wider text-zinc-400 px-0.5">
                {tr(lang, 'Card Style', 'کارڈ اسٹائل')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {cardTemplates.map((tpl) => {
                  const selected = tpl.id === activeCardTemplateId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onSelectCardTemplate(tpl.id)}
                      className={`h-6 px-1.5 rounded-md border text-ds-3xs font-bold flex items-center justify-center gap-0.5 truncate transition-colors ${
                        selected
                          ? 'border-ds-gold bg-ds-obsidian text-ds-gold-bright'
                          : 'border-zinc-200 bg-zinc-50 text-ds-text hover:bg-zinc-100'
                      }`}
                    >
                      {selected && <Check className="w-2.5 h-2.5 shrink-0" />}
                      <span className="truncate">{lang === 'ur' ? tpl.labelUr : tpl.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasLocalOverride && (
            <div className="pt-1 border-t border-zinc-100 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  resetToAdminDefault();
                  setMenuOpen(false);
                }}
                className="h-5 inline-flex items-center gap-1 px-1.5 rounded border border-zinc-200 text-ds-3xs font-semibold text-zinc-600 hover:border-ds-gold"
              >
                <RefreshCw className="w-2.5 h-2.5 text-ds-gold" />
                {tr(lang, 'Admin Default', 'طے شدہ تھیم')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface ThemePreferencesPanelProps {
  lang: Language;
  isAdminStudio?: boolean;
  onAdminApplyGlobal?: (payload: {
    themeId: AppThemeId;
    homeLayout: HomeLayoutId;
    authLayout: AuthLayoutId;
    forceGlobal: boolean;
    uiControls?: UiControlsConfig;
  }) => Promise<void>;
}

const AdminToggleRow: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`w-full min-h-ds-touch-lg px-3.5 py-2.5 rounded-xl border text-start transition-all flex items-center justify-between gap-3 ${
      checked ? 'border-ds-gold/60 bg-amber-50/50' : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-300'
    }`}
  >
    <div className="min-w-0">
      <div className="text-xs font-bold text-ds-text">{label}</div>
      {desc && <div className="text-ds-micro text-zinc-500 mt-0.5 leading-snug">{desc}</div>}
    </div>
    <span
      dir="ltr"
      className={`shrink-0 inline-flex items-center w-12 h-6 rounded-full p-0.5 transition-colors border ${
        checked ? 'bg-blue-600 border-blue-700' : 'bg-zinc-200 border-zinc-300'
      }`}
    >
      <span
        className={`w-5 h-5 rounded-full bg-white shadow-sm block transform transition-transform duration-200 ${
          checked ? 'translate-x-6' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

export const ThemePreferencesPanel: React.FC<ThemePreferencesPanelProps> = ({
  lang,
  isAdminStudio = false,
  onAdminApplyGlobal,
}) => {
  const {
    themeId,
    homeLayout,
    authLayout,
    uiControls,
    hasLocalOverride,
    adminDefaultConfig,
    setThemeId,
    setHomeLayout,
    setAuthLayout,
    resetToAdminDefault,
  } = useTheme();

  const [draftTheme, setDraftTheme] = useState<AppThemeId>(adminDefaultConfig.themeId || themeId);
  const [draftHome, setDraftHome] = useState<HomeLayoutId>(adminDefaultConfig.homeLayout || homeLayout);
  const [draftAuth, setDraftAuth] = useState<AuthLayoutId>(adminDefaultConfig.authLayout || authLayout);
  const [forceGlobal, setForceGlobal] = useState<boolean>(adminDefaultConfig.forceGlobal);
  const [draftControls, setDraftControls] = useState<UiControlsConfig>(uiControls || DEFAULT_UI_CONTROLS);
  const [uploadingHeroImg, setUploadingHeroImg] = useState(false);
  const [heroImgError, setHeroImgError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isDirtyRef = useRef(false);
  const lastAdminSigRef = useRef('');
  const lastControlsSigRef = useRef('');

  useEffect(() => {
    const sig = `${adminDefaultConfig.themeId}|${adminDefaultConfig.homeLayout}|${adminDefaultConfig.authLayout}|${adminDefaultConfig.forceGlobal}|${adminDefaultConfig.updatedAt}`;
    if (isDirtyRef.current || sig === lastAdminSigRef.current) return;
    lastAdminSigRef.current = sig;
    setDraftTheme(adminDefaultConfig.themeId || themeId);
    setDraftHome(adminDefaultConfig.homeLayout || homeLayout);
    setDraftAuth(adminDefaultConfig.authLayout || authLayout);
    setForceGlobal(adminDefaultConfig.forceGlobal);
  }, [adminDefaultConfig, themeId, homeLayout, authLayout]);

  useEffect(() => {
    let sig = '{}';
    try {
      sig = JSON.stringify(uiControls || DEFAULT_UI_CONTROLS);
    } catch {
      sig = String(Date.now());
    }
    if (isDirtyRef.current || sig === lastControlsSigRef.current) return;
    lastControlsSigRef.current = sig;
    setDraftControls(uiControls || DEFAULT_UI_CONTROLS);
  }, [uiControls]);

  const activeTheme = isAdminStudio ? draftTheme : themeId;
  const activeHome = isAdminStudio ? draftHome : homeLayout;
  const activeAuth = isAdminStudio ? draftAuth : authLayout;

  const pickTheme = (id: AppThemeId) => {
    setThemeId(id);
    if (isAdminStudio) {
      isDirtyRef.current = true;
      setDraftTheme(id);
    }
  };

  const pickHome = (id: HomeLayoutId) => {
    setHomeLayout(id);
    if (isAdminStudio) {
      isDirtyRef.current = true;
      setDraftHome(id);
      setDraftControls((prev) => ({
        ...prev,
        heroWelcomePortalEnabled: id !== 'onboarding',
      }));
    }
  };

  const pickAuth = (id: AuthLayoutId) => {
    setAuthLayout(id);
    if (isAdminStudio) {
      isDirtyRef.current = true;
      setDraftAuth(id);
    }
  };

  const updateControl = <K extends keyof UiControlsConfig>(key: K, value: UiControlsConfig[K]) => {
    isDirtyRef.current = true;
    setDraftControls((prev) => ({ ...prev, [key]: value }));
  };

  const handleHeroFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setHeroImgError(null);
    setUploadingHeroImg(true);
    try {
      const uploaded = await compressAndReadUploadFile(file, 1280, 0.82);
      updateControl('welcomeHeroImageUrl', uploaded.dataUrl);
    } catch (err: any) {
      setHeroImgError(err?.message || tr(lang, 'Could not process selected image.', 'تصویر پراسیس نہیں ہو سکی۔'));
    } finally {
      setUploadingHeroImg(false);
      e.target.value = '';
    }
  };

  const handleGlobalSave = async () => {
    if (!onAdminApplyGlobal) return;
    setSaving(true);
    try {
      const nowTs = Date.now();
      try {
        localStorage.setItem('pr_admin_config_lock_until', String(nowTs + 25000));
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeConfig: {
              themeId: draftTheme,
              homeLayout: draftHome,
              authLayout: draftAuth,
              forceGlobal,
              updatedAt: nowTs,
            },
            uiControls: draftControls,
          },
        })
      );
      lastAdminSigRef.current = `${draftTheme}|${draftHome}|${draftAuth}|${forceGlobal}|${nowTs}`;
      try {
        lastControlsSigRef.current = JSON.stringify(draftControls || DEFAULT_UI_CONTROLS);
      } catch {
        // ignore
      }
      isDirtyRef.current = false;
      await onAdminApplyGlobal({
        themeId: draftTheme,
        homeLayout: draftHome,
        authLayout: draftAuth,
        forceGlobal,
        uiControls: draftControls,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold flex items-center gap-2">
            <Palette className="w-5 h-5 text-ds-gold" />
            {isAdminStudio
              ? tr(lang, 'Global App Theme & Layout Studio', 'گلوبل ایپ تھیم اور ڈیزائن اسٹوڈیو')
              : tr(lang, 'Personal App Color Theme', 'ایپ کا ذاتی کلر تھیم')}
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            {isAdminStudio
              ? tr(
                  lang,
                  'Select a luxury theme, home page layout, and login card style to apply across the entire PRO RIDER AI platform.',
                  'یہاں سے منتخب کردہ تھیم، ہوم پیج ڈیزائن اور لاگ ان اسٹائل پوری ایپلیکیشن پر لاگو ہو جائے گا۔'
                )
              : tr(
                  lang,
                  'Choose a personal color theme for your dashboard. Front home page & login layouts are controlled by Admin.',
                  'اپنے ڈیش بورڈ کے لیے ذاتی کلر تھیم منتخب کریں۔ مین فرنٹ پیج اور لاگ ان ڈیزائن صرف ایڈمن پینل سے تبدیل ہوتے ہیں۔'
                )}
          </p>
        </div>
        {!isAdminStudio && hasLocalOverride && (
          <button
            type="button"
            onClick={resetToAdminDefault}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 text-xs font-semibold hover:border-ds-gold"
          >
            <RefreshCw className="w-3.5 h-3.5 text-ds-gold" />
            {tr(lang, 'Use Admin Default', 'ایڈمن کی طے شدہ تھیم لگائیں')}
          </button>
        )}
      </div>

      {/* 1. 6 Theme Styles (3 Core + 3 Colors) */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-ds-gold" />
          {tr(lang, '1. Select Theme Palette (3 Core + 3 Colors)', '1. تھیم منتخب کریں (3 بنیادی + 3 کلرز)')}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
          {USER_VISIBLE_THEMES.map((item) => {
            const selected = activeTheme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => pickTheme(item.id)}
                className={`h-7 px-2 py-1 rounded-lg border text-left transition-all flex items-center justify-between gap-1.5 ${
                  selected
                    ? 'border-ds-obsidian bg-zinc-100 ring-1 ring-ds-obsidian'
                    : 'border-zinc-200 hover:border-zinc-400 bg-white'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="flex -space-x-1 shrink-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-zinc-400/50"
                      style={{ backgroundColor: item.bgHex }}
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/60 shadow-2xs"
                      style={{ backgroundColor: item.accentHex }}
                    />
                  </div>
                  <div className="text-ds-micro font-bold text-ds-text truncate">
                    {lang === 'ur' ? item.nameUr : item.nameEn}
                  </div>
                </div>
                {selected && (
                  <Check className="w-3 h-3 text-ds-text stroke-[3] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1B. Full App Custom Colors & Male/Female Accept Controls (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-3 pt-3 border-t border-zinc-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-ds-text" />
              {tr(
                lang,
                '1B. Screen, Card, Button & Male/Female Accept Colors (Admin Control)',
                '1B. اسکرین، کارڈ، بٹن اور میل/فی میل ایکسیپٹ کلرز (ایڈمن کنٹرول)'
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                isDirtyRef.current = true;
                pickTheme('classic-ivory');
                setDraftControls((prev) => ({
                  ...prev,
                  screenBgColor: '#FFFFFF',
                  cardBgColor: '#FFFFFF',
                  primaryBtnBgColor: '#0D0D10',
                  primaryBtnTextColor: '#FFFFFF',
                  secondaryBtnBgColor: '#FFFFFF',
                  secondaryBtnTextColor: '#0D0D10',
                  maleAcceptColor: '#2563EB',
                  femaleAcceptColor: '#EC4899',
                }));
              }}
              className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-ds-micro font-bold text-ds-text inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              {tr(lang, 'Reset White & Black', 'وائٹ اور بلیک ری سیٹ')}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                {
                  key: 'screenBgColor',
                  label: tr(lang, 'Screen Background', 'اسکرین بیک گراؤنڈ'),
                  fallback: '#FFFFFF',
                },
                {
                  key: 'cardBgColor',
                  label: tr(lang, 'Ride Card Color', 'کارڈ کلر'),
                  fallback: '#FFFFFF',
                },
                {
                  key: 'primaryBtnBgColor',
                  label: tr(lang, 'Black Button Fill', 'پرائمری بٹن کلر'),
                  fallback: '#0D0D10',
                },
                {
                  key: 'primaryBtnTextColor',
                  label: tr(lang, 'Black Button Text', 'پرائمری بٹن ٹیکسٹ'),
                  fallback: '#FFFFFF',
                },
                {
                  key: 'secondaryBtnBgColor',
                  label: tr(lang, 'White Button Fill', 'سیکنڈری بٹن کلر'),
                  fallback: '#FFFFFF',
                },
                {
                  key: 'secondaryBtnTextColor',
                  label: tr(lang, 'White Button Text', 'سیکنڈری بٹن ٹیکسٹ'),
                  fallback: '#0D0D10',
                },
                {
                  key: 'maleAcceptColor',
                  label: tr(lang, 'Male Accept (Blue)', 'میل ایکسیپٹ (بلو)'),
                  fallback: '#2563EB',
                },
                {
                  key: 'femaleAcceptColor',
                  label: tr(lang, 'Female Accept (Pink)', 'فی میل ایکسیپٹ (پنک)'),
                  fallback: '#EC4899',
                },
              ] as const
            ).map((field) => {
              const val = String(draftControls[field.key] || field.fallback);
              return (
                <label
                  key={field.key}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 flex items-center justify-between gap-2 cursor-pointer hover:border-zinc-400"
                >
                  <div className="min-w-0">
                    <div className="text-ds-micro font-bold text-ds-text truncate">{field.label}</div>
                    <div className="text-ds-2xs font-mono text-zinc-500 uppercase">{val}</div>
                  </div>
                  <input
                    type="color"
                    value={/^#[0-9A-Fa-f]{6}$/.test(val) ? val : field.fallback}
                    onChange={(e) => updateControl(field.key, e.target.value.toUpperCase())}
                    className="w-8 h-8 rounded-lg border border-zinc-300 cursor-pointer bg-transparent p-0 shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Home Page Design Selector (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-3 pt-2 border-t border-zinc-200">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <LayoutTemplate className="w-3.5 h-3.5 text-ds-gold" />
            {tr(lang, '2. Front Home Page Design (Admin Only)', '2. فرنٹ ہوم پیج ڈیزائن منتخب کریں (صرف ایڈمن)')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {HOME_LAYOUTS.map((hl) => {
              const selected = activeHome === hl.id;
              return (
                <button
                  key={hl.id}
                  type="button"
                  onClick={() => pickHome(hl.id)}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all space-y-2 ${
                    selected ? 'border-ds-gold bg-ds-gold/10' : 'border-zinc-200 hover:border-ds-gold/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">{lang === 'ur' ? hl.nameUr : hl.nameEn}</span>
                    {selected && <Check className="w-4 h-4 text-ds-gold" />}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? hl.descUr : hl.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Sign-In & Auth Card Style Selector (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-3 pt-2 border-t border-zinc-200">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-ds-gold" />
            {tr(lang, '3. Sign-In & Registration Sheet Style (Admin Only)', '3. سائن ان اور لاگ ان کارڈ اسٹائل (صرف ایڈمن)')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {AUTH_LAYOUTS.map((al) => {
              const selected = activeAuth === al.id;
              return (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => pickAuth(al.id)}
                  className={`p-3.5 rounded-2xl border-2 text-left transition-all space-y-2 ${
                    selected ? 'border-ds-gold bg-ds-gold/10' : 'border-zinc-200 hover:border-ds-gold/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">{lang === 'ur' ? al.nameUr : al.nameEn}</span>
                    {selected && <Check className="w-4 h-4 text-ds-gold" />}
                  </div>
                  <p className="text-ds-micro text-zinc-500 leading-snug">
                    {lang === 'ur' ? al.descUr : al.descEn}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. AI Assistant Master Controls (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-3 pt-4 border-t border-zinc-200">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Bot className="w-4 h-4 text-ds-gold" />
            {tr(lang, '4. AI Assistant Controls (ON / OFF)', '4. اے آئی اسسٹنٹ کنٹرولز (آن / آف)')}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <AdminToggleRow
              label={tr(lang, 'Global AI Assistant', 'مکمل اے آئی سسٹم (Global)')}
              desc={tr(lang, 'Master switch for AI Voice & Chat across website & apps', 'ویب سائٹ اور ایپس پر اے آئی وائس و چیٹ آن/آف کریں')}
              checked={draftControls.aiAssistantEnabled}
              onChange={(v) => updateControl('aiAssistantEnabled', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Passenger AI Copilot', 'مسافر اے آئی اسسٹنٹ')}
              desc={tr(lang, 'Allow AI ride booking help in Passenger Portal', 'مسافر ایپ میں اے آئی بُکنگ مددگار دکھائیں')}
              checked={draftControls.aiPassengerEnabled}
              onChange={(v) => updateControl('aiPassengerEnabled', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Pro Partner AI Copilot', 'ڈرائیور اے آئی اسسٹنٹ')}
              desc={tr(lang, 'Allow hands-free AI co-pilot in Driver Portal', 'ڈرائیور ایپ میں اے آئی وائس اور چیٹ دکھائیں')}
              checked={draftControls.aiPartnerEnabled}
              onChange={(v) => updateControl('aiPartnerEnabled', v)}
            />
          </div>
        </div>
      )}

      {/* 5. Welcome Hero Style, Custom Photo & Feature Visibility (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-4 pt-4 border-t border-zinc-200">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <ImagePlus className="w-4 h-4 text-ds-gold" />
            {tr(lang, '5. Welcome & Hero Page Studio + Photo Upload', '5. ویلکم / استقبالیہ پیج ڈیزائن اور تصویر سیٹنگ')}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setDraftControls((prev) => ({
                  ...prev,
                  welcomeHeroStyle: 'simple',
                  heroShowOverlayText: false,
                  heroShowServiceTiles: false,
                }));
              }}
              className={`p-3.5 rounded-2xl border-2 text-start transition-all space-y-1 ${
                draftControls.welcomeHeroStyle === 'simple'
                  ? 'border-ds-gold bg-ds-gold/10'
                  : 'border-zinc-200 hover:border-ds-gold/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ds-text">
                  {tr(lang, 'Clean Simple Entrance (Default)', 'سادہ اور صاف استقبالیہ ڈیزائن')}
                </span>
                {draftControls.welcomeHeroStyle === 'simple' && <Check className="w-4 h-4 text-ds-gold" />}
              </div>
              <p className="text-ds-micro text-zinc-500">
                {tr(lang, 'Unobstructed hero photo at top + clean Book Ride & Driver buttons.', 'اوپر صاف تصویر اور نیچے مسافر / ڈرائیور کے سادہ بٹن۔')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setDraftControls((prev) => ({
                  ...prev,
                  welcomeHeroStyle: 'poster',
                  heroShowOverlayText: true,
                  heroShowServiceTiles: true,
                  heroShowWebsiteButton: true,
                }));
              }}
              className={`p-3.5 rounded-2xl border-2 text-start transition-all space-y-1 ${
                draftControls.welcomeHeroStyle === 'poster'
                  ? 'border-ds-gold bg-ds-gold/10'
                  : 'border-zinc-200 hover:border-ds-gold/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ds-text">
                  {tr(lang, 'Royal Gold Poster Banner', 'رائل گولڈ پوسٹر بینر اسٹائل')}
                </span>
                {draftControls.welcomeHeroStyle === 'poster' && <Check className="w-4 h-4 text-ds-gold" />}
              </div>
              <p className="text-ds-micro text-zinc-500">
                {tr(lang, 'Black & Gold luxury poster with Pick & Drop, Ride Sharing, Fuel Sharing tiles.', 'سیاہ اور سنہری پوسٹر اسٹائل، سروس ٹائلز اور ویب سائٹ بٹن کے ساتھ۔')}
              </p>
            </button>
          </div>

          <div className="p-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-ds-text">
                  {tr(lang, 'Welcome / Auth Hero Banner Image', 'استقبالیہ اور لاگ ان بینر کی تصویر')}
                </div>
                <p className="text-ds-micro text-zinc-500">
                  {tr(lang, 'Upload a custom poster/car photo or choose a built-in preset.', 'اپنی مرضی کی تصویر اپ لوڈ کریں یا تیار شدہ پوسٹر منتخب کریں۔')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-bold cursor-pointer hover:bg-zinc-800 min-h-ds-touch-sm">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingHeroImg
                    ? tr(lang, 'Uploading...', 'اپ لوڈ ہو رہا ہے...')
                    : tr(lang, 'Upload Photo', 'تصویر اپ لوڈ کریں')}
                  <input type="file" accept="image/*" className="hidden" onChange={handleHeroFileSelect} />
                </label>
                <button
                  type="button"
                  onClick={() => updateControl('welcomeHeroImageUrl', '/assets/fleet/premium.webp')}
                  className="px-3 py-2 rounded-xl border border-ds-gold/60 bg-amber-50 text-ds-text text-xs font-bold hover:bg-amber-100 min-h-ds-touch-sm"
                >
                  {tr(lang, 'Use Gold Poster', 'گولڈ پوسٹر لگائیں')}
                </button>
                <button
                  type="button"
                  onClick={() => updateControl('welcomeHeroImageUrl', '')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-zinc-300 bg-white text-zinc-700 text-xs font-semibold hover:bg-zinc-100 min-h-ds-touch-sm"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tr(lang, 'Default Photo', 'اصل تصویر')}
                </button>
              </div>
            </div>

            {draftControls.welcomeHeroImageUrl && (
              <div className="flex items-center gap-3 p-2 rounded-xl bg-white border border-zinc-200">
                <img
                  src={draftControls.welcomeHeroImageUrl}
                  alt="Hero preview"
                  className="w-28 h-16 rounded-lg object-cover border border-zinc-200 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-ds-micro font-bold text-emerald-700">
                    {tr(lang, 'Custom Hero Image Selected', 'کسٹم تصویر منتخب ہے')}
                  </div>
                  <input
                    type="text"
                    value={draftControls.welcomeHeroImageUrl.startsWith('data:') ? '' : draftControls.welcomeHeroImageUrl}
                    onChange={(e) => updateControl('welcomeHeroImageUrl', e.target.value)}
                    placeholder={tr(lang, 'Uploaded photo active (or paste image URL)', 'اپ لوڈ شدہ تصویر فعال ہے (یا لنک درج کریں)')}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs bg-zinc-50 text-ds-text"
                  />
                </div>
              </div>
            )}
            {heroImgError && <p className="text-xs text-red-600 font-semibold">{heroImgError}</p>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <AdminToggleRow
              label={tr(lang, 'Legacy Welcome Hero Portal', 'پرانا ویلکم ہیرو پیج دکھائیں')}
              desc={tr(lang, 'OFF = 5-Slide Auto-Carousel Login (Default)', 'آف = نیا سلائیڈ سائن اِن؛ آن = پرانا ہیرو پیج')}
              checked={Boolean(draftControls.heroWelcomePortalEnabled) && draftHome !== 'onboarding'}
              onChange={(v) => {
                isDirtyRef.current = true;
                setDraftHome((prev) => (v ? (prev === 'onboarding' ? 'sovereign' : prev) : 'onboarding'));
                updateControl('heroWelcomePortalEnabled', v);
              }}
            />
            <AdminToggleRow
              label={tr(lang, 'Hero Headline Overlay', 'ہیرو تصویر پر عنوان ٹیکسٹ')}
              desc={tr(lang, '"Your Ride, Your Partner, Your Pakistan"', 'تصویر پر "Your Ride, Your Partner" ٹیکسٹ دکھائیں')}
              checked={draftControls.heroShowOverlayText}
              onChange={(v) => updateControl('heroShowOverlayText', v)}
            />
            <AdminToggleRow
              label={tr(lang, '3 Service Feature Tiles', '3 سروس باکس (پک اینڈ ڈراپ وغیرہ)')}
              desc={tr(lang, 'Show Pick & Drop, Ride Sharing & Fuel Sharing tiles', 'ویلکم پیج پر تین سروس کارڈز دکھائیں')}
              checked={draftControls.heroShowServiceTiles}
              onChange={(v) => updateControl('heroShowServiceTiles', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Visit Website Button', 'ویب سائٹ بٹن دکھائیں')}
              desc={tr(lang, 'Show Visit Website button on welcome entrance', 'استقبالیہ صفحے پر ویب سائٹ کا بٹن دکھائیں')}
              checked={draftControls.heroShowWebsiteButton}
              onChange={(v) => updateControl('heroShowWebsiteButton', v)}
            />
          </div>
        </div>
      )}

      {/* 6. Sign-In & Auth Section Controls (Super Admin Exclusive) */}
      {isAdminStudio && (
        <div className="space-y-3 pt-4 border-t border-zinc-200">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-ds-gold" />
            {tr(lang, '6. Sign-In & Removed Elements Controls (Admin Only)', '6. سائن اِن بٹن اور ہٹائے گئے آپشنز کا کنٹرول')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <AdminToggleRow
              label={tr(lang, 'Google Sign-In Button', 'گوگل (Google) لاگ اِن بٹن')}
              desc={tr(lang, 'Large prominent Google login option', 'نمایاں اور بڑے حروف والا گوگل سائن اِن بٹن')}
              checked={draftControls.authShowGoogle}
              onChange={(v) => updateControl('authShowGoogle', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Email & Password Login', 'ای میل اور پاس ورڈ لاگ اِن')}
              desc={tr(lang, 'Show Email & Password sign-in tab and form', 'ای میل اور پاس ورڈ سے لاگ اِن کا آپشن')}
              checked={draftControls.authShowEmail}
              onChange={(v) => updateControl('authShowEmail', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Phone SMS OTP Login', 'فون ایس ایم ایس (OTP) لاگ اِن')}
              desc={tr(lang, 'Show Phone OTP tab on sign-in card', 'موبائل نمبر او ٹی پی سے لاگ اِن ٹیب')}
              checked={draftControls.authShowPhoneOtp}
              onChange={(v) => updateControl('authShowPhoneOtp', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Require Phone & WhatsApp', 'فون اور واٹس ایپ نمبر لازمی کریں')}
              desc={tr(lang, 'Every user & driver MUST provide Mobile and WhatsApp numbers to enter', 'آن کرنے پر ہر مسافر اور ڈرائیور کے لیے موبائل اور واٹس ایپ نمبر لازمی ہو گا')}
              checked={Boolean(draftControls.authRequirePhoneAndWhatsapp)}
              onChange={(v) => updateControl('authRequirePhoneAndWhatsapp', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Facebook Sign-In (Coming Soon)', 'فیس بک بٹن (جلد آ رہا ہے)')}
              desc={tr(lang, 'Show Facebook Coming Soon button inside login', 'لاگ اِن کارڈ میں فیس بک کا بٹن دکھائیں')}
              checked={draftControls.authShowFacebookComingSoon}
              onChange={(v) => updateControl('authShowFacebookComingSoon', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Bottom "Coming Soon" Icons Strip', 'نیچے فیس بک / فون آئیکن پٹی')}
              desc={tr(lang, 'Restore Facebook & Phone circular icons footer', 'نیچے فیس بک اور فون کے آئیکنز دوبارہ دکھائیں')}
              checked={draftControls.authShowComingSoonFooter}
              onChange={(v) => updateControl('authShowComingSoonFooter', v)}
            />
            <AdminToggleRow
              label={tr(lang, 'Auth Banner Overlay Text', 'لاگ ان تصویر کے اوپر ٹیکسٹ')}
              desc={tr(lang, 'Show "PRO RIDER AI · Drive Smart" text over top photo', 'لاگ ان کے اوپر والی تصویر پر ہیڈنگ ٹیکسٹ دکھائیں')}
              checked={draftControls.authShowHeroBannerText}
              onChange={(v) => updateControl('authShowHeroBannerText', v)}
            />
          </div>
        </div>
      )}

      {/* Admin Global Sync Action Bar */}
      {isAdminStudio && onAdminApplyGlobal && (
        <div className="pt-4 border-t border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={forceGlobal}
              onChange={(e) => {
                isDirtyRef.current = true;
                setForceGlobal(e.target.checked);
              }}
              className="accent-[#D4A017] w-4 h-4"
            />
            <span>
              {tr(
                lang,
                'Apply & Sync across ALL Passengers, Pro Partners & Front Website immediately',
                'پوری ایپلیکیشن (مسافر، ڈرائیور اور فرنٹ ویب سائٹ) پر فوری طور پر لاگو کریں'
              )}
            </span>
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={handleGlobalSave}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-ds-gold-soft min-h-ds-touch shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            {saving
              ? tr(lang, 'Saving Controls...', 'محفوظ ہو رہا ہے...')
              : tr(lang, 'Save & Apply to Entire App', 'تمام سیٹنگز محفوظ اور لاگو کریں')}
          </button>
        </div>
      )}
    </div>
  );
};
