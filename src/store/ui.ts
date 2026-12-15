import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Transaction, TxType } from '../accounting/types';
import { uid } from '../lib/format';
import { defaultLayout, sanitizeLayout, type DashLayout } from '../app/dashboardLayout';
import { defaultNavPrefs, sanitizeNavPrefs, type NavPrefs, type UiMode } from '../app/nav';
import type { PresetKey } from '../accounting/periods';
import type { WeekStart } from '../lib/week';
import { createSafeJsonStorage } from './storage';

export type ThemeMode = 'light' | 'dark' | 'system';
export type PerfMode = 'auto' | 'on' | 'off';
/** Folder simpan pilihan pengguna di APK (Storage Access Framework). Kosong = Download/Keuanganku/…. */
export interface SaveFolder {
  uri: string;
  label: string;
}
export type SaveKind = 'report' | 'backup';
export type Accent = 'forest' | 'ocean' | 'plum' | 'clay' | 'graphite';

export const ACCENTS: { key: Accent; name: string; color: string; dark: string }[] = [
  { key: 'forest', name: 'Hijau pinus', color: '#195B32', dark: '#82C393' },
  { key: 'ocean', name: 'Biru samudra', color: '#005283', dark: '#6EB9F1' },
  { key: 'plum', name: 'Plum', color: '#623B6E', dark: '#CB9ED9' },
  { key: 'clay', name: 'Terakota', color: '#832D0F', dark: '#F59476' },
  { key: 'graphite', name: 'Grafit', color: '#161513', dark: '#EDECE8' },
];

const ACCENT_KEYS = ACCENTS.map((a) => a.key) as string[];

export type { WeekStart };

export interface PrefsState {
  theme: ThemeMode;
  accent: Accent;
  sidebarCollapsed: boolean;
  density: 'comfortable' | 'compact';
  reduceMotion: boolean;
  /** Mode hemat: tanpa efek kaca/blur & animasi grafik. 'auto' = aktif di perangkat ber-RAM/CPU rendah */
  perfMode: PerfMode;
  /** Lokasi simpan laporan & cadangan (per perangkat, tidak ikut berkas cadangan) */
  saveFolders: Partial<Record<SaveKind, SaveFolder>>;
  hideAmounts: boolean;
  /** Tata letak dasbor yang dapat disesuaikan */
  dashboard: DashLayout;
  /** Favorit, menu tersembunyi, urutan & kelompok terlipat di sidebar */
  nav: NavPrefs;
  /** Sederhana menyembunyikan halaman pembukuan teknis */
  mode: UiMode;
  weekStart: WeekStart;
  /** Halaman yang dibuka pertama kali */
  landing: string;
  /** Periode bawaan halaman Laporan */
  reportPreset: PresetKey;
  /** Angka ringkas (rb/jt) di kartu & daftar yang sempit */
  compactNumbers: boolean;
  /** Panduan awal (OnboardingModal & kartu "Mulai di sini") sudah ditutup */
  onboardingDismissed: boolean;
  /** Pernah mengunduh cadangan lokal (untuk checklist panduan awal) */
  backupDone: boolean;
  /** ID pengingat yang sudah diklik — disembunyikan dari strip Ringkasan */
  readReminders: string[];
}

interface Prefs extends PrefsState {
  set: (p: Partial<PrefsState>) => void;
  setLayout: (fn: (l: DashLayout) => DashLayout) => void;
  setNav: (fn: (n: NavPrefs) => NavPrefs) => void;
  markReminderRead: (id: string) => void;
}

/** Kunci preferensi yang ikut disimpan di berkas cadangan */
export const BACKUP_PREF_KEYS: (keyof PrefsState)[] = [
  'theme', 'accent', 'density', 'reduceMotion', 'perfMode', 'dashboard', 'nav', 'mode', 'weekStart', 'landing', 'reportPreset', 'compactNumbers',
];

const LANDINGS = ['/', '/transaksi', '/dompet', '/anggaran', '/hutang-piutang', '/persediaan', '/laporan'];
const REPORT_PRESETS: PresetKey[] = ['this_month', 'last_month', 'this_quarter', 'ytd', 'this_year', 'last_year', 'fiscal_year', 'last_30', 'last_90'];

/** Menyelaraskan preferensi dari penyimpanan / berkas cadangan dengan bentuk yang berlaku. */
export function sanitizePrefs(raw: Record<string, unknown>): Partial<PrefsState> {
  const p: Partial<PrefsState> = {};
  const pick = <T extends string>(v: unknown, list: readonly T[]) => (typeof v === 'string' && list.includes(v as T) ? (v as T) : undefined);
  const theme = pick(raw.theme, ['light', 'dark', 'system'] as const);
  if (theme) p.theme = theme;
  const accent = pick(raw.accent, ACCENT_KEYS as Accent[]);
  if (accent) p.accent = accent;
  const density = pick(raw.density, ['comfortable', 'compact'] as const);
  if (density) p.density = density;
  const perfMode = pick(raw.perfMode, ['auto', 'on', 'off'] as const);
  if (perfMode) p.perfMode = perfMode;
  const mode = pick(raw.mode, ['simple', 'accountant'] as const);
  if (mode) p.mode = mode;
  for (const k of ['sidebarCollapsed', 'reduceMotion', 'hideAmounts', 'compactNumbers', 'onboardingDismissed', 'backupDone'] as const) {
    if (typeof raw[k] === 'boolean') p[k] = raw[k];
  }
  if (raw.saveFolders && typeof raw.saveFolders === 'object') {
    const src = raw.saveFolders as Record<string, Partial<SaveFolder> | undefined>;
    const out: Partial<Record<SaveKind, SaveFolder>> = {};
    for (const k of ['report', 'backup'] as const) {
      const f = src[k];
      if (f && typeof f.uri === 'string' && f.uri.startsWith('content://') && typeof f.label === 'string') out[k] = { uri: f.uri, label: f.label };
    }
    p.saveFolders = out;
  }
  if (raw.dashboard !== undefined) p.dashboard = sanitizeLayout(raw.dashboard);
  if (raw.nav !== undefined) p.nav = sanitizeNavPrefs(raw.nav);
  if (raw.weekStart === 0 || raw.weekStart === 1) p.weekStart = raw.weekStart;
  const landing = pick(raw.landing === '/kalender' ? '/transaksi' : raw.landing, LANDINGS);
  if (landing) p.landing = landing;
  const preset = pick(raw.reportPreset, REPORT_PRESETS);
  if (preset) p.reportPreset = preset;
  p.readReminders = Array.isArray(raw.readReminders) ? raw.readReminders.filter((id): id is string => typeof id === 'string') : [];
  return p;
}

export const LANDING_OPTIONS = LANDINGS;
export const REPORT_PRESET_OPTIONS = REPORT_PRESETS;

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      theme: 'system',
      accent: 'ocean',
      sidebarCollapsed: false,
      density: 'comfortable',
      reduceMotion: false,
      perfMode: 'auto',
      saveFolders: {},
      hideAmounts: false,
      dashboard: defaultLayout(),
      nav: defaultNavPrefs(),
      // Pengguna baru mulai dari Mode Sederhana (keuangan pribadi); pembukuan teknis tinggal dinyalakan di Tampilan.
      mode: 'simple',
      weekStart: 1,
      landing: '/',
      reportPreset: 'ytd',
      compactNumbers: true,
      onboardingDismissed: false,
      backupDone: false,
      readReminders: [],
      set: (p) => set(p),
      setLayout: (fn) => set((s) => ({ dashboard: fn(s.dashboard) })),
      setNav: (fn) => set((s) => ({ nav: fn(s.nav) })),
      markReminderRead: (id) =>
        set((s) => (s.readReminders.includes(id) ? s : { readReminders: [...s.readReminders, id] })),
    }),
    {
      // Nama kunci 'neraca.*' dipertahankan agar preferensi tersimpan tetap terbaca.
      name: 'neraca.prefs',
      version: 4,
      storage: createSafeJsonStorage<Partial<PrefsState>>('neraca.prefs'),
      migrate: (persisted) => {
        const p = { ...(persisted as Record<string, unknown>) };
        // Warna aksen yang tidak dikenal kembali ke bawaan.
        if (!ACCENT_KEYS.includes(String(p.accent))) p.accent = 'ocean';
        return sanitizePrefs(p);
      },
      // Data tersimpan selalu dibersihkan sebelum digabung dengan nilai bawaan.
      merge: (persisted, current) => {
        try {
          const raw = (persisted ?? {}) as Record<string, unknown>;
          const body = raw.state && typeof raw.state === 'object' ? (raw.state as Record<string, unknown>) : raw;
          return { ...current, ...sanitizePrefs(body) };
        } catch (err) {
          console.error('Gagal memuat preferensi:', err);
          return current;
        }
      },
      partialize: ({ set: _s, setLayout: _l, setNav: _n, markReminderRead: _m, ...state }): PrefsState => {
        void _s; void _l; void _n; void _m;
        return state;
      },
    },
  ),
);

/** Tandai pengingat sudah dibaca (sembunyi dari strip Ringkasan). */
export function markReminderRead(id: string) {
  usePrefs.getState().markReminderRead(id);
}

/** Buang ID pengingat yang sudah tidak aktif agar tidak menumpuk di penyimpanan. */
export function pruneReadReminders(activeIds: ReadonlySet<string>) {
  const cur = usePrefs.getState().readReminders;
  const next = cur.filter((id) => activeIds.has(id));
  if (next.length !== cur.length) usePrefs.getState().set({ readReminders: next });
}

/* ───────── Ephemeral UI state ───────── */

export interface TxModalState {
  open: boolean;
  editing?: Transaction;
  defaults?: Partial<Transaction> & { type?: TxType };
}

interface UIState {
  tx: TxModalState;
  palette: boolean;
  shortcuts: boolean;
  mobileNav: boolean;
  onboardingOpen: boolean;
  /** Bulan yang dilihat di Ringkasan (YYYY-MM); null = bulan berjalan. Dipakai bersama bilah atas ponsel. */
  dashMonth: string | null;
  setDashMonth: (v: string | null) => void;
  openTx: (defaults?: TxModalState['defaults']) => void;
  editTx: (t: Transaction) => void;
  closeTx: () => void;
  setPalette: (v: boolean) => void;
  setShortcuts: (v: boolean) => void;
  setMobileNav: (v: boolean) => void;
  openOnboarding: () => void;
  closeOnboarding: () => void;
}

export const useUI = create<UIState>()((set) => ({
  tx: { open: false },
  palette: false,
  shortcuts: false,
  mobileNav: false,
  onboardingOpen: false,
  dashMonth: null,
  setDashMonth: (v) => set({ dashMonth: v }),
  // Membuka formulir dari laci ponsel juga menutup lacinya.
  openTx: (defaults) => set({ tx: { open: true, defaults }, palette: false, mobileNav: false }),
  editTx: (t) => set({ tx: { open: true, editing: t }, palette: false }),
  closeTx: () => set((s) => ({ tx: { ...s.tx, open: false } })),
  setPalette: (v) => set(v ? { palette: true, mobileNav: false } : { palette: false }),
  setShortcuts: (v) => set({ shortcuts: v }),
  setMobileNav: (v) => set({ mobileNav: v }),
  openOnboarding: () => set({ onboardingOpen: true, palette: false, mobileNav: false }),
  closeOnboarding: () => set({ onboardingOpen: false }),
}));

/* ───────── Toasts ───────── */

export interface Toast {
  id: string;
  message: string;
  detail?: string;
  tone?: 'default' | 'success' | 'danger' | 'info';
  action?: { label: string; run: () => void };
  duration?: number;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id'>) => string;
  dismiss: (id: string) => void;
}

export const useToasts = create<ToastState>()((set) => ({
  toasts: [],
  push: (t) => {
    const id = uid('t');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (message: string, opts: Omit<Toast, 'id' | 'message'> = {}) =>
  useToasts.getState().push({ message, ...opts });

/* ───────── Confirm dialog ───────── */

export interface ConfirmOpts {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
}

interface ConfirmState {
  current: (ConfirmOpts & { resolve: (v: boolean) => void }) | null;
  ask: (o: ConfirmOpts) => Promise<boolean>;
  close: (v: boolean) => void;
}

export const useConfirm = create<ConfirmState>()((set, get) => ({
  current: null,
  ask: (o) =>
    new Promise<boolean>((resolve) => {
      get().current?.resolve(false);
      set({ current: { ...o, resolve } });
    }),
  close: (v) => {
    const c = get().current;
    if (c) c.resolve(v);
    set({ current: null });
  },
}));

export const confirm = (o: ConfirmOpts) => useConfirm.getState().ask(o);
