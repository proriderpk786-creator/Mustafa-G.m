import type { Language } from '../types';

export interface FriendlyErrorResult {
  message: string;
  code: string | null;
  wasSanitized: boolean;
}

// Patterns that indicate raw technical/internal errors or infrastructure leaks
// that must NEVER be shown directly to passengers or drivers.
const INFRA_LEAK_RE =
  /\b(firebase|firestore|firebaseapp|vercel|railway|nixpacks|heroku|netlify|cloudflare|aistudio|ai\s*studio|github|google\s*cloud|developers\.google|console\.firebase|console\.cloud|web\.app|run\.app|sqlite|sqlite3|better-sqlite3|postgres|postgresql|supabase|neon|cloud\s*sql|googleapis|identitytoolkit|authinfo|operationtype|tenantid|emailverified|isanonymous|providerinfo|providerid|userid|permission[-_ ]denied|missing or insufficient permissions|resource[-_ ]exhausted|econnrefused|econnreset|enotfound|etimedout|syntaxerror|typeerror|referenceerror|rangeerror|urierror|sqlstate|sqlite_|internal server error|bad gateway|service unavailable|gateway timeout|application failed to respond|application not found|gemini_api_key|billing[- ]enabled|free[- ]tier|settings\s*>\s*secrets|environment variables|cors|stack trace|cannot read propert|undefined is not|null is not)\b|(فائر\s*بیس|ریلوے|ورسل|گٹ\s*ہب|اے\s*آئی\s*اسٹوڈیو)/i;

const RAW_JSON_RE = /^\s*[\[{][\s\S]*"(?:error|code|message|authInfo|operationType|path|status)"[\s\S]*[\]}]\s*$/i;
const STACK_OR_PATH_RE = /(?:at\s+[A-Za-z0-9_.$]+\s*\(|\b(?:src|server|node_modules)\/[^\s:]+\.(?:ts|tsx|js|jsx|mjs):\d+)/i;
const RAW_HTML_RE = /<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]|<title[\s>]/i;

const FRIENDLY_MESSAGES: Record<string, { en: string; ur: string }> = {
  'PR-E101': {
    en: 'This action could not be completed right now. Please refresh and try again. (Code: PR-E101)',
    ur: 'یہ عمل ابھی مکمل نہیں ہو سکا۔ براہِ کرم ریفریش کر کے دوبارہ کوشش کریں۔ (کوڈ: PR-E101)',
  },
  'PR-E102': {
    en: 'Connection is weak right now. Please check your internet and try again. (Code: PR-E102)',
    ur: 'اس وقت انٹرنیٹ کنکشن کمزور ہے۔ براہِ کرم نیٹ چیک کر کے دوبارہ کوشش کریں۔ (کوڈ: PR-E102)',
  },
  'PR-E103': {
    en: 'Your session needs a quick refresh. Please sign in again. (Code: PR-E103)',
    ur: 'آپ کا سیشن دوبارہ لاگ اِن مانگ رہا ہے۔ براہِ کرم دوبارہ سائن اِن کریں۔ (کوڈ: PR-E103)',
  },
  'PR-E104': {
    en: 'Service is temporarily busy. Please wait a moment and try again. (Code: PR-E104)',
    ur: 'سروس اس وقت مصروف ہے۔ براہِ کرم کچھ دیر بعد دوبارہ کوشش کریں۔ (کوڈ: PR-E104)',
  },
  'PR-E105': {
    en: 'A temporary technical issue occurred. Please try again, or share this code with support. (Code: PR-E105)',
    ur: 'عارضی تکنیکی مسئلہ آ گیا ہے۔ براہِ کرم دوبارہ کوشش کریں، مسئلہ رہے تو یہ کوڈ سپورٹ کو بھیجیں۔ (کوڈ: PR-E105)',
  },
  'PR-E198': {
    en: 'A newer version of the app was just updated. Tap Reload App to load the latest screen. (Code: PR-E198)',
    ur: 'ایپ ابھی اپ ڈیٹ ہوئی ہے۔ نیا ورژن کھولنے کے لیے "دوبارہ لوڈ کریں" دبائیں۔ (کوڈ: PR-E198)',
  },
  'PR-E199': {
    en: 'Something unexpected happened on this screen. Please reload and try again. (Code: PR-E199)',
    ur: 'اس اسکرین پر عارضی خرابی آ گئی ہے۔ براہِ کرم ایپ دوبارہ لوڈ کریں۔ (کوڈ: PR-E199)',
  },
};

function classifyErrorCode(raw: string): string {
  const lower = raw.toLowerCase();
  if (
    /failed to fetch dynamically imported module|importing a module script failed|loading chunk|loading css chunk/.test(
      lower
    )
  ) {
    return 'PR-E198';
  }
  if (
    /missing or insufficient permissions|permission[-_ ]denied|\bforbidden\b|\b403\b/.test(lower)
  ) {
    return 'PR-E101';
  }
  if (
    /failed to fetch|networkerror|network request failed|econnrefused|econnreset|enotfound|etimedout|\btimeout\b|timed out|\boffline\b|\bunavailable\b|bad gateway|gateway timeout|application failed to respond|application not found|\b502\b|\b503\b|\b504\b/.test(
      lower
    ) ||
    RAW_HTML_RE.test(raw)
  ) {
    return 'PR-E102';
  }
  if (
    /unauthenticated|unauthorized|\b401\b|\bjwt\b|invalid token|token expired|session expired/.test(
      lower
    )
  ) {
    return 'PR-E103';
  }
  if (
    /resource[-_ ]exhausted|quota|rate limit|too many requests|\b429\b|exceeded/.test(lower)
  ) {
    return 'PR-E104';
  }
  if (
    /typeerror|referenceerror|syntaxerror|rangeerror|cannot read propert|undefined is not|null is not|stack trace/.test(
      lower
    )
  ) {
    return 'PR-E199';
  }
  return 'PR-E105';
}

export function isTechnicalOrSensitiveMessage(input: string): boolean {
  const trimmed = String(input || '').trim();
  if (!trimmed) return false;
  if (RAW_HTML_RE.test(trimmed)) return true;
  if (RAW_JSON_RE.test(trimmed)) return true;
  if (INFRA_LEAK_RE.test(trimmed)) return true;
  if (STACK_OR_PATH_RE.test(trimmed)) return true;
  // Also catch bare JSON payloads even if field names vary
  if (trimmed.startsWith('{') && trimmed.endsWith('}') && trimmed.includes(':')) return true;
  return false;
}

/**
 * Strips internal/provider/JSON/stack details from user-facing messages and
 * replaces them with a warm, simple Urdu or English message plus a safe short
 * support reference code (PR-E1xx). Real technical details are logged ONLY
 * to console.error for diagnostics.
 */
export function sanitizeUserFacingError(
  rawInput: unknown,
  lang: Language = 'en',
  forceFallbackCode?: string
): FriendlyErrorResult {
  const raw =
    rawInput instanceof Error
      ? rawInput.message
      : String(rawInput || '').trim();

  if (!raw) {
    const code = forceFallbackCode || 'PR-E199';
    const copy = FRIENDLY_MESSAGES[code] || FRIENDLY_MESSAGES['PR-E199'];
    return { message: lang === 'ur' ? copy.ur : copy.en, code, wasSanitized: true };
  }

  const shouldSanitize = Boolean(forceFallbackCode) || isTechnicalOrSensitiveMessage(raw);
  if (!shouldSanitize) {
    return { message: raw, code: null, wasSanitized: false };
  }

  const code = forceFallbackCode || classifyErrorCode(raw);
  const copy = FRIENDLY_MESSAGES[code] || FRIENDLY_MESSAGES['PR-E105'];

  // Keep full technical context strictly in developer diagnostics console
  console.error(`[PR-DIAG ${code}]`, raw);

  return {
    message: lang === 'ur' ? copy.ur : copy.en,
    code,
    wasSanitized: true,
  };
}

export function detectPreferredLanguage(): Language {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('pr_lang');
      if (saved === 'ur' || saved === 'en') return saved;
      if (document.documentElement.lang === 'ur' || document.documentElement.dir === 'rtl') {
        return 'ur';
      }
    }
  } catch {
    // ignore storage access issues
  }
  return 'en';
}
