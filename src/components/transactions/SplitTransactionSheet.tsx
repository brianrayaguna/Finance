import { useState } from 'react';
import { CircleCheck, Plus, Trash2 } from '../../lib/glyphs';
import type { Transaction } from '../../accounting/types';
import { txMerchant } from '../../accounting/consumer';
import { splitTransaction, useData } from '../../store/data';
import { toast } from '../../store/ui';
import { formatMoney, round2 } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { AmountInput } from '../ui/AmountInput';
import { Select } from '../ui/Select';
import { Button, TextInput } from '../ui/primitives';
import { useCategoryOptions } from '../forms/options';

interface SplitRowDraft {
  key: string;
  amount: number | null;
  merchant: string;
  categoryId: string;
  note: string;
}

export function SplitTransactionSheet({
  open,
  tx,
  onClose,
  onSplitDone,
  onCreateRuleFrom,
}: {
  open: boolean;
  tx: Transaction;
  onClose: () => void;
  onSplitDone: (created: Transaction[]) => void;
  onCreateRuleFrom?: (tx: Transaction) => void;
}) {
  const accounts = useData((s) => s.data.accounts);
  const expCats = useCategoryOptions('expense', [tx.categoryId]);
  const revCats = useCategoryOptions('revenue', [tx.categoryId]);
  const cats = tx.type === 'income' ? revCats : expCats;
  const half = round2(tx.amount / 2);
  const rest = round2(tx.amount - half);

  const [rows, setRows] = useState<SplitRowDraft[]>([
    { key: 's1', amount: half, merchant: txMerchant(tx), categoryId: tx.categoryId ?? cats[0]?.value ?? '', note: '' },
    { key: 's2', amount: rest, merchant: txMerchant(tx), categoryId: tx.categoryId ?? cats[0]?.value ?? '', note: '' },
  ]);

  const sum = round2(rows.reduce((s, r) => s + Math.abs(r.amount || 0), 0));
  const leftToSplit = round2(tx.amount - sum);
  const balanced = Math.abs(leftToSplit) < 0.005;
  const allValid = balanced && rows.length >= 2 && rows.every((r) => (r.amount ?? 0) > 0 && !!r.categoryId);

  const updateRow = (idx: number, patch: Partial<SplitRowDraft>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      {
        key: `s${Date.now()}${prev.length}`,
        amount: leftToSplit > 0 ? leftToSplit : null,
        merchant: txMerchant(tx),
        categoryId: tx.categoryId ?? cats[0]?.value ?? '',
        note: '',
      },
    ]);
  };

  const removeRow = (idx: number) => {
    if (rows.length <= 2) return;
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const submit = () => {
    if (!allValid) return;
    const res = splitTransaction(
      tx.id,
      rows.map((r) => ({
        amount: round2(r.amount ?? 0),
        categoryId: r.categoryId,
        merchant: r.merchant.trim() || txMerchant(tx),
        description: r.merchant.trim() || tx.description,
        note: r.note.trim() || undefined,
      })),
    );
    if (!res.historyId) return;
    toast(`${res.created.length} transaksi terpisah dibuat`, {
      detail: 'Total tetap seimbang di pembukuan',
      action: onCreateRuleFrom
        ? {
            label: 'BUAT ATURAN',
            run: () => onCreateRuleFrom(res.created[0]),
          }
        : undefined,
    });
    onSplitDone(res.created);
    onClose();
  };

  const origCatName = accounts.find((a) => a.id === tx.categoryId)?.name ?? 'Kategori';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pisah Transaksi"
      size="md"
      footer={
        <div className="spl-footer">
          <div className="spl-left-bar">
            <span className="spl-left-eyebrow">SISA UNTUK DIPISAH</span>
            <strong className={`num money-val spl-left-val${balanced ? ' is-ok' : ' is-warn'}`}>
              {balanced && <CircleCheck aria-hidden />}
              {formatMoney(leftToSplit)}
            </strong>
          </div>
          <Button variant="primary" disabled={!allValid} onClick={submit}>
            Pisah menjadi {rows.length} transaksi
          </Button>
        </div>
      }
    >
      <div className="spl-body">
        <div className="spl-orig-card">
          <span className="mn-section-eyebrow">Transaksi Asli</span>
          <div className="spl-orig-row">
            <div>
              <strong>{txMerchant(tx)}</strong>
              <span>{origCatName}</span>
            </div>
            <strong className="num money-val">{formatMoney(tx.amount)}</strong>
          </div>
        </div>

        <div className="spl-parts">
          <span className="mn-section-eyebrow">Bagian ({rows.length})</span>
          {rows.map((r, i) => (
            <div key={r.key} className="spl-part-card">
              <div className="spl-part-top">
                <span className="spl-part-num">Bagian {i + 1}</span>
                {rows.length > 2 && (
                  <button type="button" className="spl-del-btn" onClick={() => removeRow(i)} aria-label={`Hapus bagian ${i + 1}`}>
                    <Trash2 aria-hidden />
                  </button>
                )}
              </div>
              <div className="spl-part-grid">
                <AmountInput variant="inline" value={r.amount} onChange={(v) => updateRow(i, { amount: v })} placeholder="Nominal" />
                <Select value={r.categoryId} onChange={(v) => updateRow(i, { categoryId: v })} options={cats} />
              </div>
              <TextInput
                value={r.merchant}
                onChange={(v) => updateRow(i, { merchant: v })}
                placeholder="Merchant / keterangan"
              />
            </div>
          ))}
          <button type="button" className="acc-add-dashed" onClick={addRow}>
            <Plus aria-hidden />
            <span>Tambah bagian</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
