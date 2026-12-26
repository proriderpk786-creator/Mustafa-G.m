import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Eye,
  ImagePlus,
  LayoutList,
  Megaphone,
  MousePointerClick,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { DEFAULT_UI_CONTROLS } from '../../config/defaultConfig';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import { apiRequest, isNotFoundOrOfflineError } from '../../utils/api';
import type {
  AppThemeId,
  AuthLayoutId,
  HomeLayoutId,
  Language,
  SponsoredAd,
  SponsoredAdAccentTone,
  SponsoredAdCtaType,
  SponsoredAdDisplayMode,
  UiControlsConfig,
} from '../../types';

interface AdminAdsTabProps {
  lang: Language;
  runAdminApi: <T>(fn: () => Promise<T>) => Promise<T>;
  onSaveGlobalLayout: (payload: {
    themeId: AppThemeId;
    homeLayout: HomeLayoutId;
    authLayout: AuthLayoutId;
    forceGlobal: boolean;
    uiControls: UiControlsConfig;
    updatedAt: number;
  }) => Promise<void>;
  onRefreshConfig?: () => Promise<void> | void;
}

const TARGET_CITIES = [
  'All Pakistan',
  'Islamabad',
  'Rawalpindi',
  'Lahore',
  'Karachi',
  'Peshawar',
  'Multan',
  'Faisalabad',
  'Sialkot',
  'Gujranwala',
  'Quetta',
];

const ACCENT_PREVIEW_STYLE: Record<SponsoredAdAccentTone, { border: string; badge: string; cta: string; labelEn: string; labelUr: string }> = {
  gold: {
    border: 'border-[#D4A017]/55',
    badge: 'text-[#9A6F00] dark:text-[#F5D061]',
    cta: 'bg-[#D4A017] text-[#0D0D10]',
    labelEn: 'Royal Gold',
    labelUr: 'رائل گولڈ',
  },
  emerald: {
    border: 'border-emerald-500/45',
    badge: 'text-emerald-700 dark:text-emerald-300',
    cta: 'bg-emerald-600 text-white',
    labelEn: 'Emerald Green',
    labelUr: 'سبز ایمرالڈ',
  },
  blue: {
    border: 'border-blue-500/45',
    badge: 'text-blue-700 dark:text-blue-300',
    cta: 'bg-blue-600 text-white',
    labelEn: 'Royal Blue',
    labelUr: 'رائل بلیو',
  },
  obsidian: {
    border: 'border-zinc-800 dark:border-white/25',
    badge: 'text-zinc-900 dark:text-zinc-100',
    cta: 'bg-[#11131A] text-[#F5D061] dark:bg-[#F5D061] dark:text-[#0D0D10]',
    labelEn: 'Obsidian Black',
    labelUr: 'اوبسیڈین سیاہ',
  },
};

function normalizeWhatsAppDigits(val: string): string {
  return val.replace(/[^\d+]/g, '');
}

function isValidCtaTarget(type: SponsoredAdCtaType, rawValue: string): boolean {
  const val = rawValue.trim();
  if (!val) return false;
  if (type === 'url') {
    return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(val);
  }
  const digits = val.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 16;
}

function isValidImageSource(raw: string): boolean {
  const v = raw.trim();
  if (v.length < 5 || v.length > 220000) return false;
  return v.startsWith('data:image/') || /^https?:\/\//i.test(v);
}

async function compressAdImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const attempts: Array<[number, number]> = [
    [960, 0.82],
    [820, 0.72],
    [680, 0.62],
    [540, 0.52],
  ];

  for (const [maxDim, quality] of attempts) {
    const next = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Invalid image file selected.'));
      img.src = dataUrl;
    });
    if (next.length <= 185_000) return next;
  }

  return dataUrl.slice(0, 210_000);
}

export const AdminAdsTab: React.FC<AdminAdsTabProps> = ({
  lang,
  runAdminApi,
  onSaveGlobalLayout,
  onRefreshConfig,
}) => {
  const { uiControls, adminDefaultConfig, setHomeLayout, setAuthLayout } = useTheme();
  const {
    firebaseUser,
    fetchAllSponsoredAdsForAdmin,
    saveSponsoredAdToFirestore,
    deleteSponsoredAdFromFirestore,
  } = useFirebase();
  const toast = useToast();

  const [ads, setAds] = useState<SponsoredAd[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [savingMode, setSavingMode] = useState(false);
  const [submittingAd, setSubmittingAd] = useState(false);
  const [busyAdId, setBusyAdId] = useState<string | null>(null);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [previewImgError, setPreviewImgError] = useState(false);

  // Form state
  const [companyName, setCompanyName] = useState('');
  const [headline, setHeadline] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [ctaType, setCtaType] = useState<SponsoredAdCtaType>('whatsapp');
  const [ctaLabel, setCtaLabel] = useState('WhatsApp Offer');
  const [ctaValue, setCtaValue] = useState('');
  const [targetCity, setTargetCity] = useState('All Pakistan');
  const [displayPlacement, setDisplayPlacement] = useState<SponsoredAdDisplayMode>('both');
  const [accentTone, setAccentTone] = useState<SponsoredAdAccentTone>('gold');
  const [durationDays, setDurationDays] = useState<number>(30);
  const [sortOrder, setSortOrder] = useState<number>(0);

  const adsEnabled = uiControls.sponsoredAdsEnabled !== false;
  const activeDisplayMode: SponsoredAdDisplayMode =
    uiControls.sponsoredAdsDisplayMode === 'landing' || uiControls.sponsoredAdsDisplayMode === 'both'
      ? uiControls.sponsoredAdsDisplayMode
      : 'slider';

  const loadAds = useCallback(async () => {
    setLoadingList(true);
    try {
      let apiAds: SponsoredAd[] = [];
      try {
        const res = await runAdminApi(() =>
          apiRequest<{ ads: SponsoredAd[] }>('/api/admin/ads', { role: 'admin' })
        );
        if (Array.isArray(res?.ads)) apiAds = res.ads;
      } catch (err) {
        if (!isNotFoundOrOfflineError(err)) {
          toast.error(
            err instanceof Error
              ? err.message
              : tr(lang, 'Could not fetch ads list.', 'اشتہارات لوڈ نہیں ہو سکے۔')
          );
        }
      }

      const cloudAds = await fetchAllSponsoredAdsForAdmin().catch(() => []);
      const map = new Map<string, SponsoredAd>();
      for (const a of cloudAds) {
        if (a?.id) map.set(a.id, a);
      }
      for (const a of apiAds) {
        if (a?.id) {
          const prev = map.get(a.id);
          map.set(a.id, prev ? { ...prev, ...a } : a);
        }
      }
      const merged = Array.from(map.values()).sort(
        (a, b) => a.sort_order - b.sort_order || (b.created_at || '').localeCompare(a.created_at || '')
      );
      setAds(merged);
    } finally {
      setLoadingList(false);
    }
  }, [runAdminApi, fetchAllSponsoredAdsForAdmin, toast, lang]);

  useEffect(() => {
    void loadAds();
  }, [loadAds]);

  // Strict Requirement Gate (all 6 must pass before publishing)
  const requirementChecks = useMemo(() => {
    const cleanCompany = companyName.trim();
    const cleanHeadline = headline.trim();
    const cleanDesc = description.trim();
    const cleanCtaLabel = ctaLabel.trim();
    const safeDays = Math.round(Number(durationDays) || 0);
    return [
      {
        id: 'company',
        met: cleanCompany.length >= 2 && cleanCompany.length <= 80,
        labelEn: 'Company / Brand Name (2–80 chars)',
        labelUr: 'کمپنی / برانڈ کا نام (کم از کم 2 حروف)',
      },
      {
        id: 'headline',
        met: cleanHeadline.length >= 4 && cleanHeadline.length <= 100,
        labelEn: 'Ad Headline (4–100 chars)',
        labelUr: 'اشتہار کی سرخی (کم از کم 4 حروف)',
      },
      {
        id: 'desc',
        met: cleanDesc.length >= 8 && cleanDesc.length <= 240,
        labelEn: 'Offer Details / Description (8–240 chars)',
        labelUr: 'آفر کی تفصیل (کم از کم 8 حروف)',
      },
      {
        id: 'image',
        met: isValidImageSource(imageUrl),
        labelEn: 'Banner Photo Upload or HTTPS Image URL',
        labelUr: 'اشتہار کی تصویر اپلوڈ کریں یا HTTPS لنک دیں',
      },
      {
        id: 'cta',
        met:
          cleanCtaLabel.length >= 2 &&
          cleanCtaLabel.length <= 36 &&
          isValidCtaTarget(ctaType, ctaValue),
        labelEn: 'Button Text + Valid WhatsApp / Phone / HTTPS Link',
        labelUr: 'بٹن کا نام اور درست واٹس ایپ / فون / ویب لنک',
      },
      {
        id: 'city_duration',
        met: targetCity.trim().length >= 2 && safeDays >= 1 && safeDays <= 365,
        labelEn: 'Target City + Campaign Duration (1–365 days)',
        labelUr: 'شہر اور اشتہار کی مدت (1 تا 365 دن)',
      },
    ];
  }, [companyName, headline, description, imageUrl, ctaLabel, ctaType, ctaValue, targetCity, durationDays]);

  const metCount = requirementChecks.filter((c) => c.met).length;
  const allRequirementsMet = metCount === requirementChecks.length;

  const updateGlobalDisplaySettings = async (patch: Partial<UiControlsConfig>) => {
    setSavingMode(true);
    const updatedAt = Date.now();
    const targetTheme = adminDefaultConfig.themeId || 'classic-ivory';
    const targetHome = adminDefaultConfig.homeLayout || 'onboarding';
    const targetAuth = adminDefaultConfig.authLayout || 'pro-obsidian';
    const mergedControls: UiControlsConfig = {
      ...DEFAULT_UI_CONTROLS,
      ...uiControls,
      ...patch,
    };

    try {
      try {
        localStorage.setItem('pr_admin_config_lock_until', String(updatedAt + 25000));
      } catch {
        // ignore storage errors
      }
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
      setSavingMode(false);
    }
  };

  const resetForm = () => {
    setEditingAdId(null);
    setCompanyName('');
    setHeadline('');
    setDescription('');
    setImageUrl('');
    setCtaType('whatsapp');
    setCtaLabel('WhatsApp Offer');
    setCtaValue('');
    setTargetCity('All Pakistan');
    setDisplayPlacement('both');
    setAccentTone('gold');
    setDurationDays(30);
    setSortOrder(0);
    setPreviewImgError(false);
  };

  const handleUploadBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(tr(lang, 'Please choose a valid image file (JPG/PNG/WebP).', 'برائے مہربانی صرف تصویر منتخب کریں۔'));
      return;
    }
    try {
      const compressed = await compressAdImageFile(file);
      setImageUrl(compressed);
      setPreviewImgError(false);
    } catch {
      toast.error(tr(lang, 'Could not process selected photo.', 'منتخب تصویر پراسیس نہیں ہو سکی۔'));
    }
  };

  const handlePublishOrUpdateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allRequirementsMet) {
      toast.warning(
        tr(
          lang,
          'Please complete all 6 required ad details before publishing.',
          'اشتہار پبلش کرنے سے پہلے تمام 6 ضروری تفصیلات مکمل کریں۔'
        )
      );
      return;
    }
    setSubmittingAd(true);
    try {
      const safeDays = Math.min(365, Math.max(1, Math.round(Number(durationDays) || 30)));
      const expiresAtIso = new Date(Date.now() + safeDays * 86_400_000).toISOString();
      const bodyPayload = {
        companyName: companyName.trim(),
        headline: headline.trim(),
        description: description.trim(),
        imageUrl: imageUrl.trim(),
        ctaLabel: ctaLabel.trim(),
        ctaType,
        ctaValue: ctaType === 'url' ? ctaValue.trim() : normalizeWhatsAppDigits(ctaValue),
        targetCity: targetCity.trim() || 'All Pakistan',
        displayPlacement,
        accentTone,
        durationDays: safeDays,
        sortOrder: Math.max(0, Math.round(Number(sortOrder) || 0)),
      };

      let savedAd: SponsoredAd | null = null;
      let backendOk = false;

      try {
        const res = await runAdminApi(() =>
          apiRequest<{ ad: SponsoredAd }>(
            editingAdId ? `/api/admin/ads/${editingAdId}` : '/api/admin/ads',
            {
              method: editingAdId ? 'PATCH' : 'POST',
              role: 'admin',
              body: bodyPayload,
            }
          )
        );
        if (res?.ad) {
          savedAd = res.ad;
          backendOk = true;
        }
      } catch (err) {
        if (!isNotFoundOrOfflineError(err)) {
          toast.error(
            err instanceof Error
              ? err.message
              : tr(lang, 'Could not publish ad.', 'اشتہار محفوظ نہیں ہو سکا۔')
          );
          return;
        }
      }

      const existing = editingAdId ? ads.find((x) => x.id === editingAdId) : null;
      const nowIso = new Date().toISOString();
      const resolvedAd: SponsoredAd = savedAd || {
        id: editingAdId || `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        company_name: bodyPayload.companyName,
        headline: bodyPayload.headline,
        description: bodyPayload.description,
        image_url: bodyPayload.imageUrl,
        cta_label: bodyPayload.ctaLabel,
        cta_type: bodyPayload.ctaType,
        cta_value: bodyPayload.ctaValue,
        target_city: bodyPayload.targetCity,
        display_placement: bodyPayload.displayPlacement,
        accent_tone: bodyPayload.accentTone,
        duration_days: safeDays,
        expires_at: existing?.expires_at || expiresAtIso,
        is_active: existing ? existing.is_active : 1,
        sort_order: bodyPayload.sortOrder,
        views_count: existing?.views_count || 0,
        clicks_count: existing?.clicks_count || 0,
        created_by: firebaseUser?.email || 'prorider.pk786@gmail.com',
        created_at: existing?.created_at || nowIso,
        updated_at: nowIso,
      };

      const cloudOk = await saveSponsoredAdToFirestore(resolvedAd).catch(() => false);
      if (!backendOk && !cloudOk) {
        toast.error(
          tr(
            lang,
            'Sign in with Super Admin Google account to publish ads to Firebase.',
            'فائر بیس پر اشتہار پبلش کرنے کے لیے سپر ایڈمن گوگل اکاؤنٹ سے سائن ان کریں۔'
          )
        );
        return;
      }

      toast.success(
        editingAdId
          ? tr(lang, 'Sponsored ad updated live!', 'اشتہار کامیابی سے اپڈیٹ ہو گیا!')
          : tr(lang, 'Sponsored ad published live on Pro Lite!', 'اشتہار کامیابی سے پرو لائٹ پر لائیو ہو گیا!')
      );
      resetForm();
      await loadAds();
      await onRefreshConfig?.();
    } finally {
      setSubmittingAd(false);
    }
  };

  const handleToggleAdActive = async (ad: SponsoredAd) => {
    setBusyAdId(ad.id);
    const nextActive = ad.is_active === 1 ? 0 : 1;
    const updated: SponsoredAd = { ...ad, is_active: nextActive, updated_at: new Date().toISOString() };
    try {
      try {
        await runAdminApi(() =>
          apiRequest(`/api/admin/ads/${ad.id}`, {
            method: 'PATCH',
            role: 'admin',
            body: { isActive: nextActive === 1 },
          })
        );
      } catch (err) {
        if (!isNotFoundOrOfflineError(err)) {
          toast.error(err instanceof Error ? err.message : 'Failed to toggle ad');
          return;
        }
      }
      await saveSponsoredAdToFirestore(updated).catch(() => false);
      setAds((prev) => prev.map((x) => (x.id === ad.id ? updated : x)));
      await onRefreshConfig?.();
      toast.success(
        nextActive === 1
          ? tr(lang, 'Ad resumed live.', 'اشتہار دوبارہ آن کر دیا گیا۔')
          : tr(lang, 'Ad paused.', 'اشتہار عارضی طور پر بند کر دیا گیا۔')
      );
    } finally {
      setBusyAdId(null);
    }
  };

  const handleDeleteAd = async (ad: SponsoredAd) => {
    setBusyAdId(ad.id);
    try {
      try {
        await runAdminApi(() =>
          apiRequest(`/api/admin/ads/${ad.id}`, { method: 'DELETE', role: 'admin' })
        );
      } catch (err) {
        if (!isNotFoundOrOfflineError(err)) {
          toast.error(err instanceof Error ? err.message : 'Delete failed');
          return;
        }
      }
      await deleteSponsoredAdFromFirestore(ad.id).catch(() => false);
      setAds((prev) => prev.filter((x) => x.id !== ad.id));
      if (editingAdId === ad.id) resetForm();
      await onRefreshConfig?.();
      toast.success(tr(lang, 'Ad deleted.', 'اشتہار حذف کر دیا گیا۔'));
    } finally {
      setBusyAdId(null);
    }
  };

  const startEditingAd = (ad: SponsoredAd) => {
    setEditingAdId(ad.id);
    setCompanyName(ad.company_name);
    setHeadline(ad.headline);
    setDescription(ad.description);
    setImageUrl(ad.image_url);
    setCtaType(ad.cta_type);
    setCtaLabel(ad.cta_label);
    setCtaValue(ad.cta_value);
    setTargetCity(ad.target_city || 'All Pakistan');
    setDisplayPlacement(ad.display_placement || 'both');
    setAccentTone(ad.accent_tone || 'gold');
    setDurationDays(Number(ad.duration_days) || 30);
    setSortOrder(Number(ad.sort_order) || 0);
    setPreviewImgError(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const accentStyle = ACCENT_PREVIEW_STYLE[accentTone];

  return (
    <div className="space-y-6">
      {/* 1. MASTER SWITCH & PRO LITE DISPLAY MODE CONTROLLER */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-800 flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-ds-gold-deep" />
              <span>{tr(lang, 'Super Admin Only · Sponsored Revenue System', 'صرف سپر ایڈمن کنٹرول · کمپنی اشتہارات')}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-ds-text">
              {tr(lang, 'Create Ad · Passenger & Driver Display Control', 'اشتہار بنائیں · مسافر و ڈرائیور ڈسپلے کنٹرول')}
            </h1>
            <p className="text-xs text-zinc-600 max-w-2xl leading-relaxed">
              {tr(
                lang,
                'Only the Super Admin can publish verified brand advertisements. Published ads appear on BOTH the Passenger Pro Lite screen and the Driver (Pro Partner) Home & Rides screens — sliding smoothly Right → Left, stacked down a Landing Feed, or both simultaneously.',
                'صرف سپر ایڈمن تصدیق شدہ کمپنی اشتہارات لگا سکتا ہے۔ پبلش کیے گئے اشتہارات مسافر کے پرو لائٹ پیج اور ڈرائیور (پرو پارٹنر) کی ہوم و رائیڈز اسکرین دونوں پر نظر آتے ہیں — دائیں سے بائیں سلائیڈ ہوں، نیچے لینڈنگ فیڈ میں آئیں، یا دونوں ساتھ چلیں۔'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={savingMode}
              onClick={() => updateGlobalDisplaySettings({ sponsoredAdsEnabled: !adsEnabled })}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 ${
                adsEnabled
                  ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
              }`}
            >
              <span>
                {adsEnabled
                  ? tr(lang, 'Ads System: ON', 'اشتہارات سسٹم: آن')
                  : tr(lang, 'Ads System: OFF', 'اشتہارات سسٹم: آف')}
              </span>
            </button>
          </div>
        </div>

        {/* 3-Way Display Mode Buttons */}
        <div className="grid sm:grid-cols-3 gap-3 pt-1">
          {[
            {
              id: 'slider' as SponsoredAdDisplayMode,
              icon: SlidersHorizontal,
              titleEn: 'Sliding Carousel (Right → Left)',
              titleUr: 'سلائیڈنگ موڈ (دائیں سے بائیں)',
              descEn: 'Compact auto-sliding strip on Passenger Pro Lite & Driver Home; pauses cleanly on touch.',
              descUr: 'مسافر پرو لائٹ اور ڈرائیور اسکرین پر خودکار دائیں سے بائیں چلنے والے کارڈز، ہاتھ لگانے پر رُک جائیں۔',
            },
            {
              id: 'landing' as SponsoredAdDisplayMode,
              icon: LayoutList,
              titleEn: 'Landing Page Feed (Vertical)',
              titleUr: 'لینڈنگ پیج فیڈ (اوپر سے نیچے)',
              descEn: 'Full stacked company offer cards visible as passengers or drivers scroll down/up.',
              descUr: 'مسافر اور ڈرائیور کے نیچے سکرول کرنے پر پورے لینڈنگ کارڈز کی صورت میں اشتہارات نظر آئیں۔',
            },
            {
              id: 'both' as SponsoredAdDisplayMode,
              icon: Megaphone,
              titleEn: 'Both (Slider + Landing Feed)',
              titleUr: 'دونوں ساتھ (سلائیڈر + لینڈنگ)',
              descEn: 'Top sliding carousel strip plus detailed landing cards down the screen.',
              descUr: 'اوپر چلتا ہوا سلائیڈر اور نیچے تفصیلی لینڈنگ اشتہارات دونوں دکھائیں۔',
            },
          ].map((modeOpt) => {
            const Icon = modeOpt.icon;
            const selected = activeDisplayMode === modeOpt.id;
            return (
              <button
                key={modeOpt.id}
                type="button"
                disabled={savingMode}
                onClick={() =>
                  updateGlobalDisplaySettings({
                    sponsoredAdsEnabled: true,
                    sponsoredAdsDisplayMode: modeOpt.id,
                  })
                }
                className={`text-start rounded-xl border p-3.5 transition-all cursor-pointer disabled:opacity-60 ${
                  selected
                    ? 'border-[#D4A017] bg-[#FFFDF5] ring-1 ring-[#D4A017]/50'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-ds-text">
                    <Icon className={`w-4 h-4 ${selected ? 'text-[#B8860B]' : 'text-zinc-500'}`} />
                    <span>{lang === 'ur' ? modeOpt.titleUr : modeOpt.titleEn}</span>
                  </span>
                  <span
                    className={`text-[11px] font-bold ${
                      selected ? 'text-[#9A6F00]' : 'text-zinc-400'
                    }`}
                  >
                    {selected ? tr(lang, 'Active', 'چالو') : tr(lang, 'Select', 'منتخب کریں')}
                  </span>
                </div>
                <p className="text-[11.5px] text-zinc-600 mt-1.5 leading-snug">
                  {lang === 'ur' ? modeOpt.descUr : modeOpt.descEn}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. CREATE / EDIT AD FORM + STRICT REQUIREMENT CHECKLIST + LIVE PREVIEW */}
      <div className="grid xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handlePublishOrUpdateAd}
          className="xl:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ds-text">
                {editingAdId
                  ? tr(lang, 'Edit Sponsored Ad', 'اشتہار میں ترمیم کریں')
                  : tr(lang, 'Create New Sponsored Ad', 'نیا کمپنی اشتہار بنائیں')}
              </h2>
              <p className="text-[11.5px] text-zinc-500">
                {tr(
                  lang,
                  'Publishing remains locked until every mandatory field below passes verification.',
                  'جب تک نیچے دی گئی تمام 6 شرائط پوری نہ ہوں، اشتہار پبلش نہیں ہو سکے گا۔'
                )}
              </p>
            </div>
            {editingAdId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                {tr(lang, 'Cancel Edit', 'ترمیم ختم')}
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Company / Brand Name *', 'کمپنی / برانڈ کا نام *')}
              </span>
              <input
                type="text"
                maxLength={80}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder={tr(lang, 'e.g. PakWheels Auto Care', 'مثال: پاک ویلز آٹو کیئر')}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Ad Headline *', 'اشتہار کی سرخی *')}
              </span>
              <input
                type="text"
                maxLength={100}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder={tr(lang, 'e.g. 25% OFF Car AC Service', 'مثال: کار اے سی سروس پر 25% رعایت')}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-zinc-700">
              {tr(lang, 'Offer Description (8–240 chars) *', 'آفر کی مکمل تفصیل *')}
            </span>
            <textarea
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr(
                lang,
                'Exclusive PRO RIDER passenger offer across Islamabad & Rawalpindi...',
                'پرو رائیڈر مسافروں کے لیے اسلام آباد اور راولپنڈی میں خصوصی رعایت...'
              )}
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
            />
          </label>

          {/* Image Upload OR URL */}
          <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-800 inline-flex items-center gap-1.5">
                <ImagePlus className="w-4 h-4 text-[#B8860B]" />
                {tr(lang, 'Ad Banner Photo * (Auto-compressed)', 'اشتہار کی بینر تصویر *')}
              </span>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#11131A] text-[#F5D061] text-xs font-bold cursor-pointer hover:opacity-95">
                <Upload className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Upload Image', 'تصویر اپلوڈ کریں')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadBannerFile}
                  className="sr-only"
                />
              </label>
            </div>
            <input
              type="url"
              value={imageUrl.startsWith('data:') ? '' : imageUrl}
              onChange={(e) => {
                setImageUrl(e.target.value);
                setPreviewImgError(false);
              }}
              placeholder={
                imageUrl.startsWith('data:')
                  ? tr(lang, 'Uploaded photo attached cleanly (ready)', 'تصویر کامیابی سے منسلک ہو گئی ہے')
                  : tr(lang, 'Or paste https://... banner image URL', 'یا https://... تصویر کا لنک پیسٹ کریں')
              }
              className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-ds-text focus:outline-none focus:border-[#D4A017]"
            />
          </div>

          {/* CTA Action Row */}
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Action Type *', 'بٹن کی قسم *')}
              </span>
              <select
                value={ctaType}
                onChange={(e) => {
                  const next = e.target.value as SponsoredAdCtaType;
                  setCtaType(next);
                  if (next === 'whatsapp' && !ctaLabel.trim()) setCtaLabel('WhatsApp Offer');
                  if (next === 'phone' && (!ctaLabel.trim() || ctaLabel === 'WhatsApp Offer')) setCtaLabel('Call Now');
                  if (next === 'url' && (!ctaLabel.trim() || ctaLabel === 'WhatsApp Offer')) setCtaLabel('Visit Offer');
                }}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="phone">{tr(lang, 'Phone Call', 'فون کال')}</option>
                <option value="url">{tr(lang, 'Website URL', 'ویب سائٹ لنک')}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Button Label *', 'بٹن کا ٹیکسٹ *')}
              </span>
              <input
                type="text"
                maxLength={36}
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder={tr(lang, 'Book Offer', 'آفر حاصل کریں')}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {ctaType === 'url'
                  ? tr(lang, 'HTTPS Website URL *', 'ویب سائٹ لنک *')
                  : tr(lang, 'WhatsApp / Phone Number *', 'واٹس ایپ / فون نمبر *')}
              </span>
              <input
                type={ctaType === 'url' ? 'url' : 'text'}
                maxLength={240}
                value={ctaValue}
                onChange={(e) => setCtaValue(e.target.value)}
                placeholder={ctaType === 'url' ? 'https://example.com' : '03001234567'}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-sm text-ds-text focus:outline-none focus:border-[#D4A017]"
              />
            </label>
          </div>

          {/* Target City, Placement, Tone, Duration */}
          <div className="grid sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">{tr(lang, 'City *', 'شہر *')}</span>
              <select
                value={targetCity}
                onChange={(e) => setTargetCity(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs font-semibold text-ds-text focus:outline-none focus:border-[#D4A017]"
              >
                {TARGET_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Ad Placement', 'کہاں چلے')}
              </span>
              <select
                value={displayPlacement}
                onChange={(e) => setDisplayPlacement(e.target.value as SponsoredAdDisplayMode)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs font-semibold text-ds-text focus:outline-none focus:border-[#D4A017]"
              >
                <option value="both">{tr(lang, 'Both (Slider + Landing)', 'دونوں (سلائیڈر + لینڈنگ)')}</option>
                <option value="slider">{tr(lang, 'Slider Only (Right → Left)', 'صرف سلائیڈر (دائیں سے بائیں)')}</option>
                <option value="landing">{tr(lang, 'Landing Page Only', 'صرف لینڈنگ پیج')}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">{tr(lang, 'Card Tone', 'کارڈ رنگ')}</span>
              <select
                value={accentTone}
                onChange={(e) => setAccentTone(e.target.value as SponsoredAdAccentTone)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs font-semibold text-ds-text focus:outline-none focus:border-[#D4A017]"
              >
                {(['gold', 'emerald', 'blue', 'obsidian'] as SponsoredAdAccentTone[]).map((tone) => (
                  <option key={tone} value={tone}>
                    {lang === 'ur' ? ACCENT_PREVIEW_STYLE[tone].labelUr : ACCENT_PREVIEW_STYLE[tone].labelEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-bold text-zinc-700">
                {tr(lang, 'Days (1–365)', 'مدت (دن)')}
              </span>
              <input
                type="number"
                min={1}
                max={365}
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value) || 30)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs font-semibold text-ds-text tabular-nums focus:outline-none focus:border-[#D4A017]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={!allRequirementsMet || submittingAd}
            className={`w-full py-3 px-4 rounded-xl font-display text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              allRequirementsMet
                ? 'bg-[#D4A017] hover:bg-[#C29010] text-[#0D0D10] cursor-pointer shadow-sm'
                : 'bg-zinc-200 text-zinc-500 cursor-not-allowed'
            }`}
          >
            {editingAdId ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>
              {submittingAd
                ? tr(lang, 'Publishing Ad...', 'اشتہار پبلش ہو رہا ہے...')
                : editingAdId
                ? tr(lang, 'Update Sponsored Ad', 'اشتہار اپڈیٹ کریں')
                : allRequirementsMet
                ? tr(lang, 'Publish Ad Live on Pro Lite', 'اشتہار پرو لائٹ پر پبلش کریں')
                : tr(
                    lang,
                    `Complete Requirements (${metCount}/${requirementChecks.length}) to Publish`,
                    `پبلش کرنے کے لیے شرائط مکمل کریں (${metCount}/${requirementChecks.length})`
                  )}
            </span>
          </button>
        </form>

        {/* REQUIREMENT GATE CHECKLIST + LIVE CARD PREVIEW */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-ds-text">
                {tr(lang, 'Mandatory Ad Gate Checklist', 'اشتہار کی لازمی شرائط')}
              </h3>
              <span
                className={`text-xs font-extrabold tabular-nums ${
                  allRequirementsMet ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {metCount} / {requirementChecks.length}
              </span>
            </div>
            <div className="space-y-2">
              {requirementChecks.map((item) => (
                <div key={item.id} className="flex items-start gap-2 text-xs">
                  {item.met ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
                  )}
                  <span className={item.met ? 'text-zinc-800 font-semibold' : 'text-zinc-500'}>
                    {lang === 'ur' ? item.labelUr : item.labelEn}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              {tr(lang, 'Live Passenger Pro Lite Preview', 'مسافر پرو لائٹ پری ویو')}
            </div>

            <div className={`rounded-2xl border bg-white p-3 space-y-2.5 ${accentStyle.border}`}>
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold">
                <span className={`uppercase tracking-wider truncate ${accentStyle.badge}`}>
                  {tr(lang, 'Sponsored', 'اسپانسرڈ')} · {companyName.trim() || tr(lang, 'Brand Name', 'کمپنی کا نام')}
                </span>
                <span className="text-zinc-500 shrink-0">{targetCity}</span>
              </div>

              <div className="w-full h-32 rounded-xl overflow-hidden bg-gradient-to-br from-zinc-900 via-zinc-800 to-amber-950/60 flex items-center justify-center">
                {imageUrl && !previewImgError ? (
                  <img
                    src={imageUrl}
                    alt={headline || 'Ad preview'}
                    referrerPolicy="no-referrer"
                    onError={() => setPreviewImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-semibold text-amber-200/80 px-4 text-center">
                    {tr(lang, 'Banner image preview will appear here', 'اشتہار کی بینر تصویر یہاں نظر آئے گی')}
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <div className="font-display text-sm font-extrabold text-ds-text leading-snug">
                  {headline.trim() || tr(lang, 'Your Ad Headline Appears Here', 'آپ کے اشتہار کی سرخی یہاں نظر آئے گی')}
                </div>
                <p className="text-xs text-zinc-600 line-clamp-2 leading-relaxed">
                  {description.trim() ||
                    tr(
                      lang,
                      'Offer description and special passenger discount details appear here.',
                      'مسافروں کے لیے خصوصی آفر اور ڈسکاؤنٹ کی تفصیل یہاں نظر آئے گی۔'
                    )}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] font-semibold text-zinc-500">
                  {ctaType === 'phone' ? tr(lang, 'Phone Call', 'فون کال') : ctaType === 'url' ? 'Website' : 'WhatsApp'}
                </span>
                <span className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 ${accentStyle.cta}`}>
                  {ctaType === 'phone' ? <Phone className="w-3 h-3" /> : <ExternalLink className="w-3 h-3" />}
                  <span>{ctaLabel.trim() || tr(lang, 'View Offer', 'آفر دیکھیں')}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. PUBLISHED & SAVED ADS INVENTORY TABLE */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-ds-text">
              {tr(lang, `Managed Sponsored Ads (${ads.length})`, `محفوظ شدہ اشتہارات (${ads.length})`)}
            </h3>
            <p className="text-xs text-zinc-500">
              {tr(
                lang,
                'Pause, resume, edit placement, or remove campaigns across web and mobile.',
                'یہاں سے آپ کسی بھی اشتہار کو آن/آف، ایڈٹ یا ڈیلیٹ کر سکتے ہیں۔'
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadAds()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-bold text-zinc-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>{tr(lang, 'Refresh', 'ری فریش')}</span>
          </button>
        </div>

        {loadingList && ads.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            {tr(lang, 'Loading campaigns...', 'اشتہارات لوڈ ہو رہے ہیں...')}
          </div>
        ) : ads.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 py-8 px-4 text-center space-y-1.5">
            <Megaphone className="w-6 h-6 text-zinc-400 mx-auto" />
            <p className="text-xs font-bold text-zinc-700">
              {tr(lang, 'No sponsored ads created yet.', 'ابھی کوئی اشتہار نہیں بنایا گیا۔')}
            </p>
            <p className="text-[11px] text-zinc-500">
              {tr(lang, 'Use the Create Ad form above to publish your first partner offer.', 'پہلا اشتہار لگانے کے لیے اوپر والا فارم پُر کریں۔')}
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-3.5">
            {ads.map((ad) => {
              const isBusy = busyAdId === ad.id;
              const isActive = Number(ad.is_active) !== 0;
              const expiresShort = ad.expires_at ? ad.expires_at.slice(0, 10) : '—';
              return (
                <div
                  key={ad.id}
                  className={`rounded-xl border p-3.5 flex gap-3 items-start ${
                    isActive ? 'border-zinc-200 bg-white' : 'border-zinc-200 bg-zinc-50/70 opacity-80'
                  }`}
                >
                  <div className="w-20 h-20 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center">
                    {ad.image_url ? (
                      <img
                        src={ad.image_url}
                        alt={ad.headline}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Megaphone className="w-5 h-5 text-amber-400" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className={isActive ? 'text-emerald-700' : 'text-zinc-500'}>
                        {isActive ? tr(lang, 'LIVE', 'لائیو') : tr(lang, 'PAUSED', 'بند')} · {ad.company_name}
                      </span>
                      <span className="text-zinc-500 shrink-0">{ad.target_city}</span>
                    </div>

                    <div className="font-display text-sm font-bold text-ds-text truncate">
                      {ad.headline}
                    </div>
                    <p className="text-[11.5px] text-zinc-600 line-clamp-1">{ad.description}</p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-zinc-600 tabular-nums pt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3 text-zinc-400" />
                        {Number(ad.views_count || 0).toLocaleString()}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MousePointerClick className="w-3 h-3 text-zinc-400" />
                        {Number(ad.clicks_count || 0).toLocaleString()}
                      </span>
                      <span>
                        {ad.display_placement === 'both'
                          ? tr(lang, 'Slider + Landing', 'دونوں')
                          : ad.display_placement === 'landing'
                          ? tr(lang, 'Landing', 'لینڈنگ')
                          : tr(lang, 'Slider', 'سلائیڈر')}
                      </span>
                      <span>Exp {expiresShort}</span>
                    </div>

                    <div className="flex items-center gap-2 pt-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleAdActive(ad)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-bold text-zinc-700 cursor-pointer disabled:opacity-50"
                      >
                        {isActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        <span>{isActive ? tr(lang, 'Pause', 'روکیں') : tr(lang, 'Resume', 'چلائیں')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startEditingAd(ad)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-bold text-zinc-700 cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{tr(lang, 'Edit', 'ایڈٹ')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteAd(ad)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-[11px] font-bold text-red-700 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{tr(lang, 'Delete', 'حذف')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
