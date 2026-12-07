import { useMemo, useState } from 'react';
import { useBooks, useToday } from '../../hooks/useApp';
import { addAsset, updateAsset, useData } from '../../store/data';
import { notify } from '../../store/history';
import { accumulatedAt, depreciationSchedule, disposalStop } from '../../accounting/engine';
import { isLocked } from '../../accounting/lock';
import type { DepreciationMethod, FixedAsset } from '../../accounting/types';
import { addDays, endOfMonth, formatDate, formatMoney, round2 } from '../../lib/format';
import { useSubmitRef } from '../../lib/focus';
import { isImeComposing } from '../../lib/layers';
import { Badge, Button, Field, Switch, TextInput, TableWrap } from '../ui/primitives';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';
import { Segmented } from '../ui/Segmented';
import { AmountInput } from '../ui/AmountInput';
import { DatePicker } from '../ui/DatePicker';
import { useWalletOptions } from './options';

export function lifeLabel(m: number) {
  const y = Math.floor(m / 12);
  const r = m % 12;
  return [y ? `${y} th` : '', r ? `${r} bln` : ''].filter(Boolean).join(' ') || '0 bln';
}

export function AssetModal({ editing, onClose }: { editing?: FixedAsset; onClose: () => void }) {
  const b = useBooks();
  const today = useToday();
  const lockDate = useData((st) => st.data.profile.lockDate);
  const wallets = useWalletOptions(false, editing?.paidFromAccountId ? [editing.paidFromAccountId] : undefined);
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

  const submitRef = useSubmitRef(submit);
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
      footer={
        <>
          <span className="hint">{monthly > 0 && `≈ ${formatMoney(monthly)} / bulan (garis lurus)`}</span>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={() => submitRef.run()}>
            {editing ? 'Simpan' : 'Tambahkan aset'}
          </Button>
        </>
      }
    >
      <div
        className="tx-grid asset-form"
        data-form
        onKeyDown={(e) => {
          if (!isImeComposing(e) && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submitRef.runFrom(e.target);
          }
        }}
      >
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
        <Field label="Disusutkan" className="span-2" hint="Matikan untuk aset yang tidak berkurang nilainya karena pemakaian, seperti tanah.">
          <Switch checked={depreciable} onChange={setDepreciable} label="Disusutkan" />
        </Field>
        {depreciable && (
          <>
            <Field label="Nilai sisa (residu)" optional error={tried && errs.residual}>
              <AmountInput variant="inline" value={residual} onChange={setResidual} invalid={tried && !!errs.residual} />
            </Field>
            <Field label="Umur ekonomis (bulan)" error={tried && errs.life} hint={lifeN ? lifeLabel(lifeN) : undefined}>
              <TextInput
                value={life}
                onChange={(v) => setLife(v.replace(/\D/g, '').slice(0, 3))}
                inputMode="numeric"
                data-field
                className="num"
                suffix="bulan"
                invalid={tried && !!errs.life}
              />
            </Field>
            <Field label="Pilihan umur">
              <div className="row life-chips">
                {[24, 48, 60, 96, 240].map((m) => (
                  <button key={m} type="button" className="chip" aria-pressed={lifeN === m} onClick={() => setLife(String(m))}>
                    {m / 12} th
                  </button>
                ))}
              </div>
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
          </>
        )}
        <Field label="Sumber perolehan" className="span-2">
          <Segmented
            block
            size="sm"
            value={funding}
            onChange={setFunding}
            ariaLabel="Sumber perolehan aset"
            options={[
              { value: 'wallet', label: 'Dibeli dari dompet / rekening' },
              { value: 'opening', label: 'Sudah dimiliki (saldo awal)' },
            ]}
          />
        </Field>
        {funding === 'wallet' && (
          <Field label="Dibayar dari" error={tried && errs.wallet} className="span-2">
            <Select value={wallet} onChange={setWallet} options={wallets} placeholder="Pilih akun…" invalid={tried && !!errs.wallet} />
          </Field>
        )}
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
                      <td className="r num money-val">{formatMoney(e.amount, { symbol: false })}</td>
                      <td className="r num money-val">{formatMoney(e.acc, { symbol: false })}</td>
                      <td className="r num money-val">{formatMoney(e.book, { symbol: false })}</td>
                      <td>
                        {y < today.slice(0, 4) ? (
                          <Badge tone="pos">Terposting</Badge>
                        ) : y === today.slice(0, 4) ? (
                          <Badge tone="accent">Berjalan</Badge>
                        ) : (
                          <Badge>Mendatang</Badge>
                        )}
                      </td>
                    </tr>
                  ))
                : rows.map((r) => {
                    const posted = r.date <= endOfMonth(today) && (!stop || r.date < stop);
                    return (
                      <tr key={r.period} style={!posted ? { opacity: 0.55 } : undefined}>
                        <td>{formatDate(r.date)}</td>
                        <td className="r num money-val">{formatMoney(r.amount, { symbol: false })}</td>
                        <td className="r num money-val">{formatMoney(r.accumulated, { symbol: false })}</td>
                        <td className="r num money-val">{formatMoney(r.book, { symbol: false })}</td>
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
  const wallets = useWalletOptions(false, asset.paidFromAccountId ? [asset.paidFromAccountId] : undefined);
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
  const submitRef = useSubmitRef(submit);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Jual / lepaskan aset"
      subtitle={asset.name}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={() => submitRef.run()} disabled={invalid}>
            Catat pelepasan
          </Button>
        </>
      }
    >
      <div
        className="stack"
        data-form
        onKeyDown={(e) => {
          if (!isImeComposing(e) && e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            submitRef.runFrom(e.target);
          }
        }}
      >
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
