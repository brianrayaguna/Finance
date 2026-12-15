import { nextCode, SUBTYPE_META, SYSTEM_IDS } from './coa';
import { nextRef, refPrefix } from './engine';
import { budgetKind, budgetTargetKey } from './budgets';
import { journalAmount } from './normalize';
import { DEFAULT_LOCATION_ID } from './stock';
import type {
  Account,
  AppData,
  Budget,
  BudgetScopeOptions,
  BudgetTarget,
  FixedAsset,
  Goal,
  Profile,
  StockMove,
  Transaction,
  TxTemplate,
} from './types';
import { round2, todayISO, uid } from '../lib/format';

export type TxInput = Omit<Transaction, 'id' | 'ref' | 'createdAt' | 'updatedAt'> & { ref?: string };

/**
 * Nomor bukti berikutnya untuk awalan & bulan tertentu. Nomor yang pernah terbit tidak dipakai ulang,
 * walau transaksinya sudah dihapus (jejak audit): urutan dijaga lewat `profile.refSeq`.
 */
export function issueRef(d: AppData, prefix: string, date: string, existing: { ref: string }[] = d.transactions) {
  const head = `${prefix}/${date.slice(0, 4)}/${date.slice(5, 7)}`;
  const fromList = Number(nextRef(existing, prefix, date).slice(head.length + 1));
  const n = Math.max(fromList, (d.profile.refSeq?.[head] ?? 0) + 1);
  return { ref: `${head}/${String(n).padStart(4, '0')}`, head, n };
}

export const withSeq = (p: Profile, head: string, n: number): Profile => ({
  ...p,
  refSeq: { ...p.refSeq, [head]: Math.max(p.refSeq?.[head] ?? 0, n) },
});

export function resolveRef(
  s: AppData,
  prefix: string,
  date: string,
  existing: { ref: string }[] = s.transactions,
  customRef?: string,
): { ref: string; profile: Profile } {
  if (customRef) return { ref: customRef, profile: s.profile };
  const issued = issueRef(s, prefix, date, existing);
  return { ref: issued.ref, profile: withSeq(s.profile, issued.head, issued.n) };
}

export const mapById = <T extends { id: string }>(list: T[], id: string, fn: (item: T) => T): T[] =>
  list.map((x) => (x.id === id ? fn(x) : x));

function cleanTx(tx: Transaction): Transaction {
  const t = { ...tx, amount: round2(Math.abs(tx.amount || 0)) };
  if (t.fee) t.fee = round2(Math.abs(t.fee));
  if (t.interest) t.interest = round2(Math.abs(t.interest));
  if (t.type === 'opening') t.amount = round2(tx.amount || 0);
  if (t.type === 'journal') t.amount = journalAmount(t.lines);
  (Object.keys(t) as (keyof Transaction)[]).forEach((k) => {
    if (t[k] === undefined || (k !== 'description' && t[k] === '')) delete t[k];
  });
  return t;
}

/* ───────── Transaksi ───────── */

export function addTxTo(s: AppData, input: TxInput): { data: AppData; tx: Transaction } {
  const now = Date.now();
  const { ref, profile } = resolveRef(s, refPrefix(input), input.date, s.transactions, input.ref);
  const tx = cleanTx({ ...input, id: uid('tx'), ref, createdAt: now, updatedAt: now });
  return { tx, data: { ...s, profile, transactions: [...s.transactions, tx] } };
}

export function updateTxIn(s: AppData, id: string, patch: Partial<Transaction>): AppData {
  let profile = s.profile;
  let updated: Transaction | undefined;
  const transactions = mapById(s.transactions, id, (t) => {
    const merged: Transaction = { ...t, ...patch, updatedAt: Date.now() };
    const nextPre = refPrefix(merged);
    if (patch.ref === undefined && refPrefix(t) !== nextPre) {
      const next = resolveRef({ ...s, profile }, nextPre, merged.date, s.transactions.filter((x) => x.id !== id));
      merged.ref = next.ref;
      profile = next.profile;
    }
    updated = cleanTx(merged);
    return updated;
  });
  let stockMoves = s.stockMoves;
  if (updated && stockMoves.some((m) => m.saleTxId === id)) {
    const nextTx = updated;
    stockMoves =
      nextTx.type === 'income'
        ? stockMoves.map((m) => (m.saleTxId === id ? { ...m, date: nextTx.date, note: `Penjualan ${nextTx.ref}` } : m))
        : stockMoves.filter((m) => m.saleTxId !== id);
  }
  return { ...s, profile, transactions, stockMoves };
}

/** Menghapus transaksi beserta turunannya (pembayaran hutang/piutang), anggaran hutang, dan mutasi stok terikat penjualan/hutang. */
export function deleteTxsFrom(s: AppData, ids: string[]): AppData {
  const all = new Set(ids);
  for (const t of s.transactions) if (t.parentId && all.has(t.parentId)) all.add(t.id);
  return {
    ...s,
    transactions: s.transactions.filter((t) => !all.has(t.id)),
    budgets: s.budgets.filter((b) => !(budgetKind(b) === 'debt' && b.debtId && all.has(b.debtId))),
    stockMoves: s.stockMoves.filter((m) => (!m.saleTxId || !all.has(m.saleTxId)) && (!m.payableTxId || !all.has(m.payableTxId))),
  };
}

/** Pemasukan + keluar stok (HPP) dalam satu transisi atomik. */
export function addIncomeWithStockTo(
  s: AppData,
  input: TxInput,
  stock: { itemId: string; qty: number; locationId?: string },
): { data: AppData; tx: Transaction; move: StockMove } {
  const added = addTxTo(s, input);
  const { tx } = added;
  const { ref, profile } = resolveRef(added.data, 'STK', input.date, added.data.stockMoves);
  const move: StockMove = {
    id: uid('smv'),
    date: input.date,
    type: 'out',
    itemId: stock.itemId,
    locationId: stock.locationId || DEFAULT_LOCATION_ID,
    qty: round2(Math.abs(stock.qty)),
    funding: 'none',
    ref,
    saleTxId: tx.id,
    note: `Penjualan ${tx.ref}`,
    createdAt: tx.createdAt + 1,
  };
  return { tx, move, data: { ...added.data, profile, stockMoves: [...added.data.stockMoves, move] } };
}

export function childCountIn(d: AppData, ids: string[]): number {
  const set = new Set(ids);
  return d.transactions.filter((t) => t.parentId && set.has(t.parentId) && !set.has(t.id)).length;
}

export function canDuplicateTransaction(t: Pick<Transaction, 'type'>): boolean {
  return t.type !== 'opening' && t.type !== 'payable_pay' && t.type !== 'receivable_collect' && t.type !== 'receivable_writeoff';
}

/* ───────── Akun & dompet ───────── */

function patchAccountRecord(a: Account, patch: Partial<Account>): Account {
  const lockedType = a.system || SYSTEM_IDS.has(a.id);
  const validSub = !lockedType && typeof patch.subtype === 'string' && Object.hasOwn(SUBTYPE_META, patch.subtype);
  const subtype = validSub ? patch.subtype! : a.subtype;
  const type = lockedType ? a.type : SUBTYPE_META[subtype].type;
  return { ...a, ...patch, subtype, type, system: a.system };
}

export function addAccountTo(s: AppData, input: Omit<Account, 'id' | 'code' | 'createdAt'> & { code?: string }): { data: AppData; account: Account } {
  const account: Account = {
    ...input,
    id: uid('acc'),
    code: input.code?.trim() || nextCode(s.accounts, input.subtype),
    createdAt: Date.now(),
  };
  return { account, data: { ...s, accounts: [...s.accounts, account] } };
}

export function updateAccountIn(s: AppData, id: string, patch: Partial<Account>): AppData {
  return { ...s, accounts: mapById(s.accounts, id, (a) => patchAccountRecord(a, patch)) };
}

export function accountUsageIn(d: AppData, id: string): number {
  let n = 0;
  for (const t of d.transactions) {
    if (t.type === 'opening' && t.accountId === id) continue;
    if (t.accountId === id || t.toAccountId === id || t.categoryId === id || t.debtAccountId === id) n++;
    else if (t.lines?.some((l) => l.accountId === id)) n++;
  }
  for (const a of d.assets) if (a.accountId === id || a.paidFromAccountId === id || a.disposal?.accountId === id) n++;
  if (d.budgets.some((b) => budgetKind(b) === 'expense' && b.categoryId === id)) n++;
  for (const it of d.stockItems) {
    if (it.inventoryAccountId === id || it.cogsAccountId === id || it.revenueAccountId === id) n++;
  }
  for (const m of d.stockMoves) {
    if (m.walletAccountId === id || m.payableAccountId === id) n++;
  }
  return n;
}

export function deleteAccountFrom(s: AppData, id: string): AppData | null {
  const acc = s.accounts.find((a) => a.id === id);
  if (!acc || acc.system || SYSTEM_IDS.has(id) || accountUsageIn(s, id) > 0) return null;
  return {
    ...s,
    accounts: s.accounts.filter((a) => a.id !== id),
    transactions: s.transactions.filter((t) => !(t.type === 'opening' && t.accountId === id)),
    budgets: s.budgets.filter((b) => !(budgetKind(b) === 'expense' && b.categoryId === id)),
    goals: s.goals.map((g) => (g.accountIds.includes(id) ? { ...g, accountIds: g.accountIds.filter((x) => x !== id) } : g)),
    templates: s.templates.filter((t) => t.accountId !== id && t.toAccountId !== id && t.categoryId !== id),
  };
}

function appendOpeningTx(
  s: AppData,
  profile: Profile,
  accountId: string,
  amount: number,
  date: string,
  now = Date.now(),
): { profile: Profile; tx: Transaction } {
  const next = resolveRef({ ...s, profile }, 'SA', date);
  return {
    profile: next.profile,
    tx: { id: uid('tx'), type: 'opening', date, amount: round2(amount), accountId, description: '', ref: next.ref, createdAt: now, updatedAt: now },
  };
}

export function updateWalletIn(s: AppData, id: string, patch: Partial<Account>, opening: { amount: number; date: string }): AppData {
  let profile = s.profile;
  const accounts = mapById(s.accounts, id, (a) => patchAccountRecord(a, patch));
  const amount = round2(opening.amount || 0);
  const isOpening = (t: Transaction) => t.type === 'opening' && t.accountId === id;
  const openings = s.transactions.filter(isOpening);
  const existing = openings[0];
  let transactions = s.transactions;
  if (existing) {
    if (!amount) {
      transactions = transactions.filter((t) => !isOpening(t));
    } else if (existing.amount !== amount || existing.date !== opening.date || openings.length > 1) {
      transactions = transactions
        .filter((t) => !(isOpening(t) && t.id !== existing.id))
        .map((t) => (t.id === existing.id ? { ...t, amount, date: opening.date, updatedAt: Date.now() } : t));
    }
  } else if (amount) {
    const added = appendOpeningTx(s, profile, id, amount, opening.date);
    profile = added.profile;
    transactions = [...transactions, added.tx];
  }
  return { ...s, profile, accounts, transactions };
}

export function createWalletIn(
  s: AppData,
  input: Omit<Account, 'id' | 'code' | 'createdAt' | 'type'> & { opening?: number; openingDate?: string },
): { data: AppData; account: Account } {
  const { opening, openingDate, ...rest } = input;
  const now = Date.now();
  const account: Account = {
    ...rest,
    type: SUBTYPE_META[rest.subtype].type,
    id: uid('acc'),
    code: nextCode(s.accounts, rest.subtype),
    createdAt: now,
  };
  let profile = s.profile;
  const txs: Transaction[] = [];
  if (opening) {
    const added = appendOpeningTx(s, profile, account.id, opening, openingDate || todayISO(), now);
    profile = added.profile;
    txs.push(added.tx);
  }
  return { account, data: { ...s, profile, accounts: [...s.accounts, account], transactions: [...s.transactions, ...txs] } };
}

/* ───────── Anggaran ───────── */

function newBudget(spec: BudgetTarget, amount: number, scope: { from: string } | { month: string } | Record<string, never> = {}): Budget {
  const base: Omit<Budget, 'id' | 'amount' | 'createdAt'> =
    spec.kind === 'debt' ? (spec.debtId ? { kind: 'debt', debtId: spec.debtId } : { kind: 'debt' }) : { categoryId: spec.categoryId };
  return { id: uid('bg'), ...base, ...scope, amount, createdAt: Date.now() };
}

function putBudget(list: Budget[], match: (b: Budget) => boolean, make: () => Budget, amount: number): Budget[] {
  let placed = false;
  const out = list.map((b) => {
    if (placed || !match(b)) return b;
    placed = true;
    return { ...b, amount };
  });
  return placed ? out : [...out, make()];
}

function applyScopedBudget(
  budgets: Budget[],
  mine: (b: Budget) => boolean,
  spec: BudgetTarget,
  amount: number,
  { month, scope }: BudgetScopeOptions,
  dropFutureMonths: boolean,
): Budget[] {
  if (scope === 'only') return putBudget(budgets, (b) => mine(b) && b.month === month, () => newBudget(spec, amount, { month }), amount);
  const rest = budgets.filter(
    (b) => !mine(b) || !((b.from && b.from > month) || (dropFutureMonths ? b.month && b.month >= month : b.month === month)),
  );
  return putBudget(rest, (b) => mine(b) && b.from === month, () => newBudget(spec, amount, { from: month }), amount);
}

export function upsertBudgetIn(s: AppData, target: string | BudgetTarget, amount: number, opts?: BudgetScopeOptions): AppData {
  const spec: BudgetTarget = typeof target === 'string' ? { kind: 'expense', categoryId: target } : target;
  const key = budgetTargetKey(spec);
  const amt = round2(amount);
  if (!Number.isFinite(amt) || (!opts && !(amt > 0)) || (opts && amt < 0)) return s;
  const mine = (b: Budget) => budgetTargetKey(b) === key;
  const budgets = opts
    ? applyScopedBudget(s.budgets, mine, spec, amt, opts, false)
    : putBudget(s.budgets.filter((b) => !mine(b) || (!b.from && !b.month)), mine, () => newBudget(spec, amt), amt);
  return { ...s, budgets };
}

export function deleteBudgetFrom(s: AppData, target: BudgetTarget, opts?: BudgetScopeOptions): AppData {
  const key = budgetTargetKey(target);
  const mine = (b: Budget) => budgetTargetKey(b) === key;
  if (!opts) return { ...s, budgets: s.budgets.filter((b) => !mine(b)) };
  let next = applyScopedBudget(s.budgets, mine, target, 0, opts, true);
  if (!next.some((b) => mine(b) && b.amount > 0)) next = next.filter((b) => !mine(b));
  return { ...s, budgets: next };
}

/* ───────── Aset tetap, target tabungan, favorit ───────── */

export function addAssetTo(s: AppData, input: Omit<FixedAsset, 'id' | 'ref' | 'createdAt'>): { data: AppData; asset: FixedAsset } {
  const { ref, profile } = resolveRef(s, 'AST', input.acquisitionDate, s.assets);
  const asset: FixedAsset = {
    ...input,
    name: input.name.trim() || input.name,
    cost: round2(Math.abs(input.cost)),
    residualValue: round2(Math.max(0, input.residualValue)),
    usefulLifeMonths: Math.max(1, Math.round(input.usefulLifeMonths)),
    id: uid('ast'),
    ref,
    createdAt: Date.now(),
  };
  return { asset, data: { ...s, profile, assets: [...s.assets, asset] } };
}

export function updateAssetIn(s: AppData, id: string, patch: Partial<FixedAsset>): AppData {
  return {
    ...s,
    assets: mapById(s.assets, id, (a) => {
      const next: FixedAsset = { ...a, ...patch };
      if (patch.name !== undefined) next.name = patch.name.trim() || a.name;
      if (patch.cost !== undefined && Number.isFinite(patch.cost)) next.cost = round2(Math.abs(patch.cost));
      if (patch.residualValue !== undefined && Number.isFinite(patch.residualValue)) next.residualValue = round2(Math.max(0, patch.residualValue));
      if (patch.usefulLifeMonths !== undefined && Number.isFinite(patch.usefulLifeMonths)) next.usefulLifeMonths = Math.max(1, Math.round(patch.usefulLifeMonths));
      if ('disposal' in patch && patch.disposal) {
        const proceeds = Number.isFinite(patch.disposal.proceeds) ? round2(Math.max(0, patch.disposal.proceeds)) : 0;
        next.disposal = { ...patch.disposal, proceeds };
      }
      return next;
    }),
  };
}

export function deleteAssetFrom(s: AppData, id: string): AppData {
  return { ...s, assets: s.assets.filter((a) => a.id !== id) };
}

export function addGoalTo(s: AppData, input: Omit<Goal, 'id' | 'createdAt'>): AppData | null {
  const name = input.name.trim() || 'Target tabungan';
  const target = Number.isFinite(input.target) && input.target > 0 ? round2(input.target) : 0;
  if (!(target > 0)) return null;
  const goal: Goal = { ...input, name, target, id: uid('goal'), createdAt: Date.now() };
  return { ...s, goals: [...s.goals, goal] };
}

export function updateGoalIn(s: AppData, id: string, patch: Partial<Goal>): AppData {
  return {
    ...s,
    goals: mapById(s.goals, id, (g) => {
      const name = patch.name !== undefined ? patch.name.trim() || g.name : g.name;
      const rawTarget = patch.target !== undefined ? patch.target : g.target;
      const target = Number.isFinite(rawTarget) && rawTarget > 0 ? round2(rawTarget) : g.target;
      return { ...g, ...patch, name, target };
    }),
  };
}

export function deleteGoalFrom(s: AppData, id: string): AppData {
  return { ...s, goals: s.goals.filter((g) => g.id !== id) };
}

export function addTemplateTo(s: AppData, input: Omit<TxTemplate, 'id' | 'createdAt'>): { data: AppData; template: TxTemplate } {
  const template: TxTemplate = { ...input, id: uid('tpl'), createdAt: Date.now() };
  if (template.amount !== undefined && !(template.amount > 0)) delete template.amount;
  else if (template.amount) template.amount = round2(template.amount);
  return { template, data: { ...s, templates: [...s.templates, template] } };
}

export function deleteTemplateFrom(s: AppData, id: string): AppData {
  return { ...s, templates: s.templates.filter((t) => t.id !== id) };
}

export function updateProfileIn(s: AppData, patch: Partial<Profile>): AppData {
  return { ...s, profile: { ...s.profile, ...patch } };
}
