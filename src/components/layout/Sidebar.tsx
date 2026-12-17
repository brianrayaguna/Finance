import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import {
  Bell,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  Package,
  PanelLeft,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Store,
  Sun,
  Tag,
  Target,
  TrendingUp,
  User,
  Wand2,
  X,
} from '../../lib/glyphs';
import { buildNav, BOOKKEEPING_ROUTES, resolveTabBar, type NavItem } from '../../app/nav';
import { downloadBackup } from '../../app/backup';
import { sidebarRail } from '../../app/breakpoints';
import { useScrollEdges, useWindowClass } from '../../hooks/useApp';
import { useReminders, type Reminder } from '../../hooks/useReminders';
import { useData } from '../../store/data';
import { markReminderRead, usePrefs, useUI } from '../../store/ui';
import { Menu, Popover, type MenuItem } from '../ui/Popover';
import { IconTile } from '../ui/primitives';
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

function NotificationsTrigger({
  items,
  unreadIds,
  onNavigate,
}: {
  items: Reminder[];
  unreadIds: ReadonlySet<string>;
  onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const nav = useNavigate();
  const unreadCount = unreadIds.size;

  const markAllRead = () => {
    for (const r of items) markReminderRead(r.id);
  };

  const openReminder = (r: Reminder) => {
    markReminderRead(r.id);
    setOpen(false);
    onNavigate();
    nav(r.to);
  };

  return (
    <>
      <Tooltip label={unreadCount > 0 ? `Notifikasi (${unreadCount} belum dibaca)` : 'Notifikasi'} side="bottom">
        <button
          ref={btnRef}
          type="button"
          className={`sb-icon sb-notif-btn${open ? ' on' : ''}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : 'Notifikasi'}
          onClick={() => setOpen((v) => !v)}
        >
          <Bell aria-hidden />
          {unreadCount > 0 && <span className="sb-notif-dot" aria-hidden />}
        </button>
      </Tooltip>

      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={btnRef}
        placement="bottom-start"
        minWidth={308}
        className="rem-pop"
        ariaLabel="Notifikasi"
      >
        <div className="rem-head">
          <div className="rem-head-title">
            <strong>Notifikasi</strong>
            {unreadCount > 0 && <span className="rem-count">{unreadCount}</span>}
          </div>
          {unreadCount > 0 && (
            <button type="button" className="rem-mark-all" onClick={markAllRead}>
              Tandai semua dibaca
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="rem-empty">
            <CircleCheck aria-hidden />
            <strong>Tidak ada notifikasi</strong>
            <p>Tagihan, anggaran, dan buku Anda aman.</p>
          </div>
        ) : (
          <ul className="rem-list" role="list">
            {items.map((r) => {
              const unread = unreadIds.has(r.id);
              const color = r.tone === 'neg' ? 'var(--neg)' : 'var(--warn)';
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    className={`rem-item${unread ? ' is-unread' : ''}`}
                    onClick={() => openReminder(r)}
                  >
                    <IconTile icon={r.icon} color={color} size="xs" />
                    <span className="rem-item-body">
                      <span className="rem-item-title">{r.title}</span>
                      <span className="rem-item-meta">
                        <span className="money-val">{r.detail}</span>
                        {r.when && <span className={`rem-item-when ${r.tone}`}>{r.when}</span>}
                      </span>
                    </span>
                    {unread && <span className="rem-unread-dot" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Popover>
    </>
  );
}

function ProfilePopoverTrigger({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const profile = useData((s) => s.data.profile);
  const theme = usePrefs((s) => s.theme);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const setPrefs = usePrefs.getState().set;
  const nav = useNavigate();

  const displayName = profile.name?.trim() || profile.entityName?.trim() || 'Keuangan Pribadi';
  const subLabel = profile.name?.trim() && profile.entityName?.trim() ? `${profile.entityName.trim()} · Profil` : 'Kelola profil';
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const themeLabel = theme === 'system' ? 'Sistem' : theme === 'dark' ? 'Gelap' : 'Terang';

  const go = (to: string) => {
    onNavigate();
    nav(to);
  };

  const items: MenuItem[] = [
    {
      label: displayName,
      sub: subLabel,
      icon: User,
      onSelect: () => go('/pengaturan/profil'),
    },
    { separator: true },
    {
      label: 'Tema',
      hint: themeLabel,
      icon: isDark ? Moon : Sun,
      submenu: [
        {
          label: 'Ikuti sistem',
          icon: Monitor,
          role: 'radio',
          checked: theme === 'system',
          keepOpen: true,
          onSelect: () => setPrefs({ theme: 'system' }),
        },
        {
          label: 'Terang',
          icon: Sun,
          role: 'radio',
          checked: theme === 'light',
          keepOpen: true,
          onSelect: () => setPrefs({ theme: 'light' }),
        },
        {
          label: 'Gelap',
          icon: Moon,
          role: 'radio',
          checked: theme === 'dark',
          keepOpen: true,
          onSelect: () => setPrefs({ theme: 'dark' }),
        },
      ],
    },
    {
      label: 'Sembunyikan nominal',
      icon: hideAmounts ? EyeOff : Eye,
      role: 'checkbox',
      checked: hideAmounts,
      keepOpen: true,
      onSelect: () => setPrefs({ hideAmounts: !hideAmounts }),
    },
    { separator: true },
    { label: 'Cadangkan data', icon: Download, onSelect: () => void downloadBackup() },
    { label: 'Pengaturan', icon: SettingsIcon, onSelect: () => go('/pengaturan') },
  ];

  return (
    <Menu
      placement={collapsed ? 'right-start' : 'top-start'}
      minWidth={collapsed ? 216 : 184}
      className="sb-prof-menu"
      ariaLabel={`Menu profil ${displayName}`}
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
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const { set: setPrefs, setNav } = usePrefs.getState();

  const profile = useData((s) => s.data.profile);
  const mobileNav = useUI((s) => s.mobileNav);
  const { setMobileNav, setPalette, openTx, openOnboarding } = useUI.getState();
  const windowClass = useWindowClass();
  const drawer = windowClass !== 'expanded';
  const isMobileDrawer = windowClass === 'compact';
  const collapsed = sidebarRail(windowClass, collapsedPref, mobileNav);
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { items: reminderItems, unreadItems, dueCount, budgetOver } = useReminders();
  const unreadReminderIds = useMemo(() => new Set(unreadItems.map((r) => r.id)), [unreadItems]);
  const scrollRef = useScrollEdges('y');
  const [mobileBookOpen, setMobileBookOpen] = useState(false);

  const folded = useMemo(() => new Set(navPrefs.folded), [navPrefs.folded]);
  const activeTabRoutes = useMemo(() => new Set(resolveTabBar(navPrefs).map((t) => t.to)), [navPrefs]);

  const { primaryItems, accountingItems, manageItems, mobileMoreItems, mobileBookItems } = useMemo(() => {
    const model = buildNav(navPrefs);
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
      if (BOOKKEEPING_ROUTES.includes(it.to)) accounting.push(it);
      else primary.push(it);
    }
    // Tambahkan Target di bawah Anggaran untuk desktop
    const targetItem: NavItem = { to: '/target', label: 'Target', icon: Target };
    const angIdx = primary.findIndex((x) => x.to === '/anggaran');
    if (angIdx >= 0) primary.splice(angIdx + 1, 0, targetItem);
    else primary.push(targetItem);

    const manage: NavItem[] = [
      { to: '/akun', label: 'Kategori', icon: Tag },
      { to: '/aturan', label: 'Aturan', icon: Wand2 },
      { to: '/merchant', label: 'Merchant', icon: Store },
    ];

    // Menu mobile drawer: jangan menduplikasi 5 tab bawah
    const more: NavItem[] = [
      { to: '/hutang-piutang', label: 'Rutin', icon: CalendarClock },
      { to: '/target', label: 'Target', icon: Target },
      { to: '/aset', label: 'Aset & Investasi', icon: TrendingUp },
      { to: '/persediaan', label: 'Persediaan', icon: Package },
      { to: '/transaksi?tampil=kalender', label: 'Kalender', icon: CalendarDays },
    ].filter((x) => !activeTabRoutes.has(x.to));

    const mobileBook = accounting.filter((x) => x.to !== '/aset' && x.to !== '/persediaan');
    return {
      primaryItems: primary,
      accountingItems: accounting,
      manageItems: manage,
      mobileMoreItems: more,
      mobileBookItems: mobileBook,
    };
  }, [navPrefs, activeTabRoutes]);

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
            <Link to="/" className="sb-brand-row" onClick={closeMobile} aria-label="Dasbor Keuanganku">
              <LogoMark size={26} />
              {isMobileDrawer && <span className="sb-brand-word">Keuanganku</span>}
            </Link>
            <div className="sb-top-right">
              {!isMobileDrawer && (
                <>
                  <Tooltip label="Cari" side="bottom">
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
                  <NotificationsTrigger items={reminderItems} unreadIds={unreadReminderIds} onNavigate={closeMobile} />
                </>
              )}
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
        {isMobileDrawer ? (
          <>
            <div className="sb-drawer-sec">
              <span className="sb-sec-label">Fitur Lainnya</span>
              <ul className="sb-list">
                {mobileMoreItems.map((it) => (
                  <NavRow
                    key={it.to}
                    it={it}
                    active={isActive(it.to)}
                    badge={badgeFor(it.to)}
                    collapsed={false}
                    onNavigate={closeMobile}
                  />
                ))}
                <li>
                  <button
                    type="button"
                    className="sb-nav-item sb-nav-btn"
                    onClick={() => {
                      closeMobile();
                      setPalette(true);
                    }}
                  >
                    <span className="sb-ico" aria-hidden><Search /></span>
                    <span className="sb-text">Cari transaksi &amp; menu</span>
                  </button>
                </li>
              </ul>
            </div>

            <div className="sb-drawer-sec">
              <span className="sb-sec-label">Pengelolaan</span>
              <ul className="sb-list">
                {manageItems.map((it) => (
                  <NavRow
                    key={it.to}
                    it={it}
                    active={isActive(it.to)}
                    collapsed={false}
                    onNavigate={closeMobile}
                  />
                ))}
              </ul>
            </div>

            {mobileBookItems.length > 0 && (
              <div className="sb-acct-nav">
                <section className="sb-group">
                  <button
                    type="button"
                    className="sb-group-btn"
                    onClick={() => setMobileBookOpen((v) => !v)}
                    aria-expanded={mobileBookOpen}
                    aria-controls="sb-grp-mobile-book"
                  >
                    <ChevronDown className="sb-caret" aria-hidden />
                    <span>Pembukuan</span>
                  </button>
                  <FoldBody open={mobileBookOpen} id="mobile-book">
                    <ul className="sb-list sb-sub-list">
                      {mobileBookItems.map((it) => (
                        <NavRow
                          key={it.to}
                          it={it.to === '/akun' ? { ...it, to: '/akun?tab=coa', label: 'Bagan akun lengkap' } : it}
                          active={isActive(it.to)}
                          collapsed={false}
                          onNavigate={closeMobile}
                        />
                      ))}
                    </ul>
                  </FoldBody>
                </section>
              </div>
            )}
          </>
        ) : (
          <>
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

            {!collapsed && (
              <div className="sb-acct-nav">
                <span className="sb-sec-label">Pengelolaan</span>
                <ul className="sb-list sb-sub-list">
                  {manageItems.map((it) => (
                    <NavRow
                      key={it.to}
                      it={it}
                      active={isActive(it.to)}
                      collapsed={false}
                      onNavigate={closeMobile}
                    />
                  ))}
                </ul>
              </div>
            )}

            {accountingItems.length > 0 && (
              <div className="sb-acct-nav">
                {collapsed ? (
                  <ul className="sb-list" aria-label="Pembukuan">
                    {accountingItems.map((it) => (
                      <NavRow
                        key={it.to}
                        it={it}
                        active={isActive(it.to)}
                        badge={badgeFor(it.to)}
                        collapsed
                        onNavigate={closeMobile}
                      />
                    ))}
                  </ul>
                ) : (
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
                )}
              </div>
            )}
          </>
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

        <Tooltip label="Bantuan & pintasan" side="right" disabled={!collapsed}>
          <NavLink
            to="/pengaturan/tentang"
            className={`sb-foot-row${pathname === '/pengaturan/tentang' ? ' active' : ''}`}
            onClick={closeMobile}
            aria-label={collapsed ? 'Bantuan dan pintasan' : undefined}
          >
            <span className="sb-ico" aria-hidden>
              <CircleHelp />
            </span>
            <span className="sb-text">Bantuan &amp; pintasan</span>
          </NavLink>
        </Tooltip>

        <ProfilePopoverTrigger collapsed={collapsed} onNavigate={closeMobile} />
      </div>
    </aside>
  );
}
