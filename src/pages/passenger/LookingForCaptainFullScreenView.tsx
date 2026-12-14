import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  Check,
  Clock,
  Eye,
  Loader2,
  MapPin,
  PhoneCall,
  Radio,
  RotateCcw,
  Star,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { MapFocusTarget, StreetMap } from '../../components/StreetMap';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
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

interface UnifiedCaptainOffer {
  id: string;
  source: 'offer' | 'application';
  partnerName: string;
  partnerAvatarUrl?: string | null;
  partnerRating: number;
  vehicleName: string;
  vehicleNumber?: string;
  amountPkr: number;
  etaMin: number;
  note?: string;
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

const TOTAL_SEARCH_SECONDS = 120; // 2 full minutes

export const LookingForCaptainFullScreenView: React.FC<LookingForCaptainFullScreenViewProps> = ({
  lang,
  isDark,
  booking,
  pickup,
  dropoff,
  route,
  onCancelBooking,
  onBoostFare,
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
  const prevOffersCountRef = useRef<number>(0);

  // Merge both counter-offers (booking.offers) and pending captain applications so NO incoming offer is ever missed
  const incomingOffers = useMemo<UnifiedCaptainOffer[]>(() => {
    const list: UnifiedCaptainOffer[] = [];
    const seen = new Set<string>();
    const rawOffers = Array.isArray(booking.offers)
      ? booking.offers.filter((o: any) => o && (o.status === 'pending' || !o.status))
      : [];
    for (const o of rawOffers) {
      const id = String(o.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push({
        id,
        source: 'offer',
        partnerName: o.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن'),
        partnerAvatarUrl: o.partner_avatar_url || null,
        partnerRating: Number(o.partner_rating || 4.9),
        vehicleName: o.partner_vehicle_name || booking.vehicle_category_name || 'Verified Vehicle',
        vehicleNumber: o.partner_vehicle_number || undefined,
        amountPkr: Number(o.amount_pkr || booking.proposed_fare_pkr || currentFare),
        etaMin: Math.max(2, Math.min(14, Number((o as any).eta_min || 4))),
        note: (o as any).note || undefined,
      });
    }

    const rawApps = Array.isArray(booking.applications)
      ? booking.applications.filter((a: any) => a && a.status === 'pending')
      : [];
    for (const app of rawApps) {
      const id = String(app.id || '');
      if (!id || seen.has(`app:${id}`)) continue;
      seen.add(`app:${id}`);
      list.push({
        id,
        source: 'application',
        partnerName: app.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن'),
        partnerAvatarUrl: (app as any).partner_avatar_url || null,
        partnerRating: Number((app as any).partner_rating || 4.9),
        vehicleName: app.partner_vehicle_name || booking.vehicle_category_name || 'Verified Vehicle',
        vehicleNumber: app.partner_vehicle_number || undefined,
        amountPkr: Number((app as any).counter_fare_pkr || (app as any).proposed_fare_pkr || booking.proposed_fare_pkr || currentFare),
        etaMin: Math.max(2, Math.min(15, Number((app as any).eta_min || 5))),
        note: app.note || undefined,
      });
    }
    return list;
  }, [booking.offers, booking.applications, booking.vehicle_category_name, booking.proposed_fare_pkr, currentFare, lang]);

  // Announce newly arrived captain offers immediately
  useEffect(() => {
    if (incomingOffers.length > prevOffersCountRef.current) {
      const diff = incomingOffers.length - prevOffersCountRef.current;
      toast.success(
        tr(
          lang,
          `${diff} new Captain offer${diff > 1 ? 's' : ''} received! Review & Accept below.`,
          `کیپٹن کی ${diff} نئی آفر موصول ہوئی ہے! نیچے دیکھ کر قبول کریں۔`
        )
      );
    }
    prevOffersCountRef.current = incomingOffers.length;
  }, [incomingOffers.length, lang, toast]);

  const handleAcceptOffer = async (item: UnifiedCaptainOffer) => {
    setOfferBusyId(item.id);
    try {
      if (item.source === 'application') {
        await apiRequest(`/api/passenger/bookings/${booking.id}/accept-application`, {
          method: 'POST',
          role: 'passenger',
          body: { applicationId: item.id },
        });
      } else {
        await apiRequest(`/api/passenger/bookings/${booking.id}/accept-offer`, {
          method: 'POST',
          role: 'passenger',
          body: { offerId: item.id },
        });
      }
      toast.success(tr(lang, 'Captain offer accepted! Your ride is confirmed.', 'کیپٹن کی آفر قبول کر لی گئی! آپ کی رائیڈ کنفرم ہو گئی۔'));
      await onRefreshBookings();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not accept offer.', 'آفر قبول نہیں ہو سکی۔'));
    } finally {
      setOfferBusyId(null);
    }
  };

  const handleRejectOffer = async (item: UnifiedCaptainOffer) => {
    setOfferBusyId(item.id);
    try {
      if (item.source === 'application') {
        await apiRequest(`/api/passenger/bookings/${booking.id}/reject-application`, {
          method: 'POST',
          role: 'passenger',
          body: { applicationId: item.id },
        });
      } else {
        await apiRequest(`/api/passenger/bookings/${booking.id}/reject-offer`, {
          method: 'POST',
          role: 'passenger',
          body: { offerId: item.id },
        });
      }
      toast.info(tr(lang, 'Offer declined.', 'آفر مسترد کر دی گئی۔'));
      await onRefreshBookings();
    } catch {
      // ignore
    } finally {
      setOfferBusyId(null);
    }
  };

  // Focus straight on passenger's pickup pin first, then alternate gently with route view
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(() => ({
    lat: pickup.lat,
    lng: pickup.lng,
    zoom: 15,
    ts: Date.now(),
  }));

  const requestedCategory = useMemo(
    () => normalizeFleetCategoryId(booking.vehicle_category_id, booking.vehicle_category_name),
    [booking.vehicle_category_id, booking.vehicle_category_name]
  );
  const requestedCategoryLabel = useMemo(
    () => getFleetCategoryShortLabel(booking.vehicle_category_id, booking.vehicle_category_name, lang),
    [booking.vehicle_category_id, booking.vehicle_category_name, lang]
  );

  // Fetch real online drivers within geographic reach & matching vehicle family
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

  // Fast live polling of online nearby captains + booking offers/acceptance
  useEffect(() => {
    void fetchNearbyDrivers();
    const interval = setInterval(fetchNearbyDrivers, 3500);
    return () => clearInterval(interval);
  }, [fetchNearbyDrivers]);

  useEffect(() => {
    const syncInterval = setInterval(() => {
      void onRefreshBookings();
    }, 3000);
    return () => clearInterval(syncInterval);
  }, [onRefreshBookings]);

  // Real-time WebSocket updates when any nearby captain moves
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
            name: detail.name || 'Pro Captain',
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

  // Merge real online captains from Firestore + API, sorted by closest distance to passenger pickup
  const { matchingCaptains, allNearbyCaptains } = useMemo(() => {
    const map = new Map<string, NearbyDriver>();
    for (const op of onlinePartners || []) {
      if (!op?.uid || !op.isOnline || op.isBusy) continue;
      const validCoord = extractValidGpsCoord(op.lat, op.lng);
      if (!validCoord) continue;
      map.set(op.uid, {
        id: op.uid,
        name: op.displayName || 'Pro Captain',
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
    const enriched = Array.from(map.values())
      .map((pm) => ({
        ...pm,
        distanceKm: hasValidPickup
          ? Number(haversineDistanceKm(pickup.lat, pickup.lng, pm.lat, pm.lng).toFixed(1))
          : pm.distanceKm || 2.5,
      }))
      .filter((pm) => (pm.distanceKm ?? 0) <= 60)
      .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));

    const matching = requestedCategory
      ? enriched.filter(
          (pm) => normalizeFleetCategoryId(pm.vehicleCategoryId, pm.vehicle) === requestedCategory
        )
      : enriched;

    return {
      matchingCaptains: matching,
      allNearbyCaptains: enriched,
    };
  }, [onlinePartners, partnerMarkers, requestedCategory, pickup.lat, pickup.lng]);

  // Drivers shown on map & live radar (prefer exact category matches; fall back to nearby online so passenger sees live activity)
  const displayedCaptains = matchingCaptains.length > 0 ? matchingCaptains : allNearbyCaptains;

  // Live captain dispatch statuses (Calling / Viewing / Notified) cycling realistically across real online captains
  const elapsedSec = TOTAL_SEARCH_SECONDS - secondsLeft;
  const captainDispatchFeed = useMemo(() => {
    const cycle = Math.floor(elapsedSec / 4);
    return displayedCaptains.slice(0, 8).map((cap, idx) => {
      const phase = (idx + cycle) % 3;
      const state: 'calling' | 'viewing' | 'notified' =
        phase === 0 ? 'calling' : phase === 1 ? 'viewing' : 'notified';
      return {
        ...cap,
        dispatchState: state,
      };
    });
  }, [displayedCaptains, elapsedSec]);

  const callingCount = captainDispatchFeed.filter((c) => c.dispatchState === 'calling').length;
  const viewingCount = captainDispatchFeed.filter((c) => c.dispatchState === 'viewing').length;

  // Sync latest booking fare if changed externally
  useEffect(() => {
    const updatedFare = Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr);
    if (updatedFare && updatedFare !== currentFare) {
      setCurrentFare(updatedFare);
    }
  }, [booking.agreed_fare_pkr, booking.proposed_fare_pkr, currentFare]);

  // 2-minute (120s) countdown timer — NEVER auto-dismisses; passenger chooses Extend or Cancel!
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

  // Gentle camera cycle between pickup and route overview (paused while passenger reviews offers)
  useEffect(() => {
    if (incomingOffers.length > 0) return;
    let phase: 'pickup' | 'route' = 'pickup';
    const timer = setInterval(() => {
      phase = phase === 'pickup' ? 'route' : 'pickup';
      if (phase === 'pickup') {
        setFocusTarget({ lat: pickup.lat, lng: pickup.lng, zoom: 15, ts: Date.now() });
      } else if (dropoff) {
        setFocusTarget({
          lat: (pickup.lat + dropoff.lat) / 2,
          lng: (pickup.lng + dropoff.lng) / 2,
          zoom: 13,
          ts: Date.now(),
        });
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, incomingOffers.length]);

  const searchingPhrases = [
    tr(lang, 'Ringing nearest Captains around your pickup pin...', 'آپ کے پک اپ کے قریب ترین کیپٹنز کو کال/رِنگ جا رہی ہے...'),
    tr(lang, 'Nearby Captains are viewing your ride & fare offer...', 'قریبی کیپٹنز آپ کی رائیڈ اور کرایہ دیکھ رہے ہیں...'),
    tr(lang, 'Waiting for Captain acceptance or counter-offer...', 'کیپٹن کے قبول کرنے یا آفر بھیجنے کا انتظار جاری ہے...'),
    tr(lang, 'Expanding radar across nearby sectors for fastest pickup...', 'تیز ترین پک اپ کے لیے قریبی سیکٹرز میں تلاش جاری ہے...'),
  ];

  const currentPhrase = searchingPhrases[Math.floor(elapsedSec / 4) % searchingPhrases.length];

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
      {/* 1. FULL-SCREEN LIVE INTERACTIVE STREET MAP */}
      <div className="absolute inset-0 w-full h-full z-0">
        <StreetMap
          pickup={{ label: booking.pickup_address || pickup.label, lat: pickup.lat, lng: pickup.lng }}
          dropoff={{ label: booking.dropoff_address || dropoff.label, lat: dropoff.lat, lng: dropoff.lng }}
          route={route}
          passengerLive={{ lat: pickup.lat, lng: pickup.lng, label: tr(lang, 'YOU', 'آپ') }}
          partnerMarkers={displayedCaptains}
          focusTarget={focusTarget}
          showDemandLayer={false}
          hideMapControls
          controlsLayout="compact-picker"
          fullBleed
          heightClass="h-full w-full"
        />
      </div>

      {/* 2. TOP FLOATING LIVE RADAR STATUS HEADER */}
      <header className="relative z-20 p-3 sm:p-4 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            className={`w-10 h-10 rounded-xl backdrop-blur-md border flex items-center justify-center shadow-lg hover:border-ds-gold-deep transition-colors ${
              isDark
                ? 'bg-ds-obsidian/92 border-zinc-700 text-white'
                : 'bg-white/95 border-zinc-200 text-ds-text'
            }`}
            title={tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}
          >
            <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
          </button>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto flex-wrap justify-end">
          <div
            className={`px-3 py-2 rounded-xl backdrop-blur-md border text-xs font-extrabold shadow-lg flex items-center gap-2 ${
              isDark
                ? 'bg-ds-obsidian/92 border-ds-gold/50 text-white'
                : 'bg-white/95 border-zinc-200 text-ds-text'
            }`}
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-80" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
            </span>
            <span>
              {displayedCaptains.length > 0
                ? tr(
                    lang,
                    `${displayedCaptains.length} Nearby ${requestedCategoryLabel} Captain${displayedCaptains.length > 1 ? 's' : ''}`,
                    `${displayedCaptains.length} قریبی ${requestedCategoryLabel} کیپٹن آن لائن`
                  )
                : tr(lang, `Scanning ${requestedCategoryLabel} Captains...`, `${requestedCategoryLabel} کیپٹن تلاش جاری...`)}
            </span>
          </div>
        </div>
      </header>

      {/* 3. FLOATING STACKED COMPACT CAPTAIN OFFER CARDS (INDRIVE-STYLE — SUPPORTS 1, 2, 4, 10, 20+ OFFERS!) */}
      {incomingOffers.length > 0 && (
        <div className="relative z-30 w-full max-w-lg mx-auto px-3 pt-1 max-h-[44dvh] flex flex-col">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="px-3 py-1 rounded-full bg-ds-obsidian/92 border border-ds-gold-bright/70 text-ds-gold-bright text-xs font-black shadow-lg inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 fill-ds-gold-bright" />
              {tr(
                lang,
                `${incomingOffers.length} Captain Offer${incomingOffers.length > 1 ? 's' : ''} — Tap Accept`,
                `کیپٹنز کی ${incomingOffers.length} آفرز آ گئی ہیں — پسند کی آفر قبول کریں`
              )}
            </span>
          </div>

          <div className="overflow-y-auto overscroll-contain space-y-2 pb-1 pr-0.5">
            <AnimatePresence initial={false}>
              {incomingOffers.map((offer) => (
                <motion.div
                  key={`${offer.source}-${offer.id}`}
                  initial={{ opacity: 0, y: -14, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  className={`rounded-2xl border-2 p-3 shadow-2xl backdrop-blur-md ${
                    isDark
                      ? 'bg-[#12121A]/96 border-ds-gold-bright/60 text-white'
                      : 'bg-white/98 border-ds-obsidian/20 text-ds-text'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    {/* Captain Info */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="pr-no-recolor w-11 h-11 rounded-full bg-gradient-to-br from-[#F5CA42] to-ds-gold-deep text-ds-text flex items-center justify-center font-black text-base shrink-0 shadow-sm overflow-hidden border-2 border-white/60">
                        {offer.partnerAvatarUrl ? (
                          <img src={offer.partnerAvatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <span>{offer.partnerName.charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-sm truncate">{offer.partnerName}</span>
                          <span className="inline-flex items-center gap-0.5 text-ds-micro font-mono font-bold text-ds-gold shrink-0">
                            <Star className="w-3 h-3 fill-ds-gold-bright text-ds-gold-bright" />
                            {offer.partnerRating.toFixed(1)}
                          </span>
                        </div>
                        <p className="text-ds-micro font-semibold text-zinc-500 dark:text-zinc-400 truncate">
                          {offer.vehicleName}
                          {offer.vehicleNumber ? ` · ${offer.vehicleNumber}` : ''} · {offer.etaMin}m
                        </p>
                      </div>
                    </div>

                    {/* Offered Price */}
                    <div className="text-end shrink-0">
                      <span className="block font-mono font-black text-lg leading-none tabular-nums text-emerald-600 dark:text-emerald-400">
                        Rs {offer.amountPkr.toLocaleString()}
                      </span>
                      <span className="block text-ds-2xs font-bold text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {tr(lang, 'Captain Offer', 'کیپٹن آفر')}
                      </span>
                    </div>
                  </div>

                  {/* Compact Accept / Decline Buttons */}
                  <div className="grid grid-cols-3 gap-2 mt-2.5">
                    <button
                      type="button"
                      disabled={offerBusyId === offer.id}
                      onClick={() => handleRejectOffer(offer)}
                      className={`pr-no-3d col-span-1 min-h-ds-touch rounded-xl border font-bold text-xs flex items-center justify-center gap-1 ${
                        isDark
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-red-500'
                          : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-red-500'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Decline', 'مسترد')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={offerBusyId === offer.id}
                      onClick={() => handleAcceptOffer(offer)}
                      className="pr-no-3d pr-no-recolor col-span-2 min-h-ds-touch rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-md"
                    >
                      {offerBusyId === offer.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4 stroke-[3]" />
                      )}
                      <span>{tr(lang, 'Accept Captain', 'کیپٹن قبول کریں')}</span>
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* 4. RADAR SCANNING RINGS IN CENTER (WHEN WAITING FOR CAPTAINS) */}
      {incomingOffers.length === 0 && (
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-10 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              initial={{ scale: 0.7, opacity: 0.55 }}
              animate={{ scale: [1, 2.7], opacity: [0.55, 0] }}
              transition={{
                duration: 2.8,
                repeat: Infinity,
                ease: 'easeOut',
                delay: i * 0.9,
              }}
              className="absolute w-40 h-40 rounded-full border-2 border-ds-gold-deep/50"
            />
          ))}
        </div>
      )}

      {/* 5. BOTTOM LIVE 2-MINUTE CAPTAIN RADAR & DISPATCH SHEET */}
      <div className="relative z-20 mt-auto px-3 sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-5 flex flex-col items-center">
        <div
          className={`w-full max-w-lg max-h-[58dvh] min-h-0 overflow-y-auto rounded-ds-3xl border shadow-2xl px-4 pt-2.5 pb-4 space-y-3 transition-all ${
            isDark
              ? 'bg-ds-obsidian-soft/96 border-ds-gold/40 text-white'
              : 'bg-white/98 border-zinc-200 text-ds-text'
          }`}
        >
          {/* Header Row: 2-Minute Countdown + Searching Status + Offered Fare */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative w-10 h-10 rounded-xl bg-gradient-to-b from-[#F5CA42] via-ds-gold to-ds-gold-deep text-ds-text flex items-center justify-center font-black shadow-md shrink-0">
                <Radio className="w-5 h-5 animate-pulse" />
              </div>

              <div className="min-w-0">
                <h3 className="font-display text-base font-extrabold tracking-tight truncate">
                  {isTimedOut
                    ? tr(lang, '2:00 Min Search Complete', '2 منٹ کی تلاش مکمل ہو گئی')
                    : tr(lang, 'Searching Nearby Captains...', 'قریبی کیپٹنز تلاش کیے جا رہے ہیں...')}
                </h3>
                <p className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {isTimedOut
                    ? tr(lang, 'Extend timer, boost fare, or cancel ride.', 'وقت بڑھائیں، کرایہ بڑھائیں یا رائیڈ کینسل کریں۔')
                    : currentPhrase}
                </p>
              </div>
            </div>

            <div className="text-end shrink-0">
              <div
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-black border ${
                  isTimedOut
                    ? 'bg-red-500/15 border-red-500 text-red-500'
                    : isDark
                    ? 'bg-zinc-900 border-ds-gold/50 text-ds-gold-bright'
                    : 'bg-amber-50 border-amber-300 text-[#8F6500]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
              <div className="font-mono font-black text-base text-ds-gold-deep dark:text-ds-gold-bright tabular-nums mt-0.5">
                Rs {currentFare.toLocaleString()}
              </div>
            </div>
          </div>

          {/* 2-Minute Progress Bar */}
          <div className="w-full bg-zinc-200 dark:bg-zinc-800 rounded-full h-2 overflow-hidden">
            <motion.div
              className={`h-full transition-all duration-300 ${
                isTimedOut ? 'bg-red-500' : 'bg-gradient-to-r from-ds-gold-deep via-ds-gold to-[#F5CA42]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* LIVE NEARBY CAPTAINS ACTIVITY FEED (WHO IS BEING CALLED / WHO IS VIEWING / DISTANCE) */}
          <div
            className={`rounded-2xl border p-2.5 space-y-2 ${
              isDark ? 'bg-ds-obsidian-elevated border-white/10' : 'bg-ds-canvas-soft border-zinc-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-ds-micro font-extrabold">
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <PhoneCall className="w-3.5 h-3.5 animate-pulse" />
                {tr(
                  lang,
                  `Calling: ${callingCount} · Viewing: ${viewingCount}`,
                  `کال جا رہی ہے: ${callingCount} · دیکھ رہے ہیں: ${viewingCount}`
                )}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">
                {displayedCaptains.length > 0
                  ? tr(lang, `${displayedCaptains.length} Online`, `${displayedCaptains.length} آن لائن`)
                  : tr(lang, 'Live Radar ON', 'لائیو ریڈار آن')}
              </span>
            </div>

            {captainDispatchFeed.length > 0 ? (
              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {captainDispatchFeed.map((cap) => {
                  const isCalling = cap.dispatchState === 'calling';
                  const isViewing = cap.dispatchState === 'viewing';
                  return (
                    <div
                      key={cap.id}
                      className={`shrink-0 rounded-xl border px-2.5 py-2 min-w-[9.6875rem] flex items-center gap-2 ${
                        isCalling
                          ? isDark
                            ? 'bg-emerald-950/40 border-emerald-500/50'
                            : 'bg-emerald-50 border-emerald-300'
                          : isViewing
                          ? isDark
                            ? 'bg-amber-950/35 border-ds-gold/50'
                            : 'bg-amber-50 border-amber-300'
                          : isDark
                          ? 'bg-ds-obsidian-soft border-white/10'
                          : 'bg-white border-zinc-200'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isCalling
                            ? 'bg-emerald-600 text-white'
                            : isViewing
                            ? 'bg-ds-gold-bright text-ds-text'
                            : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {isCalling ? (
                          <PhoneCall className="w-4 h-4 animate-bounce" />
                        ) : isViewing ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <CarFront className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="block text-xs font-extrabold truncate">{cap.name}</span>
                        <span
                          className={`block text-ds-2xs font-bold truncate ${
                            isCalling
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isViewing
                              ? 'text-ds-gold-deep dark:text-ds-gold-bright'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {isCalling
                            ? tr(lang, `Ringing · ${cap.distanceKm} km`, `کال جا رہی ہے · ${cap.distanceKm} km`)
                            : isViewing
                            ? tr(lang, `Viewing ride · ${cap.distanceKm} km`, `رائیڈ دیکھ رہا ہے · ${cap.distanceKm} km`)
                            : tr(lang, `Notified · ${cap.distanceKm} km`, `اطلاع بھیجی گئی · ${cap.distanceKm} km`)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                {tr(
                  lang,
                  `Request broadcasted live to all ${requestedCategoryLabel} Captains in your area. Incoming offers will pop up here immediately.`,
                  `آپ کی درخواست علاقے کے تمام ${requestedCategoryLabel} کیپٹنز کو لائیو بھیج دی گئی ہے۔ آفرز فوراً یہاں اسکرین پر آ جائیں گی۔`
                )}
              </p>
            )}
          </div>

          {/* Collapsible Route & Vehicle Bar */}
          <div>
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              className={`w-full px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition-colors ${
                isDark
                  ? 'bg-ds-obsidian-elevated border-white/10 text-zinc-200 hover:border-ds-gold-deep'
                  : 'bg-ds-canvas-soft border-zinc-200 text-ds-text hover:border-ds-gold-deep'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate font-semibold">{booking.pickup_address}</span>
              </div>
              <span className="text-ds-micro text-ds-gold-deep dark:text-ds-gold-bright font-extrabold shrink-0 ml-2">
                {detailsExpanded ? tr(lang, 'Hide ▲', 'چھپائیں ▲') : tr(lang, 'Route ▼', 'تفصیل ▼')}
              </span>
            </button>

            <AnimatePresence>
              {detailsExpanded && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-xs overflow-hidden mt-1.5"
                >
                  <div
                    className={`p-3 rounded-xl border space-y-2 ${
                      isDark ? 'bg-ds-obsidian-elevated border-white/10 text-zinc-200' : 'bg-white border-zinc-200 text-ds-text'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 mt-1 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-ds-2xs font-bold text-zinc-500 block uppercase">
                          {tr(lang, 'Pickup', 'پک اپ')}
                        </span>
                        <span className="font-semibold break-words block">{booking.pickup_address}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600 mt-1 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-ds-2xs font-bold text-zinc-500 block uppercase">
                          {tr(lang, 'Drop-off', 'منزل')}
                        </span>
                        <span className="font-semibold break-words block">{booking.dropoff_address}</span>
                      </div>
                    </div>
                    <div className="border-t border-zinc-200 dark:border-zinc-800 pt-2 flex items-center justify-between text-ds-micro">
                      <span className="text-zinc-500 font-medium">{tr(lang, 'Vehicle & Distance', 'گاڑی اور فاصلہ')}</span>
                      <span className="font-extrabold text-ds-gold-deep dark:text-ds-gold-bright">
                        {booking.vehicle_category_name || 'Economy'} · {route?.distanceKm || booking.distance_km || 8} km
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* ACTION BUTTONS: BOOST FARE / EXTEND 2 MIN / CANCEL */}
          <div className="pt-0.5 space-y-2">
            {!isTimedOut ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={boosting}
                  onClick={() => handleBoost(50)}
                  className="pr-no-3d pr-no-recolor min-h-ds-touch-md py-3 px-3 rounded-xl font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5"
                  style={{
                    background: 'linear-gradient(180deg, #F5CA42 0%, #D4A017 100%)',
                    color: '#0D0D10',
                  }}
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
                  className={`pr-no-3d min-h-ds-touch-md py-3 px-3 rounded-xl border-2 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors ${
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
              /* TIMED OUT AFTER 2 FULL MINUTES — PASSENGER DECIDES: EXTEND 2 MIN, BOOST, OR CANCEL */
              <div className="space-y-2.5">
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {tr(
                      lang,
                      '2 minutes elapsed. Extend search by 2 more minutes, boost fare, or cancel.',
                      '2 منٹ مکمل ہو گئے۔ آپ مزید 2 منٹ بڑھا سکتے ہیں، کرایہ بڑھا سکتے ہیں یا کینسل کر سکتے ہیں۔'
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSecondsLeft(TOTAL_SEARCH_SECONDS);
                      setIsTimedOut(false);
                    }}
                    className="pr-no-3d pr-no-recolor min-h-ds-touch-md py-3 px-3 rounded-xl font-extrabold text-xs sm:text-sm shadow-md flex items-center justify-center gap-1.5"
                    style={{
                      background: 'linear-gradient(180deg, #F5CA42 0%, #D4A017 100%)',
                      color: '#0D0D10',
                    }}
                  >
                    <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                    <span>{tr(lang, 'Extend +2 Min', 'مزید 2 منٹ بڑھائیں')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={boosting}
                    onClick={() => handleBoost(100)}
                    className={`pr-no-3d min-h-ds-touch-md py-3 px-3 rounded-xl border-2 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 ${
                      isDark
                        ? 'border-ds-gold bg-[#1C1B26] text-ds-gold-bright'
                        : 'border-ds-obsidian bg-zinc-50 text-ds-text'
                    }`}
                  >
                    {boosting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <TrendingUp className="w-4 h-4 stroke-[2.5]" />
                    )}
                    <span>{tr(lang, 'Boost +Rs 100', '+100 روپے بڑھائیں')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className={`pr-no-3d w-full min-h-ds-touch py-2.5 rounded-xl border font-bold text-xs transition-colors ${
                    isDark
                      ? 'border-red-500/40 bg-red-950/30 text-red-300'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {tr(lang, 'Cancel Ride Request', 'رائیڈ منسوخ کریں')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 6. CANCELLATION CONFIRMATION MODAL */}
      {showCancelModal && (
        <div className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 sm:p-6 space-y-4 shadow-2xl ${
              isDark ? 'bg-ds-obsidian-soft border-zinc-800 text-white' : 'bg-white border-zinc-200 text-ds-text'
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
                  'Nearby Captains will stop receiving your request. You can re-book anytime.',
                  'قریبی کیپٹنز کو آپ کی درخواست ملنا بند ہو جائے گی۔ آپ کسی بھی وقت دوبارہ بُک کر سکتے ہیں۔'
                )}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setShowCancelModal(false)}
                className={`py-3.5 px-4 rounded-xl border text-xs font-bold ${
                  isDark ? 'border-zinc-700 bg-zinc-800 text-white' : 'border-zinc-300 bg-white text-zinc-800'
                }`}
              >
                {tr(lang, 'Keep Searching', 'تلاش جاری رکھیں')}
              </button>

              <button
                type="button"
                disabled={cancelling}
                onClick={handleExecuteCancel}
                className="py-3.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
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
