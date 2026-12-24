import React, { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { DEFAULT_PUBLIC_CONFIG } from '../config/defaultConfig';
import {
  formatFirebaseAuthError,
  normalizePakistanPhoneE164,
  useFirebase,
} from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type { Language, PartnerProfile, PublicConfig, User } from '../types';
import {
  apiRequest,
  isBackendOfflineError,
  resolveStorageUid,
  setRoleToken,
  setStoredRoleUser,
} from '../utils/api';
import { isValidMobileDigits } from '../utils/phonePrivacy';
import { OnboardingAuthShell } from './OnboardingAuthShell';

interface UnifiedLandingAuthProps {
  config?: PublicConfig;
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

const PENDING_GOOGLE_ROLE_KEY = 'pr_landing_google_role';

export const UnifiedLandingAuth: React.FC<UnifiedLandingAuthProps> = ({
  config,
  lang,
  onChangeLang,
  onNavigate,
}) => {
  const { uiControls, authLayout } = useTheme();
  const effectiveControls = config?.uiControls || uiControls;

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
    redirectAuthUser,
    redirectError,
    clearRedirectState,
  } = useFirebase();

  const [role, setRole] = useState<'passenger' | 'partner'>('passenger');
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [phoneStep, setPhoneStep] = useState<'enter_phone' | 'enter_otp'>('enter_phone');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [phoneConfirmation, setPhoneConfirmation] = useState<ConfirmationResult | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [city, setCity] = useState('Islamabad');
  const [operatingArea, setOperatingArea] = useState('');
  const [vehicleCategoryId, setVehicleCategoryId] = useState('fleet-comfort-plus');
  const [emailVerificationPending, setEmailVerificationPending] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const buildPartnerDefaultProfile = (uid: string): PartnerProfile => {
    const selectedFleet =
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId) ||
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1 && f.id === 'fleet-comfort-plus') ||
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1) ||
      DEFAULT_PUBLIC_CONFIG.fleet[2];
    return {
      user_id: uid,
      verification_status: 'incomplete',
      cnic_number: '',
      cnic_expiry: '',
      licence_number: '',
      licence_expiry: '',
      vehicle_category_id: selectedFleet.id,
      vehicle_name: '',
      vehicle_number: '',
      seating_capacity: selectedFleet.seating_capacity || 4,
      fuel_type: 'Petrol',
      operating_city: city,
      service_eligibility: ['pick_and_drop'],
      is_online: 0,
      current_lat: null,
      current_lng: null,
      last_location_at: null,
      admin_notes: '',
    };
  };

  const completePassengerSession = async (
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
      onNavigate('/passenger');
    } catch (err) {
      if (!isBackendOfflineError(err)) throw err;
      const firebaseSessionToken = `pr_fb_${idToken.slice(0, 32)}`;
      const localUser: User = {
        id: fbUser.uid,
        firebase_uid: fbUser.uid,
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
      };
      setRoleToken('passenger', firebaseSessionToken, fbUser.uid);
      setStoredRoleUser('passenger', localUser, fbUser.uid);
      onNavigate('/passenger');
    }
  };

  const completePartnerSession = async (
    idToken: string,
    fbUser: { uid: string; displayName: string | null; email: string | null; phoneNumber: string | null },
    fallbackName?: string,
    phoneOverrides?: { phone?: string; whatsapp?: string; fullName?: string }
  ) => {
    const selectedFleet =
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId) ||
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1 && f.id === 'fleet-comfort-plus') ||
      DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1) ||
      DEFAULT_PUBLIC_CONFIG.fleet[2];
    try {
      const res = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
        '/api/auth/google/firebase',
        {
          method: 'POST',
          body: {
            idToken,
            role: 'partner',
            city,
            vehicleCategoryId: selectedFleet.id,
            seatingCapacity: selectedFleet.seating_capacity,
            ...(phoneOverrides?.phone ? { phone: phoneOverrides.phone } : {}),
            ...(phoneOverrides?.whatsapp ? { whatsapp: phoneOverrides.whatsapp } : {}),
            ...(phoneOverrides?.fullName ? { fullName: phoneOverrides.fullName } : {}),
          },
        }
      );
      const enrichedUser: User = { ...res.user, firebase_uid: fbUser.uid };
      setRoleToken('partner', res.token, fbUser.uid);
      setStoredRoleUser('partner', enrichedUser, fbUser.uid);
      try {
        localStorage.removeItem('pr_profile_partner');
        localStorage.setItem(`pr_profile_partner_${fbUser.uid}`, JSON.stringify(res.partnerProfile));
      } catch {
        // ignore storage errors
      }
      onNavigate('/partner');
    } catch (err) {
      if (!isBackendOfflineError(err)) throw err;
      const firebaseToken = `pr_fb_${idToken.slice(0, 32)}`;
      const localUser: User = {
        id: fbUser.uid,
        firebase_uid: fbUser.uid,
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
      const profile = buildPartnerDefaultProfile(fbUser.uid);
      setRoleToken('partner', firebaseToken, fbUser.uid);
      setStoredRoleUser('partner', localUser, fbUser.uid);
      try {
        localStorage.removeItem('pr_profile_partner');
        localStorage.setItem(`pr_profile_partner_${fbUser.uid}`, JSON.stringify(profile));
      } catch {
        // ignore storage errors
      }
      onNavigate('/partner');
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
    const savedRole = (() => {
      try {
        return sessionStorage.getItem(PENDING_GOOGLE_ROLE_KEY) === 'partner' ? 'partner' : role;
      } catch {
        return role;
      }
    })();
    setLoading(true);
    redirectAuthUser
      .getIdToken()
      .then((tk) => {
        if (!active) return undefined;
        return savedRole === 'partner'
          ? completePartnerSession(tk, redirectAuthUser)
          : completePassengerSession(tk, redirectAuthUser);
      })
      .catch((err) => {
        if (active) setError(formatFirebaseAuthError(err, 'Google'));
      })
      .finally(() => {
        try {
          sessionStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
        } catch {
          // ignore
        }
        clearRedirectState();
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectAuthUser]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      try {
        sessionStorage.setItem(PENDING_GOOGLE_ROLE_KEY, role);
      } catch {
        // ignore
      }
      const { idToken, user: fbUser } = await signInWithGooglePopup(role, city, lang);
      if (role === 'partner') {
        await completePartnerSession(idToken, fbUser);
      } else {
        await completePassengerSession(idToken, fbUser);
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Google'));
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!isValidMobileDigits(otpPhone)) {
      setError(tr(lang, 'Please enter a valid mobile number (e.g. 03125007782).', 'درست موبائل نمبر درج کریں۔'));
      return;
    }
    const requirePhoneWhatsapp = Boolean(effectiveControls.authRequirePhoneAndWhatsapp);
    if (requirePhoneWhatsapp && !isValidMobileDigits(whatsapp || otpPhone)) {
      setError(tr(lang, 'Please enter a valid WhatsApp number (e.g. 03125007782).', 'درست واٹس ایپ نمبر درج کریں۔'));
      return;
    }
    if (requirePhoneWhatsapp && !whatsapp.trim()) {
      setWhatsapp(otpPhone.trim());
    }
    setLoading(true);
    try {
      const confirmation = await sendFirebasePhoneOtp(otpPhone.trim(), 'pr-landing-recaptcha');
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
    try {
      const effectiveWa = whatsapp.trim() || otpPhone.trim();
      const { idToken, user: fbUser } = await confirmFirebasePhoneOtp(
        phoneConfirmation,
        code,
        role,
        city,
        lang
      );
      const overrides = {
        phone: otpPhone.trim() || fbUser.phoneNumber || '',
        whatsapp: effectiveWa || fbUser.phoneNumber || '',
        fullName: fullName.trim() || undefined,
      };
      if (role === 'partner') {
        await completePartnerSession(idToken, fbUser, fullName, overrides);
      } else {
        await completePassengerSession(idToken, fbUser, fullName, overrides);
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Phone OTP'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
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
            `پاس ورڈ ری سیٹ لنک ${cleanEmail} پر بھیج دیا گیا ہے۔`
          )
        );
      } catch (err: any) {
        try {
          const fallback = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: { phone: phone || cleanEmail, role },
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
    if (mode === 'register' && effectiveControls.authRequirePhoneAndWhatsapp) {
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
    try {
      if (role === 'passenger') {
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
              await completePassengerSession(res.idToken, res.user, fullName);
            } else {
              setEmailVerificationPending(true);
              setInfo(
                tr(
                  lang,
                  `Verification link sent to ${cleanEmail}. Open it then tap "I've Verified — Continue".`,
                  `تصدیقی لنک ${cleanEmail} پر بھیجا گیا ہے۔`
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
              const storageUid = expressRes.user.id;
              setRoleToken('passenger', expressRes.token, storageUid);
              setStoredRoleUser('passenger', expressRes.user, storageUid);
              onNavigate('/passenger');
              return;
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
                // ignore when Express-only user
              }
            }
            const enrichedUser: User = {
              ...expressRes.user,
              ...(syncedFbUid ? { firebase_uid: syncedFbUid } : {}),
            };
            const storageUid = syncedFbUid || enrichedUser.id;
            setRoleToken('passenger', expressRes.token, storageUid);
            setStoredRoleUser('passenger', enrichedUser, storageUid);
            onNavigate('/passenger');
            return;
          } catch (apiErr: any) {
            if (!isBackendOfflineError(apiErr) && apiErr?.status !== 401) throw apiErr;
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
                  `Please verify your email (${cleanEmail}) using the link sent to your inbox.`,
                  `براہ کرم ${cleanEmail} کی تصدیق لنک کے ذریعے مکمل کریں۔`
                )
              );
              return;
            }
            await completePassengerSession(fbRes.idToken, fbRes.user);
          }
        }
      } else {
        const selectedFleet =
          DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.id === vehicleCategoryId) ||
          DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1 && f.id === 'fleet-comfort-plus') ||
          DEFAULT_PUBLIC_CONFIG.fleet.find((f) => f.is_active === 1) ||
          DEFAULT_PUBLIC_CONFIG.fleet[2];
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
                // Express-only partner credential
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
            onNavigate('/partner');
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
                  `Verification email sent to ${cleanEmail}. Please verify before continuing.`,
                  `براہ کرم ${cleanEmail} کی تصدیق لنک کے ذریعے مکمل کریں۔`
                )
              );
              return;
            }
            await completePartnerSession(fbRes.idToken, fbRes.user);
          }
        } else {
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
                  vehicleCategoryId: selectedFleet.id,
                  seatingCapacity: selectedFleet.seating_capacity,
                },
              }
            );
            const storageUid = res.user.id;
            setRoleToken('partner', res.token, storageUid);
            setStoredRoleUser('partner', res.user, storageUid);
            try {
              localStorage.removeItem('pr_profile_partner');
              localStorage.setItem(`pr_profile_partner_${storageUid}`, JSON.stringify(res.partnerProfile));
            } catch {
              // ignore
            }
            onNavigate('/partner');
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
                  vehicleCategoryId: selectedFleet.id,
                  seatingCapacity: selectedFleet.seating_capacity,
                },
              }).catch(() => {});
              if (fbRes.emailVerified) {
                await completePartnerSession(fbRes.idToken, fbRes.user, fullName);
              } else {
                setEmailVerificationPending(true);
                setInfo(
                  tr(
                    lang,
                    `Verification email sent to ${cleanEmail}. Open your inbox and verify before continuing.`,
                    `تصدیقی لنک ${cleanEmail} پر بھیجا گیا ہے۔`
                  )
                );
              }
            } catch (fbErr) {
              throw apiRegErr?.message ? apiRegErr : fbErr;
            }
          }
        }
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Email'));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    setError(null);
    setLoading(true);
    try {
      const reloaded = await reloadFirebaseUser(role, city, lang);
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
            'آپ کی ای میل ابھی تک تصدیق نہیں ہوئی۔ ان باکس یا Spam چیک کریں۔'
          )
        );
        return;
      }
      if (role === 'partner') {
        await completePartnerSession(reloaded.idToken, reloaded.user, fullName);
      } else {
        await completePassengerSession(reloaded.idToken, reloaded.user, fullName);
      }
    } catch (err: any) {
      setError(formatFirebaseAuthError(err, 'Email Verification'));
    } finally {
      setLoading(false);
    }
  };

  const handleSkipEmailVerification = () => {
    const localUid = firebaseUser?.uid || `${role === 'partner' ? 'PRT' : 'USR'}_FB_${Date.now()}`;
    const localUser: User = {
      id: localUid,
      role,
      full_name:
        fullName.trim() || firebaseUser?.displayName || email.split('@')[0] || (role === 'partner' ? 'Pro Partner' : 'Passenger'),
      phone: phone.trim() || '',
      whatsapp: whatsapp.trim() || phone.trim() || '',
      email: email.trim() || firebaseUser?.email || `${localUid}@prorider.pk`,
      city,
      ...(role === 'partner' ? { operating_area: operatingArea || 'City Center' } : {}),
      phone_verified: 1,
      notify_push: 1,
      notify_sms: 1,
      status: 'active',
      created_at: new Date().toISOString(),
      ...(firebaseUser ? { firebase_uid: firebaseUser.uid } : {}),
    };
    const token = `pr_bypass_${Date.now()}`;
    setRoleToken(role, token, localUid);
    setStoredRoleUser(role, localUser, localUid);
    if (role === 'partner') {
      try {
        localStorage.setItem(`pr_profile_partner_${localUid}`, JSON.stringify(buildPartnerDefaultProfile(localUid)));
      } catch {
        // ignore
      }
      onNavigate('/partner');
    } else {
      onNavigate('/passenger');
    }
  };

  return (
    <OnboardingAuthShell
      variant={
        authLayout === 'pro-obsidian' || authLayout === 'editorial-cream'
          ? authLayout
          : 'onboarding-carousel'
      }
      role={role}
      lang={lang}
      onChangeLang={onChangeLang}
      onBackWelcome={() => onNavigate(role === 'partner' ? '/partner' : '/passenger')}
      loading={loading}
      error={error}
      info={info}
      onClearMessages={() => {
        setError(null);
        setInfo(null);
      }}
      onSwitchRole={(nextRole) => {
        setRole(nextRole);
        setError(null);
        setInfo(null);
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
      operatingArea={operatingArea}
      onChangeOperatingArea={setOperatingArea}
      vehicleCategoryId={vehicleCategoryId}
      onChangeVehicleCategoryId={setVehicleCategoryId}
      onSubmitEmail={handleSubmitEmail}
      emailVerificationPending={emailVerificationPending}
      onCancelEmailVerification={() => {
        setEmailVerificationPending(false);
        setError(null);
      }}
      onCheckEmailVerified={handleCheckEmailVerified}
      onSkipEmailVerification={handleSkipEmailVerification}
      onResendEmailVerification={async () => {
        try {
          await resendFirebaseEmailVerification();
          setInfo(tr(lang, 'Verification email resent! Please check your inbox.', 'تصدیقی ای میل دوبارہ بھیج دی گئی ہے۔'));
        } catch (err: any) {
          setError(formatFirebaseAuthError(err, 'Verification Email'));
        }
      }}
      showGoogleButton={effectiveControls.authShowGoogle !== false}
      showEmailButton={effectiveControls.authShowEmail !== false}
      showPhoneOtp={effectiveControls.authShowPhoneOtp !== false}
      requirePhoneAndWhatsapp={Boolean(effectiveControls.authRequirePhoneAndWhatsapp)}
    />
  );
};
