import { useMemo, useState, type CSSProperties } from 'react';
import { Archive, Download, Ellipsis, Eye, EyeOff, Layers, Plus } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { SUBTYPE_META } from '../accounting/coa';
import {
  ACCOUNT_TIMEFRAMES,
  consumerBalanceSeries,
  consumerWalletOverview,
  type AccountTimeframe,
  type ConsumerAccountGroupId,
  type SeriesPoint,
} from '../accounting/consumer';
import { formatMoney, formatPercent, isZero } from '../lib/format';
import { saveFile } from '../lib/saveFile';
import { AnimatedMoney, Button, EmptyState, IconTile } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { MonarchAreaChart } from '../components/charts/MonarchCharts';
import { useTopbar } from '../components/layout/TopbarContext';
import { AddManualAccountSheet } from '../components/accounts/AddManualAccountSheet';
import { EditAccountSheet } from '../components/accounts/EditAccountSheet';
import { AccountDetailView } from '../components/accounts/AccountDetailView';
import '../styles/pages/wallets.css';

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

type FilterScope = 'net_worth' | ConsumerAccountGroupId;

export default function Wallets() {
  const books = useBooks();
  const today = useToday();

  const [scope, setScope] = useState<FilterScope>('net_worth');
  const [tf, setTf] = useState<AccountTimeframe>('1M');
  const [scrubbed, setScrubbed] = useState<SeriesPoint | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showHidden, setShowHidden] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const overview = useMemo(
    () => consumerWalletOverview(books, today, { showHidden, showArchived }),
    [books, today, showHidden, showArchived],
  );

  // Jika filter grup yang dipilih jadi kosong, kembali ke Kekayaan Bersih
  const activeScope: FilterScope =
    scope === 'net_worth' || overview.groups.some((g) => g.meta.id === scope) ? scope : 'net_worth';

  const series = useMemo(
    () => consumerBalanceSeries(books, activeScope, tf, today),
    [books, activeScope, tf, today],
  );

  const activeTfMeta = ACCOUNT_TIMEFRAMES.find((t) => t.id === tf) ?? ACCOUNT_TIMEFRAMES[0];
  const activeGroup = activeScope === 'net_worth' ? null : overview.groups.find((g) => g.meta.id === activeScope) ?? null;

  const isLiabScope = activeGroup?.meta.side === 'liability';
  const heroVal = scrubbed ? scrubbed.value : activeGroup ? activeGroup.total : overview.netWorth;
  const heroDelta = series.delta;
  const heroPct = series.deltaPct;
  const deltaGood = isLiabScope ? heroDelta < 0 : heroDelta > 0;

  const visibleGroups = useMemo(
    () => (activeScope === 'net_worth' ? overview.groups : overview.groups.filter((g) => g.meta.id === activeScope)),
    [overview.groups, activeScope],
  );

  const allRows = useMemo(() => overview.groups.flatMap((g) => g.rows), [overview.groups]);
  const detailRow = useMemo(
    () => (detailId ? allRows.find((r) => r.account.id === detailId) ?? null : null),
    [detailId, allRows],
  );
  const editingRow = useMemo(
    () => (editingId ? allRows.find((r) => r.account.id === editingId) ?? null : null),
    [editingId, allRows],
  );

  const exportCsv = () => {
    const lines = [
      ['Nama Akun', 'Jenis', 'Status', 'Saldo'].join(','),
      ...allRows.map((r) =>
        [
          csvCell(r.account.name),
          csvCell(SUBTYPE_META[r.account.subtype].label),
          csvCell(r.account.archived ? 'Diarsipkan' : r.account.hideFromNetWorth ? 'Dikecualikan' : 'Aktif'),
          csvCell(r.account.type === 'liability' ? -r.balance : r.balance),
        ].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    void saveFile({ kind: 'report', name: `akun-${today}.csv`, mime: 'text/csv;charset=utf-8', blob });
  };

  const overflowItems = [
    { label: 'Unduh CSV', icon: Download, onSelect: exportCsv },
    {
      label: showHidden ? 'Sembunyikan akun tersembunyi' : `Tampilkan akun tersembunyi${overview.hiddenCount ? ` (${overview.hiddenCount})` : ''}`,
      icon: showHidden ? EyeOff : Eye,
      onSelect: () => setShowHidden((v) => !v),
    },
    {
      label: showArchived ? 'Sembunyikan arsip' : `Tampilkan arsip${overview.archivedCount ? ` (${overview.archivedCount})` : ''}`,
      icon: Archive,
      onSelect: () => setShowArchived((v) => !v),
    },
  ];

  // Daftarkan Topbar Akun hanya saat di tampilan daftar (saat Detail aktif, AccountDetailView mengambil alih Topbar)
  useTopbar(
    detailRow
      ? {}
      : {
          title: 'Akun',
          right: (
            <div className="tb-action-pair">
              <Menu
                ariaLabel="Opsi Akun"
                items={overflowItems}
                trigger={(p) => (
                  <button type="button" className="tb-btn" aria-label="Opsi lainnya" {...p}>
                    <Ellipsis aria-hidden />
                  </button>
                )}
              />
              <button type="button" className="tb-btn" onClick={() => setAddOpen(true)} aria-label="Tambah akun">
                <Plus aria-hidden />
              </button>
            </div>
          ),
        },
    [detailRow?.account.id, showHidden, showArchived, overview.hiddenCount, overview.archivedCount],
  );

  if (detailRow) {
    return (
      <>
        <AccountDetailView
          books={books}
          account={detailRow.account}
          balance={detailRow.balance}
          txCountThisMonth={detailRow.txCountThisMonth}
          today={today}
          onBack={() => setDetailId(null)}
          onEdit={() => setEditingId(detailRow.account.id)}
        />
        {editingRow && (
          <EditAccountSheet
            key={editingRow.account.id}
            open
            account={editingRow.account}
            currentBalance={editingRow.balance}
            onClose={() => setEditingId(null)}
            onDeleted={() => {
              setEditingId(null);
              setDetailId(null);
            }}
          />
        )}
      </>
    );
  }

  const toggleGroup = (id: string) => setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="acc-page">
      <header className="acc-header">
        <h1 className="page-title">Akun</h1>
        <div className="acc-header-actions">
          <Menu
            ariaLabel="Opsi Akun"
            items={overflowItems}
            trigger={(p) => (
              <Button size="sm" variant="ghost" icon={Ellipsis} aria-label="Opsi lainnya" {...p} />
            )}
          />
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setAddOpen(true)}>
            Tambah akun
          </Button>
        </div>
      </header>

      {/* Strip pil filter horizontal ala Monarch iOS */}
      <div className="acc-scope-strip" role="tablist" aria-label="Filter kelompok akun">
        <button
          type="button"
          role="tab"
          aria-selected={activeScope === 'net_worth'}
          className={`acc-scope-pill${activeScope === 'net_worth' ? ' on' : ''}`}
          onClick={() => {
            setScope('net_worth');
            setScrubbed(null);
          }}
        >
          KEKAYAAN BERSIH
        </button>
        {overview.groups.map((g) => (
          <button
            key={g.meta.id}
            type="button"
            role="tab"
            aria-selected={activeScope === g.meta.id}
            className={`acc-scope-pill${activeScope === g.meta.id ? ' on' : ''}`}
            onClick={() => {
              setScope(g.meta.id);
              setScrubbed(null);
            }}
          >
            {g.meta.shortLabel}
          </button>
        ))}
      </div>

      {/* Hero penuh tanpa kotak luar pada ponsel */}
      <section className="acc-hero" aria-label="Perkembangan saldo">
        {scrubbed && <span className="acc-hero-eyebrow">{scrubbed.label}</span>}
        <div className={`acc-hero-val num${isLiabScope && heroVal > 0 ? ' is-neg' : !isLiabScope && heroVal < 0 ? ' is-neg' : ''}`}>
          <AnimatedMoney value={heroVal} />
        </div>
        <div className={`acc-hero-delta num${isZero(heroDelta) ? '' : deltaGood ? ' pos' : ' neg'}`}>
          {isZero(heroDelta) ? (
            <span>Rp 0 (0%)</span>
          ) : (
            <span>
              {heroDelta > 0 ? '↑' : '↓'}{' '}
              <span className="money-val">{formatMoney(Math.abs(heroDelta), { compact: true })}</span>
              {heroPct !== null && ` (${formatPercent(Math.abs(heroPct) / 100, 1)})`}
            </span>
          )}
          <span className="acc-hero-tf-lbl">{activeTfMeta.caption}</span>
        </div>

        <MonarchAreaChart
          data={series.points}
          color={isLiabScope ? 'var(--neg)' : 'var(--chart-nw)'}
          bleed
          variant="hero"
          onScrub={setScrubbed}
          ariaLabel={activeGroup ? `Grafik ${activeGroup.meta.label}` : 'Grafik kekayaan bersih'}
        />

        <div className="acc-tf-bar" role="tablist" aria-label="Rentang waktu grafik">
          {ACCOUNT_TIMEFRAMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tf === t.id}
              className={`acc-tf-pill${tf === t.id ? ' on' : ''}`}
              onClick={() => {
                setTf(t.id);
                setScrubbed(null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <div className="acc-grid">
        <div className="acc-groups">
          {visibleGroups.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="Belum ada akun"
              text="Tambahkan rekening bank, dompet digital, investasi, atau kartu kredit untuk melacak kekayaan bersih."
              action={
                <Button variant="primary" icon={Plus} onClick={() => setAddOpen(true)}>
                  Tambah akun
                </Button>
              }
            />
          ) : (
            visibleGroups.map((g) => {
              const isCollapsed = !!collapsedGroups[g.meta.id];
              const isLiab = g.meta.side === 'liability';
              const gDeltaGood = isLiab ? g.delta1M < 0 : g.delta1M > 0;
              return (
                <section key={g.meta.id} className="card mn-card acc-group-card">
                  <button
                    type="button"
                    className="acc-group-head"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(g.meta.id)}
                  >
                    <div className="acc-group-left">
                      <span className="acc-group-title">{g.meta.label}</span>
                      <span className={`acc-group-delta num${isZero(g.delta1M) ? '' : gDeltaGood ? ' pos' : ' neg'}`}>
                        {isZero(g.delta1M) ? (
                          <span>Rp 0 · 1 bulan</span>
                        ) : (
                          <>
                            <span className="money-val">
                              {g.delta1M > 0 ? '↑' : '↓'} {formatMoney(Math.abs(g.delta1M), { compact: true })}
                              {g.deltaPct1M !== null && ` (${formatPercent(Math.abs(g.deltaPct1M) / 100, 1)})`}
                            </span>
                            <span className="acc-group-delta-tf">1 bulan</span>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="acc-group-right">
                      <strong className={`acc-group-total num money-val${isLiab && g.total > 0 ? ' neg' : ''}`}>
                        <AnimatedMoney value={g.total} />
                      </strong>
                      {g.sharePct !== null && (
                        <span className="acc-group-share num">
                          {Math.round(g.sharePct)}% dari {isLiab ? 'liabilitas' : 'aset'}
                        </span>
                      )}
                    </div>
                  </button>

                  {!isCollapsed && (
                    <div className="acc-group-rows">
                      {g.rows.map((r) => {
                        const a = r.account;
                        const rowNeg = isLiab ? r.balance > 0 : r.balance < 0;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            className={`acc-row${a.archived || a.hideInList ? ' is-muted' : ''}`}
                            onClick={() => setDetailId(a.id)}
                          >
                            <IconTile icon={a.icon} color={a.color} round solid size="md" />
                            <div className="acc-row-main">
                              <div className="acc-row-name truncate">
                                {a.name}
                                {a.hideFromNetWorth && <span className="acc-tag-pill">Dikecualikan</span>}
                                {a.archived && <span className="acc-tag-pill">Arsip</span>}
                              </div>
                              <div className="acc-row-sub truncate">{SUBTYPE_META[a.subtype].label}</div>
                            </div>
                            <div className="acc-row-end">
                              <strong className={`num money-val${rowNeg ? ' neg' : ''}`}>
                                <AnimatedMoney value={r.balance} />
                              </strong>
                              <span className="acc-row-meta">{r.recency}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })
          )}

          <button type="button" className="acc-add-dashed" onClick={() => setAddOpen(true)}>
            <Plus aria-hidden />
            <span>Tambah akun</span>
          </button>
        </div>

        {/* Kolom Ringkasan Kanan — hanya tampil di tablet/desktop (ponsel memakai % dari aset langsung di tiap grup) */}
        <aside className="card mn-card acc-summary-aside" aria-label="Ringkasan komposisi aset dan liabilitas">
          <div className="acc-sum-head">
            <h2>Ringkasan</h2>
          </div>
          <div className="acc-sum-body">
            <div className="acc-sum-sec">
              <div className="acc-sum-sec-head">
                <span>Aset</span>
                <strong className="num money-val">{formatMoney(overview.totalAssets)}</strong>
              </div>
              <div className="acc-sum-bar">
                {overview.groups
                  .filter((g) => g.meta.side === 'asset' && g.total > 0)
                  .map((g, idx) => {
                    const pct = overview.totalAssets > 0 ? (g.total / overview.totalAssets) * 100 : 0;
                    const tone = idx === 0 ? 'var(--chart-nw)' : idx === 1 ? 'var(--pos)' : 'var(--accent)';
                    const segStyle: CSSProperties = { width: `${pct}%`, background: tone };
                    return <span key={g.meta.id} className="acc-sum-seg" style={segStyle} />;
                  })}
              </div>
              {overview.groups
                .filter((g) => g.meta.side === 'asset')
                .map((g) => (
                  <div key={g.meta.id} className="acc-sum-row">
                    <span>{g.meta.label}</span>
                    <span className="num money-val">
                      {formatMoney(g.total)}
                      {g.sharePct !== null && <em className="acc-sum-pct"> · {Math.round(g.sharePct)}%</em>}
                    </span>
                  </div>
                ))}
            </div>

            {overview.totalLiabilities > 0 && (
              <div className="acc-sum-sec">
                <div className="acc-sum-sec-head">
                  <span>Liabilitas</span>
                  <strong className="num money-val neg">{formatMoney(overview.totalLiabilities)}</strong>
                </div>
                {overview.groups
                  .filter((g) => g.meta.side === 'liability')
                  .map((g) => (
                    <div key={g.meta.id} className="acc-sum-row">
                      <span>{g.meta.label}</span>
                      <span className="num money-val neg">{formatMoney(g.total)}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      <AddManualAccountSheet open={addOpen} onClose={() => setAddOpen(false)} />
      {editingRow && (
        <EditAccountSheet
          key={editingRow.account.id}
          open
          account={editingRow.account}
          currentBalance={editingRow.balance}
          onClose={() => setEditingId(null)}
          onDeleted={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
