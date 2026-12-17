/*
 * Mesin agregasi konsumen ala Monarch iOS.
 * Laporan akuntansi formal (Laba Rugi, Neraca, Arus Kas PSAK, Excel) tetap memakai
 * JournalEntry dari books.ts/reports.ts. Modul ini melayani tampilan harian konsumen:
 * - Kekayaan bersih & grup akun (menghormati hideFromNetWorth & hideInList)
 * - Arus Kas berbasis Transaction (mengabaikan tx.hidden, mendukung Kategori/Grup/Merchant + drilldown)
 * - Anggaran bulanan (Sisa untuk dianggarkan, Pemasukan, Tetap/Fleksibel/Non-Bulanan, Kontribusi, rollover)
 * - Jadwal transaksi rutin (kalender bulanan, terbayar vs terjadwal, lewati/catat)
 * - Mesin aturan transaksi (pratinjau bebas periode terkunci & praisi otomatis transaksi baru)
 */
import {
  addDays,
  addMonths,
  daysBetween,
  endOfMonth,
  MONTHS_SHORT,
  parseISO,
  round2,
  startOfMonth,
  todayISO,
} from '../lib/format';
import { budgetKind, budgetTargetKey, resolveBudgetAmount } from './budgets';
import { compareCode, WALLET_SUBTYPES } from './coa';
import { bal, balancesAt, debtInfos, type Books } from './books';
import { isLocked } from './lock';
import type {
  Account,
  AccountSubtype,
  AppData,
  Budget,
  BudgetGroup,
  BudgetTarget,
  Goal,
  RecurringFrequency,
  RecurringItem,
  Transaction,
  TxRule,
} from './types';

/* ───────── Helpers: Merchant & Kategori ───────── */

export function txMerchant(tx: Pick<Transaction, 'merchant' | 'description' | 'contact'>): string {
  return tx.merchant?.trim() || tx.description?.trim() || tx.contact?.trim() || 'Tanpa keterangan';
}

export function merchantKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export const BUDGET_GROUP_ORDER: BudgetGroup[] = ['fixed', 'flexible', 'non_monthly'];

export const BUDGET_GROUP_META: Record<BudgetGroup, { label: string; short: string; desc: string }> = {
  fixed: { label: 'Tetap', short: 'Tetap', desc: 'Tagihan rutin & biaya wajib bulanan' },
  flexible: { label: 'Fleksibel', short: 'Fleksibel', desc: 'Pengeluaran harian yang mudah disesuaikan' },
  non_monthly: { label: 'Non-Bulanan', short: 'Non-Bulanan', desc: 'Pengeluaran berkala atau musiman' },
};

const FIXED_CATEGORY_IDS = new Set([
  'acc-housing',
  'acc-utilities',
  'acc-subscription',
  'acc-insurance',
  'acc-tax',
]);

const NON_MONTHLY_CATEGORY_IDS = new Set([
  'acc-education',
  'acc-health',
  'acc-maintenance',
  'acc-charity',
  'acc-family',
]);

export function defaultBudgetGroup(account: Pick<Account, 'id' | 'name' | 'budgetGroup'>): BudgetGroup {
  if (account.budgetGroup) return account.budgetGroup;
  if (FIXED_CATEGORY_IDS.has(account.id)) return 'fixed';
  if (NON_MONTHLY_CATEGORY_IDS.has(account.id)) return 'non_monthly';
  const n = account.name.toLowerCase();
  if (/sewa|tempat tinggal|listrik|air|internet|pulsa|langganan|asuransi|pajak|cicilan|kpr/.test(n)) return 'fixed';
  if (/pendidikan|kesehatan|perawatan|perbaikan|liburan|perjalanan|donasi|zakat|servis|keluarga/.test(n)) return 'non_monthly';
  return 'flexible';
}

export function sortConsumerAccounts(list: Account[]): Account[] {
  return [...list].sort((a, b) => {
    const ao = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return compareCode(a.code, b.code);
  });
}

/* ───────── Konsumen: Akun & Kekayaan Bersih ───────── */

export type ConsumerAccountGroupId = 'cash' | 'investments' | 'credit_cards' | 'other_assets' | 'loans';

export interface ConsumerAccountGroupMeta {
  id: ConsumerAccountGroupId;
  label: string;
  shortLabel: string;
  side: 'asset' | 'liability';
  subtypes: AccountSubtype[];
}

export const CONSUMER_ACCOUNT_GROUPS: ConsumerAccountGroupMeta[] = [
  { id: 'cash', label: 'Kas & Bank', shortLabel: 'KAS & BANK', side: 'asset', subtypes: ['bank', 'ewallet', 'cash'] },
  { id: 'investments', label: 'Investasi', shortLabel: 'INVESTASI', side: 'asset', subtypes: ['investment'] },
  { id: 'credit_cards', label: 'Kartu Kredit', shortLabel: 'KARTU KREDIT', side: 'liability', subtypes: ['credit_card'] },
  { id: 'other_assets', label: 'Aset Lainnya', shortLabel: 'ASET LAINNYA', side: 'asset', subtypes: ['other_asset', 'other_current_asset'] },
  { id: 'loans', label: 'Pinjaman & Liabilitas', shortLabel: 'PINJAMAN', side: 'liability', subtypes: ['loan', 'long_term_liability'] },
];

const CONSUMER_EXTRA_SUBTYPES = new Set<AccountSubtype>(['other_asset', 'other_current_asset', 'loan', 'long_term_liability']);
const WALLET_SET = new Set<AccountSubtype>(WALLET_SUBTYPES);

export function consumerGroupOf(subtype: AccountSubtype): ConsumerAccountGroupMeta | undefined {
  return CONSUMER_ACCOUNT_GROUPS.find((g) => g.subtypes.includes(subtype));
}

export function isConsumerAccount(a: Account, balance = 0): boolean {
  if (WALLET_SET.has(a.subtype)) return true;
  if (CONSUMER_EXTRA_SUBTYPES.has(a.subtype)) {
    if (a.system) return false;
    if (a.id === 'acc-longterm-loan' && Math.abs(balance) < 0.005) return false;
    return true;
  }
  return false;
}

export function relativeRecency(lastDate: string | undefined, today = todayISO()): string {
  if (!lastDate) return 'Belum ada transaksi';
  const d = daysBetween(lastDate, today);
  if (d <= 0) return 'Hari ini';
  if (d === 1) return 'Kemarin';
  if (d < 7) return `${d} hari lalu`;
  if (d < 30) return `${Math.floor(d / 7)} minggu lalu`;
  if (d < 365) return `${Math.floor(d / 30)} bulan lalu`;
  return `${Math.floor(d / 365)} tahun lalu`;
}

export interface ConsumerAccountRow {
  account: Account;
  balance: number;
  delta1M: number;
  deltaPct1M: number | null;
  lastDate?: string;
  recency: string;
  txCountThisMonth: number;
}

export interface ConsumerAccountGroupSummary {
  meta: ConsumerAccountGroupMeta;
  rows: ConsumerAccountRow[];
  total: number;
  delta1M: number;
  deltaPct1M: number | null;
  sharePct: number | null;
}

export interface ConsumerWalletOverview {
  netWorth: number;
  netWorthDelta1M: number;
  netWorthDeltaPct1M: number | null;
  totalAssets: number;
  totalLiabilities: number;
  groups: ConsumerAccountGroupSummary[];
  hiddenCount: number;
  archivedCount: number;
}

export type AccountTimeframe = '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';

export const ACCOUNT_TIMEFRAMES: { id: AccountTimeframe; label: string; caption: string }[] = [
  { id: '1M', label: '1B', caption: '1 bulan' },
  { id: '3M', label: '3B', caption: '3 bulan' },
  { id: '6M', label: '6B', caption: '6 bulan' },
  { id: 'YTD', label: 'YTD', caption: 'Tahun berjalan' },
  { id: '1Y', label: '1T', caption: '1 tahun' },
  { id: 'ALL', label: 'SEMUA', caption: 'Semua waktu' },
];

export function consumerWalletOverview(
  books: Books,
  today = todayISO(),
  opts: { showHidden?: boolean; showArchived?: boolean } = {},
): ConsumerWalletOverview {
  const curBal = balancesAt(books, today);
  const prevBal = balancesAt(books, addMonths(today, -1));
  const curMonth = today.slice(0, 7);

  const lastDateByAcc = new Map<string, string>();
  const monthCountByAcc = new Map<string, number>();
  for (const t of books.data.transactions) {
    if (t.type === 'opening') continue;
    const ids = [t.accountId, t.toAccountId].filter((x): x is string => !!x);
    for (const id of ids) {
      const prev = lastDateByAcc.get(id);
      if (!prev || t.date > prev) lastDateByAcc.set(id, t.date);
      if (t.date.slice(0, 7) === curMonth) monthCountByAcc.set(id, (monthCountByAcc.get(id) ?? 0) + 1);
    }
  }

  let totalAssets = 0;
  let totalLiabilities = 0;
  let prevAssets = 0;
  let prevLiabilities = 0;
  let hiddenCount = 0;
  let archivedCount = 0;

  const byGroup = new Map<ConsumerAccountGroupId, ConsumerAccountRow[]>();
  for (const a of sortConsumerAccounts(books.data.accounts)) {
    const b = round2(bal(a, curBal));
    if (!isConsumerAccount(a, b)) continue;
    if (a.archived) {
      archivedCount++;
      if (!opts.showArchived) continue;
    }
    if (a.hideInList) {
      hiddenCount++;
      if (!opts.showHidden) {
        // Akun yang hanya disembunyikan di daftar tetap masuk kekayaan bersih kecuali hideFromNetWorth juga aktif
        if (!a.hideFromNetWorth) {
          const p = round2(bal(a, prevBal));
          if (a.type === 'asset') {
            totalAssets += b;
            prevAssets += p;
          } else if (a.type === 'liability') {
            totalLiabilities += b;
            prevLiabilities += p;
          }
        }
        continue;
      }
    }

    const p = round2(bal(a, prevBal));
    const delta1M = round2(b - p);
    const deltaPct1M = Math.abs(p) > 0.005 ? (delta1M / Math.abs(p)) * 100 : null;
    if (!a.hideFromNetWorth) {
      if (a.type === 'asset') {
        totalAssets += b;
        prevAssets += p;
      } else if (a.type === 'liability') {
        totalLiabilities += b;
        prevLiabilities += p;
      }
    }

    const grp = consumerGroupOf(a.subtype);
    if (!grp) continue;
    const list = byGroup.get(grp.id) ?? [];
    const lastDate = lastDateByAcc.get(a.id);
    list.push({
      account: a,
      balance: b,
      delta1M,
      deltaPct1M,
      lastDate,
      recency: relativeRecency(lastDate, today),
      txCountThisMonth: monthCountByAcc.get(a.id) ?? 0,
    });
    byGroup.set(grp.id, list);
  }

  totalAssets = round2(totalAssets);
  totalLiabilities = round2(totalLiabilities);
  const netWorth = round2(totalAssets - totalLiabilities);
  const prevNetWorth = round2(prevAssets - prevLiabilities);
  const netWorthDelta1M = round2(netWorth - prevNetWorth);
  const netWorthDeltaPct1M = Math.abs(prevNetWorth) > 0.005 ? (netWorthDelta1M / Math.abs(prevNetWorth)) * 100 : null;

  const groups: ConsumerAccountGroupSummary[] = [];
  for (const meta of CONSUMER_ACCOUNT_GROUPS) {
    const rows = byGroup.get(meta.id);
    if (!rows?.length) continue;
    const included = rows.filter((r) => !r.account.hideFromNetWorth);
    const total = round2(included.reduce((s, r) => s + r.balance, 0));
    const prevTotal = round2(included.reduce((s, r) => s + (r.balance - r.delta1M), 0));
    const delta1M = round2(total - prevTotal);
    const deltaPct1M = Math.abs(prevTotal) > 0.005 ? (delta1M / Math.abs(prevTotal)) * 100 : null;
    const denom = meta.side === 'asset' ? totalAssets : totalLiabilities;
    const sharePct = denom > 0.005 ? (total / denom) * 100 : null;
    groups.push({ meta, rows, total, delta1M, deltaPct1M, sharePct });
  }

  return {
    netWorth,
    netWorthDelta1M,
    netWorthDeltaPct1M,
    totalAssets,
    totalLiabilities,
    groups,
    hiddenCount,
    archivedCount,
  };
}

export interface SeriesPoint {
  date: string;
  label: string;
  value: number;
}

export interface ConsumerSeriesResult {
  points: SeriesPoint[];
  current: number;
  start: number;
  delta: number;
  deltaPct: number | null;
}

function timeframeStartDate(books: Books, tf: AccountTimeframe, today: string): string {
  if (tf === '1M') return addMonths(today, -1);
  if (tf === '3M') return addMonths(today, -3);
  if (tf === '6M') return addMonths(today, -6);
  if (tf === 'YTD') return `${today.slice(0, 4)}-01-01`;
  if (tf === '1Y') return addMonths(today, -12);
  const earliest = books.entries[0]?.date;
  return earliest && earliest < addMonths(today, -1) ? earliest : addMonths(today, -6);
}

export function consumerBalanceSeries(
  books: Books,
  scope: 'net_worth' | ConsumerAccountGroupId | { accountId: string },
  tf: AccountTimeframe,
  today = todayISO(),
): ConsumerSeriesResult {
  const from = timeframeStartDate(books, tf, today);
  const totalDays = Math.max(1, daysBetween(from, today));
  const steps = tf === '1M' ? Math.min(16, totalDays) : tf === '3M' ? 18 : 20;
  const dates: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const d = i === steps ? today : addDays(from, Math.round((totalDays * i) / steps));
    if (!dates.length || dates[dates.length - 1] !== d) dates.push(d);
  }
  if (dates[dates.length - 1] !== today) dates.push(today);

  const targetAccounts = (() => {
    if (typeof scope === 'object') {
      const a = books.acc.get(scope.accountId);
      return a ? [a] : [];
    }
    return books.data.accounts.filter((a) => {
      if (a.archived || a.hideFromNetWorth) return false;
      if (!isConsumerAccount(a, 1)) return false;
      if (scope === 'net_worth') return true;
      return consumerGroupOf(a.subtype)?.id === scope;
    });
  })();

  const points: SeriesPoint[] = dates.map((d) => {
    const m = balancesAt(books, d);
    let value = 0;
    for (const a of targetAccounts) {
      const v = bal(a, m);
      if (scope === 'net_worth') value += a.type === 'asset' ? v : -v;
      else value += v;
    }
    const day = Number(d.slice(8, 10));
    const mo = MONTHS_SHORT[Number(d.slice(5, 7)) - 1] ?? '';
    return { date: d, label: `${day} ${mo}`, value: round2(value) };
  });

  const start = points[0]?.value ?? 0;
  const current = points[points.length - 1]?.value ?? 0;
  const delta = round2(current - start);
  const deltaPct = Math.abs(start) > 0.005 ? (delta / Math.abs(start)) * 100 : null;
  return { points, current, start, delta, deltaPct };
}

/* ───────── Konsumen: Arus Kas & Drilldown ───────── */

export type CashFlowTimeframe = 'monthly' | 'quarterly' | 'yearly';
export type CashFlowDimension = 'category' | 'group' | 'merchant';

export interface CashFlowPeriodBucket {
  key: string;
  label: string;
  shortLabel: string;
  from: string;
  to: string;
  income: number;
  expense: number;
  savings: number;
  savingsRate: number | null;
}

export interface CashFlowBreakdownRow {
  key: string;
  label: string;
  icon: string;
  color: string;
  amount: number;
  pct: number;
  count: number;
}

export interface ConsumerCashFlowData {
  periods: CashFlowPeriodBucket[];
  selected: CashFlowPeriodBucket;
  incomeBreakdown: CashFlowBreakdownRow[];
  expenseBreakdown: CashFlowBreakdownRow[];
}

function buildPeriodBuckets(tf: CashFlowTimeframe, anchorDate: string, count?: number): Omit<CashFlowPeriodBucket, 'income' | 'expense' | 'savings' | 'savingsRate'>[] {
  const out: Omit<CashFlowPeriodBucket, 'income' | 'expense' | 'savings' | 'savingsRate'>[] = [];
  if (tf === 'monthly') {
    const n = count ?? 6;
    const anchorMonth = startOfMonth(anchorDate);
    for (let i = n - 1; i >= 0; i--) {
      const mStart = addMonths(anchorMonth, -i);
      const ym = mStart.slice(0, 7);
      const moIdx = Number(ym.slice(5, 7)) - 1;
      const y = ym.slice(0, 4);
      const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      out.push({
        key: ym,
        label: `${monthNames[moIdx]} ${y}`,
        shortLabel: MONTHS_SHORT[moIdx] ?? ym.slice(5),
        from: mStart,
        to: endOfMonth(mStart),
      });
    }
    return out;
  }
  if (tf === 'quarterly') {
    const n = count ?? 4;
    const curY = Number(anchorDate.slice(0, 4));
    const curQ = Math.floor((Number(anchorDate.slice(5, 7)) - 1) / 3); // 0..3
    for (let i = n - 1; i >= 0; i--) {
      const totalQ = curY * 4 + curQ - i;
      const y = Math.floor(totalQ / 4);
      const q = ((totalQ % 4) + 4) % 4; // 0..3
      const m1 = q * 3 + 1;
      const m3 = q * 3 + 3;
      const from = `${y}-${String(m1).padStart(2, '0')}-01`;
      const to = endOfMonth(`${y}-${String(m3).padStart(2, '0')}-01`);
      out.push({
        key: `${y}-Q${q + 1}`,
        label: `Kuartal ${q + 1} ${y}`,
        shortLabel: `Q${q + 1} '${String(y).slice(2)}`,
        from,
        to,
      });
    }
    return out;
  }
  // yearly
  const n = count ?? 4;
  const curY = Number(anchorDate.slice(0, 4));
  for (let i = n - 1; i >= 0; i--) {
    const y = curY - i;
    out.push({
      key: String(y),
      label: `Tahun ${y}`,
      shortLabel: String(y),
      from: `${y}-01-01`,
      to: `${y}-12-31`,
    });
  }
  return out;
}

function txGroupMeta(tx: Transaction, accMap: Map<string, Account>): { key: string; label: string; icon: string; color: string } {
  const cat = tx.categoryId ? accMap.get(tx.categoryId) : undefined;
  if (tx.type === 'income') {
    const isOther = cat?.subtype === 'other_revenue';
    return isOther
      ? { key: 'other_revenue', label: 'Pendapatan Lain-lain', icon: 'coins', color: '#2E7F80' }
      : { key: 'operating_revenue', label: 'Pendapatan Utama', icon: 'briefcase', color: '#24A064' };
  }
  const grp = cat ? defaultBudgetGroup(cat) : 'flexible';
  const color = grp === 'fixed' ? '#3B6A96' : grp === 'non_monthly' ? '#85578F' : '#C8792C';
  const icon = grp === 'fixed' ? 'house' : grp === 'non_monthly' ? 'calendar-days' : 'shopping-bag';
  return { key: grp, label: BUDGET_GROUP_META[grp].label, icon, color };
}

function txDimensionKey(
  tx: Transaction,
  dimension: CashFlowDimension,
  accMap: Map<string, Account>,
): { key: string; label: string; icon: string; color: string } {
  if (dimension === 'category') {
    const cat = tx.categoryId ? accMap.get(tx.categoryId) : undefined;
    return {
      key: cat?.id ?? 'uncategorized',
      label: cat?.name ?? 'Tanpa kategori',
      icon: cat?.icon ?? 'tag',
      color: cat?.color ?? '#78736A',
    };
  }
  if (dimension === 'group') return txGroupMeta(tx, accMap);
  const name = txMerchant(tx);
  const cat = tx.categoryId ? accMap.get(tx.categoryId) : undefined;
  return {
    key: merchantKey(name),
    label: name,
    icon: cat?.icon ?? 'store',
    color: cat?.color ?? '#78736A',
  };
}

export function consumerCashFlow(
  data: AppData,
  tf: CashFlowTimeframe,
  dimension: CashFlowDimension,
  selectedKey?: string,
  anchorDate = todayISO(),
): ConsumerCashFlowData {
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const rawBuckets = buildPeriodBuckets(tf, anchorDate);
  const visibleTxs = data.transactions.filter((t) => !t.hidden && (t.type === 'income' || t.type === 'expense'));

  const periods: CashFlowPeriodBucket[] = rawBuckets.map((b) => {
    let income = 0;
    let expense = 0;
    for (const t of visibleTxs) {
      if (t.date < b.from || t.date > b.to) continue;
      if (t.type === 'income') income += t.amount;
      else expense += t.amount;
    }
    income = round2(income);
    expense = round2(expense);
    const savings = round2(income - expense);
    const savingsRate = income > 0.005 ? (savings / income) * 100 : null;
    return { ...b, income, expense, savings, savingsRate };
  });

  const selected = periods.find((p) => p.key === selectedKey) ?? periods[periods.length - 1];

  const aggregate = (type: 'income' | 'expense'): CashFlowBreakdownRow[] => {
    const map = new Map<string, CashFlowBreakdownRow>();
    let total = 0;
    for (const t of visibleTxs) {
      if (t.type !== type || t.date < selected.from || t.date > selected.to) continue;
      total += t.amount;
      const meta = txDimensionKey(t, dimension, accMap);
      const cur = map.get(meta.key);
      if (cur) {
        cur.amount = round2(cur.amount + t.amount);
        cur.count += 1;
      } else {
        map.set(meta.key, { ...meta, amount: round2(t.amount), pct: 0, count: 1 });
      }
    }
    return [...map.values()]
      .map((r) => ({ ...r, pct: total > 0.005 ? (r.amount / total) * 100 : 0 }))
      .sort((a, b) => b.amount - a.amount);
  };

  return {
    periods,
    selected,
    incomeBreakdown: aggregate('income'),
    expenseBreakdown: aggregate('expense'),
  };
}

export interface CashFlowDrilldownData {
  title: string;
  icon: string;
  color: string;
  direction: 'income' | 'expense';
  periods: { key: string; label: string; shortLabel: string; from: string; to: string; amount: number }[];
  selectedPeriod: { key: string; label: string; from: string; to: string; amount: number };
  total: number;
  average: number;
  count: number;
  transactions: Transaction[];
}

export function consumerCashFlowDrilldown(
  data: AppData,
  opts: {
    direction: 'income' | 'expense';
    dimension: CashFlowDimension;
    targetKey: string;
    tf: CashFlowTimeframe;
    selectedKey?: string;
    anchorDate?: string;
  },
): CashFlowDrilldownData {
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const rawBuckets = buildPeriodBuckets(opts.tf, opts.anchorDate ?? todayISO());
  const matching = data.transactions.filter((t) => {
    if (t.hidden || t.type !== opts.direction) return false;
    return txDimensionKey(t, opts.dimension, accMap).key === opts.targetKey;
  });

  let title = opts.targetKey;
  let icon = 'tag';
  let color = opts.direction === 'income' ? '#24A064' : '#D63B3B';
  if (opts.dimension === 'category') {
    const a = accMap.get(opts.targetKey);
    if (a) {
      title = a.name;
      icon = a.icon;
      color = a.color;
    }
  } else if (opts.dimension === 'group') {
    if (opts.targetKey === 'operating_revenue') {
      title = 'Pendapatan Utama';
      icon = 'briefcase';
      color = '#24A064';
    } else if (opts.targetKey === 'other_revenue') {
      title = 'Pendapatan Lain-lain';
      icon = 'coins';
      color = '#2E7F80';
    } else if (opts.targetKey in BUDGET_GROUP_META) {
      title = BUDGET_GROUP_META[opts.targetKey as BudgetGroup].label;
      icon = opts.targetKey === 'fixed' ? 'house' : opts.targetKey === 'non_monthly' ? 'calendar-days' : 'shopping-bag';
    }
  } else if (matching[0]) {
    const m = txDimensionKey(matching[0], 'merchant', accMap);
    title = m.label;
    icon = m.icon;
    color = m.color;
  }

  const periods = rawBuckets.map((b) => {
    const amount = round2(matching.filter((t) => t.date >= b.from && t.date <= b.to).reduce((s, t) => s + t.amount, 0));
    return { ...b, amount };
  });
  const selectedPeriod = periods.find((p) => p.key === opts.selectedKey) ?? periods[periods.length - 1];
  const transactions = matching
    .filter((t) => t.date >= selectedPeriod.from && t.date <= selectedPeriod.to)
    .sort((a, b) => (a.date !== b.date ? (b.date > a.date ? 1 : -1) : b.createdAt - a.createdAt));

  const total = round2(transactions.reduce((s, t) => s + t.amount, 0));
  const count = transactions.length;
  const average = count > 0 ? round2(total / count) : 0;

  return { title, icon, color, direction: opts.direction, periods, selectedPeriod, total, average, count, transactions };
}

/* ───────── Konsumen: Anggaran Bulanan Ala Monarch ───────── */

export interface ConsumerBudgetRow {
  key: string;
  target: BudgetTarget;
  label: string;
  sublabel?: string;
  icon: string;
  color: string;
  budget: number;
  actual: number;
  rolloverEnabled: boolean;
  rolloverCarry: number;
  /** Untuk expense/contribution: budget + rolloverCarry - actual. Untuk income: actual - budget. */
  remaining: number;
  used: number;
  hasBudget: boolean;
  source?: 'month' | 'recurring';
  account?: Account;
  goal?: Goal;
}

export interface ConsumerBudgetGroupSection {
  group: BudgetGroup;
  label: string;
  desc: string;
  /** Jika pengguna menetapkan anggaran tingkat grup (Flex Budget) */
  groupBudget: number | null;
  isFlex: boolean;
  totalBudget: number;
  totalActual: number;
  totalRemaining: number;
  rolloverEnabled: boolean;
  rolloverCarry: number;
  budgetedRows: ConsumerBudgetRow[];
  unbudgetedRows: ConsumerBudgetRow[];
}

export interface ConsumerMonthlyBudget {
  month: string;
  plannedIncome: number;
  actualIncome: number;
  plannedExpense: number;
  actualExpense: number;
  plannedContributions: number;
  actualContributions: number;
  leftToBudget: number;
  incomeRows: ConsumerBudgetRow[];
  unbudgetedIncomeRows: ConsumerBudgetRow[];
  groups: ConsumerBudgetGroupSection[];
  contributionRows: ConsumerBudgetRow[];
}

function txActualForTargetInMonth(data: AppData, target: BudgetTarget, month: string, accMap: Map<string, Account>): number {
  const mStart = `${month}-01`;
  const mEnd = endOfMonth(mStart);
  if (target.kind === 'expense') {
    return round2(
      data.transactions
        .filter((t) => !t.hidden && t.type === 'expense' && t.categoryId === target.categoryId && t.date >= mStart && t.date <= mEnd)
        .reduce((s, t) => s + t.amount, 0),
    );
  }
  if (target.kind === 'income') {
    return round2(
      data.transactions
        .filter((t) => !t.hidden && t.type === 'income' && t.categoryId === target.categoryId && t.date >= mStart && t.date <= mEnd)
        .reduce((s, t) => s + t.amount, 0),
    );
  }
  if (target.kind === 'group') {
    return round2(
      data.transactions
        .filter((t) => {
          if (t.hidden || t.type !== 'expense' || t.date < mStart || t.date > mEnd) return false;
          const cat = t.categoryId ? accMap.get(t.categoryId) : undefined;
          return !!cat && defaultBudgetGroup(cat) === target.group;
        })
        .reduce((s, t) => s + t.amount, 0),
    );
  }
  if (target.kind === 'goal') {
    const tagged = data.transactions.filter(
      (t) => !t.hidden && t.goalId === target.goalId && t.date >= mStart && t.date <= mEnd,
    );
    if (tagged.length > 0) {
      return round2(tagged.reduce((s, t) => s + t.amount, 0));
    }
    const goal = data.goals.find((g) => g.id === target.goalId);
    if (!goal || !goal.accountIds.length) return 0;
    const linked = new Set(goal.accountIds);
    let net = 0;
    for (const t of data.transactions) {
      if (t.hidden || t.date < mStart || t.date > mEnd) continue;
      if (t.type === 'transfer' && t.toAccountId && linked.has(t.toAccountId) && (!t.accountId || !linked.has(t.accountId))) {
        net += t.amount;
      } else if (t.type === 'transfer' && t.accountId && linked.has(t.accountId) && (!t.toAccountId || !linked.has(t.toAccountId))) {
        net -= t.amount;
      }
    }
    return round2(Math.max(0, net));
  }
  // debt
  return round2(
    data.transactions
      .filter((t) => {
        if (t.hidden || t.type !== 'payable_pay' || t.date < mStart || t.date > mEnd) return false;
        return target.debtId ? t.parentId === target.debtId : true;
      })
      .reduce((s, t) => s + t.amount + (t.interest ?? 0), 0),
  );
}

function rolloverMetaForTarget(budgets: Budget[], key: string, month: string): { enabled: boolean; fromMonth: string } {
  const matching = budgets
    .filter((b) => budgetTargetKey(b) === key && (b.month ? b.month <= month : (b.from ?? '') <= month))
    .sort((a, b) => (a.month || a.from || '').localeCompare(b.month || b.from || ''));
  const latestWithRollover = [...matching].reverse().find((b) => b.rollover);
  if (!latestWithRollover) return { enabled: false, fromMonth: month };
  const earliest = latestWithRollover.rolloverFrom || latestWithRollover.from || `${month.slice(0, 4)}-01`;
  return { enabled: true, fromMonth: earliest < month ? earliest : month };
}

function computeRolloverCarry(data: AppData, target: BudgetTarget, month: string, accMap: Map<string, Account>): { enabled: boolean; carry: number } {
  const key = budgetTargetKey(target);
  const meta = rolloverMetaForTarget(data.budgets, key, month);
  if (!meta.enabled || meta.fromMonth >= month) return { enabled: meta.enabled, carry: 0 };

  let carry = 0;
  let cur = `${meta.fromMonth}-01`;
  const limit = `${month}-01`;
  let guard = 0;
  while (cur < limit && guard < 24) {
    guard++;
    const ym = cur.slice(0, 7);
    const resolved = resolveBudgetAmount(data.budgets, key, ym);
    const bAmt = resolved?.amount ?? 0;
    const act = txActualForTargetInMonth(data, target, ym, accMap);
    carry = round2(carry + (bAmt - act));
    cur = addMonths(cur, 1);
  }
  return { enabled: true, carry };
}

export function consumerMonthlyBudget(data: AppData, month: string): ConsumerMonthlyBudget {
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const sortedAccounts = sortConsumerAccounts(data.accounts.filter((a) => !a.archived));

  // 1. Pemasukan
  const incomeAccounts = sortedAccounts.filter((a) => a.type === 'revenue');
  const incomeRows: ConsumerBudgetRow[] = [];
  const unbudgetedIncomeRows: ConsumerBudgetRow[] = [];
  let plannedIncome = 0;
  let actualIncome = 0;

  for (const a of incomeAccounts) {
    const target: BudgetTarget = { kind: 'income', categoryId: a.id };
    const key = budgetTargetKey(target);
    const resolved = resolveBudgetAmount(data.budgets, key, month);
    const budget = resolved?.amount ?? 0;
    const actual = txActualForTargetInMonth(data, target, month, accMap);
    actualIncome += actual;
    plannedIncome += budget;
    const row: ConsumerBudgetRow = {
      key,
      target,
      label: a.name,
      icon: a.icon,
      color: a.color,
      budget,
      actual,
      rolloverEnabled: false,
      rolloverCarry: 0,
      remaining: round2(budget - actual),
      used: budget > 0 ? actual / budget : 0,
      hasBudget: budget > 0,
      source: resolved?.source,
      account: a,
    };
    if (budget > 0 || actual > 0) incomeRows.push(row);
    else unbudgetedIncomeRows.push(row);
  }

  // 2. Pengeluaran per grup (Tetap, Fleksibel, Non-Bulanan)
  const expenseAccounts = sortedAccounts.filter((a) => a.type === 'expense' && !a.system);
  const groups: ConsumerBudgetGroupSection[] = [];
  let plannedExpense = 0;
  let actualExpense = 0;

  for (const grp of BUDGET_GROUP_ORDER) {
    const grpTarget: BudgetTarget = { kind: 'group', group: grp };
    const grpKey = budgetTargetKey(grpTarget);
    const grpResolved = resolveBudgetAmount(data.budgets, grpKey, month);
    const groupBudget = grpResolved && grpResolved.amount > 0 ? grpResolved.amount : null;
    const grpRollover = groupBudget !== null ? computeRolloverCarry(data, grpTarget, month, accMap) : { enabled: false, carry: 0 };

    const cats = expenseAccounts.filter((a) => defaultBudgetGroup(a) === grp);
    const budgetedRows: ConsumerBudgetRow[] = [];
    const unbudgetedRows: ConsumerBudgetRow[] = [];
    let catBudgetSum = 0;
    let catActualSum = 0;

    for (const a of cats) {
      const target: BudgetTarget = { kind: 'expense', categoryId: a.id };
      const key = budgetTargetKey(target);
      const resolved = resolveBudgetAmount(data.budgets, key, month);
      const budget = resolved?.amount ?? 0;
      const actual = txActualForTargetInMonth(data, target, month, accMap);
      const roll = computeRolloverCarry(data, target, month, accMap);
      catBudgetSum += budget;
      catActualSum += actual;
      const remaining = round2(budget + roll.carry - actual);
      const row: ConsumerBudgetRow = {
        key,
        target,
        label: a.name,
        icon: a.icon,
        color: a.color,
        budget,
        actual,
        rolloverEnabled: roll.enabled,
        rolloverCarry: roll.carry,
        remaining,
        used: budget + roll.carry > 0 ? actual / (budget + roll.carry) : actual > 0 ? 1.5 : 0,
        hasBudget: budget > 0,
        source: resolved?.source,
        account: a,
      };
      if (budget > 0 || actual > 0) budgetedRows.push(row);
      else unbudgetedRows.push(row);
    }

    // Flex group budget menggantikan total kategori jika disetel (anti hitung ganda)
    const isFlex = groupBudget !== null;
    const totalBudget = round2(isFlex ? groupBudget : catBudgetSum);
    const totalActual = round2(catActualSum);
    const totalRemaining = isFlex
      ? round2(groupBudget + grpRollover.carry - totalActual)
      : round2(budgetedRows.reduce((s, r) => s + r.remaining, 0));

    plannedExpense += totalBudget;
    actualExpense += totalActual;

    groups.push({
      group: grp,
      label: BUDGET_GROUP_META[grp].label,
      desc: BUDGET_GROUP_META[grp].desc,
      groupBudget,
      isFlex,
      totalBudget,
      totalActual,
      totalRemaining,
      rolloverEnabled: grpRollover.enabled,
      rolloverCarry: grpRollover.carry,
      budgetedRows,
      unbudgetedRows,
    });
  }

  // 3. Kontribusi (Target tabungan & cicilan hutang)
  const contributionRows: ConsumerBudgetRow[] = [];
  let plannedContributions = 0;
  let actualContributions = 0;

  const sortedGoals = [...data.goals].sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.createdAt - b.createdAt);
  for (const g of sortedGoals) {
    const target: BudgetTarget = { kind: 'goal', goalId: g.id };
    const key = budgetTargetKey(target);
    const resolved = resolveBudgetAmount(data.budgets, key, month);
    const budget = resolved ? resolved.amount : g.monthlyBudget ?? 0;
    const actual = txActualForTargetInMonth(data, target, month, accMap);
    const roll = computeRolloverCarry(data, target, month, accMap);
    plannedContributions += budget;
    actualContributions += actual;
    contributionRows.push({
      key,
      target,
      label: g.name,
      sublabel: 'Target tabungan',
      icon: g.icon,
      color: g.color,
      budget,
      actual,
      rolloverEnabled: roll.enabled,
      rolloverCarry: roll.carry,
      remaining: round2(budget + roll.carry - actual),
      used: budget > 0 ? actual / budget : 0,
      hasBudget: budget > 0,
      source: resolved?.source,
      goal: g,
    });
  }

  // Anggaran pembayaran hutang yang sudah tercatat di data.budgets
  const debtKeys = new Set<string>();
  for (const b of data.budgets) {
    if (budgetKind(b) !== 'debt') continue;
    const key = budgetTargetKey(b);
    if (debtKeys.has(key)) continue;
    debtKeys.add(key);
    const target: BudgetTarget = b.debtId ? { kind: 'debt', debtId: b.debtId } : { kind: 'debt' };
    const resolved = resolveBudgetAmount(data.budgets, key, month);
    const budget = resolved?.amount ?? 0;
    if (budget <= 0) continue;
    const actual = txActualForTargetInMonth(data, target, month, accMap);
    const origin = b.debtId ? data.transactions.find((t) => t.id === b.debtId) : undefined;
    plannedContributions += budget;
    actualContributions += actual;
    contributionRows.push({
      key,
      target,
      label: origin ? `Cicilan ${origin.contact || origin.description}` : 'Semua pembayaran hutang',
      sublabel: 'Pembayaran hutang',
      icon: 'handshake',
      color: 'var(--tone-payable)',
      budget,
      actual,
      rolloverEnabled: false,
      rolloverCarry: 0,
      remaining: round2(budget - actual),
      used: budget > 0 ? actual / budget : 0,
      hasBudget: true,
      source: resolved?.source,
    });
  }

  plannedIncome = round2(plannedIncome);
  actualIncome = round2(actualIncome);
  plannedExpense = round2(plannedExpense);
  actualExpense = round2(actualExpense);
  plannedContributions = round2(plannedContributions);
  actualContributions = round2(actualContributions);

  const leftToBudget = round2(plannedIncome - plannedExpense - plannedContributions);

  return {
    month,
    plannedIncome,
    actualIncome,
    plannedExpense,
    actualExpense,
    plannedContributions,
    actualContributions,
    leftToBudget,
    incomeRows,
    unbudgetedIncomeRows,
    groups,
    contributionRows,
  };
}

export interface BudgetHistoryMonth {
  month: string;
  label: string;
  budget: number;
  actual: number;
}

export function budgetTargetHistory(
  data: AppData,
  target: BudgetTarget,
  month: string,
  count = 6,
): { months: BudgetHistoryMonth[]; spentLastMonth: number; monthlyAverage: number } {
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const key = budgetTargetKey(target);
  const anchor = `${month}-01`;
  const months: BudgetHistoryMonth[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const ym = addMonths(anchor, -i).slice(0, 7);
    const moIdx = Number(ym.slice(5, 7)) - 1;
    const resolved = resolveBudgetAmount(data.budgets, key, ym);
    const actual = txActualForTargetInMonth(data, target, ym, accMap);
    months.push({ month: ym, label: MONTHS_SHORT[moIdx] ?? ym.slice(5), budget: resolved?.amount ?? 0, actual });
  }
  const prevMonths = months.slice(0, -1);
  const spentLastMonth = prevMonths[prevMonths.length - 1]?.actual ?? 0;
  const activeMonths = prevMonths.filter((m) => m.actual > 0);
  const monthlyAverage = activeMonths.length > 0 ? round2(activeMonths.reduce((s, m) => s + m.actual, 0) / activeMonths.length) : 0;
  return { months, spentLastMonth, monthlyAverage };
}

/* ───────── Konsumen: Transaksi Rutin & Kalender ───────── */

export const RECURRING_FREQ_LABEL: Record<RecurringFrequency, string> = {
  weekly: 'Setiap minggu',
  biweekly: 'Setiap 2 minggu',
  every_4_weeks: 'Setiap 4 minggu',
  monthly: 'Setiap bulan',
  quarterly: 'Setiap 3 bulan',
  yearly: 'Setiap tahun',
};

function clampDayInMonth(ym: string, day: number): string {
  const maxDay = Number(endOfMonth(`${ym}-01`).slice(8, 10));
  return `${ym}-${String(Math.max(1, Math.min(day, maxDay))).padStart(2, '0')}`;
}

export function stepRecurringDate(iso: string, frequency: RecurringFrequency, dir: 1 | -1 = 1, anchorDay?: number): string {
  if (frequency === 'weekly') return addDays(iso, 7 * dir);
  if (frequency === 'biweekly') return addDays(iso, 14 * dir);
  if (frequency === 'every_4_weeks') return addDays(iso, 28 * dir);
  const stepMonths = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const targetDay = anchorDay ?? Number(iso.slice(8, 10));
  const shifted = addMonths(startOfMonth(iso), stepMonths * dir);
  return clampDayInMonth(shifted.slice(0, 7), targetDay);
}

export function advanceRecurringDate(iso: string, frequency: RecurringFrequency, anchorDay?: number): string {
  return stepRecurringDate(iso, frequency, 1, anchorDay);
}

export interface RecurringOccurrence {
  id: string;
  item: RecurringItem;
  date: string;
  amount: number;
  status: 'paid' | 'overdue' | 'due_today' | 'upcoming';
  tx?: Transaction;
}

export function recurringOccurrencesInMonth(
  item: RecurringItem,
  month: string,
  transactions: Transaction[],
  today = todayISO(),
): RecurringOccurrence[] {
  const mStart = `${month}-01`;
  const mEnd = endOfMonth(mStart);
  const skipped = new Set(item.skippedDates ?? []);
  const paidTxs = transactions.filter(
    (t) => !t.hidden && t.recurringId === item.id && t.date >= mStart && t.date <= mEnd,
  );

  const out: RecurringOccurrence[] = [];
  const usedTxIds = new Set<string>();
  for (const tx of paidTxs) {
    usedTxIds.add(tx.id);
    out.push({
      id: `${item.id}:paid:${tx.id}`,
      item,
      date: tx.date,
      amount: tx.amount,
      status: 'paid',
      tx,
    });
  }

  if (!item.active) return out.sort((a, b) => a.date.localeCompare(b.date));

  // Cari kemunculan terjadwal di bulan ini mulai dari item.nextDate
  let cursor = item.nextDate;
  let guard = 0;
  // Jika nextDate di masa depan setelah bulan yang dilihat, mundur hanya untuk proyeksi bulan itu
  while (cursor > mEnd && guard < 120) {
    const prev = stepRecurringDate(cursor, item.frequency, -1, item.anchorDay);
    if (prev >= cursor) break;
    cursor = prev;
    guard++;
  }
  // Maju sampai masuk/melewati mStart
  guard = 0;
  while (cursor < mStart && guard < 240) {
    const next = stepRecurringDate(cursor, item.frequency, 1, item.anchorDay);
    if (next <= cursor) break;
    cursor = next;
    guard++;
  }
  guard = 0;
  while (cursor >= mStart && cursor <= mEnd && guard < 10) {
    if (!skipped.has(cursor)) {
      // Hindari duplikasi bila sudah ada tx paid di tanggal yang dekat (±4 hari) untuk siklus ini
      const alreadyPaidNear = paidTxs.some((tx) => Math.abs(daysBetween(tx.date, cursor)) <= 4);
      if (!alreadyPaidNear) {
        const status: RecurringOccurrence['status'] =
          cursor < today ? 'overdue' : cursor === today ? 'due_today' : 'upcoming';
        out.push({
          id: `${item.id}:sched:${cursor}`,
          item,
          date: cursor,
          amount: item.amount,
          status,
        });
      }
    }
    const next = stepRecurringDate(cursor, item.frequency, 1, item.anchorDay);
    if (next <= cursor) break;
    cursor = next;
    guard++;
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface RecurringCalendarDots {
  income: boolean;
  expense: boolean;
  debt: boolean;
  receivable: boolean;
}

export interface RecurringMonthSummary {
  month: string;
  occurrences: RecurringOccurrence[];
  incomeTotal: number;
  incomeReceived: number;
  incomeRemaining: number;
  expenseTotal: number;
  expensePaid: number;
  expenseRemaining: number;
  debtDueInMonth: ReturnType<typeof debtInfos>;
  dotsByDate: Record<string, RecurringCalendarDots>;
}

export function recurringMonthSummary(data: AppData, month: string, today = todayISO()): RecurringMonthSummary {
  const mStart = `${month}-01`;
  const mEnd = endOfMonth(mStart);
  const occurrences: RecurringOccurrence[] = [];
  for (const item of data.recurring ?? []) {
    occurrences.push(...recurringOccurrencesInMonth(item, month, data.transactions, today));
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date));

  let incomeTotal = 0;
  let incomeReceived = 0;
  let expenseTotal = 0;
  let expensePaid = 0;
  const dotsByDate: Record<string, RecurringCalendarDots> = {};
  const touch = (date: string) => {
    if (!dotsByDate[date]) dotsByDate[date] = { income: false, expense: false, debt: false, receivable: false };
    return dotsByDate[date];
  };

  for (const oc of occurrences) {
    if (oc.item.type === 'income') {
      incomeTotal += oc.amount;
      if (oc.status === 'paid') incomeReceived += oc.amount;
      touch(oc.date).income = true;
    } else {
      expenseTotal += oc.amount;
      if (oc.status === 'paid') expensePaid += oc.amount;
      touch(oc.date).expense = true;
    }
  }

  const allDebts = debtInfos(data, mEnd).filter((d) => d.remaining > 0.005);
  const debtDueInMonth = allDebts.filter((d) => d.tx.dueDate && d.tx.dueDate >= mStart && d.tx.dueDate <= mEnd);
  for (const d of debtDueInMonth) {
    if (!d.tx.dueDate) continue;
    const dot = touch(d.tx.dueDate);
    if (d.tx.type === 'payable_new') dot.debt = true;
    else dot.receivable = true;
  }

  return {
    month,
    occurrences,
    incomeTotal: round2(incomeTotal),
    incomeReceived: round2(incomeReceived),
    incomeRemaining: round2(Math.max(0, incomeTotal - incomeReceived)),
    expenseTotal: round2(expenseTotal),
    expensePaid: round2(expensePaid),
    expenseRemaining: round2(Math.max(0, expenseTotal - expensePaid)),
    debtDueInMonth,
    dotsByDate,
  };
}

/* ───────── Konsumen: Mesin Aturan Transaksi (TxRule) ───────── */

export function matchTxRule(
  rule: Pick<TxRule, 'active' | 'match'>,
  tx: Pick<Transaction, 'type' | 'merchant' | 'description' | 'accountId' | 'categoryId' | 'amount'>,
  opts: { ignoreActive?: boolean } = {},
): boolean {
  if (!opts.ignoreActive && !rule.active) return false;
  if (tx.type !== 'income' && tx.type !== 'expense') return false;
  const m = rule.match;
  const hasAny =
    !!m.textContains?.trim() ||
    !!m.accountId ||
    !!m.categoryId ||
    !!m.type ||
    m.minAmount !== undefined ||
    m.maxAmount !== undefined;
  if (!hasAny) return false;
  if (m.type && tx.type !== m.type) return false;
  if (m.accountId && tx.accountId !== m.accountId) return false;
  if (m.categoryId && tx.categoryId !== m.categoryId) return false;
  if (m.minAmount !== undefined && tx.amount < m.minAmount) return false;
  if (m.maxAmount !== undefined && tx.amount > m.maxAmount) return false;
  if (m.textContains?.trim()) {
    const q = m.textContains.trim().toLowerCase();
    const hay = `${tx.merchant ?? ''} ${tx.description ?? ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function previewRuleMatches(
  rule: Pick<TxRule, 'active' | 'match'>,
  data: AppData,
): { matched: Transaction[]; skippedLockedCount: number } {
  const lockDate = data.profile.lockDate;
  const matched: Transaction[] = [];
  let skippedLockedCount = 0;
  for (const tx of data.transactions) {
    if (!matchTxRule(rule, tx, { ignoreActive: true })) continue;
    if (isLocked(tx.date, lockDate)) {
      skippedLockedCount++;
      continue;
    }
    matched.push(tx);
  }
  matched.sort((a, b) => b.date.localeCompare(a.date));
  return { matched, skippedLockedCount };
}

export function applyRulePatch(tx: Transaction, rule: Pick<TxRule, 'action'>): Partial<Transaction> {
  const a = rule.action;
  const patch: Partial<Transaction> = {};
  if (a.renameMerchant?.trim()) {
    patch.merchant = a.renameMerchant.trim();
    if (!tx.description.trim() || tx.description === tx.merchant) patch.description = a.renameMerchant.trim();
  }
  if (a.setCategoryId) patch.categoryId = a.setCategoryId;
  if (a.addTags?.length) {
    patch.tags = [...new Set([...(tx.tags ?? []), ...a.addTags])];
  }
  if (typeof a.setNeedsReview === 'boolean') patch.needsReview = a.setNeedsReview || undefined;
  if (a.setGoalId) patch.goalId = a.setGoalId;
  if (typeof a.setHidden === 'boolean') patch.hidden = a.setHidden || undefined;
  return patch;
}

export function evaluateRulesForNewTx(
  draft: Pick<Transaction, 'type' | 'merchant' | 'description' | 'accountId' | 'categoryId' | 'amount' | 'tags'>,
  rules: TxRule[],
): { patch: Partial<Transaction>; matchedRuleNames: string[] } {
  const merged: Partial<Transaction> = {};
  const matchedRuleNames: string[] = [];
  let cur = { ...draft };
  for (const rl of rules) {
    if (!matchTxRule(rl, cur)) continue;
    matchedRuleNames.push(rl.name);
    const p = applyRulePatch(cur as Transaction, rl);
    Object.assign(merged, p);
    cur = { ...cur, ...p };
  }
  return { patch: merged, matchedRuleNames };
}

/* ───────── Konsumen: Daftar Merchant & Tag ───────── */

export interface MerchantSummary {
  key: string;
  name: string;
  count: number;
  totalExpense: number;
  totalIncome: number;
  lastDate: string;
  topCategoryId?: string;
}

export function listMerchants(data: AppData): MerchantSummary[] {
  const map = new Map<string, MerchantSummary & { catCounts: Map<string, number> }>();
  for (const t of data.transactions) {
    if (t.type !== 'income' && t.type !== 'expense') continue;
    const name = txMerchant(t);
    const key = merchantKey(name);
    let item = map.get(key);
    if (!item) {
      item = {
        key,
        name,
        count: 0,
        totalExpense: 0,
        totalIncome: 0,
        lastDate: t.date,
        catCounts: new Map(),
      };
      map.set(key, item);
    }
    item.count++;
    if (t.type === 'expense') item.totalExpense = round2(item.totalExpense + t.amount);
    else item.totalIncome = round2(item.totalIncome + t.amount);
    if (t.date > item.lastDate) item.lastDate = t.date;
    if (t.categoryId) item.catCounts.set(t.categoryId, (item.catCounts.get(t.categoryId) ?? 0) + 1);
  }
  return [...map.values()].map(({ catCounts, ...rest }) => {
    let topCategoryId: string | undefined;
    let best = 0;
    for (const [cid, c] of catCounts) {
      if (c > best) {
        best = c;
        topCategoryId = cid;
      }
    }
    return { ...rest, topCategoryId };
  });
}

export function listAllTags(data: AppData): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of data.transactions) {
    for (const tag of t.tags ?? []) {
      const clean = tag.trim();
      if (!clean) continue;
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function goalMonthlyContributions(data: AppData, goal: Goal, month: string, count = 6): { month: string; label: string; amount: number }[] {
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const anchor = `${month}-01`;
  const target: BudgetTarget = { kind: 'goal', goalId: goal.id };
  const out: { month: string; label: string; amount: number }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const ym = addMonths(anchor, -i).slice(0, 7);
    const moIdx = Number(ym.slice(5, 7)) - 1;
    out.push({
      month: ym,
      label: MONTHS_SHORT[moIdx] ?? ym.slice(5),
      amount: txActualForTargetInMonth(data, target, ym, accMap),
    });
  }
  return out;
}

export function needsReviewCount(data: AppData): number {
  return data.transactions.filter((t) => t.needsReview && !t.hidden).length;
}

export function parseMonthLabel(month: string): string {
  const d = parseISO(`${month}-01`);
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}
