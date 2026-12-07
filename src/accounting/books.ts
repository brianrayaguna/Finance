/*
 * Model baca buku besar (`Books`) dan buku pembantu hutang/piutang (`debtInfos`).
 * Lapisan dasar asiklik yang dipakai bersama oleh budgets, series, dan laporan keuangan.
 */
import { daysBetween, fiscalYearStart, isZero, round2, todayISO } from '../lib/format';
import { CASH_SUBTYPES, SUBTYPE_META, isPL, sortAccounts } from './coa';
import { balanceOf, buildJournal, sumByAccount } from './engine';
import type { Account, AppData, JournalEntry, Transaction } from './types';

export interface Books {
  data: AppData;
  entries: JournalEntry[];
  accounts: Account[];
  acc: Map<string, Account>;
  txById: Map<string, Transaction>;
  entryByTxId: Map<string, JournalEntry>;
  fyStartMonth: number;
  cashIds: Set<string>;
}

const booksCache = new WeakMap<AppData, Books>();

export function getBooks(data: AppData): Books {
  const entries = buildJournal(data);
  const hit = booksCache.get(data);
  if (hit && hit.entries === entries) return hit;
  const accounts = sortAccounts(data.accounts);
  const entryByTxId = new Map<string, JournalEntry>();
  for (const e of entries) if (e.txId) entryByTxId.set(e.txId, e);
  const b: Books = {
    data,
    entries,
    accounts,
    acc: new Map(accounts.map((a) => [a.id, a])),
    txById: new Map(data.transactions.map((t) => [t.id, t])),
    entryByTxId,
    fyStartMonth: data.profile.fiscalYearStartMonth || 1,
    cashIds: new Set(accounts.filter((a) => CASH_SUBTYPES.includes(a.subtype)).map((a) => a.id)),
  };
  booksCache.set(data, b);
  return b;
}

export const bal = balanceOf;

export function balancesAt(b: Books, to: string) {
  return sumByAccount(b.entries, { to });
}

export function activity(b: Books, from: string, to: string) {
  return sumByAccount(b.entries, { from, to });
}

/** Laba bersih periode: Σ(kredit − debit) seluruh akun pendapatan & beban. */
export function netIncome(b: Books, from: string | undefined, to: string): number {
  let v = 0;
  for (const e of b.entries) {
    if (from && e.date < from) continue;
    if (e.date > to) continue;
    for (const l of e.lines) {
      const a = b.acc.get(l.accountId);
      if (a && isPL(a)) v += l.credit - l.debit;
    }
  }
  return round2(v);
}

export function cashTotal(b: Books, to: string): number {
  const m = balancesAt(b, to);
  let v = 0;
  for (const a of b.accounts) if (b.cashIds.has(a.id)) v += bal(a, m);
  return round2(v);
}

export interface Position {
  assets: number;
  liabilities: number;
  equity: number;
  currentAssets: number;
  currentLiabilities: number;
  cash: number;
  quickAssets: number;
  receivables: number;
  netWorth: number;
}

export function positionAt(b: Books, to: string): Position {
  const m = balancesAt(b, to);
  let assets = 0;
  let liabilities = 0;
  let currentAssets = 0;
  let currentLiabilities = 0;
  let cash = 0;
  let receivables = 0;
  let quick = 0;
  for (const a of b.accounts) {
    const v = bal(a, m);
    if (isZero(v)) continue;
    const g = SUBTYPE_META[a.subtype].group;
    if (a.type === 'asset') {
      const sv = a.subtype === 'accum_depreciation' ? -v : v;
      assets += sv;
      if (g === 'Aset Lancar') currentAssets += sv;
      if (CASH_SUBTYPES.includes(a.subtype)) cash += sv;
      if (a.subtype === 'receivable') receivables += sv;
      if (CASH_SUBTYPES.includes(a.subtype) || a.subtype === 'receivable' || a.subtype === 'investment') quick += sv;
    } else if (a.type === 'liability') {
      liabilities += v;
      if (g === 'Liabilitas Jangka Pendek') currentLiabilities += v;
    }
  }
  const equity = round2(assets - liabilities);
  return {
    assets: round2(assets),
    liabilities: round2(liabilities),
    equity,
    currentAssets: round2(currentAssets),
    currentLiabilities: round2(currentLiabilities),
    cash: round2(cash),
    quickAssets: round2(quick),
    receivables: round2(receivables),
    netWorth: equity,
  };
}

/** Akun saldo laba utama (kode terkecil) — penampung laba ditahan tahun-tahun lalu. */
export function retainedTarget(b: Books): Account | undefined {
  return b.accounts.find((a) => a.subtype === 'retained_earnings');
}

/**
 * Saldo untuk tampilan daftar akun per tanggal: akun neraca kumulatif sejak awal,
 * akun laba rugi (nominal) hanya tahun buku berjalan — sesuai perlakuan setelah penutupan.
 */
export function displayBalances(b: Books, to: string): (a: Account) => number {
  const all = balancesAt(b, to);
  const fy = fiscalYearStart(to, b.fyStartMonth);
  const ytd = activity(b, fy, to);
  return (a: Account) => bal(a, isPL(a) ? ytd : all);
}

/* ───────── Hutang & Piutang (buku pembantu) ───────── */

export type DebtStatus = 'paid' | 'overdue' | 'due_soon' | 'active';

export interface DebtInfo {
  tx: Transaction;
  kind: 'payable' | 'receivable';
  paid: number;
  interest: number;
  writtenOff: number;
  remaining: number;
  payments: Transaction[];
  status: DebtStatus;
  daysToDue: number | null;
  lastPayment?: string;
}

export function debtInfos(data: AppData, asOf = todayISO()): DebtInfo[] {
  const children = new Map<string, Transaction[]>();
  for (const t of data.transactions) {
    if (t.parentId && (t.type === 'payable_pay' || t.type === 'receivable_collect' || t.type === 'receivable_writeoff')) {
      if (t.date > asOf) continue;
      const arr = children.get(t.parentId) ?? [];
      arr.push(t);
      children.set(t.parentId, arr);
    }
  }
  const out: DebtInfo[] = [];
  for (const t of data.transactions) {
    if (t.type !== 'payable_new' && t.type !== 'receivable_new') continue;
    if (t.date > asOf) continue;
    const pays = (children.get(t.id) ?? []).sort((a, b) => (a.date < b.date ? -1 : 1));
    const paid = round2(pays.filter((p) => p.type !== 'receivable_writeoff').reduce((s, p) => s + p.amount, 0));
    const interest = round2(pays.reduce((s, p) => s + (p.interest || 0), 0));
    const writtenOff = round2(pays.filter((p) => p.type === 'receivable_writeoff').reduce((s, p) => s + p.amount, 0));
    const remaining = round2(t.amount - paid - writtenOff);
    const daysToDue = t.dueDate ? daysBetween(asOf, t.dueDate) : null;
    let status: DebtStatus = 'active';
    if (remaining <= 0.005) status = 'paid';
    else if (daysToDue !== null && daysToDue < 0) status = 'overdue';
    else if (daysToDue !== null && daysToDue <= 7) status = 'due_soon';
    out.push({
      tx: t,
      kind: t.type === 'payable_new' ? 'payable' : 'receivable',
      paid,
      interest,
      writtenOff,
      remaining: Math.max(0, remaining),
      payments: pays,
      status,
      daysToDue,
      lastPayment: pays.length ? pays[pays.length - 1].date : undefined,
    });
  }
  return out.sort((a, b) => {
    const rank = (s: DebtStatus) => ({ overdue: 0, due_soon: 1, active: 2, paid: 3 })[s];
    return rank(a.status) - rank(b.status) || (a.tx.dueDate ?? '9999').localeCompare(b.tx.dueDate ?? '9999');
  });
}
