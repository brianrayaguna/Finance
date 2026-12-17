/*
 * Aturan murni pencatatan transaksi: inisialisasi draf, konversi ke Transaction,
 * validasi (kunci periode, hutang/piutang, transfer), peringatan saldo negatif & duplikat,
 * serta saran kategori & keterangan dari riwayat.
 */
import { addDays, formatDate, formatMoney, nowTime, round2, todayISO } from '../lib/format';
import { SYS, isWallet } from './coa';
import { journalizeTx } from './engine';
import { isLocked } from './lock';
import { bal, balancesAt, getBooks, type DebtInfo } from './books';
import type { Account, AppData, DebtCounter, JournalEntry, Transaction, TxType } from './types';

export type TxMode = 'expense' | 'income' | 'transfer' | 'payable' | 'receivable' | 'opening';
export type TxSub = 'new' | 'pay' | 'collect' | 'writeoff';

export interface TxDraft {
  mode: TxMode;
  sub: TxSub;
  amount: number | null;
  date: string;
  time: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  /** Pengembalian dana: pemasukan ke kategori beban (refund) atau pengeluaran ke kategori pendapatan */
  refund: boolean;
  fee: number | null;
  interest: number | null;
  contact: string;
  dueDate: string;
  parentId: string;
  counter: DebtCounter;
  description: string;
  note: string;
  merchant?: string;
  tags?: string[];
  goalId?: string;
  needsReview?: boolean;
  hidden?: boolean;
  /** Penjualan terikat stok (hanya pemasukan baru) */
  stockItemId: string;
  stockQty: number | null;
}

const MODE_MAP: Record<TxType, [TxMode, TxSub]> = {
  income: ['income', 'new'],
  expense: ['expense', 'new'],
  transfer: ['transfer', 'new'],
  payable_new: ['payable', 'new'],
  payable_pay: ['payable', 'pay'],
  receivable_new: ['receivable', 'new'],
  receivable_collect: ['receivable', 'collect'],
  receivable_writeoff: ['receivable', 'writeoff'],
  opening: ['opening', 'new'],
  journal: ['expense', 'new'],
};

export function modeOf(t: TxType): [TxMode, TxSub] {
  return MODE_MAP[t] ?? ['expense', 'new'];
}

export function typeOf(mode: TxMode, sub: TxSub): TxType {
  if (mode === 'payable') return sub === 'pay' ? 'payable_pay' : 'payable_new';
  if (mode === 'receivable') return sub === 'collect' ? 'receivable_collect' : sub === 'writeoff' ? 'receivable_writeoff' : 'receivable_new';
  return mode;
}

export function lastWalletIn(d: AppData, type: TxType): string {
  let latest: Transaction | null = null;
  for (const x of d.transactions) {
    if (x.type === type && x.accountId && (!latest || x.createdAt > latest.createdAt)) latest = x;
  }
  const acc = latest?.accountId && d.accounts.find((a) => a.id === latest.accountId && !a.archived);
  if (acc) return acc.id;
  const any = d.accounts.find((a) => isWallet(a) && !a.archived && a.subtype !== 'credit_card');
  return any?.id ?? SYS.cash;
}

/** Pemasukan ke akun beban / pengeluaran ke akun pendapatan = pengembalian dana. */
export function isRefundIn(d: AppData, mode: TxMode, categoryId?: string): boolean {
  const t = categoryId ? d.accounts.find((a) => a.id === categoryId)?.type : undefined;
  return (mode === 'income' && t === 'expense') || (mode === 'expense' && t === 'revenue');
}

export function initTxDraft(data: AppData, editing?: Transaction, defaults?: Partial<Transaction>, today = todayISO(), timeNow = nowTime()): TxDraft {
  const src = editing ?? defaults ?? {};
  const [mode, sub] = modeOf(src.type ?? 'expense');
  const type = typeOf(mode, sub);
  return {
    mode,
    sub,
    amount: src.amount ?? null,
    date: src.date ?? today,
    time: editing ? editing.time ?? '' : src.time ?? timeNow,
    accountId: src.accountId ?? (editing ? '' : type === 'receivable_writeoff' ? '' : lastWalletIn(data, type)),
    toAccountId: src.toAccountId ?? '',
    categoryId: src.categoryId ?? '',
    refund: isRefundIn(data, mode, src.categoryId),
    fee: src.fee ?? null,
    interest: src.interest ?? null,
    contact: src.contact ?? '',
    dueDate: src.dueDate ?? '',
    parentId: src.parentId ?? '',
    counter: src.counter ?? 'wallet',
    description: src.description ?? '',
    note: src.note ?? '',
    merchant: src.merchant ?? '',
    tags: src.tags ? [...src.tags] : [],
    goalId: src.goalId ?? '',
    needsReview: !!src.needsReview,
    hidden: !!src.hidden,
    stockItemId: '',
    stockQty: null,
  };
}

export function draftToTx(d: TxDraft): Omit<Transaction, 'id' | 'ref' | 'createdAt' | 'updatedAt'> {
  const type = typeOf(d.mode, d.sub);
  const desc = d.description.trim();
  const merch = d.merchant?.trim() || undefined;
  const base = {
    type,
    date: d.date,
    time: d.time || undefined,
    amount: d.amount ?? 0,
    description: desc || merch || '',
    merchant: merch,
    note: d.note.trim() || undefined,
    tags: d.tags?.length ? [...new Set(d.tags)] : undefined,
    goalId: d.goalId || undefined,
    needsReview: d.needsReview ? true : undefined,
    hidden: d.hidden ? true : undefined,
    accountId: undefined as string | undefined,
    toAccountId: undefined as string | undefined,
    categoryId: undefined as string | undefined,
    fee: undefined as number | undefined,
    interest: undefined as number | undefined,
    contact: undefined as string | undefined,
    dueDate: undefined as string | undefined,
    parentId: undefined as string | undefined,
    counter: undefined as DebtCounter | undefined,
    lines: undefined,
    adjusting: undefined,
  };
  switch (type) {
    case 'expense':
    case 'income':
      return { ...base, accountId: d.accountId, categoryId: d.categoryId };
    case 'transfer':
      return { ...base, accountId: d.accountId, toAccountId: d.toAccountId, fee: d.fee || undefined };
    case 'payable_new':
    case 'receivable_new':
      return {
        ...base,
        contact: d.contact.trim(),
        counter: d.counter,
        dueDate: d.dueDate || undefined,
        accountId: d.counter === 'wallet' ? d.accountId : undefined,
        categoryId: d.counter === 'category' ? d.categoryId : undefined,
      };
    case 'payable_pay':
    case 'receivable_collect':
      return { ...base, parentId: d.parentId, accountId: d.accountId, interest: d.interest || undefined };
    case 'receivable_writeoff':
      return { ...base, parentId: d.parentId };
    case 'opening':
      return { ...base, accountId: d.accountId };
    default:
      return base;
  }
}

export interface TxValidationContext {
  debt: DebtInfo | null;
  remainingForEdit: number;
  editing?: Transaction;
  editingSettled: number;
  firstPayment: string;
  lockDate?: string;
  lockedEdit: boolean;
}

export function validateTxDraft(d: TxDraft, ctx: TxValidationContext): Partial<Record<keyof TxDraft, string>> {
  const e: Partial<Record<keyof TxDraft, string>> = {};
  const isDebt = d.mode === 'payable' || d.mode === 'receivable';
  const debtWord = d.mode === 'payable' ? 'hutang' : 'piutang';
  const isSettle = d.sub === 'pay' || d.sub === 'collect';
  const needsParent = (d.mode === 'payable' && d.sub === 'pay') || (d.mode === 'receivable' && d.sub !== 'new');
  if (needsParent && !d.parentId) e.parentId = d.mode === 'payable' ? 'Pilih hutang yang dibayar' : 'Pilih piutang';
  if (d.mode === 'opening') {
    if (!d.amount) e.amount = 'Masukkan saldo awal';
  } else if (!d.amount || d.amount <= 0) {
    if (!(d.mode === 'transfer' && (d.fee ?? 0) > 0) && !(isSettle && (d.interest ?? 0) > 0)) e.amount = 'Masukkan nominal';
  }
  if (needsParent && ctx.debt && d.date && d.date < ctx.debt.tx.date)
    e.date = `Sebelum ${debtWord} dicatat (${formatDate(ctx.debt.tx.date)})`;
  if (ctx.editing && d.sub === 'new' && isDebt && ctx.editingSettled > 0 && (d.amount ?? 0) + 0.005 < ctx.editingSettled)
    e.amount = `Tidak boleh di bawah jumlah yang sudah dibayar/dihapus (${formatMoney(ctx.editingSettled)})`;
  if (ctx.editing && d.sub === 'new' && ctx.firstPayment && d.date > ctx.firstPayment)
    e.date = `Setelah pembayaran pertama (${formatDate(ctx.firstPayment)})`;
  if (needsParent && ctx.debt && d.amount && d.amount - ctx.remainingForEdit > 0.005)
    e.amount = `Melebihi sisa ${debtWord} (${formatMoney(ctx.remainingForEdit)})`;
  if (d.mode === 'expense' || d.mode === 'income') {
    if (!d.categoryId) e.categoryId = 'Pilih kategori';
    if (!d.accountId) e.accountId = 'Pilih akun';
    if (d.mode === 'income' && !d.refund && d.stockItemId && (!d.stockQty || d.stockQty <= 0)) e.stockQty = 'Qty harus > 0';
  } else if (d.mode === 'transfer') {
    if (!d.accountId) e.accountId = 'Pilih akun asal';
    if (!d.toAccountId) e.toAccountId = 'Pilih akun tujuan';
    else if (d.toAccountId === d.accountId) e.toAccountId = 'Akun tujuan harus berbeda';
  } else if (isDebt && d.sub === 'new') {
    if (!d.contact.trim()) e.contact = d.mode === 'payable' ? 'Isi nama pemberi pinjaman' : 'Isi nama peminjam';
    if (d.counter === 'wallet' && !d.accountId) e.accountId = 'Pilih akun';
    if (d.counter === 'category' && !d.categoryId) e.categoryId = 'Pilih kategori';
    if (d.dueDate && d.dueDate < d.date) e.dueDate = 'Jatuh tempo sebelum tanggal transaksi';
  }
  if ((isSettle || d.mode === 'opening') && !d.accountId) e.accountId = 'Pilih akun';
  if (!d.date) e.date = 'Pilih tanggal';
  else if (!ctx.lockedEdit && isLocked(d.date, ctx.lockDate)) e.date = `Periode sampai ${formatDate(ctx.lockDate!)} sudah dikunci`;
  return e;
}

/** Peringatan lunak bila saldo dompet (kas/bank/e-wallet/investasi) menjadi negatif setelah jurnal ini. */
export function checkOverdraftWarning(
  data: AppData,
  preview: JournalEntry | null,
  editing?: Transaction,
): { name: string; after: number } | null {
  if (!preview) return null;
  const b = getBooks(data);
  const m = balancesAt(b, '9999-12-31');
  const orig = editing ? b.entryByTxId.get(editing.id) ?? journalizeTx(editing, { acc: b.acc, txById: b.txById }) : null;
  const effect = (lines: { accountId: string; debit: number; credit: number }[] | undefined, id: string) =>
    (lines ?? []).reduce((s, l) => s + (l.accountId === id ? l.debit - l.credit : 0), 0);
  const touched = new Set<string>([
    ...preview.lines.map((l) => l.accountId),
    ...(orig?.lines.map((l) => l.accountId) ?? []),
  ]);
  for (const id of touched) {
    const acc = b.acc.get(id);
    if (!acc || !isWallet(acc) || acc.subtype === 'credit_card') continue;
    const delta = effect(preview.lines, id) - effect(orig?.lines, id);
    if (delta >= -0.004) continue;
    const after = round2(bal(acc, m) + delta);
    if (after < -0.004) return { name: acc.name, after };
  }
  return null;
}

/** Peringatan lunak bila draf baru identik dengan transaksi yang sudah tercatat pada tanggal yang sama. */
export function findDuplicateTx(data: AppData, d: TxDraft, editing?: Transaction): Transaction | null {
  if (editing || !d.amount || !d.date) return null;
  const x = draftToTx(d);
  return (
    data.transactions.find(
      (t) =>
        t.type === x.type &&
        t.date === x.date &&
        Math.abs((t.amount || 0) - (x.amount || 0)) < 0.005 &&
        (t.accountId ?? '') === (x.accountId ?? '') &&
        (t.toAccountId ?? '') === (x.toAccountId ?? '') &&
        (t.categoryId ?? '') === (x.categoryId ?? '') &&
        (t.parentId ?? '') === (x.parentId ?? ''),
    ) ?? null
  );
}

export function frequentCategories(data: AppData, mode: TxMode, today = todayISO()): Account[] {
  const kind = mode === 'income' ? 'income' : 'expense';
  const since = addDays(today, -90);
  const m = new Map<string, number>();
  for (const t of data.transactions) if (t.type === kind && t.categoryId && t.date >= since) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + 1);
  const defaults =
    kind === 'income'
      ? ['acc-salary', 'acc-bonus', 'acc-freelance', 'acc-business', 'acc-investment-income', 'acc-gift-income']
      : ['acc-food', 'acc-transport', 'acc-groceries', 'acc-housing', 'acc-utilities', 'acc-subscription'];
  const ids = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  for (const id of defaults) if (ids.length < 6 && !ids.includes(id)) ids.push(id);
  return ids
    .slice(0, 6)
    .map((id) => data.accounts.find((a) => a.id === id))
    .filter((a): a is Account => !!a && !a.archived);
}

export function buildDescSuggestions(data: AppData, type: TxType): { value: string; meta?: string; tx: Transaction }[] {
  const m = new Map<string, { n: number; tx: Transaction }>();
  for (const t of data.transactions) {
    if (t.type !== type || !t.description) continue;
    const k = t.description.trim();
    const e = m.get(k);
    if (e) {
      e.n++;
      if (t.createdAt > e.tx.createdAt) e.tx = t;
    } else m.set(k, { n: 1, tx: t });
  }
  const accName = new Map(data.accounts.map((a) => [a.id, a.name]));
  return [...m.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 300)
    .map(([v, e]) => ({
      value: v,
      meta: (e.tx.categoryId ? accName.get(e.tx.categoryId) : undefined) ?? (e.tx.amount ? formatMoney(e.tx.amount, { compact: true }) : undefined),
      tx: e.tx,
    }));
}

export function walletFieldLabel(mode: TxMode, sub: TxSub): string {
  if (mode === 'income' || sub === 'collect') return 'Masuk ke akun';
  if (mode === 'transfer') return 'Dari akun';
  if (mode === 'payable' && sub === 'new') return 'Dana diterima di';
  if (mode === 'receivable' && sub === 'new') return 'Dana dikeluarkan dari';
  if (mode === 'opening') return 'Akun';
  return 'Dibayar dari';
}

export interface TxFormLayout {
  isFlow: boolean;
  isDebtMode: boolean;
  isDebtNew: boolean;
  isDebtSettle: boolean;
  showCategory: boolean;
  showDebtCategory: boolean;
  categorySide: 'revenue' | 'expense';
  showWallet: boolean;
  showTransfer: boolean;
  showInterest: boolean;
  showStockSale: boolean;
  showQuickCats: boolean;
  positiveTone: boolean;
}

/** Visibilitas dan semantik kolom formulir transaksi diturunkan satu kali dari draf. */
export function txFormLayout(d: Pick<TxDraft, 'mode' | 'sub' | 'counter' | 'refund'>): TxFormLayout {
  const isFlow = d.mode === 'expense' || d.mode === 'income';
  const isDebtMode = d.mode === 'payable' || d.mode === 'receivable';
  const isDebtNew = isDebtMode && d.sub === 'new';
  const isDebtSettle = d.sub === 'pay' || d.sub === 'collect' || d.sub === 'writeoff';
  const incomeSide =
    d.mode === 'income' ? !d.refund : d.mode === 'expense' ? d.refund : d.mode === 'receivable' && d.counter === 'category';
  return {
    isFlow,
    isDebtMode,
    isDebtNew,
    isDebtSettle,
    showCategory: isFlow,
    showDebtCategory: isDebtNew && d.counter === 'category',
    categorySide: incomeSide ? 'revenue' : 'expense',
    showWallet: d.sub !== 'writeoff' && !(isDebtNew && d.counter !== 'wallet'),
    showTransfer: d.mode === 'transfer',
    showInterest: d.sub === 'pay' || d.sub === 'collect',
    showStockSale: d.mode === 'income' && !d.refund,
    showQuickCats: isFlow && !d.refund,
    positiveTone: d.mode === 'income' || d.sub === 'collect',
  };
}
