/*
 * Wawasan otomatis untuk dasbor: kalimat singkat yang menyoroti perubahan penting
 * (kategori naik/turun, anggaran berisiko, tabungan, tagihan, saldo negatif, dana darurat).
 * Perbandingan bulan berjalan memakai rentang tanggal yang sama pada bulan lalu agar adil.
 */
import { addMonths, endOfMonth, formatMoney, formatPercent, startOfMonth } from '../lib/format';
import { CASH_SUBTYPES } from './coa';
import { activity, budgetVsActual, debtInfos, ratios, walletBalances, type Books } from './reports';

export type InsightTone = 'neg' | 'warn' | 'pos' | 'info';

export interface Insight {
  id: string;
  tone: InsightTone;
  text: string;
  to?: string;
}

const RANK: Record<InsightTone, number> = { neg: 0, warn: 1, pos: 2, info: 3 };

export function buildInsights(b: Books, month: string, today: string, limit = 5): Insight[] {
  const out: Insight[] = [];
  const push = (id: string, tone: InsightTone, text: string, to?: string) => out.push({ id, tone, text, to });
  const from = `${month}-01`;
  const monthEnd = endOfMonth(from);
  const isCur = month === today.slice(0, 7);
  if (from > today) return out;
  const to = isCur ? today : monthEnd;
  const pFrom = startOfMonth(addMonths(from, -1));
  const pTo = isCur ? addMonths(to, -1) : endOfMonth(pFrom);
  const cur = activity(b, from, to);
  const prev = activity(b, pFrom, pTo);
  const cmp = isCur ? 'dibanding periode yang sama bulan lalu' : 'dibanding bulan sebelumnya';

  // 1. Kategori beban yang berubah paling besar
  type Change = { name: string; id: string; diff: number; pct: number };
  let up: Change | null = null;
  let down: Change | null = null;
  let income = 0;
  let expense = 0;
  for (const a of b.accounts) {
    const x = cur.get(a.id);
    const y = prev.get(a.id);
    if (a.type === 'revenue') income += x ? x.c - x.d : 0;
    if (a.type !== 'expense') continue;
    const c = x ? x.d - x.c : 0;
    const p = y ? y.d - y.c : 0;
    expense += c;
    if (p <= 0) continue;
    const diff = c - p;
    const pct = diff / p;
    if (diff >= 100_000 && pct >= 0.2 && (!up || diff > up.diff)) up = { name: a.name, id: a.id, diff, pct };
    if (diff <= -100_000 && pct <= -0.2 && (!down || diff < down.diff)) down = { name: a.name, id: a.id, diff, pct };
  }
  if (up) push('cat-up', 'warn', `${up.name} naik ${formatPercent(up.pct, 0)} (+${formatMoney(up.diff)}) ${cmp}.`, `/transaksi?kategori=${up.id}&bulan=${month}`);
  if (down) push('cat-down', 'pos', `${down.name} turun ${formatPercent(-down.pct, 0)} — hemat ${formatMoney(-down.diff)} ${cmp}.`, `/transaksi?kategori=${down.id}&bulan=${month}`);

  // 2. Anggaran
  const lines = budgetVsActual(b, from, monthEnd, to).filter((l) => l.kind === 'expense' || l.activeInPeriod);
  const pace = isCur ? Number(today.slice(8)) / Number(monthEnd.slice(8)) : 1;
  const over = lines.filter((l) => l.used > 1);
  if (over.length)
    push(
      'budget-over',
      'neg',
      over.length === 1
        ? `Anggaran ${over[0].label} terlampaui ${formatMoney(-over[0].variance)}.`
        : `${over.length} anggaran terlampaui: ${over.slice(0, 3).map((l) => l.label).join(', ')}${over.length > 3 ? ', …' : ''}.`,
      '/anggaran',
    );
  if (isCur) {
    const risky = lines.filter((l) => l.used <= 1 && l.used >= 0.5 && l.used > pace + 0.15).sort((x, y) => y.used - x.used)[0];
    if (risky)
      push('budget-pace', 'warn', `Anggaran ${risky.label} sudah terpakai ${formatPercent(risky.used, 0)}, padahal bulan baru berjalan ${formatPercent(pace, 0)}.`, '/anggaran');
  }

  // 3. Tabungan
  if (income > 0) {
    const rate = (income - expense) / income;
    if (rate < 0) push('saving', 'neg', `Beban melebihi pendapatan sebesar ${formatMoney(expense - income)} pada ${isCur ? 'bulan ini' : 'bulan tersebut'}.`, '/laporan?r=laba-rugi');
    else if (rate >= 0.2) push('saving', 'pos', `Tingkat tabungan ${formatPercent(rate, 0)} — di atas sasaran 20%.`, '/laporan?r=rasio');
  }

  if (isCur) {
    // 4. Tagihan hutang yang segera jatuh tempo / lewat
    const debts = debtInfos(b.data, today).filter((d) => d.kind === 'payable' && d.remaining > 0.005);
    const pushDebts = (status: 'overdue' | 'due_soon', id: string, tone: InsightTone, label: string) => {
      const list = debts.filter((d) => d.status === status);
      if (list.length) push(id, tone, `${list.length} hutang ${label}, total ${formatMoney(list.reduce((s, d) => s + d.remaining, 0))}.`, '/hutang-piutang');
    };
    pushDebts('overdue', 'due-over', 'neg', 'lewat jatuh tempo');
    pushDebts('due_soon', 'due-soon', 'warn', 'jatuh tempo dalam 7 hari');

    // 5. Dompet bersaldo negatif (biasanya saldo awal belum diisi)
    const negative = walletBalances(b, today).filter((w) => CASH_SUBTYPES.includes(w.account.subtype) && !w.account.archived && w.balance < -0.005);
    for (const w of negative.slice(0, 2))
      push('neg-' + w.account.id, 'neg', `Saldo ${w.account.name} negatif (${formatMoney(w.balance)}) — isi saldo awal atau catat pemasukannya.`, '/dompet');

    // 6. Dana darurat
    const em = ratios(b, { from: startOfMonth(addMonths(today, -2)), to: today, label: '' }).find((r) => r.id === 'emergency_fund');
    if (em && em.value !== null && em.value >= 0 && em.value < 3)
      push('emergency', 'warn', `Dana darurat hanya cukup ${em.value.toFixed(1).replace('.', ',')} bulan beban tunai — sasaran minimal 3–6 bulan.`, '/laporan?r=rasio');
  }

  return out.sort((x, y) => RANK[x.tone] - RANK[y.tone]).slice(0, limit);
}
