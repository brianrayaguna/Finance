import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m as motion } from 'framer-motion';
import { useTransformFrom } from '../../lib/motion';
import { clamp, showTopLayer, viewportRect } from './Popover';

export function Tooltip({
  label,
  side = 'bottom',
  delay = 450,
  disabled,
  children,
}: {
  label: ReactNode;
  side?: 'bottom' | 'top' | 'right';
  delay?: number;
  disabled?: boolean;
  children: ReactNode;
}) {
  const tf = useTransformFrom();
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(0);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const show = () => {
    if (disabled) return;
    if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = (wrap.current?.firstElementChild as HTMLElement | null) ?? wrap.current;
      if (!el || !document.contains(el) || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return;
      setAnchor(el.getBoundingClientRect());
    }, delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAnchor(null);
    setCoords(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (disabled) hide();
  }, [disabled]);

  useEffect(() => {
    if (!anchor) return;
    const ac = new AbortController();
    window.addEventListener('keydown', (e) => e.key === 'Escape' && hide(), { signal: ac.signal });
    window.addEventListener('scroll', hide, { capture: true, signal: ac.signal });
    return () => ac.abort();
  }, [anchor]);

  useLayoutEffect(() => {
    if (!anchor || !tipRef.current) return;
    const el = tipRef.current;
    showTopLayer(el);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const v = viewportRect();
    let left: number;
    let top: number;
    if (side === 'right') {
      left = anchor.right + 10;
      if (left + w > v.right && anchor.left - 10 - w >= v.left) left = anchor.left - 10 - w;
      top = anchor.top + anchor.height / 2 - h / 2;
    } else {
      left = anchor.left + anchor.width / 2 - w / 2;
      const below = anchor.bottom + 8;
      const above = anchor.top - 8 - h;
      top = side === 'top' ? (above >= v.top ? above : below) : below + h <= v.bottom || above < v.top ? below : above;
    }
    left = clamp(left, v.left, v.right - w);
    top = clamp(top, v.top, v.bottom - h);
    setCoords((c) => (c && Math.abs(c.left - left) < 0.5 && Math.abs(c.top - top) < 0.5 ? c : { left, top }));
  }, [anchor, side, label]);

  const triggerNode = isValidElement(children)
    ? cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        'aria-describedby':
          [(children.props as Record<string, unknown>)['aria-describedby'] as string | undefined, anchor ? id : undefined]
            .filter(Boolean)
            .join(' ') || undefined,
      })
    : children;

  return (
    <>
      <span
        ref={wrap}
        className="contents"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(e) => {
          if ((e.target as HTMLElement).matches(':focus-visible')) show();
        }}
        onBlur={hide}
        onMouseDown={hide}
      >
        {triggerNode}
      </span>
      {createPortal(
        <AnimatePresence>
          {anchor && (
            <motion.div
              ref={tipRef}
              id={id}
              role="tooltip"
              popover="manual"
              className="tooltip"
              style={{
                left: coords?.left ?? -9999,
                top: coords?.top ?? -9999,
                visibility: coords ? 'visible' : 'hidden',
              }}
              initial={{ opacity: 0, transform: tf('scale(0.94)', 'scale(1)') }}
              animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
            >
              <span>{label}</span>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
