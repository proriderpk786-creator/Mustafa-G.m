import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  RecaptchaVerifier,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type ConfirmationResult,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  auth,
  db,
  facebookProvider,
  googleProvider,
  handleFirestoreError,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaOrOfflineError,
  markFirestoreOffline,
  OperationType,
  testFirestoreConnection,
} from '../firebase';
import type {
  Booking,
  DriverRoute,
  DriverRouteSeat,
  DriverRouteStop,
  Language,
  MonthlyAttendanceDay,
  PartnerDocument,
  SeatGender,
  SponsoredAd,
  UiControlsConfig,
} from '../types';
import { isPassengerRideRetentionExpired, isRidePurged, parseBookingCreatedMs } from '../utils/bookingExpiry';
import {
  decodeShiftNote,
  encodeShiftNote,
  resolveActiveAttendanceDayNumber,
  type AttendanceShift,
} from '../utils/qrAttendance';

export interface SavedPlaceItem {
  id: string;
  uid: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
  category: 'home' | 'work' | 'university' | 'favorite';
  placeId?: string;
}

export interface GroundedPlace {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface CloudAiThread {
  id: string;
  title: string;
  persona: 'passenger' | 'partner' | 'general';
  mode: 'fast' | 'general' | 'deep';
  lastMessagePreview?: string;
}

export interface CloudAiMessage {
  id: string;
  threadId: string;
  sender: 'user' | 'assistant';
  text: string;
  mode: 'fast' | 'general' | 'deep' | 'maps' | 'search' | 'voice';
  sources?: GroundedSource[];
  places?: GroundedPlace[];
}

export interface PartnerApplicationDocCloud {
  uid: string;
  docType: PartnerDocument['doc_type'];
  fileName: string;
  fileDataUrl: string;
  status: 'pending' | 'approved' | 'rejected';
  expiryDate?: string;
  reviewNotes?: string;
  isPublic?: boolean;
  uploadedAt?: any;
  updatedAt?: any;
}

export interface PartnerApplicationCloud {
  uid: string;
  fullName: string;
  email?: string;
  phone?: string;
  referencePhone?: string;
  cnicNumber?: string;
  cnicExpiry?: string;
  licenceNumber?: string;
  licenceExpiry?: string;
  vehicleCategoryId?: string;
  vehicleName?: string;
  vehicleNumber?: string;
  seatingCapacity?: number;
  fuelType?: string;
  operatingCity: string;
  serviceEligibility?: string[];
  verificationStatus: 'incomplete' | 'documents_pending' | 'under_review' | 'approved' | 'rejected' | 'suspended';
  adminNotes?: string;
  docsCount?: number;
  instantEnabled?: boolean;
  submittedAt?: any;
  createdAt?: any;
  updatedAt?: any;
  documents?: PartnerApplicationDocCloud[];
}

export interface RideApplicationCloud {
  id: string;
  rideId: string;
  passengerId: string;
  partnerId: string;
  partnerName: string;
  partnerPhone?: string;
  partnerWhatsapp?: string;
  partnerEmail?: string;
  partnerCity?: string;
  partnerVehicleName?: string;
  partnerVehicleNumber?: string;
  partnerSeatingCapacity?: number;
  proposedFarePkr: number;
  walletBalanceSnapshotPkr?: number;
  note?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface AvailableRideCloud {
  id: string;
  passengerId: string;
  passengerName: string;
  passengerPhone?: string | null;
  partnerId?: string | null;
  partnerName?: string | null;
  partnerPhone?: string | null;
  partnerVehicleName?: string | null;
  partnerVehicleNumber?: string | null;
  partnerSelfieUrl?: string | null;
  partnerLat?: number | null;
  partnerLng?: number | null;
  bookingMode: 'go_now' | 'schedule';
  serviceType: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  distanceKm: number;
  durationMin: number;
  vehicleCategoryId: string;
  vehicleCategoryName: string;
  seatsRequested: number;
  pickupDate?: string;
  pickupTime?: string;
  expectedDropoffDate?: string;
  expectedDropoffTime?: string;
  returnJourney?: number;
  packageId?: string | null;
  scheduleDays?: string[];
  notes?: string;
  proposedFarePkr: number;
  agreedFarePkr?: number;
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  passengerRating?: number | null;
  ratingComment?: string | null;
  status: Booking['status'];
  createdAt: any;
  updatedAt?: any;
  applications?: RideApplicationCloud[];
  myApplication?: RideApplicationCloud | null;
}

export interface InstantOfferCloud {
  id: string;
  rideId: string;
  passengerId: string;
  partnerId: string;
  partnerName: string;
  partnerPhone?: string;
  partnerVehicleName?: string;
  partnerVehicleNumber?: string;
  senderRole: 'partner' | 'passenger';
  amountPkr: number;
  proposedBasePkr?: number;
  message?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt?: any;
  updatedAt?: any;
}

export interface WalletBalanceCloud {
  uid: string;
  role: 'passenger' | 'partner';
  balancePkr: number;
  totalCreditedPkr: number;
  lastTxRef?: string;
  lastAdminNote?: string;
  updatedBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface WalletTopupRequestCloud {
  id: string;
  uid: string;
  role: 'passenger' | 'partner';
  userName: string;
  userPhone?: string;
  userEmail?: string;
  amountPkr: number;
  method: 'jazzcash' | 'easypaisa' | 'bank_transfer';
  tidRef: string;
  note?: string;
  proofDataUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface OnlinePartnerCloud {
  uid: string;
  displayName: string;
  vehicleName?: string;
  vehicleCategoryId?: string;
  city?: string;
  lat: number;
  lng: number;
  isOnline: boolean;
  instantEnabled: boolean;
  isBusy: boolean;
  updatedAt?: any;
}

export interface PublicLayoutConfigCloud {
  id: 'public_layout';
  themeId: string;
  homeLayout: string;
  authLayout: string;
  forceGlobal: boolean;
  clientUpdatedAtMs: number;
  uiControls: UiControlsConfig;
  updatedBy?: string;
  updatedAt?: any;
}

const LS_CACHED_DRIVER_ROUTES = 'pr_cached_driver_routes_v1';
const LS_CACHED_ONLINE_PARTNERS = 'pr_cached_online_partners_v1';
const LS_CACHED_SPONSORED_ADS = 'pr_cached_sponsored_ads_v1';

function readJsonArrayCache<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArrayCache(key: string, items: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function mapFirestoreAdDoc(docId: string, data: Record<string, any>): SponsoredAd {
  return {
    id: String(data.id || docId),
    company_name: String(data.companyName || ''),
    headline: String(data.headline || ''),
    description: String(data.description || ''),
    image_url: String(data.imageUrl || ''),
    cta_label: String(data.ctaLabel || 'View Offer'),
    cta_type:
      data.ctaType === 'phone' || data.ctaType === 'url' ? data.ctaType : 'whatsapp',
    cta_value: String(data.ctaValue || ''),
    target_city: String(data.targetCity || 'All Pakistan'),
    display_placement:
      data.displayPlacement === 'landing' || data.displayPlacement === 'both'
        ? data.displayPlacement
        : 'slider',
    accent_tone:
      data.accentTone === 'emerald' || data.accentTone === 'blue' || data.accentTone === 'obsidian'
        ? data.accentTone
        : 'gold',
    target_audience:
      data.targetAudience === 'partner' || data.targetAudience === 'both'
        ? data.targetAudience
        : 'passenger',
    card_shape:
      data.cardShape === 'box' || data.cardShape === 'tall'
        ? data.cardShape
        : 'standard',
    duration_days: Number(data.durationDays) || 30,
    expires_at: String(data.expiresAt || ''),
    is_active: data.isActive === false ? 0 : 1,
    sort_order: Number(data.sortOrder) || 0,
    views_count: Number(data.viewsCount) || 0,
    clicks_count: Number(data.clicksCount) || 0,
    created_by: typeof data.createdBy === 'string' ? data.createdBy : undefined,
    created_at: toIsoTimestamp(data.createdAt),
    updated_at: toIsoTimestamp(data.updatedAt),
  };
}

function toIsoTimestamp(val: any): string {
  if (typeof val === 'string' && val) return val;
  if (typeof val?.toDate === 'function') return val.toDate().toISOString();
  return new Date().toISOString();
}

export function mapRideApplicationCloud(app: RideApplicationCloud): NonNullable<Booking['my_application']> {
  return {
    id: app.id || app.partnerId,
    booking_id: app.rideId,
    partner_id: app.partnerId,
    status: app.status || 'pending',
    note: app.note || '',
    proposed_fare_pkr: Number(app.proposedFarePkr) || 0,
    wallet_balance_snapshot_pkr: Number(app.walletBalanceSnapshotPkr) || 0,
    wallet_balance_pkr: Number(app.walletBalanceSnapshotPkr) || 0,
    created_at: toIsoTimestamp(app.createdAt),
    reviewed_at: app.reviewedAt ? toIsoTimestamp(app.reviewedAt) : null,
    partner_name: app.partnerName,
    partner_phone: app.partnerPhone,
    partner_whatsapp: app.partnerWhatsapp,
    partner_email: app.partnerEmail,
    partner_city: app.partnerCity,
    partner_operating_city: app.partnerCity,
    partner_vehicle_name: app.partnerVehicleName,
    partner_vehicle_number: app.partnerVehicleNumber,
    partner_seating_capacity: app.partnerSeatingCapacity,
  };
}

export function mapAvailableRideToBooking(cr: AvailableRideCloud): Booking {
  const createdIso = toIsoTimestamp(cr.createdAt);
  const fare = Number(cr.agreedFarePkr ?? cr.proposedFarePkr ?? 500) || 500;
  const paymentStatus: Booking['payment_status'] =
    cr.paymentStatus === 'PAID' || cr.paymentStatus === 'PARTIALLY_PAID' ? cr.paymentStatus : 'UNPAID';
  const mappedApps = Array.isArray(cr.applications) ? cr.applications.map(mapRideApplicationCloud) : undefined;
  const pendingAppsCount = mappedApps ? mappedApps.filter((a) => a.status === 'pending').length : undefined;
  return {
    id: cr.id,
    invoice_number: `INV-PR-${String(cr.id || '').slice(-6)}`,
    passenger_id: cr.passengerId || 'cloud-passenger',
    passenger_name: cr.passengerName || 'Passenger',
    passenger_phone: cr.passengerPhone || undefined,
    partner_id: cr.partnerId || null,
    partner_name: cr.partnerName || undefined,
    partner_phone: cr.partnerPhone || undefined,
    partner_vehicle_name: cr.partnerVehicleName || undefined,
    partner_vehicle_number: cr.partnerVehicleNumber || undefined,
    partner_selfie_url: cr.partnerSelfieUrl || undefined,
    partner_lat:
      typeof cr.partnerLat === 'number' &&
      Number.isFinite(cr.partnerLat) &&
      typeof cr.partnerLng === 'number' &&
      Number.isFinite(cr.partnerLng) &&
      (Math.abs(cr.partnerLat) >= 0.001 || Math.abs(cr.partnerLng) >= 0.001)
        ? cr.partnerLat
        : undefined,
    partner_lng:
      typeof cr.partnerLat === 'number' &&
      Number.isFinite(cr.partnerLat) &&
      typeof cr.partnerLng === 'number' &&
      Number.isFinite(cr.partnerLng) &&
      (Math.abs(cr.partnerLat) >= 0.001 || Math.abs(cr.partnerLng) >= 0.001)
        ? cr.partnerLng
        : undefined,
    booking_mode:
      cr.bookingMode === 'schedule' ||
      (cr as any).booking_mode === 'schedule' ||
      Boolean(cr.packageId) ||
      (cr.bookingMode !== 'go_now' &&
        (cr as any).booking_mode !== 'go_now' &&
        Array.isArray(cr.scheduleDays) &&
        cr.scheduleDays.length > 0)
        ? 'schedule'
        : 'go_now',
    service_type: cr.serviceType || 'pick_and_drop',
    status: cr.status || 'searching',
    pickup_address: cr.pickupAddress || 'Pickup Point',
    pickup_lat: Number(cr.pickupLat) || 33.6649,
    pickup_lng: Number(cr.pickupLng) || 73.087,
    dropoff_address: cr.dropoffAddress || 'Drop-off Point',
    dropoff_lat: Number(cr.dropoffLat) || 33.7025,
    dropoff_lng: Number(cr.dropoffLng) || 72.9785,
    distance_km: Number(cr.distanceKm) || 10,
    duration_min: Number(cr.durationMin) || 15,
    vehicle_category_id: cr.vehicleCategoryId || 'fleet-economy',
    vehicle_category_name: cr.vehicleCategoryName || 'Economy',
    seats_requested: Number(cr.seatsRequested) || 1,
    pickup_date: cr.pickupDate || createdIso.slice(0, 10),
    pickup_time: cr.pickupTime || (cr.bookingMode === 'schedule' ? '9:00 AM' : 'Immediate'),
    expected_dropoff_date: cr.expectedDropoffDate || cr.pickupDate || createdIso.slice(0, 10),
    expected_dropoff_time: cr.bookingMode === 'go_now' && !cr.packageId ? '' : (cr.expectedDropoffTime || ''),
    actual_dropoff_time: null,
    return_journey: cr.bookingMode === 'go_now' && !cr.packageId ? 0 : (cr.returnJourney ? 1 : 0),
    package_id: cr.packageId ?? null,
    schedule_days:
      cr.bookingMode === 'go_now' && !cr.packageId
        ? []
        : Array.isArray(cr.scheduleDays)
        ? cr.scheduleDays
        : [],
    notes: cr.notes || '',
    proposed_fare_pkr: Number(cr.proposedFarePkr) || fare,
    agreed_fare_pkr: fare,
    total_bill_pkr: fare,
    amount_paid_pkr: paymentStatus === 'PAID' ? fare : 0,
    ...(() => {
      const pct = Number(
        (cr as any).commissionPct ?? (cr.bookingMode === 'schedule' ? 10 : 0)
      );
      const safePct = Number.isFinite(pct) && pct >= 0 ? pct : 0;
      const commPkr = Math.round((fare * safePct) / 100);
      return {
        commission_pkr: commPkr,
        commission_pct: safePct,
        driver_payout_pkr: Math.max(0, fare - commPkr),
      };
    })(),
    base_fare_pkr: 0,
    rate_per_km_pkr: 55,
    payment_status: paymentStatus,
    my_rating: typeof cr.passengerRating === 'number' ? cr.passengerRating : null,
    applications: mappedApps,
    total_applicants_count: pendingAppsCount,
    my_application: cr.myApplication ? mapRideApplicationCloud(cr.myApplication) : undefined,
    created_at: createdIso,
  };
}

export function normalizePakistanPhoneE164(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]+/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('92')) return `+${cleaned}`;
  if (cleaned.startsWith('03')) return `+92${cleaned.slice(1)}`;
  if (cleaned.startsWith('3') && cleaned.length === 10) return `+92${cleaned}`;
  return `+92${cleaned.replace(/^0+/, '')}`;
}

export function formatFirebaseAuthError(err: unknown, providerName = 'Auth'): string {
  const code = String((err as any)?.code || '');
  const rawMessage = String((err as any)?.message || err || '');
  if (code || rawMessage) {
    console.warn(`[PRO RIDER AI] Auth (${providerName}):`, code || rawMessage);
  }

  if (code === 'auth/unauthorized-domain' || code === 'auth/app-not-authorized') {
    return 'SMS OTP is temporarily unavailable on this connection. Please sign in with Google or Email to continue. (موبائل او ٹی پی اس وقت دستیاب نہیں، براہِ کرم Google یا ای میل سے لاگ اِن کریں)';
  }
  if (code === 'auth/invalid-app-credential' || code === 'auth/missing-app-credential') {
    return 'App security verification could not complete for SMS OTP. Refresh the page or sign in with Google / Email. (موبائل او ٹی پی سیکیورٹی تصدیق مکمل نہیں ہو سکی، صفحہ ریفریش کریں یا Google استعمال کریں)';
  }
  if (code === 'auth/operation-not-allowed') {
    const rawLower = rawMessage.toLowerCase();
    if (rawLower.includes('region') || rawLower.includes('sms unable to be sent')) {
      return 'SMS OTP is temporarily unavailable in your region right now. Please sign in with Google or Email instead. (موبائل او ٹی پی عارضی طور پر دستیاب نہیں، براہِ کرم Google یا Email سے لاگ اِن کریں)';
    }
    return 'Mobile OTP sign-in is temporarily unavailable right now. Please sign in with Google or Email instead. (موبائل او ٹی پی لاگ اِن اس وقت بند ہے، براہِ کرم Google یا ای میل سے لاگ اِن کریں)';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using Google or Email sign-in. Please sign in with Google or Email instead. (یہ ای میل پہلے سے Google یا ای میل سے رجسٹرڈ ہے)';
  }
  if (code === 'auth/popup-blocked') {
    return 'Browser blocked the sign-in popup window. Please allow popups or try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return `${providerName} sign-in window was closed before completing login.`;
  }
  if (code === 'auth/billing-not-enabled') {
    return 'SMS OTP service is temporarily unavailable. Please sign in with Google or Email to continue. (SMS OTP سروس عارضی طور پر دستیاب نہیں، براہِ کرم Google یا ای میل سے لاگ اِن کریں)';
  }
  if (code === 'auth/captcha-check-failed') {
    return 'Security verification could not complete. Please refresh the page and try again. (سیکیورٹی تصدیق مکمل نہیں ہو سکی، صفحہ ریفریش کر کے دوبارہ کوشش کریں)';
  }
  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
    return 'Please enter a valid Pakistan mobile number (e.g. 03125007782 or +923125007782). (درست پاکستانی موبائل نمبر درج کریں)';
  }
  if (code === 'auth/invalid-verification-code') {
    return 'Incorrect 6-digit SMS verification code. Please check and try again. (غلط 6 ہندسوں کا SMS کوڈ)';
  }
  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return 'Verification code expired. Please request a new SMS OTP code. (کوڈ کی مدت ختم ہو گئی، نیا کوڈ منگوائیں)';
  }
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') {
    return 'Too many SMS OTP attempts right now. Please wait a few minutes and try again. (زیادہ کوششوں کی وجہ سے کچھ دیر انتظار کریں)';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This email address is already registered. Please switch to Sign In instead.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. Please check your credentials or use Forgot Password.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while signing in. Please check your internet connection. (انٹرنیٹ کنکشن چیک کریں)';
  }
  const lower = rawMessage.toLowerCase();
  if (
    !rawMessage ||
    /firebase|firestore|firebaseapp|identitytoolkit|googleapis|railway|vercel|aistudio|github|google\s*cloud|auth\//i.test(
      lower
    )
  ) {
    return `${providerName} sign-in could not be completed. Please try Google or Email sign-in, or check your internet connection. (لاگ اِن مکمل نہیں ہو سکا، براہِ کرم دوبارہ کوشش کریں)`;
  }
  return rawMessage;
}

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  firestoreOnline: boolean;
  redirectAuthUser: FirebaseUser | null;
  redirectError: string | null;
  clearRedirectState: () => void;
  savedPlaces: SavedPlaceItem[];
  aiThreads: CloudAiThread[];
  signInWithGooglePopup: (role: 'passenger' | 'partner', city?: string, lang?: Language) => Promise<{ idToken: string; user: FirebaseUser }>;
  signInWithFacebookPopup: (role: 'passenger' | 'partner', city?: string, lang?: Language) => Promise<{ idToken: string; user: FirebaseUser }>;
  registerWithFirebaseEmail: (input: {
    fullName: string;
    email: string;
    password: string;
    role: 'passenger' | 'partner';
    city?: string;
    lang?: Language;
  }) => Promise<{ idToken: string; user: FirebaseUser; emailVerified: boolean }>;
  signInWithFirebaseEmail: (input: {
    email: string;
    password: string;
    role: 'passenger' | 'partner';
    city?: string;
    lang?: Language;
  }) => Promise<{ idToken: string; user: FirebaseUser; emailVerified: boolean }>;
  resendFirebaseEmailVerification: () => Promise<void>;
  reloadFirebaseUser: (role: 'passenger' | 'partner', city?: string, lang?: Language) => Promise<{ idToken: string; user: FirebaseUser; emailVerified: boolean } | null>;
  sendFirebasePasswordReset: (email: string) => Promise<void>;
  sendFirebasePhoneOtp: (rawPhone: string, recaptchaContainerId: string) => Promise<ConfirmationResult>;
  confirmFirebasePhoneOtp: (
    confirmation: ConfirmationResult,
    otpCode: string,
    role: 'passenger' | 'partner',
    city?: string,
    lang?: Language
  ) => Promise<{ idToken: string; user: FirebaseUser }>;
  ensureFirebaseCloudSession: (role?: 'passenger' | 'partner', city?: string, lang?: Language) => Promise<FirebaseUser | null>;
  signOutFirebase: () => Promise<void>;
  savePlace: (place: Omit<SavedPlaceItem, 'id' | 'uid'>) => Promise<void>;
  removeSavedPlace: (placeId: string) => Promise<void>;
  createAiThread: (persona: 'passenger' | 'partner' | 'general', mode: 'fast' | 'general' | 'deep', firstTitle: string) => Promise<string | null>;
  saveAiMessage: (threadId: string, msg: Omit<CloudAiMessage, 'id' | 'threadId'>) => Promise<void>;
  fetchThreadMessages: (threadId: string) => Promise<CloudAiMessage[]>;
  syncBookingSummary: (input: {
    bookingCode: string;
    bookingMode: 'go_now' | 'schedule';
    serviceType: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
    pickupAddress: string;
    dropoffAddress: string;
    distanceKm: number;
    farePkr: number;
    status: string;
  }) => Promise<void>;
  syncPartnerApplication: (input: {
    fullName: string;
    email?: string;
    phone?: string;
    referencePhone?: string;
    cnicNumber?: string;
    cnicExpiry?: string;
    licenceNumber?: string;
    licenceExpiry?: string;
    vehicleCategoryId?: string;
    vehicleName?: string;
    vehicleNumber?: string;
    seatingCapacity?: number;
    fuelType?: string;
    operatingCity: string;
    serviceEligibility?: string[];
    docsCount?: number;
    instantEnabled?: boolean;
    isSubmit?: boolean;
  }) => Promise<boolean>;
  syncPartnerDocument: (input: {
    docType: PartnerApplicationDocCloud['docType'];
    fileName: string;
    fileDataUrl: string;
    expiryDate?: string;
    isPublic?: boolean;
    fallbackName?: string;
    fallbackCity?: string;
    fallbackPhone?: string;
  }) => Promise<boolean>;
  fetchMyPartnerApplication: () => Promise<{
    application: PartnerApplicationCloud | null;
    documents: PartnerApplicationDocCloud[];
  }>;
  fetchAllPartnerApplicationsForAdmin: () => Promise<PartnerApplicationCloud[]>;
  fetchPartnerDocumentsForAdmin: (partnerId: string) => Promise<PartnerApplicationDocCloud[]>;
  reviewPartnerApplicationInFirestore: (
    partnerId: string,
    verificationStatus: PartnerApplicationCloud['verificationStatus'],
    adminNotes?: string,
    fallbackEmail?: string
  ) => Promise<boolean>;
  myPartnerAppCloud: PartnerApplicationCloud | null;
  partnerCloudReady: boolean;
  myPartnerDocsCloud: PartnerApplicationDocCloud[];
  myWalletCloud: WalletBalanceCloud | null;
  myTopupRequestsCloud: WalletTopupRequestCloud[];
  submitWalletTopupRequestInFirestore: (input: {
    role: 'passenger' | 'partner';
    userName: string;
    userPhone?: string;
    amountPkr: number;
    method: 'jazzcash' | 'easypaisa' | 'bank_transfer';
    tidRef: string;
    note?: string;
    proofDataUrl?: string;
    requestId?: string;
  }) => Promise<string | null>;
  fetchAllWalletTopupsForAdmin: () => Promise<WalletTopupRequestCloud[]>;
  fetchAllWalletsForAdmin: () => Promise<WalletBalanceCloud[]>;
  reviewWalletTopupRequestInFirestore: (
    requestId: string,
    action: 'approved' | 'rejected',
    adminNote?: string
  ) => Promise<boolean>;
  creditUserWalletInFirestore: (input: {
    targetUid: string;
    role: 'passenger' | 'partner';
    amountPkr: number;
    txRef?: string;
    adminNote?: string;
    fallbackEmail?: string;
  }) => Promise<boolean>;
  sendWalletReceiptNoteInFirestore: (input: {
    targetUid: string;
    role: 'passenger' | 'partner';
    txRef: string;
    adminNote: string;
    fallbackEmail?: string;
  }) => Promise<boolean>;
  signInAdminWithGooglePopup: () => Promise<{ idToken: string; user: FirebaseUser }>;
  availableRides: AvailableRideCloud[];
  myPartnerTrips: AvailableRideCloud[];
  myPassengerRides: AvailableRideCloud[];
  adminAvailableRides: AvailableRideCloud[];
  ridesSyncReady: boolean;
  publishAvailableRide: (booking: any) => Promise<{ ok: boolean; reason?: 'unauthenticated' | 'unverified_email' | 'firestore_error'; errorMessage?: string }>;
  subscribeAvailableRides: (callback: (rides: AvailableRideCloud[]) => void) => () => void;
  acceptAvailableRideInFirestore: (
    rideId: string,
    partnerInfo: {
      partnerName?: string;
      partnerPhone?: string;
      partnerVehicleName?: string;
      partnerVehicleNumber?: string;
      partnerSelfieUrl?: string;
      agreedFarePkr?: number;
    }
  ) => Promise<boolean>;
  applyToMonthlyRideInFirestore: (
    rideId: string,
    partnerInfo: {
      partnerName?: string;
      partnerPhone?: string;
      partnerWhatsapp?: string;
      partnerEmail?: string;
      partnerCity?: string;
      partnerVehicleName?: string;
      partnerVehicleNumber?: string;
      partnerSeatingCapacity?: number;
      proposedFarePkr?: number;
      walletBalanceSnapshotPkr?: number;
      note?: string;
      allowUpdate?: boolean;
    }
  ) => Promise<{ ok: boolean; alreadyApplied?: boolean; reason?: string }>;
  submitInstantOfferInFirestore: (
    rideId: string,
    offerInfo: {
      partnerName?: string;
      partnerPhone?: string;
      partnerVehicleName?: string;
      partnerVehicleNumber?: string;
      amountPkr: number;
      proposedBasePkr?: number;
      message?: string;
    }
  ) => Promise<{ ok: boolean; reason?: string }>;
  subscribeInstantOffersForRide: (
    rideId: string,
    callback: (offers: InstantOfferCloud[]) => void
  ) => () => void;
  acceptInstantOfferInFirestore: (
    rideId: string,
    offer: {
      partnerId: string;
      partnerName?: string;
      partnerPhone?: string;
      partnerVehicleName?: string;
      partnerVehicleNumber?: string;
      partnerSelfieUrl?: string;
      amountPkr: number;
    }
  ) => Promise<boolean>;
  rejectInstantOfferInFirestore: (rideId: string, partnerId: string) => Promise<boolean>;
  updateAvailableRideStatusInFirestore: (rideId: string, status: Booking['status']) => Promise<boolean>;
  updateAvailableRidePaymentInFirestore: (
    rideId: string,
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID'
  ) => Promise<boolean>;
  submitAvailableRideRatingInFirestore: (rideId: string, rating: number, comment?: string) => Promise<boolean>;
  cancelAvailableRideInFirestore: (rideId: string) => Promise<boolean>;
  deleteAvailableRideInFirestore: (rideId: string) => Promise<boolean>;
  adminClearAllRidesInFirestore: () => Promise<number>;
  boostAvailableRideFareInFirestore: (rideId: string, nextFarePkr: number) => Promise<boolean>;
  fetchAllAvailableRidesForAdmin: () => Promise<AvailableRideCloud[]>;
  adminUpdateRideInFirestore: (
    rideId: string,
    updates: {
      status?: Booking['status'];
      paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
      partnerId?: string | null;
      partnerName?: string | null;
      partnerPhone?: string | null;
      partnerVehicleName?: string | null;
      partnerVehicleNumber?: string | null;
      agreedFarePkr?: number;
    }
  ) => Promise<boolean>;
  adminApproveMonthlyPartnerInFirestore: (
    rideId: string,
    application: {
      id: string;
      partner_id: string;
      partner_name?: string;
      partner_phone?: string;
      partner_vehicle_name?: string;
      partner_vehicle_number?: string;
      proposed_fare_pkr?: number | null;
    },
    agreedFarePkr?: number
  ) => Promise<boolean>;
  adminRejectMonthlyApplicationInFirestore: (rideId: string, applicationId: string) => Promise<boolean>;
  subscribeRideAttendance: (
    rideId: string,
    role: 'passenger' | 'partner' | 'admin',
    onChange: (days: MonthlyAttendanceDay[]) => void
  ) => () => void;
  toggleRideAttendanceDay: (
    booking: Booking,
    dayNumber: number,
    actorRole: 'passenger' | 'partner' | 'admin',
    targetField?: 'driverCompleted' | 'passengerConfirmed' | 'adminVerified'
  ) => Promise<MonthlyAttendanceDay[]>;
  recordQrShiftAttendanceDay: (
    booking: Booking,
    actorRole: 'passenger' | 'partner',
    shift: AttendanceShift,
    explicitDayNumber?: number
  ) => Promise<{ days: MonthlyAttendanceDay[]; dayNumber: number; shift: AttendanceShift }>;
  onlinePartners: OnlinePartnerCloud[];
  allPartnerLocationsCloud: OnlinePartnerCloud[];
  onlinePartnersMap: Record<string, OnlinePartnerCloud>;
  updateOnlinePartnerLocationInFirestore: (input: {
    displayName: string;
    vehicleName?: string;
    vehicleCategoryId?: string;
    city?: string;
    lat: number;
    lng: number;
    isOnline: boolean;
    instantEnabled: boolean;
    isBusy: boolean;
  }) => Promise<boolean>;
  clearOnlinePartnerInFirestore: () => Promise<void>;
  driverRoutes: DriverRoute[];
  myPartnerRoutes: DriverRoute[];
  driverRoutesSyncReady: boolean;
  syncDriverRouteToFirestore: (route: DriverRoute) => Promise<boolean>;
  toggleDriverRouteSeatInFirestore: (routeId: string, seats: DriverRouteSeat[]) => Promise<boolean>;
  toggleDriverRouteActiveInFirestore: (routeId: string, isActive: boolean) => Promise<boolean>;
  deleteDriverRouteFromFirestore: (routeId: string) => Promise<boolean>;
  bookDriverRouteSeatsInFirestore: (input: {
    routeId: string;
    seatNumbers: number[];
    passengerGender: SeatGender;
    passengerName: string;
    passengerPhone?: string;
    serviceType?: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
    pickupAddress?: string;
    dropoffAddress?: string;
    matchedPickupStop?: string;
    matchedDropoffStop?: string;
    pickupEta?: string;
    dropoffEta?: string;
    totalFarePkr: number;
    companyPaidPkr: number;
    driverRemainingPkr: number;
    paymentPlan: 'company_10pct' | 'full_wallet';
    paymentMethod?: 'wallet' | 'jazzcash' | 'easypaisa' | 'bank_transfer';
    tidRef?: string;
    seatBookingId?: string;
  }) => Promise<{ ok: boolean; reason?: string }>;
  savePublicLayoutConfigToFirestore: (input: {
    themeId: string;
    homeLayout: string;
    authLayout: string;
    forceGlobal: boolean;
    clientUpdatedAtMs: number;
    uiControls: UiControlsConfig;
  }) => Promise<boolean>;
  fetchPublicLayoutConfigFromFirestore: () => Promise<PublicLayoutConfigCloud | null>;
  saveAdminAiTogglesToFirestore: (toggles: {
    masterEnabled: boolean;
    collectRides: boolean;
    collectFinance: boolean;
    collectPartners: boolean;
    collectPassengers: boolean;
    collectFleetZones: boolean;
    collectSupportSafety: boolean;
    verbalMemoryEnabled: boolean;
    autoSpeakResponses: boolean;
  }) => Promise<boolean>;
  fetchAdminAiTogglesFromFirestore: () => Promise<Record<string, boolean> | null>;
  saveAdminAiRecordToFirestore: (record: {
    id: string;
    kind: 'snapshot' | 'memory' | 'briefing';
    category: string;
    title: string;
    summary: string;
    spokenSummary?: string;
    payloadJson?: string;
    storageLocation: string;
    targetTab: string;
    createdBy?: string;
  }) => Promise<boolean>;
  fetchAdminAiRecordsFromFirestore: () => Promise<Array<any>>;
  deleteAdminAiRecordFromFirestore: (recordId: string) => Promise<boolean>;
  sponsoredAdsCloud: SponsoredAd[];
  sponsoredAdsSyncReady: boolean;
  fetchAllSponsoredAdsForAdmin: () => Promise<SponsoredAd[]>;
  saveSponsoredAdToFirestore: (ad: SponsoredAd) => Promise<boolean>;
  deleteSponsoredAdFromFirestore: (adId: string) => Promise<boolean>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `id_${Date.now()}`;
}

const getAttendanceStorageKey = (rideId: string) => `pr_monthly_attendance_${sanitizeId(rideId)}`;

function readLocalRideAttendance(rideId: string): MonthlyAttendanceDay[] {
  try {
    const raw = localStorage.getItem(getAttendanceStorageKey(rideId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => Number(a.dayNumber) - Number(b.dayNumber))
      : [];
  } catch {
    return [];
  }
}

function writeLocalRideAttendance(rideId: string, days: MonthlyAttendanceDay[]) {
  try {
    const sorted = [...days].sort((a, b) => Number(a.dayNumber) - Number(b.dayNumber));
    localStorage.setItem(getAttendanceStorageKey(rideId), JSON.stringify(sorted));
    window.dispatchEvent(new CustomEvent('pr:attendance-updated', { detail: { rideId } }));
  } catch {
    // ignore storage errors
  }
}

async function shrinkDataUrlForFirestore(dataUrl: string, maxChars = 700_000): Promise<string> {
  if (!dataUrl || dataUrl.length <= maxChars) return dataUrl;
  if (!dataUrl.startsWith('data:image/')) {
    return dataUrl.slice(0, maxChars);
  }
  const attempts: Array<[number, number]> = [
    [960, 0.72],
    [760, 0.62],
    [600, 0.52],
  ];
  for (const [dim, quality] of attempts) {
    try {
      const next = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          const scale = Math.min(1, dim / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('Image resize failed'));
        img.src = dataUrl;
      });
      if (next.length <= maxChars) return next;
    } catch {
      break;
    }
  }
  return dataUrl.slice(0, maxChars);
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined'
      ? true
      : navigator.onLine !== false && !isFirestoreQuotaCooldownActive()
  );
  const [redirectAuthUser, setRedirectAuthUser] = useState<FirebaseUser | null>(null);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceItem[]>([]);
  const [aiThreads, setAiThreads] = useState<CloudAiThread[]>([]);
  const [availableRidesRaw, setAvailableRidesRaw] = useState<AvailableRideCloud[]>([]);
  const [myPartnerTrips, setMyPartnerTrips] = useState<AvailableRideCloud[]>([]);
  const [myPassengerRidesRaw, setMyPassengerRidesRaw] = useState<AvailableRideCloud[]>([]);
  const [adminAvailableRides, setAdminAvailableRides] = useState<AvailableRideCloud[]>([]);
  const [myRideAppsMap, setMyRideAppsMap] = useState<Record<string, RideApplicationCloud>>({});
  const [passengerRideAppsMap, setPassengerRideAppsMap] = useState<Record<string, RideApplicationCloud[]>>({});
  const [myPartnerAppCloud, setMyPartnerAppCloud] = useState<PartnerApplicationCloud | null>(null);
  const [partnerCloudReady, setPartnerCloudReady] = useState(false);
  const [myPartnerDocsCloud, setMyPartnerDocsCloud] = useState<PartnerApplicationDocCloud[]>([]);
  const [myWalletCloud, setMyWalletCloud] = useState<WalletBalanceCloud | null>(null);
  const [myTopupRequestsCloud, setMyTopupRequestsCloud] = useState<WalletTopupRequestCloud[]>([]);
  const [onlinePartners, setOnlinePartners] = useState<OnlinePartnerCloud[]>(() =>
    readJsonArrayCache<OnlinePartnerCloud>(LS_CACHED_ONLINE_PARTNERS)
  );
  const [allPartnerLocationsCloud, setAllPartnerLocationsCloud] = useState<OnlinePartnerCloud[]>(() =>
    readJsonArrayCache<OnlinePartnerCloud>(LS_CACHED_ONLINE_PARTNERS)
  );
  const [driverRoutes, setDriverRoutes] = useState<DriverRoute[]>(() =>
    readJsonArrayCache<DriverRoute>(LS_CACHED_DRIVER_ROUTES)
  );
  const [driverRoutesSyncReady, setDriverRoutesSyncReady] = useState(() =>
    readJsonArrayCache<DriverRoute>(LS_CACHED_DRIVER_ROUTES).length > 0
  );
  const [sponsoredAdsCloud, setSponsoredAdsCloud] = useState<SponsoredAd[]>(() =>
    readJsonArrayCache<SponsoredAd>(LS_CACHED_SPONSORED_ADS)
  );
  const [sponsoredAdsSyncReady, setSponsoredAdsSyncReady] = useState(() =>
    readJsonArrayCache<SponsoredAd>(LS_CACHED_SPONSORED_ADS).length > 0
  );
  const [ridesSyncReady, setRidesSyncReady] = useState(false);
  const availableRidesRef = React.useRef<AvailableRideCloud[]>([]);
  const rideSubscribersRef = React.useRef<Set<(rides: AvailableRideCloud[]) => void>>(new Set());
  const publishingRideIdsRef = React.useRef<Set<string>>(new Set());
  const cleanedStaleRideIdsRef = React.useRef<Set<string>>(new Set());

  const onlinePartnersMap = React.useMemo(() => {
    const map: Record<string, OnlinePartnerCloud> = {};
    for (const op of onlinePartners) {
      if (op?.uid) map[op.uid] = op;
    }
    return map;
  }, [onlinePartners]);

  const isCloudRideValid = useCallback((r: AvailableRideCloud) => {
    const createdIso =
      typeof r.createdAt === 'string'
        ? r.createdAt
        : typeof r.createdAt?.toDate === 'function'
        ? r.createdAt.toDate().toISOString()
        : '';
    const effectiveMode: 'go_now' | 'schedule' =
      r.bookingMode === 'schedule' ||
      Boolean(r.packageId) ||
      (r.bookingMode !== 'go_now' && Array.isArray(r.scheduleDays) && r.scheduleDays.length > 0)
        ? 'schedule'
        : 'go_now';
    return !isRidePurged({
      booking_mode: effectiveMode,
      status: r.status,
      partner_id: r.partnerId || null,
      created_at: createdIso,
      package_id: r.packageId ?? null,
      schedule_days: effectiveMode === 'go_now' ? [] : (Array.isArray(r.scheduleDays) ? r.scheduleDays : []),
    });
  }, []);

  const isPassengerCloudRideValid = useCallback((r: AvailableRideCloud) => {
    const createdIso =
      typeof r.createdAt === 'string'
        ? r.createdAt
        : typeof r.createdAt?.toDate === 'function'
        ? r.createdAt.toDate().toISOString()
        : '';
    const effectiveMode: 'go_now' | 'schedule' =
      r.bookingMode === 'schedule' ||
      Boolean(r.packageId) ||
      (r.bookingMode !== 'go_now' && Array.isArray(r.scheduleDays) && r.scheduleDays.length > 0)
        ? 'schedule'
        : 'go_now';
    return !isPassengerRideRetentionExpired({
      booking_mode: effectiveMode,
      status: r.status,
      partner_id: r.partnerId || null,
      created_at: createdIso,
      package_id: r.packageId ?? null,
      schedule_days: effectiveMode === 'go_now' ? [] : (Array.isArray(r.scheduleDays) ? r.scheduleDays : []),
    });
  }, []);

  const availableRides = React.useMemo(
    () =>
      availableRidesRaw
        .filter(isCloudRideValid)
        .map((r) => (myRideAppsMap[r.id] ? { ...r, myApplication: myRideAppsMap[r.id] } : r)),
    [availableRidesRaw, myRideAppsMap, isCloudRideValid]
  );

  const myPassengerRides = React.useMemo(
    () =>
      myPassengerRidesRaw
        .filter(isPassengerCloudRideValid)
        .map((r) => (passengerRideAppsMap[r.id] ? { ...r, applications: passengerRideAppsMap[r.id] } : r)),
    [myPassengerRidesRaw, passengerRideAppsMap, isPassengerCloudRideValid]
  );

  const clearRedirectState = useCallback(() => {
    setRedirectAuthUser(null);
    setRedirectError(null);
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      testFirestoreConnection().then((ok) => {
        if (ok) {
          setFirestoreOnline(true);
        } else if (
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          isFirestoreQuotaCooldownActive()
        ) {
          setFirestoreOnline(false);
        }
      });
    } else {
      setFirestoreOnline(false);
    }
    let hadPendingRedirect = false;
    try {
      hadPendingRedirect = sessionStorage.getItem('pr_fb_redirect_pending') === '1';
      sessionStorage.removeItem('pr_fb_redirect_pending');
    } catch {
      // ignore storage errors
    }
    getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          setRedirectAuthUser(res.user);
        }
      })
      .catch((err) => {
        if (hadPendingRedirect) {
          setRedirectError(formatFirebaseAuthError(err, 'Social Login'));
        }
      });
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Single-document boot sync for global Admin layout/theme config (throttled every 5 min, avoids excessive read quota)
  useEffect(() => {
    if (!firestoreOnline) return;
    try {
      const checkedAt = Number(sessionStorage.getItem('pr_cloud_layout_checked_at') || '0');
      if (checkedAt > 0 && Date.now() - checkedAt < 5 * 60 * 1000) {
        return;
      }
      sessionStorage.setItem('pr_cloud_layout_checked_at', String(Date.now()));
    } catch {
      // ignore storage failure
    }
    let cancelled = false;
    const configRef = doc(db, 'app_config', 'public_layout');
    void getDoc(configRef)
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as PublicLayoutConfigCloud;
        const cloudTs = Number(data?.clientUpdatedAtMs || 0);
        if (!cloudTs) return;
        try {
          const lockUntil = Number(localStorage.getItem('pr_admin_config_lock_until') || '0');
          const cachedRaw = localStorage.getItem('pr_cached_public_config');
          const cached = cachedRaw ? JSON.parse(cachedRaw) : null;
          const localTs = Number(cached?.themeConfig?.updatedAt || 0);
          if (Date.now() < lockUntil && cloudTs <= localTs) {
            return;
          }
          if (cloudTs <= localTs) {
            return;
          }
          const nextThemeConfig = {
            themeId: data.themeId,
            homeLayout: data.homeLayout,
            authLayout: data.authLayout,
            forceGlobal: Boolean(data.forceGlobal),
            updatedAt: cloudTs,
          };
          const nextUiControls = {
            ...(cached?.uiControls || {}),
            ...(data.uiControls || {}),
          };
          if (cached && typeof cached === 'object') {
            localStorage.setItem(
              'pr_cached_public_config',
              JSON.stringify({
                ...cached,
                themeConfig: nextThemeConfig,
                uiControls: nextUiControls,
              })
            );
          }
          window.dispatchEvent(
            new CustomEvent('pr:apply-local-config', {
              detail: {
                themeConfig: nextThemeConfig,
                uiControls: nextUiControls,
              },
            })
          );
        } catch {
          // ignore storage/parse issues
        }
      })
      .catch((err) => {
        if (!cancelled && isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [firestoreOnline]);

  // Public real-time listener for active Sponsored Ads (safe even before sign-in; Admin rules enforce creation/editing)
  useEffect(() => {
    if (!authReady || !firestoreOnline) {
      setSponsoredAdsSyncReady(true);
      return;
    }
    const adsQuery = query(
      collection(db, 'sponsored_ads'),
      where('isActive', '==', true),
      limit(30)
    );
    const unsubAds = onSnapshot(
      adsQuery,
      (snap) => {
        const mapped = snap.docs
          .map((d) => mapFirestoreAdDoc(d.id, d.data() as Record<string, any>))
          .sort((a, b) => (a.sort_order - b.sort_order) || (b.created_at || '').localeCompare(a.created_at || ''));
        setSponsoredAdsCloud(mapped);
        setSponsoredAdsSyncReady(true);
        writeJsonArrayCache(
          LS_CACHED_SPONSORED_ADS,
          mapped.slice(0, 12).map((ad) => ({
            ...ad,
            image_url: ad.image_url.length > 60000 ? '' : ad.image_url,
          }))
        );
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
        setSponsoredAdsSyncReady(true);
      }
    );
    return () => unsubAds();
  }, [authReady, firestoreOnline]);

  const ensureUserProfile = useCallback(
    async (user: FirebaseUser, role: 'passenger' | 'partner', city = 'Islamabad', preferredLang: Language = 'en') => {
      if (!user) return;
      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(userRef);
        const safeName = (user.displayName || user.email?.split('@')[0] || 'PRO RIDER User').slice(0, 120);
        const safePhoto = (user.photoURL || '').slice(0, 500);
        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: safeName,
            ...(safePhoto ? { photoURL: safePhoto } : {}),
            role,
            city: city.slice(0, 80) || 'Islamabad',
            preferredLang,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(
            userRef,
            {
              displayName: safeName,
              ...(safePhoto ? { photoURL: safePhoto } : {}),
              city: city.slice(0, 80) || snap.data().city || 'Islamabad',
              preferredLang,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }

      const privatePath = `users/${user.uid}/private/info`;
      const privateRef = doc(db, 'users', user.uid, 'private', 'info');
      try {
        const privSnap = await getDoc(privateRef);
        const email = (user.email || 'user@prorider.pk').slice(0, 180);
        if (!privSnap.exists()) {
          await setDoc(privateRef, {
            uid: user.uid,
            email,
            ...(user.phoneNumber ? { phone: user.phoneNumber.slice(0, 32) } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(
            privateRef,
            {
              email,
              ...(user.phoneNumber ? { phone: user.phoneNumber.slice(0, 32) } : {}),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, privatePath);
      }
    },
    []
  );

  const ensureFirebaseCloudSession = useCallback(
    async (role: 'passenger' | 'partner' = 'passenger', city = 'Islamabad', lang: Language = 'en'): Promise<FirebaseUser | null> => {
      const existing = auth.currentUser;
      if (existing) {
        try {
          await ensureUserProfile(existing, role, city, lang);
        } catch {
          // non-fatal
        }
        return existing;
      }
      try {
        const cred = await signInAnonymously(auth);
        try {
          await ensureUserProfile(cred.user, role, city, lang);
        } catch {
          // non-fatal
        }
        return cred.user;
      } catch (err: any) {
        console.warn('[PRO RIDER AI] Anonymous Firebase cloud sign-in failed:', err?.code || err?.message || err);
        return null;
      }
    },
    [ensureUserProfile]
  );

  // Silent cloud session auto-recovery for existing local/OTP/skipped sessions so drivers & passengers sync to Admin
  useEffect(() => {
    if (!authReady || !firestoreOnline || firebaseUser) return;
    try {
      if (localStorage.getItem('pr_explicit_logout') === '1') return;
      const hasPartnerSession = Boolean(localStorage.getItem('pr_token_partner') || localStorage.getItem('pr_user_partner'));
      const hasPassengerSession = Boolean(localStorage.getItem('pr_token_passenger') || localStorage.getItem('pr_user_passenger'));
      if (hasPartnerSession || hasPassengerSession) {
        void ensureFirebaseCloudSession(hasPartnerSession ? 'partner' : 'passenger');
      }
    } catch {
      // ignore storage restrictions
    }
  }, [authReady, firestoreOnline, firebaseUser, ensureFirebaseCloudSession]);

  // Subscribe to saved places & AI threads strictly when authenticated & Firestore is healthy
  useEffect(() => {
    if (!authReady || !firestoreOnline || !firebaseUser) {
      setSavedPlaces([]);
      setAiThreads([]);
      return;
    }

    const placesPath = `users/${firebaseUser.uid}/savedPlaces`;
    const placesQuery = query(
      collection(db, 'users', firebaseUser.uid, 'savedPlaces'),
      where('uid', '==', firebaseUser.uid),
      limit(20)
    );
    const unsubPlaces = onSnapshot(
      placesQuery,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => {
            const raw = d.data() as Omit<SavedPlaceItem, 'id'> & { createdAt?: unknown };
            return {
              ts: toIsoTimestamp(raw.createdAt),
              item: {
                id: d.id,
                ...raw,
              } as SavedPlaceItem,
            };
          })
          .sort((a, b) => b.ts.localeCompare(a.ts))
          .map((entry) => entry.item);
        setSavedPlaces(items);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          markFirestoreOffline('unavailable');
          setFirestoreOnline(false);
          return;
        }
        if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, placesPath);
        }
      }
    );

    const threadsPath = `users/${firebaseUser.uid}/aiThreads`;
    const threadsQuery = query(
      collection(db, 'users', firebaseUser.uid, 'aiThreads'),
      where('uid', '==', firebaseUser.uid),
      limit(15)
    );
    const unsubThreads = onSnapshot(
      threadsQuery,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => {
            const raw = d.data() as Omit<CloudAiThread, 'id'> & { updatedAt?: unknown };
            return {
              ts: toIsoTimestamp(raw.updatedAt),
              item: {
                id: d.id,
                ...raw,
              } as CloudAiThread,
            };
          })
          .sort((a, b) => b.ts.localeCompare(a.ts))
          .map((entry) => entry.item);
        setAiThreads(items);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          markFirestoreOffline('unavailable');
          setFirestoreOnline(false);
          return;
        }
        if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, threadsPath);
        }
      }
    );

    return () => {
      unsubPlaces();
      unsubThreads();
    };
  }, [authReady, firestoreOnline, firebaseUser]);

  // Global UID-gated real-time Firestore listeners for shared available_rides
  useEffect(() => {
    const notifySubscribers = (nextRides: AvailableRideCloud[]) => {
      availableRidesRef.current = nextRides;
      rideSubscribersRef.current.forEach((cb) => {
        try {
          cb(nextRides);
        } catch {
          // isolate subscriber callback errors
        }
      });
    };

    if (!authReady || !firestoreOnline || !firebaseUser) {
      setAvailableRidesRaw([]);
      setMyPartnerTrips([]);
      setMyPassengerRidesRaw([]);
      setAdminAvailableRides([]);
      setMyRideAppsMap({});
      setPassengerRideAppsMap({});
      setRidesSyncReady(!firestoreOnline && authReady);
      notifySubscribers([]);
      return;
    }

    const activeUid = firebaseUser.uid;
    const isSuperAdmin =
      firebaseUser.email?.toLowerCase() === 'prorider.pk786@gmail.com' && Boolean(firebaseUser.emailVerified);
    const sortByCreatedDesc = (list: AvailableRideCloud[]) =>
      [...list].sort((a, b) => {
        const aTime =
          typeof a.createdAt === 'string'
            ? a.createdAt
            : typeof a.createdAt?.toDate === 'function'
            ? a.createdAt.toDate().toISOString()
            : '';
        const bTime =
          typeof b.createdAt === 'string'
            ? b.createdAt
            : typeof b.createdAt?.toDate === 'function'
            ? b.createdAt.toDate().toISOString()
            : '';
        return bTime.localeCompare(aTime);
      });

    const openRidesQuery = query(
      collection(db, 'available_rides'),
      where('status', 'in', ['searching', 'negotiating']),
      limit(250)
    );
    const unsubOpen = onSnapshot(
      openRidesQuery,
      (snap) => {
        const list = sortByCreatedDesc(
          snap.docs.map((d) => ({ ...(d.data() as AvailableRideCloud), id: d.data().id || d.id }))
        );
        setAvailableRidesRaw(list);
        setRidesSyncReady(true);
        notifySubscribers(list);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
          setRidesSyncReady(true);
          return;
        }
        if (auth.currentUser?.uid === activeUid && err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, 'available_rides');
        }
      }
    );

    const partnerTripsQuery = query(
      collection(db, 'available_rides'),
      where('partnerId', '==', activeUid),
      limit(25)
    );
    const unsubPartnerTrips = onSnapshot(
      partnerTripsQuery,
      (snap) => {
        const list = sortByCreatedDesc(
          snap.docs.map((d) => ({ ...(d.data() as AvailableRideCloud), id: d.data().id || d.id }))
        );
        setMyPartnerTrips(list);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
          return;
        }
        if (auth.currentUser?.uid === activeUid && err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, 'available_rides');
        }
      }
    );

    const passengerRidesQuery = query(
      collection(db, 'available_rides'),
      where('passengerId', '==', activeUid),
      limit(25)
    );
    const unsubPassengerRides = onSnapshot(
      passengerRidesQuery,
      (snap) => {
        const list = sortByCreatedDesc(
          snap.docs.map((d) => ({ ...(d.data() as AvailableRideCloud), id: d.data().id || d.id }))
        );
        setMyPassengerRidesRaw(list);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
          return;
        }
        if (auth.currentUser?.uid === activeUid && err instanceof Error && err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, 'available_rides');
        }
      }
    );

    let unsubAdminRides: (() => void) | null = null;
    if (isSuperAdmin) {
      const adminQuery = query(collection(db, 'available_rides'), limit(200));
      const scheduleAppsCache = new Map<string, { sig: string; apps: RideApplicationCloud[] }>();
      unsubAdminRides = onSnapshot(
        adminQuery,
        async (snap) => {
          const baseList = sortByCreatedDesc(
            snap.docs.map((d) => ({ ...(d.data() as AvailableRideCloud), id: d.data().id || d.id }))
          );
          const openScheduleIds = new Set(
            baseList
              .filter((r) => r.bookingMode === 'schedule' && ['searching', 'negotiating'].includes(r.status))
              .slice(0, 12)
              .map((r) => r.id)
          );
          const withApps = await Promise.all(
            baseList.map(async (ride) => {
              if (!openScheduleIds.has(ride.id)) return ride;
              const sig = `${ride.status}:${toIsoTimestamp(ride.updatedAt)}`;
              const cached = scheduleAppsCache.get(ride.id);
              if (cached && cached.sig === sig) {
                return { ...ride, applications: cached.apps };
              }
              try {
                const appsSnap = await getDocs(
                  query(collection(db, 'available_rides', ride.id, 'applications'), limit(15))
                );
                const apps = appsSnap.docs.map((ad) => ({
                  ...(ad.data() as RideApplicationCloud),
                  id: ad.data().id || ad.id,
                }));
                scheduleAppsCache.set(ride.id, { sig, apps });
                return { ...ride, applications: apps };
              } catch {
                return cached ? { ...ride, applications: cached.apps } : ride;
              }
            })
          );
          setAdminAvailableRides(withApps);
        },
        (err) => {
          if (isFirestoreQuotaOrOfflineError(err)) {
            const msg = String((err as any)?.message || '').toLowerCase();
            markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
            setFirestoreOnline(false);
          }
        }
      );
    } else {
      setAdminAvailableRides([]);
    }

    return () => {
      unsubOpen();
      unsubPartnerTrips();
      unsubPassengerRides();
      if (unsubAdminRides) unsubAdminRides();
    };
  }, [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.email, firebaseUser?.emailVerified]);

  // Re-test Firestore connection when browser transitions online AND auto-recover after transient network drops
  useEffect(() => {
    const handleRefreshSync = () => {
      if (typeof window !== 'undefined' && navigator.onLine) {
        testFirestoreConnection(true)
          .then((ok) => setFirestoreOnline(ok))
          .catch(() => {});
      } else {
        markFirestoreOffline('offline');
        setFirestoreOnline(false);
      }
    };
    const handleOffline = () => {
      markFirestoreOffline('offline');
      setFirestoreOnline(false);
    };
    window.addEventListener('online', handleRefreshSync);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleRefreshSync);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (firestoreOnline) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      testFirestoreConnection(true)
        .then((ok) => {
          if (ok) setFirestoreOnline(true);
        })
        .catch(() => {});
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [firestoreOnline]);

  // Auto-close expired instant (go_now) zombie searching rides owned by this user (or any if super admin)
  // Runs outside onSnapshot and is strictly bounded per session to keep available_rides clean & fast.
  const staleCloseKey = availableRidesRaw
    .filter(
      (r) =>
        r.bookingMode === 'go_now' &&
        ['searching', 'negotiating'].includes(r.status) &&
        !r.partnerId &&
        !isCloudRideValid(r) &&
        !cleanedStaleRideIdsRef.current.has(r.id)
    )
    .slice(0, 15)
    .map((r) => r.id)
    .join(',');

  useEffect(() => {
    if (!authReady || !firestoreOnline || !firebaseUser || !staleCloseKey) return;
    const isSuperAdmin =
      firebaseUser.email?.toLowerCase() === 'prorider.pk786@gmail.com' && Boolean(firebaseUser.emailVerified);
    const candidates = availableRidesRaw
      .filter(
        (r) =>
          r.bookingMode === 'go_now' &&
          ['searching', 'negotiating'].includes(r.status) &&
          !r.partnerId &&
          !isCloudRideValid(r) &&
          !cleanedStaleRideIdsRef.current.has(r.id) &&
          (isSuperAdmin || r.passengerId === firebaseUser.uid)
      )
      .slice(0, 15);
    if (candidates.length === 0) return;
    candidates.forEach((r) => cleanedStaleRideIdsRef.current.add(r.id));
    void Promise.all(
      candidates.map((r) =>
        updateDoc(doc(db, 'available_rides', r.id), {
          status: 'cancelled',
          updatedAt: serverTimestamp(),
        }).catch(() => {
          // Ignore permission or already-updated races
        })
      )
    );
  }, [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.email, firebaseUser?.emailVerified, staleCloseKey, isCloudRideValid]);

  // Hydrate Partner's own Monthly application status + Passenger's Monthly applicant counts (quota-safe, event-driven)
  const scheduleOpenKey = availableRidesRaw
    .filter((r) => r.bookingMode === 'schedule')
    .slice(0, 15)
    .map((r) => `${r.id}:${r.status}`)
    .join(',');

  useEffect(() => {
    if (!authReady || !firestoreOnline || !firebaseUser) return;
    const uid = sanitizeId(firebaseUser.uid);
    const scheduleOpen = availableRidesRaw.filter((r) => r.bookingMode === 'schedule').slice(0, 15);
    if (scheduleOpen.length > 0) {
      let cancelled = false;
      void (async () => {
        const nextMap: Record<string, RideApplicationCloud> = {};
        await Promise.all(
          scheduleOpen.map(async (ride) => {
            try {
              const appSnap = await getDoc(doc(db, 'available_rides', ride.id, 'applications', uid));
              if (appSnap.exists()) {
                nextMap[ride.id] = appSnap.data() as RideApplicationCloud;
              }
            } catch {
              // ignore when not yet applied or offline
            }
          })
        );
        if (!cancelled) {
          setMyRideAppsMap(nextMap);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    setMyRideAppsMap({});
  }, [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.emailVerified, scheduleOpenKey]);

  const passengerScheduleKey = myPassengerRidesRaw
    .filter((r) => r.bookingMode === 'schedule' && ['searching', 'negotiating'].includes(r.status))
    .slice(0, 10)
    .map((r) => `${r.id}:${r.status}:${r.updatedAt || ''}`)
    .join(',');

  useEffect(() => {
    if (!authReady || !firestoreOnline || !firebaseUser) return;
    const passengerOpenSchedule = myPassengerRidesRaw
      .filter((r) => r.bookingMode === 'schedule' && ['searching', 'negotiating'].includes(r.status))
      .slice(0, 10);
    if (passengerOpenSchedule.length === 0) {
      setPassengerRideAppsMap({});
      return;
    }
    let cancelled = false;
    const loadApps = async () => {
      const nextMap: Record<string, RideApplicationCloud[]> = {};
      await Promise.all(
        passengerOpenSchedule.map(async (ride) => {
          try {
            const appsSnap = await getDocs(
              query(
                collection(db, 'available_rides', ride.id, 'applications'),
                where('passengerId', '==', firebaseUser.uid),
                limit(20)
              )
            );
            nextMap[ride.id] = appsSnap.docs.map((d) => d.data() as RideApplicationCloud);
          } catch {
            // ignore
          }
        })
      );
      if (!cancelled) {
        setPassengerRideAppsMap(nextMap);
      }
    };
    void loadApps();
    return () => {
      cancelled = true;
    };
  }, [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.emailVerified, passengerScheduleKey]);

  // Real-time listeners for user's Wallet Balance, Top-Up Requests, and Partner Verification/Docs
  useEffect(() => {
    if (!authReady || !firestoreOnline || !firebaseUser) {
      setMyWalletCloud(null);
      setMyTopupRequestsCloud([]);
      setMyPartnerAppCloud(null);
      setPartnerCloudReady(authReady && (!firestoreOnline || !firebaseUser));
      setMyPartnerDocsCloud([]);
      if (authReady && !firestoreOnline) {
        setDriverRoutesSyncReady(true);
      }
      return;
    }

    const activeUid = sanitizeId(firebaseUser.uid);

    const unsubWallet = onSnapshot(
      doc(db, 'wallets', activeUid),
      (snap) => {
        if (snap.exists()) {
          setMyWalletCloud(snap.data() as WalletBalanceCloud);
        } else {
          setMyWalletCloud(null);
        }
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
      }
    );

    const topupQuery = query(
      collection(db, 'walletTopupRequests'),
      where('uid', '==', activeUid),
      limit(20)
    );
    const unsubTopups = onSnapshot(
      topupQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as WalletTopupRequestCloud), id: d.data().id || d.id }))
          .sort((a, b) => {
            const at = typeof a.createdAt?.toDate === 'function' ? a.createdAt.toDate().toISOString() : String(a.createdAt || '');
            const bt = typeof b.createdAt?.toDate === 'function' ? b.createdAt.toDate().toISOString() : String(b.createdAt || '');
            return bt.localeCompare(at);
          });
        setMyTopupRequestsCloud(list);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
      }
    );

    const unsubPartnerApp = onSnapshot(
      doc(db, 'partnerApplications', activeUid),
      (snap) => {
        setMyPartnerAppCloud(snap.exists() ? (snap.data() as PartnerApplicationCloud) : null);
        setPartnerCloudReady(true);
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
        setPartnerCloudReady(true);
      }
    );

    const docsQuery = query(
      collection(db, 'partnerApplications', activeUid, 'documents'),
      where('uid', '==', activeUid),
      limit(12)
    );
    const unsubPartnerDocs = onSnapshot(
      docsQuery,
      (snap) => {
        setMyPartnerDocsCloud(snap.docs.map((d) => d.data() as PartnerApplicationDocCloud));
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
      }
    );

    const FRESH_ONLINE_MS = 4 * 60 * 1000;
    const annotateOnlinePartners = (rawDocs: OnlinePartnerCloud[]) => {
      const nowMs = Date.now();
      return rawDocs.map((p) => {
        const rawUpdated = (p as any).updatedAt;
        const updatedMs =
          typeof rawUpdated?.toDate === 'function'
            ? rawUpdated.toDate().getTime()
            : typeof rawUpdated === 'string'
            ? Date.parse(rawUpdated)
            : NaN;
        const isFresh = Number.isFinite(updatedMs) && nowMs - updatedMs <= FRESH_ONLINE_MS;
        return {
          ...p,
          isOnline: Boolean(p.isOnline) && isFresh,
        };
      });
    };

    const unsubOnlinePartners = onSnapshot(
      query(collection(db, 'online_partners'), where('isOnline', '==', true), limit(300)),
      (snap) => {
        const rawList = snap.docs
          .map((d) => ({ ...(d.data() as OnlinePartnerCloud), uid: d.data().uid || d.id }))
          .filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
        const annotatedAll = annotateOnlinePartners(rawList);
        const liveList = annotatedAll.filter((p) => p.isOnline);
        setAllPartnerLocationsCloud(annotatedAll);
        setOnlinePartners(liveList);
        writeJsonArrayCache(LS_CACHED_ONLINE_PARTNERS, liveList.slice(0, 60));
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
      }
    );

    const staleSweepTimer = window.setInterval(() => {
      setAllPartnerLocationsCloud((prev) => {
        if (!prev.length) return prev;
        const refreshed = annotateOnlinePartners(prev);
        setOnlinePartners(refreshed.filter((p) => p.isOnline));
        return refreshed;
      });
    }, 60_000);

    const unsubDriverRoutes = onSnapshot(
      query(collection(db, 'driver_routes'), limit(25)),
      (snap) => {
        const mapped: DriverRoute[] = snap.docs.map((d) => {
          const data = d.data() as any;
          let poly: Array<[number, number]> = [];
          if (typeof data.routePolylineJson === 'string' && data.routePolylineJson) {
            try {
              const parsed = JSON.parse(data.routePolylineJson);
              if (Array.isArray(parsed)) poly = parsed;
            } catch {}
          }
          const seats: DriverRouteSeat[] = Array.isArray(data.seats) ? data.seats : [];
          const stops: DriverRouteStop[] = Array.isArray(data.stops) ? data.stops : [];
          const availableCount = seats.filter((s) => s.status === 'available').length;
          const ladiesCount = seats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
          const gentsCount = seats.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
          return {
            id: data.id || d.id,
            partner_id: data.partnerId || '',
            partner_name: data.partnerName || 'Verified Pro Partner',
            partner_avatar_url: data.partnerAvatarUrl || null,
            partner_verification_status: data.partnerVerificationStatus || 'under_review',
            contact_locked: true,
            title: data.title || `${data.startAddress || 'Start'} → ${data.endAddress || 'End'}`,
            service_types: Array.isArray(data.serviceTypes) && data.serviceTypes.length > 0 ? data.serviceTypes : ['pick_and_drop', 'ride_sharing'],
            start_address: data.startAddress || '',
            start_lat: Number(data.startLat) || 33.6649,
            start_lng: Number(data.startLng) || 73.087,
            end_address: data.endAddress || '',
            end_lat: Number(data.endLat) || 33.7025,
            end_lng: Number(data.endLng) || 72.9785,
            leave_home_time: data.leaveHomeTime || '08:30 AM',
            pickup_first_time: data.pickupFirstTime || data.leaveHomeTime || '08:30 AM',
            end_arrival_time: data.endArrivalTime || '09:30 AM',
            return_departure_time: data.returnDepartureTime || '05:30 PM',
            return_arrival_time: data.returnArrivalTime || '06:30 PM',
            is_round_trip: data.isRoundTrip !== false,
            schedule_days: Array.isArray(data.scheduleDays) ? data.scheduleDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            package_days: Number(data.packageDays) || 22,
            total_distance_km: Number(data.totalDistanceKm) || 10,
            estimated_duration_min: Number(data.estimatedDurationMin) || 20,
            vehicle_category_id: data.vehicleCategoryId || 'fleet-comfort',
            vehicle_name: data.vehicleName || 'Verified Car',
            vehicle_number: data.vehicleNumber || '',
            vehicle_amenities:
              data.vehicleAmenities && typeof data.vehicleAmenities === 'object'
                ? {
                    ac: Boolean(data.vehicleAmenities.ac),
                    smoking: data.vehicleAmenities.smoking === 'allowed' ? 'allowed' : 'no_smoking',
                    music: Boolean(data.vehicleAmenities.music),
                    ladies_friendly: Boolean(data.vehicleAmenities.ladies_friendly),
                    luggage: Boolean(data.vehicleAmenities.luggage),
                    charger: Boolean(data.vehicleAmenities.charger),
                    custom_offer:
                      typeof data.vehicleAmenities.custom_offer === 'string'
                        ? data.vehicleAmenities.custom_offer.slice(0, 120)
                        : '',
                  }
                : undefined,
            total_seats: Number(data.totalSeats) || seats.length || 4,
            rate_per_km_pkr: Number(data.ratePerKmPkr) || 30,
            route_polyline: poly,
            stops,
            seats,
            available_seats_count: availableCount,
            booked_ladies_count: ladiesCount,
            booked_gents_count: gentsCount,
            is_active: data.isActive !== false,
            created_at: toIsoTimestamp(data.createdAt),
            updated_at: toIsoTimestamp(data.updatedAt),
          };
        });
        mapped.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
        setDriverRoutes(mapped);
        setDriverRoutesSyncReady(true);
        writeJsonArrayCache(
          LS_CACHED_DRIVER_ROUTES,
          mapped.slice(0, 20).map((rt) => ({
            ...rt,
            route_polyline: Array.isArray(rt.route_polyline) ? rt.route_polyline.slice(0, 40) : [],
          }))
        );
      },
      (err) => {
        if (isFirestoreQuotaOrOfflineError(err)) {
          const msg = String((err as any)?.message || '').toLowerCase();
          markFirestoreOffline(msg.includes('quota') || msg.includes('exhausted') ? 'quota' : 'unavailable');
          setFirestoreOnline(false);
        }
        setDriverRoutesSyncReady(true);
      }
    );

    return () => {
      window.clearInterval(staleSweepTimer);
      unsubWallet();
      unsubTopups();
      unsubPartnerApp();
      unsubPartnerDocs();
      unsubOnlinePartners();
      unsubDriverRoutes();
    };
  }, [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.emailVerified]);

  const signInWithGooglePopup = useCallback(
    async (role: 'passenger' | 'partner', city = 'Islamabad', lang: Language = 'en') => {
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        const idToken = await cred.user.getIdToken();
        try {
          await ensureUserProfile(cred.user, role, city, lang);
        } catch {
          // Do not block sign-in if Firestore profile write faces transient connectivity issue
        }
        return { idToken, user: cred.user };
      } catch (err: any) {
        if (err?.code === 'auth/popup-blocked') {
          let insideIframe = false;
          try {
            insideIframe = window.self !== window.top;
          } catch {
            insideIframe = true;
          }
          if (insideIframe) {
            throw new Error(
              lang === 'ur'
                ? 'براؤزر نے گوگل پوپ اپ بلاک کر دیا ہے — ایڈریس بار سے Pop-ups Allow کریں یا دوبارہ کوشش کریں۔'
                : 'Google sign-in popup was blocked by your browser. Please allow pop-ups and try again.'
            );
          }
          try {
            sessionStorage.setItem('pr_fb_redirect_pending', '1');
          } catch {
            // ignore
          }
          await signInWithRedirect(auth, googleProvider);
          return await new Promise<{ idToken: string; user: FirebaseUser }>((_, reject) => {
            window.setTimeout(() => {
              reject(
                new Error(
                  lang === 'ur'
                    ? 'گوگل سائن اِن پیج نہیں کھل سکا، براہ کرم دوبارہ کوشش کریں۔'
                    : 'Google redirect did not open. Please try again.'
                )
              );
            }, 4500);
          });
        }
        throw err;
      }
    },
    [ensureUserProfile]
  );

  const signInAdminWithGooglePopup = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      return { idToken, user: cred.user };
    } catch (err: any) {
      if (err?.code === 'auth/popup-blocked') {
        let insideIframe = false;
        try {
          insideIframe = window.self !== window.top;
        } catch {
          insideIframe = true;
        }
        if (insideIframe) {
          throw new Error('Google sign-in popup was blocked by your browser. Please allow pop-ups and try again.');
        }
        try {
          sessionStorage.setItem('pr_fb_redirect_pending', '1');
        } catch {
          // ignore
        }
        await signInWithRedirect(auth, googleProvider);
        return await new Promise<{ idToken: string; user: FirebaseUser }>((_, reject) => {
          window.setTimeout(() => reject(new Error('Google redirect did not open. Please try again.')), 4500);
        });
      }
      throw err;
    }
  }, []);

  const signInWithFacebookPopup = useCallback(
    async (role: 'passenger' | 'partner', city = 'Islamabad', lang: Language = 'en') => {
      try {
        facebookProvider.addScope('email');
        facebookProvider.addScope('public_profile');
        const cred = await signInWithPopup(auth, facebookProvider);
        const idToken = await cred.user.getIdToken();
        try {
          await ensureUserProfile(cred.user, role, city, lang);
        } catch {
          // Skip Firestore failure safely
        }
        return { idToken, user: cred.user };
      } catch (err: any) {
        if (err?.code === 'auth/popup-blocked') {
          try {
            sessionStorage.setItem('pr_fb_redirect_pending', '1');
          } catch {
            // ignore
          }
          await signInWithRedirect(auth, facebookProvider);
          return await new Promise<{ idToken: string; user: FirebaseUser }>(() => {});
        }
        throw err;
      }
    },
    [ensureUserProfile]
  );

  const registerWithFirebaseEmail = useCallback(
    async (input: {
      fullName: string;
      email: string;
      password: string;
      role: 'passenger' | 'partner';
      city?: string;
      lang?: Language;
    }) => {
      const cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
      if (input.fullName.trim()) {
        await updateProfile(cred.user, { displayName: input.fullName.trim().slice(0, 120) });
      }
      await sendEmailVerification(cred.user).catch(() => {});
      const idToken = await cred.user.getIdToken();
      try {
        await ensureUserProfile(cred.user, input.role, input.city || 'Islamabad', input.lang || 'en');
      } catch {
        // non-fatal
      }
      return { idToken, user: cred.user, emailVerified: cred.user.emailVerified };
    },
    [ensureUserProfile]
  );

  const signInWithFirebaseEmail = useCallback(
    async (input: {
      email: string;
      password: string;
      role: 'passenger' | 'partner';
      city?: string;
      lang?: Language;
    }) => {
      const cred = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
      const idToken = await cred.user.getIdToken();
      try {
        await ensureUserProfile(cred.user, input.role, input.city || 'Islamabad', input.lang || 'en');
      } catch {
        // non-fatal
      }
      return { idToken, user: cred.user, emailVerified: cred.user.emailVerified };
    },
    [ensureUserProfile]
  );

  const resendFirebaseEmailVerification = useCallback(async () => {
    if (!auth.currentUser) throw new Error('No active email session to verify.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const reloadFirebaseUser = useCallback(
    async (role: 'passenger' | 'partner', city = 'Islamabad', lang: Language = 'en') => {
      if (!auth.currentUser) return null;
      await reload(auth.currentUser);
      const updated = auth.currentUser;
      const idToken = await updated.getIdToken(true);
      try {
        await ensureUserProfile(updated, role, city, lang);
      } catch {
        // non-fatal
      }
      return { idToken, user: updated, emailVerified: updated.emailVerified };
    },
    [ensureUserProfile]
  );

  const sendFirebasePasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const sendFirebasePhoneOtp = useCallback(async (rawPhone: string, recaptchaContainerId: string) => {
    const e164 = normalizePakistanPhoneE164(rawPhone);
    if (!e164 || e164.length < 11) {
      throw new Error('Please enter a valid mobile number (e.g. 03125007782).');
    }
    const existingVerifier = (window as any).__prRecaptchaVerifier as RecaptchaVerifier | undefined;
    if (existingVerifier) {
      try {
        existingVerifier.clear();
      } catch {
        // ignore
      }
      (window as any).__prRecaptchaVerifier = undefined;
    }
    const prevEl = document.getElementById(recaptchaContainerId);
    if (prevEl && prevEl.parentNode) {
      prevEl.parentNode.removeChild(prevEl);
    }
    const freshContainer = document.createElement('div');
    freshContainer.id = recaptchaContainerId;
    freshContainer.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:99999;';
    document.body.appendChild(freshContainer);

    const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
    });
    (window as any).__prRecaptchaVerifier = verifier;
    try {
      return await signInWithPhoneNumber(auth, e164, verifier);
    } catch (err) {
      try {
        verifier.clear();
      } catch {
        // ignore
      }
      if ((window as any).__prRecaptchaVerifier === verifier) {
        (window as any).__prRecaptchaVerifier = undefined;
      }
      throw err;
    }
  }, []);

  const confirmFirebasePhoneOtp = useCallback(
    async (
      confirmation: ConfirmationResult,
      otpCode: string,
      role: 'passenger' | 'partner',
      city = 'Islamabad',
      lang: Language = 'en'
    ) => {
      const cred = await confirmation.confirm(otpCode.trim());
      const idToken = await cred.user.getIdToken();
      try {
        await ensureUserProfile(cred.user, role, city, lang);
      } catch {
        // non-fatal
      }
      return { idToken, user: cred.user };
    },
    [ensureUserProfile]
  );

  const signOutFirebase = useCallback(async () => {
    await signOut(auth);
  }, []);

  const savePlace = useCallback(
    async (place: Omit<SavedPlaceItem, 'id' | 'uid'>) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return;
      const placeId = sanitizeId(`plc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const path = `users/${activeUser.uid}/savedPlaces/${placeId}`;
      try {
        await setDoc(doc(db, 'users', activeUser.uid, 'savedPlaces', placeId), {
          uid: activeUser.uid,
          label: place.label.trim().slice(0, 100) || 'Saved Place',
          address: place.address.trim().slice(0, 300),
          lat: Number(place.lat),
          lng: Number(place.lng),
          category: place.category,
          ...(place.placeId ? { placeId: place.placeId.slice(0, 200) } : {}),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser]
  );

  const removeSavedPlace = useCallback(
    async (placeId: string) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return;
      const cleanId = sanitizeId(placeId);
      const path = `users/${activeUser.uid}/savedPlaces/${cleanId}`;
      try {
        await deleteDoc(doc(db, 'users', activeUser.uid, 'savedPlaces', cleanId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [firebaseUser]
  );

  const createAiThread = useCallback(
    async (persona: 'passenger' | 'partner' | 'general', mode: 'fast' | 'general' | 'deep', firstTitle: string) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return null;
      const threadId = sanitizeId(`thr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const path = `users/${activeUser.uid}/aiThreads/${threadId}`;
      try {
        await ensureUserProfile(activeUser, persona === 'partner' ? 'partner' : 'passenger');
        await setDoc(doc(db, 'users', activeUser.uid, 'aiThreads', threadId), {
          uid: activeUser.uid,
          title: firstTitle.trim().slice(0, 140) || 'PRO RIDER AI Chat',
          persona,
          mode,
          lastMessagePreview: firstTitle.trim().slice(0, 240),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return threadId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser, ensureUserProfile]
  );

  const saveAiMessage = useCallback(
    async (threadId: string, msg: Omit<CloudAiMessage, 'id' | 'threadId'>) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return;
      const cleanThread = sanitizeId(threadId);
      const msgId = sanitizeId(`msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const msgPath = `users/${activeUser.uid}/aiThreads/${cleanThread}/messages/${msgId}`;
      try {
        await setDoc(doc(db, 'users', activeUser.uid, 'aiThreads', cleanThread, 'messages', msgId), {
          uid: activeUser.uid,
          threadId: cleanThread,
          sender: msg.sender,
          text: msg.text.slice(0, 8000) || ' ',
          mode: msg.mode,
          ...(msg.sources?.length ? { sources: msg.sources.slice(0, 10) } : {}),
          ...(msg.places?.length ? { places: msg.places.slice(0, 10) } : {}),
          createdAt: serverTimestamp(),
        });
        await setDoc(
          doc(db, 'users', activeUser.uid, 'aiThreads', cleanThread),
          {
            lastMessagePreview: msg.text.slice(0, 240),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, msgPath);
      }
    },
    [firebaseUser]
  );

  const fetchThreadMessages = useCallback(
    async (threadId: string): Promise<CloudAiMessage[]> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return [];
      const cleanThread = sanitizeId(threadId);
      const path = `users/${activeUser.uid}/aiThreads/${cleanThread}/messages`;
      try {
        const q = query(
          collection(db, 'users', activeUser.uid, 'aiThreads', cleanThread, 'messages'),
          where('uid', '==', activeUser.uid),
          orderBy('createdAt', 'asc'),
          limit(50)
        );
        const snap = await getDocs(q);
        return snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CloudAiMessage, 'id'>),
        }));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
    [firebaseUser]
  );

  const syncBookingSummary = useCallback(
    async (input: {
      bookingCode: string;
      bookingMode: 'go_now' | 'schedule';
      serviceType: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
      pickupAddress: string;
      dropoffAddress: string;
      distanceKm: number;
      farePkr: number;
      status: string;
    }) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return;
      const cleanCode = sanitizeId(input.bookingCode);
      const path = `users/${activeUser.uid}/bookings/${cleanCode}`;
      try {
        const ref = doc(db, 'users', activeUser.uid, 'bookings', cleanCode);
        const snap = await getDoc(ref);
        const payload = {
          uid: activeUser.uid,
          bookingCode: cleanCode,
          bookingMode: input.bookingMode,
          serviceType: input.serviceType,
          pickupAddress: input.pickupAddress.slice(0, 300),
          dropoffAddress: input.dropoffAddress.slice(0, 300),
          distanceKm: Math.max(0.1, Math.min(2000, Number(input.distanceKm) || 1)),
          farePkr: Math.max(0, Number(input.farePkr) || 0),
          status: input.status,
          updatedAt: serverTimestamp(),
        };
        if (!snap.exists()) {
          await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
        } else if (!['completed', 'cancelled'].includes(snap.data().status)) {
          await setDoc(
            ref,
            {
              status: input.status,
              farePkr: Math.max(0, Number(input.farePkr) || 0),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [firebaseUser]
  );

  const syncPartnerApplication = useCallback(
    async (input: {
      fullName: string;
      email?: string;
      phone?: string;
      referencePhone?: string;
      cnicNumber?: string;
      cnicExpiry?: string;
      licenceNumber?: string;
      licenceExpiry?: string;
      vehicleCategoryId?: string;
      vehicleName?: string;
      vehicleNumber?: string;
      seatingCapacity?: number;
      fuelType?: string;
      operatingCity: string;
      serviceEligibility?: string[];
      docsCount?: number;
      instantEnabled?: boolean;
      isSubmit?: boolean;
    }): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const uid = sanitizeId(activeUser.uid);
      const path = `partnerApplications/${uid}`;
      try {
        const ref = doc(db, 'partnerApplications', uid);
        const snap = await getDoc(ref);
        const existingData = snap.exists() ? (snap.data() as PartnerApplicationCloud) : null;
        if (existingData?.verificationStatus === 'suspended') {
          return false;
        }
        const existingDocsCount = Number(existingData?.docsCount ?? 0);
        const docsTotal = Math.max(
          existingDocsCount,
          Math.max(0, Math.min(12, Number(input.docsCount ?? existingDocsCount)))
        );
        let nextStatus: PartnerApplicationCloud['verificationStatus'] =
          existingData?.verificationStatus || 'incomplete';
        if (nextStatus === 'approved') {
          nextStatus = 'approved';
        } else if (input.isSubmit) {
          if (['incomplete', 'documents_pending', 'rejected', 'under_review'].includes(nextStatus)) {
            nextStatus = docsTotal >= 1 ? 'under_review' : 'documents_pending';
          }
        } else if (nextStatus === 'incomplete' && docsTotal >= 1) {
          nextStatus = 'documents_pending';
        }

        const payload: Record<string, any> = {
          uid,
          fullName: (input.fullName || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          email: (input.email || activeUser.email || '').trim().slice(0, 180),
          phone: (input.phone || '').trim().slice(0, 32),
          referencePhone: (input.referencePhone || '').trim().slice(0, 32),
          cnicNumber: (input.cnicNumber || '').trim().slice(0, 40),
          cnicExpiry: (input.cnicExpiry || '').trim().slice(0, 24),
          licenceNumber: (input.licenceNumber || '').trim().slice(0, 60),
          licenceExpiry: (input.licenceExpiry || '').trim().slice(0, 24),
          vehicleCategoryId: (input.vehicleCategoryId || 'fleet-sedan').trim().slice(0, 64),
          vehicleName: (input.vehicleName || '').trim().slice(0, 120),
          vehicleNumber: (input.vehicleNumber || '').trim().slice(0, 40),
          seatingCapacity: Math.max(1, Math.min(30, Number(input.seatingCapacity || 4))),
          fuelType: (input.fuelType || 'Petrol').trim().slice(0, 40),
          operatingCity: (input.operatingCity || 'Islamabad').trim().slice(0, 80) || 'Islamabad',
          serviceEligibility: Array.isArray(input.serviceEligibility)
            ? input.serviceEligibility.slice(0, 3).map((s) => String(s))
            : ['pick_and_drop'],
          verificationStatus: nextStatus,
          docsCount: docsTotal,
          instantEnabled:
            typeof input.instantEnabled === 'boolean'
              ? input.instantEnabled
              : existingData?.instantEnabled ?? true,
          updatedAt: serverTimestamp(),
          createdAt: existingData?.createdAt || serverTimestamp(),
        };

        if (existingData && typeof existingData.adminNotes === 'string') {
          payload.adminNotes = existingData.adminNotes;
        }
        if (input.isSubmit) {
          payload.submittedAt = serverTimestamp();
        } else if (existingData?.submittedAt) {
          payload.submittedAt = existingData.submittedAt;
        }

        await setDoc(ref, payload);
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [firebaseUser]
  );

  const syncPartnerDocument = useCallback(
    async (input: {
      docType: PartnerApplicationDocCloud['docType'];
      fileName: string;
      fileDataUrl: string;
      expiryDate?: string;
      isPublic?: boolean;
      fallbackName?: string;
      fallbackCity?: string;
      fallbackPhone?: string;
    }): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const uid = sanitizeId(activeUser.uid);
      const appRef = doc(db, 'partnerApplications', uid);
      const docRef = doc(db, 'partnerApplications', uid, 'documents', input.docType);
      const docPath = `partnerApplications/${uid}/documents/${input.docType}`;
      try {
        const appSnap = await getDoc(appRef);
        if (!appSnap.exists()) {
          await setDoc(appRef, {
            uid,
            fullName: (input.fallbackName || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
            email: (activeUser.email || '').slice(0, 180),
            phone: (input.fallbackPhone || activeUser.phoneNumber || '').slice(0, 32),
            operatingCity: (input.fallbackCity || 'Islamabad').slice(0, 80),
            verificationStatus: 'under_review',
            docsCount: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const safeDataUrl = await shrinkDataUrlForFirestore(input.fileDataUrl, 700_000);
        const existingDocSnap = await getDoc(docRef);
        const existingDoc = existingDocSnap.exists() ? existingDocSnap.data() : null;

        const docPayload: Record<string, any> = {
          uid,
          docType: input.docType,
          fileName: (input.fileName || `${input.docType}.jpg`).slice(0, 200),
          fileDataUrl: safeDataUrl,
          status: 'pending',
          expiryDate: (input.expiryDate || '').slice(0, 24),
          isPublic: Boolean(input.isPublic),
          uploadedAt: existingDoc?.uploadedAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (existingDoc && typeof existingDoc.reviewNotes === 'string') {
          docPayload.reviewNotes = existingDoc.reviewNotes;
        }

        await setDoc(docRef, docPayload);

        // Refresh docs count and bump status if incomplete/documents_pending
        const docsSnap = await getDocs(
          query(collection(db, 'partnerApplications', uid, 'documents'), where('uid', '==', uid), limit(12))
        );
        const currentAppSnap = await getDoc(appRef);
        const currentApp = currentAppSnap.exists() ? (currentAppSnap.data() as PartnerApplicationCloud) : null;
        if (currentApp && currentApp.verificationStatus !== 'suspended') {
          const nextStatus =
            currentApp.verificationStatus === 'approved'
              ? 'approved'
              : ['incomplete', 'documents_pending', 'rejected'].includes(currentApp.verificationStatus)
              ? 'under_review'
              : currentApp.verificationStatus;
          await setDoc(
            appRef,
            {
              ...currentApp,
              verificationStatus: nextStatus,
              docsCount: Math.max(Number(currentApp.docsCount || 0), docsSnap.size),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    },
    [firebaseUser]
  );

  const fetchMyPartnerApplication = useCallback(async () => {
    const activeUser = firebaseUser || auth.currentUser;
    if (!activeUser) {
      return { application: null, documents: [] };
    }
    const uid = sanitizeId(activeUser.uid);
    const path = `partnerApplications/${uid}`;
    try {
      const appSnap = await getDoc(doc(db, 'partnerApplications', uid));
      const docsSnap = await getDocs(
        query(collection(db, 'partnerApplications', uid, 'documents'), where('uid', '==', uid), limit(12))
      );
      const documents = docsSnap.docs.map((d) => d.data() as PartnerApplicationDocCloud);
      return {
        application: appSnap.exists() ? (appSnap.data() as PartnerApplicationCloud) : null,
        documents,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }, [firebaseUser]);

  const fetchPartnerDocumentsForAdmin = useCallback(
    async (partnerId: string): Promise<PartnerApplicationDocCloud[]> => {
      if (
        !partnerId ||
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return [];
      }
      try {
        const cleanId = sanitizeId(partnerId);
        const docSnap = await getDocs(
          query(collection(db, 'partnerApplications', cleanId, 'documents'), limit(20))
        );
        return docSnap.docs.map((x) => x.data() as PartnerApplicationDocCloud);
      } catch {
        return [];
      }
    },
    [firebaseUser]
  );

  const fetchAllPartnerApplicationsForAdmin = useCallback(async (): Promise<PartnerApplicationCloud[]> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    const path = 'partnerApplications';
    const appByUid = new Map<string, PartnerApplicationCloud>();
    try {
      let lastCursor: QueryDocumentSnapshot<DocumentData> | null = null;
      const PAGE_SIZE = 250;
      const MAX_PAGES = 20; // Supports up to 5,000+ registered drivers cleanly
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const q: Query<DocumentData> = lastCursor
          ? query(collection(db, 'partnerApplications'), orderBy(documentId()), startAfter(lastCursor), limit(PAGE_SIZE))
          : query(collection(db, 'partnerApplications'), orderBy(documentId()), limit(PAGE_SIZE));
        const snap: QuerySnapshot<DocumentData> = await getDocs(q);
        for (const d of snap.docs) {
          const data = d.data() as PartnerApplicationCloud;
          const uid = String(data.uid || d.id).trim();
          if (!uid) continue;
          appByUid.set(uid, {
            ...data,
            uid,
            documents: Array.isArray(data.documents) ? data.documents : [],
          });
        }
        if (snap.docs.length < PAGE_SIZE) break;
        lastCursor = snap.docs[snap.docs.length - 1];
      }

      // Also include registered partners in `users` collection who have not yet saved a `partnerApplications` doc
      try {
        const usersSnap = await getDocs(
          query(collection(db, 'users'), where('role', '==', 'partner'), limit(1500))
        );
        for (const uDoc of usersSnap.docs) {
          const uData = uDoc.data() as Record<string, any>;
          const uid = String(uData.uid || uDoc.id).trim();
          if (!uid || appByUid.has(uid)) continue;
          appByUid.set(uid, {
            uid,
            fullName: String(uData.displayName || 'Pro Partner'),
            operatingCity: String(uData.city || 'Islamabad'),
            verificationStatus: 'incomplete',
            docsCount: 0,
            serviceEligibility: ['pick_and_drop'],
            createdAt: uData.createdAt,
            updatedAt: uData.updatedAt || uData.createdAt,
            documents: [],
          });
        }
      } catch {
        // Non-fatal if users listing hits transient offline/index issue; keep partnerApplications results
      }

      return Array.from(appByUid.values());
    } catch (err: any) {
      const msg = String(err?.message || err || '').toLowerCase();
      if (appByUid.size > 0) {
        return Array.from(appByUid.values());
      }
      if (msg.includes('quota') || msg.includes('exceeded') || msg.includes('limit') || msg.includes('resource-exhausted')) {
        return [];
      }
      handleFirestoreError(err, OperationType.LIST, path);
      return [];
    }
  }, [firebaseUser]);

  const reviewPartnerApplicationInFirestore = useCallback(
    async (
      partnerId: string,
      verificationStatus: PartnerApplicationCloud['verificationStatus'],
      adminNotes = '',
      fallbackEmail?: string
    ): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      let targetId = sanitizeId(partnerId);
      let ref = doc(db, 'partnerApplications', targetId);
      let path = `partnerApplications/${targetId}`;
      try {
        let snap = await getDoc(ref);
        if (!snap.exists() && fallbackEmail) {
          const cleanMail = fallbackEmail.trim().toLowerCase();
          const q = query(collection(db, 'partnerApplications'), limit(100));
          const allApps = await getDocs(q);
          const matchedDoc = allApps.docs.find(
            (d) => String(d.data()?.email || '').trim().toLowerCase() === cleanMail
          );
          if (matchedDoc) {
            targetId = matchedDoc.id;
            ref = doc(db, 'partnerApplications', targetId);
            path = `partnerApplications/${targetId}`;
            snap = matchedDoc;
          }
        }
        if (!snap.exists()) return false;
        const current = snap.data() as PartnerApplicationCloud;
        await setDoc(ref, {
          ...current,
          verificationStatus,
          adminNotes: adminNotes.slice(0, 500),
          updatedAt: serverTimestamp(),
        });

        // Auto-sync partner verification documents status in Firestore when partner is approved/rejected
        if (verificationStatus === 'approved' || verificationStatus === 'rejected') {
          try {
            const docsSnap = await getDocs(
              query(collection(db, 'partnerApplications', targetId, 'documents'), limit(12))
            );
            await Promise.all(
              docsSnap.docs.map(async (d) => {
                const dData = d.data() as PartnerApplicationDocCloud;
                if (verificationStatus === 'approved' && dData.status !== 'approved') {
                  await updateDoc(d.ref, {
                    status: 'approved',
                    reviewNotes: (adminNotes || dData.reviewNotes || 'Verified by Super Admin').slice(0, 400),
                    updatedAt: serverTimestamp(),
                  });
                } else if (verificationStatus === 'rejected' && dData.status === 'pending') {
                  await updateDoc(d.ref, {
                    status: 'rejected',
                    reviewNotes: (adminNotes || dData.reviewNotes || 'Declined by Super Admin').slice(0, 400),
                    updatedAt: serverTimestamp(),
                  });
                }
              })
            );
          } catch {
            // Keep partner status update succeeded even if sub-docs update fails
          }
        }
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const submitWalletTopupRequestInFirestore = useCallback(
    async (input: {
      role: 'passenger' | 'partner';
      userName: string;
      userPhone?: string;
      amountPkr: number;
      method: 'jazzcash' | 'easypaisa' | 'bank_transfer';
      tidRef: string;
      note?: string;
      proofDataUrl?: string;
      requestId?: string;
    }): Promise<string | null> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return null;
      const uid = sanitizeId(activeUser.uid);
      const reqId = sanitizeId(input.requestId || `TOP_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`);
      const amt = Math.round(Number(input.amountPkr));
      if (!Number.isFinite(amt) || amt < 100 || amt > 250000) {
        throw new Error('Top-up amount must be between Rs. 100 and Rs. 250,000.');
      }
      const cleanTid = String(input.tidRef || '').trim().slice(0, 80);
      if (cleanTid.length < 2) {
        throw new Error('Please enter a valid Transaction ID / TID reference.');
      }
      const path = `walletTopupRequests/${reqId}`;
      try {
        const safeProof = input.proofDataUrl
          ? await shrinkDataUrlForFirestore(input.proofDataUrl, 360_000)
          : '';
        const payload: Record<string, any> = {
          id: reqId,
          uid,
          role: input.role,
          userName: (input.userName || activeUser.displayName || 'PRO RIDER User').trim().slice(0, 120) || 'PRO RIDER User',
          userPhone: (input.userPhone || activeUser.phoneNumber || '').trim().slice(0, 32),
          userEmail: (activeUser.email || '').trim().slice(0, 180),
          amountPkr: amt,
          method: input.method,
          tidRef: cleanTid,
          note: (input.note || '').trim().slice(0, 300),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (safeProof) {
          payload.proofDataUrl = safeProof;
        }
        await setDoc(doc(db, 'walletTopupRequests', reqId), payload);
        return reqId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser]
  );

  const fetchAllWalletTopupsForAdmin = useCallback(async (): Promise<WalletTopupRequestCloud[]> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    const path = 'walletTopupRequests';
    try {
      const snap = await getDocs(query(collection(db, 'walletTopupRequests'), limit(500)));
      return snap.docs
        .map((d) => ({ ...(d.data() as WalletTopupRequestCloud), id: d.data().id || d.id }))
        .sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (b.status === 'pending' && a.status !== 'pending') return 1;
          const at = typeof a.createdAt?.toDate === 'function' ? a.createdAt.toDate().toISOString() : String(a.createdAt || '');
          const bt = typeof b.createdAt?.toDate === 'function' ? b.createdAt.toDate().toISOString() : String(b.createdAt || '');
          return bt.localeCompare(at);
        });
    } catch (err) {
      if (isFirestoreQuotaOrOfflineError(err)) return [];
      handleFirestoreError(err, OperationType.LIST, path);
      return [];
    }
  }, [firebaseUser]);

  const fetchAllWalletsForAdmin = useCallback(async (): Promise<WalletBalanceCloud[]> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    const path = 'wallets';
    try {
      const snap = await getDocs(query(collection(db, 'wallets'), limit(500)));
      return snap.docs.map((d) => d.data() as WalletBalanceCloud);
    } catch (err) {
      if (isFirestoreQuotaOrOfflineError(err)) return [];
      handleFirestoreError(err, OperationType.LIST, path);
      return [];
    }
  }, [firebaseUser]);

  const creditUserWalletInFirestore = useCallback(
    async (input: {
      targetUid: string;
      role: 'passenger' | 'partner';
      amountPkr: number;
      txRef?: string;
      adminNote?: string;
      fallbackEmail?: string;
    }): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      let cleanUid = sanitizeId(input.targetUid);
      let walletRef = doc(db, 'wallets', cleanUid);
      let walletSnap = await getDoc(walletRef);

      if (!walletSnap.exists() && input.fallbackEmail) {
        const cleanMail = input.fallbackEmail.trim().toLowerCase();
        try {
          const appsSnap = await getDocs(query(collection(db, 'partnerApplications'), limit(100)));
          const matchedApp = appsSnap.docs.find(
            (d) => String(d.data()?.email || '').trim().toLowerCase() === cleanMail
          );
          if (matchedApp) {
            cleanUid = matchedApp.id;
            walletRef = doc(db, 'wallets', cleanUid);
            walletSnap = await getDoc(walletRef);
          }
        } catch {
          // ignore fallback lookup errors
        }
      }

      const amt = Math.round(Number(input.amountPkr));
      if (!Number.isFinite(amt) || amt <= 0) return false;
      const path = `wallets/${cleanUid}`;
      try {
        const current = walletSnap.exists() ? (walletSnap.data() as WalletBalanceCloud) : null;
        const nextBalance = Math.max(0, Number(current?.balancePkr || 0) + amt);
        const nextTotalCredited = Math.max(0, Number(current?.totalCreditedPkr || 0) + amt);
        await setDoc(walletRef, {
          uid: cleanUid,
          role: input.role,
          balancePkr: nextBalance,
          totalCreditedPkr: nextTotalCredited,
          lastTxRef: (input.txRef || `ADM-${Date.now().toString().slice(-6)}`).slice(0, 80),
          lastAdminNote: (input.adminNote || 'Super Admin Wallet Credit').slice(0, 400),
          updatedBy: (firebaseUser.email || 'prorider.pk786@gmail.com').slice(0, 180),
          createdAt: current?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [firebaseUser]
  );

  const sendWalletReceiptNoteInFirestore = useCallback(
    async (input: {
      targetUid: string;
      role: 'passenger' | 'partner';
      txRef: string;
      adminNote: string;
      fallbackEmail?: string;
    }): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      let cleanUid = sanitizeId(input.targetUid);
      let walletRef = doc(db, 'wallets', cleanUid);
      let walletSnap = await getDoc(walletRef);

      if (!walletSnap.exists() && input.fallbackEmail) {
        const cleanMail = input.fallbackEmail.trim().toLowerCase();
        try {
          const appsSnap = await getDocs(query(collection(db, 'partnerApplications'), limit(100)));
          const matchedApp = appsSnap.docs.find(
            (d) => String(d.data()?.email || '').trim().toLowerCase() === cleanMail
          );
          if (matchedApp) {
            cleanUid = matchedApp.id;
            walletRef = doc(db, 'wallets', cleanUid);
            walletSnap = await getDoc(walletRef);
          }
        } catch {
          // ignore fallback lookup errors
        }
      }

      const path = `wallets/${cleanUid}`;
      try {
        const current = walletSnap.exists() ? (walletSnap.data() as WalletBalanceCloud) : null;
        await setDoc(walletRef, {
          uid: cleanUid,
          role: input.role,
          balancePkr: Math.max(0, Number(current?.balancePkr || 0)),
          totalCreditedPkr: Math.max(0, Number(current?.totalCreditedPkr || 0)),
          lastTxRef: (input.txRef || `RCT-${Date.now().toString().slice(-6)}`).slice(0, 80),
          lastAdminNote: (input.adminNote || 'Official Receipt Issued by Super Admin').slice(0, 400),
          updatedBy: (firebaseUser.email || 'prorider.pk786@gmail.com').slice(0, 180),
          createdAt: current?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [firebaseUser]
  );

  const reviewWalletTopupRequestInFirestore = useCallback(
    async (
      requestId: string,
      action: 'approved' | 'rejected',
      adminNote = ''
    ): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanId = sanitizeId(requestId);
      const path = `walletTopupRequests/${cleanId}`;
      try {
        const ref = doc(db, 'walletTopupRequests', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        const current = snap.data() as WalletTopupRequestCloud;
        if (current.status !== 'pending') return false;

        const cleanAdminNote = (
          adminNote ||
          (action === 'approved' ? 'Verified & approved by Super Admin' : 'Declined by Super Admin')
        )
          .trim()
          .slice(0, 500);

        await updateDoc(ref, {
          status: action,
          adminNote: cleanAdminNote,
          reviewedBy: (firebaseUser.email || 'prorider.pk786@gmail.com').slice(0, 180),
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (action === 'approved') {
          await creditUserWalletInFirestore({
            targetUid: current.uid,
            role: current.role,
            amountPkr: current.amountPkr,
            txRef: current.tidRef || cleanId,
            adminNote: cleanAdminNote,
            fallbackEmail: current.userEmail,
          });
        }
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser, creditUserWalletInFirestore]
  );

  const publishAvailableRide = useCallback(
    async (
      booking: any
    ): Promise<{ ok: boolean; reason?: 'unauthenticated' | 'unverified_email' | 'firestore_error'; errorMessage?: string }> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return { ok: false, reason: 'unauthenticated' };
      const cleanId = sanitizeId(String(booking?.id || `BK-${Date.now()}`)).slice(0, 64);
      const path = `available_rides/${cleanId}`;

      // Guard against duplicate/concurrent publish calls owned by the current user
      if (availableRidesRef.current.some((r) => r.id === cleanId && r.passengerId === activeUser.uid)) {
        return { ok: true };
      }
      if (publishingRideIdsRef.current.has(cleanId)) {
        return { ok: true };
      }
      publishingRideIdsRef.current.add(cleanId);

      const fare = Math.max(0, Math.min(10_000_000, Number(booking?.proposed_fare_pkr || booking?.total_bill_pkr) || 500));
      const agreed = Math.max(0, Math.min(10_000_000, Number(booking?.agreed_fare_pkr || fare) || fare));
      const bookingMode = booking?.booking_mode === 'schedule' ? 'schedule' : 'go_now';
      const serviceType = ['pick_and_drop', 'ride_sharing', 'fuel_sharing'].includes(booking?.service_type)
        ? booking.service_type
        : 'pick_and_drop';
      const paymentStatus = booking?.payment_status === 'PAID' ? 'PAID' : 'UNPAID';
      try {
        const rideRef = doc(db, 'available_rides', cleanId);
        // Check if document already exists in Firestore so setDoc never accidentally becomes a disallowed full-doc update
        const existingSnap = await getDoc(rideRef).catch(() => null);
        if (existingSnap && existingSnap.exists()) {
          const existingOwner = String(existingSnap.data()?.passengerId || '');
          return { ok: existingOwner === activeUser.uid };
        }

        const cleanScheduleDays =
          bookingMode === 'go_now'
            ? []
            : Array.isArray(booking?.schedule_days)
            ? booking.schedule_days
                .slice(0, 7)
                .map((d: any) => String(d || '').trim().slice(0, 24))
                .filter(Boolean)
            : [];
        const parsedCreatedMs = parseBookingCreatedMs(booking?.created_at);
        const rawCreatedAt = Number.isFinite(parsedCreatedMs)
          ? new Date(parsedCreatedMs).toISOString()
          : new Date().toISOString();

        await setDoc(rideRef, {
          id: cleanId,
          passengerId: activeUser.uid,
          passengerName:
            String(booking?.passenger_name || activeUser.displayName || 'Passenger')
              .trim()
              .slice(0, 120) || 'Passenger',
          partnerId: null,
          bookingMode,
          serviceType,
          pickupAddress: String(booking?.pickup_address || 'Pickup Point').trim().slice(0, 300) || 'Pickup Point',
          pickupLat: Math.max(-90, Math.min(90, Number(booking?.pickup_lat) || 33.6649)),
          pickupLng: Math.max(-180, Math.min(180, Number(booking?.pickup_lng) || 73.087)),
          dropoffAddress: String(booking?.dropoff_address || 'Drop-off Point').trim().slice(0, 300) || 'Drop-off Point',
          dropoffLat: Math.max(-90, Math.min(90, Number(booking?.dropoff_lat) || 33.7025)),
          dropoffLng: Math.max(-180, Math.min(180, Number(booking?.dropoff_lng) || 72.9785)),
          distanceKm: Math.max(0.1, Math.min(2000, Number(booking?.distance_km) || 10)),
          durationMin: Math.max(0, Math.min(20000, Number(booking?.duration_min) || 15)),
          vehicleCategoryId: String(booking?.vehicle_category_id || 'fleet-economy').trim().slice(0, 64) || 'fleet-economy',
          vehicleCategoryName: String(booking?.vehicle_category_name || 'Economy').trim().slice(0, 100) || 'Economy',
          seatsRequested: Math.max(1, Math.min(30, Number(booking?.seats_requested) || 1)),
          pickupDate: String(booking?.pickup_date || new Date().toISOString().slice(0, 10)).trim().slice(0, 32),
          pickupTime: String(bookingMode === 'go_now' ? 'Immediate' : (booking?.pickup_time || '9:00 AM')).trim().slice(0, 40),
          expectedDropoffDate: String(
            booking?.expected_dropoff_date || booking?.pickup_date || new Date().toISOString().slice(0, 10)
          )
            .trim()
            .slice(0, 32),
          expectedDropoffTime: bookingMode === 'go_now' ? '' : String(booking?.expected_dropoff_time || '').trim().slice(0, 40),
          returnJourney: bookingMode === 'go_now' ? 0 : (booking?.return_journey ? 1 : 0),
          packageId: bookingMode === 'go_now' ? null : (booking?.package_id ? String(booking.package_id).trim().slice(0, 64) : null),
          scheduleDays: cleanScheduleDays,
          notes: String(booking?.notes || '').trim().slice(0, 500),
          proposedFarePkr: fare,
          agreedFarePkr: agreed,
          paymentStatus,
          status: booking?.status === 'negotiating' ? 'negotiating' : 'searching',
          createdAt: rawCreatedAt,
          updatedAt: serverTimestamp(),
        });
        return { ok: true };
      } catch (err: any) {
        console.warn('[PRO RIDER AI] publishAvailableRide failed:', path, err?.code || err?.message || err);
        return {
          ok: false,
          reason: 'firestore_error',
          errorMessage: 'Live sync unavailable',
        };
      } finally {
        publishingRideIdsRef.current.delete(cleanId);
      }
    },
    [firebaseUser]
  );

  const subscribeAvailableRides = useCallback(
    (callback: (rides: AvailableRideCloud[]) => void) => {
      rideSubscribersRef.current.add(callback);
      if (authReady && (firebaseUser || auth.currentUser)) {
        try {
          callback(availableRidesRef.current);
        } catch {
          // ignore
        }
      } else {
        try {
          callback([]);
        } catch {
          // ignore
        }
      }
      return () => {
        rideSubscribersRef.current.delete(callback);
      };
    },
    [authReady, firebaseUser]
  );

  const acceptAvailableRideInFirestore = useCallback(
    async (
      rideId: string,
      partnerInfo: {
        partnerName?: string;
        partnerPhone?: string;
        partnerVehicleName?: string;
        partnerVehicleNumber?: string;
        partnerSelfieUrl?: string;
        agreedFarePkr?: number;
      }
    ): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        const current = snap.data() as AvailableRideCloud;
        if (!['searching', 'negotiating'].includes(current.status) || current.partnerId) {
          return false;
        }
        const agreedFare = Math.max(
          0,
          Math.min(10_000_000, Number(partnerInfo.agreedFarePkr ?? current.proposedFarePkr) || 500)
        );
        const cleanPhone = (partnerInfo.partnerPhone || activeUser.phoneNumber || '').trim().slice(0, 32);
        const rawSelfie = String(partnerInfo.partnerSelfieUrl || activeUser.photoURL || '').trim();
        const cleanSelfieUrl =
          rawSelfie.length > 0 && rawSelfie.length <= 500 && /^(https?:\/\/|\/assets\/)/i.test(rawSelfie)
            ? rawSelfie
            : '';
        const baseAcceptPatch: Record<string, any> = {
          status: 'confirmed',
          partnerId: activeUser.uid,
          partnerName:
            (partnerInfo.partnerName || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          ...(cleanPhone ? { partnerPhone: cleanPhone } : {}),
          partnerVehicleName: (partnerInfo.partnerVehicleName || '').trim().slice(0, 120),
          partnerVehicleNumber: (partnerInfo.partnerVehicleNumber || '').trim().slice(0, 40),
          agreedFarePkr: agreedFare,
          updatedAt: serverTimestamp(),
        };
        try {
          await updateDoc(ref, {
            ...baseAcceptPatch,
            ...(cleanSelfieUrl ? { partnerSelfieUrl: cleanSelfieUrl } : {}),
          });
        } catch (firstErr: any) {
          const firstMsg = String(firstErr?.code || firstErr?.message || '').toLowerCase();
          if (cleanSelfieUrl && (firstMsg.includes('permission') || firstMsg.includes('insufficient'))) {
            console.warn('[PRO RIDER AI] Retrying acceptAvailableRideInFirestore without partnerSelfieUrl:', path);
            await updateDoc(ref, baseAcceptPatch);
          } else {
            throw firstErr;
          }
        }
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const applyToMonthlyRideInFirestore = useCallback(
    async (
      rideId: string,
      partnerInfo: {
        partnerName?: string;
        partnerPhone?: string;
        partnerWhatsapp?: string;
        partnerEmail?: string;
        partnerCity?: string;
        partnerVehicleName?: string;
        partnerVehicleNumber?: string;
        partnerSeatingCapacity?: number;
        proposedFarePkr?: number;
        walletBalanceSnapshotPkr?: number;
        note?: string;
        allowUpdate?: boolean;
      }
    ): Promise<{ ok: boolean; alreadyApplied?: boolean; reason?: string }> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) {
        return { ok: false, reason: 'unauthenticated' };
      }
      const cleanRideId = sanitizeId(rideId);
      const cleanPartnerUid = sanitizeId(activeUser.uid);
      const path = `available_rides/${cleanRideId}/applications/${cleanPartnerUid}`;
      try {
        const rideSnap = await getDoc(doc(db, 'available_rides', cleanRideId));
        if (!rideSnap.exists()) {
          return { ok: false, reason: 'not_found' };
        }
        const rideData = rideSnap.data() as AvailableRideCloud;
        if (!['searching', 'negotiating'].includes(rideData.status) || rideData.partnerId) {
          return { ok: false, reason: 'closed' };
        }
        const appRef = doc(db, 'available_rides', cleanRideId, 'applications', cleanPartnerUid);
        const existingSnap = await getDoc(appRef);
        const proposedFare = Math.max(
          0,
          Math.min(10_000_000, Number(partnerInfo.proposedFarePkr ?? rideData.proposedFarePkr) || 500)
        );
        if (existingSnap.exists()) {
          const existingApp = existingSnap.data() as RideApplicationCloud;
          if (partnerInfo.allowUpdate) {
            const updatedApp: RideApplicationCloud = {
              ...existingApp,
              proposedFarePkr: proposedFare,
              note: (partnerInfo.note || existingApp.note || '').trim().slice(0, 400),
              updatedAt: serverTimestamp(),
            };
            await setDoc(appRef, updatedApp, { merge: true });
            setMyRideAppsMap((prev) => ({
              ...prev,
              [cleanRideId]: { ...updatedApp, createdAt: existingApp.createdAt || new Date().toISOString() },
            }));
            return { ok: true, alreadyApplied: false };
          }
          setMyRideAppsMap((prev) => ({ ...prev, [cleanRideId]: existingApp }));
          return { ok: true, alreadyApplied: true };
        }
        const payload: RideApplicationCloud = {
          id: cleanPartnerUid,
          rideId: cleanRideId,
          passengerId: rideData.passengerId,
          partnerId: cleanPartnerUid,
          partnerName:
            (partnerInfo.partnerName || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          partnerPhone: (partnerInfo.partnerPhone || activeUser.phoneNumber || '').trim().slice(0, 32),
          partnerWhatsapp: (partnerInfo.partnerWhatsapp || partnerInfo.partnerPhone || '').trim().slice(0, 32),
          partnerEmail: (partnerInfo.partnerEmail || activeUser.email || '').trim().slice(0, 180),
          partnerCity: (partnerInfo.partnerCity || 'Islamabad').trim().slice(0, 80),
          partnerVehicleName: (partnerInfo.partnerVehicleName || '').trim().slice(0, 120),
          partnerVehicleNumber: (partnerInfo.partnerVehicleNumber || '').trim().slice(0, 40),
          partnerSeatingCapacity: Math.max(1, Math.min(30, Number(partnerInfo.partnerSeatingCapacity) || 4)),
          proposedFarePkr: proposedFare,
          walletBalanceSnapshotPkr: Math.max(0, Math.min(50_000_000, Number(partnerInfo.walletBalanceSnapshotPkr) || 0)),
          note: (partnerInfo.note || '').trim().slice(0, 400),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(appRef, payload);
        setMyRideAppsMap((prev) => ({
          ...prev,
          [cleanRideId]: { ...payload, createdAt: new Date().toISOString() },
        }));
        return { ok: true, alreadyApplied: false };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser]
  );

  const submitInstantOfferInFirestore = useCallback(
    async (
      rideId: string,
      offerInfo: {
        partnerName?: string;
        partnerPhone?: string;
        partnerVehicleName?: string;
        partnerVehicleNumber?: string;
        amountPkr: number;
        proposedBasePkr?: number;
        message?: string;
      }
    ): Promise<{ ok: boolean; reason?: string }> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) {
        return { ok: false, reason: 'unauthenticated' };
      }
      const cleanRideId = sanitizeId(rideId).slice(0, 64);
      const cleanPartnerUid = sanitizeId(activeUser.uid);
      const path = `available_rides/${cleanRideId}/offers/${cleanPartnerUid}`;
      const amount = Math.max(0, Math.min(10_000_000, Math.round(Number(offerInfo.amountPkr) || 0)));
      if (amount <= 0) return { ok: false, reason: 'invalid_amount' };

      try {
        const rideSnap = await getDoc(doc(db, 'available_rides', cleanRideId));
        if (!rideSnap.exists()) return { ok: false, reason: 'not_found' };
        const rideData = rideSnap.data() as AvailableRideCloud;
        if (
          rideData.bookingMode !== 'go_now' ||
          !['searching', 'negotiating'].includes(String(rideData.status || '')) ||
          rideData.partnerId
        ) {
          return { ok: false, reason: 'unavailable' };
        }

        const offerRef = doc(db, 'available_rides', cleanRideId, 'offers', cleanPartnerUid);
        const existingOffer = await getDoc(offerRef).catch(() => null);
        const cleanMsg = String(offerInfo.message || '').trim().slice(0, 300);

        if (existingOffer && existingOffer.exists()) {
          await updateDoc(offerRef, {
            amountPkr: amount,
            ...(cleanMsg ? { message: cleanMsg } : {}),
            status: 'pending',
            updatedAt: serverTimestamp(),
          });
          return { ok: true };
        }

        const cleanPhone = String(offerInfo.partnerPhone || activeUser.phoneNumber || '').trim().slice(0, 32);
        const cleanVehName = String(offerInfo.partnerVehicleName || '').trim().slice(0, 120);
        const cleanVehNum = String(offerInfo.partnerVehicleNumber || '').trim().slice(0, 40);
        const baseFare = Math.max(
          0,
          Math.min(10_000_000, Math.round(Number(offerInfo.proposedBasePkr ?? rideData.proposedFarePkr) || amount))
        );

        await setDoc(offerRef, {
          id: cleanPartnerUid,
          rideId: cleanRideId,
          passengerId: String(rideData.passengerId),
          partnerId: cleanPartnerUid,
          partnerName:
            String(offerInfo.partnerName || activeUser.displayName || 'Pro Partner')
              .trim()
              .slice(0, 120) || 'Pro Partner',
          ...(cleanPhone ? { partnerPhone: cleanPhone } : {}),
          ...(cleanVehName ? { partnerVehicleName: cleanVehName } : {}),
          ...(cleanVehNum ? { partnerVehicleNumber: cleanVehNum } : {}),
          senderRole: 'partner',
          amountPkr: amount,
          proposedBasePkr: baseFare,
          ...(cleanMsg ? { message: cleanMsg } : {}),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { ok: true };
      } catch (err: any) {
        const msg = String(err?.message || err || '').toLowerCase();
        if (msg.includes('permission') || msg.includes('insufficient')) {
          return { ok: false, reason: 'permission' };
        }
        handleFirestoreError(err, OperationType.WRITE, path);
        return { ok: false, reason: 'error' };
      }
    },
    [firebaseUser]
  );

  const subscribeInstantOffersForRide = useCallback(
    (rideId: string, callback: (offers: InstantOfferCloud[]) => void) => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!authReady || !firestoreOnline || !activeUser || !rideId) {
        callback([]);
        return () => {};
      }
      const cleanRideId = sanitizeId(rideId).slice(0, 64);
      const q = query(
        collection(db, 'available_rides', cleanRideId, 'offers'),
        where('passengerId', '==', activeUser.uid),
        limit(25)
      );
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs
            .map((d) => ({ ...(d.data() as InstantOfferCloud), id: d.data().id || d.id }))
            .sort((a, b) => toIsoTimestamp(b.updatedAt || b.createdAt).localeCompare(toIsoTimestamp(a.updatedAt || a.createdAt)));
          callback(list);
        },
        (err) => {
          if (isFirestoreQuotaOrOfflineError(err)) {
            markFirestoreOffline('unavailable');
          }
          callback([]);
        }
      );
    },
    [authReady, firestoreOnline, firebaseUser]
  );

  const acceptInstantOfferInFirestore = useCallback(
    async (
      rideId: string,
      offer: {
        partnerId: string;
        partnerName?: string;
        partnerPhone?: string;
        partnerVehicleName?: string;
        partnerVehicleNumber?: string;
        partnerSelfieUrl?: string;
        amountPkr: number;
      }
    ): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser || !rideId || !offer.partnerId) return false;
      const cleanRideId = sanitizeId(rideId).slice(0, 64);
      const cleanPartnerId = sanitizeId(offer.partnerId);
      const ridePath = `available_rides/${cleanRideId}`;
      try {
        const rideRef = doc(db, 'available_rides', cleanRideId);
        const rideSnap = await getDoc(rideRef);
        if (!rideSnap.exists()) return false;
        const current = rideSnap.data() as AvailableRideCloud;
        if (current.passengerId !== activeUser.uid) return false;
        if (['completed', 'cancelled'].includes(String(current.status || ''))) return false;

        const agreedFare = Math.max(
          0,
          Math.min(10_000_000, Math.round(Number(offer.amountPkr || current.proposedFarePkr) || 500))
        );
        const cleanPhone = String(offer.partnerPhone || '').trim().slice(0, 32);
        const cleanVehName = String(offer.partnerVehicleName || '').trim().slice(0, 120);
        const cleanVehNum = String(offer.partnerVehicleNumber || '').trim().slice(0, 40);
        const rawSelfie = String(offer.partnerSelfieUrl || '').trim();
        const cleanSelfie =
          rawSelfie.length > 0 && rawSelfie.length <= 500 && /^(https?:\/\/|\/assets\/)/i.test(rawSelfie)
            ? rawSelfie
            : '';

        const offerRef = doc(db, 'available_rides', cleanRideId, 'offers', cleanPartnerId);
        await updateDoc(offerRef, {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        const baseRidePatch: Record<string, any> = {
          status: 'confirmed',
          partnerId: cleanPartnerId,
          partnerName: String(offer.partnerName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          ...(cleanPhone ? { partnerPhone: cleanPhone } : {}),
          ...(cleanVehName ? { partnerVehicleName: cleanVehName } : {}),
          ...(cleanVehNum ? { partnerVehicleNumber: cleanVehNum } : {}),
          agreedFarePkr: agreedFare,
          updatedAt: serverTimestamp(),
        };
        try {
          await updateDoc(rideRef, {
            ...baseRidePatch,
            ...(cleanSelfie ? { partnerSelfieUrl: cleanSelfie } : {}),
          });
        } catch (firstErr: any) {
          const firstMsg = String(firstErr?.code || firstErr?.message || '').toLowerCase();
          if (cleanSelfie && (firstMsg.includes('permission') || firstMsg.includes('insufficient'))) {
            console.warn('[PRO RIDER AI] Retrying acceptInstantOfferInFirestore without partnerSelfieUrl:', ridePath);
            await updateDoc(rideRef, baseRidePatch);
          } else {
            throw firstErr;
          }
        }
        return true;
      } catch (err: any) {
        const errMsg = String(err?.code || err?.message || '').toLowerCase();
        if (errMsg.includes('permission') || errMsg.includes('insufficient')) {
          console.error('[PRO RIDER AI] Firestore permission denied on acceptInstantOffer:', ridePath, err?.code || err?.message);
          return false;
        }
        handleFirestoreError(err, OperationType.UPDATE, ridePath);
        return false;
      }
    },
    [firebaseUser]
  );

  const rejectInstantOfferInFirestore = useCallback(
    async (rideId: string, partnerId: string): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser || !rideId || !partnerId) return false;
      const cleanRideId = sanitizeId(rideId).slice(0, 64);
      const cleanPartnerId = sanitizeId(partnerId);
      const offerPath = `available_rides/${cleanRideId}/offers/${cleanPartnerId}`;
      try {
        const offerRef = doc(db, 'available_rides', cleanRideId, 'offers', cleanPartnerId);
        await updateDoc(offerRef, {
          status: 'rejected',
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, offerPath);
        return false;
      }
    },
    [firebaseUser]
  );

  const updateAvailableRideStatusInFirestore = useCallback(
    async (rideId: string, status: Booking['status']): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        const current = snap.data() as AvailableRideCloud;
        const isSuperAdmin =
          activeUser.email?.toLowerCase() === 'prorider.pk786@gmail.com' && Boolean(activeUser.emailVerified);
        if (!isSuperAdmin && ['completed', 'cancelled'].includes(current.status)) return false;
        await updateDoc(ref, {
          status,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const updateAvailableRidePaymentInFirestore = useCallback(
    async (rideId: string, paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID'): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        await updateDoc(ref, {
          paymentStatus,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const submitAvailableRideRatingInFirestore = useCallback(
    async (rideId: string, rating: number, comment = ''): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      const safeRating = Math.max(1, Math.min(5, Math.round(Number(rating) || 5)));
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        await updateDoc(ref, {
          passengerRating: safeRating,
          ratingComment: comment.trim().slice(0, 400),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const deleteAvailableRideInFirestore = useCallback(
    async (rideId: string): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      try {
        await deleteDoc(doc(db, 'available_rides', cleanId));
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const cancelAvailableRideInFirestore = useCallback(
    async (rideId: string): Promise<boolean> => {
      const cleanId = sanitizeId(rideId);
      // 1. Optimistically update local Firestore state immediately so UI never resurrects the ride
      setMyPassengerRidesRaw((prev) =>
        prev.map((r) => (r.id === cleanId ? { ...r, status: 'cancelled' } : r))
      );
      setAvailableRidesRaw((prev) => prev.filter((r) => r.id !== cleanId));
      setMyPartnerTrips((prev) =>
        prev.map((r) => (r.id === cleanId ? { ...r, status: 'cancelled' } : r))
      );

      // 2. Also update user's synced booking summary document if present (non-blocking)
      const activeUser = firebaseUser || auth.currentUser;
      if (activeUser?.uid) {
        void (async () => {
          try {
            const summaryRef = doc(db, 'users', activeUser.uid, 'bookings', cleanId);
            const summarySnap = await getDoc(summaryRef);
            if (summarySnap.exists()) {
              const currStatus = String(summarySnap.data()?.status || '');
              if (currStatus !== 'cancelled' && currStatus !== 'completed') {
                await updateDoc(summaryRef, {
                  status: 'cancelled',
                  updatedAt: serverTimestamp(),
                });
              }
            }
          } catch {
            // ignore optional summary sync error
          }
        })();
      }

      // 3. Persist cancellation in available_rides with deleteDoc fallback
      try {
        const updated = await updateAvailableRideStatusInFirestore(cleanId, 'cancelled');
        if (updated) return true;
      } catch {
        // Fall through to deleteDoc fallback if rule/schema mismatch blocks update
      }
      return deleteAvailableRideInFirestore(cleanId);
    },
    [firebaseUser, updateAvailableRideStatusInFirestore, deleteAvailableRideInFirestore]
  );

  const adminClearAllRidesInFirestore = useCallback(async (): Promise<number> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return 0;
    }
    try {
      const snap = await getDocs(query(collection(db, 'available_rides'), limit(200)));
      let count = 0;
      await Promise.all(
        snap.docs.map(async (d) => {
          await deleteDoc(d.ref);
          count += 1;
        })
      );
      setAdminAvailableRides([]);
      setAvailableRidesRaw([]);
      setMyPassengerRidesRaw([]);
      setMyPartnerTrips([]);
      return count;
    } catch {
      return 0;
    }
  }, [firebaseUser]);

  const boostAvailableRideFareInFirestore = useCallback(
    async (rideId: string, nextFarePkr: number): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      const safeFare = Math.max(50, Math.min(10_000_000, Math.round(Number(nextFarePkr) || 0)));
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        const current = snap.data() as AvailableRideCloud;
        if (['completed', 'cancelled'].includes(current.status)) return false;
        await updateDoc(ref, {
          proposedFarePkr: safeFare,
          agreedFarePkr: safeFare,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const fetchAllAvailableRidesForAdmin = useCallback(async (): Promise<AvailableRideCloud[]> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    const path = 'available_rides';
    try {
      const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
      let lastCursor: QueryDocumentSnapshot<DocumentData> | null = null;
      const PAGE_SIZE = 250;
      const MAX_PAGES = 8; // Up to 2,000 rides for Admin Console
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const q: Query<DocumentData> = lastCursor
          ? query(collection(db, 'available_rides'), orderBy(documentId()), startAfter(lastCursor), limit(PAGE_SIZE))
          : query(collection(db, 'available_rides'), orderBy(documentId()), limit(PAGE_SIZE));
        const snap: QuerySnapshot<DocumentData> = await getDocs(q);
        allDocs.push(...snap.docs);
        if (snap.docs.length < PAGE_SIZE) break;
        lastCursor = snap.docs[snap.docs.length - 1];
      }
      const baseList = allDocs
        .map((d) => ({ ...(d.data() as AvailableRideCloud), id: d.data().id || d.id }))
        .sort((a, b) => toIsoTimestamp(b.createdAt).localeCompare(toIsoTimestamp(a.createdAt)));
      const openScheduleIds = new Set(
        baseList
          .filter((r) => r.bookingMode === 'schedule' && ['searching', 'negotiating'].includes(r.status))
          .slice(0, 30)
          .map((r) => r.id)
      );
      const withApps = await Promise.all(
        baseList.map(async (ride) => {
          if (!openScheduleIds.has(ride.id)) return ride;
          try {
            const appsSnap = await getDocs(
              query(collection(db, 'available_rides', ride.id, 'applications'), limit(20))
            );
            const apps = appsSnap.docs.map((ad) => ({
              ...(ad.data() as RideApplicationCloud),
              id: ad.data().id || ad.id,
            }));
            return { ...ride, applications: apps };
          } catch {
            return ride;
          }
        })
      );
      setAdminAvailableRides(withApps);
      return withApps;
    } catch (err) {
      if (isFirestoreQuotaOrOfflineError(err)) return [];
      handleFirestoreError(err, OperationType.LIST, path);
      return [];
    }
  }, [firebaseUser]);

  const adminUpdateRideInFirestore = useCallback(
    async (
      rideId: string,
      updates: {
        status?: Booking['status'];
        paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
        partnerId?: string | null;
        partnerName?: string | null;
        partnerPhone?: string | null;
        partnerVehicleName?: string | null;
        partnerVehicleNumber?: string | null;
        agreedFarePkr?: number;
      }
    ): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanId = sanitizeId(rideId);
      const path = `available_rides/${cleanId}`;
      try {
        const ref = doc(db, 'available_rides', cleanId);
        const snap = await getDoc(ref);
        if (!snap.exists()) return false;
        const patch: Record<string, any> = { updatedAt: serverTimestamp() };
        if (updates.status) patch.status = updates.status;
        if (updates.paymentStatus) patch.paymentStatus = updates.paymentStatus;
        if (typeof updates.agreedFarePkr === 'number' && Number.isFinite(updates.agreedFarePkr)) {
          patch.agreedFarePkr = updates.agreedFarePkr;
        }
        if (Object.prototype.hasOwnProperty.call(updates, 'partnerId')) {
          if (!updates.partnerId) {
            patch.partnerId = null;
            patch.partnerName = null;
            patch.partnerPhone = null;
            patch.partnerVehicleName = null;
            patch.partnerVehicleNumber = null;
          } else {
            patch.partnerId = sanitizeId(updates.partnerId);
            if (updates.partnerName !== undefined) patch.partnerName = updates.partnerName || '';
            if (updates.partnerPhone !== undefined) patch.partnerPhone = updates.partnerPhone || '';
            if (updates.partnerVehicleName !== undefined) patch.partnerVehicleName = updates.partnerVehicleName || '';
            if (updates.partnerVehicleNumber !== undefined) patch.partnerVehicleNumber = updates.partnerVehicleNumber || '';
          }
        }
        await updateDoc(ref, patch);
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
        return false;
      }
    },
    [firebaseUser]
  );

  const adminApproveMonthlyPartnerInFirestore = useCallback(
    async (
      rideId: string,
      application: {
        id: string;
        partner_id: string;
        partner_name?: string;
        partner_phone?: string;
        partner_vehicle_name?: string;
        partner_vehicle_number?: string;
        proposed_fare_pkr?: number | null;
      },
      agreedFarePkr?: number
    ): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanRideId = sanitizeId(rideId);
      const targetPartnerUid = sanitizeId(application.partner_id || application.id);
      const path = `available_rides/${cleanRideId}`;
      try {
        const rideRef = doc(db, 'available_rides', cleanRideId);
        const rideSnap = await getDoc(rideRef);
        if (!rideSnap.exists()) return false;
        const currentRide = rideSnap.data() as AvailableRideCloud;
        const agreedFare = Math.max(
          0,
          Math.min(
            10_000_000,
            Number(agreedFarePkr ?? application.proposed_fare_pkr ?? currentRide.proposedFarePkr) || 500
          )
        );
        await updateDoc(rideRef, {
          status: 'confirmed',
          partnerId: targetPartnerUid,
          partnerName: (application.partner_name || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          ...(application.partner_phone ? { partnerPhone: application.partner_phone.trim().slice(0, 32) } : {}),
          partnerVehicleName: (application.partner_vehicle_name || '').trim().slice(0, 120),
          partnerVehicleNumber: (application.partner_vehicle_number || '').trim().slice(0, 40),
          agreedFarePkr: agreedFare,
          updatedAt: serverTimestamp(),
        });

        // Update matching application -> approved, other pending applications -> rejected
        const appsSnap = await getDocs(
          query(collection(db, 'available_rides', cleanRideId, 'applications'), limit(30))
        );
        await Promise.all(
          appsSnap.docs.map(async (d) => {
            const appData = d.data() as RideApplicationCloud;
            const isMatch = d.id === targetPartnerUid || appData.partnerId === application.partner_id;
            if (isMatch) {
              await updateDoc(d.ref, {
                status: 'approved',
                reviewedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else if (appData.status === 'pending') {
              await updateDoc(d.ref, {
                status: 'rejected',
                reviewedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          })
        );
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const adminRejectMonthlyApplicationInFirestore = useCallback(
    async (rideId: string, applicationId: string): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanRideId = sanitizeId(rideId);
      const cleanAppId = sanitizeId(applicationId);
      const path = `available_rides/${cleanRideId}/applications/${cleanAppId}`;
      try {
        const appRef = doc(db, 'available_rides', cleanRideId, 'applications', cleanAppId);
        const appSnap = await getDoc(appRef);
        if (!appSnap.exists()) return false;
        await updateDoc(appRef, {
          status: 'rejected',
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser]
  );

  const subscribeRideAttendance = useCallback(
    (
      rideId: string,
      role: 'passenger' | 'partner' | 'admin',
      onChange: (days: MonthlyAttendanceDay[]) => void
    ) => {
      const cleanRideId = sanitizeId(rideId);
      const emitMerged = (cloudItems?: MonthlyAttendanceDay[]) => {
        const local = readLocalRideAttendance(cleanRideId);
        if (!cloudItems) {
          onChange(local);
          return;
        }
        const map = new Map<number, MonthlyAttendanceDay>();
        for (const item of local) {
          if (item?.dayNumber) map.set(Number(item.dayNumber), item);
        }
        for (const item of cloudItems) {
          if (item?.dayNumber) map.set(Number(item.dayNumber), item);
        }
        const merged = Array.from(map.values()).sort((a, b) => a.dayNumber - b.dayNumber);
        writeLocalRideAttendance(cleanRideId, merged);
        onChange(merged);
      };

      emitMerged();

      const onLocalUpdate = (ev: Event) => {
        const detail = (ev as CustomEvent<{ rideId?: string }>)?.detail;
        if (!detail?.rideId || sanitizeId(detail.rideId) === cleanRideId) {
          onChange(readLocalRideAttendance(cleanRideId));
        }
      };
      window.addEventListener('pr:attendance-updated', onLocalUpdate);

      if (!authReady || !firestoreOnline || !firebaseUser) {
        return () => {
          window.removeEventListener('pr:attendance-updated', onLocalUpdate);
        };
      }

      const isSuperAdmin =
        firebaseUser.email?.toLowerCase() === 'prorider.pk786@gmail.com' && Boolean(firebaseUser.emailVerified);
      const attCol = collection(db, 'available_rides', cleanRideId, 'attendance');
      const attQuery =
        role === 'admin' && isSuperAdmin
          ? query(attCol, limit(35))
          : role === 'partner'
          ? query(attCol, where('partnerId', '==', firebaseUser.uid), limit(35))
          : query(attCol, where('passengerId', '==', firebaseUser.uid), limit(35));

      const unsub = onSnapshot(
        attQuery,
        (snap) => {
          const cloudList: MonthlyAttendanceDay[] = snap.docs.map((d) => {
            const raw = d.data() as any;
            const decodedShifts = decodeShiftNote(raw.note);
            return {
              id: raw.id || d.id,
              rideId: raw.rideId || cleanRideId,
              dayNumber: Number(raw.dayNumber) || 1,
              passengerId: raw.passengerId || '',
              partnerId: raw.partnerId ?? null,
              driverCompleted: Boolean(raw.driverCompleted),
              driverCompletedAt: raw.driverCompletedAt ?? null,
              passengerConfirmed: Boolean(raw.passengerConfirmed),
              passengerConfirmedAt: raw.passengerConfirmedAt ?? null,
              morningDriverAt: raw.morningDriverAt ?? decodedShifts.morningDriverAt,
              morningPassengerAt: raw.morningPassengerAt ?? decodedShifts.morningPassengerAt,
              eveningDriverAt: raw.eveningDriverAt ?? decodedShifts.eveningDriverAt,
              eveningPassengerAt: raw.eveningPassengerAt ?? decodedShifts.eveningPassengerAt,
              adminVerified: Boolean(raw.adminVerified),
              note: raw.note || '',
              updatedByRole: raw.updatedByRole || 'passenger',
              updatedAt: toIsoTimestamp(raw.updatedAt),
            };
          });
          emitMerged(cloudList);
        },
        (err) => {
          if (isFirestoreQuotaOrOfflineError(err)) {
            markFirestoreOffline('unavailable');
            setFirestoreOnline(false);
          }
          // Non-fatal fallback to local cache if ride is not yet synced to Firestore
        }
      );

      return () => {
        window.removeEventListener('pr:attendance-updated', onLocalUpdate);
        unsub();
      };
    },
    [authReady, firestoreOnline, firebaseUser?.uid, firebaseUser?.email, firebaseUser?.emailVerified]
  );

  const toggleRideAttendanceDay = useCallback(
    async (
      booking: Booking,
      dayNumber: number,
      actorRole: 'passenger' | 'partner' | 'admin',
      targetField?: 'driverCompleted' | 'passengerConfirmed' | 'adminVerified'
    ): Promise<MonthlyAttendanceDay[]> => {
      const cleanRideId = sanitizeId(booking.id);
      const dayKey = `day-${String(dayNumber).padStart(2, '0')}`;
      const nowIso = new Date().toISOString();
      const existingList = readLocalRideAttendance(cleanRideId);
      const prevDay = existingList.find((d) => Number(d.dayNumber) === dayNumber);

      const resolvedField: 'driverCompleted' | 'passengerConfirmed' | 'adminVerified' =
        targetField ||
        (actorRole === 'partner'
          ? 'driverCompleted'
          : actorRole === 'passenger'
          ? 'passengerConfirmed'
          : 'adminVerified');

      const nextDriverDone =
        resolvedField === 'driverCompleted' ? !prevDay?.driverCompleted : Boolean(prevDay?.driverCompleted);
      const nextPassengerDone =
        resolvedField === 'passengerConfirmed' ? !prevDay?.passengerConfirmed : Boolean(prevDay?.passengerConfirmed);
      const nextAdminVerified =
        resolvedField === 'adminVerified' ? !prevDay?.adminVerified : Boolean(prevDay?.adminVerified);

      const nextEntry: MonthlyAttendanceDay = {
        id: dayKey,
        rideId: cleanRideId,
        dayNumber,
        passengerId: prevDay?.passengerId || booking.passenger_id || firebaseUser?.uid || 'passenger',
        partnerId: booking.partner_id || prevDay?.partnerId || null,
        driverCompleted: nextDriverDone,
        driverCompletedAt:
          resolvedField === 'driverCompleted'
            ? nextDriverDone
              ? nowIso
              : null
            : prevDay?.driverCompletedAt ?? null,
        passengerConfirmed: nextPassengerDone,
        passengerConfirmedAt:
          resolvedField === 'passengerConfirmed'
            ? nextPassengerDone
              ? nowIso
              : null
            : prevDay?.passengerConfirmedAt ?? null,
        adminVerified: nextAdminVerified,
        note: prevDay?.note || '',
        updatedByRole: actorRole,
        updatedAt: nowIso,
      };

      const nextList = [...existingList.filter((d) => Number(d.dayNumber) !== dayNumber), nextEntry].sort(
        (a, b) => a.dayNumber - b.dayNumber
      );
      writeLocalRideAttendance(cleanRideId, nextList);

      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) {
        return nextList;
      }

      try {
        const rideRef = doc(db, 'available_rides', cleanRideId);
        const rideSnap = await getDoc(rideRef);
        if (!rideSnap.exists()) {
          return nextList;
        }
        const rideData = rideSnap.data() as AvailableRideCloud;
        const attRef = doc(db, 'available_rides', cleanRideId, 'attendance', dayKey);
        const attSnap = await getDoc(attRef);

        const resolvedPassengerId = rideData.passengerId || nextEntry.passengerId;
        const resolvedPartnerId = rideData.partnerId ?? nextEntry.partnerId ?? null;

        if (!attSnap.exists()) {
          await setDoc(attRef, {
            id: dayKey,
            rideId: cleanRideId,
            dayNumber,
            passengerId: resolvedPassengerId,
            ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
            driverCompleted: actorRole === 'passenger' ? false : nextEntry.driverCompleted,
            ...(actorRole !== 'passenger' && nextEntry.driverCompletedAt
              ? { driverCompletedAt: nextEntry.driverCompletedAt }
              : {}),
            passengerConfirmed: actorRole === 'partner' ? false : nextEntry.passengerConfirmed,
            ...(actorRole !== 'partner' && nextEntry.passengerConfirmedAt
              ? { passengerConfirmedAt: nextEntry.passengerConfirmedAt }
              : {}),
            ...(actorRole === 'admin' ? { adminVerified: nextEntry.adminVerified } : {}),
            updatedByRole: actorRole,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingCloud = attSnap.data() as any;
          if (actorRole === 'passenger') {
            const nextVal = !existingCloud.passengerConfirmed;
            await updateDoc(attRef, {
              passengerConfirmed: nextVal,
              passengerConfirmedAt: nextVal ? nowIso : null,
              ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
              updatedByRole: 'passenger',
              updatedAt: serverTimestamp(),
            });
          } else if (actorRole === 'partner') {
            const nextVal = !existingCloud.driverCompleted;
            await updateDoc(attRef, {
              driverCompleted: nextVal,
              driverCompletedAt: nextVal ? nowIso : null,
              ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
              updatedByRole: 'partner',
              updatedAt: serverTimestamp(),
            });
          } else {
            const patch: Record<string, any> = {
              updatedByRole: 'admin',
              updatedAt: serverTimestamp(),
            };
            if (resolvedPartnerId) patch.partnerId = resolvedPartnerId;
            if (resolvedField === 'driverCompleted') {
              const nextVal = !existingCloud.driverCompleted;
              patch.driverCompleted = nextVal;
              patch.driverCompletedAt = nextVal ? nowIso : null;
            } else if (resolvedField === 'passengerConfirmed') {
              const nextVal = !existingCloud.passengerConfirmed;
              patch.passengerConfirmed = nextVal;
              patch.passengerConfirmedAt = nextVal ? nowIso : null;
            } else {
              patch.adminVerified = !existingCloud.adminVerified;
            }
            await updateDoc(attRef, patch);
          }
        }
      } catch {
        // Optimistic local state already persisted safely
      }

      return readLocalRideAttendance(cleanRideId);
    },
    [firebaseUser]
  );

  const recordQrShiftAttendanceDay = useCallback(
    async (
      booking: Booking,
      actorRole: 'passenger' | 'partner',
      shift: AttendanceShift,
      explicitDayNumber?: number
    ): Promise<{ days: MonthlyAttendanceDay[]; dayNumber: number; shift: AttendanceShift }> => {
      const cleanRideId = sanitizeId(booking.id);
      const totalDays = String(booking.package_id || '').toLowerCase().includes('26') ? 26 : 22;
      const existingList = readLocalRideAttendance(cleanRideId);
      const dayNumber =
        explicitDayNumber && explicitDayNumber >= 1 && explicitDayNumber <= totalDays
          ? explicitDayNumber
          : resolveActiveAttendanceDayNumber(existingList, totalDays);
      const dayKey = `day-${String(dayNumber).padStart(2, '0')}`;
      const nowIso = new Date().toISOString();
      const prevDay = existingList.find((d) => Number(d.dayNumber) === dayNumber);
      const prevShifts = decodeShiftNote(prevDay?.note);

      const morningDriverAt =
        actorRole === 'partner' && shift === 'morning'
          ? nowIso
          : prevDay?.morningDriverAt ?? prevShifts.morningDriverAt;
      const morningPassengerAt =
        actorRole === 'passenger' && shift === 'morning'
          ? nowIso
          : prevDay?.morningPassengerAt ?? prevShifts.morningPassengerAt;
      const eveningDriverAt =
        actorRole === 'partner' && shift === 'evening'
          ? nowIso
          : prevDay?.eveningDriverAt ?? prevShifts.eveningDriverAt;
      const eveningPassengerAt =
        actorRole === 'passenger' && shift === 'evening'
          ? nowIso
          : prevDay?.eveningPassengerAt ?? prevShifts.eveningPassengerAt;

      const nextNote = encodeShiftNote({
        morningDriverAt,
        morningPassengerAt,
        eveningDriverAt,
        eveningPassengerAt,
        plainNote: prevShifts.plainNote,
      });

      const nextEntry: MonthlyAttendanceDay = {
        id: dayKey,
        rideId: cleanRideId,
        dayNumber,
        passengerId: prevDay?.passengerId || booking.passenger_id || firebaseUser?.uid || 'passenger',
        partnerId: booking.partner_id || prevDay?.partnerId || null,
        driverCompleted: actorRole === 'partner' ? true : Boolean(prevDay?.driverCompleted),
        driverCompletedAt:
          actorRole === 'partner' ? prevDay?.driverCompletedAt || nowIso : prevDay?.driverCompletedAt ?? null,
        passengerConfirmed: actorRole === 'passenger' ? true : Boolean(prevDay?.passengerConfirmed),
        passengerConfirmedAt:
          actorRole === 'passenger' ? prevDay?.passengerConfirmedAt || nowIso : prevDay?.passengerConfirmedAt ?? null,
        morningDriverAt,
        morningPassengerAt,
        eveningDriverAt,
        eveningPassengerAt,
        adminVerified: Boolean(prevDay?.adminVerified),
        note: nextNote,
        updatedByRole: actorRole,
        updatedAt: nowIso,
      };

      const nextList = [...existingList.filter((d) => Number(d.dayNumber) !== dayNumber), nextEntry].sort(
        (a, b) => a.dayNumber - b.dayNumber
      );
      writeLocalRideAttendance(cleanRideId, nextList);

      const activeUser = firebaseUser || auth.currentUser;
      if (activeUser) {
        try {
          const rideRef = doc(db, 'available_rides', cleanRideId);
          const rideSnap = await getDoc(rideRef);
          if (rideSnap.exists()) {
            const rideData = rideSnap.data() as AvailableRideCloud;
            const attRef = doc(db, 'available_rides', cleanRideId, 'attendance', dayKey);
            const attSnap = await getDoc(attRef);
            const resolvedPassengerId = rideData.passengerId || nextEntry.passengerId;
            const resolvedPartnerId = rideData.partnerId ?? nextEntry.partnerId ?? null;

            if (!attSnap.exists()) {
              await setDoc(attRef, {
                id: dayKey,
                rideId: cleanRideId,
                dayNumber,
                passengerId: resolvedPassengerId,
                ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
                driverCompleted: actorRole === 'partner',
                ...(actorRole === 'partner' ? { driverCompletedAt: nowIso } : {}),
                passengerConfirmed: actorRole === 'passenger',
                ...(actorRole === 'passenger' ? { passengerConfirmedAt: nowIso } : {}),
                note: nextNote,
                updatedByRole: actorRole,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              const existingCloud = attSnap.data() as any;
              const cloudDecoded = decodeShiftNote(existingCloud.note);
              const mergedNote = encodeShiftNote({
                morningDriverAt:
                  actorRole === 'partner' && shift === 'morning'
                    ? nowIso
                    : cloudDecoded.morningDriverAt || morningDriverAt,
                morningPassengerAt:
                  actorRole === 'passenger' && shift === 'morning'
                    ? nowIso
                    : cloudDecoded.morningPassengerAt || morningPassengerAt,
                eveningDriverAt:
                  actorRole === 'partner' && shift === 'evening'
                    ? nowIso
                    : cloudDecoded.eveningDriverAt || eveningDriverAt,
                eveningPassengerAt:
                  actorRole === 'passenger' && shift === 'evening'
                    ? nowIso
                    : cloudDecoded.eveningPassengerAt || eveningPassengerAt,
                plainNote: cloudDecoded.plainNote,
              });

              if (actorRole === 'passenger') {
                await updateDoc(attRef, {
                  passengerConfirmed: true,
                  passengerConfirmedAt: existingCloud.passengerConfirmedAt || nowIso,
                  ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
                  note: mergedNote,
                  updatedByRole: 'passenger',
                  updatedAt: serverTimestamp(),
                });
              } else {
                await updateDoc(attRef, {
                  driverCompleted: true,
                  driverCompletedAt: existingCloud.driverCompletedAt || nowIso,
                  ...(resolvedPartnerId ? { partnerId: resolvedPartnerId } : {}),
                  note: mergedNote,
                  updatedByRole: 'partner',
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        } catch {
          // Local cache already updated safely
        }
      }

      return { days: readLocalRideAttendance(cleanRideId), dayNumber, shift };
    },
    [firebaseUser]
  );

  const updateOnlinePartnerLocationInFirestore = useCallback(
    async (input: {
      displayName: string;
      vehicleName?: string;
      vehicleCategoryId?: string;
      city?: string;
      lat: number;
      lng: number;
      isOnline: boolean;
      instantEnabled: boolean;
      isBusy: boolean;
    }): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const latNum = Number(input.lat);
      const lngNum = Number(input.lng);
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false;
      const uid = sanitizeId(activeUser.uid);
      const payload: Record<string, any> = {
        uid,
        displayName: (input.displayName || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
        lat: Math.max(-90, Math.min(90, latNum)),
        lng: Math.max(-180, Math.min(180, lngNum)),
        isOnline: Boolean(input.isOnline),
        instantEnabled: Boolean(input.instantEnabled),
        isBusy: Boolean(input.isBusy),
        updatedAt: serverTimestamp(),
      };
      if (input.vehicleName?.trim()) payload.vehicleName = input.vehicleName.trim().slice(0, 120);
      if (input.vehicleCategoryId?.trim()) payload.vehicleCategoryId = input.vehicleCategoryId.trim().slice(0, 64);
      if (input.city?.trim()) payload.city = input.city.trim().slice(0, 80);
      try {
        await setDoc(doc(db, 'online_partners', uid), payload);
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const clearOnlinePartnerInFirestore = useCallback(async (): Promise<void> => {
    const activeUser = firebaseUser || auth.currentUser;
    if (!activeUser) return;
    const uid = sanitizeId(activeUser.uid);
    try {
      await deleteDoc(doc(db, 'online_partners', uid));
    } catch {
      // Ignore offline or missing document errors
    }
  }, [firebaseUser]);

  const myPartnerRoutes = React.useMemo(() => {
    if (!firebaseUser?.uid) return [];
    const uid = sanitizeId(firebaseUser.uid);
    return driverRoutes.filter((r) => r.partner_id === uid || r.partner_id === firebaseUser.uid);
  }, [driverRoutes, firebaseUser?.uid]);

  const syncDriverRouteToFirestore = useCallback(
    async (route: DriverRoute): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const routeId = sanitizeId(route.id);
      const partnerId = sanitizeId(activeUser.uid);
      const routeRef = doc(db, 'driver_routes', routeId);
      const cleanStops = (route.stops || []).slice(0, 12).map((s, idx) => ({
        id: String(s.id || `STP-${idx + 1}`).slice(0, 64),
        order: Number(s.order || idx + 1),
        address: String(s.address || '').slice(0, 260),
        lat: Number(s.lat) || 0,
        lng: Number(s.lng) || 0,
        eta_time: String(s.eta_time || '08:30 AM').slice(0, 32),
        return_eta_time: String(s.return_eta_time || '05:30 PM').slice(0, 32),
        km_from_start: Number(s.km_from_start || 0),
        is_auto_detected: Boolean(s.is_auto_detected),
      }));
      const cleanSeats = (route.seats || []).slice(0, 28).map((s) => ({
        seat_number: Number(s.seat_number),
        label: String(s.label || `Seat ${s.seat_number}`).slice(0, 40),
        row_position: s.row_position || 'rear',
        status: s.status === 'booked' ? 'booked' : 'available',
        gender: s.status === 'booked' ? (s.gender === 'ladies' ? 'ladies' : 'gents') : null,
        passenger_id: s.passenger_id || null,
        passenger_name: s.passenger_name ? String(s.passenger_name).slice(0, 80) : null,
        booking_id: s.booking_id || null,
        seat_booking_id: s.seat_booking_id || null,
        manual_override: Boolean(s.manual_override),
      }));
      const polySample = Array.isArray(route.route_polyline) ? route.route_polyline.slice(0, 180) : [];
      const polyJson = JSON.stringify(polySample).slice(0, 15500);

      try {
        const existingSnap = await getDoc(routeRef);
        const payload: Record<string, any> = {
          id: routeId,
          partnerId,
          partnerName: (route.partner_name || activeUser.displayName || 'Pro Partner').trim().slice(0, 120) || 'Pro Partner',
          ...(route.partner_avatar_url ? { partnerAvatarUrl: String(route.partner_avatar_url).slice(0, 500) } : {}),
          ...(route.partner_verification_status ? { partnerVerificationStatus: String(route.partner_verification_status).slice(0, 40) } : {}),
          title: (route.title || 'Daily Commute Route').trim().slice(0, 140),
          serviceTypes: (Array.isArray(route.service_types) && route.service_types.length > 0 ? route.service_types : ['pick_and_drop']).slice(0, 3),
          startAddress: String(route.start_address || '').trim().slice(0, 300) || 'Pickup',
          startLat: Math.max(-90, Math.min(90, Number(route.start_lat) || 33.6649)),
          startLng: Math.max(-180, Math.min(180, Number(route.start_lng) || 73.087)),
          endAddress: String(route.end_address || '').trim().slice(0, 300) || 'Drop-off',
          endLat: Math.max(-90, Math.min(90, Number(route.end_lat) || 33.7025)),
          endLng: Math.max(-180, Math.min(180, Number(route.end_lng) || 72.9785)),
          leaveHomeTime: String(route.leave_home_time || '08:30 AM').slice(0, 32),
          pickupFirstTime: String(route.pickup_first_time || route.leave_home_time || '08:30 AM').slice(0, 32),
          endArrivalTime: String(route.end_arrival_time || '09:30 AM').slice(0, 32),
          returnDepartureTime: String(route.return_departure_time || '05:30 PM').slice(0, 32),
          returnArrivalTime: String(route.return_arrival_time || '06:30 PM').slice(0, 32),
          isRoundTrip: Boolean(route.is_round_trip),
          scheduleDays: (Array.isArray(route.schedule_days) ? route.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']).slice(0, 7),
          packageDays: Math.max(1, Math.min(31, Number(route.package_days) || 22)),
          totalDistanceKm: Math.max(0, Math.min(2000, Number(route.total_distance_km) || 0)),
          estimatedDurationMin: Math.max(0, Math.min(20000, Number(route.estimated_duration_min) || 0)),
          vehicleCategoryId: String(route.vehicle_category_id || 'fleet-comfort').slice(0, 64),
          vehicleName: String(route.vehicle_name || 'Verified Car').slice(0, 120),
          vehicleNumber: String(route.vehicle_number || '').slice(0, 40),
          ...(route.vehicle_amenities
            ? {
                vehicleAmenities: {
                  ac: Boolean(route.vehicle_amenities.ac),
                  smoking: route.vehicle_amenities.smoking === 'allowed' ? 'allowed' : 'no_smoking',
                  music: Boolean(route.vehicle_amenities.music),
                  ladies_friendly: Boolean(route.vehicle_amenities.ladies_friendly),
                  luggage: Boolean(route.vehicle_amenities.luggage),
                  charger: Boolean(route.vehicle_amenities.charger),
                  custom_offer: String(route.vehicle_amenities.custom_offer || '').trim().slice(0, 120),
                },
              }
            : {}),
          totalSeats: Math.max(1, Math.min(28, Number(route.total_seats) || cleanSeats.length || 4)),
          ratePerKmPkr: Math.max(0, Math.min(10000, Number(route.rate_per_km_pkr) || 30)),
          stops: cleanStops,
          seats: cleanSeats,
          routePolylineJson: polyJson,
          isActive: route.is_active !== false,
          createdAt: existingSnap.exists() && existingSnap.data()?.createdAt ? existingSnap.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(routeRef, payload);
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const toggleDriverRouteSeatInFirestore = useCallback(
    async (routeId: string, seats: DriverRouteSeat[]): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      const cleanRouteId = sanitizeId(routeId);
      const cleanSeats = (seats || []).slice(0, 28).map((s) => ({
        seat_number: Number(s.seat_number),
        label: String(s.label || `Seat ${s.seat_number}`).slice(0, 40),
        row_position: s.row_position || 'rear',
        status: s.status === 'booked' ? 'booked' : 'available',
        gender: s.status === 'booked' ? (s.gender === 'ladies' ? 'ladies' : 'gents') : null,
        passenger_id: s.passenger_id || null,
        passenger_name: s.passenger_name ? String(s.passenger_name).slice(0, 80) : null,
        booking_id: s.booking_id || null,
        seat_booking_id: s.seat_booking_id || null,
        manual_override: Boolean(s.manual_override),
      }));
      try {
        await updateDoc(doc(db, 'driver_routes', cleanRouteId), {
          seats: cleanSeats,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const toggleDriverRouteActiveInFirestore = useCallback(
    async (routeId: string, isActive: boolean): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      try {
        await updateDoc(doc(db, 'driver_routes', sanitizeId(routeId)), {
          isActive: Boolean(isActive),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const deleteDriverRouteFromFirestore = useCallback(
    async (routeId: string): Promise<boolean> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) return false;
      try {
        await deleteDoc(doc(db, 'driver_routes', sanitizeId(routeId)));
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const bookDriverRouteSeatsInFirestore = useCallback(
    async (input: {
      routeId: string;
      seatNumbers: number[];
      passengerGender: SeatGender;
      passengerName: string;
      passengerPhone?: string;
      serviceType?: 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';
      pickupAddress?: string;
      dropoffAddress?: string;
      matchedPickupStop?: string;
      matchedDropoffStop?: string;
      pickupEta?: string;
      dropoffEta?: string;
      totalFarePkr: number;
      companyPaidPkr: number;
      driverRemainingPkr: number;
      paymentPlan: 'company_10pct' | 'full_wallet';
      paymentMethod?: 'wallet' | 'jazzcash' | 'easypaisa' | 'bank_transfer';
      tidRef?: string;
      seatBookingId?: string;
    }): Promise<{ ok: boolean; reason?: string }> => {
      const activeUser = firebaseUser || auth.currentUser;
      if (!activeUser) {
        return { ok: false, reason: 'not_verified' };
      }
      const cleanRouteId = sanitizeId(input.routeId);
      const bookingDocId = sanitizeId(input.seatBookingId || `RSB-${Date.now()}`);
      const routeRef = doc(db, 'driver_routes', cleanRouteId);
      const seatBookingRef = doc(db, 'driver_routes', cleanRouteId, 'seat_bookings', bookingDocId);

      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(routeRef);
          if (!snap.exists()) {
            throw new Error('Route is currently unavailable');
          }
          const data = snap.data() as any;
          if (data.isActive === false) {
            throw new Error('Route paused by driver');
          }
          const seats: DriverRouteSeat[] = Array.isArray(data.seats) ? [...data.seats] : [];
          for (const seatNum of input.seatNumbers) {
            const idx = seats.findIndex((s) => Number(s.seat_number) === Number(seatNum));
            if (idx === -1) throw new Error(`Seat ${seatNum} not found`);
            if (seats[idx].status === 'booked') throw new Error(`Seat ${seatNum} is already booked`);
            seats[idx] = {
              ...seats[idx],
              status: 'booked',
              gender: input.passengerGender,
              passenger_id: activeUser.uid,
              passenger_name: input.passengerName.trim().slice(0, 80) || 'Passenger',
              seat_booking_id: bookingDocId,
              manual_override: false,
            };
          }
          tx.update(routeRef, {
            seats,
            updatedAt: serverTimestamp(),
          });
          tx.set(seatBookingRef, {
            id: bookingDocId,
            routeId: cleanRouteId,
            partnerId: String(data.partnerId),
            passengerId: activeUser.uid,
            passengerName: input.passengerName.trim().slice(0, 120) || 'Passenger',
            ...(input.passengerPhone ? { passengerPhone: String(input.passengerPhone).slice(0, 32) } : {}),
            passengerGender: input.passengerGender,
            seatNumbers: input.seatNumbers,
            serviceType: input.serviceType || 'pick_and_drop',
            pickupAddress: String(input.pickupAddress || '').slice(0, 300),
            dropoffAddress: String(input.dropoffAddress || '').slice(0, 300),
            matchedPickupStop: String(input.matchedPickupStop || '').slice(0, 300),
            matchedDropoffStop: String(input.matchedDropoffStop || '').slice(0, 300),
            pickupEta: String(input.pickupEta || '').slice(0, 32),
            dropoffEta: String(input.dropoffEta || '').slice(0, 32),
            totalFarePkr: Number(input.totalFarePkr) || 0,
            companyPaidPkr: Number(input.companyPaidPkr) || 0,
            driverRemainingPkr: Number(input.driverRemainingPkr) || 0,
            paymentPlan: input.paymentPlan,
            paymentMethod: input.paymentMethod || 'wallet',
            ...(input.tidRef ? { tidRef: String(input.tidRef).slice(0, 80) } : {}),
            status: 'confirmed',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        return { ok: true };
      } catch (err: any) {
        return { ok: false, reason: err?.message || 'sync_failed' };
      }
    },
    [firebaseUser]
  );

  const fetchPublicLayoutConfigFromFirestore = useCallback(async (): Promise<PublicLayoutConfigCloud | null> => {
    try {
      const snap = await getDoc(doc(db, 'app_config', 'public_layout'));
      if (!snap.exists()) return null;
      return snap.data() as PublicLayoutConfigCloud;
    } catch {
      return null;
    }
  }, []);

  const savePublicLayoutConfigToFirestore = useCallback(
    async (input: {
      themeId: string;
      homeLayout: string;
      authLayout: string;
      forceGlobal: boolean;
      clientUpdatedAtMs: number;
      uiControls: UiControlsConfig;
    }): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      try {
        // Strip potentially oversized inline image URLs if needed; keep compact keys for Firestore map
        const cleanControls: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(input.uiControls || {})) {
          if (v !== undefined) {
            if (typeof v === 'string' && v.length > 150000) {
              cleanControls[k] = '';
            } else {
              cleanControls[k] = v;
            }
          }
        }
        await setDoc(doc(db, 'app_config', 'public_layout'), {
          id: 'public_layout',
          themeId: String(input.themeId || 'classic-ivory').slice(0, 40),
          homeLayout: String(input.homeLayout || 'sovereign').slice(0, 40),
          authLayout: String(input.authLayout || 'hero-sheet').slice(0, 40),
          forceGlobal: Boolean(input.forceGlobal),
          clientUpdatedAtMs: Number(input.clientUpdatedAtMs) || Date.now(),
          uiControls: cleanControls,
          updatedBy: String(firebaseUser.email || 'admin').slice(0, 180),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const saveAdminAiTogglesToFirestore = useCallback(
    async (toggles: {
      masterEnabled: boolean;
      collectRides: boolean;
      collectFinance: boolean;
      collectPartners: boolean;
      collectPassengers: boolean;
      collectFleetZones: boolean;
      collectSupportSafety: boolean;
      verbalMemoryEnabled: boolean;
      autoSpeakResponses: boolean;
    }): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      try {
        await setDoc(doc(db, 'admin_ai_vault', 'config'), {
          id: 'config',
          masterEnabled: Boolean(toggles.masterEnabled),
          collectRides: Boolean(toggles.collectRides),
          collectFinance: Boolean(toggles.collectFinance),
          collectPartners: Boolean(toggles.collectPartners),
          collectPassengers: Boolean(toggles.collectPassengers),
          collectFleetZones: Boolean(toggles.collectFleetZones),
          collectSupportSafety: Boolean(toggles.collectSupportSafety),
          verbalMemoryEnabled: Boolean(toggles.verbalMemoryEnabled),
          autoSpeakResponses: Boolean(toggles.autoSpeakResponses),
          updatedBy: String(firebaseUser.email || 'admin').slice(0, 180),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const fetchAdminAiTogglesFromFirestore = useCallback(async (): Promise<Record<string, boolean> | null> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return null;
    }
    try {
      const snap = await getDoc(doc(db, 'admin_ai_vault', 'config'));
      if (!snap.exists()) return null;
      return snap.data() as Record<string, boolean>;
    } catch {
      return null;
    }
  }, [firebaseUser]);

  const saveAdminAiRecordToFirestore = useCallback(
    async (record: {
      id: string;
      kind: 'snapshot' | 'memory' | 'briefing';
      category: string;
      title: string;
      summary: string;
      spokenSummary?: string;
      payloadJson?: string;
      storageLocation: string;
      targetTab: string;
      createdBy?: string;
    }): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanId = sanitizeId(record.id).slice(0, 64);
      try {
        await setDoc(doc(db, 'admin_ai_records', cleanId), {
          id: cleanId,
          kind: record.kind,
          category: String(record.category || 'general').slice(0, 200),
          title: String(record.title || 'Saved Record').slice(0, 200),
          summary: String(record.summary || '').slice(0, 6000),
          spokenSummary: String(record.spokenSummary || record.summary || '').slice(0, 2000),
          payloadJson: String(record.payloadJson || '{}').slice(0, 20000),
          storageLocation: String(record.storageLocation || 'Admin AI & Vault → Saved Archive').slice(0, 200),
          targetTab: String(record.targetTab || 'ai_assistant').slice(0, 40),
          createdBy: String(record.createdBy || firebaseUser.email || 'Super Admin').slice(0, 180),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const fetchAdminAiRecordsFromFirestore = useCallback(async (): Promise<Array<any>> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'admin_ai_records'), orderBy('createdAt', 'desc'), limit(60))
      );
      return snap.docs.map((d) => {
        const data = d.data();
        return {
          ...data,
          id: data.id || d.id,
          createdAt: toIsoTimestamp(data.createdAt),
        };
      });
    } catch {
      return [];
    }
  }, [firebaseUser]);

  const deleteAdminAiRecordFromFirestore = useCallback(
    async (recordId: string): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      try {
        await deleteDoc(doc(db, 'admin_ai_records', sanitizeId(recordId).slice(0, 64)));
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const fetchAllSponsoredAdsForAdmin = useCallback(async (): Promise<SponsoredAd[]> => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return [];
    }
    try {
      const snap = await getDocs(query(collection(db, 'sponsored_ads'), limit(50)));
      return snap.docs
        .map((d) => mapFirestoreAdDoc(d.id, d.data() as Record<string, any>))
        .sort((a, b) => (a.sort_order - b.sort_order) || (b.created_at || '').localeCompare(a.created_at || ''));
    } catch {
      return [];
    }
  }, [firebaseUser]);

  const saveSponsoredAdToFirestore = useCallback(
    async (ad: SponsoredAd): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      const cleanId = sanitizeId(ad.id).slice(0, 64);
      const ref = doc(db, 'sponsored_ads', cleanId);
      try {
        const safeImage = await shrinkDataUrlForFirestore(String(ad.image_url || '').trim(), 210_000);
        const existingSnap = await getDoc(ref).catch(() => null);
        const existingCreatedAt = existingSnap && existingSnap.exists() ? existingSnap.data()?.createdAt : null;
        await setDoc(ref, {
          id: cleanId,
          companyName: String(ad.company_name || '').trim().slice(0, 80),
          headline: String(ad.headline || '').trim().slice(0, 100),
          description: String(ad.description || '').trim().slice(0, 240),
          imageUrl: safeImage.slice(0, 220000),
          ctaLabel: String(ad.cta_label || 'View Offer').trim().slice(0, 36),
          ctaType: ad.cta_type === 'phone' || ad.cta_type === 'url' ? ad.cta_type : 'whatsapp',
          ctaValue: String(ad.cta_value || '').trim().slice(0, 240),
          targetCity: String(ad.target_city || 'All Pakistan').trim().slice(0, 60),
          displayPlacement:
            ad.display_placement === 'landing' || ad.display_placement === 'both'
              ? ad.display_placement
              : 'slider',
          accentTone:
            ad.accent_tone === 'emerald' || ad.accent_tone === 'blue' || ad.accent_tone === 'obsidian'
              ? ad.accent_tone
              : 'gold',
          targetAudience:
            ad.target_audience === 'partner' || ad.target_audience === 'both'
              ? ad.target_audience
              : 'passenger',
          cardShape:
            ad.card_shape === 'box' || ad.card_shape === 'tall'
              ? ad.card_shape
              : 'standard',
          durationDays: Math.min(365, Math.max(1, Math.round(Number(ad.duration_days) || 30))),
          expiresAt: String(ad.expires_at || '').slice(0, 40),
          isActive: Number(ad.is_active) !== 0,
          sortOrder: Math.min(10000, Math.max(0, Math.round(Number(ad.sort_order) || 0))),
          createdBy: String(ad.created_by || firebaseUser.email || 'prorider.pk786@gmail.com').slice(0, 180),
          createdAt: existingCreatedAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  const deleteSponsoredAdFromFirestore = useCallback(
    async (adId: string): Promise<boolean> => {
      if (
        !firebaseUser ||
        !firebaseUser.emailVerified ||
        firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return false;
      }
      try {
        await deleteDoc(doc(db, 'sponsored_ads', sanitizeId(adId).slice(0, 64)));
        return true;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authReady,
        firestoreOnline,
        redirectAuthUser,
        redirectError,
        clearRedirectState,
        savedPlaces,
        aiThreads,
        signInWithGooglePopup,
        signInAdminWithGooglePopup,
        signInWithFacebookPopup,
        registerWithFirebaseEmail,
        signInWithFirebaseEmail,
        resendFirebaseEmailVerification,
        reloadFirebaseUser,
        sendFirebasePasswordReset,
        sendFirebasePhoneOtp,
        confirmFirebasePhoneOtp,
        ensureFirebaseCloudSession,
        signOutFirebase,
        savePlace,
        removeSavedPlace,
        createAiThread,
        saveAiMessage,
        fetchThreadMessages,
        syncBookingSummary,
        syncPartnerApplication,
        syncPartnerDocument,
        fetchMyPartnerApplication,
        fetchAllPartnerApplicationsForAdmin,
        fetchPartnerDocumentsForAdmin,
        reviewPartnerApplicationInFirestore,
        myPartnerAppCloud,
        partnerCloudReady,
        myPartnerDocsCloud,
        myWalletCloud,
        myTopupRequestsCloud,
        submitWalletTopupRequestInFirestore,
        fetchAllWalletTopupsForAdmin,
        fetchAllWalletsForAdmin,
        reviewWalletTopupRequestInFirestore,
        creditUserWalletInFirestore,
        sendWalletReceiptNoteInFirestore,
        availableRides,
        myPartnerTrips,
        myPassengerRides,
        adminAvailableRides,
        ridesSyncReady,
        publishAvailableRide,
        subscribeAvailableRides,
        acceptAvailableRideInFirestore,
        applyToMonthlyRideInFirestore,
        submitInstantOfferInFirestore,
        subscribeInstantOffersForRide,
        acceptInstantOfferInFirestore,
        rejectInstantOfferInFirestore,
        updateAvailableRideStatusInFirestore,
        updateAvailableRidePaymentInFirestore,
        submitAvailableRideRatingInFirestore,
        cancelAvailableRideInFirestore,
        deleteAvailableRideInFirestore,
        adminClearAllRidesInFirestore,
        boostAvailableRideFareInFirestore,
        fetchAllAvailableRidesForAdmin,
        adminUpdateRideInFirestore,
        adminApproveMonthlyPartnerInFirestore,
        adminRejectMonthlyApplicationInFirestore,
        subscribeRideAttendance,
        toggleRideAttendanceDay,
        recordQrShiftAttendanceDay,
        onlinePartners,
        allPartnerLocationsCloud,
        onlinePartnersMap,
        updateOnlinePartnerLocationInFirestore,
        clearOnlinePartnerInFirestore,
        driverRoutes,
        myPartnerRoutes,
        driverRoutesSyncReady,
        syncDriverRouteToFirestore,
        toggleDriverRouteSeatInFirestore,
        toggleDriverRouteActiveInFirestore,
        deleteDriverRouteFromFirestore,
        bookDriverRouteSeatsInFirestore,
        savePublicLayoutConfigToFirestore,
        fetchPublicLayoutConfigFromFirestore,
        saveAdminAiTogglesToFirestore,
        fetchAdminAiTogglesFromFirestore,
        saveAdminAiRecordToFirestore,
        fetchAdminAiRecordsFromFirestore,
        deleteAdminAiRecordFromFirestore,
        sponsoredAdsCloud,
        sponsoredAdsSyncReady,
        fetchAllSponsoredAdsForAdmin,
        saveSponsoredAdToFirestore,
        deleteSponsoredAdFromFirestore,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
