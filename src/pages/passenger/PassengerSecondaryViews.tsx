import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { VirtualWindowList } from '../../components/VirtualList';
import { switchToPortal, useInAppBackHandler } from '../../utils/inAppHistory';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Bell,
  Bookmark,
  CalendarCheck,
  CalendarDays,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Globe,
  Headphones,
  HelpCircle,
  History,
  ImagePlus,
  Info,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Moon,
  Navigation,
  Package,
  Phone,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  Route,
  ScanQrCode,
  Send,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Unlock,
  User as UserIcon,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  Wallet as WalletIcon,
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
import { markBookingCancelledLocally } from '../../utils/localRideCancel';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { CancellationReasonModal } from '../../components/CancellationReasonModal';
import { MonthlyAttendanceCalendar, resolvePackageTotalDays } from '../../components/MonthlyAttendanceCalendar';
import { LuxuryMonogram } from '../../components/BrandMark';
import {
  SecureCallAndChatModal,
  formatMaskedPhone,
  type IncomingCallPayload,
} from '../../components/SecureCallAndChatModal';
import { ShareTripStatusModal } from '../../components/ShareTripStatusModal';
import { MonthlyAgreementModal } from '../../components/MonthlyAgreementModal';
import { CarCabinSeatDiagram } from '../../components/CarCabinSeatDiagram';
import { SeatBookingStatusSheet } from '../../components/SeatBookingStatusSheet';
import { normalizeSeatGrid } from '../../components/SeatMapSelector';
import { formatWhatsAppUrl } from '../../utils/phonePrivacy';
import { getSeatPositionLabel, parseRouteSeatTag } from '../../utils/routeSeatMeta';
import { StreetMap } from '../../components/StreetMap';
import { ThemePickerModal } from '../../components/ThemeSwitcher';
import {
  DrawerBellPicker,
  DrawerSubPageContent,
  type DrawerPageId,
} from '../../components/DrawerSubScreens';
import {
  ProfileHubQuickRows,
  UnifiedSettingsHub,
  type HubSection,
} from '../../components/UnifiedSettingsHub';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatVehicleLabel, tr, trBookingStatus, trPaymentStatus, trService } from '../../i18n/translations';
import {
  apiRequest,
  getRoleToken,
  isBackendOfflineError,
  isExpressBackendKnownOffline,
  isLocalOnlySessionToken,
  isNotFoundOrOfflineError,
  isSessionRejectedError,
} from '../../utils/api';
import {
  buildBookingWhatsAppUrl,
  extractShortAreaName,
  extractValidGpsCoord,
  formatShortcutDaysRange,
  formatSimpleTimeRange,
  getGoogleMapsPointUrl,
  getGoogleMapsRouteUrl,
  getInstantWindowInfo,
  getScheduledWindowInfo,
  isBookingCompleted,
  isFemaleBooking,
  isRidePurged,
  isScheduledPendingExpired,
  OFFICIAL_WHATSAPP_DISPLAY,
  triggerExternalUrl,
} from '../../utils/bookingExpiry';
import {
  findBestMatchesForBooking,
  formatMatchScoreBadgeText,
  getAdminContactInfo,
} from '../../utils/monthlyAutoMatcher';
import { compressAndReadUploadFile } from '../../utils/imageUpload';
import { formatPkAccountNumber, useOfficialPaymentAccounts } from '../../utils/paymentAccounts';
import { downloadWalletReceiptPdf, downloadWalletStatementPdf } from '../../utils/pdfGenerator';
import {
  getSavedRideBellSound,
  playNotificationBell,
  RIDE_BELL_OPTIONS,
  saveRideBellSound,
  type RideBellSoundId,
} from '../../utils/rideBell';
import type {
  AppNotification,
  Booking,
  Language,
  PublicConfig,
  SupportTicket,
  User,
  WalletTransaction,
} from '../../types';

export function isPendingBookingStatus(status?: string): boolean {
  const s = String(status || '').toLowerCase();
  return s === 'searching' || s === 'negotiating' || s === 'pending';
}

export function isActiveBookingStatus(status?: string): boolean {
  const s = String(status || '').toLowerCase();
  return ['confirmed', 'accepted', 'assigned', 'on_the_way', 'arrived', 'started', 'in_progress'].includes(s);
}

// Screen 12: My Bookings
export const PassengerBookingsView: React.FC<{
  bookings: Booking[];
  passengerName: string;
  lang?: Language;
  config?: PublicConfig | null;
  walletBalancePkr?: number;
  onlineDriversCount?: number;
  initialTab?: 'pending' | 'active' | 'completed' | 'cancelled';
  livePartnerLocations?: Record<string, { lat: number; lng: number }>;
  passengerLiveLocation?: { lat: number; lng: number } | null;
  onRefresh: () => Promise<void>;
  onOpenSupport: (bookingId: string) => void;
  onOpenDriverRoutes?: () => void;
}> = ({ bookings, passengerName, lang = 'en', config = null, walletBalancePkr = 0, onlineDriversCount = 0, initialTab, livePartnerLocations = {}, passengerLiveLocation = null, onRefresh, onOpenSupport, onOpenDriverRoutes }) => {
  const { isDark } = useTheme();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const monthlyExpiryHours = (() => {
    const raw = Number(config?.monthlyRequestExpiryHours);
    if (Number.isFinite(raw) && raw >= 1) return Math.min(168, Math.round(raw));
    return 60;
  })();
  const visibleBookings = (bookings || []).filter((b) => b?.id && !isRidePurged(b, nowMs, monthlyExpiryHours));
  const pendingList = visibleBookings.filter((b) => isPendingBookingStatus(b.status));
  const activeList = visibleBookings.filter((b) => isActiveBookingStatus(b.status));
  const completedList = (bookings || []).filter((b) => b?.id && isBookingCompleted(b));
  const cancelledList = visibleBookings.filter(
    (b) => String(b.status || '').toLowerCase() === 'cancelled'
  );

  const [tab, setTab] = useState<'pending' | 'active' | 'completed' | 'cancelled'>(() => {
    if (initialTab) return initialTab;
    if (activeList.length > 0) return 'active';
    return 'pending';
  });
  const toast = useToast();
  const {
    driverRoutes,
    acceptInstantOfferInFirestore,
    cancelAvailableRideInFirestore,
    submitAvailableRideRatingInFirestore,
  } = useFirebase();
  const adminContact = React.useMemo(() => getAdminContactInfo(), []);
  const manualTabSelectedRef = useRef(Boolean(initialTab));
  const [refreshing, setRefreshing] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [transitionEvent, setTransitionEvent] = useState<BookingTransitionEvent | null>(null);
  const [highlightedBookingId, setHighlightedBookingId] = useState<string | null>(null);
  const prevStatusMapRef = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
      manualTabSelectedRef.current = true;
    }
  }, [initialTab]);

  useEffect(() => {
    if (!manualTabSelectedRef.current && activeList.length > 0) {
      setTab('active');
    }
  }, [activeList.length]);

  useEffect(() => {
    const nextMap = new Map<string, string>();
    for (const b of bookings) {
      if (b?.id) nextMap.set(b.id, String(b.status || '').toLowerCase());
    }
    if (prevStatusMapRef.current) {
      for (const b of bookings) {
        if (!b?.id) continue;
        const prevStatus = prevStatusMapRef.current.get(b.id);
        const currStatus = String(b.status || '').toLowerCase();
        if (!prevStatus || prevStatus === currStatus) continue;

        const fromStage = resolveBookingStageBucket(prevStatus);
        const toStage = resolveBookingStageBucket(currStatus);
        if (fromStage !== toStage) {
          setTransitionEvent({
            id: `${b.id}-${currStatus}-${Date.now()}`,
            bookingId: b.id,
            fromStage,
            toStage,
            rawStatus: b.status,
          });
          setHighlightedBookingId(b.id);
        }
      }
    }
    prevStatusMapRef.current = nextMap;
  }, [bookings]);

  useEffect(() => {
    if (!highlightedBookingId) return;
    const timer = window.setTimeout(() => setHighlightedBookingId(null), 3200);
    return () => window.clearTimeout(timer);
  }, [highlightedBookingId]);

  const [ratingTarget, setRatingTarget] = useState<string | null>(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [detailsBooking, setDetailsBooking] = useState<Booking | null>(null);
  const [showMoreRideActions, setShowMoreRideActions] = useState(false);
  useEffect(() => {
    setShowMoreRideActions(false);
  }, [detailsBooking?.id]);
  const [shareBooking, setShareBooking] = useState<Booking | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [agreementBooking, setAgreementBooking] = useState<Booking | null>(null);
  const [trackingBooking, setTrackingBooking] = useState<Booking | null>(null);
  const [trackingNavMetrics, setTrackingNavMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    hasTraffic: boolean;
  } | null>(null);
  const [secureCommTarget, setSecureCommTarget] = useState<{
    booking: Booking;
    tab: 'call' | 'chat';
    incomingOffer?: IncomingCallPayload | null;
    autoStartCall?: boolean;
    awaitingCallerOffer?: boolean;
  } | null>(null);
  const [safetyCheckingId, setSafetyCheckingId] = useState<string | null>(null);
  const [safetyResultByBooking, setSafetyResultByBooking] = useState<Record<string, string>>({});
  const [expandedCalendarId, setExpandedCalendarId] = useState<string | null>(null);
  const [driverPreview, setDriverPreview] = useState<{
    loading: boolean;
    error?: string;
    data?: any;
  } | null>(null);

  useEffect(() => {
    const onIncomingCall = (ev: Event) => {
      const detail = (ev as CustomEvent<IncomingCallPayload>).detail;
      if (!detail?.bookingId) return;
      const match = (bookings || []).find((b) => b.id === detail.bookingId);
      if (match) {
        try {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
        } catch {
          // ignore
        }
        setSecureCommTarget({ booking: match, tab: 'call', incomingOffer: detail });
      }
    };
    const onIncomingCallWake = (ev: Event) => {
      const detail = (ev as CustomEvent<{ bookingId?: string }>).detail;
      const targetId = String(detail?.bookingId || '').trim();
      if (!targetId) return;
      const match = (bookings || []).find((b) => b.id === targetId);
      if (match) {
        try {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
        } catch {
          // ignore
        }
        setSecureCommTarget((prev) =>
          prev?.booking.id === match.id && prev.incomingOffer
            ? prev
            : { booking: match, tab: 'call', awaitingCallerOffer: true }
        );
      }
    };
    try {
      const pendingId = sessionStorage.getItem('pr_pending_incoming_call_booking_id');
      if (pendingId) {
        const match = (bookings || []).find((b) => b.id === pendingId);
        if (match) {
          sessionStorage.removeItem('pr_pending_incoming_call_booking_id');
          setSecureCommTarget({ booking: match, tab: 'call', awaitingCallerOffer: true });
        }
      }
    } catch {
      // ignore
    }
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    window.addEventListener('pr:incoming-ride-call-wake', onIncomingCallWake);
    return () => {
      window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
      window.removeEventListener('pr:incoming-ride-call-wake', onIncomingCallWake);
    };
  }, [bookings]);

  const handleSafetyCheck = async (targetBooking: Booking, liveLat?: number, liveLng?: number) => {
    setSafetyCheckingId(targetBooking.id);
    try {
      const res = await apiRequest<{ recommendedResponse?: string; actionRequired?: string }>(
        '/api/ai/safety-monitor',
        {
          method: 'POST',
          role: 'passenger',
          body: {
            bookingId: targetBooking.id,
            eventType: 'sos',
            city: 'Islamabad / Rawalpindi',
            lat: liveLat ?? targetBooking.pickup_lat,
            lng: liveLng ?? targetBooking.pickup_lng,
            notes: 'Passenger initiated live ride Safety Shield SOS alert.',
            lang,
          },
        }
      );
      const msg =
        res?.recommendedResponse ||
        res?.actionRequired ||
        tr(lang, 'Safety Alert dispatched to Admin Command Center.', 'حفاظتی الرٹ ایڈمن کنٹرول سینٹر کو بھیج دیا گیا۔');
      setSafetyResultByBooking((prev) => ({ ...prev, [targetBooking.id]: msg }));
      toast.warning(msg);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Safety monitor check failed.', 'سیفٹی چیک مکمل نہیں ہو سکا۔'));
    } finally {
      setSafetyCheckingId(null);
    }
  };

  const openDriverPublicProfile = async (partnerId: string) => {
    setDriverPreview({ loading: true });
    try {
      const data = await apiRequest<any>(`/api/partners/${partnerId}/public-profile`);
      setDriverPreview({ loading: false, data });
    } catch (err: any) {
      setDriverPreview({
        loading: false,
        error: err?.message || tr(lang, 'Driver showcase not available offline.', 'آف لائن حالت میں ڈرائیور پروفائل دستیاب نہیں ہے۔'),
      });
    }
  };

  const filtered =
    tab === 'pending'
      ? pendingList
      : tab === 'active'
      ? activeList
      : tab === 'completed'
      ? completedList
      : cancelledList;

  const counts: Record<'pending' | 'active' | 'completed' | 'cancelled', number> = {
    pending: pendingList.length,
    active: activeList.length,
    completed: completedList.length,
    cancelled: cancelledList.length,
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleAcceptOffer = async (bookingId: string, offerId: string) => {
    setActionBusyId(offerId);
    const bookingMatch = (bookings || []).find((b) => b.id === bookingId);
    const offerMatch = (bookingMatch?.offers || []).find(
      (o: any) => o.id === offerId || o.partner_id === offerId
    );
    const partnerId = offerMatch?.partner_id || '';
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/accept-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId, ...(partnerId ? { partnerId } : {}) },
      });
      if (partnerId) {
        void acceptInstantOfferInFirestore(bookingId, {
          partnerId,
          partnerName: offerMatch?.partner_name || 'Pro Partner',
          partnerPhone: (offerMatch as any)?.partner_phone || '',
          partnerVehicleName: offerMatch?.partner_vehicle_name || bookingMatch?.vehicle_category_name || '',
          partnerVehicleNumber: offerMatch?.partner_vehicle_number || '',
          amountPkr: Number(offerMatch?.amount_pkr || bookingMatch?.proposed_fare_pkr || 0),
        }).catch(() => false);
      }
      await onRefresh();
      setTab('active');
      toast.success(tr(lang, 'Offer accepted! Your ride is now Active.', 'آفر قبول کر لی گئی! آپ کی رائیڈ اب ایکٹیو ٹیب میں ہے۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to accept offer.', 'آفر قبول نہیں ہو سکی۔'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDepositToEscrow = async (bookingId: string) => {
    setActionBusyId(`escrow-${bookingId}`);
    try {
      const res = await apiRequest<{ txRef?: string; escrowHeld?: boolean }>(
        `/api/passenger/bookings/${bookingId}/pay`,
        {
          method: 'POST',
          role: 'passenger',
          body: { method: 'wallet' },
        }
      );
      toast.success(
        tr(
          lang,
          `Monthly fare secured in App Escrow (${res?.txRef || 'Escrow'})! Daily 90% releases only on verified duty.`,
          `ماہانہ کرایہ ایپ ایسکرو (${res?.txRef || 'محفوظ'}) میں جمع ہو گیا! روزانہ 90% صرف تصدیق شدہ ڈیوٹی پر ڈرائیور کو ملے گا۔`
        )
      );
      await onRefresh();
    } catch (err: any) {
      toast.error(
        err?.message ||
          tr(
            lang,
            'Top up your Passenger Wallet first to deposit Monthly Escrow.',
            'ماہانہ ایسکرو جمع کرنے کے لیے پہلے اپنا والیٹ ریچارج کریں۔'
          )
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRejectOffer = async (bookingId: string, offerId: string) => {
    setActionBusyId(offerId);
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/reject-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId },
      });
      toast.info(tr(lang, 'Offer declined.', 'آفر مسترد کر دی گئی۔'));
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to decline offer.', 'آفر مسترد نہیں ہو سکی۔'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSelectApplicant = async (bookingId: string, applicationId: string, partnerId: string) => {
    setActionBusyId(applicationId || partnerId);
    const bookingMatch = (bookings || []).find((b) => b.id === bookingId);
    const appMatch = (bookingMatch?.applications || []).find(
      (a: any) => a.id === applicationId || a.partner_id === partnerId
    );
    try {
      const res = await apiRequest<{ confirmed?: boolean; agreedFarePkr?: number }>(
        `/api/passenger/bookings/${bookingId}/select-applicant`,
        {
          method: 'POST',
          role: 'passenger',
          body: { applicationId, partnerId },
        }
      );
      if (partnerId) {
        void acceptInstantOfferInFirestore(bookingId, {
          partnerId,
          partnerName: appMatch?.partner_name || 'Pro Partner',
          partnerPhone: (appMatch as any)?.partner_phone || '',
          partnerVehicleName: appMatch?.partner_vehicle_name || bookingMatch?.vehicle_category_name || '',
          partnerVehicleNumber: appMatch?.partner_vehicle_number || '',
          amountPkr: Number(
            res?.agreedFarePkr || appMatch?.proposed_fare_pkr || bookingMatch?.proposed_fare_pkr || 0
          ),
        }).catch(() => false);
      }
      await onRefresh();
      setDetailsBooking(null);
      setTab('active');
      toast.success(
        tr(
          lang,
          'Captain confirmed! Your monthly schedule calendar is now active.',
          'کیپٹن کنفرم ہو گیا! اب آپ کی ماہانہ رائیڈ اور کیلنڈر ایکٹیو ٹیب میں کھل گئے ہیں۔'
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to confirm captain.', 'کیپٹن کنفرم نہیں ہو سکا۔'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelBooking = async (bookingId: string, reasonCode?: string, reasonText?: string) => {
    setActionBusyId(bookingId);
    const targetObj = bookings.find((b) => b.id === bookingId) || cancelModalBooking || bookingId;

    // 1. Immediately persist durable tombstone + notify PassengerApp + close modal in <30ms
    markBookingCancelledLocally(targetObj, {
      reasonCode: reasonCode || '',
      reasonText: reasonText || '',
      dispatchEvent: true,
    });
    setCancelModalBooking(null);
    setTrackingBooking(null);
    setTab('cancelled');

    try {
      // 2. Sync cancellation to Firestore & Express backend in parallel
      const cloudCancelPromise = cancelAvailableRideInFirestore(bookingId).catch(() => false);
      let penaltyPkr = 0;
      const passengerTk = getRoleToken('passenger');
      if (!isExpressBackendKnownOffline() && !isLocalOnlySessionToken(passengerTk)) {
        try {
          const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
            `/api/passenger/bookings/${bookingId}/cancel`,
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
        markBookingCancelledLocally(targetObj, {
          reasonCode: reasonCode || '',
          reasonText: reasonText || '',
          penaltyPkr,
          dispatchEvent: false,
        });
        toast.warning(
          tr(
            lang,
            `Booking cancelled. A Rs. ${penaltyPkr} late-cancellation penalty was applied.`,
            `بُکنگ منسوخ ہو گئی۔ 10 سیکنڈ کے بعد منسوخ کرنے پر آپ کو ${penaltyPkr} روپے کی پینلٹی پڑی ہے۔`
          )
        );
      } else {
        toast.info(tr(lang, 'Booking cancelled.', 'بُکنگ منسوخ کر دی گئی۔'));
      }
      void onRefresh();
    } finally {
      setActionBusyId(null);
    }
  };

  const submitRating = async (bookingId: string) => {
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/rate`, {
        method: 'POST',
        role: 'passenger',
        body: { rating: stars, comment },
      });
      await submitAvailableRideRatingInFirestore(bookingId, stars, comment).catch(() => false);
      setRatingTarget(null);
      setComment('');
      toast.success(tr(lang, 'Thank you! Your rating has been submitted.', 'شکریہ! آپ کی ریٹنگ محفوظ کر لی گئی ہے۔'));
      await onRefresh();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const savedCloud = await submitAvailableRideRatingInFirestore(bookingId, stars, comment).catch(() => false);
        if (savedCloud) {
          setRatingTarget(null);
          setComment('');
          toast.success(tr(lang, 'Thank you! Your rating has been submitted.', 'شکریہ! آپ کی ریٹنگ محفوظ کر لی گئی ہے۔'));
          await onRefresh();
          return;
        }
      }
      toast.error(err?.message || tr(lang, 'Unable to submit rating.', 'ریٹنگ محفوظ نہیں ہو سکی۔'));
    }
  };

  const [cancelModalBooking, setCancelModalBooking] = useState<Booking | null>(null);

  const tabLabels: Record<'pending' | 'active' | 'completed' | 'cancelled', string> = {
    pending: tr(lang, 'Upcoming', 'آنے والی'),
    active: tr(lang, 'Active', 'ایکٹیو'),
    completed: tr(lang, 'Completed', 'مکمل'),
    cancelled: tr(lang, 'Cancelled', 'منسوخ'),
  };

  return (
    <div className="space-y-4">
      {/* Luxury Header */}
      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
        <div>
          <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-ds-text'}`}>
            {tr(lang, 'My Rides', 'میری رائیڈز')}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenDriverRoutes && (
            <button
              type="button"
              onClick={onOpenDriverRoutes}
              className="pr-theme-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              <span>{tr(lang, 'Driver Routes', 'ڈرائیور روٹس')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
              isDark
                ? 'bg-ds-obsidian-soft border border-zinc-800 text-zinc-300 hover:text-white hover:border-ds-gold/40'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-ds-gold' : 'text-ds-gold'}`} />
            <span>{tr(lang, 'Refresh', 'ریفریش')}</span>
          </button>
        </div>
      </div>

      {/* Spacious Non-Truncated Filter Tab Bar (Responsive across Small, Medium & Large scales) */}
      <div className={`p-1.5 rounded-2xl border ${isDark ? 'bg-ds-obsidian-soft border-zinc-800/80' : 'bg-stone-100/90 border-stone-200'}`}>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(['active', 'pending', 'completed', 'cancelled'] as const).map((tb) => {
            const count = counts[tb];
            const isSelected = tab === tb;
            return (
              <button
                key={tb}
                type="button"
                onClick={() => {
                  manualTabSelectedRef.current = true;
                  setTab(tb);
                }}
                className={`relative shrink-0 py-2 px-3.5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  isSelected
                    ? 'bg-ds-gold-soft text-black font-extrabold shadow-sm'
                    : isDark
                    ? 'text-zinc-300 hover:text-white'
                    : 'text-stone-700 hover:text-stone-950'
                }`}
              >
                <span>{tabLabels[tb]}</span>
                {count > 0 && (
                  <span
                    className={`font-mono text-ds-micro px-1.5 py-0.5 rounded-full leading-none tabular-nums shrink-0 ${
                      isSelected
                        ? 'bg-black/20 text-black'
                        : isDark
                        ? 'bg-zinc-800 text-zinc-200'
                        : 'bg-stone-200 text-stone-800'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <BookingStateShiftBanner
        event={transitionEvent}
        lang={lang}
        onAction={(targetStage: BookingStageBucket) => {
          manualTabSelectedRef.current = true;
          setTab(targetStage);
          setTransitionEvent(null);
        }}
        onDismiss={() => setTransitionEvent(null)}
      />

      <AnimatePresence mode="wait" initial={false}>
        {filtered.length === 0 ? (
          <motion.div
            key={`empty-${tab}`}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`rounded-2xl border p-8 text-center space-y-3 ${
              isDark ? 'bg-ds-obsidian-soft border-zinc-800/80 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-600'
            }`}
          >
            <Clock className="w-8 h-8 text-ds-gold mx-auto opacity-70" />
            <p className="text-sm font-semibold">
              {tr(lang, `No ${tabLabels[tab]} rides found.`, `${tabLabels[tab]} رائیڈز موجود نہیں ہیں۔`)}
            </p>
            {tab === 'pending' && activeList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  manualTabSelectedRef.current = true;
                  setTab('active');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-sm"
              >
                {tr(lang, `View ${activeList.length} Active Ride(s)`, `${activeList.length} ایکٹیو رائیڈ دیکھیں`)}
              </button>
            )}
            {tab === 'active' && pendingList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  manualTabSelectedRef.current = true;
                  setTab('pending');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-ds-gold-soft text-black text-xs font-bold shadow-sm"
              >
                {tr(lang, `View ${pendingList.length} Pending Request(s)`, `${pendingList.length} پینڈنگ درخواستیں دیکھیں`)}
              </button>
            )}
            {onOpenDriverRoutes && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenDriverRoutes}
                  className="pr-theme-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold shadow-sm"
                >
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Browse Active Driver Routes', 'فعال ڈرائیور روٹس دیکھیں')}</span>
                </button>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key={`list-${tab}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            <VirtualWindowList
              items={filtered}
              initialCount={14}
              stepCount={14}
              className="grid grid-cols-1 gap-3 py-1"
              getKey={(b) => b.id}
              loadMoreLabel={tr(lang, 'Load more rides', 'مزید رائیڈز دکھائیں')}
              renderItem={(b) => {
                const isExpired60h = isScheduledPendingExpired(b, nowMs, monthlyExpiryHours);
                const isPending = isPendingBookingStatus(b.status) && !isExpired60h;
                const isActive = isActiveBookingStatus(b.status);
                const isHighlighted = highlightedBookingId === b.id;
                const isFemale = isFemaleBooking(b);
                const windowInfo = getScheduledWindowInfo(b, lang, nowMs, monthlyExpiryHours);
                const instantWindowInfo = getInstantWindowInfo(b, lang, nowMs);

                const pendingApps = (Array.isArray(b.applications) ? b.applications : []).filter(
                  (a) => a.status === 'pending'
                );
                const pendingOffers = (Array.isArray(b.offers) ? b.offers : []).filter(
                  (o) => o.status === 'pending' && o.sender_role === 'partner'
                );
                const respondedPartnerIds = new Set<string>([
                  ...pendingApps.map((a) => a.partner_id),
                  ...pendingOffers.map((o) => o.partner_id),
                ]);
                const driverResponsesCount = Math.max(
                  Number(b.total_applicants_count || 0),
                  respondedPartnerIds.size
                );

                const vehicleLabel = formatVehicleLabel(b.vehicle_category_name, lang);
                const isMonthly = b.booking_mode === 'schedule';
                const pickupTimeText = isMonthly
                  ? b.pickup_time || tr(lang, '09:00 AM', '9 صبح')
                  : tr(lang, 'Immediate', 'فوری');
                const dropoffTimeText = isMonthly
                  ? b.expected_dropoff_time ||
                    (b.return_journey
                      ? tr(lang, '06:00 PM', '6 شام')
                      : tr(lang, 'Drop Time', 'ڈراپ وقت'))
                  : `~${b.duration_min || 15} ${tr(lang, 'min', 'منٹ')}`;
                const simpleTimeSummary = isMonthly
                  ? formatSimpleTimeRange(
                      b.pickup_time || '09:00 AM',
                      b.expected_dropoff_time || (b.return_journey ? '06:00 PM' : undefined),
                      lang,
                      pickupTimeText
                    )
                  : tr(lang, 'Immediate', 'فوری');
                const shortcutDaysBadge = isMonthly
                  ? formatShortcutDaysRange(b.schedule_days, lang)
                  : tr(lang, 'TODAY', 'آج');





                const autoMatched = isMonthly && isPending
                  ? findBestMatchesForBooking(b, driverRoutes || [])
                  : [];
                const availableDriversTotal = Math.max(
                  Number(b.available_drivers_count || 0),
                  onlineDriversCount + autoMatched.length
                );
                const totalFareNum = Math.max(
                  0,
                  Math.round(Number(b.agreed_fare_pkr || b.total_bill_pkr || b.proposed_fare_pkr || 0))
                );
                const commPctNum =
                  Number(b.commission_pct) > 0 && Number(b.commission_pct) <= 50
                    ? Number(b.commission_pct)
                    : Number(config?.monthlyCommissionPct ?? 10);
                const advCommPkr =
                  Number(b.advance_commission_pkr || 0) > 0
                    ? Math.round(Number(b.advance_commission_pkr))
                    : Math.round((totalFareNum * commPctNum) / 100);
                const advPaidNum = Math.round(
                  Math.max(Number(b.advance_commission_paid_pkr || 0), Number(b.escrow_commission_pkr || 0))
                );
                const remainingDriverNum =
                  Number(b.remaining_driver_fare_pkr || 0) > 0
                    ? Math.round(Number(b.remaining_driver_fare_pkr))
                    : Math.max(0, totalFareNum - advCommPkr);
                const isContactUnlocked = isMonthly && Boolean(b.contact_unlocked) && Boolean(b.partner_phone);
                const directWaHref = isContactUnlocked
                  ? formatWhatsAppUrl(
                      b.partner_whatsapp || b.partner_phone,
                      lang === 'ur'
                        ? `السلام علیکم! PRO RIDER منتھلی رائیڈ (${b.id}) کے لیے رابطہ کر رہا ہوں۔`
                        : `Assalam-o-Alaikum! Calling regarding PRO RIDER Monthly Ride (${b.id}).`
                    )
                  : '';

                const clearStatusLabel = isPending
                  ? driverResponsesCount > 0
                    ? tr(lang, `${driverResponsesCount} Request(s) Ready`, `${driverResponsesCount} ریکویسٹس آگئیں`)
                    : tr(lang, 'Finding Drivers', 'ڈرائیورز تلاش جاری')
                  : isActive
                  ? isContactUnlocked
                    ? tr(lang, 'Unlocked', 'ان لاک')
                    : tr(lang, 'Confirmed', 'کنفرم')
                  : b.status === 'completed'
                  ? tr(lang, 'Completed', 'مکمل')
                  : isExpired60h
                  ? tr(lang, 'Expired', 'مدت ختم')
                  : tr(lang, 'Cancelled', 'منسوخ');

                return (
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-3.5 space-y-3 ${
                      isDark
                        ? 'bg-ds-obsidian-soft border-white/15 text-zinc-100'
                        : 'bg-white border-zinc-200 text-ds-text'
                    } ${
                      isHighlighted
                        ? 'ring-2 ring-ds-obsidian/30 border-ds-obsidian'
                        : ''
                    }`}
                  >
                    {/* 1. Clean Top Header: ID · Service Type · Fare */}
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-zinc-200/80 dark:border-white/10">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`font-mono text-xs font-black ${isDark ? 'text-white' : 'text-ds-text'}`}>
                            {b.id}
                          </span>
                          <span className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            · {isMonthly ? tr(lang, 'Monthly Pick & Drop', 'ماہانہ پک اینڈ ڈراپ') : tr(lang, 'Instant Ride', 'فوری رائیڈ')}
                          </span>
                          <span
                            style={{
                              backgroundColor: isFemale
                                ? 'var(--pr-female-accent, #EC4899)'
                                : 'var(--pr-male-accent, #2563EB)',
                              color: '#FFFFFF',
                            }}
                            className="pr-no-recolor px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase"
                          >
                            {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                          </span>
                        </div>
                        <div className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          {vehicleLabel} · {b.distance_km || '10'} km · {simpleTimeSummary}
                        </div>
                      </div>

                      <div className="text-end shrink-0 space-y-0.5">
                        <div className={`font-display text-lg sm:text-xl font-black tracking-tight tabular-nums leading-none ${
                          isDark ? 'text-white' : 'text-ds-text'
                        }`}>
                          Rs. {totalFareNum.toLocaleString()}
                        </div>
                        <div
                          className={`text-[10.5px] font-extrabold ${
                            isContactUnlocked || isActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isPending && driverResponsesCount > 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : isDark
                              ? 'text-zinc-400'
                              : 'text-zinc-600'
                          }`}
                        >
                          {clearStatusLabel}
                        </div>
                      </div>
                    </div>

                    {/* 2. Simple A -> B Route */}
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <p dir="auto" className="font-extrabold truncate">
                            {extractShortAreaName(b.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                          </p>
                        </div>
                        <span className={`font-mono text-[10.5px] font-bold shrink-0 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                          {pickupTimeText}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                          <p dir="auto" className="font-extrabold truncate">
                            {extractShortAreaName(b.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                          </p>
                        </div>
                        <span className={`font-mono text-[10.5px] font-bold shrink-0 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                          {dropoffTimeText} · {shortcutDaysBadge}
                        </span>
                      </div>
                    </div>

                    {/* 3. Crystal-Clear Driver Availability & Requests Counter Strip */}
                    <div
                      className={`grid grid-cols-2 rounded-xl border overflow-hidden ${
                        isDark ? 'bg-white/[0.04] border-white/15' : 'bg-[#FAF8F2] border-amber-200/85'
                      }`}
                    >
                      <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`text-[10.5px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {tr(lang, 'Available Drivers', 'دستیاب ڈرائیورز')}
                          </div>
                          <div className="font-display text-lg font-black tabular-nums leading-tight">
                            {availableDriversTotal}
                          </div>
                        </div>
                        <Users className="w-4 h-4 text-[#D4A017] shrink-0" />
                      </div>
                      <div className={`px-3 py-2.5 flex items-center justify-between gap-2 border-s ${
                        isDark ? 'border-white/15' : 'border-amber-200/85'
                      }`}>
                        <div className="min-w-0">
                          <div className={`text-[10.5px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {tr(lang, 'Driver Requests', 'ڈرائیور ریکویسٹس')}
                          </div>
                          <div className={`font-display text-lg font-black tabular-nums leading-tight ${
                            driverResponsesCount > 0 ? 'text-emerald-600 dark:text-emerald-400' : ''
                          }`}>
                            {driverResponsesCount}
                          </div>
                        </div>
                        <CarFront className={`w-4 h-4 shrink-0 ${driverResponsesCount > 0 ? 'text-emerald-500' : 'text-zinc-400'}`} />
                      </div>
                    </div>

                    {/* 4. Assigned Captain & Monthly Agreement / Contact Unlock */}
                    {b.partner_name && (
                      <div className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 text-xs ${
                        isDark ? 'bg-[#171820] border-white/15' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-ds-obsidian overflow-hidden flex items-center justify-center shrink-0 border border-emerald-500/40">
                            {b.partner_selfie_url ? (
                              <img src={b.partner_selfie_url} alt={b.partner_name} className="w-full h-full object-cover" />
                            ) : (
                              <UserIcon className="w-4 h-4 text-white" />
                            )}
                          </div>
                          <div className="min-w-0 leading-tight">
                            <div className="font-bold truncate">{b.partner_name}</div>
                            <div className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {b.partner_vehicle_name || vehicleLabel}
                              {b.partner_vehicle_number ? ` · ${b.partner_vehicle_number}` : ''}
                            </div>
                          </div>
                        </div>
                        {isContactUnlocked ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={`tel:${b.partner_phone}`}
                              className="min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{tr(lang, 'Call', 'کال')}</span>
                            </a>
                            {directWaHref && (
                              <a
                                href={directWaHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-[11px] font-extrabold inline-flex items-center gap-1"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>WA</span>
                              </a>
                            )}
                          </div>
                        ) : isMonthly ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                            <Lock className="w-3 h-3" />
                            {tr(lang, 'Number Locked', 'نمبر لاک')}
                          </span>
                        ) : null}
                      </div>
                    )}

                    {/* 5. Monthly Advance Commission & Digital Agreement Strip */}
                    {isMonthly && b.status !== 'cancelled' && b.status !== 'completed' && (
                      <div
                        className={`rounded-xl border px-3 py-2.5 space-y-2 ${
                          isContactUnlocked
                            ? 'bg-emerald-500/10 border-emerald-500/40'
                            : isDark
                            ? 'bg-amber-950/25 border-amber-500/35'
                            : 'bg-amber-50/80 border-amber-300/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold">
                            {tr(lang, `Advance (${commPctNum}%):`, `ایڈوانس (${commPctNum}%):`)}{' '}
                            <strong className="font-mono">Rs. {advCommPkr.toLocaleString()}</strong>
                            {advPaidNum >= advCommPkr ? ' ✅' : b.advance_topup_status === 'pending' ? ' ⏳' : ''}
                          </span>
                          <span className={`font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tr(lang, 'Driver Balance:', 'ڈرائیور بقایا:')}{' '}
                            <strong className="font-mono">Rs. {remainingDriverNum.toLocaleString()}</strong>
                          </span>
                        </div>

                        {!isContactUnlocked && (
                          <button
                            type="button"
                            onClick={() => setAgreementBooking(b)}
                            className="w-full min-h-[42px] px-3 rounded-xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] hover:brightness-105 text-[#0D0D10] text-xs font-black flex items-center justify-center gap-1.5 shadow-xs"
                          >
                            <FileCheck2 className="w-4 h-4 shrink-0" />
                            <span>
                              {advPaidNum >= advCommPkr && b.passenger_agreement_signed
                                ? tr(lang, 'Agreement Signed · View Status', 'معاہدہ مکمل · اسٹیٹس دیکھیں')
                                : tr(lang, 'Sign Agreement & Unlock Driver Number', 'معاہدہ سائن کریں اور ڈرائیور نمبر کھولیں')}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* 6. Simple Primary Action Footer */}
                    <div className="flex items-center gap-2">
                      {isActive && ['on_the_way', 'arrived', 'started'].includes(b.status) && (
                        <button
                          type="button"
                          onClick={() => setTrackingBooking(b)}
                          className={`min-h-[44px] px-3.5 rounded-xl border-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 ${
                            isDark ? 'bg-ds-obsidian-elevated border-white/25 text-white' : 'bg-white border-ds-obsidian text-ds-text'
                          }`}
                        >
                          <Navigation className="w-3.5 h-3.5 text-emerald-500" />
                          <span>{tr(lang, 'Track', 'ٹریک')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailsBooking(b)}
                        style={
                          isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                            : {
                                backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                                color: 'var(--pr-btn-primary-text, #FFFFFF)',
                              }
                        }
                        className="pr-no-recolor w-full min-h-[44px] py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-[0.98]"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {isPending && driverResponsesCount > 0
                            ? tr(lang, `Choose Captain (${driverResponsesCount} Requests)`, `ڈرائیور منتخب کریں (${driverResponsesCount})`)
                            : tr(lang, 'Open Ride Details', 'تفصیل کھولیں')}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pro Tip Card (Matching Reference Mockups) */}
      <div className={`rounded-2xl p-4 flex items-start gap-3 border ${
        isDark
          ? 'bg-[#151412] border-ds-gold/30 text-amber-100'
          : 'bg-ds-surface-warm border-ds-gold/40 text-amber-950 shadow-xs'
      }`}>
        <div className="w-8 h-8 rounded-full bg-ds-gold/20 flex items-center justify-center shrink-0 text-base">
          💡
        </div>
        <div className="text-xs space-y-0.5 min-w-0">
          <div className="font-bold text-ds-gold-soft">
            {tr(lang, 'Pro Tip', 'پرو ٹپ')}
          </div>
          <p className="text-ds-micro leading-relaxed text-zinc-400 dark:text-zinc-300">
            {tr(
              lang,
              'Book Ride Sharing to save up to 40% on daily commutes.',
              'روزانہ کے سفر میں 40 فیصد تک بچت کے لیے رائیڈ شیئرنگ بک کریں۔'
            )}
          </p>
        </div>
      </div>

      {/* PASSENGER FULL RIDE DETAILS MODAL */}
      {detailsBooking && (() => {
        const dbBooking = bookings.find((x) => x.id === detailsBooking.id) || detailsBooking;
        const isExpired60h = isScheduledPendingExpired(dbBooking, nowMs, monthlyExpiryHours);
        const isPending = isPendingBookingStatus(dbBooking.status) && !isExpired60h;
        const isActive = isActiveBookingStatus(dbBooking.status);
        const isMonthly = dbBooking.booking_mode === 'schedule';
        const baseFare = Number(dbBooking.proposed_fare_pkr || dbBooking.total_bill_pkr || 0);
        const pickupTimeText = isMonthly
          ? dbBooking.pickup_time || tr(lang, 'Morning', 'صبح')
          : tr(lang, 'Immediate', 'فوری');
        const dropoffTimeText = isMonthly
          ? dbBooking.expected_dropoff_time ||
            (dbBooking.return_journey
              ? tr(lang, 'Evening Return', 'واپسی مقرر')
              : tr(lang, 'Drop Time', 'ڈراپ وقت'))
          : `~${dbBooking.duration_min || 15} min`;
        const pickupMapUrl = getGoogleMapsPointUrl(
          dbBooking.pickup_lat,
          dbBooking.pickup_lng,
          dbBooking.pickup_address
        );
        const dropoffMapUrl = getGoogleMapsPointUrl(
          dbBooking.dropoff_lat,
          dbBooking.dropoff_lng,
          dbBooking.dropoff_address
        );
        const fullRouteMapUrl = getGoogleMapsRouteUrl(
          dbBooking.pickup_lat,
          dbBooking.pickup_lng,
          dbBooking.dropoff_lat,
          dbBooking.dropoff_lng,
          dbBooking.pickup_address,
          dbBooking.dropoff_address
        );

        const pendingApps = (Array.isArray(dbBooking.applications) ? dbBooking.applications : []).filter(
          (a) => a.status === 'pending'
        );
        const pendingOffers = (Array.isArray(dbBooking.offers) ? dbBooking.offers : []).filter(
          (o) => o.status === 'pending' && o.sender_role === 'partner'
        );

        type DriverChoiceCard = {
          partnerId: string;
          partnerName: string;
          selfieUrl?: string;
          vehicleName?: string;
          vehicleCategory?: string;
          vehicleNumber?: string;
          seatingCapacity?: number;
          rating?: number | null;
          completedTrips?: number;
          distanceToPickupKm?: number | null;
          farePkr: number;
          isCounterOffer: boolean;
          pctDiff: number;
          offerId?: string;
          applicationId?: string;
          note?: string;
          passengerSelected?: boolean;
        };

        const mergedDriversMap = new Map<string, DriverChoiceCard>();
        for (const app of pendingApps) {
          const fare = Number(app.proposed_fare_pkr || baseFare);
          const pct = baseFare > 0 ? Math.round(((fare - baseFare) / baseFare) * 100) : 0;
          mergedDriversMap.set(app.partner_id, {
            partnerId: app.partner_id,
            partnerName: app.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن'),
            selfieUrl: app.partner_selfie_url,
            vehicleName: app.partner_vehicle_name,
            vehicleCategory: app.partner_vehicle_category_id,
            vehicleNumber: app.partner_vehicle_number,
            seatingCapacity: app.partner_seating_capacity || 4,
            rating: app.avg_rating,
            completedTrips: app.completed_trips || 0,
            distanceToPickupKm: app.distance_to_pickup_km,
            farePkr: fare,
            isCounterOffer: pct !== 0 || String(app.note || '').includes('Counter Offer'),
            pctDiff: pct,
            applicationId: app.id,
            note: String(app.note || '').replace(/\[PASSENGER_SELECTED\]/g, '').trim(),
            passengerSelected: String(app.note || '').includes('[PASSENGER_SELECTED]'),
          });
        }
        for (const offer of pendingOffers) {
          const existing = mergedDriversMap.get(offer.partner_id);
          const fare = Number(offer.amount_pkr || baseFare);
          const pct = baseFare > 0 ? Math.round(((fare - baseFare) / baseFare) * 100) : 0;
          mergedDriversMap.set(offer.partner_id, {
            partnerId: offer.partner_id,
            partnerName: offer.partner_name || existing?.partnerName || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن'),
            selfieUrl: offer.partner_avatar_url || existing?.selfieUrl,
            vehicleName: offer.partner_vehicle_name || existing?.vehicleName,
            vehicleCategory: offer.partner_vehicle_category_id || existing?.vehicleCategory,
            vehicleNumber: offer.partner_vehicle_number || existing?.vehicleNumber,
            seatingCapacity: offer.partner_seating_capacity || existing?.seatingCapacity || 4,
            rating: offer.partner_rating ?? existing?.rating,
            completedTrips: offer.partner_completed_trips ?? existing?.completedTrips ?? 0,
            distanceToPickupKm: existing?.distanceToPickupKm,
            farePkr: fare,
            isCounterOffer: true,
            pctDiff: pct,
            offerId: offer.id,
            applicationId: existing?.applicationId,
            note: offer.message || existing?.note,
            passengerSelected: existing?.passengerSelected,
          });
        }
        const driverChoices = Array.from(mergedDriversMap.values());

        const isFemaleDetail = isFemaleBooking(dbBooking);

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div
              style={!isDark ? { backgroundColor: 'var(--pr-bg, #FFFFFF)' } : undefined}
              className={`w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[93dvh] flex flex-col ${
                isDark ? 'bg-ds-obsidian-soft border-white/15 text-zinc-100' : 'bg-white border-zinc-200 text-ds-text'
              }`}
            >
              {/* Modal Header (Pure White + Crisp White Close Button) */}
              <div
                style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                className={`px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${
                  isDark ? 'bg-[#17171F] border-white/10' : 'bg-white border-zinc-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-white' : 'text-ds-text'}`}>{dbBooking.id}</span>
                    <span
                      style={{
                        backgroundColor: isFemaleDetail
                          ? 'var(--pr-female-accent, #EC4899)'
                          : 'var(--pr-male-accent, #2563EB)',
                        color: '#FFFFFF',
                      }}
                      className="pr-no-recolor px-2 py-0.5 rounded-md text-ds-2xs font-black uppercase tracking-wide"
                    >
                      {isFemaleDetail ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                    </span>
                    <span className={`text-ds-micro font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {isMonthly ? `${trService(lang, dbBooking.service_type)} · ${tr(lang, 'Monthly Package', 'ماہانہ پیکیج')}` : tr(lang, 'Instant Ride', 'فوری رائیڈ')}
                    </span>
                  </div>
                  <h3 className="font-display text-sm sm:text-base font-bold truncate mt-0.5">
                    {tr(lang, 'Full Ride Details, Captains & Actions', 'رائیڈ کی مکمل تفصیل، کیپٹنز اور آپشنز')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsBooking(null)}
                  aria-label={tr(lang, 'Close details', 'تفصیل بند کریں')}
                  style={
                    !isDark
                      ? {
                          backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                          color: 'var(--pr-btn-secondary-text, #0D0D10)',
                        }
                      : undefined
                  }
                  className={`pr-no-recolor min-w-[2.5rem] min-h-ds-touch p-2 rounded-xl border flex items-center justify-center shadow-xs ${
                    isDark ? 'bg-zinc-800 border-white/15 text-zinc-200 hover:bg-zinc-700' : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                  }`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 min-h-0 p-4 sm:p-5 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {/* Visual Seat Status & Route Sheet for Monthly / Route-Seat Bookings (Mockup 4 & 2-S1) */}
                {(isMonthly || Boolean(parseRouteSeatTag(dbBooking.notes))) && (() => {
                  const seatTag = parseRouteSeatTag(dbBooking.notes);
                  const matchedRt = seatTag?.routeId
                    ? driverRoutes.find((r) => r.id === seatTag.routeId) || null
                    : null;
                  return (
                    <SeatBookingStatusSheet
                      booking={dbBooking}
                      route={matchedRt}
                      lang={lang}
                      dark={isDark}
                      onTrackLive={
                        isActiveBookingStatus(dbBooking.status)
                          ? () => {
                              setDetailsBooking(null);
                              setTrackingBooking(dbBooking);
                            }
                          : undefined
                      }
                      onCallAction={
                        dbBooking.partner_id
                          ? () => setSecureCommTarget({ booking: dbBooking, tab: 'call' })
                          : undefined
                      }
                      onChatAction={
                        dbBooking.partner_id
                          ? () => setSecureCommTarget({ booking: dbBooking, tab: 'chat' })
                          : undefined
                      }
                      onAdminDesk={() => triggerExternalUrl('tel:+923125007782')}
                      onRateDriver={
                        dbBooking.status === 'completed'
                          ? () => {
                              setDetailsBooking(null);
                              setRatingTarget(dbBooking.id);
                              setStars(5);
                            }
                          : undefined
                      }
                      onReportSupport={() => triggerExternalUrl('tel:+923125007782')}
                    />
                  );
                })()}

                {/* Raised Pure White Summary Fare & Status Card */}
                <div
                  style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                  className={`pr-raised-card rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2 ${
                    isDark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-white border-zinc-200'
                  }`}
                >
                  <div>
                    <span className="text-ds-micro font-semibold text-zinc-500 block">
                      {tr(lang, 'Total Ride Fare', 'کل رائیڈ کرایہ')}
                    </span>
                    <div className={`font-display text-2xl font-black tabular-nums ${isDark ? 'text-white' : 'text-ds-text'}`}>
                      Rs. {Number(dbBooking.agreed_fare_pkr || dbBooking.total_bill_pkr).toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right space-y-0.5 text-xs">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">{trBookingStatus(lang, dbBooking.status)}</div>
                    <div className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                      {formatVehicleLabel(dbBooking.vehicle_category_name, lang)} · {dbBooking.distance_km} {tr(lang, 'km', 'کلومیٹر')} · {trPaymentStatus(lang, dbBooking.payment_status)}
                    </div>
                  </div>
                </div>

                {/* 1 & 2: Raised Pure White Pickup & Drop-off Boxes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 min-w-0 ${
                      isDark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 text-ds-micro font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        {tr(lang, 'Pickup', 'پِک اپ')}
                      </span>
                      <p dir="auto" className="text-xs sm:text-sm font-bold leading-snug break-words">
                        {dbBooking.pickup_address}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className={`rounded-xl border px-2.5 py-1.5 ${
                        isDark ? 'bg-ds-obsidian-soft border-white/10' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <span className="text-ds-2xs font-bold uppercase text-zinc-500 block">
                          {tr(lang, 'Pickup Time', 'پِک اپ ٹائم')}
                        </span>
                        <span className="font-mono text-xs sm:text-sm font-black">{pickupTimeText}</span>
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
                        className={`pr-no-recolor w-full min-h-ds-touch-sm px-2.5 py-1.5 rounded-xl border text-ds-micro font-extrabold flex items-center justify-center gap-1.5 shadow-xs ${
                          isDark ? 'bg-ds-obsidian-elevated border-white/15 text-white hover:bg-white/10' : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                        }`}
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tr(lang, 'Pickup Map', 'پِک اپ میپ')}</span>
                      </a>
                    </div>
                  </div>

                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-box rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 min-w-0 ${
                      isDark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 text-ds-micro font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        <Navigation className="w-3.5 h-3.5 shrink-0" />
                        {tr(lang, 'Drop-off', 'ڈراپ آف')}
                      </span>
                      <p dir="auto" className="text-xs sm:text-sm font-bold leading-snug break-words">
                        {dbBooking.dropoff_address}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className={`rounded-xl border px-2.5 py-1.5 ${
                        isDark ? 'bg-ds-obsidian-soft border-white/10' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <span className="text-ds-2xs font-bold uppercase text-zinc-500 block">
                          {tr(lang, 'Drop-off Time', 'ڈراپ آف ٹائم')}
                        </span>
                        <span className="font-mono text-xs sm:text-sm font-black">{dropoffTimeText}</span>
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
                        className={`pr-no-recolor w-full min-h-ds-touch-sm px-2.5 py-1.5 rounded-xl border text-ds-micro font-extrabold flex items-center justify-center gap-1.5 shadow-xs ${
                          isDark ? 'bg-ds-obsidian-elevated border-white/15 text-white hover:bg-white/10' : 'bg-white border-zinc-300 text-ds-text hover:bg-zinc-100'
                        }`}
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tr(lang, 'Drop-off Map', 'ڈراپ آف میپ')}</span>
                      </a>
                    </div>
                  </div>
                </div>

                {/* 3. Dedicated Raised Pure White Timings, Days & Route Box */}
                <div
                  style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                  className={`pr-raised-box rounded-2xl border p-3.5 space-y-3 ${
                    isDark ? 'bg-ds-obsidian-elevated border-white/15 text-zinc-100' : 'bg-white border-zinc-200 text-ds-text'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span className="text-base font-black tracking-tight">
                          {isMonthly
                            ? formatSimpleTimeRange(
                                dbBooking.pickup_time || '09:00 AM',
                                dbBooking.expected_dropoff_time || (dbBooking.return_journey ? '06:00 PM' : undefined),
                                lang,
                                pickupTimeText
                              )
                            : tr(lang, 'Immediate', 'فوری')}
                        </span>
                      </div>
                      <span
                        style={
                          isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                            : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                        }
                        className="pr-no-recolor inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-black tracking-wide shrink-0 shadow-xs"
                      >
                        <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isMonthly
                            ? formatShortcutDaysRange(dbBooking.schedule_days, lang)
                            : tr(lang, 'TODAY', 'آج')}
                        </span>
                      </span>
                    </div>
                    <div className={`text-ds-micro font-bold flex flex-wrap items-center justify-between gap-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      <span>
                        {isMonthly
                          ? dbBooking.return_journey
                            ? tr(lang, 'Two-Way', 'آنا جانا')
                            : tr(lang, 'One-Way', 'یک طرفہ')
                          : tr(lang, 'Instant Ride', 'فوری رائیڈ')}
                        {dbBooking.pickup_date ? ` · ${dbBooking.pickup_date}` : ''}
                      </span>
                      <span>{dbBooking.distance_km} {tr(lang, 'km', 'کلومیٹر')}</span>
                    </div>
                  </div>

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
                    className="pr-no-recolor w-full min-h-ds-touch px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-md transition-colors"
                  >
                    <Route className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'Open Full Pick & Drop Route on Google Maps', 'پِک اور ڈراپ کا مکمل روٹ گوگل میپ پر کھولیں')}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>

                {/* Responding / Accepting Captains Section (Pure White Raised Cards + Male Blue / Female Pink Accept) */}
                {(isPending || driverChoices.length > 0) && !dbBooking.partner_id && (
                  <div
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-card rounded-2xl border p-4 space-y-3 ${
                      isDark ? 'bg-ds-obsidian-elevated border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className={`font-display text-sm font-extrabold flex items-center gap-2 ${isDark ? 'text-white' : 'text-ds-text'}`}>
                        <Users className="w-4 h-4 shrink-0" />
                        <span>
                          {tr(
                            lang,
                            `Captains Who Accepted / Sent Offers (${driverChoices.length})`,
                            `قبول کرنے یا آفر بھیجنے والے کیپٹنز (${driverChoices.length})`
                          )}
                        </span>
                      </h4>
                    </div>

                    {driverChoices.length === 0 ? (
                      <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tr(
                          lang,
                          'Waiting for Pro Partners to accept or send offers. When 1, 4, or more captains respond, every driver will appear here with their car, timing, rating, and fare.',
                          'ڈرائیورز کے قبول کرنے یا آفر بھیجنے کا انتظار ہے۔ جتنے بھی ڈرائیورز قبول کریں گے ان کی گاڑی، ٹائمنگ اور کرایہ یہاں نظر آئے گا۔'
                        )}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {driverChoices.map((dc) => {
                          const busyKey = dc.offerId || dc.applicationId || dc.partnerId;
                          return (
                            <div
                              key={dc.partnerId}
                              style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                              className={`pr-raised-box rounded-2xl border p-3.5 space-y-2.5 ${
                                dc.passengerSelected
                                  ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                                  : isDark
                                  ? 'bg-ds-obsidian-soft border-white/15'
                                  : 'bg-white border-zinc-200'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-11 h-11 rounded-xl bg-ds-obsidian overflow-hidden flex items-center justify-center shrink-0">
                                    {dc.selfieUrl ? (
                                      <img src={dc.selfieUrl} alt={dc.partnerName} className="w-full h-full object-cover" />
                                    ) : (
                                      <UserIcon className="w-5 h-5 text-white" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-bold text-sm truncate flex items-center gap-1.5">
                                      <span>{dc.partnerName}</span>
                                      {dc.rating && (
                                        <span className="inline-flex items-center gap-0.5 text-ds-micro font-bold">
                                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                          {Number(dc.rating).toFixed(1)}
                                        </span>
                                      )}
                                    </div>
                                    <div className={`text-ds-micro font-semibold flex flex-wrap items-center gap-1.5 ${
                                      isDark ? 'text-zinc-300' : 'text-zinc-700'
                                    }`}>
                                      <span className="inline-flex items-center gap-1">
                                        <CarFront className="w-3.5 h-3.5" />
                                        {dc.vehicleName || formatVehicleLabel(dbBooking.vehicle_category_name, lang)}
                                      </span>
                                      {dc.vehicleNumber && (
                                        <span className="px-1.5 py-0.5 rounded bg-ds-obsidian text-white font-mono text-ds-2xs font-black">
                                          {dc.vehicleNumber}
                                        </span>
                                      )}
                                      {dc.seatingCapacity && (
                                        <span>· {dc.seatingCapacity} {tr(lang, 'Seats', 'سیٹیں')}</span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="text-right shrink-0">
                                  <div className="font-display text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                    Rs. {dc.farePkr.toLocaleString()}
                                  </div>
                                  <div className={`text-ds-2xs font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                    {dc.isCounterOffer
                                      ? dc.pctDiff > 0
                                        ? tr(lang, `+${dc.pctDiff}% Counter`, `+${dc.pctDiff}% کاؤنٹر آفر`)
                                        : dc.pctDiff < 0
                                        ? `${dc.pctDiff}% ${tr(lang, 'Offer', 'آفر')}`
                                        : tr(lang, 'Fare Offer', 'آفر')
                                      : tr(lang, 'Accepted Base Fare', 'اصل کرایہ قبول')}
                                  </div>
                                </div>
                              </div>

                              <div className={`flex flex-wrap items-center justify-between gap-2 text-ds-micro pt-1.5 border-t ${
                                isDark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-600'
                              }`}>
                                <span>
                                  {tr(lang, 'Timing:', 'ٹائمنگ:')} <strong className={isDark ? 'text-zinc-200' : 'text-ds-text'}>{pickupTimeText} → {dropoffTimeText}</strong>
                                </span>
                                <span>
                                  {dc.completedTrips || 0} {tr(lang, 'trips', 'ٹرپس')}
                                  {dc.distanceToPickupKm !== null && dc.distanceToPickupKm !== undefined
                                    ? ` · ${dc.distanceToPickupKm} km ${tr(lang, 'away', 'دور')}`
                                    : ''}
                                </span>
                              </div>

                              {dc.note && !dc.note.startsWith('Counter Offer:') && (
                                <p className={`text-ds-micro italic ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                  “{dc.note}”
                                </p>
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {dc.offerId ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={actionBusyId === busyKey}
                                      onClick={() => handleAcceptOffer(dbBooking.id, dc.offerId!)}
                                      style={{
                                        backgroundColor: isFemaleDetail
                                          ? 'var(--pr-female-accent, #EC4899)'
                                          : 'var(--pr-male-accent, #2563EB)',
                                        color: '#FFFFFF',
                                      }}
                                      className="pr-no-recolor flex-1 min-h-ds-touch px-3 py-2 rounded-xl text-white text-xs font-extrabold shadow-sm disabled:opacity-50"
                                    >
                                      {tr(lang, `Accept Offer (Rs. ${dc.farePkr.toLocaleString()})`, `آفر قبول کریں (Rs. ${dc.farePkr.toLocaleString()})`)}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionBusyId === busyKey}
                                      onClick={() => handleRejectOffer(dbBooking.id, dc.offerId!)}
                                      style={
                                        !isDark
                                          ? {
                                              backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                                              color: 'var(--pr-btn-secondary-text, #0D0D10)',
                                            }
                                          : undefined
                                      }
                                      className={`pr-no-recolor min-h-ds-touch px-3.5 py-2 rounded-xl border-2 text-xs font-extrabold disabled:opacity-50 ${
                                        isDark ? 'bg-ds-obsidian-elevated border-white/25 text-white hover:bg-white/10' : 'bg-white border-ds-obsidian text-ds-text hover:bg-zinc-100'
                                      }`}
                                    >
                                      {tr(lang, 'Decline', 'مسترد')}
                                    </button>
                                  </>
                                ) : dc.applicationId ? (
                                  <button
                                    type="button"
                                    disabled={actionBusyId === busyKey}
                                    onClick={() => handleSelectApplicant(dbBooking.id, dc.applicationId!, dc.partnerId)}
                                    style={{
                                      backgroundColor: isFemaleDetail
                                        ? 'var(--pr-female-accent, #EC4899)'
                                        : 'var(--pr-male-accent, #2563EB)',
                                      color: '#FFFFFF',
                                    }}
                                    className="pr-no-recolor w-full min-h-ds-touch px-3 py-2 rounded-xl text-white text-xs font-extrabold shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5"
                                  >
                                    <Check className="w-4 h-4 shrink-0" />
                                    <span>
                                      {tr(
                                        lang,
                                        `Confirm Captain (Rs. ${dc.farePkr.toLocaleString()})`,
                                        `کیپٹن کنفرم کریں (Rs. ${dc.farePkr.toLocaleString()})`
                                      )}
                                    </span>
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Assigned Captain & Live Contact */}
                {dbBooking.partner_name && (
                  <div className={`rounded-2xl border p-3.5 space-y-3 ${
                    isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-stone-50 border-stone-200'
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-zinc-800 border border-ds-gold overflow-hidden flex items-center justify-center shrink-0">
                          {dbBooking.partner_selfie_url ? (
                            <img src={dbBooking.partner_selfie_url} alt={dbBooking.partner_name} className="w-full h-full object-cover" />
                          ) : (
                            <UserIcon className="w-5 h-5 text-ds-gold-bright" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{dbBooking.partner_name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>
                              {dbBooking.partner_vehicle_name || formatVehicleLabel(dbBooking.vehicle_category_name, lang)}
                            </span>
                            {dbBooking.partner_vehicle_number && (
                              <span className="px-2 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 font-mono text-ds-2xs font-black">
                                {dbBooking.partner_vehicle_number}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {isActive && (dbBooking.partner_masked_number || dbBooking.partner_phone || dbBooking.partner_id) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 font-mono text-ds-micro font-bold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {formatMaskedPhone(dbBooking.partner_masked_number || dbBooking.partner_phone, dbBooking.id)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setDetailsBooking(null);
                            setTrackingBooking(dbBooking);
                          }}
                          className="min-h-ds-touch px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Track Driver Live', 'لائیو ٹریکنگ')}</span>
                        </button>
                      )}
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: dbBooking, tab: 'call', autoStartCall: true })}
                          className="min-h-ds-touch px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{isMonthly ? tr(lang, 'Call in App', 'ایپ کال') : tr(lang, 'Masked Call', 'محفوظ کال')}</span>
                        </button>
                      )}
                      {isActive && isMonthly && dbBooking.contact_unlocked && dbBooking.partner_phone ? (
                        <>
                          <a
                            href={`tel:${dbBooking.partner_phone}`}
                            className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                              isDark
                                ? 'bg-zinc-900 border-emerald-500/45 text-emerald-300 hover:bg-zinc-800'
                                : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>{tr(lang, 'Phone Call', 'فون کال')}</span>
                          </a>
                          {formatWhatsAppUrl(dbBooking.partner_whatsapp || dbBooking.partner_phone) && (
                            <a
                              href={formatWhatsAppUrl(dbBooking.partner_whatsapp || dbBooking.partner_phone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-ds-touch px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>{tr(lang, 'WhatsApp', 'واٹس ایپ')}</span>
                            </a>
                          )}
                        </>
                      ) : isActive && isMonthly ? (
                        <button
                          type="button"
                          onClick={() => setAgreementBooking(dbBooking)}
                          className="min-h-ds-touch px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-[#0D0D10] text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Unlock Phone / WA', 'نمبر ان لاک کریں')}</span>
                        </button>
                      ) : null}
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: dbBooking, tab: 'chat' })}
                          className="min-h-ds-touch px-3 py-2 rounded-xl bg-ds-gold hover:brightness-105 text-ds-text text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Chat / Voice', 'چیٹ / وائس')}</span>
                        </button>
                      )}
                      {dbBooking.partner_id && (
                        <button
                          type="button"
                          onClick={() => void openDriverPublicProfile(dbBooking.partner_id!)}
                          className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                            isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700' : 'bg-white border-stone-200 text-stone-800 hover:bg-stone-100'
                          }`}
                        >
                          <UserCheck className="w-3.5 h-3.5 text-ds-gold" />
                          <span>{tr(lang, 'Driver Profile', 'ڈرائیور پروفائل')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Monthly Escrow + App-Only Payment Notice */}
                {isMonthly && (
                  <div className={`rounded-2xl border p-3.5 space-y-2.5 ${
                    isDark ? 'bg-[#171611] border-ds-gold/30' : 'bg-amber-50/70 border-ds-gold/35'
                  }`}>
                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className={`rounded-xl border px-2.5 py-2 min-w-0 ${
                        isDark ? 'bg-black/30 border-ds-gold/25' : 'bg-white border-amber-200/80'
                      }`}>
                        <span className="inline-flex items-center gap-1 text-[10px] font-sans font-bold uppercase text-zinc-500 dark:text-zinc-400">
                          <ShieldCheck className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                          <span className="truncate">{tr(lang, 'App Escrow', 'ایپ ایسکرو')}</span>
                        </span>
                        <div className="font-extrabold text-ds-gold truncate mt-0.5">
                          Rs. {Number(dbBooking.escrow_balance_pkr || 0).toLocaleString()}
                        </div>
                      </div>
                      <div className={`rounded-xl border px-2.5 py-2 min-w-0 ${
                        isDark ? 'bg-black/30 border-emerald-500/25' : 'bg-white border-emerald-200/80'
                      }`}>
                        <span className="inline-flex items-center gap-1 text-[10px] font-sans font-bold uppercase text-zinc-500 dark:text-zinc-400">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="truncate">{tr(lang, 'Released', 'ادا شدہ')}</span>
                        </span>
                        <div className="font-extrabold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">
                          Rs. {Number(dbBooking.escrow_released_pkr || 0).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <p className={`text-[11px] leading-snug ${isDark ? 'text-amber-200/90' : 'text-amber-950/85'}`}>
                      {tr(
                        lang,
                        'Advance commission (100% refundable before route starts) locks inside PRO RIDER Escrow and unlocks direct Driver Phone & WhatsApp after agreement.',
                        'ایڈوانس کمیشن (روٹ شروع ہونے سے پہلے 100% ریفنڈیبل) ایپ ایسکرو میں محفوظ رہتا ہے اور ایگریمنٹ کے بعد ڈرائیور کا نمبر کھل جاتا ہے۔'
                      )}
                    </p>
                    {dbBooking.status !== 'cancelled' && dbBooking.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => setAgreementBooking(dbBooking)}
                        className="w-full min-h-ds-touch px-3 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] text-[#0D0D10] font-extrabold text-xs flex items-center justify-center gap-1.5 hover:brightness-105"
                      >
                        <FileCheck2 className="w-4 h-4 shrink-0" />
                        <span>
                          {dbBooking.contact_unlocked
                            ? tr(lang, 'Agreement Signed & Contact Unlocked', 'معاہدہ مکمل اور نمبر ان لاک ہے')
                            : tr(lang, 'Open Digital Agreement & Commission Escrow', 'ڈیجیٹل ایگریمنٹ اور کمیشن والٹ کھولیں')}
                        </span>
                      </button>
                    )}
                    {isActive && dbBooking.payment_status !== 'PAID' && (
                      <button
                        type="button"
                        disabled={actionBusyId === `escrow-${dbBooking.id}`}
                        onClick={() => void handleDepositToEscrow(dbBooking.id)}
                        className="w-full min-h-ds-touch px-3 py-2 rounded-xl bg-ds-gold text-ds-text font-extrabold text-xs flex items-center justify-center gap-1.5 hover:brightness-105 disabled:opacity-50"
                      >
                        <WalletIcon className="w-4 h-4" />
                        <span>
                          {actionBusyId === `escrow-${dbBooking.id}`
                            ? '...'
                            : tr(lang, 'Deposit Monthly Fare to App Escrow', 'ماہانہ کرایہ ایسکرو میں جمع کریں')}
                        </span>
                      </button>
                    )}

                    {/* Direct Admin Phone Call & WhatsApp inside Monthly Details */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <a
                        href={adminContact.telHref}
                        className="min-h-ds-touch px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{tr(lang, `Call Admin (${adminContact.displayPhone})`, `ایڈمن کال (${adminContact.displayPhone})`)}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          triggerExternalUrl(
                            adminContact.buildWhatsappUrl(
                              `Assalam-o-Alaikum Admin, Monthly Pick & Drop Booking ${dbBooking.id}\nRoute: ${dbBooking.pickup_address} -> ${dbBooking.dropoff_address}\nTime: ${dbBooking.pickup_time || ''}`
                            )
                          )
                        }
                        className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                          isDark
                            ? 'bg-zinc-900 border-emerald-500/40 text-emerald-300'
                            : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'WhatsApp Admin', 'واٹس ایپ ایڈمن')}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInvoiceBooking(dbBooking)}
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
                    className="pr-no-recolor min-h-ds-touch-md min-w-0 px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tr(lang, 'Digital Invoice', 'ڈیجیٹل انوائس')}</span>
                  </button>

                  {isMonthly ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCalendarId((prev) => (prev === dbBooking.id ? null : dbBooking.id))
                      }
                      style={
                        expandedCalendarId === dbBooking.id
                          ? isDark
                            ? {
                                backgroundColor: '#FFFFFF',
                                color: '#0D0D10',
                              }
                            : {
                                backgroundColor: 'var(--pr-btn-primary-bg, #0D0D10)',
                                color: 'var(--pr-btn-primary-text, #FFFFFF)',
                              }
                          : !isDark
                          ? {
                              backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                              color: 'var(--pr-btn-secondary-text, #0D0D10)',
                            }
                          : undefined
                      }
                      className={`pr-no-recolor min-h-ds-touch-md min-w-0 px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                        expandedCalendarId === dbBooking.id
                          ? 'border-ds-obsidian'
                          : isDark
                          ? 'bg-ds-obsidian-elevated border-white/25 text-white'
                          : 'bg-white border-ds-obsidian text-ds-text'
                      }`}
                    >
                      <CalendarDays className="w-4 h-4 shrink-0" />
                      <span className="truncate">{tr(lang, `Calendar (${resolvePackageTotalDays(dbBooking)}d)`, `حاضری (${resolvePackageTotalDays(dbBooking)} دن)`)}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShareBooking(dbBooking)}
                      style={
                        !isDark
                          ? {
                              backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                              color: 'var(--pr-btn-secondary-text, #0D0D10)',
                            }
                          : undefined
                      }
                      className={`pr-no-recolor min-h-ds-touch-md min-w-0 px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                        isDark ? 'bg-ds-obsidian-elevated border-white/25 text-white' : 'bg-white border-ds-obsidian text-ds-text'
                      }`}
                    >
                      <Radio className="w-4 h-4 shrink-0" />
                      <span className="truncate">{tr(lang, 'Share Live Route', 'لائیو روٹ شیئر')}</span>
                    </button>
                  )}
                </div>

                {isMonthly && expandedCalendarId === dbBooking.id && (
                  <MonthlyAttendanceCalendar
                    booking={dbBooking}
                    role="passenger"
                    lang={lang}
                    onScheduleChanged={onRefresh}
                    onClose={() => setExpandedCalendarId(null)}
                  />
                )}

                {dbBooking.status === 'completed' && !dbBooking.my_rating && (
                  <button
                    type="button"
                    onClick={() => setRatingTarget(dbBooking.id)}
                    className="w-full min-h-ds-touch inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-ds-gold-soft text-ds-text text-xs font-extrabold shadow-xs"
                  >
                    <Star className="w-4 h-4 fill-ds-obsidian" />
                    <span>{tr(lang, 'Rate Trip', 'سفر کو ریٹنگ دیں')}</span>
                  </button>
                )}

                {/* Organized Collapsible Ride Options & Support Box */}
                {(() => {
                  const canCancelRide =
                    isPending || ['confirmed', 'on_the_way', 'arrived'].includes(dbBooking.status);
                  return (
                    <div
                      className={`rounded-2xl border overflow-hidden transition-colors ${
                        isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-stone-50/80 border-stone-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setShowMoreRideActions((prev) => !prev)}
                        className={`w-full min-h-ds-touch-md px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          isDark ? 'hover:bg-zinc-800/60' : 'hover:bg-stone-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isDark ? 'bg-zinc-800 text-ds-gold-bright' : 'bg-white border border-stone-200 text-ds-gold-deep'
                            }`}
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold truncate">
                              {tr(lang, 'Ride Options & Support', 'رائیڈ آپشنز اور سپورٹ')}
                            </div>
                            <div className={`text-ds-micro truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                              {tr(
                                lang,
                                canCancelRide ? 'Share, WhatsApp, Support, Cancel' : 'Share, WhatsApp, Support',
                                canCancelRide ? 'شیئر، واٹس ایپ، سپورٹ، منسوخ' : 'شیئر، واٹس ایپ، سپورٹ'
                              )}
                            </div>
                          </div>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                            showMoreRideActions ? 'rotate-180 text-ds-gold' : 'text-zinc-400'
                          }`}
                        />
                      </button>

                      {showMoreRideActions && (
                        <div
                          className={`p-3 pt-2.5 border-t space-y-2 ${
                            isDark ? 'border-zinc-800 bg-ds-obsidian-soft' : 'border-stone-200 bg-white'
                          }`}
                        >
                          <div className="grid grid-cols-2 gap-2">
                            {isMonthly && (
                              <button
                                type="button"
                                onClick={() => setShareBooking(dbBooking)}
                                className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                  isDark
                                    ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-200 hover:border-ds-gold/50'
                                    : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                                }`}
                              >
                                <Radio className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                                <span className="truncate">{tr(lang, 'Share Live Route', 'لائیو روٹ شیئر')}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => triggerExternalUrl(buildBookingWhatsAppUrl(dbBooking, { passengerName }))}
                              className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                isDark
                                  ? 'bg-ds-obsidian-elevated border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
                                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              <Share2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{tr(lang, 'Share WhatsApp', 'واٹس ایپ شیئر')}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setDetailsBooking(null);
                                onOpenSupport(dbBooking.id);
                              }}
                              className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                isDark
                                  ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-200 hover:border-ds-gold/50'
                                  : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                              }`}
                            >
                              <HelpCircle className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                              <span className="truncate">{tr(lang, 'Support', 'سپورٹ')}</span>
                            </button>

                            {isMonthly && (
                              <a
                                href={buildBookingWhatsAppUrl(dbBooking, { passengerName })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                  isDark
                                    ? 'bg-ds-obsidian-elevated border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
                                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{OFFICIAL_WHATSAPP_DISPLAY}</span>
                              </a>
                            )}
                          </div>

                          {canCancelRide && (
                            <button
                              type="button"
                              disabled={actionBusyId === dbBooking.id}
                              onClick={() => setCancelModalBooking(dbBooking)}
                              className={`w-full min-h-ds-touch px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                                isDark
                                  ? 'border-red-500/35 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                                  : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                              }`}
                            >
                              <X className="w-4 h-4 shrink-0" />
                              <span>{tr(lang, 'Cancel Ride', 'رائیڈ منسوخ کریں')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Inline Rating Form Inside Details */}
                {ratingTarget === dbBooking.id && (
                  <div className={`p-3 rounded-xl border flex flex-wrap items-center gap-3 ${
                    isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                  }`}>
                    <select
                      value={stars}
                      onChange={(e) => setStars(Number(e.target.value))}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs ${
                        isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-white border-zinc-200'
                      }`}
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} {tr(lang, 'Stars', 'اسٹارز')}
                        </option>
                      ))}
                    </select>
                    <input
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={tr(lang, 'Share trip feedback...', 'سفر کے بارے میں اپنی رائے لکھیں...')}
                      className={`flex-1 min-w-[11.25rem] px-3 py-1.5 rounded-lg border text-xs ${
                        isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-white border-zinc-200'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => submitRating(dbBooking.id)}
                      className="px-3.5 py-1.5 rounded-lg bg-ds-gold-soft text-black text-xs font-bold"
                    >
                      {tr(lang, 'Submit Rating', 'ریٹنگ جمع کریں')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <ShareTripStatusModal
        isOpen={Boolean(shareBooking)}
        onClose={() => setShareBooking(null)}
        booking={shareBooking}
        passengerName={passengerName}
        lang={lang}
      />

      <InvoiceViewerModal
        booking={invoiceBooking}
        viewerRole="passenger"
        passengerName={passengerName}
        lang={lang}
        onClose={() => setInvoiceBooking(null)}
      />

      <MonthlyAgreementModal
        open={Boolean(agreementBooking)}
        role="passenger"
        booking={
          agreementBooking
            ? bookings.find((x) => x.id === agreementBooking.id) || agreementBooking
            : null
        }
        lang={lang}
        config={config}
        walletBalancePkr={walletBalancePkr}
        onClose={() => setAgreementBooking(null)}
        onCompleted={onRefresh}
      />

      {trackingBooking && (() => {
        const liveBooking = bookings.find((x) => x.id === trackingBooking.id) || trackingBooking;
        const isFinished = liveBooking.status === 'completed' || liveBooking.status === 'cancelled';
        const liveLoc = isFinished
          ? undefined
          : extractValidGpsCoord(
              livePartnerLocations[liveBooking.id]?.lat,
              livePartnerLocations[liveBooking.id]?.lng
            ) ||
            (liveBooking.partner_id
              ? extractValidGpsCoord(
                  livePartnerLocations[liveBooking.partner_id]?.lat,
                  livePartnerLocations[liveBooking.partner_id]?.lng
                )
              : null) ||
            extractValidGpsCoord(liveBooking.partner_lat, liveBooking.partner_lng) ||
            undefined;

        return (
          <div
            className={`fixed inset-0 z-[9990] w-full h-[100dvh] flex flex-col overflow-hidden ${
              isDark ? 'bg-ds-obsidian text-zinc-100' : 'bg-white text-ds-text'
            }`}
          >
            <div className="px-4 py-3 bg-[#0F172A] text-white border-b border-ds-gold/40 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="font-display font-black text-sm truncate">
                    {tr(lang, 'Active Route / سفر جاری ہے', 'سفر جاری ہے · Active Route')}
                  </span>
                </div>
                <p className="text-ds-micro font-mono text-ds-gold-bright truncate">
                  {liveBooking.id} · {trBookingStatus(lang, liveBooking.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackingBooking(null)}
                className="min-w-ds-touch min-h-ds-touch p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center"
                aria-label={tr(lang, 'Close tracking', 'ٹریکنگ بند کریں')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Crisp Black Road Navigation Bar */}
            {!isFinished && (
              <div className="px-4 py-2 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Navigation className="w-4 h-4 text-ds-gold-bright shrink-0" />
                  <span className="font-bold truncate">
                    {liveBooking.status === 'started'
                      ? tr(lang, 'In Transit to Drop-off', 'منزل کی طرف رواں دواں')
                      : tr(lang, 'Captain Route to Your Pickup', 'کیپٹن آپ کے پک اپ کی طرف آ رہے ہیں')}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono font-extrabold">
                  {trackingNavMetrics ? (
                    <>
                      <span className={trackingNavMetrics.hasTraffic ? 'text-red-400' : 'text-emerald-400'}>
                        ETA: {trackingNavMetrics.durationMin} min | {trackingNavMetrics.distanceKm} km
                      </span>
                      {trackingNavMetrics.hasTraffic && (
                        <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-ds-2xs font-black uppercase">
                          {tr(lang, 'Traffic', 'رش')}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-ds-gold-bright">
                      {liveLoc ? tr(lang, 'Route Active', 'روٹ فعال') : tr(lang, 'Syncing GPS...', 'جی پی ایس...')}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="relative flex-1 min-h-[44dvh] w-full">
              <StreetMap
                center={
                  liveLoc
                    ? [liveLoc.lat, liveLoc.lng]
                    : [Number(liveBooking.pickup_lat) || 33.6844, Number(liveBooking.pickup_lng) || 73.0479]
                }
                zoom={14}
                pickup={
                  liveBooking.pickup_lat && liveBooking.pickup_lng
                    ? { lat: Number(liveBooking.pickup_lat), lng: Number(liveBooking.pickup_lng), label: liveBooking.pickup_address }
                    : null
                }
                dropoff={
                  liveBooking.dropoff_lat && liveBooking.dropoff_lng
                    ? { lat: Number(liveBooking.dropoff_lat), lng: Number(liveBooking.dropoff_lng), label: liveBooking.dropoff_address }
                    : null
                }
                passengerLive={
                  passengerLiveLocation
                    ? { ...passengerLiveLocation, label: tr(lang, 'You', 'آپ') }
                    : liveBooking.passenger_lat_live && liveBooking.passenger_lng_live
                    ? {
                        lat: Number(liveBooking.passenger_lat_live),
                        lng: Number(liveBooking.passenger_lng_live),
                        label: tr(lang, 'You', 'آپ'),
                      }
                    : null
                }
                fitFocusMode={!isFinished && liveLoc ? 'passenger_driver' : 'route'}
                liveRouteTarget={!isFinished ? (liveBooking.status === 'started' ? 'dropoff' : 'pickup') : null}
                livePartner={
                  liveLoc
                    ? {
                        lat: liveLoc.lat,
                        lng: liveLoc.lng,
                        label: liveBooking.partner_name || tr(lang, 'Captain', 'کیپٹن'),
                        vehicleCategoryId: liveBooking.vehicle_category_id,
                        vehicle: liveBooking.partner_vehicle_name || liveBooking.vehicle_category_name,
                      }
                    : null
                }
                showDemandLayer={false}
                fullBleed
                onNavMetrics={setTrackingNavMetrics}
                heightClass="h-full w-full"
              />
            </div>

            <div className={`relative z-10 -mt-4 rounded-t-[1.6rem] px-4 pt-2.5 pb-4 space-y-2.5 border-t shrink-0 max-h-[46dvh] overflow-y-auto shadow-[0_-10px_28px_rgba(0,0,0,0.22)] ${isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-zinc-200'}`}>
                <div className="flex justify-center">
                  <span className={`w-10 h-1 rounded-full ${isDark ? 'bg-white/20' : 'bg-zinc-300'}`} />
                </div>

                {/* Mockup 2-S2: Picking up / Heading to status + In Transit Pill */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </span>
                    <div className="min-w-0">
                      <p className={`text-[10px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {liveBooking.status === 'started'
                          ? tr(lang, 'Heading to Drop-off:', 'منزل:')
                          : tr(lang, 'Picking up at:', 'پک اپ پوائنٹ:')}
                      </p>
                      <p className="text-xs sm:text-sm font-black truncate">
                        {liveBooking.status === 'started'
                          ? extractShortAreaName(liveBooking.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)
                          : extractShortAreaName(liveBooking.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-blue-600/15 text-blue-600 dark:text-blue-300 text-[10.5px] font-black shrink-0">
                    {liveBooking.status === 'started'
                      ? tr(lang, 'In Transit', 'سفر جاری')
                      : trBookingStatus(lang, liveBooking.status)}
                  </span>
                </div>

                {/* Mockup 2-S2: Passenger Seat Details Card + Compact Visual Car Cabin */}
                {(() => {
                  const tag = parseRouteSeatTag(liveBooking.notes);
                  const matchedRt = tag?.routeId
                    ? driverRoutes.find((r) => r.id === tag.routeId) || null
                    : null;
                  const capSeats = Math.max(4, matchedRt?.total_seats || 4);
                  const bookedNums = tag?.seatNumbers?.length
                    ? tag.seatNumbers
                    : Array.from({ length: Math.max(1, Number(liveBooking.seats_requested || 1)) }, (_, i) => i + 1);
                  const seatLabel = bookedNums
                    .map((n) => `${tr(lang, 'Seat', 'نشست')} #${n} (${getSeatPositionLabel(n, capSeats, lang)})`)
                    .join(', ');
                  return (
                    <div
                      className={`rounded-2xl border p-2.5 flex items-center justify-between gap-2.5 ${
                        isDark ? 'bg-white/[0.04] border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-[11px] font-black">{tr(lang, 'Passenger Seat Details', 'آپ کی سیٹ کی تفصیل')}</p>
                        <span className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-[11px] font-black max-w-full truncate">
                          {tr(lang, 'Your Seat:', 'آپ کی سیٹ:')} {seatLabel}
                        </span>
                      </div>
                      <CarCabinSeatDiagram
                        seats={normalizeSeatGrid(matchedRt?.seats || [], capSeats)}
                        totalSeats={capSeats}
                        lang={lang}
                        mode="compact"
                        bookedByUserSeats={bookedNums}
                        dark={isDark}
                      />
                    </div>
                  );
                })()}

                {/* Clean Captain Identity Row */}
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-zinc-800 border-2 border-emerald-500 overflow-hidden flex items-center justify-center shrink-0">
                      {liveBooking.partner_selfie_url ? (
                        <img
                          src={liveBooking.partner_selfie_url}
                          alt={liveBooking.partner_name || 'Captain'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UserIcon className="w-5 h-5 text-emerald-400" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-extrabold text-sm truncate">
                        {liveBooking.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[11px] font-semibold truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          {liveBooking.partner_vehicle_name || formatVehicleLabel(liveBooking.vehicle_category_name, lang)}
                        </span>
                        {liveBooking.partner_vehicle_number && (
                          <span className="px-1.5 py-0.5 rounded bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 font-mono text-[10px] font-black tracking-wider">
                            {liveBooking.partner_vehicle_number}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-display text-base font-black tabular-nums ${isDark ? 'text-white' : 'text-ds-text'}`}>
                      Rs. {Number(liveBooking.agreed_fare_pkr || liveBooking.total_bill_pkr).toLocaleString()}
                    </div>
                    <div className={`text-[10px] font-bold ${liveLoc ? 'text-emerald-500' : 'text-amber-500'}`}>
                      {liveLoc
                        ? tr(lang, 'Live GPS Active', 'لائیو جی پی ایس فعال')
                        : tr(lang, 'Syncing GPS...', 'جی پی ایس...')}
                    </div>
                  </div>
                </div>

                {/* 3-Stage Live Route Progress (Mockup 2-S2: Start Point -> Current Position -> Destination) */}
                <div
                  className={`rounded-xl border px-3 py-2 space-y-1.5 ${
                    isDark ? 'bg-black/25 border-white/10' : 'bg-[#F8FAFC] border-[#E2E8F0]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                    <span className="text-emerald-600 truncate max-w-[32%]">
                      ● {extractShortAreaName(liveBooking.pickup_address, tr(lang, 'Start Point', 'آغاز'), lang)}
                    </span>
                    <span className="text-blue-600 dark:text-blue-300 font-black">
                      🚗 {tr(lang, 'Current Position', 'موجودہ لوکیشن')}
                    </span>
                    <span className="text-rose-600 truncate max-w-[32%] text-right">
                      📍 {extractShortAreaName(liveBooking.dropoff_address, tr(lang, 'Destination', 'منزل'), lang)}
                    </span>
                  </div>
                  <div className={`relative w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 via-blue-600 to-rose-500 transition-all duration-500"
                      style={{
                        width:
                          liveBooking.status === 'started'
                            ? '68%'
                            : liveBooking.status === 'arrived'
                            ? '40%'
                            : '24%',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-ds-micro font-mono text-emerald-500 font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{formatMaskedPhone(liveBooking.partner_masked_number || liveBooking.partner_phone, liveBooking.id)}</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setSecureCommTarget({ booking: liveBooking, tab: 'call', autoStartCall: true })}
                      className="py-2.5 px-3 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-700 hover:brightness-105 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-b-2 border-emerald-900 shadow-sm active:scale-[0.98]"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {liveBooking.booking_mode === 'schedule'
                        ? tr(lang, 'Call in App', 'ایپ کال')
                        : tr(lang, 'Masked Call', 'محفوظ کال')}
                    </button>
                    {liveBooking.booking_mode === 'schedule' && liveBooking.partner_phone && (
                      <a
                        href={`tel:${liveBooking.partner_phone}`}
                        className={`py-2.5 px-3 rounded-xl border border-b-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] ${
                          isDark
                            ? 'bg-zinc-900 border-emerald-500/45 text-emerald-300 hover:bg-zinc-800'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {tr(lang, 'Phone Call', 'ذاتی فون کال')}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setSecureCommTarget({ booking: liveBooking, tab: 'chat' })}
                      className="py-2.5 px-3 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-b-2 border-amber-700/50 shadow-sm active:scale-[0.98]"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {tr(lang, 'Chat / Voice', 'چیٹ / وائس')}
                    </button>
                    <button
                      type="button"
                      disabled={safetyCheckingId === liveBooking.id}
                      onClick={() => void handleSafetyCheck(liveBooking, liveLoc?.lat, liveLoc?.lng)}
                      className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border-b-2 border-rose-900 shadow-sm disabled:opacity-60 active:scale-[0.98]"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {tr(lang, 'Safety SOS', 'سیفٹی SOS')}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerExternalUrl(buildBookingWhatsAppUrl(liveBooking, { passengerName }))}
                      className={`py-2.5 px-3 rounded-xl border border-b-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] ${
                        isDark
                          ? 'bg-zinc-800 border-zinc-700 text-zinc-100 hover:bg-zinc-700'
                          : 'bg-white border-zinc-300 text-zinc-900 hover:bg-zinc-100'
                      }`}
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                      {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                    </button>
                    {['confirmed', 'on_the_way', 'arrived'].includes(liveBooking.status) && (
                      <button
                        type="button"
                        disabled={actionBusyId === liveBooking.id}
                        onClick={() => setCancelModalBooking(liveBooking)}
                        className="py-2.5 px-3 rounded-xl border border-b-2 border-red-500/40 bg-red-500/15 text-red-500 hover:bg-red-500/25 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-[0.98]"
                      >
                        <X className="w-3.5 h-3.5" />
                        {tr(lang, 'Cancel Ride', 'رائیڈ منسوخ')}
                      </button>
                    )}
                  </div>
                  {safetyResultByBooking[liveBooking.id] && (
                    <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-ds-micro text-rose-200">
                      {safetyResultByBooking[liveBooking.id]}
                    </div>
                  )}
                </div>
            </div>
          </div>
        );
      })()}

      {driverPreview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[86vh] overflow-y-auto shadow-2xl border border-zinc-200">
            <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <span className="font-display font-bold text-sm text-ds-text">
                {tr(lang, 'Pro Partner Profile', 'پرو پارٹنر پروفائل')}
              </span>
              <button
                type="button"
                onClick={() => setDriverPreview(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {driverPreview.loading ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                {tr(lang, 'Loading Pro Partner profile...', 'ڈرائیور کی پروفائل لوڈ ہو رہی ہے...')}
              </div>
            ) : driverPreview.error ? (
              <div className="p-6 text-center text-xs text-red-700">{driverPreview.error}</div>
            ) : !driverPreview.data?.published ? (
              <div className="p-8 text-center space-y-2">
                <Lock className="w-9 h-9 text-ds-gold mx-auto" />
                <h4 className="font-display font-bold text-base text-ds-text">
                  {driverPreview.data?.full_name || tr(lang, 'Verified Driver', 'تصدیق شدہ ڈرائیور')}
                </h4>
                <p className="text-xs text-zinc-600">
                  {tr(
                    lang,
                    'This driver has set their public showcase photos to Private (Admin Verified).',
                    'اس ڈرائیور نے اپنی تصاویر پرائیویٹ رکھی ہوئی ہیں (ایڈمن سے تصدیق شدہ)۔'
                  )}
                </p>
              </div>
            ) : (
              <div className="pb-6">
                <div className="h-36 bg-ds-obsidian">
                  {driverPreview.data.cover_photo_url ? (
                    <img
                      src={driverPreview.data.cover_photo_url}
                      alt="Driver Cover"
                      className="w-full h-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="px-5 -mt-10">
                  <div className="w-20 h-20 rounded-full border-4 border-white bg-ds-obsidian overflow-hidden flex items-center justify-center shadow">
                    {driverPreview.data.avatar_url ? (
                      <img
                        src={driverPreview.data.avatar_url}
                        alt={driverPreview.data.full_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UserCheck className="w-7 h-7 text-ds-gold" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <h4 className="font-display font-bold text-lg text-ds-text">
                      {driverPreview.data.full_name}
                    </h4>
                    {driverPreview.data.verification_status === 'approved' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-ds-2xs font-bold">
                        <ShieldCheck className="w-3 h-3" /> {tr(lang, 'Verified', 'تصدیق شدہ')}
                      </span>
                    )}
                  </div>
                  {driverPreview.data.handle && (
                    <p className="text-xs font-mono text-zinc-500">@{driverPreview.data.handle}</p>
                  )}
                  {driverPreview.data.bio && (
                    <p className="text-xs text-zinc-600 mt-1">{driverPreview.data.bio}</p>
                  )}
                  <p className="text-xs text-zinc-500 mt-2">
                    {driverPreview.data.vehicle_name} · {driverPreview.data.vehicle_number} ·{' '}
                    {driverPreview.data.completedTrips || 0} {tr(lang, 'Completed Trips', 'مکمل ٹرپس')}
                  </p>
                  {((driverPreview.data.gallery && driverPreview.data.gallery.length > 0) ||
                    (driverPreview.data.publicDocuments && driverPreview.data.publicDocuments.length > 0)) && (
                    <div className="grid grid-cols-2 gap-2 mt-4">
                      {(driverPreview.data.gallery || []).map((g: any) => (
                        <img
                          key={g.id}
                          src={g.url}
                          alt={g.caption || 'Showcase'}
                          className="w-full h-24 object-cover rounded-xl border border-zinc-200"
                        />
                      ))}
                      {(driverPreview.data.publicDocuments || [])
                        .filter((d: any) => d.doc_type !== 'profile_photo')
                        .map((d: any) => (
                          <img
                            key={d.id}
                            src={d.file_data_url}
                            alt={d.doc_type}
                            className="w-full h-24 object-cover rounded-xl border border-zinc-200"
                          />
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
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
          directPhoneNumber={
            secureCommTarget.booking.booking_mode === 'schedule'
              ? secureCommTarget.booking.partner_phone || null
              : null
          }
          initialTab={secureCommTarget.tab}
          incomingOffer={secureCommTarget.incomingOffer || null}
          autoStartCall={Boolean(secureCommTarget.autoStartCall)}
          awaitingCallerOffer={Boolean(secureCommTarget.awaitingCallerOffer)}
          lang={lang}
          onClose={() => setSecureCommTarget(null)}
        />
      )}
      <CancellationReasonModal
        isOpen={Boolean(cancelModalBooking)}
        role="passenger"
        booking={cancelModalBooking}
        config={config}
        lang={lang}
        busy={Boolean(cancelModalBooking && actionBusyId === cancelModalBooking.id)}
        onClose={() => setCancelModalBooking(null)}
        onConfirmCancel={(reasonCode, reasonText) => {
          if (cancelModalBooking) {
            void handleCancelBooking(cancelModalBooking.id, reasonCode, reasonText);
          }
        }}
      />
    </div>
  );
};

// Screen 13: Passenger Wallet
export const PassengerWalletView: React.FC<{
  passengerName: string;
  userPhone?: string;
  bookings: Booking[];
  lang?: Language;
  wallet: {
    balancePkr: number;
    totalPaymentsPkr: number;
    outstandingPkr: number;
    transactions: WalletTransaction[];
  };
  onRefresh: () => Promise<void>;
}> = ({ passengerName, userPhone, bookings, lang = 'en', wallet, onRefresh }) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const { submitWalletTopupRequestInFirestore } = useFirebase();
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupAmount, setTopupAmount] = useState('2000');
  const [topupMethod, setTopupMethod] = useState<'jazzcash' | 'easypaisa' | 'bank_transfer'>('jazzcash');
  const [tidRef, setTidRef] = useState('');
  const [topupNote, setTopupNote] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const paymentAccounts = useOfficialPaymentAccounts();

  const unpaidBookings = bookings.filter(
    (b) => ['confirmed', 'on_the_way', 'arrived', 'started', 'completed'].includes(b.status) && b.payment_status !== 'PAID'
  );

  const handleSelectProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl, fileName } = await compressAndReadUploadFile(file);
      setProofDataUrl(dataUrl);
      setProofFileName(fileName);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not read receipt image.', 'رسید کی تصویر پڑھی نہیں جا سکی۔'));
    } finally {
      e.target.value = '';
    }
  };

  const handleTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTid = tidRef.trim();
    if (cleanTid.length < 2) {
      toast.warning(
        tr(
          lang,
          'Please enter the payment Transaction ID (TID) for Admin verification.',
          'ایڈمن کی تصدیق کے لیے ادائیگی کی ٹرانزیکشن آئی ڈی (TID) درج کریں۔'
        )
      );
      return;
    }
    const amt = Number(topupAmount);
    setBusy(true);
    let sqlTxId: string | undefined;
    let submittedViaServer = false;
    try {
      try {
        const res = await apiRequest<{ id?: string; txRef: string }>('/api/passenger/wallet/topup', {
          method: 'POST',
          role: 'passenger',
          body: {
            amountPkr: amt,
            method: topupMethod,
            tidRef: cleanTid,
            note: topupNote.trim(),
            proofDataUrl,
          },
        });
        sqlTxId = res?.id;
        submittedViaServer = true;
      } catch (apiErr: any) {
        if (!isNotFoundOrOfflineError(apiErr)) {
          throw apiErr;
        }
      }

      const cloudId = await submitWalletTopupRequestInFirestore({
        role: 'passenger',
        userName: passengerName,
        userPhone,
        amountPkr: amt,
        method: topupMethod,
        tidRef: cleanTid,
        note: topupNote.trim(),
        proofDataUrl,
        requestId: sqlTxId,
      }).catch(() => null);

      if (!submittedViaServer && !cloudId) {
        throw new Error(
          tr(
            lang,
            'Could not submit top-up request. Please verify your internet or Google sign-in.',
            'ٹاپ اپ درخواست جمع نہیں ہو سکی، براہِ کرم انٹرنیٹ یا لاگ اِن چیک کریں۔'
          )
        );
      }

      toast.success(
        tr(
          lang,
          `Top-up request for Rs. ${amt.toLocaleString()} (TID: ${cleanTid}) submitted for Super Admin verification.`,
          `Rs. ${amt.toLocaleString()} کی ٹاپ اپ درخواست (TID: ${cleanTid}) تصدیق کے لیے سپر ایڈمن کو بھیج دی گئی ہے۔ منظوری کے بعد بیلنس شامل ہو جائے گا۔`
        )
      );
      setTidRef('');
      setTopupNote('');
      setProofDataUrl('');
      setProofFileName('');
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Wallet top-up request failed.', 'والیٹ ریچارج درخواست ناکام ہو گئی۔'));
    } finally {
      setBusy(false);
    }
  };

  const handlePayBooking = async (bookingId: string, method: 'wallet' | 'jazzcash' | 'easypaisa') => {
    setBusy(true);
    try {
      const res = await apiRequest<{ txRef: string }>(`/api/passenger/bookings/${bookingId}/pay`, {
        method: 'POST',
        role: 'passenger',
        body: { method },
      });
      toast.success(tr(lang, `Payment confirmed (${res.txRef}).`, `ادائیگی مکمل ہو گئی (${res.txRef})۔`));
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Payment failed.', 'ادائیگی مکمل نہیں ہو سکی۔'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-24 md:pb-8">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-ds-text'}`}>
          {tr(lang, 'Wallet', 'والیٹ')}
        </h2>
        <button
          type="button"
          onClick={() => {
            downloadWalletStatementPdf(passengerName, 'Passenger', wallet.balancePkr, wallet.transactions);
            toast.info(tr(lang, 'Wallet statement PDF downloaded.', 'والیٹ اسٹیٹمنٹ پی ڈی ایف ڈاؤن لوڈ ہو گئی۔'));
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
            isDark
              ? 'bg-ds-obsidian-soft border border-zinc-800 text-zinc-300 hover:text-white hover:border-ds-gold/40'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-ds-gold" />
          <span>{tr(lang, 'PDF Statement', 'اسٹیٹمنٹ پی ڈی ایف')}</span>
        </button>
      </div>

      {/* Screen 3: Available Balance Card (Obsidian & Gold Luxury) */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-[#1A1713] via-[#121110] to-[#0A0A0C] border border-ds-gold/35 shadow-xl text-white relative overflow-hidden">
        {/* Subtle decorative gold marble glow */}
        <div className="absolute top-0 right-0 w-48 h-48 bg-ds-gold/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="relative space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-[#D4AF37]/80 font-medium">
              {tr(lang, 'Available Balance', 'دستیاب بیلنس')}
            </span>
            <div className="w-6 h-6 rounded-md border border-ds-gold/30 flex items-center justify-center text-ds-2xs font-serif text-ds-gold">
              PR
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-display text-4xl sm:text-5xl font-black text-white tracking-tight tabular-nums">
              Rs. {wallet.balancePkr.toLocaleString()}
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-ds-2xs font-semibold bg-ds-gold/15 border border-ds-gold/30 text-ds-gold-bright">
              <span className="w-1.5 h-1.5 rounded-full bg-ds-gold-bright" />
              <span>PRO RIDER · {tr(lang, 'Passenger Mode', 'مسافر موڈ')}</span>
            </div>
          </div>

          <div className="border-t border-zinc-800/80 pt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Total Payments', 'کل ادائیگیاں')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-zinc-200 mt-0.5 tabular-nums">
                Rs. {wallet.totalPaymentsPkr.toLocaleString()}
              </div>
            </div>
            <div className="border-x border-zinc-800/80">
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Outstanding', 'واجب الادا')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
                Rs. {wallet.outstandingPkr.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-ds-2xs text-zinc-400">
                {tr(lang, 'Cashback', 'کیش بیک')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-emerald-400 mt-0.5 tabular-nums">
                Rs. 0
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Screen 3: Quick Actions (Add Money, Send, History) */}
      <div>
        <h3 className={`text-xs font-bold uppercase tracking-wider mb-2.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
          {tr(lang, 'Quick Actions', 'فوری اقدامات')}
        </h3>
        <div className="grid grid-cols-3 gap-3">
          {/* Add Money */}
          <button
            type="button"
            onClick={() => setShowTopupModal(true)}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl bg-ds-gold/15 border border-ds-gold/30 flex items-center justify-center text-ds-gold">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'Add Money', 'رقم شامل')}</span>
          </button>

          {/* Send */}
          <button
            type="button"
            onClick={() => {
              if (unpaidBookings.length > 0) {
                toast.info(tr(lang, `You have ${unpaidBookings.length} pending trip bills below.`, `آپ کے پاس ${unpaidBookings.length} غیر ادا شدہ بل ہیں۔`));
              } else {
                toast.info(tr(lang, 'All trip balances are fully cleared.', 'تمام رائیڈز کے بل کلیئر ہیں۔'));
              }
            }}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-ds-text'}`}>
              <ArrowUp className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'Send', 'ارسال')}</span>
          </button>

          {/* History */}
          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('wallet-history-section');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={`p-3.5 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.98] ${
              isDark
                ? 'bg-ds-obsidian-soft border-zinc-800/80 hover:border-ds-gold/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-ds-gold text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-ds-text'}`}>
              <Clock className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold">{tr(lang, 'History', 'ہسٹری')}</span>
          </button>
        </div>
      </div>

      {/* Screen 3: Recent Transactions */}
      <div id="wallet-history-section" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Recent Transactions', 'حالیہ ٹرانزیکشنز')}
          </h3>
          <span className="text-xs text-ds-gold font-semibold cursor-pointer hover:underline">
            {tr(lang, 'View all', 'سب دیکھیں')}
          </span>
        </div>

        <div className={`rounded-2xl border divide-y overflow-hidden ${
          isDark
            ? 'bg-ds-obsidian-soft border-zinc-800/80 divide-zinc-800/60'
            : 'bg-white border-zinc-200 divide-zinc-100 shadow-xs'
        }`}>
          {wallet.transactions.length > 0 ? (
            wallet.transactions.slice(0, 6).map((tx) => {
              const isCredit = tx.type === 'credit';
              return (
                <div key={tx.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      isCredit
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-rose-500/15 text-rose-400'
                    }`}>
                      {isCredit ? <ArrowDown className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${isDark ? 'text-zinc-200' : 'text-zinc-900'}`}>
                        {tx.description || (isCredit ? 'Wallet Top-Up' : 'Ride Payment')}
                      </div>
                      <div className="text-ds-2xs text-zinc-500 truncate">
                        {tx.payment_method?.toUpperCase()} · {tx.tx_ref}
                      </div>
                      {tx.admin_note && (
                        <div className="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">
                          {tx.admin_note}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <div className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                      isCredit ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {isCredit ? '+' : '-'} Rs. {Number(tx.amount_pkr).toLocaleString()}
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="text-ds-2xs text-zinc-500 capitalize">
                        {tx.status}
                      </span>
                      {(isCredit || tx.status === 'confirmed') && (
                        <button
                          type="button"
                          onClick={() => {
                            downloadWalletReceiptPdf({
                              txRef: tx.tx_ref,
                              tidRef: tx.tid_ref,
                              userName: passengerName,
                              roleLabel: 'Passenger',
                              amountPkr: Number(tx.amount_pkr || 0),
                              method: tx.payment_method || 'wallet',
                              status: tx.status,
                              description: tx.description,
                              adminNote: tx.admin_note,
                              reviewedBy: tx.reviewed_by,
                              dateIso: tx.created_at,
                            });
                            toast.success(tr(lang, 'Official receipt PDF downloaded.', 'آفیشل رسید پی ڈی ایف ڈاؤن لوڈ ہو گئی۔'));
                          }}
                          className="px-2 py-0.5 rounded-md border border-ds-gold/50 bg-ds-gold/15 text-[10px] font-extrabold text-ds-gold hover:bg-ds-gold/25"
                        >
                          {tr(lang, 'Receipt', 'رسید')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-6 text-center space-y-1">
              <Clock className="w-6 h-6 text-zinc-500 mx-auto opacity-60" />
              <p className="text-xs text-zinc-500">
                {tr(lang, 'No transactions yet. Use Add Funds to top up.', 'ابھی تک کوئی لین دین ریکارڈ نہیں ہوا۔')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Screen 3 Bottom CTA: + Add Funds to Wallet */}
      <button
        type="button"
        onClick={() => setShowTopupModal(true)}
        className="w-full h-12 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 active:scale-[0.98] transition-transform"
      >
        <Plus className="w-4 h-4 text-black stroke-[3]" />
        <span>{tr(lang, 'Add Funds to Wallet', 'والیٹ میں رقم شامل کریں')}</span>
      </button>

      {/* Pending Booking Bills Section if any */}
      {unpaidBookings.length > 0 && (
        <div className={`rounded-2xl border p-4 space-y-3 ${
          isDark ? 'bg-[#161411] border-amber-500/30' : 'bg-amber-50 border-amber-200'
        }`}>
          <h3 className="font-display font-bold text-xs uppercase tracking-wider text-amber-500 flex items-center gap-2">
            <CreditCard className="w-4 h-4" /> {tr(lang, 'Pending Booking Bills', 'بقایا بکنگ بل')}
          </h3>
          <div className="space-y-2.5">
            {unpaidBookings.map((b) => {
              const rem = Math.max(0, Number(b.total_bill_pkr) - Number(b.amount_paid_pkr));
              return (
                <div key={b.id} className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  isDark ? 'bg-ds-obsidian-soft border-zinc-800' : 'bg-white border-amber-200'
                }`}>
                  <div>
                    <div className="font-mono text-xs font-bold text-ds-gold-soft">{b.id}</div>
                    <div className={isDark ? 'text-xs text-zinc-400' : 'text-xs text-zinc-600'}>
                      {tr(lang, 'Remaining:', 'باقی:')} <strong className={`font-mono ${isDark ? 'text-white' : 'text-ds-text'}`}>Rs. {rem.toLocaleString()}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePayBooking(b.id, 'wallet')}
                      className="px-3 py-1.5 rounded-lg bg-ds-gold-soft text-black text-xs font-bold hover:bg-ds-gold-bright"
                    >
                      {b.booking_mode === 'schedule'
                        ? tr(lang, 'Deposit to App Escrow', 'ایپ ایسکرو میں جمع کریں')
                        : tr(lang, 'Pay via Wallet', 'والیٹ سے ادا کریں')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Top-up Modal / Sheet (Slide Over) */}
      <AnimatePresence>
        {showTopupModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              transition={{ duration: 0.25 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] ${
                isDark ? 'bg-ds-obsidian-soft border-ds-gold/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-ds-gold/20 flex items-center justify-center text-ds-gold">
                    <WalletIcon className="w-4 h-4" />
                  </div>
                  <h3 className="font-display font-bold text-base">
                    {tr(lang, 'Add Funds to Wallet', 'والیٹ میں رقم شامل کریں')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTopupModal(false)}
                  className={`p-1 rounded-full ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-ds-text'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={async (e) => {
                await handleTopup(e);
                setShowTopupModal(false);
              }} className="space-y-4">
                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-400">
                    {tr(lang, 'Quick Amount (PKR)', 'فوری رقم')}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[500, 1000, 2000, 5000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopupAmount(String(amt))}
                        className={`py-2 rounded-xl border text-xs font-mono font-bold transition-colors ${
                          Number(topupAmount) === amt
                            ? 'bg-ds-gold-soft border-ds-gold-soft text-black shadow-sm'
                            : isDark
                            ? 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                            : 'bg-zinc-100 border-zinc-200 text-zinc-700'
                        }`}
                      >
                        +{amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-400 mb-1">
                      {tr(lang, 'Amount (PKR)', 'رقم (پاکستانی روپے)')}
                    </label>
                    <input
                      type="number"
                      min={100}
                      max={250000}
                      required
                      value={topupAmount}
                      onChange={(e) => setTopupAmount(e.target.value)}
                      className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-400 mb-1">
                      {tr(lang, 'Payment Channel', 'ادائیگی کا ذریعہ')}
                    </label>
                    <select
                      value={topupMethod}
                      onChange={(e) => setTopupMethod(e.target.value as any)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    >
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">EasyPaisa</option>
                      <option value="bank_transfer">Bank Transfer / Raast</option>
                    </select>
                  </div>
                </div>

                {/* Account details badge */}
                <div className="rounded-xl bg-[#1A1813] border border-ds-gold/40 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                  <div className="font-bold text-ds-gold-soft">
                    {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
                  </div>
                  <div className="font-mono text-xs space-y-0.5">
                    <div>
                      EasyPaisa: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.easypaisaNumber)}</strong>
                    </div>
                    <div>
                      JazzCash: <strong className="text-white">{formatPkAccountNumber(paymentAccounts.jazzcashNumber)}</strong>
                    </div>
                    {topupMethod === 'bank_transfer' && (
                      <div>
                        {tr(lang, 'Bank:', 'بینک:')}{' '}
                        {paymentAccounts.bankAccountNumber ? (
                          <strong className="text-emerald-300">
                            {paymentAccounts.bankName ? `${paymentAccounts.bankName} · ` : ''}
                            {paymentAccounts.bankAccountNumber} ({paymentAccounts.bankAccountTitle})
                          </strong>
                        ) : (
                          <span className="text-amber-300">
                            {tr(lang, 'Use EasyPaisa / JazzCash above or ask Admin.', 'اوپر دیے گئے EasyPaisa / JazzCash پر بھیجیں یا ایڈمن سے بینک تفصیل لیں۔')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'Transaction ID / TID Reference *', 'ٹرانزیکشن آئی ڈی (TID) *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={tidRef}
                    onChange={(e) => setTidRef(e.target.value)}
                    placeholder={tr(lang, 'e.g. 09451288321', 'مثال: 09451288321')}
                    className={`w-full px-3 py-2.5 rounded-xl border font-mono text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-400 mb-1">
                      {tr(lang, 'Short Note (Optional)', 'مختصر نوٹ (اختیاری)')}
                    </label>
                    <input
                      type="text"
                      value={topupNote}
                      onChange={(e) => setTopupNote(e.target.value)}
                      placeholder={tr(lang, 'Sender name / account', 'بھیجنے والے کا نام')}
                      className={`w-full px-3 py-2 rounded-xl border text-xs ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300 text-zinc-900'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-400 mb-1">
                      {tr(lang, 'Receipt Screenshot (Optional)', 'رسید کا اسکرین شاٹ (اختیاری)')}
                    </label>
                    <input
                      ref={proofInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleSelectProof}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => proofInputRef.current?.click()}
                      className={`w-full px-3 py-2 rounded-xl border border-dashed text-xs font-semibold flex items-center justify-center gap-1.5 truncate ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-300' : 'bg-zinc-50 border-zinc-300 text-zinc-700'
                      }`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-ds-gold shrink-0" />
                      <span className="truncate">
                        {proofFileName || tr(lang, 'Upload Slip', 'رسید اپلوڈ کریں')}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-ds-gold via-ds-gold-bright to-ds-gold-deep text-black font-extrabold text-xs shadow-md disabled:opacity-50"
                >
                  {busy
                    ? tr(lang, 'Submitting...', 'درخواست بھیجی جا رہی ہے...')
                    : tr(lang, 'Submit Top-Up for Admin Approval', 'تصدیق کے لیے ٹاپ اپ جمع کریں')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

// Screen 14: Notifications & Ride Bell Tone Settings
export const NotificationsView: React.FC<{
  notifications: AppNotification[];
  lang?: Language;
  role?: 'passenger' | 'partner';
  bellSound?: RideBellSoundId;
  onChangeBellSound?: (sound: RideBellSoundId) => void;
  onMarkAllRead: () => Promise<void>;
  onMarkOneRead?: (id: string) => Promise<void>;
  onDeleteOne?: (id: string) => Promise<void>;
  onClearAll?: () => Promise<void>;
}> = ({
  notifications,
  lang = 'en',
  role = 'passenger',
  bellSound,
  onChangeBellSound,
  onMarkAllRead,
  onMarkOneRead,
  onDeleteOne,
  onClearAll,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const deletedStorageKey = `pr_deleted_notif_ids_${role}`;

  const readDeletedIds = (): string[] => {
    try {
      const raw = localStorage.getItem(deletedStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };

  const persistDeletedIds = (ids: string[]) => {
    try {
      localStorage.setItem(deletedStorageKey, JSON.stringify(Array.from(new Set(ids)).slice(-300)));
    } catch {
      // ignore storage failure
    }
  };

  const [localBell, setLocalBell] = useState<RideBellSoundId>(() => bellSound ?? getSavedRideBellSound(role));
  const [deletedIds, setDeletedIds] = useState<string[]>(readDeletedIds);
  const [locallyReadIds, setLocallyReadIds] = useState<string[]>([]);
  const [items, setItems] = useState<AppNotification[]>(() =>
    notifications.filter((n) => !readDeletedIds().includes(n.id))
  );
  const [selectedNotification, setSelectedNotification] = useState<AppNotification | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [bellPanelOpen, setBellPanelOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'rides' | 'wallet'>('all');

  useEffect(() => {
    setItems(
      notifications
        .filter((n) => !deletedIds.includes(n.id))
        .map((n) => (locallyReadIds.includes(n.id) ? { ...n, is_read: 1 } : n))
    );
  }, [notifications, deletedIds, locallyReadIds]);

  useEffect(() => {
    if (bellSound) setLocalBell(bellSound);
  }, [bellSound]);

  const activeBell = bellSound ?? localBell;
  const activeBellMeta =
    RIDE_BELL_OPTIONS.find((o) => o.id === activeBell) || RIDE_BELL_OPTIONS[0];

  const updateBell = (next: RideBellSoundId) => {
    setLocalBell(next);
    saveRideBellSound(next, role);
    onChangeBellSound?.(next);
    window.dispatchEvent(new CustomEvent('pr:bell-updated', { detail: { role, sound: next } }));
    if (next !== 'muted') {
      playNotificationBell(next, 3);
    }
    toast.info(
      next === 'muted'
        ? tr(lang, 'Ride bell tone muted.', 'رائیڈ بیل ٹون میوٹ کر دی گئی۔')
        : tr(lang, 'Ride bell tone updated.', 'رائیڈ بیل ٹون اپڈیٹ ہو گئی۔')
    );
  };

  const handleOpenNotification = async (notif: AppNotification) => {
    const readNotif = { ...notif, is_read: 1 };
    setSelectedNotification(readNotif);
    if (notif.is_read === 0) {
      setLocallyReadIds((prev) => (prev.includes(notif.id) ? prev : [...prev, notif.id]));
      setItems((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: 1 } : n)));
      try {
        await apiRequest(`/api/${role}/notifications/${notif.id}/read`, { method: 'POST', role });
      } catch {
        // ignore if offline
      }
      if (onMarkOneRead) {
        await onMarkOneRead(notif.id).catch(() => {});
      }
    }
  };

  const handleDeleteItem = async (id: string) => {
    const nextDeleted = Array.from(new Set([...deletedIds, id]));
    setDeletedIds(nextDeleted);
    persistDeletedIds(nextDeleted);
    setItems((prev) => prev.filter((n) => n.id !== id));
    if (selectedNotification?.id === id) {
      setSelectedNotification(null);
    }
    try {
      await apiRequest(`/api/${role}/notifications/${id}`, { method: 'DELETE', role });
    } catch {
      // ignore if offline
    }
    if (onDeleteOne) {
      await onDeleteOne(id).catch(() => {});
    }
    toast.success(tr(lang, 'Notification permanently deleted.', 'نوٹیفکیشن مستقل طور پر ختم کر دیا گیا۔'));
  };

  const handleClearHistory = async () => {
    const allIds = Array.from(new Set([...deletedIds, ...items.map((n) => n.id)]));
    setDeletedIds(allIds);
    persistDeletedIds(allIds);
    setItems([]);
    setSelectedNotification(null);
    setConfirmClearOpen(false);
    try {
      await apiRequest(`/api/${role}/notifications`, { method: 'DELETE', role });
    } catch {
      // ignore if offline
    }
    if (onClearAll) {
      await onClearAll().catch(() => {});
    }
    toast.success(tr(lang, 'Notification history cleared.', 'تمام نوٹیفکیشن ہسٹری مستقل صاف کر دی گئی۔'));
  };

  const resolveNotifMeta = (notif: AppNotification) => {
    const cat = String(notif.category || 'system').toLowerCase();
    const text = `${notif.title || ''} ${notif.body || ''}`.toLowerCase();
    if (cat.includes('wallet') || cat.includes('pay') || cat.includes('escrow') || text.includes('pkr') || text.includes('rs.')) {
      return {
        label: tr(lang, 'Payment & Wallet', 'ادائیگی اور والیٹ'),
        icon: <WalletIcon className="w-4 h-4" />,
        meaningEn:
          'This alert records a fare, escrow release, or wallet balance update linked to your account.',
        meaningUr:
          'یہ اطلاع آپ کے اکاؤنٹ میں کرایہ، ایسکرو یا والیٹ بیلنس کی تبدیلی کی مکمل تفصیل دکھاتی ہے۔',
        actionHintEn: 'Review your Wallet tab anytime to verify receipts and transaction history.',
        actionHintUr: 'رسید اور مکمل ہسٹری دیکھنے کے لیے اپنا والیٹ سیکشن چیک کر سکتے ہیں۔',
      };
    }
    if (cat.includes('offer') || cat.includes('bid') || text.includes('offer') || text.includes('driver')) {
      return {
        label: tr(lang, 'Ride & Driver Offer', 'رائیڈ اور ڈرائیور آفر'),
        icon: <CarFront className="w-4 h-4" />,
        meaningEn:
          role === 'passenger'
            ? 'A verified captain responded to your ride request or updated your live trip status.'
            : 'A passenger sent a ride request, fare update, or confirmed your booking offer.',
        meaningUr:
          role === 'passenger'
            ? 'کسی تصدیق شدہ کیپٹن نے آپ کی رائیڈ پر آفر بھیجی ہے یا سفر کی تازہ صورتحال اپڈیٹ کی ہے۔'
            : 'کسی مسافر نے رائیڈ کی درخواست بھیجی ہے یا آپ کی آفر قبول/اپڈیٹ کی ہے۔',
        actionHintEn: 'Open your Rides tab to accept, track live location, or message directly.',
        actionHintUr: 'قبول کرنے، لائیو لوکیشن دیکھنے یا بات کرنے کے لیے رائیڈز ٹیب کھولیں۔',
      };
    }
    if (cat.includes('safety') || cat.includes('verify') || cat.includes('security')) {
      return {
        label: tr(lang, 'Account & Safety', 'اکاؤنٹ اور سکیورٹی'),
        icon: <ShieldCheck className="w-4 h-4" />,
        meaningEn:
          'Important verification, document approval, or trip safety confirmation for your profile.',
        meaningUr:
          'آپ کے پروفائل کی تصدیق، دستاویزات یا سفر کی سکیورٹی سے متعلق اہم اطلاع۔',
        actionHintEn: 'No extra action needed unless requested in the message above.',
        actionHintUr: 'اگر اوپر کسی کارروائی کا نہ کہا گیا ہو تو مزید کسی اقدام کی ضرورت نہیں۔',
      };
    }
    return {
      label: tr(lang, 'Trip & App Update', 'سفر اور ایپ اطلاع'),
      icon: <Bell className="w-4 h-4" />,
      meaningEn:
        'A real-time update about your PRO RIDER AI trips, routes, or service activity.',
      meaningUr:
        'پرو رائیڈر اے آئی پر آپ کے سفر، روٹس یا سروس سے متعلق تازہ اطلاع۔',
      actionHintEn: 'You can keep this alert for your records or delete it permanently below.',
      actionHintUr: 'آپ اس اطلاع کو ریکارڈ کے لیے رکھ سکتے ہیں یا نیچے سے مستقل ختم کر سکتے ہیں۔',
    };
  };

  const unreadCount = items.filter((n) => n.is_read === 0).length;
  const filteredItems = items.filter((n) => {
    if (notifFilter === 'unread') return n.is_read === 0;
    const hay = `${n.category || ''} ${n.title || ''} ${n.body || ''}`.toLowerCase();
    if (notifFilter === 'rides') {
      return hay.includes('ride') || hay.includes('trip') || hay.includes('offer') || hay.includes('booking') || hay.includes('driver') || hay.includes('route');
    }
    if (notifFilter === 'wallet') {
      return hay.includes('wallet') || hay.includes('pay') || hay.includes('escrow') || hay.includes('pkr') || hay.includes('rs.');
    }
    return true;
  });

  const formatNotifDate = (iso?: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso).replace('T', ' ').slice(0, 16);
      return d.toLocaleString(lang === 'ur' ? 'ur-PK' : 'en-PK', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(iso).replace('T', ' ').slice(0, 16);
    }
  };

  const shellClass = isDark
    ? 'bg-ds-obsidian-soft border-zinc-800/90 text-white shadow-xl'
    : 'bg-white border-zinc-200/90 text-ds-text shadow-sm';
  const secondaryBtn = `min-h-[40px] px-3.5 py-2 rounded-2xl border text-xs font-semibold transition-colors ${
    isDark
      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
      : 'border-zinc-200 bg-zinc-50 text-ds-text hover:border-ds-gold/60'
  }`;
  const destructiveBtn =
    'min-h-[40px] px-3.5 py-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 text-xs font-semibold transition-colors';
  const primaryBtn =
    'min-h-[42px] px-4 py-2 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5';

  return (
    <div className="max-w-2xl mx-auto pb-32 md:pb-10 space-y-4">
      {/* Main Clean Notifications Container */}
      <div className={`rounded-3xl border overflow-hidden divide-y ${isDark ? 'divide-zinc-800/80' : 'divide-zinc-100'} ${shellClass}`}>
        {/* Clean Header */}
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
                {tr(lang, 'Notifications', 'نوٹیفکیشنز')}
              </h2>
              <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {unreadCount > 0
                  ? tr(
                      lang,
                      `${unreadCount} unread alert${unreadCount > 1 ? 's' : ''} · Tap any item for full details`,
                      `${unreadCount} نئے نوٹیفکیشنز · مکمل تفصیل کے لیے کسی بھی کارڈ پر کلک کریں`
                    )
                  : tr(
                      lang,
                      'All caught up · Tap any notification to read full details',
                      'سب پڑھے جا چکے ہیں · مکمل تفصیل کے لیے کسی بھی اطلاع پر کلک کریں'
                    )}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setBellPanelOpen((prev) => !prev)}
                className={`min-h-[40px] px-3.5 py-2 rounded-2xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  bellPanelOpen
                    ? 'bg-ds-gold border-ds-gold text-ds-ink'
                    : isDark
                    ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
                    : 'border-zinc-200 bg-zinc-50 text-ds-text hover:border-ds-gold/60'
                }`}
              >
                {activeBell === 'muted' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{tr(lang, 'Bell Tone', 'گھنٹی آواز')}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${bellPanelOpen ? 'rotate-180' : ''}`} />
              </button>

              {items.length > 0 && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setLocallyReadIds((prev) => Array.from(new Set([...prev, ...items.map((x) => x.id)])));
                      setItems((prev) => prev.map((x) => ({ ...x, is_read: 1 })));
                      await onMarkAllRead();
                      toast.success(tr(lang, 'All notifications marked as read.', 'تمام نوٹیفکیشنز پڑھے ہوئے نشان زد کر دیے گئے۔'));
                    } catch {
                      toast.error(tr(lang, 'Could not mark notifications read.', 'نوٹیفکیشنز اپڈیٹ نہیں ہو سکے۔'));
                    }
                  }}
                  className={secondaryBtn}
                >
                  {tr(lang, 'Mark All Read', 'سب پڑھے')}
                </button>
              )}

              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className={destructiveBtn}
                >
                  {tr(lang, 'Clear All', 'سب ختم کریں')}
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs */}
          <div className={`flex items-center gap-1 p-1 rounded-2xl overflow-x-auto no-scrollbar ${isDark ? 'bg-white/[0.04]' : 'bg-zinc-100/90'}`}>
            {[
              { id: 'all' as const, label: tr(lang, `All (${items.length})`, `سب (${items.length})`) },
              { id: 'unread' as const, label: tr(lang, `Unread (${unreadCount})`, `نئے (${unreadCount})`) },
              { id: 'rides' as const, label: tr(lang, 'Rides & Offers', 'رائیڈز اور آفرز') },
              { id: 'wallet' as const, label: tr(lang, 'Wallet', 'والیٹ') },
            ].map((tabItem) => {
              const active = notifFilter === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setNotifFilter(tabItem.id)}
                  className={`flex-1 min-w-max px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                    active
                      ? isDark
                        ? 'bg-ds-gold text-ds-ink shadow-xs'
                        : 'bg-white text-ds-text shadow-xs'
                      : isDark
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-600 hover:text-ds-text'
                  }`}
                >
                  {tabItem.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Ride Bell Tone Settings (stays cleanly tucked away until tapped) */}
        {bellPanelOpen && (
          <div className={`p-5 space-y-3.5 ${isDark ? 'bg-white/[0.02]' : 'bg-zinc-50/75'}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-display text-sm font-bold">
                  {tr(lang, 'Ride Bell Tone', 'رائیڈ بیل اور گھنٹی کی آواز')}
                </h3>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(
                    lang,
                    `Current: ${activeBellMeta.labelEn}`,
                    `موجودہ آواز: ${activeBellMeta.labelUr}`
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playNotificationBell(activeBell === 'muted' ? 'slow_gentle' : activeBell, 3);
                  toast.info(tr(lang, 'Playing ride bell preview.', 'رائیڈ بیل کی آواز سنائی جا رہی ہے۔'));
                }}
                className={primaryBtn}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Test Bell', 'بیل ٹیسٹ')}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {RIDE_BELL_OPTIONS.map((opt) => {
                const selected = activeBell === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateBell(opt.id)}
                    className={`px-3 py-2.5 rounded-2xl border text-start transition-all ${
                      selected
                        ? 'bg-ds-gold border-ds-gold text-ds-ink font-bold shadow-xs'
                        : isDark
                        ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-300 hover:border-ds-gold/50'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:border-ds-gold/60'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{lang === 'ur' ? opt.labelUr : opt.labelEn}</div>
                    <div className={`text-[11px] truncate mt-0.5 ${selected ? 'text-ds-ink/80' : isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      {opt.descriptionEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {confirmClearOpen && (
          <div className="p-5 bg-rose-500/8 space-y-3">
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {tr(lang, 'Delete all notifications permanently? They will not come back.', 'کیا آپ تمام نوٹیفکیشنز ہمیشہ کے لیے ختم کرنا چاہتے ہیں؟')}
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                className={destructiveBtn}
              >
                {tr(lang, 'Yes, Delete All', 'ہاں، ختم کریں')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className={secondaryBtn}
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
            </div>
          </div>
        )}

        {/* Notifications List */}
        {filteredItems.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${isDark ? 'bg-white/[0.06] text-zinc-400' : 'bg-zinc-100 text-zinc-500'}`}>
              <Bell className="w-5 h-5" />
            </div>
            <p className="font-display font-bold text-sm">
              {tr(lang, 'No notifications here', 'یہاں کوئی نوٹیفکیشن موجود نہیں')}
            </p>
            <p className={`text-xs max-w-xs mx-auto ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(
                lang,
                'Live ride offers, trip confirmations, and wallet receipts will appear here automatically.',
                'رائیڈ آفرز، سفر کی تصدیق اور والیٹ کی تمام اطلاعات یہاں خود بخود آئیں گی۔'
              )}
            </p>
          </div>
        ) : (
          <VirtualWindowList
            items={filteredItems}
            initialCount={20}
            stepCount={20}
            className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}
            getKey={(n) => n.id}
            loadMoreLabel={tr(lang, 'Load more notifications', 'مزید نوٹیفکیشنز دکھائیں')}
            renderItem={(n) => {
              const isUnread = n.is_read === 0;
              const meta = resolveNotifMeta(n);
              return (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleOpenNotification(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleOpenNotification(n);
                    }
                  }}
                  className={`px-5 py-4 flex items-start justify-between gap-3.5 transition-colors cursor-pointer ${
                    isUnread
                      ? isDark
                        ? 'bg-ds-gold/8 hover:bg-ds-gold/12'
                        : 'bg-[#FFFBF0] hover:bg-[#FFF6DC]'
                      : isDark
                      ? 'hover:bg-zinc-800/40'
                      : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 mt-0.5 ${
                        isUnread
                          ? 'bg-ds-gold/15 border-ds-gold/45 text-ds-gold-deep dark:text-ds-gold-bright'
                          : isDark
                          ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-400'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-500'
                      }`}
                    >
                      {meta.icon}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ds-gold-deep dark:text-ds-gold-bright">
                          {meta.label}
                          {isUnread ? ` · ${tr(lang, 'New', 'نیا')}` : ''}
                        </span>
                        <span className={`font-mono text-[11px] tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {formatNotifDate(n.created_at)}
                        </span>
                      </div>
                      <p className="font-display font-bold text-[14.5px] leading-snug">
                        {n.title}
                      </p>
                      <p className={`text-[13px] leading-relaxed line-clamp-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {n.body}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-1">
                    <ChevronRight className={`w-4 h-4 ${isDark ? 'text-zinc-500' : 'text-zinc-400'} ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Full-Detail Notification Reader Sheet (Spacious, Clear & Explanatory) */}
      {selectedNotification && (() => {
        const meta = resolveNotifMeta(selectedNotification);
        return (
          <div
            className="fixed inset-0 z-[1300] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedNotification(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`pr-sheet-up w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-[2rem] sm:rounded-3xl border shadow-2xl overflow-hidden ${
                isDark
                  ? 'bg-[#12141B] border-zinc-800 text-white'
                  : 'bg-white border-zinc-200 text-ds-text'
              }`}
            >
              {/* Drag Handle (Mobile) */}
              <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
                <span className={`w-10 h-1 rounded-full ${isDark ? 'bg-white/20' : 'bg-zinc-300'}`} />
              </div>

              {/* Header */}
              <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-ds-gold/15 border border-ds-gold/35 text-ds-gold-deep dark:text-ds-gold-bright flex items-center justify-center shrink-0">
                    {meta.icon}
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-ds-gold-deep dark:text-ds-gold-bright truncate">
                      {meta.label}
                    </span>
                    <span className={`flex items-center gap-1 text-xs font-mono tabular-nums mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                      <Clock className="w-3 h-3 shrink-0" />
                      {formatNotifDate(selectedNotification.created_at)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNotification(null)}
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isDark ? 'bg-white/8 hover:bg-white/15' : 'bg-zinc-100 hover:bg-zinc-200'
                  }`}
                  aria-label={tr(lang, 'Close', 'بند کریں')}
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Spacious Scrollable Detail Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                <div className="space-y-2.5">
                  <h3 className="font-display text-lg sm:text-xl font-bold leading-snug">
                    {selectedNotification.title}
                  </h3>
                  <p className={`text-[14.5px] leading-relaxed whitespace-pre-wrap ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                    {selectedNotification.body}
                  </p>
                </div>

                {/* Clear Explanation Box: What This Notification Means */}
                <div className={`rounded-2xl p-4 border space-y-2.5 ${isDark ? 'bg-white/[0.035] border-white/10' : 'bg-[#FAF7F0] border-[#E5DECD]'}`}>
                  <div className="flex items-center gap-2 text-xs font-bold text-ds-gold-deep dark:text-ds-gold-bright">
                    <Info className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'What this notification means', 'اس نوٹیفکیشن کا مطلب')}</span>
                  </div>
                  <p className={`text-[13px] leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {tr(lang, meta.meaningEn, meta.meaningUr)}
                  </p>
                  <p className={`text-xs leading-relaxed pt-2 border-t ${isDark ? 'border-white/10 text-zinc-400' : 'border-black/8 text-zinc-600'}`}>
                    <strong className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>
                      {tr(lang, 'Next step: ', 'اگلا قدم: ')}
                    </strong>
                    {tr(lang, meta.actionHintEn, meta.actionHintUr)}
                  </p>
                </div>

                {/* Reference Meta */}
                <div className={`flex items-center justify-between text-xs pt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  <span>{tr(lang, 'Status', 'صورتحال')}: {tr(lang, 'Read', 'پڑھا گیا')}</span>
                  <span className="font-mono tabular-nums">#{String(selectedNotification.id || '').slice(-8).toUpperCase()}</span>
                </div>
              </div>

              {/* Clean Sticky Footer */}
              <div className={`px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t flex items-center justify-between gap-3 shrink-0 ${isDark ? 'border-zinc-800 bg-[#0E1016]' : 'border-zinc-100 bg-zinc-50/70'}`}>
                <button
                  type="button"
                  onClick={() => void handleDeleteItem(selectedNotification.id)}
                  className={`${destructiveBtn} inline-flex items-center gap-1.5`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Delete', 'حذف کریں')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedNotification(null)}
                  className={`${primaryBtn} px-6`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{tr(lang, 'Got It · Close', 'سمجھ گیا · بند کریں')}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

// Screen 15: Support
export const SupportView: React.FC<{
  role: 'passenger' | 'partner';
  tickets: SupportTicket[];
  defaultBookingId?: string;
  lang?: Language;
  onRefresh: () => Promise<void>;
}> = ({ role, tickets, defaultBookingId = '', lang = 'en', onRefresh }) => {
  const { isDark } = useTheme();
  const toast = useToast();
  const categories =
    role === 'passenger'
      ? [
          { value: 'Booking Complaint', label: tr(lang, 'Booking Complaint', 'بُکنگ شکایت') },
          { value: 'Payment Complaint', label: tr(lang, 'Payment Complaint', 'ادائیگی شکایت') },
          { value: 'Safety Complaint', label: tr(lang, 'Safety Complaint', 'سیفٹی شکایت') },
          { value: 'General Inquiry', label: tr(lang, 'General Inquiry', 'عام معلومات') },
        ]
      : [
          { value: 'Booking Dispute', label: tr(lang, 'Booking Dispute', 'بُکنگ تنازعہ') },
          { value: 'Payment Issue', label: tr(lang, 'Payment Issue', 'ادائیگی کا مسئلہ') },
          { value: 'Document Problem', label: tr(lang, 'Document Problem', 'دستاویزات کا مسئلہ') },
          { value: 'Vehicle Verification Issue', label: tr(lang, 'Vehicle Verification Issue', 'گاڑی تصدیق کا مسئلہ') },
        ];

  const [category, setCategory] = useState(categories[0].value);
  const [bookingId, setBookingId] = useState(defaultBookingId);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`/api/${role}/support`, {
        method: 'POST',
        role,
        body: { category, bookingId: bookingId || null, subject, message },
      });
      setSubject('');
      setMessage('');
      toast.success(tr(lang, 'Support ticket submitted. Our team will respond shortly.', 'سپورٹ ٹکٹ جمع ہو گیا ہے۔ ہماری ٹیم جلد رابطہ کرے گی۔'));
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to submit support ticket.', 'سپورٹ ٹکٹ جمع نہیں ہو سکا۔'));
    } finally {
      setBusy(false);
    }
  };

  const shellClass = isDark
    ? 'bg-ds-obsidian-soft border-zinc-800/90 text-white shadow-xl'
    : 'bg-white border-zinc-200/90 text-ds-text shadow-sm';
  const inputClass = `w-full px-3.5 py-2.5 rounded-2xl border text-sm transition-colors focus:outline-none focus:border-ds-gold ${
    isDark
      ? 'bg-ds-obsidian-elevated border-zinc-700 text-white placeholder:text-zinc-500'
      : 'bg-zinc-50 border-zinc-200 text-ds-text placeholder:text-zinc-400'
  }`;

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-24 md:pb-8">
      <div className={`rounded-3xl border overflow-hidden divide-y ${shellClass} ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-ds-micro font-bold uppercase tracking-widest text-ds-gold">
              {tr(lang, '24/7 Concierge Desk', 'چوبیس گھنٹے مدد')}
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-black tracking-tight">
              {tr(lang, 'Support Center', 'سپورٹ سینٹر')}
            </h2>
            <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              {tr(lang, 'Direct communication with PRO RIDER AI Admin Support', 'پرو رائیڈر اے آئی ایڈمن سپورٹ سے براہ راست رابطہ')}
            </p>
          </div>
          <a
            href="https://wa.me/923125007782"
            target="_blank"
            rel="noreferrer"
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>{tr(lang, 'WhatsApp Support: 03125007782', 'واٹس ایپ سپورٹ: 03125007782')}</span>
          </a>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-inherit">
          <form onSubmit={submitTicket} className="lg:col-span-5 p-5 space-y-4">
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Headphones className="w-4 h-4 text-ds-gold" />
              <span>{tr(lang, 'Open Support Ticket', 'نیا سپورٹ ٹکٹ کھولیں')}</span>
            </h3>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Category', 'زمرہ')}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={inputClass}
              >
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Booking ID (Optional)', 'بکنگ آئی ڈی (اختیاری)')}
              </label>
              <input
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                placeholder="PR-2026-..."
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Subject', 'عنوان')}
              </label>
              <input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={tr(lang, 'Brief summary of the issue', 'مسئلے کا مختصر خلاصہ')}
                className={inputClass}
              />
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Details', 'تفصیلات')}
              </label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={tr(lang, 'Describe the issue clearly...', 'مسئلے کی واضح تفصیل لکھیں...')}
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold transition-colors disabled:opacity-50"
            >
              {busy ? tr(lang, 'Sending...', 'بھیجا جا رہا ہے...') : tr(lang, 'Submit Ticket to Admin', 'ٹکٹ ایڈمن کو بھیجیں')}
            </button>
          </form>

          <div className="lg:col-span-7 flex flex-col divide-y divide-inherit">
            <div className="px-5 py-4">
              <h3 className="font-display font-bold text-base">
                {tr(lang, 'Your Tickets', 'آپ کے ٹکٹس')}
              </h3>
            </div>
            {tickets.length === 0 ? (
              <div className={`p-8 text-center text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'No support tickets submitted yet.', 'ابھی کوئی سپورٹ ٹکٹ جمع نہیں کروایا گیا۔')}
              </div>
            ) : (
              tickets.map((tkt) => (
                <div key={tkt.id} className="p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-mono font-bold text-ds-gold">{tkt.id} · {tkt.category}</span>
                    <span className={`uppercase font-bold text-ds-2xs ${
                      tkt.status === 'resolved'
                        ? 'text-emerald-500'
                        : 'text-ds-gold'
                    }`}>
                      {tkt.status}
                    </span>
                  </div>
                  <p className="font-bold text-sm">{tkt.subject}</p>
                  <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tkt.message}</p>
                  {tkt.admin_reply && (
                    <div
                      className={`p-3 rounded-2xl border text-xs ${
                        isDark ? 'bg-ds-obsidian-elevated border-ds-gold/30 text-zinc-200' : 'bg-ds-surface-warm border-ds-border-warm text-zinc-800'
                      }`}
                    >
                      <strong className="text-ds-gold">{tr(lang, 'Admin Reply:', 'ایڈمن کا جواب:')}</strong> {tkt.admin_reply}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const isSyntheticPhone = (val?: string | null) => !val || /^[GER]-/i.test(val.trim());

// Screen 16: Passenger Profile (Obsidian & Cream Gold Luxury Edition)
export const PassengerProfileView: React.FC<{
  user: User;
  bookings?: Booking[];
  lang?: Language;
  initialSection?: 'overview' | 'ride_history';
  unreadNotifications?: number;
  bellSound?: RideBellSoundId;
  walletBalancePkr?: number;
  activeRidesCount?: number;
  aiEnabled?: boolean;
  onChangeBellSound?: (sound: RideBellSoundId) => void;
  onChangeLang?: (l: Language) => void;
  onOpenNotifications?: () => void;
  onOpenRides?: () => void;
  onOpenWallet?: () => void;
  onOpenQrScanner?: () => void;
  onOpenScheduleRide?: () => void;
  onOpenCouriers?: () => void;
  onOpenCityToCity?: () => void;
  onOpenSafety?: () => void;
  onOpenRideHistory?: () => void;
  onBackToOverview?: () => void;
  onRefreshBookings?: () => Promise<void>;
  onOpenSupport?: (bookingId: string) => void;
  onNavigateRoute?: (path: string) => void;
  installButtonSlot?: React.ReactNode;
  onUpdated: (u: User) => void;
  onSwitchToDriver?: () => void;
  onLogout: () => void;
}> = ({
  user,
  bookings = [],
  lang = 'en',
  initialSection = 'overview',
  unreadNotifications = 0,
  bellSound = 'soft_gold',
  walletBalancePkr = 0,
  activeRidesCount = 0,
  aiEnabled = true,
  onChangeBellSound,
  onChangeLang,
  onOpenNotifications,
  onOpenRides,
  onOpenWallet,
  onOpenQrScanner,
  onOpenScheduleRide,
  onOpenCouriers,
  onOpenCityToCity,
  onOpenSafety,
  onOpenRideHistory,
  onBackToOverview,
  onRefreshBookings,
  onOpenSupport,
  onNavigateRoute,
  installButtonSlot,
  onUpdated,
  onSwitchToDriver,
  onLogout,
}) => {
  const { isDark, themeMeta, layoutConfig, passengerHomeStyle } = useTheme();
  const isProExpressProfile = passengerHomeStyle === 'map_express';
  const isProLiteProfile = passengerHomeStyle === 'lite';
  const useMidnightBanner = layoutConfig?.profileHeaderStyle !== 'classic';
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const { submitAvailableRideRatingInFirestore } = useFirebase();
  const toast = useToast();
  const morePayAcc = useOfficialPaymentAccounts();
  const [profileScreen, setProfileScreen] = useState<'overview' | 'ride_history'>(initialSection);
  const [hubSection, setHubSection] = useState<HubSection>('none');
  const [drawerPage, setDrawerPage] = useState<DrawerPageId>('main');
  useEffect(() => {
    setProfileScreen(initialSection);
    if (initialSection === 'ride_history') {
      setHubSection('none');
      setDrawerPage('main');
    }
  }, [initialSection]);

  const [activeModal, setActiveModal] = useState<
    | 'none'
    | 'edit_profile'
    | 'password'
    | 'saved_places'
    | 'payment_methods'
    | 'safety'
    | 'promo'
    | 'faq'
    | 'privacy'
    | 'terms'
    | 'about'
    | 'rate'
  >('none');
  const [historyInvoiceBooking, setHistoryInvoiceBooking] = useState<Booking | null>(null);
  const [historyRefreshing, setHistoryRefreshing] = useState(false);
  const [historyRatingTarget, setHistoryRatingTarget] = useState<string | null>(null);
  const [historyStars, setHistoryStars] = useState(5);
  const [historyComment, setHistoryComment] = useState('');

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  }, [drawerPage, profileScreen, hubSection]);

  useInAppBackHandler(drawerPage !== 'main', () => {
    setDrawerPage(drawerPage === 'bell' ? 'settings' : 'main');
  });

  useInAppBackHandler(activeModal !== 'none', () => {
    setActiveModal('none');
  });

  useInAppBackHandler(themeModalOpen, () => {
    setThemeModalOpen(false);
  });

  useInAppBackHandler(Boolean(historyInvoiceBooking), () => {
    setHistoryInvoiceBooking(null);
  });

  const completedHistory = React.useMemo(() => {
    const seen = new Set<string>();
    return (Array.isArray(bookings) ? bookings : [])
      .filter((b) => {
        if (!b?.id || seen.has(b.id)) return false;
        if (!isBookingCompleted(b)) return false;
        seen.add(b.id);
        return true;
      })
      .sort((a, b) =>
        String(b.actual_dropoff_time || b.created_at || '').localeCompare(
          String(a.actual_dropoff_time || a.created_at || '')
        )
      );
  }, [bookings]);

  const totalCompletedSpentPkr = React.useMemo(
    () =>
      completedHistory.reduce(
        (sum, b) => sum + Number(b.agreed_fare_pkr || b.total_bill_pkr || 0),
        0
      ),
    [completedHistory]
  );

  const [appRating, setAppRating] = useState(5);
  const [appReviewText, setAppReviewText] = useState('');
  const [fullName, setFullName] = useState(user.full_name);
  const [phoneInput, setPhoneInput] = useState(isSyntheticPhone(user.phone) ? '' : user.phone);
  const [whatsapp, setWhatsapp] = useState(isSyntheticPhone(user.whatsapp) ? '' : (user.whatsapp || ''));
  const [email, setEmail] = useState(user.email || '');
  const [city, setCity] = useState(user.city || 'Islamabad');
  const [notifyPush, setNotifyPush] = useState(Boolean(user.notify_push));
  const [notifySms, setNotifySms] = useState(Boolean(user.notify_sms));
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    setFullName(user.full_name);
    setPhoneInput(isSyntheticPhone(user.phone) ? '' : user.phone);
    setWhatsapp(isSyntheticPhone(user.whatsapp) ? '' : (user.whatsapp || ''));
    setEmail(user.email || '');
    setCity(user.city || 'Islamabad');
  }, [user.id, user.full_name, user.phone, user.whatsapp, user.email, user.city]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cleanPhone = phoneInput.trim();
      const res = await apiRequest<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        role: 'passenger',
        body: {
          fullName,
          phone: cleanPhone || undefined,
          whatsapp: whatsapp.trim(),
          email,
          city,
          notifyPush,
          notifySms,
        },
      });
      onUpdated(res.user);
      setActiveModal('none');
      toast.success(tr(lang, 'Profile updated successfully.', 'پروفائل کامیابی سے محفوظ ہو گئی۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to update profile.', 'پروفائل محفوظ نہیں ہو سکی۔'));
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        role: 'passenger',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setActiveModal('none');
      toast.success(tr(lang, 'Password changed successfully.', 'پاس ورڈ تبدیل ہو گیا۔'));
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to change password.', 'پاس ورڈ تبدیل نہیں ہو سکا۔'));
    }
  };

  const requestPhoneVerify = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/otp/request', {
        method: 'POST',
        role: 'passenger',
      });
      toast.info(res.message);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to send OTP.', 'او ٹی پی ارسال نہیں ہو سکا۔'));
    }
  };

  const requestDeletion = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/delete-request', {
        method: 'POST',
        role: 'passenger',
      });
      toast.success(res.message);
      setActiveModal('none');
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not submit deletion request.', 'درخواست جمع نہیں ہو سکی۔'));
    }
  };

  const handleRefreshHistory = async () => {
    if (!onRefreshBookings) return;
    setHistoryRefreshing(true);
    try {
      await onRefreshBookings();
    } finally {
      setHistoryRefreshing(false);
    }
  };

  const submitHistoryRating = async (bookingId: string) => {
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/rate`, {
        method: 'POST',
        role: 'passenger',
        body: { rating: historyStars, comment: historyComment },
      });
      await submitAvailableRideRatingInFirestore(bookingId, historyStars, historyComment).catch(() => false);
      setHistoryRatingTarget(null);
      setHistoryComment('');
      toast.success(tr(lang, 'Thank you! Your rating has been submitted.', 'شکریہ! آپ کی ریٹنگ محفوظ کر لی گئی ہے۔'));
      if (onRefreshBookings) await onRefreshBookings();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const savedCloud = await submitAvailableRideRatingInFirestore(
          bookingId,
          historyStars,
          historyComment
        ).catch(() => false);
        if (savedCloud) {
          setHistoryRatingTarget(null);
          setHistoryComment('');
          toast.success(
            tr(lang, 'Thank you! Your rating has been submitted.', 'شکریہ! آپ کی ریٹنگ محفوظ کر لی گئی ہے۔')
          );
          if (onRefreshBookings) await onRefreshBookings();
          return;
        }
      }
      toast.error(err?.message || tr(lang, 'Unable to submit rating.', 'ریٹنگ محفوظ نہیں ہو سکی۔'));
    }
  };

  const unifiedShellClass = isDark
    ? 'bg-ds-obsidian-soft border-zinc-800/90 divide-zinc-800/70 text-white shadow-xl'
    : 'bg-white border-zinc-200/90 divide-zinc-100 text-ds-text shadow-sm';
  const rowHoverClass = isDark ? 'hover:bg-zinc-800/45 text-zinc-100' : 'hover:bg-zinc-50 text-ds-text';
  const rowIconBoxClass =
    'w-10 h-10 rounded-2xl bg-ds-gold/12 border border-ds-gold/25 text-ds-gold flex items-center justify-center shrink-0';
  const primaryBtnClass =
    'pr-theme-btn w-full min-h-[46px] px-4 py-3 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2';
  const secondaryBtnClass = `min-h-[42px] px-3.5 py-2 rounded-2xl border text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 ${
    isDark
      ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
      : 'border-zinc-200 bg-zinc-50 text-ds-text hover:border-ds-gold/60'
  }`;
  const inputClass = `w-full px-3.5 py-2.5 rounded-2xl border text-sm transition-colors focus:outline-none focus:border-ds-gold ${
    isDark
      ? 'bg-ds-obsidian-elevated border-zinc-700 text-white placeholder:text-zinc-500'
      : 'bg-zinc-50 border-zinc-200 text-ds-text placeholder:text-zinc-400'
  }`;

  if (profileScreen === 'ride_history') {
    return (
      <div className="max-w-2xl mx-auto pb-24 md:pb-8">
        <div className={`rounded-3xl border divide-y overflow-hidden ${unifiedShellClass}`}>
          {/* Top Sub-Page Header */}
          <div className="px-5 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setProfileScreen('overview');
                  onBackToOverview?.();
                }}
                aria-label={tr(lang, 'Back to Profile', 'پروفائل پر واپس')}
                className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
                  isDark
                    ? 'bg-ds-obsidian-elevated border-zinc-700 text-zinc-200 hover:border-ds-gold/60'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-ds-gold/60'
                }`}
              >
                <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-xl font-black tracking-tight truncate">
                  {tr(lang, 'Ride History', 'سفر کی ہسٹری')}
                </h2>
                <p className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Completed rides & digital invoices', 'مکمل شدہ اسفار اور ڈیجیٹل انوائسز')}
                </p>
              </div>
            </div>

            {onRefreshBookings && (
              <button
                type="button"
                onClick={handleRefreshHistory}
                disabled={historyRefreshing}
                className={secondaryBtnClass}
              >
                <RefreshCw className={`w-3.5 h-3.5 text-ds-gold ${historyRefreshing ? 'animate-spin' : ''}`} />
                <span>{tr(lang, 'Refresh', 'ریفریش')}</span>
              </button>
            )}
          </div>

          {/* Unified Metrics Strip */}
          <div className={`grid grid-cols-2 divide-x ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
            <div className="px-5 py-4">
              <p className={`text-ds-micro font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Completed Trips', 'مکمل شدہ اسفار')}
              </p>
              <p className="font-display text-xl font-black tabular-nums mt-0.5 text-ds-gold">
                {completedHistory.length}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className={`text-ds-micro font-bold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Total Fare Value', 'کل کرایہ')}
              </p>
              <p className="font-display text-xl font-black tabular-nums mt-0.5">
                Rs. {totalCompletedSpentPkr.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Ride History Entries inside Unified Container */}
          {completedHistory.length === 0 ? (
            <div className="p-8 sm:p-10 text-center space-y-4">
              <div className={`${rowIconBoxClass} w-12 h-12 mx-auto`}>
                <History className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold">
                  {tr(lang, 'No completed rides yet', 'ابھی تک کوئی مکمل رائیڈ نہیں')}
                </p>
                <p className={`text-xs max-w-xs mx-auto leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(
                    lang,
                    'Once you finish a ride, it moves here automatically with your receipt and trip rating.',
                    'سفر مکمل ہونے کے بعد آپ کی رائیڈ، انوائس اور ریٹنگ خود بخود یہاں محفوظ ہو جائے گی۔'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileScreen('overview');
                  onBackToOverview?.();
                }}
                className={secondaryBtnClass}
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                <span>{tr(lang, 'Back to Profile', 'پروفائل پر واپس')}</span>
              </button>
            </div>
          ) : (
            <VirtualWindowList
              items={completedHistory}
              initialCount={16}
              stepCount={16}
              className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}
              getKey={(b) => b.id}
              loadMoreLabel={tr(lang, 'Load more history', 'مزید ہسٹری دکھائیں')}
              renderItem={(b) => {
                const fareAmount = Number(b.agreed_fare_pkr || b.total_bill_pkr || b.proposed_fare_pkr || 0);
                const vehicleLabel = formatVehicleLabel(b.vehicle_category_name, lang);
                const tripDate = b.pickup_date || (b.created_at ? b.created_at.slice(0, 10) : '');
                const tripTime = b.pickup_time || '';

                return (
                  <div key={b.id} className="p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-bold text-ds-gold shrink-0">{b.id}</span>
                        {(tripDate || tripTime) && (
                          <p className={`text-ds-micro font-mono tabular-nums truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            · {tripDate}{tripDate && tripTime ? ' ' : ''}{tripTime}
                          </p>
                        )}
                      </div>
                      <span className="text-ds-2xs font-bold tracking-wider uppercase text-ds-gold shrink-0">
                        {tr(lang, 'COMPLETED', 'مکمل')}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="font-display text-2xl font-black tracking-tight tabular-nums leading-none">
                          Rs. {fareAmount.toLocaleString()}
                        </div>
                        <div className={`text-ds-micro font-semibold mt-1 tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {trPaymentStatus(lang, b.payment_status)} · {b.distance_km || '10'} {tr(lang, 'km', 'کلومیٹر')}
                        </div>
                      </div>
                      <div className={`text-right text-ds-micro font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {b.booking_mode === 'go_now'
                          ? tr(lang, 'Instant Ride', 'فوری رائیڈ')
                          : trService(lang, b.service_type)}
                        {b.booking_mode === 'schedule' ? ` · ${tr(lang, 'Monthly Package', 'ماہانہ پیکیج')}` : ''}
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      isDark ? 'bg-ds-obsidian-elevated border-zinc-800 text-zinc-200' : 'bg-zinc-50 border-zinc-200 text-ds-text'
                    }`}>
                      <div className="flex items-start gap-2.5 text-xs">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold leading-snug line-clamp-1">
                            {extractShortAreaName(b.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                          </div>
                          {b.pickup_address && (
                            <div className="text-ds-micro opacity-70 line-clamp-1">{b.pickup_address}</div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 text-xs">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 mt-1 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold leading-snug line-clamp-1">
                            {extractShortAreaName(b.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                          </div>
                          {b.dropoff_address && (
                            <div className="text-ds-micro opacity-70 line-clamp-1">{b.dropoff_address}</div>
                          )}
                        </div>
                      </div>
                      <div className={`pt-2 border-t flex items-center justify-between gap-2 text-ds-micro ${
                        isDark ? 'border-zinc-800' : 'border-zinc-200'
                      }`}>
                        <span className="opacity-75">
                          {b.booking_mode === 'schedule'
                            ? b.return_journey
                              ? tr(lang, 'Two-Way', 'دو طرفہ')
                              : tr(lang, 'One-Way', 'یک طرفہ')
                            : tr(lang, 'Completed Point-to-Point', 'مکمل شدہ رائیڈ')}
                        </span>
                        <a
                          href={getGoogleMapsRouteUrl(
                            b.pickup_lat,
                            b.pickup_lng,
                            b.dropoff_lat,
                            b.dropoff_lng,
                            b.pickup_address,
                            b.dropoff_address
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-ds-gold hover:underline shrink-0"
                        >
                          <span>{tr(lang, 'Google Route', 'گوگل روٹ')}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    <div className={`flex flex-wrap items-center justify-between gap-2 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-semibold ${isDark ? 'text-zinc-200' : 'text-ds-text'}`}>
                          {vehicleLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {b.distance_km || '10'} {tr(lang, 'km', 'کلومیٹر')}
                        </span>
                      </div>
                      {b.partner_name && (
                        <span>
                          {tr(lang, 'Driver:', 'ڈرائیور:')}{' '}
                          <strong className={isDark ? 'text-zinc-200' : 'text-ds-text'}>{b.partner_name}</strong>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setHistoryInvoiceBooking(b)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold transition-colors whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Digital Invoice', 'ڈیجیٹل انوائس')}</span>
                      </button>

                      {!b.my_rating && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryRatingTarget((prev) => (prev === b.id ? null : b.id));
                            setHistoryStars(5);
                            setHistoryComment('');
                          }}
                          className={secondaryBtnClass}
                        >
                          <Star className="w-3.5 h-3.5 text-ds-gold" />
                          <span>{tr(lang, 'Rate Trip', 'ریٹنگ دیں')}</span>
                        </button>
                      )}

                      {onOpenSupport && (
                        <button
                          type="button"
                          onClick={() => onOpenSupport(b.id)}
                          className={secondaryBtnClass}
                        >
                          <HelpCircle className="w-3.5 h-3.5 text-ds-gold" />
                          <span>{tr(lang, 'Support', 'سپورٹ')}</span>
                        </button>
                      )}

                      {b.my_rating && (
                        <span className="text-xs font-semibold text-ds-gold inline-flex items-center gap-1 ms-auto whitespace-nowrap">
                          <Star className="w-3.5 h-3.5 fill-ds-gold text-ds-gold" />
                          <span>{tr(lang, `Rated ${b.my_rating}/5`, `ریٹنگ ${b.my_rating}/5`)}</span>
                        </span>
                      )}
                    </div>

                    {historyRatingTarget === b.id && (
                      <div className={`p-3 rounded-2xl border flex flex-wrap items-center gap-2.5 ${
                        isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <select
                          value={historyStars}
                          onChange={(e) => setHistoryStars(Number(e.target.value))}
                          className={`px-3 py-2 rounded-xl border text-xs ${
                            isDark ? 'bg-ds-obsidian-soft border-zinc-700 text-white' : 'bg-white border-zinc-200 text-ds-text'
                          }`}
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} {tr(lang, 'Stars', 'اسٹارز')}
                            </option>
                          ))}
                        </select>
                        <input
                          value={historyComment}
                          onChange={(e) => setHistoryComment(e.target.value)}
                          placeholder={tr(lang, 'Share trip feedback...', 'سفر کے بارے میں اپنی رائے لکھیں...')}
                          className={`flex-1 min-w-[10rem] px-3 py-2 rounded-xl border text-xs ${
                            isDark ? 'bg-ds-obsidian-soft border-zinc-700 text-white' : 'bg-white border-zinc-200 text-ds-text'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => submitHistoryRating(b.id)}
                          className="min-h-[38px] px-4 py-2 rounded-xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-xs font-extrabold whitespace-nowrap"
                        >
                          {tr(lang, 'Submit Rating', 'ریٹنگ جمع کریں')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              }}
            />
          )}
        </div>

        <InvoiceViewerModal
          booking={historyInvoiceBooking}
          viewerRole="passenger"
          passengerName={user.full_name}
          lang={lang}
          onClose={() => setHistoryInvoiceBooking(null)}
        />
      </div>
    );
  }

  if (hubSection !== 'none') {
    return (
      <UnifiedSettingsHub
        role="passenger"
        lang={lang}
        activeSection={hubSection}
        onChangeSection={setHubSection}
        userName={fullName || user.full_name}
        userEmail={email}
        userPhone={phoneInput || user.phone}
        userCity={city}
        onChangeLang={onChangeLang}
        onOpenEditProfile={() => setActiveModal('edit_profile')}
        onOpenChangePassword={() => setActiveModal('password')}
        onOpenNotifications={onOpenNotifications}
        onOpenSupport={onOpenSupport ? () => onOpenSupport('') : undefined}
        onOpenPaymentMethods={() => setActiveModal('payment_methods')}
        onOpenSavedPlaces={() => setActiveModal('saved_places')}
      />
    );
  }

  const userInitials = (fullName || user.full_name || 'PR')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'PR';

  return (
    <div className="max-w-2xl mx-auto pb-24 md:pb-8">
      {isProLiteProfile ? (
        drawerPage !== 'main' ? (
          <div
            className={`rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
              isDark
                ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
            }`}
          >
            {drawerPage === 'bell' ? (
              <DrawerBellPicker
                embedded
                lang={lang}
                bellSound={bellSound}
                onChangeBellSound={(next) => onChangeBellSound?.(next)}
                onBack={() => setDrawerPage('settings')}
              />
            ) : (
              <DrawerSubPageContent
                embedded
                role="passenger"
                lang={lang}
                page={drawerPage}
                bellSound={bellSound}
                aiEnabled={aiEnabled}
                onChangePage={setDrawerPage}
                onCloseDrawer={() => setDrawerPage('main')}
                onChangeLang={onChangeLang}
                onOpenWallet={onOpenWallet}
                onOpenSupport={onOpenSupport ? () => onOpenSupport('') : undefined}
                onNavigateRoute={onNavigateRoute}
                installButtonSlot={installButtonSlot}
              />
            )}
          </div>
        ) : (
          <div
            key="prolite-profile-main"
            className={`pr-step-slide rounded-[2rem] border overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.16)] ${
              isDark
                ? 'bg-gradient-to-b from-[#13151E] via-[#0F1118] to-[#0A0B10] border-ds-gold/25 text-white'
                : 'bg-gradient-to-b from-[#FFFFFF] via-[#FDFBF7] to-[#F7F3EA] border-zinc-200/85 text-ds-text'
            }`}
          >
            {/* PR Drawer Identity Top Header + Clean 3-Stat Strip */}
            <div
              className={`px-6 pt-6 pb-5 border-b space-y-4 ${
                isDark
                  ? 'bg-gradient-to-br from-[#1C1F2B]/80 to-transparent border-white/10'
                  : 'bg-gradient-to-br from-[#FFF9E8] to-transparent border-zinc-200/75'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-full border-2 border-ds-gold bg-ds-obsidian text-ds-gold-bright flex items-center justify-center text-lg font-display font-black shrink-0 shadow-sm">
                  {userInitials}
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-display text-lg font-extrabold leading-snug truncate">
                        {fullName || user.full_name || 'PRO RIDER'}
                      </span>
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-ds-gold" />
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModal('edit_profile')}
                      className={`px-3 py-1 rounded-full border text-[11px] font-bold shrink-0 transition-colors cursor-pointer ${
                        isDark
                          ? 'border-white/20 bg-white/10 text-white hover:border-ds-gold'
                          : 'border-zinc-300 bg-white text-ds-text hover:border-ds-gold'
                      }`}
                    >
                      {tr(lang, 'Edit', 'ترمیم')}
                    </button>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate font-medium">
                    {email || phoneInput || '0312 5007782'}
                  </div>
                  <div className="text-[11px] flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 font-semibold">
                    <span>{tr(lang, 'Passenger', 'مسافر')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-500 font-bold">{tr(lang, 'Verified', 'تصدیق شدہ')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{city}</span>
                  </div>
                </div>
              </div>

              <div className={`grid grid-cols-3 divide-x pt-3 border-t text-center ${
                isDark ? 'divide-white/10 border-white/10' : 'divide-zinc-200/80 border-zinc-200/80'
              }`}>
                <div className="px-2">
                  <span className="block text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Total Rides', 'کل سفر')}
                  </span>
                  <span className="block text-base font-black mt-0.5 tabular-nums text-ds-gold-deep dark:text-ds-gold-bright">
                    {completedHistory.length > 0 ? completedHistory.length : bookings.length}
                  </span>
                </div>
                <div className="px-2">
                  <span className="block text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Rating', 'ریٹنگ')}
                  </span>
                  <span className="inline-flex items-center justify-center gap-1 text-base font-black mt-0.5 tabular-nums">
                    <Star className="w-3.5 h-3.5 shrink-0 fill-amber-400 text-amber-500" />
                    <span>{(user as { rating?: number }).rating || '4.9'}</span>
                  </span>
                </div>
                <div className="px-2">
                  <span className="block text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {tr(lang, 'Member Since', 'ممبر از')}
                  </span>
                  <span className="block text-base font-black mt-0.5 tabular-nums">
                    {user.created_at ? new Date(user.created_at).getFullYear() : 2024}
                  </span>
                </div>
              </div>
            </div>

            {/* Group 1: Rides & Account (Exact PR Slide-Over Ordering) */}
            <nav className="px-4 pt-3 pb-2 space-y-1">
              {activeRidesCount > 0 && onOpenRides && (
                <button
                  type="button"
                  onClick={onOpenRides}
                  className="pr-no-3d pr-no-recolor pr-pop-btn w-full mb-2.5 rounded-2xl bg-[#12151C] dark:bg-gradient-to-r dark:from-[#F4C430] dark:via-[#E5B72B] dark:to-[#D4A017] text-[#F5D061] dark:text-[#0D0D10] border border-[#E5B72B]/60 px-3.5 py-3 flex items-center justify-between gap-2.5 shadow-md cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-[#F5D061]/15 dark:bg-[#0D0D10]/15 flex items-center justify-center shrink-0">
                      <CarFront className="w-4 h-4 shrink-0" />
                    </span>
                    <span className="min-w-0 text-start">
                      <span className="block text-[13px] font-black leading-tight truncate">
                        {tr(
                          lang,
                          `${activeRidesCount} Active Ride${activeRidesCount > 1 ? 's' : ''}`,
                          `${activeRidesCount} فعال رائیڈز`
                        )}
                      </span>
                      <span className="block text-[11px] font-semibold opacity-85 truncate">
                        {tr(lang, 'Track Live & View Offers', 'لائیو ٹریکنگ اور آفرز دیکھیں')}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className={`w-4 h-4 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}

              <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                {tr(lang, 'Rides & Account', 'رائیڈز اور اکاؤنٹ')}
              </span>

              <button
                type="button"
                onClick={() => setActiveModal('edit_profile')}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                    <UserIcon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Personal Info', 'ذاتی معلومات')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setProfileScreen('ride_history');
                  onOpenRideHistory?.();
                }}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <History className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Order History & Rides', 'رائیڈز کی ہسٹری')}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {completedHistory.length > 0 && (
                    <span className="font-mono text-xs font-extrabold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                      {completedHistory.length}
                    </span>
                  )}
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </span>
              </button>

              <button
                type="button"
                onClick={() => (onOpenWallet ? onOpenWallet() : setActiveModal('payment_methods'))}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <WalletIcon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Wallet & Payments', 'والیٹ اور ادائیگیاں')}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-mono font-bold text-ds-gold-deep dark:text-ds-gold-bright tabular-nums">
                    Rs. {Number(walletBalancePkr || 0).toLocaleString()}
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </span>
              </button>

              {onOpenQrScanner && (
                <button
                  type="button"
                  onClick={onOpenQrScanner}
                  className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                      <ScanQrCode className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{tr(lang, 'QR Scanner', 'کیو آر سکینر')}</span>
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}

              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={onOpenNotifications}
                  className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                      <Bell className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{tr(lang, 'Notifications', 'نوٹیفکیشنز')}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {unreadNotifications > 0 && (
                      <span className="text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                        {unreadNotifications}
                      </span>
                    )}
                    <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                  </span>
                </button>
              )}
            </nav>

            <div className="my-1.5 mx-6 border-t border-zinc-200/75 dark:border-white/10" />

            {/* Group 2: Travel Modes, Places & App Settings */}
            <nav className="px-4 py-2 space-y-1">
              <span className="block px-3 pb-1 text-[11px] font-bold tracking-wide text-zinc-400 dark:text-zinc-500">
                {tr(lang, 'Services & Settings', 'سروسز اور سیٹنگز')}
              </span>

              {onOpenCouriers && (
                <button
                  type="button"
                  onClick={onOpenCouriers}
                  className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                      <Package className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{tr(lang, 'Couriers', 'کوریئر اور پارسل')}</span>
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}

              {onOpenCityToCity && (
                <button
                  type="button"
                  onClick={onOpenCityToCity}
                  className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                      <Route className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{tr(lang, 'City to City', 'دوسرے شہر کا سفر')}</span>
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}

              {onOpenScheduleRide && (
                <button
                  type="button"
                  onClick={onOpenScheduleRide}
                  className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
                >
                  <span className="flex items-center gap-3.5 min-w-0">
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF5D6] text-ds-gold-deep'}`}>
                      <CalendarCheck className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{tr(lang, 'Schedule Ride · Pick & Drop', 'رائیڈ شیڈول کریں · پک اینڈ ڈراپ')}</span>
                  </span>
                  <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveModal('saved_places')}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <Bookmark className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Saved places', 'محفوظ مقامات')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => (onOpenSafety ? onOpenSafety() : setActiveModal('safety'))}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-emerald-500/15 text-emerald-400' : 'bg-emerald-50 text-emerald-600'}`}>
                    <ShieldCheck className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Safety', 'سیفٹی سینٹر')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setDrawerPage('settings')}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                    <Settings className="w-[18px] h-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block leading-tight truncate">{tr(lang, 'App settings', 'ایپ سیٹنگز')}</span>
                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {tr(lang, 'Themes, App Layout, Font Size, Bell & Privacy', 'تھیمز، لے آؤٹ، فونٹ سائز، بیل اور پرائیویسی')}
                    </span>
                  </span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setDrawerPage('help')}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-zinc-300' : 'bg-[#F3F4F6] text-zinc-700'}`}>
                    <HelpCircle className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setDrawerPage('about')}
                className="pr-pop-btn w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-2xl text-[14.5px] font-medium hover:bg-zinc-100/80 dark:hover:bg-white/5 transition-colors text-start cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-white/8 text-ds-gold-bright' : 'bg-[#FFF8E1] text-ds-gold-deep'}`}>
                    <Info className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{tr(lang, 'About PRO RIDER AI', 'پرو رائڈر اے آئی کے بارے میں')}</span>
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </button>
            </nav>

            {/* Clean Drawer Footer: Driver Mode CTA + Sign Out */}
            <div className="px-6 pt-3.5 pb-5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  if (onSwitchToDriver) {
                    onSwitchToDriver();
                  } else {
                    switchToPortal('partner');
                  }
                }}
                className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <span>{tr(lang, 'Driver mode', 'ڈرائیور موڈ')}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[42px] py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{tr(lang, 'Sign Out', 'لاگ آؤٹ')}</span>
              </button>
            </div>
          </div>
        )
      ) : (
      /* Unified Single Top-to-Bottom Profile Container (Express & Classic) */
      <div
        className={`rounded-3xl border divide-y overflow-hidden ${
          isProExpressProfile
            ? isDark
              ? 'bg-[#0E1017] border-[#D4A017]/40 divide-white/10 text-white shadow-[0_20px_54px_-14px_rgba(0,0,0,0.75)]'
              : 'bg-white border-[#D4A017]/45 divide-zinc-100 text-[#0D0D10] shadow-[0_18px_46px_-14px_rgba(13,27,42,0.16)]'
            : unifiedShellClass
        }`}
      >
        {/* 1. Distinct Top Identity Header + Inline 3-Stat Strip */}
        {isProExpressProfile ? (
          <div className="pr-no-recolor p-5 sm:p-6 space-y-5 bg-gradient-to-br from-[#181B27] via-[#0E1119] to-[#080A0F] text-white border-b border-[#D4A017]/30">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#F5D266] via-[#D4A017] to-[#9E720B] p-[2px] shadow-[0_0_24px_rgba(212,160,23,0.32)] shrink-0">
                <div className="w-full h-full rounded-full bg-[#0B0D14] text-[#F5D266] flex items-center justify-center text-xl font-display font-black tracking-tight">
                  {userInitials}
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-bold tracking-[0.14em] uppercase text-[#F5D266]">
                      {tr(lang, 'Pro Express Member', 'پرو ایکسپریس ممبر')}
                    </span>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="font-display text-xl font-black tracking-tight text-white truncate">
                        {fullName || user.full_name || 'PRO RIDER'}
                      </span>
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-[#F5D266]" />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal('edit_profile')}
                    className="pr-no-3d px-3.5 py-2 rounded-full border border-[#D4A017]/55 bg-[#1B1F2E] text-[#F5D266] hover:bg-[#D4A017] hover:text-[#0B0D14] text-xs font-extrabold shrink-0 transition-colors cursor-pointer"
                  >
                    {tr(lang, 'Edit', 'ترمیم')}
                  </button>
                </div>
                <div className="text-xs sm:text-sm text-zinc-300 truncate font-medium">
                  {email || phoneInput || '0312 5007782'}
                </div>
                <div className="text-xs flex items-center gap-1.5 flex-wrap text-zinc-400 font-medium">
                  <span>{tr(lang, 'Passenger', 'مسافر')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-semibold">{tr(lang, 'Verified', 'تصدیق شدہ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{city}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 divide-x divide-[#D4A017]/20 pt-4 border-t border-[#D4A017]/20 text-center">
              <div className="px-2">
                <span className="block text-[11px] font-semibold text-zinc-400">
                  {tr(lang, 'Total Rides', 'کل سفر')}
                </span>
                <span className="block text-xl font-black mt-0.5 tabular-nums text-[#F5D266]">
                  {completedHistory.length > 0 ? completedHistory.length : bookings.length}
                </span>
              </div>
              <div className="px-2">
                <span className="block text-[11px] font-semibold text-zinc-400">
                  {tr(lang, 'Rating', 'ریٹنگ')}
                </span>
                <span className="inline-flex items-center justify-center gap-1 text-xl font-black mt-0.5 tabular-nums text-white">
                  <Star className="w-4 h-4 shrink-0 fill-[#F4C430] text-[#F4C430]" />
                  <span>{(user as { rating?: number }).rating || '4.9'}</span>
                </span>
              </div>
              <div className="px-2">
                <span className="block text-[11px] font-semibold text-zinc-400">
                  {tr(lang, 'Member Since', 'ممبر از')}
                </span>
                <span className="block text-xl font-black mt-0.5 tabular-nums text-white">
                  {user.created_at ? new Date(user.created_at).getFullYear() : 2024}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenRides?.()}
                className="pr-no-3d min-h-[44px] rounded-2xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0B0D14] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>{tr(lang, 'My Rides', 'میری رائیڈز')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenNotifications?.()}
                className="pr-no-3d min-h-[44px] rounded-2xl border border-[#D4A017]/40 bg-white/[0.06] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>
                  {tr(lang, 'Alerts', 'الرٹس')}
                  {unreadNotifications > 0 ? ` (${unreadNotifications})` : ''}
                </span>
              </button>
            </div>
          </div>
        ) : (
        <div
          className={
            useMidnightBanner
              ? 'pr-profile-banner p-5 sm:p-6 space-y-5 text-white border-b'
              : `p-5 sm:p-6 space-y-5 ${
                  isDark
                    ? 'bg-gradient-to-b from-ds-gold/10 via-transparent to-transparent'
                    : 'bg-gradient-to-b from-ds-surface-warm/75 via-transparent to-transparent'
                }`
          }
        >
          <div className="flex items-center gap-4">
            <div
              className={
                useMidnightBanner
                  ? 'w-16 h-16 rounded-full bg-white text-[#0B1F4D] flex items-center justify-center text-2xl font-display font-black tracking-tight ring-2 ring-white/25 shadow-md shrink-0'
                  : 'w-16 h-16 rounded-2xl bg-ds-gold/15 border-2 border-ds-gold/60 text-ds-gold flex items-center justify-center text-xl font-display font-black tracking-tight shrink-0'
              }
            >
              {userInitials}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`font-display text-xl font-black tracking-tight truncate ${useMidnightBanner ? 'text-white' : ''}`}>
                    {fullName || user.full_name || 'PRO RIDER'}
                  </span>
                  <CheckCircle2 className={`w-4 h-4 shrink-0 ${useMidnightBanner ? 'text-ds-gold-bright' : 'text-ds-gold'}`} />
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal('edit_profile')}
                  className={
                    useMidnightBanner
                      ? 'px-3 py-1.5 rounded-xl border border-white/25 bg-white/12 text-white hover:bg-white/20 text-ds-2xs font-bold shrink-0 transition-colors'
                      : `px-3 py-1.5 rounded-xl border text-ds-2xs font-bold shrink-0 transition-colors ${
                          isDark
                            ? 'border-zinc-700 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold/60'
                            : 'border-zinc-200 bg-white text-ds-text hover:border-ds-gold/60'
                        }`
                  }
                >
                  {tr(lang, 'Edit', 'ترمیم')}
                </button>
              </div>
              <div
                className={`text-xs sm:text-sm truncate font-medium ${
                  useMidnightBanner ? 'text-white/85' : isDark ? 'text-zinc-300' : 'text-zinc-600'
                }`}
              >
                {email || phoneInput || '0312 5007782'}
              </div>
              <div
                className={`text-xs flex items-center gap-1.5 flex-wrap font-medium ${
                  useMidnightBanner ? 'text-white/80' : isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                <span>{tr(lang, 'Passenger', 'مسافر')}</span>
                <span>·</span>
                <span className={`font-bold inline-flex items-center gap-1 ${useMidnightBanner ? 'text-sky-300' : 'text-ds-gold'}`}>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(lang, 'Verified', 'تصدیق شدہ')}</span>
                </span>
                <span>·</span>
                <span>{city}</span>
              </div>
            </div>
          </div>

          {/* 3-Column Metrics Strip */}
          <div
            className={`grid grid-cols-3 divide-x pt-4 border-t text-center ${
              useMidnightBanner
                ? 'divide-white/15 border-white/15'
                : isDark
                ? 'divide-zinc-800/80 border-zinc-800/80'
                : 'divide-zinc-200/80 border-zinc-200/80'
            }`}
          >
            <div className="px-2">
              <span
                className={`block text-ds-2xs font-semibold uppercase tracking-wider ${
                  useMidnightBanner ? 'text-white/70' : isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Total Rides', 'کل سفر')}
              </span>
              <span className={`block text-xl font-black mt-0.5 tabular-nums ${useMidnightBanner ? 'text-white' : ''}`}>
                {completedHistory.length > 0 ? completedHistory.length : bookings.length}
              </span>
            </div>
            <div className="px-2">
              <span
                className={`block text-ds-2xs font-semibold uppercase tracking-wider ${
                  useMidnightBanner ? 'text-white/70' : isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Rating', 'ریٹنگ')}
              </span>
              <span className={`inline-flex items-center justify-center gap-1 text-xl font-black mt-0.5 tabular-nums ${useMidnightBanner ? 'text-white' : ''}`}>
                <Star className={`w-4 h-4 shrink-0 ${useMidnightBanner ? 'fill-ds-gold-bright text-ds-gold-bright' : 'fill-ds-gold text-ds-gold'}`} />
                <span>{(user as { rating?: number }).rating || '4.9'}</span>
              </span>
            </div>
            <div className="px-2">
              <span
                className={`block text-ds-2xs font-semibold uppercase tracking-wider ${
                  useMidnightBanner ? 'text-white/70' : isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {tr(lang, 'Member Since', 'ممبر از')}
              </span>
              <span className={`block text-xl font-black mt-0.5 tabular-nums ${useMidnightBanner ? 'text-white' : ''}`}>
                {user.created_at ? new Date(user.created_at).getFullYear() : 2024}
              </span>
            </div>
          </div>

          {useMidnightBanner && (
            <div className="rounded-2xl bg-black/25 border border-white/12 px-3 py-2 flex flex-wrap items-center justify-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-300/45 text-amber-200 text-[10px] font-extrabold uppercase tracking-wider">
                <CheckCircle2 className="w-3 h-3 text-amber-300" />
                {tr(lang, 'Verified', 'تصدیق شدہ')}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-300/45 text-yellow-100 text-[10px] font-extrabold uppercase tracking-wider">
                <Star className="w-3 h-3 fill-yellow-300 text-yellow-300" />
                {tr(lang, 'Top Rider', 'ٹاپ رائڈر')}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-300/45 text-sky-100 text-[10px] font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3 h-3 text-sky-300" />
                {tr(lang, '5-Star Rider', '5 اسٹار')}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-300/45 text-emerald-100 text-[10px] font-extrabold uppercase tracking-wider">
                <ShieldCheck className="w-3 h-3 text-emerald-300" />
                {tr(lang, 'Safe Rider', 'محفوظ مسافر')}
              </span>
            </div>
          )}
        </div>
        )}

        {/* 2. Unified My Account Section */}
        <div className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
          <div className="px-5 pt-4 pb-2 flex items-center gap-2">
            <span className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
              {tr(lang, 'My Account', 'میرا اکاؤنٹ')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('edit_profile')}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                <UserIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'Personal Info', 'ذاتی معلومات')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Name, phone, email & city', 'نام، فون، ای میل اور شہر')}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setProfileScreen('ride_history')}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                <Clock className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'Ride History', 'سفر کی ہسٹری')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {completedHistory.length > 0
                    ? tr(lang, `${completedHistory.length} rides · View invoices & details`, `${completedHistory.length} سفر · انوائسز اور تفصیلات دیکھیں`)
                    : tr(lang, 'View invoices & details', 'انوائسز اور تفصیلات دیکھیں')}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setActiveModal('saved_places')}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                <Bookmark className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'Saved Places', 'محفوظ مقامات')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Home, work & frequent pickup stops', 'گھر، دفتر اور روزانہ کے پک اپ مقامات')}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>

          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className={rowIconBoxClass}>
                  <Bell className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-tight">
                    {tr(lang, 'Notifications', 'نوٹیفکیشنز')}
                  </div>
                  <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {tr(lang, 'Ride alerts & captain updates', 'رائیڈ الرٹس اور کیپٹن اپڈیٹس')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {unreadNotifications > 0 && (
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-ds-gold text-ds-ink">
                    {unreadNotifications}
                  </span>
                )}
                <ChevronRight className={`w-4 h-4 text-zinc-400 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => setThemeModalOpen(true)}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'App Theme', 'ایپ تھیم')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {lang === 'ur' ? themeMeta.nameUr : themeMeta.nameEn}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* 3. Unified Safety, Support & Preferences Section */}
        <div className={`divide-y ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
          <div className="px-5 pt-4 pb-2 flex items-center gap-2">
            <span className="text-ds-micro font-bold uppercase tracking-wider text-ds-gold">
              {tr(lang, 'Safety, Support & Settings', 'سیفٹی، سپورٹ اور سیٹنگز')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('safety')}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                <ShieldAlert className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'Emergency Center', 'ایمرجنسی سینٹر')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'SOS, emergency contacts & safety tips', 'ایس او ایس، ایمرجنسی نمبرز اور حفاظتی ہدایات')}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
            className={`w-full px-5 py-3.5 flex items-center justify-between text-start transition-colors min-h-[58px] ${rowHoverClass}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className={rowIconBoxClass}>
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">
                  {tr(lang, 'App Permissions', 'ایپ پرمیشنز')}
                </div>
                <div className={`text-xs mt-0.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Location, notifications & microphone access', 'لوکیشن، نوٹیفکیشن اور مائیکروفون رسائی')}
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 text-zinc-400 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>

          <ProfileHubQuickRows
            lang={lang}
            isDark={isDark}
            embedded
            onOpenSettings={() => setHubSection('settings')}
            onOpenHelp={() => setHubSection('help')}
            onOpenAbout={() => setHubSection('about')}
          />
        </div>

        {/* 4. Bottom Action Bar: Clean Stacked Driver Mode + Sign Out */}
        <div className="p-4 sm:p-5 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              if (onSwitchToDriver) {
                onSwitchToDriver();
              } else {
                switchToPortal('partner');
              }
            }}
            className="pr-no-3d pr-no-recolor pr-pop-btn w-full min-h-[50px] px-4 py-3 rounded-2xl bg-ds-gold hover:bg-ds-gold-bright text-ds-ink text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
          >
            <span>{tr(lang, 'Driver mode', 'ڈرائیور موڈ')}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{tr(lang, 'Sign Out', 'لاگ آؤٹ')}</span>
          </button>
        </div>
      </div>
      )}

      <ThemePickerModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} lang={lang} />

      {/* Edit Profile Modal */}
      <AnimatePresence>
        {activeModal === 'edit_profile' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 80 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 80 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90vh] flex flex-col ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Edit Personal Information', 'ذاتی معلومات درست کریں')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-1.5 rounded-xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={saveProfile} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(lang, 'Full Name', 'پورا نام')}
                  </label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(lang, 'Mobile Number', 'موبائل نمبر')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="03XX-XXXXXXX"
                      className={`${inputClass} flex-1 font-mono`}
                    />
                    <span className="text-ds-micro font-bold px-2.5 py-2 rounded-xl bg-ds-gold/15 text-ds-gold border border-ds-gold/30 shrink-0">
                      {user.phone_verified ? tr(lang, 'Verified', 'تصدیق شدہ') : tr(lang, 'Active', 'فعال')}
                    </span>
                  </div>
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                  </label>
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(lang, 'Email', 'ای میل')}
                  </label>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(lang, 'Primary City', 'بنیادی شہر')}
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={inputClass}
                  >
                    <option value="Islamabad">Islamabad</option>
                    <option value="Rawalpindi">Rawalpindi</option>
                    <option value="Lahore">Lahore</option>
                    <option value="Karachi">Karachi</option>
                  </select>
                </div>

                <div className="space-y-2 pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyPush}
                      onChange={(e) => setNotifyPush(e.target.checked)}
                      className="accent-[#D4A017]"
                    />
                    <span>{tr(lang, 'Push Notifications & Offers', 'پش نوٹیفکیشنز اور آفرز')}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifySms}
                      onChange={(e) => setNotifySms(e.target.checked)}
                      className="accent-[#D4A017]"
                    />
                    <span>{tr(lang, 'SMS / WhatsApp Reminders', 'ایس ایم ایس / واٹس ایپ یاد دہانیاں')}</span>
                  </label>
                </div>

                <button type="submit" className={primaryBtnClass}>
                  {tr(lang, 'Save Changes', 'تبدیلیاں محفوظ کریں')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Password Modal */}
      <AnimatePresence>
        {activeModal === 'password' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Manage Password', 'پاس ورڈ تبدیل کریں')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={changePassword} className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3.5 overflow-y-auto">
                <input
                  type="password"
                  required
                  placeholder={tr(lang, 'Current Password', 'موجودہ پاس ورڈ')}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={inputClass}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder={tr(lang, 'New Password (min 6 chars)', 'نیا پاس ورڈ')}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputClass}
                />
                <button type="submit" className={primaryBtnClass}>
                  {tr(lang, 'Update Password', 'پاس ورڈ اپڈیٹ کریں')}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Saved Places Modal */}
      <AnimatePresence>
        {activeModal === 'saved_places' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Saved Places', 'محفوظ جگہیں')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className={`divide-y overflow-y-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
                <div className="px-5 py-4 flex items-center gap-3.5">
                  <div className={rowIconBoxClass}>
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">{tr(lang, 'Home', 'گھر')}</div>
                    <div className={`text-ds-micro ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>G-11/3, Islamabad</div>
                  </div>
                </div>

                <div className="px-5 py-4 flex items-center gap-3.5">
                  <div className={rowIconBoxClass}>
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">{tr(lang, 'Work', 'دفتر')}</div>
                    <div className={`text-ds-micro ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>Blue Area, Islamabad</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Payment Methods Modal */}
      <AnimatePresence>
        {activeModal === 'payment_methods' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Payment Methods', 'طریقہ ہائے ادائیگی')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className={`divide-y overflow-y-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-100'}`}>
                <div className="px-5 py-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`${rowIconBoxClass} font-bold text-xs`}>EP</div>
                    <div>
                      <div className="text-xs font-bold">EasyPaisa Wallet</div>
                      <div className={`text-ds-micro font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {formatPkAccountNumber(morePayAcc.easypaisaNumber)}
                      </div>
                    </div>
                  </div>
                  <span className="text-ds-2xs font-bold text-ds-gold">
                    {tr(lang, 'Active', 'فعال')}
                  </span>
                </div>

                <div className="px-5 py-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`${rowIconBoxClass} font-bold text-xs`}>JC</div>
                    <div>
                      <div className="text-xs font-bold">JazzCash Mobile Account</div>
                      <div className={`text-ds-micro font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {formatPkAccountNumber(morePayAcc.jazzcashNumber)}
                      </div>
                    </div>
                  </div>
                  <span className="text-ds-2xs font-bold text-ds-gold">
                    {tr(lang, 'Active', 'فعال')}
                  </span>
                </div>

                {morePayAcc.bankAccountNumber && (
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`${rowIconBoxClass} font-bold text-xs`}>BK</div>
                      <div>
                        <div className="text-xs font-bold">
                          {morePayAcc.bankName || tr(lang, 'Official Bank Account', 'آفیشل بینک اکاؤنٹ')} ({morePayAcc.bankAccountTitle})
                        </div>
                        <div className={`text-ds-micro font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {morePayAcc.bankAccountNumber}
                        </div>
                      </div>
                    </div>
                    <span className="text-ds-2xs font-bold text-ds-gold">
                      {tr(lang, 'Active', 'فعال')}
                    </span>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Safety & SOS Modal */}
      <AnimatePresence>
        {activeModal === 'safety' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-ds-gold" />
                  <span>{tr(lang, 'Safety Center & SOS', 'سیفٹی سینٹر')}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className={`p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 text-xs leading-relaxed overflow-y-auto ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                <p>
                  {tr(
                    lang,
                    'All PRO RIDER trips are tracked via live GPS. You can share real-time trip links with your family directly from the My Rides screen.',
                    'تمام رائیڈز لائیو جی پی ایس سے مانیٹر ہوتی ہیں۔ آپ مائی رائیڈز اسکرین سے کسی بھی وقت لائیو لنک شیئر کر سکتے ہیں۔'
                  )}
                </p>

                <div className={`p-3.5 rounded-2xl border space-y-1.5 ${
                  isDark ? 'border-ds-gold/30 bg-ds-gold/8' : 'border-ds-gold/35 bg-ds-surface-warm'
                }`}>
                  <div className="font-bold text-ds-gold">
                    {tr(lang, 'Emergency SOS Hotline', 'ایمرجنسی ایس او ایس')}
                  </div>
                  <p className="text-ds-micro">
                    Pakistan Police Rescue: <strong>15</strong> · Rescue Emergency: <strong>1122</strong>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={requestDeletion}
                  className="pr-theme-danger-btn w-full min-h-[46px] px-4 py-3 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Request Account Deletion', 'اکاؤنٹ حذف کرنے کی درخواست دیں')}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Promo Codes Modal */}
      <AnimatePresence>
        {activeModal === 'promo' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-ds-gold" />
                  <span>{tr(lang, 'Promo Codes & Vouchers', 'پرومو کوڈز اور رعایت')}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto space-y-3">
                <div className={`p-4 rounded-2xl border border-dashed border-ds-gold ${isDark ? 'bg-ds-obsidian-elevated' : 'bg-ds-surface-warm'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-base font-black text-ds-gold">PRORIDER10</span>
                    <span className="text-ds-2xs font-bold uppercase text-ds-gold">
                      {tr(lang, 'Active', 'فعال')}
                    </span>
                  </div>
                  <p className={`text-xs mt-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {tr(lang, 'Get 10% loyalty discount on monthly Pick & Drop packages.', 'ماہانہ پک اینڈ ڈراپ پیکیجز پر 10 فیصد رعایت حاصل کریں۔')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={primaryBtnClass}
                >
                  {tr(lang, 'Done', 'مکمل')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Help & FAQs / Privacy / Terms / About Modals */}
      <AnimatePresence>
        {(activeModal === 'faq' || activeModal === 'privacy' || activeModal === 'terms' || activeModal === 'about') && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base text-ds-gold">
                  {activeModal === 'faq' && tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}
                  {activeModal === 'privacy' && tr(lang, 'Privacy & Care', 'پرائیویسی اور صارفین کی دیکھ بھال')}
                  {activeModal === 'terms' && tr(lang, 'Terms of Service', 'سروس کی شرائط')}
                  {activeModal === 'about' && tr(lang, 'About Us · PRO RIDER AI', 'ہمارے بارے میں · PRO RIDER AI')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className={`p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 text-xs leading-relaxed overflow-y-auto ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {activeModal === 'faq' && (
                  <>
                    <div className={`p-3.5 rounded-2xl border ${isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                      <p className={`font-bold mb-1 ${isDark ? 'text-white' : 'text-ds-text'}`}>
                        {tr(lang, 'How does Instant Booking work?', 'انسٹنٹ بُکنگ کیسے کام کرتی ہے؟')}
                      </p>
                      <p>{tr(lang, 'Select Pickup & Drop-off on the map, choose your vehicle, and nearby verified Pro Partners receive your live request immediately.', 'نقشے پر پِک اپ اور ڈراپ آف منتخب کریں، گاڑی چنیں اور قریبی تصدیق شدہ پرو پارٹنرز کو فوری درخواست موصول ہو گی۔')}</p>
                    </div>
                    <div className={`p-3.5 rounded-2xl border ${isDark ? 'bg-ds-obsidian-elevated border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                      <p className={`font-bold mb-1 ${isDark ? 'text-white' : 'text-ds-text'}`}>
                        {tr(lang, 'How do I top up my wallet?', 'والیٹ میں رقم کیسے شامل کروں؟')}
                      </p>
                      <p>{tr(lang, 'Transfer via EasyPaisa (0312-5007782) or JazzCash (0314-5654722) and submit the Transaction ID (TID) in the Wallet tab for quick admin approval.', 'ایزی پیسہ (0312-5007782) یا جاز کیش (0314-5654722) پر رقم بھیج کر والٹ ٹیب میں TID جمع کریں۔')}</p>
                    </div>
                  </>
                )}
                {activeModal === 'privacy' && (
                  <div className="space-y-2.5">
                    <p>{tr(lang, 'At PRO RIDER AI, your personal information and privacy matter.', 'PRO RIDER AI میں آپ کی معلومات اور پرائیویسی کو اہمیت دی جاتی ہے۔')}</p>
                    <p>{tr(lang, 'The basic information, account, booking, and essential location details you provide are used solely to deliver platform services in an organized manner.', 'آپ کی فراہم کردہ بنیادی معلومات، اکاؤنٹ، بکنگ اور ضروری لوکیشن کی تفصیلات پلیٹ فارم کی خدمات کو منظم انداز میں فراہم کرنے کے لیے استعمال ہوتی ہیں۔')}</p>
                    <p>{tr(lang, 'We strive to connect you with verified Pro Partners and provide an easy, structured, and better travel experience from booking to journey.', 'ہماری کوشش ہے کہ آپ کو تصدیق شدہ Pro Partners کے ساتھ منسلک کیا جائے اور بکنگ سے سفر تک ایک آسان، منظم اور بہتر سفری تجربہ فراہم کیا جائے۔')}</p>
                    <p>{tr(lang, 'We consider the confidentiality and care of user information an essential part of our service.', 'ہم صارفین کی معلومات کی رازداری اور دیکھ بھال کو اپنی سروس کا اہم حصہ سمجھتے ہیں۔')}</p>
                    <p className="pt-1 font-bold text-ds-gold">PRO RIDER AI — Smart Travel, Shared Journey.</p>
                  </div>
                )}
                {activeModal === 'terms' && (
                  <p>{tr(lang, 'Passengers and Pro Partners agree to respectful conduct, transparent fare settlement, and timely arrival during scheduled Pick & Drop and Instant rides.', 'مسافر اور پرو پارٹنر باعزت رویے، شفاف کرایہ اور بروقت آمد و رفت کے پابند ہیں۔')}</p>
                )}
                {activeModal === 'about' && (
                  <div className="space-y-2.5">
                    <p className={`font-bold ${isDark ? 'text-white' : 'text-ds-text'}`}>
                      {tr(lang, 'One route, shared journey, lower costs.', 'ایک راستہ، مشترکہ سفر، کم اخراجات۔')}
                    </p>
                    <p>{tr(lang, 'PRO RIDER AI is a smart mobility platform connecting people travelling on the same route.', 'PRO RIDER AI ایک اسمارٹ موبلٹی پلیٹ فارم ہے جو ایک ہی راستے پر سفر کرنے والے لوگوں کو آپس میں جوڑتا ہے۔')}</p>
                    <p>{tr(lang, 'Our goal is to enable multiple passengers to travel in a single vehicle—reducing individual travel expenses, saving fuel, and helping reduce traffic congestion on the roads.', 'ہمارا مقصد ایک ہی گاڑی میں متعدد مسافروں کو سفر کی سہولت فراہم کرنا ہے تاکہ انفرادی سفری اخراجات کم ہوں، ایندھن کی بچت ہو اور سڑکوں پر گاڑیوں کا رش کم کرنے میں مدد ملے۔')}</p>
                    <p>{tr(lang, 'We connect passengers with verified Pro Partners operating under agreement and provide an organized system for booking, communication, and shared travel through modern technology.', 'ہم مسافروں کو معاہدے کے تحت کام کرنے والے تصدیق شدہ Pro Partners کے ساتھ منسلک کرتے ہیں اور جدید ٹیکنالوجی کے ذریعے بکنگ، رابطے اور مشترکہ سفر کا ایک منظم نظام فراہم کرتے ہیں۔')}</p>
                    <p className="font-semibold text-ds-gold">
                      {tr(lang, 'Our Vision: Better travel, lower costs, and a connected commuting community.', 'ہمارا وژن: بہتر سفر، کم اخراجات اور ایک مربوط سفری کمیونٹی۔')}
                    </p>
                    <p className="pt-1 font-bold text-ds-gold">PRO RIDER AI — Smart Travel, Shared Journey.</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Rate App Modal */}
      <AnimatePresence>
        {activeModal === 'rate' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border overflow-hidden divide-y max-h-[90dvh] flex flex-col shadow-2xl text-center ${unifiedShellClass}`}
            >
              <div className="px-5 py-4 flex items-center justify-between shrink-0">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Rate PRO RIDER AI', 'پرو رائیڈر اے آئی کو ریٹ کریں')}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveModal('none')}
                  className={`p-2 rounded-2xl ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 overflow-y-auto">
                <div className="flex justify-center gap-2 py-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button key={s} type="button" onClick={() => setAppRating(s)} className="p-1">
                      <Star className={`w-8 h-8 ${s <= appRating ? 'fill-ds-gold text-ds-gold' : 'text-zinc-500'}`} />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={appReviewText}
                  onChange={(e) => setAppReviewText(e.target.value)}
                  placeholder={tr(lang, 'Share your feedback (optional)...', 'اپنی رائے لکھیں (اختیاری)...')}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => {
                    toast.success(tr(lang, `Thank you for rating ${appRating}/5 stars!`, `${appRating} اسٹار ریٹنگ دینے کا شکریہ!`));
                    setAppReviewText('');
                    setActiveModal('none');
                  }}
                  className={primaryBtnClass}
                >
                  {tr(lang, 'Submit Rating', 'ریٹنگ جمع کریں')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <InvoiceViewerModal
        booking={historyInvoiceBooking}
        viewerRole="passenger"
        passengerName={user.full_name}
        lang={lang}
        onClose={() => setHistoryInvoiceBooking(null)}
      />
    </div>
  );
};
