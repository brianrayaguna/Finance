import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../lib/motion';
import {
  Plus,
  Search,
  Trash2,
  Copy,
  Pencil,
  CalendarPlus,
  CalendarDays,
  CircleDollarSign,
  X,
  FilterX,
  ListFilter,
  NotebookPen,
  Check,
  ChevronRight,
  PanelLeft,
  List,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  Handshake,
  type Glyph,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useUI } from '../store/ui';
import { canDuplicateTransaction, deleteTransactions, duplicateTransaction, childCount, SYS } from '../store/data';
import { confirmDelete, notify } from '../store/history';
import { matchesDebtPaymentBudget } from '../accounting/budgets';
import type { Transaction, TxType } from '../accounting/types';
import { addDays, formatDate, formatMoney, normalize, endOfMonth, DAYS, parseISO, round2, isZero } from '../lib/format';
import { parseTxKindParam } from '../app/dashboardLinks';
import { isImeComposing, isTypingTarget, layerCount } from '../lib/layers';
import { Button, Checkbox, EmptyState, IconTile } from '../components/ui/primitives';
import { Select } from '../components/ui/Select';
import { PeriodPicker, resolvePreset, type PeriodValue } from '../components/ui/PeriodPicker';
import { Popover, useContextMenu, type MenuItem } from '../components/ui/Popover';
import { Tooltip } from '../components/ui/Tooltip';
import { CardDropdown } from '../components/dashboard/core';
import { cashDelta, txFlow, txView } from '../components/tx/txDisplay';
import { useCategoryOptions, useWalletOptions } from '../components/forms/options';
import '../styles/pages/transactions.css';

type Kind = 'all' | 'in' | 'out' | 'transfer' | 'debt' | 'journal';
type SortMode = 'newest' | 'oldest' | 'amount_desc' | 'amount_asc';

const KIND_TYPES: Record<Kind, TxType[] | null> = {
  all: null,
  in: ['income', 'receivable_collect'],
  out: ['expense', 'payable_pay'],
  transfer: ['transfer'],
  debt: ['payable_new', 'payable_pay', 'receivable_new', 'receivable_collect', 'receivable_writeoff'],
  journal: ['journal', 'opening'],
};

const KIND_LABELS: { value: Kind; label: string; icon: Glyph }[] = [
  { value: 'all', label: 'Semua transaksi', icon: List },
  { value: 'out', label: 'Pengeluaran', icon: ArrowUpRight },
  { value: 'in', label: 'Pemasukan', icon: ArrowDownLeft },
  { value: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
  { value: 'debt', label: 'Hutang & piutang', icon: Handshake },
  { value: 'journal', label: 'Jurnal umum', icon: NotebookPen },
];

const SORT_LABELS: { value: SortMode; label: string }[] = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'oldest', label: 'Terlama' },
  { value: 'amount_desc', label: 'Nominal terbesar' },
  { value: 'amount_asc', label: 'Nominal terkecil' },
];

const PAGE = 120;

function dayGroupLabel(iso: string, today: string): string {
  if (iso === today) return `Hari ini · ${formatDate(iso, 'long')}`;
  if (iso === addDays(today, -1)) return `Kemarin · ${formatDate(iso, 'long')}`;
  const dt = parseISO(iso);
  return `${DAYS[dt.getDay()]}, ${formatDate(iso, 'long')}`;
}

export default function Transactions() {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const walletOpts = useWalletOptions(true);
  const expCats = useCategoryOptions('expense');
  const revCats = useCategoryOptions('revenue');

  const periodForParams = (p: URLSearchParams): PeriodValue => {
    const m = p.get('bulan');
    if (m) return { preset: 'month', from: m + '-01', to: endOfMonth(m + '-01') };
    return resolvePreset(p.get('kategori') || p.get('akun') || p.get('jenis') || p.get('tipe') ? 'all' : 'this_month', b.fyStartMonth, today);
  };

  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [kind, setKind] = useState<Kind>(() => parseTxKindParam(params.get('tipe')) ?? 'all');
  const [sort, setSort] = useState<SortMode>('newest');
  const [period, setPeriod] = useState<PeriodValue>(() => periodForParams(params));
  const [account, setAccount] = useState(params.get('akun') ?? '');
  const [category, setCategory] = useState(params.get('kategori') ?? '');
  const [debtPayFilter, setDebtPayFilter] = useState(params.get('jenis') === 'debt_payment');
  const [parentFilter, setParentFilter] = useState(params.get('induk') ?? '');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const anchorIdx = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const ctx = useContextMenu();

  useEffect(() => {
    const akun = params.get('akun') ?? '';
    const transient = ['kategori', 'jenis', 'induk', 'bulan', 'tipe'] as const;
    const hasTransient = transient.some((k) => params.get(k) !== null);
    if (hasTransient || akun !== account) {
      setQ('');
      setKind(parseTxKindParam(params.get('tipe')) ?? 'all');
      setAccount(akun);
      setCategory(params.get('kategori') ?? '');
      setDebtPayFilter(params.get('jenis') === 'debt_payment');
      setParentFilter(params.get('induk') ?? '');
      setPeriod(periodForParams(params));
    }
    if (hasTransient)
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          for (const k of transient) n.delete(k);
          return n;
        },
        { replace: true },
      );
  }, [params]);

  useEffect(() => {
    if ((params.get('akun') ?? '') === account) return;
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (account) n.set('akun', account);
        else n.delete('akun');
        return n;
      },
      { replace: true },
    );
  }, [account]);

  const txById = b.txById;

  const baseFiltered = useMemo(() => {
    const n = normalize(q.trim());
    const digits = q.replace(/[^\d]/g, '');
    return b.data.transactions.filter((t) => {
      if (t.date < period.from || t.date > period.to) return false;
      if (debtPayFilter && !matchesDebtPaymentBudget(b, t, parentFilter || undefined)) return false;
      if (account && t.accountId !== account && t.toAccountId !== account && !t.lines?.some((l) => l.accountId === account)) return false;
      if (category) {
        const hit =
          t.categoryId === category ||
          (t.type === 'payable_pay' && (t.interest || 0) > 0 && category === SYS.interestExpense) ||
          (t.type === 'transfer' && (t.fee || 0) > 0 && category === SYS.bankFee) ||
          !!t.lines?.some((l) => l.accountId === category);
        if (!hit) return false;
      }
      if (n) {
        const cat = b.acc.get(t.categoryId ?? '')?.name ?? '';
        const acc = b.acc.get(t.accountId ?? '')?.name ?? '';
        const to = b.acc.get(t.toAccountId ?? '')?.name ?? '';
        const hay = normalize(`${t.description} ${cat} ${acc} ${to} ${t.ref} ${t.contact ?? ''} ${t.note ?? ''}`);
        const amtHit = digits.length >= 3 && String(Math.round(t.amount)).includes(digits);
        if (!hay.includes(n) && !amtHit) return false;
      }
      return true;
    });
  }, [b, q, period, account, category, debtPayFilter, parentFilter]);

  const kindCounts = useMemo<Record<Kind, number>>(() => {
    const counts: Record<Kind, number> = { all: baseFiltered.length, out: 0, in: 0, transfer: 0, debt: 0, journal: 0 };
    for (const t of baseFiltered) {
      if (KIND_TYPES.out?.includes(t.type)) counts.out++;
      if (KIND_TYPES.in?.includes(t.type)) counts.in++;
      if (KIND_TYPES.transfer?.includes(t.type)) counts.transfer++;
      if (KIND_TYPES.debt?.includes(t.type)) counts.debt++;
      if (KIND_TYPES.journal?.includes(t.type)) counts.journal++;
    }
    return counts;
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    const types = KIND_TYPES[kind];
    const list = types ? baseFiltered.filter((t) => types.includes(t.type)) : [...baseFiltered];
    return list.sort((x, y) => {
      if (sort === 'oldest') {
        return x.date > y.date ? 1 : x.date < y.date ? -1 : (x.time ?? '').localeCompare(y.time ?? '') || x.createdAt - y.createdAt;
      }
      if (sort === 'amount_desc') return y.amount - x.amount || (x.date < y.date ? 1 : -1);
      if (sort === 'amount_asc') return x.amount - y.amount || (x.date < y.date ? 1 : -1);
      return x.date < y.date ? 1 : x.date > y.date ? -1 : (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt;
    });
  }, [baseFiltered, kind, sort]);

  useEffect(() => {
    setLimit(PAGE);
    setSelected(new Set());
    anchorIdx.current = null;
  }, [q, kind, sort, period, account, category, debtPayFilter, parentFilter]);

  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (txById.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [txById]);

  const visible = filtered.slice(0, limit);

  const summary = useMemo(() => {
    let inc = 0;
    let exp = 0;
    const byCat = new Map<string, { name: string; color: string; total: number }>();
    for (const t of filtered) {
      const f = txFlow(t, b.acc);
      inc += f.inc;
      exp += f.exp;
      if (f.exp > 0 && t.categoryId) {
        const c = b.acc.get(t.categoryId);
        if (c) {
          const cur = byCat.get(c.id) ?? { name: c.name, color: c.color, total: 0 };
          cur.total = round2(cur.total + f.exp);
          byCat.set(c.id, cur);
        }
      }
    }
    const topCats = [...byCat.values()].sort((a, c) => c.total - a.total).slice(0, 5);
    return { inc: round2(inc), exp: round2(exp), net: round2(inc - exp), topCats };
  }, [filtered, b.acc]);

  const isDateSort = sort === 'newest' || sort === 'oldest';
  const groups = useMemo(() => {
    if (!isDateSort) return [{ date: '', items: visible, net: summary.net }];
    const out: { date: string; items: Transaction[]; net: number }[] = [];
    for (const t of visible) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) out.push((g = { date: t.date, items: [], net: 0 }));
      g.items.push(t);
      g.net = round2(g.net + cashDelta(t));
    }
    return out;
  }, [visible, isDateSort, summary.net]);

  const kindChoices = KIND_LABELS;

  const kindMenuItems = useMemo<MenuItem[]>(() => {
    const out: MenuItem[] = [];
    for (const k of kindChoices) {
      out.push({
        label: k.label,
        icon: k.icon,
        role: 'radio',
        checked: kind === k.value,
        hint: kindCounts[k.value].toLocaleString('id-ID'),
        onSelect: () => setKind(k.value),
      });
      if (k.value === 'all' && kindChoices.length > 1) out.push({ separator: true });
    }
    return out;
  }, [kindChoices, kind, kindCounts]);

  const popoverFilterCount = (account ? 1 : 0) + (category ? 1 : 0) + (debtPayFilter ? 1 : 0);
  const hasFilter = popoverFilterCount > 0 || kind !== 'all' || period.preset !== 'this_month' || !!q;

  const clearFilters = () => {
    setQ('');
    setSearchOpen(false);
    setKind('all');
    setAccount('');
    setCategory('');
    setDebtPayFilter(false);
    setParentFilter('');
    setPeriod(resolvePreset('this_month', b.fyStartMonth, today));
  };

  const toggle = useCallback(
    (id: string, e?: React.MouseEvent) => {
      const idx = visible.findIndex((t) => t.id === id);
      if (idx < 0) return;
      setSelected((prev) => {
        const next = new Set(prev);
        if (e?.shiftKey && anchorIdx.current !== null && anchorIdx.current >= 0 && anchorIdx.current < visible.length) {
          const [a, c] = [Math.min(anchorIdx.current, idx), Math.max(anchorIdx.current, idx)];
          for (let i = a; i <= c; i++) {
            const row = visible[i];
            if (row) next.add(row.id);
          }
        } else if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      anchorIdx.current = idx;
    },
    [visible],
  );

  const removeIds = async (ids: string[]) => {
    if (!ids.length) return;
    const kids = childCount(ids);
    const ok = await confirmDelete({
      title: ids.length > 1 ? `Hapus ${ids.length} transaksi?` : 'Hapus transaksi ini?',
      message: kids
        ? `Termasuk ${kids} pembayaran hutang/piutang terkait. Tindakan ini dapat diurungkan.`
        : 'Jurnal terkait ikut dihapus dari buku besar. Tindakan ini dapat diurungkan.',
      run: () => deleteTransactions(ids),
      notice: ids.length > 1 ? `${ids.length} transaksi dihapus` : 'Transaksi dihapus',
    });
    if (ok) {
      setSelected(new Set());
      setSelectMode(false);
    }
  };

  const duplicate = (t: Transaction, date?: string) => {
    if (!canDuplicateTransaction(t)) return;
    const r = duplicateTransaction(t.id, date ?? t.date);
    if (r?.historyId) notify(`Diduplikat sebagai ${r.tx.ref}`, r.historyId);
  };

  const menuFor = (t: Transaction) => [
    { label: 'Ubah', icon: Pencil, kbd: '↵', onSelect: () => editTx(t) },
    ...(canDuplicateTransaction(t)
      ? [
          { label: 'Duplikat', icon: Copy, kbd: 'D', onSelect: () => duplicate(t) },
          { label: 'Duplikat ke hari ini', icon: CalendarPlus, onSelect: () => duplicate(t, today) },
        ]
      : []),
    { label: 'Lihat di jurnal', icon: NotebookPen, onSelect: () => navigate(`/jurnal?cari=${encodeURIComponent(t.ref)}`) },
    { separator: true },
    {
      label: selected.size > 1 && selected.has(t.id) ? `Hapus ${selected.size} transaksi` : 'Hapus',
      icon: Trash2,
      kbd: '⌫',
      danger: true,
      onSelect: () => removeIds(selected.size > 1 && selected.has(t.id) ? [...selected] : [t.id]),
    },
  ];

  const openSearch = () => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e) || layerCount() > 0) return;
      if (isTypingTarget(e.target)) {
        if (e.key === 'Escape' && e.target === searchRef.current) {
          searchRef.current?.blur();
          if (!q) setSearchOpen(false);
        } else if (e.key === 'ArrowDown' && e.target === searchRef.current && visible.length) {
          e.preventDefault();
          searchRef.current?.blur();
          setFocusId(visible[0].id);
        }
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === '/' || (mod && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        openSearch();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectMode(true);
        setSelected(new Set(visible.map((t) => t.id)));
        return;
      }
      if (e.key === 'Escape' && (selected.size || selectMode)) {
        setSelected(new Set());
        setSelectMode(false);
        return;
      }
      const idx = focusId ? visible.findIndex((t) => t.id === focusId) : -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
        e.preventDefault();
        const down = e.key === 'ArrowDown' || e.key === 'j';
        const n = Math.max(0, Math.min(visible.length - 1, idx + (down ? 1 : -1)));
        const t = visible[n];
        if (!t) return;
        setFocusId(t.id);
        if (e.shiftKey) {
          setSelectMode(true);
          setSelected((s) => new Set(s).add(t.id));
        }
        return;
      }
      const cur = visible[idx];
      if (!cur) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        editTx(cur);
      } else if (e.key === ' ') {
        e.preventDefault();
        setSelectMode(true);
        toggle(cur.id);
      } else if (e.key.toLowerCase() === 'd' && !mod) {
        e.preventDefault();
        duplicate(cur);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        removeIds(selected.size ? [...selected] : [cur.id]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, focusId, selected, selectMode, q, editTx, toggle]);

  const selTotal = useMemo(() => [...selected].reduce((s, id) => s + (txById.get(id)?.amount ?? 0), 0), [selected, txById]);
  const allSel = visible.length > 0 && visible.every((t) => selected.has(t.id));
  const someSel = selected.size > 0 && !allSel;
  const inSelect = selectMode || selected.size > 0;

  const catOptions = useMemo(() => [{ value: '', label: 'Semua kategori' }, ...expCats, ...revCats], [expCats, revCats]);
  const accOptions = useMemo(() => [{ value: '', label: 'Semua akun' }, ...walletOpts.map((w) => ({ ...w, sub: undefined }))], [walletOpts]);

  const activeKindLabel = kindChoices.find((k) => k.value === kind)?.label ?? 'Semua transaksi';
  const activeSortLabel = SORT_LABELS.find((s) => s.value === sort)?.label ?? 'Terbaru';
  const selectedAccountName = account ? b.acc.get(account)?.name : undefined;
  const selectedCategoryName = category ? b.acc.get(category)?.name : undefined;

  return (
    <div className={`tx-page${inSelect ? ' is-selecting' : ''}`}>
      <header className="tx-header">
        <h1 className="page-title">Transaksi</h1>

        <div className="tx-header-tools">
          {searchOpen || q ? (
            <div className="tx-search-box">
              <Search className="tx-search-ico" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                className="tx-search-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onBlur={() => {
                  if (!q) setSearchOpen(false);
                }}
                placeholder="Cari transaksi…"
                aria-label="Cari transaksi"
              />
              <button
                type="button"
                className="tx-search-clear"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQ('');
                  setSearchOpen(false);
                }}
                aria-label="Tutup pencarian"
              >
                <X aria-hidden />
              </button>
            </div>
          ) : (
            <Button size="sm" icon={Search} onClick={openSearch}>
              Cari
            </Button>
          )}

          <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />

          <Button
            ref={filterBtnRef}
            size="sm"
            icon={ListFilter}
            className={popoverFilterCount > 0 || filterOpen ? 'is-filter-on' : undefined}
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
          >
            Filter
            {popoverFilterCount > 0 && <span className="tx-filter-badge">{popoverFilterCount}</span>}
          </Button>

          <span className="tx-vsep" aria-hidden />

          <Button size="sm" icon={CalendarDays} onClick={() => navigate('/transaksi?tampil=kalender')}>
            Kalender
          </Button>

          <Button size="sm" variant="primary" icon={Plus} onClick={() => openTx()}>
            Tambah transaksi
          </Button>

          <Tooltip label={summaryOpen ? 'Sembunyikan ringkasan' : 'Tampilkan ringkasan'}>
            <button
              type="button"
              className={`tx-panel-btn${summaryOpen ? ' on' : ''}`}
              aria-pressed={summaryOpen}
              aria-label="Tampilkan ringkasan transaksi"
              onClick={() => setSummaryOpen((v) => !v)}
            >
              <PanelLeft aria-hidden />
            </button>
          </Tooltip>
        </div>
      </header>

      <Popover open={filterOpen} onClose={() => setFilterOpen(false)} anchor={filterBtnRef} placement="bottom-end" width={336} ariaLabel="Filter transaksi">
        <div className="tx-filter-pop">
          <div className="tx-fp-head">
            <strong>Filter transaksi</strong>
            {hasFilter && (
              <Button size="sm" variant="ghost" icon={FilterX} onClick={clearFilters}>
                Atur ulang
              </Button>
            )}
          </div>
          <div className="tx-fp-field">
            <span className="tx-fp-lbl">Akun</span>
            <Select compact value={account} onChange={setAccount} options={accOptions} placeholder="Semua akun" width={300} />
          </div>
          <div className="tx-fp-field">
            <span className="tx-fp-lbl">Kategori</span>
            <Select compact value={category} onChange={setCategory} options={catOptions} placeholder="Semua kategori" searchable width={300} />
          </div>
        </div>
      </Popover>

      <div className={`tx-layout${summaryOpen ? ' has-summary' : ''}`}>
        <section className="card mn-card tx-main-card" aria-label="Daftar transaksi">
          <div className="tx-card-bar">
            <div className="tx-card-bar-left">
              {inSelect && visible.length > 0 && (
                <Checkbox
                  checked={allSel}
                  mixed={someSel}
                  onChange={() => setSelected(allSel ? new Set() : new Set(visible.map((t) => t.id)))}
                  label="Pilih semua"
                />
              )}

              <CardDropdown
                placement="bottom-start"
                minWidth={218}
                active={kind !== 'all'}
                label={activeKindLabel}
                ariaLabel="Jenis transaksi"
                items={kindMenuItems}
              />

              {selectedAccountName && (
                <button type="button" className="tx-active-chip" onClick={() => setAccount('')}>
                  <span>{selectedAccountName}</span>
                  <X aria-hidden />
                </button>
              )}
              {selectedCategoryName && (
                <button type="button" className="tx-active-chip" onClick={() => setCategory('')}>
                  <span>{selectedCategoryName}</span>
                  <X aria-hidden />
                </button>
              )}
              {debtPayFilter && (
                <button
                  type="button"
                  className="tx-active-chip"
                  onClick={() => {
                    setDebtPayFilter(false);
                    setParentFilter('');
                  }}
                >
                  <span>{parentFilter ? `Hutang: ${txById.get(parentFilter)?.contact || 'Hutang'}` : 'Pembayaran hutang'}</span>
                  <X aria-hidden />
                </button>
              )}
              {hasFilter && (
                <button type="button" className="tx-reset-link" onClick={clearFilters}>
                  Atur ulang
                </button>
              )}
            </div>

            <div className="tx-card-bar-right">
              {visible.length > 0 && (
                <button
                  type="button"
                  className={`mn-select-btn tx-multi-btn${inSelect ? ' active' : ''}`}
                  aria-pressed={inSelect}
                  onClick={() => {
                    if (inSelect) {
                      setSelectMode(false);
                      setSelected(new Set());
                    } else {
                      setSelectMode(true);
                    }
                  }}
                >
                  <Check className="tx-multi-ico" aria-hidden />
                  <span>{inSelect ? 'Selesai' : 'Pilih banyak'}</span>
                </button>
              )}

              <span className="tx-vsep" aria-hidden />

              <CardDropdown
                placement="bottom-end"
                minWidth={188}
                active={sort !== 'newest'}
                label={sort === 'newest' ? 'Urutkan' : activeSortLabel}
                ariaLabel="Urutkan transaksi"
                items={SORT_LABELS.map((s) => ({
                  label: s.label,
                  role: 'radio',
                  checked: sort === s.value,
                  onSelect: () => setSort(s.value),
                }))}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={hasFilter ? FilterX : CircleDollarSign}
              title={hasFilter ? 'Tidak ada transaksi yang cocok' : 'Belum ada transaksi'}
              text={
                hasFilter
                  ? 'Ubah kata kunci, periode, atau filter untuk melihat transaksi lainnya.'
                  : 'Catat transaksi pertama agar riwayat keuangan muncul di sini.'
              }
              action={
                hasFilter ? (
                  <Button onClick={clearFilters} icon={FilterX}>
                    Atur ulang filter
                  </Button>
                ) : (
                  <Button variant="primary" icon={Plus} onClick={() => openTx()}>
                    Tambah transaksi
                  </Button>
                )
              }
            />
          ) : (
            <div className="tx-groups">
              {groups.map((g) => (
                <section key={g.date || 'flat'} className="tx-day-group">
                  {g.date && (
                    <header className="tx-day-head">
                      <span>{dayGroupLabel(g.date, today)}</span>
                      {!isZero(g.net) && (
                        <span className={`num money-val tx-day-net${g.net > 0 ? ' pos' : ''}`}>
                          {formatMoney(g.net, { sign: 'always' })}
                        </span>
                      )}
                    </header>
                  )}

                  <div className="tx-day-rows">
                    {g.items.map((t) => {
                      const parent = t.parentId ? txById.get(t.parentId) : undefined;
                      const v = txView(t, b.acc, parent);
                      const cat = t.categoryId ? b.acc.get(t.categoryId) : undefined;
                      const wal = t.accountId ? b.acc.get(t.accountId) : undefined;
                      const toWal = t.toAccountId ? b.acc.get(t.toAccountId) : undefined;
                      const walletMeta = t.type === 'transfer' ? `${wal?.name ?? ''} → ${toWal?.name ?? ''}`.trim() : wal?.name ?? '—';
                      const catLabel = cat?.name ?? v.kind;
                      const catColor = cat?.color ?? v.color;
                      const isSel = selected.has(t.id);
                      const isFocused = focusId === t.id;
                      const prefix = v.sign > 0 ? '+' : '';

                      return (
                        <div
                          key={t.id}
                          className={`tx-trow${isSel ? ' selected' : ''}${isFocused ? ' focused' : ''}`}
                          data-id={t.id}
                          onContextMenu={(e) => {
                            setFocusId(t.id);
                            ctx.open(e, menuFor(t));
                          }}
                        >
                          {inSelect && (
                            <span className="tx-trow-check row-front">
                              <Checkbox checked={isSel} onChange={(_, e) => toggle(t.id, e)} label="Pilih transaksi" />
                            </span>
                          )}

                          <div className="tx-trow-merchant">
                            <IconTile icon={v.icon} color={v.color} size="sm" />
                            <div className="tx-trow-title-wrap">
                              <button
                                type="button"
                                className="stretch-trigger tx-trow-title truncate"
                                data-tx-open={t.id}
                                aria-label={`${v.title}, ${prefix}${formatMoney(v.amount)}, ${formatDate(t.date, 'long')}`}
                                onClick={() => {
                                  setFocusId(t.id);
                                  editTx(t);
                                }}
                                onFocus={() => setFocusId(t.id)}
                              >
                                {v.title}
                              </button>
                              <span className="tx-trow-mobile-sub truncate">
                                {catLabel}
                                {walletMeta && walletMeta !== '—' ? ` · ${walletMeta}` : ''}
                                {!isDateSort ? ` · ${formatDate(t.date)}` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="tx-trow-cat truncate">
                            <svg className="tx-dot-svg" viewBox="0 0 8 8" aria-hidden>
                              <circle cx="4" cy="4" r="4" fill={catColor} />
                            </svg>
                            <span className="truncate">{catLabel}</span>
                          </div>

                          <div className="tx-trow-acc truncate">
                            {wal && (
                              <svg className="tx-dot-svg" viewBox="0 0 8 8" aria-hidden>
                                <circle cx="4" cy="4" r="4" fill={wal.color} />
                              </svg>
                            )}
                            <span className="truncate">{walletMeta}</span>
                            <span className="tx-trow-ref">{t.ref}</span>
                          </div>

                          <div className="tx-trow-end">
                            <span className={`tx-trow-amt num money-val${v.sign > 0 ? ' pos' : ''}`}>
                              {prefix}
                              {formatMoney(v.amount)}
                            </span>
                            <ChevronRight className="tx-trow-chev" aria-hidden />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {filtered.length > limit && (
                <div className="tx-load-more">
                  <Button size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                    Tampilkan {Math.min(PAGE, filtered.length - limit)} lagi ({(filtered.length - limit).toLocaleString('id-ID')} tersisa)
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        {summaryOpen && (
          <aside className="card mn-card tx-summary-card" aria-label="Ringkasan transaksi">
            <div className="mn-head">
              <h2 className="card-title">Ringkasan</h2>
              <span className="mn-head-sub">{filtered.length.toLocaleString('id-ID')} catatan</span>
            </div>
            <div className="mn-body tx-sum-body">
              <div className="tx-sum-row">
                <span>Pemasukan</span>
                <strong className="num money-val pos">+{formatMoney(summary.inc)}</strong>
              </div>
              <div className="tx-sum-row">
                <span>Pengeluaran</span>
                <strong className="num money-val">{formatMoney(summary.exp)}</strong>
              </div>
              <div className="tx-sum-sep" />
              <div className="tx-sum-row is-total">
                <span>Arus kas bersih</span>
                <strong className={`num money-val${summary.net > 0 ? ' pos' : summary.net < 0 ? ' neg' : ''}`}>
                  {formatMoney(summary.net, { sign: 'always' })}
                </strong>
              </div>

              {summary.topCats.length > 0 && (
                <>
                  <div className="tx-sum-sep" />
                  <div className="tx-sum-kicker">Pengeluaran teratas</div>
                  <div className="tx-sum-cats">
                    {summary.topCats.map((c) => (
                      <div key={c.name} className="tx-sum-row">
                        <span className="tx-sum-cat-lbl">
                          <svg className="tx-dot-svg" viewBox="0 0 8 8" aria-hidden>
                            <circle cx="4" cy="4" r="4" fill={c.color} />
                          </svg>
                          <span className="truncate">{c.name}</span>
                        </span>
                        <span className="num money-val">{formatMoney(c.total)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {ctx.node}

      {createPortal(
        <AnimatePresence>
          {selected.size > 0 && (
            <motion.div
              className="bulk-bar"
              initial={{ opacity: 0, transform: tf('translate(-50%, 24px)', 'translate(-50%, 0px)') }}
              animate={{ opacity: 1, transform: 'translate(-50%, 0px)', transition: { type: 'spring', stiffness: 420, damping: 32 } }}
              exit={{ opacity: 0, transform: tf('translate(-50%, 16px)', 'translate(-50%, 0px)') }}
            >
              <span className="bb-count">{selected.size} dipilih</span>
              <span className="bb-total num money-val">{formatMoney(selTotal)}</span>
              <span className="tb-sep" />
              <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={() => removeIds([...selected])}>
                Hapus
              </Button>
              <button
                type="button"
                className="tb-btn"
                onClick={() => {
                  setSelected(new Set());
                  setSelectMode(false);
                }}
                aria-label="Batalkan pilihan"
                title="Batalkan (Esc)"
              >
                <X />
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
