import type { Workbook } from 'exceljs';
import {
  agingReport,
  balanceSheet,
  budgetReport,
  cashFlowStatement,
  equityStatement,
  incomeStatement,
  ratios,
  trialBalance,
  worksheet as worksheetReport,
  type Books,
  type Ratio,
} from '../accounting/reports';
import { makeDates, makePeriods, resolveBounds } from '../accounting/periods';
import type { JournalEntry, Report, Transaction } from '../accounting/types';
import { periodLabel, todayISO } from '../lib/format';
import { saveFile, type FileDeliveryAdapter } from '../lib/saveFile';
import { ACCENT, INK, addSheet, ctxOf, footer, newWorkbook, safeExcelText } from './excelCore';
import { REPORT_SHEET, writeReport } from './excelReportSheet';
import { writeAssets, writeClosing, writeCoa, writeCover, writeJournal, writeLedger, writeRatios, writeTransactions } from './excelSheets';

export { safeExcelText };

export interface BuiltWorkbook {
  workbook: Workbook;
  baseName: string;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function deliverWorkbook({ workbook, baseName }: BuiltWorkbook, adapter?: FileDeliveryAdapter) {
  const buf = await workbook.xlsx.writeBuffer();
  return saveFile({ kind: 'report', name: `${baseName}.xlsx`, mime: XLSX_MIME, blob: new Blob([buf], { type: XLSX_MIME }) }, adapter);
}

function createDoc(b: Books, title: string) {
  return { workbook: newWorkbook(b, title), ctx: ctxOf(b) };
}

export function buildReportsWorkbook(b: Books, reports: Report[], base: string): BuiltWorkbook {
  const { workbook, ctx } = createDoc(b, base);
  for (const r of reports) {
    const meta = REPORT_SHEET[r.id] ?? { name: r.title, tab: ACCENT };
    writeReport(workbook, ctx, r, meta.name, meta);
  }
  return { workbook, baseName: `${ctx.entity} - ${base}` };
}

export function buildRatiosWorkbook(b: Books, list: Ratio[], p: { from: string; to: string }): BuiltWorkbook {
  const { workbook, ctx } = createDoc(b, 'Rasio Keuangan');
  writeRatios(workbook, ctx, list, p.from, p.to);
  return { workbook, baseName: `${ctx.entity} - Rasio Keuangan ${p.to}` };
}

export function buildTransactionsWorkbook(b: Books, txs: Transaction[], p: { from: string; to: string }, today = todayISO()): BuiltWorkbook {
  const { workbook, ctx } = createDoc(b, 'Daftar Transaksi');
  const { from, to } = resolveBounds(p, txs, today, { toMode: 'max' });
  writeTransactions(workbook, ctx, b, txs, `Periode ${periodLabel(from, to)}, ${txs.length} transaksi`);
  return { workbook, baseName: `${ctx.entity} - Transaksi ${from} sd ${to}` };
}

export function buildJournalWorkbook(b: Books, entries: JournalEntry[], p: { from: string; to: string }, today = todayISO()): BuiltWorkbook {
  const { workbook, ctx } = createDoc(b, 'Jurnal Umum');
  const { from, to } = resolveBounds(p, entries, today, { toMode: 'max' });
  writeJournal(workbook, ctx, b, entries, `Untuk periode ${periodLabel(from, to)}`);
  return { workbook, baseName: `${ctx.entity} - Jurnal Umum ${from} sd ${to}` };
}

export function buildLedgerWorkbook(b: Books, p: { from: string; to: string }, ids?: string[], today = todayISO()): BuiltWorkbook {
  const { workbook, ctx } = createDoc(b, 'Buku Besar');
  const { from, to } = resolveBounds(p, b.entries, today, { toMode: 'max' });
  writeLedger(workbook, ctx, b, from, to, ids);
  const name = ids?.length === 1 ? b.acc.get(ids[0])?.name ?? 'Akun' : 'Semua Akun';
  return { workbook, baseName: `${ctx.entity} - Buku Besar ${name} ${from} sd ${to}` };
}

export function buildPackageWorkbook(
  b: Books,
  o: { from: string; to: string; compare: boolean; include: Set<string> },
  today = todayISO(),
): BuiltWorkbook {
  const { compare, include } = o;
  const { from, to } = resolveBounds(o, b.entries, today, { toMode: 'max' });
  const { workbook, ctx } = createDoc(b, 'Laporan Keuangan');
  const P = { from, to, label: periodLabel(from, to) };
  const cover = addSheet(workbook, 'Sampul', { tab: INK });
  const toc: { sheet: string; desc: string }[] = [];

  const putReport = (r: Report, desc: string) => {
    const meta = REPORT_SHEET[r.id];
    writeReport(workbook, ctx, r, meta.name, meta);
    toc.push({ sheet: meta.name, desc });
  };
  const putSheet = (sheet: string, desc: string, run: () => void) => {
    run();
    toc.push({ sheet, desc });
  };

  const steps: [string, () => void][] = [
    ['laba-rugi', () => putReport(incomeStatement(b, makePeriods(from, to, compare), ctx.entity), 'Pendapatan, beban, laba operasional, dan laba bersih')],
    ['neraca', () => putReport(balanceSheet(b, makeDates(to, compare, from), ctx.entity), 'Aset, liabilitas, dan ekuitas pada akhir periode')],
    ['arus-kas', () => putReport(cashFlowStatement(b, makePeriods(from, to, compare), ctx.entity), 'Metode langsung dengan rekonsiliasi metode tidak langsung')],
    ['ekuitas', () => putReport(equityStatement(b, P, ctx.entity), 'Mutasi modal, prive, dan saldo laba')],
    ['rasio', () => putSheet('Rasio Keuangan', 'Likuiditas, solvabilitas, profitabilitas, kesehatan keuangan', () => writeRatios(workbook, ctx, ratios(b, P), from, to))],
    ['anggaran', () => putReport(budgetReport(b, P, ctx.entity), 'Anggaran vs realisasi per kategori beban')],
    ['umur-piutang', () => putReport(agingReport(b.data, 'receivable', to, ctx.entity), 'Pengelompokan piutang berdasarkan umur jatuh tempo')],
    ['umur-hutang', () => putReport(agingReport(b.data, 'payable', to, ctx.entity), 'Pengelompokan hutang berdasarkan umur jatuh tempo')],
    ['neraca-saldo', () => putReport(trialBalance(b, to, ctx.entity), 'Saldo debit dan kredit seluruh akun sebelum penutupan')],
    ['lajur', () => putReport(worksheetReport(b, P, ctx.entity), 'Kertas kerja 10 kolom: NS, penyesuaian, NSD, laba rugi, neraca')],
    ['jurnal', () => putSheet('Jurnal Umum', 'Seluruh jurnal periode berjalan termasuk penyesuaian', () => writeJournal(workbook, ctx, b, b.entries.filter((e) => e.date >= from && e.date <= to), `Untuk periode ${periodLabel(from, to)}`))],
    ['penutup', () => putSheet('Jurnal Penutup', 'Penutupan akun nominal ke saldo laba', () => writeClosing(workbook, ctx, b, from, to))],
    ['buku-besar', () => putSheet('Buku Besar', 'Mutasi dan saldo berjalan per akun dengan rumus', () => writeLedger(workbook, ctx, b, from, to))],
    ['transaksi', () => putSheet('Transaksi', 'Daftar transaksi dengan filter dan subtotal otomatis', () => writeTransactions(workbook, ctx, b, b.data.transactions.filter((t) => t.date >= from && t.date <= to), `Periode ${periodLabel(from, to)}`))],
    ['aset', () => putSheet('Aset Tetap', 'Daftar aset, akumulasi penyusutan, dan nilai buku', () => writeAssets(workbook, ctx, b, to))],
    ['bagan-akun', () => putSheet('Bagan Akun', 'Struktur akun, saldo normal, dan saldo akhir', () => writeCoa(workbook, ctx, b, to))],
  ];

  for (const [id, run] of steps) if (include.has(id)) run();

  footer(cover, ctx, 'Sampul');
  writeCover(cover, ctx, from, to, toc);
  return { workbook, baseName: `${ctx.entity} - Laporan Keuangan ${periodLabel(from, to)}` };
}

export const exportReports = (b: Books, reports: Report[], base: string, adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildReportsWorkbook(b, reports, base), adapter).then((p) => p !== null);

export const exportRatios = (b: Books, list: Ratio[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildRatiosWorkbook(b, list, p), adapter).then((p) => p !== null);

export const exportTransactions = (b: Books, txs: Transaction[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildTransactionsWorkbook(b, txs, p), adapter).then((p) => p !== null);

export const exportJournal = (b: Books, entries: JournalEntry[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildJournalWorkbook(b, entries, p), adapter).then((p) => p !== null);

export const exportLedger = (b: Books, p: { from: string; to: string }, ids?: string[], adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildLedgerWorkbook(b, p, ids), adapter).then((p) => p !== null);

export const exportPackage = (b: Books, o: { from: string; to: string; compare: boolean; include: Set<string> }, adapter?: FileDeliveryAdapter) =>
  deliverWorkbook(buildPackageWorkbook(b, o), adapter).then((p) => p !== null);
