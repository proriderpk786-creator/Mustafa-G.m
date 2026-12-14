import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Keyboard, Mic, Sparkles, X } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

interface AnalogClockPickerProps {
  value: string; // e.g. "9:15 AM" or ""
  title?: string;
  lang?: Language;
  onChange: (formattedTime: string) => void;
  onClose: () => void;
  // Optional dual-time mode so Pickup & Drop-off live seamlessly inside the same picker
  dualMode?: boolean;
  returnEnabled?: boolean;
  pickupValue?: string;
  dropoffValue?: string;
  onConfirmDual?: (pickupFormatted: string, dropoffFormatted: string) => void;
  /** Default true: opens directly into the luxury round analog watch dial */
  preferAnalogDial?: boolean;
}

const LAST_TIMES_STORAGE_KEY = 'pr_last_schedule_times';

function parseTimeString(
  val: string,
  fallbackHour = 8,
  fallbackMinute = 30,
  fallbackPeriod: 'AM' | 'PM' = 'AM'
) {
  let raw = (val || '').trim();
  if (!raw) {
    return { hour: fallbackHour, minute: fallbackMinute, ampm: fallbackPeriod };
  }
  let ampm: 'AM' | 'PM' = fallbackPeriod;
  if (raw.toUpperCase().includes('PM')) {
    ampm = 'PM';
    raw = raw.replace(/PM/i, '').trim();
  } else if (raw.toUpperCase().includes('AM')) {
    ampm = 'AM';
    raw = raw.replace(/AM/i, '').trim();
  }

  const parts = raw.split(':').map((p) => Number.parseInt(p, 10));
  let hour = !Number.isNaN(parts[0]) ? parts[0] : fallbackHour;
  const minute = !Number.isNaN(parts[1]) ? Math.min(59, Math.max(0, parts[1])) : fallbackMinute;

  if (hour > 12) {
    hour = hour - 12;
    ampm = 'PM';
  } else if (hour === 0) {
    hour = 12;
  }

  return { hour: Math.min(12, Math.max(1, hour)), minute, ampm };
}

function formatTimeParts(t: { hour: number; minute: number; ampm: 'AM' | 'PM' }): string {
  return `${t.hour}:${String(t.minute).padStart(2, '0')} ${t.ampm}`;
}

function loadYesterdayTimes(): { pickup: string; dropoff: string } {
  try {
    const raw = localStorage.getItem(LAST_TIMES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.pickup === 'string' && parsed.pickup.trim()) {
        return {
          pickup: parsed.pickup.trim(),
          dropoff: typeof parsed.dropoff === 'string' && parsed.dropoff.trim() ? parsed.dropoff.trim() : '5:30 PM',
        };
      }
    }
  } catch {
    // ignore storage read error
  }
  return { pickup: '8:30 AM', dropoff: '5:30 PM' };
}

function persistYesterdayTimes(pickup: string, dropoff: string) {
  try {
    localStorage.setItem(
      LAST_TIMES_STORAGE_KEY,
      JSON.stringify({
        pickup: pickup || '8:30 AM',
        dropoff: dropoff || '5:30 PM',
        savedAt: Date.now(),
      })
    );
  } catch {
    // ignore storage write error
  }
}

function buildHalfHourSlots(startHour24: number, endHour24: number): Array<{
  label: string;
  hour: number;
  minute: number;
  ampm: 'AM' | 'PM';
}> {
  const list: Array<{ label: string; hour: number; minute: number; ampm: 'AM' | 'PM' }> = [];
  for (let h24 = startHour24; h24 <= endHour24; h24++) {
    const norm24 = ((h24 % 24) + 24) % 24;
    const ampm: 'AM' | 'PM' = norm24 >= 12 ? 'PM' : 'AM';
    const hour12 = norm24 % 12 === 0 ? 12 : norm24 % 12;
    for (const min of [0, 30]) {
      const state = { hour: hour12, minute: min, ampm };
      list.push({
        label: formatTimeParts(state),
        ...state,
      });
    }
  }
  return list;
}

function parseSpokenTimePhrase(
  transcript: string,
  defaultPeriod: 'AM' | 'PM'
): { hour: number; minute: number; ampm: 'AM' | 'PM' } | null {
  const text = transcript.toLowerCase().trim();
  if (!text) return null;

  const wordMap: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
    thirty: 30,
    forty: 40,
    'forty five': 45,
    half: 30,
  };

  let ampm: 'AM' | 'PM' = defaultPeriod;
  if (/\b(pm|p\.m\.|evening|night|afternoon|shaam|raat)\b/i.test(text)) {
    ampm = 'PM';
  } else if (/\b(am|a\.m\.|morning|subah)\b/i.test(text)) {
    ampm = 'AM';
  }

  const numericMatch = text.match(/(\d{1,2})(?::|\s|\.)?(\d{2})?/);
  if (numericMatch) {
    let hour = Number.parseInt(numericMatch[1], 10);
    const minute = numericMatch[2] ? Math.min(59, Math.max(0, Number.parseInt(numericMatch[2], 10))) : 0;
    if (hour > 12 && hour <= 23) {
      hour -= 12;
      ampm = 'PM';
    } else if (hour === 0) {
      hour = 12;
      ampm = 'AM';
    }
    if (hour >= 1 && hour <= 12) {
      return { hour, minute, ampm };
    }
  }

  let normalized = text;
  Object.entries(wordMap).forEach(([word, num]) => {
    normalized = normalized.replace(new RegExp(`\\b${word}\\b`, 'g'), String(num));
  });
  const nums = normalized.match(/\d{1,2}/g);
  if (nums && nums.length > 0) {
    const hour = Math.min(12, Math.max(1, Number.parseInt(nums[0], 10)));
    const minute = nums[1] ? Math.min(59, Math.max(0, Number.parseInt(nums[1], 10))) : 0;
    return { hour, minute, ampm };
  }
  return null;
}

export const AnalogClockPicker: React.FC<AnalogClockPickerProps> = ({
  value,
  title,
  lang = 'en',
  onChange,
  onClose,
  dualMode = false,
  returnEnabled = true,
  pickupValue = '',
  dropoffValue = '',
  onConfirmDual,
  preferAnalogDial = true,
}) => {
  const { layoutConfig } = useTheme();
  const timePickerLayout = preferAnalogDial ? 'analog_classic' : layoutConfig.timePickerLayout;

  const [activeSlot, setActiveSlot] = useState<'pickup' | 'dropoff'>('pickup');
  const [pickupState, setPickupState] = useState(() =>
    parseTimeString(dualMode ? pickupValue : value, 8, 30, 'AM')
  );
  const [dropoffState, setDropoffState] = useState(() =>
    parseTimeString(dropoffValue, 5, 30, 'PM')
  );
  const [mode, setMode] = useState<'hour' | 'minute'>('hour');
  const [manualMode, setManualMode] = useState(false);

  // Voice + Yesterday states for Auto & Voice mode
  const yesterdayTimes = useMemo(() => loadYesterdayTimes(), []);
  const [listening, setListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string>('');
  const recognitionRef = useRef<any>(null);

  // Scroll list refs for dual_scroll mode
  const pickupListRef = useRef<HTMLDivElement | null>(null);
  const returnListRef = useRef<HTMLDivElement | null>(null);

  const dialRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  const current = dualMode && activeSlot === 'dropoff' ? dropoffState : pickupState;
  const setCurrent = (
    updater: (prev: { hour: number; minute: number; ampm: 'AM' | 'PM' }) => {
      hour: number;
      minute: number;
      ampm: 'AM' | 'PM';
    }
  ) => {
    if (dualMode && activeSlot === 'dropoff') {
      setDropoffState(updater);
    } else {
      setPickupState(updater);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, [onClose]);

  const pickupSlots = useMemo(() => buildHalfHourSlots(5, 23), []);
  const returnSlots = useMemo(() => buildHalfHourSlots(12, 23).concat(buildHalfHourSlots(6, 11)), []);

  useEffect(() => {
    if (timePickerLayout !== 'dual_scroll' || manualMode) return;
    const t = window.setTimeout(() => {
      const pEl = pickupListRef.current?.querySelector('[data-active="true"]') as HTMLElement | null;
      pEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const rEl = returnListRef.current?.querySelector('[data-active="true"]') as HTMLElement | null;
      rEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [timePickerLayout, manualMode]);

  const commitBothAndClose = () => {
    const pFormatted = formatTimeParts(pickupState);
    const dFormatted = returnEnabled ? formatTimeParts(dropoffState) : '';
    persistYesterdayTimes(pFormatted, dFormatted || formatTimeParts(dropoffState));
    if (dualMode && onConfirmDual) {
      onConfirmDual(pFormatted, dFormatted);
    } else {
      onChange(pFormatted);
    }
    onClose();
  };

  const handleApplySameAsYesterday = () => {
    setPickupState(parseTimeString(yesterdayTimes.pickup, 8, 30, 'AM'));
    if (dualMode && returnEnabled) {
      setDropoffState(parseTimeString(yesterdayTimes.dropoff, 5, 30, 'PM'));
    }
    setVoiceFeedback(
      tr(
        lang,
        'Applied yesterday schedule! Tap Confirm to continue.',
        'گزشتہ کل کا وقت سیٹ ہو گیا! جاری رکھنے کے لیے کنفرم دبائیں۔'
      )
    );
  };

  const handleToggleSpeech = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceFeedback(
        tr(
          lang,
          'Voice recognition is unavailable in this browser. Tap Custom Time below.',
          'اس براؤزر میں وائس دستیاب نہیں، نیچے کسٹم ٹائم استعمال کریں۔'
        )
      );
      return;
    }

    if (listening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = lang === 'ur' ? 'en-PK' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setListening(true);
      setVoiceFeedback(
        tr(
          lang,
          `Listening for ${activeSlot === 'dropoff' ? 'Return' : 'Pickup'} time (e.g. "Eight Thirty")...`,
          'وقت بولیں (مثلاً Eight Thirty یا Five PM)...'
        )
      );

      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        const parsed = parseSpokenTimePhrase(
          transcript,
          activeSlot === 'dropoff' ? 'PM' : 'AM'
        );
        setListening(false);
        if (parsed) {
          setCurrent(() => parsed);
          setVoiceFeedback(`"${transcript}" → ${formatTimeParts(parsed)}`);
        } else {
          setVoiceFeedback(
            tr(
              lang,
              `Heard "${transcript}". Tap Custom Time to adjust.`,
              `سنا گیا "${transcript}"۔ درست کرنے کے لیے کسٹم ٹائم دبائیں۔`
            )
          );
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceFeedback(
          tr(lang, 'Could not hear clearly. Try again or tap Custom Time.', 'صاف آواز نہیں آئی۔ دوبارہ بولیں یا کسٹم ٹائم استعمال کریں۔')
        );
      };
      rec.onend = () => {
        setListening(false);
      };
      rec.start();
    } catch {
      setListening(false);
    }
  };

  // =========================================================================
  // STYLE 1 (DEFAULT ACTIVE): DUAL-SCROLL OBSIDIAN & GOLD TIME COLUMNS
  // =========================================================================
  if (timePickerLayout === 'dual_scroll') {
    const showDual = Boolean(dualMode && returnEnabled);
    const activePickupStr = formatTimeParts(pickupState);
    const activeDropoffStr = formatTimeParts(dropoffState);

    return (
      <div
        className="fixed inset-0 z-[9995] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          className="pr-no-recolor pr-no-3d w-full sm:max-w-[26.5rem] h-[min(88dvh,42rem)] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#07080B] text-white shadow-2xl border border-[#F4C430]/35 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 pt-4 pb-3 space-y-3 shrink-0 bg-[#07080B]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl sm:text-2xl font-black tracking-tight text-white">
                {title || tr(lang, 'Select Time', 'وقت منتخب کریں')}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={tr(lang, 'Close time picker', 'بند کریں')}
                className="pr-no-3d w-9 h-9 rounded-xl border border-[#F4C430]/45 bg-[#111319] text-[#F4C430] flex items-center justify-center shrink-0 hover:bg-[#191C24]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Pickup & Return Top Summary Pills */}
            {showDual ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlot('pickup');
                    setManualMode(false);
                  }}
                  className={`pr-no-3d rounded-2xl px-3.5 py-2.5 text-start border transition-all ${
                    activeSlot === 'pickup'
                      ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C] shadow-[0_0_20px_rgba(244,196,48,0.28)]'
                      : 'bg-[#0E1016] border-white/60 text-white hover:border-[#F4C430]/75'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-extrabold opacity-90">
                    <span
                      className={`w-2.5 h-2.5 rounded-full border-2 ${
                        activeSlot === 'pickup' ? 'border-[#09090C]' : 'border-white'
                      }`}
                    />
                    {tr(lang, 'Pickup', 'پِک اپ')}
                  </span>
                  <span className="block font-mono text-base font-black tabular-nums mt-0.5">
                    {activePickupStr}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSlot('dropoff');
                    setManualMode(false);
                  }}
                  className={`pr-no-3d rounded-2xl px-3.5 py-2.5 text-start border transition-all ${
                    activeSlot === 'dropoff'
                      ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C] shadow-[0_0_20px_rgba(244,196,48,0.28)]'
                      : 'bg-[#0E1016] border-white/60 text-white hover:border-[#F4C430]/75'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-extrabold opacity-90">
                    <span
                      className={`w-2.5 h-2.5 rounded-full border-2 ${
                        activeSlot === 'dropoff' ? 'border-[#09090C]' : 'border-[#F4C430]'
                      }`}
                    />
                    {tr(lang, 'Return', 'واپسی')}
                  </span>
                  <span className="block font-mono text-base font-black tabular-nums mt-0.5">
                    {activeDropoffStr}
                  </span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl px-4 py-2.5 bg-[#F4C430] text-[#09090C] flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  {tr(lang, 'Selected Pickup Time', 'منتخب پک اپ وقت')}
                </span>
                <span className="font-mono text-lg font-black tabular-nums">{activePickupStr}</span>
              </div>
            )}
          </div>

          {/* Dual Columns Body or Inline Custom Time */}
          <div className="flex-1 min-h-0 px-4 py-2 flex flex-col">
            {!manualMode ? (
              <div
                className={`flex-1 min-h-0 grid gap-3 ${
                  showDual ? 'grid-cols-2' : 'grid-cols-1 max-w-[16rem] mx-auto w-full'
                }`}
              >
                {/* PICKUP COLUMN */}
                <div className="min-h-0 flex flex-col rounded-2xl bg-gradient-to-b from-[#171920] via-[#282B34] to-[#171920] border border-white/10 p-2 relative overflow-hidden">
                  <div className="text-[11px] font-black tracking-widest uppercase text-zinc-300 px-2 pb-1.5 shrink-0">
                    {tr(lang, `PICKUP · ${pickupState.ampm}`, `پک اپ · ${pickupState.ampm}`)}
                  </div>
                  <div
                    ref={pickupListRef}
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1.5 pr-0.5"
                  >
                    {pickupSlots.map((slot) => {
                      const isSelected = activePickupStr === slot.label;
                      return (
                        <button
                          key={`p-${slot.label}`}
                          type="button"
                          data-active={isSelected ? 'true' : undefined}
                          onClick={() => {
                            setActiveSlot('pickup');
                            setPickupState({ hour: slot.hour, minute: slot.minute, ampm: slot.ampm });
                          }}
                          className={`pr-no-3d w-full py-2.5 px-3 rounded-xl font-mono text-sm sm:text-base font-extrabold tabular-nums transition-all ${
                            isSelected
                              ? 'bg-[#F4C430] text-[#09090C] border-2 border-white shadow-[0_0_16px_rgba(244,196,48,0.65)] scale-[1.01]'
                              : 'bg-[#090A0D] text-white border border-white/10 hover:border-[#F4C430]/55'
                          }`}
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* RETURN COLUMN */}
                {showDual && (
                  <div className="min-h-0 flex flex-col rounded-2xl bg-gradient-to-b from-[#171920] via-[#282B34] to-[#171920] border border-white/10 p-2 relative overflow-hidden">
                    <div className="text-[11px] font-black tracking-widest uppercase text-zinc-300 px-2 pb-1.5 shrink-0">
                      {tr(lang, `RETURN · ${dropoffState.ampm}`, `واپسی · ${dropoffState.ampm}`)}
                    </div>
                    <div
                      ref={returnListRef}
                      className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1.5 pr-0.5"
                    >
                      {returnSlots.map((slot) => {
                        const isSelected = activeDropoffStr === slot.label;
                        return (
                          <button
                            key={`r-${slot.label}`}
                            type="button"
                            data-active={isSelected ? 'true' : undefined}
                            onClick={() => {
                              setActiveSlot('dropoff');
                              setDropoffState({ hour: slot.hour, minute: slot.minute, ampm: slot.ampm });
                            }}
                            className={`pr-no-3d w-full py-2.5 px-3 rounded-xl font-mono text-sm sm:text-base font-extrabold tabular-nums transition-all ${
                              isSelected
                                ? 'bg-[#F4C430] text-[#09090C] border-2 border-white shadow-[0_0_16px_rgba(244,196,48,0.65)] scale-[1.01]'
                                : 'bg-[#090A0D] text-white border border-white/10 hover:border-[#F4C430]/55'
                            }`}
                          >
                            {slot.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-4 bg-[#101218] rounded-2xl border border-[#F4C430]/35 space-y-4">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4C430]">
                  {activeSlot === 'dropoff'
                    ? tr(lang, 'Custom Return Time', 'واپسی کا کسٹم وقت')
                    : tr(lang, 'Custom Pickup Time', 'پک اپ کا کسٹم وقت')}
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={current.hour}
                    onChange={(e) =>
                      setCurrent((prev) => ({
                        ...prev,
                        hour: Math.min(12, Math.max(1, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-20 p-3 text-center text-2xl font-mono font-black rounded-xl border-2 border-[#F4C430] bg-[#07080B] text-white focus:outline-none"
                  />
                  <span className="text-2xl font-black text-[#F4C430]">:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={current.minute}
                    onChange={(e) =>
                      setCurrent((prev) => ({
                        ...prev,
                        minute: Math.min(59, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-20 p-3 text-center text-2xl font-mono font-black rounded-xl border-2 border-[#F4C430] bg-[#07080B] text-white focus:outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  {(['AM', 'PM'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrent((prev) => ({ ...prev, ampm: p }))}
                      className={`px-5 py-2 rounded-xl font-mono text-sm font-black border ${
                        current.ampm === p
                          ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C]'
                          : 'bg-[#07080B] border-white/25 text-zinc-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setManualMode(false)}
                  className="text-xs font-bold text-[#F4C430] underline underline-offset-4"
                >
                  {tr(lang, 'Back to Scroll Columns', 'واپس اسکرول لسٹ پر جائیں')}
                </button>
              </div>
            )}

            {!manualMode && (
              <div className="pt-2.5 pb-1 text-center shrink-0">
                <button
                  type="button"
                  onClick={() => setManualMode(true)}
                  className="text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  {tr(lang, 'Need different time?', 'کوئی اور وقت چاہیے؟')}{' '}
                  <span className="font-extrabold text-[#F4C430] underline underline-offset-2">
                    {tr(lang, 'Tap Custom.', 'کسٹم درج کریں۔')}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Standardized Bottom Footer: Cancel Left + Bright Primary CTA Bottom-Right */}
          <div className="px-4 sm:px-5 py-3.5 border-t border-white/10 bg-[#07080B] flex items-center justify-between gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="pr-no-3d px-4 py-3.5 rounded-2xl border border-white/20 bg-[#12141B] text-zinc-300 font-bold text-xs sm:text-sm whitespace-nowrap"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              onClick={commitBothAndClose}
              className="pr-no-3d pr-no-recolor flex-1 px-5 py-3.5 rounded-2xl bg-[#F4C430] hover:bg-[#FFD84D] text-[#09090C] font-black text-sm sm:text-base inline-flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(244,196,48,0.28)] active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{tr(lang, 'Done - Confirm Time', 'مکمل - وقت کنفرم کریں')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STYLE 2: AUTO & VOICE TIMING MODE (Same as Yesterday + Speak Time)
  // =========================================================================
  if (timePickerLayout === 'auto_voice') {
    const showDual = Boolean(dualMode && returnEnabled);
    const activePickupStr = formatTimeParts(pickupState);
    const activeDropoffStr = formatTimeParts(dropoffState);

    return (
      <div
        className="fixed inset-0 z-[9995] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          className="pr-no-recolor pr-no-3d w-full sm:max-w-[26rem] h-[min(88dvh,42rem)] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#07080B] text-white shadow-2xl border border-[#F4C430]/35 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="pr-no-3d w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <h2 className="font-display text-xl sm:text-2xl font-black tracking-tight text-white leading-none">
                {title || tr(lang, 'Select Time', 'وقت منتخب کریں')}
              </h2>
              <span className="inline-block text-xs font-extrabold text-[#F4C430] mt-1">
                {tr(lang, 'Style 2 • Auto & Voice', 'انداز 2 • آٹو اور وائس')}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="pr-no-3d w-9 h-9 rounded-xl border border-[#F4C430]/40 text-[#F4C430] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3 space-y-3.5">
            {/* Top 2 Live Pickup / Return Boxes */}
            <div className={`grid gap-2.5 ${showDual ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={() => setActiveSlot('pickup')}
                className={`pr-no-3d rounded-2xl p-3 text-start border transition-all ${
                  activeSlot === 'pickup'
                    ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C]'
                    : 'bg-[#12141B] border-white/45 text-white'
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-extrabold opacity-90">
                  <span
                    className={`w-2.5 h-2.5 rounded-full border-2 ${
                      activeSlot === 'pickup' ? 'border-[#09090C]' : 'border-white'
                    }`}
                  />
                  {tr(lang, 'Pickup', 'پک اپ')}
                </span>
                <span className="block font-mono text-2xl font-black tracking-tight tabular-nums mt-1">
                  {activePickupStr}
                </span>
              </button>

              {showDual && (
                <button
                  type="button"
                  onClick={() => setActiveSlot('dropoff')}
                  className={`pr-no-3d rounded-2xl p-3 text-start border transition-all ${
                    activeSlot === 'dropoff'
                      ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C]'
                      : 'bg-[#12141B] border-white/45 text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-extrabold opacity-90">
                    <span
                      className={`w-2.5 h-2.5 rounded-full border-2 ${
                        activeSlot === 'dropoff' ? 'border-[#09090C]' : 'border-[#F4C430]'
                      }`}
                    />
                    {tr(lang, 'Return', 'واپسی')}
                  </span>
                  <span className="block font-mono text-2xl font-black tracking-tight tabular-nums mt-1">
                    {activeDropoffStr}
                  </span>
                </button>
              )}
            </div>

            {!manualMode ? (
              <>
                {/* Card 1: Same as Yesterday */}
                <div className="rounded-2xl bg-[#14161D] border border-white/15 p-4 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-full bg-[#F4C430] text-[#09090C] flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <span className="font-display text-base sm:text-lg font-extrabold text-white">
                      {tr(lang, 'Same as Yesterday', 'گزشتہ کل جیسا وقت')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-black/35 border border-white/10 px-3 py-2">
                      <span className="block text-zinc-400 font-semibold">{tr(lang, 'Pickup', 'پک اپ')}</span>
                      <span className="block font-mono font-extrabold text-white mt-0.5">{yesterdayTimes.pickup}</span>
                    </div>
                    {showDual && (
                      <div className="rounded-xl bg-black/35 border border-white/10 px-3 py-2">
                        <span className="block text-zinc-400 font-semibold">{tr(lang, 'Return', 'واپسی')}</span>
                        <span className="block font-mono font-extrabold text-white mt-0.5">{yesterdayTimes.dropoff}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Big Yellow CTA: Use Same Time */}
                <button
                  type="button"
                  onClick={handleApplySameAsYesterday}
                  className="pr-no-3d pr-no-recolor w-full py-3.5 rounded-2xl bg-[#F4C430] hover:bg-[#FFD84D] text-[#09090C] font-black text-base shadow-[0_6px_20px_rgba(244,196,48,0.22)] active:scale-[0.98]"
                >
                  {tr(lang, 'Use Same Time', 'یہی وقت استعمال کریں')}
                </button>

                {/* Card 2: Speak Time + Mic Circle + Custom Time */}
                <div className="rounded-2xl bg-[#14161D] border border-white/15 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-[#F4C430] text-[#09090C] flex items-center justify-center shrink-0">
                          <Mic className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-display text-base sm:text-lg font-extrabold text-white">
                          {tr(lang, 'Speak Time', 'بول کر وقت بتائیں')}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-snug">
                        {tr(lang, 'Tap mic and say “Eight Thirty”', 'مائیک دبائیں اور وقت بولیں')}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleSpeech}
                      aria-label={tr(lang, 'Speak time via microphone', 'مائیکروفون سے وقت بولیں')}
                      className={`pr-no-3d w-16 h-16 rounded-full border-2 border-[#F4C430] flex items-center justify-center shrink-0 transition-all ${
                        listening
                          ? 'bg-[#F4C430] text-[#09090C] animate-pulse shadow-[0_0_24px_rgba(244,196,48,0.7)]'
                          : 'bg-[#0C0E13] text-[#F4C430] hover:bg-[#F4C430]/15'
                      }`}
                    >
                      <Mic className="w-7 h-7" />
                    </button>
                  </div>

                  {voiceFeedback && (
                    <p className="text-xs font-bold text-[#F4C430] bg-black/40 border border-[#F4C430]/35 rounded-xl px-3 py-2">
                      {voiceFeedback}
                    </p>
                  )}

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setManualMode(true)}
                      className="text-xs font-extrabold text-[#F4C430] underline underline-offset-4 hover:text-white"
                    >
                      {tr(lang, 'Custom Time', 'کسٹم وقت درج کریں')}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-[#14161D] border border-[#F4C430]/40 p-4 space-y-4 text-center">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4C430]">
                  {activeSlot === 'dropoff'
                    ? tr(lang, 'Enter Custom Return Time', 'واپسی کا کسٹم وقت')
                    : tr(lang, 'Enter Custom Pickup Time', 'پک اپ کا کسٹم وقت')}
                </p>
                <div className="flex items-center justify-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={current.hour}
                    onChange={(e) =>
                      setCurrent((prev) => ({
                        ...prev,
                        hour: Math.min(12, Math.max(1, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-20 p-3 text-center text-2xl font-mono font-black rounded-xl border-2 border-[#F4C430] bg-[#07080B] text-white focus:outline-none"
                  />
                  <span className="text-2xl font-black text-[#F4C430]">:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={current.minute}
                    onChange={(e) =>
                      setCurrent((prev) => ({
                        ...prev,
                        minute: Math.min(59, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-20 p-3 text-center text-2xl font-mono font-black rounded-xl border-2 border-[#F4C430] bg-[#07080B] text-white focus:outline-none"
                  />
                </div>
                <div className="flex justify-center gap-2">
                  {(['AM', 'PM'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrent((prev) => ({ ...prev, ampm: p }))}
                      className={`px-5 py-2 rounded-xl font-mono text-sm font-black border ${
                        current.ampm === p
                          ? 'bg-[#F4C430] border-[#F4C430] text-[#09090C]'
                          : 'bg-[#07080B] border-white/25 text-zinc-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setManualMode(false)}
                  className="text-xs font-bold text-[#F4C430] underline underline-offset-4"
                >
                  {tr(lang, 'Back to Auto & Voice', 'واپس آٹو اور وائس پر جائیں')}
                </button>
              </div>
            )}
          </div>

          {/* Standardized Bottom Footer: Cancel Left + Bottom-Right Primary CTA */}
          <div className="px-4 sm:px-5 py-3.5 border-t border-white/10 bg-[#07080B] flex items-center justify-between gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="pr-no-3d px-4 py-3.5 rounded-2xl border border-white/20 bg-[#12141B] text-zinc-300 font-bold text-xs sm:text-sm whitespace-nowrap"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
            <button
              type="button"
              onClick={commitBothAndClose}
              className="pr-no-3d pr-no-recolor flex-1 px-5 py-3.5 rounded-2xl bg-[#14161D] hover:bg-[#1D202A] border border-[#F4C430] text-[#F4C430] font-black text-base inline-flex items-center justify-center gap-2 shadow-lg active:scale-[0.98]"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{tr(lang, 'Confirm', 'کنفرم')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CLASSIC MODE (PRESERVED): ANALOG WATCH DIAL
  // =========================================================================
  const hours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const minutes = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

  const handlePrimaryConfirm = () => {
    if (dualMode && returnEnabled && activeSlot === 'pickup') {
      setActiveSlot('dropoff');
      setMode('hour');
      return;
    }
    commitBothAndClose();
  };

  // Balanced, crisp round watch dial geometry: 236x236
  const dialSize = 236;
  const center = dialSize / 2;
  const radius = 88;

  const getPosition = (index: number, total: number, r = radius) => {
    const angle = ((index * (360 / total) - 90) * Math.PI) / 180;
    return {
      x: center + r * Math.cos(angle),
      y: center + r * Math.sin(angle),
    };
  };

  const currentSelectionAngle = () => {
    if (mode === 'hour') {
      const hIndex = current.hour === 12 ? 0 : current.hour;
      return ((hIndex * 30 - 90) * Math.PI) / 180;
    }
    return ((current.minute * 6 - 90) * Math.PI) / 180;
  };

  const pointerAngle = currentSelectionAngle();
  const pointerX = center + radius * Math.cos(pointerAngle);
  const pointerY = center + radius * Math.sin(pointerAngle);

  const updateFromPointer = (clientX: number, clientY: number, commitHourAdvance: boolean) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;

    if (mode === 'hour') {
      const idx = Math.round(deg / 30) % 12;
      const h = idx === 0 ? 12 : idx;
      setCurrent((prev) => ({ ...prev, hour: h }));
      if (commitHourAdvance) {
        setMode('minute');
      }
    } else {
      const m = Math.round(deg / 6) % 60;
      setCurrent((prev) => ({ ...prev, minute: m }));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9995] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="pr-preserve-light pr-no-3d w-full sm:max-w-[24.5rem] max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white text-[#0D0D10] shadow-2xl border border-[#DFB44B]/60 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Obsidian & Metallic Gold Watch Header */}
        <div className="pr-no-recolor bg-[#0D0D10] text-white px-5 py-3.5 space-y-2.5 shrink-0">
          {/* Top Row: Dual Pickup/Return Tabs (or Title) + Close */}
          <div className="flex items-center justify-between gap-2">
            {dualMode && returnEnabled ? (
              <div className="flex-1 grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-[#181820] border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlot('pickup');
                    setMode('hour');
                  }}
                  className={`pr-no-3d py-1.5 px-2 rounded-lg text-center transition-colors flex items-center justify-center gap-1.5 ${
                    activeSlot === 'pickup' ? 'bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10]' : 'bg-transparent text-zinc-300'
                  }`}
                >
                  <span className="text-ds-2xs font-extrabold leading-none">
                    {tr(lang, 'Pickup', 'پِک اپ')}
                  </span>
                  <span className="font-mono text-ds-2xs font-bold opacity-85 whitespace-nowrap">
                    {formatTimeParts(pickupState)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlot('dropoff');
                    setMode('hour');
                  }}
                  className={`pr-no-3d py-1.5 px-2 rounded-lg text-center transition-colors flex items-center justify-center gap-1.5 ${
                    activeSlot === 'dropoff' ? 'bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10]' : 'bg-transparent text-zinc-300'
                  }`}
                >
                  <span className="text-ds-2xs font-extrabold leading-none">
                    {tr(lang, 'Return', 'واپسی')}
                  </span>
                  <span className="font-mono text-ds-2xs font-bold opacity-85 whitespace-nowrap">
                    {formatTimeParts(dropoffState)}
                  </span>
                </button>
              </div>
            ) : (
              <span className="text-sm font-extrabold tracking-wide text-[#F5D680]">
                {title || tr(lang, 'Select Time', 'وقت منتخب کریں')}
              </span>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Close clock', 'گھڑی بند کریں')}
              className="pr-no-3d w-8 h-8 rounded-full bg-white/12 text-zinc-300 flex items-center justify-center shrink-0 hover:bg-white/20"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Digital Hour : Minute Display + AM/PM Switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 font-mono tabular-nums">
              <button
                type="button"
                onClick={() => {
                  setManualMode(false);
                  setMode('hour');
                }}
                className={`pr-no-3d px-3 py-1 rounded-xl text-2xl font-black leading-none border transition-colors ${
                  !manualMode && mode === 'hour'
                    ? 'bg-[#DFB44B]/20 text-[#F5D680] border-[#DFB44B]/60'
                    : 'bg-transparent text-zinc-200 border-transparent'
                }`}
              >
                {current.hour}
              </button>
              <span className="text-xl font-bold leading-none text-zinc-400">:</span>
              <button
                type="button"
                onClick={() => {
                  setManualMode(false);
                  setMode('minute');
                }}
                className={`pr-no-3d px-3 py-1 rounded-xl text-2xl font-black leading-none border transition-colors ${
                  !manualMode && mode === 'minute'
                    ? 'bg-[#DFB44B]/20 text-[#F5D680] border-[#DFB44B]/60'
                    : 'bg-transparent text-zinc-200 border-transparent'
                }`}
              >
                {String(current.minute).padStart(2, '0')}
              </button>
            </div>

            <div className="flex gap-1 p-0.5 rounded-xl font-mono text-ds-micro font-extrabold bg-[#181820] border border-[#D4A017]/45">
              {(['AM', 'PM'] as const).map((p) => {
                const active = current.ampm === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCurrent((prev) => ({ ...prev, ampm: p }))}
                    className={`pr-no-3d px-3 py-1.5 rounded-lg transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10]'
                        : 'bg-transparent text-zinc-300'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Clean Centered Luxury Round Analog Watch Dial */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 flex flex-col items-center justify-center bg-white">
          {!manualMode ? (
            <div className="flex flex-col items-center gap-4">
              <div className="p-1.5 rounded-full bg-gradient-to-b from-[#EBD18A] via-[#C99726] to-[#8C6411] shadow-[0_10px_28px_rgba(13,13,16,0.16)]">
                <div
                  ref={dialRef}
                  onPointerDown={(e) => {
                    isDraggingRef.current = true;
                    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                    updateFromPointer(e.clientX, e.clientY, false);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingRef.current) return;
                    updateFromPointer(e.clientX, e.clientY, false);
                  }}
                  onPointerUp={(e) => {
                    if (!isDraggingRef.current) return;
                    isDraggingRef.current = false;
                    updateFromPointer(e.clientX, e.clientY, mode === 'hour');
                  }}
                  className="relative rounded-full flex items-center justify-center select-none touch-none cursor-pointer bg-[#FCFBF7] border-2 border-[#0D0D10]/10 shadow-inner"
                  style={{
                    width: `${dialSize}px`,
                    height: `${dialSize}px`,
                  }}
                >
                  <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${dialSize} ${dialSize}`}>
                    {Array.from({ length: 60 }).map((_, i) => {
                      const isMajor = i % 5 === 0;
                      const p1 = getPosition(i, 60, isMajor ? 105 : 109);
                      const p2 = getPosition(i, 60, 113);
                      return (
                        <line
                          key={i}
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={isMajor ? '#B8860B' : '#CFC6B2'}
                          strokeOpacity={isMajor ? '0.8' : '0.65'}
                          strokeWidth={isMajor ? '2' : '1'}
                          strokeLinecap="round"
                        />
                      );
                    })}
                    <circle cx={center} cy={center} r={58} fill="none" stroke="#EDE6D5" strokeWidth="1" />
                    <line
                      x1={center}
                      y1={center}
                      x2={pointerX}
                      y2={pointerY}
                      stroke="#C99726"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle cx={center} cy={center} r={5.5} fill="#0D0D10" stroke="#EBC864" strokeWidth="2.2" />
                    <circle cx={pointerX} cy={pointerY} r={17} fill="#0D0D10" stroke="#EBC864" strokeWidth="2.2" />
                  </svg>

                  {mode === 'hour'
                    ? hours.map((h, i) => {
                        const pos = getPosition(i, 12);
                        const isSelected = current.hour === h;
                        return (
                          <button
                            key={h}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCurrent((prev) => ({ ...prev, hour: h }));
                              setMode('minute');
                            }}
                            style={{
                              left: `${pos.x}px`,
                              top: `${pos.y}px`,
                              transform: 'translate(-50%, -50%)',
                            }}
                            className={`pr-no-3d absolute w-8 h-8 rounded-full flex items-center justify-center text-ds-compact font-black font-mono ${
                              isSelected ? 'text-[#F5D680]' : 'text-[#0D0D10]'
                            }`}
                          >
                            {h}
                          </button>
                        );
                      })
                    : minutes.map((m, i) => {
                        const pos = getPosition(i, 12);
                        const isSelected = Math.abs(current.minute - m) < 2.5 || (m === 0 && current.minute >= 58);
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCurrent((prev) => ({ ...prev, minute: m }));
                            }}
                            style={{
                              left: `${pos.x}px`,
                              top: `${pos.y}px`,
                              transform: 'translate(-50%, -50%)',
                            }}
                            className={`pr-no-3d absolute w-8 h-8 rounded-full flex items-center justify-center text-ds-micro font-black font-mono ${
                              isSelected ? 'text-[#F5D680]' : 'text-[#0D0D10]'
                            }`}
                          >
                            {String(m).padStart(2, '0')}
                          </button>
                        );
                      })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualMode(true)}
                  className="pr-no-3d px-3 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-zinc-200/70"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Type Time', 'ٹائپ کریں')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode((m) => (m === 'hour' ? 'minute' : 'hour'))}
                  className="pr-no-3d px-3.5 py-1.5 rounded-full bg-[#FDF3D0] border border-[#DFB44B] text-[#0D0D10] text-xs font-extrabold"
                >
                  {mode === 'hour' ? tr(lang, 'Select Minutes', 'منٹ چنیں') : tr(lang, 'Select Hour', 'گھنٹہ چنیں')}
                </button>
              </div>
            </div>
          ) : (
            <div className="py-5 space-y-4 w-full max-w-[16rem]">
              <p className="text-center text-xs font-bold text-zinc-600">
                {tr(lang, 'Enter Exact Time', 'صحیح وقت درج کریں')}
              </p>
              <div className="flex items-center justify-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={current.hour}
                  onChange={(e) =>
                    setCurrent((prev) => ({ ...prev, hour: Math.min(12, Math.max(1, Number(e.target.value) || 1)) }))
                  }
                  className="pr-preserve-light w-20 p-3 text-center text-2xl font-mono font-bold rounded-xl border-2 border-[#D4A017] bg-[#FAF7F2] text-[#0D0D10] focus:outline-none"
                />
                <span className="text-2xl font-bold text-[#0D0D10]">:</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={current.minute}
                  onChange={(e) =>
                    setCurrent((prev) => ({ ...prev, minute: Math.min(59, Math.max(0, Number(e.target.value) || 0)) }))
                  }
                  className="pr-preserve-light w-20 p-3 text-center text-2xl font-mono font-bold rounded-xl border-2 border-[#D4A017] bg-[#FAF7F2] text-[#0D0D10] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setManualMode(false)}
                className="w-full py-2 rounded-xl bg-zinc-100 text-zinc-700 text-xs font-bold"
              >
                {tr(lang, 'Back to Round Watch', 'واپس گول گھڑی پر جائیں')}
              </button>
            </div>
          )}
        </div>

        {/* Fixed Bottom Footer: Cancel Left + Metallic Gold/Obsidian Action Button Right */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#E5DECD] bg-[#FAF7F2] flex items-center justify-between gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="pr-no-3d px-4 py-3 rounded-xl border border-zinc-300 bg-white text-zinc-700 font-bold text-xs sm:text-sm whitespace-nowrap"
          >
            {tr(lang, 'Cancel', 'منسوخ')}
          </button>
          <button
            type="button"
            onClick={handlePrimaryConfirm}
            className="pr-no-3d pr-no-recolor flex-1 px-6 py-3 rounded-xl font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-sm bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] shadow-md active:scale-[0.98]"
          >
            <Check className="w-4 h-4 stroke-[3]" />
            {dualMode && returnEnabled && activeSlot === 'pickup'
              ? tr(lang, 'Next: Return', 'اگلا: واپسی')
              : tr(lang, 'Set Time', 'وقت طے کریں')}
          </button>
        </div>
      </div>
    </div>
  );
};
