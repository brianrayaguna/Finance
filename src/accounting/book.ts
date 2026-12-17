import { nextCode, SUBTYPE_META, SYS, SYSTEM_IDS } from './coa';
import { nextRef, refPrefix } from './engine';
import { budgetKind, budgetTargetKey } from './budgets';
import { advanceRecurringDate, applyRulePatch, matchTxRule, merchantKey, txMerchant } from './consumer';
import { isLocked } from './lock';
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
  RecurringItem,
  StockMove,
  Transaction,
  TxRule,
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
  let base: Omit<Budget, 'id' | 'amount' | 'createdAt'>;
  if (spec.kind === 'debt') base = spec.debtId ? { kind: 'debt', debtId: spec.debtId } : { kind: 'debt' };
  else if (spec.kind === 'income') base = { kind: 'income', categoryId: spec.categoryId };
  else if (spec.kind === 'goal') base = { kind: 'goal', goalId: spec.goalId };
  else if (spec.kind === 'group') base = { kind: 'group', group: spec.group };
  else base = { categoryId: spec.categoryId };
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

/* ───────── Mutasi Konsumen Monarch (Pisah, Aturan, Merchant, Rutin, Rollover, Rekonsiliasi) ───────── */

export interface SplitPartInput {
  amount: number;
  categoryId: string;
  merchant?: string;
  description?: string;
  note?: string;
  tags?: string[];
  goalId?: string;
  needsReview?: boolean;
  hidden?: boolean;
}

export function splitTransactionIn(
  s: AppData,
  txId: string,
  parts: SplitPartInput[],
): { data: AppData; created: Transaction[] } | null {
  const orig = s.transactions.find((t) => t.id === txId);
  if (!orig || (orig.type !== 'income' && orig.type !== 'expense')) return null;
  if (isLocked(orig.date, s.profile.lockDate)) return null;
  if (parts.length < 2) return null;
  const total = round2(parts.reduce((acc, p) => acc + round2(Math.abs(p.amount || 0)), 0));
  if (Math.abs(total - orig.amount) > 0.005) return null;
  if (parts.some((p) => !(p.amount > 0) || !p.categoryId)) return null;

  const splitGroupId = orig.splitGroupId || uid('spl');
  let profile = s.profile;
  const remainingTxs = s.transactions.filter((t) => t.id !== txId);
  const created: Transaction[] = [];
  const now = Date.now();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = resolveRef({ ...s, profile }, refPrefix(orig), orig.date, [...remainingTxs, ...created]);
    profile = next.profile;
    const merchant = p.merchant?.trim() || orig.merchant || orig.description;
    const tx = cleanTx({
      id: uid('tx'),
      type: orig.type,
      date: orig.date,
      time: orig.time,
      amount: round2(Math.abs(p.amount)),
      accountId: orig.accountId,
      categoryId: p.categoryId,
      merchant,
      description: p.description?.trim() || merchant || orig.description,
      note: p.note?.trim() || undefined,
      tags: p.tags?.length ? [...new Set(p.tags)] : undefined,
      goalId: p.goalId || undefined,
      needsReview: p.needsReview ? true : undefined,
      hidden: p.hidden ? true : undefined,
      splitGroupId,
      recurringId: orig.recurringId,
      ref: next.ref,
      createdAt: now + i,
      updatedAt: now + i,
    });
    created.push(tx);
  }

  return {
    created,
    data: { ...s, profile, transactions: [...remainingTxs, ...created] },
  };
}

export function batchUpdateTxsIn(
  s: AppData,
  ids: string[],
  patch: Partial<Transaction> & { addTags?: string[] },
): { data: AppData; updatedCount: number; skippedLockedCount: number } {
  const idSet = new Set(ids);
  const lockDate = s.profile.lockDate;
  let updatedCount = 0;
  let skippedLockedCount = 0;
  const now = Date.now();
  const { addTags, ...direct } = patch;
  const transactions = s.transactions.map((t) => {
    if (!idSet.has(t.id)) return t;
    if (isLocked(t.date, lockDate)) {
      skippedLockedCount++;
      return t;
    }
    updatedCount++;
    const nextTags = addTags?.length ? [...new Set([...(t.tags ?? []), ...addTags])] : direct.tags ?? t.tags;
    return cleanTx({ ...t, ...direct, tags: nextTags, updatedAt: now });
  });
  return { data: updatedCount ? { ...s, transactions } : s, updatedCount, skippedLockedCount };
}

export function upsertRuleIn(
  s: AppData,
  input: Omit<TxRule, 'id' | 'createdAt'> & { id?: string },
): { data: AppData; rule: TxRule } {
  const rules = s.rules ?? [];
  if (input.id && rules.some((r) => r.id === input.id)) {
    let saved!: TxRule;
    const next = rules.map((r) => {
      if (r.id !== input.id) return r;
      saved = { ...r, ...input, id: r.id, createdAt: r.createdAt };
      return saved;
    });
    return { rule: saved, data: { ...s, rules: next } };
  }
  const rule: TxRule = { ...input, id: uid('rl'), createdAt: Date.now() };
  return { rule, data: { ...s, rules: [...rules, rule] } };
}

export function deleteRuleFrom(s: AppData, id: string): AppData {
  return { ...s, rules: (s.rules ?? []).filter((r) => r.id !== id) };
}

export function applyRuleToExistingIn(
  s: AppData,
  rule: Pick<TxRule, 'active' | 'match' | 'action'>,
): { data: AppData; updatedCount: number; skippedLockedCount: number } {
  const lockDate = s.profile.lockDate;
  let updatedCount = 0;
  let skippedLockedCount = 0;
  const now = Date.now();
  const transactions = s.transactions.map((t) => {
    if (!matchTxRule(rule, t, { ignoreActive: true })) return t;
    if (isLocked(t.date, lockDate)) {
      skippedLockedCount++;
      return t;
    }
    const patch = applyRulePatch(t, rule);
    if (!Object.keys(patch).length) return t;
    updatedCount++;
    return cleanTx({ ...t, ...patch, updatedAt: now });
  });
  return { data: updatedCount ? { ...s, transactions } : s, updatedCount, skippedLockedCount };
}

export function renameMerchantIn(
  s: AppData,
  oldName: string,
  newName: string,
): { data: AppData; updatedCount: number; skippedLockedCount: number } {
  const cleanNew = newName.trim();
  const oldKey = merchantKey(oldName);
  if (!cleanNew || !oldKey || merchantKey(cleanNew) === oldKey) {
    return { data: s, updatedCount: 0, skippedLockedCount: 0 };
  }
  const lockDate = s.profile.lockDate;
  let updatedCount = 0;
  let skippedLockedCount = 0;
  const now = Date.now();
  const transactions = s.transactions.map((t) => {
    if (t.type !== 'income' && t.type !== 'expense') return t;
    if (merchantKey(txMerchant(t)) !== oldKey) return t;
    if (isLocked(t.date, lockDate)) {
      skippedLockedCount++;
      return t;
    }
    updatedCount++;
    const sameDesc = !t.description.trim() || merchantKey(t.description) === oldKey;
    return cleanTx({
      ...t,
      merchant: cleanNew,
      description: sameDesc ? cleanNew : t.description,
      updatedAt: now,
    });
  });
  return { data: updatedCount ? { ...s, transactions } : s, updatedCount, skippedLockedCount };
}

export function upsertRecurringIn(
  s: AppData,
  input: Omit<RecurringItem, 'id' | 'createdAt'> & { id?: string },
): { data: AppData; item: RecurringItem } {
  const list = s.recurring ?? [];
  const anchorDay = input.anchorDay ?? Number(input.nextDate.slice(8, 10));
  if (input.id && list.some((r) => r.id === input.id)) {
    let saved!: RecurringItem;
    const next = list.map((r) => {
      if (r.id !== input.id) return r;
      saved = { ...r, ...input, anchorDay, amount: round2(Math.abs(input.amount)), id: r.id, createdAt: r.createdAt };
      return saved;
    });
    return { item: saved, data: { ...s, recurring: next } };
  }
  const item: RecurringItem = {
    ...input,
    anchorDay,
    amount: round2(Math.abs(input.amount)),
    id: uid('rec'),
    createdAt: Date.now(),
  };
  return { item, data: { ...s, recurring: [...list, item] } };
}

export function deleteRecurringFrom(s: AppData, id: string): AppData {
  return { ...s, recurring: (s.recurring ?? []).filter((r) => r.id !== id) };
}

export function recordRecurringOccurrenceIn(
  s: AppData,
  itemId: string,
  opts: { date?: string; amount?: number; accountId?: string; categoryId?: string } = {},
): { data: AppData; tx: Transaction } | null {
  const item = (s.recurring ?? []).find((r) => r.id === itemId);
  if (!item) return null;
  const date = opts.date || item.nextDate || todayISO();
  const amount = round2(Math.abs(opts.amount ?? item.amount));
  const accountId = opts.accountId || item.accountId || SYS.cash;
  const categoryId =
    opts.categoryId ||
    item.categoryId ||
    (item.type === 'income' ? SYS.otherIncome : SYS.otherExpense);
  const added = addTxTo(s, {
    type: item.type,
    date,
    amount,
    accountId,
    categoryId,
    merchant: item.merchant || item.name,
    description: item.name,
    recurringId: item.id,
  });
  const shouldAdvance = date >= item.nextDate;
  const nextDate = shouldAdvance ? advanceRecurringDate(date, item.frequency, item.anchorDay) : item.nextDate;
  const recurring = (added.data.recurring ?? []).map((r) =>
    r.id === item.id
      ? {
          ...r,
          nextDate,
          skippedDates: r.skippedDates?.filter((d) => d !== date),
        }
      : r,
  );
  return { tx: added.tx, data: { ...added.data, recurring } };
}

export function skipRecurringOccurrenceIn(s: AppData, itemId: string, date: string): AppData {
  const recurring = (s.recurring ?? []).map((r) => {
    if (r.id !== itemId) return r;
    const skipped = [...new Set([...(r.skippedDates ?? []), date])];
    const nextDate = date === r.nextDate ? advanceRecurringDate(date, r.frequency, r.anchorDay) : r.nextDate;
    return { ...r, nextDate, skippedDates: skipped };
  });
  return { ...s, recurring };
}

export function setBudgetRolloverIn(s: AppData, target: BudgetTarget, rollover: boolean, rolloverFrom?: string): AppData {
  const key = budgetTargetKey(target);
  const budgets = s.budgets.map((b) => {
    if (budgetTargetKey(b) !== key) return b;
    const copy: Budget = { ...b };
    if (rollover) {
      copy.rollover = true;
      if (rolloverFrom) copy.rolloverFrom = rolloverFrom;
    } else {
      delete copy.rollover;
      delete copy.rolloverFrom;
    }
    return copy;
  });
  return { ...s, budgets };
}

export function adjustAccountBalanceHiddenIn(
  s: AppData,
  accountId: string,
  targetBalance: number,
  currentBalance: number,
  date = todayISO(),
): { data: AppData; tx?: Transaction } {
  const acc = s.accounts.find((a) => a.id === accountId);
  const diff = round2(targetBalance - currentBalance);
  if (!acc || Math.abs(diff) < 0.005) return { data: s };
  // Aset naik = income; aset turun = expense. Liabilitas naik (utang bertambah) = expense; turun = income.
  const isIncome = acc.type === 'asset' ? diff > 0 : diff < 0;
  const added = addTxTo(s, {
    type: isIncome ? 'income' : 'expense',
    date,
    amount: Math.abs(diff),
    accountId: acc.id,
    categoryId: isIncome ? SYS.otherIncome : SYS.otherExpense,
    merchant: 'Penyesuaian saldo',
    description: `Penyesuaian saldo ${acc.name}`,
    hidden: true,
    adjusting: true,
  });
  return { data: added.data, tx: added.tx };
}

export function reorderAccountsIn(s: AppData, orderedIds: string[]): AppData {
  const indexMap = new Map(orderedIds.map((id, idx) => [id, idx]));
  return {
    ...s,
    accounts: s.accounts.map((a) => (indexMap.has(a.id) ? { ...a, sortOrder: indexMap.get(a.id)! } : a)),
  };
}
