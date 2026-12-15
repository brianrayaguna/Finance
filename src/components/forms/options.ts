import { useMemo } from 'react';
import { SUBTYPE_META, TYPE_LABEL, TYPE_ORDER, WALLET_SUBTYPES, sortAccounts } from '../../accounting/coa';
import { walletBalances, debtInfos } from '../../accounting/reports';
import type { Account, StockFunding } from '../../accounting/types';
import { useBooks, useToday } from '../../hooks/useApp';
import { useData } from '../../store/data';
import { formatMoney, formatDate } from '../../lib/format';
import type { SelectOption } from '../ui/Select';

export const STOCK_FUNDING_OPTIONS: { value: StockFunding; label: string }[] = [
  { value: 'wallet', label: 'Kas/bank' },
  { value: 'payable', label: 'Hutang' },
  { value: 'opening', label: 'Saldo awal' },
];

const keepKey = (ids?: (string | undefined)[]) => (ids ?? []).filter(Boolean).join('|');
const keptSet = (key: string) => new Set(key ? key.split('|') : []);

const accountOption = (a: Account, group: string): SelectOption => ({
  value: a.id,
  label: a.name,
  icon: a.icon,
  color: a.color,
  group,
});

export function useWalletOptions(includeArchived = false, keepIds?: (string | undefined)[]): SelectOption[] {
  const b = useBooks();
  const today = useToday();
  const keep = keepKey(keepIds);
  return useMemo(() => {
    const kept = keptSet(keep);
    const bals = new Map(walletBalances(b, today).map((w) => [w.account.id, w.balance]));
    return b.accounts
      .filter((a) => WALLET_SUBTYPES.includes(a.subtype) && (includeArchived || !a.archived || kept.has(a.id)))
      .sort((x, y) => WALLET_SUBTYPES.indexOf(x.subtype) - WALLET_SUBTYPES.indexOf(y.subtype) || x.code.localeCompare(y.code))
      .map((a) => {
        const v = bals.get(a.id) ?? 0;
        return {
          ...accountOption(a, SUBTYPE_META[a.subtype].label),
          sub: formatMoney(a.subtype === 'credit_card' ? -v : v, { compact: Math.abs(v) >= 1e9 }),
        };
      });
  }, [b, today, includeArchived, keep]);
}

export function useCategoryOptions(type: 'revenue' | 'expense', keepIds?: (string | undefined)[]): SelectOption[] {
  const accounts = useData((s) => s.data.accounts);
  const keep = keepKey(keepIds);
  return useMemo(() => {
    const kept = keptSet(keep);
    return sortAccounts(accounts)
      .filter((a) => a.type === type && (!a.archived || kept.has(a.id)))
      .map((a) => ({ ...accountOption(a, SUBTYPE_META[a.subtype].label), keywords: a.code }));
  }, [accounts, type, keep]);
}

export function useAccountOptions(filter?: (a: Account) => boolean, keepIds?: (string | undefined)[]): SelectOption[] {
  const accounts = useData((s) => s.data.accounts);
  const keep = keepKey(keepIds);
  return useMemo(() => {
    const kept = keptSet(keep);
    return accounts
      // akun arsip tetap ditampilkan bila sudah dipakai jurnal yang sedang diubah
      .filter((a) => (!a.archived || kept.has(a.id)) && (!filter || filter(a)))
      .sort((x, y) => TYPE_ORDER.indexOf(x.type) - TYPE_ORDER.indexOf(y.type) || x.code.localeCompare(y.code, 'en', { numeric: true }))
      .map((a) => ({
        ...accountOption(a, TYPE_LABEL[a.type]),
        sub: a.code,
        keywords: `${a.code} ${SUBTYPE_META[a.subtype].label}`,
      }));
  }, [accounts, filter, keep]);
}

export function useOpenDebtOptions(kind: 'payable' | 'receivable', includeId?: string): SelectOption[] {
  const data = useData((s) => s.data);
  return useMemo(
    () =>
      debtInfos(data, '9999-12-31')
        .filter((d) => d.kind === kind && (d.remaining > 0.005 || d.tx.id === includeId))
        .map((d) => ({
          value: d.tx.id,
          label: d.tx.contact || '—',
          description: `${d.tx.description || (kind === 'payable' ? 'Hutang' : 'Piutang')}, ${formatDate(d.tx.date)}`,
          sub: formatMoney(d.remaining),
          icon: kind === 'payable' ? 'handshake' : 'hand-coins',
          color: d.status === 'overdue' ? 'var(--neg)' : kind === 'payable' ? 'var(--tone-payable)' : 'var(--tone-receivable)',
          keywords: `${d.tx.description} ${d.tx.ref}`,
        })),
    [data, kind, includeId],
  );
}

export function usePayableBudgetOptions(includeDebtId?: string): SelectOption[] {
  const open = useOpenDebtOptions('payable', includeDebtId);
  return useMemo(
    () => [
      {
        value: '__all__',
        label: 'Semua pembayaran hutang',
        description: 'Seluruh cicilan pokok & bunga hutang bulanan',
        icon: 'handshake',
        color: 'var(--tone-payable)',
        group: 'Keseluruhan',
        keywords: 'semua hutang cicilan pinjaman',
      },
      ...open.map((o) => ({ ...o, group: 'Per hutang aktif' })),
    ],
    [open],
  );
}

export function useContacts(): string[] {
  const txs = useData((s) => s.data.transactions);
  return useMemo(() => {
    const m = new Map<string, number>();
    for (const t of txs) if (t.contact) m.set(t.contact, (m.get(t.contact) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [txs]);
}
