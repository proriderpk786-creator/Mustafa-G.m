import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { runMobileCacheRefreshPurge, runOneTimeCleanSlatePurge } from './utils/bookingExpiry';
import { initPWAInstallCapture } from './utils/pwaInstall';
import './index.css';

// Google Maps authentication error listener
if (typeof window !== 'undefined') {
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-auth-failure'));
  };
}

initPWAInstallCapture();
runOneTimeCleanSlatePurge();
runMobileCacheRefreshPurge();
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (registration) {
      void registration.update().catch(() => {});
    }
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
