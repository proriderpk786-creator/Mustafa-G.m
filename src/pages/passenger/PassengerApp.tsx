import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CarFront,
  ChevronRight,
  Globe,
  HelpCircle,
  Home,
  LogOut,
  MapPin,
  Moon,
  MoreVertical,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { BrandLogo, LanguageToggle, LuxuryMonogram, PWAInstallButton } from '../../components/BrandMark';
import { ProRiderAiCopilot } from '../../components/ProRiderAiCopilot';
import { ProfileThemeRowButton } from '../../components/ThemeSwitcher';
import {
  mapAvailableRideToBooking,
  useFirebase,
  type WalletTopupRequestCloud,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { t, tr } from '../../i18n/translations';
import type {
  AppNotification,
  Booking,
  DemandMapData,
  Language,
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
  isBackendOfflineError,
  purgeNonMatchingRoleStorage,
  resolveStorageUid,
  setRoleToken,
  setStoredRoleUser,
  useRoleWebSocket,
} from '../../utils/api';
import {
  getSavedRideBellSound,
  playRideBell,
  RIDE_BELL_OPTIONS,
  saveRideBellSound,
  sendRideBrowserNotification,
  type RideBellSoundId,
} from '../../utils/rideBell';
import { PassengerAuth } from './PassengerAuth';
import { PassengerBookingFlow } from './PassengerBookingFlow';
import {
  isActiveBookingStatus,
  isPendingBookingStatus,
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
    const key = getLocalPassengerBookingsKey(uid);
    const raw = localStorage.getItem(key);
    const existing = raw ? (JSON.parse(raw) as Booking[]) : [];
    const filtered = (Array.isArray(existing) ? existing : []).filter((item) => item?.id !== booking.id);
    localStorage.setItem(key, JSON.stringify([booking, ...filtered].slice(0, 50)));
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
  const { isDark, setThemeId } = useTheme();
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const {
    firebaseUser,
    authReady,
    myPassengerRides,
    ridesSyncReady,
    myWalletCloud,
    myTopupRequestsCloud,
    publishAvailableRide,
    signOutFirebase,
  } = useFirebase();
  const [token, setToken] = useState<string | null>(() => getRoleToken('passenger'));
  const [user, setUser] = useState<User | null>(() => getStoredRoleUser<User>('passenger'));
  const [tab, setTab] = useState<PassengerTab>('home');
  const [bookingsSubTab, setBookingsSubTab] = useState<'pending' | 'active' | 'completed' | undefined>(undefined);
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
  const [bellSound, setBellSound] = useState<RideBellSoundId>(() => getSavedRideBellSound('passenger'));
  const [bellMenuOpen, setBellMenuOpen] = useState(false);
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;
  const bellMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const activeStorageUidRef = useRef<string | null>(initialStorageUid);
  const republishedIdsRef = useRef<Set<string>>(new Set());

  const activeStorageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);

  // Enforce strict UID consistency & purge non-matching localStorage/memory state
  useEffect(() => {
    if (!authReady) return;
    if (
      token &&
      user?.firebase_uid &&
      ((token.startsWith('pr_fb_') && !firebaseUser) ||
        (firebaseUser && firebaseUser.uid !== user.firebase_uid))
    ) {
      const staleUid = resolveStorageUid(user.firebase_uid, user.id);
      setRoleToken('passenger', null, staleUid);
      setStoredRoleUser('passenger', null, staleUid);
      setToken(null);
      setUser(null);
      setBookings([]);
      setWallet({ balancePkr: 0, totalPaymentsPkr: 0, outstandingPkr: 0, transactions: [] });
      setNotifications([]);
      setTickets([]);
      setLivePartnerLocations({});
      activeStorageUidRef.current = null;
      return;
    }

    if (activeStorageUid) {
      purgePassengerNonMatchingState(activeStorageUid, [user?.id]);
      if (activeStorageUidRef.current && activeStorageUidRef.current !== activeStorageUid) {
        setBookings(readLocalPassengerBookings(activeStorageUid, [user?.id]));
        setWallet({ balancePkr: 0, totalPaymentsPkr: 0, outstandingPkr: 0, transactions: [] });
        setNotifications([]);
        setTickets([]);
        setLivePartnerLocations({});
      }
      activeStorageUidRef.current = activeStorageUid;
    }
  }, [authReady, firebaseUser?.uid, user?.firebase_uid, user?.id, token, activeStorageUid]);

  const handleChangeBellSound = useCallback((next: RideBellSoundId) => {
    setBellSound(next);
    saveRideBellSound(next, 'passenger');
    if (next !== 'muted') {
      playRideBell(next);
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

  const loadAll = useCallback(async () => {
    if (!token) return;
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
        if (b?.id && b.id.startsWith('BK-')) mergedMap.set(b.id, b);
      }
      for (const b of serverList) {
        if (b?.id) mergedMap.set(b.id, b);
      }
      for (const cb of cloudMapped) {
        if (cb?.id) {
          const existing = mergedMap.get(cb.id);
          mergedMap.set(cb.id, existing ? { ...existing, ...cb } : cb);
        }
      }
      const combined = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );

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
            !prevConfirmedIds.has(b.id)
        );
        if (newlyConfirmedBooking) {
          playRideBell(bellSoundRef.current);
          sendRideBrowserNotification(
            tr(lang, 'Ride Confirmed & Active!', 'آپ کی رائیڈ کنفرم ہو کر ایکٹیو ہو گئی!'),
            `${newlyConfirmedBooking.pickup_address} → ${newlyConfirmedBooking.dropoff_address}`
          );
        }
        return combined;
      });
    } else if (
      bkErr &&
      (isBackendOfflineError(bkErr) || token.startsWith('pr_fb_'))
    ) {
      setBookings(() => {
        const local = readLocalPassengerBookings(storageUid, [activeUserId]);
        const mergedMap = new Map<string, Booking>();
        for (const b of local) {
          if (b?.id) mergedMap.set(b.id, b);
        }
        for (const cb of cloudMapped) {
          if (cb?.id) {
            const existing = mergedMap.get(cb.id);
            mergedMap.set(cb.id, existing ? { ...existing, ...cb } : cb);
          }
        }
        return Array.from(mergedMap.values()).sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      });
      setUser((prev) => prev || getStoredRoleUser<User>('passenger', storageUid));
    } else if (
      !token.startsWith('pr_fb_') &&
      bkErr instanceof ApiRequestError &&
      (bkErr.status === 401 || bkErr.status === 403)
    ) {
      setRoleToken('passenger', null);
      setToken(null);
      setUser(null);
      return;
    } else if (
      !token.startsWith('pr_fb_') &&
      meErr instanceof ApiRequestError &&
      (meErr.status === 401 || meErr.status === 403) &&
      bkRes.status !== 'fulfilled'
    ) {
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
    loadDemand,
    lang,
    user?.id,
    user?.firebase_uid,
    firebaseUser?.uid,
    myPassengerRides,
    myWalletCloud,
    myTopupRequestsCloud,
  ]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Real-time cloud sync when partner accepts or progresses a ride in Firestore
  useEffect(() => {
    if (!token || !Array.isArray(myPassengerRides) || myPassengerRides.length === 0) return;
    const cloudMapped = myPassengerRides.map(mapAvailableRideToBooking);
    const storageUid = resolveStorageUid(firebaseUser?.uid || user?.firebase_uid, user?.id);
    for (const cb of cloudMapped) {
      if (storageUid) saveLocalPassengerBooking(cb, storageUid);
    }
    setBookings((prev) => {
      const prevList = Array.isArray(prev) ? prev : [];
      const prevConfirmedIds = new Set(
        prevList.filter((b) => isActiveBookingStatus(b.status)).map((b) => b.id)
      );
      const map = new Map<string, Booking>();
      for (const b of prevList) {
        if (b?.id) map.set(b.id, b);
      }
      for (const cb of cloudMapped) {
        if (!cb?.id) continue;
        const existing = map.get(cb.id);
        map.set(cb.id, existing ? { ...existing, ...cb } : cb);
      }
      const next = Array.from(map.values()).sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      const newlyConfirmed = next.find(
        (b) => isActiveBookingStatus(b.status) && prevList.length > 0 && !prevConfirmedIds.has(b.id)
      );
      if (newlyConfirmed) {
        playRideBell(bellSoundRef.current);
        sendRideBrowserNotification(
          tr(lang, 'Ride Confirmed & Active!', 'آپ کی رائیڈ کنفرم ہو کر ایکٹیو ہو گئی!'),
          `${newlyConfirmed.pickup_address} → ${newlyConfirmed.dropoff_address}`
        );
      }
      return next;
    });
  }, [myPassengerRides, token, firebaseUser?.uid, user?.firebase_uid, user?.id, lang]);

  // Auto-republish queued local open bookings to Firestore once verified Firebase auth & listener are ready
  useEffect(() => {
    if (!token || !authReady || !firebaseUser?.emailVerified || !ridesSyncReady) return;
    const storageUid = resolveStorageUid(firebaseUser.uid, user?.id);
    const localList = readLocalPassengerBookings(storageUid, [user?.id]);
    const cloudIds = new Set((myPassengerRides || []).map((r) => r.id));

    const queued = localList.filter(
      (b) =>
        b?.id &&
        b.id.startsWith('BK-') &&
        ['searching', 'negotiating'].includes(b.status) &&
        !cloudIds.has(b.id) &&
        !republishedIdsRef.current.has(b.id)
    );
    if (queued.length === 0) return;

    queued.forEach((b) => republishedIdsRef.current.add(b.id));
    void Promise.allSettled(
      queued.map((b) =>
        publishAvailableRide({
          ...b,
          passenger_name: b.passenger_name || user?.full_name,
          passenger_phone: b.passenger_phone || user?.phone,
        })
      )
    );
  }, [
    token,
    authReady,
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    ridesSyncReady,
    myPassengerRides,
    user?.id,
    user?.full_name,
    user?.phone,
    publishAvailableRide,
  ]);

  // Real-time cloud sync for Passenger Wallet balance & top-up request statuses
  useEffect(() => {
    if (!token || !authReady || !firebaseUser || !firebaseUser.emailVerified) return;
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
  }, [token, authReady, firebaseUser?.uid, firebaseUser?.emailVerified, myWalletCloud, myTopupRequestsCloud]);

  useEffect(() => {
    if (!token) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 15000);
    const onFocus = () => void loadAll();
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
    if (!bellMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (bellMenuWrapRef.current && !bellMenuWrapRef.current.contains(e.target as Node)) {
        setBellMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [bellMenuOpen]);

  useRoleWebSocket('passenger', token, (event, data) => {
    if (event === 'config:updated') {
      window.dispatchEvent(new Event('pr:refresh-config'));
    } else if (event === 'partner:location' && data?.bookingId) {
      setLivePartnerLocations((prev) => ({
        ...prev,
        [data.bookingId]: { lat: data.lat, lng: data.lng },
      }));
    } else if (
      ['booking:offer', 'booking:updated', 'notification:new'].includes(event)
    ) {
      if (event === 'booking:offer' || event === 'booking:updated') {
        playRideBell(bellSoundRef.current);
        if (event === 'booking:updated' && data?.status === 'confirmed') {
          sendRideBrowserNotification(
            tr(lang, 'Booking Confirmed!', 'بُکنگ کنفرم ہو گئی!'),
            tr(lang, 'Your ride is now in Active bookings.', 'آپ کی رائیڈ اب ایکٹیو بکنگز میں شامل ہو گئی ہے۔')
          );
        }
      }
      void loadAll();
    }
  });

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
    setRoleToken('passenger', null, staleUid);
    setStoredRoleUser('passenger', null, staleUid);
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

  if (!token || !user) {
    return (
      <PassengerAuth
        lang={lang}
        onChangeLang={onChangeLang}
        onAuthenticated={(tk, u) => {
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
        }}
        onBackWelcome={() => onNavigate('/')}
      />
    );
  }

  const safeNotifications = Array.isArray(notifications) ? notifications : [];
  const safeBookings = Array.isArray(bookings) ? bookings : [];
  const unreadCount = safeNotifications.filter((n) => n.is_read === 0).length;
  const openBookingsCount = safeBookings.filter(
    (b) => isPendingBookingStatus(b.status) || isActiveBookingStatus(b.status)
  ).length;

  const navItems: Array<{ id: PassengerTab; label: string; icon: any; badge?: number }> = [
    { id: 'home', label: t(lang, 'home'), icon: Home },
    { id: 'bookings', label: t(lang, 'myBookings'), icon: CarFront, badge: openBookingsCount || undefined },
    { id: 'wallet', label: t(lang, 'wallet'), icon: WalletIcon },
    { id: 'notifications', label: t(lang, 'notifications'), icon: Bell, badge: unreadCount || undefined },
    { id: 'support', label: t(lang, 'support'), icon: HelpCircle },
    { id: 'profile', label: t(lang, 'profile'), icon: UserIcon },
  ];

  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className={`min-h-screen flex flex-col md:flex-row transition-colors ${isDark ? 'bg-[#09090C] text-[#F8FAFC]' : 'bg-[#FBF9F5] text-[#0D0D10]'}`}>
      {/* Desktop Obsidian Black Sidebar — Strictly Passenger Navigation Only */}
      <aside className="hidden md:flex md:w-64 bg-[#0D0D10] text-white flex-col justify-between p-5 shrink-0 sticky top-0 h-screen">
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
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#D4A017] text-[#0D0D10] font-bold'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-red-600 text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-zinc-800">
          <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800">
            <p className="text-xs font-bold text-[#D4A017]">
              {tr(lang, 'Passenger Account', 'مسافر اکاؤنٹ')}
            </p>
            <p className="text-xs text-zinc-300 truncate mt-0.5">{user.full_name}</p>
            <p className="text-[11px] text-zinc-500 font-mono">{user.city}</p>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
            className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900"
          >
            <ShieldCheck className="w-4 h-4 text-[#D4A017]" />
            {lang === 'ur' ? 'ایپ پرمیشنز' : 'App Permissions'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900"
          >
            <LogOut className="w-4 h-4" />
            {t(lang, 'logout')}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 ${tab === 'home' ? 'pb-14 md:pb-0' : 'pb-20 md:pb-6'}`}>
        <header className={`sticky top-0 z-20 px-3.5 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2 border-b transition-colors ${
          isDark
            ? 'bg-[#09090C]/95 backdrop-blur border-[#D4A017]/20 text-white'
            : 'bg-[#FDFBF7]/95 backdrop-blur border-[#D4A017]/30 text-[#0D0D10]'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0 shrink">
            {/* Luxury Monogram on Mobile (Matching Screenshots) */}
            <div className="md:hidden flex items-center gap-2 min-w-0">
              <LuxuryMonogram size="sm" dark={isDark} />
              {tab !== 'home' && (
                <span className="font-serif font-bold text-sm tracking-wide truncate">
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
              )}
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <MapPin className="w-3.5 h-3.5 text-[#D4A017]" />
              <span>{user.city}, {tr(lang, 'Pakistan', 'پاکستان')}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* AI Copilot trigger */}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-ai-copilot'))}
              aria-label={tr(lang, 'Open AI Voice & Concierge', 'اے آئی وائس اور مددگار کھولیں')}
              className={`inline-flex items-center gap-1 pl-1 pr-2 py-1 rounded-xl text-[11px] font-bold border transition-all active:scale-95 whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-gradient-to-r from-[#15151A] to-[#231B07] text-white border-[#D4A017]/80 hover:border-[#F4C430]'
                  : 'bg-[#FFFDF9] text-[#0D0D10] border-[#D4A017] hover:shadow-xs'
              }`}
            >
              <span className="w-4 h-4 rounded-md bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0">
                <Sparkles className="w-2.5 h-2.5" />
              </span>
              <span className="tracking-wide text-[10px]">{tr(lang, 'AI', 'اے آئی')}</span>
            </button>

            {/* In-App Notification Bell */}
            <div ref={bellMenuWrapRef} className="relative">
              <button
                type="button"
                onClick={() => setBellMenuOpen((v) => !v)}
                aria-label={tr(lang, 'Notification Bell', 'نوٹیفکیشن بیل')}
                className={`relative p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border transition-colors inline-flex items-center gap-1 ${
                  isDark
                    ? 'border-zinc-800 bg-[#121217] text-zinc-300 hover:border-[#D4A017]'
                    : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
                }`}
              >
                {bellSound === 'muted' ? (
                  <VolumeX className="w-4 h-4 text-zinc-500" />
                ) : (
                  <Bell className="w-4 h-4 text-[#D4A017]" />
                )}
                {unreadCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {bellMenuOpen && (
                <div className="fixed inset-x-3 top-14 sm:inset-x-auto sm:top-auto sm:mt-2 sm:absolute sm:right-0 rtl:sm:right-auto rtl:sm:left-0 sm:w-72 rounded-2xl border-2 border-[#D4A017] bg-[#121217] text-white shadow-2xl p-3.5 space-y-3 z-50 text-start">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#F4C430]">
                      {tr(lang, 'In-App Bell & Permissions', 'بیل اور ایپ پرمیشنز')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBellMenuOpen(false)}
                      className="text-zinc-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {RIDE_BELL_OPTIONS.map((opt) => {
                      const active = bellSound === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleChangeBellSound(opt.id)}
                          className={`w-full px-2.5 py-2 rounded-xl border text-left transition-colors ${
                            active
                              ? 'bg-[#2A2312] border-[#D4A017] text-[#F4C430]'
                              : 'bg-[#181820] border-zinc-800 text-zinc-300 hover:bg-[#202028]'
                          }`}
                        >
                          <div className="text-[11px] font-bold">{lang === 'ur' ? opt.labelUr : opt.labelEn}</div>
                          <div className={`text-[10px] ${active ? 'text-zinc-300' : 'text-zinc-500'}`}>
                            {opt.descriptionEn}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => playRideBell(bellSound === 'muted' ? 'soft_gold' : bellSound)}
                      className="py-2 rounded-xl bg-[#D4A017] text-[#0D0D10] text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-[#EAB308]"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {tr(lang, 'Test Bell', 'بیل ٹیسٹ')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBellMenuOpen(false);
                        window.dispatchEvent(new CustomEvent('open-prorider-permissions'));
                      }}
                      className="py-2 rounded-xl border border-zinc-700 bg-[#181820] text-zinc-200 text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-zinc-800"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#D4A017]" />
                      {tr(lang, 'Permissions', 'پرمیشنز')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setBellMenuOpen(false);
                      setTab('notifications');
                    }}
                    className="w-full py-2 rounded-xl bg-[#D4A017] text-[#0D0D10] text-[11px] font-bold hover:bg-[#E5B83B]"
                  >
                    {tr(lang, `Open Notifications (${unreadCount} unread)`, `نوٹیفکیشنز کھولیں (${unreadCount})`)}
                  </button>
                </div>
              )}
            </div>

            {/* Desktop-only theme and language controls */}
            <div className="hidden sm:flex items-center gap-1.5">
              <ProfileThemeRowButton lang={lang} dark={isDark} headerCompact />
              <LanguageToggle lang={lang} onChange={onChangeLang} dark={isDark} />
            </div>

            {/* 3-Dots Menu Button (Matching MODEL 1 & MODEL 2 Top Right ⋮) */}
            <button
              type="button"
              onClick={() => setQuickMenuOpen(true)}
              aria-label={tr(lang, 'Quick Menu', 'کوئیک مینو')}
              className={`p-1.5 rounded-xl border transition-colors inline-flex items-center justify-center ${
                isDark
                  ? 'border-zinc-800 bg-[#121217] text-zinc-300 hover:border-[#D4A017] hover:text-[#F4C430]'
                  : 'border-[#E5DECD] bg-white text-zinc-700 hover:border-[#D4A017] hover:text-[#B8860B]'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {/* Desktop User profile badge */}
            <button
              type="button"
              onClick={() => setTab('profile')}
              aria-label={t(lang, 'profile')}
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 ${
                isDark
                  ? 'bg-[#121217] text-white border-zinc-800 hover:border-[#D4A017]'
                  : 'bg-white text-[#0D0D10] border-[#E5DECD] hover:border-[#D4A017]'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 text-[#D4A017]" />
              <span className="max-w-[110px] truncate">{user.full_name}</span>
            </button>
          </div>
        </header>

        {/* Quick Menu Slide-Over Drawer (Matching Screenshots 4 & 5) */}
        {quickMenuOpen && (
          <div className="fixed inset-0 z-50 flex justify-end animate-in fade-in duration-200">
            <div
              onClick={() => setQuickMenuOpen(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <div
              className={`relative w-72 sm:w-80 h-full p-5 flex flex-col justify-between shadow-2xl border-l z-10 transition-transform ${
                isDark ? 'bg-[#0D0D10] border-[#D4A017]/30 text-white' : 'bg-[#FFFDF9] border-[#D4A017]/40 text-[#0D0D10]'
              }`}
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
                  <div className="flex items-center gap-2.5">
                    <LuxuryMonogram size="sm" dark={isDark} />
                    <div>
                      <div className="font-serif font-bold text-sm tracking-wide text-[#F4C430]">PRO RIDER</div>
                      <p className="text-[10px] text-zinc-400 truncate max-w-[160px]">{user.email || user.phone}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickMenuOpen(false)}
                    className="p-1 rounded-lg text-zinc-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setTab('notifications');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-[#D4A017]/10 transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <Bell className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                    </div>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onChangeLang(lang === 'ur' ? 'en' : 'ur');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-[#D4A017]/10 transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <Globe className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Language', 'زبان')}</span>
                    </div>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {lang === 'ur' ? 'اردو' : 'English (EN)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setThemeId(isDark ? 'classic-ivory' : 'obsidian-gold');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-[#D4A017]/10 transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      {isDark ? <Sun className="w-4 h-4 text-[#F4C430]" /> : <Moon className="w-4 h-4 text-[#0D0D10]" />}
                      <span>{tr(lang, 'Appearance / Themes', 'تھیم اور اسٹائل')}</span>
                    </div>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {isDark ? tr(lang, 'Dark · Gold', 'ڈارک گولڈ') : tr(lang, 'Cream · Gold', 'کریم گولڈ')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('open-prorider-permissions'));
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-[#D4A017]/10 transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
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
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-[#D4A017]/10 transition-colors text-xs font-semibold"
                  >
                    <div className="flex items-center gap-3">
                      <HelpCircle className="w-4 h-4 text-sky-400" />
                      <span>{tr(lang, 'Help Center & Support', 'مدد اور سپورٹ')}</span>
                    </div>
                    <ChevronRight className={`w-3.5 h-3.5 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    handleLogout();
                  }}
                  className="w-full py-2.5 rounded-xl border border-rose-500/40 bg-rose-950/20 text-rose-400 hover:bg-rose-900/30 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t(lang, 'logout')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <main className={tab === 'home' ? 'flex-1 w-full flex flex-col' : 'flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6'}>
          {tab === 'home' && (
            <PassengerBookingFlow
              lang={lang}
              config={config}
              bookings={safeBookings}
              demandData={demandData}
              passengerId={user.id}
              passengerName={user.full_name}
              passengerPhone={user.phone}
              livePartnerLocations={livePartnerLocations}
              onRefreshBookings={loadAll}
              onBookingCreated={handleBookingCreated}
              onGoToBookings={(targetTab) => {
                setBookingsSubTab(targetTab);
                setTab('bookings');
              }}
            />
          )}
          {tab === 'bookings' && (
            <PassengerBookingsView
              lang={lang}
              bookings={safeBookings}
              passengerName={user.full_name}
              initialTab={bookingsSubTab}
              onRefresh={loadAll}
              onOpenSupport={(bkId) => {
                setSupportBookingId(bkId);
                setTab('support');
              }}
            />
          )}
          {tab === 'wallet' && (
            <PassengerWalletView
              lang={lang}
              passengerName={user.full_name}
              userPhone={user.phone}
              bookings={safeBookings}
              wallet={wallet}
              onRefresh={loadAll}
            />
          )}
          {tab === 'notifications' && (
            <NotificationsView
              lang={lang}
              role="passenger"
              bellSound={bellSound}
              onChangeBellSound={handleChangeBellSound}
              notifications={safeNotifications}
              onMarkAllRead={async () => {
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
            <SupportView
              lang={lang}
              role="passenger"
              tickets={Array.isArray(tickets) ? tickets : []}
              defaultBookingId={supportBookingId}
              onRefresh={loadAll}
            />
          )}
          {tab === 'profile' && (
            <PassengerProfileView
              lang={lang}
              user={user}
              unreadNotifications={unreadCount}
              bellSound={bellSound}
              onChangeBellSound={handleChangeBellSound}
              onChangeLang={onChangeLang}
              onOpenNotifications={() => setTab('notifications')}
              onOpenRides={() => setTab('bookings')}
              onUpdated={(updated) => {
                setUser(updated);
                setStoredRoleUser('passenger', updated);
              }}
              onLogout={handleLogout}
            />
          )}
        </main>
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Bar - Matches Mockup Solid Luxury Style */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 h-16 pb-safe border-t transition-colors ${
          isDark
            ? 'bg-[#0D0D10] border-[#D4A017]/30 text-white shadow-[0_-4px_24px_rgba(0,0,0,0.7)]'
            : 'bg-[#FAF7F2] border-[#D4A017]/40 text-[#0D0D10] shadow-[0_-4px_16px_rgba(212,160,23,0.12)]'
        }`}
      >
        {[
          { id: 'home' as PassengerTab, label: tr(lang, 'Home', 'ہوم'), icon: Home },
          { id: 'bookings' as PassengerTab, label: tr(lang, 'Rides', 'رائیڈز'), icon: CarFront, badge: openBookingsCount || undefined },
          { id: 'wallet' as PassengerTab, label: tr(lang, 'Wallet', 'والیٹ'), icon: WalletIcon },
          { id: 'profile' as PassengerTab, label: tr(lang, 'Profile', 'پروفائل'), icon: UserIcon },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-all ${
                active
                  ? 'text-[#F4C430] font-bold'
                  : isDark
                  ? 'text-zinc-500 hover:text-zinc-300'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 transition-transform ${active ? 'scale-110 text-[#F4C430]' : ''}`} />
                {item.badge ? (
                  <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                    {item.badge}
                  </span>
                ) : null}
              </div>
              <span className="tracking-tight">{item.label}</span>
              {active && (
                <span className="absolute top-0 w-8 h-[2px] rounded-full bg-[#D4A017] shadow-[0_0_8px_rgba(212,160,23,0.8)]" />
              )}
            </button>
          );
        })}
      </nav>
      <ProRiderAiCopilot persona="passenger" lang={lang} />
    </div>
  );
};
