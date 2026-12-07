import type { Borders, Workbook, Worksheet } from 'exceljs';
import type { Report, ReportRow } from '../accounting/types';
import { round2 } from '../lib/format';
import {
  GRAND_FILL,
  INK,
  INK_2,
  INK_3,
  NEG,
  NUM,
  PCT,
  POS,
  TOTAL_FILL,
  addSheet,
  colL,
  fill,
  fitColumns,
  font,
  footer,
  hair,
  headerCell,
  inkThin,
  letterhead,
  safeExcelText,
  thin,
  type Ctx,
} from './excelCore';

export const REPORT_SHEET: Record<string, { name: string; tab: string }> = {
  'income-statement': { name: 'Laba Rugi', tab: 'FF4C8A58' },
  'balance-sheet': { name: 'Posisi Keuangan', tab: 'FF3B6A96' },
  'cash-flow': { name: 'Arus Kas', tab: 'FF2E7F80' },
  equity: { name: 'Perubahan Ekuitas', tab: 'FFB8603C' },
  'trial-balance': { name: 'Neraca Saldo', tab: 'FF78736A' },
  worksheet: { name: 'Neraca Lajur', tab: 'FF57609F' },
  budget: { name: 'Anggaran', tab: 'FFC8792C' },
  'aging-ar': { name: 'Umur Piutang', tab: 'FF2E7F80' },
  'aging-ap': { name: 'Umur Hutang', tab: 'FFC8792C' },
};

export function writeReport(wb: Workbook, ctx: Ctx, report: Report, sheetName: string, opts: { tab?: string; landscape?: boolean } = {}): Worksheet {
  const isWS = report.id === 'worksheet';
  const hasCode = ['trial-balance', 'worksheet', 'aging-ar', 'aging-ap'].includes(report.id);
  const codeLabel = report.id.startsWith('aging') ? 'Jatuh Tempo' : 'Kode';
  const labelCol = hasCode ? 2 : 1;
  const firstVal = labelCol + 1;
  const nVal = report.columns.length;
  const lastCol = labelCol + nVal;
  const headerRows = isWS ? 2 : 1;
  const ws = addSheet(wb, sheetName, { landscape: opts.landscape ?? (isWS || nVal > 4), tab: opts.tab, freeze: 6 + headerRows, freezeCol: isWS ? labelCol : 0 });
  footer(ws, ctx, report.title);

  if (hasCode) ws.getColumn(1).width = report.id.startsWith('aging') ? 13 : 10;
  ws.getColumn(labelCol).width = isWS ? 34 : report.id.startsWith('aging') ? 44 : 54;
  for (let i = 0; i < nVal; i++) ws.getColumn(firstVal + i).width = isWS ? 15 : report.columns[i].kind === 'percent' ? 10 : report.columns[i].label.length > 15 ? 20 : 18;

  const period = report.subtitle;
  let r = letterhead(ws, ctx, report.title, period, lastCol);

  if (isWS) {
    const r1 = ws.getRow(r);
    const r2 = ws.getRow(r + 1);
    if (hasCode) {
      ws.mergeCells(r, 1, r + 1, 1);
      headerCell(r1.getCell(1), 'Kode');
    }
    ws.mergeCells(r, labelCol, r + 1, labelCol);
    headerCell(r1.getCell(labelCol), 'Nama Akun');
    for (let i = 0; i < nVal; i += 2) {
      ws.mergeCells(r, firstVal + i, r, firstVal + i + 1);
      headerCell(r1.getCell(firstVal + i), report.columns[i].label, 'center');
    }
    report.columns.forEach((c, i) => headerCell(r2.getCell(firstVal + i), c.sub ?? '', 'right'));
    r1.height = 20;
    r2.height = 18;
    r += 2;
  } else {
    const hr = ws.getRow(r);
    if (hasCode) headerCell(hr.getCell(1), codeLabel);
    headerCell(hr.getCell(labelCol), report.id === 'trial-balance' ? 'Nama Akun' : 'Keterangan');
    report.columns.forEach((c, i) => headerCell(hr.getCell(firstVal + i), c.sub && nVal <= 4 ? `${c.label}\n${c.sub}` : c.label, 'right'));
    hr.height = report.columns.some((c) => c.sub) && nVal <= 4 ? 30 : report.columns.some((c) => c.label.length > 15) ? 30 : 20;
    r += 1;
  }
  ws.pageSetup.printTitlesRow = `${r - headerRows}:${r - 1}`;

  const rowOf = new Map<string, number>();
  report.rows.forEach((row, i) => rowOf.set(row.key, r + i));
  const refs = new Map<string, { cell: string; value: number }>();
  ctx.refs.set(ws.name, refs);

  const fmtFor = (row: ReportRow, ci: number) => (row.unit === 'pct' || report.columns[ci]?.unit === 'pct' ? PCT : NUM);

  const formulaFor = (row: ReportRow, L: string): string | null => {
    if (!row.formula) return null;
    const plus = row.formula.plus.map((k) => rowOf.get(k)).filter((x): x is number => !!x);
    const minus = (row.formula.minus ?? []).map((k) => rowOf.get(k)).filter((x): x is number => !!x);
    if (!plus.length && !minus.length) return '0';
    const sorted = [...plus].sort((a, b) => a - b);
    const contiguous = !minus.length && sorted.length > 2 && sorted[sorted.length - 1] - sorted[0] === sorted.length - 1;
    if (contiguous) return `SUM(${L}${sorted[0]}:${L}${sorted[sorted.length - 1]})`;
    const parts = [...plus.map((n) => `+${L}${n}`), ...minus.map((n) => `-${L}${n}`)].join('');
    return parts.replace(/^\+/, '') || '0';
  };

  const dataStart = r;
  for (const row of report.rows) {
    const x = ws.getRow(r);
    refs.set(row.key, { cell: `${colL(firstVal)}${r}`, value: row.values[0] ?? 0 });
    if (row.kind === 'blank') {
      x.height = 7;
      r++;
      continue;
    }
    const lc = x.getCell(labelCol);
    lc.value = safeExcelText(row.kind === 'section' ? row.label.toUpperCase() : row.label);
    lc.alignment = { horizontal: 'left', indent: Math.min(row.indent * 2, 8), vertical: 'middle', wrapText: false };
    if (hasCode && row.code) {
      const cc = x.getCell(1);
      cc.value = safeExcelText(row.code);
      cc.font = font({ size: 9.5, color: { argb: INK_2 } });
      cc.alignment = { horizontal: 'left', vertical: 'middle' };
    }

    const bold = ['section', 'subtotal', 'total', 'grandtotal'].includes(row.kind);
    const italic = row.kind === 'note' || row.italic;
    const baseFont = font({
      bold,
      italic,
      size: row.kind === 'grandtotal' ? 11 : 10.5,
      color: { argb: row.kind === 'note' ? INK_3 : row.kind === 'group' ? INK_2 : INK },
    });
    lc.font = row.kind === 'group' ? font({ bold: true, italic: false, color: { argb: INK_2 }, size: 10 }) : baseFont;

    report.columns.forEach((col, ci) => {
      const L = colL(firstVal + ci);
      const cell = x.getCell(firstVal + ci);
      cell.font = baseFont;
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      if (col.of) {
        if (['section', 'group', 'note'].includes(row.kind)) return;
        const A = `${colL(firstVal + col.of[0])}${r}`;
        const B = `${colL(firstVal + col.of[1])}${r}`;
        const a = row.values[col.of[0]] ?? 0;
        const bb = row.values[col.of[1]] ?? 0;
        if (col.kind === 'change') {
          cell.value = { formula: `${A}-${B}`, result: round2(a - bb) };
          cell.numFmt = NUM;
        } else {
          cell.value = { formula: `IF(${B}=0,"",(${A}-${B})/ABS(${B}))`, result: bb ? (a - bb) / Math.abs(bb) : '' };
          cell.numFmt = PCT;
        }
        return;
      }
      if (report.id === 'budget' && ['account', 'subtotal', 'grandtotal'].includes(row.kind)) {
        const A = `${colL(firstVal)}${r}`;
        const B = `${colL(firstVal + 1)}${r}`;
        if (ci === 2) {
          cell.value = { formula: `${A}-${B}`, result: round2((row.values[0] ?? 0) - (row.values[1] ?? 0)) };
          cell.numFmt = NUM;
          return;
        }
        if (ci === 3) {
          const budgetVal = row.values[0] ?? 0;
          const actualVal = row.values[1] ?? 0;
          cell.value = { formula: `IF(${A}=0,"",${B}/${A})`, result: budgetVal ? actualVal / budgetVal : '' };
          cell.numFmt = PCT;
          return;
        }
      }
      const v = row.values[ci];
      if (v === null || v === undefined) return;
      const isPct = fmtFor(row, ci) === PCT;
      const val = isPct ? v / 100 : v;
      const f = formulaFor(row, L);
      if (f) cell.value = { formula: f, result: val };
      else if (row.rowSumColumns && ci === nVal - 1 && nVal > 1) cell.value = { formula: `SUM(${colL(firstVal)}${r}:${colL(firstVal + nVal - 2)}${r})`, result: val };
      else cell.value = val;
      cell.numFmt = isPct ? PCT : NUM;
    });

    const valueCells = report.columns.map((_, ci) => x.getCell(firstVal + ci));
    if (row.kind === 'subtotal') valueCells.forEach((c) => (c.border = { top: thin }));
    if (row.kind === 'total') {
      for (let c = 1; c <= lastCol; c++) x.getCell(c).fill = fill(TOTAL_FILL);
      valueCells.forEach((c) => (c.border = { top: inkThin }));
    }
    if (row.kind === 'grandtotal') {
      for (let c = 1; c <= lastCol; c++) x.getCell(c).fill = fill(GRAND_FILL);
      valueCells.forEach((c) => (c.border = { top: inkThin, bottom: { style: 'double', color: { argb: INK } } }));
    }
    if (row.kind === 'account' && (report.id === 'trial-balance' || isWS)) {
      for (let c = 1; c <= lastCol; c++) x.getCell(c).border = { bottom: hair } as Partial<Borders>;
    }
    x.height = row.kind === 'section' || row.kind === 'grandtotal' ? 20 : 17;
    r++;
  }
  const dataEnd = r - 1;

  const rowVal = (k: string, ci = 0) => report.rows.find((row) => row.key === k)?.values[ci] ?? 0;
  const check = (label: string, a: string, bRef: string, actualDiff: number) => {
    r++;
    const x = ws.getRow(r);
    const diff = round2(actualDiff);
    const ok = Math.abs(diff) < 1;
    const lc = x.getCell(labelCol);
    lc.value = label;
    lc.font = font({ italic: true, size: 9.5, color: { argb: INK_3 } });
    const c = x.getCell(firstVal);
    c.value = { formula: `${a}-${bRef}`, result: diff };
    c.numFmt = NUM;
    c.font = font({ italic: true, size: 9.5, color: { argb: INK_3 } });
    c.alignment = { horizontal: 'right' };
    const s = x.getCell(firstVal + 1 <= lastCol ? firstVal + 1 : firstVal);
    if (firstVal + 1 <= lastCol) {
      s.value = { formula: `IF(ABS(${colL(firstVal)}${r})<1,"✓ Seimbang","✗ Periksa")`, result: ok ? '✓ Seimbang' : '✗ Periksa' };
      s.font = font({ bold: true, size: 9.5, color: { argb: ok ? POS : NEG } });
      s.alignment = { horizontal: 'right' };
    }
  };
  const ref = (k: string, ci = 0) => {
    const n = rowOf.get(k);
    return n ? `${colL(firstVal + ci)}${n}` : null;
  };
  if (report.id === 'balance-sheet' && ref('t-assets') && ref('t-le'))
    check('Kontrol: Aset − (Liabilitas + Ekuitas)', ref('t-assets')!, ref('t-le')!, rowVal('t-assets') - rowVal('t-le'));
  if (report.id === 'trial-balance' && ref('t-tb', 0))
    check('Kontrol: Debit − Kredit', ref('t-tb', 0)!, ref('t-tb', 1)!, rowVal('t-tb', 0) - rowVal('t-tb', 1));
  if (report.id === 'cash-flow' && ref('st-op') && ref('ind-total'))
    check('Kontrol: Metode langsung − tidak langsung', ref('st-op')!, ref('ind-total')!, rowVal('st-op') - rowVal('ind-total'));
  if (isWS && ref('t-final', 8))
    check('Kontrol: Kolom neraca Debit − Kredit', ref('t-final', 8)!, ref('t-final', 9)!, rowVal('t-final', 8) - rowVal('t-final', 9));
  const fitEndRow = r;

  if (report.checks?.length || report.notes?.length) r++;
  for (const c of report.checks ?? []) {
    r++;
    const text = `${c.ok ? '✓' : '✗'} ${c.label}`;
    const rowRef = ws.getRow(r);
    if (lastCol > labelCol) ws.mergeCells(r, labelCol, r, lastCol);
    const x = rowRef.getCell(labelCol);
    x.value = text;
    x.font = font({ size: 9, color: { argb: c.ok ? POS : NEG } });
    x.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    rowRef.height = Math.max(16, Math.ceil(text.length / 80) * 14);
  }
  for (const n of report.notes ?? []) {
    r++;
    const rowRef = ws.getRow(r);
    if (lastCol > labelCol) ws.mergeCells(r, labelCol, r, lastCol);
    const x = rowRef.getCell(labelCol);
    x.value = n;
    x.font = font({ size: 9, italic: true, color: { argb: INK_2 } });
    x.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    rowRef.height = Math.max(16, Math.ceil(n.length / 80) * 14);
  }

  if (report.id === 'budget' && dataEnd >= dataStart) {
    const uCol = colL(firstVal + 3);
    const vCol = colL(firstVal + 2);
    ws.addConditionalFormatting({
      ref: `${uCol}${dataStart}:${uCol}${dataEnd}`,
      rules: [
        { type: 'expression', formulae: [`AND(ISNUMBER(${uCol}${dataStart}),${uCol}${dataStart}>1)`], priority: 1, style: { font: { color: { argb: NEG }, bold: true } } },
        { type: 'expression', formulae: [`AND(ISNUMBER(${uCol}${dataStart}),${uCol}${dataStart}>=0.85,${uCol}${dataStart}<=1)`], priority: 2, style: { font: { color: { argb: 'FF8F6112' } } } },
      ],
    });
    ws.addConditionalFormatting({
      ref: `${vCol}${dataStart}:${vCol}${dataEnd}`,
      rules: [{ type: 'expression', formulae: [`AND(ISNUMBER(${vCol}${dataStart}),${vCol}${dataStart}<0)`], priority: 3, style: { font: { color: { argb: NEG } } } }],
    });
  }
  if (report.columns.some((c) => c.kind === 'change') && dataEnd >= dataStart) {
    const idx = report.columns.findIndex((c) => c.kind === 'change');
    const c1 = colL(firstVal + idx);
    const c2 = colL(firstVal + idx + 1);
    ws.addConditionalFormatting({
      ref: `${c1}${dataStart}:${c1}${dataEnd}`,
      rules: [{ type: 'expression', formulae: [`AND(ISNUMBER(${c1}${dataStart}),${c1}${dataStart}<0)`], priority: 4, style: { font: { color: { argb: NEG } } } }],
    });
    ws.addConditionalFormatting({
      ref: `${c2}${dataStart}:${c2}${dataEnd}`,
      rules: [{ type: 'expression', formulae: [`AND(ISNUMBER(${c2}${dataStart}),${c2}${dataStart}<0)`], priority: 5, style: { font: { color: { argb: NEG } } } }],
    });
  }
  const caps: Record<number, number> = { [labelCol]: isWS ? 42 : 56 };
  for (let i = 0; i < nVal; i++) caps[firstVal + i] = 24;
  fitColumns(ws, dataStart - headerRows, caps, fitEndRow);
  return ws;
}
