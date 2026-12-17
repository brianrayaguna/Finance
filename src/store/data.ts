import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SYS } from '../accounting/coa';
import { lockViolations } from '../accounting/lock';
import { emptyData, isValidData, journalAmount, normalizeData } from '../accounting/normalize';
import * as book from '../accounting/book';
import * as stockMut from '../accounting/stockMutations';
import type {
  Account,
  AppData,
  BudgetScopeOptions,
  BudgetTarget,
  FixedAsset,
  Goal,
  Profile,
  PurchaseOrder,
  RecurringItem,
  StockCategory,
  StockItem,
  StockMove,
  Transaction,
  TxRule,
  TxTemplate,
} from '../accounting/types';
import { formatDate, todayISO, uid } from '../lib/format';
import { toast, usePrefs } from './ui';
import { deferStorage } from './deferred';
import { createSafeJsonStorage } from './storage';

export { emptyData, isValidData, journalAmount, normalizeData, SYS };
export const { canDuplicateTransaction } = book;
export type { TxInput } from '../accounting/book';

interface Snapshot {
  id: string;
  label: string;
  data: AppData;
}

interface CommitOpts {
  force?: boolean;
}

type HistoryStepResult = { status: 'ok'; label: string } | { status: 'empty' | 'locked' };

interface DataState {
  data: AppData;
  past: Snapshot[];
  future: Snapshot[];
  lastId: string | null;
  commit: (label: string, fn: (d: AppData) => AppData, opts?: CommitOpts) => string;
  stepHistory: (dir: 'undo' | 'redo') => HistoryStepResult;
  undo: () => string | null;
  redo: () => string | null;
  canUndoId: (id: string) => boolean;
}

const HISTORY = 80;

let lastCorruptRaw: string | null = null;

const safeStorage = createSafeJsonStorage<Pick<DataState, 'data'>>(
  'neraca.data',
  () => {
    toast('Penyimpanan lokal penuh', {
      tone: 'danger',
      detail: 'Ekspor cadangan JSON di Pengaturan agar perubahan tidak hilang saat tab ditutup.',
    });
  },
  (_key, raw) => {
    lastCorruptRaw = raw;
    queueMicrotask(() =>
      toast('Data buku tidak dapat dimuat penuh', {
        tone: 'danger',
        detail: 'Coba pulihkan dari berkas cadangan atau ekspor cadangan darurat di Pengaturan › Data.',
        duration: 8000,
      }),
    );
  },
);

export const readRawDataStorage = (): string | null => safeStorage.readRaw('neraca.data') ?? lastCorruptRaw;

const dataStorage = deferStorage(safeStorage);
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
        if (next === prev) return '';
        const blocked = opts?.force ? [] : lockViolations(prev, next);
        if (blocked.length) {
          const lock = formatDate(prev.profile.lockDate ?? '', 'long');
          const refs = [...new Set(blocked.map((v) => v.ref).filter(Boolean))];
          toast(`Periode sampai ${lock} sudah dikunci`, {
            tone: 'danger',
            detail: `${refs.slice(0, 2).join(', ')}${refs.length > 2 ? ` dan ${refs.length - 2} lainnya` : ''} tidak dapat diubah. Buka kunci di Pengaturan › Umum › Tutup buku.`,
            duration: 6000,
          });
          return '';
        }
        set((s) => ({ data: next, past: [...s.past, { id, label, data: prev }].slice(-HISTORY), future: [], lastId: id }));
        return id;
      },
      stepHistory: (dir) => {
        const { past, data, future } = get();
        const isUndo = dir === 'undo';
        const snap = isUndo ? past[past.length - 1] : future[0];
        if (!snap) return { status: 'empty' };
        if (data.profile.lockDate && (snap.data.profile.lockDate !== data.profile.lockDate || lockViolations(data, snap.data).length > 0)) {
          const lock = formatDate(data.profile.lockDate, 'long');
          toast(`Periode sampai ${lock} sudah dikunci`, {
            tone: 'danger',
            detail: `Tindakan ini tidak dapat ${isUndo ? 'diurungkan' : 'diulangi'} selama periode dikunci. Buka kunci di Pengaturan › Umum › Tutup buku.`,
            duration: 6000,
          });
          return { status: 'locked' };
        }
        if (isUndo) {
          set({
            data: snap.data,
            past: past.slice(0, -1),
            future: [{ id: snap.id, label: snap.label, data }, ...future].slice(0, HISTORY),
            lastId: past[past.length - 2]?.id ?? null,
          });
        } else {
          set({
            data: snap.data,
            future: future.slice(1),
            past: [...past, { id: snap.id, label: snap.label, data }].slice(-HISTORY),
            lastId: snap.id,
          });
        }
        return { status: 'ok', label: snap.label };
      },
      undo: () => {
        const res = get().stepHistory('undo');
        return res.status === 'ok' ? res.label : null;
      },
      redo: () => {
        const res = get().stepHistory('redo');
        return res.status === 'ok' ? res.label : null;
      },
      canUndoId: (id) => get().past[get().past.length - 1]?.id === id,
    }),
    {
      name: 'neraca.data',
      version: 1,
      storage: dataStorage,
      partialize: (s) => ({ data: s.data }),
      merge: (persisted, current) => {
        try {
          const p = persisted as Partial<DataState> | undefined;
          return p?.data ? { ...current, data: normalizeData(p.data) } : current;
        } catch (err) {
          console.error('Gagal memuat data buku tersimpan:', err);
          queueMicrotask(() =>
            toast('Data buku tidak dapat dimuat penuh', {
              tone: 'danger',
              detail: 'Coba pulihkan dari berkas cadangan di Pengaturan › Data.',
              duration: 8000,
            }),
          );
          return current;
        }
      },
    },
  ),
);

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

export const addTransaction = (input: book.TxInput, label = 'Tambah transaksi') => commitWith(label, (s) => book.addTxTo(s, input));
export const updateTransaction = (id: string, patch: Partial<Transaction>, label = 'Ubah transaksi') => commit(label, (s) => book.updateTxIn(s, id, patch));
export const deleteTransactions = (ids: string[], label?: string) =>
  commit(label ?? (ids.length > 1 ? `Hapus ${ids.length} transaksi` : 'Hapus transaksi'), (s) => book.deleteTxsFrom(s, ids));
export const addIncomeWithStock = (input: book.TxInput, stock: { itemId: string; qty: number; locationId?: string }, label = 'Tambah penjualan stok') =>
  commitWith(label, (s) => book.addIncomeWithStockTo(s, input, stock));
export const childCount = (ids: string[]) => book.childCountIn(getData(), ids);

export function duplicateTransaction(id: string, date = todayISO()) {
  const src = getData().transactions.find((t) => t.id === id);
  if (!src || !book.canDuplicateTransaction(src)) return null;
  const { id: _i, ref: _r, createdAt: _c, updatedAt: _u, ...rest } = src;
  void _i; void _r; void _c; void _u;
  const dueDate = rest.dueDate && rest.dueDate >= date ? rest.dueDate : undefined;
  const r = addTransaction({ ...rest, date, dueDate }, 'Duplikat transaksi');
  return r.historyId ? r : null;
}

export const addAccount = (input: Omit<Account, 'id' | 'code' | 'createdAt'> & { code?: string }, label = 'Tambah akun') =>
  commitWith(label, (s) => book.addAccountTo(s, input));
export const updateAccount = (id: string, patch: Partial<Account>, label = 'Ubah akun') => commit(label, (s) => book.updateAccountIn(s, id, patch));
export const accountUsage = (id: string) => book.accountUsageIn(getData(), id);
export const deleteAccount = (id: string) => commitIf('Hapus akun', (s) => book.deleteAccountFrom(s, id));
export const updateWallet = (id: string, patch: Partial<Account>, opening: { amount: number; date: string }, label = 'Ubah dompet') =>
  commit(label, (s) => book.updateWalletIn(s, id, patch, opening));
export const createWallet = (input: Omit<Account, 'id' | 'code' | 'createdAt' | 'type'> & { opening?: number; openingDate?: string }) =>
  commitWith('Tambah dompet', (s) => book.createWalletIn(s, input));

export const upsertBudget = (target: string | BudgetTarget, amount: number, opts?: BudgetScopeOptions) =>
  commit('Simpan anggaran', (s) => book.upsertBudgetIn(s, target, amount, opts));
export const deleteBudget = (target: BudgetTarget, opts?: BudgetScopeOptions) => commit('Hapus anggaran', (s) => book.deleteBudgetFrom(s, target, opts));

export const addAsset = (input: Omit<FixedAsset, 'id' | 'ref' | 'createdAt'>) => commitWith('Tambah aset tetap', (s) => book.addAssetTo(s, input));
export const updateAsset = (id: string, patch: Partial<FixedAsset>, label = 'Ubah aset tetap') => commit(label, (s) => book.updateAssetIn(s, id, patch));
export const deleteAsset = (id: string) => commit('Hapus aset tetap', (s) => book.deleteAssetFrom(s, id));

export const addGoal = (input: Omit<Goal, 'id' | 'createdAt'>) => commitIf('Tambah target tabungan', (s) => book.addGoalTo(s, input));
export const updateGoal = (id: string, patch: Partial<Goal>) => commit('Ubah target tabungan', (s) => book.updateGoalIn(s, id, patch));
export const deleteGoal = (id: string) => commit('Hapus target tabungan', (s) => book.deleteGoalFrom(s, id));

export const addTemplate = (input: Omit<TxTemplate, 'id' | 'createdAt'>) => commitWith('Simpan transaksi favorit', (s) => book.addTemplateTo(s, input));
export const deleteTemplate = (id: string) => commit('Hapus transaksi favorit', (s) => book.deleteTemplateFrom(s, id));

export const addStockCategory = (input: { name: string; icon?: string; color?: string } | string) =>
  commitWith('Tambah kategori stok', (s) => stockMut.addStockCategoryTo(s, input));
export const updateStockCategory = (id: string, patch: Partial<StockCategory>, label = 'Ubah kategori stok') =>
  commit(label, (s) => stockMut.updateStockCategoryIn(s, id, patch));
export const addStockItem = (input: Omit<StockItem, 'id' | 'createdAt'>) => commitWith('Tambah barang', (s) => stockMut.addStockItemTo(s, input));
export const updateStockItem = (id: string, patch: Partial<StockItem>, label = 'Ubah barang') => commit(label, (s) => stockMut.updateStockItemIn(s, id, patch));
export const deleteStockItem = (id: string) => commit('Hapus barang', (s) => stockMut.deleteStockItemFrom(s, id));
export const addStockLocation = (name: string) => commitWith('Tambah lokasi stok', (s) => stockMut.addStockLocationTo(s, name));
export const deleteStockLocation = (id: string) => commitIf('Hapus lokasi stok', (s) => stockMut.deleteStockLocationFrom(s, id));
export const addStockMove = (input: Omit<StockMove, 'id' | 'ref' | 'createdAt'> & { ref?: string }) =>
  commitWith('Mutasi stok', (s) => stockMut.addStockMoveTo(s, input));
export const deleteStockMove = (id: string) => commit('Hapus mutasi stok', (s) => stockMut.deleteStockMoveFrom(s, id));
export const addPurchaseOrder = (input: Omit<PurchaseOrder, 'id' | 'ref' | 'createdAt' | 'updatedAt'> & { ref?: string }) =>
  commitWith('Tambah pesanan pembelian', (s) => stockMut.addPurchaseOrderTo(s, input));
export const updatePurchaseOrder = (id: string, patch: Partial<PurchaseOrder>, label = 'Ubah pesanan pembelian') =>
  commit(label, (s) => stockMut.updatePurchaseOrderIn(s, id, patch));
export const deletePurchaseOrder = (id: string) => commit('Hapus pesanan pembelian', (s) => stockMut.deletePurchaseOrderFrom(s, id));
export const receivePurchaseOrder = (
  poId: string,
  receipts: { itemId: string; qty: number; lineIndex?: number }[],
  opts: { date: string; funding: StockMove['funding']; walletAccountId?: string; payableAccountId?: string },
) => commitIf('Terima pesanan pembelian', (s) => stockMut.receivePurchaseOrderIn(s, poId, receipts, opts));

export const updateProfile = (patch: Partial<Profile>, label = 'Ubah profil') => commit(label, (s) => book.updateProfileIn(s, patch));
export const splitTransaction = (txId: string, parts: book.SplitPartInput[]) => {
  let created: Transaction[] = [];
  const historyId = commit('Pisah transaksi', (s) => {
    const res = book.splitTransactionIn(s, txId, parts);
    if (!res) return s;
    created = res.created;
    return res.data;
  });
  return { created, historyId };
};
export const batchUpdateTransactions = (ids: string[], patch: Partial<Transaction> & { addTags?: string[] }, label = 'Perbarui transaksi') =>
  commitWith(label, (s) => book.batchUpdateTxsIn(s, ids, patch));
export const upsertRule = (input: Omit<TxRule, 'id' | 'createdAt'> & { id?: string }) =>
  commitWith(input.id ? 'Ubah aturan transaksi' : 'Buat aturan transaksi', (s) => book.upsertRuleIn(s, input));
export const deleteRule = (id: string) => commit('Hapus aturan transaksi', (s) => book.deleteRuleFrom(s, id));
export const applyRuleToExisting = (rule: Pick<TxRule, 'active' | 'match' | 'action'>) =>
  commitWith('Terapkan aturan ke transaksi', (s) => book.applyRuleToExistingIn(s, rule));
export const renameMerchant = (oldName: string, newName: string) =>
  commitWith(`Ubah nama merchant ${oldName}`, (s) => book.renameMerchantIn(s, oldName, newName));
export const upsertRecurring = (input: Omit<RecurringItem, 'id' | 'createdAt'> & { id?: string }) =>
  commitWith(input.id ? 'Ubah transaksi rutin' : 'Tambah transaksi rutin', (s) => book.upsertRecurringIn(s, input));
export const deleteRecurring = (id: string) => commit('Hapus transaksi rutin', (s) => book.deleteRecurringFrom(s, id));
export const recordRecurringOccurrence = (
  itemId: string,
  opts?: { date?: string; amount?: number; accountId?: string; categoryId?: string },
) => {
  let tx: Transaction | undefined;
  const historyId = commit('Catat transaksi rutin', (s) => {
    const res = book.recordRecurringOccurrenceIn(s, itemId, opts);
    if (!res) return s;
    tx = res.tx;
    return res.data;
  });
  return { tx, historyId };
};
export const skipRecurringOccurrence = (itemId: string, date: string) =>
  commit('Lewati jadwal rutin', (s) => book.skipRecurringOccurrenceIn(s, itemId, date));
export const setBudgetRollover = (target: BudgetTarget, rollover: boolean, rolloverFrom?: string) =>
  commit('Atur rollover anggaran', (s) => book.setBudgetRolloverIn(s, target, rollover, rolloverFrom));
export const adjustAccountBalanceHidden = (accountId: string, targetBalance: number, currentBalance: number, date?: string) =>
  commitWith('Sesuaikan saldo akun', (s) => book.adjustAccountBalanceHiddenIn(s, accountId, targetBalance, currentBalance, date));
export const reorderAccounts = (orderedIds: string[]) => commit('Urutkan kategori', (s) => book.reorderAccountsIn(s, orderedIds));
export const replaceData = (data: AppData, label: string) => commit(label, () => data, { force: true });
export const resetAll = () => {
  const id = commit('Atur ulang data', emptyData, { force: true });
  usePrefs.getState().set({ onboardingDismissed: false, backupDone: false });
  return id;
};
