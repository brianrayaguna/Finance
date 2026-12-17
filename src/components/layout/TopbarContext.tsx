/*
 * Konteks bilah atas (Topbar) untuk layar ponsel ala Monarch iOS.
 * Tiap halaman mendaftarkan judul aktif, tombol kembali (bila tampilan terdorong),
 * dan aksi sisi kanan agar tidak pernah ada header ganda di bawah Topbar.
 */
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

export interface TopbarConfig {
  /** Judul tengah (mengganti nama rute bawaan, mis. "Desember 2026" di Anggaran atau nama Akun di Detail). */
  title?: string;
  /** Tampilkan panah kembali ← ke rute tertentu. */
  backTo?: string;
  /** Tampilkan panah kembali ← dengan aksi khusus (mis. menutup tampilan detail in-page). */
  onBack?: () => void;
  /** Label aksesibilitas untuk tombol kembali. */
  backLabel?: string;
  /** Aksi sisi kanan khusus halaman (mis. ••• + +, ✓ + +, 📅 + •••, 📅 + ⚙). */
  right?: ReactNode;
  /** Sembunyikan Topbar global saat halaman memakai header lembar penuh sendiri. */
  hidden?: boolean;
}

interface TopbarContextValue {
  config: TopbarConfig;
  setConfig: (next: TopbarConfig) => void;
}

const TopbarContext = createContext<TopbarContextValue>({
  config: {},
  setConfig: () => {},
});

export function TopbarProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<TopbarConfig>({});
  return <TopbarContext.Provider value={{ config, setConfig }}>{children}</TopbarContext.Provider>;
}

export function useTopbarConfig(): TopbarConfig {
  return useContext(TopbarContext).config;
}

/**
 * Daftarkan konfigurasi Topbar dari dalam komponen halaman.
 * Pass `deps` seperti `useEffect` agar slot kanan mutakhir tanpa loop render.
 */
export function useTopbar(config: TopbarConfig, deps: readonly unknown[]) {
  const { setConfig } = useContext(TopbarContext);
  useLayoutEffect(() => {
    setConfig(config);
    return () => setConfig({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setConfig, ...deps]);
}
