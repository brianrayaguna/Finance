import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Handshake,
  HandCoins,
  Search,
  Ellipsis,
  Pencil,
  Trash2,
  CircleCheck,
  Receipt,
  X,
  CalendarClock,
  ChevronRight,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useUI } from '../store/ui';
import { deleteTransactions, childCount } from '../store/data';
import { confirmDelete } from '../store/history';
import { debtInfos, type DebtInfo } from '../accounting/reports';
import type { Transaction } from '../accounting/types';
import { formatDate, formatMoney, normalize, relativeDay, round2 } from '../lib/format';
import { parseDebtRouteParams } from '../app/dashboardLinks';
import { Badge, Button, EmptyState, Money, Progress, IconTile } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { Modal } from '../components/ui/Modal';
import '../styles/pages/debts.css';

type TabFilter = 'all' | 'payable' | 'receivable' | 'paid';

function StatusBadge({ d }: { d: DebtInfo }) {
  if (d.status === 'paid') {
    if (d.writtenOff > 0.005) {
      return d.paid <= 0.005 ? <Badge>Dihapusbukukan</Badge> : <Badge tone="pos" icon={CircleCheck}>Selesai</Badge>;
    }
    return <Badge tone="pos" icon={CircleCheck}>Lunas</Badge>;
  }
  if (d.status === 'overdue') return <Badge tone="neg" dot>Lewat {-(d.daysToDue ?? 0)} hari</Badge>;
  if (d.status === 'due_soon') {
    return <Badge tone="warn" dot>{d.daysToDue === 0 ? 'Jatuh tempo hari ini' : `${d.daysToDue} hari lagi`}</Badge>;
  }
  if (d.tx.dueDate) return <Badge dot>JT {formatDate(d.tx.dueDate)}</Badge>;
  return <Badge>Tanpa jatuh tempo</Badge>;
}

export default function Debts() {
  const b = useBooks();
  const today = useToday();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [params, setParams] = useSearchParams();
  const initialRoute = parseDebtRouteParams(params);
  const [tab, setTab] = useState<TabFilter>(() => initialRoute.tab ?? 'all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [q, setQ] = useState('');
  const [drawerId, setDrawerId] = useState<string | null>(() => initialRoute.drawerId ?? null);

  useEffect(() => {
    const parsed = parseDebtRouteParams(params);
    if (parsed.tab) {
      setTab(parsed.tab);
      setOnlyOverdue(false);
    }
    if (parsed.drawerId) setDrawerId(parsed.drawerId);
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

  const all = useMemo(() => debtInfos(b.data, today), [b, today]);

  const stats = useMemo(() => {
    const payOpen = all.filter((d) => d.kind === 'payable' && d.status !== 'paid');
    const recOpen = all.filter((d) => d.kind === 'receivable' && d.status !== 'paid');
    const payAll = all.filter((d) => d.kind === 'payable');
    const recAll = all.filter((d) => d.kind === 'receivable');
    const payRem = round2(payOpen.reduce((s, d) => s + d.remaining, 0));
    const payPaid = round2(payAll.reduce((s, d) => s + d.paid, 0));
    const payTotal = round2(payAll.reduce((s, d) => s + d.tx.amount, 0));
    const recRem = round2(recOpen.reduce((s, d) => s + d.remaining, 0));
    const recPaid = round2(recAll.reduce((s, d) => s + d.paid, 0));
    const recTotal = round2(recAll.reduce((s, d) => s + d.tx.amount, 0));
    const overdue = all.filter((d) => d.status === 'overdue');
    const overdueAmt = round2(overdue.reduce((s, d) => s + d.remaining, 0));
    return {
      payOpenCount: payOpen.length,
      recOpenCount: recOpen.length,
      payRem,
      payPaid,
      payRatio: payTotal > 0 ? payPaid / payTotal : 0,
      recRem,
      recPaid,
      recRatio: recTotal > 0 ? recPaid / recTotal : 0,
      netPos: round2(recRem - payRem),
      overdueCount: overdue.length,
      overdueAmt,
    };
  }, [all]);

  const list = useMemo(() => {
    const nq = normalize(q.trim());
    return all
      .filter((d) => {
        if (tab === 'paid') {
          if (d.status !== 'paid') return false;
        } else {
          if (d.status === 'paid') return false;
          if (tab === 'payable' && d.kind !== 'payable') return false;
          if (tab === 'receivable' && d.kind !== 'receivable') return false;
        }
        if (onlyOverdue && d.status !== 'overdue') return false;
        if (nq && !normalize(`${d.tx.contact} ${d.tx.description} ${d.tx.ref}`).includes(nq)) return false;
        return true;
      })
      .sort((x, y) => {
        if (x.status === 'overdue' && y.status !== 'overdue') return -1;
        if (y.status === 'overdue' && x.status !== 'overdue') return 1;
        const dx = x.tx.dueDate ?? '9999-12-31';
        const dy = y.tx.dueDate ?? '9999-12-31';
        return dx < dy ? -1 : dx > dy ? 1 : y.remaining - x.remaining;
      });
  }, [all, tab, onlyOverdue, q]);

  const drawerDebt = useMemo(() => (drawerId ? all.find((d) => d.tx.id === drawerId) ?? null : null), [all, drawerId]);

  const payNow = (d: DebtInfo) =>
    openTx({
      type: d.kind === 'payable' ? 'payable_pay' : 'receivable_collect',
      parentId: d.tx.id,
      amount: d.remaining,
    });

  const remove = async (d: DebtInfo) => {
    const kids = childCount([d.tx.id]);
    const ok = await confirmDelete({
      title: `Hapus ${d.kind === 'payable' ? 'hutang' : 'piutang'} ${d.tx.contact}?`,
      message: kids ? `Termasuk ${kids} catatan pembayaran. Tindakan ini dapat diurungkan.` : 'Tindakan ini dapat diurungkan.',
      run: () => deleteTransactions([d.tx.id]),
      notice: 'Catatan dihapus',
    });
    if (ok && drawerId === d.tx.id) setDrawerId(null);
  };

  return (
    <div className="rec-page">
      <header className="rec-header">
        <div className="rec-header-left">
          <h1 className="page-title">Tagihan Rutin</h1>
          <nav className="mn-inline-tabs" role="tablist" aria-label="Saring tagihan rutin">
            {(
              [
                ['all', 'Semua'],
                ['payable', 'Hutang'],
                ['receivable', 'Piutang'],
                ['paid', 'Lunas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`mn-inline-tab${tab === id ? ' active' : ''}`}
                onClick={() => {
                  setTab(id);
                  setOnlyOverdue(false);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="rec-header-right">
          <div className="rec-search-box">
            <Search className="rec-search-ico" aria-hidden />
            <input
              type="search"
              className="rec-search-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari kontak atau tagihan…"
              aria-label="Cari kontak atau keterangan"
            />
            {q && (
              <button type="button" className="rec-search-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
                <X aria-hidden />
              </button>
            )}
          </div>

          <Button size="sm" icon={HandCoins} onClick={() => openTx({ type: 'receivable_new' })}>
            Catat piutang
          </Button>
          <Button size="sm" variant="primary" icon={Plus} onClick={() => openTx({ type: 'payable_new' })}>
            Catat hutang
          </Button>
        </div>
      </header>

      {stats.overdueCount > 0 && (
        <div className="rec-alert-banner" role="status">
          <span>
            Ada <strong>{stats.overdueCount} tagihan</strong> melewati jatuh tempo (
            <span className="num money-val">{formatMoney(stats.overdueAmt)}</span>).
          </span>
          <button
            type="button"
            className="rec-alert-action"
            onClick={() => {
              setTab('all');
              setOnlyOverdue((v) => !v);
            }}
          >
            {onlyOverdue ? 'Tampilkan semua' : 'Tinjau sekarang'}
          </button>
        </div>
      )}

      <section className="card rec-hero-card" aria-label="Ringkasan hutang dan piutang">
        <div className="rec-hero-col">
          <div className="rec-hero-head">
            <span className="rec-hero-title">Hutang</span>
            <span className="rec-hero-total num money-val">{formatMoney(stats.payRem)} tersisa</span>
          </div>
          <Progress value={stats.payRatio} thin color="var(--tone-payable)" label="Progres pelunasan hutang" />
          <div className="rec-hero-foot">
            <span className="num money-val">{formatMoney(stats.payPaid)} dibayar</span>
            <span>{stats.payOpenCount} aktif</span>
          </div>
        </div>

        <div className="rec-hero-col">
          <div className="rec-hero-head">
            <span className="rec-hero-title">Piutang</span>
            <span className="rec-hero-total num money-val">{formatMoney(stats.recRem)} tersisa</span>
          </div>
          <Progress value={stats.recRatio} thin color="var(--tone-receivable)" label="Progres penerimaan piutang" />
          <div className="rec-hero-foot">
            <span className="num money-val">{formatMoney(stats.recPaid)} diterima</span>
            <span>{stats.recOpenCount} aktif</span>
          </div>
        </div>

        <div className="rec-hero-col">
          <div className="rec-hero-head">
            <span className="rec-hero-title">Posisi bersih</span>
            <span className={`rec-hero-total num money-val${stats.netPos > 0 ? ' pos' : stats.netPos < 0 ? ' neg' : ''}`}>
              {formatMoney(stats.netPos, { sign: 'always' })}
            </span>
          </div>
          <div className="rec-hero-net-sub">
            {stats.netPos > 0
              ? 'Piutang lebih besar dari sisa hutang'
              : stats.netPos < 0
                ? 'Sisa hutang lebih besar dari piutang'
                : 'Hutang dan piutang seimbang'}
          </div>
        </div>
      </section>

      <section className="card mn-card rec-list-card" aria-label="Daftar tagihan hutang dan piutang">
        <div className="mn-head">
          <div className="mn-head-inline">
            <h2 className="card-title">
              {onlyOverdue
                ? 'Melewati jatuh tempo'
                : tab === 'payable'
                  ? 'Daftar hutang'
                  : tab === 'receivable'
                    ? 'Daftar piutang'
                    : tab === 'paid'
                      ? 'Riwayat lunas'
                      : 'Semua tagihan aktif'}
            </h2>
            <span className="mn-head-sub">{list.length} catatan</span>
          </div>
          {onlyOverdue && (
            <Button size="sm" variant="ghost" onClick={() => setOnlyOverdue(false)}>
              Tampilkan semua
            </Button>
          )}
        </div>

        {list.length === 0 ? (
          <EmptyState
            icon={tab === 'receivable' ? HandCoins : Handshake}
            title={tab === 'paid' ? 'Belum ada yang lunas' : 'Belum ada tagihan pada tampilan ini'}
            text="Catat hutang, cicilan, atau piutang agar jadwal jatuh temponya terpantau di sini."
            action={
              <Button variant="primary" icon={Plus} onClick={() => openTx({ type: tab === 'receivable' ? 'receivable_new' : 'payable_new' })}>
                {tab === 'receivable' ? 'Catat piutang' : 'Catat hutang'}
              </Button>
            }
          />
        ) : (
          <div className="rec-rows">
            {list.map((d) => {
              const isPay = d.kind === 'payable';
              const pct = d.tx.amount ? (d.paid + d.writtenOff) / d.tx.amount : 0;
              return (
                <div key={d.tx.id} className="rec-row">
                  <button type="button" className="rec-row-main" onClick={() => setDrawerId(d.tx.id)}>
                    <IconTile
                      icon={isPay ? 'handshake' : 'hand-coins'}
                      color={isPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                      size="md"
                    />
                    <div className="rec-row-id">
                      <span className="rec-row-name truncate">{d.tx.contact || 'Tanpa nama'}</span>
                      <span className="rec-row-sub truncate">
                        {isPay ? 'Bayar hutang' : 'Tagih piutang'} · {d.tx.description || formatDate(d.tx.date)}
                      </span>
                    </div>

                    <div className="rec-row-status">
                      <StatusBadge d={d} />
                    </div>

                    <div className="rec-row-prog">
                      <Progress
                        value={pct}
                        thin
                        label="Porsi terbayar"
                        color={d.status === 'paid' ? 'var(--pos)' : isPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                      />
                    </div>

                    <div className="rec-row-amt">
                      <strong className={`num money-val${d.status === 'overdue' ? ' neg' : ''}`}>
                        <Money value={d.remaining} />
                      </strong>
                      <span className="rec-row-meta num money-val">
                        dari {formatMoney(d.tx.amount, { compact: true })}
                      </span>
                    </div>

                    <ChevronRight className="rec-row-chev" aria-hidden />
                  </button>

                  {d.status !== 'paid' && (
                    <Button size="sm" className="rec-quick-btn" onClick={() => payNow(d)}>
                      {isPay ? 'Bayar' : 'Terima'}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {drawerDebt && (
        <Modal
          open
          onClose={() => setDrawerId(null)}
          variant="drawer"
          title={drawerDebt.tx.contact || 'Tanpa nama'}
          subtitle={`${drawerDebt.kind === 'payable' ? 'Hutang' : 'Piutang'} · ${drawerDebt.tx.ref}`}
        >
          <div className="rec-drawer-body">
            <DebtDetailDrawer
              debt={drawerDebt}
              today={today}
              onPay={(d) => {
                setDrawerId(null);
                payNow(d);
              }}
              onEdit={(t) => {
                setDrawerId(null);
                editTx(t);
              }}
              onDelete={remove}
              onWriteoff={(d) => {
                setDrawerId(null);
                openTx({ type: 'receivable_writeoff', parentId: d.tx.id, amount: d.remaining });
              }}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

function DebtDetailDrawer({
  debt,
  today,
  onPay,
  onEdit,
  onDelete,
  onWriteoff,
}: {
  debt: DebtInfo;
  today: string;
  onPay: (d: DebtInfo) => void;
  onEdit: (t: Transaction) => void;
  onDelete: (d: DebtInfo) => void;
  onWriteoff: (d: DebtInfo) => void;
}) {
  const curPay = debt.kind === 'payable';
  const curWord = curPay ? 'hutang' : 'piutang';
  const pct = debt.tx.amount ? (debt.paid + debt.writtenOff) / debt.tx.amount : 0;

  return (
    <>
      <div className="md-insp-hero">
        <div className="dt-insp-top">
          <span className="md-insp-sub">Sisa {curWord}</span>
          <Menu
            items={[
              { label: 'Ubah catatan', icon: Pencil, onSelect: () => onEdit(debt.tx) },
              ...(!curPay && debt.status !== 'paid'
                ? [{ label: 'Hapus buku sisa piutang', icon: Receipt, onSelect: () => onWriteoff(debt) }]
                : []),
              { separator: true },
              { label: 'Hapus', icon: Trash2, danger: true, onSelect: () => onDelete(debt) },
            ]}
            trigger={(p) => (
              <button type="button" className="cp-icon-btn" {...p} aria-label="Menu catatan">
                <Ellipsis />
              </button>
            )}
          />
        </div>
        <strong className={`dt-insp-amt num${debt.status === 'overdue' ? ' neg' : ''}`}>
          <Money value={debt.remaining} />
        </strong>
        <div className="dt-insp-bar">
          <Progress
            value={pct}
            thin
            label="Porsi terbayar"
            color={debt.status === 'paid' ? 'var(--pos)' : curPay ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
          />
        </div>
        <div className="dt-insp-badges">
          <StatusBadge d={debt} />
          {debt.tx.dueDate && <Badge icon={CalendarClock}>{relativeDay(debt.tx.dueDate, today)}</Badge>}
        </div>
      </div>

      <div className="md-props">
        <div className="md-prop">
          <span className="md-prop-k">Pokok</span>
          <span className="md-prop-v num">
            <Money value={debt.tx.amount} />
          </span>
        </div>
        <div className="md-prop">
          <span className="md-prop-k">{curPay ? 'Sudah dibayar' : 'Sudah diterima'}</span>
          <span className="md-prop-v num">
            <Money value={debt.paid} />
          </span>
        </div>
        {debt.interest > 0 && (
          <div className="md-prop">
            <span className="md-prop-k">Bunga / denda</span>
            <span className="md-prop-v num">
              <Money value={debt.interest} />
            </span>
          </div>
        )}
        {debt.writtenOff > 0 && (
          <div className="md-prop">
            <span className="md-prop-k">Dihapusbukukan</span>
            <span className="md-prop-v num neg">
              <Money value={debt.writtenOff} />
            </span>
          </div>
        )}
        <div className="md-prop">
          <span className="md-prop-k">Tanggal catat</span>
          <span className="md-prop-v">{formatDate(debt.tx.date, 'long')}</span>
        </div>
      </div>

      {debt.tx.note && <div className="md-insp-note">{debt.tx.note}</div>}

      <div className="md-insp-section">
        <div className="md-insp-sec-head">
          <span>Riwayat pembayaran</span>
          <span className="num">{debt.payments.length}×</span>
        </div>
        <div className="timeline">
          <div className="tl-item origin">
            <span className="tl-dot" />
            <div className="grow truncate">
              <strong>{debt.tx.description || (curPay ? 'Hutang dicatat' : 'Piutang dicatat')}</strong>
              <div className="muted tl-meta">{formatDate(debt.tx.date)}</div>
            </div>
            <Money value={debt.tx.amount} />
          </div>
          {debt.payments.map((p) => (
            <button
              type="button"
              key={p.id}
              className={`tl-item${p.type === 'receivable_writeoff' ? ' wo' : ''}`}
              onClick={() => onEdit(p)}
            >
              <span className="tl-dot" />
              <div className="grow truncate">
                <strong>{p.type === 'receivable_writeoff' ? 'Hapus buku' : curPay ? 'Pembayaran' : 'Penerimaan'}</strong>
                <div className="muted tl-meta">
                  {formatDate(p.date)}
                  {p.interest ? ` · bunga ${formatMoney(p.interest, { compact: true })}` : ''}
                </div>
              </div>
              <Money value={-p.amount} className={p.type === 'receivable_writeoff' ? 'neg' : 'pos'} sign="always" />
            </button>
          ))}
          {debt.payments.length === 0 && <div className="muted tl-empty">Belum ada pembayaran.</div>}
        </div>
      </div>

      <div className="md-insp-foot">
        {debt.status !== 'paid' && (
          <Button variant="primary" size="sm" onClick={() => onPay(debt)}>
            {curPay ? 'Catat pembayaran' : 'Terima pembayaran'}
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => onEdit(debt.tx)}>
          Ubah
        </Button>
      </div>
    </>
  );
}
