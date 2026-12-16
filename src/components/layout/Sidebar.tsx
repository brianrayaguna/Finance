import { useMemo, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import {
  ChevronDown,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from '../../lib/glyphs';
import { buildNav, SIMPLE_HIDDEN, type NavItem } from '../../app/nav';
import { downloadBackup } from '../../app/backup';
import { sidebarRail } from '../../app/breakpoints';
import { useScrollEdges, useWindowClass } from '../../hooks/useApp';
import { useReminders } from '../../hooks/useReminders';
import { useData } from '../../store/data';
import { usePrefs, useUI } from '../../store/ui';
import { Menu, type MenuItem } from '../ui/Popover';
import { SlidePill } from '../ui/SlidePill';
import { Tooltip } from '../ui/Tooltip';
import { LogoMark } from '../brand/Logo';

function NavRow({
  it,
  active,
  badge,
  collapsed,
  onNavigate,
}: {
  it: NavItem;
  active: boolean;
  badge?: number;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = it.icon;
  const collapsedAria = collapsed ? (badge ? `${it.label}, ${badge} perlu perhatian` : it.label) : undefined;
  return (
    <li>
      <Tooltip label={it.label} side="right" disabled={!collapsed}>
        <NavLink
          to={it.to}
          end={it.to === '/'}
          className={`sb-nav-item${active ? ' active' : ''}`}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          aria-label={collapsedAria}
        >
          {active && <SlidePill group="sb-pill" className="sb-pill" duration={240} />}
          <span className="sb-ico" aria-hidden>
            <Icon solid={active} />
          </span>
          <span className="sb-text">{it.label}</span>
          {!!badge && (
            <>
              <span className="sb-badge" aria-label={`${badge} perlu perhatian`}>
                {badge}
              </span>
              <span className="sb-dot" aria-hidden />
            </>
          )}
        </NavLink>
      </Tooltip>
    </li>
  );
}

function FoldBody({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  const tf = useTransformFrom();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="items"
          id={`sb-grp-${id}`}
          initial={{ opacity: 0, transform: tf('translateY(-3px)', 'translateY(0px)') }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function initialsOf(name?: string) {
  const clean = name?.trim();
  if (!clean) return 'K';
  const parts = clean.split(/\s+/);
  return parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}`.toUpperCase() : clean.slice(0, 2).toUpperCase();
}

function ProfilePopoverTrigger({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const profile = useData((s) => s.data.profile);
  const theme = usePrefs((s) => s.theme);
  const mode = usePrefs((s) => s.mode);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const setPrefs = usePrefs.getState().set;
  const nav = useNavigate();

  const displayName = profile.name?.trim() || profile.entityName?.trim() || 'Keuangan Pribadi';
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  const go = (to: string) => {
    onNavigate();
    nav(to);
  };

  const items: MenuItem[] = [
    {
      label: isDark ? 'Mode terang' : 'Mode gelap',
      icon: isDark ? Sun : Moon,
      onSelect: () => setPrefs({ theme: isDark ? 'light' : 'dark' }),
    },
    {
      label: mode === 'simple' ? 'Beralih ke Mode Akuntan' : 'Beralih ke Mode Sederhana',
      icon: SlidersHorizontal,
      onSelect: () => setPrefs({ mode: mode === 'simple' ? 'accountant' : 'simple' }),
    },
    {
      label: hideAmounts ? 'Tampilkan nominal' : 'Sembunyikan nominal',
      icon: hideAmounts ? Eye : EyeOff,
      onSelect: () => setPrefs({ hideAmounts: !hideAmounts }),
    },
    { label: 'Cadangkan data', icon: Download, onSelect: () => void downloadBackup() },
    { separator: true },
    { label: 'Pengaturan', icon: SettingsIcon, onSelect: () => go('/pengaturan') },
  ];

  return (
    <Menu
      placement="top-start"
      minWidth={228}
      items={items}
      trigger={(p) => (
        <Tooltip label={displayName} side="right" disabled={!collapsed}>
          <button type="button" className="sb-profile-btn" {...p} aria-label={`Profil dan preferensi ${displayName}`}>
            <span className="sb-avatar" aria-hidden>
              {initialsOf(displayName)}
            </span>
            <span className="sb-text">{displayName}</span>
            <ChevronDown className="sb-prof-chev" aria-hidden />
          </button>
        </Tooltip>
      )}
    />
  );
}

export function Sidebar() {
  const collapsedPref = usePrefs((s) => s.sidebarCollapsed);
  const navPrefs = usePrefs((s) => s.nav);
  const mode = usePrefs((s) => s.mode);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const { set: setPrefs, setNav } = usePrefs.getState();

  const profile = useData((s) => s.data.profile);
  const mobileNav = useUI((s) => s.mobileNav);
  const { setMobileNav, setPalette, openTx, openOnboarding } = useUI.getState();
  const windowClass = useWindowClass();
  const drawer = windowClass !== 'expanded';
  const collapsed = sidebarRail(windowClass, collapsedPref, mobileNav);
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { dueCount, budgetOver } = useReminders();
  const scrollRef = useScrollEdges('y');

  const folded = useMemo(() => new Set(navPrefs.folded), [navPrefs.folded]);

  const { primaryItems, accountingItems } = useMemo(() => {
    const model = buildNav(navPrefs, mode);
    const seen = new Set<string>();
    const all: NavItem[] = [];
    for (const it of model.favorites) {
      if (!seen.has(it.to)) {
        seen.add(it.to);
        all.push(it);
      }
    }
    for (const sec of model.sections) {
      for (const it of sec.items) {
        if (!seen.has(it.to)) {
          seen.add(it.to);
          all.push(it);
        }
      }
    }
    const primary: NavItem[] = [];
    const accounting: NavItem[] = [];
    for (const it of all) {
      if (SIMPLE_HIDDEN.includes(it.to)) accounting.push(it);
      else primary.push(it);
    }
    return { primaryItems: primary, accountingItems: accounting };
  }, [navPrefs, mode]);

  const toggleHeader = (fromKeyboard: boolean) => {
    if (drawer) return setMobileNav(!mobileNav);
    const next = !collapsedPref;
    setPrefs({ sidebarCollapsed: next });
    if (fromKeyboard) {
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('#main-sidebar .sb-toggle')?.focus();
      });
    }
  };

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));
  const closeMobile = () => setMobileNav(false);
  const badgeFor = (to: string) => (to === '/hutang-piutang' ? dueCount : to === '/anggaran' ? budgetOver : 0);
  const toggleFold = (id: string) =>
    setNav((n) => ({
      ...n,
      folded: n.folded.includes(id) ? n.folded.filter((x) => x !== id) : [...n.folded, id],
    }));

  const showStartHere = !onboardingDismissed || !profile.onboarded;
  const toggleLabel = drawer ? 'Tutup menu' : collapsed ? 'Buka bilah sisi' : 'Ciutkan bilah sisi';
  const accountingFolded = folded.has('lg-akuntansi');

  return (
    <aside
      id="main-sidebar"
      className="sidebar"
      role={drawer && mobileNav ? 'dialog' : undefined}
      aria-modal={drawer && mobileNav ? true : undefined}
      aria-label="Navigasi utama"
      inert={windowClass === 'compact' && !mobileNav ? true : undefined}
    >
      <div className="sb-top">
        {collapsed && !drawer ? (
          <Tooltip label={toggleLabel} side="right">
            <button
              type="button"
              className="sb-brand-btn sb-toggle brand-toggle"
              onClick={(e) => toggleHeader(e.detail === 0)}
              aria-expanded={false}
              aria-label={toggleLabel}
            >
              <LogoMark size={26} />
            </button>
          </Tooltip>
        ) : (
          <>
            <Link to="/" className="sb-brand" onClick={closeMobile} aria-label="Dasbor Keuanganku">
              <LogoMark size={26} />
            </Link>
            <div className="sb-top-right">
              <Tooltip label="Cari (⌘K)" side="bottom">
                <button
                  type="button"
                  className="sb-icon"
                  onClick={() => {
                    closeMobile();
                    setPalette(true);
                  }}
                  aria-label="Cari transaksi, akun, atau menu"
                >
                  <Search aria-hidden />
                </button>
              </Tooltip>
              <Tooltip label="Tambah transaksi (N)" side="bottom">
                <button
                  type="button"
                  className="sb-icon"
                  onClick={() => {
                    closeMobile();
                    openTx();
                  }}
                  aria-label="Tambah transaksi"
                >
                  <Plus aria-hidden />
                </button>
              </Tooltip>
              <Tooltip label="Pengaturan" side="bottom">
                <button
                  type="button"
                  className={`sb-icon${isActive('/pengaturan') ? ' on' : ''}`}
                  onClick={() => {
                    closeMobile();
                    nav('/pengaturan');
                  }}
                  aria-label="Pengaturan"
                >
                  <SettingsIcon solid={isActive('/pengaturan')} aria-hidden />
                </button>
              </Tooltip>
              <Tooltip label={toggleLabel} side="bottom">
                <button
                  type="button"
                  className="sb-icon sb-toggle"
                  onClick={(e) => toggleHeader(e.detail === 0)}
                  aria-expanded={drawer ? mobileNav : true}
                  aria-label={toggleLabel}
                >
                  {drawer ? <X aria-hidden /> : <PanelLeft aria-hidden />}
                </button>
              </Tooltip>
            </div>
          </>
        )}
      </div>

      <section className="sb-scroll" ref={scrollRef} aria-label="Menu navigasi">
        <nav className="sb-primary-nav" data-pill-root aria-label="Utama">
          <ul className="sb-list">
            {primaryItems.map((it) => (
              <NavRow
                key={it.to}
                it={it}
                active={isActive(it.to)}
                badge={badgeFor(it.to)}
                collapsed={collapsed}
                onNavigate={closeMobile}
              />
            ))}
          </ul>
        </nav>

        {!collapsed && mode === 'accountant' && accountingItems.length > 0 && (
          <div className="sb-acct-nav">
            <section className="sb-group">
              <button
                type="button"
                className="sb-group-btn"
                onClick={() => toggleFold('lg-akuntansi')}
                aria-expanded={!accountingFolded}
                aria-controls="sb-grp-lg-akuntansi"
              >
                <ChevronDown className="sb-caret" aria-hidden />
                <span>Pembukuan</span>
              </button>
              <FoldBody open={!accountingFolded} id="lg-akuntansi">
                <ul className="sb-list sb-sub-list">
                  {accountingItems.map((it) => (
                    <NavRow
                      key={it.to}
                      it={it}
                      active={isActive(it.to)}
                      badge={badgeFor(it.to)}
                      collapsed={false}
                      onNavigate={closeMobile}
                    />
                  ))}
                </ul>
              </FoldBody>
            </section>
          </div>
        )}
      </section>

      <div className="sb-foot">
        {collapsed && (
          <Tooltip label="Tambah transaksi" side="right">
            <button
              type="button"
              className="sb-foot-row"
              onClick={() => openTx()}
              aria-label="Tambah transaksi"
            >
              <span className="sb-ico" aria-hidden>
                <Plus />
              </span>
              <span className="sb-text">Tambah</span>
            </button>
          </Tooltip>
        )}

        {showStartHere && (
          <Tooltip label="Panduan awal" side="right" disabled={!collapsed}>
            <button
              type="button"
              className="sb-foot-row is-start"
              onClick={() => {
                closeMobile();
                openOnboarding();
              }}
              aria-label={collapsed ? 'Panduan awal' : undefined}
            >
              <span className="sb-ico" aria-hidden>
                <Sparkles />
              </span>
              <span className="sb-text">Panduan awal</span>
            </button>
          </Tooltip>
        )}

        <Tooltip label="Bantuan & Pintasan" side="right" disabled={!collapsed}>
          <NavLink
            to="/pengaturan/tentang"
            className={`sb-foot-row${pathname === '/pengaturan/tentang' ? ' active' : ''}`}
            onClick={closeMobile}
            aria-label={collapsed ? 'Bantuan dan pintasan' : undefined}
          >
            <span className="sb-ico" aria-hidden>
              <CircleHelp />
            </span>
            <span className="sb-text">Bantuan &amp; Pintasan</span>
          </NavLink>
        </Tooltip>

        <ProfilePopoverTrigger collapsed={collapsed} onNavigate={closeMobile} />
      </div>
    </aside>
  );
}
