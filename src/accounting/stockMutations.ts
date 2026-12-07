import { SYS } from './coa';
import { issueRef, withSeq } from './book';
import { stockMovePrefix } from './normalize';
import { DEFAULT_LOCATION_ID } from './stock';
import type { AppData, PurchaseOrder, StockBatch, StockCategory, StockItem, StockLocation, StockMove } from './types';
import { round2, uid } from '../lib/format';

function cleanItemFields(it: StockItem): StockItem {
  const next = { ...it };
  if (next.costPrice !== undefined) {
    next.costPrice = round2(Math.max(0, next.costPrice));
    if (!(next.costPrice > 0)) delete next.costPrice;
  }
  if (next.reorderQty !== undefined) {
    next.reorderQty = round2(Math.max(0, next.reorderQty));
    if (!(next.reorderQty > 0)) delete next.reorderQty;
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
    stockCategories: (s.stockCategories ?? []).map((c) => {
      if (c.id !== id) return c;
      const next = { ...c, ...patch };
      if (patch.name !== undefined) next.name = patch.name.trim() || c.name;
      if (patch.icon !== undefined) next.icon = patch.icon.trim() || c.icon;
      if (patch.color !== undefined) next.color = patch.color.trim() || c.color;
      return next;
    }),
  };
}

export function deleteStockCategoryFrom(s: AppData, id: string): AppData {
  return {
    ...s,
    stockCategories: (s.stockCategories ?? []).filter((c) => c.id !== id),
    stockItems: s.stockItems.map((it) => (it.categoryId === id ? { ...it, categoryId: undefined } : it)),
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
    stockItems: s.stockItems.map((it) => {
      if (it.id !== id) return it;
      let next: StockItem = { ...it, ...patch };
      if (patch.name !== undefined) next.name = patch.name.trim() || it.name;
      if (patch.sku !== undefined) next.sku = patch.sku.trim();
      if (patch.unit !== undefined) next.unit = patch.unit.trim() || 'pcs';
      if (patch.minQty !== undefined) next.minQty = Math.max(0, round2(patch.minQty));
      if (patch.sellPrice !== undefined) next.sellPrice = round2(Math.max(0, patch.sellPrice));
      if (patch.categoryId === null || patch.categoryId === '') next.categoryId = undefined;
      next = cleanItemFields(next);
      return next;
    }),
  };
}

export function deleteStockItemFrom(s: AppData, id: string): AppData {
  return {
    ...s,
    stockItems: s.stockItems.filter((it) => it.id !== id),
    stockMoves: s.stockMoves.filter((m) => m.itemId !== id),
    stockBatches: s.stockBatches.filter((b) => b.itemId !== id),
    purchaseOrders: s.purchaseOrders.map((p) => ({ ...p, lines: p.lines.filter((l) => l.itemId !== id) })),
  };
}

export function addStockLocationTo(s: AppData, name: string): { data: AppData; location: StockLocation } {
  const location: StockLocation = { id: uid('loc'), name: name.trim() || 'Lokasi', createdAt: Date.now() };
  return { location, data: { ...s, stockLocations: [...s.stockLocations, location] } };
}

export function updateStockLocationIn(s: AppData, id: string, patch: Partial<StockLocation>): AppData {
  return {
    ...s,
    stockLocations: s.stockLocations.map((l) => (l.id === id ? { ...l, ...patch, name: patch.name !== undefined ? patch.name.trim() || l.name : l.name } : l)),
  };
}

export function deleteStockLocationFrom(s: AppData, id: string): AppData | null {
  if (id === DEFAULT_LOCATION_ID) return null;
  if (s.stockMoves.some((m) => m.locationId === id || m.toLocationId === id)) return null;
  if (s.purchaseOrders.some((p) => p.locationId === id)) return null;
  return { ...s, stockLocations: s.stockLocations.filter((l) => l.id !== id) };
}

export function addStockBatchTo(s: AppData, input: Omit<StockBatch, 'id' | 'createdAt'>): { data: AppData; batch: StockBatch } {
  const batch: StockBatch = { ...input, id: uid('bat'), lot: input.lot.trim() || 'LOT', createdAt: Date.now() };
  return { batch, data: { ...s, stockBatches: [...s.stockBatches, batch] } };
}

export function addStockMoveTo(s: AppData, input: Omit<StockMove, 'id' | 'ref' | 'createdAt'> & { ref?: string }): { data: AppData; move: StockMove } {
  const issued = input.ref ? null : issueRef(s, stockMovePrefix(input.type), input.date, s.stockMoves);
  const move: StockMove = {
    ...input,
    id: uid('smv'),
    qty: round2(Math.abs(input.qty || 0)),
    unitCost: input.unitCost !== undefined ? round2(Math.max(0, input.unitCost)) : undefined,
    ref: input.ref || issued!.ref,
    funding: input.funding ?? (input.type === 'in' ? 'wallet' : 'none'),
    adjustSign: input.type === 'adjust' ? (input.adjustSign === -1 ? -1 : 1) : undefined,
    createdAt: Date.now(),
  };
  return {
    move,
    data: {
      ...s,
      profile: issued ? withSeq(s.profile, issued.head, issued.n) : s.profile,
      stockMoves: [...s.stockMoves, move],
    },
  };
}

export function updateStockMoveIn(s: AppData, id: string, patch: Partial<StockMove>): AppData {
  return {
    ...s,
    stockMoves: s.stockMoves.map((m) => {
      if (m.id !== id) return m;
      const next: StockMove = { ...m, ...patch };
      if (patch.qty !== undefined) next.qty = round2(Math.abs(patch.qty));
      if (patch.unitCost !== undefined) next.unitCost = round2(Math.max(0, patch.unitCost));
      if (patch.type === 'adjust' || (patch.adjustSign !== undefined && next.type === 'adjust'))
        next.adjustSign = next.adjustSign === -1 ? -1 : 1;
      return next;
    }),
  };
}

export function deleteStockMoveFrom(s: AppData, id: string): AppData {
  return { ...s, stockMoves: s.stockMoves.filter((m) => m.id !== id) };
}

export function addPurchaseOrderTo(
  s: AppData,
  input: Omit<PurchaseOrder, 'id' | 'ref' | 'createdAt' | 'updatedAt'> & { ref?: string },
): { data: AppData; po: PurchaseOrder } {
  const now = Date.now();
  const issued = input.ref ? null : issueRef(s, 'PO', input.date, s.purchaseOrders);
  const po: PurchaseOrder = {
    ...input,
    id: uid('po'),
    lines: input.lines.map((l) => ({
      itemId: l.itemId,
      qty: round2(Math.abs(l.qty)),
      unitCost: round2(Math.max(0, l.unitCost)),
      receivedQty: round2(Math.max(0, l.receivedQty || 0)),
    })),
    ref: input.ref || issued!.ref,
    createdAt: now,
    updatedAt: now,
  };
  return {
    po,
    data: {
      ...s,
      profile: issued ? withSeq(s.profile, issued.head, issued.n) : s.profile,
      purchaseOrders: [...s.purchaseOrders, po],
    },
  };
}

export function updatePurchaseOrderIn(s: AppData, id: string, patch: Partial<PurchaseOrder>): AppData {
  return {
    ...s,
    purchaseOrders: s.purchaseOrders.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)),
  };
}

export function deletePurchaseOrderFrom(s: AppData, id: string): AppData {
  return { ...s, purchaseOrders: s.purchaseOrders.filter((p) => p.id !== id) };
}

/** Terima sebagian/penuh baris PO → mutasi masuk + update receivedQty secara atomik. */
export function receivePurchaseOrderIn(
  s: AppData,
  poId: string,
  receipts: { itemId: string; qty: number }[],
  opts: { date: string; funding: StockMove['funding']; walletAccountId?: string; payableAccountId?: string },
): AppData | null {
  const po = s.purchaseOrders.find((p) => p.id === poId);
  if (!po || po.status === 'cancelled') return null;
  const moves: StockMove[] = [];
  let profile = s.profile;
  const lines = po.lines.map((l) => ({ ...l }));
  for (const r of receipts) {
    const line = lines.find((l) => l.itemId === r.itemId);
    if (!line) continue;
    const remain = round2(Math.max(0, line.qty - line.receivedQty));
    const qty = round2(Math.min(remain, Math.abs(r.qty)));
    if (!(qty > 0)) continue;
    const issued = issueRef({ ...s, profile }, 'STM', opts.date, [...s.stockMoves, ...moves]);
    profile = withSeq(profile, issued.head, issued.n);
    moves.push({
      id: uid('smv'),
      date: opts.date,
      type: 'in',
      itemId: r.itemId,
      locationId: po.locationId,
      qty,
      unitCost: line.unitCost,
      note: `Terima ${po.ref}`,
      ref: issued.ref,
      funding: opts.funding,
      walletAccountId: opts.walletAccountId,
      payableAccountId: opts.payableAccountId,
      createdAt: Date.now(),
    });
    line.receivedQty = round2(line.receivedQty + qty);
  }
  if (!moves.length) return null;
  const allDone = lines.every((l) => l.receivedQty + 0.0005 >= l.qty);
  const any = lines.some((l) => l.receivedQty > 0.0005);
  const status = allDone ? 'received' : any ? 'partial' : po.status;
  return {
    ...s,
    profile,
    stockMoves: [...s.stockMoves, ...moves],
    purchaseOrders: s.purchaseOrders.map((p) => (p.id === poId ? { ...p, lines, status, updatedAt: Date.now() } : p)),
  };
}
