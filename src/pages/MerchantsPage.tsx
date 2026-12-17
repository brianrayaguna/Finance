import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, Search, Store, X } from '../lib/glyphs';
import { listMerchants, type MerchantSummary } from '../accounting/consumer';
import { renameMerchant, useData } from '../store/data';
import { notify } from '../store/history';
import { formatMoney } from '../lib/format';
import { Button, EmptyState, IconTile, TextInput } from '../components/ui/primitives';
import { Modal } from '../components/ui/Modal';
import { useTopbar } from '../components/layout/TopbarContext';
import '../styles/pages/transactions.css';

export default function MerchantsPage() {
  const data = useData((s) => s.data);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'count' | 'name'>('count');
  const [renaming, setRenaming] = useState<MerchantSummary | null>(null);
  const [newName, setNewName] = useState('');

  useTopbar({ title: 'Merchant' }, []);

  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  const list = useMemo(() => {
    const raw = listMerchants(data);
    const filtered = q.trim()
      ? raw.filter((m) => m.name.toLowerCase().includes(q.trim().toLowerCase()))
      : raw;
    return filtered.sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : b.count - a.count || a.name.localeCompare(b.name)));
  }, [data, q, sort]);

  const submitRename = () => {
    if (!renaming || !newName.trim()) return;
    const res = renameMerchant(renaming.name, newName.trim());
    if (res.historyId) {
      notify(
        `${res.updatedCount} transaksi diubah ke "${newName.trim()}"`,
        res.historyId,
        res.skippedLockedCount ? { detail: `${res.skippedLockedCount} transaksi periode terkunci dilewati` } : undefined,
      );
    }
    setRenaming(null);
    setNewName('');
  };

  return (
    <div className="mng-page">
      <header className="tx-desk-header">
        <h1 className="page-title">Merchant</h1>
        <Button size="sm" variant="ghost" onClick={() => setSort((s) => (s === 'count' ? 'name' : 'count'))}>
          Urutkan: {sort === 'count' ? 'Jumlah transaksi' : 'A–Z'}
        </Button>
      </header>

      <div className="tx-search-bar">
        <Search className="tx-sb-ico" aria-hidden />
        <input
          type="search"
          className="tx-sb-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari merchant…"
          aria-label="Cari merchant"
        />
        {q && (
          <button type="button" className="tx-sb-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
            <X aria-hidden />
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="card mn-card">
          <EmptyState icon={Store} title="Belum ada merchant" text="Merchant otomatis muncul dari riwayat pemasukan dan pengeluaran Anda." />
        </div>
      ) : (
        <section className="card mn-card mng-list-card">
          {list.map((m) => {
            const cat = m.topCategoryId ? accMap.get(m.topCategoryId) : undefined;
            const total = m.totalExpense > 0 ? m.totalExpense : m.totalIncome;
            return (
              <div key={m.key} className="mng-row">
                <button
                  type="button"
                  className="mng-row-mid"
                  onClick={() => nav(`/transaksi?merchant=${encodeURIComponent(m.name)}`)}
                >
                  <div className="row gap-3">
                    <IconTile icon={cat?.icon ?? 'store'} color={cat?.color ?? '#78736A'} round size="sm" />
                    <div className="mng-row-mid">
                      <strong className="truncate">{m.name}</strong>
                      <span>
                        {m.count} transaksi · <span className="num money-val">{formatMoney(total)}</span>
                      </span>
                    </div>
                  </div>
                </button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  icon={Pencil}
                  aria-label={`Ubah nama ${m.name}`}
                  onClick={() => {
                    setRenaming(m);
                    setNewName(m.name);
                  }}
                />
              </div>
            );
          })}
        </section>
      )}

      <Modal
        open={!!renaming}
        onClose={() => setRenaming(null)}
        title="Ubah Nama Merchant"
        subtitle={renaming ? `Akan diterapkan ke ${renaming.count} transaksi` : undefined}
        size="sm"
        onSubmit={submitRename}
        submitLabel="Simpan"
      >
        <TextInput value={newName} onChange={setNewName} placeholder="Nama merchant baru" autoFocus />
      </Modal>
    </div>
  );
}
