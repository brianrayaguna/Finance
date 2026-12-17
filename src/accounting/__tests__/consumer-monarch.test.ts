import { describe, expect, it } from 'vitest';
import {
  addTxTo,
  adjustAccountBalanceHiddenIn,
  applyRuleToExistingIn,
  recordRecurringOccurrenceIn,
  renameMerchantIn,
  setBudgetRolloverIn,
  skipRecurringOccurrenceIn,
  splitTransactionIn,
  upsertBudgetIn,
  upsertRecurringIn,
  upsertRuleIn,
} from '../book';
import { getBooks } from '../books';
import { checkIntegrity } from '../integrity';
import { incomeStatement } from '../reports';
import { emptyData, normalizeData } from '../normalize';
import { SYS } from '../coa';
import {
  consumerCashFlow,
  consumerCashFlowDrilldown,
  consumerMonthlyBudget,
  consumerWalletOverview,
  evaluateRulesForNewTx,
  previewRuleMatches,
  recurringMonthSummary,
} from '../consumer';

describe('mesin konsumen Monarch & invarian akuntansi', () => {
  it('pisah transaksi mengganti transaksi asal secara atomik dan menjaga keseimbangan jurnal', () => {
    let d = emptyData();
    const added = addTxTo(d, {
      type: 'expense',
      date: '2026-12-10',
      amount: 300_000,
      accountId: SYS.cash,
      categoryId: 'acc-groceries',
      merchant: 'Superindo',
      description: 'Belanja rumah',
    });
    d = added.data;

    // Gagal jika jumlah tidak sama
    expect(
      splitTransactionIn(d, added.tx.id, [
        { amount: 100_000, categoryId: 'acc-groceries' },
        { amount: 100_000, categoryId: 'acc-food' },
      ]),
    ).toBeNull();

    const res = splitTransactionIn(d, added.tx.id, [
      { amount: 180_000, categoryId: 'acc-groceries', merchant: 'Superindo', tags: ['Dapur'] },
      { amount: 120_000, categoryId: 'acc-food', merchant: 'Superindo', needsReview: true },
    ]);
    expect(res).not.toBeNull();
    expect(res!.created).toHaveLength(2);
    expect(res!.created[0].splitGroupId).toBe(res!.created[1].splitGroupId);
    expect(res!.data.transactions.some((t) => t.id === added.tx.id)).toBe(false);

    const issues = checkIntegrity(res!.data);
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0);
  });

  it('aturan transaksi & ubah nama merchant otomatis melewati transaksi pada periode terkunci', () => {
    let d = emptyData();
    d = addTxTo(d, {
      type: 'expense',
      date: '2026-11-15',
      amount: 50_000,
      accountId: SYS.cash,
      categoryId: 'acc-shopping',
      merchant: 'Kopi Kenangan',
      description: 'Kopi Kenangan',
    }).data;
    d = addTxTo(d, {
      type: 'expense',
      date: '2026-12-10',
      amount: 45_000,
      accountId: SYS.cash,
      categoryId: 'acc-shopping',
      merchant: 'Kopi Kenangan',
      description: 'Kopi Kenangan',
    }).data;
    d = { ...d, profile: { ...d.profile, lockDate: '2026-11-30' } };

    const { data: dWithRule, rule } = upsertRuleIn(d, {
      name: 'Kopi -> Makan & Minum',
      active: true,
      match: { textContains: 'kopi', type: 'expense' },
      action: { renameMerchant: 'Kopi Kenangan ID', setCategoryId: 'acc-food', addTags: ['Kopi'], setNeedsReview: false },
    });

    const preview = previewRuleMatches(rule, dWithRule);
    expect(preview.matched).toHaveLength(1);
    expect(preview.skippedLockedCount).toBe(1);

    const applied = applyRuleToExistingIn(dWithRule, rule);
    expect(applied.updatedCount).toBe(1);
    expect(applied.skippedLockedCount).toBe(1);
    const decTx = applied.data.transactions.find((t) => t.date === '2026-12-10')!;
    const novTx = applied.data.transactions.find((t) => t.date === '2026-11-15')!;
    expect(decTx.categoryId).toBe('acc-food');
    expect(decTx.merchant).toBe('Kopi Kenangan ID');
    expect(decTx.tags).toEqual(['Kopi']);
    expect(novTx.categoryId).toBe('acc-shopping'); // terkunci, tidak berubah

    // Praisi transaksi baru
    const live = evaluateRulesForNewTx(
      { type: 'expense', merchant: 'Kopi sore', description: 'Kopi sore', accountId: SYS.cash, categoryId: 'acc-shopping', amount: 30_000 },
      applied.data.rules,
    );
    expect(live.matchedRuleNames).toEqual(['Kopi -> Makan & Minum']);
    expect(live.patch.categoryId).toBe('acc-food');

    // Rename merchant juga melewati transaksi terkunci
    const renamed = renameMerchantIn(d, 'Kopi Kenangan', 'Kenangan Coffee');
    expect(renamed.updatedCount).toBe(1);
    expect(renamed.skippedLockedCount).toBe(1);
  });

  it('tx.hidden disembunyikan dari Arus Kas konsumen namun tetap tercatat di laporan akuntansi formal', () => {
    let d = emptyData();
    d = addTxTo(d, {
      type: 'income',
      date: '2026-12-01',
      amount: 10_000_000,
      accountId: SYS.cash,
      categoryId: 'acc-salary',
      merchant: 'PT Maju',
      description: 'Gaji',
    }).data;
    d = addTxTo(d, {
      type: 'expense',
      date: '2026-12-05',
      amount: 2_000_000,
      accountId: SYS.cash,
      categoryId: 'acc-food',
      merchant: 'Resto',
      description: 'Makan',
    }).data;
    // Penyesuaian saldo tersembunyi
    d = adjustAccountBalanceHiddenIn(d, SYS.cash, 9_500_000, 8_000_000, '2026-12-10').data;

    const cf = consumerCashFlow(d, 'monthly', 'category', '2026-12', '2026-12-17');
    expect(cf.selected.income).toBe(10_000_000);
    expect(cf.selected.expense).toBe(2_000_000);
    expect(cf.selected.savings).toBe(8_000_000);

    // Drilldown merchant cocok 1:1
    const drill = consumerCashFlowDrilldown(d, {
      direction: 'expense',
      dimension: 'merchant',
      targetKey: 'resto',
      tf: 'monthly',
      selectedKey: '2026-12',
      anchorDate: '2026-12-17',
    });
    expect(drill.total).toBe(2_000_000);
    expect(drill.count).toBe(1);

    // Laporan Laba Rugi formal tetap memasukkan penyesuaian saldo (10 jt + 1.5 jt - 2 jt = 9.5 jt laba bersih)
    const books = getBooks(d);
    const pl = incomeStatement(books, [{ label: 'Des 2026', from: '2026-12-01', to: '2026-12-31' }], 'Pribadi');
    const netRow = pl.rows.find((r) => r.key === 't-net')?.values[0] ?? 0;
    expect(netRow).toBe(9_500_000);
  });

  it('hideFromNetWorth mengeluarkan saldo dari kekayaan bersih konsumen & penyebut persen aset', () => {
    let d = emptyData();
    d = {
      ...d,
      accounts: [
        ...d.accounts,
        { id: 'acc-b1', code: '1-1200', name: 'Bank Utama', type: 'asset', subtype: 'bank', icon: 'landmark', color: '#3B6A96', createdAt: 1 },
        { id: 'acc-b2', code: '1-1210', name: 'Titipan Orang Tua', type: 'asset', subtype: 'bank', icon: 'landmark', color: '#3B6A96', hideFromNetWorth: true, createdAt: 2 },
      ],
    };
    d = addTxTo(d, { type: 'opening', date: '2026-12-01', amount: 10_000_000, accountId: 'acc-b1', description: '' }).data;
    d = addTxTo(d, { type: 'opening', date: '2026-12-01', amount: 50_000_000, accountId: 'acc-b2', description: '' }).data;

    const overview = consumerWalletOverview(getBooks(d), '2026-12-17');
    expect(overview.netWorth).toBe(10_000_000);
    expect(overview.totalAssets).toBe(10_000_000);
    expect(overview.groups[0].sharePct).toBeCloseTo(100, 1);
  });

  it('anggaran bulanan menghitung Sisa untuk dianggarkan, Flex group budget, dan rollover tanpa menggeser Left to Budget', () => {
    let d = upsertBudgetIn(emptyData(), { kind: 'income', categoryId: 'acc-salary' }, 10_000_000);
    d = upsertBudgetIn(d, { kind: 'expense', categoryId: 'acc-housing' }, 3_000_000);
    d = upsertBudgetIn(d, { kind: 'expense', categoryId: 'acc-food' }, 2_000_000);
    d = setBudgetRolloverIn(d, { kind: 'expense', categoryId: 'acc-food' }, true, '2026-11');

    // November: makan terpakai 1.400.000 -> sisa 600.000 terbawa ke Desember
    d = addTxTo(d, { type: 'expense', date: '2026-11-12', amount: 1_400_000, accountId: SYS.cash, categoryId: 'acc-food', description: 'Makan Nov' }).data;
    // Desember: makan terpakai 500.000
    d = addTxTo(d, { type: 'expense', date: '2026-12-05', amount: 500_000, accountId: SYS.cash, categoryId: 'acc-food', description: 'Makan Des' }).data;

    const dec = consumerMonthlyBudget(d, '2026-12');
    expect(dec.plannedIncome).toBe(10_000_000);
    expect(dec.plannedExpense).toBe(5_000_000);
    expect(dec.leftToBudget).toBe(5_000_000); // rollover tidak mengubah Left to Budget bulanan

    const flex = dec.groups.find((g) => g.group === 'flexible')!;
    const foodRow = flex.budgetedRows.find((r) => r.target.kind === 'expense' && r.target.categoryId === 'acc-food')!;
    expect(foodRow.rolloverEnabled).toBe(true);
    expect(foodRow.rolloverCarry).toBe(600_000);
    expect(foodRow.remaining).toBe(2_100_000); // 2.000.000 + 600.000 - 500.000

    // Flex Group Budget menggantikan total kategori grup Fleksibel
    const withFlex = upsertBudgetIn(d, { kind: 'group', group: 'flexible' }, 4_000_000);
    const decFlex = consumerMonthlyBudget(withFlex, '2026-12');
    expect(decFlex.plannedExpense).toBe(7_000_000); // 3 jt fixed + 4 jt flexible group
    expect(decFlex.leftToBudget).toBe(3_000_000);
  });

  it('proyeksi transaksi rutin, pencatatan, dan lewati jadwal bekerja konsisten', () => {
    let d = emptyData();
    const added = upsertRecurringIn(d, {
      name: 'Sewa apartemen',
      merchant: 'Apartemen Menteng',
      type: 'expense',
      amount: 3_500_000,
      frequency: 'monthly',
      nextDate: '2026-12-05',
      accountId: SYS.cash,
      categoryId: 'acc-housing',
      active: true,
    });
    d = added.data;

    const before = recurringMonthSummary(d, '2026-12', '2026-12-10');
    expect(before.occurrences).toHaveLength(1);
    expect(before.occurrences[0].status).toBe('overdue');
    expect(before.expenseTotal).toBe(3_500_000);
    expect(before.expensePaid).toBe(0);
    expect(before.dotsByDate['2026-12-05']?.expense).toBe(true);

    // Catat pembayaran rutin
    const recorded = recordRecurringOccurrenceIn(d, added.item.id, { date: '2026-12-05' })!;
    expect(recorded.tx.recurringId).toBe(added.item.id);
    expect(recorded.data.recurring[0].nextDate).toBe('2027-01-05');

    const after = recurringMonthSummary(recorded.data, '2026-12', '2026-12-10');
    expect(after.expensePaid).toBe(3_500_000);
    expect(after.expenseRemaining).toBe(0);

    // Lewati jadwal bulan berikutnya
    const skipped = skipRecurringOccurrenceIn(recorded.data, added.item.id, '2027-01-05');
    expect(skipped.recurring[0].nextDate).toBe('2027-02-05');
    const jan = recurringMonthSummary(skipped, '2027-01', '2027-01-01');
    expect(jan.occurrences).toHaveLength(0);

    // normalizeData menjaga recurring & rules
    const normalized = normalizeData(skipped);
    expect(normalized.recurring).toHaveLength(1);
  });
});
