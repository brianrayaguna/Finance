import { isValidData, normalizeData } from '../accounting/normalize';
import type { AppData } from '../accounting/types';
import { flushDataStorage, getData, readRawDataStorage } from '../store/data';
import { BACKUP_PREF_KEYS, sanitizePrefs, usePrefs, type PrefsState } from '../store/ui';
import { isNativeApp, saveFile, type FileDeliveryAdapter } from '../lib/saveFile';
import { todayISO } from '../lib/format';

export const APP_VERSION = '1.5.1';
export const BACKUP_SCHEMA_VERSION = 3;

export interface BackupPayload {
  app: 'keuanganku';
  version: number;
  appVersion: string;
  exportedAt: string;
  data: AppData;
  prefs: Partial<PrefsState>;
}

export interface ParsedBackup {
  data: AppData;
  prefs: Partial<PrefsState>;
  summary: {
    txCount: number;
    accountCount: number;
    hasPrefs: boolean;
  };
}

/** Bentuk amplop cadangan v3 kanonik dari data buku + preferensi yang boleh dicadangkan. */
export function buildBackupPayload(data: AppData, prefsState: PrefsState, exportedAt = new Date().toISOString()): BackupPayload {
  const prefs: Partial<PrefsState> = {};
  for (const k of BACKUP_PREF_KEYS) Object.assign(prefs, { [k]: prefsState[k] });
  return {
    app: 'keuanganku',
    version: BACKUP_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt,
    data,
    prefs,
  };
}

/** Mengurai & memvalidasi teks JSON cadangan; melempar galat jika struktur tidak sah. */
export function parseBackupText(text: string): ParsedBackup {
  const parsed = JSON.parse(text) as Record<string, unknown> | null;
  const rawData = parsed && typeof parsed === 'object' && 'data' in parsed && parsed.data ? parsed.data : parsed;
  if (!isValidData(rawData)) throw new Error('Berkas cadangan tidak valid');

  const rawPrefs = parsed && typeof parsed === 'object' && parsed.prefs && typeof parsed.prefs === 'object'
    ? sanitizePrefs(parsed.prefs as Record<string, unknown>)
    : null;
  const prefs: Partial<PrefsState> = {};
  if (rawPrefs) {
    for (const k of BACKUP_PREF_KEYS) {
      if (rawPrefs[k] !== undefined) Object.assign(prefs, { [k]: rawPrefs[k] });
    }
  }
  const normalized = normalizeData(rawData);
  return {
    data: normalized,
    prefs,
    summary: {
      txCount: normalized.transactions.length,
      accountCount: normalized.accounts.length,
      hasPrefs: Object.keys(prefs).length > 0,
    },
  };
}

/** Merakit amplop cadangan darurat langsung dari localStorage mentah (bila store/UI bermasalah). */
export function buildEmergencyBackupPayload(
  storage: Pick<Storage, 'getItem'>,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> | null {
  const rawData = storage.getItem('neraca.data');
  const rawPrefs = storage.getItem('neraca.prefs');
  if (!rawData && !rawPrefs) return null;

  const safeParse = (raw: string | null): { parsed: Record<string, unknown> | null; rawFallback?: string } => {
    if (!raw) return { parsed: null };
    try {
      return { parsed: JSON.parse(raw) as Record<string, unknown> };
    } catch {
      return { parsed: null, rawFallback: raw };
    }
  };
  const d = safeParse(rawData);
  const p = safeParse(rawPrefs);
  return {
    app: 'keuanganku',
    version: BACKUP_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    emergencyBackup: true,
    exportedAt,
    data: (d.parsed?.state as Record<string, unknown> | undefined)?.data ?? d.parsed,
    prefs: (p.parsed?.state as Record<string, unknown> | undefined) ?? p.parsed,
    ...(d.rawFallback ? { rawDataCorrupt: d.rawFallback } : {}),
    ...(p.rawFallback ? { rawPrefsCorrupt: p.rawFallback } : {}),
  };
}

const jsonBlob = (v: unknown) => new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' });

export async function downloadBackup(adapter?: FileDeliveryAdapter) {
  const payload = buildBackupPayload(getData(), usePrefs.getState());
  const saved = await saveFile(
    { kind: 'backup', name: `keuanganku-cadangan-${todayISO()}.json`, mime: 'application/json', blob: jsonBlob(payload) },
    adapter,
  );
  if (saved) usePrefs.getState().set({ backupDone: true });
  return saved;
}

export async function exportEmergencyBackup(opts: {
  storage?: Pick<Storage, 'getItem'>;
  adapter?: FileDeliveryAdapter;
  notify?: (msg: string) => void;
} = {}): Promise<string | null> {
  const notify = opts.notify ?? ((m: string) => window.alert(m));
  try {
    try {
      flushDataStorage();
    } catch {
      /* tetap lanjut dengan isi localStorage yang ada */
    }
    const defaultStorage: Pick<Storage, 'getItem'> = {
      getItem: (key) => {
        if (key === 'neraca.data') {
          const fromMem = readRawDataStorage();
          if (fromMem !== null) return fromMem;
        }
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      },
    };
    const payload = buildEmergencyBackupPayload(opts.storage ?? defaultStorage);
    if (!payload) {
      notify('Tidak ada data tersimpan yang dapat dicadangkan.');
      return null;
    }
    const path = await saveFile(
      { kind: 'backup', name: `keuanganku-cadangan-darurat-${todayISO()}.json`, mime: 'application/json', blob: jsonBlob(payload), quiet: true },
      opts.adapter,
    );
    if (!path) notify('Cadangan darurat gagal disimpan.');
    else if (isNativeApp()) notify(`Cadangan darurat disimpan di:\n${path}`);
    return path;
  } catch (err) {
    console.error('Cadangan darurat gagal:', err);
    notify('Cadangan darurat gagal dibuat.');
    return null;
  }
}
