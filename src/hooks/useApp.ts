import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { currentWindowClass, WINDOW_MEDIA, type WindowClass } from '../app/breakpoints';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useData } from '../store/data';
import { usePrefs } from '../store/ui';
import { getBooks } from '../accounting/reports';
import { todayISO } from '../lib/format';
import { resolveLite } from '../lib/perf';

declare global {
  interface Window {
    __nativeTheme?: { setDark?: (dark: boolean) => void };
  }
}

export function useBooks() {
  const data = useData((s) => s.data);
  return useMemo(() => getBooks(data), [data]);
}

/** Tanggal hari ini yang ikut berganti saat tengah malam. */
export function useToday() {
  const [t, setT] = useState(todayISO);
  useEffect(() => {
    const id = window.setInterval(() => {
      const n = todayISO();
      setT((p) => (p === n ? p : n));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return t;
}

function onMedia(query: string, apply: (matches: boolean) => void) {
  const mq = window.matchMedia(query);
  const run = () => apply(mq.matches);
  run();
  mq.addEventListener('change', run);
  return () => mq.removeEventListener('change', run);
}

export function useThemeSync() {
  const theme = usePrefs((s) => s.theme);
  const accent = usePrefs((s) => s.accent);
  const density = usePrefs((s) => s.density);
  const reduceMotion = usePrefs((s) => s.reduceMotion);
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const perfMode = usePrefs((s) => s.perfMode);

  useEffect(() => {
    const r = document.documentElement;
    if (resolveLite(perfMode)) r.dataset.perf = 'lite';
    else delete r.dataset.perf;
  }, [perfMode]);

  useEffect(
    () =>
      onMedia('(prefers-color-scheme: dark)', (matches) => {
        const dark = theme === 'dark' || (theme === 'system' && matches);
        const root = document.documentElement;
        root.dataset.theme = dark ? 'dark' : 'light';
        root.style.colorScheme = dark ? 'dark' : 'light';
        document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#0B0C0A' : '#F5F5F7'));
        if (Capacitor.isNativePlatform()) {
          void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
          window.__nativeTheme?.setDark?.(dark);
        }
      }),
    [theme],
  );

  useEffect(() => {
    const r = document.documentElement;
    r.dataset.accent = accent;
    r.dataset.density = density;
    document.body.classList.toggle('privacy', hideAmounts);
    return onMedia('(prefers-reduced-motion: reduce)', (matches) => {
      if (reduceMotion || matches) r.dataset.motion = 'reduce';
      else delete r.dataset.motion;
    });
  }, [accent, density, reduceMotion, hideAmounts]);
}

const readDark = () => document.documentElement.dataset.theme === 'dark';
const subscribeDark = (cb: () => void) => {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => obs.disconnect();
};

export function useIsDark() {
  return useSyncExternalStore(subscribeDark, readDark, () => false);
}

function subscribeWindowClass(onChange: () => void) {
  const mqs = [window.matchMedia(WINDOW_MEDIA.compact), window.matchMedia(WINDOW_MEDIA.belowExpanded)];
  mqs.forEach((mq) => mq.addEventListener('change', onChange));
  return () => mqs.forEach((mq) => mq.removeEventListener('change', onChange));
}

export function useWindowClass(): WindowClass {
  return useSyncExternalStore(subscribeWindowClass, currentWindowClass, () => 'expanded');
}

export function useScrolled(threshold = 24) {
  const [s, setS] = useState(false);
  useEffect(() => {
    const f = () => setS(window.scrollY > threshold);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, [threshold]);
  return s;
}

/** Tandai tepi gulir (`data-top`/`data-bottom` untuk sumbu Y, `data-start`/`data-end` untuk X). */
export function useScrollEdges<T extends HTMLElement = HTMLElement>(axis: 'y' | 'x' = 'y') {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update =
      axis === 'y'
        ? () => {
            el.dataset.top = el.scrollTop > 2 ? 'fade' : '';
            el.dataset.bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2 ? 'fade' : '';
          }
        : () => {
            el.dataset.start = el.scrollLeft > 2 ? 'fade' : '';
            el.dataset.end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? 'fade' : '';
          };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    let mo: MutationObserver | undefined;
    if (axis === 'y') {
      for (const c of el.children) ro.observe(c);
      mo = new MutationObserver(update);
      mo.observe(el, { childList: true, subtree: true });
    }
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
      mo?.disconnect();
    };
  }, [axis]);
  return ref;
}
