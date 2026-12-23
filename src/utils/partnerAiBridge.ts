import type { Booking, DriverRoute, DriverRouteSeat, MapPoint } from '../types';

export type PartnerRouteRideServiceId = 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';

export interface PartnerRoutePrefillDraft {
  title?: string;
  pickup: MapPoint;
  dropoff: MapPoint;
  waypoints?: Array<{ point: MapPoint; time: string }>;
  pickupTime: string;
  endArrivalTime: string;
  returnDepartureTime: string;
  returnArrivalTime: string;
  isRoundTrip: boolean;
  scheduleDays: string[];
  packageDays: number;
  perPassengerFarePkr?: number;
  serviceTypes: PartnerRouteRideServiceId[];
  totalSeats: number;
  seats: DriverRouteSeat[];
  distanceKm: number;
  durationMin: number;
  polyline: Array<[number, number]>;
}

export type PartnerRouteAiCommand =
  | { type: 'open_route_details'; routeId: string; route?: DriverRoute }
  | { type: 'open_route_builder' }
  | { type: 'prefill_route_builder'; draft: PartnerRoutePrefillDraft }
  | { type: 'edit_route'; routeId: string; route?: DriverRoute }
  | { type: 'refresh_routes'; highlightRouteId?: string };

export interface PartnerRideDetailsAiCommand {
  type: 'open_ride_details';
  booking: Booking;
}

const ROUTE_AI_EVENT = 'pr:partner-route-ai-action';
const RIDE_DETAILS_AI_EVENT = 'pr:partner-ride-details-action';

let pendingRouteAiCommand: { cmd: PartnerRouteAiCommand; expiresAt: number } | null = null;
let pendingRideDetailsAiCommand: { cmd: PartnerRideDetailsAiCommand; expiresAt: number } | null = null;

export function dispatchPartnerRouteAiCommand(cmd: PartnerRouteAiCommand) {
  pendingRouteAiCommand = { cmd, expiresAt: Date.now() + 12000 };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<PartnerRouteAiCommand>(ROUTE_AI_EVENT, { detail: cmd }));
  }
}

export function peekPendingPartnerRouteAiCommand(): PartnerRouteAiCommand | null {
  if (!pendingRouteAiCommand) return null;
  if (Date.now() > pendingRouteAiCommand.expiresAt) {
    pendingRouteAiCommand = null;
    return null;
  }
  return pendingRouteAiCommand.cmd;
}

export function clearPendingPartnerRouteAiCommand() {
  pendingRouteAiCommand = null;
}

export function subscribePartnerRouteAiCommand(
  handler: (cmd: PartnerRouteAiCommand) => void
): () => void {
  const onEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<PartnerRouteAiCommand>)?.detail;
    if (detail) {
      handler(detail);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(ROUTE_AI_EVENT, onEvent);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(ROUTE_AI_EVENT, onEvent);
    }
  };
}

export function dispatchPartnerRideDetailsAiCommand(cmd: PartnerRideDetailsAiCommand) {
  pendingRideDetailsAiCommand = { cmd, expiresAt: Date.now() + 12000 };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<PartnerRideDetailsAiCommand>(RIDE_DETAILS_AI_EVENT, { detail: cmd }));
  }
}

export function consumePendingPartnerRideDetailsAiCommand(): PartnerRideDetailsAiCommand | null {
  if (!pendingRideDetailsAiCommand) return null;
  const current = pendingRideDetailsAiCommand;
  pendingRideDetailsAiCommand = null;
  if (Date.now() > current.expiresAt) return null;
  return current.cmd;
}

export function subscribePartnerRideDetailsAiCommand(
  handler: (cmd: PartnerRideDetailsAiCommand) => void
): () => void {
  const onEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<PartnerRideDetailsAiCommand>)?.detail;
    if (detail) {
      pendingRideDetailsAiCommand = null;
      handler(detail);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(RIDE_DETAILS_AI_EVENT, onEvent);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(RIDE_DETAILS_AI_EVENT, onEvent);
    }
  };
}
