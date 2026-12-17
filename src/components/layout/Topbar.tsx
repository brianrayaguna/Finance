import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronLeft, LayoutGrid, List, Plus, Search } from '../../lib/glyphs';
import { navLabel } from '../../app/nav';
import { SETTINGS_SECTIONS } from '../../app/settings';
import { useReminders } from '../../hooks/useReminders';
import { useUI } from '../../store/ui';
import { useScrolled } from '../../hooks/useApp';
import { NotificationsSheet } from './NotificationsSheet';

export function Topbar() {
  const scrolled = useScrolled(8);
  const mobileNav = useUI((s) => s.mobileNav);
  const notificationsOpen = useUI((s) => s.notificationsOpen);
  const { setPalette, setMobileNav, setNotificationsOpen, openTx } = useUI.getState();
  const { unreadItems } = useReminders();
  const unreadCount = unreadItems.length;
  const { pathname } = useLocation();
  const nav = useNavigate();
  const isHome = pathname === '/';
  const isSettingsSub = pathname.startsWith('/pengaturan/');
  const subTitle = isSettingsSub ? SETTINGS_SECTIONS.find((x) => pathname === `/pengaturan/${x.id}`)?.label : undefined;
  const pageTitle = subTitle ?? navLabel(pathname);

  return (
    <>
      <header className={`topbar no-print${scrolled ? ' scrolled' : ''}`}>
        <div className="tb-left">
          {isSettingsSub ? (
            <Link to="/pengaturan" className="tb-btn" aria-label="Kembali ke Pengaturan">
              <ChevronLeft aria-hidden />
            </Link>
          ) : (
            <button
              type="button"
              className="tb-btn"
              onClick={() => setMobileNav(true)}
              aria-expanded={mobileNav}
              aria-controls="main-sidebar"
              aria-label="Buka menu navigasi"
            >
              <List aria-hidden />
            </button>
          )}
          {isHome ? (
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
          ) : (
            <button
              type="button"
              className="tb-btn"
              onClick={() => setPalette(true)}
              aria-label="Cari transaksi, akun, atau menu"
            >
              <Search aria-hidden />
            </button>
          )}
        </div>

        <span className="tb-title truncate">{pageTitle}</span>

        <div className="tb-right">
          {isHome ? (
            <button
              type="button"
              className="tb-btn"
              onClick={() => nav('/?sesuaikan=1')}
              aria-label="Sesuaikan dasbor"
            >
              <LayoutGrid aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              className="tb-btn"
              onClick={() => openTx()}
              aria-label="Tambah transaksi"
            >
              <Plus aria-hidden />
            </button>
          )}
        </div>
      </header>
      <NotificationsSheet />
    </>
  );
}
