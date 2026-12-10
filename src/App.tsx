import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, X } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { Analytics } from '@vercel/analytics/react';
import { AppPermissionsModal } from './components/AppPermissionsModal';
import { OfflineIndicator, PWAInstallBanner } from './components/BrandMark';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StartupSplash } from './components/StartupSplash';
import { DEFAULT_PUBLIC_CONFIG } from './config/defaultConfig';
import { FirebaseProvider } from './contexts/FirebaseContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { notifyToast, ToastProvider } from './contexts/ToastContext';
import { tr } from './i18n/translations';
import type { Language, PublicConfig } from './types';
import { apiRequest } from './utils/api';
import { runOneTimeCleanSlatePurge } from './utils/bookingExpiry';

const WelcomePage = lazy(() => import('./pages/WelcomePage').then((m) => ({ default: m.WelcomePage })));
const PublicWebsitePage = lazy(() => import('./pages/PublicWebsitePage').then((m) => ({ default: m.PublicWebsitePage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const AccountDeletionPage = lazy(() => import('./pages/AccountDeletionPage').then((m) => ({ default: m.AccountDeletionPage })));
const PassengerApp = lazy(() => import('./pages/passenger/PassengerApp').then((m) => ({ default: m.PassengerApp })));
const PartnerApp = lazy(() => import('./pages/partner/PartnerApp').then((m) => ({ default: m.PartnerApp })));
const AdminPortal = lazy(() => import('./pages/admin/AdminPortal').then((m) => ({ default: m.AdminPortal })));
const PublicTripTrackingPage = lazy(() =>
  import('./pages/PublicTripTrackingPage').then((m) => ({ default: m.PublicTripTrackingPage }))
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

function resolveCurrentRoute(): string {
  const normalized = normalizePath(window.location.pathname);
  if (normalized === '/') {
    try {
      const params = new URLSearchParams(window.location.search);
      const portal = (params.get('portal') || '').toLowerCase();
      if (portal === 'passenger' || (params.get('qr') === '1' && (params.get('partnerId') || params.get('driverId')))) {
        return '/passenger';
      }
      if (portal === 'partner') return '/partner';
      if (portal === 'admin') return '/admin';
    } catch {
      // ignore URL parsing errors
    }
  }
  return normalized;
}

export default function App() {
  const [path, setPath] = useState<string>(() => resolveCurrentRoute());
  const [lang, setLang] = useState<Language>(() => {
    try {
      return localStorage.getItem('pr_lang') === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });
  const [config, setConfig] = useState<PublicConfig>(() => {
    try {
      const raw = localStorage.getItem('pr_cached_public_config');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.fleet)) {
          return { ...DEFAULT_PUBLIC_CONFIG, ...parsed };
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_PUBLIC_CONFIG;
  });
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const navigate = (nextPath: string) => {
    const clean = normalizePath(nextPath);
    if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
    setPath(clean);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    runOneTimeCleanSlatePurge();
  }, []);

  useEffect(() => {
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onPop = () => setPath(resolveCurrentRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const onQuota = () => {
      setQuotaExceeded(true);
      notifyToast(
        tr(
          lang,
          'Google Maps demo quota reached. Interactive OpenStreetMap fallback is active.',
          'گوگل میپس ڈیمو کوٹہ مکمل ہو گیا۔ اس وقت انٹرایکٹو اوپن اسٹریٹ میپ فعال ہے۔'
        ),
        { type: 'warning' }
      );
    };
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, [lang]);

  const fetchConfig = useCallback(() => {
    apiRequest<PublicConfig>('/api/public/config')
      .then((res) => {
        if (res && Array.isArray(res.fleet) && res.fleet.length > 0) {
          setConfig(res);
          try {
            localStorage.setItem('pr_cached_public_config', JSON.stringify(res));
          } catch {
            // ignore quota exceeded for large custom image
          }
        }
      })
      .catch(() => {
        // Keep cached or DEFAULT_PUBLIC_CONFIG safely on static/offline hosting
      });
  }, []);

  useEffect(() => {
    fetchConfig();
    const onRefresh = () => fetchConfig();
    window.addEventListener('pr:refresh-config', onRefresh);
    window.addEventListener('focus', onRefresh);
    const poll = window.setInterval(onRefresh, 30000);
    return () => {
      window.removeEventListener('pr:refresh-config', onRefresh);
      window.removeEventListener('focus', onRefresh);
      window.clearInterval(poll);
    };
  }, [fetchConfig]);

  const handleLanguageChange = (nextLang: Language) => {
    setLang(nextLang);
    try {
      localStorage.setItem('pr_lang', nextLang);
    } catch {
      // ignore
    }
  };

  const mapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const hasMapsKey = mapsApiKey.length > 10;

  const content = (
    <MotionConfig reducedMotion="user">
      <ThemeProvider config={config}>
        <ToastProvider lang={lang}>
          <FirebaseProviderOrChildren
            quotaExceeded={quotaExceeded}
            hasMapsKey={hasMapsKey}
            onDismissQuota={() => setQuotaExceeded(false)}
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

  return hasMapsKey ? (
    <APIProvider apiKey={mapsApiKey} language={lang === 'ur' ? 'ur' : 'en'} region="PK">
      {content}
    </APIProvider>
  ) : (
    content
  );
}

const RouteFallback: React.FC = () => (
  <div className="min-h-screen bg-[#000000] flex items-center justify-center">
    <div className="w-9 h-9 rounded-full border-2 border-[#D4A017]/25 border-t-[#F4C430] animate-spin" />
  </div>
);

const FirebaseProviderOrChildren: React.FC<{
  quotaExceeded: boolean;
  hasMapsKey: boolean;
  onDismissQuota: () => void;
  lang: Language;
  path: string;
  config: PublicConfig;
  onChangeLang: (l: Language) => void;
  onNavigate: (p: string) => void;
  onRefreshConfig: () => void;
}> = ({
  quotaExceeded,
  hasMapsKey,
  onDismissQuota,
  lang,
  path,
  config,
  onChangeLang,
  onNavigate,
  onRefreshConfig,
}) => (
  <FirebaseProvider>
    <ErrorBoundary>
      {quotaExceeded && hasMapsKey && (
        <div className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 max-w-5xl mx-auto">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{tr(lang, 'Google Maps Demo API Quota Reached:', 'گوگل میپس ڈیمو کوٹہ مکمل ہو گیا:')}</strong>{' '}
              {tr(lang, 'Fallback interactive OpenStreetMap view is active.', 'اس وقت انٹرایکٹو اوپن اسٹریٹ میپ فعال ہے۔')}
            </span>
          </div>
          <button
            type="button"
            onClick={onDismissQuota}
            aria-label="Dismiss quota banner"
            className="p-1 rounded hover:bg-amber-200/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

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
      <Analytics />
    </ErrorBoundary>
  </FirebaseProvider>
);
