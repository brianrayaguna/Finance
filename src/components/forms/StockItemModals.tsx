import { useState } from 'react';
import { ArrowLeftRight, Download, Pencil, Scale, Trash2, Upload } from '../../lib/glyphs';
import { SYS } from '../../accounting/coa';
import { itemQty, stockHealth, stockMarginPct, type StockSnapshot } from '../../accounting/stock';
import type { StockItem, StockMoveType } from '../../accounting/types';
import { addStockItem, addStockLocation, updateStockItem, useData } from '../../store/data';
import { notify } from '../../store/history';
import { formatMoney, round2 } from '../../lib/format';
import { useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import { Badge, Button, Field, Switch, TextArea, TextInput } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { AmountInput } from '../ui/AmountInput';

const UNIT_PRESETS = ['pcs', 'box', 'kg', 'liter', 'pack'] as const;
const UNIT_OTHER = '__other__';

export function ItemDetailSheet({
  item,
  snap,
  catName,
  locations,
  onClose,
  onEdit,
  onMove,
  onDelete,
}: {
  item: StockItem;
  snap: StockSnapshot;
  catName?: string;
  locations: { id: string; name: string }[];
  onClose: () => void;
  onEdit: () => void;
  onMove: (t: StockMoveType) => void;
  onDelete: () => void;
}) {
  const st = snap.byItem.get(item.id);
  const qty = st?.qty ?? 0;
  const m = stockMarginPct(item.costPrice, item.sellPrice);
  const h = stockHealth(qty, item.minQty);
  return (
    <Modal
      open
      title={item.name}
      subtitle={[catName, item.brand, item.unit].filter(Boolean).join(' · ')}
      onClose={onClose}
      size="md"
      headerExtra={
        <div className="row gap-1">
          <Button size="sm" variant="ghost" icon={Pencil} onClick={onEdit}>
            Ubah
          </Button>
          <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={onDelete} aria-label={`Hapus ${item.name}`} />
        </div>
      }
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Tutup</Button>
          <Button variant="primary" icon={Download} onClick={() => onMove('in')}>
            Masuk stok
          </Button>
        </>
      }
    >
      <div className="stock-detail">
        <div className="stock-detail-card">
          <div className="row wrap mb-5">
            {h === 'out' ? (
              <Badge tone="neg" dot>
                Habis
              </Badge>
            ) : h === 'low' ? (
              <Badge tone="warn" dot>
                Stok rendah
              </Badge>
            ) : (
              <Badge tone="pos" dot>
                Aman
              </Badge>
            )}
            {catName && <Badge>{catName}</Badge>}
            {item.brand && <Badge>{item.brand}</Badge>}
          </div>
          <dl className="stock-detail-grid">
            <div>
              <dt>Qty total</dt>
              <dd className="num">
                {qty} {item.unit}
              </dd>
            </div>
            <div>
              <dt>Nilai persediaan</dt>
              <dd className="num money-val">{formatMoney(st?.value ?? 0)}</dd>
            </div>
            <div>
              <dt>Harga beli</dt>
              <dd className="num money-val">{item.costPrice != null ? formatMoney(item.costPrice) : '—'}</dd>
            </div>
            <div>
              <dt>Harga jual</dt>
              <dd className="num money-val">
                {item.sellPrice != null ? formatMoney(item.sellPrice) : '—'}
                {m !== null ? ` (${m.toFixed(0)}%)` : ''}
              </dd>
            </div>
            <div>
              <dt>SKU</dt>
              <dd className="mono">{item.sku || '—'}</dd>
            </div>
            <div>
              <dt>Barcode</dt>
              <dd className="mono">{item.barcode || '—'}</dd>
            </div>
          </dl>
          {item.description && <p className="muted stock-detail-desc">{item.description}</p>}
        </div>

        <div className="stock-detail-sec">
          <div className="label-caps">Stok per lokasi</div>
          <ul className="stock-loc-list">
            {locations.map((l) => {
              const q = itemQty(snap, item.id, l.id);
              if (q <= 0.0005 && locations.length > 3) return null;
              return (
                <li key={l.id}>
                  <span>{l.name}</span>
                  <strong className="num">
                    {q} {item.unit}
                  </strong>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="stock-detail-sec">
          <div className="label-caps">Mutasi cepat</div>
          <div className="stock-quick-actions">
            <Button size="sm" variant="ghost" icon={Upload} onClick={() => onMove('out')}>
              Keluar
            </Button>
            <Button size="sm" variant="ghost" icon={Scale} onClick={() => onMove('adjust')}>
              Opname
            </Button>
            <Button size="sm" variant="ghost" icon={ArrowLeftRight} onClick={() => onMove('transfer')}>
              Transfer
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function StockItemModal({
  editing,
  onClose,
  onManageCategories,
}: {
  editing?: StockItem;
  onClose: () => void;
  onManageCategories: () => void;
}) {
  const data = useData((s) => s.data);
  const cats = data.stockCategories ?? [];
  const [name, setName] = useState(editing?.name ?? '');
  const [sku, setSku] = useState(editing?.sku ?? '');
  const [barcode, setBarcode] = useState(editing?.barcode ?? '');
  const unitInit = editing?.unit && (UNIT_PRESETS as readonly string[]).includes(editing.unit) ? editing.unit : editing?.unit ? UNIT_OTHER : 'pcs';
  const [unitSel, setUnitSel] = useState(unitInit);
  const [unitCustom, setUnitCustom] = useState(unitInit === UNIT_OTHER ? editing?.unit ?? '' : '');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [brand, setBrand] = useState(editing?.brand ?? '');
  const [cost, setCost] = useState<number | null>(editing?.costPrice ?? null);
  const [sell, setSell] = useState<number | null>(editing?.sellPrice ?? null);
  const [minQty, setMinQty] = useState(String(editing?.minQty ?? 0));
  const [reorderQty, setReorderQty] = useState(String(editing?.reorderQty ?? ''));
  const [trackBatch, setTrackBatch] = useState(!!editing?.trackBatch);
  const [description, setDescription] = useState(editing?.description ?? '');
  const [tried, setTried] = useState(false);
  const errs = { name: !name.trim() ? 'Nama wajib' : null };
  const m = stockMarginPct(cost ?? undefined, sell ?? undefined);

  const submit = () => {
    setTried(true);
    if (errs.name) return;
    const catId = categoryId || undefined;
    const unit = unitSel === UNIT_OTHER ? unitCustom.trim() || 'pcs' : unitSel;
    const payload = {
      name: name.trim(),
      sku: sku.trim(),
      barcode: barcode.trim() || undefined,
      brand: brand.trim() || undefined,
      unit,
      categoryId: catId,
      minQty: Math.max(0, round2(Number(minQty) || 0)),
      reorderQty: reorderQty.trim() ? Math.max(0, round2(Number(reorderQty) || 0)) : undefined,
      costPrice: cost ?? undefined,
      sellPrice: sell ?? undefined,
      description: description.trim() || undefined,
      inventoryAccountId: editing?.inventoryAccountId || SYS.inventory,
      cogsAccountId: editing?.cogsAccountId || SYS.cogs,
      trackBatch: trackBatch || undefined,
    };
    if (editing) {
      const hid = updateStockItem(editing.id, { ...payload, categoryId: catId ?? '' });
      if (hid) notify('Barang disimpan', hid);
    } else {
      const { historyId } = addStockItem(payload);
      if (historyId) notify('Barang ditambah', historyId);
    }
    onClose();
  };
  const submitRef = useSubmitRef(submit);

  return (
    <Modal
      open
      title={editing ? 'Ubah barang' : 'Barang baru'}
      subtitle="Katalog stok — harga beli dipakai default saat masuk barang"
      onClose={onClose}
      size="lg"
      footer={
        <>
          {m !== null && <span className="hint">Margin {m.toFixed(0)}%</span>}
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={() => submitRef.run()}>
            {editing ? 'Simpan' : 'Tambahkan barang'}
          </Button>
        </>
      }
    >
      <div
        className="tx-grid mt-1"
        data-form
        onKeyDown={(e) => {
          if (!isImeComposing(e) && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submitRef.runFrom(e.target);
          }
        }}
      >
        <Field label="Nama barang" error={tried && errs.name} className="span-2">
          <TextInput value={name} onChange={setName} autoFocus placeholder="mis. Teh botol 350 ml" data-field invalid={tried && !!errs.name} />
        </Field>
        <Field label="SKU" optional>
          <TextInput value={sku} onChange={setSku} placeholder="Kode unik" data-field />
        </Field>
        <Field label="Barcode" optional>
          <TextInput value={barcode} onChange={setBarcode} placeholder="Terpisah dari SKU" data-field />
        </Field>
        <Field label="Satuan">
          <Select
            value={unitSel}
            onChange={setUnitSel}
            options={[...UNIT_PRESETS.map((u) => ({ value: u, label: u })), { value: UNIT_OTHER, label: 'Lainnya…' }]}
          />
        </Field>
        {unitSel === UNIT_OTHER ? (
          <Field label="Satuan kustom">
            <TextInput value={unitCustom} onChange={setUnitCustom} placeholder="mis. roll" data-field />
          </Field>
        ) : (
          <Field label="Merek" optional>
            <TextInput value={brand} onChange={setBrand} placeholder="Opsional" data-field />
          </Field>
        )}
        {unitSel === UNIT_OTHER && (
          <Field label="Merek" optional className="span-2">
            <TextInput value={brand} onChange={setBrand} placeholder="Opsional" data-field />
          </Field>
        )}
        <Field label="Kategori" optional className="span-2">
          <div className="row items-stretch">
            <div className="grow">
              <Select
                value={categoryId}
                onChange={setCategoryId}
                options={[
                  { value: '', label: 'Tanpa kategori' },
                  ...cats.map((c) => ({ value: c.id, label: c.name, icon: c.icon, color: c.color })),
                ]}
              />
            </div>
            <Button type="button" onClick={onManageCategories}>
              Kelola
            </Button>
          </div>
        </Field>
        <Field label="Harga beli (modal)" optional>
          <AmountInput variant="inline" value={cost} onChange={setCost} />
        </Field>
        <Field label="Harga jual" optional>
          <AmountInput variant="inline" value={sell} onChange={setSell} />
        </Field>
        <Field label="Stok minimum" optional>
          <TextInput value={minQty} onChange={setMinQty} inputMode="decimal" data-field className="num" />
        </Field>
        <Field label="Jumlah pesan ulang" optional>
          <TextInput value={reorderQty} onChange={setReorderQty} inputMode="decimal" placeholder="0" data-field className="num" />
        </Field>
        <div className="stock-switch-row span-2">
          <div className="grow">
            <div className="field-label">Lacak batch / kedaluwarsa</div>
            <div className="field-hint">Aktifkan bila barang punya nomor lot atau tanggal kedaluwarsa.</div>
          </div>
          <Switch checked={trackBatch} onChange={setTrackBatch} label="Lacak batch" />
        </div>
        <Field label="Keterangan" optional className="span-2">
          <TextArea value={description} onChange={setDescription} rows={2} placeholder="Opsional" />
        </Field>
      </div>
    </Modal>
  );
}

export function StockLocationModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const submit = () => {
    if (!name.trim()) return;
    const { historyId } = addStockLocation(name);
    if (historyId) notify('Lokasi ditambah', historyId);
    onClose();
  };
  return (
    <Modal
      open
      title="Tambah lokasi"
      onClose={onClose}
      size="sm"
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={submit}>
            Simpan
          </Button>
        </>
      }
    >
      <Field label="Nama lokasi">
        <TextInput value={name} onChange={setName} autoFocus placeholder="Gudang cabang…" />
      </Field>
    </Modal>
  );
}
