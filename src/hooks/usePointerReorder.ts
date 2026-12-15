import { useEffect, useRef, useState } from 'react';

export interface PointerReorderOptions<K extends string> {
  bodyClass: string;
  cooldownMs: number;
  autoScroll?: boolean;
  findTarget: (elements: Element[], active: K) => { key: K; element: HTMLElement } | null;
  isAfter: (element: HTMLElement, x: number, y: number) => boolean;
  onMove: (from: K, to: K, after: boolean) => boolean;
}

/** Seret-lepas berbasis pointer di window karena elemen berpindah posisi di DOM saat urutan berubah. */
export function usePointerReorder<K extends string>(opts: PointerReorderOptions<K>) {
  const [dragId, setDragId] = useState<K | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => () => stopRef.current?.(), []);

  const start = (id: K, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stopRef.current?.();
    const { pointerId } = e;
    const { bodyClass, autoScroll } = optsRef.current;
    let x = e.clientX;
    let y = e.clientY;
    let lock = 0;
    let raf = 0;

    const hitTest = () => {
      if (performance.now() < lock) return;
      const cur = optsRef.current;
      const hit = cur.findTarget(document.elementsFromPoint(x, y), id);
      if (hit && cur.onMove(id, hit.key, cur.isAfter(hit.element, x, y))) {
        lock = performance.now() + cur.cooldownMs;
      }
    };

    const onMovePtr = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      x = ev.clientX;
      y = ev.clientY;
      hitTest();
    };

    const tick = () => {
      const edge = 84;
      const vh = window.innerHeight;
      const dy = y < edge ? -Math.ceil((edge - y) / 5) : y > vh - edge ? Math.ceil((y - (vh - edge)) / 5) : 0;
      if (dy) {
        window.scrollBy({ top: dy, behavior: 'instant' });
        hitTest();
      }
      raf = requestAnimationFrame(tick);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMovePtr);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (raf) cancelAnimationFrame(raf);
      document.body.classList.remove(bodyClass);
      stopRef.current = null;
      setDragId(null);
    };

    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) cleanup();
    };

    window.addEventListener('pointermove', onMovePtr);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    if (autoScroll) raf = requestAnimationFrame(tick);
    document.body.classList.add(bodyClass);
    stopRef.current = cleanup;
    setDragId(id);
  };

  return { dragId, start };
}
