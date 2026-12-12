import React, { useRef, useState } from 'react';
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
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
import { DriverQrStickerModal } from '../../components/DriverQrStickerModal';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import { apiRequest, isBackendOfflineError, isNotFoundOrOfflineError } from '../../utils/api';
import { compressAndReadUploadFile } from '../../utils/imageUpload';
import { downloadWalletStatementPdf } from '../../utils/pdfGenerator';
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
        <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>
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
              ? 'bg-[#15151A] border border-zinc-800 text-zinc-300 hover:text-white hover:border-[#D4A017]/40'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-[#D4A017]" />
          <span>{tr(lang, 'PDF Statement', 'اسٹیٹمنٹ پی ڈی ایف')}</span>
        </button>
      </div>

      {/* Available Balance Card (Obsidian & Gold Luxury — Matching Passenger Wallet) */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-[#1A1713] via-[#121110] to-[#0A0A0C] border border-[#D4A017]/35 shadow-xl text-white relative overflow-hidden">
        <div className="absolute top-0 right-0 w-48 h-48 bg-[#D4A017]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-[#D4AF37]/80 font-medium">
              {tr(lang, 'Available Balance', 'دستیاب بیلنس')}
            </span>
            <div className="w-6 h-6 rounded-md border border-[#D4A017]/30 flex items-center justify-center text-[10px] font-serif text-[#D4A017]">
              PR
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-display text-4xl sm:text-5xl font-black text-white tracking-tight tabular-nums">
              Rs. {earnings.availableBalancePkr.toLocaleString()}
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#D4A017]/15 border border-[#D4A017]/30 text-[#F4C430]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F4C430]" />
              <span>PRO RIDER · {tr(lang, 'Driver Mode', 'ڈرائیور موڈ')}</span>
            </div>
          </div>

          <div className="border-t border-zinc-800/80 pt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[10px] text-zinc-400">
                {tr(lang, 'Gross Fares', 'کل کرایہ')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-zinc-200 mt-0.5 tabular-nums">
                Rs. {earnings.grossEarnings.toLocaleString()}
              </div>
            </div>
            <div className="border-x border-zinc-800/80">
              <div className="text-[10px] text-zinc-400">
                {tr(lang, 'Commission', 'کمیشن')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
                Rs. {earnings.totalCommission.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl bg-[#D4A017]/15 border border-[#D4A017]/30 flex items-center justify-center text-[#D4A017]">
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${
              isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-[#0D0D10]'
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${
              isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-[#0D0D10]'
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
              className="text-xs text-[#D4A017] font-semibold hover:underline"
            >
              {showAllTxs ? tr(lang, 'Show less', 'کم دیکھیں') : tr(lang, 'View all', 'سب دیکھیں')}
            </button>
          )}
        </div>

        <div
          className={`rounded-2xl border divide-y overflow-hidden ${
            isDark
              ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60'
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
                      <div className="text-[10px] text-zinc-500 truncate">
                        {(tx.payment_method || tx.type || 'WALLET').toUpperCase()} · {tx.tx_ref}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                        isCredit ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {isCredit ? '+' : '-'} Rs. {Number(tx.amount_pkr).toLocaleString()}
                    </div>
                    <div className="text-[10px] text-zinc-500 capitalize">{statusLabel}</div>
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
        className="w-full h-12 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 active:scale-[0.98] transition-transform"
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
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#D4A017]/20 flex items-center justify-center text-[#D4A017]">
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
                            ? 'bg-[#E5B83B] border-[#E5B83B] text-black shadow-sm'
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
                <div className="rounded-xl bg-[#1A1813] border border-[#D4A017]/40 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                  <div className="font-bold text-[#E5B83B]">
                    {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
                  </div>
                  <div className="font-mono text-xs">
                    JazzCash / EasyPaisa: <strong className="text-white">0312-5007782</strong>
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
                      <ImagePlus className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                      <span className="truncate">
                        {proofFileName || tr(lang, 'Upload Slip', 'رسید اپلوڈ کریں')}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-xs shadow-md disabled:opacity-50"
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
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#D4A017]/20 flex items-center justify-center text-[#D4A017]">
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
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-xs shadow-md disabled:opacity-50"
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
];

// Screen 30: Pro Partner Clean Profile (Matched to Passenger Mode) + Compact Documents Mini-Cards Vault
export const PartnerProfileView: React.FC<{
  user: User;
  profile: PartnerProfile;
  documents: PartnerDocument[];
  tripsCount?: number;
  lang?: Language;
  unreadNotifications?: number;
  onOpenNotifications?: () => void;
  onOpenSupport?: () => void;
  onOpenDocsTab?: () => void;
  onOpenVehicleTab?: () => void;
  onOpenRoutesTab?: () => void;
  onChangeLang?: (l: Language) => void;
  onUpdated: (u: User) => void;
  onProfileUpdated: (p: PartnerProfile) => void;
  onLocalDocumentSaved?: (doc: PartnerDocument) => void;
  onToggleDocVisibility?: (docType: PartnerDocument['doc_type'], isPublic: boolean) => Promise<void> | void;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}> = ({
  user,
  profile,
  documents,
  tripsCount = 0,
  lang = 'en',
  unreadNotifications = 0,
  onOpenNotifications,
  onOpenSupport,
  onOpenDocsTab,
  onOpenVehicleTab,
  onOpenRoutesTab,
  onChangeLang,
  onUpdated,
  onProfileUpdated,
  onLocalDocumentSaved,
  onToggleDocVisibility,
  onRefresh,
  onLogout,
}) => {
  const { firebaseUser, syncPartnerDocument } = useFirebase();
  const { themeId, setThemeId, isDark } = useTheme();
  const toast = useToast();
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

      if (firebaseUser?.emailVerified) {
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

  return (
    <div className="space-y-6 max-w-lg mx-auto pb-24 md:pb-8 w-full min-w-0">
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

      {/* Compact Horizontal Boxed Profile Header */}
      <div className={`rounded-3xl border border-[#D4A017]/40 p-4 sm:p-5 shadow-xs space-y-3 ${
        isDark ? 'bg-[#14141A] text-white' : 'bg-white text-[#0D0D10]'
      }`}>
        <div className="flex items-center gap-4">
          <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0">
            <div className="w-full h-full rounded-2xl p-1 border-2 border-[#D4A017] bg-gradient-to-br from-zinc-900 to-black shadow-md overflow-hidden flex items-center justify-center">
              {resolvedAvatar ? (
                <img src={resolvedAvatar} alt={fullName || user.full_name} className="w-full h-full rounded-xl object-cover" />
              ) : (
                <div className="w-full h-full rounded-xl bg-[#16161D] flex items-center justify-center text-xl font-serif font-black text-[#E5B83B]">
                  {initials}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => selfieInputRef.current?.click()}
              title={tr(lang, 'Update Photo', 'تصویر بدلیں')}
              className="pr-no-recolor absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] flex items-center justify-center shadow-sm"
            >
              <Camera className="w-3 h-3" />
            </button>
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`font-display text-base sm:text-lg font-black truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {fullName || user.full_name}
                </span>
                <CheckCircle2 className={`w-4 h-4 shrink-0 ${isApproved ? 'text-[#D4A017] fill-[#D4A017]/20' : 'text-zinc-400'}`} />
              </div>
              <div className="px-2 py-0.5 rounded-full bg-[#FFF8E1] border border-[#D4A017]/50 text-[#9E730B] font-mono text-[10px] font-extrabold shrink-0">
                ★ {profile.avg_rating ? profile.avg_rating.toFixed(1) : '4.5'}
              </div>
            </div>

            <div className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {profile.vehicle_name || tr(lang, 'Verified Sedan Partner', 'تصدیق شدہ سیڈان پارٹنر')} · {profile.vehicle_number || tr(lang, 'Registered', 'رجسٹرڈ')}
            </div>

            <div className={`text-[10px] flex items-center gap-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              <span>{city}</span>
              <span>·</span>
              <span className={isApproved ? 'text-emerald-500 font-bold' : 'text-[#D4A017] font-bold'}>
                {isApproved ? tr(lang, 'Verified Pro', 'ویریفائیڈ پرو') : tr(lang, 'Pending Review', 'زیر جائزہ')}
              </span>
            </div>
          </div>
        </div>

        <div className={`border-t pt-3 flex items-center justify-between gap-2 text-xs ${isDark ? 'border-white/10' : 'border-[#E5DECD]'}`}>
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
            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border shrink-0 transition-colors ${
              profilePublished
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700'
                : 'border-[#D4A017]/50 bg-[#FFF8E1] text-[#9E730B]'
            }`}
          >
            {profilePublished ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Private', 'پرائیویٹ')}
          </button>
        </div>
      </div>

      {/* Full-Screen Drill-Down Sub-Page OR Categorized Main Menu */}
      {subScreen !== 'main' ? (
        <div className={`space-y-6 w-full ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
          {/* Top Header with Back Button */}
          <div className={`sticky top-0 z-30 flex items-center justify-between p-4 border-b backdrop-blur-md ${
            isDark ? 'bg-[#121217]/95 border-white/10' : 'bg-white/95 border-[#E5DECD]'
          }`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSubScreen('main')}
                className={`p-2 rounded-xl border transition-colors ${
                  isDark ? 'border-white/15 bg-white/5 hover:bg-white/10' : 'border-[#E5DECD] bg-white hover:bg-zinc-100'
                }`}
              >
                <ArrowLeft className={`w-5 h-5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
              <h2 className="font-display font-black text-base sm:text-lg">
                {subScreen === 'instant_booking' && tr(lang, 'Instant Booking Settings', 'انسٹنٹ بکنگ سیٹنگز')}
                {subScreen === 'ride_sharing' && tr(lang, 'Ride Sharing Settings', 'رائیڈ شیئرنگ سیٹنگز')}
                {subScreen === 'fuel_sharing' && tr(lang, 'Fuel Sharing Settings', 'فول شیئرنگ سیٹنگز')}
                {subScreen === 'privacy' && tr(lang, 'Privacy & Route Visibility', 'پرائیویسی اور روٹ ویزیبلٹی')}
                {subScreen === 'ai_toggle' && tr(lang, 'AI Copilot & Suggestions', 'اے آئی کوپائلٹ اور تجاویز')}
                {subScreen === 'system_toggle' && tr(lang, 'System Status & Dispatcher', 'سسٹم اسٹیٹس اور ڈسپیچر')}
                {subScreen === 'themes' && tr(lang, 'App Themes (Light / Dark / Gold)', 'ایپ تھیمز')}
                {subScreen === 'effects' && tr(lang, 'Sound & Vibration Effects', 'ساؤنڈ اور وائبریشن ایفیکٹس')}
                {subScreen === 'mapping_settings' && tr(lang, 'Mapping & GPS Settings', 'میپنگ اور جی پی ایس سیٹنگز')}
                {subScreen === 'want_rides' && tr(lang, 'Which Ride I Want (Preferences)', 'پسندیدہ رائیڈز')}
                {subScreen === 'dont_want_rides' && tr(lang, 'Which Ride I Don’t Want (Blocked)', 'ناپسندیدہ / بلاکڈ رائیڈز')}
                {subScreen === 'my_car' && tr(lang, 'My Car Details & Registration', 'میری گاڑی اور رجسٹریشن')}
                {subScreen === 'documents' && tr(lang, 'My Documentation & CNIC Vault', 'میری دستاویزات اور سی N IC')}
                {subScreen === 'about' && tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}
                {subScreen === 'delete_account' && tr(lang, 'Delete Account Confirmation', 'اکاؤنٹ حذف کرنے کی تصدیق')}
                {subScreen === 'edit_profile' && tr(lang, 'Edit Profile Details', 'پروفائل کی تفصیلات ایڈٹ کریں')}
              </h2>
            </div>
            <span className="text-xs font-mono text-[#D4A017] font-bold">Pro Partner</span>
          </div>

          {/* Sub-Screen Content Body */}
          <div className="p-4 sm:p-5 space-y-4">
            {subScreen === 'instant_booking' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Zap className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Instant Booking & Auto-Accept', 'انسٹنٹ بکنگ اور خودکار قبولیت')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Configure automatic passenger matching for instant rides.', 'فوری رائیڈز کے لیے مسافروں کی خودکار میچنگ سیٹ کریں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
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
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Settings', 'سیٹنگز محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'ride_sharing' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Users className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Ride Sharing Mode', 'رائیڈ شیئرنگ موڈ')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Allow multiple passengers to share seats on your route.', 'ایک ہی روٹ پر متعدد مسافروں کو نشستیں شیئر کرنے کی اجازت دیں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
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
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Preference', 'ترجیح محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'fuel_sharing' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Fuel className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Fuel Cost Split & Sharing', 'فول کاسٹ اسپلٹ اور شیئرنگ')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Calculate exact fuel split per kilometer for long distance routes.', 'لمبے فاصلے کے روٹس کے لیے فی کلومیٹر فیول کا حساب کتاب کریں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-2">
                  <div className="text-xs font-bold">{tr(lang, 'Current Fuel Rate Calculation', 'موجودہ فیول ریٹ کیلکولیشن')}</div>
                  <div className="text-xs text-zinc-500">{tr(lang, 'Rs. 280 / Liter · 12 km/l average fuel economy', 'روپے 280 / لیٹر · 12 کلومیٹر فی لیٹر اوسط')}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    toast.success(tr(lang, 'Fuel sharing settings saved.', 'فول شیئرنگ سیٹنگز محفوظ ہو گئیں۔'));
                    setSubScreen('main');
                  }}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Fuel Settings', 'فول سیٹنگز محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'privacy' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Lock className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Privacy & Route Visibility', 'پرائیویسی اور روٹ ویزیبلٹی')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Control who can view your profile, route schedule and contact details.', 'کنٹرول کریں کہ کون آپ کا پروفائل، روٹ اور رابطہ نمبر دیکھ سکتا ہے۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>{tr(lang, 'Public Profile Visibility', 'پبلک پروفائل ویزیبلٹی')}</span>
                    <input
                      type="checkbox"
                      checked={profilePublished}
                      onChange={(e) => void handleTogglePublish()}
                      className="accent-[#D4A017] w-4 h-4"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Back to Profile', 'پروفائل پر واپس جائیں')}
                </button>
              </div>
            )}

            {subScreen === 'ai_toggle' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Sparkles className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'AI Copilot & Suggestions', 'اے آئی کوپائلٹ اور تجاویز')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Enable autonomous AI demand predictions and smart route pricing.', 'خودکار اے آئی ڈیمانڈ پیشگوئی اور سمارٹ روٹ پرائسنگ فعال کریں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>{tr(lang, 'PRO RIDER AI Copilot Active', 'پرو رائڈر اے آئی کوپائلٹ فعال')}</span>
                    <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save & Close', 'محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'system_toggle' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'System ON / OFF Status', 'سسٹم آن / آف اسٹیٹس')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Manage background GPS tracking and live dispatch status.', 'بیک گراؤنڈ جی پی ایس ٹریکنگ اور لائیو ڈسپیچ اسٹیٹس کا انتظام کریں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>{tr(lang, 'Captain Online Dispatcher', 'کیپٹن آن لائن ڈسپیچر')}</span>
                    <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Confirm', 'تصدیق کریں')}
                </button>
              </div>
            )}

            {subScreen === 'themes' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Palette className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Themes & Appearance', 'تھیمز اور اپیئرنس')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Select your preferred visual theme for day or night driving.', 'دن یا رات کی ڈرائیونگ کے لیے اپنا پسندیدہ تھیم منتخب کریں۔')}</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'classic-ivory', labelEn: 'Light', labelUr: 'لائٹ', Icon: Sun },
                    { id: 'obsidian-gold', labelEn: 'Dark', labelUr: 'ڈارک', Icon: Moon },
                    { id: 'pearl-marble', labelEn: 'Gold', labelUr: 'گولڈ', Icon: Sparkles },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setThemeId(t.id as any)}
                      className={`py-3 px-3 rounded-2xl border text-xs font-bold flex flex-col items-center justify-center gap-2 ${
                        themeId === t.id ? 'bg-[#D4A017] border-[#D4A017] text-[#0D0D10]' : 'border-[#E5DECD] bg-white text-[#0D0D10]'
                      }`}
                    >
                      <t.Icon className="w-5 h-5" />
                      <span>{tr(lang, t.labelEn, t.labelUr)}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Done', 'مکمل')}
                </button>
              </div>
            )}

            {subScreen === 'effects' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Bell className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Sound & Vibration Effects', 'ساؤنڈ اور وائبریشن ایفیکٹس')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Customize ring tones and haptic alerts for new ride requests.', 'نئی رائیڈ کی درخواستوں کے لیے رنگ ٹونز اور الرٹس حسب ضرورت بنائیں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-3">
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>{tr(lang, 'Ride Bell Sound Alert', 'رائیڈ بیل ساؤنڈ الرٹ')}</span>
                    <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                  </label>
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>{tr(lang, 'Haptic Vibration on Request', 'وائبریشن الرٹ')}</span>
                    <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Settings', 'سیٹنگز محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'mapping_settings' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Route className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Mapping & GPS Navigation', 'میپنگ اور جی پی ایس نیویگیشن')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Configure live GPS tracking frequency and route mapping provider.', 'لائیو جی پی ایس ٹریکنگ فریکوینسی اور روٹ میپنگ فراہم کنندہ سیٹ کریں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FFF8E1]/40 border border-[#D4A017]/30 space-y-2">
                  <div className="text-xs font-bold">{tr(lang, 'Active GPS Provider: Google Maps API', 'ایکٹیو جی پی ایس پرووائڈر: گوگل میپس')}</div>
                  <div className="text-xs text-zinc-500">{tr(lang, 'High accuracy GPS polling is enabled for real-time tracking.', 'ریئل ٹائم ٹریکنگ کے لیے ہائی ایکوریسی جی پی ایس فعال ہے۔')}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Mapping Settings', 'محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'want_rides' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Which Ride I Want (Preferences)', 'پسندیدہ رائیڈز')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Select your preferred ride types, vehicle categories and routes.', 'اپنی پسندیدہ رائیڈ کی اقسام اور روٹس منتخب کریں۔')}</p>
                  </div>
                </div>
                <div className="space-y-2">
                  {['Sedan Comfort (Rs. 250+ base)', 'AC Economy Shared', 'Long Distance Intercity (Islamabad - Lahore)', 'Office Pick & Drop Monthly'].map((item, idx) => (
                    <label key={idx} className="flex items-center justify-between p-3 rounded-2xl border bg-white border-[#E5DECD] text-xs font-semibold cursor-pointer">
                      <span className="text-[#0D0D10]">{item}</span>
                      <input type="checkbox" defaultChecked className="accent-[#D4A017] w-4 h-4" />
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Preferences', 'ترجیحات محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'dont_want_rides' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <X className="w-6 h-6 text-rose-500" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'Which Ride I Don’t Want (Blocked)', 'ناپسندیدہ / بلاکڈ رائیڈز')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Block specific routes or passenger categories you wish to avoid.', 'مخصوص روٹس یا مسافروں کو بلاک کریں جن سے آپ گریز کرنا چاہتے ہیں۔')}</p>
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700 space-y-2">
                  <div className="font-bold">{tr(lang, 'No active ride filters applied', 'کوئی فلٹر فعال نہیں')}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Filters', 'فلٹرز محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'my_car' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Car className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'My Car Details & Registration', 'میری گاڑی اور رجسٹریشن')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'View and update your registered vehicle information.', 'اپنی رجسٹرڈ گاڑی کی تفصیلات دیکھیں۔')}</p>
                  </div>
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="font-bold block mb-1 text-zinc-500">{tr(lang, 'Vehicle Model / Name', 'گاڑی کا ماڈل / نام')}</label>
                    <input
                      type="text"
                      defaultValue={profile.vehicle_name || 'Toyota Corolla Sedan'}
                      className="w-full p-3 rounded-xl border bg-white border-[#E5DECD] text-[#0D0D10]"
                    />
                  </div>
                  <div>
                    <label className="font-bold block mb-1 text-zinc-500">{tr(lang, 'Vehicle Registration Number', 'گاڑی کا نمبر')}</label>
                    <input
                      type="text"
                      defaultValue={profile.vehicle_number || 'ISB-786'}
                      className="w-full p-3 rounded-xl border bg-white border-[#E5DECD] text-[#0D0D10]"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    toast.success(tr(lang, 'Car details updated successfully.', 'گاڑی کی تفصیلات اپڈیٹ ہو گئیں۔'));
                    setSubScreen('main');
                  }}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Save Car Details', 'گاڑی کی تفصیلات محفوظ کریں')}
                </button>
              </div>
            )}

            {subScreen === 'documents' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <FileText className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-sm">{tr(lang, 'My Documentation & CNIC Vault', 'میری دستاویزات اور سی این آئی سی')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'CNIC, Driving Licence, and vehicle documents verification vault.', 'شناختی کارڈ، ڈرائیونگ لائسنس اور گاڑی کے کاغذات۔')}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {DOC_SLOTS_ORDER.map((docType) => {
                    const doc = documents.find((d) => d.doc_type === docType);
                    const labelObj = DOC_FRIENDLY_LABELS[docType];
                    const hasImg = Boolean(doc?.file_data_url);
                    return (
                      <div key={docType} className="p-3 rounded-2xl border bg-white border-[#E5DECD] space-y-2">
                        <div className="text-xs font-bold truncate text-[#0D0D10]">{lang === 'ur' ? labelObj.ur : labelObj.en}</div>
                        <div className="h-20 rounded-xl bg-zinc-100 overflow-hidden flex items-center justify-center">
                          {hasImg ? <img src={doc!.file_data_url} alt="" className="w-full h-full object-cover" /> : <FileText className="w-6 h-6 text-zinc-400" />}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            pendingDocSlotRef.current = docType;
                            docSlotInputRef.current?.click();
                          }}
                          className="w-full py-1.5 rounded-xl bg-[#FFF8E1] border border-[#D4A017]/40 text-[#9E730B] font-bold text-[10px]"
                        >
                          {hasImg ? tr(lang, 'Update Document', 'اپڈیٹ کریں') : tr(lang, 'Upload Now', 'اپ لوڈ کریں')}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Done', 'مکمل')}
                </button>
              </div>
            )}

            {subScreen === 'about' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Info className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-display font-black text-base">{tr(lang, 'PRO RIDER AI v5.8', 'پرو رائڈر اے آئی v5.8')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Autonomous Ride-Sharing & Daily Commute Platform for Pakistan.', 'پاکستان کا خودکار رائیڈ شیئرنگ اور ڈیلی کموٹ پلیٹ فارم۔')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubScreen('main')}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Back to Profile', 'واپس جائیں')}
                </button>
              </div>
            )}

            {subScreen === 'delete_account' && (
              <div className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <Trash2 className="w-6 h-6 text-rose-500" />
                  <div>
                    <h3 className="font-bold text-base text-rose-600">{tr(lang, 'Delete Partner Account', 'پارٹنر اکاؤنٹ حذف کریں')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'This action is permanent and will remove your partner records.', 'یہ عمل مستقل ہے اور آپ کا ریکارڈ ہٹا دے گا۔')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    window.history.pushState({}, '', '/delete-account');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}
                  className="w-full py-3 rounded-2xl bg-rose-600 text-white font-bold text-xs shadow-md"
                >
                  {tr(lang, 'Proceed to Account Deletion Page', 'اکاؤنٹ ڈیلیشن پیج پر جائیں')}
                </button>
              </div>
            )}

            {subScreen === 'edit_profile' && (
              <form onSubmit={handleSaveProfileDetails} className={`rounded-3xl border p-5 space-y-4 ${isDark ? 'bg-[#14141A] border-white/15' : 'bg-white border-[#E5DECD]'}`}>
                <div className="flex items-center gap-3">
                  <UserIcon className="w-6 h-6 text-[#D4A017]" />
                  <div>
                    <h3 className="font-bold text-base">{tr(lang, 'Edit Profile Details', 'پروفائل کی تفصیلات ایڈٹ کریں')}</h3>
                    <p className="text-xs text-zinc-500">{tr(lang, 'Update your name, WhatsApp number, and operating city.', 'اپنا نام، واٹس ایپ نمبر اور شہر اپڈیٹ کریں۔')}</p>
                  </div>
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="font-bold block mb-1 text-zinc-500">{tr(lang, 'Full Name', 'پورا نام')}</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full p-3 rounded-xl border bg-white border-[#E5DECD] text-[#0D0D10]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold block mb-1 text-zinc-500">{tr(lang, 'WhatsApp Number', 'واٹس ایپ نمبر')}</label>
                    <input
                      type="text"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="w-full p-3 rounded-xl border bg-white border-[#E5DECD] text-[#0D0D10]"
                    />
                  </div>
                  <div>
                    <label className="font-bold block mb-1 text-zinc-500">{tr(lang, 'City / Operating Area', 'شہر / آپریٹنگ ایریا')}</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full p-3 rounded-xl border bg-white border-[#E5DECD] text-[#0D0D10]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-bold text-xs shadow-md disabled:opacity-50"
                >
                  {saving ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Save Changes', 'تبدیلیاں محفوظ کریں')}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        /* Categorized Main Menu Matching Reference Screenshot */
        <div className="space-y-5">
          {/* RIDES Section */}
          <div className="space-y-2">
            <h3 className={`text-xs font-black uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'RIDES', 'رائیڈز')}
            </h3>
            <div className={`rounded-3xl border divide-y overflow-hidden shadow-sm ${
              isDark ? 'bg-[#14141A] border-white/15 divide-white/10 text-white' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 text-[#0D0D10]'
            }`}>
              <button
                type="button"
                onClick={() => setSubScreen('instant_booking')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Zap className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Instant Booking', 'انسٹنٹ بکنگ')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Instant Booking settings', 'اگلا صفحہ انسٹنٹ بکنگ سیٹنگز کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('ride_sharing')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Users className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Ride Sharing on/off', 'اگلا صفحہ رائیڈ شیئرنگ آن/آف کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('fuel_sharing')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Fuel className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Fuel Sharing', 'فول شیئرنگ')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Fuel Sharing cost split', 'اگلا صفحہ فیول شیئرنگ کاسٹ اسپلٹ کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* PRIVACY & AI Section */}
          <div className="space-y-2">
            <h3 className={`text-xs font-black uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'PRIVACY & AI', 'پرائیویسی اور اے آئی')}
            </h3>
            <div className={`rounded-3xl border divide-y overflow-hidden shadow-sm ${
              isDark ? 'bg-[#14141A] border-white/15 divide-white/10 text-white' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 text-[#0D0D10]'
            }`}>
              <button
                type="button"
                onClick={() => setSubScreen('privacy')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Lock className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Privacy', 'پرائیویسی')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Who can see my route', 'اگلا صفحہ روٹ ویزیبلٹی کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('ai_toggle')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'AI ON OFF', 'اے آئی آن آف')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens AI suggestions on/off', 'اگلا صفحہ اے آئی تجاویز آن/آف کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('system_toggle')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'System ON OFF', 'سسٹم آن آف')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens System on/off', 'اگلا صفحہ سسٹم آن/آف کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* APP Section */}
          <div className="space-y-2">
            <h3 className={`text-xs font-black uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'APP', 'ایپ')}
            </h3>
            <div className={`rounded-3xl border divide-y overflow-hidden shadow-sm ${
              isDark ? 'bg-[#14141A] border-white/15 divide-white/10 text-white' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 text-[#0D0D10]'
            }`}>
              <button
                type="button"
                onClick={() => setSubScreen('themes')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Palette className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Themes', 'تھیمز')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Light Dark Gold themes', 'اگلا صفحہ لائٹ ڈارک گولڈ تھیمز کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('effects')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Bell className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Effects', 'ایفیکٹس')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Sound Vibration effects', 'اگلا صفحہ ساؤنڈ اور وائبریشن ایفیکٹس کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('mapping_settings')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Route className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Mapping Settings', 'میپنگ سیٹنگز')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Map GPS settings', 'اگلا صفحہ میپ جی پی ایس سیٹنگز کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('want_rides')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Which Ride I Want', 'پسندیدہ رائیڈز')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Ride preferences', 'اگلا صفحہ رائیڈ ترجیحات کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('dont_want_rides')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <X className="w-4 h-4 text-rose-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Which Ride I Don’t Want', 'ناپسندیدہ رائیڈز')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Blocked rides', 'اگلا صفحہ بلاکڈ رائیڈز کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* MY ACCOUNT Section */}
          <div className="space-y-2">
            <h3 className={`text-xs font-black uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'MY ACCOUNT', 'مائی اکاؤنٹ')}
            </h3>
            <div className={`rounded-3xl border divide-y overflow-hidden shadow-sm ${
              isDark ? 'bg-[#14141A] border-white/15 divide-white/10 text-white' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 text-[#0D0D10]'
            }`}>
              <button
                type="button"
                onClick={() => setSubScreen('my_car')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Car className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'My Car', 'میری گاڑی')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Car details edit', 'اگلا صفحہ گاڑی کی تفصیلات ایڈٹ کرتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('documents')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'My Documentation', 'میری دستاویزات')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens CNIC License documents', 'اگلا صفحہ سی این آئی سی اور لائسنس ڈاکومেন্টস کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('about')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-[#FFF8E1]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Info className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'About', 'تعارف')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens About app', 'اگلا صفحہ ایپ کی معلومات کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setSubScreen('delete_account')}
                className="w-full p-4 flex items-center justify-between text-start hover:bg-red-500/10 transition-colors text-rose-600"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{tr(lang, 'Delete My Account', 'اکاؤنٹ حذف کریں')}</div>
                    <div className="text-[10px] text-zinc-500">{tr(lang, 'Next opens Delete account confirm', 'اگلا صفحہ اکاؤنٹ ڈیلیشن کنفرمیشن کھولتا ہے')}</div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-rose-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* Prominent Edit Profile Button at Bottom */}
          <button
            type="button"
            onClick={() => setSubScreen('edit_profile')}
            className="w-full py-4 rounded-3xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] font-display font-black text-sm tracking-wider shadow-md hover:bg-black transition-colors"
          >
            {tr(lang, 'Edit Profile', 'پروفائل ایڈٹ کریں')}
          </button>

          {/* Logout Button */}
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-3.5 rounded-3xl border border-red-500/35 bg-red-500/10 text-red-500 font-bold text-xs flex items-center justify-center gap-2 hover:bg-red-500/20 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{tr(lang, 'Log Out of Partner Account', 'پارٹنر اکاؤنٹ سے لاگ آؤٹ کریں')}</span>
          </button>
        </div>
      )}

      {/* Modal 1: Compact Driver Documents & Media Mini-Cards Vault */}
      {docsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col ${
            isDark ? 'bg-[#121217] border-white/15 text-white' : 'bg-[#FFFDF9] border-[#D4A017]/45 text-[#0D0D10]'
          }`}>
            {/* Header */}
            <div className={`px-5 py-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${
              isDark ? 'bg-[#181820] border-white/10' : 'bg-[#FFF8E1] border-[#E5DECD]'
            }`}>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm sm:text-base truncate">
                  {tr(lang, 'Driver Documents & Media', 'ڈرائیور دستاویزات اور تصاویر')}
                </h3>
                <p className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {uploadedDocsCount}/6 {tr(lang, 'Uploaded', 'اپ لوڈ شدہ')} · {approvedDocsCount}{' '}
                  {tr(lang, 'Approved', 'منظور شدہ')}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                    isDark ? 'border-white/15 bg-[#22222C] text-white hover:border-[#D4A017]' : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
                  }`}
                >
                  <Eye className="w-3 h-3 text-[#D4A017]" />
                  <span>{tr(lang, 'Preview', 'پریویو')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocsModalOpen(false)}
                  className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-200/70 text-zinc-600'}`}
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 flex-1 min-h-0 overflow-y-auto">
              {/* Verification Documents Small Mini-Box Grid */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4A017]">
                    {tr(lang, 'Verification Cards (Tap to Open)', 'تصدیقی ڈبے (تفصیل کے لیے دبائیں)')}
                  </span>
                  {onOpenDocsTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setDocsModalOpen(false);
                        onOpenDocsTab();
                      }}
                      className="text-[11px] font-bold text-[#D4A017] hover:underline"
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
                        className="group rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] bg-white border-[#E5DECD] hover:border-[#D4A017] shadow-2xs"
                      >
                        <div className="relative w-full h-16 sm:h-20 rounded-xl overflow-hidden flex items-center justify-center bg-[#FAF6EC]">
                          {hasImg ? (
                            <img
                              src={doc!.file_data_url}
                              alt={labelObj.en}
                              className={`w-full h-full object-cover ${!isPublic ? 'opacity-80' : ''}`}
                            />
                          ) : (
                            <FileText className="w-6 h-6 text-[#D4A017]/60" />
                          )}

                          {/* Tiny corner status dot */}
                          <span
                            className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-white/80 ${
                              !hasImg
                                ? 'bg-zinc-400'
                                : doc?.status === 'approved'
                                ? 'bg-emerald-500'
                                : doc?.status === 'rejected'
                                ? 'bg-rose-500'
                                : 'bg-[#F4C430]'
                            }`}
                          />

                          {/* Tiny lock/eye indicator */}
                          {hasImg && (
                            <span
                              className={`absolute top-1 right-1 p-1 rounded-md backdrop-blur ${
                                isPublic ? 'bg-emerald-700/90 text-white' : 'bg-[#0D0D10]/85 text-[#F4C430]'
                              }`}
                            >
                              {isPublic ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                            </span>
                          )}
                        </div>

                        <div className="px-0.5 min-w-0">
                          <p className="text-[11px] font-bold truncate text-[#0D0D10]">
                            {lang === 'ur' ? labelObj.ur : labelObj.en}
                          </p>
                          <p
                            className={`text-[9.5px] font-mono font-semibold truncate ${
                              !hasImg
                                ? 'text-zinc-500'
                                : doc?.status === 'approved'
                                ? 'text-emerald-500'
                                : doc?.status === 'rejected'
                                ? 'text-rose-500'
                                : 'text-[#D4A017]'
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

              {/* Showcase Cover & Extra Photos Mini-Box Grid */}
              <div className="space-y-2.5 pt-2 border-t border-[#E5DECD]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#9E730B]">
                    {tr(lang, 'Cover & Showcase Photos', 'کور اور اضافی ڈسپلے تصاویر')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleTogglePublish()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                      profilePublished ? 'bg-emerald-100 text-emerald-700' : 'bg-[#FFF8E1] text-[#9E730B]'
                    }`}
                  >
                    {profilePublished ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    <span>{profilePublished ? tr(lang, 'Published', 'پبلش آن') : tr(lang, 'Private', 'پرائیویٹ')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {/* Cover Photo Mini Card */}
                  <button
                    type="button"
                    onClick={() => setActiveMediaBox({ kind: 'cover' })}
                    className="rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] bg-white border-[#E5DECD] hover:border-[#D4A017]"
                  >
                    <div className="relative w-full h-16 rounded-xl overflow-hidden flex items-center justify-center bg-[#FAF6EC]">
                      {resolvedCover ? (
                        <img src={resolvedCover} alt="Cover" className="w-full h-full object-cover" />
                      ) : (
                        <Sparkles className="w-5 h-5 text-[#D4A017]/60" />
                      )}
                      <span
                        className={`absolute top-1 right-1 p-1 rounded-md ${
                          coverIsPublic ? 'bg-emerald-700/90 text-white' : 'bg-[#0D0D10]/85 text-[#F4C430]'
                        }`}
                      >
                        {coverIsPublic ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold truncate px-0.5 text-[#0D0D10]">
                      {tr(lang, 'Cover Banner', 'کور فوٹو')}
                    </p>
                  </button>

                  {/* Gallery Mini Cards */}
                  {gallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveMediaBox({ kind: 'gallery', item })}
                      className="rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] bg-white border-[#E5DECD] hover:border-[#D4A017]"
                    >
                      <div className="relative w-full h-16 rounded-xl overflow-hidden bg-[#FAF6EC]">
                        <img src={item.url} alt={item.caption} className="w-full h-full object-cover" />
                        <span
                          className={`absolute top-1 right-1 p-1 rounded-md ${
                            item.is_public === 1 ? 'bg-emerald-700/90 text-white' : 'bg-[#0D0D10]/85 text-[#F4C430]'
                          }`}
                        >
                          {item.is_public === 1 ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold truncate px-0.5 text-[#0D0D10]">
                        {item.caption || tr(lang, 'Photo', 'تصویر')}
                      </p>
                    </button>
                  ))}

                  {/* Compact + Add Photo Mini Card */}
                  <button
                    type="button"
                    disabled={Boolean(busySlot)}
                    onClick={() => galleryInputRef.current?.click()}
                    className="rounded-2xl border border-dashed p-2 flex flex-col items-center justify-center gap-1.5 min-h-[96px] transition-colors border-[#D4A017]/60 bg-[#FFF8E1] text-[#9E730B] hover:bg-[#FDEFC3]"
                  >
                    <Plus className="w-5 h-5" />
                    <span className="text-[11px] font-bold">
                      {busySlot === 'gallery' ? '...' : tr(lang, 'Add Photo', 'تصویر شامل')}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Focused Verification Document Box View (Opens when tapping any small card!) */}
      {activeDocType && activeDocMeta && (
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col ${
            isDark ? 'bg-[#121217] border-white/15 text-white' : 'bg-white border-[#D4A017]/50 text-[#0D0D10]'
          }`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'bg-[#181820] border-white/10' : 'bg-[#FFF8E1] border-[#E5DECD]'
            }`}>
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base">
                  {lang === 'ur' ? activeDocMeta.ur : activeDocMeta.en}
                </h4>
                <span
                  className={`text-[10px] font-mono font-bold uppercase ${
                    !activeDocRecord?.file_data_url
                      ? 'text-zinc-500'
                      : activeDocRecord.status === 'approved'
                      ? 'text-emerald-500'
                      : activeDocRecord.status === 'rejected'
                      ? 'text-rose-500'
                      : 'text-[#D4A017]'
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
                className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-200/70 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className="w-full h-56 rounded-2xl border overflow-hidden flex items-center justify-center bg-[#FAF6EC] border-[#E5DECD]">
                {activeDocRecord?.file_data_url ? (
                  <img
                    src={activeDocRecord.file_data_url}
                    alt={activeDocMeta.en}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-center space-y-2 p-6">
                    <ImagePlus className="w-10 h-10 text-[#D4A017]/70 mx-auto" />
                    <p className="text-xs text-zinc-600">
                      {tr(lang, 'Tap Upload below to add this document photo.', 'نیچے اپ لوڈ بٹن دبا کر دستاویز کی تصویر شامل کریں۔')}
                    </p>
                  </div>
                )}
              </div>

              {activeDocRecord?.review_notes && (
                <div className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')} {activeDocRecord.review_notes}
                </div>
              )}

              <button
                type="button"
                disabled={busySlot === activeDocType}
                onClick={() => setScannerDocType(activeDocType)}
                className="pr-no-recolor w-full py-2.5 px-3 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/60 text-xs font-extrabold flex items-center justify-center gap-2 hover:bg-zinc-900"
              >
                <ScanLine className="w-4 h-4 shrink-0" />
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
                  className="pr-no-recolor py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold flex items-center justify-center gap-1.5"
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
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      activeDocRecord.is_public === 1
                        ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700'
                        : 'border-[#E5DECD] bg-[#FAF6EC] text-[#0D0D10]'
                    }`}
                  >
                    {activeDocRecord.is_public === 1 ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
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
                    className="py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 border-[#E5DECD] text-[#0D0D10] hover:bg-[#FFF8E1]"
                  >
                    <span>{tr(lang, 'Open Form', 'فارم کھولیں')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveDocType(null)}
                    className="py-2.5 px-3 rounded-xl border text-xs font-bold border-[#E5DECD] text-zinc-700"
                  >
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
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col ${
            isDark ? 'bg-[#121217] border-white/15 text-white' : 'bg-white border-[#D4A017]/50 text-[#0D0D10]'
          }`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'bg-[#181820] border-white/10' : 'bg-[#FFF8E1] border-[#E5DECD]'
            }`}>
              <h4 className="font-display font-bold text-sm truncate">
                {activeMediaBox.kind === 'cover'
                  ? tr(lang, 'Profile Cover Banner', 'پروفائل کور فوٹو')
                  : activeMediaBox.item.caption || tr(lang, 'Showcase Photo', 'ڈسپلے تصویر')}
              </h4>
              <button
                type="button"
                onClick={() => setActiveMediaBox(null)}
                className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-200/70 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className="w-full h-52 rounded-2xl border overflow-hidden flex items-center justify-center bg-[#FAF6EC] border-[#E5DECD]">
                {activeMediaBox.kind === 'cover' ? (
                  resolvedCover ? (
                    <img src={resolvedCover} alt="Cover" className="w-full h-full object-contain" />
                  ) : (
                    <Sparkles className="w-10 h-10 text-[#D4A017]/60" />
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
                    className="pr-no-recolor py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold flex items-center justify-center gap-1.5"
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
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      coverIsPublic ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700' : 'border-[#D4A017]/40 bg-[#FFF8E1] text-[#9E730B]'
                    }`}
                  >
                    {coverIsPublic ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{coverIsPublic ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Locked', 'بند')}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void toggleGalleryVisibility(activeMediaBox.item.id)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      activeMediaBox.item.is_public === 1
                        ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700'
                        : 'border-[#D4A017]/40 bg-[#FFF8E1] text-[#9E730B]'
                    }`}
                  >
                    {activeMediaBox.item.is_public === 1 ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>
                      {activeMediaBox.item.is_public === 1 ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Admin Only', 'صرف ایڈمن')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeGalleryItem(activeMediaBox.item.id)}
                    className="py-2.5 px-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-600 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-rose-100"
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
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveProfileDetails}
            className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl ${
              isDark ? 'border-white/15 bg-[#121217] text-white' : 'border-[#D4A017]/40 bg-white text-[#0D0D10]'
            }`}
          >
            <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-white/10' : 'border-[#E5DECD]'}`}>
              <h3 className="font-display font-bold text-base">
                {tr(lang, 'Edit Personal & Partner Info', 'ذاتی اور پارٹنر معلومات ایڈٹ کریں')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOpen(false)}
                className={isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-[#0D0D10]'}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1 text-zinc-600">
                  {tr(lang, 'Full Name', 'پورا نام')}
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border text-sm bg-white border-[#E5DECD] text-[#0D0D10]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-zinc-600">
                  {tr(lang, 'Handle (@username)', 'ہینڈل (@username)')}
                </label>
                <input
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ''))}
                  placeholder="asif.pro"
                  className="w-full px-3 py-2.5 rounded-xl border text-sm font-mono bg-white border-[#E5DECD] text-[#0D0D10]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 text-zinc-600">
                {tr(lang, 'Profile Bio / Tagline', 'پروفائل تعارف')}
              </label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border text-sm bg-white border-[#E5DECD] text-[#0D0D10]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1 text-zinc-600">
                  {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                </label>
                <input
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border text-sm bg-white border-[#E5DECD] text-[#0D0D10]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-zinc-600">
                  {tr(lang, 'City', 'شہر')}
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border text-sm bg-white border-[#E5DECD] text-[#0D0D10]"
                >
                  <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                  <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                  <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                  <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-zinc-600">
                  {tr(lang, 'Operating Area', 'سروس کا علاقہ')}
                </label>
                <input
                  value={operatingArea}
                  onChange={(e) => setOperatingArea(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border text-sm bg-white border-[#E5DECD] text-[#0D0D10]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOpen(false)}
                className="px-4 py-2.5 rounded-xl border text-xs font-semibold border-[#E5DECD] text-zinc-700 hover:bg-zinc-50"
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="pr-no-recolor px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold hover:brightness-105"
              >
                {saving ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Save Changes', 'محفوظ کریں')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 5: Passenger Public View Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-md w-full max-h-[88dvh] overflow-y-auto shadow-2xl border pb-[max(1rem,env(safe-area-inset-bottom))] ${
            isDark ? 'bg-[#121217] border-white/15 text-white' : 'bg-white border-[#D4A017]/40 text-[#0D0D10]'
          }`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between sticky top-0 z-10 ${
              isDark ? 'bg-[#181820] border-white/10' : 'bg-[#FFF8E1] border-[#E5DECD]'
            }`}>
              <span className={`font-display font-bold text-sm ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {tr(lang, 'Passenger Public View Preview', 'مسافر کو نظر آنے والی پروفائل')}
              </span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className={`p-1.5 rounded-lg ${isDark ? 'hover:bg-white/10 text-zinc-400 hover:text-white' : 'hover:bg-zinc-200/70 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!profilePublished ? (
              <div className="p-8 text-center space-y-3">
                <Lock className="w-10 h-10 text-[#D4A017] mx-auto" />
                <h4 className="font-display font-bold text-lg text-[#0D0D10]">
                  {tr(lang, 'Profile Is Currently Private', 'پروفائل پرائیویٹ ہے')}
                </h4>
                <p className="text-xs leading-relaxed text-zinc-600">
                  {tr(
                    lang,
                    'Only you and Super Admin can see your photos right now. Enable "Public" to display selected photos to Passengers.',
                    'آپ نے ابھی پروفائل پبلش نہیں کی۔ صرف آپ اور ایڈمن آپ کی تصاویر دیکھ سکتے ہیں۔'
                  )}
                </p>
              </div>
            ) : (
              <div className="pb-6">
                <div className="relative h-36 bg-[#0D0D10]">
                  {resolvedCover && coverIsPublic ? (
                    <img src={resolvedCover} alt="Public Cover" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400">
                      {tr(lang, 'Cover Photo Hidden by Driver', 'کور فوٹو پرائیویٹ ہے')}
                    </div>
                  )}
                </div>
                <div className="px-5 -mt-10">
                  <div className="w-20 h-20 rounded-full border-4 border-white bg-[#0D0D10] overflow-hidden flex items-center justify-center shadow">
                    {resolvedAvatar && avatarIsPublic ? (
                      <img src={resolvedAvatar} alt={fullName} className="w-full h-full object-cover" />
                    ) : (
                      <UserCheck className="w-7 h-7 text-[#D4A017]" />
                    )}
                  </div>
                  <h4 className="font-display font-bold text-lg mt-2 text-[#0D0D10]">{fullName}</h4>
                  <p className="text-xs font-mono text-zinc-500">@{handle || defaultHandle}</p>
                  {bio && <p className="text-xs mt-1 text-zinc-600">{bio}</p>}

                  <div className="mt-4 space-y-2">
                    <p className="text-xs font-bold text-[#0D0D10]">
                      {tr(lang, 'Visible Public Photos', 'پبلک ڈسپلے تصاویر')}
                    </p>
                    {gallery.filter((g) => g.is_public === 1).length === 0 &&
                    documents.filter((d) => d.is_public === 1).length === 0 ? (
                      <p className="text-xs text-zinc-500">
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
                              className="w-full h-24 object-cover rounded-xl border border-[#E5DECD]"
                            />
                          ))}
                        {documents
                          .filter((d) => d.is_public === 1 && d.doc_type !== 'profile_photo')
                          .map((d) => (
                            <img
                              key={d.id}
                              src={d.file_data_url}
                              alt={d.doc_type}
                              className="w-full h-24 object-cover rounded-xl border border-[#E5DECD]"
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
