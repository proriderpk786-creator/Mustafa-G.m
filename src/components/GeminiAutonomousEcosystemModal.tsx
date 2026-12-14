import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  DollarSign,
  Eye,
  Loader2,
  RefreshCw,
  Route,
  ShieldAlert,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import { apiRequest } from '../utils/api';

interface EcosystemOverviewResponse {
  metrics: {
    onlinePartners: number;
    searchingRides: number;
    activeTrips: number;
  };
  safetyEvents: Array<{
    id: string;
    booking_id: string | null;
    reporter_role: string;
    event_type: string;
    severity: 'info' | 'warning' | 'critical';
    summary: string;
    ai_guidance: string;
    status: 'open' | 'resolved';
    created_at: string;
  }>;
  driverTelemetry: Array<{
    partner_id: string;
    partner_name: string;
    operating_city?: string;
    continuous_drive_mins: number;
    harsh_events_count: number;
    fatigue_score: number;
    fatigue_status: string;
    last_ai_tip: string;
    updated_at: string;
  }>;
}

interface GeminiAutonomousEcosystemModalProps {
  isOpen: boolean;
  lang: Language;
  initialPillar?: 1 | 2 | 3 | 4;
  onClose: () => void;
  onSafetyUpdated?: () => void;
}

export const GeminiAutonomousEcosystemModal: React.FC<GeminiAutonomousEcosystemModalProps> = ({
  isOpen,
  lang,
  initialPillar = 1,
  onClose,
  onSafetyUpdated,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const [activePillar, setActivePillar] = useState<1 | 2 | 3 | 4>(initialPillar);
  const [overview, setOverview] = useState<EcosystemOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Pillar 1: Predictive Routing
  const [routingCity, setRoutingCity] = useState('Islamabad / Rawalpindi');
  const [pickupLabel, setPickupLabel] = useState('Faizabad Interchange, Islamabad');
  const [dropoffLabel, setDropoffLabel] = useState('Blue Area Jinnah Avenue, Islamabad');
  const [routeDistanceKm, setRouteDistanceKm] = useState(14);
  const [routeResult, setRouteResult] = useState<{
    recommendedCorridor: string;
    alternateCorridor: string;
    congestionScore: number;
    estimatedTimeSavedMin: number;
    fuelEfficiencyGainPct: number;
    advisorySummary: string;
    modelUsed?: string;
  } | null>(null);
  const [routeBusy, setRouteBusy] = useState(false);

  // Pillar 2: Multi-Dimensional Safety Monitoring
  const [safetySpeedKmh, setSafetySpeedKmh] = useState(62);
  const [safetyAcousticDb, setSafetyAcousticDb] = useState(64);
  const [safetyNotes, setSafetyNotes] = useState('Routine cabin vision & acoustic telemetry scan');
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // Pillar 3: Dynamic Pricing
  const [pricingWeather, setPricingWeather] = useState<'clear' | 'rain' | 'fog' | 'peak_rush'>('clear');
  const [pricingBaseFare, setPricingBaseFare] = useState(650);
  const [pricingResult, setPricingResult] = useState<{
    multiplier: number;
    demandLevel: string;
    recommendedFarePkr: number;
    liveSupplyCount: number;
    liveDemandCount: number;
    rationale: string;
    modelUsed?: string;
  } | null>(null);
  const [pricingBusy, setPricingBusy] = useState(false);

  // Pillar 4: Driver Assistance
  const [driveMinsInput, setDriveMinsInput] = useState(95);
  const [harshEventsInput, setHarshEventsInput] = useState(1);
  const [driverCheckResult, setDriverCheckResult] = useState<{
    fatigueScore: number;
    fatigueStatus: string;
    breakRecommendedMin: number;
    interventionMessage: string;
    tripsToday?: number;
    modelUsed?: string;
  } | null>(null);
  const [driverCheckBusy, setDriverCheckBusy] = useState(false);

  useEffect(() => {
    if (isOpen) setActivePillar(initialPillar);
  }, [isOpen, initialPillar]);

  const loadOverview = useCallback(async () => {
    if (!isOpen) return;
    setLoadingOverview(true);
    try {
      const data = await apiRequest<EcosystemOverviewResponse>('/api/admin/ecosystem-overview', {
        role: 'admin',
      });
      setOverview(data);
    } catch {
      // ignore if temporarily offline
    } finally {
      setLoadingOverview(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      void loadOverview();
    }
  }, [isOpen, loadOverview]);

  if (!isOpen) return null;

  const runPillar1Routing = async () => {
    if (routeBusy) return;
    setRouteBusy(true);
    try {
      const res = await apiRequest<any>('/api/ai/predictive-route', {
        method: 'POST',
        role: 'admin',
        body: {
          city: routingCity,
          pickupLabel,
          dropoffLabel,
          distanceKm: routeDistanceKm,
          durationMin: Math.round(routeDistanceKm * 1.8),
          lang,
        },
      });
      setRouteResult(res);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Predictive routing request failed.', 'روٹ تجزیہ مکمل نہیں ہو سکا۔'));
    } finally {
      setRouteBusy(false);
    }
  };

  const runPillar2SafetyScan = async (eventType: 'vision_check' | 'acoustic_anomaly') => {
    if (safetyBusy) return;
    setSafetyBusy(true);
    try {
      const res = await apiRequest<any>('/api/ai/safety-monitor', {
        method: 'POST',
        role: 'admin',
        body: {
          eventType,
          city: routingCity,
          speedKmh: safetySpeedKmh,
          acousticLevelDb: safetyAcousticDb,
          notes: safetyNotes,
          lang,
        },
      });
      toast.info(res?.recommendedResponse || res?.actionRequired || tr(lang, 'Safety scan logged.', 'حفاظتی جانچ ریکارڈ ہو گئی۔'));
      await loadOverview();
      onSafetyUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Safety telemetry check failed.', 'سیفٹی مانیٹرنگ ناکام رہی۔'));
    } finally {
      setSafetyBusy(false);
    }
  };

  const resolveSafetyEvent = async (id: string) => {
    setResolvingId(id);
    try {
      await apiRequest(`/api/admin/safety-events/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        role: 'admin',
      });
      toast.success(tr(lang, 'Safety incident marked resolved.', 'حفاظتی واقعہ حل شدہ قرار دے دیا گیا۔'));
      await loadOverview();
      onSafetyUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to resolve alert.', 'الرٹ حل نہیں ہو سکا۔'));
    } finally {
      setResolvingId(null);
    }
  };

  const runPillar3DynamicPricing = async () => {
    if (pricingBusy) return;
    setPricingBusy(true);
    try {
      const res = await apiRequest<any>('/api/ai/dynamic-pricing', {
        method: 'POST',
        role: 'admin',
        body: {
          city: routingCity,
          serviceType: 'pick_and_drop',
          vehicleName: 'Economy Sedan',
          baseFarePkr: pricingBaseFare,
          weatherCondition: pricingWeather,
          lang,
        },
      });
      setPricingResult(res);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Dynamic pricing API failed.', 'ڈائنامک پرائسنگ تجزیہ ناکام رہا۔'));
    } finally {
      setPricingBusy(false);
    }
  };

  const runPillar4DriverCheck = async (targetPartnerId?: string, targetPartnerName?: string) => {
    if (driverCheckBusy) return;
    setDriverCheckBusy(true);
    try {
      const res = await apiRequest<any>('/api/ai/driver-assistance', {
        method: 'POST',
        role: 'admin',
        body: {
          partnerId: targetPartnerId,
          partnerName: targetPartnerName || 'Fleet Captain',
          continuousDriveMins: driveMinsInput,
          harshEvents: harshEventsInput,
          lang,
        },
      });
      setDriverCheckResult(res);
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Driver fatigue analysis failed.', 'ڈرائیور تھکن تجزیہ ناکام رہا۔'));
    } finally {
      setDriverCheckBusy(false);
    }
  };

  const openAlertsCount = (overview?.safetyEvents || []).filter((e) => e.status === 'open').length;

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-3xl overflow-hidden shadow-2xl border ${
          isDark ? 'bg-[#101116] border-ds-gold/50 text-white' : 'bg-white border-zinc-200 text-ds-text'
        }`}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-ds-obsidian via-[#1B1910] to-ds-obsidian text-white px-5 sm:px-6 py-4 flex items-center justify-between border-b-2 border-ds-gold shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FEF08A] via-ds-gold-bright to-ds-gold text-ds-text flex items-center justify-center shadow-lg shrink-0">
              <Brain className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-black text-base sm:text-lg text-white flex flex-wrap items-center gap-2">
                <span className="truncate">{tr(lang, 'Gemini Autonomous Transport Ecosystem', 'جیمنائی خودمختار ٹرانسپورٹ ایکو سسٹم')}</span>
                <span className="px-2 py-0.5 rounded-full bg-ds-gold/20 border border-ds-gold text-ds-gold-bright text-ds-2xs font-mono font-bold">
                  LIVE 4-PILLAR CORE
                </span>
              </div>
              <p className="text-xs text-zinc-300 truncate">
                {overview
                  ? tr(
                      lang,
                      `Online Captains: ${overview.metrics.onlinePartners} · Searching: ${overview.metrics.searchingRides} · Active Trips: ${overview.metrics.activeTrips}`,
                      `آن لائن کیپٹنز: ${overview.metrics.onlinePartners} · زیرِ تلاش: ${overview.metrics.searchingRides} · جاری سفر: ${overview.metrics.activeTrips}`
                    )
                  : tr(lang, 'Powered by Google Gemini AI Core · Live Telemetry', 'گوگل جیمنائی اے آئی کور · لائیو ٹیلی میٹری')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingOverview}
              onClick={() => void loadOverview()}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white"
              title={tr(lang, 'Refresh Telemetry', 'ڈیٹا تازہ کریں')}
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin text-ds-gold-bright' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 4 Pillars Nav */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-zinc-900 border-b border-zinc-800 p-2 gap-2 text-xs font-bold text-center shrink-0">
          <button
            type="button"
            onClick={() => setActivePillar(1)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 1
                ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold text-ds-text shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Route className="w-4 h-4" />
            <span className="truncate">{tr(lang, '1. Predictive Routing', '1. پریڈکٹیو روٹنگ')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePillar(2)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all relative ${
              activePillar === 2
                ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold text-ds-text shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span className="truncate">{tr(lang, '2. Safety & Vision', '2. حفاظتی مانیٹرنگ')}</span>
            {openAlertsCount > 0 && (
              <span className="absolute top-1.5 right-2 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-ds-3xs font-mono">
                {openAlertsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActivePillar(3)}
            className={`py-3 px-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
              activePillar === 3
                ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold text-ds-text shadow-md font-extrabold'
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
                ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold text-ds-text shadow-md font-extrabold'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span className="truncate">{tr(lang, '4. Driver Assistant', '4. ذہین ڈرائیور اسسٹنٹ')}</span>
          </button>
        </div>

        {/* Pillar Content Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5 text-xs sm:text-sm">
          {activePillar === 1 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div>
                  <span className="text-ds-2xs font-black uppercase tracking-widest text-ds-gold">
                    PILLAR 1 · LIVE PREDICTIVE ROUTING
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Predictive Routing & Traffic Optimization', 'پریڈکٹیو روٹنگ اور ٹریفک آپٹیمائزیشن')}
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-500">● SERVER GEMINI API</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Corridor City', 'شہر')}</label>
                  <input
                    type="text"
                    value={routingCity}
                    onChange={(e) => setRoutingCity(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Distance (km)', 'فاصلہ (کلومیٹر)')}</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={routeDistanceKm}
                    onChange={(e) => setRouteDistanceKm(Math.max(1, Number(e.target.value) || 1))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Origin', 'پِک اپ')}</label>
                  <input
                    type="text"
                    value={pickupLabel}
                    onChange={(e) => setPickupLabel(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Destination', 'منزل')}</label>
                  <input
                    type="text"
                    value={dropoffLabel}
                    onChange={(e) => setDropoffLabel(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={routeBusy}
                onClick={() => void runPillar1Routing()}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text font-extrabold text-xs flex items-center justify-center gap-2 shadow-md disabled:opacity-60"
              >
                {routeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{tr(lang, 'Compute Live Gemini Predictive Route', 'لائیو جیمنائی پریڈکٹیو روٹ نکالیں')}</span>
              </button>

              {routeResult && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="text-ds-micro text-zinc-500 font-bold">{tr(lang, 'Primary Corridor', 'تجویز کردہ راستہ')}</div>
                      <div className="font-display font-bold text-sm text-ds-gold mt-1">{routeResult.recommendedCorridor}</div>
                      <div className="text-ds-micro text-zinc-400 mt-0.5">{tr(lang, 'Alt:', 'متبادل:')} {routeResult.alternateCorridor}</div>
                    </div>
                    <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="text-ds-micro text-zinc-500 font-bold">{tr(lang, 'Time Saved & Congestion', 'وقت کی بچت')}</div>
                      <div className="font-display font-bold text-sm text-emerald-500 mt-1">
                        -{routeResult.estimatedTimeSavedMin} mins
                      </div>
                      <div className="text-ds-micro text-zinc-400 mt-0.5">Congestion: {routeResult.congestionScore}/100</div>
                    </div>
                    <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="text-ds-micro text-zinc-500 font-bold">{tr(lang, 'Fuel Efficiency', 'ایندھن کی بچت')}</div>
                      <div className="font-display font-bold text-sm text-ds-gold mt-1">
                        +{routeResult.fuelEfficiencyGainPct}% Saved
                      </div>
                      <div className="text-ds-micro text-zinc-400 mt-0.5 font-mono">{routeResult.modelUsed || 'gemini'}</div>
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl border border-ds-gold/40 bg-ds-obsidian-soft text-white text-xs leading-relaxed">
                    {routeResult.advisorySummary}
                  </div>
                </div>
              )}
            </div>
          )}

          {activePillar === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div>
                  <span className="text-ds-2xs font-black uppercase tracking-widest text-ds-gold">
                    PILLAR 2 · COMPUTER VISION & ACOUSTIC TELEMETRY
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Multi-Dimensional Safety Monitoring', 'کثیر جہتی حفاظتی مانیٹرنگ سسٹم')}
                  </h3>
                </div>
                <span className={`px-3 py-1 rounded-full font-mono text-xs font-bold border ${
                  openAlertsCount > 0
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                }`}>
                  {openAlertsCount > 0 ? `${openAlertsCount} OPEN ALERTS` : 'ALL CLEAR'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Speed (km/h)', 'رفتار')}</label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={safetySpeedKmh}
                    onChange={(e) => setSafetySpeedKmh(Number(e.target.value) || 0)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Cabin Sound (dB)', 'صوتی سطح (dB)')}</label>
                  <input
                    type="number"
                    min={20}
                    max={130}
                    value={safetyAcousticDb}
                    onChange={(e) => setSafetyAcousticDb(Number(e.target.value) || 50)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">{tr(lang, 'Sensor Note', 'سینسر نوٹ')}</label>
                  <input
                    type="text"
                    value={safetyNotes}
                    onChange={(e) => setSafetyNotes(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-xs ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={safetyBusy}
                  onClick={() => void runPillar2SafetyScan('vision_check')}
                  className="py-2.5 px-3 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Eye className="w-4 h-4" />
                  <span>{tr(lang, 'Run Vision Telemetry Check', 'وژن ٹیلی میٹری اسکین')}</span>
                </button>
                <button
                  type="button"
                  disabled={safetyBusy}
                  onClick={() => void runPillar2SafetyScan('acoustic_anomaly')}
                  className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{tr(lang, 'Evaluate Acoustic Distress', 'صوتی ہنگامی جانچ')}</span>
                </button>
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-xs uppercase tracking-wider text-zinc-500">
                  {tr(lang, 'Live Safety Incidents & SOS Feed', 'لائیو حفاظتی واقعات اور SOS فیڈ')}
                </h4>
                {(overview?.safetyEvents || []).length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-zinc-700 text-center text-xs text-zinc-400">
                    {tr(lang, 'No safety events recorded yet.', 'ابھی کوئی حفاظتی واقعہ ریکارڈ نہیں ہوا۔')}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {(overview?.safetyEvents || []).map((ev) => (
                      <div
                        key={ev.id}
                        className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                          ev.status === 'open' && ev.severity === 'critical'
                            ? 'bg-rose-950/40 border-rose-500/60 text-rose-100'
                            : ev.status === 'open'
                            ? 'bg-amber-950/30 border-amber-500/50 text-amber-100'
                            : isDark
                            ? 'bg-zinc-900 border-zinc-800 text-zinc-300'
                            : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 font-mono font-bold">
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            <span>{ev.event_type.toUpperCase()}</span>
                            <span className="opacity-60">·</span>
                            <span>{ev.booking_id || ev.reporter_role}</span>
                            <span className={`px-1.5 py-0.2 rounded text-ds-2xs uppercase ${
                              ev.status === 'open' ? 'bg-rose-600 text-white' : 'bg-emerald-600/20 text-emerald-400'
                            }`}>
                              {ev.status}
                            </span>
                          </div>
                          <p className="font-semibold">{ev.summary}</p>
                          {ev.ai_guidance && <p className="text-ds-micro opacity-80">{ev.ai_guidance}</p>}
                        </div>
                        {ev.status === 'open' && (
                          <button
                            type="button"
                            disabled={resolvingId === ev.id}
                            onClick={() => void resolveSafetyEvent(ev.id)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-ds-micro shrink-0"
                          >
                            {resolvingId === ev.id ? '...' : tr(lang, 'Mark Resolved', 'حل شدہ کریں')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activePillar === 3 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div>
                  <span className="text-ds-2xs font-black uppercase tracking-widest text-ds-gold">
                    PILLAR 3 · REAL-TIME MARKET EQUILIBRIUM
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Dynamic Pricing & Supply-Demand Engine', 'ڈائنامک پرائسنگ اور سپلائی ڈیمانڈ توازن')}
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-ds-gold-bright">
                  LIVE SUPPLY: {overview?.metrics.onlinePartners ?? 0} · DEMAND: {overview?.metrics.searchingRides ?? 0}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['clear', 'peak_rush', 'rain', 'fog'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPricingWeather(w)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold uppercase ${
                      pricingWeather === w
                        ? 'bg-ds-gold text-ds-text border-ds-gold-bright'
                        : isDark
                        ? 'bg-zinc-900 border-zinc-800 text-zinc-300'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                    }`}
                  >
                    {w.replace('_', ' ')}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[10rem]">
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">
                    {tr(lang, 'Base Tariff (PKR)', 'بنیادی کرایہ (روپے)')}
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={50000}
                    value={pricingBaseFare}
                    onChange={(e) => setPricingBaseFare(Math.max(100, Number(e.target.value) || 100))}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <button
                  type="button"
                  disabled={pricingBusy}
                  onClick={() => void runPillar3DynamicPricing()}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text font-extrabold text-xs flex items-center gap-2 disabled:opacity-60"
                >
                  {pricingBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <DollarSign className="w-4 h-4" />}
                  <span>{tr(lang, 'Calculate Live AI Tariff', 'لائیو اے آئی کرایہ نکالیں')}</span>
                </button>
              </div>

              {pricingResult && (
                <div className="p-4 rounded-2xl border border-ds-gold/50 bg-ds-obsidian-soft text-white space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-ds-micro text-zinc-400 block">{tr(lang, 'Recommended Fare', 'تجویز کردہ کرایہ')}</span>
                      <span className="font-mono text-2xl font-black text-ds-gold-bright">
                        Rs. {Number(pricingResult.recommendedFarePkr || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-right font-mono">
                      <span className="text-lg font-black text-emerald-400">{pricingResult.multiplier}x</span>
                      <span className="block text-ds-2xs text-zinc-400 uppercase">{pricingResult.demandLevel}</span>
                    </div>
                  </div>
                  <p className="text-xs text-zinc-300">{pricingResult.rationale}</p>
                  <div className="text-ds-micro font-mono text-zinc-400 pt-1">
                    Live Drivers: {pricingResult.liveSupplyCount} · Searching Rides: {pricingResult.liveDemandCount}
                  </div>
                </div>
              )}
            </div>
          )}

          {activePillar === 4 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                <div>
                  <span className="text-ds-2xs font-black uppercase tracking-widest text-ds-gold">
                    PILLAR 4 · BIOMETRIC & FATIGUE INTERVENTION
                  </span>
                  <h3 className="font-display text-xl font-bold">
                    {tr(lang, 'Intelligent Driver Fatigue Monitoring', 'ذہین ڈرائیور تھکن اور غنودگی اسسٹنٹ')}
                  </h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono text-xs font-bold">
                  ACTIVE DEFENSE
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">
                    {tr(lang, 'Continuous Drive Duration (mins)', 'مسلسل ڈرائیونگ دورانیہ (منٹ)')}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={720}
                    value={driveMinsInput}
                    onChange={(e) => setDriveMinsInput(Math.max(5, Number(e.target.value) || 5))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-ds-micro font-bold text-zinc-500 mb-1">
                    {tr(lang, 'Harsh Braking / Variance Events', 'اچانک بریک / رفتار کی تبدیلی')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={harshEventsInput}
                    onChange={(e) => setHarshEventsInput(Math.max(0, Number(e.target.value) || 0))}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={driverCheckBusy}
                onClick={() => void runPillar4DriverCheck()}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text font-extrabold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {driverCheckBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
                <span>{tr(lang, 'Evaluate Driver Fatigue Telemetry', 'ڈرائیور تھکن ٹیلی میٹری چیک کریں')}</span>
              </button>

              {driverCheckResult && (
                <div className={`p-4 rounded-2xl border flex items-start gap-3 text-xs ${
                  driverCheckResult.fatigueStatus === 'critical'
                    ? 'bg-red-950/60 border-red-600 text-red-100'
                    : driverCheckResult.fatigueStatus === 'break_recommended'
                    ? 'bg-amber-950/50 border-amber-500 text-amber-100'
                    : 'bg-emerald-950/40 border-emerald-600 text-emerald-100'
                }`}>
                  {driverCheckResult.fatigueStatus === 'alert' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div className="font-mono font-bold">
                      Status: {driverCheckResult.fatigueStatus.toUpperCase()} · Score: {driverCheckResult.fatigueScore}%
                      {driverCheckResult.breakRecommendedMin > 0 && ` · Suggested Break: ${driverCheckResult.breakRecommendedMin} min`}
                    </div>
                    <p>{driverCheckResult.interventionMessage}</p>
                  </div>
                </div>
              )}

              {(overview?.driverTelemetry || []).length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-zinc-500">
                    {tr(lang, 'Live Fleet Captain Telemetry Log', 'لائیو کیپٹن تھکن ٹیلی میٹری ریکارڈ')}
                  </h4>
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {(overview?.driverTelemetry || []).map((dt) => (
                      <div
                        key={dt.partner_id}
                        className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                          isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold flex items-center gap-2">
                            <span>{dt.partner_name}</span>
                            <span className="font-mono text-ds-2xs px-1.5 py-0.5 rounded bg-ds-gold/20 text-ds-gold">
                              {dt.fatigue_status.toUpperCase()} · {dt.fatigue_score}%
                            </span>
                          </div>
                          <p className="text-ds-micro opacity-75 truncate">{dt.last_ai_tip}</p>
                        </div>
                        <span className="font-mono text-ds-micro text-zinc-400 shrink-0">
                          {dt.continuous_drive_mins}m drive
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-zinc-900 px-6 py-4 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400 shrink-0">
          <span>{tr(lang, 'PRO RIDER AI Autonomous Intelligence Core', 'پرو رائیڈر اے آئی خودمختار انٹیلی جنس کور')}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold"
          >
            {tr(lang, 'Close Ecosystem Dashboard', 'ڈیش بورڈ بند کریں')}
          </button>
        </div>
      </div>
    </div>
  );
};
