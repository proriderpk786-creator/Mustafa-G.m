import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Bell,
  Bookmark,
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
  Phone,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  Route,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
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
import { StreetMap } from '../../components/StreetMap';
import { ThemePickerModal } from '../../components/ThemeSwitcher';
import { useFirebase } from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatVehicleLabel, tr, trBookingStatus, trPaymentStatus, trService } from '../../i18n/translations';
import { apiRequest, isBackendOfflineError, isNotFoundOrOfflineError } from '../../utils/api';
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
import { compressAndReadUploadFile } from '../../utils/imageUpload';
import { downloadWalletStatementPdf } from '../../utils/pdfGenerator';
import {
  getSavedRideBellSound,
  playRideBell,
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
  initialTab?: 'pending' | 'active' | 'completed' | 'cancelled';
  livePartnerLocations?: Record<string, { lat: number; lng: number }>;
  passengerLiveLocation?: { lat: number; lng: number } | null;
  onRefresh: () => Promise<void>;
  onOpenSupport: (bookingId: string) => void;
}> = ({ bookings, passengerName, lang = 'en', config = null, initialTab, livePartnerLocations = {}, passengerLiveLocation = null, onRefresh, onOpenSupport }) => {
  const { isDark } = useTheme();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const visibleBookings = (bookings || []).filter((b) => b?.id && !isRidePurged(b, nowMs));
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
  const { cancelAvailableRideInFirestore, submitAvailableRideRatingInFirestore } = useFirebase();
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
        setSecureCommTarget({ booking: match, tab: 'call', incomingOffer: detail });
      }
    };
    window.addEventListener('pr:incoming-ride-call', onIncomingCall);
    return () => window.removeEventListener('pr:incoming-ride-call', onIncomingCall);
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
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/accept-offer`, {
        method: 'POST',
        role: 'passenger',
        body: { offerId },
      });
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
    try {
      await apiRequest(`/api/passenger/bookings/${bookingId}/select-applicant`, {
        method: 'POST',
        role: 'passenger',
        body: { applicationId, partnerId },
      });
      toast.success(
        tr(
          lang,
          'Captain selected & sent to Admin for final confirmation!',
          'کیپٹن منتخب کر کے حتمی منظوری کے لیے ایڈمن کو بھیج دیا گیا!'
        )
      );
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Unable to select captain.', 'کیپٹن منتخب نہیں ہو سکا۔'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelBooking = async (bookingId: string, reasonCode?: string, reasonText?: string) => {
    setActionBusyId(bookingId);
    const markLocalCancelled = (penaltyPkr = 0) => {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('pr_local_bookings_passenger_')) {
            const raw = localStorage.getItem(k);
            if (raw) {
              const list = JSON.parse(raw) as Booking[];
              if (Array.isArray(list)) {
                localStorage.setItem(
                  k,
                  JSON.stringify(
                    list.map((b) =>
                      b.id === bookingId
                        ? {
                            ...b,
                            status: 'cancelled' as const,
                            cancelled_by_role: 'passenger',
                            cancellation_reason: reasonText || reasonCode || '',
                            cancellation_penalty_pkr: penaltyPkr,
                          }
                        : b
                    )
                  )
                );
              }
            }
          }
        }
      } catch {
        // ignore storage errors
      }
    };
    try {
      const res = await apiRequest<{ cancelled?: boolean; penaltyPkr?: number }>(
        `/api/passenger/bookings/${bookingId}/cancel`,
        {
          method: 'POST',
          role: 'passenger',
          body: { reasonCode, reasonText },
        }
      );
      const penaltyPkr = Number(res?.penaltyPkr || 0);
      await cancelAvailableRideInFirestore(bookingId).catch(() => false);
      markLocalCancelled(penaltyPkr);
      setCancelModalBooking(null);
      setTrackingBooking(null);
      await onRefresh();
      setTab('cancelled');
      if (penaltyPkr > 0) {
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
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        await cancelAvailableRideInFirestore(bookingId).catch(() => false);
        markLocalCancelled(0);
        setCancelModalBooking(null);
        setTrackingBooking(null);
        await onRefresh();
        setTab('cancelled');
        toast.info(tr(lang, 'Booking cancelled.', 'بُکنگ منسوخ کر دی گئی۔'));
        return;
      }
      toast.error(err?.message || tr(lang, 'Unable to cancel booking.', 'بُکنگ منسوخ نہیں ہو سکی۔'));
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
      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>
            {tr(lang, 'My Rides', 'میری رائیڈز')}
          </h2>
        </div>
        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={refreshing}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
            isDark
              ? 'bg-[#15151A] border border-zinc-800 text-zinc-300 hover:text-white hover:border-[#D4A017]/40'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#D4A017]' : 'text-[#D4A017]'}`} />
          <span>{tr(lang, 'Refresh', 'ریفریش')}</span>
        </button>
      </div>

      {/* Luxury Segmented Pill Tab Bar (Matching Screen 2) */}
      <div className={`p-1 rounded-full border ${isDark ? 'bg-[#121217] border-zinc-800/80' : 'bg-stone-100/90 border-stone-200'}`}>
        <div className="grid grid-cols-4 gap-1">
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
                className={`relative py-1.5 px-2 rounded-full text-[11px] sm:text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#E5B83B] text-black font-bold shadow-sm'
                    : isDark
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <span className="truncate">{tabLabels[tb]}</span>
                {count > 0 && (
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.2 rounded-full leading-none tabular-nums shrink-0 ${
                      isSelected
                        ? 'bg-black/20 text-black'
                        : isDark
                        ? 'bg-zinc-800 text-zinc-300'
                        : 'bg-stone-200 text-stone-700'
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
              isDark ? 'bg-[#121217] border-zinc-800/80 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-600'
            }`}
          >
            <Clock className="w-8 h-8 text-[#D4A017] mx-auto opacity-70" />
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E5B83B] text-black text-xs font-bold shadow-sm"
              >
                {tr(lang, `View ${pendingList.length} Pending Request(s)`, `${pendingList.length} پینڈنگ درخواستیں دیکھیں`)}
              </button>
            )}
          </motion.div>
        ) : (
          <motion.div
            key={`list-${tab}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="grid grid-cols-1 gap-5 py-1"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {filtered.map((b) => {
                const isExpired60h = isScheduledPendingExpired(b, nowMs);
                const isPending = isPendingBookingStatus(b.status) && !isExpired60h;
                const isActive = isActiveBookingStatus(b.status);
                const isHighlighted = highlightedBookingId === b.id;
                const isFemale = isFemaleBooking(b);
                const windowInfo = getScheduledWindowInfo(b, lang, nowMs);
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

                const clearStatusLabel = isPending
                  ? driverResponsesCount > 0
                    ? tr(lang, `${driverResponsesCount} CAPTAIN(S) READY`, `${driverResponsesCount} کیپٹن دستیاب`)
                    : tr(lang, 'SEARCHING DRIVERS', 'ڈرائیورز کی تلاش جاری')
                  : isActive
                  ? tr(lang, 'CAPTAIN CONFIRMED', 'کیپٹن کنفرم')
                  : b.status === 'completed'
                  ? tr(lang, 'COMPLETED', 'مکمل')
                  : isExpired60h
                  ? tr(lang, 'EXPIRED (24H)', 'مدت ختم')
                  : tr(lang, 'CANCELLED', 'منسوخ');

                return (
                  <motion.div
                    layout
                    key={b.id}
                    variants={bookingCardVariants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    transition={BOOKING_CARD_SPRING}
                    style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                    className={`pr-raised-card rounded-3xl border p-4 sm:p-5 space-y-3.5 ${
                      isDark
                        ? 'bg-[#121217] border-white/15 text-zinc-100'
                        : 'bg-white border-zinc-200 text-[#0D0D10]'
                    } ${
                      isHighlighted
                        ? 'ring-2 ring-[#0D0D10]/30 border-[#0D0D10]'
                        : ''
                    }`}
                  >
                    {/* Top Row: Booking ID + Gender + Unambiguous Status */}
                    <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-zinc-200 dark:border-white/10">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                            {b.id}
                          </span>
                          <span className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {isMonthly ? `${trService(lang, b.service_type)} · ${tr(lang, 'Monthly', 'ماہانہ')}` : tr(lang, 'Instant Ride', 'فوری رائیڈ')}
                          </span>
                        </div>
                        {(instantWindowInfo.active || windowInfo.active) && (
                          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                            {instantWindowInfo.active ? instantWindowInfo.label : windowInfo.label}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          style={{
                            backgroundColor: isFemale
                              ? 'var(--pr-female-accent, #EC4899)'
                              : 'var(--pr-male-accent, #2563EB)',
                            color: '#FFFFFF',
                          }}
                          className="pr-no-recolor px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide"
                        >
                          {isFemale ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                        </span>
                        <span
                          className={`inline-block text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                            isPending
                              ? driverResponsesCount > 0
                                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'border-zinc-300 bg-zinc-100 text-[#0D0D10] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
                              : isActive
                              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : b.status === 'completed'
                              ? 'border-zinc-400 bg-zinc-100 text-[#0D0D10] dark:border-zinc-600 dark:bg-zinc-800 dark:text-white'
                              : 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400'
                          }`}
                        >
                          {clearStatusLabel}
                        </span>
                      </div>
                    </div>

                    {/* Fare & Vehicle Summary */}
                    <div className="flex items-baseline justify-between gap-2">
                      <div className={`font-display text-2xl font-black tracking-tight tabular-nums leading-none ${
                        isDark ? 'text-white' : 'text-[#0D0D10]'
                      }`}>
                        Rs. {Number(b.agreed_fare_pkr || b.total_bill_pkr).toLocaleString()}
                      </div>
                      <div className={`text-[11px] font-semibold text-end ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {vehicleLabel} · {b.distance_km || '10'} {tr(lang, 'km', 'کلومیٹر')} · {trPaymentStatus(lang, b.payment_status)}
                      </div>
                    </div>

                    {/* Raised Pure White Pickup & Drop-off Boxes */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div
                        style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                        className={`pr-raised-box rounded-2xl border p-3 flex flex-col justify-between gap-1.5 min-w-0 ${
                          isDark ? 'bg-[#181820] border-white/15' : 'bg-white border-zinc-200'
                        }`}
                      >
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            {tr(lang, 'Pickup', 'پِک اپ')}
                          </span>
                          <p dir="auto" className="text-xs font-bold leading-snug line-clamp-2">
                            {extractShortAreaName(b.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                          </p>
                        </div>
                        <div className={`pt-1.5 border-t flex items-center gap-1 text-[11px] font-mono font-bold ${
                          isDark ? 'border-zinc-800 text-zinc-200' : 'border-zinc-200 text-[#0D0D10]'
                        }`}>
                          <Clock className="w-3 h-3 shrink-0" />
                          <span className="truncate">{pickupTimeText}</span>
                        </div>
                      </div>

                      <div
                        style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                        className={`pr-raised-box rounded-2xl border p-3 flex flex-col justify-between gap-1.5 min-w-0 ${
                          isDark ? 'bg-[#181820] border-white/15' : 'bg-white border-zinc-200'
                        }`}
                      >
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                            {tr(lang, 'Drop-off', 'ڈراپ آف')}
                          </span>
                          <p dir="auto" className="text-xs font-bold leading-snug line-clamp-2">
                            {extractShortAreaName(b.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                          </p>
                        </div>
                        <div className={`pt-1.5 border-t flex items-center gap-1 text-[11px] font-mono font-bold ${
                          isDark ? 'border-zinc-800 text-zinc-200' : 'border-zinc-200 text-[#0D0D10]'
                        }`}>
                          <Clock className="w-3 h-3 shrink-0" />
                          <span className="truncate">{dropoffTimeText}</span>
                        </div>
                      </div>
                    </div>

                    {/* Dedicated Raised Pure White Timings & Schedule Days Box */}
                    <div
                      style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                      className={`pr-raised-box rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                        isDark ? 'bg-[#16161D] border-white/15 text-zinc-100' : 'bg-white border-zinc-200 text-[#0D0D10]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-black tracking-tight truncate">
                          {simpleTimeSummary}
                        </span>
                        {isMonthly && (
                          <span className={`text-[11px] font-bold shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            · {b.return_journey ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ')}
                          </span>
                        )}
                      </div>
                      <span
                        style={
                          isDark
                            ? { backgroundColor: '#FFFFFF', color: '#0D0D10' }
                            : { backgroundColor: '#0D0D10', color: '#FFFFFF' }
                        }
                        className="pr-no-recolor inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black tracking-wide shrink-0 shadow-xs"
                      >
                        <CalendarDays className="w-3 h-3 shrink-0" />
                        <span>{shortcutDaysBadge}</span>
                      </span>
                    </div>

                    {/* Concise Captain / Response Summary Strip */}
                    {b.partner_name ? (
                      <div className={`pr-raised-box rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                        isDark ? 'bg-[#171820] border-white/15' : 'bg-white border-zinc-200'
                      }`}>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#0D0D10] overflow-hidden flex items-center justify-center shrink-0">
                            {b.partner_selfie_url ? (
                              <img src={b.partner_selfie_url} alt={b.partner_name} className="w-full h-full object-cover" />
                            ) : (
                              <UserIcon className="w-4 h-4 text-white" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold truncate">{b.partner_name}</div>
                            <div className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {b.partner_vehicle_name || vehicleLabel}
                              {b.partner_vehicle_number ? ` · ${b.partner_vehicle_number}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {trBookingStatus(lang, b.status)}
                        </span>
                      </div>
                    ) : isPending && driverResponsesCount > 0 ? (
                      <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-3 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <Users className="w-4 h-4 shrink-0" />
                        <span>
                          {tr(
                            lang,
                            `${driverResponsesCount} Captain(s) Accepted / Offered — Open Details to view car, timing & choose`,
                            `${driverResponsesCount} کیپٹن قبول/آفر کر چکے ہیں — مکمل تفصیل کھول کر گاڑی، ٹائمنگ اور کرایہ دیکھیں`
                          )}
                        </span>
                      </div>
                    ) : isPending ? (
                      <div className={`text-[11px] font-medium px-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {isMonthly
                          ? tr(
                              lang,
                              'Open 24h · All captains who accept or send offers will appear inside View Details.',
                              '24 گھنٹے فعال · قبول کرنے یا آفر بھیجنے والے تمام ڈرائیورز مکمل تفصیل میں نظر آئیں گے۔'
                            )
                          : tr(lang, 'Waiting for verified captains to accept or send offers.', 'کیپٹن کی تصدیق یا آفر کا انتظار ہے۔')}
                      </div>
                    ) : null}

                    {/* Clean Black & White Action Footer */}
                    <div className={`pt-2.5 border-t flex items-center gap-2.5 ${
                      isDark ? 'border-white/10' : 'border-zinc-200'
                    }`}>
                      {isActive && ['on_the_way', 'arrived', 'started'].includes(b.status) && (
                        <button
                          type="button"
                          onClick={() => setTrackingBooking(b)}
                          style={
                            !isDark
                              ? {
                                  backgroundColor: 'var(--pr-btn-secondary-bg, #FFFFFF)',
                                  color: 'var(--pr-btn-secondary-text, #0D0D10)',
                                }
                              : undefined
                          }
                          className={`pr-no-recolor min-h-[46px] px-4 py-2 rounded-xl border-2 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 transition-all ${
                            isDark ? 'bg-[#1B1B22] border-white/25 text-white' : 'bg-white border-[#0D0D10] text-[#0D0D10]'
                          }`}
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Track Live', 'لائیو ٹریک')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailsBooking(b)}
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
                        className="pr-no-recolor w-full min-h-[46px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98]"
                      >
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>
                          {isPending && driverResponsesCount > 0
                            ? tr(lang, `View Details & Captains (${driverResponsesCount})`, `تفصیل اور کیپٹنز دیکھیں (${driverResponsesCount})`)
                            : tr(lang, 'View Full Details & Options', 'مکمل تفصیل اور آپشنز دیکھیں')}
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pro Tip Card (Matching Reference Mockups) */}
      <div className={`rounded-2xl p-4 flex items-start gap-3 border ${
        isDark
          ? 'bg-[#151412] border-[#D4A017]/30 text-amber-100'
          : 'bg-[#FFFDF7] border-[#D4A017]/40 text-amber-950 shadow-xs'
      }`}>
        <div className="w-8 h-8 rounded-full bg-[#D4A017]/20 flex items-center justify-center shrink-0 text-base">
          💡
        </div>
        <div className="text-xs space-y-0.5 min-w-0">
          <div className="font-bold text-[#E5B83B]">
            {tr(lang, 'Pro Tip', 'پرو ٹپ')}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400 dark:text-zinc-300">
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
        const isExpired60h = isScheduledPendingExpired(dbBooking, nowMs);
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
                isDark ? 'bg-[#121217] border-white/15 text-zinc-100' : 'bg-white border-zinc-200 text-[#0D0D10]'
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
                    <span className={`font-mono text-xs font-extrabold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>{dbBooking.id}</span>
                    <span
                      style={{
                        backgroundColor: isFemaleDetail
                          ? 'var(--pr-female-accent, #EC4899)'
                          : 'var(--pr-male-accent, #2563EB)',
                        color: '#FFFFFF',
                      }}
                      className="pr-no-recolor px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide"
                    >
                      {isFemaleDetail ? tr(lang, 'Female', 'فی میل') : tr(lang, 'Male', 'میل')}
                    </span>
                    <span className={`text-[11px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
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
                  className={`pr-no-recolor min-w-[40px] min-h-[40px] p-2 rounded-xl border flex items-center justify-center shadow-xs ${
                    isDark ? 'bg-zinc-800 border-white/15 text-zinc-200 hover:bg-zinc-700' : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
                  }`}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 min-h-0 p-4 sm:p-5 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {/* Raised Pure White Summary Fare & Status Card */}
                <div
                  style={!isDark ? { backgroundColor: 'var(--pr-surface, #FFFFFF)' } : undefined}
                  className={`pr-raised-card rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2 ${
                    isDark ? 'bg-[#181822] border-white/15' : 'bg-white border-zinc-200'
                  }`}
                >
                  <div>
                    <span className="text-[11px] font-semibold text-zinc-500 block">
                      {tr(lang, 'Total Ride Fare', 'کل رائیڈ کرایہ')}
                    </span>
                    <div className={`font-display text-2xl font-black tabular-nums ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
                      isDark ? 'bg-[#181822] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        {tr(lang, 'Pickup', 'پِک اپ')}
                      </span>
                      <p dir="auto" className="text-xs sm:text-sm font-bold leading-snug break-words">
                        {dbBooking.pickup_address}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className={`rounded-xl border px-2.5 py-1.5 ${
                        isDark ? 'bg-[#121217] border-white/10' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <span className="text-[10px] font-bold uppercase text-zinc-500 block">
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
                        className={`pr-no-recolor w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow-xs ${
                          isDark ? 'bg-[#22222C] border-white/15 text-white hover:bg-white/10' : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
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
                      isDark ? 'bg-[#181822] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        <Navigation className="w-3.5 h-3.5 shrink-0" />
                        {tr(lang, 'Drop-off', 'ڈراپ آف')}
                      </span>
                      <p dir="auto" className="text-xs sm:text-sm font-bold leading-snug break-words">
                        {dbBooking.dropoff_address}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className={`rounded-xl border px-2.5 py-1.5 ${
                        isDark ? 'bg-[#121217] border-white/10' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <span className="text-[10px] font-bold uppercase text-zinc-500 block">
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
                        className={`pr-no-recolor w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow-xs ${
                          isDark ? 'bg-[#22222C] border-white/15 text-white hover:bg-white/10' : 'bg-white border-zinc-300 text-[#0D0D10] hover:bg-zinc-100'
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
                    isDark ? 'bg-[#181822] border-white/15 text-zinc-100' : 'bg-white border-zinc-200 text-[#0D0D10]'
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
                    <div className={`text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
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
                    className="pr-no-recolor w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-md transition-colors"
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
                      isDark ? 'bg-[#171720] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className={`font-display text-sm font-extrabold flex items-center gap-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
                                  ? 'bg-[#121217] border-white/15'
                                  : 'bg-white border-zinc-200'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-11 h-11 rounded-xl bg-[#0D0D10] overflow-hidden flex items-center justify-center shrink-0">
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
                                        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold">
                                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                          {Number(dc.rating).toFixed(1)}
                                        </span>
                                      )}
                                    </div>
                                    <div className={`text-[11px] font-semibold flex flex-wrap items-center gap-1.5 ${
                                      isDark ? 'text-zinc-300' : 'text-zinc-700'
                                    }`}>
                                      <span className="inline-flex items-center gap-1">
                                        <CarFront className="w-3.5 h-3.5" />
                                        {dc.vehicleName || formatVehicleLabel(dbBooking.vehicle_category_name, lang)}
                                      </span>
                                      {dc.vehicleNumber && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#0D0D10] text-white font-mono text-[10px] font-black">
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
                                  <div className={`text-[10px] font-bold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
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

                              <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1.5 border-t ${
                                isDark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-600'
                              }`}>
                                <span>
                                  {tr(lang, 'Timing:', 'ٹائمنگ:')} <strong className={isDark ? 'text-zinc-200' : 'text-[#0D0D10]'}>{pickupTimeText} → {dropoffTimeText}</strong>
                                </span>
                                <span>
                                  {dc.completedTrips || 0} {tr(lang, 'trips', 'ٹرپس')}
                                  {dc.distanceToPickupKm !== null && dc.distanceToPickupKm !== undefined
                                    ? ` · ${dc.distanceToPickupKm} km ${tr(lang, 'away', 'دور')}`
                                    : ''}
                                </span>
                              </div>

                              {dc.note && !dc.note.startsWith('Counter Offer:') && (
                                <p className={`text-[11px] italic ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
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
                                      className="pr-no-recolor flex-1 min-h-[42px] px-3 py-2 rounded-xl text-white text-xs font-extrabold shadow-sm disabled:opacity-50"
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
                                      className={`pr-no-recolor min-h-[42px] px-3.5 py-2 rounded-xl border-2 text-xs font-extrabold disabled:opacity-50 ${
                                        isDark ? 'bg-[#1D1D26] border-white/25 text-white hover:bg-white/10' : 'bg-white border-[#0D0D10] text-[#0D0D10] hover:bg-zinc-100'
                                      }`}
                                    >
                                      {tr(lang, 'Decline', 'مسترد')}
                                    </button>
                                  </>
                                ) : dc.applicationId ? (
                                  dc.passengerSelected ? (
                                    <div className="w-full rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-1.5">
                                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                                      <span>{tr(lang, 'Selected by You · Sent to Admin for Final Confirmation', 'آپ نے منتخب کر لیا · ایڈمن کی حتمی منظوری جاری ہے')}</span>
                                    </div>
                                  ) : (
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
                                      className="pr-no-recolor w-full min-h-[42px] px-3 py-2 rounded-xl text-white text-xs font-extrabold shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5"
                                    >
                                      <Check className="w-4 h-4 shrink-0" />
                                      <span>{tr(lang, 'Select Captain → Send to Admin', 'کیپٹن منتخب کریں · ایڈمن کو بھیجیں')}</span>
                                    </button>
                                  )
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
                    isDark ? 'bg-[#171720] border-zinc-800' : 'bg-stone-50 border-stone-200'
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-zinc-800 border border-[#D4A017] overflow-hidden flex items-center justify-center shrink-0">
                          {dbBooking.partner_selfie_url ? (
                            <img src={dbBooking.partner_selfie_url} alt={dbBooking.partner_name} className="w-full h-full object-cover" />
                          ) : (
                            <UserIcon className="w-5 h-5 text-[#F4C430]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{dbBooking.partner_name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>
                              {dbBooking.partner_vehicle_name || formatVehicleLabel(dbBooking.vehicle_category_name, lang)}
                            </span>
                            {dbBooking.partner_vehicle_number && (
                              <span className="px-2 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/50 font-mono text-[10px] font-black">
                                {dbBooking.partner_vehicle_number}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {isActive && (dbBooking.partner_masked_number || dbBooking.partner_phone || dbBooking.partner_id) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 font-mono text-[11px] font-bold">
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
                          className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Track Driver Live', 'لائیو ٹریکنگ')}</span>
                        </button>
                      )}
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: dbBooking, tab: 'call' })}
                          className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Masked Call', 'محفوظ کال')}</span>
                        </button>
                      )}
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => setSecureCommTarget({ booking: dbBooking, tab: 'chat' })}
                          className="min-h-[42px] px-3 py-2 rounded-xl bg-[#D4A017] hover:brightness-105 text-[#0D0D10] text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{tr(lang, 'Chat / Voice', 'چیٹ / وائس')}</span>
                        </button>
                      )}
                      {dbBooking.partner_id && (
                        <button
                          type="button"
                          onClick={() => void openDriverPublicProfile(dbBooking.partner_id!)}
                          className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                            isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700' : 'bg-white border-stone-200 text-stone-800 hover:bg-stone-100'
                          }`}
                        >
                          <UserCheck className="w-3.5 h-3.5 text-[#D4A017]" />
                          <span>{tr(lang, 'Driver Profile', 'ڈرائیور پروفائل')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Monthly Escrow + Calendar + Digital Invoice */}
                {isMonthly && (
                  <div className={`rounded-2xl border p-3.5 space-y-2.5 ${
                    isDark ? 'bg-[#171611] border-[#D4A017]/30' : 'bg-amber-50/70 border-[#D4A017]/35'
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <span className="inline-flex items-center gap-1 font-bold text-[#D4A017]">
                        <ShieldCheck className="w-4 h-4" />
                        {tr(lang, 'App Escrow:', 'ایپ ایسکرو:')} Rs. {Number(dbBooking.escrow_balance_pkr || 0).toLocaleString()}
                      </span>
                      <span className="text-emerald-500 font-bold">
                        {tr(lang, 'Released:', 'ادا شدہ:')} Rs. {Number(dbBooking.escrow_released_pkr || 0).toLocaleString()}
                      </span>
                    </div>
                    {isActive && dbBooking.payment_status !== 'PAID' && (
                      <button
                        type="button"
                        disabled={actionBusyId === `escrow-${dbBooking.id}`}
                        onClick={() => void handleDepositToEscrow(dbBooking.id)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#D4A017] text-[#0D0D10] font-extrabold text-xs flex items-center justify-center gap-1.5 hover:brightness-105 disabled:opacity-50"
                      >
                        <WalletIcon className="w-4 h-4" />
                        <span>
                          {actionBusyId === `escrow-${dbBooking.id}`
                            ? '...'
                            : tr(lang, 'Deposit Monthly Fare to App Escrow', 'ماہانہ کرایہ ایسکرو میں جمع کریں')}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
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
                    className="pr-no-recolor min-h-[46px] px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>{tr(lang, 'Digital Invoice', 'ڈیجیٹل انوائس')}</span>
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
                      className={`pr-no-recolor min-h-[46px] px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                        expandedCalendarId === dbBooking.id
                          ? 'border-[#0D0D10]'
                          : isDark
                          ? 'bg-[#181820] border-white/25 text-white'
                          : 'bg-white border-[#0D0D10] text-[#0D0D10]'
                      }`}
                    >
                      <CalendarDays className="w-4 h-4 shrink-0" />
                      <span>{tr(lang, `Calendar (${resolvePackageTotalDays(dbBooking)}d)`, `حاضری (${resolvePackageTotalDays(dbBooking)} دن)`)}</span>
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
                      className={`pr-no-recolor min-h-[46px] px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                        isDark ? 'bg-[#181820] border-white/25 text-white' : 'bg-white border-[#0D0D10] text-[#0D0D10]'
                      }`}
                    >
                      <Radio className="w-4 h-4 shrink-0" />
                      <span>{tr(lang, 'Share Live Route', 'لائیو روٹ شیئر')}</span>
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
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E5B83B] text-[#0D0D10] text-xs font-extrabold shadow-xs"
                  >
                    <Star className="w-4 h-4 fill-[#0D0D10]" />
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
                        isDark ? 'bg-[#171720] border-zinc-800' : 'bg-stone-50/80 border-stone-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setShowMoreRideActions((prev) => !prev)}
                        className={`w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          isDark ? 'hover:bg-zinc-800/60' : 'hover:bg-stone-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isDark ? 'bg-zinc-800 text-[#F4C430]' : 'bg-white border border-stone-200 text-[#B8860B]'
                            }`}
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold truncate">
                              {tr(lang, 'Ride Options & Support', 'رائیڈ آپشنز اور سپورٹ')}
                            </div>
                            <div className={`text-[11px] truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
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
                            showMoreRideActions ? 'rotate-180 text-[#D4A017]' : 'text-zinc-400'
                          }`}
                        />
                      </button>

                      {showMoreRideActions && (
                        <div
                          className={`p-3 pt-2.5 border-t space-y-2 ${
                            isDark ? 'border-zinc-800 bg-[#121218]' : 'border-stone-200 bg-white'
                          }`}
                        >
                          <div className="grid grid-cols-2 gap-2">
                            {isMonthly && (
                              <button
                                type="button"
                                onClick={() => setShareBooking(dbBooking)}
                                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                  isDark
                                    ? 'bg-[#181822] border-zinc-800 text-zinc-200 hover:border-[#D4A017]/50'
                                    : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                                }`}
                              >
                                <Radio className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                                <span className="truncate">{tr(lang, 'Share Live Route', 'لائیو روٹ شیئر')}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => triggerExternalUrl(buildBookingWhatsAppUrl(dbBooking, { passengerName }))}
                              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                isDark
                                  ? 'bg-[#181822] border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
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
                              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                isDark
                                  ? 'bg-[#181822] border-zinc-800 text-zinc-200 hover:border-[#D4A017]/50'
                                  : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                              }`}
                            >
                              <HelpCircle className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                              <span className="truncate">{tr(lang, 'Support', 'سپورٹ')}</span>
                            </button>

                            {isMonthly && (
                              <a
                                href={buildBookingWhatsAppUrl(dbBooking, { passengerName })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                                  isDark
                                    ? 'bg-[#181822] border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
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
                              className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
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
                      className={`flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs ${
                        isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-white border-zinc-200'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => submitRating(dbBooking.id)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#E5B83B] text-black text-xs font-bold"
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
              isDark ? 'bg-[#0D0D10] text-zinc-100' : 'bg-white text-[#0D0D10]'
            }`}
          >
            <div className="px-4 py-3 bg-[#0D0D10] text-white border-b border-[#D4A017]/40 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="font-display font-bold text-sm truncate">
                    {tr(lang, 'Live Captain Tracking', 'کیپٹن کی لائیو لوکیشن')}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[#F4C430] truncate">
                  {liveBooking.id} · {trBookingStatus(lang, liveBooking.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackingBooking(null)}
                className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center"
                aria-label={tr(lang, 'Close tracking', 'ٹریکنگ بند کریں')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Crisp Black Road Navigation Bar */}
            {!isFinished && (
              <div className="px-4 py-2 bg-[#111827] text-white border-b border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Navigation className="w-4 h-4 text-[#F4C430] shrink-0" />
                  <span className="font-bold truncate">
                    {liveBooking.status === 'started'
                      ? tr(lang, 'Road Route to Drop-off', 'ڈراپ آف تک روڈ روٹ')
                      : tr(lang, 'Captain Route to Your Pickup', 'کیپٹن کے آنے کا روڈ روٹ')}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono font-extrabold">
                  {trackingNavMetrics ? (
                    <>
                      <span className={trackingNavMetrics.hasTraffic ? 'text-red-400' : 'text-emerald-400'}>
                        {trackingNavMetrics.distanceKm} km · ~{trackingNavMetrics.durationMin} min
                      </span>
                      {trackingNavMetrics.hasTraffic && (
                        <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase">
                          {tr(lang, 'Traffic', 'رش')}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[#F4C430]">
                      {liveLoc ? tr(lang, 'Route Active', 'روٹ فعال') : tr(lang, 'Syncing GPS...', 'جی پی ایس...')}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="relative flex-1 min-h-[42dvh] w-full">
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
                fitFocusMode={liveBooking.status !== 'started' && liveLoc ? 'passenger_driver' : 'route'}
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

            <div className={`p-4 space-y-3 border-t shrink-0 max-h-[38dvh] overflow-y-auto ${isDark ? 'bg-[#121217] border-zinc-800' : 'bg-white border-zinc-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-13 h-13 rounded-2xl bg-zinc-800 border-2 border-[#D4A017] overflow-hidden flex items-center justify-center shrink-0">
                      {liveBooking.partner_selfie_url ? (
                        <img
                          src={liveBooking.partner_selfie_url}
                          alt={liveBooking.partner_name || 'Captain'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UserIcon className="w-6 h-6 text-[#F4C430]" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-sm truncate">
                        {liveBooking.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          {liveBooking.partner_vehicle_name || formatVehicleLabel(liveBooking.vehicle_category_name, lang)}
                        </span>
                        {liveBooking.partner_vehicle_number && (
                          <span className="px-2 py-0.5 rounded bg-[#0D0D10] text-[#F4C430] border border-[#D4A017]/60 font-mono text-[10px] font-black tracking-wider">
                            {liveBooking.partner_vehicle_number}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-lg font-black text-[#E5B83B] tabular-nums">
                      Rs. {Number(liveBooking.agreed_fare_pkr || liveBooking.total_bill_pkr).toLocaleString()}
                    </div>
                    <div className={`text-[11px] ${liveLoc ? 'text-emerald-400 font-semibold' : 'text-amber-400'}`}>
                      {liveLoc
                        ? tr(lang, 'Live GPS Signal Active', 'لائیو جی پی ایس سگنل فعال ہے')
                        : tr(lang, 'Awaiting Captain GPS Update...', 'کیپٹن کے جی پی ایس سگنل کا انتظار...')}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-500 font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{formatMaskedPhone(liveBooking.partner_masked_number || liveBooking.partner_phone, liveBooking.id)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSecureCommTarget({ booking: liveBooking, tab: 'call' })}
                      className="flex-1 min-w-[115px] py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {tr(lang, 'Masked Call', 'محفوظ کال')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSecureCommTarget({ booking: liveBooking, tab: 'chat' })}
                      className="flex-1 min-w-[115px] py-2.5 px-3 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {tr(lang, 'Chat / Voice', 'چیٹ / وائس')}
                    </button>
                    <button
                      type="button"
                      disabled={safetyCheckingId === liveBooking.id}
                      onClick={() => void handleSafetyCheck(liveBooking, liveLoc?.lat, liveLoc?.lng)}
                      className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {tr(lang, 'Safety SOS', 'سیفٹی SOS')}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerExternalUrl(buildBookingWhatsAppUrl(liveBooking, { passengerName }))}
                      className={`flex-1 min-w-[130px] py-2.5 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
                        isDark
                          ? 'bg-zinc-800 border-zinc-700 text-zinc-100 hover:bg-zinc-700'
                          : 'bg-zinc-100 border-zinc-300 text-zinc-900 hover:bg-zinc-200'
                      }`}
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                      {tr(lang, 'Share on WhatsApp', 'واٹس ایپ پر شیئر کریں')}
                    </button>
                    {['confirmed', 'on_the_way', 'arrived'].includes(liveBooking.status) && (
                      <button
                        type="button"
                        disabled={actionBusyId === liveBooking.id}
                        onClick={() => setCancelModalBooking(liveBooking)}
                        className="py-2.5 px-3 rounded-xl border border-red-500/40 bg-red-500/15 text-red-400 hover:bg-red-500/25 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        {tr(lang, 'Cancel Ride', 'رائیڈ منسوخ')}
                      </button>
                    )}
                  </div>
                  {safetyResultByBooking[liveBooking.id] && (
                    <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-[11px] text-rose-200">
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
              <span className="font-display font-bold text-sm text-[#0D0D10]">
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
                <Lock className="w-9 h-9 text-[#D4A017] mx-auto" />
                <h4 className="font-display font-bold text-base text-[#0D0D10]">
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
                <div className="h-36 bg-[#0D0D10]">
                  {driverPreview.data.cover_photo_url ? (
                    <img
                      src={driverPreview.data.cover_photo_url}
                      alt="Driver Cover"
                      className="w-full h-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="px-5 -mt-10">
                  <div className="w-20 h-20 rounded-full border-4 border-white bg-[#0D0D10] overflow-hidden flex items-center justify-center shadow">
                    {driverPreview.data.avatar_url ? (
                      <img
                        src={driverPreview.data.avatar_url}
                        alt={driverPreview.data.full_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UserCheck className="w-7 h-7 text-[#D4A017]" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <h4 className="font-display font-bold text-lg text-[#0D0D10]">
                      {driverPreview.data.full_name}
                    </h4>
                    {driverPreview.data.verification_status === 'approved' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold">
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
          initialTab={secureCommTarget.tab}
          incomingOffer={secureCommTarget.incomingOffer || null}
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
        <h2 className={`font-display text-2xl font-bold tracking-tight ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>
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
              ? 'bg-[#15151A] border border-zinc-800 text-zinc-300 hover:text-white hover:border-[#D4A017]/40'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-[#D4A017]" />
          <span>{tr(lang, 'PDF Statement', 'اسٹیٹمنٹ پی ڈی ایف')}</span>
        </button>
      </div>

      {/* Screen 3: Available Balance Card (Obsidian & Gold Luxury) */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-[#1A1713] via-[#121110] to-[#0A0A0C] border border-[#D4A017]/35 shadow-xl text-white relative overflow-hidden">
        {/* Subtle decorative gold marble glow */}
        <div className="absolute top-0 right-0 w-48 h-48 bg-[#D4A017]/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="relative space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-[#D4AF37]/80 font-medium">
              {tr(lang, 'Available Balance', 'دستیاب بیلنس')}
            </span>
            <div className="w-6 h-6 rounded-md border border-[#D4A017]/30 flex items-center justify-center text-[10px] font-serif text-[#D4A017]">
              PR
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-display text-4xl sm:text-5xl font-black text-white tracking-tight tabular-nums">
              Rs. {wallet.balancePkr.toLocaleString()}
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#D4A017]/15 border border-[#D4A017]/30 text-[#F4C430]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F4C430]" />
              <span>PRO RIDER · {tr(lang, 'Passenger Mode', 'مسافر موڈ')}</span>
            </div>
          </div>

          <div className="border-t border-zinc-800/80 pt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[10px] text-zinc-400">
                {tr(lang, 'Total Payments', 'کل ادائیگیاں')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-zinc-200 mt-0.5 tabular-nums">
                Rs. {wallet.totalPaymentsPkr.toLocaleString()}
              </div>
            </div>
            <div className="border-x border-zinc-800/80">
              <div className="text-[10px] text-zinc-400">
                {tr(lang, 'Outstanding', 'واجب الادا')}
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-amber-400 mt-0.5 tabular-nums">
                Rs. {wallet.outstandingPkr.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl bg-[#D4A017]/15 border border-[#D4A017]/30 flex items-center justify-center text-[#D4A017]">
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-[#0D0D10]'}`}>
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
                ? 'bg-[#121217] border-zinc-800/80 hover:border-[#D4A017]/50 text-zinc-100 shadow-sm'
                : 'bg-white border-zinc-200 hover:border-[#D4A017] text-zinc-900 shadow-2xs'
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${isDark ? 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300' : 'bg-zinc-100 border-zinc-200 text-[#0D0D10]'}`}>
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
          <span className="text-xs text-[#D4A017] font-semibold cursor-pointer hover:underline">
            {tr(lang, 'View all', 'سب دیکھیں')}
          </span>
        </div>

        <div className={`rounded-2xl border divide-y overflow-hidden ${
          isDark
            ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60'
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
                      <div className="text-[10px] text-zinc-500 truncate">
                        {tx.payment_method?.toUpperCase()} · {tx.tx_ref}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                      isCredit ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {isCredit ? '+' : '-'} Rs. {Number(tx.amount_pkr).toLocaleString()}
                    </div>
                    <div className="text-[10px] text-zinc-500 capitalize">
                      {tx.status}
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
        className="w-full h-12 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 active:scale-[0.98] transition-transform"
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
                  isDark ? 'bg-[#121217] border-zinc-800' : 'bg-white border-amber-200'
                }`}>
                  <div>
                    <div className="font-mono text-xs font-bold text-[#E5B83B]">{b.id}</div>
                    <div className={isDark ? 'text-xs text-zinc-400' : 'text-xs text-zinc-600'}>
                      {tr(lang, 'Remaining:', 'باقی:')} <strong className={`font-mono ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>Rs. {rem.toLocaleString()}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePayBooking(b.id, 'wallet')}
                      className="px-3 py-1.5 rounded-lg bg-[#E5B83B] text-black text-xs font-bold hover:bg-[#F4C430]"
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
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className={`flex items-center justify-between pb-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#D4A017]/20 flex items-center justify-center text-[#D4A017]">
                    <WalletIcon className="w-4 h-4" />
                  </div>
                  <h3 className="font-display font-bold text-base">
                    {tr(lang, 'Add Funds to Wallet', 'والیٹ میں رقم شامل کریں')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTopupModal(false)}
                  className={`p-1 rounded-full ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-[#0D0D10]'}`}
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
                            ? 'bg-[#E5B83B] border-[#E5B83B] text-black shadow-sm'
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
                <div className="rounded-xl bg-[#1A1813] border border-[#D4A017]/40 px-3.5 py-2.5 text-xs text-amber-200 space-y-1">
                  <div className="font-bold text-[#E5B83B]">
                    {tr(lang, 'PRO RIDER Official Account', 'پرو رائیڈر آفیشل اکاؤنٹ')}
                  </div>
                  <div className="font-mono text-xs">
                    JazzCash / EasyPaisa: <strong className="text-white">0312-5007782</strong>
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
                      <ImagePlus className="w-3.5 h-3.5 text-[#D4A017] shrink-0" />
                      <span className="truncate">
                        {proofFileName || tr(lang, 'Upload Slip', 'رسید اپلوڈ کریں')}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-xs shadow-md disabled:opacity-50"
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

  const updateBell = (next: RideBellSoundId) => {
    setLocalBell(next);
    saveRideBellSound(next, role);
    onChangeBellSound?.(next);
    window.dispatchEvent(new CustomEvent('pr:bell-updated', { detail: { role, sound: next } }));
    if (next !== 'muted') {
      playRideBell(next);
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

  return (
    <div className="space-y-5 max-w-2xl mx-auto pb-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#D4A017]">
            {tr(lang, 'Alerts & Acoustics', 'اطلاعات اور بیل')}
          </p>
          <h2 className={`font-display text-2xl sm:text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
            {tr(lang, 'Notifications & Ride Bell', 'نوٹیفکیشنز اور رائیڈ بیل')}
          </h2>
          <p className={`text-[11px] mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Tap any notification to open full details or delete permanently.', 'مکمل تفصیل پڑھنے کے لیے کسی بھی نوٹیفکیشن پر کلک کریں۔')}
          </p>
        </div>
        <div className="flex items-center gap-2">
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
            className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
              isDark
                ? 'border-[#D4A017]/40 bg-[#121217] text-[#F4C430] hover:bg-[#1E1C14]'
                : 'border-[#E5DECD] bg-white text-[#0D0D10] hover:border-[#D4A017]'
            }`}
          >
            {tr(lang, 'Mark All Read', 'سب پڑھے')}
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="px-3 py-2 rounded-xl border border-red-300 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 transition-colors"
            >
              {tr(lang, 'Clear All', 'سب ختم کریں')}
            </button>
          )}
        </div>
      </div>

      {confirmClearOpen && (
        <div className="p-4 rounded-2xl border border-red-300 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 space-y-3">
          <p className="text-xs font-bold">
            {tr(lang, 'Delete all notifications permanently? They will not come back.', 'کیا آپ تمام نوٹیفکیشنز ہمیشہ کے لیے ختم کرنا چاہتے ہیں؟')}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleClearHistory()}
              className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold shadow-xs hover:bg-red-700"
            >
              {tr(lang, 'Yes, Delete All', 'ہاں، ختم کریں')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className="px-3.5 py-1.5 rounded-xl border border-zinc-300 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-bold"
            >
              {tr(lang, 'Cancel', 'منسوخ')}
            </button>
          </div>
        </div>
      )}

      {/* Dedicated Ride Bell Tone & Mute Controller */}
      <div
        className={`rounded-3xl border p-4 sm:p-5 space-y-4 ${
          isDark
            ? 'bg-gradient-to-br from-[#16151B] to-[#121217] border-[#D4A017]/40 text-white shadow-xl'
            : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0 shadow-sm">
              {activeBell === 'muted' ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </div>
            <div>
              <h3 className={`font-display text-sm font-bold ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
                {tr(lang, 'Ride Bell Tone', 'رائیڈ بیل اور گھنٹی کی آواز')}
              </h3>
              <p className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(lang, 'Includes slow calm & traditional desi ringtones', 'دھیمی، دیسی اور کلاسک گھنٹی کی آواز منتخب کریں')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playRideBell(activeBell === 'muted' ? 'slow_gentle' : activeBell);
              toast.info(tr(lang, 'Playing ride bell preview.', 'رائیڈ بیل کی آواز سنائی جا رہی ہے۔'));
            }}
            className="pr-no-recolor inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] text-[#0D0D10] text-xs font-extrabold shadow-xs hover:brightness-105"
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
                    ? 'bg-gradient-to-br from-[#F4C430] to-[#D4A017] border-[#D4A017] text-[#0D0D10] font-bold shadow-sm'
                    : isDark
                    ? 'bg-[#181820] border-zinc-800 text-zinc-300 hover:border-[#D4A017]/50'
                    : 'bg-[#FAF7F0] border-[#E5DECD] text-zinc-700 hover:border-[#D4A017]'
                }`}
              >
                <div className="text-xs font-bold truncate">{lang === 'ur' ? opt.labelUr : opt.labelEn}</div>
                <div className={`text-[10px] truncate ${selected ? 'text-[#0D0D10]/80' : isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {opt.descriptionEn}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <div
          className={`rounded-3xl border p-10 text-center text-sm ${
            isDark ? 'bg-[#121217] border-zinc-800 text-zinc-400' : 'bg-white border-[#E5DECD] text-zinc-500'
          }`}
        >
          {tr(lang, 'No notifications yet.', 'ابھی کوئی نوٹیفکیشن موجود نہیں ہے۔')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => {
            const isUnread = n.is_read === 0;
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
                className={`rounded-2xl border p-4 flex items-start justify-between gap-3 transition-all cursor-pointer active:scale-[0.99] ${
                  isUnread
                    ? isDark
                      ? 'bg-[#1E1A10] border-[#D4A017]/65 shadow-md'
                      : 'bg-[#FFFDF5] border-[#D4A017] shadow-sm'
                    : isDark
                    ? 'bg-[#121217] border-zinc-800 hover:border-[#D4A017]/40'
                    : 'bg-white border-[#E5DECD] hover:border-[#D4A017]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      isUnread
                        ? 'bg-[#D4A017]/20 text-[#E5B83B] border border-[#D4A017]/50'
                        : isDark
                        ? 'bg-zinc-900 text-zinc-400'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-black uppercase tracking-wider text-[#D4A017]">{n.category}</span>
                        {isUnread && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                            {tr(lang, 'NEW', 'نیا')}
                          </span>
                        )}
                      </div>
                      <span className={`font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {String(n.created_at || '').replace('T', ' ').slice(0, 16)}
                      </span>
                    </div>
                    <p className={`font-bold text-sm mt-1 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>{n.title}</p>
                    <p className={`text-xs mt-1 leading-relaxed line-clamp-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {n.body}
                    </p>
                    <p className="text-[10.5px] font-bold text-[#D4A017] mt-1.5">
                      {tr(lang, 'Tap to view full details →', 'مکمل تفصیل دیکھنے کے لیے کھولیں →')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteItem(n.id);
                  }}
                  title={tr(lang, 'Delete notification', 'حذف کریں')}
                  className="p-2 rounded-xl text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Notification Reader Modal */}
      {selectedNotification && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedNotification(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-[#121217] border-[#D4A017]/50 text-white' : 'bg-white border-[#D4A017] text-[#0D0D10]'
            }`}
          >
            <div className="px-5 py-4 border-b border-[#D4A017]/30 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#D4A017] text-[#0D0D10] flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#D4A017] block">
                    {selectedNotification.category}
                  </span>
                  <span className={`text-[11px] font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {String(selectedNotification.created_at || '').replace('T', ' ').slice(0, 19)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotification(null)}
                className="p-2 rounded-xl hover:bg-zinc-500/15"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <h3 className="font-display text-lg font-black leading-snug">{selectedNotification.title}</h3>
              <p className={`text-sm leading-relaxed whitespace-pre-wrap ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                {selectedNotification.body}
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4A017]/20 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleDeleteItem(selectedNotification.id)}
                className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-700 text-xs font-extrabold hover:bg-rose-100"
              >
                {tr(lang, 'Delete Notification', 'نوٹیفکیشن حذف کریں')}
              </button>
              <button
                type="button"
                onClick={() => setSelectedNotification(null)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] text-xs font-black"
              >
                {tr(lang, 'Close', 'بند کریں')}
              </button>
            </div>
          </div>
        </div>
      )}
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

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#D4A017]">
            {tr(lang, '24/7 Concierge Desk', 'چوبیس گھنٹے مدد')}
          </p>
          <h2 className={`font-display text-2xl sm:text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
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
          className="pr-no-recolor inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#D4A017] to-[#F4C430] text-[#0D0D10] text-xs font-extrabold shadow-md hover:brightness-105"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          {tr(lang, 'WhatsApp Support: 03125007782', 'واٹس ایپ سپورٹ: 03125007782')}
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={submitTicket}
          className={`lg:col-span-5 rounded-3xl border p-5 sm:p-6 space-y-4 ${
            isDark
              ? 'bg-[#121217] border-[#D4A017]/35 text-white shadow-xl'
              : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
          }`}
        >
          <h3 className={`font-display font-bold text-base flex items-center gap-2 ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
            <Headphones className="w-4 h-4 text-[#D4A017]" />
            {tr(lang, 'Open Support Ticket', 'نیا سپورٹ ٹکٹ کھولیں')}
          </h3>
          <div>
            <label className={`block text-xs font-semibold mb-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {tr(lang, 'Category', 'زمرہ')}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm ${
                isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
              }`}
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
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono ${
                isDark ? 'bg-[#181820] border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
              }`}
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
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm ${
                isDark ? 'bg-[#181820] border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
              }`}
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
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm ${
                isDark ? 'bg-[#181820] border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-[#E5DECD] text-[#0D0D10]'
              }`}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold shadow-md hover:brightness-105 disabled:opacity-50"
          >
            {busy ? tr(lang, 'Sending...', 'بھیجا جا رہا ہے...') : tr(lang, 'Submit Ticket to Admin', 'ٹکٹ ایڈمن کو بھیجیں')}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          <h3 className={`font-display font-bold text-base ${isDark ? 'text-white' : 'text-[#0D0D10]'}`}>
            {tr(lang, 'Your Tickets', 'آپ کے ٹکٹس')}
          </h3>
          {tickets.length === 0 ? (
            <div
              className={`rounded-3xl border p-8 text-center text-xs ${
                isDark ? 'bg-[#121217] border-zinc-800 text-zinc-400' : 'bg-white border-[#E5DECD] text-zinc-500'
              }`}
            >
              {tr(lang, 'No support tickets submitted yet.', 'ابھی کوئی سپورٹ ٹکٹ جمع نہیں کروایا گیا۔')}
            </div>
          ) : (
            tickets.map((tkt) => (
              <div
                key={tkt.id}
                className={`rounded-2xl border p-4 space-y-2 ${
                  isDark ? 'bg-[#121217] border-zinc-800 text-white' : 'bg-white border-[#E5DECD] text-[#0D0D10] shadow-xs'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-[#D4A017]">{tkt.id} · {tkt.category}</span>
                  <span className={`uppercase font-bold text-[10px] px-2 py-0.5 rounded-full ${
                    tkt.status === 'resolved'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                  }`}>
                    {tkt.status}
                  </span>
                </div>
                <p className="font-bold text-sm">{tkt.subject}</p>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tkt.message}</p>
                {tkt.admin_reply && (
                  <div
                    className={`p-3 rounded-xl border text-xs ${
                      isDark ? 'bg-[#181820] border-[#D4A017]/30 text-zinc-200' : 'bg-[#FAF7F0] border-[#E5DECD] text-zinc-800'
                    }`}
                  >
                    <strong className="text-[#D4A017]">{tr(lang, 'Admin Reply:', 'ایڈمن کا جواب:')}</strong> {tkt.admin_reply}
                  </div>
                )}
              </div>
            ))
          )}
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
  onChangeBellSound?: (sound: RideBellSoundId) => void;
  onChangeLang?: (l: Language) => void;
  onOpenNotifications?: () => void;
  onOpenRides?: () => void;
  onOpenRideHistory?: () => void;
  onBackToOverview?: () => void;
  onRefreshBookings?: () => Promise<void>;
  onOpenSupport?: (bookingId: string) => void;
  onUpdated: (u: User) => void;
  onLogout: () => void;
}> = ({
  user,
  bookings = [],
  lang = 'en',
  initialSection = 'overview',
  unreadNotifications = 0,
  bellSound,
  onChangeBellSound,
  onChangeLang,
  onOpenNotifications,
  onOpenRides,
  onOpenRideHistory,
  onBackToOverview,
  onRefreshBookings,
  onOpenSupport,
  onUpdated,
  onLogout,
}) => {
  const { isDark, themeMeta } = useTheme();
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const { submitAvailableRideRatingInFirestore } = useFirebase();
  const toast = useToast();
  const [profileScreen, setProfileScreen] = useState<'overview' | 'ride_history'>(initialSection);
  useEffect(() => {
    setProfileScreen(initialSection);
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

  if (profileScreen === 'ride_history') {
    return (
      <div className="space-y-4 max-w-2xl mx-auto pb-8">
        {/* Standardized Ride History Sub-Screen Header */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setProfileScreen('overview');
                onBackToOverview?.();
              }}
              aria-label={tr(lang, 'Back to Profile', 'پروفائل پر واپس')}
              className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                isDark
                  ? 'bg-[#121217] border-zinc-800 text-zinc-200 hover:border-[#D4A017]/50 hover:text-white'
                  : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50 shadow-2xs'
              }`}
            >
              <ArrowLeft className={`w-4 h-4 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
            <div className="min-w-0">
              <h2 className={`font-display text-xl sm:text-2xl font-bold tracking-tight truncate ${
                isDark ? 'text-zinc-100' : 'text-[#0D0D10]'
              }`}>
                {tr(lang, 'Ride History', 'سفر کی ہسٹری')}
              </h2>
              <p className={`text-xs truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {tr(lang, 'Completed rides & digital invoices', 'مکمل شدہ اسفار اور ڈیجیٹل انوائسز')}
              </p>
            </div>
          </div>

          {onRefreshBookings && (
            <button
              type="button"
              onClick={handleRefreshHistory}
              disabled={historyRefreshing}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 whitespace-nowrap ${
                isDark
                  ? 'bg-[#15151A] border border-zinc-800 text-zinc-300 hover:text-white hover:border-[#D4A017]/40'
                  : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 shadow-2xs'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D4A017] ${historyRefreshing ? 'animate-spin' : ''}`} />
              <span>{tr(lang, 'Refresh', 'ریفریش')}</span>
            </button>
          )}
        </div>

        {/* Clean Metrics Strip */}
        <div className="grid grid-cols-2 gap-3">
          <div className={`rounded-2xl border p-3.5 ${
            isDark ? 'bg-[#121217] border-[#2A261E]' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${
              isDark ? 'text-zinc-400' : 'text-zinc-500'
            }`}>
              {tr(lang, 'Completed Trips', 'مکمل شدہ اسفار')}
            </p>
            <p className={`font-display text-xl font-black tabular-nums mt-0.5 ${
              isDark ? 'text-[#E5B83B]' : 'text-[#0D0D10]'
            }`}>
              {completedHistory.length}
            </p>
          </div>
          <div className={`rounded-2xl border p-3.5 ${
            isDark ? 'bg-[#121217] border-[#2A261E]' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${
              isDark ? 'text-zinc-400' : 'text-zinc-500'
            }`}>
              {tr(lang, 'Total Fare Value', 'کل کرایہ')}
            </p>
            <p className={`font-display text-xl font-black tabular-nums mt-0.5 ${
              isDark ? 'text-white' : 'text-[#0D0D10]'
            }`}>
              Rs. {totalCompletedSpentPkr.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Standardized Completed Rides List */}
        {completedHistory.length === 0 ? (
          <div className={`rounded-2xl border p-8 sm:p-10 text-center space-y-3 ${
            isDark ? 'bg-[#121217] border-zinc-800/80 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-600 shadow-2xs'
          }`}>
            <div className="w-12 h-12 rounded-full bg-[#D4A017]/15 border border-[#D4A017]/30 flex items-center justify-center mx-auto">
              <History className="w-6 h-6 text-[#D4A017]" />
            </div>
            <div className="space-y-1">
              <p className={`text-sm font-bold ${isDark ? 'text-zinc-100' : 'text-[#0D0D10]'}`}>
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
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-bold transition-colors ${
                isDark
                  ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-[#D4A017]'
                  : 'border-zinc-200 bg-stone-50 text-zinc-800 hover:bg-stone-100'
              }`}
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              <span>{tr(lang, 'Back to Profile', 'پروفائل پر واپس')}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5">
            {completedHistory.map((b) => {
              const fareAmount = Number(b.agreed_fare_pkr || b.total_bill_pkr || b.proposed_fare_pkr || 0);
              const vehicleLabel = formatVehicleLabel(b.vehicle_category_name, lang);
              const tripDate = b.pickup_date || (b.created_at ? b.created_at.slice(0, 10) : '');
              const tripTime = b.pickup_time || '';

              return (
                <div
                  key={b.id}
                  className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-all ${
                    isDark
                      ? 'bg-[#121217] border-[#2A261E] hover:border-[#D4A017]/40 text-zinc-100 shadow-md'
                      : 'bg-white border-zinc-200 text-zinc-900 shadow-xs'
                  }`}
                >
                  {/* Top Row: Booking ID + Completed Badge */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-mono text-xs font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
                      }`}>
                        {b.id}
                      </span>
                      {(tripDate || tripTime) && (
                        <p className="text-[11px] font-mono text-zinc-500 tabular-nums truncate">
                          {tripDate}{tripDate && tripTime ? ' · ' : ''}{tripTime}
                        </p>
                      )}
                    </div>

                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase border shrink-0 ${
                      isDark
                        ? 'border-[#D4A017]/60 bg-[#D4A017]/10 text-[#F4C430]'
                        : 'border-amber-300 bg-amber-50 text-amber-800'
                    }`}>
                      {tr(lang, 'COMPLETED', 'مکمل')}
                    </span>
                  </div>

                  {/* Fare + Service Category Subtitle */}
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className={`font-display text-2xl font-black tracking-tight tabular-nums leading-none ${
                        isDark ? 'text-[#E5B83B]' : 'text-[#0D0D10]'
                      }`}>
                        Rs. {fareAmount.toLocaleString()}
                      </div>
                      <div className="text-[11px] font-semibold text-zinc-500 mt-1 tabular-nums">
                        {trPaymentStatus(lang, b.payment_status)} · {b.distance_km || '10'} {tr(lang, 'km', 'کلومیٹر')}
                      </div>
                    </div>

                    <div className="text-right flex items-center gap-1.5 flex-wrap justify-end">
                      <span className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                        isDark
                          ? 'bg-zinc-800/80 border-zinc-700/60 text-zinc-300'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                      }`}>
                        {b.booking_mode === 'go_now'
                          ? tr(lang, 'Instant Ride', 'فوری رائیڈ')
                          : trService(lang, b.service_type)}
                      </span>
                      {b.booking_mode === 'schedule' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[10px] whitespace-nowrap">
                          {tr(lang, 'Monthly Package', 'ماہانہ پیکیج')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Route Details: Standardized Pickup & Dropoff Container */}
                  <div className={`rounded-xl border p-3 space-y-2.5 ${
                    isDark ? 'bg-[#181820]/90 border-zinc-800/80 text-zinc-200' : 'bg-stone-50 border-stone-200 text-stone-800'
                  }`}>
                    <div className="flex items-start gap-2.5 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 mt-1 shrink-0 ring-2 ring-emerald-500/30" />
                      <div className="min-w-0">
                        <div className="font-bold leading-snug line-clamp-1">
                          {extractShortAreaName(b.pickup_address, tr(lang, 'Pickup', 'پِک اپ'), lang)}
                        </div>
                        {b.pickup_address && (
                          <div className="text-[11px] opacity-70 line-clamp-1">{b.pickup_address}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 mt-1 shrink-0 ring-2 ring-red-500/30" />
                      <div className="min-w-0">
                        <div className="font-bold leading-snug line-clamp-1">
                          {extractShortAreaName(b.dropoff_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang)}
                        </div>
                        {b.dropoff_address && (
                          <div className="text-[11px] opacity-70 line-clamp-1">{b.dropoff_address}</div>
                        )}
                      </div>
                    </div>
                    <div className={`pt-1.5 border-t flex items-center justify-between gap-2 text-[11px] ${
                      isDark ? 'border-zinc-700/30' : 'border-stone-200'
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
                        className="inline-flex items-center gap-1 font-bold text-emerald-500 hover:underline shrink-0"
                      >
                        <span>{tr(lang, 'Google Route', 'گوگل روٹ')}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Vehicle & Driver Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold ${isDark ? 'text-zinc-300' : 'text-[#0D0D10]'}`}>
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
                        <strong className={isDark ? 'text-zinc-200' : 'text-[#0D0D10]'}>{b.partner_name}</strong>
                      </span>
                    )}
                  </div>

                  {/* Consistent Action Bar */}
                  <div className={`pt-3 border-t space-y-2.5 ${
                    isDark ? 'border-zinc-800/80' : 'border-zinc-100'
                  }`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHistoryInvoiceBooking(b)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-[#0D0D10] text-xs font-extrabold shadow-xs hover:brightness-105 transition-all whitespace-nowrap"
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
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#E5B83B] text-black text-xs font-bold whitespace-nowrap"
                        >
                          <Star className="w-3.5 h-3.5 fill-black" />
                          <span>{tr(lang, 'Rate Trip', 'ریٹنگ دیں')}</span>
                        </button>
                      )}

                      {onOpenSupport && (
                        <button
                          type="button"
                          onClick={() => onOpenSupport(b.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                            isDark
                              ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-[#D4A017]/50'
                              : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <HelpCircle className="w-3.5 h-3.5 text-[#D4A017]" />
                          <span>{tr(lang, 'Support', 'سپورٹ')}</span>
                        </button>
                      )}

                      {b.my_rating && (
                        <span className="text-xs font-semibold text-amber-500 inline-flex items-center gap-1 ms-auto whitespace-nowrap">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span>{tr(lang, `Rated ${b.my_rating}/5`, `ریٹنگ ${b.my_rating}/5`)}</span>
                        </span>
                      )}
                    </div>

                    {historyRatingTarget === b.id && (
                      <div className={`p-3 rounded-xl border flex flex-wrap items-center gap-2.5 ${
                        isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                      }`}>
                        <select
                          value={historyStars}
                          onChange={(e) => setHistoryStars(Number(e.target.value))}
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
                          value={historyComment}
                          onChange={(e) => setHistoryComment(e.target.value)}
                          placeholder={tr(lang, 'Share trip feedback...', 'سفر کے بارے میں اپنی رائے لکھیں...')}
                          className={`flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border text-xs ${
                            isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-white border-zinc-200'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => submitHistoryRating(b.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#E5B83B] text-black text-xs font-bold whitespace-nowrap"
                        >
                          {tr(lang, 'Submit Rating', 'ریٹنگ جمع کریں')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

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

  return (
    <div className="space-y-6 max-w-lg mx-auto pb-24 md:pb-8">
      {/* Screen 4: Luxury Centered Profile Header */}
      <div className="text-center pt-2 space-y-3">
        {/* Double Gold-Ring Luxury Avatar */}
        <div className="relative mx-auto w-24 h-24 rounded-full p-1 border-2 border-[#D4A017] ring-4 ring-[#D4A017]/25 flex items-center justify-center bg-gradient-to-br from-zinc-900 to-black shadow-xl">
          <div className="w-full h-full rounded-full bg-[#16161D] flex items-center justify-center text-2xl font-serif font-black text-[#E5B83B]">
            PR
          </div>
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-display text-xl sm:text-2xl font-black tracking-tight">
            <span className={isDark ? 'text-white' : 'text-zinc-900'}>{fullName || 'PRO RIDER'}</span>
            <CheckCircle2 className="w-4 h-4 text-[#D4A017] fill-[#D4A017]/20" />
          </div>
          
          <div className="text-xs text-zinc-400 flex items-center justify-center gap-1.5 font-medium">
            <span className="capitalize">{tr(lang, 'Passenger', 'مسافر')}</span>
            <span>·</span>
            <span className="text-emerald-500 font-semibold">● {tr(lang, 'Verified', 'تصدیق شدہ')} · {city}</span>
          </div>

          <div className="text-xs text-zinc-500 font-mono">
            {email || 'proriderpk786@gmail.com'}
          </div>

          <div className="pt-1">
            <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono border ${
              isDark ? 'border-zinc-800 bg-zinc-900/60 text-zinc-300' : 'border-zinc-200 bg-zinc-100 text-zinc-800'
            }`}>
              <span>{phoneInput || '0312 5007782'}</span>
              <span className="text-emerald-500 font-sans font-bold text-[10px]">● {tr(lang, 'Verified', 'تصدیق شدہ')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Screen 4 & 5: Grouped Sections */}
      <div className="space-y-4">
        {/* Section 1: Account */}
        <div className="space-y-1.5">
          <h3 className={`text-[11px] font-bold uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Account', 'اکاؤنٹ')}
          </h3>
          <div className={`rounded-2xl border divide-y overflow-hidden ${
            isDark ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60' : 'bg-white border-zinc-200 divide-zinc-100 shadow-2xs'
          }`}>
            {/* Edit Profile */}
            <button
              type="button"
              onClick={() => setActiveModal('edit_profile')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <UserIcon className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Personal Info / Edit Profile', 'ذاتی معلومات / پروفائل')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Saved Places */}
            <button
              type="button"
              onClick={() => setActiveModal('saved_places')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Saved Places (Home & Work)', 'محفوظ مقامات (گھر اور دفتر)')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Language */}
            <button
              type="button"
              onClick={() => {
                if (onChangeLang) {
                  const nextLang = lang === 'ur' ? 'en' : 'ur';
                  onChangeLang(nextLang);
                  toast.info(nextLang === 'ur' ? 'زبان اردو کر دی گئی۔' : 'Language switched to English.');
                }
              }}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Globe className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Language', 'زبان')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-[#D4A017]">
                  {lang === 'ur' ? 'اردو • English' : 'English (EN) · اردو'}
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              </div>
            </button>

            {/* Themes & Appearance */}
            <button
              type="button"
              onClick={() => setThemeModalOpen(true)}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                {isDark ? <Moon className="w-4 h-4 text-[#D4A017]" /> : <Sun className="w-4 h-4 text-[#D4A017]" />}
                <span className="text-xs font-semibold">{tr(lang, 'Themes & Appearance', 'تھیم اور انداز')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="w-3 h-3 rounded-full border border-zinc-400/60 shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${themeMeta.bgHex} 0%, ${themeMeta.accentHex} 100%)`,
                  }}
                />
                <span className="text-[11px] font-semibold text-[#D4A017] truncate max-w-[130px]">
                  {lang === 'ur' ? themeMeta.nameUr : themeMeta.nameEn}
                </span>
                <ChevronRight className={`w-4 h-4 text-zinc-500 ${lang === 'ur' ? 'rotate-180' : ''}`} />
              </div>
            </button>

            {/* Change Password */}
            <button
              type="button"
              onClick={() => setActiveModal('password')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Lock className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Change Password', 'پاس ورڈ تبدیل کریں')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>
          </div>
        </div>

        {/* Section 2: Payments & Services */}
        <div className="space-y-1.5">
          <h3 className={`text-[11px] font-bold uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Payments & Services', 'ادائیگیاں اور سروسز')}
          </h3>
          <div className={`rounded-2xl border divide-y overflow-hidden ${
            isDark ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60' : 'bg-white border-zinc-200 divide-zinc-100 shadow-2xs'
          }`}>
            {/* Payment Methods */}
            <button
              type="button"
              onClick={() => setActiveModal('payment_methods')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <CreditCard className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Payment Methods', 'طریقہ ہائے ادائیگی')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-400">Cards, JazzCash, EasyPaisa</span>
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              </div>
            </button>

            {/* Promo Codes */}
            <button
              type="button"
              onClick={() => setActiveModal('promo')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Sparkles className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Promo Codes & Vouchers', 'پرومو کوڈز اور رعایت')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#D4A017]/15 text-[#E5B83B] font-bold">
                  PRORIDER10
                </span>
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              </div>
            </button>

            {/* Ride History (Standardized Completed Trips Screen inside Profile) */}
            <button
              type="button"
              onClick={() => setProfileScreen('ride_history')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <History className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Ride History', 'سفر کی ہسٹری')}</span>
              </div>
              <div className="flex items-center gap-2">
                {completedHistory.length > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-[#D4A017]/15 text-[#D4A017] font-mono text-[10px] font-bold">
                    {completedHistory.length} {tr(lang, 'Completed', 'مکمل')}
                  </span>
                ) : (
                  <span className="text-[11px] text-zinc-400">{tr(lang, 'Completed Trips', 'مکمل اسفار')}</span>
                )}
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              </div>
            </button>
          </div>
        </div>

        {/* Section 3: Support & Safety */}
        <div className="space-y-1.5">
          <h3 className={`text-[11px] font-bold uppercase tracking-wider px-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {tr(lang, 'Support & Safety', 'سپورٹ اور حفاظت')}
          </h3>
          <div className={`rounded-2xl border divide-y overflow-hidden ${
            isDark ? 'bg-[#121217] border-zinc-800/80 divide-zinc-800/60' : 'bg-white border-zinc-200 divide-zinc-100 shadow-2xs'
          }`}>
            {/* Notifications & Tone */}
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                  isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Bell className="w-4 h-4 text-[#D4A017]" />
                  <span className="text-xs font-semibold">{tr(lang, 'Notifications & Bell Tone', 'نوٹیفکیشنز اور بیل ٹون')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {unreadNotifications > 0 && (
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-red-600 text-white">
                      {unreadNotifications}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-zinc-500" />
                </div>
              </button>
            )}

            {/* Emergency Contact & Safety Center */}
            <button
              type="button"
              onClick={() => setActiveModal('safety')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-4 h-4 text-red-400" />
                <span className="text-xs font-semibold">{tr(lang, 'Emergency Contact & Safety Center', 'ایمرجنسی رابطہ اور سیفٹی سینٹر')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* App Permissions */}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-prorider-permissions'))}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-semibold">{tr(lang, 'App Permissions (GPS, Mic, Bell)', 'ایپ پرمیشنز')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Help & FAQs */}
            <button
              type="button"
              onClick={() => setActiveModal('faq')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <HelpCircle className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Privacy Policy */}
            <button
              type="button"
              onClick={() => setActiveModal('privacy')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Lock className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Privacy Policy', 'پرائیویسی پالیسی')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Terms */}
            <button
              type="button"
              onClick={() => setActiveModal('terms')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <FileText className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'Terms of Service', 'سروس کی شرائط')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* About Us */}
            <button
              type="button"
              onClick={() => setActiveModal('about')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Info className="w-4 h-4 text-[#D4A017]" />
                <span className="text-xs font-semibold">{tr(lang, 'About Us', 'ہمارے بارے میں')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Rate App */}
            <button
              type="button"
              onClick={() => setActiveModal('rate')}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-zinc-800/50 text-zinc-200' : 'hover:bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <Star className="w-4 h-4 text-[#D4A017] fill-[#D4A017]/30" />
                <span className="text-xs font-semibold">{tr(lang, 'Rate App', 'ایپ کو ریٹ کریں')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>

            {/* Request Account Deletion (Play Store Compliance) */}
            <button
              type="button"
              onClick={() => {
                window.history.pushState({}, '', '/delete-account');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className={`w-full p-3.5 flex items-center justify-between text-start transition-colors ${
                isDark ? 'hover:bg-red-950/30 text-red-400' : 'hover:bg-red-50 text-red-600'
              }`}
            >
              <div className="flex items-center gap-3">
                <Trash2 className="w-4 h-4 text-red-500" />
                <span className="text-xs font-semibold">{tr(lang, 'Request Account Deletion', 'اکاؤنٹ حذف کرنے کی درخواست')}</span>
              </div>
              <ChevronRight className="w-4 h-4 text-red-400" />
            </button>
          </div>
        </div>

        {/* Bottom Prominent Sign Out Button */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full py-3.5 rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400 font-bold hover:bg-red-500/20 text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
        >
          <LogOut className="w-4 h-4" />
          <span>{tr(lang, 'Log Out of Passenger Account', 'اکاؤنٹ سے لاگ آؤٹ کریں')}</span>
        </button>
      </div>

      <ThemePickerModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} lang={lang} />

      {/* Edit Profile Modal */}
      <AnimatePresence>
        {activeModal === 'edit_profile' && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 80 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 80 }}
              className={`w-full max-w-lg rounded-t-3xl sm:rounded-3xl border p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Edit Personal Information', 'ذاتی معلومات درست کریں')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={saveProfile} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'Full Name', 'پورا نام')}
                  </label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'Mobile Number', 'موبائل نمبر')}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="03XX-XXXXXXX"
                      className={`flex-1 px-3 py-2 rounded-xl border font-mono text-sm ${
                        isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                      }`}
                    />
                    <span className="text-[11px] font-bold px-2 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      {user.phone_verified ? 'Verified' : 'Active'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'WhatsApp', 'واٹس ایپ')}
                  </label>
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className={`w-full px-3 py-2 rounded-xl border font-mono text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'Email', 'ای میل')}
                  </label>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 mb-1">
                    {tr(lang, 'Primary City', 'بنیادی شہر')}
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl border text-sm ${
                      isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                    }`}
                  >
                    <option value="Islamabad">Islamabad</option>
                    <option value="Rawalpindi">Rawalpindi</option>
                    <option value="Lahore">Lahore</option>
                    <option value="Karachi">Karachi</option>
                  </select>
                </div>

                <div className="space-y-2 pt-1 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={notifyPush}
                      onChange={(e) => setNotifyPush(e.target.checked)}
                      className="accent-[#D4A017]"
                    />
                    <span>{tr(lang, 'Push Notifications & Offers', 'پش نوٹیفکیشنز اور آفرز')}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={notifySms}
                      onChange={(e) => setNotifySms(e.target.checked)}
                      className="accent-[#D4A017]"
                    />
                    <span>{tr(lang, 'SMS / WhatsApp Reminders', 'ایس ایم ایس / واٹس ایپ یاد دہانیاں')}</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-xs shadow-md"
                >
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Manage Password', 'پاس ورڈ تبدیل کریں')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={changePassword} className="space-y-3">
                <input
                  type="password"
                  required
                  placeholder={tr(lang, 'Current Password', 'موجودہ پاس ورڈ')}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                  }`}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder={tr(lang, 'New Password (min 6 chars)', 'نیا پاس ورڈ')}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                    isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-zinc-300'
                  }`}
                />
                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-[#E5B83B] text-black font-extrabold text-xs shadow-md"
                >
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Saved Places', 'محفوظ جگہیں')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                  isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}>
                  <div className="w-10 h-10 rounded-xl bg-[#D4A017]/15 flex items-center justify-center text-[#D4A017]">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">{tr(lang, 'Home', 'گھر')}</div>
                    <div className="text-[11px] text-zinc-400">G-11/3, Islamabad</div>
                  </div>
                </div>

                <div className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                  isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}>
                  <div className="w-10 h-10 rounded-xl bg-blue-500/15 flex items-center justify-center text-blue-400">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold">{tr(lang, 'Work', 'دفتر')}</div>
                    <div className="text-[11px] text-zinc-400">Blue Area, Islamabad</div>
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Payment Methods', 'طریقہ ہائے ادائیگی')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                  isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-xs">
                      JC
                    </div>
                    <div>
                      <div className="text-xs font-bold">JazzCash Mobile Account</div>
                      <div className="text-[11px] font-mono text-zinc-400">0312-5007782</div>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-400 px-2 py-0.5 rounded-full bg-emerald-500/10">Active</span>
                </div>

                <div className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                  isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                }`}>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs">
                      EP
                    </div>
                    <div>
                      <div className="text-xs font-bold">EasyPaisa Wallet</div>
                      <div className="text-[11px] font-mono text-zinc-400">0312-5007782</div>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-400 px-2 py-0.5 rounded-full bg-emerald-500/10">Active</span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Safety & SOS Modal */}
      <AnimatePresence>
        {activeModal === 'safety' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                <h3 className="font-display font-bold text-base flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-amber-500" />
                  {tr(lang, 'Safety Center & SOS', 'سیفٹی سینٹر')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs leading-relaxed text-zinc-300">
                <p>
                  {tr(
                    lang,
                    'All PRO RIDER trips are tracked via live GPS. You can share real-time trip links with your family directly from the My Rides screen.',
                    'تمام رائیڈز لائیو جی پی ایس سے مانیٹر ہوتی ہیں۔ آپ مائی رائیڈز اسکرین سے کسی بھی وقت لائیو لنک شیئر کر سکتے ہیں۔'
                  )}
                </p>

                <div className="p-3 rounded-2xl border border-red-500/30 bg-red-500/10 space-y-2">
                  <div className="font-bold text-red-400">
                    {tr(lang, 'Emergency SOS Hotline', 'ایمرجنسی ایس او ایس')}
                  </div>
                  <p className="text-[11px] text-zinc-300">
                    Pakistan Police Rescue: <strong>15</strong> · Rescue Emergency: <strong>1122</strong>
                  </p>
                </div>

                <div className="pt-2 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={requestDeletion}
                    className="text-xs font-semibold text-red-400 hover:underline inline-flex items-center gap-1.5"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {tr(lang, 'Request Account Deletion', 'اکاؤنٹ حذف کرنے کی درخواست دیں')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Promo Codes Modal */}
      <AnimatePresence>
        {activeModal === 'promo' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-700/40">
                <h3 className="font-display font-bold text-base flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#D4A017]" />
                  {tr(lang, 'Promo Codes & Vouchers', 'پرومو کوڈز اور رعایت')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className={`p-4 rounded-2xl border border-dashed border-[#D4A017] ${isDark ? 'bg-[#1A1812]' : 'bg-[#FFFDF5]'}`}>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-black text-[#D4A017]">PRORIDER10</span>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
                    {tr(lang, 'Active', 'فعال')}
                  </span>
                </div>
                <p className={`text-xs mt-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                  {tr(lang, 'Get 10% loyalty discount on monthly Pick & Drop packages.', 'ماہانہ پک اینڈ ڈراپ پیکیجز پر 10 فیصد رعایت حاصل کریں۔')}
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Help & FAQs / Privacy / Terms / About Modals */}
      <AnimatePresence>
        {(activeModal === 'faq' || activeModal === 'privacy' || activeModal === 'terms' || activeModal === 'about') && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-md rounded-3xl border p-6 space-y-4 max-h-[85vh] overflow-y-auto ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-700/40">
                <h3 className="font-display font-bold text-base text-[#D4A017]">
                  {activeModal === 'faq' && tr(lang, 'Help & FAQs', 'مدد اور عام سوالات')}
                  {activeModal === 'privacy' && tr(lang, 'Privacy & Care', 'پرائیویسی اور صارفین کی دیکھ بھال')}
                  {activeModal === 'terms' && tr(lang, 'Terms of Service', 'سروس کی شرائط')}
                  {activeModal === 'about' && tr(lang, 'About Us · PRO RIDER AI', 'ہمارے بارے میں · PRO RIDER AI')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className={`space-y-3 text-xs leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {activeModal === 'faq' && (
                  <>
                    <div className={`p-3 rounded-2xl border ${isDark ? 'bg-[#181820] border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                      <p className={`font-bold mb-1 ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                        {tr(lang, 'How does Instant Booking work?', 'انسٹنٹ بُکنگ کیسے کام کرتی ہے؟')}
                      </p>
                      <p>{tr(lang, 'Select Pickup & Drop-off on the map, choose your vehicle, and nearby verified Pro Partners receive your live request immediately.', 'نقشے پر پِک اپ اور ڈراپ آف منتخب کریں، گاڑی چنیں اور قریبی تصدیق شدہ پرو پارٹنرز کو فوری درخواست موصول ہو گی۔')}</p>
                    </div>
                    <div className={`p-3 rounded-2xl border ${isDark ? 'bg-[#181820] border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
                      <p className={`font-bold mb-1 ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                        {tr(lang, 'How do I top up my wallet?', 'والیٹ میں رقم کیسے شامل کروں؟')}
                      </p>
                      <p>{tr(lang, 'Transfer via JazzCash or EasyPaisa (0312-5007782) and submit the Transaction ID (TID) in the Wallet tab for quick admin approval.', 'جاز کیش یا ایزی پیسہ (0312-5007782) پر رقم بھیج کر والٹ ٹیب میں TID جمع کریں۔')}</p>
                    </div>
                  </>
                )}
                {activeModal === 'privacy' && (
                  <div className="space-y-2.5">
                    <p>{tr(lang, 'At PRO RIDER AI, your personal information and privacy matter.', 'PRO RIDER AI میں آپ کی معلومات اور پرائیویسی کو اہمیت دی جاتی ہے۔')}</p>
                    <p>{tr(lang, 'The basic information, account, booking, and essential location details you provide are used solely to deliver platform services in an organized manner.', 'آپ کی فراہم کردہ بنیادی معلومات، اکاؤنٹ، بکنگ اور ضروری لوکیشن کی تفصیلات پلیٹ فارم کی خدمات کو منظم انداز میں فراہم کرنے کے لیے استعمال ہوتی ہیں۔')}</p>
                    <p>{tr(lang, 'We strive to connect you with verified Pro Partners and provide an easy, structured, and better travel experience from booking to journey.', 'ہماری کوشش ہے کہ آپ کو تصدیق شدہ Pro Partners کے ساتھ منسلک کیا جائے اور بکنگ سے سفر تک ایک آسان، منظم اور بہتر سفری تجربہ فراہم کیا جائے۔')}</p>
                    <p>{tr(lang, 'We consider the confidentiality and care of user information an essential part of our service.', 'ہم صارفین کی معلومات کی رازداری اور دیکھ بھال کو اپنی سروس کا اہم حصہ سمجھتے ہیں۔')}</p>
                    <p className="pt-1 font-bold text-[#D4A017]">PRO RIDER AI — Smart Travel, Shared Journey.</p>
                  </div>
                )}
                {activeModal === 'terms' && (
                  <p>{tr(lang, 'Passengers and Pro Partners agree to respectful conduct, transparent fare settlement, and timely arrival during scheduled Pick & Drop and Instant rides.', 'مسافر اور پرو پارٹنر باعزت رویے، شفاف کرایہ اور بروقت آمد و رفت کے پابند ہیں۔')}</p>
                )}
                {activeModal === 'about' && (
                  <div className="space-y-2.5">
                    <p className={`font-bold ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                      {tr(lang, 'One route, shared journey, lower costs.', 'ایک راستہ، مشترکہ سفر، کم اخراجات۔')}
                    </p>
                    <p>{tr(lang, 'PRO RIDER AI is a smart mobility platform connecting people travelling on the same route.', 'PRO RIDER AI ایک اسمارٹ موبلٹی پلیٹ فارم ہے جو ایک ہی راستے پر سفر کرنے والے لوگوں کو آپس میں جوڑتا ہے۔')}</p>
                    <p>{tr(lang, 'Our goal is to enable multiple passengers to travel in a single vehicle—reducing individual travel expenses, saving fuel, and helping reduce traffic congestion on the roads.', 'ہمارا مقصد ایک ہی گاڑی میں متعدد مسافروں کو سفر کی سہولت فراہم کرنا ہے تاکہ انفرادی سفری اخراجات کم ہوں، ایندھن کی بچت ہو اور سڑکوں پر گاڑیوں کا رش کم کرنے میں مدد ملے۔')}</p>
                    <p>{tr(lang, 'We connect passengers with verified Pro Partners operating under agreement and provide an organized system for booking, communication, and shared travel through modern technology.', 'ہم مسافروں کو معاہدے کے تحت کام کرنے والے تصدیق شدہ Pro Partners کے ساتھ منسلک کرتے ہیں اور جدید ٹیکنالوجی کے ذریعے بکنگ، رابطے اور مشترکہ سفر کا ایک منظم نظام فراہم کرتے ہیں۔')}</p>
                    <p className="font-semibold text-[#D4A017]">
                      {tr(lang, 'Our Vision: Better travel, lower costs, and a connected commuting community.', 'ہمارا وژن: بہتر سفر، کم اخراجات اور ایک مربوط سفری کمیونٹی۔')}
                    </p>
                    <p className="pt-1 font-bold text-[#D4A017]">PRO RIDER AI — Smart Travel, Shared Journey.</p>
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`w-full max-w-sm rounded-3xl border p-6 space-y-4 text-center ${
                isDark ? 'bg-[#121217] border-[#D4A017]/40 text-white' : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-700/40">
                <h3 className="font-display font-bold text-base">
                  {tr(lang, 'Rate PRO RIDER AI', 'پرو رائیڈر اے آئی کو ریٹ کریں')}
                </h3>
                <button type="button" onClick={() => setActiveModal('none')} className="p-1 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex justify-center gap-2 py-2">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button key={s} type="button" onClick={() => setAppRating(s)} className="p-1">
                    <Star className={`w-8 h-8 ${s <= appRating ? 'fill-[#D4A017] text-[#D4A017]' : 'text-zinc-500'}`} />
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={appReviewText}
                onChange={(e) => setAppReviewText(e.target.value)}
                placeholder={tr(lang, 'Share your feedback (optional)...', 'اپنی رائے لکھیں (اختیاری)...')}
                className={`w-full px-3 py-2 rounded-xl border text-xs ${
                  isDark ? 'bg-[#181820] border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  toast.success(tr(lang, `Thank you for rating ${appRating}/5 stars!`, `${appRating} اسٹار ریٹنگ دینے کا شکریہ!`));
                  setAppReviewText('');
                  setActiveModal('none');
                }}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#D4A017] via-[#F4C430] to-[#C9961A] text-black font-extrabold text-xs shadow-md"
              >
                {tr(lang, 'Submit Rating', 'ریٹنگ جمع کریں')}
              </button>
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
