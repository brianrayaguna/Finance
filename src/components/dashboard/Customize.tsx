import { useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, GripVertical, RotateCcw, SlidersHorizontal } from '../../lib/glyphs';
import {
  ALL_KPI,
  ALL_WIDGETS,
  KPI_LABEL,
  PRESETS,
  SIZE_LABEL,
  WIDGET_SIZES,
  sizeOf,
  stepWidget,
  type DashLayout,
  type KpiMetric,
  type PresetId,
  type SettingValue,
  type WidgetId,
} from '../../app/dashboardLayout';
import { enter } from '../../lib/motion';
import { Modal } from '../ui/Modal';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { Button, Switch } from '../ui/primitives';
import { WIDGETS, widgetSettings } from './registry';

export type LayoutUpdate = (fn: (l: DashLayout) => DashLayout) => void;

export function WidgetFrame({
  id,
  layout,
  span,
  index,
  onCustomize,
  children,
}: {
  id: WidgetId;
  layout: DashLayout;
  span: number;
  index: number;
  onCustomize?: () => void;
  children: ReactNode;
}) {
  const size = sizeOf(layout, id);
  return (
    <div
      data-widget={id}
      className={`w w-${id} w-${size}`}
      {...enter(index, { '--span': span } as CSSProperties)}
    >
      {onCustomize && (
        <button
          type="button"
          className="w-grip-btn no-print"
          onClick={onCustomize}
          aria-label={`Atur posisi ${WIDGETS[id].title}`}
          title="Atur urutan panel"
        >
          <GripVertical aria-hidden />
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
  dirty,
}: {
  open: boolean;
  onClose: () => void;
  layout: DashLayout;
  offWidgets?: Set<string>;
  update: LayoutUpdate;
  onPreset: (id: PresetId) => void;
  onReset: () => void;
  onSave: () => void;
  dirty: boolean;
}) {
  const [expanded, setExpanded] = useState<WidgetId | null>(null);
  const availableIds = ALL_WIDGETS.filter((id) => !offWidgets?.has(id));
  const activeOrder = layout.order.filter((id) => !offWidgets?.has(id));
  const activeSet = new Set(activeOrder);
  const hiddenIds = availableIds.filter((id) => !activeSet.has(id));
  const orderedIds = [...activeOrder, ...hiddenIds];

  const toggleWidget = (id: WidgetId, on: boolean) => {
    update((l) => {
      if (on) return l.order.includes(id) ? l : { ...l, order: [...l.order, id] };
      return { ...l, order: l.order.filter((x) => x !== id) };
    });
    if (!on && expanded === id) setExpanded(null);
  };

  const moveActive = (id: WidgetId, dir: -1 | 1) => {
    update((l) => ({ ...l, order: stepWidget(l.order, id, dir) }));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Sesuaikan dasbor"
      subtitle="Pilih panel yang ingin Anda tampilkan di dasbor."
      footer={
        <>
          <Button variant="ghost" icon={RotateCcw} onClick={onReset}>
            Pulihkan bawaan
          </Button>
          <span className="spacer" />
          <Button onClick={onClose}>Batal</Button>
          <Button variant="primary" onClick={onSave}>
            {dirty ? 'Simpan perubahan' : 'Selesai'}
          </Button>
        </>
      }
    >
      <div className="cz-modal">
        <div className="cz-presets-bar">
          <span className="cz-presets-lbl">Tata letak cepat</span>
          <div className="cz-presets-pills">
            {(Object.keys(PRESETS) as PresetId[]).map((p) => (
              <button key={p} type="button" className="cz-preset-pill" onClick={() => onPreset(p)} title={PRESETS[p].desc}>
                {PRESETS[p].name}
              </button>
            ))}
          </div>
        </div>

        <div className="cz-grid">
          {orderedIds.map((id) => {
            const meta = WIDGETS[id];
            const on = activeSet.has(id);
            const pos = on ? activeOrder.indexOf(id) : -1;
            const hasOpts = WIDGET_SIZES[id].sizes.length > 1 || Boolean(meta.settings?.length) || id === 'kpi';
            const isOpen = on && expanded === id;

            return (
              <div key={id} className={`cz-item${on ? ' is-on' : ''}${isOpen ? ' is-open' : ''}`}>
                <div className="cz-item-main">
                  <span className="cz-grip" aria-hidden>
                    <GripVertical />
                  </span>
                  <div className="cz-item-text">
                    <span className="cz-item-name truncate">{meta.title}</span>
                    {on && (
                      <span className="cz-item-pos">
                        Posisi {pos + 1} · {SIZE_LABEL[sizeOf(layout, id)]}
                      </span>
                    )}
                  </div>
                  {on && (
                    <div className="cz-item-controls">
                      <button
                        type="button"
                        className="cz-mini-btn"
                        disabled={pos <= 0}
                        onClick={() => moveActive(id, -1)}
                        aria-label={`Geser ${meta.title} ke atas`}
                      >
                        <ChevronDown className="cz-up" aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="cz-mini-btn"
                        disabled={pos >= activeOrder.length - 1}
                        onClick={() => moveActive(id, 1)}
                        aria-label={`Geser ${meta.title} ke bawah`}
                      >
                        <ChevronDown aria-hidden />
                      </button>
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
                    </div>
                  )}
                  <Switch checked={on} onChange={(v) => toggleWidget(id, v)} label={`Tampilkan ${meta.title}`} />
                </div>
                {isOpen && <WidgetSettingsBody id={id} layout={layout} update={update} />}
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
