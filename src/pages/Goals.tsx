import { useMemo, useState } from 'react';
import { ArrowLeft, Ellipsis, Pencil, Plus, Target, Trash2 } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { deleteGoal, useData } from '../store/data';
import { confirmDelete } from '../store/history';
import { goalProgress } from '../accounting/goals';
import { goalMonthlyContributions } from '../accounting/consumer';
import { formatDate, formatMoney, formatPercent } from '../lib/format';
import { Badge, Button, EmptyState, IconTile, Progress } from '../components/ui/primitives';
import { Menu } from '../components/ui/Popover';
import { MonarchBarChart } from '../components/charts/MonarchCharts';
import { useGoalModal } from '../components/goals/GoalModal';
import { useTopbar } from '../components/layout/TopbarContext';
import '../styles/pages/budgets.css';

const STATUS_BADGE = {
  done: ['pos', 'Tercapai'],
  on_track: ['pos', 'Sesuai jalur'],
  behind: ['warn', 'Perlu percepatan'],
  overdue: ['neg', 'Lewat tenggat'],
  no_date: ['default', 'Tanpa tenggat'],
  unlinked: ['warn', 'Belum ditautkan'],
} as const;

export default function Goals() {
  const b = useBooks();
  const today = useToday();
  const goals = useData((s) => s.data.goals);
  const goalModal = useGoalModal();
  const [detailId, setDetailId] = useState<string | null>(null);

  const sorted = useMemo(
    () =>
      [...goals]
        .sort((a, x) => (a.priority ?? 999) - (x.priority ?? 999) || a.createdAt - x.createdAt)
        .map((g, idx) => ({ ...goalProgress(b, g, today), rank: g.priority ?? idx + 1 })),
    [b, goals, today],
  );

  const active = useMemo(() => (detailId ? sorted.find((x) => x.goal.id === detailId) ?? null : null), [sorted, detailId]);

  const contribHistory = useMemo(() => {
    if (!active) return [];
    return goalMonthlyContributions(b.data, active.goal, today.slice(0, 7), 6);
  }, [b.data, active, today]);

  const removeGoal = async (id: string, name: string) => {
    const ok = await confirmDelete({
      title: `Hapus target "${name}"?`,
      message: 'Saldo dompet tidak berubah; hanya target tabungan yang dihapus.',
      run: () => deleteGoal(id),
      notice: `Target ${name} dihapus`,
    });
    if (ok && detailId === id) setDetailId(null);
  };

  useTopbar(
    active
      ? {
          title: active.goal.name,
          onBack: () => setDetailId(null),
          backLabel: 'Kembali ke daftar Target',
          right: (
            <Menu
              ariaLabel={`Opsi ${active.goal.name}`}
              items={[
                { label: 'Ubah target', icon: Pencil, onSelect: () => goalModal.openEdit(active.goal) },
                {
                  label: 'Hapus target',
                  icon: Trash2,
                  danger: true,
                  onSelect: () => void removeGoal(active.goal.id, active.goal.name),
                },
              ]}
              trigger={(p) => (
                <button type="button" className="tb-btn" aria-label="Opsi target" {...p}>
                  <Ellipsis aria-hidden />
                </button>
              )}
            />
          ),
        }
      : {
          title: 'Target',
          right: (
            <button type="button" className="tb-btn" onClick={goalModal.openNew} aria-label="Tambah target">
              <Plus aria-hidden />
            </button>
          ),
        },
    [active?.goal.id, active?.goal.name],
  );

  if (active) {
    const [tone, label] = STATUS_BADGE[active.status];
    const linkedNames = active.goal.accountIds
      .map((id) => b.acc.get(id)?.name)
      .filter((x): x is string => !!x);

    return (
      <div className="gls-page">
        <header className="gls-desk-head">
          <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => setDetailId(null)}>
            Target
          </Button>
          <h1 className="page-title">{active.goal.name}</h1>
          <Button size="sm" icon={Pencil} onClick={() => goalModal.openEdit(active.goal)}>
            Ubah target
          </Button>
        </header>

        <section className="card mn-card gls-detail-hero">
          <IconTile icon={active.goal.icon} color={active.goal.color} round solid size="lg" />
          <Badge tone={tone} dot>
            {label}
          </Badge>
          <div className="gls-detail-val num money-val">{formatMoney(active.current)}</div>
          <div className="gls-detail-sub num">
            dari target <strong className="money-val">{formatMoney(active.goal.target)}</strong> ({formatPercent(active.pct, 0)})
          </div>
          <div className="gls-detail-prog">
            <Progress value={active.pct} color={active.goal.color} label={active.goal.name} />
          </div>
        </section>

        <section className="card mn-card acc-detail-card">
          <div className="acc-detail-sec-head">
            <h2>Kontribusi Bulanan</h2>
            {active.goal.monthlyBudget ? (
              <span className="acc-see-all num money-val">Rencana {formatMoney(active.goal.monthlyBudget)}/bln</span>
            ) : null}
          </div>
          <div className="p-4">
            <MonarchBarChart
              mode="single"
              singleColor={active.goal.color}
              items={contribHistory.map((m) => ({
                key: m.month,
                label: m.label,
                shortLabel: m.label,
                value: m.amount,
              }))}
              ariaLabel={`Kontribusi bulanan ${active.goal.name}`}
            />
          </div>
        </section>

        <section className="card mn-card acc-detail-card">
          <div className="acc-detail-sec-head">
            <h2>Pengaturan</h2>
            <button type="button" className="acc-see-all" onClick={() => goalModal.openEdit(active.goal)}>
              Ubah
            </button>
          </div>
          <dl className="acc-summary-kv">
            <div className="acc-kv-row">
              <dt>Prioritas target</dt>
              <dd className="num">#{active.rank}</dd>
            </div>
            <div className="acc-kv-row">
              <dt>Akun tertaut</dt>
              <dd>{linkedNames.length ? linkedNames.join(', ') : 'Belum ditautkan'}</dd>
            </div>
            <div className="acc-kv-row">
              <dt>Sisa yang dibutuhkan</dt>
              <dd className="num money-val">{formatMoney(active.remaining)}</dd>
            </div>
            <div className="acc-kv-row">
              <dt>Tenggat target</dt>
              <dd>{active.goal.targetDate ? formatDate(active.goal.targetDate, 'long') : 'Tidak ditentukan'}</dd>
            </div>
            {active.projected && active.status !== 'done' && (
              <div className="acc-kv-row">
                <dt>Perkiraan tercapai</dt>
                <dd>{formatDate(active.projected, 'long')}</dd>
              </div>
            )}
          </dl>
        </section>

        {goalModal.node}
      </div>
    );
  }

  return (
    <div className="gls-page">
      <header className="gls-desk-head">
        <h1 className="page-title">Target Tabungan</h1>
        <Button size="sm" variant="primary" icon={Plus} onClick={goalModal.openNew}>
          Tambah target
        </Button>
      </header>

      {sorted.length === 0 ? (
        <div className="card mn-card">
          <EmptyState
            icon={Target}
            title="Belum ada target tabungan"
            text="Buat target seperti Dana Darurat, DP Rumah, atau Liburan dan tautkan dengan dompet tabungan Anda."
            action={
              <Button variant="primary" icon={Plus} onClick={goalModal.openNew}>
                Buat target pertama
              </Button>
            }
          />
        </div>
      ) : (
        <div className="gls-grid">
          {sorted.map((item) => {
            const [tone, label] = STATUS_BADGE[item.status];
            return (
              <button
                key={item.goal.id}
                type="button"
                className="card mn-card gls-card"
                onClick={() => setDetailId(item.goal.id)}
              >
                <div className="gls-card-top">
                  <IconTile icon={item.goal.icon} color={item.goal.color} round solid size="md" />
                  <div className="gls-card-title">
                    <strong className="truncate">{item.goal.name}</strong>
                    <span>{item.goal.targetDate ? `Tenggat ${formatDate(item.goal.targetDate)}` : 'Tanpa tenggat'}</span>
                  </div>
                  <span className="gls-prio-pill num">#{item.rank}</span>
                </div>

                <Progress value={item.pct} color={item.goal.color} label={item.goal.name} />

                <div className="gls-card-nums num">
                  <strong className="money-val">{formatMoney(item.current)}</strong>
                  <span>
                    dari <span className="money-val">{formatMoney(item.goal.target)}</span> ({formatPercent(item.pct, 0)})
                  </span>
                </div>

                <div className="row between">
                  <Badge tone={tone} dot>
                    {label}
                  </Badge>
                  {item.perMonth !== null && item.remaining > 0 && (
                    <span className="fs-xs muted num money-val">Butuh {formatMoney(item.perMonth)}/bln</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {goalModal.node}
    </div>
  );
}
