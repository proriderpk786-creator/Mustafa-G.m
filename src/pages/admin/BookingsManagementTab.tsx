import React, { useState } from 'react';
import {
  Award,
  Car,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { InvoiceViewerModal } from '../../components/InvoiceViewerModal';
import { MonthlyAttendanceCalendar } from '../../components/MonthlyAttendanceCalendar';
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
import type { Booking, BookingApplication, Language } from '../../types';

interface BookingsManagementTabProps {
  bookings: Booking[];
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
  | 'monthly_applicants';

export const BookingsManagementTab: React.FC<BookingsManagementTabProps> = ({
  bookings,
  settings = {},
  lang = 'en',
  onReload,
  onUpdatePolicySettings,
  onClearAllRides,
  onShowToast,
}) => {
  const {
    adminUpdateRideInFirestore,
    adminApproveMonthlyPartnerInFirestore,
    adminRejectMonthlyApplicationInFirestore,
    adminClearAllRidesInFirestore,
    deleteAvailableRideInFirestore,
  } = useFirebase();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const driverCancelEnabled = String(settings.driver_cancel_enabled || '0') === '1';
  const penaltyEnabled = String(settings.cancellation_penalty_enabled ?? '1') !== '0';
  const graceSec = Number(settings.cancellation_grace_sec || 10) || 10;
  const penaltyPkr = Number(settings.min_cancellation_fee_pkr || 100) || 100;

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

  const activeSelectedBooking = selectedBooking
    ? visibleBookings.find((b) => b.id === selectedBooking.id) || selectedBooking
    : null;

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
        !isScheduledPendingExpired(b, nowMs) &&
        ((b.total_applicants_count || 0) > 0 ||
          (b.applications || []).some((a) => a.status === 'pending'))
    ).length,
  };

  const liveOnTripCount = visibleBookings.filter((b) =>
    ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
  ).length;

  const filteredBookings = visibleBookings.filter((b) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      b.id.toLowerCase().includes(q) ||
      (b.passenger_name || '').toLowerCase().includes(q) ||
      (b.partner_name || '').toLowerCase().includes(q) ||
      (b.partner_phone || '').toLowerCase().includes(q) ||
      (b.partner_vehicle_name || '').toLowerCase().includes(q) ||
      (b.partner_vehicle_number || '').toLowerCase().includes(q) ||
      (b.pickup_address || '').toLowerCase().includes(q) ||
      (b.dropoff_address || '').toLowerCase().includes(q);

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
          !isScheduledPendingExpired(b) &&
          ((b.total_applicants_count || 0) > 0 ||
            (b.applications || []).some((a) => a.status === 'pending'))
        : true;

    return matchesSearch && matchesStatus && matchesCategory;
  });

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
            'Connect Google Cloud Sync (prorider.pk786@gmail.com) at the top to update bookings in Cloud mode.',
            'کلاؤڈ پر بکنگ اپڈیٹ کرنے کے لیے اوپر Google Cloud Sync (prorider.pk786@gmail.com) کنیکٹ کریں۔'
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
            'Connect Google Cloud Sync (prorider.pk786@gmail.com) at the top to update bookings in Cloud mode.',
            'کلاؤڈ پر بکنگ اپڈیٹ کرنے کے لیے اوپر Google Cloud Sync (prorider.pk786@gmail.com) کنیکٹ کریں۔'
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
            'Connect Google Cloud Sync (prorider.pk786@gmail.com) at the top to approve Monthly partners in Cloud mode.',
            'ماہانہ بکنگ پر ڈرائیور منظور کرنے کے لیے اوپر Google Cloud Sync (prorider.pk786@gmail.com) کنیکٹ کریں۔'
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
            'Connect Google Cloud Sync (prorider.pk786@gmail.com) at the top to decline applications in Cloud mode.',
            'درخواست مسترد کرنے کے لیے اوپر Google Cloud Sync کنیکٹ کریں۔'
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
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#D4A017]/15 text-[#8F6400] text-xs font-bold uppercase tracking-wider mb-2">
            <FileText className="w-3.5 h-3.5" />
            {tr(lang, 'Super Admin Bookings, Approvals & Invoices', 'سپر ایڈمن بکنگز، منظوریاں اور انوائسز')}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0D0D10]">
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
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-bold text-[#8F6400] hover:bg-amber-100 disabled:opacity-50"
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
              <span className="text-[11px] font-bold text-red-800 px-1">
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
                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 disabled:opacity-50"
              >
                {clearingAll ? '...' : tr(lang, 'Confirm', 'ہاں، صاف کریں')}
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setConfirmClearAll(false)}
                className="px-2 py-1 rounded-lg bg-white border border-zinc-200 text-zinc-700 text-[11px] font-semibold"
              >
                {tr(lang, 'Cancel', 'نہیں')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Super Admin Cancellation & Penalty Policy Controls */}
      <div className="rounded-2xl border border-[#D4A017]/50 bg-[#FFFDF7] p-4 grid grid-cols-1 md:grid-cols-2 gap-3 shadow-xs">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#0D0D10]">
                {tr(lang, 'Driver Self-Cancel Button', 'ڈرائیور رائیڈ کینسل بٹن')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                  driverCancelEnabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                {driverCancelEnabled ? tr(lang, 'Active', 'فعال') : tr(lang, 'Hidden', 'بند')}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-0.5">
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
                : 'bg-[#0D0D10] hover:bg-zinc-800 text-[#D4A017]'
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
              <span className="text-xs font-bold text-[#0D0D10]">
                {tr(lang, `Rs. ${penaltyPkr} Penalty (${graceSec}s Grace)`, `${penaltyPkr} روپے پینلٹی (${graceSec} سیکنڈ رعایت)`)}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                  penaltyEnabled
                    ? 'bg-amber-100 text-[#8F6400]'
                    : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                {penaltyEnabled ? tr(lang, 'Enforced', 'لاگو') : tr(lang, 'Off', 'بند')}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-0.5">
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
                : 'bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10]'
            }`}
          >
            {savingPolicyKey === 'cancellation_penalty_enabled'
              ? '...'
              : penaltyEnabled
              ? tr(lang, 'Disable', 'بند کریں')
              : tr(lang, 'Enable', 'لاگو کریں')}
          </button>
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
                  ? 'bg-[#0D0D10] text-white border-[#0D0D10]'
                  : cat.highlight && cat.count > 0
                  ? 'bg-amber-50 text-[#8F6400] border-[#D4A017] hover:bg-amber-100'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  active
                    ? 'bg-[#D4A017] text-[#0D0D10]'
                    : cat.highlight && cat.count > 0
                    ? 'bg-[#D4A017] text-[#0D0D10]'
                    : 'bg-zinc-100 text-zinc-700'
                }`}
              >
                {cat.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-zinc-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={tr(lang, 'Search booking ID, route, user...', 'بُکنگ آئی ڈی، روٹ یا نام تلاش کریں...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-zinc-200 text-xs font-semibold focus:border-[#D4A017] focus:outline-none"
          />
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
                  ? 'bg-[#0D0D10] text-white'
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
      {liveOnTripCount > 0 && statusFilter !== 'live_on_trip' && (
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
              className="px-3 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-bold hover:bg-emerald-800"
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
                  className="text-left rounded-2xl bg-white border border-emerald-200 p-3 hover:border-[#D4A017] transition-colors space-y-1.5 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[11px] text-[#0D0D10]">{liveRide.id}</span>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-emerald-100 text-emerald-800">
                      {trBookingStatus(lang, liveRide.status)}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#0D0D10] truncate">
                    {liveRide.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                    {liveRide.partner_vehicle_number ? ` · ${liveRide.partner_vehicle_number}` : ''}
                  </div>
                  <div className="text-[11px] text-zinc-600 font-mono truncate">
                    {liveRide.partner_phone || '—'} · {liveRide.partner_vehicle_name || liveRide.vehicle_category_name || ''}
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate">
                    {tr(lang, 'Passenger:', 'مسافر:')} {liveRide.passenger_name} ({liveRide.passenger_phone || '—'})
                  </div>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Bookings Table */}
      <div className="bg-white rounded-3xl border border-zinc-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase tracking-wider text-[10px]">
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
                filteredBookings.map((b) => {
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
                          <span className="font-mono font-bold text-[#0D0D10] text-xs">{b.id}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              b.booking_mode === 'go_now'
                                ? 'bg-amber-100 text-[#8F6400]'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {b.booking_mode === 'go_now'
                              ? tr(lang, 'INSTANT', 'فوری')
                              : tr(lang, 'MONTHLY', 'ماہانہ')}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            {trService(lang, b.service_type || '')} ·{' '}
                            {b.created_at ? new Date(b.created_at).toLocaleDateString() : ''}
                          </span>
                          {getInstantWindowInfo(b, lang, nowMs).active && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 font-bold text-[9px]">
                              {getInstantWindowInfo(b, lang, nowMs).label}
                            </span>
                          )}
                          {getScheduledWindowInfo(b, lang, nowMs).active && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[9px]">
                              {getScheduledWindowInfo(b, lang, nowMs).label}
                            </span>
                          )}
                          {isScheduledPendingExpired(b, nowMs) && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-bold text-[9px]">
                              {tr(lang, 'EXPIRED (24H)', 'مدت ختم (24h)')}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <div className="font-bold text-[#0D0D10]">{b.passenger_name}</div>
                        <div className="text-[11px] text-zinc-500 font-mono">{b.passenger_phone}</div>
                      </td>

                      <td className="px-4 py-4">
                        {b.partner_name || b.partner_id ? (
                          <div className="space-y-0.5">
                            <div className="font-bold text-zinc-900 flex items-center gap-1.5 flex-wrap">
                              <span>{b.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}</span>
                              {typeof b.partner_avg_rating === 'number' && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 font-mono">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                  {b.partner_avg_rating}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-600 font-mono">
                              {b.partner_phone || '—'}
                              {b.partner_operating_city ? ` · ${b.partner_operating_city}` : ''}
                            </div>
                            <div className="text-[11px] font-semibold text-[#8F6400]">
                              {b.partner_vehicle_name || b.vehicle_category_name || tr(lang, 'Assigned', 'مقرر شدہ')}
                              {b.partner_vehicle_number ? ` · ${b.partner_vehicle_number}` : ''}
                            </div>
                          </div>
                        ) : pendingApplicants > 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D4A017] hover:bg-[#EAB308] text-[#0D0D10] font-bold text-[11px] shadow-sm"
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
                          <MapPin className="w-3 h-3 text-[#D4A017] shrink-0" />
                          <span className="truncate">{b.pickup_address}</span>
                        </div>
                        <div className="text-zinc-400 text-[11px] truncate mt-0.5">
                          → {b.dropoff_address} ({b.distance_km} {tr(lang, 'km', 'کلومیٹر')})
                        </div>
                      </td>

                      <td className="px-4 py-4 text-right font-mono font-bold text-[#0D0D10] text-sm">
                        Rs. {Number(b.total_bill_pkr).toLocaleString()}
                        <div className="text-[10px] text-emerald-700 font-normal">
                          {tr(lang, 'Comm:', 'کمیشن:')} Rs. {Number(b.commission_pkr || 0).toLocaleString()}
                        </div>
                      </td>

                      <td className="px-4 py-4 text-center">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdatePayment(b, isPaid ? 'unpaid' : 'paid')}
                          className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase transition-colors ${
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
                          className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${getStatusBadge(
                            b.status
                          )}`}
                        >
                          {trBookingStatus(lang, b.status)}
                        </span>
                        {b.status === 'cancelled' && (b.cancellation_reason || b.cancelled_by_role || Number(b.cancellation_penalty_pkr || 0) > 0) && (
                          <div className="mt-1 space-y-0.5 text-[10px]">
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
                              <div className="text-zinc-500 max-w-[160px] mx-auto truncate" title={b.cancellation_reason}>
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[#0D0D10] font-bold text-[11px] transition-colors"
                            title={tr(lang, 'View & Print Executive Invoice', 'انوائس دیکھیں اور پرنٹ کریں')}
                          >
                            <FileText className="w-3 h-3 text-[#D4A017]" />
                            {tr(lang, 'Invoice', 'انوائس')}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadBookingPdf(b, 'admin', b.passenger_name)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D0D10] hover:bg-zinc-800 text-white font-bold text-[11px] transition-colors"
                            title={tr(lang, 'Download Stamped PDF Invoice', 'مہر شدہ پی ڈی ایف انوائس ڈاؤن لوڈ کریں')}
                          >
                            <Download className="w-3 h-3 text-[#D4A017]" />
                            PDF
                          </button>
                          {!['completed', 'cancelled'].includes(b.status) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleCancelBookingRow(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[11px] transition-colors disabled:opacity-50"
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
                                className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-extrabold text-[10px] disabled:opacity-50"
                              >
                                {tr(lang, 'Confirm', 'حذف')}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 rounded-lg bg-zinc-200 hover:bg-zinc-300 text-zinc-800 font-bold text-[10px]"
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Booking Details, Driver Applicants Approval & Fare Breakdown Modal */}
      {activeSelectedBooking && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-zinc-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="px-6 py-5 bg-[#0D0D10] text-white flex items-center justify-between shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase font-bold text-[#D4A017] tracking-widest">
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
                  <span className="text-[10px] uppercase font-bold text-zinc-400">{tr(lang, 'Passenger', 'مسافر')}</span>
                  <p className="font-bold text-[#0D0D10]">{activeSelectedBooking.passenger_name}</p>
                  <p className="font-mono text-zinc-600">{activeSelectedBooking.passenger_phone}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-zinc-400">{tr(lang, 'Assigned Pro Partner', 'مقرر شدہ پرو پارٹنر')}</span>
                  {activeSelectedBooking.partner_name || activeSelectedBooking.partner_id ? (
                    <div className="space-y-1 mt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-emerald-800 text-sm">
                          {activeSelectedBooking.partner_name || tr(lang, 'Assigned Captain', 'مقرر شدہ کیپٹن')}
                        </p>
                        {typeof activeSelectedBooking.partner_avg_rating === 'number' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-bold">
                            <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-600" />
                            {activeSelectedBooking.partner_avg_rating}
                          </span>
                        )}
                        {typeof activeSelectedBooking.partner_completed_trips === 'number' && (
                          <span className="text-[10px] text-zinc-500 font-mono">
                            ({activeSelectedBooking.partner_completed_trips} {tr(lang, 'trips', 'ٹرپس')})
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-zinc-700 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {activeSelectedBooking.partner_phone && (
                          <a href={`tel:${activeSelectedBooking.partner_phone}`} className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline">
                            <Phone className="w-3 h-3" />
                            {activeSelectedBooking.partner_phone}
                          </a>
                        )}
                        {activeSelectedBooking.partner_whatsapp &&
                          activeSelectedBooking.partner_whatsapp !== activeSelectedBooking.partner_phone && (
                            <span className="text-zinc-500">WA: {activeSelectedBooking.partner_whatsapp}</span>
                          )}
                      </p>
                      {(activeSelectedBooking.partner_vehicle_name || activeSelectedBooking.partner_vehicle_number) && (
                        <p className="font-semibold text-[#0D0D10] flex items-center gap-1">
                          <Car className="w-3.5 h-3.5 text-[#D4A017]" />
                          <span>
                            {activeSelectedBooking.partner_vehicle_name || activeSelectedBooking.vehicle_category_name || 'Vehicle'}
                            {activeSelectedBooking.partner_vehicle_number ? ` · ${activeSelectedBooking.partner_vehicle_number}` : ''}
                          </span>
                        </p>
                      )}
                      {(activeSelectedBooking.partner_operating_city || activeSelectedBooking.partner_email) && (
                        <p className="text-[11px] text-zinc-500 font-mono truncate">
                          {[activeSelectedBooking.partner_operating_city, activeSelectedBooking.partner_email].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {(activeSelectedBooking.partner_cnic || activeSelectedBooking.partner_licence) && (
                        <p className="text-[10px] text-zinc-500 font-mono">
                          {activeSelectedBooking.partner_cnic ? `CNIC: ${activeSelectedBooking.partner_cnic}` : ''}
                          {activeSelectedBooking.partner_cnic && activeSelectedBooking.partner_licence ? ' · ' : ''}
                          {activeSelectedBooking.partner_licence ? `Lic: ${activeSelectedBooking.partner_licence}` : ''}
                        </p>
                      )}
                    </div>
                  ) : (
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
                    <span className="text-[10px] uppercase font-bold text-zinc-400">{tr(lang, 'Pickup', 'پک اپ')}</span>
                    <p className="font-semibold text-zinc-800">{activeSelectedBooking.pickup_address}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-600 mt-1 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase font-bold text-zinc-400">{tr(lang, 'Dropoff', 'ڈراپ آف')}</span>
                    <p className="font-semibold text-zinc-800">{activeSelectedBooking.dropoff_address}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-200/80 text-[11px]">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-zinc-400 block">{tr(lang, 'Vehicle & Seats', 'گاڑی اور سیٹیں')}</span>
                    <strong className="text-zinc-800">{activeSelectedBooking.vehicle_category_name || 'Standard'} ({activeSelectedBooking.seats_requested || 1})</strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-zinc-400 block">{tr(lang, 'Distance', 'فاصلہ')}</span>
                    <strong className="font-mono text-zinc-800">{activeSelectedBooking.distance_km} km</strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-zinc-400 block">{tr(lang, 'Schedule / Time', 'تاریخ اور وقت')}</span>
                    <strong className="font-mono text-zinc-800">
                      {activeSelectedBooking.pickup_date || '—'} · {activeSelectedBooking.pickup_time || 'Immediate'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-zinc-400 block">{tr(lang, 'Trip Type / Window', 'نوعیت / مدت')}</span>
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
                  <div className="text-[11px] text-zinc-600 pt-1">
                    <span className="font-bold text-zinc-500">{tr(lang, 'Days:', 'دن:')}</span>{' '}
                    {activeSelectedBooking.schedule_days.join(', ')}
                  </div>
                )}
                {activeSelectedBooking.notes && (
                  <div className="text-[11px] text-zinc-600 italic bg-white px-2.5 py-1.5 rounded-lg border border-zinc-200">
                    {tr(lang, 'Passenger Note:', 'مسافر کی ہدایت:')} {activeSelectedBooking.notes}
                  </div>
                )}
                {(activeSelectedBooking.status === 'cancelled' ||
                  activeSelectedBooking.cancellation_reason ||
                  Number(activeSelectedBooking.cancellation_penalty_pkr || 0) > 0) && (
                  <div className="text-[11px] bg-red-50 border border-red-200 rounded-xl px-3 py-2 space-y-1 text-red-900">
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>
                        {tr(lang, 'Cancelled By:', 'منسوخ کرنے والا:')}{' '}
                        <span className="uppercase">{activeSelectedBooking.cancelled_by_role || 'user'}</span>
                      </span>
                      {Number(activeSelectedBooking.cancellation_penalty_pkr || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded bg-red-600 text-white font-mono text-[10px]">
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
                <div className="rounded-2xl border border-[#D4A017]/50 bg-[#FAF6EC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-[#B8860B]" />
                      <h4 className="font-display font-bold text-sm text-[#0D0D10]">
                        {tr(lang, 'Monthly App Escrow & Daily Payout (90% / 10%)', 'ماہانہ ایپ ایسکرو اور روزانہ تقسیم (90% / 10%)')}
                      </h4>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-mono text-[10px] font-bold text-[#8F6400]">
                      {tr(lang, 'App Fee:', 'ایپ کمیشن:')} {activeSelectedBooking.commission_pct ?? 10}%
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-[10px] text-zinc-500 block">{tr(lang, 'Held in Escrow', 'ایپ میں محفوظ')}</span>
                      <strong className="font-mono text-xs text-[#8F6400]">
                        Rs. {Number(activeSelectedBooking.escrow_balance_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-[10px] text-zinc-500 block">{tr(lang, 'Released to Driver', 'ڈرائیور والیٹ ادا شدہ')}</span>
                      <strong className="font-mono text-xs text-emerald-700">
                        Rs. {Number(activeSelectedBooking.escrow_released_pkr || 0).toLocaleString()}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-white border border-zinc-200 p-2">
                      <span className="text-[10px] text-zinc-500 block">{tr(lang, 'App Commission Earned', 'ایپ کمیشن وصول')}</span>
                      <strong className="font-mono text-xs text-sky-700">
                        Rs. {Number(activeSelectedBooking.escrow_commission_pkr || 0).toLocaleString()}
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
                      className="flex-1 min-w-[120px] px-3 py-2 rounded-xl border border-zinc-300 bg-white font-mono font-bold text-xs"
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
                      className="px-3.5 py-2 rounded-xl bg-[#0D0D10] text-[#F4C430] font-bold text-xs hover:bg-zinc-800 disabled:opacity-50"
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
                <div className="rounded-2xl border-2 border-[#D4A017]/50 bg-amber-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[#B8860B]" />
                      <h4 className="font-display font-bold text-sm text-[#0D0D10]">
                        {tr(lang, 'Driver Applications for Final Confirmation', 'حتمی منظوری کے لیے کیپٹن درخواستیں')}
                      </h4>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onReload()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-amber-300 bg-white text-[10px] font-bold text-zinc-700 hover:bg-amber-50"
                      >
                        <RefreshCw className="w-3 h-3 text-[#B8860B]" />
                        {tr(lang, 'Refresh', 'تازہ کریں')}
                      </button>
                      <span className="px-2 py-0.5 rounded-full bg-[#D4A017] text-[#0D0D10] font-mono font-bold text-[10px]">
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
                        return (
                          <div
                            key={app.id}
                            className={`rounded-2xl border p-3.5 bg-white space-y-2 ${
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
                                  <span className="font-display font-bold text-sm text-[#0D0D10]">
                                    {app.partner_name || app.partner_id}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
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
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-600 font-mono mt-1">
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="w-3 h-3 text-[#D4A017]" />
                                    {app.partner_phone || 'N/A'}
                                  </span>
                                  {app.partner_whatsapp && (
                                    <span>WA: {app.partner_whatsapp}</span>
                                  )}
                                  {app.partner_operating_city && (
                                    <span>{app.partner_operating_city}</span>
                                  )}
                                </div>
                              </div>

                              <div className="text-right font-mono">
                                <div className="text-xs font-bold text-[#0D0D10]">
                                  Rs. {Number(app.proposed_fare_pkr || activeSelectedBooking.total_bill_pkr).toLocaleString()}
                                </div>
                                <div className="text-[10px] text-zinc-500 inline-flex items-center gap-1">
                                  <Wallet className="w-3 h-3 text-emerald-700" />
                                  {tr(lang, 'Wallet:', 'والیٹ:')} Rs.{' '}
                                  {Number(app.wallet_balance_pkr ?? app.wallet_balance_snapshot_pkr ?? 0).toLocaleString()}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-600 pt-1 border-t border-zinc-100">
                              <span className="inline-flex items-center gap-1">
                                <Car className="w-3.5 h-3.5 text-zinc-400" />
                                <strong>{app.partner_vehicle_name || 'N/A'}</strong> ({app.partner_vehicle_number || '—'})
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
                                  <div className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{tr(lang, 'Passenger Preferred Captain', 'مسافر کا منتخب کردہ کیپٹن')}</span>
                                  </div>
                                )}
                                <p className="text-[11px] text-zinc-600 italic bg-zinc-50 px-2.5 py-1.5 rounded-lg">
                                  &ldquo;{app.note.replace(/\[PASSENGER_SELECTED\]/g, '').trim() || tr(lang, 'Preferred by passenger', 'مسافر نے منتخب کیا')}&rdquo;
                                </p>
                              </div>
                            )}

                            {app.status === 'pending' &&
                              !['completed', 'cancelled'].includes(activeSelectedBooking.status) && (
                                <div className="flex flex-wrap gap-2 pt-1">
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
                <div className="flex justify-between text-sm font-bold text-[#0D0D10] pt-2 border-t border-zinc-200">
                  <span>{tr(lang, 'Total Bill (PKR)', 'کل بل (روپے)')}</span>
                  <span className="font-mono text-[#D4A017] text-base">
                    Rs. {Number(activeSelectedBooking.total_bill_pkr).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 text-[11px]">
                  <span>
                    {tr(lang, 'Platform Commission', 'پلیٹ فارم کمیشن')} ({activeSelectedBooking.commission_pct ?? 15}%)
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    Rs. {Number(activeSelectedBooking.commission_pkr).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 text-[11px]">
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

              {/* Admin Override Trip Actions */}
              <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-200 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#8F6400]">
                  {tr(lang, 'Super Admin Trip Actions', 'سپر ایڈمن ٹرپ کارروائیاں')}
                </span>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await handleUpdateTripStatus(activeSelectedBooking, 'completed');
                      setSelectedBooking(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold"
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
                    className="px-3 py-1.5 rounded-xl border border-zinc-300 bg-white text-[#0D0D10] font-bold inline-flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#D4A017]" />{' '}
                    {tr(lang, 'View Invoice', 'انوائس دیکھیں')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadBookingPdf(activeSelectedBooking, 'admin', activeSelectedBooking.passenger_name)
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#0D0D10] text-white font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-[#D4A017]" />{' '}
                    {tr(lang, 'Download Stamped Invoice', 'مہر شدہ انوائس ڈاؤن لوڈ')}
                  </button>
                </div>
              </div>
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
