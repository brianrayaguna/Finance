import ExcelJS from 'exceljs';
import type { Cell, Fill, Font, Row, Workbook, Worksheet } from 'exceljs';
import type { Books } from '../accounting/books';
import { parseISO, round2 } from '../lib/format';

export const INK = 'FF1B1917';
export const INK_2 = 'FF48443F';
export const INK_3 = 'FF6A6561';
export const ACCENT = 'FF163300';
export const HEAD_FILL = 'FFF2EEE5';
export const TOTAL_FILL = 'FFF9F7F2';
export const GRAND_FILL = 'FFECE7DE';
export const LINE = 'FFDBD4C7';
export const ZEBRA = 'FFFBFAF7';
export const POS = 'FF2F6B4E';
export const NEG = 'FF9B4A2D';

export const FONT = 'Calibri';
export const NUM = '#,##0;(#,##0);"–"';
export const PCT = '0.0%;(0.0%);"–"';
export const DATE = 'dd/mm/yyyy';

export const font = (o: Partial<Font> = {}): Partial<Font> => ({ name: FONT, size: 10.5, color: { argb: INK }, ...o });
export const fill = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
export const thin = { style: 'thin' as const, color: { argb: LINE } };
export const hair = { style: 'hair' as const, color: { argb: LINE } };
export const inkThin = { style: 'thin' as const, color: { argb: INK } };
export const doubleInk = { style: 'double' as const, color: { argb: INK } };

export const colL = (n: number) => {
  let s = '';
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

export const xDate = (iso: string) => {
  const d = parseISO(iso);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
};

export const safeName = (s: string) => s.replace(/[\\/*?:[\]]/g, '').slice(0, 31);
export const qSheet = (s: string) => `'${safeName(s).replace(/'/g, "''")}'`;
export const sheetTarget = (s: string, cell: string) => `#${qSheet(s)}!${cell}`;
export const sheetFormulaLink = (s: string, cell: string, label: string) => {
  const esc = (v: string) => v.replace(/"/g, '""');
  return { formula: `HYPERLINK("${esc(sheetTarget(s, cell))}","${esc(label)}")`, result: label };
};

const FORMULA_PREFIX = /^[\t\r\n]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/;

export function safeExcelText(s: string): string {
  return FORMULA_PREFIX.test(s) ? `'${s}` : s;
}

export function fitColumns(ws: Worksheet, fromRow: number, maxWidths: Record<number, number> = {}, toRow = Infinity) {
  const widths = new Map<number, number>();
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber < fromRow || rowNumber > toRow) return;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      if (cell.isMerged) return;
      const v = cell.value;
      const raw = v && typeof v === 'object' ? ('result' in v ? v.result : 'text' in v ? v.text : v) : v;
      let len = 0;
      if (raw instanceof Date) len = 10;
      else if (typeof raw === 'number' && Number.isFinite(raw)) {
        if (cell.numFmt === PCT) len = `${Math.abs(raw * 100).toFixed(1)}%`.length + (raw < 0 ? 2 : 0);
        else if (cell.numFmt === '0.0" bln"') len = `${raw.toFixed(1)} bln`.length;
        else if (cell.numFmt === '0.00"x"') len = `${raw.toFixed(2)}x`.length;
        else len = Math.round(Math.abs(raw)).toLocaleString('en-US').length + (raw < 0 ? 2 : 0);
      } else if (typeof raw === 'string' && raw) {
        len = Math.max(...raw.split('\n').map((s) => s.length));
      }
      if (len > 0) widths.set(colNumber, Math.max(widths.get(colNumber) ?? 0, len + 2));
    });
  });
  for (const [colNumber, measured] of widths) {
    const col = ws.getColumn(colNumber);
    const cur = col.width ?? 10;
    if (measured > cur) col.width = Math.min(maxWidths[colNumber] ?? 48, measured);
  }
}

export interface Ctx {
  entity: string;
  owner: string;
  refs: Map<string, Map<string, { cell: string; value: number }>>;
}

export const ctxOf = (b: Books): Ctx => ({
  entity: b.data.profile.entityName || 'Buku Keuangan',
  owner: b.data.profile.name,
  refs: new Map(),
});

export function newWorkbook(b: Books, title: string): Workbook {
  const wb = new ExcelJS.Workbook();
  Object.assign(wb, {
    creator: b.data.profile.name || 'Keuanganku',
    lastModifiedBy: 'Keuanganku',
    company: b.data.profile.entityName,
    title,
    subject: 'Laporan Keuangan',
    created: new Date(),
    modified: new Date(),
  });
  wb.calcProperties.fullCalcOnLoad = true;
  return wb;
}

export function addSheet(wb: Workbook, name: string, opts: { landscape?: boolean; tab?: string; freeze?: number; freezeCol?: number } = {}): Worksheet {
  return wb.addWorksheet(safeName(name), {
    properties: { tabColor: { argb: opts.tab ?? ACCENT }, defaultRowHeight: 17 },
    views: [{ showGridLines: false, state: opts.freeze || opts.freezeCol ? 'frozen' : 'normal', ySplit: opts.freeze ?? 0, xSplit: opts.freezeCol ?? 0, zoomScale: 100 }],
    pageSetup: {
      paperSize: 9,
      orientation: opts.landscape ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.45, right: 0.45, top: 0.6, bottom: 0.65, header: 0.3, footer: 0.3 },
    },
  });
}

export function footer(ws: Worksheet, ctx: Ctx, title: string) {
  const esc = (s: string) => s.replace(/&/g, '&&');
  ws.headerFooter.oddFooter = `&L&"Calibri"&8${esc(ctx.entity)}&C&"Calibri"&8${esc(title)}&R&"Calibri"&8Halaman &P dari &N`;
  ws.headerFooter.oddHeader = `&R&"Calibri"&8Dicetak &D`;
}

export function letterhead(ws: Worksheet, ctx: Ctx, title: string, period: string, lastCol: number, unit = '(Dinyatakan dalam Rupiah, kecuali dinyatakan lain)'): number {
  const L = colL(lastCol);
  const put = (r: number, v: string, f: Partial<Font>, h = 18) => {
    ws.mergeCells(`A${r}:${L}${r}`);
    const c = ws.getCell(`A${r}`);
    c.value = v;
    c.font = font(f);
    c.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(r).height = h;
  };
  put(1, safeExcelText(ctx.entity.toUpperCase()), { size: 14, bold: true }, 22);
  put(2, title, { size: 12.5, bold: true, color: { argb: ACCENT } }, 19);
  put(3, period, { size: 10, italic: true, color: { argb: INK_2 } });
  put(4, unit, { size: 8.5, color: { argb: INK_3 } }, 15);
  ws.getRow(5).height = 4;
  for (let c = 1; c <= lastCol; c++) ws.getRow(5).getCell(c).fill = fill(ACCENT);
  ws.getRow(6).height = 8;
  return 7;
}

export function headerCell(c: Cell, v: string, align: 'left' | 'right' | 'center' = 'left') {
  c.value = v;
  c.font = font({ bold: true, size: 10, color: { argb: INK } });
  c.fill = fill(HEAD_FILL);
  c.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
  c.border = { top: inkThin, bottom: inkThin };
}

export function writeEmptyRow(ws: Worksheet, r: number, lastCol: number, text: string) {
  const row = ws.getRow(r);
  if (lastCol > 1) ws.mergeCells(r, 1, r, lastCol);
  const c = row.getCell(1);
  c.value = text;
  c.font = font({ italic: true, size: 10, color: { argb: INK_3 } });
  c.alignment = { horizontal: 'left', vertical: 'middle' };
  row.height = 20;
}

export function styleTotalRow(row: Row, lastCol: number, numFromCol: number, bg = GRAND_FILL, size = 10.5) {
  for (let c = 1; c <= lastCol; c++) {
    const cell = row.getCell(c);
    cell.font = font({ bold: true, size });
    cell.fill = fill(bg);
    cell.border = { top: inkThin, bottom: doubleInk };
    if (c >= numFromCol) cell.numFmt = NUM;
  }
}

export function writeCheckRow(ws: Worksheet, r: number, labelCol: number, valCol: number, statusCol: number | null, label: string, formula: string, actualDiff: number, eps = 1) {
  const x = ws.getRow(r);
  const diff = round2(actualDiff);
  const ok = Math.abs(diff) < eps;
  const muted = font({ italic: true, size: 9.5, color: { argb: INK_3 } });
  x.getCell(labelCol).value = label;
  x.getCell(labelCol).font = muted;
  const c = x.getCell(valCol);
  c.value = { formula, result: diff };
  c.numFmt = NUM;
  c.font = muted;
  c.alignment = { horizontal: 'right' };
  if (statusCol) {
    const s = x.getCell(statusCol);
    s.value = { formula: `IF(ABS(${colL(valCol)}${r})<${eps},"✓ Seimbang","✗ Periksa")`, result: ok ? '✓ Seimbang' : '✗ Periksa' };
    s.font = font({ bold: true, size: 9.5, color: { argb: ok ? POS : NEG } });
    s.alignment = { horizontal: 'right' };
  }
}

export function setupHeaderSheet(
  wb: Workbook,
  ctx: Ctx,
  name: string,
  title: string,
  period: string,
  headers: string[],
  widths: number[],
  opts: { landscape?: boolean; tab?: string; rightFrom?: number; headerHeight?: number } = {},
) {
  const ws = addSheet(wb, name, { landscape: opts.landscape ?? true, tab: opts.tab, freeze: 7 });
  footer(ws, ctx, title);
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const headRow = letterhead(ws, ctx, title, period, headers.length);
  const hr = ws.getRow(headRow);
  headers.forEach((h, i) => headerCell(hr.getCell(i + 1), h, opts.rightFrom !== undefined && i >= opts.rightFrom ? 'right' : 'left'));
  hr.height = opts.headerHeight ?? 20;
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`;
  return { ws, headRow };
}

export interface ColDef {
  header: string;
  width: number;
  kind?: 'text' | 'date' | 'money' | 'int' | 'pct' | 'code';
  total?: boolean;
  align?: 'left' | 'right' | 'center';
}

export function applyColFormat(c: Cell, def: ColDef, baseFont?: Partial<Font>) {
  if (def.kind === 'date') {
    c.numFmt = DATE;
    c.alignment = { horizontal: 'left' };
  } else if (def.kind === 'money') c.numFmt = NUM;
  else if (def.kind === 'int') c.numFmt = '#,##0';
  else if (def.kind === 'pct') c.numFmt = PCT;
  else if (def.kind === 'code') c.font = font({ size: 9.5, color: { argb: INK_2 }, ...baseFont });
  if (def.align) c.alignment = { horizontal: def.align };
}

export function writeTable(
  wb: Workbook,
  ctx: Ctx,
  name: string,
  title: string,
  period: string,
  cols: ColDef[],
  rows: (string | number | Date | null | { formula: string; result: number })[][],
  opts: { landscape?: boolean; tab?: string; rowStyle?: (i: number) => Partial<Font> | undefined; emptyText?: string } = {},
): Worksheet {
  const ws = addSheet(wb, name, { landscape: opts.landscape ?? cols.length > 6, tab: opts.tab ?? 'FF78736A', freeze: 7 });
  footer(ws, ctx, title);
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  const headRow = letterhead(ws, ctx, title, period, cols.length);
  const hr = ws.getRow(headRow);
  cols.forEach((c, i) => headerCell(hr.getCell(i + 1), c.header, c.align ?? (c.kind === 'money' || c.kind === 'int' || c.kind === 'pct' ? 'right' : 'left')));
  hr.height = 22;
  ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`;
  const first = headRow + 1;
  let r = first;
  rows.forEach((vals, i) => {
    const x = ws.getRow(r++);
    const f = opts.rowStyle?.(i);
    vals.forEach((v, ci) => {
      const c = x.getCell(ci + 1);
      c.value = (typeof v === 'string' ? safeExcelText(v) : v) as ExcelJS.CellValue;
      c.font = font({ size: 10, ...f });
      c.border = { bottom: hair };
      if (i % 2 === 1) c.fill = fill(ZEBRA);
      applyColFormat(c, cols[ci], f);
    });
  });
  const last = r - 1;
  if (rows.length) {
    ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: cols.length } };
    const firstTotal = cols.findIndex((c) => c.total);
    if (firstTotal >= 0) {
      const x = ws.getRow(r);
      styleTotalRow(x, cols.length, cols.length + 1);
      cols.forEach((c, ci) => {
        if (!c.total) return;
        const cell = x.getCell(ci + 1);
        const L = colL(ci + 1);
        const sum = rows.reduce((s, row) => {
          const v = row[ci];
          return s + (typeof v === 'number' ? v : v && typeof v === 'object' && 'result' in v && typeof v.result === 'number' ? v.result : 0);
        }, 0);
        cell.value = { formula: `SUBTOTAL(109,${L}${first}:${L}${last})`, result: round2(sum) };
        cell.numFmt = NUM;
      });
      if (firstTotal > 0) {
        x.getCell(1).value = 'JUMLAH (sesuai filter)';
        x.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
        if (firstTotal > 1) ws.mergeCells(r, 1, r, firstTotal);
      }
      x.height = 20;
    }
  } else {
    writeEmptyRow(ws, r, cols.length, opts.emptyText ?? 'Tidak ada data pada periode ini.');
  }
  const caps: Record<number, number> = {};
  cols.forEach((c, i) => {
    caps[i + 1] = c.kind === 'money' || c.kind === 'int' ? 24 : Math.max(c.width + 12, 48);
  });
  fitColumns(ws, headRow, caps);
  return ws;
}
