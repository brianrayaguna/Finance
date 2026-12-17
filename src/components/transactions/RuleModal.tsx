import { useMemo, useState } from 'react';
import { Trash2 } from '../../lib/glyphs';
import type { Transaction, TxRule } from '../../accounting/types';
import { previewRuleMatches, txMerchant } from '../../accounting/consumer';
import { applyRuleToExisting, deleteRule, upsertRule, useData } from '../../store/data';
import { confirmDelete, notify } from '../../store/history';
import { formatDate, formatMoney } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { AmountInput } from '../ui/AmountInput';
import { Button, Field, Switch, TextInput } from '../ui/primitives';
import { useCategoryOptions, useWalletOptions } from '../forms/options';

export function RuleModal({
  open,
  editing,
  seedTx,
  onClose,
}: {
  open: boolean;
  editing?: TxRule;
  seedTx?: Transaction;
  onClose: () => void;
}) {
  const data = useData((s) => s.data);
  const wallets = useWalletOptions(false);
  const expCats = useCategoryOptions('expense');
  const revCats = useCategoryOptions('revenue');

  const [tab, setTab] = useState<'settings' | 'preview'>('settings');
  const [name, setName] = useState(editing?.name ?? (seedTx ? `Aturan ${txMerchant(seedTx)}` : ''));
  const [textContains, setTextContains] = useState(editing?.match.textContains ?? (seedTx ? txMerchant(seedTx) : ''));
  const [type, setType] = useState<'any' | 'expense' | 'income'>(
    editing?.match.type ?? (seedTx && (seedTx.type === 'income' || seedTx.type === 'expense') ? seedTx.type : 'any'),
  );
  const [accountId, setAccountId] = useState(editing?.match.accountId ?? '');
  const [matchCategoryId, setMatchCategoryId] = useState(editing?.match.categoryId ?? '');
  const [minAmount, setMinAmount] = useState<number | null>(editing?.match.minAmount ?? null);
  const [maxAmount, setMaxAmount] = useState<number | null>(editing?.match.maxAmount ?? null);

  const [renameMerchant, setRenameMerchant] = useState(editing?.action.renameMerchant ?? '');
  const [setCategoryId, setSetCategoryId] = useState(editing?.action.setCategoryId ?? (seedTx?.categoryId ?? ''));
  const [tagsText, setTagsText] = useState((editing?.action.addTags ?? []).join(', '));
  const [goalId, setGoalId] = useState(editing?.action.setGoalId ?? '');
  const [reviewAction, setReviewAction] = useState<'none' | 'needs' | 'done'>(
    editing?.action.setNeedsReview === true ? 'needs' : editing?.action.setNeedsReview === false ? 'done' : 'none',
  );
  const [hideAction, setHideAction] = useState<'none' | 'hide' | 'show'>(
    editing?.action.setHidden === true ? 'hide' : editing?.action.setHidden === false ? 'show' : 'none',
  );
  const [applyExisting, setApplyExisting] = useState(!editing);

  const draftRule = useMemo<Omit<TxRule, 'id' | 'createdAt'>>(() => {
    const tags = tagsText
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    return {
      name: name.trim() || renameMerchant.trim() || textContains.trim() || 'Aturan transaksi',
      active: editing?.active ?? true,
      match: {
        ...(textContains.trim() ? { textContains: textContains.trim() } : {}),
        ...(type !== 'any' ? { type } : {}),
        ...(accountId ? { accountId } : {}),
        ...(matchCategoryId ? { categoryId: matchCategoryId } : {}),
        ...(minAmount !== null ? { minAmount } : {}),
        ...(maxAmount !== null ? { maxAmount } : {}),
      },
      action: {
        ...(renameMerchant.trim() ? { renameMerchant: renameMerchant.trim() } : {}),
        ...(setCategoryId ? { setCategoryId } : {}),
        ...(tags.length ? { addTags: tags } : {}),
        ...(goalId ? { setGoalId: goalId } : {}),
        ...(reviewAction !== 'none' ? { setNeedsReview: reviewAction === 'needs' } : {}),
        ...(hideAction !== 'none' ? { setHidden: hideAction === 'hide' } : {}),
      },
    };
  }, [name, editing?.active, textContains, type, accountId, matchCategoryId, minAmount, maxAmount, renameMerchant, setCategoryId, tagsText, goalId, reviewAction, hideAction]);

  const preview = useMemo(() => previewRuleMatches(draftRule, data), [draftRule, data]);
  const hasMatch = Object.keys(draftRule.match).length > 0;
  const hasAction = Object.keys(draftRule.action).length > 0;
  const canSave = hasMatch && hasAction;

  const allCats = useMemo(() => [{ value: '', label: 'Tidak diubah / Semua' }, ...expCats, ...revCats], [expCats, revCats]);
  const walletOpts = useMemo(() => [{ value: '', label: 'Semua akun' }, ...wallets], [wallets]);
  const goalOpts = useMemo(
    () => [{ value: '', label: 'Tidak ditautkan' }, ...data.goals.map((g) => ({ value: g.id, label: g.name }))],
    [data.goals],
  );

  const submit = () => {
    if (!canSave) return;
    const saved = upsertRule(editing ? { ...draftRule, id: editing.id } : draftRule);
    if (!saved.historyId) return;
    if (applyExisting && preview.matched.length > 0) {
      const applied = applyRuleToExisting(saved.rule);
      if (applied.historyId) {
        notify(
          `Aturan disimpan & diterapkan ke ${applied.updatedCount} transaksi`,
          applied.historyId,
          applied.skippedLockedCount ? { detail: `${applied.skippedLockedCount} transaksi periode terkunci dilewati` } : undefined,
        );
        onClose();
        return;
      }
    }
    notify(editing ? 'Aturan diperbarui' : 'Aturan dibuat', saved.historyId);
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    if (
      await confirmDelete({
        title: `Hapus aturan "${editing.name}"?`,
        message: 'Transaksi yang sudah berubah tidak akan dikembalikan.',
        run: () => deleteRule(editing.id),
        notice: 'Aturan dihapus',
      })
    )
      onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Ubah Aturan' : 'Buat Aturan'}
      size="md"
      headerExtra={
        editing ? <Button size="sm" variant="danger-ghost" iconOnly icon={Trash2} onClick={remove} aria-label="Hapus aturan" /> : null
      }
      footer={
        <div className="rl-footer">
          {preview.matched.length > 0 && (
            <label className="rl-apply-row">
              <span className="rl-apply-copy">
                Terapkan ke {preview.matched.length} transaksi yang ada
                {preview.skippedLockedCount > 0 && <em> ({preview.skippedLockedCount} terkunci dilewati)</em>}
              </span>
              <Switch checked={applyExisting} onChange={setApplyExisting} label="Terapkan ke transaksi yang ada" />
            </label>
          )}
          <Button variant="primary" disabled={!canSave} onClick={submit}>
            {editing ? 'Simpan Aturan' : 'Buat Aturan'}
          </Button>
        </div>
      }
    >
      <div className="rl-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'settings'} className={`rl-tab${tab === 'settings' ? ' on' : ''}`} onClick={() => setTab('settings')}>
          PENGATURAN
        </button>
        <button type="button" role="tab" aria-selected={tab === 'preview'} className={`rl-tab${tab === 'preview' ? ' on' : ''}`} onClick={() => setTab('preview')}>
          PRATINJAU ({preview.matched.length})
        </button>
      </div>

      {tab === 'settings' ? (
        <div className="mn-sheet-form">
          <Field label="Nama aturan">
            <TextInput value={name} onChange={setName} placeholder="mis. Kopi -> Makan & Minum" />
          </Field>

          <div className="rl-section">
            <span className="mn-section-eyebrow">Jika transaksi cocok dengan</span>
            <Field label="Merchant / keterangan mengandung">
              <TextInput value={textContains} onChange={setTextContains} placeholder="mis. Kopi, Spotify, GoJek" />
            </Field>
            <div className="mn-kv-grid2">
              <Field label="Jenis">
                <Select
                  value={type}
                  onChange={setType}
                  options={[
                    { value: 'any', label: 'Semua' },
                    { value: 'expense', label: 'Pengeluaran' },
                    { value: 'income', label: 'Pemasukan' },
                  ]}
                />
              </Field>
              <Field label="Akun">
                <Select value={accountId} onChange={setAccountId} options={walletOpts} />
              </Field>
            </div>
            <Field label="Kategori saat ini">
              <Select value={matchCategoryId} onChange={setMatchCategoryId} options={allCats} />
            </Field>
            <div className="mn-kv-grid2">
              <Field label="Nominal minimal">
                <AmountInput variant="inline" value={minAmount} onChange={setMinAmount} placeholder="Bebas" />
              </Field>
              <Field label="Nominal maksimal">
                <AmountInput variant="inline" value={maxAmount} onChange={setMaxAmount} placeholder="Bebas" />
              </Field>
            </div>
          </div>

          <div className="rl-section">
            <span className="mn-section-eyebrow">Maka terapkan perubahan</span>
            <Field label="Ubah nama merchant">
              <TextInput value={renameMerchant} onChange={setRenameMerchant} placeholder="Biarkan kosong jika tidak diubah" />
            </Field>
            <Field label="Tetapkan kategori">
              <Select value={setCategoryId} onChange={setSetCategoryId} options={allCats} />
            </Field>
            <Field label="Tambahkan tag (pisahkan koma)">
              <TextInput value={tagsText} onChange={setTagsText} placeholder="mis. Kopi, Rutin" />
            </Field>
            <div className="mn-kv-grid2">
              <Field label="Status tinjau">
                <Select
                  value={reviewAction}
                  onChange={setReviewAction}
                  options={[
                    { value: 'none', label: 'Tidak diubah' },
                    { value: 'needs', label: 'Tandai perlu ditinjau' },
                    { value: 'done', label: 'Tandai sudah ditinjau' },
                  ]}
                />
              </Field>
              <Field label="Target tabungan">
                <Select value={goalId} onChange={setGoalId} options={goalOpts} />
              </Field>
            </div>
            <Field label="Visibilitas arus kas">
              <Select
                value={hideAction}
                onChange={setHideAction}
                options={[
                  { value: 'none', label: 'Tidak diubah' },
                  { value: 'hide', label: 'Sembunyikan transaksi' },
                  { value: 'show', label: 'Tampilkan transaksi' },
                ]}
              />
            </Field>
          </div>
        </div>
      ) : (
        <div className="rl-preview-list">
          {preview.matched.length === 0 ? (
            <p className="rl-preview-empty">Belum ada transaksi yang cocok dengan kriteria di atas.</p>
          ) : (
            preview.matched.slice(0, 40).map((t) => (
              <div key={t.id} className="rl-preview-row">
                <div className="rl-preview-left">
                  <strong className="truncate">{txMerchant(t)}</strong>
                  <span>{formatDate(t.date, 'long')}</span>
                </div>
                <strong className={`num money-val${t.type === 'income' ? ' pos' : ''}`}>
                  {t.type === 'income' ? '+' : ''}
                  {formatMoney(t.amount)}
                </strong>
              </div>
            ))
          )}
        </div>
      )}
    </Modal>
  );
}
