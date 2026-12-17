import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { APP_VERSION } from '../app/backup';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '../app/settings';
import { LogoMark } from '../components/brand/Logo';
import { PageHeader } from '../components/layout/Page';
import { DataSettings } from '../components/settings/DataSettings';
import { GeneralSettings, useProfileDraft } from '../components/settings/GeneralSettings';
import { NavSettings } from '../components/settings/NavSettings';
import { DiagnosticsPanel, Row, SettingsGroup, SegmentedRow, SwitchRow, ThemeTile } from '../components/settings/SettingsParts';
import { describePeriod } from '../components/ui/PeriodPicker';
import { Button } from '../components/ui/primitives';
import { Select } from '../components/ui/Select';
import { useWindowClass } from '../hooks/useApp';
import { ChevronRight, Store, Tag, Wand2 } from '../lib/glyphs';
import { isLowEndDevice } from '../lib/perf';
import { isNativeApp } from '../lib/saveFile';
import { REPORT_PRESET_OPTIONS, usePrefs, useUI, type ThemeMode } from '../store/ui';
import '../styles/pages/settings.css';

export default function Settings() {
  const navigate = useNavigate();
  const draft = useProfileDraft();
  const { bagian } = useParams();
  const { hash } = useLocation();
  const isPhone = useWindowClass() === 'compact';
  const current = bagian ? SETTINGS_SECTIONS.find((s) => s.id === bagian) : SETTINGS_SECTIONS[0];
  if (!current) return <Navigate to="/pengaturan" replace />;

  // Tautan lama (/pengaturan#data, #integritas) diarahkan ke halaman bagiannya.
  if (!bagian && hash) {
    const h = hash.slice(1);
    if (h === 'integritas') return <Navigate to="/pengaturan/data#integritas" replace />;
    if (SETTINGS_SECTIONS.some((s) => s.id === h)) return <Navigate to={`/pengaturan/${h}`} replace />;
  }
  // Ponsel: /pengaturan berupa daftar menu ala Monarch iOS, setiap bagian di halaman sendiri.
  if (isPhone && !bagian)
    return (
      <div className="settings-mobile-hub">
        <nav className="settings-index" aria-label="Bagian pengaturan">
          <div className="si-group">
            <h2 className="settings-group-label">Pengelolaan</h2>
            {[
              { to: '/akun', label: 'Kategori', desc: 'Atur grup anggaran Tetap, Fleksibel & urutan', icon: Tag },
              { to: '/aturan', label: 'Aturan', desc: 'Kategorisasi dan otomatisasi transaksi', icon: Wand2 },
              { to: '/merchant', label: 'Merchant', desc: 'Kelola & gabungkan nama merchant', icon: Store },
            ].map((item) => (
              <Link key={item.to} to={item.to} className="si-row">
                <span className="si-ico" aria-hidden>
                  <item.icon />
                </span>
                <span className="si-text">
                  <span className="si-label">{item.label}</span>
                  <span className="si-desc">{item.desc}</span>
                </span>
                <ChevronRight className="si-chev" aria-hidden />
              </Link>
            ))}
          </div>

          {SETTINGS_GROUPS.map((group) => (
            <div key={group.label} className="si-group">
              <h2 className="settings-group-label">{group.label}</h2>
              {group.sections.map((s) => (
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
            </div>
          ))}
        </nav>

        <footer className="si-version-foot">
          <LogoMark size={28} />
          <strong>Keuanganku</strong>
          <span>VERSI {APP_VERSION}</span>
        </footer>
      </div>
    );

  const selectSection = (id: string) => navigate(`/pengaturan/${id}`, { replace: true });

  const onNavKey = (e: React.KeyboardEvent<HTMLButtonElement>, id: string) => {
    const idx = SETTINGS_SECTIONS.findIndex((s) => s.id === id);
    if (idx < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % SETTINGS_SECTIONS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = SETTINGS_SECTIONS.length - 1;
    if (next >= 0) {
      e.preventDefault();
      const target = SETTINGS_SECTIONS[next];
      selectSection(target.id);
      requestAnimationFrame(() => {
        document.querySelector<HTMLButtonElement>(`.settings-nav [data-sec="${target.id}"]`)?.focus();
      });
    }
  };

  return (
    <div className="settings-page">
      <PageHeader title={isPhone ? current.label : 'Pengaturan'} />

      <div className={isPhone ? 'settings-layout paged' : 'settings-layout'}>
        {!isPhone && (
          <div className="settings-nav" role="tablist" aria-label="Bagian pengaturan">
            {SETTINGS_GROUPS.map((group) => (
              <div key={group.label} className="card set-nav-card">
                <div className="set-nav-head">{group.label}</div>
                <div className="set-nav-list">
                  {group.sections.map((s) => {
                    const active = current.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        data-sec={s.id}
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        className={`set-nav-item${active ? ' active' : ''}`}
                        onClick={() => selectSection(s.id)}
                        onKeyDown={(e) => onNavKey(e, s.id)}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="settings-content">
          {current.id === 'profil' && <GeneralSettings draft={draft} />}
          {current.id === 'tampilan' && <AppearanceSettings />}
          {current.id === 'preferensi' && <PreferencesSettings isPhone={isPhone} />}
          {current.id === 'navigasi' && <NavSettings isPhone={isPhone} />}
          {current.id === 'data' && <DataSettings />}
          {current.id === 'tentang' && <AboutSettings />}
        </div>
      </div>
    </div>
  );
}

function AppearanceSettings() {
  const prefs = usePrefs();
  return (
    <div id="set-tampilan">
      <SettingsGroup title="Tema" desc="Ikuti pengaturan perangkat atau pilih tampilan tetap.">
        <div className="theme-tiles">
          {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
            <ThemeTile key={m} mode={m} active={prefs.theme === m} onClick={() => prefs.set({ theme: m })} />
          ))}
        </div>
      </SettingsGroup>
      <SettingsGroup title="Kenyamanan" desc="Atur jarak antarbaris dan gerakan di layar.">
        <SegmentedRow
          title="Kepadatan"
          value={prefs.density}
          onChange={(density) => prefs.set({ density })}
          options={[
            { value: 'comfortable', label: 'Lega' },
            { value: 'compact', label: 'Ringkas' },
          ]}
        />
        <SwitchRow title="Kurangi animasi" checked={prefs.reduceMotion} onChange={(reduceMotion) => prefs.set({ reduceMotion })} />
        <SegmentedRow
          title="Mode hemat"
          desc={`Mengurangi efek visual. Mode otomatis ${isLowEndDevice() ? 'aktif' : 'nonaktif'} di perangkat ini.`}
          value={prefs.perfMode}
          onChange={(perfMode) => prefs.set({ perfMode })}
          options={[
            { value: 'auto', label: 'Otomatis' },
            { value: 'on', label: 'Aktif' },
            { value: 'off', label: 'Mati' },
          ]}
        />
      </SettingsGroup>
    </div>
  );
}

function PreferencesSettings({ isPhone }: { isPhone: boolean }) {
  const prefs = usePrefs();
  return (
    <div id="set-preferensi">
      <SettingsGroup title="Pembukuan" desc="Atur awal pekan dan periode bawaan laporan.">
        <SegmentedRow
          title="Awal pekan"
          value={String(prefs.weekStart) as '0' | '1'}
          onChange={(v) => prefs.set({ weekStart: v === '0' ? 0 : 1 })}
          options={[
            { value: '1', label: 'Senin' },
            { value: '0', label: 'Minggu' },
          ]}
        />
        <Row title="Periode laporan bawaan">
          <div className="set-select">
            <Select
              value={prefs.reportPreset}
              onChange={(reportPreset) => prefs.set({ reportPreset })}
              options={REPORT_PRESET_OPTIONS.map((k) => ({ value: k, label: describePeriod({ preset: k, from: '', to: '' }) }))}
              ariaLabel="Periode laporan bawaan"
            />
          </div>
        </Row>
      </SettingsGroup>
      <SettingsGroup title="Nominal" desc="Atur cara angka keuangan ditampilkan.">
        <SwitchRow
          title="Sembunyikan nominal"
          desc={isPhone ? 'Sembunyikan angka keuangan di layar.' : 'Sembunyikan angka keuangan di layar. Pintasan tombol H.'}
          checked={prefs.hideAmounts}
          onChange={(hideAmounts) => prefs.set({ hideAmounts })}
        />
        <SwitchRow title="Angka ringkas" desc="Contoh tampilan ringkas Rp 1,25 jt." checked={prefs.compactNumbers} onChange={(compactNumbers) => prefs.set({ compactNumbers })} />
      </SettingsGroup>
    </div>
  );
}

function AboutSettings() {
  const setShortcuts = useUI((s) => s.setShortcuts);
  const openOnboarding = useUI((s) => s.openOnboarding);
  return (
    <div id="set-tentang">
      <SettingsGroup title="Aplikasi" desc="Pembukuan berpasangan di perangkat Anda.">
        <div className="about">
          <LogoMark size={40} />
          <div>
            <div className="wordmark">Keuanganku</div>
            <p>Versi {APP_VERSION}</p>
          </div>
        </div>
      </SettingsGroup>
      <SettingsGroup title="Bantuan">
        <Row title="Pintasan keyboard" className="set-row-keys">
          <Button onClick={() => setShortcuts(true)}>
            Lihat pintasan
          </Button>
        </Row>
        <Row title="Panduan awal" desc="Atur ulang nama buku dan akun pertama Anda.">
          <Button
            onClick={() => {
              usePrefs.getState().set({ onboardingDismissed: false });
              openOnboarding();
            }}
          >
            Buka panduan awal
          </Button>
        </Row>
      </SettingsGroup>
      {isNativeApp() && (
        <SettingsGroup title="Diagnostik">
          <DiagnosticsPanel appVersion={APP_VERSION} />
        </SettingsGroup>
      )}
    </div>
  );
}
