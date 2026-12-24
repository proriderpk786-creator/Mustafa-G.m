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
import { DEFAULT_PUBLIC_CONFIG } from '../config/defaultConfig';
import { CLASSIC_HOME_VISUALS } from '../config/brandAssets';
import { useTheme } from '../contexts/ThemeContext';
import { formatVehicleLabel, tr } from '../i18n/translations';
import type { Language } from '../types';
import { LanguageToggle, OFFICIAL_BRAND_LOGO, VehicleImage } from './BrandMark';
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

const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    id: 1,
    image: '/assets/aistudio/onboarding_slide_1.webp',
    titleEn: 'Your App for Fair Rides',
    titleUr: 'منصفانہ کرایوں کی آپ کی ایپ',
    descEn: 'Choose the ride that suits your budget and needs.',
    descUr: 'اپنے بجٹ اور ضرورت کے مطابق بہترین رائیڈ منتخب کریں۔',
  },
  {
    id: 2,
    image: '/assets/aistudio/onboarding_slide_2.webp',
    titleEn: 'Your Safety is Our Priority',
    titleUr: 'آپ کی حفاظت ہماری اولین ترجیح',
    descEn: 'Only verified Pro Partners. Choose by rating and vehicle.',
    descUr: 'صرف تصدیق شدہ پرو پارٹنرز۔ ریٹنگ اور گاڑی دیکھ کر انتخاب کریں۔',
  },
  {
    id: 3,
    image: '/assets/aistudio/onboarding_slide_3.webp',
    titleEn: 'Fair & Transparent Fares',
    titleUr: 'شفاف اور منصفانہ کرایہ',
    descEn: 'Agree on a fair price with no hidden charges.',
    descUr: 'بغیر کسی پوشیدہ چارجز کے باہمی رضامندی سے مناسب کرایہ طے کریں۔',
  },
  {
    id: 4,
    image: '/assets/aistudio/onboarding_slide_4.webp',
    titleEn: 'Smart AI Matching',
    titleUr: 'اسمارٹ اے آئی میچنگ',
    descEn: 'Instantly connect with the nearest available ride.',
    descUr: 'فوری طور پر قریبی دستیاب گاڑی اور ڈرائیور سے جڑیں۔',
  },
  {
    id: 5,
    image: '/assets/aistudio/onboarding_slide_5.webp',
    titleEn: 'Fast & Reliable 24/7',
    titleUr: 'تیز اور قابلِ اعتماد 24/7 سروس',
    descEn: 'Ready whenever you are, day or night.',
    descUr: 'دن ہو یا رات، جب آپ تیار ہوں ہم آپ کی خدمت کے لیے حاضر ہیں۔',
  },
];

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

const SwipeHandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M8 5H3m0 0 2-2M3 5l2 2" />
    <path d="M11 11V6.5a1.5 1.5 0 0 1 3 0V11" />
    <path d="M14 10.5a1.5 1.5 0 0 1 3 0V13" />
    <path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-4.8-2.4l-2.1-2.8a1.5 1.5 0 0 1 2.2-2l1.7 1.5V11" />
  </svg>
);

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

const transparentStickerCache = new Map<string, string>();
const transparentStickerInflight = new Map<string, Promise<string>>();

async function processTransparentSticker(src: string): Promise<string> {
  if (!src) return src;
  const cached = transparentStickerCache.get(src);
  if (cached) return cached;
  const existingPromise = transparentStickerInflight.get(src);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    try {
      const img = new Image();
      if (/^https?:\/\//i.test(src) && !src.startsWith(window.location.origin)) {
        img.crossOrigin = 'anonymous';
      }
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Sticker image failed to load'));
        img.src = src;
        if (img.complete && img.naturalWidth > 0) resolve();
      });

      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      if (!nw || !nh) return src;

      const maxDim = 920;
      const scale = Math.min(1, maxDim / Math.max(nw, nh));
      const w = Math.max(1, Math.round(nw * scale));
      const h = Math.max(1, Math.round(nh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return src;
      ctx.drawImage(img, 0, 0, w, h);

      const imageData = ctx.getImageData(0, 0, w, h);
      const data = imageData.data;
      const total = w * h;
      const bgMask = new Uint8Array(total);
      const visited = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const isBackdropPixel = (pIdx: number, lumThresh = 218, chromaThresh = 32) => {
        const o = pIdx * 4;
        if (data[o + 3] < 20) return true;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
        const chroma = maxC - minC;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        return lum >= lumThresh && minC >= 204 && chroma <= chromaThresh;
      };

      const enqueue = (idx: number) => {
        if (visited[idx]) return;
        visited[idx] = 1;
        if (isBackdropPixel(idx)) {
          bgMask[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < w; x++) {
        enqueue(x);
        enqueue((h - 1) * w + x);
      }
      for (let y = 1; y < h - 1; y++) {
        enqueue(y * w);
        enqueue(y * w + (w - 1));
      }

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0) enqueue(cur - 1);
        if (cx + 1 < w) enqueue(cur + 1);
        if (cy > 0) enqueue(cur - w);
        if (cy + 1 < h) enqueue(cur + w);
      }

      // Erase flooded exterior white backdrop pixels
      for (let i = 0; i < total; i++) {
        if (bgMask[i]) {
          data[i * 4 + 3] = 0;
        }
      }

      // Soft anti-aliased edge feather on immediate boundary pixels to eliminate white halos
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          if (bgMask[idx]) continue;
          const touchesBg =
            bgMask[idx - 1] || bgMask[idx + 1] || bgMask[idx - w] || bgMask[idx + w];
          if (!touchesBg) continue;
          const o = idx * 4;
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
          const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
          const chroma = maxC - minC;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum >= 188 && chroma <= 42) {
            const factor = Math.max(0, Math.min(1, (238 - lum) / 50));
            data[o + 3] = Math.round(data[o + 3] * factor);
          }
        }
      }

      ctx.putImageData(imageData, 0, 0);

      const resultUrl = await new Promise<string>((resolve) => {
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(URL.createObjectURL(blob));
            } else {
              resolve(canvas.toDataURL('image/png'));
            }
          },
          'image/png'
        );
      });

      transparentStickerCache.set(src, resultUrl);
      return resultUrl;
    } catch {
      return src;
    } finally {
      transparentStickerInflight.delete(src);
    }
  })();

  transparentStickerInflight.set(src, task);
  return task;
}

const TransparentStickerImg: React.FC<{
  src: string;
  alt: string;
  className?: string;
  onReady?: () => void;
  preProcessedSrc?: string;
  isDark?: boolean;
}> = ({ src, alt, className = '', onReady, preProcessedSrc, isDark = false }) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    () => preProcessedSrc || transparentStickerCache.get(src) || ''
  );

  useEffect(() => {
    const cached = preProcessedSrc || transparentStickerCache.get(src);
    if (cached) {
      setResolvedSrc(cached);
      onReady?.();
      return;
    }
    let active = true;
    void processTransparentSticker(src).then((out) => {
      if (!active) return;
      setResolvedSrc(out || src);
      onReady?.();
    });
    return () => {
      active = false;
    };
  }, [src, preProcessedSrc]);

  if (!resolvedSrc) {
    return null;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="eager"
      decoding="async"
      onLoad={() => onReady?.()}
      className={className}
      style={{
        filter: isDark
          ? 'drop-shadow(0 12px 24px rgba(244, 196, 48, 0.22)) drop-shadow(0 0 1px rgba(255, 248, 225, 0.35))'
          : 'drop-shadow(0 12px 22px rgba(180, 130, 18, 0.16))',
      }}
      draggable={false}
    />
  );
};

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
  const [slideIdx, setSlideIdx] = useState<number>(0);
  const [editorialIdx, setEditorialIdx] = useState<number>(0);
  const [emailModalOpen, setEmailModalOpen] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [otpSheetSource, setOtpSheetSource] = useState<'phone' | 'whatsapp' | null>(null);
  const [loadedMap, setLoadedMap] = useState<Record<string, boolean>>({});
  const [transparentUrls, setTransparentUrls] = useState<Record<string, string>>({});
  const touchStartXRef = useRef<number | null>(null);
  const pauseAutoUntilRef = useRef<number>(0);

  const currentSlide = ONBOARDING_SLIDES[slideIdx] || ONBOARDING_SLIDES[0];
  const currentEditorialSlide = EDITORIAL_SLIDES[editorialIdx] || EDITORIAL_SLIDES[0];
  const fleetOptions = useMemo(
    () => DEFAULT_PUBLIC_CONFIG.fleet.filter((f) => f.is_active === 1).slice(0, 7),
    []
  );

  // Preload & strip exterior white backgrounds from all 5 onboarding stickers + login hero immediately
  useEffect(() => {
    const urls = [
      ...ONBOARDING_SLIDES.map((s) => s.image),
      '/assets/aistudio/onboarding_login_hero.webp',
    ];
    let alive = true;
    urls.forEach((src) => {
      void processTransparentSticker(src).then((transparentUrl) => {
        if (!alive) return;
        setTransparentUrls((prev) =>
          prev[src] === transparentUrl ? prev : { ...prev, [src]: transparentUrl }
        );
        setLoadedMap((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
      });
    });
    return () => {
      alive = false;
    };
  }, []);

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

  // Slow, graceful auto-advance across all 5 slides (onboarding-carousel) or 2 slides (editorial-cream)
  useEffect(() => {
    if (isEditorial) {
      const timer = window.setInterval(() => {
        if (Date.now() < pauseAutoUntilRef.current) return;
        setEditorialIdx((prev) => (prev + 1) % EDITORIAL_SLIDES.length);
      }, 4600);
      return () => window.clearInterval(timer);
    }
    if (isModal || stage !== 'intro') return;
    const timer = window.setInterval(() => {
      if (Date.now() < pauseAutoUntilRef.current) return;
      setSlideIdx((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
    }, 5800);
    return () => window.clearInterval(timer);
  }, [isEditorial, isModal, stage]);

  const selectSlideManual = (idx: number) => {
    pauseAutoUntilRef.current = Date.now() + 8500;
    setSlideIdx(idx);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 35) return;
    pauseAutoUntilRef.current = Date.now() + 8500;
    if (dx < 0) {
      setSlideIdx((i) => (i + 1) % ONBOARDING_SLIDES.length);
    } else {
      setSlideIdx((i) => (i - 1 + ONBOARDING_SLIDES.length) % ONBOARDING_SLIDES.length);
    }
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
    window.history.pushState({}, '', '/privacy');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const pageCanvasBg = isDark ? 'bg-[#0B0B0F] text-white' : 'bg-white text-[#0D0D10]';
  const sheetBg = isDark
    ? 'bg-[#14151C] border-ds-gold/30 text-white'
    : 'bg-white border-zinc-200 text-[#0D0D10]';
  const inputBg = isDark
    ? 'bg-[#1B1D26] border-zinc-700 text-white placeholder:text-zinc-500'
    : 'bg-zinc-50 border-zinc-300 text-[#0D0D10] placeholder:text-zinc-400';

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
  // STAGE 1: FULL-BREATHING INTRO CAROUSEL (Right-to-Left Digital Conveyor)
  // =========================================================================
  if (!isEditorial && stage === 'intro' && !isModal) {
    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className={`min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden ${pageCanvasBg}`}
      >
        {/* Clean Minimal Header */}
        <header className="w-full max-w-2xl mx-auto px-5 sm:px-8 pt-3.5 sm:pt-5 pb-1 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="pr-no-recolor w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#050507] border border-[#DFB44B]/80 overflow-hidden shrink-0 shadow-[0_4px_14px_rgba(218,170,50,0.28)]">
              <img
                src={OFFICIAL_BRAND_LOGO}
                alt="PRO RIDER AI"
                className="w-full h-full object-cover scale-[1.06]"
              />
            </div>
            <div className="inline-flex items-center gap-1.5 min-w-0 whitespace-nowrap">
              <span className="pr-no-recolor pr-wordmark-gold-black font-display font-black text-[22px] sm:text-[26px] leading-none tracking-tight">
                PRO RIDER
              </span>
              <span className="pr-no-recolor inline-flex items-center justify-center px-1.5 py-[2px] rounded-md bg-[#0D0D10] border border-[#D4A017]/75 text-[#F5D266] font-display font-black text-[9.5px] sm:text-[10.5px] leading-none tracking-wider shadow-[0_2px_6px_rgba(0,0,0,0.28)]">
                AI
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
            <button
              type="button"
              onClick={handleHeaderSkip}
              className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:text-white'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:text-[#0D0D10] hover:border-zinc-400'
              }`}
            >
              {tr(lang, 'Skip', 'اسکپ')}
            </button>
          </div>
        </header>

        {/* Expansive Full-Height Floating Orbital Stage — Seamless in Light & Dark Themes */}
        <main
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="flex-1 min-h-0 w-full max-w-2xl mx-auto flex flex-col items-center justify-between pt-1 pb-2 select-none overflow-hidden"
        >
          {/* Floating Hero Viewport — Takes Maximum Vertical Space */}
          <div className="relative flex-1 min-h-[21rem] sm:min-h-[25rem] w-full flex items-center justify-center overflow-hidden px-4 sm:px-8">
            {/* Ambient Luminous Radial Aura & Subtle Rotating Orbital Rings */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <div
                className={`w-[19rem] h-[19rem] sm:w-[24rem] sm:h-[24rem] rounded-full blur-3xl transition-colors ${
                  isDark
                    ? 'bg-[radial-gradient(circle,rgba(244,196,48,0.18)_0%,rgba(244,196,48,0.04)_52%,transparent_72%)]'
                    : 'bg-[radial-gradient(circle,rgba(244,196,48,0.16)_0%,rgba(244,196,48,0.04)_55%,transparent_75%)]'
                }`}
              />
              <div
                className={`pr-orbit-ring-spin absolute w-[18.5rem] h-[18.5rem] sm:w-[23rem] sm:h-[23rem] rounded-full border border-dashed ${
                  isDark ? 'border-ds-gold/20' : 'border-ds-gold/25'
                }`}
              />
              <div
                className={`pr-orbit-ring-spin-reverse absolute w-[22.5rem] h-[22.5rem] sm:w-[27.5rem] sm:h-[27.5rem] rounded-full border ${
                  isDark ? 'border-ds-gold/10' : 'border-ds-gold/15'
                }`}
              />
            </div>

            {/* Slow, organic screen-emerge depth transition so sticker floats seamlessly on the canvas */}
            <AnimatePresence initial={false} mode="popLayout">
              <motion.div
                key={currentSlide.id}
                initial={{ opacity: 0, scale: 0.84, y: 20, x: 18 }}
                animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
                exit={{ opacity: 0, scale: 1.06, y: -12, x: -18 }}
                transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                className="relative z-10 w-full h-full flex items-center justify-center"
              >
                <div className="pr-orbital-float relative w-full max-w-[23rem] sm:max-w-[28rem] h-[18.5rem] sm:h-[22.5rem] flex items-center justify-center">
                  {!loadedMap[currentSlide.image] && (
                    <div
                      className={`absolute inset-8 rounded-full animate-pulse ${
                        isDark ? 'bg-white/5' : 'bg-amber-100/50'
                      }`}
                    />
                  )}
                  <TransparentStickerImg
                    src={currentSlide.image}
                    preProcessedSrc={transparentUrls[currentSlide.image]}
                    alt={currentSlide.titleEn}
                    isDark={isDark}
                    onReady={() =>
                      setLoadedMap((prev) =>
                        prev[currentSlide.image] ? prev : { ...prev, [currentSlide.image]: true }
                      )
                    }
                    className={`w-full h-full object-contain mx-auto transition-opacity duration-300 ${
                      loadedMap[currentSlide.image] ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Docked Single-Line Caption Box Right Above the Bottom Next/Arrow Bar */}
          <div className="w-full px-3 sm:px-6 pt-1 shrink-0">
            <div
              className={`w-full rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                isDark
                  ? 'bg-[#14151C]/95 border-ds-gold/30 shadow-[0_6px_20px_rgba(0,0,0,0.45)]'
                  : 'bg-[#FAF7F0] border-[#E7DAC0] shadow-xs'
              }`}
            >
              {/* Single Long Horizontal Text Line */}
              <div className="min-w-0 flex-1 overflow-hidden">
                <AnimatePresence initial={false} mode="wait">
                  <motion.div
                    key={`caption-${currentSlide.id}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                    className="flex items-center gap-1.5 whitespace-nowrap overflow-hidden text-ellipsis"
                  >
                    <span className="font-display text-[13px] sm:text-sm font-extrabold text-ds-text shrink-0">
                      {lang === 'ur' ? currentSlide.titleUr : currentSlide.titleEn}
                    </span>
                    <span className="text-ds-gold font-black shrink-0">·</span>
                    <span
                      className={`text-[11.5px] sm:text-xs font-medium truncate ${
                        isDark ? 'text-zinc-300' : 'text-zinc-600'
                      }`}
                    >
                      {lang === 'ur' ? currentSlide.descUr : currentSlide.descEn}
                    </span>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Compact Inline Progress Dots */}
              <div className="flex items-center gap-1.5 shrink-0">
                {ONBOARDING_SLIDES.map((s, idx) => {
                  const active = idx === slideIdx;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => selectSlideManual(idx)}
                      aria-label={`Slide ${idx + 1}`}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        active
                          ? 'w-4 bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216]'
                          : isDark
                          ? 'w-1.5 bg-zinc-700 hover:bg-zinc-500'
                          : 'w-1.5 bg-[#D4CFC2] hover:bg-zinc-400'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </main>

        {/* Ultra-Compact Low-Height Bottom Next Bar */}
        <section className="w-full max-w-2xl mx-auto px-0 sm:px-6 sm:pb-4 shrink-0">
          <div
            className={`w-full rounded-t-[1.5rem] sm:rounded-[1.5rem] px-5 sm:px-6 pt-2.5 pb-3 space-y-1.5 transition-colors ${
              isDark
                ? 'bg-[#14151C] border-t sm:border border-zinc-800 shadow-[0_-6px_22px_rgba(0,0,0,0.45)]'
                : 'bg-white border-t sm:border border-zinc-100 shadow-[0_-6px_24px_rgba(13,13,16,0.06)]'
            }`}
          >
            {/* Compact Top Line */}
            <button
              type="button"
              onClick={goToLogin}
              className="w-full flex items-baseline justify-between gap-2 text-start group cursor-pointer"
            >
              <span className="font-display text-sm font-extrabold leading-tight group-hover:text-[#D4A017] transition-colors">
                {tr(lang, 'Get Started', 'شروع کریں')}
              </span>
              <span className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Continue to Login & Sign Up', 'لاگ اِن اور سائن اپ پر جائیں')}
              </span>
            </button>

            <div className={`h-px w-full ${isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'}`} />

            {/* Compact Action Row */}
            <div className="flex items-center justify-between gap-3 pt-0.5">
              <button
                type="button"
                onClick={goToLogin}
                className="text-start group cursor-pointer min-w-0"
              >
                <div className="font-display text-[13.5px] font-extrabold leading-tight">
                  {tr(lang, 'Ready to Ride?', 'سفر کے لیے تیار؟')}
                </div>
                <div
                  className={`text-[11px] mt-0.5 inline-flex items-center gap-1 transition-colors ${
                    isDark ? 'text-zinc-400 group-hover:text-white' : 'text-zinc-500 group-hover:text-[#0D0D10]'
                  }`}
                >
                  <span>{tr(lang, 'Proceed to Login', 'لاگ اِن پر جائیں')}</span>
                  <ArrowRight className={`w-3 h-3 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </div>
              </button>

              <button
                type="button"
                onClick={goToLogin}
                className="inline-flex items-center gap-2.5 shrink-0 group cursor-pointer"
              >
                <div className="text-end">
                  <div className="font-display text-[13.5px] font-extrabold leading-tight">
                    {tr(lang, 'Next', 'آگے بڑھیں')}
                  </div>
                  <div className={`text-[10.5px] leading-tight whitespace-nowrap ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Go to Login Screen', 'لاگ اِن اسکرین پر جائیں')}
                  </div>
                </div>
                <span className="pr-no-recolor w-10 h-10 rounded-full bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] shadow-[0_6px_18px_rgba(212,160,23,0.42)] flex items-center justify-center shrink-0 active:scale-95 transition-all">
                  <ArrowRight className={`w-4 h-4 stroke-[2.5] ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: EXACT PASSENGER / DRIVER LOGIN SCREEN
  // =========================================================================
  const SignInHeader = (
    <header
      className={`w-full border-b shrink-0 ${
        isDark ? 'bg-[#0B0B0F] border-zinc-800/80' : 'bg-white border-zinc-100'
      }`}
    >
      <div className="w-full max-w-lg mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {!isModal && (
            <button
              type="button"
              onClick={() => setStage('intro')}
              aria-label={tr(lang, 'Back', 'واپس')}
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          )}
          <div className="pr-no-recolor w-9 h-9 rounded-xl bg-[#050507] border border-[#DFB44B]/80 overflow-hidden shrink-0 shadow-[0_4px_12px_rgba(218,170,50,0.25)]">
            <img
              src={OFFICIAL_BRAND_LOGO}
              alt="PRO RIDER AI"
              className="w-full h-full object-cover scale-[1.06]"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 min-w-0 whitespace-nowrap">
            <span className="pr-no-recolor pr-wordmark-gold-black font-display font-black text-[20px] sm:text-[22px] leading-none tracking-tight">
              PRO RIDER
            </span>
            <span className="pr-no-recolor inline-flex items-center justify-center px-1.5 py-[2px] rounded-md bg-[#0D0D10] border border-[#D4A017]/75 text-[#F5D266] font-display font-black text-[9px] sm:text-[10px] leading-none tracking-wider shadow-[0_2px_6px_rgba(0,0,0,0.28)]">
              AI
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
          <button
            type="button"
            onClick={handleHeaderSkip}
            className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isDark
                ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:text-white'
                : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'
            }`}
          >
            {isModal ? tr(lang, 'Close', 'بند کریں') : tr(lang, 'Skip', 'اسکپ')}
          </button>
        </div>
      </div>
    </header>
  );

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
          <div className="p-[1px] rounded-xl bg-gradient-to-b from-[#F9E396] via-[#D4A017] to-[#6B4E0C] shadow-[0_6px_18px_rgba(212,160,23,0.24)] shrink-0">
            <div className="w-9 h-9 rounded-[11px] bg-[#06070A] p-1 flex items-center justify-center">
              <img
                src={OFFICIAL_BRAND_LOGO}
                alt="PRO RIDER AI"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
          <div className="min-w-0">
            <div className="font-display text-[15px] font-extrabold tracking-tight leading-none text-white">
              <span className="text-[#F4C430]">PRO</span> RIDER <span className="text-[#F4C430]">AI</span>
            </div>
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
      className={`w-full flex flex-col justify-between ${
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
          : pageCanvasBg
      }`}
    >
      {isProObsidian ? (
        ProObsidianMain
      ) : isEditorial ? (
        EditorialCreamMain
      ) : (
        <>
          {SignInHeader}

          {/* Top Half: Role Switcher Pill + Borderless Hero Illustration */}
          <div className="w-full max-w-lg mx-auto px-5 sm:px-6 pt-3.5 pb-2 flex-1 flex flex-col items-center justify-center">
        {/* Role Switcher Pill: Passenger (Active Gold) | Driver / Captain */}
        <div
          className={`w-full max-w-[23rem] grid grid-cols-2 p-1 rounded-full border ${
            isDark
              ? 'bg-zinc-900 border-zinc-800'
              : 'bg-[#F0F1F4] border-zinc-200/90 shadow-2xs'
          }`}
        >
          <button
            type="button"
            onClick={() => onSwitchRole('passenger')}
            className={`min-h-[40px] px-3 py-1.5 rounded-full text-[13px] font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              role === 'passenger'
                ? 'pr-no-recolor bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] shadow-xs'
                : isDark
                ? 'text-zinc-300 hover:text-white'
                : 'text-[#18181B] hover:text-black'
            }`}
          >
            <PassengerSeatIcon className="w-4 h-4 shrink-0" />
            <span className="truncate">{tr(lang, 'Passenger', 'مسافر')}</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchRole('partner')}
            className={`min-h-[40px] px-3 py-1.5 rounded-full text-[13px] font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              role === 'partner'
                ? 'pr-no-recolor bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10] shadow-xs'
                : isDark
                ? 'text-zinc-300 hover:text-white'
                : 'text-[#18181B] hover:text-black'
            }`}
          >
            <SteeringWheelIcon className="w-4 h-4 shrink-0" />
            <span className="truncate">{tr(lang, 'Driver / Captain', 'ڈرائیور / کیپٹن')}</span>
          </button>
        </div>

        <p className={`mt-2 text-xs font-medium text-center ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
          {tr(lang, 'Switch role to ride or earn', 'رائیڈ یا کمائی کے لیے رول تبدیل کریں')}
        </p>

        {/* Generous Seamless Floating Passenger + PRO RIDER AI Car + Captain Illustration */}
        <div className="relative w-full flex-1 flex items-center justify-center py-2 sm:py-3 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div
              className={`w-[15rem] h-[15rem] sm:w-[19rem] sm:h-[19rem] rounded-full blur-3xl ${
                isDark
                  ? 'bg-[radial-gradient(circle,rgba(244,196,48,0.16)_0%,transparent_72%)]'
                  : 'bg-[radial-gradient(circle,rgba(244,196,48,0.12)_0%,transparent_72%)]'
              }`}
            />
          </div>
          <div
            className={`pr-orbital-float relative z-10 w-full max-w-[23rem] sm:max-w-[26rem] flex items-center justify-center ${
              isModal ? 'h-[8.5rem]' : 'h-[15.5rem] sm:h-[19rem]'
            }`}
          >
            <TransparentStickerImg
              src="/assets/aistudio/onboarding_login_hero.webp"
              preProcessedSrc={transparentUrls['/assets/aistudio/onboarding_login_hero.webp']}
              alt="PRO RIDER AI Passenger and Captain"
              isDark={isDark}
              className="w-full h-full object-contain mx-auto"
            />
          </div>
        </div>
      </div>

      {/* Bottom Half: Compact Elevated White Login Card */}
      <div className="w-full max-w-lg mx-auto sm:px-4 sm:pb-5 shrink-0">
        <div
          className={`w-full rounded-t-[1.75rem] sm:rounded-[1.75rem] px-5 sm:px-6 pt-4 pb-5 space-y-3 ${
            isDark
              ? 'bg-[#14151C] border-t sm:border border-zinc-800 shadow-[0_-8px_28px_rgba(0,0,0,0.45)]'
              : 'bg-white border-t sm:border border-zinc-100 shadow-[0_-8px_30px_rgba(13,13,16,0.07)]'
          }`}
        >
          <div className="text-center space-y-0.5">
            <h1 className="font-display text-[21px] sm:text-[23px] font-extrabold tracking-tight leading-snug">
              {isModal
                ? tr(lang, 'Sign in to confirm ride', 'رائیڈ کنفرم کرنے کے لیے سائن اِن کریں')
                : tr(lang, 'Welcome to Pro Rider AI', 'PRO RIDER AI میں خوش آمدید')}
            </h1>
            <p className={`text-[13px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Login or Sign Up to continue', 'جاری رکھنے کے لیے لاگ اِن یا سائن اپ کریں')}
            </p>
          </div>

          {promptBanner && (
            <div className="rounded-xl bg-amber-50 border border-ds-gold/50 px-3 py-2 text-xs font-semibold text-[#5C4100] text-center">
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

          {/* Primary Full-Width CTA: Continue with Google */}
          {showGoogleButton && (
            <button
              type="button"
              disabled={loading}
              onClick={onGoogleSignIn}
              className="pr-no-recolor w-full min-h-[52px] px-5 py-3 rounded-full bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] text-[15px] font-extrabold flex items-center justify-center gap-3 shadow-[0_8px_20px_rgba(212,160,23,0.34)] active:scale-[0.985] transition-all cursor-pointer disabled:opacity-65"
            >
              <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0 shadow-2xs">
                {GoogleBadgeSvg}
              </span>
              <span>
                {loading
                  ? tr(lang, 'Signing in...', 'سائن اِن ہو رہا ہے...')
                  : tr(lang, 'Continue with Google', 'گوگل کے ساتھ جاری رکھیں')}
              </span>
            </button>
          )}

          {/* Compact Divider + Circular Secondary Sign-In Buttons */}
          {(showEmailButton || showPhoneOtp) && (
            <>
              <div className="flex items-center gap-3 pt-0.5">
                <span className={`h-px flex-1 ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`} />
                <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                  {tr(lang, 'or continue with', 'یا دیگر آپشنز')}
                </span>
                <span className={`h-px flex-1 ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`} />
              </div>

              <div className="flex items-center justify-center gap-6 pt-0.5">
                {showEmailButton && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearMessages();
                      setEmailModalOpen(true);
                    }}
                    aria-label={tr(lang, 'Continue with Email', 'ای میل')}
                    className="group flex flex-col items-center gap-1.5 cursor-pointer"
                  >
                    <span
                      className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-xs group-active:scale-95 transition-all ${
                        isDark
                          ? 'bg-[#1B1D26] border-zinc-700 text-white group-hover:border-[#FFB800]'
                          : 'bg-white border-zinc-300 text-[#0D0D10] group-hover:border-[#FFB800] group-hover:bg-amber-50/40'
                      }`}
                    >
                      <Mail className="w-5 h-5" />
                    </span>
                    <span className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Email', 'ای میل')}
                    </span>
                  </button>
                )}

                {showPhoneOtp && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearMessages();
                      setOtpSheetSource('phone');
                    }}
                    aria-label={tr(lang, 'Continue with Phone', 'فون')}
                    className="group flex flex-col items-center gap-1.5 cursor-pointer"
                  >
                    <span
                      className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-xs group-active:scale-95 transition-all ${
                        isDark
                          ? 'bg-[#1B1D26] border-zinc-700 text-white group-hover:border-[#FFB800]'
                          : 'bg-white border-zinc-300 text-[#0D0D10] group-hover:border-[#FFB800] group-hover:bg-amber-50/40'
                      }`}
                    >
                      <Phone className="w-5 h-5" />
                    </span>
                    <span className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Phone', 'فون')}
                    </span>
                  </button>
                )}

                {showPhoneOtp && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearMessages();
                      setOtpSheetSource('whatsapp');
                    }}
                    aria-label={tr(lang, 'Continue with WhatsApp', 'واٹس ایپ')}
                    className="group flex flex-col items-center gap-1.5 cursor-pointer"
                  >
                    <span className="pr-no-recolor w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white flex items-center justify-center shadow-xs group-active:scale-95 transition-all">
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6" aria-hidden="true">
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.78 14.08c-.24.68-1.42 1.3-1.97 1.38-.51.08-1.16.11-1.87-.12-.43-.14-.99-.32-1.7-.63-2.99-1.29-4.94-4.3-5.09-4.5-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37h.57c.18 0 .43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.06 1.14 1.01 2.1 1.33 2.4 1.48.3.15.47.12.64-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.35.08.12.08.72-.16 1.4Z" />
                      </svg>
                    </span>
                    <span className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                    </span>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Direct Driver Registration CTA when Driver / Captain role is active */}
          {role === 'partner' && (
            <button
              type="button"
              onClick={() => {
                onClearMessages();
                onChangeMode('register');
                setEmailModalOpen(true);
              }}
              className={`pr-no-3d w-full min-h-[46px] px-4 py-2.5 rounded-2xl border-2 text-xs sm:text-[13px] font-extrabold flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer ${
                isDark
                  ? 'border-[#DFB44B]/65 bg-[#1B1D26] text-[#F5D680] hover:border-[#F5D680] hover:bg-[#232631]'
                  : 'border-[#0D0D10] bg-[#0D0D10] text-[#F5D680] hover:bg-[#1C1D24]'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>
                {tr(lang, 'Register as New Driver / Captain', 'نئے ڈرائیور / کیپٹن کی رجسٹریشن')}
              </span>
              <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          )}

          {/* Terms & Privacy Legal Notice */}
          <p
            className={`text-center text-[11px] leading-relaxed pt-0.5 ${
              isDark ? 'text-zinc-400' : 'text-zinc-500'
            }`}
          >
            {tr(lang, 'By continuing, you agree to our ', 'جاری رکھ کر آپ ہماری ')}{' '}
            <a
              href="/privacy"
              onClick={navigatePrivacy}
              className={`underline font-semibold ${
                isDark ? 'text-zinc-200 hover:text-[#FFB800]' : 'text-[#0D0D10] hover:text-ds-gold-deep'
              }`}
            >
              {tr(lang, 'Terms of Service', 'شرائطِ استعمال')}
            </a>{' '}
            &amp;{' '}
            <a
              href="/privacy"
              onClick={navigatePrivacy}
              className={`underline font-semibold ${
                isDark ? 'text-zinc-200 hover:text-[#FFB800]' : 'text-[#0D0D10] hover:text-ds-gold-deep'
              }`}
            >
              {tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}
            </a>
          </p>
        </div>
      </div>
        </>
      )}

      {/* Email Auth Bottom Sheet Modal */}
      {emailModalOpen && (
        <div
          onClick={() => setEmailModalOpen(false)}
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
                onClick={() => setEmailModalOpen(false)}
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
                            {onChangeVehicleCategoryId && (
                              <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900">
                                {fleetOptions.map((item) => {
                                  const sel = vehicleCategoryId === item.id;
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() => onChangeVehicleCategoryId(item.id)}
                                      className={`p-1.5 rounded-lg border text-start flex items-center gap-2 cursor-pointer ${
                                        sel ? 'border-ds-gold bg-ds-gold/15 font-bold' : 'border-transparent hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                      }`}
                                    >
                                      <VehicleImage
                                        src={item.image_url}
                                        alt={item.name}
                                        categorySlug={item.slug}
                                        className="w-8 h-6 object-contain shrink-0"
                                      />
                                      <span className="text-[11px] truncate">
                                        {formatVehicleLabel(item.name, lang).split('·')[0].trim()}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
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
                <span
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    otpSheetSource === 'whatsapp'
                      ? 'bg-[#25D366]/15 text-[#16A34A]'
                      : 'bg-[#FFB800]/15 text-[#D4A017]'
                  }`}
                >
                  {otpSheetSource === 'whatsapp' ? (
                    <MessageCircle className="w-5 h-5" />
                  ) : (
                    <Phone className="w-4 h-4" />
                  )}
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold">
                    {otpSheetSource === 'whatsapp'
                      ? tr(lang, 'Continue with WhatsApp', 'واٹس ایپ کے ذریعے لاگ اِن')
                      : tr(lang, 'Continue with Mobile (+92)', 'موبائل نمبر (+92) سے لاگ اِن')}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    {otpSheetSource === 'whatsapp'
                      ? tr(lang, 'Enter WhatsApp / mobile number for quick sign-in', 'فوری لاگ اِن کے لیے واٹس ایپ / موبائل نمبر درج کریں')
                      : tr(lang, 'Enter your Pakistan mobile number to continue', 'جاری رکھنے کے لیے اپنا موبائل نمبر درج کریں')}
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
