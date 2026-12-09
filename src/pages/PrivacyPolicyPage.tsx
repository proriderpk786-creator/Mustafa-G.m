import React from 'react';
import { PhoneCall, ShieldCheck, Trash2 } from 'lucide-react';
import { BrandLogo, LanguageToggle, ThemeModeToggle } from '../components/BrandMark';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

interface PrivacyPolicyPageProps {
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({
  lang,
  onChangeLang,
  onNavigate,
}) => {
  const { isDark } = useTheme();
  const isUr = lang === 'ur';

  const headingColor = isDark ? 'text-white' : 'text-[#0D0D10]';
  const bodyColor = isDark ? 'text-zinc-200' : 'text-zinc-800';
  const mutedColor = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const kickerColor = isDark ? 'text-[#F4C430]' : 'text-[#8C6200]';
  const cardBase = isDark
    ? 'bg-[#131419] border border-[#D4A017]/30 text-white'
    : 'bg-white border border-zinc-200 text-[#0D0D10] shadow-[0_1px_3px_rgba(13,13,16,0.05)]';

  return (
    <div
      dir={isUr ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col transition-colors duration-200 ${
        isDark ? 'bg-[#08080B] text-white' : 'bg-[#F8F8FA] text-[#0D0D10]'
      }`}
    >
      {/* Top Navbar */}
      <header
        className={`sticky top-0 z-30 backdrop-blur-md border-b ${
          isDark
            ? 'bg-[#0D0D10]/95 border-[#D4A017]/30 text-white'
            : 'bg-white/95 border-zinc-200 text-[#0D0D10] shadow-[0_1px_4px_rgba(13,13,16,0.04)]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-6">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="shrink-0 flex items-center whitespace-nowrap"
          >
            <BrandLogo compact lang={lang} dark={isDark} />
          </button>

          <nav
            className={`hidden md:flex items-center gap-6 text-sm font-extrabold ${
              isDark ? 'text-zinc-200' : 'text-[#0D0D10]'
            }`}
          >
            <button
              type="button"
              onClick={() => onNavigate('/website')}
              className="whitespace-nowrap shrink-0 hover:text-[#D4A017] transition-colors"
            >
              {tr(lang, 'Website', 'ویب سائٹ')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/about')}
              className="whitespace-nowrap shrink-0 hover:text-[#D4A017] transition-colors"
            >
              {tr(lang, 'About Us', 'ہمارے بارے میں')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/privacy')}
              className="whitespace-nowrap shrink-0 text-[#D4A017] underline underline-offset-8"
            >
              {tr(lang, 'Privacy & Care', 'پرائیویسی اور دیکھ بھال')}
            </button>
          </nav>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <ThemeModeToggle dark={isDark} lang={lang} />
            <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
            <button
              type="button"
              onClick={() => onNavigate('/passenger')}
              className={`px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all whitespace-nowrap shrink-0 min-h-[34px] sm:min-h-[38px] ${
                isDark
                  ? 'bg-gradient-to-r from-[#F4C430] to-[#B8860B] text-[#0D0D10]'
                  : 'bg-[#0D0D10] text-white hover:bg-zinc-800'
              }`}
            >
              {tr(lang, 'Book a Ride', 'سواری بُک کریں')}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center py-10 sm:py-16">
        <div className="max-w-3xl mx-auto w-full px-4 sm:px-6">
          <article className={`rounded-3xl p-6 sm:p-10 space-y-6 ${cardBase}`}>
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isDark
                    ? 'bg-[#1D1F27] text-[#F4C430] border border-[#D4A017]/30'
                    : 'bg-[#0D0D10] text-[#F4C430]'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className={`text-xs font-extrabold uppercase tracking-[0.16em] ${kickerColor}`}>
                  {tr(lang, 'PRO RIDER AI · Privacy & Care', 'PRO RIDER AI · پرائیویسی اور صارفین کی دیکھ بھال')}
                </p>
                <h1
                  className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight ${headingColor} ${
                    isUr ? 'leading-[1.6]' : 'leading-tight'
                  }`}
                >
                  {tr(lang, 'Privacy & Customer Care', 'پرائیویسی اور صارفین کی دیکھ بھال')}
                </h1>
              </div>
            </div>

            <div className={`space-y-4 text-sm sm:text-base font-medium leading-relaxed ${bodyColor}`}>
              <p>
                {tr(
                  lang,
                  'At PRO RIDER AI, your personal information and privacy matter.',
                  'PRO RIDER AI میں آپ کی معلومات اور پرائیویسی کو اہمیت دی جاتی ہے۔'
                )}
              </p>
              <p>
                {tr(
                  lang,
                  'The basic information, account, booking, and essential location details you provide are used solely to deliver platform services in an organized manner.',
                  'آپ کی فراہم کردہ بنیادی معلومات، اکاؤنٹ، بکنگ اور ضروری لوکیشن کی تفصیلات پلیٹ فارم کی خدمات کو منظم انداز میں فراہم کرنے کے لیے استعمال ہوتی ہیں۔'
                )}
              </p>
              <p>
                {tr(
                  lang,
                  'We strive to connect you with verified Pro Partners and provide an easy, structured, and better travel experience from booking to journey.',
                  'ہماری کوشش ہے کہ آپ کو تصدیق شدہ Pro Partners کے ساتھ منسلک کیا جائے اور بکنگ سے سفر تک ایک آسان، منظم اور بہتر سفری تجربہ فراہم کیا جائے۔'
                )}
              </p>
              <p>
                {tr(
                  lang,
                  'We consider the confidentiality and care of user information an essential part of our service.',
                  'ہم صارفین کی معلومات کی رازداری اور دیکھ بھال کو اپنی سروس کا اہم حصہ سمجھتے ہیں۔'
                )}
              </p>
              <p className={`text-xs font-semibold pt-1 ${mutedColor}`}>
                {tr(
                  lang,
                  'PRO RIDER AI operates as a mobility platform connecting passengers with independent Pro Partners under agreement. Live location is used strictly for active ride coordination.',
                  'PRO RIDER AI ایک رائیڈ ہیلنگ پلیٹ فارم ہے جو مسافروں اور معاہدے کے تحت کام کرنے والے آزاد Pro Partners کو آپس میں جوڑتا ہے۔ لوکیشن صرف رائیڈ کی رابطہ کاری کے لیے استعمال ہوتی ہے۔'
                )}
              </p>
              <p className={`text-xs font-extrabold tracking-wider uppercase ${kickerColor}`}>
                PRO RIDER AI — Smart Travel, Shared Journey.
              </p>
            </div>

            {/* Account & Data Deletion Section (Play Store Compliance) */}
            <div
              className={`rounded-2xl p-5 border space-y-3 ${
                isDark
                  ? 'bg-[#181920] border-[#D4A017]/35'
                  : 'bg-[#FAF8F2] border-[#D4A017]/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className={`font-display text-base sm:text-lg font-extrabold ${headingColor}`}>
                    {tr(lang, 'Account & Data Deletion', 'اکاؤنٹ اور ڈیٹا حذف کرنے کا طریقہ')}
                  </h2>
                  <p className={`text-xs leading-relaxed ${bodyColor}`}>
                    {tr(
                      lang,
                      'You can request permanent deletion of your PRO RIDER AI Passenger or Pro Partner account and personal data (profile, saved locations, CNIC/vehicle documents) at any time via our dedicated deletion portal.',
                      'آپ کسی بھی وقت اپنے PRO RIDER AI مسافر یا پرو پارٹنر اکاؤنٹ اور ذاتی ڈیٹا (پروفائل، محفوظ مقامات، شناختی کارڈ اور گاڑی کے کاغذات) کو مستقل حذف کرنے کی درخواست دے سکتے ہیں۔'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/delete-account')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {tr(lang, 'Request Account Deletion', 'اکاؤنٹ ڈیلیٹ کرنے کی درخواست')}
                </button>
              </div>
              <p className={`text-[11px] font-mono ${mutedColor}`}>
                {tr(lang, 'Public Deletion URL Path:', 'پبلک ڈیلیشن لنک:')} /delete-account
              </p>
            </div>

            <div className="pt-4 border-t border-zinc-200/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="https://wa.me/923125007782"
                  target="_blank"
                  rel="noreferrer"
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold ${
                    isDark ? 'bg-[#D4A017] text-[#0D0D10]' : 'bg-[#0D0D10] text-white'
                  }`}
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  03125007782
                </a>
                <span className={`font-mono text-xs ${mutedColor}`}>
                  ProRider.pk786@gmail.com
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/about')}
                className={`px-4 py-2 rounded-xl border text-xs font-bold transition-colors ${
                  isDark
                    ? 'border-zinc-700 text-zinc-200 hover:border-[#D4A017]'
                    : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'About Us', 'ہمارے بارے میں')}
              </button>
            </div>
          </article>
        </div>
      </main>

      {/* Footer */}
      <footer
        className={`w-full border-t py-6 ${
          isDark ? 'bg-[#08080B] border-[#D4A017]/20 text-zinc-400' : 'bg-white border-zinc-200 text-zinc-700'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo compact lang={lang} dark={isDark} />
            <span className={`text-xs font-semibold ${mutedColor}`}>
              PRO RIDER AI — Smart Travel, Shared Journey.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-extrabold">
            <button type="button" onClick={() => onNavigate('/website')} className="hover:text-[#D4A017]">
              {tr(lang, 'Website', 'ویب سائٹ')}
            </button>
            <button type="button" onClick={() => onNavigate('/about')} className="hover:text-[#D4A017]">
              {tr(lang, 'About Us', 'ہمارے بارے میں')}
            </button>
            <button type="button" onClick={() => onNavigate('/passenger')} className="hover:text-[#D4A017]">
              {tr(lang, 'Passenger', 'مسافر')}
            </button>
            <button type="button" onClick={() => onNavigate('/partner')} className="hover:text-[#D4A017]">
              {tr(lang, 'Pro Partner', 'پرو پارٹنر')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
