import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeftRight,
  ChevronRight,
  Lock,
  Plus,
  Search,
  X,
} from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { isWallet, SUBTYPE_META, TYPE_LABEL, TYPE_ORDER, normalSide } from '../accounting/coa';
import {
  BUDGET_GROUP_META,
  BUDGET_GROUP_ORDER,
  defaultBudgetGroup,
  sortConsumerAccounts,
} from '../accounting/consumer';
import { activity, displayBalances } from '../accounting/reports';
import type { Account, BudgetGroup } from '../accounting/types';
import { reorderAccounts, updateAccount } from '../store/data';
import { notify } from '../store/history';
import { endOfMonth, formatMoney, normalize, startOfMonth } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, IconTile, TableWrap, TextInput } from '../components/ui/primitives';
import { useAccountModal } from '../components/forms/AccountModal';
import { useTopbar } from '../components/layout/TopbarContext';
import '../styles/pages/accounts.css';

const TYPE_PREFIX: Record<Account['type'], string> = { asset: '1', liability: '2', equity: '3', revenue: '4', expense: '5–7' };

type CatSubTab = 'expense' | 'income' | 'transfer';

export default function Accounts() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const modal = useAccountModal();

  const tab: 'categories' | 'coa' = params.get('tab') === 'coa' ? 'coa' : 'categories';
  const setTab = (next: 'categories' | 'coa') => {
    setParams(next === 'coa' ? { tab: 'coa' } : {}, { replace: true });
  };

  const [catTab, setCatTab] = useState<CatSubTab>('expense');
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  useTopbar(
    {
      title: tab === 'coa' ? 'Bagan Akun' : 'Kategori',
      right: (
        <button
          type="button"
          className="tb-btn"
          onClick={() =>
            modal.openNew(
              tab === 'coa' ? 'account' : 'category',
              catTab === 'income' ? 'operating_revenue' : 'operating_expense',
            )
          }
          aria-label={tab === 'coa' ? 'Tambah akun' : 'Tambah kategori'}
        >
          <Plus aria-hidden />
        </button>
      ),
    },
    [tab, catTab],
  );

  const monthFrom = startOfMonth(today);
  const monthTo = endOfMonth(today);
  const monthAct = useMemo(() => activity(b, monthFrom, monthTo), [b, monthFrom, monthTo]);
  const balOf = useMemo(() => displayBalances(b, today), [b, today]);

  const transferStats = useMemo(() => {
    let normal = 0;
    let ccPay = 0;
    let recon = 0;
    for (const t of b.data.transactions) {
      if (t.date < monthFrom || t.date > monthTo) continue;
      if (t.type === 'transfer') {
        const to = t.toAccountId ? b.acc.get(t.toAccountId) : undefined;
        if (to?.subtype === 'credit_card') ccPay++;
        else normal++;
      } else if (t.hidden && t.adjusting) {
        recon++;
      }
    }
    return { normal, ccPay, recon };
  }, [b.data.transactions, b.acc, monthFrom, monthTo]);

  const counts = useMemo(() => {
    let active = 0;
    let expense = 0;
    let revenue = 0;
    let archived = 0;
    for (const a of b.accounts) {
      if (a.archived) archived++;
      else {
        active++;
        if (a.type === 'expense') expense++;
        if (a.type === 'revenue') revenue++;
      }
    }
    return { active, expense, revenue, archived };
  }, [b.accounts]);

  const match = (a: Account) =>
    (!q || normalize(`${a.name} ${a.code} ${SUBTYPE_META[a.subtype].label}`).includes(normalize(q))) &&
    (showArchived || !a.archived);

  const sortedExpense = useMemo(
    () => sortConsumerAccounts(b.accounts.filter((a) => a.type === 'expense' && !a.system && match(a))),
    [b.accounts, q, showArchived],
  );

  const sortedIncome = useMemo(
    () => sortConsumerAccounts(b.accounts.filter((a) => a.type === 'revenue' && match(a))),
    [b.accounts, q, showArchived],
  );

  const cycleGroup = (a: Account) => {
    const cur = defaultBudgetGroup(a);
    const idx = BUDGET_GROUP_ORDER.indexOf(cur);
    const next: BudgetGroup = BUDGET_GROUP_ORDER[(idx + 1) % BUDGET_GROUP_ORDER.length];
    const hid = updateAccount(a.id, { budgetGroup: next }, `Pindah ${a.name} ke ${BUDGET_GROUP_META[next].label}`);
    if (hid) notify(`${a.name} dipindahkan ke ${BUDGET_GROUP_META[next].label}`, hid);
  };

  const moveCategory = (list: Account[], index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    const ids = list.map((a) => a.id);
    const [picked] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, picked);
    reorderAccounts(ids);
  };

  return (
    <div className="pbk-page">
      <div className="cat-desk-head">
        <PageHeader
          title={tab === 'coa' ? 'Bagan akun' : 'Kategori'}
          primaryAction={{
            label: tab === 'coa' ? 'Akun baru' : 'Kategori baru',
            icon: Plus,
            onSelect: () =>
              modal.openNew(
                tab === 'coa' ? 'account' : 'category',
                catTab === 'income' ? 'operating_revenue' : 'operating_expense',
              ),
          }}
          tabs={
            <PageTabs
              value={tab}
              onChange={setTab}
              ariaLabel="Tampilan akun"
              tabs={[
                { value: 'categories', label: 'Kategori' },
                { value: 'coa', label: 'Bagan akun lengkap' },
              ]}
            />
          }
        />
      </div>

      {tab === 'categories' ? (
        <div className="mcat-wrap">
          {/* Pencarian penuh ala Monarch Categories */}
          <div className="tx-search-bar">
            <Search className="tx-sb-ico" aria-hidden />
            <input
              type="search"
              className="tx-sb-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari kategori…"
              aria-label="Cari kategori"
            />
            {q && (
              <button type="button" className="tx-sb-clear" onClick={() => setQ('')} aria-label="Hapus pencarian">
                <X aria-hidden />
              </button>
            )}
          </div>

          {/* 3 pil segmen ala Monarch iOS: PENGELUARAN | PEMASUKAN | TRANSFER */}
          <div className="mcat-tabs" role="tablist" aria-label="Jenis kategori">
            {(
              [
                ['expense', 'PENGELUARAN'],
                ['income', 'PEMASUKAN'],
                ['transfer', 'TRANSFER'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={catTab === k}
                className={`mcat-tab${catTab === k ? ' on' : ''}`}
                onClick={() => setCatTab(k)}
              >
                {lbl}
              </button>
            ))}
          </div>

          {catTab === 'expense' && (
            <div className="mcat-groups">
              {BUDGET_GROUP_ORDER.map((grp) => {
                const list = sortedExpense.filter((a) => defaultBudgetGroup(a) === grp);
                return (
                  <section key={grp} className="card mn-card mcat-card">
                    <div className="mcat-card-head">
                      <div>
                        <h2>{BUDGET_GROUP_META[grp].label}</h2>
                        <span>{BUDGET_GROUP_META[grp].desc}</span>
                      </div>
                      <span className="mcat-cnt num">{list.length}</span>
                    </div>
                    <div className="mcat-rows">
                      {list.length === 0 ? (
                        <div className="cat-empty">Belum ada kategori di grup ini.</div>
                      ) : (
                        list.map((a, idx) => {
                          const x = monthAct.get(a.id);
                          const v = x ? x.d - x.c : 0;
                          return (
                            <div key={a.id} className={`mcat-row${a.archived ? ' archived' : ''}`}>
                              <button
                                type="button"
                                className="mcat-row-main"
                                onClick={() => modal.openEdit('category', a)}
                              >
                                <IconTile icon={a.icon} color={a.color} round size="sm" />
                                <span className="mcat-row-name truncate">{a.name}</span>
                              </button>
                              <button
                                type="button"
                                className="mcat-grp-pill"
                                onClick={() => cycleGroup(a)}
                                title="Ketuk untuk memindahkan grup anggaran"
                              >
                                {BUDGET_GROUP_META[grp].short}
                              </button>
                              <div className="mcat-reorder">
                                <button
                                  type="button"
                                  className="mcat-ord-btn"
                                  disabled={idx === 0}
                                  onClick={() => moveCategory(list, idx, -1)}
                                  aria-label={`Naikkan ${a.name}`}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="mcat-ord-btn"
                                  disabled={idx === list.length - 1}
                                  onClick={() => moveCategory(list, idx, 1)}
                                  aria-label={`Turunkan ${a.name}`}
                                >
                                  ↓
                                </button>
                              </div>
                              {v > 0 && <span className="mcat-val num money-val">{formatMoney(v, { compact: true })}</span>}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {catTab === 'income' && (
            <section className="card mn-card mcat-card">
              <div className="mcat-card-head">
                <div>
                  <h2>Pemasukan</h2>
                  <span>Gaji, usaha, freelance, dan pendapatan lainnya</span>
                </div>
                <span className="mcat-cnt num">{sortedIncome.length}</span>
              </div>
              <div className="mcat-rows">
                {sortedIncome.map((a, idx) => {
                  const x = monthAct.get(a.id);
                  const v = x ? x.c - x.d : 0;
                  return (
                    <div key={a.id} className={`mcat-row${a.archived ? ' archived' : ''}`}>
                      <button
                        type="button"
                        className="mcat-row-main"
                        onClick={() => modal.openEdit('category', a)}
                      >
                        <IconTile icon={a.icon} color={a.color} round size="sm" />
                        <span className="mcat-row-name truncate">{a.name}</span>
                      </button>
                      <div className="mcat-reorder">
                        <button
                          type="button"
                          className="mcat-ord-btn"
                          disabled={idx === 0}
                          onClick={() => moveCategory(sortedIncome, idx, -1)}
                          aria-label={`Naikkan ${a.name}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mcat-ord-btn"
                          disabled={idx === sortedIncome.length - 1}
                          onClick={() => moveCategory(sortedIncome, idx, 1)}
                          aria-label={`Turunkan ${a.name}`}
                        >
                          ↓
                        </button>
                      </div>
                      {v > 0 && <span className="mcat-val num money-val pos">{formatMoney(v, { compact: true })}</span>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {catTab === 'transfer' && (
            <section className="card mn-card mcat-card">
              <div className="mcat-card-head">
                <div>
                  <h2>Transfer</h2>
                  <span>Perpindahan dana tidak dihitung sebagai pemasukan atau pengeluaran</span>
                </div>
              </div>
              <div className="mcat-rows">
                {[
                  { label: 'Transfer antar akun', sub: 'Pindah saldo antar bank, kas, dan dompet digital', count: transferStats.normal },
                  { label: 'Pembayaran kartu kredit', sub: 'Pelunasan tagihan kartu kredit dari rekening bank', count: transferStats.ccPay },
                  { label: 'Penyesuaian saldo', sub: 'Rekonsiliasi saldo manual yang disembunyikan dari arus kas', count: transferStats.recon },
                ].map((tr) => (
                  <button
                    key={tr.label}
                    type="button"
                    className="mcat-row mcat-row-click"
                    onClick={() => nav('/transaksi?tipe=transfer')}
                  >
                    <IconTile icon="arrow-left-right" color="var(--teal)" round size="sm" />
                    <div className="mcat-tr-mid">
                      <strong>{tr.label}</strong>
                      <span>{tr.sub}</span>
                    </div>
                    <span className="mcat-cnt num">{tr.count} bln ini</span>
                    <ChevronRight className="cat-row-chev" aria-hidden />
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="mcat-foot-actions">
            <button type="button" className="chip" aria-pressed={showArchived} onClick={() => setShowArchived((v) => !v)}>
              <Archive aria-hidden /> Arsip{counts.archived > 0 ? ` (${counts.archived})` : ''}
            </button>
            <button type="button" className="mn-link-btn" onClick={() => setTab('coa')}>
              <ArrowLeftRight aria-hidden /> Buka Bagan Akun Lengkap (COA)
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="pbk-kpi-grid" aria-label="Ringkasan bagan akun">
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num">{counts.active.toLocaleString('id-ID')}</strong>
              <span className="pbk-kpi-lbl">Akun aktif</span>
            </div>
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num">{counts.expense.toLocaleString('id-ID')}</strong>
              <span className="pbk-kpi-lbl">Akun beban</span>
            </div>
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num">{counts.revenue.toLocaleString('id-ID')}</strong>
              <span className="pbk-kpi-lbl">Akun pendapatan</span>
            </div>
            <div className="card pbk-kpi">
              <strong className="pbk-kpi-val num">{counts.archived.toLocaleString('id-ID')}</strong>
              <span className="pbk-kpi-lbl">Diarsipkan</span>
            </div>
          </div>

          <div className="card">
            <div className="pbk-card-head">
              <div className="pbk-card-lead">
                <h2 className="pbk-card-title">Bagan akun lengkap</h2>
                <span className="pbk-card-sub">Klik saldo untuk membuka Buku Besar</span>
              </div>
              <div className="pbk-card-controls">
                <div className="pbk-search">
                  <TextInput value={q} onChange={setQ} icon={Search} placeholder="Cari nama atau kode akun…" clearable sunken aria-label="Cari bagan akun" />
                </div>
                <button type="button" className="chip" aria-pressed={showArchived} onClick={() => setShowArchived((v) => !v)} title="Tampilkan yang diarsipkan">
                  <Archive /> Arsip
                </button>
              </div>
            </div>
            <TableWrap label="Bagan akun">
              <table className="table coa-table">
                <thead>
                  <tr>
                    <th className="cc-code">Kode</th>
                    <th>Nama akun</th>
                    <th className="cc-group">Kelompok</th>
                    <th className="cc-side">Saldo normal</th>
                    <th className="r" title="Akun laba rugi: saldo tahun buku berjalan">Saldo per hari ini</th>
                    <th className="cc-flags" />
                  </tr>
                </thead>
                {TYPE_ORDER.map((t) => {
                  const list = b.accounts.filter((a) => a.type === t && match(a));
                  if (!list.length) return null;
                  return (
                    <tbody key={t}>
                      <tr className="tb-group">
                        <td colSpan={6}>
                          {TYPE_PREFIX[t]}. {TYPE_LABEL[t].toUpperCase()}
                        </td>
                      </tr>
                      {list.map((a) => {
                        const v = balOf(a);
                        const isDebit = normalSide(a) === 'debit';
                        const editKind = a.type === 'revenue' || a.type === 'expense' ? 'category' : isWallet(a) ? 'wallet' : 'account';
                        return (
                          <tr key={a.id} className={`clickable${a.archived ? ' archived' : ''}`} {...rowAction(() => modal.openEdit(editKind, a))}>
                            <td className="code">{a.code}</td>
                            <td>
                              <span className="row">
                                <IconTile icon={a.icon} color={a.color} size="xs" />
                                <span className="truncate">{a.name}</span>
                              </span>
                            </td>
                            <td className="muted cc-group">{SUBTYPE_META[a.subtype].label}</td>
                            <td className="cc-side">
                              <Badge tone={isDebit ? 'info' : 'accent'}>{isDebit ? 'Debit' : 'Kredit'}</Badge>
                            </td>
                            <td
                              className="r num money-val link-cell"
                              onClick={(e) => {
                                e.stopPropagation();
                                nav(`/buku-besar?akun=${a.id}`);
                              }}
                            >
                              {v ? formatMoney(v, { symbol: false }) : '–'}
                            </td>
                            <td className="cc-flags">
                              <span className="row coa-flags">
                                {a.system && <Badge icon={Lock}>Sistem</Badge>}
                                {a.archived && <Badge>Arsip</Badge>}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </TableWrap>
          </div>
        </>
      )}

      {modal.node}
    </div>
  );
}
