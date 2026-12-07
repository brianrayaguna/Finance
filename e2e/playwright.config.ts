import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

/**
 * Uji tata letak lintas ukuran: setiap kombinasi lebar × tema × ukuran huruf memeriksa semua
 * halaman utama dengan data contoh. Jalankan dengan `npm run test:layout`.
 */
const PORT = 5179;
const ROOT = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  timeout: 180_000,
  use: {
    browserName: 'chromium',
    baseURL: `http://localhost:${PORT}`,
    reducedMotion: 'reduce',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    cwd: ROOT,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
