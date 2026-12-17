import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  CircleCheck,
  EyeOff,
  ListFilter,
  Plus,
  Repeat,
  Scissors,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useUI } from '../store/ui';
import { batchUpdateTransactions, childCount, deleteTransactions, SYS } from '../store/data';
import { confirmDelete, notify } from '../store/history';
import { matchesDebtPaymentBudget } from '../accounting/budgets';
import { merchantKey, txMerchant } from '../accounting/consumer';
import type { Transaction, TxType } from '../accounting/types';
import { addDays, addMonths, endOfMonth, formatDate, formatMoney, isZero, normalize, round2, startOfMonth } from '../lib/format';
import { parseTxKindParam } from '../app/dashboardLinks';
import { Button, Checkbox, EmptyState, IconTile } from '../components/ui/primitives';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { useCategoryOptions } from '../components/forms/options';
import { useTopbar } from '../components/layout/TopbarContext';
import {
  countActiveFilters,
  defaultTxFilter,
  TransactionFiltersSheet,
  type TxFilterState,
  type TxKindFilter,
} from '../components/transactions/TransactionFiltersSheet';
import { TransactionDetailView } from '../components/transactions/TransactionDetailView';
import { SplitTransactionSheet } from '../components/transactions/SplitTransactionSheet';
import { RuleModal } from '../components/transactions/RuleModal';
import '../styles/pages/transactions.css';

const KIND_TYPES: Record<TxKindFilter, TxType[] | null> = {
  all: null,
  in: ['income', 'receivable_collect'],
  out: ['expense', 'payable_pay'],
  transfer: ['transfer'],
  debt: ['payable_new', 'payable_pay', 'receivable_new', 'receivable_collect', 'receivable_writeoff'],
  journal: ['journal', 'opening'],
};

const PAGE_STEP = 120;

function resolveFilterDates(f: TxFilterState, today: string): { from: string; to: string } | null {
  if (f.dateRange === 'all') return null;
  if (f.dateRange === 'this_month') return { from: startOfMonth(today), to: endOfMonth(today) };
  if (f.dateRange === 'last_month') {
    const prev = addMonths(startOfMonth(today), -1);
    return { from: prev, to: endOfMonth(prev) };
  }
  if (f.dateRange === 'last_30') return { from: addDays(today, -30), to: today };
  if (f.dateRange === 'this_year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  if (f.dateRange === 'custom' && (f.customFrom || f.customTo)) {
    return { from: f.customFrom || '0000-01-01', to: f.customTo || '9999-12-31' };
  }
  return null;
}

export default function Transactions() {
  const b = useBooks();
  const today = useToday();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const openTx = useUI((s) => s.openTx);
  const expCats = useCategoryOptions('expense');
  const revCats = useCategoryOptions('revenue');

  const initFilterFromParams = (p: URLSearchParams): TxFilterState => {
    const f = defaultTxFilter('all');
    const akun = p.get('akun');
    if (akun) f.accountIds = [akun];
    const kat = p.get('kategori');
    if (kat) f.categoryIds = [kat];
    const merch = p.get('merchant');
    if (merch) f.merchants = [merchantKey(merch)];
    const tag = p.get('tag');
    if (tag) f.tags = [tag];
    const target = p.get('target');
    if (target) f.goalIds = [target];
    const tipe = parseTxKindParam(p.get('tipe'));
    if (tipe) f.kind = tipe;
    if (p.get('tinjau') === '1') f.needsReview = 'yes';
    const bulan = p.get('bulan');
    if (bulan && /^\d{4}-\d{2}$/.test(bulan)) {
      f.dateRange = 'custom';
      f.customFrom = `${bulan}-01`;
      f.customTo = endOfMonth(`${bulan}-01`);
    }
    return f;
  };

  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<TxFilterState>(() => initFilterFromParams(params));
  const [debtPayFilter, setDebtPayFilter] = useState(params.get('jenis') === 'debt_payment');
  const [parentFilter, setParentFilter] = useState(params.get('induk') ?? '');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchCatOpen, setBatchCatOpen] = useState(false);
  const [batchCatId, setBatchCatId] = useState('');
  const [detailId, setDetailId] = useState<string | null>(() => params.get('tx'));
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);
  const [ruleSeedTx, setRuleSeedTx] = useState<Transaction | null>(null);
  const [limit, setLimit] = useState(PAGE_STEP);

  useEffect(() => {
    const keys = ['akun', 'kategori', 'merchant', 'tag', 'target', 'tipe', 'tinjau', 'bulan', 'jenis', 'induk', 'tx'] as const;
    if (!keys.some((k) => params.get(k) !== null)) return;
    const txId = params.get('tx');
    if (txId) setDetailId(txId);
    if (keys.some((k) => k !== 'tx' && params.get(k) !== null)) {
      setFilters(initFilterFromParams(params));
      setDebtPayFilter(params.get('jenis') === 'debt_payment');
      setParentFilter(params.get('induk') ?? '');
      setDetailId(txId ?? null);
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const k of keys) next.delete(k);
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const activeTx = useMemo(
    () => (detailId ? b.data.transactions.find((t) => t.id === detailId) ?? null : null),
    [detailId, b.data.transactions],
  );

  const filtered = useMemo(() => {
    const range = resolveFilterDates(filters, today);
    const nq = normalize(q.trim());
    const digits = q.replace(/[^\d]/g, '');
    const kindTypes = KIND_TYPES[filters.kind];

    const list = b.data.transactions.filter((t) => {
      if (t.type === 'opening' && filters.kind !== 'journal') return false;
      if (!filters.includeHidden && t.hidden) return false;
      if (range && (t.date < range.from || t.date > range.to)) return false;
      if (kindTypes && !kindTypes.includes(t.type)) return false;
      if (debtPayFilter && !matchesDebtPaymentBudget(b, t, parentFilter || undefined)) return false;
      if (filters.accountIds.length) {
        const hit =
          (t.accountId && filters.accountIds.includes(t.accountId)) ||
          (t.toAccountId && filters.accountIds.includes(t.toAccountId)) ||
          !!t.lines?.some((l) => filters.accountIds.includes(l.accountId));
        if (!hit) return false;
      }
      if (filters.categoryIds.length) {
        const hit =
          (t.categoryId && filters.categoryIds.includes(t.categoryId)) ||
          (t.type === 'payable_pay' && (t.interest || 0) > 0 && filters.categoryIds.includes(SYS.interestExpense)) ||
          (t.type === 'transfer' && (t.fee || 0) > 0 && filters.categoryIds.includes(SYS.bankFee));
        if (!hit) return false;
      }
      if (filters.merchants.length && !filters.merchants.includes(merchantKey(txMerchant(t)))) return false;
      if (filters.goalIds.length && (!t.goalId || !filters.goalIds.includes(t.goalId))) return false;
      if (filters.tags.length && !filters.tags.some((tg) => t.tags?.includes(tg))) return false;
      if (filters.minAmount !== null && t.amount < filters.minAmount) return false;
      if (filters.maxAmount !== null && t.amount > filters.maxAmount) return false;
      if (filters.needsReview === 'yes' && !t.needsReview) return false;
      if (filters.needsReview === 'no' && t.needsReview) return false;
      if (filters.recurring === 'yes' && !t.recurringId) return false;
      if (filters.recurring === 'no' && t.recurringId) return false;
      if (filters.split === 'yes' && !t.splitGroupId) return false;
      if (filters.split === 'no' && t.splitGroupId) return false;
      if (nq) {
        const cat = b.acc.get(t.categoryId ?? '')?.name ?? '';
        const acc = b.acc.get(t.accountId ?? '')?.name ?? '';
        const hay = normalize(`${txMerchant(t)} ${t.description} ${cat} ${acc} ${t.note ?? ''} ${(t.tags ?? []).join(' ')}`);
        const amtHit = digits.length >= 3 && String(Math.round(t.amount)).includes(digits);
        if (!hay.includes(nq) && !amtHit) return false;
      }
      return true;
    });

    return list.sort((x, y) => {
      if (filters.sort === 'oldest') return x.date.localeCompare(y.date) || x.createdAt - y.createdAt;
      if (filters.sort === 'amount_desc') return y.amount - x.amount || y.date.localeCompare(x.date);
      if (filters.sort === 'amount_asc') return x.amount - y.amount || y.date.localeCompare(x.date);
      return y.date.localeCompare(x.date) || (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt;
    });
  }, [b, filters, q, today, debtPayFilter, parentFilter]);

  const paged = useMemo(() => filtered.slice(0, limit), [filtered, limit]);

  const dayGroups = useMemo(() => {
    const groups: { date: string; net: number; items: Transaction[] }[] = [];
    for (const t of paged) {
      const signed =
        t.type === 'income' || t.type === 'receivable_collect'
          ? t.amount
          : t.type === 'expense' || t.type === 'payable_pay'
            ? -t.amount
            : 0;
      const last = groups[groups.length - 1];
      if (last && last.date === t.date) {
        last.items.push(t);
        last.net = round2(last.net + signed);
      } else {
        groups.push({ date: t.date, net: round2(signed), items: [t] });
      }
    }
    return groups;
  }, [paged]);

  const filterCount = countActiveFilters(filters) + (debtPayFilter ? 1 : 0);

  const toggleSelectMode = () => {
    setSelectMode((v) => {
      if (v) setSelected(new Set());
      return !v;
    });
  };

  useTopbar(
    activeTx
      ? {}
      : {
          title: selectMode ? `${selected.size} dipilih` : 'Transaksi',
          right: (
            <div className="tb-action-pair">
              <button
                type="button"
                className={`tb-btn${selectMode ? ' on' : ''}`}
                onClick={toggleSelectMode}
                aria-pressed={selectMode}
                aria-label={selectMode ? 'Selesai memilih' : 'Pilih banyak / tinjau'}
              >
                <CircleCheck aria-hidden />
              </button>
              <button type="button" className="tb-btn" onClick={() => openTx()} aria-label="Transaksi baru">
                <Plus aria-hidden />
              </button>
            </div>
          ),
        },
    [activeTx?.id, selectMode, selected.size],
  );

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const markSelectedReviewed = () => {
    const ids = [...selected];
    if (!ids.length) return;
    const res = batchUpdateTransactions(ids, { needsReview: undefined }, `Tandai ${ids.length} transaksi sudah ditinjau`);
    if (res.historyId) {
      notify(
        `${res.updatedCount} transaksi ditandai sudah ditinjau`,
        res.historyId,
        res.skippedLockedCount ? { detail: `${res.skippedLockedCount} terkunci dilewati` } : undefined,
      );
      setSelected(new Set());
      setSelectMode(false);
    }
  };

  const applyBatchCategory = () => {
    const ids = [...selected];
    if (!ids.length || !batchCatId) return;
    const res = batchUpdateTransactions(ids, { categoryId: batchCatId }, `Ubah kategori ${ids.length} transaksi`);
    if (res.historyId) {
      notify(
        `Kategori diperbarui untuk ${res.updatedCount} transaksi`,
        res.historyId,
        res.skippedLockedCount ? { detail: `${res.skippedLockedCount} terkunci dilewati` } : undefined,
      );
      setBatchCatOpen(false);
      setBatchCatId('');
      setSelected(new Set());
      setSelectMode(false);
    }
  };

  const deleteSelected = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    const kids = childCount(ids);
    const ok = await confirmDelete({
      title: `Hapus ${ids.length} transaksi?`,
      message: kids ? `${ids.length} transaksi beserta ${kids} pembayaran terkait akan dihapus.` : `${ids.length} transaksi terpilih akan dihapus.`,
      run: () => deleteTransactions(ids),
      notice: `${ids.length} transaksi dihapus`,
    });
    if (ok) {
      setSelected(new Set());
      setSelectMode(false);
    }
  };

  if (activeTx) {
    return (
      <>
        <TransactionDetailView
          key={activeTx.id}
          tx={activeTx}
          onBack={() => setDetailId(null)}
          onSelectSibling={(other) => setDetailId(other.id)}
          onFilterMerchant={(name) => {
            setDetailId(null);
            setFilters({ ...defaultTxFilter('all'), merchants: [merchantKey(name)] });
          }}
          onOpenSplit={(t) => setSplitTx(t)}
          onOpenRule={(t) => setRuleSeedTx(t)}
        />
        {splitTx && (
          <SplitTransactionSheet
            key={splitTx.id}
            open
            tx={splitTx}
            onClose={() => setSplitTx(null)}
            onSplitDone={(created) => {
              setSplitTx(null);
              if (created[0]) setDetailId(created[0].id);
            }}
            onCreateRuleFrom={(t) => setRuleSeedTx(t)}
          />
        )}
        {ruleSeedTx && (
          <RuleModal key={ruleSeedTx.id} open seedTx={ruleSeedTx} onClose={() => setRuleSeedTx(null)} />
        )}
      </>
    );
  }

  // Cip filter aktif (hanya tampil saat ada filter yang menyala)
  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.dateRange !== 'all') {
    const lbl =
      filters.dateRange === 'this_month'
        ? 'Bulan ini'
        : filters.dateRange === 'last_month'
          ? 'Bulan lalu'
          : filters.dateRange === 'last_30'
            ? '30 hari'
            : filters.dateRange === 'this_year'
              ? 'Tahun ini'
              : `${filters.customFrom || '…'} – ${filters.customTo || '…'}`;
    activeChips.push({
      key: 'date',
      label: lbl,
      clear: () => setFilters((p) => ({ ...p, dateRange: 'all', customFrom: '', customTo: '' })),
    });
  }
  for (const id of filters.accountIds) {
    const name = b.acc.get(id)?.name ?? 'Akun';
    activeChips.push({
      key: `acc:${id}`,
      label: name,
      clear: () => setFilters((p) => ({ ...p, accountIds: p.accountIds.filter((x) => x !== id) })),
    });
  }
  for (const id of filters.categoryIds) {
    const name = b.acc.get(id)?.name ?? 'Kategori';
    activeChips.push({
      key: `cat:${id}`,
      label: name,
      clear: () => setFilters((p) => ({ ...p, categoryIds: p.categoryIds.filter((x) => x !== id) })),
    });
  }
  for (const mk of filters.merchants) {
    activeChips.push({
      key: `m:${mk}`,
      label: `Merchant: ${mk}`,
      clear: () => setFilters((p) => ({ ...p, merchants: p.merchants.filter((x) => x !== mk) })),
    });
  }
  for (const tg of filters.tags) {
    activeChips.push({
      key: `t:${tg}`,
      label: `#${tg}`,
      clear: () => setFilters((p) => ({ ...p, tags: p.tags.filter((x) => x !== tg) })),
    });
  }
  if (filters.needsReview !== 'any') {
    activeChips.push({
      key: 'rev',
      label: filters.needsReview === 'yes' ? 'Perlu ditinjau' : 'Sudah ditinjau',
      clear: () => setFilters((p) => ({ ...p, needsReview: 'any' })),
    });
  }
  if (filters.recurring !== 'any') {
    activeChips.push({
      key: 'rec',
      label: filters.recurring === 'yes' ? 'Rutin' : 'Bukan rutin',
      clear: () => setFilters((p) => ({ ...p, recurring: 'any' })),
    });
  }
  if (filters.split !== 'any') {
    activeChips.push({
      key: 'spl',
      label: filters.split === 'yes' ? 'Terpisah' : 'Tidak terpisah',
      clear: () => setFilters((p) => ({ ...p, split: 'any' })),
    });
  }
  if (filters.kind !== 'all') {
    activeChips.push({
      key: 'kind',
      label: filters.kind === 'out' ? 'Pengeluaran' : filters.kind === 'in' ? 'Pemasukan' : filters.kind === 'transfer' ? 'Transfer' : 'Lainnya',
      clear: () => setFilters((p) => ({ ...p, kind: 'all' })),
    });
  }
  if (debtPayFilter) {
    activeChips.push({
      key: 'debtpay',
      label: 'Pembayaran hutang',
      clear: () => {
        setDebtPayFilter(false);
        setParentFilter('');
      },
    });
  }

  return (
    <div className="tx-page">
      {/* Header desktop — disembunyikan total di ponsel agar 100% seperti Monarch iOS */}
      <header className="tx-desk-header">
        <h1 className="page-title">Transaksi</h1>
        <div className="tx-desk-actions">
          <Button size="sm" variant="ghost" icon={CalendarDays} onClick={() => navigate('/transaksi?tampil=kalender')}>
            Kalender
          </Button>
          <Button size="sm" variant={selectMode ? undefined : 'ghost'} icon={CircleCheck} onClick={toggleSelectMode}>
            {selectMode ? 'Selesai' : 'Pilih banyak'}
          </Button>
          <Button size="sm" variant="primary" icon={Plus} onClick={() => openTx()}>
            Tambah transaksi
          </Button>
        </div>
      </header>

      {/* Satu bilah pencarian tunggal dengan tombol Filter terintegrasi di kanan */}
      <div className="tx-search-bar">
        <Search className="tx-sb-ico" aria-hidden />
        <input
          type="search"
          className="tx-sb-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari merchant, kategori, atau nominal…"
          aria-label="Cari transaksi"
        />
        {q && (
          <button type="button" className="tx-sb-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
            <X aria-hidden />
          </button>
        )}
        <button
          type="button"
          className={`tx-sb-filter${filterCount > 0 ? ' is-on' : ''}`}
          onClick={() => setFilterOpen(true)}
          aria-label={filterCount > 0 ? `Filter aktif (${filterCount})` : 'Buka filter transaksi'}
        >
          <SlidersHorizontal aria-hidden />
          {filterCount > 0 && <span className="tx-sb-badge">{filterCount}</span>}
        </button>
      </div>

      {/* Cip filter aktif — hanya muncul jika ada filter yang menyala */}
      {activeChips.length > 0 && (
        <div className="tx-chip-strip">
          {activeChips.map((c) => (
            <button key={c.key} type="button" className="tx-active-chip" onClick={c.clear}>
              <span>{c.label}</span>
              <X aria-hidden />
            </button>
          ))}
          <button
            type="button"
            className="tx-reset-link"
            onClick={() => {
              setFilters(defaultTxFilter('all'));
              setDebtPayFilter(false);
              setParentFilter('');
            }}
          >
            Hapus semua
          </button>
        </div>
      )}

      {/* Daftar transaksi penuh per tanggal ala Monarch iOS */}
      {dayGroups.length === 0 ? (
        <div className="card mn-card">
          <EmptyState
            icon={ListFilter}
            title="Tidak ada transaksi ditemukan"
            text={filterCount > 0 || q ? 'Coba ubah kata kunci atau hapus sebagian filter.' : 'Catat transaksi pertama untuk mulai melacak arus kas Anda.'}
            action={
              filterCount > 0 || q ? (
                <Button
                  onClick={() => {
                    setQ('');
                    setFilters(defaultTxFilter('all'));
                    setDebtPayFilter(false);
                  }}
                >
                  Hapus filter
                </Button>
              ) : (
                <Button variant="primary" icon={Plus} onClick={() => openTx()}>
                  Tambah transaksi
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="tx-feed">
          {dayGroups.map((g) => (
            <section key={g.date} className="tx-day-sec">
              <div className="tx-day-strip">
                <span className="tx-day-date">{formatDate(g.date, 'long')}</span>
                {!isZero(g.net) && (
                  <span className={`tx-day-net num money-val${g.net > 0 ? ' pos' : ''}`}>
                    {g.net > 0 ? '+' : '−'}
                    {formatMoney(Math.abs(g.net))}
                  </span>
                )}
              </div>
              <div className="tx-day-rows">
                {g.items.map((tx) => {
                  const cat = tx.categoryId ? b.acc.get(tx.categoryId) : undefined;
                  const acc = tx.accountId ? b.acc.get(tx.accountId) : undefined;
                  const isIn = tx.type === 'income' || tx.type === 'receivable_collect';
                  const checked = selected.has(tx.id);
                  const title = txMerchant(tx);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      className={`tx-flat-row${checked ? ' is-selected' : ''}${tx.hidden ? ' is-hidden' : ''}`}
                      onClick={() => (selectMode ? toggleOne(tx.id) : setDetailId(tx.id))}
                    >
                      {selectMode && (
                        <span className="tx-flat-check" aria-hidden>
                          <Checkbox checked={checked} onChange={() => {}} />
                        </span>
                      )}
                      <IconTile
                        icon={cat?.icon ?? (tx.type === 'transfer' ? 'arrow-left-right' : 'receipt')}
                        color={cat?.color ?? 'var(--teal)'}
                        round
                        size="sm"
                      />
                      <div className="tx-flat-mid">
                        <div className="tx-flat-top">
                          <span className="tx-flat-title truncate">{title}</span>
                          {tx.needsReview && <span className="tx-rev-dot" title="Perlu ditinjau" aria-label="Perlu ditinjau" />}
                          {tx.recurringId && <Repeat className="tx-meta-ico" aria-hidden />}
                          {tx.splitGroupId && <Scissors className="tx-meta-ico" aria-hidden />}
                          {tx.hidden && <EyeOff className="tx-meta-ico" aria-hidden />}
                        </div>
                        <div className="tx-flat-sub truncate">
                          {cat?.name ?? (tx.type === 'transfer' ? 'Transfer' : 'Transaksi')}
                          {acc ? ` · ${acc.name}` : ''}
                          {tx.tags?.length ? ` · #${tx.tags[0]}` : ''}
                        </div>
                      </div>
                      <strong className={`tx-flat-amt num money-val${isIn ? ' pos' : ''}`}>
                        {isIn ? '+' : ''}
                        {formatMoney(tx.amount)}
                      </strong>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {filtered.length > paged.length && (
            <div className="tx-more-wrap">
              <Button variant="ghost" onClick={() => setLimit((n) => n + PAGE_STEP)}>
                Muat lebih banyak ({filtered.length - paged.length} lagi)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Bilah aksi massal saat mode pilih aktif */}
      {selectMode && selected.size > 0 && (
        <div className="tx-batch-bar">
          <Button size="sm" variant="primary" icon={Check} onClick={markSelectedReviewed}>
            Ditinjau ({selected.size})
          </Button>
          <Button size="sm" icon={Tag} onClick={() => setBatchCatOpen(true)}>
            Kategori
          </Button>
          <Button size="sm" variant="danger-ghost" iconOnly icon={Trash2} onClick={() => void deleteSelected()} aria-label="Hapus terpilih" />
        </div>
      )}

      <TransactionFiltersSheet
        key={filterOpen ? 'open' : 'closed'}
        open={filterOpen}
        data={b.data}
        value={filters}
        onApply={setFilters}
        onClose={() => setFilterOpen(false)}
      />

      <Modal
        open={batchCatOpen}
        onClose={() => setBatchCatOpen(false)}
        title={`Ubah kategori (${selected.size} transaksi)`}
        size="sm"
        onSubmit={applyBatchCategory}
        submitLabel="Terapkan"
      >
        <Select
          value={batchCatId}
          onChange={setBatchCatId}
          options={[...expCats, ...revCats]}
          placeholder="Pilih kategori baru…"
          searchable
        />
      </Modal>
    </div>
  );
}
