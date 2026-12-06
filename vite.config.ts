import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icon.svg'],
        manifest: {
          id: '/',
          name: 'Madrasah',
          short_name: 'Madrasah',
          description: 'Sistem Operasi Pengetahuan Pribadi dengan pendekatan Ta\'dib',
          theme_color: '#f9fafb',
          background_color: '#f9fafb',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-512x512.png',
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
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          // 20 MB: chunk OpenCV.js lazy (~15,5 MB, wasm ter-embed) harus ikut
          // precache agar Mode Scan tetap jalan offline. Chunk ini hanya
          // diunduh sekali saat install/update service worker (transfer
          // ~3,9 MB gzip) dan tidak memengaruhi loading awal aplikasi karena
          // dimuat lazy hanya saat editor Mode Scan dibuka.
          maximumFileSizeToCacheInBytes: 20971520,
          // L-4: jangan biarkan service worker mencegat navigasi /api/* —
          // request API (mis. /api/health yang dibuka langsung) harus sampai
          // ke server, bukan dijawab dengan index.html lalu 404 aplikasi.
          // Allowlist ini menggantikan default Workbox, jadi pola di bawah
          // mengizinkan semua rute SPA kecuali yang berawalan /api/.
          navigateFallbackAllowlist: [/^(?!\/api\/).*$/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      })
    ],
    build: {
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('@xenova/transformers') || id.includes('onnxruntime-web')) {
              return 'vendor-transformers';
            }
            if (id.includes('node_modules/d3') || id.includes('node_modules/recharts')) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/katex') || id.includes('remark-math') || id.includes('rehype-katex')) {
              return 'vendor-math';
            }
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router-dom') || id.includes('node_modules/zustand')) {
              return 'vendor-core';
            }
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
