import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import legacy from '@vitejs/plugin-legacy';

export default defineConfig({
  build: {
    // lower newer CSS (inset, nesting, colour functions…) for older Safari / Android browsers
    cssTarget: ['chrome64', 'safari13', 'firefox67', 'edge79'],
  },
  plugins: [
    react(),
    // modern browsers get the normal bundle (+ the few polyfills they miss); older ones get a transpiled fallback
    legacy({
      targets: ['defaults', 'safari >= 13', 'ios >= 13', 'chrome >= 64', 'firefox >= 67', 'samsung >= 9', 'not dead', 'not IE 11'],
      // only what the code really uses that iOS 13 / old Android lack
      modernPolyfills: ['es.string.replace-all', 'es.array.flat', 'es.array.flat-map', 'es.object.from-entries'],
    }),
    VitePWA({
      // reloading onto a new version is handled by src/lib/appUpdate.ts (never in the middle of a game)
      registerType: 'prompt',
      injectRegister: false,
      devOptions: { enabled: false },
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg', 'court/*.webp', 'push-sw.js'],
      manifest: {
        name: 'Ramy Tounsi',
        short_name: 'Ramy',
        description: 'Tunisian Rami online with your friends',
        theme_color: '#0b4f8a',
        background_color: '#0d2238',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // a new version takes over at once: waiting for the page's permission would leave an old cached build
        // (which never asks) stuck in front of it forever
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        // old browsers fetch their transpiled bundle on demand; don't make every phone cache it
        globIgnores: ['**/*-legacy-*.js'],
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
});
