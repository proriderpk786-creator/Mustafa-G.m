import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CarFront,
  Compass,
  FileText,
  Fuel,
  Lock,
  MapPin,
  PhoneCall,
  Route,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import fallbackSedanHeroImg from '../assets/images/fleet_premium_1794584050155.jpg';
import heroMobilityImg from '../assets/images/hero_mobility_pakistan_1794584048013.jpg';
import { BrandLogo, LanguageToggle, LuxuryMonogram, PWAInstallButton, ThemeModeToggle } from '../components/BrandMark';
import { useTheme } from '../contexts/ThemeContext';
import { t, tr } from '../i18n/translations';
import type { Language, PublicConfig } from '../types';

interface WelcomePageProps {
  config?: PublicConfig;
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({ config, lang, onChangeLang, onNavigate }) => {
  const { homeLayout, isDark, uiControls } = useTheme();
  const effectiveControls = config?.uiControls || uiControls;
  const customHeroUrl = (effectiveControls.welcomeHeroImageUrl || '').trim();
  const [heroImgStage, setHeroImgStage] = useState<'primary' | 'fallback' | 'failed'>('primary');

  useEffect(() => {
    setHeroImgStage('primary');
  }, [customHeroUrl, effectiveControls.welcomeHeroStyle]);

  const TopBar = (
    <header
      className={`w-full border-b backdrop-blur sticky top-0 z-30 transition-colors ${
        isDark
          ? 'border-[#D4A017]/30 bg-[#0D0D10]/95 text-white'
          : 'border-zinc-200/80 bg-white/95 text-[#0D0D10]'
      }`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        <BrandLogo compact lang={lang} dark={isDark} />
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <ThemeModeToggle lang={lang} dark={isDark} />
          <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
          <PWAInstallButton lang={lang} dark={isDark} compact />
        </div>
      </div>
    </header>
  );

  const FooterBar = (
    <footer
      className={`border-t py-4 px-4 sm:px-6 lg:px-8 transition-colors ${
        isDark
          ? 'border-[#D4A017]/25 bg-[#0A0A0D] text-zinc-300'
          : 'border-zinc-200 bg-[#F8F8FA] text-zinc-700'
      }`}
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-semibold">
        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/about')}
            className={`font-bold ${isDark ? 'text-white hover:text-[#F4C430]' : 'text-[#0D0D10] hover:text-[#B8860B]'}`}
          >
            {tr(lang, 'About Us', 'ہمارے بارے میں')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className={`font-bold ${isDark ? 'text-white hover:text-[#F4C430]' : 'text-[#0D0D10] hover:text-[#B8860B]'}`}
          >
            {tr(lang, 'Privacy & Policy', 'پرائیویسی اور پالیسی')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/delete-account')}
            className={`font-bold ${isDark ? 'text-white hover:text-[#F4C430]' : 'text-[#0D0D10] hover:text-[#B8860B]'}`}
          >
            {tr(lang, 'Delete Account', 'اکاؤنٹ ڈیلیٹ کریں')}
          </button>
          <span aria-hidden="true">·</span>
          <span>{tr(lang, 'PKR (Rs.)', 'روپے (PKR)')}</span>
          {effectiveControls.heroShowWebsiteButton && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('/website')}
                className={`font-bold underline underline-offset-4 ${
                  isDark ? 'text-[#F4C430] hover:text-white' : 'text-[#0D0D10] hover:text-[#B8860B]'
                }`}
              >
                {tr(lang, 'Visit Website', 'ویب سائٹ ملاحظہ کریں')}
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span>{t(lang, 'needHelp')}:</span>
          <a
            href="https://wa.me/923125007782"
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center gap-1.5 font-mono font-bold ${
              isDark ? 'text-[#F4C430] hover:text-white' : 'text-[#0D0D10] hover:text-[#B8860B]'
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5 text-[#D4A017]" />
            03125007782
          </a>
        </div>
      </div>
    </footer>
  );

  const primaryScenicUrl =
    customHeroUrl ||
    (effectiveControls.welcomeHeroStyle === 'poster'
      ? '/assets/aistudio/IMG-20261124-WA0054_20bd63f0.jpg'
      : heroMobilityImg);

  const HeroImageBox = (extraClass = '') => (
    <div
      className={`hero-image-container relative w-full min-h-[210px] sm:min-h-[280px] aspect-[16/10] rounded-2xl sm:rounded-3xl overflow-hidden border border-[#D4A017]/50 bg-[#0D0D10] shadow-lg flex items-center justify-center ${extraClass}`}
    >
      {heroImgStage !== 'failed' ? (
        <img
          src={heroImgStage === 'primary' ? primaryScenicUrl : fallbackSedanHeroImg}
          alt={tr(lang, 'PRO RIDER AI executive sedan in Islamabad', 'پرو رائیڈر اے آئی ایگزیکٹو سیڈان اسلام آباد')}
          onError={() => {
            setHeroImgStage((prev) => (prev === 'primary' ? 'fallback' : 'failed'));
          }}
          className="hero-image-cover absolute inset-0 w-full h-full object-cover object-center"
          loading="eager"
          fetchPriority="high"
          decoding="async"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#18181B] via-[#0D0D10] to-[#1F1A0C] p-6">
          <CarFront className="w-16 h-16 text-[#D4A017]/60" />
        </div>
      )}
    </div>
  );

  // ADMIN POSTER BANNER MODE (Black & Gold Poster Mode inspired by Royal Banner)
  if (homeLayout === 'sovereign' && effectiveControls.welcomeHeroStyle === 'poster') {
    const posterSrc = heroImgStage === 'primary' ? primaryScenicUrl : fallbackSedanHeroImg;

    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className="min-h-[100dvh] w-full flex flex-col bg-[#060608] text-white selection:bg-[#F4C430] selection:text-black"
      >
        {TopBar}

        <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-8 flex flex-col items-center justify-center gap-5">
          <div className="flex flex-col items-center text-center gap-1.5">
            <LuxuryMonogram size="md" />
            <div className="font-display text-lg font-extrabold tracking-widest text-[#F4C430]">
              PRO RIDER <span className="text-white">AI</span>
            </div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-zinc-400">
              {tr(lang, 'PAKISTAN SMART MOBILITY NETWORK', 'پاکستان اسمارٹ موبلٹی نیٹ ورک')}
            </p>
          </div>

          <div className="relative w-full aspect-[16/10] rounded-3xl overflow-hidden border-2 border-[#D4A017]/75 shadow-[0_18px_50px_rgba(212,160,23,0.18)] bg-[#0D0D10]">
            {heroImgStage !== 'failed' ? (
              <img
                src={posterSrc}
                alt={tr(lang, 'PRO RIDER AI Royal Banner', 'پرو رائیڈر اے آئی رائل بینر')}
                onError={() => {
                  setHeroImgStage((prev) => (prev === 'primary' ? 'fallback' : 'failed'));
                }}
                className="w-full h-full object-cover object-center"
                loading="eager"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#0D0D10]">
                <CarFront className="w-16 h-16 text-[#F4C430]" />
              </div>
            )}
            {effectiveControls.heroShowOverlayText && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-4 text-center">
                <p className="font-display text-sm sm:text-base font-extrabold text-[#F4C430] drop-shadow">
                  {tr(lang, 'Your Ride, Your Partner, Your Pakistan', 'آپ کا سفر، آپ کا پارٹنر، آپ کا پاکستان')}
                </p>
              </div>
            )}
          </div>

          {effectiveControls.heroShowServiceTiles && (
            <div className="grid grid-cols-3 gap-2.5 w-full">
              {[
                { icon: MapPin, title: tr(lang, 'Pick & Drop', 'پِک اینڈ ڈراپ') },
                { icon: Users, title: tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ') },
                { icon: Fuel, title: tr(lang, 'Fuel Sharing', 'فیول شیئرنگ') },
              ].map((tile) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.title}
                    type="button"
                    onClick={() => onNavigate('/passenger')}
                    className="rounded-2xl border border-[#D4A017]/55 bg-[#12110E] hover:border-[#F4C430] p-3 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
                  >
                    <Icon className="w-4 h-4 text-[#F4C430]" />
                    <span className="text-[11px] font-bold text-white leading-tight">{tile.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="w-full space-y-3.5">
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem('pr_initial_service');
                sessionStorage.removeItem('pr_initial_mode');
                onNavigate('/passenger');
              }}
              className="w-full min-h-[84px] sm:min-h-[92px] px-5 py-4 rounded-2xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] text-[#0D0D10] shadow-[0_10px_28px_rgba(244,196,48,0.28)] active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-13 h-13 rounded-xl bg-[#0D0D10] text-[#F4C430] flex items-center justify-center shrink-0 shadow-sm">
                  <UserCheck className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight">
                    {tr(lang, 'BOOK RIDE', 'بُک رائیڈ (مسافر)')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-[#0D0D10]/85 leading-snug mt-0.5 truncate">
                    {tr(lang, 'Instant · Pick & Drop · Monthly Package', 'فوری سفر، پِک اینڈ ڈراپ اور ماہانہ پیکیج')}
                  </div>
                </div>
              </div>
              <ArrowRight className={`w-6 h-6 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/partner')}
              className="w-full min-h-[84px] sm:min-h-[92px] px-5 py-4 rounded-2xl bg-[#121217] hover:bg-[#191922] text-white border-2 border-[#D4A017] active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-13 h-13 rounded-xl bg-[#D4A017]/15 border border-[#D4A017]/50 text-[#F4C430] flex items-center justify-center shrink-0">
                  <CarFront className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight text-white">
                    {tr(lang, 'DRIVER · PRO PARTNER', 'ڈرائیور · پرو پارٹنر')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-[#F4C430] leading-snug mt-0.5 truncate">
                    {tr(lang, 'Drive & Earn Daily PKR', 'ڈرائیو کریں اور روزانہ PKR کمائیں')}
                  </div>
                </div>
              </div>
              <ArrowRight className={`w-6 h-6 text-[#F4C430] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {effectiveControls.heroShowWebsiteButton && (
            <button
              type="button"
              onClick={() => onNavigate('/website')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#D4A017]/70 bg-[#12110E] hover:bg-[#D4A017] hover:text-[#0D0D10] text-xs font-extrabold text-[#F4C430] transition-colors"
            >
              <Compass className="w-4 h-4" />
              {tr(lang, 'Visit Website', 'ویب سائٹ ملاحظہ کریں')}
            </button>
          )}
        </main>

        {FooterBar}
      </div>
    );
  }

  // DEFAULT CLEAN ENTRANCE LAYOUT: Simple hero image at entrance + Admin-toggleable tiles/overlay + BOOK RIDE / DRIVER cards
  if (homeLayout === 'sovereign') {
    const scenicSrc = heroImgStage === 'primary' ? primaryScenicUrl : fallbackSedanHeroImg;

    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className={`min-h-[100dvh] w-full flex flex-col transition-colors selection:bg-[#F4C430] selection:text-black ${
          isDark ? 'bg-[#09090C] text-white' : 'bg-[#FBF9F5] text-[#0D0D10]'
        }`}
      >
        {TopBar}

        <main className="flex-1 w-full max-w-md lg:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-12 flex flex-col lg:grid lg:grid-cols-12 lg:items-center justify-between gap-6 lg:gap-12">
          {/* Clean Entrance Hero Image */}
          <div className="w-full lg:col-span-7 space-y-3">
            <div className="relative w-full aspect-[16/10] rounded-2xl sm:rounded-3xl overflow-hidden border border-[#D4A017]/55 bg-[#0D0D10] shadow-[0_14px_38px_rgba(13,13,16,0.12)]">
              {heroImgStage !== 'failed' ? (
                <img
                  src={scenicSrc}
                  alt={tr(lang, 'PRO RIDER AI luxury sedan in Islamabad', 'پرو رائیڈر اے آئی لگژری کار اسلام آباد')}
                  onError={() => {
                    setHeroImgStage((prev) => (prev === 'primary' ? 'fallback' : 'failed'));
                  }}
                  className="w-full h-full object-cover object-center block select-none"
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#14110A] via-[#070709] to-[#120E05] p-6 text-center gap-3">
                  <CarFront className="w-16 h-16 text-[#F4C430]" />
                  <p className="font-display text-2xl font-bold text-[#F4C430]">PRO RIDER AI</p>
                </div>
              )}
              {effectiveControls.heroShowOverlayText && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 text-center">
                  <p className="font-display text-sm sm:text-base font-extrabold text-[#F4C430] drop-shadow">
                    {tr(lang, 'Your Ride, Your Partner, Your Pakistan', 'آپ کا سفر، آپ کا پارٹنر، آپ کا پاکستان')}
                  </p>
                </div>
              )}
            </div>

            {effectiveControls.heroShowServiceTiles && (
              <div className="grid grid-cols-3 gap-2">
                {[
                  { icon: MapPin, title: tr(lang, 'Pick & Drop', 'پِک اینڈ ڈراپ') },
                  { icon: Users, title: tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ') },
                  { icon: Fuel, title: tr(lang, 'Fuel Sharing', 'فیول شیئرنگ') },
                ].map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <button
                      key={tile.title}
                      type="button"
                      onClick={() => onNavigate('/passenger')}
                      className={`rounded-xl border p-2.5 flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                        isDark
                          ? 'bg-[#131419] border-[#D4A017]/40 text-white hover:border-[#F4C430]'
                          : 'bg-white border-[#D4A017]/40 text-[#0D0D10] hover:border-[#D4A017]'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#D4A017]" />
                      <span className="text-[11px] font-bold leading-tight">{tile.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Primary Entrance Action Cards */}
          <div className="w-full lg:col-span-5 flex flex-col gap-3.5 sm:gap-4 mt-auto lg:mt-0">
            <div className="hidden lg:block space-y-1.5 pb-1">
              <p className={`text-xs font-extrabold uppercase tracking-widest ${isDark ? 'text-[#F4C430]' : 'text-[#9A6E08]'}`}>
                {t(lang, 'welcomeSub')}
              </p>
              <h1 className={`font-display text-3xl font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {t(lang, 'welcomeHeading')}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem('pr_initial_service');
                sessionStorage.removeItem('pr_initial_mode');
                onNavigate('/passenger');
              }}
              className="pr-no-recolor pr-ref-primary-btn group w-full min-h-[88px] sm:min-h-[96px] px-4 sm:px-5 py-4 rounded-2xl bg-[#0D0D10] hover:bg-[#17171D] text-white border-2 border-[#D4A017] shadow-[0_12px_30px_rgba(13,13,16,0.2)] active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-[#E5B83B] text-[#0D0D10] flex items-center justify-center shrink-0 shadow-sm">
                  <UserCheck className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase !text-white leading-tight">
                    {tr(lang, 'BOOK RIDE', 'بُک رائیڈ (سواری)')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold !text-[#F4C430] leading-snug mt-0.5 truncate">
                    {tr(lang, 'Book a Ride · Passenger Portal', 'پِک اینڈ ڈراپ یا فوری رائیڈ')}
                  </div>
                </div>
              </div>
              <ArrowRight
                className={`w-6 h-6 text-[#F4C430] shrink-0 transition-transform ${
                  lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/partner')}
              className={`pr-no-recolor group w-full min-h-[88px] sm:min-h-[96px] px-4 sm:px-5 py-4 rounded-2xl border-2 shadow-sm active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer ${
                isDark
                  ? 'bg-[#131419] hover:bg-[#191B22] text-white border-[#D4A017]/60'
                  : 'bg-white hover:bg-[#FFFDF8] text-[#0D0D10] border-[#D4A017]/55'
              }`}
            >
              <div className="flex items-center gap-4 min-w-0">
                <div
                  className={`w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0 ${
                    isDark
                      ? 'bg-[#1B1D24] border-[#D4A017]/40 text-[#F4C430]'
                      : 'bg-[#FAF7F0] border-[#E5DECD] text-[#0D0D10]'
                  }`}
                >
                  <CarFront className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div
                    className={`font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight ${
                      isDark ? 'text-white' : 'text-[#0D0D10]'
                    }`}
                  >
                    {tr(lang, 'DRIVER · PRO PARTNER', 'ڈرائیور · پرو پارٹنر')}
                  </div>
                  <div className={`text-xs sm:text-sm font-bold leading-snug mt-0.5 truncate ${isDark ? 'text-[#F4C430]' : 'text-[#9A6E08]'}`}>
                    {tr(lang, 'Drive & Earn · Pro Partner', 'ڈرائیونگ کریں اور کمائیں')}
                  </div>
                </div>
              </div>
              <ArrowRight
                className={`w-6 h-6 text-[#D4A017] shrink-0 transition-transform ${
                  lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'
                }`}
              />
            </button>

            {effectiveControls.heroShowWebsiteButton && (
              <button
                type="button"
                onClick={() => onNavigate('/website')}
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-xs font-bold transition-colors ${
                  isDark
                    ? 'border-[#D4A017]/35 bg-[#131419] text-[#F4C430] hover:border-[#D4A017]'
                    : 'border-zinc-200 bg-white text-[#0D0D10] hover:border-[#D4A017]'
                }`}
              >
                <Compass className="w-3.5 h-3.5 text-[#D4A017]" />
                {tr(lang, 'Visit Website', 'ویب سائٹ ملاحظہ کریں')}
              </button>
            )}
          </div>
        </main>

        {FooterBar}
      </div>
    );
  }


  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col overflow-x-clip transition-colors ${
        isDark ? 'bg-[#09090C] text-white' : 'bg-[#F8F8FA] text-[#0D0D10]'
      }`}
    >
      {TopBar}

      {/* 1. CLASSIC SPLIT HERO (Original Preserved Design + Full Theme & i18n Support) */}
      {homeLayout === 'classic' && (
        <main className="flex-1 flex items-center">
          <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-stretch">
            <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-center space-y-5 sm:space-y-7">
              <div className="space-y-2 sm:space-y-3">
                <p className={`text-[11px] sm:text-xs font-extrabold tracking-widest uppercase ${isDark ? 'text-[#F4C430]' : 'text-[#9A6E08]'}`}>
                  {t(lang, 'welcomeSub')}
                </p>
                <h1
                  className={`font-display text-3xl sm:text-5xl font-extrabold tracking-tight [text-wrap:balance] ${
                    isDark ? 'text-white' : 'text-[#0D0D10]'
                  } ${lang === 'ur' ? 'leading-[1.6]' : 'leading-[1.15]'}`}
                >
                  {t(lang, 'welcomeHeading')}
                </h1>
                <p className={`text-sm sm:text-base leading-relaxed max-w-xl ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {t(lang, 'welcomeDesc')}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/passenger')}
                  className={`pr-no-recolor group w-full text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm hover:shadow-md flex items-center justify-between gap-4 min-h-[80px] ${
                    isDark
                      ? 'bg-[#171820] text-white border-[#D4A017]/60 hover:border-[#F4C430]'
                      : 'bg-[#0D0D10] text-white border-[#0D0D10] hover:border-[#D4A017]'
                  }`}
                >
                  <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#D4A017] text-[#0D0D10] flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div className="min-w-0 text-start">
                      <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase text-white">
                        {t(lang, 'asPassenger')}
                      </div>
                      <p className="text-xs sm:text-sm text-zinc-200 mt-1 leading-snug">
                        {t(lang, 'asPassengerSub')}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className={`w-6 h-6 text-[#D4A017] shrink-0 transition-transform ${lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('/partner')}
                  className={`pr-no-recolor group w-full text-left rounded-2xl p-5 sm:p-6 border-2 transition-all shadow-sm flex items-center justify-between gap-4 min-h-[88px] sm:min-h-[96px] ${
                    isDark
                      ? 'bg-[#131419] text-white border-[#D4A017]/35 hover:border-[#D4A017]'
                      : 'bg-white text-[#0D0D10] border-zinc-200 hover:border-[#D4A017]'
                  }`}
                >
                  <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                    <div
                      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                        isDark
                          ? 'bg-[#1F212B] border-[#D4A017]/40 text-[#F4C430] group-hover:bg-[#D4A017] group-hover:text-[#0D0D10]'
                          : 'bg-zinc-100 border-zinc-200 text-[#0D0D10] group-hover:bg-[#D4A017] group-hover:text-[#0D0D10]'
                      }`}
                    >
                      <CarFront className="w-6 h-6 sm:w-7 sm:h-7" />
                    </div>
                    <div className="min-w-0 text-start">
                      <div className={`font-display text-xl sm:text-2xl font-black tracking-wide uppercase ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        {t(lang, 'asPartner')}
                      </div>
                      <p className={`text-xs sm:text-sm mt-1 leading-snug ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {t(lang, 'asPartnerSub')}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className={`w-6 h-6 text-[#D4A017] shrink-0 transition-transform ${lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'}`} />
                </button>
              </div>

              <div className={`flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-2 pt-1 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#D4A017]" />
                  {tr(lang, 'Strict Role-Isolated Sessions', 'محفوظ اور علیحدہ مسافر/ڈرائیور سیشن')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{tr(lang, 'Live OpenStreetMap Routing', 'لائیو اسٹریٹ میپ روٹنگ')}</span>
                <span aria-hidden="true">·</span>
                <span>{tr(lang, 'PKR Digital Invoices', 'پاکستانی روپے ڈیجیٹل بلنگ')}</span>
              </div>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-6 flex flex-col justify-center">
              {HeroImageBox('lg:aspect-[16/10] lg:h-full lg:min-h-[440px]')}
            </div>
          </div>
        </main>
      )}



      {/* 3. EDITORIAL SMART MOBILITY SHOWCASE */}
      {homeLayout === 'editorial' && (
        <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-8">
          <div className="text-center space-y-3">
            <h1
              className={`font-display text-3xl sm:text-5xl font-extrabold tracking-tight [text-wrap:balance] ${
                isDark ? 'text-white' : 'text-[#0D0D10]'
              } ${lang === 'ur' ? 'leading-[1.6]' : 'leading-tight'}`}
            >
              {t(lang, 'welcomeHeading')} —{' '}
              <span className="text-[#D4A017]">{tr(lang, 'Pakistan Smart Mobility', 'پاکستان اسمارٹ موبلٹی')}</span>
            </h1>
            <div className={`flex items-center justify-center gap-3 text-xs sm:text-sm font-semibold pt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
              <span className="h-px w-8 sm:w-16 bg-[#D4A017]/50" />
              <span>{t(lang, 'welcomeSub')}</span>
              <span className="h-px w-8 sm:w-16 bg-[#D4A017]/50" />
            </div>
          </div>

          {HeroImageBox('max-h-[360px]')}

          {/* Two Column Structured Grid: For Passengers | For Pro Partners */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div
              className={`rounded-3xl border p-6 space-y-5 shadow-sm transition-colors ${
                isDark ? 'border-[#D4A017]/30 bg-[#131419] text-white' : 'border-zinc-200 bg-white text-[#0D0D10]'
              }`}
            >
              <div className={`flex items-center gap-3 pb-3 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="w-10 h-10 rounded-xl bg-[#D4A017] text-[#0D0D10] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'For Passengers', 'مسافروں کے لیے')}
                </h2>
              </div>
              <div className="space-y-3.5 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Book Pick & Drop', 'پِک اینڈ ڈراپ بُک کریں')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Door-to-door rides on your schedule.', 'اپنے وقت پر گھر سے منزل تک محفوظ سفر۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Users className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Share the ride, split the fare, travel smarter.', 'مشترکہ سفر کریں اور کم کرائے میں بچت پائیں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Fuel className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Fuel Sharing', 'فیول شیئرنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Transparent per-km fuel-cost splitting on every trip.', 'فی کلومیٹر کے حساب سے شفاف پیٹرول شیئرنگ۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CalendarClock className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Monthly Packages', 'ماہانہ پیکیجز')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Affordable office & university plans.', 'دفاتر اور یونیورسٹیوں کے لیے سستے ماہانہ پلان۔')}
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/passenger')}
                className={`pr-no-recolor w-full py-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 min-h-[46px] transition-colors ${
                  isDark
                    ? 'bg-[#D4A017] text-[#0D0D10] hover:bg-[#EAB308]'
                    : 'bg-[#0D0D10] text-white hover:bg-zinc-800'
                }`}
              >
                {t(lang, 'asPassenger')}
                <ArrowRight className={`w-4 h-4 ${isDark ? 'text-[#0D0D10]' : 'text-[#D4A017]'} ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>

            <div
              className={`rounded-3xl border p-6 space-y-5 shadow-sm transition-colors ${
                isDark ? 'border-[#D4A017]/30 bg-[#131419] text-white' : 'border-zinc-200 bg-white text-[#0D0D10]'
              }`}
            >
              <div className={`flex items-center gap-3 pb-3 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="w-10 h-10 rounded-xl bg-[#0D0D10] text-[#D4A017] flex items-center justify-center border border-[#D4A017]/50 shrink-0">
                  <CarFront className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'For Pro Partners', 'ڈرائیورز / پرو پارٹنرز کے لیے')}
                </h2>
              </div>
              <div className="space-y-3.5 text-sm">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Verified Requests', 'تصدیق شدہ بُکنگز')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Receive live verified passenger ride & package requests.', 'تصدیق شدہ مسافروں کی لائیو درخواستیں حاصل کریں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Route className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Smart Routing & Heatmap', 'اسمارٹ روٹنگ اور ہیٹ میپ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Live road routing and high-demand rider clusters.', 'لائیو نقشے پر زیادہ مسافروں والے علاقے دیکھیں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Wallet className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Track PKR Earnings', 'آمدنی اور والٹ ٹریکنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Transparent digital PKR invoicing & fast withdrawals.', 'صاف ڈیجیٹل انوائسز اور آسان ادائیگیاں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Lock className="w-5 h-5 text-[#D4A017] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Privacy Profile & Showcase', 'ڈرائیور پروفائل اور پرائیویسی')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Full control over public vs admin-only photos.', 'اپنی تصاویر کی پبلک یا پرائیویٹ سیٹنگ خود کنٹرول کریں۔')}
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/partner')}
                className="pr-no-recolor w-full py-3.5 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 min-h-[46px] transition-colors"
              >
                {t(lang, 'asPartner')}
                <ArrowRight className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
        </main>
      )}

      {/* 4. EXECUTIVE GOLD SPLASH (Inspired by Upload 182618 / 182727) */}
      {homeLayout === 'executive' && (
        <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-7">
          <div className="pr-preserve-light rounded-3xl overflow-hidden border-2 border-[#D4A017]/60 bg-[#0D0D10] text-white shadow-2xl">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-5 p-6 sm:p-10 flex flex-col justify-between gap-5 bg-gradient-to-br from-[#0D0D10] via-[#171510] to-[#0D0D10]">
                <div className="space-y-3">
                  <p className="text-xs uppercase tracking-widest text-[#F4C430] font-bold">
                    {tr(lang, 'Welcome to PRO RIDER AI', 'پرو رائیڈر اے آئی میں خوش آمدید')}
                  </p>
                  <h1 className={`font-display text-3xl sm:text-4xl font-extrabold text-white ${lang === 'ur' ? 'leading-[1.6]' : 'leading-tight'}`}>
                    {tr(lang, 'Independent, Transparent Mobility', 'آزاد، محفوظ اور شفاف سفری نظام')}
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                    {t(lang, 'welcomeDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('/website')}
                    className="pr-gold-cta pr-no-recolor inline-flex items-center gap-2 px-6 py-3 rounded-full text-xs sm:text-sm font-bold"
                  >
                    {t(lang, 'exploreWebsite')}
                    <ArrowRight className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>
              <div className="lg:col-span-7 relative min-h-[240px] sm:min-h-[320px] aspect-[16/10] lg:aspect-auto bg-[#0D0D10]">
                {heroImgStage !== 'failed' ? (
                  <img
                    src={heroImgStage === 'primary' ? heroMobilityImg : fallbackSedanHeroImg}
                    alt={tr(lang, 'PRO RIDER AI executive sedan in Islamabad', 'پرو رائیڈر اے آئی ایگزیکٹو سیڈان اسلام آباد')}
                    onError={() => {
                      setHeroImgStage((prev) => (prev === 'primary' ? 'fallback' : 'failed'));
                    }}
                    className="hero-image-cover absolute inset-0 w-full h-full object-cover object-center"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#18181B] via-[#0D0D10] to-[#1F1A0C] p-6">
                    <CarFront className="w-16 h-16 text-[#D4A017]/60" />
                  </div>
                )}
                <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/75 via-transparent to-black/20 flex items-end p-5 pointer-events-none">
                  <span className="text-xs font-semibold text-[#F4C430]">
                    {t(lang, 'welcomeSub')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => onNavigate('/passenger')}
              className={`pr-no-recolor group rounded-3xl border-2 p-6 text-center transition-all flex flex-col items-center gap-3 shadow-md ${
                isDark
                  ? 'border-[#D4A017]/40 bg-[#131419] text-white hover:border-[#F4C430]'
                  : 'border-[#D4A017]/50 bg-white text-[#0D0D10] hover:border-[#D4A017]'
              }`}
            >
              <div className="w-15 h-15 rounded-2xl border border-[#D4A017] bg-[#D4A017]/15 text-[#D4A017] flex items-center justify-center">
                <UserCheck className="w-8 h-8" />
              </div>
              <div className="font-display text-xl sm:text-2xl font-black uppercase tracking-wide">{t(lang, 'asPassenger')}</div>
              <p className={`text-xs sm:text-sm max-w-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>{t(lang, 'asPassengerSub')}</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/partner')}
              className={`pr-no-recolor group rounded-3xl border-2 p-6 text-center transition-all flex flex-col items-center gap-3 shadow-md ${
                isDark
                  ? 'border-[#D4A017]/40 bg-[#131419] text-white hover:border-[#F4C430]'
                  : 'border-[#D4A017]/50 bg-white text-[#0D0D10] hover:border-[#D4A017]'
              }`}
            >
              <div className="w-15 h-15 rounded-2xl border border-[#D4A017] bg-[#0D0D10] text-[#D4A017] flex items-center justify-center">
                <CarFront className="w-8 h-8" />
              </div>
              <div className="font-display text-xl sm:text-2xl font-black uppercase tracking-wide">{t(lang, 'asPartner')}</div>
              <p className={`text-xs sm:text-sm max-w-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>{t(lang, 'asPartnerSub')}</p>
            </button>
          </div>

          <div className={`flex flex-wrap items-center justify-center gap-6 text-xs pt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#D4A017]" />
              {tr(lang, 'PKR Digital Invoices', 'ڈیجیٹل انوائسز')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Route className="w-4 h-4 text-[#D4A017]" />
              {tr(lang, 'Live Routing', 'لائیو روٹ ٹریکنگ')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#D4A017]" />
              {tr(lang, 'Strict Role Isolation', 'محفوظ سیشن سیکیورٹی')}
            </span>
          </div>
        </main>
      )}

      {FooterBar}
    </div>
  );
};
