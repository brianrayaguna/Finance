/*
 * Rasio keuangan dan seri deret waktu untuk dasbor serta peta panas kalender.
 */
import { addDays, addMonths, daysBetween, endOfMonth, formatMonth, isZero, monthsBetween, round2, todayISO } from '../lib/format';
import { isWallet, normalSide, SYS } from './coa';
import {
  activity,
  bal,
  balancesAt,
  cashTotal,
  entriesForAccount,
  entryRange,
  positionAt,
  positionFromMap,
  type Books,
} from './books';
import { lowerBoundDate, type DC } from './engine';
import type { Period } from './periods';
import type { AccountSubtype } from './types';

/* ───────── Rasio keuangan ───────── */

export type RatioId =
  | 'current_ratio'
  | 'quick_ratio'
  | 'cash_ratio'
  | 'debt_to_asset'
  | 'debt_to_equity'
  | 'tie'
  | 'dsr'
  | 'net_profit_margin'
  | 'operating_margin'
  | 'roa'
  | 'roe'
  | 'savings_rate'
  | 'emergency_fund'
  | 'wealth_liquidity';

export interface Ratio {
  id: RatioId;
  group: string;
  name: string;
  value: number | null;
  unit: 'x' | '%' | 'bulan';
  formula: string;
  benchmark: string;
  status: 'good' | 'warn' | 'bad' | 'na';
}

/** Akun beban pajak bawaan; ditambahkan kembali ke laba saat menghitung EBIT. */
const TAX_ACCOUNT_ID = 'acc-tax';

export function ratios(b: Books, p: Period): Ratio[] {
  const pos = positionAt(b, p.to);
  const act = activity(b, p.from, p.to);
  let revenue = 0;
  let opRevenue = 0;
  let expense = 0;
  let opExpense = 0;
  let cashOpExpense = 0;
  let interest = 0;
  let tax = 0;
  const nonCash = new Set<string>([SYS.depreciationExpense, SYS.badDebt, SYS.lossDisposal]);
  for (const a of b.accounts) {
    const x = act.get(a.id);
    if (!x) continue;
    if (a.type === 'revenue') {
      revenue += x.c - x.d;
      if (a.subtype === 'operating_revenue') opRevenue += x.c - x.d;
    }
    if (a.type === 'expense') {
      expense += x.d - x.c;
      if (a.subtype === 'operating_expense' || a.subtype === 'cogs') {
        opExpense += x.d - x.c;
        if (!nonCash.has(a.id)) cashOpExpense += x.d - x.c;
      }
      if (a.id === SYS.interestExpense) interest += x.d - x.c;
      if (a.id === TAX_ACCOUNT_ID) tax += x.d - x.c;
    }
  }
  const div = (a: number, c: number) => (Math.abs(c) < 0.005 ? null : a / c);
  const ratio = (
    id: RatioId,
    group: string,
    name: string,
    value: number | null,
    unit: Ratio['unit'],
    formula: string,
    benchmark: string,
    good: (x: number) => boolean,
    warn: (x: number) => boolean,
  ): Ratio => ({
    id,
    group,
    name,
    value,
    unit,
    formula,
    benchmark,
    status: value === null ? 'na' : good(value) ? 'good' : warn(value) ? 'warn' : 'bad',
  });

  const ni = revenue - expense;
  const days = Math.max(1, daysBetween(p.from, p.to) + 1);
  const annual = 365 / days;
  const avgMonthlyExp = cashOpExpense / (days / (365 / 12));

  let debtService = 0;
  const debtSubtypes = new Set<AccountSubtype>(['payable', 'loan', 'long_term_liability']);
  const [dsStart, dsEnd] = entryRange(b, p.from, p.to);
  for (let i = dsStart; i < dsEnd; i++) {
    const e = b.entries[i];
    let cashOut = 0;
    let debtPaid = 0;
    for (const l of e.lines) {
      if (b.cashIds.has(l.accountId)) cashOut += l.credit - l.debit;
      const acc = b.acc.get(l.accountId);
      if (acc && (debtSubtypes.has(acc.subtype) || acc.id === SYS.interestExpense)) debtPaid += l.debit;
    }
    if (cashOut > 0 && debtPaid > 0) debtService += Math.min(cashOut, debtPaid);
  }

  const divPos = (a: number, c: number) => (c > 0.005 ? a / c : null);
  return [
    ratio('current_ratio', 'Likuiditas', 'Rasio Lancar', divPos(pos.currentAssets, pos.currentLiabilities), 'x', 'Aset Lancar ÷ Liabilitas Jangka Pendek', '≥ 1,5x', (x) => x >= 1.5, (x) => x >= 1),
    ratio('quick_ratio', 'Likuiditas', 'Rasio Cepat', divPos(pos.quickAssets, pos.currentLiabilities), 'x', '(Kas + Piutang + Investasi) ÷ Liabilitas Jangka Pendek', '≥ 1x', (x) => x >= 1, (x) => x >= 0.7),
    ratio('cash_ratio', 'Likuiditas', 'Rasio Kas', divPos(pos.cash, pos.currentLiabilities), 'x', 'Kas & Setara Kas ÷ Liabilitas Jangka Pendek', '≥ 0,5x', (x) => x >= 0.5, (x) => x >= 0.2),
    ratio('debt_to_asset', 'Solvabilitas', 'Rasio Hutang terhadap Aset', divPos(pos.liabilities, pos.assets), '%', 'Total Liabilitas ÷ Total Aset', '≤ 40%', (x) => x >= 0 && x <= 0.4, (x) => x >= 0 && x <= 0.6),
    ratio('debt_to_equity', 'Solvabilitas', 'Rasio Hutang terhadap Ekuitas', div(pos.liabilities, pos.equity), 'x', 'Total Liabilitas ÷ Total Ekuitas', '≤ 1x', (x) => x >= 0 && x <= 1, (x) => x >= 0 && x <= 2),
    ratio('tie', 'Solvabilitas', 'Cakupan Bunga (TIE)', interest > 0.005 ? div(ni + interest + tax, interest) : null, 'x', 'EBIT (Laba Bersih + Bunga + Pajak) ÷ Beban Bunga', '≥ 3x', (x) => x >= 3, (x) => x >= 1.5),
    ratio('dsr', 'Solvabilitas', 'Rasio Pembayaran Hutang (DSR)', divPos(debtService, revenue), '%', '(Pokok + Bunga Dibayar) ÷ Total Pendapatan', '≤ 30%', (x) => x <= 0.3, (x) => x <= 0.4),
    ratio('net_profit_margin', 'Profitabilitas', 'Margin Laba Bersih', divPos(ni, revenue), '%', 'Laba Bersih ÷ Total Pendapatan', '≥ 20%', (x) => x >= 0.2, (x) => x >= 0.05),
    ratio('operating_margin', 'Profitabilitas', 'Margin Operasional', divPos(opRevenue - opExpense, opRevenue), '%', '(Pendapatan Utama − Beban Operasional) ÷ Pendapatan Utama', '≥ 20%', (x) => x >= 0.2, (x) => x >= 0.05),
    ratio('roa', 'Profitabilitas', 'Imbal Hasil Aset (ROA)', divPos(ni * annual, pos.assets), '%', 'Laba Bersih disetahunkan ÷ Total Aset', '≥ 5% per tahun', (x) => x >= 0.05, (x) => x >= 0),
    ratio('roe', 'Profitabilitas', 'Imbal Hasil Ekuitas (ROE)', divPos(ni * annual, pos.equity), '%', 'Laba Bersih disetahunkan ÷ Total Ekuitas', '≥ 10% per tahun', (x) => x >= 0.1, (x) => x >= 0),
    ratio('savings_rate', 'Kesehatan Keuangan', 'Tingkat Tabungan', divPos(ni, revenue), '%', '(Pendapatan − Beban) ÷ Pendapatan', '≥ 20%', (x) => x >= 0.2, (x) => x >= 0.1),
    ratio('emergency_fund', 'Kesehatan Keuangan', 'Cakupan Dana Darurat', divPos(pos.cash, avgMonthlyExp), 'bulan', 'Kas & Setara Kas ÷ Rata-rata Beban Operasional Tunai per Bulan', '≥ 6 bulan', (x) => x >= 6, (x) => x >= 3),
    ratio('wealth_liquidity', 'Kesehatan Keuangan', 'Rasio Likuiditas Kekayaan', divPos(pos.cash, pos.netWorth), '%', 'Kas & Setara Kas ÷ Kekayaan Bersih', '≥ 15%', (x) => x >= 0.15, (x) => x >= 0.05),
  ];
}

/* ───────── Seri untuk dasbor ───────── */

export interface MonthPoint {
  month: string;
  label: string;
  income: number;
  expense: number;
  net: number;
  /** Bulan ini belum selesai (akhir bulan setelah hari ini) — angkanya belum sebanding dengan bulan penuh */
  partial: boolean;
  netWorth: number;
  cash: number;
  assets: number;
  liabilities: number;
  receivables: number;
  investments: number;
}

/** Pendapatan, beban, dan laba bersih (akrual) pada satu rentang tanggal. */
export function periodFlow(b: Books, from: string, to: string) {
  const act = activity(b, from, to);
  let income = 0;
  let expense = 0;
  for (const a of b.accounts) {
    const x = act.get(a.id);
    if (!x) continue;
    if (a.type === 'revenue') income += x.c - x.d;
    else if (a.type === 'expense') expense += x.d - x.c;
  }
  return { income: round2(income), expense: round2(expense), net: round2(income - expense) };
}

export function monthlySeries(b: Books, endMonth: string, count: number, today = todayISO()): MonthPoint[] {
  const out: MonthPoint[] = [];
  const endDate = endOfMonth(endMonth + '-01');
  const months = monthsBetween(addMonths(endMonth + '-01', -(count - 1)), endDate).slice(-count);
  if (!months.length) return out;
  const firstFrom = months[0] + '-01';
  const beforeFirst = addDays(firstFrom, -1);
  const initBal = balancesAt(b, beforeFirst > today ? today : beforeFirst);
  const running = new Map<string, DC>();
  for (const [k, v] of initBal) running.set(k, { d: v.d, c: v.c });
  const entries = b.entries;
  let ei = lowerBoundDate(entries, firstFrom);
  for (const m of months) {
    const from = m + '-01';
    const monthEnd = endOfMonth(from);
    const to = monthEnd > today ? today : monthEnd;
    let income = 0;
    let expense = 0;
    if (from <= to) {
      while (ei < entries.length && entries[ei].date <= to) {
        const e = entries[ei++];
        for (const l of e.lines) {
          let x = running.get(l.accountId);
          if (!x) running.set(l.accountId, (x = { d: 0, c: 0 }));
          x.d += l.debit;
          x.c += l.credit;
          const acc = b.acc.get(l.accountId);
          if (acc) {
            if (acc.type === 'revenue') income += l.credit - l.debit;
            else if (acc.type === 'expense') expense += l.debit - l.credit;
          }
        }
      }
    }
    const pos = positionFromMap(b, running);
    const rInc = round2(income);
    const rExp = round2(expense);
    out.push({
      month: m,
      label: formatMonth(m, true).replace(/ \d{4}$/, ''),
      income: rInc,
      expense: rExp,
      net: round2(income - expense),
      partial: monthEnd > today,
      netWorth: pos.netWorth,
      cash: pos.cash,
      assets: pos.assets,
      liabilities: pos.liabilities,
      receivables: pos.receivables,
      investments: round2(pos.quickAssets - pos.cash - pos.receivables),
    });
  }
  return out;
}

export function categoryBreakdown(b: Books, from: string, to: string, type: 'expense' | 'revenue') {
  const act = activity(b, from, to);
  const list = b.accounts
    .filter((a) => a.type === type)
    .map((a) => {
      const x = act.get(a.id);
      const v = x ? (type === 'expense' ? x.d - x.c : x.c - x.d) : 0;
      return { account: a, value: round2(v) };
    })
    .filter((x) => x.value > 0.005)
    .sort((x, y) => y.value - x.value);
  const total = list.reduce((s, x) => s + x.value, 0);
  return { list: list.map((x) => ({ ...x, share: total ? x.value / total : 0 })), total: round2(total) };
}

export function walletBalances(b: Books, to = todayISO()) {
  const m = balancesAt(b, to);
  return b.accounts
    .filter(isWallet)
    .map((a) => ({ account: a, balance: bal(a, m) }));
}

export interface CashDay {
  date: string;
  /** Saldo kas & setara kas (kas, bank, e-wallet) pada akhir hari */
  balance: number;
  inflow: number;
  outflow: number;
}

/** Saldo kas harian beserta arus masuk/keluar per hari (transfer antar dompet saling hapus). */
export function cashSeries(b: Books, days: number, to = todayISO()): CashDay[] {
  const from = addDays(to, -days + 1);
  const before = cashTotal(b, addDays(from, -1));
  const flows = new Map<string, number>();
  const [start, end] = entryRange(b, from, to);
  for (let i = start; i < end; i++) {
    const e = b.entries[i];
    let d = 0;
    for (const l of e.lines) if (b.cashIds.has(l.accountId)) d += l.debit - l.credit;
    if (!isZero(d)) flows.set(e.date, (flows.get(e.date) ?? 0) + d);
  }
  let run = before;
  const out: CashDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const f = round2(flows.get(date) ?? 0);
    run += f;
    out.push({ date, balance: round2(run), inflow: f > 0 ? f : 0, outflow: f < 0 ? -f : 0 });
  }
  return out;
}

/** Total beban per tanggal (basis akrual) dalam rentang — untuk peta panas kalender. */
export function dailyExpense(b: Books, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  const [start, end] = entryRange(b, from, to);
  for (let i = start; i < end; i++) {
    const e = b.entries[i];
    let v = 0;
    for (const l of e.lines) if (b.acc.get(l.accountId)?.type === 'expense') v += l.debit - l.credit;
    if (!isZero(v)) out.set(e.date, round2((out.get(e.date) ?? 0) + v));
  }
  return out;
}

export function accountBalanceSeries(b: Books, accountId: string, days: number, to = todayISO()) {
  const a = b.acc.get(accountId);
  if (!a) return [];
  const from = addDays(to, -days + 1);
  const debitNormal = normalSide(a) === 'debit';
  const before = bal(a, balancesAt(b, addDays(from, -1)));
  const flows = new Map<string, number>();
  const accEntries = entriesForAccount(b, accountId);
  let i = lowerBoundDate(accEntries, from);
  while (i < accEntries.length && accEntries[i].date <= to) {
    const e = accEntries[i++];
    let d = 0;
    for (const l of e.lines) {
      if (l.accountId === accountId) d += debitNormal ? l.debit - l.credit : l.credit - l.debit;
    }
    if (!isZero(d)) flows.set(e.date, (flows.get(e.date) ?? 0) + d);
  }
  let run = before;
  return Array.from({ length: days }, (_, k) => {
    run += flows.get(addDays(from, k)) ?? 0;
    return round2(run);
  });
}
