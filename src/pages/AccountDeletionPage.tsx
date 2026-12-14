import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Mail,
  Phone,
  PhoneCall,
  ShieldAlert,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { BrandLogo, LanguageToggle, ThemeModeToggle } from '../components/BrandMark';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language, User } from '../types';
import { apiRequest, getStoredRoleUser } from '../utils/api';

interface AccountDeletionPageProps {
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const AccountDeletionPage: React.FC<AccountDeletionPageProps> = ({
  lang,
  onChangeLang,
  onNavigate,
}) => {
  const { isDark } = useTheme();
  const isUr = lang === 'ur';

  const storedPrefill = useMemo(() => {
    const passengerUser = getStoredRoleUser<User>('passenger');
    const partnerUser = getStoredRoleUser<User>('partner');
    if (passengerUser && partnerUser) {
      return {
        role: 'both' as const,
        fullName: passengerUser.full_name || partnerUser.full_name || '',
        email: passengerUser.email || partnerUser.email || '',
        phone: passengerUser.phone || partnerUser.phone || '',
      };
    }
    if (partnerUser) {
      return {
        role: 'partner' as const,
        fullName: partnerUser.full_name || '',
        email: partnerUser.email || '',
        phone: partnerUser.phone || '',
      };
    }
    if (passengerUser) {
      return {
        role: 'passenger' as const,
        fullName: passengerUser.full_name || '',
        email: passengerUser.email || '',
        phone: passengerUser.phone || '',
      };
    }
    return {
      role: 'passenger' as const,
      fullName: '',
      email: '',
      phone: '',
    };
  }, []);

  const [role, setRole] = useState<'passenger' | 'partner' | 'both'>(storedPrefill.role);
  const [fullName, setFullName] = useState(storedPrefill.fullName);
  const [email, setEmail] = useState(storedPrefill.email);
  const [phone, setPhone] = useState(storedPrefill.phone);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<{ id: string; days: number } | null>(null);

  const headingColor = isDark ? 'text-white' : 'text-ds-text';
  const bodyColor = isDark ? 'text-zinc-200' : 'text-zinc-800';
  const mutedColor = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const kickerColor = isDark ? 'text-ds-gold-bright' : 'text-[#8C6200]';
  const cardBase = isDark
    ? 'bg-ds-obsidian-soft border border-ds-gold/35 text-white'
    : 'bg-white border border-zinc-200 text-ds-text shadow-sm';
  const inputCls = isDark
    ? 'w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-ds-obsidian-elevated text-white text-sm focus:border-ds-gold-bright focus:outline-none'
    : 'w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 bg-white text-ds-text text-sm focus:border-ds-gold focus:outline-none';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || fullName.trim().length < 2) {
      setError(tr(lang, 'Please enter your full name.', 'براہِ کرم اپنا مکمل نام درج کریں۔'));
      return;
    }
    if (!email.trim() && !phone.trim()) {
      setError(
        tr(
          lang,
          'Please enter your registered email address or phone number.',
          'براہِ کرم اپنا رجسٹرڈ ای میل یا فون نمبر درج کریں۔'
        )
      );
      return;
    }
    if (!confirmed) {
      setError(
        tr(
          lang,
          'Please confirm that you want to permanently delete your PRO RIDER AI account.',
          'براہِ کرم تصدیق کریں کہ آپ اپنا پرو رائیڈر اکاؤنٹ مستقل طور پر حذف کرنا چاہتے ہیں۔'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        id: string;
        estimatedCompletionDays?: number;
      }>('/api/public/account-deletion-request', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          role,
          email: email.trim(),
          phone: phone.trim(),
          reason: reason.trim(),
        },
      });
      setSubmittedRef({
        id: res.id || `DEL-${Date.now().toString().slice(-6)}`,
        days: res.estimatedCompletionDays || 7,
      });
    } catch (err: any) {
      setError(
        err?.message ||
          tr(
            lang,
            'Could not submit right now. Please try again or contact ProRider.pk786@gmail.com.',
            'اس وقت درخواست جمع نہیں ہو سکی، براہِ کرم دوبارہ کوشش کریں یا ای میل کریں۔'
          )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={isUr ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col transition-colors duration-200 ${
        isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-canvas-soft text-ds-text'
      }`}
    >
      {/* Top Navbar */}
      <header
        className={`sticky top-0 z-30 backdrop-blur-md border-b ${
          isDark
            ? 'bg-ds-obsidian/95 border-ds-gold/30 text-white'
            : 'bg-white/95 border-zinc-200 text-ds-text'
        }`}
      >
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/privacy')}
              className={`p-2 rounded-xl border transition-colors ${
                isDark
                  ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold'
                  : 'border-zinc-200 text-ds-text hover:bg-zinc-100'
              }`}
              aria-label={tr(lang, 'Back to Privacy Policy', 'پرائیویسی پر واپس جائیں')}
            >
              <ArrowLeft className={`w-4 h-4 ${isUr ? 'rotate-180' : ''}`} />
            </button>
            <button type="button" onClick={() => onNavigate('/')} className="shrink-0">
              <BrandLogo compact lang={lang} dark={isDark} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeModeToggle dark={isDark} lang={lang} />
            <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
          </div>
        </div>
      </header>

      <main className="flex-1 py-8 sm:py-12 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Header & Google Play Store Disclosure Card */}
          <section className={`rounded-3xl p-6 sm:p-8 space-y-4 ${cardBase}`}>
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-red-600/15 border border-red-500/40 text-red-500 flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className={`text-xs font-extrabold uppercase tracking-wider ${kickerColor}`}>
                  {tr(lang, 'PRO RIDER AI · Account & Data Deletion', 'PRO RIDER AI · اکاؤنٹ اور ڈیٹا حذف کرنے کی درخواست')}
                </p>
                <h1 className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight ${headingColor}`}>
                  {tr(lang, 'Request Account Deletion', 'اکاؤنٹ اور ڈیٹا ڈیلیٹ کرنے کی درخواست')}
                </h1>
              </div>
            </div>

            <p className={`text-sm leading-relaxed ${bodyColor}`}>
              {tr(
                lang,
                'Users of PRO RIDER AI (Passenger App & Pro Partner App) may request permanent deletion of their account and associated personal data at any time using this page or directly from Profile settings inside the app.',
                'PRO RIDER AI (مسافر ایپ اور پرو پارٹنر ایپ) کے صارفین کسی بھی وقت اس صفحے یا ایپ کے اندر پروفائل سیٹنگز سے اپنا اکاؤنٹ اور ذاتی ڈیٹا مستقل طور پر حذف کرنے کی درخواست دے سکتے ہیں۔'
              )}
            </p>

            {/* Clear Data Deleted vs Retained Breakdown (Play Store Data Safety Standard) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div
                className={`rounded-2xl p-4 border space-y-2 ${
                  isDark ? 'bg-[#181A22] border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}
              >
                <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-500">
                  {tr(lang, 'Data Permanently Deleted (Within 7 Days)', 'مستقل حذف ہونے والا ڈیٹا (7 دن کے اندر)')}
                </p>
                <ul className={`text-xs space-y-1.5 list-disc ps-4 ${bodyColor}`}>
                  <li>{tr(lang, 'Account profile, full name, phone number & email login credentials', 'اکاؤنٹ پروفائل، مکمل نام، فون نمبر اور ای میل لاگ اِن ڈیٹا')}</li>
                  <li>{tr(lang, 'Saved pickup/drop-off addresses & active session tokens', 'محفوظ پِک اپ/ڈراپ لوکیشنز اور ایکٹو سیشنز')}</li>
                  <li>{tr(lang, 'Pro Partner CNIC, driving licence & vehicle inspection photos', 'پرو پارٹنر کے شناختی کارڈ (CNIC)، لائسنس اور گاڑی کی تصاویر')}</li>
                  <li>{tr(lang, 'Push notification tokens & AI chat threads linked to your account', 'نوٹیفکیشن ٹوکنز اور اے آئی چیٹ ہسٹری')}</li>
                </ul>
              </div>

              <div
                className={`rounded-2xl p-4 border space-y-2 ${
                  isDark ? 'bg-[#181A22] border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}
              >
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-500">
                  {tr(lang, 'Limited Retention Policy (Legal / Accounting)', 'محدود قانونی ریکارڈ پالیسی')}
                </p>
                <ul className={`text-xs space-y-1.5 list-disc ps-4 ${bodyColor}`}>
                  <li>
                    {tr(
                      lang,
                      'Completed PKR fare invoice numbers & wallet payout logs may be retained up to 90 days strictly for financial reconciliation, tax compliance, and fraud prevention.',
                      'مکمل شدہ کرایہ انوائس نمبرز اور والٹ ادائیگی کا مالی ریکارڈ قانون، ٹیکس اور فراڈ سے بچاؤ کے لیے زیادہ سے زیادہ 90 دن تک محفوظ رہ سکتا ہے۔'
                    )}
                  </li>
                  <li>
                    {tr(
                      lang,
                      'Pending disputes or unsettled partner wallet balances are settled before final purge.',
                      'اگر کوئی شکایت یا والٹ بیلنس باقی ہو تو حتمی حذف سے قبل اسے کلیئر کیا جاتا ہے۔'
                    )}
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Interactive Deletion Request Form OR Success Confirmation */}
          {submittedRef ? (
            <section className={`rounded-3xl p-6 sm:p-8 text-center space-y-4 border-2 border-emerald-500/60 ${cardBase}`}>
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="space-y-1.5">
                <h2 className={`font-display text-xl sm:text-2xl font-extrabold ${headingColor}`}>
                  {tr(lang, 'Account Deletion Request Submitted', 'اکاؤنٹ ڈیلیٹ کرنے کی درخواست موصول ہو گئی')}
                </h2>
                <p className="font-mono text-sm font-black text-ds-gold">
                  {tr(lang, 'Reference ID:', 'ریفرنس آئی ڈی:')} {submittedRef.id}
                </p>
              </div>
              <p className={`text-sm max-w-lg mx-auto leading-relaxed ${bodyColor}`}>
                {tr(
                  lang,
                  `Our Privacy & Operations team has logged your deletion request. Your PRO RIDER AI account and personal data will be verified and permanently deleted within ${submittedRef.days} business days.`,
                  `آپ کی اکاؤنٹ حذف کرنے کی درخواست درج کر لی گئی ہے۔ تصدیق کے بعد آپ کا پرو رائیڈر اکاؤنٹ اور ذاتی ڈیٹا ${submittedRef.days} کاروباری دنوں میں مستقل طور پر حذف کر دیا جائے گا۔`
                )}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="px-5 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-extrabold cursor-pointer"
                >
                  {tr(lang, 'Return Home', 'ہوم پر واپس جائیں')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedRef(null);
                    setConfirmed(false);
                    setReason('');
                  }}
                  className={`px-5 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                    isDark ? 'border-zinc-700 text-zinc-200' : 'border-zinc-300 text-ds-text'
                  }`}
                >
                  {tr(lang, 'Submit Another Request', 'ایک اور درخواست دیں')}
                </button>
              </div>
            </section>
          ) : (
            <form onSubmit={handleSubmit} className={`rounded-3xl p-6 sm:p-8 space-y-5 ${cardBase}`}>
              <div className="space-y-1">
                <h2 className={`font-display text-lg sm:text-xl font-extrabold ${headingColor}`}>
                  {tr(lang, 'Submit Deletion Request Form', 'اکاؤنٹ حذف کرنے کا فارم پُر کریں')}
                </h2>
                <p className={`text-xs ${mutedColor}`}>
                  {tr(
                    lang,
                    'Enter the email or phone number registered with your PRO RIDER AI account.',
                    'اپنے پرو رائیڈر اکاؤنٹ سے منسلک ای میل یا فون نمبر درج کریں۔'
                  )}
                </p>
              </div>

              {error && (
                <div className="rounded-2xl border border-red-500/40 bg-red-500/10 text-red-500 px-4 py-3 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-2">
                  {tr(lang, 'Which account do you want to delete?', 'آپ کون سا اکاؤنٹ حذف کرنا چاہتے ہیں؟')}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'passenger' as const, label: tr(lang, 'Passenger', 'مسافر اکاؤنٹ') },
                    { id: 'partner' as const, label: tr(lang, 'Pro Partner', 'ڈرائیور پارٹنر') },
                    { id: 'both' as const, label: tr(lang, 'Both Accounts', 'دونوں اکاؤنٹس') },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRole(opt.id)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold transition-colors cursor-pointer ${
                        role === opt.id
                          ? 'bg-ds-gold border-ds-gold text-ds-text'
                          : isDark
                          ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold'
                          : 'bg-zinc-50 border-zinc-200 text-ds-text hover:border-ds-gold'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
                    <UserIcon className="w-3.5 h-3.5 text-ds-gold" />
                    <span>{tr(lang, 'Full Name *', 'مکمل نام *')}</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={tr(lang, 'e.g., Muhammad Ali', 'مثلاً محمد علی')}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
                    <Phone className="w-3.5 h-3.5 text-ds-gold" />
                    <span>{tr(lang, 'Registered Phone Number', 'رجسٹرڈ فون نمبر')}</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 3XX XXXXXXX"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
                  <Mail className="w-3.5 h-3.5 text-ds-gold" />
                  <span>{tr(lang, 'Registered Email Address', 'رجسٹرڈ ای میل ایڈریس')}</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1.5">
                  {tr(lang, 'Reason for Deletion (Optional)', 'وجہ (اختیاری)')}
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={tr(
                    lang,
                    'Share any feedback or notes (optional)...',
                    'اگر کوئی رائے یا تفصیل لکھنا چاہیں (اختیاری)...'
                  )}
                  className={inputCls}
                />
              </div>

              <label
                className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer ${
                  isDark ? 'bg-[#181A22] border-zinc-700' : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#D4A017] shrink-0"
                />
                <span className={`text-xs font-semibold leading-relaxed ${bodyColor}`}>
                  {tr(
                    lang,
                    'I understand that permanent account deletion cannot be undone and will remove my profile, saved locations, active sessions, and partner documents.',
                    'میں سمجھتا ہوں کہ اکاؤنٹ مستقل طور پر حذف ہونے کے بعد واپس بحال نہیں ہو سکے گا اور میرا پروفائل، محفوظ مقامات اور دستاویزات ہٹا دیے جائیں گے۔'
                  )}
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-ds-touch-md px-5 py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>
                  {submitting
                    ? tr(lang, 'Submitting Request...', 'درخواست جمع ہو رہی ہے...')
                    : tr(lang, 'Submit Permanent Account Deletion Request', 'اکاؤنٹ مستقل حذف کرنے کی درخواست بھیجیں')}
                </span>
              </button>
            </form>
          )}

          {/* Direct Support Contact Footer Card */}
          <div className={`rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${cardBase}`}>
            <div className="text-xs space-y-0.5">
              <p className="font-extrabold">
                {tr(lang, 'Direct Privacy & Support Desk', 'پرائیویسی اور سپورٹ رابطہ')}
              </p>
              <p className={`font-mono ${mutedColor}`}>ProRider.pk786@gmail.com</p>
            </div>
            <div className="flex items-center gap-2.5">
              <a
                href="https://wa.me/923125007782"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ds-gold text-ds-text text-xs font-extrabold"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                03125007782
              </a>
              <button
                type="button"
                onClick={() => onNavigate('/privacy')}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                  isDark ? 'border-zinc-700 text-zinc-200' : 'border-zinc-300 text-ds-text'
                }`}
              >
                {tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
