# Riset Audit Keamanan, Higienitas Repositori, dan Arsitektur

Dokumen ini merangkum temuan dari dokumentasi primer resmi (Android Developers, Capacitor, Gradle, Firebase, OWASP, Microsoft Open XML, ExcelJS, Vercel, Vite, MDN Web Docs, WebKit, dan Chromium) sebagai acuan audit keamanan, higienitas GitHub, dan ketahanan arsitektur untuk **Keuanganku** (aplikasi keuangan pribadi *local-first* berbasis React 19 + TypeScript + Vite 8 PWA + Capacitor 8 Android APK + ExcelJS + deployment statis Vercel).

---

## 1. Higienitas GitHub untuk Proyek Capacitor 8 Android + Gradle

Capacitor memperlakukan direktori `android/` sebagai proyek native milik pengembang yang dikelola langsung di dalam *version control* (bukan artefak sekali pakai). Meski demikian, artefak build, salinan aset web hasil sinkronisasi, konfigurasi mesin lokal, serta kredensial penandatanganan (*signing*) harus dipisahkan secara tegas melalui `.gitignore`.

Sumber primer:
- Capacitor — *Migrating to Capacitor / Native Projects*: https://capacitorjs.com/docs/v6/cordova/migrating-from-cordova-to-capacitor
- Capacitor — *Development Workflow*: https://capacitorjs.com/docs/basics/workflow
- Capacitor — Template resmi `android-template/.gitignore`: https://github.com/ionic-team/capacitor/blob/main/android-template/.gitignore
- Capacitor — Generator Gradle `cli/src/android/update.ts`: https://github.com/ionic-team/capacitor/blob/53a47dd9/cli/src/android/update.ts
- Gradle — *Gradle Wrapper*: https://docs.gradle.org/current/userguide/gradle_wrapper.html
- Gradle — *Securing the Build Tool*: https://docs.gradle.org/current/userguide/securing_build_tool.html
- Gradle — *Best Practices for Security*: https://docs.gradle.org/current/userguide/best_practices_security.html
- Android Developers — *Sign your app*: https://developer.android.com/studio/publish/app-signing
- Android Developers — *Android build structure*: https://developer.android.com/build/android-build-structure
- Firebase — *Google services Gradle plugin and JSON config file*: https://firebase.google.com/docs/android/google-services-plugin-and-file
- Firebase — *Learn about and manage API keys for Firebase*: https://firebase.google.com/docs/projects/api-keys

### Matriks Keputusan Berkas di `android/`

| Berkas / Direktori | Status Git | Alasan & Rujukan Primer |
| --- | --- | --- |
| `android/app/src/main/assets/public` | **Abaikan (`.gitignore`)** | Direktori salinan hasil build web (`dist/`) yang ditulis ulang setiap `npx cap sync` atau `npx cap copy`. Diabaikan bersama `app/src/main/assets/capacitor.config.json`, `app/src/main/assets/capacitor.plugins.json`, `app/src/main/res/xml/config.xml`, dan `capacitor-cordova-android-plugins`. |
| `android/app/capacitor.build.gradle` & `android/capacitor.settings.gradle` | **Commit (jangan edit manual)** | Dihasilkan oleh `npx cap update` / `npx cap sync`, namun tidak masuk `.gitignore` bawaan Capacitor karena `android/settings.gradle` dan `android/app/build.gradle` langsung meng-`apply` keduanya. Keduanya hanya berisi path relatif ke `node_modules/@capacitor/*` tanpa kredensial. |
| `android/gradle/wrapper/gradle-wrapper.jar` (`gradle-wrapper.properties`, `gradlew`, `gradlew.bat`) | **Wajib Commit + Verifikasi** | Dokumentasi Gradle menegaskan keempat berkas Wrapper harus masuk VCS agar build dapat direproduksi tanpa instalasi Gradle global. |
| `*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `*.pem`, `*.key` | **Wajib Abaikan (Jangan pernah commit)** | Menyimpan *private key* untuk menandatangani rilis APK/AAB. Kebocoran *signing key* mengompromikan identitas penerbit aplikasi secara permanen. Template `android-template/.gitignore` bawaan Capacitor meninggalkan `#*.jks` dan `#*.keystore` dalam kondisi dikomentari — komentar ini harus dibuka. |
| `keystore.properties`, `signing.properties` | **Wajib Abaikan (Jangan pernah commit)** | Menyimpan `storePassword`, `keyPassword`, `keyAlias`, dan `storeFile` dalam teks biasa. Gunakan berkas lokal yang diabaikan git atau variabel lingkungan CI/CD (`System.getenv(...)`). |
| `local.properties` | **Wajib Abaikan (`.gitignore`)** | Berisi path mesin lokal (`sdk.dir`). Dokumentasi Android mewajibkan pengecualian dari VCS. |
| `google-services.json` | **Abaikan untuk app offline / publik** | Untuk aplikasi *offline-first* tanpa Firebase seperti Keuanganku, mengecualikan `google-services.json` mencegah kebocoran konfigurasi proyek dan pemicu *secret scanner* jika kelak diuji secara lokal. |
| `keuanganku-cadangan-*.json`, `Keuanganku-*.xlsx`, `*.sqlite`, `*.db` | **Wajib Abaikan (Jangan pernah commit)** | Cadangan dan laporan keuangan pribadi milik pengguna tidak boleh terunggah ke repositori publik. |

### Pengamanan Tambahan untuk Gradle Wrapper

Berdasarkan *Securing the Build Tool* (`docs.gradle.org/current/userguide/securing_build_tool.html`):

1. Pastikan `distributionUrl` di `android/gradle/wrapper/gradle-wrapper.properties` mengarah ke `https://services.gradle.org/distributions/gradle-<versi>-bin.zip`.
2. Tambahkan `distributionSha256Sum` dari `https://gradle.org/release-checksums/` ke `gradle-wrapper.properties` agar integritas ZIP distribusi Gradle diverifikasi otomatis sebelum dieksekusi.
3. Pada pipeline CI GitHub Actions, gunakan `gradle/actions/setup-gradle` (v4+) untuk memvalidasi integritas `gradle-wrapper.jar` pada setiap PR.

---

## 2. Keamanan Android Manifest, `FileProvider`, Izin `INTERNET`, dan `FileSaverPlugin`

### 2.1 `android:allowBackup`, `android:dataExtractionRules`, dan `android:fullBackupContent`

- **Risiko bawaan:** Atribut `android:allowBackup` bernilai bawaan `"true"` di Android dan pada template Capacitor. Tanpa aturan penyaringan, Auto Backup Android 6.0+ mencadangkan direktori internal aplikasi (termasuk penyimpanan WebView `localStorage`/`IndexedDB` di domain `root`) hingga 25 MB ke Google Drive, serta membuka transfer *Device-to-Device* (D2D) dan `adb backup` pada versi Android lama.
- **Perilaku Android 12+ (API 31+):** Menetapkan `android:allowBackup="false"` saja **hanya menonaktifkan cadangan cloud dan tidak selalu menonaktifkan transfer D2D** pada semua OEM. Saat `android:dataExtractionRules` dideklarasikan, `android:fullBackupContent` diabaikan pada Android 12+, sementara Android ≤ 11 tetap membaca `android:fullBackupContent`.
- **Penerapan di Keuanganku:** Karena Keuanganku menyediakan fitur cadangan JSON mandiri yang dikendalikan penuh oleh pengguna, aplikasi menetapkan `android:allowBackup="false"` sekaligus menyediakan `@xml/data_extraction_rules` (API 31+) dan `@xml/backup_rules` (API ≤ 30) yang mengecualikan domain `root` dan `external` dari *cloud backup* maupun *device transfer*.

Sumber primer:
- Android Developers — `<application>` manifest element: https://developer.android.com/guide/topics/manifest/application-element
- Android Developers — *Back up user data with Auto Backup*: https://developer.android.com/identity/data/autobackup
- Android Developers — *Behavior changes: Apps targeting Android 12*: https://developer.android.com/about/versions/12/behavior-changes-12
- Android Developers — *Security recommendations for backups*: https://developer.android.com/privacy-and-security/risks/backup-best-practices

### 2.2 Prinsip *Least Privilege* pada `FileProvider`

- Dokumentasi Android (*Improperly Exposed Directories to FileProvider*) melarang pemaparan direktori akar luas seperti `<external-path path="." />` atau `<root-path>`.
- `file_paths.xml` dipersempit dari `<external-path name="my_images" path="." />` menjadi `<external-path name="keuanganku_downloads" path="Download/Keuanganku/" />`, selaras dengan direktori tujuan `FileSaverPlugin.saveToLegacyDownloads()`.

Sumber primer:
- Android Developers — *Improperly Exposed Directories to FileProvider*: https://developer.android.com/privacy-and-security/risks/file-providers
- Android Developers — `FileProvider`: https://developer.android.com/reference/androidx/core/content/FileProvider

### 2.3 Izin `android.permission.INTERNET` pada Capacitor `https://localhost`

- Runtime `@capacitor/android` menyajikan berkas lokal di `https://localhost` lewat `BridgeWebViewClient.shouldInterceptRequest()` → `WebViewLocalServer` (`InputStream` → `WebResourceResponse`), tanpa membuka soket TCP.
- Di Chromium Android WebView (`aw_proxying_url_loader_factory.cc`), ketiadaan izin `INTERNET` menyetel `getBlockNetworkLoads() = true` tanpa menghalangi `ShouldInterceptRequestAsync()` untuk origin `https://localhost`.
- Untuk rilis APK 100% luring yang seluruh font, ikon, dan skripnya dibundel lokal, izin `INTERNET` secara teknis dapat dipindahkan hanya ke `android/app/src/debug/AndroidManifest.xml` (jika butuh Live Reload) setelah pengujian menyeluruh pada perangkat nyata lintas versi Android System WebView.

Sumber primer:
- Capacitor — `ARCHITECTURE.md`: https://github.com/ionic-team/capacitor/blob/main/ARCHITECTURE.md
- Capacitor — `WebViewLocalServer.java`: https://github.com/ionic-team/capacitor/blob/main/android/capacitor/src/main/java/com/getcapacitor/WebViewLocalServer.java
- Android Developers — *Load in-app content*: https://developer.android.com/develop/ui/views/layout/webapps/load-local-content
- Android Developers — `WebSettings` (`setBlockNetworkLoads`): https://developer.android.com/reference/android/webkit/WebSettings

### 2.4 Validasi URI `ACTION_VIEW` & Pencegahan *Path Traversal* di `FileSaverPlugin`

- `FileSaverPlugin.open()` menerima URI dari jembatan JS sehingga wajib memastikan `Uri.getScheme()` adalah `"content"` (menolak `file://`, `javascript:`, `intent:`, dll.) sebelum memanggil `Intent.ACTION_VIEW` dengan `Intent.FLAG_GRANT_READ_URI_PERMISSION`.
- `FileSaverPlugin.sanitize()` harus membersihkan segmen `..`, titik di awal/akhir, karakter pemisah jalur (`/` dan `\`), serta karakter kontrol (`\p{Cntrl}`).
- Pada jalur penyimpanan legacy (`saveToLegacyDownloads`), kanonikalisasi jalur berkas menggunakan `File.getCanonicalPath()` harus diverifikasi berada di dalam `dir.getCanonicalPath() + File.separator`.

Sumber primer:
- Android Developers — *Path traversal*: https://developer.android.com/privacy-and-security/risks/path-traversal
- Android Developers — `FileUriExposedException`: https://developer.android.com/reference/android/os/FileUriExposedException
- Android Developers — *Improve your app's security*: https://developer.android.com/privacy-and-security/security-best-practices
- Android Developers — `MediaStore.MediaColumns`: https://developer.android.com/reference/kotlin/android/provider/MediaStore.MediaColumns

---

## 3. OWASP Spreadsheet / CSV Formula Injection pada ExcelJS

- **Perilaku bawaan `.xlsx`:** Berdasarkan `exceljs` (`lib/xlsx/xform/sheet/cell-xform.js`) dan ISO/IEC 29500-1 (Open XML SpreadsheetML), string JavaScript yang diberikan ke `cell.value` ditulis sebagai sel bertipe string (`t="s"` / `t="inlineStr"`), bukan formula (`<f>`). Elemen `<f>` hanya ditulis bila objek `{ formula, result }` diberikan secara eksplisit.
- **Risiko *defense-in-depth*:** Risiko tetap muncul apabila pengguna menyimpan ulang berkas `.xlsx` ke `.csv`, mengedit sel bertipe *General* di Excel/LibreOffice/Google Sheets, atau mengimpornya ke perangkat lunak pihak ketiga.
- **Mitigasi OWASP:** Untuk seluruh kolom teks bebas asal pengguna (nama entitas, nama akun, keterangan, kontak, catatan), pastikan nilainya berupa string primitif dan netralisasi awalan `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` (serta varian *full-width* `＝`, `＋`, `－`, `＠`) dengan prefiks kutip tunggal `'` sebelum ditulis ke sel.

Sumber primer:
- OWASP — *CSV Injection*: https://community.owasp.org/attacks/CSV_Injection
- OWASP — *WSTG-INJT-20*: https://wstg.owasp.org/latest/11-Injection/20-CSV_Injection/
- Microsoft Learn — *Working with formulas (Open XML)*: https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/working-with-formulas
- ExcelJS — `cell-xform.js`: https://github.com/exceljs/exceljs/blob/master/lib/xlsx/xform/sheet/cell-xform.js

---

## 4. Header Keamanan Web/PWA di Vercel untuk SPA Statis Vite

Karena seluruh buku besar pengguna disimpan di `localStorage` pada origin web, pencegahan XSS, *clickjacking*, dan isolasi konteks browser menjadi pertahanan utama:

- **`X-Frame-Options: DENY`** mencegah pemuatan aplikasi di dalam `<iframe>` (bahkan pada origin yang sama).
- **`Strict-Transport-Security: max-age=63072000; includeSubDomains`** memaksa HTTPS di seluruh subdomain.
- **`Cross-Origin-Opener-Policy: same-origin`** mengisolasi *Browsing Context Group* dan memutus `window.opener` lintas origin (aman karena aplikasi tidak memakai popup OAuth/pembayaran lintas origin). Hindari `COEP: require-corp` bila tidak memakai `SharedArrayBuffer`.
- **`Content-Security-Policy` (CSP) — catatan implementasi:** Pada SPA statis Vite, *nonce* tidak efektif tanpa render per-permintaan (Edge Middleware). Untuk mengaktifkan CSP ketat (`default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';`), skrip inisialisasi tema inline di `index.html` perlu dipindahkan ke berkas JS lokal sinkron (atau dipin menggunakan hash `'sha256-...'` yang diperbarui otomatis saat build), dan diuji terlebih dahulu lewat `Content-Security-Policy-Report-Only`.

Sumber primer:
- Vercel — `vercel.json` headers: https://vercel.com/docs/project-configuration/vercel-json
- Vercel — *CDN Security & Security Headers*: https://vercel.com/docs/cdn-security/security-headers
- Vite — *Features (CSP)*: https://vite.dev/guide/features
- MDN — `Content-Security-Policy`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy
- MDN — `Strict-Transport-Security`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security
- MDN — `Cross-Origin-Opener-Policy`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Opener-Policy

---

## 5. Ketahanan Penyimpanan *Local-First* pada WebView & Browser Mobile

- **Batas keras `localStorage`:** Maksimum ~5 MiB per origin di semua browser utama; operasi `getItem`/`setItem` bersifat sinkron dan memblokir *main thread* saat serialisasi JSON membesar.
- **Penggusuran (*eviction*):**
  - Chromium / Firefox: mode *best-effort* dapat menghapus data origin paling jarang dipakai (LRU) saat *storage pressure*.
  - Safari / WebKit (iOS & macOS): ITP menghapus seluruh *script-writable storage* (`localStorage`, `IndexedDB`, Cache API) setelah **7 hari penggunaan Safari tanpa interaksi pengguna**, kecuali PWA yang dipasang ke **Home Screen**.
  - Android WebView (Capacitor APK): tidak terkena ITP 7 hari, tetapi tetap tunduk pada batas ~5 MiB `localStorage` dan pembersihan manual sistem.
- **Arah arsitektur jangka panjang:**
  1. Pertimbangkan migrasi penyimpanan utama buku besar dari `localStorage` ke `IndexedDB` (asinkron, kuota dinamis) dengan tetap menyimpan preferensi tampilan ringan di `localStorage`.
  2. Panggil `navigator.storage.persist()` saat inisialisasi pada *secure context* dan pantau `navigator.storage.estimate()`.
  3. Pertahankan ekspor cadangan JSON berkala sebagai sumber pemulihan independen di luar sandbox browser.

Sumber primer:
- MDN — *Storage quotas and eviction criteria*: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- MDN — *Web Storage API*: https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API
- MDN — `StorageManager.persist()`: https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
- WebKit — *7-Day Cap on All Script-Writeable Storage*: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
- WebKit — *Tracking Prevention (Home Screen Exemption)*: https://webkit.org/tracking-prevention/
