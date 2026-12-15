import { defaultAccounts, nextCode, SUBTYPE_META, SYS, SYSTEM_IDS } from './coa';
import { refPrefix, TX_META } from './engine';
import { budgetKind, budgetTargetKey } from './budgets';
import { DEFAULT_LOCATION_ID, defaultLocations } from './stock';
import type {
  Account,
  AccountSubtype,
  AppData,
  Budget,
  FixedAsset,
  Goal,
  Profile,
  PurchaseOrder,
  StockBatch,
  StockCategory,
  StockItem,
  StockLocation,
  StockMove,
  Transaction,
  TxTemplate,
} from './types';
import { normalizeTime, round2, uid } from '../lib/format';
import { remapColor, remapIcon } from '../lib/icons';

/** Bulan YYYY-MM yang sah, atau undefined. */
const yearMonth = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : undefined;

/** Cakupan bulan sebuah catatan anggaran; `month` diutamakan bila keduanya terisi. */
export function budgetMonthScope(b: Pick<Budget, 'from' | 'month'>): { month: string } | { from: string } | Record<string, never> {
  const month = yearMonth(b.month);
  if (month) return { month };
  const from = yearMonth(b.from);
  return from ? { from } : {};
}

const STOCK_MOVE_PREFIX: Record<StockMove['type'], string> = { in: 'STM', out: 'STK', adjust: 'STO', transfer: 'STT' };
export const stockMovePrefix = (type: StockMove['type']): string =>
  Object.hasOwn(STOCK_MOVE_PREFIX, type) ? STOCK_MOVE_PREFIX[type] : 'ST';

/** Nominal jurnal manual = total debit barisnya (selalu diturunkan, tidak pernah diisi tangan). */
export function journalAmount(lines: Transaction['lines']): number {
  return round2((lines ?? []).reduce((s, l) => s + Math.abs(l.debit || 0), 0));
}

const FALLBACK_SUBTYPE: Record<string, AccountSubtype> = {
  liability: 'other_current_liability',
  equity: 'capital',
  revenue: 'other_revenue',
  expense: 'other_expense',
};
const fallbackSubtype = (type: unknown): AccountSubtype =>
  typeof type === 'string' && Object.hasOwn(FALLBACK_SUBTYPE, type) ? FALLBACK_SUBTYPE[type] : 'other_current_asset';

const MOVE_TYPES = new Set<string>(['in', 'out', 'adjust', 'transfer']);
const FUNDINGS = new Set<string>(['wallet', 'payable', 'opening', 'none']);
const PO_STATUS = new Set<string>(['draft', 'ordered', 'partial', 'received', 'cancelled']);

export function emptyData(): AppData {
  return {
    version: 1,
    profile: { name: '', entityName: '', fiscalYearStartMonth: 1, onboarded: false, createdAt: Date.now() },
    accounts: defaultAccounts(),
    transactions: [],
    budgets: [],
    assets: [],
    goals: [],
    templates: [],
    stockCategories: [],
    stockItems: [],
    stockLocations: defaultLocations(),
    stockMoves: [],
    stockBatches: [],
    purchaseOrders: [],
  };
}

/**
 * Menyelaraskan data tersimpan/cadangan dengan bentuk yang berlaku:
 * akun sistem yang hilang ditambahkan, warna & ikon bawaan dipetakan ke palet kategori.
 */
export function normalizeData(input: AppData): AppData {
  const base = emptyData();
  const d = (input ?? {}) as Partial<AppData>;
  const now = Date.now();
  const list = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]).filter((v) => !!v && typeof v === 'object') : []);
  const num = (x: unknown, fallback = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
  const abs2 = (x: unknown) => round2(Math.abs(num(x)));
  const pos2 = (x: unknown) => round2(Math.max(0, num(x)));
  const posOpt = (x: unknown) => {
    if (x === undefined) return undefined;
    const v = pos2(x);
    return v > 0 ? v : undefined;
  };
  const optStr = (x: unknown) => (typeof x === 'string' ? x : undefined);
  const nonEmpty = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
  const trimOpt = (x: unknown) => String(x ?? '').trim() || undefined;
  const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const uniqBy = <T,>(arr: T[], key: (t: T) => string, keep: 'first' | 'last' = 'first') => {
    const m = new Map<string, T>();
    for (const t of arr) if (keep === 'last' || !m.has(key(t))) m.set(key(t), t);
    return [...m.values()];
  };
  const entities = <T extends { id: string }>(raw: unknown, pred?: (x: T) => unknown) =>
    uniqBy(list<T>(raw).filter((x) => typeof x.id === 'string' && !!x.id && (!pred || pred(x))), (x) => x.id);
  const fillRefs = <T extends { ref: string }>(items: T[], prefix: (x: T) => string, date: (x: T) => string) => {
    const maxByHead = new Map<string, number>();
    for (const x of items) {
      if (!x.ref) continue;
      const slash = x.ref.lastIndexOf('/');
      if (slash < 0) continue;
      const head = x.ref.slice(0, slash + 1);
      const n = Number(x.ref.slice(slash + 1));
      if (Number.isFinite(n) && n > (maxByHead.get(head) ?? 0)) maxByHead.set(head, n);
    }
    for (const x of items) {
      if (x.ref) continue;
      const d = date(x);
      const head = `${prefix(x)}/${d.slice(0, 4)}/${d.slice(5, 7)}/`;
      const n = (maxByHead.get(head) ?? 0) + 1;
      maxByHead.set(head, n);
      x.ref = head + String(n).padStart(4, '0');
    }
  };

  const defaults = defaultAccounts();
  const seeds = new Map(defaults.map((a) => [a.id, a]));

  const accounts: Account[] = entities<Account>(d.accounts).map((a) => {
    const seed = seeds.get(a.id);
    const subtype = typeof a.subtype === 'string' && Object.hasOwn(SUBTYPE_META, a.subtype) ? a.subtype : seed?.subtype ?? fallbackSubtype(a.type);
    return {
      ...a,
      subtype,
      type: SUBTYPE_META[subtype].type,
      name: trimOpt(a.name) || seed?.name || 'Akun tanpa nama',
      code: trimOpt(a.code) || seed?.code || '',
      system: SYSTEM_IDS.has(a.id) || !!a.system,
      color: remapColor(a.color) || a.color || '#78736A',
      icon: remapIcon(a.icon) || a.icon || 'tag',
      createdAt: num(a.createdAt, now),
    };
  });
  const have = new Set(accounts.map((a) => a.id));
  for (const a of defaults) if (a.system && !have.has(a.id)) accounts.push(a);
  for (const a of accounts) if (!a.code) a.code = nextCode(accounts, a.subtype);

  const transactions: Transaction[] = entities<Transaction>(d.transactions, (t) => typeof t.type === 'string' && Object.hasOwn(TX_META, t.type) && isDate(t.date)).map((t) => {
    const createdAt = num(t.createdAt, now);
    const x: Transaction = {
      ...t,
      amount: t.type === 'opening' ? round2(num(t.amount)) : abs2(t.amount),
      description: typeof t.description === 'string' ? t.description : '',
      ref: nonEmpty(t.ref) ?? '',
      createdAt,
      updatedAt: num(t.updatedAt, createdAt),
    };
    if (t.fee !== undefined) x.fee = abs2(t.fee);
    if (t.interest !== undefined) x.interest = abs2(t.interest);
    if (t.dueDate !== undefined && !isDate(t.dueDate)) delete x.dueDate;
    if (t.time !== undefined) {
      const time = normalizeTime(t.time);
      if (time) x.time = time;
      else delete x.time;
    }
    if (t.tags !== undefined) {
      const tags = Array.isArray(t.tags) ? t.tags.filter((g): g is string => typeof g === 'string' && g.trim().length > 0) : [];
      if (tags.length) x.tags = tags;
      else delete x.tags;
    }
    if (Array.isArray(t.lines))
      x.lines = t.lines
        .filter((l) => l && typeof l.accountId === 'string')
        .map((l) => ({ ...l, debit: abs2(l.debit), credit: abs2(l.credit) }));
    if (x.type === 'journal') x.amount = journalAmount(x.lines);
    return x;
  });
  fillRefs(transactions, refPrefix, (t) => t.date);

  const budgets: Budget[] = uniqBy(
    list<Budget>(d.budgets).filter((b) => {
      if (b.month !== undefined && !yearMonth(b.month)) return false;
      if (b.from !== undefined && !yearMonth(b.from) && !yearMonth(b.month)) return false;
      const amount = num(b.amount);
      const scope = budgetMonthScope(b);
      if (!(amount > 0) && !(('month' in scope || 'from' in scope) && amount === 0)) return false;
      if (budgetKind(b) === 'debt') return b.debtId === undefined || typeof b.debtId === 'string';
      return typeof b.categoryId === 'string' && b.categoryId.trim().length > 0;
    }),
    (b) => {
      const scope = budgetMonthScope(b);
      return `${budgetTargetKey(b)}@${'month' in scope ? `m${scope.month}` : 'from' in scope ? `f${scope.from}` : ''}`;
    },
    'last',
  ).map((b) => {
    const id = b.id || uid('bg');
    const amount = round2(num(b.amount));
    const createdAt = num(b.createdAt, now);
    const scope = budgetMonthScope(b);
    if (budgetKind(b) === 'debt') {
      const debtId = typeof b.debtId === 'string' && b.debtId.trim() ? b.debtId.trim() : undefined;
      return debtId ? { id, kind: 'debt', debtId, ...scope, amount, createdAt } : { id, kind: 'debt', ...scope, amount, createdAt };
    }
    return { id, categoryId: b.categoryId!.trim(), ...scope, amount, createdAt };
  });

  const assets: FixedAsset[] = entities<FixedAsset>(d.assets, (a) => isDate(a.acquisitionDate) && typeof a.accountId === 'string').map((a) => ({
    ...a,
    name: trimOpt(a.name) || 'Aset',
    cost: abs2(a.cost),
    residualValue: abs2(a.residualValue),
    usefulLifeMonths: Math.max(1, Math.round(num(a.usefulLifeMonths, 12))),
    method: a.method === 'declining_balance' ? 'declining_balance' : 'straight_line',
    depreciable: a.depreciable === false ? false : undefined,
    funding: a.funding === 'opening' ? 'opening' : 'wallet',
    ref: nonEmpty(a.ref) ?? '',
    createdAt: num(a.createdAt, now),
    disposal: a.disposal && isDate(a.disposal.date) ? { ...a.disposal, proceeds: abs2(a.disposal.proceeds) } : undefined,
  }));
  fillRefs(assets, () => 'AST', (a) => a.acquisitionDate);

  const accountIds = new Set(accounts.map((a) => a.id));
  const goals: Goal[] = entities<Goal>(d.goals, (g) => num(g.target) > 0).map((g) => ({
    ...g,
    name: trimOpt(g.name) || 'Target tabungan',
    target: round2(num(g.target)),
    targetDate: isDate(g.targetDate) ? g.targetDate : undefined,
    accountIds: Array.isArray(g.accountIds) ? [...new Set(g.accountIds.filter((id) => typeof id === 'string' && accountIds.has(id)))] : [],
    icon: optStr(g.icon) ?? 'piggy-bank',
    color: optStr(g.color) ?? '#2E7F80',
    createdAt: num(g.createdAt, now),
  }));

  const templates: TxTemplate[] = entities<TxTemplate>(d.templates, (t) => ['expense', 'income', 'transfer'].includes(t.type)).map((t) => {
    const x: TxTemplate = { ...t, name: trimOpt(t.name) || 'Favorit', createdAt: num(t.createdAt, now) };
    if (t.amount !== undefined) {
      const a = abs2(t.amount);
      if (a > 0) x.amount = a;
      else delete x.amount;
    }
    for (const k of ['accountId', 'toAccountId', 'categoryId'] as const) if (x[k] && !accountIds.has(x[k]!)) delete x[k];
    return x;
  });

  const p = (d.profile ?? {}) as Partial<Profile>;
  const fy = Math.round(num(p.fiscalYearStartMonth, 1));
  const profile: Profile = {
    ...base.profile,
    ...p,
    name: optStr(p.name) ?? '',
    entityName: optStr(p.entityName) ?? '',
    fiscalYearStartMonth: fy >= 1 && fy <= 12 ? fy : 1,
    createdAt: num(p.createdAt, now),
    onboarded: typeof p.onboarded === 'boolean' ? p.onboarded : true,
  };
  if (!isDate(profile.lockDate)) delete profile.lockDate;
  const seq: Record<string, number> = {};
  if (p.refSeq && typeof p.refSeq === 'object') {
    for (const [k, v] of Object.entries(p.refSeq)) {
      if (k === '__proto__' || k === 'prototype' || k === 'constructor') continue;
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) seq[k] = Math.floor(v);
    }
  }
  if (Object.keys(seq).length) profile.refSeq = seq;
  else delete profile.refSeq;

  const stockCategories: StockCategory[] = entities<StockCategory>(d.stockCategories, (c) => typeof c.name === 'string' && c.name.trim()).map((c) => ({
    id: c.id,
    name: String(c.name).trim(),
    icon: nonEmpty(c.icon) ? remapIcon(c.icon) || c.icon : 'package',
    color: nonEmpty(c.color) ? remapColor(c.color) || c.color : '#8A6546',
    createdAt: num(c.createdAt, now),
  }));
  const categoryIds = new Set(stockCategories.map((c) => c.id));

  const stockItems: StockItem[] = entities<StockItem>(d.stockItems, (it) => typeof it.name === 'string').map((it) => ({
    ...it,
    sku: String(it.sku ?? '').trim(),
    name: trimOpt(it.name) || 'Barang',
    unit: trimOpt(it.unit) || 'pcs',
    minQty: pos2(it.minQty),
    sellPrice: it.sellPrice !== undefined ? pos2(it.sellPrice) : undefined,
    costPrice: posOpt(it.costPrice),
    barcode: trimOpt(it.barcode),
    brand: trimOpt(it.brand),
    categoryId: typeof it.categoryId === 'string' && categoryIds.has(it.categoryId) ? it.categoryId : undefined,
    reorderQty: posOpt(it.reorderQty),
    description: trimOpt(it.description),
    notes: trimOpt(it.notes),
    inventoryAccountId: nonEmpty(it.inventoryAccountId) ?? SYS.inventory,
    cogsAccountId: nonEmpty(it.cogsAccountId),
    revenueAccountId: nonEmpty(it.revenueAccountId),
    trackBatch: !!it.trackBatch || undefined,
    archived: !!it.archived || undefined,
    createdAt: num(it.createdAt, now),
  }));

  let stockLocations: StockLocation[] = entities<StockLocation>(d.stockLocations).map((l) => ({
    ...l,
    name: trimOpt(l.name) || 'Lokasi',
    archived: !!l.archived || undefined,
    createdAt: num(l.createdAt, now),
  }));
  if (!stockLocations.length) stockLocations = defaultLocations();
  else if (!stockLocations.some((l) => l.id === DEFAULT_LOCATION_ID)) stockLocations = [...defaultLocations(), ...stockLocations];

  const locationIds = new Set(stockLocations.map((l) => l.id));
  const itemIds = new Set(stockItems.map((it) => it.id));

  const stockBatches: StockBatch[] = entities<StockBatch>(d.stockBatches, (b) => itemIds.has(b.itemId)).map((b) => ({
    ...b,
    lot: trimOpt(b.lot) || b.id,
    expiry: isDate(b.expiry) ? b.expiry : undefined,
    createdAt: num(b.createdAt, now),
  }));
  const batchIds = new Set(stockBatches.map((b) => b.id));

  const stockMoves: StockMove[] = entities<StockMove>(
    d.stockMoves,
    (m) => isDate(m.date) && itemIds.has(m.itemId) && MOVE_TYPES.has(m.type),
  ).map((m) => ({
    ...m,
    locationId: locationIds.has(m.locationId) ? m.locationId : DEFAULT_LOCATION_ID,
    toLocationId: m.toLocationId && locationIds.has(m.toLocationId) ? m.toLocationId : undefined,
    qty: abs2(m.qty),
    unitCost: m.unitCost !== undefined ? pos2(m.unitCost) : undefined,
    note: optStr(m.note),
    ref: nonEmpty(m.ref) ?? '',
    funding: FUNDINGS.has(m.funding) ? m.funding : m.type === 'in' ? 'wallet' : 'none',
    walletAccountId: optStr(m.walletAccountId),
    payableAccountId: optStr(m.payableAccountId),
    batchId: m.batchId && batchIds.has(m.batchId) ? m.batchId : undefined,
    saleTxId: optStr(m.saleTxId),
    payableTxId: optStr(m.payableTxId),
    adjustSign: m.type === 'adjust' ? (m.adjustSign === -1 ? -1 : 1) : undefined,
    createdAt: num(m.createdAt, now),
  }));
  fillRefs(stockMoves, (m) => stockMovePrefix(m.type), (m) => m.date);

  const purchaseOrders: PurchaseOrder[] = entities<PurchaseOrder>(d.purchaseOrders, (po) => isDate(po.date)).map((po) => {
    const createdAt = num(po.createdAt, now);
    const lines = Array.isArray(po.lines)
      ? po.lines
          .filter((l) => l && itemIds.has(l.itemId))
          .map((l) => ({ itemId: l.itemId, qty: abs2(l.qty), unitCost: pos2(l.unitCost), receivedQty: pos2(l.receivedQty) }))
      : [];
    return {
      ...po,
      supplier: optStr(po.supplier),
      status: PO_STATUS.has(po.status) ? po.status : 'draft',
      locationId: locationIds.has(po.locationId) ? po.locationId : DEFAULT_LOCATION_ID,
      lines,
      note: optStr(po.note),
      ref: nonEmpty(po.ref) ?? '',
      createdAt,
      updatedAt: num(po.updatedAt, createdAt),
    };
  });
  fillRefs(purchaseOrders, () => 'PO', (po) => po.date);

  return {
    version: 1,
    profile,
    accounts,
    transactions,
    budgets,
    assets,
    goals,
    templates,
    stockCategories,
    stockItems,
    stockLocations,
    stockMoves,
    stockBatches,
    purchaseOrders,
  };
}

export function isValidData(x: unknown): x is AppData {
  const d = x as AppData;
  return (
    !!d &&
    typeof d === 'object' &&
    Array.isArray(d.accounts) &&
    d.accounts.every((a) => !!a && typeof a === 'object' && typeof a.id === 'string') &&
    Array.isArray(d.transactions) &&
    d.transactions.every((t) => !!t && typeof t === 'object' && typeof t.id === 'string' && typeof t.type === 'string') &&
    !!d.profile &&
    typeof d.profile === 'object'
  );
}
