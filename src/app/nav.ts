import {
  House,
  Layers,
  CreditCard,
  ChartColumnBig,
  BookOpen,
  CalendarClock,
  CalendarDays,
  TrendingUp,
  Package,
  NotebookPen,
  BookOpenText,
  Scale,
  Tag,
  Settings,
  type Glyph,
} from '../lib/glyphs';

export interface NavItem {
  to: string;
  label: string;
  icon: Glyph;
  hotkey?: string;
  /** Deskripsi singkat — dipakai di palet perintah */
  desc?: string;
}

export interface NavSection {
  id: string;
  section: string;
  items: NavItem[];
}

export const NAV: NavSection[] = [
  {
    id: 'ikhtisar',
    section: 'Utama',
    items: [
      { to: '/', label: 'Dasbor', icon: House, hotkey: '1', desc: 'Ringkasan kekayaan, anggaran & pengeluaran' },
      { to: '/dompet', label: 'Akun', icon: Layers, hotkey: '4', desc: 'Saldo kas, bank, dompet digital & kartu' },
      { to: '/transaksi', label: 'Transaksi', icon: CreditCard, hotkey: '2', desc: 'Riwayat dan pencarian transaksi harian' },
    ],
  },
  {
    id: 'pelaporan',
    section: 'Analisis',
    items: [
      { to: '/laporan', label: 'Laporan', icon: ChartColumnBig, hotkey: '9', desc: 'Arus kas, pengeluaran, laba rugi & neraca' },
    ],
  },
  {
    id: 'keuangan',
    section: 'Perencanaan',
    items: [
      { to: '/anggaran', label: 'Anggaran', icon: BookOpen, hotkey: '5', desc: 'Batas pengeluaran & target tabungan' },
      { to: '/hutang-piutang', label: 'Tagihan Rutin', icon: CalendarClock, hotkey: '6', desc: 'Jadwal jatuh tempo, hutang & piutang' },
      { to: '/aset', label: 'Aset & Investasi', icon: TrendingUp, desc: 'Daftar aset tetap & penyusutan' },
      { to: '/persediaan', label: 'Persediaan', icon: Package, desc: 'Stok barang & HPP' },
    ],
  },
  {
    id: 'pembukuan',
    section: 'Pembukuan',
    items: [
      { to: '/akun', label: 'Bagan Akun & Kategori', icon: Tag, desc: 'Struktur kategori & bagan akun' },
      { to: '/jurnal', label: 'Jurnal Umum', icon: NotebookPen, hotkey: '7', desc: 'Jurnal berpasangan' },
      { to: '/buku-besar', label: 'Buku Besar', icon: BookOpenText, hotkey: '8', desc: 'Mutasi per akun' },
      { to: '/neraca-saldo', label: 'Neraca Saldo', icon: Scale, desc: 'Uji keseimbangan akun' },
    ],
  },
];

/** Item yang disematkan di bagian bawah sidebar */
export const NAV_FOOT: NavItem[] = [{ to: '/pengaturan', label: 'Pengaturan', icon: Settings, hotkey: '0', desc: 'Profil, tampilan, data' }];

/** Tujuan yang tidak punya menu sendiri (tab di dalam halaman lain) tetapi tetap dicari di palet & pintasan Alt+angka */
export const NAV_ALIASES: NavItem[] = [{ to: '/transaksi?tampil=kalender', label: 'Kalender', icon: CalendarDays, hotkey: '3', desc: 'Aktivitas per tanggal' }];

export const ALL_NAV = [...NAV.flatMap((s) => s.items), ...NAV_FOOT, ...NAV_ALIASES];

/* ───────── Personalisasi navigasi ───────── */

export type UiMode = 'simple' | 'accountant';

export type AppModule = 'stock' | 'assets' | 'budgets' | 'debts' | 'accounting';

export const APP_MODULES: { id: AppModule; label: string; routes: string[] }[] = [
  { id: 'stock', label: 'Persediaan', routes: ['/persediaan'] },
  { id: 'assets', label: 'Aset & Investasi', routes: ['/aset'] },
  { id: 'budgets', label: 'Anggaran', routes: ['/anggaran'] },
  { id: 'debts', label: 'Tagihan Rutin', routes: ['/hutang-piutang'] },
  { id: 'accounting', label: 'Pembukuan teknis', routes: ['/jurnal', '/buku-besar', '/neraca-saldo'] },
];

/** Rute yang boleh dipilih di 5 slot tab bawah (selaras Monarch iOS). */
export const TAB_BAR_CANDIDATES = ['/', '/dompet', '/transaksi', '/laporan', '/anggaran', '/hutang-piutang', '/aset', '/persediaan'] as const;
export type TabBarRoute = (typeof TAB_BAR_CANDIDATES)[number];
export type TabBarTuple = [TabBarRoute, TabBarRoute, TabBarRoute, TabBarRoute, TabBarRoute];
export const DEFAULT_TAB_BAR: TabBarTuple = ['/', '/dompet', '/transaksi', '/laporan', '/anggaran'];

/** Label pendek untuk tab bawah */
export const TAB_SHORT_LABEL: Record<string, string> = {
  '/': 'Dasbor',
  '/dompet': 'Akun',
  '/transaksi': 'Transaksi',
  '/laporan': 'Laporan',
  '/anggaran': 'Anggaran',
  '/hutang-piutang': 'Tagihan',
  '/aset': 'Aset',
  '/persediaan': 'Stok',
};

export interface NavPrefs {
  /** Rute yang disembunyikan dari sidebar (tetap bisa dibuka lewat pencarian) */
  hidden: string[];
  /** Halaman favorit, sesuai urutan tampil */
  pinned: string[];
  /** Urutan kustom per kelompok (id kelompok → daftar rute) */
  order: Record<string, string[]>;
  /** Kelompok yang sedang dilipat */
  folded: string[];
  /** Lima slot tab bawah ponsel (kiri–kanan, ala Monarch iOS) */
  tabBar: TabBarTuple;
  /** Modul yang dinonaktifkan (hilang dari sidebar/tab/landing; tetap bisa lewat Cari) */
  disabledModules: AppModule[];
}

export const defaultNavPrefs = (): NavPrefs => ({
  hidden: [],
  pinned: [],
  order: {},
  folded: [],
  tabBar: [...DEFAULT_TAB_BAR],
  disabledModules: [],
});

/** Halaman pembukuan & bisnis yang disembunyikan pada Mode Sederhana */
export const SIMPLE_HIDDEN = ['/jurnal', '/buku-besar', '/neraca-saldo', '/aset', '/persediaan'];

/** Kelompok sidebar di luar NAV yang juga dapat dilipat */
export const SIDEBAR_GROUPS = ['favorit', 'rekening'];

const NAV_ROUTES = new Set(NAV.flatMap((s) => s.items.map((i) => i.to)));
const TAB_SET = new Set<string>(TAB_BAR_CANDIDATES);
const MODULE_IDS = new Set<AppModule>(APP_MODULES.map((m) => m.id));

/** Rute yang tertutup karena modul dinonaktifkan. */
export function disabledRoutes(modules: AppModule[]): Set<string> {
  const out = new Set<string>();
  for (const m of APP_MODULES) if (modules.includes(m.id)) for (const r of m.routes) out.add(r);
  return out;
}

export function sanitizeNavPrefs(raw: unknown): NavPrefs {
  const d = defaultNavPrefs();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<NavPrefs>;
  const routes = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === 'string' && NAV_ROUTES.has(v)))] : []);
  const order: Record<string, string[]> = {};
  if (r.order && typeof r.order === 'object')
    for (const sec of NAV) {
      const o = (r.order as Record<string, unknown>)[sec.id];
      const own = new Set(sec.items.map((i) => i.to));
      if (Array.isArray(o)) order[sec.id] = routes(o).filter((x) => own.has(x));
    }
  const folded = Array.isArray(r.folded)
    ? [...new Set(r.folded.filter((x): x is string => SIDEBAR_GROUPS.includes(x) || NAV.some((s) => s.id === x)))]
    : d.folded;
  const tabBar = sanitizeTabBar(r.tabBar);
  const disabledModules = Array.isArray(r.disabledModules)
    ? [...new Set(r.disabledModules.filter((x): x is AppModule => typeof x === 'string' && MODULE_IDS.has(x as AppModule)))]
    : [];
  return { hidden: routes(r.hidden), pinned: routes(r.pinned), order, folded, tabBar, disabledModules };
}

function sanitizeTabBar(raw: unknown): TabBarTuple {
  if (!Array.isArray(raw) || raw.length < 4) return [...DEFAULT_TAB_BAR];
  if (raw.length === 4) {
    const legacy = raw.map((x, i) => (typeof x === 'string' && TAB_SET.has(x) ? (x as TabBarRoute) : DEFAULT_TAB_BAR[i]));
    const fifth = DEFAULT_TAB_BAR.find((r) => !legacy.includes(r)) ?? '/anggaran';
    return [legacy[0], legacy[1], legacy[2], legacy[3], fifth];
  }
  const slots = raw.slice(0, 5).map((x, i) => (typeof x === 'string' && TAB_SET.has(x) ? (x as TabBarRoute) : DEFAULT_TAB_BAR[i]));
  return [slots[0], slots[1], slots[2], slots[3], slots[4]];
}

/** Urutan item sebuah kelompok setelah penyesuaian pengguna. */
export function orderedItems(sec: NavSection, prefs: NavPrefs): NavItem[] {
  const o = prefs.order[sec.id] ?? [];
  const rank = (to: string) => {
    const i = o.indexOf(to);
    return i < 0 ? o.length + sec.items.findIndex((x) => x.to === to) : i;
  };
  return [...sec.items].sort((a, b) => rank(a.to) - rank(b.to));
}

export function navItemLabel(it: NavItem, mode: UiMode = 'accountant'): string {
  return mode === 'simple' && it.to === '/akun' ? 'Kategori' : it.label;
}

/** Model sidebar: favorit + kelompok, dengan item tersembunyi/mode/modul sudah disaring. */
export function buildNav(prefs: NavPrefs, mode: UiMode) {
  const modOff = disabledRoutes(prefs.disabledModules ?? []);
  const hidden = new Set([...prefs.hidden, ...(mode === 'simple' ? SIMPLE_HIDDEN : []), ...modOff]);
  const pinned = prefs.pinned.filter((to) => !hidden.has(to));
  const pinnedSet = new Set(pinned);
  const adapt = (it: NavItem): NavItem => (mode === 'simple' && it.to === '/akun' ? { ...it, label: 'Kategori' } : it);
  const byRoute = new Map(NAV.flatMap((s) => s.items.map((i) => [i.to, adapt(i)] as const)));
  return {
    favorites: pinned.map((to) => byRoute.get(to)).filter((x): x is NavItem => !!x),
    sections: NAV.map((sec) => ({
      ...sec,
      items: orderedItems(sec, prefs)
        .filter((i) => !hidden.has(i.to) && !pinnedSet.has(i.to))
        .map(adapt),
    })).filter((sec) => sec.items.length > 0),
  };
}

/** Widget dasbor yang terkait modul (disembunyikan saat modul off). */
export const MODULE_WIDGETS: Partial<Record<AppModule, string[]>> = {
  stock: ['stock'],
  budgets: ['budgets'],
  debts: ['debts'],
};

export function disabledWidgetIds(modules: AppModule[]): Set<string> {
  const out = new Set<string>();
  for (const m of modules) for (const w of MODULE_WIDGETS[m] ?? []) out.add(w);
  return out;
}

/** Lima item tab bawah setelah filter modul & mode (fallback ke default bila slot kosong). */
export function resolveTabBar(prefs: NavPrefs, mode: UiMode = 'accountant'): NavItem[] {
  const modOff = disabledRoutes(prefs.disabledModules ?? []);
  const simpleOff = mode === 'simple' ? new Set(SIMPLE_HIDDEN) : null;
  const blocked = (r: string) => modOff.has(r) || !!simpleOff?.has(r);
  const byRoute = new Map([...NAV.flatMap((s) => s.items), ...NAV_FOOT].map((i) => [i.to, i] as const));
  const source = prefs.tabBar?.length === 5 ? prefs.tabBar : DEFAULT_TAB_BAR;
  return source.map((to, i) => {
    const route = blocked(to) ? DEFAULT_TAB_BAR[i] : to;
    const safe = blocked(route) ? ('/' as TabBarRoute) : route;
    const item = byRoute.get(safe);
    return item ? { ...item, label: TAB_SHORT_LABEL[safe] ?? item.label } : { to: '/', label: 'Dasbor', icon: House };
  });
}

function find(pathname: string): NavItem | undefined {
  const exact = ALL_NAV.find((n) => n.to === pathname);
  if (exact) return exact;
  return ALL_NAV.filter((n) => n.to !== '/' && pathname.startsWith(n.to)).sort((a, b) => b.to.length - a.to.length)[0];
}

export function navLabel(pathname: string, mode: UiMode = 'accountant'): string {
  const it = find(pathname);
  return it ? navItemLabel(it, mode) : 'Keuanganku';
}

/** Nama kelompok navigasi untuk halaman aktif (mis. "Perencanaan") */
export function navSection(pathname: string): string {
  const it = find(pathname);
  if (!it) return '';
  if (NAV_FOOT.includes(it)) return 'Sistem';
  return NAV.find((s) => s.items.includes(it))?.section ?? '';
}
