import { useEffect, useMemo } from 'react';
import { budgetVsActual, debtInfos, getBooks } from '../accounting/reports';
import { checkIntegrity } from '../accounting/integrity';
import { batchesExpiringSoon, computeStock, lowStockItems } from '../accounting/stock';
import type { AppData } from '../accounting/types';
import { useData } from '../store/data';
import { pruneReadReminders, usePrefs } from '../store/ui';
import { daysBetween, endOfMonth, formatMoney, startOfMonth } from '../lib/format';
import { useToday } from './useApp';

export interface Reminder {
  id: string;
  tone: 'neg' | 'warn';
  icon: string;
  title: string;
  detail: string;
  when?: string;
  to: string;
}

export interface Reminders {
  items: Reminder[];
  unreadItems: Reminder[];
  dueCount: number;
  budgetOver: number;
}

const EMPTY: Omit<Reminders, 'unreadItems'> = { items: [], dueCount: 0, budgetOver: 0 };
let last: { data: AppData; today: string; value: Omit<Reminders, 'unreadItems'> } | null = null;

export function useReminders(): Reminders {
  const data = useData((s) => s.data);
  const today = useToday();
  const readReminders = usePrefs((s) => s.readReminders);
  const readIds = Array.isArray(readReminders) ? readReminders : [];

  const base = useMemo(() => {
    if (last?.data === data && last.today === today) return last.value;
    try {
      const value = computeReminders(data, today);
      last = { data, today, value };
      return value;
    } catch (err) {
      console.error('Gagal menghitung pengingat:', err);
      last = { data, today, value: EMPTY };
      return EMPTY;
    }
  }, [data, today]);

  const unreadItems = useMemo(() => {
    if (!readIds.length) return base.items;
    const read = new Set(readIds);
    return base.items.filter((r) => !read.has(r.id));
  }, [base.items, readIds]);

  useEffect(() => {
    pruneReadReminders(new Set(base.items.map((r) => r.id)));
  }, [base.items]);

  return { ...base, unreadItems };
}

export function computeReminders(data: AppData, today: string): Omit<Reminders, 'unreadItems'> {
  const items: Reminder[] = [];
  const debts = debtInfos(data, today).filter((d) => d.remaining > 0.005 && (d.status === 'overdue' || d.status === 'due_soon'));
  for (const d of debts) {
    const days = d.tx.dueDate ? daysBetween(today, d.tx.dueDate) : 0;
    const payable = d.kind === 'payable';
    items.push({
      id: `debt-${d.tx.id}`,
      tone: d.status === 'overdue' ? 'neg' : 'warn',
      icon: payable ? 'handshake' : 'hand-coins',
      title: d.tx.contact
        ? `${payable ? 'Bayar hutang ke' : 'Tagih piutang dari'} ${d.tx.contact}`
        : payable ? 'Bayar hutang' : 'Tagih piutang',
      detail: formatMoney(d.remaining),
      when: days < 0 ? `lewat ${-days} hari` : days === 0 ? 'jatuh tempo hari ini' : `${days} hari lagi`,
      to: '/hutang-piutang',
    });
  }

  const over = budgetVsActual(getBooks(data), startOfMonth(today), endOfMonth(today), today).filter(
    (l) => (l.kind === 'expense' || l.activeInPeriod) && l.used > 1,
  );
  for (const l of over) {
    items.push({
      id: `budget-${l.key}`,
      tone: 'neg',
      icon: l.icon,
      title: `Anggaran ${l.label} terlampaui`,
      detail: `Lebih ${formatMoney(-l.variance)} dari batas ${formatMoney(l.budget)}`,
      to: '/anggaran',
    });
  }

  const errors = checkIntegrity(data).filter((i) => i.level === 'error');
  if (errors.length) {
    items.push({
      id: 'integrity',
      tone: 'neg',
      icon: 'scale',
      title: `${errors.length} masalah integritas buku`,
      detail: 'Ada transaksi yang tidak masuk buku besar',
      to: '/pengaturan/data#integritas',
    });
  }

  const low = lowStockItems(data.stockItems ?? [], computeStock(data.stockMoves ?? []));
  if (low.length) {
    items.push({
      id: 'stock-low',
      tone: 'warn',
      icon: 'package',
      title: `${low.length} barang di bawah stok minimum`,
      detail: low.slice(0, 3).map((it) => it.name).join(', '),
      to: '/persediaan',
    });
  }

  const expiring = batchesExpiringSoon(data.stockBatches ?? [], 30, today);
  if (expiring.length) {
    items.push({
      id: 'stock-expiry',
      tone: 'warn',
      icon: 'package',
      title: `${expiring.length} batch mendekati kadaluarsa`,
      detail: 'Dalam 30 hari ke depan',
      to: '/persediaan',
    });
  }

  return { items, dueCount: debts.length, budgetOver: over.length };
}
