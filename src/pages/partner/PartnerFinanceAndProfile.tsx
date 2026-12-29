import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Fuel,
  Globe,
  HelpCircle,
  ImagePlus,
  Info,
  Landmark,
  Lock,
  LogOut,
  Moon,
  Palette,
  Plus,
  QrCode,
  Route,
  ScanLine,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  User as UserIcon,
  UserCheck,
  Users,
  Wallet as WalletIcon,
  X,
  Zap,
} from 'lucide-react';
import { CaptainTierProgressBar } from '../../components/CaptainTierProgressBar';
import { DocumentCameraScannerModal, type DocumentOcrResult } from '../../components/DocumentCameraScannerModal';
import {
  DrawerBellPicker,
  DrawerSubPageContent,
  type DrawerPageId,
} from '../../components/DrawerSubScreens';
import { DriverQrStickerModal } from '../../components/DriverQrStickerModal';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import { apiRequest, isBackendOfflineError, isNotFoundOrOfflineError } from '../../utils/api';
import { compressAndReadUploadFile } from '../../utils/imageUpload';
import { formatPkAccountNumber, useOfficialPaymentAccounts } from '../../utils/paymentAccounts';
import { downloadWalletReceiptPdf, downloadWalletStatementPdf } from '../../utils/pdfGenerator';
import { navigateApp, switchToPortal, useInAppBackHandler } from '../../utils/inAppHistory';
import type { RideBellSoundId } from '../../utils/rideBell';
import type {
  Language,
  PartnerDocument,
  PartnerProfile,
  ShowcaseGalleryItem,
  User,
  WalletTransaction,
} from '../../types';

// Screens 24 & 25: Driver Earnings & Driver Wallet (Strictly separated from Passenger wallet!)
export const PartnerFinanceView: React.FC<{
  mode: 'earnings' | 'wallet';
  partnerName: string;
  userPhone?: string;
  lang?: Language;
  earnings: {
    grossEarnings: number;
    totalCommission: number;
    netEarnings: number;
    availableBalancePkr: number;
    minRequiredWalletPkr?: number;
    instantCommissionPct?: number;
    commissionDeductionMode?: string;
    pendingSettlementsPkr: number;
    paidWithdrawalsPkr: number;
    completedTrips: any[];
    transactions: WalletTransaction[];
  };
  onRefresh: () => Promise<void>;
}> = ({ mode, partnerName, userPhone, lang = 'en', earnings, onRefresh }) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const { submitWalletTopupRequestInFirestore } = useFirebase();
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [showAllTxs, setShowAllTxs] = useState(false);
  const [topupAmount, setTopupAmount] = useState('1000');
  const [topupMethod, setTopupMethod] = useState<'jazzcash' | 'easypaisa' | 'bank_transfer'>('jazzcash');
  const [tidRef, setTidRef] = useState('');
  const [topupNote, setTopupNote] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState('1000');
  const [withdrawMethod, setWithdrawMethod] = useState<'bank_transfer' | 'jazzcash' | 'easypaisa'>('bank_transfer');
  const [accountDetails, setAccountDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const paymentAccounts = useOfficialPaymentAccounts();

  const handleSelectProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file);
      setProofDataUrl(dataUrl);
      setProofFileName(fileName);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not read receipt image.', 'رسید کی تصویر پڑھی نہیں جا سکی۔'));
    } finally {
      e.target.value = '';
    }
  };

  const handleTopup = async (e: React.FormEvent): Promise<boolean> => {
    e.preventDefault();
    const cleanTid = tidRef.trim();
    if (cleanTid.length < 2) {
      toast.warning(
        tr(
          lang,
          'Please enter the payment Transaction ID (TID) for Admin verification.',
          'ایڈمن کی تصدیق کے لیے ادائیگی کی ٹرانزیکشن آئی ڈی (TID) درج کریں۔'
        )
      );
      return false;
    }
    const amt = Number(topupAmount);
    setBusy(true);
    let sqlTxId: string | undefined;
    let submittedViaServer = false;
    try {
      try {
        const res = await apiRequest<{ id?: string; txRef: string; amountPkr: number }>('/api/partner/wallet/topup', {
          method: 'POST',
          role: 'partner',
          body: {
            amountPkr: amt,
            method: topupMethod,
            tidRef: cleanTid,
            note: topupNote.trim(),
            proofDataUrl,
          },
        });
        sqlTxId = res?.id;
        submittedViaServer = true;
      } catch (apiErr: any) {
        if (!isNotFoundOrOfflineError(apiErr)) {
          throw apiErr;
        }
      }

      const cloudId = await submitWalletTopupRequestInFirestore({
        role: 'partner',
        userName: partnerName,
        userPhone,
        amountPkr: amt,
        method: topupMethod,
        tidRef: cleanTid,
        note: topupNote.trim(),
        proofDataUrl,
        requestId: sqlTxId,
      }).catch(() => null);

      if (!submittedViaServer && !cloudId) {
        throw new Error(
          tr(
            lang,
            'Could not submit top-up request. Please verify your internet or Google sign-in.',
            'ٹاپ اپ درخواست جمع نہیں ہو سکی، براہِ کرم انٹرنیٹ یا لاگ اِن چیک کریں۔'
          )
        );
      }

      toast.success(
        tr(
          lang,
          `Top-up request for Rs. ${amt.toLocaleString()} (TID: ${cleanTid}) sent to Super Admin for verification.`,
          `Rs. ${amt.toLocaleString()} کی ٹاپ اپ درخواست (TID: ${cleanTid}) تصدیق کے لیے سپر ایڈمن کو بھیج دی گئی ہے۔ منظوری پر بیلنس شامل ہو جائے گا۔`
        )
      );
      setTidRef('');
      setTopupNote('');
      setProofDataUrl('');
      setProofFileName('');
      await onRefresh();
      return true;
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Wallet top-up request failed.', 'والیٹ ریچارج درخواست ناکام ہو گئی۔'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent): Promise<boolean> => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ txRef: string }>('/api/partner/wallet/withdraw', {
        method: 'POST',
        role: 'partner',
        body: {
          amountPkr: Number(withdrawAmount),
          method: withdrawMethod,
          accountDetails,
        },
      });
      toast.success(
        tr(
          lang,
          `Withdrawal request submitted (${res.txRef}) for Admin settlement.`,
          `رقم نکلوانے کی درخواست (${res.txRef}) ایڈمن کو بھیج دی گئی ہے۔`
        )
      );
      setAccountDetails('');
      await onRefresh();
      return true;
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Withdrawal request failed.', 'رقم نکلوانے کی درخواست ناکام ہو گئی۔'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const latestTopupTx = earnings.transactions.find(
    (tx) => String(tx.type || '').toLowerCase().includes('topup') || String(tx.tx_ref || '').startsWith('TOP-')
  );
  const displayedTransactions = showAllTxs ? earnings.transactions : earnings.transactions.slice(0, 6);

  return (
    <div className="space-y-5 max-w-2xl mx-auto w-full min-w-0 pb-24 md:pb-8">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-ds-text'}`}>
          {mode === 'earnings' ? tr(lang, 'Earnings', 'آمدنی') : tr(lang, 'Wallet', 'والیٹ')}
        </h2>
        <button
          type="button"
          onClick={() => {
            downloadWalletStatementPdf(
              partnerName,
              'Pro Partner',
              earnings.availableBalancePkr,
              earnings.transactions
            );
            toast.info(tr(lang, 'Wallet statement PDF downloaded.', 'والیٹ اسٹیٹمنٹ پی ڈی ایف ڈاؤن لوڈ ہو گئی۔'));
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
            isDark
              ? 'bg-ds-obsidian-soft border border-zinc-800 text-zinc-300 hover:text-white hover:border-ds-gold/40'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-ds-gold" />
          <span>{tr(lang, 'PDF Statement', 'اسٹیٹمنٹ پی ڈی ایف')}</span>
        </button>
      </div>

      {/* Available Balance Card (Obsidian & Gold Luxury — Matching Passenger Wallet) */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-[#1A1713] via-[#121110] to-[#0A0A0C] border border-ds-gold/35 shadow-xl text-white relative overflow-hidden">
        <div className="absolute top-0 right-0 w-48 h-48 bg-ds-gold/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-[#D4AF37]/80 font-medium">
              {tr(lang, 'Available Balance', 'دستیاب بیلنس')}
            </span>
            <div className="w-6 h-6 rounded-md border border-ds-gold/30 flex items-center justify-center text-ds-2xs font-serif text-ds-gold">
              PR
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-display text-4xl sm:text-5xl font-black text-white tracking-tight tabular-nums">
              Rs. {earnings.availableBalancePkr.toLocaleString()}
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-ds-2xs font-semibold bg-ds-gold/15 border border-ds-gold/30 text-ds-gold-bright">
              <span className="w-1.5 h-1.5 rounded-full bg-ds-gold-bright" />
              <span>PRO RIDER · {tr(lang, 'Driver Mode', 'ڈرائیور موڈ')}</span>
            </div>
          </div>

          <div className="border-t border-zinc-800/80 pt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Gross Fares', 'کل کرایہ')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-zinc-200 mt-0.5 tabular-nums">
                Rs. {earnings.grossEarnings.toLocaleString()}
              </div>
            </div>
            <div className="border-x border-zinc-800/80">
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Commission', 'کمیشن')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
                Rs. {earnings.totalCommission.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Net Earnings', 'خالص آمدنی')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-emerald-400 mt-0.5 tabular-nums">
                Rs. {earnings.netEarnings.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions (Add Money, Withdraw, History) */}
      <div>
        <h3 className={`text-xs font-bold uppercase tracking-wider mb-2.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
          {tr(lang, 'Quick Actions', 'فوری اقدامات')}
        </h3>
        <div className="grid grid-cols-3 gap-3">
          {/* Add Money */}
          <button
            type="button"
            onClick={() => setShowTopupModal(true)}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl bg-ds-gold/15 border border-ds-gold/30 flex items-center justify-center text-ds-gold">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'Add Money', 'رقم شامل')}</span>
          </button>

          {/* Withdraw */}
          <button
            type="button"
            onClick={() => setShowWithdrawModal(true)}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${
              isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-ds-text'
            }`}>
              <ArrowUp className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'Withdraw', 'نکلوائیں')}</span>
          </button>

          {/* History */}
          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('driver-wallet-history-section');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${
              isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-ds-text'
            }`}>
              <Clock className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'History', 'ہسٹری')}</span>
          </button>
        </div>
      </div>

      {/* Latest Top-Up Status Pill (Only if pending or recent) */}
      {latestTopupTx && latestTopupTx.status === 'pending' && (
        <div className="rounded-2xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2.5 bg-amber-50 border-amber-300 text-amber-950">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-amber-600" />
            <span className="font-bold truncate">
              {tr(lang, 'Pending Admin Verification', 'ایڈمن کی تصدیق کا منتظر ہے')} · {latestTopupTx.tx_ref}
            </span>
          </div>
          <span className="font-mono font-extrabold shrink-0">
            Rs. {Number(latestTopupTx.amount_pkr).toLocaleString()}
          </span>
        </div>
      )}

      {/* Recent Transactions (Clean Mobile Card List) */}
      <div id="driver-wallet-history-section" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Recent Transactions', 'حالیہ ٹرانزیکشنز')}
          </h3>
          {earnings.transactions.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllTxs((v) => !v)}
              className="text-xs text-ds-gold font-semibold hover:underline"
            >
              {showAllTxs ? tr(lang, 'Show less', 'کم دیکھیں') : tr(lang, 'View all', 'سب دیکھیں')}
            </button>
          )}
        </div>

        <div
          className={`rounded-2xl border divide-y overflow-hidden ${
            isDark
              ? 'bg-ds-obsidian-soft border-zinc-800/80 divide-zinc-800/60'
              : 'bg-white border-zinc-200 divide-zinc-100 shadow-xs'
          }`}
        >
          {displayedTransactions.length > 0 ? (
            displayedTransactions.map((tx) => {
              const txTypeLower = String(tx.type || '').toLowerCase();
              const isCredit =
                txTypeLower === 'credit' ||
                txTypeLower.includes('topup') ||
                txTypeLower.includes('earning') ||
                txTypeLower.includes('bonus');
              const statusLabel =
                tx.status === 'confirmed'
                  ? tr(lang, 'Approved', 'منظور')
                  : tx.status === 'pending'
                  ? tr(lang, 'Pending', 'زیر التواء')
                  : tr(lang, 'Rejected', 'مسترد');
              return (
                <div key={tx.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        isCredit ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                      }`}
                    >
                      {isCredit ? <ArrowDown className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${isDark ? 'text-zinc-200' : 'text-zinc-900'}`}>
                        {tx.description || (isCredit ? tr(lang, 'Wallet Credit', 'والیٹ کریڈٹ') : tr(lang, 'Commission / Payout', 'کمیشن / ادائیگی'))}
                      </div>
                      <div className="text-ds-2xs text-zinc-500 truncate">
                        {(tx.payment_method || tx.type || 'WALLET').toUpperCase()} · {tx.tx_ref}
                      </div>
                      {tx.admin_note && (
                        <div className="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">
                          {tx.admin_note}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <div
                      className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                        isCredit ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {isCredit ? '+' : '-'} Rs. {Number(tx.amount_pkr).toLocaleString()}
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="text-ds-2xs text-zinc-500 capitalize">{statusLabel}</span>
                      {(isCredit || tx.status === 'confirmed') && (
                        <button
                          type="button"
                          onClick={() => {
                            downloadWalletReceiptPdf({
                              txRef: tx.tx_ref,
                              tidRef: tx.tid_ref,
                              userName: partnerName,
                              roleLabel: 'Partner',
                              amountPkr: Number(tx.amount_pkr || 0),
                              method: tx.payment_method || 'wallet',
                              status: tx.status,
                              description: tx.description,
                              adminNote: tx.admin_note,
                              reviewedBy: tx.reviewed_by,
                              dateIso: tx.created_at,
                            });
                            toast.success(tr(lang, 'Official receipt PDF downloaded.', 'آفیشل رسید پی ڈی ایف ڈاؤن لوڈ ہو گئی۔'));
                          }}
                          className="px-2 py-0.5 rounded-md border border-ds-gold/50 bg-ds-gold/15 text-[10px] font-extrabold text-ds-gold hover:bg-ds-gold/25"
                        >
                          {tr(lang, 'Receipt', 'رسید')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-6 text-center space-y-1">
              <Clock className="w-6 h-6 text-zinc-500 mx-auto opacity-60" />
              <p className="text-xs text-zinc-500">
                {tr(lang, 'No transactions yet. Use Add Funds to top up.', 'ابھی تک کوئی لین دین ریکارڈ نہیں ہوا۔')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Primary Gold CTA: + Add Funds to Wallet */}
      <button
        type="button"
        onClick={() => setShowTopupModal(true)}
        className="w-full h-12 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 active:scale-[0.98] transition-transform"
      >
        <Plus className="w-4 h-4 text-black stroke-[3]" />
        <span>{tr(lang, 'Add Funds to Wallet', 'والیٹ میں رقم شامل کریں')}</span>
      </button>

      {/* Top-up Modal / Sheet (Slide Over) */}
      <AnimatePresence>
        {showTopupModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              transition={{ duration: 0.25 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto ${
                isDark ? 'bg-ds-obsidian-soft border-ds-gold/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-ds-gold/20 flex items-center justify-center text-ds-gold">
                    <WalletIcon className="w-4 h-4" />
                  </div>
                  <h3 className="font-display font-bold text-base">
                    {tr(lang, 'Add Funds to Wallet', 'والیٹ میں رقم شامل کریں')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTopupModal(false)}
                  className={`p-1 rounded-full ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-800'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  const ok = await handleTopup(e);
                  if (ok) setShowTopupModal(false);
                }}
                className="space-y-4"
              >
                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-500">
                    {tr(lang, 'Quick Amount (PKR)', 'فوری رقم')}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[500, 1000, 3000, 5000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopupAmount(String(amt))}
                        className={`py-2 rounded-xl border text-xs font-mono font-bold transition-colors ${
                          Number(topupAmount) === amt
                            ? 'bg-ds-gold-soft border-ds-gold-soft text-black shadow-sm'
                            : isDark
                            ? 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                            : 'bg-zinc-100 border-zinc-200 text-zinc-700'
                        }`}
                      >
                        +{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      {tr(lang, 'Amount (PKR)', 'رقم (پاکستانی روپے)')}
                    </label>
                    <input
                      type="number"
                      min={100}
                      max={250000}
                      required
                      value={topupAmount}
                      onChange={(e) => setTopupAmount(e.target.value)}
                      className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      {tr(lang, 'Payment Channel', 'ادائیگی کا ذریعہ')}
                    </label>
                    <select
                      value={topupMethod}
                      onChange={(e) => setTopupMethod(e.target.value as any)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    >
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">EasyPaisa</option>
                      <option value="bank_transfer">Bank Transfer / Raast</option>
                    </select>
                  </div>
                </div>

                {/* Official Payment Account Badge */}
                <div className="rounded-xl bg-[#1A1813] border border-ds-gold/40 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                  <div className="font-bold text-ds-gold-soft">
                    {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
                  </div>
                  <div className="font-mono text-xs space-y-0.5">
                    <div>
                      EasyPaisa: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.easypaisaNumber)}</strong>
                    </div>
                    <div>
                      JazzCash: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.jazzcashNumber)}</strong>
                    </div>
                    {topupMethod === 'bank_transfer' && (
                      <div>
                        {tr(lang, 'Bank:', 'بینک:')}{' '}
                        {paymentAccounts.bankAccountNumber ? (
                          <strong className="text-emerald-300">
                            {paymentAccounts.bankName ? `${paymentAccounts.bankName} · ` : ''}
                            {paymentAccounts.bankAccountNumber} ({paymentAccounts.bankAccountTitle})
                          </strong>
                        ) : (
                          <span className="text-amber-300">
                            {tr(lang, 'Use EasyPaisa / JazzCash above or ask Admin.', 'اوپر دیے گئے EasyPaisa / JazzCash پر بھیجیں یا ایڈمن سے بینک تفصیل لیں۔')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">
                    {tr(lang, 'Transaction ID / TID Reference *', 'ٹرانزیکشن آئی ڈی (TID) *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={tidRef}
                    onChange={(e) => setTidRef(e.target.value)}
                    placeholder={tr(lang, 'e.g. 09451288321', 'مثال: 09451288321')}
                    className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      {tr(lang, 'Short Note (Optional)', 'مختصر نوٹ (اختیاری)')}
                    </label>
                    <input
                      type="text"
                      value={topupNote}
                      onChange={(e) => setTopupNote(e.target.value)}
                      placeholder={tr(lang, 'Sender name / account', 'بھیجنے والے کا نام')}
                      className={`w-full px-3 py-2 rounded-xl border text-xs ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      {tr(lang, 'Receipt Screenshot (Optional)', 'رسید کا اسکرین شاٹ (اختیاری)')}
                    </label>
                    <input
                      ref={proofInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleSelectProof}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => proofInputRef.current?.click()}
                      className={`w-full px-3 py-2 rounded-xl border border-dashed text-xs font-semibold flex items-center justify-center gap-1.5 truncate ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-zinc-50 border-zinc-300 text-zinc-700'
                      }`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                      <span className="truncate">
                        {proofFileName || tr(lang, 'Upload Slip', 'رسید اپلوڈ کریں')}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-black font-extrabold text-xs shadow-md disabled:opacity-50"
                >
                  {busy
                    ? tr(lang, 'Submitting...', 'درخواست بھیجی جا رہی ہے...')
                    : tr(lang, 'Submit Top-Up for Admin Approval', 'تصدیق کے لیے ٹاپ اپ جمع کریں')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Withdraw Modal / Sheet (Slide Over) */}
      <AnimatePresence>
        {showWithdrawModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              transition={{ duration: 0.25 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto ${
                isDark ? 'bg-ds-obsidian-soft border-ds-gold/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-ds-gold/20 flex items-center justify-center text-ds-gold">
                    <Landmark className="w-4 h-4" />
                  </div>
                  <h3 className="font-display font-bold text-base">
                    {tr(lang, 'Withdraw Funds', 'رقم نکلوائیں')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  className={`p-1 rounded-full ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-800'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-xs flex justify-between gap-2 flex-wrap text-zinc-500">
                <span>
                  {tr(lang, 'Pending:', 'زیر التواء:')}{' '}
                  <strong className={`font-mono ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                    Rs. {earnings.pendingSettlementsPkr.toLocaleString()}
                  </strong>
                </span>
                <span>
                  {tr(lang, 'Paid Out:', 'ادا شدہ:')}{' '}
                  <strong className="font-mono text-emerald-500">
                    Rs. {earnings.paidWithdrawalsPkr.toLocaleString()}
                  </strong>
                </span>
              </div>

              <form
                onSubmit={async (e) => {
                  const ok = await handleWithdraw(e);
                  if (ok) setShowWithdrawModal(false);
                }}
                className="space-y-4"
              >
                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">
                    {tr(lang, 'Amount (Min Rs. 500)', 'رقم (کم از کم 500 روپے)')}
                  </label>
                  <input
                    type="number"
                    min={500}
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">
                    {tr(lang, 'Payout Method', 'ادائیگی کا طریقہ')}
                  </label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value as any)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                    }`}
                  >
                    <option value="bank_transfer">{tr(lang, 'Bank IBAN Transfer', 'بینک آئی بی اے این ٹرانسفر')}</option>
                    <option value="jazzcash">{tr(lang, 'JazzCash', 'جاز کیش')}</option>
                    <option value="easypaisa">{tr(lang, 'EasyPaisa', 'ایزی پیسہ')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">
                    {tr(lang, 'Account / IBAN / Mobile *', 'اکاؤنٹ / آئی بی اے این / موبائل نمبر *')}
                  </label>
                  <input
                    required
                    value={accountDetails}
                    onChange={(e) => setAccountDetails(e.target.value)}
                    placeholder="PKXX... or 03XXXXXXXXX"
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                    }`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || earnings.availableBalancePkr < 500}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-black font-extrabold text-xs shadow-md disabled:opacity-50"
                >
                  {busy
                    ? tr(lang, 'Submitting...', 'درخواست بھیجی جا رہی ہے...')
                    : tr(lang, 'Submit Withdrawal Request', 'ودڈرال درخواست جمع کریں')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

const DOC_FRIENDLY_LABELS: Record<PartnerDocument['doc_type'], { en: string; ur: string; sensitive?: boolean }> = {
  profile_photo: { en: 'Driver Selfie', ur: 'ڈرائیور سیلفی' },
  vehicle_photo: { en: 'Vehicle Photo', ur: 'گاڑی کی تصویر' },
  cnic_front: { en: 'CNIC Front', ur: 'شناختی کارڈ فرنٹ', sensitive: true },
  cnic_back: { en: 'CNIC Back', ur: 'شناختی کارڈ بیک', sensitive: true },
  driving_licence: { en: 'Licence Front', ur: 'لائسنس فرنٹ', sensitive: true },
  driving_licence_back: { en: 'Licence Back', ur: 'لائسنس بیک', sensitive: true },
  vehicle_registration: { en: 'Vehicle Book Front', ur: 'گاڑی کاپی فرنٹ', sensitive: true },
  vehicle_registration_back: { en: 'Vehicle Book Back', ur: 'گاڑی کاپی بیک', sensitive: true },
  character_certificate: { en: 'Police Character Cert', ur: 'پولیس کریکٹر سرٹیفیکیٹ', sensitive: true },
};

const DOC_SLOTS_ORDER: PartnerDocument['doc_type'][] = [
  'profile_photo',
  'vehicle_photo',
  'cnic_front',
  'cnic_back',
  'driving_licence',
  'driving_licence_back',
  'vehicle_registration',
  'vehicle_registration_back',
  'character_certificate',
];

// Screen 30: Pro Partner Clean Profile (Matched to Passenger Mode) + Compact Documents Mini-Cards Vault
export const PartnerProfileView: React.FC<{
  user: User;
  profile: PartnerProfile;
  documents: PartnerDocument[];
  tripsCount?: number;
  lang?: Language;
  unreadNotifications?: number;
  bellSound?: RideBellSoundId;
  onChangeBellSound?: (b: RideBellSoundId) => void;
  walletBalancePkr?: number;
  aiEnabled?: boolean;
  onOpenWalletTab?: () => void;
  onOpenNotifications?: () => void;
  onOpenSupport?: () => void;
  onOpenDocsTab?: () => void;
  onOpenVehicleTab?: () => void;
  onOpenRoutesTab?: () => void;
  onNavigateRoute?: (path: string) => void;
  onChangeLang?: (l: Language) => void;
  onUpdated: (u: User) => void;
  onProfileUpdated: (p: PartnerProfile) => void;
  onLocalDocumentSaved?: (doc: PartnerDocument) => void;
  onToggleDocVisibility?: (docType: PartnerDocument['doc_type'], isPublic: boolean) => Promise<void> | void;
  onRefresh: () => Promise<void>;
  onSwitchToPassenger?: () => void;
  onLogout: () => void;
}> = ({
  user,
  profile,
  documents,
  tripsCount = 0,
  lang = 'en',
  unreadNotifications = 0,
  bellSound = 'soft_gold',
  onChangeBellSound,
  walletBalancePkr = 0,
  aiEnabled = false,
  onOpenWalletTab,
  onOpenNotifications,
  onOpenSupport,
  onOpenDocsTab,
  onOpenVehicleTab,
  onOpenRoutesTab,
  onNavigateRoute,
  onChangeLang,
  onUpdated,
  onProfileUpdated,
  onLocalDocumentSaved,
  onToggleDocVisibility,
  onRefresh,
  onSwitchToPassenger,
  onLogout,
}) => {
  const { firebaseUser, syncPartnerDocument } = useFirebase();
  const { themeId, setThemeId, isDark, layoutConfig, driverHomeStyle } = useTheme();
  const isProExpressCaptain = driverHomeStyle === 'pro_express';
  const useMidnightBanner = layoutConfig?.profileHeaderStyle !== 'classic';
  const toast = useToast();
  const [drawerPage, setDrawerPage] = useState<DrawerPageId>('main');
  const [scannerDocType, setScannerDocType] = useState<PartnerDocument['doc_type'] | null>(null);

  const defaultHandle =
    (user.full_name || 'partner')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 20) || 'driver';

  const [fullName, setFullName] = useState(user.full_name || '');
  const [handle, setHandle] = useState(profile.handle || defaultHandle);
  const [bio, setBio] = useState(
    profile.bio ||
      `${profile.vehicle_name || 'Verified Transport Partner'} · ${profile.operating_city || user.city || 'Islamabad'}`
  );
  const [whatsapp, setWhatsapp] = useState(/^[GER]-/i.test(user.whatsapp || '') ? '' : user.whatsapp || '');
  const [city, setCity] = useState(user.city || profile.operating_city || 'Islamabad');
  const [operatingArea, setOperatingArea] = useState(user.operating_area || '');

  const profilePhotoDoc = documents.find((d) => d.doc_type === 'profile_photo');
  const vehiclePhotoDoc = documents.find((d) => d.doc_type === 'vehicle_photo');

  const [coverPhotoUrl, setCoverPhotoUrl] = useState(profile.cover_photo_url || '');
  const [coverIsPublic, setCoverIsPublic] = useState(profile.cover_is_public !== 0);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || profilePhotoDoc?.file_data_url || '');
  const [avatarIsPublic, setAvatarIsPublic] = useState(
    typeof profile.avatar_is_public === 'number' ? profile.avatar_is_public === 1 : true
  );
  const [profilePublished, setProfilePublished] = useState(profile.profile_published === 1);
  const [gallery, setGallery] = useState<ShowcaseGalleryItem[]>(
    Array.isArray(profile.showcase_gallery) ? profile.showcase_gallery : []
  );

  const [editingOpen, setEditingOpen] = useState(false);
  const [subScreen, setSubScreen] = useState<
    | 'main'
    | 'edit_profile'
    | 'rides_settings'
    | 'privacy_ai'
    | 'app_settings'
    | 'my_car'
    | 'documents'
    | 'qr_sticker'
    | 'about'
    | 'instant_booking'
    | 'ride_sharing'
    | 'fuel_sharing'
    | 'privacy'
    | 'ai_toggle'
    | 'system_toggle'
    | 'themes'
    | 'effects'
    | 'mapping_settings'
    | 'want_rides'
    | 'dont_want_rides'
    | 'delete_account'
  >('main');
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [activeDocType, setActiveDocType] = useState<PartnerDocument['doc_type'] | null>(null);
  const [activeMediaBox, setActiveMediaBox] = useState<
    { kind: 'cover' } | { kind: 'gallery'; item: ShowcaseGalleryItem } | null
  >(null);
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const docSlotInputRef = useRef<HTMLInputElement | null>(null);
  const pendingDocSlotRef = useRef<PartnerDocument['doc_type']>('cnic_front');

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [subScreen, drawerPage]);

  useInAppBackHandler(subScreen !== 'main', () => {
    setSubScreen('main');
  });

  useInAppBackHandler(drawerPage !== 'main', () => {
    setDrawerPage(drawerPage === 'bell' ? 'settings' : 'main');
  });

  useInAppBackHandler(docsModalOpen, () => {
    setDocsModalOpen(false);
  });

  useInAppBackHandler(qrModalOpen, () => {
    setQrModalOpen(false);
  });

  useInAppBackHandler(editingOpen, () => {
    setEditingOpen(false);
  });

  useInAppBackHandler(previewOpen, () => {
    setPreviewOpen(false);
  });

  useInAppBackHandler(Boolean(activeDocType), () => {
    setActiveDocType(null);
  });

  useInAppBackHandler(Boolean(activeMediaBox), () => {
    setActiveMediaBox(null);
  });

  useInAppBackHandler(Boolean(scannerDocType), () => {
    setScannerDocType(null);
  });

  const resolvedAvatar = avatarUrl || profilePhotoDoc?.file_data_url || '';
  const resolvedCover = coverPhotoUrl || vehiclePhotoDoc?.file_data_url || '';
  const uploadedDocsCount = DOC_SLOTS_ORDER.filter((tKey) =>
    Boolean(documents.find((d) => d.doc_type === tKey)?.file_data_url)
  ).length;
  const approvedDocsCount = documents.filter((d) => d.status === 'approved').length;

  const persistShowcase = async (overrides?: {
    fullName?: string;
    handle?: string;
    bio?: string;
    coverPhotoUrl?: string;
    coverIsPublic?: boolean;
    avatarUrl?: string;
    avatarIsPublic?: boolean;
    profilePublished?: boolean;
    showcaseGallery?: ShowcaseGalleryItem[];
  }) => {
    const nextFullName = overrides?.fullName ?? fullName;
    const nextHandle = (overrides?.handle ?? handle).replace(/^@+/, '');
    const nextBio = overrides?.bio ?? bio;
    const nextCoverUrl = overrides?.coverPhotoUrl ?? coverPhotoUrl;
    const nextCoverPublic = overrides?.coverIsPublic ?? coverIsPublic;
    const nextAvatarUrl = overrides?.avatarUrl ?? avatarUrl;
    const nextAvatarPublic = overrides?.avatarIsPublic ?? avatarIsPublic;
    const nextPublished = overrides?.profilePublished ?? profilePublished;
    const nextGallery = overrides?.showcaseGallery ?? gallery;

    const optimisticProfile: PartnerProfile = {
      ...profile,
      handle: nextHandle,
      bio: nextBio,
      cover_photo_url: nextCoverUrl,
      cover_is_public: nextCoverPublic ? 1 : 0,
      avatar_url: nextAvatarUrl,
      avatar_is_public: nextAvatarPublic ? 1 : 0,
      profile_published: nextPublished ? 1 : 0,
      profile_template: profile.profile_template || 'obsidian_gold',
      showcase_gallery: nextGallery,
    };
    onProfileUpdated(optimisticProfile);

    try {
      const res = await apiRequest<{ user: User; partnerProfile: PartnerProfile }>('/api/partner/showcase', {
        method: 'PUT',
        role: 'partner',
        body: {
          fullName: nextFullName,
          handle: nextHandle,
          bio: nextBio,
          coverPhotoUrl: nextCoverUrl,
          coverIsPublic: nextCoverPublic,
          avatarUrl: nextAvatarUrl,
          avatarIsPublic: nextAvatarPublic,
          profilePublished: nextPublished,
          profileTemplate: profile.profile_template || 'obsidian_gold',
          showcaseGallery: nextGallery,
        },
      });
      if (res.user) onUpdated(res.user);
      if (res.partnerProfile) onProfileUpdated(res.partnerProfile);
    } catch (err: any) {
      if (!isBackendOfflineError(err)) {
        toast.error(err?.message || tr(lang, 'Could not sync showcase to server.', 'سرور سے پروفائل سنک نہیں ہو سکی۔'));
      }
    }
  };

  const persistCapturedDoc = async (
    docType: PartnerDocument['doc_type'],
    dataUrl: string,
    fileName: string,
    ocrData?: DocumentOcrResult | null
  ) => {
    setBusySlot(docType);
    try {
      const existing = documents.find((d) => d.doc_type === docType);
      const defaultPublic = docType === 'profile_photo' || docType === 'vehicle_photo';
      const isPublic = existing ? existing.is_public === 1 : defaultPublic;

      const localDoc: PartnerDocument = {
        id: existing?.id || `DOC-${Date.now()}`,
        partner_id: profile.user_id,
        doc_type: docType,
        file_name: fileName,
        file_data_url: dataUrl,
        status: 'pending',
        expiry_date: existing?.expiry_date || '',
        review_notes: '',
        is_public: isPublic ? 1 : 0,
        uploaded_at: new Date().toISOString(),
      };
      onLocalDocumentSaved?.(localDoc);

      if (docType === 'profile_photo') {
        setAvatarUrl(dataUrl);
        await persistShowcase({ avatarUrl: dataUrl });
      }

      if (ocrData) {
        const nextFullName = ocrData.fullName || fullName;
        if (ocrData.fullName && (!fullName || docType === 'cnic_front')) {
          setFullName(ocrData.fullName);
          onUpdated({ ...user, full_name: ocrData.fullName });
        }
        const mergedProfile: PartnerProfile = {
          ...profile,
          father_name: ocrData.fatherName || profile.father_name || '',
          cnic_number: ocrData.cnicNumber || profile.cnic_number || '',
          cnic_issue_date: ocrData.cnicIssueDate || profile.cnic_issue_date || '',
          cnic_expiry: ocrData.cnicExpiry || profile.cnic_expiry || '',
          licence_number: ocrData.licenceNumber || profile.licence_number || '',
          licence_expiry: ocrData.licenceExpiry || profile.licence_expiry || '',
          vehicle_number: ocrData.vehicleNumber
            ? String(ocrData.vehicleNumber).toUpperCase()
            : profile.vehicle_number || '',
          vehicle_name: ocrData.vehicleName || profile.vehicle_name || '',
          owner_name: ocrData.ownerName || profile.owner_name || '',
          tax_paid_status: ocrData.taxPaidStatus || profile.tax_paid_status || '',
          tax_due_date: ocrData.taxDueDate || profile.tax_due_date || '',
        };
        onProfileUpdated(mergedProfile);
        await apiRequest('/api/partner/registration', {
          method: 'PUT',
          role: 'partner',
          body: {
            fullName: nextFullName,
            fatherName: mergedProfile.father_name,
            cnicNumber: mergedProfile.cnic_number,
            cnicIssueDate: mergedProfile.cnic_issue_date,
            cnicExpiry: mergedProfile.cnic_expiry,
            licenceNumber: mergedProfile.licence_number,
            licenceExpiry: mergedProfile.licence_expiry,
            vehicleName: mergedProfile.vehicle_name,
            vehicleNumber: mergedProfile.vehicle_number,
            ownerName: mergedProfile.owner_name,
            taxPaidStatus: mergedProfile.tax_paid_status,
            taxDueDate: mergedProfile.tax_due_date,
          },
        }).catch(() => {});
      }

      try {
        const res = await apiRequest<{ document?: PartnerDocument }>('/api/partner/documents', {
          method: 'POST',
          role: 'partner',
          body: { docType, fileName, fileDataUrl: dataUrl, isPublic },
        });
        if (res.document) onLocalDocumentSaved?.(res.document);
      } catch (apiErr) {
        if (!isBackendOfflineError(apiErr)) throw apiErr;
      }

      if (firebaseUser) {
        await syncPartnerDocument({
          docType,
          fileName,
          fileDataUrl: dataUrl,
          expiryDate: existing?.expiry_date || '',
          isPublic,
          fallbackName: ocrData?.fullName || fullName || user.full_name || 'Pro Partner',
          fallbackCity: profile.operating_city || city || 'Islamabad',
          fallbackPhone: user.phone || '',
        }).catch(() => {});
      }

      await onRefresh();
      toast.success(
        ocrData
          ? tr(lang, 'Document scanned, auto-filled & saved!', 'دستاویز اسکین ہو کر خودکار محفوظ ہو گئی!')
          : tr(lang, 'Document uploaded & saved.', 'دستاویز کامیابی سے محفوظ ہو گئی۔')
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Document upload failed.', 'اپ لوڈ ناکام ہو گیا۔'));
    } finally {
      setBusySlot(null);
    }
  };

  const handleUploadDocSlot = async (docType: PartnerDocument['doc_type'], file: File) => {
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file, 1280, 0.82);
      await persistCapturedDoc(docType, dataUrl, fileName);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Document upload failed.', 'اپ لوڈ ناکام ہو گیا۔'));
    }
  };

  const handleUploadAsset = async (slot: 'cover' | 'selfie' | 'gallery', file: File) => {
    setBusySlot(slot);
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file, 1280, 0.82);

      if (slot === 'cover') {
        setCoverPhotoUrl(dataUrl);
        await persistShowcase({ coverPhotoUrl: dataUrl });
        toast.success(tr(lang, 'Cover photo updated.', 'کور فوٹو اپڈیٹ ہو گیا۔'));
        return;
      }

      if (slot === 'selfie') {
        await handleUploadDocSlot('profile_photo', file);
        return;
      }

      const newItem: ShowcaseGalleryItem = {
        id: `GAL-${Date.now()}`,
        url: dataUrl,
        caption: `${profile.vehicle_name || 'Pro Partner'} · ${user.city || 'Pakistan'}`,
        category: 'gallery',
        is_public: 1,
        created_at: new Date().toISOString(),
      };
      const updatedGallery = [newItem, ...gallery].slice(0, 12);
      setGallery(updatedGallery);
      await persistShowcase({ showcaseGallery: updatedGallery });
      await onRefresh();
      toast.success(tr(lang, 'Photo added to showcase.', 'نئی تصویر شامل ہو گئی۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Photo upload failed.', 'تصویر اپ لوڈ ناکام ہو گئی۔'));
    } finally {
      setBusySlot(null);
    }
  };

  const handleSaveProfileDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      try {
        const res = await apiRequest<{ user: User }>('/api/auth/profile', {
          method: 'PATCH',
          role: 'partner',
          body: { fullName, whatsapp, city, operatingArea },
        });
        if (res.user) onUpdated(res.user);
      } catch (err) {
        if (!isBackendOfflineError(err)) throw err;
        onUpdated({ ...user, full_name: fullName, whatsapp, city, operating_area: operatingArea });
      }
      await persistShowcase({ fullName, handle, bio });
      setEditingOpen(false);
      toast.success(tr(lang, 'Profile details updated.', 'پروفائل معلومات محفوظ ہو گئیں۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not save profile.', 'پروفائل محفوظ نہیں ہو سکی۔'));
    } finally {
      setSaving(false);
    }
  };

  const toggleGalleryVisibility = async (itemId: string) => {
    const nextGallery = gallery.map((item) =>
      item.id === itemId ? { ...item, is_public: item.is_public === 1 ? 0 : 1 } : item
    );
    setGallery(nextGallery);
    const updatedItem = nextGallery.find((i) => i.id === itemId);
    if (updatedItem && activeMediaBox?.kind === 'gallery' && activeMediaBox.item.id === itemId) {
      setActiveMediaBox({ kind: 'gallery', item: updatedItem });
    }
    await persistShowcase({ showcaseGallery: nextGallery });
  };

  const removeGalleryItem = async (itemId: string) => {
    const nextGallery = gallery.filter((item) => item.id !== itemId);
    setGallery(nextGallery);
    setActiveMediaBox(null);
    await persistShowcase({ showcaseGallery: nextGallery });
    toast.info(tr(lang, 'Gallery photo removed.', 'تصویر ہٹا دی گئی۔'));
  };

  const handleTogglePublish = async () => {
    const next = !profilePublished;
    setProfilePublished(next);
    await persistShowcase({ profilePublished: next });
    toast[next ? 'success' : 'info'](
      next
        ? tr(lang, 'Profile published! Only Public-marked photos are shown.', 'پروفائل پبلش ہو گئی۔ صرف پبلک تصاویر نظر آئیں گی۔')
        : tr(lang, 'Profile switched to Private (Admin & Self Only).', 'پروفائل پرائیویٹ کر دی گئی ہے۔')
    );
  };

  const activeDocRecord = activeDocType ? documents.find((d) => d.doc_type === activeDocType) : null;
  const activeDocMeta = activeDocType ? DOC_FRIENDLY_LABELS[activeDocType] : null;
  const initials = (fullName || user.full_name || 'PR').slice(0, 2).toUpperCase();
  const isApproved = profile.verification_status === 'approved';
  const cleanPhone = /^[GER]-/i.test(user.phone || '') ? '' : user.phone || '';

  const unifiedShellClass = isDark
    ? 'bg-ds-obsidian-soft border-zinc-800/90 divide-zinc-800/70 text-white shadow-xl'
    : 'bg-white border-zinc-200/90 divide-zinc-100 text-ds-text shadow-sm';
  const rowHoverClass = isDark ? 'hover:bg-zinc-800/45 text-zinc-100' : 'hover:bg-zinc-50 text-ds-text';
  const rowIconBoxClass =
    'w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0';
  const primaryBtnClass =
    'pr-theme-btn w-full min-h-[46px] px-4 py-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 disabled:opacity-50';
  const secondaryBtnClass = `min-h-[44px] px-3.5 py-2.5 rounded-2xl border text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 ${
    isDark
      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
      : 'border-zinc-200 bg-zinc-50 text-ds-text hover:border-ds-gold/60'
  }`;
  const dangerBtnClass =
    'pr-theme-danger-btn w-full min-h-[46px] px-4 py-3 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2';
  const inputClass = `w-full px-3.5 py-2.5 rounded-2xl border text-sm transition-colors focus:outline-none focus:border-ds-gold ${
    isDark
      ? 'bg-ds-obsidian-elevated border-zinc-700 text-white placeholder:text-zinc-500'
      : 'bg-zinc-50 border-zinc-200 text-ds-text placeholder:text-zinc-400'
  }`;
  const infoPanelClass = `p-4 rounded-2xl border ${
    isDark
      ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-200'
      : 'bg-zinc-50 border-zinc-200 text-ds-text'
  }`;

  const renderSubScreenHeader = (title: string) => (
    <div className="px-5 py-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={() => setSubScreen('main')}
          aria-label={tr(lang, 'Back to Profile', 'پروفائل پر واپس')}
          className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
            isDark
              ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold/60'
              : 'bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-ds-gold/60'
          }`}
        >
          <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
        </button>
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-black tracking-tight truncate">{title}</h2>
          <p className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Pro Partner Preferences & Account', 'پرو پارٹنر ترجیحات اور اکاؤنٹ')}
          </p>
        </div>
      </div>
      <span className="px-2.5 py-1 rounded-full bg-ds-gold/12 border border-ds-gold/30 text-ds-gold font-mono text-ds-2xs font-bold shrink-0">
        {tr(lang, 'Pro Partner', 'پرو پارٹنر')}
      </span>
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto pb-24 md:pb-8 w-full min-w-0">
      {/* Hidden File Inputs */}
      <input
        ref={selfieInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleUploadAsset('selfie', f);
        }}
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleUploadAsset('cover', f);
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleUploadAsset('gallery', f);
        }}
      />
      <input
        ref={docSlotInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleUploadDocSlot(pendingDocSlotRef.current, f);
        }}
      />

      {/* Unified Drill-Down Sub-Page OR Hub OR Single Unified Profile Container */}
      {subScreen !== 'main' ? (
        <div className={`rounded-3xl border divide-y overflow-hidden ${unifiedShellClass}`}>
          {renderSubScreenHeader(
            subScreen === 'instant_booking'
              ? tr(lang, 'Instant Booking Settings', 'انسٹنٹ بکنگ سیٹنگز')
              : subScreen === 'ride_sharing'
              ? tr(lang, 'Ride Sharing Settings', 'رائیڈ شیئرنگ سیٹنگز')
              : subScreen === 'fuel_sharing'
              ? tr(lang, 'Fuel Sharing Settings', 'فیول شیئرنگ سیٹنگز')
              : subScreen === 'privacy'
              ? tr(lang, 'Privacy & Route Visibility', 'پرائیویسی اور روٹ ویزیبلٹی')
              : subScreen === 'ai_toggle'
              ? tr(lang, 'AI Copilot & Suggestions', 'اے آئی کوپائلٹ اور تجاویز')
              : subScreen === 'system_toggle'
              ? tr(lang, 'System Status & Dispatcher', 'سسٹم اسٹیٹس اور ڈسپیچر')
              : subScreen === 'themes'
              ? tr(lang, 'App Themes', 'ایپ تھیمز')
              : subScreen === 'effects'
              ? tr(lang, 'Sound & Vibration Effects', 'ساؤنڈ اور وائبریشن ایفیکٹس')
              : subScreen === 'mapping_settings'
              ? tr(lang, 'Mapping & GPS Settings', 'میپنگ اور جی پی ایس سیٹنگز')
              : subScreen === 'want_rides'
              ? tr(lang, 'Which Ride I Want', 'پسندیدہ رائیڈز')
              : subScreen === 'dont_want_rides'
              ? tr(lang, 'Which Ride I Don’t Want', 'ناپسندیدہ / بلاکڈ رائیڈز')
              : subScreen === 'my_car'
              ? tr(lang, 'My Car Details', 'میری گاڑی اور رجسٹریشن')
              : subScreen === 'documents'
              ? tr(lang, 'My Documentation Vault', 'میری دستاویزات اور سی این آئی سی')
              : subScreen === 'about'
              ? tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')
              : subScreen === 'delete_account'
              ? tr(lang, 'Delete Account', 'اکاؤنٹ حذف کریں')
              : tr(lang, 'Edit Profile Details', 'پروفائل کی تفصیلات ایڈٹ کریں')
          )}

          {subScreen === 'instant_booking' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Instant Booking & Auto-Accept', 'انسٹنٹ بکنگ اور خودکار قبولیت')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Configure automatic passenger matching for instant rides.', 'فوری رائیڈز کے لیے مسافروں کی خودکار میچنگ سیٹ کریں۔')}
                  </p>
                </div>
              </div>
              <div className={infoPanelClass}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Enable Instant Auto-Accept', 'انسٹنٹ آٹو ایکسیپٹ فعال کریں')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  toast.success(tr(lang, 'Instant booking settings saved.', 'انسٹنٹ بکنگ سیٹنگز محفوظ ہو گئیں۔'));
                  setSubScreen('main');
                }}
                className={primaryBtnClass}
              >
                {tr(lang, 'Save Settings', 'سیٹنگز محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'ride_sharing' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Ride Sharing Mode', 'رائیڈ شیئرنگ موڈ')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Allow multiple passengers to share seats on your route.', 'ایک ہی روٹ پر متعدد مسافروں کو نشستیں شیئر کرنے کی اجازت دیں۔')}
                  </p>
                </div>
              </div>
              <div className={infoPanelClass}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Accept Shared Rides (Multi-Passenger)', 'شیئرڈ رائیڈز قبول کریں')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  toast.success(tr(lang, 'Ride sharing preference updated.', 'رائیڈ شیئرنگ ترجیح اپڈیٹ ہو گئی۔'));
                  setSubScreen('main');
                }}
                className={primaryBtnClass}
              >
                {tr(lang, 'Save Preference', 'ترجیح محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'fuel_sharing' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Fuel className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Fuel Cost Split & Sharing', 'فیول کاسٹ اسپلٹ اور شیئرنگ')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Calculate exact fuel split per kilometer for long distance routes.', 'لمبے فاصلے کے روٹس کے لیے فی کلومیٹر فیول کا حساب کتاب کریں۔')}
                  </p>
                </div>
              </div>
              <div className={`${infoPanelClass} space-y-1`}>
                <div className="text-xs font-bold">{tr(lang, 'Current Fuel Rate Calculation', 'موجودہ فیول ریٹ کیلکولیشن')}</div>
                <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Rs. 280 / Liter · 12 km/l average fuel economy', 'روپے 280 / لیٹر · 12 کلومیٹر فی لیٹر اوسط')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  toast.success(tr(lang, 'Fuel sharing settings saved.', 'فیول شیئرنگ سیٹنگز محفوظ ہو گئیں۔'));
                  setSubScreen('main');
                }}
                className={primaryBtnClass}
              >
                {tr(lang, 'Save Fuel Settings', 'فیول سیٹنگز محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'privacy' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Privacy & Route Visibility', 'پرائیویسی اور روٹ ویزیبلٹی')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Control who can view your profile, route schedule and contact details.', 'کنٹرول کریں کہ کون آپ کا پروفائل، روٹ اور رابطہ نمبر دیکھ سکتا ہے۔')}
                  </p>
                </div>
              </div>
              <div className={infoPanelClass}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Public Profile Visibility', 'پبلک پروفائل ویزیبلٹی')}</span>
                  <input
                    type="checkbox"
                    checked={profilePublished}
                    onChange={() => void handleTogglePublish()}
                    className="accent-[#D4A017] w-4 h-4"
                  />
                </label>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Back to Profile', 'پروفائل پر واپس جائیں')}
              </button>
            </div>
          )}

          {subScreen === 'ai_toggle' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'AI Copilot & Suggestions', 'اے آئی کوپائلٹ اور تجاویز')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Enable autonomous AI demand predictions and smart route pricing.', 'خودکار اے آئی ڈیمانڈ پیشگوئی اور سمارٹ روٹ پرائسنگ فعال کریں۔')}
                  </p>
                </div>
              </div>
              <div className={infoPanelClass}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'PRO RIDER AI Copilot Active', 'پرو رائڈر اے آئی کوپائلٹ فعال')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Save & Close', 'محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'system_toggle' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'System ON / OFF Status', 'سسٹم آن / آف اسٹیٹس')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Manage background GPS tracking and live dispatch status.', 'بیک گراؤنڈ جی پی ایس ٹریکنگ اور لائیو ڈسپیچ اسٹیٹس کا انتظام کریں۔')}
                  </p>
                </div>
              </div>
              <div className={infoPanelClass}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Captain Online Dispatcher', 'کیپٹن آن لائن ڈسپیچر')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Confirm', 'تصدیق کریں')}
              </button>
            </div>
          )}

          {subScreen === 'themes' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Palette className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Themes & Appearance', 'تھیمز اور اپیئرنس')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Select your preferred visual theme for day or night driving.', 'دن یا رات کی ڈرائیونگ کے لیے اپنا پسندیدہ تھیم منتخب کریں۔')}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { id: 'classic-ivory', labelEn: 'Full Light', labelUr: 'لائٹ', Icon: Sun },
                  { id: 'pearl-marble', labelEn: 'Golden', labelUr: 'گولڈن', Icon: Sparkles },
                  { id: 'obsidian-gold', labelEn: 'Dark', labelUr: 'ڈارک', Icon: Moon },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id as any)}
                    className={`py-3.5 px-3 rounded-2xl border text-xs font-bold flex flex-col items-center justify-center gap-2 transition-colors ${
                      themeId === t.id
                        ? 'bg-ds-gold/15 border-ds-gold text-ds-gold'
                        : isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold/50'
                        : 'bg-zinc-50 border-zinc-200 text-ds-text hover:border-ds-gold/50'
                    }`}
                  >
                    <t.Icon className="w-5 h-5" />
                    <span>{tr(lang, t.labelEn, t.labelUr)}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'royal-navy', labelEn: 'Blue Dark', labelUr: 'بلیو ڈارک', bg: '#040B1B', dot: '#2563EB' },
                  { id: 'light-blue', labelEn: 'Light Blue', labelUr: 'لائٹ بلیو', bg: '#F5F9FF', dot: '#1D5CE5' },
                  { id: 'green-fresh', labelEn: 'Green Fresh', labelUr: 'گرین فریش', bg: '#F6FBF7', dot: '#16A34A' },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setThemeId(c.id as any)}
                    className={`py-2.5 px-2 rounded-2xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 transition-colors ${
                      themeId === c.id
                        ? 'bg-ds-gold/15 border-ds-gold text-ds-gold'
                        : isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold/50'
                        : 'bg-zinc-50 border-zinc-200 text-ds-text hover:border-ds-gold/50'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-full border-2 flex items-center justify-center"
                      style={{ backgroundColor: c.bg, borderColor: c.dot }}
                    >
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.dot }} />
                    </span>
                    <span className="truncate max-w-full">{tr(lang, c.labelEn, c.labelUr)}</span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Done', 'مکمل')}
              </button>
            </div>
          )}

          {subScreen === 'effects' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Sound & Vibration Effects', 'ساؤنڈ اور وائبریشن ایفیکٹس')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Customize ring tones and haptic alerts for new ride requests.', 'نئی رائیڈ کی درخواستوں کے لیے رنگ ٹونز اور الرٹس حسب ضرورت بنائیں۔')}
                  </p>
                </div>
              </div>
              <div className={`${infoPanelClass} space-y-3`}>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Ride Bell Sound Alert', 'رائیڈ بیل ساؤنڈ الرٹ')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
                <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>{tr(lang, 'Haptic Vibration on Request', 'وائبریشن الرٹ')}</span>
                  <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                </label>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Save Settings', 'سیٹنگز محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'mapping_settings' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Route className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Mapping & GPS Navigation', 'میپنگ اور جی پی ایس نیویگیشن')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Configure live GPS tracking frequency and route mapping provider.', 'لائیو جی پی ایس ٹریکنگ فریکوینسی اور روٹ میپنگ فراہم کنندہ سیٹ کریں۔')}
                  </p>
                </div>
              </div>
              <div className={`${infoPanelClass} space-y-1`}>
                <div className="text-xs font-bold">{tr(lang, 'Active GPS Provider: Google Maps API', 'ایکٹیو جی پی ایس پرووائڈر: گوگل میپس')}</div>
                <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'High accuracy GPS polling is enabled for real-time tracking.', 'ریئل ٹائم ٹریکنگ کے لیے ہائی ایکوریسی جی پی ایس فعال ہے۔')}
                </div>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Save Mapping Settings', 'محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'want_rides' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Which Ride I Want (Preferences)', 'پسندیدہ رائیڈز')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Select your preferred ride types, vehicle categories and routes.', 'اپنی پسندیدہ رائیڈ کی اقسام اور روٹس منتخب کریں۔')}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {[
                  'Sedan Comfort (Rs. 250+ base)',
                  'AC Economy Shared',
                  'Long Distance Intercity (Islamabad - Lahore)',
                  'Office Pick & Drop Monthly',
                ].map((item, idx) => (
                  <label
                    key={idx}
                    className={`flex items-center justify-between p-3.5 rounded-2xl border text-xs font-semibold cursor-pointer transition-colors ${
                      isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-100'
                        : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}
                  >
                    <span>{item}</span>
                    <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                  </label>
                ))}
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Save Preferences', 'ترجیحات محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'dont_want_rides' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/12 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
                  <X className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'Which Ride I Don’t Want (Blocked)', 'ناپسندیدہ / بلاکڈ رائیڈز')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Block specific routes or passenger categories you wish to avoid.', 'مخصوص روٹس یا مسافروں کو بلاک کریں جن سے آپ گریز کرنا چاہتے ہیں۔')}
                  </p>
                </div>
              </div>
              <div className="p-4 rounded-2xl border border-rose-500/35 bg-rose-500/8 text-xs text-rose-600 dark:text-rose-400">
                <div className="font-bold">{tr(lang, 'No active ride filters applied', 'کوئی فلٹر فعال نہیں')}</div>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Save Filters', 'فلٹرز محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'my_car' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Car className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'My Car Details & Registration', 'میری گاڑی اور رجسٹریشن')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'View and update your registered vehicle information.', 'اپنی رجسٹرڈ گاڑی کی تفصیلات دیکھیں۔')}
                  </p>
                </div>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className={`font-semibold block mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Vehicle Model / Name', 'گاڑی کا ماڈل / نام')}
                  </label>
                  <input
                    type="text"
                    defaultValue={profile.vehicle_name || 'Toyota Corolla Sedan'}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`font-semibold block mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Vehicle Registration Number', 'گاڑی کا نمبر')}
                  </label>
                  <input
                    type="text"
                    defaultValue={profile.vehicle_number || 'ISB-786'}
                    className={inputClass}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  toast.success(tr(lang, 'Car details updated successfully.', 'گاڑی کی تفصیلات اپڈیٹ ہو گئیں۔'));
                  setSubScreen('main');
                }}
                className={primaryBtnClass}
              >
                {tr(lang, 'Save Car Details', 'گاڑی کی تفصیلات محفوظ کریں')}
              </button>
            </div>
          )}

          {subScreen === 'documents' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">{tr(lang, 'My Documentation & CNIC Vault', 'میری دستاویزات اور سی این آئی سی')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'CNIC, Driving Licence, and vehicle documents verification vault.', 'شناختی کارڈ، ڈرائیونگ لائسنس اور گاڑی کے کاغذات۔')}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {DOC_SLOTS_ORDER.map((docType) => {
                  const doc = documents.find((d) => d.doc_type === docType);
                  const labelObj = DOC_FRIENDLY_LABELS[docType];
                  const hasImg = Boolean(doc?.file_data_url);
                  return (
                    <div
                      key={docType}
                      className={`p-3 rounded-2xl border space-y-2 ${
                        isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{lang === 'ur' ? labelObj.ur : labelObj.en}</div>
                      <div
                        className={`h-20 rounded-xl overflow-hidden flex items-center justify-center ${
                          isDark ? 'bg-ds-obsidian' : 'bg-zinc-200/70'
                        }`}
                      >
                        {hasImg ? (
                          <img src={doc!.file_data_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <FileText className="w-6 h-6 text-zinc-400" />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          pendingDocSlotRef.current = docType;
                          docSlotInputRef.current?.click();
                        }}
                        className={`w-full py-2 rounded-xl border text-ds-2xs font-bold transition-colors ${
                          isDark
                            ? 'border-ds-gold/40 bg-ds-gold/12 text-ds-gold hover:bg-ds-gold/20'
                            : 'border-ds-gold/40 bg-ds-gold/10 text-ds-gold-dark hover:bg-ds-gold/20'
                        }`}
                      >
                        {hasImg ? tr(lang, 'Update Document', 'اپڈیٹ کریں') : tr(lang, 'Upload Now', 'اپ لوڈ کریں')}
                      </button>
                    </div>
                  );
                })}
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Done', 'مکمل')}
              </button>
            </div>
          )}

          {subScreen === 'about' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <Info className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-black text-base">{tr(lang, 'PRO RIDER AI v5.8', 'پرو رائڈر اے آئی v5.8')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Autonomous Ride-Sharing & Daily Commute Platform for Pakistan.', 'پاکستان کا خودکار رائیڈ شیئرنگ اور ڈیلی کموٹ پلیٹ فارم۔')}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setSubScreen('main')} className={primaryBtnClass}>
                {tr(lang, 'Back to Profile', 'واپس جائیں')}
              </button>
            </div>
          )}

          {subScreen === 'delete_account' && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/12 border border-rose-500/30 text-rose-500 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-rose-600 dark:text-rose-400">
                    {tr(lang, 'Delete Partner Account', 'پارٹنر اکاؤنٹ حذف کریں')}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'This action is permanent and will remove your partner records.', 'یہ عمل مستقل ہے اور آپ کا ریکارڈ ہٹا دے گا۔')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigateApp('/delete-account')}
                className={dangerBtnClass}
              >
                <Trash2 className="w-4 h-4" />
                <span>{tr(lang, 'Proceed to Account Deletion Page', 'اکاؤنٹ ڈیلیشن پیج پر جائیں')}</span>
              </button>
            </div>
          )}

          {subScreen === 'edit_profile' && (
            <form onSubmit={handleSaveProfileDetails} className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className={rowIconBoxClass}>
                  <UserIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">{tr(lang, 'Edit Profile Details', 'پروفائل کی تفصیلات ایڈٹ کریں')}</h3>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Update your name, WhatsApp number, and operating city.', 'اپنا نام، واٹس ایپ نمبر اور شہر اپڈیٹ کریں۔')}
                  </p>
                </div>
              </div>
              <div className="space-y-3.5 text-xs">
                <div>
                  <label className={`font-semibold block mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Full Name', 'پورا نام')}
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <label className={`font-semibold block mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'WhatsApp Number', 'واٹس ایپ نمبر')}
                  </label>
                  <input
                    type="text"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`font-semibold block mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'City / Operating Area', 'شہر / آپریٹنگ ایریا')}
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <button type="submit" disabled={saving} className={primaryBtnClass}>
                {saving ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Save Changes', 'تبدیلیاں محفوظ کریں')}
              </button>
            </form>
          )}
        </div>
      ) : drawerPage !== 'main' ? (
        <div
          className={`rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
            isDark
              ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
              : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
          }`}
        >
          {drawerPage === 'bell' ? (
            <DrawerBellPicker
              embedded
              lang={lang}
              bellSound={bellSound}
              onChangeBellSound={(next) => onChangeBellSound?.(next)}
              onBack={() => setDrawerPage('settings')}
            />
          ) : (
            <DrawerSubPageContent
              embedded
              role="partner"
              lang={lang}
              page={drawerPage}
              bellSound={bellSound}
              aiEnabled={aiEnabled}
              profilePublished={profilePublished}
              onToggleProfilePublished={() => void handleTogglePublish()}
              onChangePage={setDrawerPage}
              onCloseDrawer={() => setDrawerPage('main')}
              onChangeLang={onChangeLang}
              onOpenWallet={onOpenWalletTab}
              onOpenSupport={onOpenSupport}
              onNavigateRoute={onNavigateRoute}
            />
          )}
        </div>
      ) : (
        /* Drawer-Style Unified Driver Profile Container (Matching PR Slide-Over Layout) */
        <div
          key="driver-profile-main"
          className={`pr-step-slide rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
            isProExpressCaptain
              ? isDark
                ? 'bg-gradient-to-b from-[#131622] via-[#0B0D14] to-[#07080C] border-[#D4A017]/40 text-white'
                : 'bg-gradient-to-b from-[#FFFFFF] via-[#FAF7F0] to-[#F3EEE2] border-[#D4A017]/45 text-[#0D0D10]'
              : isDark
              ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
              : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
          }`}
        >
          {/* Distinct Top Identity Card */}
          <div
            className={`px-5 sm:px-6 pt-5 pb-5 border-b space-y-4 ${
              isProExpressCaptain
                ? 'pr-no-recolor bg-gradient-to-br from-[#181B27] via-[#0E1119] to-[#080A0F] text-white border-[#D4A017]/30'
                : isDark
                ? 'bg-gradient-to-br from-[#1C1F2B]/80 to-transparent border-white/10'
                : 'bg-gradient-to-br from-[#FFF9E8] to-transparent border-zinc-200/75'
            }`}
          >
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 shrink-0">
                <div
                  className={`w-full h-full rounded-full p-[2px] overflow-hidden flex items-center justify-center ${
                    isProExpressCaptain
                      ? 'bg-gradient-to-br from-[#F5D266] via-[#D4A017] to-[#9E720B] shadow-[0_0_20px_rgba(212,160,23,0.3)]'
                      : 'border-2 border-ds-gold bg-white dark:bg-[#0B0D14] shadow-sm'
                  }`}
                >
                  {resolvedAvatar ? (
                    <img
                      src={resolvedAvatar}
                      alt={fullName || user.full_name}
                      className="w-full h-full object-cover rounded-full"
                    />
                  ) : (
                    <div
                      className={`w-full h-full rounded-full flex items-center justify-center text-lg font-display font-black ${
                        isProExpressCaptain
                          ? 'bg-[#0B0D14] text-[#F5D266]'
                          : 'bg-ds-obsidian text-ds-gold-bright'
                      }`}
                    >
                      {initials}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => selfieInputRef.current?.click()}
                  title={tr(lang, 'Update Photo', 'تصویر بدلیں')}
                  className="pr-no-recolor absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-ds-obsidian text-ds-gold-bright border border-ds-gold flex items-center justify-center shadow-sm cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                </button>
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-display text-lg font-extrabold leading-snug truncate">
                      {fullName || user.full_name}
                    </span>
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        isApproved ? 'text-ds-gold-bright' : 'text-zinc-400'
                      }`}
                    />
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-500 shrink-0">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    {profile.avg_rating ? profile.avg_rating.toFixed(1) : '4.5'}
                  </span>
                </div>
                <div className={`text-xs truncate font-medium ${isProExpressCaptain ? 'text-zinc-300' : 'text-zinc-500 dark:text-zinc-400'}`}>
                  {profile.vehicle_name || tr(lang, 'Verified Partner', 'تصدیق شدہ پارٹنر')} · {city}
                </div>
                <div className="text-[11px] font-bold">
                  <span className={isApproved ? 'text-emerald-500' : 'text-amber-500'}>
                    {isApproved ? tr(lang, 'Verified Pro Captain', 'تصدیق شدہ پرو کیپٹن') : tr(lang, 'Pending Review', 'زیر جائزہ')}
                  </span>
                </div>
              </div>
            </div>

            <div className={`border-t pt-3 flex items-center justify-between gap-3 text-xs ${isProExpressCaptain ? 'border-[#D4A017]/20' : 'border-zinc-200/70 dark:border-white/10'}`}>
              <CaptainTierProgressBar
                completedTrips={profile.completed_trips_count ?? tripsCount}
                avgRating={profile.avg_rating ?? null}
                ratingCount={profile.rating_count ?? 0}
                precomputed={profile.captain_tier ?? null}
                lang={lang}
                className="flex-1"
              />
              <button
                type="button"
                onClick={() => void handleTogglePublish()}
                className={`px-3 py-1 rounded-full text-[11px] font-extrabold border shrink-0 transition-colors cursor-pointer ${
                  profilePublished
                    ? 'border-ds-gold bg-ds-gold/15 text-ds-gold-deep dark:text-ds-gold-bright'
                    : isProExpressCaptain
                    ? 'border-white/25 bg-white/10 text-white'
                    : 'border-zinc-300 dark:border-white/20 text-zinc-600 dark:text-zinc-300'
                }`}
              >
                {profilePublished ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Private', 'پرائیویٹ')}
              </button>
            </div>
          </div>

          {/* Group 1: Captain Account, Vehicle & Operations */}
          <nav className="px-3.5 pt-3 pb-2 space-y-1">
            <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
              {tr(lang, 'Captain & Vehicle', 'کیپٹن اور گاڑی')}
            </span>

            <button
              type="button"
              onClick={() => setSubScreen('edit_profile')}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                  <UserIcon className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Personal Information', 'ذاتی معلومات')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => (onOpenVehicleTab ? onOpenVehicleTab() : setSubScreen('my_car'))}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                  <Car className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'My Vehicle', 'میری گاڑی')}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {profile.vehicle_number && (
                  <span className="text-[11px] font-mono font-bold text-zinc-500 dark:text-zinc-400">{profile.vehicle_number}</span>
                )}
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => (onOpenDocsTab ? onOpenDocsTab() : setSubScreen('documents'))}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                  <FileText className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'My Documents', 'میری دستاویزات')}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright">
                  {approvedDocsCount}/6
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {onOpenRoutesTab && (
              <button
                type="button"
                onClick={onOpenRoutesTab}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                    <Route className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'My Routes & Schedule', 'میرے روٹس اور شیڈول')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                  <QrCode className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'QR Attendance Sticker', 'کیو آر حاضری اسٹیکر')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {onOpenWalletTab && (
              <button
                type="button"
                onClick={onOpenWalletTab}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <WalletIcon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Driver Wallet', 'ڈرائیور والیٹ')}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                    Rs. {Number(walletBalancePkr || 0).toLocaleString()}
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </span>
              </button>
            )}

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <Bell className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  {unreadNotifications > 0 && (
                    <span className="text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                      {unreadNotifications}
                    </span>
                  )}
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </span>
              </button>
            )}
          </nav>

          <div className="my-1.5 mx-6 border-t border-zinc-200/75 dark:border-white/10" />

          {/* Group 2: App Settings (Themes, Layout, Font Size, Ringtone) + Help + About */}
          <nav className="px-3.5 py-2 space-y-1">
            <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
              {tr(lang, 'App Settings & Support', 'ایپ سیٹنگز اور سپورٹ')}
            </span>

            <button
              type="button"
              onClick={() => setDrawerPage('settings')}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                  <Settings className="w-[18px] h-[18px]" />
                </span>
                <span className="min-w-0">
                  <span className="block leading-tight truncate">{tr(lang, 'App settings', 'ایپ سیٹنگز')}</span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {tr(lang, 'Themes, App Layout, Font Size, Bell & Privacy', 'تھیمز، لے آؤٹ، فونٹ سائز اور سیٹنگز')}
                  </span>
                </span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setDrawerPage('help')}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                  <HelpCircle className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setDrawerPage('about')}
              className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                  <Info className="w-[18px] h-[18px]" />
                </span>
                <span className="truncate">{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</span>
              </span>
              <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          </nav>

          {/* Clean Drawer-Style Footer: Switch Mode CTA + Sign Out */}
          <div className="px-5 pt-3.5 pb-5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                if (onSwitchToPassenger) {
                  onSwitchToPassenger();
                } else {
                  switchToPortal('passenger');
                }
              }}
              className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              <span>{tr(lang, 'Passenger mode', 'مسافر موڈ')}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full min-h-[42px] py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{tr(lang, 'Sign Out', 'لاگ آؤٹ')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal 1: Compact Driver Documents & Media Mini-Cards Vault */}
      {docsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col divide-y ${
            isDark ? 'bg-ds-obsidian-soft border-zinc-800 divide-zinc-800 text-white' : 'bg-white border-zinc-200 divide-zinc-100 text-ds-text'
          }`}>
            <div className="px-5 py-4 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm sm:text-base truncate">
                  {tr(lang, 'Driver Documents & Media', 'ڈرائیور دستاویزات اور تصاویر')}
                </h3>
                <p className={`text-ds-micro ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {uploadedDocsCount}/6 {tr(lang, 'Uploaded', 'اپ لوڈ شدہ')} · {approvedDocsCount}{' '}
                  {tr(lang, 'Approved', 'منظور شدہ')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className={secondaryBtnClass}
                >
                  <Eye className="w-3.5 h-3.5 text-ds-gold" />
                  <span>{tr(lang, 'Preview', 'پریویو')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocsModalOpen(false)}
                  className={`p-2 rounded-2xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-100 text-zinc-600'}`}
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 flex-1 min-h-0 overflow-y-auto">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                    {tr(lang, 'Verification Cards (Tap to Open)', 'تصدیقی ڈبے (تفصیل کے لیے دبائیں)')}
                  </span>
                  {onOpenDocsTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setDocsModalOpen(false);
                        onOpenDocsTab();
                      }}
                      className="text-ds-micro font-bold text-ds-gold hover:underline"
                    >
                      {tr(lang, 'Full Wizard →', 'مکمل فارم ←')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {DOC_SLOTS_ORDER.map((docType) => {
                    const doc = documents.find((d) => d.doc_type === docType);
                    const labelObj = DOC_FRIENDLY_LABELS[docType];
                    const hasImg = Boolean(doc?.file_data_url);
                    const isPublic = doc?.is_public === 1;
                    const isBusy = busySlot === docType;

                    return (
                      <button
                        key={docType}
                        type="button"
                        onClick={() => setActiveDocType(docType)}
                        className={`group rounded-2xl border p-2 text-start flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                          isDark
                            ? 'bg-ds-obsidian-elevated border-zinc-800 hover:border-ds-gold/60'
                            : 'bg-zinc-50 border-zinc-200 hover:border-ds-gold/60'
                        }`}
                      >
                        <div className={`relative w-full h-16 sm:h-20 rounded-xl overflow-hidden flex items-center justify-center ${
                          isDark ? 'bg-ds-obsidian' : 'bg-zinc-200/70'
                        }`}>
                          {hasImg ? (
                            <img
                              src={doc!.file_data_url}
                              alt={labelObj.en}
                              className={`w-full h-full object-cover ${!isPublic ? 'opacity-80' : ''}`}
                            />
                          ) : (
                            <FileText className="w-6 h-6 text-ds-gold/60" />
                          )}

                          <span
                            className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-white/80 ${
                              !hasImg
                                ? 'bg-zinc-400'
                                : doc?.status === 'approved'
                                ? 'bg-ds-gold'
                                : doc?.status === 'rejected'
                                ? 'bg-rose-500'
                                : 'bg-ds-gold-bright'
                            }`}
                          />

                          {hasImg && (
                            <span className="absolute top-1 right-1 p-1 rounded-md backdrop-blur bg-ds-obsidian/85 text-ds-gold-bright">
                              {isPublic ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                            </span>
                          )}
                        </div>

                        <div className="px-0.5 min-w-0">
                          <p className="text-ds-micro font-bold truncate">
                            {lang === 'ur' ? labelObj.ur : labelObj.en}
                          </p>
                          <p
                            className={`text-ds-3xs font-mono font-semibold truncate ${
                              !hasImg
                                ? 'text-zinc-500'
                                : doc?.status === 'rejected'
                                ? 'text-rose-500'
                                : 'text-ds-gold'
                            }`}
                          >
                            {isBusy
                              ? tr(lang, 'Saving...', 'محفوظ...')
                              : !hasImg
                              ? tr(lang, '+ Upload', '+ اپ لوڈ')
                              : doc?.status === 'approved'
                              ? tr(lang, 'Approved', 'منظور')
                              : tr(lang, 'Uploaded', 'اپ لوڈ')}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`space-y-2.5 pt-3 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center justify-between">
                  <span className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                    {tr(lang, 'Cover & Showcase Photos', 'کور اور اضافی ڈسپلے تصاویر')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleTogglePublish()}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-2xl border text-ds-2xs font-bold transition-colors ${
                      profilePublished
                        ? 'border-ds-gold/50 bg-ds-gold/12 text-ds-gold'
                        : isDark
                        ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-300'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-600'
                    }`}
                  >
                    {profilePublished ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    <span>{profilePublished ? tr(lang, 'Published', 'پبلش آن') : tr(lang, 'Private', 'پرائیویٹ')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveMediaBox({ kind: 'cover' })}
                    className={`rounded-2xl border p-2 text-start flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                      isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-800 hover:border-ds-gold/60'
                        : 'bg-zinc-50 border-zinc-200 hover:border-ds-gold/60'
                    }`}
                  >
                    <div className={`relative w-full h-16 rounded-xl overflow-hidden flex items-center justify-center ${
                      isDark ? 'bg-ds-obsidian' : 'bg-zinc-200/70'
                    }`}>
                      {resolvedCover ? (
                        <img src={resolvedCover} alt="Cover" className="w-full h-full object-cover" />
                      ) : (
                        <Sparkles className="w-5 h-5 text-ds-gold/60" />
                      )}
                      <span className="absolute top-1 right-1 p-1 rounded-md bg-ds-obsidian/85 text-ds-gold-bright">
                        {coverIsPublic ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                      </span>
                    </div>
                    <p className="text-ds-micro font-bold truncate px-0.5">
                      {tr(lang, 'Cover Banner', 'کور فوٹو')}
                    </p>
                  </button>

                  {gallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveMediaBox({ kind: 'gallery', item })}
                      className={`rounded-2xl border p-2 text-start flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                        isDark
                          ? 'bg-ds-obsidian-elevated border-zinc-800 hover:border-ds-gold/60'
                          : 'bg-zinc-50 border-zinc-200 hover:border-ds-gold/60'
                      }`}
                    >
                      <div className={`relative w-full h-16 rounded-xl overflow-hidden ${isDark ? 'bg-ds-obsidian' : 'bg-zinc-200/70'}`}>
                        <img src={item.url} alt={item.caption} className="w-full h-full object-cover" />
                        <span className="absolute top-1 right-1 p-1 rounded-md bg-ds-obsidian/85 text-ds-gold-bright">
                          {item.is_public === 1 ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                        </span>
                      </div>
                      <p className="text-ds-micro font-bold truncate px-0.5">
                        {item.caption || tr(lang, 'Photo', 'تصویر')}
                      </p>
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={Boolean(busySlot)}
                    onClick={() => galleryInputRef.current?.click()}
                    className="rounded-2xl border border-dashed border-ds-gold/50 bg-ds-gold/10 hover:bg-ds-gold/15 text-ds-gold p-2 flex flex-col items-center justify-center gap-1.5 min-h-[6rem] transition-colors"
                  >
                    <Plus className="w-5 h-5" />
                    <span className="text-ds-micro font-bold">
                      {busySlot === 'gallery' ? '...' : tr(lang, 'Add Photo', 'تصویر شامل')}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Focused Verification Document Box View */}
      {activeDocType && activeDocMeta && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col divide-y ${
            isDark ? 'bg-ds-obsidian-soft border-zinc-800 divide-zinc-800 text-white' : 'bg-white border-zinc-200 divide-zinc-100 text-ds-text'
          }`}>
            <div className="px-5 py-4 flex items-center justify-between shrink-0">
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base">
                  {lang === 'ur' ? activeDocMeta.ur : activeDocMeta.en}
                </h4>
                <span
                  className={`text-ds-2xs font-mono font-bold uppercase ${
                    !activeDocRecord?.file_data_url
                      ? 'text-zinc-500'
                      : activeDocRecord.status === 'rejected'
                      ? 'text-rose-500'
                      : 'text-ds-gold'
                  }`}
                >
                  {!activeDocRecord?.file_data_url
                    ? tr(lang, 'Not Uploaded Yet', 'ابھی اپ لوڈ نہیں ہوا')
                    : activeDocRecord.status}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveDocType(null)}
                className={`p-2 rounded-2xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-100 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className={`w-full h-56 rounded-2xl border overflow-hidden flex items-center justify-center ${
                isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'
              }`}>
                {activeDocRecord?.file_data_url ? (
                  <img
                    src={activeDocRecord.file_data_url}
                    alt={activeDocMeta.en}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-center space-y-2 p-6">
                    <ImagePlus className="w-10 h-10 text-ds-gold/70 mx-auto" />
                    <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Tap Upload below to add this document photo.', 'نیچے اپ لوڈ بٹن دبا کر دستاویز کی تصویر شامل کریں۔')}
                    </p>
                  </div>
                )}
              </div>

              {activeDocRecord?.review_notes && (
                <div className="rounded-2xl border border-ds-gold/40 bg-ds-gold/10 px-3.5 py-2.5 text-xs text-ds-gold">
                  {tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')} {activeDocRecord.review_notes}
                </div>
              )}

              <button
                type="button"
                disabled={busySlot === activeDocType}
                onClick={() => setScannerDocType(activeDocType)}
                className={`w-full ${secondaryBtnClass}`}
              >
                <ScanLine className="w-4 h-4 text-ds-gold shrink-0" />
                <span>{tr(lang, 'Smart Camera Scan & OCR Auto-Fill', 'کیمرہ اسکین اور آٹو فارم پُر کریں')}</span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busySlot === activeDocType}
                  onClick={() => {
                    pendingDocSlotRef.current = activeDocType;
                    docSlotInputRef.current?.click();
                  }}
                  className={primaryBtnClass}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {busySlot === activeDocType
                      ? tr(lang, 'Uploading...', 'اپ لوڈ...')
                      : activeDocRecord?.file_data_url
                      ? tr(lang, 'Replace Photo', 'تبدیل کریں')
                      : tr(lang, 'Upload File', 'فائل اپ لوڈ')}
                  </span>
                </button>

                {activeDocRecord?.file_data_url ? (
                  <button
                    type="button"
                    onClick={() => void onToggleDocVisibility?.(activeDocType, activeDocRecord.is_public !== 1)}
                    className={secondaryBtnClass}
                  >
                    {activeDocRecord.is_public === 1 ? <Eye className="w-3.5 h-3.5 text-ds-gold" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>
                      {activeDocRecord.is_public === 1
                        ? tr(lang, 'Public', 'پبلک آن')
                        : tr(lang, 'Admin Only', 'صرف ایڈمن')}
                    </span>
                  </button>
                ) : onOpenDocsTab ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDocType(null);
                      setDocsModalOpen(false);
                      onOpenDocsTab();
                    }}
                    className={secondaryBtnClass}
                  >
                    <span>{tr(lang, 'Open Form', 'فارم کھولیں')}</span>
                  </button>
                ) : (
                  <button type="button" onClick={() => setActiveDocType(null)} className={secondaryBtnClass}>
                    {tr(lang, 'Close', 'بند کریں')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Focused Cover / Gallery Photo Box View */}
      {activeMediaBox && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col divide-y ${
            isDark ? 'bg-ds-obsidian-soft border-zinc-800 divide-zinc-800 text-white' : 'bg-white border-zinc-200 divide-zinc-100 text-ds-text'
          }`}>
            <div className="px-5 py-4 flex items-center justify-between shrink-0">
              <h4 className="font-display font-bold text-sm truncate">
                {activeMediaBox.kind === 'cover'
                  ? tr(lang, 'Profile Cover Banner', 'پروفائل کور فوٹو')
                  : activeMediaBox.item.caption || tr(lang, 'Showcase Photo', 'ڈسپلے تصویر')}
              </h4>
              <button
                type="button"
                onClick={() => setActiveMediaBox(null)}
                className={`p-2 rounded-2xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-100 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className={`w-full h-52 rounded-2xl border overflow-hidden flex items-center justify-center ${
                isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'
              }`}>
                {activeMediaBox.kind === 'cover' ? (
                  resolvedCover ? (
                    <img src={resolvedCover} alt="Cover" className="w-full h-full object-contain" />
                  ) : (
                    <Sparkles className="w-10 h-10 text-ds-gold/60" />
                  )
                ) : (
                  <img src={activeMediaBox.item.url} alt={activeMediaBox.item.caption} className="w-full h-full object-contain" />
                )}
              </div>

              {activeMediaBox.kind === 'cover' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className={primaryBtnClass}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Change Cover', 'کور تبدیل کریں')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = !coverIsPublic;
                      setCoverIsPublic(next);
                      await persistShowcase({ coverIsPublic: next });
                    }}
                    className={secondaryBtnClass}
                  >
                    {coverIsPublic ? <Eye className="w-3.5 h-3.5 text-ds-gold" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{coverIsPublic ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Locked', 'بند')}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void toggleGalleryVisibility(activeMediaBox.item.id)}
                    className={secondaryBtnClass}
                  >
                    {activeMediaBox.item.is_public === 1 ? <Eye className="w-3.5 h-3.5 text-ds-gold" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>
                      {activeMediaBox.item.is_public === 1 ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Admin Only', 'صرف ایڈمن')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeGalleryItem(activeMediaBox.item.id)}
                    className={dangerBtnClass}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Delete', 'حذف کریں')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Edit Profile & Showcase Info Modal */}
      {editingOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveProfileDetails}
            className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${
              isDark ? 'border-zinc-800 divide-zinc-800 bg-ds-obsidian-soft text-white' : 'border-zinc-200 divide-zinc-100 bg-white text-ds-text'
            }`}
          >
            <div className="px-5 py-4 flex items-center justify-between shrink-0">
              <h3 className="font-display font-bold text-base">
                {tr(lang, 'Edit Personal & Partner Info', 'ذاتی اور پارٹنر معلومات ایڈٹ کریں')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOpen(false)}
                className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-white/10 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100 hover:text-ds-text'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Full Name', 'پورا نام')}
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Handle (@username)', 'ہینڈل (@username)')}
                  </label>
                  <input
                    value={handle}
                    onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ''))}
                    placeholder="asif.pro"
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Profile Bio / Tagline', 'پروفائل تعارف')}
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                  </label>
                  <input
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'City', 'شہر')}
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={inputClass}
                  >
                    <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                    <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                    <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                    <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                  </select>
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Operating Area', 'سروس کا علاقہ')}
                  </label>
                  <input
                    value={operatingArea}
                    onChange={(e) => setOperatingArea(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button type="button" onClick={() => setEditingOpen(false)} className={secondaryBtnClass}>
                  {tr(lang, 'Cancel', 'منسوخ')}
                </button>
                <button type="submit" disabled={saving} className={primaryBtnClass}>
                  {saving ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Save Changes', 'محفوظ کریں')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal 5: Passenger Public View Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`rounded-t-3xl sm:rounded-3xl max-w-lg w-full max-h-[90dvh] overflow-y-auto shadow-2xl border divide-y pb-[max(1.25rem,env(safe-area-inset-bottom))] ${
            isDark ? 'bg-ds-obsidian-soft border-zinc-800 divide-zinc-800 text-white' : 'bg-white border-zinc-200 divide-zinc-100 text-ds-text'
          }`}>
            <div className={`px-5 py-4 flex items-center justify-between sticky top-0 z-10 ${
              isDark ? 'bg-ds-obsidian-soft' : 'bg-white'
            }`}>
              <span className="font-display font-bold text-sm">
                {tr(lang, 'Passenger Public View Preview', 'مسافر کو نظر آنے والی پروفائل')}
              </span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className={`p-2 rounded-2xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-100 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!profilePublished ? (
              <div className="p-8 text-center space-y-3">
                <Lock className="w-10 h-10 text-ds-gold mx-auto" />
                <h4 className="font-display font-bold text-lg">
                  {tr(lang, 'Profile Is Currently Private', 'پروفائل پرائیویٹ ہے')}
                </h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(
                    lang,
                    'Only you and Super Admin can see your photos right now. Enable "Public" to display selected photos to Passengers.',
                    'آپ نے ابھی پروفائل پبلش نہیں کی۔ صرف آپ اور ایڈمن آپ کی تصاویر دیکھ سکتے ہیں۔'
                  )}
                </p>
              </div>
            ) : (
              <div className="pb-6">
                <div className="relative h-36 bg-ds-obsidian">
                  {resolvedCover && coverIsPublic ? (
                    <img src={resolvedCover} alt="Public Cover" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400">
                      {tr(lang, 'Cover Photo Hidden by Driver', 'کور فوٹو پرائیویٹ ہے')}
                    </div>
                  )}
                </div>
                <div className="px-5 -mt-10">
                  <div className="w-20 h-20 rounded-full border-4 border-white bg-ds-obsidian overflow-hidden flex items-center justify-center shadow">
                    {resolvedAvatar && avatarIsPublic ? (
                      <img src={resolvedAvatar} alt={fullName} className="w-full h-full object-cover" />
                    ) : (
                      <UserCheck className="w-7 h-7 text-ds-gold" />
                    )}
                  </div>
                  <h4 className="font-display font-bold text-lg mt-2">{fullName}</h4>
                  <p className={`text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>@{handle || defaultHandle}</p>
                  {bio && <p className={`text-xs mt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>{bio}</p>}

                  <div className="mt-4 space-y-2">
                    <p className="text-xs font-bold">
                      {tr(lang, 'Visible Public Photos', 'پبلک ڈسپلے تصاویر')}
                    </p>
                    {gallery.filter((g) => g.is_public === 1).length === 0 &&
                    documents.filter((d) => d.is_public === 1).length === 0 ? (
                      <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tr(
                          lang,
                          'No public photos enabled yet. Sensitive ID docs stay hidden unless unlocked.',
                          'ابھی کوئی پبلک تصویر آن نہیں ہے۔ شناختی دستاویزات بند رہتی ہیں۔'
                        )}
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {gallery
                          .filter((g) => g.is_public === 1)
                          .map((g) => (
                            <img
                              key={g.id}
                              src={g.url}
                              alt={g.caption}
                              className={`w-full h-24 object-cover rounded-xl border ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}
                            />
                          ))}
                        {documents
                          .filter((d) => d.is_public === 1 && d.doc_type !== 'profile_photo')
                          .map((d) => (
                            <img
                              key={d.id}
                              src={d.file_data_url}
                              alt={d.doc_type}
                              className={`w-full h-24 object-cover rounded-xl border ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}
                            />
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {qrModalOpen && (
        <DriverQrStickerModal
          driver={{
            id: user.id || profile.user_id,
            fullName: fullName || user.full_name,
            cnicNumber: profile.cnic_number,
            city: profile.operating_city || city || user.city,
            vehicleCategoryId: profile.vehicle_category_id,
            vehicleName: profile.vehicle_name,
            vehicleNumber: profile.vehicle_number,
            avatarUrl: resolvedAvatar,
            verificationStatus: profile.verification_status,
            completedTrips: profile.completed_trips_count ?? tripsCount,
            avgRating: profile.avg_rating ?? null,
            ratingCount: profile.rating_count ?? 0,
            captainTier: profile.captain_tier ?? null,
          }}
          lang={lang}
          onClose={() => setQrModalOpen(false)}
        />
      )}

      {scannerDocType && (
        <DocumentCameraScannerModal
          open={Boolean(scannerDocType)}
          docType={scannerDocType}
          docLabel={
            lang === 'ur'
              ? DOC_FRIENDLY_LABELS[scannerDocType].ur
              : DOC_FRIENDLY_LABELS[scannerDocType].en
          }
          lang={lang}
          onClose={() => setScannerDocType(null)}
          onComplete={async ({ fileName, fileDataUrl, ocrData }) => {
            await persistCapturedDoc(scannerDocType, fileDataUrl, fileName, ocrData);
          }}
        />
      )}
    </div>
  );
};
