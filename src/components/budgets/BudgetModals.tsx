import { useMemo, useState } from 'react';
import { CircleCheck, Flame, Handshake, History, Info, Target, Trash2, TriangleAlert } from '../../lib/glyphs';
import { useBooks } from '../../hooks/useApp';
import { upsertBudget } from '../../store/data';
import { notify } from '../../store/history';
import { budgetTargetKey, budgetThreeMonthAverage, resolveBudgetAmount, type BudgetLine } from '../../accounting/budgets';
import type { BudgetKind, BudgetScope, BudgetTarget } from '../../accounting/types';
import { formatMoney, formatMonth } from '../../lib/format';
import { useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import { Button, Field, IconTile } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { useCategoryOptions, usePayableBudgetOptions } from '../forms/options';

export interface BudgetEditDraft {
  kind?: BudgetKind;
  categoryId?: string;
  debtId?: string;
  amount?: number;
  lockedKind?: boolean;
  scope?: BudgetScope;
}

export const BUDGET_STATUS_META = {
  over: { tone: 'neg' as const, label: 'Melebihi', icon: Flame },
  warn: { tone: 'warn' as const, label: 'Waspada', icon: TriangleAlert },
  safe: { tone: 'pos' as const, label: 'Aman', icon: CircleCheck },
};

export function BudgetModal({ initial, onClose, month }: { initial: BudgetEditDraft; onClose: () => void; month: string }) {
  const b = useBooks();
  const [kind, setKind] = useState<BudgetKind>(initial.kind ?? 'expense');
  const [cat, setCat] = useState(initial.categoryId ?? '');
  const [debtChoice, setDebtChoice] = useState(initial.debtId ?? '__all__');
  const [amount, setAmount] = useState<number | null>(initial.amount ?? null);
  const [tried, setTried] = useState(false);

  const cats = useCategoryOptions('expense', initial.categoryId ? [initial.categoryId] : undefined);
  const debtInclude = initial.debtId && initial.debtId !== '__all__' ? initial.debtId : undefined;
  const debtOpts = usePayableBudgetOptions(debtInclude);

  const selectedDebtId = kind === 'debt' && debtChoice !== '__all__' ? debtChoice : undefined;
  const selectedDebtTx = selectedDebtId ? b.txById.get(selectedDebtId) : undefined;

  const target: BudgetTarget | null =
    kind === 'debt' ? { kind: 'debt', debtId: selectedDebtId } : cat ? { kind: 'expense', categoryId: cat } : null;

  const targetKey = target ? budgetTargetKey(target) : '';
  const existing = useMemo(() => {
    if (!targetKey) return null;
    const r = resolveBudgetAmount(b.data.budgets, targetKey, month);
    return r && r.amount > 0 ? r : null;
  }, [b.data.budgets, targetKey, month]);
  const [scope, setScope] = useState<BudgetScope>(initial.scope ?? 'onward');

  const avg = useMemo(() => {
    if (!target) return { average: 0, activeMonths: 0 };
    return budgetThreeMonthAverage(b, target, month);
  }, [b, target, month]);

  const submit = () => {
    setTried(true);
    if (!target || !amount) return;
    const label =
      target.kind === 'debt'
        ? target.debtId
          ? selectedDebtTx?.contact || 'Pembayaran hutang'
          : 'Semua pembayaran hutang'
        : b.acc.get(target.categoryId)?.name ?? '';
    const hid = upsertBudget(target, amount, { month, scope });
    if (!hid) return;
    notify(
      scope === 'only'
        ? `Anggaran ${label} ${formatMoney(amount)} untuk ${formatMonth(month)} disimpan`
        : `Anggaran ${label} ${formatMoney(amount)}/bulan mulai ${formatMonth(month)} disimpan`,
      hid,
    );
    onClose();
  };
  const submitRef = useSubmitRef(submit);

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={existing ? 'Ubah anggaran' : 'Anggaran baru'}
      subtitle={formatMonth(month)}
      icon={<IconTile icon={kind === 'debt' ? Handshake : Target} color={kind === 'debt' ? 'var(--tone-payable)' : 'var(--accent-ink)'} size="lg" />}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={() => submitRef.run()}>
            Simpan
          </Button>
        </>
      }
    >
      <div
        className="stack"
        data-form
        onKeyDown={(e) => {
          if (!isImeComposing(e) && e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            submitRef.runFrom(e.target);
          }
        }}
      >
        {!initial.lockedKind && (
          <Field label="Jenis anggaran">
            <Segmented
              block
              value={kind}
              onChange={(v) => {
                setKind(v);
                setTried(false);
              }}
              options={[
                { value: 'expense', label: 'Pengeluaran' },
                { value: 'debt', label: 'Pembayaran hutang' },
              ]}
            />
          </Field>
        )}

        {kind === 'expense' ? (
          <Field label="Kategori pengeluaran" error={tried && !cat && 'Pilih kategori'}>
            <Select value={cat} onChange={setCat} options={cats} placeholder="Pilih kategori…" searchable advance invalid={tried && !cat} />
          </Field>
        ) : (
          <Field label="Cakupan pembayaran hutang" hint="Menghitung cicilan pokok dan bunga yang dibayar setiap bulan.">
            <Select value={debtChoice} onChange={setDebtChoice} options={debtOpts} placeholder="Pilih cakupan hutang…" searchable advance />
          </Field>
        )}

        {kind === 'debt' && selectedDebtTx?.counter === 'category' && (
          <div className="note-box mt-0">
            <Info size={16} className="note-ico" />
            <span>
              Hutang ini berasal dari pembelian kredit (bebannya sudah tercatat saat transaksi awal). Anggaran ini memantau arus kas pelunasannya.
            </span>
          </div>
        )}

        <BudgetScopeField month={month} value={scope} onChange={setScope} />

        <Field label="Batas per bulan" error={tried && !amount && 'Masukkan nominal'}>
          <AmountInput value={amount} onChange={setAmount} invalid={tried && !amount} autoFocus={!!(initial.categoryId || initial.debtId)} />
        </Field>

        {avg.average > 0 && (
          <button type="button" className="suggest-box" onClick={() => setAmount(Math.ceil(avg.average / 10000) * 10000)}>
            <History size={15} />
            <span className="grow">
              {avg.activeMonths < 3 ? `Rata-rata ${avg.activeMonths} bulan aktif terakhir ` : 'Rata-rata 3 bulan terakhir '}
              <strong className="money-val">{formatMoney(avg.average)}</strong>
            </span>
            <span className="link">Gunakan</span>
          </button>
        )}
      </div>
    </Modal>
  );
}

export function BudgetScopeField({ month, value, onChange }: { month: string; value: BudgetScope; onChange: (v: BudgetScope) => void }) {
  return (
    <Field
      label="Berlaku"
      hint={value === 'only' ? 'Bulan lain tetap memakai anggaran rutin.' : `Bulan sebelum ${formatMonth(month)} tidak berubah.`}
    >
      <Segmented
        block
        ariaLabel="Cakupan bulan"
        value={value}
        onChange={onChange}
        options={[
          { value: 'only', label: `Hanya ${formatMonth(month, true)}` },
          { value: 'onward', label: `Mulai ${formatMonth(month, true)} dst.` },
        ]}
      />
    </Field>
  );
}

export function BudgetDeleteModal({
  line,
  month,
  onClose,
  onConfirm,
}: {
  line: BudgetLine;
  month: string;
  onClose: () => void;
  onConfirm: (scope: BudgetScope) => void;
}) {
  const [scope, setScope] = useState<BudgetScope>(line.source === 'month' ? 'only' : 'onward');
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Hapus anggaran ${line.label}?`}
      subtitle={formatMonth(month)}
      icon={<IconTile icon={Trash2} color="var(--neg)" size="lg" />}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="danger" onClick={() => onConfirm(scope)}>
            Hapus
          </Button>
        </>
      }
    >
      <div className="stack">
        <BudgetScopeField month={month} value={scope} onChange={setScope} />
      </div>
    </Modal>
  );
}
