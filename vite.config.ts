/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function stripPlatformArtifactsPlugin(): Plugin {
  const cleanScratch = () => {
    for (const rel of [
      'public/assets/aistudio',
      'dist/assets/aistudio',
      'bun.lock',
      'bun.lockb',
    ]) {
      try {
        fs.rmSync(path.resolve(__dirname, rel), { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
    try {
      fs.rmdirSync(path.resolve(__dirname, 'public/assets'));
    } catch {
      // keep public/assets if non-empty or already absent
    }
  };
  return {
    name: 'asr-strip-platform-artifacts',
    configResolved() {
      cleanScratch();
    },
    buildStart() {
      cleanScratch();
    },
    closeBundle() {
      cleanScratch();
    },
  };
}

const NO_WS_VITE_CLIENT_SHIM = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
`;

function disableHmrClientWsPlugin(): Plugin {
  return {
    name: 'asr-disable-hmr-ws',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || '').split('?')[0];
        if (reqPath === '/@vite/client' || reqPath.endsWith('/@vite/client')) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(NO_WS_VITE_CLIENT_SHIM);
          return;
        }
        next();
      });
    },
    transformIndexHtml(html) {
      return html.replace(
        /<script\s+type="module"\s+src="(?:[^"]*\/)?@vite\/client"><\/script>/g,
        '',
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const hmrDisabled = process.env.DISABLE_HMR === 'true';
  const rawBase = process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || '/';
  const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const rawMapboxToken = (
    process.env.VITE_MAPBOX_ACCESS_TOKEN ||
    env.VITE_MAPBOX_ACCESS_TOKEN ||
    ''
  ).trim();
  // Only expose public Mapbox tokens (pk.*) to the browser bundle — never secret sk.* keys
  const publicMapboxToken = rawMapboxToken.startsWith('pk.') ? rawMapboxToken : '';

  return {
    base: basePath,
    define: {
      'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(publicMapboxToken),
    },
    plugins: [
      stripPlatformArtifactsPlugin(),
      react(),
      tailwindcss(),
      ...(hmrDisabled ? [disableHmrClientWsPlugin()] : []),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: {
          enabled: false,
          type: 'module',
        },
        workbox: {
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: [
            '**/assets/aistudio/**',
            '**/posters/**',
            '**/*.mp4',
            '**/og/**',
            '**/data/**',
            '**/asr-data-*.js',
            '**/asr-data-compute-*.js',
            '**/map-vendor-*.js',
            '**/video-encoder-vendor-*.js',
            '**/ASRVideoLabView-*.js',
            '**/VideoLabHubLanding-*.js',
            '**/VideoLabHeader-*.js',
            '**/VideoLabExportModal-*.js',
            '**/ASRStopwatchTool-*.js',
            '**/ASRCompareTool-*.js',
            '**/ASRVideoAnnotator-*.js',
            '**/Annotator*-*.js',
            '**/useAnnotatorHotkeys-*.js',
            '**/*video-lab-export*.js',
            '**/*video-lab-shared*.js',
            '**/*annotator-export*.js',
            '**/*annotator-utils*.js',
            '**/*mediabunny*.js',
            '**/*mp4-muxer*.js',
            '**/ASRSubmitModal-*.js',
            '**/SubmitCourseForm-*.js',
            '**/CoursePinPicker-*.js',
            '**/SubmitConfirmation-*.js',
            '**/SubmitReceiptsSection-*.js',
            '**/QuickFrameTimerModal-*.js',
            '**/CourseDetails-*.js',
            '**/PlayerDetails-*.js',
            '**/TeamDetails-*.js',
            '**/RegionDetails-*.js',
            '**/ASRHOF-*.js',
            '**/ASRMap-*.js',
            '**/ASROnboarding-*.js',
            '**/ASRRivalryDrawer-*.js',
            '**/NotFoundView-*.js',
            '**/asr-story-card-*.js',
            '**/fonts/*-latin-ext-*.woff2',
            '**/404.html',
            '**/snapshot.json',
            '**/snapshot-directory.json',
            'players/**',
            'courses/**',
            'setters/**',
            'gyms/**',
            'teams/**',
            'regions/**',
            'rankings/**',
            'hof/**',
            'wof/**',
            'home/**',
            'stats/**',
            'map/**',
            'submit/**',
            'lab/**',
            'studio/**',
            'admin/**',
          ],
          navigateFallbackDenylist: [
            /^\/api\//,
            /\/snapshot(?:-directory)?\.json$/,
            /\/data\/.*\.json$/,
            /(?:^|\/)og\//,
            /\.[a-z0-9]+$/i,
          ],
          runtimeCaching: [
            {
              urlPattern: ({ url }) =>
                url.pathname === '/api/snapshot' ||
                url.pathname.endsWith('/snapshot.json') ||
                url.pathname.endsWith('/snapshot-directory.json'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'asr-snapshot-cache',
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) =>
                /^\/api\/(players|courses)\//.test(url.pathname) ||
                /\/data\/(players|courses)\/.*\.json$/i.test(url.pathname),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'asr-entity-detail-cache',
                expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) =>
                (url.hostname === 'api.mapbox.com' ||
                  /^(?:[a-z0-9-]+\.)?tiles\.mapbox\.com$/i.test(url.hostname) ||
                  /^[a-d]\.basemaps\.cartocdn\.com$/i.test(url.hostname)) &&
                !url.pathname.includes('/geocoding/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'asr-map-tiles-cache',
                expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: ({ url }) => /\/posters\/.*\.webp$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'asr-hero-posters-cache',
                expiration: { maxEntries: 15, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) =>
                /\/assets\/.*\.js$/i.test(url.pathname) ||
                /\/fonts\/.*\.woff2$/i.test(url.pathname),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'asr-lazy-assets-cache',
                expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        manifest: false,
      }),
    ],
    esbuild: {
      target: 'es2022',
    },
    worker: {
      format: 'es',
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            const norm = id.replace(/\\/g, '/');
            if (
              norm.includes('/node_modules/mediabunny/') ||
              norm.includes('/node_modules/mp4-muxer/')
            ) {
              return 'video-encoder-vendor';
            }
            if (norm.includes('/node_modules/mapbox-gl/')) {
              return 'map-vendor';
            }
            if (
              norm.includes('/node_modules/react/') ||
              norm.includes('/node_modules/react-dom/') ||
              norm.includes('/node_modules/scheduler/') ||
              norm.includes('/node_modules/react-router/') ||
              norm.includes('/node_modules/react-router-dom/') ||
              norm.includes('/node_modules/@remix-run/router/')
            ) {
              return 'react-vendor';
            }
            if (norm.includes('/node_modules/lucide-react/')) {
              return 'ui-vendor';
            }
            if (norm.includes('/node_modules/zustand/')) {
              return 'state-vendor';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'es2022',
      },
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'lucide-react',
        'zustand',
        '@tanstack/react-virtual',
        'mapbox-gl',
        'mediabunny',
        'mp4-muxer',
      ],
      needsInterop: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'mapbox-gl',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router-dom', 'zustand'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: !hmrDisabled,
      ...(hmrDisabled ? { ws: false } : {}),
    },
    test: {
      isolate: false,
    },
  };
});
