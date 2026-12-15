import type { Borders, Font, Workbook, Worksheet } from 'exceljs';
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
  doubleInk,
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
  writeCheckRow,
  type Ctx,
} from './excelCore';

export const REPORT_SHEET: Record<string, { name: string; tab: string; landscape?: boolean }> = {
  'income-statement': { name: 'Laba Rugi', tab: 'FF4C8A58' },
  'balance-sheet': { name: 'Posisi Keuangan', tab: 'FF3B6A96' },
  'cash-flow': { name: 'Arus Kas', tab: 'FF2E7F80' },
  equity: { name: 'Perubahan Ekuitas', tab: 'FFB8603C', landscape: true },
  'trial-balance': { name: 'Neraca Saldo', tab: 'FF78736A' },
  worksheet: { name: 'Neraca Lajur', tab: 'FF57609F', landscape: true },
  budget: { name: 'Anggaran', tab: 'FFC8792C' },
  'aging-ar': { name: 'Umur Piutang', tab: 'FF2E7F80', landscape: true },
  'aging-ap': { name: 'Umur Hutang', tab: 'FFC8792C', landscape: true },
};

function writeNoteLine(ws: Worksheet, r: number, fromCol: number, toCol: number, text: string, f: Partial<Font>) {
  const rowRef = ws.getRow(r);
  if (toCol > fromCol) ws.mergeCells(r, fromCol, r, toCol);
  const x = rowRef.getCell(fromCol);
  x.value = text;
  x.font = font(f);
  x.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  rowRef.height = Math.max(16, Math.ceil(text.length / 80) * 14);
}

function addNegHighlight(ws: Worksheet, col: string, start: number, end: number, priority: number) {
  ws.addConditionalFormatting({
    ref: `${col}${start}:${col}${end}`,
    rules: [{ type: 'expression', formulae: [`AND(ISNUMBER(${col}${start}),${col}${start}<0)`], priority, style: { font: { color: { argb: NEG } } } }],
  });
}

export function writeReport(wb: Workbook, ctx: Ctx, report: Report, sheetName: string, opts: { tab?: string; landscape?: boolean } = {}): Worksheet {
  const isWS = report.id === 'worksheet';
  const isAging = report.id.startsWith('aging');
  const hasCode = ['trial-balance', 'worksheet', 'aging-ar', 'aging-ap'].includes(report.id);
  const labelCol = hasCode ? 2 : 1;
  const firstVal = labelCol + 1;
  const nVal = report.columns.length;
  const lastCol = labelCol + nVal;
  const headerRows = isWS ? 2 : 1;
  const ws = addSheet(wb, sheetName, { landscape: opts.landscape ?? (isWS || nVal > 4), tab: opts.tab, freeze: 6 + headerRows, freezeCol: isWS ? labelCol : 0 });
  footer(ws, ctx, report.title);

  if (hasCode) ws.getColumn(1).width = isAging ? 13 : 10;
  ws.getColumn(labelCol).width = isWS ? 34 : isAging ? 44 : 54;
  for (let i = 0; i < nVal; i++) ws.getColumn(firstVal + i).width = isWS ? 15 : report.columns[i].kind === 'percent' ? 10 : report.columns[i].label.length > 15 ? 20 : 18;

  let r = letterhead(ws, ctx, report.title, report.subtitle, lastCol);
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
    const hr = ws.getRow(r++);
    if (hasCode) headerCell(hr.getCell(1), isAging ? 'Jatuh Tempo' : 'Kode');
    headerCell(hr.getCell(labelCol), report.id === 'trial-balance' ? 'Nama Akun' : 'Keterangan');
    report.columns.forEach((c, i) => headerCell(hr.getCell(firstVal + i), c.sub && nVal <= 4 ? `${c.label}\n${c.sub}` : c.label, 'right'));
    hr.height = (report.columns.some((c) => c.sub) && nVal <= 4) || report.columns.some((c) => c.label.length > 15) ? 30 : 20;
  }
  ws.pageSetup.printTitlesRow = `${r - headerRows}:${r - 1}`;

  const rowOf = new Map<string, number>();
  report.rows.forEach((row, i) => rowOf.set(row.key, r + i));
  const refs = new Map<string, { cell: string; value: number }>();
  ctx.refs.set(ws.name, refs);

  const formulaFor = (row: ReportRow, L: string): string | null => {
    if (!row.formula) return null;
    const plus = row.formula.plus.map((k) => rowOf.get(k)).filter((x): x is number => !!x);
    const minus = (row.formula.minus ?? []).map((k) => rowOf.get(k)).filter((x): x is number => !!x);
    if (!plus.length && !minus.length) return '0';
    const sorted = [...plus].sort((a, b) => a - b);
    if (!minus.length && sorted.length > 2 && sorted[sorted.length - 1] - sorted[0] === sorted.length - 1) return `SUM(${L}${sorted[0]}:${L}${sorted[sorted.length - 1]})`;
    return [...plus.map((n) => `+${L}${n}`), ...minus.map((n) => `-${L}${n}`)].join('').replace(/^\+/, '') || '0';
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

    const baseFont = font({
      bold: ['section', 'subtotal', 'total', 'grandtotal'].includes(row.kind),
      italic: row.kind === 'note' || row.italic,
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
        const [iA, iB] = col.of;
        const A = `${colL(firstVal + iA)}${r}`;
        const B = `${colL(firstVal + iB)}${r}`;
        const a = row.values[iA] ?? 0;
        const bb = row.values[iB] ?? 0;
        const isChange = col.kind === 'change';
        cell.value = isChange
          ? { formula: `${A}-${B}`, result: round2(a - bb) }
          : { formula: `IF(${B}=0,"",(${A}-${B})/ABS(${B}))`, result: bb ? (a - bb) / Math.abs(bb) : '' };
        cell.numFmt = isChange ? NUM : PCT;
        return;
      }
      if (report.id === 'budget' && ['account', 'subtotal', 'grandtotal'].includes(row.kind) && (ci === 2 || ci === 3)) {
        const A = `${colL(firstVal)}${r}`;
        const B = `${colL(firstVal + 1)}${r}`;
        const a = row.values[0] ?? 0;
        const bb = row.values[1] ?? 0;
        cell.value = ci === 2 ? { formula: `${A}-${B}`, result: round2(a - bb) } : { formula: `IF(${A}=0,"",${B}/${A})`, result: a ? bb / a : '' };
        cell.numFmt = ci === 2 ? NUM : PCT;
        return;
      }
      const v = row.values[ci];
      if (v === null || v === undefined) return;
      const isPct = row.unit === 'pct' || col.unit === 'pct';
      const val = isPct ? v / 100 : v;
      const f = formulaFor(row, L);
      cell.value = f
        ? { formula: f, result: val }
        : row.rowSumColumns && ci === nVal - 1 && nVal > 1
          ? { formula: `SUM(${colL(firstVal)}${r}:${colL(firstVal + nVal - 2)}${r})`, result: val }
          : val;
      cell.numFmt = isPct ? PCT : NUM;
    });

    const valueCells = report.columns.map((_, ci) => x.getCell(firstVal + ci));
    if (row.kind === 'subtotal') valueCells.forEach((c) => (c.border = { top: thin }));
    else if (row.kind === 'total' || row.kind === 'grandtotal') {
      const bg = row.kind === 'total' ? TOTAL_FILL : GRAND_FILL;
      for (let c = 1; c <= lastCol; c++) x.getCell(c).fill = fill(bg);
      const border: Partial<Borders> = row.kind === 'total' ? { top: inkThin } : { top: inkThin, bottom: doubleInk };
      valueCells.forEach((c) => (c.border = border));
    } else if (row.kind === 'account' && (report.id === 'trial-balance' || isWS)) {
      for (let c = 1; c <= lastCol; c++) x.getCell(c).border = { bottom: hair };
    }
    x.height = row.kind === 'section' || row.kind === 'grandtotal' ? 20 : 17;
    r++;
  }
  const dataEnd = r - 1;

  const rowVal = (k: string, ci = 0) => report.rows.find((row) => row.key === k)?.values[ci] ?? 0;
  const ref = (k: string, ci = 0) => {
    const n = rowOf.get(k);
    return n ? `${colL(firstVal + ci)}${n}` : null;
  };
  const controls: [string, string, string, number, string, number][] = [
    ['balance-sheet', 'Kontrol: Aset − (Liabilitas + Ekuitas)', 't-assets', 0, 't-le', 0],
    ['trial-balance', 'Kontrol: Debit − Kredit', 't-tb', 0, 't-tb', 1],
    ['cash-flow', 'Kontrol: Metode langsung − tidak langsung', 'st-op', 0, 'ind-total', 0],
    ['worksheet', 'Kontrol: Kolom neraca Debit − Kredit', 't-final', 8, 't-final', 9],
  ];
  for (const [id, label, k1, c1, k2, c2] of controls) {
    const a = report.id === id ? ref(k1, c1) : null;
    const bRef = a ? ref(k2, c2) : null;
    if (a && bRef) writeCheckRow(ws, ++r, labelCol, firstVal, firstVal + 1 <= lastCol ? firstVal + 1 : null, label, `${a}-${bRef}`, rowVal(k1, c1) - rowVal(k2, c2), 0.005);
  }
  const fitEndRow = r;

  if (report.checks?.length || report.notes?.length) r++;
  for (const c of report.checks ?? []) writeNoteLine(ws, ++r, labelCol, lastCol, `${c.ok ? '✓' : '✗'} ${c.label}`, { size: 9, color: { argb: c.ok ? POS : NEG } });
  for (const n of report.notes ?? []) writeNoteLine(ws, ++r, labelCol, lastCol, n, { size: 9, italic: true, color: { argb: INK_2 } });

  if (report.id === 'budget' && dataEnd >= dataStart) {
    const uCol = colL(firstVal + 3);
    ws.addConditionalFormatting({
      ref: `${uCol}${dataStart}:${uCol}${dataEnd}`,
      rules: [
        { type: 'expression', formulae: [`AND(ISNUMBER(${uCol}${dataStart}),${uCol}${dataStart}>1)`], priority: 1, style: { font: { color: { argb: NEG }, bold: true } } },
        { type: 'expression', formulae: [`AND(ISNUMBER(${uCol}${dataStart}),${uCol}${dataStart}>=0.85,${uCol}${dataStart}<=1)`], priority: 2, style: { font: { color: { argb: 'FF8F6112' } } } },
      ],
    });
    addNegHighlight(ws, colL(firstVal + 2), dataStart, dataEnd, 3);
  }
  const changeIdx = report.columns.findIndex((c) => c.kind === 'change');
  if (changeIdx >= 0 && dataEnd >= dataStart) {
    addNegHighlight(ws, colL(firstVal + changeIdx), dataStart, dataEnd, 4);
    addNegHighlight(ws, colL(firstVal + changeIdx + 1), dataStart, dataEnd, 5);
  }
  const caps: Record<number, number> = { [labelCol]: isWS ? 42 : 56 };
  for (let i = 0; i < nVal; i++) caps[firstVal + i] = 24;
  fitColumns(ws, dataStart - headerRows, caps, fitEndRow);
  return ws;
}
