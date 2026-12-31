import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CarFront,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Phone,
  Plus,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Star,
  User,
  X,
  Zap,
} from 'lucide-react';
import { StationaryMapPin } from '../../components/StationaryMapPin';
import { StreetMap } from '../../components/StreetMap';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { LocationAutocomplete, reverseGeocodePakistan } from '../../components/LocationAutocomplete';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { useFirebase } from '../../contexts/FirebaseContext';
import { isValidPakistanMapPoint } from '../../utils/pakistanGeo';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import type { Booking, FleetCategory, Language, MapPoint, PublicConfig, RouteResult } from '../../types';
import {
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
import { fetchRoadRoute } from '../../utils/roadRoute';
import {
  buildBookingWhatsAppUrl,
  extractValidGpsCoord,
  getInstantWindowInfo,
  isBookingActiveOnDashboard,
  isInstantBookingExpired,
  triggerExternalUrl,
} from '../../utils/bookingExpiry';
import { enableInAppNotifications } from '../../utils/permissions';
import { markBookingCancelledLocally } from '../../utils/localRideCancel';
import {
  calculateGoNowEstimate,
  getGoNowMinFareFloor,
  getGoNowOfferBounds,
  getGoNowRatePerKm,
} from '../../utils/instantFarePricing';
import { resolveInstantVehicleCommissionPct } from '../../utils/fleetCategory';
import { AnimatedStatusBadge } from '../../components/BookingMotion';
import {
  matchFleetCategory,
  type AiUiActionDetail,
  type VoicePreparedRideDraft,
} from '../../utils/voiceAgentActions';

interface InDriveInstantBookingViewProps {
  lang: Language;
  config: PublicConfig | null;
  bookings: Booking[];
  passengerId?: string;
  passengerName: string;
  passengerPhone?: string;
  isAuthenticated?: boolean;
  onRequireAuth?: () => void;
  livePartnerLocations: Record<string, { lat: number; lng: number }>;
  passengerLiveLocation?: { lat: number; lng: number } | null;
  onRefreshBookings: () => Promise<void>;
  onBookingCreated?: (booking: Booking) => void;
  onBackToServices: () => void;
  onGoToBookings: (tab?: 'pending' | 'active' | 'completed') => void;
}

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

export const InDriveInstantBookingView: React.FC<InDriveInstantBookingViewProps> = ({
  lang,
  config,
  bookings,
  passengerId,
  passengerName,
  passengerPhone = '',
  isAuthenticated = true,
  onRequireAuth,
  livePartnerLocations,
  passengerLiveLocation = null,
  onRefreshBookings,
  onBookingCreated,
  onBackToServices,
  onGoToBookings,
}) => {
  const {
    firebaseUser,
    ensureFirebaseCloudSession,
    onlinePartners: firestoreOnlinePartners,
    syncBookingSummary,
    publishAvailableRide,
    subscribeInstantOffersForRide,
    acceptInstantOfferInFirestore,
    rejectInstantOfferInFirestore,
    cancelAvailableRideInFirestore,
    deleteAvailableRideInFirestore,
    submitAvailableRideRatingInFirestore,
  } = useFirebase();
  const { isDark } = useTheme();
  const toast = useToast();

  // Step state within Instant Booking: 'pickup_select' | 'dropoff_select' | 'fare_offer' | 'searching' | 'active'
  const [instantStep, setInstantStep] = useState<'pickup_select' | 'dropoff_select' | 'fare_offer' | 'searching' | 'active'>('pickup_select');

  // Pickup & Dropoff
  const [pickup, setPickup] = useState<MapPoint | null>({
    label: 'Faizabad Interchange, Islamabad / Rawalpindi',
    lat: 33.664963,
    lng: 73.087013,
  });
  const [dropoff, setDropoff] = useState<MapPoint | null>(null);

  // Vehicle category
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('fleet-economy');

  // Routing
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  // Fare
  const [offeredFare, setOfferedFare] = useState<number>(450);

  // Active / Confirmed booking (skip any completed, cancelled, or expired booking)
  const [activeBooking, setActiveBooking] = useState<Booking | null>(() => {
    return (
      (Array.isArray(bookings) ? bookings : []).find(
        (b) => b.booking_mode === 'go_now' && isBookingActiveOnDashboard(b)
      ) || null
    );
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cancellingRide, setCancellingRide] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);

  // Number masking, in-app masked call/chat modal & Pillar 2 Safety Shield state
  const [secureCommTarget, setSecureCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
  } | null>(null);
  const [safetyChecking, setSafetyChecking] = useState(false);
  const [safetyFeedback, setSafetyFeedback] = useState<{ status: string; message: string } | null>(null);

  // End-of-Ride Captain Rating Modal
  const [completionRatingBooking, setCompletionRatingBooking] = useState<Booking | null>(null);
  const [completionRatingStars, setCompletionRatingStars] = useState<number>(5);
  const [completionRatingComment, setCompletionRatingComment] = useState<string>('');
  const [submittingCompletionRating, setSubmittingCompletionRating] = useState(false);
  const promptedRatingIdsRef = useRef<Set<string>>(new Set());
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

  const instantPartnerMarkers = useMemo(() => {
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

  useEffect(() => {
    const onIncomingCall = (ev: Event) => {
      const detail = (ev as CustomEvent<IncomingCallPayload>).detail;
      if (!detail?.bookingId || !activeBooking || detail.bookingId !== activeBooking.id) return;
      setSecureCommTarget({ booking: activeBooking, tab: 'call', incomingOffer: detail });
    };
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    return () => window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
  }, [activeBooking]);

  const instantAiActionRef = useRef<((detail: AiUiActionDetail) => void) | null>(null);

  useEffect(() => {
    const onVoicePrepare = (ev: Event) => {
      const draft = (ev as CustomEvent<VoicePreparedRideDraft>).detail;
      if (!draft || draft.bookingMode !== 'go_now') return;
      if (!isValidPakistanMapPoint(draft.pickup) || !isValidPakistanMapPoint(draft.dropoff)) return;
      userTouchedPickupRef.current = true;
      setPickup(draft.pickup);
      setDropoff(draft.dropoff);
      setRoute(draft.route);
      setSelectedVehicleId(draft.vehicleCategoryId);
      setOfferedFare(Number(draft.proposedFarePkr || draft.estimatedFarePkr));
      setInstantStep('fare_offer');
    };
    const onVoiceCreated = (ev: Event) => {
      const created = (ev as CustomEvent<Booking>).detail;
      if (!created || created.booking_mode !== 'go_now') return;
      setActiveBooking(created);
      setInstantStep('searching');
    };
    const onAiAction = (ev: Event) => {
      const detail = (ev as CustomEvent<AiUiActionDetail>).detail;
      if (detail?.action) instantAiActionRef.current?.(detail);
    };
    window.addEventListener('pr:voice-prepare-ride', onVoicePrepare);
    window.addEventListener('pr:voice-booking-created', onVoiceCreated);
    window.addEventListener('pr:ai-ui-action', onAiAction);
    return () => {
      window.removeEventListener('pr:voice-prepare-ride', onVoicePrepare);
      window.removeEventListener('pr:voice-booking-created', onVoiceCreated);
      window.removeEventListener('pr:ai-ui-action', onAiAction);
    };
  }, []);

  // Geocode pin moving state
  const [isMapPinMoving, setIsMapPinMoving] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState<'pickup' | 'dropoff' | null>(null);
  const geocodeTimerRef = useRef<number | null>(null);
  const geocodeSeqRef = useRef<{ pickup: number; dropoff: number }>({ pickup: 0, dropoff: 0 });
  const userTouchedPickupRef = useRef(false);

  // Busy state for accepting/declining real incoming captain offers
  const [offerBusyId, setOfferBusyId] = useState<string | null>(null);

  // 1-second ticker while instant ride is searching/active
  useEffect(() => {
    if (instantStep !== 'searching' && !activeBooking) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [instantStep, activeBooking?.id]);

  // Sync activeBooking updates from parent bookings (including incoming offers, status & partner details)
  useEffect(() => {
    if (!activeBooking) return;
    const latest = (Array.isArray(bookings) ? bookings : []).find((b) => b.id === activeBooking.id);
    if (latest) {
      setActiveBooking(latest);
    }
  }, [bookings, activeBooking?.id]);

  // Keep map pickup & dropoff synced from activeBooking coordinates
  useEffect(() => {
    if (!activeBooking || ['completed', 'cancelled'].includes(activeBooking.status)) return;
    const validP = extractValidGpsCoord(activeBooking.pickup_lat, activeBooking.pickup_lng);
    if (validP) {
      setPickup({
        label: activeBooking.pickup_address || 'Pickup',
        lat: validP.lat,
        lng: validP.lng,
      });
    }
    const validD = extractValidGpsCoord(activeBooking.dropoff_lat, activeBooking.dropoff_lng);
    if (validD) {
      setDropoff({
        label: activeBooking.dropoff_address || 'Drop-off',
        lat: validD.lat,
        lng: validD.lng,
      });
    }
  }, [
    activeBooking?.id,
    activeBooking?.pickup_lat,
    activeBooking?.pickup_lng,
    activeBooking?.dropoff_lat,
    activeBooking?.dropoff_lng,
    activeBooking?.status,
  ]);

  // Clean trip-completion / expiry / cancellation transitions
  useEffect(() => {
    if (!activeBooking) return;
    if (activeBooking.status === 'completed') {
      const completed = activeBooking;
      setActiveBooking(null);
      setDropoff(null);
      setRoute(null);
      setInstantStep('pickup_select');
      void onRefreshBookings();

      const alreadyRated =
        completed.my_rating != null ||
        Number((completed as any).passenger_rating || 0) > 0 ||
        promptedRatingIdsRef.current.has(completed.id);
      if (!alreadyRated) {
        promptedRatingIdsRef.current.add(completed.id);
        setCompletionRatingStars(5);
        setCompletionRatingComment('');
        setCompletionRatingBooking(completed);
      }
      return;
    }
    if (activeBooking.status === 'cancelled') {
      setActiveBooking(null);
      setDropoff(null);
      setRoute(null);
      setInstantStep('pickup_select');
      void onRefreshBookings();
      return;
    }
    if (isInstantBookingExpired(activeBooking, nowMs)) {
      const expiredId = activeBooking.id;
      setActiveBooking(null);
      setInstantStep('fare_offer');
      void deleteAvailableRideInFirestore(expiredId).catch(() => false);
      void onRefreshBookings();
      toast.info(tr(lang, '5-minute instant request expired and cleared.', '5 منٹ کا انسٹنٹ وقت ختم ہونے پر رائیڈ صاف کر دی گئی۔'));
      return;
    }
    if (['searching', 'negotiating'].includes(activeBooking.status)) {
      setInstantStep('searching');
    } else if (['confirmed', 'on_the_way', 'arrived', 'started'].includes(activeBooking.status)) {
      setInstantStep('active');
    }
  }, [activeBooking?.status, activeBooking?.id, nowMs, onRefreshBookings]);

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

  // Compute route when pickup or dropoff changes
  useEffect(() => {
    if (!pickup || !dropoff) {
      setRoute(null);
      return;
    }
    const straight = haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
    const estKm = Math.max(1, Math.round(straight * 1.25 * 10) / 10);
    setRoute({
      distanceKm: estKm,
      durationMin: Math.max(3, Math.round(estKm * 1.8)),
      coordinates: [
        [pickup.lat, pickup.lng],
        [dropoff.lat, dropoff.lng],
      ],
    });

    let cancelled = false;
    (async () => {
      setRouteLoading(true);
      try {
        const res = await fetchRoadRoute(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng);
        if (!cancelled && res?.distanceKm && Array.isArray(res.coordinates) && res.coordinates.length >= 2) {
          setRoute({
            distanceKm: Math.max(1, Math.round(res.distanceKm * 10) / 10),
            durationMin: Math.max(3, Math.round(res.durationMin)),
            coordinates: res.coordinates,
          });
        }
      } catch {}
      if (!cancelled) setRouteLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  const vehiclesList = useMemo<FleetCategory[]>(() => {
    return config?.fleet?.length ? config.fleet.filter((f) => f.is_active === 1) : [];
  }, [config?.fleet]);

  const selectedVehicle = useMemo(() => {
    return vehiclesList.find((v) => v.id === selectedVehicleId) || vehiclesList[0] || null;
  }, [vehiclesList, selectedVehicleId]);

  // Recommended fare & category floor calculation
  const recommendedFare = useMemo(() => {
    const dist = route?.distanceKm || 5.0;
    return calculateGoNowEstimate(selectedVehicle, dist);
  }, [route?.distanceKm, selectedVehicle]);

  const { minFare: minInstantFare, maxFare: maxInstantFare } = useMemo(() => {
    const dist = route?.distanceKm || 5.0;
    return getGoNowOfferBounds(
      selectedVehicle,
      recommendedFare,
      (config?.goNowMinOfferPct ?? 80) / 100,
      (config?.goNowMaxOfferPct ?? 135) / 100,
      dist
    );
  }, [selectedVehicle, recommendedFare, route?.distanceKm, config?.goNowMinOfferPct, config?.goNowMaxOfferPct]);

  useEffect(() => {
    setOfferedFare(recommendedFare);
  }, [selectedVehicleId, recommendedFare]);

  // Map center change handler for drag-to-pin
  const handleMapCenterChange = (target: 'pickup' | 'dropoff', lat: number, lng: number) => {
    const seq = ++geocodeSeqRef.current[target];
    if (target === 'pickup') {
      userTouchedPickupRef.current = true;
      setPickup({ label: '', lat, lng });
    } else {
      setDropoff({ label: '', lat, lng });
    }
    setResolvingAddress(target);
    if (geocodeTimerRef.current) window.clearTimeout(geocodeTimerRef.current);
    geocodeTimerRef.current = window.setTimeout(async () => {
      try {
        const resolved = await reverseGeocodePakistan(lat, lng);
        if (geocodeSeqRef.current[target] !== seq) return;
        const clean =
          resolved && !isRawCoordsLabel(resolved)
            ? resolved
            : target === 'pickup'
            ? tr(lang, 'Selected Pickup Pin', 'منتخب شدہ پِک اپ مقام')
            : tr(lang, 'Selected Drop-off Pin', 'منتخب شدہ ڈراپ آف مقام');
        if (target === 'pickup') setPickup((curr) => (curr ? { ...curr, label: clean } : { label: clean, lat, lng }));
        else setDropoff((curr) => (curr ? { ...curr, label: clean } : { label: clean, lat, lng }));
      } finally {
        if (geocodeSeqRef.current[target] === seq) setResolvingAddress(null);
      }
    }, 200);
  };

  // Real-time Firestore instant counter-offers from nearby captains (works directly on Vercel + Firebase)
  const [cloudPendingOffers, setCloudPendingOffers] = useState<any[]>([]);
  useEffect(() => {
    if (
      !activeBooking?.id ||
      !['searching', 'negotiating'].includes(String(activeBooking.status || '').toLowerCase()) ||
      activeBooking.partner_id
    ) {
      setCloudPendingOffers([]);
      return;
    }
    const unsub = subscribeInstantOffersForRide(activeBooking.id, (offers) => {
      setCloudPendingOffers(
        offers.map((o) => ({
          id: o.id || o.partnerId,
          booking_id: o.rideId,
          partner_id: o.partnerId,
          partner_name: o.partnerName,
          partner_phone: o.partnerPhone || '',
          partner_vehicle_name: o.partnerVehicleName || '',
          partner_vehicle_number: o.partnerVehicleNumber || '',
          sender_role: o.senderRole,
          amount_pkr: o.amountPkr,
          message: o.message || '',
          status: o.status,
          created_at: typeof o.createdAt?.toDate === 'function' ? o.createdAt.toDate().toISOString() : o.createdAt,
        }))
      );
    });
    return () => unsub();
  }, [activeBooking?.id, activeBooking?.status, activeBooking?.partner_id, subscribeInstantOffersForRide]);

  // Real incoming captain offers merged 1-per-captain from API booking.offers + live Firestore subcollection
  const realPendingOffers = useMemo(() => {
    const deduped: any[] = [];
    const normPhone = (raw?: string | null) => {
      const digits = String(raw || '').replace(/\D+/g, '');
      return digits.length >= 7 ? digits.slice(-10) : '';
    };
    const normName = (raw?: string | null) => String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const isGeneric = (n: string) => !n || n === 'pro captain' || n === 'pro partner';

    const upsertOffer = (o: any) => {
      if (!o || o.status !== 'pending' || o.sender_role === 'passenger') return;
      const oPid = String(o.partner_id || '').trim();
      const oPhone = normPhone(o.partner_phone);
      const oName = normName(o.partner_name);
      const existingIdx = deduped.findIndex((item) => {
        if (oPid && String(item.partner_id || '').trim() === oPid) return true;
        const iPhone = normPhone(item.partner_phone);
        if (oPhone && iPhone && oPhone === iPhone) return true;
        const iName = normName(item.partner_name);
        return !isGeneric(oName) && !isGeneric(iName) && oName === iName;
      });
      if (existingIdx !== -1) {
        deduped[existingIdx] = { ...deduped[existingIdx], ...o };
      } else {
        deduped.push(o);
      }
    };

    const rawOffers = Array.isArray(activeBooking?.offers) ? activeBooking.offers : [];
    for (const o of rawOffers) upsertOffer(o);
    for (const co of cloudPendingOffers) upsertOffer(co);
    return deduped;
  }, [activeBooking?.offers, cloudPendingOffers]);

  const pendingFindDriverRef = useRef(false);
  const findDriverFnRef = useRef<(() => Promise<void>) | null>(null);

  // Create Instant Booking & enter InDrive searching mode
  const handleFindDriver = async () => {
    if (!pickup || !dropoff) {
      toast.warning(tr(lang, 'Please select pickup and drop-off locations.', 'براہ کرم پِک اپ اور ڈراپ آف مقام منتخب کریں۔'));
      return;
    }
    if (isAuthenticated === false && onRequireAuth) {
      pendingFindDriverRef.current = true;
      onRequireAuth();
      return;
    }
    const pickupLbl = pickup.label || 'Pickup Pin';
    const dropoffLbl = dropoff.label || 'Dropoff Pin';
    const codeSuffix = String(Date.now()).slice(-6);
    const storageUid = firebaseUser?.uid || passengerId || 'passenger';

    const newBooking: Booking = {
      id: `BK-IND-${codeSuffix}`,
      invoice_number: `INV-IND-${codeSuffix}`,
      passenger_id: storageUid,
      passenger_name: passengerName,
      passenger_phone: passengerPhone || undefined,
      partner_id: null,
      booking_mode: 'go_now',
      service_type: 'pick_and_drop',
      status: 'searching',
      pickup_address: pickupLbl,
      pickup_lat: pickup.lat,
      pickup_lng: pickup.lng,
      dropoff_address: dropoffLbl,
      dropoff_lat: dropoff.lat,
      dropoff_lng: dropoff.lng,
      distance_km: route?.distanceKm || 5.0,
      duration_min: route?.durationMin || 15,
      vehicle_category_id: selectedVehicle?.id || 'fleet-economy',
      vehicle_category_name: selectedVehicle?.name || 'Economy',
      seats_requested: 1,
      pickup_date: new Date().toISOString().slice(0, 10),
      pickup_time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      expected_dropoff_date: new Date().toISOString().slice(0, 10),
      expected_dropoff_time: '',
      actual_dropoff_time: null,
      return_journey: 0,
      package_id: null,
      schedule_days: [],
      notes: '',
      proposed_fare_pkr: offeredFare,
      agreed_fare_pkr: offeredFare,
      total_bill_pkr: offeredFare,
      amount_paid_pkr: 0,
      ...(() => {
        const pct = resolveInstantVehicleCommissionPct(selectedVehicle, config);
        const commPkr = Math.round((offeredFare * pct) / 100);
        return {
          commission_pkr: commPkr,
          commission_pct: pct,
          driver_payout_pkr: Math.max(0, offeredFare - commPkr),
        };
      })(),
      base_fare_pkr: getGoNowMinFareFloor(selectedVehicle),
      rate_per_km_pkr: getGoNowRatePerKm(selectedVehicle, route?.distanceKm || 5.0),
      payment_status: 'UNPAID',
      created_at: new Date().toISOString(),
    };

    let resolvedBooking: Booking = newBooking;
    let apiSucceeded = false;
    let passengerTk = getRoleToken('passenger');
    if (!isExpressBackendKnownOffline() && (!passengerTk || isLocalOnlySessionToken(passengerTk)) && firebaseUser) {
      passengerTk = (await refreshSessionTokenFromFirebase('passenger').catch(() => null)) || passengerTk;
    }
    if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
      try {
        const apiRes = await apiRequest<{ booking?: Booking }>('/api/passenger/bookings', {
          method: 'POST',
          role: 'passenger',
          body: {
            passengerName,
            bookingMode: 'go_now',
            serviceType: 'pick_and_drop',
            pickupAddress: pickupLbl,
            pickupLat: pickup.lat,
            pickupLng: pickup.lng,
            dropoffAddress: dropoffLbl,
            dropoffLat: dropoff.lat,
            dropoffLng: dropoff.lng,
            distanceKm: route?.distanceKm || 5.0,
            durationMin: route?.durationMin || 15,
            vehicleCategoryId: selectedVehicle?.id || 'fleet-economy',
            seatsRequested: 1,
            pickupDate: new Date().toISOString().slice(0, 10),
            pickupTime: 'Now',
            expectedDropoffDate: new Date().toISOString().slice(0, 10),
            expectedDropoffTime: 'Soon',
            returnJourney: false,
            proposedFarePkr: offeredFare,
          },
        });
        if (apiRes?.booking?.id) {
          resolvedBooking = apiRes.booking;
          apiSucceeded = true;
        }
      } catch {
        // Offline / Vercel cloud-only fallback
      }
    }

    if (storageUid) {
      try {
        const uKey = `pr_local_bookings_passenger_${storageUid}`;
        const existingRaw = localStorage.getItem(uKey);
        const existing = existingRaw ? (JSON.parse(existingRaw) as Booking[]) : [];
        const next = [resolvedBooking, ...(Array.isArray(existing) ? existing.filter((b) => b.id !== resolvedBooking.id) : [])];
        localStorage.setItem(uKey, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
    }

    let cloudPublish: { ok: boolean; reason?: 'unauthenticated' | 'unverified_email' | 'firestore_error'; errorMessage?: string } = { ok: false };
    try {
      if (!firebaseUser) {
        await ensureFirebaseCloudSession('passenger', 'Islamabad', lang).catch(() => null);
      }
      cloudPublish = await publishAvailableRide(resolvedBooking);
    } catch {
      cloudPublish = { ok: false };
    }

    if (!apiSucceeded) {
      const fbDispatchToken = firebaseUser
        ? await firebaseUser.getIdToken().catch(() => undefined)
        : undefined;
      void apiRequest('/api/push/dispatch-ride', {
        method: 'POST',
        role: 'passenger',
        body: {
          ...resolvedBooking,
          ...(fbDispatchToken ? { firebaseIdToken: fbDispatchToken } : {}),
        },
      }).catch(() => {});
    }

    setActiveBooking(resolvedBooking);
    onBookingCreated?.(resolvedBooking);
    setInstantStep('searching');
    if (cloudPublish.ok || apiSucceeded) {
      toast.success(
        tr(lang, 'Instant ride broadcasted live to nearby Pro Partners!', 'انسٹنٹ رائیڈ قریبی پرو پارٹنرز کو لائیو بھیج دی گئی!')
      );
    } else if (cloudPublish.reason === 'unverified_email') {
      toast.warning(
        tr(
          lang,
          'Ride saved locally. Sign in with Google or verify your email so nearby drivers receive the call live.',
          'رائیڈ محفوظ ہو گئی، لیکن دوسرے موبائل پر ڈرائیور کو کال بھیجنے کے لیے Google لاگ اِن یا ای میل تصدیق ضروری ہے۔'
        )
      );
    } else if (cloudPublish.reason === 'firestore_error') {
      console.warn('[PRO RIDER AI] Live dispatch retry needed:', cloudPublish.errorMessage);
      toast.warning(
        tr(
          lang,
          'Ride saved! Check your internet connection so all nearby drivers receive it live.',
          'رائیڈ محفوظ ہو گئی! قریبی تمام ڈرائیورز تک لائیو بھیجنے کے لیے انٹرنیٹ کنکشن چیک کریں۔'
        )
      );
    } else {
      toast.warning(
        tr(
          lang,
          'Ride saved locally. Please sign in with Google to broadcast live to nearby drivers.',
          'رائیڈ محفوظ ہو گئی۔ دوسرے موبائل پر ڈرائیورز کو لائیو کال بھیجنے کے لیے Google سے لاگ اِن کریں۔'
        )
      );
    }
    await onRefreshBookings();
  };

  findDriverFnRef.current = handleFindDriver;

  instantAiActionRef.current = (detail: AiUiActionDetail) => {
    if (detail.action === 'confirm_booking_now' || detail.action === 'open_review_modal') {
      if (pickup && dropoff) {
        if (detail.action === 'confirm_booking_now') {
          void findDriverFnRef.current?.();
        } else {
          setInstantStep('fare_offer');
        }
      }
    } else if (detail.action === 'select_vehicle') {
      const matched = detail.vehicleCategoryId
        ? vehiclesList.find((v) => v.id === detail.vehicleCategoryId)
        : matchFleetCategory(vehiclesList, detail.vehiclePreference || 'economy');
      if (matched) setSelectedVehicleId(matched.id);
    } else if (detail.action === 'set_offer_fare' && Number(detail.farePkr) > 0) {
      setOfferedFare(
        Math.min(maxInstantFare, Math.max(minInstantFare, Math.round(Number(detail.farePkr))))
      );
    } else if (detail.action === 'open_cancel_modal' && activeBooking) {
      setCancelModalOpen(true);
    }
  };

  useEffect(() => {
    if (isAuthenticated && pendingFindDriverRef.current) {
      pendingFindDriverRef.current = false;
      void findDriverFnRef.current?.();
    }
  }, [isAuthenticated]);

  // Accept a real captain offer (works on both Express backend and Vercel + Firebase cloud)
  const handleAcceptDriverOffer = async (offer: any) => {
    if (!activeBooking || !offer?.id) return;
    setOfferBusyId(offer.id);
    const partnerId = String(offer.partner_id || offer.id);
    const agreedFare = Number(offer.amount_pkr || activeBooking.proposed_fare_pkr);
    const finalizeAcceptedOffer = async () => {
      const updated: Booking = {
        ...activeBooking,
        partner_id: partnerId,
        partner_name: offer.partner_name || tr(lang, 'Pro Partner', 'پرو پارٹنر'),
        partner_phone: offer.partner_phone || activeBooking.partner_phone,
        partner_vehicle_name: offer.partner_vehicle_name || activeBooking.vehicle_category_name,
        partner_vehicle_number: offer.partner_vehicle_number || '',
        partner_selfie_url: offer.partner_selfie_url || offer.partner_avatar_url || activeBooking.partner_selfie_url,
        agreed_fare_pkr: agreedFare,
        total_bill_pkr: agreedFare,
        status: 'confirmed',
      };
      setActiveBooking(updated);
      setInstantStep('active');
      toast.success(
        tr(
          lang,
          `Accepted ${updated.partner_name}'s offer! Captain is on the way.`,
          `${updated.partner_name} کی آفر قبول کر لی گئی ہے! کیپٹن آ رہا ہے۔`
        )
      );
      onBookingCreated?.(updated);
      await onRefreshBookings();
    };
    const acceptViaCloud = async () =>
      acceptInstantOfferInFirestore(activeBooking.id, {
        partnerId,
        partnerName: offer.partner_name || 'Pro Partner',
        partnerPhone: offer.partner_phone || '',
        partnerVehicleName: offer.partner_vehicle_name || activeBooking.vehicle_category_name || '',
        partnerVehicleNumber: offer.partner_vehicle_number || '',
        partnerSelfieUrl: offer.partner_selfie_url || offer.partner_avatar_url || '',
        amountPkr: agreedFare,
      });

    try {
      const passengerTk = getRoleToken('passenger');
      if (isLocalOnlySessionToken(passengerTk)) {
        const ok = await acceptViaCloud().catch(() => false);
        if (ok) {
          await finalizeAcceptedOffer();
          return;
        }
        if (isExpressBackendKnownOffline()) {
          void onRefreshBookings();
          toast.error(
            tr(
              lang,
              'Could not confirm this offer right now. Please refresh and try again.',
              'اس وقت یہ آفر کنفرم نہیں ہو سکی۔ براہِ کرم ریفریش کر کے دوبارہ کوشش کریں۔'
            )
          );
          return;
        }
      }
      await apiRequest(`/api/passenger/bookings/${activeBooking.id}/accept-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId: offer.id, partnerId },
      });
      await acceptViaCloud().catch(() => false);
      await finalizeAcceptedOffer();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err) || isSessionRejectedError(err)) {
        const ok = await acceptViaCloud().catch(() => false);
        if (ok) {
          await finalizeAcceptedOffer();
          return;
        }
      }
      const rawMsg = String(err?.message || '').trim();
      const isRawJson = rawMsg.startsWith('{') && rawMsg.endsWith('}');
      void onRefreshBookings();
      toast.error(
        !isRawJson && rawMsg
          ? rawMsg
          : tr(
              lang,
              'Could not accept offer. Please refresh and try again.',
              'آفر قبول نہیں ہو سکی، براہِ کرم ریفریش کر کے دوبارہ کوشش کریں۔'
            )
      );
    } finally {
      setOfferBusyId(null);
    }
  };

  // Decline a real captain offer (works on both Express backend and Vercel + Firebase cloud)
  const handleDeclineDriverOffer = async (offerId: string) => {
    if (!activeBooking || !offerId) return;
    setOfferBusyId(offerId);
    const matched = realPendingOffers.find((o: any) => o.id === offerId || o.partner_id === offerId);
    const partnerId = String(matched?.partner_id || offerId);
    try {
      const passengerTk = getRoleToken('passenger');
      if (!isLocalOnlySessionToken(passengerTk)) {
        await apiRequest(`/api/passenger/bookings/${activeBooking.id}/reject-offer`, {
          method: 'POST',
          role: 'passenger',
          body: { offerId },
        }).catch(() => {});
      }
      await rejectInstantOfferInFirestore(activeBooking.id, partnerId).catch(() => false);
      setCloudPendingOffers((prev) => prev.filter((o) => o.id !== offerId && o.partner_id !== partnerId));
      toast.info(tr(lang, 'Offer declined.', 'آفر مسترد کر دی گئی۔'));
      await onRefreshBookings();
    } catch {
      // ignore
    } finally {
      setOfferBusyId(null);
    }
  };

  const handleCancelActiveBooking = async (reasonCode?: string, reasonText?: string) => {
    if (!activeBooking || cancellingRide) return;
    setCancellingRide(true);
    const bookingSnapshot = activeBooking;
    const bookingIdToCancel = bookingSnapshot.id;

    // 1. Immediately persist durable tombstone + notify PassengerApp + clear UI in <30ms
    markBookingCancelledLocally(bookingSnapshot, {
      reasonCode: reasonCode || '',
      reasonText: reasonText || '',
      dispatchEvent: true,
    });
    setCancelModalOpen(false);
    setActiveBooking(null);
    setDropoff(null);
    setRoute(null);
    setInstantStep('pickup_select');

    try {
      const cloudCancelPromise = cancelAvailableRideInFirestore(bookingIdToCancel).catch(() => false);
      let penaltyPkr = 0;
      let passengerTk = getRoleToken('passenger');
      if (!isExpressBackendKnownOffline() && (!passengerTk || isLocalOnlySessionToken(passengerTk)) && firebaseUser) {
        passengerTk = (await refreshSessionTokenFromFirebase('passenger').catch(() => null)) || passengerTk;
      }
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
        try {
          const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
            `/api/passenger/bookings/${bookingIdToCancel}/cancel`,
            {
              method: 'POST',
              role: 'passenger',
              body: { reasonCode, reasonText },
              timeoutMs: 3000,
            }
          );
          penaltyPkr = Number(res?.penaltyPkr || 0);
        } catch {
          // Backend offline or booking is cloud-only — Firestore cancellation handles sync
        }
      }
      await cloudCancelPromise;
      if (penaltyPkr > 0) {
        markBookingCancelledLocally(bookingSnapshot, {
          reasonCode: reasonCode || '',
          reasonText: reasonText || '',
          penaltyPkr,
          dispatchEvent: false,
        });
        toast.warning(
          tr(
            lang,
            `Ride cancelled. Rs. ${penaltyPkr} cancellation penalty applied.`,
            `رائیڈ منسوخ ہو گئی۔ آپ کو ${penaltyPkr} روپے کی پینلٹی پڑی ہے۔`
          )
        );
      } else {
        toast.info(tr(lang, 'Ride cancelled cleanly.', 'رائیڈ منسوخ کر دی گئی۔'));
      }
      void onRefreshBookings();
    } finally {
      setCancellingRide(false);
    }
  };

  return (
    <div className={`flex-1 flex flex-col w-full h-full relative ${isDark ? 'bg-ds-obsidian-deep text-white' : 'bg-ds-surface-warm text-ds-text'}`}>
      {/* TOP HEADER BAR */}
      <div className={`px-4 py-3 border-b flex items-center justify-between gap-3 z-30 shrink-0 ${
        isDark ? 'bg-ds-obsidian border-ds-gold/30 text-white' : 'bg-white border-ds-border-warm text-ds-text'
      }`}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (instantStep === 'dropoff_select') setInstantStep('pickup_select');
              else if (instantStep === 'fare_offer') setInstantStep('dropoff_select');
              else onBackToServices();
            }}
            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
              isDark ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold' : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-ds-gold-bright fill-ds-gold-bright" />
              <span className="font-display font-extrabold text-sm sm:text-base tracking-wide text-ds-gold-bright">
                {tr(lang, 'INDRAIVE INSTANT BOOKING', 'انڈرائیو انسٹنٹ بکنگ')}
              </span>
            </div>
            <p className="text-ds-micro text-zinc-400">
              {instantStep === 'pickup_select' && tr(lang, 'Step 1: Set pickup location', 'مرحلہ 1: پِک اپ مقام طے کریں')}
              {instantStep === 'dropoff_select' && tr(lang, 'Step 2: Set drop-off location', 'مرحلہ 2: منزل کا مقام طے کریں')}
              {instantStep === 'fare_offer' && tr(lang, 'Step 3: Offer your fare', 'مرحلہ 3: اپنا کرایہ آفر کریں')}
              {instantStep === 'searching' && tr(lang, 'Step 4: Live driver radar & bidding', 'مرحلہ 4: لائیو ڈرائیور ریڈار اور بڈنگ')}
              {instantStep === 'active' && tr(lang, 'Active Trip in Progress', 'جاری سفر')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onGoToBookings('pending')}
          className="px-3 py-1.5 rounded-xl bg-ds-gold-bright text-ds-text text-xs font-bold shadow-xs"
        >
          {tr(lang, 'Bookings', 'بُکنگز')}
        </button>
      </div>

      {/* FULL-SCREEN MAP & IN-DRIVE INTERACTIVE BOTTOM SHEET */}
      <div className="relative flex-1 flex flex-col min-h-[26.25rem]">
        <div className="absolute inset-0">
          <StreetMap
            center={
              instantStep === 'dropoff_select' && dropoff
                ? [dropoff.lat, dropoff.lng]
                : pickup
                ? [pickup.lat, pickup.lng]
                : [33.664963, 73.087013]
            }
            zoom={15}
            pickup={pickup}
            dropoff={dropoff}
            route={route}
            fitPadding={
              instantStep === 'fare_offer' || instantStep === 'searching' || instantStep === 'active'
                ? {
                    top: 64,
                    bottom: Math.round((typeof window !== 'undefined' ? window.innerHeight : 760) * 0.42),
                    left: 28,
                    right: 28,
                  }
                : null
            }
            searchingRadarPickup={
              instantStep === 'searching' && pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)
                ? { lat: pickup.lat, lng: pickup.lng }
                : null
            }
            showDemandLayer={instantStep === 'searching'}
            centerPinMode={instantStep === 'pickup_select' || instantStep === 'dropoff_select'}
            hideMarkers={false}
            partnerMarkers={instantStep === 'active' ? [] : instantPartnerMarkers}
            partnerDisplayMode={instantStep === 'fare_offer' || instantStep === 'dropoff_select' ? 'public_category' : 'public_minimal'}
            fullBleed
            controlsLayout={instantStep === 'pickup_select' || instantStep === 'dropoff_select' ? 'compact-picker' : 'default'}
            heightClass="h-full"
            passengerLive={
              instantStep === 'active' &&
              activeBooking &&
              !['completed', 'cancelled'].includes(activeBooking.status) &&
              passengerLiveLocation
                ? { ...passengerLiveLocation, label: tr(lang, 'You', 'آپ') }
                : activeBooking?.passenger_lat_live && activeBooking?.passenger_lng_live
                ? {
                    lat: Number(activeBooking.passenger_lat_live),
                    lng: Number(activeBooking.passenger_lng_live),
                    label: tr(lang, 'You', 'آپ'),
                  }
                : null
            }
            fitFocusMode={
              instantStep === 'active' &&
              activeBooking &&
              !['completed', 'cancelled'].includes(activeBooking.status)
                ? 'passenger_driver'
                : 'route'
            }
            liveRouteTarget={
              instantStep === 'active' &&
              activeBooking &&
              !['completed', 'cancelled'].includes(activeBooking.status)
                ? activeBooking.status === 'started'
                  ? 'dropoff'
                  : 'pickup'
                : null
            }
            livePartner={(() => {
              if (
                instantStep !== 'active' ||
                !activeBooking ||
                ['completed', 'cancelled'].includes(activeBooking.status)
              ) {
                return null;
              }
              const validLive =
                (activeBooking.id
                  ? extractValidGpsCoord(
                      livePartnerLocations[activeBooking.id]?.lat,
                      livePartnerLocations[activeBooking.id]?.lng
                    )
                  : null) ||
                (activeBooking.partner_id
                  ? extractValidGpsCoord(
                      livePartnerLocations[activeBooking.partner_id]?.lat,
                      livePartnerLocations[activeBooking.partner_id]?.lng
                    )
                  : null) ||
                extractValidGpsCoord(activeBooking.partner_lat, activeBooking.partner_lng);
              return validLive
                ? {
                    ...validLive,
                    label: activeBooking.partner_name || 'Captain',
                    vehicleCategoryId: activeBooking.vehicle_category_id,
                    vehicle: activeBooking.partner_vehicle_name || activeBooking.vehicle_category_name,
                  }
                : null;
            })()}
            onCenterChange={(lat, lng) => {
              if (instantStep === 'pickup_select') handleMapCenterChange('pickup', lat, lng);
              else if (instantStep === 'dropoff_select') handleMapCenterChange('dropoff', lat, lng);
            }}
            onMoveStateChange={(moving) => setIsMapPinMoving(moving)}
            onLocateUser={(lat, lng) => {
              if (instantStep === 'pickup_select') handleMapCenterChange('pickup', lat, lng);
              else if (instantStep === 'dropoff_select') handleMapCenterChange('dropoff', lat, lng);
            }}
          />
        </div>

        {/* Compact, Stylish, Strictly Stationary Center Pin */}
        {(instantStep === 'pickup_select' || instantStep === 'dropoff_select') && (
          <StationaryMapPin
            variant={instantStep === 'pickup_select' ? 'pickup' : 'dropoff'}
            glyph={instantStep === 'pickup_select' ? 'A' : 'B'}
          />
        )}

        {/* Top Floating Helper Badge */}
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1 rounded-full bg-ds-obsidian/85 text-white text-xs font-semibold shadow backdrop-blur whitespace-nowrap">
          {instantStep === 'pickup_select' && tr(lang, 'Move map to place Pickup Pin (A)', 'پِک اپ پن (A) لگانے کے لیے نقشہ گھمائیں')}
          {instantStep === 'dropoff_select' && tr(lang, 'Move map to place Drop-off Pin (B)', 'منزل کا پن (B) لگانے کے لیے نقشہ گھمائیں')}
          {instantStep === 'fare_offer' && tr(lang, 'Review route & offer your desired fare', 'روٹ چیک کریں اور اپنا من پسند کرایہ آفر کریں')}
          {instantStep === 'searching' && tr(lang, 'Searching nearby Pro Partners...', 'قریبی پرو پارٹنرز کو تلاش کیا جا رہا ہے...')}
          {instantStep === 'active' && tr(lang, 'Ride confirmed & on the way!', 'رائیڈ کنفرم ہو گئی ہے!')}
        </div>

        {/* BOTTOM SHEET: SLIM IN-DRIVE STYLE WORKFLOW (KEEPS UPPER MAP CLEAR) */}
        <div className="absolute bottom-0 inset-x-0 z-30 p-2.5 sm:p-4">
          <div className="rounded-ds-3xl border border-ds-border bg-ds-surface/96 text-ds-text shadow-2xl p-3 sm:p-4 space-y-2.5 max-h-[45dvh] overflow-y-auto overscroll-contain backdrop-blur-md">
            {/* 1. PICKUP SELECT STEP */}
            {instantStep === 'pickup_select' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="w-7 h-7 rounded-full bg-ds-gold text-ds-ink font-mono font-bold text-ds-xs flex items-center justify-center">
                      A
                    </span>
                    <span className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-gold">
                      {tr(lang, 'Pickup Location', 'پِک اپ کا مقام')}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <LocationAutocomplete
                      compactBar
                      placeholder={tr(lang, 'Search pickup area...', 'پِک اپ مقام تلاش کریں...')}
                      value={pickup}
                      pinColor="green"
                      onSelect={(pt) => pt && setPickup(pt)}
                    />
                  </div>
                </div>
                <div className="p-3.5 rounded-ds-2xl border border-ds-border bg-ds-surface-alt text-ds-xs font-semibold text-ds-text flex items-center justify-between gap-2">
                  <span className="truncate">{pickup?.label || 'Faizabad Interchange'}</span>
                  <span className="font-mono text-ds-2xs font-bold text-ds-gold-deep dark:text-ds-gold-bright shrink-0">
                    GPS Ready
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!pickup}
                  onClick={() => setInstantStep('dropoff_select')}
                  className="pr-no-3d pr-no-recolor pr-on-accent w-full min-h-ds-cta px-5 py-3 rounded-ds-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink border border-ds-gold-deep/40 font-extrabold text-ds-sm sm:text-ds-base shadow-sm transition-colors active:scale-[0.98] disabled:opacity-55"
                >
                  {tr(lang, 'Confirm Pickup & Set Destination →', 'پِک اپ کنفرم کریں اور منزل طے کریں →')}
                </button>
              </div>
            )}

            {/* 2. DROPOFF SELECT STEP */}
            {instantStep === 'dropoff_select' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="w-7 h-7 rounded-full bg-ds-danger text-white font-mono font-bold text-ds-xs flex items-center justify-center">
                      B
                    </span>
                    <span className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-danger">
                      {tr(lang, 'Drop-off Location', 'منزل کا مقام')}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <LocationAutocomplete
                      compactBar
                      placeholder={tr(lang, 'Search drop-off destination...', 'منزل تلاش کریں...')}
                      value={dropoff}
                      pinColor="red"
                      onSelect={(pt) => pt && setDropoff(pt)}
                    />
                  </div>
                </div>
                <div className="p-3.5 rounded-ds-2xl border border-ds-border bg-ds-surface-alt text-ds-xs font-semibold text-ds-text flex items-center justify-between gap-2">
                  <span className="truncate">
                    {dropoff?.label || tr(lang, 'Tap map or search destination', 'نقشے پر منزل منتخب کریں')}
                  </span>
                  <span className="font-mono text-ds-2xs font-bold text-ds-danger shrink-0 tabular-nums">
                    {route ? `${route.distanceKm} km` : '-- km'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setInstantStep('pickup_select')}
                    className="pr-no-3d min-h-ds-cta px-4 py-3 rounded-ds-xl border border-ds-border-strong bg-ds-surface-alt hover:bg-ds-surface-warm text-ds-text font-bold text-ds-xs sm:text-ds-sm transition-colors"
                  >
                    {tr(lang, '← Back to Pickup', '← پِک اپ پر واپس')}
                  </button>
                  <button
                    type="button"
                    disabled={!dropoff}
                    onClick={() => setInstantStep('fare_offer')}
                    className="pr-no-3d pr-no-recolor min-h-ds-cta px-4 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white border border-blue-700/60 font-extrabold text-ds-xs sm:text-ds-sm shadow-sm transition-colors active:scale-[0.98] disabled:opacity-55"
                  >
                    {tr(lang, 'Confirm Route & Fare →', 'روٹ اور کرایہ کنفرم کریں →')}
                  </button>
                </div>
              </div>
            )}

            {/* 3. FARE OFFER STEP (Vehicle Selector + Single Cohesive Final Fare Card) */}
            {instantStep === 'fare_offer' && (
              <div className="space-y-4">
                {/* Vehicle Class Selector (Clean tiles without embedded prices) */}
                <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {vehiclesList.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVehicleId(v.id)}
                      className={`pr-no-3d min-h-ds-touch-sm px-3.5 py-2 rounded-ds-xl text-ds-xs font-bold border-2 shrink-0 transition-colors ${
                        selectedVehicleId === v.id
                          ? 'bg-ds-surface-gold text-ds-text border-ds-gold'
                          : 'bg-ds-surface-alt text-ds-text-muted border-ds-border hover:border-ds-border-strong'
                      }`}
                    >
                      {v.name}
                    </button>
                  ))}
                </div>

                {/* Single Clean Cohesive Fare Summary & Offer Card */}
                <div className="rounded-ds-2xl border border-ds-border bg-ds-surface-alt overflow-hidden divide-y divide-ds-border">
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <span className="block text-ds-2xs font-bold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Route Distance', 'سفر کا فاصلہ')}
                      </span>
                      <p className="font-mono font-bold text-ds-sm text-ds-text tabular-nums mt-0.5">
                        {route?.distanceKm || 5.0} km · ~{route?.durationMin || 15} min
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-ds-2xs font-bold uppercase tracking-wider text-ds-text-muted">
                        {tr(lang, 'Recommended Fare', 'تجویز کردہ کرایہ')}
                      </span>
                      <p className="font-mono font-extrabold text-ds-sm text-ds-gold-deep dark:text-ds-gold-bright tabular-nums mt-0.5">
                        Rs {recommendedFare.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 bg-ds-surface text-center space-y-2.5">
                    <span className="text-ds-micro font-extrabold uppercase tracking-wider text-ds-text-muted block">
                      {tr(lang, 'Propose Your Fare (PKR)', 'اپنی مرضی کا کرایہ آفر کریں (روپے)')}
                    </span>
                    <div className="flex items-center justify-center gap-4">
                      <button
                        type="button"
                        disabled={offeredFare <= minInstantFare}
                        onClick={() => setOfferedFare((f) => Math.max(minInstantFare, f - 50))}
                        aria-label="Decrease fare"
                        className="pr-no-3d w-11 h-11 rounded-ds-xl bg-ds-surface-alt text-ds-text border border-ds-border-strong hover:border-ds-gold flex items-center justify-center font-bold disabled:opacity-40 transition-colors"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="font-display text-ds-2xl sm:text-ds-3xl font-black text-ds-gold-deep dark:text-ds-gold-bright tabular-nums min-w-[7.5rem]">
                        Rs {offeredFare.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        disabled={offeredFare >= maxInstantFare}
                        onClick={() => setOfferedFare((f) => Math.min(maxInstantFare, f + 50))}
                        aria-label="Increase fare"
                        className="pr-no-3d w-11 h-11 rounded-ds-xl bg-ds-surface-alt text-ds-text border border-ds-border-strong hover:border-ds-gold flex items-center justify-center font-bold disabled:opacity-40 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-ds-2xs text-ds-text-muted">
                      {tr(lang, 'Drivers nearby will see your proposed fare instantly.', 'قریبی ڈرائیورز آپ کا آفر کردہ کرایہ فوراً دیکھ لیں گے۔')}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setInstantStep('dropoff_select')}
                    className="pr-no-3d min-h-ds-cta px-4 py-3 rounded-ds-xl border border-ds-border-strong bg-ds-surface-alt hover:bg-ds-surface-warm text-ds-text font-bold text-ds-xs sm:text-ds-sm transition-colors"
                  >
                    {tr(lang, '← Edit Route', '← روٹ تبدیل کریں')}
                  </button>
                  <button
                    type="button"
                    onClick={handleFindDriver}
                    className="pr-no-3d pr-no-recolor min-h-ds-cta px-4 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white border border-blue-700/60 font-extrabold text-ds-xs sm:text-ds-sm shadow-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                  >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'Find Driver Now', 'ڈرائیور تلاش کریں')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 4. SEARCHING & DRIVER BIDDING STEP (InDrive Exact Radar & Offers UI) */}
            {instantStep === 'searching' && (() => {
              const instantWindow = getInstantWindowInfo(activeBooking, lang, nowMs);
              return (
              <div className="pr-fade-scale space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
                      <span className="pr-radar-ring absolute inset-0 rounded-full border-2 border-ds-gold-bright/70" />
                      <span
                        className="pr-radar-ring absolute inset-0 rounded-full border border-ds-gold/50"
                        style={{ animationDelay: '550ms' }}
                      />
                      <div className="relative w-9 h-9 rounded-full bg-[#0D0D10] border border-ds-gold-bright flex items-center justify-center shadow-sm">
                        <Loader2 className="w-4 h-4 text-ds-gold-bright animate-spin" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display font-bold text-sm sm:text-base text-ds-gold-bright">
                          {tr(lang, 'Searching for Pro Partners...', 'پرو پارٹنرز کی تلاش جاری ہے...')}
                        </h3>
                        {instantWindow.active && (
                          <span className="font-mono text-ds-2xs font-bold text-ds-gold-bright tabular-nums">
                            · {instantWindow.label}
                          </span>
                        )}
                      </div>
                      <p className="text-ds-micro text-zinc-400">
                        {tr(lang, `Your offered fare: Rs ${offeredFare} · 5m live radar`, `آپ کا آفر کردہ کرایہ: Rs ${offeredFare} · 5 منٹ لائیو ریڈار`)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cancellingRide}
                    onClick={() => {
                      if (activeBooking) {
                        setCancelModalOpen(true);
                      } else {
                        setInstantStep('fare_offer');
                      }
                    }}
                    className="pr-tap px-3 py-1.5 rounded-xl border border-red-500/50 text-red-400 text-xs font-semibold hover:bg-red-500/10 shrink-0 disabled:opacity-50"
                  >
                    {tr(lang, 'Cancel Ride', 'منسوخ کریں')}
                  </button>
                </div>

                {instantWindow.active && (
                  <div className="w-full h-1.5 rounded-full bg-zinc-800/80 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-ds-gold to-ds-gold-bright transition-all duration-700"
                      style={{ width: `${Math.max(4, instantWindow.progressPct)}%` }}
                    />
                  </div>
                )}

                {/* Incoming Driver Bids / Offers List */}
                <div className="space-y-2.5 max-h-[17.5rem] overflow-y-auto pr-1">
                  <p className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
                    {tr(lang, 'Incoming Driver Offers & Bids', 'ڈرائیورز کی آنے والی آفرز')}
                  </p>

                  {realPendingOffers.length === 0 ? (
                    <div className={`pr-shimmer p-4 rounded-2xl border text-center space-y-2 ${
                      isDark ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-400' : 'bg-ds-surface-warm border-zinc-200 text-zinc-600'
                    }`}>
                      <p className="text-xs font-semibold">
                        {tr(
                          lang,
                          'Broadcasting live to nearby verified captains. Real captain offers will appear here instantly.',
                          'قریبی تصدیق شدہ کیپٹنز کو رائیڈ بھیج دی گئی ہے۔ کیپٹنز کی اصل آفرز یہاں فوراً ظاہر ہوں گی۔'
                        )}
                      </p>
                      <div className="w-6 h-6 border-2 border-ds-gold-bright border-t-transparent rounded-full animate-spin mx-auto" />
                    </div>
                  ) : (
                    realPendingOffers.map((offer: any, offerIdx: number) => {
                      const offerFare = Number(offer.amount_pkr || offeredFare);
                      const partnerName = offer.partner_name || tr(lang, 'Pro Partner', 'پرو پارٹنر');
                      const selfieUrl = offer.partner_selfie_url || offer.partner_avatar_url || '';
                      const vehName = offer.partner_vehicle_name || activeBooking?.vehicle_category_name || 'Verified Vehicle';
                      const vehPlate = offer.partner_vehicle_number || '';
                      const rating = Number(offer.partner_rating || 2.5).toFixed(1);
                      const busyOffer = offerBusyId === offer.id;
                      const staggerClass =
                        offerIdx === 0
                          ? 'pr-stagger-1'
                          : offerIdx === 1
                          ? 'pr-stagger-2'
                          : offerIdx === 2
                          ? 'pr-stagger-3'
                          : 'pr-stagger-4';
                      return (
                        <div
                          key={offer.id}
                          className={`pr-slide-up-sm ${staggerClass} p-3.5 rounded-2xl border-2 transition-colors flex items-center justify-between gap-3 ${
                            isDark
                              ? 'bg-ds-obsidian-elevated border-ds-gold/60 hover:border-ds-gold-bright'
                              : 'bg-white border-ds-gold/70 shadow-sm'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {selfieUrl ? (
                              <img
                                src={selfieUrl}
                                alt={partnerName}
                                className="w-12 h-12 rounded-full object-cover border-2 border-ds-gold-bright shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-ds-gold to-ds-gold-bright text-ds-text font-black text-base flex items-center justify-center border-2 border-ds-gold-bright shrink-0">
                                {partnerName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={`font-bold text-xs truncate ${isDark ? 'text-white' : 'text-ds-text'}`}>
                                  {partnerName}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-ds-2xs font-bold text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded">
                                  <Star className="w-3 h-3 fill-amber-500" /> {rating}
                                </span>
                              </div>
                              <p className="text-ds-micro text-zinc-400 truncate">
                                {vehName} {vehPlate ? <>· <span className="font-mono text-zinc-300">{vehPlate}</span></> : null}
                              </p>
                              {offer.message ? (
                                <p className="text-ds-2xs text-emerald-500 truncate mt-0.5">{offer.message}</p>
                              ) : null}
                            </div>
                          </div>

                          <div className="text-right shrink-0 flex flex-col items-end gap-1">
                            <span className="font-display font-black text-base text-ds-gold-bright block tabular-nums">
                              Rs {offerFare.toLocaleString()}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyOffer}
                                onClick={() => handleDeclineDriverOffer(offer.id)}
                                className={`px-2.5 py-1.5 rounded-xl border text-ds-micro font-bold disabled:opacity-50 ${
                                  isDark ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                                }`}
                              >
                                {tr(lang, 'Decline', 'رد')}
                              </button>
                              <button
                                type="button"
                                disabled={busyOffer}
                                onClick={() => handleAcceptDriverOffer(offer)}
                                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text font-extrabold text-xs shadow-xs hover:brightness-110 disabled:opacity-50"
                              >
                                {busyOffer ? tr(lang, 'Confirming...', 'تصدیق...') : tr(lang, 'ACCEPT', 'قبول کریں')}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
              );
            })()}

            {/* 5. ACTIVE TRIP CONFIRMED STEP */}
            {instantStep === 'active' && activeBooking && (() => {
              const isFinished = ['completed', 'cancelled'].includes(activeBooking.status);
              const liveLoc =
                (activeBooking.id
                  ? extractValidGpsCoord(
                      livePartnerLocations[activeBooking.id]?.lat,
                      livePartnerLocations[activeBooking.id]?.lng
                    )
                  : null) ||
                (activeBooking.partner_id
                  ? extractValidGpsCoord(
                      livePartnerLocations[activeBooking.partner_id]?.lat,
                      livePartnerLocations[activeBooking.partner_id]?.lng
                    )
                  : null) ||
                extractValidGpsCoord(activeBooking.partner_lat, activeBooking.partner_lng);
              const validTarget =
                activeBooking.status === 'started'
                  ? extractValidGpsCoord(activeBooking.dropoff_lat, activeBooking.dropoff_lng)
                  : extractValidGpsCoord(activeBooking.pickup_lat, activeBooking.pickup_lng);
              const distKm =
                liveLoc && validTarget
                  ? haversineKm(liveLoc.lat, liveLoc.lng, validTarget.lat, validTarget.lng)
                  : null;
              const etaMins = distKm !== null ? Math.max(1, Math.round((distKm / 35) * 60)) : null;
              const maskedCaptainContact = formatMaskedPhone(
                activeBooking.partner_masked_number || activeBooking.partner_phone,
                activeBooking.id
              );

              const handleTriggerSafetyShield = async () => {
                if (safetyChecking) return;
                setSafetyChecking(true);
                try {
                  const res = await apiRequest<{
                    status?: string;
                    actionRequired?: string;
                    recommendedResponse?: string;
                  }>('/api/ai/safety-monitor', {
                    method: 'POST',
                    role: 'passenger',
                    body: {
                      bookingId: activeBooking.id,
                      eventType: 'sos',
                      city: 'Islamabad / Rawalpindi',
                      lat: liveLoc?.lat ?? activeBooking.pickup_lat,
                      lng: liveLoc?.lng ?? activeBooking.pickup_lng,
                      notes: 'Passenger triggered live Safety Shield SOS check during active instant ride.',
                      lang,
                    },
                  });
                  const msg =
                    res?.recommendedResponse ||
                    res?.actionRequired ||
                    tr(lang, 'Safety Alert dispatched to Admin Command Center.', 'حفاظتی الرٹ ایڈمن کمانڈ سینٹر کو بھیج دیا گیا ہے۔');
                  setSafetyFeedback({ status: res?.status || 'warning', message: msg });
                  toast.warning(msg);
                } catch (err: any) {
                  toast.error(err?.message || tr(lang, 'Could not reach Safety Monitor.', 'سیفٹی مانیٹر سے رابطہ نہیں ہو سکا۔'));
                } finally {
                  setSafetyChecking(false);
                }
              };

              return (
                <div className="space-y-3.5">
                  {/* Status Banner */}
                  <div className="flex items-center justify-between border-b pb-3 border-zinc-700/50">
                    <div className="flex items-center gap-2.5">
                      {isFinished ? (
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 ${
                            activeBooking.status === 'completed' ? 'text-ds-gold-bright' : 'text-red-400'
                          }`}
                        />
                      ) : (
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                      )}
                      <div>
                        <h3
                          className={`font-display font-bold text-sm sm:text-base ${
                            activeBooking.status === 'completed'
                              ? 'text-ds-gold-bright'
                              : activeBooking.status === 'cancelled'
                              ? 'text-red-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {activeBooking.status === 'completed'
                            ? tr(lang, 'Trip Safely Completed!', 'سفر بخیر مکمل ہو گیا!')
                            : activeBooking.status === 'cancelled'
                            ? tr(lang, 'Ride Cancelled', 'رائیڈ منسوخ ہو گئی')
                            : activeBooking.status === 'started'
                            ? tr(lang, 'Trip In Progress', 'سفر جاری ہے')
                            : activeBooking.status === 'arrived'
                            ? tr(lang, 'Captain Arrived at Pickup!', 'کیپٹن پِک اپ مقام پر پہنچ گیا ہے!')
                            : tr(lang, 'Captain is On The Way!', 'کیپٹن آپ کی طرف آ رہا ہے!')}
                        </h3>
                        <p className="text-ds-micro text-zinc-400 font-mono">
                          {activeBooking.id} · <span className="text-ds-gold-bright font-bold">Rs. {Number(activeBooking.agreed_fare_pkr || activeBooking.proposed_fare_pkr).toLocaleString()}</span>
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 font-bold text-xs uppercase tracking-wider font-mono">
                      {activeBooking.status?.replaceAll('_', ' ')}
                    </span>
                  </div>

                  {/* Driver & Vehicle Details Card (Masked In-App Call & Chat/Voice) */}
                  <div className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    isDark ? 'bg-ds-obsidian-elevated border-zinc-700/60' : 'bg-ds-surface-warm border-zinc-200'
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-14 h-14 rounded-2xl bg-zinc-800 border-2 border-ds-gold overflow-hidden flex items-center justify-center text-white shrink-0 font-bold shadow-md">
                          {activeBooking.partner_selfie_url ? (
                            <img
                              src={activeBooking.partner_selfie_url}
                              alt={activeBooking.partner_name || 'Pro Captain'}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <User className="w-7 h-7 text-ds-gold-bright" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <h4 className={`font-display font-bold text-sm truncate ${isDark ? 'text-white' : 'text-ds-text'}`}>
                              {activeBooking.partner_name || 'Pro Captain'}
                            </h4>
                            <span className="text-xs text-ds-gold-bright inline-flex items-center gap-0.5 shrink-0">
                              <Star className="w-3 h-3 fill-current" /> {Number((activeBooking as any).partner_avg_rating || 2.5).toFixed(1)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`text-xs font-semibold truncate ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                              {activeBooking.partner_vehicle_name || activeBooking.vehicle_category_name || 'Toyota Corolla'}
                            </span>
                            {activeBooking.partner_vehicle_number && (
                              <span className="px-2 py-0.5 rounded-md bg-ds-obsidian text-ds-gold-bright border border-ds-gold/60 font-mono text-ds-micro font-black tracking-wider">
                                {activeBooking.partner_vehicle_number}
                              </span>
                            )}
                          </div>
                          <p className="text-ds-2xs font-mono text-emerald-500 font-bold flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            <span>{maskedCaptainContact}</span>
                          </p>
                          <p className="text-ds-micro text-emerald-400 font-bold">
                            {activeBooking.status === 'completed'
                              ? tr(lang, 'Thank you for riding with Pro Rider AI', 'پرو رائیڈر کے ساتھ سفر کرنے کا شکریہ')
                              : activeBooking.status === 'cancelled'
                              ? tr(lang, 'This ride was cancelled', 'یہ رائیڈ منسوخ کر دی گئی')
                              : etaMins !== null && distKm !== null
                              ? activeBooking.status === 'started'
                                ? `~${etaMins} min to destination (${distKm.toFixed(1)} km)`
                                : `~${etaMins} min to pickup (${distKm.toFixed(1)} km)`
                              : tr(lang, 'Captain GPS syncing...', 'کیپٹن لوکیشن کنیکٹ ہو رہی ہے...')}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">
                          {tr(lang, 'Fare', 'کرایہ')}
                        </span>
                        <span className="font-mono text-base font-black text-ds-gold-bright tabular-nums">
                          Rs. {Number(activeBooking.agreed_fare_pkr || activeBooking.proposed_fare_pkr).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {!isFinished && (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: activeBooking, tab: 'call' })}
                          className="py-2.5 px-2.5 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-700 hover:brightness-105 text-white font-extrabold text-ds-micro inline-flex items-center justify-center gap-1.5 border-b-2 border-emerald-900 shadow-sm active:scale-95 transition-all"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span className="truncate">{tr(lang, 'Masked Call', 'محفوظ کال')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: activeBooking, tab: 'chat' })}
                          className="py-2.5 px-2.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold text-ds-micro inline-flex items-center justify-center gap-1.5 border-b-2 border-amber-700/50 shadow-sm active:scale-95 transition-all"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span className="truncate">{tr(lang, 'Chat / Voice', 'چیٹ / وائس')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={safetyChecking}
                          onClick={() => void handleTriggerSafetyShield()}
                          className="py-2.5 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-ds-micro inline-flex items-center justify-center gap-1 border-b-2 border-rose-900 shadow-sm active:scale-95 transition-all disabled:opacity-60"
                        >
                          {safetyChecking ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          )}
                          <span className="truncate">{tr(lang, 'Safety SOS', 'سیفٹی SOS')}</span>
                        </button>
                      </div>
                    )}

                    {safetyFeedback && (
                      <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-ds-micro text-rose-200">
                        {safetyFeedback.message}
                      </div>
                    )}
                  </div>

                  {/* Clean Single-Line A -> B Route Strip */}
                  <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
                    isDark ? 'bg-ds-obsidian-soft border-zinc-800 text-white' : 'bg-white border-zinc-200 text-ds-text'
                  }`}>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="truncate flex-1">{activeBooking.pickup_address}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                    <span className="truncate flex-1 text-end">{activeBooking.dropoff_address}</span>
                  </div>

                  {/* Actions: Clean Share WhatsApp & View Active Bookings */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildBookingWhatsAppUrl(activeBooking, {
                          passengerName,
                          passengerPhone,
                          vehicleName: activeBooking.partner_vehicle_name || activeBooking.vehicle_category_name,
                        });
                        triggerExternalUrl(url);
                      }}
                      className="py-3 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-700 hover:brightness-105 text-white font-extrabold text-xs flex items-center justify-center gap-2 border-b-[3px] border-emerald-900 shadow-sm active:scale-[0.98] transition-all"
                    >
                      <Share2 className="w-4 h-4" />
                      {tr(lang, 'Share on WhatsApp', 'واٹس ایپ شیئر')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onGoToBookings('active')}
                      className="py-3 rounded-xl bg-ds-gold-bright hover:bg-ds-gold-soft text-ds-text font-black text-xs flex items-center justify-center gap-2 border-b-[3px] border-amber-700/50 shadow-sm active:scale-[0.98] transition-all"
                    >
                      {tr(lang, 'View My Rides', 'میری رائیڈز دیکھیں')}
                    </button>
                  </div>

                  {['confirmed', 'on_the_way', 'arrived'].includes(activeBooking.status) && (
                    <button
                      type="button"
                      disabled={cancellingRide}
                      onClick={() => setCancelModalOpen(true)}
                      className="w-full py-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 font-extrabold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}</span>
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>
      {completionRatingBooking && (
        <div className="fixed inset-0 z-[9995] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div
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
          </div>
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
      <CancellationReasonModal
        isOpen={Boolean(cancelModalOpen && activeBooking)}
        role="passenger"
        booking={activeBooking}
        config={config}
        lang={lang}
        busy={cancellingRide}
        onClose={() => setCancelModalOpen(false)}
        onConfirmCancel={async (reasonCode, reasonText) => {
          await handleCancelActiveBooking(reasonCode, reasonText);
        }}
      />
    </div>
  );
};
