import { useMemo, useState, type CSSProperties } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleCheck, PartyPopper, Sparkles } from '../../lib/glyphs';
import { bal, balancesAt, budgetSummary, budgetVsActual, categoryBreakdown, periodFlow } from '../../accounting/reports';
import {
  addDays,
  addMonths,
  daysBetween,
  endOfMonth,
  formatDate,
  formatMoney,
  formatMonth,
  formatPercent,
  isZero,
  round2,
  startOfMonth,
} from '../../lib/format';
import { monthMatrix, weekDays } from '../../lib/week';
import { toast, usePrefs } from '../../store/ui';
import { Modal } from '../ui/Modal';
import { Button, Progress } from '../ui/primitives';
import { WCard, shortMoney, useDash, type WidgetProps } from './common';

const TOTAL_STEPS = 6;

function ReviewModal({
  open,
  onClose,
  viewMonth,
}: {
  open: boolean;
  onClose: () => void;
  viewMonth: string;
}) {
  const { b, today, series, pos, prevPos, compact } = useDash();
  const [step, setStep] = useState(0);
  const setPrefs = usePrefs((s) => s.set);

  const mFrom = `${viewMonth}-01`;
  const mTo = endOfMonth(mFrom);
  const mAsOf = mTo > today ? today : mTo;
  const flow = useMemo(() => periodFlow(b, mFrom, mAsOf), [b, mFrom, mAsOf]);
  const budgetLines = useMemo(
    () => budgetVsActual(b, mFrom, mTo, mAsOf).filter((l) => l.kind === 'expense' || l.activeInPeriod),
    [b, mFrom, mTo, mAsOf],
  );
  const bSum = useMemo(() => budgetSummary(budgetLines), [budgetLines]);
  const topExpense = useMemo(() => categoryBreakdown(b, mFrom, mAsOf, 'expense'), [b, mFrom, mAsOf]);
  const trend4 = useMemo(() => series.slice(-4), [series]);
  const assetGroups = useMemo(() => {
    const map = balancesAt(b, mAsOf);
    let cash = 0;
    let invest = 0;
    let fixed = 0;
    let other = 0;
    for (const a of b.accounts) {
      if (a.type !== 'asset') continue;
      const v = a.subtype === 'accum_depreciation' ? -bal(a, map) : bal(a, map);
      if (isZero(v)) continue;
      if (b.cashIds.has(a.id)) cash += v;
      else if (a.subtype === 'investment') invest += v;
      else if (a.subtype === 'fixed_asset' || a.subtype === 'accum_depreciation') fixed += v;
      else other += v;
    }
    return [
      { label: 'Kas & Bank', value: round2(cash), color: 'var(--teal)' },
      { label: 'Investasi', value: round2(invest), color: 'var(--pos)' },
      { label: 'Aset Tetap', value: round2(fixed), color: 'var(--accent)' },
      { label: 'Piutang & Lainnya', value: round2(other), color: 'var(--warn)' },
    ].filter((g) => !isZero(g.value));
  }, [b, mAsOf]);

  const monthTitle = formatMonth(viewMonth);
  const netSaved = round2(flow.income - flow.expense);
  const savingsRate = flow.income > 0 ? netSaved / flow.income : null;
  const flowMax = Math.max(flow.income, flow.expense, Math.abs(netSaved), 1);
  const nwDiff = round2(pos.netWorth - prevPos.netWorth);
  const trendMax = Math.max(1, ...trend4.map((m) => Math.max(m.income, m.expense)));

  const handleClose = () => {
    setStep(0);
    onClose();
  };

  const finishReview = () => {
    setPrefs({ lastReviewDate: today });
    toast(`Ulasan ${monthTitle} selesai`, { tone: 'success' });
    setStep(0);
    onClose();
  };

  const barCut = (val: number, max: number): CSSProperties => ({
    '--cut': `${Math.max(0, 100 - Math.min(1, Math.max(0, val) / max) * 100)}%`,
  } as CSSProperties);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="md"
      title={`Ulasan ${monthTitle}`}
      subtitle={`Langkah ${step + 1} dari ${TOTAL_STEPS}`}
      className="rv-modal"
      footer={
        <>
          {step > 0 ? (
            <Button onClick={() => setStep((s) => Math.max(0, s - 1))}>Kembali</Button>
          ) : (
            <Button variant="ghost" onClick={handleClose}>Tutup</Button>
          )}
          <span className="spacer" />
          {step < TOTAL_STEPS - 1 ? (
            <Button variant="primary" onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}>
              Lanjut
            </Button>
          ) : (
            <Button variant="primary" onClick={finishReview}>
              Selesai
            </Button>
          )}
        </>
      }
    >
      <div className="rv-wrap">
        <div className="rv-stepper" aria-hidden>
          {Array.from({ length: TOTAL_STEPS }, (_, i) => (
            <span key={i} className={`rv-step-bar${i <= step ? ' is-on' : ''}`} />
          ))}
        </div>

        {step === 0 && (
          <section className="rv-pane" aria-label="Arus kas periode ini">
            <h3 className="rv-heading">Arus kas {monthTitle}</h3>
            <p className="rv-lead">
              {netSaved >= 0
                ? `Anda menyisihkan ${formatMoney(netSaved)} sejauh ini pada ${monthTitle}.`
                : `Pengeluaran melampaui pemasukan sebesar ${formatMoney(Math.abs(netSaved))} pada ${monthTitle}.`}
            </p>
            <div className="rv-bars">
              <div className="rv-bar-item">
                <div className="rv-bar-top">
                  <span>Pemasukan</span>
                  <strong className="num money-val pos">{formatMoney(flow.income)}</strong>
                </div>
                <div className="rv-bar-track">
                  <span className="rv-bar-fill is-inc" style={barCut(flow.income, flowMax)} />
                </div>
              </div>
              <div className="rv-bar-item">
                <div className="rv-bar-top">
                  <span>Pengeluaran</span>
                  <strong className="num money-val">{formatMoney(flow.expense)}</strong>
                </div>
                <div className="rv-bar-track">
                  <span className="rv-bar-fill is-exp" style={barCut(flow.expense, flowMax)} />
                </div>
              </div>
              <div className="rv-bar-item">
                <div className="rv-bar-top">
                  <span>Tabungan bersih</span>
                  <strong className={`num money-val ${netSaved >= 0 ? 'pos' : 'neg'}`}>
                    {formatMoney(netSaved, { sign: 'always' })}
                  </strong>
                </div>
                <div className="rv-bar-track">
                  <span className={`rv-bar-fill ${netSaved >= 0 ? 'is-sav' : 'is-exp'}`} style={barCut(Math.abs(netSaved), flowMax)} />
                </div>
              </div>
            </div>
            {savingsRate !== null && (
              <div className="rv-pill-row">
                <span className={`badge ${savingsRate >= 0.2 ? 'badge-pos' : savingsRate < 0 ? 'badge-neg' : 'badge-info'}`}>
                  Tingkat tabungan {formatPercent(savingsRate)}
                </span>
              </div>
            )}
          </section>
        )}

        {step === 1 && (
          <section className="rv-pane" aria-label="Ringkasan anggaran">
            <h3 className="rv-heading">Ringkasan anggaran</h3>
            {bSum.totalBudget > 0 ? (
              <>
                <p className="rv-lead">
                  Terpakai <strong className="money-val">{formatMoney(bSum.totalActual)}</strong> dari{' '}
                  <strong className="money-val">{formatMoney(bSum.totalBudget)}</strong>{' '}
                  ({formatPercent(bSum.totalActual / bSum.totalBudget, 0)}).
                </p>
                <ul className="rv-list" role="list">
                  {budgetLines.slice(0, 4).map((bl) => {
                    const over = bl.actual > bl.budget;
                    return (
                      <li key={bl.key} className="rv-budget-item">
                        <div className="rv-bar-top">
                          <span className="truncate">{bl.label}</span>
                          <span className={`num money-val ${over ? 'neg' : 'muted'}`}>
                            {shortMoney(bl.actual, compact)} / {shortMoney(bl.budget, compact)}
                          </span>
                        </div>
                        <Progress
                          value={bl.used}
                          thin
                          color={over ? 'var(--neg)' : bl.used > 0.85 ? 'var(--warn)' : 'var(--pos)'}
                          label={`Anggaran ${bl.label}`}
                        />
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="rv-lead">Belum ada batas anggaran aktif pada {monthTitle}. Anda dapat menambahkannya di menu Anggaran.</p>
            )}
          </section>
        )}

        {step === 2 && (
          <section className="rv-pane" aria-label="Kategori pengeluaran terbesar">
            <h3 className="rv-heading">Pengeluaran terbesar</h3>
            {topExpense.list.length > 0 ? (
              <ul className="rv-list" role="list">
                {topExpense.list.slice(0, 5).map((c) => {
                  const dotSt: CSSProperties = { '--c': c.account.color } as CSSProperties;
                  return (
                    <li key={c.account.id} className="rv-cat-row">
                      <span className="mn-tx-cat-dot" style={dotSt} aria-hidden />
                      <span className="grow truncate">{c.account.name}</span>
                      <span className="muted num fs-xs">{formatPercent(c.share, 0)}</span>
                      <strong className="num money-val">{formatMoney(c.value)}</strong>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rv-lead">Belum ada pengeluaran tercatat pada {monthTitle}.</p>
            )}
          </section>
        )}

        {step === 3 && (
          <section className="rv-pane" aria-label="Tren empat bulan terakhir">
            <h3 className="rv-heading">Tren 4 bulan terakhir</h3>
            <p className="rv-lead">Perbandingan pemasukan dan pengeluaran bulanan hingga {monthTitle}.</p>
            <ul className="rv-trend-list" role="list">
              {trend4.map((m) => (
                <li key={m.month} className="rv-trend-row">
                  <div className="rv-bar-top">
                    <strong>{formatMonth(m.month, true)}</strong>
                    <span className={`num money-val ${m.net >= 0 ? 'pos' : 'neg'}`}>
                      {shortMoney(m.net, compact, { sign: 'always' })}
                    </span>
                  </div>
                  <div className="rv-dual-bars">
                    <div className="rv-bar-track is-slim">
                      <span className="rv-bar-fill is-inc" style={barCut(m.income, trendMax)} />
                    </div>
                    <div className="rv-bar-track is-slim">
                      <span className="rv-bar-fill is-exp" style={barCut(m.expense, trendMax)} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {step === 4 && (
          <section className="rv-pane" aria-label="Kekayaan bersih dan aset">
            <h3 className="rv-heading">Kekayaan bersih &amp; aset</h3>
            <div className="rv-nw-box">
              <span className="muted fs-xs">Kekayaan bersih per {formatDate(mAsOf)}</span>
              <strong className="rv-nw-val num money-val">{formatMoney(pos.netWorth)}</strong>
              {!isZero(nwDiff) && (
                <span className={`fs-xs num ${nwDiff > 0 ? 'pos' : 'neg'}`}>
                  {nwDiff > 0 ? '↑' : '↓'} {formatMoney(Math.abs(nwDiff))} dibanding bulan lalu
                </span>
              )}
            </div>
            <ul className="rv-list" role="list">
              {assetGroups.map((g) => {
                const dotSt: CSSProperties = { '--c': g.color } as CSSProperties;
                return (
                  <li key={g.label} className="rv-cat-row">
                    <span className="mn-tx-cat-dot" style={dotSt} aria-hidden />
                    <span className="grow">{g.label}</span>
                    <strong className="num money-val">{formatMoney(g.value)}</strong>
                  </li>
                );
              })}
              {pos.liabilities > 0.004 && (
                <li className="rv-cat-row">
                  <span className="mn-tx-cat-dot rv-dot-neg" aria-hidden />
                  <span className="grow">Total liabilitas</span>
                  <strong className="num money-val neg">−{formatMoney(pos.liabilities)}</strong>
                </li>
              )}
            </ul>
          </section>
        )}

        {step === 5 && (
          <section className="rv-pane rv-done" aria-label="Selesai diulas">
            <span className="rv-done-ico" aria-hidden>
              <PartyPopper />
            </span>
            <h3 className="rv-heading">Semua sudah terpantau!</h3>
            <p className="rv-lead">
              Ulasan {monthTitle} selesai. Progres kalender Anda telah diperbarui hingga {formatDate(today)}.
            </p>
            <div className="rv-done-stats">
              <div>
                <span>Arus bersih</span>
                <strong className={`num money-val ${netSaved >= 0 ? 'pos' : 'neg'}`}>
                  {shortMoney(netSaved, compact, { sign: 'always' })}
                </strong>
              </div>
              <div>
                <span>Kekayaan bersih</span>
                <strong className="num money-val">{shortMoney(pos.netWorth, compact)}</strong>
              </div>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}

export function ReviewWidget(_props: WidgetProps) {
  const { b, today, month, compact, compactWidth } = useDash();
  const weekStart = usePrefs((s) => s.weekStart);
  const lastReviewDate = usePrefs((s) => s.lastReviewDate);
  const [modalOpen, setModalOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(month);

  const curMonth = today.slice(0, 7);
  const activeMonth = calMonth > curMonth ? curMonth : calMonth;
  const calFrom = `${activeMonth}-01`;
  const cells = useMemo(() => monthMatrix(calFrom, weekStart), [calFrom, weekStart]);
  const rows = cells.slice(35).some((d) => d.startsWith(activeMonth)) ? 6 : 5;
  const weekLabels = useMemo(() => weekDays(weekStart, 'short'), [weekStart]);

  const weekFrom = addDays(today, -6);
  const weekFlow = useMemo(() => periodFlow(b, weekFrom, today), [b, weekFrom, today]);
  const monthLabel = formatMonth(activeMonth);
  const monthOnly = monthLabel.replace(/ \d{4}$/, '');

  const isUpToDate = Boolean(lastReviewDate && lastReviewDate >= today);
  const reviewedUntil =
    lastReviewDate && lastReviewDate >= calFrom
      ? lastReviewDate > today
        ? today
        : lastReviewDate
      : '';
  const pendingStart = reviewedUntil ? addDays(reviewedUntil, 1) : calFrom;
  const pendingEnd = activeMonth === curMonth ? today : endOfMonth(calFrom);
  const pendingDays =
    activeMonth > curMonth
      ? 0
      : pendingStart > pendingEnd
        ? 0
        : Math.max(0, daysBetween(pendingStart, pendingEnd) + 1);

  const shiftCal = (delta: number) => {
    const next = startOfMonth(addMonths(calFrom, delta)).slice(0, 7);
    if (next <= curMonth) setCalMonth(next);
  };

  if (!compactWidth) {
    const sameMonth = weekFrom.slice(0, 7) === today.slice(0, 7);
    const rangeLabel = sameMonth
      ? `${Number(weekFrom.slice(8))}–${formatDate(today).replace(/ \d{4}$/, '')}`
      : `${formatDate(weekFrom).replace(/ \d{4}$/, '')}–${formatDate(today).replace(/ \d{4}$/, '')}`;
    return (
      <>
        <WCard className="mn-recap-card">
          <button type="button" className="mn-recap-btn" onClick={() => setModalOpen(true)}>
            <div className="mn-recap-head">
              <span className="mn-recap-title-row">
                <Sparkles className="mn-recap-spark" aria-hidden />
                <strong className="mn-recap-title">Ringkasan mingguan</strong>
                <span className="mn-recap-date">{rangeLabel}</span>
              </span>
              {isUpToDate && (
                <span className="mn-recap-done" aria-label="Sudah diulas">
                  <CircleCheck aria-hidden /> Mutakhir
                </span>
              )}
            </div>
            <div className="mn-recap-body">
              <span className="mn-recap-sub">
                Pengeluaran 7 hari terakhir <strong className="num money-val">{shortMoney(weekFlow.expense, compact)}</strong>
                {' · '}lihat perubahan kekayaan bersih dan arus kas bulan ini.
              </span>
              <ChevronRight className="mn-row-chev" aria-hidden />
            </div>
          </button>
        </WCard>
        <ReviewModal open={modalOpen} onClose={() => setModalOpen(false)} viewMonth={month} />
      </>
    );
  }

  if (isUpToDate && activeMonth === curMonth) {
    return (
      <>
        <WCard className="mn-prog-collapsed">
          <button type="button" className="mn-prog-done-btn" onClick={() => setModalOpen(true)}>
            <span className="mn-prog-done-copy">
              <strong className="mn-prog-title">Ulasan {monthOnly}</strong>
              <span className="mn-prog-sub">Kerja bagus! Keuangan Anda bulan ini sudah terpantau.</span>
            </span>
            <ChevronRight className="mn-row-chev" aria-hidden />
          </button>
        </WCard>
        <ReviewModal open={modalOpen} onClose={() => setModalOpen(false)} viewMonth={activeMonth} />
      </>
    );
  }

  return (
    <>
      <WCard className="mn-prog-card">
        <div className="mn-cal-head">
          <button type="button" className="mn-cal-nav" onClick={() => shiftCal(-1)} aria-label="Bulan sebelumnya">
            <ChevronLeft aria-hidden />
          </button>
          <strong className="mn-cal-month">{monthLabel}</strong>
          <button
            type="button"
            className="mn-cal-nav"
            onClick={() => shiftCal(1)}
            disabled={activeMonth >= curMonth}
            aria-label="Bulan berikutnya"
          >
            <ChevronRight aria-hidden />
          </button>
        </div>

        <div className="mn-cal-week" aria-hidden>
          {weekLabels.map((w) => (
            <span key={w.label}>{w.label.toUpperCase()}</span>
          ))}
        </div>

        <div className="mn-cal-grid" role="group" aria-label={`Kalender progres ${monthLabel}`}>
          {cells.slice(0, rows * 7).map((d, idx) => {
            if (!d.startsWith(activeMonth)) return <span key={d} className="mn-cal-cell is-out" aria-hidden />;
            const isReviewed = Boolean(reviewedUntil && d <= reviewedUntil);
            const isPending = !isReviewed && d <= pendingEnd;
            const isTodayCell = d === today;
            const isReviewedEnd = isReviewed && d === reviewedUntil;
            const colIdx = idx % 7;
            const isRangeStart =
              (isReviewed && (d === calFrom || colIdx === 0)) ||
              (isPending && (d === pendingStart || colIdx === 0));
            const isRangeEnd =
              (isReviewed && (d === reviewedUntil || colIdx === 6)) ||
              (isPending && (d === pendingEnd || colIdx === 6));
            const cls = [
              'mn-cal-cell',
              isReviewed ? 'is-reviewed' : '',
              isReviewedEnd ? 'is-reviewed-end' : '',
              isPending ? 'is-pending' : '',
              isTodayCell ? 'is-today' : '',
              isRangeStart ? 'is-r-start' : '',
              isRangeEnd ? 'is-r-end' : '',
              d > pendingEnd ? 'is-future' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <span key={d} className={cls} aria-label={`${formatDate(d, 'full')}${isReviewed ? ', sudah ditinjau' : isPending ? ', siap ditinjau' : ''}`}>
                <span className="mn-cal-num">{isReviewedEnd ? <Check aria-hidden /> : Number(d.slice(8))}</span>
              </span>
            );
          })}
        </div>

        <div className="mn-prog-foot">
          <div className="mn-prog-meta">
            <strong className="mn-prog-title">Ulasan {monthOnly}</strong>
            <span className="mn-prog-sub">
              {pendingDays > 0
                ? `Lihat progres keuangan bulan ${monthOnly} (${pendingDays} hari belum diulas)`
                : `Semua hari pada bulan ${monthOnly} sudah diulas`}
            </span>
          </div>
          <Button variant="primary" className="mn-prog-cta" onClick={() => setModalOpen(true)}>
            Buka ulasan
          </Button>
        </div>
      </WCard>
      <ReviewModal open={modalOpen} onClose={() => setModalOpen(false)} viewMonth={activeMonth} />
    </>
  );
}
