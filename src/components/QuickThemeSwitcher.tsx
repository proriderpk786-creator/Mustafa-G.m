import React, { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { AppThemeId, Language } from '../types';

interface FlagshipThemeOption {
  id: AppThemeId;
  nameEn: string;
  nameUr: string;
  subEn: string;
  subUr: string;
  bgHex: string;
  accentHex: string;
  ringHex: string;
}

const FLAGSHIP_THEMES: FlagshipThemeOption[] = [
  {
    id: 'classic-ivory',
    nameEn: 'Full Light',
    nameUr: 'لائٹ موڈ',
    subEn: 'Pure White · Crisp',
    subUr: 'سفید · صاف',
    bgHex: '#FFFFFF',
    accentHex: '#0D0D10',
    ringHex: '#A1A1AA',
  },
  {
    id: 'pearl-marble',
    nameEn: 'Golden',
    nameUr: 'گولڈن',
    subEn: 'Pearl · Royal Gold',
    subUr: 'سنہری · گولڈن',
    bgHex: '#F6F1E5',
    accentHex: '#C8941D',
    ringHex: '#E5BC46',
  },
  {
    id: 'obsidian-gold',
    nameEn: 'Dark Mode',
    nameUr: 'ڈارک موڈ',
    subEn: 'Pitch Black · Gold',
    subUr: 'بلیک · گولڈ',
    bgHex: '#07080B',
    accentHex: '#E5BC46',
    ringHex: '#F5D061',
  },
  {
    id: 'royal-navy',
    nameEn: 'Blue Dark',
    nameUr: 'بلیو ڈارک',
    subEn: 'Midnight · Electric Blue',
    subUr: 'گہرا نیوی · بلیو',
    bgHex: '#040B1B',
    accentHex: '#2563EB',
    ringHex: '#38BDF8',
  },
  {
    id: 'light-blue',
    nameEn: 'Light Blue',
    nameUr: 'لائٹ بلیو',
    subEn: 'Clean White · Royal Blue',
    subUr: 'سفید · رائل بلیو',
    bgHex: '#FFFFFF',
    accentHex: '#1D5CE5',
    ringHex: '#60A5FA',
  },
  {
    id: 'green-fresh',
    nameEn: 'Green Fresh',
    nameUr: 'گرین فریش',
    subEn: 'Clean White · Emerald',
    subUr: 'سفید · تازہ سبز',
    bgHex: '#FFFFFF',
    accentHex: '#16A34A',
    ringHex: '#4ADE80',
  },
];

interface QuickThemeSwitcherProps {
  lang: Language;
  /** Optional elevated floating circle style for Pro Lite map overlay */
  floating?: boolean;
}

export const QuickThemeSwitcher: React.FC<QuickThemeSwitcherProps> = ({ lang, floating = false }) => {
  const { themeId, setThemeId, isDark } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (ev: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activeTheme = FLAGSHIP_THEMES.find((t) => t.id === themeId);
  const activeAccent = activeTheme?.accentHex || (isDark ? '#E5BC46' : '#1D5CE5');

  const triggerClass = floating
    ? `pr-no-3d pr-no-recolor pr-pop-btn pointer-events-auto relative w-11 h-11 rounded-full flex items-center justify-center shrink-0 border transition-all cursor-pointer ${
        isDark
          ? 'bg-[#0C1426]/95 border-white/18 text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
          : 'bg-white/96 border-black/10 text-[#0F172A] shadow-[0_6px_18px_rgba(0,0,0,0.16)]'
      }`
    : `pr-no-3d pr-no-recolor pr-pop-btn relative w-9.5 h-9.5 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 border transition-all cursor-pointer ${
        themeId === 'royal-navy'
          ? 'bg-[#091836] border-[#38BDF8]/50 text-[#7DD3FC] shadow-[0_4px_14px_rgba(37,99,235,0.35)] hover:border-[#38BDF8]'
          : themeId === 'light-blue'
          ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D5CE5] shadow-xs hover:border-[#2563EB]'
          : themeId === 'green-fresh'
          ? 'bg-[#ECFDF3] border-[#86EFAC] text-[#15803D] shadow-xs hover:border-[#16A34A]'
          : isDark
          ? 'bg-[#141722] border-[#E5BC46]/55 text-[#F5D061] shadow-[0_4px_14px_rgba(0,0,0,0.45)] hover:border-[#F5D061]'
          : 'bg-white border-black/12 text-[#111318] shadow-xs hover:border-[#D4A017]'
      }`;

  return (
    <div ref={rootRef} className="relative pointer-events-auto shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={tr(lang, 'Change App Theme', 'ایپ کا تھیم بدلیں')}
        aria-expanded={open}
        title={tr(lang, 'Switch Theme', 'تھیم بدلیں')}
        className={triggerClass}
      >
        <Palette className="w-[18px] h-[18px] stroke-[2.2]" />
        {/* Crisp active theme color indicator dot */}
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B0D14] shadow-xs"
          style={{ backgroundColor: activeAccent }}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={tr(lang, 'Select Theme', 'تھیم منتخب کریں')}
          className={`pr-no-recolor absolute top-[calc(100%+0.55rem)] end-0 z-50 w-[236px] rounded-2xl p-2 border backdrop-blur-2xl shadow-[0_20px_48px_-12px_rgba(0,0,0,0.38)] ${
            isDark
              ? 'bg-[#0C111E]/96 border-white/14 text-white'
              : 'bg-white/98 border-black/10 text-[#0F172A]'
          }`}
        >
          <div className="px-2 pt-1 pb-2 flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.08]">
            <span className="text-[11px] font-extrabold uppercase tracking-wider opacity-75">
              {tr(lang, 'App Theme', 'ایپ تھیم')}
            </span>
            <span className="text-[10px] font-bold opacity-60">
              {tr(lang, '6 Styles', '6 اسٹائلز')}
            </span>
          </div>

          <div className="mt-1.5 space-y-1">
            {FLAGSHIP_THEMES.map((item) => {
              const selected = themeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setThemeId(item.id);
                    setOpen(false);
                  }}
                  className={`pr-no-3d w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-start transition-all cursor-pointer ${
                    selected
                      ? isDark
                        ? 'bg-white/12 ring-1 ring-white/25'
                        : 'bg-black/[0.05] ring-1 ring-black/12'
                      : isDark
                      ? 'hover:bg-white/[0.07]'
                      : 'hover:bg-black/[0.035]'
                  }`}
                >
                  {/* Split Two-Tone Swatch Preview */}
                  <span
                    aria-hidden="true"
                    className="relative w-8 h-8 rounded-full shrink-0 overflow-hidden border shadow-xs flex items-center justify-center"
                    style={{
                      backgroundColor: item.bgHex,
                      borderColor: item.ringHex,
                    }}
                  >
                    <span
                      className="w-4 h-4 rounded-full shadow-xs"
                      style={{ backgroundColor: item.accentHex }}
                    />
                  </span>

                  <div className="min-w-0 flex-1">
                    <span className="block text-[13px] font-extrabold leading-tight truncate">
                      {lang === 'ur' ? item.nameUr : item.nameEn}
                    </span>
                    <span className="block text-[10.5px] font-medium opacity-65 truncate mt-0.5">
                      {lang === 'ur' ? item.subUr : item.subEn}
                    </span>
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
  );
};
