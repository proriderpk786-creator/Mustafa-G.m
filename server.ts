import 'dotenv/config';
import compression from 'compression';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { initDatabase } from './server/db.ts';
import { registerAppRoutes } from './server/routes.ts';
import { registerAdminRoutes } from './server/adminRoutes.ts';
import { attachWebSocketServer } from './server/ws.ts';

async function startServer() {
  initDatabase();

  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 }));
  app.use((req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (reqOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    }
    next();
  });

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true }));

  registerAppRoutes(app);
  registerAdminRoutes(app);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'PRO RIDER AI' });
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
            maxAge: '365d',
            immutable: true,
          })
        );
      }
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
              res.setHeader('Cache-Control', 'no-cache, must-revalidate');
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
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.send(getInjectedIndexHtml());
      });
    } else {
      app.get('/', (_req, res) => {
        res.send('<html><body style="font-family:sans-serif;text-align:center;padding:50px;"><h1>PRO RIDER AI Server Running</h1><p>Frontend assets are building or pending build.</p><p><a href="/api/health">Check API Health</a></p></body></html>');
      });
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`PRO RIDER AI server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PRO RIDER AI server:', err);
  process.exit(1);
});
