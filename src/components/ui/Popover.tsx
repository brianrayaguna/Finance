import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import { Check, ChevronRight, type Glyph } from '../../lib/glyphs';
import { focusNoScroll } from '../../lib/focus';
import { useLayer } from '../../lib/layers';
import { stepIndex } from './primitives';

/** Posisi diam popover — daftar fungsi transform harus sama dengan nilai awal/keluar (lihat lib/motion.ts). */
const REST = 'translateY(0px) scale(1)';

export function showTopLayer(el: HTMLElement | null, promote = false): void {
  if (!el || typeof el.showPopover !== 'function') return;
  try {
    if (promote && el.matches(':popover-open')) el.hidePopover();
    if (!el.matches(':popover-open')) el.showPopover();
  } catch {
    /* abaikan bila belum terhubung atau belum didukung */
  }
}

export function hideTopLayer(el: HTMLElement | null): void {
  if (!el || typeof el.hidePopover !== 'function') return;
  try {
    if (el.matches(':popover-open')) el.hidePopover();
  } catch {
    /* abaikan */
  }
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

export function viewportRect(gap = 8) {
  const vv = window.visualViewport;
  const x = vv?.offsetLeft ?? 0;
  const y = vv?.offsetTop ?? 0;
  const w = vv?.width ?? window.innerWidth;
  const h = vv?.height ?? window.innerHeight;
  return { top: y + gap, bottom: y + h - gap, left: x + gap, right: x + w - gap, width: w, height: h };
}

type Pos = { top: number; left: number; origin: string; w?: number; maxH: number };

const samePos = (a: Pos | null, b: Pos) =>
  !!a &&
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.left - b.left) < 0.5 &&
  a.origin === b.origin &&
  a.w === b.w &&
  Math.abs(a.maxH - b.maxH) < 0.5;

const ParentPopoverCtx = createContext<string | null>(null);

function isDescendantPopover(target: EventTarget | null, ancestorId: string): boolean {
  let cur = target instanceof Element ? target.closest('[data-popover-id]') : null;
  while (cur) {
    const parent = cur.getAttribute('data-parent-popover');
    if (!parent) return false;
    if (parent === ancestorId) return true;
    cur = document.querySelector(`[data-popover-id="${CSS.escape(parent)}"]`);
  }
  return false;
}

export type Anchor = RefObject<HTMLElement | null> | { x: number; y: number };

function anchorRect(a: Anchor): DOMRect {
  if ('current' in a) return a.current?.getBoundingClientRect() ?? new DOMRect();
  return new DOMRect(a.x, a.y, 0, 0);
}

/** Dialog terbuka paling atas — supaya Select di dalam modal tetap bisa disentuh di mobile. */
function openDialogHost(): HTMLElement {
  const open = document.querySelectorAll<HTMLElement>('dialog[open]');
  return open[open.length - 1] ?? document.body;
}

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: Anchor;
  children: ReactNode;
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start';
  width?: number | 'anchor';
  minWidth?: number;
  className?: string;
  offset?: number;
  style?: CSSProperties;
  closeOnOutside?: boolean;
  role?: string;
  ariaLabel?: string;
  /** Pindahkan fokus ke kontrol pertama saat dibuka */
  autoFocus?: boolean;
  /** Kembalikan fokus ke pemicu saat popover ditutup */
  returnFocus?: boolean;
}

export function Popover({
  open,
  onClose,
  anchor,
  children,
  placement = 'bottom-start',
  width,
  minWidth,
  className = '',
  offset = 6,
  style,
  closeOnOutside = true,
  role = 'dialog',
  ariaLabel,
  autoFocus = false,
  returnFocus = true,
}: PopoverProps) {
  const tf = useTransformFrom();
  const ref = useRef<HTMLDivElement>(null);
  const popId = useId();
  const parentId = useContext(ParentPopoverCtx);
  const [pos, setPos] = useState<Pos | null>(null);
  // Host dialog disimpan di ref agar portal tidak mount dulu ke body lalu pindah (remount mematahkan touch di mobile).
  const hostRef = useRef<HTMLElement | null>(null);
  const openedAt = useRef(0);
  // Pemicu hanya digulir sekali per pembukaan, saat isi tidak muat di atas maupun di bawah.
  const nudged = useRef(false);
  const [, setHostTick] = useState(0);
  useLayer(open, onClose);

  if (open && typeof document !== 'undefined') {
    const next = openDialogHost();
    if (hostRef.current !== next) hostRef.current = next;
  }

  useLayoutEffect(() => {
    if (!open) return;
    openedAt.current = performance.now();
    const next = openDialogHost();
    if (hostRef.current !== next) {
      hostRef.current = next;
      setHostTick((n) => n + 1);
    }
  }, [open]);

  const place = useCallback((): void => {
    const el = ref.current;
    if (!el) return;
    showTopLayer(el);
    const r = anchorRect(anchor);
    const rawW = width === 'anchor' ? r.width : width;
    const w = rawW !== undefined && minWidth !== undefined ? Math.max(rawW, minWidth) : rawW;
    // Ukuran tata letak (offset*), bukan getBoundingClientRect: saat animasi masuk popover masih
    // diskalakan 0,96 sehingga lebarnya terukur lebih kecil dan popover di tepi kanan meluber.
    const pw = Math.max(w ?? el.offsetWidth, minWidth ?? 0);
    const v = viewportRect();
    const applyMaxH = (h: number) => {
      if (Math.abs((parseFloat(el.style.maxHeight) || 0) - h) > 0.5) el.style.maxHeight = `${h}px`;
    };

    let top = 0;
    let left = 0;
    let origin = 'top';
    let originX = placement.endsWith('end') ? 'right' : 'left';
    let maxH = 120;
    let placeBelow = true;

    if (placement === 'right-start') {
      left = r.right + offset;
      top = r.top - 6;
      originX = 'left';
      if (left + pw > v.right) {
        const altLeft = r.left - offset - pw;
        if (altLeft >= v.left) {
          left = altLeft;
          originX = 'right';
        } else {
          left = Math.min(r.left + 12, v.right - pw);
          top = r.bottom + 4;
        }
      }
      maxH = Math.max(120, v.bottom - Math.max(top, v.top));
    } else {
      const spaceBelow = Math.max(0, v.bottom - (r.bottom + offset));
      const spaceAbove = Math.max(0, r.top - offset - v.top);
      // Ambang = tinggi alami isi (mis. kalender ±360px), dibatasi 70% layar agar kalender tidak terpotong di ponsel.
      const minUseful = Math.max(160, Math.min(el.scrollHeight, v.height * 0.7));
      if (spaceBelow < minUseful && spaceAbove < minUseful && !nudged.current && 'current' in anchor && anchor.current) {
        nudged.current = true;
        anchor.current.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        if (Math.abs(anchorRect(anchor).top - r.top) > 1) {
          openedAt.current = performance.now();
          return place();
        }
      }
      placeBelow = placement.startsWith('top')
        ? spaceAbove < minUseful && spaceBelow > spaceAbove
        : !(spaceBelow < minUseful && spaceAbove > spaceBelow);
      maxH = Math.max(120, placeBelow ? spaceBelow : spaceAbove);
      origin = placeBelow ? 'top' : 'bottom';
      left = placement.endsWith('end') ? r.right - pw : r.left;
    }

    applyMaxH(maxH);
    if (placeBelow || placement === 'right-start') {
      if (placement !== 'right-start') top = r.bottom + offset;
      top = clamp(top, v.top, v.bottom - Math.min(el.offsetHeight, maxH));
      maxH = Math.max(120, Math.min(maxH, v.bottom - top));
      applyMaxH(maxH);
    } else {
      const anchorTop = r.top - offset;
      top = clamp(anchorTop - el.offsetHeight, v.top, anchorTop - 120);
      maxH = Math.max(120, Math.min(maxH, anchorTop - top));
      applyMaxH(maxH);
      top = Math.max(v.top, anchorTop - el.offsetHeight);
    }
    left = clamp(left, v.left, v.right - pw);
    const next: Pos = { top, left, origin: `${origin} ${originX}`, w, maxH };
    setPos((p) => (samePos(p, next) ? p : next));
  }, [anchor, placement, width, minWidth, offset]);

  useLayoutEffect(() => {
    if (!open) {
      nudged.current = false;
      setPos(null);
      if (ref.current) ref.current.style.maxHeight = '';
      return;
    }
    place();
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    let t = 0;
    if (autoFocus) {
      t = requestAnimationFrame(() =>
        focusNoScroll(
          ref.current?.querySelector<HTMLElement>('button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
        ),
      );
    }
    return () => {
      if (t) cancelAnimationFrame(t);
      // Lepas dari top-layer segera agar exit Framer tidak meninggalkan ghost yang mencuri tap.
      const el = ref.current;
      hideTopLayer(el);
      if (!returnFocus) return;
      const a = document.activeElement;
      if ('current' in anchor && anchor.current?.isConnected && (!a || a === document.body || el?.contains(a))) {
        focusNoScroll(anchor.current);
      }
    };
  }, [open, autoFocus, returnFocus, anchor]);

  useEffect(() => {
    if (!open) return;
    const justOpened = () => performance.now() - openedAt.current < 320;
    const isInside = (t: EventTarget | null) =>
      t instanceof Node &&
      (!!ref.current?.contains(t) ||
        ('current' in anchor && !!anchor.current?.contains(t)) ||
        isDescendantPopover(t, popId));
    // Scroll di luar → tutup (jangan mengejar trigger). Scroll di dalam panel atau anak → biarkan.
    const onScroll = (e: Event) => {
      if (justOpened()) return;
      const t = e.target;
      if (t instanceof Node && (ref.current?.contains(t) || isDescendantPopover(t, popId))) return;
      onClose();
    };
    const TAP_SLOP_SQ = 100;
    let down: { x: number; y: number; id: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = isInside(e.target) ? null : { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onUp = (e: PointerEvent) => {
      const start = down && down.id === e.pointerId ? down : null;
      down = null;
      if (!start || justOpened() || isInside(e.target)) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (dx * dx + dy * dy <= TAP_SLOP_SQ) onClose();
    };
    const ac = new AbortController();
    const sig = { signal: ac.signal };
    const cap = { capture: true, signal: ac.signal };
    const vv = window.visualViewport;
    window.addEventListener('resize', place, sig);
    window.addEventListener('scroll', onScroll, cap);
    vv?.addEventListener('resize', place, sig);
    vv?.addEventListener('scroll', place, sig);
    if (closeOnOutside) {
      document.addEventListener('pointerdown', onDown, cap);
      document.addEventListener('pointerup', onUp, cap);
      document.addEventListener('pointercancel', onUp, cap);
    }
    const ro = ref.current ? new ResizeObserver(() => place()) : null;
    if (ro && ref.current) ro.observe(ref.current);
    return () => {
      ac.abort();
      ro?.disconnect();
    };
  }, [open, place, anchor, onClose, closeOnOutside, popId]);

  const host = hostRef.current;
  if (!host) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          popover="manual"
          data-popover-id={popId}
          data-parent-popover={parentId || undefined}
          role={role}
          aria-label={ariaLabel}
          className={`popover ${className}`}
          style={{
            top: pos?.top ?? -9999,
            left: pos?.left ?? -9999,
            width: pos?.w,
            minWidth,
            maxHeight: pos?.maxH,
            transformOrigin: pos?.origin,
            visibility: pos ? 'visible' : 'hidden',
            // dialog[open] memakai display:grid + place-items; jangan ikut ter-center.
            justifySelf: 'start',
            alignSelf: 'start',
            ...style,
          }}
          initial={{ opacity: 0, transform: tf('translateY(-4px) scale(0.96)', REST) }}
          animate={{ opacity: 1, transform: REST, transition: { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 } }}
          exit={{ opacity: 0, transform: tf('translateY(0px) scale(0.98)', REST), pointerEvents: 'none', transition: { duration: 0.12 } }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <ParentPopoverCtx.Provider value={popId}>{children}</ParentPopoverCtx.Provider>
        </motion.div>
      )}
    </AnimatePresence>,
    host,
  );
}

/* ───────── Menu ───────── */

export interface MenuItem {
  label?: string;
  icon?: Glyph;
  kbd?: string;
  /** Teks redup rata kanan, mis. nomor versi */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  separator?: boolean;
  heading?: string;
  /** Baris keterangan redup (bukan huruf kapital), mis. nama buku di kepala menu profil */
  note?: string;
  checked?: boolean;
  /** Anak menu yang terbuka ke samping (hover, → atau Enter) */
  submenu?: MenuItem[];
}

const isAction = (it: MenuItem) => !it.separator && !it.heading && !it.note && !it.disabled;

export function MenuList({
  items,
  onClose,
  onBack,
  popClassName,
  ariaLabel,
}: {
  items: MenuItem[];
  onClose: () => void;
  onBack?: () => void;
  /** Kelas popover yang diteruskan ke anak menu agar gayanya sama dengan induknya */
  popClassName?: string;
  ariaLabel?: string;
}) {
  const actionable = items.map((it, i) => ({ it, i })).filter((x) => isAction(x.it));
  const menuId = useId();
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const subAnchor = useRef<HTMLElement | null>(null);
  const hoverTimer = useRef(0);
  useEffect(() => {
    focusNoScroll(ref.current);
    return () => window.clearTimeout(hoverTimer.current);
  }, []);

  const openSub = (i: number) => {
    window.clearTimeout(hoverTimer.current);
    subAnchor.current = itemRefs.current[i];
    setActive(i);
    setSub(i);
  };
  const closeSub = useCallback(() => {
    setSub(null);
    requestAnimationFrame(() => focusNoScroll(ref.current));
  }, []);
  const choose = (it: MenuItem, i: number) => {
    if (it.disabled) return;
    if (it.submenu) return openSub(i);
    onClose();
    it.onSelect?.();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (sub !== null) return; // anak menu yang terbuka menangani tombolnya sendiri
    const step = stepIndex(e.key, actionable.findIndex((x) => x.i === active), actionable.length);
    if (step !== null) {
      e.preventDefault();
      setActive(actionable[step].i);
    } else if (e.key === 'ArrowRight' && items[active]?.submenu) {
      e.preventDefault();
      openSub(active);
    } else if (e.key === 'ArrowLeft' && onBack) {
      e.preventDefault();
      onBack();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const it = items[active];
      if (it && isAction(it)) choose(it, active);
    } else if (e.key === 'Tab') {
      onClose();
    }
  };

  const itemId = (i: number) => `${menuId}-opt-${i}`;

  return (
    <div
      className="menu outline-none"
      role="menu"
      aria-label={ariaLabel}
      aria-activedescendant={active >= 0 ? itemId(active) : undefined}
      tabIndex={-1}
      ref={ref}
      onKeyDown={onKey}
    >
      {items.map((it, i) =>
        it.separator ? (
          <hr key={i} className="menu-sep" />
        ) : it.note ? (
          <div key={i} className="menu-note truncate">
            {it.note}
          </div>
        ) : it.heading ? (
          <div key={i} className="menu-label">
            {it.heading}
          </div>
        ) : (
          <button
            key={i}
            id={itemId(i)}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            type="button"
            role={it.checked !== undefined ? 'menuitemradio' : 'menuitem'}
            aria-checked={it.checked !== undefined ? it.checked : undefined}
            aria-haspopup={it.submenu ? 'menu' : undefined}
            aria-expanded={it.submenu ? sub === i : undefined}
            disabled={it.disabled}
            className={`menu-item${it.danger ? ' danger' : ''}${active === i ? ' active' : ''}`}
            style={it.disabled ? { opacity: 0.4 } : undefined}
            onMouseEnter={() => {
              setActive(i);
              window.clearTimeout(hoverTimer.current);
              if (it.submenu) hoverTimer.current = window.setTimeout(() => openSub(i), 110);
              else if (sub !== null) setSub(null);
            }}
            onMouseLeave={() => {
              window.clearTimeout(hoverTimer.current);
              if (sub === null) setActive(-1);
            }}
            onClick={() => choose(it, i)}
          >
            {it.icon && <it.icon />}
            <span className="grow">{it.label}</span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
            {it.kbd && <span className="kbd">{it.kbd}</span>}
            {it.checked && <Check className="menu-check" aria-hidden />}
            {it.submenu && <ChevronRight className="menu-sub-chev" aria-hidden />}
          </button>
        ),
      )}
      {sub !== null && items[sub]?.submenu && (
        <Popover open onClose={closeSub} anchor={subAnchor} placement="right-start" offset={6} minWidth={200} role="none" returnFocus={false} className={popClassName}>
          <MenuList
            items={items[sub].submenu!}
            onClose={() => {
              setSub(null);
              onClose();
            }}
            onBack={closeSub}
            popClassName={popClassName}
            ariaLabel={items[sub].label}
          />
        </Popover>
      )}
    </div>
  );
}

export function Menu({
  trigger,
  items,
  placement = 'bottom-end',
  minWidth = 210,
  className,
  ariaLabel,
}: {
  trigger: (props: { ref: RefObject<HTMLButtonElement | null>; onClick: (e: React.MouseEvent) => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  items: MenuItem[];
  placement?: PopoverProps['placement'];
  minWidth?: number;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      {trigger({
        ref,
        onClick: (e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        },
        'aria-expanded': open,
        'aria-haspopup': 'menu' as const,
      })}
      <Popover open={open} onClose={close} anchor={ref} placement={placement} minWidth={minWidth} role="none" className={className}>
        <MenuList items={items} onClose={close} popClassName={className} ariaLabel={ariaLabel} />
      </Popover>
    </>
  );
}

/** Menu konteks (klik kanan) */
export function useContextMenu() {
  const [state, setState] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const close = useCallback(() => setState(null), []);
  const open = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setState({ x: e.clientX, y: e.clientY, items });
  }, []);
  const anchor = useMemo(() => (state ? { x: state.x, y: state.y } : { x: 0, y: 0 }), [state]);
  const node = (
    <Popover open={!!state} onClose={close} anchor={anchor} offset={2} minWidth={210} role="none">
      {state && <MenuList items={state.items} onClose={close} />}
    </Popover>
  );
  return { open, close, node };
}
