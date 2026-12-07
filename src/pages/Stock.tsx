import { useMemo, useState } from 'react';
import {
  Plus,
  Package,
  Ellipsis,
  Pencil,
  Trash2,
  Download,
  Upload,
  Scale,
  ArrowLeftRight,
  Building2,
  NotebookPen,
  Search,
} from '../lib/glyphs';
import {
  deletePurchaseOrder,
  deleteStockItem,
  deleteStockLocation,
  deleteStockMove,
  updatePurchaseOrder,
  useData,
} from '../store/data';
import { confirm, toast } from '../store/ui';
import { notify } from '../store/history';
import { DEFAULT_LOCATION_ID, computeStock, inventoryValue, itemQty, lowStockItems, stockHealth, stockMarginPct } from '../accounting/stock';
import type { PurchaseOrder, StockItem, StockMoveType } from '../accounting/types';
import { formatDate, formatMoney } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, Button, EmptyState, IconTile, Money, TextInput, TableWrap } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { StockCategoryModal } from '../components/forms/StockCategoryModal';
import { StockMoveModal } from '../components/forms/StockMoveModal';
import { ItemDetailSheet, StockItemModal, StockLocationModal } from '../components/forms/StockItemModals';
import { StockPoModal, StockReceiveModal } from '../components/forms/StockPoModals';
import '../styles/pages/stock.css';

type Tab = 'items' | 'moves' | 'locations' | 'orders';

const PO_STATUS: Record<PurchaseOrder['status'], { label: string; tone?: 'pos' | 'warn' | 'neg' }> = {
  draft: { label: 'Draf' },
  ordered: { label: 'Dipesan', tone: 'warn' },
  partial: { label: 'Sebagian', tone: 'warn' },
  received: { label: 'Diterima', tone: 'pos' },
  cancelled: { label: 'Dibatalkan' },
};

export default function Stock() {
  const data = useData((s) => s.data);
  const [tab, setTab] = useState<Tab>('items');
  const [itemModal, setItemModal] = useState<{ editing?: StockItem } | null>(null);
  const [detail, setDetail] = useState<StockItem | null>(null);
  const [moveModal, setMoveModal] = useState<{ type: StockMoveType; itemId?: string } | null>(null);
  const [catModal, setCatModal] = useState(false);
  const [locModal, setLocModal] = useState(false);
  const [poModal, setPoModal] = useState(false);
  const [receivePo, setReceivePo] = useState<PurchaseOrder | null>(null);
  const [scan, setScan] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [filterLow, setFilterLow] = useState(false);

  const snap = useMemo(() => computeStock(data.stockMoves), [data.stockMoves]);
  const low = useMemo(() => lowStockItems(data.stockItems, snap), [data.stockItems, snap]);
  const value = inventoryValue(snap);
  const cats = useMemo(() => data.stockCategories ?? [], [data.stockCategories]);
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const itemById = useMemo(() => new Map(data.stockItems.map((it) => [it.id, it])), [data.stockItems]);
  const activeItems = useMemo(() => data.stockItems.filter((it) => !it.archived), [data.stockItems]);
  const sortedMoves = useMemo(
    () => [...data.stockMoves].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt)),
    [data.stockMoves],
  );

  const matchedScan = useMemo(() => {
    const q = scan.trim().toLowerCase();
    if (!q) return null;
    return (
      activeItems.find(
        (it) => it.sku.toLowerCase() === q || it.barcode?.toLowerCase() === q || it.name.toLowerCase() === q,
      ) ?? null
    );
  }, [scan, activeItems]);

  const filteredItems = useMemo(() => {
    let list = activeItems;
    if (catFilter === 'none') list = list.filter((it) => !it.categoryId);
    else if (catFilter !== 'all') list = list.filter((it) => it.categoryId === catFilter);
    if (filterLow) {
      const lowIds = new Set(low.map((x) => x.id));
      list = list.filter((it) => lowIds.has(it.id) || stockHealth(snap.byItem.get(it.id)?.qty ?? 0, it.minQty) !== 'ok');
    }
    const q = scan.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          it.sku.toLowerCase().includes(q) ||
          (it.barcode ?? '').toLowerCase().includes(q) ||
          (it.brand ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [activeItems, catFilter, filterLow, low, scan, snap]);

  const removeItem = async (it: StockItem) => {
    const ok = await confirm({
      title: `Hapus ${it.name}?`,
      message: 'Semua mutasi dan batch barang ini ikut dihapus.',
      confirmLabel: 'Hapus',
      tone: 'danger',
    });
    if (!ok) return;
    const hid = deleteStockItem(it.id);
    if (hid) notify(`${it.name} dihapus`, hid, { tone: 'danger' });
    setDetail(null);
  };

  const openMove = (type: StockMoveType, itemId?: string) => {
    setDetail(null);
    setMoveModal({ type, itemId });
  };

  return (
    <div className="stock-page">
      <PageHeader
        title="Persediaan"
        subtitle="Stok barang dengan jurnal perpetual (rata-rata tertimbang)"
        secondaryActions={[
          { label: 'Masuk stok', icon: Download, onSelect: () => openMove('in') },
          { label: 'Keluar stok', icon: Upload, onSelect: () => openMove('out') },
          { label: 'Opname', icon: Scale, onSelect: () => openMove('adjust') },
          { label: 'Transfer lokasi', icon: ArrowLeftRight, onSelect: () => openMove('transfer') },
        ]}
        primaryAction={{ label: 'Tambah barang', icon: Plus, onSelect: () => setItemModal({}) }}
      />

      <div className="sum-strip big">
        <div>
          <span>Nilai persediaan</span>
          <Money value={value} />
        </div>
        <div>
          <span>SKU aktif</span>
          <strong className="num money-val">{activeItems.length}</strong>
        </div>
        <div
          role="button"
          tabIndex={0}
          className={filterLow ? 'stock-kpi-on' : undefined}
          aria-pressed={filterLow}
          onClick={() => {
            setTab('items');
            setFilterLow((v) => !v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setTab('items');
              setFilterLow((v) => !v);
            }
          }}
        >
          <span>Stok rendah</span>
          <strong className={`num money-val ${low.length ? 'neg' : ''}`}>{low.length}</strong>
        </div>
        <div>
          <span>Mutasi</span>
          <strong className="num money-val">{data.stockMoves.length}</strong>
        </div>
      </div>

      <PageTabs
        value={tab}
        onChange={setTab}
        ariaLabel="Bagian persediaan"
        tabs={[
          { value: 'items', label: 'Barang', count: low.length || undefined },
          { value: 'moves', label: 'Mutasi' },
          { value: 'locations', label: 'Lokasi' },
          { value: 'orders', label: 'Pesanan' },
        ]}
      />

      {tab === 'items' && (
        <div className="card">
          {activeItems.length > 0 && (
            <div className="list-toolbar">
              <div className="lt-row">
                <div className="fb-search grow">
                  <TextInput
                    value={scan}
                    onChange={setScan}
                    icon={Search}
                    placeholder="Cari nama, SKU, atau barcode…"
                    clearable
                    sunken
                    aria-label="Cari barang"
                  />
                </div>
                {matchedScan && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      openMove('out', matchedScan.id);
                      setScan('');
                    }}
                  >
                    Keluar
                  </Button>
                )}
              </div>
              <div className="lt-row stock-cat-chips" role="toolbar" aria-label="Filter kategori">
                <button type="button" className={`chip${catFilter === 'all' ? ' on' : ''}`} onClick={() => setCatFilter('all')}>
                  Semua
                </button>
                <button type="button" className={`chip${catFilter === 'none' ? ' on' : ''}`} onClick={() => setCatFilter('none')}>
                  Tanpa kategori
                </button>
                {cats.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip${catFilter === c.id ? ' on' : ''}`}
                    onClick={() => setCatFilter(c.id)}
                    style={{ '--cc': c.color } as React.CSSProperties}
                  >
                    <IconTile icon={c.icon} color={c.color} size="xs" round />
                    {c.name}
                  </button>
                ))}
                {filterLow && (
                  <button type="button" className="chip on" onClick={() => setFilterLow(false)}>
                    Stok rendah ×
                  </button>
                )}
                <button type="button" className="chip" onClick={() => setCatModal(true)}>
                  <Plus /> Kategori
                </button>
              </div>
            </div>
          )}
          {activeItems.length === 0 ? (
            <EmptyState
              icon={Package}
              title="Belum ada barang"
              text="Tambah barang dengan kategori dan harga, lalu catat masuk stok."
              action={
                <Button variant="primary" icon={Plus} onClick={() => setItemModal({})}>
                  Tambah barang
                </Button>
              }
            />
          ) : filteredItems.length === 0 ? (
            <EmptyState icon={Search} title="Tidak ada hasil" text="Ubah filter atau kata pencarian." />
          ) : (
            <TableWrap label="Daftar barang">
              <table className="table table-responsive-cards">
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>SKU</th>
                    <th className="r">Qty</th>
                    <th className="r">Nilai</th>
                    <th>Status</th>
                    <th className="col-menu" />
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((it) => {
                    const st = snap.byItem.get(it.id);
                    const qty = st?.qty ?? 0;
                    const val = st?.value ?? 0;
                    const h = stockHealth(qty, it.minQty);
                    const cat = it.categoryId ? catMap.get(it.categoryId) : undefined;
                    const m = stockMarginPct(it.costPrice, it.sellPrice);
                    return (
                      <tr key={it.id} className="clickable" {...rowAction(() => setDetail(it))}>
                        <td data-label="Barang">
                          <div className="row">
                            <IconTile icon={cat?.icon ?? 'package'} color={cat?.color ?? '#8A6546'} size="sm" />
                            <div className="col min-w-0">
                              <strong className="truncate stock-name">
                                {it.name}
                              </strong>
                              <span className="muted fs-xs">
                                {cat ? `${cat.name} · ` : ''}
                                {it.brand ? `${it.brand} · ` : ''}
                                {it.unit}
                                {m !== null ? ` · margin ${m.toFixed(0)}%` : ''}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td data-label="SKU">
                          <span className="mono">{it.sku || it.barcode || '—'}</span>
                        </td>
                        <td className="r num" data-label="Qty">
                          {qty} {it.unit}
                        </td>
                        <td className="r num money-val" data-label="Nilai">
                          <strong>{formatMoney(val, { symbol: false })}</strong>
                        </td>
                        <td data-label="Status">
                          {h === 'out' ? (
                            <Badge tone="neg" dot>
                              Habis
                            </Badge>
                          ) : h === 'low' ? (
                            <Badge tone="warn" dot>
                              Rendah
                            </Badge>
                          ) : (
                            <Badge tone="pos" dot>
                              Aman
                            </Badge>
                          )}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <Menu
                            items={[
                              { label: 'Masuk stok', icon: Download, onSelect: () => openMove('in', it.id) },
                              { label: 'Keluar stok', icon: Upload, onSelect: () => openMove('out', it.id) },
                              { label: 'Opname', icon: Scale, onSelect: () => openMove('adjust', it.id) },
                              { label: 'Transfer', icon: ArrowLeftRight, onSelect: () => openMove('transfer', it.id) },
                              { separator: true },
                              { label: 'Ubah', icon: Pencil, onSelect: () => setItemModal({ editing: it }) },
                              { label: 'Hapus', icon: Trash2, danger: true, onSelect: () => removeItem(it) },
                            ]}
                            trigger={(p) => (
                              <button type="button" className="tb-btn" ref={p.ref} onClick={p.onClick} aria-expanded={p['aria-expanded']} aria-haspopup={p['aria-haspopup']} aria-label="Menu">
                                <Ellipsis />
                              </button>
                            )}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
        </div>
      )}

      {tab === 'moves' && (
        <div className="card">
          {data.stockMoves.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title="Belum ada mutasi"
              text="Catat masuk, keluar, opname, atau transfer antar lokasi."
              action={
                <Button variant="primary" icon={Download} onClick={() => openMove('in')}>
                  Masuk stok
                </Button>
              }
            />
          ) : (
            <TableWrap label="Mutasi stok">
              <table className="table table-responsive-cards">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Jenis</th>
                    <th>Barang</th>
                    <th className="r">Qty</th>
                    <th className="r">Biaya</th>
                    <th>Bukti</th>
                    <th className="col-menu" />
                  </tr>
                </thead>
                <tbody>
                  {sortedMoves.map((m) => {
                      const it = itemById.get(m.itemId);
                      const label =
                        m.type === 'in' ? 'Masuk' : m.type === 'out' ? 'Keluar' : m.type === 'adjust' ? (m.adjustSign === -1 ? 'Opname −' : 'Opname +') : 'Transfer';
                      return (
                        <tr key={m.id}>
                          <td data-label="Tanggal">{formatDate(m.date)}</td>
                          <td data-label="Jenis">
                            <Badge>{label}</Badge>
                          </td>
                          <td data-label="Barang">{it?.name ?? '—'}</td>
                          <td className="r num" data-label="Qty">
                            {m.qty} {it?.unit ?? ''}
                          </td>
                          <td className="r num money-val" data-label="Biaya">
                            {m.unitCost !== undefined ? formatMoney(m.unitCost, { symbol: false }) : '—'}
                          </td>
                          <td data-label="Bukti">
                            <span className="mono muted">{m.ref}</span>
                          </td>
                          <td>
                            <Menu
                              items={[
                                {
                                  label: 'Hapus',
                                  icon: Trash2,
                                  danger: true,
                                  onSelect: async () => {
                                    const ok = await confirm({ title: `Hapus ${m.ref}?`, message: 'Jurnal terkait ikut hilang.', confirmLabel: 'Hapus', tone: 'danger' });
                                    if (!ok) return;
                                    const hid = deleteStockMove(m.id);
                                    if (hid) notify('Mutasi dihapus', hid, { tone: 'danger' });
                                  },
                                },
                              ]}
                              trigger={(p) => (
                                <button type="button" className="tb-btn" ref={p.ref} onClick={p.onClick} aria-expanded={p['aria-expanded']} aria-haspopup={p['aria-haspopup']} aria-label="Menu">
                                  <Ellipsis />
                                </button>
                              )}
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </TableWrap>
          )}
        </div>
      )}

      {tab === 'locations' && (
        <div className="card">
          {data.stockLocations.filter((l) => !l.archived).length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Belum ada lokasi"
              text="Tambah gudang atau rak penyimpanan."
              action={
                <Button variant="primary" icon={Plus} onClick={() => setLocModal(true)}>
                  Tambah lokasi
                </Button>
              }
            />
          ) : (
            <>
              <div className="card-head stock-card-head">
                <span className="muted">Gudang &amp; lokasi penyimpanan</span>
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setLocModal(true)}>
                  Tambah lokasi
                </Button>
              </div>
              <TableWrap label="Lokasi stok">
                <table className="table table-responsive-cards">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th className="r">SKU dengan stok</th>
                      <th className="col-menu" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.stockLocations
                      .filter((l) => !l.archived)
                      .map((l) => {
                        let n = 0;
                        for (const it of activeItems) if (itemQty(snap, it.id, l.id) > 0.0005) n++;
                        return (
                          <tr key={l.id}>
                            <td data-label="Nama">
                              <div className="row">
                                <IconTile icon={Building2} color="#3B6A96" size="sm" />
                                <strong>{l.name}</strong>
                                {l.id === DEFAULT_LOCATION_ID && <Badge>Utama</Badge>}
                              </div>
                            </td>
                            <td className="r num" data-label="SKU dengan stok">
                              {n}
                            </td>
                            <td>
                              {l.id !== DEFAULT_LOCATION_ID && (
                                <Menu
                                  items={[
                                    {
                                      label: 'Hapus',
                                      icon: Trash2,
                                      danger: true,
                                      onSelect: async () => {
                                        const hid = deleteStockLocation(l.id);
                                        if (!hid) {
                                          toast('Lokasi masih dipakai mutasi/PO', { tone: 'danger' });
                                          return;
                                        }
                                        notify('Lokasi dihapus', hid, { tone: 'danger' });
                                      },
                                    },
                                  ]}
                                  trigger={(p) => (
                                    <button type="button" className="tb-btn" ref={p.ref} onClick={p.onClick} aria-expanded={p['aria-expanded']} aria-haspopup={p['aria-haspopup']} aria-label="Menu">
                                      <Ellipsis />
                                    </button>
                                  )}
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </TableWrap>
            </>
          )}
        </div>
      )}

      {tab === 'orders' && (
        <div className="card">
          {data.purchaseOrders.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title="Belum ada PO"
              text="Buat pesanan multi-baris ke pemasok, lalu terima barang untuk menambah stok."
              action={
                <Button variant="primary" icon={Plus} onClick={() => setPoModal(true)} disabled={!activeItems.length}>
                  Buat PO
                </Button>
              }
            />
          ) : (
            <>
              <div className="card-head stock-card-head">
                <span className="muted">Pesanan pembelian (PO)</span>
                <Button size="sm" variant="primary" icon={Plus} onClick={() => setPoModal(true)} disabled={!activeItems.length}>
                  Buat PO
                </Button>
              </div>
              <TableWrap label="Pesanan pembelian">
                <table className="table table-responsive-cards">
                  <thead>
                    <tr>
                      <th>Bukti</th>
                      <th>Tanggal</th>
                      <th>Pemasok</th>
                      <th>Status</th>
                      <th className="r">Baris</th>
                      <th className="col-menu" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.purchaseOrders.map((p) => {
                      const st = PO_STATUS[p.status];
                      return (
                      <tr key={p.id}>
                        <td data-label="Bukti">
                          <span className="mono">{p.ref}</span>
                        </td>
                        <td data-label="Tanggal">{formatDate(p.date)}</td>
                        <td data-label="Pemasok">{p.supplier || '—'}</td>
                        <td data-label="Status">
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </td>
                        <td className="r num" data-label="Baris">
                          {p.lines.length}
                        </td>
                        <td>
                          <Menu
                            items={[
                              ...(p.status !== 'received' && p.status !== 'cancelled'
                                ? [
                                    { label: 'Terima barang…', icon: Download, onSelect: () => setReceivePo(p) },
                                    ...(p.status === 'draft'
                                      ? [
                                          {
                                            label: 'Tandai dipesan',
                                            icon: NotebookPen,
                                            onSelect: () => {
                                              const hid = updatePurchaseOrder(p.id, { status: 'ordered' });
                                              if (hid) notify('PO dipesan', hid);
                                            },
                                          },
                                        ]
                                      : []),
                                    {
                                      label: 'Batalkan',
                                      icon: Trash2,
                                      danger: true,
                                      onSelect: () => {
                                        const hid = updatePurchaseOrder(p.id, { status: 'cancelled' }, 'Batalkan PO');
                                        if (hid) notify('PO dibatalkan', hid, { tone: 'danger' });
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: 'Hapus',
                                icon: Trash2,
                                danger: true,
                                onSelect: async () => {
                                  const ok = await confirm({ title: `Hapus ${p.ref}?`, confirmLabel: 'Hapus', tone: 'danger' });
                                  if (!ok) return;
                                  const hid = deletePurchaseOrder(p.id);
                                  if (hid) notify('PO dihapus', hid, { tone: 'danger' });
                                },
                              },
                            ]}
                            trigger={(pr) => (
                              <button type="button" className="tb-btn" ref={pr.ref} onClick={pr.onClick} aria-expanded={pr['aria-expanded']} aria-haspopup={pr['aria-haspopup']} aria-label="Menu">
                                <Ellipsis />
                              </button>
                            )}
                          />
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            </>
          )}
        </div>
      )}

      {detail && (
        <ItemDetailSheet
          item={detail}
          snap={snap}
          catName={detail.categoryId ? catMap.get(detail.categoryId)?.name : undefined}
          locations={data.stockLocations.filter((l) => !l.archived)}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setItemModal({ editing: detail });
            setDetail(null);
          }}
          onMove={(t) => openMove(t, detail.id)}
          onDelete={() => removeItem(detail)}
        />
      )}
      {itemModal && (
        <StockItemModal
          editing={itemModal.editing}
          onClose={() => setItemModal(null)}
          onManageCategories={() => setCatModal(true)}
        />
      )}
      {moveModal && (
        <StockMoveModal initialType={moveModal.type} itemId={moveModal.itemId} onClose={() => setMoveModal(null)} />
      )}
      {catModal && <StockCategoryModal onClose={() => setCatModal(false)} />}
      {locModal && <StockLocationModal onClose={() => setLocModal(false)} />}
      {poModal && <StockPoModal onClose={() => setPoModal(false)} />}
      {receivePo && <StockReceiveModal po={receivePo} onClose={() => setReceivePo(null)} />}
    </div>
  );
}
