import { describe, expect, it } from 'vitest';
import { ALL_TIME_FROM, ALL_TIME_TO, describePeriod, previousPeriod, resolveBounds, resolvePreset } from '../periods';

describe('periods module', () => {
  it('resolves presets cleanly including Q1 and fiscal year', () => {
    expect(resolvePreset('this_quarter', 1, '2026-02-15')).toEqual({
      preset: 'this_quarter',
      from: '2026-01-01',
      to: '2026-03-31',
    });
    expect(resolvePreset('last_quarter', 1, '2026-02-15')).toEqual({
      preset: 'last_quarter',
      from: '2025-10-01',
      to: '2025-12-31',
    });
    expect(resolvePreset('fiscal_year', 4, '2026-02-15')).toEqual({
      preset: 'fiscal_year',
      from: '2025-04-01',
      to: '2026-03-31',
    });
  });

  it('unwraps all-time bounds without leaking sentinel dates', () => {
    const dated = [{ date: '2025-07-10' }, { date: '2026-01-05' }, { date: '2025-03-01' }];
    const all = resolvePreset('all', 1, '2026-05-01');
    expect(all.from).toBe(ALL_TIME_FROM);
    expect(all.to).toBe(ALL_TIME_TO);

    expect(resolveBounds(all, dated, '2026-05-01')).toEqual({ from: '2025-03-01', to: '2026-05-01' });
    expect(resolveBounds(all, dated, '2026-05-01', { toMode: 'max' })).toEqual({ from: '2025-03-01', to: '2026-01-05' });
    expect(resolveBounds(all, [], '2026-05-01')).toEqual({ from: '2026-05-01', to: '2026-05-01' });
    expect(resolveBounds({ from: '2026-01-01', to: '2026-01-31' }, dated, '2026-05-01')).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
  });

  it('describes presets and computes previous comparison period', () => {
    expect(describePeriod(resolvePreset('all'))).toBe('Semua waktu');
    expect(describePeriod({ preset: 'month', from: '2026-02-01', to: '2026-02-28' })).toMatch(/Februari 2026/i);
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});
