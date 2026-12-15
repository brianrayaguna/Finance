/*
 * Laporan Arus Kas: metode langsung (operasi, investasi, pendanaan) disertai
 * rekonsiliasi metode tidak langsung dan catatan aktivitas non-kas.
 */
import { addDays, formatDate, formatMoney, isZero, round2 } from '../lib/format';
import { SUBTYPE_META, isPL } from './coa';
import { cashTotal, entryRange, type Books } from './books';
import type { Period } from './periods';
import type { Account, CFClass, Report, ReportColumn, ReportRow } from './types';

export function valueColumns(periods: { label: string; sub?: string }[], compare: boolean): ReportColumn[] {
  const cols: ReportColumn[] = periods.map((p) => ({ label: p.label, sub: p.sub && p.sub !== p.label ? p.sub : undefined, kind: 'value' as const }));
  if (compare && periods.length >= 2) {
    cols.push({ label: 'Perubahan', kind: 'change', of: [0, 1] });
    cols.push({ label: '%', kind: 'percent', of: [0, 1] });
  }
  return cols;
}

export const periodSubtitle = (periods: Period[]) =>
  periods.length > 1 ? periods.map((p) => p.label).join(' dibanding ') : `Untuk periode ${periods[0].label}`;

export const periodColumns = (periods: Period[]) =>
  valueColumns(
    periods.map((p) =>
      periods.length > 1 ? { label: p.label, sub: `${formatDate(p.from)} – ${formatDate(p.to)}` } : { label: `${formatDate(p.from)} – ${formatDate(p.to)}` },
    ),
    periods.length > 1,
  );

export function reportRow(
  key: string,
  label: string,
  kind: ReportRow['kind'],
  values: (number | null)[],
  indent = 0,
  extra: Partial<ReportRow> = {},
): ReportRow {
  return { key, label, kind, values: values.map((v) => (v === null ? null : round2(v))), indent, ...extra };
}

export const sumRows = (rows: ReportRow[], n: number) =>
  Array.from({ length: n }, (_, i) => rows.reduce((s, r) => s + (r.values[i] ?? 0), 0));

interface CFCore {
  begin: number;
  /** Saldo awal kas/rekening yang baru dibukukan di dalam periode (bukan arus kas, bukan bagian kas awal) */
  opened: number;
  end: number;
  net: number;
  flows: Record<CFClass, Map<string, { label: string; value: number; order: number }>>;
  ni: number;
  adj: Map<string, { label: string; value: number; order: number }>;
  wc: Map<string, { label: string; value: number; order: number }>;
  nonCash: { date: string; ref: string; description: string; amount: number }[];
}

function cfLabel(a: Account, cls: CFClass, inflow: boolean): { key: string; label: string; order: number } {
  const n = a.name;
  const k = `${cls}:${inflow ? 'in' : 'out'}:${a.id}`;
  const o = inflow ? 0 : 1000;
  const code = Number(a.code.replace(/\D/g, '')) || 0;
  const mk = (label: string) => ({ key: k, label, order: o + code / 100000 });
  if (a.type === 'revenue') return mk(inflow ? `Penerimaan dari ${n.toLowerCase()}` : `Pengembalian ${n.toLowerCase()}`);
  if (a.type === 'expense') return mk(inflow ? `Pengembalian ${n.toLowerCase()}` : `Pembayaran ${n.toLowerCase()}`);
  switch (a.subtype) {
    case 'receivable':
      if (cls === 'I') return mk(inflow ? 'Penerimaan kembali pinjaman yang diberikan' : 'Pemberian pinjaman kepada pihak lain');
      return mk(inflow ? `Penerimaan pelunasan ${n.toLowerCase()}` : `Kenaikan ${n.toLowerCase()}`);
    case 'payable':
      if (cls === 'F') return mk(inflow ? 'Penerimaan pinjaman' : 'Pembayaran pokok pinjaman');
      return mk(inflow ? `Penerimaan ${n.toLowerCase()}` : `Pembayaran ${n.toLowerCase()} usaha`);
    case 'credit_card':
      if (cls === 'F') return mk(inflow ? `Pencairan tunai ${n}` : `Pelunasan pencairan tunai ${n}`);
      return mk(inflow ? `Penerimaan melalui ${n}` : `Pembayaran tagihan ${n}`);
    case 'investment':
      return mk(inflow ? `Pencairan ${n}` : `Penempatan ${n}`);
    case 'fixed_asset':
    case 'other_asset':
      return mk(inflow ? `Penerimaan dari ${n.toLowerCase()}` : `Perolehan ${n.toLowerCase()}`);
    case 'capital':
      return mk(inflow ? 'Setoran modal pemilik' : 'Penarikan modal pemilik');
    case 'drawing':
      return mk(inflow ? 'Pengembalian prive' : 'Pengambilan prive pemilik');
    default:
      return mk(inflow ? `Penerimaan — ${n}` : `Pembayaran — ${n}`);
  }
}

function cashFlowCore(b: Books, from: string, to: string): CFCore {
  const flows: CFCore['flows'] = { O: new Map(), I: new Map(), F: new Map() };
  const adj: CFCore['adj'] = new Map();
  const wc: CFCore['wc'] = new Map();
  const nonCash: CFCore['nonCash'] = [];
  let begin = cashTotal(b, addDays(from, -1));
  let opened = 0;
  let ni = 0;

  const add = (m: Map<string, { label: string; value: number; order: number }>, key: string, label: string, v: number, order: number) => {
    const x = m.get(key);
    if (x) x.value += v;
    else m.set(key, { label, value: v, order });
  };

  const [start, endIdx] = entryRange(b, from, to);
  for (let i = start; i < endIdx; i++) {
    const e = b.entries[i];
    let delta = 0;
    for (const l of e.lines) if (b.cashIds.has(l.accountId)) delta += l.debit - l.credit;
    delta = round2(delta);
    if (e.opening) {
      if (e.date === from) begin += delta;
      else opened += delta;
      continue;
    }
    const nonCashLines = e.lines.filter((l) => !b.cashIds.has(l.accountId));
    const clsOf = (l: (typeof e.lines)[number]): CFClass => {
      const a = b.acc.get(l.accountId);
      const def = a ? SUBTYPE_META[a.subtype]?.cf ?? 'O' : 'O';
      return e.cfOverride ?? l.cf ?? (def === 'cash' ? 'O' : def);
    };
    const isCashEntry = !isZero(delta);
    const mixed = !isCashEntry && nonCashLines.some((l) => clsOf(l) !== 'O');

    for (const l of e.lines) {
      const a = b.acc.get(l.accountId);
      if (a && isPL(a)) ni += l.credit - l.debit;
    }

    if (isCashEntry) {
      if (e.source === 'disposal') {
        add(flows.I, 'I:disposal', 'Penerimaan dari pelepasan aset tetap', delta, 500);
      } else {
        for (const l of nonCashLines) {
          const a = b.acc.get(l.accountId);
          if (!a) continue;
          const v = l.credit - l.debit;
          if (isZero(v)) continue;
          const cls = clsOf(l);
          const lab = cfLabel(a, cls, v > 0);
          add(flows[cls], lab.key, lab.label, v, lab.order);
        }
      }
    } else if (mixed) {
      const amt = nonCashLines.reduce((s, l) => s + l.debit, 0);
      nonCash.push({ date: e.date, ref: e.ref, description: e.description, amount: round2(amt) });
    }

    for (const l of nonCashLines) {
      const a = b.acc.get(l.accountId);
      if (!a) continue;
      const v = l.credit - l.debit;
      if (isZero(v)) continue;
      const cls = clsOf(l);
      const code = Number(a.code.replace(/\D/g, '')) || 0;
      if (isPL(a)) {
        if (cls !== 'O') {
          add(adj, 'nonop:' + a.id, v > 0 ? `Laba atas ${a.name.toLowerCase()}` : `${a.name}`, -v, 2 + code / 1e6);
        } else if (mixed) {
          add(adj, 'noncash:' + a.id, `${a.name} (non-kas)`, -v, 3 + code / 1e6);
        }
      } else if (cls === 'O' && !mixed) {
        if (a.subtype === 'accum_depreciation') add(adj, 'dep', 'Beban penyusutan aset tetap', v, 1);
        else {
          const label =
            a.type === 'asset' ? `(Kenaikan) penurunan ${a.name.toLowerCase()}` : `Kenaikan (penurunan) ${a.name.toLowerCase()}`;
          add(wc, a.id, label, v, code);
        }
      }
    }
  }

  const end = cashTotal(b, to);
  const net = [...flows.O.values(), ...flows.I.values(), ...flows.F.values()].reduce((s, x) => s + x.value, 0);
  for (const m of [flows.O, flows.I, flows.F, adj, wc])
    for (const [k, x] of m) {
      x.value = round2(x.value);
      if (isZero(x.value)) m.delete(k);
    }
  return { begin: round2(begin), opened: round2(opened), end, net: round2(net), flows, ni: round2(ni), adj, wc, nonCash };
}

export function cashFlowStatement(b: Books, periods: Period[], _entityName?: string): Report {
  const n = periods.length;
  const cores = periods.map((p) => cashFlowCore(b, p.from, p.to));
  const empty = Array(n).fill(null);
  const rows: ReportRow[] = [];

  const mapRows = (pick: (c: CFCore) => Map<string, { label: string; value: number; order: number }>, prefix: string, indent = 1) => {
    const keys = new Map<string, { label: string; order: number }>();
    cores.forEach((c) => pick(c).forEach((x, k) => keys.set(k, { label: x.label, order: x.order })));
    return [...keys.entries()]
      .sort((a, b2) => a[1].order - b2[1].order)
      .map(([k, meta]) => reportRow(`${prefix}-${k}`, meta.label, 'account', cores.map((c) => pick(c).get(k)?.value ?? 0), indent));
  };

  const section = (cls: CFClass, title: string, totalLabel: string, key: string) => {
    rows.push(reportRow('sec-' + key, title, 'section', empty));
    const r = mapRows((c) => c.flows[cls], key);
    if (!r.length) rows.push(reportRow('none-' + key, 'Tidak ada arus kas', 'note', empty, 1, { italic: true }));
    rows.push(...r);
    const t = sumRows(r, n);
    rows.push(reportRow('st-' + key, totalLabel, 'subtotal', t, 0, { formula: { plus: r.map((x) => x.key) } }));
    rows.push(reportRow('b-' + key, '', 'blank', empty));
    return t;
  };

  const tO = section('O', 'ARUS KAS DARI AKTIVITAS OPERASI', 'Kas Bersih dari Aktivitas Operasi', 'op');
  const tI = section('I', 'ARUS KAS DARI AKTIVITAS INVESTASI', 'Kas Bersih dari Aktivitas Investasi', 'inv');
  const tF = section('F', 'ARUS KAS DARI AKTIVITAS PENDANAAN', 'Kas Bersih dari Aktivitas Pendanaan', 'fin');

  const net = tO.map((v, i) => v + tI[i] + tF[i]);
  rows.push(reportRow('t-net', 'KENAIKAN (PENURUNAN) BERSIH KAS DAN SETARA KAS', 'total', net, 0, { formula: { plus: ['st-op', 'st-inv', 'st-fin'] } }));
  rows.push(reportRow('t-begin', 'Kas dan setara kas awal periode', 'account', cores.map((c) => c.begin), 0));
  const hasOpened = cores.some((c) => !isZero(c.opened));
  if (hasOpened) rows.push(reportRow('t-open', 'Saldo awal kas/rekening yang dibukukan dalam periode', 'account', cores.map((c) => c.opened), 0));
  rows.push(
    reportRow('t-end', 'KAS DAN SETARA KAS AKHIR PERIODE', 'grandtotal', net.map((v, i) => v + cores[i].begin + cores[i].opened), 0, {
      formula: { plus: ['t-net', 't-begin', ...(hasOpened ? ['t-open'] : [])] },
    }),
  );
  rows.push(reportRow('b-x', '', 'blank', empty));

  rows.push(reportRow('sec-ind', 'REKONSILIASI LABA BERSIH KE KAS DARI AKTIVITAS OPERASI', 'section', empty));
  rows.push(reportRow('ind-ni', 'Laba (rugi) bersih', 'account', cores.map((c) => c.ni), 1));
  const pushIndGroup = (key: string, label: string, pick: (c: CFCore) => Map<string, { label: string; value: number; order: number }>) => {
    rows.push(reportRow('g-' + key, label, 'group', empty, 1));
    const items = mapRows(pick, key, 2);
    rows.push(...(items.length ? items : [reportRow('none-' + key, 'Tidak ada', 'note', empty, 2, { italic: true })]));
    return items;
  };
  const adjRows = pushIndGroup('adj', 'Penyesuaian pos non-kas dan non-operasi:', (c) => c.adj);
  const wcRows = pushIndGroup('wc', 'Perubahan aset dan liabilitas operasi:', (c) => c.wc);
  const adjSum = sumRows(adjRows, n);
  const wcSum = sumRows(wcRows, n);
  const ind = cores.map((c, i) => c.ni + adjSum[i] + wcSum[i]);
  rows.push(
    reportRow('ind-total', 'Kas Bersih dari Aktivitas Operasi (Metode Tidak Langsung)', 'subtotal', ind, 0, {
      formula: { plus: ['ind-ni', ...adjRows.map((r) => r.key), ...wcRows.map((r) => r.key)] },
    }),
  );

  const checks = periods.flatMap((p, i) => [
    {
      label: `Kas akhir sesuai saldo buku besar (${p.label})`,
      ok: isZero(cores[i].begin + cores[i].opened + net[i] - cores[i].end),
      diff: round2(cores[i].begin + cores[i].opened + net[i] - cores[i].end),
    },
    {
      label: `Metode langsung = metode tidak langsung (${p.label})`,
      ok: isZero(ind[i] - tO[i]),
      diff: round2(ind[i] - tO[i]),
    },
  ]);

  const notes: string[] = [];
  if (cores.some((c) => c.nonCash.length)) {
    notes.push('Aktivitas investasi dan pendanaan yang tidak memengaruhi kas:');
    for (let i = 0; i < cores.length; i++) {
      const prefix = n > 1 ? `[${periods[i].label}] ` : '';
      for (const x of cores[i].nonCash) notes.push(`${prefix}${formatDate(x.date)}, ${x.ref}: ${x.description}, ${formatMoney(x.amount)}`);
    }
  }

  return {
    id: 'cash-flow',
    title: 'Laporan Arus Kas',
    subtitle: periodSubtitle(periods),
    columns: periodColumns(periods),
    rows,
    checks,
    notes,
  };
}
