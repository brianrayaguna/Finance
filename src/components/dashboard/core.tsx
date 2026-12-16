import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus, ChevronDown, ChevronRight, Handshake, HandCoins,
  Receipt, Wallet, ChartLine, BookOpen,
} from '../../lib/glyphs';
import { usePrefs, useUI } from '../../store/ui';
import { compareCode } from '../../accounting/coa';
import { budgetSummary, budgetVsActual, categoryBreakdown, dailyExpense, debtInfos, ratios, walletBalances, type MonthPoint } from '../../accounting/reports';
import { KPI_LABEL, type KpiMetric } from '../../app/dashboardLayout';
import { addMonths, daysBetween, formatDate, formatMoney, formatMonth, formatPercent, formatRatio, isZero, relativeDay, round2, startOfMonth } from '../../lib/format';
import { AnimatedMoney, Badge, Button, IconTile, Money, Progress } from '../ui/primitives';
import { Menu, type MenuItem } from '../ui/Popover';
import { CashflowChart, Donut, SpendingComparisonChart, TrendArea } from '../charts/Charts';
import { txFlow, txView } from '../tx/txDisplay';
import {
  Delta, Spark, WidgetShell, budgetBarColor, shortMoney, sortNewest, sumDebts, trimSeries, useDash,
  type DashData, type WidgetProps,
} from './common';

export function CardDropdown({ label, items, ariaLabel }: { label: string; items: MenuItem[]; ariaLabel: string }) {
  return (
    <Menu
      placement="bottom-end"
      minWidth={196}
      ariaLabel={ariaLabel}
      items={items}
      trigger={(p) => (
        <button type="button" className="mn-select-btn" {...p} aria-label={ariaLabel}>
          <span>{label}</span>
          <ChevronDown className="mn-select-chev" aria-hidden />
        </button>
      )}
    />
  );
}

const NW_RANGES = [
  { key: 3, label: '3 bulan' },
  { key: 6, label: '6 bulan' },
  { key: 12, label: '1 tahun' },
  { key: 0, label: 'Semua' },
] as const;

export function HeroWidget({ settings }: WidgetProps) {
  const { series, pos, prevPos, compact, startMonth, width } = useDash();
  const [rangeKey, setRangeKey] = useState<number>(() => Number(settings.range) || 12);
  const data = useMemo(() => {
    const sliced = rangeKey > 0 ? series.slice(-rangeKey) : series;
    return trimSeries(sliced, startMonth);
  }, [series, rangeKey, startMonth]);
  const hasHistory = useMemo(() => data.some((s) => Math.abs(s.netWorth) > 0.004), [data]);
  const activeRange = NW_RANGES.find((r) => r.key === rangeKey) ?? NW_RANGES[2];
  const diff = round2(pos.netWorth - prevPos.netWorth);
  const showDelta = !isZero(diff) && !isZero(prevPos.netWorth);
  const deltaUp = diff > 0;

  return (
    <div className="card mn-card hero-card">
      <div className="mn-head">
        <div className="mn-head-lead">
          <div className="mn-nw-headline">
            <h2 className={`mn-nw-val${pos.netWorth < 0 ? ' is-neg' : ''}`}>
              <AnimatedMoney value={pos.netWorth} compact={compact && Math.abs(pos.netWorth) >= 1e9} />
              <span className="mn-nw-suffix"> kekayaan bersih</span>
            </h2>
            {showDelta && (
              <span className={`mn-nw-delta num ${deltaUp ? 'pos' : 'neg'}`}>
                {deltaUp ? '↑' : '↓'} <span className="money-val">{shortMoney(Math.abs(diff), compact)}</span>
              </span>
            )}
          </div>
          {settings.split === true && (
            <div className="mn-nw-meta">
              <span>
                Aset <strong className="money-val num">{shortMoney(pos.assets, compact)}</strong>
              </span>
              <span aria-hidden>·</span>
              <span>
                Hutang <strong className="money-val num">{shortMoney(pos.liabilities, compact)}</strong>
              </span>
            </div>
          )}
        </div>
        <CardDropdown
          label={activeRange.label}
          ariaLabel="Rentang waktu kekayaan bersih"
          items={NW_RANGES.map((r) => ({
            label: r.label,
            checked: rangeKey === r.key,
            onSelect: () => setRangeKey(r.key),
          }))}
        />
      </div>

      <div className="mn-body">
        {hasHistory ? (
          <div className="mn-chart">
            <TrendArea
              data={data.map((s) => ({ label: s.label, full: formatMonth(s.month), nw: s.netWorth }))}
              dataKey="nw"
              height={width < 560 ? 176 : 224}
              label="Kekayaan bersih"
              color="var(--chart-nw)"
              showAxis
              showYAxis
            />
          </div>
        ) : (
          <div className="hero-chart-empty">
            <ChartLine aria-hidden />
            <span>Tren kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
          </div>
        )}
      </div>
    </div>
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
        return { value: null, prev: null, foot: <Link to="/anggaran" className="kpi-note link">Tetapkan anggaran</Link> };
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

function MonthlySpendingCard() {
  const d = useDash();
  const nav = useNavigate();
  const cur = d.series[d.series.length - 1];

  const comparison = useMemo(() => {
    const curMap = dailyExpense(d.b, d.from, d.asOf);
    const prevMap = dailyExpense(d.b, d.prevFrom, d.prevTo);
    const curDays = Number(d.to.slice(8, 10));
    const prevDays = Number(d.prevTo.slice(8, 10));
    const totalDays = Math.max(curDays, prevDays);
    const curLimit = Number(d.asOf.slice(8, 10));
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
      points.push({
        label: `Hari ${day}`,
        full: `Total Pengeluaran s.d. Hari ${day}`,
        current: curVal,
        prev: runPrev,
      });
    }
    return points;
  }, [d.b, d.from, d.to, d.asOf, d.month, d.prevFrom, d.prevTo]);

  const hasAny = comparison.some((p) => (p.current ?? 0) > 0.004 || p.prev > 0.004);
  const lastPoint = [...comparison].reverse().find((p) => p.current !== undefined);
  const endLabel = lastPoint?.current ? formatMoney(lastPoint.current, { compact: true }) : undefined;

  return (
    <div className="card mn-card">
      <div className="mn-head">
        <div className="mn-head-inline">
          <h2 className="card-title">Pengeluaran</h2>
          <span className="mn-head-sub">
            <span className="money-val num">{shortMoney(cur.expense, d.compact)}</span> bulan ini
          </span>
        </div>
        <CardDropdown
          label="Bulan ini vs. bulan lalu"
          ariaLabel="Mode perbandingan pengeluaran"
          items={[
            { label: 'Bulan ini vs. bulan lalu', checked: true, onSelect: () => {} },
            { separator: true },
            { label: 'Lihat laporan pengeluaran', onSelect: () => nav('/laporan?r=laba-rugi') },
            { label: 'Buka semua transaksi', onSelect: () => nav('/transaksi') },
          ]}
        />
      </div>

      <div className="mn-body">
        {hasAny ? (
          <>
            <div className="mn-chart">
              <SpendingComparisonChart
                data={comparison}
                height={d.width < 560 ? 172 : 214}
                currentLabel="Bulan ini"
                prevLabel="Bulan lalu"
                endLabel={endLabel}
              />
            </div>
            <div className="mn-spend-legend" aria-hidden>
              <span>
                <i className="mn-lg-prev" />
                Bulan lalu
              </span>
              <span>
                <i className="mn-lg-cur" />
                Bulan ini
              </span>
            </div>
          </>
        ) : (
          <div className="hero-chart-empty">
            <ChartLine aria-hidden />
            <span>Belum ada pengeluaran di {formatMonth(d.month)}.</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function KpiWidget({ layout }: WidgetProps) {
  const mode = usePrefs((s) => s.mode);
  const d = useDash();
  const phone = d.width < 560;
  const budget = useMemo(() => {
    const sum = budgetSummary(budgetVsActual(d.b, d.from, d.to, d.asOf));
    return { budget: sum.totalBudget, actual: sum.totalActual, over: sum.overCount };
  }, [d.b, d.from, d.to, d.asOf]);

  if (mode === 'simple') return <MonthlySpendingCard />;

  return (
    <div className="kpi-grid">
      {layout.kpi.map((k) => {
        const color = KPI_COLOR[k];
        const v = kpiValue(k, d, budget);
        const neg = v.value !== null && v.value < -0.004 && k !== 'liabilities';
        return (
          <div key={k} className="card kpi">
            <h2 className="kpi-label">{KPI_LABEL[k]}</h2>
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
          </div>
        );
      })}
    </div>
  );
}

export function CashflowWidget({ settings }: WidgetProps) {
  const { series, startMonth } = useDash();
  const mode = usePrefs((s) => s.mode);
  const range = Number(settings.range) || 12;
  const showNet = settings.net !== false;
  const data = useMemo(() => trimSeries(series.slice(-range), startMonth), [series, range, startMonth]);
  return (
    <WidgetShell
      title="Arus kas"
      bodyClass="pt-4"
      sub={
        mode === 'simple' ? (
          `${data.length} bulan terakhir`
        ) : (
          <>
            {data.length} bulan terakhir,{' '}
            <span title="Belanja & pemasukan harian dicatat saat uang bergerak. Penyusutan, piutang, dan hutang kredit diakui secara akrual. Bunga pinjaman diakui saat dibayar.">akrual sebagian</span>
          </>
        )
      }
      actions={
        <div className="legend" aria-hidden>
          <span><i className="lg-inc" />Pemasukan</span>
          <span><i className="lg-exp" />Pengeluaran</span>
          {showNet && <span><i className="line lg-net" />Bersih</span>}
        </div>
      }
    >
      <CashflowChart data={data.map((s) => ({ ...s, full: formatMonth(s.month) + (s.partial ? ' (berjalan sampai hari ini)' : '') }))} height={264} showNet={showNet} />
    </WidgetShell>
  );
}

const OTHER_ID = '__lainnya';

export function CompositionWidget({ settings }: WidgetProps) {
  const { b, from, asOf, month } = useDash();
  const nav = useNavigate();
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

  return (
    <WidgetShell
      title={`Komposisi ${word}`}
      sub={formatMonth(month)}
      to="/laporan?r=laba-rugi"
      link="Rinci"
      empty={cats.list.length === 0 && { icon: Receipt, title: `Belum ada ${word}`, text: `${kind === 'expense' ? 'Pengeluaran' : 'Pemasukan'} bulan ini akan tampil di sini.` }}
    >
      <div className="donut-wrap">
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
        <div className="cat-legend">
          {slices.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`cat-leg${hoverCat && hoverCat !== c.id ? ' dim' : ''}`}
              title={`${c.name}: ${formatMoney(c.value)}`}
              onMouseEnter={() => setHoverCat(c.id)}
              onMouseLeave={() => setHoverCat(null)}
              onFocus={() => setHoverCat(c.id)}
              onBlur={() => setHoverCat(null)}
              onClick={() => nav(c.id === OTHER_ID ? '/laporan?r=laba-rugi' : `/transaksi?kategori=${c.id}&bulan=${month}`)}
            >
              <span className="dot" style={{ '--c': c.color } as CSSProperties} />
              <span className="truncate grow">{c.name}</span>
              <span className="num muted">{formatPercent(c.share, 0)}</span>
            </button>
          ))}
        </div>
      </div>
    </WidgetShell>
  );
}

type TxFilter = 'all' | 'expense' | 'income';

export function RecentWidget({ settings }: WidgetProps) {
  const { b, today } = useDash();
  const nav = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [filter, setFilter] = useState<TxFilter>('all');
  const count = Number(settings.count) || 5;
  const recent = useMemo(() => {
    const filtered = b.data.transactions.filter((t) => {
      if (t.date > today) return false;
      if (filter === 'expense') return t.type === 'expense';
      if (filter === 'income') return t.type === 'income';
      return true;
    });
    return sortNewest(filtered, count);
  }, [b, today, count, filter]);

  const filterLabel = filter === 'expense' ? 'Pengeluaran' : filter === 'income' ? 'Pemasukan' : 'Semua transaksi';

  return (
    <div className="card mn-card">
      <div className="mn-head">
        <div className="mn-head-inline">
          <h2 className="card-title">Transaksi</h2>
          <span className="mn-head-sub">Terbaru</span>
        </div>
        <CardDropdown
          label={filterLabel}
          ariaLabel="Saring transaksi terbaru"
          items={[
            { label: 'Semua transaksi', checked: filter === 'all', onSelect: () => setFilter('all') },
            { label: 'Pengeluaran', checked: filter === 'expense', onSelect: () => setFilter('expense') },
            { label: 'Pemasukan', checked: filter === 'income', onSelect: () => setFilter('income') },
            { separator: true },
            { label: 'Lihat semua transaksi', onSelect: () => nav('/transaksi') },
          ]}
        />
      </div>

      <div className={recent.length === 0 ? 'mn-body' : 'mn-body is-list'}>
        {recent.length === 0 ? (
          <div className="mn-empty">
            <Receipt aria-hidden />
            <strong>Belum ada transaksi</strong>
            <p>Catat pemasukan atau pengeluaran untuk memantau aktivitas Anda di sini.</p>
            <Button size="sm" icon={Plus} onClick={() => openTx()}>
              Tambah transaksi
            </Button>
          </div>
        ) : (
          <div className="mn-tx-list">
            {recent.map((t) => {
              const parent = t.parentId ? b.txById.get(t.parentId) : undefined;
              const v = txView(t, b.acc, parent);
              const cat = t.categoryId ? b.acc.get(t.categoryId) : undefined;
              const catLabel = cat?.name ?? v.kind;
              const signText = v.sign === 1 ? '+' : '';
              return (
                <button key={t.id} type="button" className="mn-tx-row" onClick={() => editTx(t)}>
                  <IconTile icon={v.icon} color={v.color} size="sm" />
                  <span className="mn-tx-name truncate">{v.title}</span>
                  <span className="mn-tx-cat truncate">
                    <span className="mn-tx-cat-dot" style={{ '--c': cat?.color ?? v.color } as CSSProperties} aria-hidden />
                    <span className="truncate">{catLabel}</span>
                  </span>
                  <span className={`mn-tx-amt num money-val${v.sign === 1 ? ' pos' : ''}`}>
                    {signText}{formatMoney(v.amount)}
                  </span>
                  <ChevronRight className="mn-tx-chev" aria-hidden />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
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
    <WidgetShell title="Akun" sub={`Per ${formatDate(asOf)}`} to="/dompet" link="Semua" bodyClass="list-body">
      {wallets.map((w) => {
        const v = w.account.subtype === 'credit_card' ? -w.balance : w.balance;
        return (
          <Link key={w.account.id} to={`/buku-besar?akun=${w.account.id}`} className="mini-row">
            <IconTile icon={w.account.icon} color={w.account.color} size="sm" />
            <span className="truncate grow">{w.account.name}</span>
            <Money value={v} className={v < -0.004 ? 'neg' : ''} />
          </Link>
        );
      })}
      {wallets.length <= 1 && (
        <Link to="/dompet" className="dash-empty-row">
          <span className="row">
            <Wallet size={15} aria-hidden /> Tambah rekening bank atau dompet digital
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

export function BudgetsWidget({ settings }: WidgetProps) {
  const { b, from, to, asOf, month, today, compact } = useDash();
  const nav = useNavigate();
  const [sortMode, setSortMode] = useState<'used' | 'code'>(() => (settings.sort === 'code' ? 'code' : 'used'));
  const count = Number(settings.count) || 3;
  const all = useMemo(() => budgetVsActual(b, from, to, asOf).filter((l) => l.kind === 'expense' || l.activeInPeriod), [b, from, to, asOf]);
  const budgets = useMemo(() => {
    const list = sortMode === 'code' ? [...all].sort((x, y) => compareCode(x.sortCode, y.sortCode)) : all;
    return list.slice(0, count);
  }, [all, sortMode, count]);
  const dayShare = month === today.slice(0, 7) ? Number(today.slice(8)) / Number(to.slice(8)) : 1;

  return (
    <div className="card mn-card">
      <div className="mn-head">
        <div className="mn-head-inline">
          <h2 className="card-title">Anggaran</h2>
          <span className="mn-head-sub">{formatMonth(month)}</span>
        </div>
        <CardDropdown
          label="Pengeluaran"
          ariaLabel="Tampilan anggaran"
          items={[
            { label: 'Paling terpakai', checked: sortMode === 'used', onSelect: () => setSortMode('used') },
            { label: 'Urutan kategori', checked: sortMode === 'code', onSelect: () => setSortMode('code') },
            { separator: true },
            { label: 'Buka halaman Anggaran', onSelect: () => nav('/anggaran') },
          ]}
        />
      </div>

      <div className="mn-body">
        {budgets.length === 0 ? (
          <div className="mn-empty">
            <BookOpen aria-hidden />
            <strong>Belum ada anggaran bulan ini</strong>
            <p>Tetapkan batas pengeluaran per kategori agar ringkasan bulanan Anda tampil di sini.</p>
            <Button size="sm" onClick={() => nav('/anggaran')}>
              Buat anggaran saya
            </Button>
          </div>
        ) : (
          <div className="mn-budget-list">
            {budgets.map((bl) => {
              const rem = round2(bl.budget - bl.actual);
              const over = rem < -0.004;
              return (
                <button key={bl.key} type="button" className="mn-budget-row" onClick={() => nav('/anggaran')}>
                  <div className="mn-budget-top">
                    <span className="mn-budget-name truncate">{bl.label}</span>
                    <span className="mn-budget-cap num">
                      Anggaran <span className="money-val">{shortMoney(bl.budget, compact)}</span>
                    </span>
                  </div>
                  <Progress
                    value={bl.used}
                    color={over ? 'var(--neg)' : 'var(--pos)'}
                    marker={dayShare}
                    label={`Anggaran ${bl.label} terpakai`}
                  />
                  <div className="mn-budget-bot">
                    <span className="mn-budget-spent num">
                      <strong className="money-val">{shortMoney(bl.actual, compact)}</strong> terpakai
                    </span>
                    <span className={`mn-budget-rem num ${over ? 'neg' : 'pos'}`}>
                      <strong className="money-val">{shortMoney(rem, compact)}</strong> tersisa
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function DebtsWidget() {
  const { b, today } = useDash();
  const nav = useNavigate();
  const debts = useMemo(() => debtInfos(b.data, today).filter((d) => d.remaining > 0.005), [b, today]);
  const { pay, rec } = sumDebts(debts);
  const upcoming = debts
    .filter((d) => d.tx.dueDate)
    .sort((x, y) => (x.tx.dueDate! < y.tx.dueDate! ? -1 : 1))
    .slice(0, 3);

  return (
    <WidgetShell title="Hutang & piutang" sub="Saldo berjalan" to="/hutang-piutang" link="Detail">
      <div className="dp-split">
        {([['Hutang', Handshake, pay], ['Piutang', HandCoins, rec]] as const).map(([label, Icon, val]) => (
          <div key={label} className="dp-box">
            <span className="kpi-label">
              <Icon size={14} aria-hidden /> {label}
            </span>
            <Money value={val} className="dp-val" />
          </div>
        ))}
      </div>
      <div className="label-caps due-label">Jatuh tempo terdekat</div>
      {upcoming.length === 0 ? (
        <div className="muted fs-sm">Tidak ada tagihan yang menunggu.</div>
      ) : (
        upcoming.map((d) => <DueRow key={d.tx.id} d={d} today={today} onClick={() => nav('/hutang-piutang')} />)
      )}
    </WidgetShell>
  );
}

export function DueRow({ d, today, onClick, showKind }: { d: ReturnType<typeof debtInfos>[number]; today: string; onClick: () => void; showKind?: boolean }) {
  const days = daysBetween(today, d.tx.dueDate!);
  const isPay = d.kind === 'payable';
  return (
    <button type="button" className="mini-row" onClick={onClick}>
      <IconTile icon={isPay ? 'handshake' : 'hand-coins'} color={isPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'} size="sm" />
      <span className="col grow items-start">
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
    </button>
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
      sub="3 bulan terakhir"
      to="/laporan?r=rasio"
      link="Rasio"
      empty={
        !hasAny && {
          icon: ChartLine,
          title: 'Belum cukup data rasio',
          text: 'Tingkat tabungan, dana darurat, dan rasio hutang terhitung setelah ada pemasukan dan pengeluaran.',
        }
      }
    >
      <div className="health">
        {health.map((r) => (
          <div key={r.name} className={`health-item st-${r.status}`}>
            <span className="h-dot" />
            <span className="grow">
              <span className="h-name">{r.name}</span>
              <span className="h-bench">Sasaran {r.benchmark}</span>
            </span>
            <strong className="num">{formatRatio(r.value, r.unit)}</strong>
          </div>
        ))}
      </div>
    </WidgetShell>
  );
}
