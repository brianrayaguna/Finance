import { useState } from 'react';
import { Archive, ArchiveRestore, Trash2 } from '../../lib/glyphs';
import { SUBTYPE_META, TYPE_LABEL } from '../../accounting/coa';
import type { Account, AccountSubtype } from '../../accounting/types';
import {
  accountUsage,
  adjustAccountBalanceHidden,
  deleteAccount,
  updateAccount,
  useData,
} from '../../store/data';
import { confirm } from '../../store/ui';
import { confirmDelete, notify } from '../../store/history';
import { todayISO } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { AmountInput } from '../ui/AmountInput';
import { ColorPicker, IconPicker } from '../ui/Pickers';
import { Button, Field, IconTile, Switch, TextInput } from '../ui/primitives';

const CONSUMER_SUBTYPES: AccountSubtype[] = ['bank', 'ewallet', 'cash', 'investment', 'credit_card', 'other_asset', 'loan', 'long_term_liability'];

export function EditAccountSheet({
  open,
  account,
  currentBalance,
  onClose,
  onDeleted,
}: {
  open: boolean;
  account: Account;
  currentBalance: number;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const accounts = useData((s) => s.data.accounts);

  const [name, setName] = useState(account.name);
  const [subtype, setSubtype] = useState<AccountSubtype>(account.subtype);
  const [balanceInput, setBalanceInput] = useState<number | null>(currentBalance);
  const [icon, setIcon] = useState(account.icon);
  const [color, setColor] = useState(account.color);
  const [hideInList, setHideInList] = useState(!!account.hideInList);
  const [hideFromNetWorth, setHideFromNetWorth] = useState(!!account.hideFromNetWorth);
  const [showAppearance, setShowAppearance] = useState(false);
  const [tried, setTried] = useState(false);

  const subtypeOptions = CONSUMER_SUBTYPES.filter((s) => SUBTYPE_META[s].type === account.type).map((s) => ({
    value: s,
    label: SUBTYPE_META[s].label,
    group: TYPE_LABEL[SUBTYPE_META[s].type],
  }));

  const duplicateName = accounts.some(
    (a) => a.id !== account.id && a.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  const nameErr = !name.trim() ? 'Nama akun wajib diisi' : duplicateName ? 'Nama sudah dipakai akun lain' : null;
  const balanceChanged = balanceInput !== null && Math.abs(balanceInput - currentBalance) >= 0.01;

  const submit = () => {
    setTried(true);
    if (nameErr) return;
    const trimmed = name.trim();
    const hid = updateAccount(
      account.id,
      {
        name: trimmed,
        subtype,
        icon,
        color,
        hideInList: hideInList || undefined,
        hideFromNetWorth: hideFromNetWorth || undefined,
      },
      `Ubah ${trimmed}`,
    );
    if (balanceChanged && balanceInput !== null) {
      const adj = adjustAccountBalanceHidden(account.id, balanceInput, currentBalance, todayISO());
      if (adj.historyId) {
        notify(`Saldo & detail ${trimmed} diperbarui`, adj.historyId);
        onClose();
        return;
      }
    }
    if (hid) notify(`${trimmed} diperbarui`, hid);
    onClose();
  };

  const toggleArchive = () => {
    const next = !account.archived;
    const hid = updateAccount(account.id, { archived: next }, next ? 'Arsipkan akun' : 'Aktifkan akun');
    if (hid) notify(`${account.name} ${next ? 'diarsipkan' : 'diaktifkan'}`, hid);
    onClose();
  };

  const remove = async () => {
    const used = accountUsage(account.id);
    if (used > 0) {
      const ok = await confirm({
        title: 'Akun sedang digunakan',
        message: `${account.name} dipakai oleh ${used} transaksi. Arsipkan agar tersembunyi tanpa merusak jurnal?`,
        confirmLabel: 'Arsipkan',
      });
      if (ok) toggleArchive();
      return;
    }
    if (
      await confirmDelete({
        title: `Hapus ${account.name}?`,
        message: 'Akun akan dihapus permanen dari daftar.',
        run: () => deleteAccount(account.id),
        notice: `${account.name} dihapus`,
      })
    ) {
      onDeleted?.();
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ubah Akun"
      size="md"
      headerExtra={
        !account.system ? (
          <div className="row gap-1">
            <Button size="sm" variant="ghost" icon={account.archived ? ArchiveRestore : Archive} onClick={toggleArchive}>
              {account.archived ? 'Aktifkan' : 'Arsipkan'}
            </Button>
            <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={remove} aria-label="Hapus akun" />
          </div>
        ) : null
      }
      onSubmit={submit}
      submitLabel="Simpan"
    >
      <div className="mn-sheet-form">
        <div className="mn-sheet-hero-ico">
          <IconTile icon={icon} color={color} round solid size="lg" />
          <button type="button" className="mn-link-btn" onClick={() => setShowAppearance((v) => !v)}>
            {showAppearance ? 'Tutup ikon & warna' : 'Ubah ikon & warna'}
          </button>
        </div>

        {showAppearance && (
          <div className="mn-appearance-box">
            <Field label="Warna">
              <ColorPicker value={color} onChange={setColor} />
            </Field>
            <Field label="Ikon">
              <IconPicker value={icon} color={color} onChange={setIcon} />
            </Field>
          </div>
        )}

        <div className="mn-kv-group">
          <Field label="Nama" error={tried && nameErr}>
            <TextInput value={name} onChange={setName} invalid={tried && !!nameErr} data-field />
          </Field>
          <Field
            label={account.type === 'liability' ? 'Saldo terutang saat ini' : 'Saldo saat ini'}
            hint={balanceChanged ? 'Menyimpan penyesuaian saldo tersembunyi hari ini (Arus Kas tidak terdistorsi)' : undefined}
          >
            <AmountInput variant="inline" value={balanceInput} onChange={setBalanceInput} allowNegative={account.type === 'asset'} />
          </Field>
          <Field label="Subtipe">
            <Select value={subtype} onChange={setSubtype} options={subtypeOptions} disabled={!!account.system || subtypeOptions.length <= 1} />
          </Field>
        </div>

        <div className="mn-vis-group">
          <span className="mn-section-eyebrow">Pengaturan Visibilitas</span>
          <label className="mn-toggle-row">
            <span className="mn-toggle-copy">
              <strong>Sembunyikan di daftar akun</strong>
              <span>Sembunyikan akun ini dari tampilan utama Akun</span>
            </span>
            <Switch checked={hideInList} onChange={setHideInList} label="Sembunyikan di daftar akun" />
          </label>
          <label className="mn-toggle-row">
            <span className="mn-toggle-copy">
              <strong>Sembunyikan saldo dari kekayaan bersih</strong>
              <span>Saldo tidak dihitung di grafik &amp; total kekayaan bersih</span>
            </span>
            <Switch checked={hideFromNetWorth} onChange={setHideFromNetWorth} label="Sembunyikan dari kekayaan bersih" />
          </label>
        </div>
      </div>
    </Modal>
  );
}
