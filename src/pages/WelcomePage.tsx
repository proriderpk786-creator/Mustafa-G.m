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
import { STUDIO_FLEET_IMAGES } from '../config/brandAssets';
import heroMobilityImg from '../assets/images/hero_mobility_pakistan_1794584048013.webp';
const fallbackSedanHeroImg = STUDIO_FLEET_IMAGES.premium;
import { BrandLogo, LanguageToggle, LuxuryMonogram, PWAInstallButton, ThemeModeToggle } from '../components/BrandMark';
import { UnifiedLandingAuth } from '../components/UnifiedLandingAuth';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { t, tr } from '../i18n/translations';
import type { Language, PublicConfig } from '../types';
import { getAnyAuthenticatedPortal, getLastActivePortal, isExplicitlyLoggedOut } from '../utils/api';

interface WelcomePageProps {
  config?: PublicConfig;
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({ config, lang, onChangeLang, onNavigate }) => {
  const { homeLayout, isDark, uiControls } = useTheme();
  const { firebaseUser, authReady } = useFirebase();
  const effectiveControls = config?.uiControls || uiControls;
  const heroPortalEnabled = effectiveControls.heroWelcomePortalEnabled === true && homeLayout !== 'onboarding';
  const customHeroUrl = (effectiveControls.welcomeHeroImageUrl || '').trim();
  const [heroImgStage, setHeroImgStage] = useState<'primary' | 'fallback' | 'failed'>('primary');

  useEffect(() => {
    setHeroImgStage('primary');
  }, [customHeroUrl, effectiveControls.welcomeHeroStyle]);

  useEffect(() => {
    if (isExplicitlyLoggedOut()) return;
    try {
      if (sessionStorage.getItem('pr_browse_welcome') === '1') return;
    } catch {
      // ignore storage errors
    }
    const existingSession = getAnyAuthenticatedPortal();
    if (existingSession) {
      onNavigate(existingSession.portal === 'partner' ? '/partner' : '/passenger');
      return;
    }
    if (authReady && firebaseUser) {
      const preferred = getLastActivePortal() || 'passenger';
      onNavigate(preferred === 'partner' ? '/partner' : '/passenger');
    }
  }, [authReady, firebaseUser, onNavigate]);

  if (!heroPortalEnabled) {
    return (
      <UnifiedLandingAuth
        config={config}
        lang={lang}
        onChangeLang={onChangeLang}
        onNavigate={onNavigate}
      />
    );
  }

  const TopBar = (
    <header
      className={`w-full border-b backdrop-blur sticky top-0 z-30 transition-colors ${
        isDark
          ? 'border-ds-gold/30 bg-ds-obsidian/95 text-white'
          : 'border-zinc-200/80 bg-white/95 text-ds-text'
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
          ? 'border-ds-gold/25 bg-ds-obsidian-deep text-zinc-300'
          : 'border-zinc-200 bg-ds-canvas-soft text-zinc-700'
      }`}
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-semibold">
        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/about')}
            className={`font-bold ${isDark ? 'text-white hover:text-ds-gold-bright' : 'text-ds-text hover:text-ds-gold-deep'}`}
          >
            {tr(lang, 'About Us', 'ہمارے بارے میں')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className={`font-bold ${isDark ? 'text-white hover:text-ds-gold-bright' : 'text-ds-text hover:text-ds-gold-deep'}`}
          >
            {tr(lang, 'Privacy & Policy', 'پرائیویسی اور پالیسی')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/delete-account')}
            className={`font-bold ${isDark ? 'text-white hover:text-ds-gold-bright' : 'text-ds-text hover:text-ds-gold-deep'}`}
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
                  isDark ? 'text-ds-gold-bright hover:text-white' : 'text-ds-text hover:text-ds-gold-deep'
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
              isDark ? 'text-ds-gold-bright hover:text-white' : 'text-ds-text hover:text-ds-gold-deep'
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5 text-ds-gold" />
            03125007782
          </a>
        </div>
      </div>
    </footer>
  );

  const primaryScenicUrl =
    customHeroUrl ||
    (effectiveControls.welcomeHeroStyle === 'poster'
      ? fallbackSedanHeroImg
      : heroMobilityImg);

  const HeroImageBox = (extraClass = '') => (
    <div
      className={`hero-image-container relative w-full min-h-[13.125rem] sm:min-h-[17.5rem] aspect-[16/10] rounded-2xl sm:rounded-3xl overflow-hidden border border-ds-gold/50 bg-ds-obsidian shadow-lg flex items-center justify-center ${extraClass}`}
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
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#18181B] via-ds-obsidian to-[#1F1A0C] p-6">
          <CarFront className="w-16 h-16 text-ds-gold/60" />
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
        className="min-h-[100dvh] w-full flex flex-col bg-[#060608] text-white selection:bg-ds-gold-bright selection:text-black"
      >
        {TopBar}

        <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-8 flex flex-col items-center justify-center gap-5">
          <div className="flex flex-col items-center text-center gap-1.5">
            <LuxuryMonogram size="md" />
            <div className="font-display text-lg font-extrabold tracking-widest text-ds-gold-bright">
              PRO RIDER <span className="text-white">AI</span>
            </div>
            <p className="text-ds-2xs font-bold uppercase tracking-[0.24em] text-zinc-400">
              {tr(lang, 'PAKISTAN SMART MOBILITY NETWORK', 'پاکستان اسمارٹ موبلٹی نیٹ ورک')}
            </p>
          </div>

          <div className="relative w-full aspect-[16/10] rounded-3xl overflow-hidden border-2 border-ds-gold/75 shadow-[0_18px_50px_rgba(212,160,23,0.18)] bg-ds-obsidian">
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
              <div className="w-full h-full flex items-center justify-center bg-ds-obsidian">
                <CarFront className="w-16 h-16 text-ds-gold-bright" />
              </div>
            )}
            {effectiveControls.heroShowOverlayText && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-4 text-center">
                <p className="font-display text-sm sm:text-base font-extrabold text-ds-gold-bright drop-shadow">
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
                    className="rounded-2xl border border-ds-gold/55 bg-[#12110E] hover:border-ds-gold-bright p-3 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
                  >
                    <Icon className="w-4 h-4 text-ds-gold-bright" />
                    <span className="text-ds-micro font-bold text-white leading-tight">{tile.title}</span>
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
              className="w-full min-h-[5.25rem] sm:min-h-[5.75rem] px-5 py-4 rounded-2xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text shadow-[0_10px_28px_rgba(244,196,48,0.28)] active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-13 h-13 rounded-xl bg-ds-obsidian text-ds-gold-bright flex items-center justify-center shrink-0 shadow-sm">
                  <UserCheck className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight">
                    {tr(lang, 'BOOK RIDE', 'بُک رائیڈ (مسافر)')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-ds-text/85 leading-snug mt-0.5 truncate">
                    {tr(lang, 'Instant · Pick & Drop · Monthly Package', 'فوری سفر، پِک اینڈ ڈراپ اور ماہانہ پیکیج')}
                  </div>
                </div>
              </div>
              <ArrowRight className={`w-6 h-6 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/partner')}
              className="w-full min-h-[5.25rem] sm:min-h-[5.75rem] px-5 py-4 rounded-2xl bg-ds-obsidian-soft hover:bg-[#191922] text-white border-2 border-ds-gold active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-13 h-13 rounded-xl bg-ds-gold/15 border border-ds-gold/50 text-ds-gold-bright flex items-center justify-center shrink-0">
                  <CarFront className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight text-white">
                    {tr(lang, 'DRIVER · PRO PARTNER', 'ڈرائیور · پرو پارٹنر')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-ds-gold-bright leading-snug mt-0.5 truncate">
                    {tr(lang, 'Drive & Earn Daily PKR', 'ڈرائیو کریں اور روزانہ PKR کمائیں')}
                  </div>
                </div>
              </div>
              <ArrowRight className={`w-6 h-6 text-ds-gold-bright shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {effectiveControls.heroShowWebsiteButton && (
            <button
              type="button"
              onClick={() => onNavigate('/website')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-ds-gold/70 bg-[#12110E] hover:bg-ds-gold hover:text-ds-text text-xs font-extrabold text-ds-gold-bright transition-colors"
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
        className={`min-h-[100dvh] w-full flex flex-col transition-colors selection:bg-ds-gold-bright selection:text-black ${
          isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-surface-warm text-ds-text'
        }`}
      >
        {TopBar}

        <main className="flex-1 w-full max-w-md lg:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-12 flex flex-col lg:grid lg:grid-cols-12 lg:items-center justify-between gap-6 lg:gap-12">
          {/* Clean Entrance Hero Image */}
          <div className="w-full lg:col-span-7 space-y-3">
            <div className="relative w-full aspect-[16/10] rounded-2xl sm:rounded-3xl overflow-hidden border border-ds-gold/55 bg-ds-obsidian shadow-[0_14px_38px_rgba(13,13,16,0.12)]">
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
                  <CarFront className="w-16 h-16 text-ds-gold-bright" />
                  <p className="font-display text-2xl font-bold text-ds-gold-bright">PRO RIDER AI</p>
                </div>
              )}
              {effectiveControls.heroShowOverlayText && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 text-center">
                  <p className="font-display text-sm sm:text-base font-extrabold text-ds-gold-bright drop-shadow">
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
                          ? 'bg-ds-obsidian-soft border-ds-gold/40 text-white hover:border-ds-gold-bright'
                          : 'bg-white border-ds-gold/40 text-ds-text hover:border-ds-gold'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-ds-gold" />
                      <span className="text-ds-micro font-bold leading-tight">{tile.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Primary Entrance Action Cards */}
          <div className="w-full lg:col-span-5 flex flex-col gap-3.5 sm:gap-4 mt-auto lg:mt-0">
            <div className="hidden lg:block space-y-1.5 pb-1">
              <p className={`text-xs font-extrabold uppercase tracking-widest ${isDark ? 'text-ds-gold-bright' : 'text-ds-gold-dark'}`}>
                {t(lang, 'welcomeSub')}
              </p>
              <h1 className={`font-display text-3xl font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-ds-text'}`}>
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
              className="pr-no-recolor pr-ref-primary-btn group w-full min-h-[5.5rem] sm:min-h-[6rem] px-4 sm:px-5 py-4 rounded-2xl bg-ds-obsidian hover:bg-[#17171D] text-white border-2 border-ds-gold shadow-[0_12px_30px_rgba(13,13,16,0.2)] active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-ds-gold-soft text-ds-text flex items-center justify-center shrink-0 shadow-sm">
                  <UserCheck className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div className="font-display text-xl sm:text-2xl font-black tracking-wide uppercase !text-white leading-tight">
                    {tr(lang, 'BOOK RIDE', 'بُک رائیڈ (سواری)')}
                  </div>
                  <div className="text-xs sm:text-sm font-bold !text-ds-gold-bright leading-snug mt-0.5 truncate">
                    {tr(lang, 'Book a Ride · Passenger Portal', 'پِک اینڈ ڈراپ یا فوری رائیڈ')}
                  </div>
                </div>
              </div>
              <ArrowRight
                className={`w-6 h-6 text-ds-gold-bright shrink-0 transition-transform ${
                  lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/partner')}
              className={`pr-no-recolor group w-full min-h-[5.5rem] sm:min-h-[6rem] px-4 sm:px-5 py-4 rounded-2xl border-2 shadow-sm active:scale-[0.985] transition-all flex items-center justify-between gap-3.5 cursor-pointer ${
                isDark
                  ? 'bg-ds-obsidian-soft hover:bg-[#191B22] text-white border-ds-gold/60'
                  : 'bg-white hover:bg-ds-surface-warm text-ds-text border-ds-gold/55'
              }`}
            >
              <div className="flex items-center gap-4 min-w-0">
                <div
                  className={`w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0 ${
                    isDark
                      ? 'bg-ds-obsidian-elevated border-ds-gold/40 text-ds-gold-bright'
                      : 'bg-ds-surface-warm border-ds-border-warm text-ds-text'
                  }`}
                >
                  <CarFront className="w-7 h-7" />
                </div>
                <div className="text-start min-w-0">
                  <div
                    className={`font-display text-xl sm:text-2xl font-black tracking-wide uppercase leading-tight ${
                      isDark ? 'text-white' : 'text-ds-text'
                    }`}
                  >
                    {tr(lang, 'DRIVER · PRO PARTNER', 'ڈرائیور · پرو پارٹنر')}
                  </div>
                  <div className={`text-xs sm:text-sm font-bold leading-snug mt-0.5 truncate ${isDark ? 'text-ds-gold-bright' : 'text-ds-gold-dark'}`}>
                    {tr(lang, 'Drive & Earn · Pro Partner', 'ڈرائیونگ کریں اور کمائیں')}
                  </div>
                </div>
              </div>
              <ArrowRight
                className={`w-6 h-6 text-ds-gold shrink-0 transition-transform ${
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
                    ? 'border-ds-gold/35 bg-ds-obsidian-soft text-ds-gold-bright hover:border-ds-gold'
                    : 'border-zinc-200 bg-white text-ds-text hover:border-ds-gold'
                }`}
              >
                <Compass className="w-3.5 h-3.5 text-ds-gold" />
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
        isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-canvas-soft text-ds-text'
      }`}
    >
      {TopBar}

      {/* 1. CLASSIC SPLIT HERO (Original Preserved Design + Full Theme & i18n Support) */}
      {homeLayout === 'classic' && (
        <main className="flex-1 flex items-center">
          <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-stretch">
            <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-center space-y-5 sm:space-y-7">
              <div className="space-y-2 sm:space-y-3">
                <p className={`text-ds-micro sm:text-xs font-extrabold tracking-widest uppercase ${isDark ? 'text-ds-gold-bright' : 'text-ds-gold-dark'}`}>
                  {t(lang, 'welcomeSub')}
                </p>
                <h1
                  className={`font-display text-3xl sm:text-5xl font-extrabold tracking-tight [text-wrap:balance] ${
                    isDark ? 'text-white' : 'text-ds-text'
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
                  className={`pr-no-recolor group w-full text-left rounded-2xl p-4 sm:p-5 border transition-all shadow-sm hover:shadow-md flex items-center justify-between gap-4 min-h-[5rem] ${
                    isDark
                      ? 'bg-[#171820] text-white border-ds-gold/60 hover:border-ds-gold-bright'
                      : 'bg-ds-obsidian text-white border-ds-obsidian hover:border-ds-gold'
                  }`}
                >
                  <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-ds-gold text-ds-text flex items-center justify-center shrink-0">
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
                  <ArrowRight className={`w-6 h-6 text-ds-gold shrink-0 transition-transform ${lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('/partner')}
                  className={`pr-no-recolor group w-full text-left rounded-2xl p-5 sm:p-6 border-2 transition-all shadow-sm flex items-center justify-between gap-4 min-h-[5.5rem] sm:min-h-[6rem] ${
                    isDark
                      ? 'bg-ds-obsidian-soft text-white border-ds-gold/35 hover:border-ds-gold'
                      : 'bg-white text-ds-text border-zinc-200 hover:border-ds-gold'
                  }`}
                >
                  <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                    <div
                      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                        isDark
                          ? 'bg-[#1F212B] border-ds-gold/40 text-ds-gold-bright group-hover:bg-ds-gold group-hover:text-ds-text'
                          : 'bg-zinc-100 border-zinc-200 text-ds-text group-hover:bg-ds-gold group-hover:text-ds-text'
                      }`}
                    >
                      <CarFront className="w-6 h-6 sm:w-7 sm:h-7" />
                    </div>
                    <div className="min-w-0 text-start">
                      <div className={`font-display text-xl sm:text-2xl font-black tracking-wide uppercase ${isDark ? 'text-white' : 'text-ds-text'}`}>
                        {t(lang, 'asPartner')}
                      </div>
                      <p className={`text-xs sm:text-sm mt-1 leading-snug ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {t(lang, 'asPartnerSub')}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className={`w-6 h-6 text-ds-gold shrink-0 transition-transform ${lang === 'ur' ? 'rotate-180 group-hover:-translate-x-1' : 'group-hover:translate-x-1'}`} />
                </button>
              </div>

              <div className={`flex flex-wrap items-center gap-x-4 sm:gap-x-6 gap-y-2 pt-1 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-ds-gold" />
                  {tr(lang, 'Strict Role-Isolated Sessions', 'محفوظ اور علیحدہ مسافر/ڈرائیور سیشن')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{tr(lang, 'Live Google Maps Routing', 'لائیو گوگل میپس روٹنگ')}</span>
                <span aria-hidden="true">·</span>
                <span>{tr(lang, 'PKR Digital Invoices', 'پاکستانی روپے ڈیجیٹل بلنگ')}</span>
              </div>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-6 flex flex-col justify-center">
              {HeroImageBox('lg:aspect-[16/10] lg:h-full lg:min-h-[27.5rem]')}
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
                isDark ? 'text-white' : 'text-ds-text'
              } ${lang === 'ur' ? 'leading-[1.6]' : 'leading-tight'}`}
            >
              {t(lang, 'welcomeHeading')} —{' '}
              <span className="text-ds-gold">{tr(lang, 'Pakistan Smart Mobility', 'پاکستان اسمارٹ موبلٹی')}</span>
            </h1>
            <div className={`flex items-center justify-center gap-3 text-xs sm:text-sm font-semibold pt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
              <span className="h-px w-8 sm:w-16 bg-ds-gold/50" />
              <span>{t(lang, 'welcomeSub')}</span>
              <span className="h-px w-8 sm:w-16 bg-ds-gold/50" />
            </div>
          </div>

          {HeroImageBox('max-h-[22.5rem]')}

          {/* Two Column Structured Grid: For Passengers | For Pro Partners */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div
              className={`rounded-3xl border p-6 space-y-5 shadow-sm transition-colors ${
                isDark ? 'border-ds-gold/30 bg-ds-obsidian-soft text-white' : 'border-zinc-200 bg-white text-ds-text'
              }`}
            >
              <div className={`flex items-center gap-3 pb-3 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="w-10 h-10 rounded-xl bg-ds-gold text-ds-text flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'For Passengers', 'مسافروں کے لیے')}
                </h2>
              </div>
              <div className="space-y-3.5 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Book Pick & Drop', 'پِک اینڈ ڈراپ بُک کریں')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Door-to-door rides on your schedule.', 'اپنے وقت پر گھر سے منزل تک محفوظ سفر۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Users className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Share the ride, split the fare, travel smarter.', 'مشترکہ سفر کریں اور کم کرائے میں بچت پائیں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Fuel className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Fuel Sharing', 'فیول شیئرنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Transparent per-km fuel-cost splitting on every trip.', 'فی کلومیٹر کے حساب سے شفاف پیٹرول شیئرنگ۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CalendarClock className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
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
                className={`pr-no-recolor w-full py-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 min-h-ds-touch-md transition-colors ${
                  isDark
                    ? 'bg-ds-gold text-ds-text hover:bg-ds-gold-soft'
                    : 'bg-ds-obsidian text-white hover:bg-zinc-800'
                }`}
              >
                {t(lang, 'asPassenger')}
                <ArrowRight className={`w-4 h-4 ${isDark ? 'text-ds-text' : 'text-ds-gold'} ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>

            <div
              className={`rounded-3xl border p-6 space-y-5 shadow-sm transition-colors ${
                isDark ? 'border-ds-gold/30 bg-ds-obsidian-soft text-white' : 'border-zinc-200 bg-white text-ds-text'
              }`}
            >
              <div className={`flex items-center gap-3 pb-3 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="w-10 h-10 rounded-xl bg-ds-obsidian text-ds-gold flex items-center justify-center border border-ds-gold/50 shrink-0">
                  <CarFront className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'For Pro Partners', 'ڈرائیورز / پرو پارٹنرز کے لیے')}
                </h2>
              </div>
              <div className="space-y-3.5 text-sm">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Verified Requests', 'تصدیق شدہ بُکنگز')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Receive live verified passenger ride & package requests.', 'تصدیق شدہ مسافروں کی لائیو درخواستیں حاصل کریں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Route className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Smart Routing & Heatmap', 'اسمارٹ روٹنگ اور ہیٹ میپ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Live road routing and high-demand rider clusters.', 'لائیو نقشے پر زیادہ مسافروں والے علاقے دیکھیں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Wallet className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{tr(lang, 'Track PKR Earnings', 'آمدنی اور والٹ ٹریکنگ')}</div>
                    <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Transparent digital PKR invoicing & fast withdrawals.', 'صاف ڈیجیٹل انوائسز اور آسان ادائیگیاں۔')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Lock className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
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
                className="pr-no-recolor w-full py-3.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-bold text-xs sm:text-sm flex items-center justify-center gap-2 min-h-ds-touch-md transition-colors"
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
          <div className="pr-preserve-light rounded-3xl overflow-hidden border-2 border-ds-gold/60 bg-ds-obsidian text-white shadow-2xl">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-5 p-6 sm:p-10 flex flex-col justify-between gap-5 bg-gradient-to-br from-ds-obsidian via-[#171510] to-ds-obsidian">
                <div className="space-y-3">
                  <p className="text-xs uppercase tracking-widest text-ds-gold-bright font-bold">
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
              <div className="lg:col-span-7 relative min-h-[15rem] sm:min-h-[20rem] aspect-[16/10] lg:aspect-auto bg-ds-obsidian">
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
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#18181B] via-ds-obsidian to-[#1F1A0C] p-6">
                    <CarFront className="w-16 h-16 text-ds-gold/60" />
                  </div>
                )}
                <div className="absolute inset-0 z-10 bg-gradient-to-t from-black/75 via-transparent to-black/20 flex items-end p-5 pointer-events-none">
                  <span className="text-xs font-semibold text-ds-gold-bright">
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
                  ? 'border-ds-gold/40 bg-ds-obsidian-soft text-white hover:border-ds-gold-bright'
                  : 'border-ds-gold/50 bg-white text-ds-text hover:border-ds-gold'
              }`}
            >
              <div className="w-15 h-15 rounded-2xl border border-ds-gold bg-ds-gold/15 text-ds-gold flex items-center justify-center">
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
                  ? 'border-ds-gold/40 bg-ds-obsidian-soft text-white hover:border-ds-gold-bright'
                  : 'border-ds-gold/50 bg-white text-ds-text hover:border-ds-gold'
              }`}
            >
              <div className="w-15 h-15 rounded-2xl border border-ds-gold bg-ds-obsidian text-ds-gold flex items-center justify-center">
                <CarFront className="w-8 h-8" />
              </div>
              <div className="font-display text-xl sm:text-2xl font-black uppercase tracking-wide">{t(lang, 'asPartner')}</div>
              <p className={`text-xs sm:text-sm max-w-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>{t(lang, 'asPartnerSub')}</p>
            </button>
          </div>

          <div className={`flex flex-wrap items-center justify-center gap-6 text-xs pt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'PKR Digital Invoices', 'ڈیجیٹل انوائسز')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Route className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'Live Routing', 'لائیو روٹ ٹریکنگ')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'Strict Role Isolation', 'محفوظ سیشن سیکیورٹی')}
            </span>
          </div>
        </main>
      )}

      {FooterBar}
    </div>
  );
};
