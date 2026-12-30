import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { runMobileCacheRefreshPurge, runOneTimeCleanSlatePurge } from './utils/bookingExpiry';
import { markGoogleClientMapsBlocked } from './utils/mapsConfig';
import { initPWAInstallCapture } from './utils/pwaInstall';
import './index.css';

// Google Maps authentication & Demo Key quota-exceeded listener
if (typeof window !== 'undefined') {
  const prevAuthFailure = (window as any).gm_authFailure;
  (window as any).gm_authFailure = () => {
    markGoogleClientMapsBlocked('gm_authFailure');
    if (typeof prevAuthFailure === 'function') {
      try {
        prevAuthFailure();
      } catch {
        // ignore previous handler errors
      }
    }
    window.dispatchEvent(new CustomEvent('gmp-auth-failure'));
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const joined = args.map((a) => (typeof a === 'string' ? a : String((a as any)?.message || a || ''))).join(' ');
      if (/OverQuotaMapError|QuotaExceededError|exceeded your daily request quota|Maps Demo Key limit reached|daily quota for Maps JavaScript/i.test(joined)) {
        markGoogleClientMapsBlocked('quota_exceeded');
        window.dispatchEvent(new CustomEvent('gmp-auth-failure'));
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } catch {
      // ignore console inspection errors
    }
    origConsoleError(...args);
  };
}

initPWAInstallCapture();
runOneTimeCleanSlatePurge();
runMobileCacheRefreshPurge();
if (typeof window !== 'undefined') {
  (window as any).__prApplyAppUpdate = async (versionTag?: string) => {
    try {
      sessionStorage.setItem('pr_sw_auto_reload_ts', String(Date.now()));
      if (versionTag) sessionStorage.setItem('pr_sw_reloaded_ver', versionTag);
      localStorage.setItem('pr_pending_update_bell', '1');
      localStorage.removeItem('pr_cached_public_config');
      localStorage.removeItem('pr_cached_public_config_sig');
      localStorage.removeItem('pr_cached_public_config_build');
      localStorage.removeItem('pr_user_home_layout');
      localStorage.removeItem('pr_user_auth_layout');
      sessionStorage.removeItem('pr_dismissed_update_ver');
      if ('caches' in window && typeof window.caches?.keys === 'function') {
        const names = await window.caches.keys();
        await Promise.all(
          names.filter((n) => !/fonts/i.test(n)).map((n) => window.caches.delete(n))
        ).catch(() => {});
      }
      if ('serviceWorker' in navigator && typeof navigator.serviceWorker?.getRegistrations === 'function') {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        for (const r of regs) {
          try {
            if (r.waiting) {
              r.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            await r.update().catch(() => {});
          } catch {
            // ignore SW update error
          }
        }
      }
    } catch {
      // ignore cache cleanup error
    }
    window.location.reload();
  };
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext) {
  try {
    const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
    const notifyUpdateAvailable = (versionTag?: string) => {
      try {
        const lastTag = sessionStorage.getItem('pr_sw_reloaded_ver') || '';
        if (versionTag && lastTag === versionTag) return;
      } catch {
        // ignore storage read errors
      }
      window.dispatchEvent(
        new CustomEvent('pr:app-update-available', {
          detail: { version: versionTag || 'new' },
        })
      );
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadControllerAtBoot) return;
      notifyUpdateAvailable();
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event?.data;
      if (msg?.type === 'PR_APP_UPDATED' && hadControllerAtBoot) {
        notifyUpdateAvailable(typeof msg.version === 'string' ? msg.version : undefined);
      }
    });

    if (import.meta.env.DEV) {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {});
    } else {
      registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          const checkUpdate = () => {
            void registration
              .update()
              .then(() => {
                if (registration.waiting && hadControllerAtBoot) {
                  notifyUpdateAvailable();
                }
              })
              .catch(() => {});
          };
          checkUpdate();
          window.setInterval(checkUpdate, 4 * 60 * 1000);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') checkUpdate();
          });
          window.addEventListener('online', checkUpdate);
        },
        onRegisterError() {
          // Ignore service worker registration errors inside restricted preview contexts
        },
      });
    }
  } catch {
    // Ignore synchronous service worker registration failures
  }
}

if (typeof window !== 'undefined') {
  try {
    const pathname = window.location.pathname;
    const savedPortal = sessionStorage.getItem('pr_last_portal_route') || localStorage.getItem('pr_last_portal_route');
    const target =
      pathname.startsWith('/passenger') || (pathname === '/' && savedPortal === '/passenger')
        ? 'passenger'
        : pathname.startsWith('/partner') || (pathname === '/' && savedPortal === '/partner')
        ? 'partner'
        : pathname === '/'
        ? 'welcome'
        : '';
    if (target === 'passenger') void import('./pages/passenger/PassengerApp').catch(() => {});
    else if (target === 'partner') void import('./pages/partner/PartnerApp').catch(() => {});
    else if (target === 'welcome') void import('./pages/WelcomePage').catch(() => {});
  } catch {
    // ignore preloading error
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

if (typeof window !== 'undefined') {
  const warmPortals = () => {
    void import('./pages/passenger/PassengerApp').catch(() => {});
    void import('./pages/partner/PartnerApp').catch(() => {});
  };
  const winAny = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof winAny.requestIdleCallback === 'function') {
    winAny.requestIdleCallback(warmPortals, { timeout: 1200 });
  } else {
    window.setTimeout(warmPortals, 600);
  }
}
