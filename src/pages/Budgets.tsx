import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Flag,
  Handshake,
  Info,
  Plus,
  Target,
} from '../lib/glyphs';
import { useBooks, useToday, useWindowClass } from '../hooks/useApp';
import { deleteBudget, useData } from '../store/data';
import { notify } from '../store/history';
import { activity, debtInfos } from '../accounting/reports';
import {
  budgetStatus,
  budgetSummary,
  budgetVsActual,
  type BudgetLine,
  type DebtBudgetLine,
  type ExpenseBudgetLine,
} from '../accounting/budgets';
import type { BudgetScope } from '../accounting/types';
import { addMonths, endOfMonth, formatDate, formatMoney, formatMonth, formatPercent, round2 } from '../lib/format';
import { parseBudgetRouteParams } from '../app/dashboardLinks';
import { Badge, Button, EmptyState, IconTile, Money, Progress } from '../components/ui/primitives';
import { Donut } from '../components/charts/Charts';
import { useGoalModal } from '../components/goals/GoalModal';
import { goalProgress } from '../accounting/goals';
import { BudgetBreakdownSheet } from '../components/budgets/BudgetBreakdownSheet';
import { BudgetDeleteModal, BudgetModal, type BudgetEditDraft } from '../components/budgets/BudgetModals';
import '../styles/pages/budgets.css';

const PLAN_AHEAD_MONTHS = 12;

export default function Budgets() {
  const b = useBooks();
  const today = useToday();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const currentMonth = today.slice(0, 7);
  const maxMonth = addMonths(`${currentMonth}-01`, PLAN_AHEAD_MONTHS).slice(0, 7);
  const initialRoute = parseBudgetRouteParams(params, hash, maxMonth);
  const [tab, setTab] = useState<'monthly' | 'goals'>(() => initialRoute.tab ?? 'monthly');
  const [sideTab, setSideTab] = useState<'summary' | 'breakdown' | 'status'>('summary');
  const [month, setMonth] = useState(() => initialRoute.month ?? currentMonth);
  const [edit, setEdit] = useState<BudgetEditDraft | null>(null);
  const [sheetKey, setSheetKey] = useState<string | null>(() => initialRoute.sheetKey ?? null);
  const [removing, setRemoving] = useState<BudgetLine | null>(null);
  const [expOpen, setExpOpen] = useState(true);
  const [debtOpen, setDebtOpen] = useState(true);
  const [showUnbudgeted, setShowUnbudgeted] = useState(false);
  const goals = useData((s) => s.data.goals);
  const goalModal = useGoalModal();
  const phone = useWindowClass() === 'compact';

  useEffect(() => {
    const parsed = parseBudgetRouteParams(params, hash, maxMonth);
    if (parsed.tab) setTab(parsed.tab);
    if (parsed.month) setMonth(parsed.month);
    if (parsed.sheetKey) setSheetKey(parsed.sheetKey);
    if (parsed.hasTransient) {
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete('bulan');
          next.delete('rinci');
          return next;
        },
        { replace: true },
      );
    }
  }, [params, hash, maxMonth, setParams]);

  const goalList = useMemo(() => goals.map((g) => goalProgress(b, g, today)), [b, goals, today]);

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
  const expSum = useMemo(() => budgetSummary(expLines), [expLines]);
  const debtSum = useMemo(() => budgetSummary(debtLines), [debtLines]);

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
      const when = scope === 'only' ? `untuk ${formatMonth(month)}` : `mulai ${formatMonth(month)}`;
      notify(`Anggaran ${l.label} ${when} dihapus`, hid, { tone: 'danger' });
    }
  };

  const shiftMonth = (delta: number) => {
    const next = addMonths(`${month}-01`, delta).slice(0, 7);
    if (next <= maxMonth) setMonth(next);
  };

  const renderBudgetRow = (l: BudgetLine) => {
    const st = budgetStatus(l.used, pace);
    const barColor = st === 'over' ? 'var(--neg)' : st === 'warn' ? 'var(--warn)' : 'var(--pos)';
    const paidInactive = l.kind === 'debt' && !l.activeInPeriod;
    const over = l.variance < -0.004;

    return (
      <div key={l.key} className={`bgt-row${paidInactive ? ' is-inactive' : ''}`}>
        <div className="bgt-row-main">
          <button type="button" className="bgt-row-cat" onClick={() => setSheetKey(l.key)}>
            <svg className="bgt-dot-svg" viewBox="0 0 8 8" aria-hidden>
              <circle cx="4" cy="4" r="4" fill={l.color} />
            </svg>
            <span className="bgt-row-name truncate">{l.label}</span>
          </button>

          <button
            type="button"
            className="bgt-amt-box num money-val"
            onClick={() => openEditFor(l)}
            aria-label={`Ubah anggaran ${l.label}`}
          >
            {formatMoney(l.budget, { compact: phone })}
          </button>

          <button type="button" className="bgt-act-cell num money-val" onClick={() => setSheetKey(l.key)}>
            {formatMoney(l.actual, { compact: phone })}
          </button>

          <button type="button" className="bgt-rem-wrap" onClick={() => setSheetKey(l.key)}>
            <span className={`bgt-rem-pill num money-val${over ? ' is-neg' : ' is-pos'}`}>
              {over ? `−${formatMoney(Math.abs(l.variance), { compact: phone })}` : formatMoney(l.variance, { compact: phone })}
            </span>
          </button>
        </div>

        <div className="bgt-row-prog">
          <Progress value={l.used} thin color={barColor} marker={isCur ? pace : undefined} label={`Realisasi ${l.label}`} />
        </div>
      </div>
    );
  };

  const remNeg = !isFuture && sum.remaining < -0.004;
  const totalUsed = sum.totalBudget > 0 ? sum.totalActual / sum.totalBudget : 0;

  return (
    <div className="bgt-page">
      <header className="bgt-header">
        <div className="bgt-header-left">
          <h1 className="page-title">{tab === 'monthly' ? formatMonth(month) : 'Target'}</h1>
          <nav className="mn-inline-tabs" role="tablist" aria-label="Bagian anggaran">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'monthly'}
              className={`mn-inline-tab${tab === 'monthly' ? ' active' : ''}`}
              onClick={() => setTab('monthly')}
            >
              Anggaran
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'goals'}
              className={`mn-inline-tab${tab === 'goals' ? ' active' : ''}`}
              onClick={() => setTab('goals')}
            >
              Target
            </button>
          </nav>
        </div>

        <div className="bgt-header-right">
          {tab === 'monthly' ? (
            <>
              <div className="bgt-month-arrows" role="group" aria-label="Pindah bulan">
                <button type="button" className="bgt-arrow-btn" onClick={() => shiftMonth(-1)} aria-label="Bulan sebelumnya">
                  <ChevronLeft aria-hidden />
                </button>
                <button
                  type="button"
                  className="bgt-arrow-btn"
                  onClick={() => shiftMonth(1)}
                  disabled={month >= maxMonth}
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight aria-hidden />
                </button>
              </div>
              <Button size="sm" onClick={() => setMonth(currentMonth)} disabled={isCur}>
                Bulan ini
              </Button>
              <span className="bgt-vsep" aria-hidden />
              <Button size="sm" variant="primary" icon={Plus} onClick={() => setEdit({})}>
                Tambah anggaran
              </Button>
            </>
          ) : (
            <Button size="sm" variant="primary" icon={Plus} onClick={goalModal.openNew}>
              Tambah target
            </Button>
          )}
        </div>
      </header>

      {tab === 'monthly' ? (
        <div className="bgt-grid">
          <div className="bgt-main">
            {lines.length === 0 ? (
              <div className="card">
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
              </div>
            ) : (
              <>
                <div className="bgt-sec-strip">
                  <span>Pengeluaran</span>
                  <span className="bgt-col-lbl">Anggaran</span>
                  <span className="bgt-col-lbl">Aktual</span>
                  <span className="bgt-col-lbl">Tersisa</span>
                </div>

                <section className="card bgt-group-card">
                  <button
                    type="button"
                    className="bgt-group-head"
                    aria-expanded={expOpen}
                    onClick={() => setExpOpen((v) => !v)}
                  >
                    <span className="bgt-gh-left">
                      <ChevronDown className="bgt-chev" aria-hidden />
                      <span>Pengeluaran bulanan</span>
                    </span>
                    <strong className="bgt-gh-num num money-val">{formatMoney(expSum.totalBudget, { compact: phone })}</strong>
                    <strong className="bgt-gh-num num money-val">{formatMoney(expSum.totalActual, { compact: phone })}</strong>
                    <strong className={`bgt-gh-num num money-val${expSum.remaining < -0.004 ? ' neg' : ' pos'}`}>
                      {expSum.remaining < -0.004
                        ? `−${formatMoney(Math.abs(expSum.remaining), { compact: phone })}`
                        : formatMoney(expSum.remaining, { compact: phone })}
                    </strong>
                  </button>

                  {expOpen && (
                    <div className="bgt-group-body">
                      {expLines.map(renderBudgetRow)}

                      {unbudgeted.length > 0 && (
                        <>
                          <button
                            type="button"
                            className="bgt-unb-toggle"
                            aria-expanded={showUnbudgeted}
                            onClick={() => setShowUnbudgeted((v) => !v)}
                          >
                            {showUnbudgeted ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                            <span>
                              {showUnbudgeted
                                ? `Sembunyikan ${unbudgeted.length} kategori tanpa anggaran`
                                : `Tampilkan ${unbudgeted.length} kategori tanpa anggaran`}
                            </span>
                          </button>

                          {showUnbudgeted && (
                            <div className="bgt-unb-list">
                              {unbudgeted.map((x) => (
                                <div key={x.a.id} className="bgt-unb-row">
                                  <span className="bgt-row-cat">
                                    <svg className="bgt-dot-svg" viewBox="0 0 8 8" aria-hidden>
                                      <circle cx="4" cy="4" r="4" fill={x.a.color} />
                                    </svg>
                                    <span className="bgt-row-name truncate">{x.a.name}</span>
                                  </span>
                                  <button
                                    type="button"
                                    className="bgt-amt-box is-add"
                                    onClick={() =>
                                      setEdit({
                                        kind: 'expense',
                                        categoryId: x.a.id,
                                        amount: Math.max(50000, Math.ceil(x.v / 50000) * 50000),
                                      })
                                    }
                                  >
                                    + Anggarkan
                                  </button>
                                  <span className="bgt-act-cell num money-val">{formatMoney(x.v, { compact: phone })}</span>
                                  <span className="bgt-rem-wrap">
                                    <span className="muted num fs-xs">—</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </section>

                <div className="card bgt-total-bar">
                  <strong>Total Pengeluaran</strong>
                  <strong className="bgt-gh-num num money-val">{formatMoney(expSum.totalBudget, { compact: phone })}</strong>
                  <strong className="bgt-gh-num num money-val">{formatMoney(expSum.totalActual, { compact: phone })}</strong>
                  <strong className={`bgt-gh-num num money-val${expSum.remaining < -0.004 ? ' neg' : ' pos'}`}>
                    {expSum.remaining < -0.004
                      ? `−${formatMoney(Math.abs(expSum.remaining), { compact: phone })}`
                      : formatMoney(expSum.remaining, { compact: phone })}
                  </strong>
                </div>

                {(debtLines.length > 0 || activePayableCount > 0) && (
                  <>
                    <div className="bgt-sec-strip">
                      <span>Pembayaran hutang</span>
                      <span className="bgt-col-lbl">Anggaran</span>
                      <span className="bgt-col-lbl">Dibayar</span>
                      <span className="bgt-col-lbl">Tersisa</span>
                    </div>

                    <section className="card bgt-group-card">
                      {debtLines.length === 0 ? (
                        <div className="bgt-debt-prompt">
                          <Handshake aria-hidden />
                          <span className="grow muted">
                            {activePayableCount} hutang aktif belum memiliki batas cicilan bulanan.
                          </span>
                          <Button size="sm" onClick={() => setEdit({ kind: 'debt' })}>
                            Atur batas
                          </Button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="bgt-group-head"
                            aria-expanded={debtOpen}
                            onClick={() => setDebtOpen((v) => !v)}
                          >
                            <span className="bgt-gh-left">
                              <ChevronDown className="bgt-chev" aria-hidden />
                              <span>Cicilan hutang</span>
                            </span>
                            <strong className="bgt-gh-num num money-val">{formatMoney(debtSum.totalBudget, { compact: phone })}</strong>
                            <strong className="bgt-gh-num num money-val">{formatMoney(debtSum.totalActual, { compact: phone })}</strong>
                            <strong className={`bgt-gh-num num money-val${debtSum.remaining < -0.004 ? ' neg' : ' pos'}`}>
                              {debtSum.remaining < -0.004
                                ? `−${formatMoney(Math.abs(debtSum.remaining), { compact: phone })}`
                                : formatMoney(debtSum.remaining, { compact: phone })}
                            </strong>
                          </button>
                          {debtOpen && (
                            <div className="bgt-group-body">
                              {sum.specificExceedsAggregate && (
                                <div className="bgt-note">
                                  <Info size={14} aria-hidden />
                                  <span>Jumlah batas per hutang melebihi batas keseluruhan. Ringkasan memakai batas keseluruhan.</span>
                                </div>
                              )}
                              {debtLines.map(renderBudgetRow)}
                            </div>
                          )}
                        </>
                      )}
                    </section>
                  </>
                )}
              </>
            )}
          </div>

          <aside className="card bgt-side" aria-label="Ringkasan anggaran">
            <div className={`bgt-left-box${remNeg ? ' is-neg' : ''}`}>
              <strong className="bgt-left-val num">
                {remNeg ? (
                  <>
                    −<Money value={Math.abs(sum.remaining)} />
                  </>
                ) : (
                  <Money value={isFuture ? sum.totalBudget : sum.remaining} />
                )}
              </strong>
              <span className="bgt-left-lbl">
                {isFuture ? 'Total rencana anggaran' : remNeg ? 'Melebihi anggaran bulan ini' : 'Sisa anggaran bulan ini'}
              </span>
            </div>

            <div className="bgt-side-tabs" role="tablist" aria-label="Tampilan ringkasan anggaran">
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'summary'}
                className={`bgt-side-tab${sideTab === 'summary' ? ' active' : ''}`}
                onClick={() => setSideTab('summary')}
              >
                Ringkasan
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'breakdown'}
                className={`bgt-side-tab${sideTab === 'breakdown' ? ' active' : ''}`}
                onClick={() => setSideTab('breakdown')}
              >
                Komposisi
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'status'}
                className={`bgt-side-tab${sideTab === 'status' ? ' active' : ''}`}
                onClick={() => setSideTab('status')}
              >
                Progres
              </button>
            </div>

            <div className="bgt-side-body">
              {lines.length === 0 ? (
                <p className="bgt-side-empty">Tambahkan anggaran pengeluaran agar ringkasan bulanan tampil di sini.</p>
              ) : sideTab === 'summary' ? (
                <>
                  <div className="bgt-side-kpis">
                    <div className="bgt-side-kv">
                      <span>Total anggaran</span>
                      <strong className="num money-val">{formatMoney(sum.totalBudget)}</strong>
                    </div>
                    <div className="bgt-side-kv">
                      <span>Sudah terpakai</span>
                      <strong className="num money-val">{formatMoney(sum.totalActual)}</strong>
                    </div>
                    <div className="bgt-side-kv">
                      <span>Realisasi</span>
                      <strong className={`num${totalUsed > 1 ? ' neg' : ''}`}>{formatPercent(totalUsed, 0)}</strong>
                    </div>
                  </div>
                  <div className="bgt-side-sep" />
                  <div className="bgt-side-list">
                    {lines.slice(0, 4).map((l) => {
                      const over = l.variance < -0.004;
                      return (
                        <button key={l.key} type="button" className="bgt-side-item" onClick={() => setSheetKey(l.key)}>
                          <div className="bgt-si-row">
                            <span className="bgt-si-name truncate">{l.label}</span>
                            <span className="bgt-si-cap num money-val">Anggaran {formatMoney(l.budget, { compact: true })}</span>
                          </div>
                          <Progress value={l.used} thin color={over ? 'var(--neg)' : 'var(--pos)'} marker={isCur ? pace : undefined} />
                          <div className="bgt-si-row">
                            <span className="bgt-si-spent num money-val">{formatMoney(l.actual, { compact: true })} terpakai</span>
                            <span className={`bgt-si-rem num money-val${over ? ' neg' : ' pos'}`}>
                              {over ? `−${formatMoney(Math.abs(l.variance), { compact: true })}` : formatMoney(l.variance, { compact: true })} tersisa
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : sideTab === 'breakdown' ? (
                <div className="bgt-side-donut">
                  {donutSlices.length > 0 ? (
                    <>
                      <Donut data={donutSlices} size={140} thickness={18} />
                      <div className="bgt-side-legend">
                        {donutSlices.slice(0, 6).map((s) => (
                          <div key={s.id} className="bgt-side-kv">
                            <span className="bgt-leg-lbl">
                              <svg className="bgt-dot-svg" viewBox="0 0 8 8" aria-hidden>
                                <circle cx="4" cy="4" r="4" fill={s.color} />
                              </svg>
                              <span className="truncate">{s.name}</span>
                            </span>
                            <strong className="num money-val">{formatMoney(s.value, { compact: true })}</strong>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="bgt-side-empty">Belum ada realisasi pengeluaran pada bulan ini.</p>
                  )}
                </div>
              ) : (
                <div className="bgt-side-kpis">
                  <div className="bgt-side-kv">
                    <span>Melebihi batas</span>
                    <strong className={`num${sum.overCount > 0 ? ' neg' : ''}`}>{sum.overCount} kategori</strong>
                  </div>
                  <div className="bgt-side-kv">
                    <span>Hampir penuh</span>
                    <strong className="num">
                      {lines.filter((l) => budgetStatus(l.used, pace) === 'warn').length} kategori
                    </strong>
                  </div>
                  <div className="bgt-side-kv">
                    <span>Sesuai rencana</span>
                    <strong className="num pos">
                      {lines.filter((l) => budgetStatus(l.used, pace) === 'safe').length} kategori
                    </strong>
                  </div>
                  <div className="bgt-side-sep" />
                  <div className="bgt-side-kv">
                    <span>Laju bulan berjalan</span>
                    <strong className="num">{formatPercent(pace, 0)}</strong>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      ) : goalList.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Flag}
            title="Belum ada target tabungan"
            text="Tetapkan tujuan seperti dana darurat atau liburan, lalu tautkan ke akun tabungannya."
            action={
              <Button variant="primary" icon={Plus} onClick={goalModal.openNew}>
                Tambah target
              </Button>
            }
          />
        </div>
      ) : (
        <div className="bgt-goals-grid">
          {goalList.map((p) => {
            const barColor = p.status === 'done' ? 'var(--pos)' : p.status === 'behind' ? 'var(--accent)' : 'var(--teal)';
            const statusText = p.status === 'done' ? 'Tercapai' : p.status === 'behind' ? 'Perlu ditambah' : 'Sesuai rencana';
            const statusTone = p.status === 'done' ? 'pos' : p.status === 'behind' ? 'warn' : 'info';
            return (
              <button
                key={p.goal.id}
                type="button"
                className="card bgt-goal-card"
                onClick={() => goalModal.openEdit(p.goal)}
              >
                <div className="bgt-goal-top">
                  <IconTile icon={p.goal.icon} color={p.goal.color} solid size="md" />
                  <Badge tone={statusTone}>{statusText}</Badge>
                </div>
                <div className="bgt-goal-kicker truncate">{p.goal.name}</div>
                <div className="bgt-goal-val num money-val">{formatMoney(p.current)}</div>
                <div className="bgt-goal-sub num">
                  <span>
                    Target <strong className="money-val">{formatMoney(p.goal.target)}</strong>
                  </span>
                  <strong>{formatPercent(p.pct, 0)}</strong>
                </div>
                <Progress value={p.pct} color={barColor} label={`Progres ${p.goal.name}`} />
                <div className="bgt-goal-foot">
                  <span>{p.goal.targetDate ? `Tenggat ${formatDate(p.goal.targetDate)}` : 'Tanpa tenggat'}</span>
                  {p.remaining > 0.5 && (
                    <span className="num money-val">Kurang {formatMoney(p.remaining, { compact: true })}</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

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
