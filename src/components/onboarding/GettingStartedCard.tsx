import { useNavigate } from 'react-router-dom';
import { BookOpen, Check, Flag, Layers, Tag } from '../../lib/glyphs';
import { useData } from '../../store/data';
import { usePrefs } from '../../store/ui';

export function GettingStartedCard() {
  const navigate = useNavigate();
  const data = useData((s) => s.data);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const setPrefs = usePrefs((s) => s.set);

  const nonOpeningCount = data.transactions.filter((t) => t.type !== 'opening').length;
  const hasOpening = data.transactions.some((t) => t.type === 'opening');
  const activeWallets = data.accounts.filter(
    (a) => !a.archived && (a.subtype === 'cash' || a.subtype === 'bank' || a.subtype === 'ewallet' || a.subtype === 'credit_card'),
  ).length;
  const firstName = data.profile.name?.trim().split(/\s+/)[0];

  const steps = [
    {
      id: 'account',
      title: 'Tambah akun atau saldo awal',
      icon: Layers,
      done: activeWallets > 1 || hasOpening,
      run: () => navigate('/dompet'),
    },
    {
      id: 'categories',
      title: 'Sesuaikan kategori',
      icon: Tag,
      done: nonOpeningCount > 0,
      run: () => navigate('/akun'),
    },
    {
      id: 'goal',
      title: 'Buat target tabungan',
      icon: Flag,
      done: data.goals.length > 0,
      run: () => navigate('/anggaran'),
    },
    {
      id: 'budget',
      title: 'Buat anggaran bulanan',
      icon: BookOpen,
      done: data.budgets.length > 0,
      run: () => navigate('/anggaran'),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  if (onboardingDismissed || nonOpeningCount >= 3 || completedCount >= steps.length) return null;

  return (
    <section className="card gs-card no-print" aria-label="Mulai cepat">
      <div className="gs-head">
        <div className="gs-head-inline">
          <h2 className="gs-title">Mulai cepat</h2>
          <span className="gs-sub">
            {firstName ? `${firstName}, mari lengkapi pengaturan akun Anda` : 'Mari lengkapi pengaturan akun Anda'}
          </span>
        </div>
      </div>

      <div className="gs-track" aria-hidden>
        {steps.map((s) => (
          <span key={s.id} className={`gs-seg${s.done ? ' done' : ''}`} />
        ))}
      </div>

      <ul className="gs-list">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <li key={s.id}>
              <button type="button" className={`gs-row${s.done ? ' done' : ''}`} onClick={s.run}>
                <span className="gs-step-ico" aria-hidden>
                  <Icon />
                </span>
                <span className="gs-row-title">{s.title}</span>
                <span className={`gs-check${s.done ? ' done' : ''}`} aria-hidden>
                  {s.done && <Check />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <button type="button" className="gs-dismiss" onClick={() => setPrefs({ onboardingDismissed: true })}>
        Sembunyikan panel ini
      </button>
    </section>
  );
}
