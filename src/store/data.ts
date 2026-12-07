import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SYS } from '../accounting/coa';
import { lockViolations } from '../accounting/lock';
import { budgetKind, budgetTargetKey, emptyData, isValidData, journalAmount, normalizeData } from '../accounting/normalize';
import {
  accountUsageIn,
  addAccountTo,
  addAssetTo,
  addGoalTo,
  addIncomeWithStockTo,
  addTemplateTo,
  addTxTo,
  canDuplicateTransaction,
  childCountIn,
  createWalletIn,
  deleteAccountFrom,
  deleteAssetFrom,
  deleteBudgetFrom,
  deleteGoalFrom,
  deleteTemplateFrom,
  deleteTxsFrom,
  updateAccountIn,
  updateAssetIn,
  updateGoalIn,
  updateProfileIn,
  updateTxIn,
  updateWalletIn,
  upsertBudgetIn,
  type TxInput,
} from '../accounting/book';
import {
  addPurchaseOrderTo,
  addStockBatchTo,
  addStockCategoryTo,
  addStockItemTo,
  addStockLocationTo,
  addStockMoveTo,
  deletePurchaseOrderFrom,
  deleteStockCategoryFrom,
  deleteStockItemFrom,
  deleteStockLocationFrom,
  deleteStockMoveFrom,
  receivePurchaseOrderIn,
  updatePurchaseOrderIn,
  updateStockCategoryIn,
  updateStockItemIn,
  updateStockLocationIn,
  updateStockMoveIn,
} from '../accounting/stockMutations';
import type {
  Account,
  AppData,
  BudgetScopeOptions,
  BudgetTarget,
  FixedAsset,
  Goal,
  Profile,
  PurchaseOrder,
  StockBatch,
  StockCategory,
  StockItem,
  StockLocation,
  StockMove,
  Transaction,
  TxTemplate,
} from '../accounting/types';
import { formatDate, todayISO, uid } from '../lib/format';
import { toast } from './ui';
import { deferStorage } from './deferred';
import { createSafeJsonStorage } from './storage';

export { budgetKind, budgetTargetKey, canDuplicateTransaction, emptyData, isValidData, journalAmount, normalizeData, SYS };
export type { TxInput };

interface Snapshot {
  id: string;
  label: string;
  data: AppData;
}

interface CommitOpts {
  /** Lewati kunci periode — hanya untuk penggantian data menyeluruh (pulihkan cadangan, atur ulang). */
  force?: boolean;
}

interface DataState {
  data: AppData;
  past: Snapshot[];
  future: Snapshot[];
  lastId: string | null;
  /** Mengembalikan id riwayat; string kosong berarti perubahan ditolak (periode terkunci). */
  commit: (label: string, fn: (d: AppData) => AppData, opts?: CommitOpts) => string;
  undo: () => string | null;
  redo: () => string | null;
  canUndoId: (id: string) => boolean;
}

const HISTORY = 80;

const safeStorage = createSafeJsonStorage<DataState>('neraca.data', () => {
  toast('Penyimpanan lokal penuh', {
    tone: 'danger',
    detail: 'Ekspor cadangan JSON di Pengaturan agar perubahan tidak hilang saat tab ditutup.',
  });
});

/** Penulisan ditunda & digabung agar mengetik/undo cepat tidak membekukan HP lambat. */
const dataStorage = deferStorage(safeStorage);

/** Tulis perubahan tertunda ke localStorage sekarang (mis. sebelum membaca langsung untuk cadangan). */
export const flushDataStorage = () => dataStorage.flush();

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushDataStorage);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushDataStorage();
  });
}

export const useData = create<DataState>()(
  persist(
    (set, get) => ({
      data: emptyData(),
      past: [],
      future: [],
      lastId: null,
      commit: (label, fn, opts) => {
        const id = uid('h');
        const prev = get().data;
        const next = fn(prev);
        if (next === prev) return id;
        const blocked = opts?.force ? [] : lockViolations(prev, next);
        if (blocked.length) {
          const lock = formatDate(prev.profile.lockDate ?? '', 'long');
          const refs = [...new Set(blocked.map((v) => v.ref).filter(Boolean))];
          toast(`Periode sampai ${lock} sudah dikunci`, {
            tone: 'danger',
            detail: `${refs.slice(0, 2).join(', ')}${refs.length > 2 ? ` dan ${refs.length - 2} lainnya` : ''} tidak dapat diubah. Buka kunci di Pengaturan › Profil & buku.`,
            duration: 6000,
          });
          return '';
        }
        set((s) => ({
          data: next,
          past: [...s.past, { id, label, data: prev }].slice(-HISTORY),
          future: [],
          lastId: id,
        }));
        return id;
      },
      undo: () => {
        const { past, data, future } = get();
        const snap = past[past.length - 1];
        if (!snap) return null;
        set({
          data: snap.data,
          past: past.slice(0, -1),
          future: [{ id: snap.id, label: snap.label, data }, ...future].slice(0, HISTORY),
          lastId: past[past.length - 2]?.id ?? null,
        });
        return snap.label;
      },
      redo: () => {
        const { past, data, future } = get();
        const snap = future[0];
        if (!snap) return null;
        set({
          data: snap.data,
          future: future.slice(1),
          past: [...past, { id: snap.id, label: snap.label, data }].slice(-HISTORY),
          lastId: snap.id,
        });
        return snap.label;
      },
      canUndoId: (id) => get().past[get().past.length - 1]?.id === id,
    }),
    {
      // Nama kunci 'neraca.*' dipertahankan agar data tersimpan tetap terbaca.
      name: 'neraca.data',
      version: 1,
      storage: dataStorage,
      partialize: (s) => ({ data: s.data }) as unknown as DataState,
      merge: (persisted, current) => {
        try {
          const p = persisted as Partial<DataState> | undefined;
          if (!p?.data) return current;
          return { ...current, data: normalizeData(p.data) };
        } catch (err) {
          console.error('Gagal memuat data buku tersimpan:', err);
          queueMicrotask(() =>
            toast('Data buku tidak dapat dimuat penuh', {
              tone: 'danger',
              detail: 'Coba pulihkan dari berkas cadangan di Pengaturan › Data & cadangan.',
              duration: 8000,
            }),
          );
          return current;
        }
      },
    },
  ),
);

/* ───────── Reactive Store Actions ───────── */

const commit = (label: string, fn: (d: AppData) => AppData, opts?: CommitOpts) => useData.getState().commit(label, fn, opts);
export const getData = () => useData.getState().data;

function commitWith<R extends { data: AppData }>(label: string, fn: (s: AppData) => R): Omit<R, 'data'> & { historyId: string } {
  let out!: Omit<R, 'data'>;
  const historyId = commit(label, (s) => {
    const { data, ...rest } = fn(s);
    out = rest;
    return data;
  });
  return { ...out, historyId };
}

function commitIf(label: string, fn: (s: AppData) => AppData | null): string {
  let applied = false;
  const hid = commit(label, (s) => {
    const next = fn(s);
    if (!next) return s;
    applied = true;
    return next;
  });
  return applied ? hid : '';
}

export const addTransaction = (input: TxInput, label = 'Tambah transaksi') => commitWith(label, (s) => addTxTo(s, input));
export const updateTransaction = (id: string, patch: Partial<Transaction>, label = 'Ubah transaksi') => commit(label, (s) => updateTxIn(s, id, patch));
export const deleteTransactions = (ids: string[], label?: string) =>
  commit(label ?? (ids.length > 1 ? `Hapus ${ids.length} transaksi` : 'Hapus transaksi'), (s) => deleteTxsFrom(s, ids));
export const addIncomeWithStock = (
  input: TxInput,
  stock: { itemId: string; qty: number; locationId?: string },
  label = 'Tambah penjualan stok',
) => commitWith(label, (s) => addIncomeWithStockTo(s, input, stock));
export const childCount = (ids: string[]) => childCountIn(getData(), ids);

export function duplicateTransaction(id: string, date = todayISO()) {
  const src = getData().transactions.find((t) => t.id === id);
  if (!src || !canDuplicateTransaction(src)) return null;
  const { id: _i, ref: _r, createdAt: _c, updatedAt: _u, ...rest } = src;
  void _i; void _r; void _c; void _u;
  const r = addTransaction({ ...rest, date }, 'Duplikat transaksi');
  return r.historyId ? r : null;
}

/* Akun & dompet */

export const addAccount = (input: Omit<Account, 'id' | 'code' | 'createdAt'> & { code?: string }, label = 'Tambah akun') =>
  commitWith(label, (s) => addAccountTo(s, input));
export const updateAccount = (id: string, patch: Partial<Account>, label = 'Ubah akun') => commit(label, (s) => updateAccountIn(s, id, patch));
export const accountUsage = (id: string) => accountUsageIn(getData(), id);
export const deleteAccount = (id: string) => commitIf('Hapus akun', (s) => deleteAccountFrom(s, id));
export const updateWallet = (id: string, patch: Partial<Account>, opening: { amount: number; date: string }, label = 'Ubah dompet') =>
  commit(label, (s) => updateWalletIn(s, id, patch, opening));

export function setOpeningBalance(accountId: string, amount: number, date: string, label = 'Saldo awal') {
  const existing = getData().transactions.find((t) => t.type === 'opening' && t.accountId === accountId);
  if (existing) {
    if (!amount) return deleteTransactions([existing.id], label);
    return updateTransaction(existing.id, { amount, date }, label);
  }
  if (!amount) return null;
  return addTransaction({ type: 'opening', date, amount, accountId, description: '' }, label).historyId;
}

export const createWallet = (input: Omit<Account, 'id' | 'code' | 'createdAt' | 'type'> & { opening?: number; openingDate?: string }) =>
  commitWith('Tambah dompet', (s) => createWalletIn(s, input));

/* Anggaran */

export const upsertBudget = (target: string | BudgetTarget, amount: number, opts?: BudgetScopeOptions) =>
  commit('Simpan anggaran', (s) => upsertBudgetIn(s, target, amount, opts));
export const deleteBudget = (target: BudgetTarget, opts?: BudgetScopeOptions) =>
  commit('Hapus anggaran', (s) => deleteBudgetFrom(s, target, opts));

/* Aset tetap, target tabungan, favorit */

export const addAsset = (input: Omit<FixedAsset, 'id' | 'ref' | 'createdAt'>) => commitWith('Tambah aset tetap', (s) => addAssetTo(s, input));
export const updateAsset = (id: string, patch: Partial<FixedAsset>, label = 'Ubah aset tetap') => commit(label, (s) => updateAssetIn(s, id, patch));
export const deleteAsset = (id: string) => commit('Hapus aset tetap', (s) => deleteAssetFrom(s, id));

export const addGoal = (input: Omit<Goal, 'id' | 'createdAt'>) => commitIf('Tambah target tabungan', (s) => addGoalTo(s, input));
export const updateGoal = (id: string, patch: Partial<Goal>) => commit('Ubah target tabungan', (s) => updateGoalIn(s, id, patch));
export const deleteGoal = (id: string) => commit('Hapus target tabungan', (s) => deleteGoalFrom(s, id));

export const addTemplate = (input: Omit<TxTemplate, 'id' | 'createdAt'>) => commitWith('Simpan transaksi favorit', (s) => addTemplateTo(s, input));
export const deleteTemplate = (id: string) => commit('Hapus transaksi favorit', (s) => deleteTemplateFrom(s, id));

/* Persediaan */

export const addStockCategory = (input: { name: string; icon?: string; color?: string } | string) =>
  commitWith('Tambah kategori stok', (s) => addStockCategoryTo(s, input));
export const updateStockCategory = (id: string, patch: Partial<StockCategory>, label = 'Ubah kategori stok') =>
  commit(label, (s) => updateStockCategoryIn(s, id, patch));
export const deleteStockCategory = (id: string) => commit('Hapus kategori stok', (s) => deleteStockCategoryFrom(s, id));

export const addStockItem = (input: Omit<StockItem, 'id' | 'createdAt'>) => commitWith('Tambah barang', (s) => addStockItemTo(s, input));
export const updateStockItem = (id: string, patch: Partial<StockItem>, label = 'Ubah barang') => commit(label, (s) => updateStockItemIn(s, id, patch));
export const deleteStockItem = (id: string) => commit('Hapus barang', (s) => deleteStockItemFrom(s, id));

export const addStockLocation = (name: string) => commitWith('Tambah lokasi stok', (s) => addStockLocationTo(s, name));
export const updateStockLocation = (id: string, patch: Partial<StockLocation>, label = 'Ubah lokasi stok') =>
  commit(label, (s) => updateStockLocationIn(s, id, patch));
export const deleteStockLocation = (id: string) => commitIf('Hapus lokasi stok', (s) => deleteStockLocationFrom(s, id));

export const addStockBatch = (input: Omit<StockBatch, 'id' | 'createdAt'>) => commitWith('Tambah batch stok', (s) => addStockBatchTo(s, input));
export const addStockMove = (input: Omit<StockMove, 'id' | 'ref' | 'createdAt'> & { ref?: string }) =>
  commitWith('Mutasi stok', (s) => addStockMoveTo(s, input));
export const updateStockMove = (id: string, patch: Partial<StockMove>, label = 'Ubah mutasi stok') =>
  commit(label, (s) => updateStockMoveIn(s, id, patch));
export const deleteStockMove = (id: string) => commit('Hapus mutasi stok', (s) => deleteStockMoveFrom(s, id));

export const addPurchaseOrder = (input: Omit<PurchaseOrder, 'id' | 'ref' | 'createdAt' | 'updatedAt'> & { ref?: string }) =>
  commitWith('Tambah pesanan pembelian', (s) => addPurchaseOrderTo(s, input));
export const updatePurchaseOrder = (id: string, patch: Partial<PurchaseOrder>, label = 'Ubah pesanan pembelian') =>
  commit(label, (s) => updatePurchaseOrderIn(s, id, patch));
export const deletePurchaseOrder = (id: string) => commit('Hapus pesanan pembelian', (s) => deletePurchaseOrderFrom(s, id));
export const receivePurchaseOrder = (
  poId: string,
  receipts: { itemId: string; qty: number }[],
  opts: { date: string; funding: StockMove['funding']; walletAccountId?: string; payableAccountId?: string },
) => commitIf('Terima pesanan pembelian', (s) => receivePurchaseOrderIn(s, poId, receipts, opts));

/* Profil & data */

export const updateProfile = (patch: Partial<Profile>, label = 'Ubah profil') => commit(label, (s) => updateProfileIn(s, patch));
export const replaceData = (data: AppData, label: string) => commit(label, () => data, { force: true });
export const resetAll = () => commit('Atur ulang data', emptyData, { force: true });
