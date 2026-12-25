import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  Lock,
  MessageCircle,
  Phone,
  ShieldCheck,
  Unlock,
  Upload,
  Wallet,
  X,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useInAppBackHandler } from '../utils/inAppHistory';
import type { Booking, Language, PublicConfig } from '../types';
import { tr } from '../i18n/translations';
import { getAdminContactInfo } from '../utils/monthlyAutoMatcher';
import { formatPkAccountNumber, useOfficialPaymentAccounts } from '../utils/paymentAccounts';
import { extractRealPhone, formatWhatsAppUrl } from '../utils/phonePrivacy';

interface MonthlyAgreementModalProps {
  open: boolean;
  role: 'passenger' | 'partner';
  booking: Booking | null;
  lang?: Language;
  config?: PublicConfig | null;
  walletBalancePkr?: number;
  onClose: () => void;
  onCompleted: () => Promise<void> | void;
}

export const MonthlyAgreementModal: React.FC<MonthlyAgreementModalProps> = ({
  open,
  role,
  booking,
  lang = 'en',
  config = null,
  walletBalancePkr = 0,
  onClose,
  onCompleted,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [paymentMode, setPaymentMode] = useState<'wallet' | 'tid'>('wallet');
  const [tidMethod, setTidMethod] = useState<'jazzcash' | 'easypaisa' | 'bank_transfer'>('jazzcash');
  const [tidRef, setTidRef] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [busy, setBusy] = useState(false);

  useInAppBackHandler(open, onClose);

  const adminContact = useMemo(
    () => getAdminContactInfo(config?.supportWhatsapp),
    [config?.supportWhatsapp]
  );
  const paymentAccounts = useOfficialPaymentAccounts(config);

  if (!open || !booking) return null;

  const totalFarePkr = Math.max(
    0,
    Math.round(Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0))
  );
  const commPct =
    Number(booking.commission_pct) > 0 && Number(booking.commission_pct) <= 50
      ? Number(booking.commission_pct)
      : Number(config?.monthlyCommissionPct ?? 10);
  const advanceCommissionPkr =
    Number(booking.advance_commission_pkr || 0) > 0
      ? Math.round(Number(booking.advance_commission_pkr))
      : Math.round((totalFarePkr * commPct) / 100);
  const advancePaidPkr = Math.max(
    0,
    Math.round(Math.max(Number(booking.advance_commission_paid_pkr || 0), Number(booking.escrow_commission_pkr || 0)))
  );
  const remainingAdvanceNeeded = Math.max(0, advanceCommissionPkr - advancePaidPkr);
  const remainingDriverFarePkr =
    Number(booking.remaining_driver_fare_pkr || 0) > 0
      ? Math.round(Number(booking.remaining_driver_fare_pkr))
      : Math.max(0, totalFarePkr - advanceCommissionPkr);

  const walletRule = (booking.monthly_wallet_rule || config?.monthlyWalletRule || 'passenger_advance') as
    | 'passenger_advance'
    | 'driver_wallet'
    | 'both';

  const passengerSigned = Boolean(booking.passenger_agreement_signed);
  const driverSigned = Boolean(booking.driver_agreement_signed);
  const contactUnlocked = Boolean(booking.contact_unlocked);
  const advancePaid = advanceCommissionPkr <= 0 || advancePaidPkr >= advanceCommissionPkr;
  const topupPending = booking.advance_topup_status === 'pending';

  const requiresPassengerAdvance = walletRule === 'passenger_advance' || walletRule === 'both';
  const requiresDriverWallet = walletRule === 'driver_wallet' || walletRule === 'both';
  const minPartnerReq = Math.max(Number(config?.minMonthlyPartnerWalletPkr || 0), advanceCommissionPkr);
  const walletHasEnough = walletBalancePkr >= remainingAdvanceNeeded;

  const partnerRealPhone = contactUnlocked ? extractRealPhone(booking.partner_phone) : '';
  const partnerRealWa = contactUnlocked
    ? extractRealPhone(booking.partner_whatsapp || booking.partner_phone)
    : '';
  const passengerRealPhone = contactUnlocked ? extractRealPhone(booking.passenger_phone) : '';
  const passengerRealWa = contactUnlocked
    ? extractRealPhone(booking.passenger_whatsapp || booking.passenger_phone)
    : '';

  const counterpartPhone = role === 'passenger' ? partnerRealPhone : passengerRealPhone;
  const counterpartWaUrl = formatWhatsAppUrl(
    role === 'passenger' ? partnerRealWa : passengerRealWa,
    lang === 'ur'
      ? `السلام علیکم! PRO RIDER AI منتھلی رائیڈ (${booking.id}) کا ایگریمنٹ مکمل ہو گیا ہے۔ روٹ: ${booking.pickup_address} تا ${booking.dropoff_address}`
      : `Assalam-o-Alaikum! PRO RIDER AI Monthly Ride (${booking.id}) agreement is verified. Route: ${booking.pickup_address} to ${booking.dropoff_address}`
  );

  const adminSlipUrl = adminContact.buildWhatsappUrl(
    [
      `*PRO RIDER AI · Monthly Agreement Verification*`,
      `Booking: ${booking.id}`,
      `Route: ${booking.pickup_address} -> ${booking.dropoff_address}`,
      `Total Fare: Rs. ${totalFarePkr.toLocaleString()}`,
      `Advance Commission (${commPct}%): Rs. ${advanceCommissionPkr.toLocaleString()} (Paid: Rs. ${advancePaidPkr.toLocaleString()})`,
      `Remaining to Driver: Rs. ${remainingDriverFarePkr.toLocaleString()}`,
      `Passenger Signed: ${passengerSigned ? 'Yes' : 'Pending'}`,
      `Driver Signed: ${driverSigned ? 'Yes' : 'Pending'}`,
      `Contact Status: ${contactUnlocked ? 'UNLOCKED' : 'LOCKED'}`,
    ].join('\n')
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 320 * 1024) {
      toast.warning(tr(lang, 'Please choose an image smaller than 320 KB.', 'براہ کرم 320 KB سے چھوٹی تصویر منتخب کریں۔'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofDataUrl(reader.result);
        setProofFileName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePassengerSubmit = async (submitMode: 'sign_only' | 'wallet' | 'tid') => {
    if (!agreedTerms) {
      toast.warning(tr(lang, 'Please accept the Digital Agreement terms first.', 'براہ کرم پہلے ڈیجیٹل ایگریمنٹ کی شرائط تسلیم کریں۔'));
      return;
    }
    if (submitMode === 'tid' && tidRef.trim().length < 3) {
      toast.warning(tr(lang, 'Please enter a valid JazzCash / EasyPaisa TID.', 'درست JazzCash / EasyPaisa TID درج کریں۔'));
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; contactUnlocked?: boolean; submittedTopupRef?: string | null }>(
        `/api/passenger/bookings/${booking.id}/monthly-agreement`,
        {
          method: 'POST',
          role: 'passenger',
          body: {
            paymentMode: submitMode,
            amountPkr: remainingAdvanceNeeded,
            method: tidMethod,
            tidRef: tidRef.trim(),
            proofDataUrl,
          },
        }
      );
      if (submitMode === 'tid') {
        toast.success(
          tr(
            lang,
            `Agreement signed & TID (${res.submittedTopupRef || tidRef.trim()}) sent to Super Admin for verification!`,
            `معاہدہ سائن ہو گیا اور TID (${res.submittedTopupRef || tidRef.trim()}) تصدیق کے لیے ایڈمن کو بھیج دیا گیا ہے!`
          )
        );
      } else if (res.contactUnlocked) {
        toast.success(
          tr(
            lang,
            'Agreement & Commission complete! Driver Phone & WhatsApp are now unlocked.',
            'معاہدہ اور ایڈوانس کمیشن مکمل! ڈرائیور کا فون اور واٹس ایپ نمبر ان لاک ہو گیا ہے۔'
          )
        );
      } else {
        toast.success(
          tr(
            lang,
            'Digital Agreement & Advance Commission saved securely! Direct contact unlocks as soon as driver signs.',
            'معاہدہ اور ایڈوانس کمیشن محفوظ ہو گیا! ڈرائیور کے سائن کرتے ہی نمبر کھل جائے گا۔'
          )
        );
      }
      await onCompleted();
      if (res.contactUnlocked) {
        onClose();
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not submit agreement.', 'معاہدہ محفوظ نہیں ہو سکا۔'));
    } finally {
      setBusy(false);
    }
  };

  const handleDriverSign = async () => {
    if (!agreedTerms) {
      toast.warning(tr(lang, 'Please accept the Digital Agreement terms first.', 'براہ کرم پہلے ڈیجیٹل ایگریمنٹ کی شرائط تسلیم کریں۔'));
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; contactUnlocked?: boolean }>(
        `/api/partner/trips/${booking.id}/monthly-agreement`,
        {
          method: 'POST',
          role: 'partner',
        }
      );
      if (res.contactUnlocked) {
        toast.success(
          tr(
            lang,
            'Digital Agreement signed! Passenger Phone & WhatsApp are now unlocked.',
            'معاہدہ سائن ہو گیا! مسافر کا فون اور واٹس ایپ نمبر اب ان لاک ہو گیا ہے۔'
          )
        );
      } else {
        toast.success(
          tr(
            lang,
            'Driver Agreement signed! Waiting for passenger advance commission / agreement to unlock number.',
            'ڈرائیور معاہدہ سائن ہو گیا! مسافر کا ایڈوانس کمیشن/معاہدہ مکمل ہوتے ہی نمبر کھل جائے گا۔'
          )
        );
      }
      await onCompleted();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not sign agreement.', 'معاہدہ سائن نہیں ہو سکا۔'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border shadow-2xl p-5 space-y-4 ${
          isDark ? 'bg-[#121216] border-[#D4A017]/40 text-white' : 'bg-white border-amber-300 text-[#0D0D10]'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-[#D4A017] shrink-0" />
              <h3 className="font-serif text-lg sm:text-xl font-bold truncate">
                {tr(lang, 'Monthly Digital Agreement & Escrow', 'منتھلی ڈیجیٹل ایگریمنٹ اور کمیشن والٹ')}
              </h3>
            </div>
            <p className={`text-xs mt-0.5 font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {booking.id} · {contactUnlocked
                ? tr(lang, 'Direct Contact UNLOCKED', 'فون اور واٹس ایپ ان لاک')
                : tr(lang, 'Direct Contact LOCKED Until Verified', 'تصدیق تک نمبر لاک ہے')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Close', 'بند کریں')}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
              isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-100 text-zinc-600'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 1. Fare & Commission Breakdown */}
        <div
          className={`rounded-2xl border p-4 space-y-2.5 ${
            isDark ? 'bg-white/[0.04] border-white/10' : 'bg-[#FAF8F2] border-amber-200/80'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
              {tr(lang, 'Total Monthly Fare', 'کل ماہانہ کرایہ')}
            </span>
            <span className="font-mono text-base font-black tabular-nums">
              Rs. {totalFarePkr.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
              {tr(lang, `Upfront Advance Commission (${commPct}%)`, `ایڈوانس کمپنی کمیشن (${commPct}%)`)}
            </span>
            <span className="font-mono text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              Rs. {advanceCommissionPkr.toLocaleString()}
            </span>
          </div>
          <div
            className={`pt-2 border-t flex items-center justify-between text-xs ${
              isDark ? 'border-white/10' : 'border-amber-200/80'
            }`}
          >
            <span className="font-bold">
              {tr(lang, 'Remaining Balance for Driver (After Route Starts)', 'ڈرائیور کا باقی کرایہ (روٹ شروع ہونے پر)')}
            </span>
            <span className="font-mono text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              Rs. {remainingDriverFarePkr.toLocaleString()}
            </span>
          </div>
        </div>

        {/* 2. Party Signature & Escrow Readiness Status */}
        <div
          className={`grid grid-cols-3 gap-2 text-center rounded-2xl border p-3 ${
            isDark ? 'bg-white/[0.03] border-white/10' : 'bg-zinc-50 border-zinc-200'
          }`}
        >
          <div className="space-y-1">
            <div className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Passenger Sign', 'مسافر سائن')}
            </div>
            <div className={`text-xs font-black ${passengerSigned ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {passengerSigned ? tr(lang, 'Signed', 'مکمل') : tr(lang, 'Pending', 'باقی')}
            </div>
          </div>
          <div className={`space-y-1 border-x ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
            <div className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Driver Sign', 'ڈرائیور سائن')}
            </div>
            <div className={`text-xs font-black ${driverSigned ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {driverSigned ? tr(lang, 'Signed', 'مکمل') : tr(lang, 'Pending', 'باقی')}
            </div>
          </div>
          <div className="space-y-1">
            <div className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Commission Hold', 'کمیشن والٹ')}
            </div>
            <div
              className={`text-xs font-black ${
                !requiresPassengerAdvance || advancePaid
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : topupPending
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {!requiresPassengerAdvance
                ? tr(lang, 'Driver Rule', 'ڈرائیور ذمہ داری')
                : advancePaid
                ? tr(lang, 'Secured', 'محفوظ')
                : topupPending
                ? tr(lang, 'Verifying TID', 'تصدیق جاری')
                : tr(lang, 'Required', 'لازمی')}
            </div>
          </div>
        </div>

        {/* 3. Unlocked Contacts View (if already unlocked) */}
        {contactUnlocked && counterpartPhone && (
          <div className="rounded-2xl border-2 border-emerald-500/60 bg-emerald-500/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-extrabold text-sm">
              <Unlock className="w-4 h-4 shrink-0" />
              <span>
                {role === 'passenger'
                  ? tr(lang, 'Driver Direct Phone & WhatsApp Unlocked!', 'ڈرائیور کا براہِ راست فون اور واٹس ایپ کھل گیا!')
                  : tr(lang, 'Passenger Direct Phone & WhatsApp Unlocked!', 'مسافر کا براہِ راست فون اور واٹس ایپ کھل گیا!')}
              </span>
            </div>
            <div className="font-mono text-base font-black tracking-wide">
              {counterpartPhone}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={`tel:${counterpartPhone}`}
                className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
              >
                <Phone className="w-4 h-4" />
                <span>{tr(lang, 'Call Directly', 'براہِ راست کال کریں')}</span>
              </a>
              {counterpartWaUrl && (
                <a
                  href={counterpartWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{tr(lang, 'Open WhatsApp', 'واٹس ایپ کھولیں')}</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* 4. 100% Refundable Digital Agreement Box */}
        <div
          className={`rounded-2xl border p-3.5 space-y-2.5 text-xs leading-relaxed ${
            isDark ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-100' : 'bg-emerald-50/90 border-emerald-300 text-emerald-950'
          }`}
        >
          <div className="flex items-center gap-2 font-extrabold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{tr(lang, '100% Refundable Protection & Agreement', '100% ریفنڈیبل ضمانت اور ڈیجیٹل معاہدہ')}</span>
          </div>
          <ul className="space-y-1.5 list-disc ps-4">
            <li>
              {tr(
                lang,
                'Your advance platform commission stays protected inside PRO RIDER Escrow. If the route does not start or either party/company cannot continue before route starts, 100% is refunded automatically to your wallet.',
                'آپ کا ایڈوانس کمیشن PRO RIDER ایسکرو میں محفوظ رہے گا۔ اگر روٹ شروع نہ ہو سکے یا کمپنی/ڈرائیور کے ساتھ معاہدہ روٹ شروع ہونے سے پہلے منسوخ ہو جائے تو 100% رقم فوری واپس (Refund) ہو جائے گی۔'
              )}
            </li>
            <li>
              {tr(
                lang,
                'Direct Phone & WhatsApp numbers remain strictly locked until both Digital Agreements and the Commission Wallet lock are verified.',
                'براہِ راست فون اور واٹس ایپ نمبر صرف دونوں طرف سے ایگریمنٹ سائن ہونے اور کمیشن والٹ مکمل ہونے پر ہی کھلتے ہیں۔'
              )}
            </li>
          </ul>
          <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none font-bold">
            <input
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => setAgreedTerms(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded shrink-0"
            />
            <span>
              {tr(
                lang,
                'I accept the PRO RIDER Digital Agreement & Commission Escrow policy.',
                'میں PRO RIDER ڈیجیٹل ایگریمنٹ اور 100% ریفنڈیبل کمیشن پالیسی تسلیم کرتا/کرتی ہوں۔'
              )}
            </span>
          </label>
        </div>

        {/* 5. Role-specific Commission Lock & Sign CTA */}
        {role === 'passenger' ? (
          <div className="space-y-3">
            {requiresPassengerAdvance && !advancePaid && (
              topupPending ? (
                <div className="rounded-2xl border border-sky-400/60 bg-sky-500/10 p-3.5 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-extrabold text-sky-700 dark:text-sky-300">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>
                      {tr(lang, 'Advance TID Submitted — Awaiting Admin Approval', 'ایڈوانس TID جمع ہو گیا — ایڈمن کی تصدیق جاری ہے')}
                    </span>
                  </div>
                  <p className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>
                    {tr(
                      lang,
                      `Reference: ${booking.advance_topup_tx_ref || 'Pending'}. As soon as Super Admin verifies it, Rs. ${advanceCommissionPkr.toLocaleString()} will be held in Escrow automatically.`,
                      `ریفرنس: ${booking.advance_topup_tx_ref || 'Pending'}۔ سپر ایڈمن کی منظوری کے ساتھ ہی Rs. ${advanceCommissionPkr.toLocaleString()} خودکار ایسکرو میں محفوظ ہو جائیں گے۔`
                    )}
                  </p>
                  {!passengerSigned && (
                    <button
                      type="button"
                      disabled={busy || !agreedTerms}
                      onClick={() => void handlePassengerSubmit('sign_only')}
                      className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold"
                    >
                      {busy ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...') : tr(lang, 'Sign Digital Agreement Now', 'ابھی ڈیجیٹل ایگریمنٹ سائن کریں')}
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`rounded-2xl border p-4 space-y-3 ${
                    isDark ? 'bg-white/[0.04] border-white/15' : 'bg-white border-zinc-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold">
                      {tr(lang, 'Hold Advance Commission in Wallet', 'کمیشن والٹ میں ایڈوانس جمع کریں')}
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                      Rs. {remainingAdvanceNeeded.toLocaleString()}
                    </span>
                  </div>

                  {/* Selector Tabs */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMode('wallet')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                        paymentMode === 'wallet'
                          ? 'bg-[#D4A017] text-[#0D0D10] border-[#D4A017]'
                          : isDark
                          ? 'bg-white/5 border-white/15 text-zinc-300'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                      }`}
                    >
                      <Wallet className="w-4 h-4" />
                      <span>{tr(lang, 'App Wallet', 'ایپ والیٹ')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMode('tid')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                        paymentMode === 'tid'
                          ? 'bg-[#D4A017] text-[#0D0D10] border-[#D4A017]'
                          : isDark
                          ? 'bg-white/5 border-white/15 text-zinc-300'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{tr(lang, 'JazzCash / EasyPaisa', 'جاز کیش / ایزی پیسہ')}</span>
                    </button>
                  </div>

                  {paymentMode === 'wallet' ? (
                    <div className="space-y-2.5">
                      <div
                        className={`rounded-xl border px-3 py-2.5 flex items-center justify-between text-xs ${
                          walletHasEnough
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        <span>{tr(lang, 'Your Wallet Balance', 'آپ کا والیٹ بیلنس')}</span>
                        <span className="font-mono font-black">Rs. {walletBalancePkr.toLocaleString()}</span>
                      </div>
                      {!walletHasEnough && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                          {tr(
                            lang,
                            `Need Rs. ${remainingAdvanceNeeded.toLocaleString()} to lock advance. Switch to JazzCash / EasyPaisa tab to pay right now.`,
                            `ایڈوانس کے لیے Rs. ${remainingAdvanceNeeded.toLocaleString()} درکار ہیں۔ فوری ادائیگی کے لیے JazzCash / EasyPaisa ٹیب منتخب کریں۔`
                          )}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={busy || !agreedTerms || !walletHasEnough}
                        onClick={() => void handlePassengerSubmit('wallet')}
                        className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
                      >
                        <Lock className="w-4 h-4" />
                        <span>
                          {busy
                            ? tr(lang, 'Locking Escrow...', 'محفوظ ہو رہا ہے...')
                            : tr(
                                lang,
                                `Sign & Hold Rs. ${remainingAdvanceNeeded.toLocaleString()} Advance`,
                                `ایگریمنٹ سائن اور Rs. ${remainingAdvanceNeeded.toLocaleString()} محفوظ کریں`
                              )}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="rounded-xl bg-[#1A1813] border border-[#D4A017]/40 px-3.5 py-2.5 text-xs text-amber-100 space-y-1">
                        <div className="font-bold text-[#F5D266]">
                          {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
                        </div>
                        <div className="font-mono space-y-0.5">
                          <div>
                            EasyPaisa: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.easypaisaNumber)}</strong>
                          </div>
                          <div>
                            JazzCash: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.jazzcashNumber)}</strong>
                          </div>
                          {tidMethod === 'bank_transfer' && (
                            <div>
                              {tr(lang, 'Bank:', 'بینک:')}{' '}
                              {paymentAccounts.bankAccountNumber ? (
                                <strong className="text-emerald-300">
                                  {paymentAccounts.bankName ? `${paymentAccounts.bankName} · ` : ''}
                                  {paymentAccounts.bankAccountNumber} ({paymentAccounts.bankAccountTitle})
                                </strong>
                              ) : (
                                <span className="text-amber-300">
                                  {tr(lang, 'Please use EasyPaisa / JazzCash above or ask Admin Support.', 'اوپر دیے گئے EasyPaisa / JazzCash پر بھیجیں یا ایڈمن سے بینک نمبر لیں۔')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-300">
                          {tr(
                            lang,
                            `Send Rs. ${remainingAdvanceNeeded.toLocaleString()} and enter TID below:`,
                            `Rs. ${remainingAdvanceNeeded.toLocaleString()} بھیج کر نیچے TID نمبر درج کریں:`
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(['jazzcash', 'easypaisa', 'bank_transfer'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setTidMethod(m)}
                            className={`min-h-[40px] rounded-xl border text-[11px] font-bold ${
                              tidMethod === m
                                ? 'bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300'
                                : isDark
                                ? 'border-white/10 text-zinc-400'
                                : 'border-zinc-200 text-zinc-600'
                            }`}
                          >
                            {m === 'jazzcash' ? 'JazzCash' : m === 'easypaisa' ? 'EasyPaisa' : 'Bank'}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold mb-1">
                          {tr(lang, 'Transaction ID (TID) *', 'ٹرانزیکشن آئی ڈی (TID) *')}
                        </label>
                        <input
                          type="text"
                          value={tidRef}
                          onChange={(e) => setTidRef(e.target.value)}
                          placeholder={tr(lang, 'e.g. 09451288321', 'مثال: 09451288321')}
                          className={`w-full min-h-[44px] px-3 rounded-xl border font-mono text-sm ${
                            isDark ? 'bg-zinc-900 border-white/15 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                          }`}
                        />
                      </div>

                      <label
                        className={`flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-xl border border-dashed cursor-pointer text-xs font-semibold ${
                          isDark ? 'border-white/20 text-zinc-300 hover:border-amber-400' : 'border-zinc-300 text-zinc-700 hover:border-amber-500'
                        }`}
                      >
                        <Upload className="w-4 h-4 text-[#D4A017]" />
                        <span className="truncate">
                          {proofFileName
                            ? proofFileName
                            : tr(lang, 'Attach Receipt Screenshot (Optional)', 'رسید کا اسکرین شاٹ (اختیاری)')}
                        </span>
                        <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                      </label>

                      <button
                        type="button"
                        disabled={busy || !agreedTerms || tidRef.trim().length < 3}
                        onClick={() => void handlePassengerSubmit('tid')}
                        className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] disabled:opacity-45 text-[#0D0D10] text-xs sm:text-sm font-black flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {busy
                            ? tr(lang, 'Submitting...', 'بھیجا جا رہا ہے...')
                            : tr(lang, 'Sign Agreement & Submit Advance TID', 'ایگریمنٹ سائن اور TID جمع کریں')}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )
            )}

            {(!requiresPassengerAdvance || advancePaid) && !passengerSigned && (
              <button
                type="button"
                disabled={busy || !agreedTerms}
                onClick={() => void handlePassengerSubmit('sign_only')}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>
                  {busy
                    ? tr(lang, 'Signing...', 'سائن ہو رہا ہے...')
                    : tr(lang, 'Sign Digital Agreement & Unlock Contact', 'ڈیجیٹل ایگریمنٹ سائن کریں')}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {requiresDriverWallet && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                  walletBalancePkr >= minPartnerReq
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
                }`}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {tr(lang, `Required Driver Wallet: Rs. ${minPartnerReq.toLocaleString()}`, `کمیشن والٹ شرط: Rs. ${minPartnerReq.toLocaleString()}`)}
                </span>
                <span className="font-mono font-black">Rs. {walletBalancePkr.toLocaleString()}</span>
              </div>
            )}

            {!driverSigned && (
              <button
                type="button"
                disabled={busy || !agreedTerms || (requiresDriverWallet && walletBalancePkr < minPartnerReq)}
                onClick={() => void handleDriverSign()}
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>
                  {busy
                    ? tr(lang, 'Signing...', 'سائن ہو رہا ہے...')
                    : tr(lang, 'Sign Digital Agreement & Unlock Passenger Contact', 'معاہدہ سائن کریں اور مسافر کا نمبر ان لاک کریں')}
                </span>
              </button>
            )}
          </div>
        )}

        {/* 6. Direct Admin WhatsApp Notification Slip */}
        <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
          <a
            href={adminSlipUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-h-[44px] px-3 rounded-xl bg-zinc-900 dark:bg-white/10 hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4 text-[#25D366]" />
            <span>{tr(lang, 'Notify Super Admin on WhatsApp', 'ایڈمن کو واٹس ایپ پر اطلاع بھیجیں')}</span>
          </a>
        </div>
      </div>
    </div>
  );
};
