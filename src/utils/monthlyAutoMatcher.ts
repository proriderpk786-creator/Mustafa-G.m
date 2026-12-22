import type { Booking, DriverRoute, Language } from '../types';
import { OFFICIAL_WHATSAPP_DISPLAY, OFFICIAL_WHATSAPP_E164, extractValidGpsCoord } from './bookingExpiry';
import { isRideEligibleForPartner } from './fleetCategory';

export interface AdminContactInfo {
  displayPhone: string;
  telHref: string;
  whatsappE164: string;
  buildWhatsappUrl: (prefillMessage: string) => string;
}

export function getAdminContactInfo(customPhone?: string | null): AdminContactInfo {
  const raw = String(customPhone || OFFICIAL_WHATSAPP_DISPLAY).trim();
  const digits = raw.replace(/\D/g, '');
  let e164 = OFFICIAL_WHATSAPP_E164;
  let display = OFFICIAL_WHATSAPP_DISPLAY;
  if (digits.length >= 10) {
    if (digits.startsWith('92')) {
      e164 = digits;
      display = `0${digits.slice(2)}`;
    } else if (digits.startsWith('0')) {
      e164 = `92${digits.slice(1)}`;
      display = digits;
    } else {
      e164 = digits;
      display = digits;
    }
  }
  const formattedDisplay =
    display.length === 11 && display.startsWith('03')
      ? `${display.slice(0, 4)}-${display.slice(4)}`
      : display;
  return {
    displayPhone: formattedDisplay,
    telHref: `tel:+${e164}`,
    whatsappE164: e164,
    buildWhatsappUrl: (prefillMessage: string) =>
      `https://wa.me/${e164}?text=${encodeURIComponent(prefillMessage)}`,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Parse 12-hour ("8:30 AM", "05:15 pm") or 24-hour ("08:30", "17:45") time strings
 * into minutes since midnight (0..1439). Returns null if unparseable.
 */
export function parseTimeToMinutes(raw?: string | null): number | null {
  if (!raw) return null;
  const str = String(raw).trim().toLowerCase();
  if (!str || str === 'immediate' || str === 'now') return null;

  const amPmMatch = str.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (amPmMatch) {
    let hours = Number(amPmMatch[1]);
    const mins = Number(amPmMatch[2] || 0);
    const period = amPmMatch[3].toLowerCase();
    if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours < 1 || hours > 12 || mins < 0 || mins > 59) {
      return null;
    }
    if (period === 'am') {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return hours * 60 + mins;
  }

  const h24Match = str.match(/(\d{1,2}):(\d{2})/);
  if (h24Match) {
    const hours = Number(h24Match[1]);
    const mins = Number(h24Match[2]);
    if (Number.isFinite(hours) && Number.isFinite(mins) && hours >= 0 && hours <= 23 && mins >= 0 && mins <= 59) {
      return hours * 60 + mins;
    }
  }
  return null;
}

const DEFAULT_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];

function normalizeDayList(days?: string[] | null): string[] {
  if (!Array.isArray(days) || days.length === 0) return DEFAULT_WEEKDAYS;
  const normalized = days
    .map((d) => String(d || '').trim().toLowerCase().slice(0, 3))
    .filter((d) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(d));
  return normalized.length > 0 ? Array.from(new Set(normalized)) : DEFAULT_WEEKDAYS;
}

function tokenizeAddress(addr?: string | null): Set<string> {
  const stopWords = new Set(['road', 'rd', 'street', 'st', 'sector', 'phase', 'islamabad', 'rawalpindi', 'pakistan', 'near', 'stop', 'chowk', 'main']);
  const tokens = String(addr || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  return new Set(tokens);
}

function addressOverlapRatio(a?: string | null, b?: string | null): number {
  const setA = tokenizeAddress(a);
  const setB = tokenizeAddress(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  setA.forEach((tok) => {
    if (setB.has(tok)) shared += 1;
  });
  return shared / Math.max(1, Math.min(setA.size, setB.size));
}

export interface RoutePointNode {
  lat: number;
  lng: number;
  label: string;
  eta?: string;
  orderIndex: number;
}

function extractRouteNodes(route: DriverRoute): RoutePointNode[] {
  const nodes: RoutePointNode[] = [];
  let idx = 0;
  const startCoord = extractValidGpsCoord(route.start_lat, route.start_lng);
  if (startCoord) {
    nodes.push({
      lat: startCoord.lat,
      lng: startCoord.lng,
      label: route.start_address || 'Start',
      eta: route.pickup_first_time || route.leave_home_time || '08:00 AM',
      orderIndex: idx++,
    });
  }
  const stops = Array.isArray(route.stops) ? [...route.stops].sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
  for (const s of stops) {
    const c = extractValidGpsCoord(s.lat, s.lng);
    if (c) {
      nodes.push({
        lat: c.lat,
        lng: c.lng,
        label: s.address || `Stop ${idx}`,
        eta: s.eta_time || route.pickup_first_time || undefined,
        orderIndex: idx++,
      });
    }
  }
  const endCoord = extractValidGpsCoord(route.end_lat, route.end_lng);
  if (endCoord) {
    nodes.push({
      lat: endCoord.lat,
      lng: endCoord.lng,
      label: route.end_address || 'End',
      eta: route.end_arrival_time || undefined,
      orderIndex: idx++,
    });
  }

  // Also sample polyline points (up to 40 evenly distributed) to catch along-corridor matches between stops
  const poly = Array.isArray(route.route_polyline) ? route.route_polyline : [];
  if (poly.length >= 2) {
    const step = Math.max(1, Math.floor(poly.length / 36));
    const sampled: RoutePointNode[] = [];
    for (let i = 0; i < poly.length; i += step) {
      const pt = poly[i];
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const c = extractValidGpsCoord(pt[0], pt[1]);
      if (!c) continue;
      // Find closest named node for label/eta
      let nearestNamed = nodes[0];
      let minNamedDist = Infinity;
      for (const n of nodes) {
        const d = haversineKm(c.lat, c.lng, n.lat, n.lng);
        if (d < minNamedDist) {
          minNamedDist = d;
          nearestNamed = n;
        }
      }
      sampled.push({
        lat: c.lat,
        lng: c.lng,
        label: nearestNamed?.label || route.start_address || 'Route Stop',
        eta: nearestNamed?.eta,
        orderIndex: i,
      });
    }
    if (sampled.length >= 2) return sampled;
  }

  return nodes;
}

export type AutoMatchTier = 'excellent' | 'good' | 'possible';

export interface MonthlyRouteMatch {
  bookingId: string;
  routeId: string | null;
  partnerId: string;
  partnerName: string;
  partnerPhone?: string | null;
  partnerVehicleName: string;
  partnerVehicleNumber?: string;
  partnerCategoryId?: string;
  routeTitle: string;
  source: 'driver_route' | 'partner_application' | 'nearby_partner';
  score: number; // 0..100
  tier: AutoMatchTier;
  pickupDetourKm: number;
  dropoffDetourKm: number;
  timeDiffMin: number | null;
  returnTimeDiffMin: number | null;
  daysOverlapPct: number;
  seatsAvailable: number;
  seatsRequested: number;
  directionMatched: boolean;
  matchedPickupStop: string;
  matchedDropoffStop: string;
  matchedPickupEta: string;
  route?: DriverRoute;
  applicationId?: string;
  proposedFarePkr?: number | null;
  reasonsEn: string[];
  reasonsUr: string[];
}

export interface MonthlyAutoMatchPair {
  booking: Booking;
  bestMatch: MonthlyRouteMatch;
  alternatives: MonthlyRouteMatch[];
}

export function isMonthlyPickAndDropBooking(booking?: Partial<Booking> | null): boolean {
  if (!booking) return false;
  if (booking.booking_mode === 'schedule') return true;
  if (booking.package_id) return true;
  if (Array.isArray(booking.schedule_days) && booking.schedule_days.length > 0 && booking.booking_mode !== 'go_now') {
    return true;
  }
  return false;
}

/**
 * Core deterministic Route + Timing + Days + Seats auto-matching scorer
 * for a single Monthly Pick & Drop Booking against a published DriverRoute.
 */
export function scoreBookingAgainstRoute(
  booking: Booking,
  route: DriverRoute,
  remainingSeatsOverride?: number
): MonthlyRouteMatch | null {
  if (!booking?.id || !route?.id || route.is_active === false) return null;
  if (!route.partner_id) return null;

  const seatsRequested = Math.max(1, Number(booking.seats_requested || 1));
  const seatsAvailable =
    typeof remainingSeatsOverride === 'number'
      ? remainingSeatsOverride
      : Math.max(0, Number(route.available_seats_count ?? route.total_seats ?? 0));

  // Must have enough open seats
  if (seatsAvailable < seatsRequested) return null;

  // Vehicle eligibility check (monthly pick & drop allows cars/vans, excludes bikes/rickshaws)
  const vehicleEligible = isRideEligibleForPartner({
    bookingMode: booking.booking_mode || 'schedule',
    serviceType: booking.service_type || 'pick_and_drop',
    rideCategoryId: booking.vehicle_category_id,
    rideCategoryName: booking.vehicle_category_name,
    partnerCategoryId: route.vehicle_category_id,
    partnerVehicleName: route.vehicle_name,
    allowUncategorizedForOpenPickAndDrop: true,
    partnerAcceptLowerCategories: true,
  });
  if (!vehicleEligible) return null;

  const reasonsEn: string[] = [];
  const reasonsUr: string[] = [];

  // 1. ROUTE & CORRIDOR PROXIMITY (max 45 pts)
  const pickupCoord = extractValidGpsCoord(booking.pickup_lat, booking.pickup_lng);
  const dropoffCoord = extractValidGpsCoord(booking.dropoff_lat, booking.dropoff_lng);
  const nodes = extractRouteNodes(route);

  let pickupDetourKm = 99;
  let dropoffDetourKm = 99;
  let pickupNode: RoutePointNode | null = null;
  let dropoffNode: RoutePointNode | null = null;
  let directionMatched = true;

  if (pickupCoord && dropoffCoord && nodes.length >= 2) {
    for (const n of nodes) {
      const dPick = haversineKm(pickupCoord.lat, pickupCoord.lng, n.lat, n.lng);
      if (dPick < pickupDetourKm) {
        pickupDetourKm = dPick;
        pickupNode = n;
      }
      const dDrop = haversineKm(dropoffCoord.lat, dropoffCoord.lng, n.lat, n.lng);
      if (dDrop < dropoffDetourKm) {
        dropoffDetourKm = dDrop;
        dropoffNode = n;
      }
    }

    // Check travel direction (pickup should come before dropoff on outbound leg, or route is round-trip)
    if (pickupNode && dropoffNode) {
      if (pickupNode.orderIndex <= dropoffNode.orderIndex) {
        directionMatched = true;
      } else if (route.is_round_trip) {
        directionMatched = true;
      } else {
        directionMatched = false;
      }
    }
  } else {
    // Text fallback if GPS coordinates missing
    const pickText = addressOverlapRatio(booking.pickup_address, route.start_address);
    const dropText = addressOverlapRatio(booking.dropoff_address, route.end_address);
    if (pickText < 0.25 && dropText < 0.25) return null;
    pickupDetourKm = pickText >= 0.5 ? 1.5 : 4.5;
    dropoffDetourKm = dropText >= 0.5 ? 1.5 : 4.5;
  }

  // Hard corridor cutoff: if either pickup or dropoff is > 10 km from the route, not a valid corridor match
  if (pickupDetourKm > 10 || dropoffDetourKm > 10) return null;
  if (!directionMatched && (pickupDetourKm > 2.5 || dropoffDetourKm > 2.5)) return null;

  const avgDetourKm = (pickupDetourKm + dropoffDetourKm) / 2;
  let routeScore = 0;
  if (avgDetourKm <= 1.0) {
    routeScore = 45;
    reasonsEn.push(`On-route (${avgDetourKm.toFixed(1)} km)`);
    reasonsUr.push(`عین روٹ پر (${avgDetourKm.toFixed(1)} کلومیٹر)`);
  } else if (avgDetourKm <= 2.5) {
    routeScore = 38;
    reasonsEn.push(`Nearby corridor (${avgDetourKm.toFixed(1)} km)`);
    reasonsUr.push(`قریبی روٹ (${avgDetourKm.toFixed(1)} کلومیٹر)`);
  } else if (avgDetourKm <= 5.0) {
    routeScore = 28;
    reasonsEn.push(`Short detour (${avgDetourKm.toFixed(1)} km)`);
    reasonsUr.push(`مختصر فاصلہ (${avgDetourKm.toFixed(1)} کلومیٹر)`);
  } else {
    routeScore = 16;
    reasonsEn.push(`Same corridor (${avgDetourKm.toFixed(1)} km)`);
    reasonsUr.push(`اسی کوریڈور پر (${avgDetourKm.toFixed(1)} کلومیٹر)`);
  }
  if (!directionMatched) {
    routeScore = Math.max(8, routeScore - 15);
  }

  // 2. TIMING COMPATIBILITY (max 30 pts)
  const bookingPickupMin = parseTimeToMinutes(booking.pickup_time);
  const routePickupMin = parseTimeToMinutes(
    pickupNode?.eta || route.pickup_first_time || route.leave_home_time
  );
  let timeDiffMin: number | null = null;
  let timingScore = 18; // Neutral default if one side has unspecified time

  if (bookingPickupMin !== null && routePickupMin !== null) {
    timeDiffMin = Math.abs(bookingPickupMin - routePickupMin);
    if (timeDiffMin <= 15) {
      timingScore = 30;
      reasonsEn.push(`Exact timing (±${timeDiffMin} min)`);
      reasonsUr.push(`عین وقت مطابقت (±${timeDiffMin} منٹ)`);
    } else if (timeDiffMin <= 30) {
      timingScore = 24;
      reasonsEn.push(`Close timing (±${timeDiffMin} min)`);
      reasonsUr.push(`قریبی ٹائمنگ (±${timeDiffMin} منٹ)`);
    } else if (timeDiffMin <= 60) {
      timingScore = 16;
      reasonsEn.push(`Timing diff ±${timeDiffMin} min`);
      reasonsUr.push(`ٹائمنگ فرق ±${timeDiffMin} منٹ`);
    } else if (timeDiffMin <= 90) {
      timingScore = 8;
      reasonsEn.push(`Shift diff ±${timeDiffMin} min`);
      reasonsUr.push(`شفٹ فرق ±${timeDiffMin} منٹ`);
    } else if (timeDiffMin <= 150) {
      timingScore = 3;
    } else {
      // > 2.5 hours timing mismatch: reject unless route is super close
      return null;
    }
  }

  let returnTimeDiffMin: number | null = null;
  if (booking.return_journey) {
    const bookingRetMin = parseTimeToMinutes(booking.expected_dropoff_time);
    const routeRetMin = parseTimeToMinutes(route.return_departure_time);
    if (route.is_round_trip && bookingRetMin !== null && routeRetMin !== null) {
      returnTimeDiffMin = Math.abs(bookingRetMin - routeRetMin);
      if (returnTimeDiffMin <= 30) {
        timingScore = Math.min(30, timingScore + 3);
        reasonsEn.push('Return timing matches');
        reasonsUr.push('واپسی کی ٹائمنگ مطابقت');
      } else if (returnTimeDiffMin > 90) {
        timingScore = Math.max(0, timingScore - 6);
      }
    } else if (!route.is_round_trip) {
      timingScore = Math.max(0, timingScore - 5);
    }
  }

  // 3. SCHEDULE DAYS OVERLAP (max 15 pts)
  const bDays = normalizeDayList(booking.schedule_days);
  const rDays = normalizeDayList(route.schedule_days);
  const rDaySet = new Set(rDays);
  const sharedDays = bDays.filter((d) => rDaySet.has(d)).length;
  const daysOverlapPct = Math.round((sharedDays / Math.max(1, bDays.length)) * 100);
  const daysScore = Math.round((daysOverlapPct / 100) * 15);
  if (daysOverlapPct >= 80) {
    reasonsEn.push(`${daysOverlapPct}% schedule days match`);
    reasonsUr.push(`${daysOverlapPct}% شیڈول دن مطابقت`);
  }

  // 4. SEATS + SERVICE BONUS (max 10 pts)
  let serviceBonus = 6;
  const routeServices = Array.isArray(route.service_types) ? route.service_types : ['pick_and_drop'];
  if (routeServices.includes(booking.service_type)) {
    serviceBonus += 4;
  }
  reasonsEn.push(`${seatsAvailable} seat${seatsAvailable === 1 ? '' : 's'} free`);
  reasonsUr.push(`${seatsAvailable} سیٹ دستیاب`);

  const totalScore = Math.max(0, Math.min(100, Math.round(routeScore + timingScore + daysScore + serviceBonus)));
  if (totalScore < 42) return null;

  const tier: AutoMatchTier = totalScore >= 78 ? 'excellent' : totalScore >= 60 ? 'good' : 'possible';

  return {
    bookingId: booking.id,
    routeId: route.id,
    partnerId: route.partner_id,
    partnerName: route.partner_name || 'Verified Captain',
    partnerPhone: route.partner_phone || route.partner_whatsapp || null,
    partnerVehicleName: route.vehicle_name || 'Car',
    partnerVehicleNumber: route.vehicle_number || '',
    partnerCategoryId: route.vehicle_category_id,
    routeTitle: route.title || `${route.start_address} → ${route.end_address}`,
    source: 'driver_route',
    score: totalScore,
    tier,
    pickupDetourKm: Number(pickupDetourKm.toFixed(1)),
    dropoffDetourKm: Number(dropoffDetourKm.toFixed(1)),
    timeDiffMin,
    returnTimeDiffMin,
    daysOverlapPct,
    seatsAvailable,
    seatsRequested,
    directionMatched,
    matchedPickupStop: pickupNode?.label || route.start_address || 'Route Pickup',
    matchedDropoffStop: dropoffNode?.label || route.end_address || 'Route Drop-off',
    matchedPickupEta: pickupNode?.eta || route.pickup_first_time || route.leave_home_time || booking.pickup_time || '08:30 AM',
    route,
    reasonsEn: reasonsEn.slice(0, 4),
    reasonsUr: reasonsUr.slice(0, 4),
  };
}

/**
 * Fallback scorer for Monthly Pick & Drop driver applications or nearby approved partners
 * who haven't published a formal DriverRoute yet.
 */
function scorePartnerApplicationForBooking(booking: Booking, partners: any[]): MonthlyRouteMatch[] {
  const results: MonthlyRouteMatch[] = [];
  const pickupCoord = extractValidGpsCoord(booking.pickup_lat, booking.pickup_lng);
  const seatsRequested = Math.max(1, Number(booking.seats_requested || 1));

  // 1. Score explicit monthly applications submitted by drivers for this booking
  const apps = Array.isArray(booking.applications)
    ? booking.applications.filter((a) => a && a.status === 'pending')
    : [];
  const seenPartnerIds = new Set<string>();

  for (const app of apps) {
    if (!app.partner_id || seenPartnerIds.has(app.partner_id)) continue;
    seenPartnerIds.add(app.partner_id);
    const partnerRec = partners.find(
      (p) =>
        String(p.user_id || p.id || p.cloud_uid || '') === String(app.partner_id)
    );
    const distKm =
      typeof app.distance_to_pickup_km === 'number' && Number.isFinite(app.distance_to_pickup_km)
        ? Number(app.distance_to_pickup_km.toFixed(1))
        : pickupCoord && partnerRec && Number.isFinite(Number(partnerRec.current_lat)) && Number.isFinite(Number(partnerRec.current_lng))
        ? Number(haversineKm(pickupCoord.lat, pickupCoord.lng, Number(partnerRec.current_lat), Number(partnerRec.current_lng)).toFixed(1))
        : 3.0;

    const ratingBoost = Math.min(10, Math.round(Number(partnerRec?.avg_rating || 4.5) * 2));
    const distScore = distKm <= 2 ? 40 : distKm <= 5 ? 32 : distKm <= 10 ? 22 : 12;
    const score = Math.min(96, 32 + distScore + ratingBoost);

    results.push({
      bookingId: booking.id,
      routeId: null,
      partnerId: app.partner_id,
      partnerName: app.partner_name || partnerRec?.full_name || 'Pro Partner',
      partnerPhone: app.partner_phone || partnerRec?.phone || null,
      partnerVehicleName: app.partner_vehicle_name || partnerRec?.vehicle_name || 'Verified Car',
      partnerVehicleNumber: app.partner_vehicle_number || partnerRec?.vehicle_number || '',
      partnerCategoryId: partnerRec?.vehicle_category_id || booking.vehicle_category_id || undefined,
      routeTitle: `${booking.pickup_address.split(',')[0]} → ${booking.dropoff_address.split(',')[0]}`,
      source: 'partner_application',
      score,
      tier: score >= 78 ? 'excellent' : score >= 60 ? 'good' : 'possible',
      pickupDetourKm: distKm,
      dropoffDetourKm: 0,
      timeDiffMin: 0,
      returnTimeDiffMin: 0,
      daysOverlapPct: 100,
      seatsAvailable: Math.max(seatsRequested, Number(partnerRec?.seating_capacity || 4)),
      seatsRequested,
      directionMatched: true,
      matchedPickupStop: booking.pickup_address,
      matchedDropoffStop: booking.dropoff_address,
      matchedPickupEta: booking.pickup_time || '08:30 AM',
      applicationId: app.id,
      proposedFarePkr: app.proposed_fare_pkr ?? booking.proposed_fare_pkr,
      reasonsEn: [
        'Driver applied for your exact schedule',
        `${distKm} km from pickup`,
        'Exact timing & days ready',
      ],
      reasonsUr: [
        'ڈرائیور نے آپ کے شیڈول پر اپلائی کیا ہے',
        `پک اپ سے ${distKm} کلومیٹر فاصلے پر`,
        'وقت اور دن مکمل مطابقت',
      ],
    });
  }

  // 2. Score nearby approved partners who match vehicle eligibility (helpful when routes aren't published yet)
  if (pickupCoord && Array.isArray(partners) && partners.length > 0) {
    for (const p of partners) {
      const pid = String(p.user_id || p.cloud_uid || p.id || '').trim();
      if (!pid || seenPartnerIds.has(pid)) continue;
      if (p.verification_status !== 'approved') continue;
      if (p.status === 'suspended') continue;
      const eligible = isRideEligibleForPartner({
        bookingMode: booking.booking_mode || 'schedule',
        serviceType: booking.service_type || 'pick_and_drop',
        rideCategoryId: booking.vehicle_category_id,
        rideCategoryName: booking.vehicle_category_name,
        partnerCategoryId: p.vehicle_category_id,
        partnerVehicleName: p.vehicle_name,
        allowUncategorizedForOpenPickAndDrop: true,
        partnerAcceptLowerCategories: true,
      });
      if (!eligible) continue;
      const seats = Math.max(1, Number(p.seating_capacity || 4));
      if (seats < seatsRequested) continue;

      const pCoord = extractValidGpsCoord(p.current_lat, p.current_lng);
      if (!pCoord) continue;
      const distKm = Number(haversineKm(pickupCoord.lat, pickupCoord.lng, pCoord.lat, pCoord.lng).toFixed(1));
      if (distKm > 12) continue;

      seenPartnerIds.add(pid);
      const distScore = distKm <= 2 ? 36 : distKm <= 5 ? 28 : distKm <= 8 ? 20 : 14;
      const onlineBonus = p.is_online ? 14 : 6;
      const score = Math.min(82, 22 + distScore + onlineBonus);
      if (score < 48) continue;

      results.push({
        bookingId: booking.id,
        routeId: null,
        partnerId: pid,
        partnerName: p.full_name || 'Approved Captain',
        partnerPhone: p.phone || p.whatsapp || null,
        partnerVehicleName: p.vehicle_name || 'Car',
        partnerVehicleNumber: p.vehicle_number || '',
        partnerCategoryId: p.vehicle_category_id,
        routeTitle: `${p.operating_city || 'Nearby'} Approved Captain`,
        source: 'nearby_partner',
        score,
        tier: score >= 78 ? 'excellent' : score >= 60 ? 'good' : 'possible',
        pickupDetourKm: distKm,
        dropoffDetourKm: distKm,
        timeDiffMin: null,
        returnTimeDiffMin: null,
        daysOverlapPct: 100,
        seatsAvailable: seats,
        seatsRequested,
        directionMatched: true,
        matchedPickupStop: booking.pickup_address,
        matchedDropoffStop: booking.dropoff_address,
        matchedPickupEta: booking.pickup_time || '08:30 AM',
        reasonsEn: [
          `Approved captain ${distKm} km away`,
          p.is_online ? 'Currently online' : 'Verified Pick & Drop vehicle',
        ],
        reasonsUr: [
          `تصدیق شدہ کیپٹن ${distKm} کلومیٹر پر`,
          p.is_online ? 'اس وقت آن لائن ہیں' : 'پک اینڈ ڈراپ کے لیے اہل گاڑی',
        ],
      });
    }
  }

  return results;
}

/**
 * Find the best Auto-Matched Driver Routes (and eligible applicants/partners)
 * for a specific Monthly Pick & Drop booking.
 */
export function findBestMatchesForBooking(
  booking: Booking,
  driverRoutes: DriverRoute[],
  partners: any[] = []
): MonthlyRouteMatch[] {
  const matches: MonthlyRouteMatch[] = [];
  const seenKey = new Set<string>();

  for (const rt of driverRoutes || []) {
    const m = scoreBookingAgainstRoute(booking, rt);
    if (m) {
      const k = `${m.partnerId}:${m.routeId || 'none'}`;
      if (!seenKey.has(k)) {
        seenKey.add(k);
        matches.push(m);
      }
    }
  }

  const fallbackMatches = scorePartnerApplicationForBooking(booking, partners);
  for (const fm of fallbackMatches) {
    // Don't duplicate a partner who already has a higher-scoring formal DriverRoute match
    const existingForPartner = matches.find((m) => m.partnerId === fm.partnerId);
    if (existingForPartner) {
      if (fm.source === 'partner_application' && fm.applicationId) {
        existingForPartner.applicationId = fm.applicationId;
        existingForPartner.score = Math.min(100, existingForPartner.score + 8);
        existingForPartner.tier = existingForPartner.score >= 78 ? 'excellent' : existingForPartner.score >= 60 ? 'good' : 'possible';
        if (!existingForPartner.reasonsEn.includes('Driver also applied')) {
          existingForPartner.reasonsEn.unshift('Driver also applied');
          existingForPartner.reasonsUr.unshift('ڈرائیور نے خود بھی اپلائی کیا');
        }
      }
      continue;
    }
    matches.push(fm);
  }

  return matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.pickupDetourKm - b.pickupDetourKm;
  });
}

/**
 * Score an incoming Monthly Pick & Drop request against a specific Driver's own published routes.
 * Used on the Driver/Partner portal to highlight auto-matched monthly passengers!
 */
export function findBestRouteMatchForDriver(
  booking: Booking,
  myRoutes: DriverRoute[]
): MonthlyRouteMatch | null {
  if (!isMonthlyPickAndDropBooking(booking) || !Array.isArray(myRoutes) || myRoutes.length === 0) {
    return null;
  }
  let best: MonthlyRouteMatch | null = null;
  for (const rt of myRoutes) {
    const m = scoreBookingAgainstRoute(booking, rt);
    if (m && (!best || m.score > best.score)) {
      best = m;
    }
  }
  return best;
}

/**
 * Global Seat-Aware Greedy Auto-Matching Solver for Admin Hub.
 * Pairs unassigned Monthly Pick & Drop bookings with the highest-scoring Driver Routes
 * (or eligible applicants/partners) while respecting each route's remaining seat capacity!
 */
export function computeGlobalMonthlyAutoMatches(
  bookings: Booking[],
  driverRoutes: DriverRoute[],
  partners: any[] = []
): {
  unmatchedMonthlyBookings: Booking[];
  pairs: MonthlyAutoMatchPair[];
  unpairableBookings: Booking[];
  avgScore: number;
} {
  const unmatchedMonthlyBookings = (bookings || []).filter(
    (b) =>
      b?.id &&
      isMonthlyPickAndDropBooking(b) &&
      !b.partner_id &&
      ['searching', 'negotiating'].includes(String(b.status || '').toLowerCase())
  );

  // Track dynamic remaining seat capacity per route so batch matching never overbooks a vehicle
  const remainingSeatsByRoute = new Map<string, number>();
  for (const rt of driverRoutes || []) {
    if (rt?.id && rt.is_active !== false) {
      remainingSeatsByRoute.set(
        rt.id,
        Math.max(0, Number(rt.available_seats_count ?? rt.total_seats ?? 0))
      );
    }
  }

  // Build candidate lists per booking
  const candidatesByBooking = new Map<string, MonthlyRouteMatch[]>();
  for (const b of unmatchedMonthlyBookings) {
    candidatesByBooking.set(b.id, findBestMatchesForBooking(b, driverRoutes, partners));
  }

  // Sort bookings so highest-confidence matches get assigned first (greedy optimal pairing)
  const orderedBookings = [...unmatchedMonthlyBookings].sort((a, b) => {
    const aTop = candidatesByBooking.get(a.id)?.[0]?.score ?? 0;
    const bTop = candidatesByBooking.get(b.id)?.[0]?.score ?? 0;
    return bTop - aTop;
  });

  const pairs: MonthlyAutoMatchPair[] = [];
  const unpairableBookings: Booking[] = [];

  for (const b of orderedBookings) {
    const seatsReq = Math.max(1, Number(b.seats_requested || 1));
    const allCands = candidatesByBooking.get(b.id) || [];
    const feasible = allCands.filter((c) => {
      if (!c.routeId) return true;
      const rem = remainingSeatsByRoute.get(c.routeId) ?? 0;
      return rem >= seatsReq;
    });

    if (feasible.length === 0) {
      unpairableBookings.push(b);
      continue;
    }

    const bestMatch = feasible[0];
    if (bestMatch.routeId) {
      const prevRem = remainingSeatsByRoute.get(bestMatch.routeId) ?? bestMatch.seatsAvailable;
      remainingSeatsByRoute.set(bestMatch.routeId, Math.max(0, prevRem - seatsReq));
    }

    pairs.push({
      booking: b,
      bestMatch,
      alternatives: feasible.slice(1, 4),
    });
  }

  const avgScore =
    pairs.length > 0
      ? Math.round(pairs.reduce((acc, p) => acc + p.bestMatch.score, 0) / pairs.length)
      : 0;

  return {
    unmatchedMonthlyBookings,
    pairs,
    unpairableBookings,
    avgScore,
  };
}

export function formatMatchScoreBadgeText(match: MonthlyRouteMatch, lang: Language): string {
  const timePart =
    match.timeDiffMin !== null
      ? lang === 'ur'
        ? `±${match.timeDiffMin} منٹ`
        : `±${match.timeDiffMin}m`
      : '';
  const distPart = `${match.pickupDetourKm} km`;
  return lang === 'ur'
    ? `آٹو میچ ${match.score}% · ${distPart}${timePart ? ` · ${timePart}` : ''}`
    : `Auto-Match ${match.score}% · ${distPart}${timePart ? ` · ${timePart}` : ''}`;
}
