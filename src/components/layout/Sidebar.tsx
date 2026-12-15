import { useMemo, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import {
  PanelLeftClose, PanelLeftOpen, ChevronDown, Search, Plus, X, Eye, EyeOff,
  Settings as SettingsIcon, Palette, Download, Info, Sun, Moon, Monitor, Star,
  ArrowUpRight, ArrowDownLeft, ArrowLeftRight, Handshake, HandCoins, NotebookPen,
  type Glyph,
} from '../../lib/glyphs';
import { buildNav, type NavItem, type UiMode } from '../../app/nav';
import { downloadBackup } from '../../app/backup';
import { usePrefs, useUI, type ThemeMode, type TxModalState } from '../../store/ui';
import { useData } from '../../store/data';
import { useReminders } from '../../hooks/useReminders';
import { useBooks, useScrollEdges, useToday, useWindowClass } from '../../hooks/useApp';
import { sidebarRail } from '../../app/breakpoints';
import { walletBalances } from '../../accounting/reports';
import type { TxTemplate, TxType } from '../../accounting/types';
import { formatMoney, initials } from '../../lib/format';
import { Tooltip } from '../ui/Tooltip';
import { SlidePill } from '../ui/SlidePill';
import { Menu, type MenuItem } from '../ui/Popover';
import { LogoMark } from '../brand/Logo';
import { runTemplate } from '../tx/templates';

const RECORD_TYPES: [TxType, string, Glyph, string?][] = [
  ['expense', 'Pengeluaran', ArrowUpRight, 'N'],
  ['income', 'Pemasukan', ArrowDownLeft],
  ['transfer', 'Transfer antar akun', ArrowLeftRight],
  ['payable_new', 'Hutang baru', Handshake],
  ['receivable_new', 'Piutang baru', HandCoins],
];

function recordMenuItems(openTx: (d?: TxModalState['defaults']) => void, mode: UiMode, templates: TxTemplate[]): MenuItem[] {
  const types = mode === 'accountant' ? [...RECORD_TYPES, ['journal', 'Jurnal umum', NotebookPen] as const] : RECORD_TYPES;
  return [
    { heading: 'Catat' },
    ...types.map(([type, label, icon, kbd]) => ({ label, icon, kbd, onSelect: () => openTx({ type }) })),
    ...(templates.length
      ? [
          { separator: true },
          { heading: 'Favorit — sekali klik' },
          ...templates.slice(0, 6).map((t) => ({
            label: t.name,
            icon: Star,
            hint: t.amount ? formatMoney(t.amount, { compact: true, symbol: false }) : undefined,
            onSelect: () => runTemplate(t),
          })),
        ]
      : []),
  ];
}

function NavRow({ it, active, badge, collapsed, group, onNavigate }: {
  it: NavItem; active: boolean; badge?: number; collapsed: boolean; group?: string; onNavigate: () => void;
}) {
  const Icon = it.icon;
  const collapsedAriaLabel = collapsed ? (badge ? `${it.label}, ${badge} perlu perhatian` : it.label) : undefined;
  return (
    <li>
      <Tooltip label={<span className="tip-stack">{it.label}{group && <small>{group}</small>}</span>} side="right" disabled={!collapsed}>
        <NavLink
          to={it.to}
          end={it.to === '/'}
          className={`sb-item${active ? ' active' : ''}`}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          aria-label={collapsedAriaLabel}
        >
          {active && <SlidePill group="sb-pill" className="sb-pill" duration={300} />}
          <span className="sb-ico" aria-hidden><Icon solid={active} /></span>
          <span className="sb-text">{it.label}</span>
          {!!badge && (
            <>
              <span className="sb-badge" aria-label={`${badge} perlu perhatian`}>{badge}</span>
              <span className="sb-dot" aria-hidden />
            </>
          )}
        </NavLink>
      </Tooltip>
    </li>
  );
}

function SectionLabel({ id, label, folded, onToggle, collapsed, badge, aside, icon }: {
  id: string; label: string; folded: boolean; onToggle: () => void; collapsed: boolean; badge?: number; aside?: ReactNode; icon?: ReactNode;
}) {
  if (collapsed) return <div className="sb-label sb-sep" role="separator" aria-hidden="true" />;
  return (
    <button
      type="button"
      className="sb-label"
      onClick={onToggle}
      aria-expanded={!folded}
      aria-controls={`sb-sec-${id}`}
      title={folded ? `Tampilkan ${label}` : `Lipat ${label}`}
    >
      {icon}
      <span className="sb-label-text">{label}</span>
      <ChevronDown className="sb-chev" aria-hidden />
      <span className="grow" />
      {badge ? <span className="sb-label-badge" aria-label={`${badge} perlu perhatian`}>{badge}</span> : null}
      {aside}
    </button>
  );
}

/** Membuka/menutup memakai fade + transform (bukan animasi tinggi) agar tidak memicu reflow tiap frame. */
function Fold({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  const tf = useTransformFrom();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="items"
          id={`sb-sec-${id}`}
          className="sb-items"
          initial={{ opacity: 0, transform: tf('translateY(-4px)', 'translateY(0px)') }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
          <ul className="sb-list">{children}</ul>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function WalletList({ folded, onToggle, collapsed, onNavigate }: { folded: boolean; onToggle: () => void; collapsed: boolean; onNavigate: () => void }) {
  const b = useBooks();
  const today = useToday();
  const compact = usePrefs((s) => s.compactNumbers);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const { search, pathname } = useLocation();
  const list = useMemo(() => walletBalances(b, today).filter((w) => !w.account.archived), [b, today]);
  if (!list.length || collapsed) return null;
  const signed = (w: (typeof list)[number]) => (w.account.subtype === 'credit_card' ? -w.balance : w.balance);
  const total = list.reduce((s, w) => s + signed(w), 0);
  const shown = list.slice(0, 5);
  const activeId = pathname === '/transaksi' ? new URLSearchParams(search).get('akun') : null;
  return (
    <div className="sb-section sb-wallets">
      <SectionLabel
        id="rekening"
        label="Rekening"
        folded={folded}
        onToggle={onToggle}
        collapsed={collapsed}
        aside={<span className="sb-label-num money-val num">{formatMoney(total, { compact: true })}</span>}
      />
      <Fold open={!folded} id="rekening">
        {shown.map((w) => {
          const v = signed(w);
          const isCurrent = activeId === w.account.id;
          return (
            <li key={w.account.id}>
              <Link
                to={`/transaksi?akun=${w.account.id}`}
                className={`sb-acct${isCurrent ? ' active' : ''}`}
                onClick={onNavigate}
                aria-current={isCurrent ? 'page' : undefined}
                title={hideAmounts ? w.account.name : `${w.account.name}: ${formatMoney(v)}`}
              >
                <span className="sb-acct-dot" style={{ '--c': w.account.color } as React.CSSProperties} aria-hidden />
                <span className="sb-acct-name">{w.account.name}</span>
                <span className={`sb-acct-val money-val num${v < -0.004 ? ' neg' : ''}`}>{formatMoney(v, { compact, symbol: false })}</span>
              </Link>
            </li>
          );
        })}
        {list.length > shown.length && (
          <li>
            <Link to="/dompet" className="sb-acct sb-acct-more" onClick={onNavigate}>
              Lihat semua {list.length} rekening
            </Link>
          </li>
        )}
      </Fold>
    </div>
  );
}

const THEMES: [ThemeMode, string, Glyph][] = [
  ['light', 'Terang', Sun],
  ['dark', 'Gelap', Moon],
  ['system', 'Ikuti sistem', Monitor],
];

function ProfileMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const profile = useData((s) => s.data.profile);
  const theme = usePrefs((s) => s.theme);
  const mode = usePrefs((s) => s.mode);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const setPrefs = usePrefs.getState().set;
  const nav = useNavigate();
  const name = profile.name?.trim() || 'Pengguna';
  const book = profile.entityName?.trim() || 'Keuangan pribadi';
  const go = (to: string) => {
    onNavigate();
    nav(to);
  };

  const items: MenuItem[] = [
    { note: book },
    { label: 'Pengaturan', icon: SettingsIcon, onSelect: () => go('/pengaturan') },
    {
      label: 'Tampilan',
      icon: Palette,
      submenu: [
        ...THEMES.map(([key, label, icon]) => ({ label, icon, checked: theme === key, onSelect: () => setPrefs({ theme: key }) })),
        { separator: true },
        { label: 'Mode Sederhana', checked: mode === 'simple', onSelect: () => setPrefs({ mode: 'simple' }) },
        { label: 'Mode Akuntan', checked: mode === 'accountant', onSelect: () => setPrefs({ mode: 'accountant' }) },
        { separator: true },
        { label: 'Warna & kepadatan…', onSelect: () => go('/pengaturan/tampilan') },
      ],
    },
    { separator: true },
    { label: hideAmounts ? 'Tampilkan nominal' : 'Sembunyikan nominal', icon: hideAmounts ? Eye : EyeOff, onSelect: () => setPrefs({ hideAmounts: !hideAmounts }) },
    { label: 'Cadangkan data', icon: Download, onSelect: () => void downloadBackup() },
    { separator: true },
    { label: 'Tentang Keuanganku', icon: Info, onSelect: () => go('/pengaturan/tentang') },
  ];

  return (
    <Menu
      placement="top-start"
      minWidth={collapsed ? 248 : 240}
      className="profile-pop"
      items={items}
      trigger={(p) => (
        <Tooltip label={`${name}, ${book}`} side="right" disabled={!collapsed}>
          <button type="button" className="profile-chip" {...p} aria-label={`Profil ${name} — pengaturan & tampilan`}>
            <span className="avatar" aria-hidden>{initials(name)}</span>
            <span className="p-meta">
              <span className="p-name">{name}</span>
              <span className="p-tag">, mode {mode === 'simple' ? 'Sederhana' : 'Akuntan'}</span>
            </span>
            <ChevronDown className="p-chev" aria-hidden />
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
  const { set: setPrefs, setNav } = usePrefs.getState();
  const mobileNav = useUI((s) => s.mobileNav);
  const { setMobileNav, setPalette, openTx } = useUI.getState();
  const windowClass = useWindowClass();
  const drawer = windowClass !== 'expanded';
  const collapsed = sidebarRail(windowClass, collapsedPref, mobileNav);
  const templates = useData((s) => s.data.templates);
  const { pathname } = useLocation();
  const { dueCount, budgetOver } = useReminders();
  const navRef = useScrollEdges('y');

  const model = useMemo(() => buildNav(navPrefs, mode), [navPrefs, mode]);
  const folded = new Set(navPrefs.folded);

  const toggleHeader = (fromKeyboard: boolean) => {
    if (drawer) return setMobileNav(!mobileNav);
    const next = !collapsedPref;
    setPrefs({ sidebarCollapsed: next });
    if (fromKeyboard) {
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(next ? '#main-sidebar .brand-toggle' : '#main-sidebar .sb-toggle')?.focus();
      });
    }
  };
  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));
  const closeMobile = () => setMobileNav(false);
  const badgeFor = (to: string) => (to === '/hutang-piutang' ? dueCount : to === '/anggaran' ? budgetOver : 0);
  const toggleFold = (id: string) =>
    setNav((n) => ({ ...n, folded: n.folded.includes(id) ? n.folded.filter((x) => x !== id) : [...n.folded, id] }));

  // Kelompok pertama (Ikhtisar) tampil tanpa judul; sisanya berjudul & dapat dilipat.
  const [primary, ...rest] = model.sections;
  const primaryItems = primary?.id === 'ikhtisar' ? primary.items : [];
  const sections = [
    ...(model.favorites.length ? [{ id: 'favorit', section: 'Favorit', items: model.favorites, fav: true }] : []),
    ...(primary?.id === 'ikhtisar' ? rest : model.sections).map((s) => ({ ...s, fav: false })),
  ];
  const toggleLabel = drawer ? 'Tutup menu' : 'Ciutkan bilah sisi';

  return (
    <aside
      id="main-sidebar"
      className="sidebar"
      role={drawer && mobileNav ? 'dialog' : undefined}
      aria-modal={drawer && mobileNav ? true : undefined}
      aria-label="Panel menu"
      inert={windowClass === 'compact' && !mobileNav ? true : undefined}
    >
      <div className="sb-head">
        {collapsed ? (
          <Tooltip label="Buka bilah sisi" side="right">
            <button type="button" className="brand-toggle" onClick={(e) => toggleHeader(e.detail === 0)} aria-expanded={false} aria-label="Buka bilah sisi">
              <LogoMark size={26} className="brand-mark" />
              <PanelLeftOpen className="brand-open-ico" aria-hidden />
            </button>
          </Tooltip>
        ) : (
          <>
            <Link to="/" className="brand" onClick={closeMobile} aria-label="Keuanganku — Ringkasan">
              <LogoMark size={26} className="brand-mark" />
              <span className="brand-name">Keuanganku</span>
            </Link>
            <Tooltip label={toggleLabel} side="bottom">
              <button type="button" className="sb-icon sb-toggle" onClick={(e) => toggleHeader(e.detail === 0)} aria-expanded={drawer ? mobileNav : true} aria-label={toggleLabel}>
                {drawer ? <X aria-hidden /> : <PanelLeftClose aria-hidden />}
              </button>
            </Tooltip>
          </>
        )}
      </div>

      <div className="sb-actions">
        <Tooltip label="Cari transaksi, akun, atau menu" side="right" disabled={!collapsed}>
          <button type="button" className="sb-search" onClick={() => setPalette(true)} aria-label="Cari transaksi, akun, atau menu">
            <Search aria-hidden />
            <span className="sb-text">Cari</span>
          </button>
        </Tooltip>
        <div className="sb-new">
          <Tooltip label="Catat transaksi" side="right" disabled={!collapsed}>
            <button type="button" className="sb-item sb-primary" onClick={() => openTx()} aria-label={collapsed ? 'Catat transaksi' : undefined}>
              <span className="sb-plus" aria-hidden><Plus /></span>
              <span className="sb-text">Catat transaksi</span>
            </button>
          </Tooltip>
          {!collapsed && (
            <Menu
              placement="bottom-end"
              minWidth={236}
              items={recordMenuItems(openTx, mode, templates)}
              trigger={(p) => (
                <button type="button" className="sb-new-more" {...p} aria-label="Pilih jenis transaksi atau favorit">
                  <ChevronDown aria-hidden />
                </button>
              )}
            />
          )}
        </div>
      </div>

      <nav className="sb-nav" data-pill-root ref={navRef} aria-label="Utama">
        {primaryItems.length > 0 && (
          <div className="sb-section sb-primary-group">
            <ul className="sb-list">
              {primaryItems.map((it) => (
                <NavRow key={it.to} it={it} active={isActive(it.to)} badge={badgeFor(it.to)} collapsed={collapsed} onNavigate={closeMobile} />
              ))}
            </ul>
          </div>
        )}

        {sections.map((sec) => {
          const isFolded = !collapsed && folded.has(sec.id);
          const activeInside = sec.items.find((i) => isActive(i.to));
          const hiddenBadge = isFolded ? sec.items.filter((i) => i !== activeInside).reduce((n, i) => n + badgeFor(i.to), 0) : 0;
          return (
            <div className={`sb-section${sec.fav ? ' fav' : ''}`} key={sec.id}>
              <SectionLabel
                id={sec.id}
                label={sec.section}
                folded={isFolded}
                onToggle={() => toggleFold(sec.id)}
                collapsed={collapsed}
                badge={hiddenBadge}
                icon={sec.fav ? <Star solid className="sb-fav-ico" aria-hidden /> : undefined}
              />
              <Fold open={!isFolded} id={sec.id}>
                {sec.items.map((it) => (
                  <NavRow key={it.to} it={it} active={isActive(it.to)} badge={badgeFor(it.to)} collapsed={collapsed} group={sec.section} onNavigate={closeMobile} />
                ))}
              </Fold>
              {isFolded && activeInside && (
                <ul className="sb-list">
                  <NavRow it={activeInside} active badge={badgeFor(activeInside.to)} collapsed={collapsed} group={sec.section} onNavigate={closeMobile} />
                </ul>
              )}
            </div>
          );
        })}

        <WalletList folded={folded.has('rekening')} onToggle={() => toggleFold('rekening')} collapsed={collapsed} onNavigate={closeMobile} />
      </nav>

      <div className="sb-foot">
        <ProfileMenu collapsed={collapsed} onNavigate={closeMobile} />
      </div>
    </aside>
  );
}
