import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Download, NotebookPen, CircleCheck, TriangleAlert, Lock } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { useUI } from '../store/ui';
import { entryTotals } from '../accounting/engine';
import { closingEntries } from '../accounting/reports';
import type { JournalEntry } from '../accounting/types';
import { formatDate, formatMoney, normalize, round2, isZero } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, Button, EmptyState, IconTile, TextInput, TableWrap } from '../components/ui/primitives';
import { Segmented } from '../components/ui/Segmented';
import { PeriodPicker, resolvePreset, type PeriodValue } from '../components/ui/PeriodPicker';
import '../styles/pages/journal.css';

type Src = 'all' | 'tx' | 'manual' | 'adjusting' | 'asset';
const PAGE = 60;
const fmtAmt = (v: number) => (v ? formatMoney(v, { symbol: false }) : '');

interface JournalRowBlock {
  key: string | number;
  date: string;
  refCell: ReactNode;
  lines: { name: string; memo?: string; code?: string; icon?: string; color?: string; debit: number; credit: number }[];
  description: string;
  static?: boolean;
  onClick?: () => void;
}

function JournalTable({ label, refClass, refTitle, blocks, footer }: { label: string; refClass: string; refTitle: string; blocks: JournalRowBlock[]; footer?: ReactNode }) {
  return (
    <TableWrap label={label}>
      <table className="table journal-table">
        <thead>
          <tr>
            <th className="jc-date">Tanggal</th>
            <th className={refClass}>{refTitle}</th>
            <th>Akun &amp; keterangan</th>
            <th className="jc-code">Kode</th>
            <th className="r jc-amt">Debit</th>
            <th className="r jc-amt">Kredit</th>
          </tr>
        </thead>
        {blocks.map((blk) => (
          <tbody key={blk.key} className={blk.static ? 'je-block static' : 'je-block'} {...rowAction(blk.onClick)}>
            {blk.lines.map((l, i) => (
              <tr key={i}>
                <td>{i === 0 ? formatDate(blk.date) : ''}</td>
                <td>{i === 0 ? blk.refCell : ''}</td>
                <td className={l.credit ? 'je-acc je-cr' : 'je-acc'}>
                  <span className="je-acc-cell">
                    {l.icon && <IconTile icon={l.icon} color={l.color} size="xs" />}
                    <span>
                      {l.name}
                      {l.memo && <span className="muted"> · {l.memo}</span>}
                    </span>
                  </span>
                </td>
                <td className="code">{l.code}</td>
                <td className="r num money-val">{fmtAmt(l.debit)}</td>
                <td className="r num money-val">{fmtAmt(l.credit)}</td>
              </tr>
            ))}
            <tr className="je-desc">
              <td />
              <td />
              <td colSpan={4}>{blk.description}</td>
            </tr>
          </tbody>
        ))}
        {footer}
      </table>
    </TableWrap>
  );
}

export default function Journal() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [tab, setTab] = useState<'general' | 'closing'>('general');
  const [q, setQ] = useState(params.get('cari') ?? '');
  const [src, setSrc] = useState<Src>('all');
  const [period, setPeriod] = useState<PeriodValue>(() => resolvePreset(params.get('cari') ? 'all' : 'this_month', b.fyStartMonth, today));
  const [closingPeriod, setClosingPeriod] = useState<PeriodValue>(() => resolvePreset('fiscal_year', b.fyStartMonth, today));
  const [limit, setLimit] = useState(PAGE);
  const { exporting, run: runExport } = useExcelExport();
  const txById = b.txById;

  const entries = useMemo(() => {
    const n = normalize(q.trim());
    return b.entries
      .filter((e) => {
        if (e.date < period.from || e.date > period.to) return false;
        if (src === 'tx' && (e.source !== 'tx' || e.txType === 'journal')) return false;
        if (src === 'manual' && e.txType !== 'journal') return false;
        if (src === 'adjusting' && !e.adjusting) return false;
        if (src === 'asset' && e.source !== 'asset' && e.source !== 'depreciation' && e.source !== 'disposal') return false;
        if (n) {
          const names = e.lines.map((l) => `${b.acc.get(l.accountId)?.name} ${b.acc.get(l.accountId)?.code} ${l.memo ?? ''}`).join(' ');
          if (!normalize(`${e.ref} ${e.description} ${names}`).includes(n)) return false;
        }
        return true;
      })
      .slice()
      .reverse();
  }, [b, q, src, period]);

  const totals = useMemo(() => {
    let d = 0;
    let c = 0;
    for (const e of entries) {
      const t = entryTotals(e);
      d += t.debit;
      c += t.credit;
    }
    return { d: round2(d), c: round2(c) };
  }, [entries]);

  const closing = useMemo(() => closingEntries(b, { ...closingPeriod, label: '' }), [b, closingPeriod]);

  const openEntry = (e: JournalEntry) => {
    if (e.txId) {
      const t = txById.get(e.txId);
      if (t) editTx(t);
    } else if (e.assetId) nav('/aset');
    else if (e.stockMoveId) nav('/persediaan');
  };

  const doExport = () => runExport(({ exportJournal }) => exportJournal(b, entries.slice().reverse(), period));
  const balanced = isZero(totals.d - totals.c);

  return (
    <div className="pbk-page">
      <PageHeader
        title="Jurnal"
        toolbar={
          <PeriodPicker
            value={tab === 'general' ? period : closingPeriod}
            onChange={tab === 'general' ? setPeriod : setClosingPeriod}
            fyStartMonth={b.fyStartMonth}
            exclude={tab === 'closing' ? ['all'] : undefined}
          />
        }
        secondaryActions={tab === 'general' ? [{ label: 'Ekspor Excel', icon: Download, onSelect: doExport, busy: exporting }] : []}
        primaryAction={{ label: 'Jurnal baru', icon: Plus, onSelect: () => openTx({ type: 'journal' }) }}
        tabs={
          <PageTabs
            value={tab}
            onChange={setTab}
            ariaLabel="Jenis jurnal"
            tabs={[
              { value: 'general', label: 'Umum' },
              { value: 'closing', label: 'Penutup' },
            ]}
          />
        }
      />

      {tab === 'general' ? (
        <>
          <div className="pbk-kpi-grid" aria-label="Ringkasan jurnal umum">
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num">{entries.length.toLocaleString('id-ID')}</strong>
              <span className="pbk-kpi-lbl">Jumlah jurnal</span>
            </div>
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num money-val">{formatMoney(totals.d)}</strong>
              <span className="pbk-kpi-lbl">Total debit</span>
            </div>
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num money-val">{formatMoney(totals.c)}</strong>
              <span className="pbk-kpi-lbl">Total kredit</span>
            </div>
            <div className="card pbk-kpi">
              <strong className={`pbk-kpi-val${balanced ? ' pos' : ' neg'}`}>
                {balanced ? 'Seimbang' : formatMoney(Math.abs(totals.d - totals.c))}
              </strong>
              <span className="pbk-kpi-lbl">{balanced ? 'Status buku' : 'Selisih debit & kredit'}</span>
            </div>
          </div>

          <div className="card journal-card">
            <div className="pbk-card-head">
              <div className="pbk-search">
                <TextInput value={q} onChange={setQ} icon={Search} placeholder="Cari bukti, keterangan, atau akun…" clearable sunken aria-label="Cari jurnal" />
              </div>
              <div className="pbk-card-controls">
                <Segmented
                  size="sm"
                  value={src}
                  onChange={setSrc}
                  ariaLabel="Sumber jurnal"
                  options={[
                    { value: 'all', label: 'Semua' },
                    { value: 'tx', label: 'Transaksi' },
                    { value: 'manual', label: 'Manual' },
                    { value: 'adjusting', label: 'Penyesuaian' },
                    { value: 'asset', label: 'Aset' },
                  ]}
                />
              </div>
            </div>
            {entries.length === 0 ? (
              <EmptyState icon={NotebookPen} title="Tidak ada jurnal" text="Belum ada jurnal pada periode dan filter ini." />
            ) : (
              <JournalTable
                label="Jurnal umum"
                refClass="jc-ref"
                refTitle="No. Bukti"
                blocks={entries.slice(0, limit).map((e) => ({
                  key: e.id,
                  date: e.date,
                  refCell: (
                    <span className="row je-ref">
                      <span className="code">{e.ref}</span>
                      {e.adjusting && <Badge tone="accent">AJP</Badge>}
                    </span>
                  ),
                  lines: [...e.lines]
                    .sort((x, y) => (x.debit ? 0 : 1) - (y.debit ? 0 : 1))
                    .map((l) => {
                      const a = b.acc.get(l.accountId);
                      return { name: a?.name ?? '—', memo: l.memo, code: a?.code, icon: a?.icon, color: a?.color, debit: l.debit, credit: l.credit };
                    }),
                  description: e.description,
                  onClick: e.txId || e.assetId || e.stockMoveId ? () => openEntry(e) : undefined,
                }))}
                footer={
                  <tfoot>
                    <tr>
                      <td colSpan={4}>
                        <span className="row">
                          Jumlah ({entries.length.toLocaleString('id-ID')} jurnal)
                          {balanced ? (
                            <Badge tone="pos" icon={CircleCheck}>Seimbang</Badge>
                          ) : (
                            <Badge tone="neg" icon={TriangleAlert}>Tidak seimbang</Badge>
                          )}
                        </span>
                      </td>
                      <td className="r num money-val">{formatMoney(totals.d, { symbol: false })}</td>
                      <td className="r num money-val">{formatMoney(totals.c, { symbol: false })}</td>
                    </tr>
                  </tfoot>
                }
              />
            )}
            {entries.length > limit && (
              <div className="load-more">
                <Button onClick={() => setLimit((l) => l + PAGE)}>Tampilkan {Math.min(PAGE, entries.length - limit)} jurnal lagi</Button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="pbk-note" role="note">
            <Lock size={15} aria-hidden />
            <span>Jurnal penutup dibuat otomatis untuk menutup akun pendapatan, beban, dan prive ke saldo laba pada akhir periode.</span>
          </div>
          <div className="card journal-card">
            {closing.length === 0 ? (
              <EmptyState icon={Lock} title="Tidak ada akun nominal" text="Tidak ada pendapatan atau beban pada periode ini." />
            ) : (
              <JournalTable
                label="Jurnal penutup"
                refClass="jc-no"
                refTitle="No."
                blocks={closing.map((e) => ({
                  key: e.no,
                  date: closingPeriod.to,
                  refCell: <span className="code">JPT-{e.no}</span>,
                  lines: e.lines,
                  description: e.title,
                  static: true,
                }))}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
