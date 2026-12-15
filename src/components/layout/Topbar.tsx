import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Search, ChevronLeft } from '../../lib/glyphs';
import { ALL_NAV, navLabel } from '../../app/nav';
import { REPORTS } from '../../app/reports';
import { SETTINGS_SECTIONS } from '../../app/settings';
import { usePrefs, useUI } from '../../store/ui';
import { useData } from '../../store/data';
import { useScrolled, useToday, useWindowClass } from '../../hooks/useApp';
import { MonthSwitcher } from '../ui/MonthSwitcher';
import { Tooltip } from '../ui/Tooltip';
import { LogoMark } from '../brand/Logo';

export function Topbar() {
  const scrolled = useScrolled(8);
  const mobileNav = useUI((s) => s.mobileNav);
  const { setPalette, setMobileNav } = useUI.getState();
  const { pathname } = useLocation();
  const cur = useToday().slice(0, 7);
  const dashMonth = useUI((s) => s.dashMonth);
  const isHome = pathname === '/';

  return (
    <header className={`topbar no-print${scrolled ? ' scrolled' : ''}`}>
      <div className="tb-left">
        <button type="button" className="tb-logo" onClick={() => setMobileNav(true)} aria-expanded={mobileNav} aria-controls="main-sidebar" aria-label="Buka menu">
          <LogoMark size={26} aria-hidden />
        </button>
        <Breadcrumb />
      </div>

      <div className="tb-right">
        {isHome && (
          <span className="tb-desk-month">
            <MonthSwitcher compact value={dashMonth ?? cur} onChange={(m) => useUI.getState().setDashMonth(m === cur ? null : m)} />
          </span>
        )}
        <Tooltip label="Cari">
          <button type="button" className="tb-btn tb-search-icon" onClick={() => setPalette(true)} aria-label="Cari transaksi, akun, atau menu">
            <Search aria-hidden />
          </button>
        </Tooltip>
      </div>
    </header>
  );
}

function Breadcrumb() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const accounts = useData((s) => s.data.accounts);
  const mode = usePrefs((s) => s.mode);
  const page = navLabel(pathname, mode);
  const isReport = pathname.startsWith('/laporan');
  const isSub = useWindowClass() === 'compact' && pathname.startsWith('/pengaturan/');
  const extra = isReport
    ? (REPORTS.find((r) => r.key === params.get('r')) ?? REPORTS[0]).label
    : pathname.startsWith('/buku-besar')
      ? accounts.find((a) => a.id === params.get('akun'))?.name
      : isSub
        ? SETTINGS_SECTIONS.find((x) => pathname === `/pengaturan/${x.id}`)?.label
        : undefined;
  const pageRoot = ALL_NAV.find((n) => n.label === page)?.to ?? '/';
  const cur = useToday().slice(0, 7);
  const dashMonth = useUI((s) => s.dashMonth);
  const isHome = pathname === '/';
  const crumbClass = ['crumbs', isHome && 'crumbs-home', isReport && 'crumbs-report', isSub && 'crumbs-sub'].filter(Boolean).join(' ');

  return (
    <>
      {isHome && (
        <span className="tb-month">
          <MonthSwitcher compact value={dashMonth ?? cur} onChange={(m) => useUI.getState().setDashMonth(m === cur ? null : m)} />
        </span>
      )}
      <nav className={crumbClass} aria-label="Lokasi halaman">
        <ol>
          <li className={extra ? 'crumb-page' : 'crumb-page current'} aria-current={extra ? undefined : 'page'}>
            {extra ? (
              <Link to={pageRoot} aria-label={isSub ? `Kembali ke ${page}` : undefined}>
                {isSub && <ChevronLeft className="crumb-back" aria-hidden />}
                <span className="crumb-label">{page}</span>
              </Link>
            ) : (
              page
            )}
          </li>
          {extra && <li className="crumb-extra current" aria-current="page">{extra}</li>}
        </ol>
      </nav>
    </>
  );
}
