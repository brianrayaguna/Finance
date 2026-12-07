import { useEffect, useRef, useState } from 'react';
import { CalendarRange, ChevronDown, Check } from '../../lib/glyphs';
import { focusNoScroll } from '../../lib/focus';
import { Popover } from './Popover';
import { DatePicker } from './DatePicker';
import { Button, Field } from './primitives';
import { formatDate, startOfMonth, todayISO } from '../../lib/format';
import {
  PERIOD_PRESETS,
  describePeriod,
  resolvePreset,
  type PeriodValue,
  type PresetKey,
} from '../../accounting/periods';

export { describePeriod, resolvePreset, type PeriodValue, type PresetKey };

export function PeriodPicker({
  value,
  onChange,
  fyStartMonth = 1,
  exclude = [],
}: {
  value: PeriodValue;
  onChange: (v: PeriodValue) => void;
  fyStartMonth?: number;
  exclude?: PresetKey[];
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const ref = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setCustom(false);
  };
  useEffect(() => {
    if (!open || custom) return;
    requestAnimationFrame(() => {
      const m = menuRef.current;
      if (!m) return;
      const target = m.querySelector<HTMLElement>('[aria-current="true"], button.menu-item');
      focusNoScroll(target);
    });
  }, [open, custom]);
  const onMenuKey = (e: React.KeyboardEvent) => {
    const m = menuRef.current;
    if (!m) return;
    const btns = Array.from(m.querySelectorAll<HTMLButtonElement>('button.menu-item'));
    if (!btns.length) return;
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusNoScroll(btns[(i + 1) % btns.length]);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusNoScroll(btns[(i <= 0 ? btns.length : i) - 1]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusNoScroll(btns[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusNoScroll(btns[btns.length - 1]);
    }
  };
  const visiblePresets = PERIOD_PRESETS.filter(
    (p) => !exclude.includes(p.key) && !(p.key === 'fiscal_year' && fyStartMonth === 1 && value.preset !== 'fiscal_year'),
  );
  const sub = value.preset === 'all' ? '' : `${formatDate(value.from)} – ${formatDate(value.to)}`;
  return (
    <>
      <button ref={ref} type="button" className="select-trigger compact period-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <CalendarRange size={15} className="muted" />
        <span className="truncate">{describePeriod(value)}</span>
        <ChevronDown className="chev" />
      </button>
      <Popover open={open} onClose={close} anchor={ref} placement="bottom-end" minWidth={custom ? 320 : 250}>
        {!custom ? (
          <div className="menu" ref={menuRef} onKeyDown={onMenuKey}>
            <div className="menu-label">{sub || 'Rentang waktu'}</div>
            {visiblePresets.map((p) => (
              <button
                key={p.key}
                type="button"
                className="menu-item"
                aria-current={value.preset === p.key ? 'true' : undefined}
                onClick={() => {
                  onChange(resolvePreset(p.key, fyStartMonth));
                  close();
                }}
              >
                <span className="grow">{p.label}</span>
                {value.preset === p.key && <Check />}
              </button>
            ))}
            <div className="menu-sep" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setFrom(value.preset === 'all' ? startOfMonth(todayISO()) : value.from);
                setTo(value.preset === 'all' ? todayISO() : value.to);
                setCustom(true);
              }}
            >
              <span className="grow">Rentang kustom…</span>
              {value.preset === 'custom' && <Check />}
            </button>
          </div>
        ) : (
          <div className="popover-body pp-custom">
            <div className="stack-sm">
              <div className="label-caps">Rentang kustom</div>
              <Field label="Dari">
                <DatePicker value={from} onChange={setFrom} compact />
              </Field>
              <Field label="Sampai" hint={to && from && to < from ? 'Urutan tanggal akan ditukar otomatis' : undefined}>
                <DatePicker value={to} onChange={setTo} compact />
              </Field>
              <div className="row justify-end mt-2">
                <Button size="sm" variant="ghost" onClick={() => setCustom(false)}>
                  Kembali
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!from || !to}
                  onClick={() => {
                    const [a, b] = from <= to ? [from, to] : [to, from];
                    onChange({ preset: 'custom', from: a, to: b });
                    close();
                  }}
                >
                  Terapkan
                </Button>
              </div>
            </div>
          </div>
        )}
      </Popover>
    </>
  );
}
