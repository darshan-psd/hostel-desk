import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ChartTooltip from './ChartTooltip.jsx';

export const MAGNITUDE_COLOR = '#444ce7';

/**
 * Horizontal bars for comparing magnitude across categories (one hue).
 * Keeps the given order (sort beforehand for ranked lists).
 */
export default function BarList({ data, valueKey = 'total', labelKey = 'name', seriesName = 'Complaints', color = MAGNITUDE_COLOR, labelWidth = 140, onSelect }) {
  if (!data?.length || data.every((row) => !row[valueKey])) {
    return <EmptyState compact title="No data yet" description="This chart fills in as complaints are raised." />;
  }
  const height = Math.max(120, data.length * 34 + 8);
  return (
    <div style={{ height }} role="img" aria-label={data.map((row) => `${row[labelKey]}: ${row[valueKey]}`).join(', ')}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 0 }} barCategoryGap={10}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis
            type="category"
            dataKey={labelKey}
            width={labelWidth}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: '#475569' }}
            interval={0}
          />
          <Tooltip cursor={{ fill: '#f1f5f9' }} content={<ChartTooltip />} />
          <Bar
            dataKey={valueKey}
            name={seriesName}
            fill={color}
            radius={[0, 4, 4, 0]}
            barSize={14}
            label={{ position: 'right', fontSize: 12, fill: '#334155' }}
            onClick={onSelect ? (entry) => onSelect(entry.payload ?? entry) : undefined}
            cursor={onSelect ? 'pointer' : undefined}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
