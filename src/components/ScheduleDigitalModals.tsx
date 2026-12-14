import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Minus,
  Plus,
  Smartphone,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr, trDay } from '../i18n/translations';
import type { Language } from '../types';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const CALENDAR_HEADERS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortDisplayDate(iso: string, lang: Language): string {
  if (!iso) return tr(lang, 'Pick date', 'تاریخ چنیں');
  const parts = iso.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return iso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const monShort = MONTH_NAMES[d.getMonth()]?.slice(0, 3) || '';
  return `${d.getDate()} ${monShort} ${d.getFullYear()}`;
}

const UNIFIED_OVERLAY_CLS =
  'fixed inset-0 z-[9995] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4';
const UNIFIED_CARD_CLS =
  'pr-preserve-light pr-no-3d w-full sm:max-w-[25rem] h-[min(86dvh,38rem)] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#E5C158] overflow-hidden bg-white text-[#0D0D10]';
const UNIFIED_HEADER_CLS =
  'pr-no-recolor px-5 py-4 flex items-center justify-between border-b border-[#D4A017]/40 shrink-0 bg-[#0D0D10] text-white';
const UNIFIED_BODY_CLS = 'flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-white';
const UNIFIED_FOOTER_CLS =
  'px-4 sm:px-5 py-3.5 border-t border-[#E5DECD] bg-[#FAF7F2] flex items-center justify-between gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]';
const UNIFIED_CANCEL_BTN_CLS =
  'pr-no-3d px-4 py-3 rounded-xl border border-zinc-300 bg-white text-zinc-700 font-bold text-xs sm:text-sm whitespace-nowrap';
const UNIFIED_CONFIRM_BTN_CLS =
  'pr-no-3d pr-no-recolor ml-auto min-w-[9.5rem] px-6 py-3 rounded-xl font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-sm bg-[#0D0D10] text-[#F4C430] shadow-md active:scale-[0.98]';

interface DigitalDaysModalProps {
  lang: Language;
  selectedPackageDays: number;
  travelDays: string[];
  onSelectPreset: (daysCount: number, daysList: string[]) => void;
  onToggleDay: (day: string) => void;
  onClose: () => void;
}

export const DigitalDaysModal: React.FC<DigitalDaysModalProps> = ({
  lang,
  selectedPackageDays,
  travelDays,
  onSelectPreset,
  onToggleDay,
  onClose,
}) => {
  const [initialSnapshot] = useState(() => ({
    days: selectedPackageDays,
    list: [...travelDays],
  }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCancel = () => {
    onSelectPreset(initialSnapshot.days, initialSnapshot.list);
    onClose();
  };

  const presets = [
    {
      days: 22,
      title: tr(lang, '22 Days', '22 دن'),
      range: tr(lang, 'Mon – Fri', 'پیر تا جمعہ'),
      freq: tr(lang, '5d / wk', '5 دن / ہفتہ'),
      list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    },
    {
      days: 26,
      title: tr(lang, '26 Days', '26 دن'),
      range: tr(lang, 'Mon – Sat', 'پیر تا ہفتہ'),
      freq: tr(lang, '6d / wk', '6 دن / ہفتہ'),
      list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
    {
      days: 30,
      title: tr(lang, '30 Days', '30 دن'),
      range: tr(lang, 'Full Week', 'پورا ہفتہ'),
      freq: tr(lang, '7d / wk', '7 دن / ہفتہ'),
      list: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
  ];

  return (
    <div className={UNIFIED_OVERLAY_CLS} onClick={handleCancel}>
      <div className={UNIFIED_CARD_CLS} onClick={(e) => e.stopPropagation()}>
        <div className={UNIFIED_HEADER_CLS}>
          <div className="flex items-center gap-2.5 min-w-0">
            <CalendarDays className="w-5 h-5 text-[#F4C430] shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-[#F4C430] truncate">
              {tr(lang, 'Travel Days & Package', 'سفر کے دن اور پیکیج')}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close"
            className="pr-no-3d w-9 h-9 rounded-full flex items-center justify-center bg-white/10 text-zinc-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${UNIFIED_BODY_CLS} space-y-4`}>
          <div
            className="rounded-2xl px-4 py-3 border flex items-center justify-between gap-2"
            style={{ backgroundColor: '#FFFBEB', borderColor: '#E5C158', color: '#0D0D10' }}
          >
            <div className="min-w-0">
              <span className="block text-ds-micro font-bold uppercase tracking-wider" style={{ color: '#8A5D05' }}>
                {tr(lang, 'Selected Schedule', 'منتخب شدہ شیڈول')}
              </span>
              <span className="block text-sm font-extrabold mt-0.5 truncate">
                {selectedPackageDays} {tr(lang, 'Days', 'دن')} · {travelDays.map((d) => trDay(lang, d)).join(', ')}
              </span>
            </div>
            <span
              className="shrink-0 font-mono text-xs font-extrabold px-2.5 py-1 rounded-full"
              style={{ backgroundColor: '#0D0D10', color: '#F4C430' }}
            >
              {travelDays.length}/7
            </span>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-extrabold uppercase tracking-wide" style={{ color: '#3F3F46' }}>
              {tr(lang, 'Choose Monthly Package', 'ماہانہ پیکیج منتخب کریں')}
            </p>
            {presets.map((p) => {
              const active = selectedPackageDays === p.days;
              return (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => onSelectPreset(p.days, p.list)}
                  className="pr-no-3d w-full px-4 py-3 rounded-2xl border-2 flex items-center justify-between gap-2 text-start transition-colors"
                  style={{
                    backgroundColor: active ? '#0D0D10' : '#FAF9F5',
                    borderColor: active ? '#D4A017' : '#D6CFC0',
                    color: active ? '#FFFFFF' : '#0D0D10',
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="font-mono font-extrabold text-base tabular-nums whitespace-nowrap"
                        style={{ color: active ? '#F4C430' : '#0D0D10' }}
                      >
                        {p.title}
                      </span>
                      <span
                        className="text-xs font-bold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: active ? 'rgba(244,196,48,0.18)' : '#ECE7DA',
                          color: active ? '#F4C430' : '#3F3F46',
                        }}
                      >
                        {p.freq}
                      </span>
                    </div>
                    <span
                      className="block text-xs font-bold mt-1"
                      style={{ color: active ? '#E4E4E7' : '#52525B' }}
                    >
                      {p.range}
                    </span>
                  </div>
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: active ? '#F4C430' : '#FFFFFF',
                      borderColor: active ? '#F4C430' : '#D4D4D8',
                      color: '#0D0D10',
                    }}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-1">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-extrabold uppercase tracking-wide" style={{ color: '#3F3F46' }}>
                {tr(lang, 'Customize Weekdays', 'ہفتے کے دن منتخب کریں')}
              </p>
              <span className="text-ds-micro font-bold" style={{ color: '#8A5D05' }}>
                {tr(lang, 'Tap to toggle', 'آن / آف کریں')}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {WEEK_DAYS.map((day) => {
                const active = travelDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onToggleDay(day)}
                    className="pr-no-3d min-h-ds-touch-md px-2 py-2 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 border-2 transition-colors"
                    style={{
                      backgroundColor: active ? '#0D0D10' : '#FFFFFF',
                      borderColor: active ? '#D4A017' : '#D6CFC0',
                      color: active ? '#F4C430' : '#3F3F46',
                    }}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" />}
                    <span>{lang === 'ur' ? trDay(lang, day) : day}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className={UNIFIED_FOOTER_CLS}>
          <button type="button" onClick={handleCancel} className={UNIFIED_CANCEL_BTN_CLS}>
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button type="button" onClick={onClose} className={UNIFIED_CONFIRM_BTN_CLS}>
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{tr(lang, 'Confirm Days', 'دن کنفرم کریں')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DigitalCalendarModalProps {
  lang: Language;
  value: string;
  onSelect: (isoDate: string) => void;
  onClose: () => void;
}

export const DigitalCalendarModal: React.FC<DigitalCalendarModalProps> = ({
  lang,
  value,
  onSelect,
  onClose,
}) => {
  const { layoutConfig } = useTheme();
  const isDarkGoldGrid = layoutConfig.calendarLayout === 'dark_gold_grid';
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayIso = useMemo(() => formatIsoDate(today), [today]);

  const [pendingIso, setPendingIso] = useState<string>(() => value || todayIso);

  const initialDate = useMemo(() => {
    const src = pendingIso || value;
    if (src) {
      const p = src.split('-').map((n) => Number.parseInt(n, 10));
      if (p.length === 3 && !p.some((n) => Number.isNaN(n))) {
        return new Date(p[0], p[1] - 1, 1);
      }
    }
    return new Date(today.getFullYear(), today.getMonth(), 1);
  }, [pendingIso, value, today]);

  const [viewMonth, setViewMonth] = useState<Date>(initialDate);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const calendarCells = useMemo(() => {
    const y = viewMonth.getFullYear();
    const m = viewMonth.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const cells: Array<{ day: number; iso: string; disabled: boolean } | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const cellDate = new Date(y, m, d);
      const iso = formatIsoDate(cellDate);
      cells.push({
        day: d,
        iso,
        disabled: cellDate.getTime() < today.getTime(),
      });
    }
    return cells;
  }, [viewMonth, today]);

  const handleShortcut = (iso: string) => {
    setPendingIso(iso);
    const p = iso.split('-').map((n) => Number.parseInt(n, 10));
    if (p.length === 3 && !p.some((n) => Number.isNaN(n))) {
      setViewMonth(new Date(p[0], p[1] - 1, 1));
    }
  };

  const handleConfirm = () => {
    onSelect(pendingIso || todayIso);
    onClose();
  };

  const tomorrowIso = useMemo(() => {
    const t = new Date(today);
    t.setDate(t.getDate() + 1);
    return formatIsoDate(t);
  }, [today]);

  const nextMonIso = useMemo(() => {
    const t = new Date(today);
    const dow = t.getDay();
    const add = dow === 0 ? 8 : dow === 1 ? 7 : (8 - dow) % 7;
    t.setDate(t.getDate() + add);
    return formatIsoDate(t);
  }, [today]);

  if (isDarkGoldGrid) {
    return (
      <div className={UNIFIED_OVERLAY_CLS} onClick={onClose}>
        <div
          className="pr-no-recolor pr-no-3d w-full sm:max-w-[26.5rem] h-[min(88dvh,42rem)] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#D4A017]/55 overflow-hidden bg-[#070709] text-white"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Dark Gold Header */}
          <div className="px-5 pt-4 pb-3 border-b-2 border-[#F4C430]/75 flex items-center justify-between gap-2 shrink-0 bg-[#070709]">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl border border-[#D4A017]/75 bg-[#0F1014] flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5 text-[#F4C430]" />
              </span>
              <div className="min-w-0">
                <span className="block text-base sm:text-lg font-extrabold tracking-wide text-[#F4C430] truncate">
                  {tr(lang, 'Select Start Date', 'آغاز کی تاریخ منتخب کریں')}
                </span>
                <span className="block text-xs font-medium text-zinc-300 truncate">
                  {pendingIso ? formatShortDisplayDate(pendingIso, lang) : tr(lang, 'Tap any date below', 'نیچے سے تاریخ منتخب کریں')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="pr-no-3d w-10 h-10 rounded-xl border border-[#D4A017]/75 bg-[#0F1014] text-[#F4C430] flex items-center justify-center shrink-0 hover:bg-[#191B22]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#070709]">
            {/* 3 Shortcut Boxes */}
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'today', label: tr(lang, 'Today', 'آج'), iso: todayIso },
                { id: 'tomorrow', label: tr(lang, 'Tomorrow', 'کل'), iso: tomorrowIso },
                { id: 'next_mon', label: tr(lang, 'Next Mon', 'اگلا پیر'), iso: nextMonIso },
              ].map((q) => {
                const active = pendingIso === q.iso;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleShortcut(q.iso)}
                    className={`pr-no-3d min-h-[3.5rem] py-2.5 px-2 rounded-xl text-xs sm:text-sm font-extrabold border whitespace-nowrap transition-all ${
                      active
                        ? 'bg-[#F4C430] border-[#F4C430] text-[#070709] shadow-[0_0_16px_rgba(244,196,48,0.4)]'
                        : 'bg-[#0B0C10] border-[#D4A017]/55 text-white hover:border-[#F4C430]'
                    }`}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>

            {/* Month Selector */}
            <div className="flex items-center justify-between px-0.5">
              <button
                type="button"
                onClick={() =>
                  setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
                }
                className="pr-no-3d w-10 h-10 rounded-xl border border-[#D4A017]/70 bg-[#0B0C10] text-[#F4C430] flex items-center justify-center hover:bg-[#161820]"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="font-display font-extrabold text-base sm:text-lg text-[#F4C430] tracking-tight tabular-nums">
                {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
              </span>
              <button
                type="button"
                onClick={() =>
                  setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
                }
                className="pr-no-3d w-10 h-10 rounded-xl border border-[#D4A017]/70 bg-[#0B0C10] text-[#F4C430] flex items-center justify-center hover:bg-[#161820]"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* 7-Column Rectangular Gold-Bordered Grid */}
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {CALENDAR_HEADERS.map((h) => (
                <span
                  key={h}
                  className="h-9 rounded-lg border border-[#D4A017]/45 bg-[#0B0C10] text-xs font-mono font-extrabold text-[#F4C430] flex items-center justify-center"
                >
                  {h}
                </span>
              ))}
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return (
                    <span
                      key={`e-${idx}`}
                      className="h-11 rounded-lg border border-[#D4A017]/20 bg-[#090A0D]"
                    />
                  );
                }
                const isSelected = pendingIso === cell.iso;
                const isToday = cell.iso === todayIso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={cell.disabled}
                    onClick={() => setPendingIso(cell.iso)}
                    className={`pr-no-3d h-11 rounded-lg font-mono text-sm font-black tabular-nums flex items-center justify-center transition-all disabled:opacity-25 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-[#F4C430] text-[#070709] border-2 border-[#FFF3B0] shadow-[0_0_18px_rgba(244,196,48,0.65)] scale-[1.03]'
                        : isToday
                        ? 'bg-[#171408] text-[#F4C430] border border-[#F4C430]'
                        : 'bg-[#0B0C10] text-white border border-[#D4A017]/45 hover:border-[#F4C430]'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-white/10 bg-[#070709] flex items-center justify-between gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="pr-no-3d px-4 py-3 rounded-2xl border border-white/20 bg-[#12141B] text-zinc-300 font-bold text-xs sm:text-sm whitespace-nowrap"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="pr-no-3d pr-no-recolor ml-auto min-w-[10.5rem] px-6 py-3 rounded-2xl bg-[#F4C430] hover:bg-[#FFD84D] text-[#070709] font-black text-sm inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_rgba(244,196,48,0.3)] active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{tr(lang, 'Confirm Date', 'تاریخ کنفرم کریں')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={UNIFIED_OVERLAY_CLS} onClick={onClose}>
      <div className={UNIFIED_CARD_CLS} onClick={(e) => e.stopPropagation()}>
        <div className={UNIFIED_HEADER_CLS}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-5 h-5 text-[#F4C430] shrink-0" />
            <div className="min-w-0">
              <span className="block text-sm font-extrabold tracking-wide text-[#F4C430] truncate">
                {tr(lang, 'Select Start Date', 'آغاز کی تاریخ منتخب کریں')}
              </span>
              <span className="block text-xs font-semibold text-zinc-300 truncate">
                {pendingIso ? formatShortDisplayDate(pendingIso, lang) : tr(lang, 'Tap any date below', 'نیچے سے تاریخ منتخب کریں')}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pr-no-3d w-9 h-9 rounded-full flex items-center justify-center bg-white/10 text-zinc-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${UNIFIED_BODY_CLS} space-y-4`}>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'today', label: tr(lang, 'Today', 'آج'), iso: todayIso },
              { id: 'tomorrow', label: tr(lang, 'Tomorrow', 'کل'), iso: tomorrowIso },
              { id: 'next_mon', label: tr(lang, 'Next Mon', 'اگلا پیر'), iso: nextMonIso },
            ].map((q) => {
              const active = pendingIso === q.iso;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleShortcut(q.iso)}
                  className="pr-no-3d min-h-ds-touch py-2.5 px-2 rounded-2xl text-xs font-extrabold border-2 whitespace-nowrap"
                  style={{
                    backgroundColor: active ? '#0D0D10' : '#F6F4EE',
                    borderColor: active ? '#D4A017' : '#DFD8C8',
                    color: active ? '#F4C430' : '#0D0D10',
                  }}
                >
                  {q.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between px-1 py-0.5">
            <button
              type="button"
              onClick={() =>
                setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
              }
              className="pr-no-3d w-10 h-10 rounded-2xl flex items-center justify-center border-2"
              style={{ borderColor: '#DFD8C8', backgroundColor: '#FAF9F5', color: '#0D0D10' }}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="font-mono font-extrabold text-base tabular-nums">
              {MONTH_NAMES[viewMonth.getMonth()]} {viewMonth.getFullYear()}
            </span>
            <button
              type="button"
              onClick={() =>
                setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
              }
              className="pr-no-3d w-10 h-10 rounded-2xl flex items-center justify-center border-2"
              style={{ borderColor: '#DFD8C8', backgroundColor: '#FAF9F5', color: '#0D0D10' }}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center">
            {CALENDAR_HEADERS.map((h) => (
              <span key={h} className="text-xs font-mono font-extrabold py-1" style={{ color: '#52525B' }}>
                {h}
              </span>
            ))}
            {calendarCells.map((cell, idx) => {
              if (!cell) return <span key={`e-${idx}`} className="h-10" />;
              const isSelected = pendingIso === cell.iso;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={cell.disabled}
                  onClick={() => setPendingIso(cell.iso)}
                  className="pr-no-3d h-10 rounded-xl font-mono text-sm font-extrabold tabular-nums flex items-center justify-center transition-colors disabled:opacity-25 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: isSelected ? '#0D0D10' : isToday ? '#FEF3C7' : '#FAF9F5',
                    color: isSelected ? '#F4C430' : '#0D0D10',
                    border: isSelected
                      ? '2px solid #D4A017'
                      : isToday
                      ? '2px solid #D4A017'
                      : '1px solid #ECE7DA',
                  }}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>

        <div className={UNIFIED_FOOTER_CLS}>
          <button type="button" onClick={onClose} className={UNIFIED_CANCEL_BTN_CLS}>
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button type="button" onClick={handleConfirm} className={UNIFIED_CONFIRM_BTN_CLS}>
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{tr(lang, 'Confirm Date', 'تاریخ کنفرم کریں')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DigitalSeatsModalProps {
  lang: Language;
  seats: number;
  onSelect: (count: number) => void;
  onClose: () => void;
}

export const DigitalSeatsModal: React.FC<DigitalSeatsModalProps> = ({
  lang,
  seats,
  onSelect,
  onClose,
}) => {
  const [pendingSeats, setPendingSeats] = useState<number>(() => Math.max(1, seats || 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleConfirm = () => {
    onSelect(pendingSeats);
    onClose();
  };

  return (
    <div className={UNIFIED_OVERLAY_CLS} onClick={onClose}>
      <div className={UNIFIED_CARD_CLS} onClick={(e) => e.stopPropagation()}>
        <div className={UNIFIED_HEADER_CLS}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-5 h-5 text-[#F4C430] shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-[#F4C430] truncate">
              {tr(lang, 'Select Seats Needed', 'سیٹوں کی تعداد منتخب کریں')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pr-no-3d w-9 h-9 rounded-full flex items-center justify-center bg-white/10 text-zinc-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${UNIFIED_BODY_CLS} space-y-4 flex flex-col justify-center`}>
          <div
            className="rounded-2xl px-4 py-3 border flex items-center justify-between"
            style={{ backgroundColor: '#FFFBEB', borderColor: '#E5C158', color: '#0D0D10' }}
          >
            <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: '#8A5D05' }}>
              {tr(lang, 'Selected Seats', 'منتخب سیٹیں')}
            </span>
            <span className="font-mono font-extrabold text-base tabular-nums">
              {pendingSeats} {pendingSeats === 1 ? tr(lang, 'Seat', 'سیٹ') : tr(lang, 'Seats', 'سیٹیں')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {[1, 2, 3, 4, 5, 6].map((n) => {
              const active = pendingSeats === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPendingSeats(n)}
                  className="pr-no-3d h-16 rounded-2xl border-2 font-mono font-extrabold text-lg tabular-nums flex flex-col items-center justify-center leading-tight"
                  style={{
                    backgroundColor: active ? '#0D0D10' : '#F7F6F2',
                    borderColor: active ? '#D4A017' : '#E5E0D4',
                    color: active ? '#F4C430' : '#0D0D10',
                  }}
                >
                  <span>{n}</span>
                  <span
                    className="text-ds-3xs font-sans font-bold"
                    style={{ color: active ? '#D4D4D8' : '#71717A' }}
                  >
                    {n === 1 ? tr(lang, 'Seat', 'سیٹ') : tr(lang, 'Seats', 'سیٹیں')}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="flex items-center justify-between px-4 py-3 rounded-2xl border"
            style={{ backgroundColor: '#FAF9F5', borderColor: '#E5E0D4' }}
          >
            <span className="text-xs font-bold" style={{ color: '#3F3F46' }}>
              {tr(lang, 'Group / Van Seats', 'مزید سیٹیں (وین/کوسٹر)')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingSeats((s) => Math.max(1, s - 1))}
                className="pr-no-3d w-9 h-9 rounded-xl border flex items-center justify-center"
                style={{ borderColor: '#D4D4D8', backgroundColor: '#FFFFFF', color: '#0D0D10' }}
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="font-mono font-extrabold text-base w-8 text-center tabular-nums">
                {pendingSeats}
              </span>
              <button
                type="button"
                onClick={() => setPendingSeats((s) => Math.min(28, s + 1))}
                className="pr-no-3d w-9 h-9 rounded-xl border flex items-center justify-center"
                style={{ borderColor: '#D4D4D8', backgroundColor: '#FFFFFF', color: '#0D0D10' }}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-xs text-center font-semibold" style={{ color: '#9A6E08' }}>
            {tr(lang, '3 or more seats automatically get 5% multi-seat discount.', '3 یا زیادہ سیٹوں پر خودکار 5% رعایت ملتی ہے۔')}
          </p>
        </div>

        <div className={UNIFIED_FOOTER_CLS}>
          <button type="button" onClick={onClose} className={UNIFIED_CANCEL_BTN_CLS}>
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button type="button" onClick={handleConfirm} className={UNIFIED_CONFIRM_BTN_CLS}>
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>
              {tr(
                lang,
                `Confirm ${pendingSeats} ${pendingSeats === 1 ? 'Seat' : 'Seats'}`,
                `${pendingSeats} سیٹ کنفرم کریں`
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DigitalPaymentModalProps {
  lang: Language;
  value: 'cash' | 'wallet' | 'jazzcash_easypaisa';
  onSelect: (method: 'cash' | 'wallet' | 'jazzcash_easypaisa') => void;
  onClose: () => void;
}

export const DigitalPaymentModal: React.FC<DigitalPaymentModalProps> = ({
  lang,
  value,
  onSelect,
  onClose,
}) => {
  const [pendingMethod, setPendingMethod] = useState<'cash' | 'wallet' | 'jazzcash_easypaisa'>(value);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const options = [
    {
      id: 'cash' as const,
      title: tr(lang, 'Cash Settlement', 'نقد ادائیگی (Cash)'),
      subtitle: tr(lang, 'Pay driver directly in cash · No fees', 'ڈرائیور کو براہ راست نقد ادائیگی'),
      Icon: Banknote,
    },
    {
      id: 'jazzcash_easypaisa' as const,
      title: tr(lang, 'JazzCash / EasyPaisa', 'جاز کیش / ایزی پیسہ'),
      subtitle: tr(lang, 'Mobile wallet or bank transfer', 'موبائل والٹ یا بینک ٹرانسفر'),
      Icon: Smartphone,
    },
    {
      id: 'wallet' as const,
      title: tr(lang, 'PRO RIDER Wallet', 'پرو رائیڈر والٹ'),
      subtitle: tr(lang, 'Pay from in-app wallet balance', 'ایپ والٹ بیلنس سے ادائیگی'),
      Icon: Wallet,
    },
  ];

  const handleConfirm = () => {
    onSelect(pendingMethod);
    onClose();
  };

  return (
    <div className={UNIFIED_OVERLAY_CLS} onClick={onClose}>
      <div className={UNIFIED_CARD_CLS} onClick={(e) => e.stopPropagation()}>
        <div className={UNIFIED_HEADER_CLS}>
          <div className="flex items-center gap-2.5 min-w-0">
            <CreditCard className="w-5 h-5 text-[#F4C430] shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-[#F4C430] truncate">
              {tr(lang, 'Payment Method', 'ادائیگی کا طریقہ')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pr-no-3d w-9 h-9 rounded-full flex items-center justify-center bg-white/10 text-zinc-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${UNIFIED_BODY_CLS} space-y-3 flex flex-col justify-center`}>
          {options.map(({ id, title, subtitle, Icon }) => {
            const active = pendingMethod === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setPendingMethod(id)}
                className="pr-no-3d w-full px-4 py-4 rounded-2xl border-2 flex items-center justify-between gap-3 text-start transition-colors"
                style={{
                  backgroundColor: active ? '#0D0D10' : '#F8F7F3',
                  borderColor: active ? '#D4A017' : '#E7E2D6',
                  color: active ? '#FFFFFF' : '#0D0D10',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: active ? 'rgba(244,196,48,0.18)' : '#FCE89C',
                      color: active ? '#F4C430' : '#785300',
                    }}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm font-extrabold">{title}</span>
                    <span
                      className="block text-xs mt-0.5 leading-snug"
                      style={{ color: active ? '#D4D4D8' : '#71717A' }}
                    >
                      {subtitle}
                    </span>
                  </div>
                </div>
                <span
                  className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: active ? '#F4C430' : '#E4E4E7',
                    color: '#0D0D10',
                  }}
                >
                  {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className={UNIFIED_FOOTER_CLS}>
          <button type="button" onClick={onClose} className={UNIFIED_CANCEL_BTN_CLS}>
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button type="button" onClick={handleConfirm} className={UNIFIED_CONFIRM_BTN_CLS}>
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{tr(lang, 'Confirm Payment', 'ادائیگی کنفرم کریں')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface TripDirectionRequiredModalProps {
  lang: Language;
  onChoose: (isTwoWay: boolean) => void;
  onClose: () => void;
}

export const TripDirectionRequiredModal: React.FC<TripDirectionRequiredModalProps> = ({
  lang,
  onChoose,
  onClose,
}) => {
  const { layoutConfig } = useTheme();
  const isDarkGoldGlow = layoutConfig.tripTypeLayout === 'dark_gold_glow';
  const [pendingIsTwoWay, setPendingIsTwoWay] = useState<boolean>(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleConfirm = () => {
    onChoose(pendingIsTwoWay);
  };

  if (isDarkGoldGlow) {
    return (
      <div className={`${UNIFIED_OVERLAY_CLS} z-[9996]`} onClick={onClose}>
        <div
          className="pr-no-recolor pr-no-3d w-full sm:max-w-[26rem] h-[min(86dvh,38rem)] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#D4A017]/50 overflow-hidden bg-[#14161D] text-white"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Dark Header */}
          <div className="px-5 py-4 flex items-center justify-between border-b border-white/10 shrink-0 bg-[#14161D]">
            <div className="flex items-center gap-2.5 min-w-0">
              <ArrowLeftRight className="w-5 h-5 text-[#F4C430] shrink-0" />
              <span className="text-base font-extrabold tracking-wide text-[#F4C430] truncate">
                {tr(lang, 'Select Trip Type First', 'پہلے ٹرپ کی قسم منتخب کریں')}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="pr-no-3d w-9 h-9 rounded-xl border border-[#D4A017]/60 bg-[#0B0C10] text-[#F4C430] flex items-center justify-center shrink-0 hover:bg-[#1E212B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 flex flex-col justify-center bg-[#14161D]">
            <p className="text-sm font-bold leading-relaxed text-zinc-100">
              {tr(
                lang,
                'Please choose whether you need a 2-Way (Return Trip) or a 1-Way trip before continuing.',
                'آگے بڑھنے سے پہلے براہِ کرم منتخب کریں کہ آپ کو ٹو وے (ریٹرن ٹرپ) چاہیے یا ون وے (یک طرفہ)۔'
              )}
            </p>

            <div className="space-y-3.5">
              {[
                {
                  isTwoWay: true,
                  title: tr(lang, '2-Way (Return Trip)', 'دو طرفہ (2-Way / ریٹرن ٹرپ)'),
                  desc: tr(lang, 'Both Pickup & Return Drop-off', 'صبح پک اپ اور واپسی ڈراپ آف دونوں'),
                  Icon: ArrowLeftRight,
                },
                {
                  isTwoWay: false,
                  title: tr(lang, '1-Way Trip', 'یک طرفہ (1-Way)'),
                  desc: tr(lang, 'Single direction pickup to drop-off', 'صرف ایک طرف کا سفر (پک اپ تا ڈراپ آف)'),
                  Icon: ArrowRight,
                },
              ].map(({ isTwoWay, title, desc, Icon }) => {
                const active = pendingIsTwoWay === isTwoWay;
                return (
                  <button
                    key={isTwoWay ? 'two' : 'one'}
                    type="button"
                    onClick={() => setPendingIsTwoWay(isTwoWay)}
                    className={`pr-no-3d w-full px-4 py-5 rounded-2xl border-2 flex items-center justify-between gap-3 text-start transition-all ${
                      active
                        ? 'bg-[#090A0D] border-[#F4C430] shadow-[0_0_24px_rgba(244,196,48,0.42)]'
                        : 'bg-[#1B1E27] border-white/15 hover:border-[#F4C430]/50'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-[#F4C430] text-[#090A0D]'
                            : 'bg-[#12141A] border border-[#D4A017]/60 text-[#F4C430]'
                        }`}
                      >
                        <Icon className="w-5 h-5 stroke-[2.25]" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-base font-extrabold text-white leading-tight">
                          {title}
                        </span>
                        <span className="block text-xs text-zinc-300 mt-1">
                          {desc}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-white/10 bg-[#0E1015] flex items-center justify-between gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="pr-no-3d px-4 py-3 rounded-2xl border border-white/20 bg-[#181B24] text-zinc-300 font-bold text-xs sm:text-sm whitespace-nowrap"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="pr-no-3d pr-no-recolor ml-auto min-w-[10.5rem] px-6 py-3 rounded-2xl bg-[#F4C430] hover:bg-[#FFD84D] text-[#070709] font-black text-sm inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_rgba(244,196,48,0.28)] active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{tr(lang, 'Confirm Trip', 'ٹرپ کنفرم کریں')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${UNIFIED_OVERLAY_CLS} z-[9996]`} onClick={onClose}>
      <div className={UNIFIED_CARD_CLS} onClick={(e) => e.stopPropagation()}>
        <div className={UNIFIED_HEADER_CLS}>
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowLeftRight className="w-5 h-5 text-[#F4C430] shrink-0" />
            <span className="text-sm font-extrabold tracking-wide text-[#F4C430] truncate">
              {tr(lang, 'Select Trip Type First', 'پہلے ٹرپ کی قسم منتخب کریں')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pr-no-3d w-9 h-9 rounded-full flex items-center justify-center bg-white/10 text-zinc-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`${UNIFIED_BODY_CLS} space-y-4 flex flex-col justify-center`}>
          <p className="text-sm font-bold leading-relaxed" style={{ color: '#27272A' }}>
            {tr(
              lang,
              'Please choose whether you need a 2-Way (Return Trip) or a 1-Way trip before continuing.',
              'آگے بڑھنے سے پہلے براہِ کرم منتخب کریں کہ آپ کو ٹو وے (ریٹرن ٹرپ) چاہیے یا ون وے (یک طرفہ)۔'
            )}
          </p>

          <div className="space-y-3">
            {[
              {
                isTwoWay: true,
                title: tr(lang, '2-Way (Return Trip)', 'دو طرفہ (2-Way / ریٹرن ٹرپ)'),
                desc: tr(lang, 'Both Pickup & Return Drop-off', 'صبح پک اپ اور واپسی ڈراپ آف دونوں'),
                Icon: ArrowLeftRight,
              },
              {
                isTwoWay: false,
                title: tr(lang, '1-Way Trip', 'یک طرفہ (1-Way)'),
                desc: tr(lang, 'Single direction pickup to drop-off', 'صرف ایک طرف کا سفر (پک اپ تا ڈراپ آف)'),
                Icon: ArrowRight,
              },
            ].map(({ isTwoWay, title, desc, Icon }) => {
              const active = pendingIsTwoWay === isTwoWay;
              return (
                <button
                  key={isTwoWay ? 'two' : 'one'}
                  type="button"
                  onClick={() => setPendingIsTwoWay(isTwoWay)}
                  className="pr-no-3d w-full px-4 py-4 rounded-2xl border-2 flex items-center justify-between gap-3 text-start transition-colors"
                  style={{
                    backgroundColor: active ? '#0D0D10' : '#FAF9F5',
                    borderColor: active ? '#D4A017' : '#D6CFC0',
                    color: active ? '#FFFFFF' : '#0D0D10',
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: active ? 'rgba(244,196,48,0.18)' : '#FCE89C',
                        color: active ? '#F4C430' : '#785300',
                      }}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <span
                        className="block text-sm sm:text-base font-extrabold"
                        style={{ color: active ? '#F4C430' : '#0D0D10' }}
                      >
                        {title}
                      </span>
                      <span
                        className="block text-xs mt-0.5"
                        style={{ color: active ? '#D4D4D8' : '#52525B' }}
                      >
                        {desc}
                      </span>
                    </div>
                  </div>
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: active ? '#F4C430' : '#E4E4E7',
                      color: '#0D0D10',
                    }}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={UNIFIED_FOOTER_CLS}>
          <button type="button" onClick={onClose} className={UNIFIED_CANCEL_BTN_CLS}>
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button type="button" onClick={handleConfirm} className={UNIFIED_CONFIRM_BTN_CLS}>
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{tr(lang, 'Confirm Trip', 'ٹرپ کنفرم کریں')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

