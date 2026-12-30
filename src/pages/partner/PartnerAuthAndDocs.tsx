import React, { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileCheck2,
  Loader2,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Save,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { STUDIO_FLEET_IMAGES } from '../../config/brandAssets';
import heroMobilityImg from '../../assets/images/hero_mobility_pakistan_1794584048013.webp';
const fallbackSedanHeroImg = STUDIO_FLEET_IMAGES.premium;
import { BrandLogo, LanguageToggle, VehicleImage } from '../../components/BrandMark';
import { OnboardingAuthShell } from '../../components/OnboardingAuthShell';
import { DocumentCameraScannerModal, type DocumentOcrResult } from '../../components/DocumentCameraScannerModal';
import { DEFAULT_PUBLIC_CONFIG } from '../../config/defaultConfig';
import {
  formatFirebaseAuthError,
  normalizePakistanPhoneE164,
  useFirebase,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatVehicleLabel, tr, trService, trVerificationStatus } from '../../i18n/translations';
import { apiRequest, isBackendOfflineError, resolveStorageUid, setRoleToken, setStoredRoleUser } from '../../utils/api';
import { enforceVehicleTierConstraints, getFleetCategoryShortLabel } from '../../utils/fleetCategory';
import { compressAndReadUploadFile } from '../../utils/imageUpload';
import { isValidMobileDigits } from '../../utils/phonePrivacy';
import type {
  Language,
  PartnerAiVerificationSummary,
  PartnerDocument,
  PartnerProfile,
  PublicConfig,
  ServiceType,
  User,
} from '../../types';

// Screen 17: Pro Partner Login / Registration (Google & Email Active; Facebook & Phone OTP Coming Soon)
export const PartnerAuth: React.FC<{
  lang: Language;
  onChangeLang: (l: Language) => void;
  onAuthenticated: (token: string, user: User, profile: PartnerProfile) => void;
  onBackWelcome: () => void;
}> = ({ lang, onChangeLang, onAuthenticated, onBackWelcome }) => {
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

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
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
  const [city, setCity] = useState('Islamabad');
  const [operatingArea, setOperatingArea] = useState('');
  const [vehicleCategoryId, setVehicleCategoryId] = useState('');
  const [vehiclePickerOpen, setVehiclePickerOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  const handlePartnerSendOtp = async (e: React.FormEvent) => {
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
      const confirmation = await sendFirebasePhoneOtp(otpPhone.trim(), 'pr-partner-recaptcha');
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

  const handlePartnerVerifyOtp = async (e: React.FormEvent) => {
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
        'partner',
        city,
        lang
      );
      await finalizePartnerSession(idToken, fbUser, fullName, {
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

  const buildLocalPartnerSession = (
    fbUser: { uid: string; displayName: string | null; email: string | null; phoneNumber: string | null },
    fallbackName?: string,
    phoneOverrides?: { phone?: string; whatsapp?: string; fullName?: string }
  ): { user: User; profile: PartnerProfile } => {
    const user: User = {
      id: fbUser.uid,
      role: 'partner',
      full_name:
        fbUser.displayName ||
        phoneOverrides?.fullName ||
        fallbackName ||
        fbUser.email?.split('@')[0] ||
        (fbUser.phoneNumber ? `Captain ${fbUser.phoneNumber.slice(-4)}` : 'Pro Partner'),
      phone: fbUser.phoneNumber || phoneOverrides?.phone || phone || '',
      whatsapp: phoneOverrides?.whatsapp || whatsapp || fbUser.phoneNumber || phoneOverrides?.phone || phone || '',
      email: fbUser.email || email || `${fbUser.uid}@prorider.pk`,
      city,
      operating_area: operatingArea || 'City Center',
      phone_verified: 1,
      status: 'active',
      created_at: new Date().toISOString(),
    };
    const selectedRegisterFleet = vehicleCategoryId
      ? DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId)
      : undefined;
    const profile: PartnerProfile = {
      user_id: fbUser.uid,
      verification_status: 'incomplete',
      cnic_number: '',
      cnic_expiry: '',
      licence_number: '',
      licence_expiry: '',
      vehicle_category_id: selectedRegisterFleet?.id || '',
      vehicle_name: '',
      vehicle_number: '',
      seating_capacity: selectedRegisterFleet?.seating_capacity || 4,
      fuel_type: 'Petrol',
      operating_city: city,
      service_eligibility: ['pick_and_drop'],
      is_online: 0,
      current_lat: null,
      current_lng: null,
      last_location_at: null,
      admin_notes: '',
    };
    return { user, profile };
  };

  const finalizePartnerSession = async (
    idToken: string,
    fbUser: { uid: string; displayName: string | null; email: string | null; phoneNumber: string | null },
    fallbackName?: string,
    phoneOverrides?: { phone?: string; whatsapp?: string; fullName?: string }
  ) => {
    const selectedRegisterFleet = vehicleCategoryId
      ? DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId)
      : undefined;
    try {
      const res = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
        '/api/auth/google/firebase',
        {
          method: 'POST',
          body: {
            idToken,
            role: 'partner',
            city,
            vehicleCategoryId: selectedRegisterFleet?.id || '',
            seatingCapacity: selectedRegisterFleet?.seating_capacity || 4,
            ...(phoneOverrides?.phone ? { phone: phoneOverrides.phone } : {}),
            ...(phoneOverrides?.whatsapp ? { whatsapp: phoneOverrides.whatsapp } : {}),
            ...(phoneOverrides?.fullName ? { fullName: phoneOverrides.fullName } : {}),
          },
        }
      );
      const enrichedUser: User = { ...res.user, firebase_uid: fbUser.uid };
      const storageUid = fbUser.uid;
      setRoleToken('partner', res.token, storageUid);
      setStoredRoleUser('partner', enrichedUser, storageUid);
      try {
        localStorage.removeItem('pr_profile_partner');
        localStorage.setItem(`pr_profile_partner_${storageUid}`, JSON.stringify(res.partnerProfile));
      } catch {
        // ignore
      }
      onAuthenticated(res.token, enrichedUser, res.partnerProfile);
      return;
    } catch (err) {
      if (!isBackendOfflineError(err)) throw err;
      const firebaseToken = `pr_fb_${idToken.slice(0, 32)}`;
      const local = buildLocalPartnerSession(fbUser, fallbackName, phoneOverrides);
      const enrichedLocalUser: User = { ...local.user, firebase_uid: fbUser.uid };
      setRoleToken('partner', firebaseToken, fbUser.uid);
      setStoredRoleUser('partner', enrichedLocalUser, fbUser.uid);
      try {
        localStorage.removeItem('pr_profile_partner');
        localStorage.setItem(`pr_profile_partner_${fbUser.uid}`, JSON.stringify(local.profile));
      } catch {
        // ignore
      }
      onAuthenticated(firebaseToken, enrichedLocalUser, local.profile);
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
      .then((tk) => (active ? finalizePartnerSession(tk, redirectAuthUser) : undefined))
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

  // Unified Google / Cloud Login Bridge: when a signed-in Passenger switches to Driver Mode from Profile, seamlessly activate Driver session
  useEffect(() => {
    if (!firebaseUser) return;
    let switchedIntent = false;
    try {
      if (sessionStorage.getItem('pr_mode_switch_intent') === 'partner') {
        switchedIntent = true;
        sessionStorage.removeItem('pr_mode_switch_intent');
        sessionStorage.setItem('pr_partner_active_tab', 'requests');
        localStorage.setItem('pr_partner_active_tab', 'requests');
        sessionStorage.setItem('pr_partner_rides_section', 'requests');
        localStorage.setItem('pr_partner_rides_section', 'requests');
      }
    } catch {
      switchedIntent = false;
    }
    if (!switchedIntent) return;
    let active = true;
    setLoading(true);
    firebaseUser
      .getIdToken()
      .then((tk) => (active ? finalizePartnerSession(tk, firebaseUser) : undefined))
      .catch((err) => {
        if (active) setError(formatFirebaseAuthError(err, 'Google'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    setLoadingAction('google');
    try {
      const { idToken, user: fbUser } = await signInWithGooglePopup('partner', city, lang);
      await finalizePartnerSession(idToken, fbUser);
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Google'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError(
        tr(lang, 'Please enter the email address associated with your Pro Partner account.', 'درست ای میل ایڈریس درج کریں۔')
      );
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
            `پاس ورڈ ری سیٹ لنک ${cleanEmail} پر بھیجا گیا ہے۔`
          )
        );
      } catch (err: any) {
        try {
          const fallback = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: { phone: phone || cleanEmail, role: 'partner' },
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
      if (mode === 'login') {
        try {
          const res = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
            '/api/auth/partner/login',
            { method: 'POST', body: { identifier: cleanEmail, password } }
          );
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
                role: 'partner',
                city,
                lang,
              });
              syncedFbUid = fbSync.user.uid;
            } catch {
              // Express-only account without matching Firebase Auth credential: establish cloud session
              const cloudFallback = await ensureFirebaseCloudSession('partner', city, lang);
              syncedFbUid = cloudFallback?.uid;
            }
          }
          const enrichedUser: User = {
            ...res.user,
            ...(syncedFbUid ? { firebase_uid: syncedFbUid } : {}),
          };
          const storageUid = resolveStorageUid(syncedFbUid, res.user.id) || res.user.id;
          setRoleToken('partner', res.token, storageUid);
          setStoredRoleUser('partner', enrichedUser, storageUid);
          try {
            localStorage.removeItem('pr_profile_partner');
            localStorage.setItem(`pr_profile_partner_${storageUid}`, JSON.stringify(res.partnerProfile));
          } catch {
            // ignore
          }
          onAuthenticated(res.token, enrichedUser, res.partnerProfile);
          return;
        } catch (apiErr: any) {
          if (!isBackendOfflineError(apiErr) && apiErr?.status !== 401) throw apiErr;
          const fbRes = await signInWithFirebaseEmail({
            email: cleanEmail,
            password,
            role: 'partner',
            city,
            lang,
          });
          if (!fbRes.emailVerified) {
            setEmailVerificationPending(true);
            setInfo(
              tr(
                lang,
                `Verification email sent to ${cleanEmail}. Please click the link and tap "I've Verified — Continue".`,
                `براہ کرم ${cleanEmail} کی تصدیق لنک کے ذریعے مکمل کریں۔`
              )
            );
            return;
          }
          await finalizePartnerSession(fbRes.idToken, fbRes.user);
        }
      } else {
        const selectedRegisterFleet = vehicleCategoryId
          ? DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId)
          : undefined;

        try {
          const res = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
            '/api/auth/partner/register',
            {
              method: 'POST',
              body: {
                fullName,
                phone: phone.trim(),
                whatsapp: whatsapp.trim() || phone.trim(),
                email: cleanEmail,
                city,
                operatingArea,
                password,
                vehicleCategoryId: selectedRegisterFleet?.id || '',
                seatingCapacity: selectedRegisterFleet?.seating_capacity || 4,
              },
            }
          );
          const fallbackFb =
            firebaseUser?.email?.toLowerCase() === cleanEmail
              ? firebaseUser
              : await ensureFirebaseCloudSession('partner', city, lang);
          const storageUid =
            resolveStorageUid(fallbackFb?.uid, res.user.id) || res.user.id;
          const enrichedUser: User = {
            ...res.user,
            ...(fallbackFb?.uid ? { firebase_uid: fallbackFb.uid } : {}),
          };
          setRoleToken('partner', res.token, storageUid);
          setStoredRoleUser('partner', enrichedUser, storageUid);
          try {
            localStorage.removeItem('pr_profile_partner');
            localStorage.setItem(`pr_profile_partner_${storageUid}`, JSON.stringify(res.partnerProfile));
          } catch {
            // ignore
          }
          onAuthenticated(res.token, enrichedUser, res.partnerProfile);
          return;
        } catch (apiRegErr: any) {
          try {
            const fbRes = await registerWithFirebaseEmail({
              fullName,
              email: cleanEmail,
              password,
              role: 'partner',
              city,
              lang,
            });
            void apiRequest('/api/auth/partner/register', {
              method: 'POST',
              body: {
                fullName,
                phone: phone.trim(),
                whatsapp: whatsapp.trim() || phone.trim(),
                email: cleanEmail,
                city,
                operatingArea,
                password,
                vehicleCategoryId: selectedRegisterFleet?.id || '',
                seatingCapacity: selectedRegisterFleet?.seating_capacity || 4,
              },
            }).catch(() => {});

            if (fbRes.emailVerified) {
              await finalizePartnerSession(fbRes.idToken, fbRes.user, fullName);
            } else {
              setEmailVerificationPending(true);
              setInfo(
                tr(
                  lang,
                  `Verification email sent to ${cleanEmail}. Open your inbox and verify before continuing.`,
                  `تصدیقی لنک ${cleanEmail} پر بھیجا گیا ہے۔ ای میل میں لنک کھول کر نیچے بٹن دبائیں۔`
                )
              );
            }
          } catch (fbErr) {
            throw apiRegErr?.message ? apiRegErr : fbErr;
          }
        }
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Pro Partner Auth'));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  const inputCls = isDark
    ? 'border-zinc-700 bg-ds-obsidian-elevated text-white placeholder:text-zinc-500 focus:border-ds-gold focus:outline-none'
    : 'border-ds-border-warm bg-white text-ds-text placeholder:text-zinc-400 focus:border-ds-gold focus:outline-none';
  const labelCls = isDark ? 'text-zinc-300' : 'text-zinc-700';

  const AuthCardBody = (
    <div
      className={`w-full border p-6 sm:p-8 shadow-xl space-y-5 ${
        isDark ? 'border-ds-gold/35 bg-ds-obsidian-soft text-white' : 'border-ds-gold/40 bg-white text-ds-text'
      } ${
        authLayout === 'hero-sheet' ? 'rounded-t-[2rem] sm:rounded-3xl' : 'rounded-3xl'
      }`}
    >
      {authLayout === 'hero-sheet' && (
        <div className="w-12 h-1.5 rounded-full bg-ds-gold/50 mx-auto sm:hidden -mt-2" />
      )}

      <div className="text-center sm:text-start">
        <p className="text-xs font-bold uppercase tracking-widest text-ds-gold">
          {tr(lang, 'Pro Partner Portal', 'پرو پارٹنر پورٹل')}
        </p>
        <h1 className={`font-serif text-2xl font-bold mt-1 ${isDark ? 'text-white' : 'text-ds-text'}`}>
          {mode === 'login'
            ? tr(lang, 'Pro Partner Sign In', 'پرو پارٹنر سائن ان')
            : mode === 'register'
            ? tr(lang, 'Become a Pro Partner', 'پرو پارٹنر بنیں')
            : tr(lang, 'Reset Password', 'پاس ورڈ ری سیٹ کریں')}
        </h1>
        <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
          {tr(
            lang,
            'Sign in with Google or your Email & Password.',
            'Google یا اپنے ای میل اور پاس ورڈ کے ذریعے ڈرائیور پورٹل میں داخل ہوں۔'
          )}
        </p>
      </div>

      {!emailVerificationPending && (
        <div className="space-y-4">
          <div
            className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border text-xs font-semibold ${
              isDark ? 'bg-ds-obsidian-elevated border-ds-gold/25' : 'bg-ds-surface-warm border-ds-gold/30'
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
              {tr(lang, 'Login', 'لاگ اِن')}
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

          {authType === 'phone' && uiControls.authShowPhoneOtp && mode !== 'forgot' && (
            <div className="space-y-4 text-xs pt-2">
              {phoneStep === 'enter_phone' ? (
                <form onSubmit={handlePartnerSendOtp} className="space-y-3">
                  <div>
                    <label className={`block font-semibold mb-1 ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                      {tr(lang, 'Mobile Number (e.g. 03125007782)', 'موبائل نمبر (مثلاً 03125007782)')}
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="03125007782"
                      value={otpPhone}
                      onChange={(e) => setOtpPhone(e.target.value)}
                      className={`w-full px-3 py-3 rounded-xl border font-mono text-sm font-bold ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-ds-text'
                      }`}
                    />
                  </div>
                  {requirePhoneAndWhatsapp && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className={`font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                          {tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')}
                        </label>
                        {otpPhone.trim() && (
                          <button
                            type="button"
                            onClick={() => setWhatsapp(otpPhone)}
                            className="text-[11px] font-bold text-[#16A34A] hover:underline"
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
                        className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm font-bold ${
                          isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-ds-text'
                        }`}
                      />
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm disabled:opacity-75"
                  >
                    {loading
                      ? tr(lang, 'Sending SMS...', 'SMS کوڈ بھیجا جا رہا ہے...')
                      : tr(lang, 'Send SMS OTP Code', 'او ٹی پی کوڈ بھیجیں')}
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePartnerVerifyOtp} className="space-y-3">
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
                    <label className={`block font-semibold mb-1 ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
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
                      className="w-full px-4 py-3.5 rounded-xl border border-zinc-300 font-mono text-center tracking-widest text-lg font-bold bg-white text-ds-text"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-2xl pr-gold-cta font-bold text-sm disabled:opacity-85"
                  >
                    {loading ? tr(lang, 'Verifying...', 'تصدیق ہو رہی ہے...') : tr(lang, 'Verify & Sign In', 'تصدیق کر کے سائن اِن کریں')}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {error && <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">{error}</div>}
      {info && <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">{info}</div>}

      {emailVerificationPending ? (
        <div className="space-y-4 text-xs text-center">
          <div className={`p-4 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#18150D] border-ds-gold/40' : 'bg-amber-50 border-amber-200'
          }`}>
            <p className={`font-bold text-sm ${isDark ? 'text-white' : 'text-ds-text'}`}>
              {tr(lang, 'Verify Partner Email', 'ڈرائیور ای میل کی تصدیق کریں')}
            </p>
            <p className={isDark ? 'text-zinc-300' : 'text-zinc-600'}>
              {tr(lang, `Open the verification link sent to ${email}.`, `ای میل (${email}) میں بھیجے گئے لنک پر کلک کریں۔`)}
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              try {
                const reloaded = await reloadFirebaseUser('partner', city, lang);
                if (!reloaded || !reloaded.emailVerified) {
                  setError(tr(lang, 'Email is not verified yet. Check your inbox and click the link first.', 'ای میل ابھی تصدیق نہیں ہوئی۔'));
                  return;
                }
                await finalizePartnerSession(reloaded.idToken, reloaded.user, fullName);
              } catch (err: any) {
                setError(formatFirebaseAuthError(err, 'Email Verification'));
              } finally {
                setLoading(false);
              }
            }}
            className="w-full py-3 rounded-xl pr-gold-cta text-sm font-bold"
          >
            {loading ? tr(lang, 'Checking...', 'چیک ہو رہا ہے...') : tr(lang, "I've Verified — Continue", 'تصدیق مکمل — آگے بڑھیں')}
          </button>

          <button
            type="button"
            onClick={() => {
              const localUid = firebaseUser?.uid || `PRT_FB_${Date.now()}`;
              const localUser: User = {
                id: localUid,
                role: 'partner',
                full_name: fullName.trim() || firebaseUser?.displayName || email.split('@')[0] || 'Pro Partner',
                phone: phone.trim() || '',
                whatsapp: whatsapp.trim() || phone.trim() || '',
                email: email.trim() || firebaseUser?.email || `${localUid}@prorider.pk`,
                city,
                operating_area: operatingArea || 'City Center',
                phone_verified: 1,
                status: 'active',
                created_at: new Date().toISOString(),
                ...(firebaseUser ? { firebase_uid: firebaseUser.uid } : {}),
              };
              const localProfile: PartnerProfile = {
                user_id: localUid,
                verification_status: 'incomplete',
                cnic_number: '',
                cnic_expiry: '',
                licence_number: '',
                licence_expiry: '',
                vehicle_category_id: vehicleCategoryId,
                vehicle_name: '',
                vehicle_number: '',
                seating_capacity: vehicleCategoryId === 'fleet-van-7' ? 7 : 4,
                fuel_type: 'Petrol',
                operating_city: city,
                service_eligibility: ['pick_and_drop'],
                is_online: 0,
                current_lat: null,
                current_lng: null,
                last_location_at: null,
                admin_notes: '',
              };
              const token = `pr_partner_bypass_${Date.now()}`;
              setRoleToken('partner', token, localUid);
              setStoredRoleUser('partner', localUser, localUid);
              try {
                localStorage.setItem(`pr_profile_partner_${localUid}`, JSON.stringify(localProfile));
              } catch {}
              onAuthenticated(token, localUser, localProfile);
            }}
            className={`w-full py-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 ${
              isDark ? 'border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700' : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
            }`}
          >
            {tr(lang, 'Continue Directly (Skip Verification)', 'براہ راست جاری رکھیں (تصدیق کے بغیر)')}
          </button>
          <button
            type="button"
            onClick={() =>
              void resendFirebaseEmailVerification().then(() =>
                setInfo(tr(lang, 'Verification email resent!', 'تصدیقی ای میل دوبارہ بھیج دی گئی۔'))
              )
            }
            className="text-ds-gold hover:underline font-semibold"
          >
            {tr(lang, 'Resend Verification Email', 'تصدیقی ای میل دوبارہ بھیجیں')}
          </button>
        </div>
      ) : (authType === 'email' && uiControls.authShowEmail) || mode === 'forgot' ? (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mode === 'register' && (
            <div>
              <label className={`block font-semibold mb-1 ${labelCls}`}>
                {tr(lang, 'Full Name (as per CNIC)', 'مکمل نام (شناختی کارڈ کے مطابق)')}
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={tr(lang, 'e.g. Asif Ali', 'مثال: آصف علی')}
                  className={`w-full ps-9 pe-3 py-2.5 rounded-xl border text-sm ${inputCls}`}
                />
              </div>
            </div>
          )}

          <div>
            <label className={`block font-semibold mb-1 ${labelCls}`}>
              {tr(lang, 'Email Address', 'ای میل ایڈریس')}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="driver@email.com"
                className={`w-full ps-9 pe-3 py-2.5 rounded-xl border text-sm ${inputCls}`}
              />
            </div>
          </div>

          {mode === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`block font-semibold mb-1 ${labelCls}`}>
                    {requirePhoneAndWhatsapp
                      ? tr(lang, 'Mobile Number *', 'موبائل نمبر (لازمی) *')
                      : tr(lang, 'Mobile (Optional)', 'موبائل (اختیاری)')}
                  </label>
                  <input
                    type="tel"
                    required={requirePhoneAndWhatsapp}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="03XXXXXXXXX"
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className={`block font-semibold mb-1 ${labelCls}`}>
                    {tr(lang, 'City', 'شہر')}
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm ${inputCls}`}
                  >
                    <option value="Islamabad">{tr(lang, 'Islamabad', 'اسلام آباد')}</option>
                    <option value="Rawalpindi">{tr(lang, 'Rawalpindi', 'راولپنڈی')}</option>
                    <option value="Lahore">{tr(lang, 'Lahore', 'لاہور')}</option>
                    <option value="Karachi">{tr(lang, 'Karachi', 'کراچی')}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`block font-semibold mb-1 ${labelCls}`}>
                    {requirePhoneAndWhatsapp
                      ? tr(lang, 'WhatsApp Number *', 'واٹس ایپ نمبر (لازمی) *')
                      : tr(lang, 'WhatsApp', 'واٹس ایپ')}
                  </label>
                  <input
                    type="tel"
                    required={requirePhoneAndWhatsapp}
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="03XXXXXXXXX"
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className={`block font-semibold mb-1 ${labelCls}`}>
                    {tr(lang, 'Operating Area', 'علاقہ / سیکٹر')}
                  </label>
                  <input
                    value={operatingArea}
                    onChange={(e) => setOperatingArea(e.target.value)}
                    placeholder={tr(lang, 'e.g. F-10 / Blue Area', 'مثال: ایف-10 / بلیو ایریا')}
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm ${inputCls}`}
                  />
                </div>
              </div>
              <div
                className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs ${
                  isDark
                    ? 'border-ds-gold/35 bg-ds-gold/10 text-zinc-200'
                    : 'border-ds-gold/45 bg-ds-surface-gold text-ds-text'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-ds-gold shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold">
                    {tr(lang, 'Auto-Detected Vehicle Category', 'گاڑی کی کیٹیگری خودکار لاک ہوگی')}
                  </div>
                  <p className={`text-ds-micro leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {tr(
                      lang,
                      'No manual category selection needed. After signup, our AI scans your Registration Card & Vehicle Photo and automatically locks your true category.',
                      'اب ہاتھ سے کیٹیگری منتخب کرنے کی ضرورت نہیں۔ رجسٹریشن کے بعد ہمارا AI سسٹم کاپی اور گاڑی کی تصویر دیکھ کر اصل کیٹیگری خود لاک کرے گا۔'
                    )}
                  </p>
                </div>
              </div>
            </>
          )}

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={`font-semibold ${labelCls}`}>{tr(lang, 'Password', 'پاس ورڈ')}</label>
                <button
                  type="button"
                  onClick={() => setMode('forgot')}
                  className="text-ds-micro font-semibold text-ds-gold hover:underline"
                >
                  {tr(lang, 'Forgot Password?', 'پاس ورڈ بھول گئے؟')}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-ds-gold absolute start-3 top-3" />
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr(lang, 'Minimum 6 characters', 'کم از کم 6 حروف')}
                  className={`w-full ps-9 pe-10 py-2.5 rounded-xl border text-sm ${inputCls}`}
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
            className="w-full py-3.5 rounded-2xl pr-gold-cta text-sm font-bold transition-transform hover:scale-[1.01]"
          >
            {loading
              ? tr(lang, 'Processing...', 'جاری ہے...')
              : mode === 'login'
              ? tr(lang, 'Sign In', 'سائن ان کریں')
              : mode === 'register'
              ? tr(lang, 'Register Pro Partner', 'پرو پارٹنر رجسٹر کریں')
              : tr(lang, 'Send Password Reset Email', 'پاس ورڈ ری سیٹ ای میل بھیجیں')}
          </button>

          {mode === 'forgot' && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`text-xs font-semibold ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-ds-text'}`}
              >
                {tr(lang, '← Back to Login', '← واپس لاگ ان پر جائیں')}
              </button>
            </div>
          )}
        </form>
      ) : null}

      {uiControls.authShowComingSoonFooter && (
        <div className="pt-3 border-t border-zinc-200/80 text-center space-y-2.5">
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
        role="partner"
        lang={lang}
        onChangeLang={onChangeLang}
        onBackWelcome={onBackWelcome}
        loading={loading}
        loadingAction={loadingAction}
        error={error}
        info={info}
        onClearMessages={() => {
          setError(null);
          setInfo(null);
        }}
        onSwitchRole={(nextRole) => {
          if (nextRole === 'passenger') {
            import('../../utils/inAppHistory').then((m) => m.switchToPortal('passenger'));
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
        onSendOtp={handlePartnerSendOtp}
        onVerifyOtp={handlePartnerVerifyOtp}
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
        operatingArea={operatingArea}
        onChangeOperatingArea={setOperatingArea}
        vehicleCategoryId={vehicleCategoryId}
        onSubmitEmail={handleSubmit}
        emailVerificationPending={emailVerificationPending}
        onCancelEmailVerification={() => {
          setEmailVerificationPending(false);
          setError(null);
        }}
        onCheckEmailVerified={async () => {
          setLoading(true);
          try {
            const reloaded = await reloadFirebaseUser('partner', city, lang);
            if (!reloaded || !reloaded.emailVerified) {
              setError(tr(lang, 'Email is not verified yet. Check your inbox and click the link first.', 'ای میل ابھی تصدیق نہیں ہوئی۔'));
              return;
            }
            await finalizePartnerSession(reloaded.idToken, reloaded.user, fullName);
          } catch (err: any) {
            setError(formatFirebaseAuthError(err, 'Email Verification'));
          } finally {
            setLoading(false);
          }
        }}
        onSkipEmailVerification={async () => {
          const fbUser = firebaseUser || (await ensureFirebaseCloudSession('partner', city, lang));
          const localUid = fbUser?.uid || `PRT_FB_${Date.now()}`;
          const localUser: User = {
            id: localUid,
            role: 'partner',
            full_name: fullName.trim() || fbUser?.displayName || email.split('@')[0] || 'Pro Partner',
            phone: phone.trim() || '',
            whatsapp: whatsapp.trim() || phone.trim() || '',
            email: email.trim() || fbUser?.email || `${localUid}@prorider.pk`,
            city,
            operating_area: operatingArea || 'City Center',
            phone_verified: 1,
            status: 'active',
            created_at: new Date().toISOString(),
            ...(fbUser ? { firebase_uid: fbUser.uid } : {}),
          };
          const localProfile: PartnerProfile = {
            user_id: localUid,
            verification_status: 'incomplete',
            cnic_number: '',
            cnic_expiry: '',
            licence_number: '',
            licence_expiry: '',
            vehicle_category_id: vehicleCategoryId,
            vehicle_name: '',
            vehicle_number: '',
            seating_capacity: vehicleCategoryId === 'fleet-van-7' ? 7 : 4,
            fuel_type: 'Petrol',
            operating_city: city,
            service_eligibility: ['pick_and_drop'],
            is_online: 0,
            current_lat: null,
            current_lng: null,
            last_location_at: null,
            admin_notes: '',
          };
          const token = fbUser ? `pr_fb_partner_bypass_${Date.now()}` : `pr_partner_bypass_${Date.now()}`;
          setRoleToken('partner', token, localUid);
          setStoredRoleUser('partner', localUser, localUid);
          try {
            localStorage.setItem(`pr_profile_partner_${localUid}`, JSON.stringify(localProfile));
          } catch {}
          onAuthenticated(token, localUser, localProfile);
        }}
        onResendEmailVerification={() =>
          void resendFirebaseEmailVerification().then(() =>
            setInfo(tr(lang, 'Verification email resent!', 'تصدیقی ای میل دوبارہ بھیج دی گئی۔'))
          )
        }
        showGoogleButton={uiControls.authShowGoogle}
        showEmailButton={uiControls.authShowEmail}
        showPhoneOtp={uiControls.authShowPhoneOtp}
        requirePhoneAndWhatsapp={requirePhoneAndWhatsapp}
      />
    );
  }

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className={`min-h-screen w-full max-w-full overflow-x-clip flex flex-col transition-colors ${
        isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-surface-warm text-ds-text'
      }`}
    >
      <header
        className={`border-b px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 w-full sticky top-0 z-30 backdrop-blur-md ${
          isDark ? 'border-ds-gold/20 bg-ds-obsidian-deep/90' : 'border-ds-border-warm bg-ds-surface-warm/95'
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackWelcome}
            className={`p-2 rounded-lg shrink-0 ${
              isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-500'
            }`}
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
                alt="PRO PARTNER"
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
                    {tr(lang, 'PRO PARTNER', 'پرو پارٹنر پورٹل')}
                  </h2>
                  <p className="text-xs !text-zinc-200">
                    {tr(lang, 'Drive Smart. Earn More. Grow Together.', 'سمارٹ ڈرائیو کریں، زیادہ کمائیں اور آگے بڑھیں۔')}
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
                alt="PRO RIDER AI Partner Showcase"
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
                  {tr(lang, 'Partner Excellence', 'پرو پارٹنر نیٹ ورک')}
                </span>
                <h2 className="font-display text-3xl font-bold !text-white mt-2">
                  {tr(lang, 'Drive Smart & Track Daily PKR Earnings', 'روزانہ کی PKR کمائی اور لائیو بُکنگز')}
                </h2>
                <p className="text-sm !text-zinc-200 mt-2">
                  {tr(
                    lang,
                    'Accept verified passenger rides, manage your showcase profile with per-photo locks, and settle directly via bank or wallet.',
                    'تصدیق شدہ سواریاں حاصل کریں، اپنی ڈرائیور پروفائل ترتیب دیں اور والٹ کے ذریعے ادائیگی وصول کریں۔'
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

const SHARED_PARTNER_SUBMISSIONS_KEY = 'pr_shared_partner_submissions';

function cleanPhoneDisplay(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^(G-|E-|R-)/i.test(val)) return '';
  return val;
}

function getDraftStorageKey(partnerId: string) {
  return `pr_partner_reg_draft_${partnerId || 'guest'}`;
}

interface PartnerRegDraft {
  step?: number;
  fullName?: string;
  fatherName?: string;
  phone?: string;
  referencePhone?: string;
  cnicNumber?: string;
  cnicIssueDate?: string;
  cnicExpiry?: string;
  licenceNumber?: string;
  licenceExpiry?: string;
  vehicleCategoryId?: string;
  vehicleName?: string;
  vehicleNumber?: string;
  ownerName?: string;
  taxPaidStatus?: string;
  taxDueDate?: string;
  seatingCapacity?: number;
  fuelType?: string;
  operatingCity?: string;
  services?: ServiceType[];
  verifiedDocs?: Partial<Record<PartnerDocument['doc_type'], boolean>>;
  updatedAt?: string;
}

function readPartnerDraft(partnerId: string): PartnerRegDraft | null {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(partnerId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PartnerRegDraft) : null;
  } catch {
    return null;
  }
}

function writePartnerDraft(partnerId: string, draft: PartnerRegDraft) {
  try {
    localStorage.setItem(getDraftStorageKey(partnerId), JSON.stringify(draft));
  } catch {
    // ignore quota errors
  }
}

function upsertSharedPartnerSubmission(entry: {
  user_id: string;
  full_name: string;
  father_name?: string;
  email: string;
  phone: string;
  reference_phone: string;
  cnic_number: string;
  cnic_issue_date?: string;
  cnic_expiry: string;
  licence_number: string;
  licence_expiry: string;
  vehicle_category_id: string;
  vehicle_name: string;
  vehicle_number: string;
  owner_name?: string;
  tax_paid_status?: string;
  tax_due_date?: string;
  seating_capacity: number;
  fuel_type: string;
  operating_city: string;
  service_eligibility: ServiceType[];
  verification_status: string;
  admin_notes?: string;
  documents: PartnerDocument[];
}) {
  try {
    const raw = localStorage.getItem(SHARED_PARTNER_SUBMISSIONS_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    const idx = safeList.findIndex((p) => p?.user_id === entry.user_id || p?.id === entry.user_id);
    const record = {
      id: entry.user_id,
      ...entry,
      wallet_balance_pkr: safeList[idx]?.wallet_balance_pkr ?? 0,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) {
      safeList[idx] = { ...safeList[idx], ...record };
    } else {
      safeList.unshift(record);
    }
    localStorage.setItem(SHARED_PARTNER_SUBMISSIONS_KEY, JSON.stringify(safeList.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

// Screens 18, 19, 26, 27: Partner Registration, Vehicle Management & Document Verification
export const PartnerVerificationAndVehicleView: React.FC<{
  mode: 'documents' | 'vehicle';
  lang?: Language;
  user?: User | null;
  profile: PartnerProfile;
  documents: PartnerDocument[];
  config: PublicConfig | null;
  onRefresh: () => Promise<void>;
  onUserUpdated?: (user: User) => void;
  onProfileUpdated?: (profile: PartnerProfile) => void;
  onLocalDocumentSaved?: (doc: PartnerDocument) => void;
  onToggleDocVisibility?: (docType: PartnerDocument['doc_type'], isPublic: boolean) => Promise<void> | void;
}> = ({
  mode,
  lang = 'en',
  user,
  profile,
  documents,
  config,
  onRefresh,
  onUserUpdated,
  onProfileUpdated,
  onLocalDocumentSaved,
}) => {
  const { isDark, uiControls: themeUiControls } = useTheme();
  const { firebaseUser, ensureFirebaseCloudSession, syncPartnerApplication, syncPartnerDocument, myPartnerAppCloud } = useFirebase();
  const partnerId = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile.user_id) || 'guest';

  const fleetCategories = (
    config?.fleet?.length ? config.fleet : DEFAULT_PUBLIC_CONFIG.fleet
  ).filter((f) => f.is_active === 1);

  const initialDraft = readPartnerDraft(partnerId);
  const totalSteps = 6;

  const [step, setStep] = useState<number>(() => {
    if (mode === 'vehicle') return 4;
    if (initialDraft?.step && initialDraft.step >= 1 && initialDraft.step <= 6) {
      return initialDraft.step;
    }
    return 1;
  });

  // Persistent per-ID form fields (never cleared on tab switch or refresh)
  const [fullName, setFullName] = useState(
    () => initialDraft?.fullName || user?.full_name || ''
  );
  const [fatherName, setFatherName] = useState(
    () => initialDraft?.fatherName || profile.father_name || ''
  );
  const [phone, setPhone] = useState(
    () => initialDraft?.phone || cleanPhoneDisplay(user?.phone)
  );
  const [referencePhone, setReferencePhone] = useState(
    () => initialDraft?.referencePhone || profile.reference_phone || ''
  );
  const [cnicNumber, setCnicNumber] = useState(
    () => initialDraft?.cnicNumber || profile.cnic_number || ''
  );
  const [cnicIssueDate, setCnicIssueDate] = useState(
    () => initialDraft?.cnicIssueDate || profile.cnic_issue_date || ''
  );
  const [cnicExpiry, setCnicExpiry] = useState(
    () => initialDraft?.cnicExpiry || profile.cnic_expiry || ''
  );
  const [licenceNumber, setLicenceNumber] = useState(
    () => initialDraft?.licenceNumber || profile.licence_number || ''
  );
  const [licenceExpiry, setLicenceExpiry] = useState(
    () => initialDraft?.licenceExpiry || profile.licence_expiry || ''
  );
  const [vehicleCategoryId, setVehicleCategoryId] = useState(
    () =>
      profile.ai_verification?.assigned_category_id ||
      initialDraft?.vehicleCategoryId ||
      profile.vehicle_category_id ||
      fleetCategories[0]?.id ||
      'fleet-economy'
  );
  const [aiVerification, setAiVerification] = useState<PartnerAiVerificationSummary | null>(
    () => profile.ai_verification || null
  );
  const [aiScanning, setAiScanning] = useState(false);
  const [aiScanError, setAiScanError] = useState<string | null>(null);
  const [vehicleName, setVehicleName] = useState(
    () => initialDraft?.vehicleName || profile.vehicle_name || ''
  );
  const [vehicleNumber, setVehicleNumber] = useState(
    () => initialDraft?.vehicleNumber || profile.vehicle_number || ''
  );
  const [ownerName, setOwnerName] = useState(
    () => initialDraft?.ownerName || profile.owner_name || ''
  );
  const [taxPaidStatus, setTaxPaidStatus] = useState(
    () => initialDraft?.taxPaidStatus || profile.tax_paid_status || ''
  );
  const [taxDueDate, setTaxDueDate] = useState(
    () => initialDraft?.taxDueDate || profile.tax_due_date || ''
  );
  const [seatingCapacity, setSeatingCapacity] = useState(
    () => initialDraft?.seatingCapacity || profile.seating_capacity || 4
  );
  const [fuelType, setFuelType] = useState(
    () => initialDraft?.fuelType || profile.fuel_type || 'Petrol'
  );
  const [operatingCity, setOperatingCity] = useState(
    () => initialDraft?.operatingCity || profile.operating_city || user?.city || 'Islamabad'
  );
  const [services, setServices] = useState<ServiceType[]>(() =>
    initialDraft?.services?.length
      ? initialDraft.services
      : profile.service_eligibility?.length
      ? profile.service_eligibility
      : ['pick_and_drop']
  );

  const toast = useToast();
  const strictMode =
    (themeUiControls?.strictDriverVerificationEnabled ?? config?.uiControls?.strictDriverVerificationEnabled) !== false;
  const characterCertificateRequired =
    (themeUiControls?.characterCertificateRequired ?? config?.uiControls?.characterCertificateRequired) === true;
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [verifiedDocs, setVerifiedDocs] = useState<Partial<Record<PartnerDocument['doc_type'], boolean>>>(
    () => initialDraft?.verifiedDocs || {}
  );
  const [docRejections, setDocRejections] = useState<Partial<Record<PartnerDocument['doc_type'], string>>>({});
  const [scannerDoc, setScannerDoc] = useState<{
    docType: PartnerDocument['doc_type'];
    docLabel: string;
  } | null>(null);

  const vehicleNameNorm = vehicleName.trim().toLowerCase();
  const isMehranVehicle = /mehran|مہران/.test(vehicleNameNorm);
  const isAltoVehicle = /alto|آلٹو/.test(vehicleNameNorm);

  // Automatically lock category when Mehran or Alto is typed/scanned
  useEffect(() => {
    if (!vehicleName.trim()) return;
    const enforced = enforceVehicleTierConstraints(vehicleCategoryId, vehicleName);
    if (enforced && enforced !== vehicleCategoryId) {
      setVehicleCategoryId(enforced);
    }
  }, [vehicleName, vehicleCategoryId]);

  // If partner switches to Vehicle mode from sidebar, jump straight to vehicle step if earlier
  useEffect(() => {
    if (mode === 'vehicle' && step < 4) {
      setStep(4);
    }
  }, [mode]);

  // Reload draft cleanly if the logged-in Partner ID changes
  const [hydratedId, setHydratedId] = useState(partnerId);
  useEffect(() => {
    if (partnerId === hydratedId) return;
    const d = readPartnerDraft(partnerId);
    setFullName(d?.fullName || user?.full_name || '');
    setFatherName(d?.fatherName || profile.father_name || '');
    setPhone(d?.phone || cleanPhoneDisplay(user?.phone));
    setReferencePhone(d?.referencePhone || profile.reference_phone || '');
    setCnicNumber(d?.cnicNumber || profile.cnic_number || '');
    setCnicIssueDate(d?.cnicIssueDate || profile.cnic_issue_date || '');
    setCnicExpiry(d?.cnicExpiry || profile.cnic_expiry || '');
    setLicenceNumber(d?.licenceNumber || profile.licence_number || '');
    setLicenceExpiry(d?.licenceExpiry || profile.licence_expiry || '');
    setVehicleCategoryId(d?.vehicleCategoryId || profile.vehicle_category_id || '');
    setVehicleName(d?.vehicleName || profile.vehicle_name || '');
    setVehicleNumber(d?.vehicleNumber || profile.vehicle_number || '');
    setOwnerName(d?.ownerName || profile.owner_name || '');
    setTaxPaidStatus(d?.taxPaidStatus || profile.tax_paid_status || '');
    setTaxDueDate(d?.taxDueDate || profile.tax_due_date || '');
    setSeatingCapacity(d?.seatingCapacity || profile.seating_capacity || 4);
    setFuelType(d?.fuelType || profile.fuel_type || 'Petrol');
    setOperatingCity(d?.operatingCity || profile.operating_city || user?.city || 'Islamabad');
    setServices(
      d?.services?.length
        ? d.services
        : profile.service_eligibility?.length
        ? profile.service_eligibility
        : ['pick_and_drop']
    );
    setVerifiedDocs(d?.verifiedDocs || {});
    setDocRejections({});
    setHydratedId(partnerId);
  }, [partnerId, hydratedId, user, profile, fleetCategories]);

  // Fill empty fields from server/cloud profile whenever profile/user updates (without overwriting user edits)
  useEffect(() => {
    setFullName((prev) => prev || user?.full_name || '');
    setFatherName((prev) => prev || profile.father_name || '');
    setPhone((prev) => prev || cleanPhoneDisplay(user?.phone));
    setReferencePhone((prev) => prev || profile.reference_phone || '');
    setCnicNumber((prev) => prev || profile.cnic_number || '');
    setCnicIssueDate((prev) => prev || profile.cnic_issue_date || '');
    setCnicExpiry((prev) => prev || profile.cnic_expiry || '');
    setLicenceNumber((prev) => prev || profile.licence_number || '');
    setLicenceExpiry((prev) => prev || profile.licence_expiry || '');
    setVehicleName((prev) => prev || profile.vehicle_name || '');
    setVehicleNumber((prev) => prev || profile.vehicle_number || '');
    setOwnerName((prev) => prev || profile.owner_name || '');
    setTaxPaidStatus((prev) => prev || profile.tax_paid_status || '');
    setTaxDueDate((prev) => prev || profile.tax_due_date || '');
    if (profile.vehicle_category_id) {
      setVehicleCategoryId((prev) => prev || profile.vehicle_category_id);
    }
    if (profile.ai_verification) {
      setAiVerification(profile.ai_verification);
      if (profile.ai_verification.assigned_category_id) {
        setVehicleCategoryId(profile.ai_verification.assigned_category_id);
      }
    }
    if (profile.operating_city) {
      setOperatingCity((prev) => prev || profile.operating_city);
    }
  }, [user?.full_name, user?.phone, profile]);

  // Continuously persist draft per Partner ID so entered data is NEVER lost
  useEffect(() => {
    writePartnerDraft(partnerId, {
      step,
      fullName,
      fatherName,
      phone,
      referencePhone,
      cnicNumber,
      cnicIssueDate,
      cnicExpiry,
      licenceNumber,
      licenceExpiry,
      vehicleCategoryId,
      vehicleName,
      vehicleNumber,
      ownerName,
      taxPaidStatus,
      taxDueDate,
      seatingCapacity,
      fuelType,
      operatingCity,
      services,
      verifiedDocs,
      updatedAt: new Date().toISOString(),
    });
  }, [
    partnerId,
    step,
    fullName,
    fatherName,
    phone,
    referencePhone,
    cnicNumber,
    cnicIssueDate,
    cnicExpiry,
    licenceNumber,
    licenceExpiry,
    vehicleCategoryId,
    vehicleName,
    vehicleNumber,
    ownerName,
    taxPaidStatus,
    taxDueDate,
    seatingCapacity,
    fuelType,
    operatingCity,
    services,
    verifiedDocs,
  ]);

  const getDoc = (type: PartnerDocument['doc_type']) => documents.find((d) => d.doc_type === type);

  const phoneDigits = phone.replace(/\D/g, '');
  const refDigits = referencePhone.replace(/\D/g, '');
  const cnicDigitsCount = cnicNumber.replace(/\D/g, '').length;

  const isApprovedVerified =
    profile.verification_status === 'approved' || myPartnerAppCloud?.verificationStatus === 'approved';
  const effectiveVerificationStatus: PartnerProfile['verification_status'] = isApprovedVerified
    ? 'approved'
    : profile.verification_status;

  const isDocReady = (type: PartnerDocument['doc_type']): boolean => {
    const d = getDoc(type);
    if (!d?.file_data_url) return false;
    if (!strictMode || isApprovedVerified) return true;
    return Boolean(
      verifiedDocs[type] ||
        d.status === 'approved' ||
        String(d.review_notes || '').toLowerCase().includes('verified')
    );
  };

  const step1Ready = isApprovedVerified || isDocReady('profile_photo');
  const step2Ready =
    isApprovedVerified ||
    (strictMode
      ? isDocReady('cnic_front') &&
        isDocReady('cnic_back') &&
        fullName.trim().length >= 2 &&
        cnicDigitsCount === 13
      : Boolean(getDoc('cnic_front')?.file_data_url && cnicNumber.trim().length >= 5));
  const step3Ready =
    isApprovedVerified ||
    (strictMode
      ? isDocReady('driving_licence') &&
        isDocReady('driving_licence_back') &&
        licenceNumber.trim().length >= 3
      : Boolean(getDoc('driving_licence')?.file_data_url || licenceNumber.trim().length >= 3));
  const step4Ready =
    isApprovedVerified ||
    (strictMode
      ? isDocReady('vehicle_registration') &&
        isDocReady('vehicle_registration_back') &&
        vehicleNumber.trim().length >= 3 &&
        vehicleName.trim().length >= 2
      : Boolean(getDoc('vehicle_registration')?.file_data_url || (vehicleNumber.trim() && vehicleName.trim())));
  const step5Ready = isApprovedVerified || isDocReady('vehicle_photo');
  const charCertUploaded = Boolean(getDoc('character_certificate')?.file_data_url);
  const charCertReady = isApprovedVerified || isDocReady('character_certificate');
  const step6Ready =
    isApprovedVerified ||
    Boolean(
      fullName.trim().length >= 2 &&
        phoneDigits.length >= 10 &&
        refDigits.length >= 10 &&
        operatingCity &&
        (!characterCertificateRequired || charCertReady)
    );

  let highestUnlockedStep = 1;
  if (step1Ready) {
    highestUnlockedStep = 2;
    if (step2Ready) {
      highestUnlockedStep = 3;
      if (step3Ready) {
        highestUnlockedStep = 4;
        if (step4Ready) {
          highestUnlockedStep = 5;
          if (step5Ready) {
            highestUnlockedStep = 6;
          }
        }
      }
    }
  }

  useEffect(() => {
    if (mode === 'documents' && strictMode && !isApprovedVerified && step > highestUnlockedStep) {
      setStep(highestUnlockedStep);
    }
  }, [mode, strictMode, isApprovedVerified, step, highestUnlockedStep]);

  const readinessItems = [
    {
      step: 1,
      done: step1Ready,
      label: tr(lang, 'Live Selfie Photo', 'لائیو سیلفی تصویر'),
    },
    {
      step: 2,
      done: step2Ready,
      label: tr(lang, 'CNIC Copy & Number', 'شناختی کارڈ کاپی اور نمبر'),
    },
    {
      step: 3,
      done: step3Ready,
      label: tr(lang, 'Driving Licence', 'ڈرائیونگ لائسنس'),
    },
    {
      step: 4,
      done: step4Ready,
      label: tr(lang, 'Vehicle Book & Plate', 'گاڑی کی بک اور نمبر پلیٹ'),
    },
    {
      step: 5,
      done: step5Ready,
      label: tr(lang, 'Vehicle Exterior Photo', 'گاڑی کی بیرونی تصویر'),
    },
    ...(characterCertificateRequired
      ? [
          {
            step: 6,
            done: charCertReady,
            label: tr(lang, 'Police Character Cert', 'پولیس کریکٹر سرٹیفیکیٹ'),
          },
        ]
      : []),
    {
      step: 6,
      done: Boolean(fullName.trim().length >= 2 && phoneDigits.length >= 10 && refDigits.length >= 10 && operatingCity),
      label: tr(lang, 'Contact & Reference Info', 'رابطہ اور حوالہ نمبر'),
    },
  ];

  const completedChecksCount = readinessItems.filter((item) => item.done).length;
  const realCompletionPct = isApprovedVerified
    ? 100
    : Math.round((completedChecksCount / readinessItems.length) * 100);

  const persistSnapshotLocally = (nextStatus: PartnerProfile['verification_status'], nextDocs = documents) => {
    const cleanName = fullName.trim() || user?.full_name || 'Pro Partner';
    const cleanPhone = phone.trim() || cleanPhoneDisplay(user?.phone);
    const updatedUser: User = {
      ...(user || {
        id: partnerId,
        role: 'partner',
        full_name: cleanName,
        phone: cleanPhone,
        whatsapp: cleanPhone,
        email: firebaseUser?.email || '',
        city: operatingCity,
        phone_verified: 1,
        created_at: new Date().toISOString(),
      }),
      full_name: cleanName,
      phone: cleanPhone || user?.phone || '',
      city: operatingCity,
    };
    const updatedProfile: PartnerProfile = {
      ...profile,
      user_id: partnerId,
      reference_phone: referencePhone.trim(),
      father_name: fatherName.trim(),
      cnic_number: cnicNumber.trim(),
      cnic_issue_date: cnicIssueDate,
      cnic_expiry: cnicExpiry,
      licence_number: licenceNumber.trim(),
      licence_expiry: licenceExpiry,
      vehicle_category_id: enforceVehicleTierConstraints(vehicleCategoryId, vehicleName) || vehicleCategoryId,
      vehicle_name: vehicleName.trim(),
      vehicle_number: vehicleNumber.trim().toUpperCase(),
      owner_name: ownerName.trim(),
      tax_paid_status: taxPaidStatus.trim(),
      tax_due_date: taxDueDate,
      seating_capacity: Number(seatingCapacity) || 4,
      fuel_type: fuelType,
      operating_city: operatingCity,
      service_eligibility: services.length ? services : ['pick_and_drop'],
      verification_status: nextStatus,
    };
    onUserUpdated?.(updatedUser);
    onProfileUpdated?.(updatedProfile);
    upsertSharedPartnerSubmission({
      user_id: partnerId,
      full_name: cleanName,
      father_name: fatherName.trim(),
      email: updatedUser.email || firebaseUser?.email || '',
      phone: cleanPhone,
      reference_phone: referencePhone.trim(),
      cnic_number: cnicNumber.trim(),
      cnic_issue_date: cnicIssueDate,
      cnic_expiry: cnicExpiry,
      licence_number: licenceNumber.trim(),
      licence_expiry: licenceExpiry,
      vehicle_category_id: updatedProfile.vehicle_category_id,
      vehicle_name: vehicleName.trim(),
      vehicle_number: vehicleNumber.trim().toUpperCase(),
      owner_name: ownerName.trim(),
      tax_paid_status: taxPaidStatus.trim(),
      tax_due_date: taxDueDate,
      seating_capacity: Number(seatingCapacity) || 4,
      fuel_type: fuelType,
      operating_city: operatingCity,
      service_eligibility: services.length ? services : ['pick_and_drop'],
      verification_status: nextStatus,
      admin_notes: profile.admin_notes || '',
      documents: nextDocs,
    });
    return { updatedUser, updatedProfile };
  };

  const applyOcrFieldsToForm = (docType: PartnerDocument['doc_type'], ocr: DocumentOcrResult | null) => {
    if (!ocr) return;
    if (ocr.fullName && (!fullName || docType === 'cnic_front')) setFullName(ocr.fullName);
    if (ocr.fatherName) setFatherName(ocr.fatherName);
    if (ocr.cnicNumber && ['cnic_front', 'cnic_back', 'driving_licence', 'driving_licence_back'].includes(docType)) {
      setCnicNumber((prev) => (docType.startsWith('cnic') || !prev ? ocr.cnicNumber || prev : prev));
    }
    if (ocr.cnicIssueDate && ['cnic_front', 'cnic_back'].includes(docType)) {
      setCnicIssueDate(ocr.cnicIssueDate);
    }
    if (ocr.cnicExpiry && ['cnic_front', 'cnic_back'].includes(docType)) {
      setCnicExpiry(ocr.cnicExpiry);
    }
    if (ocr.licenceNumber && ['driving_licence', 'driving_licence_back'].includes(docType)) {
      setLicenceNumber(ocr.licenceNumber);
    }
    if (ocr.licenceExpiry && ['driving_licence', 'driving_licence_back'].includes(docType)) {
      setLicenceExpiry(ocr.licenceExpiry);
    }
    if (ocr.vehicleNumber && ['vehicle_registration', 'vehicle_registration_back'].includes(docType)) {
      setVehicleNumber(String(ocr.vehicleNumber).toUpperCase());
    }
    if (['vehicle_registration', 'vehicle_registration_back'].includes(docType)) {
      if (ocr.vehicleName) {
        const displayLabel = [ocr.vehicleName, ocr.modelYear ? `(${ocr.modelYear})` : '', ocr.engineCc ? `${ocr.engineCc}cc` : '']
          .filter(Boolean)
          .join(' ')
          .trim();
        setVehicleName(displayLabel || ocr.vehicleName);
      }
      if (ocr.assignedCategoryId) {
        setVehicleCategoryId(ocr.assignedCategoryId);
      } else if (ocr.vehicleName) {
        const enforced = enforceVehicleTierConstraints(vehicleCategoryId, ocr.vehicleName);
        if (enforced) setVehicleCategoryId(enforced);
      }
      if (ocr.seatingCapacity && ocr.seatingCapacity > 0) {
        setSeatingCapacity(ocr.seatingCapacity);
      }
      if (ocr.modelYearEligible === false && ocr.modelYearError) {
        setAiScanError(ocr.modelYearError);
        toast.error(ocr.modelYearError);
      }
    }
    if (ocr.ownerName && ['vehicle_registration', 'vehicle_registration_back'].includes(docType)) {
      setOwnerName(ocr.ownerName);
    }
    if (ocr.taxPaidStatus && ['vehicle_registration', 'vehicle_registration_back'].includes(docType)) {
      setTaxPaidStatus(ocr.taxPaidStatus);
    }
    if (ocr.taxDueDate && ['vehicle_registration', 'vehicle_registration_back'].includes(docType)) {
      setTaxDueDate(ocr.taxDueDate);
    }
  };

  const persistDocumentPayload = async (
    docType: PartnerDocument['doc_type'],
    dataUrl: string,
    fileName: string,
    preScannedOcr?: DocumentOcrResult | null
  ) => {
    setUploadingType(docType);
    try {
      let ocr: DocumentOcrResult | null = preScannedOcr ?? null;
      const verifySupportedTypes: PartnerDocument['doc_type'][] = [
        'profile_photo',
        'cnic_front',
        'cnic_back',
        'driving_licence',
        'driving_licence_back',
        'vehicle_registration',
        'vehicle_registration_back',
        'vehicle_photo',
      ];
      if (!ocr && verifySupportedTypes.includes(docType)) {
        try {
          const res = await apiRequest<DocumentOcrResult>('/api/gemini/ocr', {
            method: 'POST',
            role: 'partner',
            body: { imageDataUrl: dataUrl, docType },
          });
          ocr = res;
        } catch (ocrErr: any) {
          if (strictMode && !isApprovedVerified) {
            const failMsg = tr(
              lang,
              ocrErr?.message || 'Cloud AI verification could not verify this photo. Check internet and try again.',
              'کلاؤڈ AI تصدیق مکمل نہ ہو سکی۔ براہِ کرم انٹرنیٹ چیک کر کے دوبارہ صاف تصویر لیں۔'
            );
            setDocRejections((prev) => ({ ...prev, [docType]: failMsg }));
            toast.error(failMsg);
            return;
          }
        }
      }

      if (strictMode && !isApprovedVerified && ocr) {
        const failedStrict =
          ocr.docValid === false ||
          ocr.docTypeMatch === false ||
          ocr.isScreenRecapture === true ||
          ocr.imageQuality === 'blurry' ||
          ocr.imageQuality === 'unreadable' ||
          (docType === 'profile_photo' &&
            (ocr.selfieFaceClear === false || ocr.selfieCloseFaceOnly === false));
        if (failedStrict) {
          const reason =
            lang === 'ur'
              ? ocr.rejectionReasonUr ||
                ocr.rejectionReasonEn ||
                ocr.qualityMessage ||
                'تصویر واضح یا درست نہیں ہے۔ براہِ کرم دوبارہ صاف تصویر لیں۔'
              : ocr.rejectionReasonEn ||
                ocr.qualityMessage ||
                'Photo rejected by AI quality check. Please capture a clear authentic photo.';
          setDocRejections((prev) => ({ ...prev, [docType]: reason }));
          setVerifiedDocs((prev) => ({ ...prev, [docType]: false }));
          toast.error(reason);
          return;
        }
      }

      setDocRejections((prev) => {
        const next = { ...prev };
        delete next[docType];
        return next;
      });
      if (ocr || !strictMode) {
        setVerifiedDocs((prev) => ({ ...prev, [docType]: true }));
      }

      if (ocr) {
        applyOcrFieldsToForm(docType, ocr);
        toast.success(
          docType === 'profile_photo'
            ? tr(lang, 'Live selfie verified clear! You may proceed.', 'لائیو سیلفی واضح اور تصدیق شدہ ہے! اب آپ آگے جا سکتے ہیں۔')
            : docType === 'vehicle_photo'
            ? tr(lang, 'Vehicle photo verified clearly!', 'گاڑی کی تصویر واضح تصدیق ہو گئی ہے!')
            : lang === 'ur'
            ? 'ذہین AI نے دستاویز تصدیق کر کے نیچے فارم خودکار بھر دیا ہے!'
            : 'AI verified your document and auto-filled the form below!'
        );
      }

      const existing = getDoc(docType);
      const localDoc: PartnerDocument = {
        id: existing?.id || `DOC-${Date.now()}`,
        partner_id: partnerId,
        doc_type: docType,
        file_name: fileName,
        file_data_url: dataUrl,
        status: 'pending',
        expiry_date: existing?.expiry_date || '',
        review_notes: ocr?.docValid ? 'AI Verified Clear & Authentic' : '',
        is_public: docType === 'profile_photo' || docType === 'vehicle_photo' ? 1 : 0,
        uploaded_at: new Date().toISOString(),
      };

      const nextDocs = [localDoc, ...documents.filter((d) => d.doc_type !== docType)];
      onLocalDocumentSaved?.(localDoc);
      const isAlreadyApproved =
        profile.verification_status === 'approved' || myPartnerAppCloud?.verificationStatus === 'approved';
      const nextStatus: PartnerProfile['verification_status'] = isAlreadyApproved
        ? 'approved'
        : 'under_review';
      persistSnapshotLocally(nextStatus, nextDocs);

      let syncedToServer = false;
      try {
        const apiRes = await apiRequest<{
          document?: PartnerDocument;
          verificationStatus?: PartnerProfile['verification_status'];
          autoVerified?: boolean;
        }>('/api/partner/documents', {
          method: 'POST',
          role: 'partner',
          body: {
            docType,
            fileName,
            fileDataUrl: dataUrl,
            expiryDate: existing?.expiry_date || '',
            isPublic: localDoc.is_public === 1,
          },
        });
        const updatedDocs = apiRes.document
          ? [apiRes.document, ...documents.filter((d) => d.doc_type !== docType)]
          : nextDocs;
        if (apiRes.document) {
          onLocalDocumentSaved?.(apiRes.document);
        }
        if (apiRes.autoVerified || apiRes.verificationStatus === 'approved') {
          persistSnapshotLocally('approved', updatedDocs);
        }
        syncedToServer = true;
      } catch (err: any) {
        if (!isBackendOfflineError(err)) {
          throw err;
        }
      }

      // Always mirror document to Firestore when signed in (auto-establishing anonymous cloud session if needed)
      let hasCloudAuth = Boolean(firebaseUser);
      if (!hasCloudAuth) {
        const ensured = await ensureFirebaseCloudSession('partner', operatingCity, lang).catch(() => null);
        hasCloudAuth = Boolean(ensured);
      }
      if (hasCloudAuth) {
        try {
          await syncPartnerDocument({
            docType,
            fileName,
            fileDataUrl: dataUrl,
            expiryDate: existing?.expiry_date || '',
            isPublic: localDoc.is_public === 1,
            fallbackName: fullName.trim() || user?.full_name || 'Pro Partner',
            fallbackCity: operatingCity,
            fallbackPhone: phone.trim() || cleanPhoneDisplay(user?.phone),
          });
          syncedToServer = true;
        } catch {
          // Firestore non-fatal if local bridge succeeded
        }
      }

      if (syncedToServer) {
        void onRefresh();
      }

      if (
        docType === 'vehicle_registration' ||
        docType === 'vehicle_registration_back' ||
        docType === 'vehicle_photo'
      ) {
        void runAiCrossVerification(nextDocs);
      }

      if (ocr?.imageQuality && ocr.imageQuality !== 'sharp') {
        toast.warning(
          tr(
            lang,
            `Document saved, but photo appears blurry: ${ocr.qualityMessage || 'Please upload a sharper copy if needed.'}`,
            `دستاویز محفوظ ہو گئی ہے، مگر تصویر ہلکی دھندلی ہے۔ بہتر منظوری کے لیے صاف تصویر اپ لوڈ کریں۔`
          )
        );
      } else {
        toast.success(
          tr(
            lang,
            'Document uploaded and synced directly for Super Admin review.',
            'دستاویز کامیابی سے محفوظ ہو کر سپر ایڈمن پینل میں بھیج دی گئی ہے۔'
          )
        );
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Upload failed. Please try again.', 'اپ لوڈ ناکام ہو گیا۔ براہِ کرم دوبارہ کوشش کریں۔'));
    } finally {
      setUploadingType(null);
    }
  };

  const runAiCrossVerification = async (overrideDocs?: PartnerDocument[]) => {
    const sourceDocs = overrideDocs || documents;
    const imagesPayload: Record<string, string> = {};
    for (const d of sourceDocs) {
      if (d?.doc_type && d?.file_data_url && d.file_data_url.startsWith('data:image/')) {
        imagesPayload[d.doc_type] = d.file_data_url;
      }
    }
    if (Object.keys(imagesPayload).length === 0) {
      toast.warning(
        tr(
          lang,
          'Please upload your vehicle registration card and vehicle photo first.',
          'پہلے گاڑی کی کاپی / سمارٹ کارڈ اور گاڑی کی تصویر اپ لوڈ کریں۔'
        )
      );
      return;
    }

    setAiScanning(true);
    setAiScanError(null);
    try {
      const result = await apiRequest<PartnerAiVerificationSummary>('/api/partner/verify-onboarding', {
        method: 'POST',
        role: 'partner',
        body: { images: imagesPayload },
      });
      setAiVerification(result);
      if (result.assigned_category_id) {
        setVehicleCategoryId(result.assigned_category_id);
      }
      const detectedName = [result.make, result.model, result.year ? `(${result.year})` : '']
        .filter(Boolean)
        .join(' ')
        .trim();
      if (detectedName) setVehicleName(detectedName);
      if (result.plate_number_doc || result.plate_number_photo) {
        setVehicleNumber((result.plate_number_doc || result.plate_number_photo).toUpperCase());
      }
      if (result.seating_capacity) setSeatingCapacity(result.seating_capacity);
      if (result.owner_name) setOwnerName(result.owner_name);
      if (result.cnic_number && !cnicNumber) setCnicNumber(result.cnic_number);
      if (result.license_number && !licenceNumber) setLicenceNumber(result.license_number);
      if (result.license_expiry_date && !licenceExpiry) setLicenceExpiry(result.license_expiry_date);

      void onRefresh();
      if (result.status === 'AUTO_APPROVED') {
        toast.success(
          tr(
            lang,
            `AI Verified! Locked category: ${result.assigned_category}`,
            `تصدیق مکمل! آپ کی گاڑی ${result.assigned_category} کیٹیگری میں لاک ہو گئی ہے۔`
          )
        );
      } else {
        toast.warning(
          tr(
            lang,
            `Category locked to ${result.assigned_category}. Flagged for manual admin review.`,
            `کیٹیگری ${result.assigned_category} میں لاک ہو گئی ہے۔ ایڈمن دستی جانچ کرے گا۔`
          )
        );
      }
    } catch (err: any) {
      const msg =
        err?.message ||
        tr(lang, 'AI verification failed. Please retry.', 'AI تصدیق ناکام ہو گئی، دوبارہ کوشش کریں۔');
      setAiScanError(msg);
      if (!isBackendOfflineError(err)) {
        toast.error(msg);
      }
    } finally {
      setAiScanning(false);
    }
  };

  const handleDocumentUpload = async (docType: PartnerDocument['doc_type'], file: File) => {
    setUploadingType(docType);
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file, 1280, 0.82);
      await persistDocumentPayload(docType, dataUrl, fileName);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Upload failed. Please try again.', 'اپ لوڈ ناکام ہو گیا۔ براہِ کرم دوبارہ کوشش کریں۔'));
      setUploadingType(null);
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    try {
      const isAlreadyApproved =
        profile.verification_status === 'approved' || myPartnerAppCloud?.verificationStatus === 'approved';
      const nextStatus: PartnerProfile['verification_status'] = isAlreadyApproved
        ? 'approved'
        : documents.length >= 1
        ? 'documents_pending'
        : 'incomplete';
      persistSnapshotLocally(nextStatus, documents);

      const enforcedCategoryId =
        enforceVehicleTierConstraints(vehicleCategoryId, vehicleName) || vehicleCategoryId;

      try {
        await apiRequest('/api/partner/registration', {
          method: 'PUT',
          role: 'partner',
          body: {
            fullName: fullName.trim(),
            fatherName: fatherName.trim(),
            phone: phone.trim(),
            referencePhone: referencePhone.trim(),
            cnicNumber: cnicNumber.trim(),
            cnicIssueDate,
            cnicExpiry,
            licenceNumber: licenceNumber.trim(),
            licenceExpiry,
            vehicleCategoryId: enforcedCategoryId,
            vehicleName: vehicleName.trim(),
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            ownerName: ownerName.trim(),
            taxPaidStatus: taxPaidStatus.trim(),
            taxDueDate,
            seatingCapacity,
            fuelType,
            operatingCity,
            serviceEligibility: services,
            isDraft: true,
          },
        });
      } catch (err: any) {
        if (!isBackendOfflineError(err)) throw err;
      }

      let hasCloudAuthDraft = Boolean(firebaseUser);
      if (!hasCloudAuthDraft) {
        const ensured = await ensureFirebaseCloudSession('partner', operatingCity, lang).catch(() => null);
        hasCloudAuthDraft = Boolean(ensured);
      }
      if (hasCloudAuthDraft) {
        try {
          await syncPartnerApplication({
            fullName: fullName.trim() || user?.full_name || 'Pro Partner',
            email: user?.email || firebaseUser?.email || '',
            phone: phone.trim(),
            referencePhone: referencePhone.trim(),
            cnicNumber: cnicNumber.trim(),
            cnicExpiry,
            licenceNumber: licenceNumber.trim(),
            licenceExpiry,
            vehicleCategoryId: enforcedCategoryId,
            vehicleName: vehicleName.trim(),
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            seatingCapacity,
            fuelType,
            operatingCity,
            serviceEligibility: services,
            docsCount: documents.length,
            isSubmit: false,
          });
        } catch {
          // non-fatal
        }
      }

      toast.success(
        tr(
          lang,
          'Draft saved securely to your Partner ID. Your numbers and details will stay here.',
          'آپ کی معلومات آپ کی آئی ڈی کے ساتھ محفوظ کر لی گئی ہیں، اب یہ دوبارہ نہیں مٹیں گی۔'
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not save draft.', 'ڈرافٹ محفوظ نہ ہو سکا۔'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (fullName.trim().length < 2) {
      toast.error(tr(lang, 'Please enter your complete full name.', 'براہِ کرم اپنا مکمل نام درج کریں۔'));
      return;
    }
    if (phoneDigits.length < 10) {
      toast.error(
        tr(
          lang,
          'Please enter a complete 11-digit mobile number (e.g. 03001234567).',
          'براہِ کرم مکمل 11 ہندسوں کا موبائل نمبر درج کریں (مثال: 03001234567)۔'
        )
      );
      return;
    }
    if (refDigits.length < 10) {
      toast.error(
        tr(
          lang,
          'Please enter a complete 11-digit reference mobile number.',
          'براہِ کرم مکمل 11 ہندسوں کا حوالہ موبائل نمبر درج کریں۔'
        )
      );
      return;
    }

    if (aiVerification?.model_year_eligible === false) {
      toast.error(
        aiVerification.model_year_error ||
          tr(
            lang,
            `Only ${aiVerification.min_required_year || 2010}+ models are accepted for this vehicle type.`,
            `اس گاڑی کے لیے کم از کم ${aiVerification.min_required_year || 2010} یا اس سے نیا ماڈل ضروری ہے۔`
          )
      );
      return;
    }

    setSaving(true);
    try {
      const enforcedCategoryId =
        enforceVehicleTierConstraints(vehicleCategoryId, vehicleName) || vehicleCategoryId;
      const isAlreadyApproved =
        profile.verification_status === 'approved' || myPartnerAppCloud?.verificationStatus === 'approved';
      const targetStatus: PartnerProfile['verification_status'] = isAlreadyApproved
        ? 'approved'
        : documents.length >= 1
        ? 'under_review'
        : 'documents_pending';

      let expressOk = false;
      let expressRes: { user?: User; partnerProfile?: PartnerProfile; queuedForReview?: boolean; message?: string } | null = null;
      try {
        expressRes = await apiRequest('/api/partner/registration', {
          method: 'PUT',
          role: 'partner',
          body: {
            fullName: fullName.trim(),
            fatherName: fatherName.trim(),
            phone: phone.trim(),
            referencePhone: referencePhone.trim(),
            cnicNumber: cnicNumber.trim(),
            cnicIssueDate,
            cnicExpiry,
            licenceNumber: licenceNumber.trim(),
            licenceExpiry,
            vehicleCategoryId: enforcedCategoryId,
            vehicleName: vehicleName.trim(),
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            ownerName: ownerName.trim(),
            taxPaidStatus: taxPaidStatus.trim(),
            taxDueDate,
            seatingCapacity,
            fuelType,
            operatingCity,
            serviceEligibility: services,
            isDraft: false,
          },
        });
        expressOk = true;
      } catch (err: any) {
        if (!isBackendOfflineError(err)) {
          throw err;
        }
      }

      if (expressRes?.user) {
        onUserUpdated?.(expressRes.user);
      }
      if (expressRes?.partnerProfile) {
        const mergedProfile: PartnerProfile =
          isAlreadyApproved &&
          ['incomplete', 'documents_pending', 'under_review'].includes(
            expressRes.partnerProfile.verification_status
          )
            ? { ...expressRes.partnerProfile, verification_status: 'approved' }
            : expressRes.partnerProfile;
        onProfileUpdated?.(mergedProfile);
      } else {
        persistSnapshotLocally(targetStatus, documents);
      }

      // Sync to Firestore so Admin Panel always receives submitted registration & documents
      let hasCloudAuthSubmit = Boolean(firebaseUser);
      if (!hasCloudAuthSubmit) {
        const ensured = await ensureFirebaseCloudSession('partner', operatingCity, lang).catch(() => null);
        hasCloudAuthSubmit = Boolean(ensured);
      }
      if (hasCloudAuthSubmit) {
        try {
          await syncPartnerApplication({
            fullName: fullName.trim(),
            email: user?.email || firebaseUser?.email || '',
            phone: phone.trim(),
            referencePhone: referencePhone.trim(),
            cnicNumber: cnicNumber.trim(),
            cnicExpiry,
            licenceNumber: licenceNumber.trim(),
            licenceExpiry,
            vehicleCategoryId,
            vehicleName: vehicleName.trim(),
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            seatingCapacity,
            fuelType,
            operatingCity,
            serviceEligibility: services,
            docsCount: documents.length,
            isSubmit: true,
          });
          // Ensure any previously local-only documents are also pushed to Firestore
          for (const docItem of documents) {
            if (docItem.file_data_url) {
              await syncPartnerDocument({
                docType: docItem.doc_type,
                fileName: docItem.file_name,
                fileDataUrl: docItem.file_data_url,
                expiryDate: docItem.expiry_date || '',
                isPublic: docItem.is_public === 1,
                fallbackName: fullName.trim(),
                fallbackCity: operatingCity,
                fallbackPhone: phone.trim(),
              });
            }
          }
        } catch {
          // Local bridge already preserved submission
        }
      }

      if (expressOk) {
        void onRefresh();
      }

      toast.success(
        expressRes?.queuedForReview
          ? tr(
              lang,
              'Updated vehicle details queued for Super Admin review. Your saved records remain intact.',
              'گاڑی کی نئی تفصیلات سپر ایڈمن کی نظرثانی کے لیے بھیج دی گئی ہیں۔'
            )
          : tr(
              lang,
              'Application submitted! Your details and documents are now visible in the Super Admin Panel for approval.',
              'درخواست کامیابی سے جمع ہو گئی ہے! آپ کی تمام تفصیلات اور دستاویزات براہِ راست ایڈمن پینل میں پہنچ چکی ہیں۔'
            )
      );
    } catch (err: any) {
      toast.error(
        err?.message ||
          tr(
            lang,
            'Submission failed. Please verify your entries and try again.',
            'درخواست جمع کرانے میں رکاوٹ پیش آئی۔ براہِ کرم معلومات چیک کر کے دوبارہ کوشش کریں۔'
          )
      );
    } finally {
      setSaving(false);
    }
  };

  const stepTitles = [
    { num: 1, titleEn: 'Live Selfie', titleUr: 'لائیو سیلفی' },
    { num: 2, titleEn: 'CNIC Scan', titleUr: 'شناختی کارڈ' },
    { num: 3, titleEn: 'Driving Licence', titleUr: 'ڈرائیونگ لائسنس' },
    { num: 4, titleEn: 'Vehicle Book', titleUr: 'گاڑی کی بک' },
    { num: 5, titleEn: 'Vehicle Photo', titleUr: 'گاڑی کی تصویر' },
    { num: 6, titleEn: 'Review & Submit', titleUr: 'جائزہ اور سبمٹ' },
  ];

  const cardSurface = 'border-ds-gold/35 bg-white text-ds-text';
  const subSurface = 'border-ds-border-warm bg-ds-surface-warm';
  const inputSurface =
    'border-ds-gold/40 bg-white text-ds-text placeholder:text-zinc-400 focus:border-ds-gold focus:outline-none';
  const labelTone = 'text-ds-text';
  const mutedTone = 'text-zinc-600';
  const urBodyClass = lang === 'ur' ? 'leading-[2.0]' : '';

  const statusTone =
    effectiveVerificationStatus === 'approved'
      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
      : effectiveVerificationStatus === 'under_review'
      ? 'bg-ds-surface-gold border-ds-gold/60 text-[#5C4100]'
      : effectiveVerificationStatus === 'rejected' || effectiveVerificationStatus === 'suspended'
      ? 'bg-rose-50 border-rose-300 text-rose-950'
      : 'bg-ds-surface-warm border-ds-gold/40 text-ds-text';

  return (
    <div className="space-y-5 w-full max-w-3xl mx-auto pb-24 md:pb-12">
      {/* Verification Status & Persistent ID Strip */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs ${statusTone}`}>
        <div className="flex items-start gap-3 min-w-0">
          <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-ds-gold" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider">
                {tr(lang, 'Account Status:', 'اکاؤنٹ اسٹیٹس:')} {trVerificationStatus(lang, effectiveVerificationStatus)}
              </span>
              <span className="px-2 py-0.5 rounded-full border bg-white border-ds-gold/40 font-mono text-ds-2xs font-bold text-ds-gold-dark">
                ID: {user?.email || partnerId.slice(0, 14)}
              </span>
            </div>
            <p className={`text-ds-micro mt-1 opacity-90 ${urBodyClass}`}>
              {effectiveVerificationStatus === 'approved'
                ? tr(lang, 'Your Pro Partner verification is approved (100% Verified). You can go Online and accept rides.', 'آپ کی پرو پارٹنر تصدیق مکمل ہو چکی ہے۔ اب آپ آن لائن جا کر سواریاں قبول کر سکتے ہیں۔')
                : effectiveVerificationStatus === 'under_review'
                ? tr(lang, 'Submitted to Super Admin Panel. Your uploaded documents and details remain safely saved.', 'آپ کی درخواست سپر ایڈمن پینل میں موجود ہے۔ تمام دستاویزات اور نمبر آپ کی آئی ڈی میں محفوظ ہیں۔')
                : tr(lang, 'All details & photos you add stay permanently saved to your Partner ID across sessions.', 'آپ جو بھی نمبر یا تصویر ایک بار محفوظ کریں گے وہ آپ کی آئی ڈی میں مستقل محفوظ رہے گی۔')}
            </p>
            {profile.admin_notes && (
              <p className="text-ds-micro font-bold mt-1.5 px-2.5 py-1 rounded-lg border bg-white/85 border-ds-gold/30 text-ds-text">
                {tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')} {profile.admin_notes}
              </p>
            )}
          </div>
        </div>
        <span className="text-ds-micro font-bold px-2.5 py-1 rounded-lg border bg-white border-emerald-300 text-emerald-800 shrink-0">
          {tr(lang, 'Auto-Saved', 'خودکار محفوظ')} ✓
        </span>
      </div>

      {/* Progress Bar Header */}
      <div className={`rounded-2xl border p-5 space-y-4 shadow-sm ${cardSurface}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold-deep">
              {tr(lang, `Step ${step} of ${totalSteps}`, `مرحلہ ${step} از ${totalSteps}`)}
            </span>
            <h2 className="font-display text-lg font-bold text-ds-text">
              {lang === 'ur' ? stepTitles[step - 1].titleUr : stepTitles[step - 1].titleEn}
            </h2>
          </div>
          <span className="px-3 py-1 rounded-full border bg-ds-surface-gold border-ds-gold/60 text-ds-gold-dark font-mono text-xs font-bold">
            {realCompletionPct}% {tr(lang, 'Ready', 'مکمل')}
          </span>
        </div>

        <div className="w-full h-2.5 rounded-full overflow-hidden bg-[#F1E8CF]">
          <div
            className="bg-gradient-to-r from-ds-gold to-ds-gold-bright h-full transition-all duration-300"
            style={{ width: `${Math.max(8, realCompletionPct)}%` }}
          />
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
          {stepTitles.map((st, idx) => {
            const done = readinessItems[idx]?.done;
            const locked = strictMode && !isApprovedVerified && st.num > highestUnlockedStep;
            return (
              <button
                key={st.num}
                type="button"
                disabled={locked}
                onClick={() => {
                  if (locked) {
                    toast.warning(
                      tr(
                        lang,
                        'Complete and verify the current step first before continuing.',
                        'آگے جانے سے پہلے موجودہ مرحلے کی تصدیق مکمل کریں۔'
                      )
                    );
                    return;
                  }
                  setStep(st.num);
                }}
                className={`text-ds-2xs font-bold py-1.5 px-1.5 rounded-lg border text-center truncate transition-all flex items-center justify-center gap-1 ${
                  step === st.num
                    ? 'border-ds-gold bg-[#FFF4CC] text-ds-text ring-1 ring-ds-gold'
                    : done
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : locked
                    ? 'border-zinc-200 bg-zinc-100 text-zinc-400 cursor-not-allowed opacity-70'
                    : 'border-ds-border-warm bg-ds-surface-warm text-zinc-600 hover:border-ds-gold'
                }`}
              >
                {locked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                <span className="truncate">
                  {done ? '✓ ' : `${st.num}. `}
                  {lang === 'ur' ? st.titleUr : st.titleEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 1: Selfie Upload */}
      {step === 1 && (
        <div className={`rounded-2xl border p-6 space-y-5 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <Camera className="w-5 h-5 text-ds-gold" />
              {tr(lang, '1. Pro Partner Live Selfie (Clear Face Only)', '1. پرو پارٹنر لائیو سیلفی (صرف واضح چہرہ)')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Take a bright, front-facing close-up selfie showing ONLY your clear face and shoulders (no full-body photo). Required to unlock CNIC step.',
                'روشنی میں سیدھا کیمرے کی طرف دیکھ کر صرف اپنے چہرے کی واضح سیلفی لیں (پوری تصویر نہ لیں)۔ جب تک چہرہ صاف تصدیق نہ ہو اگلا بٹن نہیں کھلے گا۔'
              )}
            </p>
          </div>

          <div className={`flex flex-col items-center justify-center p-6 border-2 border-dashed rounded-2xl space-y-4 ${subSurface}`}>
            {getDoc('profile_photo')?.file_data_url ? (
              <div className="flex flex-col items-center gap-2">
                <div className={`relative w-36 h-36 rounded-2xl overflow-hidden border-2 shadow-md ${isDocReady('profile_photo') ? 'border-emerald-500' : 'border-amber-500'}`}>
                  <img src={getDoc('profile_photo')?.file_data_url} alt="Selfie" className="w-full h-full object-cover" />
                </div>
                {isDocReady('profile_photo') ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-ds-2xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {tr(lang, 'Face Clear & AI Verified ✓', 'چہرہ واضح اور تصدیق شدہ ✓')}
                  </span>
                ) : strictMode && !isApprovedVerified ? (
                  <button
                    type="button"
                    disabled={uploadingType === 'profile_photo'}
                    onClick={() => {
                      const d = getDoc('profile_photo');
                      if (d?.file_data_url) void persistDocumentPayload('profile_photo', d.file_data_url, d.file_name || 'selfie.jpg');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-ds-2xs font-bold hover:bg-amber-600"
                  >
                    {uploadingType === 'profile_photo' ? <Loader2 className="w-3 h-3 animate-spin" /> : <ScanLine className="w-3 h-3" />}
                    <span>{tr(lang, 'Verify Existing Selfie Now', 'موجودہ سیلفی AI سے تصدیق کریں')}</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="w-24 h-24 rounded-full bg-zinc-200 flex items-center justify-center text-zinc-400">
                <Camera className="w-8 h-8" />
              </div>
            )}

            {docRejections.profile_photo && (
              <div className="w-full max-w-md rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{docRejections.profile_photo}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 justify-center">
              <button
                type="button"
                onClick={() =>
                  setScannerDoc({
                    docType: 'profile_photo',
                    docLabel: tr(lang, 'Live Face Selfie (Close-up Only)', 'لائیو واضح چہرے کی سیلفی'),
                  })
                }
                className="pr-no-recolor inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-extrabold hover:bg-zinc-900 shadow-md border border-ds-gold/70"
              >
                <ScanLine className="w-4 h-4" />
                <span>{tr(lang, 'Smart Face Camera Scan', 'اسمارٹ چہرہ کیمرہ اسکین')}</span>
              </button>

              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ds-obsidian text-white text-xs font-bold hover:bg-zinc-800 cursor-pointer shadow-md border border-zinc-700">
                {uploadingType === 'profile_photo' ? <Loader2 className="w-4 h-4 animate-spin text-ds-gold" /> : <Camera className="w-4 h-4 text-ds-gold-bright" />}
                <span>{tr(lang, 'Device Camera', 'فون کیمرہ')}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleDocumentUpload('profile_photo', f);
                  }}
                />
              </label>

              {!strictMode && (
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-50 cursor-pointer shadow-xs border border-zinc-300">
                  <Upload className="w-4 h-4 text-zinc-500" />
                  <span>{tr(lang, 'Upload from Gallery', 'گیلری سے اپ لوڈ')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleDocumentUpload('profile_photo', f);
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-zinc-200/60">
            {strictMode && !isApprovedVerified && !step1Ready ? (
              <span className="text-ds-micro font-bold text-amber-700 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {tr(lang, 'Verify a clear close-up face selfie to unlock CNIC step.', 'اگلا بٹن کھولنے کے لیے پہلے صاف چہرے کی سیلفی تصدیق کروائیں۔')}
              </span>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={strictMode && !isApprovedVerified && !step1Ready}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-amber-400 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>{tr(lang, 'Continue to CNIC', 'شناختی کارڈ پر جائیں')}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: CNIC Front & Back with AI OCR */}
      {step === 2 && (
        <div className={`rounded-2xl border p-6 space-y-6 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-ds-gold" />
              {tr(lang, '2. CNIC Front & Back (AI Auto-Scan)', '2. شناختی کارڈ فرنٹ اور بیک (خودکار اسکین)')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Upload CNIC Front & Back copies. Your CNIC number and expiry stay saved permanently to your account.',
                'شناختی کارڈ کے فرنٹ اور بیک کی واضح تصویر اپ لوڈ کریں۔ آپ کا درج کردہ نمبر آپ کی آئی ڈی میں مستقل محفوظ رہے گا۔'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'CNIC Front Copy', 'شناختی کارڈ فرنٹ')}</div>
              {getDoc('cnic_front')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('cnic_front')?.file_data_url} alt="CNIC Front" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Front Uploaded', 'فرنٹ اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'cnic_front', docLabel: tr(lang, 'CNIC Front Copy', 'شناختی کارڈ فرنٹ') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'cnic_front' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('cnic_front', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('cnic_front', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'CNIC Back Copy', 'شناختی کارڈ بیک')}</div>
              {getDoc('cnic_back')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('cnic_back')?.file_data_url} alt="CNIC Back" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Back Uploaded', 'بیک اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'cnic_back', docLabel: tr(lang, 'CNIC Back Copy', 'شناختی کارڈ بیک') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'cnic_back' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('cnic_back', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('cnic_back', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border space-y-3 border-ds-gold/50 bg-ds-surface-gold">
            <div className="text-xs font-bold flex items-center gap-1.5 text-ds-gold-dark">
              <Sparkles className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'Auto-Scanned CNIC Form (Auto-Filled from Photo):', 'شناختی کارڈ فارم (تصویر سے خودکار بھرا گیا):')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Full Name', 'پورا نام')}</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Muhammad Ali"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Father / Husband Name', 'والد / شوہر کا نام')}</label>
                <input
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  placeholder="Ahmed Khan"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'CNIC Number', 'شناختی کارڈ نمبر')}</label>
                <input
                  value={cnicNumber}
                  onChange={(e) => setCnicNumber(e.target.value)}
                  placeholder="37405-XXXXXXX-X"
                  className={`w-full px-3 py-2 rounded-lg border font-mono text-xs ${inputSurface}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Issue Date', 'تاریخِ اجرا')}</label>
                  <input
                    type="date"
                    value={cnicIssueDate}
                    onChange={(e) => setCnicIssueDate(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Expiry Date', 'تاریخِ تنسیخ')}</label>
                  <input
                    type="date"
                    value={cnicExpiry}
                    onChange={(e) => setCnicExpiry(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputSurface}`}
                  />
                </div>
              </div>
            </div>
          </div>

          {(docRejections.cnic_front || docRejections.cnic_back) && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{docRejections.cnic_front || docRejections.cnic_back}</span>
            </div>
          )}

          {strictMode && !isApprovedVerified && !step2Ready && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-ds-micro font-bold text-amber-900 flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {tr(
                  lang,
                  'Required to continue: Verified CNIC Front + Back, Full Name, and 13-digit CNIC number.',
                  'آگے بڑھنے کے لیے شناختی کارڈ فرنٹ، بیک، مکمل نام اور 13 ہندسوں کا کارڈ نمبر لازمی ہے۔'
                )}
              </span>
              {((getDoc('cnic_front')?.file_data_url && !isDocReady('cnic_front')) ||
                (getDoc('cnic_back')?.file_data_url && !isDocReady('cnic_back'))) && (
                <button
                  type="button"
                  onClick={async () => {
                    const cf = getDoc('cnic_front');
                    const cb = getDoc('cnic_back');
                    if (cf?.file_data_url && !isDocReady('cnic_front')) {
                      await persistDocumentPayload('cnic_front', cf.file_data_url, cf.file_name || 'cnic_front.jpg');
                    }
                    if (cb?.file_data_url && !isDocReady('cnic_back')) {
                      await persistDocumentPayload('cnic_back', cb.file_data_url, cb.file_name || 'cnic_back.jpg');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-ds-2xs font-bold"
                >
                  {tr(lang, 'Verify Uploaded CNIC', 'اپ لوڈ شدہ کارڈ چیک کریں')}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-zinc-200/60">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{tr(lang, 'Back', 'پچھلا')}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-bold hover:border-ds-gold"
              >
                {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-ds-gold" />}
                <span>{tr(lang, 'Save Draft', 'محفوظ کریں')}</span>
              </button>
              <button
                type="button"
                disabled={strictMode && !isApprovedVerified && !step2Ready}
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-amber-400 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>{tr(lang, 'Continue to Licence', 'لائسنس پر جائیں')}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Driving License (Front & Back Both Sides) */}
      {step === 3 && (
        <div className={`rounded-2xl border p-6 space-y-6 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-ds-gold" />
              {tr(lang, '3. Driving Licence Front & Back (AI Auto-Scan)', '3. ڈرائیونگ لائسنس فرنٹ اور بیک (خودکار اسکین)')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Upload clear Front & Back photos of your driving licence. AI will auto-fill the form below.',
                'ڈرائیونگ لائسنس کے فرنٹ اور بیک دونوں اطراف کی تصویر اپ لوڈ کریں، فارم خودکار بھرا جائے گا۔'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'Licence Front Copy', 'لائسنس فرنٹ')}</div>
              {getDoc('driving_licence')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('driving_licence')?.file_data_url} alt="Licence Front" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Front Uploaded', 'فرنٹ اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'driving_licence', docLabel: tr(lang, 'Licence Front Copy', 'لائسنس فرنٹ') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'driving_licence' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('driving_licence', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('driving_licence', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'Licence Back Copy', 'لائسنس بیک')}</div>
              {getDoc('driving_licence_back')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('driving_licence_back')?.file_data_url} alt="Licence Back" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Back Uploaded', 'بیک اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'driving_licence_back', docLabel: tr(lang, 'Licence Back Copy', 'لائسنس بیک') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'driving_licence_back' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('driving_licence_back', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('driving_licence_back', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border space-y-3 border-ds-gold/50 bg-ds-surface-gold">
            <div className="text-xs font-bold flex items-center gap-1.5 text-ds-gold-dark">
              <Sparkles className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'Auto-Scanned Licence Form:', 'ڈرائیونگ لائسنس فارم (خودکار بھرا گیا):')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Licence Number', 'لائسنس نمبر')}</label>
                <input
                  value={licenceNumber}
                  onChange={(e) => setLicenceNumber(e.target.value)}
                  placeholder="ISB-123456"
                  className={`w-full px-3 py-2 rounded-lg border font-mono text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Licence Expiry', 'لائسنس کی میعاد')}</label>
                <input
                  type="date"
                  value={licenceExpiry}
                  onChange={(e) => setLicenceExpiry(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
            </div>
          </div>

          {(docRejections.driving_licence || docRejections.driving_licence_back) && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{docRejections.driving_licence || docRejections.driving_licence_back}</span>
            </div>
          )}

          {strictMode && !isApprovedVerified && !step3Ready && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-ds-micro font-bold text-amber-900 flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {tr(
                  lang,
                  'Required to continue: Verified Driving Licence Front & Back and Licence Number.',
                  'آگے بڑھنے کے لیے ڈرائیونگ لائسنس فرنٹ، بیک اور لائسنس نمبر لازمی ہے۔'
                )}
              </span>
              {((getDoc('driving_licence')?.file_data_url && !isDocReady('driving_licence')) ||
                (getDoc('driving_licence_back')?.file_data_url && !isDocReady('driving_licence_back'))) && (
                <button
                  type="button"
                  onClick={async () => {
                    const lf = getDoc('driving_licence');
                    const lb = getDoc('driving_licence_back');
                    if (lf?.file_data_url && !isDocReady('driving_licence')) {
                      await persistDocumentPayload('driving_licence', lf.file_data_url, lf.file_name || 'licence_front.jpg');
                    }
                    if (lb?.file_data_url && !isDocReady('driving_licence_back')) {
                      await persistDocumentPayload('driving_licence_back', lb.file_data_url, lb.file_name || 'licence_back.jpg');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-ds-2xs font-bold"
                >
                  {tr(lang, 'Verify Uploaded Licence', 'اپ لوڈ شدہ لائسنس چیک کریں')}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-zinc-200/60">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{tr(lang, 'Back', 'پچھلا')}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-bold hover:border-ds-gold"
              >
                {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-ds-gold" />}
                <span>{tr(lang, 'Save Draft', 'محفوظ کریں')}</span>
              </button>
              <button
                type="button"
                disabled={strictMode && !isApprovedVerified && !step3Ready}
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-amber-400 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>{tr(lang, 'Continue to Vehicle Book', 'گاڑی کی بک پر جائیں')}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Vehicle Registration Book / Smart Card (Front & Back Both Sides) */}
      {step === 4 && (
        <div className={`rounded-2xl border p-6 space-y-6 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <CarFront className="w-5 h-5 text-ds-gold" />
              {tr(lang, '4. Vehicle Registration Book Front & Back (AI Auto-Scan)', '4. گاڑی کی رجسٹریشن بک فرنٹ اور بیک (خودکار اسکین)')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Upload both sides of your registration book or smart card. AI extracts plate, model, owner, and token tax details automatically.',
                'رجسٹریشن بک یا اسمارٹ کارڈ کے فرنٹ اور بیک کی تصاویر اپ لوڈ کریں۔ نمبر پلیٹ، ماڈل، مالک اور ٹوکن ٹیکس خودکار بھر جائے گا۔'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'Registration Book Front', 'رجسٹریشن بک فرنٹ')}</div>
              {getDoc('vehicle_registration')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('vehicle_registration')?.file_data_url} alt="Vehicle Book Front" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Front Uploaded', 'فرنٹ اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'vehicle_registration', docLabel: tr(lang, 'Registration Book Front', 'رجسٹریشن بک فرنٹ') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'vehicle_registration' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('vehicle_registration', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery / PDF', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('vehicle_registration', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-xl border space-y-3 ${subSurface}`}>
              <div className={`text-xs font-bold ${labelTone}`}>{tr(lang, 'Registration Book Back / Tax Token', 'رجسٹریشن بک بیک / ٹوکن ٹیکس')}</div>
              {getDoc('vehicle_registration_back')?.file_data_url ? (
                <div className="relative h-32 rounded-lg overflow-hidden border border-zinc-200 bg-white">
                  <img src={getDoc('vehicle_registration_back')?.file_data_url} alt="Vehicle Book Back" className="w-full h-full object-cover" />
                </div>
              ) : (
                <div className="h-32 rounded-lg border-2 border-dashed border-zinc-300 flex items-center justify-center text-zinc-400 text-xs">
                  {tr(lang, 'No Back Uploaded', 'بیک اپ لوڈ نہیں')}
                </div>
              )}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setScannerDoc({ docType: 'vehicle_registration_back', docLabel: tr(lang, 'Registration Book Back', 'رجسٹریشن بک بیک') })}
                  className="pr-no-recolor w-full py-2 px-3 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-zinc-900"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Smart Camera Scan & Auto-Fill', 'کیمرہ اسکین اور آٹو پُر')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-ds-obsidian text-white text-xs font-bold cursor-pointer border border-zinc-700 hover:bg-zinc-800">
                    {uploadingType === 'vehicle_registration_back' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-ds-gold" /> : <Camera className="w-3.5 h-3.5 text-ds-gold-bright" />}
                    <span>{tr(lang, 'Camera', 'کیمرہ')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('vehicle_registration_back', f);
                      }}
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-800 text-xs font-bold cursor-pointer border border-zinc-300 hover:bg-zinc-50">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{tr(lang, 'Gallery / PDF', 'گیلری')}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleDocumentUpload('vehicle_registration_back', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border space-y-3 border-ds-gold/50 bg-ds-surface-gold">
            <div className="text-xs font-bold flex items-center gap-1.5 text-ds-gold-dark">
              <Sparkles className="w-4 h-4 text-ds-gold" />
              {tr(lang, 'Auto-Scanned Vehicle Book Form:', 'رجسٹریشن بک فارم (خودکار بھرا گیا):')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Vehicle Plate Number', 'نمبر پلیٹ')}</label>
                <input
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  placeholder="LEA-4512"
                  className={`w-full px-3 py-2 rounded-lg border font-mono uppercase text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Vehicle Make & Model', 'گاڑی کا ماڈل')}</label>
                <input
                  value={vehicleName}
                  onChange={(e) => setVehicleName(e.target.value)}
                  placeholder="Suzuki Alto / Mehran / Corolla"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Fuel Type', 'ایندھن کی قسم')}</label>
                <select
                  value={fuelType}
                  onChange={(e) => setFuelType(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                >
                  <option value="Petrol">Petrol</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="CNG">CNG</option>
                  <option value="Diesel">Diesel</option>
                  <option value="Electric">Electric</option>
                </select>
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Registered Owner Name', 'مالک کا نام')}</label>
                <input
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Owner Name"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Token / Tax Status', 'ٹوکن ٹیکس اسٹیٹس')}</label>
                <input
                  value={taxPaidStatus}
                  onChange={(e) => setTaxPaidStatus(e.target.value)}
                  placeholder="Paid / Active"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Tax Paid Upto Date', 'ٹیکس کی میعاد')}</label>
                <input
                  type="date"
                  value={taxDueDate}
                  onChange={(e) => setTaxDueDate(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputSurface}`}
                />
              </div>
            </div>
            {(isMehranVehicle || isAltoVehicle) && (
              <div className="rounded-lg border border-amber-400 bg-amber-100/70 px-3 py-2 text-ds-micro font-bold text-amber-900">
                {isMehranVehicle
                  ? tr(
                      lang,
                      'Automatic Category Rule: Suzuki Mehran is locked to Economy class only.',
                      'خودکار قانون: سوزوکی مہران صرف اکانومی کیٹیگری میں رجسٹر ہو سکتی ہے۔'
                    )
                  : tr(
                      lang,
                      'Automatic Category Rule: Suzuki Alto is capped at Comfort max (cannot join Comfort Plus, Sedan, SUV, or Luxury).',
                      'خودکار قانون: سوزوکی آلٹو زیادہ سے زیادہ کمفرٹ کیٹیگری میں رجسٹر ہو سکتی ہے (کمفرٹ پلس یا سیڈان میں نہیں)۔'
                    )}
              </div>
            )}
          </div>

          {(docRejections.vehicle_registration || docRejections.vehicle_registration_back) && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{docRejections.vehicle_registration || docRejections.vehicle_registration_back}</span>
            </div>
          )}

          {strictMode && !isApprovedVerified && !step4Ready && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-ds-micro font-bold text-amber-900 flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {tr(
                  lang,
                  'Required to continue: Verified Registration Front & Back, Plate Number, and Vehicle Model.',
                  'آگے بڑھنے کے لیے رجسٹریشن بک فرنٹ و بیک، نمبر پلیٹ اور گاڑی کا ماڈل لازمی ہے۔'
                )}
              </span>
              {((getDoc('vehicle_registration')?.file_data_url && !isDocReady('vehicle_registration')) ||
                (getDoc('vehicle_registration_back')?.file_data_url && !isDocReady('vehicle_registration_back'))) && (
                <button
                  type="button"
                  onClick={async () => {
                    const rf = getDoc('vehicle_registration');
                    const rb = getDoc('vehicle_registration_back');
                    if (rf?.file_data_url && !isDocReady('vehicle_registration')) {
                      await persistDocumentPayload('vehicle_registration', rf.file_data_url, rf.file_name || 'reg_front.jpg');
                    }
                    if (rb?.file_data_url && !isDocReady('vehicle_registration_back')) {
                      await persistDocumentPayload('vehicle_registration_back', rb.file_data_url, rb.file_name || 'reg_back.jpg');
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-ds-2xs font-bold"
                >
                  {tr(lang, 'Verify Uploaded Book', 'اپ لوڈ شدہ بک چیک کریں')}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-zinc-200/60">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{tr(lang, 'Back', 'پچھلا')}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-bold hover:border-ds-gold"
              >
                {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-ds-gold" />}
                <span>{tr(lang, 'Save Draft', 'محفوظ کریں')}</span>
              </button>
              <button
                type="button"
                disabled={strictMode && !isApprovedVerified && !step4Ready}
                onClick={() => setStep(5)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-amber-400 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>{tr(lang, 'Continue to Vehicle Photos', 'گاڑی کی تصاویر پر جائیں')}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 5: Vehicle Exterior Photos */}
      {step === 5 && (
        <div className={`rounded-2xl border p-6 space-y-6 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <CarFront className="w-5 h-5 text-ds-gold" />
              {tr(lang, '5. Vehicle Exterior Photo (with Number Plate)', '5. گاڑی کی بیرونی تصویر (نمبر پلیٹ سمیت)')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Upload a clear exterior photo of your vehicle showing the front or rear number plate clearly.',
                'گاڑی کی ایسی واضح تصویر اپ لوڈ کریں جس میں نمبر پلیٹ صاف دکھائی دے رہی ہو۔'
              )}
            </p>
          </div>

          <div className={`flex flex-col items-center justify-center p-6 border-2 border-dashed rounded-2xl space-y-4 ${subSurface}`}>
            {getDoc('vehicle_photo')?.file_data_url ? (
              <div className="flex flex-col items-center gap-2 w-full">
                <div className={`relative w-full max-w-sm h-40 rounded-xl overflow-hidden border-2 bg-white shadow-sm ${isDocReady('vehicle_photo') ? 'border-emerald-500' : 'border-amber-500'}`}>
                  <img src={getDoc('vehicle_photo')?.file_data_url} alt="Vehicle Photo" className="w-full h-full object-cover" />
                </div>
                {isDocReady('vehicle_photo') ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-ds-2xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {tr(lang, 'Vehicle Photo AI Verified ✓', 'گاڑی کی تصویر تصدیق شدہ ✓')}
                  </span>
                ) : strictMode && !isApprovedVerified ? (
                  <button
                    type="button"
                    disabled={uploadingType === 'vehicle_photo'}
                    onClick={() => {
                      const d = getDoc('vehicle_photo');
                      if (d?.file_data_url) void persistDocumentPayload('vehicle_photo', d.file_data_url, d.file_name || 'vehicle.jpg');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-ds-2xs font-bold hover:bg-amber-600"
                  >
                    {uploadingType === 'vehicle_photo' ? <Loader2 className="w-3 h-3 animate-spin" /> : <ScanLine className="w-3 h-3" />}
                    <span>{tr(lang, 'Verify Existing Vehicle Photo', 'موجودہ تصویر AI سے چیک کریں')}</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="w-20 h-20 rounded-xl bg-zinc-200 flex items-center justify-center text-zinc-400">
                <CarFront className="w-8 h-8" />
              </div>
            )}

            {docRejections.vehicle_photo && (
              <div className="w-full max-w-md rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{docRejections.vehicle_photo}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 justify-center">
              <button
                type="button"
                onClick={() =>
                  setScannerDoc({
                    docType: 'vehicle_photo',
                    docLabel: tr(lang, 'Vehicle Exterior & Number Plate', 'گاڑی کی بیرونی تصویر اور نمبر پلیٹ'),
                  })
                }
                className="pr-no-recolor inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-extrabold hover:bg-zinc-900 shadow-md border border-ds-gold/70"
              >
                <ScanLine className="w-4 h-4" />
                <span>{tr(lang, 'Smart Vehicle Camera Scan', 'اسمارٹ گاڑی کیمرہ اسکین')}</span>
              </button>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-ds-obsidian text-white text-xs font-bold hover:bg-zinc-800 cursor-pointer shadow-md border border-zinc-700">
                {uploadingType === 'vehicle_photo' ? <Loader2 className="w-4 h-4 animate-spin text-ds-gold" /> : <Camera className="w-4 h-4 text-ds-gold-bright" />}
                <span>{tr(lang, 'Take Vehicle Photo', 'گاڑی کی تصویر لیں')}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleDocumentUpload('vehicle_photo', f);
                  }}
                />
              </label>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-50 cursor-pointer shadow-xs border border-zinc-300">
                <Upload className="w-4 h-4 text-zinc-500" />
                <span>{tr(lang, 'Gallery Photo', 'گیلری سے تصویر')}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleDocumentUpload('vehicle_photo', f);
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-4 border-t border-zinc-200/60">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{tr(lang, 'Back', 'پچھلا')}</span>
            </button>
            <button
              type="button"
              disabled={strictMode && !isApprovedVerified && !step5Ready}
              onClick={() => setStep(6)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-amber-400 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>{tr(lang, 'Continue to Review & Submit', 'جائزہ اور حتمی سبمٹ پر جائیں')}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 6: Basic Information, Readiness Checklist & Final Submit */}
      {step === 6 && (
        <form onSubmit={handleFinalSubmit} className={`rounded-2xl border p-6 space-y-6 shadow-sm ${cardSurface}`}>
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-ds-gold" />
              {tr(lang, '6. Basic Information & Final Submission', '6. بنیادی معلومات اور حتمی سبمشن')}
            </h3>
            <p className={`text-xs ${mutedTone} ${urBodyClass}`}>
              {tr(
                lang,
                'Confirm your saved contact numbers, vehicle category, and send your complete application directly to Super Admin.',
                'اپنا محفوظ شدہ رابطہ نمبر، گاڑی کی کیٹگری اور دستاویزات چیک کر کے براہِ راست سپر ایڈمن کو منظوری کے لیے بھیجیں۔'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Full Name (Manual)', 'پورا نام')}</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Muhammad Ali"
                className={`w-full px-3 py-2.5 rounded-xl border ${inputSurface}`}
              />
            </div>
            <div>
              <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Mobile Number (11 digits)', 'موبائل نمبر (11 ہندسے)')}</label>
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03001234567"
                className={`w-full px-3 py-2.5 rounded-xl border font-mono ${inputSurface}`}
              />
              {phone && phoneDigits.length < 10 && (
                <p className="text-ds-micro text-amber-600 font-semibold mt-1 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {tr(lang, 'Enter full 11-digit mobile number (e.g. 03001234567)', 'مکمل 11 ہندسوں کا نمبر درج کریں (مثال: 03001234567)')}
                </p>
              )}
            </div>
            <div>
              <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Reference Mobile Number', 'حوالہ / ایمرجنسی موبائل نمبر')}</label>
              <input
                required
                type="tel"
                value={referencePhone}
                onChange={(e) => setReferencePhone(e.target.value)}
                placeholder="03141512921"
                className={`w-full px-3 py-2.5 rounded-xl border font-mono ${inputSurface}`}
              />
              {referencePhone && refDigits.length < 10 && (
                <p className="text-ds-micro text-amber-600 font-semibold mt-1 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {tr(lang, 'Enter complete 11-digit reference number', 'مکمل 11 ہندسوں کا حوالہ نمبر درج کریں')}
                </p>
              )}
            </div>
            <div>
              <label className={`block font-semibold mb-1 ${labelTone}`}>{tr(lang, 'Operating City', 'آپریٹنگ سٹی')}</label>
              <select
                value={operatingCity}
                onChange={(e) => setOperatingCity(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border ${inputSurface}`}
              >
                <option value="Islamabad">Islamabad</option>
                <option value="Rawalpindi">Rawalpindi</option>
                <option value="Lahore">Lahore</option>
                <option value="Karachi">Karachi</option>
              </select>
            </div>
          </div>

          {/* Read-Only Auto-Detected Vehicle Category Badge (Manual Picker Removed for Anti-Fraud) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className={`text-xs font-bold flex items-center gap-1.5 ${labelTone}`}>
                <Lock className="w-3.5 h-3.5 text-ds-gold" />
                {tr(lang, 'Auto-Detected Category (Locked)', 'خودکار شناخت شدہ کیٹیگری (لاک)')}
              </label>
              <button
                type="button"
                disabled={aiScanning}
                onClick={() => void runAiCrossVerification()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 text-ds-micro font-bold hover:bg-zinc-800 disabled:opacity-60"
              >
                {aiScanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ScanLine className="w-3.5 h-3.5" />
                )}
                <span>
                  {aiScanning
                    ? tr(lang, 'Scanning Documents...', 'دستاویزات سکین ہو رہی ہیں...')
                    : tr(lang, 'Scan & Verify All Docs (AI)', 'تمام دستاویزات AI سے تصدیق کریں')}
                </span>
              </button>
            </div>

            {aiScanError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-ds-micro font-semibold text-rose-800">
                {aiScanError}
              </div>
            )}

            {aiVerification ? (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  aiVerification.status === 'AUTO_APPROVED'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {aiVerification.status === 'AUTO_APPROVED' ? (
                      <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold flex flex-wrap items-center gap-2">
                        <span>{aiVerification.assigned_category}</span>
                        <span className="px-2 py-0.5 rounded-full text-ds-2xs font-mono font-bold border bg-white/90 border-black/10">
                          {Math.round((aiVerification.confidence_score || 0) * 100)}% {tr(lang, 'Confidence', 'یقین')}
                        </span>
                      </div>
                      <div className="text-xs font-semibold opacity-90 truncate">
                        {[aiVerification.make, aiVerification.model, aiVerification.year]
                          .filter(Boolean)
                          .join(' ') || vehicleName || aiVerification.vehicle_type}
                        {aiVerification.engine_cc ? ` · ${aiVerification.engine_cc}cc` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-ds-2xs font-mono font-bold uppercase border ${
                      aiVerification.status === 'AUTO_APPROVED'
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-amber-600 text-white border-amber-700'
                    }`}
                  >
                    {aiVerification.status === 'AUTO_APPROVED'
                      ? tr(lang, 'AUTO APPROVED', 'خودکار منظور')
                      : tr(lang, 'MANUAL REVIEW', 'ایڈمن جانچ')}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-ds-micro">
                  <div className="rounded-lg bg-white/80 border border-black/5 px-2.5 py-1.5">
                    <div className="opacity-70">{tr(lang, 'Doc Plate', 'کاپی نمبر')}</div>
                    <div className="font-mono font-bold">{aiVerification.plate_number_doc || '—'}</div>
                  </div>
                  <div className="rounded-lg bg-white/80 border border-black/5 px-2.5 py-1.5">
                    <div className="opacity-70">{tr(lang, 'Photo Plate', 'تصویر نمبر')}</div>
                    <div className="font-mono font-bold">{aiVerification.plate_number_photo || '—'}</div>
                  </div>
                  <div className="rounded-lg bg-white/80 border border-black/5 px-2.5 py-1.5">
                    <div className="opacity-70">{tr(lang, 'Plate Match', 'نمبر میچ')}</div>
                    <div className={`font-bold ${aiVerification.plate_match ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {aiVerification.plate_match ? '✓ Matched' : '✗ Mismatch'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/80 border border-black/5 px-2.5 py-1.5">
                    <div className="opacity-70">{tr(lang, 'License', 'لائسنس')}</div>
                    <div className={`font-bold ${aiVerification.license_valid ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {aiVerification.license_valid ? '✓ Valid' : '✗ Check/Expired'}
                    </div>
                  </div>
                </div>

                {aiVerification.model_year_eligible === false && (
                  <div className="rounded-xl bg-red-600 text-white border border-red-700 px-3.5 py-2.5 flex items-start gap-2.5 shadow-sm">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold uppercase">
                        {tr(lang, 'Model Year Not Eligible (Blocked)', 'ماڈل سال کم ہے — رجسٹریشن بند ہے')}
                      </div>
                      <div className="text-ds-micro leading-snug opacity-95">
                        {aiVerification.model_year_error ||
                          tr(
                            lang,
                            `Only ${aiVerification.min_required_year || 2010} or newer models are accepted for ${aiVerification.vehicle_type}.`,
                            `${aiVerification.vehicle_type} کے لیے کم از کم ${aiVerification.min_required_year || 2010} یا اس سے نیا ماڈل لازمی ہے۔`
                          )}
                      </div>
                    </div>
                  </div>
                )}

                {Array.isArray(aiVerification.flags) && aiVerification.flags.length > 0 && (
                  <div className="rounded-xl bg-white/85 border border-amber-300 px-3 py-2 space-y-1">
                    <div className="text-ds-2xs font-extrabold uppercase text-amber-900">
                      {tr(lang, 'Verification Flags (Sent to Admin):', 'جانچ کے نوٹس (ایڈمن کو بھیجے گئے):')}
                    </div>
                    <ul className="list-disc list-inside text-ds-micro text-amber-900 space-y-0.5 font-mono">
                      {aiVerification.flags.map((flag, i) => (
                        <li key={i}>{flag}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="text-ds-2xs opacity-80 flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  {tr(
                    lang,
                    'This category is locked by AI based on Pakistan market rules and cannot be manually upgraded.',
                    'یہ کیٹیگری پاکستان کے معیار کے مطابق AI نے خود لاک کی ہے۔ اسے ہاتھ سے تبدیل یا بڑا نہیں کیا جا سکتا۔'
                  )}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-ds-gold/60 bg-ds-surface-gold p-4 flex items-start gap-3 text-xs text-ds-text">
                <Sparkles className="w-5 h-5 text-ds-gold shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">
                    {tr(lang, 'Pending Document Scan', 'دستاویزات سکین ہونا باقی ہیں')}
                  </div>
                  <p className="text-ds-micro text-zinc-700 leading-relaxed">
                    {tr(
                      lang,
                      'Manual category selection has been disabled to prevent mismatches. Upload your Registration Card, Vehicle Photo (with visible plate), CNIC, Driving License, and Selfie, then tap "Scan & Verify All Docs (AI)".',
                      'دو نمبری اور غلط کیٹیگری روکنے کے لیے ہاتھ سے سلیکشن بند کر دی گئی ہے۔ تمام دستاویزات اپ لوڈ کر کے "تمام دستاویزات AI سے تصدیق کریں" پر کلک کریں۔'
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className={`block text-xs font-semibold ${labelTone}`}>
              {tr(lang, 'Service Eligibility Preferences', 'سروس کی اقسام')}
            </label>
            <div className="flex flex-wrap gap-3 text-xs">
              {(['pick_and_drop', 'ride_sharing', 'fuel_sharing'] as const).map((id) => {
                const checked = services.includes(id);
                return (
                  <label
                    key={id}
                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer ${
                      checked ? 'border-ds-gold bg-[#FFF4CC] text-ds-text' : 'border-ds-border-warm bg-white text-ds-text'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setServices((prev) => (checked ? prev.filter((x) => x !== id) : [...prev, id]))
                      }
                      className="accent-[#D4A017]"
                    />
                    <span className="font-semibold">{trService(lang, id)}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Police Character Certificate (Mandatory when Admin toggles ON, Optional trust badge when OFF) */}
          <div
            className={`rounded-2xl border p-4 space-y-2.5 ${
              characterCertificateRequired
                ? charCertReady
                  ? 'border-emerald-300 bg-emerald-50/70'
                  : 'border-indigo-300 bg-indigo-50/75'
                : 'border-zinc-200 bg-zinc-50/70'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className={`w-4 h-4 shrink-0 ${charCertReady ? 'text-emerald-700' : 'text-indigo-700'}`} />
                <span className="font-bold text-xs text-ds-text">
                  {tr(lang, 'Police Character Certificate', 'پولیس کریکٹر سرٹیفیکیٹ')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-ds-2xs font-bold uppercase ${
                    characterCertificateRequired
                      ? 'bg-indigo-700 text-white'
                      : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {characterCertificateRequired
                    ? tr(lang, 'Required by Admin', 'ایڈمن کی طرف سے لازمی')
                    : tr(lang, 'Optional · Trust Badge', 'اختیاری · حفاظتی بیج')}
                </span>
              </div>
              {charCertUploaded && (
                <span className="text-ds-micro font-bold text-emerald-700">
                  {charCertReady
                    ? tr(lang, '✓ Verified', '✓ تصدیق شدہ')
                    : tr(lang, 'Uploaded (Pending Check)', 'اپ لوڈ ہو گیا (تصدیق باقی)')}
                </span>
              )}
            </div>
            <p className="text-ds-micro text-zinc-600 leading-relaxed">
              {characterCertificateRequired
                ? tr(
                    lang,
                    'Admin requires a valid Police Khidmat Markaz Character Certificate before your registration can be submitted or activated.',
                    'ایڈمن نے پولیس کریکٹر سرٹیفیکیٹ لازمی قرار دیا ہے۔ رجسٹریشن جمع کروانے اور آن لائن ہونے کے لیے اسے صاف اسکین کریں۔'
                  )
                : tr(
                    lang,
                    'Optional right now — upload your Police Khidmat Markaz Character Certificate anytime for higher passenger trust.',
                    'فی الحال اختیاری ہے — اگر آپ کے پاس پولیس کریکٹر سرٹیفیکیٹ موجود ہو تو مسافر کے اعتماد کے لیے اپ لوڈ کر سکتے ہیں۔'
                  )}
            </p>
            {docRejections.character_certificate && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-ds-micro font-semibold text-rose-800">
                {docRejections.character_certificate}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadingType === 'character_certificate'}
                onClick={() =>
                  setScannerDoc({
                    docType: 'character_certificate',
                    docLabel: tr(lang, 'Police Character Certificate', 'پولیس کریکٹر سرٹیفیکیٹ'),
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 text-xs font-bold hover:bg-zinc-800 disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {charCertUploaded
                    ? tr(lang, 'Retake / Scan Certificate', 'دوبارہ کیمرے سے اسکین کریں')
                    : tr(lang, 'Smart Scan Certificate', 'کیمرے سے سرٹیفیکیٹ اسکین کریں')}
                </span>
              </button>
              {charCertUploaded && !charCertReady && (
                <button
                  type="button"
                  disabled={uploadingType === 'character_certificate'}
                  onClick={() => {
                    const existing = getDoc('character_certificate');
                    if (existing?.file_data_url) {
                      void persistDocumentPayload(
                        'character_certificate',
                        existing.file_data_url,
                        existing.file_name || 'character_certificate.jpg'
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-400 bg-emerald-50 text-emerald-900 text-xs font-bold hover:bg-emerald-100 disabled:opacity-60"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Verify Existing Photo', 'موجودہ تصویر تصدیق کریں')}</span>
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-300 bg-white text-ds-text text-xs font-semibold hover:border-ds-gold cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-ds-gold" />
                <span>{tr(lang, 'Choose File', 'فائل منتخب کریں')}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleDocumentUpload('character_certificate', file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Interactive Readiness Summary (tap any item to jump to that step) */}
          <div className={`p-4 rounded-xl border space-y-2.5 ${subSurface}`}>
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold ${labelTone}`}>
                {tr(lang, 'Application Readiness Summary', 'درخواست کی تیاری کا جائزہ')}
              </span>
              <span className="text-ds-micro font-mono font-bold text-ds-gold-dark">
                {completedChecksCount}/{readinessItems.length} {tr(lang, 'Ready', 'مکمل')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {readinessItems.map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setStep(item.step)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-ds-micro font-semibold transition-colors ${
                    item.done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-ds-gold/50 bg-ds-surface-gold text-ds-gold-dark hover:bg-[#FFF0BD]'
                  }`}
                >
                  <span className="shrink-0">{item.done ? '✓' : '•'}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-zinc-200/60">
            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-zinc-300 text-xs font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{tr(lang, 'Back', 'پچھلا')}</span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl border border-zinc-300 text-xs font-bold hover:border-ds-gold"
              >
                {savingDraft ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-ds-gold" />}
                <span>{tr(lang, 'Save Changes', 'محفوظ کریں')}</span>
              </button>
              <button
                type="submit"
                disabled={
                  saving ||
                  (characterCertificateRequired && !charCertReady) ||
                  (strictMode && !isApprovedVerified && !(step1Ready && step2Ready && step3Ready && step4Ready && step5Ready))
                }
                className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{tr(lang, 'Submit Registration for Admin Approval', 'ایڈمن منظوری کے لیے رجسٹریشن جمع کروائیں')}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {scannerDoc && (
        <DocumentCameraScannerModal
          open={Boolean(scannerDoc)}
          docType={scannerDoc.docType}
          docLabel={scannerDoc.docLabel}
          lang={lang}
          strictMode={strictMode && !isApprovedVerified}
          onClose={() => setScannerDoc(null)}
          onComplete={async ({ fileName, fileDataUrl, ocrData }) => {
            await persistDocumentPayload(scannerDoc.docType, fileDataUrl, fileName, ocrData);
          }}
        />
      )}
    </div>
  );
};
