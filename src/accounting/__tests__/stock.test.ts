import { describe, expect, it } from 'vitest';
import { SYS } from '../coa';
import { buildJournal, entryTotals, stockEntries, makeCtx } from '../engine';
import { checkIntegrity } from '../integrity';
import { avgCostBefore, computeStock, defaultLocations, inventoryValue, moveSignedQty, poLineRemaining, stockHealth, stockMarginPct } from '../stock';
import { emptyData, normalizeData } from '../../store/data';
import type { AppData, StockItem, StockMove } from '../types';

const item = (id = 'it1'): StockItem => ({
  id,
  sku: 'SKU-1',
  name: 'Mug',
  unit: 'pcs',
  minQty: 10,
  inventoryAccountId: SYS.inventory,
  cogsAccountId: SYS.cogs,
  createdAt: 1,
});

const move = (partial: Partial<StockMove> & Pick<StockMove, 'id' | 'type' | 'qty'>): StockMove => ({
  date: '2026-01-10',
  itemId: 'it1',
  locationId: 'loc-main',
  ref: `STM/2026/01/${partial.id}`,
  funding: partial.type === 'in' ? 'wallet' : 'none',
  walletAccountId: SYS.cash,
  createdAt: Number(partial.id.replace(/\D/g, '') || 1),
  ...partial,
});

describe('stock valuation', () => {
  it('weighted average after two purchases and a sale', () => {
    const moves = [
      move({ id: '1', type: 'in', qty: 100, unitCost: 4000 }),
      move({ id: '2', type: 'in', qty: 50, unitCost: 5500, date: '2026-01-15', createdAt: 2 }),
      move({ id: '3', type: 'out', qty: 30, date: '2026-01-20', createdAt: 3 }),
    ];
    const snap = computeStock(moves);
    const s = snap.byItem.get('it1')!;
    expect(s.qty).toBe(120);
    expect(s.avgCost).toBe(4500);
    expect(s.value).toBe(540_000);
    expect(avgCostBefore(moves, '3', 'it1')).toBe(4500);
  });

  it('transfer moves qty between locations without changing value', () => {
    const moves = [
      move({ id: '1', type: 'in', qty: 40, unitCost: 1000 }),
      move({ id: '2', type: 'transfer', qty: 10, toLocationId: 'loc-b', createdAt: 2 }),
    ];
    const snap = computeStock(moves);
    const s = snap.byItem.get('it1')!;
    expect(s.qty).toBe(40);
    expect(s.value).toBe(40_000);
    expect(s.byLocation.get('loc-main')).toBe(30);
    expect(s.byLocation.get('loc-b')).toBe(10);
  });

  it('avgCostBefore returns 0 for an outgoing move before any purchase (no future-cost leak)', () => {
    const moves = [
      move({ id: '1', type: 'out', qty: 5, date: '2026-01-05', createdAt: 1 }),
      move({ id: '2', type: 'in', qty: 10, unitCost: 7500, date: '2026-01-10', createdAt: 2 }),
    ];
    expect(avgCostBefore(moves, '1', 'it1')).toBe(0);
  });

  it('computes stock health, margin percentage, and PO remaining qty', () => {
    expect(stockHealth(0, 5)).toBe('out');
    expect(stockHealth(3, 5)).toBe('low');
    expect(stockHealth(5, 5)).toBe('ok');
    expect(stockMarginPct(10_000, 15_000)).toBe(50);
    expect(stockMarginPct(0, 15_000)).toBeNull();
    expect(poLineRemaining({ qty: 10, receivedQty: 4 })).toBe(6);
    expect(poLineRemaining({ qty: 10, receivedQty: 12 })).toBe(0);
  });

  it('moveSignedQty respects adjust sign', () => {
    expect(moveSignedQty(move({ id: '1', type: 'adjust', qty: 5, adjustSign: 1 }))).toBe(5);
    expect(moveSignedQty(move({ id: '2', type: 'adjust', qty: 5, adjustSign: -1 }))).toBe(-5);
  });
});

describe('stock journal', () => {
  it('posts balanced purchase and COGS entries', () => {
    const data: AppData = {
      ...emptyData(),
      stockItems: [item()],
      stockMoves: [
        move({ id: '1', type: 'in', qty: 10, unitCost: 2000 }),
        move({ id: '2', type: 'out', qty: 4, date: '2026-01-12', createdAt: 2 }),
      ],
    };
    const entries = buildJournal(data).filter((e) => e.source === 'stock');
    expect(entries).toHaveLength(2);
    for (const e of entries) expect(entryTotals(e).balanced).toBe(true);
    const buy = entries[0];
    expect(buy.lines.some((l) => l.accountId === SYS.inventory && l.debit === 20_000)).toBe(true);
    const sale = entries[1];
    expect(sale.lines.some((l) => l.accountId === SYS.cogs && l.debit === 8_000)).toBe(true);
    expect(sale.lines.some((l) => l.accountId === SYS.inventory && l.credit === 8_000)).toBe(true);
  });

  it('skips transfer journal', () => {
    const ctx = makeCtx(emptyData());
    const e = stockEntries(move({ id: '1', type: 'transfer', qty: 3, toLocationId: 'loc-b' }), item(), ctx, []);
    expect(e).toBeNull();
  });

  it('keeps GL inventory aligned with sub-ledger and reports stock-negative integrity error on oversell', () => {
    const data: AppData = {
      ...emptyData(),
      stockItems: [item()],
      stockMoves: [
        move({ id: '1', type: 'in', qty: 2, unitCost: 1000 }),
        move({ id: '2', type: 'out', qty: 5, date: '2026-01-12', createdAt: 2 }),
      ],
    };
    const snap = computeStock(data.stockMoves);
    expect(inventoryValue(snap)).toBe(0);
    expect(snap.shortfalls).toHaveLength(1);
    expect(snap.shortfalls[0]).toMatchObject({ itemId: 'it1', requested: 5, available: 2, shortfall: 3 });

    const stockJournal = buildJournal(data).filter((e) => e.source === 'stock');
    let glInv = 0;
    for (const e of stockJournal) {
      for (const l of e.lines) {
        if (l.accountId === SYS.inventory) glInv += l.debit - l.credit;
      }
    }
    expect(glInv).toBe(0);

    const issues = checkIntegrity(data);
    expect(issues.some((i) => i.code === 'stock-negative' && i.level === 'error')).toBe(true);
  });

  it('keeps GL inventory equal to sub-ledger value and non-negative when avgCost rounds up on partial outflow', () => {
    const data: AppData = {
      ...emptyData(),
      stockItems: [item()],
      stockMoves: [
        move({ id: '1', type: 'in', qty: 25_000, unitCost: 100, date: '2026-01-01', createdAt: 1 }),
        move({ id: '2', type: 'in', qty: 130, unitCost: 101, date: '2026-01-02', createdAt: 2 }),
        move({ id: '3', type: 'out', qty: 25_129, date: '2026-01-03', createdAt: 3 }),
      ],
    };
    const snap = computeStock(data.stockMoves);
    const subVal = inventoryValue(snap);
    let glInv = 0;
    for (const e of buildJournal(data).filter((x) => x.source === 'stock')) {
      for (const l of e.lines) if (l.accountId === SYS.inventory) glInv += l.debit - l.credit;
    }
    expect(glInv).toBeGreaterThan(0);
    expect(glInv).toBeCloseTo(subVal, 2);
    expect(snap.byItem.get('it1')!.value).toBeCloseTo(100.01, 1);
  });
});

describe('normalize stock collections', () => {
  it('adds default location and empty arrays for old backups', () => {
    const old = normalizeData({ ...emptyData(), stockItems: undefined, stockLocations: undefined, stockMoves: undefined } as unknown as AppData);
    expect(old.stockItems).toEqual([]);
    expect(old.stockLocations).toEqual(defaultLocations());
    expect(old.stockMoves).toEqual([]);
    expect(old.stockBatches).toEqual([]);
    expect(old.purchaseOrders).toEqual([]);
    expect(old.stockCategories).toEqual([]);
  });

  it('preserves catalog fields and drops orphan categoryId', () => {
    const d = normalizeData({
      ...emptyData(),
      stockCategories: [{ id: 'c1', name: 'Minuman', createdAt: 1 } as { id: string; name: string; createdAt: number }],
      stockItems: [
        {
          id: 'it1',
          sku: 'SKU-1',
          name: 'Teh',
          unit: 'pcs',
          minQty: 2,
          costPrice: 1500,
          sellPrice: 3000,
          barcode: '0899',
          brand: 'Teh Botol',
          categoryId: 'hilang',
          reorderQty: 12,
          description: 'Teh manis',
          inventoryAccountId: SYS.inventory,
          createdAt: 1,
        },
      ],
    } as unknown as AppData);
    expect(d.stockCategories).toHaveLength(1);
    expect(d.stockCategories[0]).toMatchObject({ name: 'Minuman', icon: 'package', color: '#8A6546' });
    expect(d.stockItems[0]).toMatchObject({ barcode: '0899', brand: 'Teh Botol', costPrice: 1500, reorderQty: 12, description: 'Teh manis' });
    expect(d.stockItems[0].categoryId).toBeUndefined();
  });

  it('drops prototype-pollution keys from profile.refSeq on restore', () => {
    const raw = JSON.parse('{"profile":{"refSeq":{"BKK/2026/01":4,"__proto__":9,"constructor":2,"prototype":3}}}');
    const d = normalizeData({ ...emptyData(), profile: { ...emptyData().profile, ...raw.profile } });
    expect(d.profile.refSeq).toEqual({ 'BKK/2026/01': 4 });
    expect(Object.prototype.hasOwnProperty.call(d.profile.refSeq, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(d.profile.refSeq, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(d.profile.refSeq, 'prototype')).toBe(false);
  });
});
