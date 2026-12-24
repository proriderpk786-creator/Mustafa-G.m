import { Capacitor, registerPlugin } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { getSavedRideBellSound, playNotificationBell, saveRideBellSound, type RideBellSoundId } from './rideBell';

export type AppPermissionKey =
  | 'location'
  | 'notifications'
  | 'ride_bell'
  | 'camera'
  | 'microphone'
  | 'phone_call';

export type NativeExtraPermissionKey =
  | 'background_location'
  | 'gallery'
  | 'nearby_devices'
  | 'contacts'
  | 'physical_activity'
  | 'display_overlay'
  | 'modify_system'
  | 'battery_unrestricted';

export type PermissionGrantState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export type PermissionsSnapshot = Record<AppPermissionKey, PermissionGrantState>;

export interface NativePermissionsExtrasSnapshot {
  background_location: PermissionGrantState;
  gallery: PermissionGrantState;
  nearby_devices: PermissionGrantState;
  contacts: PermissionGrantState;
  physical_activity: PermissionGrantState;
  display_overlay: PermissionGrantState;
  modify_system: PermissionGrantState;
  battery_unrestricted: PermissionGrantState;
}

interface ProRiderPermissionsNativePlugin {
  getPermissionStatuses(): Promise<Record<string, PermissionGrantState>>;
  requestPermissionKey(options: {
    key: string;
  }): Promise<{ state: PermissionGrantState; statuses?: Record<string, PermissionGrantState> }>;
  openAppSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  openDisplayOverlaySettings(): Promise<{ state?: PermissionGrantState; statuses?: Record<string, PermissionGrantState> }>;
  openModifySystemSettings(): Promise<{ state?: PermissionGrantState; statuses?: Record<string, PermissionGrantState> }>;
  openBatteryOptimizationSettings(): Promise<{ state?: PermissionGrantState; statuses?: Record<string, PermissionGrantState> }>;
}

const ProRiderPermissions = registerPlugin<ProRiderPermissionsNativePlugin>('ProRiderPermissions');

const CALL_PERMISSION_STORAGE_KEY = 'pr_perm_phone_call_ready';
const INAPP_NOTIF_STORAGE_KEY = 'pr_perm_inapp_notif_ready';
const CAMERA_GRANTED_HINT_KEY = 'pr_perm_camera_ready';
const MIC_GRANTED_HINT_KEY = 'pr_perm_mic_ready';
const PERMS_PROMPTED_STORAGE_KEY = 'pr_permissions_prompted_v2';
const USER_DISABLED_PREFIX = 'pr_perm_user_disabled_';
const LAST_ACTIVE_BELL_PREFIX = 'pr_last_active_bell_';

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function openNativeAppSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await ProRiderPermissions.openAppSettings();
  } catch {
    // ignore if unavailable
  }
}

export async function openNativeNotificationSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await ProRiderPermissions.openNotificationSettings();
  } catch {
    // ignore if unavailable
  }
}

export async function openNativeDisplayOverlaySettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await ProRiderPermissions.openDisplayOverlaySettings();
  } catch {
    // ignore if unavailable
  }
}

export async function openNativeModifySystemSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await ProRiderPermissions.openModifySystemSettings();
  } catch {
    // ignore if unavailable
  }
}

export async function openNativeBatterySettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await ProRiderPermissions.openBatteryOptimizationSettings();
  } catch {
    // ignore if unavailable
  }
}

export async function queryNativeExtraPermissions(): Promise<NativePermissionsExtrasSnapshot> {
  if (!isNativeAndroidApp()) {
    return {
      background_location: 'unsupported',
      gallery: 'unsupported',
      nearby_devices: 'unsupported',
      contacts: 'unsupported',
      physical_activity: 'unsupported',
      display_overlay: 'unsupported',
      modify_system: 'unsupported',
      battery_unrestricted: 'unsupported',
    };
  }
  try {
    const statuses = await ProRiderPermissions.getPermissionStatuses();
    return {
      background_location: statuses.background_location || 'prompt',
      gallery: statuses.gallery || 'prompt',
      nearby_devices: statuses.nearby_devices || 'prompt',
      contacts: statuses.contacts || 'prompt',
      physical_activity: statuses.physical_activity || 'prompt',
      display_overlay: statuses.display_overlay || 'prompt',
      modify_system: statuses.modify_system || 'prompt',
      battery_unrestricted: statuses.battery_unrestricted || 'prompt',
    };
  } catch {
    return {
      background_location: 'prompt',
      gallery: 'prompt',
      nearby_devices: 'prompt',
      contacts: 'prompt',
      physical_activity: 'prompt',
      display_overlay: 'prompt',
      modify_system: 'prompt',
      battery_unrestricted: 'prompt',
    };
  }
}

export async function requestNativeExtraPermission(
  key: NativeExtraPermissionKey
): Promise<PermissionGrantState> {
  if (!isNativeAndroidApp()) return 'unsupported';
  try {
    const res = await ProRiderPermissions.requestPermissionKey({ key });
    return res?.state || 'prompt';
  } catch {
    return 'prompt';
  }
}

function mapCapacitorPermState(raw?: string): PermissionGrantState {
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'denied';
  return 'prompt';
}

export function isEmbeddedIframe(): boolean {
  if (isNativeAndroidApp()) return false;
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function hasPromptedPermissionsBefore(): boolean {
  try {
    return localStorage.getItem(PERMS_PROMPTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPermissionsPrompted(): void {
  try {
    localStorage.setItem(PERMS_PROMPTED_STORAGE_KEY, '1');
  } catch {
    // ignore
  }
}

export function isPermissionUserDisabled(key: AppPermissionKey): boolean {
  try {
    return localStorage.getItem(`${USER_DISABLED_PREFIX}${key}`) === '1';
  } catch {
    return false;
  }
}

export function setPermissionUserDisabled(key: AppPermissionKey, disabled: boolean): void {
  try {
    if (disabled) {
      localStorage.setItem(`${USER_DISABLED_PREFIX}${key}`, '1');
    } else {
      localStorage.removeItem(`${USER_DISABLED_PREFIX}${key}`);
    }
  } catch {
    // ignore
  }
}

export function getCallPermissionReady(): PermissionGrantState {
  if (isPermissionUserDisabled('phone_call')) return 'prompt';
  try {
    return localStorage.getItem(CALL_PERMISSION_STORAGE_KEY) === '1' ? 'granted' : 'prompt';
  } catch {
    return 'prompt';
  }
}

export function isInAppNotificationsEnabled(): boolean {
  if (isPermissionUserDisabled('notifications')) return false;
  try {
    return localStorage.getItem(INAPP_NOTIF_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableInAppNotifications(): void {
  setPermissionUserDisabled('notifications', false);
  try {
    localStorage.setItem(INAPP_NOTIF_STORAGE_KEY, '1');
  } catch {
    // ignore
  }
}

/**
 * Checks the current permission state without triggering any system or browser popup.
 * Adheres to Android runtime permission guidelines: query state first, prompt only on user action.
 */
export async function checkPermissionState(key: AppPermissionKey): Promise<PermissionGrantState> {
  if (isPermissionUserDisabled(key)) {
    return 'prompt';
  }

  if (key === 'ride_bell') {
    const tone = getSavedRideBellSound();
    return tone !== 'muted' ? 'granted' : 'prompt';
  }

  if (isNativeAndroidApp()) {
    try {
      const statuses = await ProRiderPermissions.getPermissionStatuses();
      if (key in statuses && statuses[key]) {
        return statuses[key];
      }
    } catch {
      // fallback to individual Capacitor plugins below
    }

    try {
      if (key === 'location') {
        const res = await Geolocation.checkPermissions();
        return mapCapacitorPermState(res.location === 'granted' ? 'granted' : res.coarseLocation);
      }
      if (key === 'notifications') {
        const res = await LocalNotifications.checkPermissions();
        return mapCapacitorPermState(res.display);
      }
      if (key === 'camera') {
        const res = await Camera.checkPermissions();
        return mapCapacitorPermState(res.camera);
      }
    } catch {
      // continue to web fallback
    }
  }

  if (key === 'phone_call') {
    return getCallPermissionReady();
  }

  if (key === 'notifications') {
    if (typeof window === 'undefined' || !('Notification' in window) || typeof Notification === 'undefined') {
      return isInAppNotificationsEnabled() ? 'granted' : 'unsupported';
    }
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return isInAppNotificationsEnabled() ? 'granted' : 'prompt';
  }

  if (key === 'location') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unsupported';
    }
    if (navigator.permissions?.query) {
      try {
        const queryRes = await navigator.permissions.query({ name: 'geolocation' });
        return (queryRes.state as PermissionGrantState) || 'prompt';
      } catch {
        return 'prompt';
      }
    }
    return 'prompt';
  }

  if (key === 'camera' || key === 'microphone') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }
    const cacheKey = key === 'camera' ? CAMERA_GRANTED_HINT_KEY : MIC_GRANTED_HINT_KEY;
    try {
      if (localStorage.getItem(cacheKey) === '1') return 'granted';
    } catch {}

    if (navigator.permissions?.query) {
      try {
        const queryRes = await navigator.permissions.query({ name: key as PermissionName });
        if (queryRes.state === 'granted') return 'granted';
        if (queryRes.state === 'denied') return 'denied';
      } catch {}
    }
    return 'prompt';
  }

  return 'prompt';
}

/**
 * Silent non-prompting check: Is location already granted?
 */
export async function isLocationPermissionGranted(): Promise<boolean> {
  const st = await checkPermissionState('location');
  return st === 'granted';
}

/**
 * Silent non-prompting check: Are notifications granted?
 */
export function isNotificationPermissionGranted(): boolean {
  if (isNativeAndroidApp()) {
    return isInAppNotificationsEnabled();
  }
  if (typeof window !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined') {
    return Notification.permission === 'granted';
  }
  return isInAppNotificationsEnabled();
}

/**
 * Silent non-prompting check: Is camera already granted?
 */
export async function isCameraPermissionGranted(): Promise<boolean> {
  const st = await checkPermissionState('camera');
  return st === 'granted';
}

export async function queryAllAppPermissions(
  role: 'passenger' | 'partner' = 'passenger'
): Promise<PermissionsSnapshot> {
  const bellSound = getSavedRideBellSound(role);
  const bellState: PermissionGrantState =
    bellSound !== 'muted' && !isPermissionUserDisabled('ride_bell') ? 'granted' : 'prompt';

  if (isNativeAndroidApp()) {
    try {
      const nativeStatuses = await ProRiderPermissions.getPermissionStatuses();
      return {
        location: isPermissionUserDisabled('location') ? 'prompt' : nativeStatuses.location || 'prompt',
        notifications: isPermissionUserDisabled('notifications')
          ? 'prompt'
          : nativeStatuses.notifications || 'prompt',
        ride_bell: bellState,
        camera: isPermissionUserDisabled('camera') ? 'prompt' : nativeStatuses.camera || 'prompt',
        microphone: isPermissionUserDisabled('microphone') ? 'prompt' : nativeStatuses.microphone || 'prompt',
        phone_call: isPermissionUserDisabled('phone_call') ? 'prompt' : nativeStatuses.phone_call || 'prompt',
      };
    } catch {
      // fall back to individual plugin checks below
    }
  }

  const hasNotificationApi =
    typeof window !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined';

  let notifState: PermissionGrantState = hasNotificationApi
    ? Notification.permission === 'default'
      ? 'prompt'
      : (Notification.permission as PermissionGrantState)
    : isInAppNotificationsEnabled()
    ? 'granted'
    : 'prompt';

  if (notifState !== 'granted' && (isEmbeddedIframe() || isInAppNotificationsEnabled()) && isInAppNotificationsEnabled()) {
    notifState = 'granted';
  }
  if (isPermissionUserDisabled('notifications')) {
    notifState = 'prompt';
  }

  let cachedCam: PermissionGrantState = 'prompt';
  let cachedMic: PermissionGrantState = 'prompt';
  try {
    if (localStorage.getItem(CAMERA_GRANTED_HINT_KEY) === '1') cachedCam = 'granted';
    if (localStorage.getItem(MIC_GRANTED_HINT_KEY) === '1') cachedMic = 'granted';
  } catch {
    // ignore
  }

  const snapshot: PermissionsSnapshot = {
    location:
      typeof navigator !== 'undefined' && 'geolocation' in navigator
        ? 'prompt'
        : 'unsupported',
    notifications: notifState,
    ride_bell: bellState,
    microphone:
      typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
        ? cachedMic
        : 'unsupported',
    camera:
      typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
        ? cachedCam
        : 'unsupported',
    phone_call: getCallPermissionReady(),
  };

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    const queryOne = async (name: string): Promise<PermissionGrantState | null> => {
      try {
        const res = await navigator.permissions.query({ name: name as PermissionName });
        return res.state as PermissionGrantState;
      } catch {
        return null;
      }
    };

    const [geo, mic, cam] = await Promise.all([
      queryOne('geolocation'),
      queryOne('microphone'),
      queryOne('camera'),
    ]);
    if (geo) snapshot.location = isPermissionUserDisabled('location') ? 'prompt' : geo;
    if (mic) snapshot.microphone = isPermissionUserDisabled('microphone') ? 'prompt' : mic;
    if (cam) snapshot.camera = isPermissionUserDisabled('camera') ? 'prompt' : cam;
  }

  if (isPermissionUserDisabled('camera') && snapshot.camera !== 'unsupported') {
    snapshot.camera = 'prompt';
  }
  if (isPermissionUserDisabled('microphone') && snapshot.microphone !== 'unsupported') {
    snapshot.microphone = 'prompt';
  }

  return snapshot;
}

/**
 * Requests a specific permission at the POINT OF FEATURE ACTIVATION.
 * On Android APK, invokes native Android runtime permission dialogs via Capacitor plugins.
 */
export async function requestAppPermission(
  key: AppPermissionKey,
  role: 'passenger' | 'partner' = 'passenger'
): Promise<PermissionGrantState> {
  setPermissionUserDisabled(key, false);

  if (key === 'ride_bell') {
    let restoreTone: RideBellSoundId = role === 'passenger' ? 'soft_gold' : 'classic_bell';
    try {
      const savedLast = localStorage.getItem(`${LAST_ACTIVE_BELL_PREFIX}${role}`);
      if (
        savedLast === 'classic_bell' ||
        savedLast === 'urgent_dispatch' ||
        savedLast === 'soft_gold' ||
        savedLast === 'pak_chime'
      ) {
        restoreTone = savedLast;
      }
    } catch {
      // ignore
    }
    saveRideBellSound(restoreTone, role);
    playNotificationBell(restoreTone, 3);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pr:bell-updated', { detail: { role, sound: restoreTone } }));
    }
    return 'granted';
  }

  if (isNativeAndroidApp()) {
    if (key === 'notifications') {
      enableInAppNotifications();
      try {
        const res = await LocalNotifications.requestPermissions();
        if (res.display === 'granted') {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pr:notifications-granted', { detail: { role } }));
          }
          return 'granted';
        }
      } catch {
        // fallback to native bridge
      }
    }

    if (key === 'location') {
      try {
        const res = await Geolocation.requestPermissions();
        if (res.location === 'granted' || res.coarseLocation === 'granted') {
          return 'granted';
        }
      } catch {
        // fallback to native bridge
      }
    }

    if (key === 'camera') {
      try {
        const res = await Camera.requestPermissions({ permissions: ['camera', 'photos'] });
        if (res.camera === 'granted') {
          try {
            localStorage.setItem(CAMERA_GRANTED_HINT_KEY, '1');
          } catch {}
          return 'granted';
        }
      } catch {
        // fallback to native bridge
      }
    }

    try {
      const nativeRes = await ProRiderPermissions.requestPermissionKey({ key });
      const state = nativeRes?.state || 'prompt';
      if (state === 'granted') {
        if (key === 'camera') {
          try {
            localStorage.setItem(CAMERA_GRANTED_HINT_KEY, '1');
          } catch {}
        } else if (key === 'microphone') {
          try {
            localStorage.setItem(MIC_GRANTED_HINT_KEY, '1');
          } catch {}
        } else if (key === 'phone_call') {
          try {
            localStorage.setItem(CALL_PERMISSION_STORAGE_KEY, '1');
          } catch {}
        }
      }
      return state;
    } catch {
      // fall through to web fallback
    }
  }

  if (key === 'location') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve('granted'),
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            resolve('denied');
          } else {
            navigator.geolocation.getCurrentPosition(
              () => resolve('granted'),
              () => resolve('prompt'),
              { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
            );
          }
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    });
  }

  if (key === 'notifications') {
    enableInAppNotifications();
    const hasNotificationApi =
      typeof window !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined';
    if (!hasNotificationApi) {
      return 'granted';
    }
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        window.dispatchEvent(new CustomEvent('pr:notifications-granted', { detail: { role } }));
        return 'granted';
      }
      if (isEmbeddedIframe()) {
        return 'granted';
      }
      return result === 'default' ? 'prompt' : 'denied';
    } catch {
      return isEmbeddedIframe() ? 'granted' : 'denied';
    }
  }

  if (key === 'microphone') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'unsupported';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((tr) => tr.stop());
      try {
        localStorage.setItem(MIC_GRANTED_HINT_KEY, '1');
      } catch {}
      return 'granted';
    } catch (err: any) {
      return err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' ? 'denied' : 'prompt';
    }
  }

  if (key === 'camera') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'unsupported';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((tr) => tr.stop());
      try {
        localStorage.setItem(CAMERA_GRANTED_HINT_KEY, '1');
      } catch {}
      return 'granted';
    } catch (err: any) {
      return err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' ? 'denied' : 'prompt';
    }
  }

  try {
    localStorage.setItem(CALL_PERMISSION_STORAGE_KEY, '1');
  } catch {
    // ignore
  }
  return 'granted';
}

export async function toggleAppPermission(
  key: AppPermissionKey,
  enabled: boolean,
  role: 'passenger' | 'partner' = 'passenger'
): Promise<PermissionGrantState> {
  if (!enabled) {
    setPermissionUserDisabled(key, true);
    if (key === 'ride_bell') {
      const current = getSavedRideBellSound(role);
      if (current !== 'muted') {
        try {
          localStorage.setItem(`${LAST_ACTIVE_BELL_PREFIX}${role}`, current);
        } catch {
          // ignore
        }
      }
      saveRideBellSound('muted', role);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pr:bell-updated', { detail: { role, sound: 'muted' } }));
      }
    } else if (key === 'notifications') {
      try {
        localStorage.removeItem(INAPP_NOTIF_STORAGE_KEY);
      } catch {
        // ignore
      }
    } else if (key === 'phone_call') {
      try {
        localStorage.removeItem(CALL_PERMISSION_STORAGE_KEY);
      } catch {
        // ignore
      }
    } else if (key === 'camera') {
      try {
        localStorage.removeItem(CAMERA_GRANTED_HINT_KEY);
      } catch {
        // ignore
      }
    } else if (key === 'microphone') {
      try {
        localStorage.removeItem(MIC_GRANTED_HINT_KEY);
      } catch {
        // ignore
      }
    }
    return 'prompt';
  }

  return requestAppPermission(key, role);
}
