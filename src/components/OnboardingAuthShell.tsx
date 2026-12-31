import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { CLASSIC_HOME_VISUALS } from '../config/brandAssets';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language } from '../types';
import {
  BrandWordmark,
  LanguageToggle,
  LuxuryMonogram,
  OFFICIAL_BRAND_LOGO,
} from './BrandMark';
import editorialFairRidesImg from '../assets/images/editorial_fair_rides_1797266254677.webp';
import editorialSafetyShieldImg from '../assets/images/editorial_safety_shield_1797266254915.webp';

const EDITORIAL_SLIDES: OnboardingSlide[] = [
  {
    id: 101,
    image: editorialFairRidesImg,
    titleEn: 'Your app for fair rides',
    titleUr: 'منصفانہ کرایوں کی آپ کی ایپ',
    descEn: 'Offer your fare. Choose the ride that suits you.',
    descUr: 'اپنا کرایہ تجویز کریں۔ اپنی پسند کی رائیڈ منتخب کریں۔',
  },
  {
    id: 102,
    image: editorialSafetyShieldImg,
    titleEn: 'Your safety is our priority',
    titleUr: 'آپ کی حفاظت ہماری اولین ترجیح',
    descEn: 'Only verified Pro Partners. Choose by rating and vehicle.',
    descUr: 'صرف تصدیق شدہ پرو پارٹنرز۔ ریٹنگ اور گاڑی دیکھ کر انتخاب کریں۔',
  },
];

interface OnboardingSlide {
  id: number;
  image: string;
  titleEn: string;
  titleUr: string;
  descEn: string;
  descUr: string;
}

export interface OnboardingAuthShellProps {
  variant?: 'pro-obsidian' | 'onboarding-carousel' | 'editorial-cream';
  role: 'passenger' | 'partner';
  lang: Language;
  onChangeLang: (l: Language) => void;
  onBackWelcome: () => void;
  isModal?: boolean;
  onClose?: () => void;
  promptBanner?: string;
  loading: boolean;
  loadingAction?: 'google' | 'email' | 'otp' | null;
  error: string | null;
  info: string | null;
  onClearMessages: () => void;
  onSwitchRole: (nextRole: 'passenger' | 'partner') => void;
  // Phone / WhatsApp OTP state & actions
  phoneStep: 'enter_phone' | 'enter_otp';
  otpPhone: string;
  otpCodeInput: string;
  onChangeOtpPhone: (val: string) => void;
  onChangeOtpCode: (val: string) => void;
  onResetPhoneStep: () => void;
  onSendOtp: (e: React.FormEvent) => void;
  onVerifyOtp: (e: React.FormEvent) => void;
  // Google Sign-In
  onGoogleSignIn: () => void;
  // Email / Password / Register / Forgot actions
  mode: 'login' | 'register' | 'forgot';
  onChangeMode: (m: 'login' | 'register' | 'forgot') => void;
  email: string;
  onChangeEmail: (val: string) => void;
  password: string;
  onChangePassword: (val: string) => void;
  fullName: string;
  onChangeFullName: (val: string) => void;
  phone: string;
  onChangePhone: (val: string) => void;
  whatsapp?: string;
  onChangeWhatsapp?: (val: string) => void;
  city: string;
  onChangeCity: (val: string) => void;
  operatingArea?: string;
  onChangeOperatingArea?: (val: string) => void;
  vehicleCategoryId?: string;
  onChangeVehicleCategoryId?: (val: string) => void;
  onSubmitEmail: (e: React.FormEvent) => void;
  emailVerificationPending: boolean;
  onCancelEmailVerification: () => void;
  onCheckEmailVerified: () => void;
  onSkipEmailVerification: () => void;
  onResendEmailVerification: () => void;
  showGoogleButton?: boolean;
  showEmailButton?: boolean;
  showPhoneOtp?: boolean;
  requirePhoneAndWhatsapp?: boolean;
}

const PassengerSeatIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="10.5" cy="5.5" r="2.2" />
    <path d="M8.4 9.2c-.8 0-1.4.6-1.4 1.4v4.9c0 1.1.9 2 2 2h4.2l2.1 3.7c.3.5 1 .7 1.5.4.5-.3.7-1 .4-1.5l-2.4-4.2a1.4 1.4 0 0 0-1.2-.7H10v-4.6c0-.8-.7-1.4-1.6-1.4Z" />
    <path d="M5.5 11.2a1 1 0 0 0-1 1v4.3a3 3 0 0 0 3 3h4.3a1 1 0 1 0 0-2H7.5a1 1 0 0 1-1-1v-4.3a1 1 0 0 0-1-1Z" />
  </svg>
);

const SteeringWheelIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2" />
    <path d="M12 14v7" />
    <path d="M3.6 9.5h16.8" />
  </svg>
);

const PakistanFlagIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-3.5' }) => (
  <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0 shadow-2xs`} aria-hidden="true">
    <rect width="24" height="16" fill="#01411C" />
    <rect width="6" height="16" fill="#FFFFFF" />
    <circle cx="15.2" cy="8" r="4.1" fill="#FFFFFF" />
    <circle cx="16.4" cy="7.2" r="3.4" fill="#01411C" />
    <path
      fill="#FFFFFF"
      d="m17.5 5.4.45 1.15 1.22.07-.95.78.31 1.18-1.03-.66-1.03.66.31-1.18-.95-.78 1.22-.07Z"
    />
  </svg>
);

const WhatsAppBadgeIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <span
    className={`${className} rounded-full bg-[#25D366] text-white ring-2 ring-white flex items-center justify-center shrink-0`}
    aria-hidden="true"
  >
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.78 14.08c-.24.68-1.42 1.3-1.97 1.38-.51.08-1.16.11-1.87-.12-.43-.14-.99-.32-1.7-.63-2.99-1.29-4.94-4.3-5.09-4.5-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37h.57c.18 0 .43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.06 1.14 1.01 2.1 1.33 2.4 1.48.3.15.47.12.64-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.35.08.12.08.72-.16 1.4Z" />
    </svg>
  </span>
);

const SPLASH_MEDALLION_WEBP = '/assets/aistudio/splash_pr_medallion.webp?v=20261231v30';
const LOGIN_IVORY_WEBP = '/assets/aistudio/login_ivory_hero.webp?v=20261231v30';
const PK_MOBILE_INPUT_RE = /^(?:\+?92|0)?3\d{9}$/;

export const OnboardingAuthShell: React.FC<OnboardingAuthShellProps> = ({
  variant = 'pro-obsidian',
  role,
  lang,
  onChangeLang,
  onBackWelcome,
  isModal = false,
  onClose,
  promptBanner,
  loading,
  loadingAction = null,
  error,
  info,
  onClearMessages,
  onSwitchRole,
  phoneStep,
  otpPhone,
  otpCodeInput,
  onChangeOtpPhone,
  onChangeOtpCode,
  onResetPhoneStep,
  onSendOtp,
  onVerifyOtp,
  onGoogleSignIn,
  mode,
  onChangeMode,
  email,
  onChangeEmail,
  password,
  onChangePassword,
  fullName,
  onChangeFullName,
  phone,
  onChangePhone,
  whatsapp,
  onChangeWhatsapp,
  city,
  onChangeCity,
  operatingArea,
  onChangeOperatingArea,
  vehicleCategoryId,
  onChangeVehicleCategoryId,
  onSubmitEmail,
  emailVerificationPending,
  onCancelEmailVerification,
  onCheckEmailVerified,
  onSkipEmailVerification,
  onResendEmailVerification,
  showGoogleButton = true,
  showEmailButton = true,
  showPhoneOtp = true,
  requirePhoneAndWhatsapp = false,
}) => {
  const { isDark } = useTheme();
  const isEditorial = variant === 'editorial-cream';
  const isProObsidian = variant === 'pro-obsidian';
  const [stage, setStage] = useState<'intro' | 'signin'>(() =>
    isModal || isEditorial || isProObsidian ? 'signin' : 'intro'
  );
  const [splashProgress, setSplashProgress] = useState<number>(() => {
    if (typeof window !== 'undefined' && Number((window as any).__PR_BOOT_START__ || 0) > 0) {
      const elapsed = performance.now() - Number((window as any).__PR_BOOT_START__);
      return Math.min(92, Math.max(1, Math.round((elapsed / 2200) * 100)));
    }
    return 1;
  });
  const [editorialIdx, setEditorialIdx] = useState<number>(0);
  const [emailModalOpen, setEmailModalOpen] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [otpSheetSource, setOtpSheetSource] = useState<'phone' | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const pauseAutoUntilRef = useRef<number>(0);

  const currentEditorialSlide = EDITORIAL_SLIDES[editorialIdx] || EDITORIAL_SLIDES[0];
  const cleanedIdentifier = email.trim().replace(/[\s-]/g, '');
  const looksLikePhoneInput = Boolean(cleanedIdentifier) && !cleanedIdentifier.includes('@') && PK_MOBILE_INPUT_RE.test(cleanedIdentifier);

  // Ensure inline login form stays in login mode when email modal is dismissed
  useEffect(() => {
    if (!emailModalOpen && !emailVerificationPending && mode !== 'login') {
      onChangeMode('login');
    }
  }, [emailModalOpen, emailVerificationPending, mode, onChangeMode]);

  // Switch to Stage 2 automatically if OTP verification or email verification becomes active
  useEffect(() => {
    if (phoneStep === 'enter_otp') {
      setStage('signin');
      setOtpSheetSource((prev) => prev ?? 'phone');
    }
  }, [phoneStep]);

  useEffect(() => {
    if (emailVerificationPending) {
      setStage('signin');
      setEmailModalOpen(true);
    }
  }, [emailVerificationPending]);

  // Continuous 2.2-second 1% -> 100% Splash synced with index.html boot timer -> immediate Sign-In
  useEffect(() => {
    if (isEditorial) {
      const timer = window.setInterval(() => {
        if (Date.now() < pauseAutoUntilRef.current) return;
        setEditorialIdx((prev) => (prev + 1) % EDITORIAL_SLIDES.length);
      }, 4600);
      return () => window.clearInterval(timer);
    }
    if (isModal || stage !== 'intro') return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const totalDurationMs = prefersReduced ? 550 : 2200;
    const bootStart =
      typeof window !== 'undefined' && Number((window as any).__PR_BOOT_START__ || 0) > 0
        ? Number((window as any).__PR_BOOT_START__)
        : performance.now();
    // If boot already took longer than ~1.85s, give a brisk 350ms glide to 100% so user sees a clean completion
    const nowInit = performance.now();
    const initialElapsed = Math.max(0, nowInit - bootStart);
    const startPct =
      initialElapsed < totalDurationMs - 350
        ? Math.max(1, Math.min(85, Math.round((initialElapsed / totalDurationMs) * 100)))
        : 85;
    const remainingMs = Math.max(350, Math.min(totalDurationMs, totalDurationMs - initialElapsed));
    const phaseStartAt = nowInit;

    let rafId = 0;
    let completeTimer = 0;
    setSplashProgress(startPct);

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - phaseStartAt) / remainingMs);
      // Smooth continuous linear-gentle glide from startPct straight to 100% without stalling
      const pct = Math.min(100, Math.max(1, Math.round(startPct + (100 - startPct) * ratio)));
      setSplashProgress(pct);
      if (ratio < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        completeTimer = window.setTimeout(() => {
          setStage('signin');
        }, 60);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (completeTimer) window.clearTimeout(completeTimer);
    };
  }, [isEditorial, isModal, stage]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const goToLogin = () => {
    onClearMessages();
    setStage('signin');
  };

  const handleHeaderSkip = () => {
    if (stage === 'intro' && !isModal) {
      goToLogin();
      return;
    }
    if (onClose) onClose();
    else onBackWelcome();
  };

  const navigatePrivacy = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onClose) onClose();
    window.dispatchEvent(new CustomEvent('pr:navigate-app', { detail: { path: '/privacy', replace: false } }));
  };

  const sheetBg = isDark
    ? 'bg-[#14151C] border-ds-gold/30 text-white'
    : 'bg-white border-zinc-200 text-[#0D0D10]';
  const inputBg = isDark
    ? 'bg-[#1B1D26] border-zinc-700 text-white placeholder:text-zinc-500'
    : 'bg-zinc-50 border-zinc-300 text-[#0D0D10] placeholder:text-zinc-400';

  const closeEmailModal = () => {
    setEmailModalOpen(false);
    if (!emailVerificationPending) {
      onChangeMode('login');
    }
  };

  const handleInlineSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (looksLikePhoneInput) {
      onClearMessages();
      onChangeOtpPhone(email.trim());
      onResetPhoneStep();
      setOtpSheetSource('phone');
      return;
    }
    if (mode !== 'login') {
      onChangeMode('login');
    }
    onSubmitEmail(e);
  };

  const GoogleBadgeSvg = (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.19v3.15C3.17 21.32 7.22 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.19C.43 8.12 0 9.87 0 12s.43 3.88 1.19 5.42l4.09-3.15z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.22 0 3.17 2.68 1.19 6.58l4.09 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      />
    </svg>
  );

  // =========================================================================
  // STAGE 1: PURE BLACK #000000 + GLEAMING GOLD BLADE RING + IGNITING TEXT
  // =========================================================================
  if (!isEditorial && stage === 'intro' && !isModal) {
    const progressRatio = Math.max(0, Math.min(1, splashProgress / 100));
    const orbitScale = 0.78 + progressRatio * 0.36;
    const heroGlowOpacity = 0.48 + Math.min(1, progressRatio * 1.25) * 0.52;
    const textOpacity = 0.42 + progressRatio * 0.58;
    const titleGoldColor =
      splashProgress < 35 ? '#C48F1C' : splashProgress < 75 ? '#F4C430' : '#FFE47A';
    const whiteGlowColor =
      splashProgress < 35 ? '#E2E8F0' : splashProgress < 75 ? '#F8FAFC' : '#FFFFFF';
    const goldTextShadow =
      progressRatio > 0.2
        ? `0 0 ${Math.round(8 + progressRatio * 14)}px rgba(255, 215, 79, ${(0.35 + progressRatio * 0.5).toFixed(2)})`
        : 'none';
    const whiteTextShadow = `0 0 ${Math.round(8 + progressRatio * 12)}px rgba(255, 255, 255, ${(0.35 + progressRatio * 0.45).toFixed(2)})`;

    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className="pr-no-recolor relative min-h-[100dvh] w-full flex flex-col justify-between overflow-hidden bg-[#000000] text-white select-none"
      >
        {/* Top-Right Compact Language + Skip Pill Floating Over Pure Black Canvas */}
        <header
          dir="ltr"
          className="relative z-30 w-full max-w-md mx-auto px-4 pt-[max(0.875rem,env(safe-area-inset-top))] flex items-center justify-end gap-2 shrink-0"
        >
          <LanguageToggle lang={lang} onChange={onChangeLang} dark={true} />
          <button
            type="button"
            onClick={handleHeaderSkip}
            className="min-h-[34px] px-3.5 py-1 rounded-full border border-[#F4C430]/40 bg-[#0A0A0C]/90 hover:bg-[#18150D] backdrop-blur-md text-[11.5px] font-bold text-[#FCE694] shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {tr(lang, 'Skip', 'اسکپ')}
          </button>
        </header>

        {/* Center-Upper Sculpted PR Medallion with Dedicated Clear Black Zone Below */}
        <main className="relative z-10 flex-1 w-full flex flex-col items-center justify-center min-h-0 px-4 pb-8">
          <div className="relative w-[205px] sm:w-[235px] aspect-square flex items-center justify-center">
            <motion.div
              initial={{ opacity: 0.38, scale: 0.92 }}
              animate={{ opacity: heroGlowOpacity, scale: 1 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="w-full h-full flex items-center justify-center"
              style={{
                WebkitMaskImage:
                  'radial-gradient(circle at 50% 50%, #000000 54%, rgba(0,0,0,0.35) 74%, transparent 94%)',
                maskImage:
                  'radial-gradient(circle at 50% 50%, #000000 54%, rgba(0,0,0,0.35) 74%, transparent 94%)',
              }}
            >
              <picture className="block w-full h-full">
                <source srcSet={SPLASH_MEDALLION_WEBP} type="image/webp" />
                <img
                  src={SPLASH_MEDALLION_WEBP}
                  alt="PRO RIDER Medallion"
                  fetchPriority="high"
                  loading="eager"
                  decoding="sync"
                  className="w-full h-full object-contain pointer-events-none mix-blend-lighten brightness-[1.02] contrast-[1.18] saturate-[1.12]"
                />
              </picture>
            </motion.div>

            {/* Razor-Sharp Expanding Pure-Gold Blade Rings Orbiting Tightly Around PR Emblem */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <div
                className="relative w-full h-full flex items-center justify-center"
                style={{
                  transform: `scale(${orbitScale.toFixed(3)})`,
                  transition: 'transform 65ms linear',
                  filter: 'drop-shadow(0 0 8px rgba(255, 215, 79, 0.85)) drop-shadow(0 0 18px rgba(244, 196, 48, 0.45))',
                }}
              >
                {/* Primary Gleaming Razor Gold Blade Arc */}
                <svg viewBox="0 0 200 200" className="pr-orbit-ring-spin absolute inset-[-11%] w-[122%] h-[122%]">
                  <defs>
                    <linearGradient id="pr-obsidian-gold-arc" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#FFFBE0" stopOpacity="1" />
                      <stop offset="38%" stopColor="#FFD54F" stopOpacity="0.95" />
                      <stop offset="72%" stopColor="#D49B1A" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#D49B1A" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="100"
                    cy="100"
                    r="94"
                    fill="none"
                    stroke="url(#pr-obsidian-gold-arc)"
                    strokeWidth="1.75"
                    strokeDasharray="195 405"
                    strokeLinecap="round"
                  />
                </svg>

                {/* Counter-Rotating Second Sharp Gold Tracer */}
                <svg viewBox="0 0 200 200" className="pr-orbit-ring-spin-reverse absolute inset-[-4%] w-[108%] h-[108%]">
                  <defs>
                    <linearGradient id="pr-obsidian-gold-inner" x1="100%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#FFF6C4" stopOpacity="0.95" />
                      <stop offset="60%" stopColor="#F4C430" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#F4C430" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="100"
                    cy="100"
                    r="95"
                    fill="none"
                    stroke="url(#pr-obsidian-gold-inner)"
                    strokeWidth="1.2"
                    strokeDasharray="125 475"
                    strokeLinecap="round"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="90"
                    fill="none"
                    stroke="rgba(255, 224, 115, 0.42)"
                    strokeWidth="0.65"
                    strokeDasharray="2 9"
                  />
                </svg>
              </div>
            </div>
          </div>
        </main>

        {/* Bottom Igniting Wordmark + Tagline Anchored Safely Above Molten-Gold Progress Line */}
        <footer className="relative z-20 w-full max-w-[340px] sm:max-w-[375px] mx-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 space-y-5 shrink-0">
          <div
            className="text-center space-y-2"
            style={{
              opacity: textOpacity,
              transition: 'opacity 140ms linear',
            }}
          >
            <h1
              dir="ltr"
              className="font-display text-[30px] sm:text-[34px] font-black tracking-[0.12em] uppercase leading-none"
            >
              <span
                style={{
                  color: titleGoldColor,
                  textShadow: goldTextShadow,
                  transition: 'color 260ms ease, text-shadow 200ms linear',
                }}
              >
                PRO
              </span>{' '}
              <span
                style={{
                  color: whiteGlowColor,
                  textShadow: whiteTextShadow,
                  transition: 'color 260ms ease, text-shadow 200ms linear',
                }}
              >
                RIDER
              </span>
            </h1>
            <div className="mx-auto w-14 h-[1px] bg-gradient-to-r from-transparent via-white/70 to-transparent" />
            <p
              className="text-[11px] sm:text-[11.5px] font-semibold tracking-[0.2em] uppercase"
              style={{
                color: whiteGlowColor,
                textShadow: whiteTextShadow,
                transition: 'color 260ms ease, text-shadow 200ms linear',
              }}
            >
              YOUR JOURNEY. OUR COMMITMENT.
            </p>
          </div>

          <div className="space-y-3">
            <div className="relative h-[3.5px] w-full rounded-full bg-white/[0.06] border border-[#F4C430]/20 overflow-visible">
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-[#9E6B0C] via-[#FFD54F] to-[#FFF7CC]"
                style={{
                  width: `${Math.max(1, splashProgress)}%`,
                  boxShadow:
                    '0 0 14px rgba(255, 213, 79, 0.95), 0 0 28px rgba(244, 196, 48, 0.65)',
                }}
              >
                {/* Sparkling Golden Tip Flare */}
                <span
                  aria-hidden="true"
                  className={`absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#FFFDF2] pointer-events-none ${
                    lang === 'ur' ? '-left-1' : '-right-1'
                  }`}
                  style={{
                    boxShadow:
                      '0 0 8px #FFF8D6, 0 0 18px #FFD54F, 0 0 30px rgba(244,196,48,0.9)',
                  }}
                />
              </div>
            </div>

            <div
              className="flex items-center justify-between gap-2 text-[10.5px] font-bold tracking-[0.16em] uppercase"
              style={{
                opacity: textOpacity,
                color: whiteGlowColor,
                textShadow: whiteTextShadow,
                transition: 'opacity 140ms linear, color 260ms ease, text-shadow 200ms linear',
              }}
            >
              <span className="truncate">
                {splashProgress < 45
                  ? tr(lang, 'INITIALIZING GOLDEN RIDE...', 'پرو رائیڈر تیار ہو رہا ہے...')
                  : splashProgress < 88
                  ? tr(lang, 'CONNECTING VERIFIED CAPTAINS...', 'تصدیق شدہ کیپٹنز سے رابطہ...')
                  : tr(lang, 'READY TO RIDE', 'سفر کے لیے تیار')}
              </span>
              <span className="font-mono tabular-nums font-extrabold shrink-0">
                {splashProgress}%
              </span>
            </div>
          </div>

          <p
            className="text-center text-[11px] tracking-[0.08em]"
            style={{
              opacity: 0.72 + progressRatio * 0.28,
              color: '#FFFFFF',
              textShadow: '0 0 8px rgba(255, 255, 255, 0.4)',
              transition: 'opacity 180ms linear',
            }}
          >
            © 2026 PRO RIDER · {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر')}
          </p>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: OBSIDIAN-GOLD TWILIGHT CHAUFFEUR LOGIN
  // =========================================================================

  const handleEditorialTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 35) return;
    pauseAutoUntilRef.current = Date.now() + 7500;
    setEditorialIdx((prev) => (prev + 1) % EDITORIAL_SLIDES.length);
  };

  const EditorialCreamMain = (
    <div
      className={`w-full flex-1 flex flex-col justify-between ${
        isDark ? 'bg-[#12110E] text-[#FAF8F3]' : 'bg-[#FAF8F3] text-[#171512]'
      }`}
    >
      {/* Top Clean Editorial Header: [PR] Pro Rider AI (left) + Language & Skip (right) */}
      <header className="w-full max-w-md mx-auto px-5 pt-4 pb-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="pr-no-recolor w-10 h-10 rounded-full bg-[#09090B] border-[1.5px] border-[#DFB44B] overflow-hidden shrink-0 shadow-[0_3px_10px_rgba(212,160,23,0.22)]">
            <img
              src={OFFICIAL_BRAND_LOGO}
              alt="Pro Rider AI"
              className="w-full h-full object-cover scale-[1.08]"
            />
          </div>
          <div className="inline-flex items-baseline gap-1 min-w-0 whitespace-nowrap">
            <span
              className={`font-display font-extrabold text-[21px] sm:text-[23px] tracking-tight leading-none ${
                isDark ? 'text-[#FAF8F3]' : 'text-[#141210]'
              }`}
            >
              Pro Rider
            </span>
            <span className="pr-no-recolor font-display font-extrabold text-[21px] sm:text-[23px] tracking-tight leading-none text-[#DFA825]">
              AI
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
          <button
            type="button"
            onClick={() => {
              if (onClose) onClose();
              else onBackWelcome();
            }}
            className={`px-2 py-1 text-[13.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isDark
                ? 'text-[#B5AEA0] hover:text-white'
                : 'text-[#6D6659] hover:text-[#141210]'
            }`}
          >
            {isModal ? tr(lang, 'Close', 'بند کریں') : tr(lang, 'Skip', 'اسکپ')}
          </button>
        </div>
      </header>

      {/* Subtle Compact Role Switcher (Passenger | Driver / Captain) */}
      <div className="w-full max-w-md mx-auto px-5 pt-1 flex justify-center shrink-0">
        <div
          className={`inline-flex items-center p-0.5 rounded-full border text-[11.5px] font-bold ${
            isDark
              ? 'bg-[#1D1B16] border-[#2E2A22]'
              : 'bg-[#F0ECE2] border-[#E4DEC9]'
          }`}
        >
          <button
            type="button"
            onClick={() => onSwitchRole('passenger')}
            className={`px-3.5 py-1 rounded-full flex items-center gap-1.5 transition-all cursor-pointer ${
              role === 'passenger'
                ? 'pr-no-recolor bg-[#141210] text-[#F5D680] shadow-xs'
                : isDark
                ? 'text-[#B5AEA0] hover:text-white'
                : 'text-[#5C5549] hover:text-[#141210]'
            }`}
          >
            <PassengerSeatIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Passenger', 'مسافر')}</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchRole('partner')}
            className={`px-3.5 py-1 rounded-full flex items-center gap-1.5 transition-all cursor-pointer ${
              role === 'partner'
                ? 'pr-no-recolor bg-[#141210] text-[#F5D680] shadow-xs'
                : isDark
                ? 'text-[#B5AEA0] hover:text-white'
                : 'text-[#5C5549] hover:text-[#141210]'
            }`}
          >
            <SteeringWheelIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Driver / Captain', 'ڈرائیور / کیپٹن')}</span>
          </button>
        </div>
      </div>

      {/* Center Editorial Auto-Crossfade Illustration & Serif Headline */}
      <main
        onTouchStart={handleTouchStart}
        onTouchEnd={handleEditorialTouchEnd}
        className="w-full max-w-md mx-auto px-6 flex-1 flex flex-col items-center justify-center text-center select-none py-3"
      >
        <div className="relative w-full min-h-[268px] sm:min-h-[296px] flex flex-col items-center justify-center">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentEditorialSlide.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
              className="w-full flex flex-col items-center"
            >
              {/* Seamless Ink-and-Gold Editorial Illustration */}
              <div
                className={`w-[184px] h-[184px] sm:w-[208px] sm:h-[208px] mb-4 flex items-center justify-center overflow-hidden ${
                  isDark ? 'rounded-3xl bg-[#FAF8F3] p-2 shadow-lg' : ''
                }`}
              >
                <img
                  src={currentEditorialSlide.image}
                  alt={currentEditorialSlide.titleEn}
                  className={`w-full h-full object-contain ${
                    isDark ? '' : 'mix-blend-multiply'
                  }`}
                  draggable={false}
                />
              </div>

              {/* Bold Editorial Serif Headline */}
              <h1
                className={`font-serif text-[25px] sm:text-[28px] font-bold tracking-tight leading-[1.2] max-w-[19rem] ${
                  isDark ? 'text-[#FAF8F3]' : 'text-[#171512]'
                }`}
              >
                {lang === 'ur' ? currentEditorialSlide.titleUr : currentEditorialSlide.titleEn}
              </h1>

              {/* Soft Muted Subtitle */}
              <p
                className={`mt-2.5 text-[14px] sm:text-[15px] leading-relaxed max-w-[18.5rem] ${
                  isDark ? 'text-[#B5AEA0]' : 'text-[#736C60]'
                }`}
              >
                {lang === 'ur' ? currentEditorialSlide.descUr : currentEditorialSlide.descEn}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Minimal 2-Dot Pill Indicator (━━ •) */}
        <div className="mt-4 flex items-center justify-center gap-2">
          {EDITORIAL_SLIDES.map((s, idx) => {
            const active = idx === editorialIdx;
            return (
              <button
                key={s.id}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => {
                  pauseAutoUntilRef.current = Date.now() + 7500;
                  setEditorialIdx(idx);
                }}
                className={`h-[7px] rounded-full transition-all duration-300 cursor-pointer ${
                  active
                    ? isDark
                      ? 'w-7 bg-[#E4B536]'
                      : 'w-7 bg-[#171512]'
                    : isDark
                    ? 'w-[7px] bg-[#3B362D]'
                    : 'w-[7px] bg-[#D6D0C4]'
                }`}
              />
            );
          })}
        </div>
      </main>

      {/* Bottom Direct-Login Stack (Black Google / Warm Cream Email / Signature Gold WhatsApp) */}
      <section className="w-full max-w-md mx-auto px-5 pb-6 pt-2 space-y-3 shrink-0">
        {promptBanner && (
          <div className="rounded-xl bg-amber-50 border border-[#E4B536]/55 px-3 py-2 text-xs font-semibold text-[#5C4100] text-center">
            {promptBanner}
          </div>
        )}

        {error && !emailModalOpen && !otpSheetSource && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 text-center">
            {error}
          </div>
        )}

        {info && !emailModalOpen && !otpSheetSource && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900 text-center">
            {info}
          </div>
        )}

        {/* 1. Continue with Google (Obsidian Black Pill) */}
        {showGoogleButton && (
          <button
            type="button"
            disabled={loading}
            onClick={onGoogleSignIn}
            className="pr-no-recolor w-full min-h-[54px] px-5 py-3 rounded-[18px] bg-[#141210] hover:bg-[#221F1C] text-white text-[15px] font-bold flex items-center justify-center gap-3 shadow-[0_6px_18px_rgba(20,18,16,0.16)] active:scale-[0.985] transition-all cursor-pointer disabled:opacity-65"
          >
            <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0">
              {GoogleBadgeSvg}
            </span>
            <span>
              {loading
                ? tr(lang, 'Signing in...', 'سائن اِن ہو رہا ہے...')
                : tr(lang, 'Continue with Google', 'گوگل کے ساتھ جاری رکھیں')}
            </span>
          </button>
        )}

        {/* 2. Continue with email (Warm Beige Pill) */}
        {showEmailButton && (
          <button
            type="button"
            onClick={() => {
              onClearMessages();
              setEmailModalOpen(true);
            }}
            className="pr-no-recolor w-full min-h-[54px] px-5 py-3 rounded-[18px] bg-[#EFECE4] hover:bg-[#E7E2D6] border border-[#E3DDD0] text-[#171512] text-[15px] font-semibold flex items-center justify-center gap-2.5 active:scale-[0.985] transition-all cursor-pointer"
          >
            <Mail className="w-[18px] h-[18px] text-[#3B362D] shrink-0" />
            <span>{tr(lang, 'Continue with email', 'ای میل کے ساتھ جاری رکھیں')}</span>
          </button>
        )}

        {/* 3. Chat on WhatsApp (Signature Warm Gold Pill) */}
        <a
          href={`https://wa.me/923125007782?text=${encodeURIComponent(
            `Assalam-o-Alaikum PRO RIDER AI! I want to connect on ${
              role === 'partner' ? 'Driver / Captain' : 'Passenger'
            } portal.`
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="pr-no-recolor w-full min-h-[54px] px-5 py-3 rounded-[18px] bg-[#E4B536] hover:bg-[#DAAB2A] text-[#171512] text-[15px] font-bold flex items-center justify-center gap-2.5 shadow-[0_6px_18px_rgba(228,181,54,0.28)] active:scale-[0.985] transition-all"
        >
          <MessageCircle className="w-[18px] h-[18px] text-[#171512] shrink-0" />
          <span>{tr(lang, 'Chat on WhatsApp', 'واٹس ایپ پر رابطہ کریں')}</span>
        </a>

        {/* Quick secondary actions: Driver Registration or Phone OTP */}
        {(role === 'partner' || showPhoneOtp) && (
          <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-1 pt-0.5 text-[12px] font-semibold">
            {role === 'partner' && (
              <button
                type="button"
                onClick={() => {
                  onClearMessages();
                  onChangeMode('register');
                  setEmailModalOpen(true);
                }}
                className={`underline underline-offset-2 cursor-pointer ${
                  isDark ? 'text-[#E4B536] hover:text-[#F5D680]' : 'text-[#8F6500] hover:text-[#171512]'
                }`}
              >
                {tr(lang, 'Register as New Captain', 'نئے ڈرائیور کی رجسٹریشن')}
              </button>
            )}
            {showPhoneOtp && (
              <button
                type="button"
                onClick={() => {
                  onClearMessages();
                  setOtpSheetSource('phone');
                }}
                className={`underline underline-offset-2 cursor-pointer ${
                  isDark ? 'text-[#B5AEA0] hover:text-white' : 'text-[#6D6659] hover:text-[#171512]'
                }`}
              >
                {tr(lang, 'Sign in with Phone OTP', 'فون کوڈ (OTP) سے لاگ اِن')}
              </button>
            )}
          </div>
        )}

        {/* Legal Footer */}
        <p
          className={`text-center text-[11.5px] leading-relaxed pt-1 ${
            isDark ? 'text-[#9B9384]' : 'text-[#857E71]'
          }`}
        >
          {tr(lang, 'Joining our app means you agree with our ', 'ہماری ایپ جوائن کرنے کا مطلب ہے کہ آپ ہماری ')}{' '}
          <a
            href="/privacy"
            onClick={navigatePrivacy}
            className={`underline font-medium ${
              isDark ? 'text-[#DFD8CA] hover:text-[#E4B536]' : 'text-[#5A5347] hover:text-[#171512]'
            }`}
          >
            {tr(lang, 'Terms of Use', 'شرائطِ استعمال')}
          </a>{' '}
          {tr(lang, 'and', 'اور')}{' '}
          <a
            href="/privacy"
            onClick={navigatePrivacy}
            className={`underline font-medium ${
              isDark ? 'text-[#DFD8CA] hover:text-[#E4B536]' : 'text-[#5A5347] hover:text-[#171512]'
            }`}
          >
            {tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}
          </a>
        </p>
      </section>
    </div>
  );

  const ProObsidianMain = (
    <div
      className="pr-no-recolor relative w-full flex-1 flex flex-col justify-between min-h-0 overflow-x-hidden bg-[#000000] text-white"
      style={{
        background:
          'linear-gradient(180deg, #171A23 0%, #0D0F15 24%, #030406 52%, #000000 100%)',
      }}
    >
      {/* Ambient Champagne-Gold Showroom Rim Light */}
      <div
        className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 w-[125%] max-w-[540px] h-56 opacity-40"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(244,196,48,0.22) 0%, rgba(212,160,23,0.06) 48%, rgba(0,0,0,0) 76%)',
        }}
      />

      {/* Top Bar: Gold-Rimmed PR Mark + Language + Explore/Close */}
      <header className="relative z-10 w-full max-w-md mx-auto px-5 pt-4 pb-1 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <LuxuryMonogram size="sm" dark={true} />
          <div className="min-w-0">
            <BrandWordmark dark={true} size="sm" />
            <div className="text-[10px] font-semibold tracking-[0.14em] uppercase text-white/55 mt-0.5 truncate">
              {tr(lang, 'Travel with Trust', 'اعتماد کے ساتھ سفر')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <LanguageToggle lang={lang} onChange={onChangeLang} />
          <button
            type="button"
            onClick={() => {
              if (onClose) onClose();
              else onBackWelcome();
            }}
            aria-label={isModal ? 'Close' : 'Explore as Guest'}
            className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-white/90 text-[12px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            {isModal ? (
              <X className="w-4 h-4" />
            ) : (
              <span>{tr(lang, 'Guest', 'مہمان')}</span>
            )}
          </button>
        </div>
      </header>

      {/* Center Luxury Showroom: Edge-to-Edge 4K Branded PRO RIDER AI Sedan */}
      <main className="relative z-10 w-full flex-1 flex flex-col items-center justify-center min-h-0 pt-2 pb-1">
        <div className="w-full max-w-md mx-auto px-5 text-center">
          <h1 className="font-display text-[25px] sm:text-[28px] font-extrabold tracking-tight leading-[1.15] text-white">
            {role === 'partner'
              ? tr(lang, 'Drive with PRO RIDER AI', 'پرو رائیڈر کے ساتھ کمائیں')
              : tr(lang, 'Fair Rides. Pure Comfort.', 'منصفانہ کرایہ، پُرسکون سفر')}
          </h1>
          <p className="mt-1.5 text-[13px] text-white/65 leading-snug max-w-[20rem] mx-auto">
            {role === 'partner'
              ? tr(
                  lang,
                  'Accept rides on your terms, keep more earnings, and drive verified routes.',
                  'اپنی مرضی کی رائیڈز قبول کریں، زیادہ کمائیں اور محفوظ سفر کریں۔'
                )
              : tr(
                  lang,
                  'Offer your fair fare across city rides, intercity routes, and same-day couriers.',
                  'شہری، انٹرسٹی اور کوریئر سروس کے لیے اپنا مناسب کرایہ خود تجویز کریں۔'
                )}
          </p>
        </div>

        {/* Full-Width Seamless Vehicle Showcase — Dynamic Luminous Studio Stage */}
        <div className="relative w-full max-w-lg mx-auto mt-2 mb-1 overflow-hidden">
          <div
            style={{
              background:
                role === 'partner'
                  ? 'radial-gradient(75% 70% at 50% 45%, rgba(162,118,42,0.44) 0%, rgba(44,32,14,0.34) 52%, rgba(0,0,0,0) 100%)'
                  : 'radial-gradient(75% 70% at 50% 45%, rgba(62,112,175,0.44) 0%, rgba(22,42,74,0.34) 52%, rgba(0,0,0,0) 100%)',
            }}
            className="relative w-full h-[155px] sm:h-[185px] flex items-center justify-center"
          >
            <img
              src={
                role === 'partner'
                  ? CLASSIC_HOME_VISUALS.heroCity
                  : CLASSIC_HOME_VISUALS.heroIntercity
              }
              alt="PRO RIDER AI Flagship Vehicle"
              fetchPriority="high"
              className="w-full h-full object-contain scale-[1.08] mix-blend-lighten brightness-[1.08] contrast-[1.06] select-none pointer-events-none"
            />
          </div>
          {/* Subtle Gold Horizon Reflection Hairline */}
          <div className="mx-auto w-3/4 h-[1px] bg-gradient-to-r from-transparent via-[#F4C430]/45 to-transparent" />
        </div>
      </main>

      {/* Bottom Interactive Entry Deck: Role Cards + Instant Auth Actions */}
      <section className="relative z-10 w-full max-w-md mx-auto px-5 pb-5 pt-2 space-y-3 shrink-0">
        {/* Two Tactile Role Selection Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onSwitchRole('passenger')}
            className={`relative text-start rounded-2xl px-3.5 py-2.5 border transition-all cursor-pointer flex items-center gap-2.5 ${
              role === 'passenger'
                ? 'bg-gradient-to-b from-[#231D0E] to-[#12100B] border-[#F4C430]/80 shadow-[0_8px_22px_rgba(244,196,48,0.16)]'
                : 'bg-[#101218] border-white/10 hover:border-white/25'
            }`}
          >
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                role === 'passenger'
                  ? 'bg-gradient-to-br from-[#F7DA7F] to-[#C8941D] text-[#0A0A0D]'
                  : 'bg-white/[0.06] text-white/75'
              }`}
            >
              <PassengerSeatIcon className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div
                className={`text-[13.5px] font-extrabold leading-tight truncate ${
                  role === 'passenger' ? 'text-[#F8DD87]' : 'text-white'
                }`}
              >
                {tr(lang, 'Passenger', 'سواری کریں')}
              </div>
              <div className="text-[10.5px] text-white/55 truncate mt-0.5">
                {tr(lang, 'Book a ride', 'رائیڈ بُک کریں')}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSwitchRole('partner')}
            className={`relative text-start rounded-2xl px-3.5 py-2.5 border transition-all cursor-pointer flex items-center gap-2.5 ${
              role === 'partner'
                ? 'bg-gradient-to-b from-[#231D0E] to-[#12100B] border-[#F4C430]/80 shadow-[0_8px_22px_rgba(244,196,48,0.16)]'
                : 'bg-[#101218] border-white/10 hover:border-white/25'
            }`}
          >
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                role === 'partner'
                  ? 'bg-gradient-to-br from-[#F7DA7F] to-[#C8941D] text-[#0A0A0D]'
                  : 'bg-white/[0.06] text-white/75'
              }`}
            >
              <SteeringWheelIcon className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div
                className={`text-[13.5px] font-extrabold leading-tight truncate ${
                  role === 'partner' ? 'text-[#F8DD87]' : 'text-white'
                }`}
              >
                {tr(lang, 'Captain', 'ڈرائیور بنیں')}
              </div>
              <div className="text-[10.5px] text-white/55 truncate mt-0.5">
                {tr(lang, 'Drive & earn', 'کمائی شروع کریں')}
              </div>
            </div>
          </button>
        </div>

        {/* Status Banners */}
        {promptBanner && (
          <div className="rounded-xl bg-[#2A2210] border border-[#F4C430]/45 px-3 py-2 text-xs font-semibold text-[#F9E396] text-center">
            {promptBanner}
          </div>
        )}
        {error && !emailModalOpen && !otpSheetSource && (
          <div className="rounded-xl bg-red-950/75 border border-red-500/40 px-3 py-2 text-xs font-semibold text-red-200 text-center">
            {error}
          </div>
        )}
        {info && !emailModalOpen && !otpSheetSource && (
          <div className="rounded-xl bg-[#231C0D] border border-[#F4C430]/40 px-3 py-2 text-xs font-semibold text-[#F8DD87] text-center">
            {info}
          </div>
        )}

        {/* Primary Flagship CTA: Continue with Google (Metallic Gold) */}
        {showGoogleButton && (
          <button
            type="button"
            disabled={loading}
            onClick={onGoogleSignIn}
            className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-gradient-to-r from-[#F6D77B] via-[#E5B83B] to-[#C9951B] hover:brightness-105 text-[#0B0C10] text-[15px] font-extrabold flex items-center justify-center gap-3 shadow-[0_10px_28px_rgba(229,184,59,0.28)] active:scale-[0.985] transition-all cursor-pointer disabled:opacity-65"
          >
            <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0 shadow-xs">
              {GoogleBadgeSvg}
            </span>
            <span>
              {loading
                ? tr(lang, 'Signing in...', 'سائن اِن ہو رہا ہے...')
                : tr(lang, 'Continue with Google', 'گوگل کے ساتھ جاری رکھیں')}
            </span>
          </button>
        )}

        {/* Secondary Auth Row: Phone / WhatsApp OTP & Email */}
        {(showPhoneOtp || showEmailButton) && (
          <div
            className={`grid gap-2.5 ${
              showPhoneOtp && showEmailButton ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {showPhoneOtp && (
              <button
                type="button"
                onClick={() => {
                  onClearMessages();
                  setOtpSheetSource('phone');
                }}
                className="min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-[#12141B] hover:bg-[#191C26] border border-white/14 text-white text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer"
              >
                <Phone className="w-4 h-4 text-[#F4C430] shrink-0" />
                <span className="truncate">{tr(lang, 'Phone / OTP', 'فون نمبر')}</span>
              </button>
            )}

            {showEmailButton && (
              <button
                type="button"
                onClick={() => {
                  onClearMessages();
                  setEmailModalOpen(true);
                }}
                className="min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-[#12141B] hover:bg-[#191C26] border border-white/14 text-white text-[13.5px] font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer"
              >
                <Mail className="w-4 h-4 text-[#F4C430] shrink-0" />
                <span className="truncate">{tr(lang, 'Email', 'ای میل')}</span>
              </button>
            )}
          </div>
        )}

        {/* Contextual Quick Action Row: Guest Explore OR Register as New Captain + WhatsApp Help */}
        <div className="flex items-center justify-center flex-wrap gap-x-5 gap-y-1.5 pt-0.5 text-[12.5px] font-semibold">
          {role === 'partner' ? (
            <button
              type="button"
              onClick={() => {
                onClearMessages();
                onChangeMode('register');
                setEmailModalOpen(true);
              }}
              className="text-[#F4C430] hover:text-[#FBE399] inline-flex items-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Register as New Captain', 'نئے ڈرائیور کی رجسٹریشن')}</span>
            </button>
          ) : (
            !isModal && (
              <button
                type="button"
                onClick={onBackWelcome}
                className="text-white/80 hover:text-[#F4C430] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>{tr(lang, 'Explore as Guest', 'مہمان کے طور پر دیکھیں')}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            )
          )}

          <a
            href={`https://wa.me/923125007782?text=${encodeURIComponent(
              `Assalam-o-Alaikum PRO RIDER AI! I need help with ${
                role === 'partner' ? 'Captain' : 'Passenger'
              } sign-in.`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#4ADE80]/90 hover:text-[#4ADE80] inline-flex items-center gap-1"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{tr(lang, 'WhatsApp Help', 'واٹس ایپ مدد')}</span>
          </a>
        </div>

        {/* Legal Footer */}
        <p className="text-center text-[11px] leading-relaxed text-white/45 pt-0.5">
          {tr(lang, 'By continuing you agree to our ', 'جاری رکھنے پر آپ ہماری ')}{' '}
          <a
            href="/privacy"
            onClick={navigatePrivacy}
            className="underline text-white/65 hover:text-[#F4C430]"
          >
            {tr(lang, 'Terms', 'شرائط')}
          </a>{' '}
          {tr(lang, 'and', 'اور')}{' '}
          <a
            href="/privacy"
            onClick={navigatePrivacy}
            className="underline text-white/65 hover:text-[#F4C430]"
          >
            {tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}
          </a>
        </p>
      </section>
    </div>
  );

  const BodyContent = (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className={`relative w-full flex flex-col justify-between overflow-x-hidden ${
        isModal
          ? 'rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[94dvh]'
          : 'min-h-[100dvh]'
      } ${
        isProObsidian
          ? 'bg-[#000000] text-white'
          : isEditorial
          ? isDark
            ? 'bg-[#12110E] text-[#FAF8F3]'
            : 'bg-[#FAF8F3] text-[#171512]'
          : 'pr-no-recolor bg-[#FAF5EA] text-[#16130D]'
      }`}
    >
      {isProObsidian ? (
        ProObsidianMain
      ) : isEditorial ? (
        EditorialCreamMain
      ) : (
        (() => {
          const isGoogleBusy = Boolean(loading && loadingAction === 'google');
          const isEmailBusy = Boolean(loading && (!loadingAction || loadingAction === 'email'));
          return (
            <div className="w-full flex-1 min-h-0 flex flex-col justify-between bg-gradient-to-b from-[#FAF5EA] via-[#F7F1E3] to-[#F2E9D6] text-[#16130D] overflow-x-hidden">
              {/* Upper Spacious Portico Artwork: Open Back (Left) · Simple PR Badge (Center) · EN/اردو & Skip (Right) */}
              <div
                className={`relative w-full overflow-hidden bg-[#FAF5EA] ${
                  isModal
                    ? 'h-[145px] sm:h-[168px] shrink-0'
                    : 'flex-1 min-h-[205px] sm:min-h-[250px]'
                }`}
              >
                <picture className="block w-full h-full">
                  <source srcSet={LOGIN_IVORY_WEBP} type="image/webp" />
                  <img
                    src={LOGIN_IVORY_WEBP}
                    alt="PRO RIDER — Ride With Pride"
                    fetchPriority="high"
                    loading="eager"
                    decoding="sync"
                    className="w-full h-full pointer-events-none select-none object-cover object-[center_84%]"
                  />
                </picture>

                {/* Gentle Bottom Ivory Feather Transition */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-12"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(250,245,234,0) 0%, rgba(250,245,234,0.72) 65%, #FAF5EA 100%)',
                  }}
                />

                {/* Clean 3-Zone Top Bar: Open Back Button | Centered Simple PR Badge | Language + Skip */}
                <header
                  dir="ltr"
                  className="absolute top-0 inset-x-0 z-20 max-w-2xl mx-auto px-3.5 pt-[max(0.65rem,env(safe-area-inset-top))] flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isModal) {
                        if (onClose) onClose();
                        else onBackWelcome();
                      } else {
                        setStage('intro');
                      }
                    }}
                    aria-label={tr(lang, 'Back', 'واپس')}
                    className="relative z-10 w-9 h-9 rounded-full bg-[#FAF5EA]/85 hover:bg-[#FAF5EA] backdrop-blur-md border border-[#C69C3A]/40 flex items-center justify-center text-[#8B6718] shadow-xs transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className={`w-4.5 h-4.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>

                  {/* Mathematically Centered Simple PR Monogram in Free Center Zone */}
                  <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-[max(0.65rem,env(safe-area-inset-top))] flex items-center justify-center">
                    <div className="w-9 h-9 rounded-full bg-[#09090B] border-[1.5px] border-[#D9AE42] overflow-hidden shadow-[0_3px_10px_rgba(140,104,24,0.28)]">
                      <img
                        src={OFFICIAL_BRAND_LOGO}
                        alt="PR"
                        className="w-full h-full object-cover scale-[1.08]"
                      />
                    </div>
                  </div>

                  <div className="relative z-10 flex items-center gap-1.5 shrink-0">
                    <LanguageToggle lang={lang} onChange={onChangeLang} dark={false} />
                    <button
                      type="button"
                      onClick={handleHeaderSkip}
                      className="min-h-[32px] px-3.5 py-1 rounded-full bg-gradient-to-b from-[#DFC072] via-[#CEA74A] to-[#B48C32] hover:brightness-105 border border-[#8E6B1E]/35 text-[11.5px] font-extrabold text-[#17130B] shadow-sm transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isModal ? tr(lang, 'Close', 'بند کریں') : tr(lang, 'Skip', 'اسکپ')}
                    </button>
                  </div>
                </header>
              </div>

              {/* Lower Grounded Sign-In Console */}
              <div className="relative z-10 w-full max-w-md mx-auto px-4 sm:px-5 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 flex flex-col gap-2">
                <div className="text-center space-y-0.5">
                  <h1 className="font-display text-[20px] sm:text-[22px] font-black tracking-[0.03em] uppercase text-[#17140E] leading-tight">
                    {isModal
                      ? tr(lang, 'SIGN IN', 'سائن اِن')
                      : tr(lang, 'WELCOME BACK', 'خوش آمدید')}
                  </h1>
                  <p className="text-[11.5px] font-medium text-[#5A5142] leading-tight">
                    {tr(lang, 'Sign in to continue your journey', 'اپنا سفر جاری رکھنے کے لیے سائن اِن کریں')}
                  </p>
                </div>

                {promptBanner && (
                  <div className="rounded-xl bg-[#FDF4D7] border border-[#D4A73F] px-3 py-1.5 text-[11px] font-semibold text-[#5C4100] text-center leading-snug">
                    {promptBanner}
                  </div>
                )}

                {error && !emailModalOpen && !otpSheetSource && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-1.5 text-[11px] font-semibold text-red-700 text-center leading-snug">
                    {error}
                  </div>
                )}

                {info && !emailModalOpen && !otpSheetSource && (
                  <div className="rounded-xl bg-[#FDF6DF] border border-[#D9B14C] px-3 py-1.5 text-[11px] font-semibold text-[#5E4409] text-center leading-snug">
                    {info}
                  </div>
                )}

                {isGoogleBusy && (
                  <div className="rounded-xl bg-[#FDF6DF] border border-[#D4A73F] px-3 py-1 text-[11px] font-bold text-[#7A5708] text-center">
                    {tr(lang, 'Connecting to Google...', 'گوگل سے جڑ رہا ہے...')}
                  </div>
                )}

                {/* Compact Ivory Inputs + Forgot Password + Role Switcher + SIGN IN */}
                <form onSubmit={handleInlineSignInSubmit} className="space-y-2">
                  <div className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl bg-[#FFFDF9] border border-[#D9C7A3] focus-within:border-[#B8891E] focus-within:ring-2 focus-within:ring-[#DFB34B]/30 shadow-[0_1px_2px_rgba(38,28,10,0.04)] transition-all">
                    <UserIcon className="w-[17px] h-[17px] text-[#786D5B] shrink-0" />
                    <input
                      type="text"
                      inputMode="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => onChangeEmail(e.target.value)}
                      placeholder={tr(lang, 'Email or Mobile Number', 'ای میل یا موبائل نمبر')}
                      className="w-full bg-transparent text-[13px] text-[#17140E] placeholder:text-[#7F7564] font-medium focus:outline-none"
                    />
                  </div>

                  {!looksLikePhoneInput && (
                    <div className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl bg-[#FFFDF9] border border-[#D9C7A3] focus-within:border-[#B8891E] focus-within:ring-2 focus-within:ring-[#DFB34B]/30 shadow-[0_1px_2px_rgba(38,28,10,0.04)] transition-all">
                      <Lock className="w-[17px] h-[17px] text-[#786D5B] shrink-0" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => onChangePassword(e.target.value)}
                        placeholder={tr(lang, 'Password', 'پاس ورڈ')}
                        className="w-full bg-transparent text-[13px] text-[#17140E] placeholder:text-[#7F7564] font-medium focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="text-[#786D5B] hover:text-[#17140E] p-1 transition-colors cursor-pointer shrink-0"
                      >
                        {showPassword ? <EyeOff className="w-[17px] h-[17px]" /> : <Eye className="w-[17px] h-[17px]" />}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    {looksLikePhoneInput ? (
                      <span className="text-[#9A6E10] font-semibold">
                        {tr(lang, 'SMS OTP opens next', 'SMS کوڈ ونڈو کھلے گی')}
                      </span>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onClearMessages();
                        onChangeMode('forgot');
                        setEmailModalOpen(true);
                      }}
                      className="font-bold text-[#9E7114] hover:text-[#6B4A08] transition-colors cursor-pointer"
                    >
                      {tr(lang, 'Forgot Password?', 'پاس ورڈ بھول گئے؟')}
                    </button>
                  </div>

                  {/* Dual-Tone Obsidian & Metallic Gold Role Selector */}
                  <div className="w-full grid grid-cols-2 p-1 rounded-xl bg-[#1A1814] border border-[#C69C3A]/65 shadow-sm">
                    <button
                      type="button"
                      onClick={() => onSwitchRole('passenger')}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[12px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        role === 'passenger'
                          ? 'bg-gradient-to-b from-[#F5DC8E] via-[#DFB34B] to-[#BC8B24] text-[#15120C] font-extrabold shadow-xs'
                          : 'text-[#EAE0CA] hover:text-white font-bold'
                      }`}
                    >
                      <PassengerSeatIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{tr(lang, 'Passenger', 'مسافر')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSwitchRole('partner')}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[12px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        role === 'partner'
                          ? 'bg-gradient-to-b from-[#F5DC8E] via-[#DFB34B] to-[#BC8B24] text-[#15120C] font-extrabold shadow-xs'
                          : 'text-[#EAE0CA] hover:text-white font-bold'
                      }`}
                    >
                      <SteeringWheelIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{tr(lang, 'Driver / Captain', 'ڈرائیور / کیپٹن')}</span>
                    </button>
                  </div>

                  {/* Obsidian SIGN IN CTA */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-b from-[#23201A] to-[#12100C] hover:brightness-110 border border-[#C69C3A]/75 text-[#F6DA89] text-[14px] font-extrabold tracking-[0.06em] uppercase flex items-center justify-center gap-2 shadow-[0_8px_18px_rgba(20,16,10,0.18)] active:scale-[0.985] transition-all cursor-pointer disabled:opacity-65"
                  >
                    {isEmailBusy
                      ? tr(lang, 'SIGNING IN...', 'سائن اِن ہو رہا ہے...')
                      : looksLikePhoneInput
                      ? tr(lang, 'CONTINUE MOBILE', 'موبائل سے آگے بڑھیں')
                      : tr(lang, 'SIGN IN', 'سائن اِن')}
                  </button>
                </form>

                {/* Gold-Rimmed Instant Provider Circles */}
                {(showGoogleButton || showPhoneOtp) && (
                  <div className="space-y-2 pt-0.5">
                    <div className="flex items-center gap-3">
                      <span className="h-px flex-1 bg-[#D8C6A2]" />
                      <span className="text-[11px] font-semibold text-[#7A6B52]">
                        {tr(lang, 'or sign in with', 'یا اس کے ذریعے سائن اِن کریں')}
                      </span>
                      <span className="h-px flex-1 bg-[#D8C6A2]" />
                    </div>

                    <div className="flex items-center justify-center gap-4">
                      {showGoogleButton && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={onGoogleSignIn}
                          aria-label={tr(lang, 'Sign in with Google', 'گوگل سے سائن اِن')}
                          title={tr(lang, 'Google', 'گوگل')}
                          className="w-11 h-11 rounded-full bg-white hover:bg-[#FFFDF7] border-2 border-[#CEAA53] shadow-[0_4px_12px_rgba(180,140,45,0.16)] flex items-center justify-center active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                        >
                          {isGoogleBusy ? (
                            <span className="w-5 h-5 rounded-full border-2 border-[#CEAA53] border-t-transparent animate-spin" />
                          ) : (
                            GoogleBadgeSvg
                          )}
                        </button>
                      )}

                      {showPhoneOtp && (
                        <button
                          type="button"
                          onClick={() => {
                            onClearMessages();
                            setOtpSheetSource('phone');
                          }}
                          aria-label={tr(lang, 'Phone OTP', 'موبائل او ٹی پی')}
                          title={tr(lang, 'Phone OTP', 'موبائل کوڈ')}
                          className="w-11 h-11 rounded-full bg-white hover:bg-[#FFFDF7] border-2 border-[#CEAA53] text-[#17140E] shadow-[0_4px_12px_rgba(180,140,45,0.16)] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                        >
                          <Phone className="w-[18px] h-[18px] text-[#17140E]" />
                        </button>
                      )}

                      <a
                        href={`https://wa.me/923125007782?text=${encodeURIComponent(
                          `Assalam-o-Alaikum PRO RIDER! Need help with ${
                            role === 'partner' ? 'Driver' : 'Passenger'
                          } sign-in.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={tr(lang, 'WhatsApp Support', 'واٹس ایپ مدد')}
                        title={tr(lang, 'WhatsApp', 'واٹس ایپ')}
                        className="w-11 h-11 rounded-full bg-white hover:bg-[#FFFDF7] border-2 border-[#CEAA53] shadow-[0_4px_12px_rgba(180,140,45,0.16)] flex items-center justify-center active:scale-95 transition-all"
                      >
                        <WhatsAppBadgeIcon className="w-5 h-5" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Single Clean Bottom Line: Prominent Sign Up + Compact Legal Links */}
                <div className="pt-0.5 flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap overflow-hidden text-ellipsis">
                  <span className="text-[10px] sm:text-[10.5px] text-[#665945] shrink-0">
                    {tr(lang, 'New here?', 'نئے صارف؟')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearMessages();
                      onChangeMode('register');
                      setEmailModalOpen(true);
                    }}
                    className="text-[12.5px] sm:text-[13px] font-black text-[#9E7114] hover:text-[#6B4A08] underline underline-offset-2 transition-colors cursor-pointer shrink-0"
                  >
                    {role === 'partner'
                      ? tr(lang, 'Register Driver', 'ڈرائیور بنیں')
                      : tr(lang, 'Sign Up', 'سائن اپ')}
                  </button>
                  <span className="text-[9.5px] text-[#9A8A70]" aria-hidden="true">·</span>
                  <a
                    href="/privacy"
                    onClick={navigatePrivacy}
                    className="text-[9.5px] text-[#7D6E56] hover:text-[#9E7114] shrink-0"
                  >
                    {tr(lang, 'Terms', 'شرائط')}
                  </a>
                  <span className="text-[9.5px] text-[#9A8A70]" aria-hidden="true">·</span>
                  <a
                    href="/privacy"
                    onClick={navigatePrivacy}
                    className="text-[9.5px] text-[#7D6E56] hover:text-[#9E7114] shrink-0"
                  >
                    {tr(lang, 'Privacy', 'پرائیویسی')}
                  </a>
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* Email Auth Bottom Sheet Modal */}
      {emailModalOpen && (
        <div
          onClick={closeEmailModal}
          className="fixed inset-0 z-[10050] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden my-auto ${sheetBg}`}
          >
            <div className="px-5 py-4 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-[#FFB800]/15 text-[#D4A017] flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold truncate">
                    {role === 'partner'
                      ? tr(lang, 'Driver Email Sign-In', 'ڈرائیور ای میل سائن اِن')
                      : tr(lang, 'Continue with Email', 'ای میل کے ساتھ جاری رکھیں')}
                  </h3>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {role === 'partner'
                      ? tr(lang, 'Pro Partner account login or sign up', 'پرو پارٹنر لاگ اِن یا نیا اکاؤنٹ')
                      : tr(lang, 'Passenger login or create new account', 'مسافر لاگ اِن یا نیا اکاؤنٹ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeEmailModal}
                className="p-1.5 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs max-h-[80dvh] overflow-y-auto">
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                  {error}
                </div>
              )}
              {info && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
                  {info}
                </div>
              )}

              {emailVerificationPending ? (
                <div className="space-y-3 text-center">
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-1.5 text-[#0D0D10]">
                    <Mail className="w-8 h-8 text-ds-gold mx-auto" />
                    <p className="font-bold text-sm">
                      {tr(lang, 'Verify Your Email Address', 'اپنی ای میل کی تصدیق کریں')}
                    </p>
                    <p className="text-zinc-600">
                      {tr(
                        lang,
                        `Open the verification link sent to ${email} and tap Verify below.`,
                        `ای میل (${email}) میں بھیجے گئے لنک پر کلک کر کے نیچے بٹن دبائیں۔`
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onCheckEmailVerified}
                    className="pr-no-recolor w-full min-h-[46px] py-3 rounded-xl bg-[#FFB800] text-[#0D0D10] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {loading
                        ? tr(lang, 'Checking...', 'چیک ہو رہا ہے...')
                        : tr(lang, "I've Verified — Continue", 'تصدیق مکمل — آگے بڑھیں')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onSkipEmailVerification}
                    className={`w-full min-h-[42px] py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                      isDark ? 'border-zinc-700 bg-zinc-800 text-white' : 'border-zinc-300 bg-zinc-100 text-zinc-800'
                    }`}
                  >
                    {tr(lang, 'Continue Directly (Skip Verification)', 'براہِ راست جاری رکھیں')}
                  </button>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={onCancelEmailVerification}
                      className="text-xs font-semibold text-zinc-500 hover:text-ds-text cursor-pointer"
                    >
                      {tr(lang, '← Change Email', '← ای میل تبدیل کریں')}
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={onResendEmailVerification}
                      className="text-xs font-semibold text-ds-gold-deep hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{tr(lang, 'Resend Link', 'لنک دوبارہ بھیجیں')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeMode('login');
                        onClearMessages();
                      }}
                      className={`min-h-[38px] rounded-full font-bold transition-colors cursor-pointer ${
                        mode === 'login' ? 'pr-no-recolor bg-[#FFB800] text-[#0D0D10]' : 'text-zinc-500'
                      }`}
                    >
                      {tr(lang, 'Login', 'سائن اِن')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeMode('register');
                        onClearMessages();
                      }}
                      className={`min-h-[38px] rounded-full font-bold transition-colors cursor-pointer ${
                        mode === 'register' ? 'pr-no-recolor bg-[#FFB800] text-[#0D0D10]' : 'text-zinc-500'
                      }`}
                    >
                      {tr(lang, 'Register', 'رجسٹر')}
                    </button>
                  </div>

                  <form onSubmit={onSubmitEmail} className="space-y-3">
                    {mode === 'register' && (
                      <>
                        <div className="relative">
                          <UserIcon className="w-4 h-4 text-ds-gold absolute start-3.5 top-3" />
                          <input
                            type="text"
                            required
                            placeholder={tr(lang, 'Full Name', 'مکمل نام')}
                            value={fullName}
                            onChange={(e) => onChangeFullName(e.target.value)}
                            className={`w-full ps-10 pe-3.5 py-2.5 rounded-xl border font-medium ${inputBg}`}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="tel"
                            required={requirePhoneAndWhatsapp}
                            placeholder={
                              requirePhoneAndWhatsapp
                                ? tr(lang, 'Mobile Number *', 'موبائل نمبر (لازمی) *')
                                : tr(lang, 'Mobile Number', 'موبائل نمبر')
                            }
                            value={phone}
                            onChange={(e) => onChangePhone(e.target.value)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border font-mono ${inputBg}`}
                          />
                          <select
                            value={city}
                            onChange={(e) => onChangeCity(e.target.value)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border ${inputBg}`}
                          >
                            <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                            <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                            <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                            <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                          </select>
                        </div>

                        {onChangeWhatsapp && (
                          <input
                            type="tel"
                            required={requirePhoneAndWhatsapp}
                            placeholder={
                              requirePhoneAndWhatsapp
                                ? tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')
                                : tr(lang, 'WhatsApp Number (Optional)', 'واٹس ایپ نمبر (اختیاری)')
                            }
                            value={whatsapp || ''}
                            onChange={(e) => onChangeWhatsapp(e.target.value)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border font-mono ${inputBg}`}
                          />
                        )}

                        {role === 'partner' && (
                          <div className="space-y-2">
                            {onChangeOperatingArea && (
                              <input
                                type="text"
                                placeholder={tr(lang, 'Operating Area (e.g. F-10, G-11)', 'علاقہ (مثلاً F-10)')}
                                value={operatingArea || ''}
                                onChange={(e) => onChangeOperatingArea(e.target.value)}
                                className={`w-full px-3.5 py-2.5 rounded-xl border ${inputBg}`}
                              />
                            )}
                            <div className="rounded-xl border border-amber-300/70 bg-amber-50/90 dark:bg-amber-950/30 dark:border-amber-700/60 px-3 py-2.5 flex items-start gap-2 text-[11px] text-amber-950 dark:text-amber-100">
                              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span className="leading-snug font-medium">
                                {tr(
                                  lang,
                                  'Vehicle category (Economy / Comfort / Comfort Plus / Premium / Van / Rickshaw / Bike) is automatically selected and locked from your Registration Card scan. Min model: 2010+ (Vans/Coaster: 2015+).',
                                  'گاڑی کی کیٹیگری رجسٹریشن کارڈ سکین ہوتے ہی خودکار طور پر سلیکٹ اور لاک ہو جائے گی (ہاتھ سے انتخاب بند ہے)۔ کم از کم ماڈل: 2010+ (وین / کوسٹر: 2015+)۔'
                                )}
                              </span>
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    <div className="relative">
                      <Mail className="w-4 h-4 text-ds-gold absolute start-3.5 top-3" />
                      <input
                        type="email"
                        required
                        placeholder="name@example.com"
                        value={email}
                        onChange={(e) => onChangeEmail(e.target.value)}
                        className={`w-full ps-10 pe-3.5 py-2.5 rounded-xl border font-medium ${inputBg}`}
                      />
                    </div>

                    {mode !== 'forgot' && (
                      <div className="space-y-1">
                        <div className="relative">
                          <Lock className="w-4 h-4 text-ds-gold absolute start-3.5 top-3" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            placeholder={tr(lang, 'Password (min 6 chars)', 'پاس ورڈ (کم از کم 6 حروف)')}
                            value={password}
                            onChange={(e) => onChangePassword(e.target.value)}
                            className={`w-full ps-10 pe-10 py-2.5 rounded-xl border font-medium ${inputBg}`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((s) => !s)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute end-3.5 top-2.5 text-zinc-400 hover:text-ds-gold cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              onChangeMode('forgot');
                              onClearMessages();
                            }}
                            className="text-[11px] font-semibold text-ds-gold-deep hover:underline cursor-pointer"
                          >
                            {tr(lang, 'Forgot Password?', 'پاس ورڈ بھول گئے؟')}
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="pr-no-recolor w-full min-h-[46px] py-2.5 rounded-xl bg-[#FFB800] hover:bg-[#f0ad00] text-[#0D0D10] font-extrabold text-sm disabled:opacity-70 cursor-pointer"
                    >
                      {loading
                        ? tr(lang, 'Please wait...', 'براہ کرم انتظار کریں...')
                        : mode === 'login'
                        ? tr(lang, 'Sign In with Email', 'ای میل سے سائن اِن کریں')
                        : mode === 'register'
                        ? tr(lang, 'Create Account', 'اکاؤنٹ بنائیں')
                        : tr(lang, 'Send Password Reset Email', 'پاس ورڈ ری سیٹ لنک بھیجیں')}
                    </button>

                    {mode === 'forgot' && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMode('login');
                          onClearMessages();
                        }}
                        className="w-full text-center text-xs font-semibold text-zinc-500 hover:text-ds-text cursor-pointer"
                      >
                        {tr(lang, '← Back to Sign In', '← واپس سائن اِن پر جائیں')}
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Phone / WhatsApp OTP & Official Support Bottom Sheet */}
      {otpSheetSource && (
        <div
          onClick={() => setOtpSheetSource(null)}
          className="fixed inset-0 z-[10050] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden divide-y ${sheetBg}`}
          >
            <div className="px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 bg-[#FFB800]/15 text-[#D4A017]">
                  <Phone className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold">
                    {tr(lang, 'Continue with Mobile (+92)', 'موبائل نمبر (+92) سے لاگ اِن')}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    {tr(lang, 'Enter your Pakistan mobile number for SMS OTP', 'SMS او ٹی پی کے لیے اپنا پاکستانی موبائل نمبر درج کریں')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOtpSheetSource(null)}
                className="p-1.5 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                  {error}
                </div>
              )}
              {info && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
                  {info}
                </div>
              )}

              {phoneStep === 'enter_phone' ? (
                <form onSubmit={onSendOtp} className="space-y-3">
                  <div
                    dir="ltr"
                    className={`flex items-center rounded-xl border overflow-hidden ${inputBg}`}
                  >
                    <span className="px-3 py-3 border-e text-xs font-bold bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 flex items-center gap-1.5 font-mono">
                      <PakistanFlagIcon />
                      <span>+92</span>
                    </span>
                    <input
                      type="tel"
                      required
                      placeholder="03XX-XXXXXXX"
                      value={otpPhone}
                      onChange={(e) => onChangeOtpPhone(e.target.value)}
                      className="flex-1 px-3.5 py-3 text-sm font-mono font-bold bg-transparent focus:outline-none"
                    />
                  </div>
                  {requirePhoneAndWhatsapp && onChangeWhatsapp && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-zinc-500">
                          {tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')}
                        </label>
                        {otpPhone.trim() && (
                          <button
                            type="button"
                            onClick={() => onChangeWhatsapp(otpPhone)}
                            className="text-[11px] font-bold text-[#16A34A] hover:underline cursor-pointer"
                          >
                            {tr(lang, 'Same as Mobile', 'موبائل جیسا ہی')}
                          </button>
                        )}
                      </div>
                      <div
                        dir="ltr"
                        className={`flex items-center rounded-xl border overflow-hidden ${inputBg}`}
                      >
                        <span className="px-3 py-2.5 border-e text-xs font-bold bg-[#25D366]/10 border-zinc-200 dark:border-zinc-700 text-[#16A34A]">
                          WA
                        </span>
                        <input
                          type="tel"
                          required
                          placeholder="03XX-XXXXXXX"
                          value={whatsapp || ''}
                          onChange={(e) => onChangeWhatsapp(e.target.value)}
                          className="flex-1 px-3.5 py-2.5 text-sm font-mono font-bold bg-transparent focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="pr-no-recolor w-full min-h-[46px] py-2.5 rounded-xl bg-[#FFB800] hover:bg-[#f0ad00] text-[#0D0D10] font-extrabold text-sm disabled:opacity-75 cursor-pointer"
                  >
                    {loading
                      ? tr(lang, 'Sending SMS...', 'SMS کوڈ بھیجا جا رہا ہے...')
                      : tr(lang, 'Send Verification Code', 'تصدیقی کوڈ حاصل کریں')}
                  </button>
                </form>
              ) : (
                <form onSubmit={onVerifyOtp} className="space-y-3">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
                    <span className="truncate">
                      {tr(lang, 'SMS code sent to:', 'SMS کوڈ اس نمبر پر گیا:')}{' '}
                      <strong className="font-mono">{otpPhone}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={onResetPhoneStep}
                      className="text-xs font-bold text-ds-gold-deep underline shrink-0 cursor-pointer"
                    >
                      {tr(lang, 'Edit', 'تبدیل')}
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    placeholder={tr(lang, 'Enter 6-digit SMS code', '6 ہندسوں کا SMS کوڈ درج کریں')}
                    value={otpCodeInput}
                    onChange={(e) => onChangeOtpCode(e.target.value)}
                    className={`w-full px-4 py-3 rounded-xl border font-mono text-center tracking-widest text-base font-bold ${inputBg}`}
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="pr-no-recolor w-full min-h-[46px] py-2.5 rounded-xl bg-[#FFB800] hover:bg-[#f0ad00] text-[#0D0D10] font-extrabold text-sm disabled:opacity-70 cursor-pointer"
                  >
                    {loading
                      ? tr(lang, 'Verifying...', 'تصدیق ہو رہی ہے...')
                      : tr(lang, 'Verify & Sign In', 'تصدیق کر کے سائن اِن کریں')}
                  </button>
                </form>
              )}

              <a
                href={`https://wa.me/923125007782?text=${encodeURIComponent(
                  `Assalam-o-Alaikum PRO RIDER AI! Need quick sign-in support for ${role === 'partner' ? 'Driver/Captain' : 'Passenger'} portal.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-[#25D366]/50 bg-[#25D366]/10 text-[#15803D] dark:text-[#4ade80] font-bold flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" />
                <span>{tr(lang, 'Chat on Official WhatsApp (0312-5007782)', 'آفیشل واٹس ایپ ہیلپ (0312-5007782)')}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        onClick={onClose || onBackWelcome}
        className="fixed inset-0 z-[10010] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      >
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg my-auto">
          {BodyContent}
        </div>
      </div>
    );
  }

  return BodyContent;
};
