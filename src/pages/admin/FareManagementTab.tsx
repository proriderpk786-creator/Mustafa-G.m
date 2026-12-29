import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Car,
  DollarSign,
  Edit3,
  Percent,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  TrendingUp,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { AdminSlidingToggle } from '../../components/AdminSlidingToggle';
import type { ToastType } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import { apiRequest } from '../../utils/api';
import { DEFAULT_PICK_AND_DROP_MIN_LOCKS } from '../../utils/scheduledFarePricing';
import type { FleetCategory, Language, UiControlsConfig } from '../../types';

interface FareManagementTabProps {
  fleet: FleetCategory[];
  settings: Record<string, string>;
  uiControls?: UiControlsConfig;
  lang?: Language;
  onSyncMonthlyMinLocks?: (locks: Record<string, number>) => Promise<void>;
  onSyncInstantCommissionControls?: (payload: {
    instantCommissionEnabled: boolean;
    instantCommissionPct: number;
  }) => Promise<void>;
  onReload: () => Promise<void>;
  onShowToast: (msg: string, type?: ToastType) => void;
}

export const FareManagementTab: React.FC<FareManagementTabProps> = ({
  fleet,
  settings,
  uiControls,
  lang = 'en',
  onSyncMonthlyMinLocks,
  onSyncInstantCommissionControls,
  onReload,
  onShowToast,
}) => {
  // Separate Instant Booking vs Monthly Pick & Drop Fare Controls
  const [fareScope, setFareScope] = useState<'instant' | 'monthly'>('instant');

  // Editing a single vehicle's tariff
  const [editingFleet, setEditingFleet] = useState<FleetCategory | null>(null);
  const [editTariffForm, setEditTariffForm] = useState<Partial<FleetCategory>>({});
  const [savingTariff, setSavingTariff] = useState(false);

  // Global settings form
  const isDirtyRef = useRef(false);
  const lastSavedAtRef = useRef(0);
  const lastSettingsSigRef = useRef('');

  const [localSettings, setLocalSettingsRaw] = useState<Record<string, string>>(() => ({
    go_now_min_offer_pct: settings.go_now_min_offer_pct || '80',
    go_now_max_offer_pct: settings.go_now_max_offer_pct || '135',
    return_journey_multiplier: settings.return_journey_multiplier || '1.85',
    ride_sharing_seat_discount_pct: settings.ride_sharing_seat_discount_pct || '20',
    fuel_sharing_rate_factor: settings.fuel_sharing_rate_factor || '0.75',
    schedule_rate_per_km: settings.schedule_rate_per_km || '38',
    schedule_default_pickup: settings.schedule_default_pickup || '09:15 AM',
    schedule_default_drop: settings.schedule_default_drop || '06:00 PM',
    surge_multiplier_low: settings.surge_multiplier_low || '1.0',
    surge_multiplier_medium: settings.surge_multiplier_medium || '1.25',
    surge_multiplier_high: settings.surge_multiplier_high || '1.50',
    min_cancellation_fee_pkr: settings.min_cancellation_fee_pkr || '100',
    cancellation_grace_sec: settings.cancellation_grace_sec || '10',
    cancellation_penalty_enabled: settings.cancellation_penalty_enabled || '1',
    driver_cancel_enabled: settings.driver_cancel_enabled || '0',
    // Exact user-specified cross-calculation tariff rules
    rate_economy_pick_drop_min: settings.rate_economy_pick_drop_min || '25',
    rate_economy_pick_drop_max: settings.rate_economy_pick_drop_max || '35',
    rate_economy_ride_share_min: settings.rate_economy_ride_share_min || '20',
    rate_economy_ride_share_max: settings.rate_economy_ride_share_max || '30',
    rate_economy_fuel_share_min: settings.rate_economy_fuel_share_min || '18',
    rate_economy_fuel_share_max: settings.rate_economy_fuel_share_max || '28',
    rate_comfort_addon_per_km: settings.rate_comfort_addon_per_km || '5',
    rate_sedan_addon_per_km: settings.rate_sedan_addon_per_km || '20',
    rate_luxury_multiplier_pct: settings.rate_luxury_multiplier_pct || '10',
    rate_comfort_pick_drop_min: settings.rate_comfort_pick_drop_min || '30',
    rate_comfort_pick_drop_max: settings.rate_comfort_pick_drop_max || '40',
    rate_comfort_plus_pick_drop_min: settings.rate_comfort_plus_pick_drop_min || '40',
    rate_comfort_plus_pick_drop_max: settings.rate_comfort_plus_pick_drop_max || '50',
    rate_luxury_pick_drop_min: settings.rate_luxury_pick_drop_min || '70',
    rate_luxury_pick_drop_max: settings.rate_luxury_pick_drop_max || '100',
    rate_van_7_min: settings.rate_van_7_min || '20',
    rate_van_7_max: settings.rate_van_7_max || '30',
    rate_van_12_min: settings.rate_van_12_min || '20',
    rate_van_12_max: settings.rate_van_12_max || '30',
    rate_van_15_min: settings.rate_van_15_min || '15',
    rate_van_15_max: settings.rate_van_15_max || '25',
    rate_coaster_min: settings.rate_coaster_min || '10',
    rate_coaster_max: settings.rate_coaster_max || '20',
    min_partner_wallet_pkr: settings.min_partner_wallet_pkr || '500',
    min_monthly_partner_wallet_pkr: settings.min_monthly_partner_wallet_pkr || '0',
    instant_commission_enabled: settings.instant_commission_enabled || (uiControls?.instantCommissionEnabled ? '1' : '0'),
    instant_commission_pct: settings.instant_commission_pct || '0',
    use_global_instant_commission: settings.use_global_instant_commission || '0',
    commission_deduction_mode: settings.commission_deduction_mode || 'on_accept',
    monthly_commission_pct: settings.monthly_commission_pct || '10',
    monthly_escrow_mode: settings.monthly_escrow_mode || 'per_duty_release',
    monthly_wallet_rule: settings.monthly_wallet_rule || 'passenger_advance',
    monthly_request_expiry_hours: settings.monthly_request_expiry_hours || '24',
    require_driver_proximity_for_arrived: settings.require_driver_proximity_for_arrived || '0',
    min_lock_economy:
      settings.min_lock_economy ||
      String(uiControls?.monthlyPickDropMinLocks?.economy ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.economy),
    min_lock_comfort:
      settings.min_lock_comfort ||
      String(uiControls?.monthlyPickDropMinLocks?.comfort ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.comfort),
    min_lock_comfort_plus:
      settings.min_lock_comfort_plus ||
      String(uiControls?.monthlyPickDropMinLocks?.['comfort-plus'] ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['comfort-plus']),
    min_lock_sedan:
      settings.min_lock_sedan ||
      String(uiControls?.monthlyPickDropMinLocks?.sedan ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.sedan),
    min_lock_suv:
      settings.min_lock_suv ||
      String(uiControls?.monthlyPickDropMinLocks?.suv ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.suv),
    min_lock_premium:
      settings.min_lock_premium ||
      String(uiControls?.monthlyPickDropMinLocks?.premium ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.premium),
    min_lock_luxury:
      settings.min_lock_luxury ||
      String(uiControls?.monthlyPickDropMinLocks?.luxury ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.luxury),
    min_lock_van_7:
      settings.min_lock_van_7 ||
      String(uiControls?.monthlyPickDropMinLocks?.['van-7'] ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-7']),
    min_lock_van_12:
      settings.min_lock_van_12 ||
      String(uiControls?.monthlyPickDropMinLocks?.['van-12'] ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-12']),
    min_lock_van_15:
      settings.min_lock_van_15 ||
      String(uiControls?.monthlyPickDropMinLocks?.['van-15'] ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-15']),
    min_lock_coaster:
      settings.min_lock_coaster ||
      String(uiControls?.monthlyPickDropMinLocks?.coaster ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.coaster),
  }));
  const setLocalSettings: React.Dispatch<React.SetStateAction<Record<string, string>>> = (updater) => {
    isDirtyRef.current = true;
    setLocalSettingsRaw(updater);
  };
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (isDirtyRef.current) return;
    if (Date.now() - lastSavedAtRef.current < 18000) return;
    let sig = '{}';
    try {
      sig = JSON.stringify(settings || {});
    } catch {
      sig = String(Date.now());
    }
    if (sig === lastSettingsSigRef.current) return;
    lastSettingsSigRef.current = sig;

    setLocalSettingsRaw((prev) => ({
      ...prev,
      ...settings,
      min_cancellation_fee_pkr: settings.min_cancellation_fee_pkr || prev.min_cancellation_fee_pkr || '100',
      cancellation_grace_sec: settings.cancellation_grace_sec || prev.cancellation_grace_sec || '10',
      cancellation_penalty_enabled:
        settings.cancellation_penalty_enabled || prev.cancellation_penalty_enabled || '1',
      driver_cancel_enabled: settings.driver_cancel_enabled || prev.driver_cancel_enabled || '0',
      min_partner_wallet_pkr: settings.min_partner_wallet_pkr || prev.min_partner_wallet_pkr || '500',
      min_monthly_partner_wallet_pkr:
        settings.min_monthly_partner_wallet_pkr || prev.min_monthly_partner_wallet_pkr || '0',
      instant_commission_enabled:
        settings.instant_commission_enabled || prev.instant_commission_enabled || '0',
      instant_commission_pct: settings.instant_commission_pct || prev.instant_commission_pct || '0',
      use_global_instant_commission:
        settings.use_global_instant_commission || prev.use_global_instant_commission || '0',
      commission_deduction_mode: settings.commission_deduction_mode || prev.commission_deduction_mode || 'on_accept',
      monthly_commission_pct: settings.monthly_commission_pct || prev.monthly_commission_pct || '10',
      monthly_escrow_mode: settings.monthly_escrow_mode || prev.monthly_escrow_mode || 'per_duty_release',
      monthly_wallet_rule: settings.monthly_wallet_rule || prev.monthly_wallet_rule || 'passenger_advance',
      monthly_request_expiry_hours:
        settings.monthly_request_expiry_hours || prev.monthly_request_expiry_hours || '24',
      require_driver_proximity_for_arrived:
        settings.require_driver_proximity_for_arrived || prev.require_driver_proximity_for_arrived || '0',
      min_lock_economy:
        settings.min_lock_economy ||
        String(uiControls?.monthlyPickDropMinLocks?.economy ?? prev.min_lock_economy ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.economy),
      min_lock_comfort:
        settings.min_lock_comfort ||
        String(uiControls?.monthlyPickDropMinLocks?.comfort ?? prev.min_lock_comfort ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.comfort),
      min_lock_comfort_plus:
        settings.min_lock_comfort_plus ||
        String(uiControls?.monthlyPickDropMinLocks?.['comfort-plus'] ?? prev.min_lock_comfort_plus ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['comfort-plus']),
      min_lock_sedan:
        settings.min_lock_sedan ||
        String(uiControls?.monthlyPickDropMinLocks?.sedan ?? prev.min_lock_sedan ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.sedan),
      min_lock_suv:
        settings.min_lock_suv ||
        String(uiControls?.monthlyPickDropMinLocks?.suv ?? prev.min_lock_suv ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.suv),
      min_lock_premium:
        settings.min_lock_premium ||
        String(uiControls?.monthlyPickDropMinLocks?.premium ?? prev.min_lock_premium ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.premium),
      min_lock_luxury:
        settings.min_lock_luxury ||
        String(uiControls?.monthlyPickDropMinLocks?.luxury ?? prev.min_lock_luxury ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.luxury),
      min_lock_van_7:
        settings.min_lock_van_7 ||
        String(uiControls?.monthlyPickDropMinLocks?.['van-7'] ?? prev.min_lock_van_7 ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-7']),
      min_lock_van_12:
        settings.min_lock_van_12 ||
        String(uiControls?.monthlyPickDropMinLocks?.['van-12'] ?? prev.min_lock_van_12 ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-12']),
      min_lock_van_15:
        settings.min_lock_van_15 ||
        String(uiControls?.monthlyPickDropMinLocks?.['van-15'] ?? prev.min_lock_van_15 ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-15']),
      min_lock_coaster:
        settings.min_lock_coaster ||
        String(uiControls?.monthlyPickDropMinLocks?.coaster ?? prev.min_lock_coaster ?? DEFAULT_PICK_AND_DROP_MIN_LOCKS.coaster),
    }));
  }, [settings, uiControls?.monthlyPickDropMinLocks]);

  const openEditTariff = (f: FleetCategory) => {
    setEditingFleet(f);
    setEditTariffForm({
      base_fare_pkr: f.base_fare_pkr,
      per_km_min_pkr: f.per_km_min_pkr,
      per_km_max_pkr: f.per_km_max_pkr,
      waiting_charge_per_min: f.waiting_charge_per_min,
      extra_stop_pkr: f.extra_stop_pkr,
      commission_pct: f.commission_pct,
    });
  };

  const handleSaveTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFleet) return;
    setSavingTariff(true);
    try {
      await apiRequest(`/api/admin/fleet/${editingFleet.id}`, {
        method: 'PATCH',
        role: 'admin',
        body: {
          base_fare_pkr: Number(editTariffForm.base_fare_pkr),
          per_km_min_pkr: Number(editTariffForm.per_km_min_pkr),
          per_km_max_pkr: Number(editTariffForm.per_km_max_pkr),
          waiting_charge_per_min: Number(editTariffForm.waiting_charge_per_min),
          extra_stop_pkr: Number(editTariffForm.extra_stop_pkr),
          commission_pct: Number(editTariffForm.commission_pct),
        },
      });
      onShowToast(
        tr(
          lang,
          `Fare tariff updated for ${editingFleet.name}.`,
          `${editingFleet.name} کا کرایہ ریٹ اپڈیٹ کر دیا گیا۔`
        ),
        'success'
      );
      setEditingFleet(null);
      await onReload();
    } catch (err: any) {
      onShowToast(tr(lang, `Error saving tariff: ${err.message}`, `کرایہ محفوظ کرنے میں خرابی: ${err.message}`), 'error');
    } finally {
      setSavingTariff(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      try {
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          role: 'admin',
          body: localSettings,
        });
      } catch (apiErr: any) {
        // Still allow cloud uiControls sync even if backend settings API isn't reachable
        if (!onSyncMonthlyMinLocks) throw apiErr;
      }
      if (onSyncMonthlyMinLocks) {
        const cleanLock = (raw: string | undefined, fallback: number) => {
          const n = Math.round(Number(raw));
          return Number.isFinite(n) && n >= 1000 ? n : fallback;
        };
        await onSyncMonthlyMinLocks({
          economy: cleanLock(localSettings.min_lock_economy, DEFAULT_PICK_AND_DROP_MIN_LOCKS.economy),
          comfort: cleanLock(localSettings.min_lock_comfort, DEFAULT_PICK_AND_DROP_MIN_LOCKS.comfort),
          'comfort-plus': cleanLock(localSettings.min_lock_comfort_plus, DEFAULT_PICK_AND_DROP_MIN_LOCKS['comfort-plus']),
          sedan: cleanLock(localSettings.min_lock_sedan, DEFAULT_PICK_AND_DROP_MIN_LOCKS.sedan),
          suv: cleanLock(localSettings.min_lock_suv, DEFAULT_PICK_AND_DROP_MIN_LOCKS.suv),
          premium: cleanLock(localSettings.min_lock_premium, DEFAULT_PICK_AND_DROP_MIN_LOCKS.premium),
          luxury: cleanLock(localSettings.min_lock_luxury, DEFAULT_PICK_AND_DROP_MIN_LOCKS.luxury),
          'van-7': cleanLock(localSettings.min_lock_van_7, DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-7']),
          'van-12': cleanLock(localSettings.min_lock_van_12, DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-12']),
          'van-15': cleanLock(localSettings.min_lock_van_15, DEFAULT_PICK_AND_DROP_MIN_LOCKS['van-15']),
          coaster: cleanLock(localSettings.min_lock_coaster, DEFAULT_PICK_AND_DROP_MIN_LOCKS.coaster),
        });
      }
      if (onSyncInstantCommissionControls) {
        await onSyncInstantCommissionControls({
          instantCommissionEnabled: localSettings.instant_commission_enabled === '1',
          instantCommissionPct: Math.max(0, Math.min(50, Number(localSettings.instant_commission_pct) || 0)),
        });
      }
      lastSavedAtRef.current = Date.now();
      isDirtyRef.current = false;
      try {
        lastSettingsSigRef.current = JSON.stringify(localSettings);
      } catch {
        // ignore
      }
      onShowToast(
        tr(
          lang,
          'Global fare rules and per-vehicle minimum monthly locks saved & synced.',
          'عالمی کرایہ قوانین اور ہر گاڑی کے کم از کم ماہانہ لاک محفوظ اور سنک ہو گئے۔'
        ),
        'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(
        tr(lang, `Error saving fare rules: ${err.message}`, `کرایہ قوانین محفوظ کرنے میں خرابی: ${err.message}`),
        'error'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const sampleEconLock = Math.max(1000, Math.round(Number(localSettings.min_lock_economy || 15000)));
  const sampleMonthlyReturnMult = Number(localSettings.return_journey_multiplier || 1.85);
  const sampleEconPickDropMid = Math.round(
    (Number(localSettings.rate_economy_pick_drop_min || 35) + Number(localSettings.rate_economy_pick_drop_max || 45)) / 2
  );
  const sampleEconRideShareMid = Math.round(
    (Number(localSettings.rate_economy_ride_share_min || 30) + Number(localSettings.rate_economy_ride_share_max || 40)) / 2
  );
  const sampleEconFuelShareMid = Math.round(
    (Number(localSettings.rate_economy_fuel_share_min || 20) + Number(localSettings.rate_economy_fuel_share_max || 30)) / 2
  );
  const preview18kmPickDrop = Math.max(sampleEconLock, Math.round(18 * sampleEconPickDropMid * sampleMonthlyReturnMult * 22));
  const preview18kmRideShare = Math.round(18 * sampleEconRideShareMid * sampleMonthlyReturnMult * 22);
  const preview18kmFuelShare = Math.round(18 * sampleEconFuelShareMid * sampleMonthlyReturnMult * 22);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white p-6 rounded-3xl border border-[#DDD5C1] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#FFF9E6] border border-[#E5CF8B] text-[#8F6400] text-xs font-bold uppercase tracking-wider mb-2">
            <Sliders className="w-3.5 h-3.5" />
            {tr(lang, 'Super Admin Fare Controls', 'سپر ایڈمن کرایہ کنٹرول')}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0D0D10]">
            {tr(lang, 'Fare Structure & Tariff Management', 'کرایہ ڈھانچہ اور ریٹس کا انتظام')}
          </h1>
          <p className="text-xs text-zinc-600 mt-1 max-w-2xl">
            {tr(
              lang,
              'Instant Booking (Go Now) fares and Monthly Pick & Drop tariffs are cleanly separated below so rates never mix up.',
              'فوری رائیڈ (Go Now) اور ماہانہ پک اینڈ ڈراپ کے کرایے الگ الگ سیکشنز میں رکھے گئے ہیں تاکہ کسی قسم کی کنفیوژن نہ ہو۔'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onReload()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#DDD5C1] bg-[#FAF8F2] text-xs font-semibold text-[#0D0D10] hover:bg-[#F3EFE4] shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {tr(lang, 'Refresh Fares', 'کرایے تازہ کریں')}
        </button>
      </div>

      {/* Dedicated Instant Booking vs Monthly Pick & Drop Switcher */}
      <div className="bg-white p-2 rounded-2xl border border-[#DDD5C1] shadow-xs grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setFareScope('instant')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
            fareScope === 'instant'
              ? 'bg-[#0D0D10] border-[#DBA92F] text-white shadow-sm'
              : 'bg-[#FAF8F2] border-transparent text-[#0D0D10] hover:border-[#DDD5C1]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                fareScope === 'instant'
                  ? 'bg-[#DBA92F] text-[#0D0D10]'
                  : 'bg-white border border-[#DDD5C1] text-[#8F6400]'
              }`}
            >
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <span className="block font-display font-extrabold text-sm leading-tight truncate">
                {tr(lang, 'Instant Booking Fares (Go Now)', 'فوری بکنگ کے کرایے (Instant)')}
              </span>
              <span
                className={`block text-[11px] truncate mt-0.5 ${
                  fareScope === 'instant' ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Vehicle base fare, Go Now per-km, wallet gate & commission', 'گاڑی کا بنیادی کرایہ، فی کلومیٹر ریٹ، والیٹ اور کمیشن')}
              </span>
            </div>
          </div>
          {fareScope === 'instant' && (
            <span className="px-2 py-0.5 rounded-md bg-[#F4C430] text-[#0D0D10] text-[10px] font-black uppercase shrink-0">
              {tr(lang, 'Active', 'منتخب')}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setFareScope('monthly')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
            fareScope === 'monthly'
              ? 'bg-[#0D0D10] border-[#DBA92F] text-white shadow-sm'
              : 'bg-[#FAF8F2] border-transparent text-[#0D0D10] hover:border-[#DDD5C1]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                fareScope === 'monthly'
                  ? 'bg-[#DBA92F] text-[#0D0D10]'
                  : 'bg-white border border-[#DDD5C1] text-[#8F6400]'
              }`}
            >
              <Calendar className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <span className="block font-display font-extrabold text-sm leading-tight truncate">
                {tr(lang, 'Monthly Pick & Drop Fares', 'ماہانہ پک اینڈ ڈراپ کرایے')}
              </span>
              <span
                className={`block text-[11px] truncate mt-0.5 ${
                  fareScope === 'monthly' ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Pick & Drop (Per-Car Min Lock), Ride/Fuel Sharing, Vans & Escrow', 'پک اینڈ ڈراپ (ہر گاڑی کا کم از کم لاک)، رائیڈ/فیول شیئرنگ اور ایسکرو')}
              </span>
            </div>
          </div>
          {fareScope === 'monthly' && (
            <span className="px-2 py-0.5 rounded-md bg-[#F4C430] text-[#0D0D10] text-[10px] font-black uppercase shrink-0">
              {tr(lang, 'Active', 'منتخب')}
            </span>
          )}
        </button>
      </div>

      {/* =====================================================================
          TAB 1: INSTANT BOOKING (GO NOW) VEHICLE TARIFFS & RULES
         ===================================================================== */}
      {fareScope === 'instant' && (
        <>
          <div className="bg-white rounded-3xl border border-[#DDD5C1] shadow-sm overflow-hidden">
            <div className="p-5 border-b border-[#ECE6D8] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base text-[#0D0D10]">
                  {tr(lang, 'Instant Ride (Go Now) — Vehicle Tariff Matrix', 'فوری رائیڈ (Go Now) — گاڑیوں کا کرایہ چارٹ')}
                </h2>
                <p className="text-xs text-zinc-500">
                  {tr(lang, 'Used exclusively for on-demand Instant Bookings (Go Now). Does not overwrite Monthly Pick & Drop per-km formulas.', 'یہ ریٹس صرف فوری بکنگ (Go Now) کے لیے استعمال ہوتے ہیں۔ ماہانہ پک اینڈ ڈراپ کے ریٹس الگ ٹیب میں ہیں۔')}
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-[#8F6400] bg-[#FFF9E6] border border-[#E5CF8B] px-3 py-1 rounded-lg">
                {fleet.length} {tr(lang, 'Instant Categories', 'فوری کیٹیگریز')}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F2] border-b border-[#DDD5C1] text-zinc-500 uppercase tracking-wider text-ds-2xs">
                  <tr>
                    <th className="px-5 py-3.5">{tr(lang, 'Category', 'کیٹیگری')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Base Fare', 'بنیادی کرایہ')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Min / km', 'کم از کم/کلومیٹر')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Max / km', 'زیادہ/کلومیٹر')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Est. 10 km', 'تخمینہ 10 کلومیٹر')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Wait / min', 'انتظار / منٹ')}</th>
                    <th className="px-4 py-3.5 text-right">{tr(lang, 'Commission', 'کمیشن')}</th>
                    <th className="px-4 py-3.5 text-center">{tr(lang, 'Status', 'حالت')}</th>
                    <th className="px-5 py-3.5 text-right">{tr(lang, 'Action', 'کارروائی')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE6D8]">
                  {fleet.map((f) => {
                    const est10km = Math.round(
                      Number(f.base_fare_pkr || 0) +
                        10 * ((Number(f.per_km_min_pkr || 0) + Number(f.per_km_max_pkr || 0)) / 2)
                    );
                    return (
                      <tr key={f.id} className="hover:bg-[#FAF8F2]/80 transition-colors">
                        <td className="px-5 py-4">
                          <div className="font-bold text-[#0D0D10] text-sm">{f.name}</div>
                          <div className="text-ds-micro text-zinc-500 font-mono">
                            {f.seating_capacity} {tr(lang, 'Seats', 'سیٹیں')} · #{f.sort_order ?? 10}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-bold text-[#0D0D10] tabular-nums">
                          Rs. {Number(f.base_fare_pkr).toLocaleString()}
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-bold text-[#8F6400] tabular-nums">
                          Rs. {f.per_km_min_pkr}
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-bold text-[#8F6400] tabular-nums">
                          Rs. {f.per_km_max_pkr}
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-bold text-[#0D0D10] tabular-nums">
                          Rs. {est10km.toLocaleString()}
                        </td>
                        <td className="px-4 py-4 text-right font-mono text-zinc-700 tabular-nums">
                          Rs. {f.waiting_charge_per_min}
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                          {f.commission_pct}%
                        </td>
                        <td className="px-4 py-4 text-center">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-ds-2xs font-bold uppercase ${
                              f.is_active === 1
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-zinc-200 text-zinc-600'
                            }`}
                          >
                            {f.is_active === 1 ? tr(lang, 'Active', 'فعال') : tr(lang, 'Disabled', 'بند')}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditTariff(f)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0D0D10] hover:bg-zinc-800 text-white font-bold text-xs transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3 text-[#F4C430]" />
                            {tr(lang, 'Edit Tariff', 'کرایہ ترمیم')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="bg-white rounded-3xl border border-[#DDD5C1] shadow-sm p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECE6D8]">
              <div>
                <h2 className="font-display font-bold text-lg text-[#0D0D10]">
                  {tr(lang, 'Instant Ride Rules, Wallet Gate & Penalties', 'فوری رائیڈ قوانین، والیٹ حد اور پینلٹی')}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tr(lang, 'Controls Instant Ride commission, driver wallet balance gate, Go Now offer bounds, and cancellation rules.', 'فوری رائیڈ کمیشن، ڈرائیور والیٹ بیلنس، گو ناؤ آفر حدود اور کینسلیشن قوانین۔')}
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#DBA92F] hover:bg-[#e5b83b] text-[#0D0D10] font-bold text-xs shadow-sm transition-colors min-h-ds-touch cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingSettings
                  ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                  : tr(lang, 'Save Instant Rules', 'فوری قوانین محفوظ کریں')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
              {/* Instant Partner Wallet & Commission Control (Clean Unified Ivory-Gold Card) */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3 md:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#ECE6D8]">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                    <Wallet className="w-4 h-4 text-[#B78216]" />
                    {tr(lang, 'Instant Partner Wallet & Commission Control', 'فوری پارٹنر والیٹ اور کمیشن کنٹرول')}
                  </div>
                  <span className="text-ds-micro text-zinc-500">
                    {tr(lang, 'Mandatory wallet gate + commission deduction on Instant Bookings only.', 'صرف فوری بکنگز کے لیے لازمی والیٹ بیلنس اور کمیشن کٹوتی۔')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Instant Commission Status', 'فوری کمیشن اسٹیٹس')}
                    </label>
                    <select
                      value={localSettings.instant_commission_enabled}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, instant_commission_enabled: e.target.value }))
                      }
                      className={`w-full px-3 py-2 rounded-xl border font-bold text-xs ${
                        localSettings.instant_commission_enabled === '1'
                          ? 'border-amber-400 bg-amber-50 text-amber-950'
                          : 'border-emerald-400 bg-emerald-50 text-emerald-900'
                      }`}
                    >
                      <option value="0">{tr(lang, 'OFF — FREE Instant Rides (0%)', 'آف — فوری رائیڈ مفت (0%)')}</option>
                      <option value="1">{tr(lang, 'ON — Charge Commission', 'آن — کمیشن وصول کریں')}</option>
                    </select>
                    <span className="text-ds-2xs text-zinc-500 mt-1 block">
                      {tr(lang, 'Turn OFF to keep Instant 0% FREE', 'آف رکھنے پر فوری سواریاں مفت ہوں گی')}
                    </span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Min Partner Wallet (PKR)', 'کم از کم والیٹ حد (روپے)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={localSettings.min_partner_wallet_pkr}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, min_partner_wallet_pkr: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white text-[#0D0D10] font-mono font-bold text-xs"
                    />
                    <span className="text-ds-2xs text-zinc-500 mt-1 block">
                      {tr(lang, 'Required to accept Instant Rides', 'فوری بکنگ کے لیے لازمی بیلنس')}
                    </span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Global Instant Commission (%)', 'گلوبل فوری کمیشن (%)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={localSettings.instant_commission_pct}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, instant_commission_pct: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white text-[#8F6400] font-mono font-bold text-xs"
                    />
                    <span className="text-ds-2xs text-zinc-500 mt-1 block">
                      {tr(lang, 'Applied when Global Override is enabled', 'گلوبل اوور رائیڈ آن ہونے پر لاگو')}
                    </span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Commission Rate Mode', 'کمیشن ریٹ موڈ')}
                    </label>
                    <select
                      value={localSettings.use_global_instant_commission}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, use_global_instant_commission: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white text-[#0D0D10] font-semibold text-xs"
                    >
                      <option value="0">{tr(lang, 'Use Vehicle Category %', 'گاڑی کیٹیگری ٪ استعمال کریں')}</option>
                      <option value="1">{tr(lang, 'Force Global Commission %', 'گلوبل کمیشن ٪ لاگو کریں')}</option>
                    </select>
                    <span className="text-ds-2xs text-zinc-500 mt-1 block">
                      {tr(lang, 'Per-vehicle vs uniform rate', 'گاڑی کے لحاظ سے یا یکساں ریٹ')}
                    </span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Commission Deduction Timing', 'کمیشن کٹوتی کا وقت')}
                    </label>
                    <select
                      value={localSettings.commission_deduction_mode}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, commission_deduction_mode: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white text-[#0D0D10] font-semibold text-xs"
                    >
                      <option value="on_accept">{tr(lang, 'Auto-Deduct on Accept', 'قبول کرتے ہی کٹوتی')}</option>
                      <option value="on_complete">{tr(lang, 'Deduct on Trip Completion', 'سفر مکمل ہونے پر کٹوتی')}</option>
                    </select>
                    <span className="text-ds-2xs text-zinc-500 mt-1 block">
                      {tr(lang, 'Deducted once per Instant booking', 'فی فوری بکنگ صرف ایک بار کٹوتی')}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#DDD5C1] bg-white p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-zinc-800 font-bold text-xs">
                        {tr(lang, 'Driver Arrival GPS Check', 'ڈرائیور آمد GPS تصدیق')}
                      </div>
                      <span className="text-ds-2xs text-zinc-500 block mt-0.5">
                        {localSettings.require_driver_proximity_for_arrived === '1'
                          ? tr(lang, 'Within 500m of pickup required', 'پِک اپ سے 500 میٹر اندر لازمی')
                          : tr(lang, 'Instant arrival allowed', 'فوری ارائیوڈ کی اجازت')}
                      </span>
                    </div>
                    <AdminSlidingToggle
                      checked={localSettings.require_driver_proximity_for_arrived === '1'}
                      size="sm"
                      onLabel={tr(lang, 'ON', 'آن')}
                      offLabel={tr(lang, 'OFF', 'آف')}
                      onToggle={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          require_driver_proximity_for_arrived:
                            s.require_driver_proximity_for_arrived === '1' ? '0' : '1',
                        }))
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Passenger Offer Negotiation Bounds */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <DollarSign className="w-4 h-4" />
                  {tr(lang, 'Go Now Offer Bounds', 'گو ناؤ آفر کی حدود')}
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">
                    {tr(lang, 'Go Now Min Offer (% of base fare)', 'گو ناؤ کم از کم آفر (بنیادی کرایہ کا ٪)')}
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={localSettings.go_now_min_offer_pct}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, go_now_min_offer_pct: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                  <span className="text-ds-2xs text-zinc-500 mt-1 block">
                    {tr(lang, 'Default: 80% (Prevents unfair under-bidding)', 'ڈیفالٹ: 80% (بہت کم کرایہ روکنے کے لیے)')}
                  </span>
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">
                    {tr(lang, 'Go Now Max Offer (% of base fare)', 'گو ناؤ زیادہ سے زیادہ آفر (بنیادی کرایہ کا ٪)')}
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={250}
                    value={localSettings.go_now_max_offer_pct}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, go_now_max_offer_pct: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                  <span className="text-ds-2xs text-zinc-500 mt-1 block">
                    {tr(lang, 'Default: 135% (Max passenger tip/surge cap)', 'ڈیفالٹ: 135% (زیادہ سے زیادہ آفر کی حد)')}
                  </span>
                </div>
              </div>

              {/* Cancellation & Penalty Policy Rules */}
              <div className="p-4 rounded-2xl bg-red-50/70 border border-red-200 space-y-3 md:col-span-1 lg:col-span-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-800">
                  <X className="w-4 h-4 text-red-600" />
                  {tr(lang, 'Cancellation & Rs. 100 Penalty Rules', 'کینسلیشن اور 100 روپے پینلٹی قوانین')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-red-200 bg-white p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-zinc-800 font-bold text-xs">
                        {tr(lang, 'Driver Self-Cancel Button', 'ڈرائیور رائیڈ کینسل بٹن')}
                      </div>
                      <div className="text-ds-2xs text-zinc-500 mt-0.5">
                        {localSettings.driver_cancel_enabled === '1'
                          ? tr(lang, 'Enabled (Requires reason + penalty)', 'فعال (وجہ لازمی + پینلٹی)')
                          : tr(lang, 'Disabled on Driver Mode (Admin only)', 'ڈرائیور موڈ پر بند (صرف ایڈمن)')}
                      </div>
                    </div>
                    <AdminSlidingToggle
                      checked={localSettings.driver_cancel_enabled === '1'}
                      size="sm"
                      onLabel={tr(lang, 'ON', 'آن')}
                      offLabel={tr(lang, 'OFF', 'آف')}
                      onToggle={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          driver_cancel_enabled: s.driver_cancel_enabled === '1' ? '0' : '1',
                        }))
                      }
                    />
                  </div>
                  <div className="rounded-xl border border-red-200 bg-white p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-zinc-800 font-bold text-xs">
                        {tr(lang, 'Cancellation Penalty Enforcement', 'کینسلیشن پینلٹی کا نفاذ')}
                      </div>
                      <div className="text-ds-2xs text-zinc-500 mt-0.5">
                        {localSettings.cancellation_penalty_enabled === '1'
                          ? tr(lang, 'Enabled (10s grace then Rs. 100 penalty)', 'فعال (10 سیکنڈ رعایت کے بعد 100 روپے پینلٹی)')
                          : tr(lang, 'Disabled (Free cancellation)', 'غیر فعال (مفت کینسلیشن)')}
                      </div>
                    </div>
                    <AdminSlidingToggle
                      checked={localSettings.cancellation_penalty_enabled === '1'}
                      size="sm"
                      onLabel={tr(lang, 'ON', 'آن')}
                      offLabel={tr(lang, 'OFF', 'آف')}
                      onToggle={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          cancellation_penalty_enabled: s.cancellation_penalty_enabled === '1' ? '0' : '1',
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                      {tr(lang, 'Grace Window (sec)', 'مفت وقت (سیکنڈ)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={localSettings.cancellation_grace_sec}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, cancellation_grace_sec: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-red-200 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                      {tr(lang, 'Penalty Fee (PKR)', 'پینلٹی جرمانہ (روپے)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={localSettings.min_cancellation_fee_pkr}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, min_cancellation_fee_pkr: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-red-200 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          </form>
        </>
      )}

      {/* =====================================================================
          TAB 2: MONTHLY PICK & DROP / RIDE SHARING / FUEL SHARING TARIFFS
         ===================================================================== */}
      {fareScope === 'monthly' && (
        <>
          {/* Live 18 km · 22-Day · 2-Way Monthly Calculation Preview & Per-Vehicle Lock Notice */}
          <div className="bg-white rounded-3xl border border-[#DDD5C1] shadow-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base text-[#0D0D10]">
                  {tr(lang, 'Monthly Pick & Drop — Live Fare Preview (18 km · 22 Days · 2-Way)', 'ماہانہ پک اینڈ ڈراپ — لائیو کرایہ حساب (18 کلومیٹر · 22 دن · دو طرفہ)')}
                </h2>
                <p className="text-xs text-zinc-500">
                  {tr(lang, 'Each vehicle category enforces its own minimum monthly lock and increases automatically as route distance rises.', 'ہر گاڑی کیٹیگری پر اس کا اپنا کم از کم ماہانہ لاک لاگو ہوتا ہے اور زیادہ فاصلے پر کرایہ خودکار بڑھتا ہے۔')}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FFF9E6] border border-[#E5CF8B] text-[#8F6400] text-xs font-extrabold">
                <ShieldCheck className="w-3.5 h-3.5" />
                {tr(lang, `Economy Min Lock: Rs. ${sampleEconLock.toLocaleString()}`, `اکانومی کم از کم لاک: Rs. ${sampleEconLock.toLocaleString()}`)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl border border-[#E5CF8B] bg-[#FFF9E6] p-3.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8F6400] block">
                  {tr(lang, 'Pick & Drop (Economy)', 'پک اینڈ ڈراپ (اکانومی)')}
                </span>
                <span className="font-mono font-black text-lg text-[#0D0D10] tabular-nums block mt-0.5">
                  Rs. {preview18kmPickDrop.toLocaleString()}/mo
                </span>
                <span className="text-[11px] text-zinc-600 font-mono">
                  Rs {localSettings.rate_economy_pick_drop_min}–{localSettings.rate_economy_pick_drop_max}/km · Min Rs {sampleEconLock.toLocaleString()}
                </span>
              </div>
              <div className="rounded-2xl border border-[#DDD5C1] bg-[#FAF8F2] p-3.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 block">
                  {tr(lang, 'Ride Sharing (Economy)', 'رائیڈ شیئرنگ (اکانومی)')}
                </span>
                <span className="font-mono font-black text-lg text-[#0D0D10] tabular-nums block mt-0.5">
                  Rs. {preview18kmRideShare.toLocaleString()}/mo
                </span>
                <span className="text-[11px] text-zinc-600 font-mono">
                  Rs {localSettings.rate_economy_ride_share_min}–{localSettings.rate_economy_ride_share_max}/km
                </span>
              </div>
              <div className="rounded-2xl border border-[#DDD5C1] bg-[#FAF8F2] p-3.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 block">
                  {tr(lang, 'Fuel Sharing (Economy)', 'فیول شیئرنگ (اکانومی)')}
                </span>
                <span className="font-mono font-black text-lg text-[#0D0D10] tabular-nums block mt-0.5">
                  Rs. {preview18kmFuelShare.toLocaleString()}/mo
                </span>
                <span className="text-[11px] text-zinc-600 font-mono">
                  Rs {localSettings.rate_economy_fuel_share_min}–{localSettings.rate_economy_fuel_share_max}/km
                </span>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="bg-white rounded-3xl border border-[#DDD5C1] shadow-sm p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECE6D8]">
              <div>
                <h2 className="font-display font-bold text-lg text-[#0D0D10]">
                  {tr(lang, 'Monthly Pick & Drop, Ride/Fuel Sharing & Escrow Rules', 'ماہانہ پک اینڈ ڈراپ، رائیڈ/فیول شیئرنگ اور ایسکرو قوانین')}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tr(lang, 'Dedicated monthly per-km rates, category upgrades, group vans/coasters, and escrow payout rules.', 'ماہانہ فی کلومیٹر ریٹس، گاڑی کیٹیگری اضافہ، وین/کوسٹر ریٹس اور ایسکرو قوانین۔')}
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#DBA92F] hover:bg-[#e5b83b] text-[#0D0D10] font-bold text-xs shadow-sm transition-colors min-h-ds-touch cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingSettings
                  ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                  : tr(lang, 'Save Monthly Rules', 'ماہانہ قوانین محفوظ کریں')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
              {/* CROSS-CALCULATION RULES: ECONOMY BASE MODES */}
              <div className="p-4 rounded-2xl bg-[#FFF9E6] border border-[#E5CF8B] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <Car className="w-4 h-4 text-[#B78216]" />
                  {tr(lang, 'Economy Car — Monthly Modes', 'اکانومی گاڑی — ماہانہ ریٹس')}
                </div>
                <p className="text-ds-micro text-zinc-600">
                  {tr(lang, 'Economy Car (Alto / Mira) per-km rate ranges across all 3 monthly services:', 'اکانومی گاڑی (آلٹو / میرا) کے تینوں ماہانہ سروس موڈز کے فی کلومیٹر ریٹس:')}
                </p>
                <div className="space-y-2">
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Pick & Drop: PKR / km (Lock 35–45)', 'پِک اینڈ ڈراپ: روپے / کلومیٹر (35–45)')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_economy_pick_drop_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_pick_drop_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 35', 'کم از کم 35')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_economy_pick_drop_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_pick_drop_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 45', 'زیادہ سے زیادہ 45')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Ride Sharing: PKR / km', 'رائیڈ شیئرنگ: روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_economy_ride_share_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_ride_share_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 30', 'کم از کم 30')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_economy_ride_share_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_ride_share_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 40', 'زیادہ سے زیادہ 40')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Fuel Sharing: PKR / km', 'فیول شیئرنگ: روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_economy_fuel_share_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_fuel_share_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 20', 'کم از کم 20')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_economy_fuel_share_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_economy_fuel_share_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 30', 'زیادہ سے زیادہ 30')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* CROSS-CALCULATION RULES: CATEGORY UPGRADES */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <TrendingUp className="w-4 h-4 text-[#B78216]" />
                  {tr(lang, 'Category Upgrades — Comfort / Sedan / Luxury', 'کیٹیگری اضافہ — کمفرٹ / سیڈان / لگژری')}
                </div>
                <p className="text-ds-micro text-zinc-600">
                  {tr(lang, 'Monthly tier markups added on top of the Economy per-km rate:', 'اکانومی ریٹ پر شامل ہونے والا کیٹیگری اضافہ:')}
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Comfort Add-on (PKR/km)', 'کمفرٹ کیٹیگری اضافہ (روپے/کلومیٹر)')}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-500">+</span>
                      <input
                        type="number"
                        value={localSettings.rate_comfort_addon_per_km}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_comfort_addon_per_km: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <span className="text-zinc-500 font-mono text-xs">PKR</span>
                    </div>
                    <span className="text-ds-2xs text-zinc-500 mt-0.5 block">{tr(lang, 'Standard: +5 Rs/km', 'معیاری: +5 روپے/کلومیٹر')}</span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Sedan Add-on (PKR/km)', 'سیڈان کیٹیگری اضافہ (روپے/کلومیٹر)')}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-500">+</span>
                      <input
                        type="number"
                        value={localSettings.rate_sedan_addon_per_km}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_sedan_addon_per_km: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <span className="text-zinc-500 font-mono text-xs">PKR</span>
                    </div>
                    <span className="text-ds-2xs text-zinc-500 mt-0.5 block">{tr(lang, 'Standard: +20 Rs/km', 'معیاری: +20 روپے/کلومیٹر')}</span>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Luxury Vehicle Multiplier (%)', 'لگژری گاڑیوں پر فیصد اضافہ (%)')}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-500">+</span>
                      <input
                        type="number"
                        value={localSettings.rate_luxury_multiplier_pct}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_luxury_multiplier_pct: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <span className="text-zinc-500 font-mono text-xs">%</span>
                    </div>
                    <span className="text-ds-2xs text-zinc-500 mt-0.5 block">{tr(lang, 'Standard: +10% over rate', 'معیاری: +10% اضافی')}</span>
                  </div>
                </div>
              </div>

              {/* CROSS-CALCULATION RULES: VANS & COASTERS */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <Users className="w-4 h-4 text-[#B78216]" />
                  {tr(lang, 'Vans & Coasters — Group Rates', 'وین اور کوسٹر — گروپ ریٹس')}
                </div>
                <p className="text-ds-micro text-zinc-600">
                  {tr(lang, 'Vans and Group Transport monthly per-km calculations:', 'وین اور گروپ ٹرانسپورٹ کے ماہانہ فی کلومیٹر ریٹس:')}
                </p>
                <div className="space-y-2">
                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, '7-Seater Van (Pick & Drop Only): PKR / km', '7 سیٹر وین (صرف پک اینڈ ڈراپ): روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_van_7_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_7_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 20', 'کم از کم 20')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_van_7_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_7_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 30', 'زیادہ سے زیادہ 30')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, '12-Seater HiAce (Pick & Drop Only): PKR / km', '12 سیٹر ہائی ایس (صرف پک اینڈ ڈراپ): روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_van_12_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_12_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 20', 'کم از کم 20')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_van_12_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_12_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 30', 'زیادہ سے زیادہ 30')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, '15-Seater Van (Pick & Drop Only): PKR / km', '15 سیٹر وین (صرف پک اینڈ ڈراپ): روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_van_15_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_15_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 15', 'کم از کم 15')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_van_15_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_van_15_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 25', 'زیادہ سے زیادہ 25')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-700 font-semibold mb-1">
                      {tr(lang, 'Coaster 28-Seater (Pick & Drop Only): PKR / km', 'کوسٹر 28 سیٹر (صرف پک اینڈ ڈراپ): روپے / کلومیٹر')}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={localSettings.rate_coaster_min}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_coaster_min: e.target.value }))
                        }
                        placeholder={tr(lang, 'Min 10', 'کم از کم 10')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                      <input
                        type="number"
                        value={localSettings.rate_coaster_max}
                        onChange={(e) =>
                          setLocalSettings((s) => ({ ...s, rate_coaster_max: e.target.value }))
                        }
                        placeholder={tr(lang, 'Max 20', 'زیادہ سے زیادہ 20')}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD5C1] bg-white font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Service Multipliers */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <Percent className="w-4 h-4" />
                  {tr(lang, 'Monthly Multipliers', 'ماہانہ ملٹی پلائرز')}
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">
                    {tr(lang, 'Return Journey Multiplier (2-Way)', 'دو طرفہ واپسی ملٹی پلائر')}
                  </label>
                  <input
                    type="text"
                    value={localSettings.return_journey_multiplier}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, return_journey_multiplier: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                  <span className="text-ds-2xs text-zinc-500 mt-1 block">
                    {tr(lang, 'Default: 1.85x (15% discount vs two single trips)', 'ڈیفالٹ: 1.85x (دو الگ رائیڈز کے مقابلے 15% رعایت)')}
                  </span>
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">
                    {tr(lang, 'Ride Sharing Per-Seat Discount (%)', 'رائیڈ شیئرنگ فی سیٹ رعایت (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={localSettings.ride_sharing_seat_discount_pct}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, ride_sharing_seat_discount_pct: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                  <span className="text-ds-2xs text-zinc-500 mt-1 block">
                    {tr(lang, 'Default: 20% discount for shared seats', 'ڈیفالٹ: شیئرڈ سیٹوں کے لیے 20% رعایت')}
                  </span>
                </div>
              </div>

              {/* Schedule Commute Defaults */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <Calendar className="w-4 h-4" />
                  {tr(lang, 'Schedule Defaults', 'شیڈول ڈیفالٹ اوقات')}
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">
                    {tr(lang, 'Schedule Fallback Rate (PKR / km)', 'شیڈول فال بیک ریٹ (روپے / کلومیٹر)')}
                  </label>
                  <input
                    type="number"
                    value={localSettings.schedule_rate_per_km}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, schedule_rate_per_km: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">{tr(lang, 'Pickup Time', 'پک اپ وقت')}</label>
                    <input
                      type="text"
                      value={localSettings.schedule_default_pickup}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, schedule_default_pickup: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">{tr(lang, 'Drop Time', 'ڈراپ وقت')}</label>
                    <input
                      type="text"
                      value={localSettings.schedule_default_drop}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, schedule_default_drop: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Monthly Escrow, Commission & Wallet Policy */}
              <div className="p-4 rounded-2xl bg-[#FAF8F2] border border-[#DDD5C1] space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                  <Wallet className="w-4 h-4" />
                  {tr(lang, 'Monthly Escrow & Commission', 'ماہانہ ایسکرو اور کمیشن')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                      {tr(lang, 'Monthly Comm (%)', 'ماہانہ کمیشن (%)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={localSettings.monthly_commission_pct}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, monthly_commission_pct: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs text-[#8F6400]"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                      {tr(lang, 'Min Wallet (PKR)', 'کم از کم والیٹ')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={localSettings.min_monthly_partner_wallet_pkr}
                      onChange={(e) =>
                        setLocalSettings((s) => ({ ...s, min_monthly_partner_wallet_pkr: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                    {tr(lang, 'Monthly Escrow Mode', 'ماہانہ ایسکرو موڈ')}
                  </label>
                  <select
                    value={localSettings.monthly_escrow_mode}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, monthly_escrow_mode: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white font-semibold text-xs"
                  >
                    <option value="per_duty_release">{tr(lang, 'Per-Duty Daily Release (Escrow Hold)', 'روزانہ ڈیوٹی تصدیق پر ادائیگی (ایسکرو)')}</option>
                    <option value="manual_admin">{tr(lang, 'Admin Manual Release', 'ایڈمن دستی ریلیز')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                    {tr(lang, 'Commission Wallet Unlock Rule', 'نمبر کھولنے کی کمیشن پالیسی')}
                  </label>
                  <select
                    value={localSettings.monthly_wallet_rule || 'passenger_advance'}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, monthly_wallet_rule: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white font-semibold text-xs"
                  >
                    <option value="passenger_advance">
                      {tr(lang, 'Passenger Advance Commission (Recommended)', 'مسافر ایڈوانس کمیشن (بہترین)')}
                    </option>
                    <option value="driver_wallet">
                      {tr(lang, 'Driver Commission Wallet Check', 'ڈرائیور کمیشن والیٹ شرط')}
                    </option>
                    <option value="both">
                      {tr(lang, 'Both (Passenger Advance + Driver Wallet)', 'دونوں (مسافر ایڈوانس + ڈرائیور والیٹ)')}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-700 text-ds-micro font-semibold mb-1">
                    {tr(lang, 'Request Expiry (Hours)', 'درخواست ختم مدت (گھنٹے)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={localSettings.monthly_request_expiry_hours}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, monthly_request_expiry_hours: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl border border-[#DDD5C1] bg-white font-mono font-bold text-xs"
                  />
                </div>
              </div>

              {/* PER-VEHICLE PICK & DROP MINIMUM MONTHLY LOCKS */}
              <div className="md:col-span-2 lg:col-span-3 p-4 rounded-2xl bg-[#FFFDF7] border border-[#E5CF8B] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8F6400]">
                    <ShieldCheck className="w-4 h-4 text-[#B78216]" />
                    {tr(lang, 'Pick & Drop Minimum Monthly Locks (Per Vehicle Category)', 'پک اینڈ ڈراپ کم از کم ماہانہ لاک (ہر گاڑی کے لیے الگ)')}
                  </div>
                  <span className="text-[11px] font-semibold text-zinc-600">
                    {tr(lang, 'Short routes use this floor; longer km routes scale higher automatically.', 'کم فاصلے پر یہ کم از کم لاک لاگو ہوگا؛ زیادہ کلومیٹر پر کرایہ خودکار بڑھ جائے گا۔')}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {[
                    { key: 'min_lock_economy', labelEn: 'Economy / Mini', labelUr: 'اکانومی / منی', def: '15000' },
                    { key: 'min_lock_comfort', labelEn: 'Comfort', labelUr: 'کمفرٹ', def: '18000' },
                    { key: 'min_lock_comfort_plus', labelEn: 'Comfort Plus', labelUr: 'کمفرٹ پلس', def: '21000' },
                    { key: 'min_lock_sedan', labelEn: 'Sedan', labelUr: 'سیڈان', def: '25000' },
                    { key: 'min_lock_suv', labelEn: 'SUV', labelUr: 'ایس یو وی', def: '30000' },
                    { key: 'min_lock_premium', labelEn: 'Premium', labelUr: 'پریمیم', def: '35000' },
                    { key: 'min_lock_luxury', labelEn: 'Luxury', labelUr: 'لگژری', def: '45000' },
                    { key: 'min_lock_van_7', labelEn: '7-Seater Van', labelUr: '7 سیٹر وین', def: '9000' },
                    { key: 'min_lock_van_12', labelEn: '12-Seater Van', labelUr: '12 سیٹر وین', def: '9000' },
                    { key: 'min_lock_van_15', labelEn: '15-Seater Van', labelUr: '15 سیٹر وین', def: '7500' },
                    { key: 'min_lock_coaster', labelEn: 'Coaster', labelUr: 'کوسٹر', def: '5500' },
                  ].map((item) => (
                    <div key={item.key} className="rounded-xl border border-[#E6D9B5] bg-white p-2.5">
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1 truncate">
                        {tr(lang, item.labelEn, item.labelUr)}
                      </label>
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-bold text-zinc-400">Rs</span>
                        <input
                          type="number"
                          min={1000}
                          step={500}
                          value={localSettings[item.key] ?? item.def}
                          onChange={(e) =>
                            setLocalSettings((s) => ({ ...s, [item.key]: e.target.value }))
                          }
                          className="w-full px-2 py-1 rounded-lg border border-[#DDD5C1] bg-[#FAF8F2] font-mono text-xs font-extrabold text-[#0D0D10] tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </form>
        </>
      )}

      {/* TARIFF EDIT MODAL */}
      {editingFleet && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl border border-zinc-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-6 py-5 bg-ds-obsidian text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-ds-gold/20 border border-ds-gold/40 flex items-center justify-center text-ds-gold-bright">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base">
                    {tr(lang, 'Edit Tariff:', 'کرایہ ترمیم:')} {editingFleet.name}
                  </h3>
                  <p className="text-ds-micro text-zinc-400">
                    {tr(
                      lang,
                      'Saves directly to database and takes effect immediately for new bookings.',
                      'براہِ راست ڈیٹا بیس میں محفوظ ہوتا ہے اور نئی بکنگز پر فوری لاگو ہوتا ہے۔'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingFleet(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTariff} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Base Fare (PKR)', 'بنیادی کرایہ (روپے)')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editTariffForm.base_fare_pkr ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({ ...t, base_fare_pkr: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Commission (%)', 'کمیشن (%)')}</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    required
                    value={editTariffForm.commission_pct ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({ ...t, commission_pct: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-emerald-700"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Per-KM Min (PKR)', 'کم از کم ریٹ/کلومیٹر (روپے)')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editTariffForm.per_km_min_pkr ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({ ...t, per_km_min_pkr: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-ds-gold-dark"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Per-KM Max (PKR)', 'زیادہ سے زیادہ ریٹ/کلومیٹر (روپے)')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editTariffForm.per_km_max_pkr ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({ ...t, per_km_max_pkr: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-ds-gold-dark"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Waiting Charge / min (PKR)', 'انتظار چارجز / منٹ (روپے)')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editTariffForm.waiting_charge_per_min ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({
                        ...t,
                        waiting_charge_per_min: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">{tr(lang, 'Extra Stop Charge (PKR)', 'اضافی اسٹاپ چارج (روپے)')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editTariffForm.extra_stop_pkr ?? ''}
                    onChange={(e) =>
                      setEditTariffForm((t) => ({ ...t, extra_stop_pkr: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setEditingFleet(null)}
                  className="px-4 py-2.5 rounded-xl border border-zinc-300 font-bold text-zinc-700 hover:bg-zinc-50"
                >
                  {tr(lang, 'Cancel', 'منسوخ')}
                </button>
                <button
                  type="submit"
                  disabled={savingTariff}
                  className="px-6 py-2.5 rounded-xl bg-ds-obsidian text-white font-bold hover:bg-zinc-800 disabled:opacity-50"
                >
                  {savingTariff ? tr(lang, 'Saving Tariff...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Save Tariff Changes', 'تبدیلیاں محفوظ کریں')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
