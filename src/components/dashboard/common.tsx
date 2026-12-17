import { createContext, useContext, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Check, ChevronRight, Ellipsis, type Glyph } from '../../lib/glyphs';
import type { Books, MonthPoint, Position } from '../../accounting/reports';
import type { DashLayout, SettingValue, WidgetSize } from '../../app/dashboardLayout';
import { formatMoney, formatPercent, isZero, round2 } from '../../lib/format';
import { usePrefs } from '../../store/ui';
import { Sparkline } from '../charts/Charts';
import { DialogSurface } from '../ui/Modal';
import type { MenuItem } from '../ui/Popover';
import { EmptyState } from '../ui/primitives';

export interface WidgetProps {
  settings: Record<string, SettingValue>;
  size: WidgetSize;
  layout: DashLayout;
}

export type SettingDef =
  | { key: string; label: string; type: 'choice'; options: { value: string; label: string }[]; def: string }
  | { key: string; label: string; type: 'toggle'; def: boolean };

export interface DashData {
  b: Books;
  today: string;
  month: string;
  from: string;
  to: string;
  asOf: string;
  prevFrom: string;
  prevTo: string;
  isCurrent: boolean;
  prevEnd: string;
  prevFlow: { income: number; expense: number; net: number };
  series: MonthPoint[];
  startMonth?: string;
  pos: Position;
  prevPos: Position;
  compact: boolean;
  compactWidth: boolean;
}

export const DashCtx = createContext<DashData | null>(null);

export function useDash(): DashData {
  const v = useContext(DashCtx);
  if (!v) throw new Error('useDash di luar dasbor');
  return v;
}

export const shortMoney = (v: number, compact: boolean, opts: { sign?: 'auto' | 'always' } = {}) =>
  formatMoney(v, { compact: compact && Math.abs(v) >= 1e6, sign: opts.sign });

export const budgetBarColor = (used: number, fallback: string) =>
  used > 1 ? 'var(--neg)' : used > 0.85 ? 'var(--warn)' : fallback;

export const sortNewest = <T extends { date: string; createdAt: number }>(items: readonly T[], count: number) =>
  [...items]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt))
    .slice(0, count);

export function sumDebts(list: readonly { kind: 'payable' | 'receivable'; remaining: number }[]) {
  let pay = 0;
  let rec = 0;
  for (const d of list) {
    if (d.kind === 'payable') pay += d.remaining;
    else rec += d.remaining;
  }
  return { pay: round2(pay), rec: round2(rec) };
}

/** Pangkas bulan sebelum transaksi pertama pengguna, sisakan minimal `min` bulan. */
export function trimSeries<T extends { month: string; income: number; expense: number; netWorth: number }>(all: T[], startMonth?: string, min = 3): T[] {
  let first = startMonth ? all.findIndex((m) => m.month >= startMonth) : -1;
  if (first < 0) first = all.findIndex((m) => !isZero(m.income) || !isZero(m.expense));
  if (first < 0) first = all.findIndex((m) => !isZero(m.netWorth));
  return first <= 0 ? all : all.slice(Math.min(first, Math.max(0, all.length - min)));
}

export const isFlat = (values: number[]) => values.length < 2 || values.every((v) => Math.abs(v - values[0]) < 0.5);

export function Spark({ values, color, fluid }: { values: number[]; color: string; fluid?: boolean }) {
  return isFlat(values) ? null : <Sparkline values={values} color={color} fluid={fluid} />;
}

export function Delta({
  cur,
  prev,
  invert,
  unit = 'money',
  compact = true,
  tight = false,
  vs = 'bulan sebelumnya',
}: {
  cur: number;
  prev: number;
  invert?: boolean;
  unit?: 'money' | 'points';
  compact?: boolean;
  tight?: boolean;
  vs?: string;
}) {
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const diff = cur - prev;
  const isPoints = unit === 'points';
  const zeroBoth = isPoints ? Math.abs(prev) < 0.0005 && Math.abs(cur) < 0.0005 : isZero(prev) && isZero(cur);
  if (zeroBoth) return <span className="delta muted">—</span>;
  if (isPoints ? Math.abs(diff) < 0.0005 : isZero(diff)) return <span className="delta muted">Tetap</span>;

  const up = diff > 0;
  const I = up ? ArrowUpRight : ArrowDownRight;
  const dirWord = up ? 'Naik' : 'Turun';
  let text: ReactNode;
  let title: string | undefined;
  if (isPoints) {
    text = `${formatPercent(Math.abs(diff))} poin`;
    title = `${dirWord} ${formatPercent(Math.abs(diff))} poin dibanding ${vs}`;
  } else if (isZero(prev)) {
    text = <span className="money-val">{formatMoney(Math.abs(diff), { compact: (compact || tight) && Math.abs(diff) >= (tight ? 1e3 : 1e6) })}</span>;
    title = hideAmounts ? undefined : `${dirWord} ${formatMoney(Math.abs(diff))} dari nol pada ${vs}`;
  } else {
    text = formatPercent(Math.abs(diff / Math.abs(prev)));
    title = hideAmounts ? undefined : `${dirWord} ${formatMoney(Math.abs(diff))} dibanding ${vs}`;
  }
  return (
    <span className={`delta ${(invert ? !up : up) ? 'good' : 'bad'}`} title={title}>
      <I aria-hidden />
      {text}
    </span>
  );
}

const EmbedCtx = createContext(false);
export const EmbedProvider = EmbedCtx.Provider;
export const useEmbedded = () => useContext(EmbedCtx);

export interface CardHeadProps {
  title: ReactNode;
  titleTo?: string;
  titleLabel?: string;
  sub?: ReactNode;
  mobileSub?: ReactNode;
  mobileSubTo?: string | false;
  to?: string;
  link?: string;
  actions?: ReactNode;
  inlineSub?: boolean;
  headLead?: boolean;
}

export function CardHead({
  title,
  titleTo,
  titleLabel,
  sub,
  mobileSub,
  mobileSubTo,
  to,
  link,
  actions,
  inlineSub = true,
  headLead = false,
}: CardHeadProps) {
  const embedded = useEmbedded();
  const dash = useContext(DashCtx);
  const compactWidth = dash?.compactWidth ?? false;
  const shownSub = compactWidth && mobileSub !== undefined ? mobileSub : sub;
  const subHref = compactWidth && !embedded ? (mobileSubTo === false ? undefined : (mobileSubTo ?? (headLead ? undefined : titleTo))) : undefined;
  const useSubLink = Boolean(compactWidth && shownSub && subHref);
  const mainClass = headLead
    ? 'card-head-lead grow'
    : compactWidth
      ? 'card-head-main is-stacked grow'
      : inlineSub
        ? 'card-head-main is-inline grow'
        : 'card-head-main grow';
  const rightTo = to ?? (embedded ? titleTo : undefined);
  const rightLabel = link ?? 'Lihat';
  return (
    <header className={`card-head${embedded ? ' embedded' : ''}${compactWidth ? ' is-compact' : ''}`}>
      <div className={mainClass}>
        {embedded ? (
          <h2 className="sr-only">{title}</h2>
        ) : titleTo && !useSubLink ? (
          <h2 className="card-title">
            <Link to={titleTo} className="card-title-link" aria-label={titleLabel}>
              {title}
            </Link>
          </h2>
        ) : (
          <h2 className="card-title">{title}</h2>
        )}
        {shownSub &&
          (useSubLink && subHref ? (
            <Link to={subHref} className="card-sub card-sub-link" aria-label={titleLabel}>
              <span className="card-sub-text">{shownSub}</span>
              <ChevronRight className="card-sub-chev" aria-hidden />
            </Link>
          ) : (
            <div className="card-sub">{shownSub}</div>
          ))}
      </div>
      {actions}
      {rightTo && (
        <Link to={rightTo} className="card-link">
          {rightLabel} <ChevronRight aria-hidden />
        </Link>
      )}
    </header>
  );
}

export function CardSheetTrigger({
  sheetTitle,
  ariaLabel,
  items,
}: {
  sheetTitle: string;
  ariaLabel: string;
  items: MenuItem[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="mn-dots-btn"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <Ellipsis aria-hidden />
      </button>

      <DialogSurface
        open={open}
        onClose={() => setOpen(false)}
        dialogClassName="modal-dialog mn-btm-sheet-dlg"
        panelClassName="modal mn-btm-sheet"
        ariaLabel={sheetTitle}
        freezeBackground={false}
      >
        <div className="mn-bs-grabber" aria-hidden />
        <header className="mn-bs-head">
          <span className="mn-bs-spacer" aria-hidden />
          <h2 className="mn-bs-title">{sheetTitle}</h2>
          <button type="button" className="mn-bs-done" onClick={() => setOpen(false)}>
            Selesai
          </button>
        </header>
        <div className="mn-bs-body" role="listbox" aria-label={sheetTitle}>
          {items.map((it, i) => {
            if (it.separator) return <div key={`sep-${i}`} className="mn-bs-sep" role="separator" />;
            if (it.heading) {
              return (
                <div key={`h-${i}`} className="mn-bs-heading">
                  {it.heading}
                </div>
              );
            }
            if (it.note) {
              return (
                <div key={`n-${i}`} className="mn-bs-note">
                  {it.note}
                </div>
              );
            }
            const Icon = it.icon;
            const isChoice = it.checked !== undefined || it.role === 'radio' || it.role === 'checkbox';
            return (
              <button
                key={`${it.label ?? i}-${i}`}
                type="button"
                role={isChoice ? 'option' : undefined}
                aria-selected={isChoice ? Boolean(it.checked) : undefined}
                disabled={it.disabled}
                className={`mn-bs-row${it.checked ? ' is-checked' : ''}`}
                onClick={() => {
                  it.onSelect?.();
                  if (!it.keepOpen) setOpen(false);
                }}
              >
                {Icon && (
                  <span className="mn-bs-ico" aria-hidden>
                    <Icon />
                  </span>
                )}
                <span className="mn-bs-label">{it.label}</span>
                {isChoice ? (
                  <span className={`mn-bs-check${it.checked ? ' on' : ''}`} aria-hidden>
                    {it.checked && <Check />}
                  </span>
                ) : (
                  <ChevronRight className="mn-bs-chev" aria-hidden />
                )}
              </button>
            );
          })}
        </div>
      </DialogSurface>
    </>
  );
}

export function WCard({ className = '', children }: { className?: string; children: ReactNode }) {
  const embedded = useEmbedded();
  return <article className={embedded ? `w-embed ${className}`.trim() : `card w-card ${className}`.trim()}>{children}</article>;
}

export interface WidgetEmptyProps {
  icon: Glyph;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  tone?: 'default' | 'pink' | 'orange' | 'green';
}

export function WidgetEmpty({ icon: Icon, title, text, action, tone = 'default' }: WidgetEmptyProps) {
  if (tone !== 'default') {
    return (
      <div className={`mn-empty is-tone-${tone}`}>
        <span className="mn-empty-circle" aria-hidden>
          <Icon />
        </span>
        <h3>{title}</h3>
        {text && <p>{text}</p>}
        {action && <div className="mn-empty-cta">{action}</div>}
      </div>
    );
  }
  return <EmptyState compact heading="h3" icon={Icon} title={title} text={text} action={action} />;
}

export function WidgetShell({
  title,
  titleTo,
  titleLabel,
  sub,
  mobileSub,
  mobileSubTo,
  to,
  link,
  actions,
  inlineSub,
  headLead,
  cardClass = '',
  bodyClass = '',
  flush = false,
  empty,
  after,
  children,
}: CardHeadProps & {
  cardClass?: string;
  bodyClass?: string;
  flush?: boolean;
  empty?: WidgetEmptyProps | false;
  after?: ReactNode;
  children?: ReactNode;
}) {
  const bodyCls = ['card-body', flush && !empty ? 'is-flush' : '', bodyClass].filter(Boolean).join(' ');
  return (
    <WCard className={cardClass}>
      <CardHead
        title={title}
        titleTo={titleTo}
        titleLabel={titleLabel}
        sub={sub}
        mobileSub={mobileSub}
        mobileSubTo={mobileSubTo}
        to={to}
        link={link}
        actions={actions}
        inlineSub={inlineSub}
        headLead={headLead}
      />
      <div className={bodyCls}>{empty ? <WidgetEmpty {...empty} /> : children}</div>
      {after}
    </WCard>
  );
}

export function ChartFigure({ summary, className = '', children }: { summary: string; className?: string; children: ReactNode }) {
  return (
    <figure className={className ? `chart-fig ${className}` : 'chart-fig'}>
      <figcaption className="sr-only">{summary}</figcaption>
      {children}
    </figure>
  );
}

export function MetricRows({
  className,
  labelClass,
  rows,
}: {
  className: string;
  labelClass?: string;
  rows: readonly [string, ReactNode][];
}) {
  return (
    <div className={className}>
      {rows.map(([label, val]) => (
        <div key={label}>
          <span className={labelClass}>{label}</span>
          {val}
        </div>
      ))}
    </div>
  );
}
