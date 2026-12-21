import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const handlerStack: Array<{ id: symbol; fn: BackHandler }> = [];

export function pushInAppHistoryState(): void {
  if (typeof window === 'undefined') return;
  try {
    const curState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.pushState(
      {
        ...curState,
        prAppInitialized: true,
        prInternalNav: true,
        prTs: Date.now(),
      },
      '',
      window.location.href
    );
  } catch {
    // ignore history API errors in restricted WebViews
  }
}

export function consumeTopInAppBackHandler(): boolean {
  const top = handlerStack[handlerStack.length - 1];
  if (!top) return false;
  try {
    top.fn();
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
