import type ExcelJS from 'exceljs';
import type { Font, Workbook, Worksheet } from 'exceljs';
import { SUBTYPE_META, TYPE_LABEL, normalSide } from '../accounting/coa';
import { TX_META, accumulatedAt, defaultDescription, disposalStop, entryTotals, makeCtx } from '../accounting/engine';
import { closingEntries, displayBalances, ledger, type Books, type Ratio } from '../accounting/reports';
import type { FixedAsset, JournalEntry, Transaction } from '../accounting/types';
import { formatDate, periodLabel, round2, todayISO } from '../lib/format';
import {
  ACCENT,
  DATE,
  HEAD_FILL,
  INK,
  INK_2,
  INK_3,
  NEG,
  NUM,
  PCT,
  POS,
  TOTAL_FILL,
  applyColFormat,
  fill,
  fitColumns,
  font,
  hair,
  headerCell,
  qSheet,
  safeExcelText,
  safeName,
  setupHeaderSheet,
  sheetTarget,
  styleTotalRow,
  thin,
  writeCheckRow,
  writeEmptyRow,
  writeTable,
  xDate,
  type ColDef,
  type Ctx,
} from './excelCore';

export function writeTransactions(wb: Workbook, ctx: Ctx, b: Books, txs: Transaction[], period: string) {
  const acc = (id?: string) => (id ? b.acc.get(id)?.name ?? '' : '');
  const txCtx = makeCtx(b.data);
  const sorted = [...txs].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.createdAt - y.createdAt));
  const rows = sorted.map((t, i) => {
    const total = t.amount + (t.fee || 0) + (t.interest || 0);
    const walletDebt = t.counter !== 'category' && t.counter !== 'opening' && !!t.accountId;
    const inflow = ['income', 'receivable_collect'].includes(t.type) || (t.type === 'payable_new' && walletDebt);
    const outflow = ['expense', 'payable_pay'].includes(t.type) || (t.type === 'receivable_new' && walletDebt);
    const contact = t.contact || (t.parentId ? txCtx.txById.get(t.parentId)?.contact : '') || '';
    return [
      i + 1,
      xDate(t.date),
      t.time ?? '',
      t.ref,
      TX_META[t.type].label,
      t.description?.trim() || defaultDescription(t, txCtx),
      acc(t.categoryId),
      acc(t.accountId),
      acc(t.toAccountId),
      contact,
      inflow ? total : 0,
      outflow ? total : t.type === 'transfer' ? t.fee || 0 : 0,
      t.type === 'transfer' ? t.amount : !inflow && !outflow ? total : 0,
      t.note ?? '',
    ];
  });
  return writeTable(
    wb,
    ctx,
    'Transaksi',
    'Daftar Transaksi',
    period,
    [
      { header: 'No.', width: 6, kind: 'int' },
      { header: 'Tanggal', width: 12, kind: 'date' },
      { header: 'Waktu', width: 8, align: 'center' },
      { header: 'No. Bukti', width: 17, kind: 'code' },
      { header: 'Jenis', width: 18 },
      { header: 'Keterangan', width: 34 },
      { header: 'Kategori', width: 22 },
      { header: 'Akun', width: 18 },
      { header: 'Akun Tujuan', width: 16 },
      { header: 'Kontak', width: 18 },
      { header: 'Kas Masuk', width: 16, kind: 'money', total: true },
      { header: 'Kas Keluar', width: 16, kind: 'money', total: true },
      { header: 'Non-kas / Netral', width: 16, kind: 'money', total: true },
      { header: 'Catatan', width: 28 },
    ],
    rows,
    { landscape: true, tab: 'FF3B6A96' },
  );
}

export function writeJournal(
  wb: Workbook,
  ctx: Ctx,
  b: Books,
  entries: JournalEntry[],
  period: string,
  sheet = 'Jurnal Umum',
  fallbackAcc?: Map<string, { code?: string; name: string }>,
) {
  const { ws, headRow } = setupHeaderSheet(
    wb,
    ctx,
    sheet,
    sheet,
    period,
    ['Tanggal', 'No. Bukti', 'Kode', 'Nama Akun', 'Keterangan', 'Debit', 'Kredit'],
    [12, 20, 10, 36, 40, 17, 17],
    { tab: 'FF57609F', rightFrom: 5 },
  );
  const first = headRow + 1;
  let r = first;
  let totD = 0;
  let totC = 0;
  for (const e of entries) {
    const t = entryTotals(e);
    totD += t.debit;
    totC += t.credit;
    const lines = [...e.lines].sort((x, y) => (x.debit ? 0 : 1) - (y.debit ? 0 : 1));
    lines.forEach((l, i) => {
      const x = ws.getRow(r++);
      const a = b.acc.get(l.accountId) ?? fallbackAcc?.get(l.accountId);
      if (i === 0) {
        x.getCell(1).value = xDate(e.date);
        x.getCell(1).numFmt = DATE;
        x.getCell(2).value = safeExcelText(e.ref + (e.adjusting ? ' (AJP)' : ''));
        x.getCell(5).value = safeExcelText(l.memo ? `${e.description}, ${l.memo}` : e.description);
      } else if (l.memo) x.getCell(5).value = safeExcelText(l.memo);
      x.getCell(3).value = safeExcelText(a?.code ?? '');
      x.getCell(4).value = safeExcelText(a?.name ?? '');
      x.getCell(4).alignment = { horizontal: 'left', indent: l.credit ? 3 : 0 };
      x.getCell(6).value = l.debit || null;
      x.getCell(7).value = l.credit || null;
      for (let c = 1; c <= 7; c++) {
        const cell = x.getCell(c);
        cell.font = font({ size: 10, color: { argb: c === 3 || c === 2 ? INK_2 : INK }, italic: c === 5 && i > 0 });
        if (c >= 6) cell.numFmt = NUM;
        if (i === lines.length - 1) cell.border = { bottom: thin };
      }
    });
  }
  const last = r - 1;
  if (!entries.length) writeEmptyRow(ws, r++, 7, 'Tidak ada entri jurnal pada periode ini.');
  const totalRow = r;
  const x = ws.getRow(totalRow);
  x.getCell(4).value = 'JUMLAH';
  x.getCell(6).value = entries.length ? { formula: `SUM(F${first}:F${last})`, result: round2(totD) } : 0;
  x.getCell(7).value = entries.length ? { formula: `SUM(G${first}:G${last})`, result: round2(totC) } : 0;
  styleTotalRow(x, 7, 6);
  x.height = 20;
  writeCheckRow(ws, totalRow + 2, 4, 6, 7, 'Kontrol: Debit − Kredit', `F${totalRow}-G${totalRow}`, totD - totC, 0.005);
  fitColumns(ws, headRow, { 2: 26, 4: 44, 5: 52, 6: 24, 7: 24 });
  return ws;
}

export function writeClosing(wb: Workbook, ctx: Ctx, b: Books, from: string, to: string) {
  const fallback = new Map<string, { code?: string; name: string }>();
  const entries: JournalEntry[] = closingEntries(b, { from, to, label: '' }).map((e) => ({
    id: 'c' + e.no,
    date: to,
    ref: `JPT-${e.no}`,
    description: e.title,
    lines: e.lines.map((l, idx) => {
      const id = l.accountId || `__closing_${e.no}_${idx}`;
      if (!l.accountId) fallback.set(id, { code: l.code, name: l.name });
      return { accountId: id, debit: l.debit, credit: l.credit };
    }),
    source: 'tx',
    sort: e.no,
  }));
  return writeJournal(wb, ctx, b, entries, `Per ${formatDate(to, 'long')}`, 'Jurnal Penutup', fallback);
}

export function writeLedger(wb: Workbook, ctx: Ctx, b: Books, from: string, to: string, ids?: string[]) {
  const { ws, headRow } = setupHeaderSheet(
    wb,
    ctx,
    'Buku Besar',
    'Buku Besar',
    `Untuk periode ${periodLabel(from, to)}`,
    ['Tanggal', 'No. Bukti', 'Keterangan', 'Akun Lawan', 'Debit', 'Kredit', 'Saldo'],
    [12, 17, 42, 30, 17, 17, 18],
    { tab: 'FF2E7F80', rightFrom: 4 },
  );
  let r = headRow + 2;
  const accounts = (ids ? ids.map((id) => b.acc.get(id)!).filter(Boolean) : b.accounts).filter((a) => a.subtype !== 'income_summary');
  let written = 0;
  for (const a of accounts) {
    const v = ledger(b, a.id, from, to);
    if (!v || (!ids && !v.rows.length && Math.abs(v.opening) < 0.005)) continue;
    written++;
    const debitNormal = normalSide(a) === 'debit';
    const t = ws.getRow(r);
    ws.mergeCells(r, 1, r, 7);
    const tc = t.getCell(1);
    tc.value = safeExcelText(`${a.code}  ${a.name} (${SUBTYPE_META[a.subtype].label}), saldo normal ${debitNormal ? 'debit' : 'kredit'}`);
    tc.font = font({ bold: true });
    tc.alignment = { vertical: 'middle', horizontal: 'left' };
    tc.fill = fill(HEAD_FILL);
    tc.border = { top: thin, bottom: thin };
    t.height = 20;
    const openRow = ++r;
    const o = ws.getRow(openRow);
    o.getCell(1).value = xDate(from);
    o.getCell(1).numFmt = DATE;
    o.getCell(3).value = 'Saldo awal';
    o.getCell(3).font = font({ italic: true, size: 10 });
    o.getCell(7).value = v.opening;
    o.getCell(7).numFmt = NUM;
    o.getCell(7).font = font({ italic: true, size: 10 });
    r++;
    for (const row of v.rows) {
      const x = ws.getRow(r);
      x.getCell(1).value = xDate(row.date);
      x.getCell(1).numFmt = DATE;
      x.getCell(2).value = safeExcelText(row.ref);
      x.getCell(3).value = safeExcelText(row.description + (row.memo ? `, ${row.memo}` : ''));
      x.getCell(4).value = safeExcelText(row.counter);
      x.getCell(5).value = row.debit || null;
      x.getCell(6).value = row.credit || null;
      x.getCell(7).value = { formula: debitNormal ? `G${r - 1}+N(E${r})-N(F${r})` : `G${r - 1}-N(E${r})+N(F${r})`, result: row.balance };
      for (let c = 1; c <= 7; c++) {
        const cell = x.getCell(c);
        cell.font = font({ size: 10, color: { argb: c === 2 || c === 4 ? INK_2 : INK } });
        cell.border = { bottom: hair };
        if (c >= 5) cell.numFmt = NUM;
      }
      r++;
    }
    const s = ws.getRow(r);
    const hasRows = r - 1 > openRow;
    s.getCell(3).value = 'Jumlah mutasi & saldo akhir';
    s.getCell(5).value = hasRows ? { formula: `SUM(E${openRow + 1}:E${r - 1})`, result: v.totalDebit } : 0;
    s.getCell(6).value = hasRows ? { formula: `SUM(F${openRow + 1}:F${r - 1})`, result: v.totalCredit } : 0;
    s.getCell(7).value = { formula: `G${r - 1}`, result: v.closing };
    styleTotalRow(s, 7, 5, TOTAL_FILL, 10);
    r += 3;
  }
  if (!written) writeEmptyRow(ws, r, 7, 'Tidak ada saldo atau mutasi akun pada periode ini.');
  fitColumns(ws, headRow, { 3: 50, 4: 38, 5: 24, 6: 24, 7: 24 });
  return ws;
}

export function writeRatios(wb: Workbook, ctx: Ctx, list: Ratio[], from: string, to: string) {
  const status = { good: 'Sehat', warn: 'Perlu perhatian', bad: 'Lemah', na: 'Tidak tersedia' };
  const statusColor = { good: POS, bad: NEG, warn: 'FF8F6112', na: INK_3 };
  const ws = writeTable(
    wb,
    ctx,
    'Rasio Keuangan',
    'Analisis Rasio Keuangan',
    `Periode ${formatDate(from, 'long')} – ${formatDate(to, 'long')}`,
    [
      { header: 'Kelompok', width: 20 },
      { header: 'Rasio', width: 32 },
      { header: 'Nilai', width: 14, align: 'right' },
      { header: 'Acuan', width: 12, align: 'center' },
      { header: 'Status', width: 18 },
      { header: 'Rumus', width: 58 },
    ],
    list.map((r) => [r.group, r.name, r.value ?? '—', r.benchmark, status[r.status], r.formula]),
    { landscape: true, tab: 'FF85578F' },
  );
  list.forEach((r, i) => {
    const c = ws.getRow(8 + i).getCell(3);
    if (r.value !== null) c.numFmt = r.unit === '%' ? PCT : r.unit === 'bulan' ? '0.0" bln"' : '0.00"x"';
    else {
      c.font = font({ size: 10, color: { argb: INK_3 } });
      c.alignment = { horizontal: 'right' };
    }
    ws.getRow(8 + i).getCell(5).font = font({ size: 10, bold: true, color: { argb: statusColor[r.status] } });
  });
  fitColumns(ws, 7, { 3: 18, 6: 64 });
  return ws;
}

const ASSET_COLS: ColDef[] = [
  { header: 'No. Bukti', width: 16, kind: 'code' },
  { header: 'Nama Aset', width: 28 },
  { header: 'Kelompok', width: 22 },
  { header: 'Tgl Perolehan', width: 13, kind: 'date' },
  { header: 'Harga Perolehan', width: 17, kind: 'money', total: true },
  { header: 'Nilai Sisa', width: 14, kind: 'money', total: true },
  { header: 'Umur (bln)', width: 10, kind: 'int' },
  { header: 'Metode', width: 18 },
  { header: 'Akum. Penyusutan', width: 17, kind: 'money', total: true },
  { header: 'Nilai Buku', width: 17, kind: 'money', total: true },
  { header: 'Status', width: 22 },
];

export function writeAssets(wb: Workbook, ctx: Ctx, b: Books, to: string) {
  type CellVal = string | number | Date | null;
  const toRow = (a: FixedAsset, acc: number, label: string): CellVal[] => {
    const nonDep = a.depreciable === false;
    return [
      a.ref,
      a.name,
      b.acc.get(a.accountId)?.name ?? '',
      xDate(a.acquisitionDate),
      a.cost,
      nonDep ? null : a.residualValue,
      nonDep ? null : a.usefulLifeMonths,
      nonDep ? 'Tidak disusutkan' : a.method === 'straight_line' ? 'Garis lurus' : 'Saldo menurun ganda',
      acc,
      round2(a.cost - acc),
      label,
    ];
  };

  const activeRows: CellVal[][] = [];
  const otherRows: CellVal[][] = [];
  for (const a of b.data.assets) {
    const stop = disposalStop(a);
    if (a.acquisitionDate > to) otherRows.push(toRow(a, 0, 'Belum berlaku'));
    else if (stop && stop <= to) otherRows.push(toRow(a, accumulatedAt(a, stop), `Dilepas ${formatDate(stop)}`));
    else {
      const acc = accumulatedAt(a, to);
      const label = stop
        ? `Dijadwalkan dilepas ${formatDate(stop)}`
        : a.depreciable === false
          ? 'Tidak disusutkan'
          : a.cost - acc - a.residualValue <= 0.005
            ? 'Habis disusutkan'
            : 'Aktif';
      activeRows.push(toRow(a, acc, label));
    }
  }

  const ws = writeTable(wb, ctx, 'Aset Tetap', 'Daftar Aset Tetap', `Per ${formatDate(to, 'long')}`, ASSET_COLS, activeRows, {
    landscape: true,
    tab: 'FF8A6546',
    emptyText: otherRows.length ? 'Tidak ada aset aktif per tanggal laporan — lihat daftar aset dilepas/belum berlaku di bawah.' : undefined,
  });

  if (otherRows.length) {
    let r = (ws.lastRow?.number ?? 7) + 2;
    const titleRow = ws.getRow(r);
    ws.mergeCells(r, 1, r, 11);
    titleRow.getCell(1).value = 'Aset Telah Dilepas / Belum Berlaku pada Tanggal Laporan (di luar saldo neraca)';
    titleRow.getCell(1).font = font({ bold: true, italic: true, size: 10, color: { argb: INK_2 } });
    titleRow.height = 18;
    r++;
    const muted = { size: 9.5, color: { argb: INK_3 } };
    for (const vals of otherRows) {
      const row = ws.getRow(r++);
      vals.forEach((v, ci) => {
        const c = row.getCell(ci + 1);
        c.value = typeof v === 'string' ? safeExcelText(v) : v;
        c.font = font(muted);
        c.border = { bottom: hair };
        applyColFormat(c, ASSET_COLS[ci], muted);
      });
    }
    fitColumns(ws, 6, { 1: 24, 2: 40, 3: 32, 4: 18, 5: 24, 6: 24, 7: 16, 8: 28, 9: 24, 10: 24, 11: 32 });
  }
  return ws;
}

export function writeCoa(wb: Workbook, ctx: Ctx, b: Books, to: string) {
  const balOf = displayBalances(b, to);
  const rows = b.accounts
    .filter((a) => a.subtype !== 'income_summary')
    .map((a) => [a.code, a.name, TYPE_LABEL[a.type], SUBTYPE_META[a.subtype].label, normalSide(a) === 'debit' ? 'Debit' : 'Kredit', balOf(a), a.archived ? 'Arsip' : a.system ? 'Sistem' : 'Aktif']);
  return writeTable(
    wb,
    ctx,
    'Bagan Akun',
    'Bagan Akun (Chart of Accounts)',
    `Saldo per ${formatDate(to, 'long')}`,
    [
      { header: 'Kode', width: 10, kind: 'code' },
      { header: 'Nama Akun', width: 34 },
      { header: 'Tipe', width: 14 },
      { header: 'Kelompok', width: 26 },
      { header: 'Saldo Normal', width: 13, align: 'center' },
      { header: 'Saldo', width: 18, kind: 'money' },
      { header: 'Status', width: 10 },
    ],
    rows,
    { tab: 'FF78736A' },
  );
}

const COVER_KPIS: [string, string, string][] = [
  ['Laba Rugi', 'st-rev', 'Pendapatan utama'],
  ['Laba Rugi', 't-op', 'Laba (rugi) operasional'],
  ['Laba Rugi', 't-net', 'Laba (rugi) bersih'],
  ['Posisi Keuangan', 't-assets', 'Jumlah aset'],
  ['Posisi Keuangan', 't-liab', 'Jumlah liabilitas'],
  ['Posisi Keuangan', 't-eq', 'Jumlah ekuitas'],
  ['Arus Kas', 'st-op', 'Kas bersih dari aktivitas operasi'],
  ['Arus Kas', 't-end', 'Kas dan setara kas akhir periode'],
];

export function writeCover(ws: Worksheet, ctx: Ctx, from: string, to: string, toc: { sheet: string; desc: string }[]) {
  ws.views = [{ showGridLines: false }];
  ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.6, right: 0.6, top: 0.8, bottom: 0.8, header: 0.3, footer: 0.3 } };
  [3, 6, 40, 22, 44].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const put = (addr: string, v: ExcelJS.CellValue, f: Partial<Font>, h?: number) => {
    const c = ws.getCell(addr);
    c.value = v;
    c.font = font(f);
    if (h) ws.getRow(Number(addr.replace(/\D/g, ''))).height = h;
    return c;
  };
  for (let c = 2; c <= 5; c++) ws.getRow(2).getCell(c).fill = fill(ACCENT);
  ws.getRow(2).height = 6;
  const headerLines: [number, string, Partial<Font>, number][] = [
    [4, 'LAPORAN KEUANGAN', { size: 24, bold: true }, 34],
    [5, safeExcelText(ctx.entity), { size: 16, color: { argb: ACCENT }, bold: true }, 24],
    [6, `Untuk periode ${periodLabel(from, to)}`, { size: 11, color: { argb: INK_2 } }, 18],
    [7, `Disusun oleh ${ctx.owner || '—'}, ${formatDate(todayISO(), 'long')}`, { size: 9.5, color: { argb: INK_3 } }, 16],
  ];
  for (const [rowNum, text, f, h] of headerLines) {
    ws.mergeCells(`B${rowNum}:E${rowNum}`);
    put(`B${rowNum}`, text, f, h).alignment = { vertical: 'middle', horizontal: 'left' };
  }

  let r = 10;
  const kpiHits = COVER_KPIS
    .map(([sheet, key, label]) => ({ sheet, key, label, hit: ctx.refs.get(safeName(sheet))?.get(key) }))
    .filter((x): x is { sheet: string; key: string; label: string; hit: { cell: string; value: number } } => !!x.hit);

  if (kpiHits.length > 0) {
    put(`B${r++}`, 'IKHTISAR KEUANGAN', { size: 10.5, bold: true, color: { argb: INK_2 } }, 20);
    for (const { sheet, key, label, hit } of kpiHits) {
      const x = ws.getRow(r++);
      x.getCell(3).value = label;
      x.getCell(3).font = font();
      const v = x.getCell(4);
      v.value = { formula: `${qSheet(sheet)}!${hit.cell}`, result: hit.value };
      v.numFmt = NUM;
      v.font = font({ bold: key === 't-net' || key === 't-end' });
      v.alignment = { horizontal: 'right' };
      const s = x.getCell(5);
      s.value = { text: `→ ${sheet}`, hyperlink: sheetTarget(sheet, hit.cell) };
      s.font = font({ size: 9, color: { argb: INK_3 }, underline: false });
      for (const c of [3, 4, 5]) x.getCell(c).border = { bottom: hair };
      x.height = 19;
    }
    r += 2;
  }

  put(`B${r++}`, 'DAFTAR ISI', { size: 10.5, bold: true, color: { argb: INK_2 } }, 20);
  const hr = ws.getRow(r);
  headerCell(hr.getCell(2), 'No.', 'center');
  headerCell(hr.getCell(3), 'Lembar kerja');
  headerCell(hr.getCell(4), 'Isi');
  headerCell(hr.getCell(5), 'Isi');
  hr.height = 22;
  ws.mergeCells(r, 4, r, 5);
  r++;
  toc.forEach((t, i) => {
    const x = ws.getRow(r);
    x.getCell(2).value = i + 1;
    x.getCell(2).alignment = { horizontal: 'center' };
    x.getCell(2).font = font({ size: 10, color: { argb: INK_2 } });
    x.getCell(3).value = { text: t.sheet, hyperlink: sheetTarget(t.sheet, 'A1') };
    x.getCell(3).font = font({ color: { argb: 'FF2E5A7E' }, underline: true });
    x.getCell(4).value = t.desc;
    x.getCell(4).font = font({ size: 9.5, color: { argb: INK_2 } });
    x.getCell(4).alignment = { horizontal: 'left', vertical: 'middle' };
    for (const c of [2, 3, 4, 5]) x.getCell(c).border = { bottom: hair };
    ws.mergeCells(r, 4, r, 5);
    x.height = 18;
    r++;
  });
  r += 2;
  put(`B${r}`, 'Seluruh angka dalam Rupiah. Nilai negatif ditampilkan dalam tanda kurung. Subtotal dan total menggunakan rumus aktif sehingga dapat ditelusuri.', { size: 8.5, italic: true, color: { argb: INK_3 } });
  ws.mergeCells(`B${r}:E${r}`);
  ws.getCell(`B${r}`).alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(r).height = 26;
}
