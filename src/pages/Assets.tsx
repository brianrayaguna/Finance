import { useMemo, useState } from 'react';
import { Plus, Boxes, Ellipsis, Pencil, Trash2, CalendarRange, BadgeDollarSign, Undo2, Search } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { deleteAsset, updateAsset } from '../store/data';
import { confirmDelete, notify } from '../store/history';
import { accumulatedAt, depreciationSchedule, disposalStop } from '../accounting/engine';
import type { FixedAsset } from '../accounting/types';
import { formatDate, formatMoney, normalize, round2 } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader } from '../components/layout/Page';
import { Badge, Button, EmptyState, IconTile, Progress, TableWrap, TextInput } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { Menu } from '../components/ui/Popover';
import { AssetModal, DisposeModal, lifeLabel, ScheduleModal } from '../components/forms/AssetModals';
import '../styles/pages/assets.css';

export default function Assets() {
  const b = useBooks();
  const today = useToday();
  const [modal, setModal] = useState<{ editing?: FixedAsset } | null>(null);
  const [sched, setSched] = useState<FixedAsset | null>(null);
  const [dispose, setDispose] = useState<FixedAsset | null>(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disposed'>('all');

  const rows = useMemo(
    () =>
      b.data.assets
        .map((a) => {
          // Per hari ini — sama dengan Neraca & Buku Besar (penyusutan diposting setiap akhir bulan).
          const stop = disposalStop(a);
          const future = a.acquisitionDate > today;
          const disposedByToday = !!(stop && stop <= today);
          const scheduledDisposal = !!(stop && stop > today);
          const acc = future ? 0 : accumulatedAt(a, disposedByToday ? stop! : today);
          const book = future ? 0 : round2(a.cost - acc);
          const fully = a.depreciable !== false && !future && book - a.residualValue <= 0.005;
          const monthDep =
            future || disposedByToday
              ? 0
              : depreciationSchedule(a).find((r) => r.period === today.slice(0, 7) && (!stop || r.date < stop))?.amount ?? 0;
          return { a, acc, book, fully, future, disposed: disposedByToday, scheduledDisposal, monthDep, account: b.acc.get(a.accountId) };
        })
        .sort((x, y) => (x.a.acquisitionDate < y.a.acquisitionDate ? 1 : -1)),
    [b, today],
  );
  const tot = rows.reduce(
    (s, r) => (r.disposed || r.future ? s : { cost: s.cost + r.a.cost, acc: s.acc + r.acc, book: s.book + r.book, month: s.month + r.monthDep }),
    { cost: 0, acc: 0, book: 0, month: 0 },
  );
  const filtered = useMemo(() => {
    const n = normalize(q.trim());
    return rows.filter((r) => {
      if (statusFilter === 'active' && r.disposed) return false;
      if (statusFilter === 'disposed' && !r.disposed) return false;
      if (n && !normalize(`${r.a.name} ${r.a.ref} ${r.account?.name ?? ''}`).includes(n)) return false;
      return true;
    });
  }, [rows, q, statusFilter]);

  const remove = (a: FixedAsset) =>
    confirmDelete({
      title: `Hapus ${a.name}?`,
      message: 'Jurnal perolehan, penyusutan, dan pelepasan aset ini ikut dihapus.',
      run: () => deleteAsset(a.id),
      notice: `${a.name} dihapus`,
    });

  return (
    <div className="pbk-page">
      <PageHeader
        title="Aset & Investasi"
        primaryAction={{ label: 'Tambah aset', icon: Plus, onSelect: () => setModal({}) }}
      />

      <div className="pbk-kpi-grid" aria-label="Ringkasan aset tetap">
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val">{formatMoney(tot.cost)}</strong>
          <span className="pbk-kpi-lbl">Harga perolehan</span>
        </div>
        <div className="card pbk-kpi">
          <strong className={`pbk-kpi-val num money-val${tot.acc > 0 ? ' neg' : ''}`}>{tot.acc > 0 ? `−${formatMoney(tot.acc)}` : formatMoney(0)}</strong>
          <span className="pbk-kpi-lbl">Akumulasi penyusutan</span>
        </div>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val pos">{formatMoney(tot.book)}</strong>
          <span className="pbk-kpi-lbl">Nilai buku bersih</span>
        </div>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val">{formatMoney(tot.month)}</strong>
          <span className="pbk-kpi-lbl">Penyusutan bulan ini</span>
        </div>
      </div>

      <div className="card asset-card">
        {rows.length > 0 && (
          <div className="pbk-card-head">
            <div className="pbk-card-lead">
              <h2 className="pbk-card-title">Daftar aset tetap</h2>
              <span className="pbk-card-sub">{filtered.length.toLocaleString('id-ID')} dari {rows.length.toLocaleString('id-ID')} aset</span>
            </div>
            <div className="pbk-card-controls">
              <div className="pbk-search">
                <TextInput value={q} onChange={setQ} icon={Search} placeholder="Cari aset atau kode…" clearable sunken aria-label="Cari aset" />
              </div>
              <Segmented
                size="sm"
                value={statusFilter}
                onChange={setStatusFilter}
                ariaLabel="Filter status aset"
                options={[
                  { value: 'all', label: 'Semua' },
                  { value: 'active', label: 'Aktif' },
                  { value: 'disposed', label: 'Dilepas' },
                ]}
              />
            </div>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="Belum ada aset tetap"
            text="Catat laptop, kendaraan, atau properti — penyusutan akan dijurnal otomatis setiap bulan."
            action={
              <Button variant="primary" icon={Plus} onClick={() => setModal({})}>
                Tambah aset
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} title="Tidak ada hasil" text="Ubah kata pencarian atau filter status aset." />
        ) : (
          <TableWrap label="Daftar aset tetap">
            <table className="table asset-table">
              <thead>
                <tr>
                  <th>Aset</th>
                  <th className="r ac-cost">Harga perolehan</th>
                  <th className="ac-life">Umur &amp; metode</th>
                  <th className="r ac-acc">Akum. penyusutan</th>
                  <th className="r">Nilai buku</th>
                  <th className="ac-prog">Tersusutkan</th>
                  <th className="ac-status">Status</th>
                  <th className="ac-menu" />
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ a, acc, book, fully, future, disposed, scheduledDisposal, account }) => {
                  const base = a.cost - a.residualValue;
                  const pct = a.depreciable === false ? 0 : base > 0 ? Math.min(1, Math.max(0, acc / base)) : 1;
                  return (
                    <tr key={a.id} className="clickable asset-row" {...rowAction(() => setSched(a))}>
                      <td>
                        <div className="row">
                          <IconTile icon={account?.icon} color={account?.color} size="sm" />
                          <div className="col grow">
                            <strong className="truncate an-title">{a.name}</strong>
                            <span className="muted asset-sub">
                              {account?.name} · {a.ref}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="r ac-cost">
                        <div className="col asset-cost">
                          <span className="num money-val">{formatMoney(a.cost, { symbol: false })}</span>
                          <span className="muted asset-sub">{formatDate(a.acquisitionDate)}</span>
                        </div>
                      </td>
                      <td className="ac-life">
                        <div className="col">
                          {a.depreciable === false ? (
                            <span>Tidak disusutkan</span>
                          ) : (
                            <>
                              <span>{lifeLabel(a.usefulLifeMonths)}</span>
                              <span className="muted asset-sub">{a.method === 'straight_line' ? 'Garis lurus' : 'Saldo menurun ganda'}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="r num money-val ac-acc">{acc > 0 ? `(${formatMoney(acc, { symbol: false })})` : '–'}</td>
                      <td className="r num money-val">
                        <strong>{formatMoney(book, { symbol: false })}</strong>
                      </td>
                      <td className="ac-prog">
                        {a.depreciable === false ? (
                          <span className="muted">—</span>
                        ) : (
                          <div className="asset-prog-wrap">
                            <div className="asset-prog-bar">
                              <Progress value={pct} thin color={account?.color} label={`${a.name} tersusutkan`} />
                            </div>
                            <span className="asset-prog-pct num">{Math.round(pct * 100)}%</span>
                          </div>
                        )}
                      </td>
                      <td className="ac-status">
                        {disposed ? (
                          <Badge>Dilepas {formatDate(a.disposal!.date)}</Badge>
                        ) : scheduledDisposal ? (
                          <Badge tone="warn">Dijadwalkan dilepas {formatDate(a.disposal!.date)}</Badge>
                        ) : future ? (
                          <Badge tone="warn">Belum berlaku</Badge>
                        ) : a.depreciable === false ? (
                          <Badge tone="info">Tidak disusutkan</Badge>
                        ) : fully ? (
                          <Badge tone="info">Habis disusutkan</Badge>
                        ) : (
                          <Badge tone="pos" dot>
                            Aktif
                          </Badge>
                        )}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <Menu
                          items={[
                            { label: 'Jadwal penyusutan', icon: CalendarRange, onSelect: () => setSched(a) },
                            { label: 'Ubah', icon: Pencil, onSelect: () => setModal({ editing: a }) },
                            a.disposal
                              ? {
                                  label: 'Batalkan pelepasan',
                                  icon: Undo2,
                                  onSelect: () => {
                                    const hid = updateAsset(a.id, { disposal: undefined }, 'Batalkan pelepasan aset');
                                    if (hid) notify('Pelepasan dibatalkan', hid);
                                  },
                                }
                              : { label: 'Jual / lepaskan aset…', icon: BadgeDollarSign, onSelect: () => setDispose(a) },
                            { separator: true },
                            { label: 'Hapus', icon: Trash2, danger: true, onSelect: () => remove(a) },
                          ]}
                          trigger={(p) => (
                            <button type="button" className="tb-btn" {...p} aria-label="Menu">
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
      {modal && <AssetModal editing={modal.editing} onClose={() => setModal(null)} />}
      {sched && <ScheduleModal asset={sched} onClose={() => setSched(null)} />}
      {dispose && <DisposeModal asset={dispose} onClose={() => setDispose(null)} />}
    </div>
  );
}
