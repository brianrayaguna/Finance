import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Folder, ShieldAlert, ShieldCheck } from '../../lib/glyphs';
import { checkIntegrity } from '../../accounting/integrity';
import type { AppData } from '../../accounting/types';
import { collectDiagnostics, formatDiagnostics, type DiagnosticEntry } from '../../lib/diagnostics';
import { chooseSaveFolder, defaultFolderLabel, isNativeApp, resetSaveFolder } from '../../lib/saveFile';
import { toast, usePrefs, useUI, type SaveKind, type ThemeMode } from '../../store/ui';
import { Button, Switch } from '../ui/primitives';
import { Segmented } from '../ui/Segmented';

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

export function SwitchRow({ title, desc, checked, onChange }: { title: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row title={title} desc={desc}>
      <Switch checked={checked} onChange={onChange} label={title} />
    </Row>
  );
}

export function SegmentedRow<T extends string>({
  title,
  desc,
  value,
  onChange,
  options,
  ariaLabel,
}: {
  title: string;
  desc?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  ariaLabel?: string;
}) {
  return (
    <Row title={title} desc={desc}>
      <Segmented size="sm" value={value} onChange={onChange} options={options} ariaLabel={ariaLabel} />
    </Row>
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

export function SectionCard({ id, title, desc, bodyClassName = '', children }: { id: string; title: string; desc: string; bodyClassName?: string; children: ReactNode }) {
  return (
    <section id={id} className="card set-card">
      <div className="set-head">
        <div>
          <h2>{title}</h2>
          <p>{desc}</p>
        </div>
      </div>
      <div className={bodyClassName ? `set-body ${bodyClassName}` : 'set-body'}>{children}</div>
    </section>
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
              {i.txId ? (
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
              ) : (
                i.assetId && (
                  <button type="button" className="link-btn" onClick={() => nav('/aset')}>
                    Lihat aset
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function copyWithSelection(text: string): boolean {
  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  Object.assign(area.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none' });
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    prevFocus?.focus({ preventScroll: true });
  }
}

/** Ringkasan runtime WebView (khusus APK) untuk membandingkan tampilan di HP dengan versi web. */
export function DiagnosticsPanel({ appVersion }: { appVersion: string }) {
  const perfMode = usePrefs((s) => s.perfMode);
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);

  useEffect(() => {
    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setEntries(collectDiagnostics({ appVersion, perfMode })));
    };
    refresh();
    const vv = window.visualViewport;
    window.addEventListener('resize', refresh);
    vv?.addEventListener('resize', refresh);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', refresh);
      vv?.removeEventListener('resize', refresh);
    };
  }, [appVersion, perfMode]);

  const copy = () => {
    const text = formatDiagnostics(entries);
    const done = (ok: boolean) =>
      ok
        ? toast('Diagnostik disalin', { tone: 'success' })
        : toast('Gagal menyalin', { tone: 'danger', detail: 'Tekan lama daftar untuk memilih teks secara manual.' });
    if (!navigator.clipboard) return done(copyWithSelection(text));
    navigator.clipboard.writeText(text).then(
      () => done(true),
      () => done(copyWithSelection(text)),
    );
  };

  return (
    <div className="kv-panel">
      <div className="kv-panel-head">
        <span className="grow">
          <strong>Diagnostik tampilan</strong>
          <span className="kv-panel-sub">Lampirkan saat melaporkan tampilan yang berbeda dari versi web.</span>
        </span>
        <Button size="sm" icon={Copy} onClick={copy}>
          Salin
        </Button>
      </div>
      <dl className="kv-list">
        {entries.map((e) => (
          <div key={e.label} className="kv-item">
            <dt>{e.label}</dt>
            <dd>{e.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
