import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Route as RouteIcon, X } from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { useTheme } from '../contexts/ThemeContext';
import { tr } from '../i18n/translations';
import type {
  DriverRoute,
  Language,
  MapPoint,
  PublicConfig,
  SeatGender,
  ServiceType,
} from '../types';
import { apiRequest } from '../utils/api';
import { DriverRouteCard, DriverRouteDetailModal } from './DriverRouteSharedViews';
import { normalizeSeatGrid } from './SeatMapSelector';

export interface RouteSeatHandoffSelection {
  route: DriverRoute;
  seatNumbers: number[];
  gender: SeatGender;
  serviceType: ServiceType;
  proposedFarePerRidePkr?: number;
  tripDirection?: 'morning' | 'return' | 'both';
  bookingPackageType?: 'daily' | 'monthly';
  packageDays?: number;
  directConfirmBooked?: boolean;
}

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
  initialRouteId?: string | null;
  onSelectSeatForStandardBooking?: (selection: RouteSeatHandoffSelection) => void;
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function enrichRouteCorridor(
  rt: DriverRoute,
  pickup: MapPoint | null,
  dropoff: MapPoint | null
): DriverRoute {
  const firstTime = rt.pickup_first_time || rt.leave_home_time || '8:30 AM';
  const pts: Array<{ address: string; lat: number; lng: number; eta: string }> = [
    {
      address: rt.start_address,
      lat: Number(rt.start_lat),
      lng: Number(rt.start_lng),
      eta: firstTime,
    },
    ...(rt.stops || []).map((s) => ({
      address: s.address,
      lat: Number(s.lat),
      lng: Number(s.lng),
      eta: s.eta_time || firstTime,
    })),
    {
      address: rt.end_address,
      lat: Number(rt.end_lat),
      lng: Number(rt.end_lng),
      eta: rt.end_arrival_time || '9:15 AM',
    },
  ];

  let matchedPickup = pts[0];
  let matchedDropoff = pts[pts.length - 1];
  let pickupDist = 0;
  let dropoffDist = 0;

  if (pickup) {
    let bestD = Infinity;
    for (const p of pts) {
      const d = haversineKm(pickup.lat, pickup.lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        matchedPickup = p;
      }
    }
    pickupDist = Number(bestD.toFixed(1));
  }
  if (dropoff) {
    let bestD = Infinity;
    for (const p of pts) {
      const d = haversineKm(dropoff.lat, dropoff.lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        matchedDropoff = p;
      }
    }
    dropoffDist = Number(bestD.toFixed(1));
  }

  const isCorridorClose =
    typeof rt.corridor_matched === 'boolean'
      ? rt.corridor_matched
      : pickup && dropoff
      ? pickupDist <= 12 && dropoffDist <= 12
      : true;

  return {
    ...rt,
    seats: normalizeSeatGrid(rt.seats || [], rt.total_seats || 4),
    matched_pickup_stop: rt.matched_pickup_stop || matchedPickup.address,
    matched_dropoff_stop: rt.matched_dropoff_stop || matchedDropoff.address,
    matched_pickup_eta: rt.matched_pickup_eta || matchedPickup.eta,
    matched_dropoff_eta: rt.matched_dropoff_eta || matchedDropoff.eta,
    pickup_distance_to_route_km: rt.pickup_distance_to_route_km ?? pickupDist,
    dropoff_distance_to_route_km: rt.dropoff_distance_to_route_km ?? dropoffDist,
    corridor_matched: isCorridorClose,
  };
}

export const PassengerRouteBrowserModal: React.FC<PassengerRouteBrowserModalProps> = ({
  open,
  onClose,
  lang = 'en',
  config,
  pickup,
  dropoff,
  serviceType,
  packageDays,
  isRoundTrip,
  initialRouteId = null,
  onSelectSeatForStandardBooking,
}) => {
  const { isDark } = useTheme();
  const { driverRoutes } = useFirebase();

  const [routes, setRoutes] = useState<DriverRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');
  const [routeViewScope, setRouteViewScope] = useState<'matched' | 'all'>('all');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const loadMatchingRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (pickup && dropoff) {
        qs.set('pickupLat', String(pickup.lat));
        qs.set('pickupLng', String(pickup.lng));
        qs.set('dropoffLat', String(dropoff.lat));
        qs.set('dropoffLng', String(dropoff.lng));
      }
      qs.set('serviceType', 'all');
      qs.set('includeAll', '1');
      qs.set('seatsRequested', '1');
      qs.set('packageDays', String(packageDays || 22));
      qs.set('isRoundTrip', isRoundTrip ? '1' : '0');

      const data = await apiRequest<{ routes: DriverRoute[] }>(`/api/routes/search?${qs.toString()}`);
      setRoutes(Array.isArray(data?.routes) ? data.routes : []);
    } catch {
      setRoutes([]);
    } finally {
      setLoading(false);
    }
  }, [pickup, dropoff, packageDays, isRoundTrip]);

  useEffect(() => {
    if (!open) return;
    setSelectedRouteId(initialRouteId || null);
    setRouteViewScope(pickup && dropoff ? 'matched' : 'all');
    void loadMatchingRoutes();
  }, [open, initialRouteId, pickup, dropoff, loadMatchingRoutes]);

  useEffect(() => {
    if (!open) return;
    const onSeatUpdated = () => {
      void loadMatchingRoutes();
    };
    window.addEventListener('pr:route-seat-updated', onSeatUpdated);
    return () => window.removeEventListener('pr:route-seat-updated', onSeatUpdated);
  }, [open, loadMatchingRoutes]);

  const serviceFilteredRoutes = useMemo(() => {
    const byId = new Map<string, DriverRoute>();
    for (const r of routes) {
      if (!r?.id || r.is_active === false) continue;
      byId.set(r.id, enrichRouteCorridor(r, pickup, dropoff));
    }
    for (const cr of driverRoutes) {
      if (!cr?.id || cr.is_active === false) continue;
      const existing = byId.get(cr.id);
      if (existing) {
        byId.set(
          cr.id,
          enrichRouteCorridor(
            {
              ...existing,
              seats: Array.isArray(cr.seats) && cr.seats.length > 0 ? cr.seats : existing.seats,
            },
            pickup,
            dropoff
          )
        );
      } else {
        byId.set(cr.id, enrichRouteCorridor(cr, pickup, dropoff));
      }
    }

    return Array.from(byId.values())
      .filter((rt) =>
        serviceFilter === 'all' ? true : (rt.service_types || []).includes(serviceFilter)
      )
      .sort((a, b) => {
        if (Boolean(a.corridor_matched) !== Boolean(b.corridor_matched)) {
          return a.corridor_matched ? -1 : 1;
        }
        const distA = Number(a.pickup_distance_to_route_km || 0) + Number(a.dropoff_distance_to_route_km || 0);
        const distB = Number(b.pickup_distance_to_route_km || 0) + Number(b.dropoff_distance_to_route_km || 0);
        if (pickup && dropoff && distA !== distB) return distA - distB;
        return Number(b.available_seats_count || 0) - Number(a.available_seats_count || 0);
      });
  }, [routes, driverRoutes, pickup, dropoff, serviceFilter]);

  const matchedCorridorRoutes = useMemo(
    () => (pickup && dropoff ? serviceFilteredRoutes.filter((r) => Boolean(r.corridor_matched)) : serviceFilteredRoutes),
    [serviceFilteredRoutes, pickup, dropoff]
  );

  const effectiveScope: 'matched' | 'all' =
    !pickup || !dropoff
      ? 'all'
      : routeViewScope === 'matched' && matchedCorridorRoutes.length === 0
      ? 'all'
      : routeViewScope;

  const combinedRoutes = useMemo(
    () => (effectiveScope === 'matched' ? matchedCorridorRoutes : serviceFilteredRoutes),
    [effectiveScope, matchedCorridorRoutes, serviceFilteredRoutes]
  );

  const selectedRoute = useMemo(
    () => combinedRoutes.find((r) => r.id === selectedRouteId) || null,
    [combinedRoutes, selectedRouteId]
  );

  const fleetList = config?.fleet || [];

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div
          className={`w-full h-[94dvh] sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl rounded-t-[26px] sm:rounded-[26px] border shadow-2xl flex flex-col overflow-hidden ${
            isDark
              ? 'bg-[#0F1014] border-white/15 text-white'
              : 'bg-[#FAF8F2] border-[#E4D5B3] text-[#111216]'
          }`}
        >
          {/* Header Bar */}
          <header
            className={`px-4 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
              isDark ? 'bg-[#14161B] border-white/10' : 'bg-white border-[#EFE8D7]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="pr-no-recolor w-9 h-9 rounded-xl bg-[#141519] text-[#F2C94C] flex items-center justify-center shrink-0">
                <RouteIcon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black uppercase tracking-wide truncate">
                  {tr(lang, `Active Driver Routes (${combinedRoutes.length})`, `فعال ڈرائیور روٹس (${combinedRoutes.length})`)}
                </h2>
                <p className={`text-[11px] font-semibold truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {pickup && dropoff && matchedCorridorRoutes.length > 0
                    ? tr(
                        lang,
                        `${matchedCorridorRoutes.length} routes match your corridor`,
                        `آپ کے راستے پر ${matchedCorridorRoutes.length} روٹس دستیاب ہیں`
                      )
                    : tr(lang, 'Verified captains with live seats & stops', 'تصدیق شدہ کیپٹنز اور لائیو سیٹیں')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Close', 'بند کریں')}
              className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                isDark
                  ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                  : 'border-zinc-200 bg-zinc-50 text-[#111216] hover:bg-zinc-100'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          {/* Filter Strip (Identical to Driver's Active Driver Routes Bar) */}
          <div
            className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 flex-wrap shrink-0 ${
              isDark ? 'bg-[#14161B]/80 border-white/10' : 'bg-white/90 border-[#EFE8D7]'
            }`}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', en: 'All', ur: 'تمام' },
                  { id: 'pick_and_drop', en: 'Pick & Drop', ur: 'پک اینڈ ڈراپ' },
                  { id: 'ride_sharing', en: 'Shared', ur: 'شیئرڈ' },
                  { id: 'fuel_sharing', en: 'Fuel Share', ur: 'فیول شیئر' },
                ] as const
              ).map((f) => {
                const active = serviceFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setServiceFilter(f.id)}
                    className={`pr-no-recolor px-3 py-1 rounded-full border text-[11px] font-extrabold whitespace-nowrap transition-colors ${
                      active
                        ? isDark
                          ? 'bg-ds-gold text-ds-obsidian border-ds-gold'
                          : 'bg-[#141519] text-white border-[#141519]'
                        : isDark
                        ? 'bg-ds-obsidian-soft border-white/15 text-zinc-300 hover:border-ds-gold/50'
                        : 'bg-white border-zinc-300 text-zinc-700 hover:border-[#C59B38]'
                    }`}
                  >
                    {tr(lang, f.en, f.ur)}
                  </button>
                );
              })}
            </div>

            {pickup && dropoff && matchedCorridorRoutes.length > 0 && (
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRouteViewScope('matched')}
                  className={`px-2.5 py-1 rounded-full font-bold transition-colors ${
                    effectiveScope === 'matched'
                      ? 'bg-[#FBF2DA] text-[#5B4514] border border-[#E2C67E]'
                      : isDark
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-500 hover:text-[#111216]'
                  }`}
                >
                  {tr(lang, 'Matched', 'میچنگ')} ({matchedCorridorRoutes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRouteViewScope('all')}
                  className={`px-2.5 py-1 rounded-full font-bold transition-colors ${
                    effectiveScope === 'all'
                      ? 'bg-[#FBF2DA] text-[#5B4514] border border-[#E2C67E]'
                      : isDark
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-500 hover:text-[#111216]'
                  }`}
                >
                  {tr(lang, 'All', 'تمام')} ({serviceFilteredRoutes.length})
                </button>
              </div>
            )}
          </div>

          {/* Scrollable Active Driver Routes Feed */}
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
            {loading && combinedRoutes.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-bold text-ds-text-muted">
                <Loader2 className="w-5 h-5 animate-spin text-[#D4A017]" />
                <span>{tr(lang, 'Loading live driver routes...', 'لائیو ڈرائیور روٹس لوڈ ہو رہے ہیں...')}</span>
              </div>
            ) : combinedRoutes.length === 0 ? (
              <div
                className={`rounded-[20px] border border-dashed p-8 text-center space-y-2 ${
                  isDark ? 'border-white/15 bg-ds-obsidian-soft' : 'border-[#DECFA9] bg-white'
                }`}
              >
                <p className="text-sm font-black">
                  {tr(lang, 'No Active Driver Routes Found', 'ابھی کوئی فعال ڈرائیور روٹ دستیاب نہیں')}
                </p>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tr(
                    lang,
                    'Try switching filter to All or schedule a custom ride to receive driver offers.',
                    'فلٹر تبدیل کر کے تمام روٹس دیکھیں یا اپنی شیڈول رائیڈ پبلش کریں۔'
                  )}
                </p>
              </div>
            ) : (
              combinedRoutes.map((rt) => (
                <DriverRouteCard
                  key={rt.id}
                  route={rt}
                  lang={lang}
                  mode="passenger"
                  fleetCategories={fleetList}
                  onViewDetails={(selected) => setSelectedRouteId(selected.id)}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Unified ROUTE DETAILS Screen (Attachment 1) */}
      <DriverRouteDetailModal
        route={selectedRoute}
        onClose={() => setSelectedRouteId(null)}
        lang={lang}
        mode="passenger"
        fleetCategories={fleetList}
        defaultServiceType={serviceType}
        passengerPickup={pickup}
        passengerDropoff={dropoff}
        onBookSeats={(payload) => {
          onSelectSeatForStandardBooking?.(payload);
          setSelectedRouteId(null);
          onClose();
        }}
      />
    </>
  );
};
