import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

interface SWWindowClient {
  id: string;
  url: string;
  focused?: boolean;
  focus: () => Promise<SWWindowClient>;
  navigate?: (url: string) => Promise<SWWindowClient | null>;
  postMessage: (message: unknown) => void;
}

interface SWNotificationAction {
  action: string;
  title: string;
  icon?: string;
}

interface SWNotificationOptions extends NotificationOptions {
  renotify?: boolean;
  requireInteraction?: boolean;
  timestamp?: number;
  vibrate?: number[];
  actions?: SWNotificationAction[];
}

interface SWNotificationEvent extends Event {
  notification: Notification & { data?: Record<string, any> };
  action?: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWPushEvent extends Event {
  data?: {
    json: () => any;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWMessageEvent extends Event {
  data?: any;
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface SWGlobal {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  skipWaiting: () => Promise<void>;
  location: Location;
  registration: ServiceWorkerRegistration & {
    showNotification: (title: string, options?: SWNotificationOptions) => Promise<void>;
  };
  clients: {
    matchAll: (opts?: { type?: 'window' | 'worker' | 'sharedworker' | 'all'; includeUncontrolled?: boolean }) => Promise<SWWindowClient[]>;
    openWindow: (url: string) => Promise<SWWindowClient | null>;
  };
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

const sw = self as unknown as SWGlobal;
const SW_PURGE_VERSION = 'pr-sw-20261230-v27';

sw.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SWGlobal).__WB_MANIFEST);

try {
  const precacheIndexHandler = createHandlerBoundToURL('index.html');
  const navigationHandler = async (options: {
    request: Request;
    url: URL;
    event: Event;
    params?: unknown;
  }) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const networkResp = await fetch(options.request, {
        ...(controller ? { signal: controller.signal } : {}),
      });
      // Only serve live network HTML when status is 2xx (prevents 404/502/503 proxy error screens from overriding the app shell)
      if (networkResp && networkResp.ok) {
        return networkResp;
      }
    } catch {
      // Network offline or timeout — fall back to precached SPA shell cleanly
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    try {
      return await precacheIndexHandler(options as any);
    } catch {
      return fetch(options.request);
    }
  };

  registerRoute(
    new NavigationRoute(navigationHandler as any, {
      denylist: [/^\/api\//, /^\/\.well-known\//, /^\/admin(?:\/|$)/],
    })
  );
} catch {
  // Ignore if index.html is unavailable in dev mode
}

sw.addEventListener('activate', (event: { waitUntil: (promise: Promise<unknown>) => void }) => {
  event.waitUntil(
    (async () => {
      try {
        if (typeof caches !== 'undefined') {
          const names = await caches.keys();
          await Promise.all(
            names
              .filter((name) => /api|runtime|old|^prorider-media-cache$/i.test(name) || (/^prorider-media-cache-v/i.test(name) && name !== 'prorider-media-cache-v26'))
              .map((name) => caches.delete(name))
          );
        }
        const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windowClients) {
          client.postMessage({ type: 'PR_SW_CACHE_CLEARED', version: SW_PURGE_VERSION });
          client.postMessage({ type: 'PR_APP_UPDATED', version: SW_PURGE_VERSION });
        }
      } catch {
        // ignore cache cleanup failures
      }
    })()
  );
});

registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());
registerRoute(({ url }) => url.pathname.startsWith('/.well-known/'), new NetworkOnly());
registerRoute(({ url }) => url.pathname === '/version.json', new NetworkOnly());

registerRoute(
  ({ url }) =>
    url.hostname === 'tile.openstreetmap.org' ||
    url.hostname.endsWith('.tile.openstreetmap.org') ||
    url.hostname.endsWith('.arcgisonline.com'),
  new StaleWhileRevalidate({
    cacheName: 'prorider-map-tiles-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 450, maxAgeSeconds: 60 * 60 * 24 * 7, purgeOnQuotaError: true }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  ({ url }) => /^\/assets\/.*\.(?:png|jpg|jpeg|webp|svg)$/i.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: 'prorider-media-cache-v26',
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7, purgeOnQuotaError: true }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'prorider-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

sw.addEventListener('push', (event: SWPushEvent) => {
  let payload: Record<string, any> = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    const rawText = event.data?.text?.() || '';
    payload = { title: 'PRO RIDER AI', body: rawText || 'New ride alert' };
  }

  const bookingId = payload.bookingId ? String(payload.bookingId) : null;
  const isInAppCall = payload.callType === 'in_app_call';
  const title = String(
    payload.title ||
      (isInAppCall ? '📞 PRO RIDER AI · Incoming App Call' : '📞 PRO RIDER AI · Incoming Ride Call')
  );
  const body = String(
    payload.body ||
      (isInAppCall
        ? 'Incoming in-app call — tap to answer now.'
        : 'New ride request nearby — tap to open and accept now.')
  );
  const tag = String(
    payload.tag ||
      (bookingId
        ? isInAppCall
          ? `prorider-inapp-call-${bookingId}`
          : `prorider-ride-${bookingId}`
        : `prorider-push-${Date.now()}`)
  );
  const baseUrl = String(payload.url || '/?portal=partner');
  const queryKey = isInAppCall ? 'incomingCall' : 'incomingRide';
  const targetUrl =
    bookingId && !baseUrl.includes(`${queryKey}=`)
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${queryKey}=${encodeURIComponent(bookingId)}`
      : baseUrl;
  const urgent = payload.urgent !== false;

  const showOptions: SWNotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    silent: false,
    requireInteraction: urgent || isInAppCall,
    timestamp: Date.now(),
    vibrate: isInAppCall || payload.bookingMode === 'go_now'
      ? [850, 220, 850, 220, 850, 220, 850, 220, 850]
      : urgent
      ? [600, 220, 600, 220, 600, 220, 600]
      : [250, 120, 250],
    data: {
      url: targetUrl,
      bookingId,
      bookingMode: payload.bookingMode ? String(payload.bookingMode) : undefined,
      callType: payload.callType || 'ride_dispatch',
      isOfflineNotice: Boolean(payload.isOfflineNotice),
      callAlertEnabled: payload.callAlertEnabled !== false,
      ringDurationSec: Number(payload.ringDurationSec ?? (isInAppCall ? 20 : 10)),
    },
    actions: isInAppCall
      ? [
          { action: 'open', title: '📞 Answer Call · کال اٹھائیں' },
          { action: 'dismiss', title: 'Decline · بند کریں' },
        ]
      : [
          { action: 'open', title: '📞 Open Ride · رائیڈ کھولیں' },
          { action: 'dismiss', title: 'Dismiss · بند کریں' },
        ],
  };

  event.waitUntil(
    (async () => {
      await sw.registration.showNotification(title, showOptions);
      try {
        const allClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
          client.postMessage({
            type: isInAppCall ? 'PR_PUSH_IN_APP_CALL' : 'PR_PUSH_RIDE',
            payload: {
              ...payload,
              bookingId,
              bookingMode: payload.bookingMode ? String(payload.bookingMode) : undefined,
              title,
              body,
              url: targetUrl,
            },
          });
        }
      } catch {
        // ignore client broadcast failure
      }
    })()
  );
});

sw.addEventListener('message', (event: SWMessageEvent) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
    return;
  }
  if (data.type === 'SHOW_LOCAL_NOTIFICATION' && data.title) {
    const bookingId = data.bookingId ? String(data.bookingId) : null;
    const isInAppCall = data.callType === 'in_app_call';
    const baseUrl = String(data.url || '/?portal=partner');
    const queryKey = isInAppCall ? 'incomingCall' : 'incomingRide';
    const targetUrl =
      bookingId && !baseUrl.includes(`${queryKey}=`)
        ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${queryKey}=${encodeURIComponent(bookingId)}`
        : baseUrl;
    const promise = sw.registration.showNotification(String(data.title), {
      body: String(data.body || ''),
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: String(data.tag || `prorider-local-${Date.now()}`),
      renotify: true,
      silent: false,
      requireInteraction: data.urgent !== false,
      vibrate: [600, 220, 600, 220, 600, 220, 600],
      data: { url: targetUrl, bookingId, callType: data.callType || 'ride_dispatch' },
      actions: isInAppCall
        ? [
            { action: 'open', title: '📞 Answer Call · کال اٹھائیں' },
            { action: 'dismiss', title: 'Decline · بند کریں' },
          ]
        : [
            { action: 'open', title: '📞 Open Ride · رائیڈ کھولیں' },
            { action: 'dismiss', title: 'Dismiss · بند کریں' },
          ],
    });
    if (event.waitUntil) event.waitUntil(promise);
  }
});

sw.addEventListener('notificationclick', (event: SWNotificationEvent) => {
  event.notification.close();
  if (event.action === 'dismiss') {
    return;
  }
  const targetPath = String(event.notification?.data?.url || '/?portal=partner');
  const isInAppCall =
    event.notification?.data?.callType === 'in_app_call' || targetPath.includes('incomingCall=');
  const fullTargetUrl = new URL(targetPath, sw.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: isInAppCall ? 'PR_INCOMING_CALL_OPEN' : 'PR_NOTIFICATION_CLICKED',
            url: targetPath,
            bookingId: event.notification?.data?.bookingId || null,
          });
          return;
        }
      }
      await sw.clients.openWindow(fullTargetUrl);
    })()
  );
});
