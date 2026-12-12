import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit2,
  FileText,
  Loader2,
  MapPin,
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
  Sparkles,
  TrendingUp,
  Users,
  User as UserIcon,
  Fuel,
  CarFront,
  ArrowRight,
  Zap,
  Search,
  SlidersHorizontal,
  Star,
  Briefcase,
  Home as HomeIcon,
  X,
} from 'lucide-react';
import { AnalogClockPicker } from '../../components/AnalogClockPicker';
import {
  AnimatedStatusBadge,
  BOOKING_CARD_SPRING,
  resolveBookingStageBucket,
} from '../../components/BookingMotion';
import { LuxuryMonogram, VehicleImage } from '../../components/BrandMark';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { CaptainTierProgressBar } from '../../components/CaptainTierProgressBar';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { LocationAutocomplete, reverseGeocodePakistan } from '../../components/LocationAutocomplete';
import { PassengerRouteBrowserModal, type RouteSeatHandoffSelection } from '../../components/PassengerRouteBrowserModal';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { ShareTripStatusModal } from '../../components/ShareTripStatusModal';
import { StreetMap } from '../../components/StreetMap';
import { LookingForCaptainFullScreenView } from './LookingForCaptainFullScreenView';
import { DEFAULT_PUBLIC_CONFIG } from '../../config/defaultConfig';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr, trBookingStatus, trDay, trService } from '../../i18n/translations';
import type {
  Booking,
  DemandMapData,
  FleetCategory,
  Language,
  MapPoint,
  PublicConfig,
  PublicDriverQrBio,
  RouteResult,
  SeatGender,
  ServiceType,
} from '../../types';
import { apiRequest, isBackendOfflineError, isNotFoundOrOfflineError } from '../../utils/api';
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
  getGoogleMapsPinUrl,
  getGoogleMapsRouteUrl,
  getScheduledWindowInfo,
  isBookingActiveOnDashboard,
  OFFICIAL_WHATSAPP_DISPLAY,
  triggerExternalUrl,
} from '../../utils/bookingExpiry';
import { isActiveBookingStatus, isPendingBookingStatus } from './PassengerSecondaryViews';
import { enableInAppNotifications } from '../../utils/permissions';
import { computeSeatFareMultiplier, getFleetCategoryShortLabel, normalizeFleetCategoryId } from '../../utils/fleetCategory';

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
    syncBookingSummary,
    publishAvailableRide,
    cancelAvailableRideInFirestore,
    boostAvailableRideFareInFirestore,
    submitAvailableRideRatingInFirestore,
  } = useFirebase();
  const { isDark } = useTheme();

  // Initialize booking mode & service type (supports direct launch from home poster buttons)
  const [bookingMode, setBookingMode] = useState<'go_now' | 'schedule'>(() => {
    try {
      const saved = sessionStorage.getItem('pr_initial_mode');
      return saved === 'go_now' ? 'go_now' : 'schedule';
    } catch {
      return 'schedule';
    }
  });

  const [serviceType, setServiceType] = useState<ServiceType>(() => {
    try {
      const saved = sessionStorage.getItem('pr_initial_service');
      return saved ? (saved as ServiceType) : 'pick_and_drop';
    } catch {
      return 'pick_and_drop';
    }
  });

  // 0 = Service Selector Home Screen (Instant Booking, Pick & Drop, Ride Sharing, Fuel Sharing)
  // If user came from a specific button on welcome/website page, jump straight to Step 1!
  const [currentStep, setCurrentStep] = useState<BookingStep>(() => {
    try {
      const saved = sessionStorage.getItem('pr_initial_service');
      if (saved) {
        sessionStorage.removeItem('pr_initial_service');
        sessionStorage.removeItem('pr_initial_mode');
        return 1;
      }
    } catch {}
    return 0;
  });

  // Step 1: Pickup
  const [pickup, setPickup] = useState<MapPoint | null>({
    label: 'Faizabad Interchange, Islamabad / Rawalpindi',
    lat: 33.664963,
    lng: 73.087013,
  });

  // Step 2: Drop-off
  const [dropoff, setDropoff] = useState<MapPoint | null>(null);

  // Routing State (computed dynamically once drop-off pin is placed)
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [activeNavMetrics, setActiveNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);

  // Step 3: Time Selection (must be explicitly confirmed via clock before advancing)
  const [pickupTime, setPickupTime] = useState('');
  const [dropoffTime, setDropoffTime] = useState('');
  const [activeClockTarget, setActiveClockTarget] = useState<'pickup' | 'dropoff' | null>(null);

  // Step 4: Date, Package, Travel Days & Passengers (date & passengers must be explicitly selected)
  const [startDate, setStartDate] = useState('');
  const [selectedPackageDays, setSelectedPackageDays] = useState<number>(() => {
    try {
      const pkgDays = Number(sessionStorage.getItem('pr_initial_package_days') || '');
      sessionStorage.removeItem('pr_initial_package_days');
      return pkgDays === 26 ? 26 : 22;
    } catch {
      return 22;
    }
  });
  const [travelDays, setTravelDays] = useState<string[]>(() =>
    selectedPackageDays === 26
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  );
  const [passengersCount, setPassengersCount] = useState<number>(() =>
    bookingMode === 'go_now' ? 1 : 0
  );
  const [returnJourney, setReturnJourney] = useState<boolean>(true);

  // Step 5: Fleet Vehicle Selection
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(() => {
    try {
      const savedVeh = sessionStorage.getItem('pr_initial_vehicle');
      sessionStorage.removeItem('pr_initial_vehicle');
      return savedVeh || 'fleet-economy';
    } catch {
      return 'fleet-economy';
    }
  });

  // Step 6: Billing & Confirmation + Final Review Modal
  const [offeredFare, setOfferedFare] = useState<number>(20240);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'wallet' | 'jazzcash_easypaisa'>('cash');
  const [notes, setNotes] = useState('');
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Step 7: Confirmed Receipt
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);
  const [lastWhatsAppUrl, setLastWhatsAppUrl] = useState<string | null>(null);
  const [cancelModalBooking, setCancelModalBooking] = useState<Booking | null>(null);
  const [cancellingTrackingId, setCancellingTrackingId] = useState<string | null>(null);
  const [routeBrowserOpen, setRouteBrowserOpen] = useState(false);
  const [selectedRouteSeatContext, setSelectedRouteSeatContext] = useState<{
    routeId: string;
    routeTitle: string;
    partnerId: string;
    partnerName: string;
    vehicleName: string;
    seatNumbers: number[];
    gender: SeatGender;
  } | null>(null);
  const appliedQrIdRef = useRef<string | null>(null);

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
    setDropoff(null);
    setRoute(null);
    setPickupTime('');
    setDropoffTime('');
    setActiveClockTarget(null);
    setStartDate('');
    setSelectedPackageDays(pkgDays);
    setTravelDays(pkgDays === 26 ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    setPassengersCount(mode === 'go_now' ? 1 : 0);
    setReturnJourney(true);
    setNotes('');
    setSelectedRouteSeatContext(null);
    setShowReviewModal(false);
    setSubmitError(null);
    setPredictiveRoute(null);
    setDynamicPricing(null);
  };

  // Secondary Active Trip Drawer State
  const [shareModalBooking, setShareModalBooking] = useState<Booking | null>(null);
  const [invoiceModalBooking, setInvoiceModalBooking] = useState<Booking | null>(null);
  const [viewActiveTripTab, setViewActiveTripTab] = useState(false);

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
      const customFare = Number(draft.proposedFarePkr || draft.estimatedFarePkr);
      pendingAiOfferFareRef.current = customFare > 0 ? customFare : null;
      setOfferedFare(customFare > 0 ? customFare : draft.estimatedFarePkr);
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
  const userTouchedPickupRef = useRef(false);
  const userTouchedDropoffRef = useRef(false);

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
        const res = await apiRequest<RouteResult>(
          `/api/map/route?fromLat=${pickup.lat}&fromLng=${pickup.lng}&toLat=${dropoff.lat}&toLng=${dropoff.lng}`
        );
        if (!cancelled && res?.distanceKm) {
          setRoute(res);
          return;
        }
      } catch {
        // Fallback to direct OSRM browser query on static hosting
      }

      try {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${pickup.lng},${pickup.lat};${dropoff.lng},${dropoff.lat}?overview=full&geometries=geojson`;
        const osrmRes = await fetch(osrmUrl);
        if (osrmRes.ok) {
          const osrmData = await osrmRes.json();
          const firstRoute = osrmData?.routes?.[0];
          if (!cancelled && firstRoute) {
            const coords = Array.isArray(firstRoute.geometry?.coordinates)
              ? firstRoute.geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng] as [number, number])
              : [
                  [pickup.lat, pickup.lng] as [number, number],
                  [dropoff.lat, dropoff.lng] as [number, number],
                ];
            setRoute({
              distanceKm: Math.max(1, Math.round((firstRoute.distance / 1000) * 10) / 10),
              durationMin: Math.max(3, Math.round(firstRoute.duration / 60)),
              coordinates: coords,
            });
            return;
          }
        }
      } catch {
        // Fallback to Haversine road estimate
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

  // Dynamic rate resolver per fleet vehicle
  const calculateVehiclePrice = (v: FleetCategory) => {
    const dist = route?.distanceKm || 18.4;

    // 1. INSTANT BOOKING (Entire vehicle, single point-to-point trip, automatic per-km calculation)
    if (bookingMode === 'go_now') {
      let ratePerKm = 55; // Default Economy: Rs 55/km

      if (v.slug.includes('bike')) {
        ratePerKm = 25; // Motorbike Rs 25/km
      } else if (v.slug.includes('rickshaw')) {
        ratePerKm = 30; // Rickshaw Rs 30/km
      } else if (v.slug.includes('economy')) {
        ratePerKm = 55; // Economy Rs 55/km
      } else if (v.slug === 'comfort') {
        ratePerKm = 65; // Comfort Rs 65/km
      } else if (v.slug.includes('comfort-plus')) {
        ratePerKm = 80; // Comfort Plus Rs 80/km
      } else if (v.slug.includes('sedan')) {
        ratePerKm = 100; // Sedan Rs 100/km
      } else if (v.slug.includes('suv')) {
        ratePerKm = 120; // SUV Rs 120/km (+20)
      } else if (v.slug.includes('premium')) {
        ratePerKm = 140; // Premium Rs 140/km (+20)
      } else if (v.slug.includes('luxury')) {
        ratePerKm = 160; // Luxury Rs 160/km (+20)
      } else if (v.slug.includes('van-7')) {
        ratePerKm = 180; // Van 7-seater Rs 180/km
      } else if (v.slug.includes('van-12')) {
        ratePerKm = 200; // Van 12-seater Rs 200/km
      } else if (v.slug.includes('van-15')) {
        ratePerKm = 220; // Van 15-seater Rs 220/km
      } else if (v.slug.includes('coaster')) {
        ratePerKm = 250; // Coaster Rs 250/km
      } else {
        ratePerKm = (v.per_km_min_pkr + v.per_km_max_pkr) / 2 || 60;
      }

      const totalKm = Math.round(dist * 10) / 10;
      const calculatedTotal = Math.max(ratePerKm, Math.round(totalKm * ratePerKm));

      return {
        ratePerKm,
        totalKm,
        totalPrice: calculatedTotal,
        singleSeatTotal: calculatedTotal,
        rawSeatsTotal: calculatedTotal,
        discountSavings: 0,
        seatPricing: { seats: 1, multiplier: 1, discountPct: 0 },
      };
    }

    // 2. SCHEDULED / MONTHLY PACKAGES (Pick & Drop, Ride Sharing, Fuel Sharing)
    const dailyTrips = returnJourney ? 2 : 1;
    const totalKm = Math.round(dist * dailyTrips * selectedPackageDays * 10) / 10;
    const isDriverRouteSeat = Boolean(selectedRouteSeatContext);

    let ratePerKm = (v.per_km_min_pkr + v.per_km_max_pkr) / 2;

    if (isDriverRouteSeat) {
      // Booking individual seat(s) on a registered Driver Route uses shared per-seat routine rates,
      // matching Pick & Drop, Ride Sharing, or Fuel Sharing instead of whole-vehicle charter rates.
      if (v.slug.includes('economy')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
      } else if (v.slug.includes('comfort-plus')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 27 : serviceType === 'ride_sharing' ? 22 : 19;
      } else if (v.slug === 'comfort') {
        ratePerKm = serviceType === 'pick_and_drop' ? 26 : serviceType === 'ride_sharing' ? 21 : 18.5;
      } else if (v.slug.includes('sedan')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 28 : serviceType === 'ride_sharing' ? 22 : 19;
      } else if (v.slug.includes('suv')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 24 : 20;
      } else if (v.slug.includes('premium')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 34 : serviceType === 'ride_sharing' ? 27 : 23;
      } else if (v.slug.includes('luxury')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 38 : serviceType === 'ride_sharing' ? 30 : 25;
      } else if (v.slug.includes('van-7')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 22.5 : serviceType === 'ride_sharing' ? 19 : 17;
      } else if (v.slug.includes('van-12')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 21.25 : serviceType === 'ride_sharing' ? 18 : 16;
      } else if (v.slug.includes('van-15')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 20.5 : serviceType === 'ride_sharing' ? 17.5 : 15.5;
      } else if (v.slug.includes('coaster')) {
        ratePerKm = serviceType === 'pick_and_drop' ? 17.25 : serviceType === 'ride_sharing' ? 15 : 13.5;
      } else if (v.slug.includes('bike')) {
        ratePerKm = 12;
      } else if (v.slug.includes('rickshaw')) {
        ratePerKm = 16;
      }
    } else if (v.slug.includes('economy')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
    } else if (v.slug.includes('comfort-plus')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 40 : serviceType === 'ride_sharing' ? 24 : 21;
    } else if (v.slug === 'comfort') {
      ratePerKm = serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 22 : 19;
    } else if (v.slug.includes('sedan')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 60 : serviceType === 'ride_sharing' ? 25 : 22;
    } else if (v.slug.includes('suv')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 70 : serviceType === 'ride_sharing' ? 28 : 24;
    } else if (v.slug.includes('premium')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 75 : serviceType === 'ride_sharing' ? 32 : 28;
    } else if (v.slug.includes('luxury')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 100 : serviceType === 'ride_sharing' ? 38 : 32;
    } else if (v.slug.includes('van-7')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 22.5 : serviceType === 'ride_sharing' ? 19 : 17;
    } else if (v.slug.includes('van-12')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 21.25 : serviceType === 'ride_sharing' ? 18 : 16;
    } else if (v.slug.includes('van-15')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 20.5 : serviceType === 'ride_sharing' ? 17.5 : 15.5;
    } else if (v.slug.includes('coaster')) {
      ratePerKm = serviceType === 'pick_and_drop' ? 17.25 : serviceType === 'ride_sharing' ? 15 : 13.5;
    } else if (v.slug.includes('bike')) {
      ratePerKm = 12;
    } else if (v.slug.includes('rickshaw')) {
      ratePerKm = 16;
    }

    // Scheduled Monthly Services (Pick & Drop, Ride Sharing, Fuel Sharing):
    // 1 seat = 1x, 2 seats = 2x (double), 3+ seats = 5% multi-seat discount.
    const seatPricing = computeSeatFareMultiplier(passengersCount);
    const singleSeatTotal = Math.round(totalKm * ratePerKm);
    const rawSeatsTotal = Math.round(totalKm * ratePerKm * seatPricing.seats);
    const calculatedTotal = Math.round(totalKm * ratePerKm * seatPricing.multiplier);
    return {
      ratePerKm,
      totalKm,
      totalPrice: calculatedTotal,
      singleSeatTotal,
      rawSeatsTotal,
      discountSavings: Math.max(0, rawSeatsTotal - calculatedTotal),
      seatPricing,
    };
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

  const referenceFare = useMemo(() => {
    if (!selectedVehicle) return 20240;
    return calculateVehiclePrice(selectedVehicle).totalPrice;
  }, [selectedVehicle, route?.distanceKm, returnJourney, selectedPackageDays, serviceType, bookingMode, passengersCount, selectedRouteSeatContext]);

  useEffect(() => {
    if (pendingAiOfferFareRef.current && pendingAiOfferFareRef.current > 0) {
      setOfferedFare(pendingAiOfferFareRef.current);
      return;
    }
    setOfferedFare(referenceFare);
  }, [referenceFare]);

  const minOfferFare = Math.round(referenceFare * 0.9);

  const toast = useToast();

  const pendingConfirmAfterAuthRef = useRef<{ viaWhatsApp?: boolean } | null>(null);
  const confirmBookingFnRef = useRef<((options?: { viaWhatsApp?: boolean }) => Promise<void>) | null>(null);

  // Confirm & Submit Booking
  const handleConfirmBooking = async (options?: { viaWhatsApp?: boolean }) => {
    const launchViaWhatsApp = Boolean(options?.viaWhatsApp);
    if (!pickup || !dropoff || !selectedVehicle) {
      const msg = tr(lang, 'Please complete all booking steps.', 'براہ کرم بُکنگ کے تمام مراحل مکمل کریں۔');
      setSubmitError(msg);
      toast.warning(msg);
      return;
    }
    if (isAuthenticated === false && onRequireAuth) {
      pendingConfirmAfterAuthRef.current = { viaWhatsApp: launchViaWhatsApp };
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
    const calc = calculateVehiclePrice(selectedVehicle);
    const pickupAddrLabel =
      pickup.label && !isRawCoordsLabel(pickup.label)
        ? pickup.label
        : `Pin (${pickup.lat.toFixed(4)}, ${pickup.lng.toFixed(4)})`;
    const dropoffAddrLabel =
      dropoff.label && !isRawCoordsLabel(dropoff.label)
        ? dropoff.label
        : `Pin (${dropoff.lat.toFixed(4)}, ${dropoff.lng.toFixed(4)})`;
    const routeTag = selectedRouteSeatContext
      ? `[RouteSeat:${selectedRouteSeatContext.routeId}#${selectedRouteSeatContext.seatNumbers.join(',')}:${selectedRouteSeatContext.gender}]`
      : '';
    const trimmedNotes = notes.trim();
    const finalNotes = routeTag
      ? `${routeTag}${trimmedNotes ? ` ${trimmedNotes}` : ''}`.slice(0, 480)
      : trimmedNotes;
    const priorityCaptainId = selectedRouteSeatContext?.partnerId || qrDriverBio?.id;
    try {
      const res = await apiRequest<{ booking: Booking }>('/api/passenger/bookings', {
        method: 'POST',
        role: 'passenger',
        body: {
          passengerName,
          bookingMode,
          serviceType,
          pickupAddress: pickupAddrLabel,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffAddress: dropoffAddrLabel,
          dropoffLat: dropoff.lat,
          dropoffLng: dropoff.lng,
          distanceKm: route?.distanceKm || calc.totalKm || 10,
          durationMin: route?.durationMin || 20,
          vehicleCategoryId: selectedVehicle.id,
          seatsRequested: Math.max(1, passengersCount),
          pickupDate: startDate || new Date().toISOString().slice(0, 10),
          pickupTime: pickupTime || '9:15 AM',
          expectedDropoffDate: startDate || new Date().toISOString().slice(0, 10),
          expectedDropoffTime: dropoffTime || '6:00 PM',
          returnJourney,
          packageId: bookingMode === 'schedule' ? (selectedPackageDays === 22 ? 'pkg-22-days' : 'pkg-26-days') : undefined,
          packageDays: bookingMode === 'schedule' ? selectedPackageDays : undefined,
          scheduleDays: travelDays,
          notes: finalNotes,
          proposedFarePkr: offeredFare,
          ...(priorityCaptainId ? { priorityPartnerId: priorityCaptainId } : {}),
        },
      });

      if (res?.booking) {
        const createdBooking: Booking = {
          ...res.booking,
          passenger_name: res.booking.passenger_name || passengerName,
          passenger_phone: res.booking.passenger_phone || passengerPhone || undefined,
          vehicle_category_name: res.booking.vehicle_category_name || selectedVehicle.name,
          schedule_days: Array.isArray(res.booking.schedule_days) ? res.booking.schedule_days : travelDays,
        };
        autoOpenedActiveIdRef.current = null;
        setConfirmedBooking(createdBooking);
        setShowReviewModal(false);
        setCurrentStep(7);
        setSelectedRouteSeatContext(null);
        onClearQrDriver?.();
        onBookingCreated?.(createdBooking);
        if (launchViaWhatsApp && bookingMode === 'schedule') {
          const waUrl = buildBookingWhatsAppUrl(createdBooking, {
            packageDays: selectedPackageDays,
            travelDays,
            vehicleName: selectedVehicle.name,
            passengerName,
            passengerPhone,
          });
          setLastWhatsAppUrl(waUrl);
          triggerExternalUrl(waUrl);
          toast.info(
            tr(
              lang,
              'Ride summary & Google Maps route shared to WhatsApp!',
              'رائیڈ کی تفصیلات اور گوگل میپس روٹ واٹس ایپ پر شیئر کر دیا گیا!'
            )
          );
        } else {
          setLastWhatsAppUrl(null);
        }
        let cloudPublish: { ok: boolean; reason?: 'unauthenticated' | 'unverified_email' } = { ok: false };
        try {
          cloudPublish = await publishAvailableRide(createdBooking);
        } catch {
          cloudPublish = { ok: false };
        }
        if (firebaseUser?.emailVerified) {
          void syncBookingSummary({
            bookingCode: createdBooking.id,
            bookingMode,
            serviceType,
            pickupAddress: pickupAddrLabel,
            dropoffAddress: dropoffAddrLabel,
            distanceKm: createdBooking.distance_km || route?.distanceKm || 10,
            farePkr: offeredFare,
            status: createdBooking.status || 'searching',
          }).catch(() => {});
        }
        if (cloudPublish.ok) {
          toast.success(
            tr(
              lang,
              `Booking ${createdBooking.id} sent live to Pro Partners & Admin!`,
              `بُکنگ ${createdBooking.id} ڈرائیورز اور ایڈمن کو لائیو بھیج دی گئی!`
            )
          );
        } else if (cloudPublish.reason === 'unverified_email') {
          toast.warning(
            tr(
              lang,
              `Booking ${createdBooking.id} saved locally, but live driver broadcast needs verified email or Google Sign-In.`,
              `بُکنگ ${createdBooking.id} محفوظ ہو گئی، لیکن دوسرے موبائل پر ڈرائیور کو بھیجنے کے لیے ای میل تصدیق یا Google لاگ اِن کریں۔`
            )
          );
        } else {
          toast.warning(
            tr(
              lang,
              `Booking ${createdBooking.id} saved, but cloud dispatch did not receive it. Sign in with Google or verified Email to broadcast to other phones.`,
              `بُکنگ ${createdBooking.id} محفوظ ہو گئی، مگر کلاؤڈ پر نہیں جا سکی۔ دوسرے موبائل پر بھیجنے کے لیے Google یا تصدیق شدہ ای میل سے لاگ اِن کریں۔`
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
      if (isBackendOfflineError(err)) {
        const nowIso = new Date().toISOString();
        const codeSuffix = String(Date.now()).slice(-6);
        const storageUid = firebaseUser?.uid || passengerId;
        const localBooking: Booking = {
          id: `BK-${codeSuffix}`,
          invoice_number: `INV-PR-${codeSuffix}`,
          passenger_id: storageUid || 'passenger',
          passenger_name: passengerName,
          passenger_phone: passengerPhone || undefined,
          partner_id: null,
          booking_mode: bookingMode,
          service_type: serviceType,
          status: 'searching',
          pickup_address: pickupAddrLabel,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          dropoff_address: dropoffAddrLabel,
          dropoff_lat: dropoff.lat,
          dropoff_lng: dropoff.lng,
          distance_km: route?.distanceKm || calc.totalKm || 10,
          duration_min: route?.durationMin || 20,
          vehicle_category_id: selectedVehicle.id,
          vehicle_category_name: selectedVehicle.name,
          seats_requested: Math.max(1, passengersCount),
          pickup_date: startDate || new Date().toISOString().slice(0, 10),
          pickup_time: pickupTime || '9:15 AM',
          expected_dropoff_date: startDate || new Date().toISOString().slice(0, 10),
          expected_dropoff_time: dropoffTime || '6:00 PM',
          actual_dropoff_time: null,
          return_journey: returnJourney ? 1 : 0,
          package_id: bookingMode === 'schedule' ? (selectedPackageDays === 22 ? 'pkg-22-days' : 'pkg-26-days') : null,
          schedule_days: travelDays,
          notes: finalNotes,
          proposed_fare_pkr: offeredFare,
          agreed_fare_pkr: offeredFare,
          total_bill_pkr: offeredFare,
          amount_paid_pkr: paymentMethod === 'wallet' ? offeredFare : 0,
          commission_pkr: Math.round(offeredFare * 0.15),
          commission_pct: 15,
          driver_payout_pkr: Math.round(offeredFare * 0.85),
          base_fare_pkr: 0,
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
        onBookingCreated?.(localBooking);
        let cloudPublish: { ok: boolean; reason?: 'unauthenticated' | 'unverified_email' } = { ok: false };
        try {
          cloudPublish = await publishAvailableRide(localBooking);
        } catch {
          cloudPublish = { ok: false };
        }
        void fetch('/api/push/dispatch-ride', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...localBooking,
            ...(priorityCaptainId ? { priorityPartnerId: priorityCaptainId } : {}),
          }),
        }).catch(() => {});
        if (firebaseUser?.emailVerified) {
          void syncBookingSummary({
            bookingCode: localBooking.id,
            bookingMode,
            serviceType,
            pickupAddress: pickupAddrLabel,
            dropoffAddress: dropoffAddrLabel,
            distanceKm: localBooking.distance_km,
            farePkr: offeredFare,
            status: 'searching',
          }).catch(() => {});
        }
        autoOpenedActiveIdRef.current = null;
        setConfirmedBooking(localBooking);
        setShowReviewModal(false);
        setCurrentStep(7);
        setSelectedRouteSeatContext(null);
        onClearQrDriver?.();
        if (launchViaWhatsApp && bookingMode === 'schedule') {
          const waUrl = buildBookingWhatsAppUrl(localBooking, {
            packageDays: selectedPackageDays,
            travelDays,
            vehicleName: selectedVehicle.name,
            passengerName,
            passengerPhone,
          });
          setLastWhatsAppUrl(waUrl);
          triggerExternalUrl(waUrl);
          toast.info(
            tr(
              lang,
              'Ride summary & Google Maps route shared to WhatsApp!',
              'رائیڈ کی تفصیلات اور گوگل میپس روٹ واٹس ایپ پر شیئر کر دیا گیا!'
            )
          );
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
        } else {
          toast.warning(
            tr(
              lang,
              `Booking ${localBooking.id} saved on this phone, but cloud dispatch failed. Sign in with Google or verified Email and retry.`,
              `بُکنگ ${localBooking.id} اس فون پر محفوظ ہو گئی، مگر کلاؤڈ پر نہیں جا سکی۔ Google یا تصدیق شدہ ای میل سے لاگ اِن کریں۔`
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
      const errMsg = err.message || tr(lang, 'Unable to confirm booking. Please try again.', 'بُکنگ مکمل نہیں ہو سکی۔ براہ کرم دوبارہ کوشش کریں۔');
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
    const finalizeCancellation = async (penaltyPkr = 0) => {
      await cancelAvailableRideInFirestore(bookingToCancel.id).catch(() => false);
      updateLocalBookingEntry(bookingToCancel.id, {
        status: 'cancelled',
        cancelled_by_role: 'passenger',
        cancellation_reason: reasonText || reasonCode || '',
        cancellation_penalty_pkr: penaltyPkr,
      });
      if (penaltyPkr > 0) {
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
      setCancelModalBooking(null);
      setTrackedBookingId(null);
      setConfirmedBooking(null);
      setViewActiveTripTab(false);
      resetWizardInputs(bookingMode);
      setCurrentStep(0);
      await onRefreshBookings();
    };
    try {
      const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
        `/api/passenger/bookings/${bookingToCancel.id}/cancel`,
        {
          method: 'POST',
          role: 'passenger',
          body: { reasonCode, reasonText },
        }
      );
      await finalizeCancellation(Number(res?.penaltyPkr || 0));
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        await finalizeCancellation(0);
        return;
      }
      toast.error(err?.message || tr(lang, 'Unable to cancel booking.', 'بُکنگ منسوخ نہیں ہو سکی۔'));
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
      if (firebaseUser?.emailVerified) {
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
      if (isNotFoundOrOfflineError(err)) {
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

  const activeInstantRide = useMemo(() => {
    if (liveConfirmedForStep7?.id && currentLiveStage === 'active' && (liveConfirmedForStep7.booking_mode || bookingMode) === 'go_now') {
      return liveConfirmedForStep7;
    }
    return dashboardBookings.find((b) => b.booking_mode === 'go_now' && isActiveBookingStatus(b.status)) || null;
  }, [liveConfirmedForStep7, currentLiveStage, bookingMode, dashboardBookings]);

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
    (currentStep === 7 &&
      currentLiveStage === 'pending' &&
      (liveConfirmedForStep7?.booking_mode || bookingMode) === 'go_now');

  useEffect(() => {
    onFullScreenChange?.(isFullMapStep);
    return () => {
      onFullScreenChange?.(false);
    };
  }, [isFullMapStep, onFullScreenChange]);

  return (
    <div className={isFullMapStep ? `flex-1 flex flex-col w-full ${isDark ? 'bg-[#09090C]' : 'bg-[#FBF9F5]'}` : 'flex-1 flex flex-col w-full'}>
      {/* COMPACT NUMBERED STEP BAR (Shown cleanly on Steps 3-6 after map picking) */}
      {!viewActiveTripTab && currentStep >= 3 && currentStep <= 6 && (
        <div
          style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
          className={`pr-no-recolor px-3.5 sm:px-6 h-11 flex items-center justify-between gap-2 shrink-0 border-b ${
            isDark ? 'border-[#D4A017]/25' : 'border-zinc-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (bookingMode === 'go_now') {
                  if (currentStep === 6) setCurrentStep(5);
                  else if (currentStep === 5) setCurrentStep(2);
                  else if (currentStep === 2) setCurrentStep(1);
                  else setCurrentStep(0);
                } else {
                  setCurrentStep((s) => (s - 1) as BookingStep);
                }
              }}
              aria-label={tr(lang, 'Go to previous step', 'پچھلے مرحلے پر جائیں')}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-zinc-800 text-zinc-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="w-6 h-6 rounded-full bg-[#F4C430] text-[#0D0D10] font-mono font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
              {currentStep}
            </span>
            <h1 className="font-display text-sm sm:text-base font-bold text-white truncate">
              {activeStepMeta.title}
            </h1>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {numberedSteps.map((item) => {
              const isCurrent = currentStep === item.step;
              const isDone = currentStep > item.step;
              const canJump = isDone;
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={!canJump}
                  onClick={() => canJump && setCurrentStep(item.step)}
                  title={`${tr(lang, 'Step', 'مرحلہ')} ${item.step}: ${item.short}`}
                  aria-label={`${tr(lang, 'Step', 'مرحلہ')} ${item.step}: ${item.short}`}
                  className={`w-6 h-6 rounded-full text-[11px] font-mono font-bold flex items-center justify-center transition-colors tabular-nums ${
                    isCurrent
                      ? 'bg-[#F4C430] text-[#0D0D10]'
                      : isDone
                      ? 'bg-zinc-700 text-[#F4C430] hover:bg-zinc-600 cursor-pointer'
                      : 'bg-zinc-900 text-zinc-500 border border-zinc-800 cursor-default'
                  }`}
                >
                  {isDone ? <Check className="w-3 h-3" /> : item.step}
                </button>
              );
            })}

            {activeBooking && (
              <button
                type="button"
                onClick={() => {
                  setTrackedBookingId(activeBooking.id);
                  setViewActiveTripTab(true);
                }}
                className={`ml-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border ${
                  isPendingBookingStatus(activeBooking.status)
                    ? 'bg-amber-950/80 border-amber-400/60 text-amber-300 hover:bg-amber-900'
                    : 'bg-emerald-950/80 border-emerald-400/60 text-emerald-300 hover:bg-emerald-900'
                }`}
              >
                {isPendingBookingStatus(activeBooking.status)
                  ? tr(lang, 'Pending Ride', 'پینڈنگ رائیڈ')
                  : tr(lang, 'Active Ride', 'ایکٹیو رائیڈ')}
              </button>
            )}
          </div>
        </div>
      )}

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
              className={`relative w-full h-[100dvh] md:h-screen flex flex-col overflow-hidden ${isDark ? 'bg-[#09090C] text-white' : 'bg-[#FBF9F5] text-[#0D0D10]'}`}
            >
              {/* Crisp Black Road Navigation Bar */}
              {!isFinished && (
                <div className="px-4 py-2.5 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Navigation className="w-4 h-4 text-[#F4C430] shrink-0" />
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
                          <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase">
                            {tr(lang, 'Traffic', 'رش')}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-[#F4C430]">
                        {livePartnerLoc
                          ? `${distKm.toFixed(1)} km · ~${etaMins} min`
                          : tr(lang, 'Syncing GPS...', 'جی پی ایس...')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Full-Bleed Map Taking Priority */}
              <div className="relative flex-1 min-h-[45vh]">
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
                  fitFocusMode={!isFinished && tb.status !== 'started' && livePartnerLoc ? 'passenger_driver' : 'route'}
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
                    className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border shadow-md text-xs font-bold backdrop-blur-md transition-colors ${
                      isDark ? 'bg-[#0D0D10]/90 border-zinc-700 text-white hover:border-[#C89211]' : 'bg-white/95 border-zinc-200 text-[#0D0D10]'
                    }`}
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
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold shadow-md disabled:opacity-60"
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
                      className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] text-xs font-extrabold shadow-md"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      {tr(lang, 'Share Status', 'شیئر کریں')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Sleek Bottom Tracking Sheet (With Animated Live ETA or Completion Summary) */}
              <div className={`px-4 py-3.5 sm:px-6 border-t space-y-3 shrink-0 shadow-2xl ${
                isDark ? 'bg-[#121217] border-[#C89211]/40 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <AnimatedStatusBadge status={tb.status} lang={lang} />
                    <span className="font-mono text-xs font-bold text-[#C89211] truncate">{tb.id}</span>
                  </div>
                  <span className={`font-display text-base font-extrabold tabular-nums shrink-0 ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
                    Rs. {(tb.agreed_fare_pkr || tb.proposed_fare_pkr).toLocaleString()}
                  </span>
                </div>

                {isCompleted ? (
                  <motion.div
                    key={`completed-${tb.id}`}
                    initial={{ opacity: 0.75, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                    className={`px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                      isDark ? 'bg-[#18160F] border-[#D4A017]/70 text-white' : 'bg-[#FFFBEB] border-[#D4A017]/60 text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] text-[#0D0D10] flex items-center justify-center font-bold shadow-xs shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono font-bold text-[#B8860B] dark:text-[#F4C430] uppercase tracking-wider block">
                          {tr(lang, 'TRIP SAFELY COMPLETED', 'سفر بخیر مکمل ہو گیا')}
                        </span>
                        <span className="text-sm font-extrabold truncate block">
                          {tr(lang, 'Thank you for riding with Pro Rider AI', 'پرو رائیڈر کے ساتھ سفر کرنے کا شکریہ')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={exitTrackingToHome}
                      className="px-3 py-1.5 rounded-lg bg-[#D4A017] text-[#0D0D10] text-xs font-extrabold shrink-0 hover:brightness-110"
                    >
                      {tr(lang, 'Back Home', 'ہوم')}
                    </button>
                  </motion.div>
                ) : isCancelled ? (
                  <div className={`px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                    isDark ? 'bg-red-950/30 border-red-500/40 text-red-200' : 'bg-red-50 border-red-200 text-red-800'
                  }`}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
                      <span className="text-xs font-bold truncate">
                        {tr(lang, 'This ride was cancelled.', 'یہ رائیڈ منسوخ کر دی گئی ہے۔')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={exitTrackingToHome}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold shrink-0"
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
                    className={`px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                      isDark ? 'bg-[#18160F] border-[#C89211]/60 text-white' : 'bg-[#FFFBEB] border-[#C89211]/50 text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <motion.div
                        animate={{ scale: [1, 1.12, 1] }}
                        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-8 h-8 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] text-[#0D0D10] flex items-center justify-center font-bold shadow-xs shrink-0"
                      >
                        <Clock className="w-4 h-4" />
                      </motion.div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono font-bold text-[#B8860B] dark:text-[#F4C430] uppercase tracking-wider block">
                          {tb.status === 'started'
                            ? tr(lang, 'ESTIMATED TIME TO DROP-OFF', 'ڈراپ آف تک متوقع وقت')
                            : tr(lang, 'DRIVER ARRIVING IN (ETA)', 'ڈرائیور کی آمد کا وقت (ETA)')}
                        </span>
                        <span className="text-sm font-extrabold tabular-nums">
                          {livePartnerLoc
                            ? `~${etaMins} ${tr(lang, 'min', 'منٹ')} · ${distKm.toFixed(1)} km`
                            : tr(lang, 'Captain GPS connecting...', 'کیپٹن لوکیشن کنیکٹ ہو رہی ہے...')}
                        </span>
                      </div>
                    </div>
                    <span className={`px-2 py-1 rounded-md text-[10px] font-bold border shrink-0 flex items-center gap-1 ${
                      livePartnerLoc
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-500'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${livePartnerLoc ? 'bg-emerald-500 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                      {livePartnerLoc ? tr(lang, 'Live GPS', 'لائیو') : tr(lang, 'Syncing', 'سنک')}
                    </span>
                  </motion.div>
                )}

                {/* Driver Identity Card (Selfie, Name, Vehicle Model, Number Plate, Fare, Masked In-App Call & Chat/Voice) */}
                {(tb.partner_name || tb.partner_id || isActiveBookingStatus(tb.status)) && (
                  <div className={`px-3 py-2.5 rounded-xl border space-y-2 text-xs ${
                    isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-[#F8FAFC] border-zinc-200'
                  }`}>
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-zinc-800 border-2 border-[#D4A017] overflow-hidden flex items-center justify-center shrink-0">
                          {tb.partner_selfie_url ? (
                            <img
                              src={tb.partner_selfie_url}
                              alt={tb.partner_name || 'Captain'}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserIcon className="w-6 h-6 text-[#F4C430]" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <span className="font-bold truncate block text-sm">
                            {tb.partner_name || tr(lang, 'Verified Pro Captain', 'تصدیق شدہ پرو کیپٹن')}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-zinc-400 truncate">
                              {tb.partner_vehicle_name || tb.vehicle_category_name || tr(lang, 'Verified Vehicle', 'تصدیق شدہ گاڑی')}
                            </span>
                            {tb.partner_vehicle_number && (
                              <span className="px-1.5 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/60 font-mono text-[10px] font-black tracking-wider">
                                {tb.partner_vehicle_number}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono font-bold text-emerald-500 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            {formatMaskedPhone(tb.partner_masked_number || tb.partner_phone, tb.id)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: tb, tab: 'call' })}
                          className="px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center gap-1"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Call', 'کال')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: tb, tab: 'chat' })}
                          className="px-2.5 py-2 rounded-lg bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-extrabold text-xs inline-flex items-center gap-1"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Chat', 'چیٹ')}</span>
                        </button>
                      </div>
                    </div>

                    {!isCompleted && !isCancelled && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-700/20">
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
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#D4A017] hover:underline disabled:opacity-50"
                        >
                          {predictiveLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Route className="w-3 h-3" />
                          )}
                          <span>{tr(lang, 'Gemini AI Smart Route', 'جیمنائی اسمارٹ روٹ')}</span>
                        </button>
                        {predictiveRoute && (
                          <span className="text-[10px] font-mono text-emerald-500 font-bold truncate">
                            {predictiveRoute.recommendedCorridor} (-{predictiveRoute.estimatedTimeSavedMin}m)
                          </span>
                        )}
                      </div>
                    )}
                    {safetyFeedback && (
                      <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                        {safetyFeedback.message}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className={`p-2.5 rounded-lg border ${isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF7F0] border-[#E5DECD]'}`}>
                    <span className="text-emerald-600 font-bold text-[10px] uppercase block">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                    <span className="font-semibold truncate block">{tb.pickup_address}</span>
                  </div>
                  <div className={`p-2.5 rounded-lg border ${isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF7F0] border-[#E5DECD]'}`}>
                    <span className="text-red-500 font-bold text-[10px] uppercase block">{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
                    <span className="font-semibold truncate block">{tb.dropoff_address}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInvoiceModalBooking(tb)}
                    className={`py-3 px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isDark ? 'border-zinc-700 bg-[#181820] text-white hover:border-[#C89211]' : 'border-zinc-300 bg-white text-[#0D0D10] hover:bg-zinc-50'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5 text-[#C89211]" />
                    {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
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
                    className="pr-no-recolor py-3 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-98 transition-transform"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {tr(lang, 'Share Ride on WhatsApp', 'رائیڈ واٹس ایپ پر شیئر')}
                  </button>
                </div>

                {['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived'].includes(tb.status) && (
                  <button
                    type="button"
                    disabled={cancellingTrackingId === tb.id}
                    onClick={() => setCancelModalBooking(tb)}
                    className={`w-full py-2.5 px-3 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                      isDark
                        ? 'border-red-500/40 bg-red-950/30 text-red-300 hover:bg-red-900/40'
                        : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}</span>
                  </button>
                )}
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* STEP 0: SERVICE SELECTOR HOME SCREEN (Matches MODEL 1 & MODEL 2 Luxury Layout) */}
      {!viewActiveTripTab && currentStep === 0 && (
        <div className={`flex-1 flex flex-col w-full px-4 sm:px-6 py-4 sm:py-6 max-w-md sm:max-w-xl mx-auto space-y-5 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
          {qrLoading && (
            <div className="rounded-2xl border border-[#D4A017]/50 bg-[#0D0D10] text-white p-4 flex items-center gap-3 shadow-md">
              <Loader2 className="w-5 h-5 text-[#F4C430] animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#F4C430]">
                  {tr(lang, 'Loading Captain QR Bio-Data...', 'کیپٹن کی QR تصدیق لوڈ ہو رہی ہے...')}
                </div>
                <div className="text-[11px] text-zinc-400">
                  {tr(lang, 'Fetching CNIC, vehicle plate, and rating profile...', 'شناختی کارڈ، گاڑی نمبر اور ریٹنگ حاصل کی جا رہی ہے...')}
                </div>
              </div>
            </div>
          )}
          {/* Luxury Greeting Header */}
          <div className="space-y-0.5 pt-1">
            <p className={`text-xs font-medium tracking-wide ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {(() => {
                const hour = new Date().getHours();
                if (hour < 12) return tr(lang, 'Good morning,', 'صبح بخیر،');
                if (hour < 17) return tr(lang, 'Good afternoon,', 'سہ پہر بخیر،');
                return tr(lang, 'Good evening,', 'شب بخیر،');
              })()}
            </p>
            <h1 className={`font-serif text-3xl sm:text-4xl font-black tracking-wider leading-tight ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
              PRO RIDER
            </h1>
          </div>

          {/* Luxury Search Bar */}
          <div
            onClick={() => {
              setBookingMode('go_now');
              setServiceType('pick_and_drop');
              resetWizardInputs('go_now');
              setCurrentStep(1);
            }}
            className={`flex items-center justify-between px-4 py-3 rounded-2xl border cursor-pointer transition-all active:scale-[0.99] shadow-sm ${
              isDark
                ? 'bg-[#121217] border-[#D4A017]/40 text-zinc-300 hover:border-[#D4A017]'
                : 'bg-white border-[#D4A017]/50 text-zinc-700 hover:border-[#D4A017] shadow-[0_2px_12px_rgba(212,160,23,0.08)]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Search className="w-4 h-4 text-[#D4A017] shrink-0" />
              <span className={`text-xs sm:text-sm font-medium truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Where are you going?', 'کہاں جانا ہے؟')}
              </span>
            </div>
            <div className={`p-1.5 rounded-xl border shrink-0 ${isDark ? 'bg-[#1E1E26] border-[#D4A017]/30 text-[#D4A017]' : 'bg-[#FAF7F0] border-[#D4A017]/40 text-[#B8860B]'}`}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* Quick Book Section Header */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pt-1">
              <h2 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Quick Book', 'فوری بُکنگ')}
              </h2>
              <button
                type="button"
                onClick={() =>
                  onGoToBookings(isActiveBookingStatus(dashboardBookings[0]?.status) ? 'active' : 'pending')
                }
                className="text-xs font-semibold text-[#D4A017] hover:underline"
              >
                {tr(lang, 'View all', 'تمام دیکھیں')}
              </button>
            </div>

            {/* 4 Solid Luxury Stacked Cards (Matching Screenshots) */}
            <div className="space-y-2.5">
              {/* 1. INSTANT BOOKING */}
              <button
                type="button"
                onClick={() => {
                  setBookingMode('go_now');
                  setServiceType('pick_and_drop');
                  resetWizardInputs('go_now');
                  setCurrentStep(1);
                }}
                className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] flex items-center justify-between gap-3 shadow-md ${
                  isDark
                    ? 'bg-gradient-to-r from-[#17161A] via-[#121217] to-[#2B220B] border-[#D4A017] text-white hover:border-[#F4C430]'
                    : 'bg-gradient-to-r from-[#1B1917] to-[#2A2312] border-[#D4A017] text-white hover:shadow-lg'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center font-bold shadow-xs shrink-0">
                    <Zap className="w-5 h-5 fill-[#0D0D10]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-extrabold tracking-wide text-[#F4C430]">
                      {tr(lang, 'INSTANT BOOKING', 'انسٹنٹ بکنگ')}
                    </div>
                    <p className="text-[11px] text-zinc-300 truncate">
                      {tr(lang, 'Private ride in minutes', 'منٹوں میں ذاتی سواری')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-full bg-[#D4A017]/25 border border-[#D4A017]/60 text-[#F4C430] text-[10px] font-extrabold uppercase tracking-wider">
                    {tr(lang, 'FAST', 'فوری')}
                  </span>
                  <span className="w-7 h-7 rounded-full bg-[#2A2416] border border-[#D4A017]/50 text-[#F4C430] flex items-center justify-center">
                    <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </span>
                </div>
              </button>

              {/* 2. PICK & DROP */}
              <button
                type="button"
                onClick={() => {
                  setBookingMode('schedule');
                  setServiceType('pick_and_drop');
                  resetWizardInputs('schedule', 22);
                  setCurrentStep(1);
                }}
                className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-[#121217] border-zinc-800 text-white hover:border-[#D4A017]/70'
                    : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold shrink-0 ${isDark ? 'bg-[#1C1C24] border-zinc-700 text-[#D4A017]' : 'bg-[#FAF7F0] border-[#D4A017]/40 text-[#B8860B]'}`}>
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`font-display text-sm font-extrabold tracking-wide ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'PICK & DROP', 'پک اینڈ ڈراپ')}
                    </div>
                    <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Scheduled door-to-door commute', 'دفتر، اسکول و کالج کا ماہانہ سفر')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-zinc-400 shrink-0">
                  <span>{tr(lang, 'MONTHLY >', 'ماہانہ >')}</span>
                </div>
              </button>

              {/* 3. RIDE SHARING */}
              <button
                type="button"
                onClick={() => {
                  setBookingMode('schedule');
                  setServiceType('ride_sharing');
                  resetWizardInputs('schedule', 22);
                  setCurrentStep(1);
                }}
                className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-[#121217] border-zinc-800 text-white hover:border-[#D4A017]/70'
                    : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold shrink-0 ${isDark ? 'bg-[#1C1C24] border-zinc-700 text-[#D4A017]' : 'bg-[#FAF7F0] border-[#D4A017]/40 text-[#B8860B]'}`}>
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`font-display text-sm font-extrabold tracking-wide ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'RIDE SHARING', 'رائیڈ شیئرنگ')}
                    </div>
                    <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Share routes & split fares', 'روٹ شیئر کریں اور کرایہ بانٹیں')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-zinc-400 shrink-0">
                  <span>{tr(lang, 'CARPOOL >', 'کار پول >')}</span>
                </div>
              </button>

              {/* 4. FUEL SHARING */}
              <button
                type="button"
                onClick={() => {
                  setBookingMode('schedule');
                  setServiceType('fuel_sharing');
                  resetWizardInputs('schedule', 22);
                  setCurrentStep(1);
                }}
                className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-[#121217] border-zinc-800 text-white hover:border-[#D4A017]/70'
                    : 'bg-white border-[#E5DECD] text-[#0D0D10] hover:border-[#D4A017] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold shrink-0 ${isDark ? 'bg-[#1C1C24] border-zinc-700 text-[#D4A017]' : 'bg-[#FAF7F0] border-[#D4A017]/40 text-[#B8860B]'}`}>
                    <Fuel className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`font-display text-sm font-extrabold tracking-wide ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'FUEL SHARING', 'فیول شیئرنگ')}
                    </div>
                    <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {tr(lang, 'Share fuel costs on your route', 'اپنے روٹ پر فیول شیئر کریں')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-zinc-400 shrink-0">
                  <span>{tr(lang, 'SPLIT >', 'اسپلٹ >')}</span>
                </div>
              </button>
              {/* 5. REGISTERED DRIVER ROUTES & LIVE SEATS */}
              <button
                type="button"
                onClick={() => {
                  setBookingMode('schedule');
                  if (serviceType !== 'ride_sharing' && serviceType !== 'fuel_sharing') {
                    setServiceType('pick_and_drop');
                  }
                  setRouteBrowserOpen(true);
                }}
                className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
                  isDark
                    ? 'bg-[#16151C] border-[#D4A017]/60 text-white hover:border-[#F4C430]'
                    : 'bg-gradient-to-r from-[#FFF8E1] to-white border-[#D4A017]/70 text-[#0D0D10] hover:border-[#D4A017] shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0D0D10] border border-[#D4A017] text-[#F4C430] flex items-center justify-center font-bold shrink-0">
                    <Route className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`font-display text-sm font-extrabold tracking-wide ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'DRIVER ROUTES & SEATS', 'ڈرائیور روٹس اور خالی سیٹیں')}
                    </div>
                    <p className={`text-[11px] truncate ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(lang, 'Check Pickups 1–4, vehicle photo & live 5-seat cabin', 'پک اپ 1 تا 4، گاڑی کی تصویر اور خالی سیٹیں دیکھیں')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-extrabold text-[#B8860B] shrink-0">
                  <span>{tr(lang, 'SEATS >', 'سیٹیں >')}</span>
                </div>
              </button>
            </div>
          </div>

          {/* Saved Places Section */}
          <div className="space-y-2 pt-1">
            <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Saved Places', 'محفوظ جگہیں')}
            </h3>
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  setBookingMode('go_now');
                  setServiceType('pick_and_drop');
                  resetWizardInputs('go_now');
                  setCurrentStep(1);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
                  isDark
                    ? 'border-zinc-800 bg-[#121217] text-zinc-200 hover:border-[#D4A017]/60'
                    : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
                }`}
              >
                <HomeIcon className="w-3.5 h-3.5 text-[#D4A017]" />
                <span>{tr(lang, 'Home', 'گھر')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBookingMode('schedule');
                  setServiceType('pick_and_drop');
                  resetWizardInputs('schedule', 22);
                  setCurrentStep(1);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
                  isDark
                    ? 'border-zinc-800 bg-[#121217] text-zinc-200 hover:border-[#D4A017]/60'
                    : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 text-[#D4A017]" />
                <span>{tr(lang, 'Work', 'دفتر')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: CLEAN FULL-OPEN MAP PICKUP (100dvh full-screen map) */}
      {!viewActiveTripTab && currentStep === 1 && (
        <div className={`flex-1 flex flex-col h-[100dvh] md:h-screen overflow-hidden ${isDark ? 'bg-[#09090C]' : 'bg-[#FBF9F5]'}`}>
          {/* Clean Top Row: Back to Services + Small Step Circle 1 + Search Bar */}
          <div className={`px-3 py-2 border-b flex items-center gap-2 z-30 shrink-0 ${
            isDark ? 'bg-[#0D0D10] border-[#D4A017]/25' : 'bg-white border-[#E5DECD]'
          }`}>
            <button
              type="button"
              onClick={() => setCurrentStep(0)}
              aria-label={tr(lang, 'Back to Services', 'سروسز پر واپس')}
              className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                isDark ? 'border-zinc-700 text-zinc-200 hover:border-[#D4A017]' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="w-7 h-7 rounded-full bg-[#F4C430] text-[#0D0D10] font-mono font-bold text-xs flex items-center justify-center shrink-0 tabular-nums shadow-xs">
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
              />
            </div>
            {activeBooking && (
              <button
                type="button"
                onClick={() => {
                  setTrackedBookingId(activeBooking.id);
                  setViewActiveTripTab(true);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 ${
                  isPendingBookingStatus(activeBooking.status)
                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                    : 'bg-[#0D0D10] text-[#F4C430]'
                }`}
              >
                {isPendingBookingStatus(activeBooking.status)
                  ? tr(lang, 'Pending', 'پینڈنگ')
                  : tr(lang, 'Active', 'ایکٹیو')}
              </button>
            )}
          </div>

          {selectedRouteSeatContext && (
            <div className="px-3 py-2 bg-[#FFF8E1] border-b border-[#D4A017]/50 text-[#0D0D10] flex items-center justify-between gap-2 text-xs z-20 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="pr-no-recolor px-2 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] font-mono text-[10px] font-black shrink-0">
                  Seat #{selectedRouteSeatContext.seatNumbers.join(', #')} · {selectedRouteSeatContext.gender === 'ladies' ? tr(lang, 'Ladies', 'خواتین') : tr(lang, 'Gents', 'مرد')}
                </span>
                <span className="font-bold truncate">
                  {selectedRouteSeatContext.partnerName} · {selectedRouteSeatContext.routeTitle}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRouteSeatContext(null)}
                className="p-1 rounded-md text-zinc-600 hover:text-[#0D0D10] hover:bg-amber-200/50 shrink-0"
                aria-label="Clear selected driver route"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Full-Height Open Map Canvas (absolute inset-0 prevents 0px collapse!) */}
          <div className="relative flex-1 min-h-[380px]">
            <div className="absolute inset-0">
              <StreetMap
                center={pickup ? [pickup.lat, pickup.lng] : [33.664963, 73.087013]}
                zoom={15}
                pickup={pickup}
                dropoff={null}
                route={null}
                showDemandLayer={false}
                centerPinMode
                hideMarkers
                fullBleed
                controlsLayout="compact-picker"
                heightClass="h-full"
                onCenterChange={(lat, lng) => handleLiveMapCenterChange('pickup', lat, lng)}
                onMoveStateChange={(moving) => setIsMapPinMoving(moving)}
                onLocateUser={(lat, lng) => handleLiveMapCenterChange('pickup', lat, lng)}
              />
            </div>
            {/* Centered Gold Pin (Lifts while panning, drops at exact crosshair) */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
              <div className="relative flex flex-col items-center -translate-y-4">
                <div
                  className={`flex flex-col items-center transition-transform duration-150 ${
                    isMapPinMoving ? '-translate-y-2.5 scale-110' : 'translate-y-0 scale-100'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-[#F4C430] border-[3px] border-[#0D0D10] flex items-center justify-center shadow-lg">
                    <div className="w-3 h-3 rounded-full bg-[#0D0D10]" />
                  </div>
                  <div className="w-0.5 h-3.5 bg-[#0D0D10] rounded-full -mt-0.5" />
                </div>
                <div
                  className={`rounded-full bg-[#0D0D10]/70 transition-all duration-150 ${
                    isMapPinMoving ? 'w-2.5 h-1 opacity-50 mt-1' : 'w-2 h-2 opacity-90 -mt-0.5 border border-white'
                  }`}
                />
              </div>
            </div>
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-[#0D0D10]/85 text-white text-[11px] font-semibold shadow backdrop-blur whitespace-nowrap">
              {tr(lang, 'Drag map or tap anywhere to move pin', 'پن لگانے کے لیے نقشہ گھمائیں یا مطلوبہ جگہ پر ٹیپ کریں')}
            </div>
          </div>

          {/* Clean Bottom Sheet matching reference Cancel / Select */}
          <div className={`px-4 py-3.5 sm:px-6 border-t space-y-3 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] ${
            isDark ? 'bg-[#121217] border-[#D4A017]/30 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
          }`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4A017]">
                    {tr(lang, 'PICKUP LOCATION', 'پِک اپ کا مقام')}
                  </p>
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
                    className={`text-[11px] font-semibold whitespace-nowrap ${
                      isDark ? 'text-[#F4C430] hover:text-white' : 'text-[#B8860B] hover:text-[#0D0D10]'
                    }`}
                  >
                    {trService(lang, serviceType)} ▾
                  </button>
                </div>
                <p className={`font-bold text-sm sm:text-base leading-snug flex items-center gap-2 truncate mt-0.5 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {resolvingAddress === 'pickup' && (
                    <Loader2 className="w-3.5 h-3.5 text-[#D4A017] animate-spin shrink-0" />
                  )}
                  <span className="truncate">
                    {resolvingAddress === 'pickup' && (!pickup?.label || isRawCoordsLabel(pickup.label))
                      ? tr(lang, 'Updating address...', 'پتہ تلاش کیا جا رہا ہے...')
                      : pickup?.label && !isRawCoordsLabel(pickup.label)
                      ? pickup.label
                      : tr(lang, 'Selected Pickup Pin', 'منتخب شدہ پِک اپ مقام')}
                  </span>
                </p>
                <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                  {pickup ? `${pickup.lat.toFixed(6)}, ${pickup.lng.toFixed(6)}` : '33.664963, 73.087013'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-0.5">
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
                className={`py-4 px-4 rounded-lg border-2 font-bold text-sm transition-all active:scale-[0.98] ${
                  isDark ? 'border-zinc-700 bg-[#181820] text-zinc-100 hover:border-[#C89211]' : 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Reset GPS', 'جی پی ایس ری سیٹ')}
              </button>
              <button
                type="button"
                disabled={!pickup}
                onClick={() => setCurrentStep(2)}
                className="py-4 px-4 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-sm shadow-[0_6px_18px_rgba(184,134,11,0.38)] hover:brightness-105 active:scale-[0.98] disabled:opacity-55 transition-all"
              >
                {tr(lang, 'Confirm Pickup', 'پِک اپ کنفرم کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: FULL-OPEN MAP DROP-OFF (100dvh full-screen map) */}
      {!viewActiveTripTab && currentStep === 2 && (
        <div className={`flex-1 flex flex-col h-[100dvh] md:h-screen overflow-hidden ${isDark ? 'bg-[#09090C]' : 'bg-[#FBF9F5]'}`}>
          <div className={`px-3 py-2 border-b z-30 space-y-1.5 shrink-0 ${
            isDark ? 'bg-[#0D0D10] border-[#D4A017]/25' : 'bg-white border-[#E5DECD]'
          }`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                aria-label={tr(lang, 'Back to Pickup', 'پِک اپ پر واپس')}
                className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                  isDark ? 'border-zinc-700 text-zinc-200 hover:border-[#D4A017]' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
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
                className={`truncate max-w-[65%] text-left transition-colors ${isDark ? 'hover:text-white' : 'hover:text-[#0D0D10]'}`}
              >
                <span className={`font-semibold ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>A:</span>{' '}
                {pickup?.label && !isRawCoordsLabel(pickup.label)
                  ? pickup.label
                  : tr(lang, 'Pickup Pin Set', 'پِک اپ پن سیٹ ہے')}
              </button>
              <span className={`font-mono font-bold tabular-nums shrink-0 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {!dropoff
                  ? tr(lang, 'Set drop-off pin', 'منزل کی پن لگائیں')
                  : routeLoading
                  ? tr(lang, 'Calculating...', 'حساب ہو رہا ہے...')
                  : route
                  ? `${route.distanceKm} km · ~${route.durationMin} ${tr(lang, 'min', 'منٹ')}`
                  : tr(lang, 'Calculating...', 'حساب ہو رہا ہے...')}
              </span>
            </div>

            {selectedRouteSeatContext && (
              <div className="rounded-xl border border-[#D4A017] bg-[#FFF8E1] text-[#0D0D10] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="pr-no-recolor px-2 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] font-mono text-[10px] font-black shrink-0">
                    Seat #{selectedRouteSeatContext.seatNumbers.join(', #')}
                  </span>
                  <span className="font-bold truncate">
                    {selectedRouteSeatContext.partnerName} ({selectedRouteSeatContext.vehicleName})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRouteSeatContext(null)}
                  className="text-[10.5px] font-extrabold text-zinc-600 hover:text-[#0D0D10] shrink-0"
                >
                  × {tr(lang, 'Clear', 'ہٹائیں')}
                </button>
              </div>
            )}

            {qrDriverBio && (
              <div className={`rounded-xl border p-2.5 space-y-2 ${
                isDark ? 'bg-[#16151C] border-[#D4A017]/50 text-white' : 'bg-[#FFFDF5] border-[#D4A017] text-[#0D0D10]'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {qrDriverBio.avatar_url ? (
                      <img
                        src={qrDriverBio.avatar_url}
                        alt={qrDriverBio.full_name}
                        className="w-10 h-10 rounded-xl object-cover border border-[#D4A017] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#0D0D10] text-[#F4C430] font-display font-extrabold text-xs flex items-center justify-center shrink-0">
                        {(qrDriverBio.full_name || 'DR').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#D4A017] text-[#0D0D10] text-[9px] font-black uppercase tracking-wider shrink-0">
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
                      <div className={`text-[11px] font-mono truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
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
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold shrink-0 ${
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

          <div className="relative flex-1 min-h-[380px]">
            <div className="absolute inset-0">
              <StreetMap
                center={dropoff ? [dropoff.lat, dropoff.lng] : pickup ? [pickup.lat, pickup.lng] : [33.7025, 72.9785]}
                zoom={14}
                pickup={pickup}
                dropoff={dropoff}
                route={route}
                showDemandLayer={false}
                centerPinMode
                hideMarkers={false}
                fullBleed
                controlsLayout="compact-picker"
                heightClass="h-full"
                onCenterChange={(lat, lng) => handleLiveMapCenterChange('dropoff', lat, lng)}
                onMoveStateChange={(moving) => setIsMapPinMoving(moving)}
                onLocateUser={(lat, lng) => handleLiveMapCenterChange('dropoff', lat, lng)}
              />
            </div>
            {/* Centered Red Drop-off Pin (Lifts while panning, drops at exact crosshair) */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
              <div className="relative flex flex-col items-center -translate-y-4">
                <div
                  className={`flex flex-col items-center transition-transform duration-150 ${
                    isMapPinMoving ? '-translate-y-2.5 scale-110' : 'translate-y-0 scale-100'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-red-600 border-[3px] border-white flex items-center justify-center shadow-lg text-white">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div className="w-0.5 h-3.5 bg-red-700 rounded-full -mt-0.5" />
                </div>
                <div
                  className={`rounded-full bg-red-700/75 transition-all duration-150 ${
                    isMapPinMoving ? 'w-2.5 h-1 opacity-50 mt-1' : 'w-2 h-2 opacity-90 -mt-0.5 border border-white'
                  }`}
                />
              </div>
            </div>
            {!dropoff && (
              <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-red-600 text-white text-[11px] font-bold shadow whitespace-nowrap">
                {tr(lang, 'Drag map or tap destination on map', 'منزل کا پن لگانے کے لیے نقشہ گھمائیں یا جگہ پر ٹیپ کریں')}
              </div>
            )}
          </div>

          <div className={`px-4 py-3.5 sm:px-6 border-t space-y-3 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] ${
            isDark ? 'bg-[#121217] border-[#D4A017]/30 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
          }`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                  {tr(lang, 'DROP-OFF LOCATION', 'ڈراپ آف کا مقام')}
                </p>
                <p className={`font-bold text-sm sm:text-base leading-snug flex items-center gap-2 truncate mt-0.5 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {resolvingAddress === 'dropoff' && (
                    <Loader2 className="w-3.5 h-3.5 text-red-600 animate-spin shrink-0" />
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
                <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                  {dropoff
                    ? `${dropoff.lat.toFixed(6)}, ${dropoff.lng.toFixed(6)}`
                    : tr(lang, 'Pin not set yet', 'ابھی پن سیٹ نہیں ہوئی')}
                </p>
              </div>

              <div className="text-right shrink-0 bg-[#0D0D10] border border-[#D4A017]/40 text-white px-3 py-1.5 rounded-xl">
                <span className="block text-[10px] text-zinc-400">{tr(lang, 'Distance', 'فاصلہ')}</span>
                <span className="font-mono font-bold text-xs text-[#F4C430] tabular-nums">
                  {!dropoff
                    ? '-- km'
                    : routeLoading || !route
                    ? '...'
                    : `${route.distanceKm} km`}
                </span>
              </div>
            </div>

            {bookingMode !== 'go_now' && dropoff && (
              <button
                type="button"
                onClick={() => setRouteBrowserOpen(true)}
                className="w-full py-2.5 px-3.5 rounded-xl border border-[#D4A017] bg-[#FFF8E1] text-[#0D0D10] text-xs font-extrabold flex items-center justify-between gap-2 hover:bg-[#FFF0BD] transition-colors"
              >
                <span className="flex items-center gap-2 truncate">
                  <Route className="w-4 h-4 text-[#B8860B] shrink-0" />
                  <span className="truncate">
                    {tr(
                      lang,
                      'Check Drivers Already Going on This Route (Live Seats & Timings)',
                      'اس روٹ پر جانے والے ڈرائیورز اور خالی سیٹیں دیکھیں'
                    )}
                  </span>
                </span>
                <span className="text-[11px] font-black text-[#B8860B] shrink-0">
                  {tr(lang, 'View →', 'دیکھیں ←')}
                </span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className={`py-4 px-4 rounded-lg border-2 font-bold text-sm transition-all active:scale-[0.98] ${
                  isDark ? 'border-zinc-700 bg-[#181820] text-zinc-100 hover:border-[#C89211]' : 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Back', 'واپس')}
              </button>
              <button
                type="button"
                disabled={!dropoff}
                onClick={() => {
                  if (bookingMode === 'go_now') {
                    setCurrentStep(5);
                  } else {
                    setCurrentStep(3);
                  }
                }}
                className="py-4 px-4 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-sm shadow-[0_6px_18px_rgba(184,134,11,0.38)] hover:brightness-105 active:scale-[0.98] disabled:opacity-55 transition-all"
              >
                {tr(lang, 'Confirm Drop-off', 'ڈراپ آف کنفرم کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: PICKUP & DROP-OFF TIME */}
      {!viewActiveTripTab && currentStep === 3 && (
        <div className="max-w-3xl w-full mx-auto p-3 sm:p-8 space-y-4 pb-24 md:pb-8">
          {/* 1. Timing Clocks First — Clean, Prominent & Distraction-Free */}
          <div className={`pr-raised-card rounded-3xl border p-4 sm:p-7 space-y-4 sm:space-y-5 ${
            isDark ? 'bg-[#121217] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
          }`}>
            <div>
              <div className="flex items-center gap-2">
                <span
                  style={
                    isDark
                      ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                      : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                  }
                  className="pr-no-recolor w-6 h-6 rounded-full font-mono font-bold text-xs flex items-center justify-center shrink-0"
                >
                  3
                </span>
                <h2 className={`font-display text-xl sm:text-2xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {tr(lang, 'Pickup & drop-off time', 'پِک اپ اور ڈراپ آف کا وقت')}
                </h2>
              </div>
              <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(
                  lang,
                  'Select morning pickup and evening return times for your daily schedule.',
                  'اپنے روزانہ شیڈول کے لیے صبح پِک اپ اور شام واپسی کا وقت منتخب کریں۔'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <button
                type="button"
                onClick={() => setActiveClockTarget('pickup')}
                style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                className={`pr-raised-box pr-no-recolor overflow-hidden rounded-2xl border-2 text-start transition-all ${
                  pickupTime
                    ? isDark
                      ? 'border-emerald-500/70 bg-[#181820] hover:border-emerald-400'
                      : 'border-emerald-500/70 bg-white'
                    : isDark
                    ? 'border-white/30 bg-[#181820] hover:border-white/60'
                    : 'border-zinc-300 bg-white hover:border-[#0D0D10]'
                }`}
              >
                <div
                  style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
                  className="pr-no-recolor px-4 py-2.5 flex items-center justify-between text-xs font-bold"
                >
                  <span className="flex items-center gap-2 text-white">
                    <Clock className="w-4 h-4 shrink-0 text-[#F4C430]" /> {tr(lang, 'Pickup time', 'پِک اپ کا وقت')}
                  </span>
                  <span className={`text-[11px] font-bold ${pickupTime ? 'text-emerald-400' : 'text-zinc-300'}`}>
                    {pickupTime ? tr(lang, 'Selected', 'منتخب شدہ') : tr(lang, 'Required', 'لازمی')}
                  </span>
                </div>
                <div
                  style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                  className={`px-4 py-3 flex items-center justify-between font-display text-base sm:text-lg font-bold tabular-nums ${
                    isDark ? 'bg-[#14141B]' : 'bg-white'
                  }`}
                >
                  <span className={pickupTime ? (isDark ? 'text-white' : 'text-[#0D0D10]') : 'text-zinc-500 text-sm font-sans font-semibold'}>
                    {pickupTime || tr(lang, 'Tap to select pickup time', 'پِک اپ کا وقت منتخب کریں')}
                  </span>
                  <ChevronDown className={`w-4 h-4 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveClockTarget('dropoff')}
                style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                className={`pr-raised-box pr-no-recolor overflow-hidden rounded-2xl border-2 text-start transition-all ${
                  dropoffTime
                    ? isDark
                      ? 'border-emerald-500/70 bg-[#181820] hover:border-emerald-400'
                      : 'border-emerald-500/70 bg-white'
                    : isDark
                    ? 'border-white/30 bg-[#181820] hover:border-white/60'
                    : 'border-zinc-300 bg-white hover:border-[#0D0D10]'
                }`}
              >
                <div
                  style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
                  className="pr-no-recolor px-4 py-2.5 flex items-center justify-between text-xs font-bold"
                >
                  <span className="flex items-center gap-2 text-white">
                    <Clock className="w-4 h-4 shrink-0 text-[#F4C430]" /> {tr(lang, 'Drop-off time', 'ڈراپ آف کا وقت')}
                  </span>
                  <span className={`text-[11px] font-bold ${dropoffTime ? 'text-emerald-400' : 'text-zinc-300'}`}>
                    {dropoffTime ? tr(lang, 'Selected', 'منتخب شدہ') : tr(lang, 'Required', 'لازمی')}
                  </span>
                </div>
                <div
                  style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
                  className={`px-4 py-3 flex items-center justify-between font-display text-base sm:text-lg font-bold tabular-nums ${
                    isDark ? 'bg-[#14141B]' : 'bg-white'
                  }`}
                >
                  <span className={dropoffTime ? (isDark ? 'text-white' : 'text-[#0D0D10]') : 'text-zinc-500 text-sm font-sans font-semibold'}>
                    {dropoffTime || tr(lang, 'Tap to select drop-off time', 'ڈراپ آف کا وقت منتخب کریں')}
                  </span>
                  <ChevronDown className={`w-4 h-4 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
                </div>
              </button>
            </div>

            {(!pickupTime || !dropoffTime) && (
              <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                isDark ? 'bg-[#181820] border-white/15 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-zinc-700'
              }`}>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    lang,
                    'Please select both Pickup time and Drop-off time from the clock before continuing.',
                    'آگے بڑھنے کے لیے براہ کرم گھڑی سے پِک اپ اور ڈراپ آف دونوں اوقات منتخب کریں۔'
                  )}
                </span>
              </div>
            )}

            {activeClockTarget && (
              <AnalogClockPicker
                lang={lang}
                title={
                  activeClockTarget === 'pickup'
                    ? tr(lang, 'Select Pickup Time', 'پِک اپ کا وقت منتخب کریں')
                    : tr(lang, 'Select Drop-off Time', 'ڈراپ آف کا وقت منتخب کریں')
                }
                value={
                  activeClockTarget === 'pickup'
                    ? pickupTime || '9:15 AM'
                    : dropoffTime || '6:00 PM'
                }
                onChange={(newTime) => {
                  if (activeClockTarget === 'pickup') setPickupTime(newTime);
                  else setDropoffTime(newTime);
                }}
                onClose={() => setActiveClockTarget(null)}
              />
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className={`pr-no-recolor py-3.5 px-4 rounded-2xl border-2 font-bold text-sm transition-colors ${
                  isDark ? 'border-white/25 bg-[#181820] text-white hover:bg-white/10' : 'border-zinc-300 bg-white text-[#0D0D10] hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Back', 'واپس')}
              </button>
              <button
                type="button"
                disabled={!pickupTime || !dropoffTime}
                onClick={() => setCurrentStep(4)}
                style={
                  isDark
                    ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                    : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                }
                className="pr-no-recolor py-3.5 px-4 rounded-2xl font-extrabold text-sm shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-opacity"
              >
                {tr(lang, 'Confirm Time & Next', 'وقت کنفرم کریں اور آگے بڑھیں')}
              </button>
            </div>
          </div>

          {/* 2. Bottom Split Boxes: Black Top Header + White Bottom Card */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 items-stretch">
            {/* Left Compact Box: Selected Route Summary */}
            <div
              style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
              className={`pr-raised-card rounded-2xl border overflow-hidden flex flex-col justify-between min-w-0 ${
                isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
              }`}
            >
              <div
                style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
                className="pr-no-recolor px-3 py-2 flex items-center justify-between gap-1.5"
              >
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-200">
                  {tr(lang, 'Your Route', 'آپ کا روٹ')}
                </span>
                <span className="font-mono text-[11px] font-black tabular-nums text-emerald-400">
                  {route?.distanceKm || 18.4} {tr(lang, 'km', 'کلومیٹر')}
                </span>
              </div>
              <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                <div className="space-y-1 text-xs min-w-0">
                  <p className="font-bold leading-snug line-clamp-1">
                    <span className="text-emerald-600 dark:text-emerald-400 font-black">A: </span>
                    {extractShortAreaName(pickup?.label, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                  </p>
                  <p className="font-bold leading-snug line-clamp-1">
                    <span className="text-rose-600 dark:text-rose-400 font-black">B: </span>
                    {extractShortAreaName(dropoff?.label, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                  </p>
                </div>
                <div className={`pt-2 border-t text-[11px] font-mono font-bold flex items-center gap-1.5 ${
                  isDark ? 'border-white/10 text-zinc-400' : 'border-zinc-200 text-zinc-600'
                }`}>
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>~{route?.durationMin || 21} {tr(lang, 'min', 'منٹ')}</span>
                </div>
              </div>
            </div>

            {/* Right Compact Box: Browse Driver Routes */}
            <div
              style={!isDark ? { backgroundColor: '#FFFFFF' } : undefined}
              className={`pr-raised-card rounded-2xl border overflow-hidden flex flex-col justify-between min-w-0 ${
                isDark ? 'bg-[#14141A] border-white/15 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
              }`}
            >
              <div
                style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
                className="pr-no-recolor px-3 py-2 flex items-center gap-1.5"
              >
                <Route className="w-3.5 h-3.5 text-[#F4C430] shrink-0" />
                <span className="text-xs font-black leading-tight text-white truncate">
                  {tr(lang, 'Driver Routes', 'ڈرائیور روٹس')}
                </span>
              </div>
              <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                <p className={`text-[11px] leading-snug ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {tr(lang, 'Live Pink & Blue seats on this route', 'پنک اور بلو خالی سیٹیں دیکھیں')}
                </p>
                <button
                  type="button"
                  onClick={() => setRouteBrowserOpen(true)}
                  style={
                    isDark
                      ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                      : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                  }
                  className="pr-no-recolor w-full py-2 px-2.5 rounded-xl text-[11px] sm:text-xs font-black text-center shadow-xs hover:opacity-90 transition-opacity"
                >
                  {tr(lang, 'Browse Routes', 'روٹس دیکھیں')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: DATE, PACKAGE & TRAVEL DAYS */}
      {!viewActiveTripTab && currentStep === 4 && (
        <div className="max-w-4xl w-full mx-auto p-4 sm:p-8 pb-24 md:pb-8">
          <div className={`rounded-3xl border p-5 sm:p-7 space-y-6 ${
            isDark ? 'bg-[#121217] border-[#D4A017]/35 text-white shadow-xl' : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
          }`}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#F4C430] text-[#0D0D10] font-mono font-bold text-xs flex items-center justify-center">
                4
              </span>
              <h2 className={`font-display text-xl sm:text-2xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {tr(lang, 'Start date, package & days', 'آغاز کی تاریخ، پیکیج اور دن')}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Left: Start date + Package */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className={`block text-xs font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                      {tr(lang, 'Start date', 'سفر شروع کرنے کی تاریخ')}
                    </label>
                    <span className={`text-[11px] font-bold ${startDate ? 'text-emerald-500' : 'text-amber-500'}`}>
                      {startDate ? tr(lang, 'Selected', 'منتخب شدہ') : tr(lang, 'Required', 'لازمی')}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className={`w-full px-4 py-3 rounded-2xl border-2 font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-[#F4C430] ${
                        isDark ? 'bg-[#181820] text-white' : 'bg-white text-[#0D0D10]'
                      } ${
                        startDate ? 'border-emerald-500/60' : 'border-[#F4C430]'
                      }`}
                    />
                    <Calendar className="w-5 h-5 text-zinc-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className={`block text-xs font-bold mb-2 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {tr(lang, 'Monthly package', 'ماہانہ پیکیج')}
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPackageDays(22);
                        setTravelDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
                      }}
                      className={`p-3.5 rounded-2xl border text-center transition-all ${
                        selectedPackageDays === 22
                          ? 'border-[#F4C430] bg-[#F4C430] text-[#0D0D10] font-bold shadow-sm'
                          : isDark
                          ? 'border-zinc-800 bg-[#181820] hover:border-[#D4A017]/60 text-zinc-200'
                          : 'border-[#E5DECD] bg-white hover:bg-[#FAF7F0] text-zinc-700'
                      }`}
                    >
                      <span className="block text-lg font-display font-bold tabular-nums">
                        {tr(lang, '22 days', '22 دن')}
                      </span>
                      <span className="text-xs opacity-80">{tr(lang, 'Mon – Fri', 'پیر تا جمعہ')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPackageDays(26);
                        setTravelDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
                      }}
                      className={`p-3.5 rounded-2xl border text-center transition-all ${
                        selectedPackageDays === 26
                          ? 'border-[#F4C430] bg-[#F4C430] text-[#0D0D10] font-bold shadow-sm'
                          : isDark
                          ? 'border-zinc-800 bg-[#181820] hover:border-[#D4A017]/60 text-zinc-200'
                          : 'border-[#E5DECD] bg-white hover:bg-[#FAF7F0] text-zinc-700'
                      }`}
                    >
                      <span className="block text-lg font-display font-bold tabular-nums">
                        {tr(lang, '26 days', '26 دن')}
                      </span>
                      <span className="text-xs opacity-80">{tr(lang, 'Mon – Sat', 'پیر تا ہفتہ')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right: Travel Days + Return + Passengers */}
              <div className="space-y-4">
                <div>
                  <label className={`block text-xs font-bold mb-2 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {tr(lang, 'Travel days', 'سفر کے دن')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {WEEK_DAYS.map((day) => {
                      const active = travelDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => {
                            if (active) {
                              if (travelDays.length > 1) setTravelDays(travelDays.filter((d) => d !== day));
                            } else {
                              setTravelDays((prev) =>
                                WEEK_DAYS.filter((d) => d === day || prev.includes(d))
                              );
                            }
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1 ${
                            active
                              ? 'bg-[#F4C430] border-[#B8860B] text-[#0D0D10] shadow-xs'
                              : isDark
                              ? 'bg-[#181820] border-zinc-800 text-zinc-300 hover:border-[#D4A017]/50'
                              : 'bg-[#FAF7F0] border-[#E5DECD] text-zinc-700 hover:bg-[#F4EFE4]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          <span>{trDay(lang, day)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pt-1">
                  <div>
                    <label className={`block text-xs font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                      {tr(lang, 'Trip direction', 'سفر کی نوعیت')}
                    </label>
                    <div className={`flex items-center gap-1 p-1 rounded-xl mt-1.5 w-fit border ${
                      isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF7F0] border-[#E5DECD]'
                    }`}>
                      <button
                        type="button"
                        onClick={() => {
                          pendingAiOfferFareRef.current = null;
                          setReturnJourney(true);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                          returnJourney
                            ? isDark
                              ? 'bg-[#D4A017] text-[#0D0D10]'
                              : 'bg-[#0D0D10] text-[#F4C430]'
                            : isDark
                            ? 'text-zinc-400 hover:text-zinc-200'
                            : 'text-zinc-600'
                        }`}
                      >
                        {tr(lang, 'Return (2-Way)', 'دو طرفہ (واپسی سمیت)')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          pendingAiOfferFareRef.current = null;
                          setReturnJourney(false);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                          !returnJourney
                            ? isDark
                              ? 'bg-[#D4A017] text-[#0D0D10]'
                              : 'bg-[#0D0D10] text-[#F4C430]'
                            : isDark
                            ? 'text-zinc-400 hover:text-zinc-200'
                            : 'text-zinc-600'
                        }`}
                      >
                        {tr(lang, 'One-Way', 'یک طرفہ')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className={`block text-xs font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                        {tr(lang, 'Passengers / Seats', 'مسافروں کی تعداد / سیٹیں')}
                      </label>
                      <span className={`text-[11px] font-bold ${passengersCount >= 1 ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {passengersCount >= 1 ? tr(lang, 'Selected', 'منتخب شدہ') : tr(lang, 'Required', 'لازمی')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[1, 2, 3, 4].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            pendingAiOfferFareRef.current = null;
                            setPassengersCount(num);
                          }}
                          className={`w-9 h-9 rounded-xl font-mono font-bold text-xs border transition-all ${
                            passengersCount === num
                              ? 'bg-[#F4C430] border-[#B8860B] text-[#0D0D10] shadow-xs'
                              : isDark
                              ? 'bg-[#181820] border-zinc-800 text-zinc-200 hover:border-[#D4A017]/60'
                              : 'bg-white border-[#E5DECD] text-zinc-800 hover:bg-[#FAF7F0]'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                      <div className="flex items-center gap-1.5 ml-1">
                        <button
                          type="button"
                          onClick={() => {
                            pendingAiOfferFareRef.current = null;
                            setPassengersCount((c) => Math.max(1, c - 1));
                          }}
                          className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                            isDark
                              ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                              : 'border-[#E5DECD] text-zinc-700 hover:bg-[#FAF7F0]'
                          }`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className={`font-display text-lg font-bold w-6 text-center tabular-nums ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          {passengersCount >= 1 ? passengersCount : '—'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            pendingAiOfferFareRef.current = null;
                            setPassengersCount((c) => Math.min(28, Math.max(0, c) + 1));
                          }}
                          className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                            isDark
                              ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                              : 'border-[#E5DECD] text-zinc-700 hover:bg-[#FAF7F0]'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {passengersCount >= 3
                        ? tr(
                            lang,
                            `${passengersCount} seats selected · 5% multi-seat discount applied`,
                            `${passengersCount} سیٹیں منتخب · 5% خصوصی رعایت لاگو ہے`
                          )
                        : passengersCount === 2
                        ? tr(
                            lang,
                            '2 seats selected · Double fare (add 1 more seat for 5% off)',
                            '2 سیٹیں منتخب · ڈبل کرایہ (3+ سیٹوں پر 5% رعایت ملتی ہے)'
                          )
                        : tr(
                            lang,
                            '1 seat = standard · 2 seats = double · 3+ seats = 5% off',
                            '1 سیٹ = معیاری کرایہ · 2 سیٹیں = ڈبل · 3+ سیٹیں = 5% رعایت'
                          )}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {(!startDate || passengersCount < 1 || travelDays.length === 0) && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {tr(
                    lang,
                    `Please select: ${[!startDate && 'Start Date', passengersCount < 1 && 'Passengers / Seats', travelDays.length === 0 && 'Travel Days'].filter(Boolean).join(', ')}`,
                    `آگے بڑھنے کے لیے منتخب کریں: ${[!startDate && 'آغاز کی تاریخ', passengersCount < 1 && 'مسافروں کی تعداد / سیٹیں', travelDays.length === 0 && 'سفر کے دن'].filter(Boolean).join('، ')}`
                  )}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCurrentStep(3)}
                className={`py-3.5 px-4 rounded-2xl border font-bold text-sm ${
                  isDark ? 'border-white/20 bg-[#181820] text-white hover:bg-white/10' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Back', 'واپس')}
              </button>
              <button
                type="button"
                disabled={!startDate || passengersCount < 1 || travelDays.length === 0}
                onClick={() => setCurrentStep(5)}
                className="py-3.5 px-4 rounded-2xl bg-[#F4C430] text-[#0D0D10] font-bold text-sm hover:bg-[#E5B520] shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-opacity"
              >
                {tr(lang, 'Choose Fleet Vehicle', 'گاڑی منتخب کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 5: CHOOSE FLEET VEHICLE (2-COLUMN SIDE-BY-SIDE GRID + TOP STICKY CONFIRM) */}
      {!viewActiveTripTab && currentStep === 5 && (
        <div className="max-w-5xl w-full mx-auto p-3 sm:p-6 space-y-3 pb-24 md:pb-8">
          {/* Sticky Top Action Bar: Instant Confirm right when a vehicle is selected */}
          <div className={`sticky top-12 md:top-0 z-20 rounded-xl border p-3 sm:p-4 shadow-lg flex items-center justify-between gap-3 ${
            isDark ? 'bg-[#121217]/95 backdrop-blur border-[#C89211]/50 text-white' : 'bg-white/95 backdrop-blur border-[#C89211]/60 text-[#0D0D10]'
          }`}>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#B8860B] dark:text-[#F4C430]">
                {route?.distanceKm || 18.4} km ·{' '}
                {bookingMode === 'go_now'
                  ? tr(lang, 'Instant Ride', 'انسٹنٹ رائیڈ')
                  : `${selectedPackageDays} ${tr(lang, 'days', 'دن')} · ${Math.max(1, passengersCount)} ${
                      Math.max(1, passengersCount) === 1 ? tr(lang, 'Seat', 'سیٹ') : tr(lang, 'Seats', 'سیٹیں')
                    }${Math.max(1, passengersCount) >= 3 ? tr(lang, ' (-5% off)', ' (5% رعایت)') : ''}`}
              </p>
              <p className="font-display font-extrabold text-sm sm:text-base truncate">
                {selectedVehicle?.name || 'Economy'} ·{' '}
                <span className="text-[#C89211] dark:text-[#F4C430] tabular-nums">
                  Rs {referenceFare.toLocaleString()}
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (bookingMode === 'go_now') {
                  setSubmitError(null);
                  setShowReviewModal(true);
                } else {
                  setCurrentStep(6);
                }
              }}
              className="py-3 px-4 sm:px-5 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-xs sm:text-sm shadow-md hover:brightness-105 active:scale-[0.98] transition-all shrink-0 flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {bookingMode === 'go_now'
                  ? tr(lang, 'Confirm Vehicle', 'گاڑی کنفرم کریں')
                  : tr(lang, 'Continue to Billing', 'بلنگ پر جائیں')}
              </span>
            </button>
          </div>

          <div className={`rounded-2xl border p-3.5 sm:p-5 space-y-4 ${
            isDark ? 'bg-[#121217] border-[#D4A017]/35 text-white shadow-xl' : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-gradient-to-b from-[#DFB02D] to-[#C89211] text-[#0D0D10] font-mono font-bold text-xs flex items-center justify-center">
                  {bookingMode === 'go_now' ? '3' : '5'}
                </span>
                <div>
                  <h2 className={`font-display text-base sm:text-xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                    {tr(lang, 'Select Vehicle Class', 'اپنی گاڑی منتخب کریں')}
                  </h2>
                  <p className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {bookingMode === 'go_now'
                      ? tr(lang, 'Tap any vehicle box left/right, then tap Confirm above', 'دائیں یا بائیں باکس سے گاڑی منتخب کر کے اوپر کنفرم دبائیں')
                      : `${route?.distanceKm || 18.4} km · ${selectedPackageDays} ${tr(lang, 'days', 'دن')} · ${returnJourney ? tr(lang, 'Return trip', 'دو طرفہ') : tr(lang, 'One-way', 'یک طرفہ')} · ${Math.max(1, passengersCount)} ${
                          Math.max(1, passengersCount) === 1 ? tr(lang, 'seat', 'سیٹ') : tr(lang, 'seats', 'سیٹیں')
                        }`}
                  </p>
                </div>
              </div>
              {pickup?.label && dropoff?.label && (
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4A017]/15 border border-[#D4A017]/50 text-[#D4A017] text-[11px] font-bold hover:bg-[#D4A017]/25 disabled:opacity-50"
                >
                  {predictiveLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{tr(lang, 'AI Smart Route Check', 'اے آئی اسمارٹ روٹ چیک')}</span>
                </button>
              )}
            </div>

            {predictiveRoute && (
              <div className={`rounded-xl border p-3 text-xs space-y-1 ${
                isDark ? 'bg-[#17140B] border-[#D4A017]/40 text-zinc-200' : 'bg-amber-50/70 border-[#D4A017]/50 text-[#0D0D10]'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-[#D4A017]">
                  <span className="inline-flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5" />
                    {predictiveRoute.recommendedCorridor}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-500">
                    -{predictiveRoute.estimatedTimeSavedMin} min · +{predictiveRoute.fuelEfficiencyGainPct}% fuel
                  </span>
                </div>
                <p className="text-[11px] opacity-85">{predictiveRoute.advisorySummary}</p>
              </div>
            )}

            {qrDriverBio && (
              <div className={`rounded-2xl border-2 p-3.5 sm:p-4 space-y-3 ${
                isDark ? 'bg-[#17140B] border-[#D4A017] text-white' : 'bg-[#FFFBEB] border-[#D4A017] text-[#0D0D10]'
              }`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {qrDriverBio.avatar_url ? (
                      <img
                        src={qrDriverBio.avatar_url}
                        alt={qrDriverBio.full_name}
                        className="w-14 h-14 rounded-2xl object-cover border-2 border-[#D4A017] shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-[#0D0D10] text-[#F4C430] font-display font-extrabold text-base flex items-center justify-center shrink-0">
                        {(qrDriverBio.full_name || 'DR').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D4A017] text-[#0D0D10] text-[10px] font-black uppercase tracking-wider">
                          <QrCode className="w-3 h-3" />
                          {tr(lang, 'QR Scanned Captain', 'QR اسکین شدہ کیپٹن')}
                        </span>
                        {qrDriverBio.verification_status === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-500">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {tr(lang, 'Verified', 'تصدیق شدہ')}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-extrabold text-sm sm:text-base truncate">
                        {qrDriverBio.full_name}
                      </h3>
                      <p className={`text-xs font-mono truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {tr(lang, 'CNIC:', 'شناختی کارڈ:')} {qrDriverBio.cnic_number || tr(lang, 'Verified on File', 'تصدیق شدہ')}
                      </p>
                      <p className="text-xs font-bold text-[#D4A017] truncate">
                        {qrDriverBio.vehicle_name || getFleetCategoryShortLabel(qrDriverBio.vehicle_category_id, qrDriverBio.vehicle_name, lang)}
                        {qrDriverBio.vehicle_number ? ` · ${qrDriverBio.vehicle_number}` : ''}
                        {qrDriverBio.city ? ` · ${qrDriverBio.city}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onClearQrDriver?.()}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold shrink-0 ${
                      isDark ? 'border-zinc-700 text-zinc-200 hover:bg-zinc-800' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'
                    }`}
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

            {/* 2-Column Side-by-Side Fleet Boxes (Pairs left & right on ALL screen sizes) */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
              {vehiclesList.map((vehicle) => {
                const active = selectedVehicleId === vehicle.id;
                const pricing = calculateVehiclePrice(vehicle);
                const lockedOutByQr = Boolean(lockedQrVehicleCategoryId && vehicle.id !== lockedQrVehicleCategoryId);

                return (
                  <button
                    key={vehicle.id}
                    type="button"
                    disabled={lockedOutByQr}
                    onClick={() => {
                      if (lockedOutByQr) return;
                      pendingAiOfferFareRef.current = null;
                      setSelectedVehicleId(vehicle.id);
                    }}
                    className={`text-left p-2.5 sm:p-3.5 rounded-xl border-2 transition-all flex flex-col justify-between gap-2 relative ${
                      lockedOutByQr
                        ? 'opacity-40 cursor-not-allowed border-zinc-800/40 bg-zinc-900/20'
                        : active
                        ? isDark
                          ? 'border-[#C89211] bg-gradient-to-br from-[#231D0F] via-[#15151C] to-[#1D170B] shadow-lg ring-2 ring-[#C89211]/35 active:scale-[0.98]'
                          : 'border-[#C89211] bg-[#FFFBEB] shadow-md ring-2 ring-[#C89211]/30 active:scale-[0.98]'
                        : isDark
                        ? 'border-zinc-800 bg-[#16161C] hover:border-zinc-700 active:scale-[0.98]'
                        : 'border-zinc-200 bg-white hover:border-[#C89211]/60 shadow-xs active:scale-[0.98]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5 w-full">
                      <VehicleImage
                        src={vehicle.image_url}
                        alt={vehicle.name}
                        className="w-14 h-9 sm:w-20 sm:h-11 rounded-lg object-cover bg-zinc-900/40 border border-[#D4A017]/30 shrink-0"
                      />
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${
                        active
                          ? 'bg-gradient-to-b from-[#DFB02D] to-[#C89211] text-[#0D0D10]'
                          : isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
                      }`}>
                        {lockedOutByQr
                          ? tr(lang, 'Locked', 'لاک')
                          : active
                          ? '✓'
                          : `${vehicle.seating_capacity} ${tr(lang, 'Seats', 'سیٹ')}`}
                      </span>
                    </div>

                    <div className="min-w-0 w-full">
                      <h3 className={`font-display font-extrabold text-xs sm:text-sm tracking-tight truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                        {vehicle.name}
                      </h3>
                      <div className="flex items-baseline justify-between gap-1 mt-0.5">
                        <span className={`font-display text-sm sm:text-base font-black tabular-nums ${active ? 'text-[#C89211] dark:text-[#F4C430]' : isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          Rs {pricing.totalPrice.toLocaleString()}
                        </span>
                        <span className={`text-[10px] font-mono tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {bookingMode === 'schedule' && pricing.seatPricing.discountPct > 0
                            ? `${pricing.seatPricing.seats}× (-5%)`
                            : bookingMode === 'schedule' && pricing.seatPricing.seats >= 2
                            ? `${pricing.seatPricing.seats}×`
                            : `Rs ${pricing.ratePerKm}/km`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setCurrentStep(bookingMode === 'go_now' ? 2 : 4)}
                className={`py-3.5 px-4 rounded-lg border-2 font-bold text-xs sm:text-sm transition-colors ${
                  isDark ? 'border-zinc-700 bg-[#181820] text-zinc-200 hover:border-[#C89211]' : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                {tr(lang, 'Back', 'واپس')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (bookingMode === 'go_now') {
                    setSubmitError(null);
                    setShowReviewModal(true);
                  } else {
                    setCurrentStep(6);
                  }
                }}
                className="py-3.5 px-4 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-xs sm:text-sm shadow-md"
              >
                {bookingMode === 'go_now'
                  ? tr(lang, 'Confirm & View Bill', 'کنفرم اور بل دیکھیں')
                  : tr(lang, 'Continue to Billing', 'بلنگ کی طرف بڑھیں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: BILLING, OFFER FARE & FINAL CONFIRMATION */}
      {!viewActiveTripTab && currentStep === 6 && (
        <div className="max-w-5xl w-full mx-auto p-4 sm:p-8 pb-24 md:pb-8">
          <div className={`rounded-3xl border p-5 sm:p-7 space-y-6 ${
            isDark ? 'bg-[#121217] border-[#D4A017]/35 text-white shadow-xl' : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
          }`}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#F4C430] text-[#0D0D10] font-mono font-bold text-xs flex items-center justify-center">
                6
              </span>
              <h2 className={`font-display text-xl sm:text-2xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {tr(lang, 'Billing & Final Confirmation', 'بلنگ اور حتمی تصدیق')}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Left Column: Summary + Fare Breakdown */}
              <div className="space-y-4">
                <div className={`divide-y text-xs border rounded-2xl px-4 ${
                  isDark ? 'divide-zinc-800 text-zinc-200 border-zinc-800 bg-[#181820]' : 'divide-zinc-100 text-zinc-700 border-[#E5DECD]'
                }`}>
                  <div className="py-2.5 flex justify-between items-center gap-2">
                    <span className="text-zinc-500">{tr(lang, 'Service', 'سروس')}</span>
                    <span className="font-semibold">{trService(lang, serviceType)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between items-center gap-3">
                    <span className="text-zinc-500 shrink-0">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(1)}
                      className="font-semibold text-right truncate max-w-[230px] inline-flex items-center gap-1 hover:text-[#B8860B]"
                    >
                      <span className="truncate">{pickup?.label}</span>
                      <Edit2 className="w-3 h-3 shrink-0 text-zinc-400" />
                    </button>
                  </div>
                  <div className="py-2.5 flex justify-between items-center gap-3">
                    <span className="text-zinc-500 shrink-0">{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(2)}
                      className="font-semibold text-right truncate max-w-[230px] inline-flex items-center gap-1 hover:text-[#B8860B]"
                    >
                      <span className="truncate">{dropoff?.label}</span>
                      <Edit2 className="w-3 h-3 shrink-0 text-zinc-400" />
                    </button>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-zinc-500">{tr(lang, 'Route', 'روٹ')}</span>
                    <span className="font-semibold font-mono tabular-nums">
                      {route?.distanceKm || 18.4} km · ~{route?.durationMin || 21} {tr(lang, 'min', 'منٹ')}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-zinc-500">{tr(lang, 'Timing', 'وقت')}</span>
                    <span className="font-semibold font-mono tabular-nums">
                      {bookingMode === 'go_now'
                        ? tr(lang, 'Immediate / Go Now (Real-time Dispatch)', 'فوری روانگی (Go Now)')
                        : `${pickupTime} → ${dropoffTime}`}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-zinc-500">{tr(lang, 'Schedule', 'شیڈول')}</span>
                    <span className="font-semibold">
                      {bookingMode === 'go_now'
                        ? tr(lang, 'One-time Point-to-Point Trip (Entire Vehicle)', 'یک طرفہ پوائنٹ ٹو پوائنٹ سفر (پوری گاڑی)')
                        : `${startDate} · ${selectedPackageDays}${tr(lang, 'd', 'دن')} (${travelDays.map((d) => trDay(lang, d)).join(', ')})`}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-zinc-500">{tr(lang, 'Fleet', 'گاڑی')}</span>
                    <span className="font-semibold">
                      {selectedVehicle?.name || 'Economy'} ({Math.max(1, passengersCount)} {tr(lang, 'pax', 'مسافر')})
                    </span>
                  </div>
                </div>

                {/* Obsidian Fare Breakdown */}
                <div
                  className="pr-preserve-light rounded-2xl p-5 space-y-2.5 border border-[#D4A017]/30"
                  style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider" style={{ color: '#F4C430' }}>
                      {bookingMode === 'go_now'
                        ? tr(lang, 'Instant Trip Fare Breakdown', 'انسٹنٹ سفر کرایہ کی تفصیل')
                        : tr(lang, 'Fare breakdown', 'کرایہ کی تفصیل')}
                    </p>
                    {bookingMode === 'go_now' ? (
                      <span
                        className="px-2 py-0.5 rounded-full font-bold text-[10px]"
                        style={{ backgroundColor: '#F4C430', color: '#0D0D10' }}
                      >
                        {tr(lang, 'Entire Vehicle', 'مکمل گاڑی')}
                      </span>
                    ) : (
                      <span
                        className="px-2 py-0.5 rounded-full font-bold text-[10px]"
                        style={{ backgroundColor: '#F4C430', color: '#0D0D10' }}
                      >
                        {selectedRouteSeatContext
                          ? `${tr(lang, 'Route Seat', 'روٹ سیٹ')} · `
                          : ''}
                        {Math.max(1, passengersCount) >= 3
                          ? tr(lang, `${Math.max(1, passengersCount)} Seats · 5% Off`, `${Math.max(1, passengersCount)} سیٹیں · 5% رعایت`)
                          : Math.max(1, passengersCount) === 2
                          ? tr(lang, '2 Seats (Double)', '2 سیٹیں (ڈبل)')
                          : tr(lang, '1 Seat', '1 سیٹ')}
                      </span>
                    )}
                  </div>

                  {bookingMode === 'go_now' ? (
                    <>
                      <div className="flex justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span>{tr(lang, 'Trip distance', 'سفر کا فاصلہ')}</span>
                        <span className="font-bold" style={{ color: '#FFFFFF' }}>{route?.distanceKm || 18.4} km</span>
                      </div>
                      <div className="flex justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span>{tr(lang, 'Vehicle rate per km', 'گاڑی ریٹ فی کلومیٹر')}</span>
                        <span className="font-bold" style={{ color: '#FFFFFF' }}>
                          Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 55}/km
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span>{tr(lang, 'Automatic calculation', 'خودکار حساب کتاب')}</span>
                        <span className="text-right">
                          {route?.distanceKm || 18.4} km × Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 55} = Rs {referenceFare.toLocaleString()}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between items-center gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span className="shrink-0">{tr(lang, 'Monthly distance', 'ماہانہ فاصلہ')}</span>
                        <span className="text-right">
                          {route?.distanceKm || 18.4} km × {returnJourney ? 2 : 1} × {selectedPackageDays}{tr(lang, 'd', 'دن')} ={' '}
                          <strong style={{ color: '#FFFFFF' }}>
                            {Math.round((route?.distanceKm || 18.4) * (returnJourney ? 2 : 1) * selectedPackageDays * 10) / 10} km
                          </strong>
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span>{tr(lang, 'Per-seat fare', 'فی سیٹ کرایہ')}</span>
                        <span className="font-bold" style={{ color: '#FFFFFF' }}>
                          Rs {(selectedVehicle ? calculateVehiclePrice(selectedVehicle).singleSeatTotal : referenceFare).toLocaleString()} (Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 25}/km)
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2 text-xs font-mono tabular-nums" style={{ color: '#D4D4D8' }}>
                        <span>{tr(lang, 'Seats / Multiplier', 'سیٹیں / حساب')}</span>
                        <span className="font-bold" style={{ color: '#F4C430' }}>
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

                  <div className="border-t border-zinc-800 pt-3 flex items-baseline justify-between">
                    <span className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>
                      {bookingMode === 'go_now'
                        ? tr(lang, 'Total Trip Fare', 'کل سفر کا کرایہ')
                        : tr(lang, 'Reference monthly fare', 'مقررہ ماہانہ کرایہ')}
                    </span>
                    <span className="font-display text-2xl font-bold tabular-nums" style={{ color: '#F4C430' }}>
                      Rs {referenceFare.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Offer Fare + Payment Method + Notes */}
              <div className="space-y-4">
                <div className={`p-4 rounded-2xl border space-y-3 ${
                  isDark ? 'border-zinc-800 bg-[#181820]' : 'border-[#E5DECD] bg-[#FAF7F0]/70'
                }`}>
                  <div>
                    <p className={`font-bold text-sm ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                      {tr(lang, 'Offer your fare', 'اپنا کرایہ آفر کریں')}
                    </p>
                    <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {tr(lang, 'Up to 10% below reference fare.', 'مقررہ کرایہ سے 10 فیصد تک کم آفر کر سکتے ہیں۔')}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setOfferedFare((f) => Math.max(minOfferFare, f - (bookingMode === 'go_now' ? 50 : 250)))}
                      className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors ${
                        isDark ? 'bg-[#0D0D10] border-zinc-700 text-white hover:border-[#D4A017]' : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                      }`}
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="text-center">
                      <span className={`font-display text-2xl font-bold tabular-nums ${isDark ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
                        Rs {offeredFare.toLocaleString()}
                      </span>
                      <span className="block text-[11px] text-zinc-400">
                        {offeredFare === referenceFare
                          ? tr(lang, 'Standard rate', 'معیاری ریٹ')
                          : offeredFare < referenceFare
                          ? `-Rs ${(referenceFare - offeredFare).toLocaleString()} ${tr(lang, 'discount', 'رعایت')}`
                          : `+Rs ${(offeredFare - referenceFare).toLocaleString()} ${tr(lang, 'bonus', 'اضافی آفر')}`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOfferedFare((f) => f + (bookingMode === 'go_now' ? 50 : 250))}
                      className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors ${
                        isDark ? 'bg-[#0D0D10] border-zinc-700 text-white hover:border-[#D4A017]' : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Pillar 3: Live Gemini Dynamic Pricing & Supply-Demand Check */}
                  <div className="pt-2 border-t border-zinc-700/20 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold inline-flex items-center gap-1.5 text-[#D4A017]">
                        <TrendingUp className="w-3.5 h-3.5" />
                        {tr(lang, 'Gemini Dynamic Fare Intelligence', 'جیمنائی ڈائنامک کرایہ انٹیلی جنس')}
                      </span>
                      <button
                        type="button"
                        disabled={dynamicPricingLoading}
                        onClick={() => void handleRunDynamicPricing(referenceFare, selectedVehicle?.name || 'Economy')}
                        className="px-2.5 py-1 rounded-lg bg-[#D4A017] text-[#0D0D10] font-extrabold text-[10px] hover:brightness-105 disabled:opacity-50"
                      >
                        {dynamicPricingLoading
                          ? tr(lang, 'Analyzing...', 'تجزیہ جاری...')
                          : tr(lang, 'Check Live Demand', 'لائیو ڈیمانڈ چیک')}
                      </button>
                    </div>
                    {dynamicPricing && (
                      <div className={`rounded-xl border p-2.5 text-[11px] space-y-1 ${
                        isDark ? 'bg-[#0D0D10] border-[#D4A017]/40 text-zinc-200' : 'bg-white border-[#D4A017]/40 text-[#0D0D10]'
                      }`}>
                        <div className="flex items-center justify-between font-mono font-bold">
                          <span className="text-[#D4A017]">
                            {dynamicPricing.multiplier}x · {dynamicPricing.demandLevel.toUpperCase()}
                          </span>
                          <span className="text-emerald-500">
                            {tr(lang, 'Suggested:', 'تجویز کردہ:')} Rs {Number(dynamicPricing.recommendedFarePkr || 0).toLocaleString()}
                          </span>
                        </div>
                        <p className="opacity-80">{dynamicPricing.rationale}</p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[10px] opacity-70 font-mono">
                            {tr(lang, 'Drivers:', 'ڈرائیورز:')} {dynamicPricing.liveSupplyCount ?? 0} · {tr(lang, 'Demand:', 'طلب:')} {dynamicPricing.liveDemandCount ?? 0}
                          </span>
                          <button
                            type="button"
                            onClick={() => setOfferedFare(Number(dynamicPricing.recommendedFarePkr || referenceFare))}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px]"
                          >
                            {tr(lang, 'Apply Rate', 'لاگو کریں')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className={`block text-xs font-bold ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {tr(lang, 'Payment Method', 'ادائیگی کا طریقہ')}
                  </label>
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
                      className={`w-full text-left px-4 py-3 rounded-xl border text-xs font-bold transition-colors ${
                        paymentMethod === p.id
                          ? isDark
                            ? 'border-[#F4C430] bg-[#1E1A0E] text-[#F4C430]'
                            : 'border-[#D4A017] bg-[#FFFBEB] text-[#0D0D10]'
                          : isDark
                          ? 'border-zinc-800 bg-[#181820] text-zinc-300 hover:border-zinc-700'
                          : 'border-[#E5DECD] bg-white text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className={`block text-xs font-bold mb-1 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {tr(lang, 'Landmark or Driver Instructions (Optional)', 'قریبی نشانی یا ڈرائیور کے لیے ہدایات (اختیاری)')}
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={tr(lang, 'e.g. Gate 2 near main road...', 'مثال: مین روڈ کے قریب گیٹ نمبر 2...')}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs focus:outline-none focus:ring-2 focus:ring-[#F4C430] ${
                      isDark ? 'bg-[#181820] border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
                    }`}
                  />
                </div>
              </div>
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-400 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setCurrentStep(5)}
                className={`py-3.5 px-4 rounded-lg border-2 font-bold text-sm transition-colors ${
                  isDark ? 'border-zinc-700 bg-[#181820] text-zinc-200 hover:border-[#C89211]' : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50'
                }`}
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
                className="py-3.5 px-4 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-sm shadow-md flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {tr(lang, 'Review & Confirm', 'تفصیلات چیک کریں')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE FINAL BILL & CONFIRMATION POPUP MODAL (Opens directly from Step 5 for go_now, or Step 6 for schedule) */}
      {!viewActiveTripTab && showReviewModal && (
        <div
          className="fixed inset-0 z-[9995] bg-black/75 backdrop-blur-xs flex items-center justify-center px-4 py-6 sm:p-6"
          onClick={() => !submitting && setShowReviewModal(false)}
        >
          <div
            className="pr-preserve-light w-full max-w-md max-h-[80dvh] sm:max-h-[84dvh] flex flex-col rounded-2xl shadow-2xl overflow-hidden border-2 border-[#C89211]"
            style={{ backgroundColor: '#FFFFFF', color: '#0D0D10' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2.5 shrink-0" style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: '#C89211', color: '#0D0D10' }}
                >
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold truncate" style={{ color: '#F4C430' }}>
                    {bookingMode === 'go_now'
                      ? tr(lang, 'Instant Ride Bill & Confirm', 'انسٹنٹ رائیڈ بل اور تصدیق')
                      : tr(lang, 'Final Booking Review', 'بُکنگ کی حتمی جانچ پڑتال')}
                  </h3>
                  <p className="text-[10.5px] truncate" style={{ color: '#D4D4D8' }}>
                    {tr(
                      lang,
                      'Verify pickup, drop-off & fare before confirming.',
                      'پِک اپ، ڈراپ آف اور کرایہ چیک کر کے کنفرم کریں۔'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowReviewModal(false)}
                className="w-8 h-8 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0"
                aria-label="Close"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 text-xs">
              {qrDriverBio && (
                <div
                  className="rounded-xl border p-2.5 flex items-center gap-2.5"
                  style={{ backgroundColor: '#FFFBEB', borderColor: '#D4A017', color: '#0D0D10' }}
                >
                  <QrCode className="w-4 h-4 text-[#B8860B] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-xs truncate">
                      {tr(lang, 'Direct QR Priority Booking:', 'QR اسکین ڈائریکٹ بُکنگ:')}{' '}
                      {qrDriverBio.full_name}
                    </div>
                    <div className="text-[10.5px] font-mono truncate" style={{ color: '#52525B' }}>
                      {qrDriverBio.vehicle_name || 'Verified Car'}
                      {qrDriverBio.vehicle_number ? ` · ${qrDriverBio.vehicle_number}` : ''}
                      {qrDriverBio.cnic_number ? ` · CNIC: ${qrDriverBio.cnic_number}` : ''}
                    </div>
                  </div>
                </div>
              )}

              <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 px-3" style={{ backgroundColor: '#FAFAFA' }}>
                <div className="py-1.5 flex justify-between gap-2.5">
                  <span className="shrink-0 font-medium" style={{ color: '#52525B' }}>{tr(lang, 'Pickup (A)', 'پِک اپ (A)')}</span>
                  <span className="font-semibold text-right line-clamp-2" style={{ color: '#0D0D10' }}>{pickup?.label}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2.5">
                  <span className="shrink-0 font-medium" style={{ color: '#52525B' }}>{tr(lang, 'Drop-off (B)', 'ڈراپ آف (B)')}</span>
                  <span className="font-semibold text-right line-clamp-2" style={{ color: '#0D0D10' }}>{dropoff?.label}</span>
                </div>
                <div className="py-1.5 flex justify-between gap-2.5">
                  <span className="font-medium" style={{ color: '#52525B' }}>{tr(lang, 'Distance', 'فاصلہ')}</span>
                  <span className="font-mono font-bold" style={{ color: '#0D0D10' }}>
                    {route?.distanceKm || 18.4} km · ~{route?.durationMin || 21} {tr(lang, 'min', 'منٹ')}
                  </span>
                </div>
                {bookingMode === 'schedule' && (
                  <>
                    <div className="py-1.5 flex justify-between gap-2.5">
                      <span style={{ color: '#52525B' }}>{tr(lang, 'Timing', 'اوقات')}</span>
                      <span className="font-mono font-bold" style={{ color: '#0D0D10' }}>
                        {pickupTime} → {dropoffTime}
                      </span>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2.5">
                      <span style={{ color: '#52525B' }}>{tr(lang, 'Package', 'پیکیج')}</span>
                      <span className="font-bold text-right" style={{ color: '#0D0D10' }}>
                        {startDate} · {selectedPackageDays} {tr(lang, 'days', 'دن')} ({returnJourney ? tr(lang, '2-Way', 'دو طرفہ') : tr(lang, '1-Way', 'یک طرفہ')})
                      </span>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2.5">
                      <span style={{ color: '#52525B' }}>{tr(lang, 'Travel Days', 'سفر کے دن')}</span>
                      <span className="font-semibold text-right" style={{ color: '#0D0D10' }}>
                        {travelDays.map((d) => trDay(lang, d)).join(', ')}
                      </span>
                    </div>
                  </>
                )}
                <div className="py-1.5 flex justify-between gap-2.5">
                  <span className="font-medium" style={{ color: '#52525B' }}>{tr(lang, 'Vehicle', 'گاڑی')}</span>
                  <span className="font-bold text-right" style={{ color: '#0D0D10' }}>
                    {selectedVehicle?.name}
                    {bookingMode === 'schedule'
                      ? ` · ${Math.max(1, passengersCount)} ${
                          Math.max(1, passengersCount) === 1
                            ? tr(lang, 'Seat', 'سیٹ')
                            : tr(lang, 'Seats', 'سیٹیں')
                        }${Math.max(1, passengersCount) >= 3 ? tr(lang, ' (5% off)', ' (5% رعایت)') : ''}`
                      : ''}
                  </span>
                </div>
                {bookingMode !== 'go_now' && (
                  <div className="py-1.5 flex justify-between gap-2.5">
                    <span style={{ color: '#52525B' }}>{tr(lang, 'Payment', 'ادائیگی')}</span>
                    <span className="font-semibold" style={{ color: '#0D0D10' }}>
                      {paymentMethod === 'cash'
                        ? tr(lang, 'Cash Settlement', 'نقد ادائیگی')
                        : paymentMethod === 'wallet'
                        ? tr(lang, 'PRO RIDER Wallet', 'پرو رائیڈر والٹ')
                        : 'JazzCash / EasyPaisa / Bank'}
                    </span>
                  </div>
                )}
                {notes.trim() && (
                  <div className="py-1.5 flex justify-between gap-2.5">
                    <span style={{ color: '#52525B' }}>{tr(lang, 'Notes', 'ہدایات')}</span>
                    <span className="font-medium text-right line-clamp-2" style={{ color: '#0D0D10' }}>{notes}</span>
                  </div>
                )}
              </div>

              {/* Inline Payment Selector when skipping Step 6 for Instant Booking */}
              {bookingMode === 'go_now' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'cash', label: tr(lang, 'Cash', 'نقد') },
                    { id: 'wallet', label: tr(lang, 'Wallet', 'والیٹ') },
                    { id: 'jazzcash_easypaisa', label: tr(lang, 'JazzCash / Bank', 'جاز کیش') },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPaymentMethod(p.id as any)}
                      className="py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors"
                      style={
                        paymentMethod === p.id
                          ? { borderColor: '#C89211', backgroundColor: '#FFFBEB', color: '#0D0D10' }
                          : { borderColor: '#E4E4E7', backgroundColor: '#FFFFFF', color: '#52525B' }
                      }
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Compact Obsidian Fare Box with Inline -/+ Offer Controls for go_now */}
              <div
                className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                style={{ backgroundColor: '#0D0D10', color: '#FFFFFF' }}
              >
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold block" style={{ color: '#A1A1AA' }}>
                    {tr(lang, 'Final Total Fare', 'حتمی کل کرایہ')}
                  </span>
                  <span className="text-[10.5px]" style={{ color: '#D4D4D8' }}>
                    Rs {selectedVehicle ? calculateVehiclePrice(selectedVehicle).ratePerKm : 55}/km
                  </span>
                </div>

                {bookingMode === 'go_now' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOfferedFare((f) => Math.max(minOfferFare, f - 50))}
                      className="w-7 h-7 rounded-lg border border-zinc-700 bg-zinc-900 text-white flex items-center justify-center hover:border-[#C89211]"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-display text-lg sm:text-xl font-extrabold tabular-nums min-w-[82px] text-center" style={{ color: '#F4C430' }}>
                      Rs {offeredFare.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOfferedFare((f) => f + 50)}
                      className="w-7 h-7 rounded-lg border border-zinc-700 bg-zinc-900 text-white flex items-center justify-center hover:border-[#C89211]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="font-display text-xl font-extrabold tabular-nums" style={{ color: '#F4C430' }}>
                    Rs {offeredFare.toLocaleString()}
                  </span>
                )}
              </div>

              {bookingMode === 'schedule' && (
                <div
                  className="rounded-lg border px-2.5 py-1.5 text-[10.5px] font-medium leading-snug"
                  style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#78350F' }}
                >
                  {tr(
                    lang,
                    'Stays active in My Rides for 60h. Accepting Captains are routed to Admin Panel for confirmation.',
                    'یہ درخواست 60 گھنٹے تک رائیڈز میں سرچنگ رہے گی۔ قبول کرنے والے کیپٹن کی تفصیل ایڈمن پینل پر جائے گی۔'
                  )}
                </div>
              )}

              {submitError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>

            <div className={`px-3.5 py-3 border-t space-y-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAFAFA] border-zinc-200'}`} style={!isDark ? { backgroundColor: '#FAFAFA' } : undefined}>
              {isAuthenticated === false && (
                <div
                  className="rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug"
                  style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#78350F' }}
                >
                  {tr(
                    lang,
                    'Sign in or register below to confirm & send your ride live.',
                    'رائیڈ کنفرم کرنے کے لیے سائن ان یا رجسٹر کریں — تفصیلات محفوظ ہیں۔'
                  )}
                </div>
              )}
              {bookingMode === 'schedule' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleConfirmBooking({ viaWhatsApp: false })}
                      className="min-h-[40px] py-2.5 px-3 rounded-lg font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm"
                      style={{
                        background: 'linear-gradient(180deg, #DFB02D 0%, #C89211 55%, #9E6E05 100%)',
                        color: '#0D0D10',
                      }}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {tr(lang, 'Saving...', 'محفوظ...')}
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {isAuthenticated === false
                              ? tr(lang, 'Sign In & Confirm', 'سائن ان و کنفرم')
                              : tr(lang, 'Confirm in App', 'ایپ میں کنفرم')}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleConfirmBooking({ viaWhatsApp: true })}
                      className="min-h-[40px] py-2.5 px-3 rounded-lg font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm"
                      style={{
                        backgroundColor: '#059669',
                        color: '#FFFFFF',
                      }}
                    >
                      <Phone className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span className="truncate">
                        {isAuthenticated === false
                          ? tr(lang, 'Sign In & WhatsApp', 'واٹس ایپ')
                          : tr(lang, 'WhatsApp', 'واٹس ایپ')}
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setShowReviewModal(false)}
                    className="w-full py-2 px-3 rounded-lg border border-zinc-300 font-bold text-[11px]"
                    style={{ backgroundColor: '#FFFFFF', color: '#0D0D10' }}
                  >
                    {tr(lang, 'Back / Edit Details', 'واپس / تفصیل تبدیل کریں')}
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setShowReviewModal(false)}
                    className="min-h-[42px] py-2.5 px-3 rounded-lg border border-zinc-300 font-bold text-xs"
                    style={{ backgroundColor: '#FFFFFF', color: '#0D0D10' }}
                  >
                    {tr(lang, 'Cancel / Edit', 'واپس / تبدیل')}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleConfirmBooking({ viaWhatsApp: false })}
                    className="min-h-[42px] py-2.5 px-3 rounded-lg font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm"
                    style={{
                      background: 'linear-gradient(180deg, #DFB02D 0%, #C89211 55%, #9E6E05 100%)',
                      color: '#0D0D10',
                    }}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {tr(lang, 'Finding...', 'بُک ہو رہا...')}
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isAuthenticated === false
                            ? tr(lang, 'Sign In & Confirm', 'سائن ان و کنفرم')
                            : tr(lang, 'Confirm & Book', 'کنفرم اور بُک')}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 7: LIVE STATUS RECEIPT (PENDING -> ACTIVE -> COMPLETED) & WHATSAPP / PDF */}
      {!viewActiveTripTab && currentStep === 7 && (() => {
        const liveConfirmed =
          (confirmedBooking && bookings.find((b) => b.id === confirmedBooking.id)) || confirmedBooking;
        const liveStage = resolveBookingStageBucket(liveConfirmed?.status || 'searching');
        const liveRawStatus = liveConfirmed?.status || 'searching';
        const isGoNowBooking = (liveConfirmed?.booking_mode || bookingMode) === 'go_now';
        const windowInfo = getScheduledWindowInfo(liveConfirmed, lang);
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
              onCancelBooking={handleCancelBooking}
              onBoostFare={handleBoostFare}
              onDismissOrBack={() => {
                resetWizardInputs(bookingMode);
                setCurrentStep(0);
              }}
              onRefreshBookings={onRefreshBookings}
            />
          );
        }

        return (
          <div className="max-w-md w-full mx-auto px-3 py-3 sm:p-6">
            <motion.div
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={BOOKING_CARD_SPRING}
              className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 text-center transition-colors ${
                isDark
                  ? 'bg-[#121217] text-white shadow-xl'
                  : 'bg-white text-[#0D0D10] shadow-sm'
              } ${
                liveStage === 'active'
                  ? 'border-emerald-400/70 ring-2 ring-emerald-400/25'
                  : liveStage === 'completed'
                  ? 'border-[#D4A017] ring-2 ring-[#D4A017]/25'
                  : isDark
                  ? 'border-[#D4A017]/40'
                  : 'border-[#E5DECD]'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`step7-icon-${liveStage}`}
                  initial={{ opacity: 0, scale: 0.72, rotate: -10 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.72, rotate: 10 }}
                  transition={BOOKING_CARD_SPRING}
                  className={`w-12 h-12 rounded-full border-2 flex items-center justify-center mx-auto ${
                    liveStage === 'active'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                      : liveStage === 'pending'
                      ? 'border-[#D4A017] bg-[#D4A017]/15 text-[#D4A017]'
                      : 'border-[#D4A017] bg-[#0D0D10] text-[#F4C430]'
                  }`}
                >
                  {liveStage === 'active' ? (
                    <CarFront className="w-6 h-6 stroke-[2.2]" />
                  ) : liveStage === 'pending' ? (
                    <Clock className="w-6 h-6 stroke-[2.2]" />
                  ) : (
                    <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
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
                  className="space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <AnimatedStatusBadge status={liveRawStatus} lang={lang} />
                    {liveStage === 'pending' && windowInfo.active && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#D4A017]/15 text-[#B8860B] border border-[#D4A017]/40">
                        {windowInfo.label}
                      </span>
                    )}
                  </div>
                  <h2 className={`font-display text-lg sm:text-xl font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                    {liveStage === 'pending'
                      ? tr(lang, 'Queued in Rides — Searching Captains', 'رائیڈز میں شامل — کیپٹن تلاش جاری')
                      : liveStage === 'active'
                      ? tr(lang, 'Ride Confirmed — Active!', 'رائیڈ کنفرم ہو گئی — ایکٹیو!')
                      : tr(lang, 'Trip Safely Completed!', 'سفر مکمل ہو گیا!')}
                  </h2>
                  <p className={`text-xs mt-1 max-w-md mx-auto leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {liveStage === 'pending'
                      ? tr(
                          lang,
                          `Your ${trService(lang, liveConfirmed?.service_type || serviceType)} booking stays open in My Rides for 60 hours. Any Captains who accept are routed with full ride & vehicle details to the Admin Panel—once Admin confirms your Captain, your ride begins.`,
                          `آپ کی ${trService(lang, liveConfirmed?.service_type || serviceType)} بُکنگ 60 گھنٹے تک رائیڈز میں سرچنگ پر رہے گی۔ جتنے بھی کیپٹن اسے قبول کریں گے، ان کی اور رائیڈ کی مکمل تفصیل ایڈمن پینل پر جائے گی اور ایڈمن کے کنفرم کرنے کے بعد رائیڈ شروع ہو گی۔`
                        )
                      : liveStage === 'active'
                      ? tr(
                          lang,
                          `${liveConfirmed?.partner_name ? `${liveConfirmed.partner_name} has been confirmed by Admin for your ride.` : 'A verified Pro Partner has confirmed your ride.'} Open Active rides to track live arrival.`,
                          `${liveConfirmed?.partner_name ? `${liveConfirmed.partner_name} کو ایڈمن نے آپ کی رائیڈ کے لیے کنفرم کر دیا ہے۔` : 'تصدیق شدہ پرو پارٹنر آپ کی رائیڈ کے لیے کنفرم ہو چکا ہے۔'} لائیو ٹریکنگ کے لیے ایکٹیو رائیڈز کھولیں۔`
                        )
                      : tr(
                          lang,
                          'Your trip has been marked completed. You can view your invoice or rate your driver in Completed rides.',
                          'آپ کا سفر مکمل ہو چکا ہے۔ آپ مکمل رائیڈز میں انوائس دیکھ سکتے ہیں یا ڈرائیور کو ریٹنگ دے سکتے ہیں۔'
                        )}
                  </p>
                  {liveStage === 'pending' && applicantsCount > 0 && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 text-xs font-bold">
                      <Users className="w-3.5 h-3.5" />
                      {tr(
                        lang,
                        `${applicantsCount} Captain(s) Applied · Reviewing in Admin Panel`,
                        `${applicantsCount} کیپٹن درخواست دے چکے · ایڈمن پینل جائزہ جاری`
                      )}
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
                  <div className={`rounded-2xl border p-3.5 text-left text-xs space-y-2.5 ${
                    isDark ? 'bg-[#181820] border-zinc-800 text-zinc-200' : 'bg-[#FAF7F0] border-[#E5DECD] text-[#0D0D10]'
                  }`}>
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-700/20">
                      <span className="font-mono font-bold text-[#D4A017]">{liveConfirmed.id}</span>
                      <span className="font-display font-black text-sm">
                        Rs. {Number(liveConfirmed.total_bill_pkr || offeredFare).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">{pickupArea}</div>
                          {liveConfirmed.pickup_address && liveConfirmed.pickup_address !== pickupArea && (
                            <div className="text-[11px] opacity-75 line-clamp-1">{liveConfirmed.pickup_address}</div>
                          )}
                        </div>
                      </div>
                      <a
                        href={pickupPinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-[11px] font-bold text-blue-500 hover:underline"
                      >
                        {tr(lang, 'Google Map', 'گوگل میپ')}
                      </a>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">{dropoffArea}</div>
                          {liveConfirmed.dropoff_address && liveConfirmed.dropoff_address !== dropoffArea && (
                            <div className="text-[11px] opacity-75 line-clamp-1">{liveConfirmed.dropoff_address}</div>
                          )}
                        </div>
                      </div>
                      <a
                        href={dropoffPinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-[11px] font-bold text-blue-500 hover:underline"
                      >
                        {tr(lang, 'Google Map', 'گوگل میپ')}
                      </a>
                    </div>
                    <div className="pt-1.5 border-t border-zinc-700/15 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold opacity-80">
                        {liveConfirmed.distance_km} km · {liveConfirmed.return_journey ? tr(lang, 'Two-Way', 'دو طرفہ') : tr(lang, 'One-Way', 'یک طرفہ')}
                      </span>
                      <a
                        href={liveRouteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-extrabold text-emerald-500 hover:underline"
                      >
                        {tr(lang, 'Open Live Google Route ->', 'لائیو گوگل روٹ کھولیں')}
                      </a>
                    </div>
                  </div>
                );
              })()}

              {liveConfirmed && liveStage === 'active' && (
                <div className="space-y-3 text-left">
                  <div className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                    isDark ? 'bg-[#181820] border-emerald-500/40 text-white' : 'bg-emerald-50/60 border-emerald-200 text-[#0D0D10]'
                  }`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-zinc-800 border-2 border-[#D4A017] overflow-hidden flex items-center justify-center shrink-0">
                        {liveConfirmed.partner_selfie_url ? (
                          <img
                            src={liveConfirmed.partner_selfie_url}
                            alt={liveConfirmed.partner_name || 'Captain'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UserIcon className="w-7 h-7 text-[#F4C430]" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">
                            {tr(lang, 'Assigned Captain', 'مقرر کردہ کیپٹن')}
                          </p>
                          <span className="font-mono text-xs font-black text-[#F4C430] tabular-nums">
                            Rs. {Number(liveConfirmed.agreed_fare_pkr || liveConfirmed.proposed_fare_pkr || liveConfirmed.total_bill_pkr).toLocaleString()}
                          </span>
                        </div>
                        <p className="font-display font-bold text-sm truncate">
                          {liveConfirmed.partner_name || tr(lang, 'Verified Pro Captain', 'تصدیق شدہ پرو کیپٹن')}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] opacity-80 truncate">
                            {liveConfirmed.partner_vehicle_name || liveConfirmed.vehicle_category_name || 'Vehicle'}
                          </span>
                          {liveConfirmed.partner_vehicle_number && (
                            <span className="px-1.5 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/60 font-mono text-[10px] font-black tracking-wider">
                              {liveConfirmed.partner_vehicle_number}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-mono font-bold text-emerald-500 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>{formatMaskedPhone(liveConfirmed.partner_masked_number || liveConfirmed.partner_phone, liveConfirmed.id)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSecureCommTarget({ booking: liveConfirmed, tab: 'call' })}
                        className="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Call', 'کال')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSecureCommTarget({ booking: liveConfirmed, tab: 'chat' })}
                        className="px-2.5 py-2 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] text-xs font-extrabold inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Chat', 'چیٹ')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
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
                  className="pr-no-recolor w-full min-h-[48px] px-3 py-3 rounded-xl bg-[#0D0D10] hover:bg-zinc-900 text-white border border-zinc-800 dark:border-zinc-700 font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <MapPin className="w-4 h-4 text-[#F4C430] shrink-0" />
                  <span className="truncate">{tr(lang, 'Track My Ride', 'ٹریک مائی رائڈ')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetWizardInputs(bookingMode);
                    setConfirmedBooking(null);
                    setCurrentStep(0);
                  }}
                  className="pr-no-recolor w-full min-h-[48px] px-3 py-3 rounded-xl bg-[#0D0D10] hover:bg-zinc-900 text-white border border-zinc-800 dark:border-zinc-700 font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <HomeIcon className="w-4 h-4 text-[#F4C430] shrink-0" />
                  <span className="truncate">{tr(lang, 'Back to Home', 'ہوم پر واپس جائیں')}</span>
                </button>
              </div>
            </motion.div>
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
              isDark ? 'bg-[#121217] border-[#D4A017]/50 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0 shadow-md">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-500 block">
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
              isDark ? 'bg-[#181820] border-zinc-800' : 'bg-[#FAF7F0] border-[#E5DECD]'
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
              <span className="font-display font-black text-base text-[#D4A017] shrink-0 tabular-nums">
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
                          ? 'text-[#F4C430] fill-[#F4C430]'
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
              className={`w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#D4A017] ${
                isDark ? 'bg-[#181820] border-zinc-800 text-white placeholder:text-zinc-500' : 'bg-white border-zinc-200 text-[#0D0D10]'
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
                className="col-span-2 py-3 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] font-extrabold text-xs shadow-lg flex items-center justify-center gap-1.5 disabled:opacity-60"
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
        onClose={() => setRouteBrowserOpen(false)}
        lang={lang}
        config={config}
        pickup={pickup}
        dropoff={dropoff}
        serviceType={serviceType}
        packageDays={selectedPackageDays}
        isRoundTrip={returnJourney}
        onSelectSeatForStandardBooking={(selection: RouteSeatHandoffSelection) => {
          const rt = selection.route;
          const canonCat = normalizeFleetCategoryId(rt.vehicle_category_id, rt.vehicle_name);
          const matchedVeh = vehiclesList.find(
            (v) => v.id === rt.vehicle_category_id || v.id === canonCat || v.slug === canonCat
          );
          setRouteBrowserOpen(false);
          setViewActiveTripTab(false);
          setConfirmedBooking(null);
          setSelectedRouteSeatContext({
            routeId: rt.id,
            routeTitle: rt.title || `${rt.start_address} → ${rt.end_address}`,
            partnerId: rt.partner_id,
            partnerName: rt.partner_name || 'Verified Captain',
            vehicleName: rt.vehicle_name || '',
            seatNumbers: selection.seatNumbers,
            gender: selection.gender,
          });
          setBookingMode('schedule');
          setServiceType(selection.serviceType);
          setReturnJourney(Boolean(rt.is_round_trip));
          setSelectedPackageDays(rt.package_days === 26 ? 26 : 22);
          setTravelDays(
            rt.schedule_days?.length ? rt.schedule_days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
          );
          setPickupTime(rt.pickup_first_time || rt.leave_home_time || '08:30 AM');
          setDropoffTime(rt.return_departure_time || rt.end_arrival_time || '05:30 PM');
          setStartDate((prev) => prev || new Date().toISOString().slice(0, 10));
          setPassengersCount(Math.max(1, selection.seatNumbers.length));
          if (matchedVeh) setSelectedVehicleId(matchedVeh.id);
          if (!pickup || !userTouchedPickupRef.current) {
            setPickup({
              label: rt.start_address,
              lat: Number(rt.start_lat),
              lng: Number(rt.start_lng),
            });
          }
          setCurrentStep(1);
          toast.success(
            tr(
              lang,
              `Seat #${selection.seatNumbers.join(', #')} selected! Now confirm your Pickup & Drop-off on the map for automatic ${trService('en', selection.serviceType)} fare.`,
              `سیٹ #${selection.seatNumbers.join(', #')} منتخب ہو گئی! اب میپ پر اپنا پک اپ اور ڈراپ آف کنفرم کریں تاکہ خودکار کرایہ نکل سکے۔`
            )
          );
        }}
      />
    </div>
  );
};
