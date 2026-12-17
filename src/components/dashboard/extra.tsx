import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  CalendarClock,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Info,
  Lightbulb,
  Plus,
  Package,
  ShieldCheck,
  Star,
  Target,
  TriangleAlert,
  X,
} from '../../lib/glyphs';
import { useUI, usePrefs } from '../../store/ui';
import { useData, deleteTemplate } from '../../store/data';
import { notify } from '../../store/history';
import { budgetVsActual, cashSeries, categoryBreakdown, dailyExpense, debtInfos } from '../../accounting/reports';
import { recurringMonthSummary } from '../../accounting/consumer';
import { buildInsights, type InsightTone } from '../../accounting/insights';
import { checkIntegrity } from '../../accounting/integrity';
import { computeStock, inventoryValue, lowStockItems } from '../../accounting/stock';
import { goalProgress } from '../../accounting/goals';
import type { TxTemplate } from '../../accounting/types';
import { budgetPageUrl, debtDetailUrl } from '../../app/dashboardLinks';
import { addDays, daysBetween, endOfMonth, formatDate, formatMoney, formatMonth, formatPercent, isZero, round2 } from '../../lib/format';
import { monthMatrix, weekDays } from '../../lib/week';
import { Button, IconTile, Money, Progress } from '../ui/primitives';
import { TrendArea } from '../charts/Charts';
import { runTemplate, templateReady } from '../tx/templates';
import { useGoalModal } from '../goals/GoalModal';
import { ChartFigure, MetricRows, WidgetShell, shortMoney, sortNewest, sumDebts, useDash, type WidgetProps } from './common';
import { CardDropdown } from './core';

const UPCOMING_RANGES = [
  { key: 14, label: '14 hari' },
  { key: 30, label: 'Bulan ini' },
  { key: 60, label: '60 hari' },
] as const;

export function UpcomingWidget({ settings }: WidgetProps) {
  const { b, today, month } = useDash();
  const nav = useNavigate();
  const [horizon, setHorizon] = useState<number>(() => Number(settings.days) || 30);
  const withRec = settings.receivables !== false;
  const recSum = useMemo(() => recurringMonthSummary(b.data, month, today), [b.data, month, today]);
  const list = useMemo(
    () =>
      debtInfos(b.data, today)
        .filter((d) => d.remaining > 0.005 && d.tx.dueDate && daysBetween(today, d.tx.dueDate) <= horizon && (withRec || d.kind === 'payable'))
        .sort((x, y) => (x.tx.dueDate! < y.tx.dueDate! ? -1 : 1)),
    [b, today, horizon, withRec],
  );
  const pendingRecs = useMemo(
    () => recSum.occurrences.filter((o) => o.status !== 'paid').slice(0, 3),
    [recSum.occurrences],
  );
  const { pay } = sumDebts(list);
  const totalDue = round2(pay + recSum.expenseRemaining);
  const activeRange = UPCOMING_RANGES.find((r) => r.key === horizon) ?? UPCOMING_RANGES[1];
  const isEmpty = list.length === 0 && pendingRecs.length === 0;

  return (
    <WidgetShell
      title="Rutin"
      titleTo="/hutang-piutang"
      link="Semua"
      sub={
        <>
          <span className="money-val num">{formatMoney(totalDue, { compact: true })}</span> tersisa bulan ini
        </>
      }
      flush
      actions={
        <CardDropdown
          label={activeRange.label}
          ariaLabel="Rentang rutin"
          mobileSheetTitle="Rutin"
          items={[
            ...UPCOMING_RANGES.map((r) => ({
              label: r.label,
              role: 'radio' as const,
              checked: horizon === r.key,
              onSelect: () => setHorizon(r.key),
            })),
            { separator: true },
            { label: 'Lihat semua rutin', onSelect: () => nav('/hutang-piutang') },
          ]}
        />
      }
      empty={
        isEmpty && {
          icon: CalendarClock,
          tone: 'orange',
          title: 'Tidak ada jadwal tersisa',
          text: 'Tagihan rutin atau cicilan yang akan jatuh tempo tampil di sini.',
          action: (
            <Button size="sm" onClick={() => nav('/hutang-piutang')}>
              Lihat rutin
            </Button>
          ),
        }
      }
    >
      <ul className="mn-rec-list" role="list">
        {pendingRecs.map((oc) => {
          const days = daysBetween(today, oc.date);
          const dueText = days < 0 ? `${-days} hari lewat` : days === 0 ? 'Hari ini' : `dalam ${days} hari`;
          const cat = oc.item.categoryId ? b.acc.get(oc.item.categoryId) : undefined;
          return (
            <li key={oc.id}>
              <Link to="/hutang-piutang" className="mn-rec-row">
                <IconTile icon={cat?.icon ?? 'repeat'} color={cat?.color ?? 'var(--teal)'} round size="xs" />
                <span className="mn-rec-info">
                  <span className="mn-rec-title truncate">{oc.item.name}</span>
                  <span className="mn-rec-sub truncate">Rutin · {formatDate(oc.date)}</span>
                </span>
                <span className="mn-rec-end">
                  <strong className={`num money-val${oc.item.type === 'income' ? ' pos' : ''}`}>
                    {oc.item.type === 'income' ? '+' : ''}
                    {formatMoney(oc.amount)}
                  </strong>
                  <span className={`mn-rec-due${days < 0 ? ' neg' : ''}`}>{dueText}</span>
                </span>
                <ChevronRight className="mn-row-chev" aria-hidden />
              </Link>
            </li>
          );
        })}
        {list.slice(0, Math.max(1, 4 - pendingRecs.length)).map((d) => {
          const days = daysBetween(today, d.tx.dueDate!);
          const isPay = d.kind === 'payable';
          const dueText = days < 0 ? `${-days} hari lewat` : days === 0 ? 'Hari ini' : `dalam ${days} hari`;
          return (
            <li key={d.tx.id}>
              <Link to={debtDetailUrl(d.tx.id)} className="mn-rec-row">
                <IconTile icon={isPay ? 'handshake' : 'hand-coins'} color={isPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'} round size="xs" />
                <span className="mn-rec-info">
                  <span className="mn-rec-title truncate">{d.tx.contact || d.tx.description || 'Tagihan'}</span>
                  <span className="mn-rec-sub truncate">
                    {isPay ? 'Bayar hutang' : 'Tagih piutang'} · {formatDate(d.tx.dueDate!)}
                  </span>
                </span>
                <span className="mn-rec-end">
                  <strong className="num money-val">{formatMoney(d.remaining)}</strong>
                  <span className={`mn-rec-due${days < 0 ? ' neg' : ''}`}>{dueText}</span>
                </span>
                <ChevronRight className="mn-row-chev" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </WidgetShell>
  );
}

export function TopCatsWidget({ settings }: WidgetProps) {
  const { b, from, to, asOf, month, compact } = useDash();
  const count = Number(settings.count) || 5;
  const cur = useMemo(() => categoryBreakdown(b, from, asOf, 'expense'), [b, from, asOf]);
  const budgets = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of budgetVsActual(b, from, to, asOf)) {
      if (l.kind === 'expense') m.set(l.categoryId, l.budget);
    }
    return m;
  }, [b, from, to, asOf]);
  const top = cur.list.slice(0, count);
  const max = top[0]?.value ?? 0;
  return (
    <WidgetShell
      title="Kategori teratas"
      titleTo={budgetPageUrl(month)}
      link="Lihat semua"
      empty={top.length === 0 && { icon: Star, title: 'Belum ada pengeluaran', text: 'Kategori pengeluaran terbesar akan tampil di sini.' }}
    >
      <ul className="topcats" role="list">
        {top.map((c) => {
          const bgt = budgets.get(c.account.id) ?? 0;
          const pct = bgt > 0 ? Math.min(1, c.value / bgt) : max ? c.value / max : 0;
          const over = bgt > 0 && c.value > bgt;
          const barTone = over ? 'var(--neg)' : 'var(--pos)';
          const dotStyle = { '--c': c.account.color } as CSSProperties;
          const fillStyle = { clipPath: `inset(0 ${Math.max(0, 100 - pct * 100)}% 0 0 round 999px)`, '--c': barTone } as CSSProperties;
          return (
            <li key={c.account.id}>
              <Link to={`/transaksi?kategori=${c.account.id}&bulan=${month}`} className="tc-row cp-tc-row">
                <span className="cp-tc-dot" style={dotStyle} aria-hidden />
                <span className="cp-tc-name truncate">{c.account.name}</span>
                <span className="cp-tc-spent money-val num">{shortMoney(c.value, compact)}</span>
                <span className="tc-bar cp-tc-bar" aria-hidden>
                  <span style={fillStyle} />
                </span>
                <span className="cp-tc-cap money-val num">
                  {bgt > 0 ? shortMoney(bgt, compact) : formatPercent(c.share, 0)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </WidgetShell>
  );
}

export function HeatmapWidget() {
  const { b, month, from, today, compact } = useDash();
  const weekStart = usePrefs((s) => s.weekStart);
  const to = endOfMonth(from);
  const byDay = useMemo(() => dailyExpense(b, from, to), [b, from, to]);
  const cells = useMemo(() => monthMatrix(from, weekStart), [from, weekStart]);
  const max = Math.max(0, ...byDay.values());
  const elapsed = from > today ? 0 : daysBetween(from, to < today ? to : today) + 1;
  let noSpend = 0;
  for (let i = 0; i < elapsed; i++) if (!byDay.get(addDays(from, i))) noSpend++;
  const total = [...byDay.values()].reduce((s, v) => s + v, 0);
  const rows = cells.slice(35).some((d) => d.startsWith(month)) ? 6 : 5;
  const lvl = (v: number) => (v <= 0 || !max ? 0 : Math.max(1, Math.ceil(Math.sqrt(v / max) * 4)));
  return (
    <WidgetShell
      title="Kalender pengeluaran"
      titleTo="/transaksi?tampil=kalender"
      link="Kalender"
      sub={
        <>
          <span className="money-val">{shortMoney(total, compact)}</span>, {noSpend} hari tanpa belanja
        </>
      }
    >
      <div className="hm">
        <div className="hm-week" aria-hidden>
          {weekDays(weekStart, 'letter').map((w, i) => (
            <span key={i} className={w.weekend ? 'wkend' : ''}>
              {w.label}
            </span>
          ))}
        </div>
        <div className="hm-grid" role="group" aria-label={`Pengeluaran harian ${formatMonth(month)}`}>
          {cells.slice(0, rows * 7).map((d) => {
            if (!d.startsWith(month)) return <span key={d} className="hm-cell out" aria-hidden />;
            const v = byDay.get(d) ?? 0;
            return (
              <Link
                key={d}
                to={`/transaksi?tampil=kalender&tanggal=${d}`}
                className={`hm-cell lv${lvl(v)}${d === today ? ' today' : ''}${d > today ? ' future' : ''}`}
                title={`${formatDate(d, 'full')}: ${v ? formatMoney(v) : 'tidak ada pengeluaran'}`}
                aria-label={`${formatDate(d, 'full')}, pengeluaran ${formatMoney(v)}`}
              >
                {Number(d.slice(8))}
              </Link>
            );
          })}
        </div>
        <div className="hm-legend" aria-hidden>
          <span>Sedikit</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className={`hm-cell lv${l}`} />
          ))}
          <span>Banyak</span>
        </div>
      </div>
    </WidgetShell>
  );
}

function templateIcon(t: TxTemplate, acc: Map<string, { icon: string; color: string }>) {
  if (t.type === 'transfer') return { icon: ArrowLeftRight, color: 'var(--info)' };
  const c = t.categoryId ? acc.get(t.categoryId) : undefined;
  return { icon: c?.icon ?? (t.type === 'income' ? 'trending-up' : 'receipt'), color: c?.color ?? (t.type === 'income' ? 'var(--pos)' : 'var(--text-3)') };
}

export function FavoritesWidget() {
  const { b } = useDash();
  const templates = useData((s) => s.data.templates);
  const openTx = useUI((s) => s.openTx);
  const remove = (t: TxTemplate) => notify(`Favorit ${t.name} dihapus`, deleteTemplate(t.id), { tone: 'danger' });
  return (
    <WidgetShell
      title="Transaksi favorit"
      sub={templates.length ? 'Sekali klik untuk mencatat hari ini' : undefined}
      actions={
        templates.length ? (
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => openTx()}>
            Baru
          </Button>
        ) : undefined
      }
      empty={
        templates.length === 0 && {
          icon: Star,
          title: 'Belum ada favorit',
          text: 'Saat mencatat transaksi rutin (kopi, ojek, isi saldo), pilih “Simpan ke favorit” agar bisa dicatat dengan sekali klik.',
          action: <Button size="sm" icon={Plus} onClick={() => openTx()}>Catat transaksi</Button>,
        }
      }
    >
      <div className="fav-grid">
        {templates.map((t) => {
          const ic = templateIcon(t, b.acc);
          return (
            <div key={t.id} className="fav">
              <button type="button" className="fav-btn" onClick={() => runTemplate(t)} title={templateReady(t) ? `Catat ${t.name} hari ini` : `Buka formulir ${t.name}`}>
                <IconTile icon={ic.icon} color={ic.color} size="sm" />
                <span className="fav-text">
                  <span className="fav-name truncate">{t.name}</span>
                  <span className="fav-amt">{t.amount ? <span className="money-val">{formatMoney(t.amount)}</span> : <span className="muted">Isi nominal</span>}</span>
                </span>
              </button>
              <button type="button" className="fav-del" onClick={() => remove(t)} aria-label={`Hapus favorit ${t.name}`} title="Hapus favorit">
                <X aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </WidgetShell>
  );
}

export function GoalsWidget() {
  const { b, today, compact } = useDash();
  const goals = useData((s) => s.data.goals);
  const gm = useGoalModal();
  const list = useMemo(() => goals.map((g) => goalProgress(b, g, today)), [b, goals, today]);

  const statusMeta = (st: ReturnType<typeof goalProgress>['status']) => {
    switch (st) {
      case 'done':
        return { label: 'Tercapai', cls: 'is-done' };
      case 'on_track':
        return { label: 'Sesuai rencana', cls: 'is-track' };
      case 'behind':
        return { label: 'Tertinggal', cls: 'is-behind' };
      case 'overdue':
        return { label: 'Lewat tenggat', cls: 'is-overdue' };
      case 'no_date':
        return { label: 'Berjalan', cls: 'is-active' };
      default:
        return { label: 'Belum tertaut', cls: 'is-idle' };
    }
  };

  return (
    <>
      <WidgetShell
        title="Target"
        titleTo="/target"
        link="Kelola"
        sub={list.length > 0 ? `${Math.min(list.length, 3)} prioritas utama` : 'Prioritas utama'}
        flush
        actions={
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => gm.openNew()}>
            Tambah
          </Button>
        }
        empty={
          list.length === 0 && {
            icon: Target,
            tone: 'orange',
            title: 'Belum ada target',
            text: 'Buat target untuk dana darurat, liburan, atau rencana Anda.',
            action: (
              <Button size="sm" onClick={() => gm.openNew()}>
                Buat target
              </Button>
            ),
          }
        }
      >
        <ul className="mn-goal-list" role="list">
          {list.slice(0, 3).map((p) => {
            const barColor = p.status === 'done' ? 'var(--pos)' : p.status === 'behind' ? 'var(--warn)' : 'var(--teal)';
            const st = statusMeta(p.status);
            const targetMonth = p.goal.targetDate ? formatMonth(p.goal.targetDate.slice(0, 7), true) : 'Tanpa tenggat';
            return (
              <li key={p.goal.id}>
                <button type="button" className="mn-goal-row" onClick={() => gm.openEdit(p.goal)}>
                  <div className="mn-goal-top">
                    <IconTile icon={p.goal.icon} color={p.goal.color} size="lg" />
                    <div className="mn-goal-meta">
                      <div className="mn-goal-head-line">
                        <strong className="mn-goal-name truncate">{p.goal.name}</strong>
                        <strong className="mn-goal-val num money-val">{shortMoney(p.current, compact)}</strong>
                      </div>
                      <div className="mn-goal-sub-line">
                        <span className={`mn-goal-pill ${st.cls}`}>{st.label}</span>
                        <span className="mn-goal-date truncate">{targetMonth}</span>
                        <span className="mn-goal-cap num">
                          dari <span className="money-val">{shortMoney(p.goal.target, compact)}</span> ({formatPercent(p.pct, 0)})
                        </span>
                      </div>
                    </div>
                  </div>
                  <Progress value={p.pct} thin color={barColor} label={`Progres target ${p.goal.name}`} />
                </button>
              </li>
            );
          })}
        </ul>
      </WidgetShell>
      {gm.node}
    </>
  );
}

export function DailyCashWidget({ settings }: WidgetProps) {
  const { b, asOf, compact } = useDash();
  const days = Number(settings.range) || 60;
  const data = useMemo(() => cashSeries(b, days, asOf), [b, days, asOf]);
  const first = data[0];
  const last = data[data.length - 1];
  let low = first;
  let inflow = 0;
  let outflow = 0;
  for (const d of data) {
    if (d.balance < low.balance) low = d;
    inflow += d.inflow;
    outflow += d.outflow;
  }
  const change = last.balance - (first.balance - first.inflow + first.outflow);
  const chartSummary = `Saldo kas harian ${days} hari terakhir: saldo akhir ${formatMoney(last.balance)}, perubahan ${formatMoney(change, { sign: 'always' })}, titik terendah ${formatMoney(low.balance)}.`;
  return (
    <WidgetShell title="Saldo kas harian" titleTo="/dompet" link="Akun" sub={`Kas, bank & dompet digital selama ${days} hari terakhir`}>
      <MetricRows
        className="dc-stats"
        rows={[
          ['Saldo akhir', <strong className={`money-val num${last.balance < 0 ? ' neg' : ''}`}>{shortMoney(last.balance, compact)}</strong>],
          ['Perubahan', <strong className={`money-val num ${change > 0.004 ? 'pos' : change < -0.004 ? 'neg' : ''}`}>{shortMoney(change, compact, { sign: 'always' })}</strong>],
          [
            'Masuk / keluar',
            <strong className="num">
              <span className="money-val">{shortMoney(inflow, compact)}</span>
              <span className="muted"> / </span>
              <span className="money-val">{shortMoney(outflow, compact)}</span>
            </strong>,
          ],
          ['Titik terendah', <strong className={`money-val num${low.balance < 0 ? ' neg' : ''}`} title={formatDate(low.date, 'long')}>{shortMoney(low.balance, compact)}</strong>],
        ]}
      />
      <ChartFigure summary={chartSummary}>
        <TrendArea
          data={data.map((d) => ({ label: formatDate(d.date).replace(/ \d{4}$/, ''), full: formatDate(d.date, 'full'), bal: d.balance }))}
          dataKey="bal"
          height={150}
          label="Saldo kas"
          color="var(--info)"
          showAxis
        />
      </ChartFigure>
    </WidgetShell>
  );
}

const INSIGHT_ICON: Record<InsightTone, typeof Info> = { neg: TriangleAlert, warn: CircleAlert, pos: CircleCheck, info: Info };

export function InsightsWidget({ settings }: WidgetProps) {
  const { b, month, today } = useDash();
  const count = Number(settings.count) || 5;
  const list = useMemo(() => buildInsights(b, month, today, count), [b, month, today, count]);
  return (
    <WidgetShell
      title="Wawasan"
      sub={formatMonth(month)}
      empty={list.length === 0 && { icon: Lightbulb, title: 'Belum ada sorotan', text: 'Wawasan muncul setelah ada cukup transaksi untuk dibandingkan.' }}
    >
      <ul className="insights" role="list">
        {list.map((i) => {
          const I = INSIGHT_ICON[i.tone];
          const body = (
            <>
              <span className={`ins-ico ${i.tone}`}>
                <I aria-hidden />
              </span>
              <span className="grow">{i.text}</span>
              {i.to && <ChevronRight className="ins-chev" aria-hidden />}
            </>
          );
          return <li key={i.id}>{i.to ? <Link to={i.to} className="ins">{body}</Link> : <div className="ins">{body}</div>}</li>;
        })}
      </ul>
    </WidgetShell>
  );
}

export function IntegrityWidget() {
  const { b } = useDash();
  const { issues, debit, credit, entries } = useMemo(() => {
    let d = 0;
    let c = 0;
    for (const e of b.entries)
      for (const l of e.lines) {
        d += l.debit;
        c += l.credit;
      }
    return { issues: checkIntegrity(b.data), debit: round2(d), credit: round2(c), entries: b.entries.length };
  }, [b]);
  const errors = issues.filter((i) => i.level === 'error');
  const warns = issues.filter((i) => i.level === 'warn');
  const balanced = isZero(debit - credit);
  const ok = balanced && errors.length === 0;
  return (
    <WidgetShell
      title="Integritas buku"
      titleTo="/pengaturan/data#integritas"
      link="Periksa"
      sub={`${entries.toLocaleString('id-ID')} jurnal, ${b.data.transactions.length.toLocaleString('id-ID')} transaksi`}
    >
      <Link to="/pengaturan/data#integritas" className={`integ-status integ-status-link ${ok ? (warns.length ? 'warn' : 'ok') : 'bad'}`}>
        {ok ? <ShieldCheck aria-hidden /> : <TriangleAlert aria-hidden />}
        <div className="grow">
          <strong>{ok ? (warns.length ? 'Seimbang, ada catatan' : 'Buku seimbang') : 'Perlu diperiksa'}</strong>
          <span>
            {errors.length} masalah, {warns.length} peringatan
          </span>
        </div>
        <ChevronRight className="mn-row-chev" aria-hidden />
      </Link>
      <MetricRows
        className="integ-rows"
        rows={[
          ['Total debit', <Money value={debit} />],
          ['Total kredit', <Money value={credit} />],
          ['Selisih', <strong className={`num ${balanced ? 'pos' : 'neg'}`}>{balanced ? 'Rp 0 — seimbang' : formatMoney(debit - credit)}</strong>],
        ]}
      />
      {issues.length > 0 && (
        <ul className="integ-issues" role="list">
          {issues.slice(0, 2).map((i, k) => (
            <li key={k} className={i.level}>
              {i.message}
            </li>
          ))}
        </ul>
      )}
    </WidgetShell>
  );
}

const MOVE_LABEL: Record<string, string> = { in: 'Masuk', out: 'Keluar', transfer: 'Transfer' };

function useStockSnap() {
  const data = useData((s) => s.data);
  const snap = useMemo(() => computeStock(data.stockMoves), [data.stockMoves]);
  const low = useMemo(() => lowStockItems(data.stockItems, snap), [data.stockItems, snap]);
  return { data, snap, low };
}

export function StockMovesWidget({ settings }: WidgetProps) {
  const data = useData((s) => s.data);
  const nav = useNavigate();
  const count = Number(settings.count) || 5;
  const byId = useMemo(() => new Map(data.stockItems.map((it) => [it.id, it])), [data.stockItems]);
  const recent = useMemo(() => sortNewest(data.stockMoves, count), [data.stockMoves, count]);
  return (
    <WidgetShell
      title="Mutasi stok"
      titleTo="/persediaan"
      link="Lihat semua"
      sub={`${data.stockMoves.length.toLocaleString('id-ID')} mutasi tercatat`}
      bodyClass="compact-list pt-3"
      empty={
        recent.length === 0 && {
          icon: ArrowLeftRight,
          title: 'Belum ada mutasi',
          text: 'Catat masuk atau keluar stok — nilai persediaan dan HPP terjurnal otomatis.',
          action: <Button variant="primary" size="sm" icon={Plus} onClick={() => nav('/persediaan')}>Buka Persediaan</Button>,
        }
      }
    >
      <ul className="stock-dash-list" role="list">
        {recent.map((m) => {
          const it = byId.get(m.itemId);
          return (
            <li key={m.id}>
              <Link to="/persediaan" className="stock-dash-row">
                <span className="col min-w-0 grow">
                  <strong className="truncate">{it?.name ?? '—'}</strong>
                  <span className="muted fs-xs">
                    {formatDate(m.date)} · {MOVE_LABEL[m.type] ?? (m.adjustSign === -1 ? 'Opname −' : 'Opname +')}
                  </span>
                </span>
                <strong className="num">
                  {m.qty} {it?.unit ?? ''}
                </strong>
                <ChevronRight className="mn-row-chev" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </WidgetShell>
  );
}

export function StockLowWidget() {
  const { snap, low } = useStockSnap();
  return (
    <WidgetShell
      title="Stok rendah"
      titleTo="/persediaan"
      link="Kelola"
      sub={low.length ? `${low.length} barang di bawah minimum` : 'Semua stok aman'}
      bodyClass="compact-list pt-3"
      empty={low.length === 0 && { icon: Package, title: 'Tidak ada stok rendah', text: 'Barang yang di bawah stok minimum akan tampil di sini.' }}
    >
      <ul className="stock-dash-list" role="list">
        {low.slice(0, 6).map((it) => (
          <li key={it.id}>
            <Link to="/persediaan" className="stock-dash-row is-warn">
              <TriangleAlert className="mn-st-ico warn" aria-hidden />
              <span className="grow truncate">{it.name}</span>
              <span className="num">
                {snap.byItem.get(it.id)?.qty ?? 0}/{it.minQty} {it.unit}
              </span>
              <ChevronRight className="mn-row-chev" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </WidgetShell>
  );
}

export function StockSummaryWidget() {
  const { data, snap, low } = useStockSnap();
  const nav = useNavigate();
  const skus = data.stockItems.filter((it) => !it.archived).length;
  return (
    <WidgetShell
      title="Ringkasan stok"
      titleTo="/persediaan"
      link="Kelola"
      empty={
        skus === 0 && {
          icon: Package,
          title: 'Belum ada barang',
          text: 'Tambah barang di menu Persediaan.',
          action: <Button variant="primary" size="sm" icon={Plus} onClick={() => nav('/persediaan')}>Tambah barang</Button>,
        }
      }
    >
      <MetricRows
        className="integ-rows"
        rows={[
          ['Nilai stok', <Money value={inventoryValue(snap)} />],
          ['SKU aktif', <strong className="num">{skus}</strong>],
          ['Stok rendah', <strong className={`num ${low.length ? 'neg' : ''}`}>{low.length}</strong>],
        ]}
      />
    </WidgetShell>
  );
}
