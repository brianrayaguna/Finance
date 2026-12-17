/*
 * Mesin anggaran pengeluaran & pembayaran hutang.
 * Satu sumber kebenaran untuk realisasi anggaran, ringkasan anti hitung ganda,
 * rincian penyusun transaksi/jurnal, serta rata-rata 3 bulan aktif terakhir.
 */
import { addDays, addMonths, daysBetween, endOfMonth, formatDate, formatMoney, isZero, monthsBetween, round2, startOfMonth } from '../lib/format';
import { SYS, WALLET_SUBTYPES } from './coa';
import type {
  Account,
  AccountSubtype,
  Budget,
  BudgetKind,
  BudgetTarget,
  EntrySource,
  JournalEntry,
  Transaction,
} from './types';
import { activity, debtInfos, entryRange, type Books, type DebtInfo } from './books';

export type BudgetStatusCode = 'safe' | 'warn' | 'over';

/** Asal nominal anggaran satu bulan: anggaran khusus bulan itu, atau versi rutin yang berlaku. */
export type BudgetSource = 'month' | 'recurring';

export interface BudgetLineBase {
  key: string;
  target: BudgetTarget;
  kind: BudgetKind;
  /** Hanya untuk rentang dalam satu bulan kalender. */
  source?: BudgetSource;
  label: string;
  sublabel?: string;
  icon: string;
  color: string;
  sortCode: string;
  budget: number;
  actual: number;
  variance: number;
  used: number;
}

export interface ExpenseBudgetLine extends BudgetLineBase {
  kind: 'expense';
  categoryId: string;
  account: Account;
}

export interface DebtBudgetLine extends BudgetLineBase {
  kind: 'debt';
  debtId?: string;
  debt?: DebtInfo;
  isCreditPurchase: boolean;
  isPaidOff: boolean;
  activeInPeriod: boolean;
}

export type BudgetLine = ExpenseBudgetLine | DebtBudgetLine;

export interface BudgetSummary {
  expenseBudget: number;
  expenseActual: number;
  debtBudget: number;
  debtActual: number;
  totalBudget: number;
  totalActual: number;
  remaining: number;
  overCount: number;
  activeCount: number;
  hasExpense: boolean;
  hasDebt: boolean;
  specificExceedsAggregate: boolean;
}

export interface BudgetBreakdownItem {
  id: string;
  date: string;
  ref: string;
  title: string;
  subtitle: string;
  amount: number;
  principal?: number;
  interest?: number;
  isRefund?: boolean;
  tx?: Transaction;
  source: EntrySource;
  sort: number;
}

const DEBT_LIABILITY_SUBTYPES = new Set<AccountSubtype>(['payable', 'loan', 'long_term_liability']);
const WALLET_SUBTYPE_SET = new Set<AccountSubtype>(WALLET_SUBTYPES);

export function budgetStatus(used: number, pace: number): BudgetStatusCode {
  if (used > 1) return 'over';
  if (used > Math.max(0.85, pace + 0.1)) return 'warn';
  return 'safe';
}

export function budgetKind(b: Pick<Budget, 'kind'>): BudgetKind {
  if (b.kind === 'debt' || b.kind === 'income' || b.kind === 'goal' || b.kind === 'group') return b.kind;
  return 'expense';
}

export function budgetTargetKey(b: Pick<Budget, 'kind' | 'categoryId' | 'debtId' | 'goalId' | 'group'>): string {
  const k = budgetKind(b);
  if (k === 'debt') return `debt:${b.debtId || 'all'}`;
  if (k === 'income') return `income:${b.categoryId ?? ''}`;
  if (k === 'goal') return `goal:${b.goalId ?? ''}`;
  if (k === 'group') return `group:${b.group ?? 'flexible'}`;
  return `expense:${b.categoryId ?? ''}`;
}

export function budgetTargetOf(b: Pick<Budget, 'kind' | 'categoryId' | 'debtId' | 'goalId' | 'group'>): BudgetTarget {
  const k = budgetKind(b);
  if (k === 'debt') return b.debtId ? { kind: 'debt', debtId: b.debtId } : { kind: 'debt' };
  if (k === 'income') return { kind: 'income', categoryId: b.categoryId ?? '' };
  if (k === 'goal') return { kind: 'goal', goalId: b.goalId ?? '' };
  if (k === 'group') return { kind: 'group', group: b.group ?? 'flexible' };
  return { kind: 'expense', categoryId: b.categoryId ?? '' };
}

/**
 * Nominal anggaran satu target untuk bulan `month` (YYYY-MM): anggaran khusus bulan itu,
 * lalu versi rutin dengan `from` terbesar yang ≤ bulan itu (tanpa `from` = sejak awal). Null bila tidak ada.
 */
export function resolveBudgetAmount(
  budgets: Budget[],
  key: string,
  month: string,
): { amount: number; source: BudgetSource } | null {
  let special: Budget | undefined;
  let recurring: Budget | undefined;
  for (const bg of budgets) {
    if (budgetTargetKey(bg) !== key) continue;
    if (bg.month) {
      if (bg.month === month) special = bg;
      continue;
    }
    const from = bg.from ?? '';
    if (from > month) continue;
    if (!recurring || from >= (recurring.from ?? '')) recurring = bg;
  }
  if (special) return { amount: special.amount, source: 'month' };
  if (recurring) return { amount: recurring.amount, source: 'recurring' };
  return null;
}

/** Porsi tiap bulan kalender (0–1, menurut jumlah hari) yang tercakup rentang tanggal `from`–`to`. */
function monthPortions(from: string, to: string): { month: string; portion: number }[] {
  if (!from || !to || from > to) return [];
  return monthsBetween(from, to).map((m) => {
    const ms = `${m}-01`;
    const me = endOfMonth(ms);
    if (from <= ms && to >= me) return { month: m, portion: 1 };
    const dim = daysBetween(ms, me) + 1;
    const s = from > ms ? from : ms;
    const e = to < me ? to : me;
    return { month: m, portion: Math.max(0, daysBetween(s, e) + 1) / dim };
  });
}

/** Total anggaran satu target pada rentang `from`–`to`: nominal tiap bulan dikali porsi harinya. */
export function budgetAmountOver(budgets: Budget[], key: string, from: string, to: string): number {
  let total = 0;
  for (const { month, portion } of monthPortions(from, to)) {
    const r = resolveBudgetAmount(budgets, key, month);
    if (r) total += r.amount * portion;
  }
  return round2(total);
}

interface DebtContribution {
  amount: number;
  principal: number;
  interest: number;
}

function debtPaymentEntryContribution(
  b: Books,
  e: JournalEntry,
  txById: Map<string, Transaction>,
  debtId?: string,
): DebtContribution | null {
  if (e.txType === 'payable_pay') {
    const tx = e.txId ? txById.get(e.txId) : undefined;
    if (!tx) return null;
    if (debtId && tx.parentId !== debtId) return null;
    let principal = 0;
    let interest = 0;
    for (const l of e.lines) {
      if (!(l.debit > 0)) continue;
      if (l.accountId === SYS.interestExpense) interest += l.debit;
      else principal += l.debit;
    }
    const amount = round2(principal + interest);
    if (amount <= 0.005) return null;
    return { amount, principal: round2(principal), interest: round2(interest) };
  }

  // Entri non-payable_pay hanya dihitung pada anggaran agregat ("Semua pembayaran hutang")
  if (debtId) return null;

  let walletOut = 0;
  let debtDebit = 0;
  let interestDebit = 0;
  for (const l of e.lines) {
    const acc = b.acc.get(l.accountId);
    if (!acc) continue;
    if (WALLET_SUBTYPE_SET.has(acc.subtype)) walletOut += l.credit - l.debit;
    if (DEBT_LIABILITY_SUBTYPES.has(acc.subtype)) debtDebit += l.debit;
    if (acc.id === SYS.interestExpense) interestDebit += l.debit;
  }
  // Harus ada pelunasan pokok ke liabilitas hutang/pinjaman & dana keluar dari dompet;
  // beban bunga berdiri sendiri (debtDebit === 0) dan bayar tagihan kartu kredit otomatis terlewat.
  if (walletOut <= 0.005 || debtDebit <= 0.005) return null;
  const amount = round2(Math.min(walletOut, debtDebit + interestDebit));
  if (amount <= 0.005) return null;
  const principal = round2(Math.min(amount, debtDebit));
  const interest = round2(Math.max(0, amount - principal));
  return { amount, principal, interest };
}

function sumDebtActual(b: Books, txById: Map<string, Transaction>, from: string, actualTo: string, debtId?: string): number {
  let total = 0;
  const [start, end] = entryRange(b, from, actualTo);
  for (let i = start; i < end; i++) {
    const c = debtPaymentEntryContribution(b, b.entries[i], txById, debtId);
    if (c) total += c.amount;
  }
  return round2(total);
}

/** Apakah sebuah transaksi termasuk dalam anggaran pembayaran hutang (agregat atau per-hutang). */
export function matchesDebtPaymentBudget(b: Books, tx: Transaction, debtId?: string): boolean {
  const entry = b.entryByTxId.get(tx.id);
  if (!entry) return false;
  return debtPaymentEntryContribution(b, entry, b.txById, debtId) !== null;
}

const budgetVsActualCache = new WeakMap<Books, Map<string, BudgetLine[]>>();

export function budgetVsActual(b: Books, from: string, to: string, actualTo = to): BudgetLine[] {
  let byRange = budgetVsActualCache.get(b);
  const cacheKey = `${from}\0${to}\0${actualTo}`;
  const hit = byRange?.get(cacheKey);
  if (hit) return hit;
  const budgets = b.data.budgets;
  const singleMonth = from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : null;
  const act = activity(b, from, actualTo);
  const txById = b.txById;
  const hasDebtBudget = b.data.budgets.some((bg) => bg.kind === 'debt');

  const debtAsOfMap = hasDebtBudget ? new Map(debtInfos(b.data, actualTo).map((d) => [d.tx.id, d])) : null;
  const debtBeforeMap = hasDebtBudget ? new Map(debtInfos(b.data, addDays(from, -1)).map((d) => [d.tx.id, d])) : null;
  const contactCount = new Map<string, number>();
  if (hasDebtBudget) {
    for (const t of b.data.transactions) {
      if (t.type !== 'payable_new') continue;
      const c = (t.contact ?? '').trim().toLowerCase();
      if (c) contactCount.set(c, (contactCount.get(c) ?? 0) + 1);
    }
  }

  const lines: BudgetLine[] = [];
  // Satu baris per target; nominal tiap bulan dipilih dari versi rutin / anggaran khusus yang berlaku.
  const targets = new Map<string, Budget>();
  for (const bg of budgets) if (!targets.has(budgetTargetKey(bg))) targets.set(budgetTargetKey(bg), bg);
  const baseOf = (
    key: string,
    target: BudgetTarget,
    budget: number,
    actual: number,
    meta: Pick<BudgetLineBase, 'label' | 'sublabel' | 'icon' | 'color' | 'sortCode'>,
  ): Omit<BudgetLineBase, 'kind'> => ({
    key,
    target,
    source: singleMonth ? resolveBudgetAmount(budgets, key, singleMonth)?.source : undefined,
    ...meta,
    budget,
    actual,
    variance: round2(budget - actual),
    used: budget ? actual / budget : 0,
  });

  for (const [key, bg] of targets) {
    const kind = budgetKind(bg);
    if (kind !== 'expense' && kind !== 'debt') continue;
    const target = budgetTargetOf(bg);
    if (kind === 'debt') {
      if (bg.debtId) {
        const origin = txById.get(bg.debtId);
        if (!origin || origin.type !== 'payable_new' || origin.date > to) continue;

        const actual = sumDebtActual(b, txById, from, actualTo, origin.id);
        const debtAsOf = debtAsOfMap?.get(origin.id);
        const isPaidOff = debtAsOf ? debtAsOf.remaining <= 0.005 : false;
        const paidBefore = (debtBeforeMap?.get(origin.id)?.remaining ?? 1) <= 0.005;
        const activeInPeriod = !(paidBefore && isZero(actual));

        // Prorasi rentang multi-bulan mulai dari bulan asal hutang hingga bulan pelunasan (bila lunas)
        let effFrom = from;
        if (origin.date > from) effFrom = startOfMonth(origin.date) > effFrom ? startOfMonth(origin.date) : effFrom;
        let effTo = to;
        if (isPaidOff && debtAsOf?.lastPayment) {
          const paidMonthEnd = endOfMonth(debtAsOf.lastPayment);
          if (paidMonthEnd < effTo && paidMonthEnd >= effFrom) effTo = paidMonthEnd;
        }
        const budget = activeInPeriod ? budgetAmountOver(budgets, key, effFrom, effTo) : budgetAmountOver(budgets, key, from, to);
        if (budget <= 0.005) continue;

        const rawContact = origin.contact?.trim() || 'Hutang';
        const dup = (contactCount.get(rawContact.toLowerCase()) ?? 0) > 1;
        const desc = origin.description?.trim();
        lines.push({
          ...baseOf(key, target, budget, actual, {
            label: dup && desc ? `${rawContact} — ${desc}` : rawContact,
            sublabel: dup && desc ? formatDate(origin.date) : desc || formatDate(origin.date),
            icon: 'handshake',
            color: 'var(--tone-payable)',
            sortCode: `9-${origin.date}-${origin.ref}`,
          }),
          kind: 'debt',
          debtId: origin.id,
          debt: debtAsOf,
          isCreditPurchase: origin.counter === 'category',
          isPaidOff,
          activeInPeriod,
        });
      } else {
        const budget = budgetAmountOver(budgets, key, from, to);
        if (budget <= 0.005) continue;
        const actual = sumDebtActual(b, txById, from, actualTo);
        lines.push({
          ...baseOf(key, target, budget, actual, {
            label: 'Semua pembayaran hutang',
            sublabel: 'Seluruh cicilan pokok & bunga bulanan',
            icon: 'handshake',
            color: 'var(--tone-payable)',
            sortCode: '9-0000',
          }),
          kind: 'debt',
          isCreditPurchase: false,
          isPaidOff: false,
          activeInPeriod: true,
        });
      }
      continue;
    }

    const a = bg.categoryId ? b.acc.get(bg.categoryId) : undefined;
    if (!a || a.type !== 'expense') continue;
    const budget = budgetAmountOver(budgets, key, from, to);
    if (budget <= 0.005) continue;
    const x = act.get(a.id);
    const actual = round2(x ? x.d - x.c : 0);
    lines.push({
      ...baseOf(key, target, budget, actual, { label: a.name, icon: a.icon, color: a.color, sortCode: a.code }),
      kind: 'expense',
      categoryId: a.id,
      account: a,
    });
  }

  const sorted = lines.sort((x, y) => y.used - x.used);
  if (!byRange) budgetVsActualCache.set(b, (byRange = new Map()));
  byRange.set(cacheKey, sorted);
  return sorted;
}

/** Ringkasan total anggaran tanpa hitung ganda antara agregat hutang & per-hutang, dan mengecualikan hutang lunas tak aktif. */
export function budgetSummary(lines: BudgetLine[]): BudgetSummary {
  const active = lines.filter((l) => l.kind === 'expense' || l.activeInPeriod);
  const exp = active.filter((l): l is ExpenseBudgetLine => l.kind === 'expense');
  const debts = active.filter((l): l is DebtBudgetLine => l.kind === 'debt');
  const agg = debts.find((l) => !l.debtId);
  const specifics = debts.filter((l) => !!l.debtId);
  const sum = <T,>(arr: T[], pick: (x: T) => number) => round2(arr.reduce((s, x) => s + pick(x), 0));

  const expenseBudget = sum(exp, (l) => l.budget);
  const expenseActual = sum(exp, (l) => l.actual);
  const specificBudget = sum(specifics, (l) => l.budget);
  const debtBudget = agg ? agg.budget : specificBudget;
  const debtActual = agg ? agg.actual : sum(specifics, (l) => l.actual);
  const totalBudget = round2(expenseBudget + debtBudget);
  const totalActual = round2(expenseActual + debtActual);

  return {
    expenseBudget,
    expenseActual,
    debtBudget,
    debtActual,
    totalBudget,
    totalActual,
    remaining: round2(totalBudget - totalActual),
    overCount: active.filter((l) => l.used > 1).length,
    activeCount: active.length,
    hasExpense: exp.length > 0,
    hasDebt: debts.length > 0,
    specificExceedsAggregate: !!agg && specificBudget - agg.budget > 0.005,
  };
}

/** Rata-rata realisasi 3 bulan kalender sebelum `month` (YYYY-MM), dibagi hanya dengan bulan aktif (> 0). */
export function budgetThreeMonthAverage(
  b: Books,
  target: BudgetTarget,
  month: string,
): { average: number; activeMonths: number } {
  let sum = 0;
  let activeMonths = 0;

  for (const offset of [-3, -2, -1]) {
    const mFrom = startOfMonth(addMonths(`${month}-01`, offset));
    const mTo = endOfMonth(mFrom);
    let val = 0;
    if (target.kind === 'expense') {
      const x = activity(b, mFrom, mTo).get(target.categoryId);
      val = round2(x ? x.d - x.c : 0);
    } else if (target.kind === 'income') {
      const x = activity(b, mFrom, mTo).get(target.categoryId);
      val = round2(x ? x.c - x.d : 0);
    } else if (target.kind === 'debt') {
      val = sumDebtActual(b, b.txById, mFrom, mTo, target.debtId);
    }
    if (val > 0.005) {
      sum += val;
      activeMonths++;
    }
  }

  return {
    average: activeMonths > 0 ? round2(sum / activeMonths) : 0,
    activeMonths,
  };
}

function expenseEntrySubtitle(b: Books, e: JournalEntry, tx: Transaction | undefined): string {
  if (!tx) return e.source === 'depreciation' ? 'Penyusutan otomatis' : e.source === 'disposal' ? 'Pelepasan aset tetap' : e.source === 'stock' ? 'Mutasi persediaan' : '';
  const wallet = tx.accountId ? b.acc.get(tx.accountId)?.name : undefined;
  if (tx.type === 'income') return wallet ? `Pengembalian dana · ${wallet}` : 'Pengembalian dana';
  if (tx.type === 'payable_new' && tx.counter === 'category') return `Pembelian kredit · ${tx.contact || 'Hutang'}`;
  if (tx.type === 'transfer') return wallet ? `Biaya transfer · ${wallet}` : 'Biaya transfer';
  if (tx.type === 'payable_pay') {
    const contact = tx.parentId ? b.txById.get(tx.parentId)?.contact : undefined;
    return `Bunga hutang${contact ? ` · ${contact}` : ''}`;
  }
  return tx.type === 'journal' ? 'Jurnal umum' : wallet ?? '';
}

/** Rincian entri penyusun realisasi anggaran dalam [from, actualTo] yang jumlahnya sama persis dengan `line.actual`. */
export function budgetBreakdown(b: Books, line: BudgetLine, from: string, actualTo: string): BudgetBreakdownItem[] {
  const items: BudgetBreakdownItem[] = [];
  const [start, end] = entryRange(b, from, actualTo);
  for (let i = start; i < end; i++) {
    const e = b.entries[i];
    const tx = e.txId ? b.txById.get(e.txId) : undefined;
    const base = { id: e.id, date: e.date, ref: e.ref, tx, source: e.source, sort: e.sort };

    if (line.kind === 'expense') {
      let impact = 0;
      for (const l of e.lines) if (l.accountId === line.categoryId) impact += l.debit - l.credit;
      impact = round2(impact);
      if (isZero(impact)) continue;
      items.push({
        ...base,
        title: e.description || line.label,
        subtitle: expenseEntrySubtitle(b, e, tx),
        amount: impact,
        isRefund: impact < 0,
      });
    } else {
      const contrib = debtPaymentEntryContribution(b, e, b.txById, line.debtId);
      if (!contrib) continue;
      const wallet =
        (tx?.accountId ? b.acc.get(tx.accountId)?.name : undefined) ??
        e.lines
          .map((l) => (l.credit > 0 ? b.acc.get(l.accountId) : undefined))
          .find((a) => a && WALLET_SUBTYPE_SET.has(a.subtype))?.name ??
        '';
      const parts = [
        ...(contrib.interest > 0 ? [`Pokok ${formatMoney(contrib.principal)} · Bunga ${formatMoney(contrib.interest)}`] : []),
        ...(wallet ? [wallet] : []),
      ];
      items.push({
        ...base,
        title: e.description || 'Pembayaran hutang',
        subtitle: parts.join(' · '),
        amount: contrib.amount,
        principal: contrib.principal,
        interest: contrib.interest,
      });
    }
  }
  return items.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : y.sort - x.sort));
}
