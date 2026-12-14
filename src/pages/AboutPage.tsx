import React from 'react';
import { ArrowRight, PhoneCall, ShieldCheck } from 'lucide-react';
import { BrandLogo, LanguageToggle, ThemeModeToggle } from '../components/BrandMark';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';

interface AboutPageProps {
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ lang, onChangeLang, onNavigate }) => {
  const { isDark } = useTheme();
  const isUr = lang === 'ur';

  const headingColor = isDark ? 'text-white' : 'text-ds-text';
  const bodyColor = isDark ? 'text-zinc-200' : 'text-zinc-800';
  const mutedColor = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const kickerColor = isDark ? 'text-ds-gold-bright' : 'text-[#8C6200]';
  const cardBase = isDark
    ? 'bg-ds-obsidian-soft border border-ds-gold/30 text-white'
    : 'bg-white border border-zinc-200 text-ds-text shadow-[0_1px_3px_rgba(13,13,16,0.05)]';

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
            : 'bg-white/95 border-zinc-200 text-ds-text shadow-[0_1px_4px_rgba(13,13,16,0.04)]'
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
              isDark ? 'text-zinc-200' : 'text-ds-text'
            }`}
          >
            <button
              type="button"
              onClick={() => onNavigate('/website')}
              className="whitespace-nowrap shrink-0 hover:text-ds-gold transition-colors"
            >
              {tr(lang, 'Website', 'ویب سائٹ')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/about')}
              className="whitespace-nowrap shrink-0 text-ds-gold underline underline-offset-8"
            >
              {tr(lang, 'About Us', 'ہمارے بارے میں')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/privacy')}
              className="whitespace-nowrap shrink-0 hover:text-ds-gold transition-colors"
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
              className={`px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-ds-micro sm:text-xs font-extrabold transition-all whitespace-nowrap shrink-0 min-h-ds-touch-sm sm:min-h-ds-touch-sm ${
                isDark
                  ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold-deep text-ds-text'
                  : 'bg-ds-obsidian text-white hover:bg-zinc-800'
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
            <div className="space-y-2">
              <p className={`text-xs font-extrabold uppercase tracking-[0.16em] ${kickerColor}`}>
                {tr(lang, 'About Us · PRO RIDER AI', 'ہمارے بارے میں · PRO RIDER AI')}
              </p>
              <h1
                className={`font-display text-2xl sm:text-4xl font-extrabold tracking-tight ${headingColor} ${
                  isUr ? 'leading-[1.6]' : 'leading-tight'
                }`}
              >
                {tr(lang, 'One Route, Shared Journey, Lower Costs.', 'ایک راستہ، مشترکہ سفر، کم اخراجات۔')}
              </h1>
            </div>

            <div className={`space-y-4 text-sm sm:text-base font-medium leading-relaxed ${bodyColor}`}>
              <p>
                {tr(
                  lang,
                  'PRO RIDER AI is a smart mobility platform connecting people travelling along the same route.',
                  'PRO RIDER AI ایک اسمارٹ موبلٹی پلیٹ فارم ہے جو ایک ہی راستے پر سفر کرنے والے لوگوں کو آپس میں جوڑتا ہے۔'
                )}
              </p>
              <p>
                {tr(
                  lang,
                  'Our goal is to enable multiple passengers to travel together in a single vehicle—reducing individual commute costs, saving fuel, and helping reduce traffic congestion on the roads.',
                  'ہمارا مقصد ایک ہی گاڑی میں متعدد مسافروں کو سفر کی سہولت فراہم کرنا ہے تاکہ انفرادی سفری اخراجات کم ہوں، ایندھن کی بچت ہو اور سڑکوں پر گاڑیوں کا رش کم کرنے میں مدد ملے۔'
                )}
              </p>
              <p>
                {tr(
                  lang,
                  'We connect passengers with verified Pro Partners operating under agreement and provide an organized system for booking, communication, and shared travel through modern technology.',
                  'ہم مسافروں کو معاہدے کے تحت کام کرنے والے تصدیق شدہ Pro Partners کے ساتھ منسلک کرتے ہیں اور جدید ٹیکنالوجی کے ذریعے بکنگ، رابطے اور مشترکہ سفر کا ایک منظم نظام فراہم کرتے ہیں۔'
                )}
              </p>
              <p className={`pt-1 font-bold ${kickerColor}`}>
                {tr(
                  lang,
                  'Our Vision: Better travel, lower costs, and a connected commuting community.',
                  'ہمارا وژن: بہتر سفر، کم اخراجات اور ایک مربوط سفری کمیونٹی۔'
                )}
              </p>
              <p className={`text-xs font-extrabold tracking-wider uppercase ${mutedColor}`}>
                PRO RIDER AI — Smart Travel, Shared Journey.
              </p>
            </div>

            <div className="pt-2 border-t border-zinc-200/20 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/passenger')}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                  isDark
                    ? 'bg-ds-gold text-ds-text hover:bg-ds-gold-soft'
                    : 'bg-ds-obsidian text-white hover:bg-zinc-800'
                }`}
              >
                {tr(lang, 'Book a Ride', 'سواری بُک کریں')}
                <ArrowRight className={`w-4 h-4 ${isUr ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/partner')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors whitespace-nowrap ${
                  isDark
                    ? 'border-ds-gold/60 text-ds-gold-bright hover:bg-ds-gold/10'
                    : 'border-zinc-300 text-ds-text hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Join as Pro Partner', 'پرو پارٹنر بنیں')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/privacy')}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                  isDark
                    ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold'
                    : 'border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-ds-gold" />
                {tr(lang, 'Privacy & Care', 'پرائیویسی اور دیکھ بھال')}
              </button>
              <a
                href="https://wa.me/923125007782"
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-mono font-bold ${
                  isDark
                    ? 'border-zinc-800 text-emerald-400 hover:border-emerald-500/40'
                    : 'border-zinc-200 text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5" />
                03125007782
              </a>
            </div>
          </article>
        </div>
      </main>

      {/* Footer */}
      <footer
        className={`w-full border-t py-6 ${
          isDark ? 'bg-ds-obsidian-deep border-ds-gold/20 text-zinc-400' : 'bg-white border-zinc-200 text-zinc-700'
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
            <button type="button" onClick={() => onNavigate('/website')} className="hover:text-ds-gold">
              {tr(lang, 'Website', 'ویب سائٹ')}
            </button>
            <button type="button" onClick={() => onNavigate('/privacy')} className="hover:text-ds-gold">
              {tr(lang, 'Privacy & Care', 'پرائیویسی اور دیکھ بھال')}
            </button>
            <button type="button" onClick={() => onNavigate('/passenger')} className="hover:text-ds-gold">
              {tr(lang, 'Passenger', 'مسافر')}
            </button>
            <button type="button" onClick={() => onNavigate('/partner')} className="hover:text-ds-gold">
              {tr(lang, 'Pro Partner', 'پرو پارٹنر')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
