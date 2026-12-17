import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from '../../lib/glyphs';
import {
  ALL_KPI,
  ALL_WIDGETS,
  CORE_WIDGETS,
  KPI_LABEL,
  PRESETS,
  SIZE_LABEL,
  WIDGET_SIZES,
  columnOf,
  moveWidget,
  moveWidgetToColumn,
  sizeOf,
  type DashColumn,
  type DashLayout,
  type KpiMetric,
  type PresetId,
  type SettingValue,
  type WidgetId,
} from '../../app/dashboardLayout';
import { useWindowClass } from '../../hooks/useApp';
import { usePointerReorder } from '../../hooks/usePointerReorder';
import { enter } from '../../lib/motion';
import { usePrefs } from '../../store/ui';
import { DialogSurface, Modal } from '../ui/Modal';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { Button, Switch } from '../ui/primitives';
import { WIDGET_GROUPS, WIDGETS, widgetSettings } from './registry';

export type LayoutUpdate = (fn: (l: DashLayout) => DashLayout) => void;

function DragDotsIcon() {
  return (
    <svg className="mn-grip-dots" width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden>
      <circle cx="2" cy="2.5" r="1.2" />
      <circle cx="6" cy="2.5" r="1.2" />
      <circle cx="2" cy="7" r="1.2" />
      <circle cx="6" cy="7" r="1.2" />
      <circle cx="2" cy="11.5" r="1.2" />
      <circle cx="6" cy="11.5" r="1.2" />
    </svg>
  );
}

function DragBarsIcon() {
  return (
    <svg className="mn-grip-bars" width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <line x1="2" y1="3" x2="16" y2="3" />
      <line x1="2" y1="7" x2="16" y2="7" />
      <line x1="2" y1="11" x2="16" y2="11" />
    </svg>
  );
}

export function WidgetFrame({
  id,
  layout,
  span,
  index,
  dragging = false,
  onDragStart,
  onCustomize,
  children,
}: {
  id: WidgetId;
  layout: DashLayout;
  span?: number;
  index: number;
  dragging?: boolean;
  onDragStart?: (id: WidgetId, e: React.PointerEvent<HTMLElement>) => void;
  onCustomize?: () => void;
  children: ReactNode;
}) {
  const size = sizeOf(layout, id);
  const downPt = useRef<{ x: number; y: number } | null>(null);
  const styleVar = span ? ({ '--span': span } as CSSProperties) : undefined;

  return (
    <div
      data-widget={id}
      data-dash-widget={id}
      className={`w w-${id} w-${size}${dragging ? ' is-dragging' : ''}`}
      {...enter(index, styleVar)}
    >
      {(onDragStart || onCustomize) && (
        <button
          type="button"
          className="w-grip-btn no-print"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            downPt.current = { x: e.clientX, y: e.clientY };
            onDragStart?.(id, e);
          }}
          onPointerUp={(e) => {
            const p = downPt.current;
            downPt.current = null;
            if (!p) return;
            const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
            if (moved < 5) onCustomize?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onCustomize?.();
            }
          }}
          aria-label={`Seret atau atur posisi ${WIDGETS[id].title}`}
          title="Seret untuk memindah, klik untuk menyesuaikan"
        >
          <DragDotsIcon />
        </button>
      )}
      <div className="w-body">{children}</div>
    </div>
  );
}

function WidgetSettingsBody({ id, layout, update }: { id: WidgetId; layout: DashLayout; update: LayoutUpdate }) {
  const meta = WIDGETS[id];
  const values = widgetSettings(id, layout.settings[id]);
  const size = sizeOf(layout, id);
  const allowedSizes = WIDGET_SIZES[id].sizes;

  const set = (key: string, v: SettingValue) =>
    update((l) => ({ ...l, settings: { ...l.settings, [id]: { ...(l.settings[id] ?? {}), [key]: v } } }));

  const setKpi = (i: number, k: KpiMetric) =>
    update((l) => {
      const kpi = [...l.kpi];
      const j = kpi.indexOf(k);
      if (j >= 0) kpi[j] = kpi[i];
      kpi[i] = k;
      return { ...l, kpi };
    });

  return (
    <div className="cz-item-opts">
      {allowedSizes.length > 1 && (
        <div className="wset-row col">
          <span className="wset-label">Lebar panel</span>
          <Segmented
            size="sm"
            value={size}
            onChange={(s) => update((l) => ({ ...l, sizes: { ...l.sizes, [id]: s } }))}
            options={allowedSizes.map((s) => ({ value: s, label: SIZE_LABEL[s] }))}
          />
        </div>
      )}
      {id === 'kpi' &&
        layout.kpi.map((k, i) => (
          <div className="wset-row" key={i}>
            <span className="wset-label">Kartu KPI {i + 1}</span>
            <div className="cz-select">
              <Select
                compact
                value={k}
                onChange={(v) => setKpi(i, v)}
                options={ALL_KPI.map((m) => ({ value: m, label: KPI_LABEL[m] }))}
                ariaLabel={`Isi kartu KPI ${i + 1}`}
                width={210}
              />
            </div>
          </div>
        ))}
      {meta.settings?.map((s) =>
        s.type === 'toggle' ? (
          <label className="wset-row" key={s.key}>
            <span className="wset-label">{s.label}</span>
            <Switch checked={values[s.key] === true} onChange={(v) => set(s.key, v)} label={s.label} />
          </label>
        ) : (
          <div className="wset-row col" key={s.key}>
            <span className="wset-label">{s.label}</span>
            <Segmented size="sm" value={String(values[s.key])} onChange={(v) => set(s.key, v)} options={s.options} />
          </div>
        ),
      )}
    </div>
  );
}

export function CustomizeDashboardModal({
  open,
  onClose,
  layout,
  offWidgets,
  update,
  onPreset,
  onReset,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  layout: DashLayout;
  offWidgets?: Set<string>;
  update: LayoutUpdate;
  onPreset: (id: PresetId) => void;
  onReset: () => void;
  onSave: () => void;
  dirty?: boolean;
}) {
  const isCompact = useWindowClass() === 'compact';
  const [expanded, setExpanded] = useState<WidgetId | null>(null);
  const [showMore, setShowMore] = useState(false);

  const availableIds = ALL_WIDGETS.filter((id) => !offWidgets?.has(id));
  const activeOrder = layout.order.filter((id) => !offWidgets?.has(id));
  const activeSet = new Set(activeOrder);
  const coreSet = new Set<WidgetId>(CORE_WIDGETS);

  const toggleWidget = (id: WidgetId, on: boolean, targetCol?: DashColumn) => {
    if (on && id === 'getting_started') {
      usePrefs.getState().set({ onboardingDismissed: false });
    }
    update((l) => {
      if (on) {
        if (l.order.includes(id)) return l;
        return {
          ...l,
          order: [...l.order, id],
          ...(targetCol ? { columns: { ...(l.columns ?? {}), [id]: targetCol } } : {}),
        };
      }
      return { ...l, order: l.order.filter((x) => x !== id) };
    });
    if (!on && expanded === id) setExpanded(null);
  };

  const { dragId: mobileDragId, start: startMobileDrag } = usePointerReorder<WidgetId>({
    bodyClass: 'dragging-dash',
    cooldownMs: 120,
    findTarget: (els, current) => {
      const hit = els.find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && !!el.dataset.czMobile && el.dataset.czMobile !== current,
      );
      if (!hit) return null;
      const key = ALL_WIDGETS.find((w) => w === hit.dataset.czMobile);
      return key ? { key, element: hit } : null;
    },
    isAfter: (el, _x, y) => {
      const r = el.getBoundingClientRect();
      return y > r.top + r.height / 2;
    },
    onMove: (from, to, after) => {
      let changed = false;
      update((l) => {
        const next = moveWidget(l.order, from, to, after);
        if (next === l.order) return l;
        changed = true;
        return { ...l, order: next };
      });
      return changed;
    },
  });

  const { dragId: webDragId, start: startWebDrag } = usePointerReorder<WidgetId>({
    bodyClass: 'dragging-dash',
    cooldownMs: 130,
    findTarget: (els, current) => {
      const hitWidget = els.find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && !!el.dataset.czWidget && el.dataset.czWidget !== current,
      );
      if (hitWidget) {
        const key = ALL_WIDGETS.find((w) => w === hitWidget.dataset.czWidget);
        if (key) return { key, element: hitWidget };
      }
      const hitCol = els.find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.czCol);
      if (hitCol) {
        const col = hitCol.dataset.czCol as DashColumn;
        return { key: (`__col_${col}` as unknown) as WidgetId, element: hitCol };
      }
      return null;
    },
    isAfter: (el, _x, y) => {
      const r = el.getBoundingClientRect();
      return y > r.top + r.height / 2;
    },
    onMove: (from, to, after) => {
      let changed = false;
      update((l) => {
        const rawTo = String(to);
        if (rawTo === '__col_left' || rawTo === '__col_right') {
          const targetCol: DashColumn = rawTo === '__col_left' ? 'left' : 'right';
          const next = moveWidgetToColumn(l, from, targetCol);
          if (next === l) return l;
          changed = true;
          return next;
        }
        const targetCol = columnOf(l, to);
        const next = moveWidgetToColumn(l, from, targetCol, to, after);
        if (next === l) return l;
        changed = true;
        return next;
      });
      return changed;
    },
  });

  if (isCompact) {
    const inactiveMobile = availableIds.filter((id) => !activeSet.has(id));
    return (
      <DialogSurface
        open={open}
        onClose={onClose}
        dialogClassName="modal-dialog mn-full-sheet-dlg"
        panelClassName="modal mn-full-sheet"
        ariaLabel="Sesuaikan dasbor"
      >
        <header className="mn-fs-head">
          <button type="button" className="mn-fs-text-btn is-caps" onClick={onClose}>
            Batal
          </button>
          <h2 className="mn-fs-title is-caps">Sesuaikan dasbor</h2>
          <button type="button" className="mn-fs-text-btn is-teal is-caps" onClick={onSave}>
            Terapkan
          </button>
        </header>

        <div className="mn-fs-body cz-mob-body">
          <ul className="cz-mob-list" role="list" aria-label="Panel aktif">
            {activeOrder.map((id) => {
              const meta = WIDGETS[id];
              const dragging = mobileDragId === id;
              return (
                <li key={id} data-cz-mobile={id} className={`cz-mob-row${dragging ? ' is-dragging' : ''}`}>
                  <button
                    type="button"
                    className="cz-mob-toggle"
                    onClick={() => toggleWidget(id, false)}
                    aria-label={`Sembunyikan ${meta.title}`}
                    aria-pressed
                  >
                    <span className="cz-mob-circle is-on" aria-hidden>
                      <Check />
                    </span>
                    <span className="cz-mob-name truncate">{meta.title}</span>
                  </button>
                  <span
                    className="cz-mob-grip"
                    onPointerDown={(e) => startMobileDrag(id, e)}
                    title="Seret untuk mengubah urutan"
                    aria-hidden
                  >
                    <DragBarsIcon />
                  </span>
                </li>
              );
            })}
          </ul>

          {inactiveMobile.length > 0 && (
            <>
              <div className="cz-mob-sec">Panel lainnya</div>
              <ul className="cz-mob-list" role="list" aria-label="Panel tersembunyi">
                {inactiveMobile.map((id) => {
                  const meta = WIDGETS[id];
                  return (
                    <li key={id} className="cz-mob-row is-off">
                      <button
                        type="button"
                        className="cz-mob-toggle"
                        onClick={() => toggleWidget(id, true)}
                        aria-label={`Tampilkan ${meta.title}`}
                        aria-pressed={false}
                      >
                        <span className="cz-mob-circle" aria-hidden />
                        <span className="cz-mob-name truncate">{meta.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <div className="cz-mob-foot">
            <button type="button" className="cz-mob-reset" onClick={onReset}>
              <RotateCcw aria-hidden /> Pulihkan tata letak bawaan
            </button>
          </div>
        </div>
      </DialogSurface>
    );
  }

  const colItems = (col: DashColumn): WidgetId[] => {
    const activeInCol = activeOrder.filter((id) => columnOf(layout, id) === col);
    const inactiveCoreInCol = CORE_WIDGETS.filter(
      (id) => !offWidgets?.has(id) && !activeSet.has(id) && columnOf(layout, id) === col,
    );
    return [...activeInCol, ...inactiveCoreInCol];
  };

  const leftList = colItems('left');
  const rightList = colItems('right');
  const extraHidden = availableIds.filter((id) => !activeSet.has(id) && !coreSet.has(id));
  const extraGroups = WIDGET_GROUPS.map((group) => ({
    group,
    ids: extraHidden.filter((id) => WIDGETS[id].group === group),
  })).filter((g) => g.ids.length > 0);

  const renderWebPill = (id: WidgetId, col: DashColumn) => {
    const meta = WIDGETS[id];
    const isOn = activeSet.has(id);
    const hasOpts = isOn && (WIDGET_SIZES[id].sizes.length > 1 || Boolean(meta.settings?.length) || id === 'kpi');
    const isOpen = expanded === id;
    const dragging = webDragId === id;

    return (
      <div
        key={id}
        data-cz-widget={isOn ? id : undefined}
        className={`cz-pill${isOn ? ' is-on' : ' is-off'}${dragging ? ' is-dragging' : ''}`}
      >
        <div className="cz-pill-main">
          {isOn ? (
            <span
              className="cz-grip is-draggable"
              onPointerDown={(e) => startWebDrag(id, e)}
              title="Seret untuk memindah urutan atau kolom"
              aria-hidden
            >
              <DragDotsIcon />
            </span>
          ) : (
            <span className="cz-grip is-muted" aria-hidden>
              <DragDotsIcon />
            </span>
          )}
          <span className="cz-pill-name truncate">{meta.title}</span>
          {hasOpts && (
            <button
              type="button"
              className={`cz-mini-btn${isOpen ? ' active' : ''}`}
              onClick={() => setExpanded(isOpen ? null : id)}
              aria-expanded={isOpen}
              aria-label={`Pengaturan ${meta.title}`}
            >
              <SlidersHorizontal aria-hidden />
            </button>
          )}
          <Switch checked={isOn} onChange={(v) => toggleWidget(id, v, col)} label={`Tampilkan ${meta.title}`} />
        </div>
        {isOpen && <WidgetSettingsBody id={id} layout={layout} update={update} />}
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Sesuaikan dasbor"
      subtitle="Seret untuk mengatur urutan antarkolom, atau matikan panel yang tidak diperlukan."
      footer={
        <>
          <Button variant="ghost" icon={RotateCcw} onClick={onReset}>
            Pulihkan bawaan
          </Button>
          <div className="cz-presets-pills">
            {(Object.keys(PRESETS) as PresetId[]).map((p) => (
              <button key={p} type="button" className="cz-preset-pill" onClick={() => onPreset(p)} title={PRESETS[p].desc}>
                {PRESETS[p].name}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <Button variant="primary" onClick={onSave}>
            Selesai
          </Button>
        </>
      }
    >
      <div className="cz-modal">
        <div className="cz-two-col">
          <section className="cz-col" data-cz-col="left" aria-label="Kolom kiri">
            <h3 className="label-caps cz-col-head">Kolom kiri</h3>
            <div className="cz-col-stack">{leftList.map((id) => renderWebPill(id, 'left'))}</div>
          </section>
          <section className="cz-col" data-cz-col="right" aria-label="Kolom kanan">
            <h3 className="label-caps cz-col-head">Kolom kanan</h3>
            <div className="cz-col-stack">{rightList.map((id) => renderWebPill(id, 'right'))}</div>
          </section>
        </div>

        {extraGroups.length > 0 && (
          <div className="cz-extra-wrap">
            <button
              type="button"
              className="cz-extra-toggle"
              onClick={() => setShowMore((v) => !v)}
              aria-expanded={showMore}
            >
              <span>Panel tambahan &amp; pembukuan ({extraHidden.length})</span>
              <ChevronDown className={`cz-extra-chev${showMore ? ' is-open' : ''}`} aria-hidden />
            </button>
            {showMore && (
              <div className="cz-extra-groups">
                {extraGroups.map(({ group, ids }) => (
                  <section key={group} className="cz-section" aria-label={`Panel tambahan ${group}`}>
                    <h4 className="label-caps cz-label">{group}</h4>
                    <div className="cz-two-col">
                      {ids.map((id) => renderWebPill(id, columnOf(layout, id)))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
