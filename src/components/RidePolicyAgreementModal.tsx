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
          heading: tr(lang, 'No Off-App Advance or Deals', 'آف ایپ ڈیل اور ایڈوانس منع ہے'),
          body: tr(
            lang,
            'Collect payments strictly by app rules—never take direct cash advances without Admin approval.',
            'ایڈمن کی اجازت کے بغیر مسافر سے براہِ راست ایڈوانس یا آف ایپ رقم لینا منع ہے۔'
          ),
        },
        {
          Icon: UserCheck,
          accent: 'emerald' as const,
          heading: tr(lang, 'Ladies & Passenger Safety', 'خواتین اور مسافروں کا تحفظ'),
          body: tr(
            lang,
            'Ensure safe driving, respectful conduct, and priority care for ladies passengers.',
            'محفوظ ڈرائیونگ، احترام اور خواتین مسافروں کا خصوصی خیال رکھنا لازمی ہے۔'
          ),
        },
        {
          Icon: Scale,
          accent: 'rose' as const,
          heading: tr(lang, 'Accountability & Penalties', 'اصولوں کی پابندی اور کارروائی'),
          body: tr(
            lang,
            'Policy violations or misconduct lead to fines, suspension, or legal action.',
            'خلاف ورزی یا بدسلوکی پر جرمانہ، اکاؤنٹ معطلی اور قانونی کارروائی ہو گی۔'
          ),
        },
      ]
    : [
        {
          Icon: ShieldCheck,
          accent: 'amber' as const,
          heading: tr(lang, 'Verified Captain & App Record', 'تصدیق شدہ کیپٹن اور ریکارڈ'),
          body: tr(
            lang,
            'Your ride is assigned to a verified PRO RIDER captain under Admin supervision.',
            'آپ کی رائیڈ ایڈمن کی نگرانی میں تصدیق شدہ کیپٹن کو دی جائے گی۔'
          ),
        },
        {
          Icon: AlertTriangle,
          accent: 'rose' as const,
          heading: tr(lang, 'No Unapproved Direct Advance', 'بغیر اجازت براہِ راست ایڈوانس نہ دیں'),
          body: tr(
            lang,
            'Pay through official rules only; PRO RIDER is not liable for unapproved direct driver deals.',
            'ایڈمن کی اجازت کے بغیر ڈرائیور کو براہِ راست ایڈوانس کی ذمہ داری ایپ پر نہیں ہو گی۔'
          ),
        },
        {
          Icon: UserCheck,
          accent: 'emerald' as const,
          heading: tr(lang, 'Safety & Ladies Respect', 'حفاظت اور خواتین کا احترام'),
          body: tr(
            lang,
            'Respectful conduct and ladies safety are mandatory. Report any issue straight to Admin.',
            'ہر سفر میں خواتین اور مسافروں کا احترام لازمی ہے۔ کسی مسئلے پر فوراً ایڈمن کو اطلاع دیں۔'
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
                    ? tr(lang, 'Captain Ride Agreement', 'کیپٹن رائیڈ ایگریمنٹ')
                    : tr(lang, 'Booking Agreement', 'بُکنگ ایگریمنٹ'))}
              </h3>
              <p className="text-[11px] font-semibold text-ds-text-muted truncate mt-0.5">
                {subtitleOverride ||
                  (isDriver
                    ? tr(lang, 'Accept to publish your route live', 'روٹ پبلش کرنے کے لیے منظوری دیں')
                    : tr(lang, 'Please review and confirm to book', 'بُکنگ مکمل کرنے کے لیے منظوری دیں'))}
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
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs sm:text-[13px] font-black leading-snug">
                    {index + 1}. {heading}
                  </div>
                  <p className={`text-xs leading-snug ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {body}
                  </p>
                </div>
              </div>
            );
          })}

          {/* Mandatory Acceptance Checkbox */}
          <label
            className={`rounded-2xl border-2 p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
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
              className="w-5 h-5 rounded accent-emerald-600 shrink-0 cursor-pointer"
            />
            <span className="text-xs sm:text-[13px] font-extrabold leading-snug">
              {isDriver
                ? tr(
                    lang,
                    'I agree to all payment rules, safety standards & driver responsibility.',
                    'میں ادائیگی کے اصول، حفاظتی معیار اور مکمل ذمہ داری قبول کرتا ہوں۔'
                  )
                : tr(
                    lang,
                    'I read and agree to the ride terms & official payment policy.',
                    'میں نے رائیڈ کی شرائط اور آفیشل ادائیگی کے اصول پڑھ لیے ہیں اور متفق ہوں۔'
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
