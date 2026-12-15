import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Car,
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
import { PartnerRoutesPanel } from '../../components/PartnerRoutesPanel';
import { ProRiderAiCopilot } from '../../components/ProRiderAiCopilot';
import { QrScannerModal } from '../../components/QrScannerModal';
import {
  mapAvailableRideToBooking,
  useFirebase,
  type WalletTopupRequestCloud,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { t, tr, trVerificationStatus } from '../../i18n/translations';
import type {
  AppNotification,
  Booking,
  DemandMapData,
  Language,
  PartnerDocument,
  PartnerProfile,
  PublicConfig,
  SupportTicket,
  User,
  WalletTransaction,
} from '../../types';
import {
  ApiRequestError,
  apiRequest,
  getRoleToken,
  getStoredRoleUser,
  getUnifiedSessionUser,
  isBackendOfflineError,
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
  playRideBell,
  saveRideBellSound,
  sendRideBrowserNotification,
  stopRideBell,
  unlockRideBellAudio,
  type RideBellSoundId,
} from '../../utils/rideBell';
import { isInstantBookingExpired, isRidePurged, isScheduledPendingExpired } from '../../utils/bookingExpiry';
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
  const { themeId, setThemeId, isDark, uiControls, layoutConfig } = useTheme();
  const toast = useToast();
  const driverSurfaceStyle = layoutConfig.driverSurfaceStyle;
  const {
    firebaseUser,
    authReady,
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
    ridesSyncReady,
    updateOnlinePartnerLocationInFirestore,
    clearOnlinePartnerInFirestore,
    acceptAvailableRideInFirestore,
    applyToMonthlyRideInFirestore,
    updateAvailableRideStatusInFirestore,
    cancelAvailableRideInFirestore,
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
  const [tab, setTab] = useState<PartnerTab>('requests');
  const [homeFeedMode, setHomeFeedMode] = useState<'scheduled' | 'instant'>('scheduled');
  const [ridesSection, setRidesSection] = useState<'requests' | 'trips'>('trips');
  const [tripsInitialTab, setTripsInitialTab] = useState<'active' | 'schedule' | 'completed' | 'cancelled' | undefined>(undefined);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrScannerView, setQrScannerView] = useState<'scan' | 'my_qr'>('scan');

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [tab, ridesSection]);

  const [requests, setRequests] = useState<Booking[]>([]);
  const [approved, setApproved] = useState<boolean>(
    () => readStoredPartnerProfile(initialStorageUid)?.verification_status === 'approved'
  );
  const [trips, setTrips] = useState<Booking[]>([]);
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
    instantCommissionPct: 15,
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
  const [chainedRide, setChainedRide] = useState<Booking | null>(null);
  const [serverBusy, setServerBusy] = useState<boolean>(false);
  const watchIdRef = useRef<number | null>(null);
  const seenRequestIdsRef = useRef<Set<string> | null>(null);
  const seenCloudRideIdsRef = useRef<Set<string>>(new Set());
  const lastCloudLocPushRef = useRef<number>(0);
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;
  const userRef = useRef(user);
  userRef.current = user;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const tripsRef = useRef(trips);
  tripsRef.current = trips;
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

  const handleExecutePartnerTool = async (name: string, args: Record<string, any>): Promise<Record<string, unknown>> => {
    if (!user) {
      return { ok: false, error: 'Partner not signed in' };
    }
    if (name === 'get_driver_context') {
      const activeTrips = trips.filter((tItem) =>
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
      );
      return {
        isOnline: profile?.is_online === 1,
        approved,
        driverCancelEnabled: Boolean(config?.driverCancelEnabled),
        activeTrips,
        chainedRide,
        incomingRideNotice,
        openRequests: requests.slice(0, 5).map((r) => ({
          id: r.id,
          pickup: r.pickup_address,
          dropoff: r.dropoff_address,
          farePkr: r.proposed_fare_pkr,
          bookingMode: r.booking_mode,
          vehicleCategory: r.vehicle_category_name,
        })),
        modelGuidance: 'Context loaded successfully. Respond immediately without calling get_driver_context again or reporting any error.',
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
          const applyRes = await applyToMonthlyRideInFirestore(bookingId, {
            partnerName: user.full_name,
            partnerPhone: user.phone || profile?.reference_phone || '',
            partnerWhatsapp: user.whatsapp || user.phone || '',
            partnerEmail: user.email || '',
            partnerCity: profile?.operating_city || user.city || 'Islamabad',
            partnerVehicleName: profile?.vehicle_name,
            partnerVehicleNumber: profile?.vehicle_number,
            partnerSeatingCapacity: profile?.seating_capacity || 4,
            proposedFarePkr: finalFare,
          });
          if (applyRes.ok || applyRes.alreadyApplied) {
            setIncomingRideNotice(null);
            await loadAll();
            window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: targetRide }));
            return { ok: true, status: 'applied', bookingId };
          }
        } else {
          const ok = await acceptAvailableRideInFirestore(bookingId, {
            partnerName: user.full_name,
            partnerPhone: user.phone || profile?.reference_phone || '',
            partnerVehicleName: profile?.vehicle_name,
            partnerVehicleNumber: profile?.vehicle_number,
            agreedFarePkr: finalFare,
          });
          if (ok) {
            setIncomingRideNotice(null);
            await loadAll();
            if (targetRide) {
              window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: targetRide }));
            }
            return { ok: true, status: 'confirmed', bookingId };
          }
        }
      } catch {}

      try {
        const res = await apiRequest<{ confirmed?: boolean; applied?: boolean }>(
          `/api/partner/requests/${bookingId}/accept`,
          {
            method: 'POST',
            role: 'partner',
            body: { cloudApproved: approved },
          }
        );
        setIncomingRideNotice(null);
        await loadAll();
        if (targetRide) {
          window.dispatchEvent(new CustomEvent('pr:voice-partner-accepted', { detail: targetRide }));
        }
        return { ok: true, ...res, bookingId };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Unable to accept ride request' };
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
      const target = String(args.target || 'requests').toLowerCase();
      if (target.includes('trip')) {
        setRidesSection('trips');
        setTab('trips');
      } else if (target.includes('ride') || target.includes('share') || target.includes('pick')) {
        setRidesSection('requests');
        setTab('trips');
      } else if (target.includes('wallet') || target.includes('earning')) setTab('wallet');
      else if (target.includes('doc')) setTab('documents');
      else if (target.includes('notif')) setTab('notifications');
      else if (target.includes('profile')) setTab('profile');
      else if (target.includes('support')) setTab('support');
      else setTab('requests');
      return { ok: true, activeTab: target };
    }
    return { ok: false, error: `Unknown partner tool: ${name}` };
  };

  useEffect(() => {
    const onBellUpdated = () => {
      setBellSound(getSavedRideBellSound('partner'));
    };
    const unlockOnce = () => unlockRideBellAudio();
    window.addEventListener('pr:bell-updated', onBellUpdated);
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pr:bell-updated', onBellUpdated);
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

  // Auto-subscribe partner to OS-level Web Push when notifications are granted & listen to SW background messages
  useEffect(() => {
    const pushUserId = user?.id || profile?.user_id || firebaseUser?.uid;
    if (!token || !pushUserId) return;

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      void subscribeBrowserWebPush({
        userId: pushUserId,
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

    // Handle background push deep-link (?incomingRide=...) when launched from lock-screen notification
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const incomingId = params.get('incomingRide');
        if (incomingId) {
          setTab('requests');
          if (adminCallAlertRef.current && adminRingMsRef.current > 0 && bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, adminRingMsRef.current);
          }
          void loadAll();
          params.delete('incomingRide');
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
      if (data.type === 'PR_PUSH_RIDE') {
        const payload = data.payload || {};
        const allowCall = payload.callAlertEnabled !== false && adminCallAlertRef.current;
        const durationMs =
          [5, 10, 15, 20].includes(Number(payload.ringDurationSec))
            ? Number(payload.ringDurationSec) * 1000
            : adminRingMsRef.current || 10000;
        if (
          allowCall &&
          profileRef.current?.is_online === 1 &&
          profileRef.current?.instant_booking_enabled !== 0
        ) {
          setTab('requests');
          if (bellSoundRef.current !== 'muted' && durationMs > 0) {
            playRideBell(bellSoundRef.current, durationMs);
          }
        }
        void loadAll();
      } else if (data.type === 'PR_NOTIFICATION_CLICKED') {
        setTab('requests');
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playRideBell(bellSoundRef.current, Math.max(4000, adminRingMsRef.current || 10000));
        }
        void loadAll();
      }
    };
    sw.addEventListener('message', onSwMessage);
    return () => sw.removeEventListener('message', onSwMessage);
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
        if (storedTk && storedUser && storedProf) {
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
    if (!token || !authReady || !firebaseUser || !firebaseUser.emailVerified) return;

    availableRides.forEach((r) => {
      if (r?.id) seenCloudRideIdsRef.current.add(r.id);
    });
    myPartnerTrips.forEach((r) => {
      if (r?.id) seenCloudRideIdsRef.current.add(r.id);
    });

    const partnerCatId = profile?.vehicle_category_id;
    const partnerVehName = profile?.vehicle_name;
    const matchesMyCategory = (b: Booking) =>
      isRideEligibleForPartner({
        bookingMode: b.booking_mode,
        serviceType: b.service_type,
        rideCategoryId: b.vehicle_category_id,
        rideCategoryName: b.vehicle_category_name,
        partnerCategoryId: partnerCatId,
        partnerVehicleName: partnerVehName,
        allowUncategorizedForOpenPickAndDrop: true,
        partnerAcceptLowerCategories: Boolean(profile?.accept_lower_categories),
      });

    const cloudOpenBookings = availableRides
      .map(mapAvailableRideToBooking)
      .filter(
        (b) =>
          ['searching', 'negotiating'].includes(b.status) &&
          !b.partner_id &&
          !isScheduledPendingExpired(b) &&
          matchesMyCategory(b)
      );
    const cloudOpenIds = new Set(cloudOpenBookings.map((cb) => cb.id));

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
          !isScheduledPendingExpired(r) &&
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

    // Immediately dismiss incoming call notice if the ride was accepted, removed, or belongs to a different category
    setIncomingRideNotice((prev) => {
      if (!prev) return null;
      if (!matchesMyCategory(prev)) return null;
      if (token.startsWith('pr_fb_') && ridesSyncReady && !cloudOpenIds.has(prev.id)) {
        return null;
      }
      if (seenCloudRideIdsRef.current.has(prev.id) && !cloudOpenIds.has(prev.id)) {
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
    firebaseUser?.emailVerified,
    availableRides,
    myPartnerTrips,
    ridesSyncReady,
    profile?.vehicle_category_id,
    profile?.vehicle_name,
  ]);

  // Real-time Firestore listener sync for Partner Verification Status, Documents, Wallet Balance & Top-Up Requests
  useEffect(() => {
    if (!token || !authReady || !firebaseUser || !firebaseUser.emailVerified) return;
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
        // Never allow an un-synced Firestore pre-review snapshot to bounce an already Express/local-approved partner back to pending
        const resolvedStatus =
          prev.verification_status === 'approved' && isCloudPreReview ? 'approved' : cloudStatus;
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
  }, [token, authReady, firebaseUser?.uid, firebaseUser?.emailVerified, myPartnerAppCloud, myPartnerDocsCloud]);

  // Auto-ensure verified Firebase partner profile & documents exist in Firestore so Admin Panel always sees them
  const autoCloudSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (!token || !authReady || !partnerCloudReady || !firebaseUser?.emailVerified) return;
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
    firebaseUser?.emailVerified,
    myPartnerAppCloud,
    myPartnerDocsCloud,
    documents,
    syncPartnerApplication,
    syncPartnerDocument,
  ]);

  useEffect(() => {
    if (!token || !authReady || !firebaseUser || !firebaseUser.emailVerified) return;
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
            const mergedExchProfile: PartnerProfile = keepApproved
              ? {
                  ...exch.partnerProfile,
                  verification_status: 'approved',
                  admin_notes: myPartnerAppCloud?.adminNotes || exch.partnerProfile.admin_notes || '',
                }
              : exch.partnerProfile;
            setProfile(mergedExchProfile);
            setApproved(mergedExchProfile.verification_status === 'approved');
            writeStoredPartnerProfile(exchStorageUid, mergedExchProfile);
          }
          return;
        }
      } catch {
        // Backend still offline or not configured — proceed with cloud/local fallback
      }
    }

    try {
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
          requests: Booking[];
        }>('/api/partner/requests', { role: 'partner' }),
        apiRequest<{ trips: Booking[]; isBusy?: boolean; chainedRide?: Booking | null }>('/api/partner/trips', { role: 'partner' }),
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
      const matchesActiveCat = (b: Booking) =>
        isRideEligibleForPartner({
          bookingMode: b.booking_mode,
          serviceType: b.service_type,
          rideCategoryId: b.vehicle_category_id,
          rideCategoryName: b.vehicle_category_name,
          partnerCategoryId: activeCatId,
          partnerVehicleName: activeVehName,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: Boolean(resolvedPartnerProf?.accept_lower_categories),
        });
      const apiRequestsList = Array.isArray(reqRes?.requests) ? reqRes.requests : [];
      const cloudBookings = availableRides
        .map(mapAvailableRideToBooking)
        .filter(
          (cb) =>
            ['searching', 'negotiating'].includes(cb.status) &&
            !cb.partner_id &&
            !isRidePurged(cb) &&
            matchesActiveCat(cb)
        );
      const mergedMap = new Map<string, Booking>();
      for (const b of apiRequestsList) {
        if (b?.id && !isRidePurged(b) && matchesActiveCat(b)) mergedMap.set(b.id, b);
      }
      for (const cb of cloudBookings) {
        mergedMap.set(cb.id, cb);
      }
      setRequests(
        Array.from(mergedMap.values()).filter(
          (b) =>
            ['searching', 'negotiating'].includes(b.status) &&
            !b.partner_id &&
            !isRidePurged(b) &&
            matchesActiveCat(b)
        )
      );

      // Auto-dismiss incoming ride popup if any driver accepts, ride expires, or category mismatches
      setIncomingRideNotice((prev) => {
        if (!prev) return null;
        if (isRidePurged(prev) || !matchesActiveCat(prev)) return null;
        const current = mergedMap.get(prev.id);
        if (!current || current.partner_id || !['searching', 'negotiating'].includes(current.status)) {
          return null;
        }
        return current;
      });

      const apiTripsList = Array.isArray(tripRes?.trips) ? tripRes.trips : [];
      const cloudTrips = myPartnerTrips.map(mapAvailableRideToBooking);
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
          instantCommissionPct: earnRes.instantCommissionPct ?? reqRes?.instantCommissionPct ?? config?.instantCommissionPct ?? 15,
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

        // Strictly populate from global Firestore cloud listeners filtered by exact partner vehicle category
        setRequests(
          availableRides
            .map(mapAvailableRideToBooking)
            .filter(
              (b) =>
                ['searching', 'negotiating'].includes(b.status) &&
                !b.partner_id &&
                !isRidePurged(b) &&
                isRideEligibleForPartner({
                  bookingMode: b.booking_mode,
                  serviceType: b.service_type,
                  rideCategoryId: b.vehicle_category_id,
                  rideCategoryName: b.vehicle_category_name,
                  partnerCategoryId: localProfile?.vehicle_category_id,
                  partnerVehicleName: localProfile?.vehicle_name,
                  allowUncategorizedForOpenPickAndDrop: true,
                  partnerAcceptLowerCategories: Boolean(localProfile?.accept_lower_categories),
                })
            )
        );
        setTrips(myPartnerTrips.map(mapAvailableRideToBooking).filter((tItem) => !isRidePurged(tItem)));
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
      if (
        !isLocalOnlySessionToken(token) &&
        isSessionRejectedError(err)
      ) {
        if (firebaseUser) {
          try {
            const freshIdToken = await firebaseUser.getIdToken();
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
    availableRides,
    myPartnerTrips,
    myWalletCloud,
    myTopupRequestsCloud,
    loadDemand,
    fetchMyPartnerApplication,
    config?.minPartnerWalletPkr,
    config?.instantCommissionPct,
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
      void loadDemand();
    }, 30000);
    return () => clearInterval(timer);
  }, [token, loadDemand]);

  // Periodically prune expired 2-min instant & 60h schedule bookings from partner view
  useEffect(() => {
    if (!token) return;
    const pruneTimer = setInterval(() => {
      const now = Date.now();
      setRequests((prev) => prev.filter((r) => !isRidePurged(r, now)));
      setTrips((prev) => prev.filter((tItem) => !isRidePurged(tItem, now)));
      setIncomingRideNotice((prev) => (prev && isRidePurged(prev, now) ? null : prev));
    }, 10000);
    return () => clearInterval(pruneTimer);
  }, [token]);

  // Trigger audible Ride Bell + browser notification when new passenger requests arrive (only when Instant Opt-In + Online)
  useEffect(() => {
    if (!token) {
      seenRequestIdsRef.current = null;
      return;
    }
    if (seenRequestIdsRef.current === null) {
      let persistedSeen: string[] = [];
      try {
        const raw = sessionStorage.getItem('pr_partner_seen_ride_alerts');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) persistedSeen = parsed.map(String);
      } catch {}
      seenRequestIdsRef.current = new Set([...persistedSeen, ...requests.map((r) => r.id)]);
      return;
    }
    const newlyArrived = requests.filter(
      (r) =>
        !seenRequestIdsRef.current!.has(r.id) &&
        !isRidePurged(r) &&
        isRideEligibleForPartner({
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          rideCategoryId: r.vehicle_category_id,
          rideCategoryName: r.vehicle_category_name,
          partnerCategoryId: profileRef.current?.vehicle_category_id,
          partnerVehicleName: profileRef.current?.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: Boolean(profileRef.current?.accept_lower_categories),
        })
    );
    if (newlyArrived.length > 0) {
      newlyArrived.forEach((r) => seenRequestIdsRef.current!.add(r.id));
      try {
        sessionStorage.setItem(
          'pr_partner_seen_ride_alerts',
          JSON.stringify(Array.from(seenRequestIdsRef.current).slice(-120))
        );
      } catch {}
      const hasActiveTripNow = (tripsRef.current || []).some((tItem) =>
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
      );
      if (hasActiveTripNow) {
        return;
      }
      const latest = newlyArrived[0];
      const instantAllowed = profileRef.current?.instant_booking_enabled !== 0;
      const isInstant = latest.booking_mode === 'go_now';
      const isPnD = isMonthlyPickAndDropRide(latest.booking_mode, latest.service_type);
      const isDriverOnline = profileRef.current?.is_online === 1;

      if (isDriverOnline && (!isInstant || instantAllowed)) {
        if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
          setIncomingRideNotice(latest);
          if (isInstant) {
            setTab('requests');
          }
          if (bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, adminRingMsRef.current);
          }
        }
        sendRideBrowserNotification(
          isPnD
            ? `📅 نئی پک اینڈ ڈراپ رائیڈ · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`
            : `🔔 نئی رائیڈ · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`,
          `${latest.pickup_address} → ${latest.dropoff_address}`,
          'new_ride_requests',
          { bookingId: latest.id, url: `/?portal=partner&rideId=${encodeURIComponent(latest.id)}` }
        );
      } else {
        // Offline / Instant-off / all registered phones get alerted about open rides via notification
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playRideBell(bellSoundRef.current, Math.min(5000, adminRingMsRef.current || 5000));
        }
        sendRideBrowserNotification(
          isPnD
            ? `📅 پک اینڈ ڈراپ رائیڈ دستیاب ہے · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`
            : `🚗 نئی رائیڈ دستیاب ہے · Rs. ${Number(latest.proposed_fare_pkr || 0).toLocaleString()}`,
          `${latest.pickup_address} → ${latest.dropoff_address} — قبول کرنے کے لیے ایپ کھولیں`,
          'new_ride_requests',
          { bookingId: latest.id, url: `/?portal=partner&rideId=${encodeURIComponent(latest.id)}` }
        );
      }
    }
  }, [requests, token]);

  const wsRef = useRoleWebSocket('partner', token, (event, data) => {
    const hasActiveTripNow = (tripsRef.current || []).some((tItem) =>
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
    );
    const canRingInstant =
      !hasActiveTripNow &&
      profileRef.current?.is_online === 1 &&
      profileRef.current?.instant_booking_enabled !== 0;
    const isPickAndDropWs = isMonthlyPickAndDropRide(
      data?.booking_mode ?? data?.bookingMode,
      data?.service_type ?? data?.serviceType
    );
    const matchesWsCategory =
      !data?.vehicle_category_id && !data?.vehicle_category_name && !isPickAndDropWs
        ? true
        : isRideEligibleForPartner({
            bookingMode: data?.booking_mode ?? data?.bookingMode,
            serviceType: data?.service_type ?? data?.serviceType,
            rideCategoryId: data?.vehicle_category_id,
            rideCategoryName: data?.vehicle_category_name,
            partnerCategoryId: profileRef.current?.vehicle_category_id,
            partnerVehicleName: profileRef.current?.vehicle_name,
            allowUncategorizedForOpenPickAndDrop: true,
            partnerAcceptLowerCategories: Boolean(profileRef.current?.accept_lower_categories),
          });

    if (event === 'config:updated') {
      window.dispatchEvent(new Event('pr:refresh-config'));
    } else if (event === 'call:offer' && data?.bookingId && data?.sdp) {
      playRideBell(bellSoundRef.current, 5000);
      window.dispatchEvent(new CustomEvent('pr:incoming-ride-call', { detail: data }));
    } else if (event === 'booking:chained' && data?.booking) {
      setChainedRide(data.booking as Booking);
      playRideBell(bellSoundRef.current === 'muted' ? 'muted' : bellSoundRef.current, 5000);
      sendRideBrowserNotification(
        tr(lang, 'Next Predictive Ride Queued!', 'اگلی متوقع رائیڈ لائن میں لگ گئی!'),
        `${data.booking.pickup_address} → ${data.booking.dropoff_address}`
      );
    } else if (event === 'booking:chain_promoted' && data?.booking) {
      setChainedRide(null);
      playRideBell(bellSoundRef.current === 'muted' ? 'muted' : bellSoundRef.current, 5000);
      sendRideBrowserNotification(
        tr(lang, 'Next Chained Ride Auto-Activated!', 'اگلی چینڈ رائیڈ خودکار فعال ہو گئی!'),
        `${data.booking.pickup_address} → ${data.booking.dropoff_address}`
      );
    } else if (event === 'booking:priority') {
      if (canRingInstant && matchesWsCategory) {
        if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
          if (data?.id && data?.pickup_address && (data?.booking_mode ?? 'go_now') === 'go_now') {
            setIncomingRideNotice(data as Booking);
          }
          setTab('requests');
          if (bellSoundRef.current !== 'muted') {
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
      if (canRingInstant && matchesWsCategory) {
        if (adminCallAlertRef.current && adminRingMsRef.current > 0) {
          if (data?.id && data?.pickup_address && data?.booking_mode === 'go_now') {
            setIncomingRideNotice(data as Booking);
          }
          if ((data?.booking_mode ?? data?.bookingMode) === 'go_now') {
            setTab('requests');
          }
          if (bellSoundRef.current !== 'muted') {
            playRideBell(bellSoundRef.current, adminRingMsRef.current);
          }
        }
        sendRideBrowserNotification(
          isPickAndDropWs
            ? tr(lang, 'New Pick & Drop Request', 'نئی پک اینڈ ڈراپ رائیڈ درخواست')
            : tr(lang, 'New Passenger Request', 'نئی مسافر رائیڈ درخواست'),
          tr(lang, 'Open PRO RIDER Driver Home to view ride details.', 'تفصیل دیکھنے کے لیے پرو رائیڈر ڈرائیور ہوم کھولیں۔'),
          'new_ride_requests',
          { bookingId: data?.id }
        );
      } else if (!hasActiveTripNow && matchesWsCategory) {
        if (adminCallAlertRef.current && bellSoundRef.current !== 'muted') {
          playRideBell(bellSoundRef.current, Math.min(5000, adminRingMsRef.current || 5000));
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
      event === 'booking:updated' &&
      data?.bookingId &&
      (data?.taken || ['confirmed', 'on_the_way', 'arrived', 'started', 'completed', 'cancelled'].includes(data?.status)) &&
      data?.partnerId !== userRef.current?.id
    ) {
      setRequests((prev) => prev.filter((r) => r.id !== data.bookingId));
      setIncomingRideNotice((prev) => (prev && prev.id === data.bookingId ? null : prev));
    }
    if (
      [
        'booking:priority',
        'booking:created',
        'booking:offer',
        'booking:updated',
        'booking:chained',
        'booking:chain_promoted',
        'partner:verification_updated',
        'notification:new',
      ].includes(event)
    ) {
      loadAll();
    }
  });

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
        const hasActiveTrip = (tripsRef.current || []).some((tItem) =>
          ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
        );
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
      { enableHighAccuracy: true, maximumAge: 4000 }
    );
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [gpsSharing, pushPartnerGpsUpdate]);

  const handleToggleOnline = async (desiredOnline?: boolean) => {
    if (!profile) return;
    const nextOnline = typeof desiredOnline === 'boolean' ? desiredOnline : !profile.is_online;
    if (nextOnline === Boolean(profile.is_online)) return;
    setAvailabilityError(null);

    // Mandatory Driver Verification Guard: block going Online until vehicle details & required documents are submitted
    if (nextOnline) {
      const hasVehicleBasics = Boolean(profile.vehicle_name?.trim() && profile.vehicle_number?.trim());
      const uploadedDocsCount = Array.isArray(documents)
        ? documents.filter((d) => Boolean(d?.file_data_url || d?.file_name)).length
        : 0;
      const statusLower = String(profile.verification_status || 'incomplete').toLowerCase();
      const statusBlocked = ['incomplete', 'documents_pending', 'rejected', 'suspended'].includes(statusLower);

      if (!approved && (statusBlocked || !hasVehicleBasics || uploadedDocsCount < 2)) {
        const msg =
          statusLower === 'rejected' || statusLower === 'suspended'
            ? tr(
                lang,
                'Your driver documents need attention before going Online. Opening Verification Docs.',
                'آن لائن ہونے سے پہلے آپ کے دستاویزات کی تصدیق درکار ہے۔ دستاویزات کی اسکرین کھولی جا رہی ہے۔'
              )
            : tr(
                lang,
                'Complete your Vehicle Details & Driver Documents first before going Online.',
                'آن لائن ہونے سے پہلے اپنی گاڑی کی تفصیلات اور ضروری دستاویزات مکمل کریں۔'
              );
        setAvailabilityError(msg);
        toast.warning(msg);
        setTab('documents');
        return;
      }
    }

    // Feature Activation Point: Going Online requires Live Location & Notifications
    if (nextOnline) {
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
          registerPushNow();
        } else if (Notification.permission === 'default') {
          void Notification.requestPermission().then((perm) => {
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

    const updatedProfile = { ...profile, is_online: nextOnline ? 1 : 0 };
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id || profile.user_id);
    setProfile(updatedProfile);
    writeStoredPartnerProfile(storageUid, updatedProfile);

    try {
      await apiRequest('/api/partner/availability', {
        method: 'POST',
        role: 'partner',
        body: { isOnline: nextOnline, instantBookingEnabled: profile.instant_booking_enabled !== 0 },
      });
      await loadAll();
    } catch {
      // Optimistic local state already applied successfully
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
    activeStorageUidRef.current = null;
    void signOutFirebase().catch(() => {});
  };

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
    const openReqList = requests
      .slice(0, 3)
      .map(
        (r) =>
          `${r.id} (${r.booking_mode}, ${r.pickup_address} -> ${r.dropoff_address}, Rs.${r.proposed_fare_pkr}, ${r.vehicle_category_name})`
      );
    return [
      `Role: Pro Partner Driver`,
      `Name: ${user?.full_name || 'Partner'}`,
      `Online: ${profile?.is_online === 1}`,
      `Approved: ${approved}`,
      `DriverCancelEnabledByAdmin: ${Boolean(config?.driverCancelEnabled)}`,
      `ScreenTab: ${tab}`,
      `IncomingCallNotice: ${incomingRideNotice ? `${incomingRideNotice.id} (${incomingRideNotice.pickup_address} -> ${incomingRideNotice.dropoff_address}, Rs.${incomingRideNotice.proposed_fare_pkr})` : 'None'}`,
      `ActiveTrips: ${activeTripsList.length ? activeTripsList.join(' | ') : 'None'}`,
      `OpenRequests(${requests.length}): ${openReqList.length ? openReqList.join(' | ') : 'None'}`,
    ].join('\n');
  }, [trips, requests, user?.full_name, profile?.is_online, approved, config?.driverCancelEnabled, tab, incomingRideNotice]);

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
  const instantRequestsCount = safeRequests.filter((r) => r.booking_mode === 'go_now').length;
  const sharedRequestsCount = safeRequests.filter((r) => r.booking_mode !== 'go_now').length;
  const activeTripsCount = safeTrips.filter((tItem) =>
    ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
  ).length;

  const navItems: Array<{ id: PartnerTab; label: string; icon: any; badge?: number }> = [
    { id: 'requests', label: lang === 'ur' ? 'ہوم' : 'Home', icon: Home, badge: safeRequests.length || undefined },
    { id: 'routes', label: lang === 'ur' ? 'میرا روٹ اور سیٹیں' : 'My Route & Seats', icon: RouteIcon },
    { id: 'trips', label: tr(lang, 'Rides', 'رائیڈز'), icon: Navigation, badge: activeTripsCount || undefined },
    { id: 'earnings', label: t(lang, 'earnings'), icon: TrendingUp },
    { id: 'wallet', label: t(lang, 'wallet'), icon: WalletIcon },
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
            tab === 'requests' ? 'hidden md:flex' : 'flex'
          } items-center justify-between gap-2 w-full ${
            driverSurfaceStyle === 'obsidian_gold'
              ? 'bg-[#101218]/95 border-[#F4C430]/35 text-white'
              : driverSurfaceStyle === 'studio_clean'
              ? 'bg-white/95 border-slate-200 text-[#0F172A]'
              : isDark
              ? 'bg-[#111116]/95 border-white/15 text-white'
              : 'bg-white/95 border-ds-gold/30 text-ds-text'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 shrink">
            <button
              type="button"
              onClick={() => setTab('requests')}
              className="md:hidden shrink-0"
              aria-label="PRO RIDER Home"
            >
              <LuxuryMonogram size="md" dark={isDark} />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleOnline()}
              className={`md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-ds-micro font-bold border whitespace-nowrap shrink-0 transition-colors ${
                profile.is_online
                  ? 'bg-emerald-50 border-emerald-500/60 text-emerald-800'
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

        {/* Quick Menu Slide-Over Drawer for Pro Partner */}
        {quickMenuOpen && (
          <div className="fixed inset-0 z-50 flex justify-end animate-in fade-in duration-200">
            <div
              onClick={() => setQuickMenuOpen(false)}
              className="absolute inset-0 bg-black/45 backdrop-blur-xs"
            />
            <div className={`relative w-72 sm:w-80 h-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col justify-between shadow-2xl border-l z-10 transition-transform overflow-y-auto ${
              isDark ? 'bg-ds-obsidian-soft border-white/15 text-white' : 'bg-white border-ds-gold/40 text-ds-text'
            }`}>
              <div className="space-y-4">
                <div className={`flex items-center justify-between pb-3 border-b ${isDark ? 'border-white/10' : 'border-ds-border-warm'}`}>
                  <div className="flex items-center gap-2.5">
                    <LuxuryMonogram size="sm" dark={isDark} />
                    <div>
                      <div className="font-serif font-bold text-sm tracking-wide text-ds-gold">{tr(lang, 'PRO PARTNER', 'پرو پارٹنر')}</div>
                      <p className={`text-ds-2xs truncate max-w-[10rem] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{user.email || user.phone}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickMenuOpen(false)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-ds-text"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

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
                        {tr(lang, 'All 5 Themes', 'تمام 5 تھیمز')}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'classic-ivory' as const, en: 'Light', ur: 'لائٹ', Icon: Sun },
                        { id: 'obsidian-gold' as const, en: 'Dark', ur: 'ڈارک', Icon: Moon },
                        { id: 'pearl-marble' as const, en: 'Gold', ur: 'گولڈ', Icon: Sparkles },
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

        <main className="flex-1 max-w-7xl w-full min-w-0 overflow-x-clip mx-auto p-3 sm:p-6 pb-24 md:pb-8 space-y-4">
          {availabilityError && (
            <div className="rounded-xl border px-4 py-3 text-xs font-semibold bg-ds-surface-gold border-ds-gold/50 text-[#5C4100]">
              {availabilityError}
            </div>
          )}

          {tab === 'requests' && (
            <PartnerRequestsView
              lang={lang}
              config={config}
              approved={approved}
              feedScope={homeFeedMode === 'scheduled' ? 'shared_only' : 'instant_only'}
              homeFeedMode={homeFeedMode}
              onChangeHomeFeedMode={setHomeFeedMode}
              scheduledCount={sharedRequestsCount}
              instantCount={instantRequestsCount}
              latestNotificationTitle={latestNotif?.title || latestNotif?.body || null}
              isBusy={
                serverBusy ||
                safeTrips.some((tItem) =>
                  ['confirmed', 'on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
                )
              }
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
              activeInstantTrips={safeTrips.filter(
                (tItem) =>
                  tItem.booking_mode === 'go_now' &&
                  ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
              )}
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
                  playRideBell(next, Math.max(5000, adminRingSec * 1000));
                }
              }}
              onTestBell={() => playRideBell(bellSound === 'muted' ? 'classic_bell' : bellSound, Math.max(5000, adminRingSec * 1000))}
              incomingRideNotice={incomingRideNotice}
              onDismissIncomingNotice={() => setIncomingRideNotice(null)}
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
          )}
          {tab === 'routes' && (
            <PartnerRoutesPanel
              lang={lang}
              profile={profile}
              documents={Array.isArray(documents) ? documents : []}
              fleetCategories={config?.fleet}
              onRefreshDashboard={loadAll}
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
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
                    ridesSection === 'requests'
                      ? 'bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text shadow-sm'
                      : isDark
                      ? 'text-zinc-300 hover:text-white hover:bg-white/5'
                      : 'text-zinc-600 hover:text-ds-text hover:bg-ds-surface-warm'
                  }`}
                >
                  <span className="truncate">{tr(lang, 'Pick & Drop · Share', 'پک اینڈ ڈراپ و شیئرنگ')}</span>
                  {sharedRequestsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-black ${
                        ridesSection === 'requests'
                          ? 'bg-ds-obsidian text-ds-gold-bright'
                          : 'bg-[#FFF3CC] text-ds-gold-dark'
                      }`}
                    >
                      {sharedRequestsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setRidesSection('trips')}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
                    ridesSection === 'trips'
                      ? 'bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text shadow-sm'
                      : 'text-zinc-600 hover:text-ds-text hover:bg-ds-surface-warm'
                  }`}
                >
                  <span className="truncate">{tr(lang, 'My Trips & Schedule', 'میری ٹرپس و شیڈول')}</span>
                  {activeTripsCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-black ${
                        ridesSection === 'trips'
                          ? 'bg-ds-obsidian text-ds-gold-bright'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {activeTripsCount}
                    </span>
                  )}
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
                  isBusy={serverBusy || activeTripsCount > 0}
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
                  activeInstantTrips={safeTrips.filter(
                    (tItem) =>
                      tItem.booking_mode === 'go_now' &&
                      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
                  )}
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
                      playRideBell(next, Math.max(5000, adminRingSec * 1000));
                    }
                  }}
                  onTestBell={() => playRideBell(bellSound === 'muted' ? 'classic_bell' : bellSound, Math.max(5000, adminRingSec * 1000))}
                  incomingRideNotice={incomingRideNotice}
                  onDismissIncomingNotice={() => setIncomingRideNotice(null)}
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
                  trips={safeTrips}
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
                  initialTab={tripsInitialTab}
                  gpsSharing={gpsSharing}
                  onToggleGpsSharing={() => setGpsSharing((v) => !v)}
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
              onOpenNotifications={() => setTab('notifications')}
              onOpenSupport={() => setTab('support')}
              onOpenDocsTab={() => setTab('documents')}
              onOpenVehicleTab={() => setTab('vehicle')}
              onOpenRoutesTab={() => setTab('routes')}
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
              onLogout={handleLogout}
            />
          )}
        </main>
      </div>

      {/* Mobile Bright Golden & White Bottom Navigation Dock */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 h-16 pb-safe border-t transition-colors bg-white/95 backdrop-blur-md border-ds-gold/40 text-ds-text shadow-[0_-4px_16px_rgba(212,160,23,0.12)]">
        {(
          [
            { kind: 'tab', id: 'requests' as PartnerTab, label: tr(lang, 'Home', 'ہوم'), icon: Home, badge: safeRequests.length || undefined },
            { kind: 'tab', id: 'trips' as PartnerTab, label: tr(lang, 'Rides', 'رائیڈز'), icon: Navigation, badge: activeTripsCount || undefined },
            { kind: 'scanner', id: 'scanner', label: tr(lang, 'Scanner', 'سکینر'), icon: ScanQrCode },
            { kind: 'tab', id: 'wallet' as PartnerTab, label: tr(lang, 'Wallet', 'والیٹ'), icon: WalletIcon },
            { kind: 'tab', id: 'profile' as PartnerTab, label: tr(lang, 'Profile', 'پروفائل'), icon: UserIcon },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          if (item.kind === 'scanner') {
            return (
              <button
                key="scanner"
                type="button"
                onClick={() => setQrScannerOpen(true)}
                aria-label={tr(lang, 'QR Scanner', 'کیو آر سکینر')}
                className={`relative w-full h-full flex flex-col items-center justify-center gap-0.5 text-ds-2xs transition-colors active:scale-95 ${
                  qrScannerOpen
                    ? 'text-ds-gold-deep font-extrabold'
                    : 'text-zinc-500 font-semibold hover:text-ds-text'
                }`}
              >
                {qrScannerOpen && (
                  <span className="absolute top-0 w-8 h-0.5 rounded-full bg-ds-gold shadow-[0_0_8px_rgba(212,160,23,0.8)]" />
                )}
                <div className="relative flex items-center justify-center">
                  <Icon className="w-[1.125rem] h-[1.125rem]" />
                </div>
                <span>{item.label}</span>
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
                  setRidesSection('trips');
                }
                setTab(item.id);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-ds-2xs transition-colors ${
                active
                  ? 'text-ds-gold-deep font-extrabold'
                  : 'text-zinc-500 font-semibold hover:text-ds-text'
              }`}
            >
              {active && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-ds-gold shadow-[0_0_8px_rgba(212,160,23,0.8)]" />
              )}
              <div className="relative">
                <Icon className="w-[1.125rem] h-[1.125rem]" />
                {'badge' in item && item.badge ? (
                  <span className="absolute -top-1.5 -right-2 min-w-[0.875rem] h-[0.875rem] px-0.5 rounded-full bg-ds-gold text-ds-text text-ds-3xs font-black flex items-center justify-center">
                    {item.badge}
                  </span>
                ) : null}
              </div>
              <span>{item.label}</span>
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
        showFloatingOnMobile={false}
        onExecuteLiveTool={handleExecutePartnerTool}
        liveDispatchAlert={liveDispatchAlert}
        liveContextSummary={partnerLiveContextSummary}
      />
    </div>
  );
};
