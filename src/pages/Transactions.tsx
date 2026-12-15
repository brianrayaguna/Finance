import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
  X,
  Inbox,
  FilterX,
  SlidersHorizontal,
  NotebookPen,
  LayoutGrid,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Handshake,
  Receipt,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { usePrefs, useUI } from '../store/ui';
import { canDuplicateTransaction, deleteTransactions, duplicateTransaction, childCount, SYS } from '../store/data';
import { confirmDelete, notify } from '../store/history';
import { matchesDebtPaymentBudget } from '../accounting/budgets';
import type { Account, Transaction, TxType } from '../accounting/types';
import { addDays, formatDate, formatMoney, normalize, endOfMonth, DAYS, parseISO, round2, isZero } from '../lib/format';
import { isImeComposing, isTypingTarget, layerCount } from '../lib/layers';
import { Button, Checkbox, EmptyState, Money } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { Select } from '../components/ui/Select';
import { PeriodPicker, resolvePreset, type PeriodValue } from '../components/ui/PeriodPicker';
import { Popover, useContextMenu } from '../components/ui/Popover';
import { Tooltip } from '../components/ui/Tooltip';
import { cashDelta, txFlow, txView } from '../components/tx/txDisplay';
import { useCategoryOptions, useWalletOptions } from '../components/forms/options';
import '../styles/pages/transactions.css';

type Kind = 'all' | 'in' | 'out' | 'transfer' | 'debt' | 'journal';

const KIND_TYPES: Record<Kind, TxType[] | null> = {
  all: null,
  in: ['income', 'receivable_collect'],
  out: ['expense', 'payable_pay'],
  transfer: ['transfer'],
  debt: ['payable_new', 'payable_pay', 'receivable_new', 'receivable_collect', 'receivable_writeoff'],
  journal: ['journal', 'opening'],
};

const KIND_OPTIONS = [
  { value: 'all' as Kind, label: 'Semua', icon: LayoutGrid, title: 'Semua' },
  { value: 'in' as Kind, label: 'Masuk', icon: ArrowDownLeft, title: 'Pemasukan' },
  { value: 'out' as Kind, label: 'Keluar', icon: ArrowUpRight, title: 'Pengeluaran' },
  { value: 'transfer' as Kind, label: 'Transfer', icon: ArrowLeftRight, title: 'Transfer' },
  { value: 'debt' as Kind, label: 'Hutang', icon: Handshake, title: 'Hutang & piutang' },
  { value: 'journal' as Kind, label: 'Jurnal', icon: NotebookPen, title: 'Jurnal' },
];

const PAGE = 120;

const colorVar = (c?: string): CSSProperties | undefined => (c ? ({ '--c': c } as CSSProperties) : undefined);

function dayGroupLabel(iso: string, today: string): string {
  if (iso === today) return 'Hari ini';
  if (iso === addDays(today, -1)) return 'Kemarin';
  const dt = parseISO(iso);
  return `${DAYS[dt.getDay()]}, ${formatDate(iso, 'long')}`;
}

export default function Transactions() {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const simple = usePrefs((s) => s.mode) === 'simple';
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
    return resolvePreset(p.get('kategori') || p.get('akun') || p.get('jenis') ? 'all' : 'this_month', b.fyStartMonth, today);
  };

  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [period, setPeriod] = useState<PeriodValue>(() => periodForParams(params));
  const [account, setAccount] = useState(params.get('akun') ?? '');
  const [category, setCategory] = useState(params.get('kategori') ?? '');
  const [debtPayFilter, setDebtPayFilter] = useState(params.get('jenis') === 'debt_payment');
  const [parentFilter, setParentFilter] = useState(params.get('induk') ?? '');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const anchorIdx = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const ctx = useContextMenu();

  useEffect(() => {
    const akun = params.get('akun') ?? '';
    const transient = ['kategori', 'jenis', 'induk', 'bulan'] as const;
    const hasTransient = transient.some((k) => params.get(k) !== null);
    if (hasTransient || akun !== account) {
      setQ('');
      setKind('all');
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

  const filtered = useMemo(() => {
    const types = KIND_TYPES[kind];
    const n = normalize(q.trim());
    const digits = q.replace(/[^\d]/g, '');
    return b.data.transactions
      .filter((t) => {
        if (t.date < period.from || t.date > period.to) return false;
        if (debtPayFilter && !matchesDebtPaymentBudget(b, t, parentFilter || undefined)) return false;
        if (types && !types.includes(t.type)) return false;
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
      })
      .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : (y.time ?? '').localeCompare(x.time ?? '') || y.createdAt - x.createdAt));
  }, [b, q, kind, period, account, category, debtPayFilter, parentFilter]);

  useEffect(() => {
    setLimit(PAGE);
    setSelected(new Set());
    anchorIdx.current = null;
  }, [q, kind, period, account, category, debtPayFilter, parentFilter]);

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
    for (const t of filtered) {
      const f = txFlow(t, b.acc);
      inc += f.inc;
      exp += f.exp;
    }
    return { inc: round2(inc), exp: round2(exp), net: round2(inc - exp) };
  }, [filtered, b.acc]);

  const groups = useMemo(() => {
    const out: { date: string; items: Transaction[]; net: number }[] = [];
    for (const t of visible) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) out.push((g = { date: t.date, items: [], net: 0 }));
      g.items.push(t);
      g.net = round2(g.net + cashDelta(t));
    }
    return out;
  }, [visible]);

  const inspected = useMemo(() => {
    if (focusId) {
      const hit = filtered.find((t) => t.id === focusId);
      if (hit) return hit;
    }
    return visible[0] ?? null;
  }, [focusId, filtered, visible]);

  const kindOptions = useMemo(
    () => (simple && kind !== 'journal' ? KIND_OPTIONS.filter((o) => o.value !== 'journal') : KIND_OPTIONS),
    [simple, kind],
  );

  const activeFilterCount =
    (kind !== 'all' ? 1 : 0) +
    (account ? 1 : 0) +
    (category ? 1 : 0) +
    (debtPayFilter ? 1 : 0) +
    (period.preset !== 'this_month' ? 1 : 0);
  const hasFilter = activeFilterCount > 0 || !!q;

  const clearFilters = () => {
    setQ('');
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
      message: kids ? `Termasuk ${kids} pembayaran hutang/piutang terkait. Tindakan ini dapat diurungkan.` : 'Jurnal terkait ikut dihapus dari buku besar. Tindakan ini dapat diurungkan.',
      run: () => deleteTransactions(ids),
      notice: ids.length > 1 ? `${ids.length} transaksi dihapus` : 'Transaksi dihapus',
    });
    if (ok) setSelected(new Set());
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
    { label: selected.size > 1 && selected.has(t.id) ? `Hapus ${selected.size} transaksi` : 'Hapus', icon: Trash2, kbd: '⌫', danger: true, onSelect: () => removeIds(selected.size > 1 && selected.has(t.id) ? [...selected] : [t.id]) },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e) || layerCount() > 0) return;
      if (isTypingTarget(e.target)) {
        if (e.key === 'Escape' && e.target === searchRef.current) searchRef.current?.blur();
        else if (e.key === 'ArrowDown' && e.target === searchRef.current && visible.length) {
          e.preventDefault();
          searchRef.current?.blur();
          setFocusId(visible[0].id);
        }
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === '/' || (mod && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelected(new Set(visible.map((t) => t.id)));
        return;
      }
      if (e.key === 'Escape' && selected.size) {
        setSelected(new Set());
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
        if (e.shiftKey) setSelected((s) => new Set(s).add(t.id));
        return;
      }
      const cur = visible[idx];
      if (!cur) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        editTx(cur);
      } else if (e.key === ' ') {
        e.preventDefault();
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
  }, [visible, focusId, selected, editTx, toggle]);

  const handleRowOpen = useCallback(
    (x: Transaction) => {
      const docked = Boolean(inspectorRef.current && inspectorRef.current.offsetParent !== null);
      if (docked) {
        if (focusId === x.id) editTx(x);
        else setFocusId(x.id);
      } else {
        setFocusId(x.id);
        editTx(x);
      }
    },
    [focusId, editTx],
  );

  const selTotal = useMemo(() => [...selected].reduce((s, id) => s + (txById.get(id)?.amount ?? 0), 0), [selected, txById]);
  const allSel = visible.length > 0 && visible.every((t) => selected.has(t.id));
  const someSel = selected.size > 0 && !allSel;
  const inSelect = selectMode || selected.size > 0;

  const catOptions = useMemo(() => [{ value: '', label: 'Semua kategori' }, ...expCats, ...revCats], [expCats, revCats]);
  const accOptions = useMemo(() => [{ value: '', label: 'Semua dompet' }, ...walletOpts.map((w) => ({ ...w, sub: undefined }))], [walletOpts]);

  return (
    <div className={`cp-shell${inSelect ? ' select-mode' : ''}`} ref={listRef}>
      <h1 className="sr-only">Transaksi</h1>

      <section className="cp-center-pane">
        <header className="cp-pane-bar">
          <div className="cp-pane-left">
            {visible.length > 0 && (
              <span className="tx-all-check">
                <Checkbox checked={allSel} mixed={someSel} onChange={() => setSelected(allSel ? new Set() : new Set(visible.map((t) => t.id)))} label="Pilih semua" />
              </span>
            )}
            <span className="cp-pane-title">Transaksi</span>
            {visible.length > 0 && (
              <button
                type="button"
                className="tx-select-toggle"
                aria-pressed={inSelect}
                onClick={() => {
                  if (inSelect) {
                    setSelectMode(false);
                    setSelected(new Set());
                  } else setSelectMode(true);
                }}
              >
                {inSelect ? 'Selesai' : 'Pilih'}
              </button>
            )}
          </div>

          <div className="cp-pane-right">
            <Tooltip label="Catat transaksi (N)">
              <button type="button" className="cp-icon-btn" onClick={() => openTx()} aria-label="Catat transaksi">
                <Plus aria-hidden />
              </button>
            </Tooltip>
            <Tooltip label="Tampilan kalender">
              <button type="button" className="cp-icon-btn" onClick={() => navigate('/transaksi?tampil=kalender')} aria-label="Kalender transaksi">
                <CalendarDays aria-hidden />
              </button>
            </Tooltip>
            <div className="cp-search-box">
              <Search className="cp-search-ico" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                className="cp-search-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari…"
                aria-label="Cari transaksi"
              />
              {q && (
                <button type="button" className="cp-search-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
                  <X aria-hidden />
                </button>
              )}
            </div>
            <Tooltip label="Filter transaksi">
              <button
                ref={filterBtnRef}
                type="button"
                className={`cp-icon-btn${activeFilterCount > 0 || filterOpen ? ' on' : ''}`}
                onClick={() => setFilterOpen((v) => !v)}
                aria-label="Filter transaksi"
                aria-expanded={filterOpen}
              >
                <SlidersHorizontal aria-hidden />
              </button>
            </Tooltip>
          </div>
        </header>

        <Popover open={filterOpen} onClose={() => setFilterOpen(false)} anchor={filterBtnRef} placement="bottom-end" width={340} ariaLabel="Filter transaksi">
          <div className="tx-filter-pop">
            <div className="tx-fp-head">
              <strong>Filter</strong>
              {hasFilter && (
                <Button size="sm" variant="ghost" icon={FilterX} onClick={clearFilters}>
                  Atur ulang
                </Button>
              )}
            </div>
            <div className="tx-fp-field">
              <span className="tx-fp-lbl">Periode</span>
              <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />
            </div>
            <div className="tx-fp-field">
              <span className="tx-fp-lbl">Jenis</span>
              <Segmented size="sm" value={kind} onChange={setKind} options={kindOptions} />
            </div>
            <div className="tx-fp-field">
              <span className="tx-fp-lbl">Dompet</span>
              <Select compact value={account} onChange={setAccount} options={accOptions} placeholder="Semua dompet" width={300} />
            </div>
            <div className="tx-fp-field">
              <span className="tx-fp-lbl">Kategori</span>
              <Select compact value={category} onChange={setCategory} options={catOptions} placeholder="Semua kategori" searchable width={300} />
            </div>
          </div>
        </Popover>

        <div className="cp-pane-body tx-pane-body">
          {(hasFilter || debtPayFilter) && (
            <div className="tx-filter-bar">
              <span>
                <strong>{filtered.length.toLocaleString('id-ID')}</strong> transaksi
              </span>
              <span className="tx-fb-sep" aria-hidden>·</span>
              <span>
                Keluar <strong><Money value={summary.exp} /></strong>
              </span>
              <span className="tx-fb-sep" aria-hidden>·</span>
              <span>
                Masuk <strong className="pos"><Money value={summary.inc} /></strong>
              </span>
              {debtPayFilter && (
                <button
                  type="button"
                  className="chip active"
                  onClick={() => {
                    setDebtPayFilter(false);
                    setParentFilter('');
                  }}
                >
                  <span>{parentFilter ? `Hutang: ${txById.get(parentFilter)?.contact || 'Hutang'}` : 'Pembayaran hutang'}</span>
                  <X size={12} />
                </button>
              )}
              <button type="button" className="tx-fb-reset" onClick={clearFilters}>
                Atur ulang
              </button>
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState
              icon={hasFilter ? FilterX : Inbox}
              title={hasFilter ? 'Tidak ada transaksi yang cocok' : 'Belum ada transaksi'}
              text={hasFilter ? 'Ubah kata kunci atau filter untuk melihat catatan lain.' : 'Catat transaksi pertama Anda untuk melihat riwayat harian di sini.'}
              action={
                hasFilter ? (
                  <Button onClick={clearFilters} icon={FilterX}>
                    Atur ulang filter
                  </Button>
                ) : (
                  <Button variant="primary" icon={Plus} onClick={() => openTx()}>
                    Catat transaksi
                  </Button>
                )
              }
            />
          ) : (
            <div className="cp-tx-groups">
              {groups.map((g) => (
                <section key={g.date} className="cp-tx-day">
                  <header className="cp-tx-day-head">
                    <span>{dayGroupLabel(g.date, today)}</span>
                    {!isZero(g.net) && (
                      <span className={`num money-val cp-tx-dnet${g.net > 0 ? ' pos' : ''}`}>
                        {formatMoney(g.net, { sign: 'always' })}
                      </span>
                    )}
                  </header>
                  <div className="cp-tx-rows">
                    {g.items.map((t) => {
                      const parent = t.parentId ? txById.get(t.parentId) : undefined;
                      const v = txView(t, b.acc, parent);
                      const cat = t.categoryId ? b.acc.get(t.categoryId) : undefined;
                      const wal = t.accountId ? b.acc.get(t.accountId) : undefined;
                      const toWal = t.toAccountId ? b.acc.get(t.toAccountId) : undefined;
                      const walletMeta = t.type === 'transfer' ? `${wal?.name ?? ''} → ${toWal?.name ?? ''}`.trim() : wal?.name ?? '';
                      const pillLabel = cat?.name ?? v.kind;
                      const pillColor = cat?.color ?? v.color;
                      const isSel = selected.has(t.id);
                      const isFocused = inspected?.id === t.id;
                      const prefix = v.sign > 0 ? '+' : v.sign < 0 ? '−' : '';

                      return (
                        <div
                          key={t.id}
                          className={`cp-tx-row${isSel ? ' selected' : ''}${isFocused ? ' active' : ''}`}
                          data-id={t.id}
                          onContextMenu={(e) => {
                            setFocusId(t.id);
                            ctx.open(e, menuFor(t));
                          }}
                          onMouseDown={() => setFocusId(t.id)}
                        >
                          <span className="cp-tx-check row-front">
                            <Checkbox checked={isSel} onChange={(_, e) => toggle(t.id, e)} label="Pilih transaksi" />
                          </span>
                          <div className="cp-tx-main">
                            <button
                              type="button"
                              className="stretch-trigger cp-tx-title truncate"
                              data-tx-open={t.id}
                              aria-label={`${v.title}, ${prefix}${formatMoney(v.amount)}, ${formatDate(t.date, 'long')}`}
                              onClick={() => handleRowOpen(t)}
                              onFocus={() => setFocusId(t.id)}
                            >
                              {v.title}
                            </button>
                            {walletMeta && <span className="cp-tx-wal truncate">{walletMeta}</span>}
                          </div>
                          <span className="cp-cat-pill cp-tx-pill" style={colorVar(pillColor)}>
                            <span className="cp-cat-dot" aria-hidden />
                            <span className="truncate">{pillLabel}</span>
                          </span>
                          <span className={`cp-tx-amt num money-val${v.sign > 0 ? ' pos' : ''}`}>
                            {prefix}
                            {formatMoney(v.amount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {filtered.length > limit && (
                <div className="load-more">
                  <Button onClick={() => setLimit((l) => l + PAGE)}>
                    Tampilkan {Math.min(PAGE, filtered.length - limit)} lagi ({(filtered.length - limit).toLocaleString('id-ID')} tersisa)
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <aside className="cp-detail-pane" ref={inspectorRef} aria-label="Rincian transaksi">
        <TxInspector
          tx={inspected}
          acc={b.acc}
          parent={inspected?.parentId ? txById.get(inspected.parentId) : undefined}
          simple={simple}
          onEdit={(t) => editTx(t)}
          onDuplicate={(t) => duplicate(t)}
          onDelete={(t) => void removeIds([t.id])}
          onJournal={(t) => navigate(`/jurnal?cari=${encodeURIComponent(t.ref)}`)}
        />
      </aside>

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
              <button type="button" className="tb-btn" onClick={() => setSelected(new Set())} aria-label="Batalkan pilihan" title="Batalkan (esc)">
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

function TxInspector({
  tx,
  acc,
  parent,
  simple,
  onEdit,
  onDuplicate,
  onDelete,
  onJournal,
}: {
  tx: Transaction | null;
  acc: Map<string, Account>;
  parent?: Transaction;
  simple: boolean;
  onEdit: (t: Transaction) => void;
  onDuplicate: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  onJournal: (t: Transaction) => void;
}) {
  if (!tx) {
    return (
      <div className="md-insp-empty">
        <Receipt aria-hidden />
        <span>Pilih transaksi untuk melihat rincian.</span>
      </div>
    );
  }
  const v = txView(tx, acc, parent);
  const cat = tx.categoryId ? acc.get(tx.categoryId) : undefined;
  const wal = tx.accountId ? acc.get(tx.accountId) : undefined;
  const toWal = tx.toAccountId ? acc.get(tx.toAccountId) : undefined;
  const contact = tx.contact || parent?.contact;
  const prefix = v.sign > 0 ? '+' : v.sign < 0 ? '−' : '';
  const canDup = canDuplicateTransaction(tx);

  return (
    <>
      <div className="md-insp-head">
        <span className="md-insp-kind">{v.kind}</span>
        <div className="md-insp-tools">
          <Tooltip label="Ubah">
            <button type="button" className="cp-icon-btn" onClick={() => onEdit(tx)} aria-label="Ubah transaksi">
              <Pencil aria-hidden />
            </button>
          </Tooltip>
          {canDup && (
            <Tooltip label="Duplikat (D)">
              <button type="button" className="cp-icon-btn" onClick={() => onDuplicate(tx)} aria-label="Duplikat">
                <Copy aria-hidden />
              </button>
            </Tooltip>
          )}
          <Tooltip label="Hapus">
            <button type="button" className="cp-icon-btn" onClick={() => onDelete(tx)} aria-label="Hapus transaksi">
              <Trash2 aria-hidden />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="md-insp-hero">
        <span className="md-insp-sub">
          {formatDate(tx.date, 'long')}
          {tx.time ? ` · ${tx.time}` : ''}
        </span>
        <div className="tx-insp-headline">
          <div className="md-insp-title">{v.title}</div>
          <div className={`tx-insp-amt num money-val${v.sign > 0 ? ' pos' : ''}`}>
            {prefix}
            {formatMoney(v.amount)}
          </div>
        </div>
        {wal && (
          <span className="md-insp-meta">
            {tx.type === 'transfer' && toWal ? `${wal.name} → ${toWal.name}` : wal.name}
          </span>
        )}
      </div>

      <div className="md-props">
        <div className="md-prop">
          <span className="md-prop-k">Kategori</span>
          <span className="md-prop-v">
            <span className="cp-cat-pill" style={colorVar(cat?.color ?? v.color)}>
              <span className="cp-cat-dot" aria-hidden />
              {cat?.name ?? v.kind}
            </span>
          </span>
        </div>
        {tx.type === 'transfer' ? (
          <>
            {wal && (
              <div className="md-prop">
                <span className="md-prop-k">Dari</span>
                <span className="md-prop-v">{wal.name}</span>
              </div>
            )}
            {toWal && (
              <div className="md-prop">
                <span className="md-prop-k">Ke</span>
                <span className="md-prop-v">{toWal.name}</span>
              </div>
            )}
          </>
        ) : (
          wal && (
            <div className="md-prop">
              <span className="md-prop-k">Dompet</span>
              <span className="md-prop-v">{wal.name}</span>
            </div>
          )
        )}
        {contact && (
          <div className="md-prop">
            <span className="md-prop-k">Kontak</span>
            <span className="md-prop-v">{contact}</span>
          </div>
        )}
        {tx.dueDate && (
          <div className="md-prop">
            <span className="md-prop-k">Jatuh tempo</span>
            <span className="md-prop-v">{formatDate(tx.dueDate, 'long')}</span>
          </div>
        )}
        {(tx.fee ?? 0) > 0 && (
          <div className="md-prop">
            <span className="md-prop-k">Biaya admin</span>
            <span className="md-prop-v num">
              <Money value={tx.fee ?? 0} />
            </span>
          </div>
        )}
        {(tx.interest ?? 0) > 0 && (
          <div className="md-prop">
            <span className="md-prop-k">Bunga</span>
            <span className="md-prop-v num">
              <Money value={tx.interest ?? 0} />
            </span>
          </div>
        )}
        <div className="md-prop">
          <span className="md-prop-k">No. bukti</span>
          <span className="md-prop-v code">{tx.ref}</span>
        </div>
      </div>

      {tx.note && <div className="md-insp-note">{tx.note}</div>}

      <div className="md-insp-foot">
        <Button size="sm" icon={Pencil} onClick={() => onEdit(tx)}>
          Ubah transaksi
        </Button>
        {!simple && (
          <Button size="sm" variant="ghost" icon={NotebookPen} onClick={() => onJournal(tx)}>
            Jurnal
          </Button>
        )}
      </div>
    </>
  );
}
