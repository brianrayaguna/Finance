import { useState } from 'react';
import { Plus, Trash2 } from '../../lib/glyphs';
import { SYS } from '../../accounting/coa';
import { DEFAULT_LOCATION_ID, poLineRemaining } from '../../accounting/stock';
import type { PurchaseOrder, StockFunding } from '../../accounting/types';
import { uid } from '../../lib/format';
import { addPurchaseOrder, receivePurchaseOrder, useData } from '../../store/data';
import { notify } from '../../store/history';
import { useToday } from '../../hooks/useApp';
import { Button, Field, TextInput } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { DatePicker } from '../ui/DatePicker';
import { useWalletOptions } from './options';

type PoLineDraft = { key: string; itemId: string; qty: number | null; unitCost: number | null };

export function StockPoModal({ onClose }: { onClose: () => void }) {
  const data = useData((s) => s.data);
  const today = useToday();
  const items = data.stockItems.filter((it) => !it.archived);
  const itemOpts = items.map((it) => ({ value: it.id, label: it.name, sub: it.sku }));
  const locs = data.stockLocations.filter((l) => !l.archived).map((l) => ({ value: l.id, label: l.name }));
  const [date, setDate] = useState(today);
  const [supplier, setSupplier] = useState('');
  const [locationId, setLocationId] = useState(DEFAULT_LOCATION_ID);
  const [lines, setLines] = useState<PoLineDraft[]>(() => [
    { key: '1', itemId: items[0]?.id ?? '', qty: null, unitCost: items[0]?.costPrice ?? null },
  ]);
  const [tried, setTried] = useState(false);

  const setLine = (key: string, patch: Partial<PoLineDraft>) =>
    setLines((rows) =>
      rows.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if (patch.itemId) {
          const it = items.find((x) => x.id === patch.itemId);
          if (it?.costPrice != null && !(r.unitCost && r.unitCost > 0)) next.unitCost = it.costPrice;
        }
        return next;
      }),
    );

  const submit = () => {
    setTried(true);
    const clean = lines
      .filter((l) => l.itemId && l.qty && l.qty > 0 && l.unitCost && l.unitCost > 0)
      .map((l) => ({ itemId: l.itemId, qty: l.qty!, unitCost: l.unitCost!, receivedQty: 0 }));
    if (!clean.length) return;
    const { historyId } = addPurchaseOrder({
      date,
      supplier: supplier.trim() || undefined,
      status: 'ordered',
      locationId,
      lines: clean,
    });
    if (historyId) notify('PO dibuat', historyId);
    onClose();
  };

  return (
    <Modal
      open
      title="Pesanan pembelian"
      onClose={onClose}
      size="lg"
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
      <div className="tx-grid mt-1">
        <Field label="Tanggal">
          <DatePicker value={date} onChange={setDate} />
        </Field>
        <Field label="Pemasok" optional>
          <TextInput value={supplier} onChange={setSupplier} data-field />
        </Field>
        <Field label="Lokasi terima" className="span-2">
          <Select value={locationId} onChange={setLocationId} options={locs} />
        </Field>
        <div className="span-2">
          <div className="row justify-between mb-3">
            <span className="label-caps m-0">Baris barang</span>
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              onClick={() =>
                setLines((rows) => [
                  ...rows,
                  { key: uid('pol'), itemId: items[0]?.id ?? '', qty: null, unitCost: items[0]?.costPrice ?? null },
                ])
              }
            >
              Tambah baris
            </Button>
          </div>
          {lines.map((l, i) => (
            <div key={l.key} className="stock-po-line">
              <Field label={`Barang ${i + 1}`} error={tried && !l.itemId ? 'Wajib' : null}>
                <Select value={l.itemId} onChange={(v) => setLine(l.key, { itemId: v })} options={itemOpts} />
              </Field>
              <Field label="Qty" error={tried && !(l.qty && l.qty > 0) ? 'Wajib' : null}>
                <AmountInput variant="inline" value={l.qty} onChange={(v) => setLine(l.key, { qty: v })} />
              </Field>
              <Field label="Harga" error={tried && !(l.unitCost && l.unitCost > 0) ? 'Wajib' : null}>
                <AmountInput variant="inline" value={l.unitCost} onChange={(v) => setLine(l.key, { unitCost: v })} />
              </Field>
              {lines.length > 1 && (
                <button type="button" className="tb-btn" aria-label="Hapus baris" onClick={() => setLines((rows) => rows.filter((r) => r.key !== l.key))}>
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function StockReceiveModal({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const today = useToday();
  const wallets = useWalletOptions(false);
  const data = useData((s) => s.data);
  const [date, setDate] = useState(today);
  const [funding, setFunding] = useState<StockFunding>('wallet');
  const [wallet, setWallet] = useState(wallets[0]?.value ?? SYS.cash);
  const [qtys, setQtys] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(po.lines.map((l) => [l.itemId, poLineRemaining(l) || null])),
  );

  const submit = () => {
    const receipts = po.lines
      .map((l) => ({ itemId: l.itemId, qty: qtys[l.itemId] ?? 0 }))
      .filter((r) => r.qty > 0);
    const hid = receivePurchaseOrder(po.id, receipts, {
      date,
      funding,
      walletAccountId: funding === 'wallet' ? wallet : undefined,
      payableAccountId: funding === 'payable' ? SYS.payable : undefined,
    });
    if (hid) notify('Barang diterima', hid);
    onClose();
  };

  return (
    <Modal
      open
      title={`Terima ${po.ref}`}
      onClose={onClose}
      size="md"
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={submit}>
            Terima
          </Button>
        </>
      }
    >
      <div className="tx-grid mt-1">
        <Field label="Tanggal terima">
          <DatePicker value={date} onChange={setDate} />
        </Field>
        <Field label="Pembayaran">
          <Segmented
            block
            size="sm"
            value={funding}
            onChange={(v) => setFunding(v as StockFunding)}
            options={[
              { value: 'wallet', label: 'Kas/bank' },
              { value: 'payable', label: 'Hutang' },
              { value: 'opening', label: 'Saldo awal' },
            ]}
          />
        </Field>
        {funding === 'wallet' && (
          <Field label="Dompet" className="span-2">
            <Select value={wallet} onChange={setWallet} options={wallets} />
          </Field>
        )}
        {po.lines.map((l) => {
          const it = data.stockItems.find((x) => x.id === l.itemId);
          const remain = poLineRemaining(l);
          return (
            <Field key={l.itemId} label={`${it?.name ?? l.itemId} (sisa ${remain})`} className="span-2">
              <AmountInput variant="inline" value={qtys[l.itemId] ?? null} onChange={(v) => setQtys((s) => ({ ...s, [l.itemId]: v }))} />
            </Field>
          );
        })}
      </div>
    </Modal>
  );
}
