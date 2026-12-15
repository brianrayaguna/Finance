import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus, ChevronRight, Handshake, HandCoins,
  Target, Receipt, Wallet, ChartLine,
} from '../../lib/glyphs';
import { useData } from '../../store/data';
import { usePrefs, useUI } from '../../store/ui';
import { compareCode } from '../../accounting/coa';
import { budgetSummary, budgetVsActual, categoryBreakdown, dailyExpense, debtInfos, ratios, walletBalances, type MonthPoint } from '../../accounting/reports';
import { KPI_LABEL, type KpiMetric } from '../../app/dashboardLayout';
import { addMonths, daysBetween, formatDate, formatMoney, formatMonth, formatPercent, formatRatio, isZero, relativeDay, round2, startOfMonth } from '../../lib/format';
import { AnimatedMoney, Badge, Button, IconTile, Money, Progress } from '../ui/primitives';
import { CashflowChart, Donut, TrendArea } from '../charts/Charts';
import { TxRow } from '../tx/TxRow';
import { txFlow } from '../tx/txDisplay';
import {
  Delta, Spark, WidgetShell, budgetBarColor, shortMoney, sortNewest, sumDebts, trimSeries, useDash,
  type DashData, type WidgetProps,
} from './common';

const NW_RANGES = [
  { key: 3, label: '3B' },
  { key: 6, label: '6B' },
  { key: 12, label: '1T' },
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

  return (
    <div className="card cp-card hero-card">
      <div className="cp-head">
        <h2 className="cp-title">Kekayaan bersih</h2>
        <Link to="/dompet" className="cp-link">
          Dompet <ChevronRight aria-hidden />
        </Link>
      </div>

      {settings.split !== false ? (
        <div className="cp-split">
          <div className="cp-split-col">
            <span className="cp-split-lbl">Aset</span>
            <div className="cp-split-val">
              <AnimatedMoney value={pos.assets} compact={compact} />
            </div>
            <Delta cur={pos.assets} prev={prevPos.assets} compact={compact} />
          </div>
          <div className="cp-split-col">
            <span className="cp-split-lbl">Hutang</span>
            <div className="cp-split-val">
              <AnimatedMoney value={pos.liabilities} compact={compact} />
            </div>
            <Delta cur={pos.liabilities} prev={prevPos.liabilities} invert compact={compact} />
          </div>
        </div>
      ) : (
        <div className="cp-center">
          <div className={`cp-big${pos.netWorth < 0 ? ' is-neg' : ''}`}>
            <AnimatedMoney value={pos.netWorth} />
          </div>
          <Delta cur={pos.netWorth} prev={prevPos.netWorth} compact={compact} />
        </div>
      )}

      {hasHistory ? (
        <div className="cp-chart">
          <TrendArea
            data={data.map((s) => ({ label: s.label, full: formatMonth(s.month), nw: s.netWorth }))}
            dataKey="nw"
            height={width < 560 ? 104 : 132}
            label="Kekayaan bersih"
            color="var(--chart-nw)"
            showAxis
          />
        </div>
      ) : (
        <div className="hero-chart-empty">
          <ChartLine aria-hidden />
          <span>Tren kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
        </div>
      )}

      <div className="cp-ranges" role="group" aria-label="Rentang waktu kekayaan bersih">
        {NW_RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            className={`cp-range${rangeKey === r.key ? ' active' : ''}`}
            aria-pressed={rangeKey === r.key}
            onClick={() => setRangeKey(r.key)}
          >
            {r.label}
          </button>
        ))}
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
  const cur = d.series[d.series.length - 1];
  const budget = useMemo(() => {
    const sum = budgetSummary(budgetVsActual(d.b, d.from, d.to, d.asOf));
    return { total: sum.totalBudget, actual: sum.totalActual };
  }, [d.b, d.from, d.to, d.asOf]);

  const paceData = useMemo(() => {
    const map = dailyExpense(d.b, d.from, d.asOf);
    const lastDay = Number(d.asOf.slice(8, 10));
    const points: { label: string; full: string; spend: number }[] = [];
    let running = 0;
    for (let day = 1; day <= lastDay; day++) {
      const iso = `${d.month}-${String(day).padStart(2, '0')}`;
      running = round2(running + (map.get(iso) ?? 0));
      points.push({ label: String(day), full: formatDate(iso, 'long'), spend: running });
    }
    return points;
  }, [d.b, d.from, d.asOf, d.month]);

  const hasBudget = budget.total > 0;
  const remaining = round2(budget.total - budget.actual);
  const overBudget = hasBudget && remaining < -0.004;
  const hasSpend = paceData.some((p) => p.spend > 0.004);

  return (
    <div className="card cp-card">
      <div className="cp-head">
        <h2 className="cp-title">Pengeluaran bulan ini</h2>
        <Link to="/transaksi" className="cp-link">
          Transaksi <ChevronRight aria-hidden />
        </Link>
      </div>

      <div className="cp-center">
        {hasBudget ? (
          <>
            <div className={`cp-big${overBudget ? ' is-neg' : ''}`}>
              <AnimatedMoney value={Math.abs(remaining)} compact={d.compact} />{' '}
              <span className="cp-big-suffix">{overBudget ? 'melebihi' : 'tersisa'}</span>
            </div>
            <p className="cp-sub">
              <span className="money-val num">{shortMoney(budget.total, d.compact)}</span> dianggarkan ·{' '}
              <span className="money-val num">{shortMoney(budget.actual, d.compact)}</span> terpakai
            </p>
          </>
        ) : (
          <>
            <div className="cp-big">
              <AnimatedMoney value={cur.expense} compact={d.compact} />
            </div>
            <p className="cp-sub">
              Pemasukan <span className="money-val num">{shortMoney(cur.income, d.compact)}</span> · Selisih{' '}
              <span className={`money-val num${cur.net >= 0 ? ' pos' : ' neg'}`}>
                {cur.net > 0 ? '+' : ''}
                {shortMoney(cur.net, d.compact)}
              </span>
            </p>
          </>
        )}
      </div>

      {hasSpend ? (
        <div className="cp-chart">
          <TrendArea
            data={paceData}
            dataKey="spend"
            height={d.width < 560 ? 114 : 148}
            label="Akumulasi pengeluaran"
            color={overBudget ? 'var(--neg)' : 'var(--chart-nw)'}
            showAxis
          />
        </div>
      ) : (
        <div className="hero-chart-empty">
          <ChartLine aria-hidden />
          <span>Belum ada pengeluaran di {formatMonth(d.month)}.</span>
        </div>
      )}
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
      title="Pendapatan & beban"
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
          <span><i className="lg-inc" />Pendapatan</span>
          <span><i className="lg-exp" />Beban</span>
          {showNet && <span><i className="line lg-net" />Laba</span>}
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
  const word = kind === 'expense' ? 'beban' : 'pendapatan';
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
      empty={cats.list.length === 0 && { icon: Receipt, title: `Belum ada ${word}`, text: `${kind === 'expense' ? 'Beban' : 'Pendapatan'} bulan ini akan tampil di sini.` }}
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

export function RecentWidget({ settings }: WidgetProps) {
  const { b, today } = useDash();
  const txCount = useData((s) => s.data.transactions.length);
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const count = Number(settings.count) || 5;
  const recent = useMemo(() => sortNewest(b.data.transactions.filter((t) => t.date <= today), count), [b, today, count]);

  return (
    <WidgetShell
      title="Transaksi terbaru"
      sub={`${txCount.toLocaleString('id-ID')} transaksi tercatat`}
      to="/transaksi"
      link="Lihat semua"
      bodyClass="tx-list compact-list pt-3"
      empty={
        recent.length === 0 && {
          icon: Receipt,
          title: 'Belum ada transaksi',
          text: 'Catat pemasukan atau pengeluaran — jurnal dan laporan tersusun otomatis.',
          action: <Button variant="primary" size="sm" icon={Plus} onClick={() => openTx()}>Catat transaksi</Button>,
        }
      }
    >
      {recent.map((t) => (
        <TxRow key={t.id} tx={t} acc={b.acc} parent={t.parentId ? b.txById.get(t.parentId) : undefined} showDate onOpen={editTx} />
      ))}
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
    <WidgetShell title="Dompet & rekening" sub={`Saldo per ${formatDate(asOf)}`} to="/dompet" link="Kelola" bodyClass="list-body">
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
            <Wallet size={15} aria-hidden /> Tambahkan rekening bank atau dompet digital
          </span>
          <ChevronRight size={15} aria-hidden />
        </Link>
      )}
      <div className="mini-total">
        <span>Total likuid</span>
        <Money value={liquid} className={liquid < -0.004 ? 'neg' : ''} />
      </div>
    </WidgetShell>
  );
}

export function BudgetsWidget({ settings }: WidgetProps) {
  const { b, from, to, asOf, month, today, compact } = useDash();
  const nav = useNavigate();
  const count = Number(settings.count) || 5;
  const all = useMemo(() => budgetVsActual(b, from, to, asOf).filter((l) => l.kind === 'expense' || l.activeInPeriod), [b, from, to, asOf]);
  const budgets = useMemo(() => {
    const list = settings.sort === 'code' ? [...all].sort((x, y) => compareCode(x.sortCode, y.sortCode)) : all;
    return list.slice(0, count);
  }, [all, settings.sort, count]);
  const over = all.filter((x) => x.used > 1).length;
  const unitWord = all.some((x) => x.kind === 'debt') ? 'anggaran' : 'kategori';
  const dayShare = month === today.slice(0, 7) ? Number(today.slice(8)) / Number(to.slice(8)) : 1;

  return (
    <WidgetShell
      title="Anggaran bulan ini"
      sub={all.length ? (over ? `${over} ${unitWord} melebihi batas` : `${all.length} ${unitWord} dalam batas`) : 'Belum ada anggaran'}
      to="/anggaran"
      link="Semua"
      empty={
        budgets.length === 0 && {
          icon: Target,
          title: 'Tetapkan anggaran',
          text: 'Batasi pengeluaran dan pembayaran hutang setiap bulan.',
          action: <Button size="sm" onClick={() => nav('/anggaran')}>Buat anggaran</Button>,
        }
      }
    >
      <div className="stack">
        {budgets.map((bl) => (
          <div key={bl.key} className="budget-mini">
            <div className="row">
              <IconTile icon={bl.icon} color={bl.color} size="xs" />
              <span className="truncate grow budget-mini-name">{bl.label}</span>
              <span className="num budget-mini-amt">
                <span className={`money-val${bl.used > 1 ? ' neg' : ''}`}>{shortMoney(bl.actual, compact)}</span>
                <span className="muted">
                  {' '}
                  / <span className="money-val">{shortMoney(bl.budget, compact)}</span>
                </span>
              </span>
            </div>
            <Progress value={bl.used} color={budgetBarColor(bl.used, bl.color)} thin marker={dayShare} label={`Anggaran ${bl.label} terpakai`} />
          </div>
        ))}
      </div>
    </WidgetShell>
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
          {showKind ? `${isPay ? 'Bayar hutang' : 'Tagih piutang'}, ` : ''}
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
