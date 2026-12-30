import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Clock,
  Crosshair,
  Edit2,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Minus,
  Navigation,
  Phone,
  Plus,
  QrCode,
  Route,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Users,
  User as UserIcon,
  Wallet,
  Fuel,
  CarFront,
  ArrowRight,
  Zap,
  Search,
  SlidersHorizontal,
  Star,
  Briefcase,
  CalendarDays,
  CreditCard,
  Home as HomeIcon,
  X,
} from 'lucide-react';
import { ScheduledRideWizard, type ScheduleWizardSubStep } from '../../components/ScheduledRideWizard';
import {
  AnimatedStatusBadge,
  BOOKING_CARD_SPRING,
  resolveBookingStageBucket,
} from '../../components/BookingMotion';
import { LuxuryMonogram, VehicleImage } from '../../components/BrandMark';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { CaptainTierProgressBar } from '../../components/CaptainTierProgressBar';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { StationaryMapPin } from '../../components/StationaryMapPin';
import { markBookingCancelledLocally } from '../../utils/localRideCancel';
import { LocationAutocomplete, reverseGeocodePakistan } from '../../components/LocationAutocomplete';
import { PassengerHomeScreen } from '../../components/PassengerHomeScreen';
import { PassengerRouteBrowserModal, type RouteSeatHandoffSelection } from '../../components/PassengerRouteBrowserModal';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { RidePolicyAgreementModal } from '../../components/RidePolicyAgreementModal';
import { SeatBookingStatusSheet } from '../../components/SeatBookingStatusSheet';
import { ShareTripStatusModal } from '../../components/ShareTripStatusModal';
import { StreetMap } from '../../components/StreetMap';
import { parseRouteSeatTag } from '../../utils/routeSeatMeta';
import { LookingForCaptainFullScreenView } from './LookingForCaptainFullScreenView';
import { DEFAULT_PUBLIC_CONFIG } from '../../config/defaultConfig';
import { useFirebase } from '../../contexts/FirebaseContext';
import { isValidPakistanMapPoint } from '../../utils/pakistanGeo';
import { sanitizeUserFacingError } from '../../utils/friendlyError';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr, trBookingStatus, trDay, trService } from '../../i18n/translations';
import type {
  Booking,
  DemandMapData,
  DriverRoute,
  FleetCategory,
  Language,
  MapPoint,
  PublicConfig,
  PublicDriverQrBio,
  RouteResult,
  SeatGender,
  ServiceType,
} from '../../types';
import {
  ApiRequestError,
  apiRequest,
  buildApiUrl,
  getRoleToken,
  isBackendOfflineError,
  isExpressBackendKnownOffline,
  isLocalOnlySessionToken,
  isNotFoundOrOfflineError,
  isSessionRejectedError,
  refreshSessionTokenFromFirebase,
} from '../../utils/api';
import {
  getCurrentGpsPosition,
  matchFleetCategory,
  reverseGeocodeCoordinates,
  type AiUiActionDetail,
  type VoicePreparedRideDraft,
} from '../../utils/voiceAgentActions';
import {
  buildBookingWhatsAppUrl,
  extractShortAreaName,
  extractValidGpsCoord,
  formatShortcutDaysRange,
  formatSimpleTimeRange,
  getGoogleMapsPinUrl,
  getGoogleMapsRouteUrl,
  getScheduledWindowInfo,
  isBookingActiveOnDashboard,
  OFFICIAL_WHATSAPP_DISPLAY,
  triggerExternalUrl,
} from '../../utils/bookingExpiry';
import { isActiveBookingStatus, isPendingBookingStatus } from './PassengerSecondaryViews';
import { enableInAppNotifications } from '../../utils/permissions';
import {
  computeSeatFareMultiplier,
  getFleetCategoryShortLabel,
  isPickAndDropOnlyLargeVehicle,
  normalizeFleetCategoryId,
  resolveInstantVehicleCommissionPct,
} from '../../utils/fleetCategory';
import { fetchRoadRoute } from '../../utils/roadRoute';
import {
  calculateGoNowEstimate,
  getGoNowMinFareFloor,
  getGoNowOfferBounds,
  getGoNowRatePerKm,
} from '../../utils/instantFarePricing';
import {
  calculateMonthlyScheduleFare,
  getMonthlyOfferMinFare,
  getMonthlyScheduleMinFloorPkr,
  PICK_AND_DROP_MIN_MONTHLY_FARE_PKR,
} from '../../utils/scheduledFarePricing';
import { shareBookingPdf } from '../../utils/pdfGenerator';

const getLocalPassengerBookingsKey = (userId?: string) => `pr_local_bookings_passenger_${userId || 'guest'}`;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isRawCoordsLabel(val?: string | null): boolean {
  return Boolean(val && /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(val.trim()));
}



interface PassengerBookingFlowProps {
  lang: Language;
  config: PublicConfig | null;
  bookings: Booking[];
  demandData?: DemandMapData | null;
  passengerId?: string;
  passengerName: string;
  passengerPhone?: string;
  isAuthenticated?: boolean;
  onRequireAuth?: () => void;
  livePartnerLocations: Record<string, { lat: number; lng: number }>;
  passengerLiveLocation?: { lat: number; lng: number } | null;
  qrDriverBio?: PublicDriverQrBio | null;
  qrLoading?: boolean;
  onClearQrDriver?: () => void;
  onRefreshBookings: () => Promise<void>;
  onBookingCreated?: (booking: Booking) => void;
  onFullScreenChange?: (isFullScreen: boolean) => void;
  onGoToBookings: (tab?: 'pending' | 'active' | 'completed') => void;
}

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type BookingStep = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

function getNumberedSteps(lang: Language, mode: 'go_now' | 'schedule'): Array<{ step: BookingStep; title: string; short: string }> {
  if (mode === 'go_now') {
    return [
      { step: 1, title: tr(lang, 'Select pickup', 'پِک اپ مقام منتخب کریں'), short: tr(lang, 'Pickup', 'پِک اپ') },
      { step: 2, title: tr(lang, 'Select drop-off', 'ڈراپ آف مقام منتخب کریں'), short: tr(lang, 'Drop-off', 'ڈراپ آف') },
      { step: 5, title: tr(lang, 'Choose vehicle', 'گاڑی منتخب کریں'), short: tr(lang, 'Fleet', 'گاڑی') },
      { step: 7, title: tr(lang, 'Live search', 'تلاش جاری'), short: tr(lang, 'Live', 'لائیو') },
    ];
  }
  return [
    { step: 1, title: tr(lang, 'Select pickup', 'پِک اپ مقام منتخب کریں'), short: tr(lang, 'Pickup', 'پِک اپ') },
    { step: 2, title: tr(lang, 'Select drop-off', 'ڈراپ آف مقام منتخب کریں'), short: tr(lang, 'Drop-off', 'ڈراپ آف') },
    { step: 3, title: tr(lang, 'Pickup & drop-off time', 'پِک اپ اور ڈراپ آف کا وقت'), short: tr(lang, 'Time', 'وقت') },
    { step: 4, title: tr(lang, 'Date, package & days', 'تاریخ، پیکیج اور سفر کے دن'), short: tr(lang, 'Days', 'دن') },
    { step: 5, title: tr(lang, 'Choose fleet vehicle', 'گاڑی کی کیٹیگری منتخب کریں'), short: tr(lang, 'Fleet', 'گاڑی') },
    { step: 6, title: tr(lang, 'Billing & confirmation', 'بلنگ اور بُکنگ تصدیق'), short: tr(lang, 'Billing', 'بلنگ') },
  ];
}

const PASSENGER_FLOW_STORAGE_KEY = 'pr_passenger_flow_state';

interface PersistedPassengerFlowState {
  bookingMode?: 'go_now' | 'schedule';
  serviceType?: ServiceType;
  currentStep?: BookingStep;
  pickup?: MapPoint | null;
  dropoff?: MapPoint | null;
  pickupTime?: string;
  dropoffTime?: string;
  selectedPackageDays?: number;
  travelDays?: string[];
  passengersCount?: number;
  returnJourney?: boolean;
  selectedVehicleId?: string;
}

function readPersistedPassengerFlow(): PersistedPassengerFlowState | null {
  try {
    const raw =
      sessionStorage.getItem(PASSENGER_FLOW_STORAGE_KEY) ||
      localStorage.getItem(PASSENGER_FLOW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedPassengerFlowState;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export const PassengerBookingFlow: React.FC<PassengerBookingFlowProps> = ({
  lang,
  config,
  bookings,
  demandData = null,
  passengerId,
  passengerName,
  passengerPhone = '',
  isAuthenticated = true,
  onRequireAuth,
  livePartnerLocations,
  passengerLiveLocation = null,
  qrDriverBio = null,
  qrLoading = false,
  onClearQrDriver,
  onRefreshBookings,
  onBookingCreated,
  onFullScreenChange,
  onGoToBookings,
}) => {
  const {
    firebaseUser,
    ensureFirebaseCloudSession,
    driverRoutes,
    onlinePartners: firestoreOnlinePartners,
    syncBookingSummary,
    publishAvailableRide,
    cancelAvailableRideInFirestore,
    boostAvailableRideFareInFirestore,
    submitAvailableRideRatingInFirestore,
  } = useFirebase();
  const { isDark, passengerHomeStyle, uiControls } = useTheme();
  const hasFixedTopHeader = passengerHomeStyle !== 'lite';

  // Initialize booking mode & service type (supports direct launch from home poster buttons & refresh restore)
  const [bookingMode, setBookingMode] = useState<'go_now' | 'schedule'>(() => {
    try {
      const initService = sessionStorage.getItem('pr_initial_service');
      const initMode = sessionStorage.getItem('pr_initial_mode');
      if (initService || initMode) {
        return initMode === 'go_now' ? 'go_now' : 'schedule';
      }
      const persisted = readPersistedPassengerFlow();
      if (persisted?.bookingMode === 'go_now' || persisted?.bookingMode === 'schedule') {
        return persisted.bookingMode;
      }
    } catch {
      // ignore
    }
    return 'schedule';
  });

  const [serviceType, setServiceType] = useState<ServiceType>(() => {
    try {
      const saved = sessionStorage.getItem('pr_initial_service');
      if (saved) return saved as ServiceType;
      const persisted = readPersistedPassengerFlow();
      if (persisted?.serviceType) return persisted.serviceType;
    } catch {
      // ignore
    }
    return 'pick_and_drop';
  });

  // 0 = Service Selector Home Screen (Instant Booking, Pick & Drop, Ride Sharing, Fuel Sharing)
  // If user came from a specific button on welcome/website page, jump straight to Step 1!
  const [currentStep, setCurrentStep] = useState<BookingStep>(() => {
    try {
      const saved = sessionStorage.getItem('pr_initial_service');
      if (saved) {
        return 1;
      }
      const persisted = readPersistedPassengerFlow();
      const step = persisted?.currentStep;
      if (typeof step === 'number' && step >= 1 && step <= 6) {
        if (step >= 3 && !isValidPakistanMapPoint(persisted?.dropoff)) {
          return 2;
        }
        return step as BookingStep;
      }
    } catch {}
    return 0;
  });

  // Step 1: Pickup
  const [pickup, setPickup] = useState<MapPoint | null>(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (persisted?.pickup && isValidPakistanMapPoint(persisted.pickup)) {
          return persisted.pickup;
        }
      }
    } catch {}
    return {
      label: 'Faizabad Interchange, Islamabad / Rawalpindi',
      lat: 33.664963,
      lng: 73.087013,
    };
  });

  // Step 2: Drop-off
  const [dropoff, setDropoff] = useState<MapPoint | null>(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (persisted?.dropoff && isValidPakistanMapPoint(persisted.dropoff)) {
          return persisted.dropoff;
        }
      }
    } catch {}
    return null;
  });

  // Routing State (computed dynamically once drop-off pin is placed)
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [activeNavMetrics, setActiveNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);

  // Step 3: Time Selection (full-screen guided watch -> calendar -> days wizard)
  const [pickupTime, setPickupTime] = useState(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (persisted?.pickupTime) return persisted.pickupTime;
      }
    } catch {}
    return '09:00 AM';
  });
  const [dropoffTime, setDropoffTime] = useState(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (persisted?.dropoffTime) return persisted.dropoffTime;
      }
    } catch {}
    return '06:00 PM';
  });

  // Step 4: Date, Package, Travel Days & Passengers
  const [startDate, setStartDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [selectedPackageDays, setSelectedPackageDays] = useState<number>(() => {
    try {
      const pkgDays = Number(sessionStorage.getItem('pr_initial_package_days') || '');
      if (pkgDays === 22 || pkgDays === 26) return pkgDays;
      const persisted = readPersistedPassengerFlow();
      if (persisted?.selectedPackageDays === 26) return 26;
      return 22;
    } catch {
      return 22;
    }
  });
  const [travelDays, setTravelDays] = useState<string[]>(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (Array.isArray(persisted?.travelDays) && persisted.travelDays.length > 0) {
          return persisted.travelDays;
        }
      }
    } catch {}
    return selectedPackageDays === 26
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  });
  const [passengersCount, setPassengersCount] = useState<number>(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (typeof persisted?.passengersCount === 'number' && persisted.passengersCount >= 1) {
          return persisted.passengersCount;
        }
      }
    } catch {}
    return 1;
  });
  const [returnJourney, setReturnJourney] = useState<boolean>(() => {
    try {
      if (!sessionStorage.getItem('pr_initial_service')) {
        const persisted = readPersistedPassengerFlow();
        if (typeof persisted?.returnJourney === 'boolean') return persisted.returnJourney;
      }
    } catch {}
    return true;
  });

  // Step 5: Fleet Vehicle Selection
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(() => {
    try {
      const savedVeh = sessionStorage.getItem('pr_initial_vehicle');
      if (savedVeh) return savedVeh;
      const persisted = readPersistedPassengerFlow();
      if (persisted?.selectedVehicleId) return persisted.selectedVehicleId;
      return 'fleet-economy';
    } catch {
      return 'fleet-economy';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.removeItem('pr_initial_service');
      sessionStorage.removeItem('pr_initial_mode');
      sessionStorage.removeItem('pr_initial_package_days');
      sessionStorage.removeItem('pr_initial_vehicle');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      const stepToPersist: BookingStep = currentStep === 7 ? 0 : currentStep;
      const payload: PersistedPassengerFlowState = {
        bookingMode,
        serviceType,
        currentStep: stepToPersist,
        pickup: isValidPakistanMapPoint(pickup) ? pickup : null,
        dropoff: isValidPakistanMapPoint(dropoff) ? dropoff : null,
        pickupTime,
        dropoffTime,
        selectedPackageDays,
        travelDays,
        passengersCount,
        returnJourney,
        selectedVehicleId,
      };
      const serialized = JSON.stringify(payload);
      sessionStorage.setItem(PASSENGER_FLOW_STORAGE_KEY, serialized);
      localStorage.setItem(PASSENGER_FLOW_STORAGE_KEY, serialized);
    } catch {
      // ignore storage quota errors
    }
  }, [
    bookingMode,
    serviceType,
    currentStep,
    pickup,
    dropoff,
    pickupTime,
    dropoffTime,
    selectedPackageDays,
    travelDays,
    passengersCount,
    returnJourney,
    selectedVehicleId,
  ]);
  const [expandedRateCardId, setExpandedRateCardId] = useState<string | null>(null);
  const [step5SummaryCollapsed, setStep5SummaryCollapsed] = useState<boolean>(false);
  const step5VehicleCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [nearbyDriversFallback, setNearbyDriversFallback] = useState<
    Array<{
      id: string;
      name: string;
      vehicle: string;
      vehicleCategoryId: string;
      lat: number;
      lng: number;
    }>
  >([]);

  useEffect(() => {
    if (isExpressBackendKnownOffline()) return;
    let active = true;
    apiRequest<{
      drivers?: Array<{
        id: string;
        name: string;
        vehicle: string;
        vehicleCategoryId: string;
        lat: number;
        lng: number;
      }>;
    }>('/api/drivers/nearby', { timeoutMs: 3500 })
      .then((res) => {
        if (active && Array.isArray(res?.drivers)) {
          setNearbyDriversFallback(res.drivers);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const bookingPartnerMarkers = useMemo(() => {
    const cloudList = (firestoreOnlinePartners || [])
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => ({
        id: p.uid,
        name: p.displayName || 'Captain',
        lat: Number(p.lat),
        lng: Number(p.lng),
        vehicleCategoryId: p.vehicleCategoryId || 'fleet-economy',
        vehicle: p.vehicleName || 'Verified Vehicle',
      }));
    if (cloudList.length > 0) return cloudList.slice(0, 14);
    return nearbyDriversFallback
      .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng))
      .slice(0, 14)
      .map((d) => ({
        id: d.id,
        name: d.name || 'Captain',
        lat: Number(d.lat),
        lng: Number(d.lng),
        vehicleCategoryId: d.vehicleCategoryId || 'fleet-economy',
        vehicle: d.vehicle || 'Verified Vehicle',
      }));
  }, [firestoreOnlinePartners, nearbyDriversFallback]);

  // Step 6: Billing & Confirmation + Final Review Modal
  const [offeredFare, setOfferedFare] = useState<number>(20240);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'wallet' | 'jazzcash_easypaisa'>('cash');
  const [notes, setNotes] = useState('');
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [pendingScheduleConfirm, setPendingScheduleConfirm] = useState<{ viaWhatsApp: boolean } | null>(null);
  const [reviewPaymentDropdownOpen, setReviewPaymentDropdownOpen] = useState(false);
  const [scheduleSubStep, setScheduleSubStep] = useState<ScheduleWizardSubStep>('days');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Step 7: Confirmed Receipt
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);
  const [lastWhatsAppUrl, setLastWhatsAppUrl] = useState<string | null>(null);
  const [cancelModalBooking, setCancelModalBooking] = useState<Booking | null>(null);
  const [cancellingTrackingId, setCancellingTrackingId] = useState<string | null>(null);
  const [homeResetNonce, setHomeResetNonce] = useState<number>(0);
  const [routeBrowserOpen, setRouteBrowserOpen] = useState(false);
  const [routeBrowserInitialId, setRouteBrowserInitialId] = useState<string | null>(null);
  const [matchingRoutesCount, setMatchingRoutesCount] = useState<number | null>(null);
  const [checkingMatchingRoutes, setCheckingMatchingRoutes] = useState(false);
  const [selectedRouteSeatContext, setSelectedRouteSeatContext] = useState<{
    routeId: string;
    routeTitle: string;
    partnerId: string;
    partnerName: string;
    vehicleName: string;
    seatNumbers: number[];
    gender: SeatGender;
    tripDirection?: 'morning' | 'return' | 'both';
    bookingPackageType?: 'daily' | 'monthly';
    packageDays?: number;
    baseTotalFarePkr?: number;
    lockedServiceType?: ServiceType;
  } | null>(null);
  const appliedQrIdRef = useRef<string | null>(null);

  useEffect(() => {
    const handleOpenRoutesEvent = () => {
      setViewActiveTripTab(false);
      setConfirmedBooking(null);
      setBookingMode('schedule');
      setRouteBrowserInitialId(null);
      setRouteBrowserOpen(true);
    };
    window.addEventListener('pr:open-driver-routes', handleOpenRoutesEvent);
    return () => {
      window.removeEventListener('pr:open-driver-routes', handleOpenRoutesEvent);
    };
  }, []);

  const lockedQrVehicleCategoryId = useMemo(() => {
    if (!qrDriverBio) return null;
    return (
      normalizeFleetCategoryId(qrDriverBio.vehicle_category_id, qrDriverBio.vehicle_name) ||
      qrDriverBio.vehicle_category_id ||
      'fleet-economy'
    );
  }, [qrDriverBio]);

  useEffect(() => {
    if (!qrDriverBio) {
      appliedQrIdRef.current = null;
      return;
    }
    if (appliedQrIdRef.current === qrDriverBio.id) return;
    appliedQrIdRef.current = qrDriverBio.id;

    setViewActiveTripTab(false);
    setConfirmedBooking(null);
    setShowReviewModal(false);
    setBookingMode('go_now');
    setServiceType('pick_and_drop');
    setPassengersCount(1);
    setDropoff(null);
    setRoute(null);
    if (lockedQrVehicleCategoryId) {
      setSelectedVehicleId(lockedQrVehicleCategoryId);
    }
    setCurrentStep(2);

    // Capture current GPS pickup automatically where the passenger scanned the car's QR sticker
    void (async () => {
      try {
        const gps = await getCurrentGpsPosition(passengerLiveLocation);
        if (!gps || userTouchedPickupRef.current) return;
        setPickup({ label: '', lat: gps.lat, lng: gps.lng });
        const area = await reverseGeocodeCoordinates(gps.lat, gps.lng);
        if (!userTouchedPickupRef.current) {
          setPickup({
            label: area || `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`,
            lat: gps.lat,
            lng: gps.lng,
          });
        }
      } catch {
        // Fallback keeps default Islamabad pickup editable on Step 1
      }
    })();
  }, [qrDriverBio, lockedQrVehicleCategoryId, passengerLiveLocation]);

  const resetWizardInputs = (mode: 'go_now' | 'schedule', pkgDays = 22) => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    setDropoff(null);
    setRoute(null);
    setPickupTime(mode === 'schedule' ? '09:00 AM' : '');
    setDropoffTime(mode === 'schedule' ? '06:00 PM' : '');
    setStartDate(todayIso);
    setSelectedPackageDays(pkgDays);
    setTravelDays(pkgDays === 26 ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPassengersCount(1);
    setReturnJourney(true);
    setNotes('');
    setSelectedRouteSeatContext(null);
    setShowReviewModal(false);
    setReviewPaymentDropdownOpen(false);
    setScheduleSubStep('days');
    setSubmitError(null);
    setPredictiveRoute(null);
    setDynamicPricing(null);
    setHomeResetNonce((n) => n + 1);
  };

  const handleCancelDraftAndGoHome = () => {
    setCancelModalBooking(null);
    setTrackedBookingId(null);
    setConfirmedBooking(null);
    setViewActiveTripTab(false);
    resetWizardInputs(bookingMode);
    setCurrentStep(0);
    toast.info(tr(lang, 'Booking cancelled — returned to Home.', 'بُکنگ منسوخ کر دی گئی — ہوم اسکرین پر واپس آ گئے۔'));
  };

  // Secondary Active Trip Drawer State
  const [shareModalBooking, setShareModalBooking] = useState<Booking | null>(null);
  const [invoiceModalBooking, setInvoiceModalBooking] = useState<Booking | null>(null);
  const [viewActiveTripTab, setViewActiveTripTab] = useState(false);

  // Authoritative Schedule Ride trigger (works from Pro Express Map menu, Classic/Lite menus, or when switching back from another tab)
  const openScheduleWizardRef = useRef<() => void>(() => {});
  openScheduleWizardRef.current = () => {
    try {
      sessionStorage.removeItem('pr_pending_schedule_ride');
    } catch {
      // ignore
    }
    setRouteBrowserOpen(false);
    setViewActiveTripTab(false);
    setConfirmedBooking(null);
    setTrackedBookingId(null);
    setBookingMode('schedule');
    setServiceType('pick_and_drop');
    resetWizardInputs('schedule', 22);
    if (pickup && pickup.label) {
      setCurrentStep(2);
    } else {
      setCurrentStep(1);
    }
  };

  useEffect(() => {
    const onOpenSchedule = () => openScheduleWizardRef.current();
    window.addEventListener('pr:open-monthly-schedule', onOpenSchedule);
    try {
      if (sessionStorage.getItem('pr_pending_schedule_ride') === '1') {
        openScheduleWizardRef.current();
      }
    } catch {
      // ignore
    }
    return () => {
      window.removeEventListener('pr:open-monthly-schedule', onOpenSchedule);
    };
  }, []);

  // Number Masking & In-App Comm Modal + 4-Pillar AI States (Pillars 1, 2, 3)
  const [secureCommTarget, setSecureCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
  } | null>(null);
  const [predictiveRoute, setPredictiveRoute] = useState<{
    recommendedCorridor: string;
    alternateCorridor: string;
    congestionScore: number;
    estimatedTimeSavedMin: number;
    fuelEfficiencyGainPct: number;
    advisorySummary: string;
  } | null>(null);
  const [predictiveLoading, setPredictiveLoading] = useState(false);
  const [safetyChecking, setSafetyChecking] = useState(false);
  const [safetyFeedback, setSafetyFeedback] = useState<{ status: string; message: string } | null>(null);
  const [dynamicPricing, setDynamicPricing] = useState<{
    multiplier: number;
    demandLevel: string;
    recommendedFarePkr: number;
    liveSupplyCount?: number;
    liveDemandCount?: number;
    rationale: string;
  } | null>(null);
  const [dynamicPricingLoading, setDynamicPricingLoading] = useState(false);

  useEffect(() => {
    const onIncomingCall = (ev: Event) => {
      const detail = (ev as CustomEvent<IncomingCallPayload>).detail;
      if (!detail?.bookingId) return;
      const match = (bookings || []).find((b) => b.id === detail.bookingId);
      if (match) {
        setSecureCommTarget({ booking: match, tab: 'call', incomingOffer: detail });
      }
    };
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    return () => window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
  }, [bookings]);

  const pendingAiOfferFareRef = useRef<number | null>(null);
  const aiActionHandlerRef = useRef<((detail: AiUiActionDetail) => void) | null>(null);

  useEffect(() => {
    const onVoicePrepare = (ev: Event) => {
      const draft = (ev as CustomEvent<VoicePreparedRideDraft>).detail;
      if (!draft) return;
      if (!isValidPakistanMapPoint(draft.pickup) || !isValidPakistanMapPoint(draft.dropoff)) return;
      userTouchedPickupRef.current = true;
      userTouchedDropoffRef.current = true;
      setViewActiveTripTab(false);
      setConfirmedBooking(null);
      setBookingMode(draft.bookingMode);
      setServiceType(draft.serviceType);
      setPickup(draft.pickup);
      setDropoff(draft.dropoff);
      setRoute(draft.route);
      setSelectedVehicleId(draft.vehicleCategoryId);
      const rawCustomFare = Number(draft.proposedFarePkr || draft.estimatedFarePkr);
      const draftMinFloor =
        Number(draft.minFloorPkr) > 0
          ? Number(draft.minFloorPkr)
          : getMonthlyScheduleMinFloorPkr(
              draft.serviceType,
              false,
              { id: draft.vehicleCategoryId, name: draft.vehicleCategoryName },
              config?.uiControls?.monthlyPickDropMinLocks
            );
      const safeCustomFare =
        draft.bookingMode === 'schedule' && draft.serviceType === 'pick_and_drop'
          ? Math.max(draftMinFloor, rawCustomFare || draftMinFloor)
          : rawCustomFare;
      pendingAiOfferFareRef.current = safeCustomFare > 0 ? safeCustomFare : null;
      setOfferedFare(safeCustomFare > 0 ? safeCustomFare : draft.estimatedFarePkr);
      setStartDate(new Date().toISOString().slice(0, 10));
      setPickupTime(draft.pickupTime || '09:00 AM');
      setDropoffTime(draft.dropoffTime || '05:00 PM');
      if (draft.bookingMode === 'go_now') {
        setPassengersCount(1);
        setCurrentStep(5);
      } else {
        setSelectedPackageDays(draft.packageDays || 22);
        setReturnJourney(draft.returnJourney);
        setPassengersCount(draft.seatsRequested || 1);
        setCurrentStep(6);
      }
      if (draft.openReviewModal !== false && !draft.autoSubmit) {
        window.setTimeout(() => {
          setSubmitError(null);
          setShowReviewModal(true);
        }, 90);
      }
    };
    const onVoiceCreated = (ev: Event) => {
      const booking = (ev as CustomEvent<Booking>).detail;
      if (!booking) return;
      pendingAiOfferFareRef.current = null;
      setShowReviewModal(false);
      setViewActiveTripTab(false);
      setConfirmedBooking(booking);
      setCurrentStep(7);
    };
    const onAiUiAction = (ev: Event) => {
      const detail = (ev as CustomEvent<AiUiActionDetail>).detail;
      if (!detail?.action) return;
      aiActionHandlerRef.current?.(detail);
    };
    window.addEventListener('pr:voice-prepare-ride', onVoicePrepare);
    window.addEventListener('pr:voice-booking-created', onVoiceCreated);
    window.addEventListener('pr:ai-ui-action', onAiUiAction);
    return () => {
      window.removeEventListener('pr:voice-prepare-ride', onVoicePrepare);
      window.removeEventListener('pr:voice-booking-created', onVoiceCreated);
      window.removeEventListener('pr:ai-ui-action', onAiUiAction);
    };
  }, []);

  const handleRunPredictiveRoute = async (
    pLabel: string,
    dLabel: string,
    distKm: number,
    durMin: number
  ) => {
    if (!pLabel || !dLabel || predictiveLoading) return;
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    setPredictiveLoading(true);
    try {
      const res = await apiRequest<any>('/api/ai/predictive-route', {
        method: 'POST',
        role: 'passenger',
        body: {
          city: 'Islamabad / Rawalpindi',
          pickupLabel: pLabel,
          dropoffLabel: dLabel,
          distanceKm: distKm,
          durationMin: durMin,
          lang,
        },
      });
      setPredictiveRoute(res);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Predictive route analysis unavailable.', 'پریڈکٹیو روٹ دستیاب نہیں ہے۔'));
    } finally {
      setPredictiveLoading(false);
    }
  };

  const handleRunDynamicPricing = async (baseFare: number, vName: string) => {
    if (dynamicPricingLoading) return;
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    setDynamicPricingLoading(true);
    try {
      const res = await apiRequest<any>('/api/ai/dynamic-pricing', {
        method: 'POST',
        role: 'passenger',
        body: {
          city: 'Islamabad / Rawalpindi',
          serviceType,
          vehicleName: vName,
          baseFarePkr: baseFare,
          weatherCondition: 'clear',
          lang,
        },
      });
      setDynamicPricing(res);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Dynamic pricing check failed.', 'ڈائنامک پرائسنگ دستیاب نہیں ہے۔'));
    } finally {
      setDynamicPricingLoading(false);
    }
  };

  const handleTriggerSafetyShield = async (bId: string, lat?: number, lng?: number) => {
    if (safetyChecking) return;
    setSafetyChecking(true);
    try {
      const res = await apiRequest<{ status?: string; actionRequired?: string; recommendedResponse?: string }>(
        '/api/ai/safety-monitor',
        {
          method: 'POST',
          role: 'passenger',
          body: {
            bookingId: bId,
            eventType: 'sos',
            city: 'Islamabad / Rawalpindi',
            lat,
            lng,
            notes: 'Passenger pressed Safety Shield SOS on active tracking map.',
            lang,
          },
        }
      );
      const msg =
        res?.recommendedResponse ||
        res?.actionRequired ||
        tr(lang, 'Safety Alert dispatched to Admin Command Center.', 'حفاظتی الرٹ ایڈمن کنٹرول سینٹر کو بھیج دیا گیا۔');
      setSafetyFeedback({ status: res?.status || 'warning', message: msg });
      toast.warning(msg);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Safety monitor check failed.', 'سیفٹی مانیٹر سے رابطہ نہیں ہو سکا۔'));
    } finally {
      setSafetyChecking(false);
    }
  };

  // End-of-Ride Rating Modal + Transition Tracking
  const [completionRatingBooking, setCompletionRatingBooking] = useState<Booking | null>(null);
  const [completionRatingStars, setCompletionRatingStars] = useState<number>(5);
  const [completionRatingComment, setCompletionRatingComment] = useState<string>('');
  const [submittingCompletionRating, setSubmittingCompletionRating] = useState(false);
  const prevBookingStatusesRef = useRef<Record<string, string>>({});
  const promptedRatingIdsRef = useRef<Set<string>>(new Set());

  // Real-time drag-to-pin geocode state
  const [resolvingAddress, setResolvingAddress] = useState<'pickup' | 'dropoff' | null>(null);
  const [isMapPinMoving, setIsMapPinMoving] = useState(false);
  const geocodeTimersRef = useRef<{ pickup: number | null; dropoff: number | null }>({
    pickup: null,
    dropoff: null,
  });
  const geocodeSeqRef = useRef<{ pickup: number; dropoff: number }>({ pickup: 0, dropoff: 0 });
  const userTouchedPickupRef = useRef(Boolean(dropoff));
  const userTouchedDropoffRef = useRef(Boolean(dropoff));

  useEffect(() => {
    return () => {
      if (geocodeTimersRef.current.pickup) {
        window.clearTimeout(geocodeTimersRef.current.pickup);
      }
      if (geocodeTimersRef.current.dropoff) {
        window.clearTimeout(geocodeTimersRef.current.dropoff);
      }
    };
  }, []);

  // Only silently capture current GPS if permission was ALREADY granted by user previously
  // (Zero unprompted permission dialogs on initial screen render)
  useEffect(() => {
    if (!navigator.geolocation) return;
    if (typeof navigator.permissions?.query === 'function') {
      navigator.permissions.query({ name: 'geolocation' }).then((status) => {
        if (status.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            async (pos) => {
              if (userTouchedPickupRef.current) return;
              const lat = pos.coords.latitude;
              const lng = pos.coords.longitude;
              const seq = ++geocodeSeqRef.current.pickup;
              setPickup({ label: '', lat, lng });
              setResolvingAddress('pickup');
              try {
                const resolved = await reverseGeocodePakistan(lat, lng);
                if (!userTouchedPickupRef.current && geocodeSeqRef.current.pickup === seq) {
                  const cleanLabel =
                    resolved && !isRawCoordsLabel(resolved)
                      ? resolved
                      : tr(lang, 'Selected Pickup Pin', 'منتخب شدہ پِک اپ مقام');
                  setPickup((curr) =>
                    curr ? { ...curr, label: cleanLabel } : { label: cleanLabel, lat, lng }
                  );
                }
              } finally {
                setResolvingAddress((curr) => (curr === 'pickup' ? null : curr));
              }
            },
            () => {
              // Ignore silently if failed
            },
            { enableHighAccuracy: true, timeout: 7000 }
          );
        }
      }).catch(() => {});
    }
  }, [lang]);

  const handleLiveMapCenterChange = (target: 'pickup' | 'dropoff', lat: number, lng: number) => {
    pendingAiOfferFareRef.current = null;
    const seq = ++geocodeSeqRef.current[target];
    if (target === 'pickup') {
      userTouchedPickupRef.current = true;
      setPickup({ label: '', lat, lng });
    } else {
      userTouchedDropoffRef.current = true;
      setDropoff({ label: '', lat, lng });
    }
    setResolvingAddress(target);
    if (geocodeTimersRef.current[target]) {
      window.clearTimeout(geocodeTimersRef.current[target]!);
    }
    geocodeTimersRef.current[target] = window.setTimeout(async () => {
      try {
        const resolved = await reverseGeocodePakistan(lat, lng);
        if (geocodeSeqRef.current[target] !== seq) return;
        const cleanLabel =
          resolved && !isRawCoordsLabel(resolved)
            ? resolved
            : target === 'pickup'
            ? tr(lang, 'Selected Pickup Pin', 'منتخب شدہ پِک اپ مقام')
            : tr(lang, 'Selected Drop-off Pin', 'منتخب شدہ ڈراپ آف مقام');
        if (target === 'pickup') {
          setPickup((curr) =>
            curr ? { ...curr, label: cleanLabel } : { label: cleanLabel, lat, lng }
          );
        } else {
          setDropoff((curr) =>
            curr ? { ...curr, label: cleanLabel } : { label: cleanLabel, lat, lng }
          );
        }
      } finally {
        if (geocodeSeqRef.current[target] === seq) {
          setResolvingAddress((curr) => (curr === target ? null : curr));
        }
      }
    }, 220);
  };

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);
  const [trackedBookingId, setTrackedBookingId] = useState<string | null>(null);

  // Only Active or Pending non-expired rides appear on the main passenger dashboard
  const dashboardBookings = useMemo(() => {
    const safeList = Array.isArray(bookings) ? bookings : [];
    const seen = new Set<string>();
    const active: Booking[] = [];
    const pending: Booking[] = [];
    for (const b of safeList) {
      if (!b?.id || seen.has(b.id)) continue;
      seen.add(b.id);
      if (!isBookingActiveOnDashboard(b, nowMs)) continue;
      if (isActiveBookingStatus(b.status)) {
        active.push(b);
      } else if (isPendingBookingStatus(b.status)) {
        pending.push(b);
      }
    }
    return [...active, ...pending];
  }, [bookings, nowMs]);

  // Active ongoing or selected dashboard booking (strictly excluding completed/cancelled/expired)
  const activeBooking = useMemo(
    () =>
      (trackedBookingId && dashboardBookings.find((b) => b.id === trackedBookingId)) ||
      dashboardBookings.find((b) => isActiveBookingStatus(b.status)) ||
      dashboardBookings[0] ||
      null,
    [dashboardBookings, trackedBookingId]
  );

  // When live tracking panel is open for a specific ride, keep tracking that exact ride
  // even when it transitions to 'completed' or 'cancelled' instead of jumping to an older pending ride
  const trackedTripBooking = useMemo(() => {
    if (!viewActiveTripTab) return null;
    const safeList = Array.isArray(bookings) ? bookings : [];
    if (trackedBookingId) {
      const exact = safeList.find((b) => b.id === trackedBookingId);
      if (exact) return exact;
    }
    return activeBooking;
  }, [viewActiveTripTab, bookings, trackedBookingId, activeBooking]);

  // Live non-duplicate pending/new request counters per category (only non-expired pending rides)
  const categoryPendingCounts = useMemo(() => {
    const counts = { instant: 0, pick_and_drop: 0, ride_sharing: 0, fuel_sharing: 0 };
    for (const b of dashboardBookings) {
      if (!isPendingBookingStatus(b.status)) continue;
      if (b.booking_mode === 'go_now') {
        counts.instant += 1;
      } else if (b.service_type === 'pick_and_drop') {
        counts.pick_and_drop += 1;
      } else if (b.service_type === 'ride_sharing') {
        counts.ride_sharing += 1;
      } else if (b.service_type === 'fuel_sharing') {
        counts.fuel_sharing += 1;
      }
    }
    return counts;
  }, [dashboardBookings]);

  // Compute road route whenever pickup or dropoff coordinates change
  useEffect(() => {
    if (!pickup || !dropoff) {
      setRoute(null);
      return;
    }
    // Immediate Haversine estimate so distance never stays blank while live road routing resolves
    const straightInit = haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
    const roadEstKm = Math.max(1, Math.round(straightInit * 1.25 * 10) / 10);
    setRoute((prev) => ({
      distanceKm: roadEstKm,
      durationMin: Math.max(4, Math.round(roadEstKm * 1.8)),
      coordinates:
        prev?.coordinates && prev.coordinates.length >= 2
          ? prev.coordinates
          : [
              [pickup.lat, pickup.lng],
              [dropoff.lat, dropoff.lng],
            ],
    }));

    let cancelled = false;
    (async () => {
      setRouteLoading(true);
      try {
        const res = await fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
        if (!cancelled && res?.distanceKm) {
          setRoute(res);
          return;
        }
      } catch {
        // Fallback to Haversine road estimate when backend route proxy is offline
      }

      if (!cancelled) {
        const straight = haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
        const roadKm = Math.max(1, Math.round(straight * 1.25 * 10) / 10);
        const estMin = Math.max(4, Math.round(roadKm * 1.8));
        setRoute({
          distanceKm: roadKm,
          durationMin: estMin,
          coordinates: [
            [pickup.lat, pickup.lng],
            [dropoff.lat, dropoff.lng],
          ],
        });
      }
    })().finally(() => {
      if (!cancelled) setRouteLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  const calculateHaversineDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  };

  // Dynamic rate resolver per fleet vehicle
  const calculateVehiclePrice = (v: FleetCategory) => {
    const directDist =
      pickup && dropoff
        ? Math.max(1, Math.round(calculateHaversineDistanceKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng) * 1.25 * 10) / 10)
        : 3.5;
    const dist = route?.distanceKm && route.distanceKm > 0 ? route.distanceKm : directDist;

    // 1. INSTANT BOOKING (Entire vehicle, single point-to-point trip, shared floor-locked calculation)
    if (bookingMode === 'go_now') {
      const totalKm = Math.round(dist * 10) / 10;
      const ratePerKm = getGoNowRatePerKm(v, totalKm);
      const calculatedTotal = calculateGoNowEstimate(v, totalKm);

      return {
        ratePerKm,
        totalKm,
        totalPrice: calculatedTotal,
        rawTotalPrice: calculatedTotal,
        singleSeatTotal: calculatedTotal,
        rawSeatsTotal: calculatedTotal,
        discountSavings: 0,
        minFloorPkr: getGoNowMinFareFloor(v),
        minFloorApplied: false,
        seatPricing: { seats: 1, multiplier: 1, discountPct: 0 },
      };
    }

    // 2. SCHEDULED / MONTHLY PACKAGES (Per-vehicle Pick & Drop lock; Ride Sharing & Fuel Sharing flexible)
    return calculateMonthlyScheduleFare({
      vehicle: v,
      distanceKm: dist,
      serviceType,
      returnJourney,
      packageDays: selectedPackageDays,
      seatsRequested: passengersCount,
      isDriverRouteSeat: Boolean(selectedRouteSeatContext),
      customMinLocks: config?.uiControls?.monthlyPickDropMinLocks,
    });
  };

  const vehiclesList = useMemo<FleetCategory[]>(() => {
    const sourceFleet = config?.fleet?.length ? config.fleet : DEFAULT_PUBLIC_CONFIG.fleet;
    const minSeats = bookingMode === 'go_now' ? 1 : Math.max(1, passengersCount);
    return sourceFleet.filter((f) => {
      if (f.is_active !== 1) return false;
      if (bookingMode === 'schedule' && serviceType === 'pick_and_drop') {
        const canonical = normalizeFleetCategoryId(f.id, f.name);
        if (canonical === 'fleet-bike' || canonical === 'fleet-rickshaw') return false;
      }
      if (
        bookingMode === 'schedule' &&
        (serviceType === 'ride_sharing' || serviceType === 'fuel_sharing') &&
        isPickAndDropOnlyLargeVehicle(f.id, f.name)
      ) {
        return false;
      }
      if (Array.isArray(f.services_eligible) && f.services_eligible.length > 0) {
        if (!f.services_eligible.includes(serviceType)) return false;
      }
      if (Number(f.seating_capacity || 1) < minSeats) return false;
      return true;
    });
  }, [config?.fleet, serviceType, bookingMode, passengersCount]);

  useEffect(() => {
    if (
      lockedQrVehicleCategoryId &&
      vehiclesList.some((v) => v.id === lockedQrVehicleCategoryId)
    ) {
      if (selectedVehicleId !== lockedQrVehicleCategoryId) {
        setSelectedVehicleId(lockedQrVehicleCategoryId);
      }
      return;
    }
    if (vehiclesList.length > 0 && !vehiclesList.some((v) => v.id === selectedVehicleId)) {
      setSelectedVehicleId(vehiclesList[0].id);
    }
  }, [vehiclesList, selectedVehicleId, lockedQrVehicleCategoryId]);

  const selectedVehicle = useMemo(() => {
    return vehiclesList.find((v) => v.id === selectedVehicleId) || vehiclesList[0] || null;
  }, [vehiclesList, selectedVehicleId]);

  const selectedVehiclePricing = useMemo(() => {
    if (!selectedVehicle) return null;
    return calculateVehiclePrice(selectedVehicle);
  }, [selectedVehicle, route?.distanceKm, returnJourney, selectedPackageDays, serviceType, bookingMode, passengersCount, selectedRouteSeatContext, config?.uiControls?.monthlyPickDropMinLocks]);

  const referenceFare = selectedVehiclePricing ? selectedVehiclePricing.totalPrice : 20240;

  const selectedVehicleMinFloorPkr = useMemo(() => {
    if (selectedVehiclePricing?.minFloorPkr && bookingMode === 'schedule') {
      return selectedVehiclePricing.minFloorPkr;
    }
    return getMonthlyScheduleMinFloorPkr(
      serviceType,
      Boolean(selectedRouteSeatContext),
      selectedVehicle,
      config?.uiControls?.monthlyPickDropMinLocks
    );
  }, [selectedVehiclePricing?.minFloorPkr, bookingMode, serviceType, selectedRouteSeatContext, selectedVehicle, config?.uiControls?.monthlyPickDropMinLocks]);

  const isPickAndDropMinLocked =
    bookingMode === 'schedule' &&
    serviceType === 'pick_and_drop' &&
    !selectedRouteSeatContext &&
    Boolean(selectedVehiclePricing?.minFloorApplied || offeredFare <= selectedVehicleMinFloorPkr);

  useEffect(() => {
    if (pendingAiOfferFareRef.current && pendingAiOfferFareRef.current > 0) {
      const floor =
        bookingMode === 'schedule' && serviceType === 'pick_and_drop' && !selectedRouteSeatContext
          ? selectedVehicleMinFloorPkr
          : 0;
      setOfferedFare(Math.max(floor, pendingAiOfferFareRef.current));
      return;
    }
    setOfferedFare(referenceFare);
  }, [referenceFare, bookingMode, serviceType, selectedRouteSeatContext, selectedVehicleMinFloorPkr]);

  const routeSeatBaseFare = selectedRouteSeatContext?.baseTotalFarePkr || 0;
  const minOfferFare =
    selectedRouteSeatContext && routeSeatBaseFare > 0
      ? Math.max(100, Math.round((routeSeatBaseFare * 0.8) / 10) * 10)
      : bookingMode === 'go_now' && selectedVehicle
      ? getGoNowOfferBounds(
          selectedVehicle,
          referenceFare,
          (config?.goNowMinOfferPct ?? 80) / 100,
          (config?.goNowMaxOfferPct ?? 135) / 100,
          selectedVehiclePricing?.totalKm || route?.distanceKm
        ).minFare
      : getMonthlyOfferMinFare(
          serviceType,
          referenceFare,
          Boolean(selectedRouteSeatContext),
          0.9,
          selectedVehicle,
          config?.uiControls?.monthlyPickDropMinLocks,
          passengersCount
        );
  const maxOfferFare =
    selectedRouteSeatContext && routeSeatBaseFare > 0
      ? Math.round((routeSeatBaseFare * 1.2) / 10) * 10
      : null;

  const toast = useToast();

  const computeLiveMatchingRoutesCount = async (): Promise<number> => {
    const matchedIds = new Set<string>();
    const isRouteNearCorridor = (rt: DriverRoute): boolean => {
      if (!rt?.id || rt.is_active === false) return false;
      if (!pickup || !dropoff) return true;
      const pts: Array<{ lat: number; lng: number }> = [
        { lat: Number(rt.start_lat), lng: Number(rt.start_lng) },
        ...(rt.stops || []).map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) })),
        { lat: Number(rt.end_lat), lng: Number(rt.end_lng) },
      ].filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (pts.length === 0) return false;
      const minPickupKm = Math.min(...pts.map((p) => haversineKm(pickup.lat, pickup.lng, p.lat, p.lng)));
      const minDropoffKm = Math.min(...pts.map((p) => haversineKm(dropoff.lat, dropoff.lng, p.lat, p.lng)));
      return minPickupKm <= 8 && minDropoffKm <= 8;
    };

    for (const cr of driverRoutes || []) {
      if (isRouteNearCorridor(cr)) matchedIds.add(cr.id);
    }

    try {
      const qs = new URLSearchParams();
      if (pickup && dropoff) {
        qs.set('pickupLat', String(pickup.lat));
        qs.set('pickupLng', String(pickup.lng));
        qs.set('dropoffLat', String(dropoff.lat));
        qs.set('dropoffLng', String(dropoff.lng));
      }
      qs.set('serviceType', serviceType);
      qs.set('seatsRequested', String(Math.max(1, passengersCount)));
      qs.set('packageDays', String(selectedPackageDays || 22));
      qs.set('isRoundTrip', returnJourney ? '1' : '0');
      const data = await apiRequest<{ routes: DriverRoute[] }>(`/api/routes/search?${qs.toString()}`);
      for (const r of data?.routes || []) {
        if (isRouteNearCorridor(r)) matchedIds.add(r.id);
      }
    } catch {
      // Fall back to Firestore driverRoutes already checked above
    }
    return matchedIds.size;
  };

  useEffect(() => {
    if (viewActiveTripTab || (currentStep !== 3 && currentStep !== 4) || !pickup || !dropoff) {
      return;
    }
    let cancelled = false;
    setCheckingMatchingRoutes(true);
    void computeLiveMatchingRoutesCount()
      .then((count) => {
        if (!cancelled) setMatchingRoutesCount(count);
      })
      .finally(() => {
        if (!cancelled) setCheckingMatchingRoutes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    viewActiveTripTab,
    currentStep,
    pickup?.lat,
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    serviceType,
    driverRoutes.length,
  ]);

  const handleOpenMatchingRouteOrFleet = async (overrideReturnJourney?: boolean) => {
    const effectiveReturn =
      typeof overrideReturnJourney === 'boolean' ? overrideReturnJourney : returnJourney;
    setCheckingMatchingRoutes(true);
    try {
      const count = await computeLiveMatchingRoutesCount();
      setMatchingRoutesCount(count);
      if (count > 0) {
        setRouteBrowserOpen(true);
        return;
      }
      // Auto-redirect directly to Fleet when no matching driver route exists on this corridor
      if (!pickupTime) setPickupTime('8:30 AM');
      if (effectiveReturn && !dropoffTime) setDropoffTime('5:30 PM');
      if (!startDate) setStartDate(new Date().toISOString().slice(0, 10));
      if (passengersCount < 1) setPassengersCount(1);
      toast.info(
        tr(
          lang,
          'No matching driver route on this corridor — opened Fleet vehicles.',
          'اس روٹ پر کوئی ڈرائیور روٹ نہیں ملا — خود بخود فلیٹ گاڑیاں کھول دی گئی ہیں۔'
        )
      );
      setCurrentStep(5);
    } finally {
      setCheckingMatchingRoutes(false);
    }
  };

  interface RouteSeatContextValue {
    routeId: string;
    routeTitle: string;
    partnerId: string;
    partnerName: string;
    vehicleName: string;
    seatNumbers: number[];
    gender: SeatGender;
    tripDirection?: 'morning' | 'return' | 'both';
    bookingPackageType?: 'daily' | 'monthly';
    packageDays?: number;
    baseTotalFarePkr?: number;
    lockedServiceType?: ServiceType;
  }

  interface DirectBookingOverride {
    bookingMode?: 'go_now' | 'schedule';
    serviceType?: ServiceType;
    pickup?: MapPoint;
    dropoff?: MapPoint;
    route?: RouteResult | null;
    vehicleId?: string;
    proposedFarePkr?: number;
    notesOverride?: string;
    routeSeatContext?: RouteSeatContextValue | null;
    passengersCount?: number;
    returnJourney?: boolean;
    packageDays?: number;
    travelDays?: string[];
    pickupTime?: string;
    dropoffTime?: string;
  }

  const pendingConfirmAfterAuthRef = useRef<{ viaWhatsApp?: boolean; override?: DirectBookingOverride } | null>(null);
  const confirmBookingFnRef = useRef<
    ((options?: { viaWhatsApp?: boolean; override?: DirectBookingOverride }) => Promise<void>) | null
  >(null);

  // Confirm & Submit Booking
  const handleConfirmBooking = async (options?: { viaWhatsApp?: boolean; override?: DirectBookingOverride }) => {
    const launchViaWhatsApp = Boolean(options?.viaWhatsApp);
    const ov = options?.override;
    const effectiveBookingMode = ov?.bookingMode || bookingMode;
    const effectiveServiceType = ov?.serviceType || serviceType;
    const effectivePickup = ov?.pickup || pickup;
    const effectiveDropoff = ov?.dropoff || dropoff;
    const effectiveRoute = ov?.route !== undefined ? ov.route : route;
    const effectiveVehicle =
      (ov?.vehicleId ? vehiclesList.find((v) => v.id === ov.vehicleId) : null) || selectedVehicle;
    const effectiveRouteSeatContext =
      ov?.routeSeatContext !== undefined ? ov.routeSeatContext : selectedRouteSeatContext;
    const effectivePackageDays = ov?.packageDays ?? selectedPackageDays;
    const effectiveReturnJourney =
      ov?.returnJourney !== undefined ? ov.returnJourney : returnJourney;
    const effectiveTravelDays = ov?.travelDays ?? travelDays;
    const effectivePickupTime = ov?.pickupTime ?? pickupTime;
    const effectiveDropoffTime = ov?.dropoffTime ?? dropoffTime;
    const effectiveSeats =
      effectiveBookingMode === 'go_now' ? 1 : Math.max(1, ov?.passengersCount ?? passengersCount);

    if (!effectivePickup || !effectiveDropoff || !effectiveVehicle) {
      const msg = tr(lang, 'Please complete all booking steps.', 'براہ کرم بُکنگ کے تمام مراحل مکمل کریں۔');
      setSubmitError(msg);
      toast.warning(msg);
      return;
    }
    if (isAuthenticated === false && onRequireAuth) {
      pendingConfirmAfterAuthRef.current = { viaWhatsApp: launchViaWhatsApp, override: ov };
      toast.info(
        tr(
          lang,
          'Please sign in or register to confirm & send your ride.',
          'رائیڈ کنفرم کرنے کے لیے سائن ان یا نیا اکاؤنٹ بنائیں۔'
        )
      );
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const calc = calculateVehiclePrice(effectiveVehicle);
    const effectiveOfferedFare =
      ov?.proposedFarePkr && ov.proposedFarePkr > 0 ? Math.round(ov.proposedFarePkr) : offeredFare;
    const vehicleMinFloor =
      calc.minFloorPkr ||
      getMonthlyScheduleMinFloorPkr(
        effectiveServiceType,
        Boolean(effectiveRouteSeatContext),
        effectiveVehicle,
        config?.uiControls?.monthlyPickDropMinLocks
      ) ||
      PICK_AND_DROP_MIN_MONTHLY_FARE_PKR;
    if (
      effectiveBookingMode === 'schedule' &&
      effectiveServiceType === 'pick_and_drop' &&
      !effectiveRouteSeatContext &&
      effectiveOfferedFare < vehicleMinFloor
    ) {
      const msg = tr(
        lang,
        `Pick & Drop monthly fare for this vehicle is locked at minimum Rs. ${vehicleMinFloor.toLocaleString()}. Bookings below Rs. ${vehicleMinFloor.toLocaleString()} are not available — switch to Ride Sharing or Fuel Sharing for lower shared rates.`,
        `اس گاڑی کے لیے پک اینڈ ڈراپ کا کم از کم ماہانہ کرایہ Rs. ${vehicleMinFloor.toLocaleString()} پر لاک ہے — اس سے کم کرایہ پر پک اینڈ ڈراپ دستیاب نہیں۔ کم کرایہ کے لیے رائیڈ شیئرنگ یا فیول شیئرنگ منتخب کریں۔`
      );
      setSubmitError(msg);
      toast.warning(msg);
      setSubmitting(false);
      return;
    }
    const pickupAddrLabel =
      effectivePickup.label && !isRawCoordsLabel(effectivePickup.label)
        ? effectivePickup.label
        : `Pin (${effectivePickup.lat.toFixed(4)}, ${effectivePickup.lng.toFixed(4)})`;
    const dropoffAddrLabel =
      effectiveDropoff.label && !isRawCoordsLabel(effectiveDropoff.label)
        ? effectiveDropoff.label
        : `Pin (${effectiveDropoff.lat.toFixed(4)}, ${effectiveDropoff.lng.toFixed(4)})`;
    const routeTag = effectiveRouteSeatContext
      ? `[RouteSeat:${effectiveRouteSeatContext.routeId}#${effectiveRouteSeatContext.seatNumbers.join(',')}:${effectiveRouteSeatContext.gender}:${effectiveRouteSeatContext.tripDirection || 'both'}:${effectiveRouteSeatContext.bookingPackageType || 'monthly'}:${effectiveRouteSeatContext.packageDays || effectivePackageDays}]`
      : '';
    const trimmedNotes = (ov?.notesOverride ?? notes).trim();
    const finalNotes = routeTag
      ? `${routeTag}${trimmedNotes ? ` ${trimmedNotes}` : ''}`.slice(0, 480)
      : trimmedNotes;
    const priorityCaptainId = effectiveRouteSeatContext?.partnerId || qrDriverBio?.id;
    try {
      let passengerTkForBooking = getRoleToken('passenger');
      if (
        !isExpressBackendKnownOffline() &&
        (!passengerTkForBooking || isLocalOnlySessionToken(passengerTkForBooking)) &&
        firebaseUser
      ) {
        passengerTkForBooking =
          (await refreshSessionTokenFromFirebase('passenger').catch(() => null)) || passengerTkForBooking;
      }
      if (
        isExpressBackendKnownOffline() ||
        isLocalOnlySessionToken(passengerTkForBooking) ||
        (!passengerTkForBooking && Boolean(firebaseUser))
      ) {
        throw new ApiRequestError('Live dispatch fallback active', 503, true);
      }
      const res = await apiRequest<{ booking: Booking }>('/api/passenger/bookings', {
        method: 'POST',
        role: 'passenger',
        timeoutMs: 3500,
        body: {
          passengerName,
          bookingMode: effectiveBookingMode,
          serviceType: effectiveServiceType,
          pickupAddress: pickupAddrLabel,
          pickupLat: effectivePickup.lat,
          pickupLng: effectivePickup.lng,
          dropoffAddress: dropoffAddrLabel,
          dropoffLat: effectiveDropoff.lat,
          dropoffLng: effectiveDropoff.lng,
          distanceKm: effectiveRoute?.distanceKm || calc.totalKm || 10,
          durationMin: effectiveRoute?.durationMin || 20,
          vehicleCategoryId: effectiveVehicle.id,
          seatsRequested: effectiveSeats,
          pickupDate: effectiveBookingMode === 'go_now' ? new Date().toISOString().slice(0, 10) : (startDate || new Date().toISOString().slice(0, 10)),
          pickupTime: effectiveBookingMode === 'go_now' ? 'Immediate' : (effectivePickupTime || '9:15 AM'),
          expectedDropoffDate: effectiveBookingMode === 'go_now' ? new Date().toISOString().slice(0, 10) : (startDate || new Date().toISOString().slice(0, 10)),
          expectedDropoffTime: effectiveBookingMode === 'go_now' ? '' : (effectiveDropoffTime || '6:00 PM'),
          returnJourney: effectiveBookingMode === 'go_now' ? false : effectiveReturnJourney,
          packageId:
            effectiveBookingMode === 'schedule'
              ? `pkg-${effectivePackageDays === 30 ? 30 : effectivePackageDays === 26 ? 26 : 22}-days`
              : undefined,
          packageDays: effectiveBookingMode === 'schedule' ? effectivePackageDays : undefined,
          scheduleDays: effectiveBookingMode === 'schedule' ? effectiveTravelDays : [],
          notes: finalNotes,
          proposedFarePkr: effectiveOfferedFare,
          ...(priorityCaptainId ? { priorityPartnerId: priorityCaptainId } : {}),
        },
      });

      if (res?.booking) {
        const createdBooking: Booking = {
          ...res.booking,
          booking_mode: effectiveBookingMode,
          status: res.booking.status || 'searching',
          passenger_name: res.booking.passenger_name || passengerName,
          passenger_phone: res.booking.passenger_phone || passengerPhone || undefined,
          vehicle_category_name: res.booking.vehicle_category_name || effectiveVehicle.name,
          return_journey: effectiveBookingMode === 'go_now' ? 0 : (res.booking.return_journey ? 1 : 0),
          package_id: effectiveBookingMode === 'go_now' ? null : (res.booking.package_id ?? null),
          schedule_days:
            effectiveBookingMode === 'go_now'
              ? []
              : Array.isArray(res.booking.schedule_days)
              ? res.booking.schedule_days
              : effectiveTravelDays,
        };
        autoOpenedActiveIdRef.current = null;
        setBookingMode(effectiveBookingMode);
        setConfirmedBooking(createdBooking);
        setShowReviewModal(false);
        setViewActiveTripTab(false);
        setCurrentStep(7);
        setSelectedRouteSeatContext(null);
        onClearQrDriver?.();
        if (launchViaWhatsApp && bookingMode === 'schedule') {
          const waUrl = buildBookingWhatsAppUrl(createdBooking, {
            packageDays: selectedPackageDays,
            travelDays,
            vehicleName: selectedVehicle.name,
            passengerName,
            passengerPhone,
          });
          setLastWhatsAppUrl(waUrl);
          void shareBookingPdf(createdBooking, 'passenger', passengerName)
            .then((result) => {
              if (result === 'shared') {
                toast.success(
                  tr(
                    lang,
                    'PDF Invoice attached & ready to send on WhatsApp!',
                    'پی ڈی ایف انوائس واٹس ایپ پر بھیجنے کے لیے تیار ہے!'
                  )
                );
              } else {
                triggerExternalUrl(waUrl);
                toast.info(
                  tr(
                    lang,
                    'PDF Invoice downloaded! Attach it in the opened WhatsApp chat.',
                    'پی ڈی ایف انوائس ڈاؤن لوڈ ہو گئی! واٹس ایپ چیٹ میں اٹیچ کر کے بھیجیں۔'
                  )
                );
              }
            })
            .catch(() => {
              triggerExternalUrl(waUrl);
            });
        } else {
          setLastWhatsAppUrl(null);
        }
        let cloudPublish: { ok: boolean; reason?: string; errorMessage?: string } = {
          ok: false,
          reason: 'unauthenticated',
        };
        let activeCloudUser = firebaseUser;
        try {
          if (!activeCloudUser) {
            activeCloudUser = await ensureFirebaseCloudSession('passenger', 'Islamabad', lang).catch(() => null);
          }
          cloudPublish = await publishAvailableRide(createdBooking);
          if (!cloudPublish.ok && cloudPublish.reason === 'unauthenticated') {
            activeCloudUser = await ensureFirebaseCloudSession('passenger', 'Islamabad', lang).catch(() => null);
            if (activeCloudUser) {
              cloudPublish = await publishAvailableRide(createdBooking);
            }
          }
        } catch (pubErr: any) {
          console.warn('[PRO RIDER AI] Live dispatch error:', pubErr?.message || pubErr);
          cloudPublish = {
            ok: false,
            reason: 'firestore_error',
            errorMessage: 'Live sync error',
          };
        }
        onBookingCreated?.(createdBooking);
        if (activeCloudUser) {
          void syncBookingSummary({
            bookingCode: createdBooking.id,
            bookingMode: effectiveBookingMode,
            serviceType: effectiveServiceType,
            pickupAddress: pickupAddrLabel,
            dropoffAddress: dropoffAddrLabel,
            distanceKm: createdBooking.distance_km || effectiveRoute?.distanceKm || 10,
            farePkr: effectiveOfferedFare,
            status: createdBooking.status || 'searching',
          }).catch(() => {});
        }
        if (cloudPublish.ok) {
          toast.success(
            tr(
              lang,
              'Ride sent live to nearby Captains',
              'رائیڈ قریبی کیپٹنز کو بھیج دی گئی'
            )
          );
        } else {
          toast.warning(
            tr(
              lang,
              cloudPublish.reason === 'unauthenticated'
                ? `Booking ${createdBooking.id} saved. Please sign in with Google so all nearby drivers can receive it live.`
                : `Booking ${createdBooking.id} saved. Check your internet connection so nearby drivers receive it live.`,
              cloudPublish.reason === 'unauthenticated'
                ? `بُکنگ ${createdBooking.id} محفوظ ہو گئی۔ تمام قریبی ڈرائیورز تک لائیو بھیجنے کے لیے Google سے لاگ اِن کریں۔`
                : `بُکنگ ${createdBooking.id} محفوظ ہو گئی۔ قریبی ڈرائیورز تک لائیو بھیجنے کے لیے انٹرنیٹ چیک کریں۔`
            )
          );
        }
        // Point of Feature Activation: Request notification permission so passenger receives live arrival alerts
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
          void Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              enableInAppNotifications();
            }
          }).catch(() => {});
        }
        await onRefreshBookings();
      }
    } catch (err: any) {
      const canFallbackToFirebaseCloud =
        isBackendOfflineError(err) ||
        isNotFoundOrOfflineError(err) ||
        (Boolean(firebaseUser) && err?.status !== 400);
      if (canFallbackToFirebaseCloud) {
        const nowIso = new Date().toISOString();
        const codeSuffix = `${String(Date.now()).slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
        const storageUid = firebaseUser?.uid || passengerId;
        const localBooking: Booking = {
          id: `BK-${codeSuffix}`,
          invoice_number: `INV-PR-${codeSuffix}`,
          passenger_id: storageUid || 'passenger',
          passenger_name: passengerName,
          passenger_phone: passengerPhone || undefined,
          partner_id: null,
          booking_mode: effectiveBookingMode,
          service_type: effectiveServiceType,
          status: 'searching',
          pickup_address: pickupAddrLabel,
          pickup_lat: effectivePickup.lat,
          pickup_lng: effectivePickup.lng,
          dropoff_address: dropoffAddrLabel,
          dropoff_lat: effectiveDropoff.lat,
          dropoff_lng: effectiveDropoff.lng,
          distance_km: effectiveRoute?.distanceKm || calc.totalKm || 10,
          duration_min: effectiveRoute?.durationMin || 20,
          vehicle_category_id: effectiveVehicle.id,
          vehicle_category_name: effectiveVehicle.name,
          seats_requested: effectiveSeats,
          pickup_date: effectiveBookingMode === 'go_now' ? nowIso.slice(0, 10) : (startDate || nowIso.slice(0, 10)),
          pickup_time: effectiveBookingMode === 'go_now' ? 'Immediate' : (pickupTime || '9:15 AM'),
          expected_dropoff_date: effectiveBookingMode === 'go_now' ? nowIso.slice(0, 10) : (startDate || nowIso.slice(0, 10)),
          expected_dropoff_time: effectiveBookingMode === 'go_now' ? '' : (dropoffTime || '6:00 PM'),
          actual_dropoff_time: null,
          return_journey: effectiveBookingMode === 'go_now' ? 0 : returnJourney ? 1 : 0,
          package_id:
            effectiveBookingMode === 'schedule'
              ? `pkg-${selectedPackageDays === 30 ? 30 : selectedPackageDays === 26 ? 26 : 22}-days`
              : null,
          schedule_days: effectiveBookingMode === 'schedule' ? travelDays : [],
          notes: finalNotes,
          proposed_fare_pkr: effectiveOfferedFare,
          agreed_fare_pkr: effectiveOfferedFare,
          total_bill_pkr: effectiveOfferedFare,
          amount_paid_pkr: paymentMethod === 'wallet' ? effectiveOfferedFare : 0,
          ...(() => {
            const pct =
              effectiveBookingMode === 'schedule'
                ? Number(config?.monthlyCommissionPct ?? 10)
                : resolveInstantVehicleCommissionPct(effectiveVehicle, config);
            const commPkr = Math.round((effectiveOfferedFare * pct) / 100);
            return {
              commission_pkr: commPkr,
              commission_pct: pct,
              driver_payout_pkr: Math.max(0, effectiveOfferedFare - commPkr),
            };
          })(),
          base_fare_pkr:
            effectiveBookingMode === 'go_now'
              ? getGoNowMinFareFloor(effectiveVehicle)
              : Number(effectiveVehicle.base_fare_pkr || 0),
          rate_per_km_pkr: calc.ratePerKm,
          payment_status: paymentMethod === 'wallet' ? 'PAID' : 'UNPAID',
          created_at: nowIso,
        };
        if (storageUid) {
          try {
            const uKey = getLocalPassengerBookingsKey(storageUid);
            const existingRaw = localStorage.getItem(uKey);
            const existing = existingRaw ? (JSON.parse(existingRaw) as Booking[]) : [];
            const next = [localBooking, ...(Array.isArray(existing) ? existing.filter((b) => b.id !== localBooking.id) : [])];
            localStorage.setItem(uKey, JSON.stringify(next));
          } catch {
            // ignore storage quota errors
          }
        }
        let cloudPublish: { ok: boolean; reason?: 'unauthenticated' | 'unverified_email' | 'firestore_error'; errorMessage?: string } = { ok: false };
        let ensuredCloudUser = firebaseUser;
        if (!ensuredCloudUser) {
          ensuredCloudUser = await ensureFirebaseCloudSession('passenger', 'Islamabad', lang).catch(() => null);
        }
        try {
          cloudPublish = await publishAvailableRide(localBooking);
        } catch {
          cloudPublish = { ok: false };
        }
        onBookingCreated?.(localBooking);
        const fbDispatchToken = ensuredCloudUser
          ? await ensuredCloudUser.getIdToken().catch(() => undefined)
          : undefined;
        void apiRequest('/api/push/dispatch-ride', {
          method: 'POST',
          role: 'passenger',
          body: {
            ...localBooking,
            ...(fbDispatchToken ? { firebaseIdToken: fbDispatchToken } : {}),
            ...(priorityCaptainId ? { priorityPartnerId: priorityCaptainId } : {}),
          },
        }).catch(() => {});
        if (ensuredCloudUser) {
          void syncBookingSummary({
            bookingCode: localBooking.id,
            bookingMode: effectiveBookingMode,
            serviceType: effectiveServiceType,
            pickupAddress: pickupAddrLabel,
            dropoffAddress: dropoffAddrLabel,
            distanceKm: localBooking.distance_km,
            farePkr: effectiveOfferedFare,
            status: 'searching',
          }).catch(() => {});
        }
        autoOpenedActiveIdRef.current = null;
        setBookingMode(effectiveBookingMode);
        setConfirmedBooking(localBooking);
        setShowReviewModal(false);
        setViewActiveTripTab(false);
        setCurrentStep(7);
        setSelectedRouteSeatContext(null);
        onClearQrDriver?.();
        if (launchViaWhatsApp && effectiveBookingMode === 'schedule') {
          const waUrl = buildBookingWhatsAppUrl(localBooking, {
            packageDays: selectedPackageDays,
            travelDays,
            vehicleName: effectiveVehicle.name,
            passengerName,
            passengerPhone,
          });
          setLastWhatsAppUrl(waUrl);
          void shareBookingPdf(localBooking, 'passenger', passengerName)
            .then((result) => {
              if (result === 'shared') {
                toast.success(
                  tr(
                    lang,
                    'PDF Invoice attached & ready to send on WhatsApp!',
                    'پی ڈی ایف انوائس واٹس ایپ پر بھیجنے کے لیے تیار ہے!'
                  )
                );
              } else {
                triggerExternalUrl(waUrl);
                toast.info(
                  tr(
                    lang,
                    'PDF Invoice downloaded! Attach it in the opened WhatsApp chat.',
                    'پی ڈی ایف انوائس ڈاؤن لوڈ ہو گئی! واٹس ایپ چیٹ میں اٹیچ کر کے بھیجیں۔'
                  )
                );
              }
            })
            .catch(() => {
              triggerExternalUrl(waUrl);
            });
        } else {
          setLastWhatsAppUrl(null);
        }
        if (cloudPublish.ok) {
          toast.success(
            tr(
              lang,
              `Booking ${localBooking.id} sent live to Pro Partners & Admin!`,
              `بُکنگ ${localBooking.id} ڈرائیورز اور ایڈمن کو لائیو بھیج دی گئی!`
            )
          );
        } else if (cloudPublish.reason === 'unverified_email') {
          toast.warning(
            tr(
              lang,
              `Booking ${localBooking.id} saved on this phone, but live broadcast needs verified email or Google Sign-In.`,
              `بُکنگ ${localBooking.id} صرف اس فون پر محفوظ ہوئی ہے۔ دوسرے موبائل پر بھیجنے کے لیے ای میل تصدیق یا Google لاگ اِن کریں۔`
            )
          );
        } else if (cloudPublish.reason === 'firestore_error') {
          console.warn('[PRO RIDER AI] Live dispatch error:', cloudPublish.errorMessage);
          toast.warning(
            tr(
              lang,
              `Booking ${localBooking.id} saved on this phone. Please check your internet connection & retry so nearby drivers receive it live.`,
              `بُکنگ ${localBooking.id} محفوظ ہو گئی۔ قریبی ڈرائیورز تک لائیو بھیجنے کے لیے انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔`
            )
          );
        } else {
          toast.warning(
            tr(
              lang,
              `Booking ${localBooking.id} saved on this phone. Sign in with Google or verified Email so nearby drivers receive it live.`,
              `بُکنگ ${localBooking.id} اس فون پر محفوظ ہو گئی۔ تمام قریبی ڈرائیورز تک لائیو بھیجنے کے لیے Google یا تصدیق شدہ ای میل سے لاگ اِن کریں۔`
            )
          );
        }
        // Point of Feature Activation: Request notification permission so passenger receives live arrival alerts
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
          void Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              enableInAppNotifications();
            }
          }).catch(() => {});
        }
        await onRefreshBookings();
        return;
      }
      const errMsg = sanitizeUserFacingError(
        err?.message || tr(lang, 'Unable to confirm booking. Please try again.', 'بُکنگ مکمل نہیں ہو سکی۔ براہ کرم دوبارہ کوشش کریں۔'),
        lang
      ).message;
      setSubmitError(errMsg);
      toast.error(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  confirmBookingFnRef.current = handleConfirmBooking;

  aiActionHandlerRef.current = (detail: AiUiActionDetail) => {
    if (detail.action === 'open_instant_mode') {
      pendingAiOfferFareRef.current = null;
      setViewActiveTripTab(false);
      setBookingMode('go_now');
      setServiceType('pick_and_drop');
      resetWizardInputs('go_now');
      setCurrentStep(1);
    } else if (detail.action === 'open_schedule_mode') {
      pendingAiOfferFareRef.current = null;
      setViewActiveTripTab(false);
      setBookingMode('schedule');
      setServiceType(detail.serviceType || 'pick_and_drop');
      resetWizardInputs('schedule', 22);
      setCurrentStep(1);
    } else if (detail.action === 'open_review_modal') {
      setViewActiveTripTab(false);
      if (pickup && dropoff) {
        if (bookingMode === 'go_now' && currentStep < 5) setCurrentStep(5);
        if (bookingMode === 'schedule' && currentStep < 6) setCurrentStep(6);
        setSubmitError(null);
        setShowReviewModal(true);
      } else if (!pickup) {
        setCurrentStep(1);
      } else {
        setCurrentStep(2);
      }
    } else if (detail.action === 'confirm_booking_now') {
      void confirmBookingFnRef.current?.();
    } else if (detail.action === 'select_vehicle') {
      const sourceFleet = config?.fleet?.length ? config.fleet : DEFAULT_PUBLIC_CONFIG.fleet;
      const matched = detail.vehicleCategoryId
        ? sourceFleet.find((f) => f.id === detail.vehicleCategoryId)
        : matchFleetCategory(sourceFleet, detail.vehiclePreference || 'economy');
      if (matched) {
        pendingAiOfferFareRef.current = null;
        setSelectedVehicleId(matched.id);
      }
    } else if (detail.action === 'set_offer_fare' && Number(detail.farePkr) > 0) {
      const nextFare = Math.max(minOfferFare || 100, Math.round(Number(detail.farePkr)));
      pendingAiOfferFareRef.current = nextFare;
      setOfferedFare(nextFare);
    } else if (detail.action === 'open_active_trip_map') {
      const target = activeBooking || confirmedBooking;
      if (target) {
        setTrackedBookingId(target.id);
        setViewActiveTripTab(true);
      }
    } else if (detail.action === 'open_cancel_modal') {
      const target = activeBooking || confirmedBooking;
      if (target) {
        setCancelModalBooking(target);
      }
    } else if (detail.action === 'booking_cancelled') {
      setCancelModalBooking(null);
      setTrackedBookingId(null);
      setConfirmedBooking(null);
      setViewActiveTripTab(false);
      resetWizardInputs(bookingMode);
      setCurrentStep(0);
    } else if (detail.action === 'reset_gps_pickup') {
      userTouchedPickupRef.current = false;
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => handleLiveMapCenterChange('pickup', pos.coords.latitude, pos.coords.longitude),
          () => {}
        );
      }
    }
  };

  useEffect(() => {
    if (isAuthenticated && pendingConfirmAfterAuthRef.current) {
      const pending = pendingConfirmAfterAuthRef.current;
      pendingConfirmAfterAuthRef.current = null;
      void confirmBookingFnRef.current?.(pending);
    }
  }, [isAuthenticated]);

  const handleShareWhatsApp = () => {
    const booking = confirmedBooking || activeBooking;
    if (!booking) return;
    const url = buildBookingWhatsAppUrl(booking, {
      packageDays: selectedPackageDays,
      travelDays,
      vehicleName: selectedVehicle?.name || booking.vehicle_category_name,
      passengerName,
      passengerPhone,
    });
    setLastWhatsAppUrl(url);
    triggerExternalUrl(url);
  };

  const updateLocalBookingEntry = (bookingId: string, patch: Partial<Booking>) => {
    const candidateUids = Array.from(new Set([firebaseUser?.uid, passengerId].filter(Boolean) as string[]));
    for (const uid of candidateUids) {
      try {
        const uKey = getLocalPassengerBookingsKey(uid);
        const existingRaw = localStorage.getItem(uKey);
        if (existingRaw) {
          const list = JSON.parse(existingRaw) as Booking[];
          if (Array.isArray(list)) {
            const updatedList = list.map((b) => (b.id === bookingId ? { ...b, ...patch } : b));
            localStorage.setItem(uKey, JSON.stringify(updatedList));
          }
        }
      } catch {
        // ignore storage quota errors
      }
    }
  };

  const handleCancelBooking = async (
    explicitBooking?: Booking,
    reasonCode?: string,
    reasonText?: string
  ) => {
    const bookingToCancel = explicitBooking || cancelModalBooking || confirmedBooking || activeBooking;
    if (!bookingToCancel) return;
    setCancellingTrackingId(bookingToCancel.id);

    // 1. Immediately persist durable cancellation tombstone + close Searching screen in <30ms so ride NEVER gets stuck
    markBookingCancelledLocally(bookingToCancel, {
      reasonCode: reasonCode || '',
      reasonText: reasonText || '',
      dispatchEvent: true,
    });
    updateLocalBookingEntry(bookingToCancel.id, {
      status: 'cancelled',
      cancelled_by_role: 'passenger',
      cancellation_reason: reasonText || reasonCode || '',
    });
    setCancelModalBooking(null);
    setTrackedBookingId(null);
    setConfirmedBooking(null);
    setViewActiveTripTab(false);
    resetWizardInputs(bookingMode);
    setCurrentStep(0);

    try {
      // 2. Sync cancellation to Firestore in parallel with Railway backend (if online)
      const cloudCancelPromise = cancelAvailableRideInFirestore(bookingToCancel.id).catch(() => false);
      let penaltyPkr = 0;
      let passengerTk = getRoleToken('passenger');
      if (!isExpressBackendKnownOffline() && (!passengerTk || isLocalOnlySessionToken(passengerTk)) && firebaseUser) {
        passengerTk = (await refreshSessionTokenFromFirebase('passenger').catch(() => null)) || passengerTk;
      }
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
        try {
          const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
            `/api/passenger/bookings/${bookingToCancel.id}/cancel`,
            {
              method: 'POST',
              role: 'passenger',
              body: { reasonCode, reasonText },
              timeoutMs: 2500,
            }
          );
          penaltyPkr = Number(res?.penaltyPkr || 0);
        } catch {
          // Railway backend offline — Firestore cancellation already handles multi-device sync
        }
      }
      await cloudCancelPromise;
      if (penaltyPkr > 0) {
        updateLocalBookingEntry(bookingToCancel.id, { cancellation_penalty_pkr: penaltyPkr });
        toast.warning(
          tr(
            lang,
            `Ride cancelled. A Rs. ${penaltyPkr} late-cancellation penalty was charged to your account.`,
            `رائیڈ منسوخ ہو گئی۔ 10 سیکنڈ کے بعد منسوخ کرنے پر آپ کو ${penaltyPkr} روپے کی پینلٹی پڑی ہے۔`
          )
        );
      } else {
        toast.info(tr(lang, 'Ride request cancelled.', 'رائیڈ کی درخواست منسوخ کر دی گئی۔'));
      }
      void onRefreshBookings();
    } finally {
      setCancellingTrackingId(null);
    }
  };

  const handleBoostFare = async (additionalPkr: number): Promise<number | null> => {
    const targetBooking = confirmedBooking || activeBooking;
    if (!targetBooking) return null;

    const applyBoostLocallyAndCloud = async (newFare: number) => {
      setOfferedFare(newFare);
      const updatedBooking: Booking = {
        ...targetBooking,
        proposed_fare_pkr: newFare,
        agreed_fare_pkr: newFare,
        total_bill_pkr: newFare,
      };
      setConfirmedBooking(updatedBooking);
      updateLocalBookingEntry(targetBooking.id, {
        proposed_fare_pkr: newFare,
        agreed_fare_pkr: newFare,
        total_bill_pkr: newFare,
      });
      await boostAvailableRideFareInFirestore(targetBooking.id, newFare).catch(() => false);
      if (firebaseUser) {
        void syncBookingSummary({
          bookingCode: targetBooking.id,
          bookingMode,
          serviceType,
          pickupAddress: targetBooking.pickup_address,
          dropoffAddress: targetBooking.dropoff_address,
          distanceKm: targetBooking.distance_km,
          farePkr: newFare,
          status: targetBooking.status || 'searching',
        }).catch(() => {});
      }
      toast.success(
        tr(
          lang,
          `Fare increased to Rs. ${newFare.toLocaleString()}! Broadcast updated for nearby Captains.`,
          `کرایہ بڑھا کر Rs. ${newFare.toLocaleString()} کر دیا گیا! قریبی کیپٹن کو اپ ڈیٹ بھیج دی گئی۔`
        )
      );
      await onRefreshBookings();
      return newFare;
    };

    const passengerTkForBoost = getRoleToken('passenger');
    if (isExpressBackendKnownOffline() || isLocalOnlySessionToken(passengerTkForBoost)) {
      const currentAmount = Number(
        targetBooking.agreed_fare_pkr || targetBooking.proposed_fare_pkr || offeredFare || 500
      );
      return await applyBoostLocallyAndCloud(currentAmount + additionalPkr);
    }

    try {
      const res = await apiRequest<{ ok: boolean; newFare: number; booking: Booking }>(
        `/api/passenger/bookings/${targetBooking.id}/boost-fare`,
        {
          method: 'POST',
          role: 'passenger',
          body: { additionalPkr },
        }
      );
      if (res?.newFare) {
        return await applyBoostLocallyAndCloud(res.newFare);
      }
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err) || (Boolean(firebaseUser) && err?.status !== 400)) {
        const currentAmount = Number(
          targetBooking.agreed_fare_pkr || targetBooking.proposed_fare_pkr || offeredFare || 500
        );
        return await applyBoostLocallyAndCloud(currentAmount + additionalPkr);
      }
      toast.error(err?.message || tr(lang, 'Unable to boost fare.', 'کرایہ بڑھایا نہیں جا سکا۔'));
    }
    return null;
  };

  const numberedSteps = getNumberedSteps(lang, bookingMode);
  const activeStepMeta = numberedSteps.find((s) => s.step === currentStep) || numberedSteps[0];
  const liveConfirmedForStep7 =
    (confirmedBooking && bookings.find((b) => b.id === confirmedBooking.id)) ||
    confirmedBooking ||
    (currentStep === 7 ? activeBooking : null);
  const currentLiveStage = resolveBookingStageBucket(liveConfirmedForStep7?.status || 'searching');
  const autoOpenedActiveIdRef = useRef<string | null>(null);

  const isStep7SearchingGoNow =
    currentStep === 7 &&
    Boolean(liveConfirmedForStep7?.id) &&
    currentLiveStage === 'pending' &&
    (liveConfirmedForStep7?.booking_mode === 'go_now' ||
      (confirmedBooking?.booking_mode === 'go_now' && !liveConfirmedForStep7?.package_id) ||
      (bookingMode === 'go_now' && !liveConfirmedForStep7?.package_id));

  const activeInstantRide = useMemo(() => {
    // Never let an unrelated older active ride hijack the live Searching screen of a brand-new go_now request
    if (isStep7SearchingGoNow) return null;
    if (liveConfirmedForStep7?.id && currentLiveStage === 'active' && (liveConfirmedForStep7.booking_mode || bookingMode) === 'go_now') {
      return liveConfirmedForStep7;
    }
    return dashboardBookings.find((b) => b.booking_mode === 'go_now' && isActiveBookingStatus(b.status)) || null;
  }, [isStep7SearchingGoNow, liveConfirmedForStep7, currentLiveStage, bookingMode, dashboardBookings]);

  useEffect(() => {
    if (
      activeInstantRide?.id &&
      autoOpenedActiveIdRef.current !== activeInstantRide.id
    ) {
      autoOpenedActiveIdRef.current = activeInstantRide.id;
      setTrackedBookingId(activeInstantRide.id);
      setViewActiveTripTab(true);
    }
  }, [activeInstantRide?.id, activeInstantRide?.status]);

  // Keep passenger locked on the live 2-minute Captain Searching radar while an Instant (go_now) ride is still searching/negotiating
  const pendingInstantRide = useMemo(() => {
    return (
      dashboardBookings.find(
        (b) => b.booking_mode === 'go_now' && isPendingBookingStatus(b.status)
      ) || null
    );
  }, [dashboardBookings]);

  useEffect(() => {
    if (
      pendingInstantRide?.id &&
      !activeInstantRide &&
      !viewActiveTripTab &&
      currentStep === 0
    ) {
      setBookingMode('go_now');
      setConfirmedBooking(pendingInstantRide);
      setCurrentStep(7);
    }
  }, [pendingInstantRide?.id, activeInstantRide, viewActiveTripTab, currentStep]);

  // Clean end-of-ride transition: clear active screen back to Home, refresh rides, and open Captain Rating Modal
  useEffect(() => {
    const safeList = Array.isArray(bookings) ? bookings : [];
    const prevMap = prevBookingStatusesRef.current;
    const nextMap: Record<string, string> = {};
    let newlyCompleted: Booking | null = null;

    for (const b of safeList) {
      if (!b?.id) continue;
      nextMap[b.id] = b.status;
      const prevStatus = prevMap[b.id];
      const wasInProgress = Boolean(
        prevStatus && ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(prevStatus)
      );
      if (b.status === 'completed' && wasInProgress) {
        newlyCompleted = b;
      }
    }
    prevBookingStatusesRef.current = nextMap;

    const currentlyTrackedCompleted =
      viewActiveTripTab && trackedTripBooking?.status === 'completed' ? trackedTripBooking : null;
    const step7Completed =
      currentStep === 7 && liveConfirmedForStep7?.status === 'completed' ? liveConfirmedForStep7 : null;
    const completedTarget = newlyCompleted || currentlyTrackedCompleted || step7Completed;

    if (completedTarget) {
      setViewActiveTripTab(false);
      setTrackedBookingId(null);
      setConfirmedBooking(null);
      resetWizardInputs(bookingMode);
      setCurrentStep(0);
      void onRefreshBookings();

      const alreadyRated =
        completedTarget.my_rating != null ||
        Number((completedTarget as any).passenger_rating || 0) > 0 ||
        promptedRatingIdsRef.current.has(completedTarget.id);
      if (!alreadyRated) {
        promptedRatingIdsRef.current.add(completedTarget.id);
        setCompletionRatingStars(5);
        setCompletionRatingComment('');
        setCompletionRatingBooking(completedTarget);
      }
    }
  }, [
    bookings,
    viewActiveTripTab,
    trackedTripBooking?.id,
    trackedTripBooking?.status,
    currentStep,
    liveConfirmedForStep7?.id,
    liveConfirmedForStep7?.status,
    bookingMode,
    onRefreshBookings,
  ]);

  const handleSubmitCompletionRating = async () => {
    if (!completionRatingBooking) return;
    const targetId = completionRatingBooking.id;
    setSubmittingCompletionRating(true);
    try {
      let saved = false;
      try {
        await apiRequest(`/api/passenger/bookings/${targetId}/rate`, {
          method: 'POST',
          role: 'passenger',
          body: { rating: completionRatingStars, comment: completionRatingComment.trim() },
        });
        saved = true;
      } catch (err: any) {
        if (!isNotFoundOrOfflineError(err)) {
          throw err;
        }
      }
      const cloudSaved = await submitAvailableRideRatingInFirestore(
        targetId,
        completionRatingStars,
        completionRatingComment.trim()
      ).catch(() => false);
      if (!saved && !cloudSaved) {
        throw new Error(tr(lang, 'Unable to save rating right now.', 'ریٹنگ محفوظ نہیں ہو سکی۔'));
      }
      updateLocalBookingEntry(targetId, { my_rating: completionRatingStars });
      setCompletionRatingBooking(null);
      setCompletionRatingComment('');
      toast.success(tr(lang, 'Thank you! Captain rating submitted.', 'شکریہ! کیپٹن کی ریٹنگ محفوظ کر لی گئی ہے۔'));
      await onRefreshBookings();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to submit rating.', 'ریٹنگ محفوظ نہیں ہو سکی۔'));
    } finally {
      setSubmittingCompletionRating(false);
    }
  };

  const isFullMapStep =
    Boolean(viewActiveTripTab && trackedTripBooking) ||
    currentStep === 1 ||
    currentStep === 2 ||
    isStep7SearchingGoNow;

  useEffect(() => {
    onFullScreenChange?.(isFullMapStep);
    return () => {
      onFullScreenChange?.(false);
    };
  }, [isFullMapStep, onFullScreenChange]);

  useEffect(() => {
    if (!viewActiveTripTab && currentStep >= 3 && currentStep <= 7 && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentStep, viewActiveTripTab]);

  return (
    <div className={isFullMapStep ? `flex-1 flex flex-col w-full ${isDark ? 'bg-ds-obsidian-deep' : 'bg-ds-surface-warm'}` : 'flex-1 flex flex-col w-full'}>


      {/* FULL-SCREEN ACTIVE TRIP TRACKING PANEL */}
      <AnimatePresence mode="wait" initial={false}>
        {viewActiveTripTab && trackedTripBooking && (() => {
          const tb = trackedTripBooking;
          const isCompleted = tb.status === 'completed';
          const isCancelled = tb.status === 'cancelled';
          const isFinished = isCompleted || isCancelled;
          const livePartnerLoc = isFinished
            ? null
            : (tb.id
                ? extractValidGpsCoord(
                    livePartnerLocations[tb.id]?.lat,
                    livePartnerLocations[tb.id]?.lng
                  )
                : null) ||
              (tb.partner_id
                ? extractValidGpsCoord(
                    livePartnerLocations[tb.partner_id]?.lat,
                    livePartnerLocations[tb.partner_id]?.lng
                  )
                : null) ||
              extractValidGpsCoord(tb.partner_lat, tb.partner_lng);

          const pLat = livePartnerLoc?.lat ?? tb.pickup_lat;
          const pLng = livePartnerLoc?.lng ?? tb.pickup_lng;
          const destLat = tb.status === 'started' ? tb.dropoff_lat : tb.pickup_lat;
          const destLng = tb.status === 'started' ? tb.dropoff_lng : tb.pickup_lng;
          const distKm =
            Number.isFinite(Number(pLat)) &&
            Number.isFinite(Number(pLng)) &&
            Number.isFinite(Number(destLat)) &&
            Number.isFinite(Number(destLng))
              ? haversineKm(Number(pLat), Number(pLng), Number(destLat), Number(destLng))
              : 3.5;
          const etaMins = Math.max(1, Math.round((distKm / 35) * 60));

          const exitTrackingToHome = () => {
            if (tb.id) autoOpenedActiveIdRef.current = tb.id;
            setViewActiveTripTab(false);
            setTrackedBookingId(null);
            if (currentStep === 7) setCurrentStep(0);
          };

          return (
            <motion.div
              key={`active-panel-${tb.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className={`relative w-full h-[100dvh] md:h-screen flex flex-col overflow-hidden ${isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-surface-warm text-ds-text'}`}
            >
              {/* Crisp Black Road Navigation Bar */}
              {!isFinished && (
                <div className="px-4 py-2.5 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Navigation className="w-4 h-4 text-ds-gold-bright shrink-0" />
                    <span className="font-bold truncate">
                      {tb.status === 'started'
                        ? tr(lang, 'Road Route to Drop-off', 'ڈراپ آف تک روڈ روٹ')
                        : tr(lang, 'Captain Route to Your Pickup', 'کیپٹن کے آنے کا روڈ روٹ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono font-extrabold">
                    {activeNavMetrics ? (
                      <>
                        <span className={activeNavMetrics.hasTraffic ? 'text-red-400' : 'text-emerald-400'}>
                          {activeNavMetrics.distanceKm} km · ~{activeNavMetrics.durationMin} min
                        </span>
                        {activeNavMetrics.hasTraffic && (
                          <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-ds-2xs font-black uppercase">
                            {tr(lang, 'Traffic', 'رش')}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-ds-gold-bright">
                        {livePartnerLoc
                          ? `${distKm.toFixed(1)} km · ~${etaMins} min`
                          : tr(lang, 'Syncing GPS...', 'جی پی ایس...')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Full-Bleed Map Taking Priority */}
              <div className="relative flex-1 min-h-[52dvh]">
                <StreetMap
                  pickup={{ label: tb.pickup_address, lat: tb.pickup_lat, lng: tb.pickup_lng }}
                  dropoff={{ label: tb.dropoff_address, lat: tb.dropoff_lat, lng: tb.dropoff_lng }}
                  passengerLive={
                    !isFinished && passengerLiveLocation
                      ? { ...passengerLiveLocation, label: tr(lang, 'You', 'آپ') }
                      : !isFinished && tb.passenger_lat_live && tb.passenger_lng_live
                      ? { lat: Number(tb.passenger_lat_live), lng: Number(tb.passenger_lng_live), label: tr(lang, 'You', 'آپ') }
                      : null
                  }
                  fitFocusMode={!isFinished && livePartnerLoc ? 'passenger_driver' : 'route'}
                  liveRouteTarget={!isFinished ? (tb.status === 'started' ? 'dropoff' : 'pickup') : null}
                  livePartner={
                    livePartnerLoc
                      ? {
                          ...livePartnerLoc,
                          label: tb.partner_name || 'Captain',
                          vehicleCategoryId: tb.vehicle_category_id,
                          vehicle: tb.partner_vehicle_name || tb.vehicle_category_name,
                        }
                      : null
                  }
                  demandData={demandData}
                  demandAudience="passenger"
                  showDemandLayer={false}
                  controlsLayout="default"
                  fullBleed
                  onNavMetrics={setActiveNavMetrics}
                  heightClass="h-full w-full"
                />

                {/* Clean Floating Top Overlay Controls */}
                <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                  <button
                    type="button"
                    onClick={exitTrackingToHome}
                    className="pr-no-3d pointer-events-auto inline-flex items-center gap-1.5 min-h-ds-touch-sm px-3.5 py-2 rounded-full border border-b-2 border-ds-border bg-ds-surface/95 text-ds-text shadow-md text-ds-xs font-extrabold backdrop-blur-md transition-colors hover:border-ds-gold"
                  >
                    <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                    <span>{tr(lang, 'Home', 'ہوم')}</span>
                  </button>

                  <div className="flex items-center gap-2 pointer-events-auto">
                    {!isCompleted && !isCancelled && (
                      <button
                        type="button"
                        disabled={safetyChecking}
                        onClick={() => void handleTriggerSafetyShield(tb.id, pLat, pLng)}
                        className="pr-no-3d inline-flex items-center gap-1.5 min-h-ds-touch-sm px-3.5 py-2 rounded-full bg-ds-danger hover:opacity-95 text-white text-ds-xs font-extrabold border-b-2 border-rose-800 shadow-md disabled:opacity-60"
                      >
                        {safetyChecking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        <span>{tr(lang, 'Safety SOS', 'سیفٹی SOS')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShareModalBooking(tb)}
                      className="pr-no-3d pr-no-recolor pr-on-accent inline-flex items-center gap-1.5 min-h-ds-touch-sm px-3.5 py-2 rounded-full bg-ds-gold hover:bg-ds-gold-bright border border-ds-gold-deep/60 border-b-2 text-ds-ink text-ds-xs font-extrabold shadow-md transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      {tr(lang, 'Share Status', 'شیئر کریں')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Sleek Bottom Driver Tracking Sheet */}
              <div className={`relative z-20 -mt-3 rounded-t-[1.6rem] px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 border-t border-ds-border space-y-2.5 shrink-0 shadow-[0_-10px_28px_-10px_rgba(0,0,0,0.2)] max-h-[44dvh] overflow-y-auto ${
                isDark ? 'bg-[#12141B] text-white' : 'bg-white text-ds-text'
              }`}>
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/25 mx-auto" />

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <AnimatedStatusBadge status={tb.status} lang={lang} />
                    <span className="font-mono text-ds-xs font-bold text-ds-gold-deep dark:text-ds-gold-bright truncate">{tb.id}</span>
                  </div>
                  <span className="font-display text-lg font-black tabular-nums shrink-0 text-ds-gold-deep dark:text-ds-gold-bright">
                    Rs. {(tb.agreed_fare_pkr || tb.proposed_fare_pkr).toLocaleString()}
                  </span>
                </div>

                {isCompleted ? (
                  <motion.div
                    key={`completed-${tb.id}`}
                    initial={{ opacity: 0.75, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                    className="p-3 rounded-2xl border border-ds-gold/60 bg-ds-surface-gold text-ds-text flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-ds-gold text-ds-ink flex items-center justify-center font-bold shadow-xs shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-ds-2xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright uppercase tracking-wider block">
                          {tr(lang, 'TRIP SAFELY COMPLETED', 'سفر بخیر مکمل ہو گیا')}
                        </span>
                        <span className="text-ds-sm font-extrabold truncate block">
                          {tr(lang, 'Thank you for riding with Pro Rider AI', 'پرو رائیڈر کے ساتھ سفر کرنے کا شکریہ')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={exitTrackingToHome}
                      className="pr-no-3d pr-no-recolor pr-on-accent min-h-ds-touch-xs px-3.5 py-1.5 rounded-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-ds-xs font-extrabold shrink-0 transition-colors"
                    >
                      {tr(lang, 'Back Home', 'ہوم')}
                    </button>
                  </motion.div>
                ) : isCancelled ? (
                  <div className="p-3 rounded-2xl border border-ds-danger/40 bg-ds-danger/10 text-ds-danger flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlertTriangle className="w-5 h-5 text-ds-danger shrink-0" />
                      <span className="text-ds-xs font-bold truncate">
                        {tr(lang, 'This ride was cancelled.', 'یہ رائیڈ منسوخ کر دی گئی ہے۔')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={exitTrackingToHome}
                      className="pr-no-3d min-h-ds-touch-xs px-3.5 py-1.5 rounded-xl bg-ds-danger text-white text-ds-xs font-bold shrink-0"
                    >
                      {tr(lang, 'Back Home', 'ہوم')}
                    </button>
                  </div>
                ) : (
                  <motion.div
                    key={`${pLat}-${pLng}-${etaMins}`}
                    initial={{ opacity: 0.75, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 ${
                      isDark ? 'bg-[#181B24] border-white/12 text-white' : 'bg-[#FAF9F6] border-zinc-200 text-ds-text'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <motion.div
                        animate={{ scale: [1, 1.1, 1] }}
                        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0"
                      >
                        <Clock className="w-3.5 h-3.5" />
                      </motion.div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block leading-none">
                          {tb.status === 'started'
                            ? tr(lang, 'ESTIMATED TIME TO DROP-OFF', 'ڈراپ آف تک متوقع وقت')
                            : tr(lang, 'DRIVER ARRIVING IN (ETA)', 'ڈرائیور کی آمد کا وقت (ETA)')}
                        </span>
                        <span className="text-[13px] font-black tabular-nums">
                          {livePartnerLoc
                            ? `~${etaMins} ${tr(lang, 'min', 'منٹ')} · ${distKm.toFixed(1)} km`
                            : tr(lang, 'Captain GPS connecting...', 'کیپٹن لوکیشن کنیکٹ ہو رہی ہے...')}
                        </span>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-md text-ds-2xs font-bold border shrink-0 flex items-center gap-1 ${
                      livePartnerLoc
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-500'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${livePartnerLoc ? 'bg-emerald-500 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                      {livePartnerLoc ? tr(lang, 'Live GPS', 'لائیو') : tr(lang, 'Syncing', 'سنک')}
                    </span>
                  </motion.div>
                )}

                {/* Driver Identity Card (Clean Single Card + Raised Call/Chat) */}
                {(tb.partner_name || tb.partner_id || isActiveBookingStatus(tb.status)) && (
                  <div className={`px-3 py-2.5 rounded-2xl border space-y-2 text-xs ${
                    isDark ? 'bg-[#181B24] border-white/12' : 'bg-white border-zinc-200 shadow-xs'
                  }`}>
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-zinc-800 border-2 border-ds-gold overflow-hidden flex items-center justify-center shrink-0">
                          {tb.partner_selfie_url ? (
                            <img
                              src={tb.partner_selfie_url}
                              alt={tb.partner_name || 'Captain'}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserIcon className="w-5 h-5 text-ds-gold-bright" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <span className="font-black truncate block text-sm">
                            {tb.partner_name || tr(lang, 'Verified Pro Captain', 'تصدیق شدہ پرو کیپٹن')}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-ds-micro font-semibold text-zinc-500 dark:text-zinc-300 truncate">
                              {tb.partner_vehicle_name || tb.vehicle_category_name || tr(lang, 'Verified Vehicle', 'تصدیق شدہ گاڑی')}
                            </span>
                            {tb.partner_vehicle_number && (
                              <span className="px-1.5 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 font-mono text-ds-2xs font-black tracking-wider">
                                {tb.partner_vehicle_number}
                              </span>
                            )}
                          </div>
                          <span className="text-ds-2xs font-mono font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            {formatMaskedPhone(tb.partner_masked_number || tb.partner_phone, tb.id)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: tb, tab: 'call' })}
                          className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-700 border-b-2 border-b-emerald-800 font-extrabold text-xs inline-flex items-center gap-1 active:translate-y-px"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Call', 'کال')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: tb, tab: 'chat' })}
                          className="px-3 py-2 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text border border-[#B3830E] border-b-2 font-extrabold text-xs inline-flex items-center gap-1 active:translate-y-px"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Chat', 'چیٹ')}</span>
                        </button>
                      </div>
                    </div>

                    {!isCompleted && !isCancelled && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-200/70 dark:border-white/10">
                        <button
                          type="button"
                          disabled={predictiveLoading}
                          onClick={() =>
                            void handleRunPredictiveRoute(
                              tb.pickup_address,
                              tb.dropoff_address,
                              tb.distance_km || 12,
                              tb.duration_min || 22
                            )
                          }
                          className="inline-flex items-center gap-1 text-ds-micro font-bold text-ds-gold-deep dark:text-ds-gold-bright hover:underline disabled:opacity-50"
                        >
                          {predictiveLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Route className="w-3 h-3" />
                          )}
                          <span>{tr(lang, 'AI Smart Route', 'اے آئی اسمارٹ روٹ')}</span>
                        </button>
                        {predictiveRoute && (
                          <span className="text-ds-2xs font-mono text-emerald-500 font-bold truncate">
                            {predictiveRoute.recommendedCorridor} (-{predictiveRoute.estimatedTimeSavedMin}m)
                          </span>
                        )}
                      </div>
                    )}
                    {safetyFeedback && (
                      <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-2.5 py-1.5 text-ds-micro text-rose-200">
                        {safetyFeedback.message}
                      </div>
                    )}
                  </div>
                )}

                {/* Concise Single A -> B Route Strip */}
                <div className={`rounded-xl border px-3 py-2 flex items-center gap-2 text-xs ${
                  isDark ? 'bg-white/[0.04] border-white/10' : 'bg-[#FAF9F6] border-zinc-200/85'
                }`}>
                  <span className="w-4 h-4 rounded-full bg-[#2563EB] text-white text-[9px] font-black flex items-center justify-center shrink-0">A</span>
                  <span className="font-bold truncate">{extractShortAreaName(tb.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}</span>
                  <ArrowRight className={`w-3.5 h-3.5 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  <span className="w-4 h-4 rounded-full bg-[#059669] text-white text-[9px] font-black flex items-center justify-center shrink-0">B</span>
                  <span className="font-bold truncate">{extractShortAreaName(tb.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}</span>
                </div>

                <div className={`grid gap-2 ${['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived'].includes(tb.status) ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => setInvoiceModalBooking(tb)}
                    className={`py-2.5 px-2.5 rounded-xl border border-b-2 text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition-all active:translate-y-px ${
                      isDark ? 'border-zinc-700 border-b-black bg-ds-obsidian-elevated text-white hover:border-ds-gold-deep' : 'border-zinc-200 border-b-zinc-300 bg-white text-ds-text hover:bg-zinc-50'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5 text-ds-gold-deep shrink-0" />
                    <span className="truncate">{tr(lang, 'Invoice', 'انوائس')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = buildBookingWhatsAppUrl(tb, {
                        passengerName,
                        passengerPhone,
                        vehicleName: tb.partner_vehicle_name || tb.vehicle_category_name,
                      });
                      triggerExternalUrl(url);
                    }}
                    className="pr-no-recolor py-2.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-700 border-b-2 border-b-emerald-800 text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 shadow-sm active:translate-y-px transition-all"
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tr(lang, 'WhatsApp', 'واٹس ایپ')}</span>
                  </button>
                  {['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived'].includes(tb.status) && (
                    <button
                      type="button"
                      disabled={cancellingTrackingId === tb.id}
                      onClick={() => setCancelModalBooking(tb)}
                      className={`py-2.5 px-2.5 rounded-xl border border-b-2 text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60 active:translate-y-px ${
                        isDark
                          ? 'border-red-500/45 border-b-black/60 bg-red-950/35 text-red-300 hover:bg-red-900/45'
                          : 'border-red-200 border-b-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{tr(lang, 'Cancel', 'منسوخ')}</span>
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* STEP 0: FULL-BLEED MAP-FIRST PASSENGER HOME SCREEN (Where To + Select Ride + Schedule & Confirm Ride) */}
      {!viewActiveTripTab && currentStep === 0 && (
        <PassengerHomeScreen
          lang={lang}
          config={config}
          passengerName={passengerName}
          passengerBookings={bookings}
          activeTripsCount={dashboardBookings.length}
          qrLoading={qrLoading}
          submittingInstant={submitting}
          passengerLiveLocation={passengerLiveLocation}
          initialPickup={pickup}
          initialDropoff={dropoff}
          resetNonce={homeResetNonce}
          onStartInstantBooking={(handoff) => {
            setBookingMode('go_now');
            setServiceType('pick_and_drop');
            if (handoff?.pickup && handoff?.dropoff) {
              setPickup(handoff.pickup);
              setDropoff(handoff.dropoff);
              if (handoff.route) setRoute(handoff.route);
              if (handoff.vehicleId) setSelectedVehicleId(handoff.vehicleId);
              if (handoff.proposedFarePkr && handoff.proposedFarePkr > 0) {
                setOfferedFare(handoff.proposedFarePkr);
              }
              setPassengersCount(1);
              if (handoff.launchImmediate) {
                void handleConfirmBooking({
                  viaWhatsApp: false,
                  override: {
                    bookingMode: 'go_now',
                    serviceType: 'pick_and_drop',
                    pickup: handoff.pickup,
                    dropoff: handoff.dropoff,
                    route: handoff.route,
                    vehicleId: handoff.vehicleId,
                    proposedFarePkr: handoff.proposedFarePkr,
                    notesOverride: handoff.notesOverride,
                  },
                });
                return;
              }
              setCurrentStep(5);
              return;
            }
            resetWizardInputs('go_now');
            if (handoff?.pickup) setPickup(handoff.pickup);
            if (handoff?.vehicleId) setSelectedVehicleId(handoff.vehicleId);
            setCurrentStep(1);
          }}
          onStartScheduleRide={(handoff) => {
            setBookingMode('schedule');
            setServiceType('pick_and_drop');
            if (handoff?.pickup && handoff?.dropoff) {
              setPickup(handoff.pickup);
              setDropoff(handoff.dropoff);
              if (handoff.route) setRoute(handoff.route);
              if (handoff.vehicleId) setSelectedVehicleId(handoff.vehicleId);
              if (!pickupTime) setPickupTime('09:00 AM');
              if (!dropoffTime) setDropoffTime('06:00 PM');
              if (!startDate) {
                const now = new Date();
                setStartDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
              }
              if (passengersCount < 1) setPassengersCount(1);
              setScheduleSubStep('days');
              setCurrentStep(3);
              return;
            }
            resetWizardInputs('schedule', 22);
            if (handoff?.pickup) {
              setPickup(handoff.pickup);
              if (handoff.vehicleId) setSelectedVehicleId(handoff.vehicleId);
              setCurrentStep(2);
              return;
            }
            if (handoff?.vehicleId) setSelectedVehicleId(handoff.vehicleId);
            setCurrentStep(1);
          }}
          onPublishCustomRide={() => {
            setBookingMode('schedule');
            setServiceType('pick_and_drop');
            resetWizardInputs('schedule', 22);
            setCurrentStep(1);
            toast.info(
              tr(
                lang,
                'Set your Pickup & Drop-off to publish your ride to matching drivers across Pakistan.',
                'پاکستان بھر کے میچنگ ڈرائیورز کے لیے اپنی سواری پبلش کرنے کے لیے پک اپ اور ڈراپ آف منتخب کریں۔'
              )
            );
          }}
          onSelectDriverRoute={(rt: DriverRoute, selection) => {
            const canonCat = normalizeFleetCategoryId(rt.vehicle_category_id, rt.vehicle_name);
            const matchedVeh = vehiclesList.find(
              (v) => v.id === rt.vehicle_category_id || v.id === canonCat || v.slug === canonCat
            );
            const preferredSvc: ServiceType =
              selection?.serviceType ||
              (rt.service_types?.includes('pick_and_drop')
                ? 'pick_and_drop'
                : rt.service_types?.includes('ride_sharing')
                ? 'ride_sharing'
                : rt.service_types?.includes('fuel_sharing')
                ? 'fuel_sharing'
                : 'pick_and_drop');
            const openFallback = (rt.seats || []).find((s) => s.status === 'available')?.seat_number || 1;
            const chosenSeats =
              selection?.seatNumbers && selection.seatNumbers.length > 0
                ? selection.seatNumbers
                : [openFallback];
            const chosenGender = selection?.gender || 'gents';
            const chosenDir = selection?.tripDirection || (rt.is_round_trip ? 'both' : 'morning');
            const chosenPkgType = selection?.bookingPackageType || 'monthly';
            const targetDays =
              chosenPkgType === 'daily'
                ? 1
                : selection?.packageDays === 30 || selection?.packageDays === 26 || selection?.packageDays === 22
                ? selection.packageDays
                : rt.package_days === 30
                ? 30
                : rt.package_days === 26
                ? 26
                : 22;
            const targetTripsPerDay = chosenDir === 'both' ? 2 : 1;
            const baseTotalForSeat =
              selection?.proposedFarePerRidePkr && selection.proposedFarePerRidePkr > 0
                ? Math.round(
                    selection.proposedFarePerRidePkr *
                      targetTripsPerDay *
                      targetDays *
                      computeSeatFareMultiplier(Math.max(1, chosenSeats.length)).multiplier
                  )
                : Number(rt.per_passenger_fare_pkr || 0) > 0
                ? Math.round(
                    Number(rt.per_passenger_fare_pkr) *
                      (chosenDir === 'both' ? 1 : 0.55) *
                      (targetDays / ([22, 26, 30].includes(Number(rt.package_days)) ? Number(rt.package_days) : 22)) *
                      computeSeatFareMultiplier(Math.max(1, chosenSeats.length)).multiplier
                  )
                : 0;
            const seatCtxPayload = {
              routeId: rt.id,
              routeTitle: rt.title || `${rt.start_address} → ${rt.end_address}`,
              partnerId: rt.partner_id,
              partnerName: rt.partner_name || 'Verified Captain',
              vehicleName: rt.vehicle_name || '',
              seatNumbers: chosenSeats,
              gender: chosenGender,
              tripDirection: chosenDir,
              bookingPackageType: chosenPkgType,
              packageDays: targetDays,
              baseTotalFarePkr: baseTotalForSeat > 0 ? baseTotalForSeat : undefined,
              lockedServiceType: preferredSvc,
            };
            const schedDays = rt.schedule_days?.length ? rt.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
            const pTime =
              chosenDir === 'return'
                ? rt.return_departure_time || '05:30 PM'
                : rt.pickup_first_time || rt.leave_home_time || '08:30 AM';
            const dTime =
              chosenDir === 'morning'
                ? rt.end_arrival_time || '09:15 AM'
                : rt.return_departure_time || rt.end_arrival_time || '05:30 PM';
            const nextPickup: MapPoint | null =
              pickup && userTouchedPickupRef.current
                ? pickup
                : rt.start_address && Number.isFinite(Number(rt.start_lat)) && Number.isFinite(Number(rt.start_lng))
                ? {
                    label: rt.start_address,
                    lat: Number(rt.start_lat),
                    lng: Number(rt.start_lng),
                  }
                : pickup;
            const nextDropoff: MapPoint | null =
              dropoff && userTouchedDropoffRef.current
                ? dropoff
                : rt.end_address && Number.isFinite(Number(rt.end_lat)) && Number.isFinite(Number(rt.end_lng))
                ? {
                    label: rt.end_address,
                    lat: Number(rt.end_lat),
                    lng: Number(rt.end_lng),
                  }
                : dropoff;

            setViewActiveTripTab(false);
            setConfirmedBooking(null);
            setSelectedRouteSeatContext(seatCtxPayload);
            setBookingMode('schedule');
            setServiceType(preferredSvc);
            setReturnJourney(chosenDir === 'both');
            setSelectedPackageDays(targetDays === 1 ? 22 : targetDays);
            setTravelDays(schedDays);
            setPickupTime(pTime);
            setDropoffTime(dTime);
            setStartDate((prev) => prev || new Date().toISOString().slice(0, 10));
            setPassengersCount(Math.max(1, chosenSeats.length));
            if (baseTotalForSeat > 0) {
              pendingAiOfferFareRef.current = baseTotalForSeat;
              setOfferedFare(baseTotalForSeat);
            }
            if (matchedVeh) setSelectedVehicleId(matchedVeh.id);
            if (nextPickup) setPickup(nextPickup);
            if (nextDropoff) setDropoff(nextDropoff);

            if (selection?.directConfirmBooked && nextPickup && nextDropoff) {
              void handleConfirmBooking({
                viaWhatsApp: false,
                override: {
                  bookingMode: 'schedule',
                  serviceType: preferredSvc,
                  pickup: nextPickup,
                  dropoff: nextDropoff,
                  vehicleId: matchedVeh?.id || selectedVehicle?.id,
                  proposedFarePkr: baseTotalForSeat > 0 ? baseTotalForSeat : undefined,
                  routeSeatContext: seatCtxPayload,
                  passengersCount: Math.max(1, chosenSeats.length),
                  returnJourney: chosenDir === 'both',
                  packageDays: targetDays === 1 ? 22 : targetDays,
                  travelDays: schedDays,
                  pickupTime: pTime,
                  dropoffTime: dTime,
                },
              });
              return;
            }

            if (nextDropoff) {
              setCurrentStep(5);
              setSubmitError(null);
              setReviewPaymentDropdownOpen(false);
              setShowReviewModal(true);
            } else {
              setCurrentStep(1);
            }
            toast.success(
              tr(
                lang,
                `Selected Seat #${chosenSeats.join(', #')} on ${rt.partner_name || 'Captain'}'s route. Review timing & confirm!`,
                `${rt.partner_name || 'کیپٹن'} کے روٹ پر سیٹ #${chosenSeats.join(', #')} منتخب ہو گئی۔ وقت چیک کر کے کنفرم کریں!`
              )
            );
          }}
          onOpenRouteBrowser={() => {
            setBookingMode('schedule');
            setRouteBrowserOpen(true);
          }}
          onGoToBookings={() =>
            onGoToBookings(isActiveBookingStatus(dashboardBookings[0]?.status) ? 'active' : 'pending')
          }
        />
      )}

      {/* STEP 1: FULL-SCREEN MAP PICKUP WITH FLOATING SIDE CONTROLS */}
      {!viewActiveTripTab && currentStep === 1 && (
        <div className={`relative flex-1 min-h-0 w-full h-[100dvh] md:h-screen overflow-hidden ${isDark ? 'bg-ds-obsidian-deep' : 'bg-ds-surface-warm'}`}>
          {/* 100% Full-Screen Background Map */}
          <div className="absolute inset-0 w-full h-full z-0">
            <StreetMap
              center={pickup ? [pickup.lat, pickup.lng] : [33.664963, 73.087013]}
              zoom={16}
              pickup={pickup}
              dropoff={null}
              route={null}
              showDemandLayer={false}
              centerPinMode
              hideMarkers
              partnerMarkers={bookingPartnerMarkers}
              partnerDisplayMode="public_minimal"
              fullBleed
              controlsLayout="side-rail"
              sideRailClass="left-3 top-1/2 -translate-y-1/2"
              heightClass="h-full w-full"
              onCenterChange={(lat, lng) => handleLiveMapCenterChange('pickup', lat, lng)}
              onMoveStateChange={(moving) => setIsMapPinMoving(moving)}
              onLocateUser={(lat, lng) => handleLiveMapCenterChange('pickup', lat, lng)}
            />
          </div>

          {/* Stationary Center Pickup Pin */}
          <StationaryMapPin variant="pickup" glyph="A" />

          {/* Floating Top Search Capsule */}
          <div className="absolute top-3 left-3 right-3 z-30 max-w-2xl mx-auto space-y-2 pointer-events-none">
            <div className={`pointer-events-auto rounded-2xl border px-3 py-2 flex items-center gap-2 shadow-xl backdrop-blur-md ${
              isDark ? 'bg-ds-obsidian/95 border-ds-gold/30' : 'bg-white/95 border-ds-border-warm'
            }`}>
              <button
                type="button"
                onClick={() => setCurrentStep(0)}
                aria-label={tr(lang, 'Back to Services', 'سروسز پر واپس')}
                className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                  isDark ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
              </button>
              <span className="w-7 h-7 rounded-full bg-ds-gold-bright text-ds-text font-mono font-bold text-xs flex items-center justify-center shrink-0 tabular-nums shadow-xs">
                1
              </span>
              <div className="flex-1 min-w-0">
                <LocationAutocomplete
                  compactBar
                  placeholder={tr(lang, 'Search area, sector, block, phase, street...', 'علاقہ، سیکٹر، بلاک، فیز یا سڑک تلاش کریں...')}
                  value={pickup}
                  pinColor="green"
                  onSelect={(pt) => {
                    if (pt) {
                      pendingAiOfferFareRef.current = null;
                      userTouchedPickupRef.current = true;
                      setPickup(pt);
                      setResolvingAddress(null);
                    }
                  }}
                  onUserPick={() => {
                    window.setTimeout(() => setCurrentStep(2), 260);
                  }}
                />
              </div>
              {activeBooking && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      activeBooking.booking_mode === 'go_now' &&
                      isPendingBookingStatus(activeBooking.status)
                    ) {
                      setBookingMode('go_now');
                      setConfirmedBooking(activeBooking);
                      setViewActiveTripTab(false);
                      setCurrentStep(7);
                      return;
                    }
                    setTrackedBookingId(activeBooking.id);
                    setViewActiveTripTab(true);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-ds-micro font-bold whitespace-nowrap shrink-0 ${
                    isPendingBookingStatus(activeBooking.status)
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-ds-obsidian text-ds-gold-bright'
                  }`}
                >
                  {isPendingBookingStatus(activeBooking.status)
                    ? tr(lang, 'Pending', 'پینڈنگ')
                    : tr(lang, 'Active', 'ایکٹیو')}
                </button>
              )}
            </div>

            {selectedRouteSeatContext && (
              <div className="pointer-events-auto rounded-xl px-3 py-2 bg-ds-surface-gold/95 backdrop-blur-md border border-ds-gold/50 text-ds-text flex items-center justify-between gap-2 text-xs shadow-lg">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="pr-no-recolor px-2 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright font-mono text-ds-2xs font-black shrink-0">
                    Seat #{selectedRouteSeatContext.seatNumbers.join(', #')} · {selectedRouteSeatContext.gender === 'ladies' ? tr(lang, 'Ladies', 'خواتین') : tr(lang, 'Gents', 'مرد')}
                  </span>
                  <span className="font-bold truncate">
                    {selectedRouteSeatContext.partnerName} · {selectedRouteSeatContext.routeTitle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRouteSeatContext(null)}
                  className="p-1 rounded-md text-zinc-600 hover:text-ds-text hover:bg-amber-200/50 shrink-0"
                  aria-label="Clear selected driver route"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Floating Right-Side Controls (Reset GPS + Service Toggle) */}
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() => {
                pendingAiOfferFareRef.current = null;
                userTouchedPickupRef.current = false;
                if (navigator.geolocation) {
                  navigator.geolocation.getCurrentPosition(
                    (pos) => handleLiveMapCenterChange('pickup', pos.coords.latitude, pos.coords.longitude),
                    () =>
                      setPickup({
                        label: 'Faizabad Interchange, Islamabad / Rawalpindi',
                        lat: 33.664963,
                        lng: 73.087013,
                      })
                  );
                }
              }}
              aria-label={tr(lang, 'Reset GPS', 'جی پی ایس ری سیٹ')}
              title={tr(lang, 'Reset GPS', 'جی پی ایس ری سیٹ')}
              className="pr-no-3d w-10 h-10 rounded-xl bg-white/95 border border-zinc-200 shadow-lg flex items-center justify-center text-ds-text hover:border-ds-gold transition-colors"
            >
              <Crosshair className="w-4 h-4 text-emerald-600" />
            </button>
            <button
              type="button"
              onClick={() =>
                setServiceType((prev) =>
                  prev === 'pick_and_drop'
                    ? 'ride_sharing'
                    : prev === 'ride_sharing'
                    ? 'fuel_sharing'
                    : 'pick_and_drop'
                )
              }
              className="pr-no-3d px-2.5 py-2 rounded-xl bg-white/95 border border-zinc-200 shadow-lg text-ds-2xs font-extrabold text-ds-text hover:border-ds-gold transition-colors"
            >
              {trService(lang, serviceType)} ▾
            </button>
          </div>

          {/* Floating Bottom Confirmation Card */}
          <div className="absolute bottom-3 left-3 right-3 z-30 max-w-2xl mx-auto pointer-events-none pb-[env(safe-area-inset-bottom)]">
            <div className="pointer-events-auto rounded-2xl border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text p-3.5 sm:p-4 shadow-2xl space-y-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-gold">
                  {tr(lang, 'PICKUP LOCATION', 'پِک اپ کا مقام')}
                </p>
                <p className="font-display font-bold text-ds-sm sm:text-ds-base leading-snug flex items-center gap-2 truncate text-ds-text">
                  {resolvingAddress === 'pickup' && (
                    <Loader2 className="w-3.5 h-3.5 text-ds-gold animate-spin shrink-0" />
                  )}
                  <span className="truncate">
                    {resolvingAddress === 'pickup' && (!pickup?.label || isRawCoordsLabel(pickup.label))
                      ? tr(lang, 'Updating address...', 'پتہ تلاش کیا جا رہا ہے...')
                      : pickup?.label && !isRawCoordsLabel(pickup.label)
                      ? pickup.label
                      : tr(lang, 'Drag map pin to set pickup', 'پک اپ کے لیے میپ پن گھمائیں')}
                  </span>
                </p>
              </div>

              <button
                type="button"
                disabled={!pickup}
                onClick={() => setCurrentStep(2)}
                className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm shadow-sm active:scale-[0.98] disabled:opacity-55 transition-colors"
              >
                {tr(lang, 'Confirm Pickup → Drop-off', 'پِک اپ کنفرم کریں ← ڈراپ آف')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: FULL-SCREEN MAP DROP-OFF WITH FLOATING SIDE CONTROLS */}
      {!viewActiveTripTab && currentStep === 2 && (
        <div className={`relative flex-1 w-full h-[100dvh] md:h-screen overflow-hidden ${isDark ? 'bg-ds-obsidian-deep' : 'bg-ds-surface-warm'}`}>
          {/* 100% Full-Screen Background Map */}
          <div className="absolute inset-0 w-full h-full z-0">
            <StreetMap
              center={dropoff ? [dropoff.lat, dropoff.lng] : pickup ? [pickup.lat, pickup.lng] : [33.7025, 72.9785]}
              zoom={14}
              pickup={pickup}
              dropoff={dropoff}
              route={route}
              showDemandLayer={false}
              centerPinMode
              hideMarkers={false}
              partnerMarkers={bookingPartnerMarkers}
              partnerDisplayMode="public_category"
              fullBleed
              controlsLayout="side-rail"
              sideRailClass="left-3 top-1/2 -translate-y-1/2"
              heightClass="h-full w-full"
              onCenterChange={(lat, lng) => handleLiveMapCenterChange('dropoff', lat, lng)}
              onMoveStateChange={(moving) => setIsMapPinMoving(moving)}
              onLocateUser={(lat, lng) => handleLiveMapCenterChange('dropoff', lat, lng)}
            />
          </div>

          {/* Stationary Center Drop-off Pin */}
          <StationaryMapPin variant="dropoff" glyph="B" />

          {/* Floating Top Search Capsule */}
          <div className="absolute top-3 left-3 right-3 z-30 max-w-2xl mx-auto space-y-2 pointer-events-none">
            <div className={`pointer-events-auto rounded-2xl border px-3 py-2 space-y-1.5 shadow-xl backdrop-blur-md ${
              isDark ? 'bg-ds-obsidian/95 border-ds-gold/30' : 'bg-white/95 border-ds-border-warm'
            }`}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  aria-label={tr(lang, 'Back to Pickup', 'پِک اپ پر واپس')}
                  className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    isDark ? 'border-zinc-700 text-zinc-200 hover:border-ds-gold' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                </button>
                <span className="w-7 h-7 rounded-full bg-red-600 text-white font-mono font-bold text-xs flex items-center justify-center shrink-0 tabular-nums shadow-xs">
                  2
                </span>
                <div className="flex-1 min-w-0">
                  <LocationAutocomplete
                    compactBar
                    placeholder={tr(lang, 'Search drop-off area, sector, plaza, road...', 'منزل کا علاقہ، سیکٹر، پلازہ یا سڑک تلاش کریں...')}
                    value={dropoff}
                    pinColor="red"
                    onSelect={(pt) => {
                      if (pt) {
                        pendingAiOfferFareRef.current = null;
                        userTouchedDropoffRef.current = true;
                        setDropoff(pt);
                        setResolvingAddress(null);
                      }
                    }}
                  />
                </div>
              </div>
              <div className={`flex items-center justify-between text-xs px-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className={`truncate max-w-[65%] text-left transition-colors ${isDark ? 'hover:text-white' : 'hover:text-ds-text'}`}
                >
                  <span className={`font-semibold ${isDark ? 'text-ds-gold-bright' : 'text-ds-text'}`}>A:</span>{' '}
                  {pickup?.label && !isRawCoordsLabel(pickup.label)
                    ? pickup.label
                    : tr(lang, 'Pickup Pin Set', 'پِک اپ پن سیٹ ہے')}
                </button>
                <span className={`font-mono font-bold tabular-nums shrink-0 ${isDark ? 'text-white' : 'text-ds-text'}`}>
                  {!dropoff
                    ? tr(lang, 'Set drop-off pin', 'منزل کی پن لگائیں')
                    : routeLoading
                    ? tr(lang, 'Calculating...', 'حساب ہو رہا ہے...')
                    : route
                    ? `${route.distanceKm} km · ~${route.durationMin} ${tr(lang, 'min', 'منٹ')}`
                    : tr(lang, 'Calculating...', 'حساب ہو رہا ہے...')}
                </span>
              </div>
            </div>

            {selectedRouteSeatContext && (
              <div className="pointer-events-auto rounded-xl border border-ds-gold bg-ds-surface-gold/95 backdrop-blur-md text-ds-text px-3 py-2 flex items-center justify-between gap-2 text-xs shadow-lg">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="pr-no-recolor px-2 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright font-mono text-ds-2xs font-black shrink-0">
                    Seat #{selectedRouteSeatContext.seatNumbers.join(', #')}
                  </span>
                  <span className="font-bold truncate">
                    {selectedRouteSeatContext.partnerName} ({selectedRouteSeatContext.vehicleName})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRouteSeatContext(null)}
                  className="text-ds-2xs font-extrabold text-zinc-600 hover:text-ds-text shrink-0"
                >
                  × {tr(lang, 'Clear', 'ہٹائیں')}
                </button>
              </div>
            )}

            {qrDriverBio && (
              <div className={`pointer-events-auto rounded-xl border p-2.5 space-y-2 backdrop-blur-md shadow-lg ${
                isDark ? 'bg-[#16151C]/95 border-ds-gold/50 text-white' : 'bg-ds-surface-warm/95 border-ds-gold text-ds-text'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {qrDriverBio.avatar_url ? (
                      <img
                        src={qrDriverBio.avatar_url}
                        alt={qrDriverBio.full_name}
                        className="w-10 h-10 rounded-xl object-cover border border-ds-gold shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-ds-obsidian text-ds-gold-bright font-display font-extrabold text-xs flex items-center justify-center shrink-0">
                        {(qrDriverBio.full_name || 'DR').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-ds-gold text-ds-text text-ds-3xs font-black uppercase tracking-wider shrink-0">
                          <QrCode className="w-2.5 h-2.5" />
                          {tr(lang, 'QR Boarded', 'QR تصدیق شدہ')}
                        </span>
                        <span className="font-display font-bold text-xs sm:text-sm truncate">
                          {qrDriverBio.full_name}
                        </span>
                        {qrDriverBio.verification_status === 'approved' && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <div className={`text-ds-micro font-mono truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {qrDriverBio.vehicle_name || getFleetCategoryShortLabel(qrDriverBio.vehicle_category_id, qrDriverBio.vehicle_name, lang)}
                        {qrDriverBio.vehicle_number ? ` · ${qrDriverBio.vehicle_number}` : ''}
                        {qrDriverBio.cnic_number ? ` · CNIC: ${qrDriverBio.cnic_number}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClearQrDriver?.();
                      setCurrentStep(0);
                    }}
                    className={`px-2 py-1 rounded-lg border text-ds-2xs font-bold shrink-0 ${
                      isDark ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {tr(lang, 'Exit QR', 'QR ختم')}
                  </button>
                </div>
                <CaptainTierProgressBar
                  completedTrips={qrDriverBio.completedTrips}
                  avgRating={qrDriverBio.avgRating}
                  ratingCount={qrDriverBio.ratingCount}
                  precomputed={qrDriverBio.captainTier}
                  lang={lang}
                  compact
                />
              </div>
            )}
          </div>

          {/* Floating Right-Side Controls (Locate GPS + Live Routes shortcut) */}
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (navigator.geolocation) {
                  navigator.geolocation.getCurrentPosition(
                    (pos) => handleLiveMapCenterChange('dropoff', pos.coords.latitude, pos.coords.longitude),
                    () => {}
                  );
                }
              }}
              aria-label={tr(lang, 'Locate me', 'میری لوکیشن')}
              title={tr(lang, 'Center on my GPS', 'میری لوکیشن')}
              className="pr-no-3d w-10 h-10 rounded-xl bg-white/95 border border-zinc-200 shadow-lg flex items-center justify-center text-ds-text hover:border-ds-gold transition-colors"
            >
              <Crosshair className="w-4 h-4 text-red-600" />
            </button>
            {bookingMode !== 'go_now' && dropoff && (
              <button
                type="button"
                onClick={() => setRouteBrowserOpen(true)}
                className="pr-no-3d px-2.5 py-2 rounded-xl bg-ds-obsidian/95 border border-ds-gold/60 shadow-lg text-ds-2xs font-extrabold text-ds-gold-bright inline-flex items-center gap-1"
              >
                <Route className="w-3.5 h-3.5 shrink-0" />
                <span>{tr(lang, 'Routes', 'روٹس')}</span>
              </button>
            )}
          </div>

          {/* Floating Bottom Drop-off Confirmation Card */}
          <div className="absolute bottom-3 left-3 right-3 z-30 max-w-2xl mx-auto pointer-events-none pb-[env(safe-area-inset-bottom)]">
            <div className="pointer-events-auto rounded-2xl border border-ds-border bg-ds-surface/95 backdrop-blur-md text-ds-text p-3.5 sm:p-4 shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-danger">
                    {tr(lang, 'DROP-OFF LOCATION', 'ڈراپ آف کا مقام')}
                  </p>
                  <p className="font-display font-bold text-ds-sm sm:text-ds-base leading-snug flex items-center gap-2 truncate text-ds-text">
                    {resolvingAddress === 'dropoff' && (
                      <Loader2 className="w-3.5 h-3.5 text-ds-danger animate-spin shrink-0" />
                    )}
                    <span className="truncate">
                      {!dropoff
                        ? tr(lang, 'Move map or tap to place drop-off pin', 'منزل کے لیے نقشہ گھمائیں یا ٹیپ کریں')
                        : resolvingAddress === 'dropoff' && (!dropoff.label || isRawCoordsLabel(dropoff.label))
                        ? tr(lang, 'Updating destination...', 'منزل کا پتہ تلاش کیا جا رہا ہے...')
                        : dropoff.label && !isRawCoordsLabel(dropoff.label)
                        ? dropoff.label
                        : tr(lang, 'Selected Drop-off Pin', 'منتخب شدہ ڈراپ آف مقام')}
                    </span>
                  </p>
                </div>

                <div className="text-right shrink-0 bg-ds-obsidian border border-ds-gold/50 text-white px-3 py-1.5 rounded-ds-xl">
                  <span className="block text-[10px] text-zinc-400">{tr(lang, 'Distance', 'فاصلہ')}</span>
                  <span className="font-mono font-bold text-ds-xs text-ds-gold-bright tabular-nums">
                    {!dropoff
                      ? '-- km'
                      : routeLoading || !route
                      ? '...'
                      : `${route.distanceKm} km`}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={!dropoff}
                onClick={() => {
                  if (selectedRouteSeatContext) {
                    // Direct seat-to-bill flow: skip Steps 3 & 4 straight to Final Billing screen
                    setCurrentStep(5);
                    setSubmitError(null);
                    setReviewPaymentDropdownOpen(false);
                    setShowReviewModal(true);
                  } else if (bookingMode === 'go_now') {
                    setCurrentStep(5);
                  } else {
                    if (!pickupTime) setPickupTime('09:00 AM');
                    if (!dropoffTime) setDropoffTime('06:00 PM');
                    if (!startDate) {
                      const now = new Date();
                      setStartDate(
                        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                      );
                    }
                    if (passengersCount < 1) setPassengersCount(1);
                    setScheduleSubStep('days');
                    setCurrentStep(3);
                  }
                }}
                className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm shadow-sm active:scale-[0.98] disabled:opacity-55 transition-colors"
              >
                {selectedRouteSeatContext
                  ? tr(lang, 'Confirm Drop-off → Final Bill', 'ڈراپ آف کنفرم کریں ← فائنل بل')
                  : tr(lang, 'Confirm Drop-off', 'ڈراپ آف کنفرم کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GUIDED SCHEDULED RIDE WIZARD: FULL-SCREEN ROUND WATCH -> CLEAN CALENDAR -> TRAVEL DAYS */}
      {!viewActiveTripTab && (currentStep === 3 || currentStep === 4) && (
        <ScheduledRideWizard
          lang={lang}
          subStep={scheduleSubStep}
          onChangeSubStep={(next) => setScheduleSubStep(next)}
          pickupLabel={extractShortAreaName(pickup?.label, tr(lang, 'Pickup', 'پِک اپ'), lang)}
          dropoffLabel={extractShortAreaName(dropoff?.label, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
          distanceKm={route?.distanceKm || 18.4}
          durationMin={route?.durationMin || 21}
          serviceType={serviceType}
          onChangeServiceType={(svc) => {
            pendingAiOfferFareRef.current = null;
            setServiceType(svc);
          }}
          returnJourney={returnJourney}
          onChangeReturnJourney={(isTwoWay) => {
            pendingAiOfferFareRef.current = null;
            setReturnJourney(isTwoWay);
          }}
          pickupTime={pickupTime || '09:00 AM'}
          dropoffTime={dropoffTime || '06:00 PM'}
          onChangePickupTime={(val) => setPickupTime(val)}
          onChangeDropoffTime={(val) => setDropoffTime(val)}
          startDate={startDate}
          onChangeStartDate={(iso) => setStartDate(iso)}
          selectedPackageDays={selectedPackageDays}
          travelDays={travelDays}
          onSelectPackagePreset={(daysCount, list) => {
            pendingAiOfferFareRef.current = null;
            setSelectedPackageDays(daysCount);
            setTravelDays(list);
          }}
          onToggleTravelDay={(day) => {
            if (travelDays.includes(day)) {
              if (travelDays.length > 1) {
                setTravelDays(travelDays.filter((d) => d !== day));
              }
            } else {
              setTravelDays((prev) => WEEK_DAYS.filter((d) => d === day || prev.includes(d)));
            }
          }}
          passengersCount={Math.max(1, passengersCount)}
          onChangePassengersCount={(count) => {
            pendingAiOfferFareRef.current = null;
            setPassengersCount(Math.max(1, count));
          }}
          onBackToDropoff={() => setCurrentStep(2)}
          onProceedToVehicles={() => {
            if (passengersCount < 1) setPassengersCount(1);
            setCurrentStep(5);
          }}
          onCheckMatchingRoutes={() => {
            void handleOpenMatchingRouteOrFleet();
          }}
          checkingMatchingRoutes={checkingMatchingRoutes}
          matchingRoutesCount={matchingRoutesCount}
        />
      )}

      {/* STEP 5: CHOOSE VEHICLE & FARE — CLEAN HORIZONTAL CARDS WITH INLINE - / + OFFER */}
      {!viewActiveTripTab && currentStep === 5 && (
        <div
          className={`max-w-2xl w-full mx-auto px-3 sm:px-5 pb-36 md:pb-32 space-y-3.5 ${
            hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-5'
          }`}
        >
          <div className="rounded-3xl border border-ds-border dark:border-zinc-800 bg-white dark:bg-ds-surface text-[#0D0D10] dark:text-ds-text p-3.5 sm:p-5 space-y-3.5 shadow-[0_4px_18px_rgba(13,13,16,0.05)]">
            <div className="flex items-start justify-between gap-2.5 pb-2.5 border-b border-ds-border dark:border-zinc-800">
              <div className="min-w-0 space-y-0.5">
                <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0D0D10] dark:text-white leading-tight">
                  {tr(lang, 'Choose Vehicle & Fare', 'گاڑی اور کرایہ منتخب کریں')}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
                  {tr(
                    lang,
                    'Tap any vehicle cleanly in place and set fare with - / +',
                    'اپنی پسندیدہ گاڑی چنیں اور - / + سے کرایہ سیٹ کریں'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2.5 py-1.5 rounded-xl border border-ds-border dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900 font-mono text-xs font-extrabold text-[#0D0D10] dark:text-white tabular-nums whitespace-nowrap">
                  {(route?.distanceKm || 18.4).toFixed(1)} km · ~{route?.durationMin || 21}m
                </span>
                <button
                  type="button"
                  onClick={() => setStep5SummaryCollapsed((prev) => !prev)}
                  aria-label={
                    step5SummaryCollapsed
                      ? tr(lang, 'Show route details', 'روٹ تفصیلات دکھائیں')
                      : tr(lang, 'Collapse route details', 'روٹ تفصیلات سمیٹیں')
                  }
                  className="pr-no-3d w-8 h-8 rounded-xl border border-ds-border dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900 hover:border-[#D4A017] text-[#0D0D10] dark:text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  {step5SummaryCollapsed ? (
                    <ChevronDown className="w-4 h-4 stroke-[2.5]" />
                  ) : (
                    <ChevronUp className="w-4 h-4 stroke-[2.5]" />
                  )}
                </button>
              </div>
            </div>

            {!step5SummaryCollapsed && pickup?.label && dropoff?.label && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                  {bookingMode === 'schedule'
                    ? `${selectedPackageDays} ${tr(lang, 'Days', 'دن')} · ${returnJourney ? tr(lang, '2-Way', 'دو طرفہ') : tr(lang, '1-Way', 'یک طرفہ')} · ${Math.max(1, passengersCount)} ${tr(lang, 'Seat', 'سیٹ')}`
                    : tr(lang, 'Instant Ride · Entire Vehicle', 'فوری رائیڈ · مکمل گاڑی')}
                </span>
                <button
                  type="button"
                  disabled={predictiveLoading}
                  onClick={() =>
                    void handleRunPredictiveRoute(
                      pickup.label,
                      dropoff.label,
                      route?.distanceKm || 18.4,
                      route?.durationMin || 21
                    )
                  }
                  className="pr-no-3d inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-surface-gold dark:bg-ds-surface-gold border border-[#E5CF8B] text-[#7A5700] dark:text-ds-gold-bright text-[11px] font-extrabold hover:border-[#DBA92F] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {predictiveLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{tr(lang, 'AI Smart Route Check', 'اے آئی اسمارٹ روٹ چیک')}</span>
                </button>
              </div>
            )}

            {predictiveRoute && (
              <div className="rounded-ds-2xl border border-ds-gold/50 bg-ds-surface-gold text-ds-text p-4 text-ds-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-ds-gold-deep dark:text-ds-gold-bright">
                  <span className="inline-flex items-center gap-1.5">
                    <Route className="w-4 h-4 shrink-0" />
                    {predictiveRoute.recommendedCorridor}
                  </span>
                  <span className="font-mono text-ds-micro text-emerald-600 dark:text-emerald-400 tabular-nums">
                    -{predictiveRoute.estimatedTimeSavedMin} min · +{predictiveRoute.fuelEfficiencyGainPct}% fuel
                  </span>
                </div>
                <p className="text-ds-xs text-ds-text-muted leading-relaxed">{predictiveRoute.advisorySummary}</p>
              </div>
            )}

            {qrDriverBio && (
              <div className="rounded-ds-2xl border-2 border-ds-gold bg-ds-surface-gold text-ds-text p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {qrDriverBio.avatar_url ? (
                      <img
                        src={qrDriverBio.avatar_url}
                        alt={qrDriverBio.full_name}
                        className="w-14 h-14 rounded-ds-2xl object-cover border-2 border-ds-gold shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-ds-2xl bg-ds-obsidian text-ds-gold-bright font-display font-extrabold text-ds-base flex items-center justify-center shrink-0">
                        {(qrDriverBio.full_name || 'DR').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-ds-sm bg-ds-gold text-ds-ink text-ds-2xs font-black uppercase tracking-wider">
                          <QrCode className="w-3 h-3" />
                          {tr(lang, 'QR Scanned Captain', 'QR اسکین شدہ کیپٹن')}
                        </span>
                        {qrDriverBio.verification_status === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-ds-2xs font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {tr(lang, 'Verified', 'تصدیق شدہ')}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-extrabold text-ds-sm sm:text-ds-base truncate">
                        {qrDriverBio.full_name}
                      </h3>
                      <p className="text-ds-xs font-mono truncate text-ds-text-muted">
                        {tr(lang, 'CNIC:', 'شناختی کارڈ:')} {qrDriverBio.cnic_number || tr(lang, 'Verified on File', 'تصدیق شدہ')}
                      </p>
                      <p className="text-ds-xs font-bold text-ds-gold-deep dark:text-ds-gold-bright truncate">
                        {qrDriverBio.vehicle_name || getFleetCategoryShortLabel(qrDriverBio.vehicle_category_id, qrDriverBio.vehicle_name, lang)}
                        {qrDriverBio.vehicle_number ? ` · ${qrDriverBio.vehicle_number}` : ''}
                        {qrDriverBio.city ? ` · ${qrDriverBio.city}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onClearQrDriver?.()}
                    className="pr-no-3d min-h-ds-touch-sm px-3.5 py-1.5 rounded-ds-xl border border-ds-border-strong bg-ds-surface text-ds-text text-ds-xs font-bold shrink-0 transition-colors"
                  >
                    {tr(lang, 'Unlock All Cars', 'دیگر گاڑیاں کھولیں')}
                  </button>
                </div>
                <CaptainTierProgressBar
                  completedTrips={qrDriverBio.completedTrips}
                  avgRating={qrDriverBio.avgRating}
                  ratingCount={qrDriverBio.ratingCount}
                  precomputed={qrDriverBio.captainTier}
                  lang={lang}
                />
              </div>
            )}

            {/* Stable Vertical Fleet Selection Cards — Selected Vehicle Stays In Place & Expands Smoothly */}
            <div className="space-y-2.5">
              {vehiclesList.map((vehicle, idx) => {
                const active = selectedVehicleId === vehicle.id;
                const lockedOutByQr = Boolean(lockedQrVehicleCategoryId && vehicle.id !== lockedQrVehicleCategoryId);
                const vehicleCalc = calculateVehiclePrice(vehicle);
                const fareStep = bookingMode === 'schedule' ? 200 : 50;
                const detailsOpen = expandedRateCardId === vehicle.id;
                const cleanTitle = lang === 'ur' ? vehicle.name : vehicle.name.split('·')[0].trim();
                const etaMin = 3 + (idx % 4) * 2;
                const hasAc = !vehicle.slug.includes('bike') && !vehicle.slug.includes('rickshaw');
                const bagsCount =
                  vehicle.slug.includes('suv') || vehicle.slug.includes('van')
                    ? 4
                    : vehicle.slug.includes('bike')
                    ? 1
                    : 3;
                const maxRecommendedFare = Math.round(vehicleCalc.totalPrice * 1.35);

                const selectVehicleStable = () => {
                  if (lockedOutByQr) return;
                  pendingAiOfferFareRef.current = null;
                  setSelectedVehicleId(vehicle.id);
                  window.requestAnimationFrame(() => {
                    step5VehicleCardRefs.current[vehicle.id]?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'nearest',
                    });
                  });
                };

                return (
                  <div
                    ref={(el) => {
                      step5VehicleCardRefs.current[vehicle.id] = el;
                    }}
                    key={vehicle.id}
                    role="button"
                    tabIndex={lockedOutByQr ? -1 : 0}
                    aria-disabled={lockedOutByQr}
                    onClick={selectVehicleStable}
                    onKeyDown={(e) => {
                      if (lockedOutByQr) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectVehicleStable();
                      }
                    }}
                    className={`pr-no-3d w-full rounded-[1.35rem] p-3 sm:p-3.5 transition-all duration-200 space-y-2.5 ${
                      lockedOutByQr
                        ? 'opacity-40 cursor-not-allowed border border-ds-border dark:border-zinc-800 bg-ds-surface-alt dark:bg-zinc-900/50'
                        : active
                        ? 'cursor-pointer border-2 border-[#D4A017] bg-white dark:bg-[#17150F] shadow-[0_12px_28px_-10px_rgba(212,160,23,0.38)] ring-1 ring-[#D4A017]/25 relative z-10'
                        : 'cursor-pointer border border-ds-border dark:border-[#D4A017]/24 bg-white dark:bg-[#12141D] hover:border-[#D4A017]/70 shadow-[0_6px_18px_-10px_rgba(13,13,16,0.08)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                      {/* Left Framed Vehicle Thumbnail — Jet-Black Illuminated Gold Showroom Frame (100% Uncropped) */}
                      <button
                        type="button"
                        disabled={lockedOutByQr}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (lockedOutByQr) return;
                          pendingAiOfferFareRef.current = null;
                          setSelectedVehicleId(vehicle.id);
                          setExpandedRateCardId((prev) => (prev === vehicle.id ? null : vehicle.id));
                        }}
                        aria-label={tr(lang, `View ${cleanTitle} details`, `${cleanTitle} کی تفصیل دیکھیں`)}
                        className={`pr-no-3d relative w-28 h-[4.5rem] sm:w-32 sm:h-[4.75rem] rounded-2xl bg-gradient-to-b from-white to-[#EEF2F7] border flex items-center justify-center shrink-0 overflow-hidden transition-colors cursor-pointer shadow-[0_6px_14px_-8px_rgba(13,13,16,0.22)] ${
                          active ? 'border-[#D4A017] ring-1 ring-[#D4A017]/35' : 'border-[#D4A017]/40 hover:border-[#D4A017]'
                        }`}
                      >
                        <VehicleImage
                          src={vehicle.image_url}
                          alt={vehicle.name}
                          categorySlug={vehicle.slug || vehicle.id}
                          className="w-full h-full !rounded-2xl"
                        />
                        <span className="absolute bottom-1 right-1 z-20 w-4.5 h-4.5 rounded-full bg-white/90 border border-[#D4A017]/60 flex items-center justify-center text-[#8F6400] shadow-xs">
                          <Maximize2 className="w-2.5 h-2.5" />
                        </span>
                      </button>

                      {/* Middle Title + Details Pill + Compact Meta + Clear Fare Mode Tag */}
                      <div className="min-w-0 flex-1 space-y-1 text-start">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="block font-display text-[15px] sm:text-base font-extrabold leading-tight truncate text-[#0D0D10] dark:text-white">
                            {cleanTitle}
                          </span>
                          <button
                            type="button"
                            disabled={lockedOutByQr}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (lockedOutByQr) return;
                              setExpandedRateCardId((prev) => (prev === vehicle.id ? null : vehicle.id));
                            }}
                            className={`pr-no-3d shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10.5px] font-extrabold transition-colors cursor-pointer ${
                              detailsOpen
                                ? 'bg-[#0D0D10] border-[#DBA92F] text-[#F5D680]'
                                : 'bg-white dark:bg-zinc-950 border-[#E5DEC9] dark:border-zinc-700 text-[#9A6E08] dark:text-[#F5D680] hover:border-[#DBA92F]'
                            }`}
                          >
                            <Info className="w-3 h-3 shrink-0" />
                            <span>{tr(lang, 'Details', 'تفصیل')}</span>
                          </button>
                        </div>
                        <span className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                          {vehicle.seating_capacity} {tr(lang, 'seats', 'سیٹیں')} ·{' '}
                          {bookingMode === 'schedule'
                            ? `${selectedPackageDays}d`
                            : `${etaMin}m`}{' '}
                          · Rs {vehicleCalc.ratePerKm}/km
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#9A6E08] dark:text-[#F5D061] uppercase tracking-wide">
                          {bookingMode === 'go_now'
                            ? tr(lang, 'Instant · Entire Vehicle', 'فوری · مکمل گاڑی')
                            : serviceType === 'pick_and_drop' && !selectedRouteSeatContext
                            ? tr(
                                lang,
                                `Pick & Drop · ${returnJourney ? '2-Way' : '1-Way'} · ${Math.max(1, passengersCount)} Seat${passengersCount > 1 ? 's' : ''}${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% Off)` : ''}`,
                                `پک اینڈ ڈراپ · ${returnJourney ? 'دو طرفہ' : 'یک طرفہ'} · ${Math.max(1, passengersCount)} سیٹ${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% ڈسکاؤنٹ)` : ''}`
                              )
                            : serviceType === 'ride_sharing'
                            ? tr(
                                lang,
                                `Ride Share · ${Math.max(1, passengersCount)} Seat${passengersCount > 1 ? 's' : ''}${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% Off)` : ''}`,
                                `رائیڈ شیئرنگ · ${Math.max(1, passengersCount)} سیٹ${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% ڈسکاؤنٹ)` : ''}`
                              )
                            : tr(
                                lang,
                                `Fuel Split · ${Math.max(1, passengersCount)} Seat${passengersCount > 1 ? 's' : ''}${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% Off)` : ''}`,
                                `فیول شیئرنگ · ${Math.max(1, passengersCount)} سیٹ${vehicleCalc.seatPricing.discountPct > 0 ? ` (${vehicleCalc.seatPricing.discountPct}% ڈسکاؤنٹ)` : ''}`
                              )}
                        </span>
                      </div>

                      {/* Right Price (Unselected) + Circular Gold Check Radio */}
                      <div className="shrink-0 flex items-center gap-2">
                        {!active && (
                          <span className="font-mono font-black text-xs sm:text-sm text-[#0D0D10] dark:text-white tabular-nums">
                            Rs. {vehicleCalc.totalPrice.toLocaleString()}
                          </span>
                        )}
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-colors ${
                            active
                              ? 'pr-no-recolor bg-gradient-to-br from-[#F5D061] to-[#C89614] border-[#A6780E] text-[#0D0D10]'
                              : 'border-[#D4A017]/45 bg-transparent'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                      </div>
                    </div>

                    {/* Expandable Inline Details Breakdown */}
                    {detailsOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-xl border border-ds-border dark:border-zinc-700 bg-white dark:bg-zinc-950/90 px-3 py-2 text-[11px] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#0D0D10] dark:text-zinc-200">
                          <span className="px-2 py-0.5 rounded-md bg-ds-surface-alt dark:bg-zinc-900 border border-ds-border dark:border-zinc-700">
                            {vehicle.seating_capacity} {tr(lang, 'Seats', 'سیٹیں')}
                          </span>
                          {hasAc && (
                            <span className="px-2 py-0.5 rounded-md bg-ds-surface-alt dark:bg-zinc-900 border border-ds-border dark:border-zinc-700">
                              AC
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-ds-surface-alt dark:bg-zinc-900 border border-ds-border dark:border-zinc-700">
                            {bagsCount} {tr(lang, 'Bags', 'بیگ')}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-ds-surface-gold dark:bg-zinc-900 border border-[#E5CF8B] text-[#7A5700] dark:text-[#F5D680] font-mono tabular-nums">
                            Rs {vehicleCalc.ratePerKm}/km
                          </span>
                        </div>
                        <p className="text-zinc-500 dark:text-zinc-400 leading-snug">
                          {bookingMode === 'schedule'
                            ? tr(
                                lang,
                                `Estimated monthly fare: Rs ${vehicleCalc.totalPrice.toLocaleString()} (${selectedPackageDays} days · ${returnJourney ? '2-Way' : '1-Way'}).`,
                                `تخمینی ماہانہ کرایہ: ${vehicleCalc.totalPrice.toLocaleString()} روپے (${selectedPackageDays} دن · ${returnJourney ? 'دو طرفہ' : 'یک طرفہ'})۔`
                              )
                            : tr(
                                lang,
                                `Estimated instant fare: Rs ${vehicleCalc.totalPrice.toLocaleString()} · Verified captain nearby (~${etaMin} min).`,
                                `تخمینی فوری کرایہ: ${vehicleCalc.totalPrice.toLocaleString()} روپے · قریبی تصدیق شدہ کیپٹن (~${etaMin} منٹ)۔`
                              )}
                        </p>
                      </div>
                    )}

                    {/* Direct Inline YOUR FARE OFFER - / + Controls Inside Selected Card */}
                    <AnimatePresence initial={false}>
                      {active && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="pt-2.5 border-t border-ds-border dark:border-zinc-700/80 flex items-center justify-between gap-2">
                            <div className="min-w-0 text-start">
                              <span className="block text-[10.5px] font-extrabold uppercase tracking-wider text-[#9A6E08] dark:text-[#F5D680]">
                                {tr(lang, 'Your Fare Offer', 'آپ کا کرایہ')}
                              </span>
                              <span className="block text-[10.5px] font-mono font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                                Rs {minOfferFare.toLocaleString()} – Rs {Math.max(offeredFare, maxRecommendedFare).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={submitting || offeredFare <= minOfferFare}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  pendingAiOfferFareRef.current = null;
                                  setOfferedFare((f) => Math.max(minOfferFare, f - fareStep));
                                }}
                                aria-label={tr(lang, 'Decrease fare', 'کرایہ کم کریں')}
                                className="pr-no-3d w-9 h-9 rounded-xl border border-ds-border dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-[#DBA92F] text-[#0D0D10] dark:text-white flex items-center justify-center font-black disabled:opacity-35 transition-colors active:scale-95 cursor-pointer"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="font-display text-base sm:text-lg font-black tabular-nums min-w-[5.75rem] text-center text-[#0D0D10] dark:text-white">
                                Rs {offeredFare.toLocaleString()}
                              </span>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  pendingAiOfferFareRef.current = null;
                                  setOfferedFare((f) => f + fareStep);
                                }}
                                aria-label={tr(lang, 'Increase fare', 'کرایہ بڑھائیں')}
                                className="pr-no-3d w-9 h-9 rounded-xl border border-ds-border dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-[#DBA92F] text-[#0D0D10] dark:text-white flex items-center justify-center font-black disabled:opacity-35 transition-colors active:scale-95 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>

            {/* Compact Inline Payment Selection for Instant Rides only (Scheduled rides use top-right dropdown on Final Review) */}
            {bookingMode === 'go_now' && (
              <div className="rounded-ds-2xl border border-ds-border bg-ds-surface-alt p-3.5 space-y-2">
                <span className="block text-ds-2xs font-extrabold uppercase tracking-wider text-ds-text-muted">
                  {tr(lang, 'Payment Method', 'ادائیگی کا طریقہ')}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'cash', label: tr(lang, 'Cash', 'نقد') },
                    { id: 'wallet', label: tr(lang, 'Wallet', 'والٹ') },
                    { id: 'jazzcash_easypaisa', label: tr(lang, 'JazzCash', 'جاز کیش') },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPaymentMethod(p.id as any)}
                      className={`pr-no-3d py-2 px-2.5 rounded-xl border-2 text-xs font-extrabold transition-colors ${
                        paymentMethod === p.id
                          ? 'border-ds-gold bg-ds-surface-gold text-ds-text'
                          : 'border-ds-border bg-ds-surface text-ds-text-muted'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {submitError && (
              <div className="p-3.5 rounded-ds-xl bg-ds-danger/10 border border-ds-danger/40 text-ds-xs font-semibold text-ds-danger flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}
          </div>

          {/* Consistent Pinned Bottom Action Bar anchored cleanly at bottom edge */}
          <div className="fixed bottom-0 left-0 right-0 md:left-64 z-30 bg-white/97 dark:bg-ds-obsidian/97 border-t border-zinc-200/80 dark:border-zinc-800 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
            <div className="relative max-w-lg mx-auto space-y-1.5">
              <div className="absolute -top-6 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full border border-ds-gold/60 bg-ds-surface shadow-sm px-1.5 py-0.5">
                <button
                  type="button"
                  onClick={() => window.scrollBy({ top: -240, behavior: 'smooth' })}
                  aria-label={tr(lang, 'Scroll vehicles up', 'گاڑیاں اوپر اسکرول کریں')}
                  className="pr-no-3d w-5 h-5 rounded-full hover:bg-ds-surface-gold flex items-center justify-center text-ds-gold-deep dark:text-ds-gold-bright cursor-pointer"
                >
                  <ChevronsUp className="w-3.5 h-3.5 text-ds-gold" />
                </button>
                <span className="text-[10px] font-extrabold text-ds-gold-deep dark:text-ds-gold-bright px-0.5 whitespace-nowrap">
                  {tr(lang, 'Browse Cars', 'گاڑیاں دیکھیں')}
                </span>
                <button
                  type="button"
                  onClick={() => window.scrollBy({ top: 240, behavior: 'smooth' })}
                  aria-label={tr(lang, 'Scroll vehicles down', 'گاڑیاں نیچے اسکرول کریں')}
                  className="pr-no-3d w-5 h-5 rounded-full hover:bg-ds-surface-gold flex items-center justify-center text-ds-gold-deep dark:text-ds-gold-bright cursor-pointer"
                >
                  <ChevronsDown className="w-3.5 h-3.5 text-ds-gold" />
                </button>
              </div>

              <div className="flex items-center justify-between text-xs px-0.5">
                <span className="font-extrabold truncate text-[#0D0D10] dark:text-white">
                  {selectedVehicle?.name || 'Economy'}
                </span>
                <span className="font-mono font-black text-[#0D0D10] dark:text-[#FFD000] tabular-nums shrink-0">
                  Rs. {offeredFare.toLocaleString()}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (bookingMode === 'go_now') {
                      setCurrentStep(2);
                    } else {
                      setScheduleSubStep('trip_type');
                      setCurrentStep(3);
                    }
                  }}
                  className="pr-no-3d min-h-[50px] px-4 sm:px-5 py-3 rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-900 hover:bg-zinc-100 text-[#0D0D10] dark:text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <ChevronLeft className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  <span>{tr(lang, 'Back', 'واپس')}</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (bookingMode === 'schedule') {
                      setSubmitError(null);
                      setReviewPaymentDropdownOpen(false);
                      setShowReviewModal(true);
                    } else {
                      void handleConfirmBooking({ viaWhatsApp: false });
                    }
                  }}
                  className="pr-no-3d pr-no-recolor flex-1 min-h-[50px] px-5 py-3 rounded-2xl bg-[#FFD000] hover:bg-[#f2c500] text-[#0D0D10] font-extrabold text-[15px] inline-flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(255,208,0,0.35)] active:scale-[0.985] disabled:opacity-55 transition-all cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{tr(lang, 'Confirming...', 'کنفرم ہو رہا ہے...')}</span>
                    </>
                  ) : bookingMode === 'schedule' ? (
                    <>
                      <span>{tr(lang, 'Review Final Bill', 'فائنل بل دیکھیں')}</span>
                      <ArrowRight className={`w-4 h-4 stroke-[2.5] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{tr(lang, 'Confirm Ride', 'رائیڈ کنفرم کریں')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: BILLING, EMBEDDED ROUTE MAP & COHESIVE FINAL FARE SUMMARY */}
      {!viewActiveTripTab && currentStep === 6 && (
        <div
          className={`max-w-5xl w-full mx-auto px-3 sm:px-6 pb-24 md:pb-10 ${
            hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-5'
          }`}
        >
          <div className="rounded-ds-3xl border border-ds-border bg-ds-surface text-ds-text p-4 sm:p-6 space-y-5 shadow-sm">
            {/* Clean Step Header */}
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-ds-gold text-ds-ink font-mono font-extrabold text-ds-xs flex items-center justify-center shrink-0">
                6
              </span>
              <div className="min-w-0">
                <p className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                  {tr(lang, 'Final Summary', 'حتمی خلاصہ')}
                </p>
                <h2 className="font-display text-ds-lg sm:text-ds-xl font-extrabold text-ds-text leading-snug">
                  {tr(lang, 'Billing & Final Confirmation', 'بلنگ اور حتمی تصدیق')}
                </h2>
              </div>
            </div>

            {/* Embedded Route Map Container Strictly Adhering to Global Design System */}
            {pickup && dropoff && (
              <div className="rounded-ds-2xl border border-ds-border bg-ds-surface-alt p-3 sm:p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-text-muted">
                    {tr(lang, 'Confirmed Route Preview', 'تصدیق شدہ روٹ کا نقشہ')}
                  </span>
                  <span className="font-mono text-ds-xs font-bold text-ds-text tabular-nums">
                    {route?.distanceKm || 18.4} km · ~{route?.durationMin || 21} {tr(lang, 'min', 'منٹ')}
                  </span>
                </div>
                <StreetMap
                  center={[(pickup.lat + dropoff.lat) / 2, (pickup.lng + dropoff.lng) / 2]}
                  zoom={12}
                  pickup={pickup}
                  dropoff={dropoff}
                  route={route}
                  partnerMarkers={bookingPartnerMarkers}
                  partnerDisplayMode="public_category"
                  showDemandLayer={false}
                  controlsLayout="default"
                  heightClass="h-[15rem] sm:h-[17rem]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column (7 cols): SINGLE CLEAN COHESIVE FINAL FARE SUMMARY CARD */}
              <div className="lg:col-span-7">
                <div className="rounded-ds-2xl border border-ds-border bg-ds-surface-alt overflow-hidden divide-y divide-ds-border">
                  {/* Cohesive Card Header */}
                  <div className="p-4 sm:p-5 bg-ds-surface flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-20 h-13 rounded-xl border border-[#D4A017]/50 bg-gradient-to-b from-white to-[#EEF2F7] flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                        <VehicleImage
                          src={selectedVehicle?.image_url}
                          alt={selectedVehicle?.name || 'Vehicle'}
                          categorySlug={selectedVehicle?.slug || selectedVehicle?.id}
                          className="w-full h-full !rounded-xl"
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <span className="block text-ds-micro font-extrabold uppercase tracking-wider text-ds-gold-deep dark:text-ds-gold-bright">
                          {bookingMode === 'go_now'
                            ? tr(lang, 'Instant Ride Summary', 'انسٹنٹ رائیڈ کا خلاصہ')
                            : tr(lang, 'Monthly Commute Summary', 'ماہانہ سفر کا خلاصہ')}
                        </span>
                        <h3 className="font-display text-ds-base sm:text-ds-lg font-extrabold text-ds-text truncate">
                          {selectedVehicle?.name || 'Economy'} · {trService(lang, serviceType)}
                        </h3>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-ds-lg bg-ds-surface-gold border border-ds-gold/50 text-ds-gold-deep dark:text-ds-gold-bright font-bold text-ds-micro shrink-0">
                      {bookingMode === 'go_now'
                        ? tr(lang, 'Entire Vehicle', 'مکمل گاڑی')
                        : `${selectedRouteSeatContext ? `${tr(lang, 'Route Seat', 'روٹ سیٹ')} · ` : ''}${
                            Math.max(1, passengersCount) >= 3
                              ? tr(lang, `${Math.max(1, passengersCount)} Seats · 5% Off`, `${Math.max(1, passengersCount)} سیٹیں · 5% رعایت`)
                              : Math.max(1, passengersCount) === 2
                              ? tr(lang, '2 Seats', '2 سیٹیں')
                              : tr(lang, '1 Seat', '1 سیٹ')
                          }`}
                    </span>
                  </div>

                  {/* Route & Schedule Details */}
                  <div className="p-4 sm:p-5 space-y-3 text-ds-xs sm:text-ds-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <span className="block text-ds-2xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          {tr(lang, 'Pickup (A)', 'پِک اپ (A)')}
                        </span>
                        <p className="font-semibold text-ds-text leading-snug">{pickup?.label}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCurrentStep(1)}
                        className="pr-no-3d shrink-0 p-1.5 rounded-ds-sm text-ds-text-muted hover:text-ds-gold transition-colors"
                        aria-label={tr(lang, 'Edit pickup', 'پِک اپ تبدیل کریں')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <span className="block text-ds-2xs font-extrabold uppercase tracking-wider text-ds-danger">
                          {tr(lang, 'Drop-off (B)', 'ڈراپ آف (B)')}
                        </span>
                        <p className="font-semibold text-ds-text leading-snug">{dropoff?.label}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCurrentStep(2)}
                        className="pr-no-3d shrink-0 p-1.5 rounded-ds-sm text-ds-text-muted hover:text-ds-gold transition-colors"
                        aria-label={tr(lang, 'Edit drop-off', 'ڈراپ آف تبدیل کریں')}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="pt-2 border-t border-ds-border grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-ds-xs">
                      <div className="flex justify-between sm:block gap-2">
                        <span className="text-ds-text-muted font-medium block">{tr(lang, 'Timing', 'وقت')}</span>
                        <span className="font-mono font-bold text-ds-text tabular-nums">
                          {bookingMode === 'go_now'
                            ? tr(lang, 'Immediate Dispatch', 'فوری روانگی')
                            : `${pickupTime} → ${dropoffTime}`}
                        </span>
                      </div>
                      <div className="flex justify-between sm:block gap-2">
                        <span className="text-ds-text-muted font-medium block">{tr(lang, 'Schedule', 'شیڈول')}</span>
                        <span className="font-semibold text-ds-text">
                          {bookingMode === 'go_now'
                            ? tr(lang, 'One-time Point-to-Point', 'یک طرفہ فوری سفر')
                            : `${startDate} · ${selectedPackageDays}${tr(lang, 'd', 'دن')} (${travelDays.map((d) => trDay(lang, d)).join(', ')})`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Clean Tabular Fare Breakdown & Emphasized Total */}
                  <div className="p-4 sm:p-5 space-y-2.5 text-ds-xs">
                    {bookingMode === 'go_now' ? (
                      <>
                        <div className="flex justify-between gap-2 font-mono tabular-nums">
                          <span className="text-ds-text-muted">{tr(lang, 'Trip distance', 'سفر کا فاصلہ')}</span>
                          <span className="font-bold text-ds-text">{route?.distanceKm || 18.4} km</span>
                        </div>
                        <div className="flex justify-between gap-2 font-mono tabular-nums">
                          <span className="text-ds-text-muted">{tr(lang, 'Vehicle rate per km', 'گاڑی ریٹ فی کلومیٹر')}</span>
                          <span className="font-bold text-ds-text">
                            Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 55}/km
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between items-center gap-2 font-mono tabular-nums">
                          <span className="text-ds-text-muted shrink-0">{tr(lang, 'Monthly distance', 'ماہانہ فاصلہ')}</span>
                          <span className="text-right font-bold text-ds-text">
                            {route?.distanceKm || 18.4} km × {returnJourney ? 2 : 1} × {selectedPackageDays}{tr(lang, 'd', 'دن')} ={' '}
                            {Math.round((route?.distanceKm || 18.4) * (returnJourney ? 2 : 1) * selectedPackageDays * 10) / 10} km
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2 font-mono tabular-nums">
                          <span className="text-ds-text-muted">{tr(lang, 'Per-seat fare', 'فی سیٹ کرایہ')}</span>
                          <span className="font-bold text-ds-text">
                            Rs {(selectedVehicle ? calculateVehiclePrice(selectedVehicle).singleSeatTotal : referenceFare).toLocaleString()} (Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 25}/km)
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-2 font-mono tabular-nums">
                          <span className="text-ds-text-muted">{tr(lang, 'Seats / Multiplier', 'سیٹیں / حساب')}</span>
                          <span className="font-bold text-ds-gold-deep dark:text-ds-gold-bright">
                            {Math.max(1, passengersCount) >= 3
                              ? tr(
                                  lang,
                                  `× ${Math.max(1, passengersCount)} seats (-5% = -Rs ${(selectedVehicle ? calculateVehiclePrice(selectedVehicle).discountSavings : 0).toLocaleString()})`,
                                  `× ${Math.max(1, passengersCount)} سیٹیں (5% رعایت: -Rs ${(selectedVehicle ? calculateVehiclePrice(selectedVehicle).discountSavings : 0).toLocaleString()})`
                                )
                              : Math.max(1, passengersCount) === 2
                              ? tr(lang, '× 2 seats (Double)', '× 2 سیٹیں (ڈبل کرایہ)')
                              : tr(lang, '× 1 seat', '× 1 سیٹ')}
                          </span>
                        </div>
                      </>
                    )}

                    <div className="pt-3 border-t border-ds-border flex items-baseline justify-between gap-2">
                      <span className="text-ds-sm font-bold text-ds-text">
                        {bookingMode === 'go_now'
                          ? tr(lang, 'Reference Trip Fare', 'مقررہ سفر کا کرایہ')
                          : tr(lang, 'Reference Monthly Fare', 'مقررہ ماہانہ کرایہ')}
                      </span>
                      <span className="font-display text-ds-xl font-black tabular-nums text-ds-text">
                        Rs {referenceFare.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Integrated Final Offered Fare Controls & Live Demand */}
                  <div className="p-4 sm:p-5 bg-ds-surface space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-ds-sm text-ds-text">
                          {tr(lang, 'Your Final Fare Offer', 'آپ کی حتمی کرایہ آفر')}
                        </p>
                        <p className="text-ds-micro text-ds-text-muted">
                          {tr(lang, 'Adjust up to 10% below reference fare', 'مقررہ کرایہ سے 10 فیصد تک کم آفر کر سکتے ہیں')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setOfferedFare((f) => Math.max(minOfferFare, f - (bookingMode === 'go_now' ? 50 : 250)))}
                          aria-label="Decrease offered fare"
                          className="pr-no-3d w-10 h-10 rounded-ds-xl border border-ds-border-strong bg-ds-surface-alt text-ds-text hover:border-ds-gold flex items-center justify-center transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <div className="text-center min-w-[6.5rem]">
                          <span className="font-display text-ds-2xl font-black tabular-nums text-ds-gold-deep dark:text-ds-gold-bright block leading-none">
                            Rs {offeredFare.toLocaleString()}
                          </span>
                          <span className="block text-ds-2xs font-semibold text-ds-text-muted mt-1">
                            {offeredFare === referenceFare
                              ? tr(lang, 'Standard rate', 'معیاری ریٹ')
                              : offeredFare < referenceFare
                              ? `-Rs ${(referenceFare - offeredFare).toLocaleString()} ${tr(lang, 'off', 'رعایت')}`
                              : `+Rs ${(offeredFare - referenceFare).toLocaleString()} ${tr(lang, 'bonus', 'اضافی')}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOfferedFare((f) => f + (bookingMode === 'go_now' ? 50 : 250))}
                          aria-label="Increase offered fare"
                          className="pr-no-3d w-10 h-10 rounded-ds-xl border border-ds-border-strong bg-ds-surface-alt text-ds-text hover:border-ds-gold flex items-center justify-center transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isPickAndDropMinLocked && (
                      <div className="rounded-ds-xl border border-amber-400/70 bg-amber-50/90 dark:bg-amber-950/35 px-3 py-2.5 text-ds-micro space-y-2">
                        <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200 font-semibold leading-snug">
                          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            {tr(
                              lang,
                              `Pick & Drop minimum monthly fare for ${selectedVehicle ? getFleetCategoryShortLabel(selectedVehicle.name) : 'this vehicle'} is locked at Rs. ${selectedVehicleMinFloorPkr.toLocaleString()} (scales higher automatically on longer routes). Want a lower fare? Switch to Ride Sharing or Fuel Sharing:`,
                              `${selectedVehicle ? getFleetCategoryShortLabel(selectedVehicle.name) : 'اس گاڑی'} کے لیے پک اینڈ ڈراپ کا کم از کم ماہانہ کرایہ Rs. ${selectedVehicleMinFloorPkr.toLocaleString()} پر لاک ہے (زیادہ فاصلے پر کرایہ خودکار بڑھ جائے گا)۔ کم کرایہ کے لیے رائیڈ شیئرنگ یا فیول شیئرنگ منتخب کریں:`
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 ps-6">
                          <button
                            type="button"
                            onClick={() => {
                              pendingAiOfferFareRef.current = null;
                              setServiceType('ride_sharing');
                            }}
                            className="pr-no-3d px-2.5 py-1 rounded-lg bg-[#0D0D10] text-[#F5D680] text-[11px] font-extrabold cursor-pointer"
                          >
                            {tr(lang, 'Switch to Ride Sharing', 'رائیڈ شیئرنگ چنیں')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pendingAiOfferFareRef.current = null;
                              setServiceType('fuel_sharing');
                            }}
                            className="pr-no-3d px-2.5 py-1 rounded-lg border border-amber-500/60 bg-white dark:bg-zinc-900 text-amber-900 dark:text-amber-200 text-[11px] font-extrabold cursor-pointer"
                          >
                            {tr(lang, 'Switch to Fuel Sharing', 'فیول شیئرنگ چنیں')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Live Gemini Dynamic Fare Check integrated cleanly inside card */}
                    <div className="pt-3 border-t border-ds-border space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ds-micro font-bold inline-flex items-center gap-1.5 text-ds-gold-deep dark:text-ds-gold-bright">
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                          {tr(lang, 'Live Demand Fare Check', 'لائیو ڈیمانڈ کرایہ چیک')}
                        </span>
                        <button
                          type="button"
                          disabled={dynamicPricingLoading}
                          onClick={() => void handleRunDynamicPricing(referenceFare, selectedVehicle?.name || 'Economy')}
                          className="pr-no-3d pr-no-recolor pr-on-accent min-h-ds-touch-xs px-3 py-1 rounded-ds-lg bg-ds-gold hover:bg-ds-gold-bright text-ds-ink font-extrabold text-ds-2xs disabled:opacity-50 transition-colors"
                        >
                          {dynamicPricingLoading
                            ? tr(lang, 'Analyzing...', 'تجزیہ جاری...')
                            : tr(lang, 'Check Live Demand', 'لائیو ڈیمانڈ چیک')}
                        </button>
                      </div>
                      {dynamicPricing && (
                        <div className="rounded-ds-xl border border-ds-gold/40 bg-ds-surface-alt p-3 text-ds-micro space-y-1.5">
                          <div className="flex items-center justify-between font-mono font-bold tabular-nums">
                            <span className="text-ds-gold-deep dark:text-ds-gold-bright">
                              {dynamicPricing.multiplier}x · {dynamicPricing.demandLevel.toUpperCase()}
                            </span>
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {tr(lang, 'Suggested:', 'تجویز کردہ:')} Rs {Number(dynamicPricing.recommendedFarePkr || 0).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-ds-text-muted leading-snug">{dynamicPricing.rationale}</p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-ds-2xs text-ds-text-muted font-mono tabular-nums">
                              {tr(lang, 'Drivers:', 'ڈرائیورز:')} {dynamicPricing.liveSupplyCount ?? 0} · {tr(lang, 'Demand:', 'طلب:')} {dynamicPricing.liveDemandCount ?? 0}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOfferedFare(Number(dynamicPricing.recommendedFarePkr || referenceFare))}
                              className="pr-no-3d px-2.5 py-1 rounded-ds-sm bg-emerald-600 text-white font-bold text-ds-2xs"
                            >
                              {tr(lang, 'Apply Rate', 'لاگو کریں')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column (5 cols): Payment Method & Optional Notes Card */}
              <div className="lg:col-span-5">
                <div className="rounded-ds-2xl border border-ds-border bg-ds-surface-alt p-4 sm:p-5 space-y-4">
                  <div className="space-y-2.5">
                    <label className="block text-ds-xs font-extrabold uppercase tracking-wider text-ds-text-muted">
                      {tr(lang, 'Payment Method', 'ادائیگی کا طریقہ')}
                    </label>
                    <div className="space-y-2">
                      {[
                        {
                          id: 'cash',
                          label:
                            bookingMode === 'go_now'
                              ? tr(lang, 'Cash on Ride Completion', 'سفر مکمل ہونے پر نقد ادائیگی')
                              : tr(lang, 'Monthly Cash Settlement', 'ماہانہ نقد ادائیگی'),
                        },
                        { id: 'wallet', label: tr(lang, 'PRO RIDER Digital Wallet', 'پرو رائیڈر ڈیجیٹل والیٹ') },
                        { id: 'jazzcash_easypaisa', label: tr(lang, 'JazzCash / EasyPaisa / Bank', 'جاز کیش / ایزی پیسہ / بینک') },
                      ].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPaymentMethod(p.id as any)}
                          className={`pr-no-3d w-full min-h-ds-touch text-left px-4 py-3 rounded-ds-xl border-2 text-ds-xs sm:text-ds-sm font-bold transition-colors ${
                            paymentMethod === p.id
                              ? 'border-ds-gold bg-ds-surface-gold text-ds-text'
                              : 'border-ds-border bg-ds-surface text-ds-text-muted hover:border-ds-border-strong'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-ds-xs font-extrabold uppercase tracking-wider text-ds-text-muted">
                      {tr(lang, 'Landmark or Driver Instructions (Optional)', 'قریبی نشانی یا ڈرائیور کے لیے ہدایات (اختیاری)')}
                    </label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={tr(lang, 'e.g. Gate 2 near main road...', 'مثال: مین روڈ کے قریب گیٹ نمبر 2...')}
                      className="w-full px-3.5 py-2.5 rounded-ds-xl border border-ds-border-strong bg-ds-surface text-ds-text placeholder:text-ds-text-muted text-ds-xs sm:text-ds-sm focus:outline-none focus:ring-2 focus:ring-ds-gold"
                    />
                  </div>
                </div>
              </div>
            </div>

            {submitError && (
              <div className="p-3.5 rounded-ds-xl bg-ds-danger/10 border border-ds-danger/40 text-ds-xs font-semibold text-ds-danger flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setCurrentStep(5)}
                className="pr-no-3d min-h-ds-cta px-4 py-3 rounded-ds-xl border border-ds-border-strong bg-ds-surface-alt hover:bg-ds-surface-warm text-ds-text font-bold text-ds-sm transition-colors"
              >
                {tr(lang, 'Back', 'واپس')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSubmitError(null);
                  setShowReviewModal(true);
                }}
                className="pr-no-3d pr-no-recolor pr-on-accent min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm shadow-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-colors"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{tr(lang, 'Review & Confirm', 'تفصیلات چیک کریں')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXACT FINAL BOOKING REVIEW BILL — 2-COLUMN PICK & DROP + VEHICLE & TRIP SHOWCASE */}
      {!viewActiveTripTab && showReviewModal && (() => {
        const reviewDistKm = route?.distanceKm || 18.4;
        const reviewDurMin = route?.durationMin || 21;
        const reviewRouteUrl =
          pickup && dropoff
            ? getGoogleMapsRouteUrl(
                pickup.lat,
                pickup.lng,
                dropoff.lat,
                dropoff.lng,
                pickup.label,
                dropoff.label
              )
            : '#';

        const splitAddress = (raw?: string | null) => {
          const clean = (raw || '').trim();
          if (!clean) return { street: '—', area: '—', city: 'Pakistan' };
          const KNOWN_PK_CITIES = [
            'Islamabad',
            'Rawalpindi',
            'Lahore',
            'Karachi',
            'Peshawar',
            'Faisalabad',
            'Multan',
            'Quetta',
            'Sialkot',
            'Gujranwala',
            'Abbottabad',
            'Taxila',
            'Wah Cantt',
            'Bahawalpur',
            'Sargodha',
            'Hyderabad',
            'Murree',
            'Attock',
            'Jhelum',
            'Chakwal',
            'Mardan',
            'Swat',
            'Gilgit',
            'Muzaffarabad',
          ];
          const NOISE_TOKENS = /^(pakistan|punjab|sindh|balochistan|khyber pakhtunkhwa|kpk|islamabad capital territory|ict|federal capital|marot|\d{4,6})$/i;
          const parts = clean
            .split(',')
            .map((p) => p.replace(/\b\d{5}\b/g, '').trim())
            .filter(Boolean);

          const fullLower = clean.toLowerCase();
          let detectedCity = '';
          for (const c of KNOWN_PK_CITIES) {
            if (new RegExp(`\\b${c.replace(/\s+/g, '\\s+')}\\b`, 'i').test(fullLower)) {
              detectedCity = c;
              break;
            }
          }
          if (!detectedCity) {
            if (
              /\b([defghi]-?\d{1,2}|blue area|aabpara|margalla|shakarparian|chak shahzad|bani gala|bahria enclave|dha islamabad|zero point|faizabad|centaurus|faisal mosque|shah faisal|pakistan monument|serena|pims|nust|fast|comsats|air university|bahria university|qau|islamabad capital territory)\b/i.test(
                clean
              )
            ) {
              detectedCity = 'Islamabad';
            } else if (
              /\b(saddar|chaklala|gulzar-?e-?quaid|fazal town|shah khalid|satellite town|pindora|commercial market|adiala|westridge|murree road|raja bazar|kutchery|scheme 3|bahria town phase|dha phase|rawat|chungi 22|tench bhata|committee chowk|waris khan|faizabad rawalpindi)\b/i.test(
                clean
              )
            ) {
              detectedCity = 'Rawalpindi';
            }
          }

          const meaningful = parts.filter((p) => {
            if (NOISE_TOKENS.test(p)) return false;
            if (detectedCity && p.toLowerCase() === detectedCity.toLowerCase()) return false;
            return true;
          });

          const city =
            detectedCity ||
            parts.find((p) => !NOISE_TOKENS.test(p) && p !== parts[0]) ||
            'Pakistan';

          if (meaningful.length === 0) {
            return { street: parts[0] || city, area: parts[0] || city, city };
          }
          if (meaningful.length === 1) {
            return { street: meaningful[0], area: meaningful[0], city };
          }
          return {
            street: meaningful[0],
            area: meaningful.slice(1, 3).join(', '),
            city,
          };
        };

        const pickupAddr = splitAddress(pickup?.label);
        const dropoffAddr = splitAddress(dropoff?.label);
        const activeVehCalc = selectedVehicle ? calculateVehiclePrice(selectedVehicle) : null;
        const billSectionHeading =
          bookingMode === 'go_now'
            ? tr(lang, 'INSTANT RIDE', 'انسٹنٹ رائیڈ')
            : serviceType === 'ride_sharing'
            ? tr(lang, 'RIDE SHARING', 'رائیڈ شیئرنگ')
            : serviceType === 'fuel_sharing'
            ? tr(lang, 'FUEL SHARING', 'فیول شیئرنگ')
            : tr(lang, 'PICK & DROP', 'پک اینڈ ڈراپ');

        return (
          <div
            className="fixed inset-0 z-[9995] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-5"
            onClick={() => {
              if (!submitting) {
                setReviewPaymentDropdownOpen(false);
                setShowReviewModal(false);
              }
            }}
          >
            <div
              className="w-full sm:max-w-lg max-h-[95dvh] sm:max-h-[92dvh] h-auto flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden border-t sm:border border-ds-border dark:border-zinc-800 bg-[var(--ds-bg)] dark:bg-ds-obsidian text-[#0D0D10] dark:text-white"
              onClick={(e) => {
                e.stopPropagation();
                if (reviewPaymentDropdownOpen) setReviewPaymentDropdownOpen(false);
              }}
            >
              {/* Top Navigation Bar: Back, Title, Route Link & Golden Payment Dropdown */}
              <div className="relative px-3.5 sm:px-4 py-3 bg-white dark:bg-ds-obsidian-soft border-b border-ds-border dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowReviewModal(false);
                      if (selectedRouteSeatContext) {
                        setCurrentStep(2);
                      }
                    }}
                    className="w-9 h-9 rounded-full border border-ds-border dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    aria-label="Back"
                  >
                    <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </button>
                  <div className="min-w-0">
                    <h3 className="font-display text-[15px] sm:text-lg font-extrabold leading-tight truncate">
                      {bookingMode === 'go_now'
                        ? tr(lang, 'Instant Ride Bill', 'انسٹنٹ رائیڈ بل')
                        : tr(lang, 'Final Booking Review', 'فائنل بُکنگ ریویو')}
                    </h3>
                    <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate leading-tight">
                      {tr(lang, 'Verify route, car & fare before confirming', 'روٹ، گاڑی اور کرایہ چیک کر کے کنفرم کریں')}
                    </p>
                  </div>
                </div>

                {/* Top-Right Controls: Google Route Shortcut + Golden Cash Dropdown */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {pickup && dropoff && (
                    <a
                      href={reviewRouteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={tr(lang, 'Open route on Google Maps', 'گوگل میپس پر روٹ دیکھیں')}
                      className="w-9 h-9 rounded-full border border-ds-border dark:border-zinc-700 bg-ds-surface-alt dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}

                  <div
                    className="relative shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setReviewPaymentDropdownOpen((o) => !o)}
                      className="pr-no-3d pr-no-recolor inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#C69218]/70 bg-gradient-to-r from-[#F3D37A] via-[#E1B43F] to-[#C8961D] text-[#0D0D10] text-xs font-extrabold shadow-xs hover:brightness-105 transition-all cursor-pointer min-h-[36px]"
                    >
                      {paymentMethod === 'cash' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0D0D10] shrink-0" />
                      ) : paymentMethod === 'wallet' ? (
                        <Wallet className="w-3.5 h-3.5 text-[#0D0D10] shrink-0" />
                      ) : (
                        <Smartphone className="w-3.5 h-3.5 text-[#0D0D10] shrink-0" />
                      )}
                      <span className="whitespace-nowrap">
                        {paymentMethod === 'cash'
                          ? tr(lang, 'Cash', 'نقد')
                          : paymentMethod === 'wallet'
                          ? tr(lang, 'Wallet', 'والٹ')
                          : tr(lang, 'JazzCash', 'جاز کیش')}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          reviewPaymentDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {reviewPaymentDropdownOpen && (
                      <div className="absolute end-0 top-[calc(100%+0.4rem)] z-50 w-56 rounded-2xl border border-[#DDD5C1] dark:border-zinc-700 bg-white dark:bg-[#14151C] shadow-xl p-1.5 space-y-1">
                        <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                          {tr(lang, 'Select Payment Method', 'ادائیگی کا طریقہ منتخب کریں')}
                        </div>
                        {(
                          [
                            {
                              id: 'cash',
                              label: tr(lang, 'Cash', 'نقد ادائیگی (Cash)'),
                              sub: tr(lang, 'Pay captain directly · No fees', 'ڈرائیور کو نقد ادائیگی'),
                              Icon: Banknote,
                            },
                            {
                              id: 'jazzcash_easypaisa',
                              label: tr(lang, 'JazzCash / EasyPaisa', 'جاز کیش / ایزی پیسہ'),
                              sub: tr(lang, 'Mobile wallet or bank transfer', 'موبائل والٹ یا بینک'),
                              Icon: Smartphone,
                            },
                            {
                              id: 'wallet',
                              label: tr(lang, 'PRO RIDER Wallet', 'پرو رائیڈر والٹ'),
                              sub: tr(lang, 'Pay via app wallet balance', 'ایپ والٹ بیلنس سے'),
                              Icon: Wallet,
                            },
                          ] as const
                        ).map(({ id, label, sub, Icon }) => {
                          const active = paymentMethod === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setPaymentMethod(id);
                                setReviewPaymentDropdownOpen(false);
                              }}
                              className={`pr-no-3d w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-start transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#FFFBEB] dark:bg-zinc-800 text-[#0D0D10] dark:text-white'
                                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                    active
                                      ? 'bg-[#FFD000] text-[#0D0D10]'
                                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </span>
                                <div className="min-w-0">
                                  <span className="block text-xs font-extrabold truncate">{label}</span>
                                  <span className="block text-[10px] text-zinc-500 truncate">{sub}</span>
                                </div>
                              </div>
                              {active && <Check className="w-4 h-4 text-[#B8860B] dark:text-[#FFD000] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Scrollable Sleek Executive Bill Body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-4 py-2.5 space-y-2.5">
                {/* 1. Crisp Live Route Map + Compact Vertical A -> B Strip */}
                <div className="rounded-2xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] shadow-[0_4px_14px_rgba(13,13,16,0.05)] overflow-hidden">
                  {pickup && dropoff && (
                    <div className="relative border-b border-[#DDD5C1] dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900">
                      <StreetMap
                        center={[(pickup.lat + dropoff.lat) / 2, (pickup.lng + dropoff.lng) / 2]}
                        zoom={12}
                        pickup={pickup}
                        dropoff={dropoff}
                        route={route}
                        onRouteComputed={setRoute}
                        showDemandLayer={false}
                        hideMapControls={false}
                        controlsLayout="review-zoom"
                        hideDistanceOverlay
                        heightClass="h-[12.5rem] sm:h-[14rem]"
                      />

                      {/* Top-Left Schedule / Instant Chip */}
                      <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/95 dark:bg-[#14141A]/95 border border-[#DFC06B]/80 text-[#0D0D10] dark:text-[#FFD000] text-[10.5px] font-extrabold shadow-sm">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#B8860B] dark:text-[#FFD000] shrink-0" />
                        <span>{billSectionHeading}</span>
                      </div>

                      {/* Top-Right Maps Launch */}
                      <a
                        href={reviewRouteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute top-2.5 right-2.5 z-20 px-2.5 py-1 rounded-full bg-white/95 dark:bg-[#14141A]/95 border border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 shadow-sm hover:bg-white"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span>{tr(lang, 'Maps', 'میپس')}</span>
                      </a>

                      {/* Bottom-Center Warm Golden Distance Pill */}
                      <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 z-20">
                        <span className="pr-no-recolor inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/95 border border-[#DFC06B] text-[#0D0D10] text-[11px] font-black shadow-md tabular-nums whitespace-nowrap">
                          {reviewDistKm} {tr(lang, 'km', 'کلومیٹر')} · ~{reviewDurMin} {tr(lang, 'mins', 'منٹ')}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Compact Clean Vertical A -> B Route Summary */}
                  <div className="px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="pr-no-recolor mt-0.5 w-5 h-5 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                        A
                      </span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <p dir="auto" className="text-[12.5px] sm:text-[13px] font-extrabold text-[#0D0D10] dark:text-white truncate">
                          {pickupAddr.street}
                        </p>
                        <span className="block text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                          {pickupAddr.area && pickupAddr.area !== pickupAddr.street ? `${pickupAddr.area}, ` : ''}{pickupAddr.city}
                        </span>
                      </div>
                    </div>

                    <div className="ps-[9px]">
                      <span className="block w-[1.5px] h-2.5 border-s-2 border-dashed border-zinc-300 dark:border-zinc-700" />
                    </div>

                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="pr-no-recolor mt-0.5 w-5 h-5 rounded-full bg-[#059669] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                        B
                      </span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <p dir="auto" className="text-[12.5px] sm:text-[13px] font-extrabold text-[#0D0D10] dark:text-white truncate">
                          {dropoffAddr.street}
                        </p>
                        <span className="block text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                          {dropoffAddr.area && dropoffAddr.area !== dropoffAddr.street ? `${dropoffAddr.area}, ` : ''}{dropoffAddr.city}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {qrDriverBio && (
                  <div className="rounded-xl border border-[#E5C158] bg-[#FDF4D7] text-[#0D0D10] px-3 py-2 flex items-center gap-2.5">
                    <QrCode className="w-4 h-4 text-[#9A6E08] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-extrabold text-xs leading-tight truncate">
                        {tr(lang, 'QR Priority:', 'QR بُکنگ:')} {qrDriverBio.full_name} · {qrDriverBio.vehicle_name || 'Verified Car'}
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. COMPACT VEHICLE & TRIP SUMMARY CARD */}
                <div className="rounded-2xl border border-[#DDD5C1] dark:border-zinc-700/90 bg-white dark:bg-[#14151B] shadow-[0_4px_14px_rgba(13,13,16,0.05)] p-3 space-y-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Compact Vehicle Studio Frame */}
                    <div className="w-24 sm:w-28 aspect-[16/10] rounded-xl overflow-hidden border border-[#D4A017]/50 bg-[#06070A] p-1 shrink-0 flex items-center justify-center">
                      <VehicleImage
                        src={selectedVehicle?.image_url}
                        alt={selectedVehicle?.name || 'Vehicle'}
                        categorySlug={selectedVehicle?.slug || selectedVehicle?.id}
                        className="w-full h-full object-contain object-center !rounded-none"
                      />
                    </div>

                    {/* Concise Vehicle + Seats + Timings */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[13px] sm:text-sm font-black truncate text-[#0D0D10] dark:text-white">
                          {selectedVehicle?.name || 'Economy'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[10px] font-extrabold text-zinc-700 dark:text-zinc-200 shrink-0">
                          {Math.max(1, passengersCount)} {Math.max(1, passengersCount) === 1 ? tr(lang, 'Seat', 'سیٹ') : tr(lang, 'Seats', 'سیٹیں')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#B78216] shrink-0" />
                          {bookingMode === 'schedule'
                            ? `${pickupTime || '09:00 AM'}${returnJourney && dropoffTime ? ` → ${dropoffTime}` : ''}`
                            : tr(lang, 'Instant Pickup', 'فوری پِک اپ')}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-[#B78216] shrink-0" />
                          {bookingMode === 'schedule'
                            ? `${selectedPackageDays}d · ${returnJourney ? tr(lang, '2-Way', 'دو طرفہ') : tr(lang, '1-Way', 'یک طرفہ')}`
                            : tr(lang, '1-Way', 'فوری')}
                        </span>
                      </div>

                      <div className="pr-no-recolor inline-flex items-center px-2 py-0.5 rounded-md border border-[#DFC06B] bg-[#FDF5D9] text-[#2B2108] font-mono text-[10px] font-extrabold tabular-nums">
                        {reviewDistKm} km · ~{reviewDurMin}m{activeVehCalc ? ` · Rs ${activeVehCalc.ratePerKm}/km` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Service Selector — LOCKED to Driver's Service Type when booking a Route Seat */}
                  {bookingMode === 'schedule' &&
                    (selectedRouteSeatContext ? (
                      <div className="pt-1 border-t border-[#ECE4CE] dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-zinc-600 dark:text-zinc-300">
                          {tr(lang, 'Locked Captain Service & Seat:', 'طے شدہ کیپٹن سروس اور سیٹ:')}
                        </span>
                        <span className="pr-no-recolor px-2.5 py-1 rounded-lg bg-[#0D0D10] border border-[#DBA92F] text-[#F5D266] font-extrabold shrink-0">
                          {trService(lang, selectedRouteSeatContext.lockedServiceType || serviceType)} · #
                          {selectedRouteSeatContext.seatNumbers.join(', #')}
                        </span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[#ECE4CE] dark:border-zinc-800">
                        {(
                          [
                            { id: 'pick_and_drop', label: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'), enabled: uiControls?.servicePickDropEnabled !== false },
                            { id: 'ride_sharing', label: tr(lang, 'Ride Share', 'رائیڈ شیئر'), enabled: uiControls?.serviceRideSharingEnabled !== false },
                            { id: 'fuel_sharing', label: tr(lang, 'Fuel Share', 'فیول شیئر'), enabled: uiControls?.serviceFuelSharingEnabled !== false },
                          ] as const
                        )
                          .filter((s) => s.enabled)
                          .map(({ id, label }) => {
                          const active = serviceType === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                pendingAiOfferFareRef.current = null;
                                setServiceType(id);
                              }}
                              className={`pr-no-3d py-1.5 px-1.5 rounded-xl border border-b-2 text-[10.5px] sm:text-[11px] font-extrabold text-center truncate transition-all active:translate-y-px cursor-pointer ${
                                active
                                  ? 'pr-no-recolor bg-[#0D0D10] border-[#DBA92F] border-b-[#9E730A] text-[#F5D266] shadow-xs'
                                  : 'bg-[#FAF8F2] dark:bg-zinc-900 border-[#DDD5C1] dark:border-zinc-700 text-[#0D0D10] dark:text-zinc-200 hover:border-[#C89B22]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                </div>

                {/* 3. Soft Gold Upfront Fare Box with Left White (-) & Right Obsidian (+) */}
                <div className="pr-no-recolor rounded-2xl bg-gradient-to-b from-[#FDF5D9] to-[#F7E5AE] border border-[#DFC06B] shadow-xs px-4 py-3 flex items-center justify-between gap-3 text-[#0D0D10]">
                  <button
                    type="button"
                    disabled={submitting || offeredFare <= minOfferFare}
                    onClick={() =>
                      setOfferedFare((f) =>
                        Math.max(minOfferFare, f - (bookingMode === 'schedule' ? 200 : 50))
                      )
                    }
                    className="pr-no-3d w-10 h-10 rounded-full bg-white hover:bg-zinc-50 border border-zinc-200/80 shadow-sm text-[#0D0D10] flex items-center justify-center shrink-0 disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                    aria-label="Decrease offered fare"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <div className="text-center min-w-0 flex-1">
                    <span className="font-display text-2xl sm:text-[30px] font-black tabular-nums tracking-tight block leading-none">
                      Rs {offeredFare.toLocaleString()}
                    </span>
                    <span className="block text-[10.5px] font-semibold text-[#6B5A28] mt-1">
                      {selectedRouteSeatContext && maxOfferFare !== null
                        ? tr(
                            lang,
                            `±20% allowed: Rs ${minOfferFare.toLocaleString()} – Rs ${maxOfferFare.toLocaleString()}`,
                            `20% کمی بیشی: Rs ${minOfferFare.toLocaleString()} تا Rs ${maxOfferFare.toLocaleString()}`
                          )
                        : tr(lang, 'Upfront fare · Includes all taxes & fees', 'حتمی کرایہ · تمام ٹیکس اور فیس شامل')}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={submitting || (maxOfferFare !== null && offeredFare >= maxOfferFare)}
                    onClick={() =>
                      setOfferedFare((f) => {
                        const next = f + (bookingMode === 'schedule' ? 200 : 50);
                        return maxOfferFare !== null ? Math.min(maxOfferFare, next) : next;
                      })
                    }
                    className="pr-no-3d w-10 h-10 rounded-full bg-[#161922] hover:bg-black text-white shadow-sm flex items-center justify-center shrink-0 disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                    aria-label="Increase offered fare"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Concise Per-Vehicle Pick & Drop Minimum Lock Notice (No Duplicate Buttons) */}
                {isPickAndDropMinLocked && (
                  <div className="pr-no-recolor rounded-xl border border-[#E5C158] bg-[#FFFBEB] px-3 py-2 text-[#4A3205]">
                    <div className="flex items-start gap-2 text-[11px] font-bold leading-snug">
                      <AlertTriangle className="w-4 h-4 text-[#B78216] shrink-0 mt-0.5" />
                      <span>
                        {tr(
                          lang,
                          `Pick & Drop minimum fare for ${selectedVehicle ? getFleetCategoryShortLabel(selectedVehicle.name) : 'this car'} is locked at Rs. ${selectedVehicleMinFloorPkr.toLocaleString()}/month (increases automatically with distance). Select Ride Sharing or Fuel Sharing above for lower fares.`,
                          `${selectedVehicle ? getFleetCategoryShortLabel(selectedVehicle.name) : 'اس گاڑی'} کے لیے پک اینڈ ڈراپ کا کم از کم ماہانہ کرایہ Rs. ${selectedVehicleMinFloorPkr.toLocaleString()} پر لاک ہے (زیادہ کلومیٹر پر کرایہ خودکار بڑھ جائے گا)۔ کم کرایہ کے لیے اوپر رائیڈ شیئرنگ یا فیول شیئرنگ منتخب کریں۔`
                        )}
                      </span>
                    </div>
                  </div>
                )}

                {bookingMode === 'schedule' && (
                  <div className="pr-no-recolor rounded-xl border border-[#EEDFA8] bg-[#FDF7E2] px-3 py-2 text-[11px] font-medium leading-relaxed text-[#3F3A26]">
                    {selectedRouteSeatContext
                      ? tr(
                          lang,
                          `Request sent directly to Captain ${selectedRouteSeatContext.partnerName} (RED alert card). When Captain accepts, Admin Panel verifies & confirms both phone numbers.`,
                          `آپ کی درخواست سیدھی کیپٹن ${selectedRouteSeatContext.partnerName} کو (ریڈ الرٹ کارڈ) جائے گی۔ کیپٹن کے قبول کرتے ہی ایڈمن پینل دونوں نمبرز کی تصدیق کرے گا۔`
                        )
                      : tr(
                          lang,
                          'Stays active in My Rides for 60h. Accepting Captains appear directly in My Rides for 2-click confirmation.',
                          'یہ درخواست 60 گھنٹے تک مائی رائیڈز میں فعال رہے گی۔ قبول کرنے والے کیپٹن کو مائی رائیڈز سے فوری کنفرم کریں۔'
                        )}
                  </div>
                )}

                {submitError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}
              </div>

              {/* Bottom Sticky Footer — Dominant Gold CTA + Subtle Edit Links + Clean 2-Button WhatsApp PDF / Cancel Row */}
              <div className="px-4 sm:px-5 pt-2.5 pb-3 border-t border-[#DDD5C1] dark:border-zinc-800 bg-white dark:bg-ds-obsidian-soft space-y-2 shrink-0 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
                {isAuthenticated === false && (
                  <div className="rounded-xl border border-[#EED78E] bg-[#FDF4D7] px-3.5 py-2 text-xs font-semibold leading-snug text-[#524317]">
                    {tr(
                      lang,
                      'Sign in or register below to confirm & send your ride live.',
                      'رائیڈ کنفرم کرنے کے لیے سائن ان یا رجسٹر کریں — تفصیلات محفوظ ہیں۔'
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (bookingMode === 'schedule' && isAuthenticated !== false) {
                      setPendingScheduleConfirm({ viaWhatsApp: false });
                    } else {
                      void handleConfirmBooking({ viaWhatsApp: false });
                    }
                  }}
                  className="pr-no-3d pr-no-recolor w-full min-h-[48px] py-3 px-5 rounded-2xl bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] hover:brightness-105 text-[#0D0D10] border border-[#C69218]/60 font-extrabold text-[15px] flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(212,160,23,0.34)] transition-all active:scale-[0.985] disabled:opacity-55 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                      <span>{tr(lang, 'Saving Booking...', 'بُکنگ محفوظ ہو رہی ہے...')}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span>
                        {isAuthenticated === false
                          ? tr(lang, 'Sign In & Confirm Booking', 'سائن ان اور بُکنگ کنفرم کریں')
                          : bookingMode === 'schedule'
                          ? tr(lang, 'Review Agreement & Confirm', 'ایگریمنٹ دیکھیں اور کنفرم کریں')
                          : tr(lang, 'Confirm Booking in App', 'ایپ میں بُکنگ کنفرم کریں')}
                      </span>
                    </>
                  )}
                </button>

                {bookingMode === 'schedule' ? (
                  <>
                    {/* Clean Subtle Underlined Edit Links */}
                    <div className="flex items-center justify-center gap-6 py-0.5">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setShowReviewModal(false);
                          setScheduleSubStep('days');
                          setCurrentStep(3);
                        }}
                        className="pr-no-3d text-xs font-extrabold underline underline-offset-4 text-[#0D0D10] dark:text-zinc-200 hover:text-[#9A6E08] cursor-pointer"
                      >
                        {tr(lang, 'Edit Schedule', 'شیڈول بدلیں')}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setShowReviewModal(false)}
                        className="pr-no-3d text-xs font-extrabold underline underline-offset-4 text-[#0D0D10] dark:text-zinc-200 hover:text-[#9A6E08] cursor-pointer"
                      >
                        {tr(lang, 'Edit Vehicle', 'گاڑی بدلیں')}
                      </button>
                    </div>

                    {/* Clean 2-Button Bottom Row: Mint WhatsApp PDF | Soft Rose Cancel Ride */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          if (isAuthenticated !== false) {
                            setPendingScheduleConfirm({ viaWhatsApp: true });
                          } else {
                            void handleConfirmBooking({ viaWhatsApp: true });
                          }
                        }}
                        className="pr-no-3d pr-no-recolor min-h-[44px] py-2.5 px-3 rounded-xl border border-[#A7DFC0] bg-[#E7F8EE] hover:bg-[#D7F3E3] text-[#0D4A28] font-extrabold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4 text-[#16A34A] shrink-0" />
                        <span>{tr(lang, 'WhatsApp PDF', 'واٹس ایپ PDF')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleCancelDraftAndGoHome}
                        className="pr-no-3d pr-no-recolor min-h-[44px] py-2.5 px-3 rounded-xl border border-[#F1C5C9] bg-[#FCEEEF] hover:bg-[#F9DFE2] text-[#8F1D2C] font-extrabold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <span>{tr(lang, 'Cancel Ride', 'رائیڈ کینسل')}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setShowReviewModal(false)}
                      className="pr-no-3d min-h-[44px] py-2.5 px-3 rounded-xl border border-[#DDD5C1] dark:border-zinc-700 bg-[#FAF8F2] dark:bg-zinc-900 hover:bg-[#F1ECE0] text-[#0D0D10] dark:text-white font-extrabold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[#9A6E08] dark:text-[#F1CA64] shrink-0" />
                      <span>{tr(lang, 'Edit Details', 'تفصیلات بدلیں')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleCancelDraftAndGoHome}
                      className="pr-no-3d pr-no-recolor min-h-[44px] py-2.5 px-3 rounded-xl border border-[#F1C5C9] bg-[#FCEEEF] hover:bg-[#F9DFE2] text-[#8F1D2C] font-extrabold text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>{tr(lang, 'Cancel Ride', 'رائیڈ کینسل')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* STEP 7: LIVE STATUS RECEIPT (PENDING -> ACTIVE -> COMPLETED) & WHATSAPP / PDF */}
      {!viewActiveTripTab && currentStep === 7 && (() => {
        const liveConfirmed =
          (confirmedBooking && bookings.find((b) => b.id === confirmedBooking.id)) || confirmedBooking;
        const liveStage = resolveBookingStageBucket(liveConfirmed?.status || 'searching');
        const liveRawStatus = liveConfirmed?.status || 'searching';
        const isGoNowBooking =
          liveConfirmed?.booking_mode === 'go_now' ||
          (confirmedBooking?.booking_mode === 'go_now' && !liveConfirmed?.package_id) ||
          (bookingMode === 'go_now' && !liveConfirmed?.package_id);
        const monthlyExpiryHours = (() => {
          const raw = Number(config?.monthlyRequestExpiryHours);
          if (Number.isFinite(raw) && raw >= 1) return Math.min(168, Math.round(raw));
          return 60;
        })();
        const windowInfo = getScheduledWindowInfo(liveConfirmed, lang, nowMs, monthlyExpiryHours);
        const applicantsCount = liveConfirmed
          ? Math.max(
              Number(liveConfirmed.total_applicants_count || 0),
              (liveConfirmed.applications || []).filter((a) => a.status === 'pending').length
            )
          : 0;
        const directWaUrl =
          lastWhatsAppUrl ||
          (liveConfirmed
            ? buildBookingWhatsAppUrl(liveConfirmed, {
                packageDays: selectedPackageDays,
                travelDays,
                vehicleName: selectedVehicle?.name || liveConfirmed.vehicle_category_name,
                passengerName,
                passengerPhone,
              })
            : `https://wa.me/923125007782`);

        // Live 90s/2m map radar broadcast is ONLY for Instant Booking (go_now)
        if (liveStage === 'pending' && liveConfirmed && isGoNowBooking) {
          return (
            <LookingForCaptainFullScreenView
              lang={lang}
              isDark={isDark}
              booking={liveConfirmed}
              config={config}
              pickup={{
                label: liveConfirmed.pickup_address || pickup?.label || 'Pickup Point',
                lat: liveConfirmed.pickup_lat || pickup?.lat || 33.6844,
                lng: liveConfirmed.pickup_lng || pickup?.lng || 73.0479,
              }}
              dropoff={{
                label: liveConfirmed.dropoff_address || dropoff?.label || 'Drop-off Point',
                lat: liveConfirmed.dropoff_lat || dropoff?.lat || 33.693,
                lng: liveConfirmed.dropoff_lng || dropoff?.lng || 73.065,
              }}
              route={route}
              livePartnerLocations={livePartnerLocations}
              onCancelBooking={(reasonCode, reasonText) =>
                handleCancelBooking(liveConfirmed, reasonCode, reasonText)
              }
              onBoostFare={handleBoostFare}
              onDismissOrBack={() => {
                resetWizardInputs(bookingMode);
                setCurrentStep(0);
              }}
              onRefreshBookings={onRefreshBookings}
            />
          );
        }

        const parsedSeatTag = liveConfirmed ? parseRouteSeatTag(liveConfirmed.notes) : null;
        if (liveConfirmed && !isGoNowBooking && parsedSeatTag) {
          const matchedRoute = parsedSeatTag?.routeId
            ? driverRoutes.find((r) => r.id === parsedSeatTag.routeId) || null
            : null;
          return (
            <div
              className={`max-w-lg w-full mx-auto px-3.5 pb-8 sm:px-6 sm:pb-6 space-y-3 ${
                hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-6'
              }`}
            >
              <SeatBookingStatusSheet
                booking={liveConfirmed}
                route={matchedRoute}
                lang={lang}
                dark={isDark}
                onViewDetails={() => {
                  resetWizardInputs(bookingMode);
                  setConfirmedBooking(null);
                  setCurrentStep(0);
                  onGoToBookings(
                    liveStage === 'completed'
                      ? 'completed'
                      : liveStage === 'active'
                      ? 'active'
                      : 'pending'
                  );
                }}
                onTrackLive={
                  liveStage === 'active'
                    ? () => {
                        setTrackedBookingId(liveConfirmed.id);
                        setViewActiveTripTab(true);
                      }
                    : undefined
                }
                onCallAction={
                  liveStage === 'active'
                    ? () => setSecureCommTarget({ booking: liveConfirmed, tab: 'call' })
                    : undefined
                }
                onChatAction={
                  liveStage === 'active'
                    ? () => setSecureCommTarget({ booking: liveConfirmed, tab: 'chat' })
                    : undefined
                }
                onAdminDesk={() => triggerExternalUrl('tel:+923125007782')}
                onRateDriver={
                  liveStage === 'completed'
                    ? () => {
                        setCompletionRatingBooking(liveConfirmed);
                        setCompletionRatingStars(5);
                      }
                    : undefined
                }
                onReportSupport={() => triggerExternalUrl('tel:+923125007782')}
              />

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    resetWizardInputs(bookingMode);
                    setConfirmedBooking(null);
                    setCurrentStep(0);
                  }}
                  className="pr-no-3d w-full min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-surface-alt hover:bg-ds-surface-warm text-ds-text border border-ds-border-strong font-bold text-ds-xs sm:text-ds-sm flex items-center justify-center gap-2"
                >
                  <HomeIcon className="w-4 h-4 text-ds-gold shrink-0" />
                  <span className="truncate">{tr(lang, 'Back to Home', 'ہوم پر واپس')}</span>
                </button>
                {['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived'].includes(liveConfirmed.status) ? (
                  <button
                    type="button"
                    disabled={cancellingTrackingId === liveConfirmed.id}
                    onClick={() => setCancelModalBooking(liveConfirmed)}
                    className="pr-no-3d w-full min-h-ds-cta px-4 py-3 rounded-ds-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-ds-xs sm:text-ds-sm flex items-center justify-center gap-1.5"
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => triggerExternalUrl(directWaUrl)}
                    className="pr-no-3d w-full min-h-ds-cta px-4 py-3 rounded-ds-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-ds-xs sm:text-ds-sm flex items-center justify-center gap-1.5"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'WhatsApp', 'واٹس ایپ')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        }

        const calcCoordDistKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
          const R = 6371;
          const dLat = ((bLat - aLat) * Math.PI) / 180;
          const dLng = ((bLng - aLng) * Math.PI) / 180;
          const x =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos((aLat * Math.PI) / 180) *
              Math.cos((bLat * Math.PI) / 180) *
              Math.sin(dLng / 2) *
              Math.sin(dLng / 2);
          return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
        };

        const publishedPU = {
          lat: Number(liveConfirmed?.pickup_lat ?? pickup?.lat ?? 33.6844),
          lng: Number(liveConfirmed?.pickup_lng ?? pickup?.lng ?? 73.0479),
        };
        const publishedDO = {
          lat: Number(liveConfirmed?.dropoff_lat ?? dropoff?.lat ?? 33.693),
          lng: Number(liveConfirmed?.dropoff_lng ?? dropoff?.lng ?? 73.065),
        };

        const matchingDriverRoutes = !isGoNowBooking
          ? driverRoutes
              .filter((rt) => rt && rt.is_active !== false)
              .map((rt) => {
                const pts = [
                  { lat: Number(rt.start_lat), lng: Number(rt.start_lng) },
                  ...(rt.stops || []).map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) })),
                  { lat: Number(rt.end_lat), lng: Number(rt.end_lng) },
                ].filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
                const bestPu =
                  pts.length > 0
                    ? Math.min(...pts.map((p) => calcCoordDistKm(publishedPU.lat, publishedPU.lng, p.lat, p.lng)))
                    : 99;
                const bestDo =
                  pts.length > 0
                    ? Math.min(...pts.map((p) => calcCoordDistKm(publishedDO.lat, publishedDO.lng, p.lat, p.lng)))
                    : 99;
                const isClose = bestPu <= 14 && bestDo <= 14;
                return { route: rt, score: bestPu + bestDo, isClose };
              })
              .sort((a, b) => {
                if (a.isClose !== b.isClose) return a.isClose ? -1 : 1;
                return a.score - b.score;
              })
              .slice(0, 6)
              .map((item) => item.route)
          : [];

        return (
          <div
            className={`max-w-lg w-full mx-auto px-3.5 pb-8 sm:px-6 sm:pb-6 space-y-4 ${
              hasFixedTopHeader ? 'pt-[4.85rem] sm:pt-[5rem]' : 'pt-4 sm:pt-6'
            }`}
          >
            <motion.div
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={BOOKING_CARD_SPRING}
              className={`rounded-ds-3xl border p-4 sm:p-5 space-y-3.5 text-center transition-colors bg-ds-surface text-ds-text ${
                isDark ? 'shadow-xl' : 'shadow-sm'
              } ${
                liveStage === 'active'
                  ? 'border-ds-success/70 ring-2 ring-ds-success/20'
                  : liveStage === 'completed'
                  ? 'border-ds-gold ring-2 ring-ds-gold/25'
                  : 'border-ds-border'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`step7-icon-${liveStage}`}
                  initial={{ opacity: 0, scale: 0.72, rotate: -10 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.72, rotate: 10 }}
                  transition={BOOKING_CARD_SPRING}
                  className={`w-11 h-11 rounded-full border-2 flex items-center justify-center mx-auto ${
                    liveStage === 'active'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                      : liveStage === 'pending'
                      ? 'border-ds-gold bg-ds-gold/15 text-ds-gold'
                      : 'border-ds-gold bg-ds-obsidian text-ds-gold-bright'
                  }`}
                >
                  {liveStage === 'active' ? (
                    <CarFront className="w-5 h-5 stroke-[2.2]" />
                  ) : liveStage === 'pending' ? (
                    <Clock className="w-5 h-5 stroke-[2.2]" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                  )}
                </motion.div>
              </AnimatePresence>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`step7-copy-${liveStage}-${liveRawStatus}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22 }}
                  className="space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <AnimatedStatusBadge status={liveRawStatus} lang={lang} />
                    {liveStage === 'pending' && windowInfo.active && (
                      <span className="text-ds-micro font-bold text-ds-gold-deep">
                        {windowInfo.label}
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-ds-lg sm:text-ds-xl font-extrabold text-ds-text">
                    {liveStage === 'pending'
                      ? tr(lang, 'Ride Published!', 'رائیڈ پبلش ہو گئی!')
                      : liveStage === 'active'
                      ? tr(lang, 'Ride Confirmed!', 'رائیڈ کنفرم ہو گئی!')
                      : liveStage === 'cancelled'
                      ? tr(lang, 'Ride Cancelled', 'رائیڈ منسوخ ہو گئی')
                      : tr(lang, 'Trip Completed!', 'سفر مکمل ہو گیا!')}
                  </h2>
                  <p className="text-ds-xs max-w-md mx-auto text-ds-text-muted">
                    {liveStage === 'pending'
                      ? tr(
                          lang,
                          'Captains can send offers, or check matching driver routes below.',
                          'کیپٹن آپ کو آفر بھیجیں گے، یا نیچے ڈرائیور روٹس دیکھیں۔'
                        )
                      : liveStage === 'active'
                      ? tr(
                          lang,
                          `${liveConfirmed?.partner_name || 'Your Captain'} is confirmed for this ride.`,
                          `${liveConfirmed?.partner_name || 'آپ کے کیپٹن'} کی تصدیق ہو چکی ہے۔`
                        )
                      : liveStage === 'cancelled'
                      ? tr(lang, 'This ride was cancelled.', 'یہ رائیڈ منسوخ کر دی گئی۔')
                      : tr(lang, 'Thank you for riding with us.', 'سفر مکمل ہو چکا ہے۔')}
                  </p>
                  {liveStage === 'pending' && applicantsCount > 0 && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/15 text-emerald-500 text-xs font-bold">
                      <Users className="w-3.5 h-3.5" />
                      {tr(lang, `${applicantsCount} Offers`, `${applicantsCount} آفرز`)}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {liveConfirmed && liveStage === 'pending' && (() => {
                const pickupArea = extractShortAreaName(liveConfirmed.pickup_address, tr(lang, 'Pickup Point', 'پِک اپ'), lang);
                const dropoffArea = extractShortAreaName(liveConfirmed.dropoff_address, tr(lang, 'Drop-off Point', 'ڈراپ آف'), lang);
                const pickupPinUrl = getGoogleMapsPinUrl(
                  liveConfirmed.pickup_lat,
                  liveConfirmed.pickup_lng,
                  liveConfirmed.pickup_address
                );
                const dropoffPinUrl = getGoogleMapsPinUrl(
                  liveConfirmed.dropoff_lat,
                  liveConfirmed.dropoff_lng,
                  liveConfirmed.dropoff_address
                );
                const liveRouteUrl = getGoogleMapsRouteUrl(
                  liveConfirmed.pickup_lat,
                  liveConfirmed.pickup_lng,
                  liveConfirmed.dropoff_lat,
                  liveConfirmed.dropoff_lng,
                  liveConfirmed.pickup_address,
                  liveConfirmed.dropoff_address
                );
                return (
                  <div className="rounded-2xl border border-ds-border bg-ds-surface-alt p-3.5 text-left text-ds-xs text-ds-text space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-ds-border">
                      <span className="font-mono font-bold text-ds-gold-deep">{liveConfirmed.id}</span>
                      <span className="font-display font-black text-base tabular-nums text-ds-text">
                        Rs. {Number(liveConfirmed.total_bill_pkr || offeredFare).toLocaleString()}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-4.5 h-4.5 rounded-full bg-[#2563EB] text-white text-[9.5px] font-black flex items-center justify-center shrink-0">A</span>
                          <span className="font-extrabold truncate">{pickupArea}</span>
                        </div>
                        <a
                          href={pickupPinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 text-[10.5px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {tr(lang, 'Map', 'میپ')}
                        </a>
                      </div>
                      <div className="ps-[8px]">
                        <span className="block w-[1.5px] h-2.5 border-s-2 border-dashed border-zinc-400/70" />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-4.5 h-4.5 rounded-full bg-[#059669] text-white text-[9.5px] font-black flex items-center justify-center shrink-0">B</span>
                          <span className="font-extrabold truncate">{dropoffArea}</span>
                        </div>
                        <a
                          href={dropoffPinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 text-[10.5px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {tr(lang, 'Map', 'میپ')}
                        </a>
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-zinc-700/15 flex items-center justify-between gap-2">
                      <span className="text-ds-micro font-semibold opacity-80">
                        {liveConfirmed.distance_km} km · {liveConfirmed.return_journey ? tr(lang, 'Two-Way', 'دو طرفہ') : tr(lang, 'One-Way', 'یک طرفہ')}
                      </span>
                      <a
                        href={liveRouteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-ds-micro font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        {tr(lang, 'Open Route Map →', 'لائیو روٹ میپ کھولیں')}
                      </a>
                    </div>
                  </div>
                );
              })()}

              {liveConfirmed && liveStage === 'active' && (
                <div className="space-y-3 text-left">
                  <div className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                    isDark ? 'bg-ds-obsidian-elevated border-emerald-500/40 text-white' : 'bg-emerald-50/60 border-emerald-200 text-ds-text'
                  }`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-zinc-800 border-2 border-ds-gold overflow-hidden flex items-center justify-center shrink-0">
                        {liveConfirmed.partner_selfie_url ? (
                          <img
                            src={liveConfirmed.partner_selfie_url}
                            alt={liveConfirmed.partner_name || 'Captain'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UserIcon className="w-7 h-7 text-ds-gold-bright" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <p className="text-ds-2xs font-bold uppercase tracking-wider text-emerald-500">
                            {tr(lang, 'Assigned Captain', 'مقرر کردہ کیپٹن')}
                          </p>
                          <span className="font-mono text-xs font-black text-ds-gold-bright tabular-nums">
                            Rs. {Number(liveConfirmed.agreed_fare_pkr || liveConfirmed.proposed_fare_pkr || liveConfirmed.total_bill_pkr).toLocaleString()}
                          </span>
                        </div>
                        <p className="font-display font-bold text-sm truncate">
                          {liveConfirmed.partner_name || tr(lang, 'Verified Pro Captain', 'تصدیق شدہ پرو کیپٹن')}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-ds-micro opacity-80 truncate">
                            {liveConfirmed.partner_vehicle_name || liveConfirmed.vehicle_category_name || 'Vehicle'}
                          </span>
                          {liveConfirmed.partner_vehicle_number && (
                            <span className="px-1.5 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 font-mono text-ds-2xs font-black tracking-wider">
                              {liveConfirmed.partner_vehicle_number}
                            </span>
                          )}
                        </div>
                        <p className="text-ds-2xs font-mono font-bold text-emerald-500 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>{formatMaskedPhone(liveConfirmed.partner_masked_number || liveConfirmed.partner_phone, liveConfirmed.id)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSecureCommTarget({ booking: liveConfirmed, tab: 'call' })}
                        className="pr-no-3d min-h-ds-touch-sm px-3 py-2 rounded-ds-xl bg-ds-success hover:opacity-90 text-white text-ds-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Call', 'کال')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSecureCommTarget({ booking: liveConfirmed, tab: 'chat' })}
                        className="pr-no-3d pr-no-recolor pr-on-accent min-h-ds-touch-sm px-3 py-2 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 text-ds-xs font-extrabold inline-flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Chat', 'چیٹ')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (liveConfirmed && liveStage === 'active') {
                      setTrackedBookingId(liveConfirmed.id);
                      setViewActiveTripTab(true);
                    } else {
                      resetWizardInputs(bookingMode);
                      setConfirmedBooking(null);
                      setCurrentStep(0);
                      onGoToBookings(
                        liveStage === 'completed'
                          ? 'completed'
                          : liveStage === 'active'
                          ? 'active'
                          : 'pending'
                      );
                    }
                  }}
                  className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-xs sm:text-ds-sm shadow-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <MapPin className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tr(lang, 'Track My Ride', 'ٹریک مائی رائڈ')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetWizardInputs(bookingMode);
                    setConfirmedBooking(null);
                    setCurrentStep(0);
                  }}
                  className="pr-no-3d w-full min-h-ds-cta px-4 py-3 rounded-ds-xl bg-ds-surface-alt hover:bg-ds-surface-warm text-ds-text border border-ds-border-strong font-bold text-ds-xs sm:text-ds-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <HomeIcon className="w-4 h-4 text-ds-gold shrink-0" />
                  <span className="truncate">{tr(lang, 'Back to Home', 'ہوم پر واپس جائیں')}</span>
                </button>
              </div>

              {liveConfirmed && ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived'].includes(liveConfirmed.status) && (
                <button
                  type="button"
                  disabled={cancellingTrackingId === liveConfirmed.id}
                  onClick={() => setCancelModalBooking(liveConfirmed)}
                  className="pr-no-3d w-full min-h-ds-touch py-2.5 px-4 rounded-ds-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-ds-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55"
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}</span>
                </button>
              )}
            </motion.div>

            {/* MATCHING PUBLISHED DRIVER ROUTE CARDS BELOW PUBLISHED RIDE */}
            {!isGoNowBooking && matchingDriverRoutes.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="font-display text-sm sm:text-base font-black text-ds-text">
                    {tr(lang, 'Driver Routes on Your Way', 'آپ کے روٹ کے ڈرائیورز')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setRouteBrowserInitialId(null);
                      setRouteBrowserOpen(true);
                    }}
                    className="text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright hover:underline cursor-pointer"
                  >
                    {tr(lang, 'View All', 'سب دیکھیں')}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {matchingDriverRoutes.map((rt) => {
                    const rtPickup = extractShortAreaName(rt.start_address, tr(lang, 'Pick-up', 'پک اپ'), lang);
                    const rtDropoff = extractShortAreaName(rt.end_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang);
                    const rtTime = formatSimpleTimeRange(
                      rt.pickup_first_time || rt.leave_home_time || '8:30 AM',
                      rt.is_round_trip && rt.return_departure_time ? rt.return_departure_time : rt.end_arrival_time,
                      lang
                    );
                    const rtDays = formatShortcutDaysRange(rt.schedule_days, lang);
                    const rtSeatsOpen = Math.max(
                      0,
                      (Array.isArray(rt.seats) ? rt.seats.filter((s) => s.status === 'available').length : Number(rt.available_seats_count ?? 1))
                    );
                    const rtFareText =
                      Number(rt.per_passenger_fare_pkr || 0) > 0
                        ? `Rs. ${Number(rt.per_passenger_fare_pkr).toLocaleString()}`
                        : null;

                    return (
                      <div
                        key={rt.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setRouteBrowserInitialId(rt.id);
                          setRouteBrowserOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setRouteBrowserInitialId(rt.id);
                            setRouteBrowserOpen(true);
                          }
                        }}
                        className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 transition-all cursor-pointer active:scale-[0.99] ${
                          isDark
                            ? 'bg-ds-obsidian-soft border-white/15 hover:border-ds-gold/60 text-white'
                            : 'bg-white border-zinc-200 shadow-xs hover:border-ds-gold text-[#0D0D10]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                              <span className="font-display text-[15px] font-black truncate">{rtPickup}</span>
                            </div>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                              <span className="font-display text-[15px] font-black truncate">{rtDropoff}</span>
                            </div>
                          </div>

                          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11.5px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                            <span>{rtTime}</span>
                            <span aria-hidden="true">·</span>
                            <span>{rtDays}</span>
                            {rtSeatsOpen > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {tr(lang, `${rtSeatsOpen} seats`, `${rtSeatsOpen} سیٹیں`)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 flex flex-col items-end gap-1.5">
                          {rtFareText && (
                            <span className="font-mono text-sm font-black text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                              {rtFareText}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRouteBrowserInitialId(rt.id);
                              setRouteBrowserOpen(true);
                            }}
                            className="pr-no-3d pr-no-recolor min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0D0D10] text-[#F5D680] border border-[#DBA92F]/70 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{tr(lang, 'Open', 'کھولیں')}</span>
                            <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      <CancellationReasonModal
        isOpen={Boolean(cancelModalBooking)}
        role="passenger"
        booking={cancelModalBooking}
        config={config}
        lang={lang}
        busy={Boolean(cancelModalBooking && cancellingTrackingId === cancelModalBooking.id)}
        onClose={() => setCancelModalBooking(null)}
        onConfirmCancel={async (reasonCode, reasonText) => {
          if (!cancelModalBooking) return;
          await handleCancelBooking(cancelModalBooking, reasonCode, reasonText);
        }}
      />

      {shareModalBooking && (
        <ShareTripStatusModal
          isOpen={Boolean(shareModalBooking)}
          booking={shareModalBooking}
          lang={lang}
          passengerName={passengerName}
          onClose={() => setShareModalBooking(null)}
        />
      )}

      <InvoiceViewerModal
        booking={invoiceModalBooking}
        viewerRole="passenger"
        passengerName={passengerName}
        lang={lang}
        onClose={() => setInvoiceModalBooking(null)}
      />

      {completionRatingBooking && (
        <div className="fixed inset-0 z-[9995] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className={`w-full max-w-md rounded-3xl border p-6 space-y-5 shadow-2xl ${
              isDark ? 'bg-ds-obsidian-soft border-ds-gold/50 text-white' : 'bg-white border-zinc-200 text-ds-text'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-ds-gold-bright to-ds-gold-deep text-ds-text flex items-center justify-center shrink-0 shadow-md">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <span className="text-ds-2xs font-mono font-bold uppercase tracking-wider text-emerald-500 block">
                    {tr(lang, 'Trip Completed', 'سفر مکمل ہو گیا')}
                  </span>
                  <h3 className="font-display text-lg font-extrabold truncate">
                    {tr(lang, 'Rate Your Captain', 'کیپٹن کو ریٹنگ دیں')}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompletionRatingBooking(null)}
                aria-label="Close rating dialog"
                className="p-1.5 rounded-full hover:bg-zinc-500/15 text-zinc-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
              isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-ds-surface-warm border-ds-border-warm'
            }`}>
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">
                  {completionRatingBooking.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن')}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  {completionRatingBooking.partner_vehicle_name || completionRatingBooking.vehicle_category_name || 'Vehicle'}
                  {completionRatingBooking.partner_vehicle_number ? ` · ${completionRatingBooking.partner_vehicle_number}` : ''}
                </p>
              </div>
              <span className="font-display font-black text-base text-ds-gold shrink-0 tabular-nums">
                Rs. {Number(completionRatingBooking.agreed_fare_pkr || completionRatingBooking.total_bill_pkr || 0).toLocaleString()}
              </span>
            </div>

            <div className="text-center space-y-2">
              <p className="text-xs font-semibold text-zinc-400">
                {tr(lang, 'How was your experience?', 'آپ کا سفر کیسا رہا؟')}
              </p>
              <div className="flex items-center justify-center gap-2">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setCompletionRatingStars(value)}
                    aria-label={`${value} stars`}
                    className="p-1.5 transition-transform hover:scale-110 active:scale-95"
                  >
                    <Star
                      className={`w-9 h-9 transition-colors ${
                        value <= completionRatingStars
                          ? 'text-ds-gold-bright fill-ds-gold-bright'
                          : isDark
                          ? 'text-zinc-700'
                          : 'text-zinc-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={2}
              value={completionRatingComment}
              onChange={(e) => setCompletionRatingComment(e.target.value)}
              placeholder={tr(lang, 'Optional feedback for your Captain...', 'کیپٹن کے لیے کوئی رائے (اختیاری)...')}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-ds-gold ${
                isDark ? 'bg-ds-obsidian-elevated border-zinc-800 text-white placeholder:text-zinc-500' : 'bg-white border-zinc-200 text-ds-text'
              }`}
            />

            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={submittingCompletionRating}
                onClick={() => setCompletionRatingBooking(null)}
                className={`py-3 rounded-xl border font-bold text-xs ${
                  isDark ? 'border-zinc-700 bg-zinc-900 text-zinc-300' : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                }`}
              >
                {tr(lang, 'Skip', 'چھوڑیں')}
              </button>
              <button
                type="button"
                disabled={submittingCompletionRating}
                onClick={handleSubmitCompletionRating}
                className="col-span-2 py-3 rounded-xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-ds-text font-extrabold text-xs shadow-lg flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {submittingCompletionRating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{tr(lang, 'Submit Rating', 'ریٹنگ جمع کروائیں')}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
      {secureCommTarget && (
        <SecureCallAndChatModal
          isOpen={Boolean(secureCommTarget)}
          bookingId={secureCommTarget.booking.id}
          role="passenger"
          peerName={secureCommTarget.booking.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن')}
          peerRoleLabel={tr(lang, 'Assigned Captain · Privacy Masked', 'مقرر شدہ کیپٹن · نمبر پوشیدہ')}
          maskedNumber={secureCommTarget.booking.partner_masked_number || secureCommTarget.booking.partner_phone}
          initialTab={secureCommTarget.tab}
          incomingOffer={secureCommTarget.incomingOffer || null}
          lang={lang}
          onClose={() => setSecureCommTarget(null)}
        />
      )}
      <PassengerRouteBrowserModal
        open={routeBrowserOpen}
        onClose={() => {
          setRouteBrowserOpen(false);
          setRouteBrowserInitialId(null);
        }}
        lang={lang}
        config={config}
        pickup={pickup}
        dropoff={dropoff}
        serviceType={serviceType}
        packageDays={selectedPackageDays}
        isRoundTrip={returnJourney}
        initialRouteId={routeBrowserInitialId}
        onSelectSeatForStandardBooking={(selection: RouteSeatHandoffSelection) => {
          const rt = selection.route;
          const canonCat = normalizeFleetCategoryId(rt.vehicle_category_id, rt.vehicle_name);
          const matchedVeh = vehiclesList.find(
            (v) => v.id === rt.vehicle_category_id || v.id === canonCat || v.slug === canonCat
          );
          setRouteBrowserOpen(false);
          setViewActiveTripTab(false);
          setConfirmedBooking(null);
          const chosenDir = selection.tripDirection || (rt.is_round_trip ? 'both' : 'morning');
          const chosenPkgType = selection.bookingPackageType || 'monthly';
          const targetDays =
            chosenPkgType === 'daily'
              ? 1
              : selection.packageDays === 30 || selection.packageDays === 26 || selection.packageDays === 22
              ? selection.packageDays
              : rt.package_days === 30
              ? 30
              : rt.package_days === 26
              ? 26
              : 22;
          const targetTripsPerDay = chosenDir === 'both' ? 2 : 1;
          const seatsSelectedCount = Math.max(1, selection.seatNumbers.length);
          const baseTotalForSeat =
            selection.proposedFarePerRidePkr && selection.proposedFarePerRidePkr > 0
              ? Math.round(
                  selection.proposedFarePerRidePkr *
                    targetTripsPerDay *
                    targetDays *
                    computeSeatFareMultiplier(seatsSelectedCount).multiplier
                )
              : Number(rt.per_passenger_fare_pkr || 0) > 0
              ? Math.round(
                  Number(rt.per_passenger_fare_pkr) *
                    (chosenDir === 'both' ? 1 : 0.55) *
                    (targetDays / ([22, 26, 30].includes(Number(rt.package_days)) ? Number(rt.package_days) : 22)) *
                    computeSeatFareMultiplier(seatsSelectedCount).multiplier
                )
              : 0;
          const seatCtxPayload = {
            routeId: rt.id,
            routeTitle: rt.title || `${rt.start_address} → ${rt.end_address}`,
            partnerId: rt.partner_id,
            partnerName: rt.partner_name || 'Verified Captain',
            vehicleName: rt.vehicle_name || '',
            seatNumbers: selection.seatNumbers,
            gender: selection.gender,
            tripDirection: chosenDir,
            bookingPackageType: chosenPkgType,
            packageDays: targetDays,
            baseTotalFarePkr: baseTotalForSeat > 0 ? baseTotalForSeat : undefined,
            lockedServiceType: selection.serviceType,
          };
          const schedDays = rt.schedule_days?.length ? rt.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
          const pTime =
            chosenDir === 'return'
              ? rt.return_departure_time || '05:30 PM'
              : rt.pickup_first_time || rt.leave_home_time || '08:30 AM';
          const dTime =
            chosenDir === 'morning'
              ? rt.end_arrival_time || '09:15 AM'
              : rt.return_departure_time || rt.end_arrival_time || '05:30 PM';
          const nextPickup: MapPoint | null =
            pickup && userTouchedPickupRef.current
              ? pickup
              : rt.start_address && Number.isFinite(Number(rt.start_lat)) && Number.isFinite(Number(rt.start_lng))
              ? {
                  label: rt.start_address,
                  lat: Number(rt.start_lat),
                  lng: Number(rt.start_lng),
                }
              : pickup;
          const nextDropoff: MapPoint | null =
            dropoff && userTouchedDropoffRef.current
              ? dropoff
              : rt.end_address && Number.isFinite(Number(rt.end_lat)) && Number.isFinite(Number(rt.end_lng))
              ? {
                  label: rt.end_address,
                  lat: Number(rt.end_lat),
                  lng: Number(rt.end_lng),
                }
              : dropoff;

          setSelectedRouteSeatContext(seatCtxPayload);
          setBookingMode('schedule');
          setServiceType(selection.serviceType);
          setReturnJourney(chosenDir === 'both');
          setSelectedPackageDays(targetDays === 1 ? 22 : targetDays);
          setTravelDays(schedDays);
          setPickupTime(pTime);
          setDropoffTime(dTime);
          setStartDate((prev) => prev || new Date().toISOString().slice(0, 10));
          setPassengersCount(seatsSelectedCount);
          if (baseTotalForSeat > 0) {
            pendingAiOfferFareRef.current = baseTotalForSeat;
            setOfferedFare(baseTotalForSeat);
          }
          if (matchedVeh) setSelectedVehicleId(matchedVeh.id);
          if (nextPickup) setPickup(nextPickup);
          if (nextDropoff) setDropoff(nextDropoff);

          if (selection.directConfirmBooked && nextPickup && nextDropoff) {
            void handleConfirmBooking({
              viaWhatsApp: false,
              override: {
                bookingMode: 'schedule',
                serviceType: selection.serviceType,
                pickup: nextPickup,
                dropoff: nextDropoff,
                vehicleId: matchedVeh?.id || selectedVehicle?.id,
                proposedFarePkr: baseTotalForSeat > 0 ? baseTotalForSeat : undefined,
                routeSeatContext: seatCtxPayload,
                passengersCount: seatsSelectedCount,
                returnJourney: chosenDir === 'both',
                packageDays: targetDays === 1 ? 22 : targetDays,
                travelDays: schedDays,
                pickupTime: pTime,
                dropoffTime: dTime,
              },
            });
            return;
          }

          setCurrentStep(1);
          toast.success(
            tr(
              lang,
              `Seat #${selection.seatNumbers.join(', #')} selected! Confirm Pickup & Drop-off to jump straight to your Final Bill.`,
              `سیٹ #${selection.seatNumbers.join(', #')} منتخب ہو گئی! پک اپ اور ڈراپ آف کنفرم کرتے ہی سیدھا فائنل بل کھلے گا۔`
            )
          );
        }}
      />

      {/* Mandatory Passenger Scheduled Ride Policy & Direct-Payment Zero-Liability Agreement */}
      <RidePolicyAgreementModal
        open={Boolean(pendingScheduleConfirm)}
        role="passenger"
        lang={lang}
        isDark={isDark}
        busy={submitting}
        onCancel={() => setPendingScheduleConfirm(null)}
        onConfirm={() => {
          const opts = pendingScheduleConfirm;
          setPendingScheduleConfirm(null);
          if (opts) void handleConfirmBooking(opts);
        }}
      />
    </div>
  );
};
