import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row, SettingsGroup, SwitchRow } from './SettingsParts';
import { Eye, EyeOff, GripVertical, RotateCcw, Star } from '../../lib/glyphs';
import { usePointerReorder } from '../../hooks/usePointerReorder';
import { LANDING_OPTIONS, usePrefs } from '../../store/ui';
import {
  APP_MODULES,
  DEFAULT_TAB_BAR,
  NAV,
  SIMPLE_HIDDEN,
  TAB_BAR_CANDIDATES,
  TAB_SHORT_LABEL,
  defaultNavPrefs,
  disabledRoutes,
  navLabel,
  orderedItems,
  type AppModule,
  type TabBarRoute,
} from '../../app/nav';
import { modKey } from '../../lib/layers';
import { Tooltip } from '../ui/Tooltip';
import { Button, Switch } from '../ui/primitives';
import { Select } from '../ui/Select';

export function NavSettings({ isPhone }: { isPhone: boolean }) {
  const navigate = useNavigate();
  const prefs = usePrefs();
  const disabled = disabledRoutes(prefs.nav.disabledModules ?? []);
  const options = LANDING_OPTIONS.filter(
    (to) => !disabled.has(to) && !(prefs.mode === 'simple' && SIMPLE_HIDDEN.includes(to)),
  ).map((to) => ({ value: to, label: navLabel(to, prefs.mode) }));

  return (
    <div id="set-navigasi">
      <SettingsGroup title="Ruang kerja" desc="Pilih halaman pertama dan susun tampilan dasbor.">
        <Row title="Halaman pembuka">
          <div className="set-select">
            <Select
              value={prefs.landing}
              onChange={(landing) => prefs.set({ landing })}
              options={options}
              ariaLabel="Halaman pembuka"
            />
          </div>
        </Row>
        <SwitchRow title="Bilah sisi ringkas" desc={isPhone ? 'Tampilkan hanya ikon navigasi.' : `Tampilkan hanya ikon navigasi. Pintasan ${modKey('B')}.`} checked={prefs.sidebarCollapsed} onChange={(sidebarCollapsed) => prefs.set({ sidebarCollapsed })} />
        <Row title="Susunan dasbor">
          <Button onClick={() => navigate('/?sesuaikan=1')}>
            Sesuaikan
          </Button>
        </Row>
      </SettingsGroup>
      <MenuSettings />
    </div>
  );
}

function MenuSettings() {
  const nav = usePrefs((s) => s.nav);
  const mode = usePrefs((s) => s.mode);
  const setNav = usePrefs((s) => s.setNav);
  const landing = usePrefs((s) => s.landing);
  const setPrefs = usePrefs((s) => s.set);
  const activeSecRef = useRef('');
  const hidden = new Set(nav.hidden);
  const pinned = new Set(nav.pinned);
  const modOff = disabledRoutes(nav.disabledModules ?? []);
  const tabBar = nav.tabBar?.length === 4 ? nav.tabBar : DEFAULT_TAB_BAR;
  const disabled = new Set(nav.disabledModules ?? []);

  const toggle = (key: 'hidden' | 'pinned', to: string) =>
    setNav((n) => ({ ...n, [key]: n[key].includes(to) ? n[key].filter((x) => x !== to) : [...n[key], to] }));

  const reorder = (secId: string, from: string, to: string, after: boolean) => {
    let changed = false;
    setNav((n) => {
      const sec = NAV.find((s) => s.id === secId);
      if (!sec) return n;
      const prev = orderedItems(sec, n).map((i) => i.to);
      const fromI = prev.indexOf(from);
      const toI0 = prev.indexOf(to);
      if (fromI < 0 || toI0 < 0 || from === to) return n;
      const list = [...prev];
      list.splice(fromI, 1);
      const toI = list.indexOf(to);
      if (toI < 0) return n;
      list.splice(after ? toI + 1 : toI, 0, from);
      if (list.every((x, i) => x === prev[i])) return n;
      changed = true;
      return { ...n, order: { ...n.order, [secId]: list } };
    });
    return changed;
  };

  const { dragId, start: startDrag } = usePointerReorder<string>({
    bodyClass: 'dragging-nav',
    cooldownMs: 160,
    findTarget: (els, route) => {
      const secId = activeSecRef.current;
      const hit = els.find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && !!el.dataset.navRoute && el.dataset.navSec === secId && el.dataset.navRoute !== route,
      );
      return hit?.dataset.navRoute ? { key: hit.dataset.navRoute, element: hit } : null;
    },
    isAfter: (el, _x, y) => {
      const r = el.getBoundingClientRect();
      return y > r.top + r.height / 2;
    },
    onMove: (from, to, after) => reorder(activeSecRef.current, from, to, after),
  });

  const start = (secId: string, route: string, e: React.PointerEvent<HTMLElement>) => {
    activeSecRef.current = secId;
    startDrag(route, e);
  };

  const setTab = (idx: number, to: TabBarRoute) =>
    setNav((n) => {
      const next = [...(n.tabBar?.length === 4 ? n.tabBar : DEFAULT_TAB_BAR)] as [TabBarRoute, TabBarRoute, TabBarRoute, TabBarRoute];
      next[idx] = to;
      return { ...n, tabBar: next };
    });

  const toggleModule = (id: AppModule, on: boolean) => {
    setNav((n) => {
      const cur = n.disabledModules ?? [];
      return { ...n, disabledModules: on ? cur.filter((x) => x !== id) : cur.includes(id) ? cur : [...cur, id] };
    });
    if (!on && APP_MODULES.find((m) => m.id === id)?.routes.includes(landing)) setPrefs({ landing: '/' });
  };

  const simpleHidden = mode === 'simple' ? new Set(SIMPLE_HIDDEN) : null;
  const tabOptions = TAB_BAR_CANDIDATES.filter((to) => !modOff.has(to) && !simpleHidden?.has(to)).map((to) => ({
    value: to,
    label: TAB_SHORT_LABEL[to] ?? navLabel(to, mode),
  }));

  const custom =
    nav.hidden.length > 0 ||
    nav.pinned.length > 0 ||
    Object.keys(nav.order).length > 0 ||
    (nav.disabledModules?.length ?? 0) > 0 ||
    tabBar.some((t, i) => t !== DEFAULT_TAB_BAR[i]);

  return (
    <>
      <SettingsGroup title="Tab bawah" desc="Pilih empat menu untuk bilah navigasi ponsel.">
        <div className="tabbar-edit">
          {(['Kiri 1', 'Kiri 2', 'Kanan 1', 'Kanan 2'] as const).map((slot, i) => (
            <div key={slot} className="tabbar-edit-slot">
              <span className="muted">{slot}</span>
              <Select compact value={tabBar[i]} onChange={(v) => setTab(i, v as TabBarRoute)} options={tabOptions} ariaLabel={slot} />
            </div>
          ))}
        </div>
        <div className="tabbar-preview" aria-hidden>
          {tabBar.slice(0, 2).map((t, i) => <span key={i}>{TAB_SHORT_LABEL[t] ?? t}</span>)}
          <span className="tabbar-preview-fab">+</span>
          {tabBar.slice(2, 4).map((t, i) => <span key={i}>{TAB_SHORT_LABEL[t] ?? t}</span>)}
        </div>
      </SettingsGroup>

      <SettingsGroup title="Modul" desc="Pilih fitur yang digunakan dalam buku ini.">
        {APP_MODULES.map((m) => {
          const accOnly = mode === 'simple' && m.routes.every((r) => SIMPLE_HIDDEN.includes(r));
          return (
            <div key={m.id} className={`navset-row${accOnly ? ' off' : ''}`}>
              <span className="grow navset-label">
                {m.label}
                {accOnly && <span className="navset-note">Khusus Mode Akuntan</span>}
              </span>
              <Switch checked={!disabled.has(m.id)} onChange={(on) => toggleModule(m.id, on)} label={m.label} />
            </div>
          );
        })}
      </SettingsGroup>

      <SettingsGroup title="Menu bilah sisi" desc="Seret menu untuk mengubah urutan. Gunakan bintang untuk menandai favorit.">
        <div className="navset">
          {NAV.map((sec) => {
            const items = orderedItems(sec, nav).filter((it) => !modOff.has(it.to));
            if (items.length === 0) return null;
            return (
              <div key={sec.id} className="navset-group" role="group" aria-label={sec.section}>
                <div className="label-caps">{sec.section}</div>
                {items.map((it) => {
                  const isHidden = hidden.has(it.to);
                  const bySimple = mode === 'simple' && SIMPLE_HIDDEN.includes(it.to);
                  const isPinned = pinned.has(it.to);
                  return (
                    <div
                      key={it.to}
                      data-nav-sec={sec.id}
                      data-nav-route={it.to}
                      className={`navset-row${isHidden || bySimple ? ' off' : ''}${dragId === it.to ? ' dragging' : ''}`}
                    >
                      <button
                        type="button"
                        className="navset-btn navset-grip"
                        aria-label={`Ubah urutan ${it.label} (seret atau tekan panah atas/bawah)`}
                        onPointerDown={(e) => start(sec.id, it.to, e)}
                        onKeyDown={(e) => {
                          const idx = items.findIndex((x) => x.to === it.to);
                          if (e.key === 'ArrowUp' && idx > 0) {
                            e.preventDefault();
                            reorder(sec.id, it.to, items[idx - 1].to, false);
                          } else if (e.key === 'ArrowDown' && idx < items.length - 1) {
                            e.preventDefault();
                            reorder(sec.id, it.to, items[idx + 1].to, true);
                          }
                        }}
                      >
                        <GripVertical aria-hidden />
                      </button>
                      <it.icon className="navset-ico" aria-hidden />
                      <span className="grow navset-label">
                        {it.label}
                        {bySimple && <span className="navset-note">Mode Sederhana</span>}
                      </span>
                      <Tooltip label={isPinned ? 'Lepas dari Favorit' : 'Sematkan ke Favorit'}>
                        <button
                          type="button"
                          className={`navset-btn star${isPinned ? ' on' : ''}`}
                          aria-pressed={isPinned}
                          aria-label={`Favorit: ${it.label}`}
                          onClick={() => toggle('pinned', it.to)}
                        >
                          <Star solid={isPinned} aria-hidden />
                        </button>
                      </Tooltip>
                      <Tooltip label={it.to === '/' ? 'Ringkasan selalu tampil' : isHidden ? 'Tampilkan di bilah sisi' : 'Sembunyikan dari bilah sisi'}>
                        <button
                          type="button"
                          className="navset-btn"
                          aria-pressed={!isHidden}
                          aria-label={`Tampilkan ${it.label} di bilah sisi`}
                          onClick={() => toggle('hidden', it.to)}
                          disabled={it.to === '/'}
                        >
                          {isHidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                        </button>
                      </Tooltip>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <div className="navset-foot">
            <span className="muted">Menu yang disembunyikan tetap bisa dibuka lewat pencarian ({modKey('K')}).</span>
            <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!custom} onClick={() => setNav((n) => ({ ...defaultNavPrefs(), folded: n.folded }))}>
              Kembalikan bawaan
            </Button>
          </div>
        </div>
      </SettingsGroup>
    </>
  );
}
