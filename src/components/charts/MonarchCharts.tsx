/*
 * Grafik SVG sinkron bergaya Monarch iOS.
 * Dirender pada frame pertama tanpa jeda tunda (menghindari kotak abu-abu kosong saat masuk halaman)
 * dengan dukungan pointer/sentuh untuk scrubbing dan pemilihan periode.
 */
import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { formatMoney } from '../../lib/format';
import { usePrefs } from '../../store/ui';

export interface AreaPoint {
  date: string;
  label: string;
  value: number;
}

interface MonarchAreaChartProps {
  data: AreaPoint[];
  color?: string;
  /** Menampilkan garis putus-putus acuan di nilai awal */
  baseline?: boolean;
  /** Mode full-bleed tanpa padding horizontal untuk hero Akun/Dasbor */
  bleed?: boolean;
  /** Rasio tinggi relatif (compact = widget dasbor, tall = hero akun) */
  variant?: 'compact' | 'hero';
  /** Callback saat pengguna menyentuh/menggeser titik pada grafik */
  onScrub?: (point: AreaPoint | null) => void;
  ariaLabel?: string;
}

export function MonarchAreaChart({
  data,
  color = 'var(--chart-nw)',
  baseline = true,
  bleed = false,
  variant = 'hero',
  onScrub,
  ariaLabel = 'Grafik perkembangan saldo',
}: MonarchAreaChartProps) {
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const gradId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const W = 360;
  const H = variant === 'compact' ? 116 : 152;
  const padTop = 14;
  const padBottom = 14;
  const padX = bleed ? 0 : 4;

  const geom = useMemo(() => {
    if (!data.length) return null;
    const pts = data.length === 1 ? [data[0], data[0]] : data;
    const vals = pts.map((p) => p.value);
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (Math.abs(max - min) < 0.005) {
      const span = Math.max(Math.abs(max) * 0.15, 100_000);
      min -= span;
      max += span;
    } else {
      const pad = (max - min) * 0.12;
      min -= pad;
      max += pad;
    }
    const usableW = W - padX * 2;
    const usableH = H - padTop - padBottom;
    const coords = pts.map((p, i) => {
      const x = padX + (pts.length > 1 ? (i / (pts.length - 1)) * usableW : usableW / 2);
      const y = padTop + (1 - (p.value - min) / (max - min)) * usableH;
      return { x, y, point: p };
    });

    // Jalur halus berbasis kurva Catmull-Rom sederhana (monotonic feel)
    let lineD = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const cur = coords[i];
      const mx = ((prev.x + cur.x) / 2).toFixed(2);
      lineD += ` C ${mx} ${prev.y.toFixed(2)}, ${mx} ${cur.y.toFixed(2)}, ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
    }
    const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(2)} ${H} L ${coords[0].x.toFixed(2)} ${H} Z`;
    const baseY = coords[0].y;
    return { coords, lineD, areaD, baseY };
  }, [data, H, padX]);

  const pickAt = (e: PointerEvent<SVGSVGElement>) => {
    if (!geom || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(rel * (geom.coords.length - 1));
    setActiveIdx(idx);
    onScrub?.(geom.coords[idx]?.point ?? null);
  };

  const clear = () => {
    setActiveIdx(null);
    onScrub?.(null);
  };

  if (!geom) {
    return <div className="mc-empty">Belum ada data grafik</div>;
  }

  const active = activeIdx !== null ? geom.coords[activeIdx] : null;
  const strokeStyle: CSSProperties = { '--mc-color': color } as CSSProperties;

  return (
    <div className={`mc-area${bleed ? ' is-bleed' : ''} is-${variant}`} style={strokeStyle}>
      {active && !onScrub && (
        <div className="mc-float-tip" aria-live="polite">
          <span className="mc-tip-date">{active.point.label}</span>
          <strong className="money-val">{hideAmounts ? '•••••' : formatMoney(active.point.value)}</strong>
        </div>
      )}
      <svg
        ref={svgRef}
        className="mc-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
        onPointerDown={pickAt}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'mouse') pickAt(e);
        }}
        onPointerUp={clear}
        onPointerLeave={clear}
        onPointerCancel={clear}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--mc-color)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--mc-color)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {baseline && (
          <line
            x1={0}
            y1={geom.baseY}
            x2={W}
            y2={geom.baseY}
            className="mc-baseline"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path d={geom.areaD} fill={`url(#${gradId})`} />
        <path d={geom.lineD} className="mc-line" fill="none" vectorEffect="non-scaling-stroke" />
        {active && (
          <>
            <line
              x1={active.x}
              y1={0}
              x2={active.x}
              y2={H}
              className="mc-cursor"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={active.x} cy={active.y} r="4.5" className="mc-dot" />
          </>
        )}
      </svg>
    </div>
  );
}

/* ───────── Grafik Batang Arus Kas & Drilldown ───────── */

export interface BarPeriodItem {
  key: string;
  label: string;
  shortLabel: string;
  income?: number;
  expense?: number;
  value?: number;
}

interface MonarchBarChartProps {
  items: BarPeriodItem[];
  mode: 'cashflow' | 'single';
  singleColor?: string;
  selectedKey?: string;
  onSelect?: (key: string) => void;
  ariaLabel?: string;
}

export function MonarchBarChart({
  items,
  mode,
  singleColor = 'var(--chart-exp)',
  selectedKey,
  onSelect,
  ariaLabel = 'Grafik batang periode',
}: MonarchBarChartProps) {
  const hideAmounts = usePrefs((s) => s.hideAmounts);
  const maxVal = useMemo(() => {
    let m = 0;
    for (const it of items) {
      if (mode === 'cashflow') m = Math.max(m, it.income ?? 0, it.expense ?? 0);
      else m = Math.max(m, it.value ?? 0);
    }
    return m > 0 ? m : 1;
  }, [items, mode]);

  const W = 360;
  const H = 176;
  const padTop = 18;
  const padBottom = 28;
  const padLeft = 8;
  const padRight = hideAmounts ? 8 : 42;
  const plotH = H - padTop - padBottom;
  const plotW = W - padLeft - padRight;
  const slotW = items.length > 0 ? plotW / items.length : plotW;

  const gridTicks = [0.25, 0.5, 0.75, 1];
  const colorStyle: CSSProperties = { '--mc-single': singleColor } as CSSProperties;

  return (
    <div className="mc-bar-wrap" style={colorStyle}>
      <svg
        className="mc-bar-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
      >
        {gridTicks.map((t) => {
          const y = padTop + (1 - t) * plotH;
          return (
            <g key={t}>
              <line x1={padLeft} y1={y} x2={W - padRight} y2={y} className="mc-grid" />
              {(t === 0.5 || t === 1) && !hideAmounts && (
                <text x={W - 4} y={y + 3} textAnchor="end" className="mc-axis-num">
                  {formatMoney(maxVal * t, { compact: true, symbol: false })}
                </text>
              )}
            </g>
          );
        })}
        <line x1={padLeft} y1={padTop + plotH} x2={W - padRight} y2={padTop + plotH} className="mc-axis-base" />

        {items.map((it, i) => {
          const cx = padLeft + slotW * i + slotW / 2;
          const isSelected = !selectedKey || it.key === selectedKey;
          const dimmed = !!selectedKey && !isSelected;

          if (mode === 'cashflow') {
            const bw = Math.min(18, Math.max(8, slotW * 0.28));
            const gap = 3;
            const incH = Math.max(it.income ? 3 : 0, ((it.income ?? 0) / maxVal) * plotH);
            const expH = Math.max(it.expense ? 3 : 0, ((it.expense ?? 0) / maxVal) * plotH);
            return (
              <g
                key={it.key}
                className={`mc-bar-slot${isSelected ? ' is-selected' : ''}${dimmed ? ' is-dim' : ''}`}
                onClick={() => onSelect?.(it.key)}
              >
                <rect x={padLeft + slotW * i} y={0} width={slotW} height={H} fill="transparent" />
                {isSelected && (
                  <rect
                    x={cx - bw - gap / 2 - 4}
                    y={padTop - 4}
                    width={bw * 2 + gap + 8}
                    height={plotH + 4}
                    rx="8"
                    className="mc-slot-bg"
                  />
                )}
                {incH > 0 && (
                  <rect
                    x={cx - bw - gap / 2}
                    y={padTop + plotH - incH}
                    width={bw}
                    height={incH}
                    rx="4"
                    className="mc-bar-inc"
                  />
                )}
                {expH > 0 && (
                  <rect
                    x={cx + gap / 2}
                    y={padTop + plotH - expH}
                    width={bw}
                    height={expH}
                    rx="4"
                    className="mc-bar-exp"
                  />
                )}
                <text x={cx} y={H - 8} textAnchor="middle" className={`mc-axis-lbl${isSelected ? ' is-on' : ''}`}>
                  {it.shortLabel}
                </text>
              </g>
            );
          }

          const bw = Math.min(28, Math.max(12, slotW * 0.44));
          const valH = Math.max(it.value ? 3 : 0, ((it.value ?? 0) / maxVal) * plotH);
          return (
            <g
              key={it.key}
              className={`mc-bar-slot${isSelected ? ' is-selected' : ''}${dimmed ? ' is-dim' : ''}`}
              onClick={() => onSelect?.(it.key)}
            >
              <rect x={padLeft + slotW * i} y={0} width={slotW} height={H} fill="transparent" />
              {valH > 0 && (
                <rect
                  x={cx - bw / 2}
                  y={padTop + plotH - valH}
                  width={bw}
                  height={valH}
                  rx="5"
                  className="mc-bar-single"
                />
              )}
              <text x={cx} y={H - 8} textAnchor="middle" className={`mc-axis-lbl${isSelected ? ' is-on' : ''}`}>
                {it.shortLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ───────── Grafik Perbandingan Pengeluaran Bulanan (Dasbor) ───────── */

export interface SpendingComparePoint {
  day: number;
  current: number | null;
  previous: number;
}

export function MonarchSpendingChart({
  data,
  ariaLabel = 'Perbandingan pengeluaran bulan ini dan bulan lalu',
}: {
  data: SpendingComparePoint[];
  ariaLabel?: string;
}) {
  const gradId = useId();
  const W = 360;
  const H = 112;
  const padTop = 10;
  const padBottom = 10;

  const geom = useMemo(() => {
    if (!data.length) return null;
    let max = 0;
    for (const d of data) {
      max = Math.max(max, d.previous, d.current ?? 0);
    }
    if (max <= 0) max = 100_000;
    const usableH = H - padTop - padBottom;
    const xOf = (i: number) => (data.length > 1 ? (i / (data.length - 1)) * W : W / 2);
    const yOf = (v: number) => padTop + (1 - v / max) * usableH;

    const prevPts = data.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.previous).toFixed(1)}`).join(' ');
    const curCoords: { x: number; y: number }[] = [];
    data.forEach((d, i) => {
      if (d.current !== null) curCoords.push({ x: xOf(i), y: yOf(d.current) });
    });
    const curLine = curCoords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const curArea =
      curCoords.length > 1
        ? `${curLine} L ${curCoords[curCoords.length - 1].x.toFixed(1)} ${H} L ${curCoords[0].x.toFixed(1)} ${H} Z`
        : '';
    const lastCur = curCoords[curCoords.length - 1];
    return { prevPts, curLine, curArea, lastCur };
  }, [data]);

  if (!geom) return null;

  return (
    <div className="mc-area is-compact is-bleed">
      <svg className="mc-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-nw)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--chart-nw)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <polyline points={geom.prevPts} fill="none" className="mc-prev-line" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        {geom.curArea && <path d={geom.curArea} fill={`url(#${gradId})`} />}
        {geom.curLine && <path d={geom.curLine} fill="none" className="mc-cur-line" vectorEffect="non-scaling-stroke" />}
        {geom.lastCur && <circle cx={geom.lastCur.x} cy={geom.lastCur.y} r="4" className="mc-cur-dot" />}
      </svg>
    </div>
  );
}
