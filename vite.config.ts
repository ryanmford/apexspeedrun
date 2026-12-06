/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function disableHmrClientWsPlugin(): Plugin {
  return {
    name: 'asr-disable-hmr-ws',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /<script type="module" src="\/@vite\/client"><\/script>/g,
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
      react(),
      tailwindcss(),
      ...(hmrDisabled ? [disableHmrClientWsPlugin()] : []),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: {
          enabled: !hmrDisabled,
          type: 'module',
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
          globIgnores: [
            '**/assets/aistudio/**',
            '**/posters/**',
            '**/*.mp4',
            '**/og/**',
            '**/data/**',
            '**/map-vendor-*.js',
            '**/404.html',
            '**/snapshot.json',
            '**/snapshot-directory.json',
            'players/**',
            'courses/**',
            'setters/**',
            'gyms/**',
            'teams/**',
            'regions/**',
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
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'asr-snapshot-cache',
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
              urlPattern: /^https:\/\/api\.mapbox\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'asr-map-tiles-cache',
                expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        manifest: false,
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'ui-vendor': ['lucide-react'],
            'state-vendor': ['zustand'],
            'map-vendor': ['mapbox-gl'],
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'lucide-react',
        'zustand',
        'localforage',
        '@tanstack/react-virtual',
        'mapbox-gl',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: !hmrDisabled,
    },
    test: {
      isolate: false,
    },
  };
});
