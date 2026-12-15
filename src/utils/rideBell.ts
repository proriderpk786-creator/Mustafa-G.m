import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export type RideBellSoundId =
  | 'classic_bell'
  | 'urgent_dispatch'
  | 'soft_gold'
  | 'pak_chime'
  | 'slow_gentle'
  | 'desi_ghanti'
  | 'desi_tabla_chime'
  | 'muted';

export interface RideBellOption {
  id: RideBellSoundId;
  labelEn: string;
  labelUr: string;
  descriptionEn: string;
}

export const RIDE_BELL_OPTIONS: RideBellOption[] = [
  {
    id: 'slow_gentle',
    labelEn: 'Slow Gentle Tone',
    labelUr: 'دھیمی پرسکون گھنٹی',
    descriptionEn: 'Slow, soft & calm low-fatigue ring',
  },
  {
    id: 'desi_ghanti',
    labelEn: 'Desi Ghanti (Brass)',
    labelUr: 'دیسی پیتل کی گھنٹی',
    descriptionEn: 'Classic resonant Pakistani brass bell',
  },
  {
    id: 'desi_tabla_chime',
    labelEn: 'Desi 3-Beat Chime',
    labelUr: 'دیسی تال دھن (3 بیٹ)',
    descriptionEn: 'Rhythmic 3-beat eastern chime',
  },
  {
    id: 'classic_bell',
    labelEn: 'Classic Bell',
    labelUr: 'کلاسک بیل (5s)',
    descriptionEn: 'Crisp dual-tone dispatch bell',
  },
  {
    id: 'urgent_dispatch',
    labelEn: 'Urgent Ring',
    labelUr: 'تیز ڈسپیچ رنگ (5s)',
    descriptionEn: 'High-priority alert ring',
  },
  {
    id: 'soft_gold',
    labelEn: 'Soft Chime',
    labelUr: 'نرم گولڈ ٹون (5s)',
    descriptionEn: 'Warm melodic chord chime',
  },
  {
    id: 'pak_chime',
    labelEn: 'City Melody',
    labelUr: 'سٹی میلوڈی (5s)',
    descriptionEn: 'Bright rising call melody',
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
      val === 'slow_gentle' ||
      val === 'desi_ghanti' ||
      val === 'desi_tabla_chime' ||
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
let activeCustomAudio: HTMLAudioElement | null = null;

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
  if (activeCustomAudio) {
    try {
      activeCustomAudio.pause();
      activeCustomAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeCustomAudio = null;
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

function tryPlayCustomBellAudio(maxDurationMs: number): boolean {
  try {
    let customAudioUrl = '';
    try {
      customAudioUrl = localStorage.getItem('pr_custom_bell_audio_url') || '';
    } catch {
      // ignore
    }
    if (customAudioUrl && customAudioUrl.startsWith('http')) {
      const audio = new Audio(customAudioUrl);
      audio.volume = 0.9;
      audio.loop = false;
      activeCustomAudio = audio;
      void audio.play().catch(() => {});
      if (typeof window !== 'undefined') {
        activeStopTimer = window.setTimeout(() => {
          stopRideBell();
        }, Math.max(1200, maxDurationMs));
      }
      return true;
    }
  } catch {
    // fallback to synthesizer
  }
  return false;
}

/**
 * Plays a strictly bounded notification chime (default: 3 chimes then stops).
 * Use this for all general notifications (ride updates, offers, confirmations, chat/admin alerts).
 */
export function playNotificationBell(overrideSound?: RideBellSoundId, chimes = 3): boolean {
  const sound = overrideSound ?? getSavedRideBellSound();
  if (sound === 'muted') {
    stopRideBell();
    return false;
  }

  stopRideBell();

  const count = Math.max(1, Math.min(3, Math.round(chimes || 3)));
  if (tryPlayCustomBellAudio(3200)) {
    return true;
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([160, 120, 160, 120, 160]);
    }
  } catch {
    // ignore vibrate restrictions
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    let totalSec = 2.4;
    if (sound === 'slow_gentle') {
      const step = 0.92;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 523.25, t, 0.36, 'sine', 0.16);
        playTone(ctx, 659.25, t + 0.18, 0.48, 'sine', 0.15);
      }
      totalSec = count * step + 0.5;
    } else if (sound === 'desi_ghanti') {
      const step = 0.72;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 740.0, t, 0.45, 'triangle', 0.22);
        playTone(ctx, 1480.0, t, 0.32, 'sine', 0.11);
        playTone(ctx, 2217.46, t + 0.01, 0.18, 'sine', 0.07);
      }
      totalSec = count * step + 0.4;
    } else if (sound === 'desi_tabla_chime') {
      const step = 0.78;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 392.0, t, 0.22, 'triangle', 0.21);
        playTone(ctx, 659.25, t + 0.14, 0.34, 'sine', 0.2);
      }
      totalSec = count * step + 0.4;
    } else if (sound === 'pak_chime') {
      const step = 0.76;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 587.33, t, 0.18, 'sine', 0.19);
        playTone(ctx, 880.0, t + 0.13, 0.28, 'sine', 0.21);
        playTone(ctx, 1174.66, t + 0.26, 0.36, 'triangle', 0.18);
      }
      totalSec = count * step + 0.45;
    } else if (sound === 'classic_bell') {
      const step = 0.75;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 587.33, t, 0.22, 'triangle', 0.22);
        playTone(ctx, 880.0, t + 0.14, 0.36, 'sine', 0.24);
      }
      totalSec = count * step + 0.4;
    } else if (sound === 'urgent_dispatch') {
      const step = 0.65;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 783.99, t, 0.14, 'triangle', 0.23);
        playTone(ctx, 1046.5, t + 0.1, 0.22, 'triangle', 0.23);
      }
      totalSec = count * step + 0.35;
    } else {
      // soft_gold: 3 smooth warm ascending chimes
      const step = 0.78;
      for (let i = 0; i < count; i++) {
        const t = i * step;
        playTone(ctx, 523.25, t, 0.24, 'sine', 0.19);
        playTone(ctx, 783.99, t + 0.12, 0.28, 'sine', 0.2);
        playTone(ctx, 1046.5, t + 0.24, 0.38, 'sine', 0.21);
      }
      totalSec = count * step + 0.45;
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

export function playRideBell(overrideSound?: RideBellSoundId, durationMs = 5000): boolean {
  const sound = overrideSound ?? getSavedRideBellSound();
  if (sound === 'muted') {
    stopRideBell();
    return false;
  }

  stopRideBell();

  const totalSec = Math.max(1.2, Math.min(20, durationMs / 1000));
  if (tryPlayCustomBellAudio(Math.round(totalSec * 1000))) {
    return true;
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([350, 150, 350, 150, 350, 150, 350]);
    }
  } catch {
    // ignore vibrate restrictions
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (sound === 'slow_gentle') {
      // Slow, gentle, calm low-fatigue chime with spaced soft notes
      const cycle = 2.0;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 440.0, t + 0.0, 0.55, 'sine', 0.14);
        playTone(ctx, 554.37, t + 0.48, 0.65, 'sine', 0.14);
        playTone(ctx, 659.25, t + 0.98, 0.78, 'sine', 0.13);
      }
    } else if (sound === 'desi_ghanti') {
      // Traditional resonant brass ghanti (bell fundamental + metallic shimmer partials)
      const cycle = 1.4;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 740.0, t + 0.0, 0.65, 'triangle', 0.22);
        playTone(ctx, 1480.0, t + 0.0, 0.45, 'sine', 0.12);
        playTone(ctx, 2217.46, t + 0.01, 0.25, 'sine', 0.08);
        playTone(ctx, 740.0, t + 0.68, 0.55, 'triangle', 0.18);
        playTone(ctx, 1480.0, t + 0.68, 0.35, 'sine', 0.09);
      }
    } else if (sound === 'desi_tabla_chime') {
      // Rhythmic 3-beat Eastern chime (Dha - Dhin - Na feel)
      const cycle = 1.5;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 293.66, t + 0.0, 0.24, 'triangle', 0.22);
        playTone(ctx, 587.33, t + 0.0, 0.2, 'sine', 0.14);
        playTone(ctx, 440.0, t + 0.34, 0.26, 'triangle', 0.2);
        playTone(ctx, 659.25, t + 0.68, 0.32, 'sine', 0.22);
        playTone(ctx, 880.0, t + 0.96, 0.38, 'sine', 0.18);
      }
    } else if (sound === 'pak_chime') {
      // Bright City Melody (rising 4-note Pakistani chimes)
      const cycle = 1.3;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 587.33, t + 0.0, 0.22, 'sine', 0.2);
        playTone(ctx, 698.46, t + 0.2, 0.22, 'sine', 0.21);
        playTone(ctx, 880.0, t + 0.4, 0.26, 'sine', 0.22);
        playTone(ctx, 1174.66, t + 0.62, 0.45, 'triangle', 0.2);
      }
    } else if (sound === 'classic_bell') {
      // Warm peaceful dual-tone dispatch Ding-Dong looped cleanly over duration
      const cycle = 1.2;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 587.33, t + 0.0, 0.28, 'triangle', 0.24);
        playTone(ctx, 880.0, t + 0.18, 0.45, 'sine', 0.26);
        playTone(ctx, 587.33, t + 0.65, 0.24, 'triangle', 0.2);
        playTone(ctx, 880.0, t + 0.82, 0.38, 'sine', 0.22);
      }
    } else if (sound === 'urgent_dispatch') {
      // Polite high-attention priority alert bursts
      const cycle = 1.2;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        for (let i = 0; i < 3; i++) {
          const offset = t + i * 0.32;
          playTone(ctx, 783.99, offset, 0.12, 'triangle', 0.25);
          playTone(ctx, 1046.5, offset + 0.08, 0.16, 'triangle', 0.25);
        }
      }
    } else {
      // Soft Gold: Smooth warm ascending chord chime (C5 - E5 - G5 - C6) looped peacefully
      const cycle = 1.2;
      for (let t = 0; t < totalSec - 0.1; t += cycle) {
        playTone(ctx, 523.25, t + 0.0, 0.32, 'sine', 0.2);
        playTone(ctx, 659.25, t + 0.12, 0.35, 'sine', 0.2);
        playTone(ctx, 783.99, t + 0.24, 0.38, 'sine', 0.21);
        playTone(ctx, 1046.5, t + 0.36, 0.52, 'sine', 0.22);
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
