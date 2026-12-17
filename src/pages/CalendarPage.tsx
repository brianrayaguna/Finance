import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../lib/motion';
import { ChevronLeft, ChevronRight, List, Plus, CalendarMonth, CalendarYear, Inbox } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { usePrefs, useUI } from '../store/ui';
import { debtInfos } from '../accounting/reports';
import { txMerchant } from '../accounting/consumer';
import type { Transaction } from '../accounting/types';
import {
  addDays,
  addMonths,
  DAYS,
  formatDate,
  formatMoney,
  MONTHS,
  parseISO,
  round2,
  startOfMonth,
} from '../lib/format';
import { isImeComposing, isTypingTarget, layerCount } from '../lib/layers';
import { Button, IconTile } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { useTopbar } from '../components/layout/TopbarContext';
import { isWeekend, monthMatrix, weekDays } from '../lib/week';
import { txFlow, txView } from '../components/tx/txDisplay';
import '../styles/pages/calendar.css';

const nfTight0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const nfTight1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

function tightNumber(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(abs >= 1e7 ? nfTight0 : nfTight1).format(abs / 1e6)}jt`;
  if (abs >= 1e3) return `${Math.round(abs / 1e3)}rb`;
  return String(Math.round(abs));
}

interface DayAgg {
  inc: number;
  exp: number;
  count: number;
  txs: Transaction[];
}

export default function CalendarPage() {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const weekStart = usePrefs((s) => s.weekStart);
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();

  const initial = /^\d{4}-\d{2}-\d{2}$/.test(params.get('tanggal') ?? '') ? params.get('tanggal')! : today;
  const [view, setView] = useState<'month' | 'year'>('month');
  const [sel, setSel] = useState(initial);
  const [month, setMonth] = useState(startOfMonth(initial));
  const [dir, setDir] = useState(0);

  useEffect(() => {
    if (params.get('tanggal')) setParams({ tampil: 'kalender' }, { replace: true });
  }, [params, setParams]);

  const byDay = useMemo(() => {
    const m = new Map<string, DayAgg>();
    for (const t of b.data.transactions) {
      if (t.type === 'opening' || t.hidden) continue;
      let d = m.get(t.date);
      if (!d) m.set(t.date, (d = { inc: 0, exp: 0, count: 0, txs: [] }));
      d.count++;
      d.txs.push(t);
      const f = txFlow(t, b.acc);
      d.inc = round2(d.inc + f.inc);
      d.exp = round2(d.exp + f.exp);
    }
    for (const d of m.values()) {
      d.txs.sort((x, y) => (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt);
    }
    return m;
  }, [b]);

  const dues = useMemo(() => {
    const m = new Map<string, ReturnType<typeof debtInfos>>();
    for (const d of debtInfos(b.data, '9999-12-31')) {
      if (!d.tx.dueDate || d.remaining <= 0.005) continue;
      const arr = m.get(d.tx.dueDate) ?? [];
      arr.push(d);
      m.set(d.tx.dueDate, arr);
    }
    return m;
  }, [b]);

  const monthKey = month.slice(0, 7);
  const days = useMemo(() => {
    const all = monthMatrix(month, weekStart);
    return all.length === 42 && all.slice(35).every((d) => !d.startsWith(monthKey)) ? all.slice(0, 35) : all;
  }, [month, weekStart, monthKey]);

  const monthStats = useMemo(() => {
    let inc = 0;
    let exp = 0;
    let active = 0;
    let maxExp = 0;
    let maxDay = '';
    for (const [d, a] of byDay) {
      if (!d.startsWith(monthKey)) continue;
      inc = round2(inc + a.inc);
      exp = round2(exp + a.exp);
      if (a.count) active++;
      if (a.exp > maxExp) {
        maxExp = a.exp;
        maxDay = d;
      }
    }
    return { inc, exp, net: round2(inc - exp), active, maxExp, maxDay };
  }, [byDay, monthKey]);

  const moveSel = useCallback(
    (d: string) => {
      setSel(d);
      if (d.slice(0, 7) !== month.slice(0, 7)) {
        setDir(d > month ? 1 : -1);
        setMonth(startOfMonth(d));
      }
    },
    [month],
  );

  const shiftMonth = useCallback(
    (n: number) => {
      setDir(n);
      const next = addMonths(month, n);
      setMonth(next);
      setSel(next.slice(0, 7) === today.slice(0, 7) ? today : next);
    },
    [month, today],
  );

  const shiftPeriod = useCallback(
    (n: number) => (view === 'year' ? setMonth(addMonths(month, n * 12)) : shiftMonth(n)),
    [view, month, shiftMonth],
  );

  useTopbar(
    {
      title: 'Kalender',
      backTo: '/transaksi',
      backLabel: 'Kembali ke Transaksi',
      right: (
        <button
          type="button"
          className="tb-btn"
          onClick={() => openTx({ date: sel })}
          aria-label="Tambah transaksi"
        >
          <Plus aria-hidden />
        </button>
      ),
    },
    [sel, openTx],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e) || layerCount() > 0 || isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const map: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
      if (view === 'month' && map[e.key] !== undefined) {
        e.preventDefault();
        moveSel(addDays(sel, map[e.key]));
      } else if (e.key === 'PageUp' || e.key === '[') {
        e.preventDefault();
        shiftPeriod(-1);
      } else if (e.key === 'PageDown' || e.key === ']') {
        e.preventDefault();
        shiftPeriod(1);
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        moveSel(today);
      } else if (view === 'month' && e.key === 'Enter') {
        const btn = e.target instanceof Element ? e.target.closest('button, a, [role="button"], [role="tab"], [role="radio"]') : null;
        if (btn && !btn.classList.contains('is-sel')) return;
        e.preventDefault();
        openTx({ date: sel });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, sel, today, openTx, moveSel, shiftPeriod]);

  const selAgg = byDay.get(sel);
  const selDues = dues.get(sel) ?? [];
  const selDate = parseISO(sel);
  const selNet = round2((selAgg?.inc ?? 0) - (selAgg?.exp ?? 0));
  const m = parseISO(month);
  const curMonth = startOfMonth(today);
  const isNotToday = sel !== today || month !== curMonth;

  const openTransaction = (t: Transaction) => {
    if (t.type === 'journal') {
      editTx(t);
    } else {
      nav(`/transaksi?tx=${t.id}`);
    }
  };

  return (
    <div className="cal-page">
      {/* Header desktop — disembunyikan pada ponsel karena digantikan Topbar kontekstual */}
      <header className="cal-desk-head">
        <h1 className="page-title">Kalender</h1>
        <div className="cal-desk-tools">
          <Button size="sm" variant="ghost" icon={List} onClick={() => nav('/transaksi')}>
            Daftar
          </Button>
          <Segmented
            size="sm"
            value={view}
            onChange={setView}
            ariaLabel="Rentang kalender"
            options={[
              { value: 'month', label: 'Bulan', icon: CalendarMonth },
              { value: 'year', label: 'Tahun', icon: CalendarYear },
            ]}
          />
          <Button size="sm" variant="primary" icon={Plus} onClick={() => openTx({ date: sel })}>
            Tambah transaksi
          </Button>
        </div>
      </header>

      {/* Bilah segmen penuh ala Monarch iOS pada ponsel */}
      <div className="cal-seg-bar" role="tablist" aria-label="Tampilan kalender">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'month'}
          className={`cal-seg-btn${view === 'month' ? ' on' : ''}`}
          onClick={() => setView('month')}
        >
          BULAN
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'year'}
          className={`cal-seg-btn${view === 'year' ? ' on' : ''}`}
          onClick={() => setView('year')}
        >
          TAHUN
        </button>
      </div>

      {view === 'month' ? (
        <div className="cal-layout">
          {/* Kartu Kalender Bulanan Monarch */}
          <section className="card mn-card cal-card" aria-label="Kalender bulanan">
            <div className="cal-card-head">
              <div className="cal-head-left">
                <h2 className="cal-month-title" aria-live="polite">
                  {MONTHS[m.getMonth()]} {m.getFullYear()}
                </h2>
                {isNotToday && (
                  <button type="button" className="cal-today-btn" onClick={() => moveSel(today)}>
                    Hari ini
                  </button>
                )}
              </div>
              <div className="cal-nav-pair">
                <button
                  type="button"
                  className="cal-nav-btn"
                  onClick={() => shiftPeriod(-1)}
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft aria-hidden />
                </button>
                <button
                  type="button"
                  className="cal-nav-btn"
                  onClick={() => shiftPeriod(1)}
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight aria-hidden />
                </button>
              </div>
            </div>

            <div className="cal-week" aria-hidden>
              {weekDays(weekStart).map((w) => (
                <span key={w.label} className={w.weekend ? 'is-wknd' : ''}>
                  {w.label.toUpperCase()}
                </span>
              ))}
            </div>

            <AnimatePresence mode="popLayout" initial={false} custom={dir}>
              <motion.div
                key={month}
                className="cal-grid"
                custom={dir}
                initial={{ opacity: 0, transform: tf(`translateX(${dir * 20}px)`, 'translateX(0px)') }}
                animate={{ opacity: 1, transform: 'translateX(0px)' }}
                exit={{ opacity: 0, transform: tf(`translateX(${dir * -20}px)`, 'translateX(0px)') }}
                transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {days.map((d) => {
                  const a = byDay.get(d);
                  const out = !d.startsWith(monthKey);
                  const due = dues.get(d);
                  const hasInc = !!a && a.inc > 0.005;
                  const hasExp = !!a && a.exp > 0.005;
                  const hasPayDue = !!due?.some((x) => x.kind === 'payable');
                  const hasRecDue = !!due?.some((x) => x.kind === 'receivable');
                  const wk = isWeekend(d);
                  const isToday = d === today;
                  const isSel = d === sel;
                  const netDay = a ? round2(a.inc - a.exp) : 0;

                  return (
                    <button
                      key={d}
                      type="button"
                      className={[
                        'cal-day',
                        out && 'is-out',
                        isToday && 'is-today',
                        isSel && 'is-sel',
                        wk && 'is-wknd',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => moveSel(d)}
                      onDoubleClick={() => openTx({ date: d })}
                      aria-label={formatDate(d, 'full')}
                      aria-pressed={isSel}
                    >
                      <span className="cal-day-num">{Number(d.slice(8))}</span>

                      {/* Ringkasan angka ringkas pada layar medium/desktop */}
                      {a && (hasInc || hasExp) && (
                        <span
                          className={`cal-day-amt num money-val${
                            netDay > 0.005 ? ' pos' : hasExp && !hasInc ? '' : ''
                          }`}
                        >
                          {netDay > 0.005 ? `+${tightNumber(netDay)}` : `−${tightNumber(Math.abs(netDay || a.exp))}`}
                        </span>
                      )}

                      {/* Titik indikator warna semantik ala Monarch */}
                      <span className="cal-dots" aria-hidden>
                        {hasInc && <i className="cal-dot is-inc" />}
                        {hasExp && <i className="cal-dot is-exp" />}
                        {(hasPayDue || hasRecDue) && (
                          <i className={`cal-dot ${hasPayDue ? 'is-pay' : 'is-rec'}`} />
                        )}
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>

            <div className="cal-legend">
              <span>
                <i className="cal-dot is-inc" /> Pemasukan
              </span>
              <span>
                <i className="cal-dot is-exp" /> Pengeluaran
              </span>
              <span>
                <i className="cal-dot is-pay" /> Jatuh tempo
              </span>
            </div>
          </section>

          {/* Agenda Hari Terpilih — langsung terlihat di bawah kalender pada ponsel & lengket di kanan pada desktop */}
          <aside className="card mn-card cal-agenda" aria-label="Detail tanggal terpilih">
            <AnimatePresence mode="wait">
              <motion.div
                key={sel}
                className="cal-agenda-inner"
                initial={{ opacity: 0, transform: tf('translateY(4px)', 'translateY(0px)') }}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
              >
                <div className="cal-ag-head">
                  <div className="cal-ag-title-wrap">
                    <div className="cal-ag-title-row">
                      <h3 className="cal-ag-title">
                        {DAYS[selDate.getDay()]}, {Number(sel.slice(8))} {MONTHS[selDate.getMonth()].slice(0, 3)}
                      </h3>
                      {sel === today && <span className="cal-ag-pill">Hari ini</span>}
                    </div>
                    <span className="cal-ag-sub num">
                      {selAgg?.count ? (
                        <>
                          {selAgg.count} transaksi ·{' '}
                          <strong className={selNet > 0.005 ? 'pos' : selNet < -0.005 ? 'neg' : ''}>
                            <span className="money-val">{formatMoney(selNet, { sign: 'always' })}</span>
                          </strong>
                        </>
                      ) : (
                        'Tidak ada aktivitas'
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="cal-ag-add"
                    onClick={() => openTx({ date: sel })}
                  >
                    <Plus aria-hidden />
                    <span>Catat</span>
                  </button>
                </div>

                {selDues.length > 0 && (
                  <div className="cal-ag-sec">
                    <span className="cal-sec-eyebrow">Jatuh Tempo</span>
                    <div className="cal-tx-list">
                      {selDues.map((d) => (
                        <button
                          key={d.tx.id}
                          type="button"
                          className="cal-tx-row"
                          onClick={() => nav('/hutang-piutang')}
                        >
                          <IconTile
                            icon={d.kind === 'payable' ? 'handshake' : 'hand-coins'}
                            color={d.kind === 'payable' ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                            round
                            size="sm"
                          />
                          <div className="cal-tx-mid">
                            <strong className="truncate">
                              {d.kind === 'payable' ? 'Bayar ke' : 'Tagih'} {d.tx.contact}
                            </strong>
                            <span className="truncate">{d.tx.description}</span>
                          </div>
                          <strong className={`cal-tx-amt num money-val${d.kind === 'receivable' ? ' pos' : ''}`}>
                            {formatMoney(d.remaining)}
                          </strong>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selAgg?.txs.length ? (
                  <div className="cal-tx-list">
                    {selAgg.txs.map((t) => {
                      const v = txView(t, b.acc, t.parentId ? b.txById.get(t.parentId) : undefined);
                      const merchant = txMerchant(t);
                      const title = t.type === 'income' || t.type === 'expense' ? merchant : v.title;
                      const isInc = v.sign > 0;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className="cal-tx-row"
                          onClick={() => openTransaction(t)}
                        >
                          <IconTile icon={v.icon} color={v.color} round size="sm" />
                          <div className="cal-tx-mid">
                            <strong className="truncate">{title}</strong>
                            <span className="truncate">{v.subtitle || v.kind}</span>
                          </div>
                          <strong className={`cal-tx-amt num money-val${isInc ? ' pos' : ''}`}>
                            {isInc ? '+' : ''}
                            {formatMoney(v.amount)}
                          </strong>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="cal-ag-empty">
                    <Inbox className="cal-empty-ico" aria-hidden />
                    <p>Belum ada transaksi pada {formatDate(sel)}.</p>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </aside>

          {/* Kartu Ringkasan Bulan Datar ala Arus Kas Monarch */}
          <section className="card mn-card cal-sum-card" aria-label="Ringkasan bulan">
            <div className="cal-sum-head">
              <h3>Ringkasan {MONTHS[m.getMonth()]}</h3>
              <span className="cal-sum-meta num">{monthStats.active} hari aktif</span>
            </div>
            <div className="cal-sum-list">
              <div className="cal-sum-row">
                <span className="cal-sum-lbl">
                  <i className="cal-dot is-inc" aria-hidden /> Pemasukan
                </span>
                <strong className="num money-val pos">{formatMoney(monthStats.inc)}</strong>
              </div>
              <div className="cal-sum-row">
                <span className="cal-sum-lbl">
                  <i className="cal-dot is-exp" aria-hidden /> Pengeluaran
                </span>
                <strong className="num money-val">{formatMoney(monthStats.exp)}</strong>
              </div>
              <div className="cal-sum-row">
                <span className="cal-sum-lbl">
                  <i className="cal-dot is-net" aria-hidden /> Selisih
                </span>
                <strong
                  className={`num money-val${
                    monthStats.net > 0.005 ? ' pos' : monthStats.net < -0.005 ? ' neg' : ''
                  }`}
                >
                  {formatMoney(monthStats.net, { sign: 'always' })}
                </strong>
              </div>
              {monthStats.maxDay && (
                <button
                  type="button"
                  className="cal-sum-row is-link"
                  onClick={() => moveSel(monthStats.maxDay)}
                >
                  <span className="cal-sum-lbl">Hari pengeluaran tertinggi</span>
                  <span className="cal-sum-peak num">
                    {formatDate(monthStats.maxDay)} ·{' '}
                    <strong className="money-val">{formatMoney(monthStats.maxExp, { compact: true })}</strong>
                  </span>
                </button>
              )}
            </div>
          </section>
        </div>
      ) : (
        <YearView
          year={m.getFullYear()}
          byDay={byDay}
          dues={dues}
          today={today}
          onShiftYear={(n) => shiftPeriod(n)}
          onJumpThisYear={() => moveSel(today)}
          onPick={(d) => {
            setView('month');
            moveSel(d);
          }}
        />
      )}
    </div>
  );
}

function YearView({
  year,
  byDay,
  dues,
  today,
  onShiftYear,
  onJumpThisYear,
  onPick,
}: {
  year: number;
  byDay: Map<string, DayAgg>;
  dues: Map<string, unknown[]>;
  today: string;
  onShiftYear: (n: number) => void;
  onJumpThisYear: () => void;
  onPick: (d: string) => void;
}) {
  const weekStart = usePrefs((s) => s.weekStart);
  const currentYear = Number(today.slice(0, 4));

  const stats = useMemo(() => {
    let max = 0;
    let inc = 0;
    let exp = 0;
    const perMonth = Array(12).fill(0) as number[];
    for (const [d, a] of byDay) {
      if (!d.startsWith(String(year))) continue;
      max = Math.max(max, a.exp);
      inc = round2(inc + a.inc);
      exp = round2(exp + a.exp);
      perMonth[Number(d.slice(5, 7)) - 1] = round2(perMonth[Number(d.slice(5, 7)) - 1] + a.exp);
    }
    return { max, inc, exp, net: round2(inc - exp), perMonth };
  }, [byDay, year]);

  const level = (v: number) =>
    v <= 0 ? 0 : stats.max ? Math.min(4, Math.max(1, Math.ceil(Math.sqrt(v / stats.max) * 4))) : 0;

  return (
    <div className="cal-year-wrap">
      <section className="card mn-card cal-sum-card">
        <div className="cal-card-head">
          <div className="cal-head-left">
            <h2 className="cal-month-title">{year}</h2>
            {year !== currentYear && (
              <button type="button" className="cal-today-btn" onClick={onJumpThisYear}>
                Tahun ini
              </button>
            )}
          </div>
          <div className="cal-nav-pair">
            <button type="button" className="cal-nav-btn" onClick={() => onShiftYear(-1)} aria-label="Tahun sebelumnya">
              <ChevronLeft aria-hidden />
            </button>
            <button type="button" className="cal-nav-btn" onClick={() => onShiftYear(1)} aria-label="Tahun berikutnya">
              <ChevronRight aria-hidden />
            </button>
          </div>
        </div>

        <div className="cal-sum-list">
          <div className="cal-sum-row">
            <span className="cal-sum-lbl">
              <i className="cal-dot is-inc" aria-hidden /> Pemasukan {year}
            </span>
            <strong className="num money-val pos">{formatMoney(stats.inc)}</strong>
          </div>
          <div className="cal-sum-row">
            <span className="cal-sum-lbl">
              <i className="cal-dot is-exp" aria-hidden /> Pengeluaran {year}
            </span>
            <strong className="num money-val">{formatMoney(stats.exp)}</strong>
          </div>
          <div className="cal-sum-row">
            <span className="cal-sum-lbl">
              <i className="cal-dot is-net" aria-hidden /> Selisih
            </span>
            <strong className={`num money-val${stats.net > 0.005 ? ' pos' : stats.net < -0.005 ? ' neg' : ''}`}>
              {formatMoney(stats.net, { sign: 'always' })}
            </strong>
          </div>
          <div className="cal-sum-row">
            <span className="cal-sum-lbl">Rata-rata pengeluaran / bulan</span>
            <strong className="num money-val">{formatMoney(Math.round(stats.exp / 12))}</strong>
          </div>
        </div>
      </section>

      <div className="cal-year-grid">
        {MONTHS.map((mn, mi) => {
          const first = `${year}-${String(mi + 1).padStart(2, '0')}-01`;
          const cells = monthMatrix(first, weekStart);
          return (
            <section key={mn} className="card mn-card cal-ym-card">
              <div className="cal-ym-head">
                <strong>{mn}</strong>
                <span className="num money-val">{formatMoney(stats.perMonth[mi], { compact: true })}</span>
              </div>
              <div className="cal-ym-week" aria-hidden>
                {weekDays(weekStart, 'letter').map((x, i) => (
                  <span key={i}>{x.label}</span>
                ))}
              </div>
              <div className="cal-ym-grid">
                {cells.map((d) => {
                  const out = d.slice(5, 7) !== first.slice(5, 7);
                  if (out) return <span key={d} className="cal-ym-cell is-empty" />;
                  const a = byDay.get(d);
                  const lv = level(a?.exp ?? 0);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`cal-ym-cell lv${lv}${d === today ? ' is-today' : ''}${dues.has(d) ? ' is-due' : ''}`}
                      onClick={() => onPick(d)}
                      title={`${formatDate(d, 'full')}: pengeluaran ${a ? formatMoney(a.exp) : 'Rp 0'}`}
                      aria-label={formatDate(d, 'full')}
                    />
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <div className="cal-year-legend">
        <span>Lebih sedikit</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <i key={l} className={`cal-ym-swatch lv${l}`} />
        ))}
        <span>Lebih banyak</span>
      </div>
    </div>
  );
}
