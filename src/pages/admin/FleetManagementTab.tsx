import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Car,
  Check,
  Edit3,
  ImageIcon,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { VehicleImage } from '../../components/BrandMark';
import type { ToastType } from '../../contexts/ToastContext';
import { tr, trService } from '../../i18n/translations';
import { apiRequest, isNotFoundOrOfflineError } from '../../utils/api';
import { processVehiclePhotoUpload } from '../../utils/imageUpload';
import { getMonthlyScheduleMinFloorPkr } from '../../utils/scheduledFarePricing';
import type { FleetCategory, Language, ServiceType, UiControlsConfig } from '../../types';

interface FleetManagementTabProps {
  fleet: FleetCategory[];
  settings?: Record<string, string>;
  uiControls?: UiControlsConfig;
  lang?: Language;
  onReload: () => Promise<void>;
  onSyncDisabledFleetIds?: (disabledCsv: string) => Promise<void> | void;
  onSyncInstantCommissionControls?: (payload: {
    instantCommissionEnabled: boolean;
    instantCommissionPct: number;
    instantCommissionFleetMap: Record<string, number>;
  }) => Promise<void> | void;
  onShowToast: (msg: string, type?: ToastType) => void;
}

interface FleetModalData {
  id?: string;
  name: string;
  tagline: string;
  image_url: string;
  seating_capacity: number;
  base_fare_pkr: number;
  per_km_min_pkr: number;
  per_km_max_pkr: number;
  waiting_charge_per_min: number;
  extra_stop_pkr: number;
  commission_pct: number;
  commission_enabled: boolean;
  services_eligible: ServiceType[];
  sort_order: number;
  is_active: boolean;
}

const DEFAULT_FLEET_DATA: FleetModalData = {
  name: '',
  tagline: 'Verified AC ride for everyday city travel',
  image_url: '',
  seating_capacity: 4,
  base_fare_pkr: 200,
  per_km_min_pkr: 35,
  per_km_max_pkr: 48,
  waiting_charge_per_min: 5,
  extra_stop_pkr: 50,
  commission_pct: 10,
  commission_enabled: false,
  services_eligible: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
  sort_order: 10,
  is_active: true,
};

export const FleetManagementTab: React.FC<FleetManagementTabProps> = ({
  fleet,
  settings = {},
  uiControls,
  lang = 'en',
  onReload,
  onSyncDisabledFleetIds,
  onSyncInstantCommissionControls,
  onShowToast,
}) => {
  const [fleetScope, setFleetScope] = useState<'instant' | 'monthly'>('instant');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [formData, setFormData] = useState<FleetModalData>(DEFAULT_FLEET_DATA);
  const [saving, setSaving] = useState(false);
  const [commissionBusyId, setCommissionBusyId] = useState<string | null>(null);
  const [globalCommSaving, setGlobalCommSaving] = useState(false);
  const [globalPctDraft, setGlobalPctDraft] = useState<string>(
    () => String(settings.instant_commission_pct ?? uiControls?.instantCommissionPct ?? 0)
  );
  const [useGlobalDraft, setUseGlobalDraft] = useState<boolean>(
    () => settings.use_global_instant_commission === '1'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [policySaving, setPolicySaving] = useState(false);
  const [minCarYrDraft, setMinCarYrDraft] = useState(() => String(settings.min_car_model_year || '2010'));
  const [minVanYrDraft, setMinVanYrDraft] = useState(() => String(settings.min_van_model_year || '2015'));
  const [minBikeYrDraft, setMinBikeYrDraft] = useState(() => String(settings.min_bike_model_year || '2010'));
  const [minRickYrDraft, setMinRickYrDraft] = useState(() => String(settings.min_rickshaw_model_year || '2010'));
  const allowBelowMinYear = settings.allow_below_min_model_year === '1';

  const handleSaveModelYearPolicy = async (nextAllowBelow: boolean) => {
    setPolicySaving(true);
    try {
      const safeYr = (val: string, fb: string) => {
        const n = Number(val);
        const maxYr = new Date().getFullYear() + 1;
        return Number.isFinite(n) && n >= 1980 && n <= maxYr ? String(Math.round(n)) : fb;
      };
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        role: 'admin',
        body: {
          allow_below_min_model_year: nextAllowBelow ? '1' : '0',
          min_car_model_year: safeYr(minCarYrDraft, '2010'),
          min_van_model_year: safeYr(minVanYrDraft, '2015'),
          min_bike_model_year: safeYr(minBikeYrDraft, '2010'),
          min_rickshaw_model_year: safeYr(minRickYrDraft, '2010'),
        },
      });
      onShowToast(
        nextAllowBelow
          ? tr(
              lang,
              'Exception ON: Older models below minimum year are now allowed.',
              'استثنا آن: اب کم ماڈل کی گاڑیاں بھی ایڈمن اجازت سے لگ سکتی ہیں۔'
            )
          : tr(
              lang,
              'Strict Model Year Lock ON: Older models below minimum year are blocked.',
              'سخت ماڈل لاک آن: مقررہ سال سے پرانی گاڑیاں خودکار بلاک رہیں گی۔'
            ),
        nextAllowBelow ? 'info' : 'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || tr(lang, 'Failed to save vehicle policy.', 'پالیسی محفوظ نہیں ہو سکی۔'), 'error');
    } finally {
      setPolicySaving(false);
    }
  };

  const instantMasterEnabled =
    settings.instant_commission_enabled !== undefined
      ? settings.instant_commission_enabled === '1'
      : Boolean(uiControls?.instantCommissionEnabled);
  const effectiveGlobalPct = Math.max(
    0,
    Math.min(50, Number(settings.instant_commission_pct ?? uiControls?.instantCommissionPct ?? globalPctDraft ?? 0) || 0)
  );

  const buildFleetCommMap = (overrides?: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const item of fleet) {
      const enabled =
        item.commission_enabled !== undefined
          ? Number(item.commission_enabled) === 1
          : Boolean((uiControls?.instantCommissionFleetMap?.[item.id] ?? 0) > 0);
      out[item.id] = enabled ? Math.max(0, Math.min(50, Number(item.commission_pct || 0))) : 0;
    }
    if (overrides) {
      for (const [k, v] of Object.entries(overrides)) {
        out[k] = v;
      }
    }
    return out;
  };

  const computeMonthlyPreview = (f: FleetCategory) => {
    const key = `${f.slug || ''} ${f.name || ''}`.toLowerCase();
    const econPdMin = Number(settings.rate_economy_pick_drop_min || 35);
    const econPdMax = Number(settings.rate_economy_pick_drop_max || 45);
    const econRsMin = Number(settings.rate_economy_ride_share_min || 30);
    const econFsMin = Number(settings.rate_economy_fuel_share_min || 20);
    const comfortAdd = Number(settings.rate_comfort_addon_per_km || 5);
    const sedanAdd = Number(settings.rate_sedan_addon_per_km || 20);
    const luxPct = Number(settings.rate_luxury_multiplier_pct || 10);
    const returnMult = Number(settings.return_journey_multiplier || 1.85);

    let pdRate = Math.round((econPdMin + econPdMax) / 2);
    if (key.includes('coaster')) {
      pdRate = Number(settings.rate_coaster_min || 18);
    } else if (key.includes('van') || key.includes('hiace') || key.includes('bolan') || key.includes('apv')) {
      pdRate = f.seating_capacity >= 12 ? Number(settings.rate_van_15_min || 20) : Number(settings.rate_van_7_min || 25);
    } else if (key.includes('luxury') || key.includes('suv') || key.includes('executive') || key.includes('premium')) {
      pdRate = Math.round((pdRate + sedanAdd) * (1 + luxPct / 100));
    } else if (key.includes('sedan') || key.includes('corolla') || key.includes('civic') || key.includes('city')) {
      pdRate = pdRate + sedanAdd;
    } else if (key.includes('comfort')) {
      pdRate = pdRate + comfortAdd;
    } else if (key.includes('bike') || key.includes('rickshaw')) {
      pdRate = Math.max(15, Math.round(Number(f.per_km_min_pkr || 18)));
    }

    const rawMonthly18km = Math.round(18 * pdRate * returnMult * 22);
    const isCarTier = !key.includes('bike') && !key.includes('rickshaw');
    const minLock = isCarTier
      ? getMonthlyScheduleMinFloorPkr(
          'pick_and_drop',
          false,
          f,
          uiControls?.monthlyPickDropMinLocks || settings
        )
      : 0;
    const lockedMonthly18km = isCarTier ? Math.max(minLock, rawMonthly18km) : rawMonthly18km;
    return {
      pdRate,
      rsRate: Math.max(12, Math.round(pdRate * (econRsMin / Math.max(1, econPdMin)))),
      fsRate: Math.max(10, Math.round(pdRate * (econFsMin / Math.max(1, econPdMin)))),
      sampleMonthly18km: lockedMonthly18km,
    };
  };

  const openCreateModal = () => {
    setModalMode('create');
    setFormData({
      ...DEFAULT_FLEET_DATA,
      sort_order: (fleet.length + 1) * 10,
    });
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (item: FleetCategory) => {
    setModalMode('edit');
    setFormData({
      id: item.id,
      name: item.name,
      tagline: item.tagline || '',
      image_url: item.image_url || '',
      seating_capacity: item.seating_capacity,
      base_fare_pkr: item.base_fare_pkr,
      per_km_min_pkr: item.per_km_min_pkr,
      per_km_max_pkr: item.per_km_max_pkr,
      waiting_charge_per_min: item.waiting_charge_per_min,
      extra_stop_pkr: item.extra_stop_pkr,
      commission_pct: item.commission_pct,
      commission_enabled:
        item.commission_enabled !== undefined
          ? Number(item.commission_enabled) === 1
          : Boolean((uiControls?.instantCommissionFleetMap?.[item.id] ?? 0) > 0),
      services_eligible: item.services_eligible || ['pick_and_drop'],
      sort_order: item.sort_order ?? 10,
      is_active: item.is_active === 1,
    });
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setImageUploading(true);
      setErrorMsg(null);
      const dataUrl = await processVehiclePhotoUpload(file, 960, 0.88);
      setFormData((prev) => ({ ...prev, image_url: dataUrl }));
      onShowToast(tr(lang, 'Vehicle photograph uploaded successfully.', 'گاڑی کی تصویر کامیابی سے اپلوڈ ہو گئی۔'), 'success');
    } catch (err: any) {
      const msg = err.message || tr(lang, 'Failed to process vehicle photograph.', 'گاڑی کی تصویر پراسیس کرنے میں ناکامی۔');
      setErrorMsg(msg);
      onShowToast(msg, 'error');
    } finally {
      setImageUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleServiceEligible = (st: ServiceType) => {
    setFormData((prev) => {
      const exists = prev.services_eligible.includes(st);
      const updated = exists
        ? prev.services_eligible.filter((s) => s !== st)
        : [...prev.services_eligible, st];
      return { ...prev, services_eligible: updated.length > 0 ? updated : [st] };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMsg(tr(lang, 'Vehicle category name is required.', 'گاڑی کی قسم کا نام ضروری ہے۔'));
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      if (modalMode === 'create') {
        await apiRequest('/api/admin/fleet', {
          method: 'POST',
          role: 'admin',
          body: {
            name: formData.name.trim(),
            tagline: formData.tagline.trim(),
            image_url: formData.image_url,
            seating_capacity: Number(formData.seating_capacity),
            base_fare_pkr: Number(formData.base_fare_pkr),
            per_km_min_pkr: Number(formData.per_km_min_pkr),
            per_km_max_pkr: Number(formData.per_km_max_pkr),
            waiting_charge_per_min: Number(formData.waiting_charge_per_min),
            extra_stop_pkr: Number(formData.extra_stop_pkr),
            commission_pct: Number(formData.commission_pct),
            commission_enabled: formData.commission_enabled,
            services_eligible: formData.services_eligible,
            sort_order: Number(formData.sort_order),
            is_active: formData.is_active,
          },
        });
        onShowToast(
          tr(
            lang,
            `New vehicle category "${formData.name}" created successfully.`,
            `نئی گاڑی کی قسم "${formData.name}" کامیابی سے شامل کر دی گئی۔`
          ),
          'success'
        );
      } else if (modalMode === 'edit' && formData.id) {
        await apiRequest(`/api/admin/fleet/${formData.id}`, {
          method: 'PATCH',
          role: 'admin',
          body: {
            name: formData.name.trim(),
            tagline: formData.tagline.trim(),
            image_url: formData.image_url,
            seating_capacity: Number(formData.seating_capacity),
            base_fare_pkr: Number(formData.base_fare_pkr),
            per_km_min_pkr: Number(formData.per_km_min_pkr),
            per_km_max_pkr: Number(formData.per_km_max_pkr),
            waiting_charge_per_min: Number(formData.waiting_charge_per_min),
            extra_stop_pkr: Number(formData.extra_stop_pkr),
            commission_pct: Number(formData.commission_pct),
            commission_enabled: formData.commission_enabled,
            services_eligible: formData.services_eligible,
            sort_order: Number(formData.sort_order),
            is_active: formData.is_active,
          },
        });
        if (formData.commission_enabled && !instantMasterEnabled) {
          await apiRequest('/api/admin/settings', {
            method: 'PUT',
            role: 'admin',
            body: {
              instant_commission_enabled: '1',
              use_global_instant_commission: '0',
            },
          }).catch(() => {});
        }
        onShowToast(
          tr(
            lang,
            `Vehicle category "${formData.name}" updated successfully.`,
            `گاڑی کی قسم "${formData.name}" کامیابی سے اپڈیٹ ہو گئی۔`
          ),
          'success'
        );
      }
      if (modalMode === 'edit' && formData.id) {
        const nextDisabledIds = fleet
          .map((item) =>
            item.id === formData.id ? (formData.is_active ? null : item.id) : item.is_active === 1 ? null : item.id
          )
          .filter((id): id is string => Boolean(id));
        await onSyncDisabledFleetIds?.(nextDisabledIds.join(','));
        const nextFleetMap = buildFleetCommMap({
          [formData.id]: formData.commission_enabled ? Math.max(0, Number(formData.commission_pct || 0)) : 0,
        });
        await onSyncInstantCommissionControls?.({
          instantCommissionEnabled: formData.commission_enabled ? true : instantMasterEnabled,
          instantCommissionPct: effectiveGlobalPct,
          instantCommissionFleetMap: nextFleetMap,
        });
      }
      setModalOpen(false);
      await onReload();
    } catch (err: any) {
      const msg = err.message || tr(lang, 'Failed to save vehicle category.', 'گاڑی کی قسم محفوظ کرنے میں ناکامی۔');
      setErrorMsg(msg);
      onShowToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGlobalInstantCommission = async (nextMasterEnabled: boolean) => {
    setGlobalCommSaving(true);
    const parsedPct = Math.max(0, Math.min(50, Number(globalPctDraft) || 0));
    try {
      try {
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          role: 'admin',
          body: {
            instant_commission_enabled: nextMasterEnabled ? '1' : '0',
            instant_commission_pct: String(parsedPct),
            use_global_instant_commission: useGlobalDraft ? '1' : '0',
          },
        });
      } catch (err: any) {
        if (!isNotFoundOrOfflineError(err)) throw err;
      }
      await onSyncInstantCommissionControls?.({
        instantCommissionEnabled: nextMasterEnabled,
        instantCommissionPct: parsedPct,
        instantCommissionFleetMap: buildFleetCommMap(),
      });
      onShowToast(
        nextMasterEnabled
          ? tr(
              lang,
              `Instant Booking commission turned ON (${useGlobalDraft ? `${parsedPct}% global` : 'per-vehicle settings active'}).`,
              `فوری رائیڈ کمیشن آن کر دیا گیا ہے۔`
            )
          : tr(
              lang,
              'Instant Booking commission turned OFF — All Instant rides are now FREE (0%).',
              'فوری رائیڈ کمیشن بند کر دیا گیا ہے — تمام فوری سواریاں اب بالکل مفت (0%) ہیں۔'
            ),
        nextMasterEnabled ? 'info' : 'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(tr(lang, `Failed to update commission: ${err.message}`, `کمیشن اپڈیٹ نہ ہو سکا: ${err.message}`), 'error');
    } finally {
      setGlobalCommSaving(false);
    }
  };

  const handleToggleVehicleCommission = async (item: FleetCategory) => {
    const currentlyOn =
      instantMasterEnabled &&
      (item.commission_enabled !== undefined
        ? Number(item.commission_enabled) === 1
        : Boolean((uiControls?.instantCommissionFleetMap?.[item.id] ?? 0) > 0));
    const nextVehicleOn = !currentlyOn;
    const nextPct =
      nextVehicleOn && Number(item.commission_pct || 0) <= 0
        ? Math.max(5, effectiveGlobalPct || 10)
        : Number(item.commission_pct || 0);

    setCommissionBusyId(item.id);
    try {
      try {
        await apiRequest(`/api/admin/fleet/${item.id}`, {
          method: 'PATCH',
          role: 'admin',
          body: {
            commission_enabled: nextVehicleOn,
            commission_pct: nextPct,
          },
        });
        if (nextVehicleOn && !instantMasterEnabled) {
          await apiRequest('/api/admin/settings', {
            method: 'PUT',
            role: 'admin',
            body: {
              instant_commission_enabled: '1',
              use_global_instant_commission: '0',
            },
          });
        }
      } catch (err: any) {
        if (!isNotFoundOrOfflineError(err)) throw err;
      }

      await onSyncInstantCommissionControls?.({
        instantCommissionEnabled: nextVehicleOn ? true : instantMasterEnabled,
        instantCommissionPct: effectiveGlobalPct,
        instantCommissionFleetMap: buildFleetCommMap({
          [item.id]: nextVehicleOn ? nextPct : 0,
        }),
      });
      onShowToast(
        nextVehicleOn
          ? tr(lang, `${item.name}: Instant commission ON (${nextPct}%).`, `${item.name}: فوری کمیشن آن (${nextPct}%)`)
          : tr(lang, `${item.name}: Instant rides now FREE (0%).`, `${item.name}: فوری رائیڈ اب مفت (0%) ہے۔`),
        nextVehicleOn ? 'info' : 'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(tr(lang, `Error updating vehicle commission: ${err.message}`, `کمیشن تبدیلی میں خرابی: ${err.message}`), 'error');
    } finally {
      setCommissionBusyId(null);
    }
  };

  const handleToggleActive = async (item: FleetCategory) => {
    const nextActive = item.is_active !== 1;
    const nextDisabledIds = fleet
      .map((f) => (f.id === item.id ? (nextActive ? null : f.id) : f.is_active === 1 ? null : f.id))
      .filter((id): id is string => Boolean(id));
    const disabledCsv = nextDisabledIds.join(',');
    try {
      let savedBackend = false;
      try {
        await apiRequest(`/api/admin/fleet/${item.id}`, {
          method: 'PATCH',
          role: 'admin',
          body: { is_active: nextActive },
        });
        savedBackend = true;
      } catch (err: any) {
        if (!isNotFoundOrOfflineError(err)) {
          throw err;
        }
      }
      await onSyncDisabledFleetIds?.(disabledCsv);
      onShowToast(
        tr(
          lang,
          savedBackend
            ? `Category "${item.name}" is now ${nextActive ? 'ACTIVE' : 'DISABLED'}.`
            : `Category "${item.name}" is now ${nextActive ? 'ACTIVE' : 'DISABLED'} (Cloud Synced).`,
          `"${item.name}" اب ${nextActive ? 'فعال' : 'بند'} ہے۔`
        ),
        nextActive ? 'success' : 'info'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(tr(lang, `Error toggling status: ${err.message}`, `اسٹیٹس تبدیل کرنے میں خرابی: ${err.message}`), 'error');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    setDeleteBusy(true);
    try {
      await apiRequest(`/api/admin/fleet/${id}`, {
        method: 'DELETE',
        role: 'admin',
      });
      onShowToast(tr(lang, 'Vehicle category removed from system.', 'گاڑی کی قسم سسٹم سے ہٹا دی گئی۔'), 'success');
      setDeleteConfirmId(null);
      await onReload();
    } catch (err: any) {
      onShowToast(tr(lang, `Cannot delete: ${err.message}`, `حذف نہیں کیا جا سکا: ${err.message}`), 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Banner with Action Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-[#DDD5C1] shadow-sm">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#FFF9E6] border border-[#E5CF8B] text-[#8F6400] text-xs font-bold uppercase tracking-wider mb-2">
            <Car className="w-3.5 h-3.5" />
            {tr(lang, 'Super Admin Fleet Control', 'سپر ایڈمن گاڑیوں کا کنٹرول')}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0D0D10]">
            {tr(lang, 'Manage Eligible Vehicle Categories', 'گاڑیوں کی اقسام اور تصاویر')}
          </h1>
          <p className="text-xs text-zinc-600 mt-1 max-w-2xl">
            {tr(
              lang,
              'Switch between Instant Booking Vehicles and Monthly Pick & Drop Vehicles below to manage photos, capacity, and separate tariff previews without confusion.',
              'فوری رائیڈ گاڑیوں اور ماہانہ پک اینڈ ڈراپ گاڑیوں کو الگ الگ دیکھیں تاکہ کرایوں اور گاڑیوں میں کوئی کنفیوژن نہ ہو۔'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#0D0D10] hover:bg-zinc-800 text-white font-bold text-xs shadow-md transition-all shrink-0 min-h-ds-touch cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#F4C430]" />
          {tr(lang, 'Add Vehicle Category', 'نئی گاڑی کی قسم شامل کریں')}
        </button>
      </div>

      {/* Dedicated Instant Booking vs Monthly Pick & Drop Switcher */}
      <div className="bg-white p-2 rounded-2xl border border-[#DDD5C1] shadow-xs grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setFleetScope('instant')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
            fleetScope === 'instant'
              ? 'bg-[#0D0D10] border-[#DBA92F] text-white shadow-sm'
              : 'bg-[#FAF8F2] border-transparent text-[#0D0D10] hover:border-[#DDD5C1]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                fleetScope === 'instant'
                  ? 'bg-[#DBA92F] text-[#0D0D10]'
                  : 'bg-white border border-[#DDD5C1] text-[#8F6400]'
              }`}
            >
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <span className="block font-display font-extrabold text-sm leading-tight truncate">
                {tr(lang, 'Instant Booking Vehicles', 'فوری بکنگ گاڑیاں (Instant)')}
              </span>
              <span
                className={`block text-[11px] truncate mt-0.5 ${
                  fleetScope === 'instant' ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Base fare, per-km Go Now rates & instant commission', 'بنیادی کرایہ، فی کلومیٹر فوری ریٹ اور کمیشن')}
              </span>
            </div>
          </div>
          {fleetScope === 'instant' && (
            <span className="px-2 py-0.5 rounded-md bg-[#F4C430] text-[#0D0D10] text-[10px] font-black uppercase shrink-0">
              {tr(lang, 'Active', 'منتخب')}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setFleetScope('monthly')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
            fleetScope === 'monthly'
              ? 'bg-[#0D0D10] border-[#DBA92F] text-white shadow-sm'
              : 'bg-[#FAF8F2] border-transparent text-[#0D0D10] hover:border-[#DDD5C1]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                fleetScope === 'monthly'
                  ? 'bg-[#DBA92F] text-[#0D0D10]'
                  : 'bg-white border border-[#DDD5C1] text-[#8F6400]'
              }`}
            >
              <Calendar className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <span className="block font-display font-extrabold text-sm leading-tight truncate">
                {tr(lang, 'Monthly Pick & Drop Vehicles', 'ماہانہ پک اینڈ ڈراپ گاڑیاں')}
              </span>
              <span
                className={`block text-[11px] truncate mt-0.5 ${
                  fleetScope === 'monthly' ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Pick & Drop (Rs 15k min lock), Ride & Fuel Sharing', 'پک اینڈ ڈراپ (15 ہزار لاک)، رائیڈ اور فیول شیئرنگ')}
              </span>
            </div>
          </div>
          {fleetScope === 'monthly' && (
            <span className="px-2 py-0.5 rounded-md bg-[#F4C430] text-[#0D0D10] text-[10px] font-black uppercase shrink-0">
              {tr(lang, 'Active', 'منتخب')}
            </span>
          )}
        </button>
      </div>

      {/* Strict Vehicle Model Year & Auto-Scan CC Policy Control */}
      <div
        className={`rounded-2xl border p-4 shadow-xs space-y-3 ${
          allowBelowMinYear
            ? 'border-amber-400 bg-amber-50/90 text-amber-950'
            : 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase ${
                  allowBelowMinYear ? 'bg-amber-600 text-white' : 'bg-emerald-700 text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {allowBelowMinYear
                  ? tr(lang, 'Older Models Allowed (ON)', 'پرانے ماڈلز کی اجازت آن ہے')
                  : tr(lang, 'Strict Model Year Lock (Active)', 'سخت ماڈل لاک فعال ہے')}
              </span>
              <span className="font-display font-extrabold text-sm">
                {tr(lang, 'Vehicle Model Year & Auto-Scan CC Lock', 'گاڑی کا کم از کم ماڈل اور خودکار CC لاک')}
              </span>
            </div>
            <p className="text-[11.5px] opacity-90 leading-relaxed">
              {tr(
                lang,
                'Scanner auto-locks category by Engine CC (≤1000cc Economy · 1001–1300cc Comfort · 1301–1800cc Comfort Plus · >1800cc Premium). Manual driver selection is disabled.',
                'سکینر انجن CC کے مطابق کیٹیگری خود لاک کرتا ہے (1000cc تک اکانومی · 1001–1300cc کمفرٹ · 1301–1800cc کمفرٹ پلس · 1800cc سے اوپر پریمیم)۔ ڈرائیور کے پاس ہاتھ سے انتخاب بند ہے۔'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={policySaving}
              onClick={() => void handleSaveModelYearPolicy(!allowBelowMinYear)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs shadow-sm transition-all cursor-pointer disabled:opacity-60 ${
                allowBelowMinYear
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {allowBelowMinYear
                ? tr(lang, 'Turn Strict Lock Back ON', 'سخت ماڈل لاک واپس آن کریں')
                : tr(lang, 'Allow Below Min Model', 'کم ماڈل کی اجازت دیں')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end pt-1">
          <label className="text-[11px] font-bold space-y-1">
            <span className="block opacity-80">{tr(lang, 'Cars Min Year', 'کار ماڈل')}</span>
            <input
              type="number"
              min={1980}
              max={2030}
              value={minCarYrDraft}
              onChange={(e) => setMinCarYrDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-ds-text font-mono font-bold text-xs"
            />
          </label>
          <label className="text-[11px] font-bold space-y-1">
            <span className="block opacity-80">{tr(lang, 'Vans / Coaster', 'وین / کوسٹر')}</span>
            <input
              type="number"
              min={1980}
              max={2030}
              value={minVanYrDraft}
              onChange={(e) => setMinVanYrDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-ds-text font-mono font-bold text-xs"
            />
          </label>
          <label className="text-[11px] font-bold space-y-1">
            <span className="block opacity-80">{tr(lang, 'Bike Min Year', 'بائیک ماڈل')}</span>
            <input
              type="number"
              min={1980}
              max={2030}
              value={minBikeYrDraft}
              onChange={(e) => setMinBikeYrDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-ds-text font-mono font-bold text-xs"
            />
          </label>
          <label className="text-[11px] font-bold space-y-1">
            <span className="block opacity-80">{tr(lang, 'Rickshaw Min', 'رکشہ ماڈل')}</span>
            <input
              type="number"
              min={1980}
              max={2030}
              value={minRickYrDraft}
              onChange={(e) => setMinRickYrDraft(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-ds-text font-mono font-bold text-xs"
            />
          </label>
          <button
            type="button"
            disabled={policySaving}
            onClick={() => void handleSaveModelYearPolicy(allowBelowMinYear)}
            className="h-8 px-3 rounded-lg bg-[#0D0D10] hover:bg-zinc-800 text-[#F4C430] font-bold text-xs cursor-pointer disabled:opacity-60"
          >
            {tr(lang, 'Save Years', 'محفوظ کریں')}
          </button>
        </div>
      </div>

      {fleetScope === 'instant' && (
        <div
          className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs ${
            instantMasterEnabled
              ? 'border-[#DBA92F] bg-[#FFF9E6] text-[#2D2006]'
              : 'border-emerald-300 bg-emerald-50/90 text-emerald-950'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase ${
                  instantMasterEnabled
                    ? 'bg-[#0D0D10] text-[#F4C430]'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                <Zap className="w-3 h-3" />
                {instantMasterEnabled
                  ? tr(lang, 'Instant Commission ACTIVE', 'فوری کمیشن آن ہے')
                  : tr(lang, 'Instant Rides FREE (0%)', 'فوری سواریاں مفت (0%)')}
              </span>
              <span className="text-[11px] font-bold opacity-85">
                {tr(
                  lang,
                  'Monthly Packages stay 10% (Rs. 20k = Rs. 2k wallet; Rs. 30k = Rs. 3k wallet)',
                  'ماہانہ پیکجز پر 10% کمیشن برقرار ہے (20 ہزار = 2 ہزار؛ 30 ہزار = 3 ہزار والیٹ بیلنس)'
                )}
              </span>
            </div>
            <p className="text-xs opacity-90">
              {tr(
                lang,
                'Toggle Global Instant Commission ON/OFF below, or turn commission ON/OFF individually on any vehicle card.',
                'نیچے سے گلوبل فوری کمیشن آن/آف کریں یا ہر گاڑی کے کارڈ پر الگ الگ کمیشن کنٹرول کریں۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 bg-white border border-black/15 rounded-xl px-2.5 py-1.5">
              <span className="text-[11px] font-bold text-zinc-600">{tr(lang, 'Global %', 'گلوبل ٪')}:</span>
              <input
                type="number"
                min={0}
                max={50}
                value={globalPctDraft}
                onChange={(e) => setGlobalPctDraft(e.target.value)}
                className="w-14 px-1.5 py-0.5 rounded-lg border border-zinc-200 font-mono font-bold text-xs text-center text-[#0D0D10]"
              />
            </div>
            <select
              value={useGlobalDraft ? '1' : '0'}
              onChange={(e) => setUseGlobalDraft(e.target.value === '1')}
              className="px-2.5 py-2 rounded-xl border border-black/15 bg-white text-xs font-bold text-[#0D0D10]"
            >
              <option value="0">{tr(lang, 'Per-Vehicle Cards', 'ہر گاڑی کا الگ ٪')}</option>
              <option value="1">{tr(lang, 'Force Global %', 'سب پر گلوبل ٪')}</option>
            </select>
            <button
              type="button"
              disabled={globalCommSaving}
              onClick={() => void handleSaveGlobalInstantCommission(instantMasterEnabled)}
              className="px-3 py-2 rounded-xl bg-white border border-black/20 hover:bg-zinc-50 text-[#0D0D10] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {tr(lang, 'Save %', '٪ محفوظ')}
            </button>
            <button
              type="button"
              disabled={globalCommSaving}
              onClick={() => void handleSaveGlobalInstantCommission(!instantMasterEnabled)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer disabled:opacity-50 ${
                instantMasterEnabled
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                  : 'bg-[#0D0D10] hover:bg-zinc-800 text-[#F4C430]'
              }`}
            >
              {instantMasterEnabled
                ? tr(lang, 'Turn OFF (Make FREE)', 'بند کریں (مفت کریں)')
                : tr(lang, 'Turn ON Commission', 'کمیشن آن کریں')}
            </button>
          </div>
        </div>
      )}

      {fleetScope === 'monthly' && (
        <div className="rounded-2xl border border-[#E5CF8B] bg-[#FFF9E6] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A3205]">
          <div className="flex items-center gap-2 font-bold">
            <ShieldCheck className="w-4 h-4 text-[#B78216] shrink-0" />
            <span>
              {tr(
                lang,
                'Monthly Pick & Drop packages enforce 10% app commission (Rs. 20,000 ride = Rs. 2,000 wallet balance; Rs. 30,000 = Rs. 3,000) plus per-category minimum monthly locks.',
                'ماہانہ پک اینڈ ڈراپ پیکجز پر 10% ایپ کمیشن (20 ہزار = 2 ہزار بیلنس؛ 30 ہزار = 3 ہزار بیلنس) اور کم از کم کرایہ لاک لاگو ہوتا ہے۔'
              )}
            </span>
          </div>
        </div>
      )}

      {/* Fleet Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5">
        {[...fleet]
          .sort((a, b) => Number(a.sort_order ?? 999) - Number(b.sort_order ?? 999))
          .map((f) => {
          const instant10km = Math.round(
            Number(f.base_fare_pkr || 0) + 10 * ((Number(f.per_km_min_pkr || 0) + Number(f.per_km_max_pkr || 0)) / 2)
          );
          const monthly = computeMonthlyPreview(f);
          return (
          <div
            key={f.id}
            className={`h-full rounded-3xl border transition-all duration-200 bg-white p-4 sm:p-5 flex flex-col justify-between shadow-sm hover:shadow-md ${
              f.is_active === 1 ? 'border-[#DDD5C1]' : 'border-[#C9BFAA] bg-[#FAF8F2]/85 opacity-85'
            }`}
          >
            <div>
              {/* Full-Bleed Uniform Studio Vehicle Stage */}
              <div className="relative mb-4 overflow-hidden rounded-2xl bg-gradient-to-b from-white to-[#EEF2F7] border border-[#E5DEC9] aspect-[16/10] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                {f.image_url ? (
                  <VehicleImage
                    src={f.image_url}
                    alt={f.name}
                    categorySlug={f.slug}
                    className="w-full h-full !rounded-none"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-zinc-400 gap-1.5 p-4 text-center">
                    <ImageIcon className="w-8 h-8 text-[#DBA92F]" />
                    <span className="text-ds-micro font-semibold text-zinc-500">
                      {tr(lang, 'No original photo uploaded', 'کوئی اصل تصویر اپلوڈ نہیں')}
                    </span>
                  </div>
                )}
                {/* Active / Disabled Badge */}
                <div className="absolute top-2.5 left-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-ds-2xs font-bold uppercase tracking-wider shadow-sm ${
                      f.is_active === 1
                        ? 'bg-emerald-600 text-white'
                        : 'bg-zinc-700 text-zinc-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        f.is_active === 1 ? 'bg-emerald-200' : 'bg-zinc-400'
                      }`}
                    />
                    {f.is_active === 1 ? tr(lang, 'Active', 'فعال') : tr(lang, 'Disabled', 'بند')}
                  </span>
                </div>

                <div className="absolute top-2.5 right-2.5 bg-[#0D0D10]/85 text-white text-ds-2xs font-mono font-bold px-2.5 py-0.5 rounded-lg">
                  #{f.sort_order ?? 10}
                </div>
              </div>

              {/* Title & Tagline */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-base text-[#0D0D10] truncate">
                    {f.name}
                  </h3>
                  <span className="shrink-0 text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-[#FAF8F2] border border-[#DDD5C1] text-zinc-700">
                    {f.seating_capacity} {tr(lang, 'Seats', 'سیٹیں')}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 line-clamp-2 min-h-ds-touch-xs">
                  {f.tagline || tr(lang, 'Standard city ride category', 'معیاری شہری سفری کیٹیگری')}
                </p>
              </div>

              {/* Mode-Specific Tariff Details Strip (Instant vs Monthly Pick & Drop) */}
              {fleetScope === 'instant' ? (
                <div className="mt-4 pt-3 border-t border-[#ECE6D8] grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#FAF8F2] p-2.5 rounded-xl border border-[#ECE6D8]">
                    <span className="text-ds-2xs uppercase font-bold text-zinc-500 block">
                      {tr(lang, 'Instant Base Fare', 'فوری بنیادی کرایہ')}
                    </span>
                    <span className="font-mono font-bold text-[#0D0D10] text-sm tabular-nums">
                      Rs. {Number(f.base_fare_pkr).toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-[#FAF8F2] p-2.5 rounded-xl border border-[#ECE6D8]">
                    <span className="text-ds-2xs uppercase font-bold text-zinc-500 block">
                      {tr(lang, 'Instant / km', 'فوری فی کلومیٹر')}
                    </span>
                    <span className="font-mono font-bold text-[#8F6400] text-sm tabular-nums">
                      Rs. {f.per_km_min_pkr}–{f.per_km_max_pkr}
                    </span>
                  </div>
                  <div className="bg-[#FAF8F2] p-2 rounded-xl border border-[#ECE6D8] text-ds-micro">
                    <span className="text-zinc-500">{tr(lang, '10km Est:', '10 کلومیٹر:')} </span>
                    <strong className="font-mono text-[#0D0D10] tabular-nums">Rs. {instant10km.toLocaleString()}</strong>
                  </div>
                  {(() => {
                    const vehicleCommEnabled =
                      f.commission_enabled !== undefined
                        ? Number(f.commission_enabled) === 1
                        : Boolean((uiControls?.instantCommissionFleetMap?.[f.id] ?? 0) > 0);
                    const effectiveCardPct = !instantMasterEnabled
                      ? 0
                      : useGlobalDraft
                      ? effectiveGlobalPct
                      : vehicleCommEnabled
                      ? Number(f.commission_pct || 0)
                      : 0;
                    const cardCommOn = instantMasterEnabled && (useGlobalDraft ? effectiveGlobalPct > 0 : vehicleCommEnabled && effectiveCardPct > 0);
                    return (
                      <button
                        type="button"
                        disabled={commissionBusyId === f.id}
                        onClick={() => void handleToggleVehicleCommission(f)}
                        title={tr(lang, 'Toggle Instant Commission ON/OFF for this vehicle', 'اس گاڑی کے لیے فوری کمیشن آن یا آف کریں')}
                        className={`p-2 rounded-xl border text-ds-micro flex items-center justify-between gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                          cardCommOn
                            ? 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                        }`}
                      >
                        <span className="truncate font-bold">
                          {cardCommOn
                            ? tr(lang, `Comm: ${effectiveCardPct}%`, `کمیشن: ${effectiveCardPct}%`)
                            : tr(lang, 'FREE (0%)', 'مفت (0%)')}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                            cardCommOn ? 'bg-[#0D0D10] text-[#F4C430]' : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {commissionBusyId === f.id ? '...' : cardCommOn ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })()}
                </div>
              ) : (
                <div className="mt-4 pt-3 border-t border-[#ECE6D8] grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#FFF9E6] p-2.5 rounded-xl border border-[#E5CF8B]">
                    <span className="text-ds-2xs uppercase font-bold text-[#8F6400] block">
                      {tr(lang, 'Pick & Drop / km', 'پک اینڈ ڈراپ / کلومیٹر')}
                    </span>
                    <span className="font-mono font-bold text-[#0D0D10] text-sm tabular-nums">
                      Rs. {monthly.pdRate}/km
                    </span>
                  </div>
                  <div className="bg-[#FAF8F2] p-2.5 rounded-xl border border-[#ECE6D8]">
                    <span className="text-ds-2xs uppercase font-bold text-zinc-500 block">
                      {tr(lang, '18km · 22d · 2-Way', '18 کلومیٹر · 22 دن')}
                    </span>
                    <span className="font-mono font-bold text-[#8F6400] text-sm tabular-nums">
                      Rs. {monthly.sampleMonthly18km.toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-[#FAF8F2] p-2 rounded-xl border border-[#ECE6D8] text-ds-micro">
                    <span className="text-zinc-500">{tr(lang, 'Ride Share:', 'رائیڈ شیئر:')} </span>
                    <strong className="font-mono text-[#0D0D10] tabular-nums">Rs. {monthly.rsRate}/km</strong>
                  </div>
                  <div className="bg-[#FAF8F2] p-2 rounded-xl border border-[#ECE6D8] text-ds-micro">
                    <span className="text-zinc-500">{tr(lang, 'Fuel Share:', 'فیول شیئر:')} </span>
                    <strong className="font-mono text-[#0D0D10] tabular-nums">Rs. {monthly.fsRate}/km</strong>
                  </div>
                </div>
              )}

              {/* Eligible Services */}
              <div className="mt-3">
                <div className="text-ds-2xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  {tr(lang, 'Eligible Services', 'اہل سروسز')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(f.services_eligible || []).map((st) => (
                    <span
                      key={st}
                      className="inline-block px-2 py-0.5 rounded-md bg-[#FFF9E6] border border-[#E5CF8B] text-[#8F6400] text-ds-2xs font-semibold uppercase"
                    >
                      {trService(lang, st)}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Card Action Footer */}
            <div className="mt-5 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={f.is_active === 1}
                onClick={() => handleToggleActive(f)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                  f.is_active === 1
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                    : 'bg-zinc-100 border-zinc-300 text-zinc-600'
                }`}
                title={f.is_active === 1 ? tr(lang, 'Disable this category', 'یہ کیٹیگری بند کریں') : tr(lang, 'Enable this category', 'یہ کیٹیگری فعال کریں')}
              >
                <Power className={`w-3.5 h-3.5 ${f.is_active === 1 ? 'text-emerald-600' : 'text-zinc-400'}`} />
                <span>{f.is_active === 1 ? tr(lang, 'ON · فعال', 'آن · فعال') : tr(lang, 'OFF · بند', 'آف · بند')}</span>
                <span
                  className={`inline-flex items-center w-9 h-4.5 rounded-full p-0.5 transition-colors ${
                    f.is_active === 1 ? 'bg-emerald-600 justify-end' : 'bg-zinc-400 justify-start'
                  }`}
                >
                  <span className="w-3.5 h-3.5 rounded-full bg-white block shadow-sm" />
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditModal(f)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-ds-obsidian text-white hover:bg-zinc-800 text-xs font-bold transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5 text-ds-gold" />
                  {tr(lang, 'Edit', 'ترمیم')}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmId(f.id)}
                  className="p-2 rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                  title={tr(lang, 'Delete category', 'کیٹیگری حذف کریں')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl border border-zinc-200 animate-in fade-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-ds-text">
                {tr(lang, 'Delete Vehicle Category?', 'گاڑی کی قسم حذف کریں؟')}
              </h3>
              <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                {tr(
                  lang,
                  'Are you sure you want to delete this vehicle category? If there are any active trips using it, the backend will safely prevent deletion to safeguard passenger bookings.',
                  'کیا آپ واقعی اس گاڑی کی قسم کو حذف کرنا چاہتے ہیں؟ اگر اس پر کوئی فعال ٹرپس ہوں تو سسٹم مسافروں کے ریکارڈ کی حفاظت کے لیے حذف روک دے گا۔'
                )}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => handleDeleteCategory(deleteConfirmId)}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm disabled:opacity-50"
              >
                {deleteBusy ? tr(lang, 'Deleting...', 'حذف ہو رہا ہے...') : tr(lang, 'Confirm Delete', 'حذف کی تصدیق کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Vehicle Category Modal with Genuine Image Upload */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl bg-white my-8 shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="px-6 py-5 bg-ds-obsidian text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-ds-gold/20 border border-ds-gold/40 flex items-center justify-center text-ds-gold-bright">
                  <Car className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold">
                    {modalMode === 'create'
                      ? tr(lang, 'Add New Vehicle Category', 'نئی گاڑی کی قسم شامل کریں')
                      : `${tr(lang, 'Edit:', 'ترمیم:')} ${formData.name}`}
                  </h2>
                  <p className="text-ds-micro text-zinc-400">
                    {tr(
                      lang,
                      'Live updates save to the real database and reflect instantly on passenger booking screens.',
                      'تبدیلیاں براہِ راست ڈیٹا بیس میں محفوظ ہو کر مسافر ایپ پر فوری نظر آتی ہیں۔'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSave} className="p-6 space-y-5 overflow-y-auto flex-1">
              {errorMsg && (
                <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 flex items-start gap-3 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Photo Upload Section */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-zinc-800 uppercase tracking-wider">
                  {tr(lang, 'Genuine Vehicle Photograph (Original Photo)', 'گاڑی کی اصل تصویر (فوٹو)')}
                </label>
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  <div className="w-full sm:w-44 aspect-[16/10] rounded-2xl bg-gradient-to-b from-white to-[#EEF2F7] border border-zinc-200 overflow-hidden relative flex items-center justify-center shrink-0">
                    {formData.image_url ? (
                      <img
                        src={formData.image_url}
                        alt={tr(lang, 'Vehicle Preview', 'گاڑی کا پیش منظر')}
                        className="w-full h-full object-contain mix-blend-multiply p-1"
                      />
                    ) : (
                      <div className="text-center p-3 text-zinc-400">
                        <ImageIcon className="w-7 h-7 mx-auto mb-1 text-zinc-300" />
                        <span className="text-ds-micro font-medium">{tr(lang, 'No photo selected', 'کوئی فوٹو منتخب نہیں')}</span>
                      </div>
                    )}
                    {formData.image_url && (
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, image_url: '' }))}
                        className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/70 text-white hover:bg-black"
                        title={tr(lang, 'Remove photograph', 'تصویر ہٹائیں')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex-1 space-y-2.5">
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept="image/*"
                      onChange={handleImageFileChange}
                      className="hidden"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={imageUploading}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ds-obsidian text-white hover:bg-zinc-800 text-xs font-bold transition-colors shadow-sm disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5 text-ds-gold" />
                        {imageUploading
                          ? tr(lang, 'Processing Photo...', 'فوٹو پراسیس ہو رہی ہے...')
                          : tr(lang, 'Upload Actual Vehicle Photo', 'گاڑی کی اصل تصویر اپلوڈ کریں')}
                      </button>
                    </div>
                    <p className="text-ds-micro text-zinc-500 leading-relaxed">
                      {tr(
                        lang,
                        'Select a genuine photograph from your computer or phone. It is automatically compressed and optimized for high-resolution display on mobile and desktop apps.',
                        'اپنے فون یا کمپیوٹر سے گاڑی کی اصل تصویر منتخب کریں۔ یہ خودکار طور پر موبائل اور ڈیسک ٹاپ کے لیے موزوں ہو جائے گی۔'
                      )}
                    </p>
                    <div className="pt-1">
                      <input
                        type="text"
                        placeholder={tr(lang, 'Or enter image URL / asset path directly...', 'یا تصویر کا لنک / راستہ درج کریں...')}
                        value={formData.image_url}
                        onChange={(e) => setFormData((prev) => ({ ...prev, image_url: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs font-mono bg-zinc-50 focus:bg-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Basic Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Category Name', 'کیٹیگری کا نام')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={tr(lang, 'e.g., Comfort Sedan (1300cc)', 'مثلاً: کمفرٹ سیڈان (1300cc)')}
                    value={formData.name}
                    onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-ds-text"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Seating Capacity (Passengers)', 'سیٹوں کی گنجائش (مسافر)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    required
                    value={formData.seating_capacity}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, seating_capacity: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-xs font-mono font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Marketing Tagline', 'مختصر تفصیل / ٹیگ لائن')}
                  </label>
                  <input
                    type="text"
                    placeholder={tr(lang, 'e.g., Spacious AC Sedan with Leather Seats & Boot Space', 'مثلاً: کشادہ اے سی گاڑی آرام دہ سیٹوں کے ساتھ')}
                    value={formData.tagline}
                    onChange={(e) => setFormData((prev) => ({ ...prev, tagline: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-xs"
                  />
                </div>
              </div>

              {/* Fares & Pricing Structure */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-ds-gold-dark">
                  {tr(lang, 'Fare Structure & Tariffs (PKR)', 'کرایہ ڈھانچہ اور ریٹس (روپے)')}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Base Fare', 'بنیادی کرایہ')}</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-ds-2xs">
                        Rs.
                      </span>
                      <input
                        type="number"
                        min={0}
                        required
                        value={formData.base_fare_pkr}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, base_fare_pkr: Number(e.target.value) }))
                        }
                        className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Per-KM Min', 'کم از کم ریٹ/کلومیٹر')}</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-ds-2xs">
                        Rs.
                      </span>
                      <input
                        type="number"
                        min={0}
                        required
                        value={formData.per_km_min_pkr}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, per_km_min_pkr: Number(e.target.value) }))
                        }
                        className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Per-KM Max', 'زیادہ سے زیادہ ریٹ/کلومیٹر')}</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-ds-2xs">
                        Rs.
                      </span>
                      <input
                        type="number"
                        min={0}
                        required
                        value={formData.per_km_max_pkr}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, per_km_max_pkr: Number(e.target.value) }))
                        }
                        className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Wait Charge / min', 'انتظار / منٹ')}</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-ds-2xs">
                        Rs.
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={formData.waiting_charge_per_min}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            waiting_charge_per_min: Number(e.target.value),
                          }))
                        }
                        className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Extra Stop', 'اضافی اسٹاپ')}</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-ds-2xs">
                        Rs.
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={formData.extra_stop_pkr}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, extra_stop_pkr: Number(e.target.value) }))
                        }
                        className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-zinc-600 text-ds-micro font-semibold mb-1">{tr(lang, 'Instant Commission (%)', 'فوری کمیشن (%)')}</label>
                    <div className="space-y-1.5">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={formData.commission_pct}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, commission_pct: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                      />
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-zinc-700">
                        <input
                          type="checkbox"
                          checked={formData.commission_enabled}
                          onChange={(e) =>
                            setFormData((prev) => ({ ...prev, commission_enabled: e.target.checked }))
                          }
                          className="w-3.5 h-3.5 accent-[#0D0D10] rounded"
                        />
                        <span>
                          {formData.commission_enabled
                            ? tr(lang, 'Instant Commission ON', 'فوری کمیشن آن')
                            : tr(lang, 'OFF (FREE Instant)', 'آف (فوری مفت)')}
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Service Eligibility Checkboxes */}
              <div>
                <label className="block text-xs font-bold text-zinc-700 uppercase tracking-wider mb-2">
                  {tr(lang, 'Eligible Booking Services', 'اہل بُکنگ سروسز')}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'pick_and_drop',
                        label: tr(lang, 'Pick & Drop', 'پِک اینڈ ڈراپ'),
                        desc: tr(lang, 'Doorstep direct private rides', 'گھر سے براہِ راست پرائیویٹ رائیڈ'),
                      },
                      {
                        id: 'ride_sharing',
                        label: tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ'),
                        desc: tr(lang, 'Shared per-seat passenger rides', 'فی سیٹ شیئرڈ مسافر رائیڈ'),
                      },
                      {
                        id: 'fuel_sharing',
                        label: tr(lang, 'Fuel Sharing', 'فیول شیئرنگ'),
                        desc: tr(lang, 'Cost-split daily office commutes', 'روزانہ آفس سفر کے لیے کم خرچ'),
                      },
                    ] as const
                  ).map((s) => {
                    const checked = formData.services_eligible.includes(s.id);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => toggleServiceEligible(s.id)}
                        className={`p-3 rounded-2xl border text-left transition-all ${
                          checked
                            ? 'border-ds-gold bg-ds-gold/10'
                            : 'border-zinc-200 hover:border-zinc-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-ds-text">{s.label}</span>
                          <div
                            className={`w-4 h-4 rounded-md flex items-center justify-center text-white text-ds-2xs ${
                              checked ? 'bg-ds-obsidian' : 'border border-zinc-300'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3 text-ds-gold" />}
                          </div>
                        </div>
                        <p className="text-ds-2xs text-zinc-500 mt-1">{s.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sort Order & Active */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-100">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-zinc-700">{tr(lang, 'Display Sort Order:', 'ڈسپلے ترتیب نمبر:')}</label>
                  <input
                    type="number"
                    value={formData.sort_order}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, sort_order: Number(e.target.value) }))
                    }
                    className="w-20 px-2.5 py-1.5 rounded-xl border border-zinc-200 font-mono font-bold text-xs"
                  />
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.is_active}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, is_active: e.target.checked }))
                    }
                    className="w-4 h-4 rounded text-ds-gold focus:ring-0 accent-[#D4A017]"
                  />
                  <span className="text-xs font-bold text-zinc-800">
                    {tr(lang, 'Category Active (Available for bookings)', 'کیٹیگری فعال ہے (بُکنگ کے لیے دستیاب)')}
                  </span>
                </label>
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-zinc-300 text-xs font-bold text-zinc-700 hover:bg-zinc-50"
                >
                  {tr(lang, 'Cancel', 'منسوخ')}
                </button>
                <button
                  type="submit"
                  disabled={saving || imageUploading}
                  className="px-6 py-2.5 rounded-xl bg-ds-obsidian hover:bg-zinc-800 text-white text-xs font-bold shadow-md transition-colors disabled:opacity-50 min-h-ds-touch"
                >
                  {saving
                    ? tr(lang, 'Saving to Database...', 'ڈیٹا بیس میں محفوظ ہو رہا ہے...')
                    : modalMode === 'create'
                    ? tr(lang, 'Create Vehicle Category', 'گاڑی کی قسم شامل کریں')
                    : tr(lang, 'Save Changes', 'تبدیلیاں محفوظ کریں')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
