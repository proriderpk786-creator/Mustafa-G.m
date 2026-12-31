import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CarFront,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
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
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { MapFocusTarget, StreetMap } from '../../components/StreetMap';
import { useFirebase, type InstantOfferCloud } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { tr } from '../../i18n/translations';
import type { Booking, Language, MapPoint, PublicConfig, RouteResult } from '../../types';
import { apiRequest, getRoleToken, isExpressBackendKnownOffline, isLocalOnlySessionToken } from '../../utils/api';
import { extractValidGpsCoord, isValidGpsCoord } from '../../utils/bookingExpiry';
import { getFleetCategoryShortLabel, isRideEligibleForPartner, normalizeFleetCategoryId } from '../../utils/fleetCategory';
import { formatShortCaptainName } from '../../utils/mapVehicleSvg';
import { useInAppBackHandler } from '../../utils/inAppHistory';

interface NearbyDriver {
  id: string;
  name: string;
  lat: number;
  lng: number;
  vehicle?: string;
  vehicleCategoryId?: string;
  distanceKm?: number;
  avatarUrl?: string | null;
  dispatchState?: 'calling' | 'viewing' | 'notified' | 'offer';
  offerAmountPkr?: number;
}

interface UnifiedCaptainOffer {
  id: string;
  dedupeKey: string;
  source: 'offer' | 'application' | 'cloud_offer';
  partnerId?: string;
  cloudPartnerId?: string;
  apiOfferId?: string;
  partnerName: string;
  partnerPhone?: string;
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
  config?: PublicConfig | null;
  pickup: MapPoint;
  dropoff: MapPoint;
  route: RouteResult | null;
  livePartnerLocations: Record<string, { lat: number; lng: number }>;
  onCancelBooking: (reasonCode?: string, reasonText?: string) => Promise<void>;
  onBoostFare: (additionalPkr: number) => Promise<number | null>;
  onDismissOrBack: () => void;
  onRefreshBookings: () => Promise<void>;
}

const TOTAL_SEARCH_SECONDS = 120; // 2 full minutes

export const LookingForCaptainFullScreenView: React.FC<LookingForCaptainFullScreenViewProps> = ({
  lang,
  isDark,
  booking,
  config,
  pickup,
  dropoff,
  route,
  onCancelBooking,
  onBoostFare,
  onRefreshBookings,
}) => {
  const {
    firebaseUser,
    availableRides,
    onlinePartners,
    ensureFirebaseCloudSession,
    publishAvailableRide,
    subscribeInstantOffersForRide,
    acceptInstantOfferInFirestore,
    rejectInstantOfferInFirestore,
  } = useFirebase();
  const { passengerHomeStyle } = useTheme();
  const isExpressMode = passengerHomeStyle === 'map_express';
  const toast = useToast();
  const [partnerMarkers, setPartnerMarkers] = useState<NearbyDriver[]>([]);
  const [cloudOffers, setCloudOffers] = useState<InstantOfferCloud[]>([]);
  const [cloudSyncWarning, setCloudSyncWarning] = useState<string | null>(null);
  const cloudRetryAttemptedRef = useRef<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_SEARCH_SECONDS);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [currentFare, setCurrentFare] = useState(
    Number(booking.agreed_fare_pkr || booking.proposed_fare_pkr || 500)
  );
  const [boosting, setBoosting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [offerBusyId, setOfferBusyId] = useState<string | null>(null);
  const announcedOfferKeysRef = useRef<Set<string>>(new Set());

  useInAppBackHandler(true, () => {
    setShowCancelModal(true);
  });
  useInAppBackHandler(showCancelModal, () => {
    setShowCancelModal(false);
  });

  // Real-time Firestore subscription for captain counter-offers on this ride
  useEffect(() => {
    if (!booking?.id) {
      setCloudOffers([]);
      return;
    }
    const unsub = subscribeInstantOffersForRide(booking.id, (offers) => {
      setCloudOffers(Array.isArray(offers) ? offers : []);
    });
    return () => {
      unsub();
    };
  }, [booking?.id, subscribeInstantOffersForRide]);

  // Verify ride is actually published to Firebase Cloud so outside drivers can see it
  useEffect(() => {
    const rideId = String(booking?.id || '').trim();
    if (!rideId || !['searching', 'negotiating'].includes(String(booking?.status || 'searching'))) {
      setCloudSyncWarning(null);
      return;
    }
    const alreadyInCloud = availableRides.some(
      (r) => r.id === rideId && (!firebaseUser?.uid || r.passengerId === firebaseUser.uid)
    );
    if (alreadyInCloud) {
      setCloudSyncWarning(null);
      return;
    }
    if (cloudRetryAttemptedRef.current === rideId) return;
    cloudRetryAttemptedRef.current = rideId;

    let active = true;
    void (async () => {
      let activeUser = firebaseUser;
      if (!activeUser) {
        activeUser = await ensureFirebaseCloudSession('passenger', 'Islamabad', lang).catch(() => null);
      }
      if (!active) return;
      const res = await publishAvailableRide(booking);
      if (!active) return;
      if (res.ok) {
        setCloudSyncWarning(null);
      } else {
        setCloudSyncWarning(
          tr(
            lang,
            'Live driver dispatch needs Google Sign-In so all nearby captains can receive your ride request.',
            'قریبی تمام کیپٹنز تک رائیڈ بھیجنے کے لیے Google لاگ اِن ضروری ہے۔'
          )
        );
      }
    })();

    return () => {
      active = false;
    };
  }, [booking, availableRides, firebaseUser, ensureFirebaseCloudSession, publishAvailableRide, lang]);

  // Merge Firestore live offers + backend offers + pending captain applications strictly 1 card per captain
  const incomingOffers = useMemo<UnifiedCaptainOffer[]>(() => {
    const list: UnifiedCaptainOffer[] = [];

    const normPhone = (raw?: string | null) => {
      const digits = String(raw || '').replace(/\D+/g, '');
      return digits.length >= 7 ? digits.slice(-10) : '';
    };
    const normName = (raw?: string | null) =>
      String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    const isGenericName = (n: string) =>
      !n || n === 'pro captain' || n === 'pro partner' || n === 'پرو کیپٹن' || n === 'verified captain';

    const findDuplicateIdx = (
      candidatePartnerId?: string | null,
      candidatePhone?: string | null,
      candidateName?: string | null,
      candidateVehicleNumber?: string | null
    ): number => {
      const cPid = String(candidatePartnerId || '').trim();
      const cPhone = normPhone(candidatePhone);
      const cName = normName(candidateName);
      const cPlate = normName(candidateVehicleNumber).replace(/[^a-z0-9]/g, '');

      return list.findIndex((item) => {
        if (cPid && (item.partnerId === cPid || item.cloudPartnerId === cPid)) return true;
        const iPhone = normPhone(item.partnerPhone);
        if (cPhone && iPhone && cPhone === iPhone) return true;
        const iName = normName(item.partnerName);
        if (!isGenericName(cName) && !isGenericName(iName) && cName === iName) {
          const iPlate = normName(item.vehicleNumber).replace(/[^a-z0-9]/g, '');
          if (!cPlate || !iPlate || cPlate === iPlate) return true;
        }
        return false;
      });
    };

    for (const co of cloudOffers) {
      if (!co || co.status !== 'pending' || co.senderRole === 'passenger') continue;
      const pid = String(co.partnerId || co.id || '').trim();
      const dupIdx = findDuplicateIdx(pid, co.partnerPhone, co.partnerName, co.partnerVehicleNumber);
      if (dupIdx !== -1) {
        const prev = list[dupIdx];
        prev.cloudPartnerId = prev.cloudPartnerId || pid || undefined;
        if (co.amountPkr && (!prev.amountPkr || Number(co.amountPkr) !== prev.amountPkr)) {
          prev.amountPkr = Number(co.amountPkr);
        }
        if (!prev.partnerPhone && co.partnerPhone) prev.partnerPhone = co.partnerPhone;
        if (!prev.vehicleNumber && co.partnerVehicleNumber) prev.vehicleNumber = co.partnerVehicleNumber;
        continue;
      }
      const dKey = pid || normPhone(co.partnerPhone) || normName(co.partnerName) || String(co.id || list.length);
      list.push({
        id: co.id || pid,
        dedupeKey: `cap:${dKey}`,
        source: 'cloud_offer',
        partnerId: pid || undefined,
        cloudPartnerId: pid || undefined,
        partnerName: co.partnerName || tr(lang, 'Pro Captain', 'پرو کیپٹن'),
        partnerPhone: co.partnerPhone || undefined,
        partnerAvatarUrl: null,
        partnerRating: Number((co as any).partnerRating || 2.5),
        vehicleName: co.partnerVehicleName || booking.vehicle_category_name || 'Verified Vehicle',
        vehicleNumber: co.partnerVehicleNumber || undefined,
        amountPkr: Number(co.amountPkr || booking.proposed_fare_pkr || currentFare),
        etaMin: 4,
        note: co.message || undefined,
      });
    }

    const rawOffers = Array.isArray(booking.offers)
      ? booking.offers.filter((o: any) => o && (o.status === 'pending' || !o.status) && o.sender_role !== 'passenger')
      : [];
    for (const o of rawOffers) {
      const id = String(o.id || '').trim();
      const pid = String(o.partner_id || '').trim();
      const dupIdx = findDuplicateIdx(pid, (o as any).partner_phone, o.partner_name, o.partner_vehicle_number);
      if (dupIdx !== -1) {
        const existing = list[dupIdx];
        existing.apiOfferId = id || existing.apiOfferId;
        if (o.partner_avatar_url && !existing.partnerAvatarUrl) {
          existing.partnerAvatarUrl = o.partner_avatar_url;
        }
        if (Number(o.partner_rating) > 0) {
          existing.partnerRating = Number(o.partner_rating);
        }
        if (o.partner_vehicle_name) existing.vehicleName = o.partner_vehicle_name;
        if (o.partner_vehicle_number && !existing.vehicleNumber) {
          existing.vehicleNumber = o.partner_vehicle_number;
        }
        if (Number((o as any).eta_min) > 0) {
          existing.etaMin = Math.max(2, Math.min(14, Number((o as any).eta_min)));
        }
        if (!existing.partnerPhone && (o as any).partner_phone) {
          existing.partnerPhone = (o as any).partner_phone;
        }
        if (Number(o.amount_pkr) > 0 && existing.source === 'offer') {
          existing.amountPkr = Number(o.amount_pkr);
        }
        continue;
      }
      if (!id) continue;
      const dKey = pid || normPhone((o as any).partner_phone) || normName(o.partner_name) || id;
      list.push({
        id,
        dedupeKey: `cap:${dKey}`,
        source: 'offer',
        partnerId: pid || undefined,
        apiOfferId: id,
        partnerName: o.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن'),
        partnerPhone: (o as any).partner_phone || undefined,
        partnerAvatarUrl: o.partner_avatar_url || null,
        partnerRating: Number(o.partner_rating || 2.5),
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
      const id = String(app.id || '').trim();
      const pid = String(app.partner_id || '').trim();
      const dupIdx = findDuplicateIdx(pid, (app as any).partner_phone, app.partner_name, app.partner_vehicle_number);
      if (dupIdx !== -1) continue;
      if (!id) continue;
      const dKey = pid || normPhone((app as any).partner_phone) || normName(app.partner_name) || `app:${id}`;
      list.push({
        id,
        dedupeKey: `cap:${dKey}`,
        source: 'application',
        partnerId: pid || undefined,
        partnerName: app.partner_name || tr(lang, 'Pro Captain', 'پرو کیپٹن'),
        partnerPhone: (app as any).partner_phone || undefined,
        partnerAvatarUrl: (app as any).partner_avatar_url || null,
        partnerRating: Number((app as any).partner_rating || 2.5),
        vehicleName: app.partner_vehicle_name || booking.vehicle_category_name || 'Verified Vehicle',
        vehicleNumber: app.partner_vehicle_number || undefined,
        amountPkr: Number((app as any).counter_fare_pkr || (app as any).proposed_fare_pkr || booking.proposed_fare_pkr || currentFare),
        etaMin: Math.max(2, Math.min(15, Number((app as any).eta_min || 5))),
        note: app.note || undefined,
      });
    }
    return list;
  }, [cloudOffers, booking.offers, booking.applications, booking.vehicle_category_name, booking.proposed_fare_pkr, currentFare, lang]);

  // Announce ONLY genuinely new unique captain offers once
  useEffect(() => {
    let newlyArrived = 0;
    for (const offer of incomingOffers) {
      if (!announcedOfferKeysRef.current.has(offer.dedupeKey)) {
        announcedOfferKeysRef.current.add(offer.dedupeKey);
        newlyArrived += 1;
      }
    }
    if (newlyArrived > 0) {
      toast.success(
        tr(
          lang,
          newlyArrived === 1
            ? '1 new Captain offer received'
            : `${newlyArrived} new Captain offers received`,
          newlyArrived === 1
            ? 'کیپٹن کی نئی آفر آ گئی'
            : `کیپٹنز کی ${newlyArrived} نئی آفرز آ گئیں`
        )
      );
    }
  }, [incomingOffers, lang, toast]);

  const handleAcceptOffer = async (item: UnifiedCaptainOffer) => {
    setOfferBusyId(item.id);
    try {
      const passengerTk = getRoleToken('passenger');
      const preferCloud =
        item.source === 'cloud_offer' ||
        isExpressBackendKnownOffline() ||
        isLocalOnlySessionToken(passengerTk);
      const effectiveCloudPartnerId = item.cloudPartnerId || item.partnerId;
      const effectiveApiOfferId = item.apiOfferId || item.id;

      let cloudConfirmed = false;
      if (preferCloud && effectiveCloudPartnerId) {
        cloudConfirmed = await acceptInstantOfferInFirestore(booking.id, {
          partnerId: effectiveCloudPartnerId,
          partnerName: item.partnerName,
          partnerPhone: item.partnerPhone,
          partnerVehicleName: item.vehicleName,
          partnerVehicleNumber: item.vehicleNumber,
          partnerSelfieUrl: item.partnerAvatarUrl || undefined,
          amountPkr: item.amountPkr,
        }).catch(() => false);
        if (cloudConfirmed && !isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
          await apiRequest(`/api/passenger/bookings/${booking.id}/accept-offer`, {
            method: 'POST',
            role: 'passenger',
            body: { offerId: effectiveApiOfferId, partnerId: item.partnerId || effectiveCloudPartnerId },
          }).catch(() => {});
        } else if (!cloudConfirmed && !isExpressBackendKnownOffline()) {
          await apiRequest(`/api/passenger/bookings/${booking.id}/accept-offer`, {
            method: 'POST',
            role: 'passenger',
            body: { offerId: effectiveApiOfferId, partnerId: item.partnerId || effectiveCloudPartnerId },
          });
        } else if (!cloudConfirmed) {
          void onRefreshBookings();
          toast.error(
            tr(
              lang,
              'Could not confirm offer right now. Refresh and try again.',
              'اس وقت آفر کنفرم نہیں ہو سکی۔ ریفریش کر کے دوبارہ کوشش کریں۔'
            )
          );
          return;
        }
      } else if (item.source === 'application') {
        await apiRequest(`/api/passenger/bookings/${booking.id}/accept-application`, {
          method: 'POST',
          role: 'passenger',
          body: { applicationId: item.id },
        });
      } else {
        await apiRequest(`/api/passenger/bookings/${booking.id}/accept-offer`, {
          method: 'POST',
          role: 'passenger',
          body: { offerId: effectiveApiOfferId, partnerId: item.partnerId },
        });
        if (effectiveCloudPartnerId) {
          void acceptInstantOfferInFirestore(booking.id, {
            partnerId: effectiveCloudPartnerId,
            partnerName: item.partnerName,
            partnerPhone: item.partnerPhone,
            partnerVehicleName: item.vehicleName,
            partnerVehicleNumber: item.vehicleNumber,
            amountPkr: item.amountPkr,
          }).catch(() => false);
        }
      }
      toast.success(tr(lang, 'Captain accepted · Ride confirmed', 'کیپٹن قبول · رائیڈ کنفرم ہو گئی'));
      await onRefreshBookings();
    } catch (err: any) {
      const rawMsg = String(err?.message || '').trim();
      const isRawJson = rawMsg.startsWith('{') && rawMsg.endsWith('}');
      void onRefreshBookings();
      toast.error(
        !isRawJson && rawMsg
          ? rawMsg
          : tr(
              lang,
              'Could not accept offer right now. Refresh and try again.',
              'اس وقت آفر قبول نہیں ہو سکی۔ ریفریش کر کے دوبارہ کوشش کریں۔'
            )
      );
    } finally {
      setOfferBusyId(null);
    }
  };

  const handleRejectOffer = async (item: UnifiedCaptainOffer) => {
    setOfferBusyId(item.id);
    try {
      const passengerTk = getRoleToken('passenger');
      const preferCloud =
        item.source === 'cloud_offer' ||
        isExpressBackendKnownOffline() ||
        isLocalOnlySessionToken(passengerTk);
      const effectiveCloudPartnerId = item.cloudPartnerId || item.partnerId;
      const effectiveApiOfferId = item.apiOfferId || item.id;

      if (preferCloud && effectiveCloudPartnerId) {
        await rejectInstantOfferInFirestore(booking.id, effectiveCloudPartnerId);
        if (item.apiOfferId && !isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
          await apiRequest(`/api/passenger/bookings/${booking.id}/reject-offer`, {
            method: 'POST',
            role: 'passenger',
            body: { offerId: item.apiOfferId },
          }).catch(() => {});
        }
      } else if (item.source === 'application') {
        await apiRequest(`/api/passenger/bookings/${booking.id}/reject-application`, {
          method: 'POST',
          role: 'passenger',
          body: { applicationId: item.id },
        });
      } else {
        await apiRequest(`/api/passenger/bookings/${booking.id}/reject-offer`, {
          method: 'POST',
          role: 'passenger',
          body: { offerId: effectiveApiOfferId },
        });
        if (effectiveCloudPartnerId) {
          void rejectInstantOfferInFirestore(booking.id, effectiveCloudPartnerId).catch(() => {});
        }
      }
      toast.info(tr(lang, 'Offer declined', 'آفر مسترد کر دی گئی'));
      await onRefreshBookings();
    } catch {
      // ignore
    } finally {
      setOfferBusyId(null);
    }
  };

  // Camera starts closely on pickup and smoothly zooms out via StreetMap's searchingRadarPickup prop
  const focusTarget: MapFocusTarget | null = null;

  const requestedCategory = useMemo(
    () => normalizeFleetCategoryId(booking.vehicle_category_id, booking.vehicle_category_name),
    [booking.vehicle_category_id, booking.vehicle_category_name]
  );
  const requestedCategoryLabel = useMemo(
    () => getFleetCategoryShortLabel(booking.vehicle_category_id, booking.vehicle_category_name, lang),
    [booking.vehicle_category_id, booking.vehicle_category_name, lang]
  );

  // Fetch real online drivers within geographic reach & matching vehicle family (skipped when Railway offline — Firestore onlinePartners streams live)
  const fetchNearbyDrivers = useCallback(async () => {
    if (isExpressBackendKnownOffline()) return;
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
      const res = await apiRequest<{ drivers: NearbyDriver[] }>(`/api/drivers/nearby?${q.toString()}`, {
        timeoutMs: 3000,
      });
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
    }, 3500);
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
        name: op.displayName || 'Captain',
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
          id: pm.id,
          name: (pm.name && pm.name !== 'PRO' ? pm.name : prev?.name) || 'Captain',
          lat: pm.lat,
          lng: pm.lng,
          vehicle: pm.vehicle || prev?.vehicle,
          vehicleCategoryId: pm.vehicleCategoryId || prev?.vehicleCategoryId,
          distanceKm: pm.distanceKm ?? prev?.distanceKm,
          avatarUrl: pm.avatarUrl || prev?.avatarUrl || null,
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
      ? enriched.filter((pm) =>
          isRideEligibleForPartner({
            bookingMode: booking.booking_mode,
            serviceType: booking.service_type,
            rideCategoryId: booking.vehicle_category_id,
            rideCategoryName: booking.vehicle_category_name,
            partnerCategoryId: pm.vehicleCategoryId,
            partnerVehicleName: pm.vehicle,
            allowUncategorizedForOpenPickAndDrop: true,
            partnerAcceptLowerCategories: true,
          })
        )
      : enriched;

    return {
      matchingCaptains: matching,
      allNearbyCaptains: enriched,
    };
  }, [onlinePartners, partnerMarkers, requestedCategory, booking.booking_mode, booking.service_type, booking.vehicle_category_id, booking.vehicle_category_name, pickup.lat, pickup.lng]);

  const { uiControls } = useTheme();
  const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;
  // Drivers shown on map & live radar (when Broadcast All is ON show all nearby captains; otherwise prefer matching category with fallback)
  const displayedCaptains = broadcastAllRides
    ? allNearbyCaptains
    : matchingCaptains.length > 0
    ? matchingCaptains
    : allNearbyCaptains;

  // Live captain dispatch statuses (Offer / Calling / Viewing / Notified) synced onto both map cars & feed
  const elapsedSec = TOTAL_SEARCH_SECONDS - secondsLeft;
  const captainDispatchFeed = useMemo(() => {
    const cycle = Math.floor(elapsedSec / 4);
    const offerByName = new Map<string, UnifiedCaptainOffer>();
    for (const offer of incomingOffers) {
      const key = formatShortCaptainName(offer.partnerName).toLowerCase();
      if (key && !offerByName.has(key)) offerByName.set(key, offer);
    }
    return displayedCaptains.slice(0, 12).map((cap, idx) => {
      const short = formatShortCaptainName(cap.name).toLowerCase();
      const matchedOffer = offerByName.get(short);
      if (matchedOffer) {
        return {
          ...cap,
          avatarUrl: matchedOffer.partnerAvatarUrl || cap.avatarUrl,
          dispatchState: 'offer' as const,
          offerAmountPkr: matchedOffer.amountPkr,
        };
      }
      if (idx >= 8) {
        return {
          ...cap,
          dispatchState: 'notified' as const,
        };
      }
      const totalVisible = Math.min(displayedCaptains.length, 8);
      const activeCallIdx = totalVisible > 0 ? cycle % totalVisible : 0;
      const state: 'calling' | 'notified' =
        totalVisible === 1 || idx === activeCallIdx ? 'calling' : 'notified';
      return {
        ...cap,
        dispatchState: state,
      };
    });
  }, [displayedCaptains, elapsedSec, incomingOffers]);

  const mapSearchCaptains = useMemo(() => {
    const byId = new Map(captainDispatchFeed.map((c) => [c.id, c]));
    return displayedCaptains.map((cap) => byId.get(cap.id) || cap);
  }, [displayedCaptains, captainDispatchFeed]);

  const callingCaptains = captainDispatchFeed.filter((c) => c.dispatchState === 'calling');
  const callingCount = callingCaptains.length;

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

  // Progressive radar zoom-out is handled cleanly inside StreetMap via searchingRadarPickup
  // (starts close on pickup, smoothly zooms out as searching expands, and stops immediately on touch).

  const searchingPhrases = [
    tr(lang, 'Ringing nearest Captains around pickup...', 'قریب ترین کیپٹنز کو کال/رِنگ جا رہی ہے...'),
    tr(lang, 'Captains are reviewing your fare offer...', 'کیپٹنز آپ کا کرایہ اور روٹ دیکھ رہے ہیں...'),
    tr(lang, 'Awaiting Captain acceptance or offer...', 'کیپٹن کے قبول کرنے یا آفر کا انتظار ہے...'),
    tr(lang, 'Expanding radar for fastest pickup...', 'تیز ترین پک اپ کے لیے تلاش جاری ہے...'),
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

  const handleExecuteCancel = async (reasonCode?: string, reasonText?: string) => {
    setCancelling(true);
    try {
      await onCancelBooking(reasonCode, reasonText);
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
          partnerMarkers={mapSearchCaptains}
          partnerDisplayMode="public_category"
          focusTarget={focusTarget}
          fitPadding={{
            top: 76,
            bottom: Math.round((typeof window !== 'undefined' ? window.innerHeight : 760) * (sheetExpanded ? 0.62 : 0.36)),
            left: 28,
            right: 28,
          }}
          searchingRadarPickup={
            incomingOffers.length === 0 && isValidGpsCoord(pickup.lat, pickup.lng)
              ? { lat: pickup.lat, lng: pickup.lng }
              : null
          }
          showDemandLayer={false}
          hideMapControls
          controlsLayout="compact-picker"
          fullBleed
          heightClass="h-full w-full"
        />
      </div>

      {/* 2. TOP FLOATING LIVE RADAR STATUS HEADER (Dedicated Pro Radar Capsule for Express Map) */}
      <header className="relative z-20 p-3 sm:p-4 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            className={`pr-no-3d pr-pop-btn w-10 h-10 backdrop-blur-xl border flex items-center justify-center shadow-lg transition-colors cursor-pointer ${
              isExpressMode
                ? 'rounded-full bg-[#12151C]/92 border-[#D4A017]/50 text-[#F5D061] hover:brightness-110'
                : isDark
                ? 'rounded-xl bg-ds-obsidian/92 border-zinc-700 text-white hover:border-ds-gold-deep'
                : 'rounded-xl bg-white/95 border-zinc-200 text-ds-text hover:border-ds-gold-deep'
            }`}
            title={tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}
          >
            <ArrowLeft className="w-4.5 h-4.5 rtl:rotate-180" />
          </button>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto flex-wrap justify-end">
          <div
            className={`px-3.5 py-2 backdrop-blur-xl border text-xs font-extrabold shadow-lg flex items-center gap-2 ${
              isExpressMode
                ? 'rounded-full bg-[#0D0F16]/94 border-[#D4A017]/50 text-white shadow-[0_10px_28px_rgba(0,0,0,0.4)]'
                : isDark
                ? 'rounded-xl bg-ds-obsidian/92 border-ds-gold/50 text-white'
                : 'rounded-xl bg-white/95 border-zinc-200 text-ds-text'
            }`}
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-80 ${isExpressMode ? 'bg-[#F4C430]' : 'bg-emerald-500'}`} />
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${isExpressMode ? 'bg-[#F4C430]' : 'bg-emerald-500'}`} />
            </span>
            {isExpressMode && (
              <span className="px-1.5 py-0.5 rounded bg-[#F4C430]/20 text-[#F5D061] text-[9.5px] font-black tracking-wider uppercase">
                PRO RADAR
              </span>
            )}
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
                  key={offer.dedupeKey}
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
                          <span dir="auto" className="font-extrabold text-sm truncate">{offer.partnerName}</span>
                          <span dir="ltr" className="inline-flex items-center gap-0.5 text-ds-micro font-mono font-bold text-ds-gold shrink-0">
                            <Star className="w-3 h-3 fill-ds-gold-bright text-ds-gold-bright" />
                            {offer.partnerRating.toFixed(1)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-ds-micro font-semibold text-zinc-500 dark:text-zinc-400 min-w-0">
                          <span dir="auto" className="truncate">{offer.vehicleName}</span>
                          {offer.vehicleNumber ? (
                            <span dir="ltr" className="shrink-0 uppercase">· {offer.vehicleNumber}</span>
                          ) : null}
                          <span dir="ltr" className="shrink-0 tabular-nums">· {offer.etaMin}m</span>
                        </div>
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
                      className="pr-no-3d pr-no-recolor col-span-2 min-h-ds-touch rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 hover:brightness-105 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-[0_8px_22px_rgba(16,185,129,0.48)] border border-emerald-300/60"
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

      {/* 4. RADAR SCANNING RINGS CENTERED CLEANLY OVER PICKUP IN OPEN UPPER MAP */}
      {incomingOffers.length === 0 && (
        <div className="absolute inset-x-0 top-0 bottom-[34dvh] pointer-events-none flex items-center justify-center z-10 overflow-hidden">
          {isExpressMode && (
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 7, repeat: Infinity, ease: 'linear' }}
              className="absolute w-44 h-44 rounded-full border-2 border-dashed border-[#D4A017]/50 shadow-[0_0_40px_rgba(212,160,23,0.18)]"
            />
          )}
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              initial={{ scale: 0.6, opacity: 0.68 }}
              animate={{ scale: [0.8, isExpressMode ? 2.85 : 2.55], opacity: [0.68, 0] }}
              transition={{
                duration: isExpressMode ? 2.4 : 2.8,
                repeat: Infinity,
                ease: 'easeOut',
                delay: i * (isExpressMode ? 0.8 : 0.9),
              }}
              className={`absolute w-32 h-32 rounded-full border-2 ${
                isExpressMode
                  ? i % 2 === 0
                    ? 'border-[#F4C430]/60 bg-[#F4C430]/[0.04]'
                    : 'border-[#D4A017]/45'
                  : i % 2 === 0
                  ? 'border-emerald-500/45'
                  : 'border-ds-gold-deep/45'
              }`}
            />
          ))}
        </div>
      )}

      {/* 5. SLIM BOTTOM LIVE CAPTAIN RADAR SHEET + "VIEWING YOUR REQUEST" STRIP */}
      <div
        className={`relative z-20 mt-auto flex flex-col items-center ${
          isExpressMode
            ? 'px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]'
            : 'px-0 sm:px-4 pb-0 sm:pb-4'
        }`}
      >
        {cloudSyncWarning && (
          <div className="w-full max-w-lg mb-1.5 px-3.5 py-2 rounded-2xl border border-amber-500/60 bg-amber-500/15 backdrop-blur-xl text-amber-900 dark:text-amber-200 text-[11.5px] font-bold flex items-center gap-2 shadow-sm">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="leading-snug">{cloudSyncWarning}</span>
          </div>
        )}
        {callingCaptains.length > 0 && incomingOffers.length === 0 && (
          <button
            type="button"
            onClick={() => setSheetExpanded((v) => !v)}
            className={`pr-no-3d w-full max-w-lg mb-1.5 px-4 py-2 rounded-2xl border backdrop-blur-xl flex items-center justify-between gap-2.5 shadow-md transition-all cursor-pointer ${
              isDark
                ? 'bg-[#12151E]/90 border-white/15 text-white'
                : 'bg-white/92 border-zinc-200/90 text-[#0D0D10]'
            }`}
          >
            <div className="min-w-0 flex items-center gap-2 text-start">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="text-[12.5px] font-bold truncate">
                {tr(
                  lang,
                  `Alerting ${formatShortCaptainName(callingCaptains[0].name)}${displayedCaptains.length > 1 ? ` & ${displayedCaptains.length - 1} online` : ''}…`,
                  `${formatShortCaptainName(callingCaptains[0].name)}${displayedCaptains.length > 1 ? ` اور ${displayedCaptains.length - 1} دیگر` : ''} کو رائیڈ الرٹ بھیجا جا رہا ہے…`
                )}
              </span>
            </div>
            <div className="flex items-center -space-x-1.5 shrink-0">
              {callingCaptains.slice(0, 3).map((cap) => (
                <div
                  key={`strip-${cap.id}`}
                  className="w-6 h-6 rounded-full border-2 border-white dark:border-[#12151E] bg-zinc-200 dark:bg-zinc-800 text-[10px] font-black flex items-center justify-center overflow-hidden shadow-xs"
                  title={formatShortCaptainName(cap.name)}
                >
                  {cap.avatarUrl ? (
                    <img src={cap.avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span>{formatShortCaptainName(cap.name).charAt(0).toUpperCase()}</span>
                  )}
                </div>
              ))}
            </div>
          </button>
        )}

        <div
          className={`w-full max-w-lg min-h-0 overflow-y-auto overscroll-contain transition-[max-height] duration-300 space-y-2 ${
            sheetExpanded ? 'max-h-[72dvh]' : 'max-h-[36dvh]'
          } ${
            isExpressMode
              ? isDark
                ? 'rounded-[1.9rem] border border-[#D4A017]/45 bg-[#0B0D13]/96 text-white shadow-[0_20px_54px_rgba(0,0,0,0.68)] backdrop-blur-2xl px-4 pt-2 pb-3.5'
                : 'rounded-[1.9rem] border border-[#D4A017]/40 bg-white/96 text-ds-text shadow-[0_20px_50px_rgba(13,20,33,0.28)] backdrop-blur-2xl px-4 pt-2 pb-3.5'
              : isDark
              ? 'rounded-t-[1.5rem] sm:rounded-ds-3xl border-t sm:border shadow-[0_-12px_36px_rgba(0,0,0,0.22)] px-3.5 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#12141B]/98 border-ds-gold/40 text-white'
              : 'rounded-t-[1.5rem] sm:rounded-ds-3xl border-t sm:border shadow-[0_-12px_36px_rgba(0,0,0,0.22)] px-3.5 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white/[0.99] border-zinc-200 text-ds-text'
          }`}
        >
          {/* Compact Grab Handle & Expand Toggle */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setSheetExpanded((v) => !v)}
              aria-label={sheetExpanded ? tr(lang, 'Collapse panel', 'پینل چھوٹا کریں') : tr(lang, 'Expand panel', 'پینل بڑا کریں')}
              className="pr-no-3d px-6 py-0.5 flex items-center gap-1.5 cursor-pointer"
            >
              <span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 block" />
              {sheetExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </button>
          </div>

          {/* Slim Header Row: Radar Status + Countdown + Offered Fare */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="pr-no-recolor relative w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 text-white flex items-center justify-center font-black shadow-[0_4px_14px_rgba(16,185,129,0.4)] shrink-0">
                <Radio className="w-4 h-4 animate-pulse" />
              </div>

              <div className="min-w-0">
                <h3 className="font-display text-[14px] sm:text-[15px] font-extrabold tracking-tight leading-tight truncate">
                  {incomingOffers.length > 0
                    ? tr(
                        lang,
                        `${incomingOffers.length} Captain Offer${incomingOffers.length > 1 ? 's' : ''} Received!`,
                        `کیپٹن کی ${incomingOffers.length} آفر آ گئی!`
                      )
                    : isTimedOut
                    ? tr(lang, '2:00 Min Search Complete', '2 منٹ کی تلاش مکمل ہو گئی')
                    : tr(lang, 'Searching Nearby Captains...', 'قریبی کیپٹنز تلاش کیے جا رہے ہیں...')}
                </h3>
                <p className={`text-[11px] leading-snug truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {incomingOffers.length > 0
                    ? tr(
                        lang,
                        'Tap "Accept Captain" on the card above to confirm your ride.',
                        'رائیڈ شروع کرنے کے لیے اوپر کارڈ پر "کیپٹن قبول کریں" دبائیں۔'
                      )
                    : isTimedOut
                    ? tr(lang, 'Extend timer, boost fare, or cancel ride.', 'وقت بڑھائیں، کرایہ بڑھائیں یا رائیڈ کینسل کریں۔')
                    : currentPhrase}
                </p>
              </div>
            </div>

            <div className="text-end shrink-0 flex flex-col items-end">
              <div
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-black border ${
                  isTimedOut
                    ? 'bg-red-500/15 border-red-500 text-red-500'
                    : isDark
                    ? 'bg-zinc-900 border-emerald-500/50 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
              <div className="font-mono font-black text-[14.5px] text-ds-gold-deep dark:text-ds-gold-bright tabular-nums mt-0.5">
                Rs {currentFare.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Ultra-Slim Progress Bar */}
          <div className="w-full bg-zinc-200 dark:bg-zinc-800 rounded-full h-1 overflow-hidden">
            <motion.div
              className={`h-full transition-all duration-300 ${
                isTimedOut ? 'bg-red-500' : 'bg-gradient-to-r from-emerald-500 via-emerald-400 to-ds-gold'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Slim 1-Line Live Captain & Route Summary Bar (Tap to expand captain feed & full route) */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSheetExpanded((v) => !v)}
              className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 transition-colors ${
                isDark
                  ? 'bg-ds-obsidian-elevated border-white/10 text-zinc-200 hover:border-ds-gold/50'
                  : 'bg-ds-canvas-soft border-zinc-200 text-ds-text hover:border-ds-gold/60'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 truncate">
                <PhoneCall className="w-3 h-3 animate-pulse shrink-0" />
                <span className="truncate">
                  {displayedCaptains.length > 0
                    ? tr(
                        lang,
                        `Alerting ${callingCount} · ${displayedCaptains.length} Online`,
                        `الرٹ ${callingCount} · ${displayedCaptains.length} آن لائن`
                      )
                    : tr(lang, `Live Radar ON · ${requestedCategoryLabel}`, `لائیو ریڈار آن · ${requestedCategoryLabel}`)}
                </span>
              </span>
              <span className="text-[10px] text-ds-gold-deep dark:text-ds-gold-bright font-extrabold shrink-0">
                {sheetExpanded ? tr(lang, 'Less ▼', 'کم ▼') : tr(lang, 'Details ▲', 'تفصیل ▲')}
              </span>
            </button>
          </div>

          {/* Expandable Captain Feed & Route Breakdown (Shown cleanly when sheetExpanded is open) */}
          {sheetExpanded && (
            <div className="space-y-2 pt-0.5">
              {captainDispatchFeed.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pr-hide-scrollbar pb-0.5 snap-x">
                  {captainDispatchFeed.map((cap) => {
                    const isCalling = cap.dispatchState === 'calling';
                    const isOffer = cap.dispatchState === 'offer';
                    return (
                      <div
                        key={cap.id}
                        className={`snap-start shrink-0 rounded-xl border px-2.5 py-1.5 min-w-[10.5rem] max-w-[13rem] flex items-center gap-2 ${
                          isCalling
                            ? isDark
                              ? 'bg-emerald-950/45 border-emerald-500/55'
                              : 'bg-emerald-50/90 border-emerald-300'
                            : isOffer
                            ? isDark
                              ? 'bg-amber-950/35 border-ds-gold/50'
                              : 'bg-amber-50 border-amber-300'
                            : isDark
                            ? 'bg-ds-obsidian-soft border-white/10'
                            : 'bg-white border-zinc-200'
                        }`}
                      >
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                            isCalling
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : isOffer
                              ? 'bg-ds-gold-bright text-ds-text'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {isCalling ? (
                            <PhoneCall className="w-3.5 h-3.5 animate-bounce" />
                          ) : isOffer ? (
                            <Zap className="w-3.5 h-3.5" />
                          ) : (
                            <CarFront className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-extrabold truncate">
                            {formatShortCaptainName(cap.name)}
                            {cap.vehicle ? ` · ${cap.vehicle}` : ''}
                          </span>
                          <span
                            className={`block text-[10px] font-bold truncate ${
                              isCalling
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isOffer
                                ? 'text-ds-gold-deep dark:text-ds-gold-bright'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {isCalling
                              ? tr(lang, `Alerting · ${cap.distanceKm} km`, `الرٹ جا رہا ہے · ${cap.distanceKm} km`)
                              : isOffer
                              ? tr(lang, `Offer Rs ${cap.offerAmountPkr || ''} · ${cap.distanceKm} km`, `آفر Rs ${cap.offerAmountPkr || ''} · ${cap.distanceKm} km`)
                              : tr(lang, `Notified · ${cap.distanceKm} km`, `اطلاع بھیجی · ${cap.distanceKm} km`)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setDetailsExpanded((v) => !v)}
                  className={`w-full px-3 py-1.5 rounded-xl border text-xs flex items-center justify-between transition-colors ${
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
                    {detailsExpanded ? tr(lang, 'Hide ▲', 'چھپائیں ▲') : tr(lang, 'Route ▼', 'روٹ ▼')}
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
                        className={`p-2.5 rounded-xl border space-y-1.5 ${
                          isDark ? 'bg-ds-obsidian-elevated border-white/10 text-zinc-200' : 'bg-white border-zinc-200 text-ds-text'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold text-zinc-500 block uppercase">
                              {tr(lang, 'Pickup', 'پک اپ')}
                            </span>
                            <span className="font-semibold break-words block">{booking.pickup_address}</span>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 rounded-full bg-red-600 mt-1 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold text-zinc-500 block uppercase">
                              {tr(lang, 'Drop-off', 'منزل')}
                            </span>
                            <span className="font-semibold break-words block">{booking.dropoff_address}</span>
                          </div>
                        </div>
                        <div className="border-t border-zinc-200 dark:border-zinc-800 pt-1.5 flex items-center justify-between text-[11px]">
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
            </div>
          )}

          {/* ACTION BUTTONS: COMPACT QUICK BOOST (+50 / +100) OR CANCEL */}
          <div className="pt-0.5 space-y-1.5">
            {!isTimedOut ? (
              <div className="grid grid-cols-12 gap-2">
                <button
                  type="button"
                  disabled={boosting}
                  onClick={() => handleBoost(50)}
                  className="pr-no-3d pr-no-recolor col-span-4 min-h-[40px] py-2 px-2 rounded-xl font-extrabold text-xs shadow-sm flex items-center justify-center gap-1"
                  style={{
                    background: 'linear-gradient(180deg, #F5CA42 0%, #D4A017 100%)',
                    color: '#0D0D10',
                  }}
                >
                  {boosting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <TrendingUp className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>+Rs 50</span>
                </button>

                <button
                  type="button"
                  disabled={boosting}
                  onClick={() => handleBoost(100)}
                  className="pr-no-3d pr-no-recolor col-span-4 min-h-[40px] py-2 px-2 rounded-xl font-extrabold text-xs shadow-[0_4px_14px_rgba(16,185,129,0.35)] bg-gradient-to-br from-emerald-400 via-emerald-500 to-emerald-600 text-white flex items-center justify-center gap-1"
                >
                  <Zap className="w-3.5 h-3.5 fill-white" />
                  <span>+Rs 100</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className={`pr-no-3d col-span-4 min-h-[40px] py-2 px-2 rounded-xl border-2 font-bold text-xs flex items-center justify-center gap-1 transition-colors ${
                    isDark
                      ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-red-500 hover:text-red-400'
                      : 'border-zinc-300 bg-white text-zinc-800 hover:border-red-500 hover:text-red-600'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Cancel', 'کینسل')}</span>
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

      {/* 6. CANCELLATION REASON MODAL */}
      <CancellationReasonModal
        isOpen={showCancelModal}
        role="passenger"
        booking={booking}
        config={config}
        lang={lang}
        busy={cancelling}
        onClose={() => setShowCancelModal(false)}
        onConfirmCancel={async (reasonCode, reasonText) => {
          await handleExecuteCancel(reasonCode, reasonText);
        }}
      />
    </div>
  );
};
