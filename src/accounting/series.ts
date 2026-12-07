/*
 * Rasio keuangan dan seri deret waktu untuk dasbor serta peta panas kalender.
 */
import { addDays, addMonths, daysBetween, endOfMonth, formatMonth, isZero, monthsBetween, round2, todayISO } from '../lib/format';
import { isWallet, normalSide, SYS } from './coa';
import { activity, bal, balancesAt, positionAt, type Books } from './books';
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
  const ni = revenue - expense;
  const days = Math.max(1, daysBetween(p.from, p.to) + 1);
  const annual = 365 / days;
  const avgMonthlyExp = cashOpExpense / (days / (365 / 12));

  let debtService = 0;
  const debtSubtypes = new Set<AccountSubtype>(['payable', 'loan', 'long_term_liability']);
  for (const e of b.entries) {
    if (e.date < p.from || e.date > p.to) continue;
    let cashOut = 0;
    let debtPaid = 0;
    for (const l of e.lines) {
      if (b.cashIds.has(l.accountId)) cashOut += l.credit - l.debit;
      const acc = b.acc.get(l.accountId);
      if (acc && (debtSubtypes.has(acc.subtype) || acc.id === SYS.interestExpense)) debtPaid += l.debit;
    }
    if (cashOut > 0 && debtPaid > 0) debtService += Math.min(cashOut, debtPaid);
  }

  const div = (a: number, c: number) => (Math.abs(c) < 0.005 ? null : a / c);
  const st = (v: number | null, good: (x: number) => boolean, warn: (x: number) => boolean): Ratio['status'] =>
    v === null ? 'na' : good(v) ? 'good' : warn(v) ? 'warn' : 'bad';

  const cr = div(pos.currentAssets, pos.currentLiabilities);
  const qr = div(pos.quickAssets, pos.currentLiabilities);
  const cashR = div(pos.cash, pos.currentLiabilities);
  const dar = div(pos.liabilities, pos.assets);
  const der = div(pos.liabilities, pos.equity);
  const npm = div(ni, revenue);
  const opm = div(opRevenue - opExpense, opRevenue);
  const roa = div(ni * annual, pos.assets);
  const roe = pos.equity > 0 ? div(ni * annual, pos.equity) : null;
  const tie = interest > 0.005 ? div(ni + interest + tax, interest) : null;
  const saving = div(ni, revenue);
  const emergency = div(pos.cash, avgMonthlyExp);
  const dsr = div(debtService, revenue);
  const liquidity = div(pos.cash, pos.netWorth);

  return [
    { id: 'current_ratio', group: 'Likuiditas', name: 'Rasio Lancar', value: cr, unit: 'x', formula: 'Aset Lancar ÷ Liabilitas Jangka Pendek', benchmark: '≥ 1,5x', status: st(cr, (x) => x >= 1.5, (x) => x >= 1) },
    { id: 'quick_ratio', group: 'Likuiditas', name: 'Rasio Cepat', value: qr, unit: 'x', formula: '(Kas + Piutang + Investasi) ÷ Liabilitas Jangka Pendek', benchmark: '≥ 1x', status: st(qr, (x) => x >= 1, (x) => x >= 0.7) },
    { id: 'cash_ratio', group: 'Likuiditas', name: 'Rasio Kas', value: cashR, unit: 'x', formula: 'Kas & Setara Kas ÷ Liabilitas Jangka Pendek', benchmark: '≥ 0,5x', status: st(cashR, (x) => x >= 0.5, (x) => x >= 0.2) },
    { id: 'debt_to_asset', group: 'Solvabilitas', name: 'Rasio Hutang terhadap Aset', value: dar, unit: '%', formula: 'Total Liabilitas ÷ Total Aset', benchmark: '≤ 40%', status: st(dar, (x) => x <= 0.4, (x) => x <= 0.6) },
    { id: 'debt_to_equity', group: 'Solvabilitas', name: 'Rasio Hutang terhadap Ekuitas', value: der, unit: 'x', formula: 'Total Liabilitas ÷ Total Ekuitas', benchmark: '≤ 1x', status: st(der, (x) => x >= 0 && x <= 1, (x) => x >= 0 && x <= 2) },
    { id: 'tie', group: 'Solvabilitas', name: 'Cakupan Bunga (TIE)', value: tie, unit: 'x', formula: 'EBIT (Laba Bersih + Bunga + Pajak) ÷ Beban Bunga', benchmark: '≥ 3x', status: st(tie, (x) => x >= 3, (x) => x >= 1.5) },
    { id: 'dsr', group: 'Solvabilitas', name: 'Rasio Pembayaran Hutang (DSR)', value: dsr, unit: '%', formula: '(Pokok + Bunga Dibayar) ÷ Total Pendapatan', benchmark: '≤ 30%', status: st(dsr, (x) => x <= 0.3, (x) => x <= 0.4) },
    { id: 'net_profit_margin', group: 'Profitabilitas', name: 'Margin Laba Bersih', value: npm, unit: '%', formula: 'Laba Bersih ÷ Total Pendapatan', benchmark: '≥ 20%', status: st(npm, (x) => x >= 0.2, (x) => x >= 0.05) },
    { id: 'operating_margin', group: 'Profitabilitas', name: 'Margin Operasional', value: opm, unit: '%', formula: '(Pendapatan Utama − Beban Operasional) ÷ Pendapatan Utama', benchmark: '≥ 20%', status: st(opm, (x) => x >= 0.2, (x) => x >= 0.05) },
    { id: 'roa', group: 'Profitabilitas', name: 'Imbal Hasil Aset (ROA)', value: roa, unit: '%', formula: 'Laba Bersih disetahunkan ÷ Total Aset', benchmark: '≥ 5% per tahun', status: st(roa, (x) => x >= 0.05, (x) => x >= 0) },
    { id: 'roe', group: 'Profitabilitas', name: 'Imbal Hasil Ekuitas (ROE)', value: roe, unit: '%', formula: 'Laba Bersih disetahunkan ÷ Total Ekuitas', benchmark: '≥ 10% per tahun', status: st(roe, (x) => x >= 0.1, (x) => x >= 0) },
    { id: 'savings_rate', group: 'Kesehatan Keuangan', name: 'Tingkat Tabungan', value: saving, unit: '%', formula: '(Pendapatan − Beban) ÷ Pendapatan', benchmark: '≥ 20%', status: st(saving, (x) => x >= 0.2, (x) => x >= 0.1) },
    { id: 'emergency_fund', group: 'Kesehatan Keuangan', name: 'Cakupan Dana Darurat', value: emergency, unit: 'bulan', formula: 'Kas & Setara Kas ÷ Rata-rata Beban Operasional Tunai per Bulan', benchmark: '≥ 6 bulan', status: st(emergency, (x) => x >= 6, (x) => x >= 3) },
    { id: 'wealth_liquidity', group: 'Kesehatan Keuangan', name: 'Rasio Likuiditas Kekayaan', value: liquidity, unit: '%', formula: 'Kas & Setara Kas ÷ Kekayaan Bersih', benchmark: '≥ 15%', status: st(liquidity, (x) => x >= 0.15, (x) => x >= 0.05) },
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
  for (const m of months) {
    const from = m + '-01';
    const monthEnd = endOfMonth(from);
    const to = monthEnd > today ? today : monthEnd;
    const flow = periodFlow(b, from, to);
    const pos = positionAt(b, to);
    out.push({
      month: m,
      label: formatMonth(m, true).replace(/ \d{4}$/, ''),
      ...flow,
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
  let run = 0;
  const flows = new Map<string, number>();
  for (const e of b.entries) {
    if (e.date > to) break;
    let d = 0;
    for (const l of e.lines) if (b.cashIds.has(l.accountId)) d += l.debit - l.credit;
    if (isZero(d)) continue;
    if (e.date < from) run += d;
    else flows.set(e.date, (flows.get(e.date) ?? 0) + d);
  }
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
  for (const e of b.entries) {
    if (e.date < from) continue;
    if (e.date > to) break;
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
  let run = 0;
  const daily = new Map<string, number>();
  for (const e of b.entries) {
    if (e.date > to) break;
    for (const l of e.lines) {
      if (l.accountId !== accountId) continue;
      const d = debitNormal ? l.debit - l.credit : l.credit - l.debit;
      if (e.date < from) run += d;
      else daily.set(e.date, (daily.get(e.date) ?? 0) + d);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    run += daily.get(d) ?? 0;
    out.push(round2(run));
  }
  return out;
}
