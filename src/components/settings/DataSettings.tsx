import { useMemo, useRef } from 'react';
import { downloadBackup, parseBackupText, type ParsedBackup } from '../../app/backup';
import { formatDate, isoFromTs } from '../../lib/format';
import { replaceData, resetAll, useData } from '../../store/data';
import { notify } from '../../store/history';
import { buildSampleData } from '../../store/sample';
import { confirm, toast, usePrefs } from '../../store/ui';
import { Button } from '../ui/primitives';
import { IntegrityPanel, Row, SaveLocationRows, SettingsGroup } from './SettingsParts';

export function DataSettings() {
  const data = useData((s) => s.data);
  const fileRef = useRef<HTMLInputElement>(null);
  const size = useMemo(() => new Blob([JSON.stringify(data)]).size, [data]);

  const restore = async (file: File) => {
    let backup: ParsedBackup;
    try {
      backup = parseBackupText(await file.text());
    } catch {
      toast('Berkas cadangan tidak valid', { tone: 'danger' });
      return;
    }
    const { data: restored, prefs: restoredPrefs, summary } = backup;
    const ok = await confirm({
      title: 'Pulihkan dari cadangan?',
      message: `${summary.txCount} transaksi dan ${summary.accountCount} akun akan menggantikan data saat ini${
        summary.hasPrefs ? ', beserta tata letak dasbor, menu, dan preferensi tampilan' : ''
      }. Data dapat diurungkan.`,
      confirmLabel: 'Pulihkan',
    });
    if (!ok) return;
    notify('Data dipulihkan dari cadangan', replaceData(restored, 'Pulihkan cadangan'));
    if (summary.hasPrefs) usePrefs.getState().set(restoredPrefs);
  };

  const loadSample = async () => {
    const ok = await confirm({
      title: 'Muat data contoh?',
      message: 'Data saat ini akan diganti dengan delapan bulan transaksi contoh. Tindakan ini dapat diurungkan.',
      confirmLabel: 'Muat contoh',
    });
    if (ok) notify('Data contoh dimuat', replaceData(buildSampleData({ ...data.profile, onboarded: true }), 'Muat data contoh'));
  };

  const reset = async () => {
    const ok = await confirm({
      title: 'Atur ulang semua data?',
      message: 'Semua transaksi, akun buatan, anggaran, dan aset akan dihapus. Unduh cadangan terlebih dahulu bila perlu.',
      confirmLabel: 'Atur ulang',
      tone: 'danger',
    });
    if (ok) {
      resetAll();
      toast('Data diatur ulang');
    }
  };

  return (
    <div id="set-data">
      <SettingsGroup title="Buku aktif" desc="Data disimpan di perangkat ini.">
        <div className="storage-info">
          <span className="grow" title={`${data.accounts.length} akun, ${data.assets.length} aset`}>
            <strong>{data.transactions.length.toLocaleString('id-ID')}</strong> transaksi, {(size / 1024).toFixed(1).replace('.', ',')} KB
          </span>
          <span className="muted">Sejak {formatDate(isoFromTs(data.profile.createdAt))}</span>
        </div>
        <IntegrityPanel data={data} />
      </SettingsGroup>
      <SettingsGroup title="Cadangan" desc="Unduh buku sebagai berkas JSON. Pemulihan akan mengganti data saat ini.">
        <Row title="Cadangkan data">
          <Button onClick={() => void downloadBackup()}>
            Unduh cadangan
          </Button>
        </Row>
        <SaveLocationRows />
        <Row title="Pulihkan dari cadangan">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) restore(f);
              e.target.value = '';
            }}
          />
          <Button onClick={() => fileRef.current?.click()}>
            Pilih berkas
          </Button>
        </Row>
      </SettingsGroup>
      <SettingsGroup title="Ganti atau hapus data" desc="Simpan cadangan sebelum memuat contoh atau menghapus isi buku.">
        <Row title="Data contoh">
          <Button onClick={loadSample}>
            Muat contoh
          </Button>
        </Row>
        <Row title="Atur ulang" desc="Hapus seluruh data dan mulai dari awal.">
          <Button variant="danger-ghost" onClick={reset}>
            Atur ulang data
          </Button>
        </Row>
      </SettingsGroup>
    </div>
  );
}
