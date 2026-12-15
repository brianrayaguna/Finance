import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from "react-dom";
import { X } from "../../lib/glyphs";
import { focusField, focusNoScroll, useSubmitRef } from "../../lib/focus";
import { isImeComposing, layerCount, useLayer } from "../../lib/layers";
import { currentWindowClass } from "../../app/breakpoints";
import { Button, isCoarsePointer } from "./primitives";

export function useFocusTrap(
  active: boolean,
  root: React.RefObject<HTMLElement | null>,
  initial?: string,
) {
  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement as HTMLElement | null;
    let raf = 0;
    const focusTimer = window.setTimeout(() => (raf = requestAnimationFrame(focusInitial)), isCoarsePointer() ? ENTER_MS : 0);
    function focusInitial() {
      const el = root.current;
      if (!el) return;
      const target =
        (initial && el.querySelector<HTMLElement>(initial)) ||
        el.querySelector<HTMLElement>("[data-autofocus]") ||
        el.querySelector<HTMLElement>("[data-field]") ||
        el.querySelector<HTMLElement>(
          "button:not(.close-btn), input, textarea",
        );
      focusField(target);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !root.current) return;
      const f = Array.from(
        root.current.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((x) => x.offsetParent !== null || x.getClientRects().length > 0);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        focusNoScroll(last);
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        focusNoScroll(first);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      if (prev && document.contains(prev)) {
        requestAnimationFrame(() => {
          if (layerCount() === 0 && document.contains(prev))
            focusNoScroll(prev);
        });
      }
    };
  }, [active, root, initial]);
}

export function useDialogTopLayer(open: boolean, freezeBackground = true) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  useLayoutEffect(() => {
    const d = dlg.current;
    if (!d || !open) return;
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
      window.dispatchEvent(new CustomEvent("top-layer-open"));
    }
  }, [open, present]);

  useFreezeBackground(open && freezeBackground);

  // Animasi keluar memakai CSS (.is-closing); setelah durasinya, dialog ditutup & dilepas dari DOM.
  useEffect(() => {
    if (open || !present) return;
    const t = window.setTimeout(() => {
      const d = dlg.current;
      if (d?.open) {
        if (typeof d.close === "function") d.close();
        else d.removeAttribute("open");
      }
      setPresent(false);
    }, MODAL_EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open, present]);

  return { dlg, present, closing: present && !open };
}

/**
 * Ponsel: selama dialog terbuka, halaman di belakangnya dibekukan (`data-freeze` → content-visibility: hidden
 * di layout.css). Saat keyboard muncul, Android memperkecil WebView bertahap; tanpa ini seluruh dasbor/grafik
 * dihitung ulang di tiap frame sehingga animasi dialog & keyboard patah-patah. Ukuran halaman diingat
 * (contain-intrinsic-size: auto) sehingga posisi gulir tidak berubah.
 */
let frozen = 0;
function useFreezeBackground(open: boolean) {
  useEffect(() => {
    if (!open || currentWindowClass() !== 'compact') return;
    let on = false;
    // Setelah animasi masuk: dialog sudah menutupi layar, jadi pembekuan tidak terlihat.
    const t = window.setTimeout(() => {
      on = true;
      if (frozen++ === 0) document.documentElement.dataset.freeze = '';
    }, ENTER_MS);
    return () => {
      window.clearTimeout(t);
      if (on && --frozen === 0) delete document.documentElement.dataset.freeze;
    };
  }, [open]);
}

export const MODAL_EXIT_MS = 200;
const ENTER_MS = 300;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  variant?: "modal" | "drawer";
  initialFocus?: string;
  headerExtra?: ReactNode;
  customHeader?: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Nama dialog untuk pembaca layar bila tidak ada judul yang terlihat */
  ariaLabel?: string;
  role?: "dialog" | "alertdialog";
  onSubmit?: () => void;
  submitLabel?: string;
  footerLeft?: ReactNode;
  submitDisabled?: boolean;
  freezeBackground?: boolean;
}

export function DialogSurface({
  open,
  onClose,
  dialogClassName,
  backdropClassName = 'modal-backdrop',
  panelClassName,
  panelStyle,
  role = 'dialog',
  ariaLabelledBy,
  ariaLabel,
  initialFocus,
  dismissOnBackdrop = true,
  freezeBackground = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  dialogClassName: string;
  backdropClassName?: string;
  panelClassName: string;
  panelStyle?: CSSProperties;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  ariaLabel?: string;
  initialFocus?: string;
  dismissOnBackdrop?: boolean;
  freezeBackground?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const backdropDown = useRef(false);
  const { dlg, present, closing } = useDialogTopLayer(open, freezeBackground);
  useLayer(open, onClose);
  useFocusTrap(open, ref, initialFocus);

  if (!present) return null;

  return createPortal(
    <dialog
      ref={dlg}
      className={`${dialogClassName}${closing ? ' is-closing' : ''}`}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      onCancel={(e) => {
        // Escape ditangani berlapis oleh useLayer (LIFO) agar popover di dalam dialog ditutup terlebih dahulu.
        e.preventDefault();
      }}
      onClose={() => {
        if (open) onClose();
      }}
    >
      <div
        className={backdropClassName}
        onPointerDown={(e) => {
          backdropDown.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (dismissOnBackdrop && open && backdropDown.current && e.target === e.currentTarget) onClose();
          backdropDown.current = false;
        }}
      />
      <div ref={ref} className={panelClassName} style={panelStyle}>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  size = 'md',
  variant = 'modal',
  initialFocus,
  headerExtra,
  customHeader,
  className = '',
  bodyClassName = '',
  ariaLabel,
  role = 'dialog',
  onSubmit,
  submitLabel,
  footerLeft,
  submitDisabled,
  freezeBackground = true,
}: ModalProps) {
  const titleId = useId();
  const hasHead = !!(title || icon || customHeader);
  const submitRef = useSubmitRef(() => onSubmit?.());
  const resolvedFooter =
    footer ??
    (onSubmit && submitLabel ? (
      <>
        {footerLeft}
        <span className="spacer" />
        <Button onClick={onClose}>Batal</Button>
        <Button variant="primary" disabled={submitDisabled} onClick={() => submitRef.run()}>
          {submitLabel}
        </Button>
      </>
    ) : undefined);

  return (
    <DialogSurface
      open={open}
      onClose={onClose}
      dialogClassName={`modal-dialog${variant === 'drawer' ? ' is-drawer' : ''}`}
      backdropClassName={variant === 'drawer' ? 'modal-backdrop sheet-backdrop' : 'modal-backdrop'}
      panelClassName={`modal${variant === 'drawer' ? ' modal-drawer' : ''} ${size !== 'md' ? `modal-${size}` : ''} ${className}`}
      role={role}
      ariaLabelledBy={title ? titleId : undefined}
      ariaLabel={title ? undefined : ariaLabel}
      initialFocus={initialFocus}
      dismissOnBackdrop={role !== 'alertdialog'}
      freezeBackground={freezeBackground}
    >
      {hasHead ? (
        <div className="modal-head">
          {customHeader ?? (
            <>
              {icon}
              <div className="grow">
                {title && (
                  <h2 className="modal-title" id={titleId}>
                    {title}
                  </h2>
                )}
                {subtitle && <div className="modal-sub">{subtitle}</div>}
              </div>
              {headerExtra}
            </>
          )}
          <button type="button" className="close-btn" onClick={onClose} aria-label="Tutup">
            <X />
          </button>
        </div>
      ) : (
        role !== 'alertdialog' && (
          <button type="button" className="close-btn modal-float-close" onClick={onClose} aria-label="Tutup">
            <X />
          </button>
        )
      )}
      <div
        className={`modal-body ${bodyClassName}`}
        data-form={onSubmit ? '' : undefined}
        onKeyDown={
          onSubmit
            ? (e) => {
                if (!isImeComposing(e) && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submitRef.runFrom(e.target);
                }
              }
            : undefined
        }
      >
        {children}
      </div>
      {resolvedFooter && <div className="modal-foot">{resolvedFooter}</div>}
    </DialogSurface>
  );
}

export function Sheet({
  open,
  onClose,
  children,
  width,
  ariaLabel,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  ariaLabel?: string;
}) {
  return (
    <DialogSurface
      open={open}
      onClose={onClose}
      dialogClassName="sheet-dialog"
      backdropClassName="modal-backdrop sheet-backdrop"
      panelClassName="sheet"
      panelStyle={width ? { width: `min(${width}px, calc(100vw - 20px))` } : undefined}
      ariaLabel={ariaLabel}
    >
      {children}
    </DialogSurface>
  );
}
