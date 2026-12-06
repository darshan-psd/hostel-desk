import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartTooltip from '@/components/charts/ChartTooltip.jsx';
import { SERIES } from '../reportUtils.js';

const RAMP = ['#eef4fd', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const AXIS = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: '#64748b' } };
const GRID = <CartesianGrid vertical={false} stroke="#e7e7e7" />;

/**
 * Report charts. Colours come from the validated categorical palette in a
 * fixed order (colour follows the entity, never its rank); severity uses the
 * reserved status colours; magnitude uses one blue ramp. Every multi-series
 * chart has a legend, and every ChartCard offers a table view, so identity
 * never relies on colour alone.
 */
export function Legend({ items }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className={item.line ? 'h-0.5 w-4 rounded-full' : 'size-2.5 rounded-sm'} style={{ backgroundColor: item.color }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

const bucketLabel = (granularity) => (value) => {
  if (!value) return '';
  const d = new Date(`${value.length === 7 ? `${value}-01` : value}T00:00:00`);
  return granularity === 'month' || value.length === 7
    ? d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

/** Lines over time on one shared axis. series: [{ key, name, color }] */
export function TimeLines({ data, series, xKey = 'bucket', granularity, height = 260, valueFormatter }) {
  const fmt = bucketLabel(granularity);
  return (
    <div>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.color, line: true }))} />}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            {GRID}
            <XAxis dataKey={xKey} tickFormatter={fmt} minTickGap={16} {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} />
            <Tooltip content={<ChartTooltip labelFormatter={fmt} valueFormatter={valueFormatter} />} cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} />
            {series.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} connectNulls
                activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function VolumeArea({ data, granularity, height = 220 }) {
  const fmt = bucketLabel(granularity);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
          <defs>
            <linearGradient id="vol" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.35} />
              <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {GRID}
          <XAxis dataKey="bucket" tickFormatter={fmt} minTickGap={16} {...AXIS} />
          <YAxis allowDecimals={false} {...AXIS} />
          <Tooltip content={<ChartTooltip labelFormatter={fmt} />} cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} />
          <Area type="monotone" dataKey="submitted" name="Complaints raised" stroke={SERIES[0]} strokeWidth={2} fill="url(#vol)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Donut / pie with a value legend. items: [{ key, label, value, color }] */
export function Donut({ items, height = 220, inner = 62, onSelect, centerLabel = 'total' }) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const data = items.filter((i) => i.value > 0);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative shrink-0" style={{ height, width: height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" innerRadius={inner} outerRadius={height / 2 - 6} paddingAngle={data.length > 1 ? 1.5 : 0}
              stroke="#fff" strokeWidth={2} isAnimationActive={false} onClick={onSelect ? (d) => onSelect(d.payload ?? d) : undefined}
              className={onSelect ? 'cursor-pointer' : undefined}>
              {data.map((d) => <Cell key={d.key ?? d.label} fill={d.color} />)}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        {inner > 0 && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div><p className="text-2xl font-bold tabular-nums text-slate-900">{total}</p><p className="text-xs text-slate-500">{centerLabel}</p></div>
          </div>
        )}
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {items.map((i) => (
          <li key={i.key ?? i.label}>
            <button type="button" disabled={!onSelect || !i.value} onClick={() => onSelect?.(i)}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-0.5 text-left enabled:hover:bg-slate-50">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: i.color }} aria-hidden="true" />
              <span className="text-slate-600">{i.label}</span>
              <span className="ml-auto font-semibold tabular-nums text-slate-900">{i.value}</span>
              <span className="w-10 text-right text-xs tabular-nums text-slate-500">{total ? `${Math.round((i.value / total) * 100)}%` : '—'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Vertical (grouped or stacked) or horizontal bars. series: [{ key, name, color, stackId? }]
 * onSelect(row) enables click-to-filter.
 */
export function Bars({ data, series, nameKey = 'name', horizontal = false, height, onSelect, valueFormatter }) {
  const h = height ?? (horizontal ? Math.max(120, data.length * 34 + 20) : 260);
  const stacked = series.some((s) => s.stackId);
  return (
    <div>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />}
      <div style={{ height: h }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} barGap={2} barCategoryGap="22%"
            margin={{ top: 8, right: 16, bottom: 0, left: horizontal ? 8 : -16 }}>
            <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke="#e7e7e7" />
            {horizontal ? (
              <>
                <XAxis type="number" allowDecimals={false} {...AXIS} />
                <YAxis type="category" dataKey={nameKey} width={130} interval={0} {...AXIS} />
              </>
            ) : (
              <>
                <XAxis dataKey={nameKey} interval={0} tickFormatter={(v) => (String(v).length > 14 ? `${String(v).slice(0, 13)}…` : v)} {...AXIS} />
                <YAxis allowDecimals={false} {...AXIS} />
              </>
            )}
            <Tooltip content={<ChartTooltip valueFormatter={valueFormatter} />} cursor={{ fill: '#f1f5f9' }} />
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={s.stackId} maxBarSize={horizontal ? 18 : 36}
                radius={stacked && i < series.length - 1 ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}
                onClick={onSelect ? (entry) => onSelect(entry.payload ?? entry) : undefined} className={onSelect ? 'cursor-pointer' : undefined}>
                {s.colorBy && data.map((row) => <Cell key={row[nameKey]} fill={s.colorBy(row)} />)}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Day × hour heatmap (one sequential hue; the value is in each cell's tooltip and accessible label). */
export function Heatmap({ cells }) {
  const map = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.value]));
  const max = Math.max(1, ...cells.map((c) => c.value));
  const color = (v) => (v ? RAMP[Math.min(RAMP.length - 1, Math.ceil((v / max) * (RAMP.length - 1)))] : '#f4f4f5');
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="Complaints by day of week and hour" className="grid min-w-[640px] gap-0.5"
        style={{ gridTemplateColumns: '2.5rem repeat(24, minmax(0, 1fr))' }}>
        <div role="row" className="contents">
          <span role="columnheader" />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} role="columnheader" className="text-center text-[10px] text-slate-500">{h % 3 === 0 ? h : ''}</span>
          ))}
        </div>
        {DAYS.map((day, d) => (
          <div key={day} role="row" className="contents">
            <span role="rowheader" className="pr-1 text-xs leading-5 text-slate-500">{day}</span>
            {Array.from({ length: 24 }, (_, h) => {
              const v = map.get(`${d + 1}-${h}`) ?? 0;
              const label = `${day} ${String(h).padStart(2, '0')}:00 – ${v} complaint${v === 1 ? '' : 's'}`;
              return <span key={h} role="cell" title={label} aria-label={label} className="h-5 rounded-[3px] transition hover:ring-2 hover:ring-slate-400" style={{ backgroundColor: color(v) }} />;
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 text-[11px] text-slate-500">
        Fewer {RAMP.slice(1).map((c) => <span key={c} className="size-3 rounded-sm" style={{ backgroundColor: c }} />)} More
      </div>
    </div>
  );
}

/** Semicircular gauge for a percentage. */
export function Gauge({ value, label = 'Resolution rate', target }) {
  const v = value === null || value === undefined ? null : Math.max(0, Math.min(100, value));
  const r = 80;
  const arc = (pct) => {
    const a = Math.PI * (1 - pct / 100);
    return `M ${100 - r} 100 A ${r} ${r} 0 0 1 ${100 + r * Math.cos(a)} ${100 - r * Math.sin(a)}`;
  };
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 112" className="w-full max-w-[260px]" role="img" aria-label={`${label}: ${v === null ? 'not available' : `${v}%`}`}>
        <path d={arc(100)} fill="none" stroke="#e7e7e7" strokeWidth="16" strokeLinecap="round" />
        {v !== null && v > 0 && <path d={arc(v)} fill="none" stroke={SERIES[5]} strokeWidth="16" strokeLinecap="round" />}
        <text x="100" y="92" textAnchor="middle" className="fill-slate-900 text-[26px] font-bold">{v === null ? '—' : `${v}%`}</text>
        <text x="100" y="109" textAnchor="middle" className="fill-slate-500 text-[10px]">{label}</text>
      </svg>
      {target !== undefined && <p className="mt-1 text-xs text-slate-500">Attention threshold: {target}%</p>}
    </div>
  );
}
