import { useMemo, useState } from 'react';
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
  ChevronDown,
  ChevronRight,
  ChartLine,
  Download,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { usePrefs, useUI } from '../store/ui';
import { addTransaction, updateAccount } from '../store/data';
import { notify } from '../store/history';
import { SUBTYPE_META, SYS } from '../accounting/coa';
import { isLocked } from '../accounting/lock';
import { accountBalanceSeries, monthlySeries, positionAt, walletBalances } from '../accounting/reports';
import type { Account, AccountSubtype, Transaction } from '../accounting/types';
import {
  addDays,
  addMonths,
  endOfMonth,
  formatDate,
  formatMoney,
  formatMonth,
  formatPercent,
  round2,
  isZero,
  startOfMonth,
} from '../lib/format';
import { useSubmitRef } from '../lib/focus';
import { isImeComposing } from '../lib/layers';
import { saveFile } from '../lib/saveFile';
import { AnimatedMoney, Button, EmptyState, Field, IconTile } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { CardDropdown } from '../components/dashboard/core';
import { TrendArea } from '../components/charts/Charts';
import { Modal } from '../components/ui/Modal';
import { AmountInput } from '../components/ui/AmountInput';
import { DatePicker } from '../components/ui/DatePicker';
import { useAccountModal } from '../components/forms/AccountModal';
import { TxRow } from '../components/tx/TxRow';
import '../styles/pages/wallets.css';

type GroupId = 'bank' | 'ewallet' | 'cash' | 'investment' | 'credit';

const WALLET_GROUPS: { id: GroupId; label: string; subtypes: AccountSubtype[]; isLiability?: boolean; tone: string }[] = [
  { id: 'bank', label: 'Rekening Bank', subtypes: ['bank'], tone: 'var(--pos)' },
  { id: 'ewallet', label: 'Dompet Digital', subtypes: ['ewallet'], tone: 'var(--teal)' },
  { id: 'cash', label: 'Kas Tunai', subtypes: ['cash'], tone: 'var(--warn)' },
  { id: 'investment', label: 'Investasi', subtypes: ['investment'], tone: 'var(--accent)' },
  { id: 'credit', label: 'Kartu & Kredit', subtypes: ['credit_card'], isLiability: true, tone: 'var(--neg)' },
];

const NW_RANGES = [
  { key: 3, label: '3 bulan' },
  { key: 6, label: '6 bulan' },
  { key: 12, label: '1 tahun' },
  { key: 0, label: 'Semua' },
] as const;

type HeroMetric = 'netWorth' | 'assets' | 'liabilities';

const HERO_METRICS: { key: HeroMetric; label: string; kicker: string; color: string }[] = [
  { key: 'netWorth', label: 'Performa kekayaan bersih', kicker: 'Kekayaan bersih', color: 'var(--chart-nw)' },
  { key: 'assets', label: 'Total aset', kicker: 'Total aset', color: 'var(--pos)' },
  { key: 'liabilities', label: 'Total liabilitas', kicker: 'Total liabilitas', color: 'var(--neg)' },
];

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export default function Wallets() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const simple = usePrefs((s) => s.mode) === 'simple';
  const modal = useAccountModal();
  const [metric, setMetric] = useState<HeroMetric>('netWorth');
  const [rangeKey, setRangeKey] = useState<number>(12);
  const [summaryMode, setSummaryMode] = useState<'totals' | 'percent'>('totals');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [recon, setRecon] = useState<Account | null>(null);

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

  const activeMetric = HERO_METRICS.find((m) => m.key === metric) ?? HERO_METRICS[0];
  const heroVal = metric === 'assets' ? pos.assets : metric === 'liabilities' ? pos.liabilities : pos.netWorth;
  const prevHeroVal = metric === 'assets' ? prevPos.assets : metric === 'liabilities' ? prevPos.liabilities : prevPos.netWorth;
  const heroDelta = round2(heroVal - prevHeroVal);
  const heroPct = Math.abs(prevHeroVal) > 0.005 ? heroDelta / Math.abs(prevHeroVal) : null;
  const deltaGood = metric === 'liabilities' ? heroDelta < 0 : heroDelta > 0;

  const nwSeries = useMemo(() => monthlySeries(b, today.slice(0, 7), 24, today), [b, today]);
  const chartData = useMemo(() => {
    const sliced = rangeKey > 0 ? nwSeries.slice(-rangeKey) : nwSeries;
    const firstNonZero = sliced.findIndex((s) => Math.abs(s.netWorth) > 0.004 || Math.abs(s.assets) > 0.004 || Math.abs(s.liabilities) > 0.004);
    if (firstNonZero < 0) return [];
    const trimmed = firstNonZero > 0 ? sliced.slice(Math.max(0, firstNonZero - 1)) : sliced;
    return trimmed.map((s) => ({
      label: s.label,
      full: formatMonth(s.month),
      val: metric === 'assets' ? s.assets : metric === 'liabilities' ? s.liabilities : s.netWorth,
    }));
  }, [nwSeries, rangeKey, metric]);

  const summary = useMemo(() => {
    const assetGroups = groupedActive
      .filter((g) => !g.isLiability)
      .map((g) => ({ id: g.id, label: g.label, value: Math.max(0, g.total), tone: g.tone }));
    const walletAssetsTotal = round2(assetGroups.reduce((s, g) => s + g.value, 0));
    const otherAssets = round2(Math.max(0, pos.assets - walletAssetsTotal));
    const allAssetRows = otherAssets > 0.5 ? [...assetGroups, { id: 'other' as const, label: 'Aset & piutang lain', value: otherAssets, tone: 'var(--text-4)' }] : assetGroups;
    const assetsTotal = round2(allAssetRows.reduce((s, g) => s + g.value, 0));

    const creditTotal = round2(
      groupedActive
        .filter((g) => g.isLiability)
        .reduce((s, g) => s + Math.max(0, g.total), 0),
    );
    const otherLiab = round2(Math.max(0, pos.liabilities - creditTotal));
    const liabRows: { id: 'credit' | 'other_liab'; label: string; value: number; tone: string }[] = [];
    if (creditTotal > 0.5) liabRows.push({ id: 'credit', label: 'Kartu & Kredit', value: creditTotal, tone: 'var(--neg)' });
    if (otherLiab > 0.5) liabRows.push({ id: 'other_liab', label: 'Hutang tercatat', value: otherLiab, tone: 'var(--accent)' });
    const liabTotal = round2(liabRows.reduce((s, g) => s + g.value, 0));
    return { assetRows: allAssetRows, assetsTotal, liabRows, liabTotal };
  }, [groupedActive, pos.assets, pos.liabilities]);

  const drawerEntry = useMemo(() => (drawerId ? list.find((w) => w.account.id === drawerId) ?? null : null), [drawerId, list]);

  const drawerSeries = useMemo(() => {
    if (!drawerEntry) return [];
    const liab = drawerEntry.account.subtype === 'credit_card';
    const raw = accountBalanceSeries(b, drawerEntry.account.id, 30, today);
    const vals = liab ? raw.map((v) => -v) : raw;
    return vals.map((val, idx) => {
      const d = addDays(today, -(vals.length - 1 - idx));
      return { label: d.slice(8, 10) + '/' + d.slice(5, 7), full: formatDate(d, 'long'), val };
    });
  }, [b, drawerEntry, today]);

  const drawerTxs = useMemo(() => {
    if (!drawerEntry) return [];
    const id = drawerEntry.account.id;
    return b.data.transactions
      .filter((t) => t.accountId === id || t.toAccountId === id || t.lines?.some((l) => l.accountId === id))
      .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt))
      .slice(0, 6);
  }, [b.data.transactions, drawerEntry]);

  const toggleGroup = (id: string) => setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleArchive = (a: Account) => {
    const next = !a.archived;
    const hid = updateAccount(a.id, { archived: next }, next ? 'Arsipkan akun' : 'Aktifkan akun');
    if (hid) notify(`${a.name} ${next ? 'diarsipkan' : 'diaktifkan'}`, hid);
  };

  const exportCsv = () => {
    const lines = [
      ['Kode', 'Nama Akun', 'Jenis', 'Status', 'Saldo'].join(','),
      ...list.map((w) =>
        [
          csvCell(w.account.code),
          csvCell(w.account.name),
          csvCell(SUBTYPE_META[w.account.subtype].label),
          csvCell(w.account.archived ? 'Diarsipkan' : 'Aktif'),
          csvCell(w.account.subtype === 'credit_card' ? -w.balance : w.balance),
        ].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    void saveFile({ kind: 'report', name: `akun-${today}.csv`, mime: 'text/csv;charset=utf-8', blob });
  };

  const activeRange = NW_RANGES.find((r) => r.key === rangeKey) ?? NW_RANGES[2];

  const renderAccountRow = (w: (typeof list)[number]) => {
    const a = w.account;
    const liab = a.subtype === 'credit_card';
    const shown = liab ? Math.abs(w.balance) : w.balance;
    const overpaid = liab && w.balance < 0;
    const count = monthCounts.get(a.id) ?? 0;
    const isNeg = liab ? !overpaid && shown > 0 : shown < 0;
    return (
      <button
        key={a.id}
        type="button"
        className={`acc-row${a.archived ? ' archived' : ''}`}
        onClick={() => setDrawerId(a.id)}
      >
        <IconTile icon={a.icon} color={a.color} solid size="md" />
        <div className="acc-row-main">
          <div className="acc-row-name truncate">
            {a.name}
            {!simple && <span className="acc-row-code"> {a.code}</span>}
          </div>
          <div className="acc-row-sub truncate">{SUBTYPE_META[a.subtype].label}</div>
        </div>
        <div className="acc-row-end">
          <strong className={`num money-val${isNeg ? ' neg' : ''}`}>
            <AnimatedMoney value={shown} />
          </strong>
          <span className="acc-row-meta">
            {liab ? (overpaid ? 'Lebih bayar' : 'Tagihan') : count > 0 ? `${count} mutasi bulan ini` : 'Belum ada mutasi'}
          </span>
        </div>
        <ChevronRight className="acc-row-chev" aria-hidden />
      </button>
    );
  };

  return (
    <div className="acc-page">
      <header className="acc-header">
        <h1 className="page-title">Akun</h1>
        <div className="acc-header-actions">
          <Button size="sm" icon={Download} onClick={exportCsv}>
            Unduh CSV
          </Button>
          <Button size="sm" variant="primary" icon={Plus} onClick={() => modal.openNew('wallet')}>
            Tambah akun
          </Button>
        </div>
      </header>

      <section className="card mn-card acc-nw-card" aria-label="Grafik kekayaan bersih">
        <div className="acc-nw-top">
          <div className="acc-nw-lead">
            <span className="acc-nw-kicker">{activeMetric.kicker}</span>
            <div className="acc-nw-headline">
              <div className={`acc-nw-val num${metric !== 'liabilities' && heroVal < 0 ? ' is-neg' : ''}`}>
                <AnimatedMoney value={heroVal} />
              </div>
              <span className={`acc-nw-delta num${isZero(heroDelta) ? '' : deltaGood ? ' pos' : ' neg'}`}>
                {isZero(heroDelta) ? (
                  <span>Rp 0 (0%)</span>
                ) : (
                  <span>
                    {heroDelta > 0 ? '↑' : '↓'}{' '}
                    <span className="money-val">{formatMoney(Math.abs(heroDelta), { compact: true })}</span>
                    {heroPct !== null && ` (${formatPercent(Math.abs(heroPct), 1)})`}
                  </span>
                )}
                <span className="acc-nw-delta-sub">Perubahan 1 bulan</span>
              </span>
            </div>
          </div>

          <div className="acc-nw-controls">
            <CardDropdown
              label={activeMetric.label}
              ariaLabel="Pilih metrik grafik"
              items={HERO_METRICS.map((m) => ({
                label: m.label,
                checked: metric === m.key,
                onSelect: () => setMetric(m.key),
              }))}
            />
            <CardDropdown
              label={activeRange.label}
              ariaLabel="Rentang waktu grafik"
              items={NW_RANGES.map((r) => ({
                label: r.label,
                checked: rangeKey === r.key,
                onSelect: () => setRangeKey(r.key),
              }))}
            />
          </div>
        </div>

        <div className="acc-nw-chart">
          {chartData.length >= 2 ? (
            <TrendArea
              data={chartData}
              dataKey="val"
              height={240}
              label={activeMetric.kicker}
              color={activeMetric.color}
              showAxis
              showYAxis
            />
          ) : (
            <div className="hero-chart-empty">
              <ChartLine aria-hidden />
              <span>Grafik kekayaan bersih tampil setelah saldo atau transaksi tercatat.</span>
            </div>
          )}
        </div>
      </section>

      <div className="acc-grid">
        <div className="acc-groups">
          {active.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={Wallet}
                title="Belum ada akun"
                text="Tambahkan kas tunai, rekening bank, atau dompet digital untuk mulai mencatat."
                action={
                  <Button variant="primary" icon={Plus} onClick={() => modal.openNew('wallet')}>
                    Tambah akun
                  </Button>
                }
              />
            </div>
          ) : (
            groupedActive.map((g) => {
              const open = !collapsedGroups[g.id];
              const isCredit = Boolean(g.isLiability);
              const totalShown = isCredit ? Math.abs(g.total) : g.total;
              return (
                <section key={g.id} className="card acc-group-card">
                  <button
                    type="button"
                    className="acc-group-head"
                    aria-expanded={open}
                    onClick={() => toggleGroup(g.id)}
                  >
                    <ChevronDown className="acc-chev" aria-hidden />
                    <span className="acc-group-title">{g.label}</span>
                    <span className="acc-group-count">{g.items.length} akun</span>
                    <strong className={`acc-group-total num money-val${isCredit && g.total > 0 ? ' neg' : ''}`}>
                      {formatMoney(totalShown)}
                    </strong>
                  </button>
                  {open && <div className="acc-group-rows">{g.items.map(renderAccountRow)}</div>}
                </section>
              );
            })
          )}

          {archived.length > 0 && (
            <section className="card acc-group-card">
              <button
                type="button"
                className="acc-group-head"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((v) => !v)}
              >
                <ChevronDown className="acc-chev" aria-hidden />
                <span className="acc-group-title">Diarsipkan</span>
                <span className="acc-group-count">{archived.length} akun</span>
              </button>
              {showArchived && <div className="acc-group-rows">{archived.map(renderAccountRow)}</div>}
            </section>
          )}
        </div>

        <aside className="card mn-card acc-summary" aria-label="Ringkasan aset dan liabilitas">
          <div className="mn-head acc-sum-head">
            <h2 className="card-title">Ringkasan</h2>
            <div className="acc-sum-seg" role="tablist" aria-label="Mode tampilan ringkasan">
              <button
                type="button"
                role="tab"
                aria-selected={summaryMode === 'totals'}
                className={`acc-sum-tab${summaryMode === 'totals' ? ' active' : ''}`}
                onClick={() => setSummaryMode('totals')}
              >
                Total
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={summaryMode === 'percent'}
                className={`acc-sum-tab${summaryMode === 'percent' ? ' active' : ''}`}
                onClick={() => setSummaryMode('percent')}
              >
                Persen
              </button>
            </div>
          </div>

          <div className="acc-sum-body">
            <div className="acc-sum-block">
              <div className="acc-sum-row is-head">
                <span>Aset</span>
                <strong className="num money-val">
                  {summaryMode === 'totals' ? formatMoney(summary.assetsTotal) : summary.assetsTotal > 0 ? '100%' : '0%'}
                </strong>
              </div>
              <StackedBar items={summary.assetRows} total={summary.assetsTotal} label="Komposisi aset" />
              {summary.assetRows.length > 0 && (
                <div className="acc-sum-list">
                  {summary.assetRows.map((r) => (
                    <div key={r.id} className="acc-sum-row">
                      <span className="acc-sum-label">
                        <span className={`acc-dot is-${r.id}`} aria-hidden />
                        <span className="truncate">{r.label}</span>
                      </span>
                      <span className="num money-val">
                        {summaryMode === 'totals'
                          ? formatMoney(r.value)
                          : summary.assetsTotal > 0
                            ? formatPercent(r.value / summary.assetsTotal, 1)
                            : '0%'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="acc-sum-sep" />

            <div className="acc-sum-block">
              <div className="acc-sum-row is-head">
                <span>Liabilitas</span>
                <strong className={`num money-val${summary.liabTotal > 0 ? ' neg' : ''}`}>
                  {summaryMode === 'totals' ? formatMoney(summary.liabTotal) : summary.liabTotal > 0 ? '100%' : '0%'}
                </strong>
              </div>
              {summary.liabTotal > 0 && (
                <>
                  <StackedBar items={summary.liabRows} total={summary.liabTotal} label="Komposisi liabilitas" />
                  <div className="acc-sum-list">
                    {summary.liabRows.map((r) => (
                      <div key={r.id} className="acc-sum-row">
                        <span className="acc-sum-label">
                          <span className={`acc-dot is-${r.id}`} aria-hidden />
                          <span className="truncate">{r.label}</span>
                        </span>
                        <span className="num money-val">
                          {summaryMode === 'totals'
                            ? formatMoney(r.value)
                            : summary.liabTotal > 0
                              ? formatPercent(r.value / summary.liabTotal, 1)
                              : '0%'}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="acc-sum-foot">
            <button type="button" className="acc-csv-link" onClick={exportCsv}>
              Unduh CSV
            </button>
          </div>
        </aside>
      </div>

      {drawerEntry && (
        <Modal
          open
          onClose={() => setDrawerId(null)}
          variant="drawer"
          title={drawerEntry.account.name}
          subtitle={SUBTYPE_META[drawerEntry.account.subtype].label}
        >
          <div className="wl-drawer-body">
            <WalletInspector
              entry={drawerEntry}
              series={drawerSeries}
              recentTxs={drawerTxs}
              acc={b.acc}
              txById={b.txById}
              simple={simple}
              onEdit={(a) => {
                setDrawerId(null);
                modal.openEdit('wallet', a);
              }}
              onTransfer={(a) => {
                setDrawerId(null);
                openTx({ type: 'transfer', accountId: a.id });
              }}
              onReconcile={(a) => {
                setDrawerId(null);
                setRecon(a);
              }}
              onLedger={(a) => {
                setDrawerId(null);
                nav(`/buku-besar?akun=${a.id}`);
              }}
              onToggleArchive={toggleArchive}
              onOpenTx={(t) => {
                setDrawerId(null);
                editTx(t);
              }}
            />
          </div>
        </Modal>
      )}

      {modal.node}
      {recon && <ReconcileModal account={recon} onClose={() => setRecon(null)} />}
    </div>
  );
}

function StackedBar({ items, total, label }: { items: { id: string; value: number; tone: string }[]; total: number; label: string }) {
  let cursor = 0;
  return (
    <svg className="acc-bar-svg" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={label}>
      <rect x="0" y="0" width="100" height="8" rx="4" fill="var(--surface-3)" />
      {total > 0 &&
        items.map((it) => {
          const w = (it.value / total) * 100;
          const x = cursor;
          cursor += w;
          if (w <= 0.1) return null;
          return <rect key={it.id} x={x} y="0" width={w} height="8" fill={it.tone} />;
        })}
    </svg>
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
      <div className="wl-insp-hero">
        <div className="wl-insp-top">
          <span className="wl-insp-sub">
            {!simple ? `${a.code} · ` : ''}
            {liab ? (overpaid ? 'Kelebihan bayar' : 'Tagihan') : 'Saldo saat ini'}
          </span>
          <div className="wl-insp-right-tools">
            {!isZero(trend) && (
              <span className={`delta ${trend > 0 ? 'good' : 'bad'}`}>
                {trend > 0 ? '▲' : '▼'} <span className="money-val">{formatMoney(Math.abs(trend), { compact: true })}</span>
              </span>
            )}
            <Menu
              items={[
                { label: 'Ubah akun', icon: Pencil, onSelect: () => onEdit(a) },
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
                <button type="button" className="cp-icon-btn" {...p} aria-label="Menu akun">
                  <Ellipsis />
                </button>
              )}
            />
          </div>
        </div>
        <div className={`wl-insp-bal num${(liab ? !overpaid && shown > 0 : shown < 0) ? ' neg' : ''}`}>
          <AnimatedMoney value={shown} />
        </div>
      </div>

      {hasVariation && (
        <div className="wl-insp-chart">
          <TrendArea data={series} dataKey="val" height={124} label={a.name} color="var(--chart-nw)" />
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

      <div className="wl-insp-section">
        <div className="wl-insp-sec-head">
          <span>Transaksi terakhir</span>
          <Link to={`/transaksi?akun=${a.id}`} className="cp-link">
            Semua <ChevronRight aria-hidden />
          </Link>
        </div>
        {recentTxs.length === 0 ? (
          <div className="wl-insp-none">Belum ada transaksi di akun ini.</div>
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
