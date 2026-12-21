import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Bell,
  Bluetooth,
  Camera,
  CheckCircle2,
  Contact,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Map as MapIcon,
  MapPin,
  Mic,
  Phone,
  Satellite,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Volume2,
  X,
} from 'lucide-react';
import type { Language } from '../types';
import {
  type AppPermissionKey,
  type NativeExtraPermissionKey,
  type NativePermissionsExtrasSnapshot,
  type PermissionsSnapshot,
  hasPromptedPermissionsBefore,
  isEmbeddedIframe,
  isNativeAndroidApp,
  markPermissionsPrompted,
  openNativeAppSettings,
  openNativeBatterySettings,
  openNativeDisplayOverlaySettings,
  openNativeModifySystemSettings,
  openNativeNotificationSettings,
  queryAllAppPermissions,
  queryNativeExtraPermissions,
  requestAppPermission,
  requestNativeExtraPermission,
  toggleAppPermission,
} from '../utils/permissions';
import {
  getSavedRideBellSound,
  playNotificationBell,
  RIDE_BELL_OPTIONS,
  saveRideBellSound,
  type RideBellSoundId,
} from '../utils/rideBell';

interface PermissionItemMeta {
  key: AppPermissionKey;
  icon: React.FC<{ className?: string }>;
  titleEn: string;
  titleUr: string;
  descEn: string;
  descUr: string;
  activationPointEn: string;
  activationPointUr: string;
}

const PERMISSION_ITEMS: PermissionItemMeta[] = [
  {
    key: 'location',
    icon: MapPin,
    titleEn: 'Location & Live Map (GPS)',
    titleUr: 'لوکیشن اور لائیو میپ (GPS)',
    descEn: 'Live pickup pin, route navigation & continuous driver tracking.',
    descUr: 'لائیو پِک اپ، روٹ نیویگیشن اور ڈرائیور ٹریکنگ کے لیے۔',
    activationPointEn: 'Required for Street Map & Satellite live GPS lock.',
    activationPointUr: 'اسٹریٹ میپ اور سیٹلائٹ لائیو لوکیشن کے لیے ضروری ہے۔',
  },
  {
    key: 'microphone',
    icon: Mic,
    titleEn: 'Microphone (Voice & AI)',
    titleUr: 'مائیکروفون (وائس اور اے آئی)',
    descEn: 'Voice location search, Urdu/English voice notes & AI Assistant.',
    descUr: 'بول کر پتہ تلاش کرنے، وائس میسج اور اے آئی اسسٹنٹ کے لیے۔',
    activationPointEn: 'Active when you tap any microphone or send a voice message.',
    activationPointUr: 'جب آپ مائیک دبائیں یا چیٹ میں وائس میسج بھیجیں۔',
  },
  {
    key: 'notifications',
    icon: Bell,
    titleEn: 'Notifications & Priority Ring',
    titleUr: 'نوٹیفکیشنز اور ترجیحی الرٹ',
    descEn: 'Instant ride calls, counter-offers, app updates & arrival alerts.',
    descUr: 'رائیڈ کال، کرایہ آفرز، ایپ اپڈیٹ اور آمد کے الرٹس۔',
    activationPointEn: 'Active on ride confirmation, updates & online dispatch.',
    activationPointUr: 'رائیڈ کنفرم ہونے، ایپ اپڈیٹ اور ڈسپیچ پر فعال۔',
  },
  {
    key: 'ride_bell',
    icon: Volume2,
    titleEn: 'Ride Bell & Update Chime',
    titleUr: 'رائیڈ بیل اور اپڈیٹ گھنٹی',
    descEn: 'Loud dispatch ringtone & chime when rides or app updates arrive.',
    descUr: 'نئی رائیڈ یا نئی اپڈیٹ آنے پر خودکار گھنٹی کی آواز۔',
    activationPointEn: 'Active by default; customize ringtone anytime below.',
    activationPointUr: 'خودکار فعال؛ نیچے سے اپنی پسند کی گھنٹی منتخب کریں۔',
  },
  {
    key: 'camera',
    icon: Camera,
    titleEn: 'Camera (KYC & Verification)',
    titleUr: 'کیمرہ (دستاویزات اور تصدیق)',
    descEn: 'Capture CNIC, Driving Licence, QR scan & vehicle photos.',
    descUr: 'شناختی کارڈ، لائسنس، کیو آر اسکین اور گاڑی کی تصویر کے لیے۔',
    activationPointEn: 'Requested only when taking photos or scanning Driver QR.',
    activationPointUr: 'صرف تصویر کھینچنے یا ڈرائیور QR اسکین پر کھلتا ہے۔',
  },
  {
    key: 'phone_call',
    icon: Phone,
    titleEn: 'Phone & In-App Call Audio',
    titleUr: 'فون اور ان ایپ کال',
    descEn: 'Instant in-app calling, dialer helpline & emergency SOS.',
    descUr: 'فوری ان ایپ کال، ہیلپ لائن اور ایمرجنسی ایس او ایس کے لیے۔',
    activationPointEn: 'Active when calling passenger, driver, or support.',
    activationPointUr: 'مسافر، ڈرائیور یا ہیلپ لائن کو کال کرنے پر فعال۔',
  },
];

interface NativeExtraMeta {
  key: NativeExtraPermissionKey;
  icon: React.FC<{ className?: string }>;
  titleEn: string;
  titleUr: string;
  hintEn: string;
  hintUr: string;
}

const NATIVE_EXTRA_ITEMS: NativeExtraMeta[] = [
  {
    key: 'background_location',
    icon: MapPin,
    titleEn: 'Location (All the time)',
    titleUr: 'لوکیشن (ہر وقت فعال)',
    hintEn: 'Keeps live driver GPS running smoothly in background.',
    hintUr: 'اسکرین بند ہونے پر بھی لائیو لوکیشن فعال رکھتی ہے۔',
  },
  {
    key: 'physical_activity',
    icon: Activity,
    titleEn: 'Physical Activity',
    titleUr: 'فزیکل ایکٹیویٹی (سفر موشن)',
    hintEn: 'Detects driving speed & reduces GPS battery drain.',
    hintUr: 'ڈرائیونگ حرکت کی شناخت اور بیٹری کی بچت کے لیے۔',
  },
  {
    key: 'nearby_devices',
    icon: Bluetooth,
    titleEn: 'Nearby Devices',
    titleUr: 'قریبی ڈیوائسز (بلوٹوتھ)',
    hintEn: 'Hands-free car Bluetooth & audio headset pairing.',
    hintUr: 'کار بلوٹوتھ اور ہینڈز فری کال آڈیو کے لیے۔',
  },
  {
    key: 'gallery',
    icon: ImageIcon,
    titleEn: 'Photos & Gallery',
    titleUr: 'تصاویر اور گیلری',
    hintEn: 'Upload vehicle, CNIC or payment screenshot cleanly.',
    hintUr: 'شناختی کارڈ یا ادائیگی کا اسکرین شاٹ اپلوڈ کریں۔',
  },
  {
    key: 'contacts',
    icon: Contact,
    titleEn: 'Contacts (SOS / Share)',
    titleUr: 'کانٹیکٹس (ایمرجنسی شیئر)',
    hintEn: 'Optional quick selection of trusted SOS contact.',
    hintUr: 'ایمرجنسی نمبر یا ٹرپ شیئر کرنے کے لیے (اختیاری)۔',
  },
  {
    key: 'display_overlay',
    icon: Layers,
    titleEn: 'Display Over Other Apps',
    titleUr: 'دوسری ایپس کے اوپر دکھائیں',
    hintEn: 'Shows incoming ride popups even while using Maps/WhatsApp.',
    hintUr: 'واٹس ایپ یا میپ کھلا ہونے پر بھی نئی رائیڈ کارڈ اوپر دکھائے۔',
  },
  {
    key: 'modify_system',
    icon: Settings,
    titleEn: 'Modify System Settings',
    titleUr: 'سسٹم سیٹنگز کی اجازت',
    hintEn: 'Ensures crisp notification chime & screen wake for calls.',
    hintUr: 'رائیڈ کال اور گھنٹی کی آواز صاف بجنے کے لیے۔',
  },
  {
    key: 'battery_unrestricted',
    icon: BatteryCharging,
    titleEn: 'Unrestricted Battery',
    titleUr: 'بیٹری پابندی ہٹائیں',
    hintEn: 'Prevents phone from pausing instant ride notifications.',
    hintUr: 'تاکہ موبائل پسِ پردہ ایپ کی گھنٹی بند نہ کرے۔',
  },
];

export const AppPermissionsModal: React.FC<{ lang: Language; activeRoute: string }> = ({
  lang,
  activeRoute,
}) => {
  const role: 'passenger' | 'partner' = activeRoute.startsWith('/partner') ? 'partner' : 'passenger';
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<PermissionsSnapshot>({
    location: 'prompt',
    notifications: 'prompt',
    ride_bell: 'granted',
    camera: 'prompt',
    microphone: 'prompt',
    phone_call: 'prompt',
  });
  const [bellTone, setBellTone] = useState<RideBellSoundId>(() => getSavedRideBellSound(role));
  const [nativeExtras, setNativeExtras] = useState<NativePermissionsExtrasSnapshot>({
    background_location: 'prompt',
    gallery: 'prompt',
    nearby_devices: 'prompt',
    contacts: 'prompt',
    physical_activity: 'prompt',
    display_overlay: 'prompt',
    modify_system: 'prompt',
    battery_unrestricted: 'prompt',
  });
  const [busyKey, setBusyKey] = useState<AppPermissionKey | NativeExtraPermissionKey | 'all' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mapStyleMode, setMapStyleMode] = useState<'street' | 'satellite'>(() => {
    try {
      return localStorage.getItem('pr_map_display_mode') === 'satellite' ? 'satellite' : 'street';
    } catch {
      return 'street';
    }
  });

  const isAndroidApk = isNativeAndroidApp();

  const handleSelectMapStyle = (next: 'street' | 'satellite') => {
    setMapStyleMode(next);
    try {
      localStorage.setItem('pr_map_display_mode', next);
      window.dispatchEvent(new CustomEvent('pr-map-style-changed', { detail: next }));
    } catch {
      // ignore storage errors
    }
  };

  const refresh = useCallback(async () => {
    const [next, extras] = await Promise.all([
      queryAllAppPermissions(role),
      queryNativeExtraPermissions(),
    ]);
    setSnapshot(next);
    setNativeExtras(extras);
    setBellTone(getSavedRideBellSound(role));
    return next;
  }, [role]);

  // Open via settings menu OR automatically once on first open of Passenger/Partner app if GPS / Notifications / Mic need activation
  useEffect(() => {
    const onOpenModal = () => {
      void refresh();
      setNotice(null);
      setOpen(true);
    };
    const onBellUpdated = () => {
      setBellTone(getSavedRideBellSound(role));
      void refresh();
    };
    window.addEventListener('open-prorider-permissions', onOpenModal);
    window.addEventListener('pr:bell-updated', onBellUpdated);

    // If launched via Android "Additional settings in the app" or ?permissions=1 shortcut, open immediately
    try {
      const w = window as unknown as { __PR_OPEN_PERMISSIONS__?: boolean };
      const params = new URLSearchParams(window.location.search);
      const wantsPermissions =
        Boolean(w.__PR_OPEN_PERMISSIONS__) ||
        params.get('permissions') === '1' ||
        params.get('openPermissions') === '1' ||
        window.location.hash === '#permissions';
      if (wantsPermissions) {
        w.__PR_OPEN_PERMISSIONS__ = false;
        void refresh();
        setNotice(null);
        setOpen(true);
      }
    } catch {
      // ignore URL parsing errors
    }

    let autoTimer = 0;
    const isRidePortal =
      activeRoute.startsWith('/passenger') || activeRoute.startsWith('/partner');
    if (isRidePortal && !isEmbeddedIframe() && !hasPromptedPermissionsBefore()) {
      autoTimer = window.setTimeout(() => {
        void refresh().then((snap) => {
          if (
            snap.location !== 'granted' ||
            snap.notifications !== 'granted' ||
            snap.microphone !== 'granted'
          ) {
            setOpen(true);
          } else {
            markPermissionsPrompted();
          }
        });
      }, 750);
    }

    return () => {
      if (autoTimer) window.clearTimeout(autoTimer);
      window.removeEventListener('open-prorider-permissions', onOpenModal);
      window.removeEventListener('pr:bell-updated', onBellUpdated);
    };
  }, [refresh, role, activeRoute]);

  const inIframe = isEmbeddedIframe();

  const handleToggleOne = async (key: AppPermissionKey) => {
    const currentlyOn = snapshot[key] === 'granted';
    setBusyKey(key);
    setNotice(null);
    const nextState = await toggleAppPermission(key, !currentlyOn, role);
    setSnapshot((prev) => ({ ...prev, [key]: nextState }));
    setBellTone(getSavedRideBellSound(role));
    if (!currentlyOn && (nextState === 'denied' || nextState === 'unsupported')) {
      setNotice(
        isAndroidApk
          ? lang === 'ur'
            ? 'اینڈرائیڈ سسٹم میں یہ پرمیشن بند ہے — نیچے "Android App Settings" کھول کر Allow کریں۔'
            : 'This permission is blocked in Android Settings — tap "Android App Settings" below to allow it.'
          : inIframe
          ? lang === 'ur'
            ? 'پریویو فریم میں براؤزر یہ پرمیشن روکتا ہے — ایپ کو نئے ٹیب میں کھول کر تمام پرمیشنز آن کریں۔'
            : 'Preview frame restricts this popup. Open the app in a full browser tab to grant live device access.'
          : lang === 'ur'
          ? 'براؤزر نے یہ پرمیشن بلاک کر رکھی ہے۔ براؤزر ایڈریس بار کے Lock آئیکن سے Allow کریں۔'
          : 'This permission is blocked in browser settings. Allow it from the browser site settings icon.'
      );
    }
    setBusyKey(null);
  };

  const handleRequestNativeExtra = async (extraKey: NativeExtraPermissionKey) => {
    setBusyKey(extraKey);
    if (isAndroidApk) {
      if (extraKey === 'display_overlay') {
        await openNativeDisplayOverlaySettings();
      } else if (extraKey === 'modify_system') {
        await openNativeModifySystemSettings();
      } else if (extraKey === 'battery_unrestricted') {
        await openNativeBatterySettings();
      } else {
        const nextState = await requestNativeExtraPermission(extraKey);
        setNativeExtras((prev) => ({ ...prev, [extraKey]: nextState }));
      }
      const latest = await queryNativeExtraPermissions();
      setNativeExtras(latest);
    }
    setBusyKey(null);
  };

  const handleSelectTone = (toneId: RideBellSoundId) => {
    setBellTone(toneId);
    saveRideBellSound(toneId, role);
    window.dispatchEvent(new CustomEvent('pr:bell-updated', { detail: { role, sound: toneId } }));
    if (toneId !== 'muted') {
      void toggleAppPermission('ride_bell', true, role).then((st) => {
        setSnapshot((prev) => ({ ...prev, ride_bell: st }));
      });
      playNotificationBell(toneId, 3);
    } else {
      setSnapshot((prev) => ({ ...prev, ride_bell: 'prompt' }));
    }
  };

  const handleAllowAll = async () => {
    setBusyKey('all');
    setNotice(null);
    // Priority order: 1) Map GPS Location, 2) Microphone, 3) Notifications, 4) Ride Bell, 5) Camera, 6) Phone Call
    const order: AppPermissionKey[] = [
      'location',
      'microphone',
      'notifications',
      'ride_bell',
      'camera',
      'phone_call',
    ];
    const updated: PermissionsSnapshot = { ...snapshot };
    for (const key of order) {
      if (updated[key] !== 'granted') {
        updated[key] = await requestAppPermission(key, role);
        setSnapshot({ ...updated });
      }
    }
    if (isAndroidApk) {
      const nativeOrder: NativeExtraPermissionKey[] = [
        'physical_activity',
        'nearby_devices',
        'gallery',
      ];
      for (const nk of nativeOrder) {
        if (nativeExtras[nk] !== 'granted') {
          const st = await requestNativeExtraPermission(nk);
          setNativeExtras((prev) => ({ ...prev, [nk]: st }));
        }
      }
    }
    setBellTone(getSavedRideBellSound(role));
    const deniedAny = Object.values(updated).some((v) => v === 'denied');
    if (deniedAny) {
      setNotice(
        inIframe
          ? lang === 'ur'
            ? 'پریویو فریم میں کیمرہ، مائیک اور GPS محدود ہوتے ہیں۔ مکمل فیچرز کے لیے "نئے ٹیب میں کھولیں" دبائیں۔'
            : 'Preview frame restricts live GPS/Mic/Camera popups. Open in a full browser tab for native prompts.'
          : lang === 'ur'
          ? 'کچھ پرمیشنز براؤزر میں بند ہیں — آپ انہیں براؤزر سیٹنگ (Lock آئیکن) یا نیچے سے آن کر سکتے ہیں۔'
          : 'Some permissions were blocked by the browser — you can allow them in browser site settings.'
      );
    }
    markPermissionsPrompted();
    setBusyKey(null);
  };

  const handleClose = () => {
    markPermissionsPrompted();
    setOpen(false);
  };

  if (!open) return null;

  const totalCount = PERMISSION_ITEMS.length;
  const grantedCount = PERMISSION_ITEMS.filter((it) => snapshot[it.key] === 'granted').length;

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[9995] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl bg-white border border-zinc-200 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="bg-ds-obsidian text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-ds-gold/20 border border-ds-gold/50 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-ds-gold" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold leading-tight">
                  {lang === 'ur' ? 'میپ، مائیک اور تمام ایپ پرمیشنز' : 'Maps, Mic & All App Permissions'}
                </h2>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-ds-2xs font-semibold">
                  <Smartphone className="w-3 h-3" /> {isAndroidApk ? 'Native APK' : 'Full Suite'}
                </span>
              </div>
              <p className="text-ds-micro text-zinc-400">
                {lang === 'ur'
                  ? `${grantedCount}/${totalCount} بنیادی پرمیشنز فعال — تیز اور مکمل کنٹرول`
                  : `${grantedCount}/${totalCount} core active — fast unified setup`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close permissions dialog"
            className="p-2 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Bar */}
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-ds-micro text-zinc-700 flex items-center gap-2 shrink-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="leading-snug">
            {lang === 'ur'
              ? 'پہلے میپ + لوکیشن، مائیک، اور نوٹیفیکیشنز آن کریں — دونوں نقشے (اسٹریٹ اور سیٹلائٹ) ہر میپ اسکرین کے اوپر بھی موجود ہیں۔'
              : 'Activate Map + GPS Location, Mic & Alerts first — both Street & Satellite maps are also switchable directly on every map screen.'}
          </span>
        </div>

        {/* Permissions List */}
        <div className="p-4 sm:p-5 space-y-2.5 overflow-y-auto">
          {/* Dual Map Style Preference Selector */}
          <div className="rounded-2xl border border-ds-gold/50 bg-amber-50/75 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-ds-text">
                {lang === 'ur' ? '1. دو نقشے (اسٹریٹ یا سیٹلائٹ میپ)' : '1. Dual Map Mode (Street or Satellite)'}
              </div>
              <div className="text-ds-micro text-zinc-600">
                {lang === 'ur'
                  ? 'اسٹریٹ میپ یا سیٹلائٹ ہائبرڈ کسی بھی وقت میپ کے اوپر سے بھی بدلیں'
                  : 'Switch live between Street Map & Satellite Hybrid right on any map'}
              </div>
            </div>
            <div className="inline-flex rounded-xl bg-white border border-zinc-200 p-1 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectMapStyle('street')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mapStyleMode === 'street'
                    ? 'bg-ds-obsidian text-ds-gold-bright shadow-xs'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                {lang === 'ur' ? 'اسٹریٹ میپ' : 'Street Map'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectMapStyle('satellite')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mapStyleMode === 'satellite'
                    ? 'bg-ds-obsidian text-ds-gold-bright shadow-xs'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Satellite className="w-3.5 h-3.5" />
                {lang === 'ur' ? 'سیٹلائٹ' : 'Satellite'}
              </button>
            </div>
          </div>

          {notice && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2.5 text-xs font-medium text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
              {inIframe && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ds-obsidian text-ds-gold-bright text-ds-micro font-bold hover:bg-zinc-800"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {lang === 'ur' ? 'نئے ٹیب میں ایپ کھولیں' : 'Open App in New Tab'}
                </a>
              )}
            </div>
          )}

          {PERMISSION_ITEMS.map((item) => {
            const Icon = item.icon;
            const state = snapshot[item.key];
            const isOn = state === 'granted';
            const isDenied = state === 'denied';
            const isBusy = busyKey === item.key;

            return (
              <div
                key={item.key}
                className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isOn
                          ? 'bg-emerald-100 text-emerald-700'
                          : isDenied
                          ? 'bg-red-100 text-red-700'
                          : 'bg-white border border-zinc-200 text-ds-text'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ds-text flex items-center gap-1.5">
                        <span>{lang === 'ur' ? item.titleUr : item.titleEn}</span>
                        {isDenied && (
                          <span className="text-ds-2xs font-semibold text-red-600">
                            ({lang === 'ur' ? 'بلاک' : 'Blocked'})
                          </span>
                        )}
                      </div>
                      <p className="text-ds-micro text-zinc-600 leading-snug mt-0.5">
                        {lang === 'ur' ? item.descUr : item.descEn}
                      </p>
                      <p className="text-ds-2xs text-amber-700/90 font-medium mt-0.5">
                        • {lang === 'ur' ? item.activationPointUr : item.activationPointEn}
                      </p>
                    </div>
                  </div>

                  {/* Clean ON / OFF Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    disabled={busyKey !== null}
                    onClick={() => void handleToggleOne(item.key)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-1.5 py-1 rounded-full border transition-all disabled:opacity-60 ${
                      isOn
                        ? 'bg-emerald-600 border-emerald-600 text-white flex-row-reverse'
                        : 'bg-zinc-200 border-zinc-300 text-zinc-700 flex-row'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs shrink-0" />
                    <span className="text-ds-2xs font-extrabold uppercase tracking-wide tabular-nums min-w-[1.5rem] text-center">
                      {isBusy ? '...' : isOn ? (lang === 'ur' ? 'آن' : 'ON') : (lang === 'ur' ? 'آف' : 'OFF')}
                    </span>
                  </button>
                </div>

                {/* Inline Tone Picker when Ride Bell is ON */}
                {item.key === 'ride_bell' && isOn && (
                  <div className="pt-2 border-t border-zinc-200/80 flex flex-wrap items-center gap-1.5">
                    {RIDE_BELL_OPTIONS.filter((o) => o.id !== 'muted').map((opt) => {
                      const active = bellTone === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectTone(opt.id)}
                          className={`px-2.5 py-1 rounded-lg text-ds-2xs font-bold border transition-colors ${
                            active
                              ? 'bg-ds-gold-bright border-ds-gold-deep text-ds-text'
                              : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                          }`}
                        >
                          {lang === 'ur' ? opt.labelUr : opt.labelEn}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => playNotificationBell(bellTone === 'muted' ? 'soft_gold' : bellTone, 3)}
                      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ds-obsidian text-ds-gold-bright text-ds-2xs font-bold"
                    >
                      <Volume2 className="w-3 h-3" />
                      {lang === 'ur' ? 'ٹیسٹ' : 'Test'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Full Android System & Special Permissions Matrix */}
          <div className="rounded-2xl border border-ds-gold/40 bg-amber-50/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ds-text">
                {lang === 'ur'
                  ? 'اینڈرائیڈ سسٹم اور اسپیشل پرمیشنز (مکمل لسٹ)'
                  : 'Android System & Special Permissions'}
              </span>
              <span className="text-ds-2xs font-semibold text-amber-800">
                {isAndroidApk ? 'Native APK Ready' : 'APK + Web'}
              </span>
            </div>

            {!isAndroidApk && (
              <p className="text-ds-2xs text-zinc-600 leading-snug">
                {lang === 'ur'
                  ? 'ویب / PWA ورژن میں موبائل سیٹنگز صرف Location اور Notifications دکھاتی ہے جبکہ مائیک اور کیمرہ اوپر سے فوراً آن ہوتے ہیں۔ باقی تمام سسٹم پرمیشنز (Overlay، Modify System، Physical Activity، Bluetooth) پلے اسٹور / APK ایپ میں خودکار فعال ہوتی ہیں۔'
                  : 'In Chrome WebAPK, Android App Settings lists Location & Notifications while Mic/Camera activate directly above. Overlay, Modify System, Nearby Devices & Physical Activity run inside the native Android APK.'}
              </p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-2 gap-1.5">
              {NATIVE_EXTRA_ITEMS.map((extra) => {
                const ExtraIcon = extra.icon;
                const state = nativeExtras[extra.key];
                const isGranted = state === 'granted';
                const isBusyExtra = busyKey === extra.key;
                return (
                  <button
                    key={extra.key}
                    type="button"
                    disabled={!isAndroidApk || busyKey !== null}
                    onClick={() => void handleRequestNativeExtra(extra.key)}
                    title={lang === 'ur' ? extra.hintUr : extra.hintEn}
                    className={`p-2 rounded-xl border text-left transition-colors flex items-start gap-2 ${
                      isGranted
                        ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                        : isAndroidApk
                        ? 'bg-white border-zinc-200 text-ds-text hover:bg-zinc-100 cursor-pointer'
                        : 'bg-white/75 border-zinc-200/80 text-zinc-600'
                    }`}
                  >
                    <ExtraIcon className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isGranted ? 'text-emerald-700' : 'text-amber-700'}`} />
                    <div className="min-w-0 flex-1">
                      <div className="text-ds-micro font-bold leading-tight truncate">
                        {isBusyExtra ? '...' : lang === 'ur' ? extra.titleUr : extra.titleEn}
                      </div>
                      <div className="text-[10px] opacity-80 leading-tight mt-0.5 line-clamp-2">
                        {lang === 'ur' ? extra.hintUr : extra.hintEn}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {isAndroidApk && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void openNativeAppSettings()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-obsidian text-white text-ds-micro font-semibold hover:bg-zinc-800"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-ds-gold-bright" />
                  {lang === 'ur' ? 'اینڈرائیڈ App Permissions کھولیں' : 'Open Android App Settings'}
                </button>
                <button
                  type="button"
                  onClick={() => void openNativeNotificationSettings()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 bg-white text-ds-text text-ds-micro font-semibold hover:bg-zinc-100"
                >
                  <Bell className="w-3.5 h-3.5 text-ds-gold" />
                  {lang === 'ur' ? 'نوٹیفیکیشن کیٹیگریز' : 'Notification Categories'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50 flex flex-col sm:flex-row gap-2 shrink-0">
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={handleAllowAll}
            className="flex-1 py-3 px-4 rounded-2xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-ds-gold-soft disabled:opacity-60"
          >
            {busyKey === 'all'
              ? lang === 'ur'
                ? 'پرمیشنز آن کی جا رہی ہیں...'
                : 'Activating...'
              : lang === 'ur'
              ? 'میپ، مائیک اور تمام پرمیشنز آن کریں'
              : 'Allow GPS, Mic & All Permissions'}
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="py-3 px-4 rounded-2xl border border-zinc-300 bg-white text-ds-text text-xs font-semibold hover:bg-zinc-100"
          >
            {lang === 'ur' ? 'مکمل' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};
