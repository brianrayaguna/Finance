import { describe, expect, it } from 'vitest';
import { amountToDisplay, evaluateAmount, formatAmountString, normalizePasted, sanitizeAmount } from '../amount';
import { formatPercent, formatRatio, round2 } from '../format';

describe('input nominal', () => {
  it('kalkulator aman tanpa eval', () => {
    expect(evaluateAmount('1.250.000 + 25.000')).toBe(1_275_000);
    expect(evaluateAmount('100×3−50')).toBe(250);
    expect(evaluateAmount('(10+5)÷3')).toBe(5);
    expect(evaluateAmount('1.000/0')).toBeNull();
    expect(evaluateAmount('100+50/0')).toBeNull();
    expect(evaluateAmount('100++200')).toBeNull();
    expect(evaluateAmount('100)500')).toBeNull();
    expect(evaluateAmount('+500')).toBe(500);
    expect(evaluateAmount('1.000+')).toBe(1000);
  });

  it('format ribuan & desimal Indonesia', () => {
    expect(formatAmountString(sanitizeAmount('1250000,5'))).toBe('1.250.000,5');
    expect(sanitizeAmount('50.000')).toBe('50000');
    expect(amountToDisplay(-1250.5)).toBe('-1.250,5');
    expect(amountToDisplay(0)).toBe('');
    expect(() => amountToDisplay(1e21)).not.toThrow();
    expect(amountToDisplay(1e21)).toBe('');
    expect(() => amountToDisplay(1e22)).not.toThrow();
    expect(amountToDisplay(1e22)).toBe('');
  });

  it('menormalkan teks yang ditempel', () => {
    expect(normalizePasted('1250000.50')).toBe('1250000,50');
    expect(normalizePasted('1,250,000.75')).toBe('1250000,75');
    expect(normalizePasted('1,250,000.500')).toBe('1250000,50');
    expect(normalizePasted('1250.500')).toBe('1250,50');
    expect(normalizePasted('Rp 1.250.000')).toBe('1.250.000');
    expect(normalizePasted('IDR 15.000,5')).toBe('15.000,5');
    expect(normalizePasted('−1,250.50')).toBe('-1250,50');
    expect(normalizePasted('halo')).toBeNull();
  });

  it('evaluateAmount uses symmetric half-away-from-zero rounding and rejects overflow', () => {
    expect(evaluateAmount('-2,345')).toBe(-2.35);
    expect(evaluateAmount('1,005')).toBe(1.01);
    expect(evaluateAmount('100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000')).toBeNull();
  });
});

describe('formatRatio & round2', () => {
  it('memakai pemisah Indonesia dan membatasi desimal untuk angka besar', () => {
    expect(formatRatio(18.4321, 'x')).toBe('18,43x');
    expect(formatRatio(1446.27, 'x')).toBe('1.446x');
    expect(formatRatio(8.24, 'bulan')).toBe('8,2 bln');
    expect(formatRatio(null, 'x')).toBe('—');
    expect(formatRatio(-0.001, 'x')).toBe('0,00x');
    expect(formatRatio(-0.01, 'bulan')).toBe('0,0 bln');
    expect(formatPercent(-0.0001)).toBe('0%');
  });

  it('round2 preserves half-away-from-zero for IDR amounts >= 134M', () => {
    expect(round2(140_000_000.015)).toBe(140_000_000.02);
    expect(round2(-140_000_000.015)).toBe(-140_000_000.02);
    expect(round2(10_000_000_000.005)).toBe(10_000_000_000.01);
  });
});
