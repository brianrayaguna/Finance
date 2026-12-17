import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Download,
  Ellipsis,
  FileSpreadsheet,
  List,
  Package,
  Printer,
  TriangleAlert,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useExcelExport } from '../hooks/useExcelExport';
import { usePrefs } from '../store/ui';
import { buildReport, periodFlow, positionAt, ratios, type Books, type Ratio } from '../accounting/reports';
import {
  consumerCashFlow,
  type CashFlowBreakdownRow,
  type CashFlowDimension,
  type CashFlowTimeframe,
} from '../accounting/consumer';
import type { Report, Transaction } from '../accounting/types';
import { resolveBounds } from '../accounting/periods';
import { formatDate, formatMoney, formatPercent, formatRatio, periodLabel, round2 } from '../lib/format';
import { Badge, Button, Checkbox, Dots, IconTile, Switch } from '../components/ui/primitives';
import { PeriodPicker, describePeriod, resolvePreset, type PeriodValue } from '../components/ui/PeriodPicker';
import { Segmented } from '../components/ui/Segmented';
import { Menu } from '../components/ui/Popover';
import { Modal } from '../components/ui/Modal';
import { MonarchBarChart } from '../components/charts/MonarchCharts';
import { ReportView } from '../components/report/ReportView';
import { useTopbar } from '../components/layout/TopbarContext';
import { CashFlowDrilldownView } from '../components/reports/CashFlowDrilldownView';
import { TransactionDetailView } from '../components/transactions/TransactionDetailView';
import { SplitTransactionSheet } from '../components/transactions/SplitTransactionSheet';
import { RuleModal } from '../components/transactions/RuleModal';
import { REPORTS, type ReportKey } from '../app/reports';
import '../styles/pages/reports.css';

type ViewTab = 'ringkasan' | ReportKey;
type KpiTone = 'default' | 'pos' | 'neg' | 'warn';
type KpiItem = { label: string; value: string; tone?: KpiTone; money?: boolean };

const PRIMARY_TABS: { key: ViewTab; label: string }[] = [
  { key: 'ringkasan', label: 'Arus Kas' },
  { key: 'laba-rugi', label: 'Laba Rugi' },
  { key: 'neraca', label: 'Posisi Keuangan' },
  { key: 'rasio', label: 'Rasio' },
];

const EXTRA_REPORTS: ReportKey[] = ['arus-kas', 'ekuitas', 'lajur', 'umur-piutang', 'umur-hutang', 'anggaran'];
const AS_OF_REPORTS = new Set<ReportKey>(['neraca', 'umur-piutang', 'umur-hutang']);

const TF_ITEMS: { id: CashFlowTimeframe; label: string }[] = [
  { id: 'monthly', label: 'Bulanan' },
  { id: 'quarterly', label: 'Kuartalan' },
  { id: 'yearly', label: 'Tahunan' },
];

const DIM_ITEMS: { id: CashFlowDimension; label: string }[] = [
  { id: 'category', label: 'KATEGORI' },
  { id: 'group', label: 'GRUP' },
  { id: 'merchant', label: 'MERCHANT' },
];

function rowVal(report: Report | null, key: string, col = 0): number {
  return report?.rows.find((r) => r.key === key)?.values[col] ?? 0;
}

function signedTone(v: number): KpiTone {
  return v > 0.005 ? 'pos' : v < -0.005 ? 'neg' : 'default';
}

function buildReportKpis(
  reportKey: ReportKey,
  report: Report | null,
  ratioList: Ratio[],
  b: Books,
  from: string,
  to: string,
): KpiItem[] {
  switch (reportKey) {
    case 'laba-rugi': {
      const flow = periodFlow(b, from, to);
      const margin = flow.income > 0.005 ? flow.net / flow.income : null;
      return [
        { label: 'Pendapatan', value: formatMoney(flow.income), tone: 'pos', money: true },
        { label: 'Beban', value: formatMoney(flow.expense), tone: 'neg', money: true },
        { label: flow.net < -0.005 ? 'Rugi bersih' : 'Laba bersih', value: formatMoney(flow.net, { sign: 'always' }), tone: signedTone(flow.net), money: true },
        { label: 'Margin bersih', value: margin === null ? '0%' : formatPercent(margin, 0) },
      ];
    }
    case 'neraca': {
      const pos = positionAt(b, to);
      return [
        { label: 'Total aset', value: formatMoney(pos.assets), money: true },
        { label: 'Total liabilitas', value: formatMoney(pos.liabilities), tone: pos.liabilities > 0.005 ? 'neg' : 'default', money: true },
        { label: 'Ekuitas bersih', value: formatMoney(pos.equity), tone: signedTone(pos.equity), money: true },
        { label: 'Kas & setara kas', value: formatMoney(pos.cash), money: true },
      ];
    }
    case 'rasio': {
      let good = 0;
      let warn = 0;
      let bad = 0;
      for (const r of ratioList) {
        if (r.status === 'good') good++;
        else if (r.status === 'warn') warn++;
        else if (r.status === 'bad') bad++;
      }
      return [
        { label: 'Rasio sehat', value: String(good), tone: good > 0 ? 'pos' : 'default' },
        { label: 'Perlu perhatian', value: String(warn), tone: warn > 0 ? 'warn' : 'default' },
        { label: 'Lemah', value: String(bad), tone: bad > 0 ? 'neg' : 'default' },
        { label: 'Total indikator', value: String(ratioList.length) },
      ];
    }
    case 'arus-kas': {
      const op = rowVal(report, 'st-op');
      const inv = rowVal(report, 'st-inv');
      const fin = rowVal(report, 'st-fin');
      const end = rowVal(report, 't-end');
      return [
        { label: 'Aktivitas operasi', value: formatMoney(op, { sign: 'always' }), tone: signedTone(op), money: true },
        { label: 'Aktivitas investasi', value: formatMoney(inv, { sign: 'always' }), tone: signedTone(inv), money: true },
        { label: 'Aktivitas pendanaan', value: formatMoney(fin, { sign: 'always' }), tone: signedTone(fin), money: true },
        { label: 'Kas akhir periode', value: formatMoney(end), money: true },
      ];
    }
    case 'ekuitas': {
      const begin = rowVal(report, 'eq-begin', 4);
      const ni = rowVal(report, 'eq-ni', 4);
      const end = rowVal(report, 'eq-end', 4);
      const delta = round2(end - begin);
      return [
        { label: 'Ekuitas awal', value: formatMoney(begin), money: true },
        { label: 'Laba periode berjalan', value: formatMoney(ni, { sign: 'always' }), tone: signedTone(ni), money: true },
        { label: 'Perubahan bersih', value: formatMoney(delta, { sign: 'always' }), tone: signedTone(delta), money: true },
        { label: 'Ekuitas akhir', value: formatMoney(end), tone: signedTone(end), money: true },
      ];
    }
    case 'umur-piutang':
    case 'umur-hutang': {
      const total = rowVal(report, 't-aging', 0);
      const current = rowVal(report, 't-aging', 1);
      const d1_30 = rowVal(report, 't-aging', 2);
      const over30 = round2(rowVal(report, 't-aging', 3) + rowVal(report, 't-aging', 4) + rowVal(report, 't-aging', 5));
      return [
        { label: reportKey === 'umur-piutang' ? 'Total piutang' : 'Total hutang', value: formatMoney(total), money: true },
        { label: 'Belum jatuh tempo', value: formatMoney(current), tone: current > 0.005 ? 'pos' : 'default', money: true },
        { label: 'Lewat 1–30 hari', value: formatMoney(d1_30), tone: d1_30 > 0.005 ? 'warn' : 'default', money: true },
        { label: 'Lewat > 30 hari', value: formatMoney(over30), tone: over30 > 0.005 ? 'neg' : 'default', money: true },
      ];
    }
    case 'anggaran': {
      const budget = rowVal(report, 't-all', 0);
      const actual = rowVal(report, 't-all', 1);
      const variance = rowVal(report, 't-all', 2);
      const pct = budget > 0.005 ? actual / budget : null;
      return [
        { label: 'Total anggaran', value: formatMoney(budget), money: true },
        { label: 'Realisasi', value: formatMoney(actual), money: true },
        { label: 'Sisa anggaran', value: formatMoney(variance, { sign: 'always' }), tone: signedTone(variance), money: true },
        { label: 'Terpakai', value: pct === null ? '0%' : formatPercent(pct, 0), tone: pct !== null && pct > 1 ? 'neg' : 'default' },
      ];
    }
    case 'lajur': {
      const ns = rowVal(report, 't-sum', 0);
      const lrRev = rowVal(report, 't-sum', 7);
      const lrExp = rowVal(report, 't-sum', 6);
      const ni = round2(lrRev - lrExp);
      const neraca = rowVal(report, 't-final', 8);
      const allOk = !!report?.checks?.every((c) => c.ok);
      return [
        { label: 'Neraca saldo', value: formatMoney(ns), money: true },
        { label: ni < -0.005 ? 'Rugi bersih' : 'Laba bersih', value: formatMoney(ni, { sign: 'always' }), tone: signedTone(ni), money: true },
        { label: 'Total neraca', value: formatMoney(neraca), money: true },
        { label: 'Keseimbangan', value: allOk ? 'Seimbang' : 'Perlu cek', tone: allOk ? 'pos' : 'neg' },
      ];
    }
  }
}

export default function Reports() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const rawR = params.get('r');
  const activeTab: ViewTab = rawR && REPORTS.some((r) => r.key === rawR) ? (rawR as ReportKey) : 'ringkasan';
  const reportPreset = usePrefs((s) => s.reportPreset);
  const [period, setPeriod] = useState<PeriodValue>(() => resolvePreset(reportPreset, b.fyStartMonth, today));
  const [compare, setCompare] = useState(false);

  // State khusus Arus Kas Monarch
  const [cfTf, setCfTf] = useState<CashFlowTimeframe>('monthly');
  const [cfPeriodKey, setCfPeriodKey] = useState<string | undefined>(undefined);
  const [incDim, setIncDim] = useState<CashFlowDimension>('category');
  const [expDim, setExpDim] = useState<CashFlowDimension>('category');
  const [showSavingsRate, setShowSavingsRate] = useState(false);
  const [drilldown, setDrilldown] = useState<{ direction: 'income' | 'expense'; dimension: CashFlowDimension; targetKey: string } | null>(null);
  const [detailTxId, setDetailTxId] = useState<string | null>(null);
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);
  const [ruleSeedTx, setRuleSeedTx] = useState<Transaction | null>(null);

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

  const selectTab = (k: ViewTab) => {
    setDrilldown(null);
    setDetailTxId(null);
    if (k === 'ringkasan') setParams({}, { replace: true });
    else setParams({ r: k }, { replace: true });
  };

  const cfInc = useMemo(
    () => consumerCashFlow(b.data, cfTf, incDim, cfPeriodKey, today),
    [b.data, cfTf, incDim, cfPeriodKey, today],
  );
  const cfExp = useMemo(
    () => consumerCashFlow(b.data, cfTf, expDim, cfPeriodKey, today),
    [b.data, cfTf, expDim, cfPeriodKey, today],
  );
  const cfSelected = cfInc.selected;

  const reportKey: ReportKey | null = activeTab === 'ringkasan' ? null : activeTab;
  const meta = reportKey ? REPORTS.find((r) => r.key === reportKey)! : null;
  const { from, to } = resolveBounds(period, b.entries, today);
  const report = useMemo(
    () => (reportKey && reportKey !== 'rasio' ? buildReport(b, reportKey, from, to, compare && !!meta?.compare) : null),
    [b, reportKey, from, to, compare, meta?.compare],
  );
  const ratioList = useMemo(() => (reportKey === 'rasio' ? ratios(b, { from, to, label: '' }) : []), [b, reportKey, from, to]);
  const checks = report?.checks ?? [];
  const reportKpis = useMemo(
    () => (reportKey ? buildReportKpis(reportKey, report, ratioList, b, from, to) : []),
    [reportKey, report, ratioList, b, from, to],
  );
  const periodHeading = reportKey && AS_OF_REPORTS.has(reportKey) ? `Per ${formatDate(to, 'long')}` : periodLabel(from, to);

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

  const formalMenuItems = [
    { label: 'Laporan Laba Rugi', onSelect: () => selectTab('laba-rugi') },
    { label: 'Posisi Keuangan (Neraca)', onSelect: () => selectTab('neraca') },
    { label: 'Analisis Rasio', onSelect: () => selectTab('rasio') },
    { label: 'Arus Kas PSAK', onSelect: () => selectTab('arus-kas') },
    {
      label: 'Laporan lainnya',
      submenu: EXTRA_REPORTS.filter((k) => k !== 'arus-kas').map((k) => ({
        label: REPORTS.find((r) => r.key === k)?.label ?? k,
        onSelect: () => selectTab(k),
      })),
    },
    { separator: true as const },
    { label: 'Paket Excel lengkap (.xlsx)', icon: FileSpreadsheet, onSelect: () => setPack(true) },
    { label: 'Ekspor transaksi (.xlsx)', icon: List, onSelect: exportTx },
    { label: 'Cetak', icon: Printer, onSelect: () => window.print() },
  ];

  const activeDetailTx = useMemo(
    () => (detailTxId ? b.data.transactions.find((t) => t.id === detailTxId) ?? null : null),
    [detailTxId, b.data.transactions],
  );

  // Konfigurasi Topbar mobile ala Monarch iOS
  useTopbar(
    activeDetailTx || drilldown
      ? {}
      : reportKey && meta
        ? {
            title: meta.label,
            onBack: () => selectTab('ringkasan'),
            backLabel: 'Kembali ke Arus Kas',
            right: (
              <div className="tb-action-pair">
                <button type="button" className="tb-btn" onClick={exportOne} disabled={exporting} aria-label="Unduh Excel">
                  <Download aria-hidden />
                </button>
                <Menu
                  ariaLabel="Menu laporan keuangan"
                  items={formalMenuItems}
                  trigger={(p) => (
                    <button type="button" className="tb-btn" aria-label="Laporan lainnya" {...p}>
                      <Ellipsis aria-hidden />
                    </button>
                  )}
                />
              </div>
            ),
          }
        : {
            title: 'Arus Kas',
            right: (
              <div className="tb-action-pair">
                <Menu
                  ariaLabel="Rentang waktu arus kas"
                  items={TF_ITEMS.map((t) => ({
                    label: t.label,
                    checked: cfTf === t.id,
                    onSelect: () => {
                      setCfTf(t.id);
                      setCfPeriodKey(undefined);
                    },
                  }))}
                  trigger={(p) => (
                    <button type="button" className="tb-btn" aria-label="Rentang waktu" {...p}>
                      <CalendarDays aria-hidden />
                    </button>
                  )}
                />
                <Menu
                  ariaLabel="Laporan keuangan dan ekspor"
                  items={formalMenuItems}
                  trigger={(p) => (
                    <button type="button" className="tb-btn" aria-label="Laporan keuangan dan ekspor" {...p}>
                      <Ellipsis aria-hidden />
                    </button>
                  )}
                />
              </div>
            ),
          },
    [activeDetailTx?.id, drilldown?.targetKey, reportKey, meta?.label, cfTf, exporting],
  );

  // Drill-through ke Detail Transaksi
  if (activeDetailTx) {
    return (
      <>
        <TransactionDetailView
          key={activeDetailTx.id}
          tx={activeDetailTx}
          onBack={() => setDetailTxId(null)}
          onSelectSibling={(other) => setDetailTxId(other.id)}
          onOpenSplit={(t) => setSplitTx(t)}
          onOpenRule={(t) => setRuleSeedTx(t)}
        />
        {splitTx && (
          <SplitTransactionSheet
            key={splitTx.id}
            open
            tx={splitTx}
            onClose={() => setSplitTx(null)}
            onSplitDone={(created) => {
              setSplitTx(null);
              if (created[0]) setDetailTxId(created[0].id);
            }}
            onCreateRuleFrom={(t) => setRuleSeedTx(t)}
          />
        )}
        {ruleSeedTx && <RuleModal key={ruleSeedTx.id} open seedTx={ruleSeedTx} onClose={() => setRuleSeedTx(null)} />}
      </>
    );
  }

  // Drilldown Kategori / Grup / Merchant
  if (drilldown && activeTab === 'ringkasan') {
    return (
      <CashFlowDrilldownView
        data={b.data}
        direction={drilldown.direction}
        dimension={drilldown.dimension}
        targetKey={drilldown.targetKey}
        tf={cfTf}
        selectedKey={cfSelected.key}
        anchorDate={today}
        onChangeTf={(nextTf) => {
          setCfTf(nextTf);
          setCfPeriodKey(undefined);
        }}
        onSelectPeriod={(k) => setCfPeriodKey(k)}
        onBack={() => setDrilldown(null)}
        onSelectTx={(tx) => setDetailTxId(tx.id)}
      />
    );
  }

  const isExtraActive = reportKey !== null && EXTRA_REPORTS.includes(reportKey);
  const extraActiveLabel = isExtraActive && meta ? meta.label : 'Laporan lain';

  return (
    <div className="reports-page">
      {/* Header desktop — disembunyikan pada ponsel agar 100% bersih seperti Monarch iOS */}
      <header className="rep-header no-print">
        <div className="rep-header-left">
          <h1 className="page-title">{activeTab === 'ringkasan' ? 'Arus Kas' : meta?.label ?? 'Laporan'}</h1>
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
            <Menu
              placement="bottom-start"
              ariaLabel="Laporan akuntansi lainnya"
              items={EXTRA_REPORTS.map((k) => {
                const r = REPORTS.find((x) => x.key === k)!;
                return { label: r.label, checked: reportKey === k, onSelect: () => selectTab(k) };
              })}
              trigger={(p) => (
                <button type="button" className={`rep-more-btn${isExtraActive ? ' active' : ''}`} {...p}>
                  <span>{extraActiveLabel}</span>
                  <ChevronDown className="rep-more-chev" aria-hidden />
                </button>
              )}
            />
          </nav>
        </div>

        <div className="rep-header-right">
          {activeTab === 'ringkasan' ? (
            <div className="cf-cadence" role="tablist" aria-label="Rentang waktu arus kas">
              {TF_ITEMS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={cfTf === t.id}
                  className={`cf-cad-btn${cfTf === t.id ? ' active' : ''}`}
                  onClick={() => {
                    setCfTf(t.id);
                    setCfPeriodKey(undefined);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          ) : (
            <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />
          )}

          <Menu
            ariaLabel="Ekspor dan cetak laporan"
            items={[
              { label: 'Unduh laporan ini (.xlsx)', icon: Download, onSelect: exportOne },
              { label: 'Paket laporan lengkap (.xlsx)', icon: FileSpreadsheet, onSelect: () => setPack(true) },
              { label: 'Ekspor transaksi (.xlsx)', icon: List, onSelect: exportTx },
              { separator: true },
              { label: 'Cetak', icon: Printer, onSelect: () => window.print() },
            ]}
            trigger={(p) => (
              <Button size="sm" icon={exporting ? undefined : Download} disabled={exporting} {...p}>
                {exporting ? <Dots /> : 'Unduh'}
              </Button>
            )}
          />
        </div>
      </header>

      {activeTab === 'ringkasan' ? (
        <div className="cf-monarch">
          {/* Grafik Batang Arus Kas penuh tanpa kotak kaku */}
          <section className="cf-hero-chart" aria-label="Grafik pemasukan dan pengeluaran">
            <MonarchBarChart
              mode="cashflow"
              items={cfInc.periods.map((p) => ({
                key: p.key,
                label: p.label,
                shortLabel: p.shortLabel,
                income: p.income,
                expense: p.expense,
              }))}
              selectedKey={cfSelected.key}
              onSelect={(k) => setCfPeriodKey(k)}
              ariaLabel="Grafik arus kas per periode"
            />
          </section>

          {/* Ringkasan Datar ala Monarch iOS: Pemasukan / Pengeluaran / Tabungan */}
          <section className="cf-flat-sec" aria-label="Ringkasan arus kas">
            <h2 className="cf-sec-title">{cfSelected.label}</h2>
            <div className="cf-sum-list">
              <div className="cf-sum-row">
                <span className="cf-sum-lbl">
                  <span className="cf-dot is-inc" aria-hidden />
                  Pemasukan
                </span>
                <strong className="num money-val pos">{formatMoney(cfSelected.income)}</strong>
              </div>
              <div className="cf-sum-row">
                <span className="cf-sum-lbl">
                  <span className="cf-dot is-exp" aria-hidden />
                  Pengeluaran
                </span>
                <strong className="num money-val neg">{formatMoney(cfSelected.expense)}</strong>
              </div>
              <div className="cf-sum-row">
                <span className="cf-sum-lbl">
                  <span className="cf-dot is-sav" aria-hidden />
                  Tabungan
                </span>
                <button
                  type="button"
                  className="cf-sav-btn"
                  onClick={() => setShowSavingsRate((v) => !v)}
                  aria-expanded={showSavingsRate}
                >
                  <strong className={`num money-val cf-sav-dashed${cfSelected.savings < 0 ? ' neg' : ''}`}>
                    {formatMoney(cfSelected.savings, { sign: cfSelected.savings < 0 ? 'auto' : 'never' })}
                  </strong>
                  {showSavingsRate && cfSelected.savingsRate !== null && (
                    <span className="cf-rate-pill num">{Math.round(cfSelected.savingsRate)}% rasio tabungan</span>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Rincian Pemasukan: KATEGORI | GRUP | MERCHANT */}
          <BreakdownSection
            title="Pemasukan"
            tone="inc"
            total={cfSelected.income}
            dimension={incDim}
            onDimension={setIncDim}
            rows={cfInc.incomeBreakdown}
            onPick={(key) => setDrilldown({ direction: 'income', dimension: incDim, targetKey: key })}
          />

          {/* Rincian Pengeluaran: KATEGORI | GRUP | MERCHANT */}
          <BreakdownSection
            title="Pengeluaran"
            tone="exp"
            total={cfSelected.expense}
            dimension={expDim}
            onDimension={setExpDim}
            rows={cfExp.expenseBreakdown}
            onPick={(key) => setDrilldown({ direction: 'expense', dimension: expDim, targetKey: key })}
          />
        </div>
      ) : (
        <div className="cf-formal-wrap">
          <div className="cf-mobile-formal-bar no-print">
            <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => selectTab('ringkasan')} className="cf-formal-back-desk">
              Arus Kas
            </Button>
            <PeriodPicker value={period} onChange={setPeriod} fyStartMonth={b.fyStartMonth} />
            {meta?.compare && (
              <label className="row compare-toggle">
                <Switch checked={compare} onChange={setCompare} label="Bandingkan periode sebelumnya" />
                <span>Bandingkan</span>
              </label>
            )}
          </div>

          <div className="cf-period-bar no-print">
            <div className="cf-period-lead">
              <h2 className="cf-period-title">{periodHeading}</h2>
              {checks.length > 0 &&
                (checks.every((c) => c.ok) ? (
                  <Badge tone="pos" icon={CircleCheck}>
                    Seimbang
                  </Badge>
                ) : (
                  <Link to="/pengaturan/data#integritas" className="badge-link">
                    <Badge tone="neg" icon={TriangleAlert}>
                      {checks.filter((c) => !c.ok).length} uji gagal
                    </Badge>
                  </Link>
                ))}
            </div>
          </div>

          {reportKpis.length > 0 && (
            <section className="cf-kpi-grid" aria-label={`Ringkasan ${meta?.label ?? 'laporan'}`}>
              {reportKpis.map((k) => (
                <div key={k.label} className="card cf-kpi">
                  <strong className={`cf-kpi-val num${k.money ? ' money-val' : ''}${k.tone && k.tone !== 'default' ? ` ${k.tone}` : ''}`}>
                    {k.value}
                  </strong>
                  <span className="cf-kpi-lbl">{k.label}</span>
                </div>
              ))}
            </section>
          )}

          {reportKey === 'rasio' ? (
            <RatiosView list={ratioList} from={from} to={to} entity={b.data.profile.entityName || 'Buku Keuangan'} />
          ) : report ? (
            <ReportView
              report={report}
              entity={b.data.profile.entityName || 'Buku Keuangan'}
              accounts={b.acc}
              onAccount={(id) => nav(`/buku-besar?akun=${id}`)}
            />
          ) : null}
        </div>
      )}

      {pack && <PackModal onClose={() => setPack(false)} initialPeriod={period} />}
    </div>
  );
}

function BreakdownSection({
  title,
  tone,
  total,
  dimension,
  onDimension,
  rows,
  onPick,
}: {
  title: string;
  tone: 'inc' | 'exp';
  total: number;
  dimension: CashFlowDimension;
  onDimension: (d: CashFlowDimension) => void;
  rows: CashFlowBreakdownRow[];
  onPick: (key: string) => void;
}) {
  const maxVal = rows[0]?.amount ?? 0;

  return (
    <section className={`cf-flat-sec is-${tone}`} aria-label={`Rincian ${title.toLowerCase()}`}>
      <div className="cf-bd-head">
        <h2 className="cf-sec-title">{title}</h2>
        <strong className={`num money-val cf-bd-total${tone === 'inc' ? ' pos' : ''}`}>{formatMoney(total)}</strong>
      </div>

      <div className="cf-dim-bar" role="tablist" aria-label={`Kelompokkan ${title.toLowerCase()}`}>
        {DIM_ITEMS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={dimension === d.id}
            className={`cf-dim-pill${dimension === d.id ? ' on' : ''}`}
            onClick={() => onDimension(d.id)}
          >
            {d.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="cf-empty-note">Belum ada {title.toLowerCase()} pada periode ini.</p>
      ) : (
        <div className="cf-bd-list">
          {rows.map((r) => {
            const pctWidth = maxVal > 0 ? Math.max(4, (r.amount / maxVal) * 100) : 0;
            const barStyle: CSSProperties = { width: `${pctWidth}%` };
            return (
              <button key={r.key} type="button" className="cf-bd-row" onClick={() => onPick(r.key)}>
                <div className="cf-bd-top">
                  <span className="cf-bd-left">
                    <IconTile icon={r.icon} color={r.color} round size="xs" />
                    <span className="cf-bd-name truncate">{r.label}</span>
                  </span>
                  <span className="cf-bd-right num">
                    <strong className="money-val">{formatMoney(r.amount)}</strong>
                    <span className="cf-bd-pct">({formatPercent(r.pct / 100, 1)})</span>
                    <ChevronRight className="cf-bd-chev" aria-hidden />
                  </span>
                </div>
                <div className="cf-bd-track" aria-hidden>
                  <span className={`cf-bd-fill is-${tone}`} style={barStyle} />
                </div>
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
    <div className="ratios-stack">
      <div className="paper-head print-only">
        <div className="ph-entity">{entity}</div>
        <div className="ph-title">Analisis Rasio Keuangan</div>
        <div className="ph-period">
          Periode {formatDate(from, 'long')} – {formatDate(to, 'long')}
        </div>
      </div>
      {groups.map((g) => {
        const items = list.filter((r) => r.group === g);
        return (
          <section key={g} className="card mn-card ratio-group-card" aria-label={`Rasio ${g}`}>
            <div className="mn-head">
              <div className="mn-head-inline">
                <h2 className="card-title">{g}</h2>
                <span className="mn-head-sub">{items.length} indikator</span>
              </div>
            </div>
            <div className="mn-body ratio-group-body">
              <div className="ratio-grid">
                {items.map((r) => {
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
          </section>
        );
      })}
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
