import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, CircleCheck, TriangleAlert } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { TYPE_LABEL } from '../accounting/coa';
import { trialBalance } from '../accounting/reports';
import { checkIntegrity } from '../accounting/integrity';
import { formatDate, formatMoney } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader } from '../components/layout/Page';
import { Badge, Button, IconTile, TableWrap } from '../components/ui/primitives';
import { DatePicker } from '../components/ui/DatePicker';
import '../styles/pages/trial-balance.css';

export default function TrialBalance() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [to, setTo] = useState(today);
  const { exporting, run: runExport } = useExcelExport();
  const rep = useMemo(() => trialBalance(b, to, b.data.profile.entityName), [b, to]);
  const rows = rep.rows.filter((r) => r.kind === 'account');
  const total = rep.rows.find((r) => r.kind === 'grandtotal');
  const ok = rep.checks?.[0]?.ok;
  const rejected = useMemo(() => checkIntegrity(b.data).filter((i) => i.code === 'not-journalized').length, [b]);

  const doExport = () => runExport(({ exportReports }) => exportReports(b, [rep], `Neraca Saldo ${to}`));
  const fmtAmt = (v: number) => (v ? formatMoney(v, { symbol: false }) : '');

  return (
    <div>
      <PageHeader
        title="Neraca Saldo"
        subtitle={`Saldo seluruh akun sebelum penutupan per ${formatDate(to, 'long')}`}
        toolbar={
          <div className="tb-date">
            <DatePicker value={to} onChange={setTo} compact />
          </div>
        }
        primaryAction={{ label: 'Ekspor Excel', icon: Download, onSelect: doExport, busy: exporting }}
      />
      {rejected > 0 && (
        <div className="balance-banner warn">
          <TriangleAlert size={18} />
          <span className="grow">
            {rejected} transaksi tidak masuk buku karena datanya tidak valid (mis. jurnal tidak seimbang atau akun terhapus).
          </span>
          <Button size="sm" variant="ghost" onClick={() => nav('/pengaturan/data#integritas')}>
            Periksa
          </Button>
        </div>
      )}
      <div className={`balance-banner ${ok ? 'ok' : 'bad'}`}>
        {ok ? <CircleCheck size={18} /> : <TriangleAlert size={18} />}
        <span className="grow">{ok ? 'Neraca saldo seimbang — total debit sama dengan total kredit.' : 'Neraca saldo tidak seimbang.'}</span>
        <span className="num money-val strong">{formatMoney(total?.values[0] ?? 0)}</span>
      </div>
      <div className="card">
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
              {rows.map((r, i) => {
                const acc = r.accountId ? b.acc.get(r.accountId) : undefined;
                const t = acc ? TYPE_LABEL[acc.type] : 'Ekuitas';
                const prevAcc = i > 0 && rows[i - 1].accountId ? b.acc.get(rows[i - 1].accountId!) : undefined;
                const prevT = i > 0 ? (prevAcc ? TYPE_LABEL[prevAcc.type] : 'Ekuitas') : '';
                return [
                  t !== prevT && (
                    <tr key={'h-' + t} className="tb-group">
                      <td colSpan={4}>{t}</td>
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
                <td className="r num money-val double-rule">{formatMoney(total?.values[0] ?? 0, { symbol: false })}</td>
                <td className="r num money-val double-rule">{formatMoney(total?.values[1] ?? 0, { symbol: false })}</td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      </div>
    </div>
  );
}
