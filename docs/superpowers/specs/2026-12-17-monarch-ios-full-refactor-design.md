# Keuanganku — Monarch iOS Full UI, Flow & Feature Refactoring Design

## 1. Intent & Objective

Keuanganku is an Indonesian personal finance and double-entry bookkeeping application shipped as both a responsive web app and a Capacitor Android APK (WebView >= 111). Earlier styling passes introduced partial Monarch tokens and a mobile dashboard layout, while the remaining core screens (`Akun`, `Transaksi`, `Laporan`, `Anggaran`, `Tagihan rutin`, `Pengaturan`, `Topbar`, `Sidebar`) still retain desktop-derived multi-row toolbars, boxed charts, legacy forms, and missing Monarch workflows.

This refactoring replaces every non-conforming layout, interaction flow, and visual pattern with an authentic **Monarch iOS** architecture across all primary tabs and supporting screens—and adds the core Monarch product features—while preserving Keuanganku's double-entry accounting engine, data integrity invariants, and Excel (`.xlsx`) export capabilities.

### Goals

- **Authentic Monarch iOS chrome & navigation on mobile (`< 600px`)** while keeping clean, coherent responsive behavior on tablet (`600–1023px`) and desktop (`>= 1024px`).
- **Full screen-by-screen replacement** of non-Monarch layouts across:
  1. Topbar, 5-tab bottom bar, Side Drawer, and dark Monarch toast/snackbar
  2. **Akun** (`/dompet`) + Account Detail + Add Manual Account + Edit Account
  3. **Transaksi** (`/transaksi`) + Unified Filter Sheet + Transaction Detail + New Transaction + Split Transaction + Rules + Merchants + Tags + Needs Review
  4. **Arus Kas / Laporan** (`/laporan`) + Category/Group/Merchant breakdown + Category Cash Flow Drilldown + tucked 1-tap access to double-entry statements & `.xlsx` export
  5. **Anggaran** (`/anggaran`) + Orange Month Ribbon + Sticky `Left to budget` Banner + Top Summary + Income/Fixed/Flexible/Non-Monthly/Contributions + Monarch Edit Budget Sheet
  6. **Target** (`/target`, separated from Budgets) and **Rutin** (`/hutang-piutang`, Monarch Recurring Calendar `MENDATANG` / `SEMUA RUTIN` unified with Debts/Receivables)
  7. **Dasbor** (`/`) polish (instant SVG charts with zero blank-box flash, borderless card headers, `Perlu ditinjau` transactions widget, aligned budget/recurring/investments widgets) and **Kategori / Pengaturan / Edit Navigasi**
- **100% accounting & APK compatibility:**
  - All existing `src/accounting/*` double-entry invariants, lock-date checks, undo/redo history, JSON backup/restore, and Excel exports remain intact.
  - Zero regressions in `npm run check` (`css-guard`, TypeScript, Vitest) and `npm run test:layout` (Playwright 360/412/600/1024/1280 × light/dark × 100%/130% text zoom).
  - Respect Android APK constraints (`AGENTS.md`): WebView >= 111 CSS ceiling, `data-perf="lite"`, no `backdrop-filter` in scroll paths, keep `exceljs` and `recharts` lazy.

### Non-Goals

- Replacing Capacitor WebView with native Jetpack Compose / Kotlin UI.
- Adding real bank-API syncing (Plaid/Finicity) or cloud authentication/subscriptions/billing—Keuanganku remains local-first and offline-capable.
- Removing double-entry bookkeeping capabilities (`Jurnal umum`, `Buku besar`, `Neraca saldo`, `Laba Rugi`, `Posisi Keuangan`, `Rasio`, `Aset Tetap`, `Persediaan`, `.xlsx` export).

### Anti-Goals (Failure Conditions)

- Leaving duplicate desktop toolbars, stacked buttons, or boxed dropdown headers on `< 600px` mobile screens.
- Keeping raw accounting account codes (`1-1200`, `6-1100`) or technical bookkeeping noise inside everyday Monarch consumer rows (`Akun`, `Transaksi`, `Anggaran`, `Arus Kas`).
- Showing blank gray placeholder rectangles (`DEFER_MS = 320` Recharts skeletons) on primary mobile hero charts (`Dasbor`, `Akun`, `Arus Kas`).
- Breaking `scripts/css-guard.mjs` metrics (`offScaleMedia`, `important`, `fixedHeight`, `inlineStyle`) or allowing text clipping at 130% font zoom.

---

## 2. Approaches Considered

### Approach A (Recommended & Selected): Full Monarch UI/Flow Replacement + Native Monarch Data Model Extensions (6 Vertical Phases)

Replace every non-Monarch screen layout and flow AND extend `AppData` (backwards-compatible optional fields + new collections) with Monarch's core features (`needsReview`, `hidden`, `goalId`, `merchant`, `splitGroupId`, `BudgetGroup`, `RecurringItem`, `TxRule`, `Account.hideInList`, `Account.hideFromNetWorth`). Double-entry accounting views (`Jurnal umum`, `Buku besar`, `Neraca saldo`, `Bagan akun lengkap`) remain intact inside a collapsed-by-default `Pembukuan` section in the Side Drawer, and accounting reports (`Laba Rugi`, `Posisi Keuangan`, `Rasio`, `Arus Kas PSAK`, `.xlsx` export) stay 1 tap away inside the `•••` menu of `Laporan / Arus Kas` (and as top tabs on desktop).

- **Trade-offs:** Larger implementation footprint across store, UI, and tests, mitigated by shipping in 6 self-contained verified phases where `npm run check` and visual screenshots pass after every phase.
- **Why chosen:** Delivers authentic Monarch UX *and* functional parity (`Split`, `Rules`, `Needs Review`, `Tags`, `Merchants`, `Fixed/Flexible/Non-Monthly Budget`, `Cash Flow Category/Group/Merchant + Drilldown`, `Recurring Calendar`) without sacrificing Keuanganku's accounting backbone.

### Approach B (Rejected): Surface-Only Reskin Without Data Extensions

Only restyle existing screens while keeping the current data schema untouched.

- **Why rejected:** Cannot support key Monarch flows requested by the user (`Needs Review` widget and filter, `Split Transaction`, `Rules`, `Tags` in UI, `Fixed/Flexible/Non-Monthly` + `Income` budgets, `Recurring` calendar, `Account visibility toggles`, or `Merchant` grouping in Cash Flow).

### Approach C (Rejected): Strip Out Accounting Engine Entirely

Delete double-entry bookkeeping modules and rebuild as a flat personal finance store.

- **Why rejected:** Destroys existing user data compatibility, accounting reports, and Excel export functionality already tested across 16 accounting test suites.

---

## 3. Technical Constraints & Project Decisions

- **Breakpoints (`src/app/breakpoints.ts`):** Only `@media (width < 600px)`, `@media (600px <= width < 1024px)`, and `@media (width >= 1024px)` are permitted for shell/chrome. Component adaptation uses CSS container queries (`@container`).
- **CSS Guard (`scripts/css-guard.mjs`):** Must never increase `offScaleMedia`, `important`, `fixedHeight` (`height: Npx`), or `inlineStyle` (`style={{`) above baseline. Always use `min-height` + padding and CSS classes / CSS custom properties for dynamic values (or update baseline only when counts decrease).
- **Zero Blank Charts:** Build lightweight pure-SVG Monarch charts (`MonarchAreaChart` for Net Worth / Account Balance and `MonarchBarChart` for Cash Flow / Category Drilldown) that render synchronously on frame 1 with touch/pointer tooltip & click-to-select bar support. Keep `recharts` lazy only for secondary complex charts if still needed.
- **Accounting Preservation Strategy (Architect's Call):**
  - Keep all accounting routes active (`/jurnal`, `/buku-besar`, `/neraca-saldo`, `/akun`, `/aset`, `/persediaan`) and place technical bookkeeping inside a **collapsed-by-default** `Pembukuan` group in the mobile Side Drawer (still expanded/accessible on desktop or via Command Palette).
  - Keep all formal statements (`Laba Rugi`, `Posisi Keuangan`, `Rasio`, `Arus Kas PSAK`, `Ekuitas`, `Neraca Lajur`, `Umur Piutang/Hutang`, and `.xlsx` export) accessible via the `•••` header menu on mobile `Arus Kas / Laporan` (and inline tabs on desktop `>= 1024px`).

---

## 4. Data Model Extensions (Backwards-Compatible)

All additions to `src/accounting/types.ts` and `src/accounting/normalize.ts` are optional or default-initialized so existing localStorage data and JSON backups load without migration loss.

### 4.1 `Account` Extensions
```ts
export interface Account {
  // existing fields...
  /** Hide account row from default Accounts list */
  hideInList?: boolean;
  /** Exclude balance from Net Worth and group totals on consumer views */
  hideFromNetWorth?: boolean;
  /** Budget grouping for expense categories: fixed | flexible | non_monthly */
  budgetGroup?: 'fixed' | 'flexible' | 'non_monthly';
}
```
- **Accounting invariant:** `hideFromNetWorth` affects consumer net-worth display & wallet group totals in Monarch views (`Dasbor`, `Akun`) while keeping formal double-entry Balance Sheet (`Neraca`) and Trial Balance (`Neraca Saldo`) mathematically balanced.
- **Default `budgetGroup` inference:** If an expense category has no explicit `budgetGroup`, map sensibly by category name/code (e.g. Tempat Tinggal, Listrik/Air/Internet, Asuransi, Pulsa & Langganan -> `'fixed'`; Pendidikan, Kesehatan, Perjalanan/Liburan, Perawatan -> `'non_monthly'`; all others -> `'flexible'`).

### 4.2 `Transaction` Extensions
```ts
export interface Transaction {
  // existing fields (note: `tags?: string[]` already exists)...
  /** Normalized merchant / payee name (falls back to description when absent) */
  merchant?: string;
  /** Flagged for user review (Monarch Needs Review workflow) */
  needsReview?: boolean;
  /** Hidden from consumer Cash Flow / Budget / Spending views (accounting journal still balanced) */
  hidden?: boolean;
  /** Linked Goal id (for goal contribution tracking & filter) */
  goalId?: string;
  /** Shared ID linking sibling transactions produced by Split Transaction */
  splitGroupId?: string;
  /** Linked RecurringItem id when generated/matched as recurring */
  recurringId?: string;
}
```
- **Split Transaction Mechanics:** Splitting an `income` or `expense` transaction replaces the original transaction in one atomic `commit()` history step with `N` individual balanced transactions sharing the same `splitGroupId`, `date`, `accountId`, and summing strictly to the original `amount` (`LEFT TO SPLIT = Rp 0`). Each child transaction carries its own `categoryId`, `merchant`, `tags`, `goalId`, `needsReview`, and `hidden` flag, keeping double-entry journals 100% balanced and undoable with one Ctrl+Z / Undo tap.

### 4.3 `Budget` Extensions
```ts
export type BudgetKind = 'expense' | 'debt' | 'income' | 'goal';
export interface Budget {
  // existing fields...
  /** Optional goalId when kind === 'goal' */
  goalId?: string;
  /** Enable rollover of unused remaining balance into next month */
  rollover?: boolean;
}
```
- `Left to budget` formula (matching Monarch iOS):
  `Left to budget = Planned Income Budget - (Planned Expense Budgets + Planned Debt/Goal Contributions)`.
  - `< 0`: Red sticky banner (`#DC4440`)
  - `= 0`: Neutral stone-gray sticky banner (`#7A7974`)
  - `> 0`: Green sticky banner (`#1F9D5A`)

### 4.4 New Collections on `AppData`
```ts
export type RecurringFrequency = 'weekly' | 'biweekly' | 'every_4_weeks' | 'monthly' | 'quarterly' | 'yearly';

export interface RecurringItem {
  id: string;
  name: string;
  merchant: string;
  type: 'income' | 'expense';
  amount: number;
  frequency: RecurringFrequency;
  nextDate: string; // YYYY-MM-DD
  accountId?: string;
  categoryId?: string;
  active: boolean;
  note?: string;
  createdAt: number;
}

export interface TxRule {
  id: string;
  name: string;
  active: boolean;
  /** Match criteria (AND across populated fields) */
  match: {
    textContains?: string;
    accountId?: string;
    categoryId?: string;
    type?: 'income' | 'expense';
    minAmount?: number;
    maxAmount?: number;
  };
  /** Actions applied on match */
  action: {
    renameMerchant?: string;
    setCategoryId?: string;
    addTags?: string[];
    setNeedsReview?: boolean;
    setGoalId?: string;
    setHidden?: boolean;
  };
  createdAt: number;
}
```
- `AppData` adds `recurring: RecurringItem[]` and `rules: TxRule[]` (default `[]` in `emptyData()` & `normalizeData()`, populated with realistic Indonesian examples in `buildSampleData()`).
- Rules run automatically when creating a new transaction (unless overridden) and offer an explicit **"Terapkan ke N transaksi yang ada"** preview toggle inside the Create/Edit Rule sheet.

---

## 4.5 Architectural Invariants & Edge-Case Resolutions

1. **Consumer Views vs. Double-Entry Source of Truth:** Formal accounting statements (`Laba Rugi`, `Neraca`, `Arus Kas PSAK`, `Neraca Saldo`, `Laporan Anggaran vs Realisasi`, `.xlsx` exports) remain 100% driven by double-entry `JournalEntry` records and ignore `tx.hidden` so accounting totals always balance. Consumer Monarch views (`Arus Kas` on `/laporan`, Cash Flow drilldowns, consumer `Anggaran` actuals, Dashboard spending/cash-flow) use a dedicated `Transaction`-based aggregation module (`src/accounting/consumer.ts`) that filters `tx.hidden !== true`, resolves `merchant = tx.merchant || tx.description`, and guarantees 1:1 drilldown parity to `TransactionDetail`.
2. **Flex Group Budgets & `Budget.rollover`:** `BudgetTarget` extends with `{ kind: 'group'; group: BudgetGroup }` and `{ kind: 'goal'; goalId: string }` alongside `expense` and `debt`. When a group-level budget exists, it acts as a Monarch Flex Budget for that group (without double-counting unbudgeted child categories). `Budget.rollover` is target-level with `rolloverFrom?: string` (defaulting to `from` or January of the active year); signed carry-forward adjusts each row's `Tersisa` pill (marked with `↻`) without altering monthly `Sisa untuk dianggarkan`.
3. **Goal Progress & Monthly Contributions:** `Goal` adds optional `priority?: number`, `startingBalance?: number`, and `monthlyBudget?: number`. Existing `goalProgress()` keeps backwards-compatible balance summation across `Goal.accountIds` (preserving `personalization.test.ts`), while monthly `Kontribusi` actuals sum transactions tagged `tx.goalId === goal.id` (falling back to monthly linked-account net inflow only when no `goalId` transactions exist).
4. **Lock Date (`profile.lockDate`) Strict Immutability:** `src/accounting/lock.ts` stays strictly immutable for all locked transactions (`controls.test.ts` preserved). Batch `TxRule` applications, batch review, and global Merchant rename automatically skip locked transactions (excluding them from the preview count `N` and reporting skipped items). Inline edit/split actions are disabled on locked transactions. Global Merchant rename updates `tx.merchant` (and `tx.description` only when identical to the old merchant name).
5. **`Akun` (`/dompet`) Scope & Direct `Saldo` Edit:** `/dompet` displays all `WALLET_SUBTYPES` plus manual `other_asset` / `loan` / `long_term_liability` accounts (hiding `hideInList` unless toggled in `•••`), while consumer Net Worth & `% dari aset`/`% dari liabilitas` denominators exclude `hideFromNetWorth` accounts. Direct `Saldo` edits in `Edit Account Sheet` post a balanced reconciliation adjustment dated today with `hidden: true` so consumer Cash Flow is not distorted.
6. **`Kategori` (`/akun`) Groups, Ordering & `TRANSFER` Tab:** Expense categories group via `Account.budgetGroup` (`fixed | flexible | non_monthly`), editable per category. Drag-reordering persists via `Account.sortOrder?: number` without altering COA `code`. The `TRANSFER` tab lists built-in transfer flows (`Transfer antar akun`, `Pembayaran kartu kredit`, `Penyesuaian saldo`) with monthly activity counts and drilldown to filtered transfers.
7. **`RecurringItem` Projection & Paid Tracking:** `RecurringItem` adds optional `anchorDay?: number` and `skippedDates?: string[]`. Monthly `MENDATANG` calendars and progress cards sum paid transactions (`tx.recurringId === item.id` in month) plus projected unpaid occurrences for that month (stepping `frequency` from `nextDate`, skipping `skippedDates`). Tapping `Catat / Bayar` creates a linked transaction and advances `nextDate`; overdue items remain actionable with `Catat` or `Lewati`.
8. **Mandatory `categoryId` & `TxRule` Timing:** `categoryId` remains required for `income`/`expense` transactions so double-entry `journalizeTx` and `checkIntegrity` stay 100% valid; `Perlu ditinjau` is driven by `tx.needsReview === true`. `TxRule` evaluates top-to-bottom both as a live prefill helper in `New Transaction` (overridable before save) and via explicit batch apply `"Terapkan ke N transaksi yang ada"`.

---

## 5. Screen-by-Screen & Flow Specifications

### 5.1 Global Chrome: Topbar, Bottom Bar, Side Drawer & Snackbar

- **Mobile Topbar (`< 600px`)** — registered via a lightweight page-action context/slot (`TopbarSlot` or route-aware config) so pages own their exact Monarch right-side controls without rendering a second header bar:
  - **Left (all 5 primary tabs):** Hamburger `☰` + Notification Bell `🔔` (with orange dot if unread). On pushed/sub-pages (Account Detail, Transaction Detail, Category Cash Flow Detail, Recurring, Goals, Settings sub-pages): Back arrow `←`.
  - **Center:** Bold centered page title (`Dasbor`, `Akun`, `Transaksi`, `Arus Kas`, active month e.g. `Desember 2026` on Anggaran, or entity name on detail views).
  - **Right (strictly contextual):**
    - `Dasbor`: Grid customize icon `⊞`
    - `Akun`: `•••` (Unduh CSV, Tampilkan arsip, Sesuaikan saldo) + `+` (Tambah akun manual)
    - `Transaksi`: Circle-check `✓` (toggle multi-select / review mode) + `+` (Transaksi baru)
    - `Arus Kas / Laporan`: Calendar `📅` (Timeframe popover: Bulanan / Kuartalan / Tahunan + Periode) + `•••` (Laporan Keuangan: Laba Rugi, Posisi Keuangan, Rasio, Laporan lain, Unduh `.xlsx`, Cetak)
    - `Anggaran`: Calendar `📅` (toggle horizontal month ribbon) + Gear `⚙` (Tambah anggaran / Pengaturan anggaran)
    - `Rutin`: Filter `⫧` + `+` (Tambah rutin / hutang / piutang)
    - `Target`: `+` (Tambah target)
- **Bottom Tab Bar (`< 600px`):** 5 flat tabs matching Monarch iOS: `Dasbor` | `Akun` | `Transaksi` | `Arus Kas` (`/laporan`) | `Anggaran` (customizable via Edit Navigasi, Dashboard locked in slot 1).
- **Mobile Side Drawer (`< 600px`):**
  - Header: Keuanganku butterfly/coin mark + `Keuanganku` wordmark on left; single `⚙` Settings icon on right.
  - **Do NOT duplicate** the 5 active bottom tabs in mobile drawer.
  - Section **`Fitur Lainnya`**: `Rutin`, `Target`, `Investasi & Aset`, `Persediaan`, `Kalender`, `Cari (⌘K)`.
  - Section **`Pengelolaan`**: `Kategori`, `Aturan`, `Merchant`, `Tag`.
  - Collapsible section **`Pembukuan`** (collapsed by default on mobile): `Bagan akun lengkap`, `Jurnal umum`, `Buku besar`, `Neraca saldo`.
  - Footer: Profile row (circular colored avatar + user/book name -> `/pengaturan/profil`).
- **Desktop Sidebar (`>= 1024px`):** Retains full vertical Monarch web sidebar with all primary tabs + secondary items + collapsible Pembukuan + footer profile menu.
- **Monarch Dark Snackbar / Toast:** Solid charcoal `#1C1C1A` floating bar above the bottom tab bar with bold white title, muted subtitle, thin vertical separator, and uppercase right-side action button (`URUNGKAN` / `BUAT ATURAN` / `TUTUP`).
- **Color & Surface Tokens:**
  - Light: canvas `#F7F6F3`, card surface `#FFFFFF`, borderless soft card elevation (`0 1px 3px rgba(24,24,22,0.04)`), radius `14px`, warm pill surface `#EEEDE9`.
  - Dark: canvas `#111110`, card surface `#1D1D1B`, elevated `#262623`, hairline borders `rgba(255,255,255,0.07)`.
  - Accents: Brand Orange `#F26430`, Monarch Cyan/Teal `#009EC2`, Semantic Green `#1F9D5A`, Semantic Red `#D9423E`.

### 5.2 Akun (`/dompet`)

- **Top Filter Pill Strip (horizontally scrollable):** `KEKAYAAN BERSIH` (default active warm pill) | `KAS & BANK` | `INVESTASI` | `KARTU KREDIT` (generated from active non-empty account groups).
- **Full-Bleed Canvas Hero (no enclosing card box on mobile, no dropdowns):**
  - Bold balance (`Rp 135.819.000`) for active pill (`Kekayaan bersih` or selected group)
  - Delta row: green/red arrow + `Rp 4,17 jt (3%)` + muted timeframe label (`1 bulan`, `3 bulan`, etc.)
  - Full-bleed edge-to-edge cyan `MonarchAreaChart` with smooth gradient fill and dashed baseline, touch-scrubbable to inspect historical dates
  - Inline timeframe pill bar directly below chart: **`1B` `3B` `6B` `YTD` `1T` `SEMUA`** (active pill shaded `#EAE8E3` light / `#2C2C29` dark)
- **Grouped Account Cards:**
  - One white rounded card per group (`Kas & Bank` combining Bank + E-Wallet + Kas Tunai, or distinct `Kas`, `Bank`, `Dompet Digital`, `Investasi`, `Kartu Kredit` — clean consumer grouping):
  - **2-line group header:**
    - Left: bold group name (`Kas & Bank`) + 1-month delta (`↑ Rp 2,4 jt (3,8%) 1 bulan`)
    - Right: bold group total (`Rp 69.144.500`) + dashed-underlined share (`48% dari aset` or `% dari liabilitas`)
  - **Account rows (thin dividers, no chevrons, no COA codes):**
    - Left: `36px` circular icon badge
    - Middle: Account name + subtype (`Tabungan`, `Dompet Digital`, `Kartu Kredit`)
    - Right: Balance (red for credit card balance owed) + relative recency (`Hari ini`, `2 hari lalu`, `Belum ada transaksi`)
- **Bottom Dashed Button:** Full-width dashed rounded button **`+ Tambah akun`**. (On desktop `>= 1024px`, the right-column Asset/Liability composition summary card remains visible; on mobile `< 600px`, it is removed since `% dari aset` is directly on every group card.)
- **Add Manual Account Flow:** Tapping `+` or `+ Tambah akun` opens Monarch's clean icon-led **Account Type Picker** (`Rekening Bank`, `Dompet Digital`, `Kas Tunai`, `Investasi`, `Kartu Kredit`, `Aset Lainnya`, `Pinjaman / Liabilitas`) -> clean Monarch form (`Nama`, `Saldo awal`, `Per tanggal`, `Subtipe`, `Ikon & Warna`, visibilitas).
- **Account Detail View (full-screen pushed view on mobile, drawer/panel on desktop):**
  - Topbar: `←` | Account Name | `•••` (Ubah akun, Transfer dari sini, Sesuaikan saldo, Buka buku besar, Arsipkan)
  - `SALDO SAAT INI` uppercase eyebrow + large balance + delta
  - Edge-to-edge cyan `MonarchAreaChart` + `1B 3B 6B YTD 1T SEMUA` pill row
  - `Ringkasan` card (`Jenis akun`, `Perubahan 30 hari`, `Transaksi bulan ini`)
  - `Transaksi` date-grouped flat list with `Lihat semua` link.
- **Edit Account Sheet:** Centered large account icon, flat key-value rows (`Nama`, `Saldo`, `Tipe`, `Subtipe`), plus `Pengaturan visibilitas` toggles (`Sembunyikan di daftar akun`, `Sembunyikan saldo dari kekayaan bersih`).

### 5.3 Transaksi (`/transaksi`)

- **Mobile Layout (`< 600px`):**
  - Topbar: `☰ 🔔` | `Transaksi` | `✓` (multi-select / review mode) + `+` (Transaksi Baru)
  - **Single full-width search bar** directly under topbar: `🔍 Cari` input with integrated **`⫧` Filter button** inside the right end (shows orange dot/count when filters are active; removable active filter chips appear below only when filters are applied).
  - **Zero desktop toolbar rows on mobile** (no `Bulan ini`, `Kalender`, `Tambah transaksi`, `Semua transaksi`, `Pilih banyak`, `Urutkan` clutter!).
  - **Edge-to-edge date-grouped list:**
    - Warm stone date strip (`17 Desember 2026` left, net `-Rp 250.000` right)
    - Flat white rows separated by hairline dividers: Category icon (`24px` clean glyph/circle) + Merchant/Title + subtle icons if `recurring` (calendar icon), `split` (split icon), or `needsReview` (blue/orange dot) + right-aligned amount (`+Rp 900.000` green for income, neutral dark for expense; no chevron).
    - In multi-select mode (`✓`): checkboxes appear on rows + bottom action bar (`Tandai ditinjau`, `Ubah kategori`, `Tambah tag`, `Hapus`).
- **Unified Monarch Filters Sheet (`⫧`):**
  - Header: `Filter` | `×`
  - Sections matching Monarch iOS:
    - `RENTANG TANGGAL` dropdown (`Semua waktu`, `Bulan ini`, `Bulan lalu`, `30 hari terakhir`, `Tahun ini`, kustom)
    - `URUTKAN` dropdown (`Tanggal (terbaru)`, `Tanggal (terlama)`, `Nominal (terbesar)`, `Nominal (terkecil)`)
    - `SARING BERDASARKAN` drilldown rows: `Akun >`, `Kategori >`, `Merchant >`, `Target >`, `Rentang nominal >`, `Tag >`, `Jenis transaksi >` (selected chips displayed inline under each row!)
    - `LAINNYA` radio groups: `Status tinjau` (`Perlu ditinjau` / `Sudah ditinjau`), `Rutin` (`Rutin` / `Bukan rutin`), `Pisah` (`Terpisah` / `Tidak terpisah`), `Tersembunyi` (`Tampilkan tersembunyi`)
  - Sticky footer: `Hapus semua` (outlined) | **`Terapkan`** (solid orange `#F26430`).
- **Transaction Detail View (tapping any transaction row):**
  - Topbar: `←` | Merchant / Title | `•••` (Pisah transaksi, Buat aturan dari transaksi ini, Duplikat, Duplikat ke hari ini, Lihat di jurnal, Hapus)
  - Centered large amount (`+Rp 15.000.000` green or `Rp 250.000`)
  - Flat white key-value rows (each tappable to edit inline or via clean picker sheet, auto-saving or explicit save):
    - `Merchant` (editable + autocomplete)
    - `Riwayat` (`N transaksi` teal link -> opens filtered Merchant history)
    - `Akun` (icon + account name)
    - `Kategori` (icon + category name)
    - `Target` (`Pilih target…` or linked goal name)
    - `Tanggal` (`17 Desember 2026 ▾`)
    - `Catatan` (`Tambah catatan…`)
    - `Tag` (`Tambah tag…` + tag chips)
    - `Perlu ditinjau` section with full-width toggle button (`Tandai sudah ditinjau` / `Tandai perlu ditinjau`)
    - `Sembunyikan` toggle switch (exclude from Cash Flow / Budgets)
    - If already split (`splitGroupId`): shows split indicator banner + sibling split rows!
- **New Transaction Sheet (`+`):**
  - Header: `Transaksi Baru` | `×`
  - Top segmented pills: `⊖ PENGELUARAN` | `⊕ PEMASUKAN` (+ subtle `Transfer` / `Hutang` switcher)
  - Centered giant amount input + live **`SALDO BARU: Rp ...`** preview directly beneath!
  - Flat key-value rows (`Merchant`, `Tanggal`, `Akun`, `Kategori`, `Target`, `Tag`, `Catatan`, plus `Biaya/Bunga/Kontak` when Transfer/Hutang is chosen, and collapsible `Jurnal otomatis` preview).
  - Full-width solid orange **`Simpan`** CTA at bottom.
- **Split Transaction Sheet:**
  - Header: `Pisah Transaksi` | `×`
  - `Asli` section (original item + amount)
  - `Bagian` section (editable split rows + `+ Tambah bagian` full-width outlined button; each split edits Amount, Merchant, Category, Tags, Goal, Needs Review, Hide)
  - Sticky footer: `SISA UNTUK DIPISAH` + live remaining amount (green check when `Rp 0`) + orange **`Pisah menjadi N transaksi`** button -> shows Monarch dark snackbar `"N transaksi terpisah dibuat"` with `BUAT ATURAN` shortcut!
- **Rules & Merchants Management (accessible from Drawer & Settings):**
  - **Aturan (`/pengaturan/aturan` or Drawer -> Aturan):** List of active rules + `Buat aturan` sheet with `PENGATURAN` & `PRATINJAU (N)` tabs (matching Monarch iOS Create Rule flow), conditions (`Merchant mengandung`, `Akun`, `Kategori`, `Rentang nominal`), actions (`Ubah nama merchant`, `Ubah kategori`, `Tambah tag`, `Status tinjau`, `Tautkan ke target`, `Sembunyikan transaksi`), and `Terapkan ke N transaksi yang ada` toggle + orange `Buat aturan` CTA!
  - **Merchant (Drawer -> Merchant):** Searchable, sortable list of all merchants with transaction counts -> tap to view merchant history or rename across all transactions!

### 5.4 Arus Kas & Laporan (`/laporan`)

- **Mobile-First Monarch Cash Flow View (default view of `/laporan`):**
  - Topbar: `☰ 🔔` | `Arus Kas` | `📅` (popover: `Rentang waktu`: `✓ Bulanan`, `Kuartalan`, `Tahunan`, plus custom period selector) + `•••` (menu: `Laporan Laba Rugi`, `Posisi Keuangan (Neraca)`, `Analisis Rasio`, `Arus Kas PSAK`, `Laporan Lainnya…`, `Unduh Excel (.xlsx)`, `Cetak`)
  - **Full-bleed Canvas Bar Chart (`MonarchBarChart`):** Rounded green income bars and red expense bars across months/quarters/years; tapping any period bar selects that period and updates the summary & breakdowns below immediately!
  - **Period Summary Section (flat white full-width section, replacing the 4 cramped KPI cards on mobile):**
    - Section heading: e.g. `Desember 2026` (or `Q4 2026` / `2026`)
    - `● Pemasukan` (green dot) — right-aligned green `Rp 18.400.000`
    - `● Pengeluaran` (red dot) — right-aligned red `Rp 9.400.000`
    - `● Tabungan` (ink dot) — right-aligned `Rp 9.000.000` with dashed underline (tapping reveals/toggles savings rate pill, e.g. `49% rasio tabungan`)
  - **Income & Expenses Breakdown Sections (flat full-width sections):**
    - Heading (`Pemasukan` / `Pengeluaran`)
    - 3-tab horizontal pill bar: **`KATEGORI`** | **`GRUP`** | **`MERCHANT`**
    - Clean horizontal tinted rows: full-width subtle rounded track + crisp green/red soft fill bar where label & amount sit cleanly with proper padding and zero awkward mid-word visual clash (`min-width: 0` + consistent background track tint so narrow bars never visually slice text in half!)
    - Right column: **`Rp 31.500.000 (33,4%)`**
  - **Cash Flow Drilldown View (tapping any Category, Group, or Merchant row):**
    - Topbar: `←` | Icon + Category/Group/Merchant Name | `📅`
    - Full-bleed monthly/quarterly/yearly bar chart for that specific category/group/merchant
    - `Ringkasan` flat section (`Total nominal`, `Rata-rata transaksi`, `Jumlah transaksi`)
    - `Transaksi` date-grouped list for that selection (tapping any row opens Transaction Detail!)
- **Formal Accounting Reports Sub-View (`/laporan?r=laba-rugi`, `neraca`, `rasio`, etc.):**
  - On mobile: clean pushed header `←` | Report Title (e.g. `Laba Rugi`) | `📅` + `⬇` (Unduh `.xlsx`), showing the full double-entry statement cleanly.
  - On desktop (`>= 1024px`): keeps inline tab strip (`Arus Kas | Laba Rugi | Posisi Keuangan | Rasio | Laporan lain ▾`) + `PeriodPicker` + `Unduh` button.

### 5.5 Anggaran (`/anggaran`) & Target (`/target`)

- **Anggaran (`/anggaran`) — Authentic Monarch iOS Layout:**
  - Topbar: `☰ 🔔` | **`Desember 2026`** (active month as title!) | `📅` (toggle horizontal month ribbon) + `⚙` (Tambah anggaran / Kelola kategori / Rollover)
  - **Horizontal 5-Month Scroll Ribbon:** `OKT 2026` | `NOV 2026` | **`[DES 2026]` (solid Brand Orange `#F26430` rounded square)** | `JAN 2027` | `FEB 2027`
  - **Full-bleed Sticky Status Banner:** **`Sisa untuk dianggarkan (i)`** on left, **`Rp ...`** on right (red when `< 0`, stone-gray when `0`, green when `> 0`; tapping `(i)` explains the exact equation `Anggaran Pemasukan − Anggaran Pengeluaran − Kontribusi`).
  - **Collapsible `Ringkasan` Card AT THE TOP (immediately below banner!):**
    - Circular chevron `⌄` + `Ringkasan` | `•••` (switch between `Pemasukan & Pengeluaran` or `Tetap / Fleksibel / Non-Bulanan` view)
    - Thick rounded progress bars with vertical current-day pace tick:
      - `Pemasukan` (`Rp ... anggaran` top-right, `Rp ... diterima` bottom-left, `Rp ... tersisa` bottom-right)
      - `Pengeluaran` (`Rp ... anggaran` top-right, `Rp ... terpakai` bottom-left, `Rp ... tersisa` bottom-right)
      - Plus `Tetap`, `Fleksibel`, `Non-Bulanan` breakdown!
  - **Structured Budget Sections:**
    - Section headers with right-aligned column labels: **`Anggaran`** and dashed-underlined **`Tersisa`** (tapping toggles all pills between `Tersisa` and `Aktual`!).
    - **`Pemasukan`** card: collapsible group with inline budget box + remaining pill + income categories.
    - **`Pengeluaran`** grouped into 3 Monarch cards: **`Tetap`**, **`Fleksibel`**, **`Non-Bulanan`** — each collapsible with inline editable budget box, green/red/gray remaining pill (with `↻` icon when rollover is active), thin progress bar with pace tick, and footer toggle **`👁 Tampilkan N tanpa anggaran`**.
    - **`Kontribusi`** card: linked **Target (Goals)** & **Cicilan Hutang** monthly contributions!
  - **Monarch Edit Budget Sheet (tapping any budget amount box):**
    - Header: `Batal` | Category/Group Name | `Simpan` (teal)
    - Centered large amount input + live **`TERSISA: Rp ...`** preview
    - 6-month historical bar/value strip (`Jul Agu Sep Okt Nov Des`)
    - Two side-by-side summary cards: `Terpakai bulan lalu` | `Rata-rata bulanan`
    - Rollover toggle + orange switch **`Terapkan Rp ... ke semua bulan berikutnya (i)`**!
- **Target (`/target`, separated from Budgets; `/anggaran#target` redirects to `/target`):**
  - Accessed from Side Drawer (`Target`) and Dashboard `Target` widget.
  - Topbar: `←` | `Target` | `+`
  - Priority-numbered goal cards (`#1 Dana Darurat`, `#2 Liburan Akhir Tahun`) with progress bar (`Rp 25,9 jt terkumpul dari Rp 30 jt`), and tapping opens **Monarch Goal Detail**: hero cover/header, monthly `Kontribusi` chart vs budget (`Jul–Des`), and `Pengaturan` rows (`Prioritas target`, `Akun tertaut`, `Kontribusi anggaran/bln`, `Saldo awal`).

### 5.6 Rutin & Tagihan (`/hutang-piutang`)

- **Monarch Recurring Calendar + Integrated Debts:**
  - Topbar: `←` | `Rutin` | `⫧` (Filter by type: Pemasukan, Pengeluaran, Hutang/Piutang, Frekuensi) + `+` (Tambah transaksi rutin / Catat hutang / Catat piutang)
  - 2-tab segmented pill: **`MENDATANG`** | **`SEMUA RUTIN`** (with subtle chip/sub-section for Hutang & Piutang aktif so zero debt functionality is lost!)
  - **`MENDATANG` tab:**
    - Clean monthly calendar (`Bulan ini` + circular `<` `>` arrows, `MIN SEN SEL RAB KAM JUM SAB`) with green dots (recurring income), red/orange dots (recurring expense/bill due), and blue dots (receivable due). Tapping any date opens a crisp Monarch day sheet showing items due on that day (`Hari ini`, frequency, amount, 1-tap `Catat / Bayar`).
    - Stacked progress summary cards below calendar: **`Pemasukan`** (`Rp ... total`, teal progress bar, `Rp ... diterima` / `Rp ... tersisa`), **`Pengeluaran`** (`Rp ... total`, progress bar or `Tambah pengeluaran rutin` link), **`Hutang & Piutang`** (remaining balances + quick pay/collect).
  - **`SEMUA RUTIN` tab:**
    - Collapsible `Aktif` card listing all recurring income/expenses & active scheduled debts with circular icon, merchant name, frequency (`Setiap bulan`, `Setiap 4 minggu`), amount (`+Rp ...` green for income), and next due label (`Hari ini`, `3 hari lagi`).

### 5.7 Dasbor (`/`), Kategori (`/akun`), & Pengaturan (`/pengaturan`)

- **Dasbor (`/`):**
  - Fix blank chart bug completely using synchronous pure-SVG `MonarchAreaChart` & `MonarchSpendingChart`.
  - Remove hard horizontal divider lines between card header and chart area on `Kekayaan bersih` & `Pengeluaran` cards.
  - **Transactions widget:** Add Monarch **`Perlu ditinjau`** mode (shows green checkmark badge `"Semua sudah ditinjau!"` + `"Transaksi tanpa kategori atau bertanda tinjau akan muncul di sini"` + `Lihat semua transaksi` button when 0 pending; or shows pending review rows with 1-tap checkmark approve button!), alongside `Terbaru` mode via `•••`.
  - **Budget widget:** Align with `Tetap / Fleksibel / Non-Bulanan` progress bars + pace tick (matching Monarch iOS Dashboard Budget card).
  - **Recurring widget:** Show upcoming recurring items due this month + `$0 tersisa bulan ini` / `Lihat rutin` button.
  - **Investments & Goals widgets:** Keep aligned with Monarch iOS clean summary cards.
- **Kategori (`/akun`):**
  - Default tab redesigned to Monarch **Categories**: full-width `🔍 Cari`, 3 pill tabs **`PEMASUKAN` | `PENGELUARAN` | `TRANSFER`**, clean flat group & category rows (no `6-1100` accounting code clutter on consumer tab), drag-reorder handles + tap to edit group (`Tetap / Fleksibel / Non-Bulanan`) or category.
  - Formal `Bagan akun lengkap` (with COA codes & normal sides) remains cleanly accessible in its tab / Drawer `Pembukuan`.
- **Pengaturan (`/pengaturan`):**
  - Monarch flat grouped rows on mobile: `Kategori`, `Aturan`, `Merchant`, `Tag`, `Tampilan & Navigasi`, `Preferensi`, `Data`, `Umum / Profil`, `Tentang` + Keuanganku logo & version footer (`VERSI 1.5.1`).
  - **Edit Navigasi** screen matches Monarch iOS (`Dasbor` locked with lock icon, drag-reorderable bottom 5 tabs vs `Navigasi samping` section, `Atur ulang` & teal `Terapkan` in header!).

---

## 6. Verification & Quality Gates

Every phase must pass before moving to the next:
1. **Static & unit gate:** `npm run check` (`node scripts/css-guard.mjs`, `tsc --noEmit`, `vitest run`) — all existing accounting, export, and UI unit tests green, plus new unit tests for `Split Transaction`, `TxRule` matching/application, `RecurringItem` projection, `Left to budget` & `BudgetGroup` calculations, and `hideFromNetWorth`.
2. **Layout & responsive matrix:** `npm run test:layout` across `360 / 412 / 600 / 1024 / 1280` × `light / dark` × `100% / 130%` text zoom.
3. **Visual pixel inspection:** Capture Playwright screenshots (`390×844` light & dark) of every modified screen and inspect each image directly against the Mobbin Monarch iOS references to confirm layout fidelity, contrast, zero blank charts, and zero overflow.
4. **Build parity:** `vite build` succeeds with `recharts` and `exceljs` remaining in lazy chunks.
