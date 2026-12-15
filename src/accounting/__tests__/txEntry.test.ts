import { describe, expect, it } from 'vitest';
import { SYS } from '../coa';
import { addTxTo } from '../book';
import { debtInfos } from '../books';
import { journalizeTx, makeCtx } from '../engine';
import { emptyData } from '../normalize';
import { checkOverdraftWarning, draftToTx, findDuplicateTx, initTxDraft, isRefundIn, txFormLayout, validateTxDraft } from '../txEntry';

describe('pure transaction-entry rules', () => {
  it('enforces period lock, transfer distinct accounts, and debt overpayment guards', () => {
    let book = emptyData();
    const { data: d1, tx: payable } = addTxTo(book, {
      type: 'payable_new',
      date: '2026-03-01',
      amount: 500_000,
      accountId: SYS.cash,
      contact: 'Rina',
      counter: 'wallet',
      description: 'Pinjaman',
    });
    book = d1;
    const debt = debtInfos(book, '9999-12-31')[0];

    const lockedDraft = initTxDraft(book, undefined, { type: 'expense', date: '2026-02-15', amount: 20_000, accountId: SYS.cash, categoryId: 'acc-food' });
    const lockErr = validateTxDraft(lockedDraft, {
      debt: null,
      remainingForEdit: 0,
      editingSettled: 0,
      firstPayment: '',
      lockDate: '2026-02-28',
      lockedEdit: false,
    });
    expect(lockErr.date).toMatch(/dikunci/i);

    const sameTransfer = initTxDraft(book, undefined, { type: 'transfer', date: '2026-03-10', amount: 100_000, accountId: SYS.cash, toAccountId: SYS.cash });
    const trErr = validateTxDraft(sameTransfer, {
      debt: null,
      remainingForEdit: 0,
      editingSettled: 0,
      firstPayment: '',
      lockedEdit: false,
    });
    expect(trErr.toAccountId).toMatch(/berbeda/i);

    const overPay = initTxDraft(book, undefined, { type: 'payable_pay', date: '2026-02-20', amount: 600_000, accountId: SYS.cash, parentId: payable.id });
    const payErr = validateTxDraft(overPay, {
      debt,
      remainingForEdit: debt.remaining,
      editingSettled: 0,
      firstPayment: '',
      lockedEdit: false,
    });
    expect(payErr.date).toMatch(/Sebelum hutang/i);
    expect(payErr.amount).toMatch(/Melebihi sisa/i);
  });

  it('detects refund polarity, wallet overdraft warnings, and duplicate entries', () => {
    let book = emptyData();
    book = addTxTo(book, { type: 'opening', date: '2026-01-01', amount: 100_000, accountId: SYS.cash, description: '' }).data;
    book = addTxTo(book, { type: 'expense', date: '2026-03-05', amount: 40_000, accountId: SYS.cash, categoryId: 'acc-food', description: 'Kopi' }).data;

    expect(isRefundIn(book, 'income', 'acc-food')).toBe(true);
    expect(isRefundIn(book, 'expense', 'acc-salary')).toBe(true);
    expect(isRefundIn(book, 'expense', 'acc-food')).toBe(false);

    const overdraftDraft = initTxDraft(book, undefined, { type: 'expense', date: '2026-03-06', amount: 90_000, accountId: SYS.cash, categoryId: 'acc-food' });
    const preview = journalizeTx({ ...draftToTx(overdraftDraft), id: '__draft', ref: 'BARU', createdAt: 0, updatedAt: 0 }, makeCtx(book));
    const warn = checkOverdraftWarning(book, preview);
    expect(warn).not.toBeNull();
    expect(warn!.after).toBe(-30_000);

    const dupDraft = initTxDraft(book, undefined, { type: 'expense', date: '2026-03-05', amount: 40_000, accountId: SYS.cash, categoryId: 'acc-food' });
    expect(findDuplicateTx(book, dupDraft)).not.toBeNull();
  });

  it('detects overdraft when lowering an edited income and validates stockQty when a stock item is selected', () => {
    let book = emptyData();
    const { data: d1, tx: inc } = addTxTo(book, {
      type: 'income',
      date: '2026-03-01',
      amount: 10_000_000,
      accountId: SYS.cash,
      categoryId: 'acc-salary',
      description: 'Gaji',
    });
    book = addTxTo(d1, { type: 'expense', date: '2026-03-02', amount: 9_000_000, accountId: SYS.cash, categoryId: 'acc-food', description: 'Sewa' }).data;
    const lowered = initTxDraft(book, inc);
    lowered.amount = 5_000_000;
    const preview = journalizeTx({ ...draftToTx(lowered), id: inc.id, ref: inc.ref, createdAt: inc.createdAt, updatedAt: inc.updatedAt }, makeCtx(book));
    const warn = checkOverdraftWarning(book, preview, inc);
    expect(warn).not.toBeNull();
    expect(warn!.after).toBe(-4_000_000);

    const stockSale = initTxDraft(book, undefined, { type: 'income', date: '2026-03-03', amount: 50_000, accountId: SYS.cash, categoryId: 'acc-business' });
    stockSale.stockItemId = 'stk-1';
    stockSale.stockQty = 0;
    const errs = validateTxDraft(stockSale, { debt: null, remainingForEdit: 0, editingSettled: 0, firstPayment: '', lockedEdit: false });
    expect(errs.stockQty).toBeTruthy();
  });

  it('derives form field visibility cleanly via txFormLayout', () => {
    expect(txFormLayout({ mode: 'income', sub: 'new', counter: 'wallet', refund: false })).toMatchObject({
      isFlow: true,
      categorySide: 'revenue',
      showWallet: true,
      showStockSale: true,
      positiveTone: true,
    });
    expect(txFormLayout({ mode: 'income', sub: 'new', counter: 'wallet', refund: true })).toMatchObject({
      categorySide: 'expense',
      showStockSale: false,
      showQuickCats: false,
    });
    expect(txFormLayout({ mode: 'payable', sub: 'new', counter: 'category', refund: false })).toMatchObject({
      isDebtNew: true,
      showDebtCategory: true,
      categorySide: 'expense',
      showWallet: false,
    });
    expect(txFormLayout({ mode: 'receivable', sub: 'writeoff', counter: 'wallet', refund: false })).toMatchObject({
      isDebtSettle: true,
      showWallet: false,
      showInterest: false,
    });
  });
});
