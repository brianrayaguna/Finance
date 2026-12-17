import { useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays } from '../../lib/glyphs';
import {
  consumerCashFlowDrilldown,
  txMerchant,
  type CashFlowDimension,
  type CashFlowTimeframe,
} from '../../accounting/consumer';
import type { AppData, Transaction } from '../../accounting/types';
import { formatDate, formatMoney } from '../../lib/format';
import { Button, IconTile } from '../ui/primitives';
import { Menu } from '../ui/Popover';
import { MonarchBarChart } from '../charts/MonarchCharts';
import { useTopbar } from '../layout/TopbarContext';

const TF_ITEMS: { id: CashFlowTimeframe; label: string }[] = [
  { id: 'monthly', label: 'Bulanan' },
  { id: 'quarterly', label: 'Kuartalan' },
  { id: 'yearly', label: 'Tahunan' },
];

export function CashFlowDrilldownView({
  data,
  direction,
  dimension,
  targetKey,
  tf,
  selectedKey,
  anchorDate,
  onChangeTf,
  onSelectPeriod,
  onBack,
  onSelectTx,
}: {
  data: AppData;
  direction: 'income' | 'expense';
  dimension: CashFlowDimension;
  targetKey: string;
  tf: CashFlowTimeframe;
  selectedKey?: string;
  anchorDate: string;
  onChangeTf: (tf: CashFlowTimeframe) => void;
  onSelectPeriod: (key: string) => void;
  onBack: () => void;
  onSelectTx: (tx: Transaction) => void;
}) {
  const drill = useMemo(
    () =>
      consumerCashFlowDrilldown(data, {
        direction,
        dimension,
        targetKey,
        tf,
        selectedKey,
        anchorDate,
      }),
    [data, direction, dimension, targetKey, tf, selectedKey, anchorDate],
  );

  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  const dayGroups = useMemo(() => {
    const out: { date: string; items: Transaction[] }[] = [];
    for (const tx of drill.transactions) {
      const last = out[out.length - 1];
      if (last && last.date === tx.date) last.items.push(tx);
      else out.push({ date: tx.date, items: [tx] });
    }
    return out;
  }, [drill.transactions]);

  const [showAll, setShowAll] = useState(false);

  const tfMenuItems = TF_ITEMS.map((t) => ({
    label: t.label,
    checked: tf === t.id,
    onSelect: () => onChangeTf(t.id),
  }));

  useTopbar(
    {
      title: drill.title,
      onBack,
      backLabel: 'Kembali ke Arus Kas',
      right: (
        <Menu
          ariaLabel="Rentang waktu"
          items={tfMenuItems}
          trigger={(p) => (
            <button type="button" className="tb-btn" aria-label="Rentang waktu" {...p}>
              <CalendarDays aria-hidden />
            </button>
          )}
        />
      ),
    },
    [drill.title, tf, onBack],
  );

  const visibleGroups = showAll ? dayGroups : dayGroups.slice(0, 15);
  const barColor = direction === 'income' ? 'var(--chart-inc)' : 'var(--chart-exp)';

  return (
    <div className="cf-drill-page">
      <header className="cf-drill-desk-head">
        <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>
          Arus Kas
        </Button>
        <div className="cf-drill-title">
          <IconTile icon={drill.icon} color={drill.color} round solid size="sm" />
          <h1>{drill.title}</h1>
        </div>
        <div className="cf-cadence" role="tablist" aria-label="Rentang waktu">
          {TF_ITEMS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tf === t.id}
              className={`cf-cad-btn${tf === t.id ? ' active' : ''}`}
              onClick={() => onChangeTf(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <section className="cf-hero-chart" aria-label={`Grafik ${drill.title}`}>
        <MonarchBarChart
          mode="single"
          singleColor={barColor}
          items={drill.periods.map((p) => ({
            key: p.key,
            label: p.label,
            shortLabel: p.shortLabel,
            value: p.amount,
          }))}
          selectedKey={drill.selectedPeriod.key}
          onSelect={onSelectPeriod}
          ariaLabel={`Riwayat ${drill.title}`}
        />
      </section>

      <section className="cf-flat-sec">
        <h2 className="cf-sec-title">Ringkasan · {drill.selectedPeriod.label}</h2>
        <div className="cf-sum-list">
          <div className="cf-sum-row">
            <span>Total nominal</span>
            <strong className={`num money-val${direction === 'income' ? ' pos' : ''}`}>
              {formatMoney(drill.total)}
            </strong>
          </div>
          <div className="cf-sum-row">
            <span>Rata-rata transaksi</span>
            <strong className="num money-val">{formatMoney(drill.average)}</strong>
          </div>
          <div className="cf-sum-row">
            <span>Jumlah transaksi</span>
            <strong className="num">{drill.count} transaksi</strong>
          </div>
        </div>
      </section>

      <section className="cf-flat-sec">
        <h2 className="cf-sec-title">Transaksi</h2>
        {dayGroups.length === 0 ? (
          <p className="cf-empty-note">Tidak ada transaksi pada periode {drill.selectedPeriod.label}.</p>
        ) : (
          <div className="cf-drill-txs">
            {visibleGroups.map((g) => (
              <div key={g.date}>
                <div className="cf-drill-day">{formatDate(g.date, 'long')}</div>
                {g.items.map((tx) => {
                  const cat = tx.categoryId ? accMap.get(tx.categoryId) : undefined;
                  const acc = tx.accountId ? accMap.get(tx.accountId) : undefined;
                  return (
                    <button key={tx.id} type="button" className="cf-drill-row" onClick={() => onSelectTx(tx)}>
                      <IconTile icon={cat?.icon ?? drill.icon} color={cat?.color ?? drill.color} round size="sm" />
                      <div className="cf-drill-mid">
                        <strong className="truncate">{txMerchant(tx)}</strong>
                        <span className="truncate">
                          {cat?.name ?? 'Transaksi'}
                          {acc ? ` · ${acc.name}` : ''}
                        </span>
                      </div>
                      <strong className={`num money-val${direction === 'income' ? ' pos' : ''}`}>
                        {direction === 'income' ? '+' : ''}
                        {formatMoney(tx.amount)}
                      </strong>
                    </button>
                  );
                })}
              </div>
            ))}
            {dayGroups.length > 15 && !showAll && (
              <div className="cf-more-btn">
                <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
                  Tampilkan semua ({drill.transactions.length})
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
