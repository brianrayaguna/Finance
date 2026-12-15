import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { Plus } from '../../lib/glyphs';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { usePrefs, useUI } from '../../store/ui';
import { useWindowClass } from '../../hooks/useApp';
import { useGlobalHotkeys } from '../../app/hotkeys';
import { sidebarRail } from '../../app/breakpoints';
import { navLabel, resolveTabBar } from '../../app/nav';
import { useLayer } from '../../lib/layers';

export function AppShell({ children }: { children: ReactNode }) {
  const collapsedPref = usePrefs((s) => s.sidebarCollapsed);
  const landing = usePrefs((s) => s.landing);
  const mobileNav = useUI((s) => s.mobileNav);
  const setMobileNav = useUI.getState().setMobileNav;
  const windowClass = useWindowClass();
  const drawerOpen = windowClass !== 'expanded' && mobileNav;
  const rail = sidebarRail(windowClass, collapsedPref, mobileNav);
  const { pathname, search, hash } = useLocation();
  const isSplitRoute =
    (pathname === '/transaksi' && !search.includes('tampil=kalender')) ||
    pathname === '/dompet' ||
    pathname === '/anggaran' ||
    pathname === '/hutang-piutang';
  const nav = useNavigate();
  useGlobalHotkeys();

  useEffect(() => {
    if (windowClass === 'expanded' && mobileNav) setMobileNav(false);
  }, [windowClass, mobileNav, setMobileNav]);

  const prevDrawer = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const wasOpen = prevDrawer.current;
    prevDrawer.current = drawerOpen;
    if (drawerOpen === wasOpen) return;
    if (drawerOpen) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    const opener = drawerOpen ? null : openerRef.current;
    if (!drawerOpen) openerRef.current = null;
    const raf = requestAnimationFrame(() => {
      const target = drawerOpen
        ? document.querySelector<HTMLElement>('#main-sidebar .sb-toggle')
        : opener && document.contains(opener)
          ? opener
          : document.querySelector<HTMLElement>('#main-sidebar .brand-toggle');
      target?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [drawerOpen]);

  // Halaman pembuka pilihan pengguna — hanya sekali per sesi, saat aplikasi dibuka di Ringkasan.
  useEffect(() => {
    let landed = false;
    try {
      landed = sessionStorage.getItem('neraca.landed') === '1';
      sessionStorage.setItem('neraca.landed', '1');
    } catch {
      /* sessionStorage tidak tersedia */
    }
    if (!landed && pathname === '/' && landing !== '/') nav(landing, { replace: true });
  }, []);

  useEffect(() => {
    if (!hash) return;
    const id = decodeURIComponent(hash.slice(1));
    const t = window.setTimeout(() => {
      (document.getElementById(id) ?? document.getElementById(`set-${id}`))?.scrollIntoView({
        behavior: 'smooth',
        block: id === 'integritas' ? 'center' : 'start',
      });
    }, 360);
    return () => window.clearTimeout(t);
  }, [pathname, hash]);

  useLayer(mobileNav, () => setMobileNav(false));

  const mode = usePrefs((s) => s.mode);
  useEffect(() => {
    const label = navLabel(pathname, mode);
    document.title = label === 'Keuanganku' ? 'Keuanganku' : `${label} – Keuanganku`;
  }, [pathname, mode]);

  return (
    <div className={`app${rail ? ' collapsed' : ''}${drawerOpen ? ' nav-open' : ''}`}>
      <a href="#main-content" className="skip-link">Lewati ke konten utama</a>
      <Sidebar />
      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            className="nav-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileNav(false)}
          />
        )}
      </AnimatePresence>
      <div className={`main${isSplitRoute ? ' is-split-page' : ''}`} inert={drawerOpen ? true : undefined}>
        <Topbar />
        <main id="main-content" tabIndex={-1} className="page">{children}</main>
      </div>
      <TabBar inert={drawerOpen} />
    </div>
  );
}

function TabBar({ inert }: { inert?: boolean }) {
  const nav = usePrefs((s) => s.nav);
  const mode = usePrefs((s) => s.mode);
  const tabs = resolveTabBar(nav, mode);
  const renderTab = (t: (typeof tabs)[number], i: number) => (
    <NavLink key={`t${i}-${t.to}`} to={t.to} end={t.to === '/'} className="tab">
      {({ isActive }) => (
        <>
          <span className="tab-ico" aria-hidden><t.icon solid={isActive} /></span>
          <span className="tab-label">{t.label}</span>
        </>
      )}
    </NavLink>
  );
  return (
    <nav className="tabbar no-print" aria-label="Menu bawah" inert={inert ? true : undefined}>
      {tabs.slice(0, 2).map(renderTab)}
      <button type="button" className="tab tab-add" onClick={() => useUI.getState().openTx()} aria-label="Catat transaksi">
        <span className="tab-fab" aria-hidden><Plus /></span>
      </button>
      {tabs.slice(2, 4).map((t, i) => renderTab(t, i + 2))}
    </nav>
  );
}
