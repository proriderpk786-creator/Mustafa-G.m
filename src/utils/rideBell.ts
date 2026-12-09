import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export type RideBellSoundId =
  | 'classic_bell'
  | 'urgent_dispatch'
  | 'soft_gold'
  | 'pak_chime'
  | 'muted';

export interface RideBellOption {
  id: RideBellSoundId;
  labelEn: string;
  labelUr: string;
  descriptionEn: string;
}

export const RIDE_BELL_OPTIONS: RideBellOption[] = [
  {
    id: 'classic_bell',
    labelEn: 'Classic Bell',
    labelUr: 'کلاسک بیل (5s)',
    descriptionEn: 'Crisp 5-sec dual-tone dispatch bell',
  },
  {
    id: 'urgent_dispatch',
    labelEn: 'Urgent Ring',
    labelUr: 'تیز ڈسپیچ رنگ (5s)',
    descriptionEn: 'High-priority 5-sec alert ring',
  },
  {
    id: 'soft_gold',
    labelEn: 'Soft Chime',
    labelUr: 'نرم گولڈ ٹون (5s)',
    descriptionEn: 'Warm 5-sec melodic chord chime',
  },
  {
    id: 'pak_chime',
    labelEn: 'City Melody',
    labelUr: 'سٹی میلوڈی (5s)',
    descriptionEn: 'Bright 5-sec rising call melody',
  },
  {
    id: 'muted',
    labelEn: 'Muted',
    labelUr: 'سائلنٹ',
    descriptionEn: 'Visual banner only',
  },
];

const PARTNER_BELL_STORAGE_KEY = 'pr_partner_bell_sound';
const PASSENGER_BELL_STORAGE_KEY = 'pr_passenger_bell_sound';

export function getSavedRideBellSound(role: 'passenger' | 'partner' = 'partner'): RideBellSoundId {
  const key = role === 'passenger' ? PASSENGER_BELL_STORAGE_KEY : PARTNER_BELL_STORAGE_KEY;
  try {
    const val = localStorage.getItem(key);
    if (
      val === 'classic_bell' ||
      val === 'urgent_dispatch' ||
      val === 'soft_gold' ||
      val === 'pak_chime' ||
      val === 'muted'
    ) {
      return val;
    }
  } catch {
    // ignore storage restrictions
  }
  return role === 'passenger' ? 'soft_gold' : 'classic_bell';
}

export function saveRideBellSound(sound: RideBellSoundId, role: 'passenger' | 'partner' = 'partner'): void {
  const key = role === 'passenger' ? PASSENGER_BELL_STORAGE_KEY : PARTNER_BELL_STORAGE_KEY;
  try {
    localStorage.setItem(key, sound);
  } catch {
    // ignore
  }
}

let sharedAudioCtx: AudioContext | null = null;
let activeOscillators: OscillatorNode[] = [];
let activeStopTimer: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockRideBellAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function stopRideBell(): void {
  if (activeStopTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }
  for (const osc of activeOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // already stopped
    }
  }
  activeOscillators = [];
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);
    }
  } catch {
    // ignore
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  peakGain = 0.24
) {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
  activeOscillators.push(osc);
}

export function playRideBell(overrideSound?: RideBellSoundId, durationMs = 5000): boolean {
  const sound = overrideSound ?? getSavedRideBellSound();
  if (sound === 'muted') {
    stopRideBell();
    return false;
  }

  stopRideBell();

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([380, 140, 380, 140, 380, 140, 380]);
    }
  } catch {
    // ignore vibrate restrictions
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  const totalSec = Math.max(1.2, Math.min(20, durationMs / 1000));

  try {
    if (sound === 'classic_bell') {
      // Crisp dual-tone taxi dispatch Ding-Dong looped cleanly over 5 seconds
      const cycle = 1.25;
      for (let t = 0; t < totalSec - 0.15; t += cycle) {
        playTone(ctx, 659.25, t + 0.0, 0.26, 'triangle', 0.26);
        playTone(ctx, 987.77, t + 0.16, 0.42, 'sine', 0.28);
        playTone(ctx, 659.25, t + 0.62, 0.22, 'triangle', 0.22);
        playTone(ctx, 987.77, t + 0.78, 0.4, 'sine', 0.24);
      }
    } else if (sound === 'urgent_dispatch') {
      // High-attention priority alert bursts over 5 seconds
      const cycle = 1.25;
      for (let t = 0; t < totalSec - 0.15; t += cycle) {
        for (let i = 0; i < 3; i++) {
          const offset = t + i * 0.34;
          playTone(ctx, 880, offset, 0.11, 'triangle', 0.27);
          playTone(ctx, 1174.66, offset + 0.09, 0.17, 'triangle', 0.27);
        }
      }
    } else if (sound === 'soft_gold') {
      // Smooth warm ascending chord chime (C5 - E5 - G5 - C6) looped smoothly for 5 seconds
      const cycle = 1.25;
      for (let t = 0; t < totalSec - 0.15; t += cycle) {
        playTone(ctx, 523.25, t + 0.0, 0.34, 'sine', 0.2);
        playTone(ctx, 659.25, t + 0.11, 0.36, 'sine', 0.2);
        playTone(ctx, 783.99, t + 0.22, 0.4, 'sine', 0.22);
        playTone(ctx, 1046.5, t + 0.34, 0.55, 'sine', 0.23);
      }
    } else if (sound === 'pak_chime') {
      // Bright modern city dispatch melody (D5 - F#5 - A5 - D6 - A5) over 5 seconds
      const cycle = 1.25;
      for (let t = 0; t < totalSec - 0.15; t += cycle) {
        playTone(ctx, 587.33, t + 0.0, 0.18, 'triangle', 0.22);
        playTone(ctx, 739.99, t + 0.16, 0.18, 'triangle', 0.24);
        playTone(ctx, 880.0, t + 0.32, 0.22, 'sine', 0.26);
        playTone(ctx, 1174.66, t + 0.48, 0.36, 'sine', 0.27);
        playTone(ctx, 880.0, t + 0.84, 0.24, 'sine', 0.2);
      }
    }

    if (typeof window !== 'undefined') {
      activeStopTimer = window.setTimeout(() => {
        activeOscillators = [];
        activeStopTimer = null;
      }, Math.round(totalSec * 1000) + 120);
    }
    return true;
  } catch {
    return false;
  }
}

export type RideNotificationChannel =
  | 'ride_requests'
  | 'new_ride_requests'
  | 'chat_messages'
  | 'incoming_calls'
  | 'location_sharing'
  | 'navigation'
  | 'general_updates';

let channelsReadyPromise: Promise<void> | null = null;

export function ensureAndroidNotificationChannels(): Promise<void> {
  if (channelsReadyPromise) return channelsReadyPromise;
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return Promise.resolve();
  }
  channelsReadyPromise = Promise.allSettled([
    LocalNotifications.createChannel({
      id: 'ride_requests',
      name: 'Ride request notifications',
      description: 'Ride status, driver arrival, and trip updates',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#D4A017',
    }),
    LocalNotifications.createChannel({
      id: 'new_ride_requests',
      name: 'New ride request notifications',
      description: 'Priority alerts for new ride requests and fare offers',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#D4A017',
    }),
    LocalNotifications.createChannel({
      id: 'chat_messages',
      name: 'Chat notifications',
      description: 'Messages between passenger and partner',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#D4A017',
    }),
    LocalNotifications.createChannel({
      id: 'incoming_calls',
      name: 'Incoming call notifications',
      description: 'Calls and emergency SOS support',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#D4A017',
    }),
    LocalNotifications.createChannel({
      id: 'general_updates',
      name: 'General notifications',
      description: 'Account alerts and general updates',
      importance: 3,
      visibility: 1,
    }),
  ]).then(() => undefined);
  return channelsReadyPromise;
}

export function sendRideBrowserNotification(
  title: string,
  body: string,
  channelId: RideNotificationChannel = 'new_ride_requests',
  options?: { tag?: string; url?: string; bookingId?: string }
): void {
  if (typeof window === 'undefined') return;

  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      void ensureAndroidNotificationChannels()
        .then(() => LocalNotifications.checkPermissions())
        .then((perm) => {
          if (perm.display !== 'granted') return;
          return LocalNotifications.schedule({
            notifications: [
              {
                id: Math.floor(Date.now() % 2147483000),
                title,
                body,
                channelId,
                smallIcon: 'ic_launcher',
              },
            ],
          });
        })
        .catch(() => {});
      return;
    }
  } catch {
    // fallback to browser Notification API
  }

  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;

  const tag = options?.tag || `prorider-${channelId}-${options?.bookingId || Date.now()}`;
  const swUrl = options?.url || '/?portal=partner';

  try {
    if ('serviceWorker' in navigator) {
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_LOCAL_NOTIFICATION',
          title,
          body,
          tag,
          url: swUrl,
          bookingId: options?.bookingId || null,
          urgent: true,
        });
      }
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag,
            requireInteraction: true,
            data: { url: swUrl, bookingId: options?.bookingId || null },
          })
        )
        .catch(() => {
          new Notification(title, { body, icon: '/pwa-192x192.png', tag });
        });
    } else {
      new Notification(title, { body, icon: '/pwa-192x192.png', tag });
    }
  } catch {
    // ignore browser notification restrictions in iframes
  }
}
