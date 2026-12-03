import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { runOneTimeCleanSlatePurge } from './utils/bookingExpiry';
import { initPWAInstallCapture } from './utils/pwaInstall';
import './index.css';

// Demo Key Quota Defense: hook global Google Maps AuthFailure & console OverQuotaMapError before render
if (typeof window !== 'undefined') {
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  window.addEventListener('unhandledrejection', (event) => {
    const msg = String(event.reason?.message || event.reason || '');
    if (
      msg.includes('quota') ||
      msg.includes('resource-exhausted') ||
      msg.includes('exceeded') ||
      msg.includes('limit') ||
      msg.includes('FirestoreQuotaLimitReached')
    ) {
      event.preventDefault();
    }
  });
  window.addEventListener('error', (event) => {
    const msg = String(event.message || event.error?.message || '');
    if (
      msg.includes('quota') ||
      msg.includes('resource-exhausted') ||
      msg.includes('exceeded') ||
      msg.includes('limit') ||
      msg.includes('FirestoreQuotaLimitReached')
    ) {
      event.preventDefault();
    }
  });
  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => (typeof a === 'string' ? a : String((a as any)?.message || a))).join(' ');
    if (
      joined.includes('OverQuotaMapError') ||
      joined.includes('QuotaExceededError') ||
      joined.includes('OVER_QUERY_LIMIT')
    ) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    origConsoleError(...args);
  };
}

initPWAInstallCapture();
runOneTimeCleanSlatePurge();
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
