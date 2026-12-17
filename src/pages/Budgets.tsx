import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Eye,
  EyeOff,
  Info,
  RotateCcw,
  Settings,
  Target,
} from '../lib/glyphs';
import { useBooks, useToday, useWindowClass } from '../hooks/useApp';
import {
  consumerMonthlyBudget,
  type ConsumerBudgetGroupSection,
  type ConsumerBudgetRow,
} from '../accounting/consumer';
import { budgetStatus } from '../accounting/budgets';
import { addMonths, endOfMonth, formatMoney, formatMonth, MONTHS_SHORT } from '../lib/format';
import { parseBudgetRouteParams } from '../app/dashboardLinks';
import { Button, IconTile, Progress } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { useTopbar } from '../components/layout/TopbarContext';
import { EditBudgetSheet, type EditBudgetContext } from '../components/budgets/EditBudgetSheet';
import '../styles/pages/budgets.css';

const PLAN_AHEAD_MONTHS = 12;

export default function Budgets() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const phone = useWindowClass() === 'compact';

  const currentMonth = today.slice(0, 7);
  const maxMonth = addMonths(`${currentMonth}-01`, PLAN_AHEAD_MONTHS).slice(0, 7);
  const initialRoute = parseBudgetRouteParams(params, hash, maxMonth);

  // Alihkan /anggaran#target ke halaman khusus Target (/target)
  useEffect(() => {
    if (hash === '#target') {
      nav('/target', { replace: true });
    }
  }, [hash, nav]);

  const [month, setMonth] = useState(() => initialRoute.month ?? currentMonth);
  const [showRibbon, setShowRibbon] = useState(true);
  const [showFormulaInfo, setShowFormulaInfo] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [summaryMode, setSummaryMode] = useState<'overview' | 'groups'>('overview');
  const [pillMode, setPillMode] = useState<'remaining' | 'actual'>('remaining');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showUnbudgeted, setShowUnbudgeted] = useState<Record<string, boolean>>({});
  const [editCtx, setEditCtx] = useState<EditBudgetContext | null>(null);

  useEffect(() => {
    const parsed = parseBudgetRouteParams(params, hash, maxMonth);
    if (parsed.month) setMonth(parsed.month);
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

  const model = useMemo(() => consumerMonthlyBudget(b.data, month), [b.data, month]);

  const isCur = month === currentMonth;
  const isFuture = month > currentMonth;
  const totalDays = Number(endOfMonth(`${month}-01`).slice(8));
  const elapsed = isCur ? Number(today.slice(8)) : isFuture ? 0 : totalDays;
  const pace = elapsed / totalDays;

  const ribbonMonths = useMemo(() => {
    const out: { ym: string; short: string; year: string }[] = [];
    for (let offset = -2; offset <= 2; offset++) {
      const ym = addMonths(`${month}-01`, offset).slice(0, 7);
      if (ym > maxMonth) continue;
      const moIdx = Number(ym.slice(5, 7)) - 1;
      out.push({ ym, short: (MONTHS_SHORT[moIdx] ?? '').toUpperCase(), year: ym.slice(0, 4) });
    }
    return out;
  }, [month, maxMonth]);

  const shiftMonth = (delta: number) => {
    const next = addMonths(`${month}-01`, delta).slice(0, 7);
    if (next <= maxMonth) setMonth(next);
  };

  const toggleSec = (k: string) => setCollapsed((p) => ({ ...p, [k]: !p[k] }));
  const toggleUnb = (k: string) => setShowUnbudgeted((p) => ({ ...p, [k]: !p[k] }));

  const settingsMenuItems = [
    {
      label: 'Tampilkan kolom Aktual / Tersisa',
      onSelect: () => setPillMode((m) => (m === 'remaining' ? 'actual' : 'remaining')),
    },
    {
      label: 'Kelola kategori & grup',
      onSelect: () => nav('/akun'),
    },
    {
      label: 'Lihat Target tabungan',
      icon: Target,
      onSelect: () => nav('/target'),
    },
  ];

  // Topbar ponsel: bulan aktif sebagai judul, 📅 toggle pita bulan, ⚙ menu pengaturan anggaran
  useTopbar(
    {
      title: formatMonth(month),
      right: (
        <div className="tb-action-pair">
          <button
            type="button"
            className={`tb-btn${showRibbon ? ' on' : ''}`}
            onClick={() => setShowRibbon((v) => !v)}
            aria-pressed={showRibbon}
            aria-label="Pilih bulan anggaran"
          >
            <CalendarDays aria-hidden />
          </button>
          <Menu
            ariaLabel="Pengaturan anggaran"
            items={settingsMenuItems}
            trigger={(p) => (
              <button type="button" className="tb-btn" aria-label="Pengaturan anggaran" {...p}>
                <Settings aria-hidden />
              </button>
            )}
          />
        </div>
      ),
    },
    [month, showRibbon, pillMode],
  );

  const bannerTone =
    model.leftToBudget < -0.005 ? 'is-neg' : model.leftToBudget > 0.005 ? 'is-pos' : 'is-zero';

  const openRowEdit = (r: ConsumerBudgetRow, isIncome = false) => {
    setEditCtx({
      target: r.target,
      label: r.label,
      month,
      currentBudget: r.budget,
      actual: r.actual,
      rolloverEnabled: r.rolloverEnabled,
      rolloverCarry: r.rolloverCarry,
      isIncome,
    });
  };

  const openGroupFlexEdit = (g: ConsumerBudgetGroupSection) => {
    setEditCtx({
      target: { kind: 'group', group: g.group },
      label: `Anggaran Grup ${g.label}`,
      month,
      currentBudget: g.groupBudget ?? g.totalBudget,
      actual: g.totalActual,
      rolloverEnabled: g.rolloverEnabled,
      rolloverCarry: g.rolloverCarry,
    });
  };

  const renderRow = (r: ConsumerBudgetRow, isIncome = false) => {
    const over = !isIncome && r.remaining < -0.004;
    const st = isIncome ? 'safe' : budgetStatus(r.used, pace);
    const barColor = isIncome
      ? 'var(--pos)'
      : st === 'over'
        ? 'var(--neg)'
        : st === 'warn'
          ? 'var(--warn)'
          : 'var(--pos)';
    const pillVal = pillMode === 'actual' ? r.actual : r.remaining;
    const pillTone =
      pillMode === 'actual'
        ? 'is-neutral'
        : isIncome
          ? r.actual >= r.budget && r.budget > 0
            ? 'is-pos'
            : 'is-neutral'
          : over
            ? 'is-neg'
            : r.budget > 0
              ? 'is-pos'
              : 'is-neutral';

    return (
      <div key={r.key} className="mbg-row">
        <div className="mbg-row-top">
          <button
            type="button"
            className="mbg-row-cat"
            onClick={() => {
              if (r.account) nav(`/transaksi?kategori=${r.account.id}&bulan=${month}`);
              else if (r.goal) nav('/target');
            }}
          >
            <IconTile icon={r.icon} color={r.color} round size="xs" />
            <span className="mbg-row-name truncate">{r.label}</span>
          </button>

          <button
            type="button"
            className="mbg-amt-box num money-val"
            onClick={() => openRowEdit(r, isIncome)}
            aria-label={`Ubah anggaran ${r.label}`}
          >
            {formatMoney(r.budget, { compact: phone })}
          </button>

          <button
            type="button"
            className={`mbg-rem-pill num money-val ${pillTone}`}
            onClick={() => setPillMode((m) => (m === 'remaining' ? 'actual' : 'remaining'))}
          >
            {r.rolloverEnabled && pillMode === 'remaining' && <RotateCcw className="mbg-roll-ico" aria-hidden />}
            {formatMoney(pillVal, { compact: phone })}
          </button>
        </div>

        {(r.budget > 0 || r.actual > 0) && (
          <Progress value={r.used} thin color={barColor} marker={isCur ? pace : undefined} label={`Realisasi ${r.label}`} />
        )}
      </div>
    );
  };

  const incUsed = model.plannedIncome > 0 ? model.actualIncome / model.plannedIncome : 0;
  const expUsed = model.plannedExpense > 0 ? model.actualExpense / model.plannedExpense : 0;

  return (
    <div className="mbg-page">
      {/* Header desktop — disembunyikan pada ponsel */}
      <header className="mbg-desk-header">
        <div className="mbg-desk-left">
          <h1 className="page-title">{formatMonth(month)}</h1>
          <div className="mbg-month-arrows">
            <button type="button" className="mbg-arrow-btn" onClick={() => shiftMonth(-1)} aria-label="Bulan sebelumnya">
              <ChevronLeft aria-hidden />
            </button>
            <button
              type="button"
              className="mbg-arrow-btn"
              onClick={() => shiftMonth(1)}
              disabled={month >= maxMonth}
              aria-label="Bulan berikutnya"
            >
              <ChevronRight aria-hidden />
            </button>
          </div>
          {month !== currentMonth && (
            <Button size="sm" variant="ghost" onClick={() => setMonth(currentMonth)}>
              Bulan ini
            </Button>
          )}
        </div>
        <div className="mbg-desk-right">
          <Button size="sm" variant="ghost" icon={Target} onClick={() => nav('/target')}>
            Target tabungan
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPillMode((m) => (m === 'remaining' ? 'actual' : 'remaining'))}>
            Kolom: {pillMode === 'remaining' ? 'Tersisa' : 'Aktual'}
          </Button>
        </div>
      </header>

      {/* Pita 5 bulan horizontal dengan tombol aktif Oranye Monarch */}
      {showRibbon && (
        <div className="mbg-ribbon" role="tablist" aria-label="Pilih bulan anggaran">
          {ribbonMonths.map((rm) => {
            const on = rm.ym === month;
            return (
              <button
                key={rm.ym}
                type="button"
                role="tab"
                aria-selected={on}
                className={`mbg-month-tile${on ? ' on' : ''}`}
                onClick={() => setMonth(rm.ym)}
              >
                <span className="mbg-mt-mo">{rm.short}</span>
                <span className="mbg-mt-yr">{rm.year}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Spanduk lengket penuh: Sisa untuk dianggarkan (Left to budget) */}
      <div className={`mbg-left-banner ${bannerTone}`}>
        <button
          type="button"
          className="mbg-left-btn"
          onClick={() => setShowFormulaInfo((v) => !v)}
          aria-expanded={showFormulaInfo}
        >
          <span>Sisa untuk dianggarkan</span>
          <Info aria-hidden />
        </button>
        <strong className="num money-val">{formatMoney(model.leftToBudget)}</strong>
      </div>

      {showFormulaInfo && (
        <div className="mbg-formula-note">
          <span>
            Anggaran Pemasukan (<strong className="money-val">{formatMoney(model.plannedIncome)}</strong>) − Anggaran Pengeluaran (
            <strong className="money-val">{formatMoney(model.plannedExpense)}</strong>) − Kontribusi Target/Hutang (
            <strong className="money-val">{formatMoney(model.plannedContributions)}</strong>)
          </span>
        </div>
      )}

      {/* Kartu Ringkasan dapat dilipat DI BAGIAN PALING ATAS (matching Monarch iOS!) */}
      <section className="card mn-card mbg-summary-card">
        <div className="mbg-sum-head">
          <button
            type="button"
            className="mbg-sum-toggle"
            aria-expanded={summaryOpen}
            onClick={() => setSummaryOpen((v) => !v)}
          >
            <span className="mbg-chev-circle">
              <ChevronDown aria-hidden />
            </span>
            <strong>Ringkasan</strong>
          </button>
          <Menu
            ariaLabel="Mode tampilan ringkasan"
            items={[
              { label: 'Pemasukan & Pengeluaran', checked: summaryMode === 'overview', onSelect: () => setSummaryMode('overview') },
              { label: 'Tetap / Fleksibel / Non-Bulanan', checked: summaryMode === 'groups', onSelect: () => setSummaryMode('groups') },
            ]}
            trigger={(p) => (
              <button type="button" className="mbg-icon-btn" aria-label="Ubah tampilan ringkasan" {...p}>
                <Ellipsis aria-hidden />
              </button>
            )}
          />
        </div>

        {summaryOpen && (
          <div className="mbg-sum-body">
            {summaryMode === 'overview' ? (
              <>
                <div className="mbg-sum-metric">
                  <div className="mbg-sm-top">
                    <strong>Pemasukan</strong>
                    <span className="num money-val">{formatMoney(model.plannedIncome)} anggaran</span>
                  </div>
                  <Progress value={incUsed} color="var(--pos)" marker={isCur ? pace : undefined} label="Realisasi pemasukan" />
                  <div className="mbg-sm-bot num">
                    <span className="money-val">{formatMoney(model.actualIncome)} diterima</span>
                    <span className="money-val">{formatMoney(Math.max(0, model.plannedIncome - model.actualIncome))} tersisa</span>
                  </div>
                </div>

                <div className="mbg-sum-metric">
                  <div className="mbg-sm-top">
                    <strong>Pengeluaran</strong>
                    <span className="num money-val">{formatMoney(model.plannedExpense)} anggaran</span>
                  </div>
                  <Progress
                    value={expUsed}
                    color={expUsed > 1 ? 'var(--neg)' : 'var(--teal)'}
                    marker={isCur ? pace : undefined}
                    label="Realisasi pengeluaran"
                  />
                  <div className="mbg-sm-bot num">
                    <span className="money-val">{formatMoney(model.actualExpense)} terpakai</span>
                    <span className={`money-val${model.plannedExpense - model.actualExpense < 0 ? ' neg' : ''}`}>
                      {formatMoney(model.plannedExpense - model.actualExpense)} tersisa
                    </span>
                  </div>
                </div>
              </>
            ) : (
              model.groups.map((g) => {
                const used = g.totalBudget > 0 ? g.totalActual / g.totalBudget : 0;
                return (
                  <div key={g.group} className="mbg-sum-metric">
                    <div className="mbg-sm-top">
                      <strong>{g.label}</strong>
                      <span className="num money-val">{formatMoney(g.totalBudget)} anggaran</span>
                    </div>
                    <Progress
                      value={used}
                      color={used > 1 ? 'var(--neg)' : 'var(--pos)'}
                      marker={isCur ? pace : undefined}
                      label={`Realisasi ${g.label}`}
                    />
                    <div className="mbg-sm-bot num">
                      <span className="money-val">{formatMoney(g.totalActual)} terpakai</span>
                      <span className={`money-val${g.totalRemaining < 0 ? ' neg' : ''}`}>
                        {formatMoney(g.totalRemaining)} tersisa
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>

      {/* Kepala kolom bersama: Anggaran | Tersisa (tappable -> Aktual) */}
      <div className="mbg-col-head">
        <span>Kategori</span>
        <span className="mbg-ch-right">Anggaran</span>
        <button
          type="button"
          className="mbg-ch-toggle"
          onClick={() => setPillMode((m) => (m === 'remaining' ? 'actual' : 'remaining'))}
        >
          {pillMode === 'remaining' ? 'Tersisa' : 'Aktual'}
        </button>
      </div>

      {/* Bagian Pemasukan */}
      <section className="card mn-card mbg-group-card">
        <div className="mbg-group-head">
          <button
            type="button"
            className="mbg-gh-toggle"
            aria-expanded={!collapsed.income}
            onClick={() => toggleSec('income')}
          >
            <ChevronDown className="mbg-gh-chev" aria-hidden />
            <strong className="truncate">Pemasukan</strong>
          </button>
          <span className="mbg-gh-amt num money-val">{formatMoney(model.plannedIncome, { compact: phone })}</span>
          <span className="mbg-gh-rem num money-val pos">
            {formatMoney(pillMode === 'actual' ? model.actualIncome : model.plannedIncome - model.actualIncome, { compact: phone })}
          </span>
        </div>

        {!collapsed.income && (
          <div className="mbg-group-body">
            {model.incomeRows.map((r) => renderRow(r, true))}
            {showUnbudgeted.income && model.unbudgetedIncomeRows.map((r) => renderRow(r, true))}
            {model.unbudgetedIncomeRows.length > 0 && (
              <button type="button" className="mbg-unb-toggle" onClick={() => toggleUnb('income')}>
                {showUnbudgeted.income ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                <span>
                  {showUnbudgeted.income
                    ? 'Sembunyikan tanpa anggaran'
                    : `Tampilkan ${model.unbudgetedIncomeRows.length} tanpa anggaran`}
                </span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Bagian Pengeluaran: Tetap / Fleksibel / Non-Bulanan */}
      {model.groups.map((g) => {
        const isClosed = !!collapsed[g.group];
        const showUnb = !!showUnbudgeted[g.group];
        return (
          <section key={g.group} className="card mn-card mbg-group-card">
            <div className="mbg-group-head">
              <button
                type="button"
                className="mbg-gh-toggle"
                aria-expanded={!isClosed}
                onClick={() => toggleSec(g.group)}
              >
                <ChevronDown className="mbg-gh-chev" aria-hidden />
                <strong className="truncate">{g.label}</strong>
                {g.isFlex && <span className="mbg-flex-tag">Flex</span>}
              </button>
              <button
                type="button"
                className="mbg-gh-amt-btn num money-val"
                onClick={() => openGroupFlexEdit(g)}
                title="Ketuk untuk mengatur anggaran grup Flex"
              >
                {formatMoney(g.totalBudget, { compact: phone })}
              </button>
              <span
                className={`mbg-gh-rem num money-val${
                  pillMode === 'remaining' && g.totalRemaining < -0.004 ? ' neg' : ''
                }`}
              >
                {formatMoney(pillMode === 'actual' ? g.totalActual : g.totalRemaining, { compact: phone })}
              </span>
            </div>

            {!isClosed && (
              <div className="mbg-group-body">
                {g.budgetedRows.map((r) => renderRow(r))}
                {showUnb && g.unbudgetedRows.map((r) => renderRow(r))}
                {g.unbudgetedRows.length > 0 && (
                  <button type="button" className="mbg-unb-toggle" onClick={() => toggleUnb(g.group)}>
                    {showUnb ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                    <span>
                      {showUnb ? 'Sembunyikan tanpa anggaran' : `Tampilkan ${g.unbudgetedRows.length} tanpa anggaran`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}

      {/* Bagian Kontribusi (Target tabungan & cicilan hutang) */}
      {model.contributionRows.length > 0 && (
        <section className="card mn-card mbg-group-card">
          <div className="mbg-group-head">
            <button
              type="button"
              className="mbg-gh-toggle"
              aria-expanded={!collapsed.contrib}
              onClick={() => toggleSec('contrib')}
            >
              <ChevronDown className="mbg-gh-chev" aria-hidden />
              <strong className="truncate">Kontribusi</strong>
            </button>
            <span className="mbg-gh-amt num money-val">{formatMoney(model.plannedContributions, { compact: phone })}</span>
            <span className="mbg-gh-rem num money-val">
              {formatMoney(
                pillMode === 'actual' ? model.actualContributions : model.plannedContributions - model.actualContributions,
                { compact: phone },
              )}
            </span>
          </div>
          {!collapsed.contrib && (
            <div className="mbg-group-body">
              {model.contributionRows.map((r) => renderRow(r))}
            </div>
          )}
        </section>
      )}

      {editCtx && <EditBudgetSheet key={`${editCtx.target.kind}:${month}:${editCtx.label}`} open ctx={editCtx} onClose={() => setEditCtx(null)} />}
    </div>
  );
}
