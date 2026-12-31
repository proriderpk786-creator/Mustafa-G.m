import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Car,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileCheck,
  Globe,
  HelpCircle,
  Home,
  Loader2,
  LogOut,
  Mic,
  Moon,
  MoreVertical,
  Navigation,
  Palette,
  PhoneOff,
  Power,
  Route as RouteIcon,
  ScanLine,
  ScanQrCode,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  User as UserIcon,
  Volume2,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { BrandLogo, LuxuryMonogram, PWAInstallButton } from '../../components/BrandMark';
import { DriverIncomingCallOverlay } from '../../components/DriverIncomingCallOverlay';
import { PartnerRoutesPanel } from '../../components/PartnerRoutesPanel';
import { ProRiderAiCopilot } from '../../components/ProRiderAiCopilot';
import { QrScannerModal } from '../../components/QrScannerModal';
import { MandatoryContactModal } from '../../components/MandatoryContactModal';
import { hasValidContactNumbers } from '../../utils/phonePrivacy';
import { useLiveRoadDistance } from '../../hooks/useLiveRoadDistance';
import {
  mapAvailableRideToBooking,
  useFirebase,
  type WalletTopupRequestCloud,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { switchToPortal, useInAppBackHandler } from '../../utils/inAppHistory';
import { t, tr, trVerificationStatus } from '../../i18n/translations';
import type {
  AppNotification,
  Booking,
  DemandMapData,
  DriverRoute,
  DriverRouteSeat,
  DriverRouteStop,
  Language,
  MapPoint,
  PartnerDocument,
  PartnerProfile,
  PublicConfig,
  SupportTicket,
  User,
  WalletTransaction,
} from '../../types';
import { normalizeSeatGrid } from '../../components/SeatMapSelector';
import {
  dispatchPartnerRideDetailsAiCommand,
  dispatchPartnerRouteAiCommand,
  type PartnerRouteRideServiceId,
} from '../../utils/partnerAiBridge';
import {
  fetchRoadRoute,
  haversineDistanceKm,
  resolvePakistanPlaceQuery,
  resolvePickupPoint,
} from '../../utils/voiceAgentActions';
import {
  detectExplicitCityZonesInQuery,
  findCityZoneByName,
} from '../../utils/pakistanGeo';
import {
  ApiRequestError,
  apiRequest,
  getRoleToken,
  getStoredRoleUser,
  getUnifiedSessionUser,
  isBackendOfflineError,
  isNotFoundOrOfflineError,
  isExplicitlyLoggedOut,
  isLocalOnlySessionToken,
  isSessionRejectedError,
  purgeNonMatchingRoleStorage,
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
  saveRideBellSound,
  sendRideBrowserNotification,
  stopRideBell,
  unlockRideBellAudio,
  type RideBellSoundId,
} from '../../utils/rideBell';
import {
  isInstantBookingExpired,
  isRidePurged,
  isScheduledPendingExpired,
  parseBookingCreatedMs,
} from '../../utils/bookingExpiry';
import { isMonthlyPickAndDropRide, isRideEligibleForPartner } from '../../utils/fleetCategory';
import { enableInAppNotifications, requestAppPermission } from '../../utils/permissions';
import { subscribeBrowserWebPush, syncWebPushDeviceState } from '../../utils/webPushClient';
import { NotificationsView, SupportView } from '../passenger/PassengerSecondaryViews';
import { PartnerAuth, PartnerVerificationAndVehicleView } from './PartnerAuthAndDocs';
import { PartnerFinanceView, PartnerProfileView } from './PartnerFinanceAndProfile';
import { PartnerRequestsView, PartnerTripsView } from './PartnerRequestsAndTrips';

function purgePartnerNonMatchingState(
  activeUid?: string | null,
  extraAllowedIds: Array<string | null | undefined> = []
) {
  if (!activeUid) return;
  const allowed = new Set(
    [activeUid, ...extraAllowedIds]
      .map((v) => String(v || '').trim())
      .filter((v) => Boolean(v) && v !== 'guest')
  );
  if (allowed.size === 0) return;

  purgeNonMatchingRoleStorage('partner', activeUid, Array.from(allowed));
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key === 'pr_profile_partner' ||
        key === 'pr_profile_partner_guest' ||
        key === 'pr_partner_docs_guest' ||
        key === 'pr_partner_reg_draft_guest'
      ) {
        keysToRemove.push(key);
        continue;
      }
      const prefixes = [
        'pr_profile_partner_',
        'pr_partner_docs_',
        'pr_partner_reg_draft_',
        'pr_trips_partner_',
      ];
      for (const prefix of prefixes) {
        if (key.startsWith(prefix)) {
          const suffix = key.slice(prefix.length);
          if (!allowed.has(suffix)) {
            keysToRemove.push(key);
          }
          break;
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

function getPartnerDocsStorageKey(uid: string) {
  return `pr_partner_docs_${uid}`;
}

function getPartnerProfileStorageKey(uid: string) {
  return `pr_profile_partner_${uid}`;
}

function readStoredPartnerDocs(uid?: string | null): PartnerDocument[] {
  const clean = String(uid || '').trim();
  if (!clean || clean === 'guest') return [];
  try {
    const raw = localStorage.getItem(getPartnerDocsStorageKey(clean));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PartnerDocument[]) : [];
  } catch {
    return [];
  }
}

function writeStoredPartnerDocs(uid: string | undefined | null, docs: PartnerDocument[]) {
  const clean = String(uid || '').trim();
  if (!clean || clean === 'guest') return;
  try {
    localStorage.setItem(getPartnerDocsStorageKey(clean), JSON.stringify(docs));
  } catch {
    // ignore quota errors
  }
}

function readStoredPartnerProfile(uid?: string | null): PartnerProfile | null {
  const clean = String(uid || '').trim();
  if (!clean || clean === 'guest') return null;
  try {
    const raw = localStorage.getItem(getPartnerProfileStorageKey(clean));
    if (!raw) return null;
    return JSON.parse(raw) as PartnerProfile;
  } catch {
    return null;
  }
}

function writeStoredPartnerProfile(uid: string | undefined | null, p: PartnerProfile) {
  const clean = String(uid || p.user_id || '').trim();
  if (!clean || clean === 'guest') return;
  try {
    localStorage.setItem(getPartnerProfileStorageKey(clean), JSON.stringify(p));
  } catch {
    // ignore quota errors
  }
}

function mergeWalletTransactions(
  serverTxs: WalletTransaction[],
  cloudTopups: WalletTopupRequestCloud[],
  role: 'partner' | 'passenger'
): WalletTransaction[] {
  const map = new Map<string, WalletTransaction>();
  for (const tx of serverTxs || []) {
    if (tx?.id) map.set(tx.id, tx);
  }
  for (const r of cloudTopups || []) {
    if (!r || r.role !== role) continue;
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
        role,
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

function addMinutesToRouteTime(timeStr: string, addMinutes: number): string {
  const raw = String(timeStr || '').trim();
  const match12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(raw);
  const match24 = /^(\d{1,2}):(\d{2})$/.exec(raw);
  let h = 8;
  let m = 30;
  if (match12) {
    h = Number.parseInt(match12[1], 10);
    m = Number.parseInt(match12[2], 10);
    const ampm = match12[3].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
  } else if (match24) {
    h = Number.parseInt(match24[1], 10);
    m = Number.parseInt(match24[2], 10);
  }
  const total = (h * 60 + m + addMinutes + 24 * 60) % (24 * 60);
  const nextH24 = Math.floor(total / 60);
  const nextM = total % 60;
  const nextAmpm = nextH24 >= 12 ? 'PM' : 'AM';
  const nextH12 = nextH24 % 12 || 12;
  return `${nextH12}:${String(nextM).padStart(2, '0')} ${nextAmpm}`;
}

function normalizeAiTimeLabel(rawTime: unknown, fallback: string): string {
  const s = String(rawTime || '').trim();
  if (!s) return fallback;
  const m12 = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(s);
  if (m12) {
    const hh = Math.max(1, Math.min(12, Number.parseInt(m12[1], 10)));
    const mm = m12[2] ? Math.min(59, Number.parseInt(m12[2], 10)) : 0;
    return `${hh}:${String(mm).padStart(2, '0')} ${m12[3].toUpperCase()}`;
  }
  const m24 = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m24) {
    const h24 = Number.parseInt(m24[1], 10);
    const mm = Number.parseInt(m24[2], 10);
    if (h24 >= 0 && h24 <= 23 && mm >= 0 && mm <= 59) {
      return `${h24 % 12 || 12}:${String(mm).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
    }
  }
  return fallback;
}

function summarizeRouteForAi(rt: DriverRoute) {
  const seats = Array.isArray(rt.seats) ? rt.seats : [];
  const availSeats = seats.filter((s) => s.status === 'available').length || Number(rt.available_seats_count || 0);
  return {
    id: rt.id,
    title: rt.title,
    isActive: rt.is_active !== false,
    startAddress: rt.start_address,
    endAddress: rt.end_address,
    stops: (rt.stops || []).map((st) => ({
      order: st.order,
      address: st.address,
      etaTime: st.eta_time,
      kmFromStart: st.km_from_start,
    })),
    distanceKm: rt.total_distance_km,
    durationMin: rt.estimated_duration_min,
    pickupTime: rt.pickup_first_time || rt.leave_home_time,
    arrivalTime: rt.end_arrival_time,
    isRoundTrip: Boolean(rt.is_round_trip),
    returnDepartureTime: rt.return_departure_time,
    returnArrivalTime: rt.return_arrival_time,
    scheduleDays: rt.schedule_days,
    packageDays: rt.package_days,
    serviceTypes: rt.service_types,
    totalSeats: rt.total_seats,
    availableSeats: availSeats,
    bookedLadiesSeats: seats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length,
    bookedGentsSeats: seats.filter((s) => s.status === 'booked' && s.gender === 'gents').length,
    vehicleName: rt.vehicle_name,
    vehicleNumber: rt.vehicle_number,
  };
}

type PartnerTab =
  | 'requests'
  | 'routes'
  | 'trips'
  | 'earnings'
  | 'wallet'
  | 'vehicle'
  | 'documents'
  | 'notifications'
  | 'support'
  | 'profile';

interface PartnerAppProps {
  config: PublicConfig | null;
  lang: Language;
  onChangeLang: (l: Language) => void;
  onNavigate: (path: string) => void;
}

export const PartnerApp: React.FC<PartnerAppProps> = ({
  config,
  lang,
  onChangeLang,
  onNavigate,
}) => {
  const { themeId, setThemeId, isDark, uiControls, layoutConfig, driverHomeStyle } = useTheme();
  const toast = useToast();
  const driverSurfaceStyle = layoutConfig.driverSurfaceStyle;
  const isProExpressDriver = driverHomeStyle === 'pro_express';
  const proExpressNavSwipeYRef = useRef<number | null>(null);
  const {
    firebaseUser,
    authReady,
    ensureFirebaseCloudSession,
    signOutFirebase,
    fetchMyPartnerApplication,
    syncPartnerApplication,
    syncPartnerDocument,
    myPartnerAppCloud,
    partnerCloudReady,
    myPartnerDocsCloud,
    myWalletCloud,
    myTopupRequestsCloud,
    availableRides,
    myPartnerTrips,
    myPartnerRoutes,
    ridesSyncReady,
    updateOnlinePartnerLocationInFirestore,
    clearOnlinePartnerInFirestore,
    submitInstantOfferInFirestore,
    applyToMonthlyRideInFirestore,
    updateAvailableRideStatusInFirestore,
    cancelAvailableRideInFirestore,
    syncDriverRouteToFirestore,
    toggleDriverRouteActiveInFirestore,
    deleteDriverRouteFromFirestore,
  } = useFirebase();
  const [token, setToken] = useState<string | null>(() => getRoleToken('partner'));
  const [user, setUser] = useState<User | null>(() => getStoredRoleUser<User>('partner'));
  const initialStorageUid = resolveStorageUid(user?.firebase_uid, user?.id);
  const [profile, setProfile] = useState<PartnerProfile | null>(() =>
    readStoredPartnerProfile(initialStorageUid)
  );
  const [documents, setDocuments] = useState<PartnerDocument[]>(() =>
    readStoredPartnerDocs(initialStorageUid)
  );
  const [tab, setTab] = useState<PartnerTab>(() => {
    try {
      if (sessionStorage.getItem('pr_mode_switch_intent') === 'partner') {
        return 'requests';
      }
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab');
      if (urlTab === 'trips' || urlTab === 'requests' || urlTab === 'routes' || urlTab === 'wallet' || urlTab === 'profile') {
        return urlTab;
      }
      const saved =
        sessionStorage.getItem('pr_partner_active_tab') ||
        localStorage.getItem('pr_partner_active_tab');
      if (
        saved === 'requests' ||
        saved === 'routes' ||
        saved === 'trips' ||
        saved === 'earnings' ||
        saved === 'wallet' ||
        saved === 'vehicle' ||
        saved === 'documents' ||
        saved === 'notifications' ||
        saved === 'support' ||
        saved === 'profile'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'requests';
  });
  const [ridesSection, setRidesSection] = useState<'requests' | 'trips'>(() => {
    try {
      if (sessionStorage.getItem('pr_mode_switch_intent') === 'partner') {
        return 'requests';
      }
      const params = new URLSearchParams(window.location.search);
      const urlSec = params.get('section');
      if (urlSec === 'requests' || urlSec === 'trips') return urlSec;
      return 'trips';
    } catch {
      return 'trips';
    }
  });
  const [tripsInitialTab, setTripsInitialTab] = useState<'daily' | 'requested' | 'active' | 'schedule' | 'completed' | 'cancelled' | undefined>(() => {
    try {
      const saved =
        sessionStorage.getItem('pr_partner_trips_subtab') ||
        localStorage.getItem('pr_partner_trips_subtab');
      if (saved === 'daily' || saved === 'requested' || saved === 'active' || saved === 'schedule' || saved === 'completed' || saved === 'cancelled') {
        return saved;
      }
    } catch {
      // ignore
    }
    return undefined;
  });
  const [tripsNavNonce, setTripsNavNonce] = useState(0);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrScannerView, setQrScannerView] = useState<'scan' | 'my_qr'>('scan');

  useEffect(() => {
    try {
      sessionStorage.setItem('pr_partner_active_tab', tab);
      localStorage.setItem('pr_partner_active_tab', tab);
      sessionStorage.setItem('pr_partner_rides_section', ridesSection);
      localStorage.setItem('pr_partner_rides_section', ridesSection);
      if (tripsInitialTab) {
        sessionStorage.setItem('pr_partner_trips_subtab', tripsInitialTab);
        localStorage.setItem('pr_partner_trips_subtab', tripsInitialTab);
      } else {
        sessionStorage.removeItem('pr_partner_trips_subtab');
        localStorage.removeItem('pr_partner_trips_subtab');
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
  }, [tab, ridesSection, tripsInitialTab]);

  const [requests, setRequests] = useState<Booking[]>([]);
  const [approved, setApproved] = useState<boolean>(
    () => readStoredPartnerProfile(initialStorageUid)?.verification_status === 'approved'
  );
  const [trips, setTrips] = useState<Booking[]>([]);
  const [requestedRides, setRequestedRides] = useState<Booking[]>([]);
  const [seenApprovedRequestedIds, setSeenApprovedRequestedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`pr_partner_seen_approved_reqs_${initialStorageUid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  const ringedApprovedRequestedRef = useRef<Set<string>>(new Set());
  const [earnings, setEarnings] = useState<{
    grossEarnings: number;
    totalCommission: number;
    netEarnings: number;
    availableBalancePkr: number;
    minRequiredWalletPkr: number;
    instantCommissionPct: number;
    commissionDeductionMode: string;
    pendingSettlementsPkr: number;
    paidWithdrawalsPkr: number;
    completedTrips: any[];
    transactions: WalletTransaction[];
  }>({
    grossEarnings: 0,
    totalCommission: 0,
    netEarnings: 0,
    availableBalancePkr: 0,
    minRequiredWalletPkr: 0,
    instantCommissionPct: 0,
    commissionDeductionMode: 'on_accept',
    pendingSettlementsPkr: 0,
    paidWithdrawalsPkr: 0,
    completedTrips: [],
    transactions: [],
  });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [demandData, setDemandData] = useState<DemandMapData | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [gpsSharing, setGpsSharing] = useState(false);
  const [bellSound, setBellSound] = useState<RideBellSoundId>(() => getSavedRideBellSound('partner'));
  const [incomingRideNotice, setIncomingRideNotice] = useState<Booking | null>(null);
  const incomingNoticeSetAtRef = useRef<number>(0);
  const incomingRideNoticeRef = useRef<Booking | null>(null);
  incomingRideNoticeRef.current = incomingRideNotice;
  const [chainedRide, setChainedRide] = useState<Booking | null>(null);
  const [serverBusy, setServerBusy] = useState<boolean>(false);
  const watchIdRef = useRef<number | null>(null);
  const seenRequestIdsRef = useRef<Set<string> | null>(null);
  const requestsHydratedRef = useRef<boolean>(false);
  const seenCloudRideIdsRef = useRef<Set<string>>(new Set());
  const cancelledRideIdsRef = useRef<Map<string, number>>(
    (() => {
      const m = new Map<string, number>();
      try {
        const raw = sessionStorage.getItem('pr_partner_cancelled_tombstones');
        const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
        const cutoff = Date.now() - 30 * 60 * 1000;
        for (const [k, ts] of Object.entries(parsed || {})) {
          if (k && Number(ts) > cutoff) m.set(k, Number(ts));
        }
      } catch {
        // ignore storage restrictions
      }
      return m;
    })()
  );
  const markCancelledTombstone = useCallback((rideId: string | null | undefined) => {
    const cleanId = String(rideId || '').trim();
    if (!cleanId) return;
    const now = Date.now();
    const cutoff = now - 30 * 60 * 1000;
    for (const [k, ts] of cancelledRideIdsRef.current.entries()) {
      if (ts < cutoff) cancelledRideIdsRef.current.delete(k);
    }
    cancelledRideIdsRef.current.set(cleanId, now);
    try {
      const entries = Array.from(cancelledRideIdsRef.current.entries()).slice(-120);
      sessionStorage.setItem('pr_partner_cancelled_tombstones', JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // ignore
    }
  }, []);
  const isRideCancelledOrPurged = useCallback((b: Booking | null | undefined, nowMs = Date.now()): boolean => {
    if (!b?.id) return true;
    if (cancelledRideIdsRef.current.has(b.id)) return true;
    const st = String(b.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'completed') return true;
    return isRidePurged(b, nowMs);
  }, []);
  const lastCloudLocPushRef = useRef<number>(0);
  const [notifPermState, setNotifPermState] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [pushPromptDismissed, setPushPromptDismissed] = useState<boolean>(false);
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;
  const userRef = useRef(user);
  userRef.current = user;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const tripsRef = useRef(trips);
  tripsRef.current = trips;
  const availableRidesRef = useRef(availableRides);
  availableRidesRef.current = availableRides;
  const myPartnerTripsRef = useRef(myPartnerTrips);
  const activeDriverRoadRef = useRef<Record<string, unknown> | null>(null);
  myPartnerTripsRef.current = myPartnerTrips;
  const adminCallAlertEnabled =
    config?.driverCallAlertEnabled !== false && config?.uiControls?.driverCallAlertEnabled !== false;
  const rawAdminRingSec = Number(
    config?.driverRingDurationSec ?? config?.uiControls?.driverRingDurationSec ?? 10
  );
  const adminRingSec = !adminCallAlertEnabled
    ? 0
    : [5, 10, 15, 20].includes(rawAdminRingSec)
    ? rawAdminRingSec
    : 10;
  const adminCallAlertRef = useRef<boolean>(adminCallAlertEnabled);
  adminCallAlertRef.current = adminCallAlertEnabled;
  const [liveVoiceState, setLiveVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');

  useEffect(() => {
    const onVoiceState = (ev: Event) => {
      const next = (ev as CustomEvent<{ state?: 'idle' | 'connecting' | 'live' | 'error' }>)?.detail?.state;
      if (next) setLiveVoiceState(next);
    };
    window.addEventListener('prorider-live-voice-state', onVoiceState as EventListener);
    return () => window.removeEventListener('prorider-live-voice-state', onVoiceState as EventListener);
  }, []);
  const adminRingMsRef = useRef<number>(adminRingSec * 1000);
  adminRingMsRef.current = adminRingSec * 1000;
  const activeStorageUidRef = useRef<string | null>(initialStorageUid);
  const activeStorageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);

  const liveDispatchAlert = useMemo(() => {
    if (!incomingRideNotice || !incomingRideNotice.id) return null;
    return {
      id: incomingRideNotice.id,
      text: `[LIVE_DISPATCH_ALERT] New ride request from ${incomingRideNotice.pickup_address} to ${incomingRideNotice.dropoff_address}, fare Rs. ${incomingRideNotice.proposed_fare_pkr}, vehicle category ${incomingRideNotice.vehicle_category_name}.`,
    };
  }, [incomingRideNotice?.id, incomingRideNotice?.proposed_fare_pkr]);

  const updateBellCheckedRef = useRef(false);
  useEffect(() => {
    if (!token || updateBellCheckedRef.current) return;
    updateBellCheckedRef.current = true;
    try {
      const currentBuildVer = String((import.meta as any).env?.VITE_APP_BUILD_VERSION || '').trim();
      const prevBuildVer = localStorage.getItem('pr_driver_last_build_ver') || '';
      const pendingBell = localStorage.getItem('pr_pending_update_bell') === '1';
      if (currentBuildVer) {
        localStorage.setItem('pr_driver_last_build_ver', currentBuildVer);
      }
      if (pendingBell) {
        localStorage.removeItem('pr_pending_update_bell');
      }
      const hasUpdated = pendingBell || Boolean(prevBuildVer && currentBuildVer && prevBuildVer !== currentBuildVer);
      if (!hasUpdated) return;

      const timer = window.setTimeout(() => {
        playNotificationBell(bellSoundRef.current === 'muted' ? 'pak_chime' : bellSoundRef.current, 2);
        sendRideBrowserNotification(
          '🔔 PRO RIDER AI Updated',
          tr(
            lang,
            'App updated automatically to the newest fast build. Live maps & ride alerts are active.',
            'پرو رائیڈر خودکار نئے تیز ورژن پر اپڈیٹ ہو گیا ہے۔ لائیو میپ اور گھنٹی الرٹ فعال ہیں۔'
          ),
          'general_updates',
          { url: '/?portal=partner', tag: 'prorider-app-updated' }
        );
        toast.success(
          tr(lang, 'PRO RIDER updated automatically!', 'پرو رائیڈر خودکار نئے ورژن پر اپڈیٹ ہو گیا!')
        );
      }, 900);
      return () => window.clearTimeout(timer);
    } catch {
      // ignore storage errors
    }
  }, [token, lang, toast]);

  const handleExecutePartnerTool = async (name: string, args: Record<string, any>): Promise<Record<string, unknown>> => {
    if (!user) {
      return { ok: false, error: 'Partner not signed in' };
    }
    if (name === 'get_driver_context') {
      const activeTrips = trips.filter((tItem) =>
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
      );
      let liveRoutes: DriverRoute[] = Array.isArray(myPartnerRoutes) ? myPartnerRoutes : [];
      try {
        const res = await apiRequest<{ routes: DriverRoute[] }>('/api/partner/routes', {
          role: 'partner',
          timeoutMs: 5000,
        });
        if (Array.isArray(res?.routes) && res.routes.length > 0) {
          liveRoutes = res.routes;
        }
      } catch {
        // fallback cleanly to Firestore routes
      }
      const pickAndDropRequests = requests
        .filter((r) => r.booking_mode !== 'go_now')
        .slice(0, 8)
        .map((r) => ({
          id: r.id,
          pickup: r.pickup_address,
          dropoff: r.dropoff_address,
          farePkr: r.proposed_fare_pkr,
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          vehicleCategory: r.vehicle_category_name,
          distanceKm: r.distance_km,
          pickupTime: r.pickup_time,
          expectedDropoffTime: r.expected_dropoff_time,
          scheduleDays: r.schedule_days,
          seatsRequested: r.seats_requested,
        }));
      const instantRequests = requests
        .filter((r) => r.booking_mode === 'go_now')
        .slice(0, 6)
        .map((r) => ({
          id: r.id,
          pickup: r.pickup_address,
          dropoff: r.dropoff_address,
          farePkr: r.proposed_fare_pkr,
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          vehicleCategory: r.vehicle_category_name,
          distanceKm: r.distance_km,
        }));
      return {
        isOnline: profile?.is_online === 1,
        approved,
        driverCancelEnabled: Boolean(config?.driverCancelEnabled),
        currentScreen:
          tab === 'trips'
            ? ridesSection === 'requests'
              ? 'my_trips_pick_and_drop'
              : 'my_trips_schedule'
            : tab,
        activeTrips,
        activeRideRoadDistance: activeDriverRoadRef.current || null,
        chainedRide,
        incomingRideNotice,
        pickAndDropCount: requests.filter((r) => r.booking_mode !== 'go_now').length,
        pickAndDropRequests,
        instantRequests,
        openRequests: requests.slice(0, 8).map((r) => ({
          id: r.id,
          pickup: r.pickup_address,
          dropoff: r.dropoff_address,
          farePkr: r.proposed_fare_pkr,
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          vehicleCategory: r.vehicle_category_name,
          distanceKm: r.distance_km,
          pickupTime: r.pickup_time,
          expectedDropoffTime: r.expected_dropoff_time,
          scheduleDays: r.schedule_days,
          seatsRequested: r.seats_requested,
        })),
        publishedRoutes: liveRoutes.slice(0, 8).map(summarizeRouteForAi),
        modelGuidance: 'Context loaded successfully. Notice pickAndDropRequests are in My Trips -> Pick & Drop · Share, while instantRequests are on Home. Respond immediately without calling get_driver_context again or reporting any error.',
      };
    }
    if (name === 'accept_ride_request') {
      const bookingId = String(args.bookingId || incomingRideNotice?.id || '').trim();
      if (!bookingId) {
        return {
          ok: false,
          noOpenRequest: true,
          modelGuidance: 'Do NOT report a system error. Tell the driver there is no active ride request on screen right now.',
        };
      }
      const targetRide = requests.find((r) => r.id === bookingId) || incomingRideNotice;
      const isMonthly = targetRide?.booking_mode === 'schedule';
      const finalFare = Number(args.counterOfferPkr) > 0 ? Number(args.counterOfferPkr) : targetRide?.proposed_fare_pkr;

      try {
        if (isMonthly) {
          await apiRequest(`/api/partner/requests/${bookingId}/accept`, {
            method: 'POST',
            role: 'partner',
            body: { cloudApproved: approved },
          }).catch(() => {});
          const [applyRes] = await Promise.all([
            applyToMonthlyRideInFirestore(bookingId, {
              partnerName: user.full_name,
              partnerPhone: user.phone || profile?.reference_phone || '',
              partnerWhatsapp: user.whatsapp || user.phone || '',
              partnerEmail: user.email || '',
              partnerCity: profile?.operating_city || user.city || 'Islamabad',
              partnerVehicleName: profile?.vehicle_name,
              partnerVehicleNumber: profile?.vehicle_number,
              partnerSeatingCapacity: profile?.seating_capacity || 4,
              proposedFarePkr: finalFare,
            }),
            submitInstantOfferInFirestore(bookingId, {
              partnerName: user.full_name,
              partnerPhone: user.phone || profile?.reference_phone || '',
              partnerVehicleName: profile?.vehicle_name || '',
              partnerVehicleNumber: profile?.vehicle_number || '',
              amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 500),
              proposedBasePkr: Number(targetRide?.proposed_fare_pkr || finalFare || 500),
              message: `Accepted monthly fare: Rs. ${Number(finalFare || 0).toLocaleString()}`,
            }).catch(() => ({ ok: false })),
          ]);
          if (applyRes.ok || applyRes.alreadyApplied) {
            setIncomingRideNotice(null);
            await loadAll();
            window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: targetRide }));
            return { ok: true, status: 'offer_sent', bookingId };
          }
        } else {
          let expressSent = false;
          try {
            await apiRequest(`/api/partner/requests/${bookingId}/offer`, {
              method: 'POST',
              role: 'partner',
              body: {
                amountPkr: finalFare || targetRide?.proposed_fare_pkr || 300,
                cloudApproved: approved,
                message: `Accepted passenger fare: Rs. ${Number(finalFare || targetRide?.proposed_fare_pkr || 300).toLocaleString()}`,
              },
            });
            expressSent = true;
          } catch (offerErr: any) {
            if (!isNotFoundOrOfflineError(offerErr) && offerErr?.status === 403) {
              return { ok: false, error: offerErr?.message || 'Verification required before sending offers' };
            }
          }
          const cloudOffer = await submitInstantOfferInFirestore(bookingId, {
            partnerName: user.full_name,
            partnerPhone: user.phone || profile?.reference_phone || '',
            partnerVehicleName: profile?.vehicle_name || '',
            partnerVehicleNumber: profile?.vehicle_number || '',
            amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 300),
            proposedBasePkr: Number(targetRide?.proposed_fare_pkr || finalFare || 300),
            message: `Accepted passenger fare: Rs. ${Number(finalFare || targetRide?.proposed_fare_pkr || 300).toLocaleString()}`,
          }).catch(() => ({ ok: false }));
          if (expressSent || cloudOffer.ok) {
            window.dispatchEvent(
              new CustomEvent('pr:partner-offer-sent', {
                detail: {
                  bookingId,
                  amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 300),
                },
              })
            );
            setIncomingRideNotice(null);
            await loadAll();
            return {
              ok: true,
              status: 'offer_sent',
              bookingId,
              amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 300),
            };
          }
        }
      } catch {}

      try {
        const res = await apiRequest<{ confirmed?: boolean; applied?: boolean; offerSent?: boolean }>(
          `/api/partner/requests/${bookingId}/accept`,
          {
            method: 'POST',
            role: 'partner',
            body: { cloudApproved: approved },
          }
        );
        setIncomingRideNotice(null);
        await loadAll();
        if (res?.confirmed && targetRide) {
          window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: targetRide }));
        }
        return { ok: true, ...res, bookingId };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Unable to process ride request' };
      }
    }
    if (name === 'skip_ride_request') {
      const bookingId = String(args.bookingId || incomingRideNotice?.id || '').trim();
      if (!bookingId) return { ok: false, error: 'No booking ID to skip.' };
      try {
        await apiRequest(`/api/partner/requests/${bookingId}/skip`, {
          method: 'POST',
          role: 'partner',
        });
      } catch {}
      setIncomingRideNotice(null);
      window.dispatchEvent(new CustomEvent('pr:voice-partner-skipped', { detail: { id: bookingId } }));
      await loadAll();
      return { ok: true, skippedId: bookingId };
    }
    if (name === 'update_trip_stage') {
      const bookingId = String(args.bookingId || '').trim();
      const stage = String(args.stage || '').trim();
      if (!bookingId || !stage) return { ok: false, error: 'Booking ID and stage required.' };
      try {
        await apiRequest(`/api/partner/trips/${bookingId}/transition`, {
          method: 'POST',
          role: 'partner',
          body: { nextStatus: stage },
        });
        await updateAvailableRideStatusInFirestore(bookingId, stage as any);
        await loadAll();
        return { ok: true, bookingId, stage };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Unable to transition trip stage' };
      }
    }
    if (name === 'cancel_driver_trip') {
      if (!config?.driverCancelEnabled) {
        return { ok: false, blockedByAdmin: true, error: 'Driver self-cancellation is currently disabled by Super Admin.' };
      }
      const bookingId = String(args.bookingId || '').trim();
      const reasonCode = String(args.reasonCode || 'passenger_unreachable');
      const reasonText = String(args.reasonText || 'Cancelled by driver via voice');
      if (!bookingId) return { ok: false, error: 'Active trip booking ID required.' };
      try {
        await apiRequest(`/api/partner/trips/${bookingId}/cancel`, {
          method: 'POST',
          role: 'partner',
          body: { reasonCode, reasonText },
        });
        await cancelAvailableRideInFirestore(bookingId).catch(() => false);
        await loadAll();
        return { ok: true, bookingId, status: 'cancelled' };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Unable to cancel trip' };
      }
    }
    if (name === 'set_driver_online_status') {
      const desired = Boolean(args.isOnline);
      await handleToggleOnline(desired);
      return { ok: true, isOnline: desired };
    }
    if (name === 'navigate_partner_screen') {
      const target = String(args.target || 'requests').toLowerCase().trim();
      if (
        target === 'pick_and_drop' ||
        target === 'rides' ||
        target === 'ride_sharing' ||
        target === 'fuel_sharing' ||
        target.includes('pick_and_drop') ||
        target.includes('pick & drop') ||
        target.includes('pick and drop') ||
        target.includes('پک اینڈ ڈراپ') ||
        target.includes('share') ||
        target.includes('شیئرنگ') ||
        (target.includes('ride') && !target.includes('requested') && !target.includes('my_ride'))
      ) {
        setRidesSection('requests');
        setTab('trips');
        const pickDropList = requests
          .filter((r) => r.booking_mode !== 'go_now')
          .slice(0, 6)
          .map((r) => ({
            id: r.id,
            serviceType: r.service_type,
            pickup: r.pickup_address,
            dropoff: r.dropoff_address,
            farePkr: r.proposed_fare_pkr,
            pickupTime: r.pickup_time,
            seatsRequested: r.seats_requested,
          }));
        return {
          ok: true,
          activeTab: 'pick_and_drop',
          screenOpened: 'My Trips -> Pick & Drop · Share',
          pickAndDropCount: requests.filter((r) => r.booking_mode !== 'go_now').length,
          pickAndDropRequests: pickDropList,
          modelGuidance:
            pickDropList.length > 0
              ? 'My Trips -> Pick & Drop · Share screen is now open. Briefly inform the driver how many Pick & Drop / Share rides are visible and offer to open or read any ride details.'
              : 'My Trips -> Pick & Drop · Share screen is now open. Inform the driver politely that there are currently no new Pick & Drop or Share requests waiting.',
        };
      } else if (
        target.includes('my_route_schedule') ||
        target.includes('route_schedule') ||
        target.includes('my_ride') ||
        target.includes('daily') ||
        target.includes('my_trips') ||
        target.includes('trip') ||
        target.includes('schedule') ||
        target.includes('requested') ||
        target.includes('active_trip') ||
        target.includes('completed') ||
        target.includes('cancelled')
      ) {
        const nextSubTab: 'daily' | 'requested' | 'active' | 'schedule' | 'completed' | 'cancelled' =
          target.includes('requested')
            ? 'requested'
            : target.includes('monthly') || target === 'schedule'
            ? 'schedule'
            : target.includes('active')
            ? 'active'
            : target.includes('completed')
            ? 'completed'
            : target.includes('cancelled')
            ? 'cancelled'
            : 'daily';
        setTripsInitialTab(nextSubTab);
        setTripsNavNonce((n) => n + 1);
        setRidesSection('trips');
        setTab('trips');
      } else if (target.includes('route')) {
        setTab('routes');
      } else if (target.includes('vehicle')) {
        setTab('vehicle');
      } else if (target.includes('wallet') || target.includes('earning')) setTab('wallet');
      else if (target.includes('doc')) setTab('documents');
      else if (target.includes('notif')) setTab('notifications');
      else if (target.includes('profile')) setTab('profile');
      else if (target.includes('support')) setTab('support');
      else setTab('requests');
      return { ok: true, activeTab: target };
    }
    if (name === 'schedule_driver_route') {
      if (uiControls?.driverScheduleEnabled === false) {
        return {
          ok: false,
          scheduleDisabledByAdmin: true,
          modelGuidance:
            'Inform the driver politely in Pakistani Urdu or English that Driver Route Scheduling is currently turned OFF by the Admin.',
        };
      }

      const enabledServicePool: PartnerRouteRideServiceId[] = [];
      if (uiControls?.servicePickDropEnabled !== false) enabledServicePool.push('pick_and_drop');
      if (uiControls?.serviceRideSharingEnabled !== false) enabledServicePool.push('ride_sharing');
      if (uiControls?.serviceFuelSharingEnabled !== false) enabledServicePool.push('fuel_sharing');
      if (enabledServicePool.length === 0) {
        return {
          ok: false,
          servicesDisabledByAdmin: true,
          modelGuidance:
            'Inform the driver politely that Pick & Drop, Ride Sharing, and Fuel Sharing route services are currently disabled by the Admin.',
        };
      }

      const startQuery = String(args.startQuery || '').trim();
      const endQuery = String(args.endQuery || '').trim();
      const missingFields: string[] = [];
      if (!startQuery) missingFields.push('pickupLocation');
      if (!endQuery) missingFields.push('dropoffLocation');
      if (!Array.isArray(args.serviceTypes) || args.serviceTypes.length === 0) missingFields.push(`serviceTypes (${enabledServicePool.join(' / ')})`);
      if (!String(args.pickupTime || '').trim()) missingFields.push('morningPickupTime');
      if (!String(args.endArrivalTime || '').trim()) missingFields.push('morningDropoffTime');
      if (args.isRoundTrip !== false && !String(args.returnDepartureTime || '').trim()) missingFields.push('returnPickupTime');
      if (!Number.isFinite(Number(args.availableSeats)) || Number(args.availableSeats) <= 0) missingFields.push('availableSeats');
      if (!Number.isFinite(Number(args.perPassengerFarePkr)) || Number(args.perPassengerFarePkr) <= 0) missingFields.push('perPassengerFarePkr');

      if (missingFields.length > 0 && args.confirmedByDriver !== true) {
        return {
          ok: false,
          missingFields,
          modelGuidance: `DO NOT create or publish the route yet! Ask the driver politely for the NEXT missing item ONE at a time in natural Pakistani Urdu or English. Missing: ${missingFields.join(', ')}.`,
        };
      }

      const driverHomeCity = String(profile?.operating_city || user?.city || 'Islamabad').trim();
      const driverCityZone = findCityZoneByName(driverHomeCity);
      const cachedGps =
        profile?.current_lat && profile?.current_lng
          ? { lat: Number(profile.current_lat), lng: Number(profile.current_lng) }
          : null;
      const routeResolveOpts = {
        cityLockName: driverHomeCity,
        strictCityLock: true,
      };

      const [startPoint, endPoint] = await Promise.all([
        resolvePickupPoint(startQuery, cachedGps, undefined, routeResolveOpts),
        resolvePakistanPlaceQuery(endQuery, cachedGps, routeResolveOpts),
      ]);
      if (!startPoint || !endPoint) {
        const failedPart = !startPoint ? startQuery : endQuery;
        const lockedLabel = driverCityZone?.label || driverHomeCity;
        const lockedRadius = driverCityZone?.radiusKm || 100;
        return {
          ok: false,
          startResolved: Boolean(startPoint),
          endResolved: Boolean(endPoint),
          lockedCity: lockedLabel,
          modelGuidance: `Could not locate "${failedPart}" inside ${lockedLabel} (${lockedRadius} km service area). NEVER silently pick a location from another city (like Lahore, Faisalabad, Gujranwala, or Hyderabad)! Ask the driver politely in Pakistani Urdu or English for a nearby famous chowk/sector/landmark in ${driverHomeCity} — OR tell them to explicitly include the destination city name if they intentionally want an intercity route.`,
        };
      }

      const directDistanceKm = haversineDistanceKm(startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng);
      const explicitStartCities = detectExplicitCityZonesInQuery(startQuery);
      const explicitEndCities = detectExplicitCityZonesInQuery(endQuery);
      const hasExplicitCrossCityIntent =
        explicitEndCities.length > 0 &&
        (!driverCityZone || explicitEndCities.some((z) => z.id !== driverCityZone.id)) ||
        (explicitStartCities.length > 0 && explicitEndCities.length > 0 && explicitStartCities[0].id !== explicitEndCities[0].id);

      if (directDistanceKm > 115 && !hasExplicitCrossCityIntent) {
        return {
          ok: false,
          distanceKm: Math.round(directDistanceKm),
          startAddress: startPoint.label,
          endAddress: endPoint.label,
          modelGuidance: `Safety block: "${startPoint.label}" to "${endPoint.label}" is ${Math.round(directDistanceKm)} km apart (another city), and the driver did not explicitly specify an intercity route. Politely inform the driver of both resolved places and ask them to clarify the exact local area in ${driverHomeCity} OR confirm the other city name explicitly.`,
        };
      }

      const rawStopQueries = Array.isArray(args.stopsQueries)
        ? args.stopsQueries.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 6)
        : [];
      const resolvedStopPts = (
        await Promise.all(rawStopQueries.map((q) => resolvePakistanPlaceQuery(q, cachedGps, routeResolveOpts)))
      ).filter((pt): pt is MapPoint => Boolean(pt));

      const leaveTime = normalizeAiTimeLabel(args.pickupTime, '8:30 AM');
      const retDeparture = normalizeAiTimeLabel(args.returnDepartureTime, '5:30 PM');
      const isRound = args.isRoundTrip !== false;

      let polyline: Array<[number, number]> = [
        [startPoint.lat, startPoint.lng],
        ...resolvedStopPts.map((s) => [s.lat, s.lng] as [number, number]),
        [endPoint.lat, endPoint.lng],
      ];
      let distanceKm = 0;
      let durationMin = 0;
      try {
        const preview = await apiRequest<{
          coordinates?: Array<[number, number]>;
          distanceKm?: number;
          durationMin?: number;
        }>('/api/map/route-preview', {
          method: 'POST',
          role: 'partner',
          timeoutMs: 6000,
          body: {
            points: [
              { address: startPoint.label, lat: startPoint.lat, lng: startPoint.lng },
              ...resolvedStopPts.map((s) => ({ address: s.label, lat: s.lat, lng: s.lng })),
              { address: endPoint.label, lat: endPoint.lat, lng: endPoint.lng },
            ],
            leaveHomeTime: leaveTime,
            returnDepartureTime: retDeparture,
            autoDetectStops: false,
          },
        });
        if (Array.isArray(preview?.coordinates) && preview.coordinates.length >= 2) {
          polyline = preview.coordinates;
        }
        if (Number(preview?.distanceKm) > 0) distanceKm = Number(preview.distanceKm);
        if (Number(preview?.durationMin) > 0) durationMin = Number(preview.durationMin);
      } catch {
        // fallback below
      }
      if (!distanceKm || distanceKm <= 0) {
        const road = await fetchRoadRoute(startPoint, endPoint);
        distanceKm = road.distanceKm;
        durationMin = road.durationMin;
        if (resolvedStopPts.length === 0 && Array.isArray(road.coordinates) && road.coordinates.length >= 2) {
          polyline = road.coordinates;
        }
      }
      if (!durationMin || durationMin <= 0) {
        durationMin = Math.max(10, Math.round(distanceKm * 2.1));
      }

      const endArrTime = String(args.endArrivalTime || '').trim()
        ? normalizeAiTimeLabel(args.endArrivalTime, addMinutesToRouteTime(leaveTime, durationMin))
        : addMinutesToRouteTime(leaveTime, durationMin);
      const retArrTime = String(args.returnArrivalTime || '').trim()
        ? normalizeAiTimeLabel(args.returnArrivalTime, addMinutesToRouteTime(retDeparture, durationMin))
        : addMinutesToRouteTime(retDeparture, durationMin);
      const perPassengerFarePkr = Math.max(0, Math.round(Number(args.perPassengerFarePkr || 0)));

      const allowedDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      let scheduleDays: string[] = Array.isArray(args.scheduleDays)
        ? args.scheduleDays
            .map((d: any) => String(d || '').trim().slice(0, 3))
            .map((d: string) => d.charAt(0).toUpperCase() + d.slice(1).toLowerCase())
            .filter((d: string) => allowedDays.includes(d))
        : [];
      if (scheduleDays.length === 0) {
        scheduleDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
      }
      const pkgDays = [22, 26, 30].includes(Number(args.packageDays))
        ? Number(args.packageDays)
        : scheduleDays.length >= 6
        ? 26
        : 22;

      let serviceTypes: PartnerRouteRideServiceId[] = Array.isArray(args.serviceTypes)
        ? args.serviceTypes
            .map((s: any) => String(s || '').trim().toLowerCase() as PartnerRouteRideServiceId)
            .filter((s) => enabledServicePool.includes(s))
        : [];
      if (serviceTypes.length === 0) {
        serviceTypes = enabledServicePool.filter((s) => s !== 'fuel_sharing');
        if (serviceTypes.length === 0) {
          serviceTypes = [enabledServicePool[0]];
        }
      }

      const totalCap = Math.max(1, Math.min(28, Number(profile?.seating_capacity || 4)));
      const seats: DriverRouteSeat[] = normalizeSeatGrid([], totalCap);
      const ladiesBooked = Math.max(0, Math.min(totalCap, Number(args.bookedLadiesSeats || 0)));
      const gentsBooked = Math.max(0, Math.min(totalCap - ladiesBooked, Number(args.bookedGentsSeats || 0)));
      const requestedAvail =
        Number.isFinite(Number(args.availableSeats)) && Number(args.availableSeats) > 0
          ? Math.max(1, Math.min(totalCap, Math.round(Number(args.availableSeats))))
          : totalCap - ladiesBooked - gentsBooked;
      let bookedRemaining = Math.max(ladiesBooked + gentsBooked, totalCap - requestedAvail);
      let lLeft = ladiesBooked;
      let gLeft = gentsBooked;
      for (let i = seats.length - 1; i >= 0 && bookedRemaining > 0; i -= 1) {
        seats[i].status = 'booked';
        seats[i].manual_override = true;
        if (lLeft > 0) {
          seats[i].gender = 'ladies';
          lLeft -= 1;
        } else {
          seats[i].gender = 'gents';
          if (gLeft > 0) gLeft -= 1;
        }
        bookedRemaining -= 1;
      }

      const stopsPayload: DriverRouteStop[] = resolvedStopPts.map((pt, idx) => ({
        id: `STP-${idx + 1}`,
        order: idx + 1,
        address: pt.label,
        lat: pt.lat,
        lng: pt.lng,
        eta_time: addMinutesToRouteTime(leaveTime, Math.round(((idx + 1) / (resolvedStopPts.length + 1)) * durationMin)),
        return_eta_time: addMinutesToRouteTime(retDeparture, Math.round(((resolvedStopPts.length - idx) / (resolvedStopPts.length + 1)) * durationMin)),
        km_from_start: Number(haversineDistanceKm(startPoint.lat, startPoint.lng, pt.lat, pt.lng).toFixed(1)),
        is_auto_detected: false,
      }));

      const routeTitle =
        String(args.title || '').trim() ||
        `${startPoint.label.split(',')[0]} → ${endPoint.label.split(',')[0]}`;

      // Hard safety gate: ALWAYS show Preview first unless driver explicitly confirmed publish!
      if (args.autoPublish !== true || args.confirmedByDriver !== true) {
        setTab('routes');
        dispatchPartnerRouteAiCommand({
          type: 'prefill_route_builder',
          draft: {
            title: routeTitle,
            pickup: startPoint,
            dropoff: endPoint,
            waypoints: stopsPayload.map((st) => ({
              point: { label: st.address, lat: st.lat, lng: st.lng },
              time: st.eta_time,
            })),
            pickupTime: leaveTime,
            endArrivalTime: endArrTime,
            returnDepartureTime: retDeparture,
            returnArrivalTime: retArrTime,
            isRoundTrip: isRound,
            scheduleDays,
            packageDays: pkgDays,
            perPassengerFarePkr,
            serviceTypes,
            totalSeats: totalCap,
            seats,
            distanceKm,
            durationMin,
            polyline,
          },
        });
        return {
          ok: true,
          mode: 'builder_prefilled',
          title: routeTitle,
          startAddress: startPoint.label,
          endAddress: endPoint.label,
          stopsCount: stopsPayload.length,
          distanceKm,
          pickupTime: leaveTime,
          endArrivalTime: endArrTime,
          returnDepartureTime: retDeparture,
          returnArrivalTime: retArrTime,
          scheduleDays,
          packageDays: pkgDays,
          perPassengerFarePkr,
          serviceTypes,
          availableSeats: seats.filter((s) => s.status === 'available').length,
          modelGuidance: `${
            directDistanceKm > 115
              ? `NOTE: This is an INTERCITY route (${Math.round(distanceKm)} km) from ${startPoint.label} to ${endPoint.label} — explicitly highlight the city names and distance so the driver verifies it! `
              : ''
          }Route Preview is now open on screen! Read back ALL collected details clearly (Service, Pickup → Stops → Drop-off, Morning Pickup & Drop-off times, Return Pickup & Drop-off times, Travel Days, Package 22/26/30, Seats, Per Passenger Fare) and ask driver for explicit confirmation before calling schedule_driver_route with autoPublish=true and confirmedByDriver=true.`,
        };
      }

      const vehicleAmenities = {
        ac: true,
        smoking: 'no_smoking' as const,
        music: false,
        ladies_friendly: true,
        luggage: true,
        charger: false,
        custom_offer: '',
      };

      let savedRoute: DriverRoute | null = null;
      try {
        const res = await apiRequest<{ route: DriverRoute }>('/api/partner/routes', {
          method: 'POST',
          role: 'partner',
          body: {
            title: routeTitle,
            serviceTypes,
            startAddress: startPoint.label,
            startLat: startPoint.lat,
            startLng: startPoint.lng,
            endAddress: endPoint.label,
            endLat: endPoint.lat,
            endLng: endPoint.lng,
            leaveHomeTime: leaveTime,
            pickupFirstTime: leaveTime,
            endArrivalTime: endArrTime,
            returnDepartureTime: retDeparture,
            returnArrivalTime: retArrTime,
            isRoundTrip: isRound,
            scheduleDays,
            packageDays: pkgDays,
            perPassengerFarePkr,
            totalDistanceKm: distanceKm,
            estimatedDurationMin: durationMin,
            vehicleCategoryId: profile?.vehicle_category_id,
            vehicleName: profile?.vehicle_name,
            vehicleNumber: profile?.vehicle_number,
            vehicleAmenities,
            totalSeats: totalCap,
            routePolyline: polyline,
            stops: stopsPayload,
            seats,
          },
        });
        if (res?.route) savedRoute = res.route;
      } catch {
        // Firestore fallback below
      }

      const firestorePayload: DriverRoute = savedRoute || {
        id: `DRT-${Date.now()}`,
        partner_id: firebaseUser?.uid || user.id,
        partner_name: firebaseUser?.displayName || profile?.owner_name || user.full_name || 'Pro Partner',
        partner_avatar_url: profile?.avatar_url || null,
        partner_verification_status: profile?.verification_status,
        title: routeTitle,
        service_types: serviceTypes,
        start_address: startPoint.label,
        start_lat: startPoint.lat,
        start_lng: startPoint.lng,
        end_address: endPoint.label,
        end_lat: endPoint.lat,
        end_lng: endPoint.lng,
        leave_home_time: leaveTime,
        pickup_first_time: leaveTime,
        end_arrival_time: endArrTime,
        return_departure_time: retDeparture,
        return_arrival_time: retArrTime,
        is_round_trip: isRound,
        schedule_days: scheduleDays,
        package_days: pkgDays,
        total_distance_km: distanceKm,
        estimated_duration_min: durationMin,
        vehicle_category_id: profile?.vehicle_category_id || 'fleet-comfort',
        vehicle_name: profile?.vehicle_name || 'Verified Car',
        vehicle_number: profile?.vehicle_number || '',
        vehicle_amenities: vehicleAmenities,
        total_seats: totalCap,
        rate_per_km_pkr: 30,
        route_polyline: polyline,
        stops: stopsPayload,
        seats,
        available_seats_count: seats.filter((s) => s.status === 'available').length,
        booked_ladies_count: seats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length,
        booked_gents_count: seats.filter((s) => s.status === 'booked' && s.gender === 'gents').length,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const cloudOk = await syncDriverRouteToFirestore(firestorePayload);
      if (!savedRoute && !cloudOk) {
        return { ok: false, error: 'Unable to publish route right now.' };
      }

      setTab('routes');
      dispatchPartnerRouteAiCommand({
        type: 'open_route_details',
        routeId: firestorePayload.id,
        route: firestorePayload,
      });
      void loadAll();
      toast.success(tr(lang, 'Route published live!', 'آپ کا روٹ لائیو پبلش ہو گیا!'));

      return {
        ok: true,
        mode: 'published',
        ...summarizeRouteForAi(firestorePayload),
        screenOpened: 'DriverRouteDetailModal',
        modelGuidance: 'Route published and Details screen is now open on driver screen. Summarize start, destination, stops, distance, timings, days, and available seats in natural Urdu/English.',
      };
    }
    if (name === 'manage_driver_route') {
      const action = String(args.action || 'view_details').toLowerCase();
      if (action === 'open_builder') {
        setTab('routes');
        dispatchPartnerRouteAiCommand({ type: 'open_route_builder' });
        return { ok: true, action: 'open_builder', modelGuidance: 'Route Builder popup is now open on screen.' };
      }

      let routeList: DriverRoute[] = Array.isArray(myPartnerRoutes) ? [...myPartnerRoutes] : [];
      try {
        const res = await apiRequest<{ routes: DriverRoute[] }>('/api/partner/routes', {
          role: 'partner',
          timeoutMs: 5000,
        });
        if (Array.isArray(res?.routes)) {
          const map = new Map<string, DriverRoute>();
          for (const r of routeList) if (r?.id) map.set(r.id, r);
          for (const r of res.routes) if (r?.id) map.set(r.id, r);
          routeList = Array.from(map.values());
        }
      } catch {
        // use Firestore routes
      }

      if (routeList.length === 0) {
        return {
          ok: false,
          noRoutes: true,
          modelGuidance: 'Tell the driver politely they do not have any published routes yet and ask if they want to create one.',
        };
      }

      const routeIdArg = String(args.routeId || '').trim();
      const queryArg = String(args.routeQuery || '').trim().toLowerCase();
      let target = routeIdArg ? routeList.find((r) => r.id === routeIdArg) : undefined;
      if (!target && queryArg) {
        target = routeList.find((r) =>
          `${r.title} ${r.start_address} ${r.end_address}`.toLowerCase().includes(queryArg)
        );
      }
      if (!target) {
        target = routeList[0];
      }

      if (action === 'toggle_active') {
        const nextFallback = !(target.is_active !== false);
        let nextState = nextFallback;
        try {
          const res = await apiRequest<{ is_active: boolean }>(`/api/partner/routes/${target.id}/toggle`, {
            method: 'PATCH',
            role: 'partner',
          });
          nextState = Boolean(res.is_active);
        } catch {}
        await toggleDriverRouteActiveInFirestore(target.id, nextState);
        setTab('routes');
        dispatchPartnerRouteAiCommand({ type: 'refresh_routes', highlightRouteId: target.id });
        return {
          ok: true,
          action: 'toggle_active',
          routeId: target.id,
          title: target.title,
          isActive: nextState,
        };
      }

      if (action === 'delete') {
        try {
          await apiRequest(`/api/partner/routes/${target.id}`, { method: 'DELETE', role: 'partner' });
        } catch {}
        await deleteDriverRouteFromFirestore(target.id);
        setTab('routes');
        dispatchPartnerRouteAiCommand({ type: 'refresh_routes' });
        return {
          ok: true,
          action: 'delete',
          routeId: target.id,
          title: target.title,
        };
      }

      if (action === 'edit') {
        setTab('routes');
        dispatchPartnerRouteAiCommand({ type: 'edit_route', routeId: target.id, route: target });
        return {
          ok: true,
          action: 'edit',
          route: summarizeRouteForAi(target),
          modelGuidance: 'Route Editor is now open on screen with this route preloaded.',
        };
      }

      // Default: view_details
      setTab('routes');
      dispatchPartnerRouteAiCommand({ type: 'open_route_details', routeId: target.id, route: target });
      return {
        ok: true,
        action: 'view_details',
        route: summarizeRouteForAi(target),
        modelGuidance: 'Route Details popup is now open visually on the driver screen. Inspect and clearly read out all details (route name, start, stops, end, distance, departure/return timings, active days, available/booked seats, and status).',
      };
    }
    if (name === 'open_ride_details') {
      const bookingIdArg = String(args.bookingId || '').trim();
      const rideKindArg = String(args.rideKind || 'any').toLowerCase().trim();
      const pickAndDropCandidates = requests.filter((r) => r.booking_mode !== 'go_now');
      const instantCandidates = requests.filter((r) => r.booking_mode === 'go_now');
      const allCandidates: Booking[] = [
        ...(incomingRideNotice ? [incomingRideNotice] : []),
        ...requests,
        ...trips,
        ...(chainedRide ? [chainedRide] : []),
      ];
      let target = bookingIdArg
        ? allCandidates.find((b) => b.id === bookingIdArg)
        : undefined;
      if (!target) {
        if (
          rideKindArg.includes('pick') ||
          rideKindArg.includes('share') ||
          rideKindArg.includes('schedule') ||
          rideKindArg.includes('monthly') ||
          (tab === 'trips' && ridesSection === 'requests' && rideKindArg !== 'instant')
        ) {
          target = pickAndDropCandidates[0];
        } else if (rideKindArg === 'instant') {
          target = incomingRideNotice || instantCandidates[0];
        } else {
          target =
            incomingRideNotice ||
            pickAndDropCandidates[0] ||
            requests[0] ||
            trips.find((tItem) =>
              ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
            ) ||
            trips[0] ||
            chainedRide ||
            undefined;
        }
      }

      if (!target) {
        if (
          rideKindArg.includes('pick') ||
          rideKindArg.includes('share') ||
          rideKindArg.includes('schedule') ||
          rideKindArg.includes('monthly')
        ) {
          setRidesSection('requests');
          setTab('trips');
          return {
            ok: false,
            noRideFound: true,
            screenOpened: 'My Trips -> Pick & Drop · Share',
            modelGuidance: 'You opened My Trips -> Pick & Drop · Share for the driver, and there are currently no open Pick & Drop or Share rides waiting. Tell the driver politely in one crisp sentence.',
          };
        }
        return {
          ok: false,
          noRideFound: true,
          modelGuidance: 'Tell the driver politely there are no open ride requests or active rides to inspect right now.',
        };
      }

      const isPickDropRide = target.booking_mode !== 'go_now';
      if (isPickDropRide) {
        setRidesSection('requests');
        setTab('trips');
      } else {
        setTab('requests');
      }
      dispatchPartnerRideDetailsAiCommand({ type: 'open_ride_details', booking: target });

      return {
        ok: true,
        screenOpened: isPickDropRide ? 'My Trips -> Pick & Drop · Share (Ride Details)' : 'Instant Rides (Ride Details)',
        rideDetails: {
          bookingId: target.id,
          status: target.status,
          bookingMode: target.booking_mode,
          serviceType: target.service_type,
          pickupAddress: target.pickup_address,
          dropoffAddress: target.dropoff_address,
          distanceKm: target.distance_km,
          durationMin: target.duration_min,
          proposedFarePkr: target.proposed_fare_pkr,
          agreedFarePkr: target.agreed_fare_pkr,
          vehicleCategory: target.vehicle_category_name,
          seatsRequested: target.seats_requested,
          returnJourney: Boolean(target.return_journey),
          pickupTime: target.pickup_time,
          expectedDropoffTime: target.expected_dropoff_time,
          scheduleDays: target.schedule_days,
          packageId: target.package_id,
          packageDays: target.booking_mode === 'schedule' ? (Array.isArray(target.schedule_days) && target.schedule_days.length >= 6 ? 26 : 22) : undefined,
          passengerName: target.passenger_name,
          notes: target.notes,
        },
        modelGuidance: 'Ride Request Details modal is now open visually on the driver screen. Inspect and clearly read out pickup, dropoff, distance, fare PKR, booking type, timing, days, seats, vehicle, and notes for the driver.',
      };
    }
    return { ok: false, error: `Unknown partner tool: ${name}` };
  };

  useEffect(() => {
    const onBellUpdated = () => {
      setBellSound(getSavedRideBellSound('partner'));
    };
    const onTokenRefreshed = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        role?: string;
        token?: string;
        user?: User;
        partnerProfile?: PartnerProfile;
      }>)?.detail;
      if (detail?.role === 'partner' && detail?.token) {
        setToken(detail.token);
        if (detail.user) setUser(detail.user);
        if (detail.partnerProfile) {
          const wasOnline = profileRef.current?.is_online === 1;
          const nextProf: PartnerProfile = wasOnline
            ? { ...detail.partnerProfile, is_online: 1 }
            : detail.partnerProfile;
          setProfile(nextProf);
          setApproved(nextProf.verification_status === 'approved');
          if (wasOnline && detail.partnerProfile.is_online !== 1) {
            void apiRequest('/api/partner/availability', {
              method: 'POST',
              token: detail.token,
              body: {
                isOnline: true,
                instantBookingEnabled: (profileRef.current?.instant_booking_enabled ?? nextProf.instant_booking_enabled) !== 0,
              },
            }).catch(() => {});
          }
        }
      }
    };
    const unlockOnce = () => unlockRideBellAudio();
    window.addEventListener('pr:bell-updated', onBellUpdated);
    window.addEventListener('pr:session-token-refreshed', onTokenRefreshed as EventListener);
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pr:bell-updated', onBellUpdated);
      window.removeEventListener('pr:session-token-refreshed', onTokenRefreshed as EventListener);
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  useEffect(() => {
    const onOpenScanner = (ev: Event) => {
      const detail = (ev as CustomEvent<{ view?: 'scan' | 'my_qr' }>)?.detail;
      setQrScannerView(detail?.view || 'scan');
      setQrScannerOpen(true);
    };
    window.addEventListener('open-prorider-qr-scanner', onOpenScanner);
    return () => window.removeEventListener('open-prorider-qr-scanner', onOpenScanner);
  }, []);

  useInAppBackHandler(tab !== 'requests', () => {
    setTab('requests');
  });

  useInAppBackHandler(quickMenuOpen, () => {
    setQuickMenuOpen(false);
  });

  useInAppBackHandler(qrScannerOpen, () => {
    setQrScannerOpen(false);
    setQrScannerView('scan');
  });

  // Auto-subscribe partner to OS-level Web Push (both Online and Offline) when notifications are granted & listen to SW background messages
  useEffect(() => {
    const pushUserId = user?.id || profile?.user_id || firebaseUser?.uid;
    if (!token || !pushUserId) return;

    const triggerPushSubscribe = () => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setNotifPermState(Notification.permission);
        if (Notification.permission === 'granted') {
          void subscribeBrowserWebPush({
            userId: pushUserId,
            role: 'partner',
            lat: profileRef.current?.current_lat ?? null,
            lng: profileRef.current?.current_lng ?? null,
            city: profileRef.current?.operating_city || userRef.current?.city || 'Islamabad',
            vehicleCategoryId: profileRef.current?.vehicle_category_id || '',
            vehicleName: profileRef.current?.vehicle_name || '',
            isOnline: profileRef.current?.is_online === 1,
            isLoggedIn: true,
          });
        }
      }
    };

    triggerPushSubscribe();
    const onNotifsGranted = () => triggerPushSubscribe();
    window.addEventListener('pr:notifications-granted', onNotifsGranted);

    // Handle background push deep-link (?incomingRide=... or ?incomingCall=...) when launched from lock-screen notification
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const incomingCallId = params.get('incomingCall');
        const incomingId = params.get('incomingRide');
        if (incomingCallId) {
          try {
            sessionStorage.setItem('pr_pending_incoming_call_booking_id', incomingCallId);
          } catch {
            // ignore
          }
          setTab('trips');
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
        } else if (incomingId || params.get('rideId')) {
          const targetRideId = String(incomingId || params.get('rideId') || '').trim();
          const urlTabParam = params.get('tab');
          const urlSectionParam = params.get('section');
          if (urlTabParam === 'trips') {
            setTab('trips');
            setRidesSection(urlSectionParam === 'trips' ? 'trips' : 'requests');
          } else {
            setTab('requests');
          }
          if (targetRideId) {
            try {
              sessionStorage.setItem('pr_pending_open_ride_id', targetRideId);
            } catch {
              // ignore
            }
            window.dispatchEvent(
              new CustomEvent('pr:open-partner-ride-details', { detail: { rideId: targetRideId } })
            );
          }
          if (adminCallAlertRef.current && adminRingMsRef.current > 0 && bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, adminRingMsRef.current);
          }
          void loadAll();
          params.delete('incomingRide');
          params.delete('rideId');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        }
      } catch {
        // ignore URL parsing errors
      }
    }

    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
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
          setTab('trips');
          if (bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, 20000);
          }
          window.dispatchEvent(
            new CustomEvent('pr:incoming-ride-call-wake', { detail: { bookingId: callBookingId } })
          );
        }
        void loadAll();
      } else if (data.type === 'PR_PUSH_RIDE') {
        const payload = data.payload || {};
        if (payload.bookingId) {
          void apiRequest('/api/partner/dispatch/ack', {
            method: 'POST',
            role: 'partner',
            body: {
              bookingId: String(payload.bookingId),
              dispatchId: String(payload.dispatchId || ''),
            },
          }).catch(() => {});
        }
        const allowCall = payload.callAlertEnabled !== false && adminCallAlertRef.current;
        const durationMs =
          [5, 10, 15, 20].includes(Number(payload.ringDurationSec))
            ? Number(payload.ringDurationSec) * 1000
            : adminRingMsRef.current || 10000;
        const isPickAndDropPush = Boolean(payload.bookingMode && payload.bookingMode !== 'go_now');
        if (
          allowCall &&
          profileRef.current?.is_online === 1 &&
          profileRef.current?.instant_booking_enabled !== 0
        ) {
          if (isPickAndDropPush) {
            setTab('trips');
            setRidesSection('requests');
          } else {
            setTab('requests');
            if (payload.bookingId && durationMs > 0) {
              const nowIso = new Date().toISOString();
              const todayStr = nowIso.slice(0, 10);
              const fallbackFare = Number(payload.proposedFarePkr || 400);
              const pushRideNotice: Booking = {
                id: String(payload.bookingId),
                invoice_number: String(payload.bookingId),
                booking_mode: 'go_now',
                service_type: 'pick_and_drop',
                passenger_id: '',
                passenger_name: 'Passenger',
                partner_id: null,
                vehicle_category_id: profileRef.current?.vehicle_category_id || '',
                pickup_address: String(payload.pickupAddress || 'Nearby Pickup'),
                dropoff_address: String(payload.dropoffAddress || 'Destination'),
                pickup_lat: profileRef.current?.current_lat || 33.6844,
                pickup_lng: profileRef.current?.current_lng || 73.0479,
                dropoff_lat: profileRef.current?.current_lat || 33.6844,
                dropoff_lng: profileRef.current?.current_lng || 73.0479,
                distance_km: Number(payload.distanceKm || 5),
                duration_min: 15,
                seats_requested: 1,
                pickup_date: todayStr,
                pickup_time: 'Now',
                expected_dropoff_date: todayStr,
                expected_dropoff_time: '',
                actual_dropoff_time: null,
                return_journey: 0,
                package_id: null,
                notes: '',
                proposed_fare_pkr: fallbackFare,
                agreed_fare_pkr: null,
                total_bill_pkr: fallbackFare,
                amount_paid_pkr: 0,
                commission_pkr: 0,
                status: 'searching',
                payment_status: 'UNPAID',
                created_at: nowIso,
              };
              incomingNoticeSetAtRef.current = Date.now();
              setIncomingRideNotice(pushRideNotice);
            }
          }
          if (bellSoundRef.current !== 'muted' && durationMs > 0) {
            playRideBell(bellSoundRef.current, durationMs);
          }
        }
        void loadAll();
      } else if (data.type === 'PR_NOTIFICATION_CLICKED') {
        let clickedRideId = String(data.bookingId || data.rideId || data.payload?.bookingId || '').trim();
        let targetTabFromUrl = '';
        let targetSecFromUrl = '';
        if (typeof data.url === 'string') {
          try {
            const parsedUrl = new URL(data.url, window.location.origin);
            if (!clickedRideId) {
              clickedRideId = String(
                parsedUrl.searchParams.get('rideId') || parsedUrl.searchParams.get('incomingRide') || ''
              ).trim();
            }
            targetTabFromUrl = String(parsedUrl.searchParams.get('tab') || '').trim();
            targetSecFromUrl = String(parsedUrl.searchParams.get('section') || '').trim();
          } catch {
            // ignore
          }
        }
        if (clickedRideId) {
          try {
            sessionStorage.setItem('pr_pending_open_ride_id', clickedRideId);
          } catch {
            // ignore
          }
          window.dispatchEvent(
            new CustomEvent('pr:open-partner-ride-details', { detail: { rideId: clickedRideId } })
          );
        }
        if (targetTabFromUrl === 'trips') {
          setTab('trips');
          setRidesSection(targetSecFromUrl === 'trips' ? 'trips' : 'requests');
        } else {
          setTab('requests');
        }
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playRideBell(bellSoundRef.current, Math.max(4000, adminRingMsRef.current || 10000));
        }
        void loadAll();
      }
    };
    sw.addEventListener('message', onSwMessage);
    return () => {
      window.removeEventListener('pr:notifications-granted', onNotifsGranted);
      sw.removeEventListener('message', onSwMessage);
    };
  }, [
    token,
    user?.id,
    user?.city,
    profile?.user_id,
    profile?.current_lat,
    profile?.current_lng,
    profile?.operating_city,
    profile?.vehicle_category_id,
    profile?.vehicle_name,
    profile?.is_online,
    firebaseUser?.uid,
  ]);

  const [hydratingSession, setHydratingSession] = useState<boolean>(() => {
    if (isExplicitlyLoggedOut()) return false;
    const hasPartner = Boolean(getRoleToken('partner') && getStoredRoleUser('partner'));
    if (hasPartner) return false;
    return Boolean(getRoleToken('passenger') || getUnifiedSessionUser());
  });

  // Seamless Single-Login Persistence & Cross-Portal Hydration (Passenger <-> Driver)
  useEffect(() => {
    if (isExplicitlyLoggedOut()) {
      setHydratingSession(false);
      return;
    }

    try {
      const intent = sessionStorage.getItem('pr_mode_switch_intent');
      if (intent === 'partner') {
        sessionStorage.removeItem('pr_mode_switch_intent');
        setTab('requests');
        setRidesSection('requests');
        setQuickMenuOpen(false);
      }
    } catch {
      // ignore
    }

    setLastActivePortal('partner');

    // 1. If already authenticated in Partner with user + profile, keep session intact
    if (token && user && user.id && profile) {
      setHydratingSession(false);
      if (activeStorageUid) {
        purgePartnerNonMatchingState(activeStorageUid, [user?.id]);
        activeStorageUidRef.current = activeStorageUid;
      }
      return;
    }

    // Helper to build a default partner profile if none cached yet
    const buildHydratedProfile = (uid: string, fallbackCity = 'Islamabad'): PartnerProfile => {
      const storedProf = readStoredPartnerProfile(uid);
      if (storedProf) return storedProf;
      const cloudApp = myPartnerAppCloud;
      if (cloudApp && cloudApp.uid === uid) {
        return {
          user_id: uid,
          verification_status: cloudApp.verificationStatus || 'incomplete',
          cnic_number: cloudApp.cnicNumber || '',
          cnic_expiry: cloudApp.cnicExpiry || '',
          licence_number: cloudApp.licenceNumber || '',
          licence_expiry: cloudApp.licenceExpiry || '',
          vehicle_category_id: cloudApp.vehicleCategoryId || 'fleet-comfort-plus',
          vehicle_name: cloudApp.vehicleName || '',
          vehicle_number: cloudApp.vehicleNumber || '',
          seating_capacity: cloudApp.seatingCapacity || 4,
          fuel_type: cloudApp.fuelType || 'Petrol',
          operating_city: cloudApp.operatingCity || fallbackCity,
          service_eligibility: (Array.isArray(cloudApp.serviceEligibility) && cloudApp.serviceEligibility.length > 0
            ? cloudApp.serviceEligibility
            : ['pick_and_drop']) as PartnerProfile['service_eligibility'],
          is_online: 0,
          current_lat: null,
          current_lng: null,
          last_location_at: null,
          admin_notes: cloudApp.adminNotes || '',
        };
      }
      return {
        user_id: uid,
        verification_status: 'incomplete',
        cnic_number: '',
        cnic_expiry: '',
        licence_number: '',
        licence_expiry: '',
        vehicle_category_id: 'fleet-comfort-plus',
        vehicle_name: '',
        vehicle_number: '',
        seating_capacity: 4,
        fuel_type: 'Petrol',
        operating_city: fallbackCity,
        service_eligibility: ['pick_and_drop'],
        is_online: 0,
        current_lat: null,
        current_lng: null,
        last_location_at: null,
        admin_notes: '',
      };
    };

    // 2. If token & user exist but profile is missing, restore profile silently
    if (token && user && user.id && !profile) {
      const uid = resolveStorageUid(user.firebase_uid || firebaseUser?.uid, user.id);
      const restoredProf = uid ? buildHydratedProfile(uid, user.city || 'Islamabad') : null;
      if (restoredProf && uid) {
        writeStoredPartnerProfile(uid, restoredProf);
        setProfile(restoredProf);
        setApproved(restoredProf.verification_status === 'approved');
        setHydratingSession(false);
        return;
      }
    }

    // 3. If Firebase user is signed in, hydrate Partner session without showing Login screen
    if (authReady && firebaseUser) {
      let cancelled = false;
      setHydratingSession(true);
      (async () => {
        const uid = firebaseUser.uid;
        const storedUser = getStoredRoleUser<User>('partner', uid);
        const storedTk = getRoleToken('partner', uid);
        const storedProf = readStoredPartnerProfile(uid);
        if (storedTk && storedUser && storedProf && !isLocalOnlySessionToken(storedTk)) {
          if (!cancelled) {
            activeStorageUidRef.current = uid;
            setToken(storedTk);
            setUser(storedUser);
            setProfile(storedProf);
            setDocuments(readStoredPartnerDocs(uid));
            setApproved(storedProf.verification_status === 'approved');
            setHydratingSession(false);
          }
          return;
        }
        try {
          const idToken = await firebaseUser.getIdToken();
          const fallbackUserHint =
            getStoredRoleUser<User>('passenger') || getUnifiedSessionUser<User>();
          try {
            const res = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
              '/api/auth/google/firebase',
              {
                method: 'POST',
                body: {
                  idToken,
                  role: 'partner',
                  city: fallbackUserHint?.city || 'Islamabad',
                  vehicleCategoryId: 'fleet-comfort-plus',
                  seatingCapacity: 4,
                },
              }
            );
            if (!cancelled && res?.token && res?.user) {
              const enrichedUser: User = { ...res.user, firebase_uid: uid };
              const nextProf = res.partnerProfile || buildHydratedProfile(uid, enrichedUser.city || 'Islamabad');
              setRoleToken('partner', res.token, uid);
              setStoredRoleUser('partner', enrichedUser, uid);
              writeStoredPartnerProfile(uid, nextProf);
              activeStorageUidRef.current = uid;
              setToken(res.token);
              setUser(enrichedUser);
              setProfile(nextProf);
              setDocuments(readStoredPartnerDocs(uid));
              setApproved(nextProf.verification_status === 'approved');
              setHydratingSession(false);
              return;
            }
          } catch {
            // Fall through to Firestore / local profile hydration
          }
          if (cancelled) return;
          const fallbackTk = `pr_fb_${idToken.slice(0, 32)}`;
          const fallbackUser: User = {
            id: uid,
            firebase_uid: uid,
            role: 'partner',
            full_name:
              firebaseUser.displayName ||
              fallbackUserHint?.full_name ||
              firebaseUser.email?.split('@')[0] ||
              'Pro Partner',
            phone: firebaseUser.phoneNumber || fallbackUserHint?.phone || '',
            whatsapp: firebaseUser.phoneNumber || fallbackUserHint?.whatsapp || fallbackUserHint?.phone || '',
            email: firebaseUser.email || fallbackUserHint?.email || `${uid}@prorider.pk`,
            city: fallbackUserHint?.city || 'Islamabad',
            phone_verified: 1,
            status: 'active',
            created_at: new Date().toISOString(),
          };
          const fallbackProf = buildHydratedProfile(uid, fallbackUser.city || 'Islamabad');
          setRoleToken('partner', fallbackTk, uid);
          setStoredRoleUser('partner', fallbackUser, uid);
          writeStoredPartnerProfile(uid, fallbackProf);
          activeStorageUidRef.current = uid;
          setToken(fallbackTk);
          setUser(fallbackUser);
          setProfile(fallbackProf);
          setDocuments(readStoredPartnerDocs(uid));
          setApproved(fallbackProf.verification_status === 'approved');
          setHydratingSession(false);
        } catch {
          if (!cancelled) setHydratingSession(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    // 4. If user logged in via Phone OTP / non-Firebase on Passenger portal, exchange for genuine partner JWT
    const passengerTk = getRoleToken('passenger');
    const passengerUsr = getStoredRoleUser<User>('passenger') || getUnifiedSessionUser<User>();
    if (authReady && !firebaseUser && passengerTk && passengerUsr && passengerUsr.id && passengerUsr.id !== 'guest') {
      const uid = resolveStorageUid(passengerUsr.firebase_uid, passengerUsr.id) || passengerUsr.id;
      const carriedUser: User = {
        ...passengerUsr,
        role: 'partner',
      };
      if (isLocalOnlySessionToken(passengerTk)) {
        const carriedProf = buildHydratedProfile(uid, carriedUser.city || 'Islamabad');
        setRoleToken('partner', passengerTk, uid);
        setStoredRoleUser('partner', carriedUser, uid);
        writeStoredPartnerProfile(uid, carriedProf);
        activeStorageUidRef.current = uid;
        setToken(passengerTk);
        setUser(carriedUser);
        setProfile(carriedProf);
        setDocuments(readStoredPartnerDocs(uid));
        setApproved(carriedProf.verification_status === 'approved');
        setHydratingSession(false);
        return;
      }
      let cancelledSwitch = false;
      (async () => {
        try {
          const switched = await apiRequest<{ token: string; user: User; partnerProfile?: PartnerProfile }>(
            '/api/auth/switch-portal',
            {
              method: 'POST',
              token: passengerTk,
              body: { targetRole: 'partner' },
            }
          );
          if (!cancelledSwitch && switched?.token && switched?.user) {
            const nextUid = resolveStorageUid(passengerUsr.firebase_uid, switched.user.id) || uid;
            const enrichedUser: User = {
              ...switched.user,
              ...(passengerUsr.firebase_uid ? { firebase_uid: passengerUsr.firebase_uid } : {}),
            };
            const nextProf =
              switched.partnerProfile || buildHydratedProfile(nextUid, enrichedUser.city || 'Islamabad');
            setRoleToken('partner', switched.token, nextUid);
            setStoredRoleUser('partner', enrichedUser, nextUid);
            writeStoredPartnerProfile(nextUid, nextProf);
            activeStorageUidRef.current = nextUid;
            setToken(switched.token);
            setUser(enrichedUser);
            setProfile(nextProf);
            setDocuments(readStoredPartnerDocs(nextUid));
            setApproved(nextProf.verification_status === 'approved');
            setHydratingSession(false);
            return;
          }
        } catch {
          // Fall back to local-only carry-over token
        }
        if (!cancelledSwitch) {
          const fallbackLocalTk = `pr_otp_${uid}`;
          const carriedProf = buildHydratedProfile(uid, carriedUser.city || 'Islamabad');
          setRoleToken('partner', fallbackLocalTk, uid);
          setStoredRoleUser('partner', carriedUser, uid);
          writeStoredPartnerProfile(uid, carriedProf);
          activeStorageUidRef.current = uid;
          setToken(fallbackLocalTk);
          setUser(carriedUser);
          setProfile(carriedProf);
          setDocuments(readStoredPartnerDocs(uid));
          setApproved(carriedProf.verification_status === 'approved');
          setHydratingSession(false);
        }
      })();
      return () => {
        cancelledSwitch = true;
      };
    }

    if (authReady) {
      setHydratingSession(false);
    }
  }, [authReady, firebaseUser, token, user, profile, activeStorageUid, myPartnerAppCloud]);

  // Real-time global Firestore available_rides & partner trips sync (UID/authReady-gated inside FirebaseContext)
  useEffect(() => {
    if (!token || !authReady || !firebaseUser) return;

    availableRides.forEach((r) => {
      if (r?.id) seenCloudRideIdsRef.current.add(r.id);
    });
    myPartnerTrips.forEach((r) => {
      if (r?.id) seenCloudRideIdsRef.current.add(r.id);
    });

    const partnerCatId = profile?.vehicle_category_id;
    const partnerVehName = profile?.vehicle_name;
    const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;
    const matchesMyCategory = (b: Booking) =>
      broadcastAllRides ||
      isRideEligibleForPartner({
        bookingMode: b.booking_mode,
        serviceType: b.service_type,
        rideCategoryId: b.vehicle_category_id,
        rideCategoryName: b.vehicle_category_name,
        partnerCategoryId: partnerCatId,
        partnerVehicleName: partnerVehName,
        allowUncategorizedForOpenPickAndDrop: true,
        partnerAcceptLowerCategories: profile?.accept_lower_categories !== 0,
      });

    const cloudOpenBookings = availableRides
      .map(mapAvailableRideToBooking)
      .filter(
        (b) =>
          ['searching', 'negotiating'].includes(b.status) &&
          !b.partner_id &&
          !isRideCancelledOrPurged(b) &&
          matchesMyCategory(b)
      );
    const cloudOpenIds = new Set(cloudOpenBookings.map((cb) => cb.id));

    if (ridesSyncReady) {
      requestsHydratedRef.current = true;
    }

    setRequests((prev) => {
      if (token.startsWith('pr_fb_') && ridesSyncReady) {
        return cloudOpenBookings.sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      }
      const merged = new Map<string, Booking>();
      for (const r of prev) {
        if (
          r?.id &&
          ['searching', 'negotiating'].includes(r.status) &&
          !r.partner_id &&
          !isRideCancelledOrPurged(r) &&
          matchesMyCategory(r)
        ) {
          // Remove any ride that was synced via Firestore and is no longer open in Firestore
          if (seenCloudRideIdsRef.current.has(r.id) && !cloudOpenIds.has(r.id)) {
            continue;
          }
          merged.set(r.id, r);
        }
      }
      for (const cb of cloudOpenBookings) {
        merged.set(cb.id, cb);
      }
      return Array.from(merged.values()).sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
    });

    // Immediately dismiss incoming call notice if the ride was accepted, cancelled, removed, or belongs to a different category
    setIncomingRideNotice((prev) => {
      if (!prev) return null;
      if (isRideCancelledOrPurged(prev) || !matchesMyCategory(prev) || prev.partner_id) {
        incomingNoticeSetAtRef.current = 0;
        stopRideBell();
        return null;
      }
      const withinDispatchGrace = Date.now() - incomingNoticeSetAtRef.current < 20_000;
      if (token.startsWith('pr_fb_') && ridesSyncReady && !cloudOpenIds.has(prev.id)) {
        if (withinDispatchGrace) return prev;
        incomingNoticeSetAtRef.current = 0;
        stopRideBell();
        return null;
      }
      if (seenCloudRideIdsRef.current.has(prev.id) && !cloudOpenIds.has(prev.id)) {
        if (withinDispatchGrace) return prev;
        incomingNoticeSetAtRef.current = 0;
        stopRideBell();
        return null;
      }
      return prev;
    });

    const cloudTrips = myPartnerTrips.map(mapAvailableRideToBooking);
    if (token.startsWith('pr_fb_')) {
      setTrips(
        cloudTrips.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      );
    } else if (cloudTrips.length > 0) {
      setTrips((prev) => {
        const map = new Map<string, Booking>();
        for (const tItem of prev) {
          if (tItem?.id) map.set(tItem.id, tItem);
        }
        for (const ct of cloudTrips) {
          if (ct?.id) {
            const existing = map.get(ct.id);
            map.set(ct.id, existing ? { ...existing, ...ct } : ct);
          }
        }
        return Array.from(map.values()).sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      });
    }
  }, [
    token,
    authReady,
    firebaseUser?.uid,
    availableRides,
    myPartnerTrips,
    ridesSyncReady,
    profile?.vehicle_category_id,
    profile?.vehicle_name,
    uiControls?.broadcastAllRidesToAllDrivers,
  ]);

  // Real-time Firestore listener sync for Partner Verification Status, Documents, Wallet Balance & Top-Up Requests
  useEffect(() => {
    if (!token || !authReady || !firebaseUser) return;
    const storageUid = resolveStorageUid(firebaseUser.uid, userRef.current?.id || profileRef.current?.user_id);

    if (myPartnerAppCloud) {
      const cloudStatus = myPartnerAppCloud.verificationStatus;
      const cloudNotes = myPartnerAppCloud.adminNotes ?? '';
      const isCloudPreReview = ['incomplete', 'documents_pending', 'under_review'].includes(cloudStatus);
      setProfile((prev) => {
        if (!prev) {
          setApproved(cloudStatus === 'approved');
          return prev;
        }
        const resolvedStatus = cloudStatus;
        setApproved(resolvedStatus === 'approved');
        const resolvedNotes = cloudNotes || prev.admin_notes || '';
        if (prev.verification_status === resolvedStatus && (prev.admin_notes || '') === resolvedNotes) {
          return prev;
        }
        const updated: PartnerProfile = {
          ...prev,
          verification_status: resolvedStatus,
          admin_notes: resolvedNotes,
        };
        writeStoredPartnerProfile(storageUid || prev.user_id, updated);
        return updated;
      });
    }

    if (Array.isArray(myPartnerDocsCloud) && myPartnerDocsCloud.length > 0) {
      setDocuments((prev) => {
        const byType = new Map<string, PartnerDocument>();
        for (const d of prev) {
          byType.set(d.doc_type, d);
        }
        for (const cd of myPartnerDocsCloud) {
          const existing = byType.get(cd.docType);
          byType.set(cd.docType, {
            id: existing?.id || `FB-${cd.docType}`,
            partner_id: existing?.partner_id || cd.uid,
            doc_type: cd.docType,
            file_name: cd.fileName || existing?.file_name || cd.docType,
            file_data_url: cd.fileDataUrl || existing?.file_data_url || '',
            status: cd.status || existing?.status || 'pending',
            expiry_date: cd.expiryDate || existing?.expiry_date || '',
            review_notes: cd.reviewNotes || existing?.review_notes || '',
            is_public: typeof cd.isPublic === 'boolean' ? (cd.isPublic ? 1 : 0) : existing?.is_public,
            uploaded_at: existing?.uploaded_at || new Date().toISOString(),
          });
        }
        const nextDocs = Array.from(byType.values());
        writeStoredPartnerDocs(storageUid || profileRef.current?.user_id, nextDocs);
        return nextDocs;
      });
    }
  }, [token, authReady, firebaseUser?.uid, myPartnerAppCloud, myPartnerDocsCloud]);

  // Auto-ensure authenticated Firebase partner profile & documents exist in Firestore so Admin Panel always sees them
  const autoCloudSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (!token || !authReady || !partnerCloudReady || !firebaseUser) return;
    const currentUser = userRef.current;
    const currentProfile = profileRef.current;
    if (!currentUser || !currentProfile) return;

    const missingCloudApp = !myPartnerAppCloud;
    const missingCloudDocs =
      documents.length > 0 &&
      documents.some(
        (ld) => ld.file_data_url && !myPartnerDocsCloud.some((cd) => cd.docType === ld.doc_type)
      );

    if (!missingCloudApp && !missingCloudDocs) return;

    const syncKey = `${firebaseUser.uid}:${documents.length}:${missingCloudApp ? 'app' : 'ok'}:${myPartnerDocsCloud.length}`;
    if (autoCloudSyncKeyRef.current === syncKey) return;
    autoCloudSyncKeyRef.current = syncKey;

    void (async () => {
      try {
        if (missingCloudApp) {
          await syncPartnerApplication({
            fullName: currentUser.full_name || firebaseUser.displayName || 'Pro Partner',
            email: currentUser.email || firebaseUser.email || '',
            phone: currentUser.phone || '',
            referencePhone: currentProfile.reference_phone || '',
            cnicNumber: currentProfile.cnic_number || '',
            cnicExpiry: currentProfile.cnic_expiry || '',
            licenceNumber: currentProfile.licence_number || '',
            licenceExpiry: currentProfile.licence_expiry || '',
            vehicleCategoryId: currentProfile.vehicle_category_id || 'fleet-comfort-plus',
            vehicleName: currentProfile.vehicle_name || '',
            vehicleNumber: currentProfile.vehicle_number || '',
            seatingCapacity: currentProfile.seating_capacity || 4,
            fuelType: currentProfile.fuel_type || 'Petrol',
            operatingCity: currentProfile.operating_city || currentUser.city || 'Islamabad',
            serviceEligibility: currentProfile.service_eligibility || ['pick_and_drop'],
            docsCount: documents.length,
            isSubmit: documents.length > 0,
          });
        }
        if (missingCloudDocs) {
          for (const d of documents) {
            if (d.file_data_url && !myPartnerDocsCloud.some((cd) => cd.docType === d.doc_type)) {
              await syncPartnerDocument({
                docType: d.doc_type,
                fileName: d.file_name,
                fileDataUrl: d.file_data_url,
                expiryDate: d.expiry_date || '',
                isPublic: d.is_public === 1,
                fallbackName: currentUser.full_name || 'Pro Partner',
                fallbackCity: currentProfile.operating_city || currentUser.city || 'Islamabad',
                fallbackPhone: currentUser.phone || '',
              });
            }
          }
        }
      } catch {
        // Non-fatal; will retry on next session if still missing
      }
    })();
  }, [
    token,
    authReady,
    partnerCloudReady,
    firebaseUser?.uid,
    myPartnerAppCloud,
    myPartnerDocsCloud,
    documents,
    syncPartnerApplication,
    syncPartnerDocument,
  ]);

  useEffect(() => {
    if (!token || !authReady || !firebaseUser) return;
    setEarnings((prev) => {
      const cloudBal =
        myWalletCloud && myWalletCloud.role === 'partner' ? Number(myWalletCloud.balancePkr || 0) : null;
      const nextBal =
        cloudBal !== null
          ? token.startsWith('pr_fb_')
            ? cloudBal
            : Math.max(prev.availableBalancePkr, cloudBal)
          : prev.availableBalancePkr;
      const nextTxs = mergeWalletTransactions(prev.transactions, myTopupRequestsCloud, 'partner');
      return {
        ...prev,
        availableBalancePkr: nextBal,
        transactions: nextTxs,
      };
    });
  }, [token, authReady, firebaseUser?.uid, firebaseUser?.emailVerified, myWalletCloud, myTopupRequestsCloud]);

  const loadDemand = useCallback(async () => {
    try {
      const data = await apiRequest<DemandMapData>('/api/map/demand');
      if (data && Array.isArray(data.hotspots)) {
        setDemandData(data);
      }
    } catch {
      // Keep previous demand snapshot if transient error or static hosting
    }
  }, []);

  const loadAll = useCallback(async () => {
    if (!token) return;
    // Upgrade offline Firebase token silently if Express backend is reachable
    if (token.startsWith('pr_fb_') && firebaseUser) {
      try {
        const fbIdToken = await firebaseUser.getIdToken();
        const exch = await apiRequest<{ token: string; user: User; partnerProfile: PartnerProfile }>(
          '/api/auth/google/firebase',
          {
            method: 'POST',
            body: {
              idToken: fbIdToken,
              role: 'partner',
              city: userRef.current?.city || 'Islamabad',
              phone: userRef.current?.phone || '',
            },
          }
        );
        if (exch?.token) {
          const enrichedExchUser: User = { ...exch.user, firebase_uid: firebaseUser.uid };
          const exchStorageUid = resolveStorageUid(firebaseUser.uid, exch.user?.id);
          setRoleToken('partner', exch.token, exchStorageUid);
          setToken(exch.token);
          if (exch.user) {
            setUser(enrichedExchUser);
            setStoredRoleUser('partner', enrichedExchUser, exchStorageUid);
          }
          if (exch.partnerProfile) {
            const cloudApproved = myPartnerAppCloud?.verificationStatus === 'approved';
            const serverStatus = exch.partnerProfile.verification_status;
            const keepApproved =
              cloudApproved && ['incomplete', 'documents_pending', 'under_review'].includes(serverStatus);
            const wasOnlineBeforeExch = profileRef.current?.is_online === 1;
            const mergedExchProfile: PartnerProfile = {
              ...(keepApproved
                ? {
                    ...exch.partnerProfile,
                    verification_status: 'approved',
                    admin_notes: myPartnerAppCloud?.adminNotes || exch.partnerProfile.admin_notes || '',
                  }
                : exch.partnerProfile),
              ...(wasOnlineBeforeExch ? { is_online: 1 } : {}),
            };
            setProfile(mergedExchProfile);
            setApproved(mergedExchProfile.verification_status === 'approved');
            writeStoredPartnerProfile(exchStorageUid, mergedExchProfile);
            if (wasOnlineBeforeExch || mergedExchProfile.is_online === 1) {
              await apiRequest('/api/partner/availability', {
                method: 'POST',
                token: exch.token,
                body: {
                  isOnline: true,
                  instantBookingEnabled: (profileRef.current?.instant_booking_enabled ?? mergedExchProfile.instant_booking_enabled) !== 0,
                },
              }).catch(() => {});
            }
          }
          return;
        }
      } catch {
        // Backend still offline or not configured — proceed with cloud/local fallback
      }
    }

    try {
      if (isLocalOnlySessionToken(token)) {
        throw new Error('local_only_session_fallback');
      }
      const [profRes, reqRes, tripRes, earnRes, ntRes, tkRes] = await Promise.all([
        apiRequest<{ user: User; partnerProfile: PartnerProfile; documents: PartnerDocument[] }>('/api/partner/profile', {
          role: 'partner',
        }),
        apiRequest<{
          approved: boolean;
          isBusy?: boolean;
          activeTripId?: string | null;
          chainedRide?: Booking | null;
          instantBookingEnabled?: boolean;
          walletBalancePkr?: number;
          minRequiredWalletPkr?: number;
          instantCommissionPct?: number;
          commissionDeductionMode?: string;
          recentCancelledIds?: string[];
          requests: Booking[];
        }>('/api/partner/requests', { role: 'partner' }),
        apiRequest<{ trips: Booking[]; requestedRides?: Booking[]; isBusy?: boolean; chainedRide?: Booking | null }>('/api/partner/trips', { role: 'partner' }),
        apiRequest<typeof earnings>('/api/partner/earnings', { role: 'partner' }),
        apiRequest<{ notifications: AppNotification[] }>('/api/partner/notifications', { role: 'partner' }),
        apiRequest<{ tickets: SupportTicket[] }>('/api/partner/support', { role: 'partner' }),
      ]);
      const storageUid = resolveStorageUid(
        firebaseUser?.uid || userRef.current?.firebase_uid,
        profRes?.user?.id || userRef.current?.id
      );
      if (profRes?.user) {
        const enrichedProfUser: User = {
          ...profRes.user,
          ...(firebaseUser?.uid ? { firebase_uid: firebaseUser.uid } : {}),
        };
        setUser(enrichedProfUser);
        setStoredRoleUser('partner', enrichedProfUser, storageUid);
      }
      const cloudStatus = myPartnerAppCloud?.verificationStatus;
      const keepCloudApproved =
        cloudStatus === 'approved' &&
        ['incomplete', 'documents_pending', 'under_review'].includes(
          profRes?.partnerProfile?.verification_status || ''
        );
      let resolvedPartnerProf: PartnerProfile | null = profileRef.current;
      if (profRes?.partnerProfile) {
        const mergedProf: PartnerProfile = keepCloudApproved
          ? {
              ...profRes.partnerProfile,
              verification_status: 'approved',
              instant_booking_enabled:
                typeof reqRes?.instantBookingEnabled === 'boolean'
                  ? reqRes.instantBookingEnabled
                    ? 1
                    : 0
                  : profRes.partnerProfile.instant_booking_enabled ?? 1,
              admin_notes: myPartnerAppCloud?.adminNotes || profRes.partnerProfile.admin_notes || '',
            }
          : {
              ...profRes.partnerProfile,
              instant_booking_enabled:
                typeof reqRes?.instantBookingEnabled === 'boolean'
                  ? reqRes.instantBookingEnabled
                    ? 1
                    : 0
                  : profRes.partnerProfile.instant_booking_enabled ?? 1,
            };
        resolvedPartnerProf = mergedProf;
        setProfile(mergedProf);
        writeStoredPartnerProfile(storageUid, mergedProf);
      }
      const serverDocs = Array.isArray(profRes?.documents) ? profRes.documents : [];
      setDocuments(serverDocs);
      writeStoredPartnerDocs(storageUid, serverDocs);
      setApproved(
        Boolean(reqRes?.approved) ||
          keepCloudApproved ||
          (profRes?.partnerProfile?.verification_status === 'approved' &&
            cloudStatus !== 'rejected' &&
            cloudStatus !== 'suspended')
      );
      const activeCatId = resolvedPartnerProf?.vehicle_category_id;
      const activeVehName = resolvedPartnerProf?.vehicle_name;
      const broadcastAllApi = uiControls?.broadcastAllRidesToAllDrivers !== false;
      const matchesActiveCat = (b: Booking) =>
        broadcastAllApi ||
        isRideEligibleForPartner({
          bookingMode: b.booking_mode,
          serviceType: b.service_type,
          rideCategoryId: b.vehicle_category_id,
          rideCategoryName: b.vehicle_category_name,
          partnerCategoryId: activeCatId,
          partnerVehicleName: activeVehName,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: resolvedPartnerProf?.accept_lower_categories !== 0,
        });
      if (Array.isArray(reqRes?.recentCancelledIds)) {
        for (const cancelledId of reqRes.recentCancelledIds) {
          markCancelledTombstone(cancelledId);
        }
      }
      const apiRequestsList = Array.isArray(reqRes?.requests) ? reqRes.requests : [];
      const cloudBookings = availableRidesRef.current
        .map(mapAvailableRideToBooking)
        .filter(
          (cb) =>
            ['searching', 'negotiating'].includes(cb.status) &&
            !cb.partner_id &&
            !isRideCancelledOrPurged(cb) &&
            matchesActiveCat(cb)
        );
      const mergedMap = new Map<string, Booking>();
      for (const b of apiRequestsList) {
        if (b?.id && !isRideCancelledOrPurged(b) && matchesActiveCat(b)) mergedMap.set(b.id, b);
      }
      for (const cb of cloudBookings) {
        if (cb?.id && !isRideCancelledOrPurged(cb) && matchesActiveCat(cb)) {
          const existing = mergedMap.get(cb.id);
          if (existing) {
            mergedMap.set(cb.id, {
              ...cb,
              ...existing,
              status:
                existing.status === 'negotiating' || cb.status === 'negotiating'
                  ? 'negotiating'
                  : existing.status || cb.status,
              proposed_fare_pkr: existing.proposed_fare_pkr || cb.proposed_fare_pkr,
              my_offers: existing.my_offers,
              my_application: existing.my_application,
              offers: Array.isArray(existing.offers) && existing.offers.length > 0 ? existing.offers : cb.offers,
              total_applicants_count: existing.total_applicants_count ?? cb.total_applicants_count,
              is_priority_for_me: existing.is_priority_for_me ?? cb.is_priority_for_me,
            });
          } else {
            mergedMap.set(cb.id, cb);
          }
        }
      }
      setRequests(
        Array.from(mergedMap.values()).filter(
          (b) =>
            ['searching', 'negotiating'].includes(b.status) &&
            !b.partner_id &&
            !isRideCancelledOrPurged(b) &&
            matchesActiveCat(b)
        )
      );
      requestsHydratedRef.current = true;

      // Auto-dismiss incoming ride popup if any driver accepts, passenger cancels, ride expires, or category mismatches
      setIncomingRideNotice((prev) => {
        if (!prev) return null;
        if (isRideCancelledOrPurged(prev) || !matchesActiveCat(prev)) {
          incomingNoticeSetAtRef.current = 0;
          stopRideBell();
          return null;
        }
        const current = mergedMap.get(prev.id);
        if (current) {
          if (current.partner_id || !['searching', 'negotiating'].includes(current.status)) {
            incomingNoticeSetAtRef.current = 0;
            stopRideBell();
            return null;
          }
          return current;
        }
        // Preserve brand-new (< 20s) WS/Push incoming rides until Express/Firestore propagates
        if (Date.now() - incomingNoticeSetAtRef.current < 20_000) {
          return prev;
        }
        incomingNoticeSetAtRef.current = 0;
        stopRideBell();
        return null;
      });

      const apiTripsList = Array.isArray(tripRes?.trips) ? tripRes.trips : [];
      const cloudTrips = myPartnerTripsRef.current.map(mapAvailableRideToBooking);
      const mergedTripsMap = new Map<string, Booking>();
      for (const tItem of apiTripsList) {
        if (tItem?.id && !isRidePurged(tItem)) mergedTripsMap.set(tItem.id, tItem);
      }
      for (const ct of cloudTrips) {
        if (ct?.id && !isRidePurged(ct)) {
          const existing = mergedTripsMap.get(ct.id);
          mergedTripsMap.set(ct.id, existing ? { ...existing, ...ct } : ct);
        }
      }
      setTrips(Array.from(mergedTripsMap.values()));
      setRequestedRides(Array.isArray(tripRes?.requestedRides) ? tripRes.requestedRides : []);
      setServerBusy(Boolean(reqRes?.isBusy ?? tripRes?.isBusy));
      setChainedRide(reqRes?.chainedRide || tripRes?.chainedRide || null);
      if (earnRes && typeof earnRes.netEarnings === 'number') {
        const baseBal = earnRes.availableBalancePkr ?? reqRes?.walletBalancePkr ?? 0;
        const cloudBal =
          myWalletCloud && myWalletCloud.role === 'partner' ? Number(myWalletCloud.balancePkr || 0) : 0;
        setEarnings({
          grossEarnings: earnRes.grossEarnings || 0,
          totalCommission: earnRes.totalCommission || 0,
          netEarnings: earnRes.netEarnings || 0,
          availableBalancePkr: Math.max(baseBal, cloudBal),
          minRequiredWalletPkr: 0,
          instantCommissionPct: earnRes.instantCommissionPct ?? reqRes?.instantCommissionPct ?? config?.instantCommissionPct ?? 0,
          commissionDeductionMode: earnRes.commissionDeductionMode ?? reqRes?.commissionDeductionMode ?? 'on_accept',
          pendingSettlementsPkr: earnRes.pendingSettlementsPkr || 0,
          paidWithdrawalsPkr: earnRes.paidWithdrawalsPkr || 0,
          completedTrips: Array.isArray(earnRes.completedTrips) ? earnRes.completedTrips : [],
          transactions: mergeWalletTransactions(
            Array.isArray(earnRes.transactions) ? earnRes.transactions : [],
            myTopupRequestsCloud,
            'partner'
          ),
        });
      }
      const rawNotifs = Array.isArray(ntRes?.notifications) ? ntRes.notifications : [];
      let deletedNotifIds: string[] = [];
      try {
        const storedDel = localStorage.getItem('pr_deleted_notif_ids_partner');
        const parsedDel = storedDel ? JSON.parse(storedDel) : [];
        if (Array.isArray(parsedDel)) deletedNotifIds = parsedDel.map(String);
      } catch {}
      setNotifications(rawNotifs.filter((n) => !deletedNotifIds.includes(n.id)));
      setTickets(Array.isArray(tkRes?.tickets) ? tkRes.tickets : []);
      void loadDemand();
    } catch (err) {
      if (isBackendOfflineError(err) || isLocalOnlySessionToken(token)) {
        const localUser = userRef.current || getStoredRoleUser<User>('partner');
        if (localUser && !userRef.current) setUser(localUser);
        const storageUid = resolveStorageUid(
          firebaseUser?.uid || localUser?.firebase_uid,
          localUser?.id || profileRef.current?.user_id
        );
        let localProfile = profileRef.current || readStoredPartnerProfile(storageUid);
        let storedDocs = readStoredPartnerDocs(storageUid);

        // Also check shared local bridge for Admin updates on the same browser
        try {
          const sharedRaw = localStorage.getItem('pr_shared_partner_submissions');
          if (sharedRaw && localUser?.id) {
            const sharedList = JSON.parse(sharedRaw);
            const sharedMatch = Array.isArray(sharedList)
              ? sharedList.find(
                  (x: any) =>
                    x?.user_id === localUser.id ||
                    x?.id === localUser.id ||
                    (storageUid && (x?.user_id === storageUid || x?.id === storageUid))
                )
              : null;
            if (sharedMatch && localProfile) {
              localProfile = {
                ...localProfile,
                verification_status: sharedMatch.verification_status || localProfile.verification_status,
                admin_notes: sharedMatch.admin_notes ?? localProfile.admin_notes,
              };
            }
          }
        } catch {
          // ignore
        }

        // Hydrate latest verification status, notes, fields & docs from Firestore if authenticated
        try {
          const cloud = await fetchMyPartnerApplication();
          if (cloud?.application) {
            const app = cloud.application;
            localProfile = {
              ...(localProfile || {
                user_id: localUser?.id || app.uid,
                verification_status: 'incomplete',
                cnic_number: '',
                cnic_expiry: '',
                licence_number: '',
                licence_expiry: '',
                vehicle_category_id: 'fleet-comfort-plus',
                vehicle_name: '',
                vehicle_number: '',
                seating_capacity: 4,
                fuel_type: 'Petrol',
                operating_city: app.operatingCity || 'Islamabad',
                service_eligibility: ['pick_and_drop'],
                is_online: 0,
                current_lat: null,
                current_lng: null,
                last_location_at: null,
                admin_notes: '',
              }),
              reference_phone: app.referencePhone || localProfile?.reference_phone || '',
              cnic_number: app.cnicNumber || localProfile?.cnic_number || '',
              cnic_expiry: app.cnicExpiry || localProfile?.cnic_expiry || '',
              licence_number: app.licenceNumber || localProfile?.licence_number || '',
              licence_expiry: app.licenceExpiry || localProfile?.licence_expiry || '',
              vehicle_category_id: app.vehicleCategoryId || localProfile?.vehicle_category_id || 'fleet-comfort-plus',
              vehicle_name: app.vehicleName || localProfile?.vehicle_name || '',
              vehicle_number: app.vehicleNumber || localProfile?.vehicle_number || '',
              seating_capacity: app.seatingCapacity || localProfile?.seating_capacity || 4,
              fuel_type: app.fuelType || localProfile?.fuel_type || 'Petrol',
              operating_city: app.operatingCity || localProfile?.operating_city || 'Islamabad',
              service_eligibility: (app.serviceEligibility?.length
                ? app.serviceEligibility
                : localProfile?.service_eligibility || ['pick_and_drop']) as any,
              verification_status:
                localProfile?.verification_status === 'approved' &&
                ['incomplete', 'documents_pending', 'under_review'].includes(app.verificationStatus)
                  ? 'approved'
                  : app.verificationStatus || localProfile?.verification_status || 'incomplete',
              instant_booking_enabled:
                typeof app.instantEnabled === 'boolean'
                  ? app.instantEnabled
                    ? 1
                    : 0
                  : localProfile?.instant_booking_enabled ?? 1,
              admin_notes: app.adminNotes ?? localProfile?.admin_notes ?? '',
            };
            writeStoredPartnerProfile(storageUid || localProfile.user_id, localProfile);
            if (localUser && (app.fullName || app.phone)) {
              const mergedUser: User = {
                ...localUser,
                ...(firebaseUser?.uid ? { firebase_uid: firebaseUser.uid } : {}),
                full_name: app.fullName || localUser.full_name,
                phone: app.phone || localUser.phone,
                city: app.operatingCity || localUser.city,
              };
              setUser(mergedUser);
              setStoredRoleUser('partner', mergedUser, storageUid);
            }
          }
          if (cloud?.documents?.length) {
            const cloudDocs: PartnerDocument[] = cloud.documents.map((d) => ({
              id: `FB-${d.docType}`,
              partner_id: d.uid,
              doc_type: d.docType,
              file_name: d.fileName,
              file_data_url: d.fileDataUrl,
              status: d.status,
              expiry_date: d.expiryDate || '',
              review_notes: d.reviewNotes || '',
              is_public: d.isPublic ? 1 : 0,
              uploaded_at: new Date().toISOString(),
            }));
            const merged = [...cloudDocs];
            for (const ld of storedDocs) {
              if (!merged.some((cd) => cd.doc_type === ld.doc_type)) {
                merged.push(ld);
              }
            }
            storedDocs = merged;
            writeStoredPartnerDocs(storageUid || localProfile?.user_id, merged);
          }
        } catch {
          // Firestore offline or unverified email — rely on per-UID localStorage
        }

        if (localProfile) setProfile(localProfile);
        if (storedDocs.length > 0) setDocuments(storedDocs);
        setApproved(Boolean(localProfile && localProfile.verification_status === 'approved'));

        // Populate from global Firestore cloud listeners (honoring Admin Broadcast All Rides switch)
        const broadcastAllOffline = uiControls?.broadcastAllRidesToAllDrivers !== false;
        setRequests(
          availableRidesRef.current
            .map(mapAvailableRideToBooking)
            .filter(
              (b) =>
                ['searching', 'negotiating'].includes(b.status) &&
                !b.partner_id &&
                !isRidePurged(b) &&
                (broadcastAllOffline ||
                  isRideEligibleForPartner({
                    bookingMode: b.booking_mode,
                    serviceType: b.service_type,
                    rideCategoryId: b.vehicle_category_id,
                    rideCategoryName: b.vehicle_category_name,
                    partnerCategoryId: localProfile?.vehicle_category_id,
                    partnerVehicleName: localProfile?.vehicle_name,
                    allowUncategorizedForOpenPickAndDrop: true,
                    partnerAcceptLowerCategories: localProfile?.accept_lower_categories !== 0,
                  }))
            )
        );
        requestsHydratedRef.current = true;
        setTrips(myPartnerTripsRef.current.map(mapAvailableRideToBooking).filter((tItem) => !isRidePurged(tItem)));
        setEarnings((prev) => ({
          ...prev,
          availableBalancePkr:
            myWalletCloud && myWalletCloud.role === 'partner'
              ? Number(myWalletCloud.balancePkr || 0)
              : prev.availableBalancePkr,
          minRequiredWalletPkr: 0,
          instantCommissionPct: config?.instantCommissionPct ?? prev.instantCommissionPct,
          transactions: mergeWalletTransactions(prev.transactions, myTopupRequestsCloud, 'partner'),
        }));
        return;
      }
      if (isSessionRejectedError(err)) {
        if (firebaseUser) {
          try {
            const freshIdToken = await firebaseUser.getIdToken(true);
            const refreshed = await apiRequest<{ token: string; user: User; partnerProfile?: PartnerProfile }>(
              '/api/auth/google/firebase',
              {
                method: 'POST',
                body: { idToken: freshIdToken, role: 'partner', city: userRef.current?.city || 'Islamabad' },
              }
            );
            if (refreshed?.token && refreshed?.user) {
              const uid = firebaseUser.uid;
              const enriched: User = { ...refreshed.user, firebase_uid: uid };
              setRoleToken('partner', refreshed.token, uid);
              setStoredRoleUser('partner', enriched, uid);
              if (refreshed.partnerProfile) writeStoredPartnerProfile(uid, refreshed.partnerProfile);
              setToken(refreshed.token);
              setUser(enriched);
              return;
            }
          } catch {
            // Fall back to local Firebase session instead of wiping auth
          }
          try {
            const fbIdToken = await firebaseUser.getIdToken();
            const fbTk = `pr_fb_${fbIdToken.slice(0, 32)}`;
            setRoleToken('partner', fbTk, firebaseUser.uid);
            setToken(fbTk);
            return;
          } catch {
            // fall through
          }
        }
        const staleUid = resolveStorageUid(firebaseUser?.uid || userRef.current?.firebase_uid, userRef.current?.id);
        setRoleToken('partner', null, staleUid);
        setStoredRoleUser('partner', null, staleUid);
        setToken(null);
        setUser(null);
        setProfile(null);
        setDocuments([]);
        setRequests([]);
        setTrips([]);
        setApproved(false);
      }
    }
  }, [
    token,
    firebaseUser,
    myWalletCloud,
    myTopupRequestsCloud,
    loadDemand,
    fetchMyPartnerApplication,
    config?.minPartnerWalletPkr,
    config?.instantCommissionPct,
    uiControls?.broadcastAllRidesToAllDrivers,
  ]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const handleUnlockAudio = () => {
      unlockRideBellAudio();
    };
    window.addEventListener('pointerdown', handleUnlockAudio, { once: true });
    window.addEventListener('keydown', handleUnlockAudio, { once: true });
    window.addEventListener('touchstart', handleUnlockAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlockAudio);
      window.removeEventListener('keydown', handleUnlockAudio);
      window.removeEventListener('touchstart', handleUnlockAudio);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadDemand();
    }, 35000);
    return () => clearInterval(timer);
  }, [token, loadDemand]);

  // Periodically prune expired 2-min instant & 60h schedule bookings from partner view
  useEffect(() => {
    if (!token) return;
    const pruneTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      setRequests((prev) => prev.filter((r) => !isRidePurged(r, now)));
      setTrips((prev) => prev.filter((tItem) => !isRidePurged(tItem, now)));
      setIncomingRideNotice((prev) => (prev && isRidePurged(prev, now) ? null : prev));
    }, 15000);
    return () => clearInterval(pruneTimer);
  }, [token]);

  // Trigger audible Ride Bell + browser notification when new passenger requests arrive (never on stale historical loads)
  useEffect(() => {
    if (!token) {
      seenRequestIdsRef.current = null;
      requestsHydratedRef.current = false;
      return;
    }
    if (!requestsHydratedRef.current && !ridesSyncReady) {
      return;
    }
    if (seenRequestIdsRef.current === null) {
      let persistedSeen: string[] = [];
      try {
        const raw = sessionStorage.getItem('pr_partner_seen_ride_alerts');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) persistedSeen = parsed.map(String);
      } catch {}
      const nowMs = Date.now();
      // Treat rides older than 2 min (instant) or 25s (scheduled) as historical on startup so active instant rides still ring even across phone clock skew
      const historicalIds = requests
        .filter((r) => {
          const createdMs = parseBookingCreatedMs(r.created_at);
          const freshWindowMs = r.booking_mode === 'go_now' ? 120000 : 25000;
          return !Number.isFinite(createdMs) || nowMs - createdMs > freshWindowMs;
        })
        .map((r) => r.id);
      seenRequestIdsRef.current = new Set([...persistedSeen, ...historicalIds]);
      const freshOnHydration = requests.some((r) => !seenRequestIdsRef.current!.has(r.id));
      if (!freshOnHydration) {
        return;
      }
    }
    const broadcastAllNew = uiControls?.broadcastAllRidesToAllDrivers !== false;
    const newlyArrived = requests.filter(
      (r) =>
        !seenRequestIdsRef.current!.has(r.id) &&
        !isRidePurged(r) &&
        (broadcastAllNew ||
          isRideEligibleForPartner({
            bookingMode: r.booking_mode,
            serviceType: r.service_type,
            rideCategoryId: r.vehicle_category_id,
            rideCategoryName: r.vehicle_category_name,
            partnerCategoryId: profileRef.current?.vehicle_category_id,
            partnerVehicleName: profileRef.current?.vehicle_name,
            allowUncategorizedForOpenPickAndDrop: true,
            partnerAcceptLowerCategories: profileRef.current?.accept_lower_categories !== 0,
          }))
    );
    if (newlyArrived.length > 0) {
      const isDriverOnline = profileRef.current?.is_online === 1;
      const instantAllowed = profileRef.current?.instant_booking_enabled !== 0;
      const nowTripCheckMs = Date.now();
      const hasActiveRoadTripNow = (tripsRef.current || []).some((tItem) => {
        const st = String(tItem.status || '').toLowerCase();
        if (tItem.booking_mode === 'go_now') {
          if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
          const refMs = parseBookingCreatedMs(tItem.created_at);
          const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
          if (Number.isFinite(refMs) && nowTripCheckMs - refMs > maxAgeMs) return false;
          return true;
        }
        // Scheduled/Monthly rides only block instant calls while driver is actively driving them on the road
        return ['on_the_way', 'arrived', 'started'].includes(st);
      });

      // Mark scheduled rides as seen immediately; only mark Go Now rides as seen when driver is actually Online so coming online rings live Go Now rides!
      newlyArrived.forEach((r) => {
        if (r.booking_mode !== 'go_now' || (isDriverOnline && instantAllowed && !hasActiveRoadTripNow)) {
          seenRequestIdsRef.current!.add(r.id);
        }
      });
      try {
        sessionStorage.setItem(
          'pr_partner_seen_ride_alerts',
          JSON.stringify(Array.from(seenRequestIdsRef.current).slice(-120))
        );
      } catch {}

      if (hasActiveRoadTripNow) {
        return;
      }
      const latest = newlyArrived.find((r) => r.booking_mode === 'go_now') || newlyArrived[0];
      const isInstant = latest.booking_mode === 'go_now';
      const isPnD = isMonthlyPickAndDropRide(latest.booking_mode, latest.service_type);

      if (isDriverOnline && isInstant && instantAllowed) {
        const alreadyRingingThis = incomingRideNoticeRef.current?.id === latest.id;
        if (!alreadyRingingThis) {
          if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
            incomingNoticeSetAtRef.current = Date.now();
            setIncomingRideNotice(latest);
          }
          sendRideBrowserNotification(
            `🔔 نئی رائیڈ · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`,
            `${latest.pickup_address} → ${latest.dropoff_address}`,
            'new_ride_requests',
            { bookingId: latest.id, url: `/?portal=partner&rideId=${encodeURIComponent(latest.id)}` }
          );
        }
      } else {
        // Schedule / Pick & Drop / Offline ride notifications chime strictly 3 times then stop
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playNotificationBell(bellSoundRef.current, 3);
        }
        sendRideBrowserNotification(
          isPnD
            ? `📅 نئی پک اینڈ ڈراپ رائیڈ · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`
            : `🚗 نئی رائیڈ دستیاب ہے · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`,
          `${latest.pickup_address} → ${latest.dropoff_address} — قبول کرنے کے لیے رائیڈز کھولیں`,
          'new_ride_requests',
          { bookingId: latest.id, url: `/?portal=partner&tab=trips&section=requests&rideId=${encodeURIComponent(latest.id)}` }
        );
      }
    }
  }, [requests, token, ridesSyncReady, uiControls?.broadcastAllRidesToAllDrivers]);

  useEffect(() => {
    const uid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
    if (!uid) return;
    try {
      const raw = localStorage.getItem(`pr_partner_seen_approved_reqs_${uid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) setSeenApprovedRequestedIds(parsed.map(String));
    } catch {
      // ignore
    }
  }, [firebaseUser?.uid, user?.firebase_uid, user?.id]);

  const markApprovedRequestedSeen = useCallback(
    (bookingId?: string) => {
      const uid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
      const approvedIds = requestedRides
        .filter((r) => r.application_status === 'approved')
        .map((r) => r.id);
      const idsToAdd = bookingId ? [bookingId] : approvedIds;
      if (idsToAdd.length === 0) return;
      setSeenApprovedRequestedIds((prev) => {
        const next = Array.from(new Set([...prev, ...idsToAdd])).slice(-150);
        try {
          if (uid) localStorage.setItem(`pr_partner_seen_approved_reqs_${uid}`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [firebaseUser?.uid, user?.firebase_uid, user?.id, requestedRides]
  );

  // Fire bell + browser notification + toast when a driver's Monthly request gets ACCEPTED
  useEffect(() => {
    if (!token || requestedRides.length === 0) return;
    const newlyApproved = requestedRides.filter(
      (r) =>
        r.application_status === 'approved' &&
        !seenApprovedRequestedIds.includes(r.id) &&
        !ringedApprovedRequestedRef.current.has(r.id)
    );
    if (newlyApproved.length === 0) return;
    newlyApproved.forEach((r) => ringedApprovedRequestedRef.current.add(r.id));
    const latest = newlyApproved[0];
    if (bellSoundRef.current !== 'muted') {
      playNotificationBell(bellSoundRef.current, 3);
    }
    sendRideBrowserNotification(
      `ACCEPTED · ${tr(lang, 'Your Ride Request Was Approved!', 'آپ کی رائیڈ منظور ہو گئی!')}`,
      `${latest.pickup_address} → ${latest.dropoff_address} · Rs. ${Number(latest.agreed_fare_pkr || latest.proposed_fare_pkr || 0).toLocaleString()}`,
      'new_ride_requests',
      { bookingId: latest.id, url: '/?portal=partner' }
    );
    toast.success(
      tr(
        lang,
        `ACCEPTED! Your ride ${latest.id} is approved. Open Requested Rides to sign agreement.`,
        `آپ کی رائیڈ ${latest.id} منظور (ACCEPTED) ہو گئی! معاہدہ سائن کرنے کے لیے ریکویسٹڈ رائیڈز کھولیں۔`
      )
    );
  }, [requestedRides, seenApprovedRequestedIds, token, lang, toast]);

  // Fire bell + toast + jump to active trip view as soon as a passenger accepts this driver's instant offer
  const announcedConfirmedInstantIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!token) {
      announcedConfirmedInstantIdsRef.current = null;
      return;
    }
    const activeGoNow = trips.filter(
      (tItem) =>
        tItem.booking_mode === 'go_now' &&
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
    );
    if (announcedConfirmedInstantIdsRef.current === null) {
      // Seed initially loaded active trips without ringing on page reload
      if (trips.length > 0 || ridesSyncReady) {
        announcedConfirmedInstantIdsRef.current = new Set(activeGoNow.map((tItem) => tItem.id));
      }
      return;
    }
    const newlyConfirmed = activeGoNow.filter(
      (tItem) => tItem.status === 'confirmed' && !announcedConfirmedInstantIdsRef.current!.has(tItem.id)
    );
    if (newlyConfirmed.length === 0) return;
    newlyConfirmed.forEach((tItem) => announcedConfirmedInstantIdsRef.current!.add(tItem.id));
    const latest = newlyConfirmed[0];
    if (bellSoundRef.current !== 'muted') {
      playNotificationBell(bellSoundRef.current, 3);
    }
    sendRideBrowserNotification(
      tr(lang, 'Passenger Accepted Your Offer!', 'مسافر نے آپ کی آفر قبول کر لی!'),
      `${latest.pickup_address} → ${latest.dropoff_address} · Rs. ${Number(latest.agreed_fare_pkr || latest.proposed_fare_pkr || 0).toLocaleString()}`,
      'new_ride_requests',
      { bookingId: latest.id, url: '/?portal=partner' }
    );
    toast.success(
      tr(
        lang,
        `Passenger accepted your offer for ${latest.id}! Ride is now Active — heading to pickup.`,
        `مسافر نے رائیڈ ${latest.id} پر آپ کی آفر قبول کر لی! رائیڈ شروع ہو گئی ہے، پِک اپ کے لیے روانہ ہوں۔`
      )
    );
    setTab((prevTab) => (prevTab === 'requests' || prevTab === 'trips' ? prevTab : 'requests'));
  }, [trips, token, ridesSyncReady, lang, toast]);

  // When Driver switches Online, immediately ring any fresh unassigned Go Now ride waiting in the queue
  useEffect(() => {
    if (!token || !profile || profile.is_online !== 1 || profile.instant_booking_enabled === 0) return;
    if (!adminCallAlertRef.current || adminRingMsRef.current <= 0) return;
    if (incomingRideNotice) return;

    const nowMs = Date.now();
    const hasActiveRoadTripNow = (tripsRef.current || []).some((tItem) => {
      const st = String(tItem.status || '').toLowerCase();
      if (tItem.booking_mode === 'go_now') {
        if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
        const refMs = parseBookingCreatedMs(tItem.created_at);
        if (Number.isFinite(refMs) && nowMs - refMs > 6 * 60 * 60 * 1000) return false;
        return true;
      }
      return ['on_the_way', 'arrived', 'started'].includes(st);
    });
    if (hasActiveRoadTripNow) return;

    const broadcastAllNow = uiControls?.broadcastAllRidesToAllDrivers !== false;
    const freshGoNow = requests.find((r) => {
      if (r.booking_mode !== 'go_now' || r.partner_id) return false;
      if (isRidePurged(r, nowMs)) return false;
      if (seenRequestIdsRef.current?.has(r.id)) return false;
      const createdMs = parseBookingCreatedMs(r.created_at);
      if (Number.isFinite(createdMs) && nowMs - createdMs > 120000) return false;
      return (
        broadcastAllNow ||
        isRideEligibleForPartner({
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          rideCategoryId: r.vehicle_category_id,
          rideCategoryName: r.vehicle_category_name,
          partnerCategoryId: profile.vehicle_category_id,
          partnerVehicleName: profile.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: profile.accept_lower_categories !== 0,
        })
      );
    });

    if (freshGoNow) {
      if (seenRequestIdsRef.current) {
        seenRequestIdsRef.current.add(freshGoNow.id);
        try {
          sessionStorage.setItem(
            'pr_partner_seen_ride_alerts',
            JSON.stringify(Array.from(seenRequestIdsRef.current).slice(-120))
          );
        } catch {}
      }
      incomingNoticeSetAtRef.current = Date.now();
      setIncomingRideNotice(freshGoNow);
    }
  }, [
    token,
    profile?.is_online,
    profile?.instant_booking_enabled,
    profile?.vehicle_category_id,
    profile?.vehicle_name,
    profile?.accept_lower_categories,
    requests,
    incomingRideNotice,
    uiControls?.broadcastAllRidesToAllDrivers,
  ]);

  const wsRef = useRoleWebSocket('partner', token, (event, data) => {
    const nowWsMs = Date.now();
    const hasActiveTripNow = (tripsRef.current || []).some((tItem) => {
      const st = String(tItem.status || '').toLowerCase();
      if (tItem.booking_mode === 'go_now') {
        if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
        const refMs = parseBookingCreatedMs(tItem.created_at);
        if (Number.isFinite(refMs) && nowWsMs - refMs > 6 * 60 * 60 * 1000) return false;
        return true;
      }
      return ['on_the_way', 'arrived', 'started'].includes(st);
    });
    const canRingInstant =
      !hasActiveTripNow &&
      profileRef.current?.is_online === 1 &&
      profileRef.current?.instant_booking_enabled !== 0;
    const isPickAndDropWs = isMonthlyPickAndDropRide(
      data?.booking_mode ?? data?.bookingMode,
      data?.service_type ?? data?.serviceType
    );
    const broadcastAllWs = uiControls?.broadcastAllRidesToAllDrivers !== false;
    const matchesWsCategory =
      broadcastAllWs || (!data?.vehicle_category_id && !data?.vehicle_category_name && !isPickAndDropWs)
        ? true
        : isRideEligibleForPartner({
            bookingMode: data?.booking_mode ?? data?.bookingMode,
            serviceType: data?.service_type ?? data?.serviceType,
            rideCategoryId: data?.vehicle_category_id,
            rideCategoryName: data?.vehicle_category_name,
            partnerCategoryId: profileRef.current?.vehicle_category_id,
            partnerVehicleName: profileRef.current?.vehicle_name,
            allowUncategorizedForOpenPickAndDrop: true,
            partnerAcceptLowerCategories: profileRef.current?.accept_lower_categories !== 0,
          });

    if (event === 'config:updated') {
      window.dispatchEvent(new Event('pr:refresh-config'));
    } else if (event === 'call:offer' && data?.bookingId && data?.sdp) {
      playRideBell(bellSoundRef.current, 20000);
      window.dispatchEvent(new CustomEvent('pr:incoming-ride-call', { detail: data }));
    } else if (event === 'booking:in_app_call_ring' && data?.bookingId) {
      try {
        sessionStorage.setItem('pr_pending_incoming_call_booking_id', String(data.bookingId));
      } catch {
        // ignore
      }
      playRideBell(bellSoundRef.current === 'muted' ? 'classic_bell' : bellSoundRef.current, 20000);
      sendRideBrowserNotification(
        `📞 ${data.fromName || tr(lang, 'Passenger', 'مسافر')} · ${tr(lang, 'Incoming App Call', 'ان ایپ کال')}`,
        tr(lang, 'Tap to open and answer the call now.', 'کال اٹھانے کے لیے ابھی ٹیپ کریں۔'),
        'incoming_calls',
        { bookingId: String(data.bookingId), url: `/?portal=partner&incomingCall=${encodeURIComponent(String(data.bookingId))}` }
      );
      setTab('trips');
      window.dispatchEvent(new CustomEvent('pr:incoming-ride-call-wake', { detail: data }));
    } else if (event === 'booking:chained' && data?.booking) {
      setChainedRide(data.booking as Booking);
      playNotificationBell(bellSoundRef.current === 'muted' ? 'muted' : bellSoundRef.current, 3);
      sendRideBrowserNotification(
        tr(lang, 'Next Predictive Ride Queued!', 'اگلی متوقع رائیڈ لائن میں لگ گئی!'),
        `${data.booking.pickup_address} → ${data.booking.dropoff_address}`
      );
    } else if (event === 'booking:chain_promoted' && data?.booking) {
      setChainedRide(null);
      playNotificationBell(bellSoundRef.current === 'muted' ? 'muted' : bellSoundRef.current, 3);
      sendRideBrowserNotification(
        tr(lang, 'Next Chained Ride Auto-Activated!', 'اگلی چینڈ رائیڈ خودکار فعال ہو گئی!'),
        `${data.booking.pickup_address} → ${data.booking.dropoff_address}`
      );
    } else if (event === 'booking:priority') {
      // Acknowledge delivery IMMEDIATELY (within milliseconds) so the dispatch queue confirms receipt & stops failover timer
      if (data?.id) {
        const ackPayload = {
          dispatchId: String(data?.dispatchId || ''),
          bookingId: String(data.id),
        };
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ event: 'dispatch:ack', data: ackPayload }));
          } catch {
            void apiRequest('/api/partner/dispatch/ack', {
              method: 'POST',
              role: 'partner',
              body: ackPayload,
            }).catch(() => {});
          }
        } else {
          void apiRequest('/api/partner/dispatch/ack', {
            method: 'POST',
            role: 'partner',
            body: ackPayload,
          }).catch(() => {});
        }
      }
      if (canRingInstant && matchesWsCategory) {
        if (data?.id && data?.pickup_address && !isRidePurged(data as Booking)) {
          setRequests((prev) => {
            if (prev.some((r) => r.id === data.id)) return prev;
            return [data as Booking, ...prev];
          });
          if (seenRequestIdsRef.current) seenRequestIdsRef.current.add(String(data.id));
        }
        if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
          if (data?.id && data?.pickup_address && (data?.booking_mode ?? 'go_now') === 'go_now') {
            incomingNoticeSetAtRef.current = Date.now();
            setIncomingRideNotice(data as Booking);
          } else if (bellSoundRef.current !== 'muted') {
            playRideBell('urgent_dispatch', adminRingMsRef.current);
          }
        }
        sendRideBrowserNotification(
          tr(lang, 'PRIORITY INSTANT RIDE NEARBY', 'قریبی فوری رائیڈ ترجیحی الرٹ'),
          tr(lang, 'You are the nearest eligible Pro Partner! Tap to review & send your offer.', 'آپ سب سے قریبی ڈرائیور ہیں! تفصیل دیکھ کر آفر بھیجنے کے لیے کھولیں۔'),
          'new_ride_requests',
          { bookingId: data?.id }
        );
      }
    } else if (event === 'booking:created') {
      if (data?.id && data?.pickup_address && matchesWsCategory && !isRidePurged(data as Booking)) {
        setRequests((prev) => {
          if (prev.some((r) => r.id === data.id)) return prev;
          return [data as Booking, ...prev];
        });
      }
      if (canRingInstant && matchesWsCategory && (data?.booking_mode ?? data?.bookingMode) === 'go_now') {
        if (data?.id && seenRequestIdsRef.current) seenRequestIdsRef.current.add(String(data.id));
        if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
          if (data?.id && data?.pickup_address) {
            incomingNoticeSetAtRef.current = Date.now();
            setIncomingRideNotice(data as Booking);
          } else if (bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, adminRingMsRef.current);
          }
        }
        sendRideBrowserNotification(
          tr(lang, 'New Passenger Request', 'نئی مسافر رائیڈ درخواست'),
          tr(lang, 'Open PRO RIDER Driver Home to view ride details.', 'تفصیل دیکھنے کے لیے پرو رائیڈر ڈرائیور ہوم کھولیں۔'),
          'new_ride_requests',
          { bookingId: data?.id }
        );
      } else if (!hasActiveTripNow && matchesWsCategory) {
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playNotificationBell(bellSoundRef.current, 3);
        }
        sendRideBrowserNotification(
          isPickAndDropWs
            ? tr(lang, 'New Pick & Drop Ride Available', 'نئی پک اینڈ ڈراپ رائیڈ دستیاب ہے')
            : tr(lang, 'New Ride Available', 'نئی رائیڈ دستیاب ہے'),
          tr(lang, 'Open PRO RIDER Driver Home to view and accept available rides.', 'دستیاب رائیڈ قبول کرنے کے لیے پرو رائیڈر ڈرائیور ہوم کھولیں۔'),
          'new_ride_requests',
          { bookingId: data?.id }
        );
      }
    } else if (
      event === 'booking:cancelled' ||
      (event === 'booking:updated' &&
        (String(data?.status || '').toLowerCase() === 'cancelled' ||
          data?.deleted === true ||
          ((data?.bookingId || data?.id) &&
            (data?.taken || ['confirmed', 'on_the_way', 'arrived', 'started', 'completed'].includes(data?.status)) &&
            data?.partnerId !== userRef.current?.id)))
    ) {
      const targetId = String(data?.bookingId || data?.id || '').trim();
      const statusLower = String(data?.status || '').toLowerCase();
      if (targetId) {
        if (event === 'booking:cancelled' || statusLower === 'cancelled' || data?.deleted === true) {
          markCancelledTombstone(targetId);
          window.dispatchEvent(
            new CustomEvent('pr:partner-ride-cancelled', {
              detail: { bookingId: targetId, status: 'cancelled' },
            })
          );
        }
        setRequests((prev) => prev.filter((r) => r.id !== targetId));
        setIncomingRideNotice((prev) => {
          if (prev && prev.id === targetId) {
            stopRideBell();
            return null;
          }
          return prev;
        });
        if (statusLower === 'cancelled' || data?.deleted === true) {
          setTrips((prev) =>
            prev.map((tItem) =>
              tItem.id === targetId ? { ...tItem, status: 'cancelled' } : tItem
            )
          );
        }
      }
    } else if (event === 'booking:monthly_approved' || event === 'booking:monthly_unlocked') {
      if (bellSoundRef.current !== 'muted') {
        playNotificationBell(bellSoundRef.current, 3);
      }
      if (event === 'booking:monthly_approved') {
        toast.success(
          tr(
            lang,
            `ACCEPTED! Ride ${data?.bookingId || ''} was approved for you. Check Requested Rides!`,
            `مبارک! آپ کی رائیڈ ${data?.bookingId || ''} منظور (ACCEPTED) ہو گئی ہے۔ ریکویسٹڈ رائیڈز چیک کریں!`
          )
        );
        sendRideBrowserNotification(
          `ACCEPTED · ${tr(lang, 'Ride Request Approved!', 'آپ کی رائیڈ لگ گئی!')}`,
          tr(lang, 'Open My Rides -> Requested Rides to sign digital agreement & unlock contact.', 'رابطہ کھولنے کے لیے مائی رائیڈز -> ریکویسٹڈ رائیڈز کھولیں۔'),
          'new_ride_requests',
          { bookingId: String(data?.bookingId || '') }
        );
      } else {
        toast.success(
          tr(
            lang,
            `Contacts Unlocked! You can now call or WhatsApp passenger on ${data?.bookingId || ''}.`,
            `نمبر کُھل گیا! اب آپ رائیڈ ${data?.bookingId || ''} کے مسافر کو کال یا واٹس ایپ کر سکتے ہیں۔`
          )
        );
        sendRideBrowserNotification(
          tr(lang, 'Passenger Contact Unlocked!', 'مسافر کا نمبر کُھل گیا!'),
          tr(lang, 'Both parties signed & escrow is locked. Open Requested Rides to call/WhatsApp.', 'معاہدہ مکمل اور کمیشن محفوظ ہو گیا۔ کال/واٹس ایپ کے لیے ریکویسٹڈ رائیڈز کھولیں۔'),
          'new_ride_requests',
          { bookingId: String(data?.bookingId || '') }
        );
      }
      loadAll();
    } else if (event === 'route:seat_updated' || event === 'route:seat_booked') {
      window.dispatchEvent(new CustomEvent('pr:route-seat-updated', { detail: data }));
      loadAll();
    }
    if (
      [
        'booking:priority',
        'booking:created',
        'booking:cancelled',
        'booking:offer',
        'booking:updated',
        'booking:monthly_approved',
        'booking:monthly_unlocked',
        'booking:chained',
        'booking:chain_promoted',
        'partner:verification_updated',
        'notification:new',
      ].includes(event)
    ) {
      loadAll();
    }
  });

  // Auto-sync missed rides & presence immediately when WebSocket reconnects + fallback 6s poll when WS is not open
  useEffect(() => {
    if (!token) return;
    const onWsStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<{ role?: string; status?: string; reconnected?: boolean }>).detail;
      if (detail?.role === 'partner' && detail?.status === 'connected' && detail?.reconnected) {
        void loadAll();
      }
    };
    window.addEventListener('pr:ws-status', onWsStatus);

    const fallbackPoll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (profileRef.current?.is_online !== 1) return;
      if (isLocalOnlySessionToken(token)) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
      void loadAll();
    }, 6_000);

    return () => {
      window.removeEventListener('pr:ws-status', onWsStatus);
      window.clearInterval(fallbackPoll);
    };
  }, [token, loadAll]);

  const pushPartnerGpsUpdate = useCallback(
    (lat: number, lng: number, forceCloud = false) => {
      const payload = { lat, lng };
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ event: 'partner:location', data: payload }));
      } else {
        apiRequest('/api/partner/location', { method: 'POST', role: 'partner', body: payload }).catch(() => {});
      }
      const now = Date.now();
      if (forceCloud || now - lastCloudLocPushRef.current >= 4000) {
        lastCloudLocPushRef.current = now;
        const prof = profileRef.current;
        const usr = userRef.current;
        const nowPresMs = Date.now();
        const hasActiveTrip = (tripsRef.current || []).some((tItem) => {
          const st = String(tItem.status || '').toLowerCase();
          if (tItem.booking_mode === 'go_now') {
            if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
            const refMs = parseBookingCreatedMs(tItem.created_at);
            const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
            if (Number.isFinite(refMs) && nowPresMs - refMs > maxAgeMs) return false;
            return true;
          }
          return ['on_the_way', 'arrived', 'started'].includes(st);
        });
        void syncWebPushDeviceState({
          role: 'partner',
          userId: usr?.id || prof?.user_id || firebaseUser?.uid || null,
          isOnline: Boolean(prof?.is_online === 1 || hasActiveTrip),
          isLoggedIn: true,
          lat,
          lng,
        });
        void updateOnlinePartnerLocationInFirestore({
          displayName: usr?.full_name || firebaseUser?.displayName || 'Pro Partner',
          vehicleName: prof?.vehicle_name || '',
          vehicleCategoryId: prof?.vehicle_category_id || '',
          city: prof?.operating_city || usr?.city || 'Islamabad',
          lat,
          lng,
          isOnline: Boolean(prof?.is_online === 1 || hasActiveTrip),
          instantEnabled: prof?.instant_booking_enabled !== 0,
          isBusy: hasActiveTrip,
        });
      }
    },
    [wsRef, updateOnlinePartnerLocationInFirestore, firebaseUser?.displayName, firebaseUser?.uid]
  );

  // Auto-resume GPS sharing on mount/reload if already online or on active trip & permission was already granted
  useEffect(() => {
    const hasActiveTrip = trips.some((tItem) =>
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
    );
    if (!token || gpsSharing || (!profile?.is_online && !hasActiveTrip)) return;
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') {
          setGpsSharing(true);
        }
      })
      .catch(() => {});
  }, [token, gpsSharing, profile?.is_online, trips]);

  // Always publish & heartbeat live online presence to Firestore online_partners whenever driver is Online
  useEffect(() => {
    if (!token || !authReady || !firebaseUser) return;
    const isOnlineNow = Boolean(profile?.is_online === 1);
    if (!isOnlineNow) return;

    const resolveCityFallback = (cityName?: string | null): [number, number] => {
      const c = String(cityName || '').toLowerCase();
      if (c.includes('lahore')) return [31.5204, 74.3587];
      if (c.includes('karachi')) return [24.8607, 67.0011];
      if (c.includes('rawalpindi') || c.includes('pindi')) return [33.5651, 73.0169];
      if (c.includes('peshawar')) return [34.0151, 71.5249];
      if (c.includes('faisalabad')) return [31.4504, 73.135];
      if (c.includes('multan')) return [30.1575, 71.5249];
      return [33.6844, 73.0479];
    };

    const publishPresence = () => {
      const prof = profileRef.current;
      const usr = userRef.current;
      if (!prof || prof.is_online !== 1) return;
      const nowHeartbeatMs = Date.now();
      const hasActiveTrip = (tripsRef.current || []).some((tItem) => {
        const st = String(tItem.status || '').toLowerCase();
        if (tItem.booking_mode === 'go_now') {
          if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
          const refMs = parseBookingCreatedMs(tItem.created_at);
          const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
          if (Number.isFinite(refMs) && nowHeartbeatMs - refMs > maxAgeMs) return false;
          return true;
        }
        return ['on_the_way', 'arrived', 'started'].includes(st);
      });
      const [cityLat, cityLng] = resolveCityFallback(prof.operating_city || usr?.city);
      const lat =
        Number.isFinite(Number(prof.current_lat)) && Math.abs(Number(prof.current_lat)) > 0.01
          ? Number(prof.current_lat)
          : cityLat;
      const lng =
        Number.isFinite(Number(prof.current_lng)) && Math.abs(Number(prof.current_lng)) > 0.01
          ? Number(prof.current_lng)
          : cityLng;
      void updateOnlinePartnerLocationInFirestore({
        displayName: usr?.full_name || firebaseUser.displayName || 'Pro Partner',
        vehicleName: prof.vehicle_name || '',
        vehicleCategoryId: prof.vehicle_category_id || '',
        city: prof.operating_city || usr?.city || 'Islamabad',
        lat,
        lng,
        isOnline: true,
        instantEnabled: prof.instant_booking_enabled !== 0,
        isBusy: hasActiveTrip,
      });
    };

    publishPresence();
    const heartbeat = window.setInterval(publishPresence, 45_000);
    return () => window.clearInterval(heartbeat);
  }, [
    token,
    authReady,
    firebaseUser?.uid,
    firebaseUser?.displayName,
    profile?.is_online,
    updateOnlinePartnerLocationInFirestore,
  ]);

  // Clean up GPS watcher
  useEffect(() => {
    if (!gpsSharing) {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }
    if (!navigator.geolocation) {
      setGpsSharing(false);
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        pushPartnerGpsUpdate(pos.coords.latitude, pos.coords.longitude);
      },
      () => setGpsSharing(false),
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 12000 }
    );
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [gpsSharing, pushPartnerGpsUpdate]);

  const strictDriverVerificationOn =
    (uiControls?.strictDriverVerificationEnabled ?? config?.uiControls?.strictDriverVerificationEnabled) !== false;
  const characterCertificateRequired =
    (uiControls?.characterCertificateRequired ?? config?.uiControls?.characterCertificateRequired) === true;

  // Guard: If Admin Strict Verification is ON and a stale local session still holds is_online=1 while unapproved, reset to offline cleanly
  useEffect(() => {
    if (!strictDriverVerificationOn || !profile) return;
    const isProfileApproved = approved || String(profile.verification_status || '').toLowerCase() === 'approved';
    if (!isProfileApproved && profile.is_online === 1) {
      const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile.user_id);
      const resetProf: PartnerProfile = { ...profile, is_online: 0 };
      profileRef.current = resetProf;
      setProfile(resetProf);
      setGpsSharing(false);
      writeStoredPartnerProfile(storageUid, resetProf);
      void clearOnlinePartnerInFirestore();
    }
  }, [strictDriverVerificationOn, approved, profile?.verification_status, profile?.is_online, firebaseUser?.uid, user?.firebase_uid, user?.id, profile?.user_id]);

  const handleToggleOnline = async (desiredOnline?: boolean) => {
    if (!profile) return;
    const nextOnline = typeof desiredOnline === 'boolean' ? desiredOnline : !profile.is_online;
    if (nextOnline === Boolean(profile.is_online)) return;
    setAvailabilityError(null);

    if (nextOnline) {
      const statusLower = String(profile.verification_status || 'incomplete').toLowerCase();
      const isProfileApproved = approved || statusLower === 'approved';
      const hasDocType = (docType: PartnerDocument['doc_type']) =>
        Array.isArray(documents) &&
        documents.some((d) => d?.doc_type === docType && d?.status !== 'rejected' && Boolean(d?.file_data_url || d?.file_name));

      const hasAllRequiredDocs =
        hasDocType('profile_photo') &&
        hasDocType('cnic_front') &&
        hasDocType('cnic_back') &&
        hasDocType('driving_licence') &&
        hasDocType('driving_licence_back') &&
        hasDocType('vehicle_registration') &&
        hasDocType('vehicle_photo') &&
        (!characterCertificateRequired || hasDocType('character_certificate')) &&
        Boolean(profile.vehicle_name?.trim() && profile.vehicle_number?.trim());

      if (statusLower === 'rejected' || statusLower === 'suspended') {
        const msg = tr(
          lang,
          'Your driver account needs Admin review before going Online. Opening Verification Docs.',
          'آن لائن ہونے سے پہلے آپ کے اکاؤنٹ کی ایڈمن تصدیق درکار ہے۔ دستاویزات کی اسکرین کھولی جا رہی ہے۔'
        );
        setAvailabilityError(msg);
        toast.warning(msg);
        setTab('documents');
        return;
      }

      if (characterCertificateRequired && !hasDocType('character_certificate')) {
        const msg = tr(
          lang,
          'Police Character Certificate is required by Admin before going Online. Opening Documents.',
          'ایڈمن کی طرف سے پولیس کریکٹر سرٹیفیکیٹ لازمی ہے — آن لائن ہونے کے لیے پہلے کریکٹر سرٹیفیکیٹ اپ لوڈ کریں۔'
        );
        setAvailabilityError(msg);
        toast.warning(msg);
        setTab('documents');
        return;
      }

      if (strictDriverVerificationOn && !isProfileApproved) {
        const msg = hasAllRequiredDocs && statusLower === 'under_review'
          ? tr(
              lang,
              'Your documents are currently under verification. You can go Online once approved.',
              'آپ کی دستاویزات کی تصدیق جاری ہے۔ منظوری کے بعد ہی آپ آن لائن ہو سکیں گے۔'
            )
          : tr(
              lang,
              'Complete live selfie, CNIC (front & back), Licence, Vehicle Book & Vehicle photo verification first to go Online.',
              'آن لائن ہونے کے لیے پہلے اپنا واضح چہرہ (سیلفی)، شناختی کارڈ، لائسنس، گاڑی کی بک اور فوٹو کیمرے سے تصدیق کروائیں۔'
            );
        setAvailabilityError(msg);
        toast.warning(msg);
        setTab('documents');
        return;
      }

      if (!isProfileApproved && !hasAllRequiredDocs) {
        toast.info(
          tr(
            lang,
            'You are now Online! Please complete your Vehicle & Document details from Profile for faster approval.',
            'آپ آن لائن ہو گئے ہیں! مکمل منظوری کے لیے فرصت میں اپنی گاڑی اور دستاویزات مکمل کر لیں۔'
          )
        );
      }
    }

    // Apply optimistic online state BEFORE pushing GPS/Firestore presence so profileRef.current.is_online is immediately accurate
    const updatedProfile = { ...profile, is_online: nextOnline ? 1 : 0 };
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile.user_id);
    profileRef.current = updatedProfile;
    setProfile(updatedProfile);
    writeStoredPartnerProfile(storageUid, updatedProfile);

    // Feature Activation Point: Going Online requires Live Location & Notifications
    if (nextOnline) {
      // Immediately publish online presence to Firestore using last known or city center coords so passenger map sees captain right away
      const fallbackLat = Number.isFinite(Number(profile.current_lat)) && Math.abs(Number(profile.current_lat)) > 0.01
        ? Number(profile.current_lat)
        : 33.6844;
      const fallbackLng = Number.isFinite(Number(profile.current_lng)) && Math.abs(Number(profile.current_lng)) > 0.01
        ? Number(profile.current_lng)
        : 73.0479;
      const pushCloudPresenceNow = () => {
        void updateOnlinePartnerLocationInFirestore({
          displayName: user?.full_name || firebaseUser?.displayName || 'Pro Partner',
          vehicleName: updatedProfile.vehicle_name || '',
          vehicleCategoryId: updatedProfile.vehicle_category_id || '',
          city: updatedProfile.operating_city || user?.city || 'Islamabad',
          lat: fallbackLat,
          lng: fallbackLng,
          isOnline: true,
          instantEnabled: updatedProfile.instant_booking_enabled !== 0,
          isBusy: false,
        });
      };
      if (firebaseUser) {
        pushCloudPresenceNow();
      } else {
        void ensureFirebaseCloudSession(
          'partner',
          updatedProfile.operating_city || user?.city || 'Islamabad',
          lang
        ).then((fbU) => {
          if (fbU) pushCloudPresenceNow();
        });
      }

      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setGpsSharing(true);
            pushPartnerGpsUpdate(pos.coords.latitude, pos.coords.longitude, true);
          },
          (err) => {
            if (err.code === err.PERMISSION_DENIED) {
              setAvailabilityError(
                lang === 'ur'
                  ? 'آن لائن رائیڈز وصول کرنے کے لیے لوکیشن (GPS) کی اجازت درکار ہے۔'
                  : 'Location (GPS) permission is needed to receive nearby passenger rides.'
              );
            }
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      }

      // Feature Activation Point: Background Web Push Notifications (even outside app / screen off)
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const registerPushNow = () => {
          const pushUserId = user?.id || profile.user_id || firebaseUser?.uid;
          if (!pushUserId) return;
          void subscribeBrowserWebPush({
            userId: pushUserId,
            role: 'partner',
            lat: profile.current_lat ?? null,
            lng: profile.current_lng ?? null,
            city: profile.operating_city || user?.city || 'Islamabad',
            vehicleCategoryId: profile.vehicle_category_id || '',
            vehicleName: profile.vehicle_name || '',
            isOnline: true,
            isLoggedIn: true,
          });
        };
        if (Notification.permission === 'granted') {
          setNotifPermState('granted');
          registerPushNow();
        } else if (Notification.permission === 'default') {
          void Notification.requestPermission().then((perm) => {
            setNotifPermState(perm);
            if (perm === 'granted') {
              enableInAppNotifications();
              registerPushNow();
            }
          }).catch(() => {});
        }
      }
    } else {
      setGpsSharing(false);
      void clearOnlinePartnerInFirestore();
      void syncWebPushDeviceState({
        role: 'partner',
        userId: user?.id || profile.user_id || firebaseUser?.uid || null,
        isOnline: false,
        isLoggedIn: true,
      });
    }

    try {
      await apiRequest('/api/partner/availability', {
        method: 'POST',
        role: 'partner',
        body: { isOnline: nextOnline, instantBookingEnabled: profile.instant_booking_enabled !== 0 },
      });
      await loadAll();
    } catch (err: any) {
      if (nextOnline && !isBackendOfflineError(err)) {
        const revertedProfile: PartnerProfile = { ...profile, is_online: 0 };
        profileRef.current = revertedProfile;
        setProfile(revertedProfile);
        setGpsSharing(false);
        writeStoredPartnerProfile(storageUid, revertedProfile);
        void clearOnlinePartnerInFirestore();
        const serverMsg =
          err?.message ||
          tr(
            lang,
            'Please complete verification documents before going Online.',
            'آن لائن ہونے کے لیے پہلے اپنی دستاویزات کی تصدیق مکمل کریں۔'
          );
        setAvailabilityError(serverMsg);
        toast.warning(serverMsg);
        setTab('documents');
      }
    }
  };

  const handleToggleInstantOptIn = async (desiredEnabled?: boolean) => {
    if (!profile) return;
    const currentEnabled = profile.instant_booking_enabled !== 0;
    const nextEnabled = typeof desiredEnabled === 'boolean' ? desiredEnabled : !currentEnabled;
    const updatedProfile: PartnerProfile = { ...profile, instant_booking_enabled: nextEnabled ? 1 : 0 };
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile.user_id);
    setProfile(updatedProfile);
    writeStoredPartnerProfile(storageUid, updatedProfile);
    if (!nextEnabled) {
      setIncomingRideNotice(null);
    }

    try {
      await apiRequest('/api/partner/instant-opt-in', {
        method: 'POST',
        role: 'partner',
        body: { enabled: nextEnabled },
      });
    } catch {
      // Offline / static fallback already updated optimistically
    }

    if (user) {
      void syncPartnerApplication({
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        referencePhone: profile.reference_phone,
        cnicNumber: profile.cnic_number,
        cnicExpiry: profile.cnic_expiry,
        licenceNumber: profile.licence_number,
        licenceExpiry: profile.licence_expiry,
        vehicleCategoryId: profile.vehicle_category_id,
        vehicleName: profile.vehicle_name,
        vehicleNumber: profile.vehicle_number,
        seatingCapacity: profile.seating_capacity,
        fuelType: profile.fuel_type,
        operatingCity: profile.operating_city || user.city || 'Islamabad',
        serviceEligibility: profile.service_eligibility,
        docsCount: documents.length,
        instantEnabled: nextEnabled,
      }).catch(() => {});
    }
  };

  const handleLocalDocumentSaved = useCallback(
    (doc: PartnerDocument) => {
      const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile?.user_id);
      setDocuments((prev) => {
        const next = [doc, ...prev.filter((d) => d.doc_type !== doc.doc_type)];
        writeStoredPartnerDocs(storageUid, next);
        return next;
      });
      void loadAll();
    },
    [firebaseUser?.uid, user?.firebase_uid, user?.id, profile?.user_id, loadAll]
  );

  const handleToggleDocVisibility = useCallback(
    async (docType: PartnerDocument['doc_type'], isPublic: boolean) => {
      const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile?.user_id);
      setDocuments((prev) => {
        const next = prev.map((d) =>
          d.doc_type === docType ? { ...d, is_public: isPublic ? 1 : 0 } : d
        );
        writeStoredPartnerDocs(storageUid, next);
        return next;
      });
      try {
        await apiRequest(`/api/partner/documents/${docType}/visibility`, {
          method: 'PATCH',
          role: 'partner',
          body: { isPublic },
        });
      } catch (err) {
        if (!isBackendOfflineError(err)) {
          await loadAll();
        }
      }
    },
    [firebaseUser?.uid, user?.firebase_uid, user?.id, profile?.user_id, loadAll]
  );

  const handleLogout = () => {
    stopRideBell();
    setGpsSharing(false);
    setExplicitLogout(true);
    // Keep Web Push active so logged-out driver still receives 10km "New Rides Available" alerts
    void syncWebPushDeviceState({
      role: 'partner',
      userId: user?.id || profile?.user_id || firebaseUser?.uid || null,
      isOnline: false,
      isLoggedIn: false,
    });
    const staleUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile?.user_id);
    setRoleToken('partner', null, staleUid);
    setStoredRoleUser('partner', null, staleUid);
    setRoleToken('passenger', null, staleUid);
    setStoredRoleUser('passenger', null, staleUid);
    try {
      localStorage.removeItem('pr_profile_partner');
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    setProfile(null);
    setDocuments([]);
    setRequests([]);
    setTrips([]);
    setApproved(false);
    setNotifications([]);
    setTickets([]);
    setIncomingRideNotice(null);
    seenRequestIdsRef.current = null;
    requestsHydratedRef.current = false;
    activeStorageUidRef.current = null;
    void signOutFirebase().catch(() => {});
  };

  const handleChangeBellSound = useCallback((next: RideBellSoundId) => {
    setBellSound(next);
    saveRideBellSound(next, 'partner');
    if (next === 'muted') {
      stopRideBell();
    } else {
      playNotificationBell(next, 3);
    }
  }, []);

  const handleIncomingCallDismiss = useCallback(
    (rideId?: string, declined?: boolean, reason?: 'timeout' | 'declined' | 'suppressed' | 'minimized' | 'offered') => {
      if (rideId && seenRequestIdsRef.current) {
        if (reason === 'suppressed') {
          seenRequestIdsRef.current.delete(rideId);
        } else {
          seenRequestIdsRef.current.add(rideId);
        }
        try {
          sessionStorage.setItem(
            'pr_partner_seen_ride_alerts',
            JSON.stringify(Array.from(seenRequestIdsRef.current).slice(-120))
          );
        } catch {}
      }
      if (declined && rideId) {
        setRequests((prev) => prev.filter((r) => r.id !== rideId));
      }
      incomingNoticeSetAtRef.current = 0;
      setIncomingRideNotice(null);
    },
    []
  );

  const handleClearIncomingNotice = useCallback(() => {
    incomingNoticeSetAtRef.current = 0;
    setIncomingRideNotice(null);
  }, []);

  const handleAcceptedIncomingCall = useCallback((acceptedRide: Booking) => {
    setQrScannerOpen(false);
    setQuickMenuOpen(false);
    setRequests((prev) => prev.filter((r) => r.id !== acceptedRide.id));
    setTrips((prev) => [acceptedRide, ...prev.filter((tItem) => tItem.id !== acceptedRide.id)]);
    setTab('requests');
    window.requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: acceptedRide }));
    });
  }, []);

  const handleGoToDocs = useCallback(() => {
    setQrScannerOpen(false);
    setQuickMenuOpen(false);
    setTab('documents');
  }, []);

  const activeDriverRide = useMemo(() => {
    const ongoing = trips.find((tItem) =>
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
    );
    if (ongoing) return { ride: ongoing, isOpenRequest: false };
    if (incomingRideNotice) return { ride: incomingRideNotice, isOpenRequest: true };
    if (requests[0]) return { ride: requests[0], isOpenRequest: true };
    return null;
  }, [trips, incomingRideNotice, requests]);

  const activeDriverTargetType =
    activeDriverRide && !activeDriverRide.isOpenRequest && String(activeDriverRide.ride.status || '').toLowerCase() === 'started'
      ? 'dropoff'
      : 'pickup';
  const activeDriverTargetLat =
    activeDriverTargetType === 'dropoff'
      ? activeDriverRide?.ride.dropoff_lat
      : activeDriverRide?.ride.pickup_lat;
  const activeDriverTargetLng =
    activeDriverTargetType === 'dropoff'
      ? activeDriverRide?.ride.dropoff_lng
      : activeDriverRide?.ride.pickup_lng;

  const activeDriverRoadDistance = useLiveRoadDistance({
    fromLat: profile?.current_lat,
    fromLng: profile?.current_lng,
    toLat: activeDriverTargetLat,
    toLng: activeDriverTargetLng,
    enabled: Boolean(
      activeDriverRide &&
        profile?.current_lat &&
        profile?.current_lng &&
        Number.isFinite(Number(activeDriverTargetLat)) &&
        Number.isFinite(Number(activeDriverTargetLng))
    ),
  });

  activeDriverRoadRef.current = useMemo(() => {
    if (!activeDriverRide) return null;
    const r = activeDriverRide.ride;
    const farePkr = Number(r.agreed_fare_pkr || r.proposed_fare_pkr || 0);
    const tripDistanceKm = Number(r.distance_km || 0);
    const ratePerKm = farePkr > 0 && tripDistanceKm > 0 ? Math.round((farePkr / tripDistanceKm) * 10) / 10 : null;
    return {
      rideId: r.id,
      status: r.status,
      isOpenRequest: activeDriverRide.isOpenRequest,
      target: activeDriverTargetType,
      pickupAddress: r.pickup_address,
      dropoffAddress: r.dropoff_address,
      liveDistanceKm: activeDriverRoadDistance?.distanceKm ?? null,
      liveEtaMin: activeDriverRoadDistance?.durationMin ?? null,
      distanceSource: activeDriverRoadDistance
        ? activeDriverRoadDistance.isOfficialRoad
          ? 'official_road_route'
          : 'approx_estimate'
        : 'driver_gps_pending',
      tripDistanceKm: tripDistanceKm || null,
      farePkr: farePkr || null,
      ratePerKm,
    };
  }, [activeDriverRide, activeDriverTargetType, activeDriverRoadDistance]);

  const partnerLiveContextSummary = useMemo(() => {
    const activeTripsList = trips
      .filter((tItem) =>
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
      )
      .slice(0, 2)
      .map(
        (tItem) =>
          `${tItem.id} (status=${tItem.status}, ${tItem.pickup_address} -> ${tItem.dropoff_address}, Rs.${tItem.agreed_fare_pkr || tItem.proposed_fare_pkr})`
      );
    const openInstantList = requests
      .filter((r) => r.booking_mode === 'go_now')
      .slice(0, 3)
      .map(
        (r) =>
          `${r.id} (instant, ${r.pickup_address} -> ${r.dropoff_address}, Rs.${r.proposed_fare_pkr}, ${r.vehicle_category_name})`
      );
    const openPickDropList = requests
      .filter((r) => r.booking_mode !== 'go_now')
      .slice(0, 5)
      .map(
        (r) =>
          `${r.id} (${r.service_type || 'pick_and_drop'}, ${r.pickup_address} -> ${r.dropoff_address}, Rs.${r.proposed_fare_pkr}, time=${r.pickup_time || 'flexible'}, seats=${r.seats_requested || 1})`
      );
    const publishedRoutesSummary = (myPartnerRoutes || [])
      .slice(0, 4)
      .map(
        (rt) =>
          `${rt.id} (${rt.is_active !== false ? 'Active' : 'Paused'}: ${rt.start_address} -> ${rt.end_address}, ${rt.pickup_first_time || rt.leave_home_time})`
      );
    const gpsStr =
      profile?.current_lat && profile?.current_lng
        ? `${Number(profile.current_lat).toFixed(4)},${Number(profile.current_lng).toFixed(4)}`
        : 'Unknown';
    let activeRideRoadLine = 'No active trip or open request right now';
    if (activeDriverRide) {
      const r = activeDriverRide.ride;
      const farePkr = Number(r.agreed_fare_pkr || r.proposed_fare_pkr || 0);
      const tripKm = Number(r.distance_km || 0);
      const rateStr = farePkr > 0 && tripKm > 0 ? `Rs.${Math.round(farePkr / tripKm)}/km` : 'n/a';
      const label = activeDriverRide.isOpenRequest ? 'OpenRequest' : `ActiveTrip(${r.status})`;
      activeRideRoadLine = activeDriverRoadDistance
        ? `${label} ${r.id} | ${r.pickup_address} -> ${r.dropoff_address} | DistanceTo${activeDriverTargetType === 'dropoff' ? 'Dropoff' : 'Pickup'}=${activeDriverRoadDistance.distanceKm} km | ETA=${activeDriverRoadDistance.durationMin} min (${activeDriverRoadDistance.isOfficialRoad ? 'official road route' : 'approx estimate'}) | TripDist=${tripKm ? `${tripKm} km` : 'n/a'} | Fare=Rs.${farePkr} | Rate=${rateStr}`
        : `${label} ${r.id} | ${r.pickup_address} -> ${r.dropoff_address} | TripDist=${tripKm ? `${tripKm} km` : 'n/a'} | Fare=Rs.${farePkr} | Rate=${rateStr} | Driver live GPS pending`;
    }
    return [
      `Role: Pro Partner Driver`,
      `Name: ${user?.full_name || 'Partner'}`,
      `City: ${profile?.operating_city || user?.city || 'Islamabad'}`,
      `Vehicle: ${profile?.vehicle_name || 'Unset'} (${profile?.vehicle_category_id || 'economy'})`,
      `DriverGPS: ${gpsStr}`,
      `Online: ${profile?.is_online === 1}`,
      `Approved: ${approved}`,
      `DriverCancelEnabledByAdmin: ${Boolean(config?.driverCancelEnabled)}`,
      `ScreenTab: ${tab === 'trips' ? (ridesSection === 'requests' ? 'my_trips_pick_and_drop' : 'my_trips_schedule') : tab}`,
      `ActiveRideRoadDistance: ${activeRideRoadLine}`,
      `IncomingCallNotice: ${incomingRideNotice ? `${incomingRideNotice.id} (${incomingRideNotice.pickup_address} -> ${incomingRideNotice.dropoff_address}, Rs.${incomingRideNotice.proposed_fare_pkr})` : 'None'}`,
      `ActiveTrips: ${activeTripsList.length ? activeTripsList.join(' | ') : 'None'}`,
      `PickAndDropShareRequests(${requests.filter((r) => r.booking_mode !== 'go_now').length}): ${openPickDropList.length ? openPickDropList.join(' | ') : 'None'}`,
      `InstantOpenRequests(${requests.filter((r) => r.booking_mode === 'go_now').length}): ${openInstantList.length ? openInstantList.join(' | ') : 'None'}`,
      `PublishedRoutes(${(myPartnerRoutes || []).length}): ${publishedRoutesSummary.length ? publishedRoutesSummary.join(' | ') : 'None'}`,
    ].join('\n');
  }, [trips, requests, myPartnerRoutes, user?.full_name, user?.city, profile?.operating_city, profile?.vehicle_name, profile?.vehicle_category_id, profile?.current_lat, profile?.current_lng, profile?.is_online, approved, config?.driverCancelEnabled, tab, ridesSection, incomingRideNotice, activeDriverRide, activeDriverRoadDistance, activeDriverTargetType]);

  if (hydratingSession || (!authReady && !isExplicitlyLoggedOut() && !token)) {
    return (
      <div className="min-h-screen bg-ds-bg text-ds-text flex flex-col items-center justify-center gap-3 p-6">
        <div className="w-10 h-10 rounded-full border-2 border-ds-gold/30 border-t-ds-gold animate-spin" />
        <p className="text-xs font-bold text-ds-text-muted">
          {tr(lang, 'Restoring your Driver session...', 'آپ کا ڈرائیور اکاؤنٹ کھل رہا ہے...')}
        </p>
      </div>
    );
  }

  if (!token || !user || !profile) {
    return (
      <PartnerAuth
        lang={lang}
        onChangeLang={onChangeLang}
        onAuthenticated={(tk, u, p) => {
          const nextUid = resolveStorageUid(u.firebase_uid || firebaseUser?.uid, u.id);
          purgePartnerNonMatchingState(nextUid, [u.id]);
          const prevForId = readStoredPartnerProfile(nextUid);
          const mergedProfile: PartnerProfile = prevForId && (prevForId.user_id === u.id || prevForId.user_id === nextUid)
            ? {
                ...prevForId,
                ...p,
                reference_phone: p.reference_phone || prevForId.reference_phone || '',
                cnic_number: p.cnic_number || prevForId.cnic_number || '',
                cnic_expiry: p.cnic_expiry || prevForId.cnic_expiry || '',
                licence_number: p.licence_number || prevForId.licence_number || '',
                licence_expiry: p.licence_expiry || prevForId.licence_expiry || '',
                vehicle_name: p.vehicle_name || prevForId.vehicle_name || '',
                vehicle_number: p.vehicle_number || prevForId.vehicle_number || '',
                verification_status:
                  p.verification_status && p.verification_status !== 'incomplete'
                    ? p.verification_status
                    : prevForId.verification_status || 'incomplete',
              }
            : p;
          setRoleToken('partner', tk, nextUid);
          setStoredRoleUser('partner', u, nextUid);
          writeStoredPartnerProfile(nextUid, mergedProfile);
          activeStorageUidRef.current = nextUid;
          setToken(tk);
          setUser(u);
          setProfile(mergedProfile);
          setDocuments(readStoredPartnerDocs(nextUid));
          setRequests([]);
          setTrips([]);
          setApproved(mergedProfile.verification_status === 'approved');
          setNotifications([]);
          setTickets([]);
          setIncomingRideNotice(null);
          seenRequestIdsRef.current = null;
          requestsHydratedRef.current = false;
        }}
        onBackWelcome={() => onNavigate('/')}
      />
    );
  }

  const safeNotifications = Array.isArray(notifications) ? notifications : [];
  const unreadCount = safeNotifications.filter((n) => n.is_read === 0).length;
  const latestNotif = safeNotifications[0] || null;
  const safeRequests = Array.isArray(requests) ? requests : [];
  const safeTrips = Array.isArray(trips) ? trips : [];
  const safeRequestedRides = Array.isArray(requestedRides) ? requestedRides : [];
  const unseenApprovedRequestedIds = safeRequestedRides
    .filter((r) => r.application_status === 'approved' && !seenApprovedRequestedIds.includes(r.id))
    .map((r) => r.id);
  const unseenApprovedRequestedCount = unseenApprovedRequestedIds.length;
  const instantRequestsCount = safeRequests.filter((r) => r.booking_mode === 'go_now').length;
  const sharedRequestsCount = safeRequests.filter((r) => r.booking_mode !== 'go_now').length;
  const activeTripsCount = safeTrips.filter((tItem) =>
    ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
  ).length;
  const tripsBadgeTotal =
    unseenApprovedRequestedCount > 0 || sharedRequestsCount > 0
      ? unseenApprovedRequestedCount + sharedRequestsCount
      : activeTripsCount;
  const hasRidesBellAlert = sharedRequestsCount > 0 || unseenApprovedRequestedCount > 0;

  const navItems: Array<{ id: PartnerTab; label: string; icon: any; badge?: number; alertRed?: boolean; hasBell?: boolean }> = [
    { id: 'requests', label: tr(lang, 'Instant Rides', 'انسٹنٹ رائیڈز'), icon: Home, badge: instantRequestsCount || undefined },
    { id: 'routes', label: tr(lang, 'My Route', 'میرا روٹ'), icon: RouteIcon },
    {
      id: 'trips',
      label: tr(lang, 'My Trips', 'مائی سواری / ٹرپس'),
      icon: Navigation,
      badge: tripsBadgeTotal || undefined,
      alertRed: unseenApprovedRequestedCount > 0 || sharedRequestsCount > 0,
      hasBell: hasRidesBellAlert,
    },
    { id: 'earnings', label: tr(lang, 'My Earnings', 'مائی ارننگ'), icon: TrendingUp },
    { id: 'wallet', label: tr(lang, 'Wallet', 'والیٹ'), icon: WalletIcon },
    { id: 'vehicle', label: t(lang, 'vehicle'), icon: Car },
    { id: 'documents', label: t(lang, 'documents'), icon: FileCheck },
    { id: 'notifications', label: t(lang, 'notifications'), icon: Bell, badge: unreadCount || undefined },
    { id: 'support', label: t(lang, 'support'), icon: HelpCircle },
    { id: 'profile', label: t(lang, 'profile'), icon: UserIcon },
  ];

  return (
    <div
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      data-driver-surface={driverSurfaceStyle}
      className={`min-h-screen w-full max-w-full overflow-x-clip flex flex-col md:flex-row transition-colors ${
        driverSurfaceStyle === 'obsidian_gold'
          ? 'bg-[#0C0D12] text-white'
          : driverSurfaceStyle === 'studio_clean'
          ? 'bg-[#F8FAFC] text-[#0F172A]'
          : isDark
          ? 'bg-ds-obsidian-deep text-white'
          : 'bg-ds-surface-warm text-ds-text'
      }`}
    >
      {/* Desktop Theme-Aware Pro Partner Sidebar */}
      <aside className={`hidden md:flex md:w-64 border-r flex-col justify-between p-5 shrink-0 sticky top-0 h-screen shadow-xs transition-colors ${
        driverSurfaceStyle === 'obsidian_gold'
          ? 'bg-[#101218] text-white border-[#F4C430]/35'
          : driverSurfaceStyle === 'studio_clean'
          ? 'bg-white text-[#0F172A] border-slate-200'
          : isDark
          ? 'bg-[#111116] text-white border-white/15'
          : 'bg-white text-ds-text border-ds-gold/30'
      }`}>
        <div className="space-y-5 overflow-y-auto">
          <button type="button" onClick={() => setTab('requests')} className="text-left">
            <BrandLogo dark={isDark} lang={lang} />
          </button>

          <button
            type="button"
            onClick={() => void handleToggleOnline()}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors ${
              profile.is_online
                ? 'bg-emerald-50 border-emerald-500/60 text-emerald-800'
                : isDark
                ? 'bg-ds-obsidian-elevated border-white/15 text-white hover:border-ds-gold'
                : 'bg-ds-surface-warm border-ds-gold/35 text-ds-text hover:border-ds-gold'
            }`}
          >
            <span className="flex items-center gap-2">
              <Power className="w-4 h-4 text-ds-gold" />
              {profile.is_online
                ? tr(lang, 'Online · Receiving', 'آن لائن · رائیڈز فعال')
                : tr(lang, 'Offline Mode', 'آف لائن موڈ')}
            </span>
            <span className="font-mono text-ds-2xs uppercase text-ds-gold">
              {trVerificationStatus(lang, profile.verification_status)}
            </span>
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
                    if (item.id === 'trips') {
                      if (unseenApprovedRequestedCount > 0) {
                        setTripsInitialTab('requested');
                      }
                      setRidesSection('trips');
                    }
                    setTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    active
                      ? 'bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text font-bold shadow-sm'
                      : isDark
                      ? 'text-zinc-300 hover:bg-white/5 hover:text-white'
                      : 'text-zinc-700 hover:bg-ds-surface-warm hover:text-ds-text'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${active ? 'text-ds-text' : 'text-ds-gold'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {(item.badge || item.hasBell) ? (
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-ds-micro font-bold px-1.5 py-0.5 rounded ${
                        item.alertRed
                          ? 'bg-red-600 text-white ring-2 ring-red-200 animate-pulse'
                          : item.hasBell
                          ? 'bg-emerald-600 text-white'
                          : 'bg-red-600 text-white'
                      }`}
                    >
                      {item.hasBell && <BellRing className="w-3 h-3 animate-pulse shrink-0" />}
                      {item.badge ? <span>{item.badge}</span> : null}
                    </span>
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="pr-no-recolor w-full mt-2 flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-bold bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 hover:brightness-110 transition-all shadow-xs"
            >
              <span className="flex items-center gap-3">
                <ScanLine className="w-4 h-4" />
                <span className="truncate">{tr(lang, 'QR Scanner & Duty', 'کیو آر سکینر و حاضری')}</span>
              </span>
            </button>
          </nav>
        </div>

        <div className={`space-y-2 pt-3 border-t ${isDark ? 'border-white/10' : 'border-ds-border-warm'}`}>
          <div className={`p-3 rounded-xl border text-xs ${
            isDark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-ds-surface-warm border-ds-gold/35'
          }`}>
            <p className="font-bold text-ds-gold truncate">{user.full_name}</p>
            <p className={`text-ds-micro ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Pro Partner', 'پرو پارٹنر')} · {user.city}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
            className={`w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold ${
              isDark ? 'text-zinc-300 hover:text-white hover:bg-white/5' : 'text-zinc-700 hover:text-ds-text hover:bg-ds-surface-warm'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-ds-gold" />
            {lang === 'ur' ? 'ایپ پرمیشنز' : 'App Permissions'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold ${
              isDark ? 'text-rose-400 hover:text-rose-300 hover:bg-rose-500/10' : 'text-rose-600 hover:text-rose-700 hover:bg-rose-50'
            }`}
          >
            <LogOut className="w-4 h-4" />
            {t(lang, 'logout')}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 w-full">
        <header
          className={`sticky top-0 z-20 px-3 sm:px-6 h-14 sm:h-16 border-b backdrop-blur-md transition-colors ${
            tab === 'requests' ? 'hidden' : 'flex'
          } items-center justify-between gap-2 w-full ${
            isProExpressDriver
              ? 'pr-no-recolor bg-[#0B0D14]/96 border-[#D4A017]/35 text-white shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
              : driverSurfaceStyle === 'obsidian_gold'
              ? 'bg-[#101218]/95 border-[#F4C430]/35 text-white'
              : driverSurfaceStyle === 'studio_clean'
              ? 'bg-white/95 border-slate-200 text-[#0F172A]'
              : isDark
              ? 'bg-[#111116]/95 border-white/15 text-white'
              : 'bg-white/95 border-ds-gold/30 text-ds-text'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 shrink">
            {isProExpressDriver ? (
              <button
                type="button"
                onClick={() => setTab('requests')}
                className="md:hidden w-9 h-9 rounded-full border border-[#D4A017]/55 bg-[#151824] text-[#F5D266] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label={tr(lang, 'Back to Cockpit', 'کاک پٹ پر واپس')}
              >
                <ChevronDown className="w-4.5 h-4.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTab('requests')}
                className="md:hidden shrink-0"
                aria-label="PRO RIDER Home"
              >
                <LuxuryMonogram size="md" dark={isDark} />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleToggleOnline()}
              className={`md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-ds-micro font-bold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                profile.is_online
                  ? 'bg-emerald-50 border-emerald-500/60 text-emerald-800'
                  : isProExpressDriver
                  ? 'bg-[#171A24] border-[#D4A017]/50 text-[#F5D266]'
                  : isDark
                  ? 'bg-ds-obsidian-elevated border-white/15 text-white'
                  : 'bg-ds-surface-warm border-ds-gold/35 text-ds-text'
              }`}
            >
              <Power className="w-3 h-3 text-ds-gold" />
              {profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
            </button>
            <span className={`hidden sm:inline text-xs font-semibold truncate ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
              {tr(lang, 'Pro Partner', 'پرو پارٹنر')} · {profile.vehicle_name || tr(lang, 'Complete Vehicle Setup', 'گاڑی کی تفصیلات مکمل کریں')}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {uiControls.aiAssistantEnabled && uiControls.aiPartnerEnabled && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس')}
                className={`pr-no-3d pr-no-recolor inline-flex items-center justify-center gap-1.5 h-9 min-w-[5.75rem] px-3.5 rounded-full border text-xs font-black tracking-wide transition-all active:scale-95 cursor-pointer shadow-sm ${
                  liveVoiceState === 'live'
                    ? 'bg-red-600 border-white text-white animate-pulse'
                    : liveVoiceState === 'connecting'
                    ? 'bg-[#F4C430] border-white text-[#09090C]'
                    : 'bg-[#0D0D10] border-[#D4A017] text-[#F5D266] hover:brightness-110'
                }`}
              >
                {liveVoiceState === 'connecting' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : liveVoiceState === 'live' ? (
                  <PhoneOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="whitespace-nowrap">
                  {liveVoiceState === 'live'
                    ? tr(lang, 'Stop AI', 'بند')
                    : liveVoiceState === 'connecting'
                    ? tr(lang, 'Wait...', 'صبر...')
                    : tr(lang, 'AI Voice', 'اے آئی وائس')}
                </span>
              </button>
            )}
            <PWAInstallButton dark={isDark} lang={lang} compact />
          </div>
        </header>

        {/* Quick Menu Slide-Over Drawer for Pro Partner (Full-Screen Bottom-Up in Pro Express) */}
        {quickMenuOpen && (
          <div className={`fixed inset-0 z-50 flex ${isProExpressDriver ? 'items-end justify-center' : 'justify-end'} animate-in fade-in duration-200`}>
            <div
              onClick={() => setQuickMenuOpen(false)}
              className="absolute inset-0 bg-black/58 backdrop-blur-xs"
            />
            <div className={`relative p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col justify-between shadow-2xl z-10 transition-transform overflow-y-auto ${
              isProExpressDriver
                ? `pr-express-sheet-up w-full sm:max-w-lg h-[100dvh] sm:h-[calc(100dvh-2rem)] sm:my-4 sm:rounded-[2.2rem] border-t sm:border pt-[max(1rem,env(safe-area-inset-top))] ${
                    isDark
                      ? 'bg-gradient-to-b from-[#161924] via-[#10131C] to-[#0A0C12] border-[#D4A017]/40 text-white'
                      : 'bg-gradient-to-b from-[#FFFFFF] via-[#FCFBF7] to-[#F6F1E5] border-[#D4A017]/45 text-ds-text'
                  }`
                : `w-72 sm:w-80 h-full border-l ${
                    isDark ? 'bg-ds-obsidian-soft border-white/15 text-white' : 'bg-white border-ds-gold/40 text-ds-text'
                  }`
            }`}>
              <div className="space-y-4">
                {isProExpressDriver && (
                  <div className="flex justify-center">
                    <span className="w-11 h-1.5 rounded-full bg-zinc-300 dark:bg-[#D4A017]/45" />
                  </div>
                )}
                <div className={`flex items-center justify-between pb-3 border-b ${isDark ? 'border-white/10' : 'border-ds-border-warm'}`}>
                  <div className="flex items-center gap-2.5">
                    <LuxuryMonogram size="sm" dark={isDark} />
                    <div>
                      {isProExpressDriver && (
                        <span className="block text-[9.5px] font-black uppercase tracking-[0.14em] text-[#B58308] dark:text-[#F5D266] mb-0.5">
                          {tr(lang, 'Pro Express Captain', 'پرو ایکسپریس کیپٹن')}
                        </span>
                      )}
                      <div className="font-serif font-bold text-sm tracking-wide text-ds-gold">{tr(lang, 'PRO PARTNER', 'پرو پارٹنر')}</div>
                      <p className={`text-ds-2xs truncate max-w-[10rem] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{user.email || user.phone}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickMenuOpen(false)}
                    className={`p-2 rounded-full cursor-pointer ${isProExpressDriver ? 'bg-[#0B0D14] border border-[#D4A017]/50 text-[#F5D266]' : 'rounded-lg text-zinc-500 hover:text-ds-text'}`}
                  >
                    {isProExpressDriver ? <ChevronDown className="w-5 h-5" /> : <X className="w-5 h-5" />}
                  </button>
                </div>

                {isProExpressDriver && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleOnline()}
                      className={`rounded-2xl border p-2.5 text-start transition-all ${
                        profile.is_online
                          ? 'bg-emerald-500/12 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                          : isDark
                          ? 'bg-white/[0.04] border-white/10 text-zinc-300'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                      }`}
                    >
                      <div className="text-[9.5px] font-bold uppercase tracking-wider opacity-70">{tr(lang, 'Status', 'اسٹیٹس')}</div>
                      <div className="text-xs font-black mt-0.5">{profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickMenuOpen(false);
                        setTab('wallet');
                      }}
                      className={`rounded-2xl border p-2.5 text-start transition-all ${
                        isDark ? 'bg-[#1A170D] border-[#D4A017]/40 text-white' : 'bg-[#FFFBF0] border-[#D4A017]/45 text-[#0D0D10]'
                      }`}
                    >
                      <div className="text-[9.5px] font-bold uppercase tracking-wider opacity-70">{tr(lang, 'Wallet', 'والیٹ')}</div>
                      <div className="text-xs font-mono font-black text-[#A17408] dark:text-[#F5D266] mt-0.5 tabular-nums truncate">
                        Rs. {Number(earnings.availableBalancePkr || 0).toLocaleString()}
                      </div>
                    </button>
                  </div>
                )}

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      void handleToggleOnline();
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-colors text-xs font-bold mb-2 ${
                      profile.is_online
                        ? 'bg-emerald-50 border-emerald-500/50 text-emerald-800'
                        : 'bg-ds-surface-warm border-ds-gold/35 text-ds-text'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Power className="w-4 h-4 text-ds-gold" />
                      <span>{profile.is_online ? tr(lang, 'Online · Accepting', 'آن لائن · فعال') : tr(lang, 'Offline Mode', 'آف لائن موڈ')}</span>
                    </div>
                    <span className="text-ds-2xs font-mono uppercase">
                      {profile.is_online ? tr(lang, 'ON', 'آن') : tr(lang, 'OFF', 'آف')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setQrScannerOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 text-xs font-bold mb-2"
                  >
                    <div className="flex items-center gap-3">
                      <ScanLine className="w-4 h-4" />
                      <span>{tr(lang, 'QR Attendance Scanner', 'کیو آر حاضری سکینر')}</span>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('wallet');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <WalletIcon className="w-4 h-4 text-ds-gold" />
                      <span>{tr(lang, 'Driver Wallet', 'ڈرائیور والیٹ')}</span>
                    </div>
                    <span className="text-ds-micro font-mono font-bold text-ds-gold-dark">
                      Rs. {earnings.availableBalancePkr.toLocaleString()}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('vehicle');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <Car className="w-4 h-4 text-ds-gold" />
                      <span>{t(lang, 'vehicle')}</span>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('documents');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <FileCheck className="w-4 h-4 text-ds-gold" />
                      <span>{t(lang, 'documents')}</span>
                    </div>
                    <span className="text-ds-2xs font-mono text-ds-gold-dark">
                      {trVerificationStatus(lang, profile.verification_status)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('notifications');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <Bell className="w-4 h-4 text-ds-gold" />
                      <span>{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                    </div>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-ds-2xs font-bold">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onChangeLang(lang === 'ur' ? 'en' : 'ur');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <Globe className="w-4 h-4 text-ds-gold" />
                      <span>{tr(lang, 'Language', 'زبان')}</span>
                    </div>
                    <span className="text-ds-micro font-bold text-ds-gold-dark">
                      {lang === 'ur' ? 'اردو' : 'English (EN)'}
                    </span>
                  </button>

                  <div className="rounded-xl border border-ds-gold/35 bg-ds-surface-warm p-2.5 space-y-2 mb-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ds-micro font-black flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5 text-ds-gold" />
                        {tr(lang, 'Driver Theme', 'ڈرائیور تھیم')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickMenuOpen(false);
                          window.dispatchEvent(new CustomEvent('open-prorider-theme-modal'));
                        }}
                        className="text-ds-2xs font-extrabold text-ds-gold-deep hover:underline"
                      >
                        {tr(lang, 'All 6 Themes', 'تمام 6 تھیمز')}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'classic-ivory' as const, en: 'Light', ur: 'لائٹ', Icon: Sun },
                        { id: 'pearl-marble' as const, en: 'Golden', ur: 'گولڈن', Icon: Sparkles },
                        { id: 'obsidian-gold' as const, en: 'Dark', ur: 'ڈارک', Icon: Moon },
                      ].map((tOpt) => {
                        const active = themeId === tOpt.id;
                        const TIcon = tOpt.Icon;
                        return (
                          <button
                            key={tOpt.id}
                            type="button"
                            onClick={() => setThemeId(tOpt.id)}
                            className={`px-2 py-1.5 rounded-lg border text-ds-micro font-bold flex items-center justify-center gap-1 transition-all ${
                              active
                                ? 'bg-gradient-to-r from-ds-gold-bright to-ds-gold border-ds-gold text-ds-text'
                                : 'bg-white border-ds-border-warm text-ds-text hover:border-ds-gold'
                            }`}
                          >
                            <TIcon className="w-3 h-3 shrink-0" />
                            <span>{tr(lang, tOpt.en, tOpt.ur)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('open-prorider-permissions'));
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>{tr(lang, 'App Permissions', 'ایپ پرمیشنز')}</span>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('support');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-ds-surface-warm transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <HelpCircle className="w-4 h-4 text-sky-600" />
                      <span>{tr(lang, 'Help Center & Support', 'مدد اور سپورٹ')}</span>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-ds-border-warm">
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    handleLogout();
                  }}
                  className="pr-theme-danger-btn w-full min-h-[44px] py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t(lang, 'logout')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <main
          key={isProExpressDriver && tab !== 'requests' ? `pro-express-drv-${tab}` : undefined}
          className={`flex-1 max-w-7xl w-full min-w-0 overflow-x-clip mx-auto p-3 sm:p-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-8 space-y-4 ${
            isProExpressDriver && tab !== 'requests' ? 'pr-express-pop-full' : ''
          }`}
        >
          {availabilityError && (
            <div className="rounded-xl border px-4 py-3 text-xs font-semibold bg-ds-surface-gold border-ds-gold/50 text-[#5C4100]">
              {availabilityError}
            </div>
          )}

          {notifPermState === 'default' && !pushPromptDismissed && (
            <div className="rounded-xl border border-[#E5B83B]/45 bg-[#121318] px-3 py-2 flex items-center justify-between gap-2 text-white shadow-xs">
              <div className="flex items-center gap-2 min-w-0">
                <BellRing className="w-4 h-4 text-[#F4C430] shrink-0" />
                <span className="text-[11.5px] font-semibold truncate">
                  {tr(lang, 'Turn on push alerts for offline ride calls', 'آف لائن ہونے پر بھی رائیڈ الرٹس کے لیے نوٹیفکیشن آن کریں')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window === 'undefined' || !('Notification' in window)) return;
                    void Notification.requestPermission()
                      .then((perm) => {
                        setNotifPermState(perm);
                        if (perm === 'granted') {
                          enableInAppNotifications();
                          const pushUid = user?.id || profile?.user_id || firebaseUser?.uid;
                          if (pushUid) {
                            void subscribeBrowserWebPush({
                              userId: pushUid,
                              role: 'partner',
                              lat: profile?.current_lat ?? null,
                              lng: profile?.current_lng ?? null,
                              city: profile?.operating_city || user?.city || 'Islamabad',
                              vehicleCategoryId: profile?.vehicle_category_id || '',
                              vehicleName: profile?.vehicle_name || '',
                              isOnline: profile?.is_online === 1,
                              isLoggedIn: true,
                            });
                          }
                          toast.success(
                            tr(lang, 'Ride alerts enabled!', 'بیک گراؤنڈ رائیڈ الرٹس آن ہو گئے!')
                          );
                        }
                      })
                      .catch(() => {});
                  }}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-b from-[#FCE694] via-[#E5B83B] to-[#C28D1A] text-[#0B0C10] text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
                >
                  {tr(lang, 'Enable', 'آن کریں')}
                </button>
                <button
                  type="button"
                  onClick={() => setPushPromptDismissed(true)}
                  aria-label="Dismiss"
                  className="p-1 rounded-md text-white/55 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {tab === 'requests' && (
            <PartnerRequestsView
              lang={lang}
              config={config}
              approved={approved}
              feedScope="instant_only"
              scheduledCount={sharedRequestsCount}
              instantCount={instantRequestsCount}
              latestNotificationTitle={latestNotif?.title || latestNotif?.body || null}
              isBusy={
                serverBusy ||
                safeTrips.some((tItem) => {
                  const st = String(tItem.status || '').toLowerCase();
                  if (tItem.booking_mode === 'go_now') {
                    if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
                    const refMs = parseBookingCreatedMs(tItem.created_at);
                    const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
                    if (Number.isFinite(refMs) && Date.now() - refMs > maxAgeMs) return false;
                    return true;
                  }
                  return ['on_the_way', 'arrived', 'started'].includes(st);
                })
              }
              suppressLocalIncomingHud
              chainedRide={chainedRide}
              onDeclineChainedRide={async (bookingId) => {
                try {
                  await apiRequest(`/api/partner/chained-rides/${bookingId}/decline`, {
                    method: 'POST',
                    role: 'partner',
                  });
                  setChainedRide(null);
                  await loadAll();
                } catch {
                  setChainedRide(null);
                }
              }}
              partnerSelfieUrl={(() => {
                const selfieDoc = (Array.isArray(documents) ? documents : []).find(
                  (d) => d.doc_type === 'profile_photo' && d.file_data_url
                );
                const raw = String(selfieDoc?.file_data_url || '').trim();
                return /^(https?:\/\/|\/assets\/)/i.test(raw) && raw.length <= 500 ? raw : undefined;
              })()}
              partnerName={user.full_name}
              partnerPhone={user.phone}
              partnerWhatsapp={user.whatsapp}
              partnerEmail={user.email}
              profile={profile}
              requests={safeRequests}
              activeMonthlyTrips={safeTrips.filter(
                (tItem) =>
                  tItem.booking_mode === 'schedule' &&
                  ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
              )}
              activeInstantTrips={safeTrips.filter((tItem) => {
                if (tItem.booking_mode !== 'go_now') return false;
                const st = String(tItem.status || '').toLowerCase();
                if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
                const refMs = parseBookingCreatedMs(tItem.created_at);
                const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
                return !Number.isFinite(refMs) || Date.now() - refMs <= maxAgeMs;
              })}
              callAlertEnabled={adminCallAlertEnabled}
              driverRingDurationSec={adminRingSec}
              walletBalancePkr={earnings.availableBalancePkr}
              minRequiredWalletPkr={earnings.minRequiredWalletPkr}
              instantCommissionPct={earnings.instantCommissionPct}
              demandData={demandData}
              zones={config?.zones || []}
              bellSound={bellSound}
              onChangeBellSound={(next) => {
                setBellSound(next);
                saveRideBellSound(next, 'partner');
                if (next === 'muted') {
                  stopRideBell();
                } else {
                  playNotificationBell(next, 3);
                }
              }}
              onTestBell={() => playNotificationBell(bellSound === 'muted' ? 'classic_bell' : bellSound, 3)}
              incomingRideNotice={incomingRideNotice}
              onDismissIncomingNotice={handleClearIncomingNotice}
              onRefresh={loadAll}
              onGoToDocs={() => setTab('documents')}
              onGoToWallet={() => setTab('wallet')}
              onOpenScheduleTab={() => {
                setTripsInitialTab('schedule');
                setRidesSection('trips');
                setTab('trips');
              }}
              onOpenRoutesTab={() => setTab('routes')}
              onOpenVehicle={() => setTab('vehicle')}
              onOpenNotifications={() => setTab('notifications')}
              unreadNotifications={unreadCount}
              instantOptIn={profile.instant_booking_enabled !== 0}
              onToggleInstantOptIn={handleToggleInstantOptIn}
              onToggleOnline={handleToggleOnline}
              onChangeLang={onChangeLang}
              onLogout={handleLogout}
              onOpenQrScanner={() => setQrScannerOpen(true)}
              onSwitchToPassenger={() => switchToPortal('passenger')}
            />
          )}
          {tab === 'routes' && (
            <PartnerRoutesPanel
              lang={lang}
              profile={profile}
              documents={Array.isArray(documents) ? documents : []}
              fleetCategories={config?.fleet}
              onRefreshDashboard={loadAll}
              pendingRequests={requests}
              onOpenPendingSeatRequests={() => {
                setRidesSection('requests');
                setTab('trips');
              }}
              onOpenDailyConsole={() => {
                setTripsInitialTab('daily');
                setRidesSection('trips');
                setTab('trips');
              }}
            />
          )}
          {tab === 'trips' && (
            <div className="space-y-4">
              {/* Sub-Navigation inside Rides Tab: Pick & Drop / Ride Share / Fuel Share vs My Trips */}
              <div className={`max-w-2xl mx-auto grid grid-cols-2 gap-2 p-1.5 rounded-2xl border border-ds-gold/35 shadow-xs ${
                isDark ? 'bg-ds-obsidian-soft' : 'bg-white'
              }`}>
                <button
                  type="button"
                  onClick={() => setRidesSection('requests')}
                  className={`pr-no-recolor py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    sharedRequestsCount > 0
                      ? ridesSection === 'requests'
                        ? 'bg-gradient-to-r from-red-600 via-red-600 to-rose-600 text-white shadow-[0_6px_18px_rgba(220,38,38,0.45)] ring-2 ring-[#F4C430]/80'
                        : 'bg-gradient-to-r from-red-600 via-red-600 to-rose-600 text-white shadow-[0_4px_14px_rgba(220,38,38,0.4)] hover:brightness-110'
                      : ridesSection === 'requests'
                      ? 'bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text shadow-sm'
                      : isDark
                      ? 'text-zinc-300 hover:text-white hover:bg-white/5'
                      : 'text-zinc-600 hover:text-ds-text hover:bg-ds-surface-warm'
                  }`}
                >
                  <BellRing className={`w-3.5 h-3.5 shrink-0 ${sharedRequestsCount > 0 ? 'animate-pulse text-white' : ''}`} />
                  <span className="truncate">{tr(lang, 'Pick & Drop · Share', 'پک اینڈ ڈراپ و شیئرنگ')}</span>
                  {sharedRequestsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-ds-2xs font-black tabular-nums bg-white text-red-700 shadow-xs">
                      {sharedRequestsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (unseenApprovedRequestedCount > 0) {
                      setTripsInitialTab('requested');
                    }
                    setRidesSection('trips');
                  }}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
                    ridesSection === 'trips'
                      ? 'bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text shadow-sm'
                      : 'text-zinc-600 hover:text-ds-text hover:bg-ds-surface-warm'
                  }`}
                >
                  <span className="truncate">{tr(lang, 'My Trips & Schedule', 'میری ٹرپس و شیڈول')}</span>
                  {unseenApprovedRequestedCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-ds-2xs font-black bg-red-600 text-white shadow-xs">
                      {unseenApprovedRequestedCount} {tr(lang, 'ACCEPTED', 'منظور')}
                    </span>
                  ) : activeTripsCount > 0 ? (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-black ${
                        ridesSection === 'trips'
                          ? 'bg-ds-obsidian text-ds-gold-bright'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {activeTripsCount}
                    </span>
                  ) : null}
                </button>
              </div>

              {ridesSection === 'requests' ? (
                <PartnerRequestsView
                  lang={lang}
                  config={config}
                  approved={approved}
                  feedScope="shared_only"
                  hideDutyTopBar
                  latestNotificationTitle={latestNotif?.title || latestNotif?.body || null}
                  isBusy={
                    serverBusy ||
                    safeTrips.some((tItem) => {
                      const st = String(tItem.status || '').toLowerCase();
                      if (tItem.booking_mode === 'go_now') {
                        if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
                        const refMs = parseBookingCreatedMs(tItem.created_at);
                        const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
                        if (Number.isFinite(refMs) && Date.now() - refMs > maxAgeMs) return false;
                        return true;
                      }
                      return ['on_the_way', 'arrived', 'started'].includes(st);
                    })
                  }
                  suppressLocalIncomingHud
                  chainedRide={chainedRide}
                  onDeclineChainedRide={async (bookingId) => {
                    try {
                      await apiRequest(`/api/partner/chained-rides/${bookingId}/decline`, {
                        method: 'POST',
                        role: 'partner',
                      });
                      setChainedRide(null);
                      await loadAll();
                    } catch {
                      setChainedRide(null);
                    }
                  }}
                  partnerSelfieUrl={(() => {
                    const selfieDoc = (Array.isArray(documents) ? documents : []).find(
                      (d) => d.doc_type === 'profile_photo' && d.file_data_url
                    );
                    const raw = String(selfieDoc?.file_data_url || '').trim();
                    return /^(https?:\/\/|\/assets\/)/i.test(raw) && raw.length <= 500 ? raw : undefined;
                  })()}
                  partnerName={user.full_name}
                  partnerPhone={user.phone}
                  partnerWhatsapp={user.whatsapp}
                  partnerEmail={user.email}
                  profile={profile}
                  requests={safeRequests}
                  activeMonthlyTrips={safeTrips.filter(
                    (tItem) =>
                      tItem.booking_mode === 'schedule' &&
                      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
                  )}
                  activeInstantTrips={safeTrips.filter((tItem) => {
                    if (tItem.booking_mode !== 'go_now') return false;
                    const st = String(tItem.status || '').toLowerCase();
                    if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
                    const refMs = parseBookingCreatedMs(tItem.created_at);
                    const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
                    return !Number.isFinite(refMs) || Date.now() - refMs <= maxAgeMs;
                  })}
                  callAlertEnabled={adminCallAlertEnabled}
                  driverRingDurationSec={adminRingSec}
                  walletBalancePkr={earnings.availableBalancePkr}
                  minRequiredWalletPkr={earnings.minRequiredWalletPkr}
                  instantCommissionPct={earnings.instantCommissionPct}
                  demandData={demandData}
                  zones={config?.zones || []}
                  bellSound={bellSound}
                  onChangeBellSound={(next) => {
                    setBellSound(next);
                    saveRideBellSound(next, 'partner');
                    if (next === 'muted') {
                      stopRideBell();
                    } else {
                      playNotificationBell(next, 3);
                    }
                  }}
                  onTestBell={() => playNotificationBell(bellSound === 'muted' ? 'classic_bell' : bellSound, 3)}
                  incomingRideNotice={incomingRideNotice}
                  onDismissIncomingNotice={handleClearIncomingNotice}
                  onRefresh={loadAll}
                  onGoToDocs={() => setTab('documents')}
                  onGoToWallet={() => setTab('wallet')}
                  onOpenScheduleTab={() => {
                    setTripsInitialTab('schedule');
                    setRidesSection('trips');
                    setTab('trips');
                  }}
                  onOpenRoutesTab={() => setTab('routes')}
                  onOpenVehicle={() => setTab('vehicle')}
                  onOpenNotifications={() => setTab('notifications')}
                  unreadNotifications={unreadCount}
                  instantOptIn={profile.instant_booking_enabled !== 0}
                  onToggleInstantOptIn={handleToggleInstantOptIn}
                  onToggleOnline={handleToggleOnline}
                  onChangeLang={onChangeLang}
                  onLogout={handleLogout}
                />
              ) : (
                <PartnerTripsView
                  lang={lang}
                  config={config}
                  profile={profile}
                  routes={myPartnerRoutes}
                  trips={safeTrips}
                  requestedRides={safeRequestedRides}
                  walletBalancePkr={earnings.availableBalancePkr}
                  unseenApprovedIds={unseenApprovedRequestedIds}
                  onMarkApprovedSeen={markApprovedRequestedSeen}
                  chainedRide={chainedRide}
                  onDeclineChainedRide={async (bookingId) => {
                    try {
                      await apiRequest(`/api/partner/chained-rides/${bookingId}/decline`, {
                        method: 'POST',
                        role: 'partner',
                      });
                      setChainedRide(null);
                      await loadAll();
                    } catch {
                      setChainedRide(null);
                    }
                  }}
                  initialTab={
                    tripsNavNonce > 0 && tripsInitialTab
                      ? tripsInitialTab
                      : unseenApprovedRequestedCount > 0
                      ? 'requested'
                      : tripsInitialTab
                  }
                  initialTabNonce={tripsNavNonce}
                  gpsSharing={gpsSharing}
                  onToggleOnline={handleToggleOnline}
                  onToggleGpsSharing={() => setGpsSharing((v) => !v)}
                  onOpenRoutesTab={() => setTab('routes')}
                  onOpenSupportTab={() => setTab('support')}
                  onRefresh={loadAll}
                />
              )}
            </div>
          )}
          {(tab === 'earnings' || tab === 'wallet') && (
            <PartnerFinanceView
              lang={lang}
              mode={tab}
              partnerName={user.full_name}
              userPhone={user.phone}
              earnings={earnings}
              onRefresh={loadAll}
            />
          )}
          {(tab === 'vehicle' || tab === 'documents') && (
            <PartnerVerificationAndVehicleView
              mode={tab}
              lang={lang}
              user={user}
              profile={profile}
              documents={Array.isArray(documents) ? documents : []}
              config={config}
              onRefresh={loadAll}
              onUserUpdated={(updatedUser) => {
                const uid = resolveStorageUid(firebaseUser?.uid || updatedUser.firebase_uid, updatedUser.id);
                setUser(updatedUser);
                setStoredRoleUser('partner', updatedUser, uid);
              }}
              onProfileUpdated={(updatedProfile) => {
                const uid = resolveStorageUid(firebaseUser?.uid || user.firebase_uid, user.id);
                setProfile(updatedProfile);
                writeStoredPartnerProfile(uid, updatedProfile);
              }}
              onLocalDocumentSaved={handleLocalDocumentSaved}
              onToggleDocVisibility={handleToggleDocVisibility}
            />
          )}
          {tab === 'notifications' && (
            <NotificationsView
              lang={lang}
              role="partner"
              bellSound={bellSound}
              onChangeBellSound={(next) => {
                setBellSound(next);
                saveRideBellSound(next, 'partner');
              }}
              notifications={safeNotifications}
              onMarkOneRead={async (id) => {
                setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
              }}
              onDeleteOne={async (id) => {
                setNotifications((prev) => prev.filter((n) => n.id !== id));
              }}
              onClearAll={async () => {
                setNotifications([]);
              }}
              onMarkAllRead={async () => {
                try {
                  await apiRequest('/api/partner/notifications/read', { method: 'POST', role: 'partner' });
                  setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
                } catch {
                  setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
                }
              }}
            />
          )}
          {tab === 'support' && (
            <SupportView lang={lang} role="partner" tickets={Array.isArray(tickets) ? tickets : []} onRefresh={loadAll} />
          )}
          {tab === 'profile' && (
            <PartnerProfileView
              user={user}
              profile={profile}
              documents={Array.isArray(documents) ? documents : []}
              tripsCount={Array.isArray(trips) ? trips.filter((tItem) => tItem.status === 'completed').length : 0}
              lang={lang}
              unreadNotifications={unreadCount}
              bellSound={bellSound}
              onChangeBellSound={(next) => {
                setBellSound(next);
                saveRideBellSound(next, 'partner');
                if (next === 'muted') {
                  stopRideBell();
                } else {
                  playNotificationBell(next, 3);
                }
              }}
              walletBalancePkr={earnings.availableBalancePkr}
              aiEnabled={Boolean(uiControls.aiAssistantEnabled && uiControls.aiPartnerEnabled)}
              onOpenWalletTab={() => setTab('wallet')}
              onOpenNotifications={() => setTab('notifications')}
              onOpenSupport={() => setTab('support')}
              onOpenDocsTab={() => setTab('documents')}
              onOpenVehicleTab={() => setTab('vehicle')}
              onOpenRoutesTab={() => setTab('routes')}
              onNavigateRoute={onNavigate}
              onChangeLang={onChangeLang}
              onUpdated={(updated) => {
                const uid = resolveStorageUid(firebaseUser?.uid || updated.firebase_uid, updated.id);
                setUser(updated);
                setStoredRoleUser('partner', updated, uid);
              }}
              onProfileUpdated={(updatedProfile) => {
                const uid = resolveStorageUid(firebaseUser?.uid || user.firebase_uid, user.id);
                setProfile(updatedProfile);
                writeStoredPartnerProfile(uid, updatedProfile);
              }}
              onLocalDocumentSaved={handleLocalDocumentSaved}
              onToggleDocVisibility={handleToggleDocVisibility}
              onRefresh={loadAll}
              onSwitchToPassenger={() => switchToPortal('passenger')}
              onLogout={handleLogout}
            />
          )}
        </main>
      </div>

      {/* Soft Bottom Fade Under Lifted Floating Dock so Scrolling Cards Glide Underneath Cleanly */}
      <div
        aria-hidden="true"
        className="md:hidden pointer-events-none fixed bottom-0 left-0 right-0 h-14 z-20 bg-gradient-to-t from-black/10 dark:from-black/45 to-transparent"
      />

      {/* Lifted Floating Mobile Bottom Navigation Capsule (Swipe Up in Pro Express to Open Full-Screen Menu) */}
      <nav
        onTouchStart={(e) => {
          if (!isProExpressDriver) return;
          proExpressNavSwipeYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          if (!isProExpressDriver) return;
          const startY = proExpressNavSwipeYRef.current;
          const endY = e.changedTouches[0]?.clientY ?? null;
          proExpressNavSwipeYRef.current = null;
          if (startY !== null && endY !== null && startY - endY > 24) {
            setQuickMenuOpen(true);
          }
        }}
        className={`md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 z-30 grid grid-cols-5 h-[62px] border backdrop-blur-xl transition-all px-1 ${
          isProExpressDriver
            ? 'pr-no-recolor rounded-[1.85rem] bg-[#0B0D14]/96 border-[#D4A017]/50 text-white shadow-[0_18px_42px_rgba(0,0,0,0.68)]'
            : 'rounded-[1.55rem] bg-white/92 dark:bg-[#12141C]/92 border-[#D4A017]/40 dark:border-[#D4A017]/35 text-ds-text shadow-[0_14px_34px_-8px_rgba(13,27,42,0.28)] dark:shadow-[0_16px_38px_-6px_rgba(0,0,0,0.75)]'
        }`}
      >
        {(
          [
            { kind: 'tab', id: 'requests' as PartnerTab, label: tr(lang, 'Instant', 'انسٹنٹ'), icon: Home, badge: instantRequestsCount || undefined },
            {
              kind: 'tab',
              id: 'trips' as PartnerTab,
              label: tr(lang, 'My Trips', 'مائی سواری'),
              icon: Navigation,
              badge: tripsBadgeTotal || undefined,
              alertRed: unseenApprovedRequestedCount > 0 || sharedRequestsCount > 0,
              hasBell: hasRidesBellAlert,
            },
            { kind: 'scanner', id: 'scanner', label: tr(lang, 'Scanner', 'سکینر'), icon: ScanQrCode },
            { kind: 'tab', id: 'wallet' as PartnerTab, label: tr(lang, 'Earnings', 'مائی ارننگ'), icon: WalletIcon },
            { kind: 'tab', id: 'profile' as PartnerTab, label: tr(lang, 'Profile', 'پروفائل'), icon: UserIcon },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          if (item.kind === 'scanner') {
            if (isProExpressDriver) {
              return (
                <button
                  key="scanner"
                  type="button"
                  onClick={() => setQrScannerOpen(true)}
                  aria-label={tr(lang, 'QR Scanner', 'کیو آر سکینر')}
                  className="relative w-full h-full flex flex-col items-center justify-center transition-all active:scale-95"
                >
                  <span className="-mt-6 w-14 h-14 rounded-full bg-gradient-to-b from-[#F5D266] via-[#E5B82E] to-[#C49218] text-[#0B0D14] border-[3px] border-[#0B0D14] shadow-[0_10px_24px_rgba(212,160,23,0.5)] flex items-center justify-center">
                    <Icon className="w-6 h-6 stroke-[2.4]" />
                  </span>
                  <span className="text-[9.5px] font-black tracking-wide text-[#F5D266] leading-none mt-1">
                    {item.label}
                  </span>
                </button>
              );
            }
            return (
              <button
                key="scanner"
                type="button"
                onClick={() => setQrScannerOpen(true)}
                aria-label={tr(lang, 'QR Scanner', 'کیو آر سکینر')}
                className={`relative w-full h-full flex flex-col items-center justify-center gap-0.5 text-[10.5px] rounded-2xl transition-all active:scale-95 ${
                  qrScannerOpen
                    ? 'text-ds-gold-deep dark:text-[#F5D266] font-extrabold'
                    : 'text-zinc-500 dark:text-zinc-400 font-semibold hover:text-ds-text'
                }`}
              >
                {qrScannerOpen && (
                  <span className="absolute top-1 w-7 h-1 rounded-full bg-ds-gold shadow-[0_0_8px_rgba(212,160,23,0.8)]" />
                )}
                <div className="relative flex items-center justify-center">
                  <Icon className="w-[1.2rem] h-[1.2rem]" />
                </div>
                <span className="leading-none">{item.label}</span>
              </button>
            );
          }

          const active = tab === item.id || (item.id === 'wallet' && tab === 'earnings');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'trips') {
                  if (unseenApprovedRequestedCount > 0) {
                    setTripsInitialTab('requested');
                  }
                  setRidesSection('trips');
                }
                setTab(item.id);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10.5px] rounded-2xl transition-all active:scale-95 ${
                isProExpressDriver
                  ? active
                    ? 'text-[#F5D266] font-black'
                    : 'text-zinc-400 font-semibold hover:text-white'
                  : active
                  ? 'text-ds-gold-deep dark:text-[#F5D266] font-extrabold'
                  : 'text-zinc-500 dark:text-zinc-400 font-semibold hover:text-ds-text'
              }`}
            >
              {active && (
                <span className="absolute top-1 w-7 h-1 rounded-full bg-[#F4C430] shadow-[0_0_10px_rgba(244,196,48,0.85)]" />
              )}
              <div className="relative">
                <Icon className="w-[1.2rem] h-[1.2rem]" />
                {('badge' in item && item.badge) || ('hasBell' in item && item.hasBell) ? (
                  <span
                    className={`absolute -top-1.5 -right-2.5 min-w-[1rem] h-[1rem] px-1 rounded-full text-[9px] font-black inline-flex items-center justify-center gap-0.5 shadow-xs ${
                      'alertRed' in item && item.alertRed
                        ? 'bg-red-600 text-white ring-2 ring-white animate-pulse'
                        : 'hasBell' in item && item.hasBell
                        ? 'bg-emerald-600 text-white ring-1 ring-white'
                        : 'bg-[#F4C430] text-[#0D0D10]'
                    }`}
                  >
                    {'hasBell' in item && item.hasBell && (
                      <BellRing className="w-2.5 h-2.5 shrink-0 animate-pulse" />
                    )}
                    {'badge' in item && item.badge ? <span>{item.badge}</span> : null}
                  </span>
                ) : null}
              </div>
              <span className="leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <QrScannerModal
        open={qrScannerOpen}
        role="partner"
        lang={lang}
        bookings={Array.isArray(trips) ? trips : []}
        partnerSelfId={user.id}
        partnerSelfName={user.full_name}
        partnerVehicleName={profile?.vehicle_name}
        partnerVehicleNumber={profile?.vehicle_number}
        initialView={qrScannerView}
        onClose={() => {
          setQrScannerOpen(false);
          setQrScannerView('scan');
        }}
        onAttendanceRecorded={loadAll}
      />
      <ProRiderAiCopilot
        persona="partner"
        lang={lang}
        userName={user?.full_name}
        showFloatingOnMobile={false}
        onExecuteLiveTool={handleExecutePartnerTool}
        liveDispatchAlert={liveDispatchAlert}
        liveContextSummary={partnerLiveContextSummary}
      />
      <DriverIncomingCallOverlay
        lang={lang}
        config={config}
        profile={profile}
        approved={approved}
        isBusyOnRoad={
          serverBusy ||
          safeTrips.some((tItem) => {
            const st = String(tItem.status || '').toLowerCase();
            if (tItem.booking_mode === 'go_now') {
              if (!['confirmed', 'on_the_way', 'arrived', 'started'].includes(st)) return false;
              const refMs = parseBookingCreatedMs(tItem.created_at);
              const maxAgeMs = st === 'confirmed' ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
              if (Number.isFinite(refMs) && Date.now() - refMs > maxAgeMs) return false;
              return true;
            }
            return ['on_the_way', 'arrived', 'started'].includes(st);
          })
        }
        instantOptIn={profile.instant_booking_enabled !== 0}
        callAlertEnabled={adminCallAlertEnabled}
        driverRingDurationSec={adminRingSec}
        incomingRide={incomingRideNotice}
        partnerName={user.full_name}
        partnerPhone={user.phone}
        partnerSelfieUrl={(() => {
          const selfieDoc = (Array.isArray(documents) ? documents : []).find(
            (d) => d.doc_type === 'profile_photo' && d.file_data_url
          );
          const raw = String(selfieDoc?.file_data_url || '').trim();
          return /^(https?:\/\/|\/assets\/)/i.test(raw) && raw.length <= 500 ? raw : undefined;
        })()}
        zones={config?.zones || []}
        demandData={demandData}
        bellSound={bellSound}
        onChangeBellSound={handleChangeBellSound}
        onDismiss={handleIncomingCallDismiss}
        onAcceptedRide={handleAcceptedIncomingCall}
        onRefresh={loadAll}
        onGoToDocs={handleGoToDocs}
      />

      {Boolean(uiControls.authRequirePhoneAndWhatsapp) &&
        Boolean(user) &&
        !hasValidContactNumbers(user) && (
          <MandatoryContactModal
            user={user!}
            role="partner"
            lang={lang}
            dark={isDark}
            onSaved={(updated) => setUser(updated)}
            onLogout={handleLogout}
          />
        )}
    </div>
  );
};
