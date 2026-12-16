import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FlaskConical, LayoutGrid, Plus, RotateCcw, Wallet } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { replaceData, useData } from '../store/data';
import { buildSampleData } from '../store/sample';
import { toast, usePrefs, useUI } from '../store/ui';
import { monthlySeries, periodFlow, positionAt } from '../accounting/reports';
import { addMonths, endOfMonth, startOfMonth } from '../lib/format';
import { defaultLayout, packSpans, presetLayout, sizeOf, PRESETS, type DashLayout, type PresetId, type WidgetId } from '../app/dashboardLayout';
import { disabledWidgetIds } from '../app/nav';
import { Button, EmptyState } from '../components/ui/primitives';
import { DashCtx, type DashData } from '../components/dashboard/common';
import { WIDGETS, widgetSettings } from '../components/dashboard/registry';
import { CustomizeDashboardModal, WidgetFrame } from '../components/dashboard/Customize';
import { GettingStartedCard } from '../components/onboarding/GettingStartedCard';

const sameLayout = (a: DashLayout, b: DashLayout) => JSON.stringify(a) === JSON.stringify(b);

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(1200);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const b = useBooks();
  const today = useToday();
  const profile = useData((s) => s.data.profile);
  const saved = usePrefs((s) => s.dashboard);
  const setLayout = usePrefs((s) => s.setLayout);
  const compact = usePrefs((s) => s.compactNumbers);
  const uiMode = usePrefs((s) => s.mode);
  const disabledMods = usePrefs((s) => s.nav.disabledModules);
  const offWidgets = useMemo(() => {
    const s = disabledWidgetIds(disabledMods ?? []);
    if (uiMode === 'simple') s.add('stock');
    return s;
  }, [disabledMods, uiMode]);
  const openTx = useUI((s) => s.openTx);
  const dashMonth = useUI((s) => s.dashMonth);
  const curMonth = today.slice(0, 7);
  const month = dashMonth ?? curMonth;
  const [draft, setDraft] = useState<DashLayout | null>(null);
  const [announce, setAnnounce] = useState('');
  const [dashRef, width] = useWidth<HTMLDivElement>();

  const customizeOpen = draft !== null;
  const layout = draft ?? saved;
  const visibleOrder = useMemo(
    () => layout.order.filter((id) => !!WIDGETS[id]?.Component && !offWidgets.has(id)),
    [layout.order, offWidgets],
  );
  const spans = useMemo(() => packSpans({ ...layout, order: visibleOrder }, width), [layout, visibleOrder, width]);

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
    () => ({ b, today, month, from, to, asOf, prevFrom, prevTo, isCurrent, prevEnd, prevFlow, series, startMonth, pos, prevPos, compact, width }),
    [b, today, month, from, to, asOf, prevFrom, prevTo, isCurrent, prevEnd, prevFlow, series, startMonth, pos, prevPos, compact, width],
  );

  const update = useCallback((fn: (l: DashLayout) => DashLayout) => setDraft((d) => (d ? fn(d) : d)), []);
  const openCustomize = () => setDraft(structuredClone(saved));
  const closeCustomize = () => setDraft(null);
  const saveCustomize = () => {
    if (draft && !sameLayout(draft, saved)) {
      setLayout(() => draft);
      toast('Tata letak dasbor diperbarui', { tone: 'success' });
    }
    setDraft(null);
  };
  const applyPreset = (p: PresetId) => {
    setDraft(presetLayout(p));
    setAnnounce(`Tata letak ${PRESETS[p].name} diterapkan`);
  };
  const reset = () => {
    setDraft(defaultLayout());
    setAnnounce('Tata letak bawaan dipulihkan');
  };

  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('sesuaikan') !== '1') return;
    setParams({}, { replace: true });
    setDraft((d) => d ?? structuredClone(usePrefs.getState().dashboard));
  }, [params, setParams]);

  const dirty = !!draft && !sameLayout(draft, saved);
  const isEmptyBook = b.data.transactions.length === 0;
  const firstName = profile.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Selamat datang kembali, ${firstName}!` : 'Selamat datang kembali!';

  const loadSample = () => {
    usePrefs.getState().set({ onboardingDismissed: true });
    replaceData(buildSampleData({ ...profile, onboarded: true }), 'Muat data contoh');
    toast('Data contoh dimuat', { tone: 'success' });
  };

  const isWideWidget = (id: WidgetId) => {
    if (id === 'kpi' && uiMode === 'accountant') return true;
    return sizeOf(layout, id) === 'xl';
  };
  const wideItems = useMemo(() => visibleOrder.filter(isWideWidget), [visibleOrder, layout, uiMode]);
  const colItems = useMemo(() => visibleOrder.filter((id) => !isWideWidget(id)), [visibleOrder, layout, uiMode]);
  const leftCol = useMemo(() => colItems.filter((_, i) => i % 2 === 0), [colItems]);
  const rightCol = useMemo(() => colItems.filter((_, i) => i % 2 === 1), [colItems]);

  const renderWidget = (id: WidgetId, idx: number, span = 12) => {
    const W = WIDGETS[id].Component;
    return (
      <WidgetFrame key={id} id={id} layout={layout} span={span} index={idx} onCustomize={openCustomize}>
        <W settings={widgetSettings(id, layout.settings[id])} size={sizeOf(layout, id)} layout={layout} />
      </WidgetFrame>
    );
  };

  return (
    <div className="dash" ref={dashRef}>
      <header className="dash-header">
        <h1 className="dash-greeting">{greeting}</h1>
        <Button size="sm" className="mn-customize-btn" icon={LayoutGrid} onClick={openCustomize}>
          Sesuaikan
        </Button>
      </header>

      {isEmptyBook ? (
        <div className="dash-empty-wrap">
          <GettingStartedCard />
          <section className="card dash-empty" aria-label="Mulai mencatat">
            <h2 className="dash-empty-title">Belum ada transaksi</h2>
            <p className="dash-empty-text">
              Tambah akun atau catat transaksi pertama agar anggaran, pengeluaran, dan tren kekayaan bersih tampil di sini.
            </p>
            <div className="dash-empty-actions">
              <Button variant="primary" icon={Plus} onClick={() => openTx({ type: 'expense' })}>
                Tambah transaksi
              </Button>
              <Button icon={Wallet} onClick={() => navigate('/dompet')}>
                Tambah akun
              </Button>
              <Button variant="ghost" icon={FlaskConical} onClick={loadSample}>
                Muat data contoh
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <DashCtx.Provider value={ctx}>
          {visibleOrder.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={LayoutGrid}
                title="Dasbor kosong"
                text="Semua panel disembunyikan. Aktifkan panel yang Anda perlukan atau pulihkan tata letak bawaan."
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
          ) : (
            <div className="dash-grid" key={month}>
              {wideItems.length > 0 && (
                <div className="dash-wide">
                  {wideItems.map((id, i) => renderWidget(id, i, spans[visibleOrder.indexOf(id)] ?? 12))}
                </div>
              )}

              <div className="dash-masonry">
                <div className="dash-col">
                  <GettingStartedCard />
                  {leftCol.map((id, i) => renderWidget(id, i * 2))}
                </div>
                <div className="dash-col">
                  {rightCol.map((id, i) => renderWidget(id, i * 2 + 1))}
                </div>
              </div>
            </div>
          )}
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
        update={update}
        onPreset={applyPreset}
        onReset={reset}
        onSave={saveCustomize}
        dirty={dirty}
      />
    </div>
  );
}
