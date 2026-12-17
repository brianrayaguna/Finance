import { useState } from 'react';
import { Plus, Wand2 } from '../lib/glyphs';
import type { TxRule } from '../accounting/types';
import { upsertRule, useData } from '../store/data';
import { Button, EmptyState, Switch } from '../components/ui/primitives';
import { RuleModal } from '../components/transactions/RuleModal';
import { useTopbar } from '../components/layout/TopbarContext';
import '../styles/pages/transactions.css';

export default function RulesPage() {
  const data = useData((s) => s.data);
  const rules = data.rules ?? [];
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TxRule | undefined>();

  const openNew = () => {
    setEditing(undefined);
    setModalOpen(true);
  };

  useTopbar(
    {
      title: 'Aturan',
      right: (
        <button type="button" className="tb-btn" onClick={openNew} aria-label="Buat aturan">
          <Plus aria-hidden />
        </button>
      ),
    },
    [],
  );

  const summarizeRule = (r: TxRule) => {
    const conds: string[] = [];
    if (r.match.textContains) conds.push(`mengandung "${r.match.textContains}"`);
    if (r.match.accountId) conds.push(`akun ${accMap.get(r.match.accountId)?.name ?? ''}`);
    if (r.match.minAmount !== undefined || r.match.maxAmount !== undefined) conds.push('rentang nominal');
    const acts: string[] = [];
    if (r.action.renameMerchant) acts.push(`nama -> ${r.action.renameMerchant}`);
    if (r.action.setCategoryId) acts.push(`kategori -> ${accMap.get(r.action.setCategoryId)?.name ?? ''}`);
    if (r.action.addTags?.length) acts.push(`tag #${r.action.addTags.join(', #')}`);
    if (r.action.setNeedsReview === false) acts.push('tandai ditinjau');
    return `${conds.join(' · ') || 'Cocok'} → ${acts.join(' · ') || 'Perbarui'}`;
  };

  return (
    <div className="mng-page">
      <header className="tx-desk-header">
        <h1 className="page-title">Aturan Transaksi</h1>
        <Button size="sm" variant="primary" icon={Plus} onClick={openNew}>
          Buat aturan
        </Button>
      </header>

      {rules.length === 0 ? (
        <div className="card mn-card">
          <EmptyState
            icon={Wand2}
            title="Belum ada aturan"
            text="Buat aturan untuk otomatis memberi kategori, nama merchant, atau tag pada transaksi baru maupun yang sudah ada."
            action={
              <Button variant="primary" icon={Plus} onClick={openNew}>
                Buat aturan pertama
              </Button>
            }
          />
        </div>
      ) : (
        <section className="card mn-card mng-list-card">
          {rules.map((r) => (
            <div key={r.id} className="mng-row">
              <button
                type="button"
                className="mng-row-mid"
                onClick={() => {
                  setEditing(r);
                  setModalOpen(true);
                }}
              >
                <strong className="truncate">{r.name}</strong>
                <span className="truncate">{summarizeRule(r)}</span>
              </button>
              <Switch
                checked={r.active}
                onChange={(v) => upsertRule({ ...r, active: v })}
                label={`Aktifkan aturan ${r.name}`}
              />
            </div>
          ))}
        </section>
      )}

      {modalOpen && (
        <RuleModal
          key={editing?.id ?? 'new'}
          open
          editing={editing}
          onClose={() => {
            setModalOpen(false);
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
