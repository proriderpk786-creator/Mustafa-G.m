import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  Route as RouteIcon,
  ShieldCheck,
  Star,
  Unlock,
  Users,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { tr, trDay, trService } from '../i18n/translations';
import type {
  DriverRoute,
  Language,
  MapPoint,
  PublicConfig,
  SeatGender,
  ServiceType,
} from '../types';
import { apiRequest } from '../utils/api';
import { triggerExternalUrl } from '../utils/bookingExpiry';
import { computeSeatFareMultiplier } from '../utils/fleetCategory';
import { SeatMapSelector } from './SeatMapSelector';

interface PassengerRouteBrowserModalProps {
  open: boolean;
  onClose: () => void;
  lang?: Language;
  config?: PublicConfig | null;
  pickup: MapPoint | null;
  dropoff: MapPoint | null;
  serviceType: ServiceType;
  packageDays: number;
  isRoundTrip: boolean;
  isAuthenticated?: boolean;
  onRequireAuth?: () => void;
  onSeatBooked?: (result: {
    bookingId: string;
    invoiceNumber: string;
    seatBooking: any;
  }) => Promise<void> | void;
  onGoToBookings?: () => void;
}

interface SeatConfirmationReceipt {
  bookingId: string;
  invoiceNumber: string;
  seatBooking: {
    id: string;
    route_id: string;
    booking_id: string;
    seat_numbers: number[];
    passenger_gender: SeatGender;
    matched_pickup_stop: string;
    matched_dropoff_stop: string;
    pickup_eta: string;
    dropoff_eta: string;
    segment_distance_km: number;
    total_fare_pkr: number;
    upfront_pct: number;
    company_paid_pkr: number;
    driver_remaining_pkr: number;
    payment_plan: 'company_10pct' | 'full_wallet';
    payment_method: string;
    payment_ref: string;
    partner_name: string;
    partner_phone: string;
    partner_whatsapp: string;
    vehicle_name: string;
    vehicle_number: string;
  };
}

export const PassengerRouteBrowserModal: React.FC<PassengerRouteBrowserModalProps> = ({
  open,
  onClose,
  lang = 'en',
  config = null,
  pickup,
  dropoff,
  serviceType,
  packageDays,
  isRoundTrip,
  isAuthenticated = true,
  onRequireAuth,
  onSeatBooked,
  onGoToBookings,
}) => {
  const toast = useToast();
  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [matchCorridorOnly, setMatchCorridorOnly] = useState<boolean>(Boolean(pickup && dropoff));
  const [activeService, setActiveService] = useState<'pick_and_drop' | 'ride_sharing' | 'fuel_sharing'>(
    serviceType === 'ride_sharing' || serviceType === 'fuel_sharing' ? serviceType : 'pick_and_drop'
  );
  const [expandedStopsId, setExpandedStopsId] = useState<string | null>(null);

  // Selected Route for Seat Booking & Company Fee Payment
  const [selectedRoute, setSelectedRoute] = useState<DriverRoute | null>(null);
  const [passengerGender, setPassengerGender] = useState<SeatGender>('gents');
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [paymentPlan, setPaymentPlan] = useState<'company_10pct' | 'full_wallet'>('company_10pct');
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'jazzcash' | 'easypaisa' | 'bank_transfer'>('wallet');
  const [tidRef, setTidRef] = useState('');
  const [walletBalancePkr, setWalletBalancePkr] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SeatConfirmationReceipt | null>(null);

  useEffect(() => {
    if (serviceType === 'ride_sharing' || serviceType === 'fuel_sharing' || serviceType === 'pick_and_drop') {
      setActiveService(serviceType);
    }
  }, [serviceType]);

  useEffect(() => {
    setMatchCorridorOnly(Boolean(pickup && dropoff));
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  const loadWalletBalance = useCallback(async () => {
    if (!isAuthenticated) {
      setWalletBalancePkr(0);
      return;
    }
    try {
      const w = await apiRequest<{ availableBalancePkr?: number }>('/api/passenger/wallet', {
        role: 'passenger',
      });
      setWalletBalancePkr(Number(w?.availableBalancePkr || 0));
    } catch {
      setWalletBalancePkr(null);
    }
  }, [isAuthenticated]);

  const loadMatchingRoutes = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('serviceType', activeService);
      params.set('packageDays', String(packageDays || 22));
      params.set('isRoundTrip', isRoundTrip ? '1' : '0');
      params.set('seatsRequested', '1');
      if (matchCorridorOnly && pickup && dropoff) {
        params.set('pickupLat', String(pickup.lat));
        params.set('pickupLng', String(pickup.lng));
        params.set('dropoffLat', String(dropoff.lat));
        params.set('dropoffLng', String(dropoff.lng));
      }
      const data = await apiRequest<{ routes: DriverRoute[] }>(`/api/routes/search?${params.toString()}`);
      setRoutes(Array.isArray(data?.routes) ? data.routes : []);
    } catch {
      setRoutes([]);
    } finally {
      setLoading(false);
    }
  }, [open, activeService, packageDays, isRoundTrip, matchCorridorOnly, pickup, dropoff]);

  useEffect(() => {
    if (!open) return;
    void loadMatchingRoutes();
    void loadWalletBalance();
  }, [open, loadMatchingRoutes, loadWalletBalance]);

  const dynamicPricing = useMemo(() => {
    if (!selectedRoute) return null;
    const baseFare = Number(selectedRoute.auto_fare_pkr || 15000);
    const count = Math.max(1, selectedSeats.length || 1);
    const mult = computeSeatFareMultiplier(count).multiplier;
    const totalFarePkr = Math.round(baseFare * mult);
    const upfront10PctPkr = Math.round(totalFarePkr * 0.1);
    const companyPayablePkr = paymentPlan === 'full_wallet' ? totalFarePkr : upfront10PctPkr;
    const driverRemainingPkr = Math.max(0, totalFarePkr - companyPayablePkr);
    return {
      totalFarePkr,
      upfront10PctPkr,
      companyPayablePkr,
      driverRemainingPkr,
    };
  }, [selectedRoute, selectedSeats.length, paymentPlan]);

  const handleConfirmBookSeat = async () => {
    if (!selectedRoute) return;
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    if (selectedSeats.length === 0) {
      toast.warning(tr(lang, 'Please select at least 1 available seat on the vehicle.', 'کم از کم 1 خالی سیٹ منتخب کریں۔'));
      return;
    }
    if (paymentPlan === 'full_wallet' && paymentMethod !== 'wallet') {
      setPaymentMethod('wallet');
    }
    if (paymentMethod !== 'wallet' && tidRef.trim().length < 4) {
      toast.warning(
        tr(
          lang,
          'Please enter your Payment Transaction ID (TID) after paying the 10% company fee.',
          '10% کمپنی فیس ادا کرنے کے بعد ٹرانزیکشن آئی ڈی (TID) درج کریں۔'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<SeatConfirmationReceipt>(
        `/api/passenger/routes/${selectedRoute.id}/book-seat`,
        {
          method: 'POST',
          role: 'passenger',
          body: {
            seatNumbers: selectedSeats,
            passengerGender,
            paymentPlan,
            paymentMethod: paymentPlan === 'full_wallet' ? 'wallet' : paymentMethod,
            tidRef: tidRef.trim(),
            serviceType: activeService,
            packageDays: packageDays || selectedRoute.package_days || 22,
            isRoundTrip,
            pickupAddress: pickup?.label || selectedRoute.matched_pickup_stop || selectedRoute.start_address,
            pickupLat: pickup?.lat ?? selectedRoute.start_lat,
            pickupLng: pickup?.lng ?? selectedRoute.start_lng,
            dropoffAddress: dropoff?.label || selectedRoute.matched_dropoff_stop || selectedRoute.end_address,
            dropoffLat: dropoff?.lat ?? selectedRoute.end_lat,
            dropoffLng: dropoff?.lng ?? selectedRoute.end_lng,
          },
        }
      );

      setReceipt(res);
      toast.success(
        tr(
          lang,
          `Seat #${selectedSeats.join(', ')} confirmed! Driver contact is now unlocked.`,
          `سیٹ #${selectedSeats.join(', ')} کنفرم ہو گئی! ڈرائیور کا رابطہ نمبر ان لاک ہو گیا ہے۔`
        )
      );
      await loadMatchingRoutes();
      await loadWalletBalance();
      await onSeatBooked?.(res);
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not complete seat booking.', 'سیٹ بکنگ مکمل نہیں ہو سکی۔'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const companyAccountNumber = config?.supportWhatsapp || '03125007782';

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[88dvh] rounded-3xl border border-[#D4A017]/60 bg-white text-[#0D0D10] shadow-2xl flex flex-col overflow-hidden">
        {/* Compact Modal Header */}
        <div className="px-4 py-3.5 bg-[#0D0D10] text-white border-b border-[#D4A017]/40 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedRoute && !receipt ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedRoute(null);
                  setSelectedSeats([]);
                }}
                className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-[#F4C430] flex items-center justify-center shrink-0"
                aria-label="Back to routes"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F4C430] to-[#B8860B] text-[#0D0D10] flex items-center justify-center shrink-0">
                <RouteIcon className="w-4 h-4" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-black text-[#F4C430] truncate">
                {receipt
                  ? tr(lang, 'Seat Confirmed & Driver Unlocked!', 'سیٹ کنفرم اور ڈرائیور نمبر ان لاک!')
                  : selectedRoute
                  ? tr(lang, 'Select Seat & Pay Company Fee', 'سیٹ منتخب کریں اور کمپنی فیس ادا کریں')
                  : tr(lang, 'Registered Driver Routes & Live Seats', 'ڈرائیور روٹس اور خالی سیٹیں')}
              </h2>
              <p className="text-[11px] text-zinc-300 truncate">
                {pickup && dropoff
                  ? `${pickup.label.split(',')[0]} → ${dropoff.label.split(',')[0]}`
                  : tr(lang, 'Sorted by morning departure timings · Auto Map Fare', 'صبح روانگی کے اوقات کے مطابق · آٹو میپ کرایہ')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedRoute(null);
              setReceipt(null);
              setSelectedSeats([]);
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4 bg-[#FAF7F2]">
          {/* RECEIPT VIEW AFTER PAYMENT */}
          {receipt ? (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-emerald-500 bg-white p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-700 font-black text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{tr(lang, 'Seat Reserved Successfully!', 'سیٹ کامیابی سے بک ہو گئی!')}</span>
                  </div>
                  <span className="font-mono text-xs font-extrabold text-[#B8860B]">
                    {receipt.bookingId}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[#FAF7F2] border border-[#E5DECD] p-2.5">
                    <span className="text-[10px] font-bold text-zinc-500 uppercase">
                      {tr(lang, 'Seats Booked', 'بک شدہ سیٹیں')}
                    </span>
                    <div className="mt-1 flex items-center gap-1.5 font-extrabold">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] ${
                          receipt.seatBooking.passenger_gender === 'ladies'
                            ? 'bg-pink-100 text-pink-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        #{(receipt.seatBooking.seat_numbers || []).join(', ')} ·{' '}
                        {receipt.seatBooking.passenger_gender === 'ladies'
                          ? tr(lang, 'Ladies Pink ✓', 'خواتین پنک ✓')
                          : tr(lang, 'Gents Blue ✓', 'مرد بلو ✓')}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF7F2] border border-[#E5DECD] p-2.5">
                    <span className="text-[10px] font-bold text-zinc-500 uppercase">
                      {tr(lang, 'Company Paid', 'کمپنی کو ادا')}
                    </span>
                    <div className="mt-1 font-mono font-black text-emerald-700">
                      Rs. {Number(receipt.seatBooking.company_paid_pkr || 0).toLocaleString()} ({receipt.seatBooking.upfront_pct}%)
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FAF7F2] border border-[#E5DECD] p-3 space-y-1 text-xs">
                  <p className="font-bold">
                    <span className="text-emerald-700">{receipt.seatBooking.pickup_eta}</span> ·{' '}
                    {receipt.seatBooking.matched_pickup_stop}
                  </p>
                  <p className="font-bold">
                    <span className="text-rose-700">{receipt.seatBooking.dropoff_eta}</span> ·{' '}
                    {receipt.seatBooking.matched_dropoff_stop}
                  </p>
                  {receipt.seatBooking.driver_remaining_pkr > 0 && (
                    <p className="text-[11px] font-semibold text-amber-800 pt-1">
                      {tr(
                        lang,
                        `Remaining payable directly to driver: Rs. ${receipt.seatBooking.driver_remaining_pkr.toLocaleString()}`,
                        `بقیہ رقم براہ راست ڈرائیور کو ادا کریں: Rs. ${receipt.seatBooking.driver_remaining_pkr.toLocaleString()}`
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* UNLOCKED DRIVER CONTACT CARD */}
              <div className="rounded-2xl border-2 border-[#D4A017] bg-[#0D0D10] text-white p-4 space-y-3 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#F4C430] text-xs font-black uppercase">
                    <Unlock className="w-4 h-4" />
                    <span>{tr(lang, 'Driver Contact Unlocked', 'ڈرائیور کا رابطہ نمبر ان لاک ہو گیا')}</span>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-300">
                    {receipt.seatBooking.vehicle_number || receipt.seatBooking.vehicle_name}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-base font-black text-white">{receipt.seatBooking.partner_name}</div>
                    <div className="text-xs text-zinc-300">{receipt.seatBooking.vehicle_name}</div>
                    <div className="font-mono text-sm font-bold text-[#F4C430] mt-0.5">
                      {receipt.seatBooking.partner_phone}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {receipt.seatBooking.partner_phone && (
                      <a
                        href={`tel:${receipt.seatBooking.partner_phone}`}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Call Driver', 'کال کریں')}</span>
                      </a>
                    )}
                    {receipt.seatBooking.partner_whatsapp && (
                      <button
                        type="button"
                        onClick={() => {
                          const waDigits = String(receipt.seatBooking.partner_whatsapp || '').replace(/\D+/g, '');
                          const intl = waDigits.startsWith('0') ? `92${waDigits.slice(1)}` : waDigits;
                          triggerExternalUrl(
                            `https://wa.me/${intl}?text=${encodeURIComponent(
                              `Assalam-o-Alaikum Captain ${receipt.seatBooking.partner_name}, I booked Seat #${(receipt.seatBooking.seat_numbers || []).join(', ')} on PRO RIDER (${receipt.bookingId}).`
                            )}`
                          );
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#F4C430] text-[#0D0D10] text-xs font-black flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setSelectedRoute(null);
                    onClose();
                    onGoToBookings?.();
                  }}
                  className="py-3 rounded-xl bg-[#0D0D10] text-[#F4C430] border border-[#D4A017] text-xs font-black"
                >
                  {tr(lang, 'Open My Rides', 'میری رائیڈز دیکھیں')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setSelectedRoute(null);
                    onClose();
                  }}
                  className="py-3 rounded-xl bg-white border border-zinc-300 text-[#0D0D10] text-xs font-bold"
                >
                  {tr(lang, 'Done', 'مکمل')}
                </button>
              </div>
            </div>
          ) : selectedRoute && dynamicPricing ? (
            /* STEP 2 INSIDE MODAL: SEAT MAP + 10% COMPANY / 100% WALLET PAYMENT */
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="rounded-2xl bg-white border border-[#D4A017]/50 p-3.5 space-y-2 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-black text-[#B8860B]">
                      {selectedRoute.leave_home_time} → {selectedRoute.end_arrival_time}
                      {selectedRoute.is_round_trip && ` · ${tr(lang, 'Return', 'واپسی')} ${selectedRoute.return_departure_time}`}
                    </div>
                    <h3 className="font-display text-sm sm:text-base font-black text-[#0D0D10] truncate">
                      {selectedRoute.partner_name} · {selectedRoute.vehicle_name}
                    </h3>
                    <p className="text-[11px] text-zinc-600 truncate">
                      {selectedRoute.matched_pickup_stop || selectedRoute.start_address} ({selectedRoute.matched_pickup_eta || selectedRoute.leave_home_time})
                      {' → '}
                      {selectedRoute.matched_dropoff_stop || selectedRoute.end_address} ({selectedRoute.matched_dropoff_eta || selectedRoute.end_arrival_time})
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[10px] font-bold text-zinc-500">
                      {tr(lang, 'Auto Map Fare', 'میپ کرایہ')}
                    </span>
                    <span className="font-mono text-base font-black text-[#0D0D10]">
                      Rs. {dynamicPricing.totalFarePkr.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Interactive Pink/Blue Seat Map */}
              <SeatMapSelector
                seats={selectedRoute.seats}
                totalSeats={selectedRoute.total_seats}
                lang={lang}
                mode="passenger"
                selectedSeats={selectedSeats}
                onChangeSelectedSeats={setSelectedSeats}
                passengerGender={passengerGender}
                onChangePassengerGender={setPassengerGender}
              />

              {/* Company Payment Schedule (10% Upfront vs 100% Wallet) */}
              <div className="rounded-2xl border border-[#D4A017]/60 bg-white p-3.5 sm:p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-sm font-black text-[#0D0D10] flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-[#D4A017]" />
                    {tr(lang, 'Pay Company to Lock Seat & Unlock Contact', 'سیٹ اور نمبر ان لاک کرنے کے لیے کمپنی کو ادائیگی کریں')}
                  </h4>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md">
                    <Lock className="w-3 h-3" />
                    {tr(lang, 'Contact Locked Until Paid', 'ادائیگی تک نمبر خفیہ ہے')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentPlan('company_10pct')}
                    className={`p-3 rounded-xl border-2 text-start transition-all ${
                      paymentPlan === 'company_10pct'
                        ? 'border-[#D4A017] bg-[#FFF8E1] shadow-xs'
                        : 'border-[#E5DECD] bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-[#0D0D10]">
                        {tr(lang, '10% Company Fee Now', 'ابھی 10% کمپنی فیس')}
                      </span>
                      <span className="font-mono text-xs font-black text-[#B8860B]">
                        Rs. {dynamicPricing.upfront10PctPkr.toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-600 mt-1">
                      {tr(
                        lang,
                        `Pay 10% now; remaining Rs. ${(dynamicPricing.totalFarePkr - dynamicPricing.upfront10PctPkr).toLocaleString()} (90%) direct to driver.`,
                        `ابھی 10% ادا کریں؛ بقیہ 90% (Rs. ${(dynamicPricing.totalFarePkr - dynamicPricing.upfront10PctPkr).toLocaleString()}) ڈرائیور کو دیں۔`
                      )}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentPlan('full_wallet');
                      setPaymentMethod('wallet');
                    }}
                    className={`p-3 rounded-xl border-2 text-start transition-all ${
                      paymentPlan === 'full_wallet'
                        ? 'border-[#0D0D10] bg-[#0D0D10] text-white shadow-xs'
                        : 'border-[#E5DECD] bg-[#FAF7F2] text-[#0D0D10]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-black ${paymentPlan === 'full_wallet' ? 'text-[#F4C430]' : 'text-[#0D0D10]'}`}>
                        {tr(lang, '100% Full Wallet Escrow', '100% مکمل والیٹ ادائیگی')}
                      </span>
                      <span className={`font-mono text-xs font-black ${paymentPlan === 'full_wallet' ? 'text-white' : 'text-emerald-700'}`}>
                        Rs. {dynamicPricing.totalFarePkr.toLocaleString()}
                      </span>
                    </div>
                    <p className={`text-[11px] mt-1 ${paymentPlan === 'full_wallet' ? 'text-zinc-300' : 'text-zinc-600'}`}>
                      {tr(
                        lang,
                        'Pay full package from your PRO RIDER Wallet. Rs. 0 cash needed for driver.',
                        'پورا کرایہ والیٹ سے ادا کریں، ڈرائیور کو الگ رقم دینے کی ضرورت نہیں۔'
                      )}
                    </p>
                  </button>
                </div>

                {/* Payment Method Selector */}
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-zinc-700">
                      {tr(lang, 'Payment Method:', 'ادائیگی کا طریقہ:')}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#8C6504] flex items-center gap-1">
                      <WalletIcon className="w-3.5 h-3.5" />
                      {tr(lang, 'Wallet Balance:', 'والیٹ بیلنس:')} Rs.{' '}
                      {walletBalancePkr !== null ? walletBalancePkr.toLocaleString() : '...'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'wallet', label: tr(lang, 'Wallet', 'والیٹ') },
                        { id: 'jazzcash', label: 'JazzCash' },
                        { id: 'easypaisa', label: 'EasyPaisa' },
                        { id: 'bank_transfer', label: tr(lang, 'Bank', 'بینک') },
                      ] as const
                    ).map((m) => {
                      const disabled = paymentPlan === 'full_wallet' && m.id !== 'wallet';
                      const active = paymentMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => setPaymentMethod(m.id)}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-extrabold transition-all disabled:opacity-40 ${
                            active
                              ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                              : 'bg-[#FAF7F2] border-[#E5DECD] text-[#0D0D10]'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod !== 'wallet' && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2 text-xs">
                      <p className="font-bold text-amber-950">
                        {tr(
                          lang,
                          `Send Rs. ${dynamicPricing.companyPayablePkr.toLocaleString()} to PRO RIDER Company Account (${companyAccountNumber}) and enter TID below:`,
                          `کمپنی اکاؤنٹ (${companyAccountNumber}) پر Rs. ${dynamicPricing.companyPayablePkr.toLocaleString()} بھیج کر نیچے TID لکھیں:`
                        )}
                      </p>
                      <input
                        type="text"
                        value={tidRef}
                        onChange={(e) => setTidRef(e.target.value)}
                        placeholder={tr(lang, 'Enter Transaction ID (e.g. TID-849201)', 'ٹرانزیکشن آئی ڈی (TID) لکھیں...')}
                        className="w-full h-10 px-3 rounded-xl border border-amber-400 bg-white font-mono text-xs font-bold text-[#0D0D10] outline-none"
                      />
                    </div>
                  )}

                  {paymentMethod === 'wallet' &&
                    walletBalancePkr !== null &&
                    walletBalancePkr < dynamicPricing.companyPayablePkr && (
                      <p className="text-[11px] font-bold text-rose-600">
                        {tr(
                          lang,
                          `Wallet balance is lower than Rs. ${dynamicPricing.companyPayablePkr.toLocaleString()}. Top up your Wallet or switch to JazzCash / EasyPaisa / Bank for the 10% fee.`,
                          `والیٹ بیلنس کم ہے۔ والیٹ ری چارج کریں یا 10% فیس کے لیے JazzCash / EasyPaisa / Bank منتخب کریں۔`
                        )}
                      </p>
                    )}
                </div>

                <button
                  type="button"
                  disabled={submitting || selectedSeats.length === 0}
                  onClick={() => void handleConfirmBookSeat()}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] text-sm font-black shadow-md flex items-center justify-center gap-2 hover:brightness-105 disabled:opacity-55"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                  <span>
                    {selectedSeats.length === 0
                      ? tr(lang, 'Select an Available Seat Above', 'اوپر سے خالی سیٹ منتخب کریں')
                      : tr(
                          lang,
                          `Pay Rs. ${dynamicPricing.companyPayablePkr.toLocaleString()} & Unlock Seat #${selectedSeats.join(', ')}`,
                          `Rs. ${dynamicPricing.companyPayablePkr.toLocaleString()} ادا کر کے سیٹ #${selectedSeats.join(', ')} اور نمبر ان لاک کریں`
                        )}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            /* STEP 1 INSIDE MODAL: ROUTE LIST SORTED BY TIME */
            <div className="space-y-3">
              {/* Filter Bar */}
              <div className="rounded-2xl bg-white border border-[#E5DECD] p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(['pick_and_drop', 'ride_sharing', 'fuel_sharing'] as const).map((svc) => (
                    <button
                      key={svc}
                      type="button"
                      onClick={() => setActiveService(svc)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        activeService === svc
                          ? 'bg-[#0D0D10] border-[#D4A017] text-[#F4C430]'
                          : 'bg-[#FAF7F2] border-[#E5DECD] text-zinc-700'
                      }`}
                    >
                      {trService(lang, svc)}
                    </button>
                  ))}
                </div>

                {pickup && dropoff && (
                  <button
                    type="button"
                    onClick={() => setMatchCorridorOnly((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border ${
                      matchCorridorOnly
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                        : 'bg-zinc-100 border-zinc-300 text-zinc-700'
                    }`}
                  >
                    {matchCorridorOnly
                      ? tr(lang, 'Matched to My Corridor', 'میرے روٹ کے مطابق')
                      : tr(lang, 'Showing All City Routes', 'شہر کے تمام روٹس')}
                  </button>
                )}
              </div>

              {loading ? (
                <div className="p-8 rounded-2xl bg-white border border-[#E5DECD] flex items-center justify-center gap-2 text-xs font-bold text-zinc-600">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4A017]" />
                  <span>{tr(lang, 'Finding drivers & calculating map fares...', 'ڈرائیورز کے روٹس اور کرایہ تلاش کیا جا رہا ہے...')}</span>
                </div>
              ) : routes.length === 0 ? (
                <div className="p-7 rounded-2xl bg-white border border-dashed border-[#D4A017]/50 text-center space-y-2.5">
                  <MapPin className="w-8 h-8 text-[#D4A017] mx-auto" />
                  <p className="text-sm font-extrabold text-[#0D0D10]">
                    {matchCorridorOnly
                      ? tr(lang, 'No registered driver routes matched this exact corridor yet.', 'ابھی اس روٹ پر کوئی رجسٹرڈ ڈرائیور نہیں ملا۔')
                      : tr(lang, 'No active registered driver routes yet.', 'ابھی کوئی فعال ڈرائیور روٹ رجسٹر نہیں ہے۔')}
                  </p>
                  {matchCorridorOnly && (
                    <button
                      type="button"
                      onClick={() => setMatchCorridorOnly(false)}
                      className="px-4 py-2 rounded-xl bg-[#0D0D10] text-[#F4C430] text-xs font-extrabold"
                    >
                      {tr(lang, 'Browse All City Routes Instead', 'شہر کے تمام دستیاب روٹس دیکھیں')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {routes.map((rt) => {
                    const seatsList = Array.isArray(rt.seats) ? rt.seats : [];
                    const availCount = seatsList.filter((s) => s.status === 'available').length;
                    const ladiesCount = seatsList.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
                    const gentsCount = seatsList.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
                    const stopsOpen = expandedStopsId === rt.id;

                    return (
                      <div
                        key={rt.id}
                        className="rounded-2xl border border-[#D4A017]/50 bg-white p-3.5 sm:p-4 space-y-3 shadow-xs"
                      >
                        {/* Top Time + Price Row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-[#0D0D10] text-[#F4C430] font-mono text-[11px] font-black">
                                <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />
                                {rt.leave_home_time} → {rt.end_arrival_time}
                              </span>
                              {rt.is_round_trip && (
                                <span className="px-2 py-0.5 rounded-md bg-[#FAF7F2] border border-[#E5DECD] font-mono text-[10.5px] font-bold text-zinc-700">
                                  {tr(lang, 'Return', 'واپسی')}: {rt.return_departure_time}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="font-display text-sm sm:text-base font-black text-[#0D0D10]">
                                {rt.partner_name}
                              </span>
                              {rt.partner_verification_status === 'approved' && (
                                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                              {rt.partner_rating && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#B8860B]">
                                  <Star className="w-3 h-3 fill-[#F4C430] text-[#F4C430]" />
                                  {Number(rt.partner_rating).toFixed(1)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-600 font-semibold">
                              {rt.vehicle_name || 'Verified Car'}
                              {rt.vehicle_number ? ` · ${rt.vehicle_number}` : ''} ·{' '}
                              <span className="inline-flex items-center gap-1 text-amber-800">
                                <Lock className="w-2.5 h-2.5" />
                                {tr(lang, 'Phone unlocks on booking', 'فون بکنگ پر کھلے گا')}
                              </span>
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono text-base sm:text-lg font-black text-[#0D0D10]">
                              Rs. {Number(rt.auto_fare_pkr || 0).toLocaleString()}
                            </div>
                            <div className="text-[10.5px] font-bold text-emerald-700">
                              {tr(lang, '10% Company:', '10% کمپنی:')} Rs.{' '}
                              {Number(rt.deposit_10pct_pkr || 0).toLocaleString()}
                            </div>
                          </div>
                        </div>

                        {/* Matched Stops & Route Corridor */}
                        <div className="rounded-xl bg-[#FAF7F2] border border-[#E5DECD] p-2.5 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-emerald-900 truncate">
                              A: {rt.matched_pickup_stop || rt.start_address}
                            </span>
                            <span className="font-mono font-bold text-emerald-700 shrink-0">
                              {rt.matched_pickup_eta || rt.pickup_first_time || rt.leave_home_time}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-rose-900 truncate">
                              B: {rt.matched_dropoff_stop || rt.end_address}
                            </span>
                            <span className="font-mono font-bold text-rose-700 shrink-0">
                              {rt.matched_dropoff_eta || rt.end_arrival_time}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10.5px] text-zinc-600">
                            <span className="flex items-center gap-1">
                              <CalendarDays className="w-3 h-3 text-[#D4A017]" />
                              {rt.schedule_days.map((d) => trDay(lang, d)).join(', ')}
                            </span>
                            {rt.stops && rt.stops.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedStopsId(stopsOpen ? null : rt.id)}
                                className="font-bold text-[#B8860B] flex items-center gap-0.5 hover:underline"
                              >
                                <span>
                                  {stopsOpen
                                    ? tr(lang, 'Hide Stops', 'اسٹاپس چھپائیں')
                                    : tr(lang, `View ${rt.stops.length} Stops & ETAs`, `${rt.stops.length} اسٹاپس اور وقت دیکھیں`)}
                                </span>
                                {stopsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            )}
                          </div>

                          {stopsOpen && rt.stops && rt.stops.length > 0 && (
                            <div className="pt-2 mt-1 border-t border-[#E5DECD] space-y-1">
                              {rt.stops.map((st, idx) => (
                                <div key={st.id} className="flex items-center justify-between text-[11px]">
                                  <span className="truncate font-semibold">
                                    {idx + 1}. {st.address}
                                  </span>
                                  <span className="font-mono text-zinc-600 shrink-0">
                                    {st.eta_time} ({st.km_from_start} km)
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Seat Status Badges + Action Button */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-400 text-emerald-800">
                              <Users className="w-3 h-3 inline mr-1 -mt-0.5" />
                              {availCount} {tr(lang, 'Available', 'خالی')}
                            </span>
                            {ladiesCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-pink-100 border border-pink-300 text-pink-900">
                                {ladiesCount} {tr(lang, 'Ladies ✓', 'خواتین ✓')}
                              </span>
                            )}
                            {gentsCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-blue-100 border border-blue-300 text-blue-900">
                                {gentsCount} {tr(lang, 'Gents ✓', 'مرد ✓')}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={availCount === 0}
                            onClick={() => {
                              setSelectedRoute(rt);
                              setSelectedSeats([]);
                              setReceipt(null);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F4C430] to-[#D4A017] text-[#0D0D10] text-xs font-black flex items-center gap-1.5 shadow-xs hover:brightness-105 disabled:opacity-50"
                          >
                            <span>
                              {availCount === 0
                                ? tr(lang, 'Vehicle Full', 'تمام سیٹیں فل ہیں')
                                : tr(lang, 'Select Seat & Book', 'سیٹ منتخب کریں اور بک کریں')}
                            </span>
                            {availCount > 0 && (
                              <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
