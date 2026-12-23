import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  BatteryCharging,
  Bookmark,
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  Cigarette,
  CigaretteOff,
  Clock,
  CreditCard,
  ExternalLink,
  Headphones,
  HeartHandshake,
  Luggage,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Minus,
  Music,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Share2,
  ShieldCheck,
  Snowflake,
  Star,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { auth, db } from '../firebase';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatVehicleLabel, tr, trService } from '../i18n/translations';
import type {
  DriverRoute,
  DriverRouteSeat,
  FleetCategory,
  Language,
  RouteResult,
  SeatGender,
  ServiceType,
} from '../types';
import {
  extractShortAreaName,
  formatShortcutDaysRange,
  getGoogleMapsRouteUrl,
  triggerExternalUrl,
} from '../utils/bookingExpiry';
import { normalizeFleetCategoryId } from '../utils/fleetCategory';
import { normalizeSeatGrid } from './SeatMapSelector';
import { StreetMap } from './StreetMap';

// ---------------------------------------------------------------------------
// Helpers shared between Driver Route Cards and Route Details
// ---------------------------------------------------------------------------

export function formatFullDaysRange(days: string[] | undefined, lang: Language = 'en'): string {
  const list = Array.isArray(days) ? days : [];
  if (list.length === 0) return tr(lang, 'Monday to Friday', 'پیر تا جمعہ');
  const set = new Set(list);
  if (list.length === 7) return tr(lang, 'All 7 Days', 'ہفتے کے ساتوں دن');
  if (list.length === 5 && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].every((d) => set.has(d))) {
    return tr(lang, 'Monday to Friday', 'پیر تا جمعہ');
  }
  if (list.length === 6 && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].every((d) => set.has(d))) {
    return tr(lang, 'Monday to Saturday', 'پیر تا ہفتہ');
  }
  return formatShortcutDaysRange(list, lang);
}

export function formatShortDaysArrow(days: string[] | undefined): string {
  const list = Array.isArray(days) ? days : [];
  if (list.length === 0) return 'MON → FRI';
  const set = new Set(list);
  if (list.length === 7) return 'MON → SUN';
  if (list.length === 5 && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].every((d) => set.has(d))) {
    return 'MON → FRI';
  }
  if (list.length === 6 && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].every((d) => set.has(d))) {
    return 'MON → SAT';
  }
  if (list.length === 1) return list[0].toUpperCase();
  return `${list[0].toUpperCase()} → ${list[list.length - 1].toUpperCase()}`;
}

export function getRouteNormalPerKmRate(
  route: DriverRoute,
  serviceType: ServiceType = 'pick_and_drop'
): number {
  const cat = `${route.vehicle_category_id || ''} ${route.vehicle_name || ''}`.toLowerCase();
  if (cat.includes('bike')) return 12;
  if (cat.includes('rickshaw')) return 16;
  if (cat.includes('coaster')) return serviceType === 'pick_and_drop' ? 17.25 : serviceType === 'ride_sharing' ? 15 : 13.5;
  if (cat.includes('van-15')) return serviceType === 'pick_and_drop' ? 20.5 : serviceType === 'ride_sharing' ? 17.5 : 15.5;
  if (cat.includes('van-12')) return serviceType === 'pick_and_drop' ? 21.25 : serviceType === 'ride_sharing' ? 18 : 16;
  if (cat.includes('van')) return serviceType === 'pick_and_drop' ? 22.5 : serviceType === 'ride_sharing' ? 19 : 17;
  if (cat.includes('luxury')) return serviceType === 'pick_and_drop' ? 38 : serviceType === 'ride_sharing' ? 30 : 25;
  if (cat.includes('premium')) return serviceType === 'pick_and_drop' ? 34 : serviceType === 'ride_sharing' ? 27 : 23;
  if (cat.includes('suv')) return serviceType === 'pick_and_drop' ? 30 : serviceType === 'ride_sharing' ? 24 : 20;
  if (cat.includes('sedan')) return serviceType === 'pick_and_drop' ? 28 : serviceType === 'ride_sharing' ? 22 : 19;
  if (cat.includes('comfort-plus') || cat.includes('comfort plus')) {
    return serviceType === 'pick_and_drop' ? 27 : serviceType === 'ride_sharing' ? 22 : 19;
  }
  if (cat.includes('comfort')) return serviceType === 'pick_and_drop' ? 26 : serviceType === 'ride_sharing' ? 21 : 18.5;
  // Default Economy — exact match with normal passenger shared-seat fare
  return serviceType === 'pick_and_drop' ? 25 : serviceType === 'ride_sharing' ? 20 : 18;
}

export function getRouteEstimatedPerRideFare(
  route: DriverRoute,
  serviceType?: ServiceType
): number {
  const effectiveService: ServiceType =
    serviceType ||
    (Array.isArray(route.service_types) && route.service_types.length > 0
      ? route.service_types[0]
      : 'pick_and_drop');
  const km = Math.max(3, Number(route.total_distance_km || 8));
  const normalRate = getRouteNormalPerKmRate(route, effectiveService);
  const normalPerRide = Math.max(120, Math.round((km * normalRate) / 10) * 10);

  // If driver explicitly published a monthly/package per-passenger fare, derive sensible per-ride estimate
  if (Number(route.per_passenger_fare_pkr || 0) > 0) {
    const baseDays = [22, 26, 30].includes(Number(route.package_days)) ? Number(route.package_days) : 22;
    const tripsPerDay = route.is_round_trip ? 2 : 1;
    const derivedPerRide = Math.round(Number(route.per_passenger_fare_pkr) / Math.max(1, baseDays * tripsPerDay));
    if (derivedPerRide >= 50) return Math.round(derivedPerRide / 10) * 10;
  }

  // Only honor saved auto_fare_pkr if it is a sensible single-ride per-seat figure (never an inflated monthly package total)
  if (
    route.auto_fare_pkr &&
    route.auto_fare_pkr >= 100 &&
    route.auto_fare_pkr <= Math.round(normalPerRide * 1.15)
  ) {
    return Math.round(route.auto_fare_pkr / 10) * 10;
  }
  return normalPerRide;
}

export function getRouteStopsManifest(route: DriverRoute, lang: Language = 'en') {
  const firstTime = route.pickup_first_time || route.leave_home_time || '8:30 AM';
  const dropTime = route.end_arrival_time || '9:15 AM';
  const middleStops = Array.isArray(route.stops) ? route.stops : [];

  return [
    {
      id: `${route.id}-start`,
      number: 1,
      kind: 'pickup' as const,
      shortName: extractShortAreaName(route.start_address, tr(lang, 'Pick-up', 'پک اپ'), lang),
      fullAddress: route.start_address,
      time: firstTime,
      lat: Number(route.start_lat),
      lng: Number(route.start_lng),
    },
    ...middleStops.map((s, idx) => ({
      id: s.id || `${route.id}-stop-${idx}`,
      number: idx + 2,
      kind: 'stop' as const,
      shortName: extractShortAreaName(s.address, `${tr(lang, 'Stop', 'اسٹاپ')} ${idx + 2}`, lang),
      fullAddress: s.address,
      time: s.eta_time || firstTime,
      lat: Number(s.lat),
      lng: Number(s.lng),
    })),
    {
      id: `${route.id}-end`,
      number: middleStops.length + 2,
      kind: 'dropoff' as const,
      shortName: extractShortAreaName(route.end_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang),
      fullAddress: route.end_address,
      time: dropTime,
      lat: Number(route.end_lat),
      lng: Number(route.end_lng),
    },
  ];
}

function getSeatPositionLabel(seat: DriverRouteSeat, totalSeats: number, lang: Language): string {
  if (seat.seat_number === 1) return tr(lang, 'Front', 'فرنٹ');
  if (totalSeats <= 4) {
    if (seat.seat_number === 2) return tr(lang, 'Rear Window', 'پچھلی کھڑکی');
    if (seat.seat_number === 3) return tr(lang, 'Center', 'درمیان');
    if (seat.seat_number === 4) return tr(lang, 'Rear Window', 'پچھلی کھڑکی');
  }
  if (seat.row_position === 'middle') return tr(lang, `Mid Seat ${seat.seat_number}`, `درمیانی سیٹ ${seat.seat_number}`);
  return tr(lang, `Rear Seat ${seat.seat_number}`, `پچھلی سیٹ ${seat.seat_number}`);
}

// ---------------------------------------------------------------------------
// Lightweight Vector Route Mini-Map Preview (keeps feed silky-smooth at 60fps)
// ---------------------------------------------------------------------------

export const RouteMiniMapPreview: React.FC<{
  isDark?: boolean;
  stopCount?: number;
  className?: string;
}> = ({ isDark = false, stopCount = 2, className = '' }) => {
  return (
    <div
      className={`relative w-full h-[76px] sm:h-[82px] rounded-xl overflow-hidden border select-none ${
        isDark ? 'border-white/15 bg-[#191D23]' : 'border-[#E6E0D2] bg-[#F3F1EA]'
      } ${className}`}
    >
      <svg
        viewBox="0 0 180 110"
        className="w-full h-full object-cover"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
      >
        {/* Base terrain */}
        <rect width="180" height="110" fill={isDark ? '#1A1E24' : '#F4F2EB'} />
        {/* Park green patches */}
        <polygon
          points="0,0 64,0 52,32 0,24"
          fill={isDark ? '#212F26' : '#DCEBD8'}
        />
        <polygon
          points="130,68 180,55 180,110 118,110"
          fill={isDark ? '#212F26' : '#E2EEDF'}
        />
        {/* Subtle water stream */}
        <path
          d="M 118 -5 C 128 24, 152 28, 185 18 L 185 32 C 148 42, 122 36, 108 -5 Z"
          fill={isDark ? '#1B2D3D' : '#CFE4F4'}
        />
        {/* Urban road grid */}
        <g stroke={isDark ? '#2A303A' : '#FFFFFF'} strokeWidth="4.5" fill="none">
          <path d="M -10 28 L 190 8" />
          <path d="M -10 66 L 190 48" />
          <path d="M -10 96 L 190 82" />
          <path d="M 32 -10 L 58 120" />
          <path d="M 86 -10 L 112 120" />
          <path d="M 138 -10 L 164 120" />
        </g>
        {/* Arterial warm gold road */}
        <path
          d="M -10 88 L 190 22"
          stroke={isDark ? '#4F4428' : '#F4DF9B'}
          strokeWidth="6.5"
          fill="none"
        />
        {/* Active route path */}
        <path
          d="M 42 84 L 78 68 L 96 42 L 136 30"
          stroke={isDark ? '#F0C75E' : '#111216'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Start marker dot */}
        <circle cx="42" cy="84" r="6" fill={isDark ? '#F0C75E' : '#111216'} />
        <circle cx="42" cy="84" r="2.2" fill={isDark ? '#111216' : '#FFFFFF'} />
        {/* Intermediate stop dot if > 2 stops */}
        {stopCount > 2 && (
          <circle
            cx="78"
            cy="68"
            r="3.5"
            fill={isDark ? '#111216' : '#FFFFFF'}
            stroke={isDark ? '#F0C75E' : '#C59B38'}
            strokeWidth="2"
          />
        )}
        {/* Car badge near destination */}
        <g transform="translate(106, 22)">
          <rect
            x="0"
            y="0"
            width="34"
            height="17"
            rx="8.5"
            fill={isDark ? '#F0C75E' : '#111216'}
          />
          <path
            d="M 7 11 L 9 6.5 L 14.5 5.5 L 22 5.5 L 26 8 L 28 11 Z"
            fill={isDark ? '#111216' : '#FFFFFF'}
          />
          <circle cx="11.5" cy="12" r="2" fill={isDark ? '#F0C75E' : '#C59B38'} />
          <circle cx="23.5" cy="12" r="2" fill={isDark ? '#F0C75E' : '#C59B38'} />
        </g>
      </svg>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Unified Active Driver Route Card (Attachment 2 — Driver & Passenger identical)
// ---------------------------------------------------------------------------

export interface DriverRouteCardProps {
  route: DriverRoute;
  lang?: Language;
  mode?: 'driver' | 'passenger';
  fleetCategories?: FleetCategory[];
  ctaLabel?: string;
  onViewDetails: (route: DriverRoute) => void;
  onToggleActive?: (route: DriverRoute) => void;
  onEdit?: (route: DriverRoute) => void;
  onDelete?: (route: DriverRoute) => void;
}

export const DriverRouteCard: React.FC<DriverRouteCardProps> = ({
  route,
  lang = 'en',
  mode = 'passenger',
  fleetCategories = [],
  ctaLabel,
  onViewDetails,
  onToggleActive,
  onEdit,
  onDelete,
}) => {
  const { isDark } = useTheme();
  const seats = useMemo(
    () => normalizeSeatGrid(route.seats || [], route.total_seats || 4),
    [route.seats, route.total_seats]
  );
  const openSeats = seats.filter((s) => s.status === 'available').length;
  const totalSeats = seats.length || route.total_seats || 4;
  const stopCount = (route.stops?.length || 0) + 2;
  const distanceKm = Number(route.total_distance_km || 0);
  const distanceStr = distanceKm > 0 ? `${distanceKm.toFixed(distanceKm % 1 === 0 ? 0 : 2)} km` : '— km';
  const daysArrow = formatShortDaysArrow(route.schedule_days);
  const daysFull = formatFullDaysRange(route.schedule_days, lang);
  const pickupTime = route.pickup_first_time || route.leave_home_time || '8:30 AM';
  const secondaryTime = route.is_round_trip && route.return_departure_time
    ? route.return_departure_time
    : route.end_arrival_time || '5:30 PM';

  const pickupArea = extractShortAreaName(route.start_address, tr(lang, 'Pick-up', 'پک اپ'), lang);
  const dropoffArea = extractShortAreaName(route.end_address, tr(lang, 'Drop-off', 'ڈراپ آف'), lang);

  const matchedFleet = useMemo(() => {
    const norm = normalizeFleetCategoryId(route.vehicle_category_id);
    return fleetCategories.find((f) => f.id === norm || f.slug === norm);
  }, [fleetCategories, route.vehicle_category_id]);

  const vehicleShort = matchedFleet
    ? formatVehicleLabel(matchedFleet.name, lang)
    : route.vehicle_name
    ? route.vehicle_name.split('·')[0].trim()
    : tr(lang, 'Sedan', 'سیڈان');

  const driverName = route.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن');
  const driverInitials = driverName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'PR';

  const rating = route.partner_rating ? Number(route.partner_rating).toFixed(1) : '4.9';
  const isLive = route.is_active !== false;
  const statusText = isLive ? tr(lang, 'Live', 'لائیو') : tr(lang, 'Paused', 'موقوف');
  const tripDirText = route.is_round_trip ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ');
  const estFare = getRouteEstimatedPerRideFare(route);

  return (
    <article
      className={`rounded-[20px] border p-3.5 sm:p-4 transition-all ${
        isDark
          ? 'bg-ds-obsidian-soft border-white/15 hover:border-ds-gold/60'
          : 'bg-white border-[#E4D5B3] shadow-[0_2px_10px_rgba(24,20,12,0.05)] hover:border-[#C59B38]'
      } ${!isLive ? 'opacity-75' : ''}`}
    >
      {/* Top Row: Warm Gold Summary Pill + Optional Driver Quick Controls */}
      <div className="flex items-center justify-between gap-2">
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold tracking-tight min-w-0 truncate tabular-nums ${
            isDark
              ? 'bg-ds-gold/15 border-ds-gold/40 text-ds-gold-bright'
              : 'bg-[#FBF2DA] border-[#E2C67E] text-[#3B2E12]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isLive ? 'bg-[#D4A017]' : 'bg-zinc-400'
            }`}
          />
          <span className="truncate">
            {statusText} · {tripDirText} · {stopCount} {tr(lang, 'Stops', 'اسٹاپس')} · {distanceStr} · {daysArrow}
          </span>
        </div>

        {mode === 'driver' && (
          <div className="flex items-center gap-1 shrink-0">
            {onToggleActive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleActive(route);
                }}
                title={isLive ? tr(lang, 'Pause Route', 'روٹ موقوف کریں') : tr(lang, 'Resume Route', 'روٹ فعال کریں')}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                  isDark
                    ? 'border-white/15 bg-ds-obsidian-elevated text-zinc-300 hover:border-ds-gold'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-[#C59B38]'
                }`}
              >
                {isLive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-emerald-600" />}
              </button>
            )}
            {onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(route);
                }}
                title={tr(lang, 'Edit Route', 'روٹ ترمیم کریں')}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                  isDark
                    ? 'border-white/15 bg-ds-obsidian-elevated text-zinc-300 hover:border-ds-gold'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-[#C59B38]'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(route);
                }}
                title={tr(lang, 'Delete Route', 'روٹ حذف کریں')}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                  isDark
                    ? 'border-white/15 bg-ds-obsidian-elevated text-rose-400 hover:border-rose-400'
                    : 'border-zinc-200 bg-zinc-50 text-rose-600 hover:border-rose-400'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main 2-Column Body: Driver + Route Stops (Left) | Mini Map + CTA Button (Right) */}
      <div className="mt-3 grid grid-cols-[1fr_118px] sm:grid-cols-[1fr_134px] gap-3 items-start">
        <div className="min-w-0 space-y-2.5">
          {/* Driver Row */}
          <div className="flex items-center gap-2.5 min-w-0">
            {route.partner_avatar_url ? (
              <img
                src={route.partner_avatar_url}
                alt={driverName}
                className="w-9 h-9 rounded-full object-cover border border-ds-gold/40 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#1B1D22] text-ds-gold-bright font-black text-xs flex items-center justify-center border border-ds-gold/40 shrink-0">
                {driverInitials}
              </div>
            )}
            <div className="min-w-0">
              <h4
                className={`text-[15px] font-black leading-tight truncate ${
                  isDark ? 'text-white' : 'text-[#111216]'
                }`}
              >
                {driverName}
              </h4>
              <p className={`text-[11px] font-semibold flex items-center gap-1 truncate mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                <Star className="w-3 h-3 fill-[#D4A017] text-[#D4A017] shrink-0" />
                <span className="tabular-nums font-bold text-[#111216] dark:text-zinc-200">{rating}</span>
                <span>·</span>
                <span className="truncate">{vehicleShort}</span>
              </p>
            </div>
          </div>

          {/* Pickup → Drop-off Row */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 pt-0.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[10px] font-extrabold text-[#B5861D] dark:text-ds-gold-bright">
                <MapPin className="w-3 h-3 shrink-0" />
                <span>{tr(lang, 'Pick-up', 'پک اپ')}</span>
              </div>
              <div className={`text-[11px] font-semibold tabular-nums mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {pickupTime}
              </div>
              <div className={`text-xs font-black leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#111216]'}`}>
                {pickupArea}
              </div>
            </div>

            <div className="pt-4 flex items-center text-zinc-400 dark:text-zinc-500 shrink-0">
              <span className="w-4 sm:w-6 border-t border-dotted border-[#C59B38]" />
              <ChevronRight className={`w-3 h-3 -ml-1 text-[#C59B38] ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </div>

            <div className="min-w-0">
              <div className={`flex items-center gap-1 text-[10px] font-extrabold ${isDark ? 'text-zinc-200' : 'text-[#111216]'}`}>
                <MapPin className="w-3 h-3 shrink-0" />
                <span>{tr(lang, 'Drop-off', 'ڈراپ آف')}</span>
              </div>
              <div className={`text-[11px] font-semibold tabular-nums mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {secondaryTime}
              </div>
              <div className={`text-xs font-black leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#111216]'}`}>
                {dropoffArea}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Mini Map Thumbnail + View Details Button */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onViewDetails(route)}
            aria-label={tr(lang, 'Preview route map', 'روٹ میپ دیکھیں')}
            className="w-full text-left focus:outline-none group"
          >
            <RouteMiniMapPreview
              isDark={isDark}
              stopCount={stopCount}
              className="group-hover:border-[#C59B38] transition-colors"
            />
          </button>

          <button
            type="button"
            onClick={() => onViewDetails(route)}
            className={`pr-no-recolor w-full py-2 px-2.5 rounded-xl text-[11px] font-black inline-flex items-center justify-center gap-1 shadow-sm transition-transform active:scale-[0.98] whitespace-nowrap ${
              isDark
                ? 'bg-ds-gold text-ds-obsidian hover:bg-ds-gold-bright'
                : 'bg-[#141519] text-white hover:bg-[#23252C]'
            }`}
          >
            <span>{ctaLabel || tr(lang, 'View Details', 'تفصیل دیکھیں')}</span>
            <ArrowRight className={`w-3 h-3 shrink-0 ${lang === 'ur' ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Driver Published Vehicle Offers Summary (when provided) */}
      {route.vehicle_amenities && (
        <div
          className={`mt-2 pt-2 border-t flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-bold ${
            isDark ? 'border-white/8 text-zinc-300' : 'border-zinc-100 text-zinc-600'
          }`}
        >
          <span className={route.vehicle_amenities.ac ? 'text-sky-600 dark:text-sky-400' : ''}>
            {route.vehicle_amenities.ac ? tr(lang, 'AC On', 'اے سی آن') : tr(lang, 'Non-AC', 'بغیر اے سی')}
          </span>
          <span>·</span>
          <span>
            {route.vehicle_amenities.smoking === 'allowed'
              ? tr(lang, 'Smoking Allowed', 'سگریٹ اجازت')
              : tr(lang, 'No Smoking', 'سگریٹ منع')}
          </span>
          {route.vehicle_amenities.ladies_friendly && (
            <>
              <span>·</span>
              <span className="text-rose-600 dark:text-rose-400">
                {tr(lang, 'Ladies Safe', 'خواتین محفوظ')}
              </span>
            </>
          )}
          {route.vehicle_amenities.luggage && (
            <>
              <span>·</span>
              <span>{tr(lang, 'Trunk Space', 'ڈگی دستیاب')}</span>
            </>
          )}
          {route.vehicle_amenities.music && (
            <>
              <span>·</span>
              <span>{tr(lang, 'Music', 'میوزک')}</span>
            </>
          )}
          {route.vehicle_amenities.charger && (
            <>
              <span>·</span>
              <span>{tr(lang, 'Charger', 'چارجر')}</span>
            </>
          )}
          {route.vehicle_amenities.custom_offer && (
            <span className="w-full text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">
              “{route.vehicle_amenities.custom_offer}”
            </span>
          )}
        </div>
      )}

      {/* Bottom Metadata Line */}
      <div
        className={`mt-2 pt-2 border-t flex items-center justify-between gap-2 flex-wrap text-[11px] ${
          isDark ? 'border-white/10 text-zinc-400' : 'border-zinc-100 text-zinc-600'
        }`}
      >
        <div className="min-w-0 truncate tabular-nums">
          <span className="font-semibold text-[#111216] dark:text-zinc-200">{daysFull}</span>
          <span> · {pickupTime} - {secondaryTime}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0 tabular-nums">
          <span className="font-bold">
            {distanceStr} ·{' '}
            <span className={openSeats > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
              {openSeats}/{totalSeats} {tr(lang, 'seats open', 'سیٹیں خالی')}
            </span>
          </span>
          {mode === 'passenger' && (
            <span className="font-mono font-black text-[#9A7114] dark:text-ds-gold-bright">
              Rs {estFare.toLocaleString()}
            </span>
          )}
        </div>
      </div>
    </article>
  );
};

// ---------------------------------------------------------------------------
// Unified ROUTE DETAILS Modal (Attachment 1 — Identical for Driver & Passenger)
// ---------------------------------------------------------------------------

export interface DriverRouteDetailModalProps {
  route: DriverRoute | null;
  onClose: () => void;
  lang?: Language;
  mode?: 'driver' | 'passenger';
  fleetCategories?: FleetCategory[];
  defaultServiceType?: ServiceType;
  /** Passenger mode: fired when user clicks "Book Seat (PKR ...)" */
  onBookSeats?: (payload: {
    route: DriverRoute;
    seatNumbers: number[];
    gender: SeatGender;
    serviceType: ServiceType;
    proposedFarePerRidePkr?: number;
    tripDirection?: 'morning' | 'return' | 'both';
    bookingPackageType?: 'daily' | 'monthly';
    packageDays?: number;
  }) => void;
  /** Driver mode: fired when driver taps a seat to toggle Open/Ladies/Gents */
  onDriverToggleSeat?: (route: DriverRoute, seatNumber: number) => void;
  /** Driver mode: fired when driver taps Edit Route */
  onDriverEditRoute?: (route: DriverRoute) => void;
  /** Driver mode: fired when driver taps Pause/Resume */
  onDriverToggleActive?: (route: DriverRoute) => void;
}

const ADMIN_HELPLINE_DISPLAY = '0312-5007782';
const ADMIN_HELPLINE_TEL = '+923125007782';

export const DriverRouteDetailModal: React.FC<DriverRouteDetailModalProps> = ({
  route,
  onClose,
  lang = 'en',
  mode = 'passenger',
  fleetCategories = [],
  defaultServiceType = 'pick_and_drop',
  onBookSeats,
  onDriverToggleSeat,
  onDriverEditRoute,
  onDriverToggleActive,
}) => {
  const { isDark } = useTheme();
  const toast = useToast();

  const [saved, setSaved] = useState(false);
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [passengerGender, setPassengerGender] = useState<SeatGender>('ladies');
  const [chosenService, setChosenService] = useState<ServiceType>(defaultServiceType);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [customOfferPerSeat, setCustomOfferPerSeat] = useState<number | null>(null);
  const [tripDirection, setTripDirection] = useState<'morning' | 'return' | 'both'>('both');
  const [bookingPackageType, setBookingPackageType] = useState<'daily' | 'monthly'>('monthly');
  const [selectedPkgDays, setSelectedPkgDays] = useState<22 | 26 | 30>(22);
  const [adminDispatchDialog, setAdminDispatchDialog] = useState<{
    open: boolean;
    ticketRef: string;
    channel: 'call' | 'message';
  } | null>(null);

  useEffect(() => {
    setCustomOfferPerSeat(null);
  }, [route?.id, chosenService, tripDirection, bookingPackageType, selectedPkgDays]);

  useEffect(() => {
    setSelectedSeats([]);
    setAgreementOpen(false);
    setAgreedTerms(false);
    setAdminDispatchDialog(null);
    if (route) {
      setTripDirection(route.is_round_trip ? 'both' : 'morning');
      setBookingPackageType('monthly');
      setSelectedPkgDays(route.package_days === 30 ? 30 : route.package_days === 26 ? 26 : 22);
    }
  }, [route?.id, route?.is_round_trip, route?.package_days]);

  const normalizedSeats = useMemo(
    () => (route ? normalizeSeatGrid(route.seats || [], route.total_seats || 4) : []),
    [route]
  );

  const isSeatOpenForTripDir = useCallback(
    (s: DriverRouteSeat, dir: 'morning' | 'return' | 'both'): boolean => {
      const mBooked = s.morning_status ? s.morning_status === 'booked' : s.status === 'booked';
      const rBooked = s.return_status ? s.return_status === 'booked' : s.status === 'booked';
      if (dir === 'morning') return !mBooked;
      if (dir === 'return') return !rBooked;
      return !mBooked && !rBooked;
    },
    []
  );

  useEffect(() => {
    const openSet = new Set(
      normalizedSeats
        .filter((s) => isSeatOpenForTripDir(s, mode === 'passenger' ? tripDirection : 'both'))
        .map((s) => s.seat_number)
    );
    setSelectedSeats((prev) => {
      const next = prev.filter((n) => openSet.has(n));
      return next.length === prev.length ? prev : next;
    });
  }, [normalizedSeats, tripDirection, mode, isSeatOpenForTripDir]);

  const stopsManifest = useMemo(
    () => (route ? getRouteStopsManifest(route, lang) : []),
    [route, lang]
  );

  const matchedFleet = useMemo(() => {
    if (!route) return undefined;
    const norm = normalizeFleetCategoryId(route.vehicle_category_id);
    return fleetCategories.find((f) => f.id === norm || f.slug === norm);
  }, [fleetCategories, route]);

  const mapRouteResult: RouteResult | null = useMemo(() => {
    if (!route) return null;
    const coords: Array<[number, number]> =
      Array.isArray(route.route_polyline) && route.route_polyline.length >= 2
        ? route.route_polyline
        : stopsManifest.map((s) => [s.lat, s.lng] as [number, number]);
    return {
      coordinates: coords,
      distanceKm: Number(route.total_distance_km || 0),
      durationMin: Number(route.estimated_duration_min || 30),
      provider: 'osrm',
    };
  }, [route, stopsManifest]);

  if (!route) return null;

  const isLive = route.is_active !== false;
  const effectiveDir: 'morning' | 'return' | 'both' = route.is_round_trip ? tripDirection : 'morning';
  const openSeats = normalizedSeats.filter((s) =>
    mode === 'passenger' ? isSeatOpenForTripDir(s, effectiveDir) : s.status === 'available'
  );
  const totalSeats = normalizedSeats.length || route.total_seats || 4;
  const bookedLadies = normalizedSeats.filter((s) => s.status === 'booked' && s.gender === 'ladies').length;
  const bookedGents = normalizedSeats.filter((s) => s.status === 'booked' && s.gender === 'gents').length;
  const distanceKm = Number(route.total_distance_km || 0);
  const distanceStr = distanceKm > 0 ? `${distanceKm.toFixed(distanceKm % 1 === 0 ? 0 : 2)} km` : '— km';
  const daysArrow = formatShortDaysArrow(route.schedule_days);
  const tripDirText = route.is_round_trip ? tr(lang, 'Two-Way', 'آنا جانا') : tr(lang, 'One-Way', 'یک طرفہ');
  const statusText = isLive ? tr(lang, 'Live', 'لائیو') : tr(lang, 'Paused', 'موقوف');
  const allowedServices: ServiceType[] =
    Array.isArray(route.service_types) && route.service_types.length > 0
      ? route.service_types
      : ['pick_and_drop'];

  const activeService = allowedServices.includes(chosenService) ? chosenService : allowedServices[0];
  const estFarePerSeat = getRouteEstimatedPerRideFare(route, activeService);
  const minSeatOffer = Math.max(100, Math.round((estFarePerSeat * 0.8) / 10) * 10);
  const maxSeatOffer = Math.round((estFarePerSeat * 1.35) / 10) * 10;
  const activeOfferPerSeat = customOfferPerSeat ?? estFarePerSeat;
  const activePackageDays = bookingPackageType === 'daily' ? 1 : selectedPkgDays;
  const activeTripsPerDay = effectiveDir === 'both' ? 2 : 1;
  const packageMultiplier = effectiveDir === 'both' ? 1 : 0.55;
  const driverCustomFare = Number(route.per_passenger_fare_pkr || 0);
  const routeBaseDays = [22, 26, 30].includes(Number(route.package_days)) ? Number(route.package_days) : 22;
  const singleSeatPackageFare =
    driverCustomFare > 0 && customOfferPerSeat === null
      ? Math.max(
          150,
          Math.round(
            driverCustomFare *
              packageMultiplier *
              (bookingPackageType === 'daily' ? 1 / routeBaseDays : selectedPkgDays / routeBaseDays)
          )
        )
      : Math.max(150, Math.round(activeOfferPerSeat * activeTripsPerDay * activePackageDays));
  const totalSelectedFare = singleSeatPackageFare * Math.max(1, selectedSeats.length);
  const tripDirLabel =
    effectiveDir === 'morning'
      ? tr(lang, 'Morning Only', 'صرف صبح')
      : effectiveDir === 'return'
      ? tr(lang, 'Return Only', 'صرف واپسی')
      : tr(lang, 'Morning + Return', 'صبح + واپسی');
  const pkgLabel =
    bookingPackageType === 'daily'
      ? tr(lang, 'Daily (1 Day)', 'روزانہ (1 دن)')
      : tr(lang, `${selectedPkgDays} Days`, `${selectedPkgDays} دن`);

  const driverName = route.partner_name || tr(lang, 'Verified Captain', 'تصدیق شدہ کیپٹن');
  const driverInitials = driverName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'PR';
  const rating = route.partner_rating ? Number(route.partner_rating).toFixed(1) : '4.9';
  const ratingCount = Math.max(18, Number(route.partner_completed_trips || 142));

  const vehicleCategoryName = matchedFleet
    ? formatVehicleLabel(matchedFleet.name, lang)
    : tr(lang, 'Sedan', 'سیڈان');
  const vehicleFullTitle = `${vehicleCategoryName}${
    route.vehicle_name ? ` · ${route.vehicle_name}` : ''
  }${route.vehicle_number ? ` (${route.vehicle_number})` : ''}`;

  const handleToggleSeatSelection = (seat: DriverRouteSeat) => {
    if (mode === 'driver') {
      onDriverToggleSeat?.(route, seat.seat_number);
      return;
    }
    if (!isSeatOpenForTripDir(seat, effectiveDir)) return;
    setSelectedSeats((prev) => {
      const openSet = new Set(openSeats.map((s) => s.seat_number));
      const cleanPrev = prev.filter((n) => openSet.has(n));
      return cleanPrev.includes(seat.seat_number)
        ? cleanPrev.filter((n) => n !== seat.seat_number)
        : [...cleanPrev, seat.seat_number].sort((a, b) => a - b);
    });
  };

  const handleShare = async () => {
    const shareText = `${driverName} · ${stopsManifest[0]?.shortName} → ${
      stopsManifest[stopsManifest.length - 1]?.shortName
    } (${stopsManifest[0]?.time}) · ${openSeats}/${totalSeats} seats open`;
    try {
      if (navigator.share) {
        await navigator.share({ title: route.title || 'Pro Rider Route', text: shareText });
        return;
      }
      await navigator.clipboard?.writeText(shareText);
      toast.success(tr(lang, 'Route summary copied to clipboard.', 'روٹ کی تفصیل کاپی ہو گئی۔'));
    } catch {
      toast.info(shareText);
    }
  };

  const routeContactToAdminPanel = async (channel: 'call' | 'message') => {
    const ticketRef = `ADM-${String(Date.now()).slice(-5)}`;
    setAdminDispatchDialog({ open: true, ticketRef, channel });
    try {
      await addDoc(collection(db, 'admin_call_requests'), {
        ticketRef,
        channel,
        source: 'passenger_route_detail',
        routeId: route.id,
        routeTitle: route.title || `${route.start_address} -> ${route.end_address}`,
        partnerId: route.partner_id || '',
        partnerName: driverName,
        passengerUid: auth.currentUser?.uid || 'guest',
        passengerEmail: auth.currentUser?.email || '',
        proposedOfferPerSeatPkr: activeOfferPerSeat,
        status: 'pending_admin_callback',
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking: Admin Dispatch modal still gives immediate confirmation & Admin Helpline
    }
    toast.success(
      tr(
        lang,
        `Request #${ticketRef} sent to Pro Rider AI Admin Panel. Direct driver calling is disabled for safety.`,
        `درخواست #${ticketRef} ایڈمن پینل کو بھیج دی گئی ہے۔ حفاظتی وجوہات پر ڈرائیور کو براہِ راست کال بند ہے۔`
      )
    );
  };

  const handleMessageDriver = () => {
    void routeContactToAdminPanel('message');
  };

  const handleCallDriver = () => {
    void routeContactToAdminPanel('call');
  };

  const handlePrimaryBook = () => {
    if (openSeats.length === 0) {
      toast.info(tr(lang, 'All seats are currently booked on this route.', 'اس روٹ کی تمام سیٹیں بک ہو چکی ہیں۔'));
      return;
    }
    const openSet = new Set(openSeats.map((s) => s.seat_number));
    const validSelected = selectedSeats.filter((n) => openSet.has(n));
    if (validSelected.length === 0) {
      setSelectedSeats([openSeats[0].seat_number]);
    } else if (validSelected.length !== selectedSeats.length) {
      setSelectedSeats(validSelected);
    }
    setAgreedTerms(false);
    setAgreementOpen(true);
  };

  const handleConfirmAgreementBook = () => {
    const openSet = new Set(openSeats.map((s) => s.seat_number));
    const validSelected = selectedSeats.filter((n) => openSet.has(n));
    const seatsToBook =
      validSelected.length > 0
        ? validSelected
        : openSeats.length > 0
        ? [openSeats[0].seat_number]
        : [];
    if (seatsToBook.length === 0) return;
    setAgreementOpen(false);
    onBookSeats?.({
      route,
      seatNumbers: seatsToBook,
      gender: passengerGender,
      serviceType: activeService,
      proposedFarePerRidePkr: activeOfferPerSeat,
      tripDirection: effectiveDir,
      bookingPackageType,
      packageDays: activePackageDays,
    });
  };

  const selectedSeatLabels = selectedSeats
    .map((num) => {
      const s = normalizedSeats.find((item) => item.seat_number === num);
      return `Seat ${num} (${s ? getSeatPositionLabel(s, totalSeats, lang) : ''})`;
    })
    .join(', ');

  return (
    <div className="fixed inset-0 z-[1300] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
      <div
        className={`w-full sm:max-w-[460px] h-[94dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-[26px] sm:rounded-[26px] flex flex-col overflow-hidden shadow-2xl border ${
          isDark
            ? 'bg-[#0F1014] border-white/15 text-white'
            : 'bg-[#FAF8F2] border-[#E4D5B3] text-[#111216]'
        }`}
      >
        {/* Top Bar: Back + ROUTE DETAILS + Bookmark & Share */}
        <header
          className={`px-4 py-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${
            isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Back', 'واپس')}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                isDark ? 'hover:bg-white/10 text-white' : 'hover:bg-zinc-100 text-[#111216]'
              }`}
            >
              <ChevronLeft className={`w-5 h-5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
            </button>
            <h2 className="text-[15px] font-black tracking-wide uppercase truncate">
              {tr(lang, 'Route Details', 'روٹ کی تفصیلات')}
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSaved((s) => !s);
                toast.success(
                  !saved
                    ? tr(lang, 'Route bookmarked.', 'روٹ محفوظ ہو گیا۔')
                    : tr(lang, 'Removed from bookmarks.', 'بک مارک سے ہٹا دیا گیا۔')
                );
              }}
              aria-label={tr(lang, 'Bookmark route', 'روٹ محفوظ کریں')}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isDark ? 'hover:bg-white/10 text-zinc-200' : 'hover:bg-zinc-100 text-[#111216]'
              }`}
            >
              <Bookmark className={`w-[18px] h-[18px] ${saved ? 'fill-[#D4A017] text-[#D4A017]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              aria-label={tr(lang, 'Share route', 'روٹ شیئر کریں')}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isDark ? 'hover:bg-white/10 text-zinc-200' : 'hover:bg-zinc-100 text-[#111216]'
              }`}
            >
              <Share2 className="w-[18px] h-[18px]" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-3.5 sm:px-4 py-3 space-y-3">
          {/* 1. Live Map + Driver Identity Card (Full-Bleed Top Map + Overlapping Sheet) */}
          <div
            className={`rounded-[22px] border overflow-hidden shadow-sm ${
              isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#ECE5D5]'
            }`}
          >
            <div className="relative">
              <StreetMap
                center={[Number(route.start_lat) || 33.6844, Number(route.start_lng) || 73.0479]}
                zoom={12}
                pickup={{
                  label: route.start_address,
                  lat: Number(route.start_lat),
                  lng: Number(route.start_lng),
                }}
                dropoff={{
                  label: route.end_address,
                  lat: Number(route.end_lat),
                  lng: Number(route.end_lng),
                }}
                routeStops={(route.stops || []).map((st, idx) => ({
                  label: st.address,
                  lat: Number(st.lat),
                  lng: Number(st.lng),
                  eta: st.eta_time,
                  order: idx + 2,
                }))}
                route={mapRouteResult}
                numberedSequentialMarkers
                showDemandLayer={false}
                heightClass="h-52 sm:h-56"
              />
              {/* Floating Top-Left Live Route Summary Pill */}
              <div
                className={`pointer-events-none absolute top-2.5 left-2.5 z-[400] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-bold tabular-nums max-w-[70%] shadow-md backdrop-blur-md ${
                  isDark
                    ? 'bg-[#0F1014]/90 border-ds-gold/45 text-ds-gold-bright'
                    : 'bg-white/95 border-[#E2C67E] text-[#3B2E12]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${isLive ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                <span className="truncate">
                  {statusText} · {tripDirText} · {stopsManifest.length} {tr(lang, 'Stops', 'اسٹاپس')} · {distanceStr} · {daysArrow}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  triggerExternalUrl(
                    getGoogleMapsRouteUrl(
                      route.start_lat,
                      route.start_lng,
                      route.end_lat,
                      route.end_lng,
                      route.start_address,
                      route.end_address,
                      route.stops
                    )
                  )
                }
                className="pr-no-recolor absolute bottom-3 right-2.5 z-[400] px-3 py-1.5 rounded-xl bg-white/95 text-[#111216] border border-zinc-200 border-b-2 shadow-md text-[11px] font-black inline-flex items-center gap-1.5 hover:bg-white active:translate-y-px"
              >
                <MapIcon className="w-3.5 h-3.5 text-[#C59B38]" />
                <span>{tr(lang, 'View Map', 'میپ دیکھیں')}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {route.partner_avatar_url ? (
                  <img
                    src={route.partner_avatar_url}
                    alt={driverName}
                    className="w-11 h-11 rounded-full object-cover border border-ds-gold/40 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#1B1D22] text-ds-gold-bright font-black text-sm flex items-center justify-center border border-ds-gold/40 shrink-0">
                    {driverInitials}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-[15px] font-black truncate">{driverName}</h3>
                  <div className="flex items-center gap-1 text-[11px] font-semibold mt-0.5 tabular-nums">
                    <Star className="w-3 h-3 fill-[#D4A017] text-[#D4A017] shrink-0" />
                    <span className="font-bold">{rating}</span>
                    <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>
                      ({ratingCount} {tr(lang, 'ratings', 'ریٹنگز')})
                    </span>
                  </div>
                  <p className={`text-[11px] font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {vehicleCategoryName} {tr(lang, 'Driver · Pro Verified', 'ڈرائیور · تصدیق شدہ')}
                  </p>
                </div>
              </div>

              {mode === 'passenger' ? (
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleMessageDriver}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isDark
                        ? 'border-white/15 bg-ds-obsidian-elevated text-white hover:border-ds-gold'
                        : 'border-zinc-200 bg-white text-[#111216] hover:border-[#C59B38]'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Admin Chat', 'ایڈمن میسج')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCallDriver}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isDark
                        ? 'border-ds-gold/45 bg-ds-gold/12 text-ds-gold-bright hover:border-ds-gold'
                        : 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Call Admin', 'ایڈمن کال')}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 shrink-0">
                  {onDriverEditRoute && (
                    <button
                      type="button"
                      onClick={() => onDriverEditRoute(route)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 ${
                        isDark
                          ? 'border-white/15 bg-ds-obsidian-elevated text-white hover:border-ds-gold'
                          : 'border-zinc-200 bg-white text-[#111216] hover:border-[#C59B38]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Edit', 'ترمیم')}</span>
                    </button>
                  )}
                  {onDriverToggleActive && (
                    <button
                      type="button"
                      onClick={() => onDriverToggleActive(route)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 ${
                        isLive
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-zinc-300 bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                      }`}
                    >
                      {isLive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{isLive ? tr(lang, 'Live', 'لائیو') : tr(lang, 'Paused', 'موقوف')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 3. Route Stops Horizontal Timeline Card */}
          <div
            className={`rounded-[20px] border p-4 shadow-sm space-y-3 ${
              isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#ECE5D5]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-black">{tr(lang, 'Route Stops', 'روٹ کے اسٹاپس')}</h4>
              {route.is_round_trip && route.return_departure_time && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums ${
                    isDark ? 'bg-white/10 text-zinc-200' : 'bg-[#F4F3EE] text-[#2F2E2A]'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>
                    {tr(lang, 'Return:', 'واپسی:')} {route.return_departure_time}
                  </span>
                </span>
              )}
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="flex items-start min-w-max gap-1">
                {stopsManifest.map((stop, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === stopsManifest.length - 1;
                  return (
                    <React.Fragment key={stop.id}>
                      <div className="w-[92px] sm:w-[98px] flex flex-col items-center text-center shrink-0">
                        <span
                          className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-xs font-black tabular-nums ${
                            isFirst
                              ? isDark
                                ? 'border-ds-gold bg-ds-gold/15 text-ds-gold-bright'
                                : 'border-[#111216] bg-white text-[#111216]'
                              : isLast
                              ? isDark
                                ? 'border-zinc-500 bg-ds-obsidian-elevated text-white'
                                : 'border-zinc-400 bg-white text-[#111216]'
                              : isDark
                              ? 'border-zinc-600 bg-ds-obsidian-elevated text-zinc-300'
                              : 'border-zinc-300 bg-white text-zinc-700'
                          }`}
                        >
                          {isFirst ? <CarFront className="w-3.5 h-3.5" /> : stop.number}
                        </span>
                        <p className="text-[11px] font-black leading-tight mt-2 line-clamp-2">
                          {stop.shortName}
                        </p>
                        <p className={`text-[10px] font-semibold tabular-nums mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {stop.time}
                        </p>
                        {(isFirst || isLast) && (
                          <span className={`text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                            {isFirst ? tr(lang, 'Pick-up', 'پک اپ') : tr(lang, 'Drop-off', 'ڈراپ آف')}
                          </span>
                        )}
                      </div>
                      {!isLast && (
                        <div className="flex items-center pt-2.5 shrink-0">
                          <span className={`w-5 border-t ${isDark ? 'border-white/25' : 'border-zinc-300'}`} />
                          <ChevronRight className={`w-3 h-3 -ml-1.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'} ${lang === 'ur' ? 'rotate-180' : ''}`} />
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Vehicle & Amenities Card */}
          <div
            className={`rounded-[20px] border p-4 shadow-sm space-y-2.5 ${
              isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#ECE5D5]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-black leading-snug">{vehicleFullTitle}</h4>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9A7114] dark:text-ds-gold-bright">
                {tr(lang, 'Captain Offers', 'کیپٹن کی آفرز')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const am = route.vehicle_amenities;
                const items = am
                  ? [
                      {
                        icon: Snowflake,
                        label: am.ac ? tr(lang, 'AC Included', 'اے سی شامل ہے') : tr(lang, 'Non-AC', 'بغیر اے سی'),
                      },
                      {
                        icon: am.smoking === 'allowed' ? Cigarette : CigaretteOff,
                        label:
                          am.smoking === 'allowed'
                            ? tr(lang, 'Smoking Allowed', 'سگریٹ کی اجازت')
                            : tr(lang, 'No Smoking', 'سگریٹ نوشی منع'),
                      },
                      ...(am.ladies_friendly
                        ? [{ icon: HeartHandshake, label: tr(lang, 'Ladies & Family Safe', 'خواتین و فیملی محفوظ') }]
                        : []),
                      ...(am.luggage
                        ? [{ icon: Luggage, label: tr(lang, 'Trunk Space', 'ڈگی کی جگہ') }]
                        : []),
                      ...(am.music
                        ? [{ icon: Music, label: tr(lang, 'Music Available', 'میوزک دستیاب') }]
                        : []),
                      ...(am.charger
                        ? [{ icon: BatteryCharging, label: tr(lang, 'Phone Charger', 'فون چارجر') }]
                        : []),
                    ]
                  : [
                      { icon: Snowflake, label: tr(lang, 'AC', 'اے سی') },
                      { icon: Luggage, label: tr(lang, 'Trunk Space', 'ڈگی کی جگہ') },
                      { icon: CigaretteOff, label: tr(lang, 'No Smoking', 'سگریٹ نوشی منع') },
                      { icon: HeartHandshake, label: tr(lang, 'Ladies & Family Safe', 'خواتین و فیملی محفوظ') },
                    ];
                return items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <span
                      key={item.label}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        isDark ? 'bg-white/8 text-zinc-200' : 'bg-[#F4F3EE] text-[#2B2B2B]'
                      }`}
                    >
                      <Icon className="w-3 h-3 text-[#8C7338] dark:text-ds-gold-bright" />
                      <span>{item.label}</span>
                    </span>
                  );
                });
              })()}
            </div>
            {route.vehicle_amenities?.custom_offer && (
              <p
                className={`text-xs font-semibold rounded-xl px-3 py-2 border ${
                  isDark
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                {tr(lang, 'Captain Note:', 'کیپٹن کی خصوصی آفر:')} {route.vehicle_amenities.custom_offer}
              </p>
            )}
          </div>

          {/* 5. Seats Selection Card */}
          <div
            className={`rounded-[20px] border p-4 shadow-sm space-y-3 ${
              isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#ECE5D5]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-black tabular-nums">
                {tr(lang, 'Seats:', 'سیٹیں:')} {openSeats.length}/{totalSeats}{' '}
                {tr(lang, 'Open', 'خالی')} ({openSeats.length > 0 ? tr(lang, 'Available', 'دستیاب') : tr(lang, 'Full', 'مکمل')})
              </h4>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  openSeats.length > 0
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/12 text-rose-600 dark:text-rose-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    openSeats.length > 0 ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
                {openSeats.length > 0 ? tr(lang, 'Available', 'دستیاب') : tr(lang, 'Full', 'مکمل')}
              </span>
            </div>

            {/* Passenger gender & optional service picker row */}
            {mode === 'passenger' ? (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`text-xs font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(lang, 'Select Seat:', 'سیٹ منتخب کریں:')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPassengerGender('ladies')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                      passengerGender === 'ladies'
                        ? 'bg-pink-500/15 border-pink-500 text-pink-600 dark:text-pink-300'
                        : isDark
                        ? 'border-white/15 text-zinc-400'
                        : 'border-zinc-200 text-zinc-500'
                    }`}
                  >
                    {tr(lang, 'Ladies', 'خواتین')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPassengerGender('gents')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                      passengerGender === 'gents'
                        ? 'bg-sky-500/15 border-sky-500 text-sky-700 dark:text-sky-300'
                        : isDark
                        ? 'border-white/15 text-zinc-400'
                        : 'border-zinc-200 text-zinc-500'
                    }`}
                  >
                    {tr(lang, 'Gents', 'مرد حضرات')}
                  </button>
                </div>
              </div>
            ) : (
              <p className={`text-[11px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {tr(
                  lang,
                  'Tap any seat to toggle availability (Open → Ladies → Gents):',
                  'سیٹ کی حالت بدلنے کے لیے ٹیپ کریں (خالی ← خواتین ← مرد):'
                )}
              </p>
            )}

            {/* If route offers multiple ride services in passenger mode, let passenger pick cleanly */}
            {mode === 'passenger' && allowedServices.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {allowedServices.map((st) => {
                  const active = activeService === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setChosenService(st)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                        active
                          ? isDark
                            ? 'bg-ds-gold text-ds-obsidian border-ds-gold'
                            : 'bg-[#141519] text-white border-[#141519]'
                          : isDark
                          ? 'border-white/15 text-zinc-300'
                          : 'border-zinc-200 text-zinc-600 bg-zinc-50'
                      }`}
                    >
                      {trService(lang, st)}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Trip Direction & Package Selectors (Morning / Return / Both + Daily / 22 / 26 / 30 Days) */}
            {mode === 'passenger' && (
              <div className="space-y-2">
                {route.is_round_trip && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'morning', en: 'Morning Only', ur: 'صرف صبح' },
                        { id: 'return', en: 'Return Only', ur: 'صرف واپسی' },
                        { id: 'both', en: 'Morning + Return', ur: 'صبح + واپسی' },
                      ] as const
                    ).map((opt) => {
                      const active = effectiveDir === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTripDirection(opt.id)}
                          className={`px-2 py-2 rounded-xl border text-[10.5px] font-black transition-all cursor-pointer truncate ${
                            active
                              ? isDark
                                ? 'bg-ds-gold text-ds-obsidian border-ds-gold shadow-xs'
                                : 'bg-[#141519] text-[#F5D680] border-[#141519] shadow-xs'
                              : isDark
                              ? 'border-white/15 bg-white/5 text-zinc-300'
                              : 'border-zinc-200 bg-[#F8F6F0] text-zinc-700'
                          }`}
                        >
                          {tr(lang, opt.en, opt.ur)}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { key: 'daily', type: 'daily' as const, days: 22 as const, en: 'Daily (1d)', ur: 'روزانہ' },
                      { key: '22', type: 'monthly' as const, days: 22 as const, en: '22 Days', ur: '22 دن' },
                      { key: '26', type: 'monthly' as const, days: 26 as const, en: '26 Days', ur: '26 دن' },
                      { key: '30', type: 'monthly' as const, days: 30 as const, en: '30 Days', ur: '30 دن' },
                    ]
                  ).map((pkg) => {
                    const active =
                      pkg.type === 'daily'
                        ? bookingPackageType === 'daily'
                        : bookingPackageType === 'monthly' && selectedPkgDays === pkg.days;
                    return (
                      <button
                        key={pkg.key}
                        type="button"
                        onClick={() => {
                          setBookingPackageType(pkg.type);
                          if (pkg.type === 'monthly') setSelectedPkgDays(pkg.days);
                        }}
                        className={`px-1.5 py-1.5 rounded-lg border text-[10.5px] font-extrabold transition-colors cursor-pointer truncate tabular-nums ${
                          active
                            ? isDark
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-emerald-50 border-emerald-600 text-emerald-900'
                            : isDark
                            ? 'border-white/15 bg-white/5 text-zinc-300'
                            : 'border-zinc-200 bg-white text-zinc-600'
                        }`}
                      >
                        {tr(lang, pkg.en, pkg.ur)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Seat Cards Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {normalizedSeats.map((seat) => {
                const mBooked = seat.morning_status ? seat.morning_status === 'booked' : seat.status === 'booked';
                const rBooked = seat.return_status ? seat.return_status === 'booked' : seat.status === 'booked';
                const isBooked =
                  mode === 'passenger' ? !isSeatOpenForTripDir(seat, effectiveDir) : seat.status === 'booked';
                const partialHint =
                  mode === 'passenger' && route.is_round_trip && mBooked !== rBooked
                    ? mBooked
                      ? tr(lang, 'Return Open', 'واپسی خالی')
                      : tr(lang, 'Morning Open', 'صبح خالی')
                    : null;
                const isSelected = mode === 'passenger' && selectedSeats.includes(seat.seat_number);
                const posLabel = getSeatPositionLabel(seat, totalSeats, lang);

                return (
                  <button
                    key={seat.seat_number}
                    type="button"
                    disabled={mode === 'passenger' && isBooked}
                    onClick={() => handleToggleSeatSelection(seat)}
                    className={`relative rounded-xl border p-2.5 min-h-[76px] flex flex-col items-center justify-center text-center transition-all ${
                      isSelected
                        ? isDark
                          ? 'border-2 border-ds-gold bg-ds-gold/15 text-white shadow-sm'
                          : 'border-2 border-[#141519] bg-[#FAF8F2] text-[#111216] shadow-sm'
                        : isBooked
                        ? isDark
                          ? 'border-white/10 bg-white/5 text-zinc-500 cursor-not-allowed'
                          : 'border-zinc-200 bg-[#F2F2F0] text-zinc-400 cursor-not-allowed'
                        : isDark
                        ? 'border-white/15 bg-ds-obsidian-elevated text-zinc-200 hover:border-ds-gold'
                        : 'border-zinc-200 bg-white text-[#111216] hover:border-[#C59B38]'
                    } ${mode === 'driver' ? 'cursor-pointer!' : ''}`}
                  >
                    {isSelected && (
                      <span className="pr-no-recolor absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}

                    {isBooked ? (
                      <UserCheck className="w-4 h-4 mb-1 opacity-75" />
                    ) : (
                      <Users className={`w-4 h-4 mb-1 ${isSelected ? 'text-[#111216] dark:text-ds-gold-bright' : 'opacity-70'}`} />
                    )}

                    <span className="text-[11px] font-extrabold leading-tight">
                      {posLabel}
                    </span>
                    <span className="text-[10px] font-semibold mt-0.5 opacity-80">
                      {isSelected
                        ? tr(lang, '· Selected', '· منتخب')
                        : isBooked
                        ? seat.gender === 'ladies'
                          ? tr(lang, '(Ladies)', '(خواتین)')
                          : seat.gender === 'gents'
                          ? tr(lang, '(Gents)', '(مرد)')
                          : tr(lang, '(Booked)', '(بک شدہ)')
                        : partialHint || tr(lang, 'Open', 'خالی')}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Passenger Fare Offer Adjuster (Same fair rate as normal passenger ride + Offer - / + to Driver) */}
            {mode === 'passenger' && (
              <div
                className={`rounded-2xl border p-3 flex items-center justify-between gap-2 ${
                  isDark
                    ? 'bg-ds-obsidian-elevated border-ds-gold/35'
                    : 'bg-[#FAF6EA] border-[#E6D3A3]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-ds-text">
                    {tr(lang, 'Your Fare Offer (Per Seat)', 'آپ کی کرایہ آفر (فی سیٹ)')}
                  </div>
                  <div className={`text-[10px] font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tr(
                      lang,
                      `Standard: PKR ${estFarePerSeat.toLocaleString()} · Offer sent to driver`,
                      `معیاری کرایہ: PKR ${estFarePerSeat.toLocaleString()} · ڈرائیور کو آفر بھیجیں`
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={activeOfferPerSeat <= minSeatOffer}
                    onClick={() => setCustomOfferPerSeat(Math.max(minSeatOffer, activeOfferPerSeat - 20))}
                    aria-label={tr(lang, 'Decrease offer', 'آفر کم کریں')}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center font-black disabled:opacity-35 ${
                      isDark
                        ? 'border-white/20 bg-white/10 text-white'
                        : 'border-zinc-300 bg-white text-zinc-900'
                    }`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-sm font-black tabular-nums min-w-[74px] text-center">
                    Rs {activeOfferPerSeat.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    disabled={activeOfferPerSeat >= maxSeatOffer}
                    onClick={() => setCustomOfferPerSeat(Math.min(maxSeatOffer, activeOfferPerSeat + 20))}
                    aria-label={tr(lang, 'Increase offer', 'آفر بڑھائیں')}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center font-black disabled:opacity-35 ${
                      isDark
                        ? 'border-white/20 bg-white/10 text-white'
                        : 'border-zinc-300 bg-white text-zinc-900'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Bottom Selection Summary */}
            <p className={`text-xs font-semibold tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
              {mode === 'passenger' ? (
                selectedSeats.length > 0 ? (
                  <>
                    <span className="font-black text-[#111216] dark:text-white">
                      {tr(lang, 'Selected:', 'منتخب:')}
                    </span>{' '}
                    {selectedSeatLabels} · {tripDirLabel} · {pkgLabel} · PKR {totalSelectedFare.toLocaleString()}
                  </>
                ) : (
                  tr(
                    lang,
                    `Tap any open seat above · ${tripDirLabel} · ${pkgLabel} · PKR ${singleSeatPackageFare.toLocaleString()}`,
                    `اوپر کوئی بھی خالی سیٹ منتخب کریں · ${tripDirLabel} · ${pkgLabel} · PKR ${singleSeatPackageFare.toLocaleString()}`
                  )
                )
              ) : (
                tr(
                  lang,
                  `${openSeats.length} open · ${bookedLadies} ladies · ${bookedGents} gents`,
                  `${openSeats.length} خالی · ${bookedLadies} خواتین · ${bookedGents} مرد`
                )
              )}
            </p>
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <footer
          className={`px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t flex items-center gap-2.5 shrink-0 ${
            isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
          }`}
        >
          {mode === 'passenger' ? (
            <>
              <button
                type="button"
                onClick={handleCallDriver}
                className={`px-4 py-3.5 rounded-xl border border-b-[3px] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-all active:translate-y-px ${
                  isDark
                    ? 'border-ds-gold/40 border-b-black/60 bg-ds-obsidian-elevated text-ds-gold-bright hover:border-ds-gold'
                    : 'border-amber-300 border-b-amber-400 bg-amber-50 text-amber-950 hover:border-amber-500 shadow-xs'
                }`}
              >
                <Headphones className="w-4 h-4" />
                <span>{tr(lang, 'Admin Desk', 'ایڈمن ڈیسک')}</span>
              </button>
              <button
                type="button"
                disabled={openSeats.length === 0}
                onClick={handlePrimaryBook}
                className="pr-no-recolor flex-1 py-3.5 px-4 rounded-xl text-xs sm:text-sm font-black border border-emerald-700 border-b-[3px] border-b-emerald-900 bg-gradient-to-b from-emerald-500 via-emerald-600 to-emerald-700 text-white shadow-[0_6px_16px_rgba(5,150,105,0.38)] transition-all active:translate-y-px disabled:opacity-45 tabular-nums"
              >
                {openSeats.length === 0
                  ? tr(lang, 'Route Full', 'سیٹیں مکمل ہیں')
                  : tr(
                      lang,
                      `Book Seat (PKR ${totalSelectedFare.toLocaleString()})`,
                      `سیٹ بک کریں (PKR ${totalSelectedFare.toLocaleString()})`
                    )}
              </button>
            </>
          ) : (
            <>
              {onDriverEditRoute && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDriverEditRoute(route);
                  }}
                  className={`px-4 py-3.5 rounded-xl border border-b-[3px] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0 active:translate-y-px ${
                    isDark
                      ? 'border-white/20 border-b-black/60 bg-ds-obsidian-elevated text-white'
                      : 'border-zinc-300 border-b-zinc-400 bg-white text-[#111216] shadow-xs'
                  }`}
                >
                  <Pencil className="w-4 h-4" />
                  <span>{tr(lang, 'Edit Route', 'روٹ ترمیم')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className={`pr-no-recolor flex-1 py-3.5 px-4 rounded-xl text-xs sm:text-sm font-black border border-b-[3px] shadow-md active:translate-y-px ${
                  isDark
                    ? 'bg-ds-gold text-ds-obsidian border-amber-500 border-b-amber-700'
                    : 'bg-[#141519] text-white border-[#141519] border-b-black'
                }`}
              >
                {tr(lang, 'Done', 'مکمل')}
              </button>
            </>
          )}
        </footer>
      </div>

      {/* PASSENGER BOOKING AGREEMENT MODAL (Triggered before seat booking confirmation) */}
      {mode === 'passenger' && agreementOpen && (
        <div className="fixed inset-0 z-[1350] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div
            className={`w-full sm:max-w-[460px] h-[94dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-[26px] sm:rounded-[26px] flex flex-col overflow-hidden shadow-2xl border ${
              isDark
                ? 'bg-[#0F1014] border-white/15 text-white'
                : 'bg-[#FAF8F2] border-[#E4D5B3] text-[#111216]'
            }`}
          >
            {/* Header: Back + BOOKING AGREEMENT + Bookmark & Share */}
            <header
              className={`px-4 py-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${
                isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setAgreementOpen(false)}
                  aria-label={tr(lang, 'Back', 'واپس')}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                    isDark ? 'hover:bg-white/10 text-white' : 'hover:bg-zinc-100 text-[#111216]'
                  }`}
                >
                  <ChevronLeft className={`w-5 h-5 ${lang === 'ur' ? 'rotate-180' : ''}`} />
                </button>
                <h2 className="text-[15px] font-black tracking-wide uppercase truncate">
                  {tr(lang, 'Booking Agreement', 'بکنگ ایگریمنٹ')}
                </h2>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSaved((s) => !s)}
                  aria-label={tr(lang, 'Bookmark route', 'روٹ محفوظ کریں')}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                    isDark ? 'hover:bg-white/10 text-zinc-200' : 'hover:bg-zinc-100 text-[#111216]'
                  }`}
                >
                  <Bookmark className={`w-[18px] h-[18px] ${saved ? 'fill-[#D4A017] text-[#D4A017]' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  aria-label={tr(lang, 'Share route', 'روٹ شیئر کریں')}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                    isDark ? 'hover:bg-white/10 text-zinc-200' : 'hover:bg-zinc-100 text-[#111216]'
                  }`}
                >
                  <Share2 className="w-[18px] h-[18px]" />
                </button>
              </div>
            </header>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-3.5 sm:px-4 py-3.5 space-y-3.5">
              {/* Card 1: Selected Ride Summary */}
              <div
                className={`rounded-[20px] border overflow-hidden shadow-sm ${
                  isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#E4D5B3]'
                }`}
              >
                <div
                  className={`px-4 py-2.5 border-b text-xs sm:text-sm font-black ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-ds-gold-bright'
                      : 'bg-[#F8F4E8] border-[#ECE3CC] text-[#111216]'
                  }`}
                >
                  {tr(lang, 'Selected Ride Summary', 'منتخب رائیڈ کا خلاصہ')}
                </div>
                <div className="p-3.5 flex items-center gap-3">
                  {route.partner_avatar_url ? (
                    <img
                      src={route.partner_avatar_url}
                      alt={driverName}
                      className="w-12 h-12 rounded-full object-cover border border-ds-gold/45 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#1B1D22] text-ds-gold-bright font-black text-sm flex items-center justify-center border border-ds-gold/45 shrink-0">
                      {driverInitials}
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <h4 className="text-sm font-black truncate">
                      {driverName} · {vehicleCategoryName} {tr(lang, 'Driver', 'ڈرائیور')}
                    </h4>
                    <p className={`text-xs font-semibold truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                      {stopsManifest[0]?.shortName} → {stopsManifest[stopsManifest.length - 1]?.shortName} ·{' '}
                      {stopsManifest.length} {tr(lang, 'Stops', 'اسٹاپس')}
                    </p>
                    <p className={`text-xs font-bold tabular-nums ${isDark ? 'text-ds-gold-bright' : 'text-[#7A5700]'}`}>
                      {tr(lang, 'Selected:', 'منتخب:')}{' '}
                      {selectedSeatLabels ||
                        (openSeats[0]
                          ? `Seat ${openSeats[0].seat_number} (${getSeatPositionLabel(openSeats[0], totalSeats, lang)})`
                          : '1 Seat')}{' '}
                      · {tripDirLabel} · {pkgLabel} · PKR {totalSelectedFare.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 2: Ride Terms & Agreement */}
              <div
                className={`rounded-[20px] border overflow-hidden shadow-sm ${
                  isDark ? 'bg-ds-obsidian-soft border-white/15' : 'bg-white border-[#E4D5B3]'
                }`}
              >
                <div
                  className={`px-4 py-2.5 border-b text-xs sm:text-sm font-black ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-ds-gold-bright'
                      : 'bg-[#F8F4E8] border-[#ECE3CC] text-[#111216]'
                  }`}
                >
                  {tr(lang, 'Ride Terms & Agreement', 'رائیڈ کی شرائط اور ایگریمنٹ')}
                </div>

                <div className="p-4 space-y-3">
                  <h5 className="text-xs sm:text-[13px] font-black">
                    {tr(lang, 'Terms & Ride Guidelines', 'شرائط و ضوابط اور ہدایات')}
                  </h5>

                  <ul className="space-y-2.5 text-xs leading-relaxed">
                    {[
                      {
                        Icon: Clock,
                        title: tr(lang, 'Punctuality:', 'وقت کی پابندی:'),
                        body: tr(
                          lang,
                          `Arrive 5 mins before ${stopsManifest[0]?.time || 'pick-up'}. Driver can only wait 3 minutes.`,
                          `${stopsManifest[0]?.time || 'پک اپ'} سے 5 منٹ پہلے پہنچیں۔ ڈرائیور صرف 3 منٹ انتظار کر سکتا ہے۔`
                        ),
                      },
                      {
                        Icon: Users,
                        title: tr(lang, 'Seat Assignment:', 'مختص سیٹ:'),
                        body: tr(
                          lang,
                          `Please sit in your selected seat (${selectedSeatLabels || `Seat ${openSeats[0]?.seat_number || 1}`}).`,
                          `براہِ کرم اپنی منتخب کردہ سیٹ پر ہی تشریف رکھیں۔`
                        ),
                      },
                      {
                        Icon: Luggage,
                        title: tr(lang, 'Luggage & Space:', 'سامان اور جگہ:'),
                        body: tr(
                          lang,
                          '1 small bag in trunk. No bulky items allowed.',
                          'ڈگی میں 1 چھوٹا بیگ رکھنے کی اجازت ہے۔ بھاری سامان منع ہے۔'
                        ),
                      },
                      {
                        Icon: CigaretteOff,
                        title: tr(lang, 'Co-passenger Etiquette:', 'ہم سفر آداب:'),
                        body: tr(
                          lang,
                          'Keep AC comfortable, no smoking, and respect all co-passengers.',
                          'سگریٹ نوشی منع ہے اور تمام مسافروں کا احترام لازمی ہے۔'
                        ),
                      },
                      {
                        Icon: XCircle,
                        title: tr(lang, 'Cancellation Policy:', 'منسوخی کی پالیسی:'),
                        body: tr(
                          lang,
                          `Free cancellation up to 30 mins before ${stopsManifest[0]?.time || 'departure'}. Late cancellation fee may apply after.`,
                          `روانگی سے 30 منٹ پہلے تک فری کینسلیشن۔ تاخیر پر کینسلیشن چارجز لاگو ہو سکتے ہیں۔`
                        ),
                      },
                      {
                        Icon: CreditCard,
                        title: tr(lang, 'Official Payment & Schedule:', 'سرکاری ادائیگی اور شیڈول:'),
                        body: tr(
                          lang,
                          `Monthly & shared fares (PKR ${totalSelectedFare.toLocaleString()}) must follow PRO RIDER AI official payment rules and schedule.`,
                          `ماہانہ اور شیئرڈ کرایہ (PKR ${totalSelectedFare.toLocaleString()}) صرف PRO RIDER AI کے سرکاری اصولوں اور شیڈول کے مطابق ادا کریں۔`
                        ),
                      },
                      {
                        Icon: AlertTriangle,
                        title: tr(lang, 'Direct Payment Disclaimer:', 'ڈائریکٹ لین دین پر کمپنی بری الذمہ:'),
                        body: tr(
                          lang,
                          'Do NOT pay any direct advance or off-app amount to the driver without prior PRO RIDER AI Admin/Team approval. PRO RIDER AI bears ZERO responsibility for any unauthorized direct transaction.',
                          'ایڈمن یا ٹیم کی پیشگی اجازت کے بغیر ڈرائیور سے براہِ راست ایڈوانس یا کوئی رقم کا لین دین نہ کریں۔ ایسے کسی بھی ذاتی لین دین کی ذمہ داری PRO RIDER AI پر نہیں ہوگی۔'
                        ),
                      },
                      {
                        Icon: HeartHandshake,
                        title: tr(lang, 'Ladies Safety & Respect:', 'خواتین کا خصوصی تحفظ و احترام:'),
                        body: tr(
                          lang,
                          'Special care, respect, and priority protection for ladies passengers are strictly mandatory on every ride. Any misconduct faces strict legal action.',
                          'ہر سفر میں خواتین مسافروں کا خصوصی خیال، احترام اور مکمل تحفظ لازمی ہے۔ کسی بھی بدسلوکی پر سخت قانونی کارروائی کی جائے گی۔'
                        ),
                      },
                    ].map(({ Icon, title, body }) => (
                      <li key={title} className="flex items-start gap-2.5">
                        <Icon className="w-4 h-4 mt-0.5 shrink-0 text-[#9A7114] dark:text-ds-gold-bright" />
                        <p className={isDark ? 'text-zinc-300' : 'text-zinc-700'}>
                          <strong className={isDark ? 'text-white' : 'text-[#111216]'}>{title}</strong> {body}
                        </p>
                      </li>
                    ))}
                  </ul>

                  {/* Interactive Green Agreement Checkbox Box */}
                  <label
                    className={`mt-2 flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      agreedTerms
                        ? isDark
                          ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-100'
                          : 'bg-[#ECF9F1] border-[#6BC490] text-[#113321]'
                        : isDark
                        ? 'bg-white/5 border-white/15 text-zinc-300'
                        : 'bg-[#F5FAF7] border-[#B6DFC6] text-[#1D3B2A]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#16A34A] rounded shrink-0 cursor-pointer"
                    />
                    <span className="text-xs font-bold leading-snug">
                      {tr(
                        lang,
                        'I read and agree to the Ride Agreement, Community Guidelines, and Cancellation Policy.',
                        'میں نے رائیڈ ایگریمنٹ، کمیونٹی گائیڈلائنز اور کینسلیشن پالیسی پڑھ لی ہے اور متفق ہوں۔'
                      )}
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* Footer: [ Cancel ]  [ I Agree & Book (PKR ...) ] */}
            <footer
              className={`px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t flex items-center gap-2.5 shrink-0 ${
                isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
              }`}
            >
              <button
                type="button"
                onClick={() => setAgreementOpen(false)}
                className={`px-5 py-3.5 rounded-xl border text-xs sm:text-sm font-bold shrink-0 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/20 bg-ds-obsidian-elevated text-white hover:border-ds-gold'
                    : 'border-zinc-300 bg-white text-[#111216] hover:border-[#111216]'
                }`}
              >
                {tr(lang, 'Cancel', 'منسوخ')}
              </button>
              <button
                type="button"
                disabled={!agreedTerms}
                onClick={handleConfirmAgreementBook}
                className={`pr-no-recolor flex-1 py-3.5 px-4 rounded-xl text-xs sm:text-sm font-black shadow-md transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed tabular-nums cursor-pointer ${
                  isDark
                    ? 'bg-gradient-to-r from-[#F3D37A] via-[#DBA92F] to-[#B78216] text-[#0D0D10]'
                    : 'bg-[#141519] text-[#F5D680] hover:bg-black'
                }`}
              >
                {tr(
                  lang,
                  `I Agree & Book (PKR ${totalSelectedFare.toLocaleString()})`,
                  `متفق ہوں اور بک کریں (PKR ${totalSelectedFare.toLocaleString()})`
                )}
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Admin Panel Dispatch Call Modal (Direct driver call disabled — routed to Admin Panel) */}
      {adminDispatchDialog?.open && (
        <div className="fixed inset-0 z-[1450] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-3xl border shadow-2xl p-5 space-y-4 ${
              isDark
                ? 'bg-[#12141A] border-ds-gold/45 text-white'
                : 'bg-white border-[#E4D5B3] text-[#111216]'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-ds-gold/15 border border-ds-gold/40 text-ds-gold flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase">
                  {tr(lang, `Admin Panel Ticket #${adminDispatchDialog.ticketRef}`, `ایڈمن پینل ٹکٹ #${adminDispatchDialog.ticketRef}`)}
                </span>
                <h4 className="font-display text-base font-black mt-1 leading-tight">
                  {tr(lang, 'Routed to PRO RIDER Admin Desk', 'کال ایڈمن ڈیسک کو بھیج دی گئی ہے')}
                </h4>
              </div>
            </div>

            <p className={`text-xs leading-relaxed ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
              {tr(
                lang,
                'Direct driver calls stay disabled before booking so no off-app deals occur. Your ticket is with our Admin Dispatch Panel. Once you book & confirm a seat/ride, full In-App Call, Chat, Voice Notes & official schedule payment protection open inside My Rides.',
                'مسافروں کی حفاظت اور ایپ سے باہر ڈیل روکنے کے لیے بکنگ سے پہلے براہِ راست کال بند ہے اور آپ کا ٹکٹ ایڈمن پینل کو بھیج دیا گیا ہے۔ بکنگ اور کنفرمیشن کے بعد My Rides میں محفوظ ان ایپ کال، چیٹ، وائس نوٹ اور آفیشل پیمنٹ شیڈول خودکار کھل جائے گا۔'
              )}
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAdminDispatchDialog(null)}
                className={`px-4 py-2.5 rounded-xl border text-xs font-bold ${
                  isDark ? 'border-white/20 text-zinc-200' : 'border-zinc-300 text-zinc-700'
                }`}
              >
                {tr(lang, 'OK, Got It', 'ٹھیک ہے')}
              </button>
              <button
                type="button"
                onClick={() => triggerExternalUrl(`tel:${ADMIN_HELPLINE_TEL}`)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-ds-gold text-ds-ink text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{tr(lang, `Call Admin (${ADMIN_HELPLINE_DISPLAY})`, `ایڈمن ہیلپ لائن (${ADMIN_HELPLINE_DISPLAY})`)}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
