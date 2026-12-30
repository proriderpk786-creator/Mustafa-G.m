import 'dotenv/config';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { db, initDatabase } from './server/db.ts';
import { registerAppRoutes } from './server/routes.ts';
import { registerAdminRoutes } from './server/adminRoutes.ts';
import { attachWebSocketServer } from './server/ws.ts';
import { startAutomatedBackupScheduler } from './server/backup.ts';

// Process-level resilience so one transient async error never takes down active riders
process.on('unhandledRejection', (reason) => {
  console.error('[PRO RIDER AI] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[PRO RIDER AI] Uncaught exception:', err);
});

interface RateBucket {
  count: number;
  resetAt: number;
}

function createApiRateLimiter() {
  const buckets = new Map<string, RateBucket>();
  const MAX_TRACKED_KEYS = 25_000;

  // Periodic sweep keeps memory strictly bounded even under heavy DDoS / burst traffic
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > MAX_TRACKED_KEYS) {
      let toDrop = buckets.size - MAX_TRACKED_KEYS;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        if (--toDrop <= 0) break;
      }
    }
  }, 60_000);
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/') || req.method === 'OPTIONS') {
      next();
      return;
    }
    if (req.path === '/api/health' || req.path === '/api/public/config') {
      next();
      return;
    }

    const ip =
      (typeof req.ip === 'string' && req.ip) ||
      (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress) ||
      'unknown';

    let tier: 'auth' | 'ai' | 'api' = 'api';
    let limit = 300;
    const windowMs = 60_000;

    if (
      req.path.startsWith('/api/auth/') ||
      req.path.startsWith('/api/admin/login') ||
      req.path.startsWith('/api/admin/security/')
    ) {
      tier = 'auth';
      limit = 60;
    } else if (req.path.startsWith('/api/ai/')) {
      tier = 'ai';
      limit = 75;
    }

    const now = Date.now();
    const key = `${tier}:${ip}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 1, resetAt: now + windowMs };
      buckets.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    if (bucket.count > limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        retryAfterSec,
      });
      return;
    }

    next();
  };
}

async function startServer() {
  initDatabase();

  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 }));
  const configuredOrigins = new Set<string>(
    `${process.env.ALLOWED_ORIGINS || ''},${process.env.APP_URL || ''}`
      .split(',')
      .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
      .filter(Boolean)
  );

  const isAllowedCorsOrigin = (originHeader: string, reqHost: string): boolean => {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const originNorm = parsed.origin.toLowerCase();
      const originHost = parsed.hostname.toLowerCase();
      const reqHostOnly = String(reqHost || '').split(':')[0].trim().toLowerCase();

      if (configuredOrigins.has(originNorm) || configuredOrigins.has(originHost)) return true;
      if (reqHostOnly && originHost === reqHostOnly) return true;
      if (originHost === 'localhost' || originHost === '127.0.0.1') return true;
      if (
        originHost === 'prorider.pk' ||
        originHost.endsWith('.prorider.pk') ||
        originHost === 'proriderai.com' ||
        originHost.endsWith('.proriderai.com') ||
        originHost === 'prorider.ai' ||
        originHost.endsWith('.prorider.ai')
      ) {
        return true;
      }
      if (
        originHost.endsWith('.railway.app') ||
        originHost.endsWith('.up.railway.app') ||
        originHost.endsWith('.run.app') ||
        originHost.endsWith('.vercel.app')
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  app.use((req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (reqOrigin) {
      if (isAllowedCorsOrigin(reqOrigin, String(req.headers['x-forwarded-host'] || req.headers.host || ''))) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
        return;
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    }
    next();
  });

  app.use(createApiRateLimiter());
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  registerAppRoutes(app);
  registerAdminRoutes(app);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'PRO RIDER AI', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', '.well-known', 'assetlinks.json'),
      path.resolve(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
    ];
    const targetPath = candidates.find((p) => fs.existsSync(p));
    if (!targetPath) {
      res.status(404).json({ error: 'assetlinks.json not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(targetPath);
  });

  const httpServer = http.createServer(app);
  // Keep-alive & header timeout tuning prevents random 502s behind Railway/Cloudflare reverse proxies
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 60_000;

  httpServer.on('clientError', (err: any, socket) => {
    if (err?.code === 'ECONNRESET' || !socket.writable) return;
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    } catch {
      // ignore closed client socket
    }
  });

  attachWebSocketServer(httpServer);

  if (process.env.NODE_ENV !== 'production') {
    const devSwScript = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'SHOW_LOCAL_NOTIFICATION' && data.title) {
    const bookingId = data.bookingId ? String(data.bookingId) : null;
    const isInAppCall = data.callType === 'in_app_call';
    const baseUrl = String(data.url || '/?portal=partner');
    const queryKey = isInAppCall ? 'incomingCall' : 'incomingRide';
    const targetUrl =
      bookingId && !baseUrl.includes(queryKey + '=')
        ? baseUrl + (baseUrl.includes('?') ? '&' : '?') + queryKey + '=' + encodeURIComponent(bookingId)
        : baseUrl;
    const p = self.registration.showNotification(String(data.title), {
      body: String(data.body || ''),
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: String(data.tag || ('prorider-local-' + Date.now())),
      renotify: true,
      silent: false,
      requireInteraction: data.urgent !== false,
      vibrate: [600, 220, 600, 220, 600, 220, 600],
      data: { url: targetUrl, bookingId, callType: data.callType || 'ride_dispatch' },
    });
    if (event.waitUntil) event.waitUntil(p);
  }
});
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    const rawText = event.data && event.data.text ? event.data.text() : '';
    payload = { title: 'PRO RIDER AI', body: rawText || 'New ride alert' };
  }
  const bookingId = payload.bookingId ? String(payload.bookingId) : null;
  const isInAppCall = payload.callType === 'in_app_call';
  const title = String(payload.title || (isInAppCall ? '📞 PRO RIDER AI · Incoming Call' : '📞 PRO RIDER AI · New Ride Call'));
  const body = String(payload.body || 'New ride request nearby — tap to open now.');
  const tag = String(payload.tag || (bookingId ? 'prorider-ride-' + bookingId : 'prorider-push-' + Date.now()));
  const baseUrl = String(payload.url || '/?portal=partner');
  const queryKey = isInAppCall ? 'incomingCall' : 'incomingRide';
  const targetUrl =
    bookingId && !baseUrl.includes(queryKey + '=')
      ? baseUrl + (baseUrl.includes('?') ? '&' : '?') + queryKey + '=' + encodeURIComponent(bookingId)
      : baseUrl;
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: true,
      silent: false,
      requireInteraction: payload.urgent !== false || isInAppCall,
      timestamp: Date.now(),
      vibrate: [850, 220, 850, 220, 850],
      data: {
        url: targetUrl,
        bookingId,
        bookingMode: payload.bookingMode ? String(payload.bookingMode) : undefined,
        callType: payload.callType || 'ride_dispatch',
        isOfflineNotice: Boolean(payload.isOfflineNotice),
        callAlertEnabled: payload.callAlertEnabled !== false,
        ringDurationSec: Number(payload.ringDurationSec ?? (isInAppCall ? 20 : 10)),
      },
    });
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      client.postMessage({
        type: isInAppCall ? 'PR_PUSH_IN_APP_CALL' : 'PR_PUSH_RIDE',
        payload: { ...payload, bookingId, title, body, url: targetUrl },
      });
    }
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const targetPath = String((event.notification && event.notification.data && event.notification.data.url) || '/?portal=partner');
  const isInAppCall =
    (event.notification && event.notification.data && event.notification.data.callType === 'in_app_call') ||
    targetPath.includes('incomingCall=');
  const fullTargetUrl = new URL(targetPath, self.location.origin).href;
  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if ('focus' in client) {
        await client.focus();
        client.postMessage({
          type: isInAppCall ? 'PR_INCOMING_CALL_OPEN' : 'PR_NOTIFICATION_CLICKED',
          url: targetPath,
          bookingId: (event.notification && event.notification.data && event.notification.data.bookingId) || null,
        });
        return;
      }
    }
    await self.clients.openWindow(fullTargetUrl);
  })());
});
`;
    app.get('/sw.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(devSwScript);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: {
          server: httpServer,
          path: '/__vite_ws',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      const resolveRuntimeMapsKey = (): string =>
        String(
          process.env.VITE_GOOGLE_MAPS_API_KEY ||
            process.env.GOOGLE_MAPS_API_KEY ||
            process.env.MAPS_API_KEY ||
            ''
        ).trim();

      let cachedIndexHtml: string | null = null;
      const getInjectedIndexHtml = (): string => {
        if (!cachedIndexHtml) {
          cachedIndexHtml = fs.readFileSync(indexPath, 'utf-8');
        }
        const mapsKey = resolveRuntimeMapsKey();
        if (!mapsKey) return cachedIndexHtml;
        const safeJson = JSON.stringify({ googleMapsApiKey: mapsKey })
          .replace(/</g, '\\u003c')
          .replace(/\u2028|\u2029/g, '');
        const runtimeScript = `<script>window.__PR_PUBLIC_CONFIG__=${safeJson};</script>`;
        if (cachedIndexHtml.includes('</head>')) {
          return cachedIndexHtml.replace('</head>', `${runtimeScript}</head>`);
        }
        return `${runtimeScript}${cachedIndexHtml}`;
      };

      const hashedAssetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(hashedAssetsDir)) {
        app.use(
          '/assets',
          express.static(hashedAssetsDir, {
            etag: true,
            lastModified: true,
            setHeaders: (res, filePath) => {
              const normalized = filePath.replace(/\\/g, '/');
              const base = path.basename(normalized);
              const isMutablePublicMedia =
                normalized.includes('/assets/aistudio/') ||
                normalized.includes('/assets/fleet/') ||
                normalized.includes('/assets/avatars/');
              const isViteHashedBundle =
                !isMutablePublicMedia &&
                /-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|png|jpe?g|webp|svg|avif)$/i.test(base);

              if (isViteHashedBundle) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
              } else {
                res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
              }
            },
          })
        );
      }
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
          setHeaders: (res, filePath) => {
            const base = path.basename(filePath);
            if (
              base === 'index.html' ||
              base === 'version.json' ||
              base === 'sw.js' ||
              base === 'registerSW.js' ||
              base === 'manifest.webmanifest' ||
              /^workbox-.*\.js$/i.test(base)
            ) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
              res.setHeader('Pragma', 'no-cache');
              res.setHeader('Expires', '0');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found' });
          return;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.send(getInjectedIndexHtml());
      });
    } else {
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found' });
          return;
        }
        res.status(503).send('<html><body style="font-family:sans-serif;text-align:center;padding:50px;"><h1>PRO RIDER AI Server Running</h1><p>Frontend assets are initializing. Please refresh in a moment.</p><p><a href="/api/health">Check API Health</a></p></body></html>');
      });
    }
  }

  // Global JSON error handler — catches malformed JSON payloads, oversized bodies, and unexpected route errors cleanly
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Uploaded payload is too large. Please compress and try again.' });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    console.error(`[PRO RIDER AI] Route error on ${req.method} ${req.path}:`, err?.message || err);
    res.status(Number(err?.status || 500)).json({
      error: 'Temporary server error. Please try again.',
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`PRO RIDER AI server listening on http://0.0.0.0:${port}`);
    startAutomatedBackupScheduler();
  });

  const gracefulShutdown = () => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore checkpoint errors during shutdown
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start PRO RIDER AI server:', err);
  process.exit(1);
});
