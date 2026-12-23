import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MapPin,
  MessageSquare,
  PhoneIncoming,
  PhoneOff,
  ShieldCheck,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { StreetMap } from './StreetMap';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { tr } from '../i18n/translations';
import {
  apiRequest,
  getRoleToken,
  isExpressBackendKnownOffline,
  isLocalOnlySessionToken,
  isNotFoundOrOfflineError,
} from '../utils/api';
import { extractShortAreaName, isInstantBookingExpired } from '../utils/bookingExpiry';
import { isRideEligibleForPartner, resolveInstantVehicleCommissionPct } from '../utils/fleetCategory';
import { useInAppBackHandler } from '../utils/inAppHistory';
import {
  playRideBell,
  stopRideBell,
  unlockRideBellAudio,
  type RideBellSoundId,
} from '../utils/rideBell';
import type {
  Booking,
  DemandMapData,
  Language,
  PartnerProfile,
  PublicConfig,
  ServiceZone,
} from '../types';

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
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PASSENGER_AVATARS[h % PASSENGER_AVATARS.length];
}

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

export interface DriverIncomingCallOverlayProps {
  lang: Language;
  config: PublicConfig | null;
  profile: PartnerProfile;
  approved: boolean;
  isBusyOnRoad: boolean;
  instantOptIn: boolean;
  callAlertEnabled: boolean;
  driverRingDurationSec: number;
  incomingRide: Booking | null;
  partnerName: string;
  partnerPhone?: string;
  partnerSelfieUrl?: string;
  zones?: ServiceZone[];
  demandData?: DemandMapData | null;
  bellSound: RideBellSoundId;
  onChangeBellSound: (sound: RideBellSoundId) => void;
  onDismiss: (rideId?: string, declined?: boolean) => void;
  onAcceptedRide: (acceptedRide: Booking) => void;
  onRefresh: () => Promise<void>;
  onGoToDocs: () => void;
}

export const DriverIncomingCallOverlay: React.FC<DriverIncomingCallOverlayProps> = ({
  lang,
  config,
  profile,
  approved,
  isBusyOnRoad,
  instantOptIn,
  callAlertEnabled,
  driverRingDurationSec,
  incomingRide,
  partnerName,
  partnerPhone,
  partnerSelfieUrl,
  zones = [],
  demandData = null,
  bellSound,
  onChangeBellSound,
  onDismiss,
  onAcceptedRide,
  onRefresh,
  onGoToDocs,
}) => {
  const { uiControls } = useTheme();
  const toast = useToast();
  const {
    firebaseUser,
    acceptAvailableRideInFirestore,
    submitInstantOfferInFirestore,
  } = useFirebase();

  const isCallAlertActive = callAlertEnabled !== false && Number(driverRingDurationSec) !== 0;
  const effectiveRingSec = !isCallAlertActive
    ? 0
    : [5, 10, 15, 20].includes(Number(driverRingDurationSec))
    ? Number(driverRingDurationSec)
    : 10;

  const [negotiatedFare, setNegotiatedFare] = useState<number>(500);
  const [ringSecondsLeft, setRingSecondsLeft] = useState<number>(effectiveRingSec);
  const [busyAction, setBusyAction] = useState<'accept' | 'decline' | null>(null);
  const [incomingNavMetrics, setIncomingNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const bellSoundRef = useRef(bellSound);
  bellSoundRef.current = bellSound;

  const driverGps =
    Number.isFinite(Number(profile.current_lat)) &&
    Number.isFinite(Number(profile.current_lng)) &&
    (Math.abs(Number(profile.current_lat)) > 0.001 ||
      Math.abs(Number(profile.current_lng)) > 0.001)
      ? { lat: Number(profile.current_lat), lng: Number(profile.current_lng) }
      : null;

  const broadcastAllRides = uiControls?.broadcastAllRidesToAllDrivers !== false;

  const isEligible = Boolean(
    incomingRide &&
      incomingRide.booking_mode === 'go_now' &&
      !incomingRide.partner_id &&
      !isInstantBookingExpired(incomingRide, nowMs) &&
      (broadcastAllRides ||
        isRideEligibleForPartner({
          bookingMode: incomingRide.booking_mode,
          serviceType: incomingRide.service_type,
          rideCategoryId: incomingRide.vehicle_category_id,
          rideCategoryName: incomingRide.vehicle_category_name,
          partnerCategoryId: profile.vehicle_category_id,
          partnerVehicleName: profile.vehicle_name,
          allowUncategorizedForOpenPickAndDrop: true,
          partnerAcceptLowerCategories: profile.accept_lower_categories !== 0,
        }))
  );

  const shouldShow = Boolean(
    isCallAlertActive &&
      effectiveRingSec > 0 &&
      !isBusyOnRoad &&
      profile.is_online === 1 &&
      instantOptIn &&
      incomingRide &&
      isEligible
  );

  // Sync fare & timer whenever a new incoming ride arrives
  useEffect(() => {
    if (!incomingRide) return;
    setNegotiatedFare(Math.max(150, Math.round(Number(incomingRide.proposed_fare_pkr || 500))));
    setRingSecondsLeft(effectiveRingSec);
    setBusyAction(null);
    setIncomingNavMetrics(null);
  }, [incomingRide?.id, effectiveRingSec]);

  // Keep expiry check fresh while modal is open
  useEffect(() => {
    if (!shouldShow) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 3000);
    return () => window.clearInterval(t);
  }, [shouldShow]);

  // Dismiss cleanly if ride became ineligible / expired / taken / driver went offline
  useEffect(() => {
    if (!incomingRide) return;
    if (!isEligible || profile.is_online !== 1 || isBusyOnRoad || !instantOptIn || !isCallAlertActive) {
      stopRideBell();
      onDismiss(incomingRide.id, false);
    }
  }, [
    incomingRide?.id,
    isEligible,
    profile.is_online,
    isBusyOnRoad,
    instantOptIn,
    isCallAlertActive,
    onDismiss,
  ]);

  // Audible ringtone, vibration & countdown timer
  useEffect(() => {
    if (!shouldShow || !incomingRide) return;
    const activeRideId = incomingRide.id;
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
              // ignore browser vibrate restrictions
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
      onDismiss(activeRideId, false);
    }, durationSec * 1000);

    return () => {
      if (vibTimer !== null) window.clearInterval(vibTimer);
      window.clearInterval(secTimer);
      window.clearTimeout(stopRingTimeout);
      stopRideBell();
    };
  }, [shouldShow, incomingRide?.id, effectiveRingSec, onDismiss]);

  useInAppBackHandler(shouldShow, () => {
    if (!incomingRide) return;
    stopRideBell();
    onDismiss(incomingRide.id, false);
  });

  if (!shouldShow || !incomingRide) return null;

  const baseFare = Math.max(150, Math.round(Number(incomingRide.proposed_fare_pkr || 500)));
  const driverPickupKm = driverGps
    ? haversineDistanceKm(
        driverGps.lat,
        driverGps.lng,
        incomingRide.pickup_lat,
        incomingRide.pickup_lng
      ).toFixed(1)
    : '1.2';
  const ringPct = Math.max(4, Math.round((ringSecondsLeft / Math.max(1, effectiveRingSec)) * 100));
  const pickupShort = extractShortAreaName(incomingRide.pickup_address) || incomingRide.pickup_address;
  const dropoffShort = extractShortAreaName(incomingRide.dropoff_address) || incomingRide.dropoff_address;
  const tripKm = Number(incomingRide.distance_km || 5).toFixed(1);
  const rideShortCode = `PR-${String(incomingRide.id || '6494').slice(-4).toUpperCase()}`;
  const passengerDisplay = incomingRide.passenger_name || tr(lang, 'Passenger', 'مسافر');
  const isCounterOffer = negotiatedFare !== baseFare;

  const handleDecline = async () => {
    if (busyAction) return;
    stopRideBell();
    setBusyAction('decline');
    const rideId = incomingRide.id;
    try {
      await apiRequest(`/api/partner/requests/${rideId}/skip`, {
        method: 'POST',
        role: 'partner',
      }).catch(() => {});
    } finally {
      setBusyAction(null);
      onDismiss(rideId, true);
    }
  };

  const handleAcceptOrOffer = async (withQuickReply = false) => {
    if (busyAction) return;
    stopRideBell();
    setBusyAction('accept');
    const rideId = incomingRide.id;
    const chosenFare = Math.max(150, Math.round(negotiatedFare));
    const partnerTk = getRoleToken('partner');
    const offlineOrLocal = isExpressBackendKnownOffline() || isLocalOnlySessionToken(partnerTk);

    try {
      // Direct Accept when driver accepts passenger's exact proposed fare
      if (chosenFare === baseFare) {
        const tryCloudAccept = async () =>
          acceptAvailableRideInFirestore(rideId, {
            partnerName,
            partnerPhone: partnerPhone || profile.reference_phone || '',
            partnerVehicleName: profile.vehicle_name,
            partnerVehicleNumber: profile.vehicle_number,
            partnerSelfieUrl,
            agreedFarePkr: chosenFare,
          });

        if (offlineOrLocal) {
          const ok = await tryCloudAccept().catch(() => false);
          if (ok) {
            const acceptedRide: Booking = {
              ...incomingRide,
              status: 'confirmed',
              agreed_fare_pkr: chosenFare,
              proposed_fare_pkr: chosenFare,
            };
            toast.success(
              withQuickReply
                ? tr(
                    lang,
                    'Sent "On my way" & accepted ride! Live navigation is ready.',
                    '"میں راستے میں ہوں" پیغام کے ساتھ رائیڈ قبول ہو گئی! لائیو میپ کھل رہا ہے۔'
                  )
                : tr(
                    lang,
                    `Instant Booking ${rideId} confirmed! Live navigation map is ready.`,
                    `فوری رائیڈ ${rideId} کنفرم ہو گئی! لائیو نیویگیشن میپ کھل گیا۔`
                  )
            );
            onDismiss(rideId, false);
            onAcceptedRide(acceptedRide);
            void onRefresh();
            return;
          }
        }

        try {
          const res = await apiRequest<{ confirmed?: boolean }>(
            `/api/partner/requests/${rideId}/accept`,
            {
              method: 'POST',
              role: 'partner',
              body: { cloudApproved: approved },
            }
          );
          if (res?.confirmed) {
            await tryCloudAccept().catch(() => false);
            const acceptedRide: Booking = {
              ...incomingRide,
              status: 'confirmed',
              agreed_fare_pkr: chosenFare,
              proposed_fare_pkr: chosenFare,
            };
            const matchedFleet = (config?.fleet || []).find(
              (f) => f.id === incomingRide.vehicle_category_id
            );
            const effCommPct = Number(
              incomingRide.commission_pct ??
                resolveInstantVehicleCommissionPct(matchedFleet, config)
            );
            toast.success(
              withQuickReply
                ? tr(
                    lang,
                    'Sent "On my way" & confirmed ride! Follow the live map to pickup.',
                    '"میں راستے میں ہوں" پیغام کے ساتھ رائیڈ کنفرم ہو گئی! پِک اپ کے لیے میپ فالو کریں۔'
                  )
                : effCommPct <= 0
                ? tr(
                    lang,
                    `Instant Booking ${rideId} confirmed (0% commission)! Live map opened.`,
                    `فوری رائیڈ ${rideId} کنفرم ہو گئی (0% کمیشن)! لائیو میپ کھل گیا۔`
                  )
                : tr(
                    lang,
                    `Instant Booking ${rideId} confirmed! Live map opened.`,
                    `فوری رائیڈ ${rideId} کنفرم ہو گئی! لائیو میپ کھل گیا۔`
                  )
            );
            onDismiss(rideId, false);
            onAcceptedRide(acceptedRide);
            void onRefresh();
            return;
          }
        } catch (err: any) {
          if (
            isNotFoundOrOfflineError(err) ||
            (Boolean(firebaseUser) && err?.status !== 400 && err?.status !== 403 && err?.status !== 409)
          ) {
            const ok = await tryCloudAccept().catch(() => false);
            if (ok) {
              const acceptedRide: Booking = {
                ...incomingRide,
                status: 'confirmed',
                agreed_fare_pkr: chosenFare,
                proposed_fare_pkr: chosenFare,
              };
              toast.success(
                tr(lang, `Instant Booking ${rideId} confirmed!`, `فوری رائیڈ ${rideId} کنفرم ہو گئی!`)
              );
              onDismiss(rideId, false);
              onAcceptedRide(acceptedRide);
              void onRefresh();
              return;
            }
          }
          if (err?.status === 403) {
            toast.error(err.message || tr(lang, 'Document verification required.', 'ڈاکومنٹس کی تصدیق ضروری ہے۔'));
            onDismiss(rideId, false);
            onGoToDocs();
            return;
          }
          toast.error(err?.message || tr(lang, 'Could not accept ride.', 'رائیڈ قبول نہیں ہو سکی۔'));
          onDismiss(rideId, false);
          return;
        }
      }

      // Counter-Offer path when driver adjusted fare with -50 / +50
      const sendCloudOffer = async () =>
        submitInstantOfferInFirestore(rideId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerVehicleName: profile.vehicle_name || '',
          partnerVehicleNumber: profile.vehicle_number || '',
          amountPkr: chosenFare,
          proposedBasePkr: baseFare,
          message: withQuickReply
            ? `Counter Offer: Rs. ${chosenFare.toLocaleString()} — On my way!`
            : `Counter Offer: Rs. ${chosenFare.toLocaleString()}`,
        });

      if (offlineOrLocal) {
        const cloudOffer = await sendCloudOffer().catch(() => ({ ok: false }));
        if (cloudOffer.ok) {
          toast.success(
            tr(
              lang,
              `Offer of Rs. ${chosenFare.toLocaleString()} sent to passenger! Waiting for confirmation.`,
              `Rs. ${chosenFare.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! منظوری کا انتظار ہے۔`
            )
          );
          onDismiss(rideId, false);
          void onRefresh();
          return;
        }
      }

      try {
        await apiRequest(`/api/partner/requests/${rideId}/offer`, {
          method: 'POST',
          role: 'partner',
          body: {
            amountPkr: chosenFare,
            cloudApproved: approved,
            message: withQuickReply ? 'On my way — fare offer' : undefined,
          },
        });
        await sendCloudOffer().catch(() => ({ ok: false }));
        toast.success(
          tr(
            lang,
            `Offer of Rs. ${chosenFare.toLocaleString()} sent to passenger!`,
            `Rs. ${chosenFare.toLocaleString()} کی آفر مسافر کو بھیج دی گئی!`
          )
        );
        onDismiss(rideId, false);
        void onRefresh();
      } catch (err: any) {
        if (
          isNotFoundOrOfflineError(err) ||
          (Boolean(firebaseUser) && err?.status !== 400 && err?.status !== 403)
        ) {
          const cloudOffer = await sendCloudOffer().catch(() => ({ ok: false }));
          if (cloudOffer.ok) {
            toast.success(
              tr(
                lang,
                `Offer of Rs. ${chosenFare.toLocaleString()} sent to passenger!`,
                `Rs. ${chosenFare.toLocaleString()} کی آفر مسافر کو بھیج دی گئی!`
              )
            );
            onDismiss(rideId, false);
            void onRefresh();
            return;
          }
        }
        toast.error(err?.message || tr(lang, 'Could not send fare offer.', 'آفر نہیں بھیجی جا سکی۔'));
        if (err?.status === 403) {
          onDismiss(rideId, false);
          onGoToDocs();
        }
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-pr-modal="true"
      dir={lang === 'ur' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[250] bg-[#080C14] text-white flex flex-col justify-between overflow-y-auto animate-in fade-in duration-200"
    >
      {/* Softly Dimmed Live Express Map Backdrop */}
      <div className="pointer-events-none fixed inset-0 opacity-40 saturate-50 contrast-125">
        <StreetMap
          pickup={{
            label: incomingRide.pickup_address,
            lat: incomingRide.pickup_lat,
            lng: incomingRide.pickup_lng,
          }}
          dropoff={{
            label: incomingRide.dropoff_address,
            lat: incomingRide.dropoff_lat,
            lng: incomingRide.dropoff_lng,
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
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#070B12]/90 via-[#0B111C]/75 to-[#070B12]/95 backdrop-blur-[2px]" />

      {/* Top Countdown Progress Line */}
      <div className="fixed top-0 inset-x-0 h-1 bg-white/10 z-30">
        <div
          className="h-full bg-gradient-to-r from-emerald-400 via-[#F4C430] to-rose-500 transition-all duration-700"
          style={{ width: `${ringPct}%` }}
        />
      </div>

      <div className="relative z-20 flex-1 flex flex-col items-center justify-between max-w-md w-full mx-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.1rem,env(safe-area-inset-bottom))] gap-3">
        {/* Top Header Capsule + Sound / Minimize */}
        <div className="w-full flex items-center justify-between gap-2 pt-1">
          <div className="pr-no-recolor inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-md shadow-lg min-w-0">
            <span className="w-6 h-6 rounded-full bg-emerald-500/25 border border-emerald-400/70 flex items-center justify-center shrink-0">
              <PhoneIncoming className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
            </span>
            <span className="text-[11px] font-extrabold text-zinc-100 truncate">
              {tr(lang, 'Incoming Go Now Call · Rider Calling', 'گو ناؤ رائیڈ کال · مسافر')}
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
              className="pr-no-recolor w-9 h-9 rounded-full bg-white/10 border border-white/20 text-ds-gold-bright flex items-center justify-center backdrop-blur-md cursor-pointer"
            >
              {bellSound === 'muted' ? (
                <VolumeX className="w-4 h-4 text-zinc-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                stopRideBell();
                onDismiss(incomingRide.id, false);
              }}
              aria-label={tr(lang, 'Minimize call', 'بند کریں')}
              className="pr-no-recolor w-9 h-9 rounded-full bg-white/10 border border-white/20 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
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
                src={getPassengerAvatar(incomingRide.passenger_id || incomingRide.id)}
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
              {tr(
                lang,
                `Incoming Call... · Ride #${rideShortCode}`,
                `آنے والی کال... · رائیڈ #${rideShortCode}`
              )}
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
                {tr(lang, 'Go Now Request', 'فوری رائیڈ')} ·{' '}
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
                  className={`pr-no-recolor px-2 py-0.5 rounded-lg font-mono text-[10.5px] font-black border cursor-pointer ${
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
              {incomingNavMetrics ? `${incomingNavMetrics.distanceKm} km` : `${driverPickupKm} km`}
              {' · '}
              {tripKm} km
            </span>
          </div>

          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-zinc-300">
            <span className="inline-flex items-center gap-1.5 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                {tr(
                  lang,
                  'Ride & call protected inside PRO RIDER AI',
                  'کال اور رائیڈ ایپ کے اندر مکمل محفوظ ہیں'
                )}
              </span>
            </span>
          </div>
        </div>

        {/* Big Circular Decline & Accept Call Buttons */}
        <div className="w-full flex items-center justify-around pt-1">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleDecline}
            className="pr-no-recolor flex flex-col items-center gap-1.5 group cursor-pointer disabled:opacity-60"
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
            disabled={busyAction !== null}
            onClick={() => handleAcceptOrOffer(false)}
            className="pr-no-recolor flex flex-col items-center gap-1.5 group cursor-pointer disabled:opacity-60"
          >
            <span className="w-16 h-16 rounded-full bg-emerald-500 group-hover:bg-emerald-400 border-2 border-emerald-200/60 text-white shadow-[0_0_30px_rgba(16,185,129,0.65)] flex items-center justify-center transition-transform group-active:scale-95">
              {busyAction === 'accept' ? (
                <Loader2 className="w-7 h-7 animate-spin" />
              ) : (
                <PhoneIncoming className="w-7 h-7" />
              )}
            </span>
            <span className="text-xs font-black text-white">
              {!isCounterOffer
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
          disabled={busyAction !== null}
          onClick={() => handleAcceptOrOffer(true)}
          className="pr-no-recolor w-full py-2.5 px-3.5 rounded-xl bg-white/8 hover:bg-white/12 border border-white/15 backdrop-blur-md text-[11px] font-semibold text-zinc-200 flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
        >
          <MessageSquare className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
          <span className="truncate">
            {tr(
              lang,
              'Accept & Reply ("I am arriving", "On my way")',
              'قبول کر کے پیغام بھیجیں ("میں پہنچ رہا ہوں")'
            )}
          </span>
        </button>
      </div>
    </div>
  );
};
