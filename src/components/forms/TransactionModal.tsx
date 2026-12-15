import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import {
  ArrowUpRight, ArrowDownLeft, ArrowLeftRight, Handshake, HandCoins,
  Trash2, CalendarClock, Clock, Plus, CircleAlert, User, Text, Star, Check, TriangleAlert, Copy, Undo2,
} from '../../lib/glyphs';
import { TX_META, journalizeTx } from '../../accounting/engine';
import { useBooks, useToday } from '../../hooks/useApp';
import { isLocked } from '../../accounting/lock';
import { debtInfos } from '../../accounting/books';
import {
  buildDescSuggestions, checkOverdraftWarning, draftToTx, findDuplicateTx, frequentCategories,
  initTxDraft, lastWalletIn, txFormLayout, typeOf, validateTxDraft, walletFieldLabel,
  type TxDraft, type TxMode, type TxSub,
} from '../../accounting/txEntry';
import type { Transaction } from '../../accounting/types';
import { addIncomeWithStock, addTemplate, addTransaction, deleteTransactions, getData, updateTransaction, childCount } from '../../store/data';
import { DEFAULT_LOCATION_ID, computeStock, itemQty } from '../../accounting/stock';
import { usePrefs, useUI } from '../../store/ui';
import { confirmDelete, notify } from '../../store/history';
import { addDays, formatDate, formatMoney, isoFromTs, nowTime, round2, daysBetween } from '../../lib/format';
import { focusField, focusNext, useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import { Modal, MODAL_EXIT_MS } from '../ui/Modal';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { Select } from '../ui/Select';
import { DatePicker } from '../ui/DatePicker';
import { AutoComplete } from '../ui/AutoComplete';
import { Button, Field, IconTile, Switch, TextArea, TextInput } from '../ui/primitives';
import { useCategoryOptions, useContacts, useOpenDebtOptions, useWalletOptions } from './options';
import { JournalModal } from './JournalModal';
import { DebtMiniCard, JournalPreview, LockNote, useResetOnOpen } from './TxModalParts';

const MODES = [
  { value: 'expense' as const, label: 'Pengeluaran', icon: ArrowUpRight },
  { value: 'income' as const, label: 'Pemasukan', icon: ArrowDownLeft },
  { value: 'transfer' as const, label: 'Transfer', icon: ArrowLeftRight },
  { value: 'payable' as const, label: 'Hutang', icon: Handshake },
  { value: 'receivable' as const, label: 'Piutang', icon: HandCoins },
];

const mkOpts = <T extends string>(pairs: readonly (readonly [T, string])[]) => pairs.map(([value, label]) => ({ value, label }));

const DEBT_SUBS: Record<'payable' | 'receivable', { value: TxSub; label: string }[]> = {
  payable: mkOpts([['new', 'Hutang baru'], ['pay', 'Bayar hutang']]),
  receivable: mkOpts([['new', 'Piutang baru'], ['collect', 'Terima pembayaran'], ['writeoff', 'Hapus buku']]),
};

const DEBT_COUNTERS: Record<'payable' | 'receivable', { value: TxDraft['counter']; label: string }[]> = {
  payable: mkOpts([['wallet', 'Uang diterima'], ['category', 'Beli secara kredit'], ['opening', 'Hutang lama']]),
  receivable: mkOpts([['wallet', 'Uang dipinjamkan'], ['category', 'Jual/jasa kredit'], ['opening', 'Piutang lama']]),
};

const REPEAT_RESET = {
  amount: null, description: '', note: '', fee: null, interest: null,
  parentId: '', contact: '', dueDate: '', stockItemId: '', stockQty: null,
};

export function TransactionModalHost() {
  const st = useUI((s) => s.tx);
  const close = useUI((s) => s.closeTx);
  const [mounted, setMounted] = useState(st.open);
  if (st.open && !mounted) setMounted(true);
  useEffect(() => {
    if (st.open || !mounted) return;
    const t = window.setTimeout(() => setMounted(false), MODAL_EXIT_MS);
    return () => window.clearTimeout(t);
  }, [st.open, mounted]);
  if (!mounted) return null;
  const isJournal = st.editing?.type === 'journal' || st.defaults?.type === 'journal';
  const Comp = isJournal ? JournalModal : TransactionModal;
  return <Comp open={st.open} onClose={close} editing={st.editing} defaults={st.defaults} />;
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  editing?: Transaction;
  defaults?: Partial<Transaction>;
}

function TransactionModal({ open, onClose, editing, defaults }: ModalProps) {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const data = b.data;
  const uiMode = usePrefs((s) => s.mode);
  const [d, setD] = useState<TxDraft>(() => initTxDraft(getData(), editing, defaults));
  const [ui, setUi] = useState(() => ({ tried: false, note: !!editing?.note, refund: false, journal: false }));
  const autoDebtAmt = useRef<number | null>(null);
  const accountTouched = useRef(!!(editing || defaults?.accountId));
  const amountRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useResetOnOpen(open, [editing, defaults], () => {
    setD(initTxDraft(getData(), editing, defaults));
    setUi({ tried: false, note: !!editing?.note, refund: false, journal: false });
    autoDebtAmt.current = null;
    accountTouched.current = !!(editing || defaults?.accountId);
  });

  const set = <K extends keyof TxDraft>(k: K, v: TxDraft[K]) => setD((p) => ({ ...p, [k]: v }));
  const type = typeOf(d.mode, d.sub);
  const lockDate = data.profile.lockDate;
  const lockedEdit = !!editing && isLocked(editing.date, lockDate);
  const minDate = lockDate && !lockedEdit ? addDays(lockDate, 1) : undefined;

  const wallets = useWalletOptions(false, [editing?.accountId, editing?.toAccountId]);
  const expenseCats = useCategoryOptions('expense', [editing?.categoryId]);
  const revenueCats = useCategoryOptions('revenue', [editing?.categoryId]);
  const contacts = useContacts();
  const payables = useOpenDebtOptions('payable', editing?.parentId);
  const receivables = useOpenDebtOptions('receivable', editing?.parentId);

  const layout = txFormLayout(d);
  const cats = layout.categorySide === 'revenue' ? revenueCats : expenseCats;
  const frequent = useMemo(() => frequentCategories(data, d.mode), [data, d.mode]);
  const descSuggestions = useMemo(() => buildDescSuggestions(data, type), [data, type]);

  const { debt, editingSettled, firstPayment } = useMemo(() => {
    const isEditDebt = !!editing && (editing.type === 'payable_new' || editing.type === 'receivable_new');
    if (!d.parentId && !isEditDebt) return { debt: null, editingSettled: 0, firstPayment: '' };
    const infos = debtInfos(data, '9999-12-31', today);
    const found = d.parentId ? infos.find((x) => x.tx.id === d.parentId) ?? null : null;
    const editInfo = isEditDebt ? infos.find((x) => x.tx.id === editing.id) : undefined;
    return {
      debt: found,
      editingSettled: editInfo ? round2(editInfo.paid + editInfo.writtenOff) : 0,
      firstPayment: editInfo?.payments[0]?.date ?? '',
    };
  }, [data, d.parentId, editing, today]);

  const remainingForEdit = debt ? round2(debt.remaining + (editing?.parentId === debt.tx.id ? editing.amount : 0)) : 0;

  const pickDebt = (id: string) => {
    const nextAmt = debtInfos(getData(), '9999-12-31', today).find((x) => x.tx.id === id)?.remaining ?? null;
    setD((p) => {
      const shouldFill = p.amount == null || p.amount <= 0 || (autoDebtAmt.current !== null && p.amount === autoDebtAmt.current);
      if (shouldFill && nextAmt !== null) {
        autoDebtAmt.current = nextAmt;
        return { ...p, parentId: id, amount: nextAmt };
      }
      return { ...p, parentId: id };
    });
  };

  const errors = useMemo(
    () => validateTxDraft(d, { debt, remainingForEdit, editing, editingSettled, firstPayment, lockDate, lockedEdit }),
    [d, debt, remainingForEdit, editing, editingSettled, firstPayment, lockDate, lockedEdit],
  );
  const hasErrors = Object.keys(errors).length > 0;
  // Hutang/piutang yang sudah punya pembayaran tidak boleh berganti jenis agar pembayaran tidak yatim.
  const lockedType = !!editing && (editing.type === 'payable_new' || editing.type === 'receivable_new') && childCount([editing.id]) > 0;
  const err = (k: keyof TxDraft) => (ui.tried ? errors[k] : undefined);

  const stockOptions = useMemo(() => {
    const active = data.stockItems.filter((it) => !it.archived);
    if (!active.length) return [];
    const snap = computeStock(data.stockMoves);
    return [
      { value: '', label: 'Tanpa stok' },
      ...active.map((it) => ({
        value: it.id,
        label: it.name,
        sub: `${it.sku || it.unit} · stok ${itemQty(snap, it.id, DEFAULT_LOCATION_ID)}`,
      })),
    ];
  }, [data.stockItems, data.stockMoves]);

  const preview = useMemo(() => {
    const draft = { ...draftToTx(d), id: '__draft', ref: editing?.ref ?? 'BARU', createdAt: 0, updatedAt: 0 } as Transaction;
    return journalizeTx(draft, { acc: b.acc, txById: b.txById });
  }, [d, b, editing?.ref]);

  const balanceWarn = useMemo(() => checkOverdraftWarning(data, preview, editing), [preview, data, editing]);
  const duplicate = useMemo(() => findDuplicateTx(data, d, editing), [d, data, editing]);

  const descTrim = d.description.trim();
  const isTransfer = type === 'transfer';
  const canFavorite = (d.mode === 'expense' || d.mode === 'income' || d.mode === 'transfer') && !!(d.accountId || d.categoryId);
  const favExists = useMemo(
    () =>
      data.templates.some(
        (t) =>
          t.type === type &&
          (t.accountId ?? '') === d.accountId &&
          (t.categoryId ?? '') === (isTransfer ? '' : d.categoryId) &&
          (t.toAccountId ?? '') === (isTransfer ? d.toAccountId : '') &&
          (t.amount ?? 0) === (d.amount ?? 0) &&
          (t.description ?? '') === descTrim,
      ),
    [data.templates, type, isTransfer, d.accountId, d.categoryId, d.toAccountId, d.amount, descTrim],
  );

  const saveFavorite = () => {
    if (!canFavorite || favExists) return;
    const accName = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? '';
    const name =
      descTrim ||
      (isTransfer ? `${accName(d.accountId)} → ${accName(d.toAccountId)}` : accName(d.categoryId)) ||
      (type === 'income' ? 'Pemasukan' : 'Pengeluaran');
    const { template, historyId } = addTemplate({
      name: name.slice(0, 40),
      type: type as 'expense' | 'income' | 'transfer',
      amount: d.amount && d.amount > 0 ? d.amount : undefined,
      accountId: d.accountId || undefined,
      toAccountId: isTransfer ? d.toAccountId || undefined : undefined,
      categoryId: isTransfer ? undefined : d.categoryId || undefined,
      description: descTrim || undefined,
    });
    if (historyId) notify(`${template.name} disimpan ke favorit`, historyId, { detail: 'Catat ulang dari tombol Catat atau panel Favorit' });
  };

  const submit = (then: 'close' | 'new') => {
    if (lockedEdit) return;
    setUi((u) => ({ ...u, tried: true }));
    if (hasErrors) {
      focusField(formRef.current?.querySelector<HTMLElement>('.invalid input, .invalid textarea, button.invalid, [aria-invalid="true"]'));
      return;
    }
    const tx = draftToTx(d);
    const label = TX_META[type].label;
    const amt = formatMoney((tx.amount || 0) + (tx.fee || 0) + (tx.interest || 0));
    let historyId: string | null;
    let message: string;
    let detail: string | undefined;
    if (editing) {
      historyId = updateTransaction(editing.id, tx as Partial<Transaction>, `Ubah ${label.toLowerCase()}`);
      message = `${label} ${amt} diperbarui`;
    } else if (type === 'income' && d.stockItemId && d.stockQty && d.stockQty > 0) {
      const res = addIncomeWithStock(tx, { itemId: d.stockItemId, qty: d.stockQty, locationId: DEFAULT_LOCATION_ID });
      historyId = res.historyId;
      message = `${label} ${amt} + HPP stok`;
      detail = res.tx.ref;
    } else {
      const res = addTransaction(tx, `Tambah ${label.toLowerCase()}`);
      historyId = res.historyId;
      message = `${label} ${amt} dicatat`;
      detail = res.tx.ref;
    }
    if (!historyId) return;
    notify(message, historyId, detail ? { detail } : undefined);
    if (then === 'new' && !editing) {
      setD((p) => ({ ...p, ...REPEAT_RESET, time: nowTime() }));
      autoDebtAmt.current = null;
      accountTouched.current = false;
      setUi((u) => ({ ...u, tried: false }));
      requestAnimationFrame(() => focusField(amountRef.current));
    } else onClose();
  };
  const submitRef = useSubmitRef(submit);

  const remove = async () => {
    if (!editing) return;
    const kids = childCount([editing.id]);
    const ok = await confirmDelete({
      title: 'Hapus transaksi ini?',
      message: kids
        ? `Transaksi ${editing.ref} beserta ${kids} pembayaran terkait akan dihapus. Anda dapat mengurungkannya.`
        : `Transaksi ${editing.ref} akan dihapus dari buku. Anda dapat mengurungkannya.`,
      run: () => deleteTransactions([editing.id]),
      notice: 'Transaksi dihapus',
    });
    if (ok) onClose();
  };

  const switchMode = (m: TxMode) => {
    setD((p) => ({
      ...p,
      mode: m,
      sub: 'new',
      categoryId: '',
      refund: false,
      parentId: '',
      counter: 'wallet',
      accountId: p.accountId || lastWalletIn(getData(), typeOf(m, 'new')),
      toAccountId: m === 'transfer' ? p.toAccountId : '',
      stockItemId: '',
      stockQty: null,
    }));
    setUi((u) => ({ ...u, tried: false }));
    requestAnimationFrame(() => focusField(amountRef.current));
  };

  const switchSub = (s: TxSub) => {
    setD((p) => ({
      ...p,
      sub: s,
      parentId: '',
      amount: s === p.sub ? p.amount : null,
      counter: 'wallet',
      accountId: s === 'writeoff' ? '' : p.accountId || lastWalletIn(getData(), typeOf(p.mode, s)),
    }));
    setUi((u) => ({ ...u, tried: false }));
  };

  const onKey = (e: KeyboardEvent) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submitRef.runFrom(e.target, e.shiftKey ? 'new' : 'close');
    } else if (e.altKey && /^Digit[1-5]$/.test(e.code) && !lockedType && d.mode !== 'opening') {
      e.preventDefault();
      const m = MODES[Number(e.code.slice(5)) - 1];
      if (m) switchMode(m.value);
    } else if (e.key === 'Enter' && !e.shiftKey && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      const t = e.target as HTMLElement;
      if (!focusNext(t)) submitRef.runFrom(t, 'close');
    }
  };

  const isPayable = d.mode === 'payable';
  const debtKey = isPayable ? 'payable' : 'receivable';
  const debtLabel = isPayable ? 'hutang' : 'piutang';
  const refundLabel = d.mode === 'income' ? 'Pengembalian dana' : 'Pengembalian pendapatan';

  const catField = (label: string) => (
    <Field label={label} error={err('categoryId')}>
      <Select value={d.categoryId} onChange={(v) => set('categoryId', v)} options={cats} placeholder="Pilih kategori…" invalid={!!err('categoryId')} searchable advance />
    </Field>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Ubah ${TX_META[editing.type].label}` : 'Catat Transaksi'}
      subtitle={editing ? `${editing.ref}, dibuat ${formatDate(isoFromTs(editing.createdAt), 'long')}` : undefined}
      size="md"
      initialFocus={editing ? '[data-field]' : 'input[data-field]'}
      headerExtra={
        editing && !lockedEdit ? (
          <Button variant="danger-ghost" size="sm" icon={Trash2} onClick={remove}>
            Hapus
          </Button>
        ) : null
      }
      footer={
        <>
          <span className="spacer" />
          {lockedEdit ? (
            <Button variant="primary" onClick={onClose}>
              Tutup
            </Button>
          ) : (
            <>
              {!editing && (
                <Button onClick={() => submitRef.run('new')} icon={Plus}>
                  Simpan &amp; baru
                </Button>
              )}
              <Button variant="primary" onClick={() => submitRef.run('close')}>
                {editing ? 'Simpan perubahan' : 'Simpan'}
              </Button>
            </>
          )}
        </>
      }
    >
      {lockedEdit && <LockNote lockDate={lockDate!} subject="transaksi" />}
      <div ref={formRef} data-form onKeyDown={onKey} className={`tx-form${lockedEdit ? ' is-locked' : ''}`} inert={lockedEdit || undefined}>
        {d.mode !== 'opening' && !lockedType && (
          <Segmented value={d.mode} onChange={switchMode} options={MODES} block ariaLabel="Jenis transaksi" className="tx-modes" />
        )}
        {lockedType && (
          <div className="tx-locked muted">
            <CircleAlert size={14} /> Jenis tidak dapat diubah karena {debtLabel} ini sudah memiliki pembayaran.
          </div>
        )}

        <AnimatePresence initial={false}>
          {layout.isDebtMode && !lockedType && (
            <motion.div key={d.mode} initial={{ opacity: 0, transform: tf('translateY(-4px)', 'translateY(0px)') }} animate={{ opacity: 1, transform: 'translateY(0px)' }}>
              <div className="pt-4">
                <Segmented size="sm" value={d.sub} onChange={switchSub} options={DEBT_SUBS[debtKey]} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {layout.isDebtSettle && (
          <div className="stack-sm mt-6">
            <Field label={isPayable ? 'Hutang yang dibayar' : 'Piutang'} error={err('parentId')}>
              <Select
                value={d.parentId}
                onChange={pickDebt}
                options={isPayable ? payables : receivables}
                placeholder={`Pilih ${debtLabel} aktif…`}
                invalid={!!err('parentId')}
                emptyText={`Tidak ada ${debtLabel} aktif`}
                searchable
                advance
              />
            </Field>
            {debt && <DebtMiniCard debt={debt} remaining={remainingForEdit} />}
          </div>
        )}

        <div className="mt-6">
          <Field error={err('amount')}>
            <AmountInput
              ref={amountRef}
              value={d.amount}
              onChange={(v) => {
                if (v !== autoDebtAmt.current) autoDebtAmt.current = null;
                set('amount', v);
              }}
              invalid={!!err('amount')}
              tone={layout.positiveTone ? 'pos' : undefined}
              autoFocus={!editing && !layout.isDebtSettle}
              ariaLabel={d.mode === 'opening' ? 'Saldo awal' : 'Nominal'}
              allowNegative={d.mode === 'opening'}
            />
          </Field>
          {layout.showQuickCats && frequent.length > 0 && (
            <div className="quick-cats">
              {frequent.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="chip"
                  aria-pressed={d.categoryId === a.id}
                  onClick={() => set('categoryId', a.id)}
                  style={{ '--cc': a.color } as CSSProperties}
                >
                  <IconTile icon={a.icon} color={a.color} size="xs" round />
                  {a.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="tx-grid">
          {layout.showCategory &&
            catField(d.refund ? (d.mode === 'income' ? 'Kategori beban yang dikembalikan' : 'Kategori pendapatan yang dikembalikan') : 'Kategori')}

          {layout.showStockSale && !editing && stockOptions.length > 0 && (
            <>
              <Field label="Barang terjual (opsional)" hint="Mengurangi stok & menjurnal HPP otomatis">
                <Select
                  value={d.stockItemId}
                  onChange={(v) => {
                    const it = data.stockItems.find((x) => x.id === v);
                    setD((p) => ({
                      ...p,
                      stockItemId: v,
                      description: p.description.trim() || it?.name || p.description,
                      amount: p.amount ?? (it?.sellPrice && it.sellPrice > 0 ? it.sellPrice : p.amount),
                      stockQty: p.stockQty ?? 1,
                    }));
                  }}
                  options={stockOptions}
                  searchable
                />
              </Field>
              {d.stockItemId && (
                <Field label="Qty terjual" error={err('stockQty')}>
                  <AmountInput variant="inline" prefix="" value={d.stockQty} onChange={(v) => set('stockQty', v)} invalid={!!err('stockQty')} />
                </Field>
              )}
            </>
          )}

          {layout.isFlow && (ui.refund || d.refund) && (
            <Field
              label={refundLabel}
              hint={
                d.mode === 'income'
                  ? 'Untuk uang belanja yang dikembalikan. Mengurangi beban, bukan menambah pendapatan.'
                  : 'Untuk gaji atau pendapatan yang dikembalikan. Mengurangi pendapatan, bukan menambah beban.'
              }
            >
              <Switch checked={d.refund} onChange={(v) => setD((p) => ({ ...p, refund: v, categoryId: '' }))} label={refundLabel} />
            </Field>
          )}

          {layout.isDebtNew && (
            <>
              <Field label={isPayable ? 'Pemberi pinjaman / kreditur' : 'Peminjam / debitur'} error={err('contact')} className="span-2">
                <AutoComplete
                  value={d.contact}
                  onChange={(v) => set('contact', v)}
                  suggestions={contacts.map((c) => ({ value: c }))}
                  placeholder="Nama orang atau perusahaan"
                  icon={User}
                  invalid={!!err('contact')}
                />
              </Field>
              <Field label="Sumber pencatatan" className="span-2">
                <Segmented size="sm" block value={d.counter} onChange={(v) => setD((p) => ({ ...p, counter: v, categoryId: '' }))} options={DEBT_COUNTERS[debtKey]} />
              </Field>
            </>
          )}

          {layout.showDebtCategory && catField(isPayable ? 'Kategori beban' : 'Kategori pendapatan')}

          {layout.showWallet && (
            <Field label={walletFieldLabel(d.mode, d.sub)} error={err('accountId')}>
              <Select
                value={d.accountId}
                onChange={(v) => {
                  accountTouched.current = true;
                  set('accountId', v);
                }}
                options={wallets}
                placeholder="Pilih akun…"
                invalid={!!err('accountId')}
                advance
              />
            </Field>
          )}

          {layout.showTransfer && (
            <>
              <Field label="Ke akun" error={err('toAccountId')}>
                <Select
                  value={d.toAccountId}
                  onChange={(v) => set('toAccountId', v)}
                  options={wallets.map((w) => ({ ...w, disabled: w.value === d.accountId }))}
                  placeholder="Pilih akun tujuan…"
                  invalid={!!err('toAccountId')}
                  advance
                />
              </Field>
              <Field label="Biaya admin" optional>
                <AmountInput variant="inline" value={d.fee} onChange={(v) => set('fee', v)} placeholder="0" ariaLabel="Biaya admin" />
              </Field>
            </>
          )}

          {layout.showInterest && (
            <Field label={d.sub === 'pay' ? 'Bunga / denda' : 'Bunga / denda diterima'} optional>
              <AmountInput variant="inline" value={d.interest} onChange={(v) => set('interest', v)} placeholder="0" ariaLabel="Bunga" />
            </Field>
          )}

          <div className="tx-when span-2">
            <div className="tx-when-row">
              <Field label="Tanggal" error={err('date')} className="tx-date">
                <DatePicker value={d.date} onChange={(v) => set('date', v)} advance min={minDate} invalid={!!err('date')} />
              </Field>
              <Field label="Jam">
                <TextInput
                  type="time"
                  value={d.time}
                  onChange={(v) => set('time', v)}
                  icon={Clock}
                  wrapClassName="time-input"
                  data-field
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      /* fallback ke ketikan manual */
                    }
                  }}
                />
              </Field>
            </div>
          </div>

          {layout.isDebtNew && (
            <Field label="Jatuh tempo" optional error={err('dueDate')}>
              <DatePicker value={d.dueDate} onChange={(v) => set('dueDate', v)} clearable placeholder="Tanpa jatuh tempo" advance invalid={!!err('dueDate')} />
            </Field>
          )}

          <Field label="Keterangan" optional className="span-2">
            <AutoComplete
              value={d.description}
              onChange={(v) => set('description', v)}
              suggestions={descSuggestions}
              onPick={(s) => {
                const hit = descSuggestions.find((x) => x.value === s.value)?.tx;
                if (hit)
                  setD((p) => ({
                    ...p,
                    categoryId: p.categoryId || hit.categoryId || '',
                    accountId: (!accountTouched.current && hit.accountId) || p.accountId || hit.accountId || '',
                  }));
              }}
              placeholder={d.mode === 'expense' ? 'Contoh: makan siang bersama tim' : d.mode === 'income' ? 'Contoh: gaji bulan ini' : 'Tambahkan keterangan'}
              icon={Text}
            />
          </Field>
        </div>

        {balanceWarn && (
          <div className="tx-warn" role="status">
            <TriangleAlert aria-hidden />
            <span>
              Saldo {balanceWarn.name} jadi <strong className="money-val">{formatMoney(balanceWarn.after)}</strong> setelah ini. Periksa akun atau isi saldo awal.
            </span>
          </div>
        )}
        {duplicate && (
          <div className="tx-warn info" role="status">
            <Copy aria-hidden />
            <span>
              Transaksi serupa sudah ada (<strong>{duplicate.ref}</strong>
              {duplicate.description ? `, ${duplicate.description}` : ''}). Pastikan ini bukan catatan ganda.
            </span>
          </div>
        )}

        <div className="tx-extras">
          {!ui.note ? (
            <button type="button" className="link-btn" onClick={() => setUi((u) => ({ ...u, note: true }))}>
              <Plus size={14} /> Tambah catatan
            </button>
          ) : (
            <div className="w-full">
              <TextArea value={d.note} onChange={(v) => set('note', v)} placeholder="Catatan pribadi, tidak tampil di laporan" rows={2} autoFocus={!editing?.note} />
            </div>
          )}
          {layout.isFlow && !ui.refund && !d.refund && (
            <button type="button" className="link-btn" onClick={() => setUi((u) => ({ ...u, refund: true }))}>
              <Undo2 size={14} /> Pengembalian dana
            </button>
          )}
          {canFavorite && (
            <button
              type="button"
              className="link-btn fav-link"
              onClick={saveFavorite}
              disabled={favExists}
              title={favExists ? 'Transaksi dengan isian yang sama sudah ada di favorit' : 'Simpan isian ini agar bisa dicatat ulang dengan sekali klik'}
            >
              {favExists ? <Check size={14} /> : <Star size={14} />}
              {favExists ? 'Ada di favorit' : 'Simpan ke favorit'}
            </button>
          )}
        </div>

        {uiMode !== 'simple' && (
          <JournalPreview open={ui.journal} onToggle={() => setUi((u) => ({ ...u, journal: !u.journal }))} preview={preview} accounts={data.accounts} />
        )}

        {layout.isDebtNew && d.dueDate && d.date && d.dueDate >= d.date && (
          <div className="row gap-2 muted fs-xs mt-3">
            <CalendarClock size={13} /> Tenor {daysBetween(d.date, d.dueDate)} hari, jatuh tempo {formatDate(d.dueDate, 'long')}
          </div>
        )}
      </div>
    </Modal>
  );
}
