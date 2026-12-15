import { describe, expect, it } from 'vitest';
import { SYS } from '../../accounting/coa';
import { addTxTo, upsertBudgetIn } from '../../accounting/book';
import { getBooks } from '../../accounting/books';
import { emptyData } from '../../accounting/normalize';
import type { FileDeliveryAdapter } from '../../lib/saveFile';
import ExcelJS from 'exceljs';
import { buildPackageWorkbook, exportPackage, safeExcelText } from '../excel';
import { writeReport } from '../excelReportSheet';
import type { Report } from '../../accounting/types';

describe('safeExcelText', () => {
  it('leaves normal strings untouched', () => {
    expect(safeExcelText('Makan siang')).toBe('Makan siang');
    expect(safeExcelText('BKK/2026/01/0001')).toBe('BKK/2026/01/0001');
    expect(safeExcelText('≥ 1,5x')).toBe('≥ 1,5x');
    expect(safeExcelText('—')).toBe('—');
  });

  it('prefixes OWASP formula-trigger characters with a single quote', () => {
    expect(safeExcelText('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(safeExcelText('+cmd|calc')).toBe("'+cmd|calc");
    expect(safeExcelText('-1+2')).toBe("'-1+2");
    expect(safeExcelText('@SUM(1,2)')).toBe("'@SUM(1,2)");
    expect(safeExcelText('\t=HYPERLINK("https://evil")')).toBe("'\t=HYPERLINK(\"https://evil\")");
    expect(safeExcelText('\r\n+1')).toBe("'\r\n+1");
    expect(safeExcelText('＝1+1')).toBe("'＝1+1");
  });
});

describe('Excel workbook builders', () => {
  function sampleBooks() {
    let d = emptyData();
    d = { ...d, profile: { ...d.profile, name: 'Budi', entityName: 'Dompet Pribadi' } };
    d = addTxTo(d, { type: 'opening', date: '2026-01-01', amount: 10_000_000, accountId: SYS.cash, description: '' }).data;
    d = addTxTo(d, { type: 'income', date: '2026-01-05', amount: 5_000_000, accountId: SYS.cash, categoryId: 'acc-salary', description: 'Gaji Januari' }).data;
    d = addTxTo(d, {
      type: 'expense',
      date: '2026-01-10',
      amount: 350_000,
      accountId: SYS.cash,
      categoryId: 'acc-food',
      description: '=SUM(1,2) makan siang',
      note: '+bonus',
    }).data;
    d = upsertBudgetIn(d, 'acc-food', 1_000_000);
    return getBooks(d);
  }

  it('builds balanced financial package workbook with formulas, cross-sheet cover links, and OWASP escaping', () => {
    const b = sampleBooks();
    const { workbook } = buildPackageWorkbook(b, {
      from: '2026-01-01',
      to: '2026-01-31',
      compare: false,
      include: new Set(['laba-rugi', 'neraca', 'jurnal', 'transaksi', 'anggaran']),
    });

    const names = workbook.worksheets.map((ws) => ws.name);
    expect(names).toEqual(['Sampul', 'Laba Rugi', 'Posisi Keuangan', 'Anggaran', 'Jurnal Umum', 'Transaksi']);

    // Sampul berisi rumus lintas-lembar ke Laba Rugi & Posisi Keuangan
    const cover = workbook.getWorksheet('Sampul')!;
    const formulas: string[] = [];
    cover.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.value && typeof cell.value === 'object' && 'formula' in cell.value && typeof cell.value.formula === 'string')
          formulas.push(cell.value.formula);
      }),
    );
    expect(formulas.some((f) => f.startsWith("'Laba Rugi'!"))).toBe(true);
    expect(formulas.some((f) => f.startsWith("'Posisi Keuangan'!"))).toBe(true);

    // Transaksi meng-escape teks pemicu formula & punya SUBTOTAL
    const txSheet = workbook.getWorksheet('Transaksi')!;
    const txValues: unknown[] = [];
    txSheet.eachRow((row) => row.eachCell((cell) => txValues.push(cell.value)));
    expect(txValues).toContain("'=SUM(1,2) makan siang");
    expect(txValues).toContain("'+bonus");
    expect(txValues.some((v) => typeof v === 'object' && v !== null && 'formula' in v && String((v as { formula: string }).formula).startsWith('SUBTOTAL(109,'))).toBe(true);

    // Posisi Keuangan memiliki kontrol keseimbangan berbasis rumus
    const bs = workbook.getWorksheet('Posisi Keuangan')!;
    let hasControl = false;
    bs.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.value === 'Kontrol: Aset − (Liabilitas + Ekuitas)') hasControl = true;
      }),
    );
    expect(hasControl).toBe(true);
  });

  it('writes real control diff and failure status when report totals do not balance', () => {
    const wb = new ExcelJS.Workbook();
    const unbalanced: Report = {
      id: 'balance-sheet',
      title: 'Laporan Posisi Keuangan',
      subtitle: 'Per 31 Jan 2026',
      columns: [
        { label: '31 Jan 2026', kind: 'value' },
        { label: '31 Des 2025', kind: 'value' },
      ],
      rows: [
        { key: 't-assets', label: 'TOTAL ASET', kind: 'grandtotal', indent: 0, values: [1_000_000, 900_000] },
        { key: 't-le', label: 'TOTAL LIABILITAS & EKUITAS', kind: 'grandtotal', indent: 0, values: [900_000, 900_000] },
      ],
    };
    const ws = writeReport(wb, { entity: 'Test', owner: 'Budi', refs: new Map() }, unbalanced, 'Posisi Keuangan', { tab: 'FF3B6A96' });
    let diffResult: unknown = null;
    let statusResult: unknown = null;
    ws.eachRow((row) => {
      if (row.getCell(1).value === 'Kontrol: Aset − (Liabilitas + Ekuitas)') {
        const c2 = row.getCell(2).value as { result?: unknown };
        const c3 = row.getCell(3).value as { result?: unknown };
        diffResult = c2?.result;
        statusResult = c3?.result;
      }
    });
    expect(diffResult).toBe(100_000);
    expect(statusResult).toBe('✗ Periksa');

    const smallDiff: Report = {
      ...unbalanced,
      rows: [
        { key: 't-assets', label: 'TOTAL ASET', kind: 'grandtotal', indent: 0, values: [1_000_000.5, 900_000] },
        { key: 't-le', label: 'TOTAL LIABILITAS & EKUITAS', kind: 'grandtotal', indent: 0, values: [1_000_000, 900_000] },
      ],
    };
    const wsSmall = writeReport(new ExcelJS.Workbook(), { entity: 'Test', owner: 'Budi', refs: new Map() }, smallDiff, 'Posisi Keuangan', { tab: 'FF3B6A96' });
    let smallStatus: unknown = null;
    wsSmall.eachRow((row) => {
      if (row.getCell(1).value === 'Kontrol: Aset − (Liabilitas + Ekuitas)') {
        smallStatus = (row.getCell(3).value as { result?: unknown })?.result;
      }
    });
    expect(smallStatus).toBe('✗ Periksa');
  });

  it('uses Excel HYPERLINK() formulas instead of invalid OOXML external # hyperlinks on Sampul', () => {
    const b = sampleBooks();
    const { workbook } = buildPackageWorkbook(b, {
      from: '2026-01-01',
      to: '2026-01-31',
      compare: false,
      include: new Set(['laba-rugi', 'neraca']),
    });
    const cover = workbook.getWorksheet('Sampul')!;
    let hasRawHashHyperlink = false;
    let hyperlinkFormulas = 0;
    cover.eachRow((row) =>
      row.eachCell((cell) => {
        const v = cell.value;
        if (v && typeof v === 'object' && 'hyperlink' in v && typeof v.hyperlink === 'string' && v.hyperlink.startsWith('#')) {
          hasRawHashHyperlink = true;
        }
        if (v && typeof v === 'object' && 'formula' in v && typeof v.formula === 'string' && v.formula.startsWith('HYPERLINK("#')) {
          hyperlinkFormulas++;
        }
      }),
    );
    expect(hasRawHashHyperlink).toBe(false);
    expect(hyperlinkFormulas).toBeGreaterThanOrEqual(2);
  });

  it('delivers xlsx buffer through injectable FileDeliveryAdapter and reports false on failure', async () => {
    const b = sampleBooks();
    const received: { fileName: string; size: number }[] = [];
    const memAdapter: FileDeliveryAdapter = async ({ fileName, blob }) => {
      received.push({ fileName, size: blob.size });
      return { ok: true, path: `/mem/${fileName}`, native: false };
    };
    const ok = await exportPackage(b, { from: '2026-01-01', to: '2026-01-31', compare: false, include: new Set(['laba-rugi']) }, memAdapter);
    expect(ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0].fileName).toMatch(/\.xlsx$/);
    expect(received[0].size).toBeGreaterThan(2000);

    const failAdapter: FileDeliveryAdapter = async () => ({ ok: false, error: 'disk full' });
    const failed = await exportPackage(b, { from: '2026-01-01', to: '2026-01-31', compare: false, include: new Set(['laba-rugi']) }, failAdapter);
    expect(failed).toBe(false);
  });
});
