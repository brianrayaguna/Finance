import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Folder, ShieldAlert, ShieldCheck } from '../../lib/glyphs';
import { checkIntegrity } from '../../accounting/integrity';
import type { AppData } from '../../accounting/types';
import { chooseSaveFolder, defaultFolderLabel, isNativeApp, resetSaveFolder } from '../../lib/saveFile';
import { usePrefs, useUI, type SaveKind, type ThemeMode } from '../../store/ui';
import { Button } from '../ui/primitives';

export function ThemeTile({ mode, active, onClick }: { mode: ThemeMode; active: boolean; onClick: () => void }) {
  const label = mode === 'light' ? 'Terang' : mode === 'dark' ? 'Gelap' : 'Ikuti sistem';
  return (
    <button type="button" className={`theme-tile${active ? ' active' : ''}`} onClick={onClick} aria-pressed={active}>
      <span className={`tt-preview ${mode}`}>
        <span className="tt-side" />
        <span className="tt-main">
          <span className="tt-bar" />
          <span className="tt-card" />
          <span className="tt-card sm" />
        </span>
      </span>
      <span className="tt-label">
        {active && <Check size={13} />}
        {label}
      </span>
    </button>
  );
}

export function Row({ title, desc, children, className }: { title: string; desc?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className ? `set-row ${className}` : 'set-row'}>
      <div className="grow">
        <div className="set-title">{title}</div>
        {desc && <div className="set-desc">{desc}</div>}
      </div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

/** Lokasi simpan laporan & cadangan. APK: bisa dipilih per jenis; web: folder unduhan peramban. */
export function SaveLocationRows() {
  const folders = usePrefs((s) => s.saveFolders);
  if (!isNativeApp())
    return (
      <Row title="Lokasi simpan" desc="Laporan dan cadangan masuk ke folder unduhan peramban. Lokasinya diatur di pengaturan peramban.">
        <span className="muted">Folder unduhan</span>
      </Row>
    );
  const rows: { kind: SaveKind; title: string }[] = [
    { kind: 'report', title: 'Lokasi simpan laporan' },
    { kind: 'backup', title: 'Lokasi simpan cadangan' },
  ];
  return (
    <>
      {rows.map(({ kind, title }) => {
        const f = folders[kind];
        return (
          <Row key={kind} title={title} desc={f ? f.label : `${defaultFolderLabel(kind)} (bawaan)`}>
            {f && (
              <Button variant="ghost" onClick={() => resetSaveFolder(kind)}>
                Bawaan
              </Button>
            )}
            <Button icon={Folder} onClick={() => void chooseSaveFolder(kind)}>
              Ubah
            </Button>
          </Row>
        );
      })}
    </>
  );
}

export function SectionHead({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="set-head">
      <div>
        <h2>{title}</h2>
        <p>{desc}</p>
      </div>
    </div>
  );
}

export function IntegrityPanel({ data }: { data: AppData }) {
  const issues = useMemo(() => checkIntegrity(data), [data]);
  const editTx = useUI((s) => s.editTx);
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.length - errors;
  const tone = errors ? 'bad' : warns ? 'warn' : 'ok';
  return (
    <div className={`integrity ${tone}`} id="integritas">
      <div className="integrity-head">
        {tone === 'ok' ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
        <span className="grow">
          <strong>Integritas buku</strong>
          <span className="integrity-sum">
            {issues.length === 0
              ? 'Semua transaksi terjurnal, debit = kredit, dan tidak ada data yatim.'
              : [errors && `${errors} masalah`, warns && `${warns} peringatan`].filter(Boolean).join(', ')}
          </span>
        </span>
        {issues.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? 'Sembunyikan' : 'Lihat rincian'}
          </Button>
        )}
      </div>
      {open && issues.length > 0 && (
        <ul className="integrity-list">
          {issues.map((i, k) => (
            <li key={k} className={i.level}>
              <span className="grow">{i.message}</span>
              {i.txId && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    const t = data.transactions.find((x) => x.id === i.txId);
                    if (t) editTx(t);
                  }}
                >
                  Perbaiki
                </button>
              )}
              {!i.txId && i.assetId && (
                <button type="button" className="link-btn" onClick={() => nav('/aset')}>
                  Lihat aset
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
