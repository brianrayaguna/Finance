/*
 * Model tata letak dasbor yang dapat disesuaikan.
 * Disimpan di preferensi (localStorage) dan ikut dalam berkas cadangan.
 * Modul ini murni (tanpa React) agar mudah diuji.
 */

export type WidgetId =
  | 'getting_started'
  | 'review'
  | 'hero'
  | 'kpi'
  | 'cashflow'
  | 'composition'
  | 'recent'
  | 'wallets'
  | 'budgets'
  | 'debts'
  | 'health'
  | 'upcoming'
  | 'topcats'
  | 'heatmap'
  | 'favorites'
  | 'goals'
  | 'dailycash'
  | 'insights'
  | 'integrity'
  | 'stock'
  | 'flow'
  | 'finance';

export type DashColumn = 'left' | 'right';

/** s = 1/3 lebar, m = 1/2, l = 2/3, xl = penuh (grid 12 kolom) */
export type WidgetSize = 's' | 'm' | 'l' | 'xl';

export const SIZE_COLS: Record<WidgetSize, number> = { s: 4, m: 6, l: 8, xl: 12 };
export const SIZE_LABEL: Record<WidgetSize, string> = { s: 'Kecil', m: 'Sedang', l: 'Lebar', xl: 'Penuh' };

export type KpiMetric =
  | 'income'
  | 'expense'
  | 'net'
  | 'cash'
  | 'savingsRate'
  | 'investments'
  | 'assets'
  | 'liabilities'
  | 'receivables'
  | 'budgetLeft';

export const KPI_LABEL: Record<KpiMetric, string> = {
  income: 'Pemasukan',
  expense: 'Pengeluaran',
  net: 'Selisih bulan ini',
  cash: 'Total saldo',
  savingsRate: 'Tingkat tabungan',
  investments: 'Investasi',
  assets: 'Aset',
  liabilities: 'Hutang',
  receivables: 'Piutang',
  budgetLeft: 'Sisa anggaran',
};

export type SettingValue = string | number | boolean;

export interface DashLayout {
  /** Widget yang tampil, sesuai urutan. Widget yang tidak ada di sini tersembunyi. */
  order: WidgetId[];
  /** Penempatan kolom kiri/kanan pada dasbor masonry 2 kolom (Web). */
  columns?: Partial<Record<WidgetId, DashColumn>>;
  sizes: Partial<Record<WidgetId, WidgetSize>>;
  settings: Partial<Record<WidgetId, Record<string, SettingValue>>>;
  /** Isi empat kartu angka utama */
  kpi: KpiMetric[];
}

/** Ukuran yang diizinkan & bawaan per widget. Urutan array = urutan pilihan di UI. */
export const WIDGET_SIZES: Record<WidgetId, { sizes: WidgetSize[]; def: WidgetSize }> = {
  getting_started: { sizes: ['m'], def: 'm' },
  review: { sizes: ['m'], def: 'm' },
  hero: { sizes: ['m', 'l', 'xl'], def: 'm' },
  kpi: { sizes: ['m', 'l', 'xl'], def: 'm' },
  cashflow: { sizes: ['m', 'l', 'xl'], def: 'l' },
  composition: { sizes: ['s', 'm'], def: 's' },
  recent: { sizes: ['m', 'l', 'xl'], def: 'l' },
  wallets: { sizes: ['s', 'm'], def: 's' },
  budgets: { sizes: ['s', 'm', 'l'], def: 's' },
  debts: { sizes: ['s', 'm'], def: 's' },
  health: { sizes: ['s', 'm'], def: 's' },
  upcoming: { sizes: ['s', 'm', 'l'], def: 's' },
  topcats: { sizes: ['s', 'm', 'l'], def: 'm' },
  heatmap: { sizes: ['s', 'm'], def: 's' },
  favorites: { sizes: ['s', 'm', 'l', 'xl'], def: 'm' },
  goals: { sizes: ['s', 'm', 'l'], def: 'm' },
  dailycash: { sizes: ['m', 'l', 'xl'], def: 'l' },
  insights: { sizes: ['s', 'm', 'l'], def: 'm' },
  integrity: { sizes: ['s', 'm'], def: 's' },
  stock: { sizes: ['s', 'm', 'l'], def: 'm' },
  flow: { sizes: ['m', 'l', 'xl'], def: 'l' },
  finance: { sizes: ['s', 'm'], def: 's' },
};

/** Kolom bawaan tiap widget pada dasbor masonry 2 kolom ala Monarch. */
export const DEFAULT_COLUMN: Record<WidgetId, DashColumn> = {
  getting_started: 'left',
  review: 'left',
  hero: 'left',
  budgets: 'left',
  goals: 'left',
  wallets: 'left',
  debts: 'left',
  finance: 'left',
  health: 'left',
  integrity: 'left',
  kpi: 'right',
  recent: 'right',
  upcoming: 'right',
  cashflow: 'right',
  flow: 'right',
  composition: 'right',
  topcats: 'right',
  heatmap: 'right',
  favorites: 'right',
  dailycash: 'right',
  insights: 'right',
  stock: 'right',
};

/** Widget utama Monarch yang tampil di dua kolom inti modal Sesuaikan. */
export const CORE_WIDGETS: readonly WidgetId[] = [
  'getting_started',
  'review',
  'hero',
  'budgets',
  'goals',
  'kpi',
  'recent',
  'upcoming',
  'wallets',
  'insights',
];

export const ALL_WIDGETS = Object.keys(WIDGET_SIZES) as WidgetId[];
export const ALL_KPI = Object.keys(KPI_LABEL) as KpiMetric[];
export const DEFAULT_KPI: KpiMetric[] = ['income', 'expense', 'net', 'cash'];

export type PresetId = 'lengkap' | 'sederhana' | 'akuntan';

export const PRESETS: Record<
  PresetId,
  {
    name: string;
    desc: string;
    order: WidgetId[];
    columns?: Partial<Record<WidgetId, DashColumn>>;
    sizes?: Partial<Record<WidgetId, WidgetSize>>;
    kpi: KpiMetric[];
  }
> = {
  lengkap: {
    name: 'Monarch',
    desc: 'Ringkasan berkala, kekayaan bersih, pengeluaran, anggaran, transaksi, tagihan rutin, dan target',
    order: ['getting_started', 'review', 'hero', 'kpi', 'budgets', 'recent', 'upcoming', 'goals'],
    columns: {
      getting_started: 'left',
      review: 'left',
      hero: 'left',
      budgets: 'left',
      goals: 'left',
      kpi: 'right',
      recent: 'right',
      upcoming: 'right',
    },
    sizes: { getting_started: 'm', review: 'm', hero: 'm', kpi: 'm', budgets: 'm', recent: 'm', upcoming: 'm', goals: 'm' },
    kpi: DEFAULT_KPI,
  },
  sederhana: {
    name: 'Harian',
    desc: 'Untuk pemakaian harian: saldo, favorit, anggaran, dan tagihan',
    order: ['hero', 'kpi', 'favorites', 'recent', 'finance', 'upcoming', 'goals'],
    sizes: { favorites: 'xl', recent: 'l', finance: 's', upcoming: 'm', goals: 'm' },
    kpi: ['income', 'expense', 'cash', 'budgetLeft'],
  },
  akuntan: {
    name: 'Analisis lengkap',
    desc: 'Fokus laporan: laba, posisi, rasio, arus kas harian, persediaan, dan integritas buku',
    order: ['kpi', 'cashflow', 'health', 'dailycash', 'integrity', 'topcats', 'insights', 'stock', 'composition', 'debts', 'upcoming'],
    sizes: { kpi: 'xl', cashflow: 'l', health: 's', dailycash: 'l', integrity: 's', topcats: 'm', insights: 'm', stock: 'm', composition: 's', debts: 's', upcoming: 's' },
    kpi: ['net', 'assets', 'liabilities', 'cash'],
  },
};

export function presetLayout(id: PresetId): DashLayout {
  const p = PRESETS[id];
  return {
    order: [...p.order],
    ...(p.columns ? { columns: { ...p.columns } } : {}),
    sizes: { ...(p.sizes ?? {}) },
    settings: {},
    kpi: [...p.kpi],
  };
}

export const defaultLayout = (): DashLayout => presetLayout('lengkap');

export function sizeOf(l: DashLayout, id: WidgetId): WidgetSize {
  const s = l.sizes[id];
  return s && WIDGET_SIZES[id].sizes.includes(s) ? s : WIDGET_SIZES[id].def;
}

export function columnOf(l: DashLayout, id: WidgetId): DashColumn {
  const c = l.columns?.[id];
  return c === 'left' || c === 'right' ? c : DEFAULT_COLUMN[id];
}

export function splitColumns(l: DashLayout, order: readonly WidgetId[] = l.order): { left: WidgetId[]; right: WidgetId[] } {
  const left: WidgetId[] = [];
  const right: WidgetId[] = [];
  for (const id of order) {
    if (columnOf(l, id) === 'left') left.push(id);
    else right.push(id);
  }
  return { left, right };
}

const LEGACY_DEFAULT_ORDER = ['hero', 'kpi', 'cashflow', 'composition', 'recent', 'wallets', 'budgets', 'debts', 'health'];
const LEGACY_V2_ORDER = ['hero', 'kpi', 'flow', 'health', 'recent', 'finance', 'stock'];
const LEGACY_V3_ORDER = ['hero', 'kpi', 'flow', 'health', 'recent', 'finance'];
const LEGACY_V4_ORDER = ['kpi', 'hero', 'recent', 'topcats', 'flow', 'upcoming'];
const LEGACY_V5_ORDER = ['budgets', 'kpi', 'hero', 'recent', 'goals', 'upcoming'];

function sameDefaultKpi(kpi: unknown): boolean {
  return !Array.isArray(kpi) || (kpi.length === DEFAULT_KPI.length && kpi.every((k, i) => k === DEFAULT_KPI[i]));
}

function isLegacyDefault(r: Partial<DashLayout>): boolean {
  if (!Array.isArray(r.order) || Object.keys(r.settings ?? {}).length !== 0 || !sameDefaultKpi(r.kpi)) return false;
  if (
    r.order.length === LEGACY_DEFAULT_ORDER.length &&
    r.order.every((id, i) => id === LEGACY_DEFAULT_ORDER[i]) &&
    Object.keys(r.sizes ?? {}).length === 0
  ) {
    return true;
  }
  const sizes = r.sizes ?? {};
  if (
    r.order.length === LEGACY_V5_ORDER.length &&
    r.order.every((id, i) => id === LEGACY_V5_ORDER[i]) &&
    !r.columns &&
    Object.keys(sizes).length === 6 &&
    LEGACY_V5_ORDER.every((id) => sizes[id as WidgetId] === 'm')
  ) {
    return true;
  }
  if (
    r.order.length === LEGACY_V4_ORDER.length &&
    r.order.every((id, i) => id === LEGACY_V4_ORDER[i]) &&
    Object.keys(sizes).length === 4 &&
    sizes.recent === 'm' &&
    sizes.topcats === 'm' &&
    sizes.flow === 'l' &&
    sizes.upcoming === 's'
  ) {
    return true;
  }
  if (
    r.order.length === LEGACY_V3_ORDER.length &&
    r.order.every((id, i) => id === LEGACY_V3_ORDER[i]) &&
    Object.keys(sizes).length === 4 &&
    sizes.flow === 'l' &&
    sizes.health === 's' &&
    sizes.recent === 'l' &&
    sizes.finance === 's'
  ) {
    return true;
  }
  return (
    r.order.length === LEGACY_V2_ORDER.length &&
    r.order.every((id, i) => id === LEGACY_V2_ORDER[i]) &&
    Object.keys(sizes).length === 5 &&
    sizes.flow === 'l' &&
    sizes.health === 's' &&
    sizes.recent === 'l' &&
    sizes.finance === 's' &&
    sizes.stock === 'm'
  );
}

/** Membersihkan tata letak dari penyimpanan/cadangan: id tak dikenal, duplikat, ukuran & KPI tidak valid. */
export function sanitizeLayout(raw: unknown): DashLayout {
  const d = defaultLayout();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<DashLayout>;
  if (isLegacyDefault(r)) return d;
  const known = new Set<string>(ALL_WIDGETS);
  const order: WidgetId[] = [];
  if (Array.isArray(r.order)) for (const id of r.order) if (known.has(id) && !order.includes(id)) order.push(id);
  let columns: DashLayout['columns'];
  if (r.columns && typeof r.columns === 'object') {
    const cleanCols: Partial<Record<WidgetId, DashColumn>> = {};
    for (const [id, c] of Object.entries(r.columns)) {
      if (known.has(id) && (c === 'left' || c === 'right')) cleanCols[id as WidgetId] = c;
    }
    if (Object.keys(cleanCols).length > 0) columns = cleanCols;
  }
  const sizes: DashLayout['sizes'] = {};
  if (r.sizes && typeof r.sizes === 'object')
    for (const [id, s] of Object.entries(r.sizes)) if (known.has(id) && WIDGET_SIZES[id as WidgetId].sizes.includes(s as WidgetSize)) sizes[id as WidgetId] = s as WidgetSize;
  const settings: DashLayout['settings'] = {};
  if (r.settings && typeof r.settings === 'object')
    for (const [id, v] of Object.entries(r.settings))
      if (known.has(id) && v && typeof v === 'object') {
        const clean: Record<string, SettingValue> = {};
        for (const [k, x] of Object.entries(v)) if (['string', 'number', 'boolean'].includes(typeof x)) clean[k] = x as SettingValue;
        settings[id as WidgetId] = clean;
      }
  const kpiKnown = new Set<string>(ALL_KPI);
  const kpi: KpiMetric[] = [];
  if (Array.isArray(r.kpi)) {
    for (const k of r.kpi) {
      if (kpiKnown.has(k) && !kpi.includes(k) && kpi.length < 4) kpi.push(k);
    }
  }
  for (const k of DEFAULT_KPI) if (kpi.length < 4 && !kpi.includes(k)) kpi.push(k);
  return {
    order: Array.isArray(r.order) ? order : d.order,
    ...(columns ? { columns } : {}),
    sizes,
    settings,
    kpi,
  };
}

/** Pindahkan widget ke kolom target (dan sebelum/sesudah widget target bila ditentukan). */
export function moveWidgetToColumn(
  layout: DashLayout,
  id: WidgetId,
  targetCol: DashColumn,
  targetId?: WidgetId,
  after = false,
): DashLayout {
  if (!layout.order.includes(id)) return layout;
  const prevCol = columnOf(layout, id);
  const nextOrder =
    targetId && targetId !== id && layout.order.includes(targetId)
      ? moveWidget(layout.order, id, targetId, after)
      : prevCol === targetCol
        ? layout.order
        : [...layout.order.filter((x) => x !== id), id];
  if (prevCol === targetCol && nextOrder === layout.order) return layout;
  return {
    ...layout,
    order: nextOrder,
    columns: { ...(layout.columns ?? {}), [id]: targetCol },
  };
}

/** Lebar dasar (kolom dari 12) sebuah widget pada lebar ruang dasbor tertentu. */
export function baseSpan(id: WidgetId, size: WidgetSize, width: number): number {
  if (width <= 640) return 12;
  // layar sedang: kartu lebar penuh, sisanya separuh
  if (width <= 820) return id === 'hero' || id === 'kpi' || size === 'l' || size === 'xl' ? 12 : 6;
  // laptop dengan sidebar terbuka (± 940–1100 px) tetap memakai kolom penuh agar halaman tidak memanjang
  return SIZE_COLS[size];
}

/**
 * Lebar tampil tiap widget sesuai urutan. Bila widget berikutnya tidak muat di sisa baris,
 * widget terakhir pada baris itu melebar mengisi sisanya — tidak ada celah kosong di tengah
 * dasbor, dan urutan tetap sama dengan urutan yang disusun pengguna.
 */
export function packSpans(l: DashLayout, width: number): number[] {
  const spans: number[] = [];
  let used = 0;
  for (const id of l.order) {
    const s = baseSpan(id, sizeOf(l, id), width);
    if (used > 0 && used + s > 12) {
      spans[spans.length - 1] += 12 - used;
      used = 0;
    }
    spans.push(s);
    used += s;
    if (used >= 12) used = 0;
  }
  return spans;
}

/** Pindahkan widget `id` ke posisi widget `target` (sebelum/sesudahnya). */
export function moveWidget(order: WidgetId[], id: WidgetId, target: WidgetId, after: boolean): WidgetId[] {
  if (id === target || !order.includes(id) || !order.includes(target)) return order;
  const rest = order.filter((x) => x !== id);
  const i = rest.indexOf(target) + (after ? 1 : 0);
  const next = [...rest.slice(0, i), id, ...rest.slice(i)];
  return next.every((x, k) => x === order[k]) ? order : next;
}

/** Geser widget satu langkah (−1 = lebih awal, +1 = lebih akhir). */
export function stepWidget(order: WidgetId[], id: WidgetId, dir: -1 | 1): WidgetId[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
