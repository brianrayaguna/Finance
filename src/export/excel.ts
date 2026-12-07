/*
 * Ekspor Excel berstandar pelaporan keuangan:
 * builder murni menghasilkan ExcelJS.Workbook (dapat diuji langsung),
 * lalu wrapper pengiriman menulis ke berkas lewat port saveFile.
 */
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

/* ───────── Builder murni (test seam) ───────── */

export function buildReportsWorkbook(b: Books, reports: Report[], base: string): BuiltWorkbook {
  const workbook = newWorkbook(b, base);
  const ctx = ctxOf(b);
  for (const r of reports) {
    const meta = REPORT_SHEET[r.id] ?? { name: r.title, tab: ACCENT };
    writeReport(workbook, ctx, r, meta.name, { tab: meta.tab });
  }
  return { workbook, baseName: `${ctx.entity} - ${base}` };
}

export function buildRatiosWorkbook(b: Books, list: Ratio[], p: { from: string; to: string }): BuiltWorkbook {
  const workbook = newWorkbook(b, 'Rasio Keuangan');
  const ctx = ctxOf(b);
  writeRatios(workbook, ctx, list, p.from, p.to);
  return { workbook, baseName: `${ctx.entity} - Rasio Keuangan ${p.to}` };
}

export function buildTransactionsWorkbook(b: Books, txs: Transaction[], p: { from: string; to: string }, today = todayISO()): BuiltWorkbook {
  const workbook = newWorkbook(b, 'Daftar Transaksi');
  const ctx = ctxOf(b);
  const { from, to } = resolveBounds(p, txs, today, { toMode: 'max' });
  writeTransactions(workbook, ctx, b, txs, `Periode ${periodLabel(from, to)}, ${txs.length} transaksi`);
  return { workbook, baseName: `${ctx.entity} - Transaksi ${from} sd ${to}` };
}

export function buildJournalWorkbook(b: Books, entries: JournalEntry[], p: { from: string; to: string }, today = todayISO()): BuiltWorkbook {
  const workbook = newWorkbook(b, 'Jurnal Umum');
  const ctx = ctxOf(b);
  const { from, to } = resolveBounds(p, entries, today, { toMode: 'max' });
  writeJournal(workbook, ctx, b, entries, `Untuk periode ${periodLabel(from, to)}`);
  return { workbook, baseName: `${ctx.entity} - Jurnal Umum ${from} sd ${to}` };
}

export function buildLedgerWorkbook(b: Books, p: { from: string; to: string }, ids?: string[], today = todayISO()): BuiltWorkbook {
  const workbook = newWorkbook(b, 'Buku Besar');
  const ctx = ctxOf(b);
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
  const workbook = newWorkbook(b, 'Laporan Keuangan');
  const ctx = ctxOf(b);
  const P = { from, to, label: periodLabel(from, to) };
  const cover = addSheet(workbook, 'Sampul', { tab: INK });
  const toc: { sheet: string; desc: string }[] = [];
  const add = (sheet: string, desc: string) => toc.push({ sheet, desc });

  // Laporan utama dibangun lebih dulu agar ikhtisar sampul dapat merujuk selnya
  if (include.has('laba-rugi')) {
    writeReport(workbook, ctx, incomeStatement(b, makePeriods(from, to, compare), ctx.entity), 'Laba Rugi', { tab: 'FF4C8A58' });
    add('Laba Rugi', 'Pendapatan, beban, laba operasional, dan laba bersih');
  }
  if (include.has('neraca')) {
    writeReport(workbook, ctx, balanceSheet(b, makeDates(to, compare, from), ctx.entity), 'Posisi Keuangan', { tab: 'FF3B6A96' });
    add('Posisi Keuangan', 'Aset, liabilitas, dan ekuitas pada akhir periode');
  }
  if (include.has('arus-kas')) {
    writeReport(workbook, ctx, cashFlowStatement(b, makePeriods(from, to, compare), ctx.entity), 'Arus Kas', { tab: 'FF2E7F80' });
    add('Arus Kas', 'Metode langsung dengan rekonsiliasi metode tidak langsung');
  }
  if (include.has('ekuitas')) {
    writeReport(workbook, ctx, equityStatement(b, P, ctx.entity), 'Perubahan Ekuitas', { tab: 'FFB8603C', landscape: true });
    add('Perubahan Ekuitas', 'Mutasi modal, prive, dan saldo laba');
  }
  if (include.has('rasio')) {
    writeRatios(workbook, ctx, ratios(b, P), from, to);
    add('Rasio Keuangan', 'Likuiditas, solvabilitas, profitabilitas, kesehatan keuangan');
  }
  if (include.has('anggaran')) {
    writeReport(workbook, ctx, budgetReport(b, P, ctx.entity), 'Anggaran', { tab: 'FFC8792C' });
    add('Anggaran', 'Anggaran vs realisasi per kategori beban');
  }
  if (include.has('umur-piutang')) {
    writeReport(workbook, ctx, agingReport(b.data, 'receivable', to, ctx.entity), 'Umur Piutang', { tab: 'FF2E7F80', landscape: true });
    add('Umur Piutang', 'Pengelompokan piutang berdasarkan umur jatuh tempo');
  }
  if (include.has('umur-hutang')) {
    writeReport(workbook, ctx, agingReport(b.data, 'payable', to, ctx.entity), 'Umur Hutang', { tab: 'FFC8792C', landscape: true });
    add('Umur Hutang', 'Pengelompokan hutang berdasarkan umur jatuh tempo');
  }
  if (include.has('neraca-saldo')) {
    writeReport(workbook, ctx, trialBalance(b, to, ctx.entity), 'Neraca Saldo', { tab: 'FF78736A' });
    add('Neraca Saldo', 'Saldo debit dan kredit seluruh akun sebelum penutupan');
  }
  if (include.has('lajur')) {
    writeReport(workbook, ctx, worksheetReport(b, P, ctx.entity), 'Neraca Lajur', { tab: 'FF57609F', landscape: true });
    add('Neraca Lajur', 'Kertas kerja 10 kolom: NS, penyesuaian, NSD, laba rugi, neraca');
  }
  if (include.has('jurnal')) {
    writeJournal(workbook, ctx, b, b.entries.filter((e) => e.date >= from && e.date <= to), `Untuk periode ${periodLabel(from, to)}`);
    add('Jurnal Umum', 'Seluruh jurnal periode berjalan termasuk penyesuaian');
  }
  if (include.has('penutup')) {
    writeClosing(workbook, ctx, b, from, to);
    add('Jurnal Penutup', 'Penutupan akun nominal ke saldo laba');
  }
  if (include.has('buku-besar')) {
    writeLedger(workbook, ctx, b, from, to);
    add('Buku Besar', 'Mutasi dan saldo berjalan per akun dengan rumus');
  }
  if (include.has('transaksi')) {
    writeTransactions(workbook, ctx, b, b.data.transactions.filter((t) => t.date >= from && t.date <= to), `Periode ${periodLabel(from, to)}`);
    add('Transaksi', 'Daftar transaksi dengan filter dan subtotal otomatis');
  }
  if (include.has('aset')) {
    writeAssets(workbook, ctx, b, to);
    add('Aset Tetap', 'Daftar aset, akumulasi penyusutan, dan nilai buku');
  }
  if (include.has('bagan-akun')) {
    writeCoa(workbook, ctx, b, to);
    add('Bagan Akun', 'Struktur akun, saldo normal, dan saldo akhir');
  }

  footer(cover, ctx, 'Sampul');
  writeCover(cover, ctx, from, to, toc);
  return { workbook, baseName: `${ctx.entity} - Laporan Keuangan ${periodLabel(from, to)}` };
}

/* ───────── API pengiriman berkas ───────── */

export async function exportReports(b: Books, reports: Report[], base: string, adapter?: FileDeliveryAdapter) {
  await deliverWorkbook(buildReportsWorkbook(b, reports, base), adapter);
}

export async function exportRatios(b: Books, list: Ratio[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) {
  await deliverWorkbook(buildRatiosWorkbook(b, list, p), adapter);
}

export async function exportTransactions(b: Books, txs: Transaction[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) {
  await deliverWorkbook(buildTransactionsWorkbook(b, txs, p), adapter);
}

export async function exportJournal(b: Books, entries: JournalEntry[], p: { from: string; to: string }, adapter?: FileDeliveryAdapter) {
  await deliverWorkbook(buildJournalWorkbook(b, entries, p), adapter);
}

export async function exportLedger(b: Books, p: { from: string; to: string }, ids?: string[], adapter?: FileDeliveryAdapter) {
  await deliverWorkbook(buildLedgerWorkbook(b, p, ids), adapter);
}

export async function exportPackage(
  b: Books,
  o: { from: string; to: string; compare: boolean; include: Set<string> },
  adapter?: FileDeliveryAdapter,
) {
  await deliverWorkbook(buildPackageWorkbook(b, o), adapter);
}
