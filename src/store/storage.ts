import { createJSONStorage, type PersistStorage, type StateStorage } from 'zustand/middleware';

function memoryStorage(): StateStorage {
  const mem = new Map<string, string>();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };
}

/**
 * Adapter `localStorage` dengan cadangan memori in-process dan pelindung `JSON.parse`:
 * aman di Node/vitest, mode privat ketat, maupun saat kuota penuh atau data tersimpan korup.
 */
export function createSafeJsonStorage<T>(label: string, onQuotaExceeded?: () => void): PersistStorage<T> {
  const mem = new Map<string, string>();
  let warned = false;

  const raw: StateStorage = (() => {
    try {
      const k = '__keuanganku_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return {
        getItem: (key) => {
          try {
            return localStorage.getItem(key) ?? mem.get(key) ?? null;
          } catch {
            return mem.get(key) ?? null;
          }
        },
        setItem: (key, value) => {
          try {
            localStorage.setItem(key, value);
            mem.delete(key);
          } catch {
            mem.set(key, value);
            if (!warned) {
              warned = true;
              onQuotaExceeded?.();
            }
          }
        },
        removeItem: (key) => {
          mem.delete(key);
          try {
            localStorage.removeItem(key);
          } catch {
            /* abaikan */
          }
        },
      };
    } catch {
      return memoryStorage();
    }
  })();

  const base = createJSONStorage<T>(() => raw)!;
  return {
    getItem: (...args) => {
      try {
        const v = base.getItem(...args);
        return v instanceof Promise ? v.catch(() => null) : v;
      } catch (err) {
        console.error(`Gagal membaca ${label}:`, err);
        return null;
      }
    },
    setItem: (...args) => base.setItem(...args),
    removeItem: (...args) => base.removeItem(...args),
  };
}
