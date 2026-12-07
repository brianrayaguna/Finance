import { Capacitor, registerPlugin } from '@capacitor/core';
import { toast, usePrefs, type SaveFolder, type SaveKind } from '../store/ui';

/** Plugin Android lokal: android/app/src/main/java/com/keuanganku/app/FileSaverPlugin.java */
interface FileSaverPlugin {
  pickFolder(): Promise<SaveFolder>;
  releaseFolder(o: { uri: string }): Promise<void>;
  save(o: { name: string; mime: string; data: string; subdir: string; folderUri?: string; folderLabel?: string }): Promise<{ uri: string; path: string }>;
  open(o: { uri: string; mime: string }): Promise<void>;
}

const FileSaver = registerPlugin<FileSaverPlugin>('FileSaver');

/** Berjalan sebagai APK (Capacitor) — berkas disimpan lewat plugin, bukan unduhan peramban. */
export const isNativeApp = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FileSaver');

const SUBDIR: Record<SaveKind, string> = { report: 'Laporan', backup: 'Cadangan' };
const NOUN: Record<SaveKind, string> = { report: 'Laporan', backup: 'Cadangan data' };

/** Lokasi bawaan di APK, untuk ditampilkan di Pengaturan. */
export const defaultFolderLabel = (kind: SaveKind) => `Download/Keuanganku/${SUBDIR[kind]}`;

const errCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '');
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SaveRequest {
  kind: SaveKind;
  name: string;
  mime: string;
  blob: Blob;
  quiet?: boolean;
}

export interface DeliveryInput {
  kind: SaveKind;
  fileName: string;
  mime: string;
  blob: Blob;
  folder?: SaveFolder;
}

export type DeliveryResult =
  | { ok: true; path: string; uri?: string; resetFolder?: SaveFolder; native: boolean }
  | { ok: false; error: string };

/** Port pengiriman berkas: produksi memakai adapter Capacitor / Browser; tes memakai adapter in-memory. */
export type FileDeliveryAdapter = (input: DeliveryInput) => Promise<DeliveryResult>;

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function browserDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const cleanFileName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();

const deliverViaBrowser: FileDeliveryAdapter = async ({ fileName, blob }) => {
  browserDownload(blob, fileName);
  return { ok: true, path: fileName, native: false };
};

const deliverViaNative: FileDeliveryAdapter = async ({ kind, fileName, mime, blob, folder }) => {
  const data = await toBase64(blob);
  const attempt = (f?: SaveFolder) =>
    FileSaver.save({ name: fileName, mime, data, subdir: SUBDIR[kind], folderUri: f?.uri, folderLabel: f?.label });
  try {
    let resetFolder: SaveFolder | undefined;
    let res: { uri: string; path: string };
    try {
      res = await attempt(folder);
    } catch (e) {
      if (folder && errCode(e) === 'FOLDER_ACCESS') {
        resetFolder = folder;
        res = await attempt(undefined);
      } else throw e;
    }
    return { ok: true, path: res.path, uri: res.uri, resetFolder, native: true };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
};

/**
 * Satu pintu untuk menyimpan laporan & cadangan.
 * APK: ke folder pilihan pengguna, atau Download/Keuanganku/{Laporan|Cadangan}; toast menyebut lokasinya + tombol Buka.
 * Peramban: unduhan biasa ke folder unduhan peramban.
 * Mengembalikan lokasi yang dapat dibaca, atau null bila gagal (pesan galat sudah ditampilkan).
 */
export async function saveFile(req: SaveRequest, adapter?: FileDeliveryAdapter): Promise<string | null> {
  const fileName = cleanFileName(req.name);
  const folder = usePrefs.getState().saveFolders[req.kind];
  const deliver = adapter ?? (isNativeApp() ? deliverViaNative : deliverViaBrowser);
  const res = await deliver({ kind: req.kind, fileName, mime: req.mime, blob: req.blob, folder });

  if (!res.ok) {
    if (!req.quiet) toast(`${NOUN[req.kind]} gagal disimpan`, { tone: 'danger', detail: res.error });
    return null;
  }

  if (res.resetFolder) {
    usePrefs.getState().set({ saveFolders: { ...usePrefs.getState().saveFolders, [req.kind]: undefined } });
    if (!req.quiet) {
      toast(`Folder "${res.resetFolder.label}" tidak dapat diakses lagi`, {
        tone: 'danger',
        detail: 'Berkas disimpan ke lokasi bawaan. Pilih ulang folder di Pengaturan › Data & cadangan.',
      });
    }
  }

  if (!req.quiet) {
    if (res.native && res.uri) {
      const uri = res.uri;
      toast(`${NOUN[req.kind]} disimpan`, {
        tone: 'success',
        detail: res.path,
        action: {
          label: 'Buka',
          run: () => {
            FileSaver.open({ uri, mime: req.mime }).catch((e) => toast('Berkas tidak dapat dibuka', { tone: 'danger', detail: errMsg(e) }));
          },
        },
      });
    } else {
      toast(`${NOUN[req.kind]} diunduh`, { tone: 'success', detail: `${res.path}, di folder unduhan peramban` });
    }
  }
  return res.path;
}

/** Pilih folder simpan (APK). Mengembalikan folder baru, atau null bila dibatalkan. */
export async function chooseSaveFolder(kind: SaveKind): Promise<SaveFolder | null> {
  if (!isNativeApp()) return null;
  try {
    const f = await FileSaver.pickFolder();
    const prev = usePrefs.getState().saveFolders[kind];
    const others = Object.entries(usePrefs.getState().saveFolders).filter(([k]) => k !== kind).map(([, v]) => v?.uri);
    if (prev && prev.uri !== f.uri && !others.includes(prev.uri)) FileSaver.releaseFolder({ uri: prev.uri }).catch(() => {});
    usePrefs.getState().set({ saveFolders: { ...usePrefs.getState().saveFolders, [kind]: f } });
    toast(`${NOUN[kind]} akan disimpan ke "${f.label}"`, { tone: 'success' });
    return f;
  } catch (e) {
    if (errCode(e) !== 'CANCELLED') toast('Folder tidak dapat dipilih', { tone: 'danger', detail: errMsg(e) });
    return null;
  }
}

/** Kembali ke lokasi bawaan Download/Keuanganku/…. */
export function resetSaveFolder(kind: SaveKind) {
  const folders = usePrefs.getState().saveFolders;
  const prev = folders[kind];
  const stillUsed = Object.entries(folders).some(([k, v]) => k !== kind && v?.uri === prev?.uri);
  if (prev && !stillUsed && isNativeApp()) FileSaver.releaseFolder({ uri: prev.uri }).catch(() => {});
  usePrefs.getState().set({ saveFolders: { ...folders, [kind]: undefined } });
}
