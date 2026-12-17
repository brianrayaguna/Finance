import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  CircleCheck,
  Copy,
  Ellipsis,
  EyeOff,
  NotebookPen,
  Pencil,
  Plus,
  Scissors,
  Trash2,
  Wand2,
  X,
} from '../../lib/glyphs';
import type { Transaction } from '../../accounting/types';
import { isLocked } from '../../accounting/lock';
import { listAllTags, merchantKey, txMerchant } from '../../accounting/consumer';
import {
  canDuplicateTransaction,
  childCount,
  deleteTransactions,
  duplicateTransaction,
  updateTransaction,
  useData,
} from '../../store/data';
import { confirmDelete, notify } from '../../store/history';
import { useUI } from '../../store/ui';
import { formatDate, formatMoney, todayISO } from '../../lib/format';
import { Button, IconTile, Switch, TextArea, TextInput } from '../ui/primitives';
import { Select } from '../ui/Select';
import { DatePicker } from '../ui/DatePicker';
import { Menu } from '../ui/Popover';
import { useCategoryOptions, useWalletOptions } from '../forms/options';
import { useTopbar } from '../layout/TopbarContext';

export function TransactionDetailView({
  tx,
  onBack,
  onSelectSibling,
  onFilterMerchant,
  onOpenSplit,
  onOpenRule,
}: {
  tx: Transaction;
  onBack: () => void;
  onSelectSibling?: (other: Transaction) => void;
  onFilterMerchant?: (merchantName: string) => void;
  onOpenSplit?: (tx: Transaction) => void;
  onOpenRule?: (tx: Transaction) => void;
}) {
  const data = useData((s) => s.data);
  const editTx = useUI((s) => s.editTx);
  const nav = useNavigate();

  const lockDate = data.profile.lockDate;
  const locked = isLocked(tx.date, lockDate);
  const canSplit = (tx.type === 'income' || tx.type === 'expense') && !locked;

  const wallets = useWalletOptions(false, [tx.accountId, tx.toAccountId]);
  const expCats = useCategoryOptions('expense', [tx.categoryId]);
  const revCats = useCategoryOptions('revenue', [tx.categoryId]);
  const cats = tx.type === 'income' ? revCats : expCats;
  const goalOpts = useMemo(
    () => [{ value: '', label: 'Tanpa target' }, ...data.goals.map((g) => ({ value: g.id, label: g.name }))],
    [data.goals],
  );
  const existingTags = useMemo(() => listAllTags(data).map((x) => x.tag), [data]);

  const merchantLabel = txMerchant(tx);
  const [merchantDraft, setMerchantDraft] = useState(merchantLabel);
  const [noteDraft, setNoteDraft] = useState(tx.note ?? '');
  const [tagInput, setTagInput] = useState('');

  const merchantCount = useMemo(() => {
    const key = merchantKey(merchantLabel);
    return data.transactions.filter(
      (t) => (t.type === 'income' || t.type === 'expense') && merchantKey(txMerchant(t)) === key,
    ).length;
  }, [data.transactions, merchantLabel]);

  const splitSiblings = useMemo(() => {
    if (!tx.splitGroupId) return [];
    return data.transactions.filter((t) => t.splitGroupId === tx.splitGroupId);
  }, [data.transactions, tx.splitGroupId]);

  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);
  const cat = tx.categoryId ? accMap.get(tx.categoryId) : undefined;
  const wallet = tx.accountId ? accMap.get(tx.accountId) : undefined;
  const toWallet = tx.toAccountId ? accMap.get(tx.toAccountId) : undefined;

  const patchTx = (patch: Partial<Transaction>, label = 'Perbarui transaksi') => {
    if (locked) return;
    const hid = updateTransaction(tx.id, patch, label);
    if (hid) notify(label, hid);
  };

  const commitMerchant = () => {
    const clean = merchantDraft.trim();
    if (!clean || clean === merchantLabel) {
      setMerchantDraft(merchantLabel);
      return;
    }
    patchTx({ merchant: clean, description: clean }, 'Ubah merchant');
  };

  const commitNote = () => {
    const clean = noteDraft.trim();
    if (clean === (tx.note ?? '')) return;
    patchTx({ note: clean || undefined }, 'Ubah catatan');
  };

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#/, '');
    if (!clean || locked) return;
    const next = [...new Set([...(tx.tags ?? []), clean])];
    patchTx({ tags: next }, `Tag #${clean} ditambahkan`);
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    if (locked) return;
    const next = (tx.tags ?? []).filter((x) => x !== tag);
    patchTx({ tags: next.length ? next : undefined }, `Tag #${tag} dihapus`);
  };

  const remove = async () => {
    if (locked) return;
    const kids = childCount([tx.id]);
    const ok = await confirmDelete({
      title: 'Hapus transaksi ini?',
      message: kids
        ? `Transaksi ini beserta ${kids} pembayaran terkait akan dihapus.`
        : `Transaksi "${merchantLabel}" akan dihapus dari buku.`,
      run: () => deleteTransactions([tx.id]),
      notice: 'Transaksi dihapus',
    });
    if (ok) onBack();
  };

  const menuItems = [
    ...(canSplit && onOpenSplit
      ? [{ label: 'Pisah transaksi', icon: Scissors, onSelect: () => onOpenSplit(tx) }]
      : []),
    ...(onOpenRule && (tx.type === 'income' || tx.type === 'expense')
      ? [{ label: 'Buat aturan dari transaksi ini', icon: Wand2, onSelect: () => onOpenRule(tx) }]
      : []),
    ...(!locked ? [{ label: 'Ubah formulir lengkap', icon: Pencil, onSelect: () => editTx(tx) }] : []),
    ...(canDuplicateTransaction(tx)
      ? [
          {
            label: 'Duplikat ke hari ini',
            icon: CalendarPlus,
            onSelect: () => {
              const r = duplicateTransaction(tx.id, todayISO());
              if (r) notify('Transaksi diduplikasi ke hari ini', r.historyId);
            },
          },
          {
            label: 'Duplikat',
            icon: Copy,
            onSelect: () => {
              const r = duplicateTransaction(tx.id, tx.date);
              if (r) notify('Transaksi diduplikasi', r.historyId);
            },
          },
        ]
      : []),
    { label: 'Lihat di jurnal umum', icon: NotebookPen, onSelect: () => nav(`/jurnal?ref=${encodeURIComponent(tx.ref)}`) },
    ...(!locked ? [{ separator: true as const }, { label: 'Hapus transaksi', icon: Trash2, danger: true, onSelect: () => void remove() }] : []),
  ];

  useTopbar(
    {
      title: merchantLabel,
      onBack,
      backLabel: 'Kembali ke daftar transaksi',
      right: (
        <Menu
          ariaLabel="Opsi transaksi"
          items={menuItems}
          trigger={(p) => (
            <button type="button" className="tb-btn" aria-label="Opsi transaksi" {...p}>
              <Ellipsis aria-hidden />
            </button>
          )}
        />
      ),
    },
    [tx.id, merchantLabel, locked, onBack],
  );

  const isPositive = tx.type === 'income' || tx.type === 'receivable_collect';

  return (
    <div className="txd-page">
      <header className="txd-desk-head">
        <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>
          Transaksi
        </Button>
        <h1>{merchantLabel}</h1>
        <Menu
          ariaLabel="Opsi transaksi"
          items={menuItems}
          trigger={(p) => <Button size="sm" variant="ghost" icon={Ellipsis} aria-label="Opsi transaksi" {...p} />}
        />
      </header>

      <section className="txd-hero">
        <div className="txd-hero-ico">
          <IconTile
            icon={cat?.icon ?? (tx.type === 'transfer' ? 'arrow-left-right' : 'receipt')}
            color={cat?.color ?? 'var(--teal)'}
            round
            solid
            size="lg"
          />
        </div>
        <div className={`txd-hero-amt num money-val${isPositive ? ' pos' : ''}`}>
          {isPositive ? '+' : ''}
          {formatMoney(tx.amount)}
        </div>
        <div className="txd-hero-badges">
          {tx.needsReview && <span className="badge badge-accent">Perlu ditinjau</span>}
          {tx.hidden && <span className="badge">Tersembunyi</span>}
          {tx.splitGroupId && <span className="badge badge-info">Terpisah ({splitSiblings.length})</span>}
          {locked && <span className="badge badge-warn">Periode terkunci</span>}
        </div>
      </section>

      <section className="card mn-card txd-card">
        <div className="txd-row">
          <span className="txd-lbl">Merchant</span>
          <div className="txd-val">
            <TextInput
              value={merchantDraft}
              onChange={setMerchantDraft}
              onBlur={commitMerchant}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              disabled={locked}
              placeholder="Nama merchant"
            />
          </div>
        </div>

        {(tx.type === 'income' || tx.type === 'expense') && (
          <div className="txd-row">
            <span className="txd-lbl">Riwayat</span>
            <div className="txd-val txd-val-end">
              {onFilterMerchant ? (
                <button type="button" className="txd-teal-link" onClick={() => onFilterMerchant(merchantLabel)}>
                  {merchantCount} transaksi
                </button>
              ) : (
                <span>{merchantCount} transaksi</span>
              )}
            </div>
          </div>
        )}

        {wallet && (
          <div className="txd-row">
            <span className="txd-lbl">{tx.type === 'transfer' ? 'Dari akun' : 'Akun'}</span>
            <div className="txd-val">
              {locked ? (
                <span className="txd-static-val">{wallet.name}</span>
              ) : (
                <Select
                  value={tx.accountId ?? ''}
                  onChange={(v) => patchTx({ accountId: v }, 'Ubah akun')}
                  options={wallets}
                />
              )}
            </div>
          </div>
        )}

        {toWallet && (
          <div className="txd-row">
            <span className="txd-lbl">Ke akun</span>
            <div className="txd-val">
              <span className="txd-static-val">{toWallet.name}</span>
            </div>
          </div>
        )}

        {(tx.type === 'income' || tx.type === 'expense') && (
          <div className="txd-row">
            <span className="txd-lbl">Kategori</span>
            <div className="txd-val">
              {locked ? (
                <span className="txd-static-val">{cat?.name ?? 'Tanpa kategori'}</span>
              ) : (
                <Select
                  value={tx.categoryId ?? ''}
                  onChange={(v) => patchTx({ categoryId: v }, 'Ubah kategori')}
                  options={cats}
                  searchable
                />
              )}
            </div>
          </div>
        )}

        {data.goals.length > 0 && (
          <div className="txd-row">
            <span className="txd-lbl">Target</span>
            <div className="txd-val">
              <Select
                value={tx.goalId ?? ''}
                onChange={(v) => patchTx({ goalId: v || undefined }, v ? 'Tautkan ke target' : 'Lepas target')}
                options={goalOpts}
                disabled={locked}
              />
            </div>
          </div>
        )}

        <div className="txd-row">
          <span className="txd-lbl">Tanggal</span>
          <div className="txd-val">
            {locked ? (
              <span className="txd-static-val">{formatDate(tx.date, 'long')}</span>
            ) : (
              <DatePicker value={tx.date} onChange={(v) => patchTx({ date: v }, 'Ubah tanggal')} compact />
            )}
          </div>
        </div>

        <div className="txd-row txd-row-stack">
          <span className="txd-lbl">Tag</span>
          <div className="txd-tags-wrap">
            {(tx.tags ?? []).map((tag) => (
              <span key={tag} className="txd-tag-chip">
                #{tag}
                {!locked && (
                  <button type="button" onClick={() => removeTag(tag)} aria-label={`Hapus tag ${tag}`}>
                    <X aria-hidden />
                  </button>
                )}
              </span>
            ))}
            {!locked && (
              <div className="txd-tag-add">
                <TextInput
                  value={tagInput}
                  onChange={setTagInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && tagInput.trim()) {
                      e.preventDefault();
                      addTag(tagInput);
                    }
                  }}
                  placeholder="Tambah tag…"
                />
                {tagInput.trim() && (
                  <Button size="sm" variant="ghost" icon={Plus} onClick={() => addTag(tagInput)}>
                    Tambah
                  </Button>
                )}
              </div>
            )}
            {!locked && existingTags.filter((x) => !(tx.tags ?? []).includes(x)).length > 0 && (
              <div className="txd-tag-suggest">
                {existingTags
                  .filter((x) => !(tx.tags ?? []).includes(x))
                  .slice(0, 6)
                  .map((t) => (
                    <button key={t} type="button" className="txd-tag-opt" onClick={() => addTag(t)}>
                      + #{t}
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>

        <div className="txd-row txd-row-stack">
          <span className="txd-lbl">Catatan</span>
          <TextArea
            value={noteDraft}
            onChange={setNoteDraft}
            onBlur={commitNote}
            placeholder="Tambah catatan…"
            rows={2}
            disabled={locked}
          />
        </div>
      </section>

      {/* Kartu Status Tinjau & Visibilitas ala Monarch iOS */}
      <section className="card mn-card txd-card">
        <div className="txd-review-box">
          <div className="txd-review-head">
            <span className="txd-lbl">Perlu ditinjau</span>
            <span className="txd-review-state">{tx.needsReview ? 'Menunggu tinjauan' : 'Sudah ditinjau'}</span>
          </div>
          <Button
            variant={tx.needsReview ? 'primary' : undefined}
            icon={tx.needsReview ? Check : CircleCheck}
            disabled={locked}
            onClick={() =>
              patchTx(
                { needsReview: tx.needsReview ? undefined : true },
                tx.needsReview ? 'Ditandai sudah ditinjau' : 'Ditandai perlu ditinjau',
              )
            }
          >
            {tx.needsReview ? 'Tandai sudah ditinjau' : 'Tandai perlu ditinjau'}
          </Button>
        </div>

        <label className="txd-hide-row">
          <span className="txd-hide-copy">
            <strong>
              <EyeOff aria-hidden /> Sembunyikan transaksi
            </strong>
            <span>Kecualikan dari Arus Kas &amp; Anggaran (jurnal tetap seimbang)</span>
          </span>
          <Switch
            checked={!!tx.hidden}
            disabled={locked}
            onChange={(v) =>
              patchTx({ hidden: v ? true : undefined }, v ? 'Transaksi disembunyikan' : 'Transaksi ditampilkan kembali')
            }
            label="Sembunyikan transaksi"
          />
        </label>
      </section>

      {splitSiblings.length > 1 && (
        <section className="card mn-card txd-card">
          <div className="txd-sec-head">
            <span>Transaksi Terpisah ({splitSiblings.length} bagian)</span>
          </div>
          {splitSiblings.map((sib) => {
            const sibCat = sib.categoryId ? accMap.get(sib.categoryId) : undefined;
            const isCur = sib.id === tx.id;
            return (
              <button
                key={sib.id}
                type="button"
                className={`txd-sib-row${isCur ? ' is-cur' : ''}`}
                onClick={() => !isCur && onSelectSibling?.(sib)}
                disabled={isCur}
              >
                <IconTile icon={sibCat?.icon ?? 'tag'} color={sibCat?.color ?? '#78736A'} round size="xs" />
                <div className="txd-sib-mid">
                  <strong className="truncate">{txMerchant(sib)}</strong>
                  <span>{sibCat?.name ?? 'Kategori'}</span>
                </div>
                <strong className="num money-val">{formatMoney(sib.amount)}</strong>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}
