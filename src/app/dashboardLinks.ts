import type { KpiMetric } from './dashboardLayout';

export type DebtTabParam = 'all' | 'payable' | 'receivable' | 'paid';
export type TxKindParam = 'all' | 'in' | 'out' | 'transfer' | 'debt' | 'journal';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEBT_TABS: readonly DebtTabParam[] = ['all', 'payable', 'receivable', 'paid'];
const TX_KINDS: readonly TxKindParam[] = ['all', 'in', 'out', 'transfer', 'debt', 'journal'];

export function isValidMonth(v: string | null): v is string {
  return v !== null && MONTH_RE.test(v);
}

export function budgetPageUrl(month: string): string {
  return `/anggaran?bulan=${encodeURIComponent(month)}`;
}

export function budgetDetailUrl(key: string, month: string): string {
  return `/anggaran?rinci=${encodeURIComponent(key)}&bulan=${encodeURIComponent(month)}`;
}

export function debtDetailUrl(id: string): string {
  return `/hutang-piutang?id=${encodeURIComponent(id)}`;
}

export function debtTabUrl(tab: Exclude<DebtTabParam, 'all'>): string {
  return `/hutang-piutang?tab=${tab}`;
}

export function txKindUrl(kind: Exclude<TxKindParam, 'all'>, month?: string): string {
  const q = new URLSearchParams({ tipe: kind });
  if (month && isValidMonth(month)) q.set('bulan', month);
  return `/transaksi?${q.toString()}`;
}

export const KPI_DEST: Record<KpiMetric, (month: string) => string> = {
  income: (m) => txKindUrl('in', m),
  expense: (m) => txKindUrl('out', m),
  net: () => '/laporan?r=laba-rugi',
  savingsRate: () => '/laporan?r=rasio',
  cash: () => '/dompet',
  investments: () => '/dompet',
  assets: () => '/aset',
  liabilities: () => debtTabUrl('payable'),
  receivables: () => debtTabUrl('receivable'),
  budgetLeft: (m) => budgetPageUrl(m),
};

export interface ParsedBudgetRoute {
  tab?: 'monthly' | 'goals';
  month?: string;
  sheetKey?: string;
  hasTransient: boolean;
}

export function parseBudgetRouteParams(
  params: URLSearchParams,
  hash: string,
  maxMonth: string,
): ParsedBudgetRoute {
  const rawMonth = params.get('bulan');
  const rawKey = params.get('rinci')?.trim() ?? '';
  const hasTransient = params.has('bulan') || params.has('rinci');
  const month = isValidMonth(rawMonth) && rawMonth <= maxMonth ? rawMonth : undefined;
  const sheetKey = rawKey || undefined;
  const tab = hash === '#target' ? 'goals' : sheetKey || month ? 'monthly' : undefined;
  return { tab, month, sheetKey, hasTransient };
}

export interface ParsedDebtRoute {
  tab?: DebtTabParam;
  drawerId?: string;
  hasTransient: boolean;
}

export function parseDebtRouteParams(params: URLSearchParams): ParsedDebtRoute {
  const rawTab = params.get('tab');
  const rawId = params.get('id')?.trim() ?? '';
  const hasTransient = params.has('tab') || params.has('id');
  const tab = DEBT_TABS.find((t) => t === rawTab);
  const drawerId = rawId || undefined;
  return { tab, drawerId, hasTransient };
}

export function parseTxKindParam(raw: string | null): TxKindParam | null {
  return TX_KINDS.find((k) => k === raw) ?? null;
}
