import { useMemo, useState, type ReactNode } from 'react';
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
import { toast } from '../store/ui';
import { confirmDelete, notify } from '../store/history';
import { DEFAULT_LOCATION_ID, computeStock, inventoryValue, itemQty, lowStockItems, stockHealth, stockMarginPct } from '../accounting/stock';
import type { PurchaseOrder, StockItem, StockMoveType } from '../accounting/types';
import { formatDate, formatMoney } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, Button, EmptyState, IconTile, TextInput, TableWrap } from '../components/ui/primitives';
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

const HEALTH_BADGE = { out: ['neg', 'Habis'], low: ['warn', 'Rendah'], ok: ['pos', 'Aman'] } as const;
const MOVE_LABEL = { in: 'Masuk', out: 'Keluar', transfer: 'Transfer' } as const;

const menuTrigger: Parameters<typeof Menu>[0]['trigger'] = (p) => (
  <button type="button" className="tb-btn" {...p} aria-label="Menu">
    <Ellipsis />
  </button>
);

function StockTable({ label, cols, children }: { label: string; cols: [string, string?][]; children: ReactNode }) {
  return (
    <TableWrap label={label}>
      <table className="table table-responsive-cards">
        <thead>
          <tr>
            {cols.map(([text, cls], i) => (
              <th key={i} className={cls}>
                {text}
              </th>
            ))}
            <th className="col-menu" />
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </TableWrap>
  );
}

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
  const activeLocations = useMemo(() => data.stockLocations.filter((l) => !l.archived), [data.stockLocations]);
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
    const ok = await confirmDelete({
      title: `Hapus ${it.name}?`,
      message: 'Semua mutasi dan batch barang ini ikut dihapus.',
      run: () => deleteStockItem(it.id),
      notice: `${it.name} dihapus`,
    });
    if (ok) setDetail(null);
  };

  const openMove = (type: StockMoveType, itemId?: string) => {
    setDetail(null);
    setMoveModal({ type, itemId });
  };

  const toggleLowFilter = () => {
    setTab('items');
    setFilterLow((v) => !v);
  };

  return (
    <div className="stock-page pbk-page">
      <PageHeader
        title="Persediaan"
        tabs={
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
        }
        secondaryActions={[
          {
            label: 'Catat mutasi',
            icon: ArrowLeftRight,
            menu: [
              { label: 'Masuk stok', icon: Download, onSelect: () => openMove('in') },
              { label: 'Keluar stok', icon: Upload, onSelect: () => openMove('out') },
              { label: 'Opname stok', icon: Scale, onSelect: () => openMove('adjust') },
              { label: 'Transfer lokasi', icon: ArrowLeftRight, onSelect: () => openMove('transfer') },
            ],
          },
        ]}
        primaryAction={{ label: 'Tambah barang', icon: Plus, onSelect: () => setItemModal({}) }}
      />

      <div className="pbk-kpi-grid" aria-label="Ringkasan persediaan">
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val">{formatMoney(value)}</strong>
          <span className="pbk-kpi-lbl">Nilai persediaan</span>
        </div>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num">{activeItems.length.toLocaleString('id-ID')}</strong>
          <span className="pbk-kpi-lbl">SKU aktif</span>
        </div>
        <button
          type="button"
          className={`card pbk-kpi is-btn${filterLow ? ' is-active' : ''}`}
          aria-pressed={filterLow}
          onClick={toggleLowFilter}
        >
          <strong className={`pbk-kpi-val num${low.length ? ' neg' : ' pos'}`}>{low.length.toLocaleString('id-ID')}</strong>
          <span className="pbk-kpi-lbl">Stok rendah{filterLow ? ' · Aktif' : ''}</span>
        </button>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num">{data.stockMoves.length.toLocaleString('id-ID')}</strong>
          <span className="pbk-kpi-lbl">Total mutasi</span>
        </div>
      </div>

      {tab === 'items' && (
        <div className="card stock-card">
          {activeItems.length > 0 && (
            <>
              <div className="pbk-card-head">
                <div className="pbk-card-lead">
                  <h2 className="pbk-card-title">Katalog barang</h2>
                  <span className="pbk-card-sub">{filteredItems.length.toLocaleString('id-ID')} barang</span>
                </div>
                <div className="pbk-card-controls">
                  <div className="pbk-search">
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
                      Keluar stok
                    </Button>
                  )}
                </div>
              </div>
              <div className="pbk-chip-bar stock-cat-chips" role="toolbar" aria-label="Filter kategori">
                {(['all', 'none'] as const).map((k) => (
                  <button key={k} type="button" className={`chip${catFilter === k ? ' on' : ''}`} onClick={() => setCatFilter(k)}>
                    {k === 'all' ? 'Semua' : 'Tanpa kategori'}
                  </button>
                ))}
                {cats.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip${catFilter === c.id ? ' on' : ''}`}
                    onClick={() => setCatFilter(c.id)}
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
            </>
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
            <StockTable label="Daftar barang" cols={[['Barang'], ['SKU'], ['Qty', 'r'], ['Nilai', 'r'], ['Status']]}>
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
                          <strong className="truncate stock-name">{it.name}</strong>
                          <span className="muted fs-xs">
                            {[cat?.name, it.brand, it.unit, m !== null ? `margin ${m.toFixed(0)}%` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="SKU"><span className="mono">{it.sku || it.barcode || '—'}</span></td>
                    <td className="r num" data-label="Qty">{qty} {it.unit}</td>
                    <td className="r num money-val" data-label="Nilai"><strong>{formatMoney(val, { symbol: false })}</strong></td>
                    <td data-label="Status"><Badge tone={HEALTH_BADGE[h][0]} dot>{HEALTH_BADGE[h][1]}</Badge></td>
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
                        trigger={menuTrigger}
                      />
                    </td>
                  </tr>
                );
              })}
            </StockTable>
          )}
        </div>
      )}

      {tab === 'moves' && (
        <div className="card stock-card">
          {data.stockMoves.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title="Belum ada mutasi"
              text="Catat masuk, keluar, opname, atau transfer antar lokasi."
              action={<Button variant="primary" icon={Download} onClick={() => openMove('in')}>Masuk stok</Button>}
            />
          ) : (
            <>
              <div className="pbk-card-head">
                <div className="pbk-card-lead">
                  <h2 className="pbk-card-title">Riwayat mutasi stok</h2>
                  <span className="pbk-card-sub">{sortedMoves.length.toLocaleString('id-ID')} mutasi</span>
                </div>
              </div>
              <StockTable label="Mutasi stok" cols={[['Tanggal'], ['Jenis'], ['Barang'], ['Qty', 'r'], ['Biaya', 'r'], ['Bukti']]}>
              {sortedMoves.map((m) => {
                const it = itemById.get(m.itemId);
                const label = m.type === 'adjust' ? (m.adjustSign === -1 ? 'Opname −' : 'Opname +') : MOVE_LABEL[m.type];
                return (
                  <tr key={m.id}>
                    <td data-label="Tanggal">{formatDate(m.date)}</td>
                    <td data-label="Jenis"><Badge>{label}</Badge></td>
                    <td data-label="Barang">{it?.name ?? '—'}</td>
                    <td className="r num" data-label="Qty">{m.qty} {it?.unit ?? ''}</td>
                    <td className="r num money-val" data-label="Biaya">{m.unitCost !== undefined ? formatMoney(m.unitCost, { symbol: false }) : '—'}</td>
                    <td data-label="Bukti"><span className="mono muted">{m.ref}</span></td>
                    <td>
                      <Menu
                        items={[
                          {
                            label: 'Hapus',
                            icon: Trash2,
                            danger: true,
                            onSelect: () =>
                              confirmDelete({
                                title: `Hapus ${m.ref}?`,
                                message: 'Jurnal terkait ikut hilang.',
                                run: () => deleteStockMove(m.id),
                                notice: 'Mutasi dihapus',
                              }),
                          },
                        ]}
                        trigger={menuTrigger}
                      />
                    </td>
                  </tr>
                );
              })}
              </StockTable>
            </>
          )}
        </div>
      )}

      {tab === 'locations' && (
        <div className="card stock-card">
          {activeLocations.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Belum ada lokasi"
              text="Tambah gudang atau rak penyimpanan."
              action={<Button variant="primary" icon={Plus} onClick={() => setLocModal(true)}>Tambah lokasi</Button>}
            />
          ) : (
            <>
              <div className="pbk-card-head">
                <div className="pbk-card-lead">
                  <h2 className="pbk-card-title">Gudang &amp; lokasi penyimpanan</h2>
                  <span className="pbk-card-sub">{activeLocations.length} lokasi</span>
                </div>
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setLocModal(true)}>Tambah lokasi</Button>
              </div>
              <StockTable label="Lokasi stok" cols={[['Nama'], ['SKU dengan stok', 'r']]}>
                {activeLocations.map((l) => (
                  <tr key={l.id}>
                    <td data-label="Nama">
                      <div className="row">
                        <IconTile icon={Building2} color="#3B6A96" size="sm" />
                        <strong>{l.name}</strong>
                        {l.id === DEFAULT_LOCATION_ID && <Badge>Utama</Badge>}
                      </div>
                    </td>
                    <td className="r num" data-label="SKU dengan stok">
                      {activeItems.filter((it) => itemQty(snap, it.id, l.id) > 0.0005).length}
                    </td>
                    <td>
                      {l.id !== DEFAULT_LOCATION_ID && (
                        <Menu
                          items={[
                            {
                              label: 'Hapus',
                              icon: Trash2,
                              danger: true,
                              onSelect: () => {
                                const hid = deleteStockLocation(l.id);
                                if (!hid) toast('Lokasi masih dipakai mutasi/PO', { tone: 'danger' });
                                else notify('Lokasi dihapus', hid, { tone: 'danger' });
                              },
                            },
                          ]}
                          trigger={menuTrigger}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </StockTable>
            </>
          )}
        </div>
      )}

      {tab === 'orders' && (
        <div className="card stock-card">
          {data.purchaseOrders.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title="Belum ada PO"
              text="Buat pesanan multi-baris ke pemasok, lalu terima barang untuk menambah stok."
              action={<Button variant="primary" icon={Plus} onClick={() => setPoModal(true)} disabled={!activeItems.length}>Buat PO</Button>}
            />
          ) : (
            <>
              <div className="pbk-card-head">
                <div className="pbk-card-lead">
                  <h2 className="pbk-card-title">Pesanan pembelian (PO)</h2>
                  <span className="pbk-card-sub">{data.purchaseOrders.length} pesanan</span>
                </div>
                <Button size="sm" variant="primary" icon={Plus} onClick={() => setPoModal(true)} disabled={!activeItems.length}>Buat PO</Button>
              </div>
              <StockTable label="Pesanan pembelian" cols={[['Bukti'], ['Tanggal'], ['Pemasok'], ['Status'], ['Baris', 'r']]}>
                {data.purchaseOrders.map((p) => {
                  const st = PO_STATUS[p.status];
                  const setPoStatus = (status: PurchaseOrder['status'], notice: string, label?: string, danger?: boolean) => {
                    const hid = updatePurchaseOrder(p.id, { status }, label);
                    if (hid) notify(notice, hid, danger ? { tone: 'danger' } : undefined);
                  };
                  return (
                    <tr key={p.id}>
                      <td data-label="Bukti"><span className="mono">{p.ref}</span></td>
                      <td data-label="Tanggal">{formatDate(p.date)}</td>
                      <td data-label="Pemasok">{p.supplier || '—'}</td>
                      <td data-label="Status"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="r num" data-label="Baris">{p.lines.length}</td>
                      <td>
                        <Menu
                          items={[
                            ...(p.status !== 'received' && p.status !== 'cancelled'
                              ? [
                                  { label: 'Terima barang…', icon: Download, onSelect: () => setReceivePo(p) },
                                  ...(p.status === 'draft'
                                    ? [{ label: 'Tandai dipesan', icon: NotebookPen, onSelect: () => setPoStatus('ordered', 'PO dipesan') }]
                                    : []),
                                  { label: 'Batalkan', icon: Trash2, danger: true, onSelect: () => setPoStatus('cancelled', 'PO dibatalkan', 'Batalkan PO', true) },
                                ]
                              : []),
                            {
                              label: 'Hapus',
                              icon: Trash2,
                              danger: true,
                              onSelect: () =>
                                confirmDelete({
                                  title: `Hapus ${p.ref}?`,
                                  message: 'Pesanan pembelian ini akan dihapus.',
                                  run: () => deletePurchaseOrder(p.id),
                                  notice: 'PO dihapus',
                                }),
                            },
                          ]}
                          trigger={menuTrigger}
                        />
                      </td>
                    </tr>
                  );
                })}
              </StockTable>
            </>
          )}
        </div>
      )}

      {detail && (
        <ItemDetailSheet
          item={detail}
          snap={snap}
          catName={detail.categoryId ? catMap.get(detail.categoryId)?.name : undefined}
          locations={activeLocations}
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
