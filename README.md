# Keuanganku

Aplikasi pengelolaan keuangan pribadi berbasis **pembukuan berpasangan (*double-entry accounting*)** yang berjalan sepenuhnya di sisi klien (*local-first*). Setiap transaksi menghasilkan jurnal seimbang (debit = kredit) yang secara otomatis menyusun buku besar, neraca saldo, laporan keuangan lengkap, serta buku kerja Excel siap cetak.

| Atribut | Spesifikasi |
|---|---|
| Versi | `1.5.1` |
| Platform | Web PWA (luring) & Android APK (Capacitor 8) |
| Tumpukan Teknologi | React 19, TypeScript 5.9, Vite 8, Zustand 5, Recharts 3, ExcelJS 4, Framer Motion 13 |
| Dukungan Browser | Chrome/Edge 111+, Safari 16.4+, Firefox 113+, Android System WebView 111+ |
| Penyimpanan Data | `localStorage` sisi klien (kunci `neraca.data` & `neraca.prefs`) + cadangan JSON v3 |

---

## Kapabilitas Utama

### Pencatatan & Akuntansi
- **Transaksi terstruktur:** pemasukan, pengeluaran, pengembalian dana, transfer antarrekening (dengan biaya admin), hutang & piutang (pencairan, pembelian/penjualan kredit, pembayaran pokok/bunga, hapus buku), serta rekonsiliasi saldo dompet.
- **Jurnal & buku besar:** jurnal umum manual dan jurnal penyesuaian (AJP) dengan validasi keseimbangan, buku besar bersaldo berjalan, jurnal penutup otomatis, dan neraca saldo.
- **Kunci periode (tutup buku):** memblokir penambahan, perubahan, atau penghapusan transaksi, saldo awal, dan aset tetap pada tanggal yang telah dikunci.
- **Pemeriksaan integritas buku:** mendeteksi transaksi gagal dijurnal, jurnal tidak seimbang, pembayaran melampaui pokok, duplikasi nomor bukti atau kode akun, serta pelepasan aset tidak valid.

### Pelaporan & Ekspor Excel
- **Laporan keuangan:** Laba Rugi, Posisi Keuangan (Neraca), Arus Kas (metode langsung dan rekonsiliasi tidak langsung), Perubahan Ekuitas, Neraca Lajur 10 kolom, Rasio Keuangan, Umur Piutang & Hutang, dan Anggaran vs Realisasi dengan opsi kolom komparatif.
- **Ekspor `.xlsx`:** buku kerja terpadu berisi sampul, ikhtisar, daftar isi berhyperlink, rumus aktif (`SUM`/`SUBTOTAL`), baris kontrol keseimbangan otomatis, tata letak cetak A4, dan netralisasi formula untuk kolom teks bebas.

### Perencanaan, Aset & Persediaan
- **Anggaran & target tabungan:** anggaran pengeluaran maupun pembayaran hutang (rutin atau khusus per bulan hingga 12 bulan ke depan), rincian transaksi terealisasi, serta target tabungan yang terhubung ke saldo dompet.
- **Aset tetap:** penyusutan bulanan otomatis (garis lurus atau saldo menurun ganda), opsi aset tidak disusutkan, dan pelepasan aset dengan perhitungan laba/rugi otomatis.
- **Persediaan:** katalog barang, mutasi masuk/keluar/opname/transfer, multi-lokasi, pesanan pembelian (*purchase order*), serta perhitungan HPP otomatis berbasis rata-rata tertimbang.

### Antarmuka & Aksesibilitas
- Dasbor modular (20 widget) dengan pengaturan tata letak, mode *Sederhana* dan *Akuntan*, navigasi yang dapat disesuaikan, serta tema terang/gelap/sistem.
- Palet perintah (`⌘/Ctrl + K`), urungkan/ulangi (`⌘/Ctrl + Z`), input nominal berkalkulator (`+ − × ÷`, akhiran `k`/`j`), mode privasi nominal, dan mode hemat performa (`data-perf=lite`) untuk perangkat berdaya rendah.

---

## Struktur Direktori

```text
src/
├─ accounting/    Mesin akuntansi murni: bagan akun, jurnal, buku besar, laporan, arus kas,
│                 periode, kunci periode, anggaran, target, persediaan, integritas, wawasan
├─ app/           Navigasi, breakpoint, pintasan, tata letak dasbor, daftar laporan, cadangan JSON
├─ store/         State Zustand, persistensi lokal tertunda, riwayat undo/redo, data contoh
├─ export/        Pembangun buku kerja Excel (excelCore, excelReportSheet, excelSheets, excel)
├─ pages/         Halaman aplikasi (lazy-loaded per rute)
├─ components/    Komponen UI dasar (ui/), kerangka (layout/), formulir (forms/), grafik (charts/),
│                 dasbor (dashboard/), palet perintah (command/), dan modul fitur lainnya
├─ hooks/, lib/   Utilitas format, parser nominal, fokus, lapisan overlay, ikon, diagnostik, simpan berkas
├─ assets/fonts/  Font Inter (SIL OFL) dan subset font Flaticon UIcons yang di-host lokal
└─ styles/        Lapisan kaskade CSS (layers.css), token, komponen, tata letak, dan gaya per halaman (pages/)
e2e/              Uji regresi tata letak Playwright (lintas lebar layar, tema, dan skala huruf)
scripts/          uicons.mjs (subset ikon) dan css-guard.mjs (penjaga aturan CSS + baseline)
public/           Aset statis PWA dan halaman fallback pembaruan WebView APK
android/          Proyek native Android (Capacitor 8)
docs/             Dokumentasi desain sistem dan riset audit keamanan/arsitektur
```

---

## Pengembangan Lokal

**Prasyarat:** Node.js `>= 20.19.0` (disarankan versi 22, lihat `.nvmrc`).

```bash
npm install
npm run dev
```

Aplikasi tersedia di `http://localhost:5173`.

### Daftar Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server pengembangan Vite |
| `npm run check` | Menjalankan pemeriksaan ikon, `css-guard`, typecheck (`src` & `e2e`), dan seluruh unit test |
| `npm test` | Menjalankan unit test Vitest |
| `npm run test:layout` | Menjalankan uji tata letak Playwright (jalankan `npx playwright install chromium` sekali di awal) |
| `npm run build` | Membangun bundle produksi Web PWA ke direktori `dist/` |
| `npm run preview` | Menjalankan pratinjau lokal hasil build produksi |
| `npm run uicons` | Menyusun ulang `src/styles/uicons.css` dan subset font ikon dari `src/lib/glyphs.tsx` (butuh `hb-subset`) |
| `npm run css-guard` | Memeriksa kepatuhan aturan CSS terhadap `scripts/css-guard.baseline.json` |
| `npm run android:build` | Menjalankan pipeline penuh build APK rilis Android |

---

## Build Android (APK)

**Prasyarat:** JDK 21 dan Android SDK (platform 36) melalui `ANDROID_HOME` atau `sdk.dir` di `android/local.properties`.

```bash
npm run android:build
```

Alur eksekusi skrip:
1. `npm run check` — validasi ikon, CSS, tipe, dan unit test.
2. `vite build --mode native` — membangun bundle tanpa service worker PWA (menyertakan `sw.js` pencabut cache lama).
3. `npx cap sync android` — menyalin aset `dist/` dan konfigurasi Capacitor ke `android/`.
4. `./gradlew assembleRelease` — menghasilkan `app-release-unsigned.apk` di `android/app/build/outputs/apk/release/`.

**Catatan rilis & perangkat:**
- Tandatangani APK rilis menggunakan `zipalign` dan `apksigner` sebelum distribusi. Untuk pengujian cepat di perangkat, gunakan `cd android && ./gradlew assembleDebug`.
- Saat menaikkan versi rilis, perbarui serentak `versionCode` dan `versionName` di `android/app/build.gradle`, `version` di `package.json`, serta `APP_VERSION` di `src/app/backup.ts`.
- Skala huruf sistem dibatasi maksimal 130% (`MainActivity.java`), inset edge-to-edge dikelola lewat token `--safe-*`, WebView di bawah versi 111 dialihkan ke `public/webview-update.html`, dan panel diagnostik perangkat tersedia di *Pengaturan › Tentang*.

---

## Deployment Web (Vercel)

Konfigurasi deployment telah didefinisikan pada `vercel.json` (SPA rewrite, cache aset statis immutable, dan header keamanan HTTP).

1. Impor repositori di [vercel.com](https://vercel.com) (**Add New → Project**).
2. Pastikan konfigurasi terdeteksi sebagai Vite (`Build Command: npm run build`, `Output Directory: dist`).
3. Jalankan **Deploy**.

---

## Referensi Mesin Akuntansi

### Pemetaan Jurnal Otomatis

| Jenis Transaksi | Debit | Kredit |
|---|---|---|
| Pemasukan | Kas/Bank | Pendapatan |
| Pengeluaran | Beban | Kas/Bank/Kartu Kredit |
| Transfer | Akun tujuan (+ Biaya Admin) | Akun asal |
| Hutang baru (tunai / beli kredit) | Kas/Bank atau Beban | Hutang |
| Bayar hutang | Hutang (+ Beban Bunga) | Kas/Bank |
| Piutang baru (tunai / jual kredit) | Piutang | Kas/Bank atau Pendapatan |
| Terima piutang | Kas/Bank | Piutang (+ Pendapatan Bunga) |
| Hapus buku piutang | Beban Piutang Tak Tertagih | Piutang |
| Saldo awal | Aset | Ekuitas Saldo Awal |
| Perolehan aset tetap | Aset Tetap | Kas/Bank |
| Penyusutan bulanan | Beban Penyusutan | Akumulasi Penyusutan |

### Prinsip & Batasan Inti
- **Integritas buku besar:** jurnal manual tidak seimbang atau merujuk akun tidak valid tidak pernah diposting dan langsung ditandai pada pemeriksaan integritas.
- **Presisi & penomoran:** pembulatan 2 desimal simetris (*half away from zero*); nomor bukti bersifat permanen dan tidak dipakai ulang setelah penghapusan.
- **Dasar pencatatan campuran:** pemasukan/pengeluaran harian berbasis kas; penyusutan, piutang, dan hutang kredit berbasis akrual; bunga pinjaman diakui saat dibayar.
- **Penutupan & laba ditahan:** jurnal penutup dibentuk secara virtual oleh mesin laporan; laba tahun sebelumnya digabung ke akun Saldo Laba pada neraca saldo dan neraca lajur.
- **Kunci periode menyeluruh:** seluruh mutasi melewati satu gerbang `commit` yang menolak perubahan di periode terkunci, termasuk pengubahan jenis akun yang telah dipakai maupun awal tahun buku (kecuali pemulihan cadangan dan atur ulang data).
- **Penyusutan & rasio:** saldo menurun ganda menggunakan tarif tahunan `2 / umur` dibagi 12 per bulan hingga beralih ke garis lurus dan berhenti tepat di nilai sisa; ROA/ROE disetahunkan untuk periode pendek; dana darurat berbasis beban operasional tunai; DSR mencakup pembayaran pokok/bunga hutang dan pinjaman di luar pelunasan tagihan kartu kredit.

---

## Dokumentasi Teknis

Rincian desain sistem dan acuan audit keamanan tersedia di [docs/README.md](docs/README.md):
- [Paritas APK dan Sistem Tata Letak](docs/design/apk-parity-and-layout-system.md)
- [Perencanaan Anggaran per Bulan](docs/design/monthly-budget-planning.md)
- [Riset Audit Keamanan, Higienitas Repositori, dan Arsitektur](docs/research/security-and-architecture-audit.md)

**Atribusi aset:** Font *Inter* (SIL OFL, `src/assets/fonts/OFL-Inter.txt`) dan ikon [Flaticon UIcons](https://www.flaticon.com/uicons) (Regular Rounded & Solid Rounded).
