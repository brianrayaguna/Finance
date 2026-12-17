import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowLeftRight,
  BookOpenText,
  Ellipsis,
  Pencil,
  Plus,
} from '../../lib/glyphs';
import { SUBTYPE_META } from '../../accounting/coa';
import {
  ACCOUNT_TIMEFRAMES,
  consumerBalanceSeries,
  txMerchant,
  type AccountTimeframe,
  type SeriesPoint,
} from '../../accounting/consumer';
import type { Account, Transaction } from '../../accounting/types';
import type { Books } from '../../accounting/books';
import { updateAccount } from '../../store/data';
import { notify } from '../../store/history';
import { useUI } from '../../store/ui';
import { formatDate, formatMoney, formatPercent, isZero } from '../../lib/format';
import { AnimatedMoney, Button, IconTile } from '../ui/primitives';
import { Menu } from '../ui/Popover';
import { MonarchAreaChart } from '../charts/MonarchCharts';
import { useTopbar } from '../layout/TopbarContext';

export function AccountDetailView({
  books,
  account,
  balance,
  txCountThisMonth,
  today,
  onBack,
  onEdit,
  onSelectTx,
}: {
  books: Books;
  account: Account;
  balance: number;
  txCountThisMonth: number;
  today: string;
  onBack: () => void;
  onEdit: () => void;
  onSelectTx?: (tx: Transaction) => void;
}) {
  const nav = useNavigate();
  const openTx = useUI((s) => s.openTx);
  const editTx = useUI((s) => s.editTx);
  const [tf, setTf] = useState<AccountTimeframe>('1M');
  const [scrubbed, setScrubbed] = useState<SeriesPoint | null>(null);

  const isLiab = account.type === 'liability';
  const series = useMemo(() => consumerBalanceSeries(books, { accountId: account.id }, tf, today), [books, account.id, tf, today]);
  const activeTf = ACCOUNT_TIMEFRAMES.find((t) => t.id === tf) ?? ACCOUNT_TIMEFRAMES[0];

  const groupedTxs = useMemo(() => {
    const list = books.data.transactions
      .filter((t) => t.type !== 'opening' && (t.accountId === account.id || t.toAccountId === account.id))
      .sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : b.createdAt - a.createdAt))
      .slice(0, 24);
    const groups: { date: string; items: Transaction[] }[] = [];
    for (const tx of list) {
      const last = groups[groups.length - 1];
      if (last && last.date === tx.date) last.items.push(tx);
      else groups.push({ date: tx.date, items: [tx] });
    }
    return groups;
  }, [books.data.transactions, account.id]);

  const toggleArchive = () => {
    const next = !account.archived;
    const hid = updateAccount(account.id, { archived: next }, next ? 'Arsipkan akun' : 'Aktifkan akun');
    if (hid) notify(`${account.name} ${next ? 'diarsipkan' : 'diaktifkan'}`, hid);
  };

  const menuItems = [
    { label: 'Ubah akun', icon: Pencil, onSelect: onEdit },
    {
      label: 'Catat transaksi',
      icon: Plus,
      onSelect: () => openTx({ type: 'expense', accountId: account.id }),
    },
    {
      label: 'Transfer dari sini',
      icon: ArrowLeftRight,
      onSelect: () => openTx({ type: 'transfer', accountId: account.id }),
    },
    {
      label: 'Buka buku besar',
      icon: BookOpenText,
      onSelect: () => nav(`/buku-besar?akun=${account.id}`),
    },
    { separator: true as const },
    ...(!account.system
      ? [
          {
            label: account.archived ? 'Aktifkan kembali' : 'Arsipkan akun',
            icon: account.archived ? ArchiveRestore : Archive,
            onSelect: toggleArchive,
          },
        ]
      : []),
  ];

  useTopbar(
    {
      title: account.name,
      onBack,
      backLabel: 'Kembali ke daftar Akun',
      right: (
        <Menu
          ariaLabel={`Opsi ${account.name}`}
          items={menuItems}
          trigger={(p) => (
            <button type="button" className="tb-btn" aria-label={`Opsi ${account.name}`} {...p}>
              <Ellipsis aria-hidden />
            </button>
          )}
        />
      ),
    },
    [account.id, account.name, account.archived, onBack, onEdit],
  );

  const displayVal = scrubbed ? scrubbed.value : balance;
  const deltaGood = isLiab ? series.delta < 0 : series.delta > 0;
  const catMap = books.acc;

  return (
    <div className="acc-detail-page">
      <header className="acc-detail-desk-head">
        <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>
          Akun
        </Button>
        <div className="acc-detail-desk-title">
          <IconTile icon={account.icon} color={account.color} round solid size="sm" />
          <h1>{account.name}</h1>
        </div>
        <div className="acc-detail-desk-actions">
          <Button size="sm" icon={Pencil} onClick={onEdit}>
            Ubah
          </Button>
          <Menu
            ariaLabel={`Opsi ${account.name}`}
            items={menuItems}
            trigger={(p) => (
              <Button size="sm" variant="ghost" icon={Ellipsis} aria-label={`Opsi ${account.name}`} {...p} />
            )}
          />
        </div>
      </header>

      <section className="acc-hero" aria-label="Saldo akun">
        <span className="acc-hero-eyebrow">{scrubbed ? scrubbed.label : 'SALDO SAAT INI'}</span>
        <div className={`acc-hero-val num${isLiab && displayVal > 0 ? ' is-neg' : displayVal < 0 ? ' is-neg' : ''}`}>
          <AnimatedMoney value={displayVal} />
        </div>
        <div className={`acc-hero-delta num${isZero(series.delta) ? '' : deltaGood ? ' pos' : ' neg'}`}>
          <span>
            {series.delta > 0 ? '↑' : series.delta < 0 ? '↓' : ''}{' '}
            <span className="money-val">{formatMoney(Math.abs(series.delta), { compact: true })}</span>
            {series.deltaPct !== null && ` (${formatPercent(Math.abs(series.deltaPct) / 100, 1)})`}
          </span>
          <span className="acc-hero-tf-lbl">{activeTf.caption}</span>
        </div>

        <MonarchAreaChart
          data={series.points}
          color={isLiab ? 'var(--neg)' : 'var(--chart-nw)'}
          bleed
          variant="hero"
          onScrub={setScrubbed}
          ariaLabel={`Grafik saldo ${account.name}`}
        />

        <div className="acc-tf-bar" role="tablist" aria-label="Rentang waktu saldo">
          {ACCOUNT_TIMEFRAMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tf === t.id}
              className={`acc-tf-pill${tf === t.id ? ' on' : ''}`}
              onClick={() => setTf(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="card mn-card acc-detail-card">
        <div className="acc-detail-sec-head">
          <h2>Ringkasan</h2>
        </div>
        <dl className="acc-summary-kv">
          <div className="acc-kv-row">
            <dt>Jenis akun</dt>
            <dd>{SUBTYPE_META[account.subtype].label}</dd>
          </div>
          <div className="acc-kv-row">
            <dt>Perubahan {activeTf.caption.toLowerCase()}</dt>
            <dd className={`num money-val${isZero(series.delta) ? '' : deltaGood ? ' pos' : ' neg'}`}>
              {formatMoney(series.delta, { sign: 'always' })}
            </dd>
          </div>
          <div className="acc-kv-row">
            <dt>Transaksi bulan ini</dt>
            <dd className="num">{txCountThisMonth} transaksi</dd>
          </div>
          {(account.hideFromNetWorth || account.hideInList) && (
            <div className="acc-kv-row">
              <dt>Visibilitas</dt>
              <dd>{account.hideFromNetWorth ? 'Dikecualikan dari kekayaan bersih' : 'Tersembunyi di daftar'}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="card mn-card acc-detail-card">
        <div className="acc-detail-sec-head">
          <h2>Transaksi</h2>
          <Link to={`/transaksi?akun=${account.id}`} className="acc-see-all">
            Lihat semua
          </Link>
        </div>
        {groupedTxs.length === 0 ? (
          <div className="acc-detail-empty">
            <p>Belum ada transaksi pada akun ini.</p>
            <Button size="sm" variant="primary" icon={Plus} onClick={() => openTx({ type: 'expense', accountId: account.id })}>
              Catat transaksi
            </Button>
          </div>
        ) : (
          <div className="acc-tx-groups">
            {groupedTxs.map((g) => (
              <div key={g.date} className="acc-tx-day">
                <div className="acc-tx-day-head">{formatDate(g.date, 'long')}</div>
                {g.items.map((tx) => {
                  const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                  const isIn =
                    tx.type === 'income' ||
                    tx.type === 'receivable_collect' ||
                    (tx.type === 'transfer' && tx.toAccountId === account.id);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      className="acc-tx-row"
                      onClick={() => (onSelectTx ? onSelectTx(tx) : editTx(tx))}
                    >
                      <IconTile
                        icon={cat?.icon ?? (tx.type === 'transfer' ? 'arrow-left-right' : 'receipt')}
                        color={cat?.color ?? 'var(--teal)'}
                        round
                        size="sm"
                      />
                      <div className="acc-tx-mid">
                        <span className="acc-tx-title truncate">{txMerchant(tx)}</span>
                        <span className="acc-tx-sub truncate">
                          {tx.type === 'transfer' ? 'Transfer' : cat?.name ?? 'Transaksi'}
                        </span>
                      </div>
                      <strong className={`num money-val acc-tx-amt${isIn ? ' pos' : ''}`}>
                        {isIn ? '+' : ''}
                        {formatMoney(tx.amount)}
                      </strong>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
