# Paritas APK dan sistem tata letak — desain

## Tujuan

- Pada lebar layar dan ukuran huruf yang sama, APK Android tampil dan berperilaku sama dengan versi web.
- Semua halaman memakai satu kerangka halaman, satu set kelas ukuran jendela, dan CSS yang berlapis, sehingga tata letak ponsel tersusun konsisten.
- Perbaikan performa hanya dilakukan berdasarkan hasil pengukuran di perangkat.

## Bukan tujuan

- Mengganti kerangka antarmuka atau pembungkus WebView native dengan teknologi UI lain. Mesin akuntansi tetap TypeScript. Tinjau ulang hanya jika profil di perangkat kelas bawah menunjukkan `buildJournal`/`getBooks` memakan lebih dari 16 ms per interaksi dengan data nyata.

## Paritas runtime APK

| Sumber perbedaan | Keputusan |
|---|---|
| WebView mengikuti skala huruf sistem secara otomatis | `MainActivity` menetapkan text zoom = `min(fontScale, 1,3) × 100`, sehingga skala huruf sistem tetap dihormati tetapi dibatasi 130%. |
| Fitur CSS di atas target build (`color-mix()`, `oklch()`, `:has()`, container query) | Versi minimum mesin WebView adalah 111. WebView yang lebih lama diarahkan ke halaman `webview-update.html`. Target build disamakan, dan token warna diberi nilai statis sebagai fallback. |
| Service worker PWA ikut aktif di dalam APK | Build mode `native` tidak menyertakan service worker. Saat APK dibuka, registrasi dan cache lama dicabut. |
| Inset bilah sistem | `EdgeToEdge.enable()` dipanggil di `MainActivity`. `insetsHandling: 'css'` tetap dipakai, dengan token `--safe-*` sebagai satu-satunya sumber inset. |
| Perbedaan antarperangkat sulit dilacak | Panel diagnostik di Pengaturan › Tentang (khusus APK) menampilkan versi mesin, viewport, DPR, inset, text zoom, dan mode hemat. |

## Sistem tata letak

- **Kelas ukuran jendela** dengan sumber nilai tunggal `src/app/breakpoints.ts`:
  - compact `< 600px`: navigasi bawah, satu kolom;
  - medium `600–1023px`: rail sidebar 68px;
  - expanded `≥ 1024px`: sidebar penuh.
- Media query hanya dipakai untuk kerangka aplikasi. Komponen menyesuaikan diri lewat container query terhadap lebar isi halaman (`page`), lembar samping (`sheet`), atau dialog (`modal`). Dialog termasuk kerangka: posisinya, berupa lembar bawah di compact, mengikuti kelas jendela, sedangkan isinya mengikuti lebar dialog.
- **Kerangka halaman** `PageHeader` (`src/components/layout/Page.tsx`) dengan slot `title`, `subtitle`, `meta`, `toolbar`, `primaryAction`, `secondaryActions`, dan `tabs`. Di compact, judul tampil di bilah atas; satu baris alat berisi kontrol periode/filter di kiri, menu "⋯" berisi semua aksi sekunder, dan aksi utama berupa ikon di kanan. Halaman tanpa kontrol periode/filter tetapi bertab menaruh aksinya di ujung kanan baris tab, sehingga tidak ada baris yang hanya berisi satu tombol; halaman tanpa kontrol dan tanpa tab mengisi kiri baris aksi dengan info singkat `meta`. Di medium dan expanded, dua aksi sekunder pertama tampil sebagai tombol dan sisanya di menu "⋯". `PageTabs` adalah tab yang bisa digeser mendatar dengan tepi memudar.
- **Token tahan pembesaran teks:** ukuran huruf dan ikon memakai `rem`; kontrol, baris, dan pil yang berisi teks memakai `min-height` + padding, sedangkan kotak ikon, titik, bilah, dan sel tabel boleh tetap. Spasi memakai skala `--space-1…8` (4–20px).
  - Nominal di sel sempit (strip ringkasan, statistik akun, label tab bawah) memakai `font-size: min(<ukuran>, <n>cqi)` dengan selnya sebagai wadah, sehingga mengecil mengikuti lebar sel, bukan terpotong. Untuk nominal, 12cqi memuat "−Rp 999.999.999" utuh.
  - Batas container query yang bergantung pada panjang teks (lebar kolom tabel, jumlah kolom ringkasan) ditulis dalam `rem`, sehingga tata letak yang lebih lega dipakai lebih awal saat huruf diperbesar.
- **Lapisan CSS:** `tokens, base, components, layout, pages, utilities`, dideklarasikan di `src/styles/layers.css` yang diimpor pertama. Lapisan yang lebih belakang menang tanpa melihat spesifisitas, sehingga penimpaan tidak butuh `!important`; `!important` hanya tersisa untuk mode hemat, gerak dikurangi, cetak, dan fon ikon. Gaya yang hanya dipakai satu halaman lazy disimpan di `src/styles/pages/<halaman>.css` dan diimpor oleh halaman itu, sehingga ikut dimuat bersama potongan halamannya; `src/styles/pages/shared.css` berisi gaya bersama dan Ringkasan, dan dimuat sejak awal. Penyesuaian ponsel ditulis di samping aturan komponennya.
- **Gaya inline** hanya untuk nilai dinamis, dan itu pun lewat variabel CSS. Gaya statis memakai kelas komponen atau kelas utilitas kecil di lapisan `utilities`.
- **Penjaga CSS** (`scripts/css-guard.mjs`) di `npm run check` membandingkan empat jumlah dengan angka dasar `scripts/css-guard.baseline.json`: media query lebar di luar sintaks rentang 600/1024, `!important`, `height: Npx`, dan `style={{` di TSX. Jumlah yang naik menggagalkan pemeriksaan; jumlah yang turun harus dikunci dengan `npm run css-guard -- --update` agar tidak bisa naik lagi.

## Verifikasi

- Uji tata letak otomatis (`npm run test:layout`, `e2e/layout-matrix.e2e.ts`) dengan matriks lebar 360/412/600/1024/1280 × tema terang/gelap × huruf 100%/130% atas 14 halaman utama berisi data contoh, ditambah formulir Catat Transaksi. Pemeriksaannya: tidak ada overflow horizontal; tidak ada teks yang terpotong, meluber dari kotaknya, menimpa teks lain, atau menempel pada kotak teks di sebelahnya; dan tab bawah tidak menutupi konten terakhir setelah digulir ke dasar.
- Uji di perangkat:
  - skala huruf Normal, Besar, dan Maks;
  - navigasi gestur dan tiga tombol;
  - keyboard terbuka di formulir;
  - pembaruan APK di atas versi sebelumnya.
- Performa diukur di perangkat kelas bawah dengan target cold start < 1,5 dtk, tidak ada long task > 50 ms saat menggulir, dan dialog terbuka < 100 ms.
