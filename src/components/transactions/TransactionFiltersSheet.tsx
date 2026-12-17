import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, X } from '../../lib/glyphs';
import type { AppData } from '../../accounting/types';
import { listAllTags, listMerchants, sortConsumerAccounts } from '../../accounting/consumer';
import { isWallet } from '../../accounting/coa';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { AmountInput } from '../ui/AmountInput';
import { DatePicker } from '../ui/DatePicker';
import { Button, IconTile } from '../ui/primitives';

export type TxDateRangeKey = 'all' | 'this_month' | 'last_month' | 'last_30' | 'this_year' | 'custom';
export type TxSortKey = 'newest' | 'oldest' | 'amount_desc' | 'amount_asc';
export type TxTriState = 'any' | 'yes' | 'no';
export type TxKindFilter = 'all' | 'out' | 'in' | 'transfer' | 'debt' | 'journal';

export interface TxFilterState {
  dateRange: TxDateRangeKey;
  customFrom: string;
  customTo: string;
  sort: TxSortKey;
  accountIds: string[];
  categoryIds: string[];
  merchants: string[];
  goalIds: string[];
  tags: string[];
  kind: TxKindFilter;
  minAmount: number | null;
  maxAmount: number | null;
  needsReview: TxTriState;
  recurring: TxTriState;
  split: TxTriState;
  includeHidden: boolean;
}

export const defaultTxFilter = (dateRange: TxDateRangeKey = 'all'): TxFilterState => ({
  dateRange,
  customFrom: '',
  customTo: '',
  sort: 'newest',
  accountIds: [],
  categoryIds: [],
  merchants: [],
  goalIds: [],
  tags: [],
  kind: 'all',
  minAmount: null,
  maxAmount: null,
  needsReview: 'any',
  recurring: 'any',
  split: 'any',
  includeHidden: false,
});

export function countActiveFilters(f: TxFilterState): number {
  let n = 0;
  if (f.dateRange !== 'all') n++;
  if (f.accountIds.length) n++;
  if (f.categoryIds.length) n++;
  if (f.merchants.length) n++;
  if (f.goalIds.length) n++;
  if (f.tags.length) n++;
  if (f.kind !== 'all') n++;
  if (f.minAmount !== null || f.maxAmount !== null) n++;
  if (f.needsReview !== 'any') n++;
  if (f.recurring !== 'any') n++;
  if (f.split !== 'any') n++;
  if (f.includeHidden) n++;
  return n;
}

const DATE_OPTIONS: { value: TxDateRangeKey; label: string }[] = [
  { value: 'all', label: 'Semua waktu' },
  { value: 'this_month', label: 'Bulan ini' },
  { value: 'last_month', label: 'Bulan lalu' },
  { value: 'last_30', label: '30 hari terakhir' },
  { value: 'this_year', label: 'Tahun ini' },
  { value: 'custom', label: 'Rentang tanggal kustom' },
];

const SORT_OPTIONS: { value: TxSortKey; label: string }[] = [
  { value: 'newest', label: 'Tanggal (terbaru)' },
  { value: 'oldest', label: 'Tanggal (terlama)' },
  { value: 'amount_desc', label: 'Nominal (terbesar)' },
  { value: 'amount_asc', label: 'Nominal (terkecil)' },
];

const KIND_OPTIONS: { value: TxKindFilter; label: string }[] = [
  { value: 'all', label: 'Semua jenis' },
  { value: 'out', label: 'Pengeluaran' },
  { value: 'in', label: 'Pemasukan' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'debt', label: 'Hutang & piutang' },
  { value: 'journal', label: 'Jurnal umum' },
];

type ExpandKey = 'accounts' | 'categories' | 'merchants' | 'goals' | 'tags' | 'amounts' | 'kind' | null;

export function TransactionFiltersSheet({
  open,
  data,
  value,
  onApply,
  onClose,
}: {
  open: boolean;
  data: AppData;
  value: TxFilterState;
  onApply: (next: TxFilterState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<TxFilterState>(value);
  const [expanded, setExpanded] = useState<ExpandKey>(null);

  const wallets = useMemo(
    () => sortConsumerAccounts(data.accounts.filter((a) => isWallet(a) && !a.archived)),
    [data.accounts],
  );
  const categories = useMemo(
    () => sortConsumerAccounts(data.accounts.filter((a) => (a.type === 'expense' || a.type === 'revenue') && !a.archived)),
    [data.accounts],
  );
  const merchants = useMemo(() => listMerchants(data).sort((a, b) => b.count - a.count).slice(0, 40), [data]);
  const allTags = useMemo(() => listAllTags(data), [data]);

  const toggleArr = (key: 'accountIds' | 'categoryIds' | 'merchants' | 'goalIds' | 'tags', item: string) => {
    setDraft((prev) => {
      const list = prev[key];
      return { ...prev, [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] };
    });
  };

  const toggleExpand = (k: ExpandKey) => setExpanded((cur) => (cur === k ? null : k));

  const renderTri = (label: string, yesLabel: string, noLabel: string, val: TxTriState, onChange: (v: TxTriState) => void) => (
    <div className="txf-tri">
      <span className="txf-tri-lbl">{label}</span>
      <div className="txf-tri-pills">
        {(['any', 'yes', 'no'] as const).map((opt) => (
          <button
            key={opt}
            type="button"
            className={`txf-pill${val === opt ? ' on' : ''}`}
            onClick={() => onChange(opt)}
          >
            {opt === 'any' ? 'Semua' : opt === 'yes' ? yesLabel : noLabel}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Filter"
      size="md"
      footer={
        <div className="txf-footer">
          <Button variant="ghost" onClick={() => setDraft(defaultTxFilter('all'))}>
            Hapus semua
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Terapkan
          </Button>
        </div>
      }
    >
      <div className="txf-body">
        <div className="txf-sec">
          <span className="mn-section-eyebrow">Rentang Tanggal</span>
          <Select value={draft.dateRange} onChange={(v) => setDraft((p) => ({ ...p, dateRange: v }))} options={DATE_OPTIONS} />
          {draft.dateRange === 'custom' && (
            <div className="mn-kv-grid2">
              <DatePicker value={draft.customFrom} onChange={(v) => setDraft((p) => ({ ...p, customFrom: v }))} compact />
              <DatePicker value={draft.customTo} onChange={(v) => setDraft((p) => ({ ...p, customTo: v }))} compact />
            </div>
          )}
        </div>

        <div className="txf-sec">
          <span className="mn-section-eyebrow">Urutkan</span>
          <Select value={draft.sort} onChange={(v) => setDraft((p) => ({ ...p, sort: v }))} options={SORT_OPTIONS} />
        </div>

        <div className="txf-sec">
          <span className="mn-section-eyebrow">Saring Berdasarkan</span>
          <div className="txf-list">
            {/* Akun */}
            <div className="txf-item">
              <button type="button" className="txf-row" onClick={() => toggleExpand('accounts')}>
                <span>Akun</span>
                <span className="txf-row-end">
                  {draft.accountIds.length > 0 && <span className="txf-count">{draft.accountIds.length}</span>}
                  {expanded === 'accounts' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </span>
              </button>
              {expanded === 'accounts' && (
                <div className="txf-pick-list">
                  {wallets.map((a) => {
                    const on = draft.accountIds.includes(a.id);
                    return (
                      <button key={a.id} type="button" className={`txf-pick-row${on ? ' on' : ''}`} onClick={() => toggleArr('accountIds', a.id)}>
                        <IconTile icon={a.icon} color={a.color} round size="xs" />
                        <span className="truncate">{a.name}</span>
                        {on && <Check className="txf-check" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Kategori */}
            <div className="txf-item">
              <button type="button" className="txf-row" onClick={() => toggleExpand('categories')}>
                <span>Kategori</span>
                <span className="txf-row-end">
                  {draft.categoryIds.length > 0 && <span className="txf-count">{draft.categoryIds.length}</span>}
                  {expanded === 'categories' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </span>
              </button>
              {expanded === 'categories' && (
                <div className="txf-pick-list">
                  {categories.map((a) => {
                    const on = draft.categoryIds.includes(a.id);
                    return (
                      <button key={a.id} type="button" className={`txf-pick-row${on ? ' on' : ''}`} onClick={() => toggleArr('categoryIds', a.id)}>
                        <IconTile icon={a.icon} color={a.color} round size="xs" />
                        <span className="truncate">{a.name}</span>
                        {on && <Check className="txf-check" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Merchant */}
            <div className="txf-item">
              <button type="button" className="txf-row" onClick={() => toggleExpand('merchants')}>
                <span>Merchant</span>
                <span className="txf-row-end">
                  {draft.merchants.length > 0 && <span className="txf-count">{draft.merchants.length}</span>}
                  {expanded === 'merchants' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </span>
              </button>
              {expanded === 'merchants' && (
                <div className="txf-pick-list">
                  {merchants.map((m) => {
                    const on = draft.merchants.includes(m.key);
                    return (
                      <button key={m.key} type="button" className={`txf-pick-row${on ? ' on' : ''}`} onClick={() => toggleArr('merchants', m.key)}>
                        <span className="truncate">{m.name}</span>
                        <span className="txf-sub-cnt">{m.count}</span>
                        {on && <Check className="txf-check" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Target */}
            {data.goals.length > 0 && (
              <div className="txf-item">
                <button type="button" className="txf-row" onClick={() => toggleExpand('goals')}>
                  <span>Target</span>
                  <span className="txf-row-end">
                    {draft.goalIds.length > 0 && <span className="txf-count">{draft.goalIds.length}</span>}
                    {expanded === 'goals' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                  </span>
                </button>
                {expanded === 'goals' && (
                  <div className="txf-pick-list">
                    {data.goals.map((g) => {
                      const on = draft.goalIds.includes(g.id);
                      return (
                        <button key={g.id} type="button" className={`txf-pick-row${on ? ' on' : ''}`} onClick={() => toggleArr('goalIds', g.id)}>
                          <IconTile icon={g.icon} color={g.color} round size="xs" />
                          <span className="truncate">{g.name}</span>
                          {on && <Check className="txf-check" aria-hidden />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tag */}
            {allTags.length > 0 && (
              <div className="txf-item">
                <button type="button" className="txf-row" onClick={() => toggleExpand('tags')}>
                  <span>Tag</span>
                  <span className="txf-row-end">
                    {draft.tags.length > 0 && <span className="txf-count">{draft.tags.length}</span>}
                    {expanded === 'tags' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                  </span>
                </button>
                {expanded === 'tags' && (
                  <div className="txf-tag-wrap">
                    {allTags.map((t) => {
                      const on = draft.tags.includes(t.tag);
                      return (
                        <button key={t.tag} type="button" className={`txf-pill${on ? ' on' : ''}`} onClick={() => toggleArr('tags', t.tag)}>
                          #{t.tag} ({t.count})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Rentang Nominal */}
            <div className="txf-item">
              <button type="button" className="txf-row" onClick={() => toggleExpand('amounts')}>
                <span>Rentang nominal</span>
                <span className="txf-row-end">
                  {(draft.minAmount !== null || draft.maxAmount !== null) && <span className="txf-count">Aktif</span>}
                  {expanded === 'amounts' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </span>
              </button>
              {expanded === 'amounts' && (
                <div className="txf-amt-box">
                  <div className="mn-kv-grid2">
                    <AmountInput variant="inline" value={draft.minAmount} onChange={(v) => setDraft((p) => ({ ...p, minAmount: v }))} placeholder="Minimal" />
                    <AmountInput variant="inline" value={draft.maxAmount} onChange={(v) => setDraft((p) => ({ ...p, maxAmount: v }))} placeholder="Maksimal" />
                  </div>
                  {(draft.minAmount !== null || draft.maxAmount !== null) && (
                    <button type="button" className="mn-link-btn" onClick={() => setDraft((p) => ({ ...p, minAmount: null, maxAmount: null }))}>
                      <X aria-hidden /> Kosongkan nominal
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Jenis transaksi */}
            <div className="txf-item">
              <button type="button" className="txf-row" onClick={() => toggleExpand('kind')}>
                <span>Jenis transaksi</span>
                <span className="txf-row-end">
                  {draft.kind !== 'all' && <span className="txf-count">{KIND_OPTIONS.find((k) => k.value === draft.kind)?.label}</span>}
                  {expanded === 'kind' ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </span>
              </button>
              {expanded === 'kind' && (
                <div className="txf-tag-wrap">
                  {KIND_OPTIONS.map((k) => (
                    <button key={k.value} type="button" className={`txf-pill${draft.kind === k.value ? ' on' : ''}`} onClick={() => setDraft((p) => ({ ...p, kind: k.value }))}>
                      {k.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="txf-sec">
          <span className="mn-section-eyebrow">Lainnya</span>
          {renderTri('Status tinjau', 'Perlu ditinjau', 'Sudah ditinjau', draft.needsReview, (v) => setDraft((p) => ({ ...p, needsReview: v })))}
          {renderTri('Rutin', 'Rutin', 'Bukan rutin', draft.recurring, (v) => setDraft((p) => ({ ...p, recurring: v })))}
          {renderTri('Pisah', 'Terpisah', 'Tidak terpisah', draft.split, (v) => setDraft((p) => ({ ...p, split: v })))}
          <div className="txf-tri">
            <span className="txf-tri-lbl">Transaksi tersembunyi</span>
            <button
              type="button"
              className={`txf-pill${draft.includeHidden ? ' on' : ''}`}
              onClick={() => setDraft((p) => ({ ...p, includeHidden: !p.includeHidden }))}
            >
              {draft.includeHidden ? 'Ditampilkan' : 'Disembunyikan'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
