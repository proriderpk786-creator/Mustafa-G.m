import React, { useState } from 'react';
import {
  Award,
  Car,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Mail,
  MapPin,
  Phone,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  UserCog,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { MonthlyAttendanceCalendar } from '../../components/MonthlyAttendanceCalendar';
import { MonthlyAutoMatchHub } from '../../components/MonthlyAutoMatchHub';
import { TableWindowRows, VirtualWindowList } from '../../components/VirtualList';
import { useFirebase } from '../../contexts/FirebaseContext';
import type { ToastType } from '../../contexts/ToastContext';
import { tr, trBookingStatus, trPaymentStatus, trService } from '../../i18n/translations';
import { apiRequest, isNotFoundOrOfflineError } from '../../utils/api';
import {
  getInstantWindowInfo,
  getScheduledWindowInfo,
  isRidePurged,
  isScheduledPendingExpired,
  purgeAllLocalRidesCache,
} from '../../utils/bookingExpiry';
import { downloadBookingPdf } from '../../utils/pdfGenerator';
import {
  computeGlobalMonthlyAutoMatches,
  type MonthlyAutoMatchPair,
  type MonthlyRouteMatch,
} from '../../utils/monthlyAutoMatcher';
import type { Booking, BookingApplication, Language } from '../../types';

interface BookingsManagementTabProps {
  bookings: Booking[];
  partners?: any[];
  initialSelectedBookingId?: string | null;
  onClearInitialSelected?: () => void;
  settings?: Record<string, string>;
  lang?: Language;
  onReload: () => Promise<void>;
  onUpdatePolicySettings?: (patch: Record<string, string>) => Promise<void>;
  onClearAllRides?: () => Promise<void>;
  onShowToast: (msg: string, type?: ToastType) => void;
}

type CategoryFilter =
  | 'all'
  | 'go_now'
  | 'pick_and_drop'
  | 'ride_sharing'
  | 'fuel_sharing'
  | 'monthly_applicants'
  | 'auto_match';

export const BookingsManagementTab: React.FC<BookingsManagementTabProps> = ({
  bookings,
  partners = [],
  initialSelectedBookingId = null,
  onClearInitialSelected,
  settings = {},
  lang = 'en',
  onReload,
  onUpdatePolicySettings,
  onClearAllRides,
  onShowToast,
}) => {
  const {
    driverRoutes,
    adminUpdateRideInFirestore,
    adminApproveMonthlyPartnerInFirestore,
    adminRejectMonthlyApplicationInFirestore,
    adminClearAllRidesInFirestore,
    deleteAvailableRideInFirestore,
  } = useFirebase();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [viewMode, setViewMode] = useState<'boxes' | 'table'>('boxes');
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [purgingExpired, setPurgingExpired] = useState(false);
  const [escrowAmountInput, setEscrowAmountInput] = useState<string>('');
  const [escrowMethod, setEscrowMethod] = useState<string>('jazzcash');
  const [escrowBusy, setEscrowBusy] = useState(false);
  const [savingPolicyKey, setSavingPolicyKey] = useState<string | null>(null);
  const [reassignPartnerId, setReassignPartnerId] = useState<string>('');
  const [reassignSearch, setReassignSearch] = useState<string>('');
  const [reassignBusy, setReassignBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [inspectDriver, setInspectDriver] = useState<{
    id?: string;
    name: string;
    phone: string;
    whatsapp?: string;
    referencePhone?: string;
    email?: string;
    city?: string;
    vehicleName?: string;
    vehicleNumber?: string;
    seatingCapacity?: number;
    fuelType?: string;
    cnicNumber?: string;
    cnicExpiry?: string;
    licenceNumber?: string;
    licenceExpiry?: string;
    verificationStatus?: string;
    walletBalancePkr?: number;
    completedTrips?: number;
    avgRating?: number;
    distanceKm?: number | null;
    proposedFarePkr?: number;
    adminNotes?: string;
    documents?: Array<{
      id?: string;
      doc_type?: string;
      file_name?: string;
      file_data_url?: string;
      status?: string;
      expiry_date?: string;
    }>;
  } | null>(null);

  // Extract a truly dialable phone number (skips Google UID fallbacks like "G-qwUD5TY5qkQLDo")
  const extractDialablePhone = (...candidates: Array<string | null | undefined>): string => {
    for (const raw of candidates) {
      const s = String(raw || '').trim();
      if (!s || /^G-/i.test(s)) continue;
      const digits = s.replace(/\D/g, '');
      if (digits.length >= 7 && digits.length <= 16) {
        return s.startsWith('+') ? `+${digits}` : digits;
      }
    }
    return '';
  };

  // Match partner record from loaded Admin partners array by ID, phone, or full name
  const findPartnerRecord = (
    partnerId?: string | null,
    partnerName?: string | null,
    partnerPhone?: string | null
  ): any | null => {
    const pid = String(partnerId || '').trim();
    const pname = String(partnerName || '').trim().toLowerCase();
    const pphone = String(partnerPhone || '').replace(/\D/g, '');

    if (pid) {
      const byId = partners.find(
        (p) =>
          String(p.user_id || '').trim() === pid ||
          String(p.cloud_uid || '').trim() === pid ||
          String(p.id || '').trim() === pid
      );
      if (byId) return byId;
    }
    if (pphone.length >= 7) {
      const byPhone = partners.find((p) => {
        const d = String(p.phone || '').replace(/\D/g, '');
        return d.length >= 7 && (d === pphone || d.endsWith(pphone.slice(-10)));
      });
      if (byPhone) return byPhone;
    }
    if (pname) {
      const byName = partners.find(
        (p) => String(p.full_name || '').trim().toLowerCase() === pname
      );
      if (byName) return byName;
    }
    return null;
  };

  const openDriverInspectorFromBooking = (b: Booking) => {
    const rec = findPartnerRecord(b.partner_id, b.partner_name, b.partner_phone);
    const phone = extractDialablePhone(
      rec?.phone,
      b.partner_phone,
      rec?.whatsapp,
      b.partner_whatsapp,
      rec?.reference_phone
    );
    setInspectDriver({
      id: b.partner_id || rec?.user_id || rec?.cloud_uid || undefined,
      name: rec?.full_name || b.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ ڈرائیور'),
      phone,
      whatsapp: extractDialablePhone(rec?.whatsapp, b.partner_whatsapp) || undefined,
      referencePhone: extractDialablePhone(rec?.reference_phone) || undefined,
      email: rec?.email || b.partner_email || undefined,
      city: rec?.operating_city || b.partner_operating_city || undefined,
      vehicleName: rec?.vehicle_name || b.partner_vehicle_name || b.vehicle_category_name || undefined,
      vehicleNumber: rec?.vehicle_number || b.partner_vehicle_number || undefined,
      seatingCapacity: rec?.seating_capacity || undefined,
      fuelType: rec?.fuel_type || undefined,
      cnicNumber: rec?.cnic_number || b.partner_cnic || undefined,
      cnicExpiry: rec?.cnic_expiry || undefined,
      licenceNumber: rec?.licence_number || b.partner_licence || undefined,
      licenceExpiry: rec?.licence_expiry || undefined,
      verificationStatus: rec?.verification_status || undefined,
      walletBalancePkr: typeof rec?.wallet_balance_pkr === 'number' ? rec.wallet_balance_pkr : undefined,
      completedTrips: b.partner_completed_trips ?? rec?.completed_trips ?? undefined,
      avgRating: b.partner_avg_rating ?? rec?.avg_rating ?? undefined,
      adminNotes: rec?.admin_notes || undefined,
      documents: Array.isArray(rec?.documents) ? rec.documents : [],
    });
  };

  const openDriverInspectorFromApplication = (app: BookingApplication, b: Booking) => {
    const rec = findPartnerRecord(app.partner_id, app.partner_name, app.partner_phone);
    const phone = extractDialablePhone(
      rec?.phone,
      app.partner_phone,
      rec?.whatsapp,
      app.partner_whatsapp,
      rec?.reference_phone
    );
    setInspectDriver({
      id: app.partner_id || rec?.user_id || rec?.cloud_uid || undefined,
      name: rec?.full_name || app.partner_name || app.partner_id || tr(lang, 'Pro Partner', 'پرو پارٹنر'),
      phone,
      whatsapp: extractDialablePhone(rec?.whatsapp, app.partner_whatsapp) || undefined,
      referencePhone: extractDialablePhone(rec?.reference_phone) || undefined,
      email: rec?.email || undefined,
      city: rec?.operating_city || app.partner_operating_city || undefined,
      vehicleName: rec?.vehicle_name || app.partner_vehicle_name || b.vehicle_category_name || undefined,
      vehicleNumber: rec?.vehicle_number || app.partner_vehicle_number || undefined,
      seatingCapacity: rec?.seating_capacity || undefined,
      fuelType: rec?.fuel_type || undefined,
      cnicNumber: rec?.cnic_number || undefined,
      cnicExpiry: rec?.cnic_expiry || undefined,
      licenceNumber: rec?.licence_number || undefined,
      licenceExpiry: rec?.licence_expiry || undefined,
      verificationStatus: rec?.verification_status || undefined,
      walletBalancePkr:
        typeof rec?.wallet_balance_pkr === 'number'
          ? rec.wallet_balance_pkr
          : Number(app.wallet_balance_pkr ?? app.wallet_balance_snapshot_pkr ?? 0),
      completedTrips: app.completed_trips ?? rec?.completed_trips ?? 0,
      avgRating: app.avg_rating ?? rec?.avg_rating ?? undefined,
      distanceKm: app.distance_to_pickup_km ?? null,
      proposedFarePkr: Number(app.proposed_fare_pkr || b.total_bill_pkr || 0),
      adminNotes: rec?.admin_notes || undefined,
      documents: Array.isArray(rec?.documents) ? rec.documents : [],
    });
  };

  const driverCancelEnabled = String(settings.driver_cancel_enabled || '0') === '1';
  const penaltyEnabled = String(settings.cancellation_penalty_enabled ?? '1') !== '0';
  const graceSec = Number(settings.cancellation_grace_sec || 10) || 10;
  const penaltyPkr = Number(settings.min_cancellation_fee_pkr || 100) || 100;
  const monthlyExpiryHours = (() => {
    const raw = Number(settings.monthly_request_expiry_hours || 24);
    if (!Number.isFinite(raw) || raw < 1) return 24;
    return Math.min(168, Math.max(1, Math.round(raw)));
  })();
  const [expiryHoursInput, setExpiryHoursInput] = useState<string>(String(monthlyExpiryHours));
  React.useEffect(() => {
    setExpiryHoursInput(String(monthlyExpiryHours));
  }, [monthlyExpiryHours]);

  const handleSaveMonthlyExpiry = async (nextHoursInput: number | string) => {
    const parsed = Math.min(168, Math.max(1, Math.round(Number(nextHoursInput) || 24)));
    setExpiryHoursInput(String(parsed));
    setSavingPolicyKey('monthly_request_expiry_hours');
    try {
      if (onUpdatePolicySettings) {
        await onUpdatePolicySettings({ monthly_request_expiry_hours: String(parsed) });
      } else {
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          role: 'admin',
          body: { monthly_request_expiry_hours: String(parsed) },
        });
        await onReload();
      }
      onShowToast(
        tr(
          lang,
          `Monthly ride auto-expiry updated to ${parsed} hours. Live countdowns synced across Driver & Passenger apps.`,
          `ماہانہ رائیڈ ختم ہونے کی مدت ${parsed} گھنٹے مقرر کر دی گئی ہے۔ ڈرائیور اور پیسنجر ایپس میں ٹائم اپ ڈیٹ ہو گیا۔`
        ),
        'success'
      );
    } catch (err: any) {
      onShowToast(err?.message || tr(lang, 'Could not update expiry hours.', 'مدت محفوظ نہیں ہو سکی۔'), 'error');
    } finally {
      setSavingPolicyKey(null);
    }
  };

  const handleTogglePolicy = async (key: 'driver_cancel_enabled' | 'cancellation_penalty_enabled', nextVal: '0' | '1') => {
    setSavingPolicyKey(key);
    try {
      if (onUpdatePolicySettings) {
        await onUpdatePolicySettings({ [key]: nextVal });
      } else {
        await apiRequest('/api/admin/settings', {
          method: 'PUT',
          role: 'admin',
          body: { [key]: nextVal },
        });
        await onReload();
      }
      if (key === 'driver_cancel_enabled') {
        onShowToast(
          nextVal === '1'
            ? tr(lang, 'Driver Self-Cancel button ENABLED with reason & Rs. 100 penalty.', 'ڈرائیور کینسل بٹن فعال کر دیا گیا (وجہ اور 100 روپے پینلٹی کے ساتھ)۔')
            : tr(lang, 'Driver Self-Cancel button DISABLED (Admin Panel control only).', 'ڈرائیور کینسل بٹن غیر فعال کر دیا گیا (کنٹرول صرف ایڈمن پینل میں)۔'),
          'success'
        );
      } else {
        onShowToast(
          nextVal === '1'
            ? tr(lang, `Cancellation penalty ENABLED (${graceSec}s grace / Rs. ${penaltyPkr}).`, `کینسلیشن پینلٹی فعال کر دی گئی (${graceSec} سیکنڈ / ${penaltyPkr} روپے)۔`)
            : tr(lang, 'Cancellation penalty DISABLED.', 'کینسلیشن پینلٹی غیر فعال کر دی گئی۔'),
          'success'
        );
      }
    } catch (err: any) {
      onShowToast(err?.message || tr(lang, 'Could not update policy setting.', 'پالیسی سیٹنگ محفوظ نہیں ہو سکی۔'), 'error');
    } finally {
      setSavingPolicyKey(null);
    }
  };

  React.useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const visibleBookings = bookings.filter((b) => b?.id && !isRidePurged(b, nowMs));

  React.useEffect(() => {
    if (!initialSelectedBookingId) return;
    const match = bookings.find((b) => b.id === initialSelectedBookingId);
    if (match) {
      setSelectedBooking(match);
      setReassignPartnerId(match.partner_id || '');
      onClearInitialSelected?.();
    }
  }, [initialSelectedBookingId, bookings, onClearInitialSelected]);

  const activeSelectedBooking = selectedBooking
    ? visibleBookings.find((b) => b.id === selectedBooking.id) || selectedBooking
    : null;

  const autoMatchSummary = React.useMemo(
    () => computeGlobalMonthlyAutoMatches(visibleBookings, driverRoutes || [], partners || []),
    [visibleBookings, driverRoutes, partners]
  );

  const categoryCounts = {
    all: visibleBookings.length,
    go_now: visibleBookings.filter((b) => b.booking_mode === 'go_now').length,
    pick_and_drop: visibleBookings.filter((b) => b.booking_mode === 'schedule' && b.service_type === 'pick_and_drop').length,
    ride_sharing: visibleBookings.filter((b) => b.booking_mode === 'schedule' && b.service_type === 'ride_sharing').length,
    fuel_sharing: visibleBookings.filter((b) => b.booking_mode === 'schedule' && b.service_type === 'fuel_sharing').length,
    monthly_applicants: visibleBookings.filter(
      (b) =>
        b.booking_mode === 'schedule' &&
        !b.partner_id &&
        ['searching', 'negotiating'].includes(b.status) &&
        !isScheduledPendingExpired(b, nowMs, monthlyExpiryHours) &&
        ((b.total_applicants_count || 0) > 0 ||
          (b.applications || []).some((a) => a.status === 'pending'))
    ).length,
    auto_match: autoMatchSummary.pairs.length,
  };

  const liveOnTripCount = visibleBookings.filter((b) =>
    ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
  ).length;

  const q = searchQuery.trim().toLowerCase();
  const getRideSearchRank = (b: Booking): number => {
    if (!q) return 99;
    const bid = String(b.id || '').trim().toLowerCase();
    const pid = String(b.partner_id || '').trim().toLowerCase();
    const paxId = String(b.passenger_id || '').trim().toLowerCase();
    if (bid === q) return 0;
    if (bid.startsWith(q)) return 1;
    if (bid.includes(q)) return 2;
    if (pid === q || paxId === q) return 3;
    if (pid.includes(q) || paxId.includes(q)) return 4;
    return 5;
  };

  const filteredBookings = visibleBookings
    .filter((b) => {
      const bid = String(b.id || '').toLowerCase();
      const pid = String(b.partner_id || '').toLowerCase();
      const paxId = String(b.passenger_id || '').toLowerCase();
      const isDirectIdMatch = Boolean(q) && (bid.includes(q) || pid.includes(q) || paxId.includes(q));

      const matchesSearch =
        !q ||
        isDirectIdMatch ||
        (b.passenger_name || '').toLowerCase().includes(q) ||
        (b.passenger_phone || '').toLowerCase().includes(q) ||
        (b.partner_name || '').toLowerCase().includes(q) ||
        (b.partner_phone || '').toLowerCase().includes(q) ||
        (b.partner_vehicle_name || '').toLowerCase().includes(q) ||
        (b.partner_vehicle_number || '').toLowerCase().includes(q) ||
        (b.pickup_address || '').toLowerCase().includes(q) ||
        (b.dropoff_address || '').toLowerCase().includes(q);

      if (!matchesSearch) return false;
      if (isDirectIdMatch) return true;

      const matchesStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'live_on_trip'
          ? ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
          : statusFilter === 'active'
          ? ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(
              b.status
            )
          : statusFilter === 'completed'
          ? b.status === 'completed'
          : statusFilter === 'cancelled'
          ? b.status === 'cancelled'
          : b.status === statusFilter;

      const matchesCategory =
        categoryFilter === 'all'
          ? true
          : categoryFilter === 'go_now'
          ? b.booking_mode === 'go_now'
          : categoryFilter === 'pick_and_drop'
          ? b.booking_mode === 'schedule' && b.service_type === 'pick_and_drop'
          : categoryFilter === 'ride_sharing'
          ? b.booking_mode === 'schedule' && b.service_type === 'ride_sharing'
          : categoryFilter === 'fuel_sharing'
          ? b.booking_mode === 'schedule' && b.service_type === 'fuel_sharing'
          : categoryFilter === 'monthly_applicants'
          ? b.booking_mode === 'schedule' &&
            !b.partner_id &&
            ['searching', 'negotiating'].includes(b.status) &&
            !isScheduledPendingExpired(b, nowMs, monthlyExpiryHours) &&
            ((b.total_applicants_count || 0) > 0 ||
              (b.applications || []).some((a) => a.status === 'pending'))
          : true;

      return matchesStatus && matchesCategory;
    })
    .sort((a, b) => (q ? getRideSearchRank(a) - getRideSearchRank(b) : 0));

  const handleUpdatePayment = async (b: Booking, nextPayment: 'paid' | 'unpaid') => {
    setActionBusyId(b.id);
    const upperPayment = nextPayment.toUpperCase() as 'PAID' | 'UNPAID';
    try {
      await apiRequest(`/api/admin/bookings/${b.id}`, {
        method: 'PATCH',
        role: 'admin',
        body: { payment_status: nextPayment },
      });
      await adminUpdateRideInFirestore(b.id, { paymentStatus: upperPayment }).catch(() => false);
      onShowToast(
        tr(
          lang,
          `Booking ${b.id} payment status set to ${upperPayment}.`,
          `بُکنگ ${b.id} کی ادائیگی کا اسٹیٹس ${trPaymentStatus(lang, upperPayment)} کر دیا گیا۔`
        ),
        'success'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const syncedCloud = await adminUpdateRideInFirestore(b.id, { paymentStatus: upperPayment }).catch(() => false);
        if (syncedCloud) {
          onShowToast(
            tr(
              lang,
              `Booking ${b.id} payment status synced cleanly to ${upperPayment}.`,
              `بُکنگ ${b.id} کی ادائیگی کا اسٹیٹس ${trPaymentStatus(lang, upperPayment)} ہو گیا۔`
            ),
            'success'
          );
          await onReload();
          return;
        }
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) at the top to update bookings in Cloud mode.',
            'کلاؤڈ پر بکنگ اپڈیٹ کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک (prorider.pk786@gmail.com) کنیکٹ کریں۔'
          ),
          'warning'
        );
        return;
      }
      onShowToast(
        tr(lang, `Error updating payment: ${err.message}`, `ادائیگی اپڈیٹ کرنے میں خرابی: ${err.message}`),
        'error'
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleUpdateTripStatus = async (b: Booking, nextStatus: string) => {
    setActionBusyId(b.id);
    try {
      await apiRequest(`/api/admin/bookings/${b.id}`, {
        method: 'PATCH',
        role: 'admin',
        body: { status: nextStatus },
      });
      await adminUpdateRideInFirestore(b.id, { status: nextStatus as Booking['status'] }).catch(() => false);
      onShowToast(
        tr(
          lang,
          `Booking ${b.id} status changed to ${nextStatus.toUpperCase()}.`,
          `بُکنگ ${b.id} کا اسٹیٹس ${trBookingStatus(lang, nextStatus)} کر دیا گیا۔`
        ),
        'success'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const syncedCloud = await adminUpdateRideInFirestore(b.id, {
          status: nextStatus as Booking['status'],
        }).catch(() => false);
        if (syncedCloud) {
          onShowToast(
            tr(
              lang,
              `Booking ${b.id} status synced to ${nextStatus.toUpperCase()}.`,
              `بُکنگ ${b.id} کا اسٹیٹس ${trBookingStatus(lang, nextStatus)} کر دیا گیا۔`
            ),
            'success'
          );
          await onReload();
          return;
        }
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) at the top to update bookings in Cloud mode.',
            'کلاؤڈ پر بکنگ اپڈیٹ کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک (prorider.pk786@gmail.com) کنیکٹ کریں۔'
          ),
          'warning'
        );
        return;
      }
      onShowToast(
        tr(lang, `Error updating trip status: ${err.message}`, `ٹرپ اسٹیٹس اپڈیٹ کرنے میں خرابی: ${err.message}`),
        'error'
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleReassignDriver = async (b: Booking, targetPartner: any | null, nextStatus?: Booking['status']) => {
    setReassignBusy(true);
    setActionBusyId(b.id);
    const resolvedPartnerId = targetPartner
      ? String(targetPartner.user_id || targetPartner.cloud_uid || targetPartner.id || '').trim()
      : null;
    const resolvedName = targetPartner ? String(targetPartner.full_name || targetPartner.name || 'Pro Captain') : null;
    const resolvedPhone = targetPartner ? String(targetPartner.phone || '') : null;
    const resolvedVehicle = targetPartner ? String(targetPartner.vehicle_name || targetPartner.vehicle || '') : null;
    const resolvedPlate = targetPartner ? String(targetPartner.vehicle_number || targetPartner.plate || '') : null;
    const resolvedStatus: Booking['status'] =
      nextStatus || (resolvedPartnerId ? 'confirmed' : 'searching');

    try {
      let apiOk = false;
      try {
        await apiRequest(`/api/admin/bookings/${b.id}`, {
          method: 'PATCH',
          role: 'admin',
          body: {
            partner_id: resolvedPartnerId,
            partner_name: resolvedName,
            status: resolvedStatus,
          },
        });
        apiOk = true;
      } catch (err: any) {
        if (!isNotFoundOrOfflineError(err)) {
          throw err;
        }
      }

      const cloudOk = await adminUpdateRideInFirestore(b.id, {
        status: resolvedStatus,
        partnerId: resolvedPartnerId,
        partnerName: resolvedName,
        partnerPhone: resolvedPhone,
        partnerVehicleName: resolvedVehicle,
        partnerVehicleNumber: resolvedPlate,
      }).catch(() => false);

      if (!apiOk && !cloudOk) {
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync at top to update this cloud ride.',
            'کلاؤڈ رائیڈ اپڈیٹ کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک کنیکٹ کریں۔'
          ),
          'warning'
        );
        return;
      }

      setSelectedBooking((prev) =>
        prev && prev.id === b.id
          ? {
              ...prev,
              status: resolvedStatus,
              partner_id: resolvedPartnerId ?? null,
              partner_name: resolvedName || undefined,
              partner_phone: resolvedPhone || undefined,
              partner_vehicle_name: resolvedVehicle || undefined,
              partner_vehicle_number: resolvedPlate || undefined,
            }
          : prev
      );
      setReassignPartnerId(resolvedPartnerId || '');
      onShowToast(
        resolvedPartnerId
          ? tr(
              lang,
              `Captain changed to ${resolvedName} and ride set to ${resolvedStatus.toUpperCase()}.`,
              `ڈرائیور تبدیل کر کے ${resolvedName} مقرر کر دیا گیا اور رائیڈ ایکٹیو ہو گئی۔`
            )
          : tr(
              lang,
              `Ride ${b.id} re-opened for new driver matching.`,
              `رائیڈ ${b.id} نئے ڈرائیور میچنگ کے لیے دوبارہ کھول دی گئی۔`
            ),
        'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(
        err?.message || tr(lang, 'Could not update assigned captain.', 'ڈرائیور تبدیل نہیں ہو سکا۔'),
        'error'
      );
    } finally {
      setReassignBusy(false);
      setActionBusyId(null);
    }
  };

  const handleCancelBookingRow = async (b: Booking) => {
    setActionBusyId(b.id);
    try {
      await apiRequest(`/api/admin/bookings/${b.id}/cancel`, {
        method: 'POST',
        role: 'admin',
      });
      await adminUpdateRideInFirestore(b.id, { status: 'cancelled' }).catch(() => false);
      onShowToast(
        tr(lang, `Booking ${b.id} cancelled cleanly.`, `بُکنگ ${b.id} منسوخ کر دی گئی۔`),
        'success'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const syncedCloud = await adminUpdateRideInFirestore(b.id, { status: 'cancelled' }).catch(() => false);
        if (syncedCloud) {
          onShowToast(
            tr(lang, `Booking ${b.id} cancelled cleanly in Cloud.`, `بُکنگ ${b.id} کلاؤڈ پر منسوخ ہو گئی۔`),
            'success'
          );
          await onReload();
          return;
        }
      }
      onShowToast(
        tr(lang, `Cancel failed: ${err?.message || 'Error'}`, `منسوخی میں خرابی: ${err?.message || 'Error'}`),
        'error'
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteBookingRow = async (b: Booking) => {
    setActionBusyId(b.id);
    try {
      await apiRequest(`/api/admin/bookings/${b.id}`, {
        method: 'DELETE',
        role: 'admin',
      });
      await deleteAvailableRideInFirestore(b.id).catch(() => false);
      setConfirmDeleteId(null);
      if (selectedBooking?.id === b.id) setSelectedBooking(null);
      onShowToast(
        tr(lang, `Booking ${b.id} removed.`, `بُکنگ ${b.id} حذف کر دی گئی۔`),
        'success'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const deletedCloud = await deleteAvailableRideInFirestore(b.id).catch(() => false);
        if (deletedCloud) {
          setConfirmDeleteId(null);
          if (selectedBooking?.id === b.id) setSelectedBooking(null);
          onShowToast(
            tr(lang, `Booking ${b.id} removed from Cloud.`, `بُکنگ ${b.id} کلاؤڈ سے ہٹا دی گئی۔`),
            'success'
          );
          await onReload();
          return;
        }
      }
      onShowToast(
        tr(lang, `Delete failed: ${err?.message || 'Error'}`, `حذف کرنے میں خرابی: ${err?.message || 'Error'}`),
        'error'
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleApprovePartner = async (b: Booking, app: BookingApplication) => {
    setActionBusyId(app.id);
    const agreedFare = app.proposed_fare_pkr || b.total_bill_pkr;
    try {
      await apiRequest(`/api/admin/bookings/${b.id}/approve-partner`, {
        method: 'POST',
        role: 'admin',
        body: {
          applicationId: app.id,
          partnerId: app.partner_id,
          agreedFarePkr: agreedFare,
        },
      });
      await adminApproveMonthlyPartnerInFirestore(b.id, app, agreedFare).catch(() => false);
      onShowToast(
        tr(
          lang,
          `Approved ${app.partner_name || 'Pro Partner'} for ${b.id}.`,
          `${app.partner_name || 'پرو پارٹنر'} کو بکنگ ${b.id} کے لیے منظور کر لیا گیا۔`
        ),
        'success'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const approvedCloud = await adminApproveMonthlyPartnerInFirestore(b.id, app, agreedFare).catch(() => false);
        if (approvedCloud) {
          onShowToast(
            tr(
              lang,
              `Approved ${app.partner_name || 'Pro Partner'} for ${b.id} & synced live to Passenger & Driver phones!`,
              `${app.partner_name || 'پرو پارٹنر'} کو بکنگ ${b.id} پر منظور کر کے مسافر اور ڈرائیور موبائل پر لائیو سنک کر دیا گیا!`
            ),
            'success'
          );
          await onReload();
          return;
        }
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) at the top to approve Monthly partners in Cloud mode.',
            'ماہانہ بکنگ پر ڈرائیور منظور کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک (prorider.pk786@gmail.com) کنیکٹ کریں۔'
          ),
          'warning'
        );
        return;
      }
      onShowToast(tr(lang, `Approval failed: ${err.message}`, `منظوری میں خرابی: ${err.message}`), 'error');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRejectApplication = async (b: Booking, app: BookingApplication) => {
    setActionBusyId(app.id);
    try {
      await apiRequest(`/api/admin/bookings/${b.id}/applications/${app.id}/reject`, {
        method: 'POST',
        role: 'admin',
      });
      await adminRejectMonthlyApplicationInFirestore(b.id, app.id).catch(() => false);
      onShowToast(
        tr(
          lang,
          `Application from ${app.partner_name || 'driver'} declined.`,
          `${app.partner_name || 'ڈرائیور'} کی درخواست مسترد کر دی گئی۔`
        ),
        'info'
      );
      await onReload();
    } catch (err: any) {
      if (isNotFoundOrOfflineError(err)) {
        const rejectedCloud = await adminRejectMonthlyApplicationInFirestore(b.id, app.id).catch(() => false);
        if (rejectedCloud) {
          onShowToast(
            tr(
              lang,
              `Application from ${app.partner_name || 'driver'} declined.`,
              `${app.partner_name || 'ڈرائیور'} کی درخواست مسترد کر دی گئی۔`
            ),
            'info'
          );
          await onReload();
          return;
        }
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) at the top to decline applications in Cloud mode.',
            'درخواست مسترد کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک کنیکٹ کریں۔'
          ),
          'warning'
        );
        return;
      }
      onShowToast(tr(lang, `Reject failed: ${err.message}`, `مسترد کرنے میں خرابی: ${err.message}`), 'error');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleAutoConnectPair = async (
    b: Booking,
    match: MonthlyRouteMatch,
    silent = false
  ): Promise<boolean> => {
    const agreedFare = match.proposedFarePkr || b.proposed_fare_pkr || b.total_bill_pkr;
    const partnerRec = findPartnerRecord(match.partnerId, match.partnerName, match.partnerPhone);
    const resolvedPartnerId = String(
      match.partnerId || partnerRec?.user_id || partnerRec?.cloud_uid || ''
    ).trim();
    if (!resolvedPartnerId) return false;

    let apiOk = false;
    try {
      if (match.applicationId) {
        await apiRequest(`/api/admin/bookings/${b.id}/approve-partner`, {
          method: 'POST',
          role: 'admin',
          body: {
            applicationId: match.applicationId,
            partnerId: resolvedPartnerId,
            agreedFarePkr: agreedFare,
          },
        });
      } else {
        await apiRequest(`/api/admin/bookings/${b.id}`, {
          method: 'PATCH',
          role: 'admin',
          body: {
            partner_id: resolvedPartnerId,
            partner_name: match.partnerName,
            status: 'confirmed',
          },
        });
      }
      apiOk = true;
    } catch (err: any) {
      if (!isNotFoundOrOfflineError(err)) {
        if (!silent) {
          onShowToast(
            tr(lang, `Auto-match connect failed: ${err?.message || 'Error'}`, `آٹو میچ کنیکٹ میں خرابی: ${err?.message || 'Error'}`),
            'error'
          );
        }
        return false;
      }
    }

    const cloudOk = match.applicationId
      ? await adminApproveMonthlyPartnerInFirestore(
          b.id,
          {
            id: match.applicationId,
            partner_id: resolvedPartnerId,
            partner_name: match.partnerName,
            partner_phone: match.partnerPhone || partnerRec?.phone || undefined,
            partner_vehicle_name: match.partnerVehicleName,
            partner_vehicle_number: match.partnerVehicleNumber,
            proposed_fare_pkr: agreedFare,
          },
          agreedFare
        ).catch(() => false)
      : await adminUpdateRideInFirestore(b.id, {
          status: 'confirmed',
          partnerId: resolvedPartnerId,
          partnerName: match.partnerName,
          partnerPhone: match.partnerPhone || partnerRec?.phone || null,
          partnerVehicleName: match.partnerVehicleName,
          partnerVehicleNumber: match.partnerVehicleNumber || null,
        }).catch(() => false);

    if (!apiOk && !cloudOk) {
      if (!silent) {
        onShowToast(
          tr(
            lang,
            'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) at the top to save Auto-Matches in Cloud mode.',
            'آٹو میچ محفوظ کرنے کے لیے اوپر پرو رائیڈر کلاؤڈ سنک کنیکٹ کریں۔'
          ),
          'warning'
        );
      }
      return false;
    }

    if (!silent) {
      onShowToast(
        tr(
          lang,
          `Auto-Matched ${b.passenger_name || b.id} with ${match.partnerName} (${match.score}% match)!`,
          `${b.passenger_name || b.id} کو ${match.partnerName} کے ساتھ خودکار جوڑ دیا گیا (${match.score}% میچ)!`
        ),
        'success'
      );
      await onReload();
    }
    return true;
  };

  const handleBatchAutoConnect = async (
    pairsToConnect: MonthlyAutoMatchPair[]
  ): Promise<{ connected: number; failed: number }> => {
    let connected = 0;
    let failed = 0;
    for (const pair of pairsToConnect) {
      const ok = await handleAutoConnectPair(pair.booking, pair.bestMatch, true);
      if (ok) connected += 1;
      else failed += 1;
    }
    if (connected > 0) {
      onShowToast(
        tr(
          lang,
          `Auto-Matched & connected ${connected} monthly passenger(s) with drivers!${failed > 0 ? ` (${failed} skipped)` : ''}`,
          `${connected} ماہانہ مسافر ڈرائیورز کے ساتھ خودکار جُڑ گئے!${failed > 0 ? ` (${failed} رہ گئے)` : ''}`
        ),
        'success'
      );
      await onReload();
    } else if (failed > 0) {
      onShowToast(
        tr(
          lang,
          'Could not auto-connect pairs. Ensure PRO RIDER Cloud Sync or live service is online.',
          'آٹو میچ کنیکٹ نہیں ہو سکا۔ پرو رائیڈر کلاؤڈ سنک چیک کریں۔'
        ),
        'warning'
      );
    }
    return { connected, failed };
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-emerald-100 text-emerald-800';
      case 'cancelled':
        return 'bg-red-100 text-red-800';
      case 'started':
      case 'on_the_way':
      case 'arrived':
        return 'bg-blue-100 text-blue-800';
      case 'confirmed':
        return 'bg-amber-100 text-amber-800';
      default:
        return 'bg-zinc-100 text-zinc-700';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-ds-gold/15 text-ds-gold-dark text-xs font-bold uppercase tracking-wider mb-2">
            <FileText className="w-3.5 h-3.5" />
            {tr(lang, 'Super Admin Bookings, Approvals & Invoices', 'سپر ایڈمن بکنگز، منظوریاں اور انوائسز')}
          </div>
          <h1 className="font-display text-2xl font-bold text-ds-text">
            {tr(lang, 'Platform Trips, Monthly Approvals & Fares', 'پلیٹ فارم ٹرپس، ماہانہ منظوریاں اور کرایہ')}
          </h1>
          <p className="text-xs text-zinc-500 mt-1 max-w-2xl">
            {tr(
              lang,
              'Instant rides match automatically with nearest Pro Partners. Monthly requests collect driver applications here for Super Admin review and final assignment.',
              'فوری رائیڈز قریبی پارٹنر کو براہِ راست ملتی ہیں۔ ماہانہ بکنگز پر ڈرائیورز کی درخواستیں یہاں سپر ایڈمن کی حتمی منظوری کے لیے آتی ہیں۔'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onReload()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {tr(lang, 'Refresh Bookings', 'بکنگز تازہ کریں')}
          </button>

          <button
            type="button"
            disabled={purgingExpired}
            onClick={async () => {
              setPurgingExpired(true);
              try {
                const res = await apiRequest<{ purgedCount?: number }>('/api/admin/bookings/purge-expired', {
                  method: 'POST',
                  role: 'admin',
                });
                onShowToast(
                  tr(
                    lang,
                    `Purged ${res?.purgedCount ?? 0} expired idle ride(s).`,
                    `${res?.purgedCount ?? 0} زائد المیعاد غیر فعال رائیڈز صاف کر دی گئیں۔`
                  ),
                  'success'
                );
                await onReload();
              } catch (err: any) {
                onShowToast(err?.message || tr(lang, 'Could not purge expired rides.', 'زائد المیعاد رائیڈز صاف نہیں ہو سکیں۔'), 'error');
              } finally {
                setPurgingExpired(false);
              }
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-bold text-ds-gold-dark hover:bg-amber-100 disabled:opacity-50"
          >
            <Clock className="w-3.5 h-3.5" />
            {purgingExpired ? '...' : tr(lang, 'Purge Expired', 'پرانی رائیڈز صاف کریں')}
          </button>

          {!confirmClearAll ? (
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {tr(lang, 'Clear All Rides', 'تمام رائیڈز صاف کریں')}
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-red-300 bg-red-50">
              <span className="text-ds-micro font-bold text-red-800 px-1">
                {tr(lang, 'Wipe all rides?', 'سب صاف کریں؟')}
              </span>
              <button
                type="button"
                disabled={clearingAll}
                onClick={async () => {
                  setClearingAll(true);
                  try {
                    if (onClearAllRides) {
                      await onClearAllRides();
                    } else {
                      await apiRequest('/api/admin/bookings/clear-all', { method: 'DELETE', role: 'admin' }).catch(() => null);
                      await adminClearAllRidesInFirestore().catch(() => 0);
                      purgeAllLocalRidesCache();
                      await onReload();
                    }
                    setSelectedBooking(null);
                    setConfirmClearAll(false);
                    onShowToast(
                      tr(lang, 'All rides cleared from database, cloud, and cache.', 'تمام رائیڈز ڈیٹابیس اور کلاؤڈ سے صاف کر دی گئیں۔'),
                      'success'
                    );
                  } finally {
                    setClearingAll(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-ds-micro font-bold hover:bg-red-700 disabled:opacity-50"
              >
                {clearingAll ? '...' : tr(lang, 'Confirm', 'ہاں، صاف کریں')}
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setConfirmClearAll(false)}
                className="px-2 py-1 rounded-lg bg-white border border-zinc-200 text-zinc-700 text-ds-micro font-semibold"
              >
                {tr(lang, 'Cancel', 'نہیں')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Super Admin Cancellation & Penalty Policy Controls */}
      <div className="rounded-2xl border border-ds-gold/50 bg-ds-surface-warm p-4 grid grid-cols-1 md:grid-cols-2 gap-3 shadow-xs">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-ds-text">
                {tr(lang, 'Driver Self-Cancel Button', 'ڈرائیور رائیڈ کینسل بٹن')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-ds-2xs font-extrabold uppercase ${
                  driverCancelEnabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                {driverCancelEnabled ? tr(lang, 'Active', 'فعال') : tr(lang, 'Hidden', 'بند')}
              </span>
            </div>
            <p className="text-ds-micro text-zinc-500 mt-0.5">
              {driverCancelEnabled
                ? tr(lang, `Drivers see Cancel Ride (reason mandatory + Rs. ${penaltyPkr} penalty).`, `ڈرائیور کو کینسل بٹن نظر آئے گا (وجہ لازمی + ${penaltyPkr} روپے پینلٹی)۔`)
                : tr(lang, 'Hidden on Driver screen; only Admin can cancel trips here.', 'ڈرائیور اسکرین سے بند ہے؛ صرف ایڈمن یہاں سے رائیڈ ختم کر سکتا ہے۔')}
            </p>
          </div>
          <button
            type="button"
            disabled={savingPolicyKey === 'driver_cancel_enabled'}
            onClick={() => void handleTogglePolicy('driver_cancel_enabled', driverCancelEnabled ? '0' : '1')}
            className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-colors disabled:opacity-50 ${
              driverCancelEnabled
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-ds-obsidian hover:bg-zinc-800 text-ds-gold'
            }`}
          >
            {savingPolicyKey === 'driver_cancel_enabled'
              ? '...'
              : driverCancelEnabled
              ? tr(lang, 'Turn OFF', 'بند کریں')
              : tr(lang, 'Turn ON', 'فعال کریں')}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-ds-text">
                {tr(lang, `Rs. ${penaltyPkr} Penalty (${graceSec}s Grace)`, `${penaltyPkr} روپے پینلٹی (${graceSec} سیکنڈ رعایت)`)}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-ds-2xs font-extrabold uppercase ${
                  penaltyEnabled
                    ? 'bg-amber-100 text-ds-gold-dark'
                    : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                {penaltyEnabled ? tr(lang, 'Enforced', 'لاگو') : tr(lang, 'Off', 'بند')}
              </span>
            </div>
            <p className="text-ds-micro text-zinc-500 mt-0.5">
              {tr(
                lang,
                `Passenger pays Rs. ${penaltyPkr} if cancelling >${graceSec}s after driver accepts. Driver pays Rs. ${penaltyPkr} on cancel.`,
                `ڈرائیور کے ایکسیپٹ کرنے کے ${graceSec} سیکنڈ بعد مسافر کینسل کرے یا ڈرائیور کینسل کرے تو ${penaltyPkr} روپے پینلٹی ہوگی۔`
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={savingPolicyKey === 'cancellation_penalty_enabled'}
            onClick={() => void handleTogglePolicy('cancellation_penalty_enabled', penaltyEnabled ? '0' : '1')}
            className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-colors disabled:opacity-50 ${
              penaltyEnabled
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border border-zinc-300'
                : 'bg-ds-gold hover:bg-ds-gold-soft text-ds-text'
            }`}
          >
            {savingPolicyKey === 'cancellation_penalty_enabled'
              ? '...'
              : penaltyEnabled
              ? tr(lang, 'Disable', 'بند کریں')
              : tr(lang, 'Enable', 'لاگو کریں')}
          </button>
        </div>

        {/* Manual Monthly Ride Request Expiry Hours Control (24h / 48h / 60h / Custom 1-168h) */}
        <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Clock className="w-3.5 h-3.5 text-ds-gold-dark shrink-0" />
              <span className="text-xs font-bold text-ds-text">
                {tr(lang, 'Monthly Ride Expiry Countdown', 'ماہانہ رائیڈ ختم ہونے کی مدت')}
              </span>
              <span className="px-2 py-0.5 rounded-full text-ds-2xs font-extrabold uppercase bg-amber-100 text-ds-gold-dark tabular-nums">
                {monthlyExpiryHours}h {tr(lang, 'Active', 'فعال')}
              </span>
            </div>
            <p className="text-ds-micro text-zinc-500 mt-0.5">
              {tr(
                lang,
                'Unassigned monthly pick & drop requests count down and auto-expire after this duration on both Driver & Passenger apps.',
                'جن ماہانہ رائیڈز پر ڈرائیور کنفرم نہ ہو وہ اس مدت کے بعد ڈرائیور اور پیسنجر دونوں کی اسکرین سے خودکار ختم ہو جائیں گی۔'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {[24, 48, 60].map((hrs) => (
              <button
                key={hrs}
                type="button"
                disabled={savingPolicyKey === 'monthly_request_expiry_hours'}
                onClick={() => void handleSaveMonthlyExpiry(hrs)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold border tabular-nums transition-colors disabled:opacity-50 ${
                  monthlyExpiryHours === hrs
                    ? 'bg-ds-obsidian text-ds-gold-bright border-ds-obsidian'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-ds-gold'
                }`}
              >
                {hrs}h
              </button>
            ))}
            <div className="inline-flex items-center gap-1">
              <input
                type="number"
                min={1}
                max={168}
                value={expiryHoursInput}
                onChange={(e) => setExpiryHoursInput(e.target.value)}
                aria-label={tr(lang, 'Custom expiry hours', 'مخصوص گھنٹے')}
                className="w-16 px-2 py-1.5 rounded-lg border border-zinc-300 bg-white font-mono text-xs font-bold text-center tabular-nums"
              />
              <button
                type="button"
                disabled={savingPolicyKey === 'monthly_request_expiry_hours'}
                onClick={() => void handleSaveMonthlyExpiry(expiryHoursInput)}
                className="px-3 py-1.5 rounded-lg bg-ds-gold hover:bg-ds-gold-soft text-ds-ink text-xs font-extrabold disabled:opacity-50"
              >
                {savingPolicyKey === 'monthly_request_expiry_hours' ? '...' : tr(lang, 'Save', 'محفوظ')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Category Filter Strip with Live Counters */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: tr(lang, 'All Categories', 'تمام اقسام'), count: categoryCounts.all },
            { id: 'go_now', label: tr(lang, 'Instant Booking', 'فوری بکنگ'), count: categoryCounts.go_now },
            { id: 'pick_and_drop', label: tr(lang, 'Pick & Drop', 'پک اینڈ ڈراپ'), count: categoryCounts.pick_and_drop },
            { id: 'ride_sharing', label: tr(lang, 'Ride Sharing', 'رائیڈ شیئرنگ'), count: categoryCounts.ride_sharing },
            { id: 'fuel_sharing', label: tr(lang, 'Fuel Sharing', 'فیول شیئرنگ'), count: categoryCounts.fuel_sharing },
            {
              id: 'monthly_applicants',
              label: tr(lang, 'Pending Partner Approval', 'پارٹنر منظوری درکار'),
              count: categoryCounts.monthly_applicants,
              highlight: true,
            },
            {
              id: 'auto_match',
              label: tr(lang, 'Auto-Match Pick & Drop', 'آٹو میچنگ (پک اینڈ ڈراپ)'),
              count: categoryCounts.auto_match,
              highlight: true,
            },
          ] as Array<{ id: CategoryFilter; label: string; count: number; highlight?: boolean }>
        ).map((cat) => {
          const active = categoryFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors border ${
                active
                  ? 'bg-ds-obsidian text-white border-ds-obsidian'
                  : cat.highlight && cat.count > 0
                  ? 'bg-amber-50 text-ds-gold-dark border-ds-gold hover:bg-amber-100'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-mono ${
                  active
                    ? 'bg-ds-gold text-ds-text'
                    : cat.highlight && cat.count > 0
                    ? 'bg-ds-gold text-ds-text'
                    : 'bg-zinc-100 text-zinc-700'
                }`}
              >
                {cat.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Auto-Matching Algorithm Hub for Monthly Pick & Drop */}
      {categoryFilter === 'auto_match' ? (
        <MonthlyAutoMatchHub
          bookings={visibleBookings}
          driverRoutes={driverRoutes || []}
          partners={partners || []}
          lang={lang}
          adminPhone={settings?.support_phone || settings?.whatsapp_number}
          onConnectPair={(b, m) => handleAutoConnectPair(b, m, false)}
          onBatchConnectAll={handleBatchAutoConnect}
          onOpenBookingDetails={(b) => {
            setSelectedBooking(b);
            setReassignPartnerId(b.partner_id || '');
          }}
        />
      ) : (
        <>
      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-zinc-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 w-full sm:w-96">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={tr(lang, 'Search Ride ID, Driver ID, route, user...', 'رائیڈ آئی ڈی، ڈرائیور آئی ڈی، روٹ یا نام تلاش کریں...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-zinc-200 text-xs font-semibold focus:border-ds-gold focus:outline-none"
            />
          </div>
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-2.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-bold text-zinc-600 hover:bg-zinc-100"
            >
              {tr(lang, 'Clear', 'صاف')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { id: 'all', label: tr(lang, 'All Trips', 'تمام ٹرپس') },
            {
              id: 'live_on_trip',
              label: tr(lang, `Live On-Trip (${liveOnTripCount})`, `لائیو جاری (${liveOnTripCount})`),
              highlight: liveOnTripCount > 0,
            },
            { id: 'active', label: tr(lang, 'Active Trips', 'فعال ٹرپس') },
            { id: 'completed', label: tr(lang, 'Completed', 'مکمل شدہ') },
            { id: 'cancelled', label: tr(lang, 'Cancelled', 'منسوخ شدہ') },
          ].map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setStatusFilter(tabItem.id)}
              className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                statusFilter === tabItem.id
                  ? 'bg-ds-obsidian text-white'
                  : tabItem.highlight
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Accepted & Ongoing Trips Spotlight */}
      {!searchQuery.trim() && liveOnTripCount > 0 && statusFilter !== 'live_on_trip' && (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <h2 className="font-display text-sm font-bold text-emerald-950">
                {tr(
                  lang,
                  `Live Accepted & Active Trips (${liveOnTripCount})`,
                  `لائیو قبول شدہ اور جاری ٹرپس (${liveOnTripCount})`
                )}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter('live_on_trip')}
              className="px-3 py-1 rounded-lg bg-emerald-700 text-white text-ds-micro font-bold hover:bg-emerald-800"
            >
              {tr(lang, 'Show Only Live Trips', 'صرف لائیو ٹرپس دیکھیں')}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleBookings
              .filter((b) => ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status))
              .slice(0, 6)
              .map((liveRide) => (
                <button
                  key={liveRide.id}
                  type="button"
                  onClick={() => setSelectedBooking(liveRide)}
                  className="text-left rounded-2xl bg-white border border-emerald-200 p-3 hover:border-ds-gold transition-colors space-y-1.5 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-ds-micro text-ds-text">{liveRide.id}</span>
                    <span className="px-2 py-0.5 rounded-full text-ds-3xs font-bold uppercase bg-emerald-100 text-emerald-800">
                      {trBookingStatus(lang, liveRide.status)}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-ds-text truncate">
                    {liveRide.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                    {liveRide.partner_vehicle_number ? ` · ${liveRide.partner_vehicle_number}` : ''}
                  </div>
                  <div className="text-ds-micro text-zinc-600 font-mono truncate">
                    {liveRide.partner_phone || '—'} · {liveRide.partner_vehicle_name || liveRide.vehicle_category_name || ''}
                  </div>
                  <div className="text-ds-micro text-zinc-500 truncate">
                    {tr(lang, 'Passenger:', 'مسافر:')} {liveRide.passenger_name} ({liveRide.passenger_phone || '—'})
                  </div>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* View Mode Switcher: Numbered Route Boxes (Default) vs Detailed Table */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('boxes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all ${
              viewMode === 'boxes'
                ? 'bg-ds-obsidian text-ds-gold-bright shadow-sm'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            {tr(lang, 'Route Boxes (Route #1, #2...)', 'روٹ باکسز (Route #1, #2...)')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all ${
              viewMode === 'table'
                ? 'bg-ds-obsidian text-ds-gold-bright shadow-sm'
                : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            {tr(lang, 'Detailed Table', 'تفصیلی ٹیبل')}
          </button>
        </div>
        <span className="text-ds-micro font-bold text-zinc-500">
          {tr(
            lang,
            `${filteredBookings.length} ride(s) · Tap any box to inspect, change driver, or re-activate`,
            `${filteredBookings.length} رائیڈز · تفصیل، ڈرائیور تبدیلی یا ری ایکٹیو کے لیے کسی بھی باکس پر کلک کریں`
          )}
        </span>
      </div>

      {/* NUMBERED ROUTE BOXES VIEW (Scheduled Routes + Instant Bookings) */}
      {viewMode === 'boxes' && (() => {
        const scheduledList = filteredBookings.filter((b) => b.booking_mode !== 'go_now');
        const instantList = filteredBookings.filter((b) => b.booking_mode === 'go_now');

        const renderBoxCard = (b: Booking, labelTitle: string, isInstant: boolean) => {
          const pendingApps =
            b.applications?.filter((a) => a.status === 'pending').length ?? b.total_applicants_count ?? 0;
          const isLive = ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status);
          const isNeedsMatch = !b.partner_id && !b.partner_name && !['completed', 'cancelled'].includes(b.status);
          const isClosed = ['completed', 'cancelled'].includes(b.status);

          return (
            <div
              key={b.id}
              onClick={() => {
                setSelectedBooking(b);
                setReassignPartnerId(b.partner_id || '');
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedBooking(b);
                  setReassignPartnerId(b.partner_id || '');
                }
              }}
              className={`group cursor-pointer rounded-3xl border bg-white p-4 shadow-2xs transition-all hover:shadow-md hover:-translate-y-0.5 flex flex-col justify-between gap-3 ${
                pendingApps > 0 && isNeedsMatch
                  ? 'border-ds-gold ring-1 ring-ds-gold/30'
                  : isLive
                  ? 'border-emerald-300'
                  : isClosed
                  ? 'border-zinc-200 opacity-90'
                  : 'border-zinc-200 hover:border-ds-gold'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold tracking-tight ${
                          isInstant
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-ds-obsidian text-ds-gold-bright'
                        }`}
                      >
                        {labelTitle}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-ds-3xs font-extrabold uppercase ${
                          isLive
                            ? 'bg-emerald-100 text-emerald-800'
                            : b.status === 'completed'
                            ? 'bg-zinc-100 text-zinc-700'
                            : b.status === 'cancelled'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {trBookingStatus(lang, b.status)}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-zinc-500 mt-1">
                      {b.id} · {trService(lang, b.service_type || '')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-extrabold text-sm text-ds-text">
                      Rs. {Number(b.total_bill_pkr || 0).toLocaleString()}
                    </div>
                    <span
                      className={`inline-block text-[10px] font-bold uppercase ${
                        (b.payment_status || 'unpaid').toLowerCase() === 'paid'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {trPaymentStatus(lang, (b.payment_status || 'UNPAID').toUpperCase())}
                    </span>
                  </div>
                </div>

                {/* Passenger & Assigned Captain */}
                <div className="grid grid-cols-1 gap-1.5">
                  <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 px-2.5 py-1.5">
                    <div className="text-[10px] font-bold uppercase text-zinc-400">
                      {tr(lang, 'Passenger', 'مسافر')}
                    </div>
                    <div className="text-xs font-bold text-ds-text truncate">
                      {b.passenger_name || 'Passenger'}
                      {b.passenger_phone ? (
                        <span className="font-mono font-normal text-zinc-500"> · {b.passenger_phone}</span>
                      ) : null}
                    </div>
                  </div>

                  {b.partner_name || b.partner_id ? (() => {
                    const matchedPartner = findPartnerRecord(b.partner_id, b.partner_name, b.partner_phone);
                    const captainDialPhone = extractDialablePhone(
                      matchedPartner?.phone,
                      b.partner_phone,
                      matchedPartner?.whatsapp,
                      b.partner_whatsapp,
                      matchedPartner?.reference_phone
                    );
                    const captainVehicleLabel = [
                      matchedPartner?.vehicle_name || b.partner_vehicle_name || b.vehicle_category_name || '',
                      matchedPartner?.vehicle_number || b.partner_vehicle_number || '',
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <div className="rounded-xl bg-ds-obsidian text-white px-2.5 py-2 space-y-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase text-ds-gold-bright">
                            {tr(lang, 'Assigned Captain', 'مقرر شدہ ڈرائیور')}
                          </div>
                          <div className="text-xs font-bold truncate">
                            {matchedPartner?.full_name || b.partner_name || tr(lang, 'Captain Assigned', 'ڈرائیور مقرر')}
                          </div>
                          <div className="text-[11px] text-zinc-300 font-mono truncate">
                            {captainDialPhone || tr(lang, 'No phone added', 'فون نمبر درج نہیں')}
                            {captainVehicleLabel ? ` · ${captainVehicleLabel}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDriverInspectorFromBooking(b);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 border border-white/15 text-[11px] font-bold text-ds-gold-bright transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>{tr(lang, 'View Details', 'تفصیل دیکھیں')}</span>
                          </button>
                          {captainDialPhone ? (
                            <a
                              href={`tel:${captainDialPhone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors"
                            >
                              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                              <span>{tr(lang, 'Direct Call', 'ڈائریکٹ کال')}</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDriverInspectorFromBooking(b);
                                onShowToast(
                                  tr(
                                    lang,
                                    'No phone number saved on this captain profile yet — check email or reference contact in View Details.',
                                    'اس ڈرائیور کا فون نمبر محفوظ نہیں ہے — تفصیل میں ای میل یا ریفرنس نمبر چیک کریں۔'
                                  ),
                                  'warning'
                                );
                              }}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-bold"
                            >
                              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                              <span>{tr(lang, 'Direct Call', 'ڈائریکٹ کال')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })() : (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase text-amber-700">
                          {tr(lang, 'Driver Match Status', 'ڈرائیور میچنگ')}
                        </div>
                        <div className="text-xs font-extrabold text-amber-950">
                          {pendingApps > 0
                            ? tr(lang, `${pendingApps} Captain(s) Applied!`, `${pendingApps} ڈرائیورز کی درخواستیں!`)
                            : tr(lang, 'Needs Driver Assignment', 'ڈرائیور مقرر کرنا باقی ہے')}
                        </div>
                      </div>
                      <span className="px-2 py-1 rounded-lg bg-ds-gold text-ds-text text-[10px] font-extrabold shrink-0">
                        {tr(lang, 'Assign', 'مقرر کریں')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Pickup -> Dropoff */}
                <div className="space-y-1 text-[11px] text-zinc-600 pt-0.5">
                  <div className="flex items-start gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1 shrink-0" />
                    <span className="truncate">{b.pickup_address}</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-red-500 mt-1 shrink-0" />
                    <span className="truncate">{b.dropoff_address}</span>
                  </div>
                </div>
              </div>

              {/* Action Footer */}
              <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-ds-gold-dark group-hover:underline inline-flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" />
                  {tr(lang, 'Open Details & Change Driver', 'تفصیل اور ڈرائیور تبدیلی')}
                </span>
                {isClosed && (
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold inline-flex items-center gap-1">
                    <RotateCcw className="w-3 h-3" />
                    {tr(lang, 'Can Re-Activate', 'ری ایکٹیو ممکن')}
                  </span>
                )}
              </div>
            </div>
          );
        };

        return (
          <div className="space-y-6">
            {filteredBookings.length === 0 ? (
              <div className="rounded-3xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
                {tr(lang, 'No rides found matching this filter.', 'اس فلٹر کے مطابق کوئی رائیڈ نہیں ملی۔')}
              </div>
            ) : (
              <>
                {scheduledList.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-extrabold text-ds-text flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-ds-gold inline-block" />
                        {tr(
                          lang,
                          `Scheduled Routes (${scheduledList.length})`,
                          `شیڈول روٹس (${scheduledList.length})`
                        )}
                      </h3>
                    </div>
                    <VirtualWindowList
                      items={scheduledList}
                      initialCount={15}
                      stepCount={15}
                      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"
                      getKey={(b) => b.id}
                      loadMoreLabel={tr(lang, 'Load more routes', 'مزید روٹس دکھائیں')}
                      renderItem={(b, idx) =>
                        renderBoxCard(b, tr(lang, `Route #${idx + 1}`, `روٹ #${idx + 1}`), false)
                      }
                    />
                  </div>
                )}

                {instantList.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-extrabold text-ds-text flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                        {tr(
                          lang,
                          `Instant Bookings (${instantList.length})`,
                          `انسٹنٹ بکنگز (${instantList.length})`
                        )}
                      </h3>
                    </div>
                    <VirtualWindowList
                      items={instantList}
                      initialCount={15}
                      stepCount={15}
                      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"
                      getKey={(b) => b.id}
                      loadMoreLabel={tr(lang, 'Load more bookings', 'مزید بکنگز دکھائیں')}
                      renderItem={(b, idx) =>
                        renderBoxCard(b, tr(lang, `Instant #${idx + 1}`, `انسٹنٹ #${idx + 1}`), true)
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* Bookings Table (Optional Detailed View) */}
      {viewMode === 'table' && (
      <div className="bg-white rounded-3xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider text-ds-2xs">
              <tr>
                <th className="px-5 py-3.5">{tr(lang, 'Booking Ref', 'بُکنگ نمبر')}</th>
                <th className="px-4 py-3.5">{tr(lang, 'Passenger', 'مسافر')}</th>
                <th className="px-4 py-3.5">{tr(lang, 'Pro Partner / Applicants', 'پرو پارٹنر / درخواستیں')}</th>
                <th className="px-4 py-3.5">{tr(lang, 'Route', 'روٹ')}</th>
                <th className="px-4 py-3.5 text-right">{tr(lang, 'Fare (PKR)', 'کرایہ (روپے)')}</th>
                <th className="px-4 py-3.5 text-center">{tr(lang, 'Payment', 'ادائیگی')}</th>
                <th className="px-4 py-3.5 text-center">{tr(lang, 'Trip Status', 'ٹرپ اسٹیٹس')}</th>
                <th className="px-5 py-3.5 text-right">{tr(lang, 'Actions', 'کارروائی')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-zinc-400">
                    {tr(lang, 'No bookings found matching filter.', 'فلٹر کے مطابق کوئی بکنگ نہیں ملی۔')}
                  </td>
                </tr>
              ) : (
                <TableWindowRows
                  items={filteredBookings}
                  colSpan={8}
                  initialCount={20}
                  stepCount={20}
                  loadMoreLabel={tr(lang, 'Load more bookings', 'مزید بکنگز دکھائیں')}
                  renderRow={(b) => {
                  const isBusy = actionBusyId === b.id;
                  const isPaid = (b.payment_status || 'unpaid').toLowerCase() === 'paid';
                  const pendingApplicants =
                    b.applications?.filter((a) => a.status === 'pending').length ??
                    b.total_applicants_count ??
                    0;

                  return (
                    <tr key={b.id} className="hover:bg-zinc-50/70 transition-colors">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-ds-text text-xs">{b.id}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-ds-3xs font-bold uppercase ${
                              b.booking_mode === 'go_now'
                                ? 'bg-amber-100 text-ds-gold-dark'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {b.booking_mode === 'go_now'
                              ? tr(lang, 'INSTANT', 'فوری')
                              : tr(lang, 'MONTHLY', 'ماہانہ')}
                          </span>
                        </div>
                        <div className="text-ds-2xs text-zinc-400 font-mono mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            {trService(lang, b.service_type || '')} ·{' '}
                            {b.created_at ? new Date(b.created_at).toLocaleDateString() : ''}
                          </span>
                          {getInstantWindowInfo(b, lang, nowMs).active && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 font-bold text-ds-3xs">
                              {getInstantWindowInfo(b, lang, nowMs).label}
                            </span>
                          )}
                          {getScheduledWindowInfo(b, lang, nowMs, monthlyExpiryHours).active && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-bold text-ds-3xs">
                              {getScheduledWindowInfo(b, lang, nowMs, monthlyExpiryHours).label}
                            </span>
                          )}
                          {isScheduledPendingExpired(b, nowMs, monthlyExpiryHours) && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-bold text-ds-3xs">
                              {tr(lang, `EXPIRED (${monthlyExpiryHours}H)`, `مدت ختم (${monthlyExpiryHours}h)`)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <div className="font-bold text-ds-text">{b.passenger_name}</div>
                        <div className="text-ds-micro text-zinc-500 font-mono">{b.passenger_phone}</div>
                      </td>

                      <td className="px-4 py-4">
                        {b.partner_name || b.partner_id ? (
                          <div className="space-y-0.5">
                            <div className="font-bold text-zinc-900 flex items-center gap-1.5 flex-wrap">
                              <span>{b.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}</span>
                              {typeof b.partner_avg_rating === 'number' && (
                                <span className="inline-flex items-center gap-0.5 text-ds-2xs text-amber-600 font-mono">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                  {b.partner_avg_rating}
                                </span>
                              )}
                            </div>
                            <div className="text-ds-micro text-zinc-600 font-mono">
                              {b.partner_phone || '—'}
                              {b.partner_operating_city ? ` · ${b.partner_operating_city}` : ''}
                            </div>
                            <div className="text-ds-micro font-semibold text-ds-gold-dark">
                              {b.partner_vehicle_name || b.vehicle_category_name || tr(lang, 'Assigned', 'مقرر شدہ')}
                              {b.partner_vehicle_number ? ` · ${b.partner_vehicle_number}` : ''}
                            </div>
                          </div>
                        ) : pendingApplicants > 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-bold text-ds-micro shadow-sm"
                          >
                            <Users className="w-3.5 h-3.5" />
                            {tr(
                              lang,
                              `${pendingApplicants} Applied · Approve`,
                              `${pendingApplicants} درخواستیں · منظور کریں`
                            )}
                          </button>
                        ) : (
                          <span className="text-zinc-400 italic">
                            {b.booking_mode === 'schedule'
                              ? tr(lang, 'Awaiting driver applications...', 'ڈرائیورز کی درخواستوں کا انتظار...')
                              : tr(lang, 'Searching nearby partner...', 'قریبی پارٹنر تلاش ہو رہا ہے...')}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-4 max-w-xs truncate">
                        <div className="flex items-center gap-1 font-semibold text-zinc-800 truncate">
                          <MapPin className="w-3 h-3 text-ds-gold shrink-0" />
                          <span className="truncate">{b.pickup_address}</span>
                        </div>
                        <div className="text-zinc-400 text-ds-micro truncate mt-0.5">
                          → {b.dropoff_address} ({b.distance_km} {tr(lang, 'km', 'کلومیٹر')})
                        </div>
                      </td>

                      <td className="px-4 py-4 text-right font-mono font-bold text-ds-text text-sm">
                        Rs. {Number(b.total_bill_pkr).toLocaleString()}
                        <div className="text-ds-2xs text-emerald-700 font-normal">
                          {tr(lang, 'Comm:', 'کمیشن:')} Rs. {Number(b.commission_pkr || 0).toLocaleString()}
                        </div>
                      </td>

                      <td className="px-4 py-4 text-center">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdatePayment(b, isPaid ? 'unpaid' : 'paid')}
                          className={`inline-block px-2.5 py-1 rounded-full text-ds-2xs font-bold uppercase transition-colors ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                          }`}
                          title={tr(lang, 'Click to toggle payment collected status', 'ادائیگی کا اسٹیٹس بدلنے کے لیے کلک کریں')}
                        >
                          {isPaid ? trPaymentStatus(lang, 'PAID') : trPaymentStatus(lang, 'UNPAID')}
                        </button>
                      </td>

                      <td className="px-4 py-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-ds-2xs font-bold uppercase ${getStatusBadge(
                            b.status
                          )}`}
                        >
                          {trBookingStatus(lang, b.status)}
                        </span>
                        {b.status === 'cancelled' && (b.cancellation_reason || b.cancelled_by_role || Number(b.cancellation_penalty_pkr || 0) > 0) && (
                          <div className="mt-1 space-y-0.5 text-ds-2xs">
                            {b.cancelled_by_role && (
                              <div className="font-bold text-zinc-600 uppercase">
                                {tr(lang, 'By:', 'منسوخ کنندہ:')} {b.cancelled_by_role}
                                {Number(b.cancellation_penalty_pkr || 0) > 0 && (
                                  <span className="ml-1 text-red-700 font-mono">
                                    · -Rs.{Number(b.cancellation_penalty_pkr)}
                                  </span>
                                )}
                              </div>
                            )}
                            {b.cancellation_reason && (
                              <div className="text-zinc-500 max-w-[10rem] mx-auto truncate" title={b.cancellation_reason}>
                                {b.cancellation_reason}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center justify-end flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            className="p-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                            title={tr(lang, 'Inspect Booking & Driver Applicants', 'تفصیل اور ڈرائیور درخواستیں دیکھیں')}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setInvoiceBooking(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-ds-text font-bold text-ds-micro transition-colors"
                            title={tr(lang, 'View & Print Executive Invoice', 'انوائس دیکھیں اور پرنٹ کریں')}
                          >
                            <FileText className="w-3 h-3 text-ds-gold" />
                            {tr(lang, 'Invoice', 'انوائس')}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadBookingPdf(b, 'admin', b.passenger_name)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ds-obsidian hover:bg-zinc-800 text-white font-bold text-ds-micro transition-colors"
                            title={tr(lang, 'Download Stamped PDF Invoice', 'مہر شدہ پی ڈی ایف انوائس ڈاؤن لوڈ کریں')}
                          >
                            <Download className="w-3 h-3 text-ds-gold" />
                            PDF
                          </button>
                          {!['completed', 'cancelled'].includes(b.status) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleCancelBookingRow(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-ds-micro transition-colors disabled:opacity-50"
                              title={tr(lang, 'Cancel Booking', 'بُکنگ منسوخ کریں')}
                            >
                              <XCircle className="w-3 h-3" />
                              {tr(lang, 'Cancel', 'منسوخ')}
                            </button>
                          )}
                          {confirmDeleteId === b.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteBookingRow(b)}
                                className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-extrabold text-ds-2xs disabled:opacity-50"
                              >
                                {tr(lang, 'Confirm', 'حذف')}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 rounded-lg bg-zinc-200 hover:bg-zinc-300 text-zinc-800 font-bold text-ds-2xs"
                              >
                                {tr(lang, 'No', 'نہیں')}
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(b.id)}
                              className="p-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-red-50 text-zinc-500 hover:text-red-600 transition-colors disabled:opacity-50"
                              title={tr(lang, 'Delete / Clear Ride', 'رائیڈ صاف کریں')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                  }}
                />
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}
        </>
      )}

      {/* Booking Details, Driver Applicants Approval & Fare Breakdown Modal */}
      {activeSelectedBooking && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-zinc-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-6 py-5 bg-ds-obsidian text-white flex items-center justify-between shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-ds-2xs uppercase font-bold text-ds-gold tracking-widest">
                    {activeSelectedBooking.booking_mode === 'go_now'
                      ? tr(lang, 'Instant Ride · Audit Breakdown', 'فوری رائیڈ · کرایہ اور آڈٹ تفصیل')
                      : tr(lang, 'Monthly Package · Partner Approval & Fare', 'ماہانہ پیکیج · پارٹنر منظوری اور کرایہ')}
                  </span>
                </div>
                <h3 className="font-display font-bold text-lg">
                  {activeSelectedBooking.id} · {trService(lang, activeSelectedBooking.service_type || '')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs overflow-y-auto">
              {/* Passenger + Route Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-zinc-50 p-4 rounded-2xl border border-zinc-200">
                <div>
                  <span className="text-ds-2xs uppercase font-bold text-zinc-400">{tr(lang, 'Passenger', 'مسافر')}</span>
                  <p className="font-bold text-ds-text">{activeSelectedBooking.passenger_name}</p>
                  <p className="font-mono text-zinc-600">{activeSelectedBooking.passenger_phone}</p>
                </div>
                <div>
                  <span className="text-ds-2xs uppercase font-bold text-zinc-400">{tr(lang, 'Assigned Pro Partner', 'مقرر شدہ پرو پارٹنر')}</span>
                  {activeSelectedBooking.partner_name || activeSelectedBooking.partner_id ? (() => {
                    const matchedPartner = findPartnerRecord(
                      activeSelectedBooking.partner_id,
                      activeSelectedBooking.partner_name,
                      activeSelectedBooking.partner_phone
                    );
                    const dialPhone = extractDialablePhone(
                      matchedPartner?.phone,
                      activeSelectedBooking.partner_phone,
                      matchedPartner?.whatsapp,
                      activeSelectedBooking.partner_whatsapp,
                      matchedPartner?.reference_phone
                    );
                    const vehName =
                      matchedPartner?.vehicle_name ||
                      activeSelectedBooking.partner_vehicle_name ||
                      activeSelectedBooking.vehicle_category_name ||
                      '';
                    const vehNumber = matchedPartner?.vehicle_number || activeSelectedBooking.partner_vehicle_number || '';

                    return (
                      <div className="space-y-1.5 mt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-emerald-800 text-sm">
                            {matchedPartner?.full_name || activeSelectedBooking.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                          </p>
                          {typeof activeSelectedBooking.partner_avg_rating === 'number' && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-ds-2xs font-bold">
                              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-600" />
                              {activeSelectedBooking.partner_avg_rating}
                            </span>
                          )}
                          {typeof activeSelectedBooking.partner_completed_trips === 'number' && (
                            <span className="text-ds-2xs text-zinc-500 font-mono">
                              ({activeSelectedBooking.partner_completed_trips} {tr(lang, 'trips', 'ٹرپس')})
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-zinc-700 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {dialPhone ? (
                            <a href={`tel:${dialPhone}`} className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline">
                              <Phone className="w-3 h-3" />
                              {dialPhone}
                            </a>
                          ) : (
                            <span className="text-zinc-500">{tr(lang, 'Phone not saved yet', 'فون نمبر محفوظ نہیں')}</span>
                          )}
                          {activeSelectedBooking.partner_whatsapp &&
                            extractDialablePhone(activeSelectedBooking.partner_whatsapp) &&
                            extractDialablePhone(activeSelectedBooking.partner_whatsapp) !== dialPhone && (
                              <span className="text-zinc-500">WA: {activeSelectedBooking.partner_whatsapp}</span>
                            )}
                        </p>
                        {(vehName || vehNumber) && (
                          <p className="font-semibold text-ds-text flex items-center gap-1">
                            <Car className="w-3.5 h-3.5 text-ds-gold" />
                            <span>
                              {vehName || 'Vehicle'}
                              {vehNumber ? ` · ${vehNumber}` : ''}
                            </span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => openDriverInspectorFromBooking(activeSelectedBooking)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-ds-obsidian text-ds-gold-bright hover:bg-zinc-800 font-bold text-[11px]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {tr(lang, 'View Driver Details', 'ڈرائیور تفصیل دیکھیں')}
                          </button>
                          {dialPhone ? (
                            <a
                              href={`tel:${dialPhone}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
                            >
                              <PhoneCall className="w-3.5 h-3.5" />
                              {tr(lang, 'Direct Call', 'ڈائریکٹ کال')}
                            </a>
                          ) : null}
                        </div>
                      </div>
                    );
                  })() : (
                    <p className="text-amber-700 font-semibold">
                      {activeSelectedBooking.booking_mode === 'schedule'
                        ? tr(lang, 'Awaiting Admin Approval', 'ایڈمن کی منظوری درکار ہے')
                        : tr(lang, 'Not Assigned Yet', 'ابھی مقرر نہیں ہوا')}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-zinc-50 p-4 rounded-2xl border border-zinc-200 space-y-2">
                <div className="flex items-start gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-600 mt-1 shrink-0" />
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400">{tr(lang, 'Pickup', 'پک اپ')}</span>
                    <p className="font-semibold text-zinc-800">{activeSelectedBooking.pickup_address}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-600 mt-1 shrink-0" />
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400">{tr(lang, 'Dropoff', 'ڈراپ آف')}</span>
                    <p className="font-semibold text-zinc-800">{activeSelectedBooking.dropoff_address}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-200/80 text-ds-micro">
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">{tr(lang, 'Vehicle & Seats', 'گاڑی اور سیٹیں')}</span>
                    <strong className="text-zinc-800">{activeSelectedBooking.vehicle_category_name || 'Standard'} ({activeSelectedBooking.seats_requested || 1})</strong>
                  </div>
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">{tr(lang, 'Distance', 'فاصلہ')}</span>
                    <strong className="font-mono text-zinc-800">{activeSelectedBooking.distance_km} km</strong>
                  </div>
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">{tr(lang, 'Schedule / Time', 'تاریخ اور وقت')}</span>
                    <strong className="font-mono text-zinc-800">
                      {activeSelectedBooking.pickup_date || '—'} · {activeSelectedBooking.pickup_time || 'Immediate'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">{tr(lang, 'Trip Type / Window', 'نوعیت / مدت')}</span>
                    <strong className="text-zinc-800">
                      {activeSelectedBooking.booking_mode === 'schedule'
                        ? activeSelectedBooking.return_journey
                          ? tr(lang, '2-Way · 24h Window', 'دو طرفہ · 24h')
                          : tr(lang, '1-Way · 24h Window', 'یک طرفہ · 24h')
                        : tr(lang, 'Instant Live', 'فوری لائیو')}
                    </strong>
                  </div>
                </div>
                {Array.isArray(activeSelectedBooking.schedule_days) && activeSelectedBooking.schedule_days.length > 0 && (
                  <div className="text-ds-micro text-zinc-600 pt-1">
                    <span className="font-bold text-zinc-500">{tr(lang, 'Days:', 'دن:')}</span>{' '}
                    {activeSelectedBooking.schedule_days.join(', ')}
                  </div>
                )}
                {activeSelectedBooking.notes && (
                  <div className="text-ds-micro text-zinc-600 italic bg-white px-2.5 py-1.5 rounded-lg border border-zinc-200">
                    {tr(lang, 'Passenger Note:', 'مسافر کی ہدایت:')} {activeSelectedBooking.notes}
                  </div>
                )}
                {(activeSelectedBooking.status === 'cancelled' ||
                  activeSelectedBooking.cancellation_reason ||
                  Number(activeSelectedBooking.cancellation_penalty_pkr || 0) > 0) && (
                  <div className="text-ds-micro bg-red-50 border border-red-200 rounded-xl px-3 py-2 space-y-1 text-red-900">
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>
                        {tr(lang, 'Cancelled By:', 'منسوخ کرنے والا:')}{' '}
                        <span className="uppercase">{activeSelectedBooking.cancelled_by_role || 'user'}</span>
                      </span>
                      {Number(activeSelectedBooking.cancellation_penalty_pkr || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded bg-red-600 text-white font-mono text-ds-2xs">
                          {tr(lang, 'Penalty:', 'پینلٹی:')} Rs. {Number(activeSelectedBooking.cancellation_penalty_pkr)}
                        </span>
                      )}
                    </div>
                    {activeSelectedBooking.cancellation_reason && (
                      <div>
                        <span className="font-semibold">{tr(lang, 'Reason:', 'وجہ:')}</span>{' '}
                        {activeSelectedBooking.cancellation_reason}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Monthly App Escrow Deposit & 90/10 Settlement Control */}
              {activeSelectedBooking.booking_mode === 'schedule' && (
                <div className="rounded-2xl border border-ds-gold/50 bg-ds-surface-warm p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-ds-gold-deep" />
                      <h4 className="font-display font-bold text-sm text-ds-text">
                        {tr(lang, 'Monthly App Escrow & Daily Payout (90% / 10%)', 'ماہانہ ایپ ایسکرو اور روزانہ تقسیم (90% / 10%)')}
                      </h4>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-mono text-ds-2xs font-bold text-ds-gold-dark">
                      {tr(lang, 'App Fee:', 'ایپ کمیشن:')} {activeSelectedBooking.commission_pct ?? 10}%
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Held in Escrow', 'ایپ میں محفوظ')}</span>
                      <strong className="font-mono text-xs text-ds-gold-dark">
                        Rs. {Number(activeSelectedBooking.escrow_balance_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Released to Driver', 'ڈرائیور والیٹ ادا شدہ')}</span>
                      <strong className="font-mono text-xs text-emerald-700">
                        Rs. {Number(activeSelectedBooking.escrow_released_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'App Commission Earned', 'ایپ کمیشن وصول')}</span>
                      <strong className="font-mono text-xs text-sky-700">
                        Rs. {Number(activeSelectedBooking.escrow_commission_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                  </div>

                  {/* Digital Agreement & Contact Unlock Status */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center pt-1">
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Passenger Sign', 'مسافر دستخط')}</span>
                      <strong className={`text-xs font-extrabold ${activeSelectedBooking.passenger_agreement_signed ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {activeSelectedBooking.passenger_agreement_signed ? tr(lang, 'Signed', 'دستخط شدہ') : tr(lang, 'Pending', 'باقی')}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Driver Sign', 'ڈرائیور دستخط')}</span>
                      <strong className={`text-xs font-extrabold ${activeSelectedBooking.driver_agreement_signed ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {activeSelectedBooking.driver_agreement_signed ? tr(lang, 'Signed', 'دستخط شدہ') : tr(lang, 'Pending', 'باقی')}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Adv. Commission', 'ایڈوانس کمیشن')}</span>
                      <strong className="font-mono text-xs text-ds-text">
                        Rs. {Number(activeSelectedBooking.advance_commission_paid_pkr || 0).toLocaleString()} /{' '}
                        {Number(activeSelectedBooking.advance_commission_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-ds-2xs text-zinc-500 block">{tr(lang, 'Contacts', 'نمبرز')}</span>
                      <strong className={`text-xs font-extrabold ${activeSelectedBooking.contact_unlocked ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {activeSelectedBooking.contact_unlocked ? tr(lang, 'Unlocked', 'ان لاک') : tr(lang, 'Locked', 'لاک')}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={1}
                      placeholder={String(
                        Math.max(
                          0,
                          Number(activeSelectedBooking.total_bill_pkr || 0) -
                            Number(activeSelectedBooking.amount_paid_pkr || 0)
                        ) || activeSelectedBooking.total_bill_pkr || 10000
                      )}
                      value={escrowAmountInput}
                      onChange={(e) => setEscrowAmountInput(e.target.value)}
                      className="flex-1 min-w-[7.5rem] px-3 py-2 rounded-xl border border-zinc-300 bg-white font-mono font-bold text-xs"
                    />
                    <select
                      value={escrowMethod}
                      onChange={(e) => setEscrowMethod(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-zinc-300 bg-white font-semibold text-xs"
                    >
                      <option value="jazzcash">JazzCash</option>
                      <option value="easypaisa">Easypaisa</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="admin_adjustment">Admin Deposit</option>
                    </select>
                    <button
                      type="button"
                      disabled={escrowBusy}
                      onClick={async () => {
                        const fallbackRem = Math.max(
                          0,
                          Number(activeSelectedBooking.total_bill_pkr || 0) -
                            Number(activeSelectedBooking.amount_paid_pkr || 0)
                        );
                        const amt = Math.round(Number(escrowAmountInput || fallbackRem || activeSelectedBooking.total_bill_pkr));
                        if (!Number.isFinite(amt) || amt <= 0) {
                          onShowToast(tr(lang, 'Enter a valid escrow deposit amount.', 'درست ایسکرو رقم درج کریں۔'), 'warning');
                          return;
                        }
                        setEscrowBusy(true);
                        try {
                          const res = await apiRequest<{ txRef?: string }>(
                            `/api/admin/bookings/${activeSelectedBooking.id}/record-escrow-deposit`,
                            {
                              method: 'POST',
                              role: 'admin',
                              body: { amountPkr: amt, method: escrowMethod },
                            }
                          );
                          setEscrowAmountInput('');
                          onShowToast(
                            tr(
                              lang,
                              `Deposited Rs. ${amt.toLocaleString()} into App Escrow (${res?.txRef || 'ESC'}).`,
                              `Rs. ${amt.toLocaleString()} کامیابی سے ایپ ایسکرو (${res?.txRef || 'ESC'}) میں جمع کر دیے گئے۔`
                            ),
                            'success'
                          );
                          await onReload();
                        } catch (err: any) {
                          onShowToast(err?.message || tr(lang, 'Could not deposit escrow.', 'ایسکرو ڈپازٹ نہیں ہو سکا۔'), 'error');
                        } finally {
                          setEscrowBusy(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright font-bold text-xs hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {escrowBusy ? '...' : tr(lang, 'Deposit into Escrow', 'ایسکرو میں جمع کریں')}
                    </button>
                  </div>
                </div>
              )}

              {/* Live 22 / 26-Day Monthly Attendance Calendar (Passenger + Driver + Admin Sync) */}
              {activeSelectedBooking.booking_mode === 'schedule' && (
                <MonthlyAttendanceCalendar
                  booking={activeSelectedBooking}
                  role="admin"
                  lang={lang}
                  onScheduleChanged={onReload}
                />
              )}

              {/* Monthly Driver Applicants Section */}
              {(activeSelectedBooking.booking_mode === 'schedule' ||
                (activeSelectedBooking.applications && activeSelectedBooking.applications.length > 0)) && (
                <div className="rounded-2xl border-2 border-ds-gold/50 bg-amber-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-ds-gold-deep" />
                      <h4 className="font-display font-bold text-sm text-ds-text">
                        {tr(lang, 'Driver Applications for Final Confirmation', 'حتمی منظوری کے لیے کیپٹن درخواستیں')}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onReload()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-amber-300 bg-white text-ds-2xs font-bold text-zinc-700 hover:bg-amber-50"
                      >
                        <RefreshCw className="w-3 h-3 text-ds-gold-deep" />
                        {tr(lang, 'Refresh', 'تازہ کریں')}
                      </button>
                      <span className="px-2 py-0.5 rounded-full bg-ds-gold text-ds-text font-mono font-bold text-ds-2xs">
                        {(activeSelectedBooking.applications || []).length}{' '}
                        {tr(lang, 'Total', 'کل')}
                      </span>
                    </div>
                  </div>

                  {!activeSelectedBooking.applications || activeSelectedBooking.applications.length === 0 ? (
                    <div className="rounded-xl bg-white border border-zinc-200 p-4 text-center text-zinc-500">
                      {tr(
                        lang,
                        'No Pro Partners have applied to this monthly booking yet. Once drivers tap Accept & Send to Admin, they will appear here with phone numbers and vehicle specs.',
                        'ابھی تک کسی پرو پارٹنر نے اس ماہانہ بکنگ پر درخواست نہیں دی۔ ڈرائیور کے قبول کرنے پر ان کا نمبر اور گاڑی کی تفصیل یہاں ظاہر ہو گی۔'
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeSelectedBooking.applications.map((app) => {
                        const isAppBusy = actionBusyId === app.id;
                        const isApproved = app.status === 'approved';
                        const isRejected = app.status === 'rejected';
                        const matchedPartner = findPartnerRecord(app.partner_id, app.partner_name, app.partner_phone);
                        const appDialPhone = extractDialablePhone(
                          matchedPartner?.phone,
                          app.partner_phone,
                          matchedPartner?.whatsapp,
                          app.partner_whatsapp,
                          matchedPartner?.reference_phone
                        );
                        const appVehicleName = matchedPartner?.vehicle_name || app.partner_vehicle_name || 'N/A';
                        const appVehicleNumber = matchedPartner?.vehicle_number || app.partner_vehicle_number || '—';
                        const appCity = matchedPartner?.operating_city || app.partner_operating_city || '';
                        const appWallet =
                          typeof matchedPartner?.wallet_balance_pkr === 'number'
                            ? matchedPartner.wallet_balance_pkr
                            : Number(app.wallet_balance_pkr ?? app.wallet_balance_snapshot_pkr ?? 0);

                        return (
                          <div
                            key={app.id}
                            className={`rounded-2xl border p-3.5 bg-white space-y-2.5 ${
                              isApproved
                                ? 'border-emerald-400 bg-emerald-50/40'
                                : isRejected
                                ? 'border-zinc-200 opacity-65'
                                : 'border-amber-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-display font-bold text-sm text-ds-text">
                                    {matchedPartner?.full_name || app.partner_name || app.partner_id}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-ds-3xs font-bold uppercase ${
                                      isApproved
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : isRejected
                                        ? 'bg-red-100 text-red-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {app.status}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-ds-micro text-zinc-600 font-mono mt-1">
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="w-3 h-3 text-ds-gold" />
                                    {appDialPhone || tr(lang, 'No phone added', 'فون نمبر درج نہیں')}
                                  </span>
                                  {app.partner_whatsapp && extractDialablePhone(app.partner_whatsapp) && (
                                    <span>WA: {app.partner_whatsapp}</span>
                                  )}
                                  {appCity && <span>{appCity}</span>}
                                </div>
                              </div>

                              <div className="text-right font-mono">
                                <div className="text-xs font-bold text-ds-text">
                                  Rs. {Number(app.proposed_fare_pkr || activeSelectedBooking.total_bill_pkr).toLocaleString()}
                                </div>
                                <div className="text-ds-2xs text-zinc-500 inline-flex items-center gap-1">
                                  <Wallet className="w-3 h-3 text-emerald-700" />
                                  {tr(lang, 'Wallet:', 'والیٹ:')} Rs. {appWallet.toLocaleString()}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-ds-micro text-zinc-600 pt-1 border-t border-zinc-100">
                              <span className="inline-flex items-center gap-1">
                                <Car className="w-3.5 h-3.5 text-zinc-400" />
                                <strong>{appVehicleName}</strong> ({appVehicleNumber})
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3 text-zinc-400" />
                                {app.completed_trips ?? 0} {tr(lang, 'trips', 'ٹرپس')}
                              </span>
                              {app.avg_rating && (
                                <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                  {app.avg_rating}
                                </span>
                              )}
                              {app.distance_to_pickup_km !== null && app.distance_to_pickup_km !== undefined && (
                                <span className="font-mono text-emerald-700 font-semibold">
                                  {app.distance_to_pickup_km} {tr(lang, 'km away', 'کلومیٹر دور')}
                                </span>
                              )}
                            </div>

                            {app.note && (
                              <div className="space-y-1">
                                {app.note.includes('[PASSENGER_SELECTED]') && (
                                  <div className="inline-flex items-center gap-1 text-ds-micro font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{tr(lang, 'Passenger Preferred Captain', 'مسافر کا منتخب کردہ کیپٹن')}</span>
                                  </div>
                                )}
                                <p className="text-ds-micro text-zinc-600 italic bg-zinc-50 px-2.5 py-1.5 rounded-lg">
                                  &ldquo;{app.note.replace(/\[PASSENGER_SELECTED\]/g, '').trim() || tr(lang, 'Preferred by passenger', 'مسافر نے منتخب کیا')}&rdquo;
                                </p>
                              </div>
                            )}

                            {/* Quick Driver Verification & Direct Call Actions */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => openDriverInspectorFromApplication(app, activeSelectedBooking)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-obsidian hover:bg-zinc-800 text-ds-gold-bright font-bold text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                {tr(lang, 'View Details', 'تفصیل دیکھیں')}
                              </button>
                              {appDialPhone ? (
                                <a
                                  href={`tel:${appDialPhone}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs"
                                >
                                  <PhoneCall className="w-3.5 h-3.5" />
                                  {tr(lang, 'Direct Call', 'ڈائریکٹ کال')}
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openDriverInspectorFromApplication(app, activeSelectedBooking);
                                    onShowToast(
                                      tr(
                                        lang,
                                        'No phone number saved on this captain profile yet — check details or email.',
                                        'اس ڈرائیور کا فون نمبر محفوظ نہیں ہے — تفصیل میں ای میل چیک کریں۔'
                                      ),
                                      'warning'
                                    );
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-600 font-bold text-xs"
                                >
                                  <PhoneCall className="w-3.5 h-3.5" />
                                  {tr(lang, 'Direct Call', 'ڈائریکٹ کال')}
                                </button>
                              )}
                            </div>

                            {app.status === 'pending' &&
                              !['completed', 'cancelled'].includes(activeSelectedBooking.status) && (
                                <div className="flex flex-wrap gap-2 pt-1 border-t border-zinc-100">
                                  <button
                                    type="button"
                                    disabled={isAppBusy}
                                    onClick={() => handleApprovePartner(activeSelectedBooking, app)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {tr(lang, 'Confirm & Assign Captain', 'کیپٹن کنفرم اور مقرر کریں')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isAppBusy}
                                    onClick={() => handleRejectApplication(activeSelectedBooking, app)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 font-bold text-xs disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    {tr(lang, 'Decline', 'مسترد کریں')}
                                  </button>
                                </div>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Financial Calculation Itemization */}
              <div className="space-y-2 border-t border-zinc-100 pt-3">
                <div className="flex justify-between text-zinc-600">
                  <span>{tr(lang, 'Base Booking Fare', 'بنیادی بُکنگ کرایہ')}</span>
                  <span className="font-mono font-bold">Rs. {activeSelectedBooking.base_fare_pkr ?? 200}</span>
                </div>
                <div className="flex justify-between text-zinc-600">
                  <span>
                    {tr(lang, 'Road Distance', 'سڑک کا فاصلہ')} ({activeSelectedBooking.distance_km}{' '}
                    {tr(lang, 'km', 'کلومیٹر')} @ Rs. {activeSelectedBooking.rate_per_km_pkr ?? 38}/
                    {tr(lang, 'km', 'کلومیٹر')})
                  </span>
                  <span className="font-mono font-bold">
                    Rs.{' '}
                    {Math.round(
                      activeSelectedBooking.distance_km * (activeSelectedBooking.rate_per_km_pkr ?? 38)
                    )}
                  </span>
                </div>
                {Boolean(activeSelectedBooking.waiting_charge_pkr && activeSelectedBooking.waiting_charge_pkr > 0) && (
                  <div className="flex justify-between text-zinc-600">
                    <span>
                      {tr(lang, 'Waiting Charges', 'انتظار چارجز')} ({activeSelectedBooking.waiting_minutes ?? 0}{' '}
                      {tr(lang, 'mins', 'منٹ')})
                    </span>
                    <span className="font-mono font-bold">Rs. {activeSelectedBooking.waiting_charge_pkr}</span>
                  </div>
                )}
                {Boolean(activeSelectedBooking.extra_stops_count && activeSelectedBooking.extra_stops_count > 0) && (
                  <div className="flex justify-between text-zinc-600">
                    <span>
                      {tr(lang, 'Extra Stops', 'اضافی اسٹاپس')} ({activeSelectedBooking.extra_stops_count})
                    </span>
                    <span className="font-mono font-bold">
                      Rs. {activeSelectedBooking.extra_stops_charge_pkr ?? 0}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-ds-text pt-2 border-t border-zinc-200">
                  <span>{tr(lang, 'Total Bill (PKR)', 'کل بل (روپے)')}</span>
                  <span className="font-mono text-ds-gold text-base">
                    Rs. {Number(activeSelectedBooking.total_bill_pkr).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 text-ds-micro">
                  <span>
                    {tr(lang, 'Platform Commission', 'پلیٹ فارم کمیشن')} ({activeSelectedBooking.commission_pct ?? 15}%)
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    Rs. {Number(activeSelectedBooking.commission_pkr).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 text-ds-micro">
                  <span>{tr(lang, 'Pro Partner Payout', 'پرو پارٹنر ادائیگی')}</span>
                  <span className="font-mono font-bold text-zinc-800">
                    Rs.{' '}
                    {Number(
                      activeSelectedBooking.driver_payout_pkr ??
                        activeSelectedBooking.total_bill_pkr - activeSelectedBooking.commission_pkr
                    ).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Change / Assign Driver Console */}
              <div className="rounded-2xl border border-ds-gold/50 bg-ds-surface-alt p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCog className="w-4 h-4 text-ds-gold-dark" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-ds-text">
                      {tr(lang, 'Assign or Change Captain', 'ڈرائیور تبدیل یا مقرر کریں')}
                    </span>
                  </div>
                  {activeSelectedBooking.partner_name && (
                    <span className="text-ds-2xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      {tr(lang, 'Current:', 'موجودہ:')} {activeSelectedBooking.partner_name}
                    </span>
                  )}
                </div>

                {partners.length > 0 ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={reassignSearch}
                      onChange={(e) => setReassignSearch(e.target.value)}
                      placeholder={tr(lang, 'Search captain by name, phone, city or plate...', 'نام، فون، شہر یا نمبر پلیٹ سے ڈرائیور تلاش کریں...')}
                      className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-ds-text focus:outline-none focus:border-ds-gold"
                    />
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={reassignPartnerId}
                        onChange={(e) => setReassignPartnerId(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-ds-text focus:outline-none focus:border-ds-gold"
                      >
                        <option value="">
                          {tr(lang, '-- Select a Captain to Assign --', '-- نیا ڈرائیور منتخب کریں --')}
                        </option>
                        {partners
                          .filter((p) => {
                            const q = reassignSearch.trim().toLowerCase();
                            if (!q) return true;
                            const hay = `${p.full_name || ''} ${p.phone || ''} ${p.vehicle_name || ''} ${p.vehicle_number || ''} ${p.operating_city || ''}`.toLowerCase();
                            return hay.includes(q);
                          })
                          .map((p) => {
                            const pid = String(p.user_id || p.cloud_uid || p.id || '');
                            return (
                              <option key={pid} value={pid}>
                                {p.full_name || 'Captain'} · {p.vehicle_name || 'Vehicle'}{' '}
                                {p.vehicle_number ? `(${p.vehicle_number})` : ''} · {p.operating_city || ''}{' '}
                                {p.is_online ? '🟢' : ''}
                              </option>
                            );
                          })}
                      </select>
                      <button
                        type="button"
                        disabled={reassignBusy || !reassignPartnerId}
                        onClick={() => {
                          const target = partners.find(
                            (p) => String(p.user_id || p.cloud_uid || p.id || '') === reassignPartnerId
                          );
                          if (target) {
                            void handleReassignDriver(activeSelectedBooking, target, 'confirmed');
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-ds-obsidian hover:bg-zinc-800 text-ds-gold-bright font-extrabold text-xs disabled:opacity-45 shrink-0"
                      >
                        {reassignBusy
                          ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                          : tr(lang, 'Assign / Switch Captain', 'ڈرائیور مقرر / تبدیل کریں')}
                      </button>
                    </div>
                    {(activeSelectedBooking.partner_id || activeSelectedBooking.partner_name) && (
                      <button
                        type="button"
                        disabled={reassignBusy}
                        onClick={() => void handleReassignDriver(activeSelectedBooking, null, 'searching')}
                        className="text-ds-micro font-bold text-amber-800 hover:underline inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {tr(
                          lang,
                          'Remove current driver & re-open ride for other captains',
                          'موجودہ ڈرائیور ہٹائیں اور رائیڈ نئے ڈرائیورز کے لیے دوبارہ کھولیں'
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-ds-micro text-zinc-500">
                    {tr(lang, 'No registered captains loaded yet. Click Refresh.', 'ابھی کوئی ڈرائیور لوڈ نہیں ہوا، ریفریش کریں۔')}
                  </p>
                )}
              </div>

              {/* Admin Override Trip Actions */}
              <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-200 space-y-2">
                <span className="text-ds-2xs font-bold uppercase tracking-wider text-ds-gold-dark">
                  {tr(lang, 'Super Admin Trip Actions', 'سپر ایڈمن ٹرپ کارروائیاں')}
                </span>
                <div className="flex flex-wrap gap-2 pt-1">
                  {['completed', 'cancelled'].includes(activeSelectedBooking.status) ? (
                    <button
                      type="button"
                      disabled={actionBusyId === activeSelectedBooking.id}
                      onClick={async () => {
                        const targetStatus =
                          activeSelectedBooking.partner_id || activeSelectedBooking.partner_name
                            ? 'confirmed'
                            : 'searching';
                        await handleUpdateTripStatus(activeSelectedBooking, targetStatus);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-ds-gold hover:bg-ds-gold-soft text-ds-text font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {tr(lang, 'Re-Activate Ride', 'رائیڈ دوبارہ ایکٹیو کریں')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={actionBusyId === activeSelectedBooking.id}
                      onClick={async () => {
                        await handleUpdateTripStatus(activeSelectedBooking, 'confirmed');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {tr(lang, 'Set Active / Confirmed', 'ایکٹیو / کنفرم کریں')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={actionBusyId === activeSelectedBooking.id}
                    onClick={async () => {
                      await handleUpdateTripStatus(activeSelectedBooking, 'completed');
                      setSelectedBooking(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold disabled:opacity-50"
                  >
                    {tr(lang, 'Mark Completed', 'مکمل قرار دیں')}
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === activeSelectedBooking.id}
                    onClick={async () => {
                      await handleCancelBookingRow(activeSelectedBooking);
                      setSelectedBooking(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold disabled:opacity-50"
                  >
                    {tr(lang, 'Cancel Booking', 'بُکنگ منسوخ کریں')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceBooking(activeSelectedBooking)}
                    className="px-3 py-1.5 rounded-xl border border-zinc-300 bg-white text-ds-text font-bold inline-flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5 text-ds-gold" />{' '}
                    {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadBookingPdf(activeSelectedBooking, 'admin', activeSelectedBooking.passenger_name)
                    }
                    className="px-3 py-1.5 rounded-xl bg-ds-obsidian text-white font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-ds-gold" />{' '}
                    {tr(lang, 'Download Stamped Invoice', 'مہر شدہ انوائس ڈاؤن لوڈ')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Driver Full Profile, Verification & Direct Call Modal */}
      {inspectDriver && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectDriver(null)}
        >
          <div
            className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-zinc-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-ds-obsidian text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-ds-gold-bright shrink-0" />
                  <span className="text-ds-2xs uppercase font-bold text-ds-gold tracking-widest">
                    {tr(lang, 'Pro Partner Profile & Verification', 'ڈرائیور کی مکمل تفصیل اور تصدیق')}
                  </span>
                </div>
                <h3 className="font-display font-bold text-base truncate mt-0.5">{inspectDriver.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectDriver(null)}
                className="p-1.5 rounded-xl bg-white/10 text-zinc-200 hover:bg-white/20 shrink-0"
                aria-label={tr(lang, 'Close', 'بند کریں')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {/* Direct Contact Actions */}
              <div className="flex flex-wrap gap-2">
                {inspectDriver.phone ? (
                  <a
                    href={`tel:${inspectDriver.phone}`}
                    className="flex-1 min-w-[8.5rem] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>{tr(lang, 'Direct Call', 'ڈائریکٹ کال')} · {inspectDriver.phone}</span>
                  </a>
                ) : (
                  <div className="flex-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 font-semibold">
                    {tr(lang, 'No direct phone number added by captain yet.', 'ڈرائیور نے ابھی تک فون نمبر شامل نہیں کیا۔')}
                  </div>
                )}
                {inspectDriver.referencePhone && (
                  <a
                    href={`tel:${inspectDriver.referencePhone}`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-ds-obsidian text-ds-gold-bright font-bold text-xs"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Ref Call', 'ریفرنس کال')}</span>
                  </a>
                )}
                {inspectDriver.email && (
                  <a
                    href={`mailto:${inspectDriver.email}`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-zinc-300 bg-white text-ds-text font-bold text-xs"
                  >
                    <Mail className="w-3.5 h-3.5 text-ds-gold-dark" />
                    <span>{tr(lang, 'Email', 'ای میل')}</span>
                  </a>
                )}
              </div>

              {/* Core Stats & Identity */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-zinc-50 border border-zinc-200 p-3">
                  <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">
                    {tr(lang, 'Status & City', 'اسٹیٹس اور شہر')}
                  </span>
                  <div className="font-bold text-ds-text mt-0.5 capitalize">
                    {(inspectDriver.verificationStatus || 'registered').replace(/_/g, ' ')}
                  </div>
                  <div className="text-zinc-500 mt-0.5">{inspectDriver.city || '—'}</div>
                </div>
                <div className="rounded-2xl bg-zinc-50 border border-zinc-200 p-3">
                  <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">
                    {tr(lang, 'Wallet & Trips', 'والیٹ اور ٹرپس')}
                  </span>
                  <div className="font-mono font-bold text-emerald-700 mt-0.5">
                    Rs. {Number(inspectDriver.walletBalancePkr || 0).toLocaleString()}
                  </div>
                  <div className="text-zinc-600 mt-0.5">
                    {inspectDriver.completedTrips ?? 0} {tr(lang, 'trips', 'ٹرپس')}
                    {inspectDriver.avgRating ? ` · ★ ${inspectDriver.avgRating}` : ''}
                  </div>
                </div>
              </div>

              {/* Vehicle Specs */}
              <div className="rounded-2xl bg-zinc-50 border border-zinc-200 p-3.5 space-y-1.5">
                <div className="text-ds-2xs uppercase font-bold text-zinc-400 flex items-center gap-1">
                  <Car className="w-3.5 h-3.5 text-ds-gold-dark" />
                  {tr(lang, 'Vehicle Details', 'گاڑی کی تفصیلات')}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <div>
                    <span className="text-zinc-500 block">{tr(lang, 'Vehicle:', 'گاڑی:')}</span>
                    <strong className="text-ds-text">{inspectDriver.vehicleName || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">{tr(lang, 'Plate Number:', 'نمبر پلیٹ:')}</span>
                    <strong className="font-mono text-ds-text">{inspectDriver.vehicleNumber || '—'}</strong>
                  </div>
                  {inspectDriver.seatingCapacity && (
                    <div>
                      <span className="text-zinc-500 block">{tr(lang, 'Seats:', 'سیٹیں:')}</span>
                      <strong className="text-ds-text">{inspectDriver.seatingCapacity}</strong>
                    </div>
                  )}
                  {inspectDriver.fuelType && (
                    <div>
                      <span className="text-zinc-500 block">{tr(lang, 'Fuel:', 'ایندھن:')}</span>
                      <strong className="text-ds-text">{inspectDriver.fuelType}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* CNIC, Licence & Contact */}
              <div className="rounded-2xl bg-zinc-50 border border-zinc-200 p-3.5 space-y-1.5">
                <div className="text-ds-2xs uppercase font-bold text-zinc-400">
                  {tr(lang, 'Identity & Contact Record', 'شناخت اور رابطہ ریکارڈ')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                  <div>
                    <span className="text-zinc-500 font-sans block">{tr(lang, 'Phone:', 'فون:')}</span>
                    <strong className="text-ds-text">{inspectDriver.phone || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-zinc-500 font-sans block">{tr(lang, 'WhatsApp / Ref:', 'واٹس ایپ / ریفرنس:')}</span>
                    <strong className="text-ds-text">
                      {inspectDriver.whatsapp || inspectDriver.referencePhone || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-500 font-sans block">{tr(lang, 'CNIC:', 'شناختی کارڈ:')}</span>
                    <strong className="text-ds-text">
                      {inspectDriver.cnicNumber || '—'}
                      {inspectDriver.cnicExpiry ? ` (${inspectDriver.cnicExpiry})` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-500 font-sans block">{tr(lang, 'Driving Licence:', 'ڈرائیونگ لائسنس:')}</span>
                    <strong className="text-ds-text">
                      {inspectDriver.licenceNumber || '—'}
                      {inspectDriver.licenceExpiry ? ` (${inspectDriver.licenceExpiry})` : ''}
                    </strong>
                  </div>
                  {inspectDriver.email && (
                    <div className="sm:col-span-2">
                      <span className="text-zinc-500 font-sans block">{tr(lang, 'Email:', 'ای میل:')}</span>
                      <strong className="text-ds-text break-all">{inspectDriver.email}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Uploaded Verification Documents */}
              {inspectDriver.documents && inspectDriver.documents.length > 0 && (
                <div className="space-y-2">
                  <div className="text-ds-2xs uppercase font-bold text-zinc-400">
                    {tr(lang, 'Uploaded Documents', 'اپلوڈ شدہ دستاویزات')} ({inspectDriver.documents.length})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {inspectDriver.documents.map((doc, idx) => (
                      <div
                        key={doc.id || `${doc.doc_type || 'doc'}_${idx}`}
                        className="rounded-xl border border-zinc-200 bg-zinc-50 p-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-[10px] uppercase text-zinc-700 truncate">
                            {String(doc.doc_type || 'Document').replace(/_/g, ' ')}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 text-[9px] font-bold uppercase text-zinc-600">
                            {doc.status || 'pending'}
                          </span>
                        </div>
                        {doc.file_data_url && String(doc.file_data_url).startsWith('data:image') ? (
                          <img
                            src={doc.file_data_url}
                            alt={doc.doc_type || 'Document'}
                            className="w-full h-24 object-cover rounded-lg border border-zinc-200 bg-white"
                          />
                        ) : (
                          <div className="h-12 flex items-center justify-center rounded-lg bg-white border border-zinc-200 text-[10px] text-zinc-500 px-2 truncate">
                            {doc.file_name || tr(lang, 'File attached', 'فائل منسلک ہے')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {inspectDriver.adminNotes && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-950">
                  <span className="font-bold block text-[10px] uppercase text-amber-700">
                    {tr(lang, 'Admin Notes', 'ایڈمن نوٹس')}
                  </span>
                  <p className="mt-0.5">{inspectDriver.adminNotes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <InvoiceViewerModal
        booking={invoiceBooking}
        viewerRole="admin"
        passengerName={invoiceBooking?.passenger_name}
        lang={lang}
        onClose={() => setInvoiceBooking(null)}
      />
    </div>
  );
};
