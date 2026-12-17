import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FlaskConical, Layers, LayoutGrid, Plus, RotateCcw } from '../lib/glyphs';
import { useBooks, useToday, useWindowClass } from '../hooks/useApp';
import { usePointerReorder } from '../hooks/usePointerReorder';
import { replaceData, useData } from '../store/data';
import { buildSampleData } from '../store/sample';
import { toast, usePrefs, useUI } from '../store/ui';
import { monthlySeries, periodFlow, positionAt } from '../accounting/reports';
import { addMonths, endOfMonth, startOfMonth } from '../lib/format';
import {
  ALL_WIDGETS,
  PRESETS,
  columnOf,
  defaultLayout,
  moveWidgetToColumn,
  presetLayout,
  sizeOf,
  type DashColumn,
  type DashLayout,
  type PresetId,
  type WidgetId,
} from '../app/dashboardLayout';
import { disabledWidgetIds } from '../app/nav';
import { Button, EmptyState } from '../components/ui/primitives';
import { DashCtx, type DashData } from '../components/dashboard/common';
import { WIDGETS, widgetSettings } from '../components/dashboard/registry';
import { CustomizeDashboardModal, WidgetFrame } from '../components/dashboard/Customize';
import { GettingStartedCard, isGettingStartedVisible } from '../components/onboarding/GettingStartedCard';

const sameLayout = (a: DashLayout, b: DashLayout) => JSON.stringify(a) === JSON.stringify(b);

type MasonryBand =
  | { kind: 'full'; id: WidgetId }
  | { kind: 'cols'; left: WidgetId[]; right: WidgetId[] };

function buildMasonryBands(layout: DashLayout, visibleOrder: WidgetId[]): MasonryBand[] {
  const bands: MasonryBand[] = [];
  let curLeft: WidgetId[] = [];
  let curRight: WidgetId[] = [];

  const flush = () => {
    if (curLeft.length > 0 || curRight.length > 0) {
      bands.push({ kind: 'cols', left: curLeft, right: curRight });
      curLeft = [];
      curRight = [];
    }
  };

  for (const id of visibleOrder) {
    if (sizeOf(layout, id) === 'xl') {
      flush();
      bands.push({ kind: 'full', id });
    } else if (columnOf(layout, id) === 'left') {
      curLeft.push(id);
    } else {
      curRight.push(id);
    }
  }
  flush();
  return bands;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const b = useBooks();
  const today = useToday();
  const compactWidth = useWindowClass() === 'compact';
  const data = useData((s) => s.data);
  const profile = data.profile;
  const saved = usePrefs((s) => s.dashboard);
  const onboardingDismissed = usePrefs((s) => s.onboardingDismissed);
  const setLayout = usePrefs((s) => s.setLayout);
  const compact = usePrefs((s) => s.compactNumbers);
  const disabledMods = usePrefs((s) => s.nav.disabledModules);
  const offWidgets = useMemo(() => disabledWidgetIds(disabledMods ?? []), [disabledMods]);
  const openTx = useUI((s) => s.openTx);
  const dashMonth = useUI((s) => s.dashMonth);
  const curMonth = today.slice(0, 7);
  const month = dashMonth ?? curMonth;
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [mobileDraft, setMobileDraft] = useState<DashLayout | null>(null);
  const [announce, setAnnounce] = useState('');

  // Web menerapkan perubahan langsung di belakang modal; ponsel memakai draf hingga tombol Terapkan ditekan.
  const layout = compactWidth && mobileDraft ? mobileDraft : saved;
  const showGettingStarted = useMemo(
    () => isGettingStartedVisible(data, onboardingDismissed),
    [data, onboardingDismissed],
  );
  const visibleOrder = useMemo(
    () =>
      layout.order.filter((id) => {
        if (!WIDGETS[id]?.Component || offWidgets.has(id)) return false;
        if (id === 'getting_started' && !showGettingStarted) return false;
        return true;
      }),
    [layout.order, offWidgets, showGettingStarted],
  );
  const bands = useMemo(() => buildMasonryBands(layout, visibleOrder), [layout, visibleOrder]);

  const from = month + '-01';
  const to = endOfMonth(from);
  const asOf = to > today ? today : to;
  const prevFrom = startOfMonth(addMonths(from, -1));
  const prevTo = endOfMonth(prevFrom);

  const isCurrent = month === curMonth;
  const prevEnd = isCurrent ? addMonths(asOf, -1) : prevTo;
  const prevFlow = useMemo(() => periodFlow(b, prevFrom, prevEnd), [b, prevFrom, prevEnd]);
  const series = useMemo(() => monthlySeries(b, month, 12, today), [b, month, today]);
  const startMonth = useMemo(() => {
    let min = '';
    for (const t of b.data.transactions) if (!min || t.date < min) min = t.date;
    return min ? min.slice(0, 7) : undefined;
  }, [b]);
  const pos = useMemo(() => positionAt(b, asOf), [b, asOf]);
  const prevPos = useMemo(() => positionAt(b, prevTo), [b, prevTo]);
  const ctx: DashData = useMemo(
    () => ({ b, today, month, from, to, asOf, prevFrom, prevTo, isCurrent, prevEnd, prevFlow, series, startMonth, pos, prevPos, compact, compactWidth }),
    [b, today, month, from, to, asOf, prevFrom, prevTo, isCurrent, prevEnd, prevFlow, series, startMonth, pos, prevPos, compact, compactWidth],
  );

  const openCustomize = () => {
    if (compactWidth) setMobileDraft(structuredClone(saved));
    setCustomizeOpen(true);
  };

  const closeCustomize = () => {
    setCustomizeOpen(false);
    setMobileDraft(null);
  };

  const updateCustomize = useCallback(
    (fn: (l: DashLayout) => DashLayout) => {
      if (compactWidth) {
        setMobileDraft((d) => (d ? fn(d) : fn(structuredClone(usePrefs.getState().dashboard))));
      } else {
        setLayout(fn);
      }
    },
    [compactWidth, setLayout],
  );

  const saveCustomize = () => {
    if (compactWidth && mobileDraft && !sameLayout(mobileDraft, saved)) {
      setLayout(() => mobileDraft);
      toast('Tata letak dasbor diperbarui', { tone: 'success' });
    }
    setCustomizeOpen(false);
    setMobileDraft(null);
  };

  const applyPreset = (p: PresetId) => {
    const next = presetLayout(p);
    if (compactWidth) setMobileDraft(next);
    else setLayout(() => next);
    setAnnounce(`Tata letak ${PRESETS[p].name} diterapkan`);
  };

  const reset = () => {
    const next = defaultLayout();
    if (compactWidth) setMobileDraft(next);
    else setLayout(() => next);
    setAnnounce('Tata letak bawaan dipulihkan');
  };

  const { dragId: canvasDragId, start: startCanvasDrag } = usePointerReorder<WidgetId>({
    bodyClass: 'dragging-dash',
    cooldownMs: 140,
    autoScroll: true,
    findTarget: (els, current) => {
      const hitCard = els.find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && !!el.dataset.dashWidget && el.dataset.dashWidget !== current,
      );
      if (hitCard) {
        const key = ALL_WIDGETS.find((w) => w === hitCard.dataset.dashWidget);
        if (key) return { key, element: hitCard };
      }
      const hitCol = els.find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.dashCol);
      if (hitCol) {
        const col = hitCol.dataset.dashCol as DashColumn;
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
      setLayout((l) => {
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

  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('sesuaikan') !== '1') return;
    setParams({}, { replace: true });
    if (compactWidth) setMobileDraft((d) => d ?? structuredClone(usePrefs.getState().dashboard));
    setCustomizeOpen(true);
  }, [params, setParams, compactWidth]);

  const dirty = compactWidth && !!mobileDraft && !sameLayout(mobileDraft, saved);
  const isEmptyBook = b.data.transactions.length === 0;
  const firstName = profile.name?.trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const salutation = hour >= 4 && hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';
  const greeting = firstName ? `${salutation}, ${firstName}!` : `${salutation}!`;

  const loadSample = () => {
    usePrefs.getState().set({ onboardingDismissed: true });
    replaceData(buildSampleData({ ...profile, onboarded: true }), 'Muat data contoh');
    toast('Data contoh dimuat', { tone: 'success' });
  };

  const renderWidget = (id: WidgetId, idx: number, allowDrag: boolean) => {
    const W = WIDGETS[id].Component;
    return (
      <WidgetFrame
        key={id}
        id={id}
        layout={layout}
        index={idx}
        dragging={canvasDragId === id}
        onDragStart={allowDrag ? startCanvasDrag : undefined}
        onCustomize={openCustomize}
      >
        <W settings={widgetSettings(id, layout.settings[id])} size={sizeOf(layout, id)} layout={layout} />
      </WidgetFrame>
    );
  };

  let widgetIdx = 0;

  return (
    <div className="dash">
      <header className="dash-header">
        <h1 className="dash-greeting">{greeting}</h1>
        <Button size="sm" className="mn-customize-btn" icon={LayoutGrid} onClick={openCustomize}>
          Sesuaikan
        </Button>
      </header>

      {isEmptyBook ? (
        compactWidth ? (
          <div className="dash-mob-empty">
            <div className="dash-mob-preview" aria-hidden>
              <div className="card dash-pv-card">
                <div className="dash-pv-head">
                  <span className="dash-pv-title">Kekayaan bersih</span>
                  <span className="dash-pv-pill">1 bulan</span>
                </div>
                <strong className="dash-pv-val num">Rp 142,5 jt</strong>
                <span className="dash-pv-delta pos">↑ Rp 4,8 jt (+3,5%)</span>
                <svg className="dash-pv-svg" viewBox="0 0 320 96" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="dash-pv-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-nw)" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="var(--chart-nw)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0,74 C44,68 78,62 118,54 C162,46 196,49 236,30 C268,16 296,12 320,8 L320,96 L0,96 Z"
                    fill="url(#dash-pv-grad)"
                  />
                  <path
                    d="M0,74 C44,68 78,62 118,54 C162,46 196,49 236,30 C268,16 296,12 320,8"
                    fill="none"
                    stroke="var(--chart-nw)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <div className="card dash-pv-card is-faded">
                <div className="dash-pv-head">
                  <span className="dash-pv-title">Transaksi</span>
                  <span className="dash-pv-pill">Terbaru</span>
                </div>
                <div className="dash-pv-row">
                  <span className="dash-pv-dot" />
                  <span className="dash-pv-line" />
                  <span className="dash-pv-amt" />
                </div>
                <div className="dash-pv-row">
                  <span className="dash-pv-dot" />
                  <span className="dash-pv-line is-short" />
                  <span className="dash-pv-amt" />
                </div>
              </div>
            </div>

            <section className="card dash-mob-cta" aria-label="Mulai mencatat">
              <h2 className="dash-empty-title">Pantau seluruh keuangan dalam satu tempat</h2>
              <p className="dash-empty-text">
                Tambah akun atau catat transaksi pertama untuk melihat kekayaan bersih, pengeluaran, dan anggaran Anda.
              </p>
              <div className="dash-mob-actions">
                <Button variant="primary" icon={Plus} onClick={() => openTx({ type: 'expense' })}>
                  Tambah transaksi
                </Button>
                <Button icon={Layers} onClick={() => navigate('/dompet')}>
                  Tambah akun
                </Button>
                <Button variant="ghost" icon={FlaskConical} onClick={loadSample}>
                  Muat data contoh
                </Button>
              </div>
            </section>
          </div>
        ) : (
          <div className="dash-empty-wrap">
            <GettingStartedCard />
            <section className="card dash-empty" aria-label="Mulai mencatat">
              <h2 className="dash-empty-title">Belum ada transaksi</h2>
              <p className="dash-empty-text">
                Tambah akun atau catat transaksi pertama agar kekayaan bersih, pengeluaran, dan anggaran tampil di sini.
              </p>
              <div className="dash-empty-actions">
                <Button variant="primary" icon={Plus} onClick={() => openTx({ type: 'expense' })}>
                  Tambah transaksi
                </Button>
                <Button icon={Layers} onClick={() => navigate('/dompet')}>
                  Tambah akun
                </Button>
                <Button variant="ghost" icon={FlaskConical} onClick={loadSample}>
                  Muat data contoh
                </Button>
              </div>
            </section>
          </div>
        )
      ) : (
        <DashCtx.Provider value={ctx}>
          <div className="dash-stack">
            {visibleOrder.length === 0 ? (
              <div className="card">
                <EmptyState
                  icon={LayoutGrid}
                  title="Dasbor kosong"
                  text="Semua panel disembunyikan. Aktifkan panel yang dibutuhkan atau pulihkan tata letak bawaan."
                  action={
                    <div className="row justify-center">
                      <Button variant="primary" icon={Plus} onClick={openCustomize}>
                        Sesuaikan dasbor
                      </Button>
                      <Button icon={RotateCcw} onClick={() => setLayout(() => defaultLayout())}>
                        Tata letak bawaan
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : compactWidth ? (
              <div className="dash-mobile-stack">
                {visibleOrder.map((id, i) => renderWidget(id, i, false))}
              </div>
            ) : (
              <div className="dash-bands">
                {bands.map((band, bi) =>
                  band.kind === 'full' ? (
                    <div key={`f-${band.id}`} className="dash-band-full">
                      {renderWidget(band.id, widgetIdx++, true)}
                    </div>
                  ) : (
                    <div key={`c-${bi}`} className="dash-masonry">
                      <div className="dash-col" data-dash-col="left">
                        {band.left.map((id) => renderWidget(id, widgetIdx++, true))}
                      </div>
                      <div className="dash-col" data-dash-col="right">
                        {band.right.map((id) => renderWidget(id, widgetIdx++, true))}
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        </DashCtx.Provider>
      )}

      <div className="sr-only" aria-live="polite">
        {announce}
      </div>

      <CustomizeDashboardModal
        open={customizeOpen}
        onClose={closeCustomize}
        layout={layout}
        offWidgets={offWidgets}
        update={updateCustomize}
        onPreset={applyPreset}
        onReset={reset}
        onSave={saveCustomize}
        dirty={dirty}
      />
    </div>
  );
}
