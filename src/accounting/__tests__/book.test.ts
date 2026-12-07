import { describe, expect, it } from 'vitest';
import { SYS } from '../coa';
import { emptyData } from '../normalize';
import { addIncomeWithStockTo, addTxTo, deleteTxsFrom, upsertBudgetIn } from '../book';
import { addPurchaseOrderTo, addStockItemTo, receivePurchaseOrderIn } from '../stockMutations';

describe('pure book & stock mutations', () => {
  it('links income + COGS stock move atomically and cascades on delete', () => {
    let book = emptyData();
    const { data: d1, item } = addStockItemTo(book, {
      sku: 'KOPI-1',
      name: 'Kopi',
      unit: 'pcs',
      minQty: 2,
      inventoryAccountId: SYS.inventory,
    });
    book = d1;

    const { data: d2, tx, move } = addIncomeWithStockTo(
      book,
      { type: 'income', date: '2026-03-10', amount: 50_000, accountId: SYS.cash, categoryId: 'acc-business', description: 'Jual kopi' },
      { itemId: item.id, qty: 2 },
    );
    expect(move.saleTxId).toBe(tx.id);
    expect(d2.transactions).toHaveLength(1);
    expect(d2.stockMoves).toHaveLength(1);
    expect(d2.profile.refSeq?.['BKM/2026/03']).toBe(1);
    expect(d2.profile.refSeq?.['STK/2026/03']).toBe(1);

    const d3 = deleteTxsFrom(d2, [tx.id]);
    expect(d3.transactions).toHaveLength(0);
    expect(d3.stockMoves).toHaveLength(0);
  });

  it('cascades debt payments and debt budgets when parent payable is deleted', () => {
    let book = emptyData();
    const r1 = addTxTo(book, { type: 'payable_new', date: '2026-02-01', amount: 1_000_000, accountId: SYS.cash, contact: 'Budi', counter: 'wallet', description: 'Pinjam' });
    book = r1.data;
    const r2 = addTxTo(book, { type: 'payable_pay', date: '2026-02-15', amount: 250_000, accountId: SYS.cash, parentId: r1.tx.id, description: 'Cicil' });
    book = upsertBudgetIn(r2.data, { kind: 'debt', debtId: r1.tx.id }, 250_000);
    expect(book.transactions).toHaveLength(2);
    expect(book.budgets).toHaveLength(1);

    const after = deleteTxsFrom(book, [r1.tx.id]);
    expect(after.transactions).toHaveLength(0);
    expect(after.budgets).toHaveLength(0);
  });

  it('receives purchase orders partially then fully with monotonic refs', () => {
    let book = emptyData();
    const { data: d1, item } = addStockItemTo(book, {
      sku: 'TEH-1',
      name: 'Teh',
      unit: 'box',
      minQty: 1,
      inventoryAccountId: SYS.inventory,
    });
    const { data: d2, po } = addPurchaseOrderTo(d1, {
      date: '2026-04-01',
      status: 'ordered',
      locationId: 'loc-main',
      lines: [{ itemId: item.id, qty: 10, unitCost: 15_000, receivedQty: 0 }],
    });
    const partial = receivePurchaseOrderIn(d2, po.id, [{ itemId: item.id, qty: 4 }], { date: '2026-04-02', funding: 'wallet', walletAccountId: SYS.cash });
    expect(partial).not.toBeNull();
    expect(partial!.purchaseOrders[0].status).toBe('partial');
    expect(partial!.purchaseOrders[0].lines[0].receivedQty).toBe(4);
    expect(partial!.stockMoves).toHaveLength(1);

    const full = receivePurchaseOrderIn(partial!, po.id, [{ itemId: item.id, qty: 20 }], { date: '2026-04-03', funding: 'wallet', walletAccountId: SYS.cash });
    expect(full).not.toBeNull();
    expect(full!.purchaseOrders[0].status).toBe('received');
    expect(full!.purchaseOrders[0].lines[0].receivedQty).toBe(10);
    expect(full!.stockMoves).toHaveLength(2);
    expect(full!.stockMoves[1].qty).toBe(6);
    expect(full!.stockMoves[0].ref).not.toBe(full!.stockMoves[1].ref);
  });
});
