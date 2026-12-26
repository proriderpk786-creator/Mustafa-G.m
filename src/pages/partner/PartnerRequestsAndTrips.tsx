import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import { VirtualWindowList } from '../../components/VirtualList';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BellRing,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Flame,
  HelpCircle,
  Info,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Mic,
  Minus,
  MoreHorizontal,
  Navigation,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Route,
  ScanQrCode,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wallet as WalletIcon,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { DrawerSubPageContent, type DrawerPageId } from '../../components/DrawerSubScreens';
import {
  AnimatedStatusBadge,
  BOOKING_CARD_SPRING,
  bookingCardVariants,
  BookingStateShiftBanner,
  resolveBookingStageBucket,
  type BookingStageBucket,
  type BookingTransitionEvent,
} from '../../components/BookingMotion';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { MonthlyAgreementModal } from '../../components/MonthlyAgreementModal';
import { MonthlyAttendanceCalendar, resolvePackageTotalDays } from '../../components/MonthlyAttendanceCalendar';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { formatWhatsAppUrl } from '../../utils/phonePrivacy';
import { StreetMap, type MapFocusTarget } from '../../components/StreetMap';
import { SponsoredAdsSection } from '../../components/SponsoredAdsSection';
import { mapAvailableRideToBooking, useFirebase } from '../../contexts/FirebaseContext';
import { db } from '../../firebase';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatVehicleLabel, tr, trBookingStatus, trPaymentStatus, trService } from '../../i18n/translations';
import {
  apiRequest,
  getRoleToken,
  isExpressBackendKnownOffline,
  isLocalOnlySessionToken,
  isNotFoundOrOfflineError,
} from '../../utils/api';
import {
  consumePendingPartnerRideDetailsAiCommand,
  subscribePartnerRideDetailsAiCommand,
} from '../../utils/partnerAiBridge';
import {
  extractShortAreaName,
  formatShortcutDaysRange,
  formatSimpleTimeRange,
  getGoogleMapsNavigationUrl,
  getGoogleMapsPointUrl,
  getGoogleMapsRouteUrl,
  getInstantWindowInfo,
  getScheduledWindowInfo,
  isFemaleBooking,
  isInstantBookingExpired,
  isRidePurged,
  triggerExternalUrl,
} from '../../utils/bookingExpiry';
import {
  findBestRouteMatchForDriver,
  formatMatchScoreBadgeText,
  getAdminContactInfo,
  type MonthlyRouteMatch,
} from '../../utils/monthlyAutoMatcher';
import {
  getFleetCategoryShortLabel,
  isRideEligibleForPartner,
  normalizeFleetCategoryId,
  resolveInstantVehicleCommissionPct,
} from '../../utils/fleetCategory';
import { downloadBookingPdf } from '../../utils/pdfGenerator';
import { requestAppPermission } from '../../utils/permissions';
import { navigateApp, useInAppBackHandler } from '../../utils/inAppHistory';
import { playRideBell, RIDE_BELL_OPTIONS, stopRideBell, unlockRideBellAudio, type RideBellSoundId } from '../../utils/rideBell';
import { sendTestPushToSelf, subscribeBrowserWebPush } from '../../utils/webPushClient';
import { DriverDailyRouteConsole } from '../../components/DriverDailyRouteConsole';
import type { Booking, DemandMapData, DriverRoute, Language, PartnerProfile, PublicConfig, RouteResult, ServiceZone } from '../../types';

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const PASSENGER_AVATARS = [
  '/assets/avatars/av_1.webp',
  '/assets/avatars/av_2.webp',
  '/assets/avatars/av_3.webp',
  '/assets/avatars/av_4.webp',
  '/assets/avatars/av_5.webp',
  '/assets/avatars/av_6.webp',
  '/assets/avatars/av_7.webp',
  '/assets/avatars/av_8.webp',
  '/assets/avatars/av_9.webp',
  '/assets/avatars/av_10.webp',
  '/assets/avatars/av_11.webp',
  '/assets/avatars/av_12.webp',
];

function getPassengerAvatar(seed?: string): string {
  if (!seed) return PASSENGER_AVATARS[0];
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h << 5) - h + seed.charCodeAt(i);
    h |= 0;
  }
  const idx = Math.abs(h) % PASSENGER_AVATARS.length;
  return PASSENGER_AVATARS[idx];
}

type CategoryFilterKey = 'all' | 'instant' | 'pick_and_drop';

export const PartnerRequestsView: React.FC<{
  lang?: Language;
  config?: PublicConfig | null;
  approved: boolean;
  isBusy?: boolean;
  chainedRide?: Booking | null;
  onDeclineChainedRide?: (bookingId: string) => Promise<void> | void;
  partnerSelfieUrl?: string;
  partnerName?: string;
  partnerPhone?: string;
  partnerWhatsapp?: string;
  partnerEmail?: string;
  profile: PartnerProfile;
  requests: Booking[];
  activeMonthlyTrips?: Booking[];
  activeInstantTrips?: Booking[];
  callAlertEnabled?: boolean;
  driverRingDurationSec?: number;
  walletBalancePkr?: number;
  minRequiredWalletPkr?: number;
  instantCommissionPct?: number;
  demandData?: DemandMapData | null;
  zones?: ServiceZone[];
  bellSound: RideBellSoundId;
  onChangeBellSound: (sound: RideBellSoundId) => void;
  onTestBell: () => void;
  incomingRideNotice?: Booking | null;
  onDismissIncomingNotice?: () => void;
  onRefresh: () => Promise<void>;
  onGoToDocs: () => void;
  onGoToWallet?: () => void;
  onOpenScheduleTab?: () => void;
  onOpenRoutesTab?: () => void;
  onOpenVehicle?: () => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
  latestNotificationTitle?: string | null;
  feedScope?: 'instant_only' | 'shared_only' | 'all';
  homeFeedMode?: 'scheduled' | 'instant';
  onChangeHomeFeedMode?: (mode: 'scheduled' | 'instant') => void;
  scheduledCount?: number;
  instantCount?: number;
  hideDutyTopBar?: boolean;
  instantOptIn?: boolean;
  onToggleInstantOptIn?: (desired?: boolean) => Promise<void> | void;
  onToggleOnline?: (desiredOnline?: boolean) => Promise<void> | void;
  onChangeLang?: (l: Language) => void;
  onLogout?: () => void;
  onOpenQrScanner?: () => void;
  onSwitchToPassenger?: () => void;
  suppressLocalIncomingHud?: boolean;
}> = ({
  lang = 'en',
  config = null,
  approved,
  isBusy = false,
  chainedRide = null,
  onDeclineChainedRide,
  partnerSelfieUrl,
  partnerName,
  partnerPhone,
  partnerWhatsapp,
  partnerEmail,
  profile,
  requests,
  activeMonthlyTrips = [],
  activeInstantTrips = [],
  callAlertEnabled = true,
  driverRingDurationSec = 10,
  walletBalancePkr = 0,
  instantCommissionPct = 15,
  demandData = null,
  zones = [],
  bellSound,
  onChangeBellSound,
  onTestBell,
  incomingRideNotice = null,
  onDismissIncomingNotice,
  onRefresh,
  onGoToDocs,
  onGoToWallet,
  onOpenScheduleTab,
  onOpenRoutesTab,
  onOpenVehicle,
  onOpenNotifications,
  unreadNotifications = 0,
  latestNotificationTitle = null,
  feedScope = 'all',
  hideDutyTopBar = false,
  instantOptIn = true,
  onToggleInstantOptIn,
  onToggleOnline,
  onChangeLang,
  onLogout,
  onOpenQrScanner,
  onSwitchToPassenger,
  suppressLocalIncomingHud = false,
}) => {
  const { uiControls, isDark, driverHomeStyle } = useTheme();
  const hasOnRoadMonthlyTrip = activeMonthlyTrips.some((tItem) =>
    ['on_the_way', 'arrived', 'started'].includes(String(tItem.status || '').toLowerCase())
  );
  const effectivelyBusy = Boolean(isBusy || activeInstantTrips.length > 0 || hasOnRoadMonthlyTrip);
  const [detailsRequest, setDetailsRequest] = useState<Booking | null>(null);
  const [detailsCustomOfferOpen, setDetailsCustomOfferOpen] = useState(false);
  useEffect(() => {
    setDetailsCustomOfferOpen(false);
  }, [detailsRequest?.id]);
  const [activeInstantAcceptedRide, setActiveInstantAcceptedRide] = useState<Booking | null>(null);
  const [minimizedInstantTripIds, setMinimizedInstantTripIds] = useState<string[]>([]);
  const [negotiationRide, setNegotiationRide] = useState<Booking | null>(null);
  const [negotiatedFare, setNegotiatedFare] = useState<number>(500);
  const isCallAlertActive = callAlertEnabled !== false && Number(driverRingDurationSec) !== 0;
  const effectiveRingSec = !isCallAlertActive
    ? 0
    : [5, 10, 15, 20].includes(Number(driverRingDurationSec))
    ? Number(driverRingDurationSec)
    : 10;
  const [ringSecondsLeft, setRingSecondsLeft] = useState<number>(effectiveRingSec);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const ringedRideIdsRef = useRef<Set<string>>(new Set());
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;
  const [liveVoiceState, setLiveVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');

  useEffect(() => {
    const onVoiceState = (ev: Event) => {
      const next = (ev as CustomEvent<{ state?: 'idle' | 'connecting' | 'live' | 'error' }>)?.detail?.state;
      if (next) setLiveVoiceState(next);
    };
    window.addEventListener('prorider-live-voice-state', onVoiceState as EventListener);
    const pendingDetails = consumePendingPartnerRideDetailsAiCommand();
    if (pendingDetails?.booking) {
      setDetailsRequest(pendingDetails.booking);
    }
    const unsubRideDetails = subscribePartnerRideDetailsAiCommand((cmd) => {
      if (cmd?.booking) {
        setDetailsRequest(cmd.booking);
      }
    });
    return () => {
      window.removeEventListener('prorider-live-voice-state', onVoiceState as EventListener);
      unsubRideDetails();
    };
  }, []);

  const requestsRef = useRef<Booking[]>(requests);
  requestsRef.current = requests;

  // Open exact ride details modal when driver taps a notification or deep-link
  useEffect(() => {
    const openRideById = async (rawRideId?: string | null) => {
      const targetId = String(rawRideId || '').trim();
      if (!targetId) return;
      try {
        sessionStorage.removeItem('pr_pending_open_ride_id');
      } catch {
        // ignore
      }
      const inList = requestsRef.current.find((r) => r.id === targetId);
      if (inList) {
        setDetailsRequest(inList);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'available_rides', targetId));
        if (snap.exists()) {
          const mapped = mapAvailableRideToBooking(snap.data() as any);
          if (mapped && mapped.id) {
            setDetailsRequest(mapped);
            return;
          }
        }
      } catch {
        // ignore Firestore read fallback error
      }
      try {
        const apiRes = await apiRequest<{ requests?: Booking[] }>('/api/partner/requests', {
          role: 'partner',
          timeoutMs: 4500,
        });
        const match = Array.isArray(apiRes?.requests)
          ? apiRes.requests.find((r) => r.id === targetId)
          : undefined;
        if (match) {
          setDetailsRequest(match);
        }
      } catch {
        // ignore API fallback error
      }
    };

    try {
      const pendingId = sessionStorage.getItem('pr_pending_open_ride_id');
      if (pendingId) {
        void openRideById(pendingId);
      }
    } catch {
      // ignore
    }

    const onOpenRideDetails = (ev: Event) => {
      const rideId = (ev as CustomEvent<{ rideId?: string }>)?.detail?.rideId;
      if (rideId) {
        void openRideById(rideId);
      }
    };
    window.addEventListener('pr:open-partner-ride-details', onOpenRideDetails);
    return () => window.removeEventListener('pr:open-partner-ride-details', onOpenRideDetails);
  }, []);

  // Pillar 4 (Intelligent Driver Fatigue Assistant) + Masked In-App Comm in Active Ride Overlay
  const onlineStartedAtRef = useRef<number | null>(profile.is_online === 1 ? Date.now() : null);
  const [fatigueReport, setFatigueReport] = useState<{
    fatigueScore: number;
    fatigueStatus: 'alert' | 'break_recommended' | 'critical';
    breakRecommendedMin: number;
    interventionMessage: string;
  } | null>(null);
  const [fatigueLoading, setFatigueLoading] = useState(false);
  const [incomingNavMetrics, setIncomingNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);
  const [activeRideNavMetrics, setActiveRideNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);
  const [instantCommTarget, setInstantCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
    autoStartCall?: boolean;
  } | null>(null);
  const [instantSafetyBusy, setInstantSafetyBusy] = useState(false);
  const [pushPermGranted, setPushPermGranted] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return true;
    return Notification.permission === 'granted';
  });
  const [pushEnablingBusy, setPushEnablingBusy] = useState(false);

  useEffect(() => {
    const syncPerm = () => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPushPermGranted(Notification.permission === 'granted');
      }
    };
    window.addEventListener('pr:notifications-granted', syncPerm);
    window.addEventListener('pr:push-subscribed', syncPerm);
    return () => {
      window.removeEventListener('pr:notifications-granted', syncPerm);
      window.removeEventListener('pr:push-subscribed', syncPerm);
    };
  }, []);

  useEffect(() => {
    if (profile.is_online === 1) {
      if (!onlineStartedAtRef.current) onlineStartedAtRef.current = Date.now();
    } else {
      onlineStartedAtRef.current = null;
    }
  }, [profile.is_online]);

  useEffect(() => {
    const onIncomingCall = (ev: Event) => {
      const detail = (ev as CustomEvent<IncomingCallPayload>).detail;
      if (!detail?.bookingId || !activeInstantAcceptedRide || detail.bookingId !== activeInstantAcceptedRide.id) {
        return;
      }
      setInstantCommTarget({ booking: activeInstantAcceptedRide, tab: 'call', incomingOffer: detail });
    };
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    return () => window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
  }, [activeInstantAcceptedRide]);

  useEffect(() => {
    const onVoiceAccepted = (ev: Event) => {
      const ride = (ev as CustomEvent<Booking>).detail;
      if (!ride) return;
      if (ride.booking_mode === 'go_now') {
        setActiveInstantAcceptedRide(ride);
        setInstantRideStage('on_the_way');
      }
      setNegotiationRide(null);
    };
    const onVoiceSkipped = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: string }>).detail;
      if (detail?.id) {
        setLocallySkippedIds((prev) => [...prev, detail.id]);
      }
      setNegotiationRide(null);
    };
    window.addEventListener('pr:voice-partner-accepted', onVoiceAccepted as EventListener);
    window.addEventListener('pr:voice-partner-skipped', onVoiceSkipped as EventListener);
    return () => {
      window.removeEventListener('pr:voice-partner-accepted', onVoiceAccepted as EventListener);
      window.removeEventListener('pr:voice-partner-skipped', onVoiceSkipped as EventListener);
    };
  }, []);

  const handleRunFatigueCheck = async () => {
    if (fatigueLoading) return;
    setFatigueLoading(true);
    const continuousDriveMins = onlineStartedAtRef.current
      ? Math.max(5, Math.round((Date.now() - onlineStartedAtRef.current) / 60000))
      : 15;
    try {
      const res = await apiRequest<any>('/api/ai/driver-assistance', {
        method: 'POST',
        role: 'partner',
        body: {
          partnerName: profile.handle || profile.vehicle_name || 'Pro Captain',
          continuousDriveMins,
          harshEvents: 0,
          lang,
        },
      });
      setFatigueReport(res);
      if (res?.fatigueStatus && res.fatigueStatus !== 'alert') {
        toast.warning(res.interventionMessage || tr(lang, 'Rest break recommended.', 'آرام کا وقفہ تجویز کیا گیا ہے۔'));
      } else {
        toast.success(res?.interventionMessage || tr(lang, 'Stamina looks strong — safe driving!', 'تھکن چیک مکمل: آپ کی ڈرائیونگ بالکل ٹھیک ہے۔'));
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Driver fatigue monitor unavailable.', 'ڈرائیور تھکن مانیٹر دستیاب نہیں ہے۔'));
    } finally {
      setFatigueLoading(false);
    }
  };

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (suppressLocalIncomingHud) return;
    const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;
    if (
      isCallAlertActive &&
      effectiveRingSec > 0 &&
      !effectivelyBusy &&
      profile.is_online === 1 &&
      instantOptIn &&
      incomingRideNotice &&
      incomingRideNotice.booking_mode === 'go_now' &&
      (broadcastAllRides ||
        isRideEligibleForPartner({
          bookingMode: incomingRideNotice.booking_mode,
          serviceType: incomingRideNotice.service_type,
          rideCategoryId: incomingRideNotice.vehicle_category_id,
          rideCategoryName: incomingRideNotice.vehicle_category_name,
          partnerCategoryId: profile.vehicle_category_id,
          partnerVehicleName: profile.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: profile.accept_lower_categories !== 0,
        })) &&
      !isInstantBookingExpired(incomingRideNotice) &&
      !ringedRideIdsRef.current.has(incomingRideNotice.id) &&
      (!negotiationRide || negotiationRide.id !== incomingRideNotice.id)
    ) {
      setNegotiationRide(incomingRideNotice);
      setNegotiatedFare(incomingRideNotice.proposed_fare_pkr || 500);
      setRingSecondsLeft(effectiveRingSec);
    }
  }, [
    isCallAlertActive,
    effectivelyBusy,
    incomingRideNotice?.id,
    profile.is_online,
    profile.vehicle_category_id,
    profile.vehicle_name,
    profile.accept_lower_categories,
    instantOptIn,
    effectiveRingSec,
    uiControls?.broadcastAllRidesToAllDrivers,
  ]);

  // Dismiss incoming call overlay if expired, taken, busy, or (when broadcast is OFF) vehicle category mismatches
  useEffect(() => {
    if (!negotiationRide) return;
    const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;
    const categoryMatches =
      broadcastAllRides ||
      isRideEligibleForPartner({
        bookingMode: negotiationRide.booking_mode,
        serviceType: negotiationRide.service_type,
        rideCategoryId: negotiationRide.vehicle_category_id,
        rideCategoryName: negotiationRide.vehicle_category_name,
        partnerCategoryId: profile.vehicle_category_id,
        partnerVehicleName: profile.vehicle_name,
        allowUncategorizedForOpenPickAndDrop: true,
        partnerAcceptLowerCategories: profile.accept_lower_categories !== 0,
      });
    if (
      !isCallAlertActive ||
      effectivelyBusy ||
      profile.is_online !== 1 ||
      !instantOptIn ||
      !categoryMatches ||
      isInstantBookingExpired(negotiationRide, nowMs) ||
      (incomingRideNotice && incomingRideNotice.partner_id)
    ) {
      setNegotiationRide(null);
      onDismissIncomingNotice?.();
    }
  }, [
    isCallAlertActive,
    effectivelyBusy,
    negotiationRide?.id,
    profile.is_online,
    profile.vehicle_category_id,
    profile.vehicle_name,
    instantOptIn,
    nowMs,
    incomingRideNotice,
    onDismissIncomingNotice,
    uiControls?.broadcastAllRidesToAllDrivers,
  ]);

  // Configurable incoming call notification duration (default 10s; admin ON/OFF + 5s/10s/15s/20s)
  useEffect(() => {
    if (suppressLocalIncomingHud || !isCallAlertActive || effectiveRingSec <= 0 || effectivelyBusy || !negotiationRide || profile.is_online !== 1 || !instantOptIn) return;
    const activeRideId = negotiationRide.id;
    const durationSec = effectiveRingSec;
    setRingSecondsLeft(durationSec);
    if (bellSoundRef.current !== 'muted') {
      playRideBell(bellSoundRef.current, durationSec * 1000);
    }
    const vibTimer =
      durationSec > 5 && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
        ? window.setInterval(() => {
            try {
              navigator.vibrate([320, 140, 320, 140, 320]);
            } catch {
              // ignore vibrate restrictions
            }
          }, 4200)
        : null;

    const secTimer = window.setInterval(() => {
      setRingSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    const stopRingTimeout = window.setTimeout(() => {
      if (vibTimer !== null) window.clearInterval(vibTimer);
      window.clearInterval(secTimer);
      stopRideBell();
      ringedRideIdsRef.current.add(activeRideId);
      setNegotiationRide((curr) => (curr?.id === activeRideId ? null : curr));
      onDismissIncomingNotice?.();
    }, durationSec * 1000);

    return () => {
      if (vibTimer !== null) window.clearInterval(vibTimer);
      window.clearInterval(secTimer);
      window.clearTimeout(stopRingTimeout);
      stopRideBell();
    };
  }, [isCallAlertActive, effectivelyBusy, negotiationRide?.id, profile.is_online, instantOptIn, effectiveRingSec, onDismissIncomingNotice]);

  useEffect(() => {
    if (negotiationRide && (!incomingRideNotice || incomingRideNotice.id !== negotiationRide.id || incomingRideNotice.partner_id)) {
      setNegotiationRide(null);
    }
  }, [incomingRideNotice]);

  const [instantRideStage, setInstantRideStage] = useState<'on_the_way' | 'arrived' | 'started' | 'completed'>('on_the_way');
  const [instantRating, setInstantRating] = useState<number>(5);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [heatmapModalOpen, setHeatmapModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [driverDrawerPage, setDriverDrawerPage] = useState<DrawerPageId>('main');
  const [previewRoute, setPreviewRoute] = useState<RouteResult | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const toast = useToast();
  const proDrawerSwipeYRef = useRef<number | null>(null);
  const proDrawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (menuOpen && proDrawerRef.current) {
      proDrawerRef.current.scrollTop = 0;
    }
  }, [menuOpen, driverDrawerPage]);

  useInAppBackHandler(menuOpen, () => {
    if (driverDrawerPage !== 'main') {
      setDriverDrawerPage(driverDrawerPage === 'bell' ? 'settings' : 'main');
    } else {
      setMenuOpen(false);
      setDriverDrawerPage('main');
    }
  });

  useInAppBackHandler(heatmapModalOpen, () => {
    setHeatmapModalOpen(false);
  });

  useInAppBackHandler(Boolean(detailsRequest), () => {
    setDetailsRequest(null);
  });

  useInAppBackHandler(Boolean(activeInstantAcceptedRide), () => {
    if (activeInstantAcceptedRide) {
      const tripId = activeInstantAcceptedRide.id;
      setMinimizedInstantTripIds((prev) => (prev.includes(tripId) ? prev : [...prev, tripId]));
      setActiveInstantAcceptedRide(null);
    }
  });

  useInAppBackHandler(Boolean(negotiationRide), () => {
    if (negotiationRide) {
      stopRideBell();
      ringedRideIdsRef.current.add(negotiationRide.id);
      setNegotiationRide(null);
      onDismissIncomingNotice?.();
    }
  });
  const {
    firebaseUser,
    driverRoutes,
    acceptAvailableRideInFirestore,
    applyToMonthlyRideInFirestore,
    submitInstantOfferInFirestore,
    updateAvailableRideStatusInFirestore,
    cancelAvailableRideInFirestore,
    updateOnlinePartnerLocationInFirestore,
  } = useFirebase();
  const adminContact = React.useMemo(() => getAdminContactInfo(), []);
  const myPublishedRoutes = React.useMemo(() => {
    const uid = firebaseUser?.uid || '';
    const pid = profile?.user_id || '';
    return (driverRoutes || []).filter(
      (rt) => rt?.is_active !== false && (rt.partner_id === uid || rt.partner_id === pid)
    );
  }, [driverRoutes, firebaseUser?.uid, profile?.user_id]);
  const [offerDrafts, setOfferDrafts] = useState<Record<string, string>>({});
  const [sentOfferAmounts, setSentOfferAmounts] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelModalInstantRide, setCancelModalInstantRide] = useState<Booking | null>(null);
  const [locallySkippedIds, setLocallySkippedIds] = useState<string[]>([]);

  useEffect(() => {
    const onPartnerOfferSent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ bookingId?: string; amountPkr?: number }>).detail;
      if (detail?.bookingId && Number(detail.amountPkr) > 0) {
        setSentOfferAmounts((prev) => ({
          ...prev,
          [detail.bookingId!]: Math.round(Number(detail.amountPkr)),
        }));
      }
    };
    window.addEventListener('pr:partner-offer-sent', onPartnerOfferSent);
    return () => window.removeEventListener('pr:partner-offer-sent', onPartnerOfferSent);
  }, []);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey>('all');
  const [driverGps, setDriverGps] = useState<{ lat: number; lng: number } | null>(() =>
    profile.current_lat && profile.current_lng
      ? { lat: profile.current_lat, lng: profile.current_lng }
      : null
  );
  const lastActiveTripCloudPushRef = useRef<number>(0);
  const primaryActiveInstantTrip = activeInstantTrips[0] || null;

  useEffect(() => {
    if (!primaryActiveInstantTrip) {
      if (activeInstantAcceptedRide && instantRideStage !== 'completed') {
        setActiveInstantAcceptedRide(null);
      }
      return;
    }
    const mappedStage: 'on_the_way' | 'arrived' | 'started' =
      primaryActiveInstantTrip.status === 'started'
        ? 'started'
        : primaryActiveInstantTrip.status === 'arrived'
        ? 'arrived'
        : 'on_the_way';

    if (activeInstantAcceptedRide?.id === primaryActiveInstantTrip.id) {
      setActiveInstantAcceptedRide(primaryActiveInstantTrip);
      setInstantRideStage(mappedStage);
    } else if (!minimizedInstantTripIds.includes(primaryActiveInstantTrip.id)) {
      setActiveInstantAcceptedRide(primaryActiveInstantTrip);
      setInstantRideStage(mappedStage);
    }
  }, [primaryActiveInstantTrip?.id, primaryActiveInstantTrip?.status, primaryActiveInstantTrip?.agreed_fare_pkr]);

  useEffect(() => {
    if (driverGps || typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (typeof navigator.permissions?.query === 'function') {
      navigator.permissions.query({ name: 'geolocation' }).then((status) => {
        if (status.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => setDriverGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => {},
            { enableHighAccuracy: false, timeout: 6000 }
          );
        }
      }).catch(() => {});
    }
  }, [driverGps]);

  // Dismiss incoming call overlay & ride detail sheet if another driver accepts, passenger cancels, or ride is no longer searching
  useEffect(() => {
    const onRideCancelled = (ev: Event) => {
      const cancelledId = String((ev as CustomEvent<{ bookingId?: string }>).detail?.bookingId || '').trim();
      if (!cancelledId) return;
      if (negotiationRide?.id === cancelledId) {
        stopRideBell();
        setNegotiationRide(null);
        onDismissIncomingNotice?.();
      }
      if (detailsRequest?.id === cancelledId) {
        stopRideBell();
        setDetailsRequest(null);
        toast.info(tr(lang, 'Passenger cancelled this ride request.', 'مسافر نے یہ رائیڈ منسوخ کر دی ہے۔'));
      }
    };
    window.addEventListener('pr:partner-ride-cancelled', onRideCancelled);
    return () => window.removeEventListener('pr:partner-ride-cancelled', onRideCancelled);
  }, [negotiationRide?.id, detailsRequest?.id, onDismissIncomingNotice, lang, toast]);

  useEffect(() => {
    if (negotiationRide) {
      const match = requests.find((r) => r.id === negotiationRide.id);
      if (!match || match.partner_id || !['searching', 'negotiating'].includes(match.status)) {
        stopRideBell();
        setNegotiationRide(null);
        onDismissIncomingNotice?.();
      }
    }
    if (detailsRequest) {
      const match = requests.find((r) => r.id === detailsRequest.id);
      if (!match || match.partner_id || !['searching', 'negotiating'].includes(match.status)) {
        setDetailsRequest(null);
      }
    }
  }, [requests, negotiationRide?.id, detailsRequest?.id, onDismissIncomingNotice]);

  // Continually update driver GPS and push to server + Firestore during active instant trip (battery-safe throttled)
  useEffect(() => {
    if (!activeInstantAcceptedRide || typeof navigator === 'undefined' || !navigator.geolocation) return;
    let lastApiPushAt = 0;
    const pushLoc = (lat: number, lng: number, forceCloud = false) => {
      setDriverGps({ lat, lng });
      const now = Date.now();
      if (forceCloud || now - lastApiPushAt >= 6000) {
        lastApiPushAt = now;
        void apiRequest('/api/partner/location', {
          method: 'POST',
          role: 'partner',
          body: {
            lat,
            lng,
            bookingId: activeInstantAcceptedRide.id,
          },
        }).catch(() => {});
      }
      if (forceCloud || now - lastActiveTripCloudPushRef.current >= 6000) {
        lastActiveTripCloudPushRef.current = now;
        void updateOnlinePartnerLocationInFirestore({
          displayName: partnerName || firebaseUser?.displayName || 'Pro Partner',
          vehicleName: profile.vehicle_name || '',
          vehicleCategoryId: profile.vehicle_category_id || '',
          city: profile.operating_city || 'Islamabad',
          lat,
          lng,
          isOnline: true,
          instantEnabled: instantOptIn,
          isBusy: true,
        });
      }
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => pushLoc(pos.coords.latitude, pos.coords.longitude, true),
      () => {},
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 8000 }
    );
    const watchId = navigator.geolocation.watchPosition(
      (pos) => pushLoc(pos.coords.latitude, pos.coords.longitude),
      () => {},
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 12000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [activeInstantAcceptedRide?.id, partnerName, firebaseUser?.displayName, profile.vehicle_name, profile.vehicle_category_id, profile.operating_city, instantOptIn, updateOnlinePartnerLocationInFirestore]);

  useEffect(() => {
    if (!detailsRequest) {
      setPreviewRoute(null);
      return;
    }
    let cancelled = false;
    apiRequest<RouteResult>(
      `/api/map/route?fromLat=${detailsRequest.pickup_lat}&fromLng=${detailsRequest.pickup_lng}&toLat=${detailsRequest.dropoff_lat}&toLng=${detailsRequest.dropoff_lng}`
    )
      .then((res) => {
        if (!cancelled) setPreviewRoute(res);
      })
      .catch(() => {
        if (!cancelled) setPreviewRoute(null);
      });
    return () => {
      cancelled = true;
    };
  }, [detailsRequest?.id]);

  const partnerCanonicalCategory = normalizeFleetCategoryId(profile.vehicle_category_id, profile.vehicle_name);
  const partnerCategoryLabel = getFleetCategoryShortLabel(
    profile.vehicle_category_id,
    profile.vehicle_name,
    lang
  );

  const scopeFilteredSource = React.useMemo(() => {
    return requests.filter((r) => {
      if (!r?.id) return false;
      if (feedScope === 'instant_only') return r.booking_mode === 'go_now';
      if (feedScope === 'shared_only') return r.booking_mode !== 'go_now';
      return true;
    });
  }, [requests, feedScope]);

  const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;
  const visibleRequests = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Booking[] = [];
    for (const r of scopeFilteredSource) {
      if (!r?.id || seen.has(r.id) || locallySkippedIds.includes(r.id) || isRidePurged(r, nowMs)) continue;
      if (!broadcastAllRides) {
        const eligible = isRideEligibleForPartner({
          bookingMode: r.booking_mode,
          serviceType: r.service_type,
          rideCategoryId: r.vehicle_category_id,
          rideCategoryName: r.vehicle_category_name,
          partnerCategoryId: profile.vehicle_category_id,
          partnerVehicleName: profile.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: profile.accept_lower_categories !== 0,
        });
        if (!eligible) continue;
      }
      seen.add(r.id);
      list.push(r);
    }
    return list.sort((a, b) => {
      if (Boolean(a.is_priority_for_me) !== Boolean(b.is_priority_for_me)) {
        return a.is_priority_for_me ? -1 : 1;
      }
      if (partnerCanonicalCategory) {
        const aExact =
          normalizeFleetCategoryId(a.vehicle_category_id, a.vehicle_category_name) === partnerCanonicalCategory;
        const bExact =
          normalizeFleetCategoryId(b.vehicle_category_id, b.vehicle_category_name) === partnerCanonicalCategory;
        if (aExact !== bExact) return aExact ? -1 : 1;
      }
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
  }, [
    scopeFilteredSource,
    locallySkippedIds,
    nowMs,
    partnerCanonicalCategory,
    broadcastAllRides,
    profile.vehicle_category_id,
    profile.vehicle_name,
    profile.accept_lower_categories,
  ]);

  const categoryCounts = React.useMemo(() => {
    const counts = { all: 0, instant: 0, pick_and_drop: 0 };
    for (const r of visibleRequests) {
      counts.all += 1;
      if (r.booking_mode === 'go_now') counts.instant += 1;
      else counts.pick_and_drop += 1;
    }
    return counts;
  }, [visibleRequests]);

  const autoMatchByRideId = React.useMemo(() => {
    const map = new Map<string, MonthlyRouteMatch>();
    if (myPublishedRoutes.length === 0) return map;
    for (const r of visibleRequests) {
      if (r.booking_mode !== 'schedule') continue;
      const m = findBestRouteMatchForDriver(r, myPublishedRoutes);
      if (m) map.set(r.id, m);
    }
    return map;
  }, [visibleRequests, myPublishedRoutes]);

  const filteredRequests = React.useMemo(() => {
    let base: Booking[];
    if (feedScope === 'instant_only') base = visibleRequests;
    else if (categoryFilter === 'all') base = visibleRequests;
    else if (categoryFilter === 'instant') base = visibleRequests.filter((r) => r.booking_mode === 'go_now');
    else base = visibleRequests.filter((r) => r.booking_mode !== 'go_now');

    if (autoMatchByRideId.size === 0 || categoryFilter === 'instant') return base;
    return [...base].sort((a, b) => {
      if (Boolean(a.is_priority_for_me) !== Boolean(b.is_priority_for_me)) {
        return a.is_priority_for_me ? -1 : 1;
      }
      const sa = autoMatchByRideId.get(a.id)?.score ?? 0;
      const sb = autoMatchByRideId.get(b.id)?.score ?? 0;
      if (sb !== sa) return sb - sa;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
  }, [visibleRequests, categoryFilter, feedScope, autoMatchByRideId]);

  const handleAccept = async (bookingId: string, overrideFarePkr?: number) => {
    stopRideBell();
    const targetRide = requests.find((r) => r.id === bookingId) || negotiationRide || detailsRequest;
    const isMonthly = targetRide?.booking_mode === 'schedule';
    const finalFare =
      Number.isFinite(Number(overrideFarePkr)) && Number(overrideFarePkr) > 0
        ? Number(overrideFarePkr)
        : targetRide?.proposed_fare_pkr;
    // InDrive Offer-First Model: Instant (go_now) rides NEVER lock directly on driver accept.
    // Always submit a pending offer so the passenger accepts before driver enters Active Trip.
    if (targetRide?.booking_mode === 'go_now') {
      return handleCounter(bookingId, Number(finalFare || 0));
    }
    if (isMonthly && !approved) {
      toast.warning(
        lang === 'ur'
          ? 'ماہانہ رائیڈ کے لیے اپلائی کرنے کے لیے ڈاکومنٹس کی تصدیق درکار ہے۔'
          : 'Document verification is required to apply for monthly packages. Redirecting to documents...'
      );
      onGoToDocs();
      return;
    }

    const tryCloudAcceptOrApply = async (): Promise<
      'confirmed' | 'applied' | 'already_applied' | 'permission' | 'unavailable'
    > => {
      try {
        if (isMonthly) {
          const applyRes = await applyToMonthlyRideInFirestore(bookingId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerWhatsapp: partnerWhatsapp || partnerPhone || '',
            partnerEmail: partnerEmail || '',
            partnerCity: profile.operating_city || 'Islamabad',
            partnerVehicleName: profile.vehicle_name,
            partnerVehicleNumber: profile.vehicle_number,
            partnerSeatingCapacity: profile.seating_capacity || 4,
            proposedFarePkr: finalFare,
            walletBalanceSnapshotPkr: walletBalancePkr,
          });
          await submitInstantOfferInFirestore(bookingId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerVehicleName: profile.vehicle_name || '',
            partnerVehicleNumber: profile.vehicle_number || '',
            amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 500),
            proposedBasePkr: Number(targetRide?.proposed_fare_pkr || finalFare || 500),
            message: `Accepted monthly fare: Rs. ${Number(finalFare || 0).toLocaleString()}`,
          }).catch(() => ({ ok: false }));
          if (applyRes.alreadyApplied) return 'already_applied';
          if (applyRes.ok) return 'applied';
          if (applyRes.reason === 'permission') return 'permission';
          return 'unavailable';
        }
        const ok = await acceptAvailableRideInFirestore(bookingId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerVehicleName: profile.vehicle_name,
          partnerVehicleNumber: profile.vehicle_number,
          partnerSelfieUrl,
          agreedFarePkr: finalFare,
        });
        return ok ? 'confirmed' : 'unavailable';
      } catch (cloudErr: any) {
        const msg = String(cloudErr?.message || cloudErr || '').toLowerCase();
        if (msg.includes('permission') || msg.includes('insufficient')) {
          return 'permission';
        }
        return 'unavailable';
      }
    };

    setBusyId(bookingId);
    try {
      const partnerTk = getRoleToken('partner');
      if (isExpressBackendKnownOffline() || isLocalOnlySessionToken(partnerTk)) {
        const cloudStatus = await tryCloudAcceptOrApply();
        if (cloudStatus === 'confirmed') {
          toast.success(tr(lang, `Booking ${bookingId} confirmed!`, `بُکنگ ${bookingId} کنفرم ہو گئی!`));
          setDetailsRequest(null);
          onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
        if (cloudStatus === 'applied') {
          toast.success(
            tr(
              lang,
              `Sent directly to passenger for ${bookingId}! As soon as they tap Confirm, both calendars unlock.`,
              `ماہانہ رائیڈ ${bookingId} کی آفر مسافر کو بھیج دی گئی! مسافر کے 1 کلک کنفرم کرتے ہی دونوں کا کیلنڈر کھل جائے گا۔`
            )
          );
          setDetailsRequest(null);
          onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
        if (cloudStatus === 'already_applied') {
          toast.info(
            tr(
              lang,
              `You have already sent your offer for ${bookingId}. Waiting for passenger confirmation.`,
              `آپ بُکنگ ${bookingId} کے لیے پہلے ہی قبولیت بھیج چکے ہیں۔ مسافر کی تصدیق کا انتظار کریں۔`
            )
          );
          setDetailsRequest(null);
          await onRefresh();
          return;
        }
        if (cloudStatus === 'permission') {
          void onRefresh();
          toast.warning(
            tr(
              lang,
              'Your partner verification is still pending or syncing. Ask Admin to approve your documents first.',
              'آپ کی ڈرائیور تصدیق ابھی ایڈمن کے پاس پینڈنگ ہے۔ ایڈمن سے اپنے ڈاکومنٹس منظور کروائیں۔'
            )
          );
          return;
        }
      }

      const res = await apiRequest<{
        confirmed?: boolean;
        offerSent?: boolean;
        applied?: boolean;
        alreadyApplied?: boolean;
        awaitingAdminApproval?: boolean;
        commissionDeductedPkr?: number;
        availableBalancePkr?: number;
      }>(`/api/partner/requests/${bookingId}/accept`, {
        method: 'POST',
        role: 'partner',
        body: { cloudApproved: approved },
      });
      if (res.confirmed) {
        await acceptAvailableRideInFirestore(bookingId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerVehicleName: profile.vehicle_name,
          partnerVehicleNumber: profile.vehicle_number,
          partnerSelfieUrl,
          agreedFarePkr: finalFare,
        }).catch(() => false);
      } else if (res.applied || res.awaitingAdminApproval || res.offerSent) {
        await applyToMonthlyRideInFirestore(bookingId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerWhatsapp: partnerWhatsapp || partnerPhone || '',
          partnerEmail: partnerEmail || '',
          partnerCity: profile.operating_city || 'Islamabad',
          partnerVehicleName: profile.vehicle_name,
          partnerVehicleNumber: profile.vehicle_number,
          partnerSeatingCapacity: profile.seating_capacity || 4,
          proposedFarePkr: finalFare,
          walletBalanceSnapshotPkr: walletBalancePkr,
        }).catch(() => ({ ok: false }));
        if (isMonthly) {
          await submitInstantOfferInFirestore(bookingId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerVehicleName: profile.vehicle_name || '',
            partnerVehicleNumber: profile.vehicle_number || '',
            amountPkr: Number(finalFare || targetRide?.proposed_fare_pkr || 500),
            proposedBasePkr: Number(targetRide?.proposed_fare_pkr || finalFare || 500),
            message: `Accepted monthly fare: Rs. ${Number(finalFare || 0).toLocaleString()}`,
          }).catch(() => ({ ok: false }));
        }
      }
      setDetailsRequest(null);
      onDismissIncomingNotice?.();
      if (res.confirmed) {
        const effCommPct = Number(targetRide?.commission_pct ?? config?.monthlyCommissionPct ?? 10);
        const effCommPkr = Math.round((Number(finalFare || 0) * effCommPct) / 100);
        toast.success(
          effCommPct <= 0
            ? tr(
                lang,
                `Booking ${bookingId} confirmed!`,
                `رائیڈ ${bookingId} کنفرم ہو گئی!`
              )
            : tr(
                lang,
                `Booking ${bookingId} confirmed! ${effCommPct}% commission (Rs. ${effCommPkr.toLocaleString()}) applied.`,
                `رائیڈ ${bookingId} کنفرم ہو گئی! ${effCommPct}% کمیشن (Rs. ${effCommPkr.toLocaleString()}) لاگو ہوا۔`
              )
        );
      } else if (isMonthly) {
        toast.success(
          tr(
            lang,
            `Offer sent directly to passenger for ${bookingId}! Once they tap Confirm, both calendars start.`,
            `ماہانہ رائیڈ ${bookingId} کی آفر مسافر کو بھیج دی گئی! مسافر کے 1 کلک کنفرم کرنے پر دونوں کا کیلنڈر شروع ہو جائے گا۔`
          )
        );
      } else if (res.offerSent) {
        toast.success(
          tr(
            lang,
            `Offer sent to passenger for ${bookingId}! Dashboard stays free until passenger accepts.`,
            `رائیڈ ${bookingId} کی آفر مسافر کو بھیج دی گئی! منظوری تک ڈیش بورڈ فری ہے۔`
          )
        );
      } else if (res.applied || res.awaitingAdminApproval) {
        toast.success(
          tr(
            lang,
            `Offer sent to passenger for ${bookingId}! Waiting for 1-click confirmation.`,
            `ماہانہ بُکنگ ${bookingId} کی درخواست مسافر کو بھیج دی گئی ہے۔`
          )
        );
      }
      await onRefresh();
    } catch (err: any) {
      if (
        isNotFoundOrOfflineError(err) ||
        (err?.status === 409 && targetRide) ||
        (Boolean(firebaseUser) && err?.status !== 400 && err?.status !== 403)
      ) {
        const cloudStatus = await tryCloudAcceptOrApply();
        if (cloudStatus === 'confirmed') {
          toast.success(tr(lang, `Booking ${bookingId} confirmed!`, `بُکنگ ${bookingId} کنفرم ہو گئی!`));
          setDetailsRequest(null);
          onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
        if (cloudStatus === 'applied') {
          toast.success(
            tr(
              lang,
              `Application sent to Admin for ${bookingId}. Awaiting Admin approval.`,
              `ماہانہ بُکنگ ${bookingId} کے لیے آپ کی درخواست ایڈمن کو بھیج دی گئی ہے۔`
            )
          );
          setDetailsRequest(null);
          onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
        if (cloudStatus === 'already_applied') {
          toast.info(
            tr(
              lang,
              `You have already applied for ${bookingId}. Awaiting Admin approval.`,
              `آپ بُکنگ ${bookingId} کے لیے پہلے ہی درخواست جمع کروا چکے ہیں۔`
            )
          );
          setDetailsRequest(null);
          await onRefresh();
          return;
        }
        if (cloudStatus === 'permission') {
          void onRefresh();
          toast.warning(
            tr(
              lang,
              'Your partner verification is still pending or syncing. Ask Admin to approve your documents first.',
              'آپ کی ڈرائیور تصدیق ابھی ایڈمن کے پاس پینڈنگ ہے۔ ایڈمن سے اپنے ڈاکومنٹس منظور کروائیں۔'
            )
          );
          return;
        }
      }
      toast.error(err.message || tr(lang, 'Could not accept ride request.', 'رائیڈ قبول نہیں ہو سکی۔'));
      if (err?.status === 403) onGoToDocs();
    } finally {
      setBusyId(null);
    }
  };

  const handleCounter = async (bookingId: string, overrideAmount?: number) => {
    stopRideBell();
    const targetRide = requests.find((r) => r.id === bookingId) || negotiationRide || detailsRequest;
    if (targetRide?.booking_mode !== 'go_now' && !approved) {
      toast.warning(
        lang === 'ur'
          ? 'آفر بھیجنے کے لیے ڈاکومنٹس کی تصدیق ضروری ہے۔'
          : 'Document verification is required to send fare offers. Please upload your documents first.'
      );
      onGoToDocs();
      return;
    }
    const amt = Math.round(
      overrideAmount !== undefined && Number.isFinite(Number(overrideAmount))
        ? Number(overrideAmount)
        : Number(offerDrafts[bookingId])
    );
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.warning(tr(lang, 'Please enter a valid fare offer amount.', 'براہ کرم درست کرایہ رقم درج کریں۔'));
      return;
    }
    const isMonthlyTarget = targetRide?.booking_mode === 'schedule';
    const sendInstantCloudOffer = async () =>
      submitInstantOfferInFirestore(bookingId, {
        partnerName,
        partnerPhone: partnerPhone || profile.reference_phone || '',
        partnerVehicleName: profile.vehicle_name || '',
        partnerVehicleNumber: profile.vehicle_number || '',
        amountPkr: amt,
        proposedBasePkr: Number(targetRide?.proposed_fare_pkr || amt),
        message: `Counter Offer: Rs. ${amt.toLocaleString()}`,
      });
    setBusyId(bookingId);
    try {
      const partnerTk = getRoleToken('partner');
      if (isExpressBackendKnownOffline() || isLocalOnlySessionToken(partnerTk)) {
        if (isMonthlyTarget) {
          const cloudApply = await applyToMonthlyRideInFirestore(bookingId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerWhatsapp: partnerWhatsapp || partnerPhone || '',
            partnerEmail: partnerEmail || '',
            partnerCity: profile.operating_city || 'Islamabad',
            partnerVehicleName: profile.vehicle_name,
            partnerVehicleNumber: profile.vehicle_number,
            partnerSeatingCapacity: profile.seating_capacity || 4,
            proposedFarePkr: amt,
            walletBalanceSnapshotPkr: walletBalancePkr,
            note: `Counter Offer: Rs. ${amt.toLocaleString()}`,
            allowUpdate: true,
          }).catch(() => ({ ok: false }));
          if (cloudApply.ok) {
            toast.success(
              tr(
                lang,
                `Counter offer Rs. ${amt.toLocaleString()} sent to Passenger & Admin!`,
                `Rs. ${amt.toLocaleString()} کی آفر مسافر اور ایڈمن کو بھیج دی گئی!`
              )
            );
            if (detailsRequest?.id === bookingId) setDetailsRequest(null);
            if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
            await onRefresh();
            return;
          }
        } else {
          const cloudOffer = await sendInstantCloudOffer();
          if (cloudOffer.ok) {
            setSentOfferAmounts((prev) => ({ ...prev, [bookingId]: amt }));
            toast.success(
              tr(
                lang,
                `Offer of Rs. ${amt.toLocaleString()} sent to passenger! Your dashboard stays free until passenger accepts.`,
                `Rs. ${amt.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کے قبول کرنے تک آپ کا ڈیش بورڈ فری ہے۔`
              )
            );
            if (detailsRequest?.id === bookingId) setDetailsRequest(null);
            if (negotiationRide?.id === bookingId) setNegotiationRide(null);
            if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
            await onRefresh();
            return;
          }
        }
      }
      await apiRequest(`/api/partner/requests/${bookingId}/offer`, {
        method: 'POST',
        role: 'partner',
        body: { amountPkr: amt, cloudApproved: approved },
      });
      if (isMonthlyTarget) {
        await Promise.all([
          applyToMonthlyRideInFirestore(bookingId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerWhatsapp: partnerWhatsapp || partnerPhone || '',
            partnerEmail: partnerEmail || '',
            partnerCity: profile.operating_city || 'Islamabad',
            partnerVehicleName: profile.vehicle_name,
            partnerVehicleNumber: profile.vehicle_number,
            partnerSeatingCapacity: profile.seating_capacity || 4,
            proposedFarePkr: amt,
            walletBalanceSnapshotPkr: walletBalancePkr,
            note: `Counter Offer: Rs. ${amt.toLocaleString()}`,
            allowUpdate: true,
          }).catch(() => ({ ok: false })),
          sendInstantCloudOffer().catch(() => ({ ok: false })),
        ]);
      } else {
        await sendInstantCloudOffer().catch(() => ({ ok: false }));
      }
      if (!isMonthlyTarget) {
        setSentOfferAmounts((prev) => ({ ...prev, [bookingId]: amt }));
      }
      toast.success(
        isMonthlyTarget
          ? tr(
              lang,
              `Counter offer Rs. ${amt.toLocaleString()} sent to Passenger & Admin! Both can review and confirm.`,
              `Rs. ${amt.toLocaleString()} کی جوابی آفر مسافر اور ایڈمن کو بھیج دی گئی! منظوری کے بعد رائیڈ کنفرم ہو گی۔`
            )
          : tr(
              lang,
              `Offer of Rs. ${amt.toLocaleString()} sent to passenger! Your dashboard stays free until passenger accepts.`,
              `Rs. ${amt.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کے قبول کرنے تک آپ کا ڈیش بورڈ فری ہے۔`
            )
      );
      if (detailsRequest?.id === bookingId) setDetailsRequest(null);
      if (negotiationRide?.id === bookingId) setNegotiationRide(null);
      if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
      await onRefresh();
    } catch (err: any) {
      const canCloudOfferFallback =
        isNotFoundOrOfflineError(err) ||
        (Boolean(firebaseUser) && err?.status !== 400 && err?.status !== 403);
      if (canCloudOfferFallback && isMonthlyTarget) {
        const cloudApply = await applyToMonthlyRideInFirestore(bookingId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerWhatsapp: partnerWhatsapp || partnerPhone || '',
          partnerEmail: partnerEmail || '',
          partnerCity: profile.operating_city || 'Islamabad',
          partnerVehicleName: profile.vehicle_name,
          partnerVehicleNumber: profile.vehicle_number,
          partnerSeatingCapacity: profile.seating_capacity || 4,
          proposedFarePkr: amt,
          walletBalanceSnapshotPkr: walletBalancePkr,
          note: `Counter Offer: Rs. ${amt.toLocaleString()}`,
          allowUpdate: true,
        }).catch(() => ({ ok: false }));
        if (cloudApply.ok) {
          toast.success(
            tr(
              lang,
              `Counter offer Rs. ${amt.toLocaleString()} sent to Passenger & Admin!`,
              `Rs. ${amt.toLocaleString()} کی آفر مسافر اور ایڈمن کو بھیج دی گئی!`
            )
          );
          if (detailsRequest?.id === bookingId) setDetailsRequest(null);
          await onRefresh();
          return;
        }
      }
      if (canCloudOfferFallback && !isMonthlyTarget) {
        const cloudOffer = await sendInstantCloudOffer().catch(() => ({ ok: false, reason: 'error' }));
        if (cloudOffer.ok) {
          setSentOfferAmounts((prev) => ({ ...prev, [bookingId]: amt }));
          toast.success(
            tr(
              lang,
              `Offer of Rs. ${amt.toLocaleString()} sent to passenger! Your dashboard stays free until passenger accepts.`,
              `Rs. ${amt.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کے قبول کرنے تک آپ کا ڈیش بورڈ فری ہے۔`
            )
          );
          if (detailsRequest?.id === bookingId) setDetailsRequest(null);
          if (negotiationRide?.id === bookingId) setNegotiationRide(null);
          if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
      }
      if (isNotFoundOrOfflineError(err)) {
        toast.warning(
          tr(
            lang,
            'Sign in with Google or verified Email to send live fare offers across phones.',
            'دوسرے موبائل پر لائیو کرایہ آفر بھیجنے کے لیے Google یا تصدیق شدہ ای میل سے لاگ اِن کریں۔'
          )
        );
      } else {
        toast.error(err.message || tr(lang, 'Could not send fare offer.', 'آفر نہیں بھیجی جا سکی۔'));
      }
      if (err?.status === 403) onGoToDocs();
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelDecline = async (bookingId: string) => {
    stopRideBell();
    setBusyId(bookingId);
    setLocallySkippedIds((prev) => (prev.includes(bookingId) ? prev : [...prev, bookingId]));
    if (detailsRequest?.id === bookingId) setDetailsRequest(null);
    if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
    try {
      const partnerTk = getRoleToken('partner');
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(partnerTk)) {
        await apiRequest(`/api/partner/requests/${bookingId}/skip`, {
          method: 'POST',
          role: 'partner',
        });
      }
      toast.info(tr(lang, 'Ride request skipped.', 'رائیڈ کی درخواست ہٹا دی گئی۔'));
      await onRefresh();
    } catch {
      toast.info(tr(lang, 'Ride request dismissed.', 'رائیڈ کی درخواست ہٹا دی گئی۔'));
    } finally {
      setBusyId(null);
    }
  };

  const topHotspots = Array.isArray(demandData?.hotspots)
    ? demandData.hotspots.filter((h): h is NonNullable<typeof h> => Boolean(h))
    : [];
  const sortedHotspots = [...topHotspots].sort(
    (a, b) => (b.demandScore || 0) + (b.openRequests || 0) * 12 - ((a.demandScore || 0) + (a.openRequests || 0) * 12)
  );
  const hottestZone = sortedHotspots[0] || null;
  const peakHeatScore = hottestZone ? (hottestZone.demandScore || 0) + (hottestZone.openRequests || 0) * 10 : 0;

  const detailsPickupDistance =
    detailsRequest && driverGps
      ? haversineDistanceKm(driverGps.lat, driverGps.lng, detailsRequest.pickup_lat, detailsRequest.pickup_lng).toFixed(1)
      : null;

  const filterLabels: Record<CategoryFilterKey, string> = {
    all: tr(lang, 'All', 'سب'),
    instant: tr(lang, 'Go Now', 'گو ناؤ'),
    pick_and_drop: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'),
  };

  const isProExpress = driverHomeStyle === 'pro_express';

  return (
    <div className="relative flex flex-col w-full min-w-0 overflow-x-clip space-y-3 pt-0 pb-32 px-2 sm:px-4">
      {/* 1. Floating Fixed Top Command Bar: Go Now | AI Assistant | Online/Offline (Feed scrolls smoothly underneath) */}
      {!hideDutyTopBar && (
        isProExpress ? (
          <div
            dir="ltr"
            className="sticky top-2 z-30 mx-0.5 px-2 sm:px-3.5 py-2 rounded-[1.85rem] border border-[#D4A017]/50 bg-[#0B0D14]/94 backdrop-blur-2xl shadow-[0_14px_34px_rgba(0,0,0,0.52)] flex items-center justify-between gap-1.5 sm:gap-2"
          >
            {/* Left Pill: Go Now */}
            <button
              type="button"
              onClick={() => void onToggleInstantOptIn?.(!instantOptIn)}
              aria-pressed={instantOptIn}
              aria-label={instantOptIn ? tr(lang, 'Go Now Active', 'گو ناؤ آن') : tr(lang, 'Go Now Paused', 'گو ناؤ آف')}
              className={`pr-no-3d pr-no-recolor pr-pop-btn h-10 sm:h-11 px-2.5 sm:px-3.5 rounded-full inline-flex items-center justify-center gap-1 sm:gap-1.5 border cursor-pointer transition-all min-w-0 shrink-0 ${
                instantOptIn
                  ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 border-emerald-300/80 text-white shadow-[0_6px_18px_rgba(16,185,129,0.45)]'
                  : 'bg-white/[0.06] border-[#D4A017]/40 text-zinc-200 hover:border-[#F4C430]'
              }`}
            >
              <Zap className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${instantOptIn ? 'fill-white text-white' : 'text-[#F4C430]'}`} />
              <span className="text-[10.5px] sm:text-[11px] font-black tracking-tight whitespace-nowrap">
                {tr(lang, 'Go Now', 'گو ناؤ')}
              </span>
            </button>

            {/* Center Telemetry / AI Voice Pill */}
            {uiControls.aiAssistantEnabled !== false && uiControls.aiPartnerEnabled !== false ? (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
                aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس اسسٹنٹ')}
                className="pr-no-3d pr-no-recolor pr-pop-btn relative h-10 sm:h-11 px-2.5 sm:px-3.5 rounded-full bg-gradient-to-r from-[#241E0E] via-[#171923] to-[#241E0E] border border-[#F4C430]/70 text-[#F5D266] shadow-[0_6px_20px_rgba(212,160,23,0.22)] inline-flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer hover:border-[#F4C430] active:scale-[0.97] transition-all min-w-0"
              >
                <span className="w-2 h-2 rounded-full bg-[#F4C430] animate-pulse shrink-0" />
                <Mic className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                <span className="text-[10.5px] sm:text-[11px] font-black tracking-wide text-white whitespace-nowrap truncate">
                  {tr(lang, 'PRO AI', 'پرو اے آئی')}
                </span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-[#D4A017]/35 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#F4C430] animate-pulse shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-[0.12em] text-[#F5D266] truncate">
                  {tr(lang, 'PRO COCKPIT', 'پرو کاک پٹ')}
                </span>
              </div>
            )}

            {/* Right Pill: Online / Offline */}
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(profile.is_online)}
              onClick={() => void onToggleOnline?.(!profile.is_online)}
              aria-label={profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
              className={`pr-no-3d pr-no-recolor pr-pop-btn h-10 sm:h-11 px-2.5 sm:px-3.5 rounded-full inline-flex items-center justify-center gap-1 sm:gap-1.5 border cursor-pointer transition-all min-w-0 shrink-0 ${
                profile.is_online
                  ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 border-emerald-300/80 text-white shadow-[0_6px_18px_rgba(16,185,129,0.45)]'
                  : 'bg-[#171A24] border-[#D4A017]/55 text-[#F5D266] hover:border-[#F4C430]'
              }`}
            >
              <Power className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="text-[10.5px] sm:text-[11px] font-black tracking-tight whitespace-nowrap">
                {profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
              </span>
            </button>
          </div>
        ) : (
        <div
          dir="ltr"
          className={`sticky top-0 z-30 -mx-2 sm:-mx-4 px-3 sm:px-6 pt-2.5 pb-3 rounded-b-[1.75rem] border-b backdrop-blur-xl transition-colors flex items-center justify-between gap-2 sm:gap-3 ${
            isDark
              ? 'bg-[#0B0C10]/84 border-white/10 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)]'
              : 'bg-[#FAF8F4]/86 border-[#E5DEC9]/80 shadow-[0_12px_26px_-14px_rgba(15,23,42,0.14)]'
          }`}
        >
          {/* Left Round Button: Go Now */}
          <button
            type="button"
            onClick={() => void onToggleInstantOptIn?.(!instantOptIn)}
            aria-pressed={instantOptIn}
            aria-label={instantOptIn ? tr(lang, 'Go Now Active', 'گو ناؤ آن') : tr(lang, 'Go Now Paused', 'گو ناؤ آف')}
            className={`pr-no-3d pr-no-recolor pr-pop-btn w-[56px] h-[56px] sm:w-16 sm:h-16 rounded-full flex flex-col items-center justify-center gap-0.5 border-2 cursor-pointer transition-all shrink-0 ${
              instantOptIn
                ? 'bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 border-emerald-200 text-white shadow-[0_10px_24px_rgba(16,185,129,0.48)] ring-2 ring-emerald-400/35'
                : isDark
                ? 'bg-[#12141C] border-[#D4A017]/55 text-zinc-200 shadow-[0_8px_18px_rgba(0,0,0,0.45)] hover:border-[#F4C430]'
                : 'bg-white border-zinc-300 text-zinc-800 shadow-[0_8px_18px_rgba(13,27,42,0.12)] hover:border-[#D4A017]'
            }`}
          >
            <Zap className={`w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0 ${instantOptIn ? 'fill-white text-white' : 'text-ds-gold-deep'}`} />
            <span className="text-[9.5px] sm:text-[10px] font-black tracking-tight leading-none whitespace-nowrap">
              {tr(lang, 'Go Now', 'گو ناؤ')}
            </span>
          </button>

          {/* Center Obsidian-Gold Tile: AI Assistant */}
          {uiControls.aiAssistantEnabled !== false && uiControls.aiPartnerEnabled !== false ? (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'))}
              aria-label={tr(lang, 'AI Voice Assistant', 'اے آئی وائس اسسٹنٹ')}
              className="pr-no-3d pr-no-recolor pr-pop-btn relative px-3 sm:px-4 h-[54px] sm:h-[62px] min-w-[104px] sm:min-w-[132px] max-w-full rounded-2xl bg-gradient-to-b from-[#1D202A] via-[#13151C] to-[#0A0B0F] border-2 border-[#D4A017]/80 text-[#F5D266] shadow-[0_10px_24px_rgba(0,0,0,0.32)] ring-1 ring-[#F4C430]/25 flex flex-col items-center justify-center gap-0.5 cursor-pointer hover:border-[#F4C430] active:scale-[0.97] transition-all min-w-0"
            >
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#F4C430] ring-2 ring-[#111319] flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
              </span>
              <span className="inline-flex items-center gap-1">
                <Mic className="w-4 h-4 text-[#F4C430]" />
                <Sparkles className="w-3 h-3 text-[#FFE48A]" />
              </span>
              <span className="text-[10px] sm:text-[10.5px] font-black tracking-tight text-white leading-none whitespace-nowrap truncate max-w-full">
                {tr(lang, 'AI Assistant', 'اے آئی مددگار')}
              </span>
            </button>
          ) : (
            <div className="flex-1" />
          )}

          {/* Right Round Button: Online / Offline */}
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(profile.is_online)}
            onClick={() => void onToggleOnline?.(!profile.is_online)}
            aria-label={profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
            className={`pr-no-3d pr-no-recolor pr-pop-btn w-[56px] h-[56px] sm:w-16 sm:h-16 rounded-full flex flex-col items-center justify-center gap-0.5 border-2 cursor-pointer transition-all shrink-0 ${
              profile.is_online
                ? 'bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 border-emerald-200 text-white shadow-[0_10px_24px_rgba(16,185,129,0.48)] ring-2 ring-emerald-400/35'
                : isDark
                ? 'bg-[#12141C] border-[#D4A017]/65 text-[#F5D266] shadow-[0_8px_18px_rgba(0,0,0,0.45)] hover:border-[#F4C430]'
                : 'bg-[#0D0D10] border-[#D4A017]/80 text-[#F5D266] shadow-[0_8px_18px_rgba(13,27,42,0.22)] hover:border-[#F4C430]'
            }`}
          >
            <Power className="w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0" />
            <span className="text-[9.5px] sm:text-[10px] font-black tracking-tight leading-none whitespace-nowrap">
              {profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
            </span>
          </button>
        </div>
        )
      )}

      {/* Open, Spacious Step-by-Step Driver Drawer (retained only for programmatic/legacy triggers) */}
      {menuOpen && (
        <div dir="ltr" className={`fixed inset-0 z-50 flex ${isProExpress ? 'items-end justify-center' : 'justify-start'}`}>
          <div
            onClick={() => {
              setMenuOpen(false);
              setDriverDrawerPage('main');
            }}
            className="pr-backdrop-fade absolute inset-0 bg-black/58 backdrop-blur-[4px]"
          />
          <div
            ref={proDrawerRef}
            dir={lang === 'ur' ? 'rtl' : 'ltr'}
            onTouchStart={(e) => {
              if (!isProExpress) return;
              if ((e.currentTarget as HTMLElement).scrollTop > 8) return;
              proDrawerSwipeYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (!isProExpress) return;
              const startY = proDrawerSwipeYRef.current;
              const endY = e.changedTouches[0]?.clientY ?? null;
              proDrawerSwipeYRef.current = null;
              if (startY !== null && endY !== null && endY - startY > 75) {
                setMenuOpen(false);
                setDriverDrawerPage('main');
              }
            }}
            className={`relative flex flex-col z-10 ${
              driverDrawerPage === 'main' ? 'overflow-y-auto justify-between' : 'overflow-hidden'
            } ${
              isProExpress
                ? `pr-express-sheet-up w-full sm:max-w-lg h-[100dvh] sm:h-[calc(100dvh-2rem)] sm:my-4 sm:rounded-[2.2rem] border-t sm:border shadow-[0_-24px_64px_rgba(0,0,0,0.68)] ${
                    isDark
                      ? 'bg-gradient-to-b from-[#161924] via-[#10131C] to-[#0A0C12] border-[#D4A017]/40 text-white'
                      : 'bg-gradient-to-b from-[#FFFFFF] via-[#FCFBF7] to-[#F6F1E5] border-[#D4A017]/45 text-[#0D0D10]'
                  }`
                : `pr-drawer-slide-left w-[88vw] max-w-[368px] sm:max-w-[396px] h-full rounded-e-[2rem] shadow-[18px_0_48px_rgba(0,0,0,0.28)] border-e ${
                    isDark
                      ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                      : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/80 text-ds-text'
                  }`
            }`}
          >
            {driverDrawerPage === 'main' ? (
              <div key="drv-drawer-main" className="pr-step-slide flex-1 flex flex-col justify-between">
                <div className="flex flex-col">
                  {/* Spacious Driver Identity Header */}
                  <div
                    className={`px-6 pt-[max(1.1rem,env(safe-area-inset-top))] pb-5 border-b ${
                      isProExpress
                        ? isDark
                          ? 'bg-gradient-to-br from-[#231F12] via-[#151824] to-transparent border-[#D4A017]/25 space-y-3'
                          : 'bg-gradient-to-br from-[#FFF6D6] via-[#FFFDF7] to-transparent border-[#D4A017]/30 space-y-3'
                        : isDark
                        ? 'bg-gradient-to-br from-[#1C1F2B]/80 to-transparent border-white/10'
                        : 'bg-gradient-to-br from-[#FFF9E8] to-transparent border-zinc-200/75'
                    }`}
                  >
                    {isProExpress && (
                      <div className="flex justify-center">
                        <span className="w-11 h-1.5 rounded-full bg-zinc-300 dark:bg-[#D4A017]/45" />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0 flex items-center gap-3.5 text-start">
                        <div className={`w-12 h-12 rounded-2xl border bg-ds-obsidian text-ds-gold-bright flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${
                          isProExpress ? 'border-[#F4C430]/75 ring-2 ring-[#D4A017]/25' : 'border-ds-gold/45'
                        }`}>
                          {partnerSelfieUrl ? (
                            <img src={partnerSelfieUrl} alt={partnerName || 'Captain'} className="w-full h-full object-cover" />
                          ) : (
                            <Car className="w-6 h-6" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          {isProExpress && (
                            <span className="block text-[10px] font-black uppercase tracking-[0.14em] text-[#B58308] dark:text-[#F5D266] mb-0.5">
                              {tr(lang, 'Pro Express Captain', 'پرو ایکسپریس کیپٹن')}
                            </span>
                          )}
                          <div className="font-display font-extrabold text-[17px] leading-snug truncate">
                            {partnerName || profile.vehicle_name || tr(lang, 'Captain Portal', 'کیپٹن پورٹل')}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                            <span className={profile.is_online ? 'text-emerald-600 dark:text-emerald-400 font-bold' : ''}>
                              {profile.is_online ? tr(lang, 'Online', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-mono">
                              {profile.vehicle_number || partnerCategoryLabel || tr(lang, 'Active Vehicle', 'فعال گاڑی')}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setDriverDrawerPage('main');
                        }}
                        aria-label={tr(lang, 'Close Menu', 'مینو بند کریں')}
                        className={`pr-pop-btn w-10 h-10 rounded-full flex items-center justify-center shrink-0 border cursor-pointer ${
                          isProExpress
                            ? 'pr-no-recolor bg-[#0B0D14] border-[#D4A017]/55 text-[#F5D266]'
                            : isDark
                            ? 'bg-white/5 border-white/15 text-zinc-300 hover:text-white'
                            : 'bg-white border-zinc-200 text-zinc-600 hover:text-ds-text shadow-2xs'
                        }`}
                      >
                        {isProExpress ? <ChevronDown className="w-5 h-5" /> : <X className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Express Pro Cockpit 2-Column Quick Telemetry Bento */}
                  {isProExpress && (
                    <div className="grid grid-cols-2 gap-2 px-4 pt-3">
                      <button
                        type="button"
                        onClick={() => void onToggleOnline?.(!profile.is_online)}
                        className={`pr-pop-btn rounded-2xl border p-3 text-start transition-all ${
                          profile.is_online
                            ? 'bg-emerald-500/12 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                            : isDark
                            ? 'bg-white/[0.04] border-white/12 text-zinc-300'
                            : 'bg-white border-zinc-200 text-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <Power className="w-4 h-4" />
                          <span className={`w-2 h-2 rounded-full ${profile.is_online ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'}`} />
                        </div>
                        <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                          {tr(lang, 'Duty Mode', 'ڈیوٹی موڈ')}
                        </div>
                        <div className="text-xs font-black mt-0.5">
                          {profile.is_online ? tr(lang, 'Online Live', 'آن لائن') : tr(lang, 'Offline', 'آف لائن')}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onGoToWallet?.();
                        }}
                        className={`pr-pop-btn rounded-2xl border p-3 text-start transition-all ${
                          isDark
                            ? 'bg-[#1A170D] border-[#D4A017]/40 text-white'
                            : 'bg-[#FFFBF0] border-[#D4A017]/45 text-[#0D0D10]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <WalletIcon className="w-4 h-4 text-[#D4A017]" />
                          <ChevronRight className={`w-3.5 h-3.5 opacity-60 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </div>
                        <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                          {tr(lang, 'Wallet', 'والیٹ')}
                        </div>
                        <div className="text-xs font-mono font-black text-[#A17408] dark:text-[#F5D266] mt-0.5 tabular-nums truncate">
                          Rs. {Number(walletBalancePkr).toLocaleString()}
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Group 1: Daily Operations & Wallet */}
                  <div className="px-4 pt-3 pb-2 space-y-1">
                    <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                      {tr(lang, 'Driver Operations', 'ڈرائیور آپریشنز')}
                    </span>

                    {onOpenRoutesTab && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenRoutesTab();
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                          }`}>
                            <Route className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'My Routes & Seats', 'میرے روٹس اور سیٹیں')}</span>
                        </span>
                        <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                      </button>
                    )}

                    {uiControls.aiAssistantEnabled && uiControls.aiPartnerEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          window.dispatchEvent(new CustomEvent('toggle-prorider-live-voice'));
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-bold transition-colors ${
                          liveVoiceState === 'live'
                            ? 'bg-red-50 dark:bg-red-950/40 text-red-600'
                            : 'hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            liveVoiceState === 'live'
                              ? 'bg-red-500/15 text-red-500'
                              : isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                          }`}>
                            {liveVoiceState === 'live' ? (
                              <PhoneOff className="w-[18px] h-[18px]" />
                            ) : (
                              <Mic className="w-[18px] h-[18px]" />
                            )}
                          </span>
                          <span>
                            {liveVoiceState === 'live'
                              ? tr(lang, 'Stop AI Voice', 'اے آئی وائس بند')
                              : tr(lang, 'AI Voice Assistant', 'اے آئی وائس اسسٹنٹ')}
                          </span>
                        </span>
                      </button>
                    )}

                    {onOpenQrScanner && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenQrScanner();
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <ScanQrCode className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'QR Scanner & Duty', 'کیو آر سکینر')}</span>
                        </span>
                      </button>
                    )}

                    {onGoToWallet && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onGoToWallet();
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <WalletIcon className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Driver Wallet', 'ڈرائیور والیٹ')}</span>
                        </span>
                        <span className="text-xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                          Rs. {Number(walletBalancePkr).toLocaleString()}
                        </span>
                      </button>
                    )}

                    {onOpenNotifications && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenNotifications();
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Bell className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                        </span>
                        {unreadNotifications > 0 && (
                          <span className="text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                            {unreadNotifications}
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="my-2 mx-6 border-t border-zinc-200/75 dark:border-white/10" />

                  {/* Group 2: Vehicle, Safety & Settings */}
                  <div className="px-4 py-2 space-y-1">
                    <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                      {tr(lang, 'Vehicle & Settings', 'گاڑی اور سیٹنگز')}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onGoToDocs();
                      }}
                      className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <span className="flex items-center gap-3.5">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          approved
                            ? isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
                            : isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                        }`}>
                          {approved ? (
                            <ShieldCheck className="w-[18px] h-[18px]" />
                          ) : (
                            <Lock className="w-[18px] h-[18px]" />
                          )}
                        </span>
                        <span>{approved ? tr(lang, 'Verified Docs', 'تصدیق شدہ دستاویزات') : tr(lang, 'Verification Docs', 'دستاویزات')}</span>
                      </span>
                    </button>

                    {onOpenVehicle && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenVehicle();
                        }}
                        className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                      >
                        <span className="flex items-center gap-3.5">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                          }`}>
                            <Car className="w-[18px] h-[18px]" />
                          </span>
                          <span>{tr(lang, 'My Vehicle', 'میری گاڑی')}</span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setHeatmapModalOpen(true);
                        if (hottestZone) {
                          setFocusTarget({ lat: hottestZone.lat, lng: hottestZone.lng, zoom: 13, ts: Date.now() });
                        }
                      }}
                      className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <span className="flex items-center gap-3.5">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'
                        }`}>
                          <Flame className="w-[18px] h-[18px]" />
                        </span>
                        <span>{tr(lang, 'Demand Heatmap', 'ڈیمانڈ ہیٹ میپ')}</span>
                      </span>
                      <span className="text-xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright">
                        {hottestZone ? `${hottestZone.surgeMultiplier.toFixed(1)}x` : '1.4x'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={fatigueLoading}
                      onClick={() => {
                        setMenuOpen(false);
                        void handleRunFatigueCheck();
                      }}
                      className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <span className="flex items-center gap-3.5">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
                        }`}>
                          <Activity className="w-[18px] h-[18px]" />
                        </span>
                        <span>{tr(lang, 'Fatigue Check', 'تھکن چیک')}</span>
                      </span>
                      {fatigueReport && (
                        <span className="text-xs font-mono font-bold text-emerald-600">{fatigueReport.fatigueScore}%</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDriverDrawerPage('settings')}
                      className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <span className="flex items-center gap-3.5">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'
                        }`}>
                          <Settings className="w-[18px] h-[18px]" />
                        </span>
                        <span>{tr(lang, 'App Settings', 'ایپ سیٹنگز')}</span>
                      </span>
                      <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDriverDrawerPage('help')}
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
                      <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDriverDrawerPage('about')}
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
                      <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>

                <div className="px-6 pt-3.5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                  {onSwitchToPassenger && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSwitchToPassenger();
                      }}
                      className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm"
                    >
                      <span>{tr(lang, 'Passenger mode', 'مسافر موڈ')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout?.();
                    }}
                    className="w-full min-h-[42px] py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{tr(lang, 'Sign Out', 'لاگ آؤٹ')}</span>
                  </button>
                </div>
              </div>
            ) : driverDrawerPage !== 'bell' ? (
              <DrawerSubPageContent
                role="partner"
                lang={lang}
                page={driverDrawerPage}
                bellSound={bellSound}
                aiEnabled={Boolean(uiControls.aiAssistantEnabled && uiControls.aiPartnerEnabled)}
                onChangePage={setDriverDrawerPage}
                onCloseDrawer={() => setMenuOpen(false)}
                onChangeLang={onChangeLang}
                onOpenWallet={onGoToWallet}
                onNavigateRoute={(targetPath) => {
                  navigateApp(targetPath);
                }}
              />
            ) : (
              <div key="drv-drawer-bell" className="pr-step-slide flex-1 flex flex-col">
                <div className="px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setDriverDrawerPage('settings')}
                      aria-label={tr(lang, 'Back to Settings', 'سیٹنگز پر واپس')}
                      className="pr-pop-btn w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 flex items-center justify-center shrink-0"
                    >
                      <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
                    </button>
                    <h3 className="font-display font-extrabold text-base truncate">{tr(lang, 'Ride Bell Tone', 'رائیڈ بیل آواز')}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      unlockRideBellAudio();
                      const activeTone = bellSound === 'muted' ? 'classic_bell' : bellSound;
                      if (bellSound === 'muted') onChangeBellSound(activeTone);
                      else onTestBell();
                      const perm = await requestAppPermission('notifications', 'partner');
                      if (perm === 'granted') {
                        setPushPermGranted(true);
                        await subscribeBrowserWebPush({
                          userId: profile.user_id,
                          role: 'partner',
                          lat: profile.current_lat ?? driverGps?.lat ?? null,
                          lng: profile.current_lng ?? driverGps?.lng ?? null,
                          city: profile.operating_city || 'Islamabad',
                          vehicleCategoryId: profile.vehicle_category_id || '',
                          vehicleName: profile.vehicle_name || '',
                          isOnline: profile.is_online === 1,
                          isLoggedIn: true,
                        });
                        await sendTestPushToSelf('partner', profile.user_id).catch(() => 0);
                        toast.success(tr(lang, 'Ringtone tested!', 'رنگ ٹون ٹیسٹ ہو گئی!'));
                      }
                    }}
                    className="pr-pop-btn px-3.5 py-1.5 rounded-full bg-ds-gold text-ds-ink text-xs font-extrabold shrink-0"
                  >
                    {tr(lang, 'Test', 'ٹیسٹ')}
                  </button>
                </div>

                <div className="px-4 py-3 space-y-1.5 flex-1 overflow-y-auto">
                  {RIDE_BELL_OPTIONS.map((opt) => {
                    const isSelected = bellSound === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          unlockRideBellAudio();
                          onChangeBellSound(opt.id);
                        }}
                        className={`pr-pop-btn w-full min-h-[48px] px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-start text-[14.5px] transition-colors ${
                          isSelected
                            ? isDark
                              ? 'bg-ds-gold/20 text-ds-gold-bright font-bold'
                              : 'bg-[#FFF5D6] text-[#6B4B00] font-bold'
                            : 'font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5'
                        }`}
                      >
                        <span>{tr(lang, opt.labelEn, opt.labelUr)}</span>
                        {isSelected && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Instant Ride Quick Re-open Banner (if driver minimized fullscreen map) */}
      {primaryActiveInstantTrip && !activeInstantAcceptedRide && (
        <div className="rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-emerald-50 to-white border-emerald-500/60 text-ds-text shadow-xs">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-400 flex items-center justify-center shrink-0">
              <Navigation className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-ds-micro font-black uppercase tracking-wider text-emerald-700">
                  {tr(lang, 'Active Instant Ride', 'فعال فوری رائیڈ')} · {trBookingStatus(lang, primaryActiveInstantTrip.status)}
                </span>
              </div>
              <p className="text-xs font-bold truncate mt-0.5">
                {primaryActiveInstantTrip.passenger_name || primaryActiveInstantTrip.id} · Rs.{' '}
                {Number(primaryActiveInstantTrip.agreed_fare_pkr || primaryActiveInstantTrip.proposed_fare_pkr).toLocaleString()}
              </p>
              <p className="text-ds-micro truncate text-zinc-600">
                {primaryActiveInstantTrip.pickup_address} → {primaryActiveInstantTrip.dropoff_address}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setMinimizedInstantTripIds((prev) => prev.filter((id) => id !== primaryActiveInstantTrip.id));
              setActiveInstantAcceptedRide(primaryActiveInstantTrip);
              setInstantRideStage(
                primaryActiveInstantTrip.status === 'started'
                  ? 'started'
                  : primaryActiveInstantTrip.status === 'arrived'
                  ? 'arrived'
                  : 'on_the_way'
              );
            }}
            className="pr-no-recolor px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5 hover:bg-emerald-500 shrink-0"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Open Ride Map', 'رائیڈ میپ کھولیں')}</span>
          </button>
        </div>
      )}

      {/* Active Monthly Schedule Quick Card (Shown inside Rides tab, NOT on Home) */}
      {feedScope !== 'instant_only' && activeMonthlyTrips.length > 0 && onOpenScheduleTab && (() => {
        const primary = activeMonthlyTrips[0];
        const totalEscrowHeld = activeMonthlyTrips.reduce((s, b) => s + Number(b.escrow_balance_pkr || 0), 0);
        const totalReleased = activeMonthlyTrips.reduce((s, b) => s + Number(b.escrow_released_pkr || 0), 0);
        return (
          <div className="rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-ds-surface-gold to-white border-ds-gold/55 text-ds-text shadow-xs">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-ds-gold/20 border border-ds-gold/50 flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5 text-ds-gold-deep" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-ds-micro font-black uppercase tracking-wider text-ds-gold-deep">
                    {tr(lang, 'Active Monthly Schedule', 'فعال ماہانہ شیڈول')} ({activeMonthlyTrips.length})
                  </span>
                  <span className="text-ds-2xs font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                    90% Driver · 10% App
                  </span>
                </div>
                <p className="text-xs font-bold truncate mt-0.5">
                  {primary.pickup_time || '09:00 AM'} → {primary.expected_dropoff_time || '06:00 PM'} · {primary.passenger_name || primary.id}
                </p>
                <p className="text-ds-micro font-mono mt-0.5 text-zinc-600">
                  {tr(lang, 'Escrow Held:', 'محفوظ ایسکرو:')} Rs. {totalEscrowHeld.toLocaleString()} · {tr(lang, 'Wallet Paid:', 'والیٹ ادا شدہ:')} Rs. {totalReleased.toLocaleString()}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenScheduleTab}
              className="pr-no-recolor px-3.5 py-2 rounded-xl bg-ds-gold text-ds-text text-xs font-extrabold flex items-center gap-1.5 hover:bg-ds-gold-soft shrink-0"
            >
              <span>{tr(lang, 'Open Schedule', 'شیڈول کھولیں')}</span>
              <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          </div>
        );
      })()}

      {/* Busy Driver Call/Request Blocking Banner & Predictive Next Chained Ride Card */}
      {feedScope !== 'shared_only' && effectivelyBusy && (
        <div className="rounded-2xl border p-3.5 flex items-center justify-between gap-3 bg-emerald-50 border-emerald-300 text-emerald-950">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-400 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-wider text-emerald-800">
                {tr(lang, 'Busy on Active Trip · New Ride Calls Blocked', 'مصروف موڈ · نئی رائیڈ کالز وقتی طور پر بلاک ہیں')}
              </p>
              <p className="text-ds-micro truncate text-emerald-800">
                {tr(
                  lang,
                  'Unchained ride calls are paused while you serve this passenger. Nearby predictive chaining stays ready near drop-off.',
                  'سفر مکمل ہونے تک نئی کالز بلاک رہیں گی، اور منزل کے قریب اگلی متوقع رائیڈ خودکار تیار ہوگی۔'
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {feedScope !== 'shared_only' && chainedRide && (
        <div className="rounded-2xl border-2 p-4 space-y-2.5 bg-ds-surface-gold border-ds-gold text-ds-text shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-ds-gold text-ds-text text-ds-2xs font-black uppercase tracking-wider">
                {tr(lang, 'Predictive Next Ride', 'اگلی متوقع چینڈ رائیڈ')}
              </span>
              <span className="font-mono text-xs font-bold text-ds-gold-dark">{chainedRide.id}</span>
            </div>
            <span className="font-mono text-base font-black text-ds-text tabular-nums">
              Rs. {Number(chainedRide.agreed_fare_pkr || chainedRide.proposed_fare_pkr).toLocaleString()}
            </span>
          </div>
          <p className="text-xs font-semibold">
            {chainedRide.pickup_address} → {chainedRide.dropoff_address}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-ds-micro">
            <span className="text-emerald-700 font-bold">
              {tr(
                lang,
                'Auto-activates immediately when your current trip completes.',
                'موجودہ سواری ختم ہوتے ہی یہ رائیڈ خودکار ایکٹیو ہو جائے گی۔'
              )}
            </span>
            {onDeclineChainedRide && (
              <button
                type="button"
                onClick={() => void onDeclineChainedRide(chainedRide.id)}
                className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 font-bold hover:bg-rose-100"
              >
                {tr(lang, 'Decline Next', 'اگلی چھوڑ دیں')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Fatigue Alert Summary Banner (only appears if fatigue report warrants break/warning) */}
      {fatigueReport && fatigueReport.fatigueStatus !== 'alert' && (
        <div
          className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold ${
            fatigueReport.fatigueStatus === 'critical'
              ? 'bg-rose-50 border-rose-300 text-rose-800'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <span className="truncate">{fatigueReport.interventionMessage}</span>
          <span className="font-mono font-black shrink-0">{fatigueReport.fatigueScore}%</span>
        </div>
      )}

      {/* Background & Offline Ride Call Alert Prompt (shown on Driver Home when OS Push permission is not yet granted) */}
      {feedScope === 'instant_only' && !pushPermGranted && (
        <div
          className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs ${
            isDark
              ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-bold min-w-0">
            <BellRing className="w-4 h-4 text-emerald-600 shrink-0 animate-pulse" />
            <span className="truncate">
              {tr(
                lang,
                'Allow notifications so ride calls reach you even outside the app or offline.',
                'اسکرین بند یا آف لائن ہونے پر بھی رائیڈ نوٹیفکیشن پانے کے لیے اجازت آن کریں۔'
              )}
            </span>
          </span>
          <button
            type="button"
            disabled={pushEnablingBusy}
            onClick={async () => {
              setPushEnablingBusy(true);
              try {
                unlockRideBellAudio();
                const perm = await requestAppPermission('notifications', 'partner');
                if (perm === 'granted') {
                  setPushPermGranted(true);
                  const subRes = await subscribeBrowserWebPush({
                    userId: profile.user_id,
                    role: 'partner',
                    lat: profile.current_lat ?? driverGps?.lat ?? null,
                    lng: profile.current_lng ?? driverGps?.lng ?? null,
                    city: profile.operating_city || 'Islamabad',
                    vehicleCategoryId: profile.vehicle_category_id || '',
                    vehicleName: profile.vehicle_name || '',
                    isOnline: profile.is_online === 1,
                    isLoggedIn: true,
                  });
                  if (subRes.ok) {
                    await sendTestPushToSelf('partner', profile.user_id).catch(() => 0);
                    toast.success(
                      tr(
                        lang,
                        'Background & offline ride alerts enabled!',
                        'بیک گراؤنڈ اور آف لائن رائیڈ نوٹیفکیشن آن ہو گئے!'
                      )
                    );
                  } else {
                    toast.info(
                      tr(
                        lang,
                        'Notifications allowed! Install/open app in Chrome so offline push stays active.',
                        'نوٹیفکیشن آن ہو گئے! آف لائن الرٹ کے لیے ایپ انسٹال یا Chrome میں رکھیں۔'
                      )
                    );
                  }
                } else {
                  toast.info(
                    tr(
                      lang,
                      'Please allow Notifications in your browser site settings.',
                      'براہِ کرم براؤزر سیٹنگز سے نوٹیفکیشن کی اجازت دیں۔'
                    )
                  );
                }
              } finally {
                setPushEnablingBusy(false);
              }
            }}
            className="pr-no-recolor px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {tr(lang, 'Enable Alerts', 'آن کریں')}
          </button>
        </div>
      )}

      {/* 2. Live Ride Requests Header */}
      <div className="space-y-2.5">
        <div className={`flex items-center justify-between gap-2 px-1 pb-2 border-b ${isDark ? 'border-white/10' : 'border-zinc-200/80'}`}>
          <div className="flex items-center gap-2 relative pb-1.5 -mb-[9px] border-b-2 border-[#0D0D10] dark:border-[#F4C430] min-w-0">
            <h2 className="font-display text-sm sm:text-base font-black tracking-tight uppercase text-ds-text truncate">
              {feedScope === 'instant_only'
                ? tr(lang, 'Go Now Rides', 'گو ناؤ رائیڈز')
                : feedScope === 'shared_only'
                ? tr(lang, 'Pick & Drop Requests', 'پک اینڈ ڈراپ درخواستیں')
                : tr(lang, 'All Live Ride Requests', 'تمام لائیو رائیڈ درخواستیں')}
            </h2>
            <span
              className={`inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-full font-mono text-[11px] font-extrabold tabular-nums shrink-0 ${
                filteredRequests.length > 0
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#C69B38] text-white'
              }`}
            >
              {filteredRequests.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {feedScope === 'shared_only' && (
              <button
                type="button"
                onClick={() => {
                  unlockRideBellAudio();
                  if (bellSound === 'muted') {
                    onChangeBellSound('classic_bell');
                  } else {
                    onTestBell();
                  }
                  toast.info(
                    bellSound === 'muted'
                      ? tr(lang, 'Pick & Drop Bell Enabled', 'پک اینڈ ڈراپ گھنٹی آن ہو گئی')
                      : tr(lang, 'Pick & Drop Bell Active', 'پک اینڈ ڈراپ گھنٹی فعال ہے')
                  );
                }}
                aria-label={tr(lang, 'Pick & Drop Bell Alert', 'پک اینڈ ڈراپ گھنٹی الرٹ')}
                className={`pr-no-3d pr-no-recolor px-2.5 py-1.5 rounded-full text-xs font-black whitespace-nowrap shrink-0 border inline-flex items-center gap-1.5 transition-all active:scale-95 ${
                  bellSound === 'muted'
                    ? isDark
                      ? 'bg-white/5 border-white/15 text-zinc-400'
                      : 'bg-zinc-100 border-zinc-300 text-zinc-600'
                    : filteredRequests.length > 0
                    ? 'bg-amber-500/15 border-amber-500/60 text-amber-700 dark:text-[#F5D266]'
                    : isDark
                    ? 'bg-white/8 border-[#D4A017]/40 text-[#F5D266]'
                    : 'bg-[#FFF8E1] border-[#D4A017]/50 text-[#7A5706]'
                }`}
              >
                {bellSound === 'muted' ? (
                  <VolumeX className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <BellRing className={`w-3.5 h-3.5 shrink-0 ${filteredRequests.length > 0 ? 'animate-pulse' : ''}`} />
                )}
                <span>{bellSound === 'muted' ? tr(lang, 'Muted', 'بند') : tr(lang, 'Bell', 'گھنٹی')}</span>
              </button>
            )}
            {feedScope !== 'instant_only' && onOpenRoutesTab ? (
              <button
                type="button"
                onClick={onOpenRoutesTab}
                className="pr-no-3d pr-no-recolor px-3 py-1.5 rounded-full text-xs font-black whitespace-nowrap shrink-0 bg-[#0D0D10] text-[#F5D680] border border-[#D4A017]/65 inline-flex items-center gap-1.5 shadow-xs hover:brightness-110 active:scale-95 transition-all"
              >
                <Route className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(lang, 'Manage Route', 'روٹ مینیج کریں')}</span>
              </button>
            ) : partnerCanonicalCategory ? (
              <span className="text-xs font-extrabold tracking-wide text-[#7A5706] dark:text-[#F4C430] whitespace-nowrap">
                {partnerCategoryLabel}
              </span>
            ) : (
              onOpenVehicle && (
                <button
                  type="button"
                  onClick={onOpenVehicle}
                  className="px-3 py-1 rounded-full border border-amber-500/50 bg-amber-50 text-amber-800 text-xs font-extrabold hover:bg-amber-100 whitespace-nowrap"
                >
                  {tr(lang, 'Select Vehicle', 'گاڑی منتخب کریں')}
                </button>
              )
            )}
          </div>
        </div>

        {/* Clean 2-Button Split Switcher: Pick & Drop | Go Now */}
        {feedScope === 'all' && (
          <div className="grid grid-cols-2 gap-2.5 px-0.5">
            {(
              [
                { key: 'pick_and_drop' as CategoryFilterKey, count: categoryCounts.pick_and_drop, Icon: CalendarDays },
                { key: 'instant' as CategoryFilterKey, count: categoryCounts.instant, Icon: Zap },
              ] as const
            ).map((item) => {
              const active = categoryFilter === item.key;
              const BtnIcon = item.Icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCategoryFilter((prev) => (prev === item.key ? 'all' : item.key))}
                  aria-pressed={active}
                  className={`pr-no-3d min-h-[44px] px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all border cursor-pointer ${
                    active
                      ? 'bg-[#0D0D10] border-[#D4A017] text-[#F5D266] shadow-sm'
                      : isDark
                      ? 'bg-ds-obsidian-soft border-white/12 text-zinc-200 hover:border-ds-gold/50'
                      : 'bg-white border-zinc-200/90 text-zinc-800 shadow-2xs hover:border-ds-gold'
                  }`}
                >
                  <BtnIcon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F4C430]' : 'text-ds-gold-dark dark:text-ds-gold'}`} />
                  <span className="truncate">{filterLabels[item.key]}</span>
                  {item.count > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-black leading-none tabular-nums ${
                        active
                          ? 'bg-[#F4C430] text-[#0D0D10]'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Crisp Horizontal 3-Column Ride Request Cards (Slightly Taller Balanced Proportions) */}
      <div className="space-y-4 w-full px-0.5 sm:px-1 py-1.5">
        <AnimatePresence mode="wait" initial={false}>
          {filteredRequests.length === 0 ? (
            isProExpress ? (
              <motion.div
                key="partner-empty-requests-pro"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.98 }}
                transition={BOOKING_CARD_SPRING}
                className="pr-no-recolor rounded-[2rem] border border-[#D4A017]/45 overflow-hidden p-7 text-center space-y-5 bg-gradient-to-b from-[#161924] via-[#0E1118] to-[#080A0F] text-white shadow-[0_20px_50px_-14px_rgba(0,0,0,0.72)]"
              >
                <div className="flex items-center justify-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1C1A10] border border-[#F4C430]/50 text-[#F5D266] text-[10px] font-black uppercase tracking-[0.18em]">
                    <span className="w-2 h-2 rounded-full bg-[#F4C430] animate-ping" />
                    {tr(lang, 'PRO RADAR · ACTIVE', 'پرو ریڈار · فعال')}
                  </span>
                </div>

                <div className="relative w-40 h-40 mx-auto flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border border-[#D4A017]/25" />
                  <div className="absolute inset-3.5 rounded-full border border-dashed border-[#F4C430]/40 animate-spin" style={{ animationDuration: '14s' }} />
                  <div className="absolute inset-8 rounded-full border border-[#F4C430]/50" />
                  <div
                    className="absolute inset-1 rounded-full animate-spin"
                    style={{
                      animationDuration: '2.8s',
                      background:
                        'conic-gradient(from 0deg, rgba(244,196,48,0.42) 0deg, rgba(244,196,48,0.10) 64deg, transparent 96deg, transparent 360deg)',
                    }}
                  />
                  <div className="relative z-10 w-16 h-16 rounded-full bg-gradient-to-b from-[#231F12] to-[#0B0D14] border-2 border-[#F4C430] flex items-center justify-center text-[#F5D266] shadow-[0_0_28px_rgba(244,196,48,0.38)]">
                    <Car className="w-7 h-7" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-black tracking-tight text-white">
                    {feedScope === 'instant_only'
                      ? tr(lang, 'Scanning Live Express Requests', 'لائیو ایکسپریس رائیڈز تلاش کی جا رہی ہیں')
                      : categoryFilter === 'all'
                      ? tr(lang, 'Captain Radar Standing By', 'کیپٹن ریڈار تیار ہے')
                      : tr(lang, 'No Requests in This Category', 'اس کیٹگری میں فی الحال کوئی رائیڈ نہیں')}
                  </h3>
                  <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                    {feedScope === 'instant_only'
                      ? tr(
                          lang,
                          'High-yield instant rides near your GPS lock will lock onto your cockpit immediately.',
                          'آپ کے قریبی مسافروں کی فوری رائیڈز فوراً آپ کے کاک پٹ ریڈار پر ظاہر ہوں گی۔'
                        )
                      : tr(
                          lang,
                          'Pick & Drop, Ride Sharing, and Fuel Sharing requests lock onto your Pro Cockpit automatically.',
                          'پک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ کی نئی درخواستیں خودکار یہاں آئیں گی۔'
                        )}
                  </p>
                </div>
              </motion.div>
            ) : (
            <motion.div
              key="partner-empty-requests"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={BOOKING_CARD_SPRING}
              style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
              className={`rounded-3xl border overflow-hidden p-7 text-center space-y-4 pr-raised-card ${
                isDark ? 'bg-ds-obsidian-soft border-white/15 text-white' : 'bg-white border-zinc-200 text-ds-text'
              }`}
            >
              <div className="relative w-36 h-36 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-zinc-300" />
                <div className="absolute inset-4 rounded-full border border-zinc-300" />
                <div className="absolute inset-8 rounded-full border border-dashed border-zinc-400" />
                <div
                  className="absolute inset-1 rounded-full animate-spin"
                  style={{
                    animationDuration: '3.2s',
                    background:
                      'conic-gradient(from 0deg, rgba(13,13,16,0.22) 0deg, rgba(13,13,16,0.04) 58deg, transparent 90deg, transparent 360deg)',
                  }}
                />
                <div className="relative z-10 w-14 h-14 rounded-full bg-white border-2 border-ds-obsidian flex items-center justify-center text-ds-text shadow-md">
                  <Car className="w-6 h-6" />
                </div>
              </div>

              <div className="space-y-1">
                <h3 className={`font-display text-base font-black ${isDark ? 'text-white' : 'text-ds-text'}`}>
                  {feedScope === 'instant_only'
                    ? tr(lang, 'Scanning for Go Now Rides', 'گو ناؤ (Go Now) رائیڈز تلاش کی جا رہی ہیں')
                    : categoryFilter === 'all'
                    ? tr(lang, 'No Pick & Drop or Sharing Requests Yet', 'ابھی پک اینڈ ڈراپ یا شیئرنگ کی کوئی درخواست نہیں')
                    : tr(lang, 'No Requests in This Category', 'اس کیٹگری میں فی الحال کوئی رائیڈ نہیں')}
                </h3>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {feedScope === 'instant_only'
                    ? tr(
                        lang,
                        'New Go Now instant rides near you will line up right here automatically.',
                        'جیسے ہی کوئی قریبی گو ناؤ (Go Now) فوری رائیڈ آئے گی، وہ سیدھی یہاں لائن میں نظر آئے گی۔'
                      )
                    : tr(
                        lang,
                        'New Pick & Drop, Ride Sharing, and Fuel Sharing requests appear here automatically.',
                        'پک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ کی نئی درخواستیں یہاں خودکار آ جائیں گی۔'
                      )}
                </p>
              </div>
            </motion.div>
            )
          ) : (
            <motion.div
              key="partner-requests-feed"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              <VirtualWindowList
                items={filteredRequests}
                initialCount={14}
                stepCount={14}
                className="space-y-4"
                getKey={(ride) => ride.id}
                loadMoreLabel={tr(lang, 'Load more ride requests', 'مزید درخواستیں دکھائیں')}
                renderItem={(ride) => {
                  const isInstant = ride.booking_mode === 'go_now';
                  const isMonthly = !isInstant;
                  const isFemale = isFemaleBooking(ride);
                  const myPartnerUid = firebaseUser?.uid || profile.user_id;
                  const myApp =
                    ride.my_application ||
                    (ride.applications || []).find((a) => a.partner_id === myPartnerUid);
                  const myAppStatus = myApp?.status;
                  const alreadyApplied = isMonthly && myAppStatus === 'pending';
                  const wasRejected = isMonthly && myAppStatus === 'rejected';
                  const apiPendingOffer = Array.isArray((ride as any).my_offers)
                    ? (ride as any).my_offers.find((o: any) => o.status === 'pending')
                    : null;
                  const localSentOfferAmt = !isMonthly ? sentOfferAmounts[ride.id] : undefined;
                  const myPendingOffer =
                    apiPendingOffer ||
                    (Number(localSentOfferAmt) > 0 ? { amount_pkr: localSentOfferAmt, status: 'pending' } : null);
                  const monthlyExpiryHours = (() => {
                    const raw = Number(config?.monthlyRequestExpiryHours);
                    if (Number.isFinite(raw) && raw >= 1) return Math.min(168, Math.round(raw));
                    return 60;
                  })();
                  const windowInfo = isInstant
                    ? getInstantWindowInfo(ride, lang, nowMs)
                    : getScheduledWindowInfo(ride, lang, nowMs, monthlyExpiryHours);

                  const simpleTimeDisplay = isInstant
                    ? tr(lang, 'Immediate', 'فوری')
                    : formatSimpleTimeRange(
                        ride.pickup_time || '09:00 AM',
                        ride.expected_dropoff_time || (ride.return_journey ? '06:00 PM' : undefined),
                        lang,
                        tr(lang, '9:00 AM to 6 PM', '9 تا 6 شام')
                      );
                  const shortcutDaysDisplay = isMonthly
                    ? formatShortcutDaysRange(ride.schedule_days, lang)
                    : tr(lang, 'TODAY', 'آج');

                  const pickupShort = extractShortAreaName(
                    ride.pickup_address,
                    tr(lang, 'Pickup', 'پِک اپ'),
                    lang
                  );
                  const dropoffShort = extractShortAreaName(
                    ride.dropoff_address,
                    tr(lang, 'Drop-off', 'ڈراپ آف'),
                    lang
                  );
                  const categoryTitle = isInstant
                    ? tr(lang, 'Instant Ride', 'فوری رائیڈ')
                    : trService(lang, ride.service_type);
                  const vehicleShort = formatVehicleLabel(
                    ride.vehicle_category_name || ride.vehicle_category_id || 'Economy',
                    lang
                  );
                  const seatsNum = ride.seats_requested || 1;

                  const expiryLabel = windowInfo.active
                    ? windowInfo.label
                    : isMonthly
                    ? ride.return_journey
                      ? tr(lang, '2-Way · 60h', 'دو طرفہ · 60 گھنٹے')
                      : tr(lang, '1-Way · 60h', 'یک طرفہ · 60 گھنٹے')
                    : tr(lang, 'Live Instant', 'لائیو فوری');

                  const isRouteSeatRequest = /\[RouteSeat:/i.test(String(ride.notes || ''));
                  const routeSeatAlertBanner = isRouteSeatRequest && (
                    <div className="pr-no-recolor mb-2 rounded-xl bg-red-600 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-black shadow-sm">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                        <span className="truncate">
                          {tr(
                            lang,
                            'NEW ROUTE SEAT REQUEST · Review Passenger & Map',
                            'نئی روٹ سیٹ درخواست · مسافر اور میپ دیکھیں'
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] bg-white/20 px-1.5 py-0.5 rounded">
                        {tr(lang, 'URGENT', 'اہم')}
                      </span>
                    </div>
                  );

                  const statusBanner = (alreadyApplied || wasRejected || myPendingOffer) && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs font-bold flex items-center gap-2 border ${
                        wasRejected
                          ? isDark
                            ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            : 'bg-zinc-100 border-zinc-300 text-zinc-600'
                          : isDark
                          ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {wasRejected
                          ? tr(lang, 'Not Selected for this ride', 'اس رائیڈ کے لیے منتخب نہیں ہوئے')
                          : myPendingOffer
                          ? tr(
                              lang,
                              `Offer Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()} sent · Waiting Passenger`,
                              `Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()} آفر بھیجی جا چکی · مسافر کا انتظار`
                            )
                          : tr(
                              lang,
                              `Accepted${myApp?.proposed_fare_pkr ? ` (Rs. ${Number(myApp.proposed_fare_pkr).toLocaleString()})` : ''} · Waiting Admin`,
                              'قبول کر لیا گیا · ایڈمن کی منظوری کا انتظار'
                            )}
                      </span>
                    </div>
                  );

                  // =========================================================================
                  // DRIVER MODE #3: EXPRESS PRO COCKPIT (Sculpted Obsidian-Gold Telemetry Card)
                  // =========================================================================
                  if (isProExpress) {
                    const fareNum = Number(ride.proposed_fare_pkr || 0);
                    const distNum = Math.max(1, Number(ride.distance_km || 1));
                    const perKmYield = Math.round(fareNum / distNum);
                    return (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setDetailsRequest(ride)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setDetailsRequest(ride);
                          }
                        }}
                        className={`pr-no-3d pr-pop-btn relative rounded-[1.75rem] p-3.5 sm:p-4 space-y-3 cursor-pointer select-none transition-all ${
                          isRouteSeatRequest
                            ? isDark
                              ? 'border-2 border-red-500 bg-gradient-to-b from-red-950/80 to-[#240B0E] text-red-50 shadow-[0_0_24px_rgba(239,68,68,0.38)] ring-1 ring-red-400/50'
                              : 'border-2 border-red-600 bg-red-50 text-red-950 shadow-[0_10px_26px_rgba(220,38,38,0.22)] ring-1 ring-red-500/40'
                            : isDark
                            ? 'border-[1.5px] bg-gradient-to-b from-[#171A26] to-[#0D1018] border-[#D4A017]/50 text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/[0.04] hover:border-[#F4C430]'
                            : 'border-[1.5px] bg-white border-[#D4A017]/55 text-[#0D0D10] shadow-[0_12px_28px_-10px_rgba(13,27,42,0.14),0_2px_8px_-2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.03] hover:border-[#F4C430]'
                        }`}
                      >
                        {routeSeatAlertBanner}
                        {/* Top Telemetry Strip: Category + Live Rs/km Profitability Yield + Seats */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="relative flex h-2.5 w-2.5 shrink-0">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F4C430] opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#D4A017]" />
                            </span>
                            <span className="text-[11.5px] font-black tracking-tight truncate">
                              {categoryTitle}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isDark ? 'bg-white/10 text-zinc-200' : 'bg-zinc-100 text-zinc-700'
                            }`}>
                              {vehicleShort}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="pr-no-recolor px-2 py-0.5 rounded-full bg-[#0B0D14] border border-[#D4A017]/55 text-[#F5D266] font-mono text-[10px] font-black tabular-nums">
                              Rs {perKmYield}/km
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                isFemale
                                  ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
                                  : isDark
                                  ? 'bg-blue-500/15 text-blue-300'
                                  : 'bg-blue-50 text-blue-700'
                              }`}
                            >
                              {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')} · {seatsNum}
                            </span>
                          </div>
                        </div>

                        {/* Vertical A -> B Route Track with Gold Connector */}
                        <div className={`rounded-2xl border p-3 space-y-1.5 ${
                          isDark ? 'bg-white/[0.03] border-white/10' : 'bg-[#FAF8F3] border-[#EAE0C8]/90'
                        }`}>
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="mt-0.5 w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/50 text-emerald-600 dark:text-emerald-400 text-[10px] font-black flex items-center justify-center shrink-0">
                              A
                            </span>
                            <p dir="auto" className={`text-[13px] sm:text-[14px] font-extrabold leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                              {pickupShort}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 ps-[9px]">
                            <span className="w-[1.5px] h-5 border-s-2 border-dashed border-[#D4A017]/75 shrink-0" />
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums ${
                              isDark ? 'bg-white/8 text-[#F5D266]' : 'bg-white border border-[#E5D5AC] text-[#7A5706]'
                            }`}>
                              {ride.distance_km} {tr(lang, 'km', 'کلومیٹر')}
                            </span>
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold truncate ${
                              isDark ? 'bg-white/6 text-zinc-300' : 'bg-white border border-zinc-200 text-zinc-700'
                            }`}>
                              <Clock className="w-3 h-3 text-[#D4A017] shrink-0" />
                              <span className="truncate">{simpleTimeDisplay}</span>
                            </span>
                          </div>

                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="mt-0.5 w-5 h-5 rounded-full bg-[#D4A017]/20 border border-[#D4A017]/65 text-[#C49218] dark:text-[#F5D266] flex items-center justify-center shrink-0">
                              <MapPin className="w-3 h-3" />
                            </span>
                            <p dir="auto" className={`text-[13px] sm:text-[14px] font-extrabold leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                              {dropoffShort}
                            </p>
                          </div>

                          {isMonthly && autoMatchByRideId.get(ride.id) && (() => {
                            const rm = autoMatchByRideId.get(ride.id)!;
                            return (
                              <div className="pt-1 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black">
                                  <Sparkles className="w-3 h-3 shrink-0" />
                                  {formatMatchScoreBadgeText(rm, lang)}
                                </span>
                                <span className={`text-[10px] font-bold truncate ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                                  {rm.routeTitle}
                                </span>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Sculpted Obsidian-Gold Pro Fare & Action Dock */}
                        <div className="pr-no-recolor rounded-[1.35rem] bg-[#0B0D14] border border-[#D4A017]/45 px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                              <span>{tr(lang, 'PRO FARE', 'پرو کرایہ')}</span>
                              <span>·</span>
                              <span className="truncate font-mono text-zinc-300">{shortcutDaysDisplay}</span>
                            </div>
                            <div className="font-display text-[18px] sm:text-xl font-black tracking-tight tabular-nums text-[#F5D266] leading-tight whitespace-nowrap">
                              Rs. {fareNum.toLocaleString()}
                            </div>
                            <div className="text-[10px] font-mono text-zinc-400 truncate">
                              {expiryLabel}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsRequest(ride);
                            }}
                            className="pr-no-recolor pr-no-3d shrink-0 min-h-[42px] px-4 py-2 rounded-full bg-gradient-to-b from-[#F7D358] via-[#F4C430] to-[#D4A017] text-[#0B0D14] text-[12px] font-black inline-flex items-center justify-center gap-1.5 border border-[#B88912] border-b-[3px] border-b-[#926B09] shadow-[0_6px_18px_rgba(244,196,48,0.38),inset_0_1px_0_rgba(255,255,255,0.5)] active:translate-y-[1px] active:scale-[0.98] transition-all whitespace-nowrap"
                          >
                            <span>{tr(lang, 'Inspect & Bid', 'تفصیل اور بولی')}</span>
                            <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </button>
                        </div>

                        {statusBanner}
                      </div>
                    );
                  }

                  // =========================================================================
                  // DRIVER MODE #2: LITE MODE (Airy, Ultra-Clean Minimal 3-Column Cards)
                  // =========================================================================
                  if (driverHomeStyle === 'lite') {
                    return (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setDetailsRequest(ride)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setDetailsRequest(ride);
                          }
                        }}
                        style={!isDark && !isRouteSeatRequest ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                        className={`pr-no-3d pr-pop-btn relative rounded-[1.55rem] px-3.5 py-3.5 sm:px-4 sm:py-4 space-y-2.5 cursor-pointer select-none transition-all ${
                          isRouteSeatRequest
                            ? isDark
                              ? 'border-2 border-red-500 bg-red-950/70 text-red-50 shadow-[0_0_22px_rgba(239,68,68,0.35)] ring-1 ring-red-400/50'
                              : 'border-2 border-red-600 bg-red-50 text-red-950 shadow-[0_8px_22px_rgba(220,38,38,0.2)] ring-1 ring-red-500/40'
                            : isDark
                            ? 'border-[1.5px] bg-[#141720] border-white/15 text-white shadow-[0_12px_28px_-10px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.04] hover:border-[#D4A017]/75'
                            : 'border-[1.5px] bg-white border-zinc-200 text-[#0D0D10] shadow-[0_10px_24px_-10px_rgba(15,23,42,0.12),0_2px_6px_-2px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.03] hover:border-[#D4A017]/75'
                        }`}
                      >
                        {routeSeatAlertBanner}
                        {/* Airy Single-Line Subtle Meta Strip */}
                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              style={{
                                backgroundColor: isFemale
                                  ? 'var(--pr-female-accent, #EC4899)'
                                  : 'var(--pr-male-accent, #2563EB)',
                              }}
                              className="pr-no-recolor w-2 h-2 rounded-full shrink-0"
                            />
                            <span className={`font-bold truncate ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                              {categoryTitle} · {vehicleShort}
                            </span>
                          </div>
                          <span className={`font-semibold tabular-nums shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')} · {seatsNum} {tr(lang, seatsNum > 1 ? 'Seats' : 'Seat', 'سیٹ')}
                          </span>
                        </div>

                        {/* Clean Responsive Body (2-col on mobile + airy 3-col on sm+) */}
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(100px,auto)] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(136px,auto)] items-stretch gap-2.5 sm:gap-3.5">
                          {/* Col 1: Pickup -> Dotted Line + km -> Drop-off */}
                          <div className="order-1 flex flex-col justify-center space-y-1 min-w-0">
                            <div className="flex items-start gap-1.5 min-w-0">
                              <span className="mt-1 w-2.5 h-2.5 rounded-full bg-[#0F8A6C] ring-2 ring-[#0F8A6C]/20 shrink-0" />
                              <p dir="auto" className={`text-[12.5px] sm:text-[13.5px] font-bold leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                                {pickupShort}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 ps-[4px]">
                              <span className="w-[1.5px] h-4 border-s border-dashed border-[#0F8A6C]/70 shrink-0" />
                              <span className={`text-[10px] font-semibold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {ride.distance_km} {tr(lang, 'km', 'کلومیٹر')}
                              </span>
                            </div>
                            <div className="flex items-start gap-1.5 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-[#0F8A6C] shrink-0 mt-0.5" />
                              <p dir="auto" className={`text-[12.5px] sm:text-[13.5px] font-bold leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                                {dropoffShort}
                              </p>
                            </div>
                          </div>

                          {/* Col 2: Clean Time Pill + Days Chip + Expiry (Wraps gracefully below on narrow phones) */}
                          <div className="order-3 col-span-2 sm:col-span-1 sm:order-2 sm:row-start-1 sm:col-start-2 flex flex-row flex-wrap sm:flex-col items-center sm:items-stretch sm:justify-center gap-1.5 min-w-0">
                            <div
                              className={`rounded-xl border px-2 py-1.5 flex items-center gap-1.5 min-w-0 ${
                                isDark
                                  ? 'bg-white/[0.04] border-white/10 text-zinc-100'
                                  : 'bg-[#FAF9F6] border-zinc-200/80 text-zinc-800'
                              }`}
                            >
                              <Clock className="w-3 h-3 text-[#C49218] shrink-0" />
                              <span className="text-[10.5px] sm:text-[11.5px] font-bold truncate">
                                {simpleTimeDisplay}
                              </span>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold max-w-full ${
                                isDark
                                  ? 'bg-white/10 text-zinc-100'
                                  : 'bg-zinc-900 text-white'
                              }`}
                            >
                              <CalendarDays className="w-3 h-3 shrink-0" />
                              <span className="truncate">{shortcutDaysDisplay}</span>
                            </span>
                            <span className={`text-[10px] font-mono font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {expiryLabel}
                            </span>
                          </div>

                          {/* Col 3: Soft Tinted Fare Tray + Crisp Open CTA */}
                          <div
                            className={`order-2 sm:order-3 sm:row-start-1 sm:col-start-3 rounded-2xl border p-2 sm:p-2.5 flex flex-col items-center justify-between gap-2 text-center ${
                              isDark
                                ? 'bg-white/[0.04] border-white/10'
                                : 'bg-[#FAF6EC] border-[#EAE0C8]'
                            }`}
                          >
                            <div className="space-y-0.5">
                              <div className={`text-[9.5px] font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tr(lang, 'Fare', 'کرایہ')}
                              </div>
                              <div className={`font-display text-[14px] sm:text-lg font-black tracking-tight tabular-nums leading-none whitespace-nowrap ${isDark ? 'text-[#F5D266]' : 'text-[#0D0D10]'}`}>
                                Rs. {Number(ride.proposed_fare_pkr).toLocaleString()}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailsRequest(ride);
                              }}
                              className={`pr-no-recolor pr-no-3d w-full min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1 active:scale-[0.97] transition-all whitespace-nowrap ${
                                isDark
                                  ? 'bg-[#F4C430] text-[#0D0D10]'
                                  : 'bg-[#0D0D10] text-white'
                              }`}
                            >
                              <span>{tr(lang, 'Open', 'کھولیں')}</span>
                              <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {statusBanner}
                      </div>
                    );
                  }

                  // =========================================================================
                  // DRIVER MODE #1: GENERAL MODE (Flagship Split Card with Obsidian-Gold Fare Panel)
                  // =========================================================================
                  return (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setDetailsRequest(ride)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setDetailsRequest(ride);
                        }
                      }}
                      style={!isDark && !isRouteSeatRequest ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                      className={`pr-no-3d pr-pop-btn relative rounded-[1.6rem] overflow-hidden cursor-pointer select-none transition-all ${
                        isRouteSeatRequest
                          ? isDark
                            ? 'border-2 border-red-500 bg-red-950/70 text-red-50 shadow-[0_0_24px_rgba(239,68,68,0.38)] ring-1 ring-red-400/50'
                            : 'border-2 border-red-600 bg-red-50 text-red-950 shadow-[0_10px_26px_rgba(220,38,38,0.22)] ring-1 ring-red-500/40'
                          : isDark
                          ? 'border-[1.5px] bg-[#141722] border-white/15 text-white shadow-[0_14px_32px_-10px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.04] hover:border-[#D4A017]/75'
                          : 'border-[1.5px] bg-white border-zinc-200 text-[#0D0D10] shadow-[0_12px_28px_-10px_rgba(15,23,42,0.13),0_2px_8px_-2px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.03] hover:border-[#D4A017]/75'
                      }`}
                    >
                      {routeSeatAlertBanner && <div className="px-3 pt-2.5">{routeSeatAlertBanner}</div>}
                      <div className="flex items-stretch">
                        {/* Left Main Details Section */}
                        <div className="flex-1 min-w-0 p-3.5 sm:p-4 space-y-2.5">
                          {/* Top Badges Strip */}
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wide border ${
                                  isDark
                                    ? 'bg-white/6 border-white/12 text-zinc-100'
                                    : 'bg-[#F8F7F4] border-zinc-200 text-[#18181B]'
                                }`}
                              >
                                {categoryTitle}
                              </span>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-extrabold border border-[#E5C97B] bg-[#FDF6DE] dark:bg-amber-950/45 dark:border-amber-600/40 text-[#7A5706] dark:text-[#F4C430]">
                                {vehicleShort}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span
                                style={{
                                  backgroundColor: isFemale
                                    ? 'var(--pr-female-accent, #EC4899)'
                                    : 'var(--pr-male-accent, #2563EB)',
                                  color: '#FFFFFF',
                                }}
                                className="pr-no-recolor inline-flex items-center px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wide"
                              >
                                {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                              </span>
                              <span className={`text-[10.5px] font-bold tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                                {tr(lang, `Seat: ${seatsNum}`, `سیٹ: ${seatsNum}`)}
                              </span>
                            </div>
                          </div>

                          {/* Pickup -> Dotted Line + km -> Drop-off */}
                          <div className="space-y-1">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="mt-1 w-3 h-3 rounded-full border-2 border-[#0F8A6C] flex items-center justify-center shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#0F8A6C]" />
                              </span>
                              <p dir="auto" className={`text-[13px] sm:text-[14px] font-extrabold leading-snug line-clamp-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                                {pickupShort}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 ps-[5px]">
                              <span className="w-[1.5px] h-3.5 border-s border-dashed border-[#0F8A6C]/70 shrink-0" />
                              <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                <Route className="w-3 h-3 text-[#0F8A6C] shrink-0" />
                                {ride.distance_km} {tr(lang, 'km', 'کلومیٹر')}
                              </span>
                            </div>
                            <div className="flex items-start gap-2 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-[#0F8A6C] fill-[#0F8A6C]/15 shrink-0 mt-0.5" />
                              <p dir="auto" className={`text-[13px] sm:text-[14px] font-extrabold leading-snug line-clamp-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                                {dropoffShort}
                              </p>
                            </div>
                          </div>

                          {/* Compact Schedule & Expiry Row */}
                          <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-bold ${
                                isDark
                                  ? 'bg-white/5 border-white/10 text-zinc-200'
                                  : 'bg-[#FAF9F6] border-zinc-200 text-zinc-800'
                              }`}
                            >
                              <Clock className="w-3 h-3 text-[#C49218] shrink-0" />
                              <span>{simpleTimeDisplay}</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black ${
                                isDark ? 'bg-white/12 text-white' : 'bg-[#0D0D10] text-white'
                              }`}
                            >
                              <CalendarDays className="w-3 h-3 shrink-0" />
                              <span>{shortcutDaysDisplay}</span>
                            </span>
                            <span className={`text-[10px] font-mono font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {expiryLabel}
                            </span>
                          </div>
                        </div>

                        {/* Right Obsidian & Royal Gold Fare Panel (Signature General Mode Split) */}
                        <div className="pr-no-recolor w-[104px] sm:w-[144px] shrink-0 bg-gradient-to-b from-[#1A1C24] via-[#12141B] to-[#0A0B0F] border-s border-[#D4A017]/35 px-2 sm:px-3.5 py-3 sm:py-3.5 flex flex-col items-center justify-between text-center gap-2">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-[#F4C430]/15 border border-[#F4C430]/35 text-[#F5D266] whitespace-nowrap">
                            {alreadyApplied || myPendingOffer
                              ? tr(lang, 'Offer Sent', 'آفر بھیجی')
                              : tr(lang, 'Active', 'ایکٹو')}
                          </span>

                          <div className="space-y-0.5 max-w-full">
                            <div className="text-[9.5px] font-bold uppercase tracking-wider text-zinc-400">
                              {isMonthly ? tr(lang, 'Monthly', 'ماہانہ') : tr(lang, 'Offer', 'کرایہ')}
                            </div>
                            <div className="font-display text-[15px] sm:text-[21px] font-black tracking-tight tabular-nums leading-none text-[#F5D266] whitespace-nowrap">
                              Rs. {Number(ride.proposed_fare_pkr).toLocaleString()}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsRequest(ride);
                            }}
                            className="pr-no-recolor pr-no-3d w-full min-h-[38px] px-2.5 py-2 rounded-xl bg-gradient-to-r from-[#E5B82E] via-[#F4C430] to-[#D4A017] text-[#0D0D10] text-xs sm:text-[13px] font-black inline-flex items-center justify-center gap-1 shadow-[0_6px_16px_rgba(212,160,23,0.35)] active:scale-[0.97] transition-all whitespace-nowrap"
                          >
                            <span>{tr(lang, 'Open', 'کھولیں')}</span>
                            <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {isMonthly && (
                        <div className="px-3.5 pb-2.5 flex items-center justify-between gap-2">
                          <span className={`text-[10.5px] font-bold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {tr(lang, `Admin Phone: ${adminContact.displayPhone}`, `ایڈمن نمبر: ${adminContact.displayPhone}`)}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={adminContact.telHref}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-extrabold"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{tr(lang, 'Call Admin', 'ایڈمن کال')}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                triggerExternalUrl(
                                  adminContact.buildWhatsappUrl(
                                    `Assalam-o-Alaikum Admin, I am Pro Partner (${profile.vehicle_name || 'Captain'}) inquiring about Monthly Pick & Drop ${ride.id} (${ride.pickup_address} -> ${ride.dropoff_address}, Time: ${ride.pickup_time || ''}).`
                                  )
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-extrabold ${
                                isDark
                                  ? 'bg-zinc-900 border-emerald-500/40 text-emerald-300'
                                  : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                              }`}
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>WhatsApp</span>
                            </button>
                          </div>
                        </div>
                      )}
                      {statusBanner && <div className="px-3.5 pb-3 pt-1">{statusBanner}</div>}
                    </div>
                  );
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Sponsored Partner & Driver Offers (Slider Right -> Left or Vertical Landing Feed controlled by Super Admin) */}
      <SponsoredAdsSection
        lang={lang}
        configAds={config?.sponsoredAds}
        audience="partner"
        className="pt-1 px-0.5 sm:px-1"
      />

      {/* RIDE REQUEST DETAILS VIEW (PRO RIDER Signature Top Map + Clean A/B Card + Emerald Elevated Accept + Tactile Offer Chips) */}
      {detailsRequest && (() => {
        const isMonthlyDetail = detailsRequest.booking_mode === 'schedule';
        const isFemaleDetail = isFemaleBooking(detailsRequest);
        const baseFare = Math.max(100, Math.round(Number(detailsRequest.proposed_fare_pkr) || 500));
        const minOffer = Math.max(100, Math.round(baseFare * 0.8));
        const maxOffer = Math.round(baseFare * 1.2);
        const stepSize =
          baseFare >= 5000
            ? Math.max(100, Math.round((baseFare * 0.05) / 50) * 50)
            : 50;
        const quickFare1 = Math.min(
          maxOffer,
          Math.max(baseFare + 10, Math.round((baseFare * 1.1) / 5) * 5)
        );
        const quickFare2 = Math.min(
          maxOffer,
          Math.max(quickFare1 + 10, Math.round((baseFare * 1.18) / 5) * 5)
        );
        const rawDraft = Number(offerDrafts[detailsRequest.id]);
        const currentFare =
          Number.isFinite(rawDraft) && rawDraft > 0
            ? Math.min(maxOffer, Math.max(minOffer, Math.round(rawDraft)))
            : baseFare;

        const detailPickupArea = extractShortAreaName(
          detailsRequest.pickup_address,
          tr(lang, 'Pickup Point', 'پِک اپ پوائنٹ'),
          lang
        );
        const detailDropoffArea = extractShortAreaName(
          detailsRequest.dropoff_address,
          tr(lang, 'Drop-off Point', 'ڈراپ آف پوائنٹ'),
          lang
        );
        const detailPickupTime =
          detailsRequest.booking_mode === 'go_now'
            ? tr(lang, 'Express Now', 'فوری ابھی')
            : detailsRequest.pickup_time || tr(lang, '08:00 AM', '08:00 AM');
        const detailDropoffTime =
          isMonthlyDetail
            ? detailsRequest.expected_dropoff_time || (detailsRequest.return_journey ? '06:00 PM' : '')
            : '';
        const detailTimingRange = isMonthlyDetail
          ? detailDropoffTime
            ? `${detailPickupTime} → ${detailDropoffTime}`
            : detailPickupTime
          : tr(lang, 'Express Now · Live', 'فوری رائیڈ · لائیو');
        const fullRouteMapUrl = getGoogleMapsRouteUrl(
          detailsRequest.pickup_lat,
          detailsRequest.pickup_lng,
          detailsRequest.dropoff_lat,
          detailsRequest.dropoff_lng,
          detailsRequest.pickup_address,
          detailsRequest.dropoff_address
        );
        const scheduleDaysLine = isMonthlyDetail
          ? formatShortcutDaysRange(detailsRequest.schedule_days, lang)
          : tr(lang, 'TODAY', 'آج');
        const workingDaysMonth = resolvePackageTotalDays(detailsRequest);
        const detailVehicleLabel = formatVehicleLabel(
          detailsRequest.vehicle_category_name || detailsRequest.vehicle_category_id || 'Economy',
          lang
        );
        const detailSeats = detailsRequest.seats_requested || 1;
        const routeDistKm = Number(previewRoute?.distanceKm || detailsRequest.distance_km || 5);
        const routeDurMin = Number(
          previewRoute?.durationMin ||
            detailsRequest.duration_min ||
            Math.max(8, Math.round(routeDistKm * 1.8))
        );
        const pickupApproachKm = detailsPickupDistance !== null ? Number(detailsPickupDistance) : null;
        const pickupEtaMin =
          pickupApproachKm !== null ? Math.max(1, Math.round(pickupApproachKm * 2.2)) : null;
        const matchedDetailFleet = (config?.fleet || []).find(
          (f) => f.id === detailsRequest.vehicle_category_id
        );
        const detailCommPct = isMonthlyDetail
          ? Number(detailsRequest.commission_pct ?? config?.monthlyCommissionPct ?? 10)
          : Number(detailsRequest.commission_pct ?? resolveInstantVehicleCommissionPct(matchedDetailFleet, config));
        const detailCommSamplePkr = Math.round((baseFare * detailCommPct) / 100);
        const passengerDisplayName =
          detailsRequest.passenger_name?.trim() ||
          tr(lang, 'Passenger', 'مسافر');

        return (
          <div
            data-pr-modal="true"
            onClick={() => setDetailsRequest(null)}
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-md sm:max-w-lg rounded-t-[2rem] sm:rounded-[2rem] border shadow-2xl overflow-hidden flex flex-col h-[92dvh] sm:h-auto sm:max-h-[93dvh] ${
                isDark
                  ? 'bg-[#12141B] border-white/15 text-white'
                  : 'bg-[#FAF9F6] border-zinc-200/90 text-[#0D0D10]'
              }`}
            >
              {/* 1. CLEAN TOP NAVIGATION BAR (< Back | Ride Request | Chat & Maps) */}
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${
                  isDark ? 'bg-[#151822] border-white/10' : 'bg-white border-zinc-200/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setDetailsRequest(null)}
                  aria-label={tr(lang, 'Back', 'واپس')}
                  className={`pr-no-3d w-9 h-9 rounded-full border border-b-2 flex items-center justify-center shadow-xs transition-all active:translate-y-px cursor-pointer ${
                    isDark
                      ? 'bg-white/8 border-white/15 text-white hover:bg-white/15'
                      : 'bg-white border-zinc-200 border-b-zinc-300 text-[#0D0D10] hover:bg-zinc-50'
                  }`}
                >
                  <ChevronLeft className={`w-4.5 h-4.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>

                <div className="min-w-0 flex flex-col items-center text-center">
                  <h3 className="font-display text-[16px] sm:text-[18px] font-black tracking-tight truncate">
                    {tr(lang, 'Ride Request', 'رائیڈ درخواست')}
                  </h3>
                  <span
                    className={`mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums border ${
                      isDark
                        ? 'bg-[#F4C430]/15 border-[#F4C430]/40 text-[#F4C430]'
                        : 'bg-amber-50 border-amber-300/80 text-amber-900'
                    }`}
                  >
                    <Clock className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate max-w-[175px]">{detailTimingRange}</span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (!detailsRequest.partner_id) {
                        toast.info(
                          tr(
                            lang,
                            'In-app chat & masked call unlock once you accept/get assigned this ride. Review details & tap Accept below.',
                            'مسافر سے چیٹ اور ان ایپ کال رائیڈ قبول/تفویض ہونے کے بعد کھلتی ہے۔ براہِ کرم نیچے سے قبول یا آفر کریں۔'
                          )
                        );
                        return;
                      }
                      setInstantCommTarget({ booking: detailsRequest, tab: 'chat' });
                    }}
                    aria-label={tr(lang, 'Message Passenger', 'مسافر کو میسج کریں')}
                    className={`pr-no-3d w-9 h-9 rounded-full border border-b-2 flex items-center justify-center shadow-xs transition-all active:translate-y-px cursor-pointer ${
                      isDark
                        ? 'bg-white/8 border-white/15 text-white hover:bg-white/15'
                        : 'bg-white border-zinc-200 border-b-zinc-300 text-[#0D0D10] hover:bg-zinc-50'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <a
                    href={fullRouteMapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={tr(lang, 'Open Google Maps', 'گوگل میپ کھولیں')}
                    className={`w-9 h-9 rounded-full border border-b-2 flex items-center justify-center shadow-xs transition-all active:translate-y-px ${
                      isDark
                        ? 'bg-white/8 border-white/15 text-white hover:bg-white/15'
                        : 'bg-white border-zinc-200 border-b-zinc-300 text-[#0D0D10] hover:bg-zinc-50'
                    }`}
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>

              {/* 2. TALL CRISP STREET ROUTE MAP WITH CLEAN FLOATING CALLOUT PILLS */}
              <div className="relative h-[16rem] sm:h-[18rem] shrink-0 bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                <StreetMap
                  pickup={{
                    label: detailsRequest.pickup_address,
                    lat: detailsRequest.pickup_lat,
                    lng: detailsRequest.pickup_lng,
                  }}
                  dropoff={{
                    label: detailsRequest.dropoff_address,
                    lat: detailsRequest.dropoff_lat,
                    lng: detailsRequest.dropoff_lng,
                  }}
                  livePartner={driverGps ? { lat: driverGps.lat, lng: driverGps.lng, label: 'You' } : null}
                  route={previewRoute}
                  zones={zones}
                  demandData={demandData}
                  demandAudience="partner"
                  showDemandLayer={false}
                  hideDistanceOverlay
                  hideMapControls
                  heightClass="h-full w-full"
                />

                {/* Clean White Floating Route Duration / Distance Callout (Top Left) */}
                <div className="pointer-events-none absolute top-3 left-3 z-20 max-w-[68%]">
                  <div className="px-3 py-1.5 rounded-xl bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border border-zinc-200/90 dark:border-white/15 shadow-lg leading-tight">
                    <div className="text-[11px] font-black text-[#0D0D10] dark:text-white truncate">
                      {tr(lang, `Trip → ${detailDropoffArea}`, `سفر ← ${detailDropoffArea}`)}
                    </div>
                    <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {routeDurMin} {tr(lang, 'min', 'منٹ')} ({routeDistKm} km)
                    </div>
                  </div>
                </div>

                {/* Clean White Floating Approach ETA Pill (Bottom Right above sheet curve) */}
                <div className="pointer-events-none absolute bottom-6 right-3 z-20">
                  <div className="px-3 py-1.5 rounded-xl bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border border-zinc-200/90 dark:border-white/15 shadow-lg leading-tight text-right">
                    <div className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                      {tr(lang, 'Pickup Approach', 'پِک اپ تک فاصلہ')}
                    </div>
                    <div className="text-[11.5px] font-black text-[#0D0D10] dark:text-white tabular-nums">
                      {pickupApproachKm !== null && pickupEtaMin !== null
                        ? tr(
                            lang,
                            `~${pickupEtaMin} min · ${pickupApproachKm.toFixed(1)} km away`,
                            `~${pickupEtaMin} منٹ · ${pickupApproachKm.toFixed(1)} کلومیٹر دور`
                          )
                        : tr(lang, 'Pickup GPS Pending', 'لوکیشن آن کریں')}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. OVERLAPPING CRISP BOTTOM SHEET BODY */}
              <div
                className={`relative z-20 -mt-4 flex-1 min-h-0 overflow-y-auto rounded-t-[1.75rem] px-4 sm:px-5 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 shadow-[0_-10px_28px_-10px_rgba(0,0,0,0.18)] ${
                  isDark ? 'bg-[#12141B]' : 'bg-[#FAF9F6]'
                }`}
              >
                {/* Sheet Grab Handle */}
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/25 mx-auto" />

                {/* Clean Framed Fare + Passenger + A->B Card (Mockup 1 Layout) */}
                <div
                  className={`rounded-2xl border p-3.5 space-y-2.5 shadow-[0_6px_18px_-6px_rgba(13,13,16,0.10)] ${
                    isDark ? 'bg-[#181B24] border-white/12' : 'bg-white border-zinc-200/90'
                  }`}
                >
                  {/* Top Row: Fare Left | Compact Passenger Pill Right */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <span className={`block text-[11.5px] font-bold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tr(lang, `Trip Route: ${routeDistKm} km · ~${routeDurMin} min`, `روٹ: ${routeDistKm} کلومیٹر · ~${routeDurMin} منٹ`)}
                      </span>
                      <div className="font-display text-[25px] sm:text-[28px] font-black tracking-tight tabular-nums leading-tight">
                        PKR {baseFare.toLocaleString()}
                      </div>
                    </div>

                    <div
                      className={`shrink-0 max-w-[54%] rounded-xl border px-2.5 py-1.5 flex items-center gap-2 ${
                        isDark ? 'bg-white/6 border-white/12' : 'bg-[#FAF9F6] border-zinc-200/90'
                      }`}
                    >
                      <img
                        src={getPassengerAvatar(detailsRequest.passenger_id || detailsRequest.id)}
                        alt={passengerDisplayName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-zinc-300 dark:border-white/15 bg-zinc-100 shrink-0"
                      />
                      <div className="min-w-0 leading-tight">
                        <span className="block text-[11px] font-black truncate">
                          {passengerDisplayName}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          <span>4.9 · {detailPickupTime}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Crisp Vertical A -> Dotted Line -> B Connector */}
                  <div className="space-y-1 pt-0.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="pr-no-recolor mt-0.5 w-5 h-5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                        A
                      </span>
                      <p dir="auto" className="text-[13.5px] sm:text-[14.5px] font-extrabold leading-snug break-words">
                        {detailPickupArea}
                      </p>
                    </div>
                    <div className="ps-[9px]">
                      <span className={`block w-[1.5px] h-3 border-s-2 border-dashed ${isDark ? 'border-zinc-600' : 'border-zinc-300'}`} />
                    </div>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="pr-no-recolor mt-0.5 w-5 h-5 rounded-full bg-[#059669] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                        B
                      </span>
                      <p dir="auto" className="text-[13.5px] sm:text-[14.5px] font-extrabold leading-snug break-words">
                        {detailDropoffArea}
                      </p>
                    </div>
                  </div>

                  {/* Clean Bordered Meta Chips */}
                  <div className="flex items-center flex-wrap gap-1.5 pt-1">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-extrabold ${
                        isDark ? 'bg-white/8 border-white/15 text-zinc-100' : 'bg-[#FAF9F6] border-zinc-200 text-[#0D0D10]'
                      }`}
                    >
                      {detailVehicleLabel}
                    </span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${
                        isFemaleDetail
                          ? 'bg-pink-500/12 border-pink-400/35 text-pink-600 dark:text-pink-300'
                          : isDark
                          ? 'bg-white/8 border-white/15 text-zinc-300'
                          : 'bg-[#FAF9F6] border-zinc-200 text-zinc-700'
                      }`}
                    >
                      {isFemaleDetail ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')} · {detailSeats}{' '}
                      {tr(lang, detailSeats > 1 ? 'Seats' : 'Seat', 'سیٹ')}
                    </span>
                    {isMonthlyDetail && (
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${
                          isDark ? 'bg-amber-500/15 border-amber-500/30 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {scheduleDaysLine} · {workingDaysMonth}d
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-extrabold tabular-nums ${
                        isDark
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{detailTimingRange}</span>
                    </span>
                  </div>

                  {detailsRequest.notes && (
                    <p className={`text-[11.5px] font-semibold leading-snug pt-0.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {detailsRequest.notes}
                    </p>
                  )}
                </div>

                {/* Driver SOP & Commission Policy Strip */}
                <div
                  className={`rounded-2xl border px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] leading-snug ${
                    isDark
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                      : 'bg-amber-50/90 border-amber-200 text-amber-950'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-black">
                      {isMonthlyDetail
                        ? tr(
                            lang,
                            `Monthly Package · ${detailCommPct}% App Commission (Est. Rs. ${detailCommSamplePkr.toLocaleString()} balance)`,
                            `ماہانہ پیکج · ${detailCommPct}% ایپ کمیشن (تقریباً Rs. ${detailCommSamplePkr.toLocaleString()} بیلنس)`
                          )
                        : detailCommPct <= 0
                        ? tr(lang, 'Instant Ride: FREE (0% Commission)', 'فوری رائیڈ: بالکل مفت (0% کمیشن)')
                        : tr(
                            lang,
                            `Instant Ride · ${detailCommPct}% Commission (Rs. ${detailCommSamplePkr.toLocaleString()})`,
                            `فوری رائیڈ · ${detailCommPct}% کمیشن (Rs. ${detailCommSamplePkr.toLocaleString()})`
                          )}
                    </div>
                    <div className={isDark ? 'text-amber-200/90' : 'text-amber-900'}>
                      {isMonthlyDetail
                        ? tr(
                            lang,
                            'All deals & payments must stay strictly inside PRO RIDER AI (Example: Rs. 20k = 2k; Rs. 30k = 3k balance).',
                            'تمام ڈیلنگ صرف ایپ کے ذریعے کریں، ڈائریکٹ ڈیل ممنوع ہے (مثال: 20,000 = 2,000 بیلنس؛ 30,000 = 3,000 بیلنس)۔'
                          )
                        : tr(
                            lang,
                            'Complete pickup, chat & payment strictly inside PRO RIDER AI — direct off-app deals are prohibited.',
                            'پِک اپ، چیٹ اور ادائیگی صرف PRO RIDER AI ایپ کے ذریعے کریں — براہِ راست ڈیل ممنوع ہے۔'
                          )}
                    </div>
                  </div>
                </div>

                {/* 4. RAISED RICH EMERALD GREEN ACCEPT CTA (PRO RIDER Signature — Never Lime Clone) */}
                <button
                  type="button"
                  disabled={busyId === detailsRequest.id}
                  onClick={() => {
                    if (isMonthlyDetail) {
                      void handleAccept(detailsRequest.id);
                    } else {
                      void handleCounter(detailsRequest.id, baseFare);
                    }
                  }}
                  className="pr-no-3d pr-no-recolor w-full min-h-[54px] px-5 rounded-2xl bg-gradient-to-b from-[#10B981] via-[#059669] to-[#047857] hover:brightness-105 active:translate-y-[1px] active:scale-[0.99] text-white font-display text-[17px] font-black border border-[#047857] border-b-[3px] border-b-[#065F46] shadow-[0_8px_18px_-4px_rgba(5,150,105,0.52),inset_0_1px_0_rgba(255,255,255,0.35)] flex items-center justify-center gap-2 transition-all disabled:opacity-55 cursor-pointer"
                >
                  {busyId === detailsRequest.id ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  ) : null}
                  <span>
                    {isMonthlyDetail
                      ? tr(
                          lang,
                          `Accept for PKR ${baseFare.toLocaleString()}`,
                          `PKR ${baseFare.toLocaleString()} میں قبول کریں`
                        )
                      : tr(
                          lang,
                          `Accept · Send Offer PKR ${baseFare.toLocaleString()}`,
                          `قبول / آفر بھیجیں PKR ${baseFare.toLocaleString()}`
                        )}
                  </span>
                </button>

                {/* 5. OFFER YOUR FARE (RAISED TACTILE 3D CHIPS + CUSTOM PKR >) */}
                <div className="space-y-2">
                  <p className={`text-center text-[12.5px] font-bold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Offer your fare', 'اپنا کرایہ آفر کریں')}
                  </p>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={busyId === detailsRequest.id}
                      onClick={() => void handleCounter(detailsRequest.id, quickFare1)}
                      className={`pr-no-3d min-h-[46px] px-2 rounded-xl font-display text-[14px] sm:text-[15px] font-extrabold tabular-nums border border-b-[3px] transition-all active:translate-y-[1px] active:scale-[0.98] disabled:opacity-55 cursor-pointer ${
                        isDark
                          ? 'bg-[#1D212C] hover:bg-[#252A38] text-white border-white/15 border-b-black/60 shadow-[0_4px_12px_rgba(0,0,0,0.4)]'
                          : 'bg-white hover:bg-zinc-50 text-[#0D0D10] border-zinc-200 border-b-zinc-300 shadow-[0_4px_12px_-2px_rgba(13,13,16,0.10),inset_0_1px_0_#FFFFFF]'
                      }`}
                    >
                      PKR {quickFare1.toLocaleString()}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === detailsRequest.id}
                      onClick={() => void handleCounter(detailsRequest.id, quickFare2)}
                      className={`pr-no-3d min-h-[46px] px-2 rounded-xl font-display text-[14px] sm:text-[15px] font-extrabold tabular-nums border border-b-[3px] transition-all active:translate-y-[1px] active:scale-[0.98] disabled:opacity-55 cursor-pointer ${
                        isDark
                          ? 'bg-[#1D212C] hover:bg-[#252A38] text-white border-white/15 border-b-black/60 shadow-[0_4px_12px_rgba(0,0,0,0.4)]'
                          : 'bg-white hover:bg-zinc-50 text-[#0D0D10] border-zinc-200 border-b-zinc-300 shadow-[0_4px_12px_-2px_rgba(13,13,16,0.10),inset_0_1px_0_#FFFFFF]'
                      }`}
                    >
                      PKR {quickFare2.toLocaleString()}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === detailsRequest.id}
                      onClick={() => setDetailsCustomOfferOpen((v) => !v)}
                      className={`pr-no-3d min-h-[46px] px-2 rounded-xl font-display text-[14px] sm:text-[15px] font-extrabold inline-flex items-center justify-center gap-1 border border-b-[3px] transition-all active:translate-y-[1px] active:scale-[0.98] disabled:opacity-55 cursor-pointer ${
                        detailsCustomOfferOpen
                          ? 'pr-no-recolor bg-[#0D0D10] text-emerald-400 border-[#0D0D10] border-b-black shadow-md'
                          : isDark
                          ? 'bg-[#1D212C] hover:bg-[#252A38] text-white border-white/15 border-b-black/60 shadow-[0_4px_12px_rgba(0,0,0,0.4)]'
                          : 'bg-white hover:bg-zinc-50 text-[#0D0D10] border-zinc-200 border-b-zinc-300 shadow-[0_4px_12px_-2px_rgba(13,13,16,0.10),inset_0_1px_0_#FFFFFF]'
                      }`}
                    >
                      <span>{tr(lang, 'Custom PKR', 'اپنی قیمت')}</span>
                      <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${detailsCustomOfferOpen ? 'rotate-90' : ''}`} />
                    </button>
                  </div>

                  {detailsCustomOfferOpen && (
                    <div
                      className={`rounded-2xl border p-2.5 flex items-center gap-2 shadow-sm ${
                        isDark ? 'bg-white/5 border-white/15' : 'bg-white border-zinc-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={currentFare <= minOffer || busyId === detailsRequest.id}
                        onClick={() =>
                          setOfferDrafts((d) => ({
                            ...d,
                            [detailsRequest.id]: String(Math.max(minOffer, currentFare - stepSize)),
                          }))
                        }
                        aria-label={tr(lang, 'Decrease fare offer', 'کرایہ کم کریں')}
                        className="pr-no-3d w-9 h-9 rounded-xl border border-b-2 border-zinc-300 dark:border-white/20 bg-white dark:bg-white/10 flex items-center justify-center shrink-0 disabled:opacity-35 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <input
                        type="number"
                        inputMode="numeric"
                        min={minOffer}
                        max={maxOffer}
                        value={currentFare}
                        onChange={(e) =>
                          setOfferDrafts((d) => ({
                            ...d,
                            [detailsRequest.id]: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-0 h-9 rounded-xl border border-zinc-300 dark:border-white/20 bg-white dark:bg-[#0D0D10] px-2.5 text-center font-mono font-black text-sm tabular-nums focus:outline-none"
                      />

                      <button
                        type="button"
                        disabled={currentFare >= maxOffer || busyId === detailsRequest.id}
                        onClick={() =>
                          setOfferDrafts((d) => ({
                            ...d,
                            [detailsRequest.id]: String(Math.min(maxOffer, currentFare + stepSize)),
                          }))
                        }
                        aria-label={tr(lang, 'Increase fare offer', 'کرایہ بڑھائیں')}
                        className="pr-no-3d w-9 h-9 rounded-xl border border-b-2 border-zinc-300 dark:border-white/20 bg-white dark:bg-white/10 flex items-center justify-center shrink-0 disabled:opacity-35 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={busyId === detailsRequest.id}
                        onClick={() => void handleCounter(detailsRequest.id, currentFare)}
                        className="pr-no-3d pr-no-recolor h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 border-b-2 border-b-emerald-900 text-xs font-black shrink-0 shadow-sm active:translate-y-px cursor-pointer"
                      >
                        {tr(lang, 'Send', 'بھیجیں')}
                      </button>
                    </div>
                  )}
                </div>

                {/* 6. RAISED TACTILE SKIP & CLOSE BAR */}
                <div className="flex items-center gap-2.5 pt-0.5">
                  <button
                    type="button"
                    disabled={busyId === detailsRequest.id}
                    onClick={() => handleCancelDecline(detailsRequest.id)}
                    className={`pr-no-3d min-h-[46px] px-5 rounded-2xl text-[14px] font-bold border border-b-[3px] transition-all active:translate-y-[1px] cursor-pointer ${
                      isDark
                        ? 'bg-white/8 hover:bg-white/14 text-zinc-200 border-white/15 border-b-black/60'
                        : 'bg-white hover:bg-zinc-50 text-zinc-600 border-zinc-200 border-b-zinc-300 shadow-[0_3px_10px_rgba(13,13,16,0.07)]'
                    }`}
                  >
                    {tr(lang, 'Skip', 'چھوڑیں')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailsRequest(null)}
                    className={`pr-no-3d flex-1 min-h-[46px] rounded-2xl text-[15px] font-black border border-b-[3px] transition-all active:translate-y-[1px] cursor-pointer ${
                      isDark
                        ? 'bg-white/14 hover:bg-white/20 text-white border-white/20 border-b-black/70'
                        : 'bg-[#0D0D10] hover:bg-[#1E2028] text-white border-[#0D0D10] border-b-black shadow-[0_6px_14px_rgba(13,13,16,0.22)]'
                    }`}
                  >
                    {tr(lang, 'Close', 'بند کریں')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Live Demand Heatmap Modal */}
      {heatmapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col bg-white border-ds-gold/50 text-ds-text">
            <div className="bg-gradient-to-r from-ds-surface-gold via-ds-surface-warm to-white text-ds-text px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-ds-gold/40">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className={`w-5 h-5 ${peakHeatScore >= 65 ? 'text-red-500 animate-pulse' : 'text-ds-gold'}`} />
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold truncate">
                    {lang === 'ur' ? 'لائیو ڈیمانڈ ہیٹ میپ' : 'Live Demand Heatmap'}
                  </h3>
                  <p className="text-ds-micro text-zinc-600 truncate">
                    {hottestZone
                      ? `${tr(lang, 'Peak Heat:', 'سب سے زیادہ رش:')} ${hottestZone.areaName} (${hottestZone.surgeMultiplier.toFixed(1)}x)`
                      : tr(lang, 'Real-time city demand & red zones', 'شہر میں لائیو ڈیمانڈ اور ریڈ زونز')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHeatmapModalOpen(false)}
                className="p-2 rounded-xl hover:bg-amber-100 text-zinc-600"
                aria-label={tr(lang, 'Close heatmap modal', 'ہیٹ میپ بند کریں')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              <StreetMap
                zones={zones}
                demandData={demandData}
                demandAudience="partner"
                showDemandLayer={true}
                focusTarget={focusTarget}
                heightClass="h-[18.125rem] sm:h-[21.25rem]"
              />

              {sortedHotspots.length > 0 && (
                <div className="rounded-2xl border overflow-hidden divide-y border-ds-border-warm divide-ds-border-warm/60 bg-white">
                  {sortedHotspots.slice(0, 5).map((hs) => {
                    const score = Math.min(100, hs.demandScore + hs.openRequests * 10);
                    const barColor =
                      score >= 82
                        ? 'bg-[#991B1B]'
                        : score >= 65
                        ? 'bg-red-600'
                        : score >= 45
                        ? 'bg-orange-500'
                        : 'bg-emerald-600';
                    return (
                      <button
                        key={hs.id}
                        type="button"
                        onClick={() =>
                          setFocusTarget({ lat: hs.lat, lng: hs.lng, zoom: 13, ts: Date.now() })
                        }
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors hover:bg-amber-50/60"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate text-ds-text">{hs.areaName}</div>
                          <div className="text-ds-micro text-zinc-500">
                            {hs?.city || 'Islamabad'} · {hs?.openRequests ?? 0} {tr(lang, 'open', 'اوپن')} · {hs?.activeBookings ?? 0}{' '}
                            {tr(lang, 'active', 'جاری')}
                          </div>
                          <div className="mt-1.5 h-1.5 w-full max-w-[11.25rem] rounded-full overflow-hidden bg-zinc-100">
                            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(15, score)}%` }} />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded text-ds-2xs font-bold uppercase ${
                              score >= 80
                                ? 'bg-[#991B1B] text-white border border-red-700'
                                : score >= 65
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : score >= 45
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {score >= 80
                              ? tr(lang, 'Red Hot', 'انتہائی مصروف')
                              : score >= 65
                              ? tr(lang, 'High Heat', 'زیادہ رش')
                              : score >= 45
                              ? tr(lang, 'Busy', 'مصروف')
                              : tr(lang, 'Normal', 'معمول')}
                          </span>
                          <span className="font-mono text-xs font-bold tabular-nums w-11 text-right text-ds-text">
                            {hs.surgeMultiplier.toFixed(2)}x
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DIGITAL FULL-MAP GLANCEABLE INCOMING RIDE CALL HUD */}
      {!suppressLocalIncomingHud && isCallAlertActive && effectiveRingSec > 0 && negotiationRide && profile.is_online === 1 && instantOptIn && (() => {
        const driverPickupKm = driverGps
          ? haversineDistanceKm(driverGps.lat, driverGps.lng, negotiationRide.pickup_lat, negotiationRide.pickup_lng).toFixed(1)
          : '1.2';
        const baseFare = negotiationRide.proposed_fare_pkr || 500;
        const ringPct = Math.max(4, Math.round((ringSecondsLeft / Math.max(1, effectiveRingSec)) * 100));
        const pickupShort = extractShortAreaName(negotiationRide.pickup_address) || negotiationRide.pickup_address;
        const dropoffShort = extractShortAreaName(negotiationRide.dropoff_address) || negotiationRide.dropoff_address;
        const tripKm = Number(negotiationRide.distance_km || 5).toFixed(1);

        const rideShortCode = `PR-${String(negotiationRide.id || '6494').slice(-4).toUpperCase()}`;
        const passengerDisplay = negotiationRide.passenger_name || tr(lang, 'Passenger', 'مسافر');

        if (isProExpress) {
          return (
            <div
              data-pr-modal="true"
              className="fixed inset-0 z-50 bg-[#080C14] text-white flex flex-col justify-between overflow-y-auto animate-in fade-in duration-200"
            >
              {/* Softly Dimmed Live Express Map Backdrop */}
              <div className="pointer-events-none fixed inset-0 opacity-35 saturate-50 contrast-125">
                <StreetMap
                  pickup={{
                    label: negotiationRide.pickup_address,
                    lat: negotiationRide.pickup_lat,
                    lng: negotiationRide.pickup_lng,
                  }}
                  dropoff={{
                    label: negotiationRide.dropoff_address,
                    lat: negotiationRide.dropoff_lat,
                    lng: negotiationRide.dropoff_lng,
                  }}
                  livePartner={driverGps ? { lat: driverGps.lat, lng: driverGps.lng, label: 'You' } : null}
                  liveRouteTarget={driverGps ? 'pickup' : null}
                  fitFocusMode="route"
                  zones={zones}
                  demandData={demandData}
                  demandAudience="partner"
                  showDemandLayer={false}
                  hideMapControls
                  showMapTypeSwitcher={false}
                  onNavMetrics={setIncomingNavMetrics}
                  heightClass="h-full w-full"
                />
              </div>
              <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#070B12]/90 via-[#0B111C]/78 to-[#070B12]/95 backdrop-blur-[2px]" />

              {/* Top Countdown Progress Line */}
              <div className="fixed top-0 inset-x-0 h-1 bg-white/10 z-30">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 via-[#F4C430] to-rose-500 transition-all duration-700"
                  style={{ width: `${ringPct}%` }}
                />
              </div>

              <div className="relative z-20 flex-1 flex flex-col items-center justify-between max-w-md w-full mx-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.1rem,env(safe-area-inset-bottom))] gap-3">
                {/* Top Header Capsule + Mute/Close */}
                <div className="w-full flex items-center justify-between gap-2 pt-1">
                  <div className="pr-no-recolor inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-md shadow-lg min-w-0">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/25 border border-emerald-400/70 flex items-center justify-center shrink-0">
                      <PhoneIncoming className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
                    </span>
                    <span className="text-[11px] font-extrabold text-zinc-100 truncate">
                      {tr(lang, 'Incoming Express Call · Rider Calling', 'ایکسپریس رائیڈ کال · مسافر')}
                    </span>
                    <span className="font-mono text-[10.5px] font-black text-[#F4C430] tabular-nums shrink-0">
                      {ringSecondsLeft}s
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (bellSound === 'muted') {
                          unlockRideBellAudio();
                          onChangeBellSound('classic_bell');
                        } else {
                          stopRideBell();
                          onChangeBellSound('muted');
                        }
                      }}
                      aria-label={tr(lang, 'Toggle ringtone sound', 'آواز آن/آف')}
                      className="pr-no-recolor w-9 h-9 rounded-full bg-white/10 border border-white/20 text-ds-gold-bright flex items-center justify-center backdrop-blur-md"
                    >
                      {bellSound === 'muted' ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopRideBell();
                        ringedRideIdsRef.current.add(negotiationRide.id);
                        setNegotiationRide(null);
                        onDismissIncomingNotice?.();
                      }}
                      aria-label={tr(lang, 'Minimize call', 'بند کریں')}
                      className="pr-no-recolor w-9 h-9 rounded-full bg-white/10 border border-white/20 text-white flex items-center justify-center backdrop-blur-md"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Center Circular Passenger Avatar + Star Rating + Pickup Pill */}
                <div className="flex flex-col items-center text-center space-y-2 my-auto">
                  <div className="relative">
                    <div className="w-24 h-24 rounded-full p-1 bg-gradient-to-b from-white/80 to-white/25 shadow-[0_0_32px_rgba(16,185,129,0.28)]">
                      <img
                        src={getPassengerAvatar(negotiationRide.passenger_id || negotiationRide.id)}
                        alt={passengerDisplay}
                        className="w-full h-full rounded-full object-cover bg-zinc-800"
                      />
                    </div>
                    <span className="pr-no-recolor absolute -bottom-1 right-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#151A24] border border-white/25 text-white text-[11px] font-black shadow-md">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      <span>4.9</span>
                    </span>
                  </div>

                  <div>
                    <h3 className="font-display text-2xl font-black tracking-tight text-white">
                      {tr(lang, `Passenger: ${passengerDisplay}`, `مسافر: ${passengerDisplay}`)}
                    </h3>
                    <p className="text-xs font-semibold text-zinc-300 mt-0.5 tabular-nums">
                      {tr(lang, `Incoming Call... · Ride #${rideShortCode}`, `آنے والی کال... · رائیڈ #${rideShortCode}`)}
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-md text-xs font-bold text-zinc-100 max-w-full">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">
                      {tr(lang, `Pickup: ${pickupShort}`, `پِک اپ: ${pickupShort}`)}
                    </span>
                  </div>
                </div>

                {/* Middle Glass Request & Fare Card */}
                <div className="w-full rounded-2xl bg-[#131924]/88 border border-white/15 backdrop-blur-xl p-3.5 shadow-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                      <span className="text-xs font-extrabold text-zinc-200 truncate">
                        {tr(lang, 'Current Request', 'موجودہ رائیڈ')} ·{' '}
                        <span className="text-[#F5D266] font-mono text-sm font-black">
                          Rs. {negotiatedFare.toLocaleString()}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {[-50, +50].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => setNegotiatedFare((f) => Math.max(150, f + delta))}
                          className={`pr-no-recolor px-2 py-0.5 rounded-lg font-mono text-[10.5px] font-black border ${
                            delta > 0
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                              : 'bg-white/10 border-white/20 text-zinc-200'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[13px] font-extrabold text-white pl-1">
                    <span className="truncate">{pickupShort}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                    <span className="truncate">{dropoffShort}</span>
                    <span className="ml-auto font-mono text-[10.5px] font-bold text-emerald-300 shrink-0">
                      {incomingNavMetrics
                        ? `${incomingNavMetrics.distanceKm} km`
                        : `${driverPickupKm} km`}
                      {' · '}
                      {tripKm} km
                    </span>
                  </div>

                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-zinc-300">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        {tr(lang, 'Ride & call protected inside PRO RIDER AI', 'کال اور رائیڈ ایپ کے اندر مکمل محفوظ ہیں')}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Big Circular Decline & Accept Call Buttons */}
                <div className="w-full flex items-center justify-around pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleCancelDecline(negotiationRide.id);
                      setNegotiationRide(null);
                    }}
                    className="pr-no-recolor flex flex-col items-center gap-1.5 group cursor-pointer"
                  >
                    <span className="w-16 h-16 rounded-full bg-rose-600 group-hover:bg-rose-500 border-2 border-rose-300/40 text-white shadow-[0_0_26px_rgba(225,29,72,0.55)] flex items-center justify-center transition-transform group-active:scale-95">
                      <PhoneOff className="w-7 h-7" />
                    </span>
                    <span className="text-xs font-black text-white">
                      {tr(lang, 'Decline', 'کاٹیں')}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {tr(lang, 'Decline Call', 'رائیڈ مسترد')}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyId === negotiationRide.id}
                    onClick={async () => {
                      const rideId = negotiationRide.id;
                      const chosenFare = negotiatedFare;
                      ringedRideIdsRef.current.add(rideId);
                      setNegotiationRide(null);
                      await handleCounter(rideId, chosenFare);
                    }}
                    className="pr-no-recolor flex flex-col items-center gap-1.5 group cursor-pointer disabled:opacity-60"
                  >
                    <span className="w-16 h-16 rounded-full bg-emerald-500 group-hover:bg-emerald-400 border-2 border-emerald-200/60 text-white shadow-[0_0_30px_rgba(16,185,129,0.65)] flex items-center justify-center transition-transform group-active:scale-95">
                      <PhoneIncoming className="w-7 h-7" />
                    </span>
                    <span className="text-xs font-black text-white">
                      {negotiatedFare === baseFare
                        ? tr(lang, 'Accept', 'قبول کریں')
                        : tr(lang, `Offer ${negotiatedFare}`, `آفر ${negotiatedFare}`)}
                    </span>
                    <span className="text-[10px] text-emerald-300 font-bold tabular-nums">
                      Rs. {negotiatedFare.toLocaleString()}
                    </span>
                  </button>
                </div>

                {/* Bottom Quick-Message Bar */}
                <button
                  type="button"
                  disabled={busyId === negotiationRide.id}
                  onClick={async () => {
                    const rideId = negotiationRide.id;
                    const chosenFare = negotiatedFare;
                    ringedRideIdsRef.current.add(rideId);
                    setNegotiationRide(null);
                    await handleCounter(rideId, chosenFare);
                    toast.success(tr(lang, 'Sent "On my way" offer to passenger! Waiting for acceptance.', '"میں راستے میں ہوں" آفر مسافر کو بھیج دی گئی! منظوری کا انتظار ہے۔'));
                  }}
                  className="pr-no-recolor w-full py-2.5 px-3.5 rounded-xl bg-white/8 hover:bg-white/12 border border-white/15 backdrop-blur-md text-[11px] font-semibold text-zinc-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                  <span className="truncate">
                    {tr(lang, 'Accept & Reply ("I am arriving", "On my way")', 'قبول کر کے پیغام بھیجیں ("میں پہنچ رہا ہوں")')}
                  </span>
                </button>
              </div>
            </div>
          );
        }

        return (
          <div data-pr-modal="true" className="fixed inset-0 z-50 bg-[#0B0C10] flex flex-col overflow-y-auto animate-in fade-in duration-200">
            {/* UPPER LIVE FULL-BLEED MAP CANVAS (Pickup → Dropoff Route Always Visible) */}
            <div className="relative flex-1 min-h-[34dvh] sm:min-h-[42dvh] w-full">
              <StreetMap
                pickup={{
                  label: negotiationRide.pickup_address,
                  lat: negotiationRide.pickup_lat,
                  lng: negotiationRide.pickup_lng,
                }}
                dropoff={{
                  label: negotiationRide.dropoff_address,
                  lat: negotiationRide.dropoff_lat,
                  lng: negotiationRide.dropoff_lng,
                }}
                livePartner={driverGps ? { lat: driverGps.lat, lng: driverGps.lng, label: 'You' } : null}
                liveRouteTarget={driverGps ? 'pickup' : null}
                fitFocusMode="route"
                zones={zones}
                demandData={demandData}
                demandAudience="partner"
                showDemandLayer={false}
                hideMapControls
                onNavMetrics={setIncomingNavMetrics}
                heightClass="h-full min-h-[34dvh] sm:min-h-[42dvh]"
              />

              {/* Subtle Top Scrim for Legible Floating Digital HUD */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 via-black/40 to-transparent z-20" />

              {/* Floating Digital Top HUD Strip: Countdown Ring + Pickup ETA + Mute + Close */}
              <div className="absolute top-3 inset-x-3 z-30 flex items-center justify-between gap-2">
                <div className="pr-no-recolor inline-flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[#0D0F16]/92 backdrop-blur-md border border-ds-gold/60 text-white shadow-xl">
                  <div className="relative w-9 h-9 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center shrink-0">
                    <span className="font-mono text-xs font-black text-emerald-300 tabular-nums">
                      {ringSecondsLeft}s
                    </span>
                  </div>
                  <div className="leading-tight">
                    <div className="flex items-center gap-1.5">
                      <PhoneIncoming className="w-3.5 h-3.5 text-emerald-400 animate-bounce" />
                      <span className="text-[11px] font-black uppercase tracking-wider text-ds-gold-bright">
                        {tr(lang, 'Incoming Ride Call', 'آنے والی رائیڈ کال')}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] font-bold text-zinc-200 tabular-nums mt-0.5">
                      {incomingNavMetrics
                        ? `${incomingNavMetrics.distanceKm} km · ${incomingNavMetrics.durationMin}m`
                        : `${driverPickupKm} km`}
                      {' · '}
                      {tripKm} km {tr(lang, 'trip', 'سفر')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (bellSound === 'muted') {
                        unlockRideBellAudio();
                        onChangeBellSound('classic_bell');
                      } else {
                        stopRideBell();
                        onChangeBellSound('muted');
                      }
                    }}
                    aria-label={tr(lang, 'Toggle ringtone sound', 'آواز آن/آف')}
                    className="pr-no-recolor w-10 h-10 rounded-full bg-[#0D0F16]/90 backdrop-blur-md border border-white/20 text-ds-gold-bright flex items-center justify-center shadow-lg"
                  >
                    {bellSound === 'muted' ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopRideBell();
                      ringedRideIdsRef.current.add(negotiationRide.id);
                      setNegotiationRide(null);
                      onDismissIncomingNotice?.();
                    }}
                    aria-label={tr(lang, 'Minimize call', 'بند کریں')}
                    className="pr-no-recolor w-10 h-10 rounded-full bg-[#0D0F16]/90 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Live Digital Countdown Progress Line along bottom edge of map */}
              <div className="absolute bottom-0 inset-x-0 h-1.5 bg-black/50 z-30">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 via-[#F4C430] to-rose-500 transition-all duration-700"
                  style={{ width: `${ringPct}%` }}
                />
              </div>
            </div>

            {/* BOTTOM 2-SECOND GLANCEABLE DIGITAL RIDE CARD */}
            <div className="relative z-30 -mt-3 rounded-t-[26px] bg-[#101219] text-white border-t-2 border-ds-gold/75 shadow-[0_-12px_40px_rgba(0,0,0,0.6)] px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 max-w-xl w-full mx-auto shrink-0">
              {/* Row 1: Hero Fare + Passenger + Distance (Readable in <1 Second) */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-zinc-400 truncate">
                    {negotiationRide.passenger_name || tr(lang, 'Passenger', 'مسافر')} ·{' '}
                    <span className="text-ds-gold-bright font-mono">
                      {tr(lang, `${tripKm} km`, `${tripKm} کلومیٹر`)}
                    </span>
                  </div>
                  <div className="font-display text-3xl sm:text-4xl font-black tracking-tight tabular-nums text-[#F5D266] leading-none mt-1">
                    Rs. {negotiatedFare.toLocaleString()}
                  </div>
                </div>

                {/* Compact Quick Counter-Fare Adjusters (-100 / -50 / +50 / +100) */}
                <div className="grid grid-cols-2 gap-1.5 shrink-0">
                  {[-50, +50, -100, +100].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => setNegotiatedFare((f) => Math.max(150, f + delta))}
                      className={`pr-no-recolor px-2.5 py-1.5 rounded-xl font-mono font-extrabold text-[11px] border transition-transform active:scale-95 ${
                        delta > 0
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-white/8 border-white/15 text-zinc-200 hover:bg-white/15'
                      }`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 2: Ultra-Clear 2-Second Pickup → Drop-off Visual Block */}
              <div className="rounded-2xl bg-[#181B25] border border-white/10 p-3.5 space-y-2.5">
                <div className="flex items-start gap-3">
                  <div className="flex flex-col items-center pt-1 shrink-0">
                    <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 ring-4 ring-emerald-400/20" />
                    <span className="w-0.5 h-7 bg-gradient-to-b from-emerald-400 to-rose-500 my-1" />
                    <span className="w-3.5 h-3.5 rounded-full bg-rose-500 ring-4 ring-rose-500/20" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                          {tr(lang, 'PICKUP', 'پِک اپ')}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-emerald-300">
                          {driverPickupKm} km {tr(lang, 'away', 'دور')}
                        </span>
                      </div>
                      <p className="text-base font-black text-white leading-tight truncate">
                        {pickupShort}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">{negotiationRide.pickup_address}</p>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 block">
                        {tr(lang, 'DROP-OFF', 'ڈراپ آف')}
                      </span>
                      <p className="text-base font-black text-white leading-tight truncate">
                        {dropoffShort}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">{negotiationRide.dropoff_address}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Safety, Ladies Protection & Legal Responsibility Warning */}
              <div className="pr-no-recolor rounded-xl bg-rose-950/75 border border-rose-500/45 px-3 py-2 flex items-start gap-2 text-[11px] leading-snug text-rose-100">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p className="font-semibold">
                  {tr(
                    lang,
                    'By accepting, you hold full legal responsibility for passenger safety with mandatory special care for ladies. Any misconduct faces strict legal action.',
                    'قبول کرنے پر مسافر اور بالخصوص خواتین کے مکمل تحفظ و احترام کی قانونی ذمہ داری آپ پر ہوگی۔ کسی بھی بدسلوکی یا غلطی پر سخت قانونی کارروائی کی جائے گی۔'
                  )}
                </p>
              </div>

              {/* Row 3: Huge Tactile Decline vs Accept Ride Buttons */}
              <div className="grid grid-cols-5 gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    handleCancelDecline(negotiationRide.id);
                    setNegotiationRide(null);
                  }}
                  className="pr-no-recolor col-span-2 py-4 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-sm shadow-lg flex items-center justify-center gap-1.5 transition-transform active:scale-95"
                >
                  <PhoneOff className="w-4 h-4 shrink-0" />
                  <span>{tr(lang, 'Decline', 'کاٹیں')}</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === negotiationRide.id}
                  onClick={async () => {
                    const rideId = negotiationRide.id;
                    const chosenFare = negotiatedFare;
                    ringedRideIdsRef.current.add(rideId);
                    setNegotiationRide(null);
                    await handleCounter(rideId, chosenFare);
                  }}
                  className="pr-no-recolor col-span-3 py-4 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-emerald-500 to-emerald-600 hover:brightness-110 text-white font-black text-sm shadow-[0_6px_26px_rgba(16,185,129,0.5)] flex items-center justify-center gap-2 transition-transform active:scale-95 disabled:opacity-60"
                >
                  <PhoneIncoming className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {negotiatedFare === baseFare
                      ? tr(lang, `Accept Rs. ${negotiatedFare.toLocaleString()}`, `قبول کریں Rs. ${negotiatedFare.toLocaleString()}`)
                      : tr(lang, `Offer Rs. ${negotiatedFare.toLocaleString()}`, `آفر Rs. ${negotiatedFare.toLocaleString()}`)}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* IMMERSIVE INSTANT BOOKING ACCEPTED FULLSCREEN ACTIVE RIDE VIEW */}
      {activeInstantAcceptedRide && (() => {
        const distToPickupKm = driverGps
          ? haversineDistanceKm(
              driverGps.lat,
              driverGps.lng,
              activeInstantAcceptedRide.pickup_lat,
              activeInstantAcceptedRide.pickup_lng
            )
          : null;
        const distToDropoffKm = driverGps
          ? haversineDistanceKm(
              driverGps.lat,
              driverGps.lng,
              activeInstantAcceptedRide.dropoff_lat,
              activeInstantAcceptedRide.dropoff_lng
            )
          : null;
        const arrivedAllowed = distToPickupKm !== null && distToPickupKm <= 0.35;
        const completeAllowed = distToDropoffKm !== null && distToDropoffKm <= 0.45;
        const showPickupNavBtn =
          instantRideStage === 'on_the_way' && (distToPickupKm === null || distToPickupKm > 0.35);

        return (
          <div data-pr-modal="true" className={`fixed inset-0 z-50 flex flex-col overflow-y-auto ${isDark ? 'bg-[#0B0B0F] text-white' : 'bg-ds-surface-warm text-ds-text'}`}>
            {/* Top Status Header */}
            <div className={`px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-ds-gold/40 flex items-center justify-between gap-2 shrink-0 shadow-xs ${isDark ? 'bg-ds-obsidian-soft' : 'bg-white'}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">
                  ✓
                </div>
                <div className="min-w-0">
                  <h3 className={`font-display text-sm font-bold truncate ${isDark ? 'text-white' : 'text-ds-text'}`}>
                    {tr(lang, 'Ride Accepted • Instant Booking', 'رائیڈ منظور ہو گئی • انسٹنٹ بکنگ')}
                  </h3>
                  <p className="text-ds-micro text-ds-gold-deep font-mono font-bold truncate">
                    {activeInstantAcceptedRide.id} · {tr(lang, 'Live Navigation Active', 'لائیو نیویگیشن فعال')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-pr-close="true"
                onClick={() => {
                  const tripId = activeInstantAcceptedRide.id;
                  setMinimizedInstantTripIds((prev) => (prev.includes(tripId) ? prev : [...prev, tripId]));
                  setActiveInstantAcceptedRide(null);
                  void onRefresh();
                }}
                className="pr-no-recolor px-3 py-1.5 rounded-xl bg-ds-surface-warm border border-ds-gold/50 text-ds-text text-xs font-extrabold hover:border-ds-gold shadow-2xs shrink-0"
              >
                {tr(lang, 'Minimize / Trips', 'بند کریں')}
              </button>
            </div>

            {/* Black Road Navigation Bar */}
            <div className="px-4 py-2 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Navigation className="w-4 h-4 text-ds-gold-bright shrink-0" />
                <span className="font-bold truncate">
                  {instantRideStage === 'started'
                    ? tr(lang, 'Road Navigation to Drop-off', 'منزل تک روڈ نیویگیشن')
                    : tr(lang, 'Road Navigation to Pickup', 'پِک اپ تک روڈ نیویگیشن')}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono font-extrabold">
                {activeRideNavMetrics ? (
                  <>
                    <span className={activeRideNavMetrics.hasTraffic ? 'text-red-400' : 'text-emerald-400'}>
                      {activeRideNavMetrics.distanceKm} km · ~{activeRideNavMetrics.durationMin} min
                    </span>
                    {activeRideNavMetrics.hasTraffic && (
                      <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-ds-2xs font-black uppercase">
                        {tr(lang, 'Traffic', 'رش')}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-ds-gold-bright">
                    {instantRideStage === 'started' && distToDropoffKm !== null
                      ? `${distToDropoffKm.toFixed(1)} km`
                      : distToPickupKm !== null
                      ? `${distToPickupKm.toFixed(1)} km`
                      : tr(lang, 'GPS Routing...', 'روٹ لوڈ ہو رہا ہے...')}
                  </span>
                )}
              </div>
            </div>

            <div className="p-0 sm:px-3 sm:pb-3 max-w-2xl mx-auto w-full flex-1 flex flex-col min-h-0">
              {/* Embedded Street Map - Responsive Viewport Height so Action Dock Always Fits Cleanly */}
              <div className="relative w-full h-[36dvh] min-h-[14.5rem] sm:h-auto sm:flex-1 sm:min-h-[24rem] overflow-hidden sm:rounded-t-2xl border-b-2 border-ds-gold/50">
                <StreetMap
                  pickup={{
                    label: activeInstantAcceptedRide.pickup_address,
                    lat: activeInstantAcceptedRide.pickup_lat,
                    lng: activeInstantAcceptedRide.pickup_lng,
                  }}
                  dropoff={{
                    label: activeInstantAcceptedRide.dropoff_address,
                    lat: activeInstantAcceptedRide.dropoff_lat,
                    lng: activeInstantAcceptedRide.dropoff_lng,
                  }}
                  livePartner={driverGps ? { lat: driverGps.lat, lng: driverGps.lng, label: 'You' } : null}
                  liveRouteTarget={instantRideStage === 'started' ? 'dropoff' : 'pickup'}
                  fitFocusMode="passenger_driver"
                  route={previewRoute}
                  zones={zones}
                  demandData={demandData}
                  demandAudience="partner"
                  showDemandLayer={false}
                  fullBleed
                  onNavMetrics={setActiveRideNavMetrics}
                  heightClass="h-full w-full"
                />
              </div>

              {/* UNIFIED PASSENGER DETAILS & ACTION DOCK */}
              <div className="bg-white border-t-2 border-x sm:border-b border-ds-gold rounded-t-2xl sm:rounded-b-2xl -mt-3 relative z-30 shadow-[0_-10px_28px_rgba(13,13,16,0.12)] overflow-hidden shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="px-4 pt-3.5 pb-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={getPassengerAvatar(activeInstantAcceptedRide.passenger_id || activeInstantAcceptedRide.passenger_name)}
                        alt={activeInstantAcceptedRide.passenger_name}
                        className="w-11 h-11 rounded-full object-cover ring-2 ring-ds-gold shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="font-display text-base font-bold text-ds-text truncate">
                          {activeInstantAcceptedRide.passenger_name}
                        </h4>
                        <span className="inline-flex items-center gap-1 text-xs text-ds-gold-deep font-semibold">
                          <Star className="w-3.5 h-3.5 fill-current" /> 4.85 · {trService(lang, activeInstantAcceptedRide.service_type)}
                        </span>
                        <div className="text-ds-2xs font-mono text-emerald-700 font-bold flex items-center gap-1 mt-0.5">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>
                            {formatMaskedPhone(
                              activeInstantAcceptedRide.passenger_masked_number || activeInstantAcceptedRide.passenger_phone,
                              activeInstantAcceptedRide.id
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-xl font-black text-ds-text">
                        Rs. {Number(activeInstantAcceptedRide.agreed_fare_pkr || activeInstantAcceptedRide.proposed_fare_pkr).toLocaleString()}
                      </div>
                      <div className="text-ds-2xs text-zinc-600">
                        {(() => {
                          const fObj = (config?.fleet || []).find(
                            (f) => f.id === activeInstantAcceptedRide.vehicle_category_id
                          );
                          const pct =
                            activeInstantAcceptedRide.booking_mode === 'schedule'
                              ? Number(activeInstantAcceptedRide.commission_pct ?? config?.monthlyCommissionPct ?? 10)
                              : Number(activeInstantAcceptedRide.commission_pct ?? resolveInstantVehicleCommissionPct(fObj, config));
                          return pct <= 0
                            ? tr(lang, 'Instant Ride · FREE (0% Commission)', 'فوری رائیڈ · بالکل مفت (0%)')
                            : tr(lang, `${pct}% Commission Applied`, `${pct}% کمیشن لاگو`);
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setInstantCommTarget({ booking: activeInstantAcceptedRide, tab: 'call', autoStartCall: true })
                      }
                      className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-ds-micro inline-flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Masked Call', 'محفوظ کال')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstantCommTarget({ booking: activeInstantAcceptedRide, tab: 'chat' })}
                      className="py-2 px-2.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold text-ds-micro inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Chat / Voice', 'چیٹ / وائس')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={instantSafetyBusy}
                      onClick={async () => {
                        setInstantSafetyBusy(true);
                        try {
                          const res = await apiRequest<{ recommendedResponse?: string; actionRequired?: string }>(
                            '/api/ai/safety-monitor',
                            {
                              method: 'POST',
                              role: 'partner',
                              body: {
                                bookingId: activeInstantAcceptedRide.id,
                                eventType: 'sos',
                                city: profile.operating_city || 'Islamabad',
                                lat: driverGps?.lat ?? activeInstantAcceptedRide.pickup_lat,
                                lng: driverGps?.lng ?? activeInstantAcceptedRide.pickup_lng,
                                notes: 'Captain triggered active trip Safety SOS check.',
                                lang,
                              },
                            }
                          );
                          toast.warning(res?.recommendedResponse || res?.actionRequired || tr(lang, 'Safety Alert dispatched.', 'سیفٹی الرٹ بھیج دیا گیا۔'));
                        } catch (err: any) {
                          toast.error(err?.message || tr(lang, 'Safety alert failed.', 'سیفٹی الرٹ نہیں جا سکا۔'));
                        } finally {
                          setInstantSafetyBusy(false);
                        }
                      }}
                      className="py-2 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-ds-micro inline-flex items-center justify-center gap-1 disabled:opacity-60"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Safety SOS', 'سیفٹی SOS')}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5 text-xs pt-2 border-t border-ds-border-warm">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-ds-2xs uppercase font-bold text-emerald-600 block">
                          {tr(lang, 'Pickup Location', 'پِک اپ مقام')}
                        </span>
                        <span className="font-bold text-ds-text block truncate">{activeInstantAcceptedRide.pickup_address}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Navigation className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-ds-2xs uppercase font-bold text-rose-600 block">
                          {tr(lang, 'Drop-off Location', 'ڈراپ آف مقام')}
                        </span>
                        <span className="font-bold text-ds-text block truncate">{activeInstantAcceptedRide.dropoff_address}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Lower Section: Trip Stage & Strict GPS Proximity Locks */}
                <div className="bg-ds-surface-gold border-t border-ds-gold/35 px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-zinc-600">{tr(lang, 'Trip Status Stage:', 'سفر کا مرحلہ:')}</span>
                    <span className="text-ds-gold-deep uppercase font-mono tracking-wider font-black">
                      {instantRideStage.replaceAll('_', ' ')}
                    </span>
                  </div>

                  {instantRideStage === 'on_the_way' && (
                    <div className="space-y-2">
                      <a
                        href={getGoogleMapsNavigationUrl(
                          activeInstantAcceptedRide.pickup_lat,
                          activeInstantAcceptedRide.pickup_lng,
                          activeInstantAcceptedRide.pickup_address
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pr-no-recolor pr-on-accent w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text border border-ds-gold-deep shadow-md font-display text-sm font-black flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all"
                      >
                        <Navigation className="w-4 h-4 text-ds-text" />
                        <span>{tr(lang, 'Open Google Maps to Pickup Location', 'پِک اپ لوکیشن کے لیے گوگل میپ کھولیں')}</span>
                      </a>
                      <button
                        type="button"
                        disabled={busyId === activeInstantAcceptedRide.id}
                        onClick={async () => {
                          const rideId = activeInstantAcceptedRide.id;
                          setBusyId(rideId);
                          try {
                            const partnerTk = getRoleToken('partner');
                            if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(partnerTk)) {
                              await apiRequest(`/api/partner/trips/${rideId}/transition`, {
                                method: 'POST',
                                role: 'partner',
                                body: { nextStatus: 'arrived', ...(driverGps ? { lat: driverGps.lat, lng: driverGps.lng } : {}) },
                              });
                            }
                            setInstantRideStage('arrived');
                            await updateAvailableRideStatusInFirestore(rideId, 'arrived').catch(() => {});
                            void onRefresh();
                          } catch (err: any) {
                            if (isNotFoundOrOfflineError(err) || (Boolean(firebaseUser) && err?.status !== 400)) {
                              setInstantRideStage('arrived');
                              await updateAvailableRideStatusInFirestore(rideId, 'arrived').catch(() => {});
                              void onRefresh();
                            } else {
                              toast.error(err?.message || tr(lang, 'Could not mark arrived yet.', 'ارائیوڈ اپڈیٹ نہیں ہو سکا۔'));
                            }
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="pr-no-recolor w-full py-3 rounded-2xl border border-ds-gold bg-ds-surface-gold hover:bg-[#F5E7B8] text-ds-text font-black text-xs tracking-wide transition-all shadow-xs flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4 text-ds-gold-deep" />
                        <span>{tr(lang, 'Mark Arrived at Pickup', 'پک اپ پر پہنچ گئے')}</span>
                      </button>
                    </div>
                  )}

                  {instantRideStage === 'arrived' && (
                    <button
                      type="button"
                      disabled={busyId === activeInstantAcceptedRide.id}
                      onClick={async () => {
                        const rideId = activeInstantAcceptedRide.id;
                        setBusyId(rideId);
                        try {
                          const partnerTk = getRoleToken('partner');
                          if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(partnerTk)) {
                            await apiRequest(`/api/partner/trips/${rideId}/transition`, {
                              method: 'POST',
                              role: 'partner',
                              body: {
                                nextStatus: 'started',
                                ...(driverGps ? { lat: driverGps.lat, lng: driverGps.lng } : {}),
                              },
                            });
                          }
                          setInstantRideStage('started');
                          await updateAvailableRideStatusInFirestore(rideId, 'started').catch(() => {});
                          void onRefresh();
                        } catch (err: any) {
                          if (isNotFoundOrOfflineError(err) || (Boolean(firebaseUser) && err?.status !== 400)) {
                            setInstantRideStage('started');
                            await updateAvailableRideStatusInFirestore(rideId, 'started').catch(() => {});
                            void onRefresh();
                          } else {
                            toast.error(err?.message || tr(lang, 'Could not start ride.', 'سفر شروع نہیں ہو سکا۔'));
                          }
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="pr-no-recolor w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm tracking-wide transition-colors shadow-lg active:scale-[0.99] disabled:opacity-50"
                    >
                      {tr(lang, 'Start Ride', 'سفر شروع کریں')}
                    </button>
                  )}

                  {instantRideStage === 'started' && (
                    <div className="space-y-2">
                      {chainedRide && (
                        <div className="px-3 py-2 rounded-xl bg-white border border-ds-gold/60 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="text-ds-2xs font-black uppercase tracking-wider text-ds-gold-deep block">
                              {tr(lang, 'Next Predictive Chained Ride Ready', 'اگلی چینڈ رائیڈ تیار ہے')}
                            </span>
                            <span className="text-ds-text font-semibold truncate block">
                              {chainedRide.pickup_address} → {chainedRide.dropoff_address}
                            </span>
                          </div>
                          <span className="font-mono font-black text-ds-text shrink-0">
                            Rs. {Number(chainedRide.agreed_fare_pkr || chainedRide.proposed_fare_pkr).toLocaleString()}
                          </span>
                        </div>
                      )}
                      {!completeAllowed ? (
                        <>
                          <a
                            href={getGoogleMapsNavigationUrl(
                              activeInstantAcceptedRide.dropoff_lat,
                              activeInstantAcceptedRide.dropoff_lng,
                              activeInstantAcceptedRide.dropoff_address
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="pr-no-recolor pr-on-accent w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text border border-ds-gold-deep shadow-md font-display text-sm font-black flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all"
                          >
                            <Navigation className="w-4 h-4 text-ds-text" />
                            <span>{tr(lang, 'Open Google Maps to Drop-off Location', 'منزل کے لیے گوگل میپ کھولیں')}</span>
                          </a>
                          <div className="px-3 py-1.5 rounded-xl text-ds-micro font-mono font-bold flex items-center justify-between border bg-amber-50 border-amber-300 text-amber-900">
                            <span>
                              {!driverGps || distToDropoffKm === null
                                ? tr(lang, 'Complete Ride unlocks within 450m of drop-off (syncing GPS...)', 'سفر مکمل بٹن منزل کے 450m اندر کھلے گا')
                                : tr(
                                    lang,
                                    `Complete lock: ${distToDropoffKm.toFixed(2)} km away · unlocks ≤ 450m`,
                                    `مکمل لاک: ${distToDropoffKm.toFixed(2)} کلومیٹر دور · 450m اندر کھلے گا`
                                  )}
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="px-3 py-1.5 rounded-xl text-ds-micro font-mono font-bold flex items-center justify-between gap-2 border bg-emerald-50 border-emerald-300 text-emerald-800">
                            <span>
                              {tr(
                                lang,
                                `Within drop-off zone (${Math.round((distToDropoffKm || 0) * 1000)}m ≤ 450m)`,
                                `منزل زون میں پہنچ گئے (${Math.round((distToDropoffKm || 0) * 1000)}m ≤ 450m)`
                              )}
                            </span>
                            <a
                              href={getGoogleMapsNavigationUrl(
                                activeInstantAcceptedRide.dropoff_lat,
                                activeInstantAcceptedRide.dropoff_lng,
                                activeInstantAcceptedRide.dropoff_address
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 underline font-extrabold shrink-0"
                            >
                              <Navigation className="w-3 h-3" />
                              <span>{tr(lang, 'Maps', 'میپ')}</span>
                            </a>
                          </div>
                          <button
                            type="button"
                            disabled={busyId === activeInstantAcceptedRide.id || !completeAllowed}
                            onClick={async () => {
                              if (!driverGps || distToDropoffKm === null || distToDropoffKm > 0.45) {
                                toast.error(
                                  tr(
                                    lang,
                                    'Move within 450 meters of the drop-off location to complete this ride.',
                                    'سفر مکمل کرنے کے لیے منزل کے 450 میٹر اندر پہنچیں۔'
                                  )
                                );
                                return;
                              }
                              const rideId = activeInstantAcceptedRide.id;
                              setBusyId(rideId);
                              try {
                                const transitionRes = await apiRequest<{
                                  status?: string;
                                  promotedChainedBooking?: Booking | null;
                                }>(`/api/partner/trips/${rideId}/transition`, {
                                  method: 'POST',
                                  role: 'partner',
                                  body: { nextStatus: 'completed', lat: driverGps.lat, lng: driverGps.lng },
                                });
                                setInstantRideStage('completed');
                                await updateAvailableRideStatusInFirestore(rideId, 'completed').catch(() => {});
                                if (transitionRes?.promotedChainedBooking) {
                                  const nextRide = transitionRes.promotedChainedBooking;
                                  toast.success(
                                    tr(
                                      lang,
                                      `Trip completed! Next chained ride ${nextRide.id} is now Active!`,
                                      `سفر مکمل ہو گیا! اگلی چینڈ رائیڈ ${nextRide.id} خودکار شروع ہو گئی ہے!`
                                    )
                                  );
                                  setShowRatingModal(false);
                                  setActiveInstantAcceptedRide(nextRide);
                                  setInstantRideStage('on_the_way');
                                  void onRefresh();
                                  return;
                                }
                                setShowRatingModal(true);
                                void onRefresh();
                              } catch (err: any) {
                                if (isNotFoundOrOfflineError(err)) {
                                  setInstantRideStage('completed');
                                  await updateAvailableRideStatusInFirestore(rideId, 'completed').catch(() => {});
                                  setShowRatingModal(true);
                                  void onRefresh();
                                } else {
                                  toast.error(err?.message || tr(lang, 'Could not complete ride yet.', 'سفر مکمل نہیں ہو سکا۔'));
                                }
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="pr-no-recolor pr-on-accent w-full py-4 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep hover:brightness-105 text-ds-text font-black text-sm tracking-wide transition-all shadow-lg active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {tr(lang, 'Complete Ride', 'سفر مکمل کریں')}
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {instantRideStage !== 'completed' && Boolean(config?.driverCancelEnabled) && (
                    <button
                      type="button"
                      disabled={busyId === activeInstantAcceptedRide.id}
                      onClick={() => setCancelModalInstantRide(activeInstantAcceptedRide)}
                      className="pr-no-recolor w-full py-2 rounded-xl border border-red-300 bg-white hover:bg-red-50 text-red-700 font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}</span>
                    </button>
                  )}

                  {instantRideStage === 'completed' && (
                    <div className="space-y-3 text-center py-2">
                      <p className="text-sm font-bold text-emerald-700">
                        {tr(lang, 'Trip completed successfully!', 'سفر کامیابی سے مکمل ہو گیا!')}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveInstantAcceptedRide(null);
                          void onRefresh();
                        }}
                        className="pr-no-recolor pr-on-accent w-full py-3.5 rounded-2xl bg-ds-gold text-ds-text font-extrabold text-xs hover:bg-ds-gold-soft"
                      >
                        {tr(lang, 'Return to Available Rides', 'دوبارہ رائیڈ فیڈ پر جائیں')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Rating Modal for Passenger & Partner */}
      {showRatingModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-ds-gold/50 p-6 text-ds-text text-center space-y-4 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              {tr(lang, 'Rate Passenger', 'مسافر کو ریٹنگ دیں')}
            </h3>
            <p className="text-xs text-zinc-600">
              {tr(lang, 'How was your experience with this Instant Booking passenger?', 'اس مسافر کے ساتھ آپ کا تجربہ کیسا رہا؟')}
            </p>
            <div className="flex justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setInstantRating(star)}
                  className="p-1 focus:outline-hidden"
                >
                  <Star
                    className={`w-8 h-8 ${
                      star <= instantRating ? 'fill-ds-gold text-ds-gold' : 'text-zinc-300'
                    }`}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowRatingModal(false);
                setActiveInstantAcceptedRide(null);
                toast.success(tr(lang, 'Rating submitted! Thank you.', 'ریٹنگ کامیابی سے محفوظ ہو گئی!'));
                void onRefresh();
              }}
              className="w-full py-3 rounded-xl bg-ds-gold text-ds-text font-extrabold text-xs hover:bg-ds-gold-soft"
            >
              {tr(lang, 'Submit Rating & Finish', 'ریٹنگ جمع کرائیں اور ختم کریں')}
            </button>
          </div>
        </div>
      )}
      {instantCommTarget && (
        <SecureCallAndChatModal
          isOpen={Boolean(instantCommTarget)}
          bookingId={instantCommTarget.booking.id}
          role="partner"
          peerName={instantCommTarget.booking.passenger_name || tr(lang, 'Passenger', 'مسافر')}
          peerRoleLabel={tr(lang, 'Passenger · Privacy Masked', 'مسافر · نمبر پوشیدہ')}
          maskedNumber={instantCommTarget.booking.passenger_masked_number || instantCommTarget.booking.passenger_phone}
          initialTab={instantCommTarget.tab}
          incomingOffer={instantCommTarget.incomingOffer || null}
          autoStartCall={Boolean(instantCommTarget.autoStartCall)}
          lang={lang}
          onClose={() => setInstantCommTarget(null)}
        />
      )}
      <CancellationReasonModal
        isOpen={Boolean(cancelModalInstantRide)}
        role="partner"
        booking={cancelModalInstantRide}
        config={config}
        lang={lang}
        busy={Boolean(cancelModalInstantRide && busyId === cancelModalInstantRide.id)}
        onClose={() => setCancelModalInstantRide(null)}
        onConfirmCancel={async (reasonCode, reasonText) => {
          if (!cancelModalInstantRide) return;
          const rideId = cancelModalInstantRide.id;
          setBusyId(rideId);
          const finishCancel = async (penaltyPkr = 0) => {
            await cancelAvailableRideInFirestore(rideId).catch(() => false);
            setCancelModalInstantRide(null);
            setActiveInstantAcceptedRide(null);
            if (penaltyPkr > 0) {
              toast.warning(
                tr(
                  lang,
                  `Ride cancelled. Rs. ${penaltyPkr} penalty deducted from your wallet.`,
                  `رائیڈ منسوخ کر دی گئی۔ آپ کے والٹ سے ${penaltyPkr} روپے کی پینلٹی کٹ گئی ہے۔`
                )
              );
            } else {
              toast.info(tr(lang, 'Ride cancelled cleanly.', 'رائیڈ منسوخ کر دی گئی۔'));
            }
            await onRefresh();
          };
          try {
            const res = await apiRequest(`/api/partner/trips/${rideId}/cancel`, {
              method: 'POST',
              role: 'partner',
              body: { reasonCode, reasonText },
            });
            await finishCancel(Number(res?.penaltyPkr || 0));
          } catch (err: any) {
            if (isNotFoundOrOfflineError(err)) {
              await finishCancel(0);
            } else {
              toast.error(err?.message || tr(lang, 'Could not cancel ride.', 'رائیڈ منسوخ نہیں ہو سکی۔'));
            }
          } finally {
            setBusyId(null);
          }
        }}
      />
    </div>
  );
};

// Screens 22 & 23: Driver My Trips, Monthly Schedule & Strict Sequential Trip Management
export const PartnerTripsView: React.FC<{
  lang?: Language;
  config?: PublicConfig | null;
  profile?: PartnerProfile | null;
  routes?: DriverRoute[];
  trips: Booking[];
  requestedRides?: Booking[];
  walletBalancePkr?: number;
  unseenApprovedIds?: string[];
  onMarkApprovedSeen?: (bookingId?: string) => void;
  chainedRide?: Booking | null;
  onDeclineChainedRide?: (bookingId: string) => Promise<void> | void;
  initialTab?: 'daily' | 'requested' | 'active' | 'schedule' | 'completed' | 'cancelled';
  initialTabNonce?: number;
  gpsSharing: boolean;
  onToggleOnline?: (desiredOnline?: boolean) => Promise<void> | void;
  onToggleGpsSharing: () => void;
  onOpenRoutesTab?: () => void;
  onOpenSupportTab?: () => void;
  onRefresh: () => Promise<void>;
}> = ({
  lang = 'en',
  config = null,
  profile = null,
  routes,
  trips,
  requestedRides = [],
  walletBalancePkr = 0,
  unseenApprovedIds = [],
  onMarkApprovedSeen,
  chainedRide = null,
  onDeclineChainedRide,
  initialTab,
  initialTabNonce = 0,
  gpsSharing,
  onToggleOnline,
  onToggleGpsSharing,
  onOpenRoutesTab,
  onOpenSupportTab,
  onRefresh,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const {
    firebaseUser,
    myPartnerRoutes,
    updateAvailableRideStatusInFirestore,
    updateAvailableRidePaymentInFirestore,
    cancelAvailableRideInFirestore,
  } = useFirebase();
  const effectiveRoutes = useMemo<DriverRoute[]>(() => {
    if (Array.isArray(routes) && routes.length > 0) return routes;
    if (Array.isArray(myPartnerRoutes) && myPartnerRoutes.length > 0) return myPartnerRoutes;
    return Array.isArray(routes) ? routes : [];
  }, [routes, myPartnerRoutes]);
  const hasScheduleTrips = trips.some(
    (tItem) =>
      tItem.booking_mode === 'schedule' &&
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
  );
  const [tab, setTab] = useState<'daily' | 'requested' | 'schedule' | 'active' | 'completed' | 'cancelled'>(() =>
    initialTab ||
    (unseenApprovedIds.length > 0
      ? 'requested'
      : effectiveRoutes.some((r) => r.is_active !== false) || hasScheduleTrips
      ? 'daily'
      : 'active')
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelModalTrip, setCancelModalTrip] = useState<Booking | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [agreementModalBooking, setAgreementModalBooking] = useState<Booking | null>(null);
  const [expandedRequestedIds, setExpandedRequestedIds] = useState<Record<string, boolean>>({});
  const [expandedCalendarId, setExpandedCalendarId] = useState<string | null>(null);
  const [expandedMapTripIds, setExpandedMapTripIds] = useState<Record<string, boolean>>({});
  const [transitionEvent, setTransitionEvent] = useState<BookingTransitionEvent | null>(null);
  const [highlightedTripId, setHighlightedTripId] = useState<string | null>(null);
  const prevTripStatusMapRef = useRef<Map<string, string> | null>(null);
  const [driverGps, setDriverGps] = useState<{ lat: number; lng: number } | null>(null);

  const [secureCommTarget, setSecureCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
    autoStartCall?: boolean;
    awaitingCallerOffer?: boolean;
  } | null>(null);
  const [smartRouteByTrip, setSmartRouteByTrip] = useState<Record<string, {
    recommendedCorridor: string;
    estimatedTimeSavedMin: number;
    advisorySummary: string;
  }>>({});
  const [smartRouteBusyId, setSmartRouteBusyId] = useState<string | null>(null);
  const [safetyBusyId, setSafetyBusyId] = useState<string | null>(null);

  useInAppBackHandler(Boolean(agreementModalBooking), () => setAgreementModalBooking(null));
  useInAppBackHandler(Boolean(invoiceBooking), () => setInvoiceBooking(null));
  useInAppBackHandler(Boolean(secureCommTarget), () => setSecureCommTarget(null));
  useInAppBackHandler(Boolean(cancelModalTrip), () => setCancelModalTrip(null));

  const hasActiveTrips = trips.some((tItem) =>
    ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
  );

  useEffect(() => {
    if (!hasActiveTrips || !('geolocation' in navigator)) return;
    let cancelled = false;
    const updatePosition = (pos: GeolocationPosition) => {
      if (cancelled) return;
      setDriverGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    };
    navigator.geolocation.getCurrentPosition(updatePosition, () => {}, {
      enableHighAccuracy: false,
      maximumAge: 10000,
      timeout: 8000,
    });
    const watchId = navigator.geolocation.watchPosition(updatePosition, () => {}, {
      enableHighAccuracy: false,
      maximumAge: 10000,
      timeout: 15000,
    });
    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [hasActiveTrips]);

  useEffect(() => {
    const onIncomingCall = (ev: Event) => {
      const detail = (ev as CustomEvent<IncomingCallPayload>).detail;
      if (!detail?.bookingId) return;
      const match = (trips || []).find((tItem) => tItem.id === detail.bookingId);
      if (match) {
        try {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
        } catch {
          // ignore
        }
        setSecureCommTarget({ booking: match, tab: 'call', incomingOffer: detail });
      }
    };
    const onIncomingCallWake = (ev: Event) => {
      const detail = (ev as CustomEvent<{ bookingId?: string }>).detail;
      const targetId = String(detail?.bookingId || '').trim();
      if (!targetId) return;
      const match = (trips || []).find((tItem) => tItem.id === targetId);
      if (match) {
        try {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
        } catch {
          // ignore
        }
        setSecureCommTarget((prev) =>
          prev?.booking.id === match.id && prev.incomingOffer
            ? prev
            : { booking: match, tab: 'call', awaitingCallerOffer: true }
        );
      }
    };
    try {
      const pendingId = sessionStorage.getItem('pr_pending_incoming_call_booking_id');
      if (pendingId) {
        const match = (trips || []).find((tItem) => tItem.id === pendingId);
        if (match) {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
          setSecureCommTarget({ booking: match, tab: 'call', awaitingCallerOffer: true });
        }
      }
    } catch {
      // ignore
    }
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    window.addEventListener('pr:incoming-ride-call-wake', onIncomingCallWake);
    return () => {
      window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
      window.removeEventListener('pr:incoming-ride-call-wake', onIncomingCallWake);
    };
  }, [trips]);

  const handleFetchSmartRoute = async (trip: Booking) => {
    setSmartRouteBusyId(trip.id);
    try {
      const res = await apiRequest<any>('/api/ai/predictive-route', {
        method: 'POST',
        role: 'partner',
        body: {
          city: 'Islamabad / Rawalpindi',
          pickupLabel: trip.pickup_address,
          dropoffLabel: trip.dropoff_address,
          distanceKm: trip.distance_km || 12,
          durationMin: trip.duration_min || 22,
          lang,
        },
      });
      setSmartRouteByTrip((prev) => ({ ...prev, [trip.id]: res }));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'AI smart route unavailable.', 'اسمارٹ روٹ دستیاب نہیں ہے۔'));
    } finally {
      setSmartRouteBusyId(null);
    }
  };

  const handleTriggerSafetySos = async (trip: Booking) => {
    setSafetyBusyId(trip.id);
    try {
      const res = await apiRequest<{ recommendedResponse?: string; actionRequired?: string }>(
        '/api/ai/safety-monitor',
        {
          method: 'POST',
          role: 'partner',
          body: {
            bookingId: trip.id,
            eventType: 'sos',
            city: 'Islamabad / Rawalpindi',
            lat: trip.pickup_lat,
            lng: trip.pickup_lng,
            notes: 'Driver initiated live Safety Shield SOS on trip.',
            lang,
          },
        }
      );
      toast.warning(res?.recommendedResponse || res?.actionRequired || tr(lang, 'Safety Alert dispatched to Admin.', 'حفاظتی الرٹ ایڈمن کو بھیج دیا گیا۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not trigger Safety Alert.', 'سیفٹی الرٹ نہیں جا سکا۔'));
    } finally {
      setSafetyBusyId(null);
    }
  };

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab, initialTabNonce]);

  useEffect(() => {
    const nextMap = new Map<string, string>();
    for (const tItem of trips) {
      if (tItem?.id) nextMap.set(tItem.id, String(tItem.status || '').toLowerCase());
    }
    if (prevTripStatusMapRef.current) {
      for (const tItem of trips) {
        if (!tItem?.id) continue;
        const prevStatus = prevTripStatusMapRef.current.get(tItem.id);
        const currStatus = String(tItem.status || '').toLowerCase();
        if (!prevStatus || prevStatus === currStatus) continue;

        const fromStage = resolveBookingStageBucket(prevStatus);
        const toStage = resolveBookingStageBucket(currStatus);
        setHighlightedTripId(tItem.id);
        if (fromStage !== toStage) {
          setTransitionEvent({
            id: `${tItem.id}-${currStatus}-${Date.now()}`,
            bookingId: tItem.id,
            fromStage,
            toStage,
            rawStatus: tItem.status,
          });
        }
      }
    }
    prevTripStatusMapRef.current = nextMap;
  }, [trips]);

  useEffect(() => {
    if (!highlightedTripId) return;
    const timer = window.setTimeout(() => setHighlightedTripId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [highlightedTripId]);

  const filtered = trips.filter((tItem) => {
    if (isRidePurged(tItem)) return false;
    if (tab === 'schedule') {
      return (
        tItem.booking_mode === 'schedule' &&
        ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
      );
    }
    if (tab === 'active') return ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status);
    if (tab === 'completed') return tItem.status === 'completed';
    return tItem.status === 'cancelled';
  });

  const nextStepMap: Record<string, { next: string; label: string }> = {
    confirmed: {
      next: 'on_the_way',
      label: tr(lang, 'Start Heading to Pickup (On the Way)', 'پِک اپ کے لیے روانہ ہوں'),
    },
    on_the_way: {
      next: 'arrived',
      label: tr(lang, 'Mark Arrived at Pickup', 'پِک اپ پر پہنچنے کی تصدیق'),
    },
    arrived: {
      next: 'started',
      label: tr(lang, 'Start Trip', 'سفر شروع کریں'),
    },
    started: {
      next: 'completed',
      label: tr(lang, 'Complete Trip', 'سفر مکمل کریں'),
    },
  };

  const tabLabels: Record<'daily' | 'requested' | 'schedule' | 'active' | 'completed' | 'cancelled', string> = {
    daily: tr(lang, 'Daily Activity', 'آج کا روٹ'),
    requested: tr(lang, 'Requested Rides', 'بھیجی گئی ریکویسٹس'),
    schedule: tr(lang, 'Schedule', 'ماہانہ شیڈول'),
    active: tr(lang, 'Active', 'جاری'),
    completed: tr(lang, 'Completed', 'مکمل'),
    cancelled: tr(lang, 'Cancelled', 'منسوخ'),
  };

  useEffect(() => {
    if (agreementModalBooking) {
      const updated =
        requestedRides.find((r) => r.id === agreementModalBooking.id) ||
        trips.find((tItem) => tItem.id === agreementModalBooking.id);
      if (updated) {
        setAgreementModalBooking(updated);
      }
    }
  }, [requestedRides, trips, agreementModalBooking?.id]);

  const handleTransition = async (id: string, nextStatus: string) => {
    const trip = trips.find((tItem) => tItem.id === id);
    if (nextStatus === 'arrived') {
      if (!driverGps || !trip) {
        toast.error(tr(lang, 'Waiting for live GPS location near pickup.', 'پِک اپ کے قریب لائیو GPS کا انتظار ہے۔'));
        return;
      }
      const distKm = haversineDistanceKm(driverGps.lat, driverGps.lng, trip.pickup_lat, trip.pickup_lng);
      if (distKm > 0.35) {
        toast.error(
          tr(
            lang,
            `You are ${distKm.toFixed(2)} km away. Move within 350m of pickup to mark Arrived.`,
            `آپ پِک اپ سے ${distKm.toFixed(2)} کلومیٹر دور ہیں۔ 350 میٹر کے اندر پہنچ کر ارائیوڈ مارک کریں۔`
          )
        );
        return;
      }
    }
    if (nextStatus === 'completed') {
      if (!driverGps || !trip) {
        toast.error(tr(lang, 'Waiting for live GPS location near drop-off.', 'منزل کے قریب لائیو GPS کا انتظار ہے۔'));
        return;
      }
      const distKm = haversineDistanceKm(driverGps.lat, driverGps.lng, trip.dropoff_lat, trip.dropoff_lng);
      if (distKm > 0.45) {
        toast.error(
          tr(
            lang,
            `You are ${distKm.toFixed(2)} km away. Move within 450m of drop-off to complete this ride.`,
            `آپ منزل سے ${distKm.toFixed(2)} کلومیٹر دور ہیں۔ 450 میٹر کے اندر پہنچ کر سفر مکمل کریں۔`
          )
        );
        return;
      }
    }

    setBusyId(id);
    try {
      const transitionRes = await apiRequest<{
        status?: string;
        promotedChainedBooking?: Booking | null;
      }>(`/api/partner/trips/${id}/transition`, {
        method: 'POST',
        role: 'partner',
        body: {
          nextStatus,
          ...(driverGps ? { lat: driverGps.lat, lng: driverGps.lng } : {}),
        },
      });
      await updateAvailableRideStatusInFirestore(id, nextStatus as Booking['status']).catch(() => false);
      if (transitionRes?.promotedChainedBooking) {
        toast.success(
          tr(
            lang,
            `Trip completed! Next chained ride ${transitionRes.promotedChainedBooking.id} is now Active!`,
            `سفر مکمل! اگلی چینڈ رائیڈ ${transitionRes.promotedChainedBooking.id} اب ایکٹیو ہو گئی ہے!`
          )
        );
      } else {
        toast.success(
          tr(
            lang,
            `Trip status updated to ${trBookingStatus('en', nextStatus)}.`,
            `ٹرپ اسٹیٹس "${trBookingStatus('ur', nextStatus)}" اپڈیٹ ہو گیا۔`
          )
        );
      }
      await onRefresh();
    } catch (e: any) {
      if (isNotFoundOrOfflineError(e)) {
        const updatedCloud = await updateAvailableRideStatusInFirestore(
          id,
          nextStatus as Booking['status']
        ).catch(() => false);
        if (updatedCloud) {
          toast.success(
            tr(
              lang,
              `Trip status updated to ${trBookingStatus('en', nextStatus)}.`,
              `ٹرپ اسٹیٹس "${trBookingStatus('ur', nextStatus)}" اپڈیٹ ہو گیا۔`
            )
          );
          await onRefresh();
          return;
        }
      }
      toast.error(e?.message || tr(lang, 'Could not update trip status.', 'ٹرپ اسٹیٹس اپڈیٹ نہیں ہو سکا۔'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRecordCash = async (id: string) => {
    setBusyId(id);
    try {
      const partnerTk = getRoleToken('partner');
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(partnerTk)) {
        await apiRequest(`/api/partner/trips/${id}/record-cash-payment`, {
          method: 'POST',
          role: 'partner',
        });
      }
      await updateAvailableRidePaymentInFirestore(id, 'PAID').catch(() => false);
      toast.success(tr(lang, 'Cash payment recorded cleanly.', 'نقد ادائیگی کامیابی سے درج ہو گئی۔'));
      await onRefresh();
    } catch (e: any) {
      if (isNotFoundOrOfflineError(e) || (Boolean(firebaseUser) && e?.status !== 400)) {
        const paidCloud = await updateAvailableRidePaymentInFirestore(id, 'PAID').catch(() => false);
        if (paidCloud) {
          toast.success(tr(lang, 'Cash payment recorded cleanly.', 'نقد ادائیگی کامیابی سے درج ہو گئی۔'));
          await onRefresh();
          return;
        }
      }
      toast.error(e?.message || tr(lang, 'Could not record cash payment.', 'نقد ادائیگی درج نہیں ہو سکی۔'));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelTrip = async (tripId: string, reasonCode?: string, reasonText?: string) => {
    setBusyId(tripId);
    try {
      const partnerTk = getRoleToken('partner');
      let res: any = null;
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(partnerTk)) {
        res = await apiRequest(`/api/partner/trips/${tripId}/cancel`, {
          method: 'POST',
          role: 'partner',
          body: { reasonCode, reasonText },
        });
      }
      await cancelAvailableRideInFirestore(tripId).catch(() => false);
      setCancelModalTrip(null);
      const penaltyPkr = Number(res?.penaltyPkr || 0);
      if (penaltyPkr > 0) {
        toast.warning(
          tr(
            lang,
            `Trip cancelled. Rs. ${penaltyPkr} penalty deducted from your wallet.`,
            `ٹرپ منسوخ کر دیا گیا۔ آپ کے والٹ سے ${penaltyPkr} روپے کی پینلٹی کٹ گئی ہے۔`
          )
        );
      } else {
        toast.info(tr(lang, 'Trip cancelled cleanly.', 'ٹرپ منسوخ کر دیا گیا۔'));
      }
      await onRefresh();
    } catch (e: any) {
      if (isNotFoundOrOfflineError(e) || (Boolean(firebaseUser) && e?.status !== 400)) {
        const cancelledCloud = await cancelAvailableRideInFirestore(tripId).catch(() => false);
        if (cancelledCloud) {
          setCancelModalTrip(null);
          toast.info(tr(lang, 'Trip cancelled cleanly.', 'ٹرپ کامیابی سے منسوخ ہو گیا۔'));
          await onRefresh();
          return;
        }
      }
      toast.error(e?.message || tr(lang, 'Could not cancel trip.', 'ٹرپ منسوخ نہیں ہو سکا۔'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 w-full min-w-0 max-w-4xl mx-auto pb-24 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className={`font-serif text-2xl sm:text-3xl font-bold ${isDark ? 'text-white' : 'text-ds-text'}`}>
            {tr(lang, 'My Trips', 'میرے ٹرپس')}
          </h2>
          <button
            type="button"
            onClick={onToggleGpsSharing}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
              gpsSharing
                ? 'bg-emerald-700 text-white border-emerald-600'
                : isDark
                ? 'bg-ds-obsidian-elevated text-zinc-200 border-white/15 hover:border-ds-gold'
                : 'bg-white text-zinc-700 border-ds-border-warm hover:border-ds-gold'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-ds-gold" />
            {gpsSharing
              ? tr(lang, 'Live GPS Sharing Active', 'لائیو جی پی ایس شیئرنگ فعال')
              : tr(lang, 'Share Live GPS', 'لائیو جی پی ایس شیئر کریں')}
          </button>
        </div>

        <div className={`w-full border-b ${isDark ? 'border-white/15' : 'border-ds-border-warm'}`}>
          <div className="flex sm:grid sm:grid-cols-6 gap-1 overflow-x-auto no-scrollbar">
            {(['daily', 'requested', 'schedule', 'active', 'completed', 'cancelled'] as const).map((tb) => {
              const count =
                tb === 'daily'
                  ? effectiveRoutes.filter((r) => r.is_active !== false).length || (hasScheduleTrips ? 1 : 0)
                  : tb === 'requested'
                  ? requestedRides.length
                  : trips.filter((tItem) => {
                      if (isRidePurged(tItem)) return false;
                      if (tb === 'schedule') {
                        return (
                          tItem.booking_mode === 'schedule' &&
                          ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
                        );
                      }
                      if (tb === 'active') return ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status);
                      if (tb === 'completed') return tItem.status === 'completed';
                      return tItem.status === 'cancelled';
                    }).length;
              const isSelected = tab === tb;
              const hasUnseenRedAlert = tb === 'requested' && unseenApprovedIds.length > 0;
              return (
                <button
                  key={tb}
                  type="button"
                  onClick={() => {
                    setTab(tb);
                    if (tb === 'requested' && unseenApprovedIds.length > 0) {
                      onMarkApprovedSeen?.();
                    }
                  }}
                  className={`relative shrink-0 pb-3 pt-2 px-2.5 sm:px-1 text-ds-micro sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'text-ds-gold font-bold'
                      : hasUnseenRedAlert
                      ? 'text-red-600 font-bold'
                      : isDark
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-500 hover:text-ds-text'
                  }`}
                >
                  <span className="truncate">{tabLabels[tb]}</span>
                  <span
                    className={`font-mono text-ds-2xs px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                      hasUnseenRedAlert
                        ? 'bg-red-600 text-white font-black ring-2 ring-red-200 animate-pulse'
                        : isSelected
                        ? 'bg-ds-gold text-ds-text'
                        : isDark
                        ? 'bg-ds-obsidian-elevated text-zinc-300'
                        : 'bg-[#F4EFE4] text-zinc-600'
                    }`}
                  >
                    {count}
                  </span>
                  {isSelected && (
                    <motion.span
                      layoutId="partner-trips-tab-underline"
                      transition={BOOKING_CARD_SPRING}
                      className="absolute left-1 right-1 -bottom-[1px] h-[2.5px] rounded-full bg-ds-gold"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <BookingStateShiftBanner
        event={transitionEvent}
        lang={lang}
        onAction={(targetStage: BookingStageBucket) => {
          if (targetStage === 'active' || targetStage === 'completed' || targetStage === 'cancelled') {
            setTab(targetStage);
          }
          setTransitionEvent(null);
        }}
        onDismiss={() => setTransitionEvent(null)}
      />

      {chainedRide && (
        <div className="rounded-2xl border-2 p-4 space-y-2 bg-ds-surface-gold border-ds-gold text-ds-text">
          <div className="flex items-center justify-between gap-2">
            <span className="px-2 py-0.5 rounded-md bg-ds-gold text-ds-text text-ds-2xs font-black uppercase tracking-wider">
              {tr(lang, 'Predictive Next Ride Queued', 'اگلی متوقع چینڈ رائیڈ')}
            </span>
            <span className="font-mono text-base font-black text-ds-text">
              Rs. {Number(chainedRide.agreed_fare_pkr || chainedRide.proposed_fare_pkr).toLocaleString()}
            </span>
          </div>
          <p className="text-xs font-semibold">
            {chainedRide.pickup_address} → {chainedRide.dropoff_address}
          </p>
          <div className="flex items-center justify-between gap-2 text-ds-micro">
            <span className="text-emerald-700 font-bold">
              {tr(lang, 'Auto-starts when current ride finishes.', 'موجودہ رائیڈ ختم ہوتے ہی خودکار شروع ہو جائے گی۔')}
            </span>
            {onDeclineChainedRide && (
              <button
                type="button"
                onClick={() => void onDeclineChainedRide(chainedRide.id)}
                className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 font-bold"
              >
                {tr(lang, 'Decline Next', 'اگلی چھوڑ دیں')}
              </button>
            )}
          </div>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {tab === 'daily' ? (
          <motion.div
            key="partner-daily-route-console"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
          >
            <DriverDailyRouteConsole
              lang={lang}
              dark={isDark}
              profile={profile}
              routes={effectiveRoutes}
              trips={trips}
              requestedRides={requestedRides}
              driverGps={driverGps}
              gpsSharing={gpsSharing}
              onToggleOnline={onToggleOnline}
              onToggleGpsSharing={onToggleGpsSharing}
              onRefresh={onRefresh}
              onTransitionTrip={handleTransition}
              onOpenComm={(booking, commTab) => setSecureCommTarget({ booking, tab: commTab })}
              onOpenFullHistory={() => setTab('completed')}
              onOpenSupport={onOpenSupportTab || (() => triggerExternalUrl('tel:+923125007782'))}
              onOpenRoutes={onOpenRoutesTab}
            />
          </motion.div>
        ) : tab === 'requested' ? (
          requestedRides.length === 0 ? (
            <motion.div
              key="partner-requested-empty"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className={`rounded-3xl border p-10 text-center text-sm space-y-2 ${
                isDark ? 'border-white/15 bg-ds-obsidian-soft text-zinc-400' : 'border-ds-border-warm bg-white text-zinc-500'
              }`}
            >
              <p className="font-bold">
                {tr(
                  lang,
                  'No requested rides yet. Send requests from Pick & Drop · Share inside Rides.',
                  'ابھی آپ نے کسی رائیڈ پر ریکویسٹ نہیں بھیجی۔ رائیڈز میں پک اینڈ ڈراپ سیکشن سے ریکویسٹ بھیجیں۔'
                )}
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="partner-requested-list"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="space-y-3"
            >
              {requestedRides.map((reqRide) => {
                const isApproved = reqRide.application_status === 'approved';
                const isRejected = reqRide.application_status === 'rejected';
                const isExpanded = Boolean(expandedRequestedIds[reqRide.id]);
                const isUnlocked = Boolean(reqRide.contact_unlocked);
                const totalFare = Number(
                  reqRide.agreed_fare_pkr || reqRide.application_proposed_fare_pkr || reqRide.total_bill_pkr || reqRide.proposed_fare_pkr || 0
                );
                const commPct = Number(reqRide.commission_pct ?? config?.monthlyCommissionPct ?? 10);
                const advanceCommPkr = Number(
                  reqRide.advance_commission_pkr || Math.round((totalFare * commPct) / 100)
                );
                const remainingFarePkr = Number(
                  reqRide.remaining_driver_fare_pkr ?? Math.max(0, totalFare - advanceCommPkr)
                );
                const waUrl = isUnlocked
                  ? formatWhatsAppUrl(reqRide.passenger_whatsapp || reqRide.passenger_phone)
                  : null;
                const toggleExpand = () => {
                  const nextOpen = !isExpanded;
                  setExpandedRequestedIds((prev) => ({ ...prev, [reqRide.id]: nextOpen }));
                  if (nextOpen && isApproved) {
                    onMarkApprovedSeen?.(reqRide.id);
                  }
                };

                return (
                  <div
                    key={reqRide.id}
                    className={`rounded-ds-2xl border-2 overflow-hidden transition-all ${
                      isApproved
                        ? isDark
                          ? 'bg-ds-obsidian-soft border-red-500 shadow-[0_10px_28px_-6px_rgba(220,38,38,0.35)]'
                          : 'bg-white border-red-600 shadow-[0_10px_28px_-6px_rgba(220,38,38,0.22)]'
                        : isRejected
                        ? isDark
                          ? 'bg-ds-obsidian-soft border-white/10 opacity-75'
                          : 'bg-white border-zinc-200 opacity-80'
                        : isDark
                        ? 'bg-ds-obsidian-soft border-ds-gold/40'
                        : 'bg-white border-ds-gold/45 shadow-sm'
                    }`}
                  >
                    {/* BIG RED ACCEPTED STAMP ON TOP OF COLLAPSED CARD */}
                    {isApproved && (
                      <button
                        type="button"
                        onClick={toggleExpand}
                        className="w-full px-4 py-2.5 bg-gradient-to-r from-red-600 via-red-600 to-rose-600 text-white flex flex-wrap items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 shrink-0 text-white" />
                          <span className="text-base sm:text-lg font-black tracking-wider uppercase">
                            ACCEPTED · {tr(lang, 'RIDE APPROVED!', 'آپ کی رائیڈ لگ گئی!')}
                          </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-white text-red-700 text-[11px] font-black uppercase">
                          {isUnlocked
                            ? tr(lang, 'Contact Unlocked', 'نمبر کُھل گیا')
                            : tr(lang, 'Tap to Open', 'تفصیل کھولیں')}
                        </span>
                      </button>
                    )}

                    {/* Collapsed Summary Header (Always Visible) */}
                    <button
                      type="button"
                      onClick={toggleExpand}
                      className="w-full p-4 text-left flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-white' : 'text-ds-text'}`}>
                            {reqRide.id}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                              isApproved
                                ? 'bg-red-100 text-red-800 border border-red-300'
                                : isRejected
                                ? 'bg-zinc-200 text-zinc-700'
                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}
                          >
                            {isApproved
                              ? 'ACCEPTED'
                              : isRejected
                              ? tr(lang, 'Not Selected', 'منتخب نہیں')
                              : tr(lang, 'Pending Review', 'منظوری زیرِ غور')}
                          </span>
                          {reqRide.passenger_name && (
                            <span className={`text-xs font-bold truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                              · {reqRide.passenger_name}
                            </span>
                          )}
                        </div>
                        <p dir="auto" className={`text-xs sm:text-sm font-bold line-clamp-1 ${isDark ? 'text-white' : 'text-ds-text'}`}>
                          {extractShortAreaName(reqRide.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)} →{' '}
                          {extractShortAreaName(reqRide.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                        </p>
                        <div className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          {reqRide.pickup_date} · {reqRide.pickup_time}
                          {reqRide.distance_km ? ` · ${reqRide.distance_km} km` : ''}
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-end gap-1">
                        <span className={`font-mono text-base font-black ${isDark ? 'text-[#F5D266]' : 'text-ds-text'}`}>
                          Rs. {totalFare.toLocaleString()}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                          {isExpanded ? tr(lang, 'Hide', 'بند کریں') : tr(lang, 'Details', 'تفصیل')}
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </button>

                    {/* Expanded Details Panel */}
                    {isExpanded && (
                      <div className={`px-4 pb-4 pt-2 border-t space-y-3 ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                        <div className={`grid grid-cols-3 gap-2 rounded-xl border p-2.5 text-center ${
                          isDark ? 'bg-white/[0.03] border-white/10' : 'bg-[#FAF8F2] border-zinc-200'
                        }`}>
                          <div>
                            <div className="text-[10px] font-bold text-zinc-500">{tr(lang, 'Monthly Fare', 'ماہانہ کرایہ')}</div>
                            <div className="font-mono text-xs font-black">Rs. {totalFare.toLocaleString()}</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold text-amber-700">{tr(lang, `Adv (${commPct}%)`, `ایڈوانس (${commPct}%)`)}</div>
                            <div className="font-mono text-xs font-black text-amber-700">Rs. {advanceCommPkr.toLocaleString()}</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold text-emerald-700">{tr(lang, 'Your Balance', 'آپ کی رقم')}</div>
                            <div className="font-mono text-xs font-black text-emerald-700">Rs. {remainingFarePkr.toLocaleString()}</div>
                          </div>
                        </div>

                        {isApproved && (
                          <div className="space-y-2.5">
                            <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${
                              isUnlocked
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : 'bg-amber-50 border-amber-300 text-amber-900'
                            }`}>
                              <div className="text-xs font-bold flex items-center gap-1.5">
                                {isUnlocked ? <Unlock className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-amber-600" />}
                                <span>
                                  {isUnlocked
                                    ? tr(lang, 'Agreement Signed & Passenger Contact Unlocked!', 'معاہدہ مکمل اور مسافر کا نمبر کُھل چکا ہے!')
                                    : reqRide.driver_agreement_signed
                                    ? tr(lang, 'You signed! Waiting for passenger agreement / escrow.', 'آپ نے سائن کر دیا! مسافر کے ایڈوانس کی تکمیل کا انتظار ہے۔')
                                    : tr(lang, 'Sign Digital Agreement to unlock passenger phone & WhatsApp.', 'مسافر کا فون اور واٹس ایپ کھولنے کے لیے ڈیجیٹل معاہدہ سائن کریں۔')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setAgreementModalBooking(reqRide)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-xs font-black shadow-xs"
                              >
                                <FileCheck2 className="w-3.5 h-3.5" />
                                {reqRide.driver_agreement_signed
                                  ? tr(lang, 'View Agreement', 'معاہدہ دیکھیں')
                                  : tr(lang, 'Sign Agreement & Unlock', 'معاہدہ سائن اور ان لاک کریں')}
                              </button>
                            </div>

                            {isUnlocked && (
                              <div className="flex flex-wrap items-center gap-2">
                                {reqRide.passenger_phone && (
                                  <a
                                    href={`tel:${reqRide.passenger_phone}`}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    {tr(lang, `Call ${reqRide.passenger_phone}`, `کال کریں (${reqRide.passenger_phone})`)}
                                  </a>
                                )}
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] hover:brightness-95 text-white text-xs font-extrabold shadow-xs"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    {tr(lang, 'WhatsApp Passenger', 'واٹس ایپ مسافر')}
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </motion.div>
          )
        ) : filtered.length === 0 ? (
          <motion.div
            key={`partner-trips-empty-${tab}`}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`rounded-3xl border p-10 text-center text-sm ${
              isDark ? 'border-white/15 bg-ds-obsidian-soft text-zinc-400' : 'border-ds-border-warm bg-white text-zinc-500'
            }`}
          >
            {lang === 'ur' ? `کوئی ${tabLabels[tab]} ٹرپ موجود نہیں۔` : `No ${tab} trips found.`}
          </motion.div>
        ) : (
            <motion.div
              key={`partner-trips-list-${tab}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              <VirtualWindowList
                items={filtered}
                initialCount={14}
                stepCount={14}
                className="space-y-4 px-1.5 sm:px-1 py-1"
                getKey={(trip) => trip.id}
                loadMoreLabel={tr(lang, 'Load more trips', 'مزید ٹرپس دکھائیں')}
                renderItem={(trip) => {
                  const action = nextStepMap[trip.status];
                  const isHighlighted = highlightedTripId === trip.id;
                  const distToPickupKm = driverGps
                    ? haversineDistanceKm(driverGps.lat, driverGps.lng, trip.pickup_lat, trip.pickup_lng)
                    : null;
                  const distToDropoffKm = driverGps
                    ? haversineDistanceKm(driverGps.lat, driverGps.lng, trip.dropoff_lat, trip.dropoff_lng)
                    : null;
                  const hidePickupNav =
                    ['confirmed', 'on_the_way'].includes(trip.status) &&
                    distToPickupKm !== null &&
                    distToPickupKm <= 0.35;
                  const transitionLockedByGps = Boolean(
                    (action?.next === 'arrived' && (!driverGps || distToPickupKm === null || distToPickupKm > 0.35)) ||
                      (action?.next === 'completed' && (!driverGps || distToDropoffKm === null || distToDropoffKm > 0.45))
                  );
                  const gpsLockNote =
                    action?.next === 'arrived'
                      ? !driverGps || distToPickupKm === null
                        ? tr(lang, 'Waiting for GPS near pickup', 'پِک اپ کے قریب GPS کا انتظار')
                        : distToPickupKm <= 0.35
                        ? tr(lang, `Ready (${Math.round(distToPickupKm * 1000)}m ≤ 350m)`, `تیار (${Math.round(distToPickupKm * 1000)}m)`)
                        : tr(lang, `${distToPickupKm.toFixed(2)} km to pickup (≤ 350m needed)`, `پِک اپ سے ${distToPickupKm.toFixed(2)} km دور`)
                      : action?.next === 'completed'
                      ? !driverGps || distToDropoffKm === null
                        ? tr(lang, 'Waiting for GPS near drop-off', 'منزل کے قریب GPS کا انتظار')
                        : distToDropoffKm <= 0.45
                        ? tr(lang, `Ready (${Math.round(distToDropoffKm * 1000)}m ≤ 450m)`, `تیار (${Math.round(distToDropoffKm * 1000)}m)`)
                        : tr(lang, `${distToDropoffKm.toFixed(2)} km to drop-off (≤ 450m needed)`, `منزل سے ${distToDropoffKm.toFixed(2)} km دور`)
                      : null;

                  return (
                    <div
                      style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                      className={`rounded-ds-2xl border p-5 space-y-4 transition-[border-color] duration-150 ease-out ${
                        isDark
                          ? 'bg-ds-obsidian-soft text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.5)]'
                          : 'bg-white text-ds-text shadow-[0_8px_24px_-6px_rgba(13,13,16,0.11),0_3px_10px_-3px_rgba(212,160,23,0.14)] hover:shadow-[0_16px_36px_-8px_rgba(13,13,16,0.17),0_8px_20px_-4px_rgba(212,160,23,0.22)] ring-1 ring-inset ring-amber-50/70'
                      } ${
                        isHighlighted
                          ? trip.status === 'completed'
                            ? 'border-ds-gold ring-2 ring-ds-gold/35'
                            : 'border-emerald-400 ring-2 ring-emerald-400/35'
                          : 'border-ds-gold/40 hover:border-ds-gold/75'
                      }`}
                    >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-white' : 'text-ds-text'}`}>{trip.id}</span>
                          <AnimatedStatusBadge status={trip.status} lang={lang} />
                          <span className={`text-xs font-bold truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            · {trip.passenger_name}
                          </span>
                        </div>

                        {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-700 font-mono text-ds-2xs font-bold">
                              <ShieldCheck className="w-2.5 h-2.5" />
                              {formatMaskedPhone(trip.passenger_masked_number || trip.passenger_phone, trip.id)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSecureCommTarget({ booking: trip, tab: 'call', autoStartCall: true })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-ds-2xs font-bold border-b-2 border-emerald-800 hover:bg-emerald-700"
                            >
                              <Phone className="w-2.5 h-2.5" />
                              {trip.booking_mode === 'schedule'
                                ? tr(lang, 'Call in App', 'ایپ کال')
                                : tr(lang, 'Masked Call', 'محفوظ کال')}
                            </button>
                            {trip.booking_mode === 'schedule' && !trip.contact_unlocked ? (
                              <button
                                type="button"
                                onClick={() => setAgreementModalBooking(trip)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-ds-2xs font-black shadow-xs"
                              >
                                <Lock className="w-2.5 h-2.5" />
                                {tr(lang, 'Sign Agreement & Unlock Number', 'معاہدہ سائن کر کے نمبر کھولیں')}
                              </button>
                            ) : (
                              <>
                                {trip.booking_mode === 'schedule' && trip.contact_unlocked && trip.passenger_phone && (
                                  <a
                                    href={`tel:${trip.passenger_phone}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-400 border-b-2 text-emerald-700 text-ds-2xs font-bold hover:bg-emerald-50"
                                  >
                                    <Phone className="w-2.5 h-2.5" />
                                    {tr(lang, 'Phone Call', 'فون کال')}
                                  </a>
                                )}
                                {trip.booking_mode === 'schedule' &&
                                  trip.contact_unlocked &&
                                  formatWhatsAppUrl(trip.passenger_whatsapp || trip.passenger_phone) && (
                                    <a
                                      href={formatWhatsAppUrl(trip.passenger_whatsapp || trip.passenger_phone)!}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#25D366] text-white text-ds-2xs font-bold hover:brightness-95"
                                    >
                                      <MessageCircle className="w-2.5 h-2.5" />
                                      {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                                    </a>
                                  )}
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setSecureCommTarget({ booking: trip, tab: 'chat' })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ds-gold text-ds-text text-ds-2xs font-bold border-b-2 border-[#B3830E] hover:bg-ds-gold-soft"
                            >
                              <MessageSquare className="w-2.5 h-2.5" />
                              {tr(lang, 'Chat / Voice', 'چیٹ / وائس')}
                            </button>
                            {trip.booking_mode === 'schedule' && (
                              <a
                                href={getAdminContactInfo().telHref}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-ds-2xs font-bold border-b-2 border-blue-800"
                              >
                                <Phone className="w-2.5 h-2.5" />
                                {tr(lang, `Call Admin (${getAdminContactInfo().displayPhone})`, `ایڈمن کال (${getAdminContactInfo().displayPhone})`)}
                              </a>
                            )}
                          </div>
                        )}

                        {/* Clean Vertical A -> B Route Box */}
                        <div className={`rounded-2xl border p-2.5 space-y-1 ${
                          isDark ? 'bg-white/[0.04] border-white/10' : 'bg-[#FAF9F6] border-zinc-200/85'
                        }`}>
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5 w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[9.5px] font-black flex items-center justify-center shrink-0">
                              A
                            </span>
                            <p dir="auto" className={`text-xs sm:text-[13px] font-extrabold leading-snug line-clamp-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                              {extractShortAreaName(trip.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                            </p>
                          </div>
                          <div className="ps-[8px]">
                            <span className={`block w-[1.5px] h-2.5 border-s-2 border-dashed ${isDark ? 'border-zinc-600' : 'border-zinc-300'}`} />
                          </div>
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5 w-4.5 h-4.5 rounded-full bg-[#059669] text-white text-[9.5px] font-black flex items-center justify-center shrink-0">
                              B
                            </span>
                            <p dir="auto" className={`text-xs sm:text-[13px] font-extrabold leading-snug line-clamp-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                              {extractShortAreaName(trip.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                            </p>
                          </div>
                        </div>

                        <div className={`flex flex-wrap items-center gap-2 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          <span className="font-semibold tabular-nums">
                            {trip.pickup_date} · {trip.pickup_time}
                            {trip.expected_dropoff_time ? ` → ${trip.expected_dropoff_time}` : ''} · {trip.distance_km} km
                          </span>
                          {trip.booking_mode === 'schedule' && Array.isArray(trip.schedule_days) && trip.schedule_days.length > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-ds-surface-gold text-ds-gold-dark font-bold text-ds-2xs">
                              {formatShortcutDaysRange(trip.schedule_days, lang)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMapTripIds((prev) => ({
                                ...prev,
                                [trip.id]: !prev[trip.id],
                              }))
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-extrabold transition-colors ${
                              expandedMapTripIds[trip.id]
                                ? 'bg-amber-500 border-amber-600 text-[#0D0D10]'
                                : isDark
                                ? 'bg-white/10 border-white/15 text-amber-300 hover:bg-white/15'
                                : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                            }`}
                          >
                            <Route className="w-3 h-3" />
                            <span>
                              {expandedMapTripIds[trip.id]
                                ? tr(lang, 'Hide Live Map', 'لائیو میپ چھپائیں')
                                : tr(lang, 'Live Route Map', 'لائیو روٹ میپ')}
                            </span>
                          </button>
                          <a
                            href={getGoogleMapsRouteUrl(
                              trip.pickup_lat,
                              trip.pickup_lng,
                              trip.dropoff_lat,
                              trip.dropoff_lng,
                              trip.pickup_address,
                              trip.dropoff_address
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>{tr(lang, 'Google Maps', 'گوگل میپس')}</span>
                          </a>
                          {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && !hidePickupNav && (
                            <a
                              href={getGoogleMapsNavigationUrl(
                                ['confirmed', 'on_the_way'].includes(trip.status) ? trip.pickup_lat : trip.dropoff_lat,
                                ['confirmed', 'on_the_way'].includes(trip.status) ? trip.pickup_lng : trip.dropoff_lng,
                                ['confirmed', 'on_the_way'].includes(trip.status) ? trip.pickup_address : trip.dropoff_address
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-bold text-ds-gold hover:underline"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>
                                {['confirmed', 'on_the_way'].includes(trip.status)
                                  ? tr(lang, 'Navigate Pickup', 'پِک اپ پر جائیں')
                                  : tr(lang, 'Navigate Drop-off', 'منزل پر جائیں')}
                              </span>
                            </a>
                          )}
                        </div>
                      </div>

                      <div className={`text-right shrink-0 rounded-2xl border px-3 py-2 ${
                        isDark ? 'bg-white/5 border-white/10' : 'bg-[#FAF8F2] border-[#E6DAC0]'
                      }`}>
                        <div className={`font-display text-lg font-black tabular-nums ${isDark ? 'text-[#F5D266]' : 'text-ds-text'}`}>
                          Rs. {Number(trip.agreed_fare_pkr || trip.total_bill_pkr).toLocaleString()}
                        </div>
                        <div className={`text-ds-2xs font-mono font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          {trip.booking_mode === 'schedule'
                            ? `${trip.commission_pct ?? 10}% ${tr(lang, 'App Fee', 'ایپ کمیشن')} · `
                            : `${tr(lang, 'Fee:', 'فیس:')} Rs. ${Number(trip.commission_pkr).toLocaleString()} · `}
                          {trPaymentStatus(lang, trip.payment_status)}
                        </div>
                      </div>
                    </div>

                    {gpsLockNote && (
                      <div className={`px-3 py-1.5 rounded-xl text-ds-micro font-mono font-bold border ${
                        !transitionLockedByGps
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}>
                        {gpsLockNote}
                      </div>
                    )}

                    <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isDark ? 'border-white/10' : 'border-ds-border-warm/60'}`}>
                      <AnimatePresence mode="wait" initial={false}>
                        {action && (
                          <motion.button
                            key={`${trip.id}-${action.next}`}
                            initial={{ opacity: 0, scale: 0.94 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.94 }}
                            transition={{ duration: 0.16 }}
                            type="button"
                            disabled={busyId === trip.id || transitionLockedByGps}
                            onClick={() => handleTransition(trip.id, action.next)}
                            className="pr-no-recolor px-4 py-2 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text text-xs font-extrabold hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {action.label}
                          </motion.button>
                        )}
                      </AnimatePresence>
                      {trip.status === 'completed' && trip.payment_status !== 'PAID' && (
                        <button
                          type="button"
                          disabled={busyId === trip.id}
                          onClick={() => handleRecordCash(trip.id)}
                          className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                        >
                          {tr(lang, 'Record Cash Payment Collected', 'نقد وصولی درج کریں')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setInvoiceBooking(trip)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                          isDark
                            ? 'border-white/15 bg-ds-obsidian-elevated text-white hover:bg-white/10'
                            : 'border-ds-border-warm bg-white text-ds-text hover:bg-ds-surface-warm'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 text-ds-gold" />
                        {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBookingPdf(trip, 'partner', trip.passenger_name)}
                        className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ds-surface-gold text-ds-text border border-ds-gold text-xs font-bold hover:bg-[#F5E7B8]"
                      >
                        <Download className="w-3.5 h-3.5 text-ds-gold-deep" />
                        {tr(lang, 'Trip PDF Invoice', 'ٹرپ پی ڈی ایف بل')}
                      </button>
                      {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                        <>
                          <button
                            type="button"
                            disabled={smartRouteBusyId === trip.id}
                            onClick={() => void handleFetchSmartRoute(trip)}
                            className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors disabled:opacity-50 border-ds-gold bg-ds-surface-gold text-ds-text hover:bg-amber-100"
                          >
                            <Route className="w-3.5 h-3.5 text-ds-gold" />
                            {smartRouteBusyId === trip.id
                              ? tr(lang, 'Routing...', 'روٹنگ...')
                              : tr(lang, 'AI Smart Route', 'اے آئی اسمارٹ روٹ')}
                          </button>
                          <button
                            type="button"
                            disabled={safetyBusyId === trip.id}
                            onClick={() => void handleTriggerSafetySos(trip)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            {tr(lang, 'Safety SOS', 'سیفٹی SOS')}
                          </button>
                          {Boolean(config?.driverCancelEnabled) && (
                            <button
                              type="button"
                              disabled={busyId === trip.id}
                              onClick={() => setCancelModalTrip(trip)}
                              className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-bold disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                              {tr(lang, 'Cancel Ride', 'رائیڈ منسوخ')}
                            </button>
                          )}
                        </>
                      )}
                      {trip.booking_mode === 'schedule' && tab !== 'schedule' && (
                        <button
                          type="button"
                          onClick={() => setExpandedCalendarId((prev) => (prev === trip.id ? null : trip.id))}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                            expandedCalendarId === trip.id
                              ? 'bg-ds-gold text-ds-text border-ds-gold'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <CalendarDays className="w-3.5 h-3.5" />
                          {tr(
                            lang,
                            `Schedule (${resolvePackageTotalDays(trip)}d)`,
                            `شیڈول کیلنڈر (${resolvePackageTotalDays(trip)} دن)`
                          )}
                        </button>
                      )}
                    </div>

                    {expandedMapTripIds[trip.id] && (
                      <div className="rounded-2xl overflow-hidden border border-ds-gold/45">
                        <StreetMap
                          center={[
                            Number.isFinite(Number(trip.pickup_lat)) ? Number(trip.pickup_lat) : 33.6844,
                            Number.isFinite(Number(trip.pickup_lng)) ? Number(trip.pickup_lng) : 73.0479,
                          ]}
                          zoom={13}
                          pickup={
                            Number.isFinite(Number(trip.pickup_lat)) && Number.isFinite(Number(trip.pickup_lng))
                              ? {
                                  label: trip.pickup_address || 'Pickup',
                                  lat: Number(trip.pickup_lat),
                                  lng: Number(trip.pickup_lng),
                                }
                              : null
                          }
                          dropoff={
                            Number.isFinite(Number(trip.dropoff_lat)) && Number.isFinite(Number(trip.dropoff_lng))
                              ? {
                                  label: trip.dropoff_address || 'Drop-off',
                                  lat: Number(trip.dropoff_lat),
                                  lng: Number(trip.dropoff_lng),
                                }
                              : null
                          }
                          livePartner={
                            driverGps
                              ? {
                                  lat: driverGps.lat,
                                  lng: driverGps.lng,
                                  label: tr(lang, 'Your Location', 'آپ کی لوکیشن'),
                                }
                              : null
                          }
                          liveRouteTarget={
                            ['confirmed', 'on_the_way'].includes(trip.status) ? 'pickup' : 'dropoff'
                          }
                          fitFocusMode="passenger_driver"
                          heightClass="h-56 w-full"
                          lang={lang}
                        />
                      </div>
                    )}

                    {smartRouteByTrip[trip.id] && (
                      <div className={`rounded-xl border p-3 text-xs space-y-1 ${
                        isDark ? 'bg-[#1D1A12] border-ds-gold/50 text-amber-100' : 'bg-amber-50/70 border-ds-gold/50 text-ds-text'
                      }`}>
                        <div className="flex items-center justify-between font-bold text-ds-gold">
                          <span className="inline-flex items-center gap-1.5">
                            <Route className="w-3.5 h-3.5" />
                            {smartRouteByTrip[trip.id].recommendedCorridor}
                          </span>
                          <span className="font-mono text-ds-micro text-emerald-500">
                            -{smartRouteByTrip[trip.id].estimatedTimeSavedMin} min
                          </span>
                        </div>
                        <p className="text-ds-micro opacity-85">{smartRouteByTrip[trip.id].advisorySummary}</p>
                      </div>
                    )}

                    <AnimatePresence initial={false}>
                      {trip.booking_mode === 'schedule' && (tab === 'schedule' || expandedCalendarId === trip.id) && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden pt-2"
                        >
                          <MonthlyAttendanceCalendar
                            booking={trip}
                            role="partner"
                            lang={lang}
                            onScheduleChanged={onRefresh}
                            onClose={tab === 'schedule' ? undefined : () => setExpandedCalendarId(null)}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <SponsoredAdsSection
        lang={lang}
        configAds={config?.sponsoredAds}
        audience="partner"
        compact
        className="pt-1"
      />

      <InvoiceViewerModal
        booking={invoiceBooking}
        viewerRole="partner"
        passengerName={invoiceBooking?.passenger_name}
        lang={lang}
        onClose={() => setInvoiceBooking(null)}
      />
      {secureCommTarget && (
        <SecureCallAndChatModal
          isOpen={Boolean(secureCommTarget)}
          bookingId={secureCommTarget.booking.id}
          role="partner"
          peerName={secureCommTarget.booking.passenger_name || tr(lang, 'Passenger', 'مسافر')}
          peerRoleLabel={tr(lang, 'Passenger · Privacy Masked', 'مسافر · نمبر پوشیدہ')}
          maskedNumber={secureCommTarget.booking.passenger_masked_number || secureCommTarget.booking.passenger_phone}
          directPhoneNumber={
            secureCommTarget.booking.booking_mode === 'schedule' && secureCommTarget.booking.contact_unlocked
              ? secureCommTarget.booking.passenger_phone || null
              : null
          }
          initialTab={secureCommTarget.tab}
          incomingOffer={secureCommTarget.incomingOffer || null}
          autoStartCall={Boolean(secureCommTarget.autoStartCall)}
          awaitingCallerOffer={Boolean(secureCommTarget.awaitingCallerOffer)}
          lang={lang}
          onClose={() => setSecureCommTarget(null)}
        />
      )}
      <MonthlyAgreementModal
        open={Boolean(agreementModalBooking)}
        booking={agreementModalBooking}
        role="partner"
        lang={lang}
        config={config}
        walletBalancePkr={walletBalancePkr}
        onClose={() => setAgreementModalBooking(null)}
        onCompleted={onRefresh}
      />
      <CancellationReasonModal
        isOpen={Boolean(cancelModalTrip)}
        role="partner"
        booking={cancelModalTrip}
        config={config}
        lang={lang}
        busy={Boolean(cancelModalTrip && busyId === cancelModalTrip.id)}
        onClose={() => setCancelModalTrip(null)}
        onConfirmCancel={(reasonCode, reasonText) => {
          if (cancelModalTrip) {
            void handleCancelTrip(cancelModalTrip.id, reasonCode, reasonText);
          }
        }}
      />
    </div>
  );
};
