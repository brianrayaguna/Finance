/*
 * Model baca buku besar (`Books`) dan buku pembantu hutang/piutang (`debtInfos`).
 * Lapisan dasar asiklik yang dipakai bersama oleh budgets, series, dan laporan keuangan.
 */
import { daysBetween, fiscalYearStart, isZero, round2, todayISO } from '../lib/format';
import { CASH_SUBTYPES, SUBTYPE_META, isPL, sortAccounts } from './coa';
import { balanceOf, buildJournal, lowerBoundDate, upperBoundDate, type DC } from './engine';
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

const CHECKPOINT_BLOCK = 128;

interface BooksIndex {
  checkpoints?: Map<string, DC>[];
  balances: Map<string, Map<string, DC>>;
  activities: Map<string, Map<string, DC>>;
  byAccount?: Map<string, JournalEntry[]>;
  plAccounts: Account[];
}

const indexCache = new WeakMap<Books, BooksIndex>();

function indexOf(b: Books): BooksIndex {
  let idx = indexCache.get(b);
  if (!idx) {
    idx = {
      balances: new Map(),
      activities: new Map(),
      plAccounts: b.accounts.filter(isPL),
    };
    indexCache.set(b, idx);
  }
  return idx;
}

function getCheckpoints(b: Books, idx: BooksIndex): Map<string, DC>[] {
  if (idx.checkpoints) return idx.checkpoints;
  const cps: Map<string, DC>[] = [];
  const run = new Map<string, DC>();
  const entries = b.entries;
  for (let i = 0; i < entries.length; i++) {
    for (const l of entries[i].lines) {
      let x = run.get(l.accountId);
      if (!x) run.set(l.accountId, (x = { d: 0, c: 0 }));
      x.d += l.debit;
      x.c += l.credit;
    }
    if ((i + 1) % CHECKPOINT_BLOCK === 0) {
      const snap = new Map<string, DC>();
      for (const [k, v] of run) snap.set(k, { d: v.d, c: v.c });
      cps.push(snap);
    }
  }
  idx.checkpoints = cps;
  return cps;
}

export function entryRange(b: Books, from?: string, to?: string): [number, number] {
  const entries = b.entries;
  const start = from ? lowerBoundDate(entries, from) : 0;
  const end = to ? upperBoundDate(entries, to) : entries.length;
  return start < end ? [start, end] : [0, 0];
}

export function entriesForAccount(b: Books, accountId: string): readonly JournalEntry[] {
  const idx = indexOf(b);
  if (!idx.byAccount) {
    const map = new Map<string, JournalEntry[]>();
    for (const e of b.entries) {
      const lines = e.lines;
      if (lines.length === 2) {
        const a0 = lines[0].accountId;
        const a1 = lines[1].accountId;
        let arr = map.get(a0);
        if (!arr) map.set(a0, (arr = []));
        arr.push(e);
        if (a1 !== a0) {
          let arr1 = map.get(a1);
          if (!arr1) map.set(a1, (arr1 = []));
          arr1.push(e);
        }
      } else {
        const seen = new Set<string>();
        for (const l of lines) {
          if (seen.has(l.accountId)) continue;
          seen.add(l.accountId);
          let arr = map.get(l.accountId);
          if (!arr) map.set(l.accountId, (arr = []));
          arr.push(e);
        }
      }
    }
    idx.byAccount = map;
  }
  return idx.byAccount.get(accountId) ?? [];
}

export const bal = balanceOf;

export function balancesAt(b: Books, to: string): Map<string, DC> {
  const idx = indexOf(b);
  const hit = idx.balances.get(to);
  if (hit) return hit;
  const entries = b.entries;
  const end = upperBoundDate(entries, to);
  const m = new Map<string, DC>();
  let start = 0;
  if (end >= CHECKPOINT_BLOCK) {
    const cps = getCheckpoints(b, idx);
    const cpIdx = Math.floor(end / CHECKPOINT_BLOCK) - 1;
    const cp = cps[cpIdx];
    for (const [k, v] of cp) m.set(k, { d: v.d, c: v.c });
    start = (cpIdx + 1) * CHECKPOINT_BLOCK;
  }
  for (let i = start; i < end; i++) {
    for (const l of entries[i].lines) {
      let x = m.get(l.accountId);
      if (!x) m.set(l.accountId, (x = { d: 0, c: 0 }));
      x.d += l.debit;
      x.c += l.credit;
    }
  }
  idx.balances.set(to, m);
  return m;
}

export function activity(b: Books, from: string, to: string): Map<string, DC> {
  const idx = indexOf(b);
  const key = `${from}\0${to}`;
  const hit = idx.activities.get(key);
  if (hit) return hit;
  const [start, end] = entryRange(b, from, to);
  const m = new Map<string, DC>();
  const entries = b.entries;
  for (let i = start; i < end; i++) {
    for (const l of entries[i].lines) {
      let x = m.get(l.accountId);
      if (!x) m.set(l.accountId, (x = { d: 0, c: 0 }));
      x.d += l.debit;
      x.c += l.credit;
    }
  }
  idx.activities.set(key, m);
  return m;
}

/** Laba bersih periode: Σ(kredit − debit) seluruh akun pendapatan & beban. */
export function netIncome(b: Books, from: string | undefined, to: string): number {
  const m = from ? activity(b, from, to) : balancesAt(b, to);
  let v = 0;
  for (const a of indexOf(b).plAccounts) {
    const x = m.get(a.id);
    if (x) v += x.c - x.d;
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

export function positionFromMap(b: Books, m: Map<string, DC>): Position {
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
      const isCash = b.cashIds.has(a.id);
      assets += sv;
      if (g === 'Aset Lancar') currentAssets += sv;
      if (isCash) cash += sv;
      if (a.subtype === 'receivable') receivables += sv;
      if (isCash || a.subtype === 'receivable' || a.subtype === 'investment') quick += sv;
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

export function positionAt(b: Books, to: string): Position {
  return positionFromMap(b, balancesAt(b, to));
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

const DEBT_STATUS_RANK: Record<DebtStatus, number> = { overdue: 0, due_soon: 1, active: 2, paid: 3 };
const debtInfosCache = new WeakMap<AppData, Map<string, DebtInfo[]>>();

export function debtInfos(data: AppData, asOf = todayISO(), statusAsOf = asOf): DebtInfo[] {
  let byDate = debtInfosCache.get(data);
  const cacheKey = statusAsOf === asOf ? asOf : `${asOf}\0${statusAsOf}`;
  const hit = byDate?.get(cacheKey);
  if (hit) return hit;
  const children = new Map<string, Transaction[]>();
  for (const t of data.transactions) {
    if (t.date > asOf) continue;
    if (t.parentId && (t.type === 'payable_pay' || t.type === 'receivable_collect' || t.type === 'receivable_writeoff')) {
      const arr = children.get(t.parentId) ?? [];
      arr.push(t);
      children.set(t.parentId, arr);
    }
  }
  const out: DebtInfo[] = [];
  for (const t of data.transactions) {
    if ((t.type !== 'payable_new' && t.type !== 'receivable_new') || t.date > asOf) continue;
    const pays = (children.get(t.id) ?? []).sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    let paid = 0;
    let interest = 0;
    let writtenOff = 0;
    for (const p of pays) {
      if (p.type === 'receivable_writeoff') writtenOff += p.amount;
      else paid += p.amount;
      interest += p.interest || 0;
    }
    paid = round2(paid);
    interest = round2(interest);
    writtenOff = round2(writtenOff);
    const remaining = round2(t.amount - paid - writtenOff);
    const daysToDue = t.dueDate ? daysBetween(statusAsOf, t.dueDate) : null;
    const status: DebtStatus =
      remaining <= 0.005 ? 'paid' : daysToDue !== null && daysToDue < 0 ? 'overdue' : daysToDue !== null && daysToDue <= 7 ? 'due_soon' : 'active';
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
  const sorted = out.sort((a, b) => DEBT_STATUS_RANK[a.status] - DEBT_STATUS_RANK[b.status] || (a.tx.dueDate ?? '9999').localeCompare(b.tx.dueDate ?? '9999'));
  if (!byDate) debtInfosCache.set(data, (byDate = new Map()));
  byDate.set(cacheKey, sorted);
  return sorted;
}
