import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Ellipsis,
  Pencil,
  ArrowLeftRight,
  BookOpenText,
  Scale,
  Archive,
  ArchiveRestore,
  Wallet,
  ChevronRight,
  ChartLine,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { usePrefs, useUI } from '../store/ui';
import { addTransaction, updateAccount } from '../store/data';
import { notify } from '../store/history';
import { SUBTYPE_META, SYS } from '../accounting/coa';
import { isLocked } from '../accounting/lock';
import { accountBalanceSeries, monthlySeries, positionAt, walletBalances } from '../accounting/reports';
import type { Account, AccountSubtype, Transaction } from '../accounting/types';
import { addDays, addMonths, endOfMonth, formatDate, formatMoney, formatMonth, formatPercent, round2, isZero, startOfMonth } from '../lib/format';
import { useSubmitRef } from '../lib/focus';
import { isImeComposing } from '../lib/layers';
import { AnimatedMoney, Button, EmptyState, Field, IconTile } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { Tooltip } from '../components/ui/Tooltip';
import { TrendArea } from '../components/charts/Charts';
import { Modal } from '../components/ui/Modal';
import { AmountInput } from '../components/ui/AmountInput';
import { DatePicker } from '../components/ui/DatePicker';
import { useAccountModal } from '../components/forms/AccountModal';
import { TxRow } from '../components/tx/TxRow';
import '../styles/pages/wallets.css';

const WALLET_GROUPS: { id: string; label: string; subtypes: AccountSubtype[] }[] = [
  { id: 'bank', label: 'Rekening Bank', subtypes: ['bank'] },
  { id: 'ewallet', label: 'Dompet Digital', subtypes: ['ewallet'] },
  { id: 'investment', label: 'Investasi', subtypes: ['investment'] },
  { id: 'credit', label: 'Kartu & Kredit', subtypes: ['credit_card'] },
  { id: 'cash', label: 'Kas Tunai', subtypes: ['cash'] },
];

const NW_RANGES = [
  { key: 3, label: '3B' },
  { key: 6, label: '6B' },
  { key: 12, label: '1T' },
  { key: 0, label: 'Semua' },
] as const;

export default function Wallets() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const simple = usePrefs((s) => s.mode) === 'simple';
  const modal = useAccountModal();
  const [rangeKey, setRangeKey] = useState<number>(12);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [recon, setRecon] = useState<Account | null>(null);
  const inspectorRef = useRef<HTMLElement>(null);

  const list = useMemo(() => walletBalances(b, today), [b, today]);
  const active = useMemo(() => list.filter((w) => !w.account.archived), [list]);
  const archived = useMemo(() => list.filter((w) => w.account.archived), [list]);

  const monthCounts = useMemo(() => {
    const m = new Map<string, number>();
    const from = startOfMonth(today);
    for (const t of b.data.transactions) {
      if (t.date < from || t.date > today) continue;
      for (const id of [t.accountId, t.toAccountId]) if (id) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  }, [b, today]);

  const groupedActive = useMemo(() => {
    return WALLET_GROUPS.map((g) => {
      const items = active
        .filter((w) => g.subtypes.includes(w.account.subtype))
        .sort((x, y) => x.account.code.localeCompare(y.account.code));
      const total = round2(items.reduce((s, w) => s + w.balance, 0));
      return { ...g, items, total };
    }).filter((g) => g.items.length > 0);
  }, [active]);

  const pos = useMemo(() => positionAt(b, today), [b, today]);
  const prevEnd = useMemo(() => endOfMonth(addMonths(today.slice(0, 7), -1) + '-01'), [today]);
  const prevPos = useMemo(() => positionAt(b, prevEnd), [b, prevEnd]);
  const nwDelta = round2(pos.netWorth - prevPos.netWorth);
  const nwPct = Math.abs(prevPos.netWorth) > 0.005 ? nwDelta / Math.abs(prevPos.netWorth) : null;

  const nwSeries = useMemo(() => monthlySeries(b, today.slice(0, 7), 24, today), [b, today]);
  const nwData = useMemo(() => {
    const sliced = rangeKey > 0 ? nwSeries.slice(-rangeKey) : nwSeries;
    const firstNonZero = sliced.findIndex((s) => Math.abs(s.netWorth) > 0.004 || Math.abs(s.assets) > 0.004);
    if (firstNonZero < 0) return [];
    const trimmed = firstNonZero > 0 ? sliced.slice(Math.max(0, firstNonZero - 1)) : sliced;
    return trimmed.map((s) => ({ label: s.label, full: formatMonth(s.month), nw: s.netWorth }));
  }, [nwSeries, rangeKey]);

  const selectedEntry = useMemo(() => {
    if (selectedId) {
      const hit = list.find((w) => w.account.id === selectedId);
      if (hit) return hit;
    }
    return groupedActive[0]?.items[0] ?? active[0] ?? archived[0] ?? null;
  }, [selectedId, list, groupedActive, active, archived]);

  const selectedSeries = useMemo(() => {
    if (!selectedEntry) return [];
    const liab = selectedEntry.account.subtype === 'credit_card';
    const raw = accountBalanceSeries(b, selectedEntry.account.id, 30, today);
    const vals = liab ? raw.map((v) => -v) : raw;
    return vals.map((val, idx) => {
      const d = addDays(today, -(vals.length - 1 - idx));
      return { label: d.slice(8, 10) + '/' + d.slice(5, 7), full: formatDate(d, 'long'), val };
    });
  }, [b, selectedEntry, today]);

  const selectedTxs = useMemo(() => {
    if (!selectedEntry) return [];
    const id = selectedEntry.account.id;
    return b.data.transactions
      .filter((t) => t.accountId === id || t.toAccountId === id || t.lines?.some((l) => l.accountId === id))
      .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt))
      .slice(0, 6);
  }, [b.data.transactions, selectedEntry]);

  const handleSelectWallet = (id: string) => {
    setSelectedId(id);
    const docked = Boolean(inspectorRef.current && inspectorRef.current.offsetParent !== null);
    if (!docked) setDrawerOpen(true);
  };

  const toggleGroup = (id: string) => setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleArchive = (a: Account) => {
    const next = !a.archived;
    const hid = updateAccount(a.id, { archived: next }, next ? 'Arsipkan dompet' : 'Aktifkan dompet');
    if (hid) notify(`${a.name} ${next ? 'diarsipkan' : 'diaktifkan'}`, hid);
  };

  const renderWalletRow = (w: (typeof list)[number]) => {
    const a = w.account;
    const liab = a.subtype === 'credit_card';
    const shown = liab ? Math.abs(w.balance) : w.balance;
    const overpaid = liab && w.balance < 0;
    const count = monthCounts.get(a.id) ?? 0;
    const isSelected = selectedEntry?.account.id === a.id;
    return (
      <button
        key={a.id}
        type="button"
        className={`wl-row${isSelected ? ' active' : ''}${a.archived ? ' archived' : ''}`}
        onClick={() => handleSelectWallet(a.id)}
      >
        <IconTile icon={a.icon} color={a.color} solid size="sm" />
        <div className="wl-row-main">
          <div className="wl-row-name truncate">
            {a.name}
            {!simple && <span className="wl-row-code"> {a.code}</span>}
          </div>
          <div className="wl-row-sub truncate">
            {count > 0 ? `${count} mutasi bulan ini` : SUBTYPE_META[a.subtype].label}
          </div>
        </div>
        <div className="wl-row-bal">
          <strong className={(liab ? !overpaid && shown > 0 : shown < 0) ? 'neg' : ''}>
            <AnimatedMoney value={shown} />
          </strong>
          {liab && <span className="wl-row-tag">{overpaid ? 'Lebih bayar' : 'Tagihan'}</span>}
        </div>
      </button>
    );
  };

  const inspectorNode = selectedEntry ? (
    <WalletInspector
      entry={selectedEntry}
      series={selectedSeries}
      recentTxs={selectedTxs}
      acc={b.acc}
      txById={b.txById}
      simple={simple}
      onEdit={(a) => modal.openEdit('wallet', a)}
      onTransfer={(a) => openTx({ type: 'transfer', accountId: a.id })}
      onReconcile={(a) => setRecon(a)}
      onLedger={(a) => nav(`/buku-besar?akun=${a.id}`)}
      onToggleArchive={toggleArchive}
      onOpenTx={(t) => {
        setDrawerOpen(false);
        editTx(t);
      }}
    />
  ) : (
    <div className="md-insp-empty">
      <Wallet aria-hidden />
      <span>Pilih dompet untuk melihat grafik saldo dan mutasi terakhir.</span>
    </div>
  );

  return (
    <div className="cp-shell">
      <h1 className="sr-only">Dompet &amp; Rekening</h1>

      <section className="cp-center-pane">
        <header className="cp-pane-bar">
          <div className="cp-pane-left">
            <span className="cp-pane-title">Dompet &amp; Rekening</span>
          </div>
          <div className="cp-pane-right">
            <Tooltip label="Tambah dompet">
              <button type="button" className="cp-icon-btn" onClick={() => modal.openNew('wallet')} aria-label="Tambah dompet">
                <Plus aria-hidden />
              </button>
            </Tooltip>
          </div>
        </header>

        <div className="cp-pane-body">
          <div className="card cp-card wl-nw-card">
            <div className="cp-center wl-nw-center">
              <span className="cp-split-lbl">Kekayaan bersih</span>
              <div className={`cp-big${pos.netWorth < 0 ? ' is-neg' : ''}`}>
                <AnimatedMoney value={pos.netWorth} />
              </div>
              {!isZero(nwDelta) && (
                <span className={`delta ${nwDelta > 0 ? 'good' : 'bad'}`}>
                  {nwDelta > 0 ? '▲' : '▼'}{' '}
                  {nwPct !== null ? formatPercent(Math.abs(nwPct), 1) : formatMoney(Math.abs(nwDelta), { compact: true })}
                </span>
              )}
            </div>

            {nwData.length >= 2 ? (
              <div className="cp-chart">
                <TrendArea data={nwData} dataKey="nw" height={120} label="Kekayaan bersih" color="var(--chart-nw)" showAxis />
              </div>
            ) : (
              <div className="hero-chart-empty">
                <ChartLine aria-hidden />
                <span>Grafik kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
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

          {active.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Belum ada dompet"
              text="Tambahkan kas tunai, rekening bank, atau dompet digital untuk mulai mencatat."
              action={
                <Button variant="primary" icon={Plus} onClick={() => modal.openNew('wallet')}>
                  Tambah dompet
                </Button>
              }
            />
          ) : (
            <div className="wl-groups">
              {groupedActive.map((g) => {
                const open = !collapsedGroups[g.id];
                const isCredit = g.id === 'credit';
                return (
                  <section key={g.id} className="cp-flat-group">
                    <button
                      type="button"
                      className="cp-flat-head"
                      aria-expanded={open}
                      onClick={() => toggleGroup(g.id)}
                    >
                      <ChevronRight className="wl-chev" aria-hidden />
                      <span>{g.label}</span>
                    </button>
                    {open && (
                      <>
                        <div className="wl-group-rows">{g.items.map(renderWalletRow)}</div>
                        <div className="wl-group-foot">
                          <span className={`num money-val${isCredit && g.total > 0 ? ' neg' : ''}`}>
                            {formatMoney(isCredit ? Math.abs(g.total) : g.total)}
                          </span>
                        </div>
                      </>
                    )}
                  </section>
                );
              })}

              {archived.length > 0 && (
                <section className="cp-flat-group">
                  <button
                    type="button"
                    className="cp-flat-head"
                    aria-expanded={showArchived}
                    onClick={() => setShowArchived((v) => !v)}
                  >
                    <ChevronRight className="wl-chev" aria-hidden />
                    <span>Diarsipkan ({archived.length})</span>
                  </button>
                  {showArchived && <div className="wl-group-rows">{archived.map(renderWalletRow)}</div>}
                </section>
              )}
            </div>
          )}
        </div>
      </section>

      <aside className="cp-detail-pane" ref={inspectorRef} aria-label="Rincian dompet">
        {inspectorNode}
      </aside>

      {drawerOpen && selectedEntry && (
        <Modal
          open
          onClose={() => setDrawerOpen(false)}
          variant="drawer"
          title={selectedEntry.account.name}
          subtitle={SUBTYPE_META[selectedEntry.account.subtype].label}
        >
          <div className="wl-drawer-body">{inspectorNode}</div>
        </Modal>
      )}

      {modal.node}
      {recon && <ReconcileModal account={recon} onClose={() => setRecon(null)} />}
    </div>
  );
}

function WalletInspector({
  entry,
  series,
  recentTxs,
  acc,
  txById,
  simple,
  onEdit,
  onTransfer,
  onReconcile,
  onLedger,
  onToggleArchive,
  onOpenTx,
}: {
  entry: { account: Account; balance: number };
  series: { label: string; full: string; val: number }[];
  recentTxs: Transaction[];
  acc: Map<string, Account>;
  txById: Map<string, Transaction>;
  simple: boolean;
  onEdit: (a: Account) => void;
  onTransfer: (a: Account) => void;
  onReconcile: (a: Account) => void;
  onLedger: (a: Account) => void;
  onToggleArchive: (a: Account) => void;
  onOpenTx: (t: Transaction) => void;
}) {
  const a = entry.account;
  const liab = a.subtype === 'credit_card';
  const shown = liab ? Math.abs(entry.balance) : entry.balance;
  const overpaid = liab && entry.balance < 0;
  const trend = series.length > 1 ? round2(series[series.length - 1].val - series[0].val) : 0;
  const hasVariation = series.some((p) => !isZero(p.val));

  return (
    <>
      <div className="md-insp-head">
        <span className="md-insp-kind">{SUBTYPE_META[a.subtype].label}</span>
        <div className="md-insp-tools">
          <Menu
            items={[
              { label: 'Ubah dompet', icon: Pencil, onSelect: () => onEdit(a) },
              { label: 'Transfer dari sini', icon: ArrowLeftRight, onSelect: () => onTransfer(a) },
              { label: 'Sesuaikan saldo…', icon: Scale, onSelect: () => onReconcile(a) },
              { label: 'Buka buku besar', icon: BookOpenText, onSelect: () => onLedger(a) },
              { separator: true },
              {
                label: a.archived ? 'Aktifkan kembali' : 'Arsipkan',
                icon: a.archived ? ArchiveRestore : Archive,
                onSelect: () => onToggleArchive(a),
              },
            ]}
            trigger={(p) => (
              <button type="button" className="cp-icon-btn" {...p} aria-label="Menu dompet">
                <Ellipsis />
              </button>
            )}
          />
        </div>
      </div>

      <div className="md-insp-hero">
        <div className="wl-insp-top">
          <span className="wl-insp-sub">
            {!simple ? `${a.code} · ` : ''}
            {liab ? (overpaid ? 'Kelebihan bayar' : 'Tagihan') : 'Saldo saat ini'}
          </span>
          {!isZero(trend) && (
            <span className={`delta ${trend > 0 ? 'good' : 'bad'}`}>
              {trend > 0 ? '▲' : '▼'} <span className="money-val">{formatMoney(Math.abs(trend), { compact: true })}</span>
            </span>
          )}
        </div>
        <div className="wl-insp-row">
          <div className="md-insp-title truncate">{a.name}</div>
          <div className={`wl-insp-bal num${(liab ? !overpaid && shown > 0 : shown < 0) ? ' neg' : ''}`}>
            <AnimatedMoney value={shown} />
          </div>
        </div>
      </div>

      {hasVariation && (
        <div className="wl-insp-chart">
          <TrendArea data={series} dataKey="val" height={108} label={a.name} color="var(--chart-nw)" />
        </div>
      )}

      <div className="wl-insp-actions">
        <Button size="sm" variant="ghost" icon={ArrowLeftRight} onClick={() => onTransfer(a)}>
          Transfer
        </Button>
        <Button size="sm" variant="ghost" icon={Scale} onClick={() => onReconcile(a)}>
          Sesuaikan
        </Button>
        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => onEdit(a)}>
          Ubah
        </Button>
      </div>

      <div className="md-insp-section">
        <div className="md-insp-sec-head">
          <span>Transaksi terakhir</span>
          <Link to={`/transaksi?akun=${a.id}`} className="cp-link">
            Semua <ChevronRight aria-hidden />
          </Link>
        </div>
        {recentTxs.length === 0 ? (
          <div className="wl-insp-none">Belum ada transaksi di dompet ini.</div>
        ) : (
          <div className="compact-list">
            {recentTxs.map((t) => (
              <TxRow
                key={t.id}
                tx={t}
                acc={acc}
                parent={t.parentId ? txById.get(t.parentId) : undefined}
                showDate
                onOpen={onOpenTx}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function ReconcileModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const b = useBooks();
  const today = useToday();
  const liab = account.subtype === 'credit_card';
  const lockDate = b.data.profile.lockDate;
  const [date, setDate] = useState(today);
  const dateLocked = isLocked(date, lockDate);
  const balanceAt = (d: string) => walletBalances(b, d).find((w) => w.account.id === account.id)?.balance ?? 0;
  const book = useMemo(() => balanceAt(date), [b, date, account.id]);
  const [actual, setActual] = useState<number | null>(book);
  const [edited, setEdited] = useState(false);
  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!edited) setActual(balanceAt(nextDate));
  };
  const typed = actual ?? 0;
  const diff = round2(liab ? book - typed : typed - book);
  const submit = () => {
    if (dateLocked) return;
    if (isZero(diff)) return onClose();
    const gain = diff > 0;
    const { tx, historyId } = addTransaction(
      {
        type: gain ? 'income' : 'expense',
        date,
        amount: Math.abs(diff),
        accountId: account.id,
        categoryId: gain ? SYS.otherIncome : SYS.otherExpense,
        description: `Penyesuaian saldo ${account.name}`,
        note: `${liab ? 'Tagihan' : 'Saldo'} buku ${formatMoney(book)} → aktual ${formatMoney(typed)}`,
      },
      'Penyesuaian saldo',
    );
    if (!historyId) return;
    notify(`Saldo ${account.name} disesuaikan`, historyId, { detail: tx.ref });
    onClose();
  };
  const submitRef = useSubmitRef(submit);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Sesuaikan saldo"
      subtitle={account.name}
      icon={<IconTile icon={account.icon} color={account.color} solid size="lg" />}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={() => submitRef.run()} disabled={dateLocked}>
            {isZero(diff) ? 'Sudah sesuai' : 'Catat penyesuaian'}
          </Button>
        </>
      }
    >
      <div
        className="stack"
        data-form
        onKeyDown={(e) => {
          if (!isImeComposing(e) && e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            submitRef.runFrom(e.target);
          }
        }}
      >
        <div className="recon-row">
          <span className="muted">{liab ? 'Tagihan menurut buku' : 'Saldo menurut buku'} per {formatDate(date)}</span>
          <strong className="num money-val">{formatMoney(book)}</strong>
        </div>
        <Field label={liab ? 'Tagihan aktual (jumlah terutang)' : 'Saldo aktual'} hint={liab ? 'Isi negatif bila ada kelebihan bayar' : undefined}>
          <AmountInput
            value={actual}
            onChange={(v) => {
              setEdited(true);
              setActual(v);
            }}
            autoFocus
            allowNegative
          />
        </Field>
        <Field label="Tanggal penyesuaian" error={dateLocked ? `Periode sampai ${formatDate(lockDate!)} sudah dikunci` : undefined}>
          <DatePicker value={date} onChange={handleDateChange} min={lockDate ? addDays(lockDate, 1) : undefined} invalid={dateLocked} />
        </Field>
        <div className={`recon-diff ${isZero(diff) ? '' : diff > 0 ? 'up' : 'down'}`}>
          <span>Selisih</span>
          <strong className="num money-val">{formatMoney(diff, { sign: 'always' })}</strong>
          <span className="muted recon-note">
            {isZero(diff) ? 'Tidak ada penyesuaian' : diff > 0 ? '→ Pemasukan Lain-lain' : '→ Pengeluaran Lain-lain'}
          </span>
        </div>
      </div>
    </Modal>
  );
}
