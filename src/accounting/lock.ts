/*
 * Kunci periode (tutup buku).
 * Setelah laporan sebuah periode diterbitkan, angkanya tidak boleh berubah diam-diam. Semua perubahan
 * data melewati satu pintu (commit di store), dan fungsi di sini membandingkan data sebelum/sesudah:
 * transaksi atau aset tetap yang menyentuh tanggal pada/sebelum tanggal kunci ditolak — dari formulir
 * mana pun perubahan itu datang.
 */
import type { Account, AppData, FixedAsset, StockMove, Transaction } from './types';

export const isLocked = (date: string | undefined, lockDate: string | undefined): boolean => !!lockDate && !!date && date <= lockDate;

export interface LockViolation {
  kind: 'tx' | 'asset' | 'stock' | 'account' | 'profile';
  ref: string;
  date: string;
}

/** Bidang aset yang menentukan jurnal perolehan & penyusutan. */
const ASSET_BOOK_KEYS: (keyof FixedAsset)[] = [
  'accountId',
  'acquisitionDate',
  'cost',
  'residualValue',
  'usefulLifeMonths',
  'method',
  'depreciable',
  'funding',
  'paidFromAccountId',
];

const STOCK_BOOK_KEYS: (keyof StockMove)[] = [
  'date',
  'type',
  'itemId',
  'locationId',
  'toLocationId',
  'qty',
  'adjustSign',
  'unitCost',
  'funding',
  'walletAccountId',
  'payableAccountId',
  'batchId',
  'saleTxId',
  'payableTxId',
];

function diffViolations<T extends { id: string; ref: string }>(
  prev: T[],
  next: T[],
  lock: string,
  kind: LockViolation['kind'],
  dateOf: (x: T) => string,
  onModified: (o: T, n: T, locked: (d?: string) => boolean, push: (ref: string, date: string) => void) => void,
): LockViolation[] {
  const out: LockViolation[] = [];
  const locked = (d?: string) => isLocked(d, lock);
  const push = (ref: string, date: string) => out.push({ kind, ref, date });
  const before = new Map(prev.map((x) => [x.id, x]));
  const seen = new Set<string>();
  for (const n of next) {
    seen.add(n.id);
    const o = before.get(n.id);
    if (o === n) continue;
    if (!o) {
      if (locked(dateOf(n))) push(n.ref, dateOf(n));
    } else {
      onModified(o, n, locked, push);
    }
  }
  for (const o of prev) if (!seen.has(o.id) && locked(dateOf(o))) push(o.ref, dateOf(o));
  return out;
}

const txViolations = (prev: Transaction[], next: Transaction[], lock: string) =>
  diffViolations(prev, next, lock, 'tx', (t) => t.date, (o, t, locked, push) => {
    if (locked(o.date) || locked(t.date)) push(o.ref || t.ref, locked(o.date) ? o.date : t.date);
  });

const assetViolations = (prev: FixedAsset[], next: FixedAsset[], lock: string) =>
  diffViolations(prev, next, lock, 'asset', (a) => a.acquisitionDate, (o, a, locked, push) => {
    if (ASSET_BOOK_KEYS.some((k) => o[k] !== a[k]) && (locked(o.acquisitionDate) || locked(a.acquisitionDate)))
      push(o.ref, locked(o.acquisitionDate) ? o.acquisitionDate : a.acquisitionDate);
    const od = o.disposal;
    const nd = a.disposal;
    const disposalChanged = od?.date !== nd?.date || od?.proceeds !== nd?.proceeds || od?.accountId !== nd?.accountId;
    if (disposalChanged && (locked(od?.date) || locked(nd?.date)))
      push(o.ref, (locked(od?.date) ? od?.date : nd?.date) ?? a.acquisitionDate);
  });

const stockViolations = (prev: StockMove[], next: StockMove[], lock: string) =>
  diffViolations(prev, next, lock, 'stock', (m) => m.date, (o, m, locked, push) => {
    if (STOCK_BOOK_KEYS.some((k) => o[k] !== m[k]) && (locked(o.date) || locked(m.date)))
      push(o.ref || m.ref, locked(o.date) ? o.date : m.date);
  });

/** Apakah akun dipakai oleh transaksi/aset yang bertanggal pada atau sebelum tanggal kunci. */
function usedInLocked(data: AppData, id: string, lock: string): boolean {
  const originById = new Map(data.transactions.map((t) => [t.id, t]));
  for (const t of data.transactions) {
    if (!isLocked(t.date, lock)) continue;
    if (t.accountId === id || t.toAccountId === id || t.categoryId === id || t.debtAccountId === id) return true;
    if (t.lines?.some((l) => l.accountId === id)) return true;
    // pembayaran hutang/piutang memakai akun kontrol milik transaksi induknya
    if (t.parentId && originById.get(t.parentId)?.debtAccountId === id) return true;
  }
  for (const a of data.assets) {
    if (isLocked(a.acquisitionDate, lock) && (a.accountId === id || a.paidFromAccountId === id)) return true;
    if (a.disposal && isLocked(a.disposal.date, lock) && a.disposal.accountId === id) return true;
  }
  const lockedMoves = (data.stockMoves ?? []).filter((m) => isLocked(m.date, lock));
  for (const it of data.stockItems ?? []) {
    if ((it.inventoryAccountId === id || it.cogsAccountId === id || it.revenueAccountId === id) && lockedMoves.some((m) => m.itemId === it.id))
      return true;
  }
  return lockedMoves.some((m) => m.walletAccountId === id || m.payableAccountId === id);
}

/**
 * Mengubah jenis akun (mis. bank → investasi, beban operasional → beban lain-lain) menggeser angka laporan
 * seluruh riwayatnya. Bila akun itu dipakai di periode terkunci, perubahannya ditolak.
 */
function accountViolations(prev: AppData, next: AppData, lock: string): LockViolation[] {
  const out: LockViolation[] = [];
  const before = new Map<string, Account>(prev.accounts.map((a) => [a.id, a]));
  for (const a of next.accounts) {
    const o = before.get(a.id);
    if (!o || o === a || (o.subtype === a.subtype && o.type === a.type)) continue;
    if (usedInLocked(prev, a.id, lock)) out.push({ kind: 'account', ref: o.name, date: lock });
  }
  return out;
}

function stockItemViolations(prev: AppData, next: AppData, lock: string): LockViolation[] {
  const out: LockViolation[] = [];
  const before = new Map((prev.stockItems ?? []).map((it) => [it.id, it]));
  const lockedItemIds = new Set((prev.stockMoves ?? []).filter((m) => isLocked(m.date, lock)).map((m) => m.itemId));
  if (!lockedItemIds.size) return out;
  for (const it of next.stockItems ?? []) {
    const o = before.get(it.id);
    if (!o || o === it || !lockedItemIds.has(it.id)) continue;
    if (o.inventoryAccountId !== it.inventoryAccountId || o.cogsAccountId !== it.cogsAccountId) {
      out.push({ kind: 'stock', ref: o.name, date: lock });
    }
  }
  return out;
}

/**
 * Pelanggaran kunci periode akibat perubahan `prev` → `next`. Memakai tanggal kunci pada data
 * sebelum perubahan, sehingga mengubah/membuka kunci itu sendiri selalu diperbolehkan.
 */
export function lockViolations(prev: AppData, next: AppData): LockViolation[] {
  const lock = prev.profile.lockDate;
  if (!lock) return [];
  return [
    ...(prev.transactions !== next.transactions ? txViolations(prev.transactions, next.transactions, lock) : []),
    ...(prev.assets !== next.assets ? assetViolations(prev.assets, next.assets, lock) : []),
    ...(prev.stockMoves !== next.stockMoves ? stockViolations(prev.stockMoves ?? [], next.stockMoves ?? [], lock) : []),
    ...(prev.stockItems !== next.stockItems ? stockItemViolations(prev, next, lock) : []),
    ...(prev.accounts !== next.accounts ? accountViolations(prev, next, lock) : []),
    // awal tahun buku menentukan pemisahan saldo laba & laba tahun berjalan di laporan yang sudah terbit
    ...(prev.profile.fiscalYearStartMonth !== next.profile.fiscalYearStartMonth
      ? [{ kind: 'profile' as const, ref: 'Awal tahun buku', date: lock }]
      : []),
  ];
}
