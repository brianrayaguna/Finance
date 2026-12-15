import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  Ellipsis,
  Eye,
  Flag,
  Handshake,
  Info,
  Pencil,
  Plus,
  Target,
  Trash2,
} from '../lib/glyphs';
import { useBooks, useToday, useWindowClass } from '../hooks/useApp';
import { useUI } from '../store/ui';
import { deleteBudget, useData } from '../store/data';
import { notify } from '../store/history';
import { activity, debtInfos, type Books } from '../accounting/reports';
import {
  budgetBreakdown,
  budgetStatus,
  budgetSummary,
  budgetThreeMonthAverage,
  budgetVsActual,
  type BudgetLine,
  type DebtBudgetLine,
  type ExpenseBudgetLine,
} from '../accounting/budgets';
import type { BudgetScope, Transaction } from '../accounting/types';
import { addMonths, endOfMonth, formatDate, formatMoney, formatMonth, formatPercent, round2 } from '../lib/format';
import { Button, EmptyState, Money, Progress } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { MonthSwitcher } from '../components/ui/MonthSwitcher';
import { Menu } from '../components/ui/Popover';
import { Tooltip } from '../components/ui/Tooltip';
import { Donut, Ring } from '../components/charts/Charts';
import { GoalRow, useGoalModal } from '../components/goals/GoalModal';
import { goalProgress } from '../accounting/goals';
import { BudgetBreakdownSheet } from '../components/budgets/BudgetBreakdownSheet';
import { BudgetDeleteModal, BudgetModal, type BudgetEditDraft } from '../components/budgets/BudgetModals';
import '../styles/pages/budgets.css';

const PLAN_AHEAD_MONTHS = 12;
const colorVar = (c?: string): CSSProperties | undefined => (c ? ({ '--c': c } as CSSProperties) : undefined);

export default function Budgets() {
  const b = useBooks();
  const today = useToday();
  const editTx = useUI((s) => s.editTx);
  const [tab, setTab] = useState<'monthly' | 'goals'>('monthly');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [edit, setEdit] = useState<BudgetEditDraft | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [sheetKey, setSheetKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<BudgetLine | null>(null);
  const goals = useData((s) => s.data.goals);
  const goalModal = useGoalModal();
  const phone = useWindowClass() === 'compact';
  const inspectorRef = useRef<HTMLElement>(null);

  const goalList = useMemo(() => goals.map((g) => goalProgress(b, g, today)), [b, goals, today]);

  const currentMonth = today.slice(0, 7);
  const maxMonth = addMonths(`${currentMonth}-01`, PLAN_AHEAD_MONTHS).slice(0, 7);
  const from = `${month}-01`;
  const to = endOfMonth(from);
  const isCur = month === currentMonth;
  const isFuture = month > currentMonth;
  const actualTo = isCur ? today : to;
  const totalDays = Number(to.slice(8));
  const elapsed = isCur ? Number(today.slice(8)) : isFuture ? 0 : totalDays;
  const pace = elapsed / totalDays;

  const lines = useMemo(() => budgetVsActual(b, from, to, actualTo), [b, from, to, actualTo]);
  const expLines = useMemo(() => lines.filter((l): l is ExpenseBudgetLine => l.kind === 'expense'), [lines]);
  const debtLines = useMemo(() => lines.filter((l): l is DebtBudgetLine => l.kind === 'debt'), [lines]);
  const sum = useMemo(() => budgetSummary(lines), [lines]);

  const selectedLine = useMemo(() => {
    if (selectedKey) {
      const hit = lines.find((l) => l.key === selectedKey);
      if (hit) return hit;
    }
    return expLines[0] ?? debtLines[0] ?? null;
  }, [selectedKey, lines, expLines, debtLines]);

  const sheetLine = useMemo(() => (sheetKey ? lines.find((l) => l.key === sheetKey) ?? null : null), [lines, sheetKey]);

  const activePayableCount = useMemo(
    () => debtInfos(b.data, today).filter((d) => d.kind === 'payable' && d.remaining > 0.005).length,
    [b.data, today],
  );

  const unbudgeted = useMemo(() => {
    const act = activity(b, from, actualTo);
    const set = new Set(expLines.map((l) => l.categoryId));
    return b.accounts
      .filter((a) => a.type === 'expense' && !set.has(a.id) && !a.archived)
      .map((a) => ({ a, v: round2((act.get(a.id)?.d ?? 0) - (act.get(a.id)?.c ?? 0)) }))
      .filter((x) => x.v > 0)
      .sort((x, y) => y.v - x.v);
  }, [b, from, actualTo, expLines]);

  const donutSlices = useMemo(
    () =>
      lines
        .filter((l) => l.actual > 0.005)
        .map((l) => ({ id: l.key, name: l.label, value: l.actual, color: l.color })),
    [lines],
  );

  const openEditFor = (l: BudgetLine) => {
    const scope: BudgetScope = l.source === 'month' ? 'only' : 'onward';
    setEdit(
      l.kind === 'debt'
        ? { kind: 'debt', debtId: l.debtId ?? '__all__', amount: l.budget, lockedKind: true, scope }
        : { kind: 'expense', categoryId: l.categoryId, amount: l.budget, lockedKind: true, scope },
    );
  };

  const removeBudget = (l: BudgetLine, scope: BudgetScope) => {
    const hid = deleteBudget(l.target, { month, scope });
    if (hid) {
      if (sheetKey === l.key) setSheetKey(null);
      if (selectedKey === l.key) setSelectedKey(null);
      const when = scope === 'only' ? `untuk ${formatMonth(month)}` : `mulai ${formatMonth(month)}`;
      notify(`Anggaran ${l.label} ${when} dihapus`, hid, { tone: 'danger' });
    }
  };

  const handleRowSelect = (l: BudgetLine) => {
    setSelectedKey(l.key);
    const docked = Boolean(inspectorRef.current && inspectorRef.current.offsetParent !== null);
    if (!docked) setSheetKey(l.key);
  };

  const totalUsed = sum.totalBudget ? sum.totalActual / sum.totalBudget : 0;
  const ringColor = sum.totalBudget && totalUsed > 1 ? 'var(--neg)' : sum.totalBudget && totalUsed > pace + 0.1 ? 'var(--warn)' : 'var(--pos)';

  const renderFlatRow = (l: BudgetLine) => {
    const st = budgetStatus(l.used, pace);
    const barColor = st === 'over' ? 'var(--neg)' : st === 'warn' ? 'var(--warn)' : 'var(--pos)';
    const paidInactive = l.kind === 'debt' && !l.activeInPeriod;
    const active = selectedLine?.key === l.key;
    const fillStyle = { clipPath: `inset(0 ${Math.max(0, 100 - Math.min(1, l.used) * 100)}% 0 0 round 999px)`, '--c': barColor } as CSSProperties;

    return (
      <button
        key={l.key}
        type="button"
        className={`bg-cat-row${active ? ' active' : ''}${paidInactive ? ' is-inactive' : ''}`}
        onClick={() => handleRowSelect(l)}
      >
        <span className="bg-cat-id">
          <span className="cp-cat-dot" style={colorVar(l.color)} aria-hidden />
          <span className="bg-cat-name truncate">{l.label}</span>
        </span>
        <span className={`bg-cat-spent num money-val${l.variance < 0 ? ' neg' : ''}`}>
          {formatMoney(l.actual, { compact: phone })}
        </span>
        <span className="bg-cat-bar" aria-hidden>
          <span style={fillStyle} />
        </span>
        <span className="bg-cat-bgt num money-val">
          {formatMoney(l.budget, { compact: phone })}
        </span>
      </button>
    );
  };

  return (
    <div className="cp-shell">
      <h1 className="sr-only">Anggaran</h1>

      <section className="cp-center-pane">
        <header className="cp-pane-bar">
          <div className="cp-pane-left">
            <span className="cp-pane-title">Anggaran</span>
            <Segmented
              size="sm"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'monthly', label: 'Bulanan' },
                { value: 'goals', label: 'Target' },
              ]}
            />
          </div>
          <div className="cp-pane-right">
            {tab === 'monthly' && <MonthSwitcher compact value={month} onChange={setMonth} max={maxMonth} />}
            <Tooltip label={tab === 'monthly' ? 'Tambah anggaran' : 'Tambah target'}>
              <button
                type="button"
                className="cp-icon-btn"
                onClick={() => (tab === 'monthly' ? setEdit({}) : goalModal.openNew())}
                aria-label={tab === 'monthly' ? 'Tambah anggaran' : 'Tambah target'}
              >
                <Plus aria-hidden />
              </button>
            </Tooltip>
          </div>
        </header>

        <div className="cp-pane-body">
          {tab === 'monthly' ? (
            <>
              {lines.length === 0 ? (
                <EmptyState
                  icon={Target}
                  title="Belum ada anggaran"
                  text="Tetapkan batas pengeluaran per kategori atau cicilan hutang bulanan agar arus kas tetap terkendali."
                  action={
                    <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>
                      Tambah anggaran
                    </Button>
                  }
                />
              ) : (
                <>
                  {sum.activeCount > 0 && (
                    <div className="card bg-donut-card">
                      <div className="bg-donut-stat is-right">
                        <strong className={`bg-donut-num num${!isFuture && sum.remaining < 0 ? ' neg' : ''}`}>
                          <Money value={isFuture ? sum.totalBudget : sum.totalActual} />
                        </strong>
                        <span className="bg-donut-lbl">
                          {isFuture ? `rencana ${formatMonth(month, true)}` : `terpakai ${formatMonth(month, true)}`}
                        </span>
                      </div>

                      <div className="bg-donut-vis">
                        {donutSlices.length > 0 && !isFuture ? (
                          <Donut data={donutSlices} size={phone ? 80 : 96} thickness={13} />
                        ) : (
                          <Ring value={totalUsed} size={phone ? 80 : 96} stroke={11} color={ringColor} />
                        )}
                      </div>

                      <div className="bg-donut-stat">
                        <strong className="bg-donut-num num">
                          <Money value={sum.totalBudget} />
                        </strong>
                        <span className="bg-donut-lbl">total anggaran</span>
                      </div>
                    </div>
                  )}

                  {expLines.length > 0 && (
                    <section className="cp-flat-group">
                      <div className="bg-tbl-head">
                        <span>Pengeluaran</span>
                        <span className="bg-th-num">TERPAKAI</span>
                        <span className="bg-th-bar" aria-hidden />
                        <span className="bg-th-num">ANGGARAN</span>
                      </div>
                      <div className="bg-flat-rows">{expLines.map(renderFlatRow)}</div>
                    </section>
                  )}

                  {(debtLines.length > 0 || activePayableCount > 0) && (
                    <section className="cp-flat-group">
                      <div className="bg-tbl-head">
                        <span>Pembayaran hutang</span>
                        <span className="bg-th-num">{debtLines.length > 0 ? 'DIBAYAR' : ''}</span>
                        <span className="bg-th-bar" aria-hidden />
                        <span className="bg-th-num">{debtLines.length > 0 ? 'ANGGARAN' : ''}</span>
                      </div>
                      {debtLines.length === 0 ? (
                        <div className="bg-debt-prompt">
                          <Handshake aria-hidden />
                          <span className="grow muted">{activePayableCount} hutang aktif belum memiliki batas cicilan bulanan.</span>
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'debt' })}>
                            Atur batas
                          </Button>
                        </div>
                      ) : (
                        <>
                          {sum.specificExceedsAggregate && (
                            <div className="bg-note">
                              <Info size={14} aria-hidden />
                              <span>Jumlah batas per hutang melebihi batas keseluruhan. Ringkasan memakai batas keseluruhan.</span>
                            </div>
                          )}
                          <div className="bg-flat-rows">{debtLines.map(renderFlatRow)}</div>
                        </>
                      )}
                    </section>
                  )}
                </>
              )}

              {unbudgeted.length > 0 && (
                <section className="cp-flat-group">
                  <div className="bg-tbl-head">
                    <span>Tanpa anggaran</span>
                    <span className="bg-th-num">TERPAKAI</span>
                    <span className="bg-th-bar" aria-hidden />
                    <span className="bg-th-num" />
                  </div>
                  <div className="bg-flat-rows">
                    {unbudgeted.map((x) => (
                      <div key={x.a.id} className="bg-cat-row is-unb">
                        <span className="bg-cat-id">
                          <span className="cp-cat-dot" style={colorVar(x.a.color)} aria-hidden />
                          <span className="bg-cat-name truncate">{x.a.name}</span>
                        </span>
                        <span className="bg-cat-spent num money-val">{formatMoney(x.v, { compact: phone })}</span>
                        <span className="bg-th-bar" aria-hidden />
                        <button
                          type="button"
                          className="bg-unb-btn"
                          onClick={() => setEdit({ kind: 'expense', categoryId: x.a.id, amount: Math.ceil(x.v / 50000) * 50000 })}
                        >
                          + Anggarkan
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : goalList.length === 0 ? (
            <EmptyState
              icon={Flag}
              title="Belum ada target tabungan"
              text="Tetapkan tujuan seperti dana darurat atau liburan, lalu tautkan ke dompet tabungannya."
              action={
                <Button variant="primary" icon={Plus} onClick={goalModal.openNew}>
                  Tambah target
                </Button>
              }
            />
          ) : (
            <div className="goal-cards">
              {goalList.map((p) => (
                <div key={p.goal.id} className="card goal-card">
                  <GoalRow p={p} onClick={() => goalModal.openEdit(p.goal)} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <aside className="cp-detail-pane" ref={inspectorRef} aria-label="Rincian anggaran">
        <BudgetInspector
          line={tab === 'monthly' ? selectedLine : null}
          b={b}
          month={month}
          from={from}
          actualTo={actualTo}
          pace={pace}
          onEdit={openEditFor}
          onDelete={setRemoving}
          onOpenFull={(l) => setSheetKey(l.key)}
          onOpenTx={(t) => editTx(t)}
        />
      </aside>

      <BudgetBreakdownSheet
        line={sheetLine}
        b={b}
        month={month}
        from={from}
        actualTo={actualTo}
        isCurrent={isCur}
        pace={pace}
        onClose={() => setSheetKey(null)}
        onEdit={(l) => {
          setSheetKey(null);
          openEditFor(l);
        }}
        onDelete={setRemoving}
      />

      {edit && <BudgetModal initial={edit} onClose={() => setEdit(null)} month={month} />}
      {removing && (
        <BudgetDeleteModal
          line={removing}
          month={month}
          onClose={() => setRemoving(null)}
          onConfirm={(scope) => {
            removeBudget(removing, scope);
            setRemoving(null);
          }}
        />
      )}
      {goalModal.node}
    </div>
  );
}

function BudgetInspector({
  line,
  b,
  month,
  from,
  actualTo,
  pace,
  onEdit,
  onDelete,
  onOpenFull,
  onOpenTx,
}: {
  line: BudgetLine | null;
  b: Books;
  month: string;
  from: string;
  actualTo: string;
  pace: number;
  onEdit: (l: BudgetLine) => void;
  onDelete: (l: BudgetLine) => void;
  onOpenFull: (l: BudgetLine) => void;
  onOpenTx: (tx: Transaction) => void;
}) {
  const items = useMemo(() => (line ? budgetBreakdown(b, line, from, actualTo).slice(0, 8) : []), [b, line, from, actualTo]);
  const avg = useMemo(() => {
    if (!line) return { average: 0, activeMonths: 0 };
    return budgetThreeMonthAverage(
      b,
      line.kind === 'debt' ? { kind: 'debt', debtId: line.debtId } : { kind: 'expense', categoryId: line.categoryId },
      month,
    );
  }, [b, line, month]);

  if (!line) {
    return (
      <div className="md-insp-empty">
        <Target aria-hidden />
        <span>Pilih kategori anggaran untuk melihat rincian dan transaksinya.</span>
      </div>
    );
  }

  const st = budgetStatus(line.used, pace);
  const barColor = st === 'over' ? 'var(--neg)' : st === 'warn' ? 'var(--warn)' : 'var(--pos)';
  const txLink =
    line.kind === 'expense'
      ? `/transaksi?kategori=${line.categoryId}&bulan=${month}`
      : `/transaksi?jenis=debt_payment${line.debtId ? `&induk=${line.debtId}` : ''}&bulan=${month}`;

  return (
    <>
      <div className="md-insp-head">
        <span className="md-insp-kind">Kategori</span>
        <div className="md-insp-tools">
          <Button size="sm" variant="ghost" onClick={() => onEdit(line)}>
            Ubah batas
          </Button>
          <Menu
            items={[
              { label: 'Rincian lengkap', icon: Eye, onSelect: () => onOpenFull(line) },
              { label: 'Ubah batas', icon: Pencil, onSelect: () => onEdit(line) },
              { separator: true },
              { label: 'Hapus anggaran', icon: Trash2, danger: true, onSelect: () => onDelete(line) },
            ]}
            trigger={(p) => (
              <button type="button" className="cp-icon-btn" {...p} aria-label="Menu anggaran">
                <Ellipsis />
              </button>
            )}
          />
        </div>
      </div>

      <div className="md-insp-hero">
        <div className="bg-insp-headrow">
          <div className="bg-insp-name">
            <span className="cp-cat-dot" style={colorVar(line.color)} aria-hidden />
            <span className="md-insp-title truncate">{line.label}</span>
          </div>
          <div className="bg-insp-right">
            <span className="md-insp-sub">Terpakai {formatMonth(month, true)}</span>
            <strong className={`bg-insp-amt num${line.variance < 0 ? ' neg' : ''}`}>
              <Money value={line.actual} />
            </strong>
            <span className={`md-insp-sub${line.variance < 0 ? ' neg' : ''}`}>
              {line.variance >= 0 ? `${formatMoney(line.variance)} tersisa` : `Lebih ${formatMoney(Math.abs(line.variance))}`}
            </span>
          </div>
        </div>
        <div className="bg-insp-bar">
          <Progress value={line.used} thin color={barColor} marker={pace} label={`Realisasi ${line.label}`} />
        </div>
      </div>

      <div className="bg-insp-metrics">
        <div>
          <span className="md-insp-sub">Batas bulanan</span>
          <strong className="num money-val">{formatMoney(line.budget)}</strong>
        </div>
        <div>
          <span className="md-insp-sub">Terpakai</span>
          <strong className="num">{formatPercent(line.used, 0)}</strong>
        </div>
        {avg.activeMonths > 0 && (
          <div>
            <span className="md-insp-sub">Rata-rata {avg.activeMonths} bln</span>
            <strong className="num money-val">{formatMoney(avg.average)}</strong>
          </div>
        )}
      </div>

      <div className="md-insp-section">
        <div className="md-insp-sec-head">
          <span>{formatMonth(month)}</span>
          <Link to={txLink} className="cp-link">
            Semua <ChevronRight aria-hidden />
          </Link>
        </div>
        {items.length === 0 ? (
          <div className="bg-insp-none">Belum ada transaksi tercatat di periode ini.</div>
        ) : (
          <div className="bg-insp-txs">
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                className="bg-insp-tx"
                onClick={() => it.tx && onOpenTx(it.tx)}
                disabled={!it.tx}
              >
                <div className="grow truncate">
                  <div className="bg-insp-tx-t truncate">{it.title}</div>
                  <div className="md-insp-sub">{formatDate(it.date)}</div>
                </div>
                <strong className="num money-val">{formatMoney(it.amount)}</strong>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
