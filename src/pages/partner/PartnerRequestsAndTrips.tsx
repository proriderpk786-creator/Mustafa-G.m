import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CalendarDays,
  Car,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Flame,
  Globe,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Moon,
  MoreVertical,
  Navigation,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Power,
  Radio,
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
  getGoogleMapsNavigationUrl,
  getGoogleMapsRouteUrl,
  getInstantWindowInfo,
  getScheduledWindowInfo,
  isInstantBookingExpired,
  isRidePurged,
} from '../../utils/bookingExpiry';
import {
  getFleetCategoryShortLabel,
  isSameFleetCategory,
  normalizeFleetCategoryId,
} from '../../utils/fleetCategory';
import { downloadBookingPdf } from '../../utils/pdfGenerator';
import { playRideBell, RIDE_BELL_OPTIONS, type RideBellSoundId } from '../../utils/rideBell';
import type { Booking, DemandMapData, Language, PartnerProfile, RouteResult, ServiceZone } from '../../types';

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
  isDark: boolean;
  lang: Language;
  onSetOnline: (online: boolean) => void;
}> = ({ isOnline, isDark, lang, onSetOnline }) => {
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
          ? isDark
            ? 'bg-[#0C1914] border-emerald-500/45'
            : 'bg-[#ECFDF5] border-emerald-500/50'
          : isDark
          ? 'bg-[#14141B] border-[#D4A017]/45'
          : 'bg-[#F0ECE1] border-[#D4A017]/55'
      }`}
    >
      {/* Background Zone Labels: Left = Logout | Right = Login */}
      <div className="relative z-0 grid grid-cols-2 w-full h-full items-center text-[11px] font-extrabold tracking-tight">
        <div
          className={`flex items-center justify-center gap-1 transition-opacity ${
            isOnline
              ? isDark
                ? 'text-zinc-400 opacity-85'
                : 'text-zinc-600 opacity-85'
              : 'opacity-0'
          }`}
        >
          <span>←</span>
          <span>{lang === 'ur' ? 'لاگ آؤٹ' : 'Logout'}</span>
        </div>
        <div
          className={`flex items-center justify-center gap-1 transition-opacity ${
            !isOnline
              ? isDark
                ? 'text-[#F4C430] opacity-90'
                : 'text-[#8C6504] opacity-95'
              : 'opacity-0'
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
            ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 text-white border border-emerald-300/60 shadow-[0_3px_12px_rgba(16,185,129,0.45)]'
            : 'bg-gradient-to-r from-[#23232D] to-[#121217] text-[#F4C430] border border-[#D4A017]/65 shadow-[0_3px_12px_rgba(0,0,0,0.3)]'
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
  approved: boolean;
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
  onOpenVehicle?: () => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
  instantOptIn?: boolean;
  onToggleInstantOptIn?: (desired?: boolean) => Promise<void> | void;
  onToggleOnline?: (desiredOnline?: boolean) => Promise<void> | void;
  onChangeLang?: (l: Language) => void;
  onLogout?: () => void;
}> = ({
  lang = 'en',
  approved,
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
  onOpenVehicle,
  onOpenNotifications,
  unreadNotifications = 0,
  instantOptIn = true,
  onToggleInstantOptIn,
  onToggleOnline,
  onChangeLang,
  onLogout,
}) => {
  const { isDark, setThemeId } = useTheme();
  const [detailsRequest, setDetailsRequest] = useState<Booking | null>(null);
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
  const [instantCommTarget, setInstantCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
  } | null>(null);
  const [instantSafetyBusy, setInstantSafetyBusy] = useState(false);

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
      profile.is_online === 1 &&
      instantOptIn &&
      incomingRideNotice &&
      incomingRideNotice.booking_mode === 'go_now' &&
      isSameFleetCategory(
        incomingRideNotice.vehicle_category_id,
        incomingRideNotice.vehicle_category_name,
        profile.vehicle_category_id,
        profile.vehicle_name
      ) &&
      !isInstantBookingExpired(incomingRideNotice) &&
      !ringedRideIdsRef.current.has(incomingRideNotice.id) &&
      (!negotiationRide || negotiationRide.id !== incomingRideNotice.id)
    ) {
      setNegotiationRide(incomingRideNotice);
      setNegotiatedFare(incomingRideNotice.proposed_fare_pkr || 500);
      setRingSecondsLeft(effectiveRingSec);
    }
  }, [
    incomingRideNotice?.id,
    profile.is_online,
    profile.vehicle_category_id,
    profile.vehicle_name,
    instantOptIn,
    effectiveRingSec,
  ]);

  // Dismiss incoming call overlay if expired, taken, or vehicle category mismatches
  useEffect(() => {
    if (!negotiationRide) return;
    const categoryMatches = isSameFleetCategory(
      negotiationRide.vehicle_category_id,
      negotiationRide.vehicle_category_name,
      profile.vehicle_category_id,
      profile.vehicle_name
    );
    if (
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
    if (!negotiationRide || profile.is_online !== 1 || !instantOptIn) return;
    const activeRideId = negotiationRide.id;
    const durationSec = effectiveRingSec;
    setRingSecondsLeft(durationSec);
    if (bellSoundRef.current !== 'muted') {
      playRideBell(bellSoundRef.current);
    }
    const ringTimer = window.setInterval(() => {
      if (bellSoundRef.current !== 'muted') {
        playRideBell(bellSoundRef.current);
      }
    }, 3500);

    const secTimer = window.setInterval(() => {
      setRingSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    const stopRingTimeout = window.setTimeout(() => {
      window.clearInterval(ringTimer);
      window.clearInterval(secTimer);
      ringedRideIdsRef.current.add(activeRideId);
      setNegotiationRide((curr) => (curr?.id === activeRideId ? null : curr));
      onDismissIncomingNotice?.();
    }, durationSec * 1000);

    return () => {
      window.clearInterval(ringTimer);
      window.clearInterval(secTimer);
      window.clearTimeout(stopRingTimeout);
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
  const {
    firebaseUser,
    acceptAvailableRideInFirestore,
    applyToMonthlyRideInFirestore,
    updateAvailableRideStatusInFirestore,
    updateOnlinePartnerLocationInFirestore,
  } = useFirebase();
  const [offerDrafts, setOfferDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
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

  const visibleRequests = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Booking[] = [];
    for (const r of requests) {
      if (!r?.id || seen.has(r.id) || locallySkippedIds.includes(r.id) || isRidePurged(r, nowMs)) continue;
      if (!partnerCanonicalCategory) continue;
      if (normalizeFleetCategoryId(r.vehicle_category_id, r.vehicle_category_name) !== partnerCanonicalCategory) {
        continue;
      }
      seen.add(r.id);
      list.push(r);
    }
    return list.sort((a, b) => {
      if (Boolean(a.is_priority_for_me) !== Boolean(b.is_priority_for_me)) {
        return a.is_priority_for_me ? -1 : 1;
      }
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
  }, [requests, locallySkippedIds, nowMs, partnerCanonicalCategory]);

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
    if (categoryFilter === 'all') return visibleRequests;
    if (categoryFilter === 'instant') return visibleRequests.filter((r) => r.booking_mode === 'go_now');
    return visibleRequests.filter((r) => r.booking_mode === 'schedule' && r.service_type === categoryFilter);
  }, [visibleRequests, categoryFilter]);

  const handleAccept = async (bookingId: string, overrideFarePkr?: number) => {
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
      });
      if (res.confirmed) {
        await acceptAvailableRideInFirestore(bookingId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerVehicleName: profile.vehicle_name,
          partnerVehicleNumber: profile.vehicle_number,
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
    setBusyId(bookingId);
    try {
      await apiRequest(`/api/partner/requests/${bookingId}/offer`, {
        method: 'POST',
        role: 'partner',
        body: { amountPkr: amt },
      });
      toast.success(
        tr(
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
    <div className="relative flex flex-col w-full min-w-0 overflow-x-clip space-y-4 pt-0 pb-6 max-w-2xl mx-auto">
      {/* 1. Clean Top Navigation Bar: Monogram + Slide Switch (Right=Login / Left=Logout) + 3-Dots All-in-One Menu */}
      <div
        className={`sticky top-0 z-30 -mx-3 px-3 sm:mx-0 sm:px-0 py-2.5 backdrop-blur-md border-b transition-colors ${
          isDark
            ? 'bg-[#09090C]/92 border-[#D4A017]/20'
            : 'bg-[#FBF9F5]/95 border-[#E5DECD]'
        }`}
      >
        <div className="flex items-center gap-2.5 w-full">
          <LuxuryMonogram size="md" dark={isDark} className="shrink-0" />

          <DutySlideSwitch
            isOnline={Boolean(profile.is_online)}
            isDark={isDark}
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
              className={`relative w-11 h-11 rounded-full border flex items-center justify-center transition-colors shadow-sm ${
                isDark
                  ? 'border-zinc-800 bg-[#121217] text-zinc-200 hover:border-[#D4A017] hover:text-[#F4C430]'
                  : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017] hover:text-[#B8860B]'
              }`}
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
                  className={`absolute ${lang === 'ur' ? 'left-0' : 'right-0'} mt-2 w-72 max-h-[80dvh] overflow-y-auto rounded-2xl border shadow-2xl z-50 p-2.5 space-y-2 ${
                    isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-[#FFFDF9] border-[#D4A017]/50 text-[#0D0D10]'
                  }`}
                >
                  {/* Fleet & Wallet Summary Inside Menu */}
                  <div
                    className={`rounded-xl border p-2.5 space-y-2 ${
                      isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF6EC] border-[#E5DECD]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-bold truncate">
                        <Car className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                        <span className="truncate">{profile.vehicle_name || tr(lang, 'Verified Fleet', 'فلیٹ گاڑی')}</span>
                      </span>
                      <span className={`text-[10px] font-semibold shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {profile.operating_city || 'Islamabad'}
                      </span>
                    </div>
                    {onGoToWallet && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-700/15">
                        <span className="text-[11px] font-mono font-bold">
                          {tr(lang, 'Wallet:', 'والیٹ:')} Rs. {Number(walletBalancePkr).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onGoToWallet();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#D4A017] text-[#0D0D10] text-[10px] font-extrabold uppercase"
                        >
                          {tr(lang, 'Top Up', 'ریچارج')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Ride Category Filters Consolidated Here */}
                  <div className="space-y-1.5 px-1">
                    <p className={`text-[10px] font-extrabold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {tr(lang, 'Filter Ride Requests', 'رائیڈ فلٹر منتخب کریں')}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { key: 'all' as CategoryFilterKey, en: 'All', ur: 'تمام', count: categoryCounts.all },
                        { key: 'instant' as CategoryFilterKey, en: 'Instant', ur: 'انسٹنٹ', count: categoryCounts.instant },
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
                                ? 'bg-[#181820] border-zinc-800 text-zinc-200 hover:border-[#D4A017]/50'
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

                  <div className={`border-t my-1 ${isDark ? 'border-zinc-800' : 'border-[#E5DECD]'}`} />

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
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Flame className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Demand Heatmap & Surge', 'ڈیمانڈ ہیٹ میپ اور سرج')}</span>
                    </span>
                    <span className="font-mono text-[11px] font-extrabold text-[#D4A017]">
                      {hottestZone ? `${hottestZone.surgeMultiplier.toFixed(1)}x` : '1.4x'}
                    </span>
                  </button>

                  {/* Docs & Vehicle */}
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onGoToDocs(); }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    {approved ? <ShieldCheck className="w-4 h-4 text-emerald-500" /> : <Lock className="w-4 h-4 text-[#D4A017]" />}
                    <span>{approved ? tr(lang, 'Verified Docs', 'تصدیق شدہ دستاویزات') : tr(lang, 'Verification Docs', 'دستاویزات')}</span>
                  </button>

                  {onOpenVehicle && (
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onOpenVehicle(); }}
                      className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${
                        isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                      }`}
                    >
                      <Car className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'My Vehicle', 'میری گاڑی')}</span>
                    </button>
                  )}

                  {onOpenNotifications && (
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onOpenNotifications(); }}
                      className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                        isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                      }`}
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

                  <button
                    type="button"
                    onClick={() => {
                      const idx = RIDE_BELL_OPTIONS.findIndex((o) => o.id === bellSound);
                      const nextOpt = RIDE_BELL_OPTIONS[(idx + 1) % RIDE_BELL_OPTIONS.length];
                      onChangeBellSound(nextOpt.id);
                      if (nextOpt.id !== 'muted') onTestBell();
                    }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {bellSound === 'muted' ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-[#D4A017]" />}
                      <span>{tr(lang, 'Ride Bell', 'رائیڈ بیل')}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {bellSound === 'muted' ? tr(lang, 'Muted', 'بند') : tr(lang, 'On', 'آن')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('open-prorider-ai-copilot'));
                    }}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-[#D4A017]" />
                    <span>{tr(lang, 'AI Assistant', 'اے آئی اسسٹنٹ')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onChangeLang?.(lang === 'ur' ? 'en' : 'ur')}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Globe className="w-4 h-4 text-[#D4A017]" />
                      <span>{tr(lang, 'Language', 'زبان')}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {lang === 'ur' ? 'English (EN)' : 'اردو'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setThemeId(isDark ? 'classic-ivory' : 'obsidian-gold')}
                    className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-[#D4A017]/10 text-zinc-100' : 'hover:bg-[#FAF6EC] text-zinc-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {isDark ? <Sun className="w-4 h-4 text-[#F4C430]" /> : <Moon className="w-4 h-4 text-[#B8860B]" />}
                      <span>{tr(lang, 'Themes', 'تھیم')}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[#D4A017]">
                      {isDark ? tr(lang, 'Dark · Gold', 'ڈارک گولڈ') : tr(lang, 'Cream · Gold', 'کریم گولڈ')}
                    </span>
                  </button>

                  <div className={`border-t my-1 pt-1 ${isDark ? 'border-zinc-800' : 'border-[#E5DECD]'}`}>
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onLogout?.(); }}
                      className="w-full text-start px-3 py-2 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-950/20 flex items-center gap-2.5"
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

      {/* Active Instant Ride Quick Re-open Banner (if driver minimized fullscreen map) */}
      {primaryActiveInstantTrip && !activeInstantAcceptedRide && (
        <div
          className={`rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${
            isDark
              ? 'bg-gradient-to-r from-[#0C1D15] via-[#12161B] to-[#121217] border-emerald-500/55 text-white'
              : 'bg-gradient-to-r from-emerald-50 to-[#FFFDF8] border-emerald-500/60 text-[#0D0D10]'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center shrink-0">
              <Navigation className="w-5 h-5 text-emerald-500" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-500">
                  {tr(lang, 'Active Instant Ride', 'فعال فوری رائیڈ')} · {trBookingStatus(lang, primaryActiveInstantTrip.status)}
                </span>
              </div>
              <p className="text-xs font-bold truncate mt-0.5">
                {primaryActiveInstantTrip.passenger_name || primaryActiveInstantTrip.id} · Rs.{' '}
                {Number(primaryActiveInstantTrip.agreed_fare_pkr || primaryActiveInstantTrip.proposed_fare_pkr).toLocaleString()}
              </p>
              <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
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

      {/* Active Monthly Schedule Quick Card on Driver Home */}
      {activeMonthlyTrips.length > 0 && onOpenScheduleTab && (() => {
        const primary = activeMonthlyTrips[0];
        const totalEscrowHeld = activeMonthlyTrips.reduce((s, b) => s + Number(b.escrow_balance_pkr || 0), 0);
        const totalReleased = activeMonthlyTrips.reduce((s, b) => s + Number(b.escrow_released_pkr || 0), 0);
        return (
          <div
            className={`rounded-2xl border p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${
              isDark
                ? 'bg-gradient-to-r from-[#1A160B] via-[#14141B] to-[#121217] border-[#D4A017]/50 text-white'
                : 'bg-gradient-to-r from-[#FAF4E1] to-[#FFFDF8] border-[#D4A017]/55 text-[#0D0D10]'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-[#D4A017]/20 border border-[#D4A017]/50 flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5 text-[#D4A017]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#D4A017]">
                    {tr(lang, 'Active Monthly Schedule', 'فعال ماہانہ شیڈول')} ({activeMonthlyTrips.length})
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold">
                    90% Driver · 10% App
                  </span>
                </div>
                <p className="text-xs font-bold truncate mt-0.5">
                  {primary.pickup_time || '09:00 AM'} → {primary.expected_dropoff_time || '06:00 PM'} · {primary.passenger_name || primary.id}
                </p>
                <p className={`text-[11px] font-mono mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Escrow Held:', 'محفوظ ایسکرو:')} Rs. {totalEscrowHeld.toLocaleString()} · {tr(lang, 'Wallet Paid:', 'والیٹ ادا شدہ:')} Rs. {totalReleased.toLocaleString()}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenScheduleTab}
              className="pr-no-recolor px-3.5 py-2 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] text-xs font-extrabold flex items-center gap-1.5 hover:brightness-110 shrink-0"
            >
              <span>{tr(lang, 'Open Schedule', 'شیڈول کھولیں')}</span>
              <ChevronRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
          </div>
        );
      })()}

      {/* Pillar 4: Gemini Driver Fatigue & Wellness Assistant */}
      {profile.is_online === 1 && (
        <div
          className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
            fatigueReport?.fatigueStatus === 'critical'
              ? 'bg-red-950/60 border-red-500/60 text-red-100'
              : fatigueReport?.fatigueStatus === 'break_recommended'
              ? 'bg-amber-950/50 border-amber-500/50 text-amber-100'
              : isDark
              ? 'bg-[#12131A] border-[#D4A017]/30 text-white'
              : 'bg-white border-[#E5DECD] text-[#0D0D10]'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#D4A017]/15 border border-[#D4A017]/40 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4 text-[#D4A017]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#D4A017]">
                  {tr(lang, 'Gemini Fatigue Shield (Pillar 4)', 'جیمنائی ڈرائیور تھکن اسسٹنٹ')}
                </span>
                {fatigueReport && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-400">
                    {fatigueReport.fatigueStatus.toUpperCase()} · {fatigueReport.fatigueScore}%
                  </span>
                )}
              </div>
              <p className={`text-[11px] mt-0.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {fatigueReport
                  ? fatigueReport.interventionMessage
                  : tr(
                      lang,
                      'Monitors driving stamina and alerts you early when a rest break is needed.',
                      'ڈرائیونگ کے دورانیے کی نگرانی کرتا ہے اور تھکن سے بچاؤ کے لیے بروقت وقفے کا مشورہ دیتا ہے۔'
                    )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={fatigueLoading}
            onClick={() => void handleRunFatigueCheck()}
            className="px-3 py-2 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] text-xs font-extrabold shrink-0 disabled:opacity-60"
          >
            {fatigueLoading
              ? tr(lang, 'Scanning...', 'جانچ جاری...')
              : tr(lang, 'Check Stamina', 'تھکن چیک کریں')}
          </button>
        </div>
      )}

      {/* 2. Clean Section Heading + Active Fleet Category + Instant Booking Opt-In Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={`font-display text-base font-black tracking-tight uppercase ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
            {lang === 'ur' ? 'نئی رائیڈ درخواستیں' : 'New Ride Requests'}
          </h2>
          <span className="font-mono text-xs font-extrabold text-[#D4A017] tabular-nums">
            ({filteredRequests.length})
          </span>
          {partnerCanonicalCategory ? (
            <span
              className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold tracking-wide ${
                isDark
                  ? 'bg-[#D4A017]/15 border-[#D4A017]/40 text-[#F4C430]'
                  : 'bg-[#FAF4E1] border-[#D4A017]/50 text-[#8F6500]'
              }`}
            >
              {partnerCategoryLabel}
            </span>
          ) : (
            onOpenVehicle && (
              <button
                type="button"
                onClick={onOpenVehicle}
                className="px-2 py-0.5 rounded-md border border-amber-500/50 bg-amber-500/15 text-amber-500 text-[10px] font-extrabold hover:bg-amber-500/25"
              >
                {tr(lang, 'Select Vehicle Category', 'گاڑی کی کیٹگری منتخب کریں')}
              </button>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          {onToggleInstantOptIn && (
            <button
              type="button"
              onClick={() => void onToggleInstantOptIn(!instantOptIn)}
              className={`pr-no-recolor inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition-all active:scale-95 ${
                instantOptIn
                  ? isDark
                    ? 'bg-emerald-950/90 border-emerald-500/70 text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.22)]'
                    : 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                  : isDark
                  ? 'bg-[#171821] border-zinc-700 text-zinc-400 hover:border-[#D4A017]/50'
                  : 'bg-white border-zinc-300 text-zinc-600 hover:border-[#D4A017]'
              }`}
              title={tr(lang, 'Toggle Instant Booking call alerts on or off', 'انسٹنٹ بکنگ کال الرٹس آن یا آف کریں')}
            >
              <Zap className={`w-3.5 h-3.5 ${instantOptIn ? 'text-amber-300' : 'text-zinc-400'}`} />
              <span>
                {instantOptIn
                  ? tr(lang, 'Instant Rides: ON', 'انسٹنٹ بکنگ: آن')
                  : tr(lang, 'Instant Rides: OFF', 'انسٹنٹ بکنگ: بند')}
              </span>
            </button>
          )}
          {categoryFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`text-xs font-bold flex items-center gap-1 transition-colors ${
                isDark ? 'text-[#D4A017] hover:text-[#F4C430]' : 'text-[#9E730B] hover:text-[#0D0D10]'
              }`}
            >
              <span>{filterLabels[categoryFilter]}</span>
              <span>·</span>
              <span className="underline">{tr(lang, 'Show All', 'تمام')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3. Elevated / Popped-Out Ride Request Cards */}
      <div className="space-y-4 w-full px-1.5 sm:px-1 py-1">
        <AnimatePresence mode="wait" initial={false}>
          {filteredRequests.length === 0 ? (
            <motion.div
              key="partner-empty-requests"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={BOOKING_CARD_SPRING}
              className={`rounded-3xl border overflow-hidden p-7 text-center space-y-4 ${
                isDark
                  ? 'bg-gradient-to-b from-[#171821] to-[#121217] border-[#D4A017]/35 text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.7),0_3px_12px_-3px_rgba(212,160,23,0.15)]'
                  : 'bg-white border-[#D4A017]/40 text-[#0D0D10] shadow-[0_8px_24px_-6px_rgba(13,13,16,0.12),0_3px_10px_-3px_rgba(212,160,23,0.16)]'
              }`}
            >
              <div className="relative w-36 h-36 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-[#D4A017]/25" />
                <div className="absolute inset-4 rounded-full border border-[#D4A017]/45" />
                <div className="absolute inset-8 rounded-full border border-dashed border-[#D4A017]/60" />
                <div
                  className="absolute inset-1 rounded-full animate-spin"
                  style={{
                    animationDuration: '3.2s',
                    background:
                      'conic-gradient(from 0deg, rgba(212,160,23,0.45) 0deg, rgba(212,160,23,0.08) 58deg, transparent 90deg, transparent 360deg)',
                  }}
                />
                <div className="relative z-10 w-14 h-14 rounded-full bg-[#0D0D10] border-2 border-[#F4C430] flex items-center justify-center text-[#F4C430] shadow-md">
                  <Car className="w-6 h-6" />
                </div>
              </div>

              <div className="space-y-1">
                <h3 className={`font-display text-base font-black ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {categoryFilter === 'all'
                    ? tr(lang, 'Scanning for New Passenger Rides', 'نئی مسافر رائیڈز تلاش کی جا رہی ہیں')
                    : tr(lang, 'No Requests in This Category', 'اس کیٹگری میں فی الحال کوئی رائیڈ نہیں')}
                </h3>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {lang === 'ur'
                    ? 'جیسے ہی کوئی مسافر بکنگ کرے گا، رائیڈ سب سے اوپر ظاہر ہوگی۔'
                    : 'New incoming passenger requests will arrive at the top automatically.'}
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
              className="space-y-4"
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredRequests.map((ride) => {
                  const isInstant = ride.booking_mode === 'go_now';
                  const isMonthly = !isInstant;
                  const myPartnerUid = firebaseUser?.uid || profile.user_id;
                  const myAppStatus =
                    ride.my_application?.status ||
                    (ride.applications || []).find((a) => a.partner_id === myPartnerUid)?.status;
                  const alreadyApplied = isMonthly && myAppStatus === 'pending';
                  const wasRejected = isMonthly && myAppStatus === 'rejected';
                  const windowInfo = isInstant
                    ? getInstantWindowInfo(ride, lang, nowMs)
                    : getScheduledWindowInfo(ride, lang, nowMs);
                  const etaMinutes = ride.duration_min || 6;
                  const timingText = isInstant
                    ? tr(lang, `Immediate · ~${etaMinutes} min`, `فوری روانگی · ~${etaMinutes} منٹ`)
                    : `${ride.pickup_date || tr(lang, 'Scheduled', 'طے شدہ')} · ${ride.pickup_time || tr(lang, 'Flexible', 'مقررہ وقت')}`;

                  const categoryTagLabel = isInstant
                    ? tr(lang, 'INSTANT BOOKING', 'انسٹنٹ بکنگ')
                    : ride.service_type === 'pick_and_drop'
                    ? tr(lang, 'PICK & DROP · ADMIN DISPATCH', 'پک اینڈ ڈراپ · ایڈمن ڈسپیچ')
                    : ride.service_type === 'ride_sharing'
                    ? tr(lang, 'RIDE SHARING · ADMIN DISPATCH', 'رائیڈ شیئرنگ · ایڈمن ڈسپیچ')
                    : tr(lang, 'FUEL SHARING · ADMIN DISPATCH', 'فیول شیئرنگ · ایڈمن ڈسپیچ');

                  return (
                    <motion.div
                      layout
                      key={ride.id}
                      variants={bookingCardVariants}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      whileHover={{ y: -3 }}
                      whileTap={{ y: -1 }}
                      transition={BOOKING_CARD_SPRING}
                      className={`relative rounded-[22px] border p-4 sm:p-5 space-y-3.5 transition-[box-shadow,border-color] duration-200 ease-out ${
                        isDark
                          ? 'bg-gradient-to-b from-[#171821] to-[#121217] border-[#D4A017]/35 text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.7),0_3px_12px_-3px_rgba(212,160,23,0.16)] hover:border-[#D4A017]/70 hover:shadow-[0_18px_40px_-8px_rgba(0,0,0,0.88),0_8px_22px_-4px_rgba(212,160,23,0.26)] ring-1 ring-inset ring-white/[0.07]'
                          : 'bg-white border-[#D4A017]/40 text-[#0D0D10] shadow-[0_8px_24px_-6px_rgba(13,13,16,0.12),0_3px_10px_-3px_rgba(212,160,23,0.16)] hover:border-[#D4A017]/75 hover:shadow-[0_16px_36px_-8px_rgba(13,13,16,0.18),0_8px_20px_-4px_rgba(212,160,23,0.24)] ring-1 ring-inset ring-amber-50/80'
                      }`}
                    >
                      {/* Top Row: Category Label + Proposed Fare */}
                      <div className={`flex items-center justify-between gap-2 pb-2.5 border-b ${
                        isDark ? 'border-zinc-800/80' : 'border-[#E5DECD]/60'
                      }`}>
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-extrabold tracking-wider uppercase text-[#D4A017]">
                            {categoryTagLabel}
                          </span>
                          {windowInfo.active && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                isInstant
                                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 font-mono'
                                  : 'bg-[#D4A017]/15 text-[#D4A017] border-[#D4A017]/35'
                              }`}
                            >
                              {windowInfo.label}
                            </span>
                          )}
                        </div>

                        <div className={`font-display text-lg sm:text-xl font-black tracking-tight tabular-nums whitespace-nowrap shrink-0 ${
                          isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'
                        }`}>
                          Rs. {Number(ride.proposed_fare_pkr).toLocaleString()}
                        </div>
                      </div>

                      {/* Essentials: Pickup, Drop-off & Timing */}
                      <div className="space-y-2.5 text-xs">
                        <div className="flex items-start gap-2.5">
                          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <span className="font-extrabold text-emerald-500 text-[11px] block leading-none mb-0.5">
                              {tr(lang, 'Pickup Point', 'پِک اپ مقام')}
                            </span>
                            <p dir="auto" className={`text-xs sm:text-sm font-bold leading-snug line-clamp-1 ${
                              isDark ? 'text-zinc-100' : 'text-[#0D0D10]'
                            }`}>
                              {ride.pickup_address}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="w-2.5 h-2.5 rounded-full bg-rose-500 mt-1 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <span className="font-extrabold text-rose-500 text-[11px] block leading-none mb-0.5">
                              {tr(lang, 'Drop-off Point', 'ڈراپ آف مقام')}
                            </span>
                            <p dir="auto" className={`text-xs sm:text-sm font-bold leading-snug line-clamp-1 ${
                              isDark ? 'text-zinc-100' : 'text-[#0D0D10]'
                            }`}>
                              {ride.dropoff_address}
                            </p>
                          </div>
                        </div>

                        <div className={`flex items-center justify-between gap-2 pt-1 text-xs font-semibold ${
                          isDark ? 'text-zinc-400' : 'text-zinc-600'
                        }`}>
                          <span>
                            {tr(lang, 'Timing:', 'وقت:')}{' '}
                            <strong className={isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}>{timingText}</strong>
                          </span>
                        </div>
                      </div>

                      {/* Bottom Row: Decline | View Details | Accept */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === ride.id}
                          onClick={() => handleCancelDecline(ride.id)}
                          className={`min-h-[42px] py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 min-w-0 overflow-hidden disabled:opacity-60 transition-all whitespace-nowrap ${
                            isDark
                              ? 'border-zinc-800 bg-[#181820] hover:bg-rose-950/30 text-zinc-200 hover:border-rose-500/40'
                              : 'border-[#E5DECD] bg-white hover:bg-red-50 text-[#0D0D10]'
                          }`}
                        >
                          <X className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          <span className="truncate">{lang === 'ur' ? 'رد کریں' : 'Decline'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDetailsRequest(ride)}
                          className={`min-h-[42px] py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 min-w-0 overflow-hidden transition-all whitespace-nowrap ${
                            isDark
                              ? 'border-[#D4A017]/50 bg-[#18150D] hover:bg-[#231D0E] text-[#F4C430]'
                              : 'border-[#D4A017] bg-[#FAF6EC] hover:bg-[#F5EDD9] text-[#0D0D10]'
                          }`}
                        >
                          <FileText className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                          <span className="truncate">{lang === 'ur' ? 'مکمل تفصیل' : 'View Details'}</span>
                        </button>

                        {alreadyApplied ? (
                          <button
                            type="button"
                            disabled
                            className="col-span-2 sm:col-span-1 min-h-[42px] py-2 px-3 rounded-xl bg-amber-500/20 text-[#D4A017] border border-[#D4A017]/50 text-xs font-extrabold flex items-center justify-center gap-1.5 min-w-0 overflow-hidden whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{lang === 'ur' ? 'ایڈمن کو بھیجا گیا' : 'Sent to Admin'}</span>
                          </button>
                        ) : wasRejected ? (
                          <button
                            type="button"
                            disabled
                            className="col-span-2 sm:col-span-1 min-h-[42px] py-2 px-3 rounded-xl bg-zinc-500/15 text-zinc-400 border border-zinc-700/40 text-xs font-extrabold flex items-center justify-center gap-1.5 min-w-0 overflow-hidden whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{lang === 'ur' ? 'منتخب نہیں' : 'Not Selected'}</span>
                          </button>
                        ) : (() => {
                          const myPendingOffer =
                            isInstant && Array.isArray((ride as any).my_offers)
                              ? (ride as any).my_offers.find((o: any) => o.status === 'pending')
                              : null;
                          return (
                            <button
                              type="button"
                              disabled={busyId === ride.id}
                              onClick={() =>
                                isInstant
                                  ? handleCounter(ride.id, Number(ride.proposed_fare_pkr || 500))
                                  : handleAccept(ride.id)
                              }
                              className={`pr-no-recolor col-span-2 sm:col-span-1 min-h-[42px] py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 min-w-0 overflow-hidden shadow-xs disabled:opacity-60 transition-all whitespace-nowrap ${
                                isDark
                                  ? 'bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] hover:brightness-105'
                                  : 'bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] hover:brightness-110'
                              }`}
                            >
                              <Check className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#0D0D10]' : 'text-emerald-400'}`} />
                              <span className="truncate">
                                {isMonthly
                                  ? lang === 'ur'
                                    ? 'قبول کریں · ایڈمن'
                                    : 'Accept → Admin'
                                  : myPendingOffer
                                  ? lang === 'ur'
                                    ? `آفر بھیجی: Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()}`
                                    : `Offer Sent · Rs. ${Number(myPendingOffer.amount_pkr).toLocaleString()}`
                                  : lang === 'ur'
                                  ? 'آفر بھیجیں'
                                  : 'Send Offer'}
                              </span>
                            </button>
                          );
                        })()}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Ride Details & Map Modal */}
      {detailsRequest && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col ${
              isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
            }`}
          >
            <div className="bg-[#0D0D10] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-[#D4A017]/50">
              <div className="min-w-0">
                <p className="text-[11px] font-mono text-[#D4A017] font-bold">{detailsRequest.id}</p>
                <h3 className="font-display text-sm sm:text-base font-bold truncate">
                  {lang === 'ur' ? 'رائیڈ کی مکمل تفصیل اور روٹ' : 'Full Ride Details & Route Map'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailsRequest(null)}
                className="p-2 rounded-xl hover:bg-zinc-800 text-zinc-300"
                aria-label="Close ride details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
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
                heightClass="h-[240px] sm:h-[280px]"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {[
                  {
                    label: tr(lang, 'Proposed Fare', 'تجویز کردہ کرایہ'),
                    value: `Rs. ${Number(detailsRequest.proposed_fare_pkr).toLocaleString()}`,
                    accent: isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]',
                  },
                  {
                    label: tr(lang, 'Trip Distance', 'سفر کا فاصلہ'),
                    value: `${detailsRequest.distance_km} km (~${detailsRequest.duration_min}m)`,
                    accent: isDark ? 'text-white' : 'text-[#0D0D10]',
                  },
                  {
                    label: tr(lang, 'From Your Location', 'آپ کے مقام سے'),
                    value: detailsPickupDistance ? `${detailsPickupDistance} km` : tr(lang, 'GPS ready', 'جی پی ایس تیار'),
                    accent: 'text-emerald-500',
                  },
                  {
                    label: tr(lang, 'Seats · Vehicle', 'سیٹیں · گاڑی'),
                    value: `${detailsRequest.seats_requested} · ${detailsRequest.vehicle_category_name}`,
                    accent: isDark ? 'text-white' : 'text-[#0D0D10]',
                  },
                ].map((stat, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl border p-2.5 ${
                      isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF7F0] border-[#E5DECD]'
                    }`}
                  >
                    <span className={`text-[10px] block ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{stat.label}</span>
                    <strong className={`font-mono text-xs sm:text-sm truncate block mt-0.5 ${stat.accent}`}>
                      {stat.value}
                    </strong>
                  </div>
                ))}
              </div>

              <div
                className={`rounded-2xl border p-3.5 space-y-2.5 text-xs ${
                  isDark ? 'border-zinc-800 bg-[#181820]' : 'border-[#E5DECD] bg-[#FFFDF9]'
                }`}
              >
                <div className={`flex items-center justify-between gap-2 pb-2 border-b ${
                  isDark ? 'border-zinc-800' : 'border-[#E5DECD]'
                }`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={getPassengerAvatar(detailsRequest.passenger_id || detailsRequest.passenger_name || detailsRequest.id)}
                      alt={detailsRequest.passenger_display || 'Passenger'}
                      className="w-9 h-9 rounded-full object-cover ring-2 ring-[#D4A017] shrink-0"
                    />
                    <div className="min-w-0">
                      <strong className={`text-sm font-extrabold block truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        {detailsRequest.passenger_display || detailsRequest.passenger_name}
                      </strong>
                      <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        <Star className="w-3 h-3 fill-[#D4A017] text-[#D4A017]" />
                        {(detailsRequest as any).passenger_rating || '4.80'} · {trService(lang, detailsRequest.service_type)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`font-mono font-bold block ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
                      {detailsRequest.pickup_date || tr(lang, 'Immediate', 'فوری')} · {detailsRequest.pickup_time || tr(lang, 'Now', 'ابھی')}
                    </span>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {detailsRequest.booking_mode === 'go_now'
                        ? tr(lang, 'Instant Dispatch', 'فوری روانگی')
                        : detailsRequest.return_journey
                        ? tr(lang, 'Two-Way Commute', 'آنا جانا')
                        : tr(lang, 'One-Way Commute', 'یک طرفہ')}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] font-bold text-emerald-500 block">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                    <span className={`font-semibold ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>{detailsRequest.pickup_address}</span>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Navigation className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] font-bold text-rose-500 block">{tr(lang, 'Drop-off', 'منزل')}</span>
                    <span className={`font-semibold ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>{detailsRequest.dropoff_address}</span>
                  </div>
                </div>
                {detailsRequest.notes && (
                  <p className={`text-[11px] font-semibold pt-1.5 border-t ${
                    isDark ? 'text-zinc-300 border-zinc-800' : 'text-zinc-600 border-[#E5DECD]'
                  }`}>
                    {tr(lang, 'Passenger Note:', 'مسافر کی ہدایت:')} {detailsRequest.notes}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 min-w-0">
                <input
                  type="number"
                  placeholder={tr(lang, 'Counter Offer Rs.', 'جوابی کرایہ آفر (روپے)')}
                  value={offerDrafts[detailsRequest.id] || ''}
                  onChange={(e) => setOfferDrafts((d) => ({ ...d, [detailsRequest.id]: e.target.value }))}
                  className={`flex-1 min-w-0 px-3 py-2.5 rounded-xl border text-xs font-mono ${
                    isDark
                      ? 'bg-[#181820] border-zinc-700 text-white placeholder:text-zinc-500'
                      : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                  }`}
                />
                <button
                  type="button"
                  disabled={busyId === detailsRequest.id}
                  onClick={() => handleCounter(detailsRequest.id)}
                  className="pr-no-recolor px-4 py-2.5 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] text-xs font-bold hover:brightness-110 whitespace-nowrap shrink-0"
                >
                  {approved ? tr(lang, 'Send Offer', 'آفر بھیجیں') : tr(lang, 'Offer (Docs)', 'آفر (دستاویزات)')}
                </button>
              </div>
            </div>

            <div
              className={`p-4 border-t grid grid-cols-2 gap-2 shrink-0 ${
                isDark ? 'border-zinc-800 bg-[#0D0D10]' : 'border-[#E5DECD] bg-[#FAF7F0]'
              }`}
            >
              <button
                type="button"
                disabled={busyId === detailsRequest.id}
                onClick={() =>
                  detailsRequest.booking_mode === 'go_now'
                    ? handleCounter(
                        detailsRequest.id,
                        Number(offerDrafts[detailsRequest.id]) > 0
                          ? Number(offerDrafts[detailsRequest.id])
                          : Number(detailsRequest.proposed_fare_pkr || 500)
                      )
                    : handleAccept(detailsRequest.id)
                }
                className="pr-no-recolor py-3 px-4 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold hover:brightness-105 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 text-[#0D0D10]" />
                <span>
                  {detailsRequest.booking_mode === 'schedule'
                    ? lang === 'ur'
                      ? 'قبول کریں · ایڈمن کو بھیجیں'
                      : 'Accept & Send to Admin'
                    : lang === 'ur'
                    ? `آفر بھیجیں (Rs. ${(Number(offerDrafts[detailsRequest.id]) > 0 ? Number(offerDrafts[detailsRequest.id]) : Number(detailsRequest.proposed_fare_pkr || 0)).toLocaleString()})`
                    : `Send Offer (Rs. ${(Number(offerDrafts[detailsRequest.id]) > 0 ? Number(offerDrafts[detailsRequest.id]) : Number(detailsRequest.proposed_fare_pkr || 0)).toLocaleString()})`}
                </span>
              </button>
              <button
                type="button"
                disabled={busyId === detailsRequest.id}
                onClick={() => handleCancelDecline(detailsRequest.id)}
                className={`py-3 px-4 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                  isDark
                    ? 'border-rose-500/40 bg-rose-950/30 text-rose-300 hover:bg-rose-950/50'
                    : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                }`}
              >
                <X className="w-4 h-4" />
                <span>{lang === 'ur' ? 'کینسل کریں' : 'Cancel / Decline'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Demand Heatmap Modal */}
      {heatmapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col ${
              isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
            }`}
          >
            <div className="bg-[#0D0D10] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-[#D4A017]/50">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className={`w-5 h-5 ${peakHeatScore >= 65 ? 'text-red-500 animate-pulse' : 'text-[#D4A017]'}`} />
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold truncate">
                    {lang === 'ur' ? 'لائیو ڈیمانڈ ہیٹ میپ' : 'Live Demand Heatmap'}
                  </h3>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {hottestZone
                      ? `${tr(lang, 'Peak Heat:', 'سب سے زیادہ رش:')} ${hottestZone.areaName} (${hottestZone.surgeMultiplier.toFixed(1)}x)`
                      : tr(lang, 'Real-time city demand & red zones', 'شہر میں لائیو ڈیمانڈ اور ریڈ زونز')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHeatmapModalOpen(false)}
                className="p-2 rounded-xl hover:bg-zinc-800 text-zinc-300"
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
                <div
                  className={`rounded-2xl border overflow-hidden divide-y ${
                    isDark ? 'border-zinc-800 divide-zinc-800 bg-[#181820]' : 'border-[#E5DECD] divide-[#E5DECD]/60 bg-white'
                  }`}
                >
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
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          isDark ? 'hover:bg-[#1E1E28]' : 'hover:bg-amber-50/40'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>{hs.areaName}</div>
                          <div className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {hs?.city || 'Islamabad'} · {hs?.openRequests ?? 0} {tr(lang, 'open', 'اوپن')} · {hs?.activeBookings ?? 0}{' '}
                            {tr(lang, 'active', 'جاری')}
                          </div>
                          <div className={`mt-1.5 h-1.5 w-full max-w-[180px] rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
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
                          <span className={`font-mono text-xs font-bold tabular-nums w-11 text-right ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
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
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className={`w-full max-w-md rounded-[28px] border-2 shadow-[0_0_60px_rgba(212,160,23,0.32)] overflow-hidden flex flex-col ${
              isDark ? 'bg-[#0D0D10] border-[#D4A017] text-white' : 'bg-[#0D0D10] border-[#F4C430] text-white'
            }`}>
              {/* Top Phone-Call Header with Ringing Halo */}
              <div className="relative px-6 pt-6 pb-5 bg-gradient-to-b from-[#1C1709] via-[#131318] to-[#0D0D10] border-b border-[#D4A017]/30 text-center">
                <button
                  type="button"
                  onClick={() => {
                    ringedRideIdsRef.current.add(negotiationRide.id);
                    setNegotiationRide(null);
                    onDismissIncomingNotice?.();
                  }}
                  aria-label="Minimize incoming call"
                  className="absolute top-4 right-4 p-1.5 rounded-full bg-zinc-900/80 text-zinc-400 hover:text-white border border-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Pulsing Incoming Call Rings */}
                <div className="relative w-20 h-20 mx-auto flex items-center justify-center mb-3">
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-400/40 animate-ping" />
                  <span className="absolute inset-1.5 rounded-full border border-[#F4C430]/55 animate-pulse" />
                  <div className="relative z-10 w-16 h-16 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center shadow-[0_0_24px_rgba(16,185,129,0.5)]">
                    <PhoneIncoming className="w-7 h-7 animate-bounce" />
                  </div>
                </div>

                <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-400">
                  {tr(lang, 'Incoming Instant Ride Call', 'نئی فوری رائیڈ کال آ رہی ہے')}
                </p>
                <h3 className="mt-1 font-display text-xl font-black text-white">
                  {negotiationRide.passenger_name || tr(lang, 'Passenger Request', 'مسافر درخواست')}
                </h3>
                <p className="text-xs text-[#F4C430] font-mono mt-0.5">
                  {driverPickupKm} km {tr(lang, 'to pickup', 'پِک اپ سے دوری')} · {negotiationRide.distance_km || 5} km {tr(lang, 'trip', 'سفر')}
                </p>

                {/* Configurable Call Alert Timer Bar (Default 5s; Admin sets 5s / 10s / 15s / 20s) */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                    <span className="text-zinc-400">
                      {tr(lang, `${effectiveRingSec}s Call Alert`, `${effectiveRingSec} سیکنڈ کال الرٹ`)}
                    </span>
                    <span className="text-emerald-400">
                      {`00:${String(ringSecondsLeft).padStart(2, '0')} ${tr(lang, 'left', 'باقی')}`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-[#F4C430] to-amber-400 transition-all duration-700"
                      style={{ width: `${ringPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto max-h-[55dvh]">
                {/* Route Summary */}
                <div className="p-4 rounded-2xl border bg-[#16171F] border-zinc-800 space-y-2.5 text-xs text-zinc-200">
                  <div className="flex items-start gap-2.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-bold text-emerald-400 text-[10px] uppercase block">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                      <span className="font-semibold text-sm text-white line-clamp-2">{negotiationRide.pickup_address}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-rose-500 mt-1 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-bold text-rose-400 text-[10px] uppercase block">{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
                      <span className="font-semibold text-sm text-white line-clamp-2">{negotiationRide.dropoff_address}</span>
                    </div>
                  </div>
                </div>

                {/* Fare Counter */}
                <div className="p-4 rounded-2xl border bg-[#17150E] border-[#D4A017]/40 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#F4C430]">{tr(lang, 'Offer Fare', 'مقررہ کرایہ')}</span>
                    <span className="font-mono text-zinc-400">Base Rs. {baseFare.toLocaleString()}</span>
                  </div>
                  <div className="text-center font-display text-3xl font-black tabular-nums text-[#F4C430]">
                    Rs. {negotiatedFare.toLocaleString()}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNegotiatedFare(Math.max(150, Math.round(baseFare * 0.8)))}
                      className="py-2 rounded-xl border border-rose-500/40 bg-rose-950/30 text-rose-300 font-bold text-xs hover:bg-rose-900/40"
                    >
                      -20% (Rs. {Math.round(baseFare * 0.8).toLocaleString()})
                    </button>
                    <button
                      type="button"
                      onClick={() => setNegotiatedFare(Math.round(baseFare * 1.2))}
                      className="py-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 text-emerald-300 font-bold text-xs hover:bg-emerald-900/40"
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
                        className="py-1.5 rounded-xl border bg-zinc-900 border-zinc-700 text-white hover:bg-zinc-800 font-mono font-bold text-xs"
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Phone Call Style Action Footer: Decline Call vs Accept Ride */}
              <div className="p-4 bg-[#09090C] border-t border-zinc-800 grid grid-cols-2 gap-3">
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
      {activeInstantAcceptedRide && (
        <div className="fixed inset-0 z-50 bg-[#0D0D10] text-white flex flex-col overflow-y-auto">
          {/* Top Status Header */}
          <div className="px-4 py-3 bg-[#191A22] border-b border-[#D4A017]/40 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500 text-black flex items-center justify-center font-bold">
                ✓
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  {tr(lang, 'Ride Accepted • Instant Booking', 'رائیڈ منظور ہو گئی • انسٹنٹ بکنگ')}
                </h3>
                <p className="text-[11px] text-[#F4C430] font-mono">
                  {activeInstantAcceptedRide.id} · {tr(lang, '10% Commission Deducted', '10% کمیشن کٹ گیا')}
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
              className="px-3 py-1.5 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold hover:bg-zinc-700"
            >
              {tr(lang, 'Minimize / Trips', 'بند کریں')}
            </button>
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
                route={previewRoute}
                zones={zones}
                demandData={demandData}
                demandAudience="partner"
                showDemandLayer={false}
                fullBleed
                heightClass="h-full min-h-[380px] w-full"
              />

              {/* Big Prominent Open Map Button (uses exact GPS lat/lng coordinates for turn-by-turn route) */}
              <div className="absolute bottom-5 left-3 right-3 z-20">
                <a
                  href={getGoogleMapsNavigationUrl(
                    instantRideStage === 'on_the_way'
                      ? activeInstantAcceptedRide.pickup_lat
                      : activeInstantAcceptedRide.dropoff_lat,
                    instantRideStage === 'on_the_way'
                      ? activeInstantAcceptedRide.pickup_lng
                      : activeInstantAcceptedRide.dropoff_lng,
                    instantRideStage === 'on_the_way'
                      ? activeInstantAcceptedRide.pickup_address
                      : activeInstantAcceptedRide.dropoff_address
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 px-4 rounded-xl bg-[#0D0D10]/95 text-[#F4C430] border-2 border-[#D4A017] shadow-xl font-display text-sm font-black flex items-center justify-center gap-2 hover:bg-black active:scale-98 transition-transform"
                >
                  <Navigation className="w-4 h-4 text-emerald-400" />
                  <span>
                    {instantRideStage === 'on_the_way'
                      ? tr(lang, 'Open Map to Pickup Location', 'پِک اپ لوکیشن کے لیے نقشہ کھولیں')
                      : tr(lang, 'Open Map to Drop-off Location', 'ڈراپ آف منزل کے لیے نقشہ کھولیں')}
                  </span>
                </a>
              </div>
            </div>

            {/* UNIFIED PASSENGER DETAILS & ACTION DOCK (Flush-Joined Directly to Map & Action Button) */}
            <div className="bg-[#141620] border-t-2 border-x sm:border-b border-[#D4A017] rounded-t-2xl sm:rounded-b-2xl -mt-3 relative z-30 shadow-[0_-10px_30px_rgba(0,0,0,0.65)] overflow-hidden shrink-0">
              {/* Upper Section: Passenger Info, Fare, Pickup & Drop-off */}
              <div className="px-4 pt-3.5 pb-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={getPassengerAvatar(activeInstantAcceptedRide.passenger_id || activeInstantAcceptedRide.passenger_name)}
                      alt={activeInstantAcceptedRide.passenger_name}
                      className="w-11 h-11 rounded-full object-cover ring-2 ring-[#D4A017] shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="font-display text-base font-bold text-white truncate">
                        {activeInstantAcceptedRide.passenger_name}
                      </h4>
                      <span className="inline-flex items-center gap-1 text-xs text-[#F4C430]">
                        <Star className="w-3.5 h-3.5 fill-current" /> 4.85 · {trService(lang, activeInstantAcceptedRide.service_type)}
                      </span>
                      <div className="text-[10px] font-mono text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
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
                    <div className="text-xl font-black text-[#F4C430]">
                      Rs. {Number(activeInstantAcceptedRide.agreed_fare_pkr || activeInstantAcceptedRide.proposed_fare_pkr).toLocaleString()}
                    </div>
                    <div className="text-[10px] text-zinc-400">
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

                <div className="space-y-1.5 text-xs pt-2 border-t border-zinc-800/80">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase font-bold text-emerald-400 block">
                        {tr(lang, 'Pickup Location', 'پِک اپ مقام')}
                      </span>
                      <span className="font-bold text-white block truncate">{activeInstantAcceptedRide.pickup_address}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Navigation className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase font-bold text-red-400 block">
                        {tr(lang, 'Drop-off Location', 'ڈراپ آف مقام')}
                      </span>
                      <span className="font-bold text-white block truncate">{activeInstantAcceptedRide.dropoff_address}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Lower Section: Directly Joined Trip Stage Header & Action Button */}
              <div className="bg-[#0E1017] border-t border-[#D4A017]/30 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-zinc-400">{tr(lang, 'Trip Status Stage:', 'سفر کا مرحلہ:')}</span>
                  <span className="text-[#F4C430] uppercase font-mono tracking-wider font-black">
                    {instantRideStage.replaceAll('_', ' ')}
                  </span>
                </div>

                {instantRideStage === 'on_the_way' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const rideId = activeInstantAcceptedRide.id;
                      try {
                        const cfg = await apiRequest<{ requireDriverProximityForArrived?: boolean }>('/api/public/config');
                        if (cfg?.requireDriverProximityForArrived && driverGps) {
                          const dist = haversineDistanceKm(
                            driverGps.lat,
                            driverGps.lng,
                            activeInstantAcceptedRide.pickup_lat,
                            activeInstantAcceptedRide.pickup_lng
                          );
                          if (dist > 0.5) {
                            toast.error(
                              tr(
                                lang,
                                `You are ~${dist.toFixed(1)} km away. You must be within 500m of pickup to mark arrived.`,
                                `آپ ابھی پِک اپ سے ~${dist.toFixed(1)} کلومیٹر دور ہیں۔ پِک اپ کے 500 میٹر قریب پہنچ کر ارائیوڈ مارک کریں۔`
                              )
                            );
                            return;
                          }
                        }
                      } catch {
                        // ignore config fetch error
                      }

                      setInstantRideStage('arrived');
                      void apiRequest(`/api/partner/trips/${rideId}/transition`, {
                        method: 'POST',
                        role: 'partner',
                        body: { nextStatus: 'arrived' },
                      }).catch((err: any) => {
                        if (err?.message || err?.error) toast.error(err.message || err.error);
                      });
                      void updateAvailableRideStatusInFirestore(rideId, 'arrived')
                        .then(() => onRefresh())
                        .catch(() => {});
                    }}
                    className="w-full py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-[#0D0D10] font-black text-sm tracking-wide transition-colors shadow-lg active:scale-[0.99]"
                  >
                    {tr(lang, 'Mark Arrived at Pickup', 'پِک اپ پر پہنچ گئے (Arrived)')}
                  </button>
                )}

                {instantRideStage === 'arrived' && (
                  <button
                    type="button"
                    onClick={() => {
                      const rideId = activeInstantAcceptedRide.id;
                      setInstantRideStage('started');
                      void apiRequest(`/api/partner/trips/${rideId}/transition`, {
                        method: 'POST',
                        role: 'partner',
                        body: { nextStatus: 'started' },
                      }).catch(() => {});
                      void updateAvailableRideStatusInFirestore(rideId, 'started')
                        .then(() => onRefresh())
                        .catch(() => {});
                    }}
                    className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm tracking-wide transition-colors shadow-lg active:scale-[0.99]"
                  >
                    {tr(lang, 'Start Ride (سفر شروع کریں)', 'سفر شروع کریں (Start Ride)')}
                  </button>
                )}

                {instantRideStage === 'started' && (
                  <button
                    type="button"
                    onClick={() => {
                      const rideId = activeInstantAcceptedRide.id;
                      setInstantRideStage('completed');
                      setShowRatingModal(true);
                      void apiRequest(`/api/partner/trips/${rideId}/transition`, {
                        method: 'POST',
                        role: 'partner',
                        body: { nextStatus: 'completed' },
                      }).catch(() => {});
                      void updateAvailableRideStatusInFirestore(rideId, 'completed')
                        .then(() => onRefresh())
                        .catch(() => {});
                    }}
                    className="w-full py-4 rounded-2xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-black text-sm tracking-wide transition-colors shadow-lg active:scale-[0.99]"
                  >
                    {tr(lang, 'Complete Ride (سفر مکمل کریں)', 'سفر مکمل کریں (Complete Ride)')}
                  </button>
                )}

                {instantRideStage === 'completed' && (
                  <div className="space-y-3 text-center py-2">
                    <p className="text-sm font-bold text-emerald-400">
                      {tr(lang, 'Trip completed successfully!', 'سفر کامیابی سے مکمل ہو گیا!')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveInstantAcceptedRide(null);
                        void onRefresh();
                      }}
                      className="w-full py-3.5 rounded-2xl bg-[#0D0D10] text-white border-2 border-[#D4A017] font-bold text-xs hover:bg-zinc-900"
                    >
                      {tr(lang, 'Return to Available Rides', 'دوبارہ رائیڈ فیڈ پر جائیں')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rating Modal for Passenger & Partner */}
      {showRatingModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#161822] border border-[#D4A017]/50 p-6 text-white text-center space-y-4 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              {tr(lang, 'Rate Passenger', 'مسافر کو ریٹنگ دیں')}
            </h3>
            <p className="text-xs text-zinc-300">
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
                      star <= instantRating ? 'fill-[#D4A017] text-[#D4A017]' : 'text-zinc-600'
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
    </div>
  );
};

// Screens 22 & 23: Driver My Trips, Monthly Schedule & Strict Sequential Trip Management
export const PartnerTripsView: React.FC<{
  lang?: Language;
  trips: Booking[];
  initialTab?: 'active' | 'schedule' | 'completed' | 'cancelled';
  gpsSharing: boolean;
  onToggleGpsSharing: () => void;
  onRefresh: () => Promise<void>;
}> = ({ lang = 'en', trips, initialTab, gpsSharing, onToggleGpsSharing, onRefresh }) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const { updateAvailableRideStatusInFirestore, updateAvailableRidePaymentInFirestore } = useFirebase();
  const hasScheduleTrips = trips.some(
    (tItem) =>
      tItem.booking_mode === 'schedule' &&
      ['confirmed', 'on_the_way', 'arrived', 'started'].includes(tItem.status)
  );
  const [tab, setTab] = useState<'schedule' | 'active' | 'completed' | 'cancelled'>(() =>
    initialTab || (hasScheduleTrips ? 'schedule' : 'active')
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [expandedCalendarId, setExpandedCalendarId] = useState<string | null>(null);
  const [transitionEvent, setTransitionEvent] = useState<BookingTransitionEvent | null>(null);
  const [highlightedTripId, setHighlightedTripId] = useState<string | null>(null);
  const prevTripStatusMapRef = useRef<Map<string, string> | null>(null);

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
    setBusyId(id);
    try {
      await apiRequest(`/api/partner/trips/${id}/transition`, {
        method: 'POST',
        role: 'partner',
        body: { nextStatus },
      });
      await updateAvailableRideStatusInFirestore(id, nextStatus as Booking['status']).catch(() => false);
      toast.success(
        tr(
          lang,
          `Trip status updated to ${trBookingStatus('en', nextStatus)}.`,
          `ٹرپ اسٹیٹس "${trBookingStatus('ur', nextStatus)}" اپڈیٹ ہو گیا۔`
        )
      );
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

  return (
    <div className="space-y-5 w-full min-w-0 max-w-4xl mx-auto pb-8">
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
                ? 'bg-[#121217] text-zinc-200 border-zinc-800 hover:border-[#D4A017]'
                : 'bg-white text-zinc-700 border-[#E5DECD] hover:border-[#D4A017]'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-[#D4A017]" />
            {gpsSharing
              ? tr(lang, 'Live GPS Sharing Active', 'لائیو جی پی ایس شیئرنگ فعال')
              : tr(lang, 'Share Live GPS', 'لائیو جی پی ایس شیئر کریں')}
          </button>
        </div>

        <div className={`w-full border-b ${isDark ? 'border-zinc-800' : 'border-[#E5DECD]'}`}>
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
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-[#0D0D10]'
                  }`}
                >
                  <span className="truncate">{tabLabels[tb]}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                      isSelected
                        ? isDark
                          ? 'bg-[#D4A017] text-[#0D0D10]'
                          : 'bg-[#0D0D10] text-[#F4C430]'
                        : isDark
                        ? 'bg-zinc-800 text-zinc-400'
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

      <AnimatePresence mode="wait" initial={false}>
        {filtered.length === 0 ? (
          <motion.div
            key={`partner-trips-empty-${tab}`}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`rounded-3xl border p-10 text-center text-sm ${
              isDark
                ? 'border-[#D4A017]/25 bg-[#121217] text-zinc-400'
                : 'border-[#E5DECD] bg-white text-zinc-500'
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
                          ? 'bg-gradient-to-b from-[#171821] to-[#121217] text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.7),0_3px_12px_-3px_rgba(212,160,23,0.14)] hover:shadow-[0_18px_40px_-8px_rgba(0,0,0,0.88),0_8px_22px_-4px_rgba(212,160,23,0.24)] ring-1 ring-inset ring-white/[0.06]'
                          : 'bg-white text-[#0D0D10] shadow-[0_8px_24px_-6px_rgba(13,13,16,0.11),0_3px_10px_-3px_rgba(212,160,23,0.14)] hover:shadow-[0_16px_36px_-8px_rgba(13,13,16,0.17),0_8px_20px_-4px_rgba(212,160,23,0.22)] ring-1 ring-inset ring-amber-50/70'
                      } ${
                        isHighlighted
                          ? trip.status === 'completed'
                            ? 'border-[#D4A017] ring-2 ring-[#D4A017]/35'
                            : 'border-emerald-400 ring-2 ring-emerald-400/35'
                          : isDark
                          ? 'border-[#D4A017]/35 hover:border-[#D4A017]/70'
                          : 'border-[#D4A017]/40 hover:border-[#D4A017]/75'
                      }`}
                    >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={`flex flex-wrap items-center gap-2 text-xs font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          <span className={`font-bold ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>{trip.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>{tr(lang, 'Passenger:', 'مسافر:')} {trip.passenger_name}</span>
                          {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 font-mono text-[10px] font-bold">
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
                        <p className={`text-sm font-semibold mt-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          {trip.pickup_address} → {trip.dropoff_address}
                        </p>
                        <div className={`flex flex-wrap items-center gap-2 text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          <span>
                            {trip.pickup_date} · {trip.pickup_time}
                            {trip.expected_dropoff_time ? ` → ${trip.expected_dropoff_time}` : ''} · {trip.distance_km} km
                          </span>
                          {trip.booking_mode === 'schedule' && Array.isArray(trip.schedule_days) && trip.schedule_days.length > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-[#D4A017]/15 text-[#D4A017] font-bold text-[10px]">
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
                          {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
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
                        <div className={`font-mono text-lg font-bold tabular-nums ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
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

                    <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isDark ? 'border-zinc-800' : 'border-[#E5DECD]/60'}`}>
                      <AnimatePresence mode="wait" initial={false}>
                        {action && (
                          <motion.button
                            key={`${trip.id}-${action.next}`}
                            initial={{ opacity: 0, scale: 0.94 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.94 }}
                            transition={{ duration: 0.16 }}
                            type="button"
                            disabled={busyId === trip.id}
                            onClick={() => handleTransition(trip.id, action.next)}
                            className="pr-no-recolor px-4 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold hover:brightness-105 disabled:opacity-60"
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
                            ? 'border-zinc-700 bg-[#181820] text-white hover:border-[#D4A017]'
                            : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:bg-[#FAF7F0]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 text-[#D4A017]" />
                        {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBookingPdf(trip, 'partner', trip.passenger_name)}
                        className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/50 text-xs font-semibold hover:brightness-110"
                      >
                        <Download className="w-3.5 h-3.5 text-[#D4A017]" />
                        {tr(lang, 'Trip PDF Invoice', 'ٹرپ پی ڈی ایف بل')}
                      </button>
                      {['confirmed', 'on_the_way', 'arrived', 'started'].includes(trip.status) && (
                        <>
                          <button
                            type="button"
                            disabled={smartRouteBusyId === trip.id}
                            onClick={() => void handleFetchSmartRoute(trip)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors disabled:opacity-50 ${
                              isDark
                                ? 'border-[#D4A017]/50 bg-[#1B170B] text-[#F4C430] hover:bg-[#2A220F]'
                                : 'border-[#D4A017] bg-[#FFFBEB] text-[#0D0D10] hover:bg-amber-100'
                            }`}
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
                        </>
                      )}
                      {trip.booking_mode === 'schedule' && tab !== 'schedule' && (
                        <button
                          type="button"
                          onClick={() => setExpandedCalendarId((prev) => (prev === trip.id ? null : trip.id))}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                            expandedCalendarId === trip.id
                              ? 'bg-[#D4A017] text-[#0D0D10] border-[#D4A017]'
                              : isDark
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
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
                        isDark ? 'bg-[#17140B] border-[#D4A017]/40 text-zinc-200' : 'bg-amber-50/70 border-[#D4A017]/50 text-[#0D0D10]'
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
    </div>
  );
};
