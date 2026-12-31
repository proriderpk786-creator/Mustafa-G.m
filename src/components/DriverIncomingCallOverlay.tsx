import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MessageSquare,
  PhoneIncoming,
  PhoneOff,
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
import { isRideEligibleForPartner } from '../utils/fleetCategory';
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
  onDismiss: (rideId?: string, declined?: boolean, reason?: 'timeout' | 'declined' | 'suppressed' | 'minimized' | 'offered') => void;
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
  const { firebaseUser, submitInstantOfferInFirestore } = useFirebase();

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
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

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
      onDismissRef.current(incomingRide.id, false, 'suppressed');
    }
  }, [
    incomingRide?.id,
    isEligible,
    profile.is_online,
    isBusyOnRoad,
    instantOptIn,
    isCallAlertActive,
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
      onDismissRef.current(activeRideId, false, 'timeout');
    }, durationSec * 1000);

    return () => {
      if (vibTimer !== null) window.clearInterval(vibTimer);
      window.clearInterval(secTimer);
      window.clearTimeout(stopRingTimeout);
      stopRideBell();
    };
  }, [shouldShow, incomingRide?.id, effectiveRingSec]);

  useInAppBackHandler(shouldShow, () => {
    if (!incomingRide) return;
    stopRideBell();
    onDismissRef.current(incomingRide.id, false, 'minimized');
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
      onDismiss(rideId, true, 'declined');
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
    const isExactMatch = chosenFare === baseFare;
    const offerMessage = withQuickReply
      ? `Rs. ${chosenFare.toLocaleString()} — On my way!`
      : isExactMatch
      ? `Accepted passenger fare: Rs. ${chosenFare.toLocaleString()}`
      : `Counter Offer: Rs. ${chosenFare.toLocaleString()}`;

    const offerSentToast = () => {
      window.dispatchEvent(
        new CustomEvent('pr:partner-offer-sent', {
          detail: { bookingId: rideId, amountPkr: chosenFare },
        })
      );
      toast.success(
        withQuickReply
          ? tr(
              lang,
              `Sent "On my way" + Rs. ${chosenFare.toLocaleString()} offer to passenger! Dashboard stays free until passenger accepts.`,
              `"میں راستے میں ہوں" کے ساتھ Rs. ${chosenFare.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کے قبول کرنے تک ڈیش بورڈ فری ہے۔`
            )
          : tr(
              lang,
              `Offer of Rs. ${chosenFare.toLocaleString()} sent to passenger! Your dashboard stays free until passenger accepts.`,
              `Rs. ${chosenFare.toLocaleString()} کی آفر مسافر کو بھیج دی گئی! مسافر کے قبول کرنے تک آپ کا ڈیش بورڈ فری ہے۔`
            )
      );
    };

    try {
      // ALWAYS send a pending offer first (InDrive offer-first model) — never lock the driver directly
      const sendCloudOffer = async () =>
        submitInstantOfferInFirestore(rideId, {
          partnerName,
          partnerPhone: partnerPhone || profile.reference_phone || '',
          partnerVehicleName: profile.vehicle_name || '',
          partnerVehicleNumber: profile.vehicle_number || '',
          amountPkr: chosenFare,
          proposedBasePkr: baseFare,
          message: offerMessage,
        });

      if (offlineOrLocal) {
        const cloudOffer = await sendCloudOffer().catch(() => ({ ok: false }));
        if (cloudOffer.ok) {
          offerSentToast();
          onDismiss(rideId, false, 'offered');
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
            message: offerMessage,
          },
        });
        await sendCloudOffer().catch(() => ({ ok: false }));
        offerSentToast();
        onDismiss(rideId, false, 'offered');
        void onRefresh();
      } catch (err: any) {
        if (
          isNotFoundOrOfflineError(err) ||
          (Boolean(firebaseUser) && err?.status !== 400 && err?.status !== 403 && err?.status !== 409)
        ) {
          const cloudOffer = await sendCloudOffer().catch(() => ({ ok: false }));
          if (cloudOffer.ok) {
            offerSentToast();
            onDismiss(rideId, false, 'offered');
            void onRefresh();
            return;
          }
        }
        toast.error(err?.message || tr(lang, 'Could not send fare offer.', 'آفر نہیں بھیجی جا سکی۔'));
        if (err?.status === 403) {
          onDismiss(rideId, false, 'suppressed');
          onGoToDocs();
        } else if (err?.status === 409) {
          onDismiss(rideId, false, 'declined');
          void onRefresh();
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
      className="fixed inset-0 z-[250] flex flex-col justify-between bg-[#080C14] overflow-hidden animate-in fade-in duration-200"
    >
      {/* Top Countdown Progress Strip */}
      <div className="fixed top-0 inset-x-0 h-1 bg-black/30 z-40">
        <div
          className="h-full bg-gradient-to-r from-emerald-400 via-[#F4C430] to-rose-500 transition-all duration-700"
          style={{ width: `${ringPct}%` }}
        />
      </div>

      {/* Upper ~44% Live Interactive Map Window (Clear, Unblurred Route Context) */}
      <div className="relative flex-1 min-h-[34vh] w-full overflow-hidden">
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
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/35 to-transparent" />

        {/* Top Floating Call Capsule + Sound & Minimize Controls */}
        <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 z-30 flex items-center justify-between gap-2 max-w-md mx-auto">
          <div className="pr-no-recolor inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B0E17]/90 border border-[#D4A017]/55 backdrop-blur-md shadow-xl min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="text-[11px] font-extrabold text-[#F5D266] truncate">
              {tr(lang, 'Incoming Go Now Call', 'آنے والی گو ناؤ کال')}
            </span>
            <span className="font-mono text-[11px] font-black text-white bg-white/12 px-2 py-0.5 rounded-full tabular-nums shrink-0">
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
              className="pr-no-recolor w-10 h-10 rounded-full bg-[#0B0E17]/88 border border-white/20 text-[#F5D266] flex items-center justify-center backdrop-blur-md shadow-lg cursor-pointer"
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
                onDismiss(incomingRide.id, false, 'minimized');
              }}
              aria-label={tr(lang, 'Minimize call', 'بند کریں')}
              className="pr-no-recolor w-10 h-10 rounded-full bg-[#0B0E17]/88 border border-white/20 text-white flex items-center justify-center backdrop-blur-md shadow-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Compact Incoming Call Sheet (Rises from Bottom Edge) */}
      <div className="relative z-30 w-full max-w-md mx-auto shrink-0 animate-in slide-in-from-bottom-6 duration-200">
        <div className="rounded-t-[1.85rem] border-t-2 border-x border-[#D4A017]/65 bg-[#FCF9F0] dark:bg-[#111520] text-[#0D0D10] dark:text-white shadow-[0_-18px_46px_rgba(0,0,0,0.45)] px-4 pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] space-y-3">
          {/* Drag Handle Bar */}
          <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto" />

          {/* Passenger Header + Avatar Rating + Fare */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-b from-[#F4C430] to-[#9E740B] shadow-md">
                  <img
                    src={getPassengerAvatar(incomingRide.passenger_id || incomingRide.id)}
                    alt={passengerDisplay}
                    className="w-full h-full rounded-full object-cover bg-zinc-900"
                  />
                </div>
                <span className="pr-no-recolor absolute -bottom-1 right-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#111520] border border-[#D4A017]/60 text-[#F5D266] text-[10px] font-black shadow">
                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                  <span>{Number((incomingRide as any).passenger_rating || 2.5).toFixed(1)}</span>
                </span>
              </div>

              <div className="min-w-0">
                <h3 className="font-display text-lg font-black tracking-tight text-[#0D0D10] dark:text-white truncate">
                  {passengerDisplay}
                </h3>
                <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                  {tr(lang, `Ride #${rideShortCode} • Go Now`, `رائیڈ #${rideShortCode} • فوری`)}
                </p>
              </div>
            </div>

            <div className="text-end shrink-0">
              <div className="font-display text-xl font-black tracking-tight text-[#9E740B] dark:text-[#F5D266] tabular-nums leading-none">
                Rs. {negotiatedFare.toLocaleString()}
              </div>
              <div className="text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                {tr(lang, 'Go Now', 'گو ناؤ')}
              </div>
            </div>
          </div>

          {/* Crisp Vertical PICKUP -> DROP-OFF Route Track */}
          <div className="rounded-2xl border border-[#EAE0C8] dark:border-white/10 bg-white dark:bg-white/[0.04] px-3 py-2.5 space-y-1.5 shadow-xs">
            <div className="flex items-start gap-2 min-w-0">
              <span className="mt-1 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[9.5px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {tr(lang, 'PICKUP', 'پِک اپ')} •{' '}
                  {incomingNavMetrics ? `${incomingNavMetrics.distanceKm} km` : `${driverPickupKm} km`}
                </div>
                <p dir="auto" className="text-[12.5px] font-extrabold text-[#0D0D10] dark:text-white leading-snug truncate">
                  {pickupShort}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 min-w-0 relative">
              <span className="absolute top-[-14px] start-[4.5px] w-[1.5px] h-4 bg-[#D4A017]/65" />
              <span className="mt-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-rose-500/20 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[9.5px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 tabular-nums">
                  {tr(lang, 'DROP-OFF', 'ڈراپ آف')} • {tripKm} km
                </div>
                <p dir="auto" className="text-[12.5px] font-extrabold text-[#0D0D10] dark:text-white leading-snug truncate">
                  {dropoffShort}
                </p>
              </div>
            </div>
          </div>

          {/* Dark Obsidian Request & Quick Counter-Fare Stepper Bar */}
          <div className="pr-no-recolor rounded-2xl bg-[#0B0E17] border border-[#D4A017]/45 px-3.5 py-2.5 text-white flex items-center justify-between gap-2 shadow-lg">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-extrabold text-[#F5D266] uppercase tracking-wider truncate">
                {tr(lang, 'Go Now Request', 'فوری رائیڈ آفر')}
              </div>
              <div className="flex items-center gap-1.5 text-[12px] font-black text-white mt-0.5 min-w-0">
                <span className="truncate max-w-[92px]">{pickupShort}</span>
                <ArrowRight className={`w-3 h-3 text-[#F4C430] shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                <span className="truncate max-w-[92px]">{dropoffShort}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {[-50, +50].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => setNegotiatedFare((f) => Math.max(150, f + delta))}
                  className={`pr-no-recolor min-h-[34px] px-2.5 rounded-full font-mono text-[11px] font-black border cursor-pointer active:scale-95 transition-transform ${
                    delta > 0
                      ? 'bg-emerald-500 border-emerald-400 text-white'
                      : 'bg-white/12 border-white/20 text-zinc-100'
                  }`}
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>
          </div>

          {/* Circular Phone-Call Decline & Accept Buttons */}
          <div className="flex items-center justify-around pt-0.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleDecline}
              className="pr-no-recolor flex flex-col items-center gap-1 group cursor-pointer disabled:opacity-60"
            >
              <span className="w-14 h-14 rounded-full bg-rose-600 group-hover:bg-rose-500 border-2 border-rose-300/60 text-white shadow-[0_6px_22px_rgba(225,29,72,0.45)] flex items-center justify-center transition-transform group-active:scale-95">
                <PhoneOff className="w-6 h-6" />
              </span>
              <span className="text-xs font-black text-[#0D0D10] dark:text-white">
                {tr(lang, 'Decline', 'کاٹیں')}
              </span>
              <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                {tr(lang, 'Decline Call', 'رائیڈ مسترد')}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleAcceptOrOffer(false)}
              className="pr-no-recolor flex flex-col items-center gap-1 group cursor-pointer disabled:opacity-60"
            >
              <span className="w-14 h-14 rounded-full bg-emerald-500 group-hover:bg-emerald-400 border-2 border-emerald-200/75 text-white shadow-[0_6px_24px_rgba(16,185,129,0.5)] flex items-center justify-center transition-transform group-active:scale-95">
                {busyAction === 'accept' ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <PhoneIncoming className="w-6 h-6" />
                )}
              </span>
              <span className="text-xs font-black text-[#0D0D10] dark:text-white">
                {!isCounterOffer
                  ? tr(lang, 'Accept', 'قبول کریں')
                  : tr(lang, `Offer ${negotiatedFare}`, `آفر ${negotiatedFare}`)}
              </span>
              <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {tr(lang, 'Send Offer', 'آفر بھیجیں')} • Rs. {negotiatedFare.toLocaleString()}
              </span>
            </button>
          </div>

          {/* Bottom 1-Tap Quick Reply Pill */}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleAcceptOrOffer(true)}
            className="pr-no-recolor w-full min-h-[42px] px-3.5 rounded-full bg-white dark:bg-white/[0.06] hover:bg-zinc-50 dark:hover:bg-white/10 border border-zinc-200 dark:border-white/15 text-[11px] font-extrabold text-[#0D0D10] dark:text-zinc-100 flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs disabled:opacity-60"
          >
            <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">
              {tr(
                lang,
                'Reply: “I am arriving” • “On my way”',
                'فوری پیغام بھیجیں: "میں آ رہا ہوں" • "راستے میں ہوں"'
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
