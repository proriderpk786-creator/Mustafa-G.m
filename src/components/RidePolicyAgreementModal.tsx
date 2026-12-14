import React, { useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

export interface RidePolicyAgreementModalProps {
  open: boolean;
  role: 'driver' | 'passenger';
  lang: Language;
  isDark?: boolean;
  busy?: boolean;
  titleOverride?: string;
  subtitleOverride?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const RidePolicyAgreementModal: React.FC<RidePolicyAgreementModalProps> = ({
  open,
  role,
  lang,
  isDark = false,
  busy = false,
  titleOverride,
  subtitleOverride,
  confirmLabel,
  onCancel,
  onConfirm,
}) => {
  const [agreed, setAgreed] = useState(false);

  if (!open) return null;

  const isDriver = role === 'driver';

  const rules = isDriver
    ? [
        {
          Icon: Banknote,
          accent: 'amber' as const,
          heading: tr(
            lang,
            'Monthly Payment Schedule & No Unauthorized Advance',
            'ماہانہ ادائیگی کا اصول — ایڈوانس لینا منع ہے'
          ),
          body: tr(
            lang,
            'For Monthly Pick & Drop, Ride Sharing, and Fuel Sharing, you must NOT collect advance payment directly from the passenger—unless the passenger voluntarily requests it AND prior approval is obtained from PRO RIDER AI Admin / Team under official platform rules.',
            'ماہانہ پک اینڈ ڈراپ، رائیڈ شیئرنگ یا فیول شیئرنگ میں آپ مسافر سے براہِ راست ایڈوانس ادائیگی نہیں لیں گے—بصورتِ دیگر صرف اسی صورت میں جب مسافر خود چاہے اور پرو رائیڈر ایڈمن / ٹیم کی پیشگی اجازت اور آفیشل اصولوں کے تحت ہو۔'
          ),
        },
        {
          Icon: AlertTriangle,
          accent: 'rose' as const,
          heading: tr(
            lang,
            'Strict Prohibition on Direct / Off-App Deals (Penalty Applies)',
            'ڈائریکٹ لین دین اور آف ایپ ڈیل پر جرمانہ (پینلٹی)'
          ),
          body: tr(
            lang,
            'Collecting direct cash payments or making side deals with passengers outside PRO RIDER AI violates platform policy and may result in a financial penalty and account suspension.',
            'مسافر سے براہِ راست پیسے لینے یا پرو رائیڈر ایپ سے باہر کوئی بھی ڈیل کرنے کی صورت میں آپ پر مالی جرمانہ (پینلٹی) عائد کیا جا سکتا ہے اور اکاؤنٹ معطل کیا جا سکتا ہے۔'
          ),
        },
        {
          Icon: UserCheck,
          accent: 'emerald' as const,
          heading: tr(
            lang,
            'Special Care & Protection for Ladies Passengers',
            'خواتین مسافروں کی خصوصی حفاظت اور احترام'
          ),
          body: tr(
            lang,
            'Whenever a lady/female passenger is travelling with you, ensuring her complete safety, dignity, respectful conduct, and safe drop-off is strictly mandatory under all circumstances.',
            'اگر خاتون (لیڈی) مسافر سفر کر رہی ہوں تو ان کا ہر صورت خصوصی خیال رکھنا، مکمل عزت و احترام اور محفوظ منزل تک پہنچانا آپ پر لازمی ہے۔'
          ),
        },
        {
          Icon: Scale,
          accent: 'rose' as const,
          heading: tr(
            lang,
            'Full Legal Responsibility & Zero-Tolerance Policy',
            'مکمل قانونی ذمہ داری اور سخت کارروائی'
          ),
          body: tr(
            lang,
            'You hold full legal responsibility for every passenger in your vehicle. In case of any misconduct, harassment, or wrongdoing with any passenger, PRO RIDER AI reserves the right to initiate strict legal action.',
            'آپ کی گاڑی میں سوار ہر مسافر کی حفاظت آپ کی مکمل ذمہ داری ہے۔ کسی بھی قسم کی گڑبڑی یا نامناسب رویے کی صورت میں آپ کے خلاف سخت قانونی کارروائی عمل میں لائی جائے گی۔'
          ),
        },
      ]
    : [
        {
          Icon: ShieldCheck,
          accent: 'amber' as const,
          heading: tr(
            lang,
            'Ride Assignment & Verification Terms',
            'سواری تفویض کرنے اور تصدیق کی شرائط'
          ),
          body: tr(
            lang,
            'Your scheduled ride (Pick & Drop, Ride Sharing, or Fuel Sharing) is matched with verified PRO RIDER AI captains and confirmed through official platform records and Admin Panel oversight.',
            'آپ کی شیڈول رائیڈ (پک اینڈ ڈراپ، رائیڈ شیئرنگ یا فیول شیئرنگ) صرف تصدیق شدہ پرو رائیڈر کیپٹنز کو آفیشل ریکارڈ اور ایڈمن پینل کی نگرانی میں تفویض کی جائے گی۔'
          ),
        },
        {
          Icon: AlertTriangle,
          accent: 'rose' as const,
          heading: tr(
            lang,
            'No Responsibility for Direct Driver Transactions',
            'ڈرائیور سے ڈائریکٹ لین دین کی ذمہ داری ایپ پر نہیں ہو گی'
          ),
          body: tr(
            lang,
            'If you make any direct or advance payment to a driver outside PRO RIDER AI without prior Admin / Team approval, the application bears ZERO responsibility for any financial loss, dispute, or refund.',
            'اگر آپ ڈرائیور کے ساتھ براہِ راست (ڈائریکٹ) کسی بھی قسم کا مالی لین دین یا ایڈوانس ادائیگی پرو رائیڈر ایڈمن / ٹیم کی اجازت کے بغیر کرتے ہیں تو ایپلیکیشن اس کی کسی بھی قسم کی ذمہ داری نہیں لے گی۔'
          ),
        },
        {
          Icon: Banknote,
          accent: 'amber' as const,
          heading: tr(
            lang,
            'Official Monthly Payment & Attendance Schedule',
            'ماہانہ ادائیگی اور روزانہ حاضری کا شیڈول'
          ),
          body: tr(
            lang,
            'All monthly/package payments must follow PRO RIDER AI guidelines. Confirm your daily trips inside the app so your schedule and payment history remain fully protected.',
            'ماہانہ یا پیکیج کی تمام ادائیگیاں پرو رائیڈر کے آفیشل اصولوں کے تحت ہوں گی۔ ایپ میں روزانہ رائیڈ کنفرم کریں تاکہ آپ کا ریکارڈ محفوظ رہے۔'
          ),
        },
        {
          Icon: UserCheck,
          accent: 'emerald' as const,
          heading: tr(
            lang,
            'Ladies & Family Safety Priority',
            'خواتین اور فیملی کے لیے خصوصی حفاظتی معیار'
          ),
          body: tr(
            lang,
            'Every assigned captain is strictly bound to respect and protect ladies and all passengers. Report any safety concern or policy violation immediately to PRO RIDER AI Admin Support.',
            'ہر کیپٹن خواتین اور تمام مسافروں کے مکمل احترام اور حفاظت کا پابند ہے۔ کسی بھی شکایت یا مسئلے کی صورت میں فوراً پرو رائیڈر ایڈمن ٹیم سے رابطہ کریں۔'
          ),
        },
      ];

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[10120] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg max-h-[93dvh] rounded-t-[26px] sm:rounded-[26px] border shadow-2xl overflow-hidden flex flex-col ${
          isDark
            ? 'bg-[#101219] border-ds-gold/45 text-white'
            : 'bg-[#FAF8F2] border-[#E4D5B3] text-[#0D0D10]'
        }`}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'bg-[#151822] border-white/10' : 'bg-white border-[#EFE8D7]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="pr-no-recolor w-10 h-10 rounded-xl bg-[#0D0D10] border border-[#DFB44B]/70 text-[#F5D680] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-black leading-tight truncate">
                {titleOverride ||
                  (isDriver
                    ? tr(lang, 'Captain Route & Safety Agreement', 'کیپٹن روٹ، ادائیگی اور حفاظتی ایگریمنٹ')
                    : tr(lang, 'Passenger Ride & Payment Agreement', 'مسافر رائیڈ اور لین دین کا ایگریمنٹ'))}
              </h3>
              <p className="text-[11px] font-semibold text-ds-text-muted truncate mt-0.5">
                {subtitleOverride ||
                  (isDriver
                    ? tr(lang, 'Mandatory review before publishing your route live', 'روٹ پبلش کرنے سے پہلے ان اصولوں کی منظوری لازمی ہے')
                    : tr(lang, 'Please read & accept before publishing your scheduled ride', 'شیڈول رائیڈ پبلش کرنے سے پہلے ان شرائط کی منظوری لازمی ہے'))}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={tr(lang, 'Close', 'بند کریں')}
            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
              isDark
                ? 'border-white/15 bg-zinc-900 text-zinc-300 hover:text-white'
                : 'border-zinc-200 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Clauses */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-3">
          {rules.map(({ Icon, accent, heading, body }, index) => {
            const iconBoxClass =
              accent === 'rose'
                ? isDark
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
                : accent === 'emerald'
                ? isDark
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : isDark
                ? 'bg-ds-gold/15 text-ds-gold-bright border-ds-gold/30'
                : 'bg-amber-50 text-[#8A6208] border-amber-200';
            return (
              <div
                key={heading}
                className={`rounded-2xl border p-3.5 flex items-start gap-3 ${
                  isDark ? 'bg-[#161923] border-white/10' : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <span className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${iconBoxClass}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-xs sm:text-[13px] font-black leading-snug">
                    {index + 1}. {heading}
                  </div>
                  <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {body}
                  </p>
                </div>
              </div>
            );
          })}

          {/* Mandatory Acceptance Checkbox */}
          <label
            className={`rounded-2xl border-2 p-3.5 flex items-start gap-3 cursor-pointer transition-colors ${
              agreed
                ? isDark
                  ? 'border-emerald-500/70 bg-emerald-950/30'
                  : 'border-emerald-500 bg-emerald-50/70'
                : isDark
                ? 'border-ds-gold/45 bg-ds-gold/10'
                : 'border-[#DFB44B] bg-[#FFFBEB]'
            }`}
          >
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 w-5 h-5 rounded accent-emerald-600 shrink-0 cursor-pointer"
            />
            <span className="text-xs sm:text-[13px] font-extrabold leading-relaxed">
              {isDriver
                ? tr(
                    lang,
                    'I have read and strictly accept all PRO RIDER AI payment rules, penalty terms, ladies safety obligations, and legal responsibility.',
                    'میں نے پرو رائیڈر کے تمام ادائیگی اصول، جرمانہ (پینلٹی) شرائط، خواتین مسافر کی خصوصی حفاظت اور قانونی ذمہ داری پڑھ لی ہے اور مکمل طور پر قبول کرتا ہوں۔'
                  )
                : tr(
                    lang,
                    'I have read and accept these ride terms and understand that PRO RIDER AI is not responsible for any unauthorized direct financial dealings with a driver.',
                    'میں نے یہ تمام شرائط پڑھ کر قبول کر لی ہیں اور سمجھتا/سمجھتی ہوں کہ ڈرائیور سے براہِ راست غیر مجاز مالی لین دین کی ذمہ داری ایپلیکیشن پر نہیں ہو گی۔'
                  )}
            </span>
          </label>
        </div>

        {/* Sticky Footer */}
        <div
          className={`px-4 sm:px-5 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] border-t flex items-center gap-2.5 shrink-0 ${
            isDark ? 'bg-[#151822] border-white/10' : 'bg-white border-[#EFE8D7]'
          }`}
        >
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-extrabold shrink-0 cursor-pointer ${
              isDark
                ? 'border-white/15 bg-zinc-900 text-zinc-200'
                : 'border-zinc-300 bg-white text-[#0D0D10]'
            }`}
          >
            {tr(lang, 'Back', 'واپس')}
          </button>

          <button
            type="button"
            disabled={!agreed || busy}
            onClick={() => {
              if (!agreed || busy) return;
              onConfirm();
            }}
            className="pr-no-recolor min-h-[46px] flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shadow-md disabled:opacity-45 cursor-pointer active:scale-[0.985]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {confirmLabel ||
                (isDriver
                  ? tr(lang, 'Accept & Publish Route Live', 'منظور کریں اور روٹ پبلش کریں')
                  : tr(lang, 'Accept & Confirm Ride', 'منظور کریں اور رائیڈ کنفرم کریں'))}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
