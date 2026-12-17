import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronDown,
  CircleAlert,
  Clock,
  Copy,
  HandCoins,
  Handshake,
  Plus,
  Star,
  Trash2,
  TriangleAlert,
  Undo2,
  User,
  Wand2,
} from '../../lib/glyphs';
import { TX_META, journalizeTx } from '../../accounting/engine';
import { useBooks, useToday } from '../../hooks/useApp';
import { isLocked } from '../../accounting/lock';
import { bal, balancesAt, debtInfos } from '../../accounting/books';
import { evaluateRulesForNewTx } from '../../accounting/consumer';
import {
  buildDescSuggestions,
  checkOverdraftWarning,
  draftToTx,
  findDuplicateTx,
  initTxDraft,
  lastWalletIn,
  txFormLayout,
  typeOf,
  validateTxDraft,
  walletFieldLabel,
  type TxDraft,
  type TxMode,
  type TxSub,
} from '../../accounting/txEntry';
import type { Transaction } from '../../accounting/types';
import {
  addIncomeWithStock,
  addTemplate,
  addTransaction,
  childCount,
  deleteTransactions,
  getData,
  updateTransaction,
} from '../../store/data';
import { DEFAULT_LOCATION_ID, computeStock, itemQty } from '../../accounting/stock';
import { useUI } from '../../store/ui';
import { confirmDelete, notify } from '../../store/history';
import { addDays, daysBetween, formatDate, formatMoney, nowTime, round2 } from '../../lib/format';
import { focusField, focusNext, useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import { Modal, MODAL_EXIT_MS } from '../ui/Modal';
import { Menu } from '../ui/Popover';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { Select } from '../ui/Select';
import { DatePicker } from '../ui/DatePicker';
import { AutoComplete } from '../ui/AutoComplete';
import { Button, Switch, TextArea, TextInput } from '../ui/primitives';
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

const mkOpts = <T extends string>(pairs: readonly (readonly [T, string])[]) =>
  pairs.map(([value, label]) => ({ value, label }));

const DEBT_SUBS: Record<'payable' | 'receivable', { value: TxSub; label: string }[]> = {
  payable: mkOpts([
    ['new', 'Hutang baru'],
    ['pay', 'Bayar hutang'],
  ]),
  receivable: mkOpts([
    ['new', 'Piutang baru'],
    ['collect', 'Terima bayar'],
    ['writeoff', 'Hapus buku'],
  ]),
};

const DEBT_COUNTERS: Record<'payable' | 'receivable', { value: TxDraft['counter']; label: string }[]> = {
  payable: mkOpts([
    ['wallet', 'Uang diterima'],
    ['category', 'Beli kredit'],
    ['opening', 'Hutang lama'],
  ]),
  receivable: mkOpts([
    ['wallet', 'Dipinjamkan'],
    ['category', 'Jual kredit'],
    ['opening', 'Piutang lama'],
  ]),
};

const REPEAT_RESET = {
  amount: null,
  description: '',
  note: '',
  fee: null,
  interest: null,
  parentId: '',
  contact: '',
  dueDate: '',
  stockItemId: '',
  stockQty: null,
};

function PropRow({
  label,
  error,
  className = '',
  children,
}: {
  label: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`tx-prop${error ? ' has-error' : ''}${className ? ` ${className}` : ''}`}>
      <span className="tx-prop-label">{label}</span>
      <div className="tx-prop-ctl">
        {children}
        {error && <span className="tx-prop-err">{error}</span>}
      </div>
    </div>
  );
}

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
  const b = useBooks();
  const today = useToday();
  const data = b.data;
  const [d, setD] = useState<TxDraft>(() => initTxDraft(getData(), editing, defaults));
  const [ui, setUi] = useState(() => ({ tried: false, journal: false }));
  const autoDebtAmt = useRef<number | null>(null);
  const accountTouched = useRef(!!(editing || defaults?.accountId));
  const amountRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useResetOnOpen(open, [editing, defaults], () => {
    setD(initTxDraft(getData(), editing, defaults));
    setUi({ tried: false, journal: false });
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
      const shouldFill =
        p.amount == null || p.amount <= 0 || (autoDebtAmt.current !== null && p.amount === autoDebtAmt.current);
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
  const lockedType =
    !!editing && (editing.type === 'payable_new' || editing.type === 'receivable_new') && childCount([editing.id]) > 0;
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

  // Pratinjau SALDO BARU ala Monarch iOS secara langsung
  const newBalancePreview = useMemo(() => {
    if (!d.accountId || !d.amount || d.amount <= 0) return null;
    const acc = b.acc.get(d.accountId);
    if (!acc) return null;
    const curMap = balancesAt(b, '9999-12-31');
    const cur = bal(acc, curMap);
    let delta = 0;
    if (d.mode === 'expense') delta = acc.type === 'liability' ? d.amount : -d.amount;
    else if (d.mode === 'income') delta = acc.type === 'liability' ? -d.amount : d.amount;
    else if (d.mode === 'transfer') delta = acc.type === 'liability' ? d.amount : -(d.amount + (d.fee ?? 0));
    else return null;
    return { name: acc.name, after: round2(cur + delta) };
  }, [b, d.accountId, d.amount, d.mode, d.fee]);

  const [ruleHint, setRuleHint] = useState<string[]>([]);
  const applyLiveRules = (desc: string, nextAmount = d.amount) => {
    if (editing || (d.mode !== 'expense' && d.mode !== 'income')) return;
    if (!data.rules?.length || !desc.trim()) {
      if (ruleHint.length) setRuleHint([]);
      return;
    }
    const evalRes = evaluateRulesForNewTx(
      {
        type: d.mode,
        merchant: desc,
        description: desc,
        accountId: d.accountId,
        categoryId: d.categoryId,
        amount: nextAmount ?? 0,
        tags: d.tags,
      },
      data.rules,
    );
    if (evalRes.matchedRuleNames.length) {
      setRuleHint(evalRes.matchedRuleNames);
      setD((p) => ({
        ...p,
        categoryId: p.categoryId || evalRes.patch.categoryId || '',
        tags: evalRes.patch.tags ?? p.tags,
        goalId: p.goalId || evalRes.patch.goalId || '',
        needsReview: evalRes.patch.needsReview ?? p.needsReview,
      }));
    } else if (ruleHint.length) {
      setRuleHint([]);
    }
  };

  const goalOptions = useMemo(
    () => [{ value: '', label: 'Tanpa target' }, ...data.goals.map((g) => ({ value: g.id, label: g.name }))],
    [data.goals],
  );
  const [tagDraft, setTagDraft] = useState('');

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
    if (historyId) notify(`${template.name} disimpan ke favorit`, historyId);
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
  const activeMode = MODES.find((m) => m.value === d.mode);
  const canSwitchMode = d.mode !== 'opening' && !lockedType && !lockedEdit;

  const sheetHeader = (
    <div className="tx-sheet-head">
      <div className="tx-sheet-head-left">
        {canSwitchMode ? (
          <Menu
            placement="bottom-start"
            minWidth={196}
            items={MODES.map((m) => ({
              label: m.label,
              icon: m.icon,
              checked: d.mode === m.value,
              onSelect: () => switchMode(m.value),
            }))}
            trigger={(p) => (
              <button type="button" className="tx-type-trigger" {...p} aria-label="Jenis transaksi">
                <span>{activeMode?.label ?? TX_META[type].label}</span>
                <ChevronDown aria-hidden />
              </button>
            )}
          />
        ) : (
          <span className="tx-type-static">{TX_META[type].label}</span>
        )}
        {editing && <span className="tx-ref-chip truncate">{editing.ref}</span>}
      </div>

      <div className="tx-sheet-head-right">
        {editing && !lockedEdit && (
          <Button variant="danger-ghost" size="sm" iconOnly icon={Trash2} onClick={remove} aria-label="Hapus transaksi" />
        )}
        {!lockedEdit && (
          <Button variant="primary" size="sm" onClick={() => submitRef.run('close')}>
            {editing ? 'Simpan' : 'Tambah transaksi'}
          </Button>
        )}
      </div>
    </div>
  );

  const sheetFooter = lockedEdit ? (
    <>
      <span className="spacer" />
      <Button variant="primary" onClick={onClose}>
        Tutup
      </Button>
    </>
  ) : (
    <div className="tx-sheet-foot">
      <div className="tx-sheet-utils">
        {layout.isFlow && (
          <button
            type="button"
            className={`tx-util-btn${d.refund ? ' active' : ''}`}
            onClick={() => setD((p) => ({ ...p, refund: !p.refund, categoryId: '' }))}
            aria-pressed={d.refund}
          >
            <Undo2 aria-hidden />
            <span>Pengembalian</span>
          </button>
        )}
        {canFavorite && (
          <button
            type="button"
            className={`tx-util-btn${favExists ? ' done' : ''}`}
            onClick={saveFavorite}
            disabled={favExists}
          >
            {favExists ? <Check aria-hidden /> : <Star aria-hidden />}
            <span>{favExists ? 'Tersimpan' : 'Favorit'}</span>
          </button>
        )}
      </div>
      {!editing && (
        <Button variant="ghost" size="sm" icon={Plus} onClick={() => submitRef.run('new')}>
          Simpan &amp; baru
        </Button>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel={editing ? `Ubah ${TX_META[editing.type].label}` : 'Tambah transaksi'}
      customHeader={sheetHeader}
      footer={sheetFooter}
      size="md"
      variant={editing ? 'drawer' : 'modal'}
      className="tx-sheet"
      bodyClassName="tx-sheet-body"
      initialFocus={editing ? '[data-field]' : 'input[data-field]'}
    >
      {lockedEdit && <LockNote lockDate={lockDate!} subject="transaksi" />}
      <div ref={formRef} data-form onKeyDown={onKey} className={`tx-form${lockedEdit ? ' is-locked' : ''}`} inert={lockedEdit || undefined}>
        <div className="tx-receipt">
          {lockedType && (
            <div className="tx-locked-note">
              <CircleAlert size={14} aria-hidden />
              <span>Jenis terkunci karena {debtLabel} ini sudah memiliki pembayaran.</span>
            </div>
          )}

          {layout.isDebtMode && !lockedType && (
            <div className="tx-sub-bar">
              <Segmented size="sm" value={d.sub} onChange={switchSub} options={DEBT_SUBS[debtKey]} />
            </div>
          )}

          {!editing && (d.mode === 'expense' || d.mode === 'income') && (
            <div className="tx-sub-bar">
              <Segmented
                size="sm"
                block
                value={d.mode}
                onChange={(v) => switchMode(v as TxMode)}
                options={[
                  { value: 'expense', label: 'Pengeluaran', icon: ArrowUpRight },
                  { value: 'income', label: 'Pemasukan', icon: ArrowDownLeft },
                ]}
              />
            </div>
          )}

          <div className="tx-hero-amount">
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
              className="tx-amount-plain"
            />
            {newBalancePreview && (
              <span className="tx-new-bal num">
                SALDO BARU: <strong className="money-val">{formatMoney(newBalancePreview.after)}</strong>
              </span>
            )}
            {err('amount') && <span className="tx-prop-err">{err('amount')}</span>}
          </div>

          <div className="tx-hero-desc">
            <AutoComplete
              value={d.description}
              onChange={(v) => {
                set('description', v);
                set('merchant', v);
                applyLiveRules(v);
              }}
              suggestions={descSuggestions}
              onPick={(s) => {
                const hit = descSuggestions.find((x) => x.value === s.value)?.tx;
                if (hit)
                  setD((p) => ({
                    ...p,
                    merchant: s.value,
                    categoryId: p.categoryId || hit.categoryId || '',
                    accountId: (!accountTouched.current && hit.accountId) || p.accountId || hit.accountId || '',
                  }));
              }}
              placeholder={d.mode === 'income' ? 'Merchant / sumber pemasukan…' : d.mode === 'transfer' ? 'Keterangan transfer…' : 'Nama merchant / transaksi…'}
            />
            {ruleHint.length > 0 && (
              <span className="tx-rule-pill">
                <Wand2 aria-hidden /> Aturan diterapkan: {ruleHint[0]}
              </span>
            )}
          </div>
        </div>

        <div className="tx-props">
          {layout.isDebtSettle && (
            <div className="tx-prop-stack">
              <PropRow label={isPayable ? 'Hutang' : 'Piutang'} error={err('parentId')}>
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
              </PropRow>
              {debt && (
                <div className="tx-debt-preview">
                  <DebtMiniCard debt={debt} remaining={remainingForEdit} />
                </div>
              )}
            </div>
          )}

          {layout.isDebtNew && (
            <>
              <PropRow label={isPayable ? 'Kreditur' : 'Debitur'} error={err('contact')}>
                <AutoComplete
                  value={d.contact}
                  onChange={(v) => set('contact', v)}
                  suggestions={contacts.map((c) => ({ value: c }))}
                  placeholder="Nama orang atau pihak"
                  icon={User}
                  invalid={!!err('contact')}
                />
              </PropRow>
              <PropRow label="Sumber">
                <Segmented
                  size="sm"
                  block
                  value={d.counter}
                  onChange={(v) => setD((p) => ({ ...p, counter: v, categoryId: '' }))}
                  options={DEBT_COUNTERS[debtKey]}
                />
              </PropRow>
            </>
          )}

          {layout.showCategory && (
            <PropRow label="Kategori" error={err('categoryId')}>
              <Select
                value={d.categoryId}
                onChange={(v) => set('categoryId', v)}
                options={cats}
                placeholder="Pilih kategori…"
                invalid={!!err('categoryId')}
                searchable
                advance
              />
            </PropRow>
          )}

          {layout.showDebtCategory && (
            <PropRow label="Kategori" error={err('categoryId')}>
              <Select
                value={d.categoryId}
                onChange={(v) => set('categoryId', v)}
                options={cats}
                placeholder="Pilih kategori…"
                invalid={!!err('categoryId')}
                searchable
                advance
              />
            </PropRow>
          )}

          {layout.showWallet && (
            <PropRow label={walletFieldLabel(d.mode, d.sub)} error={err('accountId')}>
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
            </PropRow>
          )}

          {layout.showTransfer && (
            <>
              <PropRow label="Ke akun" error={err('toAccountId')}>
                <Select
                  value={d.toAccountId}
                  onChange={(v) => set('toAccountId', v)}
                  options={wallets.map((w) => ({ ...w, disabled: w.value === d.accountId }))}
                  placeholder="Pilih akun tujuan…"
                  invalid={!!err('toAccountId')}
                  advance
                />
              </PropRow>
              <PropRow label="Biaya admin">
                <AmountInput variant="inline" value={d.fee} onChange={(v) => set('fee', v)} placeholder="0" ariaLabel="Biaya admin" />
              </PropRow>
            </>
          )}

          {layout.showInterest && (
            <PropRow label="Bunga / denda">
              <AmountInput variant="inline" value={d.interest} onChange={(v) => set('interest', v)} placeholder="0" ariaLabel="Bunga" />
            </PropRow>
          )}

          {layout.showStockSale && !editing && stockOptions.length > 0 && (
            <>
              <PropRow label="Stok terjual">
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
              </PropRow>
              {d.stockItemId && (
                <PropRow label="Qty terjual" error={err('stockQty')}>
                  <AmountInput variant="inline" prefix="" value={d.stockQty} onChange={(v) => set('stockQty', v)} invalid={!!err('stockQty')} />
                </PropRow>
              )}
            </>
          )}

          {layout.isFlow && d.refund && (
            <PropRow label="Pengembalian">
              <div className="tx-refund-inline">
                <Switch
                  checked={d.refund}
                  onChange={(v) => setD((p) => ({ ...p, refund: v, categoryId: '' }))}
                  label="Pengembalian dana"
                />
                <span className="muted fs-xs">
                  {d.mode === 'income' ? 'Mengurangi beban kategori' : 'Mengurangi pendapatan kategori'}
                </span>
              </div>
            </PropRow>
          )}

          <PropRow label="Tanggal" error={err('date')} className="tx-when">
            <div className="tx-when-row">
              <div className="tx-date">
                <DatePicker value={d.date} onChange={(v) => set('date', v)} advance min={minDate} invalid={!!err('date')} />
              </div>
              <TextInput
                type="time"
                value={d.time}
                onChange={(v) => set('time', v)}
                icon={Clock}
                wrapClassName="time-input"
                aria-label="Jam transaksi"
                data-field
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker?.();
                  } catch {
                    /* fallback ke ketikan manual */
                  }
                }}
              />
            </div>
          </PropRow>

          {layout.isDebtNew && (
            <PropRow label="Jatuh tempo" error={err('dueDate')}>
              <DatePicker
                value={d.dueDate}
                onChange={(v) => set('dueDate', v)}
                clearable
                placeholder="Tanpa jatuh tempo"
                advance
                invalid={!!err('dueDate')}
              />
            </PropRow>
          )}

          {data.goals.length > 0 && (d.mode === 'expense' || d.mode === 'income' || d.mode === 'transfer') && (
            <PropRow label="Target">
              <Select value={d.goalId ?? ''} onChange={(v) => set('goalId', v)} options={goalOptions} />
            </PropRow>
          )}

          {(d.mode === 'expense' || d.mode === 'income') && (
            <PropRow label="Tag">
              <div className="tx-tag-field">
                {(d.tags ?? []).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="tx-tag-chip"
                    onClick={() => set('tags', (d.tags ?? []).filter((x) => x !== t))}
                  >
                    #{t} ×
                  </button>
                ))}
                <TextInput
                  value={tagDraft}
                  onChange={setTagDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && tagDraft.trim()) {
                      e.preventDefault();
                      e.stopPropagation();
                      const clean = tagDraft.trim().replace(/^#/, '');
                      if (clean) set('tags', [...new Set([...(d.tags ?? []), clean])]);
                      setTagDraft('');
                    }
                  }}
                  placeholder="Ketik tag lalu Enter…"
                />
              </div>
            </PropRow>
          )}
        </div>

        {balanceWarn && (
          <div className="tx-warn" role="status">
            <TriangleAlert aria-hidden />
            <span>
              Saldo {balanceWarn.name} menjadi <strong className="money-val">{formatMoney(balanceWarn.after)}</strong>.
            </span>
          </div>
        )}
        {duplicate && (
          <div className="tx-warn info" role="status">
            <Copy aria-hidden />
            <span>
              Serupa dengan <strong>{duplicate.ref}</strong>
              {duplicate.description ? ` (${duplicate.description})` : ''}.
            </span>
          </div>
        )}

        <div className="tx-note-block">
          <TextArea
            value={d.note}
            onChange={(v) => set('note', v)}
            placeholder="Tambah catatan…"
            aria-label="Catatan transaksi"
            rows={2}
          />
        </div>

        {layout.isDebtNew && d.dueDate && d.date && d.dueDate >= d.date && (
          <div className="tx-tenor-note">
            <CalendarClock size={13} aria-hidden />
            <span>
              Tenor {daysBetween(d.date, d.dueDate)} hari, jatuh tempo {formatDate(d.dueDate, 'long')}
            </span>
          </div>
        )}

        <div className="tx-journal-wrap">
          <JournalPreview open={ui.journal} onToggle={() => setUi((u) => ({ ...u, journal: !u.journal }))} preview={preview} accounts={data.accounts} />
        </div>
      </div>
    </Modal>
  );
}
