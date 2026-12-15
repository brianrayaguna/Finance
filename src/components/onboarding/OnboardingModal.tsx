import { useEffect, useState } from 'react';
import {
  Banknote,
  BookOpen,
  Check,
  ChevronRight,
  FlaskConical,
  Landmark,
  SlidersHorizontal,
  Smartphone,
  Wallet,
} from '../../lib/glyphs';
import { SYS } from '../../accounting/coa';
import type { AccountSubtype } from '../../accounting/types';
import { formatMoney, todayISO } from '../../lib/format';
import { createWallet, replaceData, updateProfile, updateWallet, useData } from '../../store/data';
import { buildSampleData } from '../../store/sample';
import type { UiMode } from '../../app/nav';
import { toast, usePrefs, useUI } from '../../store/ui';
import { LogoMark } from '../brand/Logo';
import { Modal } from '../ui/Modal';
import { AmountInput } from '../ui/AmountInput';
import { Button, Field, TextInput } from '../ui/primitives';

type WalletPresetId = 'cash' | 'bank' | 'ewallet';

const WALLET_PRESETS: { id: WalletPresetId; label: string; subtype: AccountSubtype; icon: string; color: string; glyph: typeof Banknote }[] = [
  { id: 'cash', label: 'Kas Tunai', subtype: 'cash', icon: 'banknote', color: '#195b32', glyph: Banknote },
  { id: 'bank', label: 'Rekening Bank', subtype: 'bank', icon: 'landmark', color: '#1e5078', glyph: Landmark },
  { id: 'ewallet', label: 'Dompet Digital', subtype: 'ewallet', icon: 'smartphone', color: '#6b385a', glyph: Smartphone },
];

const SIMPLE_NAV_PREVIEW = ['Ringkasan', 'Transaksi', 'Dompet', 'Anggaran', 'Laporan'];
const ACCOUNTANT_NAV_PREVIEW = ['Ringkasan', 'Transaksi', 'Dompet', 'Jurnal Umum', 'Buku Besar', 'Neraca Saldo'];

export function OnboardingModal() {
  const profile = useData((s) => s.data.profile);
  const accounts = useData((s) => s.data.accounts);
  const txCount = useData((s) => s.data.transactions.length);
  const modePref = usePrefs((s) => s.mode);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const setPrefs = usePrefs((s) => s.set);
  const onboardingOpen = useUI((s) => s.onboardingOpen);
  const closeOnboarding = useUI((s) => s.closeOnboarding);

  const isEmptyBook = txCount === 0;
  const open = onboardingOpen || (!profile.onboarded && isEmptyBook && !onboardingDismissed);

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [entity, setEntity] = useState('');
  const [mode, setMode] = useState<UiMode>('simple');
  const [preset, setPreset] = useState<WalletPresetId>('cash');
  const [walletName, setWalletName] = useState('');
  const [opening, setOpening] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setName(profile.name);
    setEntity(profile.entityName || 'Keuangan pribadi');
    setMode(modePref);
    setPreset(isEmptyBook ? 'cash' : 'bank');
    setWalletName('');
    setOpening(null);
  }, [open, profile.name, profile.entityName, modePref, isEmptyBook]);

  const activePreset = WALLET_PRESETS.find((p) => p.id === preset) ?? WALLET_PRESETS[0];
  const resolvedEntity = entity.trim() || 'Keuangan pribadi';
  const resolvedWalletName = walletName.trim() || activePreset.label;

  const dismiss = () => {
    if (!profile.onboarded) updateProfile({ onboarded: true }, 'Lewati panduan awal');
    setPrefs({ onboardingDismissed: true });
    closeOnboarding();
  };

  const finish = () => {
    const cleanName = name.trim();
    const cleanEntity = entity.trim();
    const openAmt = opening && opening > 0 ? opening : 0;

    setPrefs({ mode });
    updateProfile(
      {
        name: cleanName,
        entityName: cleanEntity || 'Keuangan pribadi',
        onboarded: true,
      },
      'Pengaturan awal',
    );

    if (isEmptyBook) {
      const useDefaultCash = preset === 'cash' && (!walletName.trim() || walletName.trim().toLowerCase() === 'kas tunai');
      if (useDefaultCash) {
        if (openAmt > 0 && accounts.some((a) => a.id === SYS.cash)) {
          updateWallet(SYS.cash, {}, { amount: openAmt, date: todayISO() }, 'Saldo awal');
        }
      } else {
        createWallet({
          name: resolvedWalletName,
          subtype: activePreset.subtype,
          icon: activePreset.icon,
          color: activePreset.color,
          opening: openAmt,
          openingDate: todayISO(),
        });
      }
    } else if (walletName.trim() || openAmt > 0) {
      createWallet({
        name: resolvedWalletName,
        subtype: activePreset.subtype,
        icon: activePreset.icon,
        color: activePreset.color,
        opening: openAmt,
        openingDate: todayISO(),
      });
    }

    closeOnboarding();
    toast('Buku keuangan siap dipakai', { tone: 'success' });
  };

  const loadSample = () => {
    setPrefs({ mode, onboardingDismissed: true });
    replaceData(
      buildSampleData({
        ...profile,
        name: name.trim(),
        entityName: resolvedEntity,
        onboarded: true,
      }),
      'Muat data contoh',
    );
    closeOnboarding();
    toast('Data contoh dimuat', { tone: 'success' });
  };

  const navPreview = mode === 'simple' ? SIMPLE_NAV_PREVIEW : ACCOUNTANT_NAV_PREVIEW;

  return (
    <Modal
      open={open}
      onClose={dismiss}
      size="lg"
      className="onb-modal"
      bodyClassName="onb-modal-body"
      ariaLabel="Panduan awal Keuanganku"
      freezeBackground={false}
    >
      <div className="onb-shell">
        <div className="onb-main">
          <div className="onb-top">
            <div className="onb-brand">
              <LogoMark size={24} />
              <span>Keuanganku</span>
            </div>
            <span className="onb-step-label">Langkah {step + 1} dari 3</span>
          </div>

          <div className="onb-progress" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className={`onb-seg${i <= step ? ' active' : ''}`} />
            ))}
          </div>

          {step === 0 && (
            <div className="onb-content" data-form>
              <h2 className="onb-title">Siapkan buku keuangan Anda</h2>
              <p className="onb-desc">Semua data tersimpan lokal di perangkat Anda. Pilih tampilan yang paling cocok, bisa diubah kapan saja.</p>

              <div className="onb-fields">
                <Field label="Nama panggilan" optional>
                  <TextInput
                    value={name}
                    onChange={setName}
                    placeholder="Mis. Raka"
                    data-autofocus
                  />
                </Field>
                <Field label="Nama buku" optional>
                  <TextInput
                    value={entity}
                    onChange={setEntity}
                    placeholder="Keuangan pribadi"
                  />
                </Field>
              </div>

              <div className="onb-mode-wrap">
                <span className="field-label">Mode tampilan</span>
                <div className="onb-modes" role="radiogroup" aria-label="Mode tampilan">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'simple'}
                    className={`onb-mode-card${mode === 'simple' ? ' active' : ''}`}
                    onClick={() => setMode('simple')}
                  >
                    <span className="onb-mode-head">
                      <Wallet aria-hidden />
                      <strong>Pribadi</strong>
                      <span className="onb-tag">Sederhana</span>
                    </span>
                    <span className="onb-mode-desc">Fokus pada Ringkasan, Transaksi, Dompet, Anggaran, dan Laporan tanpa jargon akuntansi.</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'accountant'}
                    className={`onb-mode-card${mode === 'accountant' ? ' active' : ''}`}
                    onClick={() => setMode('accountant')}
                  >
                    <span className="onb-mode-head">
                      <BookOpen aria-hidden />
                      <strong>Pembukuan</strong>
                      <span className="onb-tag">Akuntan</span>
                    </span>
                    <span className="onb-mode-desc">Tampilkan Jurnal Umum, Buku Besar, Neraca Saldo, Aset Tetap, dan Persediaan lengkap.</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="onb-content" data-form>
              <h2 className="onb-title">{isEmptyBook ? 'Dompet pertama & saldo awal' : 'Tambah dompet baru (opsional)'}</h2>
              <p className="onb-desc">
                {isEmptyBook
                  ? 'Masukkan saldo saat ini agar Ringkasan langsung menampilkan posisi keuangan Anda. Boleh dikosongkan dan diisi nanti.'
                  : 'Buku Anda sudah berisi transaksi. Tambahkan dompet baru bila perlu, atau langsung lanjut ke ringkasan.'}
              </p>

              <div className="onb-presets" role="radiogroup" aria-label="Jenis dompet">
                {WALLET_PRESETS.map((p) => {
                  const Icon = p.glyph;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={preset === p.id}
                      className={`onb-preset${preset === p.id ? ' active' : ''}`}
                      onClick={() => setPreset(p.id)}
                    >
                      <Icon aria-hidden />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="onb-fields">
                <Field label="Nama dompet" optional>
                  <TextInput
                    value={walletName}
                    onChange={setWalletName}
                    placeholder={activePreset.label}
                  />
                </Field>
                <Field label="Saldo saat ini" optional hint="Tercatat sebagai saldo pembuka per hari ini">
                  <AmountInput
                    value={opening}
                    onChange={setOpening}
                    ariaLabel="Saldo saat ini"
                  />
                </Field>
              </div>

              {isEmptyBook && (
                <div className="onb-sample-row">
                  <span>Ingin melihat tampilan penuh lebih dulu?</span>
                  <button type="button" className="onb-sample-link" onClick={loadSample}>
                    <FlaskConical aria-hidden />
                    <span>Muat data contoh</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="onb-content">
              <div className="onb-done-badge" aria-hidden>
                <Check />
              </div>
              <h2 className="onb-title">Semua sudah siap</h2>
              <p className="onb-desc">Anda dapat mengubah profil, tema, dan menu kapan saja melalui Pengaturan.</p>

              <dl className="onb-summary">
                <div>
                  <dt>Buku</dt>
                  <dd>{resolvedEntity}</dd>
                </div>
                {name.trim() && (
                  <div>
                    <dt>Nama</dt>
                    <dd>{name.trim()}</dd>
                  </div>
                )}
                <div>
                  <dt>Mode</dt>
                  <dd>{mode === 'simple' ? 'Pribadi (Sederhana)' : 'Pembukuan (Akuntan)'}</dd>
                </div>
                {(isEmptyBook || walletName.trim() || (opening ?? 0) > 0) && (
                  <div>
                    <dt>{isEmptyBook ? 'Dompet awal' : 'Dompet tambahan'}</dt>
                    <dd>
                      {resolvedWalletName}
                      {opening && opening > 0 ? ` · ${formatMoney(opening)}` : ''}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          <div className="onb-actions">
            {step === 0 ? (
              <Button variant="ghost" onClick={dismiss}>
                Lewati
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
                Kembali
              </Button>
            )}
            <div className="onb-actions-right">
              {step === 1 && (
                <Button variant="ghost" onClick={dismiss}>
                  Lewati
                </Button>
              )}
              {step < 2 ? (
                <Button variant="primary" iconRight={ChevronRight} onClick={() => setStep((s) => s + 1)}>
                  Lanjut
                </Button>
              ) : (
                <Button variant="primary" iconRight={ChevronRight} onClick={finish}>
                  Buka Ringkasan
                </Button>
              )}
            </div>
          </div>
        </div>

        <aside className="onb-preview" aria-hidden>
          <div className="onb-preview-card">
            <div className="onb-pv-head">
              <div className="onb-pv-entity">
                <LogoMark size={18} />
                <span>{resolvedEntity}</span>
              </div>
              <span className="onb-pv-mode">
                <SlidersHorizontal />
                {mode === 'simple' ? 'Sederhana' : 'Akuntan'}
              </span>
            </div>

            <div className="onb-pv-greet">{name.trim() ? `Halo, ${name.trim()}` : 'Ringkasan keuangan'}</div>

            <div className="onb-pv-hero">
              <span className="onb-pv-lbl">Kekayaan bersih</span>
              <strong className="onb-pv-val num">{formatMoney(opening && opening > 0 ? opening : 0)}</strong>
              <span className="onb-pv-wallet">{resolvedWalletName}</span>
            </div>

            <div className="onb-pv-nav">
              {navPreview.map((item, i) => (
                <span key={item} className={`onb-pv-item${i === 0 ? ' active' : ''}`}>
                  {item}
                </span>
              ))}
            </div>
          </div>
          <p className="onb-pv-note">Pratinjau langsung berubah sesuai pilihan Anda. Data 100% lokal di perangkat ini.</p>
        </aside>
      </div>
    </Modal>
  );
}
