import React from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { detectPreferredLanguage, sanitizeUserFacingError } from '../utils/friendlyError';

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
  errorCode: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  onReset?: () => void;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '', errorCode: 'PR-E199' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const lang = detectPreferredLanguage();
    const rawMsg = error instanceof Error ? error.message : String(error || '');
    const isChunkMismatch =
      /failed to fetch dynamically imported module|importing a module script failed|loading chunk|loading css chunk/i.test(
        rawMsg
      );
    const sanitized = sanitizeUserFacingError(
      error,
      lang,
      isChunkMismatch ? 'PR-E198' : 'PR-E199'
    );
    return {
      hasError: true,
      friendlyMessage: sanitized.message,
      errorCode: sanitized.code || (isChunkMismatch ? 'PR-E198' : 'PR-E199'),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    const rawMsg = error instanceof Error ? error.message : String(error || '');
    const errName = error instanceof Error ? error.name : 'Error';
    console.error(`[PR-DIAG ${this.state.errorCode}] UI Boundary:`, error, info.componentStack);
    try {
      const lang = detectPreferredLanguage();
      const safeDiag = sanitizeUserFacingError(rawMsg, lang, this.state.errorCode).message;
      localStorage.setItem(
        'pr_last_crash_diag',
        JSON.stringify({
          code: this.state.errorCode,
          name: errName.slice(0, 60),
          message: safeDiag.slice(0, 200),
          path: typeof window !== 'undefined' ? window.location.pathname : '',
          ts: new Date().toISOString(),
        })
      );
    } catch {
      // ignore storage failure
    }
    if (this.state.errorCode === 'PR-E198' && typeof window !== 'undefined') {
      try {
        const lastAuto = Number(sessionStorage.getItem('pr_eb_autoreload_ts') || '0');
        if (Date.now() - lastAuto > 30_000) {
          sessionStorage.setItem('pr_eb_autoreload_ts', String(Date.now()));
          const applyUpdate = (window as any).__prApplyAppUpdate;
          if (typeof applyUpdate === 'function') {
            void applyUpdate('eb-auto');
            return;
          }
          window.location.reload();
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const lang = detectPreferredLanguage();
      const isUr = lang === 'ur';

      return (
        <div
          dir={isUr ? 'rtl' : 'ltr'}
          className="min-h-screen bg-ds-obsidian text-white flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-ds-obsidian-soft border border-ds-gold/40 p-6 sm:p-8 space-y-5 shadow-2xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-ds-gold/15 border border-ds-gold/40 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7 text-ds-gold" />
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold text-white">
                {isUr ? 'عارضی خرابی آ گئی ہے' : 'Temporary Issue — Please Reload'}
              </h1>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {this.state.friendlyMessage}
              </p>
              <div className="inline-flex items-center gap-1.5 text-ds-micro font-mono text-amber-300 bg-black/40 border border-zinc-800 rounded-xl px-3 py-1.5">
                <span>{isUr ? 'سپورٹ کوڈ:' : 'Support Code:'}</span>
                <span className="font-bold">{this.state.errorCode}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, friendlyMessage: '', errorCode: 'PR-E199' });
                  this.props.onReset?.();
                  const applyUpdate =
                    typeof window !== 'undefined' ? (window as any).__prApplyAppUpdate : undefined;
                  if (typeof applyUpdate === 'function') {
                    void applyUpdate('eb-reload');
                    return;
                  }
                  window.location.reload();
                }}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-ds-gold-soft"
              >
                <RefreshCw className="w-4 h-4" />
                {isUr ? 'دوبارہ لوڈ کریں' : 'Reload App'}
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    const prefixes = [
                      'pr_token_',
                      'pr_user_',
                      'pr_active_uid_',
                      'pr_profile_partner',
                      'pr_partner_docs_',
                      'pr_local_bookings_passenger_',
                    ];
                    const toDelete: string[] = [];
                    for (let i = 0; i < localStorage.length; i++) {
                      const k = localStorage.key(i);
                      if (k && prefixes.some((p) => k.startsWith(p))) {
                        toDelete.push(k);
                      }
                    }
                    toDelete.forEach((k) => localStorage.removeItem(k));
                  } catch {
                    // ignore
                  }
                  window.location.href = '/';
                }}
                className="flex items-center justify-center gap-2 py-3 rounded-xl border border-zinc-700 text-zinc-200 text-xs font-semibold hover:bg-zinc-800"
              >
                <Home className="w-4 h-4" />
                {isUr ? 'ہوم پر جائیں' : 'Back Home'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
