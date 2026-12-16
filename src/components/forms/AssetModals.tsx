import { useMemo, useState } from 'react';
import { useBooks, useToday } from '../../hooks/useApp';
import { addAsset, updateAsset, useData } from '../../store/data';
import { notify } from '../../store/history';
import { accumulatedAt, depreciationSchedule, disposalStop } from '../../accounting/engine';
import { isLocked } from '../../accounting/lock';
import type { DepreciationMethod, FixedAsset } from '../../accounting/types';
import { addDays, endOfMonth, formatDate, formatMoney, round2 } from '../../lib/format';
import { Badge, Field, Switch, TextInput, TableWrap } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { DatePicker } from '../ui/DatePicker';
import { useWalletOptions } from './options';
import { useEnterSubmit } from './TxModalParts';

export function lifeLabel(m: number) {
  const y = Math.floor(m / 12);
  const r = m % 12;
  return [y ? `${y} th` : '', r ? `${r} bln` : ''].filter(Boolean).join(' ') || '0 bln';
}

export function AssetModal({ editing, onClose }: { editing?: FixedAsset; onClose: () => void }) {
  const b = useBooks();
  const today = useToday();
  const lockDate = useData((st) => st.data.profile.lockDate);
  const wallets = useWalletOptions(false, [editing?.paidFromAccountId]);
  const assetAccounts = b.accounts
    .filter((a) => a.subtype === 'fixed_asset' && (!a.archived || a.id === editing?.accountId))
    .map((a) => ({ value: a.id, label: a.name, icon: a.icon, color: a.color, sub: a.code }));
  const [name, setName] = useState(editing?.name ?? '');
  const [accountId, setAccountId] = useState(editing?.accountId ?? assetAccounts[0]?.value ?? '');
  const [date, setDate] = useState(editing?.acquisitionDate ?? today);
  const [cost, setCost] = useState<number | null>(editing?.cost ?? null);
  const [residual, setResidual] = useState<number | null>(editing?.residualValue ?? null);
  const [life, setLife] = useState(String(editing?.usefulLifeMonths ?? 48));
  const [method, setMethod] = useState<DepreciationMethod>(editing?.method ?? 'straight_line');
  const [depreciable, setDepreciable] = useState(editing?.depreciable !== false);
  const [funding, setFunding] = useState<'wallet' | 'opening'>(editing?.funding ?? 'wallet');
  const [wallet, setWallet] = useState(
    editing?.paidFromAccountId ?? wallets.find((w) => b.acc.get(w.value)?.subtype !== 'credit_card')?.value ?? '',
  );
  const [tried, setTried] = useState(false);
  const lifeN = Math.max(0, Math.round(Number(life) || 0));
  const lockedExisting = !!editing && isLocked(editing.acquisitionDate, lockDate);
  const dateLockErr = (!lockedExisting || date !== editing?.acquisitionDate) && isLocked(date, lockDate);
  const errs = {
    name: !name.trim() ? 'Nama aset wajib diisi' : null,
    cost: !cost ? 'Masukkan harga perolehan' : null,
    residual: depreciable && cost && (residual ?? 0) >= cost ? 'Nilai sisa harus di bawah harga perolehan' : null,
    life: !depreciable ? null : lifeN < 1 ? 'Umur minimal 1 bulan' : lifeN > 600 ? 'Maksimal 50 tahun' : null,
    wallet: funding === 'wallet' && !wallet ? 'Pilih akun pembayaran' : null,
    account: !accountId ? 'Pilih kelompok aset' : null,
    date:
      editing?.disposal && date > editing.disposal.date
        ? `Setelah tanggal pelepasan (${formatDate(editing.disposal.date)})`
        : dateLockErr
          ? `Periode sampai ${formatDate(lockDate!)} sudah dikunci`
          : null,
  };
  const monthly = depreciable && cost && lifeN ? (cost - (residual ?? 0)) / lifeN : 0;
  const yearly = monthly * 12;

  const submit = () => {
    setTried(true);
    if (Object.values(errs).some(Boolean)) return;
    const payload = {
      name: name.trim(),
      accountId,
      acquisitionDate: date,
      cost: cost!,
      residualValue: depreciable ? residual ?? 0 : 0,
      usefulLifeMonths: Math.max(1, lifeN),
      method,
      depreciable: depreciable ? undefined : (false as const),
      funding,
      paidFromAccountId: funding === 'wallet' ? wallet : undefined,
    };
    if (editing) {
      const hid = updateAsset(editing.id, payload);
      if (!hid) return;
      notify(`${payload.name} diperbarui`, hid);
    } else {
      const { asset, historyId } = addAsset(payload);
      if (!historyId) return;
      notify(`${asset.name} ditambahkan`, historyId, { detail: asset.ref });
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? 'Ubah aset tetap' : 'Aset tetap baru'}
      subtitle={
        depreciable
          ? 'Penyusutan dijurnal otomatis setiap akhir bulan mulai bulan berikutnya'
          : 'Aset ini dicatat di neraca tanpa penyusutan (mis. tanah)'
      }
      onSubmit={submit}
      submitLabel={editing ? 'Simpan' : 'Tambahkan aset'}
      footerLeft={monthly > 0 ? <span className="hint">≈ {formatMoney(monthly)} / bulan (garis lurus)</span> : undefined}
    >
      <div className="form-sections asset-form">
        <section className="form-section" aria-label="Identitas dan perolehan aset">
          <div className="form-sec-head">
            <h3 className="form-sec-title">Identitas &amp; perolehan</h3>
          </div>
          <div className="tx-grid">
            <Field label="Nama aset" error={tried && errs.name} className="span-2">
              <TextInput value={name} onChange={setName} placeholder="mis. Laptop kerja" autoFocus data-field invalid={tried && !!errs.name} />
            </Field>
            <Field label="Kelompok aset" error={tried && errs.account}>
              <Select value={accountId} onChange={setAccountId} options={assetAccounts} placeholder="Pilih…" advance invalid={tried && !!errs.account} />
            </Field>
            <Field label="Tanggal perolehan" error={tried && errs.date}>
              <DatePicker
                value={date}
                onChange={setDate}
                advance
                min={!lockedExisting && lockDate ? addDays(lockDate, 1) : undefined}
                max={editing?.disposal?.date}
                invalid={tried && !!errs.date}
              />
            </Field>
            <Field label="Harga perolehan" error={tried && errs.cost}>
              <AmountInput variant="inline" value={cost} onChange={setCost} invalid={tried && !!errs.cost} />
            </Field>
            <Field label="Sumber perolehan">
              <Segmented
                block
                size="sm"
                value={funding}
                onChange={setFunding}
                ariaLabel="Sumber perolehan aset"
                options={[
                  { value: 'wallet', label: 'Dibeli' },
                  { value: 'opening', label: 'Saldo awal' },
                ]}
              />
            </Field>
            {funding === 'wallet' && (
              <Field label="Dibayar dari" error={tried && errs.wallet} className="span-2">
                <Select value={wallet} onChange={setWallet} options={wallets} placeholder="Pilih akun…" invalid={tried && !!errs.wallet} />
              </Field>
            )}
          </div>
        </section>

        <section className="form-section" aria-label="Pengaturan penyusutan">
          <div className="form-sec-head">
            <h3 className="form-sec-title">Penyusutan</h3>
            {monthly > 0 && <span className="form-sec-meta num money-val">≈ {formatMoney(monthly)} / bln</span>}
          </div>
          <label className="form-toggle-card">
            <span className="form-toggle-copy">
              <span className="form-toggle-title">Susutkan secara otomatis</span>
              <span className="form-toggle-desc">Matikan untuk aset yang nilainya tidak menyusut karena pemakaian, seperti tanah.</span>
            </span>
            <Switch checked={depreciable} onChange={setDepreciable} label="Disusutkan" />
          </label>
          {depreciable && (
            <>
              <div className="tx-grid">
                <Field label="Umur ekonomis" error={tried && errs.life} hint={lifeN ? `Setara ${lifeLabel(lifeN)}` : undefined}>
                  <TextInput
                    value={life}
                    onChange={(v) => setLife(v.replace(/\D/g, '').slice(0, 3))}
                    inputMode="numeric"
                    data-field
                    className="num"
                    suffix="bulan"
                    invalid={tried && !!errs.life}
                  />
                  <div className="row life-chips">
                    {[24, 48, 60, 96, 240].map((m) => (
                      <button key={m} type="button" className="chip" aria-pressed={lifeN === m} onClick={() => setLife(String(m))}>
                        {m / 12} th
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Nilai sisa (residu)" optional error={tried && errs.residual} hint="Nilai perkiraan di akhir masa pakai">
                  <AmountInput variant="inline" value={residual} onChange={setResidual} invalid={tried && !!errs.residual} />
                </Field>
                <Field label="Metode penyusutan" className="span-2">
                  <Segmented
                    block
                    value={method}
                    onChange={setMethod}
                    ariaLabel="Metode penyusutan"
                    options={[
                      { value: 'straight_line', label: 'Garis lurus' },
                      { value: 'declining_balance', label: 'Saldo menurun ganda' },
                    ]}
                  />
                </Field>
              </div>
              {monthly > 0 && (
                <div className="form-preview-strip">
                  <span className="fp-label">Estimasi beban penyusutan ({method === 'straight_line' ? 'garis lurus' : 'rata-rata'})</span>
                  <span className="fp-val num money-val">
                    {formatMoney(monthly)} / bln
                    <span className="fp-sub">({formatMoney(yearly)} / th)</span>
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}

export function ScheduleModal({ asset, onClose }: { asset: FixedAsset; onClose: () => void }) {
  const [mode, setMode] = useState<'year' | 'month'>('year');
  const today = useToday();
  const rows = depreciationSchedule(asset);
  const stop = disposalStop(asset);
  const years = useMemo(() => {
    const m = new Map<string, { amount: number; acc: number; book: number }>();
    for (const r of rows) {
      if (stop && r.date >= stop) break;
      const y = r.period.slice(0, 4);
      const e = m.get(y) ?? { amount: 0, acc: 0, book: 0 };
      e.amount += r.amount;
      e.acc = r.accumulated;
      e.book = r.book;
      m.set(y, e);
    }
    return [...m.entries()];
  }, [rows, stop]);
  const thisYear = today.slice(0, 4);
  const monthEnd = endOfMonth(today);
  const money = (n: number) => formatMoney(n, { symbol: false });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Jadwal penyusutan"
      subtitle={
        asset.depreciable === false
          ? `${asset.name}, tidak disusutkan`
          : `${asset.name}, ${lifeLabel(asset.usefulLifeMonths)} metode ${asset.method === 'straight_line' ? 'garis lurus' : 'saldo menurun ganda'}`
      }
      headerExtra={
        <Segmented
          size="sm"
          value={mode}
          onChange={setMode}
          ariaLabel="Periode jadwal penyusutan"
          options={[
            { value: 'year', label: 'Tahunan' },
            { value: 'month', label: 'Bulanan' },
          ]}
        />
      }
    >
      {asset.depreciable === false && <p className="muted sched-note">Aset ini tidak disusutkan, sehingga tidak ada jadwal penyusutan.</p>}
      <div className="card sched-card" hidden={asset.depreciable === false}>
        <TableWrap label="Jadwal penyusutan" className="sched-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Periode</th>
                <th className="r">Penyusutan</th>
                <th className="r">Akumulasi</th>
                <th className="r">Nilai buku</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {mode === 'year'
                ? years.map(([y, e]) => (
                    <tr key={y}>
                      <td>{y}</td>
                      <td className="r num money-val">{money(e.amount)}</td>
                      <td className="r num money-val">{money(e.acc)}</td>
                      <td className="r num money-val">{money(e.book)}</td>
                      <td>
                        {y < thisYear ? (
                          <Badge tone="pos">Terposting</Badge>
                        ) : y === thisYear ? (
                          <Badge tone="accent">Berjalan</Badge>
                        ) : (
                          <Badge>Mendatang</Badge>
                        )}
                      </td>
                    </tr>
                  ))
                : rows.map((r) => {
                    const posted = r.date <= monthEnd && (!stop || r.date < stop);
                    return (
                      <tr key={r.period} style={!posted ? { opacity: 0.55 } : undefined}>
                        <td>{formatDate(r.date)}</td>
                        <td className="r num money-val">{money(r.amount)}</td>
                        <td className="r num money-val">{money(r.accumulated)}</td>
                        <td className="r num money-val">{money(r.book)}</td>
                        <td>{stop && r.date >= stop ? <Badge>Dihentikan</Badge> : posted ? <Badge tone="pos">Terposting</Badge> : <Badge>Mendatang</Badge>}</td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </Modal>
  );
}

export function DisposeModal({ asset, onClose }: { asset: FixedAsset; onClose: () => void }) {
  const wallets = useWalletOptions(false, [asset.paidFromAccountId]);
  const today = useToday();
  const [date, setDate] = useState(today);
  const [proceeds, setProceeds] = useState<number | null>(null);
  const [wallet, setWallet] = useState(asset.paidFromAccountId ?? wallets[0]?.value ?? '');
  const acc = accumulatedAt({ ...asset, disposal: { date, proceeds: 0, accountId: wallet } }, date);
  const book = round2(asset.cost - acc);
  const gain = round2((proceeds ?? 0) - book);
  const lockDate = useData((st) => st.data.profile.lockDate);
  const effectiveMin = lockDate && lockDate >= asset.acquisitionDate ? addDays(lockDate, 1) : asset.acquisitionDate;
  const dateErr =
    date < asset.acquisitionDate
      ? 'Sebelum tanggal perolehan'
      : date > today
        ? 'Tidak boleh melewati hari ini'
        : isLocked(date, lockDate)
          ? `Periode sampai ${formatDate(lockDate!)} sudah dikunci`
          : undefined;
  const invalid = !wallet || !!dateErr;
  const submit = () => {
    if (invalid) return;
    const hid = updateAsset(asset.id, { disposal: { date, proceeds: proceeds ?? 0, accountId: wallet } }, 'Pelepasan aset tetap');
    if (!hid) return;
    notify(`${asset.name} dilepas`, hid);
    onClose();
  };
  const onEnter = useEnterSubmit(submit);
  return (
    <Modal open onClose={onClose} size="sm" title="Jual / lepaskan aset" subtitle={asset.name} onSubmit={submit} submitLabel="Catat pelepasan" submitDisabled={invalid}>
      <div className="stack" onKeyDown={onEnter}>
        <Field label="Tanggal pelepasan" error={dateErr}>
          <DatePicker value={date} onChange={setDate} min={effectiveMin} max={today >= effectiveMin ? today : undefined} invalid={!!dateErr} />
        </Field>
        <Field label="Harga jual / nilai diterima" optional>
          <AmountInput value={proceeds} onChange={setProceeds} autoFocus />
        </Field>
        <Field label="Diterima di">
          <Select value={wallet} onChange={setWallet} options={wallets} />
        </Field>
        <div className="recon-row">
          <span className="muted">Nilai buku per tanggal</span>
          <strong className="num money-val">{formatMoney(book)}</strong>
        </div>
        <div className={`recon-diff ${gain > 0 ? 'up' : gain < 0 ? 'down' : ''}`}>
          <span>{gain >= 0 ? 'Laba pelepasan' : 'Rugi pelepasan'}</span>
          <strong className="num money-val">{formatMoney(Math.abs(gain))}</strong>
        </div>
      </div>
    </Modal>
  );
}
