import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  amountToDisplay,
  caretFromCount,
  evaluateAmount,
  formatAmountString,
  hasOperator,
  normalizePasted,
  sanitizeAmount,
} from '../../lib/amount';
import { formatMoney } from '../../lib/format';
import { isImeComposing } from '../../lib/layers';
import { ensureInModalViewport, focusNoScroll } from '../../lib/focus';
import { assignRef, cx, isCoarsePointer, useFieldCtx } from './primitives';

function hasInvalidExpr(s: string, allowNegative?: boolean): boolean {
  const t = s.trim();
  if (!t) return false;
  const raw = evaluateAmount(t);
  return raw === null || (!allowNegative && raw < 0);
}

interface Props {
  value: number | null;
  onChange: (v: number | null) => void;
  variant?: 'big' | 'inline';
  invalid?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
  tone?: 'pos' | 'neg';
  ariaLabel?: string;
  className?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  allowNegative?: boolean;
  /** Awalan untuk varian besar; bawaan 'Rp'. Isi '' untuk menyembunyikan awalan mata uang (mis. kuantitas). */
  prefix?: string;
  /** Akhiran opsional untuk varian besar (mis. satuan 'pcs', 'kg'). */
  suffix?: string;
}

/**
 * Input nominal: titik ribuan otomatis saat mengetik, koma desimal,
 * kalkulator (+ − × ÷), serta pintasan "k" = ribu dan "j" = juta.
 */
export const AmountInput = forwardRef<HTMLInputElement, Props>(function AmountInput(
  {
    value,
    onChange,
    variant = 'big',
    invalid,
    placeholder = '0',
    autoFocus,
    id,
    tone,
    ariaLabel,
    className = '',
    onKeyDown,
    allowNegative,
    prefix = 'Rp',
    suffix,
  },
  ref,
) {
  const field = useFieldCtx();
  const [text, setText] = useState(() => amountToDisplay(value));
  const inner = useRef<HTMLInputElement | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const lastEmitted = useRef<number | null>(value);
  const focused = useRef(false);
  const textRef = useRef(text);
  textRef.current = text;

  // sinkron bila nilai berubah dari luar atau tersisa teks tidak lengkap saat tidak fokus
  useEffect(() => {
    const expected = amountToDisplay(value);
    if (value !== lastEmitted.current) {
      setText(expected);
      lastEmitted.current = value;
    } else if (!focused.current && !hasInvalidExpr(textRef.current, allowNegative) && textRef.current !== expected) {
      setText(expected);
    }
  }, [value, allowNegative]);

  useLayoutEffect(() => {
    if (pendingCaret.current !== null && inner.current && document.activeElement === inner.current) {
      const p = pendingCaret.current;
      inner.current.setSelectionRange(p, p);
      pendingCaret.current = null;
    }
  });

  const emit = (s: string) => {
    const raw = s.trim() ? evaluateAmount(s) : null;
    const v = raw !== null && !allowNegative && raw < 0 ? null : raw;
    lastEmitted.current = v;
    onChange(v);
  };

  const apply = (raw: string, caret: number) => {
    const count = sanitizeAmount(raw.slice(0, caret)).length;
    const formatted = formatAmountString(sanitizeAmount(raw));
    setText(formatted);
    pendingCaret.current = caretFromCount(formatted, count);
    emit(formatted);
  };

  const settle = () => {
    if (!text.trim()) return;
    const raw = evaluateAmount(text);
    // Pertahankan ekspresi tak valid / negatif agar pengguna bisa melihat dan mengoreksinya alih-alih hilang diam-diam.
    if (raw === null || (!allowNegative && raw < 0)) {
      emit(text);
      return;
    }
    const d = amountToDisplay(raw);
    if (hasOperator(text) || d !== text) {
      setText(d);
      emit(d);
    }
  };

  /** Pintasan k/r (ribu) & j (juta): kalikan angka tepat sebelum kursor — "1,5j" → 1.500.000. */
  const scale = (factor: number) => {
    const el = inner.current;
    if (!el) return;
    const s = el.selectionStart ?? text.length;
    const e = el.selectionEnd ?? text.length;
    const before = text.slice(0, s);
    const m = before.match(/[\d.,]+$/);
    if (!m || !/\d/.test(m[0])) return;
    const v = Number(m[0].replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(v) || v === 0) return;
    const next = before.slice(0, before.length - m[0].length) + amountToDisplay(Math.round(v * factor * 100) / 100);
    apply(next + text.slice(e), next.length);
  };

  const paste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const norm = normalizePasted(e.clipboardData.getData('text'));
    if (norm === null) return;
    e.preventDefault();
    const el = e.currentTarget;
    const s = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, s) + norm;
    apply(next + text.slice(end), next.length);
  };

  const rawCalc = hasOperator(text) ? evaluateAmount(text) : null;
  const calc = rawCalc === null ? null : !allowNegative && rawCalc < 0 ? null : rawCalc;
  const exprInvalid = hasInvalidExpr(text, allowNegative);
  const isInvalid = !!(invalid || exprInvalid);

  const input = (
    <input
      ref={assignRef(inner, ref)}
      id={id ?? field?.id}
      aria-describedby={field?.describedBy}
      data-field
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      spellCheck={false}
      aria-label={ariaLabel ?? (field?.hasLabel ? undefined : 'Nominal')}
      aria-invalid={isInvalid || undefined}
      autoFocus={autoFocus}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => {
        focused.current = true;
        const el = e.currentTarget;
        const coarse = isCoarsePointer();
        focusNoScroll(el);
        requestAnimationFrame(() => {
          if (!coarse) el.select();
          ensureInModalViewport(el);
        });
      }}
      onChange={(e) => apply(e.target.value, e.target.selectionStart ?? e.target.value.length)}
      onBlur={() => {
        focused.current = false;
        settle();
      }}
      onPaste={paste}
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          const k = e.key.toLowerCase();
          if (k === 'k' || k === 'r') {
            e.preventDefault();
            scale(1e3);
            return;
          }
          if (k === 'j') {
            e.preventDefault();
            scale(1e6);
            return;
          }
          if (k === '=') {
            e.preventDefault();
            settle();
            return;
          }
        }
        if (e.key === 'Enter') settle();
        onKeyDown?.(e);
      }}
      className={variant === 'inline' ? 'num' : undefined}
    />
  );

  if (variant === 'inline') {
    return (
      <div className={`input amount-inline ${isInvalid ? 'invalid' : ''} ${className}`}>
        {prefix && (
          <span className="input-affix amount-inline-prefix" aria-hidden>
            {prefix}
          </span>
        )}
        {input}
        {suffix && (
          <span className="input-affix" aria-hidden>
            {suffix}
          </span>
        )}
        {calc !== null && <span className="input-affix calc-result">= {formatMoney(calc, { symbol: false })}</span>}
      </div>
    );
  }
  return (
    <div className={cx('amount-input', isInvalid && 'invalid', tone && `tone-${tone}`, className)}>
      {prefix && <span className="cur">{prefix}</span>}
      {input}
      {suffix && <span className="cur cur-suffix">{suffix}</span>}
      {calc !== null && (
        <span className="calc num">= {prefix === '' ? amountToDisplay(calc) : formatMoney(calc)}</span>
      )}
    </div>
  );
});
