import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      // autoUpdate: a new version takes over by itself (Samsung Internet and phones never surfaced the old prompt).
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: 'Blestonex Engineering Suite',
        short_name: 'BES',
        description: 'Offline engineering tools: redline and as-built reissue',
        theme_color: '#006633',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'static/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'static/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'static/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ttf,pdf,woff2}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  worker: { format: 'es' },
});
