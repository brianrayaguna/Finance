import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Lock, Archive, ChevronRight, Info } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { isWallet, SUBTYPE_META, TYPE_LABEL, TYPE_ORDER, normalSide } from '../accounting/coa';
import { activity, displayBalances } from '../accounting/reports';
import type { Account } from '../accounting/types';
import { formatMoney, normalize, startOfMonth, endOfMonth, round2 } from '../lib/format';
import { rowAction } from '../lib/focus';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { Badge, Button, IconTile, Money, TextInput, TableWrap } from '../components/ui/primitives';
import { useAccountModal } from '../components/forms/AccountModal';
import '../styles/pages/accounts.css';

const TYPE_PREFIX: Record<Account['type'], string> = { asset: '1', liability: '2', equity: '3', revenue: '4', expense: '5–7' };

export default function Accounts() {
  const b = useBooks();
  const today = useToday();
  const nav = useNavigate();
  const modal = useAccountModal();
  const [tab, setTab] = useState<'categories' | 'coa'>('categories');
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const monthAct = useMemo(() => activity(b, startOfMonth(today), endOfMonth(today)), [b, today]);
  const balOf = useMemo(() => displayBalances(b, today), [b, today]);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of b.entries) for (const id of new Set(e.lines.map((l) => l.accountId))) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [b]);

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

  const match = (a: Account) => (!q || normalize(`${a.name} ${a.code} ${SUBTYPE_META[a.subtype].label}`).includes(normalize(q))) && (showArchived || !a.archived);

  const catGroupCard = (type: 'revenue' | 'expense') => {
    const isRev = type === 'revenue';
    const list = b.accounts.filter((a) => a.type === type && match(a));
    const total = round2(
      list.reduce((s, a) => {
        const x = monthAct.get(a.id);
        return s + (x ? (isRev ? x.c - x.d : x.d - x.c) : 0);
      }, 0),
    );
    return (
      <section className="card cat-list-card">
        <div className="cat-list-head">
          <div className="cat-list-title">
            <h2>{isRev ? 'Pendapatan' : 'Beban'}</h2>
            <span className="cat-list-count">{list.length}</span>
          </div>
          <div className="cat-list-right">
            {total > 0 && (
              <span className={`cat-list-total num${isRev ? ' pos' : ''}`}>
                <Money value={total} compact />
              </span>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              onClick={() => modal.openNew('category', isRev ? 'operating_revenue' : 'operating_expense')}
            >
              Tambah
            </Button>
          </div>
        </div>
        <div className="cat-rows">
          {list.length === 0 ? (
            <div className="cat-empty">Tidak ada kategori yang cocok.</div>
          ) : (
            list.map((a) => {
              const x = monthAct.get(a.id);
              const v = x ? (isRev ? x.c - x.d : x.d - x.c) : 0;
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`cat-row${a.archived ? ' archived' : ''}`}
                  onClick={() => modal.openEdit('category', a)}
                >
                  <IconTile icon={a.icon} color={a.color} size="sm" />
                  <span className="cat-row-main">
                    <span className="cat-row-name truncate">{a.name}</span>
                    <span className="cat-row-meta">
                      {a.system && <Lock size={10} aria-label="Kategori sistem" />}
                      <span>
                        <span className="num">{a.code}</span> · {a.archived ? 'Diarsipkan' : `${usage.get(a.id) ?? 0}× dipakai`}
                      </span>
                    </span>
                  </span>
                  <span className={`cat-row-val num money-val${v ? '' : ' muted'}`} title="Bulan ini">
                    {v ? formatMoney(v, { compact: true }) : '–'}
                  </span>
                  <ChevronRight className="cat-row-chev" aria-hidden />
                </button>
              );
            })
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="pbk-page">
      <PageHeader
        title="Bagan akun"
        primaryAction={{
          label: tab === 'coa' ? 'Akun baru' : 'Kategori baru',
          icon: Plus,
          onSelect: () => modal.openNew(tab === 'coa' ? 'account' : 'category'),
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

      {tab === 'categories' ? (
        <>
          <div className="cat-info-banner" role="note">
            <Info aria-hidden />
            <span>Perubahan pada kategori diterapkan di seluruh transaksi, anggaran, dan laporan Anda.</span>
          </div>

          <div className="acc-toolbar">
            <div className="acc-search">
              <TextInput value={q} onChange={setQ} icon={Search} placeholder="Cari nama atau kode akun…" clearable sunken />
            </div>
            <button type="button" className="chip" aria-pressed={showArchived} onClick={() => setShowArchived((v) => !v)} title="Tampilkan yang diarsipkan">
              <Archive /> Arsip{counts.archived > 0 ? ` (${counts.archived})` : ''}
            </button>
          </div>

          <div className="cat-columns">
            {catGroupCard('expense')}
            {catGroupCard('revenue')}
          </div>
        </>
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
