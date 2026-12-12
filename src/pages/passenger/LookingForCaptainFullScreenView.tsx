import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  Clock,
  Compass,
  Crosshair,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Radio,
  RotateCcw,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { MapFocusTarget, StreetMap } from '../../components/StreetMap';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useToast } from '../../contexts/ToastContext';
import { tr, trService } from '../../i18n/translations';
import type { Booking, Language, MapPoint, RouteResult } from '../../types';
import { apiRequest } from '../../utils/api';
import { extractValidGpsCoord, isValidGpsCoord } from '../../utils/bookingExpiry';
import { getFleetCategoryShortLabel, normalizeFleetCategoryId } from '../../utils/fleetCategory';

interface NearbyDriver {
  id: string;
  name: string;
  lat: number;
  lng: number;
  vehicle?: string;
  vehicleCategoryId?: string;
  distanceKm?: number;
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface LookingForCaptainFullScreenViewProps {
  lang: Language;
  isDark: boolean;
  booking: Booking;
  pickup: MapPoint;
  dropoff: MapPoint;
  route: RouteResult | null;
  livePartnerLocations: Record<string, { lat: number; lng: number }>;
  onCancelBooking: () => Promise<void>;
  onBoostFare: (additionalPkr: number) => Promise<number | null>;
  onDismissOrBack: () => void;
  onRefreshBookings: () => Promise<void>;
}

const TOTAL_SEARCH_SECONDS = 90; // 1 minute 30 seconds

export const LookingForCaptainFullScreenView: React.FC<LookingForCaptainFullScreenViewProps> = ({
  lang,
  isDark,
  booking,
  pickup,
  dropoff,
  route,
  livePartnerLocations,
  onCancelBooking,
  onBoostFare,
  onDismissOrBack,
  onRefreshBookings,
}) => {
  const { onlinePartners } = useFirebase();
  const toast = useToast();
  const [partnerMarkers, setPartnerMarkers] = useState<NearbyDriver[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_SEARCH_SECONDS);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [currentFare, setCurrentFare] = useState(
    Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr || 500)
  );
  const [boosting, setBoosting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [offerBusyId, setOfferBusyId] = useState<string | null>(null);

  const pendingOffers = Array.isArray(booking.offers) ? booking.offers.filter((o: any) => o.status === 'pending') : [];

  const handleAcceptOffer = async (offerId: string) => {
    setOfferBusyId(offerId);
    try {
      await apiRequest(`/api/passenger/bookings/${booking.id}/accept-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId },
      });
      toast.success(tr(lang, 'Offer accepted! Your ride is confirmed.', 'آفر قبول کر لی گئی! رائیڈ کنفرم ہو گئی۔'));
      await onRefreshBookings();
    } catch (err: any) {
      toast.error(err.message || tr(lang, 'Could not accept offer.', 'آفر قبول نہیں ہو سکی۔'));
    } finally {
      setOfferBusyId(null);
    }
  };

  const handleRejectOffer = async (offerId: string) => {
    setOfferBusyId(offerId);
    try {
      await apiRequest(`/api/passenger/bookings/${booking.id}/reject-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId },
      });
      toast.info(tr(lang, 'Offer declined.', 'آفر مسترد کر دی گئی۔'));
      await onRefreshBookings();
    } catch {
      // ignore
    } finally {
      setOfferBusyId(null);
    }
  };

  // Dynamic Camera Scanning Cycle: Alternates between pickup focus (zoom 15) and full route view (zoom 12)
  const [cameraPhase, setCameraPhase] = useState<'pickup' | 'route'>('pickup');
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(() => ({
    lat: pickup.lat,
    lng: pickup.lng,
    zoom: 15,
    ts: Date.now(),
  }));

  const requestedCategory = React.useMemo(
    () => normalizeFleetCategoryId(booking.vehicle_category_id, booking.vehicle_category_name),
    [booking.vehicle_category_id, booking.vehicle_category_name]
  );
  const requestedCategoryLabel = React.useMemo(
    () => getFleetCategoryShortLabel(booking.vehicle_category_id, booking.vehicle_category_name, lang),
    [booking.vehicle_category_id, booking.vehicle_category_name, lang]
  );

  // Fetch real online drivers within geographic reach & matching vehicle family (No dummy or fake cars)
  const fetchNearbyDrivers = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng)) {
        q.set('lat', String(pickup.lat));
        q.set('lng', String(pickup.lng));
      }
      if (booking.vehicle_category_id) {
        q.set('vehicleCategoryId', booking.vehicle_category_id);
      }
      q.set('radiusKm', '30');
      const res = await apiRequest<{ drivers: NearbyDriver[] }>(`/api/drivers/nearby?${q.toString()}`);
      if (res && Array.isArray(res.drivers)) {
        setPartnerMarkers(res.drivers);
      }
    } catch {
      // Retain existing real drivers on transient network failure
    }
  }, [pickup.lat, pickup.lng, booking.vehicle_category_id]);

  // Initial and periodic polling of online drivers + fast booking-status check so driver acceptance transitions immediately
  useEffect(() => {
    void fetchNearbyDrivers();
    const interval = setInterval(fetchNearbyDrivers, 4000);
    return () => clearInterval(interval);
  }, [fetchNearbyDrivers]);

  useEffect(() => {
    const syncInterval = setInterval(() => {
      void onRefreshBookings();
    }, 3500);
    return () => clearInterval(syncInterval);
  }, [onRefreshBookings]);

  // Real-time WebSocket updates when any nearby partner moves
  useEffect(() => {
    const handleDriverLocation = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const validCoord = extractValidGpsCoord(detail?.lat, detail?.lng);
      if (!detail?.partnerId || !validCoord) return;
      const wsCatId = detail.vehicleCategoryId || detail.vehicle_category_id;
      const wsVehicle = detail.vehicle || detail.vehicleName || detail.vehicle_name;
      setPartnerMarkers((prev) => {
        const idx = prev.findIndex((p) => p.id === detail.partnerId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            lat: validCoord.lat,
            lng: validCoord.lng,
            ...(wsCatId ? { vehicleCategoryId: wsCatId } : {}),
            ...(wsVehicle ? { vehicle: wsVehicle } : {}),
          };
          return next;
        }
        return [
          ...prev,
          {
            id: detail.partnerId,
            name: detail.name || 'Pro Partner',
            lat: validCoord.lat,
            lng: validCoord.lng,
            vehicle: wsVehicle || 'Vehicle',
            vehicleCategoryId: wsCatId,
          },
        ];
      });
    };
    window.addEventListener('pr:live-driver-location', handleDriverLocation);
    return () => window.removeEventListener('pr:live-driver-location', handleDriverLocation);
  }, []);

  const mergedPartnerMarkers = React.useMemo(() => {
    const map = new Map<string, NearbyDriver>();
    for (const op of onlinePartners || []) {
      if (!op?.uid || !op.isOnline || op.isBusy) continue;
      const validCoord = extractValidGpsCoord(op.lat, op.lng);
      if (!validCoord) continue;
      map.set(op.uid, {
        id: op.uid,
        name: op.displayName || 'Pro Partner',
        lat: validCoord.lat,
        lng: validCoord.lng,
        vehicle: op.vehicleName || 'Vehicle',
        vehicleCategoryId: op.vehicleCategoryId,
      });
    }
    for (const pm of partnerMarkers) {
      if (pm?.id && isValidGpsCoord(pm.lat, pm.lng)) {
        const prev = map.get(pm.id);
        map.set(pm.id, {
          ...prev,
          ...pm,
          vehicle: pm.vehicle || prev?.vehicle,
          vehicleCategoryId: pm.vehicleCategoryId || prev?.vehicleCategoryId,
        });
      }
    }
    const hasValidPickup = isValidGpsCoord(pickup.lat, pickup.lng);
    return Array.from(map.values()).filter((pm) => {
      if (hasValidPickup && haversineDistanceKm(pickup.lat, pickup.lng, pm.lat, pm.lng) > 60) {
        return false;
      }
      if (requestedCategory) {
        return normalizeFleetCategoryId(pm.vehicleCategoryId, pm.vehicle) === requestedCategory;
      }
      return true;
    });
  }, [onlinePartners, partnerMarkers, requestedCategory, pickup.lat, pickup.lng]);

  // Sync latest booking fare if changed externally
  useEffect(() => {
    const updatedFare = Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr);
    if (updatedFare && updatedFare !== currentFare) {
      setCurrentFare(updatedFare);
    }
  }, [booking.agreed_fare_pkr, booking.proposed_fare_pkr]);

  // 90-second countdown timer
  useEffect(() => {
    if (secondsLeft <= 0) {
      setIsTimedOut(true);
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setIsTimedOut(true);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  // Dynamic Camera Scanning Cycle: Alternates camera between pickup radius and destination path
  useEffect(() => {
    const timer = setInterval(() => {
      setCameraPhase((prev) => {
        const next = prev === 'pickup' ? 'route' : 'pickup';
        if (next === 'pickup') {
          setFocusTarget({
            lat: pickup.lat,
            lng: pickup.lng,
            zoom: 15,
            ts: Date.now(),
          });
        } else if (dropoff) {
          const midLat = (pickup.lat + dropoff.lat) / 2;
          const midLng = (pickup.lng + dropoff.lng) / 2;
          setFocusTarget({
            lat: midLat,
            lng: midLng,
            zoom: 12,
            ts: Date.now(),
          });
        }
        return next;
      });
    }, 10000);
    return () => clearInterval(timer);
  }, [pickup.lat, pickup.lng, dropoff.lat, dropoff.lng]);

  const searchingPhrases = [
    tr(lang, 'Broadcasting instant request to nearby Pro Partners & Captains...', 'قریبی پرو پارٹنرز اور کیپٹن کو فوری درخواست بھیجی جا رہی ہے...'),
    tr(lang, 'Scanning 3.0 km radius around your pickup location...', 'آپ کے پِک اپ مقام کے گرد 3 کلومیٹر رینج میں تلاش جاری ہے...'),
    tr(lang, 'Waiting for nearest Captain to accept instant dispatch...', 'قریبی کیپٹن کی طرف سے قبول کرنے کا انتظار...'),
    tr(lang, 'Verifying vehicle availability & priority dispatch...', 'گاڑی کی دستیابی اور ترجیحی ڈسپیچ کی تصدیق...'),
  ];

  const currentPhrase = searchingPhrases[Math.floor((TOTAL_SEARCH_SECONDS - secondsLeft) / 4) % searchingPhrases.length];

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleBoost = async (addAmount: number) => {
    setBoosting(true);
    try {
      const updated = await onBoostFare(addAmount);
      if (updated) {
        setCurrentFare(updated);
        setSecondsLeft(TOTAL_SEARCH_SECONDS);
        setIsTimedOut(false);
      }
    } finally {
      setBoosting(false);
    }
  };

  const handleExecuteCancel = async () => {
    setCancelling(true);
    try {
      await onCancelBooking();
    } finally {
      setCancelling(false);
      setShowCancelModal(false);
    }
  };

  const progressPct = Math.max(0, Math.min(100, (secondsLeft / TOTAL_SEARCH_SECONDS) * 100));

  return (
    <div className="relative w-full h-[100dvh] md:h-screen overflow-hidden flex flex-col select-none">
      {/* 1. FULL-SCREEN INTERACTIVE STREET MAP */}
      <div className="absolute inset-0 w-full h-full z-0">
        <StreetMap
          pickup={{ label: booking.pickup_address || pickup.label, lat: pickup.lat, lng: pickup.lng }}
          dropoff={{ label: booking.dropoff_address || dropoff.label, lat: dropoff.lat, lng: dropoff.lng }}
          route={route}
          partnerMarkers={mergedPartnerMarkers}
          focusTarget={focusTarget}
          showDemandLayer={false}
          hideMapControls
          controlsLayout="compact-picker"
          fullBleed
          heightClass="h-full w-full"
        />
      </div>

      {/* 2. TOP FLOATING CONTROL BAR (CLEAN & MINIMAL) */}
      <header className="relative z-20 p-3 sm:p-5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            className={`w-10 h-10 rounded-lg backdrop-blur-md border flex items-center justify-center shadow-md hover:border-[#C89211] transition-colors ${
              isDark
                ? 'bg-[#0D0D10]/90 border-zinc-700 text-white'
                : 'bg-white/95 border-zinc-200 text-[#0D0D10]'
            }`}
            title={tr(lang, 'Cancel Booking', 'بُکنگ منسوخ کریں')}
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </button>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <div className={`px-3 py-2 rounded-lg backdrop-blur-md border text-xs font-bold shadow-md flex items-center gap-1.5 ${
            isDark
              ? 'bg-[#0D0D10]/90 border-zinc-800 text-zinc-200'
              : 'bg-white/95 border-zinc-200 text-[#0D0D10]'
          }`}>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
            </span>
            <span>
              {mergedPartnerMarkers.length > 0
                ? tr(
                    lang,
                    `${mergedPartnerMarkers.length} ${requestedCategoryLabel} Captain${mergedPartnerMarkers.length > 1 ? 's' : ''} Online`,
                    `${mergedPartnerMarkers.length} ${requestedCategoryLabel} کیپٹن آن لائن`
                  )
                : tr(lang, `Broadcasting (${requestedCategoryLabel})...`, `براڈکاسٹ جاری (${requestedCategoryLabel})`)}
            </span>
          </div>
        </div>
      </header>

      {/* 3. RADAR SCANNING RINGS IN CENTER (SUBTLE VISUAL OVERLAY) */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-10 overflow-hidden">
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            initial={{ scale: 0.7, opacity: 0.5 }}
            animate={{ scale: [1, 2.5], opacity: [0.5, 0] }}
            transition={{
              duration: 3,
              repeat: Infinity,
              ease: 'easeOut',
              delay: i * 0.9,
            }}
            className="absolute w-40 h-40 rounded-full border-2 border-[#C89211]/40"
          />
        ))}
      </div>

      {/* 4. BOTTOM WHITE/SLEEK INTERACTIVE SHEET */}
      <div className="relative z-20 mt-auto px-3 sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5 flex flex-col items-center">
        <div
          className={`w-full max-w-md max-h-[62dvh] min-h-0 overflow-y-auto rounded-2xl border shadow-2xl px-4 pt-2 pb-3.5 sm:px-5 sm:pb-4 space-y-2.5 transition-all ${
            isDark
              ? 'bg-[#121217]/95 border-zinc-800 text-white'
              : 'bg-white border-zinc-200 text-[#0D0D10]'
          }`}
        >
          {/* Slide / Expand Handle */}
          <button
            type="button"
            onClick={() => setDetailsExpanded((v) => !v)}
            aria-label={tr(lang, 'Toggle trip details', 'سفر کی تفصیلات دیکھیں')}
            className="w-full py-1 flex items-center justify-center group"
          >
            <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 group-hover:bg-[#C89211] transition-colors" />
          </button>

          {/* Compact Header Row: Timer + Searching Status + Fare */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative w-9 h-9 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] text-[#0D0D10] flex items-center justify-center font-black shadow-sm shrink-0">
                <Zap className="w-4 h-4 fill-[#0D0D10] animate-pulse" />
              </div>

              <div className="min-w-0">
                <h3 className={`font-display text-sm sm:text-base font-extrabold tracking-tight truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                  {isTimedOut
                    ? tr(lang, 'Search Timeout (1:30 min)', 'وقت ختم (1:30 منٹ)')
                    : tr(lang, 'Looking for Captain...', 'کیپٹن کی تلاش جاری ہے...')}
                </h3>
                <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {isTimedOut
                    ? tr(lang, 'No captain accepted yet. Boost fare or extend.', 'ابھی کسی کیپٹن نے قبول نہیں کیا۔ کرایہ یا وقت بڑھائیں۔')
                    : currentPhrase}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-extrabold border ${
                  isTimedOut
                    ? 'bg-red-500/15 border-red-500 text-red-500'
                    : isDark ? 'bg-zinc-800 border-zinc-700 text-[#F4C430]' : 'bg-amber-50 border-amber-300 text-[#8F6500]'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
              <div className="font-display font-extrabold text-sm sm:text-base text-[#B8860B] dark:text-[#F4C430] tabular-nums mt-0.5">
                Rs {currentFare.toLocaleString()}
              </div>
            </div>
          </div>

          {/* 90-Second Progress Line */}
          <div className="w-full bg-zinc-200 dark:bg-zinc-800 rounded-sm h-1.5 overflow-hidden">
            <motion.div
              className={`h-full transition-all duration-300 ${
                isTimedOut ? 'bg-red-500' : 'bg-gradient-to-r from-[#9E6E05] via-[#C89211] to-[#DFB02D]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Sleek White Trip Details Trigger + Slide-Down Route Card */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              className={`w-full px-3 py-2 rounded-lg border text-xs flex items-center justify-between transition-colors ${
                isDark
                  ? 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:border-[#C89211]'
                  : 'bg-[#F8FAFC] border-zinc-200 text-[#0D0D10] hover:border-[#C89211]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate font-semibold">{booking.pickup_address}</span>
              </div>
              <span className="text-[11px] text-[#B8860B] dark:text-[#F4C430] font-extrabold shrink-0 ml-2">
                {detailsExpanded ? tr(lang, 'Hide ▲', 'چھپائیں ▲') : tr(lang, 'Route & Vehicle ▼', 'تفصیل ▼')}
              </span>
            </button>

            <AnimatePresence>
              {detailsExpanded && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-xs overflow-hidden"
                >
                  <div className={`p-3 rounded-lg border space-y-2 ${isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-200' : 'bg-white border-zinc-200 text-[#0D0D10]'}`}>
                    <div className="flex items-start gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 mt-1 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-zinc-500 block uppercase">{tr(lang, 'Pickup', 'پِک اپ')}</span>
                        <span className="font-semibold break-words block">{booking.pickup_address}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600 mt-1 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-zinc-500 block uppercase">{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
                        <span className="font-semibold break-words block">{booking.dropoff_address}</span>
                      </div>
                    </div>
                    <div className="border-t border-zinc-200 dark:border-zinc-800 pt-2 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 font-medium">{tr(lang, 'Vehicle & Distance', 'گاڑی اور فاصلہ')}</span>
                      <span className="font-extrabold text-[#B8860B] dark:text-[#F4C430]">
                        {booking.vehicle_category_name || 'Economy'} · {route?.distanceKm || booking.distance_km || 12} km
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Incoming Driver Offers List */}
          {pendingOffers.length > 0 && (
            <div className={`p-3 rounded-2xl border space-y-2.5 ${
              isDark
                ? 'bg-amber-500/10 border-amber-500/35'
                : 'bg-[#FAF7F2] border-zinc-200'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <p className={`text-xs font-black uppercase tracking-wider ${
                  isDark ? 'text-amber-400' : 'text-[#8F6500]'
                }`}>
                  {tr(lang, 'Incoming Captain Bids & Offers', 'ڈرائیورز کی آنے والی بولیاں')}
                </p>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-[#FFF3CC] text-[#8C6504]'
                }`}>
                  {pendingOffers.length} {tr(lang, 'Offer(s)', 'آفرز')}
                </span>
              </div>
              {pendingOffers.map((offer: any) => (
                <div
                  key={offer.id}
                  className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl border ${
                    isDark
                      ? 'bg-[#16171F] border-zinc-800 text-white'
                      : 'bg-white border-zinc-200 text-[#0D0D10] shadow-xs'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="pr-no-recolor w-10 h-10 rounded-full bg-gradient-to-br from-[#D4A017] to-amber-600 text-black flex items-center justify-center font-black text-sm shrink-0 shadow-sm overflow-hidden">
                      {offer.partner_avatar_url ? (
                        <img src={offer.partner_avatar_url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span>{(offer.partner_name || 'C').charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold text-sm truncate ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                          {offer.partner_name || tr(lang, 'Pro Partner', 'پرو پارٹنر')}
                        </span>
                        <span className={`inline-flex items-center gap-0.5 text-[11px] font-mono font-bold shrink-0 ${
                          isDark ? 'text-amber-400' : 'text-[#B8860B]'
                        }`}>
                          ★ {Number(offer.partner_rating || 4.9).toFixed(1)}
                        </span>
                      </div>
                      <p className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {offer.partner_vehicle_name || 'Verified Vehicle'} {offer.partner_vehicle_number ? `· ${offer.partner_vehicle_number}` : ''}
                      </p>
                      <div className={`font-mono font-black text-base mt-0.5 tabular-nums ${
                        isDark ? 'text-emerald-400' : 'text-emerald-700'
                      }`}>
                        Rs. {Number(offer.amount_pkr).toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className={`flex items-center gap-2 w-full sm:w-auto pt-2.5 sm:pt-0 border-t sm:border-t-0 ${
                    isDark ? 'border-zinc-800' : 'border-zinc-200'
                  }`}>
                    <button
                      type="button"
                      disabled={offerBusyId === offer.id}
                      onClick={() => handleAcceptOffer(offer.id)}
                      className="pr-no-recolor flex-1 sm:flex-none px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition-transform active:scale-95"
                    >
                      {tr(lang, 'Accept', 'قبول کریں')}
                    </button>
                    <button
                      type="button"
                      disabled={offerBusyId === offer.id}
                      onClick={() => handleRejectOffer(offer.id)}
                      className={`pr-no-recolor px-3 py-2 rounded-xl border font-bold text-xs transition-colors ${
                        isDark
                          ? 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                          : 'border-zinc-300 bg-white hover:bg-zinc-100 text-[#0D0D10]'
                      }`}
                    >
                      {tr(lang, 'Decline', 'مسترد')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ACTION BUTTONS: PURE GOLD BOOST & CLEAN CANCEL */}
          <div className="pt-0.5 space-y-2">
            {!isTimedOut ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={boosting}
                  onClick={() => handleBoost(50)}
                  className="py-3.5 px-3 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
                >
                  {boosting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <TrendingUp className="w-4 h-4 stroke-[2.5]" />
                  )}
                  <span>{tr(lang, 'Boost +Rs 50', 'کرایہ بڑھائیں +50')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className={`py-3.5 px-3 rounded-lg border-2 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors ${
                    isDark
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-red-500 hover:text-red-400'
                      : 'border-zinc-300 bg-white text-zinc-800 hover:border-red-500 hover:text-red-600'
                  }`}
                >
                  <X className="w-4 h-4" />
                  <span>{tr(lang, 'Cancel Ride', 'رائیڈ کینسل')}</span>
                </button>
              </div>
            ) : (
              /* TIMED OUT STATE: 1:30 MIN EXPIRED ACTIONS */
              <div className="space-y-2">
                <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {tr(
                      lang,
                      '1:30 min elapsed without acceptance. Increase fare or extend timer.',
                      '1:30 منٹ میں کسی کیپٹن نے قبول نہیں کیا۔ کرایہ بڑھائیں یا وقت بڑھائیں۔'
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={boosting}
                    onClick={() => handleBoost(100)}
                    className="py-3.5 px-3 rounded-lg bg-gradient-to-b from-[#DFB02D] via-[#C89211] to-[#9E6E05] border border-[#F5D36C]/70 text-[#0D0D10] font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5"
                  >
                    {boosting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <TrendingUp className="w-4 h-4 stroke-[2.5]" />
                    )}
                    <span>{tr(lang, 'Boost +Rs 100', '+100 روپے بڑھائیں')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSecondsLeft(TOTAL_SEARCH_SECONDS);
                      setIsTimedOut(false);
                    }}
                    className={`py-3.5 px-3 rounded-lg border-2 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 ${
                      isDark ? 'border-zinc-700 bg-[#181820] text-white hover:border-[#C89211]' : 'border-zinc-300 bg-white text-[#0D0D10] hover:bg-zinc-50'
                    }`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{tr(lang, 'Extend 90s', 'مزید 90 سیکنڈ')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className={`w-full py-3 rounded-lg border font-bold text-xs transition-colors ${
                    isDark ? 'border-zinc-800 text-zinc-300 hover:text-red-400' : 'border-zinc-300 text-zinc-700 hover:text-red-600'
                  }`}
                >
                  {tr(lang, 'Cancel Booking', 'بُکنگ منسوخ کریں')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. CANCELLATION CONFIRMATION MODAL */}
      {showCancelModal && (
        <div className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 sm:p-6 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#121217] border-zinc-800 text-white' : 'bg-white border-zinc-200 text-[#0D0D10]'
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-red-500/15 text-red-500 flex items-center justify-center mx-auto">
              <X className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h4 className="font-display text-lg font-bold">
                {tr(lang, 'Cancel this Ride Request?', 'کیا آپ یہ رائیڈ کینسل کرنا چاہتے ہیں؟')}
              </h4>
              <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(
                  lang,
                  'Nearby Captains will stop receiving your request. You can re-book anytime with adjusted pickup or fare.',
                  'قریبی کیپٹن کو آپ کی رائیڈ ملنا بند ہو جائے گی۔ آپ کسی بھی وقت دوبارہ بُک کر سکتے ہیں۔'
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setShowCancelModal(false)}
                className={`py-3.5 px-4 rounded-lg border text-xs font-bold ${
                  isDark ? 'border-zinc-700 bg-zinc-800 text-white' : 'border-zinc-300 bg-white text-zinc-800'
                }`}
              >
                {tr(lang, 'Keep Waiting', 'انتظار جاری رکھیں')}
              </button>

              <button
                type="button"
                disabled={cancelling}
                onClick={handleExecuteCancel}
                className="py-3.5 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
              >
                {cancelling ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <X className="w-4 h-4" />
                )}
                <span>{tr(lang, 'Yes, Cancel', 'جی ہاں، کینسل کریں')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
