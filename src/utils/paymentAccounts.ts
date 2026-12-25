import { useEffect, useState } from 'react';
import type { PublicConfig } from '../types';

export interface OfficialPaymentAccounts {
  easypaisaNumber: string;
  jazzcashNumber: string;
  bankName: string;
  bankAccountTitle: string;
  bankAccountNumber: string;
}

export const DEFAULT_OFFICIAL_PAYMENT_ACCOUNTS: OfficialPaymentAccounts = {
  easypaisaNumber: '03125007782',
  jazzcashNumber: '03145654722',
  bankName: '',
  bankAccountTitle: 'PRO RIDER AI',
  bankAccountNumber: '',
};

export function formatPkAccountNumber(raw: string): string {
  const clean = String(raw || '').trim();
  const digits = clean.replace(/[^0-9]/g, '');
  if (/^03\d{9}$/.test(digits)) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return clean;
}

export function resolvePaymentAccounts(config?: PublicConfig | null): OfficialPaymentAccounts {
  let cached: Partial<PublicConfig> | null = null;
  try {
    const raw = localStorage.getItem('pr_cached_public_config');
    if (raw) cached = JSON.parse(raw);
  } catch {
    cached = null;
  }

  const pickNonEmpty = (...vals: Array<string | undefined | null>): string => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };

  const ui = config?.uiControls;
  const cachedUi = cached?.uiControls;

  return {
    easypaisaNumber:
      pickNonEmpty(
        config?.paymentAccounts?.easypaisaNumber,
        ui?.easypaisaNumber,
        cached?.paymentAccounts?.easypaisaNumber,
        cachedUi?.easypaisaNumber
      ) || DEFAULT_OFFICIAL_PAYMENT_ACCOUNTS.easypaisaNumber,
    jazzcashNumber:
      pickNonEmpty(
        config?.paymentAccounts?.jazzcashNumber,
        ui?.jazzcashNumber,
        cached?.paymentAccounts?.jazzcashNumber,
        cachedUi?.jazzcashNumber
      ) || DEFAULT_OFFICIAL_PAYMENT_ACCOUNTS.jazzcashNumber,
    bankName: pickNonEmpty(
      config?.paymentAccounts?.bankName,
      ui?.bankName,
      cached?.paymentAccounts?.bankName,
      cachedUi?.bankName
    ),
    bankAccountTitle:
      pickNonEmpty(
        config?.paymentAccounts?.bankAccountTitle,
        ui?.bankAccountTitle,
        cached?.paymentAccounts?.bankAccountTitle,
        cachedUi?.bankAccountTitle
      ) || DEFAULT_OFFICIAL_PAYMENT_ACCOUNTS.bankAccountTitle,
    bankAccountNumber: pickNonEmpty(
      config?.paymentAccounts?.bankAccountNumber,
      ui?.bankAccountNumber,
      cached?.paymentAccounts?.bankAccountNumber,
      cachedUi?.bankAccountNumber
    ),
  };
}

export function useOfficialPaymentAccounts(config?: PublicConfig | null): OfficialPaymentAccounts {
  const [accounts, setAccounts] = useState<OfficialPaymentAccounts>(() => resolvePaymentAccounts(config));

  useEffect(() => {
    setAccounts(resolvePaymentAccounts(config));
  }, [config]);

  useEffect(() => {
    const sync = () => setAccounts(resolvePaymentAccounts(config));
    window.addEventListener('pr:apply-local-config', sync);
    window.addEventListener('pr:refresh-config', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pr:apply-local-config', sync);
      window.removeEventListener('pr:refresh-config', sync);
      window.removeEventListener('storage', sync);
    };
  }, [config]);

  return accounts;
}
