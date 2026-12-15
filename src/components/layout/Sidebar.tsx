import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Info,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  Plus,
  Search,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
  type Glyph,
} from '../../lib/glyphs';
import { buildNav, SIMPLE_HIDDEN, type NavItem } from '../../app/nav';
import { downloadBackup } from '../../app/backup';
import { sidebarRail } from '../../app/breakpoints';
import { walletBalances } from '../../accounting/reports';
import type { AccountSubtype } from '../../accounting/types';
import { useBooks, useScrollEdges, useToday, useWindowClass } from '../../hooks/useApp';
import { useReminders } from '../../hooks/useReminders';
import { formatMoney } from '../../lib/format';
import { useData } from '../../store/data';
import { usePrefs, useUI, type ThemeMode } from '../../store/ui';
import { Menu, type MenuItem } from '../ui/Popover';
import { SlidePill } from '../ui/SlidePill';
import { Tooltip } from '../ui/Tooltip';

const LEDGER_GROUPS: { id: string; label: string; subtypes: AccountSubtype[] }[] = [
  { id: 'bank', label: 'Rekening Bank', subtypes: ['bank'] },
  { id: 'ewallet', label: 'Dompet Digital', subtypes: ['ewallet'] },
  { id: 'investment', label: 'Investasi', subtypes: ['investment'] },
  { id: 'credit', label: 'Kartu & Kredit', subtypes: ['credit_card'] },
  { id: 'cash', label: 'Kas Tunai', subtypes: ['cash'] },
];

const THEMES: [ThemeMode, string, Glyph][] = [
  ['light', 'Terang', Sun],
  ['dark', 'Gelap', Moon],
  ['system', 'Ikuti sistem', Monitor],
];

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
          {active && <SlidePill group="sb-pill" className="sb-pill" duration={260} />}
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

function LedgerFold({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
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

function LiveLedger({
  folded,
  toggleFold,
  onNavigate,
}: {
  folded: Set<string>;
  toggleFold: (id: string) => void;
  onNavigate: () => void;
}) {
  const b = useBooks();
  const today = useToday();
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const { search, pathname } = useLocation();
  const activeId = pathname === '/transaksi' ? new URLSearchParams(search).get('akun') : null;

  const grouped = useMemo(() => {
    const active = walletBalances(b, today).filter((w) => !w.account.archived);
    return LEDGER_GROUPS.map((g) => ({
      ...g,
      items: active.filter((w) => g.subtypes.includes(w.account.subtype)),
    })).filter((g) => g.items.length > 0);
  }, [b, today]);

  const totalAccounts = grouped.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="sb-ledger" aria-label="Daftar dompet dan saldo">
      {grouped.map((g) => {
        const key = `lg-${g.id}`;
        const isFolded = folded.has(key);
        return (
          <section className="sb-group" key={g.id}>
            <button
              type="button"
              className="sb-group-btn"
              onClick={() => toggleFold(key)}
              aria-expanded={!isFolded}
              aria-controls={`sb-grp-${key}`}
            >
              <ChevronDown className="sb-caret" aria-hidden />
              <span>{g.label}</span>
            </button>
            <LedgerFold open={!isFolded} id={key}>
              <ul className="sb-ledger-list">
                {g.items.map((w) => {
                  const val = w.account.subtype === 'credit_card' ? -w.balance : w.balance;
                  const isCurrent = activeId === w.account.id;
                  return (
                    <li key={w.account.id}>
                      <Link
                        to={`/transaksi?akun=${w.account.id}`}
                        className={`sb-ledger-row${isCurrent ? ' active' : ''}`}
                        onClick={onNavigate}
                        aria-current={isCurrent ? 'page' : undefined}
                        title={hideAmounts ? w.account.name : `${w.account.name}: ${formatMoney(val)}`}
                      >
                        <span
                          className="sb-ledger-dot"
                          style={{ '--c': w.account.color } as CSSProperties}
                          aria-hidden
                        />
                        <span className="sb-ledger-name">{w.account.name}</span>
                        <span className={`sb-ledger-val money-val num${val < -0.004 ? ' neg' : ''}`}>
                          {formatMoney(val, { compact: true })}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </LedgerFold>
          </section>
        );
      })}

      {totalAccounts <= 1 && (
        <Link to="/dompet" className="sb-ledger-add" onClick={onNavigate}>
          <Plus aria-hidden />
          <span>Tambah dompet</span>
        </Link>
      )}
    </div>
  );
}

function QuickPrefsTrigger({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const profile = useData((s) => s.data.profile);
  const theme = usePrefs((s) => s.theme);
  const mode = usePrefs((s) => s.mode);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const setPrefs = usePrefs.getState().set;
  const nav = useNavigate();

  const book = profile.entityName?.trim() || 'Keuangan pribadi';
  const go = (to: string) => {
    onNavigate();
    nav(to);
  };

  const items: MenuItem[] = [
    { note: book },
    { label: 'Mode Sederhana', checked: mode === 'simple', onSelect: () => setPrefs({ mode: 'simple' }) },
    { label: 'Mode Akuntan', checked: mode === 'accountant', onSelect: () => setPrefs({ mode: 'accountant' }) },
    { separator: true },
    {
      label: 'Tema',
      icon: Palette,
      submenu: THEMES.map(([key, label, icon]) => ({
        label,
        icon,
        checked: theme === key,
        onSelect: () => setPrefs({ theme: key }),
      })),
    },
    {
      label: hideAmounts ? 'Tampilkan nominal' : 'Sembunyikan nominal',
      icon: hideAmounts ? Eye : EyeOff,
      onSelect: () => setPrefs({ hideAmounts: !hideAmounts }),
    },
    { label: 'Cadangkan data', icon: Download, onSelect: () => void downloadBackup() },
    { separator: true },
    { label: 'Tentang Keuanganku', icon: Info, onSelect: () => go('/pengaturan/tentang') },
  ];

  return (
    <Menu
      placement="top-start"
      minWidth={236}
      items={items}
      trigger={(p) => (
        <Tooltip label="Mode & tampilan" side="right" disabled={!collapsed}>
          <button type="button" className="sb-foot-row" {...p} aria-label="Mode dan tampilan">
            <span className="sb-ico" aria-hidden>
              <SlidersHorizontal />
            </span>
            <span className="sb-text">{mode === 'accountant' ? 'Mode Akuntan' : 'Mode Sederhana'}</span>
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
        <Tooltip label={toggleLabel} side={collapsed ? 'right' : 'bottom'}>
          <button
            type="button"
            className={`sb-icon sb-toggle${collapsed ? ' brand-toggle' : ''}`}
            onClick={(e) => toggleHeader(e.detail === 0)}
            aria-expanded={drawer ? mobileNav : !collapsed}
            aria-label={toggleLabel}
          >
            {drawer ? <X aria-hidden /> : <PanelLeft aria-hidden />}
          </button>
        </Tooltip>

        {!collapsed && (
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
            <Tooltip label="Catat transaksi (N)" side="bottom">
              <button
                type="button"
                className="sb-icon"
                onClick={() => {
                  closeMobile();
                  openTx();
                }}
                aria-label="Catat transaksi"
              >
                <Plus aria-hidden />
              </button>
            </Tooltip>
          </div>
        )}
      </div>

      <section className="sb-scroll" ref={scrollRef} aria-label="Menu dan daftar dompet">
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
          <>
            <div className="sb-rule" role="separator" aria-hidden="true" />
            <LiveLedger folded={folded} toggleFold={toggleFold} onNavigate={closeMobile} />

            {mode === 'accountant' && accountingItems.length > 0 && (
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
                  <LedgerFold open={!accountingFolded} id="lg-akuntansi">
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
                  </LedgerFold>
                </section>
              </div>
            )}
          </>
        )}
      </section>

      <div className="sb-foot">
        {collapsed && (
          <Tooltip label="Catat transaksi" side="right">
            <button
              type="button"
              className="sb-foot-row"
              onClick={() => openTx()}
              aria-label="Catat transaksi"
            >
              <span className="sb-ico" aria-hidden>
                <Plus />
              </span>
              <span className="sb-text">Catat</span>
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

        <QuickPrefsTrigger collapsed={collapsed} onNavigate={closeMobile} />

        <Tooltip label="Pengaturan" side="right" disabled={!collapsed}>
          <NavLink
            to="/pengaturan"
            className={`sb-foot-row${isActive('/pengaturan') ? ' active' : ''}`}
            onClick={closeMobile}
            aria-current={isActive('/pengaturan') ? 'page' : undefined}
            aria-label={collapsed ? 'Pengaturan' : undefined}
          >
            <span className="sb-ico" aria-hidden>
              <SettingsIcon solid={isActive('/pengaturan')} />
            </span>
            <span className="sb-text">Pengaturan</span>
          </NavLink>
        </Tooltip>
      </div>
    </aside>
  );
}
