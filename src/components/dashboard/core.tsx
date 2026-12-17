import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus, Check, ChevronDown, ChevronRight, CircleCheck, CreditCard, Handshake, HandCoins,
  Layers, ChartLine, ChartPie, ChartColumnBig, TrendingUp, MapFold, TriangleAlert,
} from '../../lib/glyphs';
import { useUI } from '../../store/ui';
import { updateTransaction } from '../../store/data';
import { notify } from '../../store/history';
import { useWindowClass } from '../../hooks/useApp';
import { compareCode } from '../../accounting/coa';
import { budgetStatus } from '../../accounting/budgets';
import { consumerMonthlyBudget, txMerchant } from '../../accounting/consumer';
import { bal, balancesAt, budgetSummary, budgetVsActual, categoryBreakdown, dailyExpense, debtInfos, positionAt, ratios, walletBalances, type MonthPoint } from '../../accounting/reports';
import { KPI_LABEL, type KpiMetric } from '../../app/dashboardLayout';
import { KPI_DEST, budgetDetailUrl, budgetPageUrl, debtDetailUrl, debtTabUrl } from '../../app/dashboardLinks';
import { addDays, addMonths, daysBetween, endOfMonth, formatDate, formatMoney, formatMonth, formatPercent, formatRatio, isZero, relativeDay, round2, startOfMonth } from '../../lib/format';
import { AnimatedMoney, Badge, Button, IconTile, Money, Progress } from '../ui/primitives';
import { Menu, type MenuItem } from '../ui/Popover';
import { CashflowChart, Donut } from '../charts/Charts';
import { MonarchAreaChart, MonarchBarChart, MonarchSpendingChart } from '../charts/MonarchCharts';
import { txFlow, txView } from '../tx/txDisplay';
import {
  CardSheetTrigger, ChartFigure, Delta, Spark, WidgetShell, budgetBarColor, shortMoney, sortNewest, sumDebts, trimSeries, useDash,
  type DashData, type WidgetProps,
} from './common';

export function CardDropdown({
  label,
  items,
  ariaLabel,
  placement = 'bottom-end',
  active = false,
  minWidth = 196,
  mobileSheetTitle,
}: {
  label: string;
  items: MenuItem[];
  ariaLabel: string;
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start';
  active?: boolean;
  minWidth?: number;
  mobileSheetTitle?: string;
}) {
  const isCompact = useWindowClass() === 'compact';
  if (isCompact && mobileSheetTitle) {
    return <CardSheetTrigger sheetTitle={mobileSheetTitle} ariaLabel={ariaLabel} items={items} />;
  }
  return (
    <Menu
      placement={placement}
      minWidth={minWidth}
      offset={4}
      className="card-dd-menu"
      ariaLabel={ariaLabel}
      items={items}
      trigger={(p) => (
        <button
          type="button"
          className={`mn-select-btn${active ? ' is-active' : ''}`}
          {...p}
          aria-label={`${ariaLabel}: ${label}`}
        >
          <span>{label}</span>
          <ChevronDown className="mn-select-chev" aria-hidden />
        </button>
      )}
    />
  );
}

const NW_RANGES = [
  { key: 1, label: '1 bulan' },
  { key: 3, label: '3 bulan' },
  { key: 6, label: '6 bulan' },
  { key: 12, label: '1 tahun' },
  { key: 0, label: 'Semua waktu' },
] as const;

export function HeroWidget({ settings }: WidgetProps) {
  const { b, asOf, series, pos, prevPos, compact, compactWidth, startMonth } = useDash();
  const [rangeKey, setRangeKey] = useState<number>(() => Number(settings.range) || 12);
  const [slide, setSlide] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  const chartPoints = useMemo(() => {
    if (rangeKey === 1) {
      const pts: { label: string; full: string; nw: number }[] = [];
      const steps = 10;
      const span = 30;
      for (let i = steps; i >= 0; i--) {
        const d = addDays(asOf, -Math.round((span * i) / steps));
        const p = positionAt(b, d);
        pts.push({
          label: formatDate(d).replace(/ \d{4}$/, ''),
          full: formatDate(d, 'full'),
          nw: p.netWorth,
        });
      }
      return pts;
    }
    const sliced = rangeKey > 0 ? series.slice(-rangeKey) : series;
    return trimSeries(sliced, startMonth).map((s) => ({
      label: s.label,
      full: formatMonth(s.month),
      nw: s.netWorth,
    }));
  }, [b, asOf, series, rangeKey, startMonth]);

  const breakdown = useMemo(() => {
    if (!compactWidth) return null;
    const map = balancesAt(b, asOf);
    let cash = 0;
    let invest = 0;
    let fixed = 0;
    let rec = 0;
    let otherA = 0;
    let cc = 0;
    let pay = 0;
    let loan = 0;
    let otherL = 0;
    for (const a of b.accounts) {
      const raw = bal(a, map);
      if (isZero(raw)) continue;
      if (a.type === 'asset') {
        const v = a.subtype === 'accum_depreciation' ? -raw : raw;
        if (b.cashIds.has(a.id)) cash += v;
        else if (a.subtype === 'investment') invest += v;
        else if (a.subtype === 'fixed_asset' || a.subtype === 'accum_depreciation') fixed += v;
        else if (a.subtype === 'receivable') rec += v;
        else otherA += v;
      } else if (a.type === 'liability') {
        if (a.subtype === 'credit_card') cc += raw;
        else if (a.subtype === 'payable') pay += raw;
        else if (a.subtype === 'loan' || a.subtype === 'long_term_liability') loan += raw;
        else otherL += raw;
      }
    }
    const assets = [
      { label: 'Kas & Bank', value: round2(cash), color: 'var(--teal)', to: '/dompet' },
      { label: 'Investasi', value: round2(invest), color: 'var(--pos)', to: '/aset' },
      { label: 'Aset Tetap', value: round2(fixed), color: 'var(--accent)', to: '/aset' },
      { label: 'Piutang', value: round2(rec), color: '#6366f1', to: debtTabUrl('receivable') },
      { label: 'Persediaan & Lainnya', value: round2(otherA), color: 'var(--warn)', to: '/persediaan' },
    ].filter((r) => !isZero(r.value));
    const liabilities = [
      { label: 'Kartu Kredit', value: round2(cc), color: 'var(--neg)', to: '/dompet' },
      { label: 'Hutang', value: round2(pay), color: 'var(--accent)', to: debtTabUrl('payable') },
      { label: 'Pinjaman', value: round2(loan), color: '#8b5cf6', to: debtTabUrl('payable') },
      { label: 'Liabilitas Lainnya', value: round2(otherL), color: 'var(--text-3)', to: debtTabUrl('payable') },
    ].filter((r) => !isZero(r.value));
    return { assets, liabilities };
  }, [b, asOf, compactWidth]);

  const hasHistory = useMemo(() => chartPoints.some((s) => Math.abs(s.nw) > 0.004), [chartPoints]);
  const activeRange = NW_RANGES.find((r) => r.key === rangeKey) ?? NW_RANGES[3];
  const baseVal = chartPoints.length > 1 ? chartPoints[0].nw : prevPos.netWorth;
  const diff = round2(pos.netWorth - (rangeKey === 1 ? baseVal : prevPos.netWorth));
  const refBase = rangeKey === 1 ? baseVal : prevPos.netWorth;
  const showDelta = !isZero(diff) && !isZero(refBase);
  const deltaUp = diff > 0;
  const deltaPct = showDelta ? formatPercent(Math.abs(diff / Math.abs(refBase))) : '';
  const chartSummary = `Tren kekayaan bersih ${activeRange.label}: saat ini ${formatMoney(pos.netWorth)}${
    showDelta ? `, ${deltaUp ? 'naik' : 'turun'} ${formatMoney(Math.abs(diff))} (${deltaPct})` : ''
  }.`;

  const rangeMenu = (
    <CardDropdown
      label={activeRange.label}
      ariaLabel="Rentang waktu kekayaan bersih"
      mobileSheetTitle="Rentang kekayaan bersih"
      items={NW_RANGES.map((r) => ({
        label: r.label,
        role: 'radio',
        checked: rangeKey === r.key,
        onSelect: () => setRangeKey(r.key),
      }))}
    />
  );

  const jumpSlide = (idx: number) => {
    setSlide(idx);
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
  };

  const onTrackScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth <= 0) return;
    const next = Math.max(0, Math.min(2, Math.round(el.scrollLeft / el.clientWidth)));
    if (next !== slide) setSlide(next);
  };

  if (compactWidth) {
    const slideLabels = ['Grafik kekayaan bersih', 'Rincian aset', 'Rincian liabilitas'];
    const mobileTitle =
      slide === 1 ? (
        'Aset'
      ) : slide === 2 ? (
        'Liabilitas'
      ) : (
        <span className={`mn-nw-val${pos.netWorth < 0 ? ' is-neg' : ''}`}>
          <AnimatedMoney value={pos.netWorth} compact={compact && Math.abs(pos.netWorth) >= 1e9} />
          <span className="mn-nw-suffix"> kekayaan bersih</span>
        </span>
      );
    const mobileSub =
      slide === 1 ? (
        <>
          <span className="money-val num">{shortMoney(pos.assets, compact)}</span> · {activeRange.label}
        </>
      ) : slide === 2 ? (
        <>
          <span className="money-val num">{shortMoney(pos.liabilities, compact)}</span> · {activeRange.label}
        </>
      ) : (
        <span className="mn-nw-mob-sub">
          {showDelta && (
            <span className={`mn-nw-delta num ${deltaUp ? 'pos' : 'neg'}`}>
              {deltaUp ? '↑' : '↓'} <span className="money-val">{shortMoney(Math.abs(diff), compact)}</span> ({deltaUp ? '+' : '−'}{deltaPct})
            </span>
          )}
          <span>{activeRange.label}</span>
        </span>
      );

    return (
      <WidgetShell
        cardClass="hero-card is-carousel"
        title={mobileTitle}
        titleTo="/dompet"
        titleLabel={`Kekayaan bersih ${formatMoney(pos.netWorth)}, buka halaman Akun`}
        sub={mobileSub}
        actions={rangeMenu}
      >
        <div
          ref={trackRef}
          className="mn-nw-carousel"
          onScroll={onTrackScroll}
          aria-label="Carousel kekayaan bersih"
        >
          <section className="mn-nw-slide" aria-label="Tren kekayaan bersih">
            {hasHistory ? (
              <ChartFigure summary={chartSummary} className="mn-chart">
                <MonarchAreaChart
                  data={chartPoints.map((p) => ({ date: p.full, label: p.label, value: p.nw }))}
                  color="var(--chart-nw)"
                  variant="compact"
                  ariaLabel="Grafik kekayaan bersih"
                />
              </ChartFigure>
            ) : (
              <div className="hero-chart-empty">
                <ChartLine aria-hidden />
                <span>Tren kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
              </div>
            )}
          </section>

          <section className="mn-nw-slide" aria-label="Rincian aset">
            {breakdown && breakdown.assets.length > 0 ? (
              <ul className="mn-nw-bd-list" role="list">
                {breakdown.assets.map((r) => {
                  const dotStyle: CSSProperties = { '--c': r.color } as CSSProperties;
                  return (
                    <li key={r.label}>
                      <Link to={r.to} className="mn-nw-bd-row">
                        <span className="mn-tx-cat-dot" style={dotStyle} aria-hidden />
                        <span className="grow truncate">{r.label}</span>
                        <span className="num money-val">{shortMoney(r.value, compact)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mn-nw-bd-empty">Belum ada aset tercatat.</p>
            )}
          </section>

          <section className="mn-nw-slide" aria-label="Rincian liabilitas">
            {breakdown && breakdown.liabilities.length > 0 ? (
              <ul className="mn-nw-bd-list" role="list">
                {breakdown.liabilities.map((r) => {
                  const dotStyle: CSSProperties = { '--c': r.color } as CSSProperties;
                  return (
                    <li key={r.label}>
                      <Link to={r.to} className="mn-nw-bd-row">
                        <span className="mn-tx-cat-dot" style={dotStyle} aria-hidden />
                        <span className="grow truncate">{r.label}</span>
                        <span className="num money-val">{shortMoney(r.value, compact)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mn-nw-bd-empty">Tidak ada hutang atau liabilitas aktif.</p>
            )}
          </section>
        </div>

        <div className="mn-nw-dots" role="tablist" aria-label="Pilih tampilan kekayaan bersih">
          {slideLabels.map((lbl, idx) => (
            <button
              key={lbl}
              type="button"
              role="tab"
              aria-selected={slide === idx}
              aria-label={lbl}
              className={`mn-nw-dot${slide === idx ? ' is-on' : ''}`}
              onClick={() => jumpSlide(idx)}
            />
          ))}
        </div>
      </WidgetShell>
    );
  }

  const sub =
    showDelta || settings.split === true ? (
      <div className="mn-nw-sub">
        {showDelta && (
          <span className={`mn-nw-delta num ${deltaUp ? 'pos' : 'neg'}`}>
            {deltaUp ? '↑' : '↓'} <span className="money-val">{shortMoney(Math.abs(diff), compact)}</span> ({deltaUp ? '+' : '−'}{deltaPct})
          </span>
        )}
        {settings.split === true && (
          <div className="mn-nw-meta">
            <Link to="/aset" className="mn-nw-meta-link">
              Aset <strong className="money-val num">{shortMoney(pos.assets, compact)}</strong>
            </Link>
            <span aria-hidden>·</span>
            <Link to={debtTabUrl('payable')} className="mn-nw-meta-link">
              Hutang <strong className="money-val num">{shortMoney(pos.liabilities, compact)}</strong>
            </Link>
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <WidgetShell
      cardClass="hero-card"
      headLead={settings.split === true}
      title={
        <span className={`mn-nw-val${pos.netWorth < 0 ? ' is-neg' : ''}`}>
          <AnimatedMoney value={pos.netWorth} compact={compact && Math.abs(pos.netWorth) >= 1e9} />
          <span className="mn-nw-suffix"> kekayaan bersih</span>
        </span>
      }
      titleTo="/dompet"
      titleLabel={`Kekayaan bersih ${formatMoney(pos.netWorth)}, buka halaman Akun`}
      sub={sub}
      actions={rangeMenu}
    >
      {hasHistory ? (
        <ChartFigure summary={chartSummary} className="mn-chart">
          <MonarchAreaChart
            data={chartPoints.map((p) => ({ date: p.full, label: p.label, value: p.nw }))}
            color="var(--chart-nw)"
            variant="hero"
            ariaLabel="Grafik kekayaan bersih"
          />
        </ChartFigure>
      ) : (
        <div className="hero-chart-empty">
          <ChartLine aria-hidden />
          <span>Tren kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
        </div>
      )}
    </WidgetShell>
  );
}

type PosKey = 'cash' | 'assets' | 'liabilities' | 'receivables';

const KPI_COLOR: Record<KpiMetric, string> = {
  income: 'var(--chart-inc)',
  expense: 'var(--chart-exp)',
  net: 'var(--chart-nw)',
  cash: 'var(--info)',
  savingsRate: 'var(--chart-inc)',
  investments: 'var(--chart-nw)',
  assets: 'var(--info)',
  liabilities: 'var(--chart-exp)',
  receivables: 'var(--info)',
  budgetLeft: 'var(--warn)',
};

interface KpiValue {
  value: number | null;
  prev: number | null;
  percent?: boolean;
  invert?: boolean;
  spark?: number[];
  foot?: ReactNode;
  note?: ReactNode;
  compare?: string;
}

function compareLabel(d: DashData) {
  const day = Number(d.prevEnd.slice(8, 10));
  const mon = formatMonth(d.prevFrom.slice(0, 7), true).replace(/ \d{4}$/, '');
  return `${day > 1 ? `1–${day}` : '1'} ${mon}`;
}

const rate = (m?: MonthPoint) => (m && m.income > 0 ? m.net / m.income : null);

function kpiValue(k: KpiMetric, d: DashData, budget: { budget: number; actual: number; over: number }): KpiValue {
  const s = d.series;
  const cur = s[s.length - 1];
  const pf = d.prevFlow;
  const compare = d.isCurrent ? compareLabel(d) : undefined;
  const flowSpark = (f: (m: MonthPoint) => number) => s.filter((m) => !m.partial).slice(-6).map(f);
  const posMetric = (get: (p: DashData['pos']) => number, seriesFn: (m: MonthPoint) => number, invert?: boolean): KpiValue => {
    const value = get(d.pos);
    return { value, prev: get(d.prevPos), invert, spark: [...s.slice(-6).map(seriesFn).slice(0, -1), value] };
  };
  const posKey = (key: PosKey, invert?: boolean) => posMetric((p) => p[key], (m) => m[key], invert);

  switch (k) {
    case 'income':
      return { value: cur.income, prev: pf.income, compare, spark: flowSpark((m) => m.income) };
    case 'expense': {
      let viaTx = 0;
      for (const t of d.b.data.transactions) if (t.date >= d.from && t.date <= d.asOf) viaTx += txFlow(t, d.b.acc).exp;
      const extra = round2(cur.expense - viaTx);
      return {
        value: cur.expense,
        prev: pf.expense,
        invert: true,
        compare,
        spark: flowSpark((m) => m.expense),
        note: extra > 0.5 ? <>Termasuk <span className="money-val">{shortMoney(extra, true)}</span> penyusutan &amp; penyesuaian</> : undefined,
      };
    }
    case 'net': {
      const r = rate(cur);
      return {
        value: cur.net,
        prev: pf.net,
        spark: flowSpark((m) => m.net),
        foot: (
          <span className="kpi-note">
            Tabungan <strong className={r === null ? '' : r >= 0.2 ? 'pos' : r < 0 ? 'neg' : ''}>{r === null ? '—' : formatPercent(r)}</strong>
          </span>
        ),
      };
    }
    case 'savingsRate':
      return { value: rate(cur), prev: pf.income > 0 ? pf.net / pf.income : null, percent: true, compare, spark: flowSpark((m) => rate(m) ?? 0) };
    case 'investments':
      return posMetric((p) => p.quickAssets - p.cash - p.receivables, (m) => m.investments);
    case 'cash':
    case 'assets':
    case 'liabilities':
    case 'receivables':
      return posKey(k, k === 'liabilities');
    case 'budgetLeft': {
      if (!(budget.budget > 0))
        return { value: null, prev: null, foot: <span className="kpi-note kpi-cta">Tetapkan anggaran</span> };
      const used = budget.actual / budget.budget;
      return {
        value: budget.budget - budget.actual,
        prev: null,
        foot: (
          <div className="kpi-budget">
            <span className="kpi-note">
              {formatPercent(used, 0)} dari <span className="money-val">{shortMoney(budget.budget, true)}</span>
              {budget.over > 0 && <strong className="neg">, {budget.over} lewat batas</strong>}
            </span>
            <Progress value={used} thin color={budgetBarColor(used, 'var(--accent-ink)')} label="Anggaran terpakai" />
          </div>
        ),
      };
    }
  }
}

type SpendViewMode = 'vs_prev' | 'vs_avg' | 'by_cat' | 'cashflow';

const SPEND_MODES: { key: SpendViewMode; label: string; icon: typeof ChartLine }[] = [
  { key: 'vs_prev', label: 'Bulan ini vs. bulan lalu', icon: ChartLine },
  { key: 'vs_avg', label: 'Bulan ini vs. rata-rata', icon: TrendingUp },
  { key: 'by_cat', label: 'Per kategori', icon: ChartPie },
  { key: 'cashflow', label: 'Arus kas 6 bulan', icon: ChartColumnBig },
];

const SPEND_OTHER_ID = '__spend_other__';

function MonthlySpendingCard() {
  const d = useDash();
  const [view, setView] = useState<SpendViewMode>('vs_prev');
  const [hoverCat, setHoverCat] = useState<string | null>(null);
  const cur = d.series[d.series.length - 1];
  const activeMode = SPEND_MODES.find((m) => m.key === view) ?? SPEND_MODES[0];

  const comparison = useMemo(() => {
    if (view !== 'vs_prev' && view !== 'vs_avg') return [];
    const curMap = dailyExpense(d.b, d.from, d.asOf);
    const curDays = Number(d.to.slice(8, 10));
    const curLimit = Number(d.asOf.slice(8, 10));

    if (view === 'vs_prev') {
      const prevMap = dailyExpense(d.b, d.prevFrom, d.prevTo);
      const prevDays = Number(d.prevTo.slice(8, 10));
      const totalDays = Math.max(curDays, prevDays);
      const prevMonth = d.prevFrom.slice(0, 7);
      const points: { label: string; full: string; current?: number; prev: number }[] = [];
      let runCur = 0;
      let runPrev = 0;
      for (let day = 1; day <= totalDays; day++) {
        const dd = String(day).padStart(2, '0');
        if (day <= prevDays) runPrev = round2(runPrev + (prevMap.get(`${prevMonth}-${dd}`) ?? 0));
        let curVal: number | undefined;
        if (day <= curLimit) {
          runCur = round2(runCur + (curMap.get(`${d.month}-${dd}`) ?? 0));
          curVal = runCur;
        }
        points.push({ label: `Hari ${day}`, full: `Total Pengeluaran s.d. Hari ${day}`, current: curVal, prev: runPrev });
      }
      return points;
    }

    const histMaps: { ym: string; days: number; map: Map<string, number> }[] = [];
    for (let k = 1; k <= 3; k++) {
      const mFrom = startOfMonth(addMonths(d.from, -k));
      const mTo = endOfMonth(mFrom);
      const mMap = dailyExpense(d.b, mFrom, mTo);
      if (mMap.size > 0) histMaps.push({ ym: mFrom.slice(0, 7), days: Number(mTo.slice(8, 10)), map: mMap });
    }
    const divisor = Math.max(1, histMaps.length);
    const maxHistDays = histMaps.reduce((m, h) => Math.max(m, h.days), curDays);
    const totalDays = Math.max(curDays, maxHistDays);
    const points: { label: string; full: string; current?: number; prev: number }[] = [];
    let runCur = 0;
    let runAvg = 0;
    for (let day = 1; day <= totalDays; day++) {
      const dd = String(day).padStart(2, '0');
      let daySum = 0;
      for (const h of histMaps) {
        if (day <= h.days) daySum += h.map.get(`${h.ym}-${dd}`) ?? 0;
      }
      runAvg = round2(runAvg + daySum / divisor);
      let curVal: number | undefined;
      if (day <= curLimit) {
        runCur = round2(runCur + (curMap.get(`${d.month}-${dd}`) ?? 0));
        curVal = runCur;
      }
      points.push({ label: `Hari ${day}`, full: `Total Pengeluaran s.d. Hari ${day}`, current: curVal, prev: runAvg });
    }
    return points;
  }, [view, d.b, d.from, d.to, d.asOf, d.month, d.prevFrom, d.prevTo]);

  const catData = useMemo(() => {
    if (view !== 'by_cat') return null;
    const cats = categoryBreakdown(d.b, d.from, d.asOf, 'expense');
    const top = cats.list.slice(0, 5);
    const rest = cats.list.slice(5);
    const otherTotal = round2(rest.reduce((s, c) => s + c.value, 0));
    const slices = [
      ...top.map((c) => ({ id: c.account.id, name: c.account.name, value: c.value, color: c.account.color, share: c.share })),
      ...(otherTotal > 0.004
        ? [{ id: SPEND_OTHER_ID, name: `${rest.length} lainnya`, value: otherTotal, color: 'var(--text-4)', share: cats.total ? otherTotal / cats.total : 0 }]
        : []),
    ];
    return { total: cats.total, slices };
  }, [view, d.b, d.from, d.asOf]);

  const cfSix = useMemo(() => {
    if (view !== 'cashflow') return [];
    return d.series.slice(-6).map((s) => ({
      ...s,
      full: formatMonth(s.month) + (s.partial ? ' (berjalan)' : ''),
    }));
  }, [view, d.series]);

  const hasComparison = comparison.some((p) => (p.current ?? 0) > 0.004 || p.prev > 0.004);
  const prevLegend = view === 'vs_avg' ? 'Rata-rata 3 bln' : 'Bulan lalu';
  const chartSummary =
    view === 'cashflow'
      ? `Arus kas 6 bulan terakhir hingga ${formatMonth(d.month)}.`
      : view === 'by_cat'
        ? `Rincian pengeluaran ${formatMonth(d.month)} sebesar ${formatMoney(cur.expense)}.`
        : `Perbandingan pengeluaran kumulatif ${formatMonth(d.month)}: ${formatMoney(cur.expense)} dibanding ${prevLegend.toLowerCase()}.`;

  const hoveredSlice = catData?.slices.find((s) => s.id === hoverCat);

  return (
    <WidgetShell
      title={view === 'cashflow' ? 'Arus kas' : 'Pengeluaran'}
      titleTo={view === 'cashflow' ? '/laporan' : '/laporan?r=laba-rugi'}
      sub={
        view === 'cashflow' ? (
          '6 bulan terakhir'
        ) : (
          <>
            <span className="money-val num">{shortMoney(cur.expense, d.compact)}</span> bulan ini
          </>
        )
      }
      mobileSub={view === 'cashflow' ? '6 bulan terakhir' : activeMode.label}
      actions={
        <CardDropdown
          minWidth={210}
          label={activeMode.label}
          ariaLabel="Tampilan grafik pengeluaran"
          mobileSheetTitle="Tampilan pengeluaran"
          items={SPEND_MODES.map((m) => ({
            label: m.label,
            icon: m.icon,
            role: 'radio',
            checked: view === m.key,
            onSelect: () => {
              setHoverCat(null);
              setView(m.key);
            },
          }))}
        />
      }
    >
      {view === 'cashflow' ? (
        cfSix.some((s) => s.income > 0.004 || s.expense > 0.004) ? (
          <>
            <ChartFigure summary={chartSummary} className="mn-chart">
              <MonarchBarChart
                mode="cashflow"
                items={cfSix.map((s) => ({
                  key: s.month,
                  label: s.full,
                  shortLabel: s.label,
                  income: s.income,
                  expense: s.expense,
                }))}
                ariaLabel="Grafik arus kas 6 bulan"
              />
            </ChartFigure>
            <div className="mn-spend-legend" aria-hidden>
              <span>
                <i className="mn-lg-inc" />
                Pemasukan
              </span>
              <span>
                <i className="mn-lg-exp" />
                Pengeluaran
              </span>
            </div>
          </>
        ) : (
          <div className="hero-chart-empty">
            <ChartColumnBig aria-hidden />
            <span>Belum ada arus kas dalam 6 bulan terakhir.</span>
          </div>
        )
      ) : view === 'by_cat' ? (
        catData && catData.slices.length > 0 ? (
          <div className="mn-spend-cat-wrap">
            <ChartFigure summary={chartSummary}>
              <Donut
                data={catData.slices}
                size={d.compactWidth ? 148 : 164}
                thickness={22}
                active={hoverCat}
                onHover={setHoverCat}
                center={
                  <>
                    <span className="muted fs-xs">{hoveredSlice ? hoveredSlice.name : 'Pengeluaran'}</span>
                    <strong className="num money-val figure donut-figure">
                      {formatMoney(hoveredSlice ? hoveredSlice.value : catData.total, { compact: true })}
                    </strong>
                    {hoveredSlice && <span className="muted fs-xs">{formatPercent(hoveredSlice.share)}</span>}
                  </>
                }
              />
            </ChartFigure>
            <ul className="cat-legend" role="list">
              {catData.slices.map((c) => (
                <li key={c.id}>
                  <Link
                    to={c.id === SPEND_OTHER_ID ? '/laporan?r=laba-rugi' : `/transaksi?kategori=${c.id}&bulan=${d.month}`}
                    className={`cat-leg${hoverCat && hoverCat !== c.id ? ' dim' : ''}`}
                    title={`${c.name}: ${formatMoney(c.value)}`}
                    onMouseEnter={() => setHoverCat(c.id)}
                    onMouseLeave={() => setHoverCat(null)}
                    onFocus={() => setHoverCat(c.id)}
                    onBlur={() => setHoverCat(null)}
                  >
                    <svg className="mn-cat-dot-svg" viewBox="0 0 8 8" aria-hidden>
                      <circle cx="4" cy="4" r="4" fill={c.color} />
                    </svg>
                    <span className="truncate grow">{c.name}</span>
                    <span className="num muted">{formatPercent(c.share, 0)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="hero-chart-empty">
            <ChartPie aria-hidden />
            <span>Belum ada pengeluaran di {formatMonth(d.month)}.</span>
          </div>
        )
      ) : hasComparison ? (
        <>
          <ChartFigure summary={chartSummary} className="mn-chart">
            <MonarchSpendingChart
              data={comparison.map((p, idx) => ({
                day: idx + 1,
                current: p.current ?? null,
                previous: p.prev,
              }))}
              ariaLabel={chartSummary}
            />
          </ChartFigure>
          <div className="mn-spend-legend" aria-hidden>
            <span className="mn-lg-cur-lbl">
              <i className="mn-lg-cur" />
              Bulan ini
            </span>
            <span>
              <i className="mn-lg-prev" />
              {prevLegend}
            </span>
          </div>
        </>
      ) : (
        <div className="hero-chart-empty">
          <ChartLine aria-hidden />
          <span>Belum ada pengeluaran di {formatMonth(d.month)}.</span>
        </div>
      )}
    </WidgetShell>
  );
}

export function KpiWidget({ layout, size }: WidgetProps) {
  const d = useDash();
  const phone = d.compactWidth;
  const budget = useMemo(() => {
    const sum = budgetSummary(budgetVsActual(d.b, d.from, d.to, d.asOf));
    return { budget: sum.totalBudget, actual: sum.totalActual, over: sum.overCount };
  }, [d.b, d.from, d.to, d.asOf]);

  if (size !== 'xl') return <MonthlySpendingCard />;

  return (
    <div className="kpi-grid">
      {layout.kpi.map((k) => {
        const color = KPI_COLOR[k];
        const v = kpiValue(k, d, budget);
        const neg = v.value !== null && v.value < -0.004 && k !== 'liabilities';
        return (
          <article key={k} className="card kpi kpi-clickable">
            <h2 className="kpi-head">
              <Link to={KPI_DEST[k](d.month)} className="kpi-label stretch-trigger">
                <span>{KPI_LABEL[k]}</span>
                <ChevronRight className="kpi-chev" aria-hidden />
              </Link>
            </h2>
            <div className={`kpi-value${neg ? ' neg' : ''}`}>
              {v.value === null ? (
                <span className="muted">—</span>
              ) : v.percent ? (
                <span className="num">{formatPercent(v.value)}</span>
              ) : (
                <AnimatedMoney value={v.value} compact={phone && Math.abs(v.value) >= 1e6} />
              )}
            </div>
            {v.note && <div className="kpi-sub">{v.note}</div>}
            <div className="kpi-foot">
              {v.foot ??
                (v.value !== null && v.prev !== null ? (
                  <span className="kpi-cmp">
                    <Delta cur={v.value} prev={v.prev} invert={v.invert} unit={v.percent ? 'points' : 'money'} compact={d.compact} tight={phone} vs={v.compare ? `periode sama bulan lalu (${v.compare})` : undefined} />
                    {v.compare && <span className="kpi-vs">vs {v.compare}</span>}
                  </span>
                ) : (
                  <span className="delta muted">—</span>
                ))}
              {v.spark && <Spark values={v.spark} color={color} fluid />}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function CashflowWidget({ settings }: WidgetProps) {
  const { series, startMonth } = useDash();
  const range = Number(settings.range) || 12;
  const showNet = settings.net !== false;
  const data = useMemo(() => trimSeries(series.slice(-range), startMonth), [series, range, startMonth]);
  const last = data[data.length - 1];
  const chartSummary = last
    ? `Arus kas ${data.length} bulan terakhir. Bulan terbaru: pemasukan ${formatMoney(last.income)}, pengeluaran ${formatMoney(last.expense)}, selisih ${formatMoney(last.net)}.`
    : `Arus kas ${data.length} bulan terakhir.`;
  return (
    <WidgetShell
      title="Arus kas"
      titleTo="/laporan"
      link="Laporan"
      bodyClass="pt-4"
      sub={`${data.length} bulan terakhir`}
      actions={
        <div className="legend" aria-hidden>
          <span><i className="lg-inc" />Pemasukan</span>
          <span><i className="lg-exp" />Pengeluaran</span>
          {showNet && <span><i className="line lg-net" />Bersih</span>}
        </div>
      }
    >
      <ChartFigure summary={chartSummary}>
        <CashflowChart data={data.map((s) => ({ ...s, full: formatMonth(s.month) + (s.partial ? ' (berjalan sampai hari ini)' : '') }))} height={264} showNet={showNet} />
      </ChartFigure>
    </WidgetShell>
  );
}

const OTHER_ID = '__lainnya';

export function CompositionWidget({ settings }: WidgetProps) {
  const { b, from, asOf, month } = useDash();
  const kind = settings.kind === 'revenue' ? 'revenue' : 'expense';
  const [hoverCat, setHoverCat] = useState<string | null>(null);
  const cats = useMemo(() => categoryBreakdown(b, from, asOf, kind), [b, from, asOf, kind]);
  const word = kind === 'expense' ? 'pengeluaran' : 'pemasukan';
  const slices = useMemo(() => {
    const top = cats.list.slice(0, 5).map((c) => ({ id: c.account.id, name: c.account.name, value: c.value, share: c.share, color: c.account.color }));
    const rest = cats.list.slice(5);
    if (!rest.length) return top;
    return [...top, { id: OTHER_ID, name: `Lainnya (${rest.length})`, value: rest.reduce((s, c) => s + c.value, 0), share: rest.reduce((s, c) => s + c.share, 0), color: 'var(--text-4)' }];
  }, [cats]);
  const h = slices.find((c) => c.id === hoverCat);
  const topSlice = slices[0];
  const chartSummary = topSlice
    ? `Komposisi ${word} ${formatMonth(month)}: total ${formatMoney(cats.total)}, terbesar ${topSlice.name} (${formatPercent(topSlice.share, 0)}).`
    : `Komposisi ${word} ${formatMonth(month)}.`;

  return (
    <WidgetShell
      title={`Komposisi ${word}`}
      titleTo="/laporan?r=laba-rugi"
      link="Rinci"
      sub={formatMonth(month)}
      empty={cats.list.length === 0 && { icon: ChartPie, title: `Belum ada ${word}`, text: `${kind === 'expense' ? 'Pengeluaran' : 'Pemasukan'} bulan ini akan tampil di sini.` }}
    >
      <div className="donut-wrap">
        <ChartFigure summary={chartSummary}>
          <Donut
            size={176}
            data={slices}
            onHover={setHoverCat}
            active={hoverCat}
            center={
              <>
                <span className="muted fs-xs">{h ? h.name : `Total ${word}`}</span>
                <strong className="num money-val figure donut-figure">{formatMoney(h ? h.value : cats.total, { compact: true })}</strong>
                {h && <span className="muted fs-xs">{formatPercent(h.share)}</span>}
              </>
            }
          />
        </ChartFigure>
        <ul className="cat-legend" role="list">
          {slices.map((c) => (
            <li key={c.id}>
              <Link
                to={c.id === OTHER_ID ? '/laporan?r=laba-rugi' : `/transaksi?kategori=${c.id}&bulan=${month}`}
                className={`cat-leg${hoverCat && hoverCat !== c.id ? ' dim' : ''}`}
                title={`${c.name}: ${formatMoney(c.value)}`}
                onMouseEnter={() => setHoverCat(c.id)}
                onMouseLeave={() => setHoverCat(null)}
                onFocus={() => setHoverCat(c.id)}
                onBlur={() => setHoverCat(null)}
              >
                <span className="dot" style={{ '--c': c.color } as CSSProperties} aria-hidden />
                <span className="truncate grow">{c.name}</span>
                <span className="num muted">{formatPercent(c.share, 0)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </WidgetShell>
  );
}

type TxFilter = 'all' | 'review' | 'expense' | 'income';

export function RecentWidget({ settings }: WidgetProps) {
  const { b, today, compactWidth } = useDash();
  const nav = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const [filter, setFilter] = useState<TxFilter>('all');
  const count = Number(settings.count) || 5;
  const { recent, totalMatching, pendingCount } = useMemo(() => {
    const pending = b.data.transactions.filter((t) => !t.hidden && t.needsReview);
    const filtered = b.data.transactions.filter((t) => {
      if (t.hidden || t.type === 'opening' || t.date > today) return false;
      if (filter === 'review') return !!t.needsReview;
      if (filter === 'expense') return t.type === 'expense';
      if (filter === 'income') return t.type === 'income';
      return true;
    });
    return { recent: sortNewest(filtered, count), totalMatching: filtered.length, pendingCount: pending.length };
  }, [b, today, count, filter]);

  const filterLabel =
    filter === 'review'
      ? `Perlu ditinjau${pendingCount > 0 ? ` (${pendingCount})` : ''}`
      : filter === 'expense'
        ? 'Pengeluaran'
        : filter === 'income'
          ? 'Pemasukan'
          : 'Terbaru';

  const approveReview = (id: string, title: string) => {
    const hid = updateTransaction(id, { needsReview: undefined }, `Tandai ${title} sudah ditinjau`);
    if (hid) notify(`${title} ditandai sudah ditinjau`, hid);
  };

  return (
    <WidgetShell
      title="Transaksi"
      titleTo={filter === 'review' ? '/transaksi?tinjau=1' : '/transaksi'}
      link="Semua"
      sub={filterLabel}
      mobileSub={filterLabel}
      flush
      actions={
        <CardDropdown
          label={filterLabel}
          ariaLabel="Saring transaksi terbaru"
          mobileSheetTitle="Transaksi"
          items={[
            { heading: 'Tampilkan' },
            { label: 'Terbaru', role: 'radio', checked: filter === 'all', onSelect: () => setFilter('all') },
            { label: `Perlu ditinjau${pendingCount > 0 ? ` (${pendingCount})` : ''}`, role: 'radio', checked: filter === 'review', onSelect: () => setFilter('review') },
            { label: 'Pengeluaran', role: 'radio', checked: filter === 'expense', onSelect: () => setFilter('expense') },
            { label: 'Pemasukan', role: 'radio', checked: filter === 'income', onSelect: () => setFilter('income') },
            { separator: true },
            { label: 'Lihat semua transaksi', onSelect: () => nav('/transaksi') },
          ]}
        />
      }
      empty={
        recent.length === 0 &&
        (filter === 'review'
          ? {
              icon: CircleCheck,
              tone: 'green',
              title: 'Semua sudah ditinjau!',
              text: 'Transaksi bertanda perlu ditinjau akan muncul di sini.',
              action: (
                <Button size="sm" onClick={() => nav('/transaksi')}>
                  Lihat semua transaksi
                </Button>
              ),
            }
          : {
              icon: CreditCard,
              title: 'Belum ada transaksi',
              text: 'Catat transaksi pertama agar riwayat muncul di sini.',
              action: (
                <Button size="sm" icon={Plus} onClick={() => openTx()}>
                  Tambah transaksi
                </Button>
              ),
            })
      }
      after={
        compactWidth && recent.length > 0 && totalMatching > recent.length ? (
          <div className="mn-card-foot">
            <Link to={filter === 'review' ? '/transaksi?tinjau=1' : '/transaksi'} className="mn-foot-btn">
              Lihat semua {totalMatching.toLocaleString('id-ID')} transaksi
            </Link>
          </div>
        ) : undefined
      }
    >
      <ul className="mn-tx-list" role="list">
        {recent.map((t) => {
          const parent = t.parentId ? b.txById.get(t.parentId) : undefined;
          const v = txView(t, b.acc, parent);
          const cat = t.categoryId ? b.acc.get(t.categoryId) : undefined;
          const catLabel = cat?.name ?? v.kind;
          const signText = v.sign === 1 ? '+' : '';
          const dotStyle: CSSProperties = { '--c': cat?.color ?? v.color } as CSSProperties;
          const title = txMerchant(t);
          return (
            <li key={t.id} className="mn-tx-item-wrap">
              <button type="button" className="mn-tx-row" onClick={() => nav(`/transaksi?tx=${t.id}`)}>
                <IconTile icon={v.icon} color={v.color} round size="xs" />
                <span className="mn-tx-name truncate">{title}</span>
                <span className="mn-tx-cat truncate">
                  <span className="mn-tx-cat-dot" style={dotStyle} aria-hidden />
                  <span className="truncate">{catLabel}</span>
                </span>
                <span className={`mn-tx-amt num money-val${v.sign === 1 ? ' pos' : ''}`}>
                  {signText}{formatMoney(v.amount)}
                </span>
              </button>
              {filter === 'review' && t.needsReview && (
                <button
                  type="button"
                  className="mn-tx-approve"
                  onClick={() => approveReview(t.id, title)}
                  aria-label={`Tandai ${title} sudah ditinjau`}
                >
                  <Check aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </WidgetShell>
  );
}

export function WalletsWidget({ settings }: WidgetProps) {
  const { b, asOf } = useDash();
  const hideZero = settings.hideZero === true;
  const wallets = useMemo(
    () => walletBalances(b, asOf).filter((w) => (hideZero ? !isZero(w.balance) : !w.account.archived || !isZero(w.balance))),
    [b, asOf, hideZero],
  );
  const liquid = wallets.reduce((s, w) => s + (w.account.subtype === 'credit_card' ? -w.balance : w.balance), 0);

  return (
    <WidgetShell title="Akun" titleTo="/dompet" link="Semua" sub={`Per ${formatDate(asOf)}`} bodyClass="list-body">
      <ul className="w-list" role="list">
        {wallets.map((w) => {
          const v = w.account.subtype === 'credit_card' ? -w.balance : w.balance;
          return (
            <li key={w.account.id}>
              <Link to={`/buku-besar?akun=${w.account.id}`} className="mini-row">
                <IconTile icon={w.account.icon} color={w.account.color} size="sm" />
                <span className="truncate grow">{w.account.name}</span>
                <Money value={v} className={v < -0.004 ? 'neg' : ''} />
                <ChevronRight className="mn-row-chev" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      {wallets.length <= 1 && (
        <Link to="/dompet" className="dash-empty-row">
          <span className="row">
            <Layers size={15} aria-hidden /> Tambah akun bank, kas, atau dompet digital
          </span>
          <ChevronRight size={15} aria-hidden />
        </Link>
      )}
      <div className="mini-total">
        <span>Total kas &amp; bank</span>
        <Money value={liquid} className={liquid < -0.004 ? 'neg' : ''} />
      </div>
    </WidgetShell>
  );
}

type BudgetViewMode = 'summary' | 'used' | 'code';

export function BudgetsWidget({ settings }: WidgetProps) {
  const { b, from, to, asOf, month, today, isCurrent, compact, series } = useDash();
  const nav = useNavigate();
  const [viewMode, setViewMode] = useState<BudgetViewMode>(() =>
    settings.sort === 'code' ? 'code' : settings.view === 'categories' ? 'used' : 'summary',
  );
  const count = Number(settings.count) || 3;
  const all = useMemo(() => budgetVsActual(b, from, to, asOf).filter((l) => l.kind === 'expense' || l.activeInPeriod), [b, from, to, asOf]);
  const summary = useMemo(() => budgetSummary(all), [all]);
  const budgets = useMemo(() => {
    const list = viewMode === 'code' ? [...all].sort((x, y) => compareCode(x.sortCode, y.sortCode)) : all;
    return list.slice(0, count);
  }, [all, viewMode, count]);

  const cur = series[series.length - 1];
  const prev3 = series.slice(-4, -1).filter((m) => m.income > 0);
  const avgInc = prev3.length > 0 ? round2(prev3.reduce((s, m) => s + m.income, 0) / prev3.length) : cur.income;
  const consumerBgt = useMemo(() => consumerMonthlyBudget(b.data, month), [b.data, month]);
  const plannedIncome = consumerBgt.plannedIncome > 0 ? consumerBgt.plannedIncome : Math.max(cur.income, avgInc, summary.totalBudget);
  const netSaved = round2(Math.max(0, cur.income - cur.expense));
  const plannedSavings = round2(Math.max(0, plannedIncome - consumerBgt.plannedExpense));

  const dayNum = Number(today.slice(8));
  const dayShare = isCurrent ? dayNum / Number(to.slice(8)) : 1;
  const modeLabel =
    viewMode === 'summary' ? 'Ringkasan' : viewMode === 'code' ? 'Urutan kategori' : 'Per kategori';
  const expUsed = summary.totalBudget > 0 ? summary.totalActual / summary.totalBudget : 0;
  const expStatus = budgetStatus(expUsed, dayShare);
  const expRem = round2(summary.totalBudget - summary.totalActual);
  const incUsed = plannedIncome > 0 ? cur.income / plannedIncome : 0;
  const savTarget = plannedSavings > 0 ? plannedSavings : plannedIncome * 0.2;
  const savUsed = savTarget > 0 ? netSaved / savTarget : 0;

  return (
    <WidgetShell
      title="Anggaran"
      titleTo={budgetPageUrl(month)}
      link="Kelola"
      sub={formatMonth(month)}
      flush
      actions={
        <CardDropdown
          label={modeLabel}
          ariaLabel="Tampilan anggaran"
          mobileSheetTitle="Tampilan anggaran"
          items={[
            { label: 'Ringkasan', role: 'radio', checked: viewMode === 'summary', onSelect: () => setViewMode('summary') },
            { label: 'Per kategori (terpakai)', role: 'radio', checked: viewMode === 'used', onSelect: () => setViewMode('used') },
            { label: 'Per kategori (urutan)', role: 'radio', checked: viewMode === 'code', onSelect: () => setViewMode('code') },
            { separator: true },
            { label: 'Buka halaman Anggaran', onSelect: () => nav(budgetPageUrl(month)) },
          ]}
        />
      }
      empty={
        all.length === 0 && {
          icon: MapFold,
          tone: 'pink',
          title: 'Kendalikan pengeluaran Anda',
          text: 'Tetapkan batas anggaran agar posisi keuangan selalu jelas.',
          action: (
            <Button size="sm" onClick={() => nav(budgetPageUrl(month))}>
              Buat anggaran
            </Button>
          ),
        }
      }
    >
      {viewMode === 'summary' ? (
        <ul className="mn-budget-list" role="list">
          <li>
            <Link to={`/transaksi?tipe=in&bulan=${month}`} className="mn-budget-row">
              <div className="mn-budget-top">
                <span className="mn-budget-name">Pemasukan</span>
                <span className="mn-budget-cap num">
                  <span className="money-val">{shortMoney(plannedIncome, compact)}</span> perkiraan
                </span>
              </div>
              <Progress value={incUsed} thin color="var(--pos)" label="Realisasi pemasukan bulan ini" />
              <div className="mn-budget-bot">
                <span className="mn-budget-spent num">
                  <strong className="money-val">{shortMoney(cur.income, compact)}</strong> diterima
                </span>
                <span className="mn-budget-rem num pos">
                  {cur.income >= plannedIncome ? (
                    'Tercapai'
                  ) : (
                    <>
                      <strong className="money-val">{shortMoney(round2(plannedIncome - cur.income), compact)}</strong> tersisa
                    </>
                  )}
                </span>
              </div>
            </Link>
          </li>

          <li>
            <Link to={budgetPageUrl(month)} className="mn-budget-row">
              <div className="mn-budget-top">
                <span className="mn-budget-name">Pengeluaran</span>
                <span className="mn-budget-cap num">
                  <span className="money-val">{shortMoney(summary.totalBudget, compact)}</span> dianggarkan
                </span>
              </div>
              <div title={isCurrent ? `Laju bulan berjalan: hari ke-${dayNum} (${formatPercent(dayShare, 0)})` : undefined}>
                <Progress
                  value={expUsed}
                  thin
                  color={expStatus === 'over' ? 'var(--neg)' : expStatus === 'warn' ? 'var(--warn)' : 'var(--pos)'}
                  marker={isCurrent ? dayShare : undefined}
                  label="Total pengeluaran terhadap anggaran"
                />
              </div>
              <div className="mn-budget-bot">
                <span className="mn-budget-spent num">
                  <strong className="money-val">{shortMoney(summary.totalActual, compact)}</strong> terpakai
                </span>
                {expStatus === 'over' ? (
                  <span className="mn-budget-rem num neg">
                    <TriangleAlert className="mn-st-ico" aria-hidden />
                    Lebih <strong className="money-val">{shortMoney(Math.abs(expRem), compact)}</strong>
                  </span>
                ) : (
                  <span className={`mn-budget-rem num ${expStatus === 'warn' ? 'warn' : 'pos'}`}>
                    <strong className="money-val">{shortMoney(expRem, compact)}</strong> tersisa
                  </span>
                )}
              </div>
            </Link>
          </li>

          <li>
            <Link to="/target" className="mn-budget-row">
              <div className="mn-budget-top">
                <span className="mn-budget-name">Tabungan</span>
                <span className="mn-budget-cap num">
                  <span className="money-val">{shortMoney(savTarget, compact)}</span> direncanakan
                </span>
              </div>
              <Progress value={savUsed} thin color="var(--teal)" label="Progres tabungan bulan ini" />
              <div className="mn-budget-bot">
                <span className="mn-budget-spent num">
                  <strong className="money-val">{shortMoney(netSaved, compact)}</strong> ditabung
                </span>
                <span className="mn-budget-rem num mn-budget-teal">
                  {netSaved >= savTarget && savTarget > 0 ? (
                    'Tercapai'
                  ) : (
                    <>
                      <strong className="money-val">{shortMoney(round2(Math.max(0, savTarget - netSaved)), compact)}</strong> tersisa
                    </>
                  )}
                </span>
              </div>
            </Link>
          </li>
        </ul>
      ) : (
        <ul className="mn-budget-list" role="list">
          {budgets.map((bl) => {
            const rem = round2(bl.budget - bl.actual);
            const st = budgetStatus(bl.used, dayShare);
            const barColor = st === 'over' ? 'var(--neg)' : st === 'warn' ? 'var(--warn)' : 'var(--pos)';
            const dotStyle = { '--c': bl.color } as CSSProperties;
            return (
              <li key={bl.key}>
                <Link to={budgetDetailUrl(bl.key, month)} className="mn-budget-row">
                  <div className="mn-budget-top">
                    <span className="mn-budget-head">
                      <span className="mn-tx-cat-dot" style={dotStyle} aria-hidden />
                      <span className="mn-budget-name truncate">{bl.label}</span>
                    </span>
                    <span className="mn-budget-cap num">
                      <span className="money-val">{shortMoney(bl.budget, compact)}</span> dianggarkan
                    </span>
                  </div>
                  <div title={isCurrent ? `Laju bulan berjalan: hari ke-${dayNum} (${formatPercent(dayShare, 0)})` : undefined}>
                    <Progress
                      value={bl.used}
                      thin
                      color={barColor}
                      marker={isCurrent ? dayShare : undefined}
                      label={`Anggaran ${bl.label} terpakai`}
                    />
                  </div>
                  <div className="mn-budget-bot">
                    <span className="mn-budget-spent num">
                      <strong className="money-val">{shortMoney(bl.actual, compact)}</strong> terpakai
                    </span>
                    {st === 'over' ? (
                      <span className="mn-budget-rem num neg">
                        <TriangleAlert className="mn-st-ico" aria-hidden />
                        Lebih <strong className="money-val">{shortMoney(Math.abs(rem), compact)}</strong>
                      </span>
                    ) : st === 'warn' ? (
                      <span className="mn-budget-rem num warn">
                        <strong className="money-val">{shortMoney(rem, compact)}</strong> tersisa
                      </span>
                    ) : (
                      <span className="mn-budget-rem num pos">
                        <strong className="money-val">{shortMoney(rem, compact)}</strong> tersisa
                      </span>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </WidgetShell>
  );
}

export function DebtsWidget() {
  const { b, today } = useDash();
  const debts = useMemo(() => debtInfos(b.data, today).filter((d) => d.remaining > 0.005), [b, today]);
  const { pay, rec } = sumDebts(debts);
  const upcoming = debts
    .filter((d) => d.tx.dueDate)
    .sort((x, y) => (x.tx.dueDate! < y.tx.dueDate! ? -1 : 1))
    .slice(0, 3);

  return (
    <WidgetShell title="Hutang & piutang" titleTo="/hutang-piutang" link="Detail" sub="Saldo berjalan">
      <div className="dp-split">
        {(
          [
            ['Hutang', 'payable', Handshake, pay],
            ['Piutang', 'receivable', HandCoins, rec],
          ] as const
        ).map(([label, tabKey, Icon, val]) => (
          <Link key={label} to={debtTabUrl(tabKey)} className="dp-box dp-box-link">
            <span className="dp-box-head">
              <span className="kpi-label">
                <Icon size={14} aria-hidden /> {label}
              </span>
              <ChevronRight className="mn-row-chev" aria-hidden />
            </span>
            <Money value={val} className="dp-val" />
          </Link>
        ))}
      </div>
      <div className="label-caps due-label">Jatuh tempo terdekat</div>
      {upcoming.length === 0 ? (
        <div className="muted fs-sm">Tidak ada tagihan yang menunggu.</div>
      ) : (
        <ul className="w-list" role="list">
          {upcoming.map((d) => (
            <li key={d.tx.id}>
              <DueRow d={d} today={today} />
            </li>
          ))}
        </ul>
      )}
    </WidgetShell>
  );
}

export function DueRow({ d, today, showKind }: { d: ReturnType<typeof debtInfos>[number]; today: string; showKind?: boolean }) {
  const days = daysBetween(today, d.tx.dueDate!);
  const isPay = d.kind === 'payable';
  return (
    <Link to={debtDetailUrl(d.tx.id)} className="mini-row">
      <IconTile icon={isPay ? 'handshake' : 'hand-coins'} color={isPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'} size="sm" />
      <span className="col grow items-start min-w-0">
        <span className="truncate mini-title">{d.tx.contact || '—'}</span>
        <span className="muted fs-xs">
          {showKind ? `${isPay ? 'Bayar hutang' : 'Tagih piutang'} · ` : ''}
          {relativeDay(d.tx.dueDate!, today)}
        </span>
      </span>
      <span className="col items-end mini-end">
        <Money value={d.remaining} />
        <Badge tone={days < 0 ? 'neg' : days <= 7 ? 'warn' : 'default'}>
          {days < 0 ? `${-days} hari lewat` : days === 0 ? 'Hari ini' : `${days} hari lagi`}
        </Badge>
      </span>
      <ChevronRight className="mn-row-chev" aria-hidden />
    </Link>
  );
}

export function HealthWidget() {
  const { b, from, asOf } = useDash();
  const rs = useMemo(() => ratios(b, { from: startOfMonth(addMonths(from, -2)), to: asOf, label: '' }), [b, from, asOf]);
  const health = (['savings_rate', 'emergency_fund', 'debt_to_asset', 'current_ratio'] as const)
    .map((id) => rs.find((r) => r.id === id))
    .filter((r): r is (typeof rs)[number] => Boolean(r));
  const hasAny = health.some((r) => r.value !== null);

  return (
    <WidgetShell
      title="Kesehatan keuangan"
      titleTo="/laporan?r=rasio"
      link="Rasio"
      sub="3 bulan terakhir"
      empty={
        !hasAny && {
          icon: ChartLine,
          title: 'Belum cukup data rasio',
          text: 'Tingkat tabungan, dana darurat, dan rasio hutang terhitung setelah ada pemasukan dan pengeluaran.',
        }
      }
    >
      <ul className="health" role="list">
        {health.map((r) => (
          <li key={r.name}>
            <Link to="/laporan?r=rasio" className={`health-item health-link st-${r.status}`}>
              <span className="h-dot" aria-hidden />
              <span className="grow min-w-0">
                <span className="h-name">{r.name}</span>
                <span className="h-bench">Sasaran {r.benchmark}</span>
              </span>
              <strong className="num">{formatRatio(r.value, r.unit)}</strong>
              <ChevronRight className="mn-row-chev" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </WidgetShell>
  );
}
