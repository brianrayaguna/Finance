import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  HandCoins,
  Handshake,
  Pencil,
  Plus,
  Repeat,
  SlidersHorizontal,
  Trash2,
  X,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { usePrefs, useUI } from '../store/ui';
import {
  childCount,
  deleteRecurring,
  deleteTransactions,
  recordRecurringOccurrence,
  skipRecurringOccurrence,
  upsertRecurring,
  useData,
} from '../store/data';
import { confirmDelete, notify } from '../store/history';
import { debtInfos, type DebtInfo } from '../accounting/reports';
import {
  RECURRING_FREQ_LABEL,
  recurringMonthSummary,
  type RecurringOccurrence,
} from '../accounting/consumer';
import type { RecurringFrequency, RecurringItem } from '../accounting/types';
import { addMonths, daysBetween, formatDate, formatMoney, formatMonth, round2 } from '../lib/format';
import { monthMatrix, weekDays } from '../lib/week';
import { parseDebtRouteParams } from '../app/dashboardLinks';
import { Badge, Button, EmptyState, Field, IconTile, Progress, Switch, TextInput } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { AmountInput } from '../components/ui/AmountInput';
import { DatePicker } from '../components/ui/DatePicker';
import { useCategoryOptions, useWalletOptions } from '../components/forms/options';
import { useTopbar } from '../components/layout/TopbarContext';
import '../styles/pages/debts.css';

type RecurringTab = 'upcoming' | 'all';
type TypeFilter = 'all' | 'income' | 'expense' | 'debt';

function dueLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Besok';
  if (diff > 1) return `${diff} hari lagi`;
  return `Lewat ${-diff} hari`;
}

export default function Debts() {
  const b = useBooks();
  const today = useToday();
  const weekStart = usePrefs((s) => s.weekStart);
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [params, setParams] = useSearchParams();

  const [mainTab, setMainTab] = useState<RecurringTab>('upcoming');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<string | null>(today);
  const [activeOpen, setActiveOpen] = useState(true);
  const [debtsOpen, setDebtsOpen] = useState(true);
  const [paidOpen, setPaidOpen] = useState(false);

  const [recModalOpen, setRecModalOpen] = useState(false);
  const [editingRec, setEditingRec] = useState<RecurringItem | undefined>();
  const [debtDrawerId, setDebtDrawerId] = useState<string | null>(() => parseDebtRouteParams(params).drawerId ?? null);

  useEffect(() => {
    const parsed = parseDebtRouteParams(params);
    if (parsed.drawerId) setDebtDrawerId(parsed.drawerId);
    if (parsed.tab === 'payable' || parsed.tab === 'receivable') {
      setMainTab('all');
      setTypeFilter('debt');
    }
    if (parsed.hasTransient) {
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete('tab');
          next.delete('id');
          return next;
        },
        { replace: true },
      );
    }
  }, [params, setParams]);

  const summary = useMemo(() => recurringMonthSummary(b.data, month, today), [b.data, month, today]);
  const allDebts = useMemo(() => debtInfos(b.data, today), [b.data, today]);
  const openDebts = useMemo(() => allDebts.filter((d) => d.status !== 'paid'), [allDebts]);
  const paidDebts = useMemo(() => allDebts.filter((d) => d.status === 'paid'), [allDebts]);
  const drawerDebt = useMemo(
    () => (debtDrawerId ? allDebts.find((d) => d.tx.id === debtDrawerId) ?? null : null),
    [allDebts, debtDrawerId],
  );

  const payRem = useMemo(() => round2(openDebts.filter((d) => d.kind === 'payable').reduce((s, d) => s + d.remaining, 0)), [openDebts]);
  const recRem = useMemo(() => round2(openDebts.filter((d) => d.kind === 'receivable').reduce((s, d) => s + d.remaining, 0)), [openDebts]);

  const cells = useMemo(() => monthMatrix(`${month}-01`, weekStart), [month, weekStart]);
  const weekdays = useMemo(() => weekDays(weekStart), [weekStart]);

  const dayOccurrences = useMemo(() => {
    if (!selectedDay) return [];
    return summary.occurrences.filter((o) => o.date === selectedDay);
  }, [summary.occurrences, selectedDay]);

  const dayDebts = useMemo(() => {
    if (!selectedDay) return [];
    return summary.debtDueInMonth.filter((d) => d.tx.dueDate === selectedDay);
  }, [summary.debtDueInMonth, selectedDay]);

  const recurringItems = useMemo(() => {
    const list = (b.data.recurring ?? []).filter((r) => {
      if (typeFilter === 'income') return r.type === 'income';
      if (typeFilter === 'expense') return r.type === 'expense';
      if (typeFilter === 'debt') return false;
      return true;
    });
    return [...list].sort((a, x) => a.nextDate.localeCompare(x.nextDate));
  }, [b.data.recurring, typeFilter]);

  const openNewRec = () => {
    setEditingRec(undefined);
    setRecModalOpen(true);
  };

  const addMenuItems = [
    { label: 'Tambah transaksi rutin', icon: Repeat, onSelect: openNewRec },
    { label: 'Catat hutang baru', icon: Handshake, onSelect: () => openTx({ type: 'payable_new' }) },
    { label: 'Catat piutang baru', icon: HandCoins, onSelect: () => openTx({ type: 'receivable_new' }) },
  ];

  const filterMenuItems = [
    { label: 'Semua', checked: typeFilter === 'all', onSelect: () => setTypeFilter('all') },
    { label: 'Pemasukan rutin', checked: typeFilter === 'income', onSelect: () => setTypeFilter('income') },
    { label: 'Pengeluaran rutin', checked: typeFilter === 'expense', onSelect: () => setTypeFilter('expense') },
    { label: 'Hutang & piutang', checked: typeFilter === 'debt', onSelect: () => setTypeFilter('debt') },
  ];

  useTopbar(
    {
      title: 'Rutin',
      right: (
        <div className="tb-action-pair">
          <Menu
            ariaLabel="Saring rutin"
            items={filterMenuItems}
            trigger={(p) => (
              <button type="button" className={`tb-btn${typeFilter !== 'all' ? ' on' : ''}`} aria-label="Saring" {...p}>
                <SlidersHorizontal aria-hidden />
              </button>
            )}
          />
          <Menu
            ariaLabel="Tambah rutin atau tagihan"
            items={addMenuItems}
            trigger={(p) => (
              <button type="button" className="tb-btn" aria-label="Tambah" {...p}>
                <Plus aria-hidden />
              </button>
            )}
          />
        </div>
      ),
    },
    [typeFilter],
  );

  const handleRecordOccurrence = (oc: RecurringOccurrence) => {
    const res = recordRecurringOccurrence(oc.item.id, { date: oc.date });
    if (res.historyId) {
      notify(`${oc.item.name} (${formatMoney(oc.amount)}) dicatat`, res.historyId);
    }
  };

  const handleSkipOccurrence = (oc: RecurringOccurrence) => {
    const hid = skipRecurringOccurrence(oc.item.id, oc.date);
    if (hid) notify(`Jadwal ${oc.item.name} dilewati`, hid);
  };

  const payDebtNow = (d: DebtInfo) =>
    openTx({
      type: d.kind === 'payable' ? 'payable_pay' : 'receivable_collect',
      parentId: d.tx.id,
      amount: d.remaining,
    });

  const removeDebt = async (d: DebtInfo) => {
    const kids = childCount([d.tx.id]);
    const ok = await confirmDelete({
      title: `Hapus ${d.kind === 'payable' ? 'hutang' : 'piutang'} ${d.tx.contact}?`,
      message: kids ? `Termasuk ${kids} catatan pembayaran.` : 'Catatan akan dihapus.',
      run: () => deleteTransactions([d.tx.id]),
      notice: 'Catatan dihapus',
    });
    if (ok && debtDrawerId === d.tx.id) setDebtDrawerId(null);
  };

  const incRatio = summary.incomeTotal > 0 ? summary.incomeReceived / summary.incomeTotal : 0;
  const expRatio = summary.expenseTotal > 0 ? summary.expensePaid / summary.expenseTotal : 0;

  return (
    <div className="rut-page">
      <header className="rut-desk-head">
        <h1 className="page-title">Rutin &amp; Tagihan</h1>
        <div className="row gap-2">
          <Menu
            ariaLabel="Saring rutin"
            items={filterMenuItems}
            trigger={(p) => (
              <Button size="sm" variant="ghost" icon={SlidersHorizontal} {...p}>
                {typeFilter === 'all' ? 'Filter' : filterMenuItems.find((x) => x.checked)?.label}
              </Button>
            )}
          />
          <Menu
            ariaLabel="Tambah rutin"
            items={addMenuItems}
            trigger={(p) => (
              <Button size="sm" variant="primary" icon={Plus} {...p}>
                Tambah
              </Button>
            )}
          />
        </div>
      </header>

      {/* 2-tab pil segmen ala Monarch iOS: MENDATANG | SEMUA RUTIN */}
      <div className="rut-seg" role="tablist" aria-label="Tampilan rutin">
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === 'upcoming'}
          className={`rut-seg-btn${mainTab === 'upcoming' ? ' on' : ''}`}
          onClick={() => setMainTab('upcoming')}
        >
          MENDATANG
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === 'all'}
          className={`rut-seg-btn${mainTab === 'all' ? ' on' : ''}`}
          onClick={() => setMainTab('all')}
        >
          SEMUA RUTIN
        </button>
      </div>

      {mainTab === 'upcoming' ? (
        <div className="rut-upcoming">
          {/* Kalender bulanan bertitik ala Monarch iOS */}
          <section className="card mn-card rut-cal-card">
            <div className="rut-cal-head">
              <strong>{formatMonth(month)}</strong>
              <div className="rut-cal-nav">
                <button
                  type="button"
                  className="rut-cal-btn"
                  onClick={() => {
                    const next = addMonths(`${month}-01`, -1).slice(0, 7);
                    setMonth(next);
                    setSelectedDay(null);
                  }}
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft aria-hidden />
                </button>
                <button
                  type="button"
                  className="rut-cal-btn"
                  onClick={() => {
                    const next = addMonths(`${month}-01`, 1).slice(0, 7);
                    setMonth(next);
                    setSelectedDay(null);
                  }}
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight aria-hidden />
                </button>
              </div>
            </div>

            <div className="rut-cal-wk">
              {weekdays.map((w) => (
                <span key={w.label}>{w.label.toUpperCase()}</span>
              ))}
            </div>

            <div className="rut-cal-grid">
              {cells.map((iso) => {
                const inMonth = iso.slice(0, 7) === month;
                const isToday = iso === today;
                const isSel = iso === selectedDay;
                const dots = summary.dotsByDate[iso];
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`rut-cal-day${!inMonth ? ' is-out' : ''}${isToday ? ' is-today' : ''}${isSel ? ' is-sel' : ''}`}
                    onClick={() => setSelectedDay(iso)}
                  >
                    <span className="num">{Number(iso.slice(8, 10))}</span>
                    <span className="rut-dots" aria-hidden>
                      {dots?.income && <i className="rut-dot is-inc" />}
                      {dots?.expense && <i className="rut-dot is-exp" />}
                      {dots?.debt && <i className="rut-dot is-debt" />}
                      {dots?.receivable && <i className="rut-dot is-rec" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Detail hari terpilih di bawah kalender */}
            {selectedDay && (dayOccurrences.length > 0 || dayDebts.length > 0) && (
              <div className="rut-day-panel">
                <div className="rut-day-panel-head">
                  <strong>{formatDate(selectedDay, 'long')}</strong>
                  <button type="button" className="rut-day-close" onClick={() => setSelectedDay(null)} aria-label="Tutup hari">
                    <X aria-hidden />
                  </button>
                </div>
                {dayOccurrences.map((oc) => {
                  const cat = oc.item.categoryId ? b.acc.get(oc.item.categoryId) : undefined;
                  return (
                    <div key={oc.id} className="rut-day-item">
                      <IconTile icon={cat?.icon ?? 'repeat'} color={cat?.color ?? 'var(--teal)'} round size="sm" />
                      <div className="rut-day-mid">
                        <strong className="truncate">{oc.item.name}</strong>
                        <span>
                          {RECURRING_FREQ_LABEL[oc.item.frequency]}
                          {oc.status === 'paid' ? ' · Tercatat' : oc.status === 'overdue' ? ' · Terlewat' : ''}
                        </span>
                      </div>
                      <div className="rut-day-end">
                        <strong className={`num money-val${oc.item.type === 'income' ? ' pos' : ''}`}>
                          {oc.item.type === 'income' ? '+' : ''}
                          {formatMoney(oc.amount)}
                        </strong>
                        {oc.status === 'paid' ? (
                          <Badge tone="pos" icon={CircleCheck}>
                            Selesai
                          </Badge>
                        ) : (
                          <div className="row gap-1">
                            <Button size="sm" variant="primary" onClick={() => handleRecordOccurrence(oc)}>
                              Catat
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => handleSkipOccurrence(oc)}>
                              Lewati
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {dayDebts.map((d) => (
                  <div key={d.tx.id} className="rut-day-item">
                    <IconTile
                      icon={d.kind === 'payable' ? 'handshake' : 'hand-coins'}
                      color={d.kind === 'payable' ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                      round
                      size="sm"
                    />
                    <div className="rut-day-mid">
                      <strong className="truncate">{d.tx.contact}</strong>
                      <span>{d.kind === 'payable' ? 'Jatuh tempo hutang' : 'Jatuh tempo piutang'}</span>
                    </div>
                    <div className="rut-day-end">
                      <strong className="num money-val">{formatMoney(d.remaining)}</strong>
                      <Button size="sm" variant="primary" onClick={() => payDebtNow(d)}>
                        {d.kind === 'payable' ? 'Bayar' : 'Terima'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Kartu progres ringkasan bulanan ala Monarch iOS */}
          {(typeFilter === 'all' || typeFilter === 'income') && (
            <section className="card mn-card rut-prog-card">
              <div className="rut-prog-top">
                <strong>Pemasukan</strong>
                <span className="num money-val">{formatMoney(summary.incomeTotal)} total</span>
              </div>
              <Progress value={incRatio} color="var(--pos)" label="Pemasukan rutin" />
              <div className="rut-prog-bot num">
                <span className="money-val">{formatMoney(summary.incomeReceived)} diterima</span>
                <span className="money-val">{formatMoney(summary.incomeRemaining)} tersisa</span>
              </div>
            </section>
          )}

          {(typeFilter === 'all' || typeFilter === 'expense') && (
            <section className="card mn-card rut-prog-card">
              <div className="rut-prog-top">
                <strong>Pengeluaran</strong>
                <span className="num money-val">{formatMoney(summary.expenseTotal)} total</span>
              </div>
              {summary.expenseTotal > 0 ? (
                <>
                  <Progress value={expRatio} color="var(--teal)" label="Pengeluaran rutin" />
                  <div className="rut-prog-bot num">
                    <span className="money-val">{formatMoney(summary.expensePaid)} terbayar</span>
                    <span className="money-val">{formatMoney(summary.expenseRemaining)} tersisa</span>
                  </div>
                </>
              ) : (
                <button type="button" className="rut-add-inline" onClick={openNewRec}>
                  + Tambah pengeluaran rutin
                </button>
              )}
            </section>
          )}

          {(typeFilter === 'all' || typeFilter === 'debt') && (
            <section className="card mn-card rut-prog-card">
              <div className="rut-prog-top">
                <strong>Hutang &amp; Piutang Aktif</strong>
                <span className="num">{openDebts.length} catatan</span>
              </div>
              <div className="rut-debt-mini">
                <div>
                  <span className="rut-dm-lbl">Sisa hutang</span>
                  <strong className="num money-val neg">{formatMoney(payRem)}</strong>
                </div>
                <div>
                  <span className="rut-dm-lbl">Sisa piutang</span>
                  <strong className="num money-val pos">{formatMoney(recRem)}</strong>
                </div>
              </div>
              {openDebts.length > 0 && (
                <div className="rut-debt-quick-list">
                  {openDebts.slice(0, 4).map((d) => (
                    <div key={d.tx.id} className="rut-debt-quick-row">
                      <button type="button" className="rut-dq-main" onClick={() => setDebtDrawerId(d.tx.id)}>
                        <strong className="truncate">{d.tx.contact || d.tx.description}</strong>
                        <span>
                          {d.kind === 'payable' ? 'Hutang' : 'Piutang'}
                          {d.tx.dueDate ? ` · ${dueLabel(d.tx.dueDate, today)}` : ''}
                        </span>
                      </button>
                      <strong className="num money-val">{formatMoney(d.remaining)}</strong>
                      <Button size="sm" variant="ghost" onClick={() => payDebtNow(d)}>
                        {d.kind === 'payable' ? 'Bayar' : 'Terima'}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
        /* TAB SEMUA RUTIN */
        <div className="rut-all">
          {typeFilter !== 'debt' && (
            <section className="card mn-card mbg-group-card">
              <button
                type="button"
                className="rut-sec-head"
                aria-expanded={activeOpen}
                onClick={() => setActiveOpen((v) => !v)}
              >
                <ChevronDown className="mbg-gh-chev" aria-hidden />
                <strong>Aktif</strong>
                <span className="rut-sec-cnt num">{recurringItems.length}</span>
              </button>
              {activeOpen && (
                <div className="mbg-group-body">
                  {recurringItems.length === 0 ? (
                    <EmptyState
                      compact
                      icon={CalendarClock}
                      title="Belum ada jadwal rutin"
                      text="Tambahkan gaji bulanan, sewa, listrik, atau langganan agar kalender otomatis memantau jatuh tempo."
                      action={
                        <Button size="sm" variant="primary" icon={Plus} onClick={openNewRec}>
                          Tambah rutin
                        </Button>
                      }
                    />
                  ) : (
                    recurringItems.map((item) => {
                      const cat = item.categoryId ? b.acc.get(item.categoryId) : undefined;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="rut-item-row"
                          onClick={() => {
                            setEditingRec(item);
                            setRecModalOpen(true);
                          }}
                        >
                          <IconTile icon={cat?.icon ?? 'repeat'} color={cat?.color ?? 'var(--teal)'} round size="md" />
                          <div className="rut-item-mid">
                            <strong className="truncate">{item.name}</strong>
                            <span>{RECURRING_FREQ_LABEL[item.frequency]}</span>
                          </div>
                          <div className="rut-item-end">
                            <strong className={`num money-val${item.type === 'income' ? ' pos' : ''}`}>
                              {item.type === 'income' ? '+' : ''}
                              {formatMoney(item.amount)}
                            </strong>
                            <span className="rut-item-due">{dueLabel(item.nextDate, today)}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </section>
          )}

          {/* Hutang & Piutang Aktif */}
          <section className="card mn-card mbg-group-card">
            <button
              type="button"
              className="rut-sec-head"
              aria-expanded={debtsOpen}
              onClick={() => setDebtsOpen((v) => !v)}
            >
              <ChevronDown className="mbg-gh-chev" aria-hidden />
              <strong>Hutang &amp; Piutang Aktif</strong>
              <span className="rut-sec-cnt num">{openDebts.length}</span>
            </button>
            {debtsOpen && (
              <div className="mbg-group-body">
                {openDebts.length === 0 ? (
                  <p className="cf-empty-note px-4">Tidak ada hutang atau piutang aktif.</p>
                ) : (
                  openDebts.map((d) => (
                    <button key={d.tx.id} type="button" className="rut-item-row" onClick={() => setDebtDrawerId(d.tx.id)}>
                      <IconTile
                        icon={d.kind === 'payable' ? 'handshake' : 'hand-coins'}
                        color={d.kind === 'payable' ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                        round
                        size="md"
                      />
                      <div className="rut-item-mid">
                        <strong className="truncate">{d.tx.contact || 'Tanpa kontak'}</strong>
                        <span className="truncate">{d.tx.description || (d.kind === 'payable' ? 'Hutang' : 'Piutang')}</span>
                      </div>
                      <div className="rut-item-end">
                        <strong className={`num money-val${d.kind === 'payable' ? ' neg' : ' pos'}`}>
                          {formatMoney(d.remaining)}
                        </strong>
                        <span className="rut-item-due">
                          {d.tx.dueDate ? dueLabel(d.tx.dueDate, today) : 'Tanpa jatuh tempo'}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </section>

          {paidDebts.length > 0 && (
            <section className="card mn-card mbg-group-card">
              <button
                type="button"
                className="rut-sec-head"
                aria-expanded={paidOpen}
                onClick={() => setPaidOpen((v) => !v)}
              >
                <ChevronDown className="mbg-gh-chev" aria-hidden />
                <strong>Hutang &amp; Piutang Lunas</strong>
                <span className="rut-sec-cnt num">{paidDebts.length}</span>
              </button>
              {paidOpen && (
                <div className="mbg-group-body">
                  {paidDebts.map((d) => (
                    <button key={d.tx.id} type="button" className="rut-item-row is-paid" onClick={() => setDebtDrawerId(d.tx.id)}>
                      <IconTile icon="circle-check" color="var(--pos)" round size="sm" />
                      <div className="rut-item-mid">
                        <strong className="truncate">{d.tx.contact || d.tx.description}</strong>
                        <span>Lunas · {formatDate(d.lastPayment ?? d.tx.date)}</span>
                      </div>
                      <strong className="num money-val">{formatMoney(d.tx.amount)}</strong>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {recModalOpen && (
        <RecurringModal
          key={editingRec?.id ?? 'new'}
          open
          editing={editingRec}
          today={today}
          onClose={() => {
            setRecModalOpen(false);
            setEditingRec(undefined);
          }}
        />
      )}

      {/* Detail Hutang / Piutang */}
      {drawerDebt && (
        <Modal
          open
          onClose={() => setDebtDrawerId(null)}
          title={drawerDebt.tx.contact || 'Detail'}
          subtitle={`${drawerDebt.kind === 'payable' ? 'Hutang' : 'Piutang'} · ${formatDate(drawerDebt.tx.date, 'long')}`}
          size="md"
          headerExtra={
            <div className="row gap-1">
              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => editTx(drawerDebt.tx)}>
                Ubah
              </Button>
              <Button size="sm" variant="danger-ghost" iconOnly icon={Trash2} onClick={() => void removeDebt(drawerDebt)} aria-label="Hapus" />
            </div>
          }
          footer={
            drawerDebt.status !== 'paid' ? (
              <Button variant="primary" icon={Check} onClick={() => payDebtNow(drawerDebt)}>
                {drawerDebt.kind === 'payable' ? 'Catat pembayaran' : 'Catat penerimaan'}
              </Button>
            ) : undefined
          }
        >
          <div className="mn-sheet-form">
            <dl className="acc-summary-kv">
              <div className="acc-kv-row">
                <dt>Nominal pokok</dt>
                <dd className="num money-val">{formatMoney(drawerDebt.tx.amount)}</dd>
              </div>
              <div className="acc-kv-row">
                <dt>Sudah {drawerDebt.kind === 'payable' ? 'dibayar' : 'diterima'}</dt>
                <dd className="num money-val pos">{formatMoney(drawerDebt.paid)}</dd>
              </div>
              <div className="acc-kv-row">
                <dt>Sisa</dt>
                <dd className="num money-val neg">{formatMoney(drawerDebt.remaining)}</dd>
              </div>
              {drawerDebt.tx.dueDate && (
                <div className="acc-kv-row">
                  <dt>Jatuh tempo</dt>
                  <dd>{formatDate(drawerDebt.tx.dueDate, 'long')}</dd>
                </div>
              )}
            </dl>
            {drawerDebt.payments.length > 0 && (
              <div className="rl-section">
                <span className="mn-section-eyebrow">Riwayat Pembayaran ({drawerDebt.payments.length})</span>
                {drawerDebt.payments.map((p) => (
                  <button key={p.id} type="button" className="rl-preview-row" onClick={() => editTx(p)}>
                    <div className="rl-preview-left">
                      <strong>{p.description || formatDate(p.date, 'long')}</strong>
                      <span>{formatDate(p.date)}</span>
                    </div>
                    <strong className="num money-val pos">{formatMoney(p.amount)}</strong>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

const FREQ_OPTIONS: { value: RecurringFrequency; label: string }[] = [
  { value: 'monthly', label: 'Setiap bulan' },
  { value: 'every_4_weeks', label: 'Setiap 4 minggu' },
  { value: 'biweekly', label: 'Setiap 2 minggu' },
  { value: 'weekly', label: 'Setiap minggu' },
  { value: 'quarterly', label: 'Setiap 3 bulan' },
  { value: 'yearly', label: 'Setiap tahun' },
];

function RecurringModal({
  open,
  editing,
  today,
  onClose,
}: {
  open: boolean;
  editing?: RecurringItem;
  today: string;
  onClose: () => void;
}) {
  const wallets = useWalletOptions(false);
  const expCats = useCategoryOptions('expense');
  const revCats = useCategoryOptions('revenue');
  const existing = useData((s) => s.data.recurring);
  void existing;

  const [type, setType] = useState<'income' | 'expense'>(editing?.type ?? 'expense');
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState<number | null>(editing?.amount ?? null);
  const [frequency, setFrequency] = useState<RecurringFrequency>(editing?.frequency ?? 'monthly');
  const [nextDate, setNextDate] = useState(editing?.nextDate ?? today);
  const [accountId, setAccountId] = useState(editing?.accountId ?? wallets[0]?.value ?? '');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [active, setActive] = useState(editing?.active ?? true);

  const cats = type === 'income' ? revCats : expCats;
  const canSave = !!name.trim() && (amount ?? 0) > 0 && !!nextDate;

  const submit = () => {
    if (!canSave) return;
    const saved = upsertRecurring({
      ...(editing ? { id: editing.id } : {}),
      name: name.trim(),
      merchant: name.trim(),
      type,
      amount: amount ?? 0,
      frequency,
      nextDate,
      accountId: accountId || undefined,
      categoryId: categoryId || undefined,
      active,
    });
    if (saved.historyId) notify(editing ? 'Jadwal rutin diperbarui' : 'Jadwal rutin ditambahkan', saved.historyId);
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    if (
      await confirmDelete({
        title: `Hapus jadwal "${editing.name}"?`,
        message: 'Transaksi yang sudah tercatat tidak akan terhapus.',
        run: () => deleteRecurring(editing.id),
        notice: 'Jadwal rutin dihapus',
      })
    )
      onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Ubah Transaksi Rutin' : 'Tambah Transaksi Rutin'}
      size="md"
      headerExtra={
        editing ? (
          <Button size="sm" variant="danger-ghost" iconOnly icon={Trash2} onClick={() => void remove()} aria-label="Hapus jadwal" />
        ) : null
      }
      onSubmit={submit}
      submitLabel="Simpan"
    >
      <div className="mn-sheet-form">
        <div className="rl-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={type === 'expense'}
            className={`rl-tab${type === 'expense' ? ' on' : ''}`}
            onClick={() => {
              setType('expense');
              setCategoryId('');
            }}
          >
            PENGELUARAN
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={type === 'income'}
            className={`rl-tab${type === 'income' ? ' on' : ''}`}
            onClick={() => {
              setType('income');
              setCategoryId('');
            }}
          >
            PEMASUKAN
          </button>
        </div>

        <Field label="Nama / Merchant">
          <TextInput value={name} onChange={setName} placeholder="mis. Sewa Apartemen, Gaji, Netflix" autoFocus />
        </Field>
        <div className="mn-kv-grid2">
          <Field label="Nominal">
            <AmountInput variant="inline" value={amount} onChange={setAmount} placeholder="0" />
          </Field>
          <Field label="Frekuensi">
            <Select value={frequency} onChange={setFrequency} options={FREQ_OPTIONS} />
          </Field>
        </div>
        <div className="mn-kv-grid2">
          <Field label="Tanggal berikutnya">
            <DatePicker value={nextDate} onChange={setNextDate} compact />
          </Field>
          <Field label="Akun">
            <Select value={accountId} onChange={setAccountId} options={wallets} />
          </Field>
        </div>
        <Field label="Kategori">
          <Select value={categoryId} onChange={setCategoryId} options={cats} placeholder="Pilih kategori…" searchable />
        </Field>
        {editing && (
          <label className="mn-toggle-row">
            <span className="mn-toggle-copy">
              <strong>Jadwal aktif</strong>
              <span>Matikan untuk menjeda sementara tanpa menghapus</span>
            </span>
            <Switch checked={active} onChange={setActive} label="Jadwal aktif" />
          </label>
        )}
      </div>
    </Modal>
  );
}
