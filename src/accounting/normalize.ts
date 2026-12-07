import { defaultAccounts, nextCode, SUBTYPE_META, SYS, SYSTEM_IDS } from './coa';
import { nextRef, refPrefix, TX_META } from './engine';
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

export { budgetKind, budgetTargetKey };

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

export function stockMovePrefix(type: StockMove['type']): string {
  switch (type) {
    case 'in':
      return 'STM';
    case 'out':
      return 'STK';
    case 'adjust':
      return 'STO';
    case 'transfer':
      return 'STT';
    default:
      return 'ST';
  }
}

/** Nominal jurnal manual = total debit barisnya (selalu diturunkan, tidak pernah diisi tangan). */
export function journalAmount(lines: Transaction['lines']): number {
  return round2((lines ?? []).reduce((s, l) => s + Math.abs(l.debit || 0), 0));
}

function fallbackSubtype(type: unknown): AccountSubtype {
  switch (type) {
    case 'liability':
      return 'other_current_liability';
    case 'equity':
      return 'capital';
    case 'revenue':
      return 'other_revenue';
    case 'expense':
      return 'other_expense';
    default:
      return 'other_current_asset';
  }
}

export function emptyData(): AppData {
  return {
    version: 1,
    profile: {
      name: '',
      entityName: '',
      fiscalYearStartMonth: 1,
      onboarded: true,
      createdAt: Date.now(),
    },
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
  const list = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]).filter((v) => !!v && typeof v === 'object') : []);
  const num = (x: unknown, fallback = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
  const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const uniqBy = <T,>(arr: T[], key: (t: T) => string, keep: 'first' | 'last' = 'first') => {
    const m = new Map<string, T>();
    for (const t of arr) if (keep === 'last' || !m.has(key(t))) m.set(key(t), t);
    return [...m.values()];
  };
  const seeds = new Map(defaultAccounts().map((a) => [a.id, a]));

  const accounts: Account[] = uniqBy(
    list<Account>(d.accounts).filter((a) => typeof a.id === 'string' && a.id),
    (a) => a.id,
  ).map((a) => {
    const seed = seeds.get(a.id);
    const subtype = SUBTYPE_META[a.subtype] ? a.subtype : seed?.subtype ?? fallbackSubtype(a.type);
    return {
      ...a,
      subtype,
      type: SUBTYPE_META[subtype].type,
      name: String(a.name ?? '').trim() || seed?.name || 'Akun tanpa nama',
      code: String(a.code ?? '').trim() || seed?.code || '',
      system: SYSTEM_IDS.has(a.id) || !!a.system,
      color: remapColor(a.color) ?? a.color ?? '#78736A',
      icon: remapIcon(a.icon) ?? a.icon ?? 'tag',
      createdAt: num(a.createdAt, Date.now()),
    };
  });
  const have = new Set(accounts.map((a) => a.id));
  for (const a of defaultAccounts()) if (a.system && !have.has(a.id)) accounts.push(a);
  for (const a of accounts) if (!a.code) a.code = nextCode(accounts, a.subtype);

  const transactions: Transaction[] = uniqBy(
    list<Transaction>(d.transactions).filter((t) => typeof t.id === 'string' && t.id && t.type in TX_META && isDate(t.date)),
    (t) => t.id,
  ).map((t) => {
    const now = num(t.createdAt, Date.now());
    const x: Transaction = {
      ...t,
      amount: t.type === 'opening' ? round2(num(t.amount)) : round2(Math.abs(num(t.amount))),
      description: typeof t.description === 'string' ? t.description : '',
      ref: typeof t.ref === 'string' && t.ref ? t.ref : '',
      createdAt: now,
      updatedAt: num(t.updatedAt, now),
    };
    if (t.fee !== undefined) x.fee = round2(Math.abs(num(t.fee)));
    if (t.interest !== undefined) x.interest = round2(Math.abs(num(t.interest)));
    if (t.dueDate !== undefined && !isDate(t.dueDate)) delete x.dueDate;
    if (t.time !== undefined) {
      const time = normalizeTime(t.time);
      if (time) x.time = time;
      else delete x.time;
    }
    if (Array.isArray(t.lines))
      x.lines = t.lines
        .filter((l) => l && typeof l.accountId === 'string')
        .map((l) => ({ ...l, debit: round2(Math.abs(num(l.debit))), credit: round2(Math.abs(num(l.credit))) }));
    if (x.type === 'journal') x.amount = journalAmount(x.lines);
    return x;
  });
  for (const t of transactions) if (!t.ref) t.ref = nextRef(transactions, refPrefix(t), t.date);

  const budgets: Budget[] = uniqBy(
    list<Budget>(d.budgets).filter((b) => {
      if (b.month !== undefined && !yearMonth(b.month)) return false;
      if (b.from !== undefined && !yearMonth(b.from) && !yearMonth(b.month)) return false;
      const amount = num(b.amount);
      const scoped = 'month' in budgetMonthScope(b) || 'from' in budgetMonthScope(b);
      if (!(amount > 0) && !(scoped && amount === 0)) return false;
      if (budgetKind(b) === 'debt') return b.debtId === undefined || b.debtId === '' || typeof b.debtId === 'string';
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
    const createdAt = num(b.createdAt, Date.now());
    const scope = budgetMonthScope(b);
    if (budgetKind(b) === 'debt') {
      const debtId = typeof b.debtId === 'string' && b.debtId.trim() ? b.debtId.trim() : undefined;
      return debtId ? { id, kind: 'debt', debtId, ...scope, amount, createdAt } : { id, kind: 'debt', ...scope, amount, createdAt };
    }
    return { id, categoryId: b.categoryId!.trim(), ...scope, amount, createdAt };
  });

  const assets: FixedAsset[] = uniqBy(
    list<FixedAsset>(d.assets).filter((a) => typeof a.id === 'string' && a.id && isDate(a.acquisitionDate) && typeof a.accountId === 'string'),
    (a) => a.id,
  ).map((a) => ({
    ...a,
    name: String(a.name ?? '').trim() || 'Aset',
    cost: round2(Math.abs(num(a.cost))),
    residualValue: round2(Math.abs(num(a.residualValue))),
    usefulLifeMonths: Math.max(1, Math.round(num(a.usefulLifeMonths, 12))),
    method: a.method === 'declining_balance' ? 'declining_balance' : 'straight_line',
    depreciable: a.depreciable === false ? false : undefined,
    funding: a.funding === 'opening' ? 'opening' : 'wallet',
    ref: typeof a.ref === 'string' && a.ref ? a.ref : '',
    createdAt: num(a.createdAt, Date.now()),
    disposal: a.disposal && isDate(a.disposal.date) ? { ...a.disposal, proceeds: round2(Math.abs(num(a.disposal.proceeds))) } : undefined,
  }));
  for (const a of assets) if (!a.ref) a.ref = nextRef(assets, 'AST', a.acquisitionDate);

  const accountIds = new Set(accounts.map((a) => a.id));
  const goals: Goal[] = uniqBy(
    list<Goal>(d.goals).filter((g) => typeof g.id === 'string' && g.id && num(g.target) > 0),
    (g) => g.id,
  ).map((g) => ({
    ...g,
    name: String(g.name ?? '').trim() || 'Target tabungan',
    target: round2(num(g.target)),
    targetDate: isDate(g.targetDate) ? g.targetDate : undefined,
    accountIds: Array.isArray(g.accountIds) ? [...new Set(g.accountIds.filter((id) => typeof id === 'string' && accountIds.has(id)))] : [],
    icon: typeof g.icon === 'string' ? g.icon : 'piggy-bank',
    color: typeof g.color === 'string' ? g.color : '#2E7F80',
    createdAt: num(g.createdAt, Date.now()),
  }));

  const templates: TxTemplate[] = uniqBy(
    list<TxTemplate>(d.templates).filter((t) => typeof t.id === 'string' && t.id && ['expense', 'income', 'transfer'].includes(t.type)),
    (t) => t.id,
  ).map((t) => {
    const x: TxTemplate = { ...t, name: String(t.name ?? '').trim() || 'Favorit', createdAt: num(t.createdAt, Date.now()) };
    if (t.amount !== undefined) {
      const a = round2(Math.abs(num(t.amount)));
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
    name: typeof p.name === 'string' ? p.name : '',
    entityName: typeof p.entityName === 'string' ? p.entityName : '',
    fiscalYearStartMonth: fy >= 1 && fy <= 12 ? fy : 1,
    onboarded: true,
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

  const stockCategories: StockCategory[] = uniqBy(
    list<StockCategory>(d.stockCategories).filter((c) => typeof c.id === 'string' && c.id && typeof c.name === 'string' && c.name.trim()),
    (c) => c.id,
  ).map((c) => ({
    id: c.id,
    name: String(c.name).trim(),
    icon: typeof c.icon === 'string' && c.icon ? remapIcon(c.icon) || c.icon : 'package',
    color: typeof c.color === 'string' && c.color ? remapColor(c.color) || c.color : '#8A6546',
    createdAt: num(c.createdAt, Date.now()),
  }));
  const categoryIds = new Set(stockCategories.map((c) => c.id));

  const stockItems: StockItem[] = uniqBy(
    list<StockItem>(d.stockItems).filter((it) => typeof it.id === 'string' && it.id && typeof it.name === 'string'),
    (it) => it.id,
  ).map((it) => {
    const barcode = String(it.barcode ?? '').trim();
    const brand = String(it.brand ?? '').trim();
    const description = String(it.description ?? '').trim();
    const notes = String(it.notes ?? '').trim();
    const categoryId = typeof it.categoryId === 'string' && categoryIds.has(it.categoryId) ? it.categoryId : undefined;
    const costPrice = it.costPrice !== undefined ? round2(Math.max(0, num(it.costPrice))) : undefined;
    const reorderQty = it.reorderQty !== undefined ? round2(Math.max(0, num(it.reorderQty))) : undefined;
    return {
      ...it,
      sku: String(it.sku ?? '').trim(),
      name: String(it.name ?? '').trim() || 'Barang',
      unit: String(it.unit ?? '').trim() || 'pcs',
      minQty: Math.max(0, round2(num(it.minQty))),
      sellPrice: it.sellPrice !== undefined ? round2(Math.max(0, num(it.sellPrice))) : undefined,
      costPrice: costPrice && costPrice > 0 ? costPrice : undefined,
      barcode: barcode || undefined,
      brand: brand || undefined,
      categoryId,
      reorderQty: reorderQty && reorderQty > 0 ? reorderQty : undefined,
      description: description || undefined,
      notes: notes || undefined,
      inventoryAccountId: typeof it.inventoryAccountId === 'string' && it.inventoryAccountId ? it.inventoryAccountId : SYS.inventory,
      cogsAccountId: typeof it.cogsAccountId === 'string' && it.cogsAccountId ? it.cogsAccountId : undefined,
      revenueAccountId: typeof it.revenueAccountId === 'string' && it.revenueAccountId ? it.revenueAccountId : undefined,
      trackBatch: !!it.trackBatch || undefined,
      archived: !!it.archived || undefined,
      createdAt: num(it.createdAt, Date.now()),
    };
  });

  let stockLocations: StockLocation[] = uniqBy(
    list<StockLocation>(d.stockLocations).filter((l) => typeof l.id === 'string' && l.id),
    (l) => l.id,
  ).map((l) => ({
    ...l,
    name: String(l.name ?? '').trim() || 'Lokasi',
    archived: !!l.archived || undefined,
    createdAt: num(l.createdAt, Date.now()),
  }));
  if (!stockLocations.length) stockLocations = defaultLocations();
  else if (!stockLocations.some((l) => l.id === DEFAULT_LOCATION_ID)) {
    stockLocations = [...defaultLocations(), ...stockLocations];
  }

  const locationIds = new Set(stockLocations.map((l) => l.id));
  const itemIds = new Set(stockItems.map((it) => it.id));

  const stockBatches: StockBatch[] = uniqBy(
    list<StockBatch>(d.stockBatches).filter((b) => typeof b.id === 'string' && b.id && itemIds.has(b.itemId)),
    (b) => b.id,
  ).map((b) => ({
    ...b,
    lot: String(b.lot ?? '').trim() || b.id,
    expiry: isDate(b.expiry) ? b.expiry : undefined,
    createdAt: num(b.createdAt, Date.now()),
  }));
  const batchIds = new Set(stockBatches.map((b) => b.id));

  const MOVE_TYPES = new Set(['in', 'out', 'adjust', 'transfer']);
  const FUNDINGS = new Set(['wallet', 'payable', 'opening', 'none']);
  const stockMoves: StockMove[] = uniqBy(
    list<StockMove>(d.stockMoves).filter(
      (m) => typeof m.id === 'string' && m.id && isDate(m.date) && itemIds.has(m.itemId) && MOVE_TYPES.has(m.type),
    ),
    (m) => m.id,
  ).map((m) => ({
    ...m,
    locationId: locationIds.has(m.locationId) ? m.locationId : DEFAULT_LOCATION_ID,
    toLocationId: m.toLocationId && locationIds.has(m.toLocationId) ? m.toLocationId : undefined,
    qty: round2(Math.abs(num(m.qty))),
    unitCost: m.unitCost !== undefined ? round2(Math.max(0, num(m.unitCost))) : undefined,
    note: typeof m.note === 'string' ? m.note : undefined,
    ref: typeof m.ref === 'string' && m.ref ? m.ref : '',
    funding: FUNDINGS.has(m.funding) ? m.funding : m.type === 'in' ? 'wallet' : 'none',
    walletAccountId: typeof m.walletAccountId === 'string' ? m.walletAccountId : undefined,
    payableAccountId: typeof m.payableAccountId === 'string' ? m.payableAccountId : undefined,
    batchId: m.batchId && batchIds.has(m.batchId) ? m.batchId : undefined,
    saleTxId: typeof m.saleTxId === 'string' ? m.saleTxId : undefined,
    adjustSign: m.type === 'adjust' ? (m.adjustSign === -1 ? -1 : 1) : undefined,
    createdAt: num(m.createdAt, Date.now()),
  }));
  for (const m of stockMoves) if (!m.ref) m.ref = nextRef(stockMoves, stockMovePrefix(m.type), m.date);

  const PO_STATUS = new Set(['draft', 'ordered', 'partial', 'received', 'cancelled']);
  const purchaseOrders: PurchaseOrder[] = uniqBy(
    list<PurchaseOrder>(d.purchaseOrders).filter((p) => typeof p.id === 'string' && p.id && isDate(p.date)),
    (p) => p.id,
  ).map((p) => {
    const lines = Array.isArray(p.lines)
      ? p.lines
          .filter((l) => l && itemIds.has(l.itemId))
          .map((l) => ({
            itemId: l.itemId,
            qty: round2(Math.abs(num(l.qty))),
            unitCost: round2(Math.max(0, num(l.unitCost))),
            receivedQty: round2(Math.max(0, num(l.receivedQty))),
          }))
      : [];
    return {
      ...p,
      supplier: typeof p.supplier === 'string' ? p.supplier : undefined,
      status: PO_STATUS.has(p.status) ? p.status : 'draft',
      locationId: locationIds.has(p.locationId) ? p.locationId : DEFAULT_LOCATION_ID,
      lines,
      note: typeof p.note === 'string' ? p.note : undefined,
      ref: typeof p.ref === 'string' && p.ref ? p.ref : '',
      createdAt: num(p.createdAt, Date.now()),
      updatedAt: num(p.updatedAt, num(p.createdAt, Date.now())),
    };
  });
  for (const p of purchaseOrders) if (!p.ref) p.ref = nextRef(purchaseOrders, 'PO', p.date);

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
