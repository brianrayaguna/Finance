import { useMemo, useState, type CSSProperties } from 'react';
import { RotateCcw, Trash2 } from '../../lib/glyphs';
import type { BudgetTarget } from '../../accounting/types';
import { budgetTargetHistory } from '../../accounting/consumer';
import { deleteBudget, setBudgetRollover, upsertBudget, useData } from '../../store/data';
import { notify } from '../../store/history';
import { formatMoney, formatMonth, round2 } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { AmountInput } from '../ui/AmountInput';
import { Button, Switch } from '../ui/primitives';

export interface EditBudgetContext {
  target: BudgetTarget;
  label: string;
  month: string;
  currentBudget: number;
  actual: number;
  rolloverEnabled: boolean;
  rolloverCarry: number;
  isIncome?: boolean;
}

export function EditBudgetSheet({
  open,
  ctx,
  onClose,
}: {
  open: boolean;
  ctx: EditBudgetContext;
  onClose: () => void;
}) {
  const data = useData((s) => s.data);
  const [amount, setAmount] = useState<number | null>(ctx.currentBudget > 0 ? ctx.currentBudget : null);
  const [applyFuture, setApplyFuture] = useState(true);
  const [rollover, setRollover] = useState(ctx.rolloverEnabled);

  const hist = useMemo(
    () => budgetTargetHistory(data, ctx.target, ctx.month, 6),
    [data, ctx.target, ctx.month],
  );

  const maxHist = useMemo(() => {
    let m = amount ?? 0;
    for (const h of hist.months) m = Math.max(m, h.actual, h.budget);
    return m > 0 ? m : 1;
  }, [hist.months, amount]);

  const draftAmt = round2(Math.max(0, amount ?? 0));
  const previewRemaining = ctx.isIncome
    ? round2(draftAmt - ctx.actual)
    : round2(draftAmt + (rollover ? ctx.rolloverCarry : 0) - ctx.actual);

  const save = () => {
    const scope = applyFuture ? 'onward' : 'only';
    const hid =
      draftAmt <= 0
        ? deleteBudget(ctx.target, { month: ctx.month, scope })
        : upsertBudget(ctx.target, draftAmt, { month: ctx.month, scope });
    if (rollover !== ctx.rolloverEnabled) {
      setBudgetRollover(ctx.target, rollover, ctx.month);
    }
    if (hid) {
      notify(
        draftAmt <= 0
          ? `Anggaran ${ctx.label} dihapus`
          : `Anggaran ${ctx.label} disimpan (${formatMoney(draftAmt)})`,
        hid,
      );
    }
    onClose();
  };

  const remove = () => {
    const scope = applyFuture ? 'onward' : 'only';
    const hid = deleteBudget(ctx.target, { month: ctx.month, scope });
    if (hid) notify(`Anggaran ${ctx.label} dihapus`, hid, { tone: 'danger' });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ctx.label}
      subtitle={`Anggaran ${formatMonth(ctx.month)}`}
      size="md"
      headerExtra={
        ctx.currentBudget > 0 ? (
          <Button size="sm" variant="danger-ghost" iconOnly icon={Trash2} onClick={remove} aria-label="Hapus anggaran" />
        ) : null
      }
      onSubmit={save}
      submitLabel="Simpan"
    >
      <div className="ebs-body">
        <div className="ebs-hero">
          <AmountInput value={amount} onChange={setAmount} placeholder="0" autoFocus className="tx-amount-plain" />
          <div className={`ebs-rem num${previewRemaining < 0 ? ' neg' : ' pos'}`}>
            <span>{ctx.isIncome ? 'SISA TARGET' : 'TERSISA'}:</span>
            <strong className="money-val">{formatMoney(previewRemaining)}</strong>
            {rollover && ctx.rolloverCarry !== 0 && !ctx.isIncome && (
              <span className="ebs-roll-note">
                (termasuk rollover {formatMoney(ctx.rolloverCarry, { sign: 'always' })})
              </span>
            )}
          </div>
        </div>

        {/* Strip riwayat 6 bulan ala Monarch iOS */}
        <div className="ebs-hist-card">
          <span className="mn-section-eyebrow">Riwayat 6 Bulan</span>
          <div className="ebs-hist-bars">
            {hist.months.map((m) => {
              const isCur = m.month === ctx.month;
              const pct = Math.max(6, Math.round((m.actual / maxHist) * 100));
              const fillStyle: CSSProperties = { minHeight: `${Math.max(6, Math.round((pct / 100) * 64))}px` };
              return (
                <div key={m.month} className={`ebs-bar-col${isCur ? ' is-cur' : ''}`}>
                  <span className="ebs-bar-val num money-val">
                    {m.actual > 0 ? formatMoney(m.actual, { compact: true, symbol: false }) : '0'}
                  </span>
                  <div className="ebs-bar-track">
                    <span className="ebs-bar-fill" style={fillStyle} />
                  </div>
                  <span className="ebs-bar-lbl">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Dua kartu ringkasan historis berdampingan */}
        <div className="ebs-stats-grid">
          <button
            type="button"
            className="ebs-stat-box"
            onClick={() => hist.spentLastMonth > 0 && setAmount(hist.spentLastMonth)}
          >
            <span className="ebs-stat-lbl">{ctx.isIncome ? 'Diterima bulan lalu' : 'Terpakai bulan lalu'}</span>
            <strong className="num money-val">{formatMoney(hist.spentLastMonth)}</strong>
          </button>
          <button
            type="button"
            className="ebs-stat-box"
            onClick={() => hist.monthlyAverage > 0 && setAmount(hist.monthlyAverage)}
          >
            <span className="ebs-stat-lbl">Rata-rata bulanan</span>
            <strong className="num money-val">{formatMoney(hist.monthlyAverage)}</strong>
          </button>
        </div>

        {/* Opsi Rollover & Terapkan ke bulan berikutnya */}
        <div className="ebs-toggles">
          {!ctx.isIncome && (
            <label className="mn-toggle-row">
              <span className="mn-toggle-copy">
                <strong>
                  <RotateCcw aria-hidden /> Rollover sisa anggaran
                </strong>
                <span>Bawa sisa saldo tak terpakai ke bulan berikutnya</span>
              </span>
              <Switch checked={rollover} onChange={setRollover} label="Rollover sisa anggaran" />
            </label>
          )}
          <label className="mn-toggle-row">
            <span className="mn-toggle-copy">
              <strong>Terapkan {formatMoney(draftAmt)} ke semua bulan berikutnya</strong>
              <span>Matikan untuk mengubah khusus {formatMonth(ctx.month)} saja</span>
            </span>
            <Switch checked={applyFuture} onChange={setApplyFuture} label="Terapkan ke semua bulan berikutnya" />
          </label>
        </div>
      </div>
    </Modal>
  );
}
