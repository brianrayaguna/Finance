import { SYS } from './coa';
import { addTxTo, deleteTxsFrom, mapById, resolveRef } from './book';
import { stockMovePrefix } from './normalize';
import { DEFAULT_LOCATION_ID, poLineRemaining } from './stock';
import type { AppData, PurchaseOrder, StockCategory, StockItem, StockLocation, StockMove } from './types';
import { round2, uid } from '../lib/format';

function cleanItemFields(it: StockItem): StockItem {
  const next = { ...it };
  for (const k of ['costPrice', 'reorderQty'] as const) {
    if (next[k] !== undefined) {
      next[k] = round2(Math.max(0, next[k]!));
      if (!(next[k]! > 0)) delete next[k];
    }
  }
  for (const k of ['barcode', 'brand', 'description', 'notes'] as const) {
    if (next[k] !== undefined) {
      next[k] = next[k]!.trim();
      if (!next[k]) delete next[k];
    }
  }
  if (!next.categoryId) delete next.categoryId;
  return next;
}

export function addStockCategoryTo(s: AppData, input: { name: string; icon?: string; color?: string } | string): { data: AppData; category: StockCategory } {
  const raw = typeof input === 'string' ? { name: input } : input;
  const category: StockCategory = {
    id: uid('scat'),
    name: raw.name.trim() || 'Kategori',
    icon: raw.icon?.trim() || 'package',
    color: raw.color?.trim() || '#8A6546',
    createdAt: Date.now(),
  };
  return { category, data: { ...s, stockCategories: [...(s.stockCategories ?? []), category] } };
}

export function updateStockCategoryIn(s: AppData, id: string, patch: Partial<StockCategory>): AppData {
  return {
    ...s,
    stockCategories: mapById(s.stockCategories ?? [], id, (c) => ({
      ...c,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || c.name : c.name,
      icon: patch.icon !== undefined ? patch.icon.trim() || c.icon : c.icon,
      color: patch.color !== undefined ? patch.color.trim() || c.color : c.color,
    })),
  };
}

export function addStockItemTo(s: AppData, input: Omit<StockItem, 'id' | 'createdAt'>): { data: AppData; item: StockItem } {
  const item = cleanItemFields({
    ...input,
    id: uid('stk'),
    sku: input.sku.trim(),
    name: input.name.trim() || 'Barang',
    unit: input.unit.trim() || 'pcs',
    minQty: Math.max(0, round2(input.minQty || 0)),
    sellPrice: input.sellPrice !== undefined ? round2(Math.max(0, input.sellPrice)) : undefined,
    inventoryAccountId: input.inventoryAccountId || SYS.inventory,
    trackBatch: input.trackBatch || undefined,
    createdAt: Date.now(),
  });
  return { item, data: { ...s, stockItems: [...s.stockItems, item] } };
}

export function updateStockItemIn(s: AppData, id: string, patch: Partial<StockItem>): AppData {
  return {
    ...s,
    stockItems: mapById(s.stockItems, id, (it) => {
      const next: StockItem = { ...it, ...patch };
      if (patch.name !== undefined) next.name = patch.name.trim() || it.name;
      if (patch.sku !== undefined) next.sku = patch.sku.trim();
      if (patch.unit !== undefined) next.unit = patch.unit.trim() || 'pcs';
      if (patch.minQty !== undefined) next.minQty = Math.max(0, round2(patch.minQty));
      if (patch.sellPrice !== undefined) next.sellPrice = round2(Math.max(0, patch.sellPrice));
      if (patch.categoryId === '') next.categoryId = undefined;
      return cleanItemFields(next);
    }),
  };
}

export function deleteStockItemFrom(s: AppData, id: string): AppData {
  const payableIds = s.stockMoves.filter((m) => m.itemId === id && m.payableTxId).map((m) => m.payableTxId!);
  const base = payableIds.length ? deleteTxsFrom(s, payableIds) : s;
  return {
    ...base,
    stockItems: base.stockItems.filter((it) => it.id !== id),
    stockMoves: base.stockMoves.filter((m) => m.itemId !== id),
    stockBatches: base.stockBatches.filter((b) => b.itemId !== id),
    purchaseOrders: base.purchaseOrders.map((p) => ({ ...p, lines: p.lines.filter((l) => l.itemId !== id) })),
  };
}

export function addStockLocationTo(s: AppData, name: string): { data: AppData; location: StockLocation } {
  const location: StockLocation = { id: uid('loc'), name: name.trim() || 'Lokasi', createdAt: Date.now() };
  return { location, data: { ...s, stockLocations: [...s.stockLocations, location] } };
}

export function deleteStockLocationFrom(s: AppData, id: string): AppData | null {
  if (id === DEFAULT_LOCATION_ID) return null;
  if (s.stockMoves.some((m) => m.locationId === id || m.toLocationId === id)) return null;
  if (s.purchaseOrders.some((p) => p.locationId === id)) return null;
  return { ...s, stockLocations: s.stockLocations.filter((l) => l.id !== id) };
}

function withCreditStockPayable(
  s: AppData,
  move: StockMove,
  contact?: string,
): { data: AppData; move: StockMove } {
  if (move.type !== 'in' || move.funding !== 'payable' || move.payableTxId) return { data: s, move };
  const amount = round2(move.qty * (move.unitCost ?? 0));
  if (!(amount > 0)) return { data: s, move };
  const item = s.stockItems.find((it) => it.id === move.itemId);
  const added = addTxTo(s, {
    type: 'payable_new',
    date: move.date,
    amount,
    counter: 'category',
    categoryId: item?.inventoryAccountId || SYS.inventory,
    debtAccountId: move.payableAccountId || SYS.payable,
    contact: contact?.trim() || 'Pemasok',
    description: `Pembelian stok — ${item?.name ?? 'Barang'}`,
    note: move.note,
  });
  return { data: added.data, move: { ...move, payableTxId: added.tx.id } };
}

export function addStockMoveTo(s: AppData, input: Omit<StockMove, 'id' | 'ref' | 'createdAt'> & { ref?: string }): { data: AppData; move: StockMove } {
  const { ref, profile } = resolveRef(s, stockMovePrefix(input.type), input.date, s.stockMoves, input.ref);
  const rawMove: StockMove = {
    ...input,
    id: uid('smv'),
    qty: round2(Math.abs(input.qty || 0)),
    unitCost: input.unitCost !== undefined ? round2(Math.max(0, input.unitCost)) : undefined,
    ref,
    funding: input.funding ?? (input.type === 'in' ? 'wallet' : 'none'),
    adjustSign: input.type === 'adjust' ? (input.adjustSign === -1 ? -1 : 1) : undefined,
    createdAt: Date.now(),
  };
  const { data: withPayable, move } = withCreditStockPayable({ ...s, profile }, rawMove);
  return { move, data: { ...withPayable, stockMoves: [...withPayable.stockMoves, move] } };
}

export function deleteStockMoveFrom(s: AppData, id: string): AppData {
  const target = s.stockMoves.find((m) => m.id === id);
  const base = target?.payableTxId ? deleteTxsFrom(s, [target.payableTxId]) : s;
  return { ...base, stockMoves: base.stockMoves.filter((m) => m.id !== id) };
}

export function addPurchaseOrderTo(
  s: AppData,
  input: Omit<PurchaseOrder, 'id' | 'ref' | 'createdAt' | 'updatedAt'> & { ref?: string },
): { data: AppData; po: PurchaseOrder } {
  const now = Date.now();
  const { ref, profile } = resolveRef(s, 'PO', input.date, s.purchaseOrders, input.ref);
  const po: PurchaseOrder = {
    ...input,
    id: uid('po'),
    lines: input.lines.map((l) => ({
      itemId: l.itemId,
      qty: round2(Math.abs(l.qty)),
      unitCost: round2(Math.max(0, l.unitCost)),
      receivedQty: round2(Math.max(0, l.receivedQty || 0)),
    })),
    ref,
    createdAt: now,
    updatedAt: now,
  };
  return { po, data: { ...s, profile, purchaseOrders: [...s.purchaseOrders, po] } };
}

export function updatePurchaseOrderIn(s: AppData, id: string, patch: Partial<PurchaseOrder>): AppData {
  return { ...s, purchaseOrders: mapById(s.purchaseOrders, id, (p) => ({ ...p, ...patch, updatedAt: Date.now() })) };
}

export function deletePurchaseOrderFrom(s: AppData, id: string): AppData {
  return { ...s, purchaseOrders: s.purchaseOrders.filter((p) => p.id !== id) };
}

/** Terima sebagian/penuh baris PO → mutasi masuk + update receivedQty secara atomik. */
export function receivePurchaseOrderIn(
  s: AppData,
  poId: string,
  receipts: { itemId: string; qty: number; lineIndex?: number }[],
  opts: { date: string; funding: StockMove['funding']; walletAccountId?: string; payableAccountId?: string },
): AppData | null {
  const po = s.purchaseOrders.find((p) => p.id === poId);
  if (!po || po.status === 'cancelled') return null;
  const moves: StockMove[] = [];
  let cur = s;
  const lines = po.lines.map((l) => ({ ...l }));
  for (const r of receipts) {
    const line =
      r.lineIndex !== undefined && lines[r.lineIndex]?.itemId === r.itemId
        ? lines[r.lineIndex]
        : lines.find((l) => l.itemId === r.itemId && poLineRemaining(l) > 0.0005);
    if (!line) continue;
    const qty = round2(Math.min(poLineRemaining(line), Math.abs(r.qty)));
    if (!(qty > 0)) continue;
    const next = resolveRef(cur, 'STM', opts.date, [...cur.stockMoves, ...moves]);
    cur = { ...cur, profile: next.profile };
    const rawMove: StockMove = {
      id: uid('smv'),
      date: opts.date,
      type: 'in',
      itemId: r.itemId,
      locationId: po.locationId,
      qty,
      unitCost: line.unitCost,
      note: `Terima ${po.ref}`,
      ref: next.ref,
      funding: opts.funding,
      walletAccountId: opts.walletAccountId,
      payableAccountId: opts.payableAccountId,
      createdAt: Date.now(),
    };
    const linked = withCreditStockPayable(cur, rawMove, po.supplier);
    cur = linked.data;
    moves.push(linked.move);
    line.receivedQty = round2(line.receivedQty + qty);
  }
  if (!moves.length) return null;
  const allDone = lines.every((l) => l.receivedQty + 0.0005 >= l.qty);
  const any = lines.some((l) => l.receivedQty > 0.0005);
  const status = allDone ? 'received' : any ? 'partial' : po.status;
  return {
    ...cur,
    stockMoves: [...cur.stockMoves, ...moves],
    purchaseOrders: mapById(cur.purchaseOrders, poId, (p) => ({ ...p, lines, status, updatedAt: Date.now() })),
  };
}
