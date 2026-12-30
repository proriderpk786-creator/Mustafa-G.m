import React, { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { STUDIO_FLEET_IMAGES } from '../../config/brandAssets';
import heroMobilityImg from '../../assets/images/hero_mobility_pakistan_1794584048013.webp';
const fallbackSedanHeroImg = STUDIO_FLEET_IMAGES.premium;
import { BrandLogo, LanguageToggle } from '../../components/BrandMark';
import { OnboardingAuthShell } from '../../components/OnboardingAuthShell';
import {
  formatFirebaseAuthError,
  normalizePakistanPhoneE164,
  useFirebase,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { tr } from '../../i18n/translations';
import type { Language, User } from '../../types';
import { apiRequest, isBackendOfflineError, setRoleToken, setStoredRoleUser } from '../../utils/api';
import { isValidMobileDigits } from '../../utils/phonePrivacy';

interface PassengerAuthProps {
  lang: Language;
  onChangeLang: (l: Language) => void;
  onAuthenticated: (token: string, user: User) => void;
  onBackWelcome: () => void;
  isModal?: boolean;
  onClose?: () => void;
  promptBanner?: string;
}

type AuthMode = 'login' | 'register' | 'forgot';

export const PassengerAuth: React.FC<PassengerAuthProps> = ({
  lang,
  onChangeLang,
  onAuthenticated,
  onBackWelcome,
  isModal = false,
  onClose,
  promptBanner,
}) => {
  const { authLayout, isDark, uiControls } = useTheme();
  const {
    firebaseUser,
    signOutFirebase,
    signInWithGooglePopup,
    registerWithFirebaseEmail,
    signInWithFirebaseEmail,
    resendFirebaseEmailVerification,
    reloadFirebaseUser,
    sendFirebasePasswordReset,
    sendFirebasePhoneOtp,
    confirmFirebasePhoneOtp,
    ensureFirebaseCloudSession,
    redirectAuthUser,
    redirectError,
    clearRedirectState,
  } = useFirebase();

  const [mode, setMode] = useState<AuthMode>('login');
  const [authType, setAuthType] = useState<'email' | 'phone'>(() =>
    !uiControls.authShowEmail && uiControls.authShowPhoneOtp ? 'phone' : 'email'
  );
  const [phoneStep, setPhoneStep] = useState<'enter_phone' | 'enter_otp'>('enter_phone');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [city, setCity] = useState('Islamabad');
  const [emailVerificationPending, setEmailVerificationPending] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingAction, setLoadingAction] = useState<'google' | 'email' | 'otp' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (authType === 'email' && !uiControls.authShowEmail && uiControls.authShowPhoneOtp) {
      setAuthType('phone');
    } else if (authType === 'phone' && !uiControls.authShowPhoneOtp && uiControls.authShowEmail) {
      setAuthType('email');
    }
  }, [uiControls.authShowEmail, uiControls.authShowPhoneOtp, authType]);

  const requirePhoneAndWhatsapp = Boolean(uiControls.authRequirePhoneAndWhatsapp);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!isValidMobileDigits(otpPhone)) {
      setError(tr(lang, 'Please enter a valid mobile number (e.g. 03125007782).', 'درست موبائل نمبر درج کریں۔'));
      return;
    }
    if (requirePhoneAndWhatsapp && !isValidMobileDigits(whatsapp || otpPhone)) {
      setError(tr(lang, 'Please enter a valid WhatsApp number (e.g. 03125007782).', 'درست واٹس ایپ نمبر درج کریں۔'));
      return;
    }
    if (requirePhoneAndWhatsapp && !whatsapp.trim()) {
      setWhatsapp(otpPhone.trim());
    }
    setLoading(true);
    setLoadingAction('otp');
    try {
      const confirmation = await sendFirebasePhoneOtp(otpPhone.trim(), 'pr-passenger-recaptcha');
      setPhoneConfirmation(confirmation);
      setOtpCodeInput('');
      setPhoneStep('enter_otp');
      const e164 = normalizePakistanPhoneE164(otpPhone.trim());
      setInfo(
        tr(
          lang,
          `SMS verification code sent to ${e164}. Enter the 6-digit code from your phone.`,
          `تصدیقی SMS کوڈ ${e164} پر بھیج دیا گیا ہے۔ موبائل پر آنے والا 6 ہندسوں کا کوڈ درج کریں۔`
        )
      );
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Phone OTP'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const code = otpCodeInput.trim();
    if (!/^\d{6}$/.test(code)) {
      setError(tr(lang, 'Please enter the 6-digit SMS code sent to your phone.', 'موبائل پر موصول ہونے والا 6 ہندسوں کا کوڈ درج کریں۔'));
      return;
    }
    if (!phoneConfirmation) {
      setPhoneStep('enter_phone');
      setError(tr(lang, 'Please request a new SMS code first.', 'براہ کرم دوبارہ SMS کوڈ منگوائیں۔'));
      return;
    }
    setLoading(true);
    setLoadingAction('otp');
    try {
      const effectiveWa = whatsapp.trim() || otpPhone.trim();
      const { idToken, user: fbUser } = await confirmFirebasePhoneOtp(
        phoneConfirmation,
        code,
        'passenger',
        city,
        lang
      );
      await finalizeSession(idToken, fbUser, fullName, {
        phone: otpPhone.trim() || fbUser.phoneNumber || '',
        whatsapp: effectiveWa || fbUser.phoneNumber || '',
        fullName: fullName.trim() || undefined,
      });
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Phone OTP'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const buildFirebaseUserRecord = (
    fbUser: {
      uid: string;
      displayName: string | null;
      email: string | null;
      phoneNumber: string | null;
    },
    fallbackName?: string,
    phoneOverrides?: { phone?: string; whatsapp?: string; fullName?: string }
  ): User => ({
    id: fbUser.uid,
    role: 'passenger',
    full_name:
      fbUser.displayName ||
      phoneOverrides?.fullName ||
      fallbackName ||
      fbUser.email?.split('@')[0] ||
      (fbUser.phoneNumber ? `Rider ${fbUser.phoneNumber.slice(-4)}` : 'Verified Passenger'),
    phone: fbUser.phoneNumber || phoneOverrides?.phone || phone || '',
    whatsapp: phoneOverrides?.whatsapp || fbUser.phoneNumber || phoneOverrides?.phone || phone || '',
    email: fbUser.email || email || `${fbUser.uid}@prorider.pk`,
    city,
    phone_verified: 1,
    notify_push: 1,
    notify_sms: 1,
    status: 'active',
    created_at: new Date().toISOString(),
  });

  const finalizeSession = async (
    idToken: string,
    fbUser: { uid: string; displayName: string | null; email: string | null; phoneNumber: string | null },
    fallbackName?: string,
    phoneOverrides?: { phone?: string; whatsapp?: string; fullName?: string }
  ) => {
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/google/firebase', {
        method: 'POST',
        body: {
          idToken,
          role: 'passenger',
          city,
          ...(phoneOverrides?.phone ? { phone: phoneOverrides.phone } : {}),
          ...(phoneOverrides?.whatsapp ? { whatsapp: phoneOverrides.whatsapp } : {}),
          ...(phoneOverrides?.fullName ? { fullName: phoneOverrides.fullName } : {}),
        },
      });
      const enrichedUser: User = { ...res.user, firebase_uid: fbUser.uid };
      setRoleToken('passenger', res.token, fbUser.uid);
      setStoredRoleUser('passenger', enrichedUser, fbUser.uid);
      onAuthenticated(res.token, enrichedUser);
      return;
    } catch (err) {
      if (!isBackendOfflineError(err)) {
        throw err;
      }
      const firebaseSessionToken = `pr_fb_${idToken.slice(0, 32)}`;
      const localUser: User = {
        ...buildFirebaseUserRecord(fbUser, fallbackName, phoneOverrides),
        firebase_uid: fbUser.uid,
      };
      setRoleToken('passenger', firebaseSessionToken, fbUser.uid);
      setStoredRoleUser('passenger', localUser, fbUser.uid);
      onAuthenticated(firebaseSessionToken, localUser);
    }
  };

  useEffect(() => {
    if (redirectError) {
      setError(redirectError);
      clearRedirectState();
    }
  }, [redirectError, clearRedirectState]);

  useEffect(() => {
    if (!redirectAuthUser) return;
    let active = true;
    setLoading(true);
    redirectAuthUser
      .getIdToken()
      .then((tk) => (active ? finalizeSession(tk, redirectAuthUser) : undefined))
      .catch((err) => {
        if (active) setError(formatFirebaseAuthError(err, 'Google'));
      })
      .finally(() => {
        clearRedirectState();
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [redirectAuthUser]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    setLoadingAction('google');
    try {
      const { idToken, user: fbUser } = await signInWithGooglePopup('passenger', city, lang);
      await finalizeSession(idToken, fbUser);
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Google'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError(tr(lang, 'Please enter a valid email address.', 'درست ای میل ایڈریس درج کریں۔'));
      return;
    }

    if (mode === 'forgot') {
      setLoading(true);
      try {
        await sendFirebasePasswordReset(cleanEmail);
        setInfo(
          tr(
            lang,
            `Password reset link sent to ${cleanEmail}. Check your inbox and Spam folder.`,
            `پاس ورڈ ری سیٹ لنک ${cleanEmail} پر بھیج دیا گیا ہے۔ اپنا ان باکس یا Spam چیک کریں۔`
          )
        );
      } catch (err: any) {
        try {
          const fallback = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: { phone: phone || cleanEmail, role: 'passenger' },
          });
          setInfo(fallback.message);
        } catch {
          setError(formatFirebaseAuthError(err, 'Password Reset'));
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password || password.length < 6) {
      setError(tr(lang, 'Password must be at least 6 characters.', 'پاس ورڈ کم از کم 6 حروف کا ہونا ضروری ہے۔'));
      return;
    }

    if (mode === 'register' && !fullName.trim()) {
      setError(tr(lang, 'Please enter your full name.', 'اپنا پورا نام درج کریں۔'));
      return;
    }
    if (mode === 'register' && requirePhoneAndWhatsapp) {
      if (!isValidMobileDigits(phone)) {
        setError(tr(lang, 'A valid 10+ digit Mobile Number is required.', 'موبائل نمبر درج کرنا لازمی ہے۔'));
        return;
      }
      if (!isValidMobileDigits(whatsapp)) {
        setError(tr(lang, 'A valid 10+ digit WhatsApp Number is required.', 'واٹس ایپ نمبر درج کرنا لازمی ہے۔'));
        return;
      }
    }

    setLoading(true);
    setLoadingAction('email');
    try {
      if (mode === 'register') {
        try {
          const res = await registerWithFirebaseEmail({
            fullName,
            email: cleanEmail,
            password,
            role: 'passenger',
            city,
            lang,
          });
          void apiRequest('/api/auth/passenger/register', {
            method: 'POST',
            body: {
              fullName,
              phone: phone.trim(),
              whatsapp: whatsapp.trim() || phone.trim(),
              email: cleanEmail,
              city,
              password,
              acceptedPolicy: true,
            },
          }).catch(() => {});

          if (res.emailVerified) {
            await finalizeSession(res.idToken, res.user, fullName);
          } else {
            setEmailVerificationPending(true);
            setInfo(
              tr(
                lang,
                `A verification link has been sent to ${cleanEmail}. Click the link in your email, then tap "I've Verified — Continue".`,
                `تصدیقی لنک ${cleanEmail} پر بھیجا گیا ہے۔ لنک پر کلک کر کے نیچے بٹن دبائیں۔`
              )
            );
          }
        } catch (fbErr: any) {
          const code = String(fbErr?.code || '');
          if (
            code === 'auth/operation-not-allowed' ||
            code === 'auth/unauthorized-domain' ||
            code === 'auth/network-request-failed'
          ) {
            try {
              const expressRes = await apiRequest<{ token: string; user: User }>('/api/auth/passenger/register', {
                method: 'POST',
                body: {
                  fullName,
                  phone: phone.trim(),
                  whatsapp: whatsapp.trim() || phone.trim(),
                  email: cleanEmail,
                  city,
                  password,
                  acceptedPolicy: true,
                },
              });
              const fallbackFb =
                firebaseUser?.email?.toLowerCase() === cleanEmail
                  ? firebaseUser
                  : await ensureFirebaseCloudSession('passenger', city, lang);
              const syncedUser: User = {
                ...expressRes.user,
                ...(fallbackFb?.uid ? { firebase_uid: fallbackFb.uid } : {}),
              };
              const storageUid = syncedUser.firebase_uid || syncedUser.id;
              setRoleToken('passenger', expressRes.token, storageUid);
              setStoredRoleUser('passenger', syncedUser, storageUid);
              onAuthenticated(expressRes.token, syncedUser);
              return;
            } catch (apiFallbackErr) {
              if (isBackendOfflineError(apiFallbackErr)) {
                throw fbErr;
              }
              throw apiFallbackErr;
            }
          }
          throw fbErr;
        }
      } else {
        try {
          const expressRes = await apiRequest<{ token: string; user: User }>('/api/auth/passenger/login', {
            method: 'POST',
            body: { identifier: cleanEmail, password },
          });
          let syncedFbUid: string | undefined;
          if (firebaseUser && firebaseUser.email?.toLowerCase() === cleanEmail) {
            syncedFbUid = firebaseUser.uid;
          } else {
            if (firebaseUser && firebaseUser.email?.toLowerCase() !== cleanEmail) {
              await signOutFirebase().catch(() => {});
            }
            try {
              const fbSync = await signInWithFirebaseEmail({
                email: cleanEmail,
                password,
                role: 'passenger',
                city,
                lang,
              });
              syncedFbUid = fbSync.user.uid;
            } catch {
              // Express-only credential without matching Firebase Auth account: establish cloud session
              const cloudFallback = await ensureFirebaseCloudSession('passenger', city, lang);
              syncedFbUid = cloudFallback?.uid;
            }
          }
          const enrichedUser: User = {
            ...expressRes.user,
            ...(syncedFbUid ? { firebase_uid: syncedFbUid } : {}),
          };
          const storageUid = syncedFbUid || enrichedUser.id;
          setRoleToken('passenger', expressRes.token, storageUid);
          setStoredRoleUser('passenger', enrichedUser, storageUid);
          onAuthenticated(expressRes.token, enrichedUser);
          return;
        } catch (apiErr: any) {
          if (!isBackendOfflineError(apiErr) && apiErr?.status !== 401) {
            throw apiErr;
          }
          const fbRes = await signInWithFirebaseEmail({
            email: cleanEmail,
            password,
            role: 'passenger',
            city,
            lang,
          });
          if (!fbRes.emailVerified) {
            setEmailVerificationPending(true);
            setInfo(
              tr(
                lang,
                `Please verify your email (${cleanEmail}) using the link sent to your inbox, then tap "I've Verified — Continue".`,
                `براہ کرم ${cleanEmail} کی تصدیق لنک کے ذریعے مکمل کریں۔`
              )
            );
            return;
          }
          await finalizeSession(fbRes.idToken, fbRes.user);
        }
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Email'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const handleCheckEmailVerified = async () => {
    setError(null);
    setLoading(true);
    try {
      const reloaded = await reloadFirebaseUser('passenger', city, lang);
      if (!reloaded) {
        setError(tr(lang, 'Session expired. Please sign in again.', 'سیشن ختم ہو گیا ہے۔ دوبارہ سائن ان کریں۔'));
        setEmailVerificationPending(false);
        return;
      }
      if (!reloaded.emailVerified) {
        setError(
          tr(
            lang,
            'Your email is not verified yet. Open the verification email in your inbox (or Spam), click the link, then try again.',
            'آپ کی ای میل ابھی تک تصدیق نہیں ہوئی۔ ای میل ان باکس یا Spam چیک کریں اور لنک پر کلک کریں۔'
          )
        );
        return;
      }
      await finalizeSession(reloaded.idToken, reloaded.user, fullName);
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Email Verification'));
    } finally {
      setLoading(false);
    }
  };

  const AuthCardBody = (
    <div
      className={`w-full border border-ds-gold/40 bg-white p-6 sm:p-8 shadow-xl space-y-5 ${
        authLayout === 'hero-sheet' ? 'rounded-t-[2rem] sm:rounded-3xl' : 'rounded-3xl'
      }`}
    >
      {authLayout === 'hero-sheet' && (
        <div className="w-12 h-1.5 rounded-full bg-ds-gold/50 mx-auto sm:hidden -mt-2" />
      )}

      <div className="space-y-1 text-center sm:text-start">
        <p className="text-xs font-bold uppercase tracking-widest text-ds-gold-deep">
          {tr(lang, 'Passenger Portal', 'مسافر پورٹل')}
        </p>
        <h1 className="font-display text-2xl font-bold text-ds-text">
          {mode === 'login'
            ? tr(lang, 'Welcome Back', 'خوش آمدید')
            : mode === 'register'
            ? tr(lang, 'Create Passenger Account', 'نیا مسافر اکاؤنٹ بنائیں')
            : tr(lang, 'Reset Password', 'پاس ورڈ ری سیٹ کریں')}
        </h1>
        <p className="text-xs text-zinc-500">
          {tr(
            lang,
            'Sign in securely with Google or your Email & Password.',
            'گوگل یا ای میل اور پاس ورڈ سے محفوظ طریقے سے لاگ اِن کریں۔'
          )}
        </p>
      </div>

      {promptBanner && (
        <div className="rounded-xl bg-amber-50 border border-ds-gold/50 px-3.5 py-2.5 text-xs font-semibold text-[#5C4100] leading-relaxed">
          {promptBanner}
        </div>
      )}

      {/* Mode Switcher: Login vs Register */}
      {!emailVerificationPending && (
        <div className="space-y-4">
          <div
            className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border text-xs font-semibold ${
              isDark ? 'bg-ds-obsidian-elevated border-ds-gold/25' : 'bg-zinc-100 border-ds-gold/30'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setInfo(null);
              }}
              className={`min-h-ds-touch py-2 rounded-lg transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'pr-gold-cta font-bold'
                  : isDark
                  ? 'text-zinc-300 hover:text-white'
                  : 'text-zinc-600 hover:text-ds-text'
              }`}
            >
              {tr(lang, 'Login', 'سائن اِن')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
                setInfo(null);
              }}
              className={`min-h-ds-touch py-2 rounded-lg transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'pr-gold-cta font-bold'
                  : isDark
                  ? 'text-zinc-300 hover:text-white'
                  : 'text-zinc-600 hover:text-ds-text'
              }`}
            >
              {tr(lang, 'Register', 'رجسٹر')}
            </button>
          </div>

          {/* PROMINENT ENLARGED GOOGLE SIGN-IN CTA */}
          {mode !== 'forgot' && uiControls.authShowGoogle && (
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="pr-no-recolor pr-ref-primary-btn group w-full min-h-[4.625rem] px-4 sm:px-5 py-3.5 rounded-2xl border-2 border-ds-gold bg-ds-obsidian hover:bg-[#191921] text-white shadow-[0_12px_30px_rgba(13,13,16,0.28)] active:scale-[0.99] transition-all flex items-center justify-between gap-3.5 disabled:opacity-85 cursor-pointer"
            >
              <span className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                <span className="w-12 h-12 sm:w-13 sm:h-13 rounded-xl bg-white flex items-center justify-center shrink-0 shadow-md border border-ds-gold/50">
                  <svg className="w-7 h-7 sm:w-8 sm:h-8" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.19v3.15C3.17 21.32 7.22 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.19C.43 8.12 0 9.87 0 12s.43 3.88 1.19 5.42l4.09-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.22 0 3.17 2.68 1.19 6.58l4.09 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                </span>
                <span className="text-start min-w-0">
                  <span className="block font-display text-lg sm:text-xl font-black tracking-wide uppercase text-white leading-tight">
                    {tr(lang, 'SIGN IN WITH GOOGLE', 'گوگل کے ساتھ سائن اِن کریں')}
                  </span>
                  <span className="block text-xs sm:text-sm font-bold text-ds-gold-bright leading-tight mt-0.5 truncate">
                    {tr(lang, 'One-Tap Google Account Login', 'گوگل اکاؤنٹ کے ذریعے فوری رسائی')}
                  </span>
                </span>
              </span>
              <ArrowRight
                className={`w-6 h-6 text-ds-gold-bright shrink-0 transition-transform ${
                  lang === 'ur' ? 'rotate-180 group-hover:-translate-x-0.5' : 'group-hover:translate-x-0.5'
                }`}
              />
            </button>
          )}

          {mode !== 'forgot' && uiControls.authShowFacebookComingSoon && (
            <button
              type="button"
              onClick={() =>
                setInfo(
                  tr(
                    lang,
                    'Facebook Login is coming soon! Please use Google, Email, or Phone OTP.',
                    'فیس بک لاگ اِن جلد شامل کیا جا رہا ہے! فی الحال گوگل، ای میل یا فون او ٹی پی استعمال کریں۔'
                  )
                )
              }
              className="w-full min-h-ds-touch-md px-4 py-2.5 rounded-2xl border border-[#1877F2]/40 bg-[#1877F2]/10 hover:bg-[#1877F2]/15 text-[#1877F2] font-bold text-xs flex items-center justify-between gap-3 cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#1877F2] text-white font-black text-sm flex items-center justify-center shrink-0">
                  f
                </span>
                <span>{tr(lang, 'Continue with Facebook', 'فیس بک کے ساتھ جاری رکھیں')}</span>
              </span>
              <span className="text-ds-2xs font-bold uppercase px-2 py-0.5 rounded-full bg-[#1877F2]/15">
                {tr(lang, 'Coming Soon', 'جلد آ رہا ہے')}
              </span>
            </button>
          )}

          {mode !== 'forgot' && uiControls.authShowEmail && uiControls.authShowPhoneOtp && (
            <>
              <div className="relative flex items-center justify-center">
                <div className="absolute inset-0 flex items-center">
                  <div className={`w-full border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`} />
                </div>
                <span
                  className={`relative px-3 text-ds-micro font-bold uppercase tracking-wider ${
                    isDark ? 'bg-ds-obsidian-soft text-zinc-400' : 'bg-white text-zinc-500'
                  }`}
                >
                  {tr(lang, 'Or sign in with', 'یا بذریعہ ای میل / فون')}
                </span>
              </div>

              <div
                className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border text-xs font-bold ${
                  isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-100 border-zinc-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setAuthType('email');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-ds-touch py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    authType === 'email'
                      ? 'bg-ds-obsidian text-ds-gold-bright shadow-xs pr-no-recolor'
                      : isDark
                      ? 'text-zinc-300 hover:text-white'
                      : 'text-zinc-700 hover:text-black'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Email', 'ای میل')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthType('phone');
                    setPhoneStep('enter_phone');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-ds-touch py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    authType === 'phone'
                      ? 'bg-ds-obsidian text-ds-gold-bright shadow-xs pr-no-recolor'
                      : isDark
                      ? 'text-zinc-300 hover:text-white'
                      : 'text-zinc-700 hover:text-black'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Phone OTP', 'فون نمبر')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {authType === 'phone' && uiControls.authShowPhoneOtp && mode !== 'forgot' && !emailVerificationPending && (
        <div className="space-y-4 text-xs">
          {phoneStep === 'enter_phone' ? (
            <form onSubmit={handleSendOtp} className="space-y-3">
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tr(lang, 'Mobile Number (e.g. 03125007782)', 'موبائل نمبر (مثلاً 03125007782)')}
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
                  <input
                    type="tel"
                    required
                    placeholder="03125007782"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(e.target.value)}
                    className="w-full ps-9 pe-3 py-3 rounded-xl border border-zinc-300 font-mono text-sm font-bold bg-white"
                  />
                </div>
              </div>
              {requirePhoneAndWhatsapp && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-zinc-700">
                      {tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')}
                    </label>
                    {otpPhone.trim() && (
                      <button
                        type="button"
                        onClick={() => setWhatsapp(otpPhone)}
                        className="text-[11px] font-bold text-emerald-700 hover:underline"
                      >
                        {tr(lang, 'Same as Mobile', 'موبائل جیسا ہی')}
                      </button>
                    )}
                  </div>
                  <input
                    type="tel"
                    required
                    placeholder="03125007782"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-300 font-mono text-sm font-bold bg-white"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-75"
              >
                {loading
                  ? tr(lang, 'Sending SMS...', 'SMS کوڈ بھیجا جا رہا ہے...')
                  : tr(lang, 'Send SMS OTP Code', 'او ٹی پی کوڈ بھیجیں')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between">
                <span>{tr(lang, 'SMS code sent to:', 'SMS کوڈ اس نمبر پر گیا ہے:')} <strong className="font-mono">{otpPhone}</strong></span>
                <button
                  type="button"
                  onClick={() => {
                    setPhoneStep('enter_phone');
                    setPhoneConfirmation(null);
                    setOtpCodeInput('');
                  }}
                  className="text-xs font-bold text-ds-gold-deep underline"
                >
                  {tr(lang, 'Edit', 'تبدیل')}
                </button>
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tr(lang, 'Enter 6-Digit SMS Verification Code', '6 ہندسوں کا SMS تصدیقی کوڈ درج کریں')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  placeholder="------"
                  value={otpCodeInput}
                  onChange={(e) => setOtpCodeInput(e.target.value)}
                  className="w-full px-4 py-3.5 rounded-xl border border-zinc-300 font-mono text-center tracking-widest text-lg font-bold bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-85"
              >
                {loading ? tr(lang, 'Verifying...', 'تصدیق ہو رہی ہے...') : tr(lang, 'Verify & Sign In', 'تصدیق کر کے سائن اِن کریں')}
              </button>
            </form>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium leading-relaxed">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium leading-relaxed">
          {info}
        </div>
      )}

      {emailVerificationPending ? (
        <div className="space-y-4 text-xs text-center">
          <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
            <Mail className="w-9 h-9 text-ds-gold mx-auto" />
            <p className="font-bold text-sm text-ds-text">
              {tr(lang, 'Verify Your Email Address', 'اپنے ای میل ایڈریس کی تصدیق کریں')}
            </p>
            <p className="text-zinc-600 leading-relaxed">
              {tr(
                lang,
                `Open the verification email sent to ${email} and click the verification link (check Spam if needed).`,
                `ای میل (${email}) پر بھیجے گئے تصدیقی لنک پر کلک کریں۔`
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleCheckEmailVerified}
            className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            {loading
              ? tr(lang, 'Checking Verification...', 'تصدیق چیک ہو رہی ہے...')
              : tr(lang, "I've Verified — Continue", 'تصدیق مکمل — آگے بڑھیں')}
          </button>

          <button
            type="button"
            onClick={() => {
              const localUid = firebaseUser?.uid || `USR_FB_${Date.now()}`;
              const localUser: User = {
                id: localUid,
                role: 'passenger',
                full_name: fullName.trim() || firebaseUser?.displayName || email.split('@')[0] || 'Passenger',
                phone: phone.trim() || '',
                whatsapp: whatsapp.trim() || phone.trim() || '',
                email: email.trim() || firebaseUser?.email || `${localUid}@prorider.pk`,
                city,
                phone_verified: 1,
                notify_push: 1,
                notify_sms: 1,
                status: 'active',
                created_at: new Date().toISOString(),
                ...(firebaseUser ? { firebase_uid: firebaseUser.uid } : {}),
              };
              const token = `pr_bypass_${Date.now()}`;
              setRoleToken('passenger', token, localUid);
              setStoredRoleUser('passenger', localUser, localUid);
              onAuthenticated(token, localUser);
            }}
            className="w-full py-3 rounded-xl border border-zinc-300 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-xs flex items-center justify-center gap-2"
          >
            {tr(lang, 'Continue Directly (Skip Verification)', 'براہ راست جاری رکھیں (تصدیق کے بغیر)')}
          </button>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                setEmailVerificationPending(false);
                setError(null);
              }}
              className="text-zinc-500 hover:text-ds-text font-semibold"
            >
              {tr(lang, '← Change Email', '← ای میل تبدیل کریں')}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                try {
                  await resendFirebaseEmailVerification();
                  setInfo(tr(lang, 'Verification email resent! Please check your inbox.', 'تصدیقی ای میل دوبارہ بھیج دی گئی ہے۔'));
                } catch (err: any) {
                  setError(formatFirebaseAuthError(err, 'Verification Email'));
                }
              }}
              className="text-ds-gold-deep hover:underline font-semibold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              {tr(lang, 'Resend Link', 'لنک دوبارہ بھیجیں')}
            </button>
          </div>
        </div>
      ) : (authType === 'email' && uiControls.authShowEmail) || mode === 'forgot' ? (
        <form onSubmit={handleEmailSubmit} className="space-y-4 text-xs">
          {mode === 'register' && (
            <>
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tr(lang, 'Full Name', 'مکمل نام')}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
                  <input
                    type="text"
                    required
                    placeholder={tr(lang, 'e.g. Ali Ahmed', 'مثال: علی احمد')}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-zinc-200 font-medium focus:ring-2 focus:ring-ds-gold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {requirePhoneAndWhatsapp
                      ? tr(lang, 'Mobile Number *', 'موبائل نمبر (لازمی) *')
                      : tr(lang, 'Mobile (Optional)', 'موبائل نمبر (اختیاری)')}
                  </label>
                  <input
                    type="tel"
                    required={requirePhoneAndWhatsapp}
                    placeholder="03XXXXXXXXX"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'City', 'شہر')}
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white"
                  >
                    <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                    <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                    <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                    <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {requirePhoneAndWhatsapp
                    ? tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')
                    : tr(lang, 'WhatsApp (Optional)', 'واٹس ایپ نمبر (اختیاری)')}
                </label>
                <input
                  type="tel"
                  required={requirePhoneAndWhatsapp}
                  placeholder="03XXXXXXXXX"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 font-mono"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-semibold text-zinc-700 mb-1">
              {tr(lang, 'Email Address', 'ای میل ایڈریس')}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
              <input
                type="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-zinc-200 font-medium focus:ring-2 focus:ring-ds-gold"
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-zinc-700">
                  {tr(lang, 'Password', 'پاس ورڈ')}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-ds-micro font-semibold text-ds-gold-deep hover:underline"
                >
                  {tr(lang, 'Forgot Password?', 'پاس ورڈ بھول گئے؟')}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full ps-9 pe-10 py-2.5 rounded-xl border border-zinc-200 font-medium focus:ring-2 focus:ring-ds-gold"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute end-3 top-2.5 text-zinc-400 hover:text-ds-gold"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm transition-transform hover:scale-[1.01] flex items-center justify-center gap-2 disabled:opacity-85"
          >
            {loading
              ? tr(lang, 'Please wait...', 'براہ کرم انتظار کریں...')
              : mode === 'login'
              ? tr(lang, 'Sign In', 'سائن ان کریں')
              : mode === 'register'
              ? tr(lang, 'Create Passenger Account', 'اکاؤنٹ رجسٹر کریں')
              : tr(lang, 'Send Password Reset Email', 'پاس ورڈ ری سیٹ ای میل بھیجیں')}
          </button>

          {mode === 'forgot' && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfo(null);
                }}
                className="text-xs font-semibold text-zinc-500 hover:text-ds-text"
              >
                {tr(lang, '← Back to Sign In', '← واپس سائن ان پر جائیں')}
              </button>
            </div>
          )}
        </form>
      ) : null}

      {uiControls.authShowComingSoonFooter && (
        <div className="pt-3 border-t border-zinc-200 text-center space-y-2.5">
          <p className="text-ds-2xs font-bold uppercase tracking-widest text-zinc-400">
            {tr(lang, 'FACEBOOK & VOICE AUTH · COMING SOON', 'فیس بک اور مزید فیچرز جلد آ رہے ہیں')}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() =>
                setInfo(tr(lang, 'Facebook login coming soon.', 'فیس بک لاگ اِن جلد آ رہا ہے۔'))
              }
              aria-label="Facebook Coming Soon"
              className="w-10 h-10 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[#1877F2] font-black text-base flex items-center justify-center"
            >
              f
            </button>
            <button
              type="button"
              onClick={() => {
                if (uiControls.authShowPhoneOtp) setAuthType('phone');
              }}
              aria-label="Phone OTP Login"
              className="w-10 h-10 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-600 flex items-center justify-center"
            >
              <Phone className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (
    authLayout === 'pro-obsidian' ||
    authLayout === 'onboarding-carousel' ||
    authLayout === 'editorial-cream'
  ) {
    return (
      <OnboardingAuthShell
        variant={authLayout}
        role="passenger"
        lang={lang}
        onChangeLang={onChangeLang}
        onBackWelcome={onBackWelcome}
        isModal={isModal}
        onClose={onClose}
        promptBanner={promptBanner}
        loading={loading}
        loadingAction={loadingAction}
        error={error}
        info={info}
        onClearMessages={() => {
          setError(null);
          setInfo(null);
        }}
        onSwitchRole={(nextRole) => {
          if (nextRole === 'partner') {
            if (onClose) onClose();
            import('../../utils/inAppHistory').then((m) => m.switchToPortal('partner'));
          }
        }}
        phoneStep={phoneStep}
        otpPhone={otpPhone}
        otpCodeInput={otpCodeInput}
        onChangeOtpPhone={setOtpPhone}
        onChangeOtpCode={setOtpCodeInput}
        onResetPhoneStep={() => {
          setPhoneStep('enter_phone');
          setPhoneConfirmation(null);
          setOtpCodeInput('');
        }}
        onSendOtp={handleSendOtp}
        onVerifyOtp={handleVerifyOtp}
        onGoogleSignIn={handleGoogleSignIn}
        mode={mode}
        onChangeMode={setMode}
        email={email}
        onChangeEmail={setEmail}
        password={password}
        onChangePassword={setPassword}
        fullName={fullName}
        onChangeFullName={setFullName}
        phone={phone}
        onChangePhone={setPhone}
        whatsapp={whatsapp}
        onChangeWhatsapp={setWhatsapp}
        city={city}
        onChangeCity={setCity}
        onSubmitEmail={handleEmailSubmit}
        emailVerificationPending={emailVerificationPending}
        onCancelEmailVerification={() => {
          setEmailVerificationPending(false);
          setError(null);
        }}
        onCheckEmailVerified={handleCheckEmailVerified}
        onSkipEmailVerification={async () => {
          const fbUser = firebaseUser || (await ensureFirebaseCloudSession('passenger', city, lang));
          const localUid = fbUser?.uid || `USR_FB_${Date.now()}`;
          const localUser: User = {
            id: localUid,
            role: 'passenger',
            full_name: fullName.trim() || fbUser?.displayName || email.split('@')[0] || 'Passenger',
            phone: phone.trim() || '',
            whatsapp: whatsapp.trim() || phone.trim() || '',
            email: email.trim() || fbUser?.email || `${localUid}@prorider.pk`,
            city,
            phone_verified: 1,
            notify_push: 1,
            notify_sms: 1,
            status: 'active',
            created_at: new Date().toISOString(),
            ...(fbUser ? { firebase_uid: fbUser.uid } : {}),
          };
          const token = fbUser ? `pr_fb_bypass_${Date.now()}` : `pr_bypass_${Date.now()}`;
          setRoleToken('passenger', token, localUid);
          setStoredRoleUser('passenger', localUser, localUid);
          onAuthenticated(token, localUser);
        }}
        onResendEmailVerification={async () => {
          try {
            await resendFirebaseEmailVerification();
            setInfo(tr(lang, 'Verification email resent! Please check your inbox.', 'تصدیقی ای میل دوبارہ بھیج دی گئی ہے۔'));
          } catch (err: any) {
            setError(formatFirebaseAuthError(err, 'Verification Email'));
          }
        }}
        showGoogleButton={uiControls.authShowGoogle}
        showEmailButton={uiControls.authShowEmail}
        showPhoneOtp={uiControls.authShowPhoneOtp}
        requirePhoneAndWhatsapp={requirePhoneAndWhatsapp}
      />
    );
  }

  if (isModal) {
    return (
      <div
        dir={lang === 'ur' ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-[10010] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs sm:p-4 overflow-y-auto"
      >
        <div className="w-full max-w-md relative my-auto">
          <div className="flex items-center justify-between px-4 py-3 bg-ds-obsidian text-white sm:rounded-t-2xl border-b border-ds-gold/40">
            <button
              type="button"
              onClick={onClose || onBackWelcome}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-200 hover:text-ds-gold-bright min-h-ds-touch-sm px-2 rounded-lg"
            >
              <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              {tr(lang, 'Back to Ride', 'واپس بُکنگ پر')}
            </button>
            <LanguageToggle lang={lang} onChange={onChangeLang} dark />
          </div>
          {AuthCardBody}
        </div>
      </div>
    );
  }

  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="min-h-screen w-full max-w-full overflow-x-clip bg-ds-canvas-soft flex flex-col">
      <header className="bg-white border-b border-zinc-200 px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sticky top-0 z-30">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackWelcome}
            className="p-2 rounded-lg hover:bg-zinc-100 text-zinc-600 shrink-0"
            aria-label={tr(lang, 'Back to welcome', 'واپس ہوم پر جائیں')}
          >
            <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
          <BrandLogo compact lang={lang} />
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <LanguageToggle lang={lang} onChange={onChangeLang} />
        </div>
      </header>

      {authLayout === 'classic-card' && (
        <main className="flex-1 flex items-center justify-center p-4 py-10">
          <div className="w-full max-w-md">{AuthCardBody}</div>
        </main>
      )}

      {authLayout === 'hero-sheet' && (
        <main className="flex-1 flex flex-col items-center">
          <div className="w-full max-w-2xl mx-auto px-0 sm:px-4 sm:pt-4">
            <div className="relative h-44 sm:h-52 w-full overflow-hidden sm:rounded-3xl bg-ds-obsidian border-b sm:border border-ds-gold/40">
              <img
                src={uiControls.welcomeHeroImageUrl?.trim() || heroMobilityImg}
                alt="PRO RIDER AI"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.dataset.fallbackApplied !== '1') {
                    img.dataset.fallbackApplied = '1';
                    img.src = fallbackSedanHeroImg;
                  }
                }}
                className="w-full h-full object-cover object-center"
                loading="eager"
              />
              {uiControls.authShowHeroBannerText && (
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex flex-col justify-end p-5">
                  <span className="text-ds-micro font-bold text-ds-gold-bright uppercase tracking-widest">
                    PRO RIDER AI
                  </span>
                  <h2 className="font-display text-xl sm:text-2xl font-bold !text-white">
                    {tr(lang, 'PASSENGER', 'مسافر پورٹل')}
                  </h2>
                  <p className="text-xs !text-zinc-200">
                    {tr(lang, 'Travel with Trust. Pick & Drop, Ride & Fuel Sharing.', 'محفوظ اور آرام دہ سفر آپ کی دہلیز پر۔')}
                  </p>
                </div>
              )}
            </div>
            <div className="px-0 sm:px-2 -mt-4 relative z-10 pb-8">{AuthCardBody}</div>
          </div>
        </main>
      )}

      {authLayout === 'split-showcase' && (
        <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="hidden lg:flex lg:col-span-6 flex-col space-y-5">
            <div className="pr-preserve-light relative rounded-3xl overflow-hidden border border-ds-gold/50 h-[28.75rem] bg-ds-obsidian shadow-2xl">
              <img
                src={heroMobilityImg}
                alt="PRO RIDER AI Showcase"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.dataset.fallbackApplied !== '1') {
                    img.dataset.fallbackApplied = '1';
                    img.src = fallbackSedanHeroImg;
                  }
                }}
                className="w-full h-full object-cover object-center"
                loading="eager"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent flex flex-col justify-end p-8">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ds-gold-bright uppercase tracking-widest">
                  <ShieldCheck className="w-4 h-4" />
                  {tr(lang, 'Verified Chauffeurs', 'تصدیق شدہ ڈرائیورز')}
                </span>
                <h2 className="font-display text-3xl font-bold !text-white mt-2">
                  {tr(lang, 'Your Daily & Instant Mobility Partner', 'آپ کا روزانہ اور فوری سفر کا ساتھی')}
                </h2>
                <p className="text-sm !text-zinc-200 mt-2">
                  {tr(
                    lang,
                    'Pick & Drop, Ride Sharing, and Fuel Sharing with official PKR invoices.',
                    'پِک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ مکمل انوائس کے ساتھ۔'
                  )}
                </p>
              </div>
            </div>
          </div>
          <div className="lg:col-span-6 w-full max-w-md mx-auto">{AuthCardBody}</div>
        </main>
      )}
    </div>
  );
};
