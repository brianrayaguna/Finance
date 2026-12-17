import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Pengganti `sw.js` untuk bundle APK. Tidak didaftarkan oleh index.html; berkas ini hanya diambil oleh
 * service worker lama yang masih terpasang dari versi APK sebelumnya saat browser memeriksa pembaruan.
 * Service worker lama menyajikan index.html dari cache sehingga kode baru tidak pernah berjalan — versi
 * pengganti ini langsung aktif, mengosongkan cache, mencabut registrasinya, lalu memuat ulang halaman.
 */
const RETIRING_SERVICE_WORKER = `self.addEventListener('install', function () {
  self.skipWaiting();
});
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.registration.unregister(); })
      .then(function () { return self.clients.matchAll({ type: 'window' }); })
      .then(function (clients) {
        return Promise.all(
          clients.map(function (client) {
            return 'navigate' in client ? client.navigate(client.url).catch(function () {}) : undefined;
          }),
        );
      })
  );
});
`;

function retireServiceWorker(): Plugin {
  return {
    name: 'keuanganku:retire-service-worker',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: RETIRING_SERVICE_WORKER });
    },
  };
}

// `vite build --mode native` menghasilkan bundle untuk APK: tanpa service worker, karena aset sudah
// dikemas di dalam aplikasi dan service worker justru bisa menyajikan versi lama setelah pembaruan.
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    mode === 'native' && retireServiceWorker(),
    VitePWA({
      disable: mode === 'native',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        name: 'Keuanganku',
        short_name: 'Keuanganku',
        description:
          'Keuanganku — catatan keuangan pribadi dengan pembukuan double-entry, laporan keuangan lengkap, dan ekspor Excel.',
        lang: 'id',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#F7F5F4',
        theme_color: '#F7F5F4',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-192x192-maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'pwa-512x512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/webview-update\.html$/, /^\/assets\//],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        // exceljs (±1 MB) dan recharts (±415 KB) tetap lazy; diambil saat dibutuhkan, bukan saat instal awal.
        // inter-latin-ext tidak dipakai bahasa Indonesia; webview-update.html khusus APK; pwa-*.png otomatis dari manifest.
        globIgnores: [
          '**/excel-*.js',
          '**/RechartsCharts-*.js',
          '**/inter-latin-ext-*.woff2',
          '**/plus-jakarta-sans-latin-ext-*.woff2',
          'webview-update.html',
          'pwa-*.png',
        ],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(?:excel|RechartsCharts)-.*\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'keuanganku-lazy', expiration: { maxEntries: 4 } },
          },
        ],
      },
    }),
  ],
  server: { port: 5173, host: true },
  build: {
    // Batas bawah mengikuti fitur CSS yang dipakai (color-mix, oklch, :has, container query).
    // APK menolak WebView di bawah 111 lewat android.minWebViewVersion di capacitor.config.ts.
    target: ['es2020', 'chrome111', 'safari16.4', 'firefox121', 'edge111'],
    cssTarget: ['chrome111', 'safari16.4', 'firefox121', 'edge111'],
    chunkSizeWarningLimit: 1100,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (!norm.includes('node_modules')) return;
          // recharts sengaja tidak dipaksa ke chunk sendiri: chunk manual ikut menampung helper bersama
          // sehingga terunduh & di-parse saat start. Biarkan ikut chunk lazy RechartsCharts.
          // framer-motion juga tidak dipaksa: fiturnya (domMax) dimuat lazy lewat <LazyMotion>.
          if (norm.includes('/react-router')) return 'vendor-router';
          if (norm.includes('/react-dom/') || norm.includes('/react/') || norm.includes('/scheduler/')) return 'vendor-react';
        },
      },
    },
  },
}));
