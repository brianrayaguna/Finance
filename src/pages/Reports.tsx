import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../lib/motion';
import { SlidePill } from '../components/ui/SlidePill';
import {
  FileSpreadsheet,
  Printer,
  Download,
  List,
  CircleCheck,
  Package,
  TriangleAlert,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { usePrefs } from '../store/ui';
import { buildReport, ratios, type Ratio } from '../accounting/reports';
import { resolveBounds } from '../accounting/periods';
import { formatDate, formatRatio, periodLabel } from '../lib/format';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, Button, Dots, Switch, Checkbox } from '../components/ui/primitives';
import { modKey } from '../lib/layers';
import { PeriodPicker, resolvePreset, type PeriodValue, describePeriod } from '../components/ui/PeriodPicker';
import { Segmented } from '../components/ui/Segmented';
import { Modal } from '../components/ui/Modal';
import { ReportView } from '../components/report/ReportView';
import { REPORTS, type ReportKey } from '../app/reports';
import '../styles/pages/reports.css';

export default function Reports() {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const key = (REPORTS.find((r) => r.key === params.get('r'))?.key ?? 'laba-rugi') as ReportKey;
  const reportPreset = usePrefs((s) => s.reportPreset);
  const [period, setPeriod] = useState<PeriodValue>(() => resolvePreset(reportPreset, b.fyStartMonth, today));
  const [compare, setCompare] = useState(false);
  const { exporting, run: runExport } = useExcelExport();
  const [pack, setPack] = useState(params.get('ekspor') === '1');

  useEffect(() => {
    if (params.get('ekspor') === '1') {
      setPack(true);
      const p = new URLSearchParams(params);
      p.delete('ekspor');
      setParams(p, { replace: true });
    }
  }, [params, setParams]);

  const meta = REPORTS.find((r) => r.key === key)!;
  const { from, to } = resolveBounds(period, b.entries, today);
  const report = useMemo(() => buildReport(b, key, from, to, compare && meta.compare), [b, key, from, to, compare, meta.compare]);
  const ratioList = useMemo(() => (key === 'rasio' ? ratios(b, { from, to, label: '' }) : []), [b, key, from, to]);
  const checks = report?.checks ?? [];

  const select = (k: ReportKey) => setParams({ r: k }, { replace: true });

  const exportOne = () =>
    runExport(async ({ exportReports, exportRatios }) => {
      if (key === 'rasio') await exportRatios(b, ratioList, { from, to });
      else if (report) await exportReports(b, [report], `${meta.label} ${describePeriod(period)}`);
    });

  /** Daftar transaksi periode terpilih (sebelumnya diunduh dari halaman Transaksi). */
  const exportTx = () =>
    runExport(async ({ exportTransactions }) => {
      const rows = b.data.transactions.filter((t) => t.date >= from && t.date <= to).sort((x, y) => y.date.localeCompare(x.date));
      await exportTransactions(b, rows, { from, to });
    });

  return (
    <div className="reports-page">
      <PageHeader
        title="Laporan Keuangan"
        subtitle={`${b.data.profile.entityName || 'Buku keuangan'}, ${periodLabel(from, to)}`}
        toolbar={<PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />}
        primaryAction={{
          label: 'Unduh',
          icon: Download,
          busy: exporting,
          menu: [
            { label: `${meta.label} (.xlsx)`, icon: FileSpreadsheet, onSelect: exportOne },
            { label: 'Daftar transaksi (.xlsx)', icon: List, onSelect: exportTx },
            { label: 'Paket laporan lengkap…', icon: Package, onSelect: () => setPack(true) },
            { separator: true },
            { label: 'Cetak', icon: Printer, kbd: modKey('P'), onSelect: () => window.print() },
          ],
        }}
        tabs={<PageTabs value={key} onChange={select} ariaLabel="Jenis laporan" tabs={REPORTS.map((r) => ({ value: r.key, label: r.label }))} />}
      />

      <div className="reports-layout">
        <nav className="card report-nav no-print" data-pill-root>
          {REPORTS.map((r) => (
            <button key={r.key} type="button" className={`rn-item${r.key === key ? ' active' : ''}`} onClick={() => select(r.key)}>
              {r.key === key && <SlidePill group="rn-pill" className="rn-pill" />}
              <r.icon />
              <span className="col grow">
                <span className="rn-label">{r.label}</span>
                <span className="rn-desc truncate">{r.desc}</span>
              </span>
            </button>
          ))}
        </nav>

        <section className="report-main">
          {(meta.compare || checks.length > 0) && (
            <div className="report-controls card no-print">
              {meta.compare && (
                <label className="row compare-toggle">
                  <Switch checked={compare} onChange={setCompare} label="Bandingkan periode" />
                  <span>Bandingkan dengan periode sebelumnya</span>
                </label>
              )}
              <span className="spacer" />
              {checks.length === 0 ? null : checks.every((c) => c.ok) ? (
                <Badge tone="pos" icon={CircleCheck}>
                  Semua uji keseimbangan lolos
                </Badge>
              ) : (
                <Link to="/pengaturan/data#integritas" className="badge-link">
                  <Badge tone="neg" icon={TriangleAlert}>
                    {checks.filter((c) => !c.ok).length} uji keseimbangan gagal. Periksa integritas buku di Pengaturan.
                  </Badge>
                </Link>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div key={key + from + to + compare} initial={{ opacity: 0, transform: tf('translateY(8px)', 'translateY(0px)') }} animate={{ opacity: 1, transform: 'translateY(0px)' }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {key === 'rasio' ? (
                <RatiosView list={ratioList} from={from} to={to} entity={b.data.profile.entityName} />
              ) : report ? (
                <ReportView report={report} entity={b.data.profile.entityName || 'Buku Keuangan'} onAccount={(id) => nav(`/buku-besar?akun=${id}`)} />
              ) : null}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>
      {pack && <PackModal onClose={() => setPack(false)} initialPeriod={period} />}
    </div>
  );
}

const RATIO_STATUS = {
  good: ['pos', 'Sehat'],
  warn: ['warn', 'Perlu perhatian'],
  bad: ['neg', 'Lemah'],
  na: ['default', 'Tidak tersedia'],
} as const;

function RatiosView({ list, from, to, entity }: { list: Ratio[]; from: string; to: string; entity: string }) {
  const groups = [...new Set(list.map((r) => r.group))];
  return (
    <div className="paper ratios-paper">
      <div className="paper-head">
        <div className="ph-entity">{entity}</div>
        <div className="ph-title">Analisis Rasio Keuangan</div>
        <div className="ph-period">
          Periode {formatDate(from, 'long')} – {formatDate(to, 'long')}
        </div>
      </div>
      {groups.map((g) => (
        <div key={g} className="ratio-group">
          <h2>{g}</h2>
          <div className="ratio-grid">
            {list
              .filter((r) => r.group === g)
              .map((r) => {
                const [tone, label] = RATIO_STATUS[r.status];
                return (
                  <div key={r.name} className={`ratio-card st-${r.status}`}>
                    <div className="row rc-head">
                      <span className="rc-name">{r.name}</span>
                      <Badge tone={tone} dot>
                        {label}
                      </Badge>
                    </div>
                    <div className="rc-value num">{formatRatio(r.value, r.unit)}</div>
                    <div className="rc-formula">{r.formula}</div>
                    <div className="rc-bench">Acuan {r.benchmark}</div>
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

const PACK_GROUPS: [string, [string, string][]][] = [
  ['Laporan utama', [['laba-rugi', 'Laporan Laba Rugi'], ['neraca', 'Laporan Posisi Keuangan'], ['arus-kas', 'Laporan Arus Kas'], ['ekuitas', 'Laporan Perubahan Ekuitas']]],
  ['Analisis', [['rasio', 'Analisis Rasio Keuangan'], ['anggaran', 'Anggaran vs Realisasi'], ['umur-piutang', 'Umur Piutang'], ['umur-hutang', 'Umur Hutang']]],
  ['Pembukuan', [['neraca-saldo', 'Neraca Saldo'], ['lajur', 'Neraca Lajur'], ['jurnal', 'Jurnal Umum'], ['penutup', 'Jurnal Penutup'], ['buku-besar', 'Buku Besar']]],
  ['Data', [['transaksi', 'Daftar Transaksi'], ['aset', 'Daftar Aset Tetap'], ['bagan-akun', 'Bagan Akun']]],
];
const ALL_PACK_KEYS = PACK_GROUPS.flatMap(([, items]) => items.map(([k]) => k));
const MAIN_PACK_KEYS = PACK_GROUPS[0][1].map(([k]) => k);

function PackModal({ onClose, initialPeriod }: { onClose: () => void; initialPeriod: PeriodValue }) {
  const b = useBooks();
  const today = useToday();
  const [period, setPeriod] = useState(initialPeriod);
  const [compare, setCompare] = useState(true);
  const [sel, setSel] = useState<Set<string>>(() => new Set(ALL_PACK_KEYS));
  const { exporting: busy, run: runExport } = useExcelExport();
  const [mode, setMode] = useState<'all' | 'main'>('all');

  const setPreset = (m: 'all' | 'main') => {
    setMode(m);
    setSel(new Set(m === 'all' ? ALL_PACK_KEYS : MAIN_PACK_KEYS));
  };

  const run = async () => {
    const ok = await runExport(({ exportPackage }) => {
      const { from, to } = resolveBounds(period, b.entries, today);
      return exportPackage(b, { from, to, compare, include: sel });
    });
    if (ok) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Paket Laporan Keuangan"
      subtitle="Satu berkas Excel berisi sampul, daftar isi, dan laporan dengan rumus aktif"
      icon={<span className="xls-badge"><FileSpreadsheet /></span>}
      footer={
        <>
          <span className="hint">
            <Package size={14} /> {sel.size} lembar dipilih
          </span>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" icon={busy ? undefined : Download} onClick={run} disabled={busy || sel.size === 0}>
            {busy ? <Dots /> : 'Unduh .xlsx'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row pack-controls">
          <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />
          <label className="row compare-toggle">
            <Switch checked={compare} onChange={setCompare} label="Komparatif" />
            <span>Kolom komparatif periode sebelumnya</span>
          </label>
          <span className="spacer" />
          <Segmented
            size="sm"
            value={mode}
            onChange={setPreset}
            options={[
              { value: 'all', label: 'Lengkap' },
              { value: 'main', label: 'Laporan utama' },
            ]}
          />
        </div>
        <div className="pack-grid">
          {PACK_GROUPS.map(([group, items]) => (
            <div key={group} className="pack-group">
              <div className="label-caps">{group}</div>
              {items.map(([k, label]) => (
                <label key={k} className="pack-item">
                  <Checkbox
                    checked={sel.has(k)}
                    onChange={(v) =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (v) n.add(k);
                        else n.delete(k);
                        return n;
                      })
                    }
                    label={label}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
