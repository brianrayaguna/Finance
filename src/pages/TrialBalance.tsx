import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Search, TriangleAlert } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { TYPE_LABEL } from '../accounting/coa';
import { trialBalance } from '../accounting/reports';
import { checkIntegrity } from '../accounting/integrity';
import { formatDate, formatMoney, normalize } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader } from '../components/layout/Page';
import { Badge, Button, EmptyState, IconTile, TableWrap, TextInput } from '../components/ui/primitives';
import { DatePicker } from '../components/ui/DatePicker';
import '../styles/pages/trial-balance.css';

export default function TrialBalance() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [to, setTo] = useState(today);
  const [q, setQ] = useState('');
  const { exporting, run: runExport } = useExcelExport();
  const rep = useMemo(() => trialBalance(b, to, b.data.profile.entityName), [b, to]);
  const rows = useMemo(() => rep.rows.filter((r) => r.kind === 'account'), [rep]);
  const filtered = useMemo(() => {
    const n = normalize(q.trim());
    if (!n) return rows;
    return rows.filter((r) => normalize(`${r.code ?? ''} ${r.label}`).includes(n));
  }, [rows, q]);
  const total = rep.rows.find((r) => r.kind === 'grandtotal');
  const totDebit = total?.values[0] ?? 0;
  const totCredit = total?.values[1] ?? 0;
  const diff = Math.abs(totDebit - totCredit);
  const ok = rep.checks?.[0]?.ok;
  const rejected = useMemo(() => checkIntegrity(b.data).filter((i) => i.code === 'not-journalized').length, [b]);

  const doExport = () => runExport(({ exportReports }) => exportReports(b, [rep], `Neraca Saldo ${to}`));
  const fmtAmt = (v: number) => (v ? formatMoney(v, { symbol: false }) : '');

  return (
    <div className="pbk-page">
      <PageHeader
        title="Neraca Saldo"
        toolbar={
          <div className="tb-date">
            <DatePicker value={to} onChange={setTo} compact />
          </div>
        }
        primaryAction={{ label: 'Ekspor Excel', icon: Download, onSelect: doExport, busy: exporting }}
      />

      {rejected > 0 && (
        <div className="pbk-note warn" role="alert">
          <TriangleAlert size={16} aria-hidden />
          <span className="grow">
            {rejected} transaksi tidak masuk buku karena datanya tidak valid (mis. jurnal tidak seimbang atau akun terhapus).
          </span>
          <Button size="sm" variant="ghost" onClick={() => nav('/pengaturan/data#integritas')}>
            Periksa
          </Button>
        </div>
      )}

      <div className="pbk-kpi-grid" aria-label="Ringkasan neraca saldo">
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val">{formatMoney(totDebit)}</strong>
          <span className="pbk-kpi-lbl">Total debit</span>
        </div>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num money-val">{formatMoney(totCredit)}</strong>
          <span className="pbk-kpi-lbl">Total kredit</span>
        </div>
        <div className="card pbk-kpi">
          <strong className="pbk-kpi-val num">{rows.length.toLocaleString('id-ID')}</strong>
          <span className="pbk-kpi-lbl">Akun bersaldo</span>
        </div>
        <div className="card pbk-kpi">
          <strong className={`pbk-kpi-val${ok ? ' pos' : ' neg'}`}>
            {ok ? 'Seimbang' : formatMoney(diff)}
          </strong>
          <span className="pbk-kpi-lbl">{ok ? 'Keseimbangan' : 'Selisih'}</span>
        </div>
      </div>

      <div className="card tb-card">
        <div className="pbk-card-head">
          <div className="pbk-card-lead">
            <h2 className="pbk-card-title">Neraca saldo sebelum penutupan</h2>
            <span className="pbk-card-sub">Per {formatDate(to, 'long')}</span>
          </div>
          <div className="pbk-card-controls">
            <div className="pbk-search">
              <TextInput value={q} onChange={setQ} icon={Search} placeholder="Cari nama atau kode akun…" clearable sunken aria-label="Cari akun neraca saldo" />
            </div>
          </div>
        </div>
        {filtered.length === 0 ? (
          <EmptyState icon={Search} title="Tidak ada akun yang cocok" text="Ubah kata pencarian untuk melihat saldo akun." />
        ) : (
          <TableWrap label="Neraca saldo">
            <table className="table trial-table">
              <thead>
                <tr>
                  <th className="tc-code">Kode</th>
                  <th>Nama akun</th>
                  <th className="r tc-amt">Debit</th>
                  <th className="r tc-amt">Kredit</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, i) => {
                  const acc = r.accountId ? b.acc.get(r.accountId) : undefined;
                  const t = acc ? TYPE_LABEL[acc.type] : 'Ekuitas';
                  const prevAcc = i > 0 && filtered[i - 1].accountId ? b.acc.get(filtered[i - 1].accountId!) : undefined;
                  const prevT = i > 0 ? (prevAcc ? TYPE_LABEL[prevAcc.type] : 'Ekuitas') : '';
                  return [
                    t !== prevT && (
                      <tr key={'h-' + t} className="tb-group">
                        <td colSpan={4}>{t.toUpperCase()}</td>
                      </tr>
                    ),
                    <tr key={r.key} className={acc ? 'clickable' : undefined} {...rowAction(acc ? () => nav(`/buku-besar?akun=${acc.id}`) : undefined)}>
                      <td className="code">{r.code}</td>
                      <td>
                        <span className="row">
                          {acc && <IconTile icon={acc.icon} color={acc.color} size="xs" />}
                          {r.label}
                          {acc?.archived && <Badge>Arsip</Badge>}
                        </span>
                      </td>
                      <td className="r num money-val">{fmtAmt(r.values[0] ?? 0)}</td>
                      <td className="r num money-val">{fmtAmt(r.values[1] ?? 0)}</td>
                    </tr>,
                  ];
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="code" />
                  <td>JUMLAH</td>
                  <td className="r num money-val double-rule">{formatMoney(totDebit, { symbol: false })}</td>
                  <td className="r num money-val double-rule">{formatMoney(totCredit, { symbol: false })}</td>
                </tr>
              </tfoot>
            </table>
          </TableWrap>
        )}
      </div>
    </div>
  );
}
