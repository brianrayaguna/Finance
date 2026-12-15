import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { APP_VERSION } from '../app/backup';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '../app/settings';
import { LogoMark } from '../components/brand/Logo';
import { PageHeader, PageTabs } from '../components/layout/Page';
import { DataSettings } from '../components/settings/DataSettings';
import { GeneralSettings, useProfileDraft } from '../components/settings/GeneralSettings';
import { NavSettings } from '../components/settings/NavSettings';
import { DiagnosticsPanel, Row, SettingsGroup, SegmentedRow, SwitchRow, ThemeTile } from '../components/settings/SettingsParts';
import { describePeriod } from '../components/ui/PeriodPicker';
import { Button } from '../components/ui/primitives';
import { Select } from '../components/ui/Select';
import { useIsDark, useWindowClass } from '../hooks/useApp';
import { ChevronRight } from '../lib/glyphs';
import { isLowEndDevice } from '../lib/perf';
import { isNativeApp } from '../lib/saveFile';
import { ACCENTS, REPORT_PRESET_OPTIONS, usePrefs, useUI, type ThemeMode } from '../store/ui';
import '../styles/pages/settings.css';

const SETTINGS_TABS = SETTINGS_SECTIONS.map(({ id, label }) => ({ value: id, label }));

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
  // Ponsel: /pengaturan berupa daftar menu, setiap bagian di halaman sendiri.
  if (isPhone && !bagian)
    return (
      <div>
        <PageHeader title="Pengaturan" />
        <nav className="settings-index" aria-label="Bagian pengaturan">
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
      </div>
    );

  return (
    <div>
      <PageHeader title={isPhone ? current.label : 'Pengaturan'} />

      <div className={isPhone ? 'settings-layout paged' : 'settings-layout'}>
        {!isPhone && (
          <div className="settings-nav">
            <PageTabs
              ariaLabel="Bagian pengaturan"
              value={current.id}
              tabs={SETTINGS_TABS}
              onChange={(id) => navigate(`/pengaturan/${id}`, { replace: true })}
            />
          </div>
        )}

        {current.id === 'profil' && <GeneralSettings draft={draft} />}
        {current.id === 'tampilan' && <AppearanceSettings />}
        {current.id === 'preferensi' && <PreferencesSettings isPhone={isPhone} />}
        {current.id === 'navigasi' && <NavSettings isPhone={isPhone} />}
        {current.id === 'data' && <DataSettings />}
        {current.id === 'tentang' && <AboutSettings />}
      </div>
    </div>
  );
}

function AppearanceSettings() {
  const prefs = usePrefs();
  const isDark = useIsDark();
  return (
    <div id="set-tampilan">
      <SettingsGroup title="Tema" desc="Ikuti pengaturan perangkat atau pilih tampilan tetap.">
        <div className="theme-tiles">
          {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
            <ThemeTile key={m} mode={m} active={prefs.theme === m} onClick={() => prefs.set({ theme: m })} />
          ))}
        </div>
        <Row title="Warna utama">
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
      <SettingsGroup title="Pembukuan" desc="Tentukan fitur yang tersedia dan periode bawaan laporan.">
        <SegmentedRow
          title="Mode aplikasi"
          desc={prefs.mode === 'simple' ? 'Fitur lanjutan disembunyikan. Semua laporan tetap tersedia.' : 'Jurnal, buku besar, persediaan, dan aset tetap ditampilkan.'}
          value={prefs.mode}
          onChange={(mode) => prefs.set({ mode })}
          options={[
            { value: 'simple', label: 'Sederhana' },
            { value: 'accountant', label: 'Akuntan' },
          ]}
        />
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
        <SwitchRow title="Sembunyikan nominal" desc={isPhone ? undefined : 'Pintasan keyboard H'} checked={prefs.hideAmounts} onChange={(hideAmounts) => prefs.set({ hideAmounts })} />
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
        <Row title="Panduan awal" desc="Buka kembali pengaturan nama buku, mode aplikasi, dan dompet pertama">
          <Button
            onClick={() => {
              usePrefs.getState().set({ onboardingDismissed: false });
              openOnboarding();
            }}
          >
            Ulangi panduan awal
          </Button>
        </Row>
      </SettingsGroup>
      <SettingsGroup title="Atribusi">
        <a className="link" href="https://www.flaticon.com/uicons" target="_blank" rel="noopener noreferrer">
          Uicons by Flaticon
        </a>
      </SettingsGroup>
      {isNativeApp() && (
        <SettingsGroup title="Diagnostik">
          <DiagnosticsPanel appVersion={APP_VERSION} />
        </SettingsGroup>
      )}
    </div>
  );
}
