import type { ComponentType } from 'react';
import {
  PiggyBank,
  LayoutGrid,
  ChartColumnBig,
  ChartPie,
  Receipt,
  Wallet,
  Target,
  Handshake,
  HeartPulse,
  CalendarClock,
  ChartBarBig,
  CalendarDays,
  Star,
  Flag,
  ChartLine,
  Lightbulb,
  Package,
  Rocket,
  ShieldCheck,
  Sparkles,
  type Glyph,
} from '../../lib/glyphs';
import type { SettingValue, WidgetId } from '../../app/dashboardLayout';
import type { SettingDef, WidgetProps } from './common';
import { BudgetsWidget, CashflowWidget, CompositionWidget, DebtsWidget, HealthWidget, HeroWidget, KpiWidget, RecentWidget, WalletsWidget } from './core';
import { FinanceWidget, FlowWidget, StockComboWidget } from './combo';
import { DailyCashWidget, FavoritesWidget, GoalsWidget, HeatmapWidget, InsightsWidget, IntegrityWidget, TopCatsWidget, UpcomingWidget } from './extra';
import { ReviewWidget } from './ReviewWidget';
import { GettingStartedCard } from '../onboarding/GettingStartedCard';

export const WIDGET_GROUPS = ['Ringkasan', 'Aktivitas', 'Perencanaan', 'Pembukuan'] as const;
export type WidgetGroup = (typeof WIDGET_GROUPS)[number];

export interface WidgetMeta {
  title: string;
  desc: string;
  icon: Glyph;
  group: WidgetGroup;
  settings?: SettingDef[];
  Component: ComponentType<WidgetProps>;
}

const toggle = (key: string, label: string, def: boolean): SettingDef => ({ key, label, type: 'toggle', def });
const choice = (key: string, label: string, def: string, opts: [string, string][]): SettingDef => ({
  key,
  label,
  type: 'choice',
  def,
  options: opts.map(([value, l]) => ({ value, label: l })),
});
const counts = (def: string, vals: string[], label = 'Jumlah') => choice('count', label, def, vals.map((v) => [v, v]));
const months = (def: string) => choice('range', 'Rentang', def, [['6', '6 bulan'], ['12', '12 bulan']]);
const compKind = (label = 'Tampilkan') => choice('kind', label, 'expense', [['expense', 'Beban'], ['revenue', 'Pendapatan']]);
const budgetSort = (label = 'Urutan') => choice('sort', label, 'used', [['used', 'Paling terpakai'], ['code', 'Urutan akun']]);

export const WIDGETS: Record<WidgetId, WidgetMeta> = {
  getting_started: {
    title: 'Mulai cepat',
    desc: 'Checklist persiapan akun, kategori, anggaran, dan target',
    icon: Rocket,
    group: 'Ringkasan',
    Component: GettingStartedCard,
  },
  review: {
    title: 'Ulasan & ringkasan',
    desc: 'Ringkasan mingguan (Web) dan kalender ulasan bulanan (ponsel)',
    icon: Sparkles,
    group: 'Ringkasan',
    Component: ReviewWidget,
  },
  hero: {
    title: 'Kekayaan bersih',
    desc: 'Aset dikurangi liabilitas beserta trennya',
    icon: PiggyBank,
    group: 'Ringkasan',
    settings: [months('12'), toggle('split', 'Tampilkan rincian aset & hutang', false)],
    Component: HeroWidget,
  },
  kpi: {
    title: 'Pengeluaran',
    desc: 'Perbandingan pengeluaran bulan ini, per kategori, dan arus kas 6 bulan',
    icon: LayoutGrid,
    group: 'Ringkasan',
    Component: KpiWidget,
  },
  cashflow: {
    title: 'Pendapatan & beban',
    desc: 'Grafik bulanan (akrual sebagian) beserta laba',
    icon: ChartColumnBig,
    group: 'Ringkasan',
    settings: [months('12'), toggle('net', 'Tampilkan garis laba', true)],
    Component: CashflowWidget,
  },
  composition: {
    title: 'Komposisi',
    desc: 'Porsi beban atau pendapatan per kategori',
    icon: ChartPie,
    group: 'Aktivitas',
    settings: [compKind()],
    Component: CompositionWidget,
  },
  recent: {
    title: 'Transaksi',
    desc: 'Transaksi terbaru, klik untuk mengedit',
    icon: Receipt,
    group: 'Aktivitas',
    settings: [counts('5', ['4', '5', '8'])],
    Component: RecentWidget,
  },
  wallets: {
    title: 'Akun',
    desc: 'Saldo setiap akun dan total likuid',
    icon: Wallet,
    group: 'Ringkasan',
    settings: [toggle('hideZero', 'Sembunyikan saldo nol', false)],
    Component: WalletsWidget,
  },
  budgets: {
    title: 'Anggaran',
    desc: 'Realisasi terhadap batas per kategori',
    icon: Target,
    group: 'Perencanaan',
    settings: [counts('3', ['3', '4', '5', '8']), budgetSort()],
    Component: BudgetsWidget,
  },
  debts: {
    title: 'Hutang & piutang',
    desc: 'Saldo berjalan dan jatuh tempo terdekat',
    icon: Handshake,
    group: 'Perencanaan',
    Component: DebtsWidget,
  },
  health: {
    title: 'Kesehatan keuangan',
    desc: 'Tabungan, dana darurat, hutang, dan likuiditas',
    icon: HeartPulse,
    group: 'Pembukuan',
    Component: HealthWidget,
  },
  upcoming: {
    title: 'Tagihan rutin',
    desc: 'Tagihan hutang & piutang yang akan datang',
    icon: CalendarClock,
    group: 'Perencanaan',
    settings: [
      choice('days', 'Rentang', '30', [['14', '14 hari'], ['30', '30 hari'], ['60', '60 hari']]),
      toggle('receivables', 'Sertakan piutang', true),
    ],
    Component: UpcomingWidget,
  },
  topcats: {
    title: 'Kategori teratas',
    desc: 'Pengeluaran terbesar dan perubahannya',
    icon: ChartBarBig,
    group: 'Aktivitas',
    settings: [counts('5', ['5', '8'])],
    Component: TopCatsWidget,
  },
  heatmap: {
    title: 'Kalender pengeluaran',
    desc: 'Intensitas belanja harian dalam sebulan',
    icon: CalendarDays,
    group: 'Aktivitas',
    Component: HeatmapWidget,
  },
  favorites: {
    title: 'Transaksi favorit',
    desc: 'Catat transaksi rutin dengan sekali klik',
    icon: Star,
    group: 'Aktivitas',
    Component: FavoritesWidget,
  },
  goals: {
    title: 'Target',
    desc: 'Kemajuan menuju tujuan keuangan Anda',
    icon: Flag,
    group: 'Perencanaan',
    Component: GoalsWidget,
  },
  dailycash: {
    title: 'Saldo kas harian',
    desc: 'Pergerakan kas, bank & dompet digital per hari',
    icon: ChartLine,
    group: 'Ringkasan',
    settings: [choice('range', 'Rentang', '60', [['30', '30 hari'], ['60', '60 hari'], ['90', '90 hari']])],
    Component: DailyCashWidget,
  },
  insights: {
    title: 'Wawasan',
    desc: 'Sorotan otomatis: kategori naik, anggaran, tagihan',
    icon: Lightbulb,
    group: 'Ringkasan',
    settings: [counts('5', ['3', '5'])],
    Component: InsightsWidget,
  },
  flow: {
    title: 'Arus kas & komposisi',
    desc: 'Pendapatan-beban bulanan dan porsi per kategori dalam satu kartu bertab',
    icon: ChartColumnBig,
    group: 'Ringkasan',
    settings: [months('12'), toggle('net', 'Tampilkan garis laba', true), compKind('Komposisi menampilkan')],
    Component: FlowWidget,
  },
  finance: {
    title: 'Dompet, anggaran & hutang',
    desc: 'Saldo dompet, realisasi anggaran, dan hutang-piutang dalam satu kartu bertab',
    icon: Wallet,
    group: 'Perencanaan',
    settings: [toggle('hideZero', 'Sembunyikan saldo nol (dompet)', false), counts('5', ['3', '5', '8'], 'Jumlah anggaran'), budgetSort('Urutan anggaran')],
    Component: FinanceWidget,
  },
  integrity: {
    title: 'Integritas buku',
    desc: 'Keseimbangan debit–kredit dan pemeriksaan data',
    icon: ShieldCheck,
    group: 'Pembukuan',
    Component: IntegrityWidget,
  },
  stock: {
    title: 'Persediaan',
    desc: 'Mutasi terbaru, stok rendah, dan ringkasan nilai dalam satu kartu bertab',
    icon: Package,
    group: 'Perencanaan',
    settings: [counts('5', ['3', '5', '8'], 'Jumlah mutasi')],
    Component: StockComboWidget,
  },
};

/** Pengaturan tersimpan digabung dengan nilai bawaan widget. */
export function widgetSettings(id: WidgetId, stored?: Record<string, SettingValue>): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  for (const s of WIDGETS[id].settings ?? []) {
    const v = stored?.[s.key];
    out[s.key] =
      s.type === 'toggle'
        ? typeof v === 'boolean'
          ? v
          : s.def
        : typeof v === 'string' && s.options.some((o) => o.value === v)
          ? v
          : s.def;
  }
  return out;
}
