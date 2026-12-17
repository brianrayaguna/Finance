/* Grafik berbasis recharts (±420 KB). Hanya dimuat lewat pembungkus lazy di ./Charts. */
import { useId } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from 'recharts';
import { ChartColumnBig } from '../../lib/glyphs';
import { compactNumber, formatMoney, isZero, niceTicks } from '../../lib/format';
import { useLessMotion } from './motion';
import { EmptyState } from '../ui/primitives';


const axisTick = { fill: 'var(--text-3)', fontSize: 12, fontWeight: 520, fontFamily: 'var(--font-sans)' };
const axisTickInverse = { ...axisTick, fill: 'rgba(245, 247, 242, 0.72)' };

function GlassTooltip({
  active,
  payload,
  label,
  rows,
}: {
  active?: boolean;
  payload?: { value: number; dataKey: string; color?: string; payload: Record<string, unknown> }[];
  label?: string;
  rows: { key: string; label: string; color: string }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tip">
      <div className="ct-title">{(p.full as string) ?? label}</div>
      {rows.map((r) => {
        const v = p[r.key] as number;
        if (v === undefined) return null;
        return (
          <div key={r.key} className="ct-row">
            <span className="dot" style={{ '--c': r.color } as React.CSSProperties} />
            <span className="grow">{r.label}</span>
            <strong className="num money-val">{formatMoney(v)}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function CashflowChart({
  data,
  height = 260,
  showNet = true,
}: {
  data: { label: string; full?: string; income: number; expense: number; net: number; partial?: boolean }[];
  height?: number;
  showNet?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const reduced = useLessMotion();
  const ticks = niceTicks(
    Math.min(...data.map((d) => Math.min(d.income, d.expense, showNet ? d.net : 0))),
    Math.max(...data.map((d) => Math.max(d.income, d.expense, showNet ? d.net : 0))),
  );
  // Bulan berjalan belum lengkap: batang dibuat pudar dan garis laba menuju titiknya putus-putus.
  const rows = data.map((d, i) => ({
    ...d,
    netDone: d.partial ? undefined : d.net,
    netNow: d.partial || data[i + 1]?.partial ? d.net : undefined,
  }));
  if (data.every((d) => isZero(d.income) && isZero(d.expense))) {
    return (
      <div className="chart-empty" style={{ '--h': `${height}px` } as React.CSSProperties}>
        <EmptyState compact heading="h3" icon={ChartColumnBig} title="Belum ada arus kas" text="Grafik terisi otomatis setelah Anda mencatat pemasukan atau pengeluaran." />
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={3} barCategoryGap="26%">
        <defs>
          <linearGradient id={`inc-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--chart-inc)" stopOpacity={1} />
            <stop offset="1" stopColor="var(--chart-inc)" stopOpacity={0.78} />
          </linearGradient>
          <linearGradient id={`exp-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--chart-exp)" stopOpacity={1} />
            <stop offset="1" stopColor="var(--chart-exp)" stopOpacity={0.78} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="0" />
        <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} dy={6} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={52} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} tickFormatter={(v: number) => (v < 0 ? '−' : '') + compactNumber(Math.abs(v))} />
        <ReferenceLine y={0} stroke="var(--line-2)" />
        <Tooltip
          cursor={{ fill: 'var(--fill)', radius: 8 } as object}
          content={(p) => (
            <GlassTooltip
              {...(p as object)}
              rows={[
                { key: 'income', label: 'Pemasukan', color: 'var(--chart-inc)' },
                { key: 'expense', label: 'Pengeluaran', color: 'var(--chart-exp)' },
                ...(showNet ? [{ key: 'net', label: 'Arus kas bersih', color: 'var(--chart-net)' }] : []),
              ]}
            />
          )}
        />
        <Bar dataKey="income" fill={`url(#inc-${id})`} radius={[5, 5, 2, 2]} maxBarSize={20} isAnimationActive={!reduced} animationDuration={800} animationEasing="ease-out">
          {rows.map((d) => (
            <Cell key={d.label} fillOpacity={d.partial ? 0.45 : 1} />
          ))}
        </Bar>
        <Bar dataKey="expense" fill={`url(#exp-${id})`} radius={[5, 5, 2, 2]} maxBarSize={20} isAnimationActive={!reduced} animationDuration={800} animationBegin={90} animationEasing="ease-out">
          {rows.map((d) => (
            <Cell key={d.label} fillOpacity={d.partial ? 0.45 : 1} />
          ))}
        </Bar>
        {showNet && (
          <Line
            type="monotone"
            dataKey="netDone"
            stroke="var(--chart-net)"
            strokeWidth={2.2}
            dot={{ r: 3, fill: 'var(--surface)', stroke: 'var(--chart-net)', strokeWidth: 2 }}
            activeDot={{ r: 5, strokeWidth: 2, fill: 'var(--surface)' }}
            isAnimationActive={!reduced}
            animationDuration={900}
          />
        )}
        {showNet && rows.some((d) => d.partial) && (
          <Line
            type="monotone"
            dataKey="netNow"
            stroke="var(--chart-net)"
            strokeWidth={2}
            strokeDasharray="4 4"
            strokeOpacity={0.7}
            dot={(p: { cx?: number; cy?: number; payload?: { partial?: boolean }; index?: number }) =>
              p.payload?.partial && p.cx != null && p.cy != null ? (
                <circle key={`np-${p.index}`} cx={p.cx} cy={p.cy} r={3} fill="var(--surface)" stroke="var(--chart-net)" strokeWidth={2} strokeDasharray="2 2" />
              ) : (
                <g key={`np-${p.index}`} />
              )
            }
            activeDot={false}
            isAnimationActive={!reduced}
            animationDuration={900}
            legendType="none"
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function TrendArea({
  data,
  dataKey,
  height = 120,
  color = 'var(--chart-nw)',
  showAxis,
  showYAxis,
  showZeroBaseline,
  label = 'Nilai',
  inverse,
}: {
  data: Record<string, number | string>[];
  dataKey: string;
  height?: number;
  color?: string;
  showAxis?: boolean;
  showYAxis?: boolean;
  showZeroBaseline?: boolean;
  label?: string;
  /** Untuk grafik di atas latar gelap/berwarna (kartu utama) */
  inverse?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const reduced = useLessMotion();
  const values = data.map((d) => Number(d[dataKey]) || 0);
  const min = Math.min(...values, showZeroBaseline ? 0 : Infinity);
  const max = Math.max(...values, showZeroBaseline ? 0 : -Infinity);
  const pad = (max - min) * 0.15 || Math.abs(max) * 0.1 || 1;
  const ticks = showYAxis ? niceTicks(min, max) : undefined;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`ta-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity={inverse ? 0.24 : 0.22} />
            <stop offset="1" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        {showYAxis && <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="0" />}
        {showZeroBaseline && <ReferenceLine y={0} stroke="var(--line-2)" strokeDasharray="4 4" />}
        {showAxis && (
          <XAxis
            dataKey="label"
            tick={inverse ? axisTickInverse : axisTick}
            tickLine={false}
            axisLine={false}
            dy={4}
            padding={{ left: 10, right: 10 }}
            interval="preserveStartEnd"
          />
        )}
        {showYAxis && ticks ? (
          <YAxis
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            width={52}
            ticks={ticks}
            domain={[ticks[0], ticks[ticks.length - 1]]}
            tickFormatter={(v: number) => (v < 0 ? '−' : '') + compactNumber(Math.abs(v))}
          />
        ) : (
          <YAxis hide domain={max === min ? [min - 1, min + 5] : [min - pad, max + pad]} />
        )}
        <Tooltip
          cursor={{ stroke: inverse ? 'rgba(245, 247, 242, 0.35)' : 'var(--line-strong)', strokeWidth: 1, strokeDasharray: '3 3' }}
          content={(p) => <GlassTooltip {...(p as object)} rows={[{ key: dataKey, label, color: inverse ? 'var(--chart-nw)' : color }]} />}
        />
        <Area
          type="monotone"
          dataKey={dataKey}
          stroke={color}
          strokeWidth={2.2}
          fill={`url(#ta-${id})`}
          isAnimationActive={!reduced}
          animationDuration={900}
          activeDot={{ r: 4.5, strokeWidth: 2, stroke: inverse ? 'var(--brand-ink)' : 'var(--surface)', fill: color }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function SpendingComparisonChart({
  data,
  height = 205,
  currentLabel = 'Bulan ini',
  prevLabel = 'Bulan lalu',
  endLabel,
  hideXAxis,
}: {
  data: { label: string; full: string; current?: number; prev: number }[];
  height?: number;
  currentLabel?: string;
  prevLabel?: string;
  endLabel?: string;
  hideXAxis?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const reduced = useLessMotion();
  const vals = data.flatMap((d) => (d.current !== undefined ? [d.current, d.prev] : [d.prev]));
  const max = Math.max(0, ...vals);
  const ticks = niceTicks(0, max || 100_000);
  const lastCurIdx = data.reduce((acc, d, i) => (d.current !== undefined ? i : acc), -1);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`sc-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--chart-spend)" stopOpacity={0.34} />
            <stop offset="1" stopColor="var(--chart-spend)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="0" />
        <XAxis
          dataKey="label"
          hide={hideXAxis}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          dy={4}
          interval="preserveStartEnd"
          minTickGap={22}
        />
        <YAxis
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={52}
          ticks={ticks}
          domain={[ticks[0], ticks[ticks.length - 1]]}
          tickFormatter={(v: number) => compactNumber(Math.abs(v))}
        />
        <Tooltip
          cursor={{ stroke: 'var(--line-strong)', strokeWidth: 1, strokeDasharray: '3 3' }}
          content={(p) => (
            <GlassTooltip
              {...(p as object)}
              rows={[
                { key: 'current', label: currentLabel, color: 'var(--chart-spend)' },
                { key: 'prev', label: prevLabel, color: 'var(--chart-prev)' },
              ]}
            />
          )}
        />
        <Line
          type="linear"
          dataKey="prev"
          stroke="var(--chart-prev)"
          strokeWidth={1.8}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: 'var(--chart-prev)' }}
          isAnimationActive={!reduced}
          animationDuration={800}
        />
        <Area
          type="linear"
          dataKey="current"
          stroke="var(--chart-spend)"
          strokeWidth={2.4}
          fill={`url(#sc-${id})`}
          connectNulls={false}
          isAnimationActive={!reduced}
          animationDuration={900}
          dot={(p: { cx?: number; cy?: number; index?: number }) => {
            if (p.index !== lastCurIdx || p.cx == null || p.cy == null) return <g key={`cur-${p.index}`} />;
            const nearRight = lastCurIdx >= data.length - 5;
            return (
              <g key="cur-end">
                <circle cx={p.cx} cy={p.cy} r={3.5} fill="var(--surface)" stroke="var(--chart-spend)" strokeWidth={2.2} />
                {endLabel && (
                  <text
                    x={nearRight ? p.cx - 8 : p.cx + 8}
                    y={p.cy + 4}
                    textAnchor={nearRight ? 'end' : 'start'}
                    fill="var(--chart-spend)"
                    fontSize={11}
                    fontWeight={700}
                    fontFamily="var(--font-sans)"
                  >
                    {endLabel}
                  </text>
                )}
              </g>
            );
          }}
          activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'var(--surface)', fill: 'var(--chart-spend)' }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function Donut({
  data,
  size = 188,
  thickness = 22,
  center,
  onHover,
  active,
}: {
  data: { id: string; name: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  center?: React.ReactNode;
  onHover?: (id: string | null) => void;
  active?: string | null;
}) {
  const r = size / 2;
  const reduced = useLessMotion();
  return (
    <div className="donut" style={{ '--size': `${size}px` } as React.CSSProperties}>
      <PieChart width={size} height={size}>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx={r}
          cy={r}
          innerRadius={r - thickness}
          outerRadius={r - 2}
          paddingAngle={data.length > 1 ? 2.2 : 0}
          cornerRadius={5}
          stroke="none"
          startAngle={90}
          endAngle={-270}
          isAnimationActive={!reduced}
          animationDuration={800}
          onMouseLeave={() => onHover?.(null)}
        >
          {data.map((d) => (
            <Cell
              key={d.id}
              fill={d.color}
              opacity={active && active !== d.id ? 0.28 : 1}
              className="donut-slice"
              onMouseEnter={() => onHover?.(d.id)}
            />
          ))}
        </Pie>
      </PieChart>
      {center && <div className="donut-center">{center}</div>}
    </div>
  );
}
