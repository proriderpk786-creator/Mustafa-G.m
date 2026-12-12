import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Flame,
  Globe,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Minus,
  Moon,
  MoreVertical,
  Navigation,
  Palette,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Route,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AnimatedStatusBadge,
  BOOKING_CARD_SPRING,
  bookingCardVariants,
  BookingStateShiftBanner,
  resolveBookingStageBucket,
  type BookingStageBucket,
  type BookingTransitionEvent,
} from '../../components/BookingMotion';
import { LuxuryMonogram } from '../../components/BrandMark';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { MonthlyAttendanceCalendar, resolvePackageTotalDays } from '../../components/MonthlyAttendanceCalendar';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { StreetMap, type MapFocusTarget } from '../../components/StreetMap';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatVehicleLabel, tr, trBookingStatus, trPaymentStatus, trService } from '../../i18n/translations';
import { apiRequest, getRoleToken, isNotFoundOrOfflineError } from '../../utils/api';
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
} from '../../utils/bookingExpiry';
import {
  getFleetCategoryShortLabel,
  isRideEligibleForPartner,
  normalizeFleetCategoryId,
} from '../../utils/fleetCategory';
import { downloadBookingPdf } from '../../utils/pdfGenerator';
import { requestAppPermission } from '../../utils/permissions';
import { playRideBell, RIDE_BELL_OPTIONS, stopRideBell, unlockRideBellAudio, type RideBellSoundId } from '../../utils/rideBell';
import { sendTestPushToSelf, subscribeBrowserWebPush } from '../../utils/webPushClient';
import type { Booking, DemandMapData, Language, PartnerProfile, PublicConfig, RouteResult, ServiceZone } from '../../types';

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
  '/assets/aistudio/1_85f0b054.jpeg',
  '/assets/aistudio/2_3bc3de51.jpeg',
  '/assets/aistudio/3_c134116d.jpeg',
  '/assets/aistudio/4_fddc1c76.jpeg',
  '/assets/aistudio/5_e28e3d3d.jpeg',
  '/assets/aistudio/6_cf0b27ac.jpeg',
  '/assets/aistudio/7_9ac1545a.jpeg',
  '/assets/aistudio/8_0bc58554.jpeg',
  '/assets/aistudio/9_8238dc78.jpeg',
  '/assets/aistudio/10_ae7e31c4.jpeg',
  '/assets/aistudio/11_d4d9cd9e.jpeg',
  '/assets/aistudio/12_d9881a32.jpeg',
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

type CategoryFilterKey = 'all' | 'instant' | 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';

const DutySlideSwitch: React.FC<{
  isOnline: boolean;
  lang: Language;
  onSetOnline: (online: boolean) => void;
}> = ({ isOnline, lang, onSetOnline }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerStartXRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const [dragProgress, setDragProgress] = useState<number | null>(null);

  const effectiveProgress = dragProgress !== null ? dragProgress : isOnline ? 1 : 0;

  const computeProgressFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return isOnline ? 1 : 0;
    const thumbHalf = rect.width * 0.25;
    const usableWidth = Math.max(1, rect.width - thumbHalf * 2);
    const raw = (clientX - (rect.left + thumbHalf)) / usableWidth;
    return Math.max(0, Math.min(1, raw));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerStartXRef.current = e.clientX;
    draggingRef.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerStartXRef.current === null) return;
    const dx = Math.abs(e.clientX - pointerStartXRef.current);
    if (dx > 6) {
      draggingRef.current = true;
      setDragProgress(computeProgressFromClientX(e.clientX));
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerStartXRef.current === null) return;
    const wasDragging = draggingRef.current;
    const progress = computeProgressFromClientX(e.clientX);
    pointerStartXRef.current = null;
    draggingRef.current = false;
    setDragProgress(null);

    if (wasDragging) {
      onSetOnline(progress >= 0.5);
      return;
    }

    const rect = trackRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      const clickedRight = e.clientX - rect.left >= rect.width / 2;
      if (clickedRight && !isOnline) {
        onSetOnline(true);
      } else if (!clickedRight && isOnline) {
        onSetOnline(false);
      } else {
        onSetOnline(!isOnline);
      }
    } else {
      onSetOnline(!isOnline);
    }
  };

  return (
    <div
      ref={trackRef}
      dir="ltr"
      role="switch"
      aria-checked={isOnline}
      aria-label={lang === 'ur' ? 'لاگ ان اور لاگ آؤٹ سلائیڈ بٹن' : 'Slide right for Login, left for Logout'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={() => {
        pointerStartXRef.current = null;
        draggingRef.current = false;
        setDragProgress(null);
      }}
      className={`relative flex-1 h-11 rounded-full p-1 border select-none touch-none cursor-pointer overflow-hidden transition-colors shadow-inner ${
        isOnline
          ? 'bg-[#ECFDF5] border-emerald-500/60'
          : 'bg-[#FAF7F2] border-[#D4A017]/65'
      }`}
    >
      {/* Background Zone Labels: Left = Logout | Right = Login */}
      <div className="relative z-0 grid grid-cols-2 w-full h-full items-center text-[11px] font-extrabold tracking-tight">
        <div
          className={`flex items-center justify-center gap-1 transition-opacity ${
            isOnline ? 'text-emerald-800 opacity-85' : 'opacity-0'
          }`}
        >
          <span>←</span>
          <span>{lang === 'ur' ? 'لاگ آؤٹ' : 'Logout'}</span>
        </div>
        <div
          className={`flex items-center justify-center gap-1 transition-opacity ${
            !isOnline ? 'text-[#8C6504] opacity-95' : 'opacity-0'
          }`}
        >
          <span>{lang === 'ur' ? 'لاگ ان' : 'Login'}</span>
          <span>→</span>
        </div>
      </div>

      {/* Sliding Active Thumb */}
      <div
        style={{
          left: `calc(${effectiveProgress * 50}% + 4px)`,
          transition: dragProgress !== null ? 'none' : 'left 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`absolute top-1 bottom-1 w-[calc(50%-8px)] rounded-full flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-black tracking-tight shadow-md pointer-events-none ${
          effectiveProgress >= 0.5
            ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 text-white border border-emerald-300/70 shadow-[0_3px_12px_rgba(16,185,129,0.35)]'
            : 'bg-gradient-to-r from-[#D4A017] to-[#F4C430] text-[#0D0D10] border border-[#B8860B]/60 shadow-[0_3px_10px_rgba(212,160,23,0.3)]'
        }`}
      >
        <Power className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">
          {effectiveProgress >= 0.5
            ? lang === 'ur'
              ? 'لاگ ان'
              : 'Login · ON'
            : lang === 'ur'
            ? 'لاگ آؤٹ'
            : 'Logout · OFF'}
        </span>
      </div>
    </div>
  );
};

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
  hideDutyTopBar?: boolean;
  instantOptIn?: boolean;
  onToggleInstantOptIn?: (desired?: boolean) => Promise<void> | void;
  onToggleOnline?: (desiredOnline?: boolean) => Promise<void> | void;
  onChangeLang?: (l: Language) => void;
  onLogout?: () => void;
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
  driverRingDurationSec = 5,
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
  feedScope = 'instant_only',
  hideDutyTopBar = false,
  instantOptIn = true,
  onToggleInstantOptIn,
  onToggleOnline,
  onChangeLang,
  onLogout,
}) => {
  const effectivelyBusy = Boolean(isBusy || activeInstantTrips.length > 0 || activeMonthlyTrips.length > 0);
  const autoNavLaunchedIdsRef = useRef<Set<string>>(new Set());
  const [detailsRequest, setDetailsRequest] = useState<Booking | null>(null);
  const [showDetailMapPreview, setShowDetailMapPreview] = useState(false);
  useEffect(() => {
    setShowDetailMapPreview(false);
  }, [detailsRequest?.id]);
  const [activeInstantAcceptedRide, setActiveInstantAcceptedRide] = useState<Booking | null>(null);
  const [minimizedInstantTripIds, setMinimizedInstantTripIds] = useState<string[]>([]);
  const [negotiationRide, setNegotiationRide] = useState<Booking | null>(null);
  const [negotiatedFare, setNegotiatedFare] = useState<number>(500);
  const effectiveRingSec = [5, 10, 15, 20].includes(Number(driverRingDurationSec))
    ? Number(driverRingDurationSec)
    : 5;
  const [ringSecondsLeft, setRingSecondsLeft] = useState<number>(effectiveRingSec);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const ringedRideIdsRef = useRef<Set<string>>(new Set());
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;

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
  } | null>(null);
  const [instantSafetyBusy, setInstantSafetyBusy] = useState(false);
  const [pushPermGranted, setPushPermGranted] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return true;
    return Notification.permission === 'granted';
  });
  const [pushEnablingBusy, setPushEnablingBusy] = useState(false);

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
    if (
      !effectivelyBusy &&
      profile.is_online === 1 &&
      instantOptIn &&
      incomingRideNotice &&
      incomingRideNotice.booking_mode === 'go_now' &&
      isRideEligibleForPartner({
        bookingMode: incomingRideNotice.booking_mode,
        serviceType: incomingRideNotice.service_type,
        rideCategoryId: incomingRideNotice.vehicle_category_id,
        rideCategoryName: incomingRideNotice.vehicle_category_name,
        partnerCategoryId: profile.vehicle_category_id,
        partnerVehicleName: profile.vehicle_name,
        partnerAcceptLowerCategories: Boolean(profile.accept_lower_categories),
      }) &&
      !isInstantBookingExpired(incomingRideNotice) &&
      !ringedRideIdsRef.current.has(incomingRideNotice.id) &&
      (!negotiationRide || negotiationRide.id !== incomingRideNotice.id)
    ) {
      setNegotiationRide(incomingRideNotice);
      setNegotiatedFare(incomingRideNotice.proposed_fare_pkr || 500);
      setRingSecondsLeft(effectiveRingSec);
    }
  }, [
    effectivelyBusy,
    incomingRideNotice?.id,
    profile.is_online,
    profile.vehicle_category_id,
    profile.vehicle_name,
    instantOptIn,
    effectiveRingSec,
  ]);

  // Dismiss incoming call overlay if expired, taken, busy, or vehicle category mismatches
  useEffect(() => {
    if (!negotiationRide) return;
    const categoryMatches = isRideEligibleForPartner({
      bookingMode: negotiationRide.booking_mode,
      serviceType: negotiationRide.service_type,
      rideCategoryId: negotiationRide.vehicle_category_id,
      rideCategoryName: negotiationRide.vehicle_category_name,
      partnerCategoryId: profile.vehicle_category_id,
      partnerVehicleName: profile.vehicle_name,
      partnerAcceptLowerCategories: Boolean(profile.accept_lower_categories),
    });
    if (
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
    effectivelyBusy,
    negotiationRide?.id,
    profile.is_online,
    profile.vehicle_category_id,
    profile.vehicle_name,
    instantOptIn,
    nowMs,
    incomingRideNotice,
    onDismissIncomingNotice,
  ]);

  // Configurable incoming call notification duration (default 5s; admin selectable 5s/10s/15s/20s)
  useEffect(() => {
    if (effectivelyBusy || !negotiationRide || profile.is_online !== 1 || !instantOptIn) return;
    const activeRideId = negotiationRide.id;
    const durationSec = effectiveRingSec;
    setRingSecondsLeft(durationSec);
    if (bellSoundRef.current !== 'muted') {
      playRideBell(bellSoundRef.current, Math.min(durationSec * 1000, 5000));
    }
    const ringTimer =
      durationSec > 5
        ? window.setInterval(() => {
            if (bellSoundRef.current !== 'muted') {
              playRideBell(bellSoundRef.current, 5000);
            }
          }, 5000)
        : null;

    const secTimer = window.setInterval(() => {
      setRingSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    const stopRingTimeout = window.setTimeout(() => {
      if (ringTimer !== null) window.clearInterval(ringTimer);
      window.clearInterval(secTimer);
      stopRideBell();
      ringedRideIdsRef.current.add(activeRideId);
      setNegotiationRide((curr) => (curr?.id === activeRideId ? null : curr));
      onDismissIncomingNotice?.();
    }, durationSec * 1000);

    return () => {
      if (ringTimer !== null) window.clearInterval(ringTimer);
      window.clearInterval(secTimer);
      window.clearTimeout(stopRingTimeout);
      stopRideBell();
    };
  }, [negotiationRide?.id, profile.is_online, instantOptIn, effectiveRingSec, onDismissIncomingNotice]);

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
  const [previewRoute, setPreviewRoute] = useState<RouteResult | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const toast = useToast();
  const { uiControls, themeId, setThemeId, isDark } = useTheme();
  const {
    firebaseUser,
    acceptAvailableRideInFirestore,
    applyToMonthlyRideInFirestore,
    updateAvailableRideStatusInFirestore,
    cancelAvailableRideInFirestore,
    updateOnlinePartnerLocationInFirestore,
  } = useFirebase();
  const [offerDrafts, setOfferDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelModalInstantRide, setCancelModalInstantRide] = useState<Booking | null>(null);
  const [locallySkippedIds, setLocallySkippedIds] = useState<string[]>([]);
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

  // Dismiss incoming call overlay if another driver accepts or ride is no longer searching
  useEffect(() => {
    if (!negotiationRide) return;
    const match = requests.find((r) => r.id === negotiationRide.id);
    if (!match || match.partner_id || !['searching', 'negotiating'].includes(match.status)) {
      setNegotiationRide(null);
      onDismissIncomingNotice?.();
    }
  }, [requests, negotiationRide?.id, onDismissIncomingNotice]);

  // Continually update driver GPS and push to server + Firestore during active instant trip
  useEffect(() => {
    if (!activeInstantAcceptedRide || typeof navigator === 'undefined' || !navigator.geolocation) return;
    const pushLoc = (lat: number, lng: number, forceCloud = false) => {
      setDriverGps({ lat, lng });
      void apiRequest('/api/partner/location', {
        method: 'POST',
        role: 'partner',
        body: {
          lat,
          lng,
          bookingId: activeInstantAcceptedRide.id,
        },
      }).catch(() => {});
      const now = Date.now();
      if (forceCloud || now - lastActiveTripCloudPushRef.current >= 4000) {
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
      { enableHighAccuracy: true, timeout: 6000 }
    );
    const watchId = navigator.geolocation.watchPosition(
      (pos) => pushLoc(pos.coords.latitude, pos.coords.longitude),
      () => {},
      { enableHighAccuracy: true, maximumAge: 4000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [activeInstantAcceptedRide?.id, partnerName, firebaseUser?.displayName, profile.vehicle_name, profile.vehicle_category_id, profile.operating_city, instantOptIn, updateOnlinePartnerLocationInFirestore]);

  // Auto-open official Google Maps directions once when an instant ride enters active on_the_way stage
  useEffect(() => {
    if (!activeInstantAcceptedRide || instantRideStage !== 'on_the_way') return;
    const rideId = activeInstantAcceptedRide.id;
    if (!rideId || autoNavLaunchedIdsRef.current.has(rideId)) return;
    autoNavLaunchedIdsRef.current.add(rideId);
    const navUrl = getGoogleMapsNavigationUrl(
      activeInstantAcceptedRide.pickup_lat,
      activeInstantAcceptedRide.pickup_lng,
      activeInstantAcceptedRide.pickup_address
    );
    try {
      const link = document.createElement('a');
      link.href = navUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // ignore if DOM blocked
    }
  }, [activeInstantAcceptedRide?.id, instantRideStage]);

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

  const visibleRequests = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Booking[] = [];
    for (const r of scopeFilteredSource) {
      if (!r?.id || seen.has(r.id) || locallySkippedIds.includes(r.id) || isRidePurged(r, nowMs)) continue;
      const rCat = normalizeFleetCategoryId(r.vehicle_category_id, r.vehicle_category_name);
      if (partnerCanonicalCategory && rCat && rCat === partnerCanonicalCategory) {
        seen.add(r.id);
        list.push(r);
      }
    }
    if (list.length === 0) {
      for (const r of scopeFilteredSource) {
        if (!r?.id || seen.has(r.id) || locallySkippedIds.includes(r.id) || isRidePurged(r, nowMs)) continue;
        seen.add(r.id);
        list.push(r);
      }
    }
    return list.sort((a, b) => {
      if (Boolean(a.is_priority_for_me) !== Boolean(b.is_priority_for_me)) {
        return a.is_priority_for_me ? -1 : 1;
      }
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
  }, [scopeFilteredSource, locallySkippedIds, nowMs, partnerCanonicalCategory]);

  const categoryCounts = React.useMemo(() => {
    const counts = { all: 0, instant: 0, pick_and_drop: 0, ride_sharing: 0, fuel_sharing: 0 };
    for (const r of visibleRequests) {
      counts.all += 1;
      if (r.booking_mode === 'go_now') counts.instant += 1;
      else if (r.service_type === 'pick_and_drop') counts.pick_and_drop += 1;
      else if (r.service_type === 'ride_sharing') counts.ride_sharing += 1;
      else if (r.service_type === 'fuel_sharing') counts.fuel_sharing += 1;
    }
    return counts;
  }, [visibleRequests]);

  const filteredRequests = React.useMemo(() => {
    if (feedScope === 'instant_only') return visibleRequests;
    if (categoryFilter === 'all') return visibleRequests;
    if (categoryFilter === 'instant') return visibleRequests.filter((r) => r.booking_mode === 'go_now');
    return visibleRequests.filter((r) => r.booking_mode === 'schedule' && r.service_type === categoryFilter);
  }, [visibleRequests, categoryFilter, feedScope]);

  const handleAccept = async (bookingId: string, overrideFarePkr?: number) => {
    stopRideBell();
    const targetRide = requests.find((r) => r.id === bookingId);
    const isMonthly = targetRide?.booking_mode === 'schedule';
    if (isMonthly && !approved) {
      toast.warning(
        lang === 'ur'
          ? 'ماہانہ رائیڈ کے لیے اپلائی کرنے کے لیے ڈاکومنٹس کی تصدیق درکار ہے۔'
          : 'Document verification is required to apply for monthly packages. Redirecting to documents...'
      );
      onGoToDocs();
      return;
    }
    const finalFare =
      Number.isFinite(Number(overrideFarePkr)) && Number(overrideFarePkr) > 0
        ? Number(overrideFarePkr)
        : targetRide?.proposed_fare_pkr;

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
      if (partnerTk?.startsWith('pr_fb_')) {
        const cloudStatus = await tryCloudAcceptOrApply();
        if (cloudStatus === 'confirmed') {
          if (targetRide && targetRide.booking_mode === 'go_now') {
            setActiveInstantAcceptedRide({
              ...targetRide,
              agreed_fare_pkr: finalFare || targetRide.agreed_fare_pkr,
              proposed_fare_pkr: finalFare || targetRide.proposed_fare_pkr,
            });
            setInstantRideStage('on_the_way');
          }
          toast.success(tr(lang, `Instant Booking ${bookingId} confirmed!`, `فوری بُکنگ ${bookingId} کنفرم ہو گئی!`));
          setDetailsRequest(null);
          onDismissIncomingNotice?.();
          await onRefresh();
          return;
        }
        if (cloudStatus === 'applied') {
          toast.success(
            tr(
              lang,
              `Application sent to Admin for ${bookingId}. Your phone & vehicle details are queued for Admin approval.`,
              `ماہانہ بُکنگ ${bookingId} کے لیے آپ کی درخواست ایڈمن کو بھیج دی گئی ہے۔ ایڈمن کی منظوری کا انتظار کریں۔`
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
              'Your cloud partner verification is still pending or syncing. Ask Admin to approve/sync your docs in Pro Partners & Docs.',
              'آپ کی کلاؤڈ ڈرائیور تصدیق ابھی ایڈمن کے پاس پینڈنگ یا سنک ہو رہی ہے۔ ایڈمن سے پرو پارٹنرز اینڈ ڈاکس میں منظور کروائیں۔'
            )
          );
          return;
        }
      }

      const res = await apiRequest<{
        confirmed?: boolean;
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
      } else if (res.applied || res.awaitingAdminApproval) {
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
      }
      setDetailsRequest(null);
      onDismissIncomingNotice?.();
      if (res.confirmed) {
        if (targetRide && targetRide.booking_mode === 'go_now') {
          setActiveInstantAcceptedRide({
            ...targetRide,
            agreed_fare_pkr: finalFare || targetRide.agreed_fare_pkr,
            proposed_fare_pkr: finalFare || targetRide.proposed_fare_pkr,
          });
          setInstantRideStage('on_the_way');
        }
        toast.success(
          tr(
            lang,
            `Instant Booking ${bookingId} confirmed! 10% commission Rs. ${(Number(finalFare || 420) * 0.1).toLocaleString()} deducted from wallet. Open Map for navigation.`,
            `فوری رائیڈ ${bookingId} کنفرم ہو گئی! والیٹ سے 10% کمیشن کٹ گیا۔ نیویگیشن کے لیے میپ کھولیں۔`
          )
        );
      } else if (res.applied || res.awaitingAdminApproval) {
        toast.success(
          tr(
            lang,
            `Application sent to Admin for ${bookingId}. Your phone & vehicle details are queued for Admin approval.`,
            `ماہانہ بُکنگ ${bookingId} کے لیے آپ کی درخواست اور نمبر ایڈمن کو بھیج دیا گیا ہے۔ ایڈمن کی منظوری کا انتظار کریں۔`
          )
        );
      }
      await onRefresh();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err) || (err?.status === 409 && targetRide)) {
        const cloudStatus = await tryCloudAcceptOrApply();
        if (cloudStatus === 'confirmed') {
          if (targetRide && targetRide.booking_mode === 'go_now') {
            setActiveInstantAcceptedRide({
              ...targetRide,
              agreed_fare_pkr: finalFare || targetRide.agreed_fare_pkr,
              proposed_fare_pkr: finalFare || targetRide.proposed_fare_pkr,
            });
            setInstantRideStage('on_the_way');
          }
          toast.success(tr(lang, `Instant Booking ${bookingId} confirmed!`, `فوری رائیڈ ${bookingId} کنفرم ہو گئی!`));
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
              'Your cloud partner verification is still pending or syncing. Ask Admin to approve/sync your docs in Pro Partners & Docs.',
              'آپ کی کلاؤڈ ڈرائیور تصدیق ابھی ایڈمن کے پاس پینڈنگ یا سنک ہو رہی ہے۔ ایڈمن سے پرو پارٹنرز اینڈ ڈاکس میں منظور کروائیں۔'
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
    setBusyId(bookingId);
    try {
      await apiRequest(`/api/partner/requests/${bookingId}/offer`, {
        method: 'POST',
        role: 'partner',
        body: { amountPkr: amt, cloudApproved: approved },
      });
      if (isMonthlyTarget) {
        await applyToMonthlyRideInFirestore(bookingId, {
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
              `Offer of Rs. ${amt.toLocaleString()} sent to passenger! Waiting for passenger acceptance.`,
              `Rs. ${amt.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کی منظوری کا انتظار ہے۔`
            )
      );
      if (detailsRequest?.id === bookingId) setDetailsRequest(null);
      if (negotiationRide?.id === bookingId) setNegotiationRide(null);
      if (incomingRideNotice?.id === bookingId) onDismissIncomingNotice?.();
      await onRefresh();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err) && isMonthlyTarget) {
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
      if (isNotFoundOrOfflineError(err)) {
        toast.info(
          tr(
            lang,
            'Sending fare offers requires a live dispatch server connection.',
            'کرایہ آفر بھیجنے کے لیے لائیو سرور سے رابطہ ضروری ہے۔'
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
      await apiRequest(`/api/partner/requests/${bookingId}/skip`, {
        method: 'POST',
        role: 'partner',
      });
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
    all: tr(lang, 'All Requests', 'تمام درخواستیں'),
    instant: tr(lang, 'Instant', 'انسٹنٹ'),
    pick_and_drop: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'),
    ride_sharing: tr(lang, 'Ride Share', 'رائیڈ شیئر'),
    fuel_sharing: tr(lang, 'Fuel Share', 'فیول شیئر'),
  };

  return (
    <div className="relative flex flex-col w-full min-w-0 overflow-x-clip space-y-6 pt-0 pb-8 px-2 sm:px-4">
      {/* 1. Clean Top Navigation Bar: Monogram + Slide Switch (Right=Login / Left=Logout) + 3-Dots All-in-One Menu */}
      {!hideDutyTopBar && (
      <div className="sticky top-0 z-30 -mx-3 px-3 sm:mx-0 sm:px-0 py-2.5 backdrop-blur-md border-b transition-colors bg-white/95 border-[#D4A017]/35">
        <div className="flex items-center gap-2.5 w-full">
          <LuxuryMonogram size="md" dark={false} className="shrink-0" />

          <DutySlideSwitch
            isOnline={Boolean(profile.is_online)}
            lang={lang}
            onSetOnline={(desired) => {
              void onToggleOnline?.(desired);
            }}
          />

          {/* 3-Dots All-In-One Quick Menu */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={tr(lang, 'More options & filters', 'مزید آپشنز')}
              className="relative w-11 h-11 rounded-full border flex items-center justify-center transition-colors shadow-sm border-[#D4A017]/40 bg-white text-[#0D0D10] hover:border-[#D4A017] hover:text-[#B8860B]"
            >
              <MoreVertical className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
                  onClick={() => setMenuOpen(false)}
                />
                <div
                  className={`absolute ${lang === 'ur' ? 'left-0' : 'right-0'} mt-2 w-72 max-h-[80dvh] overflow-y-auto rounded-2xl border shadow-2xl z-50 p-2.5 space-y-2 ${isDark ? 'bg-[#141419] border-[#D4A017]/45 text-white' : 'bg-white border-[#D4A017]/45 text-[#0D0D10]'}`}
                >
                  {/* Fleet & Wallet Summary Inside Menu */}
                  <div className={`rounded-xl border p-2.5 space-y-2 ${isDark ? 'bg-[#1b1b22] border-[#D4A017]/35' : 'bg-[#FFF9E6] border-[#D4A017]/35'}`}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-bold truncate">
                        <Car className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                        <span className="truncate">{profile.vehicle_name || tr(lang, 'Verified Fleet', 'فلیٹ گاڑی')}</span>
                      </span>
                      <span className="text-[10px] font-semibold shrink-0 text-zinc-500">
                        {profile.operating_city || 'Islamabad'}
                      </span>
                    </div>
                    {onGoToWallet && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#D4A017]/20">
                        <span className="text-[11px] font-mono font-bold">
                          {tr(lang, 'Wallet:', 'والیٹ:')} Rs. {Number(walletBalancePkr).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onGoToWallet();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#D4A017] text-[#0D0D10] text-[10px] font-extrabold uppercase shadow-xs"
                        >
                          {tr(lang, 'Top Up', 'ریچارج')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Ride Category Filters (Shown only when scope includes shared rides) */}
                  {feedScope !== 'instant_only' && (
                    <div className="space-y-1.5 px-1">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">
                        {tr(lang, 'Filter Ride Requests', 'رائیڈ فلٹر منتخب کریں')}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { key: 'all' as CategoryFilterKey, en: 'All', ur: 'تمام', count: categoryCounts.all },
                          ...(feedScope === 'all'
                            ? [{ key: 'instant' as CategoryFilterKey, en: 'Instant', ur: 'انسٹنٹ', count: categoryCounts.instant }]
                            : []),
                          { key: 'pick_and_drop' as CategoryFilterKey, en: 'Pick & Drop', ur: 'پک اینڈ ڈراپ', count: categoryCounts.pick_and_drop },
                          { key: 'ride_sharing' as CategoryFilterKey, en: 'Ride Share', ur: 'رائیڈ شیئر', count: categoryCounts.ride_sharing },
                          { key: 'fuel_sharing' as CategoryFilterKey, en: 'Fuel Share', ur: 'فیول شیئر', count: categoryCounts.fuel_sharing },
                        ].map((cat) => {
                          const active = categoryFilter === cat.key;
                          return (
                            <button
                              key={cat.key}
                              type="button"
                              onClick={() => {
                                setCategoryFilter(cat.key);
                                setMenuOpen(false);
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-between transition-colors ${
                                active
                                  ? 'bg-[#D4A017] border-[#F4C430] text-[#0D0D10]'
                                  : isDark
                                  ? 'bg-[#141419] border-white/15 text-zinc-200 hover:border-[#D4A017]'
                                  : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017]'
                              }`}
                            >
                              <span className="truncate">{tr(lang, cat.en, cat.ur)}</span>
                              <span className="font-mono text-[10px] font-black">{cat.count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="border-t my-1 border-[#D4A017]/20" />

                  {/* Heatmap & Surge */}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setHeatmapModalOpen(true);
                      if (hottestZone) {
                        setFocusTarget({ lat: hottestZone.lat, lng: hottestZone.lng, zoom: 13, ts: Date.now() });
                      }
                    }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Flame className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Demand Heatmap & Surge', 'ڈیمانڈ ہیٹ میپ اور سرج')}</span>
                    </span>
                    <span className="font-mono text-[11px] font-extrabold text-[#B8860B]">
                      {hottestZone ? `${hottestZone.surgeMultiplier.toFixed(1)}x` : '1.4x'}
                    </span>
                  </button>

                  {/* Docs & Vehicle */}
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onGoToDocs(); }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                  >
                    {approved ? <ShieldCheck className="w-4 h-4 text-emerald-500" /> : <Lock className="w-4 h-4 text-[#D4A017]" />}
                    <span>{approved ? tr(lang, 'Verified Docs', 'تصدیق شدہ دستاویزات') : tr(lang, 'Verification Docs', 'دستاویزات')}</span>
                  </button>

                  {onOpenVehicle && (
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onOpenVehicle(); }}
                      className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                    >
                      <Car className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'My Vehicle', 'میری گاڑی')}</span>
                    </button>
                  )}

                  {onOpenNotifications && (
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onOpenNotifications(); }}
                      className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Bell className="w-4 h-4 text-[#D4A017]" />
                        <span>{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                      </span>
                      {unreadNotifications > 0 && (
                        <span className="font-mono text-[10px] font-black text-rose-500">{unreadNotifications}</span>
                      )}
                    </button>
                  )}

                  <div className={`rounded-xl border p-2.5 space-y-2 ${isDark ? 'border-[#D4A017]/35 bg-[#1b1b22]' : 'border-[#D4A017]/30 bg-[#FFFDF7]'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`flex items-center gap-1.5 text-[11px] font-extrabold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        {bellSound === 'muted' ? <VolumeX className="w-3.5 h-3.5 text-zinc-400" /> : <Volume2 className="w-3.5 h-3.5 text-[#D4A017]" />}
                        <span>{tr(lang, '5s Ringtone Tone', '5 سیکنڈ رائیڈ رنگ ٹون')}</span>
                      </span>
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
                            toast.success(tr(lang, '5s Ringtone + Background Push Alert tested!', '5 سیکنڈ رنگ ٹون اور بیک گراؤنڈ پش الرٹ ٹیسٹ کر دیا گیا!'));
                          } else {
                            toast.info(tr(lang, 'Allow browser Notifications to get background alerts outside app.', 'ایپ سے باہر الرٹ کے لیے براؤزر نوٹیفکیشن آن کریں۔'));
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-[#D4A017] text-[#0D0D10] text-[10px] font-black hover:brightness-105"
                      >
                        {tr(lang, 'Test 5s Alert', '5s ٹیسٹ')}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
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
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold text-start truncate transition-colors ${
                              isSelected
                                ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                                : isDark
                                ? 'bg-[#0B0B0F] border-white/15 text-zinc-200 hover:border-[#D4A017]'
                                : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017]'
                            }`}
                          >
                            {tr(lang, opt.labelEn, opt.labelUr)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {onToggleInstantOptIn && (
                    <button
                      type="button"
                      onClick={() => void onToggleInstantOptIn(!instantOptIn)}
                      className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Zap className={`w-4 h-4 ${instantOptIn ? 'text-emerald-500' : 'text-zinc-400'}`} />
                        <span>{tr(lang, 'Instant Ride Alerts', 'انسٹنٹ بکنگ الرٹس')}</span>
                      </span>
                      <span className={`text-[11px] font-black ${instantOptIn ? 'text-emerald-600' : 'text-zinc-500'}`}>
                        {instantOptIn ? tr(lang, 'ON', 'آن') : tr(lang, 'OFF', 'بند')}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void onRefresh();
                    }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                  >
                    <RefreshCw className="w-4 h-4 text-[#D4A017]" />
                    <span>{tr(lang, 'Refresh Requests', 'درخواستیں تازہ کریں')}</span>
                  </button>

                  <div className={`rounded-xl border p-2.5 space-y-2 ${isDark ? 'border-[#D4A017]/35 bg-[#1b1b22]' : 'border-[#D4A017]/30 bg-[#FFFDF7]'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`flex items-center gap-1.5 text-[11px] font-extrabold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        <Palette className="w-3.5 h-3.5 text-[#D4A017]" />
                        <span>{tr(lang, 'App Theme', 'ایپ تھیم')}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          window.dispatchEvent(new CustomEvent('open-prorider-theme-modal'));
                        }}
                        className="text-[10px] font-black text-[#D4A017] hover:underline"
                      >
                        {tr(lang, 'All 5 Themes', 'تمام 5 تھیمز')}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'classic-ivory', labelEn: 'Light', labelUr: 'لائٹ', Icon: Sun },
                        { id: 'obsidian-gold', labelEn: 'Dark', labelUr: 'ڈارک', Icon: Moon },
                        { id: 'pearl-marble', labelEn: 'Gold', labelUr: 'گولڈ', Icon: Sparkles },
                      ].map((t) => {
                        const active =
                          t.id === 'obsidian-gold'
                            ? ['obsidian-gold', 'royal-navy', 'sovereign-noir'].includes(themeId)
                            : themeId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setThemeId(t.id as any)}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all ${
                              active
                                ? 'bg-[#D4A017] border-[#D4A017] text-[#0D0D10] shadow-xs'
                                : isDark
                                ? 'bg-[#0D0D10] border-white/15 text-zinc-200 hover:border-[#D4A017]'
                                : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017]'
                            }`}
                          >
                            <t.Icon className="w-3 h-3 shrink-0" />
                            <span>{tr(lang, t.labelEn, t.labelUr)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onChangeLang?.(lang === 'ur' ? 'en' : 'ur')}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-[#FFF9E6] text-[#0D0D10]'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Globe className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Language', 'زبان')}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {lang === 'ur' ? 'English (EN)' : 'اردو'}
                    </span>
                  </button>

                  <div className="border-t my-1 pt-1 border-[#D4A017]/20">
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onLogout?.(); }}
                      className="w-full text-start px-3 py-2 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-500/10 flex items-center gap-2.5"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{tr(lang, 'Sign Out Account', 'اکاؤنٹ سے لاگ آؤٹ')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Compact Instant Booking Toggle Pill on Driver Home */}
      {feedScope === 'instant_only' && onToggleInstantOptIn && (
        <div className="rounded-2xl border border-[#D4A017]/40 bg-white px-4 py-2.5 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${instantOptIn ? 'bg-emerald-500 text-white' : 'bg-zinc-100 text-zinc-500'}`}>
              <Zap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-black text-[#0D0D10] block truncate">
                {tr(lang, 'Instant Booking', 'انسٹنٹ بکنگ')}
              </span>
              <span className={`text-[10px] font-bold ${instantOptIn ? 'text-emerald-700' : 'text-zinc-500'}`}>
                {instantOptIn ? tr(lang, 'Enabled · Receiving rides', 'آن · رائیڈز فعال') : tr(lang, 'Disabled · Tap to enable', 'بند · آن کرنے کے لیے دبائیں')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onToggleInstantOptIn(!instantOptIn)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              instantOptIn ? 'bg-emerald-600' : 'bg-zinc-300'
            }`}
            role="switch"
            aria-checked={instantOptIn}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                instantOptIn ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      )}

      {/* Active Instant Ride Quick Re-open Banner (if driver minimized fullscreen map) */}
      {primaryActiveInstantTrip && !activeInstantAcceptedRide && (
        <div className="rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-emerald-50 to-white border-emerald-500/60 text-[#0D0D10] shadow-xs">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-400 flex items-center justify-center shrink-0">
              <Navigation className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">
                  {tr(lang, 'Active Instant Ride', 'فعال فوری رائیڈ')} · {trBookingStatus(lang, primaryActiveInstantTrip.status)}
                </span>
              </div>
              <p className="text-xs font-bold truncate mt-0.5">
                {primaryActiveInstantTrip.passenger_name || primaryActiveInstantTrip.id} · Rs.{' '}
                {Number(primaryActiveInstantTrip.agreed_fare_pkr || primaryActiveInstantTrip.proposed_fare_pkr).toLocaleString()}
              </p>
              <p className="text-[11px] truncate text-zinc-600">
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
          <div className="rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#FFF8E1] to-white border-[#D4A017]/55 text-[#0D0D10] shadow-xs">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-[#D4A017]/20 border border-[#D4A017]/50 flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5 text-[#B8860B]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#B8860B]">
                    {tr(lang, 'Active Monthly Schedule', 'فعال ماہانہ شیڈول')} ({activeMonthlyTrips.length})
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                    90% Driver · 10% App
                  </span>
                </div>
                <p className="text-xs font-bold truncate mt-0.5">
                  {primary.pickup_time || '09:00 AM'} → {primary.expected_dropoff_time || '06:00 PM'} · {primary.passenger_name || primary.id}
                </p>
                <p className="text-[11px] font-mono mt-0.5 text-zinc-600">
                  {tr(lang, 'Escrow Held:', 'محفوظ ایسکرو:')} Rs. {totalEscrowHeld.toLocaleString()} · {tr(lang, 'Wallet Paid:', 'والیٹ ادا شدہ:')} Rs. {totalReleased.toLocaleString()}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenScheduleTab}
              className="pr-no-recolor px-3.5 py-2 rounded-xl bg-[#D4A017] text-[#0D0D10] text-xs font-extrabold flex items-center gap-1.5 hover:bg-[#EAB308] shrink-0"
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
              <p className="text-[11px] truncate text-emerald-800">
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
        <div className="rounded-2xl border-2 p-4 space-y-2.5 bg-[#FFF8E1] border-[#D4A017] text-[#0D0D10] shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-[#D4A017] text-[#0D0D10] text-[10px] font-black uppercase tracking-wider">
                {tr(lang, 'Predictive Next Ride', 'اگلی متوقع چینڈ رائیڈ')}
              </span>
              <span className="font-mono text-xs font-bold text-[#9E730B]">{chainedRide.id}</span>
            </div>
            <span className="font-mono text-base font-black text-[#0D0D10] tabular-nums">
              Rs. {Number(chainedRide.agreed_fare_pkr || chainedRide.proposed_fare_pkr).toLocaleString()}
            </span>
          </div>
          <p className="text-xs font-semibold">
            {chainedRide.pickup_address} → {chainedRide.dropoff_address}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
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

      {/* Compact Driver Fatigue Check Button */}
      {feedScope !== 'shared_only' && profile.is_online === 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <button
            type="button"
            disabled={fatigueLoading}
            onClick={() => void handleRunFatigueCheck()}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-extrabold transition-colors disabled:opacity-60 ${
              fatigueReport?.fatigueStatus === 'critical'
                ? 'bg-red-50 border-red-400 text-red-800'
                : fatigueReport?.fatigueStatus === 'break_recommended'
                ? 'bg-amber-50 border-amber-400 text-amber-900'
                : 'bg-white border-[#D4A017]/50 text-[#0D0D10] hover:bg-[#FFF9E6]'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-[#B8860B] shrink-0" />
            <span>{fatigueLoading ? '...' : tr(lang, 'Fatigue Check', 'تھکن چیک کریں')}</span>
          </button>
          {fatigueReport && (
            <span className="text-[10px] font-mono font-bold text-emerald-700">
              {fatigueReport.fatigueScore}%
            </span>
          )}
        </div>
      )}

      {/* Quick Access Card: Register Daily Route & Pink/Blue Seats (Inside Rides, NOT on Home) */}
      {feedScope !== 'instant_only' && onOpenRoutesTab && (
        <div className="pr-no-recolor rounded-2xl border border-[#D4A017]/55 bg-[#0D0D10] text-white p-3.5 flex items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0">
              <Route className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[#F4C430] truncate">
                {tr(lang, 'My Daily Route & Live Seats', 'میرا روزانہ روٹ اور خالی سیٹیں')}
              </p>
              <p className="text-[11px] text-zinc-300 truncate">
                {tr(
                  lang,
                  'Set stops, times & Pink/Blue seats for direct bookings',
                  'اسٹاپس، ٹائم اور پنک/بلو سیٹیں سیٹ کریں'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenRoutesTab}
            className="px-3 py-1.5 rounded-xl bg-[#F4C430] text-[#0D0D10] text-xs font-black shrink-0 hover:brightness-105"
          >
            {tr(lang, 'Manage Route', 'روٹ کھولیں')}
          </button>
        </div>
      )}

      {/* Shared Rides Sub-Filters (Pick & Drop, Ride Share, Fuel Share) */}
      {feedScope === 'shared_only' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { key: 'all' as CategoryFilterKey, en: 'All', ur: 'تمام', count: categoryCounts.all },
            { key: 'pick_and_drop' as CategoryFilterKey, en: 'Pick & Drop', ur: 'پک اینڈ ڈراپ', count: categoryCounts.pick_and_drop },
            { key: 'ride_sharing' as CategoryFilterKey, en: 'Ride Share', ur: 'رائیڈ شیئر', count: categoryCounts.ride_sharing },
            { key: 'fuel_sharing' as CategoryFilterKey, en: 'Fuel Share', ur: 'فیول شیئر', count: categoryCounts.fuel_sharing },
          ].map((cat) => {
            const active = categoryFilter === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`px-2 py-2.5 rounded-xl border-2 text-[11px] font-black flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'pr-no-recolor bg-[#0D0D10] border-[#D4A017] text-[#F4C430] shadow-xs'
                    : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017]'
                }`}
              >
                <span className="truncate max-w-full">{tr(lang, cat.en, cat.ur)}</span>
                <span className={`font-mono text-[10px] ${active ? 'text-white' : 'text-[#8C6504]'}`}>
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 2. Clean Section Heading + Active Fleet Category */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-black tracking-tight uppercase text-[#0D0D10]">
            {feedScope === 'instant_only'
              ? tr(lang, 'Instant Ride Requests', 'فوری (انسٹنٹ) رائیڈ درخواستیں')
              : feedScope === 'shared_only'
              ? tr(lang, 'Pick & Drop · Ride & Fuel Sharing', 'پک اینڈ ڈراپ، رائیڈ اور فیول شیئرنگ')
              : tr(lang, 'New Ride Requests', 'نئی رائیڈ درخواستیں')}
          </h2>
          <span className="font-mono text-xs font-extrabold text-[#B8860B] tabular-nums">
            ({filteredRequests.length})
          </span>
          {partnerCanonicalCategory ? (
            <span className="px-2 py-0.5 rounded-md border text-[10px] font-extrabold tracking-wide bg-[#FFF8E1] border-[#D4A017]/50 text-[#8F6500]">
              {partnerCategoryLabel}
            </span>
          ) : (
            onOpenVehicle && (
              <button
                type="button"
                onClick={onOpenVehicle}
                className="px-2 py-0.5 rounded-md border border-amber-500/50 bg-amber-50 text-amber-800 text-[10px] font-extrabold hover:bg-amber-100"
              >
                {tr(lang, 'Select Vehicle Category', 'گاڑی کی کیٹگری منتخب کریں')}
              </button>
            )
          )}
        </div>

        {feedScope !== 'instant_only' && categoryFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className="text-xs font-bold flex items-center gap-1 transition-colors text-[#9E730B] hover:text-[#0D0D10]"
          >
            <span>{filterLabels[categoryFilter]}</span>
            <span>·</span>
            <span className="underline">{tr(lang, 'Show All', 'تمام')}</span>
          </button>
        )}
      </div>

      {/* 3. Elevated / Popped-Out Pure White Ride Request Cards */}
      <div className="space-y-5 w-full px-0.5 sm:px-1 py-2">
        <AnimatePresence mode="wait" initial={false}>
          {filteredRequests.length === 0 ? (
            <motion.div
              key="partner-empty-requests"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={BOOKING_CARD_SPRING}
              style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
              className={`rounded-3xl border overflow-hidden p-7 text-center space-y-4 pr-raised-card ${
                isDark ? 'bg-[#141419] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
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
                <div className="relative z-10 w-14 h-14 rounded-full bg-white border-2 border-[#0D0D10] flex items-center justify-center text-[#0D0D10] shadow-md">
                  <Car className="w-6 h-6" />
                </div>
              </div>

              <div className="space-y-1">
                <h3 className={`font-display text-base font-black ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {feedScope === 'instant_only'
                    ? tr(lang, 'Scanning for Instant Rides', 'فوری (انسٹنٹ) رائیڈز تلاش کی جا رہی ہیں')
                    : categoryFilter === 'all'
                    ? tr(lang, 'No Pick & Drop or Sharing Requests Yet', 'ابھی پک اینڈ ڈراپ یا شیئرنگ کی کوئی درخواست نہیں')
                    : tr(lang, 'No Requests in This Category', 'اس کیٹگری میں فی الحال کوئی رائیڈ نہیں')}
                </h3>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {feedScope === 'instant_only'
                    ? tr(
                        lang,
                        'New Instant Booking rides will appear here immediately when passengers request nearby.',
                        'جیسے ہی کوئی مسافر فوری (انسٹنٹ) رائیڈ بُک کرے گا، وہ یہاں سب سے اوپر ظاہر ہوگی۔'
                      )
                    : tr(
                        lang,
                        'New Pick & Drop, Ride Sharing, and Fuel Sharing requests appear here automatically.',
                        'پک اینڈ ڈراپ، رائیڈ شیئرنگ اور فیول شیئرنگ کی نئی درخواستیں یہاں خودکار آ جائیں گی۔'
                      )}
                </p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="partner-requests-feed"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="space-y-6"
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredRequests.map((ride) => {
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
                  const myPendingOffer = Array.isArray((ride as any).my_offers)
                    ? (ride as any).my_offers.find((o: any) => o.status === 'pending')
                    : null;
                  const windowInfo = isInstant
                    ? getInstantWindowInfo(ride, lang, nowMs)
                    : getScheduledWindowInfo(ride, lang, nowMs);

                  const simpleTimeDisplay = isInstant
                    ? tr(lang, 'Immediate', 'فوری')
                    : formatSimpleTimeRange(
                        ride.pickup_time || '09:00 AM',
                        ride.expected_dropoff_time || (ride.return_journey ? '06:00 PM' : undefined),
                        lang,
                        tr(lang, '9 to 6 PM', '9 تا 6 شام')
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

                  return (
                    <motion.div
                      key={ride.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setDetailsRequest(ride)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setDetailsRequest(ride);
                        }
                      }}
                      variants={bookingCardVariants}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      transition={BOOKING_CARD_SPRING}
                      style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                      className={`pr-raised-card relative rounded-3xl border p-5 space-y-4 cursor-pointer select-none ${
                        isDark
                          ? 'bg-[#141419] border-white/15 text-white'
                          : 'bg-white border-zinc-200 text-[#0D0D10]'
                      }`}
                    >
                      {/* Top Label + Gender Indicator + Heading */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className={`inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border ${
                            isDark
                              ? 'bg-white/10 border-white/15 text-white'
                              : 'bg-white border-zinc-300 text-[#0D0D10]'
                          }`}>
                            {tr(lang, 'NEW RIDE REQUEST', 'نئی رائیڈ کی درخواست')} · {categoryTitle}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              style={{
                                backgroundColor: isFemale
                                  ? 'var(--pr-female-accent, #EC4899)'
                                  : 'var(--pr-male-accent, #2563EB)',
                                color: '#FFFFFF',
                              }}
                              className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wide shadow-xs"
                            >
                              {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                            </span>
                            <span className={`text-xs font-bold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {ride.seats_requested || 1} {tr(lang, (ride.seats_requested || 1) > 1 ? 'Seats' : 'Seat', 'سیٹ')}
                            </span>
                          </div>
                        </div>

                        <h3 className={`font-display text-2xl font-black tracking-tight leading-tight ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          {alreadyApplied || myPendingOffer
                            ? tr(lang, 'Offer Sent · Open Detail', 'آفر بھیجی جا چکی')
                            : tr(lang, 'New Ride Request', 'نئی رائیڈ کی درخواست')}
                        </h3>
                      </div>

                      {/* Clean Route Summary + Distance */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <MapPin className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <p dir="auto" className={`text-[15px] sm:text-base font-bold leading-snug line-clamp-2 ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>
                            {pickupShort} {tr(lang, 'to', 'تا')} {dropoffShort}
                          </p>
                        </div>
                        <span className={`inline-flex items-center gap-1 text-xs font-black tabular-nums shrink-0 mt-0.5 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          <Route className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          {ride.distance_km} {tr(lang, 'km', 'کلومیٹر')}
                        </span>
                      </div>

                      {/* Prominent Split Bar: Simple Time (Left) + Shortcut Days (Right) */}
                      <div
                        style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                        className={`pr-raised-box rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                          isDark ? 'bg-[#1B1B22] border-white/15' : 'bg-white border-zinc-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Clock className={`w-4 h-4 shrink-0 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`} />
                          <span className={`text-sm sm:text-[15px] font-black tracking-tight truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                            {simpleTimeDisplay}
                          </span>
                        </div>
                        <span
                          style={
                            isDark
                              ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                              : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                          }
                          className="pr-no-recolor inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black tracking-wide shrink-0 shadow-xs"
                        >
                          <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                          <span>{shortcutDaysDisplay}</span>
                        </span>
                      </div>

                      {/* Status Banner when driver already responded */}
                      {(alreadyApplied || wasRejected || myPendingOffer) && (
                        <div
                          className={`rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-2 border ${
                            wasRejected
                              ? isDark
                                ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                : 'bg-zinc-100 border-zinc-300 text-zinc-600'
                              : isDark
                              ? 'bg-zinc-800 border-white/20 text-white'
                              : 'bg-zinc-100 border-zinc-300 text-[#0D0D10]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            {wasRejected
                              ? tr(lang, 'Not Selected for this ride', 'اس رائیڈ کے لیے منتخب نہیں ہوئے')
                              : myPendingOffer
                              ? tr(
                                  lang,
                                  `Counter Offer Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()} sent`,
                                  `Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()} کی آفر بھیجی جا چکی`
                                )
                              : tr(
                                  lang,
                                  `Accepted${myApp?.proposed_fare_pkr ? ` (Rs. ${Number(myApp.proposed_fare_pkr).toLocaleString()})` : ''} · Waiting Admin`,
                                  'قبول کر لیا گیا · ایڈمن کی منظوری کا انتظار'
                                )}
                          </span>
                        </div>
                      )}

                      {/* Bottom Row: Bold Fare + Crisp Black "Open" Button */}
                      <div className={`pt-3.5 border-t flex items-center justify-between gap-3 ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                        <div className="min-w-0">
                          <div className={`font-display text-3xl sm:text-4xl font-black tracking-tight tabular-nums leading-none ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                            Rs. {Number(ride.proposed_fare_pkr).toLocaleString()}
                          </div>
                          {windowInfo.active && (
                            <div className={`text-[11px] font-mono font-semibold mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {windowInfo.label}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailsRequest(ride);
                          }}
                          style={
                            isDark
                              ? {
                                  backgroundColor: '#FFFFFF',
                                  color: '#0D0D10',
                                }
                              : {
                                  backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                                  color: 'var(--pr-btn-primary-text, #FFFFFF)',
                                }
                          }
                          className={`pr-no-recolor min-h-[46px] px-7 py-2.5 rounded-xl text-sm sm:text-base font-extrabold shadow-md active:scale-[0.98] transition-all shrink-0 ${
                            isDark ? 'border border-white/90 hover:bg-zinc-100' : ''
                          }`}
                        >
                          {tr(lang, 'Open', 'کھولیں')}
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Clean Expanded Ride Detail Modal (Pure White Raised Boxes + Separate Timings Box + Male Blue / Female Pink Accept) */}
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
        const rawDraft = Number(offerDrafts[detailsRequest.id]);
        const currentFare =
          Number.isFinite(rawDraft) && rawDraft > 0
            ? Math.min(maxOffer, Math.max(minOffer, Math.round(rawDraft)))
            : baseFare;
        const pctDiff = Math.round(((currentFare - baseFare) / baseFare) * 100);
        const isCounterModified = currentFare !== baseFare;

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
            ? tr(lang, 'Immediate Pickup', 'فوری پِک اپ')
            : detailsRequest.pickup_time || tr(lang, '09:00 AM', '9 صبح');
        const detailDropoffTime =
          detailsRequest.booking_mode === 'go_now'
            ? `~${detailsRequest.duration_min || 15} ${tr(lang, 'min', 'منٹ')}`
            : detailsRequest.expected_dropoff_time ||
              (detailsRequest.return_journey
                ? tr(lang, '06:00 PM', '6 شام')
                : tr(lang, 'Drop Time', 'ڈراپ وقت'));
        const pickupMapUrl = getGoogleMapsPointUrl(
          detailsRequest.pickup_lat,
          detailsRequest.pickup_lng,
          detailsRequest.pickup_address
        );
        const dropoffMapUrl = getGoogleMapsPointUrl(
          detailsRequest.dropoff_lat,
          detailsRequest.dropoff_lng,
          detailsRequest.dropoff_address
        );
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
        const timingsSummaryLine = isMonthlyDetail
          ? formatSimpleTimeRange(
              detailsRequest.pickup_time || '09:00 AM',
              detailsRequest.expected_dropoff_time || (detailsRequest.return_journey ? '06:00 PM' : undefined),
              lang,
              detailPickupTime
            )
          : tr(lang, 'Immediate', 'فوری');

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6">
            <div
              style={!isDark ? { backgroundColor: 'var(--pr-bg, #FFFFFF)' } : undefined}
              className={`w-full max-w-3xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[96dvh] flex flex-col ${
                isDark ? 'bg-[#0E0E13] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
              }`}
            >
              {/* Clean Top Header */}
              <div
                style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 border-b ${
                  isDark ? 'bg-[#14141A] border-white/10 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setDetailsRequest(null)}
                    style={
                      !isDark
                        ? {
                            backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                            color: 'var(--pr-btn-secondary-text, #0D0D10)',
                          }
                        : undefined
                    }
                    className={`pr-no-recolor min-w-[42px] min-h-[42px] rounded-xl border flex items-center justify-center shadow-xs transition-colors shrink-0 ${
                      isDark ? 'bg-[#1C1C24] border-white/15 text-white hover:bg-white/10' : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
                    }`}
                    aria-label={tr(lang, 'Back', 'واپس')}
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <h3 className="font-display text-xl sm:text-2xl font-black tracking-tight truncate">
                    {tr(lang, 'Ride Detail', 'رائیڈ کی تفصیل')}
                  </h3>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    style={{
                      backgroundColor: isFemaleDetail
                        ? 'var(--pr-female-accent, #EC4899)'
                        : 'var(--pr-male-accent, #2563EB)',
                      color: '#FFFFFF',
                    }}
                    className="pr-no-recolor px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wide"
                  >
                    {isFemaleDetail ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                  </span>
                  <span className={`text-xs sm:text-sm font-bold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {trService(lang, detailsRequest.service_type)}
                  </span>
                </div>
              </div>

              {/* Scrollable Clean Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-7 space-y-6">
                {/* Main Ride Details Raised Card */}
                <div
                  style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                  className={`pr-raised-card rounded-3xl border p-5 sm:p-6 space-y-5 ${
                    isDark ? 'bg-[#16161D] border-white/15' : 'bg-white border-zinc-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-display text-xl sm:text-2xl font-black">
                      {tr(lang, 'Ride Details', 'سفر کی تفصیل')}
                    </h4>
                    <span className={`text-xs sm:text-sm font-extrabold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {formatVehicleLabel(detailsRequest.vehicle_category_name, lang)} · {detailsRequest.seats_requested || 1} {tr(lang, 'Seat(s)', 'سیٹ')}
                    </span>
                  </div>

                  {/* 1. Raised Pickup Box */}
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-4 sm:p-5 flex items-start justify-between gap-4 ${
                      isDark ? 'bg-[#1D1D26] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <MapPin className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />
                      <div className="min-w-0 space-y-1">
                        <div className={`text-xs sm:text-sm font-black uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {tr(lang, 'Pickup', 'پِک اپ')}
                        </div>
                        <div dir="auto" className="text-lg sm:text-xl font-black leading-snug break-words">
                          {detailPickupArea}
                        </div>
                        {detailsRequest.pickup_address && detailsRequest.pickup_address !== detailPickupArea && (
                          <p dir="auto" className={`text-xs sm:text-sm leading-snug break-words ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {detailsRequest.pickup_address}
                          </p>
                        )}
                        <div className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold pt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>{detailPickupTime}</span>
                        </div>
                      </div>
                    </div>

                    <a
                      href={pickupMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={
                        !isDark
                          ? {
                              backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                              color: 'var(--pr-btn-secondary-text, #0D0D10)',
                            }
                          : undefined
                      }
                      className={`pr-no-recolor shrink-0 min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors ${
                        isDark
                          ? 'bg-[#262630] border-white/15 text-white hover:bg-white/10'
                          : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
                      }`}
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>{tr(lang, 'Map', 'میپ')}</span>
                    </a>
                  </div>

                  {/* Subtle dotted route connector */}
                  <div className={`ms-8 -my-3 h-6 border-s-2 border-dotted ${isDark ? 'border-zinc-600' : 'border-zinc-300'}`} />

                  {/* 2. Raised Drop-off Box */}
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-4 sm:p-5 flex items-start justify-between gap-4 ${
                      isDark ? 'bg-[#1D1D26] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <MapPin className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-1" />
                      <div className="min-w-0 space-y-1">
                        <div className={`text-xs sm:text-sm font-black uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {tr(lang, 'Drop-off', 'ڈراپ آف')}
                        </div>
                        <div dir="auto" className="text-lg sm:text-xl font-black leading-snug break-words">
                          {detailDropoffArea}
                        </div>
                        {detailsRequest.dropoff_address && detailsRequest.dropoff_address !== detailDropoffArea && (
                          <p dir="auto" className={`text-xs sm:text-sm leading-snug break-words ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {detailsRequest.dropoff_address}
                          </p>
                        )}
                        <div className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold pt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>{detailDropoffTime}</span>
                        </div>
                      </div>
                    </div>

                    <a
                      href={dropoffMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={
                        !isDark
                          ? {
                              backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                              color: 'var(--pr-btn-secondary-text, #0D0D10)',
                            }
                          : undefined
                      }
                      className={`pr-no-recolor shrink-0 min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors ${
                        isDark
                          ? 'bg-[#262630] border-white/15 text-white hover:bg-white/10'
                          : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
                      }`}
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>{tr(lang, 'Map', 'میپ')}</span>
                    </a>
                  </div>

                  {/* 3. Dedicated Raised Pure White Timings, Days & Route Box */}
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-3.5 space-y-3 ${
                      isDark ? 'bg-[#1D1D26] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <Clock className={`w-5 h-5 shrink-0 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`} />
                          <span className="text-base sm:text-lg font-black tracking-tight leading-none">
                            {timingsSummaryLine}
                          </span>
                        </div>

                        <span
                          style={
                            isDark
                              ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                              : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                          }
                          className="pr-no-recolor inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs sm:text-sm font-black tracking-wide shrink-0 shadow-xs"
                        >
                          <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                          <span>{scheduleDaysLine}</span>
                        </span>
                      </div>

                      <div className={`flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        <span>
                          {isMonthlyDetail
                            ? detailsRequest.return_journey
                              ? tr(lang, 'Two-Way', 'آنا جانا')
                              : tr(lang, 'One-Way', 'یک طرفہ')
                            : tr(lang, 'Instant Ride', 'فوری رائیڈ')}
                          {detailsRequest.pickup_date ? ` · ${detailsRequest.pickup_date}` : ''}
                        </span>
                        <span className={`inline-flex items-center gap-1 font-black tabular-nums ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          <Route className="w-3.5 h-3.5 shrink-0" />
                          <span>{detailsRequest.distance_km} {tr(lang, 'km', 'کلومیٹر')}</span>
                        </span>
                      </div>
                    </div>

                    <div className={`flex flex-wrap items-center gap-2 pt-2.5 border-t ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                      <a
                        href={fullRouteMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={
                          isDark
                            ? {
                                backgroundColor: '#FFFFFF',
                                color: '#0D0D10',
                              }
                            : {
                                backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                                color: 'var(--pr-btn-primary-text, #FFFFFF)',
                              }
                        }
                        className="pr-no-recolor flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                      >
                        <Route className="w-3.5 h-3.5 shrink-0" />
                        <span>{tr(lang, `Full Route on Google Maps (${detailsRequest.distance_km} km)`, `مکمل روٹ گوگل میپ (${detailsRequest.distance_km} کلومیٹر)`)}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setShowDetailMapPreview((prev) => !prev)}
                        style={
                          !isDark
                            ? {
                                backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                                color: 'var(--pr-btn-secondary-text, #0D0D10)',
                              }
                            : undefined
                        }
                        className={`pr-no-recolor min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors ${
                          isDark
                            ? 'bg-[#262630] border-white/15 text-white hover:bg-white/10'
                            : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>{showDetailMapPreview ? tr(lang, 'Hide Map', 'نقشہ چھپائیں') : tr(lang, 'Map Preview', 'نقشہ دیکھیں')}</span>
                      </button>
                    </div>
                  </div>

                  {showDetailMapPreview && (
                    <div className="pt-1">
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
                        heightClass="h-[190px] sm:h-[220px]"
                      />
                    </div>
                  )}

                  {detailsRequest.notes && (
                    <div className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border ${isDark ? 'bg-[#1F1F28] border-white/15 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-[#0D0D10]'}`}>
                      <span className="font-black">{tr(lang, 'Note:', 'ہدایت:')} </span>
                      {detailsRequest.notes}
                    </div>
                  )}
                </div>

                {/* Raised Pure White Offer Price Card */}
                <div
                  style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                  className={`pr-raised-card rounded-3xl border p-4 sm:p-5 space-y-3 ${
                    isDark ? 'bg-[#16161D] border-white/15' : 'bg-white border-zinc-200'
                  }`}
                >
                  <div>
                    <h4 className="font-display text-lg sm:text-xl font-black">
                      {tr(lang, 'Offer Price', 'کرایہ کی پیشکش')}
                    </h4>
                    <p className={`text-xs sm:text-sm mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Adjust the price you want to offer to the passenger', 'مسافر کو پیش کرنے کے لیے کرایہ کم یا زیادہ کریں')}
                    </p>
                  </div>

                  <div className={`rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 ${isDark ? 'bg-[#1F1F28] border-white/10' : 'bg-zinc-50 border-zinc-200'}`}>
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
                      className={`pr-no-recolor w-11 h-11 rounded-full border-2 flex items-center justify-center transition-colors disabled:opacity-35 shrink-0 ${
                        isDark
                          ? 'bg-[#141419] border-white/40 text-white hover:bg-white/10'
                          : 'bg-white border-[#0D0D10] text-[#0D0D10] hover:bg-zinc-100'
                      }`}
                    >
                      <Minus className="w-5 h-5" />
                    </button>

                    <div className="font-display text-4xl sm:text-5xl font-black tabular-nums text-center min-w-0 truncate">
                      Rs. {currentFare.toLocaleString()}
                    </div>

                    <button
                      type="button"
                      disabled={currentFare >= maxOffer || busyId === detailsRequest.id}
                      onClick={() =>
                        setOfferDrafts((d) => ({
                          ...d,
                          [detailsRequest.id]: String(Math.min(maxOffer, currentFare + stepSize)),
                        }))
                      }
                      aria-label={tr(lang, 'Increase fare offer up to +20%', 'کرایہ +20% تک بڑھائیں')}
                      className={`pr-no-recolor w-11 h-11 rounded-full border-2 flex items-center justify-center transition-colors disabled:opacity-35 shrink-0 ${
                        isDark
                          ? 'bg-[#141419] border-white/40 text-white hover:bg-white/10'
                          : 'bg-white border-[#0D0D10] text-[#0D0D10] hover:bg-zinc-100'
                      }`}
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="text-center space-y-1">
                    <div className={`text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {pctDiff === 0
                        ? tr(lang, 'Tap − or + to adjust', 'کم یا زیادہ کرنے کے لیے − یا + دبائیں')
                        : pctDiff > 0
                        ? tr(lang, `+${pctDiff}% Counter (+Rs. ${(currentFare - baseFare).toLocaleString()})`, `+${pctDiff}% اضافہ · مسافر و ایڈمن کو جائے گا`)
                        : tr(lang, `${pctDiff}% Offer`, `${pctDiff}% کم کرایہ آفر`)}
                    </div>
                    {isCounterModified && (
                      <button
                        type="button"
                        onClick={() =>
                          setOfferDrafts((d) => ({
                            ...d,
                            [detailsRequest.id]: String(baseFare),
                          }))
                        }
                        className="text-xs font-bold underline"
                      >
                        {tr(lang, `Reset to Rs. ${baseFare.toLocaleString()}`, `اصل کرایہ Rs. ${baseFare.toLocaleString()} پر لائیں`)}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Pinned Bottom Action Footer: Always Reachable on Mobile & Desktop */}
              <div
                style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                className={`px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t shrink-0 space-y-2 ${
                  isDark ? 'bg-[#14141A] border-white/10' : 'bg-white border-zinc-200'
                }`}
              >
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={busyId === detailsRequest.id}
                    onClick={() => {
                      if (isCounterModified) {
                        void handleCounter(detailsRequest.id, currentFare);
                      } else if (isMonthlyDetail) {
                        void handleAccept(detailsRequest.id);
                      } else {
                        void handleCounter(detailsRequest.id, currentFare);
                      }
                    }}
                    style={{
                      backgroundColor: isFemaleDetail
                        ? 'var(--pr-female-accent, #EC4899)'
                        : 'var(--pr-male-accent, #2563EB)',
                      color: '#FFFFFF',
                    }}
                    className="pr-no-recolor min-h-[50px] py-2.5 px-4 rounded-2xl text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                    <span className="truncate">
                      {isCounterModified
                        ? tr(lang, `Offer Rs. ${currentFare.toLocaleString()}`, `آفر Rs. ${currentFare.toLocaleString()}`)
                        : tr(lang, 'Accept Ride', 'قبول کریں')}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyId === detailsRequest.id}
                    onClick={() => handleCancelDecline(detailsRequest.id)}
                    style={
                      !isDark
                        ? {
                            backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                            color: 'var(--pr-btn-secondary-text, #0D0D10)',
                          }
                        : undefined
                    }
                    className={`pr-no-recolor min-h-[50px] py-2.5 px-4 rounded-2xl border-2 text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98] disabled:opacity-60 ${
                      isDark
                        ? 'bg-[#1D1D26] border-white/25 text-white hover:bg-white/10'
                        : 'bg-white border-[#0D0D10] text-[#0D0D10] hover:bg-zinc-100'
                    }`}
                  >
                    <XCircle className="w-5 h-5 shrink-0" />
                    <span>{tr(lang, 'Decline', 'رد کریں')}</span>
                  </button>
                </div>

                <p className={`text-center text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(
                    lang,
                    'By accepting, you confirm you are available for this ride.',
                    'قبول کرنے سے آپ تصدیق کرتے ہیں کہ آپ اس رائیڈ کے لیے دستیاب ہیں۔'
                  )}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Live Demand Heatmap Modal */}
      {heatmapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col bg-white border-[#D4A017]/50 text-[#0D0D10]">
            <div className="bg-gradient-to-r from-[#FFF9E6] via-[#FFFDF7] to-white text-[#0D0D10] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-[#D4A017]/40">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className={`w-5 h-5 ${peakHeatScore >= 65 ? 'text-red-500 animate-pulse' : 'text-[#D4A017]'}`} />
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold truncate">
                    {lang === 'ur' ? 'لائیو ڈیمانڈ ہیٹ میپ' : 'Live Demand Heatmap'}
                  </h3>
                  <p className="text-[11px] text-zinc-600 truncate">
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
                heightClass="h-[290px] sm:h-[340px]"
              />

              {sortedHotspots.length > 0 && (
                <div className="rounded-2xl border overflow-hidden divide-y border-[#E5DECD] divide-[#E5DECD]/60 bg-white">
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
                          <div className="text-xs font-bold truncate text-[#0D0D10]">{hs.areaName}</div>
                          <div className="text-[11px] text-zinc-500">
                            {hs?.city || 'Islamabad'} · {hs?.openRequests ?? 0} {tr(lang, 'open', 'اوپن')} · {hs?.activeBookings ?? 0}{' '}
                            {tr(lang, 'active', 'جاری')}
                          </div>
                          <div className="mt-1.5 h-1.5 w-full max-w-[180px] rounded-full overflow-hidden bg-zinc-100">
                            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(15, score)}%` }} />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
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
                          <span className="font-mono text-xs font-bold tabular-nums w-11 text-right text-[#0D0D10]">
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

      {/* PHONE-CALL STYLE INCOMING INSTANT BOOKING RING OVERLAY (Triggers when Online & Instant Opt-In ON) */}
      {negotiationRide && profile.is_online === 1 && instantOptIn && (() => {
        const driverPickupKm = driverGps
          ? haversineDistanceKm(driverGps.lat, driverGps.lng, negotiationRide.pickup_lat, negotiationRide.pickup_lng).toFixed(1)
          : '1.2';
        const baseFare = negotiationRide.proposed_fare_pkr || 500;
        const ringPct = Math.max(4, Math.round((ringSecondsLeft / Math.max(1, effectiveRingSec)) * 100));

        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-md max-h-[94dvh] rounded-[28px] border-2 shadow-[0_0_50px_rgba(212,160,23,0.28)] overflow-hidden flex flex-col bg-white border-[#D4A017] text-[#0D0D10]">
              {/* Top Phone-Call Header with Ringing Halo */}
              <div className="relative px-5 pt-4 pb-3.5 bg-gradient-to-b from-[#FFF9E6] via-[#FFFDF7] to-white border-b border-[#D4A017]/35 text-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    stopRideBell();
                    ringedRideIdsRef.current.add(negotiationRide.id);
                    setNegotiationRide(null);
                    onDismissIncomingNotice?.();
                  }}
                  aria-label="Minimize incoming call"
                  className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-white text-zinc-600 hover:text-[#0D0D10] border border-[#D4A017]/35"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Pulsing Incoming Call Rings */}
                <div className="relative w-14 h-14 mx-auto flex items-center justify-center mb-2">
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-400/50 animate-ping" />
                  <span className="absolute inset-1 rounded-full border border-[#D4A017]/60 animate-pulse" />
                  <div className="relative z-10 w-12 h-12 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center shadow-[0_0_24px_rgba(16,185,129,0.4)]">
                    <PhoneIncoming className="w-5 h-5 animate-bounce" />
                  </div>
                </div>

                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-700">
                  {tr(lang, 'Incoming Instant Ride Call', 'نئی فوری رائیڈ کال آ رہی ہے')}
                </p>
                <h3 className="mt-0.5 font-display text-lg font-black text-[#0D0D10]">
                  {negotiationRide.passenger_name || tr(lang, 'Passenger Request', 'مسافر درخواست')}
                </h3>
                <p className="text-xs text-[#B8860B] font-mono font-bold mt-0.5">
                  {driverPickupKm} km {tr(lang, 'to pickup', 'پِک اپ سے دوری')} · {negotiationRide.distance_km || 5} km {tr(lang, 'trip', 'سفر')}
                </p>

                {/* Configurable Call Alert Timer Bar */}
                <div className="mt-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                    <span className="text-zinc-600">
                      {tr(lang, `${effectiveRingSec}s Call Alert`, `${effectiveRingSec} سیکنڈ کال الرٹ`)}
                    </span>
                    <span className="text-emerald-700">
                      {`00:${String(ringSecondsLeft).padStart(2, '0')} ${tr(lang, 'left', 'باقی')}`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#E5DECD] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-[#F4C430] to-amber-500 transition-all duration-700"
                      style={{ width: `${ringPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Black Road Navigation Bar inside Incoming Call */}
              <div className="px-4 py-2 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-[11px] shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Navigation className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                  <span className="font-bold truncate">
                    {tr(lang, 'Road Navigation to Pickup', 'پِک اپ تک روڈ نیویگیشن')}
                  </span>
                </div>
                <span className={`font-mono font-extrabold shrink-0 ${incomingNavMetrics?.hasTraffic ? 'text-red-400' : 'text-emerald-400'}`}>
                  {incomingNavMetrics
                    ? `${incomingNavMetrics.distanceKm} km · ~${incomingNavMetrics.durationMin} min`
                    : `${driverPickupKm} km ${tr(lang, 'away', 'دور')}`}
                </span>
              </div>

              <div className="p-4 space-y-3 overflow-y-auto flex-1">
                {/* Live Compact Road Route Map Preview */}
                <div className="rounded-2xl overflow-hidden border border-[#D4A017]/50">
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
                    fitFocusMode="passenger_driver"
                    zones={zones}
                    demandData={demandData}
                    demandAudience="partner"
                    showDemandLayer={false}
                    hideMapControls
                    onNavMetrics={setIncomingNavMetrics}
                    heightClass="h-[280px] sm:h-[340px]"
                  />
                </div>

                {/* Route Summary */}
                <div className="p-3.5 rounded-2xl border bg-[#FAF7F2] border-[#E5DECD] space-y-2 text-xs text-[#0D0D10]">
                  <div className="flex items-start gap-2.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-bold text-emerald-600 text-[10px] uppercase block">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                      <span className="font-semibold text-xs sm:text-sm text-[#0D0D10] line-clamp-2">{negotiationRide.pickup_address}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-rose-500 mt-1 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-bold text-rose-600 text-[10px] uppercase block">{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
                      <span className="font-semibold text-xs sm:text-sm text-[#0D0D10] line-clamp-2">{negotiationRide.dropoff_address}</span>
                    </div>
                  </div>
                </div>

                {/* Fare Counter */}
                <div className="p-4 rounded-2xl border bg-[#FFF8E1] border-[#D4A017]/50 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#9E730B]">{tr(lang, 'Offer Fare', 'مقررہ کرایہ')}</span>
                    <span className="font-mono text-zinc-600">Base Rs. {baseFare.toLocaleString()}</span>
                  </div>
                  <div className="text-center font-display text-3xl font-black tabular-nums text-[#0D0D10]">
                    Rs. {negotiatedFare.toLocaleString()}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNegotiatedFare(Math.max(150, Math.round(baseFare * 0.8)))}
                      className="py-2 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 font-bold text-xs hover:bg-rose-100"
                    >
                      -20% (Rs. {Math.round(baseFare * 0.8).toLocaleString()})
                    </button>
                    <button
                      type="button"
                      onClick={() => setNegotiatedFare(Math.round(baseFare * 1.2))}
                      className="py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-700 font-bold text-xs hover:bg-emerald-100"
                    >
                      +20% (Rs. {Math.round(baseFare * 1.2).toLocaleString()})
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[-100, -50, +50, +100].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => setNegotiatedFare((f) => Math.max(150, f + delta))}
                        className="py-1.5 rounded-xl border bg-white border-[#D4A017]/40 text-[#0D0D10] hover:bg-amber-50 font-mono font-bold text-xs"
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Phone Call Style Action Footer: Decline Call vs Accept Ride */}
              <div className="p-4 bg-[#FAF7F2] border-t border-[#E5DECD] grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleCancelDecline(negotiationRide.id);
                    setNegotiationRide(null);
                  }}
                  className="pr-no-recolor py-3.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>{tr(lang, 'Decline', 'کال کاٹیں / مسترد')}</span>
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
                  className="pr-no-recolor py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:brightness-110 text-white font-extrabold text-xs shadow-[0_0_24px_rgba(16,185,129,0.45)] flex items-center justify-center gap-2 transition-transform active:scale-95 disabled:opacity-60"
                >
                  <PhoneIncoming className="w-4 h-4" />
                  <span>
                    {tr(
                      lang,
                      `Send Offer Rs. ${negotiatedFare.toLocaleString()}`,
                      `آفر بھیجیں Rs. ${negotiatedFare.toLocaleString()}`
                    )}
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
          <div className={`fixed inset-0 z-50 flex flex-col overflow-y-auto ${isDark ? 'bg-[#0B0B0F] text-white' : 'bg-[#FAF7F2] text-[#0D0D10]'}`}>
            {/* Top Status Header */}
            <div className={`px-4 py-3 border-b border-[#D4A017]/40 flex items-center justify-between gap-2 shrink-0 shadow-xs ${isDark ? 'bg-[#141419]' : 'bg-white'}`}>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold">
                  ✓
                </div>
                <div>
                  <h3 className={`font-display text-sm font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                    {tr(lang, 'Ride Accepted • Instant Booking', 'رائیڈ منظور ہو گئی • انسٹنٹ بکنگ')}
                  </h3>
                  <p className="text-[11px] text-[#B8860B] font-mono font-bold">
                    {activeInstantAcceptedRide.id} · {tr(lang, 'Live Navigation Active', 'لائیو نیویگیشن فعال')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const tripId = activeInstantAcceptedRide.id;
                  setMinimizedInstantTripIds((prev) => (prev.includes(tripId) ? prev : [...prev, tripId]));
                  setActiveInstantAcceptedRide(null);
                  void onRefresh();
                }}
                className="pr-no-recolor px-3 py-1.5 rounded-xl bg-[#FAF7F2] border border-[#D4A017]/50 text-[#0D0D10] text-xs font-extrabold hover:border-[#D4A017] shadow-2xs shrink-0"
              >
                {tr(lang, 'Minimize / Trips', 'بند کریں')}
              </button>
            </div>

            {/* Black Road Navigation Bar */}
            <div className="px-4 py-2 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Navigation className="w-4 h-4 text-[#F4C430] shrink-0" />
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
                      <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase">
                        {tr(lang, 'Traffic', 'رش')}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[#F4C430]">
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
              {/* Embedded Street Map - Edge-to-Edge & Tall */}
              <div className="relative w-full flex-1 min-h-[380px] sm:min-h-[460px] overflow-hidden sm:rounded-t-2xl border-b-2 border-[#D4A017]/50">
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
                  heightClass="h-full min-h-[380px] w-full"
                />
              </div>

              {/* UNIFIED PASSENGER DETAILS & ACTION DOCK */}
              <div className="bg-white border-t-2 border-x sm:border-b border-[#D4A017] rounded-t-2xl sm:rounded-b-2xl -mt-3 relative z-30 shadow-[0_-10px_28px_rgba(13,13,16,0.12)] overflow-hidden shrink-0">
                <div className="px-4 pt-3.5 pb-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={getPassengerAvatar(activeInstantAcceptedRide.passenger_id || activeInstantAcceptedRide.passenger_name)}
                        alt={activeInstantAcceptedRide.passenger_name}
                        className="w-11 h-11 rounded-full object-cover ring-2 ring-[#D4A017] shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="font-display text-base font-bold text-[#0D0D10] truncate">
                          {activeInstantAcceptedRide.passenger_name}
                        </h4>
                        <span className="inline-flex items-center gap-1 text-xs text-[#B8860B] font-semibold">
                          <Star className="w-3.5 h-3.5 fill-current" /> 4.85 · {trService(lang, activeInstantAcceptedRide.service_type)}
                        </span>
                        <div className="text-[10px] font-mono text-emerald-700 font-bold flex items-center gap-1 mt-0.5">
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
                      <div className="text-xl font-black text-[#0D0D10]">
                        Rs. {Number(activeInstantAcceptedRide.agreed_fare_pkr || activeInstantAcceptedRide.proposed_fare_pkr).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-zinc-600">
                        {tr(lang, '10% Commission Applied', '10% کمیشن لاگو')}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setInstantCommTarget({ booking: activeInstantAcceptedRide, tab: 'call' })}
                      className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] inline-flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Masked Call', 'محفوظ کال')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInstantCommTarget({ booking: activeInstantAcceptedRide, tab: 'chat' })}
                      className="py-2 px-2.5 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-extrabold text-[11px] inline-flex items-center justify-center gap-1.5"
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
                      className="py-2 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[11px] inline-flex items-center justify-center gap-1 disabled:opacity-60"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Safety SOS', 'سیفٹی SOS')}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5 text-xs pt-2 border-t border-[#E5DECD]">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-emerald-600 block">
                          {tr(lang, 'Pickup Location', 'پِک اپ مقام')}
                        </span>
                        <span className="font-bold text-[#0D0D10] block truncate">{activeInstantAcceptedRide.pickup_address}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Navigation className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-rose-600 block">
                          {tr(lang, 'Drop-off Location', 'ڈراپ آف مقام')}
                        </span>
                        <span className="font-bold text-[#0D0D10] block truncate">{activeInstantAcceptedRide.dropoff_address}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Lower Section: Trip Stage & Strict GPS Proximity Locks */}
                <div className="bg-[#FFF9E6] border-t border-[#D4A017]/35 px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-zinc-600">{tr(lang, 'Trip Status Stage:', 'سفر کا مرحلہ:')}</span>
                    <span className="text-[#B8860B] uppercase font-mono tracking-wider font-black">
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
                        className="pr-no-recolor pr-on-accent w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] border border-[#B8860B] shadow-md font-display text-sm font-black flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all"
                      >
                        <Navigation className="w-4 h-4 text-[#0D0D10]" />
                        <span>{tr(lang, 'Open Google Maps to Pickup Location', 'پِک اپ لوکیشن کے لیے گوگل میپ کھولیں')}</span>
                      </a>
                      <button
                        type="button"
                        disabled={busyId === activeInstantAcceptedRide.id}
                        onClick={async () => {
                          const rideId = activeInstantAcceptedRide.id;
                          setBusyId(rideId);
                          try {
                            await apiRequest(`/api/partner/trips/${rideId}/transition`, {
                              method: 'POST',
                              role: 'partner',
                              body: { nextStatus: 'arrived', ...(driverGps ? { lat: driverGps.lat, lng: driverGps.lng } : {}) },
                            });
                            setInstantRideStage('arrived');
                            await updateAvailableRideStatusInFirestore(rideId, 'arrived').catch(() => {});
                            void onRefresh();
                          } catch (err: any) {
                            if (isNotFoundOrOfflineError(err)) {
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
                        className="pr-no-recolor w-full py-3 rounded-2xl border border-[#D4A017] bg-[#FFF8E1] hover:bg-[#F5E7B8] text-[#0D0D10] font-black text-xs tracking-wide transition-all shadow-xs flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4 text-[#B8860B]" />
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
                          await apiRequest(`/api/partner/trips/${rideId}/transition`, {
                            method: 'POST',
                            role: 'partner',
                            body: {
                              nextStatus: 'started',
                              ...(driverGps ? { lat: driverGps.lat, lng: driverGps.lng } : {}),
                            },
                          });
                          setInstantRideStage('started');
                          await updateAvailableRideStatusInFirestore(rideId, 'started').catch(() => {});
                          void onRefresh();
                        } catch (err: any) {
                          if (isNotFoundOrOfflineError(err)) {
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
                        <div className="px-3 py-2 rounded-xl bg-white border border-[#D4A017]/60 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="text-[10px] font-black uppercase tracking-wider text-[#B8860B] block">
                              {tr(lang, 'Next Predictive Chained Ride Ready', 'اگلی چینڈ رائیڈ تیار ہے')}
                            </span>
                            <span className="text-[#0D0D10] font-semibold truncate block">
                              {chainedRide.pickup_address} → {chainedRide.dropoff_address}
                            </span>
                          </div>
                          <span className="font-mono font-black text-[#0D0D10] shrink-0">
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
                            className="pr-no-recolor pr-on-accent w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] border border-[#B8860B] shadow-md font-display text-sm font-black flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all"
                          >
                            <Navigation className="w-4 h-4 text-[#0D0D10]" />
                            <span>{tr(lang, 'Open Google Maps to Drop-off Location', 'منزل کے لیے گوگل میپ کھولیں')}</span>
                          </a>
                          <div className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold flex items-center justify-between border bg-amber-50 border-amber-300 text-amber-900">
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
                          <div className="px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold flex items-center justify-between gap-2 border bg-emerald-50 border-emerald-300 text-emerald-800">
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
                            className="pr-no-recolor pr-on-accent w-full py-4 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] hover:brightness-105 text-[#0D0D10] font-black text-sm tracking-wide transition-all shadow-lg active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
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
                        className="pr-no-recolor pr-on-accent w-full py-3.5 rounded-2xl bg-[#D4A017] text-[#0D0D10] font-extrabold text-xs hover:bg-[#EAB308]"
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
          <div className="w-full max-w-sm rounded-3xl bg-white border border-[#D4A017]/50 p-6 text-[#0D0D10] text-center space-y-4 shadow-2xl">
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
                      star <= instantRating ? 'fill-[#D4A017] text-[#D4A017]' : 'text-zinc-300'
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
              className="w-full py-3 rounded-xl bg-[#D4A017] text-[#0D0D10] font-extrabold text-xs hover:bg-[#EAB308]"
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
  trips: Booking[];
  chainedRide?: Booking | null;
  onDeclineChainedRide?: (bookingId: string) => Promise<void> | void;
  initialTab?: 'active' | 'schedule' | 'completed' | 'cancelled';
  gpsSharing: boolean;
  onToggleGpsSharing: () => void;
  onRefresh: () => Promise<void>;
}> = ({ lang = 'en', config = null, trips, chainedRide = null, onDeclineChainedRide, initialTab, gpsSharing, onToggleGpsSharing, onRefresh }) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const { updateAvailableRideStatusInFirestore, updateAvailableRidePaymentInFirestore, cancelAvailableRideInFirestore } = useFirebase();
  const hasScheduleTrips = trips.some(
    (tItem) =>
      tItem.booking_mode === 'schedule' &&
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
  );
  const [tab, setTab] = useState<'schedule' | 'active' | 'completed' | 'cancelled'>(() =>
    initialTab || (hasScheduleTrips ? 'schedule' : 'active')
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelModalTrip, setCancelModalTrip] = useState<Booking | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [expandedCalendarId, setExpandedCalendarId] = useState<string | null>(null);
  const [transitionEvent, setTransitionEvent] = useState<BookingTransitionEvent | null>(null);
  const [highlightedTripId, setHighlightedTripId] = useState<string | null>(null);
  const prevTripStatusMapRef = useRef<Map<string, string> | null>(null);
  const [driverGps, setDriverGps] = useState<{ lat: number; lng: number } | null>(null);

  const [secureCommTarget, setSecureCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
  } | null>(null);
  const [smartRouteByTrip, setSmartRouteByTrip] = useState<Record<string, {
    recommendedCorridor: string;
    estimatedTimeSavedMin: number;
    advisorySummary: string;
  }>>({});
  const [smartRouteBusyId, setSmartRouteBusyId] = useState<string | null>(null);
  const [safetyBusyId, setSafetyBusyId] = useState<string | null>(null);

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
      enableHighAccuracy: true,
      timeout: 8000,
    });
    const watchId = navigator.geolocation.watchPosition(updatePosition, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 4000,
      timeout: 12000,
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
        setSecureCommTarget({ booking: match, tab: 'call', incomingOffer: detail });
      }
    };
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    return () => window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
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
  }, [initialTab]);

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

  const tabLabels: Record<'schedule' | 'active' | 'completed' | 'cancelled', string> = {
    schedule: tr(lang, 'Schedule', 'ماہانہ شیڈول'),
    active: tr(lang, 'Active', 'جاری'),
    completed: tr(lang, 'Completed', 'مکمل'),
    cancelled: tr(lang, 'Cancelled', 'منسوخ'),
  };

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
      await apiRequest(`/api/partner/trips/${id}/record-cash-payment`, {
        method: 'POST',
        role: 'partner',
      });
      await updateAvailableRidePaymentInFirestore(id, 'PAID').catch(() => false);
      toast.success(tr(lang, 'Cash payment recorded cleanly.', 'نقد ادائیگی کامیابی سے درج ہو گئی۔'));
      await onRefresh();
    } catch (e: any) {
      if (isNotFoundOrOfflineError(e)) {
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
      const res = await apiRequest(`/api/partner/trips/${tripId}/cancel`, {
        method: 'POST',
        role: 'partner',
        body: { reasonCode, reasonText },
      });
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
      if (isNotFoundOrOfflineError(e)) {
        const cancelledCloud = await cancelAvailableRideInFirestore(tripId).catch(() => false);
        if (cancelledCloud) {
          setCancelModalTrip(null);
          toast.info(tr(lang, 'Trip cancelled cleanly in Cloud.', 'ٹرپ کلاؤڈ پر منسوخ ہو گیا۔'));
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
          <h2 className={`font-serif text-2xl sm:text-3xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
            {tr(lang, 'My Trips', 'میرے ٹرپس')}
          </h2>
          <button
            type="button"
            onClick={onToggleGpsSharing}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
              gpsSharing
                ? 'bg-emerald-700 text-white border-emerald-600'
                : isDark
                ? 'bg-[#181820] text-zinc-200 border-white/15 hover:border-[#D4A017]'
                : 'bg-white text-zinc-700 border-[#E5DECD] hover:border-[#D4A017]'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-[#D4A017]" />
            {gpsSharing
              ? tr(lang, 'Live GPS Sharing Active', 'لائیو جی پی ایس شیئرنگ فعال')
              : tr(lang, 'Share Live GPS', 'لائیو جی پی ایس شیئر کریں')}
          </button>
        </div>

        <div className={`w-full border-b ${isDark ? 'border-white/15' : 'border-[#E5DECD]'}`}>
          <div className="grid grid-cols-4 gap-1">
            {(['schedule', 'active', 'completed', 'cancelled'] as const).map((tb) => {
              const count = trips.filter((tItem) => {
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
              return (
                <button
                  key={tb}
                  type="button"
                  onClick={() => setTab(tb)}
                  className={`relative pb-3 pt-2 px-1 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'text-[#D4A017] font-bold'
                      : isDark
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-500 hover:text-[#0D0D10]'
                  }`}
                >
                  <span className="truncate">{tabLabels[tb]}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                      isSelected
                        ? 'bg-[#D4A017] text-[#0D0D10]'
                        : isDark
                        ? 'bg-[#1D1D26] text-zinc-300'
                        : 'bg-[#F4EFE4] text-zinc-600'
                    }`}
                  >
                    {count}
                  </span>
                  {isSelected && (
                    <motion.span
                      layoutId="partner-trips-tab-underline"
                      transition={BOOKING_CARD_SPRING}
                      className="absolute left-1 right-1 -bottom-[1px] h-[2.5px] rounded-full bg-[#D4A017]"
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
        <div className="rounded-2xl border-2 p-4 space-y-2 bg-[#FFF8E1] border-[#D4A017] text-[#0D0D10]">
          <div className="flex items-center justify-between gap-2">
            <span className="px-2 py-0.5 rounded-md bg-[#D4A017] text-[#0D0D10] text-[10px] font-black uppercase tracking-wider">
              {tr(lang, 'Predictive Next Ride Queued', 'اگلی متوقع چینڈ رائیڈ')}
            </span>
            <span className="font-mono text-base font-black text-[#0D0D10]">
              Rs. {Number(chainedRide.agreed_fare_pkr || chainedRide.proposed_fare_pkr).toLocaleString()}
            </span>
          </div>
          <p className="text-xs font-semibold">
            {chainedRide.pickup_address} → {chainedRide.dropoff_address}
          </p>
          <div className="flex items-center justify-between gap-2 text-[11px]">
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
        {filtered.length === 0 ? (
          <motion.div
            key={`partner-trips-empty-${tab}`}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`rounded-3xl border p-10 text-center text-sm ${
              isDark ? 'border-white/15 bg-[#14141A] text-zinc-400' : 'border-[#E5DECD] bg-white text-zinc-500'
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
              transition={{ duration: 0.16 }}
              className="space-y-4 px-1.5 sm:px-1 py-1"
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {filtered.map((trip) => {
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
                    <motion.div
                      layout
                      key={trip.id}
                      variants={bookingCardVariants}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      whileHover={{ y: -3 }}
                      whileTap={{ y: -1 }}
                      transition={BOOKING_CARD_SPRING}
                      className={`rounded-[22px] border p-5 space-y-4 transition-[box-shadow,border-color] duration-200 ease-out ${
                        isDark
                          ? 'bg-[#14141A] text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.5)]'
                          : 'bg-white text-[#0D0D10] shadow-[0_8px_24px_-6px_rgba(13,13,16,0.11),0_3px_10px_-3px_rgba(212,160,23,0.14)] hover:shadow-[0_16px_36px_-8px_rgba(13,13,16,0.17),0_8px_20px_-4px_rgba(212,160,23,0.22)] ring-1 ring-inset ring-amber-50/70'
                      } ${
                        isHighlighted
                          ? trip.status === 'completed'
                            ? 'border-[#D4A017] ring-2 ring-[#D4A017]/35'
                            : 'border-emerald-400 ring-2 ring-emerald-400/35'
                          : 'border-[#D4A017]/40 hover:border-[#D4A017]/75'
                      }`}
                    >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={`flex flex-wrap items-center gap-2 text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          <span className={`font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>{trip.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>{tr(lang, 'Passenger:', 'مسافر:')} {trip.passenger_name}</span>
                          {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-700 font-mono text-[10px] font-bold">
                                <ShieldCheck className="w-2.5 h-2.5" />
                                {formatMaskedPhone(trip.passenger_masked_number || trip.passenger_phone, trip.id)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setSecureCommTarget({ booking: trip, tab: 'call' })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700"
                              >
                                <Phone className="w-2.5 h-2.5" />
                                {tr(lang, 'Masked Call', 'محفوظ کال')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setSecureCommTarget({ booking: trip, tab: 'chat' })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D4A017] text-[#0D0D10] text-[10px] font-bold hover:bg-[#EAB308]"
                              >
                                <MessageSquare className="w-2.5 h-2.5" />
                                {tr(lang, 'Chat / Voice', 'چیٹ / وائس')}
                              </button>
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <AnimatedStatusBadge status={trip.status} lang={lang} />
                        </div>
                        <p dir="auto" className={`text-sm font-semibold mt-1 break-words ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          {trip.pickup_address} → {trip.dropoff_address}
                        </p>
                        <div className={`flex flex-wrap items-center gap-2 text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          <span>
                            {trip.pickup_date} · {trip.pickup_time}
                            {trip.expected_dropoff_time ? ` → ${trip.expected_dropoff_time}` : ''} · {trip.distance_km} km
                          </span>
                          {trip.booking_mode === 'schedule' && Array.isArray(trip.schedule_days) && trip.schedule_days.length > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-[#FFF8E1] text-[#9E730B] font-bold text-[10px]">
                              {trip.schedule_days.join(', ')}
                            </span>
                          )}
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
                            className="inline-flex items-center gap-1 font-bold text-emerald-500 hover:underline"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>{tr(lang, 'Route Map', 'روٹ میپ')}</span>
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
                              className="inline-flex items-center gap-1 font-bold text-[#D4A017] hover:underline"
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

                      <div className="text-right shrink-0">
                        <div className={`font-mono text-lg font-bold tabular-nums ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          Rs. {Number(trip.agreed_fare_pkr || trip.total_bill_pkr).toLocaleString()}
                        </div>
                        <div className={`text-[11px] font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {trip.booking_mode === 'schedule'
                            ? `${trip.commission_pct ?? 10}% ${tr(lang, 'App Fee', 'ایپ کمیشن')} · `
                            : `${tr(lang, 'Commission:', 'کمیشن:')} Rs. ${Number(trip.commission_pkr).toLocaleString()} · `}
                          {trPaymentStatus(lang, trip.payment_status)}
                        </div>
                      </div>
                    </div>

                    {gpsLockNote && (
                      <div className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold border ${
                        !transitionLockedByGps
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}>
                        {gpsLockNote}
                      </div>
                    )}

                    <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isDark ? 'border-white/10' : 'border-[#E5DECD]/60'}`}>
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
                            className="pr-no-recolor px-4 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed"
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
                            ? 'border-white/15 bg-[#1D1D26] text-white hover:bg-white/10'
                            : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 text-[#D4A017]" />
                        {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBookingPdf(trip, 'partner', trip.passenger_name)}
                        className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFF8E1] text-[#0D0D10] border border-[#D4A017] text-xs font-bold hover:bg-[#F5E7B8]"
                      >
                        <Download className="w-3.5 h-3.5 text-[#B8860B]" />
                        {tr(lang, 'Trip PDF Invoice', 'ٹرپ پی ڈی ایف بل')}
                      </button>
                      {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                        <>
                          <button
                            type="button"
                            disabled={smartRouteBusyId === trip.id}
                            onClick={() => void handleFetchSmartRoute(trip)}
                            className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors disabled:opacity-50 border-[#D4A017] bg-[#FFFBEB] text-[#0D0D10] hover:bg-amber-100"
                          >
                            <Route className="w-3.5 h-3.5 text-[#D4A017]" />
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
                              ? 'bg-[#D4A017] text-[#0D0D10] border-[#D4A017]'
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

                    {smartRouteByTrip[trip.id] && (
                      <div className={`rounded-xl border p-3 text-xs space-y-1 ${
                        isDark ? 'bg-[#1D1A12] border-[#D4A017]/50 text-amber-100' : 'bg-amber-50/70 border-[#D4A017]/50 text-[#0D0D10]'
                      }`}>
                        <div className="flex items-center justify-between font-bold text-[#D4A017]">
                          <span className="inline-flex items-center gap-1.5">
                            <Route className="w-3.5 h-3.5" />
                            {smartRouteByTrip[trip.id].recommendedCorridor}
                          </span>
                          <span className="font-mono text-[11px] text-emerald-500">
                            -{smartRouteByTrip[trip.id].estimatedTimeSavedMin} min
                          </span>
                        </div>
                        <p className="text-[11px] opacity-85">{smartRouteByTrip[trip.id].advisorySummary}</p>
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
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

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
          initialTab={secureCommTarget.tab}
          incomingOffer={secureCommTarget.incomingOffer || null}
          lang={lang}
          onClose={() => setSecureCommTarget(null)}
        />
      )}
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
