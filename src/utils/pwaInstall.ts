import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_COUNT_KEY = 'pr_pwa_install_dismiss_count_v2';
export const MAX_INSTALL_INDICATORS = 3;

let capturedPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
let initialized = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as unknown as { standalone?: boolean };
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    window.matchMedia?.('(display-mode: fullscreen)')?.matches === true ||
    nav?.standalone === true
  );
}

export function detectIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

export function detectIsInAppBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /whatsapp|fban|fbav|instagram|snapchat|wv\b|; wv\)/i.test(ua);
}

export function getInstallBannerDismissCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = Number(window.localStorage.getItem(DISMISS_COUNT_KEY) || '0');
    return Number.isFinite(raw) && raw > 0 ? Math.min(MAX_INSTALL_INDICATORS, Math.floor(raw)) : 0;
  } catch {
    return 0;
  }
}

export function initPWAInstallCapture(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;
  installedFlag = detectIsStandalone();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    capturedPrompt = null;
    try {
      window.localStorage.setItem(DISMISS_COUNT_KEY, String(MAX_INSTALL_INDICATORS));
    } catch {
      // ignore
    }
    notifyListeners();
  });
}

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [sessionDismissed, setSessionDismissed] = useState(false);

  useEffect(() => {
    initPWAInstallCapture();
    const sub = () => setTick((t) => t + 1);
    listeners.add(sub);
    return () => {
      listeners.delete(sub);
    };
  }, []);

  const isInstalled = installedFlag || detectIsStandalone();
  const isIOS = detectIsIOS();
  const isInAppBrowser = detectIsInAppBrowser();
  const hasNativePrompt = Boolean(capturedPrompt);
  const dismissCount = getInstallBannerDismissCount();
  const shouldShowBanner =
    !isInstalled && !sessionDismissed && dismissCount < MAX_INSTALL_INDICATORS;

  const triggerNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!capturedPrompt) return 'unavailable';
    try {
      await capturedPrompt.prompt();
      const { outcome } = await capturedPrompt.userChoice;
      if (outcome === 'accepted') {
        installedFlag = true;
        capturedPrompt = null;
        try {
          window.localStorage.setItem(DISMISS_COUNT_KEY, String(MAX_INSTALL_INDICATORS));
        } catch {
          // ignore
        }
        notifyListeners();
        return 'accepted';
      }
      capturedPrompt = null;
      notifyListeners();
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, []);

  const dismissBanner = useCallback(() => {
    setSessionDismissed(true);
    try {
      const next = Math.min(MAX_INSTALL_INDICATORS, getInstallBannerDismissCount() + 1);
      window.localStorage.setItem(DISMISS_COUNT_KEY, String(next));
    } catch {
      // ignore
    }
    notifyListeners();
  }, []);

  return {
    hasNativePrompt,
    isInstalled,
    isIOS,
    isInAppBrowser,
    dismissCount,
    shouldShowBanner,
    triggerNativeInstall,
    dismissBanner,
  };
}
