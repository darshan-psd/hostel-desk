import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ChartTooltip from './ChartTooltip.jsx';

// Validated with the data-viz palette checker (colour-vision-deficiency safe pair).
const TREND_SERIES = [
  { key: 'submitted', name: 'Raised', color: '#257de0' },
  { key: 'resolved', name: 'Resolved', color: '#008a17' },
];

const monthLabel = (value) => {
  const [year, month] = value.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

/** Raised vs resolved per month. Legend above the plot so identity never relies on colour alone. */
export default function TrendChart({ data, height = 260 }) {
  if (!data?.length || data.every((row) => !row.submitted && !row.resolved)) {
    return <EmptyState compact title="No complaints in this period" />;
  }
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
        {TREND_SERIES.map((series) => (
          <li key={series.key} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ backgroundColor: series.color }} aria-hidden="true" />
            {series.name}
          </li>
        ))}
      </ul>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={12} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
            <Tooltip content={<ChartTooltip labelFormatter={monthLabel} />} cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} />
            {TREND_SERIES.map((series) => (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                name={series.name}
                stroke={series.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
