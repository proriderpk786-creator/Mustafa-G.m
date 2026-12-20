import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Mic,
  Phone,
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
    titleEn: 'Location (GPS)',
    titleUr: 'لوکیشن (GPS)',
    descEn: 'Live pickup pin, navigation & real-time trip tracking.',
    descUr: 'لائیو پِک اپ، روٹ نیویگیشن اور ٹرپ ٹریکنگ کے لیے۔',
    activationPointEn: 'Requested when you tap "Use Current Location" or Go Online.',
    activationPointUr: 'جب آپ "موجودہ لوکیشن" دبائیں یا آن لائن ہوں۔',
  },
  {
    key: 'notifications',
    icon: Bell,
    titleEn: 'Notifications (Android 13+)',
    titleUr: 'نوٹیفکیشنز (Android 13+)',
    descEn: 'Ride confirmation, counter-offers & driver arrival alerts.',
    descUr: 'رائیڈ کی تصدیق، کرایہ آفر اور ڈرائیور آمد الرٹس۔',
    activationPointEn: 'Requested when you confirm a ride or driver goes online.',
    activationPointUr: 'جب آپ سفر کنفرم کریں یا ڈرائیور آن لائن ہو۔',
  },
  {
    key: 'ride_bell',
    icon: Volume2,
    titleEn: 'Ride Bell & Chime',
    titleUr: 'رائیڈ بیل اور گھنٹی',
    descEn: 'Sound chime & ringtone when rides update or confirm.',
    descUr: 'بُکنگ کنفرم یا اپڈیٹ ہونے پر بیل اور گھنٹی کی آواز۔',
    activationPointEn: 'Active in-app by default; customized anytime here.',
    activationPointUr: 'ایپ میں خودکار فعال؛ کسی بھی وقت تبدیل کریں۔',
  },
  {
    key: 'camera',
    icon: Camera,
    titleEn: 'Camera',
    titleUr: 'کیمرہ',
    descEn: 'Capture CNIC, Driving Licence & Vehicle inspection photos.',
    descUr: 'شناختی کارڈ، لائسنس اور گاڑی کی تصویر کے لیے۔',
    activationPointEn: 'Requested only when you tap "Take Photo with Camera".',
    activationPointUr: 'صرف اس وقت جب آپ "کیمرہ سے تصویر لیں" دبائیں۔',
  },
  {
    key: 'microphone',
    icon: Mic,
    titleEn: 'Microphone (Voice)',
    titleUr: 'مائیکروفون (وائس)',
    descEn: 'Voice location search & hands-free Gemini Copilot.',
    descUr: 'بول کر پتہ تلاش کرنے اور وائس کمانڈز کے لیے۔',
    activationPointEn: 'Requested only when you tap the microphone button.',
    activationPointUr: 'صرف اس وقت جب آپ مائیکروفون کا بٹن دبائیں۔',
  },
  {
    key: 'phone_call',
    icon: Phone,
    titleEn: 'Phone & Direct Call',
    titleUr: 'فون اور ڈائریکٹ کال',
    descEn: 'One-tap direct call to driver, passenger & emergency SOS.',
    descUr: 'ڈرائیور، مسافر اور سپورٹ کو فوری کال کرنے کے لیے۔',
    activationPointEn: 'Launches phone dialer only when you tap Admin Helpline or Emergency SOS.',
    activationPointUr: 'کال ڈرائیور یا ایس او ایس دبانے پر ڈائلر کھلتا ہے۔',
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

  // Open via settings menu OR automatically once on first open of Passenger/Partner app if core permissions are not yet granted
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

    let autoTimer = 0;
    const isRidePortal =
      activeRoute.startsWith('/passenger') || activeRoute.startsWith('/partner');
    if (isRidePortal && !isEmbeddedIframe() && !hasPromptedPermissionsBefore()) {
      autoTimer = window.setTimeout(() => {
        void refresh().then((snap) => {
          if (snap.location !== 'granted' || snap.notifications !== 'granted') {
            setOpen(true);
          } else {
            markPermissionsPrompted();
          }
        });
      }, 1100);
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
            ? 'پریویو فریم میں براؤزر یہ پرمیشن روکتا ہے — آپ ایپ کو نئے ٹیب میں کھول کر تمام پرمیشنز آن کر سکتے ہیں، یا نقشے پر پن اور گیلری اپ لوڈ یہیں استعمال کریں۔'
            : 'Preview frame restricts this popup. Open the app in a full browser tab to grant live device access, or use map pin & file upload directly here.'
          : lang === 'ur'
          ? 'براؤزر نے یہ پرمیشن بلاک کر رکھی ہے۔ براؤزر ایڈریس بار کے Lock آئیکن سے Allow کریں۔'
          : 'This permission is blocked in browser settings. Allow it from the browser site settings icon.'
      );
    }
    setBusyKey(null);
  };

  const handleRequestNativeExtra = async (extraKey: NativeExtraPermissionKey) => {
    setBusyKey(extraKey);
    const nextState = await requestNativeExtraPermission(extraKey);
    setNativeExtras((prev) => ({ ...prev, [extraKey]: nextState }));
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
    const order: AppPermissionKey[] = ['location', 'notifications', 'ride_bell', 'phone_call', 'microphone', 'camera'];
    const updated: PermissionsSnapshot = { ...snapshot };
    for (const key of order) {
      if (updated[key] !== 'granted') {
        updated[key] = await requestAppPermission(key, role);
        setSnapshot({ ...updated });
      }
    }
    setBellTone(getSavedRideBellSound(role));
    const deniedAny = Object.values(updated).some((v) => v === 'denied');
    if (deniedAny) {
      setNotice(
        inIframe
          ? lang === 'ur'
            ? 'پریویو فریم میں کیمرہ اور GPS محدود ہوتے ہیں۔ مکمل فیچرز کے لیے نیچے "نئے ٹیب میں کھولیں" دبائیں، یا نقشے پر پن اور گیلری سے کام جاری رکھیں۔'
            : 'Preview frame restricts live GPS/Camera popups. Open in a full browser tab for native prompts, or continue using manual map pin & file uploads here.'
          : lang === 'ur'
          ? 'کچھ پرمیشنز براؤزر میں بند ہیں — آپ انہیں نیچے الگ سے یا براؤزر سیٹنگ سے آن کر سکتے ہیں۔'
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
                  {lang === 'ur' ? 'ایپ پرمیشنز اور پرائیویسی' : 'App Permissions & Privacy'}
                </h2>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-ds-2xs font-semibold">
                  <Smartphone className="w-3 h-3" /> Android Standard
                </span>
              </div>
              <p className="text-ds-micro text-zinc-400">
                {lang === 'ur'
                  ? `${grantedCount}/${totalCount} فعال — آن یا آف کنٹرول کریں`
                  : `${grantedCount}/${totalCount} active — full control at feature activation`}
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

        {/* Industry Standard Policy Callout */}
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-ds-micro text-zinc-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="leading-snug">
            {lang === 'ur'
              ? 'پرو رائیڈر بین الاقوامی رائیڈ ہیلنگ معیار کے مطابق پرمیشنز صرف اس وقت مانگتا ہے جب آپ متعلقہ فیچر استعمال کریں۔'
              : 'Pro Rider follows Google Play & ride-hailing industry standards: permissions are requested only when you activate a feature.'}
          </span>
        </div>

        {/* Permissions List */}
        <div className="p-4 sm:p-5 space-y-2.5 overflow-y-auto">
          {/* Map Style Preference Selector */}
          <div className="rounded-2xl border border-ds-gold/40 bg-amber-50/60 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-ds-text">
                {lang === 'ur' ? 'اپنی مرضی کا میپ منتخب کریں' : 'Choose Your Preferred Map View'}
              </div>
              <div className="text-ds-micro text-zinc-600">
                {lang === 'ur'
                  ? 'اسٹریٹ میپ یا سیٹلائٹ میپ کسی بھی وقت بدلیں'
                  : 'Switch between Street Map or Satellite Map anytime'}
              </div>
            </div>
            <div className="inline-flex rounded-xl bg-white border border-zinc-200 p-1 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectMapStyle('street')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mapStyleMode === 'street'
                    ? 'bg-ds-obsidian text-ds-gold-bright'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                {lang === 'ur' ? 'اسٹریٹ میپ' : 'Street Map'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectMapStyle('satellite')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mapStyleMode === 'satellite'
                    ? 'bg-ds-obsidian text-ds-gold-bright'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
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

          {isAndroidApk && (
            <div className="rounded-2xl border border-ds-gold/40 bg-amber-50/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ds-text">
                  {lang === 'ur' ? 'اینڈرائیڈ سسٹم پرمیشنز اور کیٹیگریز' : 'Android System Permissions & Categories'}
                </span>
                <span className="text-ds-2xs font-semibold text-amber-800">APK Native</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleRequestNativeExtra('background_location')}
                  className={`px-2.5 py-2 rounded-xl border text-ds-micro font-semibold text-left transition-colors ${
                    nativeExtras.background_location === 'granted'
                      ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-white border-zinc-200 text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  {lang === 'ur' ? 'لوکیشن (All the time)' : 'Location (All the time)'}
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleRequestNativeExtra('gallery')}
                  className={`px-2.5 py-2 rounded-xl border text-ds-micro font-semibold text-left transition-colors ${
                    nativeExtras.gallery === 'granted'
                      ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-white border-zinc-200 text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  {lang === 'ur' ? 'گیلری / تصاویر' : 'Photos & Gallery'}
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void handleRequestNativeExtra('nearby_devices')}
                  className={`px-2.5 py-2 rounded-xl border text-ds-micro font-semibold text-left transition-colors ${
                    nativeExtras.nearby_devices === 'granted'
                      ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-white border-zinc-200 text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  {lang === 'ur' ? 'قریبی ڈیوائسز (Bluetooth)' : 'Nearby Devices'}
                </button>
              </div>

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
            </div>
          )}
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
                ? 'آن کیا جا رہا ہے...'
                : 'Activating...'
              : lang === 'ur'
              ? 'تمام پرمیشنز آن کریں'
              : 'Turn All Permissions ON'}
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
