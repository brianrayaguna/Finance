import { describe, expect, it } from 'vitest';
import { ALL_KPI } from '../dashboardLayout';
import {
  KPI_DEST,
  budgetDetailUrl,
  budgetPageUrl,
  debtDetailUrl,
  debtTabUrl,
  isValidMonth,
  parseBudgetRouteParams,
  parseDebtRouteParams,
  parseTxKindParam,
  txKindUrl,
} from '../dashboardLinks';

describe('dashboardLinks', () => {
  it('memetakan seluruh 10 metrik KPI ke rute tujuan yang valid', () => {
    for (const metric of ALL_KPI) {
      const url = KPI_DEST[metric]('2026-04');
      expect(url.startsWith('/')).toBe(true);
    }
    expect(KPI_DEST.income('2026-04')).toBe('/transaksi?tipe=in&bulan=2026-04');
    expect(KPI_DEST.expense('2026-04')).toBe('/transaksi?tipe=out&bulan=2026-04');
    expect(KPI_DEST.budgetLeft('2026-04')).toBe('/anggaran?bulan=2026-04');
    expect(KPI_DEST.liabilities('2026-04')).toBe('/hutang-piutang?tab=payable');
    expect(KPI_DEST.receivables('2026-04')).toBe('/hutang-piutang?tab=receivable');
  });

  it('membangun dan memvalidasi parameter rute anggaran', () => {
    const url = budgetDetailUrl('exp:acc-food', '2026-04');
    expect(url).toBe('/anggaran?rinci=exp%3Aacc-food&bulan=2026-04');
    expect(budgetPageUrl('2026-04')).toBe('/anggaran?bulan=2026-04');

    const parsed = parseBudgetRouteParams(new URLSearchParams(url.split('?')[1]), '', '2026-12');
    expect(parsed).toEqual({
      tab: 'monthly',
      month: '2026-04',
      sheetKey: 'exp:acc-food',
      hasTransient: true,
    });

    const futureBlocked = parseBudgetRouteParams(new URLSearchParams('bulan=2028-01&rinci=exp:a'), '', '2026-12');
    expect(futureBlocked.month).toBeUndefined();
    expect(futureBlocked.sheetKey).toBe('exp:a');

    const targetHash = parseBudgetRouteParams(new URLSearchParams(), '#target', '2026-12');
    expect(targetHash).toEqual({ tab: 'goals', month: undefined, sheetKey: undefined, hasTransient: false });

    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-00')).toBe(false);
    expect(isValidMonth('abc')).toBe(false);
  });

  it('membangun dan memvalidasi parameter rute hutang-piutang', () => {
    expect(debtDetailUrl('tx-123')).toBe('/hutang-piutang?id=tx-123');
    expect(debtTabUrl('payable')).toBe('/hutang-piutang?tab=payable');

    expect(parseDebtRouteParams(new URLSearchParams('tab=receivable&id=tx-9'))).toEqual({
      tab: 'receivable',
      drawerId: 'tx-9',
      hasTransient: true,
    });
    expect(parseDebtRouteParams(new URLSearchParams('tab=invalid&id=   '))).toEqual({
      tab: undefined,
      drawerId: undefined,
      hasTransient: true,
    });
  });

  it('memvalidasi parameter tipe transaksi pada URL', () => {
    expect(txKindUrl('out', '2026-04')).toBe('/transaksi?tipe=out&bulan=2026-04');
    expect(txKindUrl('in', 'invalid')).toBe('/transaksi?tipe=in');
    expect(parseTxKindParam('in')).toBe('in');
    expect(parseTxKindParam('out')).toBe('out');
    expect(parseTxKindParam('bogus')).toBeNull();
    expect(parseTxKindParam(null)).toBeNull();
  });
});
