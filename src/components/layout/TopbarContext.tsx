/*
 * Konteks bilah atas (Topbar) untuk layar ponsel ala Monarch iOS.
 * Dipisah antara konteks state (hanya dibaca <Topbar />) dan konteks setter stabil
 * (dipakai halaman via useTopbar) agar pembaruan Topbar tidak pernah memicu render ulang halaman.
 * Mendukung tumpukan berlapis sehingga tampilan detail anak otomatis menimpa Topbar induk
 * dan mengembalikannya mulus saat ditutup.
 */
import { createContext, useCallback, useContext, useId, useLayoutEffect, useState, type ReactNode } from 'react';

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

interface TopbarRegistry {
  setEntry: (id: string, next: TopbarConfig) => void;
  removeEntry: (id: string) => void;
}

const TopbarStateContext = createContext<TopbarConfig>({});
const TopbarSetterContext = createContext<TopbarRegistry>({
  setEntry: () => {},
  removeEntry: () => {},
});

function hasConfig(c: TopbarConfig): boolean {
  return (
    c.title !== undefined ||
    c.backTo !== undefined ||
    c.onBack !== undefined ||
    c.right !== undefined ||
    c.hidden !== undefined
  );
}

export function TopbarProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<[string, TopbarConfig][]>([]);

  const setEntry = useCallback((id: string, next: TopbarConfig) => {
    setEntries((prev) => {
      const idx = prev.findIndex(([k]) => k === id);
      if (idx === -1) return [...prev, [id, next]];
      const copy = prev.slice();
      copy[idx] = [id, next];
      return copy;
    });
  }, []);

  const removeEntry = useCallback((id: string) => {
    setEntries((prev) => (prev.some(([k]) => k === id) ? prev.filter(([k]) => k !== id) : prev));
  }, []);

  const [registry] = useState<TopbarRegistry>(() => ({ setEntry, removeEntry }));

  let active: TopbarConfig = {};
  for (let i = entries.length - 1; i >= 0; i--) {
    if (hasConfig(entries[i][1])) {
      active = entries[i][1];
      break;
    }
  }

  return (
    <TopbarSetterContext.Provider value={registry}>
      <TopbarStateContext.Provider value={active}>{children}</TopbarStateContext.Provider>
    </TopbarSetterContext.Provider>
  );
}

export function useTopbarConfig(): TopbarConfig {
  return useContext(TopbarStateContext);
}

/**
 * Daftarkan konfigurasi Topbar dari dalam komponen halaman.
 * Pass `deps` seperti `useEffect` agar slot kanan mutakhir tanpa loop render.
 */
export function useTopbar(config: TopbarConfig, deps: readonly unknown[]) {
  const id = useId();
  const { setEntry, removeEntry } = useContext(TopbarSetterContext);

  useLayoutEffect(() => {
    setEntry(id, config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, setEntry, ...deps]);

  useLayoutEffect(() => {
    return () => removeEntry(id);
  }, [id, removeEntry]);
}
