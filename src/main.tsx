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
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext) {
  try {
    const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
    let silentReloadScheduled = false;

    const triggerSilentUpdateReload = (versionTag?: string) => {
      if (silentReloadScheduled) return;
      try {
        const lastReload = Number(sessionStorage.getItem('pr_sw_auto_reload_ts') || '0');
        if (Date.now() - lastReload < 20000) return;
        const lastTag = sessionStorage.getItem('pr_sw_reloaded_ver') || '';
        if (versionTag && lastTag === versionTag) return;

        silentReloadScheduled = true;
        sessionStorage.setItem('pr_sw_auto_reload_ts', String(Date.now()));
        if (versionTag) sessionStorage.setItem('pr_sw_reloaded_ver', versionTag);
        localStorage.setItem('pr_pending_update_bell', '1');
        localStorage.removeItem('pr_cached_public_config');
      } catch {
        // ignore storage errors
      }
      window.setTimeout(() => {
        window.location.reload();
      }, 250);
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadControllerAtBoot) return;
      triggerSilentUpdateReload();
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event?.data;
      if (msg?.type === 'PR_APP_UPDATED' && hadControllerAtBoot) {
        triggerSilentUpdateReload(typeof msg.version === 'string' ? msg.version : undefined);
      }
    });

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkUpdate = () => {
          void registration.update().catch(() => {});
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
  } catch {
    // Ignore synchronous service worker registration failures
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
    winAny.requestIdleCallback(warmPortals, { timeout: 1800 });
  } else {
    window.setTimeout(warmPortals, 900);
  }
}
