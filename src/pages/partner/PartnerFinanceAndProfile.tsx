import React, { useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  HelpCircle,
  ImagePlus,
  Info,
  Landmark,
  Lock,
  LogOut,
  Moon,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  User as UserIcon,
  UserCheck,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { ThemePickerModal } from '../../components/ThemeSwitcher';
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

  const minReq = earnings.minRequiredWalletPkr ?? 0;
  const commPct = earnings.instantCommissionPct ?? 15;
  const eligibleInstant = minReq <= 0 || earnings.availableBalancePkr >= minReq;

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

  const handleTopup = async (e: React.FormEvent) => {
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
      return;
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
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Wallet top-up request failed.', 'والیٹ ریچارج درخواست ناکام ہو گئی۔'));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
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
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Withdrawal request failed.', 'رقم نکلوانے کی درخواست ناکام ہو گئی۔'));
    } finally {
      setBusy(false);
    }
  };

  const inputSurface = isDark
    ? 'border-zinc-700 bg-[#181820] text-white placeholder:text-zinc-500 focus:border-[#D4A017] focus:outline-none'
    : 'border-[#E5DECD] bg-white text-[#0D0D10] placeholder:text-zinc-400 focus:border-[#D4A017] focus:outline-none';
  const labelTone = isDark ? 'text-zinc-300' : 'text-zinc-700';

  return (
    <div className="space-y-6 w-full min-w-0 max-w-5xl mx-auto overflow-x-hidden pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={`font-serif text-2xl sm:text-3xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
          {mode === 'earnings'
            ? tr(lang, 'Pro Partner Earnings', 'پرو پارٹنر آمدنی')
            : tr(lang, 'Pro Partner Digital Wallet', 'پرو پارٹنر ڈیجیٹل والیٹ')}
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
            toast.info(tr(lang, 'Statement PDF downloaded.', 'اسٹیٹمنٹ پی ڈی ایف ڈاؤن لوڈ ہو گئی۔'));
          }}
          className={`pr-no-recolor inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
            isDark
              ? 'bg-[#121217] border-[#D4A017]/50 text-[#F4C430] hover:bg-[#1A1A22]'
              : 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430] hover:brightness-110'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-[#D4A017]" />
          {tr(lang, 'Download Statement PDF', 'اسٹیٹمنٹ پی ڈی ایف ڈاؤن لوڈ')}
        </button>
      </div>

      {/* Signature Obsidian & Gold Wallet Hero Card */}
      <div
        className={`rounded-3xl border p-6 sm:p-8 relative overflow-hidden shadow-xl transition-colors ${
          isDark
            ? 'bg-gradient-to-br from-[#14141A] via-[#0D0D10] to-[#1A1508] border-[#D4A017]/50 text-white'
            : 'bg-gradient-to-br from-[#121216] via-[#0D0D10] to-[#231B07] border-[#D4A017] text-white'
        }`}
      >
        <div className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-[#D4A017]/15 blur-3xl" />
        <div className="relative z-10 text-center space-y-2">
          <div className="flex items-center justify-center gap-2 text-xs text-zinc-400 font-semibold">
            <span>{tr(lang, 'Available Wallet Balance', 'دستیاب والیٹ بیلنس')}</span>
            <span>·</span>
            <span className="text-emerald-400">
              {minReq <= 0
                ? tr(lang, 'Free Instant Access (No Top-Up Required)', 'انسٹنٹ بکنگ بالکل مفت (ٹاپ اپ کی ضرورت نہیں)')
                : eligibleInstant
                ? tr(lang, `Ready (${commPct}% comm.)`, `فعال (${commPct}% کمیشن)`)
                : tr(lang, `Min Rs. ${minReq.toLocaleString()} required`, `کم از کم Rs. ${minReq.toLocaleString()} درکار`)}
            </span>
          </div>
          <div className="font-serif text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
            Rs. {earnings.availableBalancePkr.toLocaleString()}
          </div>
          <p className="text-[11px] font-medium text-[#D4A017]/90 tracking-wide">
            PRO RIDER · {tr(lang, 'Pro Partner Mode', 'پرو پارٹنر موڈ')}
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-3 gap-2 pt-5 mt-6 border-t border-white/10 text-center">
          <div>
            <span className="text-[10px] sm:text-xs text-zinc-400 block">
              {tr(lang, 'Gross Fares', 'کل کرایہ')}
            </span>
            <span className="font-mono text-sm sm:text-base font-bold text-[#F4C430] tabular-nums">
              Rs. {earnings.grossEarnings.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-[10px] sm:text-xs text-zinc-400 block">
              {tr(lang, 'Commission', 'کمیشن')}
            </span>
            <span className="font-mono text-sm sm:text-base font-bold text-amber-300 tabular-nums">
              Rs. {earnings.totalCommission.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-[10px] sm:text-xs text-zinc-400 block">
              {tr(lang, 'Net Earnings', 'خالص آمدنی')}
            </span>
            <span className="font-mono text-sm sm:text-base font-bold text-emerald-400 tabular-nums">
              Rs. {earnings.netEarnings.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-5">
          {/* Partner Wallet Top-Up Card */}
          <form
            onSubmit={handleTopup}
            className={`rounded-3xl border p-5 sm:p-6 space-y-4 shadow-sm ${
              isDark
                ? 'border-[#D4A017]/40 bg-[#121217] text-white'
                : 'border-[#D4A017]/50 bg-[#FAF6EC] text-[#0D0D10]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className={`font-display font-bold text-base flex items-center gap-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                <WalletIcon className="w-4 h-4 text-[#D4A017]" />
                {tr(lang, 'Top Up Partner Wallet', 'والیٹ ریچارج (ٹاپ اپ)')}
              </h3>
              <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-lg bg-[#0D0D10] text-emerald-400 border border-emerald-500/40">
                {minReq <= 0
                  ? tr(lang, 'Optional', 'اختیاری')
                  : `Min Rs. ${minReq.toLocaleString()}`}
              </span>
            </div>
            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-700'}`}>
              {minReq <= 0
                ? tr(
                    lang,
                    'Instant Booking is currently 100% free for Pro Partners — you can accept rides directly without any wallet top-up. Wallet top-ups are completely optional.',
                    'ابھی تمام پرو پارٹنرز کے لیے انسٹنٹ بکنگ بالکل مفت ہے — آپ بغیر کسی والیٹ ٹاپ اپ کے براہِ راست رائیڈ قبول کر سکتے ہیں۔ والیٹ ریچارج مکمل طور پر اختیاری ہے۔'
                  )
                : tr(
                    lang,
                    `Instant Booking acceptance requires at least Rs. ${minReq.toLocaleString()} balance. Admin commission (${commPct}%) deducts automatically upon confirmation.`,
                    `فوری بکنگ قبول کرنے کے لیے کم از کم ${minReq.toLocaleString()} روپے بیلنس لازمی ہے۔ کمیشن (${commPct}%) خودکار کٹوتی ہوگا۔`
                  )}
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {[500, 1000, 2000, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setTopupAmount(String(amt))}
                  className={`pr-no-recolor py-2 rounded-xl border text-[11px] font-mono font-bold transition-colors ${
                    Number(topupAmount) === amt
                      ? 'bg-[#D4A017] border-[#F4C430] text-[#0D0D10]'
                      : isDark
                      ? 'bg-[#181820] border-zinc-700 text-zinc-200 hover:border-[#D4A017]'
                      : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017]'
                  }`}
                >
                  +{amt}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                  {tr(lang, 'Top-Up Amount (PKR)', 'ٹاپ اپ رقم')}
                </label>
                <input
                  type="number"
                  min={100}
                  max={250000}
                  required
                  value={topupAmount}
                  onChange={(e) => setTopupAmount(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                  {tr(lang, 'Payment Method', 'طریقہ ادائیگی')}
                </label>
                <select
                  value={topupMethod}
                  onChange={(e) => setTopupMethod(e.target.value as any)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${inputSurface}`}
                >
                  <option value="jazzcash">{tr(lang, 'JazzCash', 'جاز کیش')}</option>
                  <option value="easypaisa">{tr(lang, 'EasyPaisa', 'ایزی پیسہ')}</option>
                  <option value="bank_transfer">{tr(lang, 'Bank IBAN Transfer', 'بینک ٹرانسفر')}</option>
                </select>
              </div>
            </div>
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-[11px] space-y-0.5 ${
                isDark
                  ? 'bg-[#18150D] border-[#D4A017]/40 text-zinc-200'
                  : 'bg-white border-[#D4A017]/50 text-zinc-700'
              }`}
            >
              <div className="font-bold text-[#D4A017]">
                {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
              </div>
              <div className="font-mono text-[11px]">
                JazzCash / EasyPaisa: <strong className={isDark ? 'text-white' : 'text-[#0D0D10]'}>0312-5007782</strong>
              </div>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                {tr(lang, 'Transaction ID / TID Reference *', 'ٹرانزیکشن آئی ڈی (TID) *')}
              </label>
              <input
                type="text"
                required
                value={tidRef}
                onChange={(e) => setTidRef(e.target.value)}
                placeholder={tr(lang, 'e.g. 09451288321', 'مثال: 09451288321')}
                className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${inputSurface}`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                  {tr(lang, 'Short Note (Optional)', 'مختصر نوٹ (اختیاری)')}
                </label>
                <input
                  type="text"
                  value={topupNote}
                  onChange={(e) => setTopupNote(e.target.value)}
                  placeholder={tr(lang, 'Sender name / last 4 digits', 'بھیجنے والے کا نام')}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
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
                  className={`w-full px-3 py-2.5 rounded-xl border border-dashed text-xs font-semibold flex items-center justify-center gap-1.5 truncate transition-colors ${
                    isDark
                      ? 'border-zinc-700 bg-[#181820] text-zinc-200 hover:border-[#D4A017]'
                      : 'border-zinc-400 bg-white text-zinc-700 hover:border-[#D4A017]'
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
              className="pr-no-recolor w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold hover:brightness-105 disabled:opacity-50 shadow-md"
            >
              {busy
                ? tr(lang, 'Submitting...', 'درخواست بھیجی جا رہی ہے...')
                : tr(lang, 'Submit Top-Up for Admin Approval', 'تصدیق کے لیے ٹاپ اپ جمع کریں')}
            </button>
          </form>

          {/* Settlement Withdrawal Card */}
          <form
            onSubmit={handleWithdraw}
            className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${
              isDark ? 'border-zinc-800 bg-[#121217] text-white' : 'border-[#E5DECD] bg-white text-[#0D0D10]'
            }`}
          >
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#D4A017]" />{' '}
              {tr(lang, 'Request Settlement Withdrawal', 'رقم نکلوانے کی درخواست')}
            </h3>
            <div className={`text-xs flex justify-between gap-2 flex-wrap ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              <span>
                {tr(lang, 'Pending Settlements:', 'زیر التواء ادائیگیاں:')}{' '}
                <strong className={`font-mono ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  Rs. {earnings.pendingSettlementsPkr.toLocaleString()}
                </strong>
              </span>
              <span>
                {tr(lang, 'Paid Out:', 'ادا شدہ:')}{' '}
                <strong className="font-mono text-emerald-500">Rs. {earnings.paidWithdrawalsPkr.toLocaleString()}</strong>
              </span>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                {tr(lang, 'Amount (Min Rs. 500)', 'رقم (کم از کم 500 روپے)')}
              </label>
              <input
                type="number"
                min={500}
                required
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${inputSurface}`}
              />
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                {tr(lang, 'Payout Method', 'ادائیگی کا طریقہ')}
              </label>
              <select
                value={withdrawMethod}
                onChange={(e) => setWithdrawMethod(e.target.value as any)}
                className={`w-full px-3 py-2.5 rounded-xl border text-sm ${inputSurface}`}
              >
                <option value="bank_transfer">{tr(lang, 'Bank IBAN Transfer', 'بینک آئی بی اے این ٹرانسفر')}</option>
                <option value="jazzcash">{tr(lang, 'JazzCash', 'جاز کیش')}</option>
                <option value="easypaisa">{tr(lang, 'EasyPaisa', 'ایزی پیسہ')}</option>
              </select>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${labelTone}`}>
                {tr(lang, 'Account / IBAN / Mobile', 'اکاؤنٹ / آئی بی اے این / موبائل نمبر')}
              </label>
              <input
                required
                value={accountDetails}
                onChange={(e) => setAccountDetails(e.target.value)}
                placeholder="PKXX... or 03XXXXXXXXX"
                className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono ${inputSurface}`}
              />
            </div>
            <button
              type="submit"
              disabled={busy || earnings.availableBalancePkr < 500}
              className="pr-no-recolor w-full py-3 rounded-2xl bg-[#D4A017] text-[#0D0D10] text-xs font-extrabold hover:bg-[#EAB308] disabled:opacity-50"
            >
              {tr(lang, 'Submit Withdrawal Request', 'ودڈرال درخواست جمع کریں')}
            </button>
          </form>
        </div>

        <div
          className={`lg:col-span-7 rounded-3xl border overflow-hidden ${
            isDark ? 'border-zinc-800 bg-[#121217] text-white' : 'border-[#E5DECD] bg-white text-[#0D0D10]'
          }`}
        >
          <div className={`px-5 py-4 border-b font-display font-bold text-sm flex items-center gap-2 ${
            isDark ? 'border-zinc-800' : 'border-[#E5DECD]'
          }`}>
            <TrendingUp className="w-4 h-4 text-[#D4A017]" />
            {tr(lang, 'Driver Wallet Ledger & Commission History', 'ڈرائیور والیٹ اور کمیشن ہسٹری')}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${isDark ? 'bg-[#181820] text-zinc-400 border-zinc-800' : 'bg-[#FAF7F0] text-zinc-600 border-[#E5DECD]'}`}>
                <tr>
                  <th className="px-4 py-3">{tr(lang, 'Ref ID', 'ریفرنس')}</th>
                  <th className="px-4 py-3">{tr(lang, 'Type', 'قسم')}</th>
                  <th className="px-4 py-3">{tr(lang, 'Description', 'تفصیل')}</th>
                  <th className="px-4 py-3">{tr(lang, 'Status', 'حالت')}</th>
                  <th className="px-4 py-3 text-right">{tr(lang, 'Amount', 'رقم')}</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-zinc-800/80' : 'divide-[#E5DECD]/60'}`}>
                {earnings.transactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`px-4 py-8 text-center ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {tr(lang, 'No partner wallet transactions recorded yet.', 'ابھی تک والیٹ میں کوئی لین دین ریکارڈ نہیں ہوا۔')}
                    </td>
                  </tr>
                ) : (
                  earnings.transactions.map((tx) => {
                    const statusColor =
                      tx.status === 'confirmed'
                        ? isDark
                          ? 'bg-emerald-950/50 text-emerald-400 border border-emerald-500/30'
                          : 'bg-emerald-100 text-emerald-800'
                        : tx.status === 'pending'
                        ? isDark
                          ? 'bg-amber-950/50 text-[#F4C430] border border-[#D4A017]/30'
                          : 'bg-amber-100 text-amber-900'
                        : isDark
                        ? 'bg-rose-950/50 text-rose-400 border border-rose-500/30'
                        : 'bg-red-100 text-red-800';
                    const statusLabel =
                      tx.status === 'confirmed'
                        ? tr(lang, 'Approved', 'منظور شدہ')
                        : tx.status === 'pending'
                        ? tr(lang, 'Pending Review', 'تصدیق کا منتظر')
                        : tr(lang, 'Rejected', 'مسترد');
                    return (
                      <tr key={tx.id}>
                        <td className="px-4 py-3 font-mono font-semibold">{tx.tx_ref}</td>
                        <td className="px-4 py-3 uppercase text-[#D4A017] font-semibold">{tx.type}</td>
                        <td className="px-4 py-3">
                          <div>{tx.description}</div>
                          {tx.admin_note && (
                            <div className={`text-[10px] mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')} {tx.admin_note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase whitespace-nowrap ${statusColor}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          Rs. {Number(tx.amount_pkr).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

const DOC_FRIENDLY_LABELS: Record<PartnerDocument['doc_type'], { en: string; ur: string; sensitive?: boolean }> = {
  profile_photo: { en: 'Driver Selfie', ur: 'ڈرائیور سیلفی' },
  vehicle_photo: { en: 'Vehicle Photo', ur: 'گاڑی کی تصویر' },
  cnic_front: { en: 'CNIC Front', ur: 'شناختی کارڈ فرنٹ', sensitive: true },
  cnic_back: { en: 'CNIC Back', ur: 'شناختی کارڈ بیک', sensitive: true },
  driving_licence: { en: 'Driving Licence', ur: 'ڈرائیونگ لائسنس', sensitive: true },
  vehicle_registration: { en: 'Vehicle Book', ur: 'گاڑی کی کاپی', sensitive: true },
};

const DOC_SLOTS_ORDER: PartnerDocument['doc_type'][] = [
  'profile_photo',
  'vehicle_photo',
  'cnic_front',
  'cnic_back',
  'driving_licence',
  'vehicle_registration',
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
  onChangeLang,
  onUpdated,
  onProfileUpdated,
  onLocalDocumentSaved,
  onToggleDocVisibility,
  onRefresh,
  onLogout,
}) => {
  const { isDark, themeMeta } = useTheme();
  const { firebaseUser, syncPartnerDocument } = useFirebase();
  const toast = useToast();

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
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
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

  const handleUploadDocSlot = async (docType: PartnerDocument['doc_type'], file: File) => {
    setBusySlot(docType);
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file, 1280, 0.82);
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
          fallbackName: fullName || user.full_name || 'Pro Partner',
          fallbackCity: profile.operating_city || city || 'Islamabad',
          fallbackPhone: user.phone || '',
        }).catch(() => {});
      }

      await onRefresh();
      toast.success(tr(lang, 'Document uploaded & saved.', 'دستاویز کامیابی سے محفوظ ہو گئی۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Document upload failed.', 'اپ لوڈ ناکام ہو گیا۔'));
    } finally {
      setBusySlot(null);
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
    <div className="space-y-6 max-w-lg mx-auto pb-8 w-full min-w-0">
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

      {/* Clean Passenger-Matched Centered Circular Profile Header */}
      <div className="text-center pt-2 space-y-3">
        <div className="relative mx-auto w-24 h-24">
          <div className="w-full h-full rounded-full p-1 border-2 border-[#D4A017] ring-4 ring-[#D4A017]/25 bg-gradient-to-br from-zinc-900 to-black shadow-xl overflow-hidden flex items-center justify-center">
            {resolvedAvatar ? (
              <img src={resolvedAvatar} alt={fullName || user.full_name} className="w-full h-full rounded-full object-cover" />
            ) : (
              <div className="w-full h-full rounded-full bg-[#16161D] flex items-center justify-center text-2xl font-serif font-black text-[#E5B83B]">
                {initials}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => selfieInputRef.current?.click()}
            title={tr(lang, 'Update Profile Photo', 'پروفائل فوٹو تبدیل کریں')}
            aria-label={tr(lang, 'Update Profile Photo', 'پروفائل فوٹو تبدیل کریں')}
            className="pr-no-recolor absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#0D0D10] text-[#F4C430] border-2 border-[#D4A017] flex items-center justify-center shadow-md hover:scale-105 transition-transform"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-display text-xl sm:text-2xl font-black tracking-tight">
            <span className={isDark ? 'text-white' : 'text-[#0D0D10]'}>{fullName || user.full_name}</span>
            <CheckCircle2
              className={`w-4 h-4 ${isApproved ? 'text-[#D4A017] fill-[#D4A017]/20' : 'text-zinc-400'}`}
            />
          </div>

          <div className="text-xs text-zinc-400 flex flex-wrap items-center justify-center gap-1.5 font-medium">
            <span>{tr(lang, 'Pro Partner', 'پرو پارٹنر')}</span>
            <span>·</span>
            <span className={isApproved ? 'text-emerald-500 font-semibold' : 'text-[#D4A017] font-semibold'}>
              ● {isApproved ? tr(lang, 'Verified', 'تصدیق شدہ') : tr(lang, 'Pending', 'زیرِ جائزہ')} · {city}
            </span>
            {tripsCount > 0 && (
              <>
                <span>·</span>
                <span className="font-mono">{tripsCount} {tr(lang, 'Trips', 'ٹرپس')}</span>
              </>
            )}
          </div>

          {(user.email || profile.vehicle_name) && (
            <div className="text-xs text-zinc-500 font-mono">
              {user.email || `${profile.vehicle_name}${profile.vehicle_number ? ` · ${profile.vehicle_number}` : ''}`}
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            {cleanPhone && (
              <div
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono border ${
                  isDark ? 'border-zinc-800 bg-zinc-900/60 text-zinc-300' : 'border-[#E5DECD] bg-white text-[#0D0D10]'
                }`}
              >
                <span>{cleanPhone}</span>
                <span className="text-emerald-500 font-sans font-bold text-[10px]">
                  ● {tr(lang, 'Active', 'فعال')}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleTogglePublish()}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                profilePublished
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                  : isDark
                  ? 'border-[#D4A017]/40 bg-[#18150D] text-[#F4C430]'
                  : 'border-[#D4A017]/50 bg-[#FAF6EC] text-[#9E730B]'
              }`}
            >
              {profilePublished ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
              <span>{profilePublished ? tr(lang, 'Public', 'پبلک') : tr(lang, 'Private', 'پرائیویٹ')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Grouped Luxury Menu Sections (Zero Clutter) */}
      <div className="space-y-4">
        {/* Section 1: Account & Documents */}
        <div className="space-y-1.5">
          <h3 className={`text-[11px] font-bold uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Account & Documents', 'اکاؤنٹ اور دستاویزات')}
          </h3>
          <div
            className={`rounded-2xl border divide-y overflow-hidden ${
              isDark ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 shadow-2xs'
            }`}
          >
            {/* Personal Info / Edit Profile */}
            <button
              type="button"
              onClick={() => setEditingOpen(true)}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3">
                <UserIcon className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Personal Info / Edit Profile', 'ذاتی معلومات / پروفائل ایڈٹ')}</span>
              </div>
              <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {/* Compact Driver Documents & Photos Button (Opens Small Box Cards Modal) */}
            <button
              type="button"
              onClick={() => setDocsModalOpen(true)}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-4 h-4 text-[#D4A017] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tr(lang, 'Driver Documents & Photos', 'ڈرائیور دستاویزات اور تصاویر')}</div>
                  <p className={`text-[10.5px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'CNIC, Licence, Vehicle & Showcase boxes', 'شناختی کارڈ، لائسنس، گاڑی اور تصاویر کے کارڈز')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    uploadedDocsCount >= 6
                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                      : 'bg-[#D4A017]/15 text-[#D4A017] border-[#D4A017]/30'
                  }`}
                >
                  {uploadedDocsCount}/6
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </div>
            </button>

            {/* Vehicle & Verification Form Shortcut */}
            {(onOpenVehicleTab || onOpenDocsTab) && (
              <button
                type="button"
                onClick={() => (onOpenVehicleTab ? onOpenVehicleTab() : onOpenDocsTab?.())}
                className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                  isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Car className="w-4 h-4 text-[#D4A017] shrink-0" />
                  <span className="text-xs font-semibold truncate">
                    {tr(lang, 'Vehicle & Registration Setup', 'گاڑی اور رجسٹریشن کی تفصیل')}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-zinc-400 truncate max-w-[110px]">
                    {profile.vehicle_number || profile.vehicle_name || tr(lang, 'Setup', 'سیٹ اپ')}
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </div>
              </button>
            )}

            {/* Language */}
            {onChangeLang && (
              <button
                type="button"
                onClick={() => {
                  const nextLang = lang === 'ur' ? 'en' : 'ur';
                  onChangeLang(nextLang);
                  toast.info(nextLang === 'ur' ? 'زبان اردو کر دی گئی۔' : 'Language switched to English.');
                }}
                className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                  isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Globe className="w-4 h-4 text-[#D4A017]" />
                  <span className="text-xs font-semibold">{tr(lang, 'Language', 'زبان')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-[#D4A017]">
                    {lang === 'ur' ? 'اردو • English' : 'English (EN) · اردو'}
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </div>
              </button>
            )}

            {/* Themes & Appearance (Opens Full Theme Color List Overlay) */}
            <button
              type="button"
              onClick={() => setThemeModalOpen(true)}
              className={`w-full p-3.5 flex items-center justify-between gap-2 text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {isDark ? <Moon className="w-4 h-4 text-[#D4A017] shrink-0" /> : <Sun className="w-4 h-4 text-[#D4A017] shrink-0" />}
                <span className="text-xs font-semibold truncate">{tr(lang, 'Themes & Appearance', 'تھیم اور انداز')}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className="w-3 h-3 rounded-full border border-zinc-400/60 shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${themeMeta.bgHex} 0%, ${themeMeta.accentHex} 100%)`,
                  }}
                />
                <span className="text-[11px] font-semibold text-[#D4A017] truncate max-w-[130px]">
                  {lang === 'ur' ? themeMeta.nameUr : themeMeta.nameEn}
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </div>
            </button>
          </div>
        </div>

        {/* Section 2: Support & Safety */}
        <div className="space-y-1.5">
          <h3 className={`text-[11px] font-bold uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Support & Safety', 'سپورٹ اور سیفٹی')}
          </h3>
          <div
            className={`rounded-2xl border divide-y overflow-hidden ${
              isDark ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60' : 'bg-white border-[#E5DECD] divide-[#E5DECD]/60 shadow-2xs'
            }`}
          >
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                  isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Bell className="w-4 h-4 text-[#D4A017]" />
                  <span className="text-xs font-semibold">{tr(lang, 'Notifications & Ride Alerts', 'نوٹیفکیشنز اور رائیڈ الرٹس')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {unreadNotifications > 0 && (
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-red-600 text-white">
                      {unreadNotifications}
                    </span>
                  )}
                  <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-semibold">{tr(lang, 'App Permissions & GPS', 'ایپ پرمیشنز اور جی پی ایس')}</span>
              </div>
              <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            {onOpenSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                  isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <HelpCircle className="w-4 h-4 text-sky-400" />
                  <span className="text-xs font-semibold">{tr(lang, 'Help Center & Partner Support', 'مدد اور پارٹنر سپورٹ')}</span>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )}

            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Pro Partner Agreement & Privacy', 'پرو پارٹنر معاہدہ اور پرائیویسی')}</span>
              </div>
              <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </a>

            <a
              href="/about"
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-[#FAF7F0] text-[#0D0D10]'
              }`}
            >
              <div className="flex items-center gap-3">
                <Info className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</span>
              </div>
              <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </a>
          </div>
        </div>

        {/* Bottom Prominent Sign Out Button */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full py-3.5 rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400 font-bold hover:bg-red-500/20 text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
        >
          <LogOut className="w-4 h-4" />
          <span>{tr(lang, 'Log Out of Partner Account', 'پارٹنر اکاؤنٹ سے لاگ آؤٹ کریں')}</span>
        </button>
      </div>

      {/* Modal 1: Compact Driver Documents & Media Mini-Cards Vault */}
      {docsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[90vh] flex flex-col ${
              isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-[#FFFDF9] border-[#D4A017]/45 text-[#0D0D10]'
            }`}
          >
            {/* Header */}
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${
                isDark ? 'bg-[#16161D] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
              }`}
            >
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
                    isDark
                      ? 'border-zinc-700 bg-[#121217] text-zinc-200 hover:border-[#D4A017]'
                      : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
                  }`}
                >
                  <Eye className="w-3 h-3 text-[#D4A017]" />
                  <span>{tr(lang, 'Preview', 'پریویو')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocsModalOpen(false)}
                  className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-200/70 text-zinc-600'}`}
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-5 overflow-y-auto">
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
                        className={`group rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                          isDark
                            ? 'bg-[#181820] border-zinc-800 hover:border-[#D4A017]'
                            : 'bg-white border-[#E5DECD] hover:border-[#D4A017] shadow-2xs'
                        }`}
                      >
                        <div
                          className={`relative w-full h-16 sm:h-20 rounded-xl overflow-hidden flex items-center justify-center ${
                            isDark ? 'bg-[#0F1015]' : 'bg-[#FAF6EC]'
                          }`}
                        >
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
                            className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-black/40 ${
                              !hasImg
                                ? 'bg-zinc-500'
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
                          <p className={`text-[11px] font-bold truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
              <div className="space-y-2.5 pt-2 border-t border-zinc-800/30">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4A017]">
                    {tr(lang, 'Cover & Showcase Photos', 'کور اور اضافی ڈسپلے تصاویر')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleTogglePublish()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                      profilePublished ? 'bg-emerald-600/20 text-emerald-400' : 'bg-[#D4A017]/15 text-[#D4A017]'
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
                    className={`rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                      isDark ? 'bg-[#181820] border-zinc-800 hover:border-[#D4A017]' : 'bg-white border-[#E5DECD] hover:border-[#D4A017]'
                    }`}
                  >
                    <div className={`relative w-full h-16 rounded-xl overflow-hidden flex items-center justify-center ${isDark ? 'bg-[#0F1015]' : 'bg-[#FAF6EC]'}`}>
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
                    <p className={`text-[11px] font-bold truncate px-0.5 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'Cover Banner', 'کور فوٹو')}
                    </p>
                  </button>

                  {/* Gallery Mini Cards */}
                  {gallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveMediaBox({ kind: 'gallery', item })}
                      className={`rounded-2xl border p-2 text-left flex flex-col gap-1.5 transition-all active:scale-[0.97] ${
                        isDark ? 'bg-[#181820] border-zinc-800 hover:border-[#D4A017]' : 'bg-white border-[#E5DECD] hover:border-[#D4A017]'
                      }`}
                    >
                      <div className={`relative w-full h-16 rounded-xl overflow-hidden ${isDark ? 'bg-[#0F1015]' : 'bg-[#FAF6EC]'}`}>
                        <img src={item.url} alt={item.caption} className="w-full h-full object-cover" />
                        <span
                          className={`absolute top-1 right-1 p-1 rounded-md ${
                            item.is_public === 1 ? 'bg-emerald-700/90 text-white' : 'bg-[#0D0D10]/85 text-[#F4C430]'
                          }`}
                        >
                          {item.is_public === 1 ? <Eye className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                        </span>
                      </div>
                      <p className={`text-[11px] font-bold truncate px-0.5 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        {item.caption || tr(lang, 'Photo', 'تصویر')}
                      </p>
                    </button>
                  ))}

                  {/* Compact + Add Photo Mini Card */}
                  <button
                    type="button"
                    disabled={Boolean(busySlot)}
                    onClick={() => galleryInputRef.current?.click()}
                    className={`rounded-2xl border border-dashed p-2 flex flex-col items-center justify-center gap-1.5 min-h-[96px] transition-colors ${
                      isDark
                        ? 'border-[#D4A017]/50 bg-[#18150D]/60 text-[#F4C430] hover:bg-[#231D0E]'
                        : 'border-[#D4A017]/60 bg-[#FAF6EC] text-[#9E730B] hover:bg-[#F4ECD7]'
                    }`}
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
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-[#121217] border-[#D4A017]/50 text-white' : 'bg-white border-[#D4A017]/50 text-[#0D0D10]'
            }`}
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between ${
                isDark ? 'bg-[#16161D] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
              }`}
            >
              <div>
                <h4 className="font-display font-bold text-sm sm:text-base">
                  {lang === 'ur' ? activeDocMeta.ur : activeDocMeta.en}
                </h4>
                <span
                  className={`text-[10px] font-mono font-bold uppercase ${
                    !activeDocRecord?.file_data_url
                      ? 'text-zinc-400'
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
                className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-200 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div
                className={`w-full h-56 rounded-2xl border overflow-hidden flex items-center justify-center ${
                  isDark ? 'bg-[#09090C] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
                }`}
              >
                {activeDocRecord?.file_data_url ? (
                  <img
                    src={activeDocRecord.file_data_url}
                    alt={activeDocMeta.en}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-center space-y-2 p-6">
                    <ImagePlus className="w-10 h-10 text-[#D4A017]/70 mx-auto" />
                    <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Tap Upload below to add this document photo.', 'نیچے اپ لوڈ بٹن دبا کر دستاویز کی تصویر شامل کریں۔')}
                    </p>
                  </div>
                )}
              </div>

              {activeDocRecord?.review_notes && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                  {tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')} {activeDocRecord.review_notes}
                </div>
              )}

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
                      : tr(lang, 'Upload Photo', 'اپ لوڈ کریں')}
                  </span>
                </button>

                {activeDocRecord?.file_data_url ? (
                  <button
                    type="button"
                    onClick={() => void onToggleDocVisibility?.(activeDocType, activeDocRecord.is_public !== 1)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      activeDocRecord.is_public === 1
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                        : isDark
                        ? 'border-zinc-700 bg-[#181820] text-[#F4C430]'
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
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                      isDark ? 'border-zinc-700 text-zinc-200' : 'border-[#E5DECD] text-[#0D0D10]'
                    }`}
                  >
                    <span>{tr(lang, 'Open Form', 'فارم کھولیں')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveDocType(null)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold ${
                      isDark ? 'border-zinc-700 text-zinc-300' : 'border-[#E5DECD] text-zinc-700'
                    }`}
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
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-[#121217] border-[#D4A017]/50 text-white' : 'bg-white border-[#D4A017]/50 text-[#0D0D10]'
            }`}
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between ${
                isDark ? 'bg-[#16161D] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
              }`}
            >
              <h4 className="font-display font-bold text-sm truncate">
                {activeMediaBox.kind === 'cover'
                  ? tr(lang, 'Profile Cover Banner', 'پروفائل کور فوٹو')
                  : activeMediaBox.item.caption || tr(lang, 'Showcase Photo', 'ڈسپلے تصویر')}
              </h4>
              <button
                type="button"
                onClick={() => setActiveMediaBox(null)}
                className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-200 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div
                className={`w-full h-52 rounded-2xl border overflow-hidden flex items-center justify-center ${
                  isDark ? 'bg-[#09090C] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
                }`}
              >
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
                      coverIsPublic ? 'border-emerald-500/40 text-emerald-500' : 'border-zinc-700 text-[#D4A017]'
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
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                        : 'border-zinc-700 text-[#D4A017]'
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
                    className="py-2.5 px-3 rounded-xl border border-rose-500/40 bg-rose-950/20 text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5"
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
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveProfileDetails}
            className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl ${
              isDark ? 'border-[#D4A017]/40 bg-[#121217] text-white' : 'border-[#E5DECD] bg-white text-[#0D0D10]'
            }`}
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800/40">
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
                <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Full Name', 'پورا نام')}
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Handle (@username)', 'ہینڈل (@username)')}
                </label>
                <input
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ''))}
                  placeholder="asif.pro"
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono ${
                    isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                />
              </div>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {tr(lang, 'Profile Bio / Tagline', 'پروفائل تعارف')}
              </label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                  isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                }`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                </label>
                <input
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                />
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'City', 'شہر')}
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                >
                  <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                  <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                  <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                  <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                </select>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Operating Area', 'سروس کا علاقہ')}
                </label>
                <input
                  value={operatingArea}
                  onChange={(e) => setOperatingArea(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOpen(false)}
                className={`px-4 py-2.5 rounded-xl border text-xs font-semibold ${
                  isDark ? 'border-zinc-700 text-zinc-300' : 'border-[#E5DECD] text-zinc-700'
                }`}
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
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`rounded-3xl max-w-md w-full max-h-[88vh] overflow-y-auto shadow-2xl border ${
              isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
            }`}
          >
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between sticky top-0 z-10 ${
                isDark ? 'bg-[#121217] border-zinc-800' : 'bg-white border-[#E5DECD]'
              }`}
            >
              <span className={`font-display font-bold text-sm ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {tr(lang, 'Passenger Public View Preview', 'مسافر کو نظر آنے والی پروفائل')}
              </span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className={`p-1.5 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-600'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!profilePublished ? (
              <div className="p-8 text-center space-y-3">
                <Lock className="w-10 h-10 text-[#D4A017] mx-auto" />
                <h4 className={`font-display font-bold text-lg ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
                  <div className="w-20 h-20 rounded-full border-4 border-[#121217] bg-[#0D0D10] overflow-hidden flex items-center justify-center shadow">
                    {resolvedAvatar && avatarIsPublic ? (
                      <img src={resolvedAvatar} alt={fullName} className="w-full h-full object-cover" />
                    ) : (
                      <UserCheck className="w-7 h-7 text-[#D4A017]" />
                    )}
                  </div>
                  <h4 className={`font-display font-bold text-lg mt-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>{fullName}</h4>
                  <p className={`text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>@{handle || defaultHandle}</p>
                  {bio && <p className={`text-xs mt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>{bio}</p>}

                  <div className="mt-4 space-y-2">
                    <p className={`text-xs font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
                              className={`w-full h-24 object-cover rounded-xl border ${isDark ? 'border-zinc-700' : 'border-[#E5DECD]'}`}
                            />
                          ))}
                        {documents
                          .filter((d) => d.is_public === 1 && d.doc_type !== 'profile_photo')
                          .map((d) => (
                            <img
                              key={d.id}
                              src={d.file_data_url}
                              alt={d.doc_type}
                              className={`w-full h-24 object-cover rounded-xl border ${isDark ? 'border-zinc-700' : 'border-[#E5DECD]'}`}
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

      <ThemePickerModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} lang={lang} />
    </div>
  );
};
