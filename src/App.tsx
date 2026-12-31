import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { APIProvider } from '@vis.gl/react-google-maps';
import { MotionConfig } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { AppPermissionsModal } from './components/AppPermissionsModal';
import { OfflineIndicator, PWAInstallBanner } from './components/BrandMark';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StartupSplash } from './components/StartupSplash';
import { WelcomePage } from './pages/WelcomePage';
import { DEFAULT_PUBLIC_CONFIG } from './config/defaultConfig';
import { FirebaseProvider } from './contexts/FirebaseContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import type { Language, PublicConfig } from './types';
import { apiRequest } from './utils/api';
import { runMobileCacheRefreshPurge, runOneTimeCleanSlatePurge } from './utils/bookingExpiry';
import {
  getGoogleMapsApiKey,
  setRuntimeGoogleMapsApiKey,
  subscribeGoogleMapsKey,
} from './utils/mapsConfig';
import {
  clearInAppBackStack,
  consumeTopInAppBackHandler,
  pushInAppHistoryState,
} from './utils/inAppHistory';

function applyUiControlsOverridesToConfig(cfg: PublicConfig): PublicConfig {
  const ui = cfg.uiControls;
  const disabledCsv = typeof ui?.disabledFleetIdsCsv === 'string' ? ui.disabledFleetIdsCsv : null;
  const disabledSet =
    disabledCsv !== null
      ? new Set(
          disabledCsv
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      : null;

  const callEnabled =
    typeof ui?.driverCallAlertEnabled === 'boolean'
      ? ui.driverCallAlertEnabled
      : cfg.driverCallAlertEnabled !== false;
  const rawDur = Number(ui?.driverRingDurationSec ?? cfg.driverRingDurationSec ?? 10);
  const ringDurationSec = [5, 10, 15, 20].includes(rawDur) ? rawDur : 10;

  const instantCommEnabled =
    typeof ui?.instantCommissionEnabled === 'boolean'
      ? ui.instantCommissionEnabled
      : Boolean(cfg.instantCommissionEnabled);
  const instantCommPct = instantCommEnabled
    ? Math.max(0, Math.min(50, Number(ui?.instantCommissionPct ?? cfg.instantCommissionPct ?? 0) || 0))
    : 0;
  const fleetCommMap = ui?.instantCommissionFleetMap;

  return {
    ...cfg,
    instantCommissionEnabled: instantCommEnabled,
    instantCommissionPct: instantCommPct,
    driverCallAlertEnabled: callEnabled,
    driverRingDurationSec: ringDurationSec,
    fleet: Array.isArray(cfg.fleet)
      ? cfg.fleet.map((item) => {
          const isExplicitlyDisabled = disabledSet && disabledSet.has(item.id);
          const nextActive = isExplicitlyDisabled ? 0 : (item.is_active !== undefined ? Number(item.is_active) : 1);
          if (!instantCommEnabled) {
            return { ...item, is_active: nextActive, commission_enabled: 0 };
          }
          if (fleetCommMap && Object.prototype.hasOwnProperty.call(fleetCommMap, item.id)) {
            const pct = Math.max(0, Math.min(50, Number(fleetCommMap[item.id]) || 0));
            return {
              ...item,
              is_active: nextActive,
              commission_enabled: pct > 0 ? 1 : 0,
              commission_pct: pct > 0 ? pct : item.commission_pct,
            };
          }
          return { ...item, is_active: nextActive };
        })
      : cfg.fleet,
  };
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  moduleKey: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [0, 350, 900];
    let lastError: unknown;
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((r) => window.setTimeout(r, delays[attempt]));
      }
      try {
        const mod = await loader();
        try {
          sessionStorage.removeItem(`pr_chunk_reload_${moduleKey}`);
        } catch {
          // ignore
        }
        return mod;
      } catch (err) {
        lastError = err;
      }
    }
    const msg = lastError instanceof Error ? lastError.message : String(lastError || '');
    const isDynamicImportErr =
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Importing a module script failed') ||
      msg.includes('Loading chunk');
    if (isDynamicImportErr && typeof window !== 'undefined') {
      try {
        const guardKey = `pr_chunk_reload_${moduleKey}`;
        if (!sessionStorage.getItem(guardKey)) {
          sessionStorage.setItem(guardKey, '1');
          const applyUpdate = (window as any).__prApplyAppUpdate;
          if (typeof applyUpdate === 'function') {
            void applyUpdate(`chunk-${moduleKey}`);
          } else {
            window.location.reload();
          }
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }
    throw lastError;
  });
}

const PublicWebsitePage = lazyWithRetry(() => import('./pages/PublicWebsitePage').then((m) => ({ default: m.PublicWebsitePage })), 'website');
const AboutPage = lazyWithRetry(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })), 'about');
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })), 'privacy');
const AccountDeletionPage = lazyWithRetry(() => import('./pages/AccountDeletionPage').then((m) => ({ default: m.AccountDeletionPage })), 'delete_account');
const PassengerApp = lazyWithRetry(() => import('./pages/passenger/PassengerApp').then((m) => ({ default: m.PassengerApp })), 'passenger');
const PartnerApp = lazyWithRetry(() => import('./pages/partner/PartnerApp').then((m) => ({ default: m.PartnerApp })), 'partner');
const AdminPortal = lazyWithRetry(() => import('./pages/admin/AdminPortal').then((m) => ({ default: m.AdminPortal })), 'admin');
const PublicTripTrackingPage = lazyWithRetry(
  () => import('./pages/PublicTripTrackingPage').then((m) => ({ default: m.PublicTripTrackingPage })),
  'track'
);

function normalizePath(pathname: string): string {
  if (pathname.startsWith('/passenger')) return '/passenger';
  if (pathname.startsWith('/partner')) return '/partner';
  if (pathname.startsWith('/track')) return '/track';
  if (pathname === '/admin/login') return '/admin/login';
  if (pathname.startsWith('/admin')) return '/admin';
  if (pathname.startsWith('/website')) return '/website';
  if (pathname.startsWith('/about')) return '/about';
  if (pathname.startsWith('/privacy')) return '/privacy';
  if (pathname.startsWith('/delete-account') || pathname.startsWith('/account-deletion')) return '/delete-account';
  return '/';
}

const SS_LAST_PORTAL_ROUTE = 'pr_last_portal_route';

function isInstalledStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
    if ((window.navigator as { standalone?: boolean })?.standalone === true) return true;
    if (window.matchMedia?.('(display-mode: standalone)')?.matches) return true;
  } catch {
    // ignore standalone detection errors
  }
  return false;
}

function clearSavedAdminPortalRoute(): void {
  try {
    const ss = sessionStorage.getItem(SS_LAST_PORTAL_ROUTE);
    if (ss && ss.startsWith('/admin')) {
      sessionStorage.removeItem(SS_LAST_PORTAL_ROUTE);
    }
    const ls = localStorage.getItem(SS_LAST_PORTAL_ROUTE);
    if (ls && ls.startsWith('/admin')) {
      localStorage.removeItem(SS_LAST_PORTAL_ROUTE);
    }
  } catch {
    // ignore storage errors
  }
}

function resolveCurrentRoute(): string {
  clearSavedAdminPortalRoute();
  const normalized = normalizePath(window.location.pathname);
  const standalone = isInstalledStandaloneApp();

  // Super Admin portal is strictly browser-only and must never launch inside an installed mobile app / APK
  if ((normalized === '/admin' || normalized === '/admin/login') && standalone) {
    try {
      window.history.replaceState({}, '', '/');
    } catch {
      // ignore history errors
    }
    return '/';
  }

  if (normalized === '/') {
    try {
      const params = new URLSearchParams(window.location.search);
      const portal = (params.get('portal') || '').toLowerCase();
      if (portal === 'passenger' || (params.get('qr') === '1' && (params.get('partnerId') || params.get('driverId')))) {
        return '/passenger';
      }
      if (portal === 'partner') return '/partner';
      if (portal === 'admin' && !standalone) return '/admin';

      const browseWelcome = sessionStorage.getItem('pr_browse_welcome') === '1';
      const explicitLogout = localStorage.getItem('pr_explicit_logout') === '1';
      if (!browseWelcome && !explicitLogout) {
        const lastPortal =
          sessionStorage.getItem(SS_LAST_PORTAL_ROUTE) || localStorage.getItem(SS_LAST_PORTAL_ROUTE);
        // Never auto-restore /admin from storage — only passenger or partner portals
        if (lastPortal === '/passenger' || lastPortal === '/partner') {
          return lastPortal;
        }
      }
    } catch {
      // ignore URL/storage parsing errors
    }
  }
  return normalized;
}

export default function App() {
  const [path, setPath] = useState<string>(() => resolveCurrentRoute());
  const [updateAvailableVer, setUpdateAvailableVer] = useState<string | null>(null);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [lang, setLang] = useState<Language>(() => {
    try {
      return localStorage.getItem('pr_lang') === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const msg = String(event?.reason?.message || event?.reason || '').toLowerCase();
      // Gracefully absorb transient mobile network / abort / offline rejections so the UI never freezes
      if (
        msg.includes('aborterror') ||
        msg.includes('timeouterror') ||
        msg.includes('failed to fetch') ||
        msg.includes('load failed') ||
        msg.includes('backend api unavailable') ||
        msg.includes('networkerror')
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);
  const [config, setConfig] = useState<PublicConfig>(() => {
    try {
      const localBuildVer = String(import.meta.env.VITE_APP_BUILD_VERSION || '').trim();
      const cachedBuildVer = String(localStorage.getItem('pr_cached_public_config_build') || '').trim();
      if (localBuildVer && cachedBuildVer && cachedBuildVer !== localBuildVer) {
        localStorage.removeItem('pr_cached_public_config');
        localStorage.removeItem('pr_cached_public_config_sig');
        return DEFAULT_PUBLIC_CONFIG;
      }
      const raw = localStorage.getItem('pr_cached_public_config');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.fleet)) {
          const isUntouchedAdminCache = Number(parsed?.themeConfig?.updatedAt || 0) === 0;
          const mergedUi = {
            ...DEFAULT_PUBLIC_CONFIG.uiControls,
            ...(parsed.uiControls || {}),
            ...(isUntouchedAdminCache
              ? { passengerHomeStyle: DEFAULT_PUBLIC_CONFIG.uiControls?.passengerHomeStyle || 'lite' }
              : {}),
          };
          return applyUiControlsOverridesToConfig({
            ...DEFAULT_PUBLIC_CONFIG,
            ...parsed,
            uiControls: mergedUi,
          });
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PUBLIC_CONFIG;
  });

  const [mapsApiKey, setMapsApiKey] = useState<string>(() => getGoogleMapsApiKey());
  const lastAppliedTsRef = React.useRef<number>(Number(config.themeConfig?.updatedAt || 0));
  const lastConfigSigRef = React.useRef<string>('');
  const lastFocusFetchAtRef = React.useRef<number>(0);
  const initialServerBuildRef = React.useRef<string>('');

  useEffect(() => {
    return subscribeGoogleMapsKey(() => {
      setMapsApiKey(getGoogleMapsApiKey());
    });
  }, []);

  const buildConfigSig = useCallback((c: PublicConfig): string => {
    try {
      return JSON.stringify({
        themeConfig: c.themeConfig || null,
        uiControls: c.uiControls || null,
        scheduleDefaults: c.scheduleDefaults || null,
        goNowMinOfferPct: c.goNowMinOfferPct,
        goNowMaxOfferPct: c.goNowMaxOfferPct,
        driverCallAlertEnabled: c.driverCallAlertEnabled !== false,
        driverRingDurationSec: Number(c.driverRingDurationSec ?? 10),
        fleetCount: Array.isArray(c.fleet) ? c.fleet.length : 0,
        fleetStatus: Array.isArray(c.fleet)
          ? c.fleet.map((f) => `${f.id}:${f.is_active}`).join(',')
          : '',
      });
    } catch {
      return String(Date.now());
    }
  }, []);

  useEffect(() => {
    if (!lastConfigSigRef.current) {
      lastConfigSigRef.current = buildConfigSig(config);
    }
  }, [buildConfigSig, config]);

  const navigate = useCallback((nextPath: string, opts?: { replace?: boolean }) => {
    const rawClean = normalizePath(nextPath);
    const clean =
      (rawClean === '/admin' || rawClean === '/admin/login') && isInstalledStandaloneApp()
        ? '/'
        : rawClean;
    const isPortalSwitch =
      clean === '/passenger' || clean === '/partner' || clean === '/' || clean === '/admin' || clean === '/admin/login';
    if (isPortalSwitch && window.location.pathname !== clean) {
      clearInAppBackStack();
    }
    try {
      if (clean === '/passenger' || clean === '/partner') {
        sessionStorage.setItem(SS_LAST_PORTAL_ROUTE, clean);
        localStorage.setItem(SS_LAST_PORTAL_ROUTE, clean);
        sessionStorage.removeItem('pr_browse_welcome');
      } else if (clean === '/' || clean === '/admin' || clean === '/admin/login') {
        sessionStorage.removeItem(SS_LAST_PORTAL_ROUTE);
        localStorage.removeItem(SS_LAST_PORTAL_ROUTE);
      }
    } catch {
      // ignore storage errors
    }
    if (window.location.pathname !== clean) {
      if (opts?.replace) {
        window.history.replaceState({ prAppInitialized: true, path: clean }, '', clean);
      } else {
        window.history.pushState({ prAppInitialized: true, path: clean }, '', clean);
      }
    }
    setPath(clean);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onGlobalNavigate = (ev: Event) => {
      const detail = (ev as CustomEvent<string | { path?: string; replace?: boolean }>)?.detail;
      if (typeof detail === 'string' && detail.startsWith('/')) {
        navigate(detail);
      } else if (detail && typeof detail === 'object' && typeof detail.path === 'string' && detail.path.startsWith('/')) {
        navigate(detail.path, { replace: Boolean(detail.replace) });
      }
    };
    window.addEventListener('pr:navigate-app', onGlobalNavigate as EventListener);
    return () => window.removeEventListener('pr:navigate-app', onGlobalNavigate as EventListener);
  }, [navigate]);

  useEffect(() => {
    clearSavedAdminPortalRoute();
    if ((path === '/admin' || path === '/admin/login') && isInstalledStandaloneApp()) {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore history errors
      }
      setPath('/');
      return;
    }
    try {
      if (path === '/passenger' || path === '/partner') {
        sessionStorage.setItem(SS_LAST_PORTAL_ROUTE, path);
        localStorage.setItem(SS_LAST_PORTAL_ROUTE, path);
      }
    } catch {
      // ignore storage errors
    }
  }, [path]);

  useEffect(() => {
    runOneTimeCleanSlatePurge();
    runMobileCacheRefreshPurge();
  }, []);

  useEffect(() => {
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    // Seed an initial history state so back button can be intercepted cleanly
    try {
      if (window.history.state?.prAppInitialized !== true) {
        window.history.replaceState({ prAppInitialized: true, path }, '');
      }
    } catch {
      // ignore
    }

    const onPop = (e: PopStateEvent) => {
      // 1. Let active portal modals, drawers, fullscreen maps, or sub-tabs handle Back cleanly in LIFO order
      if (consumeTopInAppBackHandler()) {
        e.preventDefault();
        return;
      }

      // 2. Fallback check for any generic modal overlay in DOM (using explicit close controls only)
      const modals = Array.from(
        document.querySelectorAll('[data-pr-modal="true"], div.fixed.inset-0.z-50, div.fixed.inset-0[class*="z-["]')
      ) as HTMLElement[];
      const modalEl = modals.find((el) => el.style.display !== 'none');
      if (modalEl) {
        const closeBtn = modalEl.querySelector(
          'button[data-pr-close="true"], button[aria-label*="Close" i], button[aria-label*="Minimize" i], button[aria-label*="Cancel" i], button[aria-label*="Back" i], button[aria-label*="بند"], button[aria-label*="واپس"]'
        ) as HTMLButtonElement | null;
        if (closeBtn) {
          e.preventDefault();
          pushInAppHistoryState();
          closeBtn.click();
          return;
        }
      }

      setPath(resolveCurrentRoute());
    };

    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [path]);

  // Always start every route/view cleanly at the top of the screen
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [path]);

  // Pause CSS animations instantly when app is minimized or screen turns off (prevents background GPU/battery drain)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncVisibility = () => {
      document.documentElement.classList.toggle('pr-app-hidden', document.visibilityState === 'hidden');
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      document.documentElement.classList.remove('pr-app-hidden');
    };
  }, []);

  // Global Background Scroll-Lock: debounced & childList/modal-only (avoids 60fps reflows on Google Maps & animations)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const MODAL_SELECTOR = [
      '[data-pr-modal="true"]',
      'div.fixed.inset-0.z-50',
      'div.fixed.inset-0[class*="z-["]',
    ].join(',');

    let scheduledTimer: number | null = null;

    const syncScrollLock = () => {
      scheduledTimer = null;
      if (document.visibilityState === 'hidden') return;
      const candidates = document.querySelectorAll<HTMLElement>(MODAL_SELECTOR);
      let hasOpenModal = false;
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (!el || el.dataset.prScrollIgnore === 'true') continue;
        if (el.hidden || el.style.display === 'none' || el.style.visibility === 'hidden') {
          continue;
        }
        hasOpenModal = true;
        break;
      }

      if (hasOpenModal) {
        if (document.documentElement.dataset.prScrollLocked !== '1') {
          document.documentElement.dataset.prScrollLocked = '1';
          document.documentElement.style.overflow = 'hidden';
          document.body.style.overflow = 'hidden';
          document.body.style.overscrollBehavior = 'none';
        }
      } else if (document.documentElement.dataset.prScrollLocked === '1') {
        delete document.documentElement.dataset.prScrollLocked;
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        document.body.style.overscrollBehavior = '';
      }
    };

    const scheduleSync = () => {
      if (scheduledTimer !== null) return;
      scheduledTimer = window.setTimeout(syncScrollLock, 120);
    };

    syncScrollLock();
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-pr-modal'],
    });

    return () => {
      observer.disconnect();
      if (scheduledTimer !== null) window.clearTimeout(scheduledTimer);
      delete document.documentElement.dataset.prScrollLocked;
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      document.body.style.overscrollBehavior = '';
    };
  }, []);

  const fetchConfig = useCallback(
    (force = false) => {
      apiRequest<PublicConfig>(force ? '/api/public/config?fresh=1' : '/api/public/config')
        .then((res) => {
          if (res?.googleMapsApiKey) {
            setRuntimeGoogleMapsApiKey(res.googleMapsApiKey);
          }
          const incomingServerVer = String(res?.appBuildVersion || '').trim();
          if (incomingServerVer) {
            if (!initialServerBuildRef.current) {
              initialServerBuildRef.current = incomingServerVer;
            } else if (initialServerBuildRef.current !== incomingServerVer) {
              initialServerBuildRef.current = incomingServerVer;
              try {
                const reloadedVer = sessionStorage.getItem('pr_sw_reloaded_ver') || '';
                if (reloadedVer !== incomingServerVer) {
                  setUpdateAvailableVer(incomingServerVer);
                }
              } catch {
                setUpdateAvailableVer(incomingServerVer);
              }
            }
          }
          if (!res || !Array.isArray(res.fleet) || res.fleet.length === 0) return;

          let lockUntil = 0;
          let cached: PublicConfig | null = null;
          try {
            lockUntil = Number(localStorage.getItem('pr_admin_config_lock_until') || '0');
            const raw = localStorage.getItem('pr_cached_public_config');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed && Array.isArray(parsed.fleet)) cached = parsed;
            }
          } catch {
            // ignore storage errors
          }

          const resTs = Number(res.themeConfig?.updatedAt || 0);
          const cachedTs = Number(cached?.themeConfig?.updatedAt || 0);
          const highestLocalTs = Math.max(lastAppliedTsRef.current, cachedTs);

          // Prevent stale server responses from overwriting recent Admin edits (both in-session & during lock window)
          let effectiveConfig: PublicConfig = res;
          if ((Date.now() < lockUntil && !force && resTs <= highestLocalTs) || (cached && cachedTs > resTs)) {
            effectiveConfig = applyUiControlsOverridesToConfig({
              ...res,
              themeConfig: cached?.themeConfig || res.themeConfig,
              uiControls: cached?.uiControls || res.uiControls,
            });
          } else if (resTs > lastAppliedTsRef.current) {
            lastAppliedTsRef.current = resTs;
          }

          const nextSig = buildConfigSig(effectiveConfig);
          if (nextSig !== lastConfigSigRef.current) {
            lastConfigSigRef.current = nextSig;
            setConfig(effectiveConfig);
            try {
              localStorage.setItem('pr_cached_public_config', JSON.stringify(effectiveConfig));
              const localBuildVer = String(import.meta.env.VITE_APP_BUILD_VERSION || '').trim();
              if (localBuildVer) localStorage.setItem('pr_cached_public_config_build', localBuildVer);
            } catch {
              // ignore quota exceeded for large custom image
            }
          }
        })
        .catch(() => {
          // Keep cached or DEFAULT_PUBLIC_CONFIG safely on static/offline hosting
        });
    },
    [buildConfigSig]
  );

  useEffect(() => {
    fetchConfig(false);

    const onRefresh = () => fetchConfig(true);
    const onFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusFetchAtRef.current < 4000) return;
      lastFocusFetchAtRef.current = now;
      fetchConfig(false);
    };
    const onApplyLocalConfig = (ev: Event) => {
      const detail = (ev as CustomEvent<{ themeConfig?: PublicConfig['themeConfig']; uiControls?: PublicConfig['uiControls'] }>)?.detail;
      if (!detail) return;
      const incomingTs = Number(detail.themeConfig?.updatedAt || Date.now());
      lastAppliedTsRef.current = Math.max(lastAppliedTsRef.current, incomingTs);
      setConfig((prev) => {
        const merged: PublicConfig = {
          ...prev,
          ...(detail.themeConfig ? { themeConfig: { ...(prev.themeConfig || {}), ...detail.themeConfig, updatedAt: incomingTs } } : {}),
          ...(detail.uiControls ? { uiControls: { ...(prev.uiControls || DEFAULT_PUBLIC_CONFIG.uiControls), ...detail.uiControls } } : {}),
        };
        const next = applyUiControlsOverridesToConfig(merged);
        lastConfigSigRef.current = buildConfigSig(next);
        try {
          localStorage.setItem('pr_cached_public_config', JSON.stringify(next));
          const localBuildVer = String(import.meta.env.VITE_APP_BUILD_VERSION || '').trim();
          if (localBuildVer) localStorage.setItem('pr_cached_public_config_build', localBuildVer);
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    };

    window.addEventListener('pr:refresh-config', onRefresh);
    window.addEventListener('pr:apply-local-config', onApplyLocalConfig);
    window.addEventListener('focus', onFocus);
    const jitterMs = Math.floor(Math.random() * 15_000);
    const poll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchConfig(false);
    }, 120_000 + jitterMs);
    return () => {
      window.removeEventListener('pr:refresh-config', onRefresh);
      window.removeEventListener('pr:apply-local-config', onApplyLocalConfig);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(poll);
    };
  }, [fetchConfig, buildConfigSig]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const localBuildVer = String(import.meta.env.VITE_APP_BUILD_VERSION || '').trim();
    let lastVersionCheckAt = 0;

    const onUpdateEvent = (ev: Event) => {
      const ver = String((ev as CustomEvent<{ version?: string }>)?.detail?.version || 'new').trim();
      setUpdateAvailableVer(ver || 'new');
    };

    const checkStaticVersionJson = async (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastVersionCheckAt < 25_000) return;
      lastVersionCheckAt = now;
      try {
        const resp = await fetch(`/version.json?t=${now}`, { cache: 'no-store' });
        if (!resp.ok) return;
        const ctype = resp.headers.get('content-type') || '';
        if (!ctype.includes('application/json') && !ctype.includes('text/json')) return;
        const data = (await resp.json().catch(() => null)) as { version?: string } | null;
        const remoteVer = String(data?.version || '').trim();
        if (!remoteVer || !localBuildVer) return;
        if (remoteVer !== localBuildVer) {
          const reloadedVer = sessionStorage.getItem('pr_sw_reloaded_ver') || '';
          const dismissedVer = sessionStorage.getItem('pr_dismissed_update_ver') || '';
          if (reloadedVer !== remoteVer && dismissedVer !== remoteVer) {
            setUpdateAvailableVer(remoteVer);
          }
        }
      } catch {
        // ignore offline or dev-server missing version.json
      }
    };

    window.addEventListener('pr:app-update-available', onUpdateEvent);
    const initialTimer = window.setTimeout(() => {
      void checkStaticVersionJson(true);
    }, 4500);
    const onFocusVer = () => {
      void checkStaticVersionJson(false);
    };
    const onOnlineVer = () => {
      void checkStaticVersionJson(true);
    };
    window.addEventListener('focus', onFocusVer);
    window.addEventListener('online', onOnlineVer);
    const verInterval = window.setInterval(() => {
      void checkStaticVersionJson(false);
    }, 180_000);

    return () => {
      window.removeEventListener('pr:app-update-available', onUpdateEvent);
      window.clearTimeout(initialTimer);
      window.removeEventListener('focus', onFocusVer);
      window.removeEventListener('online', onOnlineVer);
      window.clearInterval(verInterval);
    };
  }, []);

  const handleLanguageChange = (nextLang: Language) => {
    setLang(nextLang);
    try {
      localStorage.setItem('pr_lang', nextLang);
    } catch {
      // ignore
    }
  };

  const mapsEnabled = Boolean(mapsApiKey);

  const content = (
    <MotionConfig reducedMotion="user">
      <ThemeProvider config={config}>
        <ToastProvider lang={lang}>
          {updateAvailableVer && (
            <div
              role="status"
              aria-live="polite"
              className="sticky top-0 z-[9990] flex items-center justify-between gap-2.5 bg-[#0D0D10] border-b border-[#F4C430]/45 px-3.5 py-2.5 text-xs text-white shadow-[0_6px_24px_rgba(0,0,0,0.55)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F4C430]/15 text-[#F4C430]">
                  <RefreshCw className={`h-3.5 w-3.5 ${applyingUpdate ? 'animate-spin' : ''}`} />
                </span>
                <span className="truncate font-medium text-[#FAF7EE]">
                  {lang === 'ur' ? 'ایپ کا نیا اپڈیٹ دستیاب ہے' : 'New App Update Available'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={() => {
                    setApplyingUpdate(true);
                    const applyFn = (window as unknown as { __prApplyAppUpdate?: (v?: string) => Promise<void> }).__prApplyAppUpdate;
                    if (typeof applyFn === 'function') {
                      void applyFn(updateAvailableVer);
                    } else {
                      window.location.reload();
                    }
                  }}
                  className="rounded-lg bg-[#F4C430] px-3 py-1 text-[11px] font-bold text-[#0D0D10] shadow-sm hover:bg-[#f7d054] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                >
                  {applyingUpdate
                    ? lang === 'ur'
                      ? 'اپڈیٹ ہو رہا ہے...'
                      : 'Updating...'
                    : lang === 'ur'
                      ? 'ابھی اپڈیٹ کریں'
                      : 'Update Now'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      if (updateAvailableVer) {
                        sessionStorage.setItem('pr_dismissed_update_ver', updateAvailableVer);
                      }
                    } catch {
                      // ignore storage error
                    }
                    setUpdateAvailableVer(null);
                  }}
                  aria-label={lang === 'ur' ? 'بند کریں' : 'Dismiss update notice'}
                  className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          <FirebaseProviderOrChildren
            lang={lang}
            path={path}
            config={config}
            onChangeLang={handleLanguageChange}
            onNavigate={navigate}
            onRefreshConfig={fetchConfig}
          />
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  );

  return mapsEnabled ? (
    <APIProvider
      apiKey={mapsApiKey}
      language={lang === 'ur' ? 'ur' : 'en'}
      region="PK"
      onError={() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('gmp-auth-failure'));
        }
      }}
    >
      {content}
    </APIProvider>
  ) : (
    content
  );
}

const RouteFallback: React.FC = () => {
  const [pct, setPct] = useState<number>(() => {
    const start = typeof window !== 'undefined' ? Number((window as any).__PR_BOOT_START__ || 0) : 0;
    if (start > 0) {
      return Math.min(96, Math.max(1, Math.round(((performance.now() - start) / 2200) * 100)));
    }
    return 18;
  });

  useEffect(() => {
    const start =
      typeof window !== 'undefined' && Number((window as any).__PR_BOOT_START__ || 0) > 0
        ? Number((window as any).__PR_BOOT_START__)
        : performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const next = Math.min(96, Math.max(1, Math.round(((now - start) / 2200) * 100)));
      setPct(next);
      if (next < 96) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="pr-no-recolor min-h-[100dvh] w-full bg-[#000000] text-white flex flex-col items-center justify-between px-5 pt-11 pb-[max(1.5rem,env(safe-area-inset-bottom))] select-none overflow-hidden">
      <div className="h-5" />
      <div
        className="w-[205px] sm:w-[235px] aspect-square flex items-center justify-center"
        style={{
          WebkitMaskImage:
            'radial-gradient(circle at 50% 50%, #000000 54%, rgba(0,0,0,0.35) 74%, transparent 94%)',
          maskImage:
            'radial-gradient(circle at 50% 50%, #000000 54%, rgba(0,0,0,0.35) 74%, transparent 94%)',
        }}
      >
        <img
          src="/assets/aistudio/splash_pr_medallion.webp?v=20261231v30"
          alt="PRO RIDER"
          className="w-full h-full object-contain pointer-events-none mix-blend-lighten brightness-[1.02] contrast-[1.18] saturate-[1.12]"
        />
      </div>
      <div className="w-full max-w-[340px] flex flex-col items-center gap-4">
        <div className="text-center space-y-2">
          <div
            dir="ltr"
            className="font-display text-[30px] sm:text-[34px] font-black tracking-[0.12em] uppercase leading-none"
          >
            <span className="text-[#F4C430] [text-shadow:0_0_14px_rgba(255,213,79,0.55)]">PRO</span>{' '}
            <span className="text-white [text-shadow:0_0_14px_rgba(255,255,255,0.62)]">RIDER</span>
          </div>
          <div className="mx-auto w-14 h-[1px] bg-gradient-to-r from-transparent via-white/65 to-transparent" />
          <div className="text-[11px] font-semibold tracking-[0.2em] uppercase text-white [text-shadow:0_0_10px_rgba(255,255,255,0.55)]">
            YOUR JOURNEY. OUR COMMITMENT.
          </div>
        </div>
        <div className="w-full space-y-2.5">
          <div className="w-full h-[3.5px] rounded-full bg-white/[0.06] border border-[#F4C430]/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#9E6B0C] via-[#FFD54F] to-[#FFF7CC] shadow-[0_0_14px_rgba(255,213,79,0.95)]"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10.5px] font-bold tracking-[0.16em] uppercase text-white [text-shadow:0_0_10px_rgba(255,255,255,0.5)]">
            <span>INITIALIZING GOLDEN RIDE...</span>
            <span className="font-mono tabular-nums font-extrabold">{pct}%</span>
          </div>
        </div>
        <span className="text-[11px] tracking-[0.08em] text-white/90 [text-shadow:0_0_8px_rgba(255,255,255,0.4)]">
          © 2026 PRO RIDER
        </span>
      </div>
    </div>
  );
};

const FirebaseProviderOrChildren: React.FC<{
  lang: Language;
  path: string;
  config: PublicConfig;
  onChangeLang: (l: Language) => void;
  onNavigate: (p: string) => void;
  onRefreshConfig: () => void;
}> = ({
  lang,
  path,
  config,
  onChangeLang,
  onNavigate,
  onRefreshConfig,
}) => (
  <FirebaseProvider>
    <ErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        {path === '/' && (
          <WelcomePage config={config} lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/website' && (
          <PublicWebsitePage config={config} lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/about' && (
          <AboutPage lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/privacy' && (
          <PrivacyPolicyPage lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/delete-account' && (
          <AccountDeletionPage lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/passenger' && (
          <PassengerApp config={config} lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {path === '/partner' && (
          <PartnerApp config={config} lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
        {(path === '/admin' || path === '/admin/login') && (
          <AdminPortal
            currentPath={path}
            lang={lang}
            onChangeLang={onChangeLang}
            onNavigate={onNavigate}
            onRefreshConfig={onRefreshConfig}
          />
        )}
        {path === '/track' && (
          <PublicTripTrackingPage config={config} lang={lang} onChangeLang={onChangeLang} onNavigate={onNavigate} />
        )}
      </Suspense>
      <StartupSplash lang={lang} />
      <AppPermissionsModal lang={lang} activeRoute={path} />
      <PWAInstallBanner lang={lang} routePath={path} />
      <OfflineIndicator lang={lang} />
    </ErrorBoundary>
  </FirebaseProvider>
);
