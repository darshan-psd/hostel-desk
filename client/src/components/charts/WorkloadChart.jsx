import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ChartTooltip from './ChartTooltip.jsx';

// Fixed categorical order, validated for colour-vision deficiency; a legend and tooltip name every segment.
const WORKLOAD_SERIES = [
  { key: 'waiting', name: 'Assigned / accepted', color: '#257de0' },
  { key: 'inProgress', name: 'In progress', color: '#f47230' },
  { key: 'awaitingReview', name: 'Awaiting review', color: '#6a4ce2' },
];

/** Open work per staff member, stacked by stage. */
export default function WorkloadChart({ data }) {
  const rows = (data ?? []).filter((row) => row.waiting + row.inProgress + row.awaitingReview > 0);
  if (!rows.length) return <EmptyState compact title="No open assignments" description="Staff workload appears here once complaints are assigned." />;
  const height = Math.max(120, rows.length * 34 + 8);
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
        {WORKLOAD_SERIES.map((series) => (
          <li key={series.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: series.color }} aria-hidden="true" />
            {series.name}
          </li>
        ))}
      </ul>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={10}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} interval={0} />
            <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip />} />
            {WORKLOAD_SERIES.map((series, index) => (
              <Bar
                key={series.key}
                dataKey={series.key}
                name={series.name}
                stackId="work"
                fill={series.color}
                stroke="#ffffff"
                strokeWidth={2}
                barSize={14}
                radius={index === WORKLOAD_SERIES.length - 1 ? [0, 4, 4, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
