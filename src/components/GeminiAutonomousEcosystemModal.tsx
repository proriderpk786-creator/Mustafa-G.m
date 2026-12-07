import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Compass,
  Cpu,
  DollarSign,
  Eye,
  Radio,
  Route,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

interface GeminiAutonomousEcosystemModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
}

export const GeminiAutonomousEcosystemModal: React.FC<GeminiAutonomousEcosystemModalProps> = ({
  isOpen,
  lang,
  onClose,
}) => {
  const { isDark } = useTheme();
  const [activePillar, setActivePillar] = useState<1 | 2 | 3 | 4>(1);

  // Simulation states
  const [routingCity, setRoutingCity] = useState('Islamabad / Rawalpindi');
  const [routeStatus, setRouteStatus] = useState<'optimizing' | 'active'>('active');

  const [safetyScan, setSafetyScan] = useState<'scanning' | 'alert' | 'secure'>('secure');
  const [drowsinessAlert, setDrowsinessAlert] = useState(false);

  const [surgeDemand, setSurgeDemand] = useState<'normal' | 'peak' | 'rain'>('peak');
  const [calculatedMultiplier, setCalculatedMultiplier] = useState(1.25);

  if (!isOpen) return null;

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-3xl overflow-hidden shadow-2xl border ${
          isDark ? 'bg-[#101116] border-[#D4A017]/50 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
        }`}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0D0D10] via-[#1B1910] to-[#0D0D10] text-white px-5 sm:px-6 py-4 flex items-center justify-between border-b-2 border-[#D4A017] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FEF08A] via-[#F4C430] to-[#D4A017] text-[#0D0D10] flex items-center justify-center shadow-lg">
              <Brain className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="font-display font-black text-base sm:text-lg text-white flex items-center gap-2">
                <span>{tr(lang, 'Gemini Autonomous Transport Ecosystem', 'جیمنائی خودمختار ٹرانسپورٹ ایکو سسٹم')}</span>
                <span className="px-2 py-0.5 rounded-full bg-[#D4A017]/20 border border-[#D4A017] text-[#F4C430] text-[10px] font-mono font-bold">
                  AI 4-PILLAR CORE
                </span>
              </div>
              <p className="text-xs text-zinc-300">
                {tr(
                  lang,
                  'Powered by Google Gemini AI Core · Real-time Mobility Intelligence',
                  'گوگل جیمنائی اے آئی کور اور رئیل ٹائم انٹیلی جنس سے لیس'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 4 Pillars Nav */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-zinc-900 border-b border-zinc-800 p-2 gap-2 text-xs font-bold text-center shrink-0">
          <button
            type="button"
            onClick={() => setActivePillar(1)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 1
                ? 'bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Route className="w-4 h-4" />
            <span className="truncate">{tr(lang, '1. Predictive Routing', '1. پریڈکٹیو روٹنگ')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePillar(2)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 2
                ? 'bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span className="truncate">{tr(lang, '2. Safety & Vision', '2. حفاظتی مانیٹرنگ')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePillar(3)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 3
                ? 'bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <DollarSign className="w-4 h-4" />
            <span className="truncate">{tr(lang, '3. Dynamic Pricing', '3. ڈائنامک پرائسنگ')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePillar(4)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 4
                ? 'bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span className="truncate">{tr(lang, '4. Driver Assistant', '4. ذہین ڈرائیور اسسٹنٹ')}</span>
          </button>
        </div>

        {/* Pillar Content Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-8 space-y-6 text-xs sm:text-sm">
          {activePillar === 1 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#D4A017]">
                    PILLAR 1 · GEMINI AI ENGINE
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Predictive Routing & Live Traffic Optimization', 'پریڈکٹیو روٹنگ اور رئیل ٹائم ٹریفک آپٹیمائزیشن')}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
                  </span>
                  <span className="font-mono text-xs font-bold text-emerald-600">GEMINI LIVE FEED</span>
                </div>
              </div>

              <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'The Predictive Routing Engine leverages real-time traffic telemetry, public mobility trends, and Gemini neural models to dynamically compute alternate congestion-free pathways across Islamabad, Rawalpindi, Lahore, and Karachi.',
                  'پریڈکٹیو روٹنگ انجن رئیل ٹائم ٹریفک ڈیٹا اور جیمنائی نیورل ماڈلز کو استعمال کرتے ہوئے اسلام آباد، راولپنڈی، لاہور اور کراچی میں متحرک طور پر ٹریفک سے پاک متبادل راستے تجویز کرتا ہے۔'
                )}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-2">
                  <div className="text-zinc-500 font-bold">{tr(lang, 'Active Region', 'فعال علاقہ')}</div>
                  <div className="font-display font-bold text-sm text-[#D4A017]">{routingCity}</div>
                  <div className="text-[11px] text-emerald-600 font-bold">● AI Grounding Active</div>
                </div>
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-2">
                  <div className="text-zinc-500 font-bold">{tr(lang, 'Congestion Saved', 'وقت کی بچت')}</div>
                  <div className="font-display font-bold text-sm text-emerald-600">18.4 mins / trip</div>
                  <div className="text-[11px] text-zinc-400">Gemini Neural Routing</div>
                </div>
                <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-2">
                  <div className="text-zinc-500 font-bold">{tr(lang, 'Fuel Efficiency', 'ایندھن کی بچت')}</div>
                  <div className="font-display font-bold text-sm text-[#D4A017]">+14.2% Saved</div>
                  <div className="text-[11px] text-zinc-400">Optimized Fuel Sharing</div>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-[#D4A017]/40 bg-[#17140B] text-white space-y-3">
                <div className="font-bold text-[#F4C430] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#F4C430]" />
                  <span>{tr(lang, 'Gemini Route Recommendation Analysis', 'جیمنائی روٹ تجزیہ')}</span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  {tr(
                    lang,
                    'AI predicts 24% higher commuter volume on Murree Road due to evening peak hours. Recommended alternative via Faizabad Expressway saves 12 minutes with zero toll delay.',
                    'اے آئی پیشگوئی کرتا ہے کہ شام کے اوقات میں مری روڈ پر ٹریفک زیادہ ہوگی۔ فیض آباد ایکسپریس وے کا متبادل راستہ 12 منٹ بچاتا ہے۔'
                  )}
                </p>
              </div>
            </div>
          )}

          {activePillar === 2 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#D4A017]">
                    PILLAR 2 · COMPUTER VISION & AUDIO SENSORS
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Multi-Dimensional Safety Monitoring System', 'کثیر جہتی حفاظتی مانیٹرنگ سسٹم')}
                  </h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono text-xs font-bold">
                  SYSTEM SECURE
                </span>
              </div>

              <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'Continuously scans cabin telemetry and driver focus via computer vision and acoustic sensor analysis, instantly detecting anomalies, harsh braking, or distress sounds.',
                  'کمپیوٹر وژن اور صوتی سینسرز کے ذریعے ڈرائیور کی توجہ اور گاڑی کی کیبن ٹیلی میٹری کو مسلسل مانیٹر کرتا ہے تاکہ کسی بھی ہنگامی صورتحال کا فوری سراغ لگایا جا سکے۔'
                )}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-zinc-700 dark:text-zinc-200">{tr(lang, 'Cabin Camera Feed', 'کیبن کیمرا فیڈ')}</span>
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  </div>
                  <div className="h-28 rounded-xl bg-black border border-zinc-800 flex flex-col items-center justify-center p-3 text-center text-zinc-400 gap-1.5">
                    <Eye className="w-6 h-6 text-[#F4C430]" />
                    <span className="text-[11px] font-mono">AI Vision: Driver Alert & Focused</span>
                  </div>
                </div>

                <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-zinc-700 dark:text-zinc-200">{tr(lang, 'Acoustic Distress Sensor', 'صوتی ہنگامی سینسر')}</span>
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  </div>
                  <div className="h-28 rounded-xl bg-black border border-zinc-800 flex flex-col items-center justify-center p-3 text-center text-zinc-400 gap-1.5">
                    <Volume2 className="w-6 h-6 text-[#F4C430]" />
                    <span className="text-[11px] font-mono">Audio DB: Normal Cabin Ambient</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activePillar === 3 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#D4A017]">
                    PILLAR 3 · REAL-TIME MARKET INTELLIGENCE
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Dynamic Pricing & Supply-Demand Equilibrium', 'ڈائنامک پرائسنگ اور سپلائی ڈیمانڈ توازن')}
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-[#F4C430]">SURGE: ACTIVE</span>
              </div>

              <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'The Dynamic Pricing Algorithm analyzes weather conditions, commuter demand spikes, and active pro partner supply in seconds to compute fair, transparent PKR tariffs.',
                  'ڈائنامک پرائسنگ الگورتھم موسمی حالات، مسافروں کی طلب اور ڈرائیورز کی سپلائی کا تجزیہ کر کے سیکنڈز میں شفاف اور منصفانہ کرائے متعین کرتا ہے۔'
                )}
              </p>

              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => { setSurgeDemand('normal'); setCalculatedMultiplier(1.0); }}
                  className={`p-4 rounded-2xl border text-center font-bold transition-all ${
                    surgeDemand === 'normal'
                      ? 'bg-[#D4A017] text-[#0D0D10] border-[#F4C430]'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                  }`}
                >
                  <div className="text-xs uppercase">Normal Hours</div>
                  <div className="text-base font-black mt-1">1.0x Fare</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setSurgeDemand('peak'); setCalculatedMultiplier(1.25); }}
                  className={`p-4 rounded-2xl border text-center font-bold transition-all ${
                    surgeDemand === 'peak'
                      ? 'bg-[#D4A017] text-[#0D0D10] border-[#F4C430]'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                  }`}
                >
                  <div className="text-xs uppercase">Peak Rush</div>
                  <div className="text-base font-black mt-1">1.25x Surge</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setSurgeDemand('rain'); setCalculatedMultiplier(1.4); }}
                  className={`p-4 rounded-2xl border text-center font-bold transition-all ${
                    surgeDemand === 'rain'
                      ? 'bg-[#D4A017] text-[#0D0D10] border-[#F4C430]'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                  }`}
                >
                  <div className="text-xs uppercase">Rain / Weather</div>
                  <div className="text-base font-black mt-1">1.40x Surge</div>
                </button>
              </div>

              <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-center justify-between">
                <div>
                  <div className="font-bold text-sm">{tr(lang, 'Calculated Multiplier', 'حساب شدہ ملٹی پلائر')}</div>
                  <div className="text-xs text-zinc-400">{tr(lang, 'Updated via Gemini Real-time Pricing API', 'جیمنائی رئیل ٹائم پرائسنگ API کے ذریعے اپڈیٹ')}</div>
                </div>
                <div className="font-mono text-2xl font-black text-[#F4C430]">
                  {calculatedMultiplier}x
                </div>
              </div>
            </div>
          )}

          {activePillar === 4 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#D4A017]">
                    PILLAR 4 · BIOMETRIC & BEHAVIORAL AI
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Intelligent Driver Fatigue & Drowsiness Assistance', 'ذہین ڈرائیور تھکن اور غنودگی اسسٹنٹ')}
                  </h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono text-xs font-bold">
                  ACTIVE DEFENSE
                </span>
              </div>

              <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'Monitors biometric steering patterns, eye-blink frequency, and driving duration. Automatically triggers active alerts and suggests rest stops when driver fatigue is detected.',
                  'اسٹیئرنگ پیٹرنز، پلک جھپکنے کی رفتار اور ڈرائیونگ کے دورانیے کو مانیٹر کرتا ہے۔ تھکن محسوس ہونے پر خودکار الرٹ اور ریسٹ سٹاپ کی تجاویز دیتا ہے۔'
                )}
              </p>

              <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold">{tr(lang, 'Driver Fatigue Index', 'ڈرائیور کی تھکن کا انڈیکس')}</div>
                    <div className="text-xs text-zinc-400">{tr(lang, 'Continuous biometric pattern telemetry', 'مسلسل بایومیٹرک ٹیلی میٹری')}</div>
                  </div>
                  <div className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 font-mono font-bold text-xs">
                    Normal (12%)
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrowsinessAlert(!drowsinessAlert)}
                  className={`w-full py-3 rounded-xl font-bold text-xs transition-colors ${
                    drowsinessAlert ? 'bg-red-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                  }`}
                >
                  {drowsinessAlert
                    ? tr(lang, '⚠️ Drowsiness Simulated! Tap to Reset', '⚠️ غنودگی کی شبیہ فعال! ری سیٹ کریں')
                    : tr(lang, 'Simulate Driver Fatigue Alert', 'ڈرائیور تھکن کے الرٹ کی جانچ کریں')}
                </button>

                {drowsinessAlert && (
                  <div className="p-3 rounded-xl bg-red-950/70 border border-red-800 text-red-200 text-xs flex items-center gap-2.5 animate-bounce">
                    <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
                    <span>{tr(lang, 'Active Intervention: Gemini AI suggests immediate 15-minute break and triggers cabin acoustic alert.', 'فعال مداخلت: جیمنائی اے آئی فوری 15 منٹ کے وقفے کی تجویز دیتا ہے۔')}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-zinc-900 px-6 py-4 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400 shrink-0">
          <span>{tr(lang, 'PRO RIDER AI Autonomous Intelligence Core', 'پرو رائیڈر اے آئی خودمختار انٹیلی جنس کور')}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-extrabold"
          >
            {tr(lang, 'Close Ecosystem Dashboard', 'ڈیش بورڈ بند کریں')}
          </button>
        </div>
      </div>
    </div>
  );
};
