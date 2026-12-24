/**
 * Sanitizes synthetic internal placeholders (e.g. G-..., P-..., R-..., E-..., USR_..., PRT_...)
 * so real human phone & WhatsApp numbers are verified and displayed cleanly.
 */

const SYNTHETIC_PHONE_PREFIXES = ['G-', 'P-', 'R-', 'E-', 'USR_', 'PRT_', 'FB_', 'OTP_'];

export function isSyntheticPhoneId(val?: string | null): boolean {
  const s = String(val || '').trim();
  if (!s) return true;
  const upper = s.toUpperCase();
  if (SYNTHETIC_PHONE_PREFIXES.some((prefix) => upper.startsWith(prefix))) {
    return true;
  }
  const digits = s.replace(/\D/g, '');
  return digits.length < 7;
}

export function extractRealPhone(val?: string | null): string {
  const s = String(val || '').trim();
  if (isSyntheticPhoneId(s)) return '';
  return s;
}

export function normalizeContactPhoneInput(val?: string | null): string {
  return String(val || '')
    .trim()
    .replace(/[^\d+\-\s()]/g, '')
    .slice(0, 24);
}

export function isValidMobileDigits(val?: string | null): boolean {
  if (isSyntheticPhoneId(val)) return false;
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function hasValidContactNumbers(user?: { phone?: string | null; whatsapp?: string | null } | null): boolean {
  if (!user) return false;
  return isValidMobileDigits(user.phone) && isValidMobileDigits(user.whatsapp);
}

export function formatWhatsAppUrl(phone?: string | null, message?: string): string {
  const real = extractRealPhone(phone);
  if (!real) return '';
  let digits = real.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) {
    digits = `92${digits.slice(1)}`;
  }
  if (digits.length < 10 || digits.length > 15) return '';
  const suffix = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${suffix}`;
}
