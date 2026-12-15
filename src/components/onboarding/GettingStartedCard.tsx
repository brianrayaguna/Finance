import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight } from '../../lib/glyphs';
import { useData } from '../../store/data';
import { usePrefs, useUI } from '../../store/ui';

export function GettingStartedCard() {
  const navigate = useNavigate();
  const data = useData((s) => s.data);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const backupDone = usePrefs((s) => s.backupDone);
  const setPrefs = usePrefs((s) => s.set);
  const openTx = useUI((s) => s.openTx);

  const nonOpeningCount = data.transactions.filter((t) => t.type !== 'opening').length;
  const hasOpening = data.transactions.some((t) => t.type === 'opening');
  const activeWallets = data.accounts.filter(
    (a) => !a.archived && (a.subtype === 'cash' || a.subtype === 'bank' || a.subtype === 'ewallet' || a.subtype === 'credit_card'),
  ).length;

  const steps = [
    {
      id: 'wallet',
      title: 'Tambahkan dompet atau saldo awal',
      hint: 'Catat rekening bank, kas tunai, atau dompet digital Anda',
      done: activeWallets > 1 || hasOpening,
      run: () => navigate('/dompet'),
    },
    {
      id: 'tx',
      title: 'Catat transaksi pertama',
      hint: 'Pengeluaran harian, pemasukan, atau transfer antardompet',
      done: nonOpeningCount > 0,
      run: () => openTx({ type: 'expense' }),
    },
    {
      id: 'budget',
      title: 'Atur anggaran bulanan',
      hint: 'Tetapkan batas pengeluaran per kategori agar arus kas terkendali',
      done: data.budgets.length > 0,
      run: () => navigate('/anggaran'),
    },
    {
      id: 'profile',
      title: 'Lengkapi profil atau cadangkan data',
      hint: 'Isi nama buku di Pengaturan atau unduh berkas cadangan JSON',
      done: Boolean(data.profile.name?.trim()) || backupDone,
      run: () => navigate('/pengaturan/profil'),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  if (onboardingDismissed || nonOpeningCount >= 3 || completedCount >= steps.length) return null;

  return (
    <section className="card gs-card no-print" aria-label="Panduan memulai">
      <div className="gs-head">
        <div>
          <h2 className="gs-title">Mulai di sini</h2>
          <p className="gs-sub">{completedCount} dari {steps.length} langkah selesai</p>
        </div>
        <button type="button" className="gs-dismiss" onClick={() => setPrefs({ onboardingDismissed: true })}>
          Sembunyikan panduan
        </button>
      </div>

      <div className="gs-track" aria-hidden>
        {steps.map((s) => (
          <span key={s.id} className={`gs-seg${s.done ? ' done' : ''}`} />
        ))}
      </div>

      <ul className="gs-list">
        {steps.map((s) => (
          <li key={s.id}>
            <button type="button" className={`gs-row${s.done ? ' done' : ''}`} onClick={s.run}>
              <span className="gs-check" aria-hidden>
                {s.done && <Check />}
              </span>
              <span className="gs-text">
                <span className="gs-row-title">{s.title}</span>
                <span className="gs-row-hint">{s.hint}</span>
              </span>
              <ChevronRight className="gs-chev" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
