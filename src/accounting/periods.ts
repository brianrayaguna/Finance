import {
  addDays,
  addMonths,
  daysBetween,
  endOfMonth,
  endOfYear,
  fiscalYearStart,
  formatDate,
  formatMonth,
  monthsBetween,
  periodLabel,
  startOfMonth,
  startOfYear,
  todayISO,
} from '../lib/format';

export interface Period {
  from: string;
  to: string;
  label: string;
}

export type PresetKey =
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'last_quarter'
  | 'ytd'
  | 'this_year'
  | 'last_year'
  | 'fiscal_year'
  | 'last_30'
  | 'last_90'
  | 'all'
  | 'custom'
  | 'month';

export interface PeriodValue {
  preset: PresetKey;
  from: string;
  to: string;
}

export const ALL_TIME_FROM = '1900-01-01';
export const ALL_TIME_TO = '2999-12-31';

export const PERIOD_PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'this_month', label: 'Bulan ini' },
  { key: 'last_month', label: 'Bulan lalu' },
  { key: 'this_quarter', label: 'Kuartal ini' },
  { key: 'last_quarter', label: 'Kuartal lalu' },
  { key: 'ytd', label: 'Tahun berjalan (YTD)' },
  { key: 'this_year', label: 'Tahun ini' },
  { key: 'last_year', label: 'Tahun lalu' },
  { key: 'fiscal_year', label: 'Tahun buku berjalan' },
  { key: 'last_30', label: '30 hari terakhir' },
  { key: 'last_90', label: '90 hari terakhir' },
  { key: 'all', label: 'Semua waktu' },
];

const quarterStart = (iso: string) => {
  const m = Number(iso.slice(5, 7));
  const q = Math.floor((m - 1) / 3) * 3 + 1;
  return `${iso.slice(0, 4)}-${String(q).padStart(2, '0')}-01`;
};

export function resolvePreset(p: PresetKey, fyStartMonth = 1, today = todayISO()): PeriodValue {
  switch (p) {
    case 'this_month':
      return { preset: p, from: startOfMonth(today), to: endOfMonth(today) };
    case 'last_month': {
      const f = startOfMonth(addMonths(today, -1));
      return { preset: p, from: f, to: endOfMonth(f) };
    }
    case 'this_quarter': {
      const f = quarterStart(today);
      return { preset: p, from: f, to: endOfMonth(addMonths(f, 2)) };
    }
    case 'last_quarter': {
      const f = addMonths(quarterStart(today), -3);
      return { preset: p, from: f, to: endOfMonth(addMonths(f, 2)) };
    }
    case 'ytd':
      return { preset: p, from: startOfYear(today), to: today };
    case 'this_year':
      return { preset: p, from: startOfYear(today), to: endOfYear(today) };
    case 'last_year': {
      const y = String(Number(today.slice(0, 4)) - 1);
      return { preset: p, from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case 'fiscal_year': {
      const f = fiscalYearStart(today, fyStartMonth);
      return { preset: p, from: f, to: addDays(addMonths(f, 12), -1) };
    }
    case 'last_30':
      return { preset: p, from: addDays(today, -29), to: today };
    case 'last_90':
      return { preset: p, from: addDays(today, -89), to: today };
    case 'all':
      return { preset: p, from: ALL_TIME_FROM, to: ALL_TIME_TO };
    default:
      return { preset: 'this_month', from: startOfMonth(today), to: endOfMonth(today) };
  }
}

export function describePeriod(v: PeriodValue): string {
  if (v.preset === 'all') return 'Semua waktu';
  if (v.preset === 'month') return formatMonth(v.from.slice(0, 7));
  const p = PERIOD_PRESETS.find((x) => x.key === v.preset);
  if (p && v.preset !== 'custom') return p.label;
  return periodLabel(v.from, v.to);
}

/**
 * Mengurai rentang periode (termasuk preset `'all'`) menjadi tanggal konkret berdasarkan data bertanggal.
 * `toMode: 'today'` (bawaan untuk laporan/daftar) memakai `today` sebagai batas atas; `'max'` memakai tanggal terbaru di data.
 */
export function resolveBounds(
  range: { from: string; to: string; preset?: PresetKey },
  dated: readonly { date: string }[],
  today = todayISO(),
  opts: { toMode?: 'today' | 'max' } = {},
): { from: string; to: string } {
  const openStart = range.preset === 'all' || range.from === ALL_TIME_FROM;
  const openEnd = range.preset === 'all' || range.to === ALL_TIME_TO;
  let minDate = '';
  let maxDate = '';
  if (openStart || (openEnd && opts.toMode === 'max')) {
    for (const item of dated) {
      if (!minDate || item.date < minDate) minDate = item.date;
      if (!maxDate || item.date > maxDate) maxDate = item.date;
    }
  }
  const from = openStart ? minDate || today : range.from;
  const to = openEnd ? (opts.toMode === 'max' ? maxDate || today : today) : range.to;
  return { from, to };
}

/** Periode pembanding dengan panjang yang sama tepat sebelum periode aktif. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  // periode panjang (> 1 kuartal) atau tahun berjalan parsial: bandingkan dengan periode yang sama tahun lalu
  const partialYtd = from.slice(5) === '01-01' && to.slice(5, 7) !== '01' && to !== endOfMonth(to);
  if (daysBetween(from, to) > 95 || partialYtd) {
    const f = addMonths(from, -12);
    const t = to === endOfMonth(to) ? endOfMonth(addMonths(to, -12)) : addMonths(to, -12);
    return { from: f, to: t };
  }
  const monthAligned = from === startOfMonth(from) && to === endOfMonth(to);
  if (monthAligned) {
    const k = monthsBetween(from, to).length;
    const f = addMonths(from, -k);
    return { from: f, to: endOfMonth(addMonths(f, k - 1)) };
  }
  const len = daysBetween(from, to);
  const t = addDays(from, -1);
  return { from: addDays(t, -len), to: t };
}

export function shortLabel(from: string, to: string): string {
  if (from === startOfMonth(from) && to === endOfMonth(from) && from.slice(0, 7) === to.slice(0, 7)) return formatMonth(from.slice(0, 7), true);
  if (from.endsWith('-01-01') && to.endsWith('-12-31') && from.slice(0, 4) === to.slice(0, 4)) return from.slice(0, 4);
  if (from.slice(0, 4) === to.slice(0, 4) && from === startOfMonth(from) && to === endOfMonth(to))
    return `${formatMonth(from.slice(0, 7), true).split(' ')[0]}–${formatMonth(to.slice(0, 7), true)}`;
  return `${formatDate(from)} – ${formatDate(to)}`;
}

export function makePeriods(from: string, to: string, compare: boolean): Period[] {
  const cur: Period = { from, to, label: shortLabel(from, to) };
  if (!compare) return [{ ...cur, label: periodLabel(from, to) }];
  const p = previousPeriod(from, to);
  return [cur, { ...p, label: shortLabel(p.from, p.to) }];
}

export function makeDates(to: string, compare: boolean, from?: string): { to: string; label: string }[] {
  const cur = { to, label: formatDate(to) };
  if (!compare) return [{ ...cur, label: formatDate(to, 'long') }];
  const prevTo = from ? addDays(from, -1) : endOfMonth(addMonths(to, -1));
  return [cur, { to: prevTo, label: formatDate(prevTo) }];
}
