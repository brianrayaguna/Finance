import { useEffect, useState } from 'react';
import { useToday } from '../../hooks/useApp';
import { MONTHS, addMonths, endOfMonth, formatDate, startOfMonth } from '../../lib/format';
import { Lock } from '../../lib/glyphs';
import { isImeComposing } from '../../lib/layers';
import { getData, updateProfile, useData } from '../../store/data';
import { notify } from '../../store/history';
import { confirm } from '../../store/ui';
import { DatePicker } from '../ui/DatePicker';
import { Button, Field, TextInput } from '../ui/primitives';
import { Select } from '../ui/Select';
import { SettingsGroup } from './SettingsParts';

// Draf tetap hidup saat berpindah bagian. Perubahan profil dari luar membatalkan draf lama.
export function useProfileDraft() {
  const profile = useData((s) => s.data.profile);
  const [name, setName] = useState(profile.name);
  const [entity, setEntity] = useState(profile.entityName);
  useEffect(() => {
    setName(profile.name);
    setEntity(profile.entityName);
  }, [profile.name, profile.entityName]);

  return { profile, name, entity, setName, setEntity };
}

export function GeneralSettings({ draft }: { draft: ReturnType<typeof useProfileDraft> }) {
  const { profile, name, entity, setName, setEntity } = draft;
  const today = useToday();
  const dirty = name.trim() !== profile.name || entity.trim() !== profile.entityName;

  const saveProfile = () => {
    notify('Profil disimpan', updateProfile({ name: name.trim(), entityName: entity.trim() }));
  };
  const onProfileKey = (e: React.KeyboardEvent) => {
    if (!isImeComposing(e) && e.key === 'Enter' && dirty) saveProfile();
  };

  const setLock = async (date: string) => {
    const cur = profile.lockDate ?? '';
    if (date === cur) return;
    const unlocking = !date;
    const n = unlocking ? 0 : getData().transactions.filter((t) => t.date <= date).length;
    const ok = await confirm(
      unlocking
        ? {
            title: 'Buka kunci periode?',
            message: `Transaksi sampai ${formatDate(cur, 'long')} akan bisa diubah dan dihapus lagi. Laporan periode itu dapat berubah.`,
            confirmLabel: 'Buka kunci',
            tone: 'danger',
          }
        : {
            title: `Kunci buku sampai ${formatDate(date, 'long')}?`,
            message: `${n.toLocaleString('id-ID')} transaksi pada atau sebelum tanggal ini tidak dapat ditambah, diubah, atau dihapus sampai kunci dibuka. Laporan periode itu tidak akan berubah lagi.`,
            confirmLabel: 'Kunci periode',
          },
    );
    if (!ok) return;
    notify(
      unlocking ? 'Kunci periode dibuka' : `Buku dikunci sampai ${formatDate(date, 'long')}`,
      updateProfile({ lockDate: date || undefined }, unlocking ? 'Buka kunci periode' : 'Kunci periode'),
    );
  };

  return (
    <div id="set-profil">
      <SettingsGroup title="Identitas" desc="Nama Anda muncul di bilah sisi dan nama buku di bagian atas laporan.">
        <div className="profile-fields" data-form>
          <Field label="Nama Anda">
            <TextInput value={name} onChange={setName} placeholder="Nama lengkap" data-field onKeyDown={onProfileKey} />
          </Field>
          <Field label="Nama buku atau entitas">
            <TextInput value={entity} onChange={setEntity} placeholder="Keuangan pribadi" data-field onKeyDown={onProfileKey} />
          </Field>
        </div>
        <div className="set-actions">
          <Button variant="primary" disabled={!dirty} onClick={saveProfile}>
            Simpan perubahan
          </Button>
          {dirty && (
            <Button
              variant="ghost"
              onClick={() => {
                setName(profile.name);
                setEntity(profile.entityName);
              }}
            >
              Batal
            </Button>
          )}
        </div>
      </SettingsGroup>
      <SettingsGroup title="Tahun buku" desc="Pilih bulan pertama dalam tahun pembukuan. Perubahan langsung tersimpan.">
        <Select
          ariaLabel="Awal tahun buku"
          value={String(profile.fiscalYearStartMonth)}
          onChange={(v) => notify(`Tahun buku dimulai ${MONTHS[Number(v) - 1]}`, updateProfile({ fiscalYearStartMonth: Number(v) }, 'Ubah tahun buku'))}
          options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
        />
      </SettingsGroup>
      <SettingsGroup title="Tutup buku" desc="Lindungi transaksi, saldo awal, dan aset tetap sampai tanggal yang dipilih.">
        <div className="period-lock">
          <span role="status" className="period-status">
            {profile.lockDate && <Lock />}
            {profile.lockDate ? `Dikunci hingga ${formatDate(profile.lockDate, 'long')}` : 'Periode terbuka'}
          </span>
          <DatePicker
            triggerLabel={profile.lockDate ? 'Ubah kunci' : 'Kunci periode'}
            value={profile.lockDate ?? ''}
            onChange={setLock}
            clearable={!!profile.lockDate}
            clearLabel="Buka kunci"
            max={today}
            presets={[
              { label: 'Akhir bulan lalu', date: endOfMonth(addMonths(startOfMonth(today), -1)) },
              { label: 'Akhir tahun lalu', date: `${Number(today.slice(0, 4)) - 1}-12-31` },
            ]}
          />
        </div>
      </SettingsGroup>
    </div>
  );
}
