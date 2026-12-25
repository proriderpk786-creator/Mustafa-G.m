import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const handlerStack: Array<{ id: symbol; fn: BackHandler }> = [];

export function hasInAppHistorySentinel(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.history.state && window.history.state.prBackSentinel === true);
  } catch {
    return false;
  }
}

export function pushInAppHistoryState(): void {
  if (typeof window === 'undefined') return;
  if (hasInAppHistorySentinel()) return;
  try {
    const curState =
      window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.pushState(
      {
        ...curState,
        prAppInitialized: true,
        prInternalNav: true,
        prBackSentinel: true,
        prTs: Date.now(),
      },
      '',
      window.location.href
    );
  } catch {
    // ignore history API errors in restricted WebViews
  }
}

export function clearInAppBackStack(): void {
  handlerStack.length = 0;
}

export function consumeTopInAppBackHandler(): boolean {
  const top = handlerStack[handlerStack.length - 1];
  if (!top) return false;
  try {
    top.fn();
    window.setTimeout(() => {
      if (handlerStack.length > 0 && !hasInAppHistorySentinel()) {
        pushInAppHistoryState();
      }
    }, 35);
    return true;
  } catch {
    return false;
  }
}

export function useInAppBackHandler(isActive: boolean, onBack: BackHandler): void {
  const onBackRef = useRef<BackHandler>(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isActive) return;
    const id = Symbol('pr-back');
    handlerStack.push({ id, fn: () => onBackRef.current() });
    pushInAppHistoryState();

    return () => {
      const idx = handlerStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        handlerStack.splice(idx, 1);
      }
    };
  }, [isActive]);
}

export function navigateApp(path: string, replace = false): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('pr:navigate-app', { detail: { path, replace } }));
}

export function switchToPortal(targetPortal: 'passenger' | 'partner'): void {
  if (typeof window === 'undefined') return;
  clearInAppBackStack();
  try {
    sessionStorage.setItem('pr_mode_switch_intent', targetPortal);
    if (targetPortal === 'partner') {
      sessionStorage.setItem('pr_partner_active_tab', 'requests');
      localStorage.setItem('pr_partner_active_tab', 'requests');
      sessionStorage.setItem('pr_partner_rides_section', 'requests');
      localStorage.setItem('pr_partner_rides_section', 'requests');
      sessionStorage.removeItem('pr_partner_trips_subtab');
      localStorage.removeItem('pr_partner_trips_subtab');
    } else {
      sessionStorage.setItem('pr_passenger_active_tab', 'home');
      localStorage.setItem('pr_passenger_active_tab', 'home');
      sessionStorage.setItem('pr_passenger_profile_section', 'overview');
      localStorage.setItem('pr_passenger_profile_section', 'overview');
      sessionStorage.removeItem('pr_passenger_bookings_subtab');
      localStorage.removeItem('pr_passenger_bookings_subtab');
    }
  } catch {
    // ignore storage errors
  }
  navigateApp(targetPortal === 'partner' ? '/partner' : '/passenger', true);
}

