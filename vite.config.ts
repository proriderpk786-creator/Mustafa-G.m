import fs from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const appBuildVersion = (
    env.RAILWAY_GIT_COMMIT_SHA ||
    process.env.RAILWAY_GIT_COMMIT_SHA ||
    env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    env.GITHUB_SHA ||
    process.env.GITHUB_SHA ||
    ''
  )
    .trim()
    .slice(0, 12) || new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const resolvedMapsKey = (
    env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    env.MAPS_API_KEY ||
    process.env.MAPS_API_KEY ||
    ''
  ).trim();

  return {
    define: {
      'import.meta.env.VITE_GOOGLE_MAPS_API_KEY': JSON.stringify(resolvedMapsKey),
      'import.meta.env.VITE_APP_BUILD_VERSION': JSON.stringify(appBuildVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'emit-app-version-json',
        closeBundle() {
          try {
            const outDir = path.resolve(import.meta.dirname, 'dist');
            fs.mkdirSync(outDir, { recursive: true });
            fs.writeFileSync(
              path.join(outDir, 'version.json'),
              JSON.stringify(
                {
                  version: appBuildVersion,
                  builtAt: new Date().toISOString(),
                },
                null,
                2
              ),
              'utf8'
            );
          } catch {
            // ignore non-fatal build version write issues
          }
        },
      },
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'PRO RIDER AI',
          short_name: 'PRO RIDER',
          description: 'Travel with Trust — Smart Mobility Platform for Pakistan',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'App Permissions & Settings',
              short_name: 'Permissions',
              description: 'Manage Location, Mic, Camera, and Ride Bell permissions',
              url: '/passenger?permissions=1',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,svg,woff,woff2}', 'pwa-*.png', 'apple-touch-icon.png', 'assets/fleet/*.webp', 'assets/avatars/*.webp', 'assets/aistudio/onboarding_*.webp', 'assets/aistudio/card_*.webp', 'assets/aistudio/splash_obsidian_hero.webp', 'assets/aistudio/login_obsidian_hero.webp', 'assets/aistudio/Meta_AI_PR_original_under256_20261119_212845_a3de6f23.png'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
    ],
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react-dom/') || id.includes('/react/')) return 'react-vendor';
            if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'firebase-vendor';
            if (id.includes('/maplibre-gl/')) return 'maplibre-vendor';
            if (id.includes('/leaflet/')) return 'leaflet-vendor';
            if (id.includes('/@vis.gl/react-google-maps/')) return 'maps-vendor';
            if (id.includes('/motion/') || id.includes('/framer-motion/')) return 'motion-vendor';
            if (id.includes('/jspdf/') || id.includes('/html2canvas/')) return 'pdf-vendor';
            return undefined;
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'motion/react',
        'd3',
        'jspdf',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@vis.gl/react-google-maps',
        '@capacitor/core',
        '@capacitor/camera',
        '@capacitor/geolocation',
        '@capacitor/local-notifications',
        'workbox-core',
        'workbox-precaching',
        'workbox-routing',
        'workbox-strategies',
        'workbox-cacheable-response',
        'workbox-expiration',
        'workbox-window',
      ],
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
