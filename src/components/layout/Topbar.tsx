import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, LayoutGrid, Menu } from '../../lib/glyphs';
import { navLabel, resolveTabBar } from '../../app/nav';
import { SETTINGS_SECTIONS } from '../../app/settings';
import { useReminders } from '../../hooks/useReminders';
import { usePrefs, useUI } from '../../store/ui';
import { useScrolled } from '../../hooks/useApp';
import { NotificationsSheet } from './NotificationsSheet';
import { useTopbarConfig } from './TopbarContext';

export function Topbar() {
  const scrolled = useScrolled(8);
  const mobileNav = useUI((s) => s.mobileNav);
  const notificationsOpen = useUI((s) => s.notificationsOpen);
  const navPrefs = usePrefs((s) => s.nav);
  const { setMobileNav, setNotificationsOpen } = useUI.getState();
  const { unreadItems } = useReminders();
  const unreadCount = unreadItems.length;
  const { pathname } = useLocation();
  const nav = useNavigate();
  const cfg = useTopbarConfig();

  if (cfg.hidden) return <NotificationsSheet />;

  const isHome = pathname === '/';
  const isSettingsSub = pathname.startsWith('/pengaturan/');
  const primaryRoutes = new Set(resolveTabBar(navPrefs).map((t) => t.to));
  const isPrimaryTab = primaryRoutes.has(pathname);

  const subTitle = isSettingsSub ? SETTINGS_SECTIONS.find((x) => pathname === `/pengaturan/${x.id}`)?.label : undefined;
  const fallbackTitle = pathname === '/laporan' ? 'Arus Kas' : pathname === '/hutang-piutang' ? 'Rutin' : subTitle ?? navLabel(pathname);
  const pageTitle = cfg.title ?? fallbackTitle;

  const hasExplicitBack = !!cfg.onBack || !!cfg.backTo;
  const showAutoBack = !hasExplicitBack && (isSettingsSub || !isPrimaryTab);

  return (
    <>
      <header className={`topbar no-print${scrolled ? ' scrolled' : ''}`}>
        <div className="tb-left">
          {cfg.onBack ? (
            <button
              type="button"
              className="tb-btn"
              onClick={cfg.onBack}
              aria-label={cfg.backLabel ?? 'Kembali'}
            >
              <ArrowLeft aria-hidden />
            </button>
          ) : cfg.backTo ? (
            <Link to={cfg.backTo} className="tb-btn" aria-label={cfg.backLabel ?? 'Kembali'}>
              <ArrowLeft aria-hidden />
            </Link>
          ) : showAutoBack ? (
            <button
              type="button"
              className="tb-btn"
              onClick={() => (isSettingsSub ? nav('/pengaturan') : nav('/'))}
              aria-label={isSettingsSub ? 'Kembali ke Pengaturan' : 'Kembali ke Dasbor'}
            >
              <ArrowLeft aria-hidden />
            </button>
          ) : (
            <>
              <button
                type="button"
                className="tb-btn"
                onClick={() => setMobileNav(true)}
                aria-expanded={mobileNav}
                aria-controls="main-sidebar"
                aria-label="Buka menu navigasi"
              >
                <Menu aria-hidden />
              </button>
              <button
                type="button"
                className={`tb-btn tb-notif-btn${notificationsOpen ? ' on' : ''}`}
                onClick={() => setNotificationsOpen(true)}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : 'Notifikasi'}
              >
                <Bell aria-hidden />
                {unreadCount > 0 && <span className="tb-notif-dot" aria-hidden />}
              </button>
            </>
          )}
        </div>

        <span className="tb-title truncate">{pageTitle}</span>

        <div className="tb-right">
          {cfg.right !== undefined ? (
            cfg.right
          ) : isHome ? (
            <button
              type="button"
              className="tb-btn"
              onClick={() => nav('/?sesuaikan=1')}
              aria-label="Sesuaikan dasbor"
            >
              <LayoutGrid aria-hidden />
            </button>
          ) : null}
        </div>
      </header>
      <NotificationsSheet />
    </>
  );
}
