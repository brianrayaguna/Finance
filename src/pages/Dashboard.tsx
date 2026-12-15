import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup } from 'framer-motion';
import { ChevronRight, LayoutDashboard, Plus, RotateCcw } from '../lib/glyphs';
import { useBooks, useToday } from '../hooks/useApp';
import { useReminders } from '../hooks/useReminders';
import { useData } from '../store/data';
import { confirm, markReminderRead, toast, usePrefs, useUI } from '../store/ui';
import { monthlySeries, periodFlow, positionAt } from '../accounting/reports';
import { addMonths, endOfMonth, formatDate, startOfMonth } from '../lib/format';
import { useLayer } from '../lib/layers';
import { defaultLayout, moveWidget, packSpans, presetLayout, sizeOf, PRESETS, type DashLayout, type PresetId, type WidgetId } from '../app/dashboardLayout';
import { disabledWidgetIds } from '../app/nav';
import { PageHeader } from '../components/layout/Page';
import { Button, EmptyState, IconTile } from '../components/ui/primitives';
import { MonthSwitcher } from '../components/ui/MonthSwitcher';
import { DashCtx, type DashData } from '../components/dashboard/common';
import { WIDGETS, widgetSettings } from '../components/dashboard/registry';
import { EditBar, GallerySheet, WidgetFrame, useWidgetDrag } from '../components/dashboard/Customize';

const sameLayout = (a: DashLayout, b: DashLayout) => JSON.stringify(a) === JSON.stringify(b);

/** Hal yang butuh tindakan sekarang: jatuh tempo, anggaran terlampaui, masalah integritas. */
function AttentionStrip() {
  const { unreadItems } = useReminders();
  if (unreadItems.length === 0) return null;
  const shown = [...unreadItems].sort((a, b) => Number(b.tone === 'neg') - Number(a.tone === 'neg')).slice(0, 3);
  const rest = unreadItems.length - shown.length;
  return (
    <section className="attention" aria-label="Perlu perhatian">
      <ul className="attention-list">
        {shown.map((r) => (
          <li key={r.id}>
            <Link to={r.to} className={`attention-item tone-${r.tone}`} onClick={() => markReminderRead(r.id)}>
              <IconTile icon={r.icon} color={r.tone === 'neg' ? 'var(--neg)' : 'var(--warn)'} size="sm" />
              <span className="attention-text">
                <span className="attention-title">{r.title}</span>
                <span className="attention-detail">
                  {r.when ? `${r.when.charAt(0).toUpperCase()}${r.when.slice(1)}, ` : ''}
                  {r.detail}
                </span>
              </span>
              <ChevronRight aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="attention-more">+{rest} pengingat lain di lonceng bilah atas</p>}
    </section>
  );
}

/** Lebar isi elemen, diperbarui saat ukurannya berubah (sidebar diciutkan, jendela diubah). */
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
  const b = useBooks();
  const today = useToday();
  const profile = useData((s) => s.data.profile);
  const saved = usePrefs((s) => s.dashboard);
  const setLayout = usePrefs((s) => s.setLayout);
  const compact = usePrefs((s) => s.compactNumbers);
  const disabledMods = usePrefs((s) => s.nav.disabledModules);
  const offWidgets = useMemo(() => disabledWidgetIds(disabledMods ?? []), [disabledMods]);
  const dashMonth = useUI((s) => s.dashMonth);
  const setDashMonth = useUI((s) => s.setDashMonth);
  const month = dashMonth ?? today.slice(0, 7);
  const setMonth = (m: string) => setDashMonth(m === today.slice(0, 7) ? null : m);
  const [draft, setDraft] = useState<DashLayout | null>(null);
  const [gallery, setGallery] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [dashRef, width] = useWidth<HTMLDivElement>();

  const editing = draft !== null;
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

  const isCurrent = month === today.slice(0, 7);
  // Bulan berjalan dibandingkan dengan tanggal yang sama bulan lalu (bukan bulan penuh) agar tren tidak tampak anjlok.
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

  /* ───────── mode sesuaikan ───────── */

  const update = useCallback((fn: (l: DashLayout) => DashLayout) => setDraft((d) => (d ? fn(d) : d)), []);
  const say = (id: WidgetId, order: WidgetId[]) => setAnnounce(`${WIDGETS[id].title} di posisi ${order.indexOf(id) + 1} dari ${order.length}`);

  const applyOrder = (id: WidgetId, next: WidgetId[]) => {
    layoutRef.current = { ...layoutRef.current, order: next };
    setDraft(layoutRef.current);
    say(id, next);
  };

  // tata letak terbaru untuk seret-lepas (beberapa gerakan bisa terjadi sebelum render ulang)
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const { dragId, start } = useWidgetDrag((id, target, after) => {
    const l = layoutRef.current;
    const next = moveWidget(l.order, id, target, after);
    if (next === l.order) return false;
    applyOrder(id, next);
    return true;
  });

  // Elemen yang dipindah React di DOM kehilangan fokus — kembalikan ke pegangan widget (atau bilah sunting).
  const focusGrip = (id?: WidgetId) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = id ? document.querySelector<HTMLElement>(`[data-widget="${id}"] .w-grip`) : null;
        (el ?? document.querySelector<HTMLElement>('.dash-editbar button'))?.focus();
      }),
    );

  const stepTo = (id: WidgetId, index: number) => {
    const l = layoutRef.current;
    const rest = l.order.filter((x) => x !== id);
    const visRest = rest.filter((x) => !!WIDGETS[x]?.Component && !offWidgets.has(x));
    const anchor = visRest[index];
    const insertAt = anchor ? rest.indexOf(anchor) : rest.length;
    const next = [...rest.slice(0, insertAt), id, ...rest.slice(insertAt)];
    if (next.every((x, k) => x === l.order[k])) return;
    applyOrder(id, next);
    focusGrip(id);
  };

  const hide = (id: WidgetId) => {
    const o = layoutRef.current.order;
    const i = o.indexOf(id);
    const neighbor = o[i + 1] ?? o[i - 1];
    update((l) => ({ ...l, order: l.order.filter((x) => x !== id) }));
    setAnnounce(`${WIDGETS[id].title} disembunyikan — tambahkan lagi dari galeri`);
    focusGrip(neighbor);
  };

  // Meninggalkan dasbor saat menyunting (klik menu, palet) menyimpan perubahan alih-alih membuangnya.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(
    () => () => {
      const d = draftRef.current;
      if (d && !sameLayout(d, usePrefs.getState().dashboard)) {
        usePrefs.getState().setLayout(() => d);
        toast('Perubahan tata letak dasbor disimpan', { tone: 'success' });
      }
    },
    [],
  );

  const startEdit = () => setDraft(structuredClone(saved));

  // ?sesuaikan=1 (dari palet perintah) langsung membuka mode sesuaikan
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('sesuaikan') !== '1') return;
    setParams({}, { replace: true });
    setDraft((d) => d ?? structuredClone(usePrefs.getState().dashboard));
  }, [params, setParams]);
  const closeEdit = () => {
    setDraft(null);
    setGallery(false);
  };
  const done = () => {
    if (draft && !sameLayout(draft, saved)) setLayout(() => draft);
    closeEdit();
  };
  const cancel = async () => {
    if (draft && !sameLayout(draft, saved)) {
      const ok = await confirm({ title: 'Batalkan perubahan tata letak?', message: 'Susunan, ukuran, dan pengaturan panel kembali seperti sebelum disesuaikan.', confirmLabel: 'Batalkan perubahan', tone: 'danger' });
      if (!ok) return;
    }
    closeEdit();
  };
  useLayer(editing && !gallery, () => {
    void cancel();
  });
  const applyPreset = (p: PresetId) => {
    setDraft(presetLayout(p));
    setAnnounce(`Tata letak ${PRESETS[p].name} diterapkan`);
  };
  const reset = () => {
    setDraft(defaultLayout());
    setAnnounce('Tata letak bawaan dipulihkan');
  };
  const onAdded = (id: WidgetId) => {
    setAnnounce(`${WIDGETS[id].title} ditambahkan di akhir dasbor`);
    window.setTimeout(() => document.querySelector(`[data-widget="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
  };

  const entity = profile.entityName?.trim() || 'Keuangan pribadi';
  const dirty = !!draft && !sameLayout(draft, saved);

  return (
    <div className={`dash${editing ? ' editing' : ''}`} ref={dashRef}>
      <PageHeader
        className="dash-head"
        title="Ringkasan"
        subtitle={`${entity}, posisi per ${formatDate(asOf, 'long')}`}
        toolbar={<MonthSwitcher value={month} onChange={setMonth} />}
      />

      <AnimatePresence>{editing && <EditBar dirty={dirty} onGallery={() => setGallery(true)} onCancel={cancel} onDone={done} />}</AnimatePresence>

      {!editing && <AttentionStrip />}

      <DashCtx.Provider value={ctx}>
        {visibleOrder.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={LayoutDashboard}
              title="Dasbor kosong"
              text="Semua panel disembunyikan. Tambahkan panel yang Anda perlukan atau kembalikan tata letak bawaan."
              action={
                <div className="row justify-center">
                  <Button
                    variant="primary"
                    icon={Plus}
                    onClick={() => {
                      if (!editing) startEdit();
                      setGallery(true);
                    }}
                  >
                    Tambah panel
                  </Button>
                  <Button icon={RotateCcw} onClick={() => (editing ? reset() : setLayout(() => defaultLayout()))}>
                    Tata letak bawaan
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <LayoutGroup>
            {/* Widget masuk bergiliran lewat CSS ([data-enter] di WidgetFrame), bukan variants framer. */}
            <div className="dash-grid" key={month}>
              {visibleOrder.map((id, i) => {
                const W = WIDGETS[id].Component;
                return (
                  <WidgetFrame
                    key={id}
                    id={id}
                    layout={layout}
                    editing={editing}
                    dragging={dragId === id}
                    span={spans[i]}
                    index={i}
                    count={visibleOrder.length}
                    onGrip={(e) => start(id, e)}
                    update={update}
                    onStep={stepTo}
                    onHide={hide}
                  >
                    <W settings={widgetSettings(id, layout.settings[id])} size={sizeOf(layout, id)} layout={layout} />
                  </WidgetFrame>
                );
              })}
            </div>
          </LayoutGroup>
        )}
      </DashCtx.Provider>

      <div className="sr-only" aria-live="polite">
        {announce}
      </div>

      {editing && (
        <GallerySheet
          open={gallery}
          onClose={() => setGallery(false)}
          layout={layout}
          offWidgets={offWidgets}
          update={update}
          onAdded={onAdded}
          onPreset={applyPreset}
          onReset={reset}
        />
      )}
    </div>
  );
}
