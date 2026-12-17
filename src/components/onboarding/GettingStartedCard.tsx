import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, Layers, MapFold, Tag, Target } from '../../lib/glyphs';
import { useWindowClass } from '../../hooks/useApp';
import type { AppData } from '../../accounting/types';
import { useData } from '../../store/data';
import { usePrefs } from '../../store/ui';

export function isGettingStartedVisible(data: AppData, onboardingDismissed: boolean): boolean {
  if (onboardingDismissed) return false;
  const nonOpeningCount = data.transactions.filter((t) => t.type !== 'opening').length;
  const hasOpening = data.transactions.some((t) => t.type === 'opening');
  const activeWallets = data.accounts.filter(
    (a) => !a.archived && (a.subtype === 'cash' || a.subtype === 'bank' || a.subtype === 'ewallet' || a.subtype === 'credit_card'),
  ).length;
  const doneCount =
    Number(activeWallets > 1 || hasOpening) +
    Number(nonOpeningCount > 0) +
    Number(data.goals.length > 0) +
    Number(data.budgets.length > 0);
  return doneCount < 4;
}

export function GettingStartedCard() {
  const data = useData((s) => s.data);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const setPrefs = usePrefs((s) => s.set);
  const isCompact = useWindowClass() === 'compact';
  const [showDone, setShowDone] = useState(false);

  const nonOpeningCount = data.transactions.filter((t) => t.type !== 'opening').length;
  const hasOpening = data.transactions.some((t) => t.type === 'opening');
  const activeWallets = data.accounts.filter(
    (a) => !a.archived && (a.subtype === 'cash' || a.subtype === 'bank' || a.subtype === 'ewallet' || a.subtype === 'credit_card'),
  ).length;
  const firstName = data.profile.name?.trim().split(/\s+/)[0];

  const steps = [
    {
      id: 'account',
      title: 'Tambah akun',
      icon: Layers,
      done: activeWallets > 1 || hasOpening,
      to: '/dompet',
    },
    {
      id: 'categories',
      title: 'Sesuaikan kategori',
      icon: Tag,
      done: nonOpeningCount > 0,
      to: '/akun',
    },
    {
      id: 'goal',
      title: 'Buat target',
      icon: Target,
      done: data.goals.length > 0,
      to: '/anggaran#target',
    },
    {
      id: 'budget',
      title: 'Buat anggaran',
      icon: MapFold,
      done: data.budgets.length > 0,
      to: '/anggaran',
    },
  ];

  const completed = steps.filter((s) => s.done);
  const pending = steps.filter((s) => !s.done);
  const completedCount = completed.length;
  if (onboardingDismissed || completedCount >= steps.length) return null;

  const pct = completedCount / steps.length;
  const ringR = 14;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC * (1 - pct);

  if (isCompact) {
    return (
      <section className="card gs-card no-print" aria-label="Langkah awal">
        <div className="gs-head">
          <div className="gs-head-stack">
            <h2 className="gs-title">Langkah awal</h2>
            <span className="gs-sub">
              {firstName ? `${firstName}, mari selesaikan pengaturan Anda` : 'Selesaikan pengaturan akun Anda'}
            </span>
          </div>
          <span className="gs-count num">{completedCount}/{steps.length}</span>
        </div>

        <div className="gs-track" aria-hidden>
          {steps.map((s) => (
            <span key={s.id} className={`gs-seg${s.done ? ' done' : ''}`} />
          ))}
        </div>

        <ul className="gs-list" role="list">
          {steps.map((s) => {
            const Icon = s.icon;
            return (
              <li key={s.id}>
                <Link to={s.to} className={`gs-row${s.done ? ' done' : ''}`}>
                  <span className="gs-step-ico" aria-hidden>
                    <Icon />
                  </span>
                  <span className="gs-row-title">{s.title}</span>
                  <span className={`gs-check${s.done ? ' done' : ''}`} aria-hidden>
                    {s.done && <Check />}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        <button type="button" className="gs-dismiss" onClick={() => setPrefs({ onboardingDismissed: true })}>
          Jelajahi sendiri
        </button>
      </section>
    );
  }

  return (
    <section className="card gs-card is-web no-print" aria-label="Langkah awal">
      <div className="gs-head">
        <div className="gs-head-stack">
          <h2 className="gs-title">Langkah awal</h2>
          <span className="gs-sub">
            {firstName ? `${firstName}, mari selesaikan pengaturan Anda` : 'Selesaikan pengaturan akun Anda'}
          </span>
        </div>
        <div className="gs-ring" aria-label={`${completedCount} dari ${steps.length} langkah selesai`}>
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden>
            <circle cx="18" cy="18" r={ringR} fill="none" stroke="var(--surface-3)" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r={ringR}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={ringC}
              strokeDashoffset={ringOffset}
              transform="rotate(-90 18 18)"
            />
          </svg>
          <span className="gs-ring-txt num">{completedCount}/{steps.length}</span>
        </div>
      </div>

      <ul className="gs-list" role="list">
        {pending.map((s, idx) => {
          const Icon = s.icon;
          return (
            <li key={s.id}>
              <Link to={s.to} className={`gs-row${idx === 0 ? ' is-next' : ''}`}>
                <span className="gs-step-ico" aria-hidden>
                  <Icon />
                </span>
                <span className="gs-row-title">{s.title}</span>
                {idx === 0 && <span className="gs-next-pill">Berikutnya</span>}
                <ChevronRight className="mn-row-chev" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>

      {completedCount > 0 && (
        <div className="gs-done-group">
          <button
            type="button"
            className="gs-done-toggle"
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
          >
            <span>Selesai ({completedCount})</span>
            <ChevronDown className={`gs-done-chev${showDone ? ' is-open' : ''}`} aria-hidden />
          </button>
          {showDone && (
            <ul className="gs-list is-done-list" role="list">
              {completed.map((s) => (
                <li key={s.id}>
                  <Link to={s.to} className="gs-row done">
                    <span className="gs-sq-check" aria-hidden>
                      <Check />
                    </span>
                    <span className="gs-row-title">{s.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <button type="button" className="gs-dismiss" onClick={() => setPrefs({ onboardingDismissed: true })}>
        Jelajahi sendiri
      </button>
    </section>
  );
}
