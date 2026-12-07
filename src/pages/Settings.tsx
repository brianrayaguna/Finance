import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { SlidePill } from '../components/ui/SlidePill';
import { isLowEndDevice } from '../lib/perf';
import { isNativeApp } from '../lib/saveFile';
import {
  Download,
  Upload,
  FlaskConical,
  RotateCcw,
  Keyboard,
  HardDrive,
  LayoutDashboard,
  Lock,
  ChevronRight,
} from '../lib/glyphs';
import { useData, updateProfile, replaceData, resetAll, getData } from '../store/data';
import { buildSampleData } from '../store/sample';
import {
  usePrefs,
  useUI,
  confirm,
  toast,
  ACCENTS,
  LANDING_OPTIONS,
  REPORT_PRESET_OPTIONS,
  type ThemeMode,
} from '../store/ui';
import { SETTINGS_SECTIONS } from '../app/settings';
import { disabledRoutes, navLabel } from '../app/nav';
import { APP_VERSION, downloadBackup, parseBackupText } from '../app/backup';
import { describePeriod } from '../components/ui/PeriodPicker';
import { DatePicker } from '../components/ui/DatePicker';
import { notify } from '../store/history';
import { MONTHS, addMonths, endOfMonth, formatDate, isoFromTs, startOfMonth, todayISO } from '../lib/format';
import { PageHeader } from '../components/layout/Page';
import { Button, Field, Switch, TextInput } from '../components/ui/primitives';
import { Select } from '../components/ui/Select';
import { Segmented } from '../components/ui/Segmented';
import { LogoMark } from '../components/brand/Logo';
import { DiagnosticsPanel } from '../components/settings/DiagnosticsPanel';
import { NavSettings } from '../components/settings/NavSettings';
import { IntegrityPanel, Row, SaveLocationRows, SectionHead, ThemeTile } from '../components/settings/SettingsParts';
import { useIsDark, useWindowClass } from '../hooks/useApp';
import { isImeComposing, modKey } from '../lib/layers';
import '../styles/pages/settings.css';

const SECTION_IDS = new Set(SETTINGS_SECTIONS.map((s) => s.id));

export default function Settings() {
  const navigate = useNavigate();
  const profile = useData((s) => s.data.profile);
  const data = useData((s) => s.data);
  const prefs = usePrefs();
  const setShortcuts = useUI((s) => s.setShortcuts);
  const isDark = useIsDark();
  const [name, setName] = useState(profile.name);
  const [entity, setEntity] = useState(profile.entityName);
  const { bagian } = useParams();
  const { hash } = useLocation();
  const isPhone = useWindowClass() === 'compact';
  const active = bagian ?? SETTINGS_SECTIONS[0].id;
  const fileRef = useRef<HTMLInputElement>(null);

  // Sinkronkan isian bila profil berubah dari luar (simpan, urungkan, pulihkan cadangan).
  useEffect(() => {
    setName(profile.name);
    setEntity(profile.entityName);
  }, [profile.name, profile.entityName]);

  const size = useMemo(() => (active === 'data' ? new Blob([JSON.stringify(data)]).size : 0), [active, data]);
  const dirty = name !== profile.name || entity !== profile.entityName;

  const saveProfile = () => {
    notify('Profil disimpan', updateProfile({ name: name.trim(), entityName: entity.trim() }));
  };

  /** Kunci periode: mengunci butuh konfirmasi yang menyebut dampaknya; membuka kunci juga dikonfirmasi. */
  const setLock = async (date: string) => {
    const cur = profile.lockDate ?? '';
    if (date === cur) return;
    if (!date) {
      const ok = await confirm({
        title: 'Buka kunci periode?',
        message: `Transaksi sampai ${formatDate(cur, 'long')} akan bisa diubah dan dihapus lagi. Laporan periode itu dapat berubah.`,
        confirmLabel: 'Buka kunci',
        tone: 'danger',
      });
      if (ok) notify('Kunci periode dibuka', updateProfile({ lockDate: undefined }, 'Buka kunci periode'));
      return;
    }
    const n = getData().transactions.filter((t) => t.date <= date).length;
    const ok = await confirm({
      title: `Kunci buku sampai ${formatDate(date, 'long')}?`,
      message: `${n.toLocaleString('id-ID')} transaksi pada atau sebelum tanggal ini tidak dapat ditambah, diubah, atau dihapus sampai kunci dibuka. Laporan periode itu tidak akan berubah lagi.`,
      confirmLabel: 'Kunci periode',
    });
    if (ok) notify(`Buku dikunci sampai ${formatDate(date, 'long')}`, updateProfile({ lockDate: date }, 'Kunci periode'));
  };

  const restore = async (file: File) => {
    try {
      const { data: restored, prefs: restoredPrefs, summary } = parseBackupText(await file.text());
      const ok = await confirm({
        title: 'Pulihkan dari cadangan?',
        message: `${summary.txCount} transaksi dan ${summary.accountCount} akun akan menggantikan data saat ini${
          summary.hasPrefs ? ', beserta tata letak dasbor, menu, dan preferensi tampilan' : ''
        }. Data dapat diurungkan.`,
        confirmLabel: 'Pulihkan',
      });
      if (!ok) return;
      notify('Data dipulihkan dari cadangan', replaceData(restored, 'Pulihkan cadangan'));
      if (summary.hasPrefs) usePrefs.getState().set(restoredPrefs);
    } catch {
      toast('Berkas cadangan tidak valid', { tone: 'danger' });
    }
  };

  const loadSample = async () => {
    const ok = await confirm({
      title: 'Muat data contoh?',
      message: 'Data saat ini akan diganti dengan delapan bulan transaksi contoh. Tindakan ini dapat diurungkan.',
      confirmLabel: 'Muat contoh',
    });
    if (ok) notify('Data contoh dimuat', replaceData(buildSampleData({ ...profile, onboarded: true }), 'Muat data contoh'));
  };

  const reset = async () => {
    const ok = await confirm({
      title: 'Atur ulang semua data?',
      message: 'Semua transaksi, akun buatan, anggaran, dan aset akan dihapus. Unduh cadangan terlebih dahulu bila perlu.',
      confirmLabel: 'Atur ulang',
      tone: 'danger',
    });
    if (ok) {
      resetAll();
      toast('Data diatur ulang');
    }
  };

  // Tautan lama (/pengaturan#data, #integritas) diarahkan ke halaman bagiannya.
  if (!bagian && hash) {
    const h = hash.slice(1);
    if (h === 'integritas') return <Navigate to="/pengaturan/data#integritas" replace />;
    if (SECTION_IDS.has(h)) return <Navigate to={`/pengaturan/${h}`} replace />;
  }
  if (bagian && !SECTION_IDS.has(bagian)) return <Navigate to="/pengaturan" replace />;

  const current = SETTINGS_SECTIONS.find((x) => x.id === active) ?? SETTINGS_SECTIONS[0];

  // Ponsel: /pengaturan berupa daftar menu, setiap bagian di halaman sendiri.
  if (isPhone && !bagian)
    return (
      <div>
        <PageHeader title="Pengaturan" subtitle="Profil buku, tampilan, menu, dan pengelolaan data" />
        <nav className="card settings-index" aria-label="Bagian pengaturan">
          {SETTINGS_SECTIONS.map((s) => (
            <Link key={s.id} to={`/pengaturan/${s.id}`} className="si-row">
              <span className="si-ico" aria-hidden>
                <s.icon />
              </span>
              <span className="si-text">
                <span className="si-label">{s.label}</span>
                <span className="si-desc">{s.desc}</span>
              </span>
              <ChevronRight className="si-chev" aria-hidden />
            </Link>
          ))}
        </nav>
      </div>
    );

  return (
    <div>
      <PageHeader title={isPhone ? current.label : 'Pengaturan'} subtitle={isPhone ? current.desc : 'Profil buku, tampilan, menu, dan pengelolaan data'} />

      <div className={isPhone ? 'settings-layout paged' : 'settings-layout'}>
        {!isPhone && (
          <nav className="settings-nav" data-pill-root aria-label="Bagian pengaturan">
            {SETTINGS_SECTIONS.map((s) => (
              <NavLink key={s.id} to={`/pengaturan/${s.id}`} replace className={`sn-item${active === s.id ? ' active' : ''}`} aria-current={active === s.id ? 'page' : undefined}>
                {active === s.id && <SlidePill group="sn-pill" className="sn-pill" />}
                <s.icon />
                {s.label}
              </NavLink>
            ))}
          </nav>
        )}

        <div className="settings-main">
          {active === 'profil' && (
          <section id="set-profil" className="card set-card">
            <SectionHead title="Profil & buku" desc="Nama tampil di bilah sisi; nama buku tampil di kop setiap laporan." />
            <div className="set-body grid-3" data-form>
              <Field label="Nama Anda">
                <TextInput value={name} onChange={setName} placeholder="Nama lengkap" data-field onKeyDown={(e) => !isImeComposing(e) && e.key === 'Enter' && dirty && saveProfile()} />
              </Field>
              <Field label="Nama buku / entitas" hint="Tampil di kop setiap laporan">
                <TextInput value={entity} onChange={setEntity} placeholder="Keuangan pribadi" data-field onKeyDown={(e) => !isImeComposing(e) && e.key === 'Enter' && dirty && saveProfile()} />
              </Field>
              <Field label="Awal tahun buku">
                <Select
                  value={String(profile.fiscalYearStartMonth)}
                  onChange={(v) => notify(`Tahun buku dimulai ${MONTHS[Number(v) - 1]}`, updateProfile({ fiscalYearStartMonth: Number(v) }, 'Ubah tahun buku'))}
                  options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
                />
              </Field>
            </div>
            {dirty && (
              <div className="set-actions">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setName(profile.name);
                    setEntity(profile.entityName);
                  }}
                >
                  Batal
                </Button>
                <Button variant="primary" onClick={saveProfile}>
                  Simpan profil
                </Button>
              </div>
            )}
            <div className="set-body set-body-flush">
              <Row
                title="Kunci periode (tutup buku)"
                desc={
                  profile.lockDate
                    ? `Transaksi, saldo awal, dan aset tetap sampai ${formatDate(profile.lockDate, 'long')} terkunci — tidak dapat ditambah, diubah, atau dihapus.`
                    : 'Setelah laporan sebuah periode final, kunci periodenya agar angka tidak berubah tanpa sengaja.'
                }
              >
                <div className="lock-ctl">
                  {profile.lockDate && <Lock className="lock-ico" aria-hidden />}
                  <div className="lock-date">
                    <DatePicker
                      ariaLabel="Tanggal kunci periode"
                      value={profile.lockDate ?? ''}
                      onChange={setLock}
                      clearable
                      compact
                      max={todayISO()}
                      placeholder="Tidak dikunci"
                      presets={[
                        { label: 'Akhir bulan lalu', date: endOfMonth(addMonths(startOfMonth(todayISO()), -1)) },
                        { label: 'Akhir tahun lalu', date: `${Number(todayISO().slice(0, 4)) - 1}-12-31` },
                      ]}
                    />
                  </div>
                </div>
              </Row>
            </div>
          </section>
          )}

          {active === 'tampilan' && (
          <section id="set-tampilan" className="card set-card">
            <SectionHead title="Tampilan & mode" desc="Tema, warna utama, tingkat detail pembukuan, dan kenyamanan membaca." />
            <div className="set-body">
              <div className="theme-tiles">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                  <ThemeTile key={m} mode={m} active={prefs.theme === m} onClick={() => prefs.set({ theme: m })} />
                ))}
              </div>
              <Row
                title="Mode aplikasi"
                desc={
                  prefs.mode === 'simple'
                    ? 'Sederhana: Jurnal Umum, Buku Besar, Neraca Saldo, dan pratinjau jurnal disembunyikan. Pembukuan tetap berpasangan dan semua laporan tersedia.'
                    : 'Akuntan: seluruh halaman pembukuan (jurnal, buku besar, neraca saldo) dan pratinjau jurnal ditampilkan.'
                }
              >
                <Segmented
                  size="sm"
                  value={prefs.mode}
                  onChange={(v) => prefs.set({ mode: v })}
                  options={[
                    { value: 'simple', label: 'Sederhana' },
                    { value: 'accountant', label: 'Akuntan' },
                  ]}
                  ariaLabel="Mode aplikasi"
                />
              </Row>
              <Row title="Warna utama" desc="Dipakai pada tombol utama, menu yang sedang aktif, dan sakelar">
                <div className="swatches" role="radiogroup" aria-label="Warna utama">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      className="swatch"
                      role="radio"
                      aria-checked={prefs.accent === a.key}
                      title={a.name}
                      aria-label={a.name}
                      style={{ '--c': isDark ? a.dark : a.color } as React.CSSProperties}
                      onClick={() => prefs.set({ accent: a.key })}
                    />
                  ))}
                </div>
              </Row>
              <Row title="Kepadatan" desc="Ukuran baris dan jarak antarelemen">
                <Segmented
                  size="sm"
                  value={prefs.density}
                  onChange={(v) => prefs.set({ density: v })}
                  options={[
                    { value: 'comfortable', label: 'Lega' },
                    { value: 'compact', label: 'Ringkas' },
                  ]}
                />
              </Row>
              <Row title="Kurangi animasi" desc="Mematikan transisi dan gerakan antarmuka">
                <Switch checked={prefs.reduceMotion} onChange={(v) => prefs.set({ reduceMotion: v })} label="Kurangi animasi" />
              </Row>
              <Row
                title="Mode hemat"
                desc={`Tanpa efek kaca dan animasi grafik agar tetap lancar di perangkat dengan memori terbatas. Otomatis: ${isLowEndDevice() ? 'aktif di perangkat ini' : 'tidak aktif di perangkat ini'}`}
              >
                <Segmented
                  size="sm"
                  value={prefs.perfMode}
                  onChange={(v) => prefs.set({ perfMode: v })}
                  options={[
                    { value: 'auto', label: 'Otomatis' },
                    { value: 'on', label: 'Aktif' },
                    { value: 'off', label: 'Mati' },
                  ]}
                />
              </Row>
              <Row title="Sembunyikan nominal" desc="Mengaburkan angka — arahkan kursor untuk melihat. Pintasan: H">
                <Switch checked={prefs.hideAmounts} onChange={(v) => prefs.set({ hideAmounts: v })} label="Sembunyikan nominal" />
              </Row>
              <Row title="Bilah sisi ringkas" desc={`Tampilkan hanya ikon navigasi. Pintasan: ${modKey('B')}`}>
                <Switch checked={prefs.sidebarCollapsed} onChange={(v) => prefs.set({ sidebarCollapsed: v })} label="Bilah sisi ringkas" />
              </Row>
              <Row title="Angka ringkas" desc="Tampilkan Rp 1,25 jt alih-alih Rp 1.250.000 pada kartu dan daftar yang sempit">
                <Switch checked={prefs.compactNumbers} onChange={(v) => prefs.set({ compactNumbers: v })} label="Angka ringkas" />
              </Row>
              <Row title="Sesuaikan dasbor" desc="Susun, ubah ukuran, atau sembunyikan panel di halaman Ringkasan">
                <Button icon={LayoutDashboard} onClick={() => navigate('/?sesuaikan=1')}>
                  Sesuaikan
                </Button>
              </Row>
            </div>
          </section>
          )}

          {active === 'preferensi' && (
          <section id="set-preferensi" className="card set-card">
            <SectionHead title="Preferensi" desc="Kalender, halaman pembuka, dan periode bawaan laporan." />
            <div className="set-body">
              <Row title="Awal pekan" desc="Dipakai di pemilih tanggal, Kalender, dan peta pengeluaran">
                <Segmented
                  size="sm"
                  value={String(prefs.weekStart) as '0' | '1'}
                  onChange={(v) => prefs.set({ weekStart: v === '0' ? 0 : 1 })}
                  options={[
                    { value: '1', label: 'Senin' },
                    { value: '0', label: 'Minggu' },
                  ]}
                  ariaLabel="Awal pekan"
                />
              </Row>
              <Row title="Halaman pembuka" desc="Halaman yang terbuka saat aplikasi dijalankan">
                <div className="set-select">
                  <Select
                    compact
                    value={prefs.landing}
                    onChange={(v) => prefs.set({ landing: v })}
                    options={LANDING_OPTIONS.filter((to) => !disabledRoutes(prefs.nav.disabledModules ?? []).has(to)).map((to) => ({
                      value: to,
                      label: navLabel(to),
                    }))}
                    ariaLabel="Halaman pembuka"
                  />
                </div>
              </Row>
              <Row title="Periode laporan bawaan" desc="Periode yang dipilih saat membuka Laporan Keuangan">
                <div className="set-select">
                  <Select
                    compact
                    value={prefs.reportPreset}
                    onChange={(v) => prefs.set({ reportPreset: v })}
                    options={REPORT_PRESET_OPTIONS.map((k) => ({ value: k, label: describePeriod({ preset: k, from: '', to: '' }) }))}
                    ariaLabel="Periode laporan bawaan"
                  />
                </div>
              </Row>
              <Row title="Pintasan keyboard" desc="Daftar tombol untuk bekerja lebih cepat dengan keyboard" className="set-row-keys">
                <Button icon={Keyboard} onClick={() => setShortcuts(true)}>
                  Lihat pintasan
                </Button>
              </Row>
            </div>
          </section>
          )}

          {active === 'navigasi' && (
          <section id="set-navigasi" className="card set-card">
            <SectionHead title="Menu & navigasi" desc="Tab bawah, modul, Favorit, dan urutan menu di bilah sisi." />
            <div className="set-body">
              <NavSettings />
            </div>
          </section>
          )}

          {active === 'data' && (
          <section id="set-data" className="card set-card">
            <SectionHead title="Data & cadangan" desc="Data tersimpan secara lokal di perangkat ini. Cadangkan secara berkala." />
            <div className="set-body">
              <div className="storage-info">
                <HardDrive size={18} />
                <span className="grow" title={`${data.accounts.length} akun, ${data.assets.length} aset`}>
                  <strong>{data.transactions.length.toLocaleString('id-ID')}</strong> transaksi, {(size / 1024).toFixed(1).replace('.', ',')} KB
                </span>
                <span className="muted">Sejak {formatDate(isoFromTs(profile.createdAt))}</span>
              </div>
              <IntegrityPanel data={data} />
              <Row title="Cadangkan data" desc="Unduh seluruh buku sebagai berkas JSON">
                <Button icon={Download} onClick={() => void downloadBackup()}>
                  Unduh cadangan
                </Button>
              </Row>
              <SaveLocationRows />
              <Row title="Pulihkan dari cadangan" desc="Muat berkas JSON hasil cadangan sebelumnya">
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) restore(f);
                    e.target.value = '';
                  }}
                />
                <Button icon={Upload} onClick={() => fileRef.current?.click()}>
                  Pilih berkas
                </Button>
              </Row>
              <Row title="Data contoh" desc="Ganti data dengan transaksi contoh untuk menjelajah fitur">
                <Button icon={FlaskConical} onClick={loadSample}>
                  Muat contoh
                </Button>
              </Row>
              <Row title="Atur ulang" desc="Hapus seluruh data dan mulai dari awal">
                <Button variant="danger-ghost" icon={RotateCcw} onClick={reset}>
                  Atur ulang data
                </Button>
              </Row>
            </div>
          </section>
          )}

          {active === 'tentang' && (
          <section id="set-tentang" className="card set-card">
            <div className="set-body set-body-about">
              <div className="about">
                <LogoMark size={46} />
                <div>
                  <div className="wordmark">Keuanganku</div>
                  <p>Versi {APP_VERSION}. Pembukuan berpasangan yang berjalan sepenuhnya di perangkat Anda.</p>
                  <p>
                    <a className="link" href="https://www.flaticon.com/uicons" target="_blank" rel="noopener noreferrer">
                      Uicons by Flaticon
                    </a>
                  </p>
                </div>
              </div>
              {isNativeApp() && <DiagnosticsPanel appVersion={APP_VERSION} />}
            </div>
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
