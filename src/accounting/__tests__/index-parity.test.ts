import { describe, expect, it } from 'vitest';
import { addDays, round2 } from '../../lib/format';
import { emptyData, normalizeData } from '../normalize';
import { sumByAccount } from '../engine';
import {
  accountBalanceSeries,
  activity,
  balancesAt,
  cashSeries,
  getBooks,
  ledger,
  monthlySeries,
  netIncome,
  periodFlow,
  positionAt,
  worksheet,
} from '../reports';
import { checkIntegrity } from '../integrity';
import type { Transaction } from '../types';

const refRound2 = (n: number): number => {
  if (!Number.isFinite(n)) return 0;
  const abs = Math.abs(n);
  if (abs < 1e-6) return 0;
  const r = abs < 1e15 ? Number(`${Math.round(Number(`${abs}e2`))}e-2`) : abs;
  return Math.sign(n) * r || 0;
};

describe('round2 parity', () => {
  it('matches exponential string rounding across integers, float noise, and half-ties', () => {
    const cases = [
      0, -0, NaN, Infinity, -Infinity, 1e-7, -1e-7,
      10000.005, -10000.005, 1.005, -1.005, 35.855, 2.345, -2.345,
      108092830.85000001, 99863659.10000001, 999999999.005,
      50000, -14750000, 0.0049999, 0.005, 0.1 + 0.2, 1e15 + 0.5,
    ];
    for (const v of cases) {
      expect(Object.is(round2(v), refRound2(v))).toBe(true);
    }
  });
});

describe('indexed Books parity across checkpoint boundaries (>256 entries)', () => {
  function buildMultiBlockBook() {
    const d = emptyData();
    const txs: Transaction[] = [
      { id: 'open-1', type: 'opening', date: '2025-01-01', amount: 50_000_000, accountId: 'acc-cash', description: '', ref: 'SA/2025/01/0001', createdAt: 1, updatedAt: 1 },
    ];
    for (let i = 0; i < 320; i++) {
      const date = addDays('2025-01-02', i * 2);
      const isInc = i % 5 === 0;
      txs.push({
        id: `t-${i}`,
        type: isInc ? 'income' : 'expense',
        date,
        amount: isInc ? 1_250_000.5 : 42_350.25 + (i % 7) * 0.1,
        accountId: 'acc-cash',
        categoryId: isInc ? 'acc-salary' : i % 2 === 0 ? 'acc-food' : 'acc-transport',
        description: `Tx ${i}`,
        ref: `${isInc ? 'BKM' : 'BKK'}/${date.slice(0, 4)}/${date.slice(5, 7)}/${String(i + 1).padStart(4, '0')}`,
        createdAt: 1000 + i * 100_000,
        updatedAt: 1000 + i * 100_000,
      });
    }
    txs.push({
      id: 'adj-1',
      type: 'journal',
      adjusting: true,
      date: '2026-06-30',
      amount: 150_000,
      description: 'Accrual',
      ref: 'JP/2026/06/0001',
      lines: [
        { accountId: 'acc-utilities', debit: 150_000, credit: 0 },
        { accountId: 'acc-accrued', debit: 0, credit: 150_000 },
      ],
      createdAt: 999_999_999,
      updatedAt: 999_999_999,
    });
    d.transactions = txs;
    return d;
  }

  it('balancesAt, activity, netIncome, monthlySeries, ledger, cashSeries, and worksheet match brute-force sums', () => {
    const d = buildMultiBlockBook();
    const b = getBooks(d);
    expect(b.entries.length).toBeGreaterThan(256);

    for (const dt of ['2025-01-01', '2025-06-15', '2025-12-31', '2026-06-30', '2026-12-31']) {
      const fast = balancesAt(b, dt);
      const brute = sumByAccount(b.entries, { to: dt });
      expect(fast.size).toBe(brute.size);
      for (const [k, v] of brute) {
        expect(fast.get(k)?.d).toBeCloseTo(v.d, 6);
        expect(fast.get(k)?.c).toBeCloseTo(v.c, 6);
      }
    }

    const act = activity(b, '2026-01-01', '2026-06-30');
    const bruteAct = sumByAccount(b.entries, { from: '2026-01-01', to: '2026-06-30' });
    expect(act.size).toBe(bruteAct.size);
    for (const [k, v] of bruteAct) {
      expect(act.get(k)?.d).toBeCloseTo(v.d, 6);
      expect(act.get(k)?.c).toBeCloseTo(v.c, 6);
    }

    const series = monthlySeries(b, '2026-08', 12, '2026-06-15');
    for (const pt of series) {
      const from = `${pt.month}-01`;
      const monthEnd = addDays(`${pt.month}-01`, 27);
      const to = pt.partial ? '2026-06-15' : monthEnd.slice(0, 7) === pt.month ? pt.month + '-' + String(new Date(Number(pt.month.slice(0, 4)), Number(pt.month.slice(5, 7)), 0).getDate()).padStart(2, '0') : monthEnd;
      const pf = periodFlow(b, from, to);
      const pos = positionAt(b, to);
      expect(pt.income).toBe(pf.income);
      expect(pt.expense).toBe(pf.expense);
      expect(pt.netWorth).toBe(pos.netWorth);
    }

    const cashLed = ledger(b, 'acc-cash', '2026-01-01', '2026-06-30')!;
    const foodLed = ledger(b, 'acc-food', '2026-03-01', '2026-06-30')!;
    expect(cashLed.opening).toBe(positionAt(b, '2025-12-31').cash);
    expect(foodLed.opening).toBe(round2(activity(b, '2026-01-01', '2026-02-28').get('acc-food')?.d ?? 0));

    const cs = cashSeries(b, 30, '2026-06-30');
    expect(cs[cs.length - 1].balance).toBe(positionAt(b, '2026-06-30').cash);
    const as = accountBalanceSeries(b, 'acc-cash', 30, '2026-06-30');
    expect(as[as.length - 1]).toBe(positionAt(b, '2026-06-30').cash);

    const ws = worksheet(b, { from: '2026-01-01', to: '2026-06-30', label: 'H1' }, 'E');
    expect(ws.checks?.every((c) => c.ok)).toBe(true);
    expect(netIncome(b, '2026-01-01', '2026-06-30')).toBe(periodFlow(b, '2026-01-01', '2026-06-30').net);
    expect(checkIntegrity(d)).toEqual([]);
  });

  it('normalizeData fills missing refs sequentially without duplicates', () => {
    const d = emptyData();
    d.transactions = [
      { id: 'a', type: 'expense', date: '2026-05-01', amount: 1000, accountId: 'acc-cash', categoryId: 'acc-food', description: '', ref: 'BKK/2026/05/0003', createdAt: 1, updatedAt: 1 },
      { id: 'b', type: 'expense', date: '2026-05-02', amount: 1000, accountId: 'acc-cash', categoryId: 'acc-food', description: '', ref: '', createdAt: 2, updatedAt: 2 },
      { id: 'c', type: 'expense', date: '2026-05-03', amount: 1000, accountId: 'acc-cash', categoryId: 'acc-food', description: '', ref: '', createdAt: 3, updatedAt: 3 },
    ];
    const out = normalizeData(d);
    expect(out.transactions.map((t) => t.ref)).toEqual(['BKK/2026/05/0003', 'BKK/2026/05/0004', 'BKK/2026/05/0005']);
  });
});
