import { describe, expect, it } from 'vitest';
import { SYS } from '../coa';
import { balanceOf, buildJournal, sumByAccount } from '../engine';
import { debtInfos } from '../books';
import { emptyData } from '../normalize';
import { addIncomeWithStockTo, addTxTo, deleteTxsFrom, updateTxIn, upsertBudgetIn } from '../book';
import { addPurchaseOrderTo, addStockItemTo, addStockMoveTo, deleteStockMoveFrom, receivePurchaseOrderIn } from '../stockMutations';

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

  it('receives purchase orders with duplicate itemId lines across all lines without jamming in partial', () => {
    let book = emptyData();
    const { data: d1, item } = addStockItemTo(book, {
      sku: 'GULA-1',
      name: 'Gula',
      unit: 'kg',
      minQty: 1,
      inventoryAccountId: SYS.inventory,
    });
    const { data: d2, po } = addPurchaseOrderTo(d1, {
      date: '2026-04-01',
      status: 'ordered',
      locationId: 'loc-main',
      lines: [
        { itemId: item.id, qty: 5, unitCost: 10_000, receivedQty: 0 },
        { itemId: item.id, qty: 3, unitCost: 12_000, receivedQty: 0 },
      ],
    });
    const received = receivePurchaseOrderIn(
      d2,
      po.id,
      [
        { itemId: item.id, qty: 5, lineIndex: 0 },
        { itemId: item.id, qty: 3, lineIndex: 1 },
      ],
      { date: '2026-04-02', funding: 'wallet', walletAccountId: SYS.cash },
    );
    expect(received).not.toBeNull();
    expect(received!.purchaseOrders[0].status).toBe('received');
    expect(received!.purchaseOrders[0].lines[0].receivedQty).toBe(5);
    expect(received!.purchaseOrders[0].lines[1].receivedQty).toBe(3);
    expect(received!.stockMoves).toHaveLength(2);
    expect(received!.stockMoves[0].unitCost).toBe(10_000);
    expect(received!.stockMoves[1].unitCost).toBe(12_000);
  });

  it('syncs or removes linked COGS stock move when editing a stock-linked sale', () => {
    let book = emptyData();
    const { data: d1, item } = addStockItemTo(book, {
      sku: 'KOPI-2',
      name: 'Kopi',
      unit: 'pcs',
      minQty: 1,
      inventoryAccountId: SYS.inventory,
    });
    const { data: d2, tx } = addIncomeWithStockTo(
      d1,
      { type: 'income', date: '2026-05-31', amount: 50_000, accountId: SYS.cash, categoryId: 'acc-business', description: 'Jual' },
      { itemId: item.id, qty: 2 },
    );
    const moved = updateTxIn(d2, tx.id, { date: '2026-06-01' });
    expect(moved.stockMoves[0].date).toBe('2026-06-01');

    const changedType = updateTxIn(moved, tx.id, { type: 'expense', categoryId: 'acc-food' });
    expect(changedType.stockMoves).toHaveLength(0);
  });

  it('records credit stock purchases in AP sub-ledger without double-counting GL payable and cascades delete', () => {
    let book = emptyData();
    const { data: d1, item } = addStockItemTo(book, {
      sku: 'SUSU-1',
      name: 'Susu',
      unit: 'box',
      minQty: 1,
      inventoryAccountId: SYS.inventory,
    });
    const { data: d2, move } = addStockMoveTo(d1, {
      date: '2026-05-01',
      type: 'in',
      itemId: item.id,
      locationId: 'loc-main',
      qty: 10,
      unitCost: 20_000,
      funding: 'payable',
      payableAccountId: SYS.payable,
    });
    const debts = debtInfos(d2, '2026-05-31');
    expect(debts).toHaveLength(1);
    expect(debts[0].kind).toBe('payable');
    expect(debts[0].remaining).toBe(200_000);

    const sums = sumByAccount(buildJournal(d2));
    const payAcc = d2.accounts.find((a) => a.id === SYS.payable)!;
    const invAcc = d2.accounts.find((a) => a.id === SYS.inventory)!;
    expect(balanceOf(payAcc, sums)).toBe(200_000);
    expect(balanceOf(invAcc, sums)).toBe(200_000);

    const afterDelete = deleteStockMoveFrom(d2, move.id);
    expect(afterDelete.stockMoves).toHaveLength(0);
    expect(afterDelete.transactions).toHaveLength(0);
  });
});
