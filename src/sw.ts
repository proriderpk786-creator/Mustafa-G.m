import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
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

sw.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SWGlobal).__WB_MANIFEST);

registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

registerRoute(
  ({ url }) => /^\/assets\/.*\.(?:png|jpg|jpeg|webp|svg)$/i.test(url.pathname),
  new CacheFirst({
    cacheName: 'prorider-media-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 }),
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

  const title = String(payload.title || '🔔 PRO RIDER AI Ride Alert');
  const body = String(payload.body || 'New ride request nearby — open app now.');
  const tag = String(payload.tag || `prorider-push-${Date.now()}`);
  const targetUrl = String(payload.url || '/?portal=partner');
  const urgent = payload.urgent !== false;

  const showOptions: SWNotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: urgent,
    vibrate: urgent ? [450, 150, 450, 150, 450, 150, 450, 150, 450] : [250, 120, 250],
    data: {
      url: targetUrl,
      bookingId: payload.bookingId || null,
      isOfflineNotice: Boolean(payload.isOfflineNotice),
    },
    actions: [
      { action: 'open', title: 'Open Ride · کھولیں' },
    ],
  };

  event.waitUntil(
    (async () => {
      await sw.registration.showNotification(title, showOptions);
      try {
        const allClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
          client.postMessage({
            type: 'PR_PUSH_RIDE',
            payload: {
              ...payload,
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
    const promise = sw.registration.showNotification(String(data.title), {
      body: String(data.body || ''),
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: String(data.tag || `prorider-local-${Date.now()}`),
      renotify: true,
      requireInteraction: data.urgent !== false,
      vibrate: [400, 150, 400, 150, 400, 150, 400],
      data: { url: String(data.url || '/?portal=partner'), bookingId: data.bookingId || null },
    });
    if (event.waitUntil) event.waitUntil(promise);
  }
});

sw.addEventListener('notificationclick', (event: SWNotificationEvent) => {
  event.notification.close();
  const targetPath = String(event.notification?.data?.url || '/?portal=partner');
  const fullTargetUrl = new URL(targetPath, sw.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'PR_NOTIFICATION_CLICKED',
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
