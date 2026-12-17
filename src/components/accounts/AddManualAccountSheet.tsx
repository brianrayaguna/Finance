import { useState } from 'react';
import { ArrowLeft, ChevronRight } from '../../lib/glyphs';
import { SUBTYPE_META } from '../../accounting/coa';
import type { AccountSubtype } from '../../accounting/types';
import { createWallet, useData } from '../../store/data';
import { notify } from '../../store/history';
import { isLocked } from '../../accounting/lock';
import { addDays, formatDate, todayISO } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { AmountInput } from '../ui/AmountInput';
import { DatePicker } from '../ui/DatePicker';
import { ColorPicker, IconPicker } from '../ui/Pickers';
import { Button, Field, IconTile, Switch, TextInput } from '../ui/primitives';

interface AccountTypeChoice {
  subtype: AccountSubtype;
  label: string;
  desc: string;
  icon: string;
  color: string;
}

const ACCOUNT_TYPE_CHOICES: AccountTypeChoice[] = [
  { subtype: 'bank', label: 'Rekening Bank', desc: 'Tabungan, giro, atau deposito', icon: 'landmark', color: '#3B6A96' },
  { subtype: 'ewallet', label: 'Dompet Digital', desc: 'GoPay, OVO, DANA, ShopeePay', icon: 'smartphone', color: '#24A064' },
  { subtype: 'cash', label: 'Kas Tunai', desc: 'Uang tunai di dompet atau brankas', icon: 'wallet', color: '#4C8A58' },
  { subtype: 'investment', label: 'Investasi', desc: 'Reksa dana, saham, obligasi, emas', icon: 'trending-up', color: '#85578F' },
  { subtype: 'credit_card', label: 'Kartu Kredit / PayLater', desc: 'Tagihan kartu kredit atau cicilan', icon: 'credit-card', color: '#D63B3B' },
  { subtype: 'other_asset', label: 'Aset Lainnya', desc: 'Properti, kendaraan, atau aset manual', icon: 'building', color: '#8A6546' },
  { subtype: 'loan', label: 'Pinjaman / Liabilitas', desc: 'KPR, kredit kendaraan, atau pinjaman', icon: 'handshake', color: '#F26430' },
];

export function AddManualAccountSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (accountId: string) => void;
}) {
  const accounts = useData((s) => s.data.accounts);
  const lockDate = useData((s) => s.data.profile.lockDate);

  const [step, setStep] = useState<'pick' | 'form'>('pick');
  const [subtype, setSubtype] = useState<AccountSubtype>('bank');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('landmark');
  const [color, setColor] = useState('#3B6A96');
  const [opening, setOpening] = useState<number | null>(null);
  const [openingDate, setOpeningDate] = useState(todayISO());
  const [hideInList, setHideInList] = useState(false);
  const [hideFromNetWorth, setHideFromNetWorth] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [tried, setTried] = useState(false);

  const resetAndClose = () => {
    setStep('pick');
    setName('');
    setOpening(null);
    setHideInList(false);
    setHideFromNetWorth(false);
    setShowAppearance(false);
    setTried(false);
    onClose();
  };

  const pickType = (choice: AccountTypeChoice) => {
    setSubtype(choice.subtype);
    setIcon(choice.icon);
    setColor(choice.color);
    setStep('form');
  };

  const duplicateName = accounts.some((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase());
  const nameErr = !name.trim() ? 'Nama akun wajib diisi' : duplicateName ? 'Nama sudah dipakai akun lain' : null;
  const openingAmt = opening ?? 0;
  const openingErr =
    openingAmt !== 0 && isLocked(openingDate, lockDate)
      ? `Periode sampai ${formatDate(lockDate!)} sudah dikunci`
      : null;

  const isLiability = SUBTYPE_META[subtype].type === 'liability';

  const submit = () => {
    setTried(true);
    if (nameErr || openingErr) return;
    const trimmed = name.trim();
    const res = createWallet({
      name: trimmed,
      subtype,
      icon,
      color,
      hideInList: hideInList || undefined,
      hideFromNetWorth: hideFromNetWorth || undefined,
      opening: openingAmt,
      openingDate,
    });
    if (!res.historyId) return;
    notify(`${trimmed} ditambahkan`, res.historyId);
    onCreated?.(res.account.id);
    resetAndClose();
  };

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title={step === 'pick' ? 'Tambah Akun' : `Tambah ${SUBTYPE_META[subtype].label}`}
      subtitle={step === 'pick' ? 'Pilih jenis akun manual yang ingin dilacak' : undefined}
      size="md"
      headerExtra={
        step === 'form' ? (
          <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => setStep('pick')}>
            Jenis
          </Button>
        ) : null
      }
      onSubmit={step === 'form' ? submit : undefined}
      submitLabel="Simpan Akun"
    >
      {step === 'pick' ? (
        <div className="acc-type-list" role="list">
          {ACCOUNT_TYPE_CHOICES.map((c) => (
            <button key={c.subtype} type="button" className="acc-type-row" onClick={() => pickType(c)}>
              <IconTile icon={c.icon} color={c.color} round solid size="md" />
              <div className="acc-type-body">
                <strong>{c.label}</strong>
                <span>{c.desc}</span>
              </div>
              <ChevronRight className="acc-type-chev" aria-hidden />
            </button>
          ))}
        </div>
      ) : (
        <div className="mn-sheet-form">
          <div className="mn-sheet-hero-ico">
            <IconTile icon={icon} color={color} round solid size="lg" />
            <button type="button" className="mn-link-btn" onClick={() => setShowAppearance((v) => !v)}>
              {showAppearance ? 'Sembunyikan ikon & warna' : 'Ubah ikon & warna'}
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
            <Field label="Nama akun" error={tried && nameErr}>
              <TextInput
                value={name}
                onChange={setName}
                placeholder={isLiability ? 'mis. Kartu Kredit BCA' : 'mis. Tabungan BCA'}
                invalid={tried && !!nameErr}
                autoFocus
                data-field
              />
            </Field>
            <div className="mn-kv-grid2">
              <Field label={isLiability ? 'Saldo terutang awal' : 'Saldo saat ini'} error={tried && openingErr}>
                <AmountInput
                  variant="inline"
                  value={opening}
                  onChange={setOpening}
                  placeholder="0"
                  allowNegative={!isLiability}
                  invalid={tried && !!openingErr}
                />
              </Field>
              <Field label="Per tanggal">
                <DatePicker
                  value={openingDate}
                  onChange={setOpeningDate}
                  compact
                  min={lockDate ? addDays(lockDate, 1) : undefined}
                  invalid={tried && !!openingErr}
                />
              </Field>
            </div>
          </div>

          <div className="mn-vis-group">
            <span className="mn-section-eyebrow">Pengaturan Visibilitas</span>
            <label className="mn-toggle-row">
              <span className="mn-toggle-copy">
                <strong>Sembunyikan di daftar akun</strong>
                <span>Tetap tersimpan tetapi tidak tampil di daftar utama</span>
              </span>
              <Switch checked={hideInList} onChange={setHideInList} label="Sembunyikan di daftar akun" />
            </label>
            <label className="mn-toggle-row">
              <span className="mn-toggle-copy">
                <strong>Sembunyikan dari kekayaan bersih</strong>
                <span>Kecualikan saldo dari total kekayaan bersih &amp; grafik</span>
              </span>
              <Switch checked={hideFromNetWorth} onChange={setHideFromNetWorth} label="Sembunyikan dari kekayaan bersih" />
            </label>
          </div>
        </div>
      )}
    </Modal>
  );
}
