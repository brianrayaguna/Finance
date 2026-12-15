import { describe, expect, it } from 'vitest';
import { buildSampleData } from '../../store/sample';
import { emptyData } from '../../store/data';
import { SYS } from '../coa';
import { addTxTo } from '../book';
import { getBooks, monthlySeries, periodFlow, ratios } from '../reports';
import { endOfMonth, todayISO } from '../../lib/format';

const books = getBooks(buildSampleData(emptyData().profile));
const today = todayISO();
const thisMonth = today.slice(0, 7);

describe('deret bulanan & periodFlow', () => {
  it('menandai bulan berjalan sebagai belum lengkap, bulan lalu sebagai lengkap', () => {
    const s = monthlySeries(books, thisMonth, 3, today);
    const last = s[s.length - 1];
    expect(last.month).toBe(thisMonth);
    expect(last.partial).toBe(endOfMonth(thisMonth + '-01') > today);
    for (const m of s.slice(0, -1)) expect(m.partial).toBe(false);
  });

  it('tidak menandai bulan berjalan bila "hari ini" sudah melewati akhir bulan', () => {
    const s = monthlySeries(books, thisMonth, 1, endOfMonth(thisMonth + '-01'));
    expect(s[0].partial).toBe(false);
  });

  it('periodFlow sama dengan titik deret untuk satu bulan penuh', () => {
    const prev = monthlySeries(books, thisMonth, 2, today)[0];
    const f = periodFlow(books, prev.month + '-01', endOfMonth(prev.month + '-01'));
    expect(f).toEqual({ income: prev.income, expense: prev.expense, net: prev.net });
  });

  it('rentang sebagian tidak melebihi bulan penuhnya', () => {
    const prev = monthlySeries(books, thisMonth, 2, today)[0];
    const half = periodFlow(books, prev.month + '-01', prev.month + '-10');
    expect(half.expense).toBeLessThanOrEqual(prev.expense + 0.01);
  });

  it('tidak membocorkan saldo transaksi setelah today saat seluruh rentang berada di masa depan', () => {
    let d = emptyData();
    d = addTxTo(d, { type: 'income', date: '2026-06-25', amount: 1_000_000, accountId: SYS.cash, categoryId: 'acc-salary', description: 'Gaji' }).data;
    const pts = monthlySeries(getBooks(d), '2026-07', 1, '2026-06-15');
    expect(pts[0].cash).toBe(0);
    expect(pts[0].netWorth).toBe(0);
  });

  it('rasio mengembalikan null (status na) ketika penyebut bernilai negatif atau nol', () => {
    let d = emptyData();
    d = addTxTo(d, { type: 'expense', date: '2026-03-01', amount: 2_000_000, accountId: SYS.cash, categoryId: 'acc-food', description: 'Belanja' }).data;
    d = addTxTo(d, { type: 'payable_new', date: '2026-03-02', amount: 5_000_000, counter: 'opening', contact: 'Bank', description: 'Hutang' }).data;
    const rs = ratios(getBooks(d), { from: '2026-03-01', to: '2026-03-31', label: 'Mar 2026' });
    const byId = new Map(rs.map((r) => [r.id, r]));
    expect(byId.get('wealth_liquidity')?.status).toBe('na');
    expect(byId.get('debt_to_asset')?.status).toBe('na');
    expect(byId.get('roa')?.status).toBe('na');
  });
});
