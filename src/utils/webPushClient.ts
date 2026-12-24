import { buildApiUrl, getRoleToken } from './api';

const PUSH_ENDPOINT_STORAGE_KEY = 'pr_web_push_endpoint';
const PUSH_USER_STORAGE_KEY = 'pr_web_push_user_id';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getSavedPushEndpoint(): string | null {
  try {
    return localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY);
  } catch {
    return null;
  }
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const readyPromise = navigator.serviceWorker.ready;
    const timeoutPromise = new Promise<ServiceWorkerRegistration | null>((resolve) => {
      window.setTimeout(() => resolve(null), 4000);
    });
    const reg = await Promise.race([readyPromise, timeoutPromise]);
    if (reg) return reg;
    const existing = await navigator.serviceWorker.getRegistration();
    return existing || null;
  } catch {
    return null;
  }
}

export async function subscribeBrowserWebPush(params: {
  userId: string;
  role: 'passenger' | 'partner' | 'admin';
  lat?: number | null;
  lng?: number | null;
  city?: string | null;
  vehicleCategoryId?: string | null;
  vehicleName?: string | null;
  isOnline?: boolean;
  isLoggedIn?: boolean;
}): Promise<{ ok: boolean; endpoint?: string; reason?: string }> {
  if (!isWebPushSupported()) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'permission_not_granted' };
  }

  try {
    const keyRes = await fetch(buildApiUrl('/api/push/vapid-public-key'));
    if (!keyRes.ok) return { ok: false, reason: 'vapid_unavailable' };
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) return { ok: false, reason: 'vapid_missing' };

    const reg = await getReadyServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      return { ok: false, reason: 'sw_unavailable' };
    }
    const appServerKey = urlBase64ToUint8Array(publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey) {
      const existingBytes = new Uint8Array(sub.options.applicationServerKey);
      const mismatch =
        existingBytes.length !== appServerKey.length ||
        existingBytes.some((b, idx) => b !== appServerKey[idx]);
      if (mismatch) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }

    const subJson = sub.toJSON();
    if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) {
      return { ok: false, reason: 'invalid_subscription' };
    }

    try {
      localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, subJson.endpoint);
      localStorage.setItem(PUSH_USER_STORAGE_KEY, params.userId);
    } catch {
      // ignore
    }

    const token = getRoleToken(params.role === 'admin' ? 'admin' : params.role === 'partner' ? 'partner' : 'passenger');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const saveRes = await fetch(buildApiUrl('/api/push/subscribe'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subscription: subJson,
        userId: params.userId,
        role: params.role,
        lat: params.lat ?? null,
        lng: params.lng ?? null,
        city: params.city || 'Islamabad',
        vehicleCategoryId: params.vehicleCategoryId || '',
        vehicleName: params.vehicleName || '',
        isOnline: params.isOnline !== false,
        isLoggedIn: params.isLoggedIn !== false,
        notifyPush: true,
      }),
    });

    if (!saveRes.ok) {
      return { ok: false, reason: 'server_rejected' };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('pr:push-subscribed', { detail: { role: params.role, endpoint: subJson.endpoint } })
      );
    }

    return { ok: true, endpoint: subJson.endpoint };
  } catch {
    return { ok: false, reason: 'subscribe_failed' };
  }
}

export async function syncWebPushDeviceState(params: {
  role: 'passenger' | 'partner' | 'admin';
  userId?: string | null;
  isOnline?: boolean;
  isLoggedIn?: boolean;
  lat?: number | null;
  lng?: number | null;
}): Promise<void> {
  if (typeof window === 'undefined') return;

  let endpoint = getSavedPushEndpoint();
  if (!endpoint && 'serviceWorker' in navigator && 'PushManager' in window) {
    try {
      const reg = await getReadyServiceWorkerRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub?.endpoint) {
        endpoint = sub.endpoint;
        localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, endpoint);
      }
    } catch {
      // ignore
    }
  }

  let savedUserId = params.userId || null;
  if (!savedUserId) {
    try {
      savedUserId = localStorage.getItem(PUSH_USER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  if (!endpoint && !savedUserId) return;

  const token = getRoleToken(params.role === 'admin' ? 'admin' : params.role === 'partner' ? 'partner' : 'passenger');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  await fetch(buildApiUrl('/api/push/state'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      endpoint,
      userId: savedUserId,
      role: params.role,
      isOnline: params.isOnline,
      isLoggedIn: params.isLoggedIn,
      lat: params.lat,
      lng: params.lng,
    }),
  }).catch(() => {});
}

export async function sendTestPushToSelf(
  role: 'passenger' | 'partner' = 'partner',
  userId?: string | null
): Promise<number> {
  const token = getRoleToken(role);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(buildApiUrl('/api/push/test'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ role, userId: userId || undefined }),
  });
  if (!res.ok) return 0;
  const data = (await res.json()) as { sentCount?: number };
  return Number(data.sentCount || 0);
}
