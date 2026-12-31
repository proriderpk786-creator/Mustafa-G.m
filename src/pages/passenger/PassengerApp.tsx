import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  CalendarCheck,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  Globe,
  HelpCircle,
  History,
  Home,
  Info,
  LogOut,
  MapPin,
  Menu,
  Package,
  PhoneCall,
  Route as RouteIcon,
  ShieldCheck,
  ScanLine,
  ScanQrCode,
  Settings,
  Star,
  User as UserIcon,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { BrandLogo, LanguageToggle, LuxuryMonogram, PWAInstallButton } from '../../components/BrandMark';
import { DrawerBellPicker, DrawerSubPageContent, type DrawerPageId } from '../../components/DrawerSubScreens';
import { ProRiderAiCopilot } from '../../components/ProRiderAiCopilot';
import { QrScannerModal } from '../../components/QrScannerModal';
import {
  detectExplicitCityZonesInQuery,
  findCityZoneForCoords,
  isInsidePakistanCoords,
  isPointInsideCityZone,
  resolveEffectiveCityLock,
} from '../../utils/pakistanGeo';
import { MandatoryContactModal } from '../../components/MandatoryContactModal';
import { hasValidContactNumbers } from '../../utils/phonePrivacy';
import { useLiveRoadDistance } from '../../hooks/useLiveRoadDistance';
import {
  computeVoiceEstimate,
  extractFrequentDailyRoutes,
  fetchRoadRoute,
  getCurrentGpsPosition,
  getStoredLastGpsCoords,
  haversineDistanceKm,
  isGpsPickupAlias,
  matchFleetCategory,
  normalizePakistanPlaceQuery,
  resolvePakistanPlaceQuery,
  resolvePickupPoint,
  reverseGeocodeCoordinates,
  type AiUiActionDetail,
  type VoicePreparedRideDraft,
} from '../../utils/voiceAgentActions';
import {
  calculateMonthlyScheduleFare,
  getMonthlyScheduleMinFloorPkr,
  PICK_AND_DROP_MIN_MONTHLY_FARE_PKR,
} from '../../utils/scheduledFarePricing';
import { resolveInstantVehicleCommissionPct } from '../../utils/fleetCategory';
import { getThemeVisualPalette } from '../../utils/themePalette';
import { switchToPortal, useInAppBackHandler } from '../../utils/inAppHistory';
import {
  mapAvailableRideToBooking,
  useFirebase,
  type WalletTopupRequestCloud,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { t, tr } from '../../i18n/translations';
import {
  getLocalCancellationMeta,
  isBookingCancelledLocally,
  markBookingCancelledLocally,
} from '../../utils/localRideCancel';
import type {
  AppNotification,
  Booking,
  DemandMapData,
  Language,
  MapPoint,
  PublicConfig,
  PublicDriverQrBio,
  SupportTicket,
  User,
  WalletTransaction,
} from '../../types';
import {
  ApiRequestError,
  apiRequest,
  buildApiUrl,
  getRoleToken,
  getStoredRoleUser,
  getUnifiedSessionUser,
  isBackendOfflineError,
  isExplicitlyLoggedOut,
  isLocalOnlySessionToken,
  isNotFoundOrOfflineError,
  isSessionRejectedError,
  purgeNonMatchingRoleStorage,
  refreshSessionTokenFromFirebase,
  resolveStorageUid,
  setExplicitLogout,
  setLastActivePortal,
  setRoleToken,
  setStoredRoleUser,
  useRoleWebSocket,
} from '../../utils/api';
import {
  getSavedRideBellSound,
  playNotificationBell,
  playRideBell,
  RIDE_BELL_OPTIONS,
  saveRideBellSound,
  sendRideBrowserNotification,
  stopRideBell,
  unlockRideBellAudio,
  type RideBellSoundId,
} from '../../utils/rideBell';
import { subscribeBrowserWebPush } from '../../utils/webPushClient';
import {
  extractValidGpsCoord,
  isBookingActiveOnDashboard,
  isPassengerRideRetentionExpired,
} from '../../utils/bookingExpiry';
import { PassengerAuth } from './PassengerAuth';
import { PassengerBookingFlow } from './PassengerBookingFlow';
import {
  isActiveBookingStatus,
  NotificationsView,
  PassengerBookingsView,
  PassengerProfileView,
  PassengerWalletView,
  SupportView,
} from './PassengerSecondaryViews';

type PassengerTab = 'home' | 'bookings' | 'wallet' | 'notifications' | 'support' | 'profile';

const getLocalPassengerBookingsKey = (uid: string) => `pr_local_bookings_passenger_${uid}`;

function readLocalPassengerBookings(
  activeUid?: string | null,
  extraAllowedIds: Array<string | undefined | null> = []
): Booking[] {
  const validIds = [activeUid, ...extraAllowedIds]
    .map((v) => String(v || '').trim())
    .filter((v) => Boolean(v) && v !== 'guest' && v !== 'local-passenger');
  if (validIds.length === 0) return [];

  const candidateKeys = Array.from(new Set(validIds.map((id) => getLocalPassengerBookingsKey(id))));
  const allowedOwnerIds = new Set(validIds);
  const merged = new Map<string, Booking>();
  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const b of parsed as Booking[]) {
        if (!b || !b.id) continue;
        if (isPassengerRideRetentionExpired(b)) continue;
        if (b.passenger_id && !allowedOwnerIds.has(b.passenger_id)) {
          continue;
        }
        if (!merged.has(b.id)) {
          merged.set(b.id, b);
        }
      }
    } catch {
      // ignore malformed storage entry
    }
  }
  return Array.from(merged.values()).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

function saveLocalPassengerBooking(booking: Booking, activeUid?: string | null) {
  const uid = String(activeUid || booking.passenger_id || '').trim();
  if (!uid || uid === 'guest' || uid === 'local-passenger') return;
  try {
    const cancelMeta = isBookingCancelledLocally(booking.id) ? getLocalCancellationMeta(booking.id) : null;
    const safeBooking: Booking = cancelMeta
      ? {
          ...booking,
          status: 'cancelled',
          cancelled_by_role: booking.cancelled_by_role || 'passenger',
          cancellation_reason: cancelMeta.reasonText || cancelMeta.reasonCode || booking.cancellation_reason || '',
          cancellation_penalty_pkr: cancelMeta.penaltyPkr || booking.cancellation_penalty_pkr || 0,
        }
      : booking;
    const key = getLocalPassengerBookingsKey(uid);
    const raw = localStorage.getItem(key);
    const existing = raw ? (JSON.parse(raw) as Booking[]) : [];
    const filtered = (Array.isArray(existing) ? existing : []).filter(
      (item) => item?.id && item.id !== safeBooking.id && !isPassengerRideRetentionExpired(item)
    );
    const nextList = isPassengerRideRetentionExpired(safeBooking) ? filtered : [safeBooking, ...filtered];
    localStorage.setItem(key, JSON.stringify(nextList.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
}

function purgePassengerNonMatchingState(
  activeUid?: string | null,
  extraAllowedIds: Array<string | null | undefined> = []
) {
  if (!activeUid) return;
  const allowed = new Set(
    [activeUid, ...extraAllowedIds]
      .map((v) => String(v || '').trim())
      .filter((v) => Boolean(v) && v !== 'guest' && v !== 'local-passenger')
  );
  if (allowed.size === 0) return;

  purgeNonMatchingRoleStorage('passenger', activeUid, Array.from(allowed));
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key === 'pr_local_bookings_passenger_guest' ||
        key === 'pr_local_bookings_passenger_local-passenger'
      ) {
        keysToRemove.push(key);
        continue;
      }
      if (key.startsWith('pr_local_bookings_passenger_')) {
        const suffix = key.slice('pr_local_bookings_passenger_'.length);
        if (!allowed.has(suffix)) {
          keysToRemove.push(key);
        }
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

function mergePassengerWalletTransactions(
  serverTxs: WalletTransaction[],
  cloudTopups: WalletTopupRequestCloud[]
): WalletTransaction[] {
  const map = new Map<string, WalletTransaction>();
  for (const tx of serverTxs || []) {
    if (tx?.id) map.set(tx.id, tx);
  }
  for (const r of cloudTopups || []) {
    if (!r || r.role !== 'passenger') continue;
    const mappedStatus: WalletTransaction['status'] =
      r.status === 'approved' ? 'confirmed' : r.status === 'rejected' ? 'rejected' : 'pending';
    const createdIso =
      typeof r.createdAt?.toDate === 'function'
        ? r.createdAt.toDate().toISOString()
        : typeof r.createdAt === 'string'
        ? r.createdAt
        : new Date().toISOString();
    const existing =
      map.get(r.id) ||
      Array.from(map.values()).find((tItem) => tItem.tid_ref && r.tidRef && tItem.tid_ref === r.tidRef);
    if (existing) {
      map.set(existing.id, {
        ...existing,
        status: existing.status === 'confirmed' || mappedStatus === 'confirmed' ? 'confirmed' : mappedStatus,
        admin_note: existing.admin_note || r.adminNote,
        tid_ref: existing.tid_ref || r.tidRef,
        proof_data_url: existing.proof_data_url || r.proofDataUrl,
      });
    } else {
      map.set(r.id, {
        id: r.id,
        tx_ref: r.tidRef || r.id,
        user_id: r.uid,
        role: 'passenger',
        booking_id: null,
        type: 'credit',
        amount_pkr: Number(r.amountPkr || 0),
        payment_method: r.method,
        status: mappedStatus,
        description: r.note
          ? `Top-up via ${r.method.toUpperCase()} (TID: ${r.tidRef}) — ${r.note}`
          : `Top-up via ${r.method.toUpperCase()} (TID: ${r.tidRef})`,
        tid_ref: r.tidRef,
        proof_data_url: r.proofDataUrl,
        admin_note: r.adminNote,
        reviewed_by: r.reviewedBy,
        created_at: createdIso,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

interface PassengerAppProps {
  config: PublicConfig | null;
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const PassengerApp: React.FC<PassengerAppProps> = ({
  config,
  lang,
  onChangeLang,
  onNavigate,
}) => {
  const { themeId, isDark, uiControls, passengerHomeStyle } = useTheme();
  const themePalette = useMemo(() => getThemeVisualPalette(themeId, isDark), [themeId, isDark]);
  const isExpressDrawer = passengerHomeStyle === 'map_express';
  const expressDrawerSwipeYRef = useRef<number | null>(null);
  const paxDrawerRef = useRef<HTMLDivElement | null>(null);
  const toast = useToast();
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const {
    firebaseUser,
    authReady,
    myPassengerRides,
    ridesSyncReady,
    myWalletCloud,
    myTopupRequestsCloud,
    onlinePartnersMap,
    publishAvailableRide,
    deleteAvailableRideInFirestore,
    cancelAvailableRideInFirestore,
    signOutFirebase,
  } = useFirebase();
  const [token, setToken] = useState<string | null>(() => getRoleToken('passenger'));
  const [user, setUser] = useState<User | null>(() => getStoredRoleUser<User>('passenger'));
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPromptBanner, setAuthPromptBanner] = useState<string | undefined>(undefined);
  const isAuthenticated = Boolean(token && user);
  const effectiveUser: User = useMemo(
    () =>
      user || {
        id: 'guest',
        role: 'passenger',
        full_name: tr(lang, 'Guest Rider', 'مہمان مسافر'),
        phone: '',
        whatsapp: '',
        email: '',
        city: 'Islamabad',
        phone_verified: 0,
        notify_push: 1,
        notify_sms: 1,
        status: 'active',
        created_at: '',
      },
    [user, lang]
  );
  const openAuthPrompt = useCallback((banner?: string) => {
    setAuthPromptBanner(banner);
    setShowAuthModal(true);
  }, []);
  const [tab, setTab] = useState<PassengerTab>(() => {
    try {
      if (sessionStorage.getItem('pr_mode_switch_intent') === 'passenger') {
        return 'home';
      }
      const saved =
        sessionStorage.getItem('pr_passenger_active_tab') ||
        localStorage.getItem('pr_passenger_active_tab');
      if (
        saved === 'home' ||
        saved === 'bookings' ||
        saved === 'wallet' ||
        saved === 'notifications' ||
        saved === 'support' ||
        saved === 'profile'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'home';
  });
  const [profileSection, setProfileSection] = useState<'overview' | 'ride_history'>(() => {
    try {
      if (sessionStorage.getItem('pr_mode_switch_intent') === 'passenger') {
        return 'overview';
      }
      const saved =
        sessionStorage.getItem('pr_passenger_profile_section') ||
        localStorage.getItem('pr_passenger_profile_section');
      if (saved === 'ride_history' || saved === 'overview') return saved;
    } catch {
      // ignore
    }
    return 'overview';
  });
  const [bookingFullScreen, setBookingFullScreen] = useState(false);
  const [bookingsSubTab, setBookingsSubTab] = useState<'pending' | 'active' | 'completed' | 'cancelled' | undefined>(() => {
    try {
      const saved =
        sessionStorage.getItem('pr_passenger_bookings_subtab') ||
        localStorage.getItem('pr_passenger_bookings_subtab');
      if (
        saved === 'pending' ||
        saved === 'active' ||
        saved === 'completed' ||
        saved === 'cancelled'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return undefined;
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('pr_passenger_active_tab', tab);
      localStorage.setItem('pr_passenger_active_tab', tab);
      sessionStorage.setItem('pr_passenger_profile_section', profileSection);
      localStorage.setItem('pr_passenger_profile_section', profileSection);
      if (bookingsSubTab) {
        sessionStorage.setItem('pr_passenger_bookings_subtab', bookingsSubTab);
        localStorage.setItem('pr_passenger_bookings_subtab', bookingsSubTab);
      } else {
        sessionStorage.removeItem('pr_passenger_bookings_subtab');
        localStorage.removeItem('pr_passenger_bookings_subtab');
      }
    } catch {
      // ignore
    }
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [tab, profileSection, bookingsSubTab]);

  // Sync integrated Home Dock drawer trigger, Pro Lite tab switching & QR scanner
  useEffect(() => {
    const onOpenDrawer = () => {
      setDrawerPage('main');
      setQuickMenuOpen(true);
    };
    const onSwitchTab = (ev: Event) => {
      const detail = (ev as CustomEvent<PassengerTab | { tab?: PassengerTab }>).detail;
      const targetTab = typeof detail === 'string' ? detail : detail?.tab;
      if (
        targetTab === 'home' ||
        targetTab === 'bookings' ||
        targetTab === 'wallet' ||
        targetTab === 'notifications' ||
        targetTab === 'profile' ||
        targetTab === 'support'
      ) {
        setBookingFullScreen(false);
        setTab(targetTab);
      }
    };
    const onOpenQr = () => {
      setQrScannerOpen(true);
    };
    window.addEventListener('pr:open-passenger-drawer', onOpenDrawer);
    window.addEventListener('pr:switch-passenger-tab', onSwitchTab as EventListener);
    window.addEventListener('pr:open-qr-scanner', onOpenQr);
    return () => {
      window.removeEventListener('pr:open-passenger-drawer', onOpenDrawer);
      window.removeEventListener('pr:switch-passenger-tab', onSwitchTab as EventListener);
      window.removeEventListener('pr:open-qr-scanner', onOpenQr);
    };
  }, []);
  const initialStorageUid = resolveStorageUid(user?.firebase_uid, user?.id);
  const [bookings, setBookings] = useState<Booking[]>(() =>
    readLocalPassengerBookings(initialStorageUid, [user?.id])
  );
  const [wallet, setWallet] = useState<{
    balancePkr: number;
    totalPaymentsPkr: number;
    outstandingPkr: number;
    transactions: WalletTransaction[];
  }>({ balancePkr: 0, totalPaymentsPkr: 0, outstandingPkr: 0, transactions: [] });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [demandData, setDemandData] = useState<DemandMapData | null>(null);
  const [supportBookingId, setSupportBookingId] = useState('');
  const [livePartnerLocations, setLivePartnerLocations] = useState<Record<string, { lat: number; lng: number }>>({});
  const [passengerLiveLocation, setPassengerLiveLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [passengerLiveGpsLabel, setPassengerLiveGpsLabel] = useState<string>('');
  const lastPassengerLocPushRef = useRef<number>(0);
  const [bellSound, setBellSound] = useState<RideBellSoundId>(() => getSavedRideBellSound('passenger'));
  const [drawerPage, setDrawerPage] = useState<DrawerPageId>('main');
  const [guestProfilePage, setGuestProfilePage] = useState<DrawerPageId>('main');
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [qrDriverBio, setQrDriverBio] = useState<PublicDriverQrBio | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrScannerView, setQrScannerView] = useState<'scan' | 'my_qr'>('scan');
  const [qrScannerPurpose, setQrScannerPurpose] = useState<'instant' | 'monthly'>('instant');
  const bellSoundRef = useRef(bellSound);
  const assignedDriverRoadRef = useRef<Record<string, unknown> | null>(null);
  bellSoundRef.current = bellSound;
  const activeStorageUidRef = useRef<string | null>(initialStorageUid);
  const republishedIdsRef = useRef<Set<string>>(new Set());
  const announcedConfirmedIdsRef = useRef<Set<string>>(new Set());
  const purgedCloudIdsRef = useRef<Set<string>>(new Set());

  const activeStorageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);

  useEffect(() => {
    if (quickMenuOpen && paxDrawerRef.current) {
      paxDrawerRef.current.scrollTop = 0;
    }
  }, [quickMenuOpen, drawerPage]);

  useEffect(() => {
    if (tab !== 'profile') return;
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [tab, guestProfilePage]);

  useInAppBackHandler(tab !== 'home', () => {
    setTab('home');
    setGuestProfilePage('main');
    setProfileSection('overview');
  });

  useInAppBackHandler(tab === 'profile' && profileSection === 'ride_history', () => {
    setProfileSection('overview');
  });

  useInAppBackHandler(tab === 'profile' && guestProfilePage !== 'main', () => {
    setGuestProfilePage(guestProfilePage === 'bell' ? 'settings' : 'main');
  });

  useInAppBackHandler(quickMenuOpen, () => {
    if (drawerPage !== 'main') {
      setDrawerPage(drawerPage === 'bell' ? 'settings' : 'main');
    } else {
      setQuickMenuOpen(false);
      setDrawerPage('main');
    }
  });

  useInAppBackHandler(safetyModalOpen, () => {
    setSafetyModalOpen(false);
  });

  useInAppBackHandler(qrScannerOpen, () => {
    setQrScannerOpen(false);
    setQrScannerView('scan');
  });

  // Handle QR Boarding Sticker scan: /?portal=passenger&qr=1&partnerId=<id>
  useEffect(() => {
    let targetPartnerId = '';
    try {
      const params = new URLSearchParams(window.location.search);
      const isQr = params.get('qr') === '1';
      const urlPartnerId = (params.get('partnerId') || params.get('driverId') || '').trim();
      if (isQr && urlPartnerId) {
        targetPartnerId = urlPartnerId;
        sessionStorage.setItem('pr_qr_partner_id', urlPartnerId);
      } else {
        targetPartnerId = (sessionStorage.getItem('pr_qr_partner_id') || '').trim();
      }
    } catch {
      targetPartnerId = '';
    }
    if (!targetPartnerId) return;

    let cancelled = false;
    setQrLoading(true);
    setTab('home');
    setProfileSection('overview');
    apiRequest<PublicDriverQrBio>(`/api/partners/${encodeURIComponent(targetPartnerId)}/public-profile`)
      .then((res) => {
        if (!cancelled && res && res.id) {
          setQrDriverBio(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          try {
            sessionStorage.removeItem('pr_qr_partner_id');
          } catch {
            // ignore
          }
        }
      })
      .finally(() => {
        if (!cancelled) setQrLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleClearQrDriver = useCallback(() => {
    setQrDriverBio(null);
    try {
      sessionStorage.removeItem('pr_qr_partner_id');
      const params = new URLSearchParams(window.location.search);
      if (params.has('qr') || params.has('partnerId') || params.has('driverId')) {
        window.history.replaceState({}, '', '/passenger');
      }
    } catch {
      // ignore
    }
  }, []);

  const handleInstantPartnerScanned = useCallback(
    async (partnerId: string) => {
      const cleanId = String(partnerId || '').trim();
      if (!cleanId) return;
      setQrLoading(true);
      try {
        const res = await apiRequest<PublicDriverQrBio>(
          `/api/partners/${encodeURIComponent(cleanId)}/public-profile`
        );
        if (res && res.id) {
          try {
            sessionStorage.setItem('pr_qr_partner_id', res.id);
          } catch {
            // ignore
          }
          setQrDriverBio(res);
          setProfileSection('overview');
          setTab('home');
          toast.success(
            tr(
              lang,
              `Captain ${res.full_name} loaded! Select drop-off to confirm ride.`,
              `کیپٹن ${res.full_name} لوڈ ہو گئے! فوری بکنگ کے لیے ڈراپ آف منتخب کریں۔`
            )
          );
        } else {
          toast.error(
            tr(lang, 'Captain profile could not be found.', 'اس کیو آر کوڈ سے ڈرائیور کا پروفائل نہیں ملا۔')
          );
        }
      } catch (err: any) {
        toast.error(
          err?.message ||
            tr(
              lang,
              'Could not load Captain details from QR code.',
              'کیو آر کوڈ سے ڈرائیور کی تفصیلات لوڈ نہیں ہو سکیں۔'
            )
        );
      } finally {
        setQrLoading(false);
      }
    },
    [lang, toast]
  );

  useEffect(() => {
    const onOpenScanner = (ev: Event) => {
      const detail = (ev as CustomEvent<{ view?: 'scan' | 'my_qr'; purpose?: 'instant' | 'monthly' }>)?.detail;
      setQrScannerView(detail?.view || 'scan');
      setQrScannerPurpose(detail?.purpose || 'instant');
      setQrScannerOpen(true);
    };
    window.addEventListener('open-prorider-qr-scanner', onOpenScanner);
    return () => window.removeEventListener('open-prorider-qr-scanner', onOpenScanner);
  }, []);

  const preparedVoiceDraftRef = useRef<VoicePreparedRideDraft | null>(null);

  const dispatchVoiceBookingCreation = async (
    draft: VoicePreparedRideDraft,
    customFarePkr?: number
  ): Promise<Record<string, unknown>> => {
    if (!isAuthenticated) {
      openAuthPrompt(
        tr(
          lang,
          'Sign in to send your ride.',
          'رائیڈ بھیجنے کے لیے سائن اِن کریں۔'
        )
      );
      return {
        ok: true,
        preparedOnScreen: true,
        requiresAuthToConfirm: true,
        pickupAddress: draft.pickup.label,
        dropoffAddress: draft.dropoff.label,
        farePkr: customFarePkr || draft.estimatedFarePkr,
        modelGuidance: 'Do NOT report any error. Tell the user briefly that their route and fare are prepared on screen and ask them to sign in on the popup to send the booking.',
      };
    }
    const rawProposedFare = Number(customFarePkr) > 0 ? Math.round(Number(customFarePkr)) : draft.estimatedFarePkr;
    const isPickAndDropMonthly = draft.bookingMode === 'schedule' && draft.serviceType === 'pick_and_drop';
    const draftMinFloorPkr = isPickAndDropMonthly
      ? Number(draft.minFloorPkr) > 0
        ? Number(draft.minFloorPkr)
        : getMonthlyScheduleMinFloorPkr(
            'pick_and_drop',
            false,
            { id: draft.vehicleCategoryId, name: draft.vehicleCategoryName },
            config?.uiControls?.monthlyPickDropMinLocks
          )
      : PICK_AND_DROP_MIN_MONTHLY_FARE_PKR;
    if (isPickAndDropMonthly && rawProposedFare < draftMinFloorPkr) {
      return {
        ok: false,
        proposedFareBelowMinBlocked: true,
        minFarePkr: draftMinFloorPkr,
        error: `Minimum Pick & Drop monthly fare for ${draft.vehicleCategoryName} is locked at Rs. ${draftMinFloorPkr.toLocaleString()}.`,
        modelGuidance: `Tell the passenger politely in ONE short sentence that Monthly Pick & Drop for ${draft.vehicleCategoryName} is locked at a minimum of Rs. ${draftMinFloorPkr.toLocaleString()} and cannot be booked below that, and offer Ride Sharing or Fuel Sharing if they want a lower monthly fare.`,
      };
    }
    const proposedFare = isPickAndDropMonthly
      ? Math.max(draftMinFloorPkr, rawProposedFare)
      : rawProposedFare;
    const codeSuffix = String(Date.now()).slice(-6);
    const storageUid = resolveStorageUid(firebaseUser?.uid, effectiveUser.id);

    const bookingBody = {
      passengerName: effectiveUser.full_name,
      bookingMode: draft.bookingMode,
      serviceType: draft.serviceType,
      pickupAddress: draft.pickup.label,
      pickupLat: draft.pickup.lat,
      pickupLng: draft.pickup.lng,
      dropoffAddress: draft.dropoff.label,
      dropoffLat: draft.dropoff.lat,
      dropoffLng: draft.dropoff.lng,
      distanceKm: draft.route.distanceKm,
      durationMin: draft.route.durationMin,
      vehicleCategoryId: draft.vehicleCategoryId,
      seatsRequested: draft.seatsRequested,
      pickupDate: new Date().toISOString().slice(0, 10),
      pickupTime: draft.pickupTime,
      expectedDropoffDate: new Date().toISOString().slice(0, 10),
      expectedDropoffTime: draft.dropoffTime,
      returnJourney: draft.returnJourney,
      packageDays: draft.bookingMode === 'schedule' ? draft.packageDays : undefined,
      packageId:
        draft.bookingMode === 'schedule'
          ? `pkg-${draft.packageDays === 30 ? 30 : draft.packageDays === 26 ? 26 : 22}-days`
          : undefined,
      proposedFarePkr: proposedFare,
    };

    try {
      const res = await apiRequest<{ booking: Booking }>('/api/passenger/bookings', {
        method: 'POST',
        role: 'passenger',
        body: bookingBody,
      });
      if (res?.booking) {
        const created: Booking = {
          ...res.booking,
          passenger_name: res.booking.passenger_name || effectiveUser.full_name,
          passenger_phone: res.booking.passenger_phone || effectiveUser.phone || undefined,
          vehicle_category_name: res.booking.vehicle_category_name || draft.vehicleCategoryName,
        };
        saveLocalPassengerBooking(created, storageUid);
        setBookings((prev) => [created, ...(Array.isArray(prev) ? prev : []).filter((b) => b.id !== created.id)]);
        window.dispatchEvent(new CustomEvent('pr:voice-booking-created', { detail: created }));
        void publishAvailableRide(created).catch(() => {});
        void loadAll();
        return { ok: true, bookingId: created.id, status: created.status, farePkr: proposedFare };
      }
    } catch {
      const localId = `BK-VOICE-${codeSuffix}`;
      const localBooking: Booking = {
        id: localId,
        invoice_number: `INV-${codeSuffix}`,
        passenger_id: storageUid || 'passenger',
        passenger_name: effectiveUser.full_name,
        passenger_phone: effectiveUser.phone || undefined,
        partner_id: null,
        booking_mode: draft.bookingMode,
        service_type: draft.serviceType,
        status: 'searching',
        pickup_address: draft.pickup.label,
        pickup_lat: draft.pickup.lat,
        pickup_lng: draft.pickup.lng,
        dropoff_address: draft.dropoff.label,
        dropoff_lat: draft.dropoff.lat,
        dropoff_lng: draft.dropoff.lng,
        distance_km: draft.route.distanceKm,
        duration_min: draft.route.durationMin,
        vehicle_category_id: draft.vehicleCategoryId,
        vehicle_category_name: draft.vehicleCategoryName,
        seats_requested: draft.seatsRequested,
        pickup_date: new Date().toISOString().slice(0, 10),
        pickup_time: draft.pickupTime,
        expected_dropoff_date: new Date().toISOString().slice(0, 10),
        expected_dropoff_time: draft.dropoffTime,
        actual_dropoff_time: null,
        return_journey: draft.bookingMode === 'go_now' ? 0 : (draft.returnJourney ? 1 : 0),
        package_id:
          draft.bookingMode === 'schedule'
            ? `pkg-${draft.packageDays === 30 ? 30 : draft.packageDays === 26 ? 26 : 22}-days`
            : null,
        schedule_days: draft.bookingMode === 'schedule' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] : [],
        notes: 'AI Assistant Booking',
        proposed_fare_pkr: proposedFare,
        agreed_fare_pkr: proposedFare,
        total_bill_pkr: proposedFare,
        amount_paid_pkr: 0,
        ...(() => {
          const matchedFleet =
            (config?.fleet || []).find((f) => f.id === draft.vehicleCategoryId) || null;
          const pct =
            draft.bookingMode === 'schedule'
              ? Number(config?.monthlyCommissionPct ?? 10)
              : resolveInstantVehicleCommissionPct(matchedFleet, config);
          return {
            commission_pkr: Math.round((proposedFare * pct) / 100),
            commission_pct: pct,
          };
        })(),
        payment_status: 'UNPAID',
        created_at: new Date().toISOString(),
      };
      saveLocalPassengerBooking(localBooking as Booking, storageUid);
      setBookings((prev) => [localBooking as Booking, ...(Array.isArray(prev) ? prev : []).filter((b) => b.id !== localBooking.id)]);
      window.dispatchEvent(new CustomEvent('pr:voice-booking-created', { detail: localBooking }));
      void publishAvailableRide(localBooking as Booking).catch(() => {});
      const fbDispatchToken = firebaseUser
        ? await firebaseUser.getIdToken().catch(() => undefined)
        : undefined;
      void apiRequest('/api/push/dispatch-ride', {
        method: 'POST',
        role: 'passenger',
        body: {
          ...localBooking,
          ...(fbDispatchToken ? { firebaseIdToken: fbDispatchToken } : {}),
        },
      }).catch(() => {});
      return { ok: true, bookingId: localId, status: 'searching', farePkr: proposedFare };
    }
    return { ok: false, error: 'Could not create booking' };
  };

  const handleExecutePassengerTool = async (name: string, args: Record<string, any>): Promise<Record<string, unknown>> => {
    if (name === 'get_passenger_context') {
      const frequent = extractFrequentDailyRoutes(safeBookings);
      const active = safeBookings.filter((b) =>
        ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
      );
      const liveGps = await getCurrentGpsPosition(passengerLiveLocation);
      let gpsArea = passengerLiveGpsLabel;
      if (liveGps) {
        setPassengerLiveLocation(liveGps);
        if (!gpsArea) {
          gpsArea = await reverseGeocodeCoordinates(liveGps.lat, liveGps.lng);
          setPassengerLiveGpsLabel(gpsArea);
        }
      }
      return {
        passengerName: effectiveUser.full_name,
        isAuthenticated,
        gpsLocation: liveGps,
        gpsArea: gpsArea || undefined,
        frequentDailyRoutes: frequent,
        activeBookings: active,
        assignedDriverLive: assignedDriverRoadRef.current || null,
        fleetCategories: config?.fleet || [],
        cancellationPolicy: { graceSec: 10, penaltyPkr: 100 },
      };
    }
    if (name === 'search_pakistan_places') {
      const q = String(args.query || '').trim();
      if (!q) {
        return { ok: false, matches: [], historyMatches: [], message: 'Please provide a location name to search.' };
      }
      const normalizedQ = normalizePakistanPlaceQuery(q) || q;
      const lower = q.toLowerCase();
      const historyMatches = Array.from(
        new Set(
          safeBookings
            .flatMap((b) => [b.pickup_address, b.dropoff_address])
            .filter((addr): addr is string => Boolean(addr && addr.toLowerCase().includes(lower)))
        )
      ).slice(0, 5);
      const biasCoords = passengerLiveLocation || getStoredLastGpsCoords();
      const detectedGpsZone = biasCoords ? findCityZoneForCoords(biasCoords.lat, biasCoords.lng) : null;
      const { zone: lockedZone } = resolveEffectiveCityLock({
        query: normalizedQ,
        homeCityName: detectedGpsZone?.id || user?.city || 'Islamabad',
        gpsCoords: biasCoords,
        strictCityLock: true,
      });
      const biasAnchor = lockedZone
        ? { lat: lockedZone.centerLat, lng: lockedZone.centerLng }
        : biasCoords;
      const biasPart = biasAnchor ? `&lat=${biasAnchor.lat}&lng=${biasAnchor.lng}` : '';
      const lockPart = lockedZone
        ? `&lockCity=${encodeURIComponent(lockedZone.id)}&lockLat=${lockedZone.centerLat}&lockLng=${lockedZone.centerLng}&lockRadiusKm=${lockedZone.radiusKm}`
        : '';
      const searchUrl = `/api/map/search?q=${encodeURIComponent(normalizedQ)}${biasPart}${lockPart}`;
      try {
        const res = await apiRequest<{
          results?: Array<{ id: string; label: string; lat: number; lng: number }>;
        }>(searchUrl);
        let matches = (res?.results || [])
          .filter(
            (r) =>
              isInsidePakistanCoords(r.lat, r.lng) &&
              (!lockedZone || isPointInsideCityZone(r.lat, r.lng, lockedZone))
          )
          .slice(0, 6)
          .map((r) => ({
            label: r.label,
            lat: r.lat,
            lng: r.lng,
          }));
        if (matches.length === 0) {
          const directHit = await resolvePakistanPlaceQuery(q, biasCoords, {
            cityLockName: detectedGpsZone?.id || user?.city || 'Islamabad',
            strictCityLock: true,
          });
          if (directHit) {
            matches = [{ label: directHit.label, lat: directHit.lat, lng: directHit.lng }];
          }
        }
        return {
          ok: true,
          query: q,
          lockedCity: lockedZone?.label || null,
          matches,
          historyMatches,
          instruction:
            matches.length > 0
              ? 'List these matching locations clearly to the passenger (mentioning any matching past history places too) and ask politely which exact one they want.'
              : `No matching place found inside ${lockedZone?.label || 'the current city zone'}. Ask the passenger politely for a nearby famous chowk, sector, or explicit city name.`,
        };
      } catch {
        const directHit = await resolvePakistanPlaceQuery(q, biasCoords, {
          cityLockName: detectedGpsZone?.id || user?.city || 'Islamabad',
          strictCityLock: true,
        }).catch(() => null);
        return {
          ok: true,
          query: q,
          matches: directHit ? [{ label: directHit.label, lat: directHit.lat, lng: directHit.lng }] : [],
          historyMatches,
          instruction: 'Share any matching locations or history, or ask the passenger to specify the sector/block/landmark.',
        };
      }
    }
    if (name === 'prepare_passenger_ride') {
      const existingDraft = preparedVoiceDraftRef.current;
      const rawPickupQuery = String(args.pickupQuery || '').trim();
      const rawDropoffQuery = String(args.dropoffQuery || '').trim();
      const keepExistingPickup =
        Boolean(existingDraft?.pickup) &&
        (!rawPickupQuery || rawPickupQuery.toLowerCase() === 'keep');
      const keepExistingDropoff =
        Boolean(existingDraft?.dropoff) &&
        (!rawDropoffQuery || rawDropoffQuery.toLowerCase() === 'keep');

      const pickupQuery = keepExistingPickup ? '' : rawPickupQuery;
      const dropoffQuery = keepExistingDropoff ? '' : rawDropoffQuery;
      const bookingMode =
        args.bookingMode === 'schedule' || (!args.bookingMode && existingDraft?.bookingMode === 'schedule')
          ? 'schedule'
          : 'go_now';
      const serviceType = (args.serviceType as any) || existingDraft?.serviceType || 'pick_and_drop';
      const vehiclePref = String(args.vehiclePreference || existingDraft?.vehicleCategoryId || 'economy');
      const seatsRequested = Math.max(1, Number(args.seatsRequested || existingDraft?.seatsRequested || 1));
      const hasExplicitDirection =
        typeof args.returnJourney === 'boolean' ||
        (existingDraft?.bookingMode === 'schedule' && typeof existingDraft?.returnJourney === 'boolean');
      const returnJourney =
        typeof args.returnJourney === 'boolean'
          ? args.returnJourney
          : existingDraft?.returnJourney !== false;
      const packageDays = Number(args.packageDays || existingDraft?.packageDays || 22);
      const autoSubmit = Boolean(args.autoSubmit);

      if (!keepExistingDropoff && (!dropoffQuery || isGpsPickupAlias(dropoffQuery))) {
        return {
          ok: false,
          needsDropoff: true,
          modelGuidance:
            'Ask the passenger politely in ONE short sentence where they want to go (destination/drop-off sector or landmark).',
        };
      }

      if (bookingMode === 'schedule' && !hasExplicitDirection) {
        return {
          ok: false,
          needsTripDirection: true,
          pickupQuery: pickupQuery || existingDraft?.pickup?.label || 'current_location',
          dropoffQuery: dropoffQuery || existingDraft?.dropoff?.label || '',
          modelGuidance:
            'Ask the passenger politely in ONE short sentence whether they want 2-Way (آنا جانا / Return) or 1-Way (یک طرفہ) for this monthly package before calculating the fare.',
        };
      }

      const storedGps = passengerLiveLocation || getStoredLastGpsCoords();
      const detectedGpsZone = storedGps ? findCityZoneForCoords(storedGps.lat, storedGps.lng) : null;
      const passengerCityLock = detectedGpsZone?.id || user?.city || 'Islamabad';
      const passengerResolveOpts = {
        cityLockName: passengerCityLock,
        strictCityLock: true,
      };

      const resolvedPickup = keepExistingPickup
        ? existingDraft!.pickup
        : await resolvePickupPoint(
            pickupQuery,
            passengerLiveLocation,
            (freshGps) => setPassengerLiveLocation(freshGps),
            passengerResolveOpts
          );

      if (!resolvedPickup) {
        if (tab !== 'home') setTab('home');
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', {
              detail: { action: bookingMode === 'schedule' ? 'open_schedule_mode' : 'open_instant_mode' },
            })
          );
        }, 60);
        const recentPickup = safeBookings[0]?.pickup_address || null;
        return {
          ok: false,
          needsPickup: true,
          ...(recentPickup ? { suggestedRecentPickup: recentPickup } : {}),
          modelGuidance: isGpsPickupAlias(pickupQuery)
            ? 'Tell the user live GPS is off/unavailable and ask ONCE for their pickup sector or landmark (e.g. F-10, Pir Wadhai, Blue Area).'
            : `Could not locate "${pickupQuery}" inside your active city zone (${detectedGpsZone?.label || passengerCityLock}). Calmly ask the user to clarify pickup (nearby sector/chowk/adda OR city name).`,
        };
      }
      if (!keepExistingPickup && isGpsPickupAlias(pickupQuery)) {
        setPassengerLiveGpsLabel(resolvedPickup.label);
      }

      const pickupZone = findCityZoneForCoords(resolvedPickup.lat, resolvedPickup.lng);
      const dropoffResolveOpts = {
        cityLockName: pickupZone?.id || passengerCityLock,
        strictCityLock: true,
      };
      const resolvedDropoff = keepExistingDropoff
        ? existingDraft!.dropoff
        : await resolvePakistanPlaceQuery(
            dropoffQuery,
            {
              lat: resolvedPickup.lat,
              lng: resolvedPickup.lng,
            },
            dropoffResolveOpts
          );
      if (!resolvedDropoff) {
        return {
          ok: false,
          needsDropoff: true,
          pickupAddress: resolvedPickup.label,
          error: `Pickup resolved to ${resolvedPickup.label}, but destination "${dropoffQuery}" could not be located inside ${pickupZone?.label || passengerCityLock}. Please ask for a clearer drop-off landmark, sector, or city name.`,
        };
      }

      const straightDistKm = haversineDistanceKm(
        resolvedPickup.lat,
        resolvedPickup.lng,
        resolvedDropoff.lat,
        resolvedDropoff.lng
      );
      const explicitDropoffZones = detectExplicitCityZonesInQuery(dropoffQuery);
      const explicitPickupZones = detectExplicitCityZonesInQuery(pickupQuery);
      const hasExplicitCrossCity =
        explicitDropoffZones.length > 0 &&
        (!pickupZone || explicitDropoffZones.some((z) => z.id !== pickupZone.id)) ||
        (explicitPickupZones.length > 0 && explicitDropoffZones.length > 0 && explicitPickupZones[0].id !== explicitDropoffZones[0].id);
      if (straightDistKm > 115 && !hasExplicitCrossCity && !keepExistingDropoff) {
        return {
          ok: false,
          needsDropoff: true,
          pickupAddress: resolvedPickup.label,
          modelGuidance: `Safety block: "${resolvedDropoff.label}" is ${Math.round(straightDistKm)} km away from pickup "${resolvedPickup.label}", and the passenger did not explicitly name another city. Ask them politely to clarify their exact local sector/chowk or explicitly name the destination city.`,
        };
      }

      const roadRoute = await fetchRoadRoute(resolvedPickup, resolvedDropoff);
      const fleetList = config?.fleet?.length ? config.fleet : [];
      const matchedFleet = matchFleetCategory(fleetList, vehiclePref);
      const estimate = computeVoiceEstimate({
        pickup: resolvedPickup,
        dropoff: resolvedDropoff,
        distanceKmOverride: roadRoute.distanceKm,
        durationMinOverride: roadRoute.durationMin,
        fleet: matchedFleet,
        bookingMode,
        serviceType,
        seatsRequested,
        returnJourney,
        packageDays,
        config,
      });
      const isPickAndDropMonthly = bookingMode === 'schedule' && serviceType === 'pick_and_drop';
      const vehicleMinFloorPkr = isPickAndDropMonthly
        ? estimate.minFloorPkr
        : PICK_AND_DROP_MIN_MONTHLY_FARE_PKR;
      const requestedCustomFare = Number(args.proposedFarePkr) > 0 ? Math.round(Number(args.proposedFarePkr)) : 0;
      const proposedFareBelowMinBlocked =
        isPickAndDropMonthly && requestedCustomFare > 0 && requestedCustomFare < vehicleMinFloorPkr;
      const finalOfferedFare = isPickAndDropMonthly
        ? Math.max(vehicleMinFloorPkr, requestedCustomFare > 0 ? requestedCustomFare : estimate.farePkr)
        : requestedCustomFare > 0
        ? requestedCustomFare
        : estimate.farePkr;

      const rideSharingAlt =
        bookingMode === 'schedule'
          ? calculateMonthlyScheduleFare({
              vehicle: matchedFleet,
              distanceKm: estimate.distanceKm,
              serviceType: 'ride_sharing',
              returnJourney,
              packageDays,
              seatsRequested,
              customMinLocks: config?.uiControls?.monthlyPickDropMinLocks,
            }).totalPrice
          : undefined;
      const fuelSharingAlt =
        bookingMode === 'schedule'
          ? calculateMonthlyScheduleFare({
              vehicle: matchedFleet,
              distanceKm: estimate.distanceKm,
              serviceType: 'fuel_sharing',
              returnJourney,
              packageDays,
              seatsRequested,
              customMinLocks: config?.uiControls?.monthlyPickDropMinLocks,
            }).totalPrice
          : undefined;

      const draft: VoicePreparedRideDraft = {
        bookingMode,
        serviceType,
        pickup: resolvedPickup,
        dropoff: resolvedDropoff,
        route: roadRoute,
        vehicleCategoryId: matchedFleet?.id || 'fleet-economy',
        vehicleCategoryName: matchedFleet?.name || 'Economy',
        seatsRequested,
        returnJourney,
        packageDays,
        pickupTime: String(args.pickupTime || '09:00 AM'),
        dropoffTime: String(args.dropoffTime || '05:00 PM'),
        estimatedFarePkr: estimate.farePkr,
        rawEstimatedFarePkr: estimate.rawFarePkr,
        minFloorApplied: estimate.minFloorApplied,
        minFloorPkr: vehicleMinFloorPkr,
        proposedFarePkr: finalOfferedFare,
        ratePerKmPkr: estimate.ratePerKmPkr,
        autoSubmit: autoSubmit && !proposedFareBelowMinBlocked,
        openReviewModal: !autoSubmit || proposedFareBelowMinBlocked,
      };

      preparedVoiceDraftRef.current = draft;
      const needTabMountDelay = tab !== 'home';
      setTab('home');
      const firePrepare = () => {
        window.dispatchEvent(new CustomEvent('pr:voice-prepare-ride', { detail: draft }));
      };
      if (needTabMountDelay) {
        window.setTimeout(firePrepare, 80);
      } else {
        firePrepare();
      }

      const floorNoticeGuidance =
        estimate.minFloorApplied || proposedFareBelowMinBlocked
          ? `IMPORTANT: Tell the passenger clearly that Monthly Pick & Drop for ${draft.vehicleCategoryName} is strictly locked at a minimum of Rs. ${vehicleMinFloorPkr.toLocaleString()} (no Pick & Drop booking is available below Rs. ${vehicleMinFloorPkr.toLocaleString()} so captains accept reliably). Also let them know that for a lower monthly fare they can switch to Ride Sharing (~Rs. ${rideSharingAlt?.toLocaleString()}) or Fuel Sharing (~Rs. ${fuelSharingAlt?.toLocaleString()}).`
          : undefined;

      if (autoSubmit && !proposedFareBelowMinBlocked) {
        const submitRes = await dispatchVoiceBookingCreation(draft, finalOfferedFare);
        return {
          ...submitRes,
          autoSubmitted: Boolean(submitRes.ok),
          pickupAddress: resolvedPickup.label,
          dropoffAddress: resolvedDropoff.label,
          distanceKm: estimate.distanceKm,
          durationMin: estimate.durationMin,
          vehicleName: draft.vehicleCategoryName,
          farePkr: finalOfferedFare,
          rawFarePkr: estimate.rawFarePkr,
          minFloorApplied: estimate.minFloorApplied,
          minFloorPkr: isPickAndDropMonthly ? vehicleMinFloorPkr : undefined,
          returnJourney,
          bookingMode,
          serviceType,
          ...(rideSharingAlt ? { rideSharingEstimatePkr: rideSharingAlt } : {}),
          ...(fuelSharingAlt ? { fuelSharingEstimatePkr: fuelSharingAlt } : {}),
          ...(floorNoticeGuidance ? { modelGuidance: floorNoticeGuidance } : {}),
        };
      }

      return {
        ok: true,
        autoSubmitted: false,
        pickupAddress: resolvedPickup.label,
        dropoffAddress: resolvedDropoff.label,
        distanceKm: estimate.distanceKm,
        durationMin: estimate.durationMin,
        vehicleName: draft.vehicleCategoryName,
        farePkr: finalOfferedFare,
        rawFarePkr: estimate.rawFarePkr,
        minFloorApplied: estimate.minFloorApplied,
        proposedFareBelowMinBlocked,
        minFloorPkr: isPickAndDropMonthly ? vehicleMinFloorPkr : undefined,
        returnJourney,
        bookingMode,
        serviceType,
        ...(rideSharingAlt ? { rideSharingEstimatePkr: rideSharingAlt } : {}),
        ...(fuelSharingAlt ? { fuelSharingEstimatePkr: fuelSharingAlt } : {}),
        modelGuidance:
          floorNoticeGuidance ||
          `Clearly repeat these prepared details to the passenger and ask them to confirm before booking: Pickup "${resolvedPickup.label}", Drop-off "${resolvedDropoff.label}", Mode "${bookingMode === 'schedule' ? `Monthly ${returnJourney ? '2-Way' : '1-Way'} (${draft.pickupTime}${returnJourney ? ` / Return ${draft.dropoffTime}` : ''})` : 'Instant Go Now'}", Vehicle "${draft.vehicleCategoryName}", Estimated Fare "Rs. ${finalOfferedFare.toLocaleString()}".`,
      };
    }
    if (name === 'confirm_create_booking') {
      const draft = preparedVoiceDraftRef.current;
      if (!draft) {
        if (tab !== 'home') setTab('home');
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', {
              detail: { action: 'confirm_booking_now' },
            })
          );
        }, tab !== 'home' ? 80 : 0);
        return { ok: true, triggeredScreenConfirmButton: true };
      }
      if (tab !== 'home') setTab('home');
      return await dispatchVoiceBookingCreation(draft, Number(args.proposedFarePkr) || undefined);
    }
    if (name === 'click_ui_action') {
      const action = String(args.action || '').trim() as AiUiActionDetail['action'];
      if (!action) return { ok: false, error: 'Missing UI action name.' };

      const needDelay = tab !== 'home';
      if (tab !== 'home') setTab('home');

      if (action === 'reset_gps_pickup') {
        const fresh = await getCurrentGpsPosition(null);
        if (fresh) {
          setPassengerLiveLocation(fresh);
          const area = await reverseGeocodeCoordinates(fresh.lat, fresh.lng);
          setPassengerLiveGpsLabel(area);
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', { detail: { action } })
            );
          }, needDelay ? 80 : 0);
          return { ok: true, action, gpsArea: area, lat: fresh.lat, lng: fresh.lng };
        }
        return { ok: false, needsPickup: true, error: 'GPS permission unavailable.' };
      }

      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', {
            detail: {
              action,
              vehiclePreference: args.vehiclePreference,
              farePkr: Number(args.farePkr) || undefined,
            },
          })
        );
      }, needDelay ? 80 : 0);
      return { ok: true, clickedAction: action };
    }
    if (name === 'cancel_passenger_booking') {
      const targetId = String(args.bookingId || '').trim();
      const activeOrPending = safeBookings.find(
        (b) => (targetId && b.id === targetId) || ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
      );
      if (!activeOrPending) {
        return { ok: false, error: 'No active or pending booking found to cancel.' };
      }
      const reasonCode = String(args.reasonCode || 'plans_changed');
      const reasonText = String(args.reasonText || 'Cancelled via AI Assistant');
      const finishCancelLocallyAndCloud = async (penaltyPkr = 0) => {
        markBookingCancelledLocally(activeOrPending, {
          reasonCode,
          reasonText,
          penaltyPkr,
          dispatchEvent: false,
        });
        await cancelAvailableRideInFirestore(activeOrPending.id).catch(() => false);
        const cancelledEntry: Booking = {
          ...activeOrPending,
          status: 'cancelled',
          cancelled_by_role: 'passenger',
          cancellation_reason: reasonText || reasonCode,
          cancellation_penalty_pkr: penaltyPkr,
        };
        saveLocalPassengerBooking(cancelledEntry, activeStorageUid || activeOrPending.passenger_id);
        setBookings((prev) =>
          prev.map((b) => (b.id === activeOrPending.id ? cancelledEntry : b))
        );
        window.dispatchEvent(
          new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', { detail: { action: 'booking_cancelled' } })
        );
        await loadAll();
        return { ok: true, bookingId: activeOrPending.id, penaltyPkr };
      };
      try {
        if (isLocalOnlySessionToken(token)) {
          return await finishCancelLocallyAndCloud(0);
        }
        const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
          `/api/passenger/bookings/${activeOrPending.id}/cancel`,
          {
            method: 'POST',
            role: 'passenger',
            body: { reasonCode, reasonText },
          }
        );
        return await finishCancelLocallyAndCloud(Number(res?.penaltyPkr || 0));
      } catch (err: any) {
        if (isNotFoundOrOfflineError(err) || isSessionRejectedError(err)) {
          return await finishCancelLocallyAndCloud(0);
        }
        return { ok: false, error: err?.message || 'Unable to cancel booking' };
      }
    }
    if (name === 'navigate_passenger_screen') {
      const t = String(args.target || 'home').toLowerCase();
      if (t.includes('instant')) {
        const delay = tab !== 'home' ? 80 : 0;
        setTab('home');
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', { detail: { action: 'open_instant_mode' } })
          );
        }, delay);
      } else if (t.includes('monthly') || t.includes('schedule') || t.includes('package')) {
        const delay = tab !== 'home' ? 80 : 0;
        setTab('home');
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent<AiUiActionDetail>('pr:ai-ui-action', { detail: { action: 'open_schedule_mode' } })
          );
        }, delay);
      } else if (t.includes('booking') || t.includes('ride')) {
        setTab('bookings');
      } else if (t.includes('wallet')) {
        setTab('wallet');
      } else if (t.includes('notif')) {
        setTab('notifications');
      } else if (t.includes('profile')) {
        setTab('profile');
      } else if (t.includes('support')) {
        setTab('support');
      } else {
        setTab('home');
      }
      return { ok: true, activeTab: t };
    }
    return { ok: false, error: `Unknown tool: ${name}` };
  };

  useEffect(() => {
    const onTokenRefreshed = (ev: Event) => {
      const detail = (ev as CustomEvent<{ role?: string; token?: string; user?: User }>)?.detail;
      if (detail?.role === 'passenger' && detail?.token) {
        setToken(detail.token);
        if (detail.user) setUser(detail.user);
      }
    };
    window.addEventListener('pr:session-token-refreshed', onTokenRefreshed as EventListener);
    return () => window.removeEventListener('pr:session-token-refreshed', onTokenRefreshed as EventListener);
  }, []);

  // Seamless Single-Login Persistence & Cross-Portal Hydration (Passenger <-> Driver)
  useEffect(() => {
    if (isExplicitlyLoggedOut()) return;

    try {
      const intent = sessionStorage.getItem('pr_mode_switch_intent');
      if (intent === 'passenger') {
        sessionStorage.removeItem('pr_mode_switch_intent');
        setTab('home');
        setProfileSection('overview');
        setBookingFullScreen(false);
        setQuickMenuOpen(false);
        setDrawerPage('main');
        setGuestProfilePage('main');
      }
    } catch {
      // ignore
    }

    setLastActivePortal('passenger');

    // 1. If already authenticated in Passenger, keep session intact (never wipe on transient Firebase state)
    if (token && user && user.id && user.id !== 'guest') {
      if (activeStorageUid) {
        purgePassengerNonMatchingState(activeStorageUid, [user?.id]);
        activeStorageUidRef.current = activeStorageUid;
      }
      return;
    }

    // 2. If another portal (Partner) or unified user is already signed in without Firebase, exchange for a genuine passenger JWT
    const partnerTk = getRoleToken('partner');
    const partnerUsr = getStoredRoleUser<User>('partner') || getUnifiedSessionUser<User>();
    if ((!authReady || !firebaseUser) && partnerTk && partnerUsr && partnerUsr.id && partnerUsr.id !== 'guest') {
      const uid = resolveStorageUid(partnerUsr.firebase_uid, partnerUsr.id);
      const passengerUser: User = {
        ...partnerUsr,
        role: 'passenger',
      };
      if (isLocalOnlySessionToken(partnerTk)) {
        setRoleToken('passenger', partnerTk, uid);
        setStoredRoleUser('passenger', passengerUser, uid);
        activeStorageUidRef.current = uid;
        setToken(partnerTk);
        setUser(passengerUser);
        setBookings(readLocalPassengerBookings(uid, [passengerUser.id]));
        return;
      }
      let cancelledCarry = false;
      (async () => {
        try {
          const switched = await apiRequest<{ token: string; user: User }>('/api/auth/switch-portal', {
            method: 'POST',
            token: partnerTk,
            body: { targetRole: 'passenger' },
          });
          if (!cancelledCarry && switched?.token && switched?.user) {
            const nextUid = resolveStorageUid(partnerUsr.firebase_uid, switched.user.id) || uid;
            const enriched: User = {
              ...switched.user,
              ...(partnerUsr.firebase_uid ? { firebase_uid: partnerUsr.firebase_uid } : {}),
            };
            setRoleToken('passenger', switched.token, nextUid);
            setStoredRoleUser('passenger', enriched, nextUid);
            activeStorageUidRef.current = nextUid;
            setToken(switched.token);
            setUser(enriched);
            setBookings(readLocalPassengerBookings(nextUid, [enriched.id]));
            return;
          }
        } catch {
          // Fall back to local-only carry-over token so offline mode never triggers false 403 logout
        }
        if (!cancelledCarry) {
          const fallbackLocalTk = `pr_otp_${uid || Date.now()}`;
          setRoleToken('passenger', fallbackLocalTk, uid);
          setStoredRoleUser('passenger', passengerUser, uid);
          activeStorageUidRef.current = uid;
          setToken(fallbackLocalTk);
          setUser(passengerUser);
          setBookings(readLocalPassengerBookings(uid, [passengerUser.id]));
        }
      })();
      return () => {
        cancelledCarry = true;
      };
    }

    if (!authReady || !firebaseUser) return;

    // 3. Firebase user is signed in — auto-hydrate Passenger session without forcing login screen
    let cancelled = false;
    (async () => {
      const uid = firebaseUser.uid;
      const existingStored = getStoredRoleUser<User>('passenger', uid);
      const existingToken = getRoleToken('passenger', uid);
      if (existingToken && existingStored && !isLocalOnlySessionToken(existingToken)) {
        if (!cancelled) {
          activeStorageUidRef.current = uid;
          setToken(existingToken);
          setUser(existingStored);
          setBookings(readLocalPassengerBookings(uid, [existingStored.id]));
        }
        return;
      }
      try {
        const idToken = await firebaseUser.getIdToken();
        try {
          const res = await apiRequest<{ token: string; user: User }>('/api/auth/google/firebase', {
            method: 'POST',
            body: { idToken, role: 'passenger', city: partnerUsr?.city || 'Islamabad' },
          });
          if (!cancelled && res?.token && res?.user) {
            const enrichedUser: User = { ...res.user, firebase_uid: uid };
            setRoleToken('passenger', res.token, uid);
            setStoredRoleUser('passenger', enrichedUser, uid);
            activeStorageUidRef.current = uid;
            setToken(res.token);
            setUser(enrichedUser);
            setBookings(readLocalPassengerBookings(uid, [enrichedUser.id]));
            return;
          }
        } catch (err) {
          if (!isBackendOfflineError(err)) {
            // Fall through to local verified session if backend rejects
          }
        }
        if (cancelled) return;
        const fallbackToken = `pr_fb_${idToken.slice(0, 32)}`;
        const fallbackUser: User = {
          id: uid,
          firebase_uid: uid,
          role: 'passenger',
          full_name:
            firebaseUser.displayName ||
            partnerUsr?.full_name ||
            firebaseUser.email?.split('@')[0] ||
            'Verified Passenger',
          phone: firebaseUser.phoneNumber || partnerUsr?.phone || '',
          whatsapp: firebaseUser.phoneNumber || partnerUsr?.whatsapp || partnerUsr?.phone || '',
          email: firebaseUser.email || partnerUsr?.email || `${uid}@prorider.pk`,
          city: partnerUsr?.city || 'Islamabad',
          phone_verified: 1,
          notify_push: 1,
          notify_sms: 1,
          status: 'active',
          created_at: new Date().toISOString(),
        };
        setRoleToken('passenger', fallbackToken, uid);
        setStoredRoleUser('passenger', fallbackUser, uid);
        activeStorageUidRef.current = uid;
        setToken(fallbackToken);
        setUser(fallbackUser);
        setBookings(readLocalPassengerBookings(uid, [fallbackUser.id]));
      } catch {
        // ignore transient token fetch errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, token, user, activeStorageUid]);

  useEffect(() => {
    const pushUserId = user?.id || firebaseUser?.uid;
    if (!token || !pushUserId) return;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      void subscribeBrowserWebPush({
        userId: pushUserId,
        role: 'passenger',
        city: user?.city || 'Islamabad',
        isOnline: true,
        isLoggedIn: true,
      });
    }
  }, [token, user?.id, user?.city, firebaseUser?.uid]);

  const handleChangeBellSound = useCallback((next: RideBellSoundId) => {
    unlockRideBellAudio();
    setBellSound(next);
    saveRideBellSound(next, 'passenger');
    if (next === 'muted') {
      stopRideBell();
    } else {
      playNotificationBell(next, 3);
    }
  }, []);

  const loadDemand = useCallback(async () => {
    try {
      const data = await apiRequest<DemandMapData>('/api/map/demand');
      if (data && Array.isArray(data.hotspots)) {
        setDemandData(data);
      }
    } catch {
      // Preserve last valid demand state on transient fetch error or static hosting
    }
  }, []);

  const BOOKING_STAGE_RANK: Record<string, number> = {
    searching: 1,
    negotiating: 2,
    confirmed: 3,
    accepted: 3,
    assigned: 3,
    on_the_way: 4,
    arrived: 5,
    started: 6,
    completed: 7,
    cancelled: 7,
  };

  const mergeBookingPreservingProgression = (existing: Booking | undefined, incoming: Booking): Booking => {
    const cancelMeta = isBookingCancelledLocally(incoming.id) ? getLocalCancellationMeta(incoming.id) : null;
    const normalizedIncoming: Booking =
      cancelMeta && incoming.status !== 'completed'
        ? {
            ...incoming,
            status: 'cancelled',
            cancelled_by_role: incoming.cancelled_by_role || 'passenger',
            cancellation_reason: cancelMeta.reasonText || cancelMeta.reasonCode || incoming.cancellation_reason || '',
            cancellation_penalty_pkr: cancelMeta.penaltyPkr || incoming.cancellation_penalty_pkr || 0,
          }
        : incoming;
    if (!existing) return normalizedIncoming;
    const existingIsCancelled = existing.status === 'cancelled';
    const incomingIsCancelled = normalizedIncoming.status === 'cancelled';
    const existingRank = BOOKING_STAGE_RANK[String(existing.status || '').toLowerCase()] || 0;
    const incomingRank = BOOKING_STAGE_RANK[String(normalizedIncoming.status || '').toLowerCase()] || 0;
    const preferIncoming =
      incomingIsCancelled && !existingIsCancelled
        ? true
        : existingIsCancelled && !incomingIsCancelled && normalizedIncoming.status !== 'completed'
        ? false
        : incomingRank >= existingRank;
    const primary = preferIncoming ? normalizedIncoming : existing;
    const secondary = preferIncoming ? existing : normalizedIncoming;
    const mergedOffersMap = new Map<string, any>();
    for (const o of Array.isArray(secondary.offers) ? secondary.offers : []) {
      const k = String(o?.id || o?.partner_id || '');
      if (k) mergedOffersMap.set(k, o);
    }
    for (const o of Array.isArray(primary.offers) ? primary.offers : []) {
      const k = String(o?.id || o?.partner_id || '');
      if (k) mergedOffersMap.set(k, o);
    }
    const mergedOffers = Array.from(mergedOffersMap.values());
    const mergedAppsMap = new Map<string, any>();
    for (const a of Array.isArray(secondary.applications) ? secondary.applications : []) {
      const k = String(a?.id || a?.partner_id || '');
      if (k) mergedAppsMap.set(k, a);
    }
    for (const a of Array.isArray(primary.applications) ? primary.applications : []) {
      const k = String(a?.id || a?.partner_id || '');
      if (k) mergedAppsMap.set(k, a);
    }
    const mergedApps = Array.from(mergedAppsMap.values());
    const preservedMode: 'go_now' | 'schedule' =
      (existing.booking_mode === 'go_now' && !normalizedIncoming.package_id) ||
      (normalizedIncoming.booking_mode === 'go_now' && !existing.package_id)
        ? 'go_now'
        : primary.booking_mode || secondary.booking_mode;
    return {
      ...secondary,
      ...primary,
      booking_mode: preservedMode,
      schedule_days:
        preservedMode === 'go_now'
          ? []
          : Array.isArray(primary.schedule_days) && primary.schedule_days.length > 0
          ? primary.schedule_days
          : secondary.schedule_days,
      status: primary.status,
      partner_id: primary.partner_id || secondary.partner_id || null,
      partner_name: primary.partner_name || secondary.partner_name || undefined,
      partner_phone: primary.partner_phone || secondary.partner_phone || undefined,
      partner_whatsapp: primary.partner_whatsapp || secondary.partner_whatsapp || undefined,
      partner_vehicle_name: primary.partner_vehicle_name || secondary.partner_vehicle_name || undefined,
      partner_vehicle_number: primary.partner_vehicle_number || secondary.partner_vehicle_number || undefined,
      partner_selfie_url: primary.partner_selfie_url || secondary.partner_selfie_url || undefined,
      partner_masked_number: existing.partner_masked_number || incoming.partner_masked_number,
      partner_lat: primary.partner_lat ?? secondary.partner_lat,
      partner_lng: primary.partner_lng ?? secondary.partner_lng,
      agreed_fare_pkr: primary.agreed_fare_pkr || secondary.agreed_fare_pkr,
      total_bill_pkr: primary.total_bill_pkr || secondary.total_bill_pkr,
      map_viewport: existing.map_viewport || incoming.map_viewport,
      offers: mergedOffers.length > 0 ? mergedOffers : undefined,
      applications: mergedApps.length > 0 ? mergedApps : undefined,
    };
  };

  const loadAll = useCallback(async () => {
    if (!token) return;
    if (isLocalOnlySessionToken(token)) {
      if (!authReady) return;
      let upgradedToken: string | null = null;
      if (firebaseUser) {
        upgradedToken = await refreshSessionTokenFromFirebase('passenger');
      }
      if (!upgradedToken || isLocalOnlySessionToken(upgradedToken)) {
        const activeUserId = user?.id || getStoredRoleUser<User>('passenger')?.id;
        const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, activeUserId);
        const cloudMapped = Array.isArray(myPassengerRides) ? myPassengerRides.map(mapAvailableRideToBooking) : [];
        const local = readLocalPassengerBookings(storageUid, [activeUserId]);
        const mergedMap = new Map<string, Booking>();
        for (const b of local) {
          if (b?.id) mergedMap.set(b.id, b);
        }
        for (const cb of cloudMapped) {
          if (cb?.id) mergedMap.set(cb.id, mergeBookingPreservingProgression(mergedMap.get(cb.id), cb));
        }
        setBookings(
          Array.from(mergedMap.values())
            .filter((b) => !isPassengerRideRetentionExpired(b))
            .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
        );
        setUser((prev) => prev || getStoredRoleUser<User>('passenger', storageUid));
        if (myWalletCloud || myTopupRequestsCloud.length > 0) {
          setWallet((prev) => ({
            ...prev,
            balancePkr: myWalletCloud?.role === 'passenger' ? Number(myWalletCloud.balancePkr || 0) : prev.balancePkr,
            transactions: mergePassengerWalletTransactions(prev.transactions, myTopupRequestsCloud),
          }));
        }
        void loadDemand();
        return;
      }
    }
    const [meRes, bkRes, wlRes, ntRes, tkRes] = await Promise.allSettled([
      apiRequest<{ user: User }>('/api/auth/me', { role: 'passenger' }),
      apiRequest<{ bookings: Booking[] }>('/api/passenger/bookings', { role: 'passenger' }),
      apiRequest<typeof wallet>('/api/passenger/wallet', { role: 'passenger' }),
      apiRequest<{ notifications: AppNotification[] }>('/api/passenger/notifications', { role: 'passenger' }),
      apiRequest<{ tickets: SupportTicket[] }>('/api/passenger/support', { role: 'passenger' }),
    ]);

    const meErr = meRes.status === 'rejected' ? meRes.reason : null;
    const bkErr = bkRes.status === 'rejected' ? bkRes.reason : null;

    if (meRes.status === 'fulfilled' && meRes.value?.user) {
      const nextMe: User = {
        ...meRes.value.user,
        ...(firebaseUser?.uid ? { firebase_uid: firebaseUser.uid } : {}),
      };
      const nextUid = resolveStorageUid(firebaseUser?.uid, nextMe.id);
      setUser(nextMe);
      setStoredRoleUser('passenger', nextMe, nextUid);
    }

    const activeUserId =
      (meRes.status === 'fulfilled' ? meRes.value?.user?.id : undefined) ||
      user?.id ||
      getStoredRoleUser<User>('passenger')?.id;
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, activeUserId);
    const cloudMapped = Array.isArray(myPassengerRides) ? myPassengerRides.map(mapAvailableRideToBooking) : [];

    if (bkRes.status === 'fulfilled' && Array.isArray(bkRes.value?.bookings)) {
      const serverList = bkRes.value.bookings;
      const localList = readLocalPassengerBookings(storageUid, [activeUserId]);
      const mergedMap = new Map<string, Booking>();
      for (const b of localList) {
        if (b?.id && (b.id.startsWith('BK-') || b.status === 'cancelled')) mergedMap.set(b.id, b);
      }
      for (const b of serverList) {
        if (b?.id) mergedMap.set(b.id, mergeBookingPreservingProgression(mergedMap.get(b.id), b));
      }
      for (const cb of cloudMapped) {
        if (cb?.id) {
          mergedMap.set(cb.id, mergeBookingPreservingProgression(mergedMap.get(cb.id), cb));
        }
      }
      const combined = Array.from(mergedMap.values())
        .filter((b) => !isPassengerRideRetentionExpired(b))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

      setBookings((prev) => {
        const prevConfirmedIds = new Set(
          (Array.isArray(prev) ? prev : [])
            .filter((b) => isActiveBookingStatus(b.status))
            .map((b) => b.id)
        );
        const newlyConfirmedBooking = combined.find(
          (b) =>
            isActiveBookingStatus(b.status) &&
            prev.length > 0 &&
            !prevConfirmedIds.has(b.id) &&
            !announcedConfirmedIdsRef.current.has(b.id)
        );
        if (newlyConfirmedBooking) {
          announcedConfirmedIdsRef.current.add(newlyConfirmedBooking.id);
          playNotificationBell(bellSoundRef.current, 3);
          sendRideBrowserNotification(
            tr(lang, 'Ride Confirmed & Active!', 'آپ کی رائیڈ کنفرم ہو کر ایکٹیو ہو گئی!'),
            `${newlyConfirmedBooking.pickup_address} → ${newlyConfirmedBooking.dropoff_address}`,
            'ride_requests'
          );
        }
        return combined;
      });
    } else if (
      bkErr &&
      (isBackendOfflineError(bkErr) || isLocalOnlySessionToken(token))
    ) {
      setBookings(() => {
        const local = readLocalPassengerBookings(storageUid, [activeUserId]);
        const mergedMap = new Map<string, Booking>();
        for (const b of local) {
          if (b?.id) mergedMap.set(b.id, b);
        }
        for (const cb of cloudMapped) {
          if (cb?.id) {
            mergedMap.set(cb.id, mergeBookingPreservingProgression(mergedMap.get(cb.id), cb));
          }
        }
        return Array.from(mergedMap.values())
          .filter((b) => !isPassengerRideRetentionExpired(b))
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      });
      setUser((prev) => prev || getStoredRoleUser<User>('passenger', storageUid));
    } else if (isSessionRejectedError(bkErr) || (isSessionRejectedError(meErr) && bkRes.status !== 'fulfilled')) {
      if (firebaseUser) {
        try {
          const freshIdToken = await firebaseUser.getIdToken(true);
          const refreshed = await apiRequest<{ token: string; user: User }>('/api/auth/google/firebase', {
            method: 'POST',
            body: { idToken: freshIdToken, role: 'passenger', city: user?.city || 'Islamabad' },
          });
          if (refreshed?.token && refreshed?.user) {
            const enriched: User = { ...refreshed.user, firebase_uid: firebaseUser.uid };
            setRoleToken('passenger', refreshed.token, firebaseUser.uid);
            setStoredRoleUser('passenger', enriched, firebaseUser.uid);
            setToken(refreshed.token);
            setUser(enriched);
            return;
          }
        } catch {
          // Keep Firebase session alive locally instead of logging out on backend restart
        }
        try {
          const fallbackIdToken = await firebaseUser.getIdToken();
          const fbTk = `pr_fb_${fallbackIdToken.slice(0, 32)}`;
          setRoleToken('passenger', fbTk, firebaseUser.uid);
          setToken(fbTk);
          return;
        } catch {
          // fall through
        }
      }
      setRoleToken('passenger', null);
      setToken(null);
      setUser(null);
      return;
    }

    const cloudWalletBal =
      myWalletCloud && myWalletCloud.role === 'passenger' ? Number(myWalletCloud.balancePkr || 0) : 0;

    if (wlRes.status === 'fulfilled' && wlRes.value && typeof wlRes.value.balancePkr === 'number') {
      setWallet({
        balancePkr: Math.max(wlRes.value.balancePkr || 0, cloudWalletBal),
        totalPaymentsPkr: wlRes.value.totalPaymentsPkr || 0,
        outstandingPkr: wlRes.value.outstandingPkr || 0,
        transactions: mergePassengerWalletTransactions(
          Array.isArray(wlRes.value.transactions) ? wlRes.value.transactions : [],
          myTopupRequestsCloud
        ),
      });
    } else if (myWalletCloud || myTopupRequestsCloud.length > 0) {
      setWallet((prev) => ({
        ...prev,
        balancePkr: myWalletCloud?.role === 'passenger' ? Number(myWalletCloud.balancePkr || 0) : prev.balancePkr,
        transactions: mergePassengerWalletTransactions(prev.transactions, myTopupRequestsCloud),
      }));
    }
    if (ntRes.status === 'fulfilled' && Array.isArray(ntRes.value?.notifications)) {
      setNotifications(ntRes.value.notifications);
    }
    if (tkRes.status === 'fulfilled' && Array.isArray(tkRes.value?.tickets)) {
      setTickets(tkRes.value.tickets);
    }
    void loadDemand();
  }, [
    token,
    authReady,
    loadDemand,
    lang,
    user?.id,
    user?.firebase_uid,
    firebaseUser,
    myPassengerRides,
    myWalletCloud,
    myTopupRequestsCloud,
  ]);

  useEffect(() => {
    if (token) {
      if (isLocalOnlySessionToken(token) && !authReady) return;
      loadAll();
    } else {
      void loadDemand();
    }
  }, [token, authReady, loadAll, loadDemand]);

  useEffect(() => {
    const onLocalCancel = (ev: Event) => {
      const detail = (ev as CustomEvent<{ bookingId?: string; reasonCode?: string; reasonText?: string }>)?.detail;
      const cancelId = detail?.bookingId;
      if (!cancelId) return;
      setBookings((prev) =>
        (Array.isArray(prev) ? prev : []).map((b) =>
          b.id === cancelId
            ? {
                ...b,
                status: 'cancelled',
                cancelled_by_role: 'passenger',
                cancellation_reason: detail?.reasonText || detail?.reasonCode || b.cancellation_reason || '',
              }
            : b
        )
      );
    };
    window.addEventListener('pr:booking-cancelled-locally', onLocalCancel);
    return () => window.removeEventListener('pr:booking-cancelled-locally', onLocalCancel);
  }, []);

  // Real-time cloud sync when partner accepts/progresses OR admin clears/deletes a ride in Firestore
  useEffect(() => {
    if (!token || !ridesSyncReady) return;
    const cloudMapped = Array.isArray(myPassengerRides) ? myPassengerRides.map(mapAvailableRideToBooking) : [];
    const cloudIds = new Set(cloudMapped.map((cb) => cb.id));
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
    const nowMs = Date.now();
    const isVerifiedCloud = Boolean(firebaseUser);

    for (const cb of cloudMapped) {
      if (isBookingCancelledLocally(cb.id) && cb.status !== 'cancelled' && cb.status !== 'completed') {
        cb.status = 'cancelled';
        cb.cancelled_by_role = cb.cancelled_by_role || 'passenger';
        if (isVerifiedCloud && !purgedCloudIdsRef.current.has(`cancel:${cb.id}`)) {
          purgedCloudIdsRef.current.add(`cancel:${cb.id}`);
          void cancelAvailableRideInFirestore(cb.id).catch(() => false);
        }
      }
      if (storageUid) saveLocalPassengerBooking(cb, storageUid);
      if (
        isVerifiedCloud &&
        ['searching', 'negotiating'].includes(String(cb.status || '').toLowerCase()) &&
        !cb.partner_id &&
        isPassengerRideRetentionExpired(cb, nowMs) &&
        !purgedCloudIdsRef.current.has(cb.id)
      ) {
        purgedCloudIdsRef.current.add(cb.id);
        void deleteAvailableRideInFirestore(cb.id).catch(() => false);
      }
    }

    // If cloud is verified & synced, purge any stale open/active rides that Admin cleared or deleted from Firestore
    const isDeletedFromCloud = (b: Booking): boolean => {
      if (!isVerifiedCloud || !b?.id || !b.id.startsWith('BK-')) return false;
      if (cloudIds.has(b.id)) return false;
      if (['completed', 'cancelled'].includes(String(b.status || '').toLowerCase())) return false;
      const createdMs = b.created_at ? new Date(b.created_at).getTime() : 0;
      // Allow a 12-second grace window for a brand-new booking currently being written to Firestore
      return !createdMs || nowMs - createdMs > 12_000;
    };

    if (isVerifiedCloud && storageUid) {
      try {
        const key = getLocalPassengerBookingsKey(storageUid);
        const raw = localStorage.getItem(key);
        if (raw) {
          const existing = JSON.parse(raw) as Booking[];
          if (Array.isArray(existing)) {
            const cleaned = existing.filter((b) => !isDeletedFromCloud(b));
            if (cleaned.length !== existing.length) {
              localStorage.setItem(key, JSON.stringify(cleaned));
            }
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    setBookings((prev) => {
      const prevList = Array.isArray(prev) ? prev : [];
      const prevConfirmedIds = new Set(
        prevList.filter((b) => isActiveBookingStatus(b.status)).map((b) => b.id)
      );
      const map = new Map<string, Booking>();
      for (const b of prevList) {
        if (b?.id && !isDeletedFromCloud(b)) map.set(b.id, b);
      }
      for (const cb of cloudMapped) {
        if (!cb?.id) continue;
        map.set(cb.id, mergeBookingPreservingProgression(map.get(cb.id), cb));
      }
      const next = Array.from(map.values())
        .filter((b) => !isPassengerRideRetentionExpired(b))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const newlyConfirmed = next.find(
        (b) =>
          isActiveBookingStatus(b.status) &&
          prevList.length > 0 &&
          !prevConfirmedIds.has(b.id) &&
          !announcedConfirmedIdsRef.current.has(b.id)
      );
      if (newlyConfirmed) {
        announcedConfirmedIdsRef.current.add(newlyConfirmed.id);
        playNotificationBell(bellSoundRef.current, 3);
        sendRideBrowserNotification(
          tr(lang, 'Ride Confirmed & Active!', 'آپ کی رائیڈ کنفرم ہو کر ایکٹیو ہو گئی!'),
          `${newlyConfirmed.pickup_address} → ${newlyConfirmed.dropoff_address}`,
          'ride_requests'
        );
      }
      return next;
    });
  }, [
    myPassengerRides,
    ridesSyncReady,
    token,
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    user?.firebase_uid,
    user?.id,
    lang,
    deleteAvailableRideInFirestore,
  ]);

  // Real-time cloud sync for Passenger Wallet balance & top-up request statuses
  useEffect(() => {
    if (!token || !authReady || !firebaseUser) return;
    setWallet((prev) => {
      const cloudBal =
        myWalletCloud && myWalletCloud.role === 'passenger' ? Number(myWalletCloud.balancePkr || 0) : null;
      const nextBal =
        cloudBal !== null
          ? token.startsWith('pr_fb_')
            ? cloudBal
            : Math.max(prev.balancePkr, cloudBal)
          : prev.balancePkr;
      return {
        ...prev,
        balancePkr: nextBal,
        transactions: mergePassengerWalletTransactions(prev.transactions, myTopupRequestsCloud),
      };
    });
  }, [token, authReady, firebaseUser?.uid, myWalletCloud, myTopupRequestsCloud]);

  // Automatic 10s prune ticker: removes >5m expired instant rides and >60h scheduled rides cleanly
  useEffect(() => {
    if (!token) return;
    const pruneExpired = () => {
      const now = Date.now();
      const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
      setBookings((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        const expiredItems = prev.filter((b) => isPassengerRideRetentionExpired(b, now));
        if (expiredItems.length === 0) return prev;
        const kept = prev.filter((b) => !isPassengerRideRetentionExpired(b, now));
        if (storageUid && storageUid !== 'guest' && storageUid !== 'local-passenger') {
          try {
            localStorage.setItem(getLocalPassengerBookingsKey(storageUid), JSON.stringify(kept.slice(0, 50)));
          } catch {
            // ignore storage errors
          }
        }
        if (firebaseUser) {
          for (const exp of expiredItems) {
            if (!purgedCloudIdsRef.current.has(exp.id)) {
              purgedCloudIdsRef.current.add(exp.id);
              void deleteAvailableRideInFirestore(exp.id).catch(() => false);
            }
          }
        }
        return kept;
      });
    };
    const pruneTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      pruneExpired();
    }, 15000);
    return () => window.clearInterval(pruneTimer);
  }, [token, firebaseUser?.uid, user?.firebase_uid, user?.id, deleteAvailableRideInFirestore]);

  useEffect(() => {
    if (!token) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadAll();
    }, 25000);
    const onFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadAll();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [token, loadAll]);

  useEffect(() => {
    const onBellUpdated = () => {
      setBellSound(getSavedRideBellSound('passenger'));
    };
    window.addEventListener('pr:bell-updated', onBellUpdated);
    return () => window.removeEventListener('pr:bell-updated', onBellUpdated);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const incomingCallId = params.get('incomingCall');
      if (incomingCallId) {
        try {
          sessionStorage.setItem('pr_pending_incoming_call_booking_id', incomingCallId);
        } catch {
          // ignore
        }
        setTab('bookings');
        if (bellSoundRef.current !== 'muted') {
          playRideBell(bellSoundRef.current, 20000);
        }
        window.dispatchEvent(
          new CustomEvent('pr:incoming-ride-call-wake', { detail: { bookingId: incomingCallId } })
        );
        void loadAll();
        params.delete('incomingCall');
        const nextSearch = params.toString();
        const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch {
      // ignore
    }

    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    if (!sw) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data || {};
      if (data.type === 'PR_PUSH_IN_APP_CALL' || data.type === 'PR_INCOMING_CALL_OPEN') {
        const callBookingId = String(data.bookingId || data.payload?.bookingId || '').trim();
        if (callBookingId) {
          try {
            sessionStorage.setItem('pr_pending_incoming_call_booking_id', callBookingId);
          } catch {
            // ignore
          }
          setTab('bookings');
          if (bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, 20000);
          }
          window.dispatchEvent(
            new CustomEvent('pr:incoming-ride-call-wake', { detail: { bookingId: callBookingId } })
          );
        }
        void loadAll();
      }
    };
    sw.addEventListener('message', onSwMessage);
    return () => sw.removeEventListener('message', onSwMessage);
  }, [loadAll]);

  const wsRef = useRoleWebSocket('passenger', token, (event, data) => {
    if (event === 'config:updated') {
      window.dispatchEvent(new Event('pr:refresh-config'));
    } else if (event === 'route:seat_updated' || event === 'route:seat_booked') {
      window.dispatchEvent(new CustomEvent('pr:route-seat-updated', { detail: data }));
    } else if (event === 'call:offer' && data?.bookingId && data?.sdp) {
      playRideBell(bellSoundRef.current, 20000);
      window.dispatchEvent(new CustomEvent('pr:incoming-ride-call', { detail: data }));
    } else if (event === 'booking:in_app_call_ring' && data?.bookingId) {
      try {
        sessionStorage.setItem('pr_pending_incoming_call_booking_id', String(data.bookingId));
      } catch {
        // ignore
      }
      playRideBell(bellSoundRef.current === 'muted' ? 'soft_gold' : bellSoundRef.current, 20000);
      sendRideBrowserNotification(
        `📞 ${data.fromName || tr(lang, 'PRO Captain', 'پرو کیپٹن')} · ${tr(lang, 'Incoming App Call', 'ان ایپ کال')}`,
        tr(lang, 'Tap to open and answer the call now.', 'کال اٹھانے کے لیے ابھی ٹیپ کریں۔'),
        'incoming_calls',
        { bookingId: String(data.bookingId), url: `/?portal=passenger&incomingCall=${encodeURIComponent(String(data.bookingId))}` }
      );
      setTab('bookings');
      window.dispatchEvent(new CustomEvent('pr:incoming-ride-call-wake', { detail: data }));
    } else if (event === 'map:viewport' && data?.bookingId && data?.viewport) {
      setBookings((prev) =>
        (Array.isArray(prev) ? prev : []).map((b) =>
          b.id === data.bookingId ? { ...b, map_viewport: data.viewport } : b
        )
      );
    } else if (event === 'partner:location') {
      const validCoord = extractValidGpsCoord(data?.lat, data?.lng);
      if (validCoord && data?.bookingId) {
        setLivePartnerLocations((prev) => ({
          ...prev,
          [data.bookingId]: validCoord,
        }));
      }
      if (data?.bookingId && data?.mapViewport) {
        setBookings((prev) =>
          (Array.isArray(prev) ? prev : []).map((b) =>
            b.id === data.bookingId ? { ...b, map_viewport: data.mapViewport } : b
          )
        );
      }
      if (validCoord && data?.partnerId) {
        window.dispatchEvent(new CustomEvent('pr:live-driver-location', { detail: { ...data, ...validCoord } }));
      }
    } else if (
      ['booking:offer', 'booking:updated', 'booking:chain_promoted', 'notification:new'].includes(event)
    ) {
      if ((event === 'booking:updated' || event === 'booking:chain_promoted') && data?.bookingId && data?.status) {
        setBookings((prev) =>
          (Array.isArray(prev) ? prev : []).map((b) =>
            b.id === data.bookingId
              ? mergeBookingPreservingProgression(b, {
                  ...b,
                  status: data.status,
                  ...(data.partnerId ? { partner_id: data.partnerId } : {}),
                  ...(Number.isFinite(Number(data.partnerLat)) ? { partner_lat: Number(data.partnerLat) } : {}),
                  ...(Number.isFinite(Number(data.partnerLng)) ? { partner_lng: Number(data.partnerLng) } : {}),
                })
              : b
          )
        );
      }
      if (event === 'booking:offer' || event === 'booking:updated' || event === 'booking:chain_promoted') {
        playNotificationBell(bellSoundRef.current, 3);
        if ((event === 'booking:updated' || event === 'booking:chain_promoted') && data?.status === 'confirmed') {
          sendRideBrowserNotification(
            tr(lang, 'Booking Confirmed!', 'بُکنگ کنفرم ہو گئی!'),
            tr(lang, 'Your captain has been assigned and is heading your way.', 'آپ کا کیپٹن مقرر ہو گیا ہے اور آپ کی طرف آ رہا ہے۔')
          );
        }
      }
      void loadAll();
    }
  });

  // Stream live passenger GPS during confirmed/active rides so both driver & map viewport auto-zoom stay synced
  const activeConfirmedBookingId = useMemo(() => {
    const active = (Array.isArray(bookings) ? bookings : []).find((b) =>
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(b?.status || '').toLowerCase())
    );
    return active?.id || null;
  }, [bookings]);

  // Silently capture & reverse-geocode current GPS whenever permission is already granted
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    const captureGrantedGps = () => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (cancelled) return;
          const valid = extractValidGpsCoord(pos.coords.latitude, pos.coords.longitude);
          if (!valid) return;
          setPassengerLiveLocation(valid);
          const area = await reverseGeocodeCoordinates(valid.lat, valid.lng);
          if (!cancelled && area) setPassengerLiveGpsLabel(area);
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 60000, timeout: 7000 }
      );
    };
    if (typeof navigator.permissions?.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (status.state === 'granted') {
            captureGrantedGps();
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!token || !activeConfirmedBookingId || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }
    const pushPassengerGps = (lat: number, lng: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const valid = extractValidGpsCoord(lat, lng);
      if (!valid) return;
      setPassengerLiveLocation(valid);
      const now = Date.now();
      if (now - lastPassengerLocPushRef.current < 6000) return;
      lastPassengerLocPushRef.current = now;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            event: 'passenger:location',
            data: { bookingId: activeConfirmedBookingId, lat: valid.lat, lng: valid.lng },
          })
        );
      } else if (!token.startsWith('pr_fb_')) {
        void apiRequest(`/api/passenger/bookings/${activeConfirmedBookingId}/location`, {
          method: 'POST',
          role: 'passenger',
          body: { lat: valid.lat, lng: valid.lng },
        }).catch(() => {});
      }
    };
    const watchId = navigator.geolocation.watchPosition(
      (pos) => pushPassengerGps(pos.coords.latitude, pos.coords.longitude),
      () => {},
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 12000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [token, activeConfirmedBookingId, wsRef]);

  const handleBookingCreated = useCallback(
    (created: Booking) => {
      const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
      saveLocalPassengerBooking(created, storageUid);
      setBookings((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return [created, ...list.filter((b) => b.id !== created.id)];
      });
    },
    [user?.id, user?.firebase_uid, firebaseUser?.uid]
  );

  const handleLogout = () => {
    const staleUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
    setExplicitLogout(true);
    setRoleToken('passenger', null, staleUid);
    setStoredRoleUser('passenger', null, staleUid);
    setRoleToken('partner', null, staleUid);
    setStoredRoleUser('partner', null, staleUid);
    setToken(null);
    setUser(null);
    setBookings([]);
    setWallet({ balancePkr: 0, totalPaymentsPkr: 0, outstandingPkr: 0, transactions: [] });
    setNotifications([]);
    setTickets([]);
    setLivePartnerLocations({});
    activeStorageUidRef.current = null;
    void signOutFirebase().catch(() => {});
  };

  const handleAuthSuccess = (tk: string, u: User) => {
    const nextUid = resolveStorageUid(u.firebase_uid || firebaseUser?.uid, u.id);
    purgePassengerNonMatchingState(nextUid, [u.id]);
    setRoleToken('passenger', tk, nextUid);
    setStoredRoleUser('passenger', u, nextUid);
    activeStorageUidRef.current = nextUid;
    setToken(tk);
    setUser(u);
    setBookings(readLocalPassengerBookings(nextUid, [u.id]));
    setWallet({ balancePkr: 0, totalPaymentsPkr: 0, outstandingPkr: 0, transactions: [] });
    setNotifications([]);
    setTickets([]);
    setLivePartnerLocations({});
    setShowAuthModal(false);
    setAuthPromptBanner(undefined);
  };

  const safeNotifications = Array.isArray(notifications) ? notifications : [];
  const safeBookings = Array.isArray(bookings) ? bookings : [];

  const mergedLivePartnerLocations = useMemo(() => {
    const map: Record<string, { lat: number; lng: number }> = {};
    for (const [key, loc] of Object.entries(livePartnerLocations || {})) {
      const valid = extractValidGpsCoord(loc?.lat, loc?.lng);
      if (valid) map[key] = valid;
    }
    for (const [uid, op] of Object.entries(onlinePartnersMap || {})) {
      const valid = extractValidGpsCoord(op?.lat, op?.lng);
      if (valid) {
        map[uid] = valid;
      }
    }
    for (const b of safeBookings) {
      if (!b?.id) continue;
      if (b.partner_id && map[b.partner_id]) {
        map[b.id] = map[b.partner_id];
      } else {
        const validBookingLoc = extractValidGpsCoord(b.partner_lat, b.partner_lng);
        if (validBookingLoc) {
          map[b.id] = validBookingLoc;
          if (b.partner_id) {
            map[b.partner_id] = validBookingLoc;
          }
        }
      }
    }
    return map;
  }, [livePartnerLocations, onlinePartnersMap, safeBookings]);

  const activeAssignedRide = useMemo(() => {
    return (
      safeBookings.find(
        (b) =>
          ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(b.status || '').toLowerCase()) &&
          Boolean(b.partner_id)
      ) || null
    );
  }, [safeBookings]);

  const assignedDriverCoord = useMemo(() => {
    if (!activeAssignedRide) return null;
    return (
      mergedLivePartnerLocations[activeAssignedRide.id] ||
      (activeAssignedRide.partner_id ? mergedLivePartnerLocations[activeAssignedRide.partner_id] : null) ||
      extractValidGpsCoord(activeAssignedRide.partner_lat, activeAssignedRide.partner_lng) ||
      null
    );
  }, [activeAssignedRide, mergedLivePartnerLocations]);

  const assignedTargetType =
    String(activeAssignedRide?.status || '').toLowerCase() === 'started' ? 'dropoff' : 'pickup';
  const assignedTargetLat =
    assignedTargetType === 'dropoff' ? activeAssignedRide?.dropoff_lat : activeAssignedRide?.pickup_lat;
  const assignedTargetLng =
    assignedTargetType === 'dropoff' ? activeAssignedRide?.dropoff_lng : activeAssignedRide?.pickup_lng;

  const assignedDriverRoadDistance = useLiveRoadDistance({
    fromLat: assignedDriverCoord?.lat,
    fromLng: assignedDriverCoord?.lng,
    toLat: assignedTargetLat,
    toLng: assignedTargetLng,
    enabled: Boolean(
      activeAssignedRide &&
        assignedDriverCoord &&
        Number.isFinite(Number(assignedTargetLat)) &&
        Number.isFinite(Number(assignedTargetLng))
    ),
  });

  assignedDriverRoadRef.current = useMemo(() => {
    if (!activeAssignedRide) return null;
    const farePkr = Number(activeAssignedRide.agreed_fare_pkr || activeAssignedRide.proposed_fare_pkr || 0);
    return {
      rideId: activeAssignedRide.id,
      status: activeAssignedRide.status,
      target: assignedTargetType,
      driverName: activeAssignedRide.partner_name || 'Assigned Pro Partner',
      vehicle: activeAssignedRide.partner_vehicle_name || activeAssignedRide.vehicle_category_name || 'Vehicle',
      plate: activeAssignedRide.partner_vehicle_number || '',
      farePkr,
      tripDistanceKm: activeAssignedRide.distance_km || null,
      liveDistanceKm: assignedDriverRoadDistance?.distanceKm ?? null,
      liveEtaMin: assignedDriverRoadDistance?.durationMin ?? null,
      distanceSource: assignedDriverRoadDistance
        ? assignedDriverRoadDistance.isOfficialRoad
          ? 'official_road_route'
          : 'approx_estimate'
        : 'driver_gps_pending',
    };
  }, [activeAssignedRide, assignedTargetType, assignedDriverRoadDistance]);

  const unreadCount = safeNotifications.filter((n) => n.is_read === 0).length;
  const openBookingsCount = safeBookings.filter((b) => isBookingActiveOnDashboard(b)).length;

  const passengerLiveContextSummary = useMemo(() => {
    const frequent = extractFrequentDailyRoutes(safeBookings).slice(0, 2);
    const active = safeBookings
      .filter((b) =>
        ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
      )
      .slice(0, 3)
      .map(
        (b) =>
          `${b.id} (${b.booking_mode}, status=${b.status}, ${b.pickup_address} -> ${b.dropoff_address}, Rs.${b.agreed_fare_pkr || b.proposed_fare_pkr})`
      );
    const gpsStr = passengerLiveLocation
      ? `${passengerLiveLocation.lat.toFixed(5)},${passengerLiveLocation.lng.toFixed(5)}`
      : 'Not cached yet (will request browser GPS on prepare_passenger_ride)';
    const assignedDriverLiveLine = activeAssignedRide
      ? assignedDriverRoadDistance
        ? `Ride ${activeAssignedRide.id} (status=${activeAssignedRide.status}) | Driver=${activeAssignedRide.partner_name || 'Assigned'} | Vehicle=${activeAssignedRide.partner_vehicle_name || activeAssignedRide.vehicle_category_name || 'Car'}${activeAssignedRide.partner_vehicle_number ? ` [${activeAssignedRide.partner_vehicle_number}]` : ''} | Fare=Rs.${activeAssignedRide.agreed_fare_pkr || activeAssignedRide.proposed_fare_pkr} | DistanceTo${assignedTargetType === 'dropoff' ? 'Dropoff' : 'Pickup'}=${assignedDriverRoadDistance.distanceKm} km | ETA=${assignedDriverRoadDistance.durationMin} min (${assignedDriverRoadDistance.isOfficialRoad ? 'official road route' : 'approx estimate'})`
        : `Ride ${activeAssignedRide.id} (status=${activeAssignedRide.status}) | Driver=${activeAssignedRide.partner_name || 'Assigned'} | Vehicle=${activeAssignedRide.partner_vehicle_name || activeAssignedRide.vehicle_category_name || 'Car'}${activeAssignedRide.partner_vehicle_number ? ` [${activeAssignedRide.partner_vehicle_number}]` : ''} | Live driver GPS pending`
      : 'No assigned driver active right now';
    return [
      `Role: Passenger`,
      `Name: ${effectiveUser.full_name}`,
      `City: ${effectiveUser.city || 'Islamabad'}`,
      `OperatingArea: ${effectiveUser.operating_area || 'not_specified'}`,
      `Authenticated: ${isAuthenticated}`,
      `ScreenTab: ${tab}`,
      `GPS: ${gpsStr}`,
      `CurrentArea: ${passengerLiveGpsLabel || 'Unknown (auto-detects via GPS)'}`,
      `AssignedDriverLive: ${assignedDriverLiveLine}`,
      `TopDailyRoutes: ${frequent.length ? frequent.map((r) => `${r.pickupAddress} -> ${r.dropoffAddress} (${r.count}x)`).join(' | ') : 'None yet'}`,
      `ActiveOrPendingRides: ${active.length ? active.join(' | ') : 'None'}`,
    ].join('\n');
  }, [safeBookings, passengerLiveLocation, passengerLiveGpsLabel, effectiveUser.full_name, effectiveUser.city, effectiveUser.operating_area, isAuthenticated, tab, activeAssignedRide, assignedDriverRoadDistance, assignedTargetType]);

  const navItems: Array<{ id: PassengerTab; label: string; icon: any; badge?: number }> = [
    { id: 'home', label: t(lang, 'home'), icon: Home },
    { id: 'bookings', label: t(lang, 'myBookings'), icon: CarFront, badge: openBookingsCount || undefined },
    { id: 'wallet', label: t(lang, 'wallet'), icon: WalletIcon },
    { id: 'notifications', label: t(lang, 'notifications'), icon: Bell, badge: unreadCount || undefined },
    { id: 'support', label: t(lang, 'support'), icon: HelpCircle },
    { id: 'profile', label: t(lang, 'profile'), icon: UserIcon },
  ];

  const hideChrome = tab === 'home' && bookingFullScreen;
  const isClassicHome = tab === 'home' && passengerHomeStyle === 'classic';
  const isLiteHome = tab === 'home' && passengerHomeStyle === 'lite';

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col md:flex-row transition-colors ${
        isClassicHome
          ? themePalette.rootBg
          : isDark
          ? 'bg-ds-obsidian-deep text-ds-canvas-soft'
          : 'bg-ds-surface-warm text-ds-text'
      }`}
    >
      {/* Desktop Obsidian Black Sidebar — Strictly Passenger Navigation Only */}
      <aside className="hidden md:flex md:w-64 bg-ds-obsidian text-white flex-col justify-between p-5 shrink-0 sticky top-0 h-screen">
        <div className="space-y-6">
          <button type="button" onClick={() => setTab('home')} className="text-left">
            <BrandLogo dark />
          </button>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') setProfileSection('overview');
                    if (item.id === 'bookings') setBookingsSubTab(undefined);
                    setTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    active
                      ? 'bg-ds-gold text-ds-text font-bold'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="font-mono text-ds-micro font-bold px-1.5 py-0.5 rounded bg-red-600 text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="w-full mt-2 flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-bold bg-gradient-to-r from-ds-gold/20 to-ds-gold-bright/10 border border-ds-gold/50 text-ds-gold-bright hover:brightness-110 transition-all"
            >
              <span className="flex items-center gap-3">
                <ScanLine className="w-4 h-4" />
                <span>{tr(lang, 'QR Scanner & Attendance', 'کیو آر سکینر و حاضری')}</span>
              </span>
            </button>
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-zinc-800">
          <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
            <p className="text-xs font-bold text-ds-gold">
              {isAuthenticated
                ? tr(lang, 'Passenger Account', 'مسافر اکاؤنٹ')
                : tr(lang, 'Guest Mode', 'مہمان موڈ')}
            </p>
            <p className="text-xs text-zinc-300 truncate mt-0.5">{effectiveUser.full_name}</p>
            <p className="text-ds-micro text-zinc-500 font-mono">{effectiveUser.city}</p>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
            className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900"
          >
            <ShieldCheck className="w-4 h-4 text-ds-gold" />
            {lang === 'ur' ? 'ایپ پرمیشنز' : 'App Permissions'}
          </button>
          {isAuthenticated ? (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900"
            >
              <LogOut className="w-4 h-4" />
              {t(lang, 'logout')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthPrompt()}
              className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-ds-gold text-ds-text hover:brightness-105"
            >
              <UserIcon className="w-4 h-4" />
              {tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className={`flex-1 min-h-0 flex flex-col min-w-0 ${hideChrome ? 'pb-0' : tab === 'home' ? 'pb-0' : 'pb-20 md:pb-6'}`}>
        {!hideChrome && !isLiteHome && (
        <header className={
          tab === 'home'
            ? `pr-no-3d pr-no-recolor fixed top-0 left-0 right-0 md:left-64 z-30 px-4 sm:px-6 h-15 flex items-center justify-between gap-2 border-b backdrop-blur-2xl transition-colors ${
                isClassicHome
                  ? themePalette.headerClassicBg
                  : themePalette.headerDefaultBg
              }`
            : isExpressDrawer
            ? 'pr-no-recolor sticky top-0 z-30 px-3.5 sm:px-6 h-14 flex items-center justify-between gap-2 border-b border-[#D4A017]/35 bg-[#0B0D14]/96 text-white backdrop-blur-2xl transition-colors shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
            : `pr-no-recolor sticky top-0 z-20 px-3.5 sm:px-6 h-13 sm:h-14 flex items-center justify-between gap-2 border-b backdrop-blur-xl transition-colors ${themePalette.headerDefaultBg}`
        }>
          <div className="flex items-center gap-2.5 min-w-0 shrink">
            {/* Clean Executive Mobile Header Left (Crisp Metallic PRO RIDER on Classic Home, <- Back + Title on Drawer Pages) */}
            <div className="md:hidden flex items-center gap-2 min-w-0">
              {tab === 'home' ? (
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="text-start select-none cursor-pointer focus:outline-none py-1"
                  aria-label="PRO RIDER"
                >
                  <span className={`font-display font-black tracking-[-0.025em] leading-none inline-flex items-center gap-1.5 ${isClassicHome ? 'text-[20px] sm:text-[21px]' : 'text-[17.5px] sm:text-[19px]'}`}>
                    <span className={`${themePalette.brandProGradient} drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]`}>
                      PRO
                    </span>
                    <span className={isDark ? 'text-white' : 'text-[#111318]'}>
                      RIDER
                    </span>
                    {!isClassicHome && (
                      <span className="ms-0.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-black tracking-wider bg-gradient-to-br from-[#34D399] via-[#10B981] to-[#059669] text-white shadow-[0_2px_12px_rgba(16,185,129,0.5)]">
                        AI
                      </span>
                    )}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setTab('home')}
                    aria-label={tr(lang, 'Back to Map', 'میپ پر واپس')}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isExpressDrawer
                        ? 'border-[#D4A017]/55 bg-[#151824] text-[#F5D266]'
                        : isDark
                        ? 'border-zinc-800 bg-ds-obsidian-soft text-white'
                        : 'border-ds-border-warm bg-white text-ds-text'
                    }`}
                  >
                    {isExpressDrawer ? (
                      <ChevronDown className="w-4.5 h-4.5" />
                    ) : (
                      <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                    )}
                  </button>
                  <div className="min-w-0">
                    {isExpressDrawer && (
                      <span className="block text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#F5D266] leading-none mb-0.5">
                        {tr(lang, 'Pro Express', 'پرو ایکسپریس')}
                      </span>
                    )}
                    <span className="block font-display font-extrabold text-sm tracking-tight truncate leading-tight">
                      {tab === 'bookings'
                        ? tr(lang, 'My Rides', 'میری رائیڈز')
                        : tab === 'wallet'
                        ? tr(lang, 'Wallet', 'والیٹ')
                        : tab === 'profile'
                        ? tr(lang, 'Profile', 'پروفائل')
                        : tab === 'notifications'
                        ? tr(lang, 'Notifications', 'نوٹیفکیشنز')
                        : tr(lang, 'Support', 'مدد')}
                    </span>
                  </div>
                </>
              )}
            </div>

            {tab === 'home' ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 font-display font-black text-[19px] tracking-[-0.025em] leading-none select-none">
                <span className={themePalette.brandProGradient}>
                  PRO
                </span>
                <span className={isDark ? 'text-white' : 'text-[#111318]'}>
                  RIDER
                </span>
                {!isClassicHome && (
                  <span className="ms-0.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-black tracking-wider bg-gradient-to-br from-[#34D399] via-[#10B981] to-[#059669] text-white shadow-[0_2px_12px_rgba(16,185,129,0.5)]">
                    AI
                  </span>
                )}
              </span>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
                <MapPin className="w-3.5 h-3.5 text-ds-gold" />
                <span>{effectiveUser.city}, {tr(lang, 'Pakistan', 'پاکستان')}</span>
              </div>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Desktop-only language control */}
            <div className="hidden sm:flex items-center gap-1.5">
              <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
            </div>

            {/* Always-accessible Clean QR Scanner Quick Action */}
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              aria-label={tr(lang, 'QR Scanner', 'کیو آر سکینر')}
              className={isClassicHome ? themePalette.scanQrClassicBtn : themePalette.scanQrCompactBtn}
            >
              <ScanQrCode className={isClassicHome ? 'w-4 h-4 text-current shrink-0 stroke-[2.2]' : themePalette.scanQrCompactIcon} />
              <span>{tr(lang, 'Scan QR', 'کیو آر سکین')}</span>
            </button>

            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => openAuthPrompt()}
                className="pr-pop-btn px-2.5 sm:px-3 h-9 rounded-full text-ds-micro sm:text-xs font-extrabold bg-ds-gold text-ds-text hover:brightness-105 whitespace-nowrap shrink-0 shadow-xs"
              >
                {tr(lang, 'Sign In', 'لاگ اِن')}
              </button>
            )}

            <PWAInstallButton dark={isDark} lang={lang} compact />

            {tab !== 'home' && uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس')}
                className="md:hidden pr-no-3d pr-no-recolor pr-pop-btn h-9 px-3 rounded-full border-2 border-emerald-200 bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 text-white text-ds-2xs sm:text-xs font-extrabold inline-flex items-center gap-1 shrink-0 shadow-[0_8px_22px_rgba(16,185,129,0.52)] ring-2 ring-emerald-400/35"
              >
                <svg
                  viewBox="0 0 32 32"
                  fill="none"
                  aria-hidden="true"
                  className={`w-[18px] h-[18px] shrink-0 ${lang === 'ur' ? '-scale-x-100' : ''}`}
                >
                  <path
                    d="M12.5 8.2C14.8 8.2 16.4 9.7 16.7 11.7L17.9 13.7C18.2 14.2 17.9 14.9 17.3 15.1L16.7 15.3V16.9C16.7 18.2 15.7 19.2 14.4 19.2H13.4V20.8C13.4 21.8 14.5 22.6 15.8 23.2L17.2 23.8"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M11.6 10.2C9.5 10.6 8.2 12.6 8.6 14.9C8.9 16.5 9.9 17.8 10.6 19.3C10.9 20.1 10.2 21.8 8.5 23.1"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path d="M20.2 13.2C21 14 21 15.4 20.2 16.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <path d="M22.5 11.4C24 13.1 24 16.3 22.5 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <path d="M24.8 9.8C26.8 12.4 26.8 17 24.8 19.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.9" />
                </svg>
                <span>{tr(lang, 'AI', 'اے آئی')}</span>
              </button>
            )}

            {/* Desktop User profile badge */}
            <button
              type="button"
              onClick={() => {
                if (isAuthenticated) {
                  setProfileSection('overview');
                  setTab('profile');
                } else {
                  openAuthPrompt();
                }
              }}
              aria-label={t(lang, 'profile')}
              className={`hidden sm:flex pr-pop-btn items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border shrink-0 ${
                isDark
                  ? 'bg-ds-obsidian-soft text-white border-zinc-800 hover:border-ds-gold'
                  : 'bg-white text-ds-text border-ds-border-warm hover:border-ds-gold'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 text-ds-gold" />
              <span className="max-w-[6.875rem] truncate">{effectiveUser.full_name}</span>
            </button>

            {/* Desktop Quick Menu Trigger (Mobile drawer trigger sits at Bottom-Left for easy thumb reach) */}
            <button
              type="button"
              onClick={() => {
                setDrawerPage('main');
                setQuickMenuOpen(true);
              }}
              aria-label={tr(lang, 'Open navigation menu', 'مینو کھولیں')}
              className={`hidden md:inline-flex pr-pop-btn relative w-10 h-10 rounded-full border items-center justify-center shrink-0 ${
                isDark
                  ? 'border-zinc-800 bg-ds-obsidian-soft text-zinc-100 hover:border-ds-gold hover:text-ds-gold-bright'
                  : 'border-ds-border-warm bg-white text-zinc-900 shadow-xs hover:border-ds-gold hover:text-ds-gold-deep'
              }`}
            >
              <Menu className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[1.05rem] h-[1.05rem] px-1 rounded-full bg-red-600 text-white text-ds-3xs font-bold flex items-center justify-center leading-none">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>
        )}

        {/* Mobile Floating Bottom-Left 3-Line Menu Trigger (Hidden on Home and in Pro Lite mode, where Profile holds all controls) */}
        {!hideChrome && !quickMenuOpen && tab !== 'home' && passengerHomeStyle !== 'lite' && (
          <button
            type="button"
            onClick={() => {
              setDrawerPage('main');
              setQuickMenuOpen(true);
            }}
            aria-label={tr(lang, 'Open Menu', 'مینو کھولیں')}
            className={`md:hidden pr-pop-btn fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-40 w-13 h-13 rounded-full border flex items-center justify-center ${
              isDark
                ? 'bg-[#12141C]/95 border-ds-gold/55 text-white shadow-[0_8px_24px_rgba(0,0,0,0.65)]'
                : 'bg-white/95 border-[#D4A017]/55 text-[#0D0D10] shadow-[0_8px_24px_rgba(13,27,42,0.22)]'
            } backdrop-blur-md`}
          >
            <Menu className="w-5.5 h-5.5 stroke-[2.2]" />
            {(unreadCount > 0 || openBookingsCount > 0) && (
              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white dark:ring-[#12141C]" />
            )}
          </button>
        )}

        {/* Open, Spacious Left-Side Step-by-Step Slide-Over Drawer (Main -> App Settings -> Ride Bell) */}
        {quickMenuOpen && (
          <div dir="ltr" className={`fixed inset-0 z-50 flex ${isExpressDrawer ? 'items-end justify-center' : 'justify-start'}`}>
            <div
              onClick={() => {
                setQuickMenuOpen(false);
                setDrawerPage('main');
              }}
              className="pr-backdrop-fade absolute inset-0 bg-black/58 backdrop-blur-[4px]"
            />
            <div
              ref={paxDrawerRef}
              dir={lang === 'ur' ? 'rtl' : 'ltr'}
              onTouchStart={(e) => {
                if (!isExpressDrawer) return;
                if ((e.currentTarget as HTMLElement).scrollTop > 8) return;
                expressDrawerSwipeYRef.current = e.touches[0]?.clientY ?? null;
              }}
              onTouchEnd={(e) => {
                if (!isExpressDrawer) return;
                const startY = expressDrawerSwipeYRef.current;
                const endY = e.changedTouches[0]?.clientY ?? null;
                expressDrawerSwipeYRef.current = null;
                if (startY !== null && endY !== null && endY - startY > 75) {
                  setQuickMenuOpen(false);
                  setDrawerPage('main');
                }
              }}
              className={`relative flex flex-col z-10 ${
                drawerPage === 'main' ? 'overflow-y-auto justify-between' : 'overflow-hidden'
              } ${
                isExpressDrawer
                  ? isDark
                    ? 'pr-express-sheet-up w-full sm:max-w-lg h-[100dvh] sm:h-[calc(100dvh-2rem)] sm:my-4 sm:rounded-[2.2rem] border-t sm:border border-[#D4A017]/40 bg-gradient-to-b from-[#131622] via-[#0B0D14] to-[#07080C] text-white shadow-[0_-24px_64px_rgba(0,0,0,0.75)]'
                    : 'pr-express-sheet-up w-full sm:max-w-lg h-[100dvh] sm:h-[calc(100dvh-2rem)] sm:my-4 sm:rounded-[2.2rem] border-t sm:border border-[#D4A017]/40 bg-gradient-to-b from-[#FFFFFF] via-[#FAF7F0] to-[#F3EEE2] text-ds-text shadow-[0_-24px_60px_rgba(13,20,33,0.3)]'
                  : `pr-drawer-slide-left w-[88vw] max-w-[368px] sm:max-w-[396px] h-full rounded-e-[2rem] shadow-[18px_0_48px_rgba(0,0,0,0.28)] border-e ${
                      isDark
                        ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                        : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/80 text-ds-text'
                    }`
              }`}
            >
              {drawerPage === 'main' ? (
                <div key="pax-drawer-main" className="pr-step-slide flex-1 flex flex-col justify-between">
                  <div className="flex flex-col">
                    {/* Profile Identity Top Area (Full-Screen Bottom-Up Pro Express Card) */}
                    <div
                      className={
                        isExpressDrawer
                          ? 'px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4 border-b border-black/8 dark:border-[#D4A017]/20 space-y-3.5'
                          : `px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-5 border-b flex items-center justify-between gap-3 ${
                              isDark
                                ? 'bg-gradient-to-br from-[#1C1F2B]/80 to-transparent border-white/10'
                                : 'bg-gradient-to-br from-[#FFF9E8] to-transparent border-zinc-200/75'
                            }`
                      }
                    >
                      {isExpressDrawer && (
                        <div className="flex justify-center pb-0.5">
                          <span className="w-11 h-1.5 rounded-full bg-zinc-300 dark:bg-[#D4A017]/40" />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-3 w-full">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickMenuOpen(false);
                            setDrawerPage('main');
                            if (isAuthenticated) {
                              setProfileSection('overview');
                              setTab('profile');
                            } else {
                              openAuthPrompt();
                            }
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-start group cursor-pointer"
                        >
                          <LuxuryMonogram size="md" dark={isDark} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-display font-extrabold text-[17px] leading-snug truncate group-hover:text-ds-gold-deep dark:group-hover:text-ds-gold-bright transition-colors">
                                {effectiveUser.full_name}
                              </span>
                              {isExpressDrawer && (
                                <span className="shrink-0 text-[10px] font-black tracking-wider uppercase text-[#B58308] dark:text-[#F5D061]">
                                  · {tr(lang, 'Pro Express', 'پرو ایکسپریس')}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 mt-0.5">
                              <span className="inline-flex items-center gap-1 text-amber-500 font-bold">
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                                {Number((effectiveUser as { rating?: number }).rating || 2.5).toFixed(1)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                {effectiveUser.city || tr(lang, 'Islamabad', 'اسلام آباد')}
                              </span>
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setQuickMenuOpen(false);
                            setDrawerPage('main');
                          }}
                          aria-label={tr(lang, 'Close Menu', 'مینو بند کریں')}
                          className={`pr-pop-btn w-10 h-10 rounded-full flex items-center justify-center shrink-0 border cursor-pointer ${
                            isExpressDrawer
                              ? 'pr-no-recolor bg-[#0B0D14] border-[#D4A017]/55 text-[#F5D266]'
                              : isDark
                              ? 'bg-white/5 border-white/15 text-zinc-300 hover:text-white'
                              : 'bg-white border-zinc-200 text-zinc-600 hover:text-ds-text shadow-2xs'
                          }`}
                        >
                          {isExpressDrawer ? <ChevronDown className="w-5 h-5" /> : <X className="w-4 h-4" />}
                        </button>
                      </div>

                      {/* Pro Express Exclusive 2x2 Signature Quick Action Grid */}
                      {isExpressDrawer && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setQuickMenuOpen(false);
                              setDrawerPage('main');
                              try {
                                sessionStorage.setItem('pr_pending_schedule_ride', '1');
                              } catch {
                                // ignore
                              }
                              setTab('home');
                              window.setTimeout(() => {
                                window.dispatchEvent(new CustomEvent('pr:open-monthly-schedule'));
                              }, 60);
                            }}
                            className={`pr-no-3d pr-pop-btn rounded-2xl px-3 py-2.5 flex items-center gap-2.5 text-start border cursor-pointer ${
                              isDark
                                ? 'bg-white/[0.05] border-[#D4A017]/35 hover:border-[#D4A017]/65 text-white'
                                : 'bg-white border-[#D4A017]/35 hover:border-[#D4A017]/70 text-ds-text shadow-2xs'
                            }`}
                          >
                            <span className="w-8 h-8 rounded-xl bg-[#D4A017]/15 text-[#B58308] dark:text-[#F5D061] flex items-center justify-center shrink-0">
                              <CalendarCheck className="w-4 h-4" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-extrabold truncate">{tr(lang, 'Schedule Ride', 'رائیڈ شیڈول کریں')}</span>
                              <span className="block text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{tr(lang, 'Daily & Monthly', 'روزانہ اور ماہانہ')}</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setQuickMenuOpen(false);
                              setTab('wallet');
                            }}
                            className={`pr-no-3d pr-pop-btn rounded-2xl px-3 py-2.5 flex items-center gap-2.5 text-start border cursor-pointer ${
                              isDark
                                ? 'bg-white/[0.05] border-white/10 hover:border-[#D4A017]/50 text-white'
                                : 'bg-white border-black/8 hover:border-[#D4A017]/60 text-ds-text shadow-2xs'
                            }`}
                          >
                            <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              <WalletIcon className="w-4 h-4" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-extrabold truncate">{tr(lang, 'Wallet', 'والیٹ')}</span>
                              <span className="block text-[10px] font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright truncate">
                                Rs. {wallet.balancePkr.toLocaleString()}
                              </span>
                            </span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Group 1: Core Rides, Wallet & Alerts */}
                    <nav className="px-4 pt-3 pb-2 space-y-1">
                      {openBookingsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickMenuOpen(false);
                            setBookingsSubTab('active');
                            setTab('bookings');
                          }}
                          className="pr-no-3d pr-no-recolor pr-pop-btn w-full mb-2.5 rounded-2xl bg-[#12151C] dark:bg-gradient-to-r dark:from-[#F4C430] dark:via-[#E5B72B] dark:to-[#D4A017] text-[#F5D061] dark:text-[#0D0D10] border border-[#E5B72B]/60 px-3.5 py-3 flex items-center justify-between gap-2.5 shadow-md cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-xl bg-[#F5D061]/15 dark:bg-[#0D0D10]/15 flex items-center justify-center shrink-0">
                              <CarFront className="w-4 h-4 shrink-0" />
                            </span>
                            <span className="min-w-0 text-start">
                              <span className="block text-[13px] font-black leading-tight truncate">
                                {tr(
                                  lang,
                                  `${openBookingsCount} Active Ride${openBookingsCount > 1 ? 's' : ''}`,
                                  `${openBookingsCount} فعال رائیڈز`
                                )}
                              </span>
                              <span className="block text-[11px] font-semibold opacity-85 truncate">
                                {tr(lang, 'Track Live & View Offers', 'لائیو ٹریکنگ اور آفرز دیکھیں')}
                              </span>
                            </span>
                          </span>
                          <ChevronRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </button>
                      )}

                      <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                        {tr(lang, 'Rides & Account', 'رائیڈز اور اکاؤنٹ')}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('home');
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] transition-colors ${
                          tab === 'home'
                            ? isDark
                              ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                              : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                            : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            tab === 'home'
                              ? 'bg-ds-gold text-ds-ink'
                              : isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#F3EFE4] text-ds-gold-deep'
                          }`}>
                            <CarFront className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'City Rides', 'سٹی رائیڈز')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setBookingsSubTab(undefined);
                          setTab('bookings');
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] transition-colors ${
                          tab === 'bookings'
                            ? isDark
                              ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                              : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                            : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <History className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Order History & Rides', 'رائیڈز کی ہسٹری')}</span>
                        </span>
                        {openBookingsCount > 0 && (
                          <span className="font-mono text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                            {openBookingsCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('wallet');
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] transition-colors ${
                          tab === 'wallet'
                            ? isDark
                              ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                              : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                            : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <WalletIcon className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Wallet & Payments', 'والیٹ اور ادائیگیاں')}</span>
                        </span>
                        {wallet.balancePkr > 0 && (
                          <span className="text-xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                            Rs. {wallet.balancePkr.toLocaleString()}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setQrScannerOpen(true);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                          }`}>
                            <ScanQrCode className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'QR Scanner', 'کیو آر سکینر')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('notifications');
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] transition-colors ${
                          tab === 'notifications'
                            ? isDark
                              ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                              : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                            : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Bell className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                        </span>
                        {unreadCount > 0 && (
                          <span className="text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    </nav>

                    <div className="my-2 mx-6 border-t border-zinc-200/75 dark:border-white/10" />

                    {/* Group 2: Travel Modes, Places & App Settings */}
                    <nav className="px-4 py-2 space-y-1">
                      <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                        {tr(lang, 'Services & Settings', 'سروسز اور سیٹنگز')}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-courier-booking'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Package className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Couriers', 'کوریئر اور پارسل')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-driver-routes'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <RouteIcon className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'City to City', 'دوسرے شہر کا سفر')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setDrawerPage('main');
                          try {
                            sessionStorage.setItem('pr_pending_schedule_ride', '1');
                          } catch {
                            // ignore
                          }
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-monthly-schedule'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF5D6] text-ds-gold-deep'
                          }`}>
                            <CalendarCheck className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Schedule Ride · Pick & Drop', 'رائیڈ شیڈول کریں · پک اینڈ ڈراپ')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-saved-places'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Bookmark className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Saved places', 'محفوظ مقامات')}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setSafetyModalOpen(true);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
                          }`}>
                            <ShieldCheck className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Safety', 'سیفٹی سینٹر')}</span>
                        </span>
                      </button>

                      {/* Next-Step Submenu Transitions -> App Settings, Help/FAQs & About */}
                      <button
                        type="button"
                        onClick={() => setDrawerPage('settings')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Settings className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'App settings', 'ایپ سیٹنگز')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDrawerPage('help')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <HelpCircle className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDrawerPage('about')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                          }`}>
                            <Info className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>
                    </nav>
                  </div>

                  {/* Clean Sticky Bottom Footer: Driver Mode CTA + Auth */}
                  <div className="px-6 pt-3.5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickMenuOpen(false);
                        setDrawerPage('main');
                        switchToPortal('partner');
                      }}
                      className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm"
                    >
                      <span>{tr(lang, 'Driver mode', 'ڈرائیور موڈ')}</span>
                    </button>

                    {isAuthenticated ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setDrawerPage('main');
                          handleLogout();
                        }}
                        className="w-full min-h-[42px] py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-2"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>{t(lang, 'logout')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          setDrawerPage('main');
                          openAuthPrompt();
                        }}
                        className={`w-full min-h-[42px] py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 ${
                          isDark ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold' : 'border-zinc-300 text-zinc-800 hover:border-ds-gold'
                        }`}
                      >
                        <UserIcon className="w-4 h-4 text-ds-gold" />
                        <span>{tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : drawerPage !== 'bell' ? (
                <DrawerSubPageContent
                  role="passenger"
                  lang={lang}
                  page={drawerPage}
                  bellSound={bellSound}
                  aiEnabled={Boolean(uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled)}
                  onChangePage={setDrawerPage}
                  onCloseDrawer={() => setQuickMenuOpen(false)}
                  onChangeLang={onChangeLang}
                  onOpenWallet={() => setTab('wallet')}
                  onOpenSupport={() => setTab('support')}
                  onNavigateRoute={onNavigate}
                  installButtonSlot={<PWAInstallButton dark={isDark} lang={lang} fullWidth />}
                />
              ) : (
                <div key="pax-drawer-bell" className="pr-step-slide flex-1 flex flex-col">
                  {/* Step 3: Clean Ride Bell Picker Sub-Screen */}
                  <div className="px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => setDrawerPage('settings')}
                        aria-label={tr(lang, 'Back to Settings', 'سیٹنگز پر واپس')}
                        className="pr-pop-btn w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center shrink-0"
                      >
                        <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
                      </button>
                      <h3 className="font-display font-extrabold text-base truncate">
                        {tr(lang, 'Ride Bell Tone', 'رائیڈ بیل آواز')}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => playNotificationBell(bellSound === 'muted' ? 'soft_gold' : bellSound, 3)}
                      className="pr-pop-btn px-3.5 py-1.5 rounded-full bg-ds-gold text-ds-ink text-xs font-extrabold shrink-0"
                    >
                      {tr(lang, 'Test', 'ٹیسٹ')}
                    </button>
                  </div>

                  <div className="px-4 py-3 space-y-1.5 flex-1 overflow-y-auto">
                    {RIDE_BELL_OPTIONS.map((opt) => {
                      const active = bellSound === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleChangeBellSound(opt.id)}
                          className={`pr-pop-btn w-full min-h-[48px] px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-start text-[14.5px] transition-colors ${
                            active
                              ? isDark
                                ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                                : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                              : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                          }`}
                        >
                          <span>{lang === 'ur' ? opt.labelUr : opt.labelEn}</span>
                          {active && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <main
          key={isExpressDrawer && tab !== 'home' ? `pro-express-pax-${tab}` : undefined}
          className={
            tab === 'home'
              ? 'pr-fullbleed-main flex-1 min-h-0 w-full flex flex-col'
              : isExpressDrawer
              ? 'pr-express-pop-full flex-1 max-w-5xl w-full mx-auto p-3.5 sm:p-6'
              : 'flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6'
          }
        >
          {tab === 'home' && (
            <PassengerBookingFlow
              lang={lang}
              config={config}
              bookings={safeBookings}
              demandData={demandData}
              passengerId={effectiveUser.id}
              passengerName={effectiveUser.full_name}
              passengerPhone={effectiveUser.phone}
              isAuthenticated={isAuthenticated}
              onRequireAuth={() =>
                openAuthPrompt(
                  tr(
                    lang,
                    'Sign in to confirm & send your ride.',
                    'رائیڈ کنفرم کر کے بھیجنے کے لیے سائن اِن کریں۔'
                  )
                )
              }
              livePartnerLocations={mergedLivePartnerLocations}
              passengerLiveLocation={passengerLiveLocation}
              qrDriverBio={qrDriverBio}
              qrLoading={qrLoading}
              onClearQrDriver={handleClearQrDriver}
              onRefreshBookings={loadAll}
              onBookingCreated={handleBookingCreated}
              onFullScreenChange={setBookingFullScreen}
              onGoToBookings={(targetTab) => {
                setBookingFullScreen(false);
                setBookingsSubTab(targetTab);
                setTab('bookings');
              }}
            />
          )}
          {tab === 'bookings' && (
            isAuthenticated ? (
              <PassengerBookingsView
                lang={lang}
                config={config}
                bookings={safeBookings}
                passengerName={effectiveUser.full_name}
                walletBalancePkr={wallet.balancePkr}
                onlineDriversCount={Object.keys(onlinePartnersMap || {}).length}
                initialTab={bookingsSubTab}
                livePartnerLocations={mergedLivePartnerLocations}
                passengerLiveLocation={passengerLiveLocation}
                onRefresh={loadAll}
                onOpenSupport={(bkId) => {
                  setSupportBookingId(bkId);
                  setTab('support');
                }}
                onOpenDriverRoutes={() => {
                  setBookingFullScreen(false);
                  setTab('home');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('pr:open-driver-routes'));
                  }, 60);
                }}
              />
            ) : (
              <div className={`max-w-md mx-auto my-8 rounded-3xl border p-6 sm:p-8 text-center space-y-4 ${isDark ? 'bg-ds-obsidian-soft border-ds-gold/35 text-white' : 'bg-white border-zinc-200 text-ds-text shadow-sm'}`}>
                <CarFront className="w-10 h-10 text-ds-gold mx-auto" />
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'Your Saved Rides', 'آپ کی محفوظ رائیڈز')}
                </h2>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(
                    lang,
                    'You can plan & price any ride right away without signing in. Sign in when ready to confirm and track live trips.',
                    'آپ بغیر لاگ اِن کیے کوئی بھی رائیڈ اور کرایہ چیک کر سکتے ہیں۔ لائیو ٹریکنگ اور محفوظ رائیڈز کے لیے لاگ اِن کریں۔'
                  )}
                </p>
                <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setTab('home')}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold border ${isDark ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-900' : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50'}`}
                  >
                    {tr(lang, 'Book a Ride', 'سواری بُک کریں')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthPrompt()}
                    className="pr-theme-btn flex-1 min-h-[44px] py-2.5 px-4 rounded-2xl text-xs font-extrabold"
                  >
                    {tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}
                  </button>
                </div>
              </div>
            )
          )}
          {tab === 'wallet' && (
            isAuthenticated ? (
              <PassengerWalletView
                lang={lang}
                passengerName={effectiveUser.full_name}
                userPhone={effectiveUser.phone}
                bookings={safeBookings}
                wallet={wallet}
                onRefresh={loadAll}
              />
            ) : (
              <div className={`max-w-md mx-auto my-8 rounded-3xl border p-6 sm:p-8 text-center space-y-4 ${isDark ? 'bg-ds-obsidian-soft border-ds-gold/35 text-white' : 'bg-white border-zinc-200 text-ds-text shadow-sm'}`}>
                <WalletIcon className="w-10 h-10 text-ds-gold mx-auto" />
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'Passenger Wallet', 'مسافر والیٹ')}
                </h2>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Sign in to view your PKR wallet balance, top-ups, and digital receipts.', 'والیٹ بیلنس، ریچارج اور ڈیجیٹل رسیدیں دیکھنے کے لیے لاگ اِن کریں۔')}
                </p>
                <button
                  type="button"
                  onClick={() => openAuthPrompt()}
                  className="pr-theme-btn w-full min-h-[44px] py-2.5 px-4 rounded-2xl text-xs font-extrabold"
                >
                  {tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}
                </button>
              </div>
            )
          )}
          {tab === 'notifications' && (
            <NotificationsView
              lang={lang}
              role="passenger"
              bellSound={bellSound}
              onChangeBellSound={handleChangeBellSound}
              notifications={safeNotifications}
              onMarkAllRead={async () => {
                if (!token) return;
                try {
                  await apiRequest('/api/passenger/notifications/read', { method: 'POST', role: 'passenger' });
                  await loadAll();
                } catch {
                  setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
                }
              }}
            />
          )}
          {tab === 'support' && (
            isAuthenticated ? (
              <SupportView
                lang={lang}
                role="passenger"
                tickets={Array.isArray(tickets) ? tickets : []}
                defaultBookingId={supportBookingId}
                onRefresh={loadAll}
              />
            ) : (
              <div className={`max-w-md mx-auto my-8 rounded-3xl border p-6 sm:p-8 text-center space-y-4 ${isDark ? 'bg-ds-obsidian-soft border-ds-gold/35 text-white' : 'bg-white border-zinc-200 text-ds-text shadow-sm'}`}>
                <HelpCircle className="w-10 h-10 text-ds-gold mx-auto" />
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'Help & Support', 'مدد اور سپورٹ')}
                </h2>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Sign in to open a support ticket, or reach us directly on WhatsApp: 03125007782.', 'سپورٹ ٹکٹ کھولنے کے لیے لاگ اِن کریں یا واٹس ایپ 03125007782 پر رابطہ کریں۔')}
                </p>
                <button
                  type="button"
                  onClick={() => openAuthPrompt()}
                  className="pr-theme-btn w-full min-h-[44px] py-2.5 px-4 rounded-2xl text-xs font-extrabold"
                >
                  {tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}
                </button>
              </div>
            )
          )}
          {tab === 'profile' && (
            isAuthenticated ? (
              <PassengerProfileView
                lang={lang}
                user={effectiveUser}
                bookings={safeBookings}
                initialSection={profileSection}
                unreadNotifications={unreadCount}
                bellSound={bellSound}
                walletBalancePkr={wallet.balancePkr}
                activeRidesCount={openBookingsCount}
                aiEnabled={Boolean(uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled)}
                onChangeBellSound={handleChangeBellSound}
                onChangeLang={onChangeLang}
                onOpenNotifications={() => setTab('notifications')}
                onOpenRides={() => setTab('bookings')}
                onOpenWallet={() => setTab('wallet')}
                onOpenQrScanner={() => setQrScannerOpen(true)}
                onOpenScheduleRide={() => {
                  try {
                    sessionStorage.setItem('pr_pending_schedule_ride', '1');
                  } catch {
                    // ignore
                  }
                  setTab('home');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('pr:open-monthly-schedule'));
                  }, 60);
                }}
                onOpenCouriers={() => {
                  setTab('home');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('pr:open-courier-booking'));
                  }, 60);
                }}
                onOpenCityToCity={() => {
                  setTab('home');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('pr:open-driver-routes'));
                  }, 60);
                }}
                onOpenSafety={() => setSafetyModalOpen(true)}
                onOpenRideHistory={() => setProfileSection('ride_history')}
                onBackToOverview={() => setProfileSection('overview')}
                onRefreshBookings={loadAll}
                onOpenSupport={(bkId) => {
                  setSupportBookingId(bkId);
                  setTab('support');
                }}
                onNavigateRoute={onNavigate}
                installButtonSlot={<PWAInstallButton dark={isDark} lang={lang} fullWidth />}
                onUpdated={(updated) => {
                  setUser(updated);
                  setStoredRoleUser('passenger', updated);
                }}
                onSwitchToDriver={() => switchToPortal('partner')}
                onLogout={handleLogout}
              />
            ) : passengerHomeStyle === 'lite' ? (
              <div className="max-w-2xl mx-auto pb-24 md:pb-8">
                {guestProfilePage !== 'main' ? (
                  <div
                    className={`rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
                      isDark
                        ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                        : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
                    }`}
                  >
                    {guestProfilePage === 'bell' ? (
                      <DrawerBellPicker
                        embedded
                        lang={lang}
                        bellSound={bellSound}
                        onChangeBellSound={handleChangeBellSound}
                        onBack={() => setGuestProfilePage('settings')}
                      />
                    ) : (
                      <DrawerSubPageContent
                        embedded
                        role="passenger"
                        lang={lang}
                        page={guestProfilePage}
                        bellSound={bellSound}
                        aiEnabled={Boolean(uiControls.aiAssistantEnabled && uiControls.aiPassengerEnabled)}
                        onChangePage={setGuestProfilePage}
                        onCloseDrawer={() => setGuestProfilePage('main')}
                        onChangeLang={onChangeLang}
                        onOpenWallet={() => setTab('wallet')}
                        onOpenSupport={() => setTab('support')}
                        onNavigateRoute={onNavigate}
                        installButtonSlot={<PWAInstallButton dark={isDark} lang={lang} fullWidth />}
                      />
                    )}
                  </div>
                ) : (
                  <div
                    key="guest-prolite-profile-main"
                    className={`pr-step-slide rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
                      isDark
                        ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                        : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
                    }`}
                  >
                    <div
                      className={`px-6 pt-6 pb-5 border-b flex items-center justify-between gap-3 ${
                        isDark
                          ? 'bg-gradient-to-br from-[#1C1F2B]/80 to-transparent border-white/10'
                          : 'bg-gradient-to-br from-[#FFF9E8] to-transparent border-zinc-200/75'
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <LuxuryMonogram size="md" />
                        <div className="min-w-0">
                          <div className="font-display text-lg font-extrabold leading-snug truncate">
                            {tr(lang, 'Guest Passenger', 'مہمان مسافر')}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate">
                            {tr(lang, 'Sign in for rides, wallet & bookings', 'رائیڈز، والیٹ اور بکنگز کے لیے سائن ان کریں')}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAuthPrompt()}
                        className="pr-pop-btn px-3.5 py-2 rounded-full bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold shrink-0 cursor-pointer shadow-xs"
                      >
                        {tr(lang, 'Sign In', 'لاگ اِن')}
                      </button>
                    </div>

                    <nav className="px-4 py-3 space-y-1">
                      <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                        {tr(lang, 'Services & Settings', 'سروسز اور سیٹنگز')}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-courier-booking'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                            <Package className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Couriers', 'کوریئر اور پارسل')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-driver-routes'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                            <RouteIcon className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'City to City', 'دوسرے شہر کا سفر')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem('pr_pending_schedule_ride', '1');
                          } catch {
                            // ignore
                          }
                          setTab('home');
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('pr:open-monthly-schedule'));
                          }, 60);
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF5D6] text-ds-gold-deep'}`}>
                            <CalendarCheck className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Schedule Ride · Pick & Drop', 'رائیڈ شیڈول کریں · پک اینڈ ڈراپ')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setQrScannerOpen(true)}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                            <ScanQrCode className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'QR Scanner', 'کیو آر سکینر')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setSafetyModalOpen(true)}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'}`}>
                            <ShieldCheck className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Safety', 'سیفٹی سینٹر')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setGuestProfilePage('settings')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5 min-w-0">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                            <Settings className="w-[18px] h-[18px]" />
                          </span>
                          <span className="min-w-0">
                            <span className="block leading-tight truncate">{tr(lang, 'App settings', 'ایپ سیٹنگز')}</span>
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {tr(lang, 'Themes, App Layout, Font Size, Bell & Language', 'تھیمز، لے آؤٹ، فونٹ سائز، بیل اور زبان')}
                            </span>
                          </span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setGuestProfilePage('help')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                            <HelpCircle className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setGuestProfilePage('about')}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                            <Info className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>
                    </nav>

                    <div className="px-6 pt-3.5 pb-5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => switchToPortal('partner')}
                        className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                      >
                        <span>{tr(lang, 'Driver mode', 'ڈرائیور موڈ')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openAuthPrompt()}
                        className={`w-full min-h-[42px] py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                          isDark ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold' : 'border-zinc-300 text-zinc-800 hover:border-ds-gold'
                        }`}
                      >
                        <UserIcon className="w-4 h-4 text-ds-gold" />
                        <span>{tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={`max-w-md mx-auto my-8 rounded-3xl border p-6 sm:p-8 text-center space-y-4 ${isDark ? 'bg-ds-obsidian-soft border-ds-gold/35 text-white' : 'bg-white border-zinc-200 text-ds-text shadow-sm'}`}>
                <UserIcon className="w-10 h-10 text-ds-gold mx-auto" />
                <h2 className="font-display text-xl font-bold">
                  {tr(lang, 'Passenger Profile', 'مسافر پروفائل')}
                </h2>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Sign in or create an account to save your profile, bookings & notifications.', 'اپنی پروفائل، رائیڈز اور نوٹیفکیشنز محفوظ کرنے کے لیے لاگ اِن کریں۔')}
                </p>
                <button
                  type="button"
                  onClick={() => openAuthPrompt()}
                  className="pr-theme-btn w-full min-h-[44px] py-2.5 px-4 rounded-2xl text-xs font-extrabold"
                >
                  {tr(lang, 'Sign In / Register', 'سائن ان / رجسٹر')}
                </button>
                <button
                  type="button"
                  onClick={() => switchToPortal('partner')}
                  className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs sm:text-sm font-extrabold flex items-center justify-center shadow-sm cursor-pointer"
                >
                  <span>{tr(lang, 'Driver mode', 'ڈرائیور موڈ')}</span>
                </button>
              </div>
            )
          )}
        </main>
      </div>

      <QrScannerModal
        open={qrScannerOpen}
        role="passenger"
        lang={lang}
        bookings={safeBookings}
        currentUserId={effectiveUser.id !== 'guest' ? effectiveUser.id : firebaseUser?.uid}
        initialView={qrScannerView}
        initialPurpose={qrScannerPurpose}
        onClose={() => {
          setQrScannerOpen(false);
          setQrScannerView('scan');
          setQrScannerPurpose('instant');
        }}
        onInstantPartnerScanned={handleInstantPartnerScanned}
        onAttendanceRecorded={loadAll}
      />
      <ProRiderAiCopilot
        persona="passenger"
        lang={lang}
        userName={effectiveUser.full_name}
        currentCoords={passengerLiveLocation}
        showFloatingOnMobile={false}
        onExecuteLiveTool={handleExecutePassengerTool}
        liveContextSummary={passengerLiveContextSummary}
      />
      {showAuthModal && !isAuthenticated && (
        <PassengerAuth
          isModal
          lang={lang}
          onChangeLang={onChangeLang}
          promptBanner={authPromptBanner}
          onClose={() => {
            setShowAuthModal(false);
            setAuthPromptBanner(undefined);
          }}
          onAuthenticated={handleAuthSuccess}
          onBackWelcome={() => {
            setShowAuthModal(false);
            onNavigate('/');
          }}
        />
      )}
      {safetyModalOpen && (
        <div
          className="pr-fade-scale fixed inset-0 z-[1200] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSafetyModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`pr-sheet-up w-full sm:max-w-md rounded-t-[2rem] sm:rounded-3xl border p-5 sm:p-6 space-y-4 shadow-2xl ${
              isDark ? 'bg-ds-obsidian border-ds-gold/30 text-white' : 'bg-[#FFFDF9] border-ds-gold/40 text-ds-text'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-base sm:text-lg">
                    {tr(lang, 'PRO RIDER Safety Center', 'پرو رائیڈر سیفٹی سینٹر')}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'CNIC verified captains & 24/7 trip assistance', 'شناختی کارڈ تصدیق شدہ کیپٹنز اور 24/7 مدد')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSafetyModalOpen(false)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-ds-gold"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <a
                href="tel:1122"
                className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-red-600/10 border border-red-500/40 text-red-600 dark:text-red-400 font-bold text-xs sm:text-sm hover:bg-red-600/15 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <PhoneCall className="w-4 h-4 shrink-0" />
                  <span>{tr(lang, 'Emergency Rescue 1122 / Police 15', 'ہنگامی مدد 1122 / پولیس 15')}</span>
                </span>
                <span className="font-mono font-extrabold">1122</span>
              </a>

              <a
                href="tel:03125007782"
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border font-bold text-xs sm:text-sm transition-colors ${
                  isDark ? 'bg-ds-obsidian-soft border-ds-gold/30 hover:border-ds-gold' : 'bg-white border-zinc-200 hover:border-ds-gold'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <PhoneCall className="w-4 h-4 text-ds-gold shrink-0" />
                  <span>{tr(lang, '24/7 PRO RIDER Helpline', '24/7 پرو رائیڈر ہیلپ لائن')}</span>
                </span>
                <span className="font-mono font-extrabold text-ds-gold">03125007782</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  setSafetyModalOpen(false);
                  setTab('bookings');
                }}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border font-bold text-xs sm:text-sm transition-colors ${
                  isDark ? 'bg-ds-obsidian-soft border-zinc-800 hover:border-ds-gold' : 'bg-white border-zinc-200 hover:border-ds-gold'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{tr(lang, 'Share Live Trip Status', 'لائیو سفر کی لوکیشن شیئر کریں')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
        </div>
      )}

      {Boolean(uiControls.authRequirePhoneAndWhatsapp) &&
        Boolean(user) &&
        !hasValidContactNumbers(user) && (
          <MandatoryContactModal
            user={user!}
            role="passenger"
            lang={lang}
            dark={isDark}
            onSaved={(updated) => setUser(updated)}
            onLogout={handleLogout}
          />
        )}
    </div>
  );
};
