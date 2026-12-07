/*
 * Persediaan: kuantitas & biaya rata-rata tertimbang diturunkan dari mutasi,
 * lalu jurnal perpetual (Dr/Cr Persediaan & HPP) dibangun di engine.
 */
import { round2 } from '../lib/format';
import type { StockBatch, StockItem, StockLocation, StockMove } from './types';

export const DEFAULT_LOCATION_ID = 'loc-main';

export function defaultLocations(): StockLocation[] {
  return [{ id: DEFAULT_LOCATION_ID, name: 'Utama', createdAt: 1_700_000_000_000 }];
}

export interface ItemStockState {
  qty: number;
  value: number;
  avgCost: number;
  byLocation: Map<string, number>;
}

export interface StockShortfall {
  moveId: string;
  itemId: string;
  ref: string;
  requested: number;
  available: number;
  shortfall: number;
}

export interface StockSnapshot {
  byItem: Map<string, ItemStockState>;
  /** running state setelah setiap move (urutan kronologis) */
  afterMove: Map<string, { qty: number; value: number; avgCost: number }>;
  /** biaya rata-rata tepat sebelum setiap move diproses — untuk jurnal keluar/opname turun dalam O(N log N) */
  beforeAvgCost: Map<string, number>;
  /** nilai persediaan aktual yang dipindahkan setiap move — sumber kebenaran tunggal untuk sub-ledger & GL */
  moveValue: Map<string, number>;
  /** mutasi keluar/opname turun yang melebihi stok tersedia */
  shortfalls: StockShortfall[];
}

function emptyState(): ItemStockState {
  return { qty: 0, value: 0, avgCost: 0, byLocation: new Map() };
}

/** Tanda kuantitas netto untuk satu mutasi (+ masuk, − keluar). */
export function moveSignedQty(m: StockMove): number {
  const q = Math.abs(m.qty || 0);
  if (!(q > 0)) return 0;
  switch (m.type) {
    case 'in':
      return q;
    case 'out':
      return -q;
    case 'adjust':
      return (m.adjustSign === -1 ? -1 : 1) * q;
    case 'transfer':
      return 0;
    default:
      return 0;
  }
}

export function sortMoves(moves: StockMove[]): StockMove[] {
  return [...moves].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)));
}

const stockCache = new WeakMap<readonly StockMove[], StockSnapshot>();

/** Hitung stok on-hand & rata-rata biaya dari seluruh mutasi (di-cache per referensi array). */
export function computeStock(moves: StockMove[]): StockSnapshot {
  const hit = stockCache.get(moves);
  if (hit) return hit;

  const byItem = new Map<string, ItemStockState>();
  const afterMove = new Map<string, { qty: number; value: number; avgCost: number }>();
  const beforeAvgCost = new Map<string, number>();
  const moveValue = new Map<string, number>();
  const shortfalls: StockShortfall[] = [];

  const state = (itemId: string) => {
    let s = byItem.get(itemId);
    if (!s) byItem.set(itemId, (s = emptyState()));
    return s;
  };

  const bumpLoc = (s: ItemStockState, locId: string, delta: number) => {
    s.byLocation.set(locId, round2((s.byLocation.get(locId) ?? 0) + delta));
  };

  for (const m of sortMoves(moves)) {
    const s = state(m.itemId);
    beforeAvgCost.set(m.id, s.avgCost);
    const q = Math.abs(m.qty || 0);
    if (!(q > 0) && m.type !== 'transfer') {
      afterMove.set(m.id, { qty: s.qty, value: s.value, avgCost: s.avgCost });
      continue;
    }

    if (m.type === 'transfer') {
      if (q > 0 && m.locationId && m.toLocationId && m.locationId !== m.toLocationId) {
        bumpLoc(s, m.locationId, -q);
        bumpLoc(s, m.toLocationId, q);
      }
      afterMove.set(m.id, { qty: s.qty, value: s.value, avgCost: s.avgCost });
      continue;
    }

    const signed = moveSignedQty(m);
    if (signed > 0) {
      const cost = round2(Math.max(0, m.unitCost ?? 0));
      const addVal = round2(signed * cost);
      s.qty = round2(s.qty + signed);
      s.value = round2(s.value + addVal);
      s.avgCost = s.qty > 0.0005 ? round2(s.value / s.qty) : 0;
      bumpLoc(s, m.locationId, signed);
      moveValue.set(m.id, addVal);
    } else if (signed < 0) {
      const avail = Math.max(0, s.qty);
      const take = Math.min(q, avail);
      const shortfall = round2(q - take);
      if (shortfall > 0.0005) {
        shortfalls.push({ moveId: m.id, itemId: m.itemId, ref: m.ref, requested: q, available: avail, shortfall });
      }
      const avg = s.avgCost;
      const takeVal = take >= avail && avail > 0 ? s.value : round2(take * avg);
      s.qty = round2(s.qty - take);
      s.value = round2(Math.max(0, s.value - takeVal));
      if (s.qty <= 0.0005) {
        s.qty = 0;
        s.value = 0;
        s.avgCost = 0;
      } else {
        s.avgCost = round2(s.value / s.qty);
      }
      bumpLoc(s, m.locationId, -take);
      moveValue.set(m.id, takeVal);
    }

    afterMove.set(m.id, { qty: s.qty, value: s.value, avgCost: s.avgCost });
  }

  const snap: StockSnapshot = { byItem, afterMove, beforeAvgCost, moveValue, shortfalls };
  stockCache.set(moves, snap);
  return snap;
}

/** Biaya rata-rata sebelum mutasi `moveId` diproses (untuk menilai keluar/opname turun). */
export function avgCostBefore(moves: StockMove[], moveId: string, itemId: string): number {
  const snap = computeStock(moves);
  if (snap.beforeAvgCost.has(moveId)) return snap.beforeAvgCost.get(moveId)!;
  return snap.byItem.get(itemId)?.avgCost ?? 0;
}

export function itemQty(snap: StockSnapshot, itemId: string, locationId?: string): number {
  const s = snap.byItem.get(itemId);
  if (!s) return 0;
  if (!locationId) return s.qty;
  return s.byLocation.get(locationId) ?? 0;
}

export function lowStockItems(items: StockItem[], snap: StockSnapshot): StockItem[] {
  return items.filter((it) => !it.archived && it.minQty > 0 && itemQty(snap, it.id) < it.minQty - 0.0005);
}

export function inventoryValue(snap: StockSnapshot): number {
  let v = 0;
  for (const s of snap.byItem.values()) v += s.value;
  return round2(v);
}

export function batchesExpiringSoon(batches: StockBatch[], withinDays: number, today: string): StockBatch[] {
  const t = Date.parse(today + 'T00:00:00');
  const lim = t + withinDays * 86_400_000;
  return batches.filter((b) => {
    if (!b.expiry) return false;
    const e = Date.parse(b.expiry + 'T00:00:00');
    return Number.isFinite(e) && e >= t && e <= lim;
  });
}

export type StockHealth = 'ok' | 'low' | 'out';

export function stockHealth(qty: number, minQty: number): StockHealth {
  if (qty <= 0.0005) return 'out';
  if (minQty > 0 && qty < minQty - 0.0005) return 'low';
  return 'ok';
}

export function stockMarginPct(cost?: number, sell?: number): number | null {
  if (!(cost && cost > 0) || !(sell && sell > 0)) return null;
  return ((sell - cost) / cost) * 100;
}

export function poLineRemaining(line: { qty: number; receivedQty: number }): number {
  return round2(Math.max(0, line.qty - line.receivedQty));
}
