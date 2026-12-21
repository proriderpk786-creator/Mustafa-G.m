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
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          void registration.update().catch(() => {});
        }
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
