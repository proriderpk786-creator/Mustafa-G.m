import { useEffect, useRef } from 'react';
import { auth } from '../firebase';
import type { UserRole } from '../types';
import { detectPreferredLanguage, isTechnicalOrSensitiveMessage, sanitizeUserFacingError } from './friendlyError';

const TOKEN_KEYS: Record<UserRole, string> = {
  passenger: 'pr_token_passenger',
  partner: 'pr_token_partner',
  admin: 'pr_token_admin',
};

const USER_KEYS: Record<UserRole, string> = {
  passenger: 'pr_user_passenger',
  partner: 'pr_user_partner',
  admin: 'pr_user_admin',
};

const ACTIVE_UID_KEYS: Record<UserRole, string> = {
  passenger: 'pr_active_uid_passenger',
  partner: 'pr_active_uid_partner',
  admin: 'pr_active_uid_admin',
};

export function resolveStorageUid(firebaseUid?: string | null, userId?: string | null): string | null {
  const fb = typeof firebaseUid === 'string' ? firebaseUid.trim() : '';
  if (fb) return fb;
  const uid = typeof userId === 'string' ? userId.trim() : '';
  return uid || null;
}

export function getActiveRoleUid(role: UserRole): string | null {
  try {
    return localStorage.getItem(ACTIVE_UID_KEYS[role]);
  } catch {
    return null;
  }
}

export function purgeNonMatchingRoleStorage(
  role: UserRole,
  activeUid: string | null | undefined,
  extraAllowedIds: Array<string | null | undefined> = []
) {
  const allowed = new Set(
    [activeUid, ...extraAllowedIds].map((v) => String(v || '').trim()).filter(Boolean)
  );
  if (allowed.size === 0) return;

  const userPrefix = `${USER_KEYS[role]}_`;
  const tokenPrefix = `${TOKEN_KEYS[role]}_`;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      // Always remove legacy unkeyed shared user record for passenger/partner
      if (k === USER_KEYS[role] && role !== 'admin') {
        keysToRemove.push(k);
        continue;
      }
      if (k.startsWith(userPrefix)) {
        const suffix = k.slice(userPrefix.length);
        if (!allowed.has(suffix)) {
          keysToRemove.push(k);
        }
      } else if (k.startsWith(tokenPrefix)) {
        const suffix = k.slice(tokenPrefix.length);
        if (!allowed.has(suffix)) {
          keysToRemove.push(k);
        }
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export class ApiRequestError extends Error {
  status: number;
  isBackendUnavailable: boolean;

  constructor(message: string, status: number, isBackendUnavailable = false) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.isBackendUnavailable = isBackendUnavailable;
  }
}

export function isBackendOfflineError(err: unknown): boolean {
  if (err instanceof ApiRequestError) {
    return (
      err.isBackendUnavailable ||
      err.status === 0 ||
      err.status === 402 ||
      err.status === 405 ||
      err.status === 500 ||
      err.status === 501 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504
    );
  }
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('backend api unavailable') ||
    msg.includes('html received') ||
    msg.includes('timed out') ||
    msg.includes('application not found') ||
    msg.includes('plan limit') ||
    msg.includes('trial') ||
    msg.includes('payment required') ||
    msg.includes('(402)') ||
    msg.includes('(405)') ||
    msg.includes('(500)') ||
    msg.includes('(501)') ||
    msg.includes('(502)') ||
    msg.includes('(503)') ||
    msg.includes('(504)')
  );
}

export function isNotFoundOrOfflineError(err: unknown): boolean {
  if (isBackendOfflineError(err)) return true;
  if (err instanceof ApiRequestError && err.status === 404) return true;
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return msg.includes('(404)') || msg.includes('not found');
}

export function isLocalOnlySessionToken(token?: string | null): boolean {
  return Boolean(token && (token.startsWith('pr_fb_') || token.startsWith('pr_otp_')));
}

export function isSessionRejectedError(err: unknown): boolean {
  return err instanceof ApiRequestError && (err.status === 401 || err.status === 403);
}

const LAST_ACTIVE_PORTAL_KEY = 'pr_last_active_portal';
const EXPLICIT_LOGOUT_KEY = 'pr_explicit_logout';
const UNIFIED_USER_KEY = 'pr_unified_session_user';

export function getLastActivePortal(): 'passenger' | 'partner' | null {
  try {
    const val = localStorage.getItem(LAST_ACTIVE_PORTAL_KEY);
    return val === 'passenger' || val === 'partner' ? val : null;
  } catch {
    return null;
  }
}

export function setLastActivePortal(portal: 'passenger' | 'partner' | null) {
  try {
    if (portal) {
      localStorage.setItem(LAST_ACTIVE_PORTAL_KEY, portal);
      localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
    } else {
      localStorage.removeItem(LAST_ACTIVE_PORTAL_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isExplicitlyLoggedOut(): boolean {
  try {
    return localStorage.getItem(EXPLICIT_LOGOUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setExplicitLogout(loggedOut: boolean) {
  try {
    if (loggedOut) {
      localStorage.setItem(EXPLICIT_LOGOUT_KEY, '1');
      localStorage.removeItem(LAST_ACTIVE_PORTAL_KEY);
      localStorage.removeItem(UNIFIED_USER_KEY);
    } else {
      localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getUnifiedSessionUser<T = any>(): T | null {
  try {
    if (isExplicitlyLoggedOut()) return null;
    const raw = localStorage.getItem(UNIFIED_USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function getAnyAuthenticatedPortal(): {
  portal: 'passenger' | 'partner';
  token: string;
  user: any;
} | null {
  try {
    if (isExplicitlyLoggedOut()) return null;
    const preferred = getLastActivePortal();
    const order: Array<'passenger' | 'partner'> =
      preferred === 'partner' ? ['partner', 'passenger'] : ['passenger', 'partner'];
    for (const r of order) {
      const tk = getRoleToken(r);
      const usr = getStoredRoleUser<any>(r);
      if (tk && usr && usr.id && usr.id !== 'guest') {
        return { portal: r, token: tk, user: usr };
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function getRoleToken(role: UserRole, expectedUid?: string | null): string | null {
  try {
    const targetUid = expectedUid || localStorage.getItem(ACTIVE_UID_KEYS[role]);
    if (targetUid) {
      const scoped = localStorage.getItem(`${TOKEN_KEYS[role]}_${targetUid}`);
      if (scoped) return scoped;
    }
    return localStorage.getItem(TOKEN_KEYS[role]);
  } catch {
    return null;
  }
}

export function setRoleToken(role: UserRole, token: string | null, uid?: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEYS[role], token);
      const cleanUid = typeof uid === 'string' && uid.trim() ? uid.trim() : '';
      if (cleanUid) {
        localStorage.setItem(ACTIVE_UID_KEYS[role], cleanUid);
      }
      const targetUid = cleanUid || localStorage.getItem(ACTIVE_UID_KEYS[role]);
      if (targetUid) {
        localStorage.setItem(`${TOKEN_KEYS[role]}_${targetUid}`, token);
      }
      if (role === 'passenger' || role === 'partner') {
        localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
        localStorage.setItem(LAST_ACTIVE_PORTAL_KEY, role);
      }
    } else {
      const activeUid = uid || localStorage.getItem(ACTIVE_UID_KEYS[role]);
      localStorage.removeItem(TOKEN_KEYS[role]);
      localStorage.removeItem(USER_KEYS[role]);
      localStorage.removeItem(ACTIVE_UID_KEYS[role]);
      if (activeUid) {
        localStorage.removeItem(`${TOKEN_KEYS[role]}_${activeUid}`);
        localStorage.removeItem(`${USER_KEYS[role]}_${activeUid}`);
      }
      if (!uid) {
        const tokenPrefix = `${TOKEN_KEYS[role]}_`;
        const userPrefix = `${USER_KEYS[role]}_`;
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith(tokenPrefix) || k.startsWith(userPrefix))) {
            keysToRemove.push(k);
          }
        }
        for (const k of keysToRemove) {
          localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredRoleUser<T = any>(role: UserRole, expectedUid?: string | null): T | null {
  try {
    const activeUid = expectedUid || localStorage.getItem(ACTIVE_UID_KEYS[role]);
    if (activeUid) {
      const scopedRaw = localStorage.getItem(`${USER_KEYS[role]}_${activeUid}`);
      if (scopedRaw) {
        const parsed = JSON.parse(scopedRaw) as any;
        if (
          parsed &&
          (parsed.firebase_uid === activeUid || parsed.id === activeUid || !expectedUid)
        ) {
          return parsed as T;
        }
      }
    }
    const legacyRaw = localStorage.getItem(USER_KEYS[role]);
    return legacyRaw ? (JSON.parse(legacyRaw) as T) : null;
  } catch {
    return null;
  }
}

export function setStoredRoleUser(role: UserRole, user: unknown | null, uidOverride?: string | null) {
  try {
    if (user && typeof user === 'object') {
      const rawUser = user as Record<string, any>;
      const resolvedUid = resolveStorageUid(uidOverride || rawUser.firebase_uid, rawUser.id);
      const payload =
        uidOverride && !rawUser.firebase_uid
          ? { ...rawUser, firebase_uid: uidOverride }
          : rawUser;
      if (resolvedUid) {
        localStorage.setItem(ACTIVE_UID_KEYS[role], resolvedUid);
        localStorage.setItem(`${USER_KEYS[role]}_${resolvedUid}`, JSON.stringify(payload));
        const activeToken = localStorage.getItem(TOKEN_KEYS[role]);
        if (activeToken) {
          localStorage.setItem(`${TOKEN_KEYS[role]}_${resolvedUid}`, activeToken);
        }
      }
      if (role === 'admin') {
        localStorage.setItem(USER_KEYS[role], JSON.stringify(payload));
      } else {
        localStorage.setItem(USER_KEYS[role], JSON.stringify(payload));
        localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
        localStorage.setItem(LAST_ACTIVE_PORTAL_KEY, role);
        localStorage.setItem(UNIFIED_USER_KEY, JSON.stringify(payload));
      }
    } else {
      const activeUid = uidOverride || localStorage.getItem(ACTIVE_UID_KEYS[role]);
      localStorage.removeItem(USER_KEYS[role]);
      localStorage.removeItem(ACTIVE_UID_KEYS[role]);
      if (activeUid) {
        localStorage.removeItem(`${USER_KEYS[role]}_${activeUid}`);
      }
    }
  } catch {
    // ignore
  }
}

export function getApiBaseUrl(): string {
  const raw =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || '';
  return String(raw).trim().replace(/\/+$/, '');
}

export function buildApiUrl(path: string): string {
  if (!path) return getApiBaseUrl();
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

const EXPRESS_OFFLINE_TTL_MS = 15_000;
const EXPRESS_OFFLINE_STORAGE_KEY = 'pr_express_offline_until';
let expressBackendOfflineUntil = (() => {
  try {
    if (typeof sessionStorage === 'undefined') return 0;
    const saved = Number(sessionStorage.getItem(EXPRESS_OFFLINE_STORAGE_KEY) || '0');
    return Number.isFinite(saved) && saved > Date.now() ? saved : 0;
  } catch {
    return 0;
  }
})();

function clearExpressBackendOffline() {
  expressBackendOfflineUntil = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(EXPRESS_OFFLINE_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', clearExpressBackendOffline);
}

function markExpressBackendOffline(ttlMs = EXPRESS_OFFLINE_TTL_MS) {
  expressBackendOfflineUntil = Date.now() + ttlMs;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(EXPRESS_OFFLINE_STORAGE_KEY, String(expressBackendOfflineUntil));
    }
  } catch {
    // ignore
  }
}

export function isExpressBackendKnownOffline(): boolean {
  return Date.now() < expressBackendOfflineUntil;
}

const inFlightGetRequests = new Map<string, Promise<any>>();

const inFlightSessionRefresh: Partial<Record<UserRole, Promise<string | null>>> = {};

export async function refreshSessionTokenFromFirebase(role: UserRole): Promise<string | null> {
  if (Date.now() < expressBackendOfflineUntil) {
    return null;
  }
  if (inFlightSessionRefresh[role]) {
    return inFlightSessionRefresh[role]!;
  }
  const run = (async (): Promise<string | null> => {
    try {
      const fbUser = auth.currentUser;
      if (!fbUser) return null;
      const idToken = await fbUser.getIdToken(false);
      if (!idToken) return null;
      const storedUser = getStoredRoleUser<any>(role, fbUser.uid);
      const res = await fetch(buildApiUrl('/api/auth/google/firebase'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          role,
          city: storedUser?.city || 'Islamabad',
          phone: storedUser?.phone || fbUser.phoneNumber || '',
        }),
        signal:
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(3000)
            : undefined,
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json') || res.status === 404 || res.status >= 500) {
        markExpressBackendOffline();
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json().catch(() => null)) as {
        token?: string;
        user?: Record<string, any>;
        partnerProfile?: Record<string, any>;
      } | null;
      if (!data?.token) return null;

      const uid = resolveStorageUid(fbUser.uid, data.user?.id);
      setRoleToken(role, data.token, uid);
      let enrichedUser = data.user;
      if (data.user) {
        enrichedUser = { ...data.user, firebase_uid: fbUser.uid };
        setStoredRoleUser(role, enrichedUser, uid);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('pr:session-token-refreshed', {
            detail: {
              role,
              token: data.token,
              user: enrichedUser,
              partnerProfile: data.partnerProfile,
            },
          })
        );
      }
      return data.token;
    } catch {
      markExpressBackendOffline();
      return null;
    } finally {
      delete inFlightSessionRefresh[role];
    }
  })();
  inFlightSessionRefresh[role] = run;
  return run;
}

function isServerlessAiPath(path: string): boolean {
  return path.startsWith('/api/ai/') || path.includes('/api/ai/');
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    role?: UserRole;
    token?: string;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isAiRoute = isServerlessAiPath(path);
  if (!isAiRoute && Date.now() < expressBackendOfflineUntil) {
    throw new ApiRequestError('Live service fallback active.', 503, true);
  }

  // Deduplicate identical concurrent GET requests (eliminates burst storms on mount/focus/WS sync)
  const dedupeKey =
    method === 'GET' && !isAiRoute ? `${options.role || 'anon'}:${path}` : null;
  if (dedupeKey && inFlightGetRequests.has(dedupeKey)) {
    return inFlightGetRequests.get(dedupeKey)! as Promise<T>;
  }

  const runRequest = async (): Promise<T> => {
  const fullUrl = buildApiUrl(path);
  const canAutoRefresh =
    !isAiRoute &&
    !options.token &&
    Boolean(options.role) &&
    !path.includes('/api/auth/google/firebase') &&
    !path.includes('/api/auth/login');

  let bearerToken = options.token || (options.role ? getRoleToken(options.role) : null);

  // Proactively upgrade local-only pr_fb_ / pr_otp_ tokens when Firebase user is available
  if (canAutoRefresh && options.role && bearerToken && isLocalOnlySessionToken(bearerToken) && auth.currentUser) {
    const upgraded = await refreshSessionTokenFromFirebase(options.role);
    if (upgraded) {
      bearerToken = upgraded;
    }
  }

  const executeFetch = async (activeToken: string | null): Promise<Response> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }
    const timeoutMs = Math.max(1800, Number(options.timeoutMs || (isAiRoute ? 25000 : 5500)));
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
    return await fetch(fullUrl, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      ...(signal ? { signal } : {}),
    });
  };

  let res: Response;
  try {
    res = await executeFetch(bearerToken);
  } catch (networkErr: any) {
    const isTimeout = networkErr?.name === 'TimeoutError' || networkErr?.name === 'AbortError';
    if (!isAiRoute) {
      markExpressBackendOffline();
    }
    throw new ApiRequestError(
      isTimeout ? 'Request timed out. Please try again.' : networkErr?.message || 'Backend server unreachable',
      isTimeout ? 504 : 0,
      true
    );
  }

  // Transparently refresh and retry once on 401 Invalid or expired session
  if (res.status === 401 && canAutoRefresh && options.role) {
    const refreshed = await refreshSessionTokenFromFirebase(options.role);
    if (refreshed && refreshed !== bearerToken) {
      try {
        res = await executeFetch(refreshed);
      } catch (networkErr: any) {
        const isTimeout = networkErr?.name === 'TimeoutError' || networkErr?.name === 'AbortError';
        throw new ApiRequestError(
          isTimeout ? 'Request timed out. Please try again.' : networkErr?.message || 'Backend server unreachable',
          isTimeout ? 504 : 0,
          !isTimeout
        );
      }
    }
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');

  const trimmed = rawText.trim();
  const isHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  if (isHtml) {
    if (!isAiRoute) {
      markExpressBackendOffline();
    }
    throw new ApiRequestError('Backend API unavailable (HTML received instead of JSON).', res.status || 502, true);
  }

  let data: any = {};
  if (trimmed) {
    try {
      data = JSON.parse(trimmed);
    } catch {
      if (res.ok) {
        throw new ApiRequestError('Invalid JSON response from API server.', res.status, false);
      }
    }
  }

  if (!res.ok) {
    const rawCandidate = String(data?.error || data?.message || trimmed || `Request failed (${res.status})`);
    const rawMsg = rawCandidate.toLowerCase();
    const isRailwayDownMessage =
      rawMsg.includes('application not found') ||
      rawMsg.includes('application failed to respond') ||
      rawMsg.includes('plan limit') ||
      rawMsg.includes('payment required') ||
      rawMsg.includes('service unavailable') ||
      rawMsg.includes('bad gateway') ||
      rawMsg.includes('railway');
    const missingBackend =
      res.status === 402 ||
      res.status >= 500 ||
      isRailwayDownMessage ||
      (!data?.error && [404, 405, 501, 502, 503, 504].includes(res.status));
    if (missingBackend && !isAiRoute) {
      expressBackendOfflineUntil = Date.now() + EXPRESS_OFFLINE_TTL_MS;
    }
    const safeErrMessage = isTechnicalOrSensitiveMessage(rawCandidate)
      ? sanitizeUserFacingError(rawCandidate, detectPreferredLanguage()).message
      : rawCandidate;
    throw new ApiRequestError(safeErrMessage, res.status, missingBackend);
  }

  if (expressBackendOfflineUntil > 0 && !isAiRoute) {
    clearExpressBackendOffline();
  }
  return data as T;
  };

  if (dedupeKey) {
    const promise = runRequest().finally(() => {
      inFlightGetRequests.delete(dedupeKey);
    });
    inFlightGetRequests.set(dedupeKey, promise);
    return promise;
  }

  return runRequest();
}

export type WsConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export function useRoleWebSocket(
  role: UserRole,
  token: string | null,
  onEvent: (event: string, data: any) => void
) {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!token) return;
    const customBase = (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || '';
    if (isLocalOnlySessionToken(token)) {
      if (auth.currentUser) {
        void refreshSessionTokenFromFirebase(role).catch(() => null);
      }
      if (!customBase || token.startsWith('pr_otp_')) {
        return;
      }
    }

    const HEARTBEAT_INTERVAL_MS = 25_000;
    const HEARTBEAT_TIMEOUT_MS = 10_000;
    const RESUME_STALE_THRESHOLD_MS = 28_000;
    const RESUME_PROBE_TIMEOUT_MS = 3_500;

    let active = true;
    let retryTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    let pongTimeoutTimer: number | undefined;
    let retryCount = 0;
    let everConnected = false;
    let lastPongAt = 0;

    const emitStatus = (status: WsConnectionStatus, reconnected = false) => {
      if (typeof window === 'undefined') return;
      try {
        window.dispatchEvent(
          new CustomEvent('pr:ws-status', {
            detail: { role, status, reconnected, ts: Date.now() },
          })
        );
      } catch {
        // ignore
      }
    };

    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = undefined;
      }
      if (pongTimeoutTimer) {
        clearTimeout(pongTimeoutTimer);
        pongTimeoutTimer = undefined;
      }
    };

    const sendPing = (ws: WebSocket, timeoutMs = HEARTBEAT_TIMEOUT_MS) => {
      if (!active || ws.readyState !== WebSocket.OPEN) return;
      if (pongTimeoutTimer) clearTimeout(pongTimeoutTimer);
      try {
        ws.send(JSON.stringify({ event: 'ws:ping', data: { ts: Date.now() } }));
      } catch {
        try {
          ws.close(4009, 'Ping send failed');
        } catch {
          // ignore
        }
        return;
      }
      pongTimeoutTimer = window.setTimeout(() => {
        if (!active || wsRef.current !== ws) return;
        // Dead silent mobile socket detected (NAT drop / background freeze) — force recycle
        try {
          ws.close(4009, 'Heartbeat timeout');
        } catch {
          // ignore
        }
      }, timeoutMs);
    };

    const startHeartbeat = (ws: WebSocket) => {
      clearHeartbeat();
      lastPongAt = Date.now();
      heartbeatTimer = window.setInterval(() => {
        if (!active || wsRef.current !== ws) {
          clearHeartbeat();
          return;
        }
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        sendPing(ws, HEARTBEAT_TIMEOUT_MS);
      }, HEARTBEAT_INTERVAL_MS);
    };

    const scheduleReconnect = () => {
      if (!active) return;
      clearHeartbeat();
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        emitStatus('offline');
        return;
      }
      retryCount += 1;
      emitStatus('reconnecting');
      // Exponential backoff with random jitter (1s -> 2s -> 4s -> 8s -> 16s -> 30s cap)
      const baseDelay = Math.min(30_000, 1000 * Math.pow(2, Math.min(retryCount - 1, 5)));
      const jitter = Math.floor(Math.random() * 900);
      retryTimer = window.setTimeout(connect, baseDelay + jitter);
    };

    const connect = () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        emitStatus('offline');
        return;
      }
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      let wsHost = window.location.host;
      let proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      if (customBase) {
        try {
          const parsedUrl = new URL(customBase);
          wsHost = parsedUrl.host;
          proto = parsedUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        } catch {
          // ignore
        }
      }
      const url = `${proto}//${wsHost}/ws?token=${encodeURIComponent(token)}`;
      emitStatus(everConnected ? 'reconnecting' : 'connecting');
      try {
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          const wasReconnect = everConnected;
          everConnected = true;
          retryCount = 0;
          lastPongAt = Date.now();
          startHeartbeat(ws);
          emitStatus('connected', wasReconnect);
        };

        ws.onmessage = (msg) => {
          lastPongAt = Date.now();
          if (pongTimeoutTimer) {
            clearTimeout(pongTimeoutTimer);
            pongTimeoutTimer = undefined;
          }
          try {
            const parsed = JSON.parse(msg.data) as { event: string; data: any };
            if (parsed.event === 'ws:pong' || parsed.event === 'dispatch:ack_ok') {
              return;
            }
            if (parsed.event === 'ws:connected') {
              lastPongAt = Date.now();
              return;
            }
            if (parsed.event) {
              handlerRef.current(parsed.event, parsed.data);
            }
          } catch {
            // ignore
          }
        };

        ws.onerror = () => {
          // handled cleanly by onclose reconnect
        };

        ws.onclose = (ev) => {
          clearHeartbeat();
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          // Do not reconnect endlessly if token was explicitly unauthorized (4001) or replaced (4008)
          if (active && ev.code !== 4001 && ev.code !== 4008) {
            scheduleReconnect();
          } else if (active) {
            emitStatus('offline');
          }
        };
      } catch {
        scheduleReconnect();
      }
    };

    const handleResume = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        emitStatus('offline');
        return;
      }
      const existing = wsRef.current;
      if (!existing || existing.readyState === WebSocket.CLOSED || existing.readyState === WebSocket.CLOSING) {
        retryCount = 0;
        connect();
        return;
      }
      if (existing.readyState === WebSocket.OPEN && Date.now() - lastPongAt > RESUME_STALE_THRESHOLD_MS) {
        // Probe immediately after background sleep so zombie 4G sockets reconnect within ~3.5s
        sendPing(existing, RESUME_PROBE_TIMEOUT_MS);
      }
    };

    const handleOffline = () => {
      if (!active) return;
      clearHeartbeat();
      emitStatus('offline');
    };

    connect();
    window.addEventListener('online', handleResume);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pageshow', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      active = false;
      clearHeartbeat();
      window.removeEventListener('online', handleResume);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pageshow', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      if (retryTimer) clearTimeout(retryTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    };
  }, [role, token]);

  return wsRef;
}
