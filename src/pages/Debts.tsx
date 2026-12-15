import { useMemo, useRef, useState, type CSSProperties } from 'react';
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
} from '../lib/glyphs';
import { useBooks, useToday, useWindowClass } from '../hooks/useApp';
import { useUI } from '../store/ui';
import { deleteTransactions, childCount } from '../store/data';
import { confirmDelete } from '../store/history';
import { agingBucketIndex, debtInfos, AGING_BUCKETS, type DebtInfo } from '../accounting/reports';
import type { Transaction } from '../accounting/types';
import { formatDate, formatMoney, formatPercent, initials, normalize, relativeDay } from '../lib/format';
import { PALETTE } from '../lib/icons';
import { Badge, Button, EmptyState, Money, Progress, IconTile } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { Menu } from '../components/ui/Popover';
import { Sheet } from '../components/ui/Modal';
import { Tooltip } from '../components/ui/Tooltip';
import { Ring } from '../components/charts/Charts';
import '../styles/pages/debts.css';

const hue = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

const cssColor = (c: string): CSSProperties => ({ '--c': c } as CSSProperties);
const cssFlex = (v: number): CSSProperties => ({ '--f': v } as CSSProperties);

function Avatar({ name }: { name: string }) {
  const c = PALETTE[hue(name) % PALETTE.length].value;
  return (
    <span className="contact-av" style={cssColor(c)}>
      {initials(name)}
    </span>
  );
}

function StatusBadge({ d }: { d: DebtInfo }) {
  if (d.status === 'paid') {
    if (d.writtenOff > 0.005) {
      return d.paid <= 0.005 ? <Badge>Dihapusbukukan</Badge> : <Badge tone="pos" icon={CircleCheck}>Selesai</Badge>;
    }
    return <Badge tone="pos" icon={CircleCheck}>Lunas</Badge>;
  }
  if (d.status === 'overdue') return <Badge tone="neg" dot>Lewat {-(d.daysToDue ?? 0)} hari</Badge>;
  if (d.status === 'due_soon') return <Badge tone="warn" dot>{d.daysToDue === 0 ? 'Jatuh tempo hari ini' : `${d.daysToDue} hari lagi`}</Badge>;
  if (d.tx.dueDate) return <Badge dot>JT {formatDate(d.tx.dueDate)}</Badge>;
  return <Badge>Tanpa jatuh tempo</Badge>;
}

export default function Debts() {
  const b = useBooks();
  const today = useToday();
  const phone = useWindowClass() === 'compact';
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [kind, setKind] = useState<'payable' | 'receivable'>('payable');
  const [status, setStatus] = useState<'active' | 'paid' | 'all'>('active');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const inspectorRef = useRef<HTMLElement>(null);

  const all = useMemo(() => debtInfos(b.data, today), [b, today]);
  const ofKind = useMemo(() => all.filter((d) => d.kind === kind), [all, kind]);
  const list = useMemo(
    () =>
      ofKind.filter((d) => {
        if (status === 'active' && d.status === 'paid') return false;
        if (status === 'paid' && d.status !== 'paid') return false;
        if (q && !normalize(`${d.tx.contact} ${d.tx.description} ${d.tx.ref}`).includes(normalize(q))) return false;
        return true;
      }),
    [ofKind, status, q],
  );

  const open = useMemo(() => ofKind.filter((d) => d.status !== 'paid'), [ofKind]);
  const totalRemaining = open.reduce((s, d) => s + d.remaining, 0);
  const totalPrincipal = ofKind.reduce((s, d) => s + d.tx.amount, 0);
  const totalPaid = ofKind.reduce((s, d) => s + d.paid, 0);
  const paidRatio = totalPrincipal > 0 ? totalPaid / totalPrincipal : 0;
  const overdue = open.filter((d) => d.status === 'overdue');

  const aging = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0];
    for (const d of open) buckets[agingBucketIndex(d.daysToDue)] += d.remaining;
    return buckets;
  }, [open]);

  const payable = kind === 'payable';
  const word = payable ? 'hutang' : 'piutang';
  const act = (d: DebtInfo) => openTx({ type: d.kind === 'payable' ? 'payable_pay' : 'receivable_collect', parentId: d.tx.id, amount: d.remaining });
  const addNew = () => openTx({ type: payable ? 'payable_new' : 'receivable_new' });

  const remove = async (d: DebtInfo) => {
    const kids = childCount([d.tx.id]);
    const ok = await confirmDelete({
      title: `Hapus ${d.kind === 'payable' ? 'hutang' : 'piutang'} ${d.tx.contact}?`,
      message: kids ? `Termasuk ${kids} catatan pembayaran. Tindakan ini dapat diurungkan.` : 'Tindakan ini dapat diurungkan.',
      run: () => deleteTransactions([d.tx.id]),
      notice: 'Catatan dihapus',
    });
    if (ok) {
      if (sheetId === d.tx.id) setSheetId(null);
      if (selectedId === d.tx.id) setSelectedId(null);
    }
  };

  const selectedDebt = useMemo(() => {
    if (selectedId) {
      const hit = list.find((d) => d.tx.id === selectedId);
      if (hit) return hit;
    }
    return list[0] ?? null;
  }, [selectedId, list]);

  const sheetDebt = useMemo(() => (sheetId ? all.find((d) => d.tx.id === sheetId) ?? null : null), [all, sheetId]);

  const handleRowSelect = (d: DebtInfo) => {
    setSelectedId(d.tx.id);
    const docked = Boolean(inspectorRef.current && inspectorRef.current.offsetParent !== null);
    if (!docked) setSheetId(d.tx.id);
  };

  return (
    <div className="cp-shell">
      <h1 className="sr-only">Hutang &amp; Piutang</h1>

      <section className="cp-center-pane">
        <header className="cp-pane-bar">
          <div className="cp-pane-left">
            <span className="cp-pane-title">Hutang &amp; Piutang</span>
            <Segmented
              size="sm"
              value={kind}
              onChange={(next) => {
                setKind(next);
                setSelectedId(null);
              }}
              options={[
                { value: 'payable', label: 'Hutang' },
                { value: 'receivable', label: 'Piutang' },
              ]}
            />
          </div>
          <div className="cp-pane-right">
            <Tooltip label={payable ? 'Catat hutang' : 'Catat piutang'}>
              <button type="button" className="cp-icon-btn" onClick={addNew} aria-label={payable ? 'Catat hutang' : 'Catat piutang'}>
                <Plus aria-hidden />
              </button>
            </Tooltip>
          </div>
        </header>

        <div className="cp-pane-body">
          <div className="card dt-ring-card">
            <div className="dt-ring-grid">
              <div className="dt-ring-stat is-right">
                <strong className={`dt-ring-num num${overdue.length > 0 ? ' neg' : ''}`}>
                  <Money value={totalRemaining} />
                </strong>
                <span className="dt-ring-lbl">sisa {word}</span>
              </div>

              <div className="dt-ring-vis">
                <Ring
                  value={paidRatio}
                  size={phone ? 80 : 96}
                  stroke={10}
                  color={payable ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                >
                  <strong className="num figure dt-ring-pct">{formatPercent(paidRatio, 0)}</strong>
                </Ring>
              </div>

              <div className="dt-ring-stat">
                <strong className="dt-ring-num num">
                  <Money value={totalPaid} />
                </strong>
                <span className="dt-ring-lbl">{payable ? 'sudah dibayar' : 'sudah diterima'}</span>
              </div>
            </div>

            {totalRemaining > 0 && (
              <div className="dt-aging">
                <div className="aging-bar">
                  {aging.map((v, i) =>
                    v > 0 ? (
                      <Tooltip key={i} label={`${AGING_BUCKETS[i]}: ${formatMoney(v)}`}>
                        <span className={`aging-${i}`} style={cssFlex(v)} />
                      </Tooltip>
                    ) : null,
                  )}
                </div>
                <div className="aging-legend">
                  {AGING_BUCKETS.map((l, i) =>
                    aging[i] > 0 ? (
                      <span key={l}>
                        <i className={`aging-${i}`} />
                        {l}
                      </span>
                    ) : null,
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="dt-filter-row">
            <Segmented
              size="sm"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'active', label: 'Berjalan' },
                { value: 'paid', label: 'Lunas' },
                { value: 'all', label: 'Semua' },
              ]}
            />
            <div className="dt-search-box">
              <Search className="dt-search-ico" aria-hidden />
              <input
                type="search"
                className="dt-search-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari kontak…"
                aria-label="Cari kontak atau keterangan"
              />
              {q && (
                <button type="button" className="dt-search-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
                  <X aria-hidden />
                </button>
              )}
            </div>
          </div>

          {list.length === 0 ? (
            <EmptyState
              icon={payable ? Handshake : HandCoins}
              title={status === 'paid' ? 'Belum ada yang lunas' : `Belum ada ${word} berjalan`}
              text={payable ? 'Catat pinjaman yang Anda terima atau pembelian secara kredit.' : 'Catat uang yang Anda pinjamkan atau tagihan kepada orang lain.'}
              action={
                <Button variant="primary" icon={Plus} onClick={addNew}>
                  {`Catat ${word}`}
                </Button>
              }
            />
          ) : (
            <div className="dt-flat-rows">
              {list.map((d) => {
                const pct = d.tx.amount ? (d.paid + d.writtenOff) / d.tx.amount : 0;
                const active = selectedDebt?.tx.id === d.tx.id;
                return (
                  <button
                    key={d.tx.id}
                    type="button"
                    className={`dt-flat-row st-${d.status}${active ? ' active' : ''}`}
                    onClick={() => handleRowSelect(d)}
                  >
                    <Avatar name={d.tx.contact || '?'} />
                    <div className="dt-row-main">
                      <div className="dt-row-top">
                        <span className="dt-row-name truncate">{d.tx.contact || 'Tanpa nama'}</span>
                        <StatusBadge d={d} />
                      </div>
                      <div className="muted truncate dt-row-sub">
                        {d.tx.description || formatDate(d.tx.date)}
                      </div>
                      <div className="dt-row-prog">
                        <Progress
                          value={pct}
                          thin
                          label="Porsi terbayar"
                          color={d.status === 'paid' ? 'var(--pos)' : payable ? 'var(--tone-payable)' : 'var(--tone-receivable)'}
                        />
                      </div>
                    </div>
                    <div className="dt-row-amt">
                      <Money value={d.remaining} className={d.status === 'overdue' ? 'neg' : ''} />
                      <span className="muted num money-val dt-row-meta">
                        dari {formatMoney(d.tx.amount, { compact: true })}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <aside className="cp-detail-pane" ref={inspectorRef} aria-label={`Rincian ${word}`}>
        <DebtInspector
          debt={selectedDebt}
          today={today}
          onPay={act}
          onEdit={(t) => editTx(t)}
          onDelete={remove}
          onWriteoff={(d) => openTx({ type: 'receivable_writeoff', parentId: d.tx.id, amount: d.remaining })}
        />
      </aside>

      <Sheet
        open={!!sheetDebt}
        onClose={() => setSheetId(null)}
        width={480}
        ariaLabel={sheetDebt ? `Detail ${sheetDebt.kind === 'payable' ? 'hutang' : 'piutang'} ${sheetDebt.tx.contact ?? ''}` : undefined}
      >
        {sheetDebt && (
          <div className="debt-sheet">
            <div className="dsh-head">
              <Avatar name={sheetDebt.tx.contact || '?'} />
              <div className="grow truncate">
                <div className="modal-title truncate">{sheetDebt.tx.contact || 'Tanpa nama'}</div>
                <div className="muted dsh-sub">
                  {sheetDebt.kind === 'payable' ? 'Hutang' : 'Piutang'} · {sheetDebt.tx.ref}
                </div>
              </div>
              <button type="button" className="close-btn" onClick={() => setSheetId(null)} aria-label="Tutup">
                <X />
              </button>
            </div>
            <div className="dsh-body dt-sheet-body">
              <DebtInspector
                debt={sheetDebt}
                today={today}
                inSheet
                onPay={(d) => {
                  setSheetId(null);
                  act(d);
                }}
                onEdit={(t) => {
                  setSheetId(null);
                  editTx(t);
                }}
                onDelete={remove}
                onWriteoff={(d) => {
                  setSheetId(null);
                  openTx({ type: 'receivable_writeoff', parentId: d.tx.id, amount: d.remaining });
                }}
              />
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function DebtInspector({
  debt,
  today,
  inSheet,
  onPay,
  onEdit,
  onDelete,
  onWriteoff,
}: {
  debt: DebtInfo | null;
  today: string;
  inSheet?: boolean;
  onPay: (d: DebtInfo) => void;
  onEdit: (t: Transaction) => void;
  onDelete: (d: DebtInfo) => void;
  onWriteoff: (d: DebtInfo) => void;
}) {
  if (!debt) {
    return (
      <div className="md-insp-empty">
        <Handshake aria-hidden />
        <span>Pilih catatan untuk melihat riwayat pembayaran.</span>
      </div>
    );
  }
  const curPay = debt.kind === 'payable';
  const curWord = curPay ? 'hutang' : 'piutang';
  const pct = debt.tx.amount ? (debt.paid + debt.writtenOff) / debt.tx.amount : 0;

  return (
    <>
      {!inSheet && (
        <div className="md-insp-head">
          <span className="md-insp-kind">{curPay ? 'Hutang' : 'Piutang'}</span>
          <div className="md-insp-tools">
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
        </div>
      )}

      <div className="md-insp-hero">
        <span className="md-insp-sub">{debt.tx.contact || 'Tanpa nama'} · {debt.tx.ref}</span>
        <div className="dt-insp-row">
          <span className="md-insp-title">Sisa {curWord}</span>
          <strong className={`dt-insp-amt num${debt.status === 'overdue' ? ' neg' : ''}`}>
            <Money value={debt.remaining} />
          </strong>
        </div>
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

      {debt.tx.note && (
        <div className="md-insp-note">
          <span className="row">
            <IconTile icon="pen" size="xs" color="var(--text-3)" />
            <span>{debt.tx.note}</span>
          </span>
        </div>
      )}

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
            <button type="button" key={p.id} className={`tl-item${p.type === 'receivable_writeoff' ? ' wo' : ''}`} onClick={() => onEdit(p)}>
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
