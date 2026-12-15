/*
 * Laporan keuangan yang diturunkan dari buku jurnal:
 * Laba Rugi, Neraca (Posisi Keuangan), Arus Kas (langsung + rekonsiliasi tidak langsung),
 * Perubahan Ekuitas, Neraca Saldo, Neraca Lajur, Jurnal Penutup, Rasio, Umur Hutang/Piutang, Anggaran.
 */
import { addDays, fiscalYearStart, formatDate, isZero, periodLabel, round2 } from '../lib/format';
import { compareCode, isPL, normalSide } from './coa';
import { lowerBoundDate, type DC } from './engine';
import { cashFlowStatement, periodColumns, periodSubtitle, reportRow as row, sumRows, valueColumns } from './cashFlow';
import { activity, bal, balancesAt, debtInfos, entriesForAccount, entryRange, netIncome, positionAt, retainedTarget, type Books } from './books';
import { budgetSummary, budgetVsActual, type DebtBudgetLine, type ExpenseBudgetLine } from './budgets';
import { makeDates, makePeriods, type Period } from './periods';
import type { Account, AccountSubtype, AppData, Report, ReportRow } from './types';

export * from './books';
export * from './budgets';
export * from './series';
export { cashFlowStatement } from './cashFlow';
export type { Period } from './periods';

/* ───────── Helpers for report building ───────── */

const nonZero = (vals: (number | null)[]) => vals.some((v) => v !== null && !isZero(v));
const addVec = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
const subVec = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const splitDC = (v: number): [number, number] => (v > 0 ? [v, 0] : [0, -v]);
const byCode = (x: { code?: string }, y: { code?: string }) => compareCode(x.code ?? '', y.code ?? '');
const accRowsFrom = (accounts: Account[], sub: AccountSubtype[], valOf: (a: Account) => number[], indent: number) =>
  accounts
    .filter((a) => sub.includes(a.subtype))
    .map((a) => ({ a, v: valOf(a) }))
    .filter((x) => nonZero(x.v))
    .map((x) => row('a-' + x.a.id, x.a.name, 'account', x.v, indent, { code: x.a.code, accountId: x.a.id }));

/* ───────── LAPORAN LABA RUGI ───────── */

export function incomeStatement(b: Books, periods: Period[], _entityName: string): Report {
  const n = periods.length;
  const empty = Array(n).fill(null);
  const acts = periods.map((p) => activity(b, p.from, p.to));
  const plAccounts = b.accounts.filter((a) => isPL(a));
  const val = (a: Account) =>
    acts.map((m) => {
      const x = m.get(a.id);
      return x ? (a.type === 'revenue' ? x.c - x.d : x.d - x.c) : 0;
    });
  const accRows = (sub: AccountSubtype[], indent = 1) => accRowsFrom(plAccounts, sub, val, indent);

  const rows: ReportRow[] = [];
  const rev = accRows(['operating_revenue']);
  const cogs = accRows(['cogs']);
  const opex = accRows(['operating_expense']);
  const orev = accRows(['other_revenue'], 2);
  const oexp = accRows(['other_expense'], 2);

  const pushSection = (id: string, title: string, subLabel: string, items: ReportRow[], blankKey?: string) => {
    const totals = sumRows(items, n);
    rows.push(row('sec-' + id, title, 'section', empty));
    rows.push(...items);
    rows.push(row('st-' + id, subLabel, 'subtotal', totals, 0, { formula: { plus: items.map((r) => r.key) } }));
    if (blankKey) rows.push(row(blankKey, '', 'blank', empty));
    return totals;
  };

  const tRev = pushSection('rev', 'PENDAPATAN', 'Jumlah Pendapatan Utama', rev, 'b1');
  let tCogs = Array(n).fill(0) as number[];
  let grossKey = 'st-rev';
  if (cogs.length) {
    tCogs = pushSection('cogs', 'HARGA POKOK PENJUALAN', 'Jumlah Harga Pokok Penjualan', cogs);
    rows.push(row('t-gross', 'LABA KOTOR', 'total', subVec(tRev, tCogs), 0, { formula: { plus: ['st-rev'], minus: ['st-cogs'] } }));
    rows.push(row('b2', '', 'blank', empty));
    grossKey = 't-gross';
  }

  const tOpex = pushSection('opex', 'BEBAN OPERASIONAL', 'Jumlah Beban Operasional', opex, 'b3');
  const opInc = subVec(subVec(tRev, tCogs), tOpex);
  rows.push(row('t-op', 'LABA (RUGI) OPERASIONAL', 'total', opInc, 0, { formula: { plus: [grossKey], minus: ['st-opex'] } }));
  rows.push(row('b4', '', 'blank', empty));

  rows.push(row('sec-other', 'PENDAPATAN (BEBAN) LAIN-LAIN', 'section', empty));
  const pushOther = (id: string, label: string, items: ReportRow[]) => {
    rows.push(row('g-' + id, label, 'group', empty, 1));
    rows.push(...(items.length ? items : [row('none-' + id, 'Tidak ada', 'note', empty, 2, { italic: true })]));
  };
  pushOther('orev', 'Pendapatan lain-lain', orev);
  pushOther('oexp', 'Beban lain-lain', oexp);
  const tORev = sumRows(orev, n);
  const other = subVec(tORev, sumRows(oexp, n));
  rows.push(
    row('st-other', 'Jumlah Pendapatan (Beban) Lain-lain, Bersih', 'subtotal', other, 0, {
      formula: { plus: orev.map((r) => r.key), minus: oexp.map((r) => r.key) },
    }),
  );
  rows.push(row('b5', '', 'blank', empty));

  const net = addVec(opInc, other);
  rows.push(row('t-net', 'LABA (RUGI) BERSIH', 'grandtotal', net, 0, { formula: { plus: ['t-op', 'st-other'] } }));

  const checks = periods.map((p, i) => {
    const d = netIncome(b, p.from, p.to);
    return { label: `Laba bersih ${p.label} sesuai buku besar`, ok: isZero(d - net[i]), diff: round2(d - net[i]) };
  });

  const revTotal = addVec(tRev, tORev);
  const fmtPct = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
  const margin = net.map((v, i) => (revTotal[i] > 0.005 ? v / revTotal[i] : 0));

  return {
    id: 'income-statement',
    title: 'Laporan Laba Rugi',
    subtitle: periodSubtitle(periods),
    columns: periodColumns(periods),
    rows,
    checks,
    notes: [
      `Margin laba bersih: ${n > 1 ? periods.map((p, i) => `${p.label} ${fmtPct(margin[i])}`).join(', ') : fmtPct(margin[0])}`,
      'Dasar pencatatan: pemasukan dan pengeluaran harian diakui saat uang diterima/dibayar; penyusutan, piutang, dan hutang kredit diakui secara akrual; bunga pinjaman diakui saat dibayar.',
    ],
  };
}

/* ───────── LAPORAN POSISI KEUANGAN (NERACA) ───────── */

export function balanceSheet(b: Books, dates: { to: string; label: string }[], _entityName: string): Report {
  const n = dates.length;
  const empty = Array(n).fill(null);
  const maps = dates.map((d) => balancesAt(b, d.to));
  const fyStarts = dates.map((d) => fiscalYearStart(d.to, b.fyStartMonth));
  const valOf = (a: Account) =>
    maps.map((m) => {
      const v = bal(a, m);
      return a.subtype === 'accum_depreciation' || a.subtype === 'drawing' ? -v : v;
    });
  const accRows = (sub: AccountSubtype[]) => accRowsFrom(b.accounts, sub, valOf, 2);

  const rows: ReportRow[] = [];
  const pushGroup = (id: string, label: string, subLabel: string, subtypes: AccountSubtype[]) => {
    rows.push(row('g-' + id, label, 'group', empty, 1));
    const items = accRows(subtypes);
    rows.push(...items);
    const totals = sumRows(items, n);
    rows.push(row('st-' + id, subLabel, 'subtotal', totals, 1, { formula: { plus: items.map((r) => r.key) } }));
    return totals;
  };

  rows.push(row('sec-assets', 'ASET', 'section', empty));
  const tCa = pushGroup('ca', 'Aset Lancar', 'Jumlah Aset Lancar', ['cash', 'bank', 'ewallet', 'investment', 'receivable', 'prepaid', 'inventory', 'other_current_asset']);
  const tNca = pushGroup('nca', 'Aset Tidak Lancar', 'Jumlah Aset Tidak Lancar', ['fixed_asset', 'accum_depreciation', 'other_asset']);
  const tAssets = addVec(tCa, tNca);
  rows.push(row('t-assets', 'JUMLAH ASET', 'grandtotal', tAssets, 0, { formula: { plus: ['st-ca', 'st-nca'] } }));
  rows.push(row('b1', '', 'blank', empty));

  rows.push(row('sec-le', 'LIABILITAS DAN EKUITAS', 'section', empty));
  const tCl = pushGroup('cl', 'Liabilitas Jangka Pendek', 'Jumlah Liabilitas Jangka Pendek', ['credit_card', 'payable', 'accrued', 'loan', 'other_current_liability']);
  const tNcl = pushGroup('ncl', 'Liabilitas Jangka Panjang', 'Jumlah Liabilitas Jangka Panjang', ['long_term_liability']);
  const tLiab = addVec(tCl, tNcl);
  rows.push(row('t-liab', 'JUMLAH LIABILITAS', 'total', tLiab, 0, { formula: { plus: ['st-cl', 'st-ncl'] } }));
  rows.push(row('b2', '', 'blank', empty));

  rows.push(row('g-eq', 'Ekuitas', 'group', empty, 1));
  const eqA = accRows(['capital', 'opening_equity', 'drawing']);
  const retainedAcc = b.accounts.filter((a) => a.subtype === 'retained_earnings' || a.subtype === 'income_summary');
  const retained = dates.map((_, i) => netIncome(b, undefined, addDays(fyStarts[i], -1)) + retainedAcc.reduce((s, a) => s + bal(a, maps[i]), 0));
  const current = dates.map((d, i) => netIncome(b, fyStarts[i], d.to));
  const reRow = row('eq-re', 'Saldo Laba', 'account', retained, 2);
  const cyRow = row('eq-cy', 'Laba (Rugi) Tahun Berjalan', 'account', current, 2);
  const eqRows = [...eqA, reRow, cyRow];
  rows.push(...eqRows);
  const tEq = sumRows(eqRows, n);
  rows.push(row('t-eq', 'JUMLAH EKUITAS', 'total', tEq, 0, { formula: { plus: eqRows.map((r) => r.key) } }));
  rows.push(row('b3', '', 'blank', empty));
  const tLe = addVec(tLiab, tEq);
  rows.push(row('t-le', 'JUMLAH LIABILITAS DAN EKUITAS', 'grandtotal', tLe, 0, { formula: { plus: ['t-liab', 't-eq'] } }));

  const checks = dates.map((d, i) => ({
    label: `Aset = Liabilitas + Ekuitas per ${formatDate(d.to, 'long')}`,
    ok: isZero(tAssets[i] - tLe[i]),
    diff: round2(tAssets[i] - tLe[i]),
  }));

  return {
    id: 'balance-sheet',
    title: 'Laporan Posisi Keuangan (Neraca)',
    subtitle: n > 1 ? `Per ${dates.map((d) => formatDate(d.to, 'long')).join(' & ')}` : `Per ${formatDate(dates[0].to, 'long')}`,
    columns: valueColumns(dates.map((d) => ({ label: n > 1 ? d.label : `Per ${formatDate(d.to)}` })), n > 1),
    rows,
    checks,
  };
}

/* ───────── LAPORAN PERUBAHAN EKUITAS ───────── */

export function equityStatement(b: Books, p: Period, _entityName: string): Report {
  const before = addDays(p.from, -1);
  const mB = balancesAt(b, before);
  const act = activity(b, p.from, p.to);
  const sum = (sub: AccountSubtype[], m: Map<string, DC>) =>
    b.accounts.filter((a) => sub.includes(a.subtype)).reduce((s, a) => s + bal(a, m), 0);
  const actSum = (sub: AccountSubtype[]) =>
    b.accounts
      .filter((a) => sub.includes(a.subtype))
      .reduce((s, a) => {
        const x = act.get(a.id);
        return s + (x ? x.c - x.d : 0);
      }, 0);

  const beginCap = sum(['capital'], mB);
  const beginOpe = sum(['opening_equity'], mB);
  const beginDraw = -sum(['drawing'], mB);
  const beginRe = netIncome(b, undefined, before) + sum(['retained_earnings', 'income_summary'], mB);

  const capMove = actSum(['capital']);
  const opeMove = actSum(['opening_equity']);
  const drawMove = actSum(['drawing']); // kredit − debit ⇒ negatif bila prive diambil
  const reAdj = actSum(['retained_earnings', 'income_summary']);
  const ni = netIncome(b, p.from, p.to);

  const r = (key: string, label: string, v: [number, number, number, number], kind: ReportRow['kind'] = 'account', indent = 0) =>
    row(key, label, kind, [...v, v[0] + v[1] + v[2] + v[3]], indent, { rowSumColumns: true });

  const rows: ReportRow[] = [];
  const begin = r('eq-begin', `Saldo per ${formatDate(before, 'long')}`, [beginCap, beginOpe, beginDraw, beginRe], 'subtotal');
  rows.push(begin);
  const moves: ReportRow[] = [];
  moves.push(r('eq-cap', 'Setoran (penarikan) modal', [capMove, 0, 0, 0], 'account', 1));
  moves.push(r('eq-ope', 'Pengakuan ekuitas saldo awal', [0, opeMove, 0, 0], 'account', 1));
  moves.push(r('eq-ni', 'Laba (rugi) bersih periode berjalan', [0, 0, 0, ni], 'account', 1));
  moves.push(r('eq-draw', 'Pengambilan prive', [0, 0, drawMove, 0], 'account', 1));
  if (!isZero(reAdj)) moves.push(r('eq-readj', 'Penyesuaian saldo laba', [0, 0, 0, reAdj], 'account', 1));
  rows.push(...moves);
  const endVals: [number, number, number, number] = [
    beginCap + capMove,
    beginOpe + opeMove,
    beginDraw + drawMove,
    beginRe + ni + reAdj,
  ];
  rows.push(
    row('eq-end', `Saldo per ${formatDate(p.to, 'long')}`, 'grandtotal', [...endVals, endVals.reduce((s, v) => s + v, 0)], 0, {
      formula: { plus: ['eq-begin', ...moves.map((m) => m.key)] },
      rowSumColumns: true,
    }),
  );

  const eqEnd = positionAt(b, p.to).equity;
  const total = endVals.reduce((s, v) => s + v, 0);
  return {
    id: 'equity',
    title: 'Laporan Perubahan Ekuitas',
    subtitle: `Untuk periode ${p.label}`,
    columns: [
      { label: 'Modal Pemilik', kind: 'value' },
      { label: 'Ekuitas Saldo Awal', kind: 'value' },
      { label: 'Prive', kind: 'value' },
      { label: 'Saldo Laba', kind: 'value' },
      { label: 'Jumlah Ekuitas', kind: 'value' },
    ],
    rows,
    checks: [{ label: 'Saldo akhir ekuitas sesuai Neraca', ok: isZero(total - eqEnd), diff: round2(total - eqEnd) }],
  };
}

/* ───────── NERACA SALDO ───────── */

/** Saldo bersih (debit − kredit) per akun setelah penutupan virtual laba periode sebelumnya. */
function virtualClosingNet(
  b: Books,
  mCurrent: Map<string, DC>,
  mPrior: Map<string, DC>,
  priorNI: number,
  reTarget: Account | undefined,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of b.accounts) {
    let x = mCurrent.get(a.id) ?? { d: 0, c: 0 };
    if (isPL(a)) {
      const pr = mPrior.get(a.id) ?? { d: 0, c: 0 };
      x = { d: x.d - pr.d, c: x.c - pr.c };
    }
    let net = x.d - x.c;
    if (reTarget && a.id === reTarget.id) net -= priorNI;
    out.set(a.id, round2(net));
  }
  return out;
}

export function trialBalance(b: Books, to: string, _entityName?: string): Report {
  const fy = fiscalYearStart(to, b.fyStartMonth);
  const priorEnd = addDays(fy, -1);
  const priorNI = netIncome(b, undefined, priorEnd);
  // Laba tahun-tahun lalu digabung ke SATU akun saldo laba (kode terkecil) — tidak ke setiap akun
  // bersubjenis saldo laba, dan tidak disuntikkan dua kali bila saldo akun itu kebetulan nol.
  const reTarget = retainedTarget(b);
  const closedNet = virtualClosingNet(b, balancesAt(b, to), balancesAt(b, priorEnd), priorNI, reTarget);
  let td = 0;
  let tc = 0;
  const accRows: ReportRow[] = [];
  for (const a of b.accounts) {
    const net = closedNet.get(a.id) ?? 0;
    if (isZero(net)) continue;
    const [d, c] = splitDC(net);
    td += d;
    tc += c;
    accRows.push(row('a-' + a.id, a.name, 'account', [d, c], 0, { code: a.code, accountId: a.id }));
  }
  if (!reTarget && !isZero(priorNI)) {
    const [d, c] = splitDC(-priorNI);
    td += d;
    tc += c;
    accRows.push(row('a-re', 'Saldo Laba', 'account', [d, c], 0, { code: '3-2000' }));
    accRows.sort(byCode);
  }
  const rows: ReportRow[] = [...accRows, row('t-tb', 'JUMLAH', 'grandtotal', [td, tc], 0, { formula: { plus: accRows.map((r) => r.key) } })];
  return {
    id: 'trial-balance',
    title: 'Neraca Saldo',
    subtitle: `Per ${formatDate(to, 'long')}`,
    columns: [
      { label: 'Debit', kind: 'value' },
      { label: 'Kredit', kind: 'value' },
    ],
    rows,
    checks: [{ label: 'Total debit = total kredit', ok: isZero(td - tc), diff: round2(td - tc) }],
  };
}

/* ───────── NERACA LAJUR (KERTAS KERJA) ───────── */

export function worksheet(b: Books, p: Period, _entityName: string): Report {
  const priorEnd = addDays(p.from, -1);
  const mPrior = balancesAt(b, priorEnd);
  const mAdj = new Map<string, DC>();
  const [adjStart, adjEnd] = entryRange(b, p.from, p.to);
  for (let i = adjStart; i < adjEnd; i++) {
    const e = b.entries[i];
    if (!e.adjusting) continue;
    for (const l of e.lines) {
      let x = mAdj.get(l.accountId);
      if (!x) mAdj.set(l.accountId, (x = { d: 0, c: 0 }));
      x.d += l.debit;
      x.c += l.credit;
    }
  }
  const mTo = balancesAt(b, p.to);
  const mUnadj = new Map<string, DC>();
  for (const [id, x] of mTo) {
    const ad = mAdj.get(id);
    mUnadj.set(id, ad ? { d: x.d - ad.d, c: x.c - ad.c } : x);
  }
  const priorNI = netIncome(b, undefined, priorEnd);
  const reTarget = retainedTarget(b);
  const closedUnadj = virtualClosingNet(b, mUnadj, mPrior, priorNI, reTarget);

  const rows: ReportRow[] = [];
  const tot = Array(10).fill(0) as number[];

  for (const a of b.accounts) {
    const uNet = closedUnadj.get(a.id) ?? 0;
    const ad = mAdj.get(a.id) ?? { d: 0, c: 0 };
    const adjD = round2(ad.d);
    const adjC = round2(ad.c);
    const aNet = round2(uNet + adjD - adjC);
    if (isZero(uNet) && isZero(adjD) && isZero(adjC)) continue;
    const [nsD, nsK] = splitDC(uNet);
    const [nsdD, nsdK] = splitDC(aNet);
    const pl = isPL(a);
    const vals = [nsD, nsK, adjD, adjC, nsdD, nsdK, pl ? nsdD : 0, pl ? nsdK : 0, pl ? 0 : nsdD, pl ? 0 : nsdK];
    vals.forEach((v, i) => (tot[i] += v));
    rows.push(row('a-' + a.id, a.name, 'account', vals, 0, { code: a.code, accountId: a.id }));
  }
  if (!reTarget && !isZero(priorNI)) {
    const [d, c] = splitDC(-priorNI);
    const vals = [d, c, 0, 0, d, c, 0, 0, d, c];
    vals.forEach((v, i) => (tot[i] += v));
    rows.push(row('a-re', 'Saldo Laba', 'account', vals, 0, { code: '3-2000' }));
    rows.sort(byCode);
  }
  const accKeys = rows.map((r) => r.key);
  rows.push(row('t-sum', 'JUMLAH', 'total', tot, 0, { formula: { plus: accKeys } }));
  const ni = round2(tot[7] - tot[6]);
  const [niD, niC] = splitDC(ni);
  const niRow = [0, 0, 0, 0, 0, 0, niD, niC, niC, niD];
  rows.push(row('t-ni', ni >= 0 ? 'Laba Bersih' : 'Rugi Bersih', 'account', niRow.map((v) => v || null), 0, { italic: true }));
  const f = addVec(tot, niRow);
  rows.push(row('t-final', 'JUMLAH SETELAH LABA (RUGI)', 'grandtotal', f, 0, { formula: { plus: ['t-sum', 't-ni'] } }));

  return {
    id: 'worksheet',
    title: 'Neraca Lajur',
    subtitle: `Untuk periode ${p.label}`,
    columns: ['Neraca Saldo', 'Penyesuaian', 'NS Disesuaikan', 'Laba Rugi', 'Neraca'].flatMap((label) => [
      { label, sub: 'Debit', kind: 'value' as const },
      { label, sub: 'Kredit', kind: 'value' as const },
    ]),
    rows,
    checks: [
      { label: 'Neraca saldo seimbang', ok: isZero(tot[0] - tot[1]), diff: round2(tot[0] - tot[1]) },
      { label: 'Penyesuaian seimbang', ok: isZero(tot[2] - tot[3]), diff: round2(tot[2] - tot[3]) },
      { label: 'Kolom neraca seimbang setelah laba', ok: isZero(f[8] - f[9]), diff: round2(f[8] - f[9]) },
    ],
  };
}

/* ───────── JURNAL PENUTUP ───────── */

export interface ClosingLine {
  accountId?: string;
  name: string;
  code?: string;
  debit: number;
  credit: number;
}
export interface ClosingEntry {
  no: number;
  title: string;
  lines: ClosingLine[];
}

export function closingEntries(b: Books, p: Period): ClosingEntry[] {
  const act = activity(b, p.from, p.to);
  const summary = b.accounts.find((a) => a.subtype === 'income_summary');
  const re = retainedTarget(b);
  const capital = b.accounts.find((a) => a.subtype === 'capital');
  const sumRef = { id: summary?.id, name: summary?.name ?? 'Ikhtisar Laba Rugi', code: summary?.code };
  const reRef = { id: re?.id, name: re?.name ?? 'Saldo Laba', code: re?.code };
  const cLine = (a: { id?: string; name: string; code?: string }, signedDebit: number): ClosingLine => {
    const [debit, credit] = splitDC(signedDebit);
    return { accountId: a.id, name: a.name, code: a.code, debit, credit };
  };
  const activeNet = (pred: (a: Account) => boolean, creditNormal: boolean) =>
    b.accounts
      .filter(pred)
      .map((a) => {
        const x = act.get(a.id);
        return { a, v: round2(x ? (creditNormal ? x.c - x.d : x.d - x.c) : 0) };
      })
      .filter((x) => !isZero(x.v));

  const out: ClosingEntry[] = [];
  const revs = activeNet((a) => a.type === 'revenue', true);
  const exps = activeNet((a) => a.type === 'expense', false);
  const tRev = round2(revs.reduce((s, x) => s + x.v, 0));
  const tExp = round2(exps.reduce((s, x) => s + x.v, 0));

  if (revs.length)
    out.push({ no: 1, title: 'Menutup akun pendapatan', lines: [...revs.map((x) => cLine(x.a, x.v)), cLine(sumRef, -tRev)] });
  if (exps.length)
    out.push({ no: 2, title: 'Menutup akun beban', lines: [cLine(sumRef, tExp), ...exps.map((x) => cLine(x.a, -x.v))] });
  const ni = round2(tRev - tExp);
  if (!isZero(ni))
    out.push({
      no: 3,
      title: ni > 0 ? 'Memindahkan laba bersih ke saldo laba' : 'Memindahkan rugi bersih ke saldo laba',
      lines: ni > 0 ? [cLine(sumRef, ni), cLine(reRef, -ni)] : [cLine(reRef, -ni), cLine(sumRef, ni)],
    });
  // Setiap akun prive ditutup sebesar saldonya sendiri (bukan total seluruh prive per akun).
  const draws = activeNet((a) => a.subtype === 'drawing', false);
  const drawTotal = round2(draws.reduce((s, x) => s + x.v, 0));
  if (draws.length && !isZero(drawTotal) && capital)
    out.push({ no: 4, title: 'Menutup akun prive ke modal', lines: [cLine(capital, drawTotal), ...draws.map(({ a, v }) => cLine(a, -v))] });
  return out.map((e, i) => ({ ...e, no: i + 1 }));
}

/* ───────── BUKU BESAR ───────── */

export interface LedgerRow {
  date: string;
  ref: string;
  description: string;
  memo?: string;
  debit: number;
  credit: number;
  balance: number;
  entryId: string;
  txId?: string;
  counter: string;
}

export interface LedgerView {
  account: Account;
  opening: number;
  rows: LedgerRow[];
  totalDebit: number;
  totalCredit: number;
  closing: number;
}

export function ledger(b: Books, accountId: string, from: string, to: string): LedgerView | null {
  const a = b.acc.get(accountId);
  if (!a) return null;
  const debitNormal = normalSide(a) === 'debit';
  const prevDay = addDays(from, -1);
  const opening = isPL(a)
    ? (() => {
        const openFrom = fiscalYearStart(from, b.fyStartMonth);
        return openFrom <= prevDay ? bal(a, activity(b, openFrom, prevDay)) : 0;
      })()
    : bal(a, balancesAt(b, prevDay));
  const rows: LedgerRow[] = [];
  let td = 0;
  let tc = 0;
  const accEntries = entriesForAccount(b, accountId);
  let i = lowerBoundDate(accEntries, from);
  while (i < accEntries.length && accEntries[i].date <= to) {
    const e = accEntries[i++];
    for (const l of e.lines) {
      if (l.accountId !== accountId) continue;
      td += l.debit;
      tc += l.credit;
      const others = e.lines.filter((x) => x.accountId !== accountId).map((x) => b.acc.get(x.accountId)?.name ?? '');
      rows.push({
        date: e.date,
        ref: e.ref,
        description: e.description,
        memo: l.memo,
        debit: l.debit,
        credit: l.credit,
        balance: 0,
        entryId: e.id,
        txId: e.txId,
        counter: [...new Set(others)].join(', '),
      });
    }
  }
  let run = opening;
  for (const r of rows) {
    run = round2(run + (debitNormal ? r.debit - r.credit : r.credit - r.debit));
    r.balance = run;
  }
  return { account: a, opening, rows, totalDebit: round2(td), totalCredit: round2(tc), closing: run };
}

/* ───────── ANALISIS UMUR HUTANG & PIUTANG ───────── */

export const AGING_BUCKETS = ['Belum jatuh tempo', '1–30 hari', '31–60 hari', '61–90 hari', '> 90 hari'];

export function agingBucketIndex(daysToDue: number | null): number {
  const over = daysToDue === null ? 0 : -daysToDue;
  return over <= 0 ? 0 : over <= 30 ? 1 : over <= 60 ? 2 : over <= 90 ? 3 : 4;
}

export function agingReport(data: AppData, kind: 'payable' | 'receivable', asOf: string, _entityName: string): Report {
  const list = debtInfos(data, asOf).filter((d) => d.kind === kind && d.remaining > 0.005);
  const rows: ReportRow[] = [];
  const tot = Array(6).fill(0) as number[];
  for (const d of list) {
    const b = Array(5).fill(0) as number[];
    b[agingBucketIndex(d.daysToDue)] = d.remaining;
    const vals = [d.remaining, ...b];
    vals.forEach((v, i) => (tot[i] += v));
    rows.push(
      row('d-' + d.tx.id, (d.tx.description ? `${d.tx.contact || '—'}, ${d.tx.description}` : d.tx.contact || '—'), 'account', vals, 0, {
        code: d.tx.dueDate ? formatDate(d.tx.dueDate, 'short') : 'Tanpa JT',
      }),
    );
  }
  rows.push(row('t-aging', 'JUMLAH', 'grandtotal', tot, 0, { formula: { plus: rows.map((r) => r.key) } }));
  const pct = tot.slice(1).map((v) => (tot[0] ? v / tot[0] : 0));
  rows.push(row('t-pct', 'Persentase terhadap total', 'note', [null, ...pct.map((v) => round2(v * 100))], 0, { italic: true, unit: 'pct' }));
  return {
    id: kind === 'receivable' ? 'aging-ar' : 'aging-ap',
    title: kind === 'receivable' ? 'Analisis Umur Piutang' : 'Analisis Umur Hutang',
    subtitle: `Per ${formatDate(asOf, 'long')}`,
    columns: [
      { label: 'Sisa Saldo', kind: 'value' },
      ...AGING_BUCKETS.map((l) => ({ label: l, kind: 'value' as const })),
    ],
    rows,
  };
}

/* ───────── ANGGARAN ───────── */

export function budgetReport(b: Books, p: Period, _entityName?: string): Report {
  const allLines = budgetVsActual(b, p.from, p.to);
  const expLines = allLines
    .filter((l): l is ExpenseBudgetLine => l.kind === 'expense')
    .sort((x, y) => byCode(x.account, y.account));
  const debtLines = allLines
    .filter((l): l is DebtBudgetLine => l.kind === 'debt' && l.activeInPeriod)
    .sort((x, y) => compareCode(x.sortCode, y.sortCode));

  const budgeted = new Set(expLines.map((l) => l.account.id));
  const act = activity(b, p.from, p.to);
  const extra = b.accounts
    .filter((a) => a.type === 'expense' && !budgeted.has(a.id))
    .map((a) => ({ a, v: round2((act.get(a.id)?.d ?? 0) - (act.get(a.id)?.c ?? 0)) }))
    .filter((x) => !isZero(x.v));

  const empty4: null[] = [null, null, null, null];
  const pct = (actual: number, budget: number) => (budget ? round2((actual / budget) * 100) : 0);
  const rows: ReportRow[] = [row('sec-b', 'ANGGARAN PENGELUARAN', 'section', empty4)];
  const bRows = expLines.map((l) =>
    row('a-' + l.account.id, l.account.name, 'account', [l.budget, l.actual, l.variance, round2(l.used * 100)], 1, {
      code: l.account.code,
      accountId: l.account.id,
    }),
  );
  rows.push(...bRows);
  const [tb, ta] = sumRows(bRows, 2).map(round2);
  rows.push(row('st-b', 'Jumlah Pengeluaran Beranggaran', 'subtotal', [tb, ta, round2(tb - ta), pct(ta, tb)], 0, { formula: { plus: bRows.map((r) => r.key) } }));

  let tu = 0;
  if (extra.length) {
    const uRows = extra.map((x) => row('u-' + x.a.id, x.a.name, 'account', [0, x.v, -x.v, null], 1, { code: x.a.code, accountId: x.a.id }));
    tu = round2(sumRows(uRows, 2)[1]);
    rows.push(
      row('b1', '', 'blank', empty4),
      row('sec-u', 'TANPA ANGGARAN', 'section', empty4),
      ...uRows,
      row('st-u', 'Jumlah Tanpa Anggaran', 'subtotal', [0, tu, -tu, null], 0, { formula: { plus: uRows.map((r) => r.key) } }),
    );
  }
  rows.push(
    row('t-all', 'JUMLAH BEBAN', 'grandtotal', [tb, round2(ta + tu), round2(tb - ta - tu), tb ? pct(ta + tu, tb) : null], 0, {
      formula: { plus: extra.length ? ['st-b', 'st-u'] : ['st-b'] },
    }),
  );

  const notes: string[] = [];
  if (debtLines.length) {
    const sum = budgetSummary(debtLines);
    const hasAgg = debtLines.some((l) => !l.debtId);
    const dRows = debtLines.map((l) =>
      row(l.debtId ? 'd-' + l.debtId : 'd-all', l.label, 'account', [l.budget, l.actual, l.variance, round2(l.used * 100)], 1, {
        code: l.debt?.tx.ref,
      }),
    );
    rows.push(
      row('b2', '', 'blank', empty4),
      row('sec-d', 'ANGGARAN PEMBAYARAN HUTANG', 'section', empty4),
      ...dRows,
      row('st-d', 'Jumlah Pembayaran Hutang Beranggaran', 'subtotal', [sum.debtBudget, sum.debtActual, round2(sum.debtBudget - sum.debtActual), pct(sum.debtActual, sum.debtBudget)], 0, {
        formula: { plus: hasAgg ? ['d-all'] : dRows.map((r) => r.key) },
      }),
    );
    notes.push('Pembayaran pokok hutang mengurangi liabilitas di Neraca (bukan beban Laba Rugi) sehingga ditampilkan terpisah dari Jumlah Beban.');
  }

  return {
    id: 'budget',
    title: 'Laporan Anggaran vs Realisasi',
    subtitle: `Untuk periode ${p.label}`,
    columns: [
      { label: 'Anggaran', kind: 'value' },
      { label: 'Realisasi', kind: 'value' },
      { label: 'Selisih', kind: 'value' },
      { label: 'Terpakai', kind: 'value', unit: 'pct' },
    ],
    rows,
    ...(notes.length ? { notes } : {}),
  };
}

/** Bangun laporan terstruktur berdasarkan kunci katalog laporan. */
export function buildReport(b: Books, key: string, from: string, to: string, compare: boolean): Report | null {
  const entity = b.data.profile.entityName || 'Buku Keuangan';
  const P: Period = { from, to, label: periodLabel(from, to) };
  switch (key) {
    case 'laba-rugi':
      return incomeStatement(b, makePeriods(from, to, compare), entity);
    case 'neraca':
      return balanceSheet(b, makeDates(to, compare, from), entity);
    case 'arus-kas':
      return cashFlowStatement(b, makePeriods(from, to, compare), entity);
    case 'ekuitas':
      return equityStatement(b, P, entity);
    case 'lajur':
      return worksheet(b, P, entity);
    case 'umur-piutang':
      return agingReport(b.data, 'receivable', to, entity);
    case 'umur-hutang':
      return agingReport(b.data, 'payable', to, entity);
    case 'anggaran':
      return budgetReport(b, P, entity);
    default:
      return null;
  }
}
