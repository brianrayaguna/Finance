import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../lib/motion';
import {
  FileSpreadsheet,
  Printer,
  Download,
  List,
  CircleCheck,
  Package,
  TriangleAlert,
  ChevronDown,
  ChevronRight,
  TrendingUp,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { usePrefs } from '../store/ui';
import { buildReport, categoryBreakdown, monthlySeries, ratios, type Ratio } from '../accounting/reports';
import { resolveBounds } from '../accounting/periods';
import { formatDate, formatMoney, formatMonth, formatPercent, formatRatio, periodLabel, round2 } from '../lib/format';
import { Badge, Button, Dots, Switch, Checkbox, EmptyState, IconTile } from '../components/ui/primitives';
import { modKey } from '../lib/layers';
import { PeriodPicker, resolvePreset, type PeriodValue, describePeriod } from '../components/ui/PeriodPicker';
import { Segmented } from '../components/ui/Segmented';
import { Menu } from '../components/ui/Popover';
import { Modal } from '../components/ui/Modal';
import { CashflowChart } from '../components/charts/Charts';
import { ReportView } from '../components/report/ReportView';
import { REPORTS, type ReportKey } from '../app/reports';
import '../styles/pages/reports.css';

type ViewTab = 'ringkasan' | ReportKey;

const PRIMARY_TABS: { key: ViewTab; label: string }[] = [
  { key: 'ringkasan', label: 'Arus Kas' },
  { key: 'laba-rugi', label: 'Laba Rugi' },
  { key: 'neraca', label: 'Posisi Keuangan' },
  { key: 'rasio', label: 'Rasio' },
];

const EXTRA_REPORTS: ReportKey[] = ['arus-kas', 'ekuitas', 'lajur', 'umur-piutang', 'umur-hutang', 'anggaran'];

export default function Reports() {
  const tf = useTransformFrom();
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const rawR = params.get('r');
  const activeTab: ViewTab =
    rawR && REPORTS.some((r) => r.key === rawR) ? (rawR as ReportKey) : 'ringkasan';
  const reportPreset = usePrefs((s) => s.reportPreset);
  const [period, setPeriod] = useState<PeriodValue>(() => resolvePreset(reportPreset, b.fyStartMonth, today));
  const [compare, setCompare] = useState(false);
  const [cadence, setCadence] = useState<'monthly' | 'quarterly'>('monthly');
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

  const reportKey: ReportKey | null = activeTab === 'ringkasan' ? null : activeTab;
  const meta = reportKey ? REPORTS.find((r) => r.key === reportKey)! : null;
  const { from, to } = resolveBounds(period, b.entries, today);
  const report = useMemo(
    () => (reportKey && reportKey !== 'rasio' ? buildReport(b, reportKey, from, to, compare && !!meta?.compare) : null),
    [b, reportKey, from, to, compare, meta?.compare],
  );
  const ratioList = useMemo(() => (reportKey === 'rasio' ? ratios(b, { from, to, label: '' }) : []), [b, reportKey, from, to]);
  const checks = report?.checks ?? [];

  const selectTab = (k: ViewTab) => {
    if (k === 'ringkasan') setParams({}, { replace: true });
    else setParams({ r: k }, { replace: true });
  };

  // Data visual Arus Kas ala Monarch
  const cfSeries = useMemo(() => {
    const raw = monthlySeries(b, today.slice(0, 7), 12, today);
    if (cadence === 'monthly') {
      return raw.map((s) => ({
        ...s,
        full: formatMonth(s.month) + (s.partial ? ' (berjalan)' : ''),
      }));
    }
    const qMap = new Map<string, { label: string; full: string; income: number; expense: number; net: number }>();
    for (const s of raw) {
      const yr = s.month.slice(0, 4);
      const q = Math.floor((Number(s.month.slice(5, 7)) - 1) / 3) + 1;
      const k = `${yr}-Q${q}`;
      const cur = qMap.get(k) ?? { label: `Q${q} ${yr.slice(2)}`, full: `Kuartal ${q} ${yr}`, income: 0, expense: 0, net: 0 };
      cur.income = round2(cur.income + s.income);
      cur.expense = round2(cur.expense + s.expense);
      cur.net = round2(cur.income - cur.expense);
      qMap.set(k, cur);
    }
    return [...qMap.values()];
  }, [b, today, cadence]);

  const revBreak = useMemo(() => categoryBreakdown(b, from, to, 'revenue'), [b, from, to]);
  const expBreak = useMemo(() => categoryBreakdown(b, from, to, 'expense'), [b, from, to]);
  const totalSavings = round2(revBreak.total - expBreak.total);
  const savingsRate = revBreak.total > 0.005 ? totalSavings / revBreak.total : null;

  const exportOne = () =>
    runExport(async ({ exportReports, exportRatios }) => {
      if (reportKey === 'rasio') await exportRatios(b, ratioList, { from, to });
      else if (report && meta) await exportReports(b, [report], `${meta.label} ${describePeriod(period)}`);
      else {
        const lr = buildReport(b, 'laba-rugi', from, to, false);
        const ak = buildReport(b, 'arus-kas', from, to, false);
        const list = [lr, ak].filter((x): x is NonNullable<typeof x> => Boolean(x));
        if (list.length) await exportReports(b, list, `Arus Kas & Laba Rugi ${describePeriod(period)}`);
      }
    });

  const exportTx = () =>
    runExport(async ({ exportTransactions }) => {
      const rows = b.data.transactions.filter((t) => t.date >= from && t.date <= to).sort((x, y) => y.date.localeCompare(x.date));
      await exportTransactions(b, rows, { from, to });
    });

  const isExtraActive = reportKey !== null && EXTRA_REPORTS.includes(reportKey);
  const extraActiveLabel = isExtraActive && meta ? meta.label : 'Laporan lain';

  return (
    <div className="reports-page">
      <header className="rep-header no-print">
        <div className="rep-header-left">
          <h1 className="page-title">Laporan</h1>
          <nav className="mn-inline-tabs" role="tablist" aria-label="Jenis laporan">
            {PRIMARY_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                className={`mn-inline-tab${activeTab === t.key ? ' active' : ''}`}
                onClick={() => selectTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <Menu
            placement="bottom-start"
            minWidth={220}
            items={EXTRA_REPORTS.map((k) => {
              const r = REPORTS.find((x) => x.key === k)!;
              return {
                label: r.label,
                icon: r.icon,
                checked: activeTab === k,
                onSelect: () => selectTab(k),
              };
            })}
            trigger={(p) => (
              <button type="button" className={`rep-more-btn${isExtraActive ? ' active' : ''}`} {...p}>
                <span>{extraActiveLabel}</span>
                <ChevronDown aria-hidden />
              </button>
            )}
          />
        </div>

        <div className="rep-header-right">
          <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />
          <Menu
            placement="bottom-end"
            minWidth={230}
            items={[
              {
                label: meta ? `${meta.label} (.xlsx)` : 'Arus Kas & Laba Rugi (.xlsx)',
                icon: FileSpreadsheet,
                onSelect: exportOne,
              },
              { label: 'Daftar transaksi (.xlsx)', icon: List, onSelect: exportTx },
              { label: 'Paket laporan lengkap…', icon: Package, onSelect: () => setPack(true) },
              { separator: true },
              { label: 'Cetak', icon: Printer, kbd: modKey('P'), onSelect: () => window.print() },
            ]}
            trigger={(p) => (
              <Button size="sm" variant="primary" icon={exporting ? undefined : Download} disabled={exporting} {...p}>
                {exporting ? <Dots /> : 'Unduh'}
              </Button>
            )}
          />
        </div>
      </header>

      <AnimatePresence mode="wait">
        {activeTab === 'ringkasan' ? (
          <motion.div
            key={'ringkasan' + from + to + cadence}
            className="cf-wrap"
            initial={{ opacity: 0, transform: tf('translateY(6px)', 'translateY(0px)') }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <section className="card mn-card cf-chart-card" aria-label="Grafik tren arus kas">
              <div className="mn-head">
                <div className="mn-head-inline">
                  <h2 className="card-title">Arus kas</h2>
                  <span className="mn-head-sub">
                    {cadence === 'monthly' ? '12 bulan terakhir' : 'Per kuartal'}
                  </span>
                </div>
                <div className="cf-chart-tools">
                  <div className="cf-cadence" role="tablist" aria-label="Interval grafik arus kas">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cadence === 'monthly'}
                      className={`cf-cad-btn${cadence === 'monthly' ? ' active' : ''}`}
                      onClick={() => setCadence('monthly')}
                    >
                      Bulanan
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cadence === 'quarterly'}
                      className={`cf-cad-btn${cadence === 'quarterly' ? ' active' : ''}`}
                      onClick={() => setCadence('quarterly')}
                    >
                      Kuartalan
                    </button>
                  </div>
                </div>
              </div>
              <div className="mn-body cf-chart-body">
                <CashflowChart data={cfSeries} height={240} showNet />
              </div>
            </section>

            <div className="cf-period-bar">
              <h2 className="cf-period-title">{periodLabel(from, to)}</h2>
              <Link to="/transaksi" className="cf-tx-link">
                Lihat transaksi <ChevronRight aria-hidden />
              </Link>
            </div>

            <section className="cf-kpi-grid" aria-label="Ringkasan periode">
              <div className="card cf-kpi">
                <strong className="cf-kpi-val num money-val pos">{formatMoney(revBreak.total)}</strong>
                <span className="cf-kpi-lbl">Pemasukan</span>
              </div>
              <div className="card cf-kpi">
                <strong className="cf-kpi-val num money-val neg">{formatMoney(expBreak.total)}</strong>
                <span className="cf-kpi-lbl">Pengeluaran</span>
              </div>
              <div className="card cf-kpi">
                <strong className={`cf-kpi-val num money-val${totalSavings > 0.005 ? ' pos' : totalSavings < -0.005 ? ' neg' : ''}`}>
                  {formatMoney(totalSavings, { sign: 'always' })}
                </strong>
                <span className="cf-kpi-lbl">Total tabungan</span>
              </div>
              <div className="card cf-kpi">
                <strong className="cf-kpi-val num">
                  {savingsRate === null ? '0%' : formatPercent(savingsRate, 0)}
                </strong>
                <span className="cf-kpi-lbl">Rasio tabungan</span>
              </div>
            </section>

            <CategoryFillCard
              title="Pemasukan"
              tone="inc"
              total={revBreak.total}
              items={revBreak.list}
              onPick={(id) => nav(`/transaksi?kategori=${id}`)}
            />

            <CategoryFillCard
              title="Pengeluaran"
              tone="exp"
              total={expBreak.total}
              items={expBreak.list}
              onPick={(id) => nav(`/transaksi?kategori=${id}`)}
            />
          </motion.div>
        ) : (
          <motion.div
            key={activeTab + from + to + compare}
            className="report-main"
            initial={{ opacity: 0, transform: tf('translateY(6px)', 'translateY(0px)') }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {((meta?.compare ?? false) || checks.length > 0) && (
              <div className="report-controls card no-print">
                {meta?.compare && (
                  <label className="row compare-toggle">
                    <Switch checked={compare} onChange={setCompare} label="Bandingkan periode" />
                    <span>Bandingkan periode sebelumnya</span>
                  </label>
                )}
                <span className="spacer" />
                {checks.length === 0 ? null : checks.every((c) => c.ok) ? (
                  <Badge tone="pos" icon={CircleCheck}>
                    Seimbang
                  </Badge>
                ) : (
                  <Link to="/pengaturan/data#integritas" className="badge-link">
                    <Badge tone="neg" icon={TriangleAlert}>
                      {checks.filter((c) => !c.ok).length} uji keseimbangan gagal — periksa di Pengaturan
                    </Badge>
                  </Link>
                )}
              </div>
            )}

            {reportKey === 'rasio' ? (
              <RatiosView list={ratioList} from={from} to={to} entity={b.data.profile.entityName} />
            ) : report ? (
              <ReportView report={report} entity={b.data.profile.entityName || 'Buku Keuangan'} onAccount={(id) => nav(`/buku-besar?akun=${id}`)} />
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {pack && <PackModal onClose={() => setPack(false)} initialPeriod={period} />}
    </div>
  );
}

function CategoryFillCard({
  title,
  tone,
  total,
  items,
  onPick,
}: {
  title: string;
  tone: 'inc' | 'exp';
  total: number;
  items: ReturnType<typeof categoryBreakdown>['list'];
  onPick: (id: string) => void;
}) {
  const maxVal = items[0]?.value ?? 0;
  return (
    <section className={`card mn-card cf-cat-card is-${tone}`} aria-label={`Rincian ${title.toLowerCase()}`}>
      <div className="mn-head">
        <div className="mn-head-inline">
          <h2 className="card-title">{title}</h2>
          <span className="mn-head-sub">{items.length} kategori</span>
        </div>
        <strong className={`cf-cat-total num money-val${tone === 'inc' ? ' pos' : ''}`}>
          {formatMoney(total)}
        </strong>
      </div>

      {items.length === 0 ? (
        <EmptyState
          compact
          icon={TrendingUp}
          title={`Belum ada ${title.toLowerCase()}`}
          text={`Catatan ${title.toLowerCase()} pada periode ini akan tampil di sini.`}
        />
      ) : (
        <div className="cf-bar-list">
          {items.map((c) => {
            const widthPct = maxVal > 0 ? Math.max(2, (c.value / maxVal) * 100) : 0;
            return (
              <button key={c.account.id} type="button" className="cf-bar-row" onClick={() => onPick(c.account.id)}>
                <svg className="cf-bar-fill" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
                  <rect x="0" y="0" width={widthPct} height="10" rx="1" />
                </svg>
                <span className="cf-bar-left">
                  <IconTile icon={c.account.icon} color={c.account.color} size="xs" />
                  <span className="cf-bar-name truncate">{c.account.name}</span>
                </span>
                <span className="cf-bar-right num">
                  <strong className="money-val">{formatMoney(c.value)}</strong>
                  <span className="cf-bar-pct">({formatPercent(c.share, 1)})</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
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
