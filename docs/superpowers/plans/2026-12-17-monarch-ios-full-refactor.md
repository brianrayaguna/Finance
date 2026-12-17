# Keuanganku — Monarch iOS Full UI, Flow & Feature Refactoring Plan

> **Architecture Reference:** [2026-12-17-monarch-ios-full-refactor-design.md](../specs/2026-12-17-monarch-ios-full-refactor-design.md)
> **Execution Rule:** Complete each phase cleanly, keep `npm run check` (`css-guard`, `tsc`, `vitest`) green after every phase, and verify visually via Playwright screenshots (`390×844` light & dark) plus `npm run test:layout` and `npm run build` at completion.

---

## Phase 1 — Data Model, Consumer Engine, Pure-SVG Monarch Charts & Global Chrome

### Scope
1. **Types & Normalization (`src/accounting/types.ts`, `src/accounting/normalize.ts`, `src/accounting/budgets.ts`, `src/accounting/book.ts`, `src/store/data.ts`, `src/store/sample.ts`):**
   - Extend `Account` with `hideInList?: boolean`, `hideFromNetWorth?: boolean`, `budgetGroup?: BudgetGroup`, `sortOrder?: number`.
   - Extend `Transaction` with `merchant?: string`, `needsReview?: boolean`, `hidden?: boolean`, `goalId?: string`, `splitGroupId?: string`, `recurringId?: string`.
   - Extend `BudgetKind` to `'expense' | 'debt' | 'income' | 'goal' | 'group'`; extend `Budget` with `goalId?: string`, `group?: BudgetGroup`, `rollover?: boolean`, `rolloverFrom?: string`; keep `budgetVsActual` & existing double-entry reports strictly backwards-compatible.
   - Extend `Goal` with `priority?: number`, `startingBalance?: number`, `monthlyBudget?: number`.
   - Add `RecurringItem` (`anchorDay?: number`, `skippedDates?: string[]`) and `TxRule` collections on `AppData` (`recurring: RecurringItem[]`, `rules: TxRule[]`).
   - Add atomic store mutations: `splitTransaction`, `upsertRule`, `deleteRule`, `applyRuleToExisting`, `renameMerchant`, `upsertRecurring`, `deleteRecurring`, `recordRecurringOccurrence`, `skipRecurringOccurrence`, `adjustAccountBalanceHidden`, `setBudgetRollover`, `reorderCategories`.
   - Populate realistic Indonesian `recurring`, `rules`, `needsReview`, `merchant`, `tags`, `income` budgets, and `budgetGroup` seeds in `buildSampleData()`.
2. **Consumer Monarch Engine (`src/accounting/consumer.ts` + `src/accounting/__tests__/consumer-monarch.test.ts`):**
   - `defaultBudgetGroup(account)` & `inferAccountGroup(account)`
   - `consumerNetWorthSeries(...)` & `consumerWalletSummary(...)` excluding `hideFromNetWorth` accounts while keeping formal accounting untouched.
   - `consumerCashFlow(...)` & `consumerCashFlowDrilldown(...)` supporting `monthly | quarterly | yearly`, `category | group | merchant`, ignoring `tx.hidden === true`.
   - `consumerMonthlyBudget(...)` implementing Monarch `Left to budget`, `Pemasukan`, `Tetap / Fleksibel / Non-Bulanan` (with Flex group budgets + category rows), `Kontribusi` (Goals + Debt payments), and rollover carry-forward (`↻`).
   - `recurringMonthOccurrences(...)`, `recurringMonthSummary(...)`, `advanceRecurringDate(...)`.
   - `matchTxRule(...)`, `previewRuleMatches(...)` (excluding locked transactions), `applyRuleToTx(...)`, `evaluateRulesForNewTx(...)`.
   - Comprehensive unit tests in `src/accounting/__tests__/consumer-monarch.test.ts`.
3. **Synchronous Pure-SVG Monarch Charts (`src/components/charts/MonarchCharts.tsx` + `src/styles/ui/charts-monarch.css`):**
   - `MonarchAreaChart` (Net Worth / Account balance: full-bleed cyan stroke, smooth vertical gradient fill, dashed baseline, pointer/touch scrubbing).
   - `MonarchBarChart` (Cash Flow & Category Drilldown: green/red rounded bars, clickable period selection, zero-delay mount).
   - `MonarchSpendingChart` (Dashboard monthly comparison: current month cyan line vs previous month dashed gray baseline).
4. **Global Chrome & Navigation (`src/components/layout/TopbarContext.tsx`, `src/components/layout/Topbar.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/AppShell.tsx`, `src/components/ui/Toasts.tsx`, `src/app/nav.ts`, `src/styles/tokens.css`, `src/styles/layout/topbar.css`, `src/styles/layout/sidebar.css`, `src/styles/ui/feedback.css`):**
   - `TopbarProvider` + `useTopbar(...)` hook allowing each page to register contextual title, back handler/path, and right actions cleanly on `< 600px`.
   - Consistent `☰ 🔔` left on all 5 primary tabs; contextual right slots (`⊞`, `••• +`, `✓ +`, `📅 •••`, `📅 ⚙`).
   - Monarch mobile Side Drawer (do not duplicate the 5 bottom tabs; single `⚙` header icon; sections `Fitur Lainnya`, `Pengelolaan`, collapsed-by-default `Pembukuan`, profile footer).
   - Monarch dark charcoal floating snackbar styling in `Toasts.tsx` & `feedback.css`.
   - Register routes `/target`, `/aturan`, `/merchant` in `src/App.tsx` and update `TAB_SHORT_LABEL['/laporan'] = 'Arus Kas'`.

### Verification
- `npm run check` passes with 0 errors and all new consumer engine tests green.

---

## Phase 2 — Replace `Akun` (`/dompet`), Detail Akun, Add Manual Account & Edit Account

### Scope
- Replace `src/pages/Wallets.tsx` & `src/styles/pages/wallets.css`:
  - Top horizontally scrollable filter pills (`KEKAYAAN BERSIH`, `KAS & BANK`, `INVESTASI`, `KARTU KREDIT`, etc.).
  - Full-bleed canvas hero (balance, green/red delta, full-bleed `MonarchAreaChart`, inline `1B 3B 6B YTD 1T SEMUA` pill bar).
  - Grouped white rounded cards with 2-line headers (group name + 1-month delta on left; total + dashed `% dari aset` / `% dari liabilitas` on right) and flat circular-icon rows (no COA codes, relative recency on right).
  - Full-width dashed `+ Tambah akun` button; desktop keeps composition summary in side column, mobile hides redundant summary box.
- Add `src/components/accounts/AccountDetailView.tsx`, `src/components/accounts/AddManualAccountSheet.tsx`, `src/components/accounts/EditAccountSheet.tsx`:
  - Account Detail: full-screen pushed view on mobile (`←` | Name | `•••`), `SALDO SAAT INI`, `MonarchAreaChart` + timeframe pills, `Ringkasan`, and date-grouped `Transaksi`.
  - Add Manual Account: icon-led Account Type Picker -> clean creation form.
  - Edit Account: centered icon, flat key-value rows (`Nama`, `Saldo` posting hidden reconciliation adjustment, `Subtipe`), and `Pengaturan visibilitas` (`Sembunyikan di daftar akun`, `Sembunyikan saldo dari kekayaan bersih`).

### Verification
- `npm run check` passes.

---

## Phase 3 — Replace `Transaksi` (`/transaksi`), Detail, New Transaction, Filter Sheet, Split, Rules & Merchants

### Scope
- Replace `src/pages/Transactions.tsx` & `src/styles/pages/transactions.css`:
  - Mobile topbar `☰ 🔔` | `Transaksi` | `✓` + `+`; single full-width search bar with integrated `⫧` filter icon (+ active removable filter chips only when set); zero multi-row desktop toolbars on `< 600px`.
  - Edge-to-edge date-grouped list (`17 Desember 2026` + daily net), flat rows with category glyph, merchant title, subtle `needsReview` dot / `recurring` / `split` indicator, right-aligned amount; multi-select review/category/tag/delete bar when `✓` active.
- Build `src/components/transactions/TransactionFiltersSheet.tsx` (Date range, Sort, Accounts, Categories, Merchants, Goals, Amount range, Tags, Needs Review, Recurring, Split, Hidden + `Hapus semua` / orange `Terapkan`).
- Build `src/components/transactions/TransactionDetailView.tsx` (full-screen pushed view on mobile, drawer on desktop: centered large amount, flat editable key-value rows `Merchant`, `Riwayat (N transaksi)`, `Akun`, `Kategori`, `Target`, `Tanggal`, `Catatan`, `Tag`, `Perlu ditinjau` toggle button, `Sembunyikan` switch, sibling split section, `•••` menu with Split / Create Rule / Duplicate / Journal / Delete).
- Upgrade `src/components/forms/TransactionModal.tsx` (Monarch New Transaction sheet: `PENGELUARAN | PEMASUKAN` pills + Transfer/Hutang switcher, centered amount + live `SALDO BARU`, flat rows, live rule prefill badge, tags, goal, orange `Simpan`).
- Build `src/components/transactions/SplitTransactionSheet.tsx` (live `SISA UNTUK DIPISAH`, atomic `splitTransaction`, dark snackbar with `BUAT ATURAN`).
- Build `src/pages/RulesPage.tsx` (`/aturan`) + `src/components/transactions/RuleModal.tsx` (`PENGATURAN` & `PRATINJAU (N)` tabs + `Terapkan ke N transaksi`) and `src/pages/MerchantsPage.tsx` (`/merchant`).

### Verification
- `npm run check` passes.

---

## Phase 4 — Replace `Arus Kas / Laporan` (`/laporan`) & Category Drilldown

### Scope
- Replace `src/pages/Reports.tsx` & `src/styles/pages/reports.css`:
  - Mobile default = Monarch **Arus Kas**: topbar `☰ 🔔` | `Arus Kas` | `📅` (`Bulanan / Kuartalan / Tahunan`) + `•••` (formal accounting reports & Excel export).
  - Full-bleed interactive `MonarchBarChart` (clickable periods).
  - Flat `Ringkasan` section (`Pemasukan`, `Pengeluaran`, `Tabungan` with tappable dashed savings-rate pill).
  - Flat `Pemasukan` & `Pengeluaran` breakdown sections with `KATEGORI | GRUP | MERCHANT` tabs and clean full-track progress rows that never slice through text.
  - **Cash Flow Drilldown** pushed view (per-selection bar chart, `Ringkasan` total/avg/count, and date-grouped transactions tapping through to `TransactionDetailView`).
  - Mobile pushed sub-view (`←` | Report title | `📅` + `⬇`) for `Laba Rugi`, `Posisi Keuangan`, `Rasio`, `Arus Kas PSAK`, etc.; desktop `>= 1024px` keeps inline report tabs.

### Verification
- `npm run check` passes.

---

## Phase 5 — Replace `Anggaran` (`/anggaran`), Separate `Target` (`/target`) & Upgrade `Rutin` (`/hutang-piutang`)

### Scope
- Replace `src/pages/Budgets.tsx` & `src/styles/pages/budgets.css`:
  - Topbar title = active month (`Desember 2026`), `📅` toggles 5-month scroll ribbon (Brand Orange `#F26430` active tile), `⚙` opens budget settings / add budget.
  - Full-bleed sticky `Sisa untuk dianggarkan (i)` banner (red `< 0`, stone `= 0`, green `> 0`).
  - Collapsible `Ringkasan` card AT THE TOP with thick progress bars & pace ticks (`Pemasukan`, `Pengeluaran`, `Tetap / Fleksibel / Non-Bulanan`).
  - Structured cards (`Pemasukan`, `Tetap`, `Fleksibel`, `Non-Bulanan`, `Kontribusi`) with inline editable budget box, tappable `Tersisa` / `Aktual` toggle header, `↻` rollover pill, and `Tampilkan N tanpa anggaran` footer toggle.
  - Monarch `EditBudgetSheet` (`src/components/budgets/EditBudgetSheet.tsx`): live `TERSISA`, 6-month bar/value history strip, `Terpakai bulan lalu` & `Rata-rata bulanan` cards, rollover toggle, orange `Terapkan ke semua bulan berikutnya` switch.
- Create `src/pages/Goals.tsx` (`/target`; `/anggaran#target` redirects to `/target`):
  - Priority-numbered goal cards + Monarch Goal Detail (monthly `Kontribusi` chart vs monthly budget + `Pengaturan` rows).
- Replace/upgrade `src/pages/Debts.tsx` (`/hutang-piutang` -> `Rutin`):
  - 2-tab pill **`MENDATANG`** | **`SEMUA RUTIN`**; dot-marked monthly calendar + day sheet + `Pemasukan / Pengeluaran / Hutang & Piutang` progress cards; `Aktif` recurring list + add/edit recurring sheet + full debt/receivable actions preserved.

### Verification
- `npm run check` passes.

---

## Phase 6 — Polish `Dasbor`, `Kategori`, `Pengaturan` & Full End-to-End Verification

### Scope
- Polish `src/pages/Dashboard.tsx`, `src/components/dashboard/{core,extra,ReviewWidget}.tsx`, `src/styles/dashboard/core.css`:
  - Switch `HeroWidget` & `SpendingChart` to synchronous `MonarchAreaChart` & `MonarchSpendingChart` (zero 320ms blank rectangle).
  - Remove hard horizontal header-chart dividers.
  - Add Monarch `Perlu ditinjau` mode to Transactions widget (`Semua sudah ditinjau!` green check state + 1-tap approve button).
  - Align Budget widget (`Tetap / Fleksibel / Non-Bulanan`) and Recurring widget with new consumer engine.
- Refactor `src/pages/Accounts.tsx`:
  - Consumer `Kategori` tab (`🔍 Cari`, `PEMASUKAN | PENGELUARAN | TRANSFER`, clean flat rows without COA codes, drag/button reorder `sortOrder`, `budgetGroup` picker).
  - Preserve formal `Bagan akun lengkap` tab.
- Polish `src/pages/Settings.tsx` & `src/components/settings/NavSettings.tsx`:
  - Monarch grouped mobile Settings menu (`Kategori`, `Aturan`, `Merchant`, `Tag`, `Tampilan & Navigasi`, `Preferensi`, `Data`, `Umum / Profil`, `Tentang` + version footer).
  - Monarch `Edit Navigasi` UI (locked `Dasbor`, reorderable 5 bottom tabs vs `Navigasi samping`, `Atur ulang` & teal `Terapkan`).
- Final Quality Gates:
  1. `npm run check` (lock any decreased `css-guard` counts cleanly with `node scripts/css-guard.mjs --update`).
  2. `npm run test:layout` (all viewports 360/412/600/1024/1280 × light/dark × 100%/130%).
  3. `npm run build` (verify lazy `exceljs` and `recharts` chunks).
  4. Capture `390×844` light & dark screenshots of all refactored screens into `scratch/after_app/` and inspect every single screenshot via `read_file`.
  5. Final `git diff` & `git status` hygiene review.
