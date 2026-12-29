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
