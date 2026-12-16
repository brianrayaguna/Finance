import { useEffect, type ReactNode } from 'react';
import { ChevronDown, Ellipsis } from '../../lib/glyphs';
import { useScrollEdges, useWindowClass } from '../../hooks/useApp';
import { Button, Dots } from '../ui/primitives';
import { Menu } from '../ui/Popover';
import { actionMenuItem, splitPageActions, type PageAction } from './pageActions';

export type { PageAction } from './pageActions';

export function PageHeader({ title, meta, className, toolbar, primaryAction, secondaryActions = [], tabs }: {
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  className?: string;
  toolbar?: ReactNode;
  primaryAction?: PageAction;
  secondaryActions?: PageAction[];
  tabs?: ReactNode;
}) {
  const { inline, overflow } = splitPageActions(secondaryActions, useWindowClass());
  const hasActions = Boolean(toolbar || primaryAction || secondaryActions.length);
  const hasBar = Boolean(hasActions || tabs || meta);
  return (
    <header className={className ? `page-head${hasBar ? '' : ' is-title-only'} ${className}` : `page-head${hasBar ? '' : ' is-title-only'}`}>
      <h1 className="page-title">{title}</h1>
      {tabs && <div className="page-tabs-row no-print">{tabs}</div>}
      {meta && <p className="page-meta" aria-hidden>{meta}</p>}
      {hasActions && (
        <div className="page-actions no-print">
          {toolbar && <div className="pa-toolbar">{toolbar}</div>}
          {inline.map((a) => (
            <ActionButton key={a.label} action={a} variant="ghost" />
          ))}
          {overflow.length > 0 && (
            <Menu
              placement="bottom-end"
              minWidth={220}
              ariaLabel="Aksi lainnya"
              items={overflow.map(actionMenuItem)}
              trigger={(p) => <Button variant="ghost" iconOnly icon={Ellipsis} className="pa-more" {...p} aria-label="Aksi lainnya" />}
            />
          )}
          {primaryAction && <ActionButton action={primaryAction} variant="primary" collapse />}
        </div>
      )}
    </header>
  );
}

function ActionButton({ action, variant, collapse }: { action: PageAction; variant: 'primary' | 'ghost'; collapse?: boolean }) {
  const { label, icon, busy, disabled, menu, onSelect } = action;
  const content = busy ? <Dots /> : label;
  const common = { variant, collapse, icon: busy ? undefined : icon, 'aria-label': label, disabled: disabled || busy };
  if (menu) {
    return (
      <Menu
        placement="bottom-end"
        minWidth={240}
        ariaLabel={label}
        items={menu}
        trigger={(p) => (
          <Button {...common} iconRight={busy ? undefined : ChevronDown} className="pa-menu-btn" {...p}>
            {content}
          </Button>
        )}
      />
    );
  }
  return <Button {...common} onClick={onSelect}>{content}</Button>;
}

export interface PageTab<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function PageTabs<T extends string>({ value, onChange, tabs, ariaLabel }: {
  value: T; onChange: (v: T) => void; tabs: PageTab<T>[]; ariaLabel: string;
}) {
  const ref = useScrollEdges<HTMLDivElement>('x');
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value, ref]);

  const move = (dir: 1 | -1) => {
    const i = tabs.findIndex((t) => t.value === value);
    onChange(tabs[(i + dir + tabs.length) % tabs.length].value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  return (
    <div ref={ref} className="page-tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((t) => {
        const selected = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            className="page-tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.value)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              move(e.key === 'ArrowRight' ? 1 : -1);
            }}
          >
            {t.label}
            {t.count ? <span className="page-tab-count">{t.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
