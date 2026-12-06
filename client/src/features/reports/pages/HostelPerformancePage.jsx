import { AlertTriangle, ChevronRight } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import Badge from '@/components/ui/Badge.jsx';
import { Card } from '@/components/ui/Card.jsx';
import { Bars } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, SimpleTable } from '../components/ReportUI.jsx';
import { SERIES, fmtHours, fmtNum, useReport } from '../reportUtils.js';

const LEVELS = ['hostel', 'block', 'floor', 'room'];
const NEXT_FILTER = { hostel: 'hostelId', block: 'blockId', floor: 'floorId', room: 'roomId' };
const LEVEL_LABEL = { hostel: 'Hostel', block: 'Block', floor: 'Floor', room: 'Room' };
/** Drill level follows the location filters: hostel → block → floor → room. */
const levelOf = (f) => (f.floorId ? 'room' : f.blockId ? 'floor' : f.hostelId ? 'block' : 'hostel');

export default function HostelPerformancePage() {
  const report = useReport((filters, { signal }) => reportsApi.hostels({ ...filters, level: levelOf(filters) }, { signal }));
  const { data, loading, error, reload, filters, apply } = report;
  const level = levelOf(filters);
  const rows = data?.items ?? [];
  const flagged = rows.filter((r) => r.attention.length);

  const drill = (row) => {
    if (level === 'room') return;
    apply({ ...filters, [NEXT_FILTER[level]]: String(row.id) });
  };
  const crumbs = LEVELS.slice(0, LEVELS.indexOf(level) + 1);
  const goTo = (target) => {
    const keep = LEVELS.slice(0, LEVELS.indexOf(target)).map((l) => NEXT_FILTER[l]);
    apply({ ...filters, ...Object.fromEntries(['hostelId', 'blockId', 'floorId', 'roomId'].map((k) => [k, keep.includes(k) ? filters[k] : ''])) });
  };

  const columns = [
    { key: 'name', label: LEVEL_LABEL[level], render: (r) => (
      <span className="flex items-center gap-1.5 font-medium text-slate-900">
        {r.attention.length > 0 && <AlertTriangle className="size-4 text-amber-500" aria-label="Needs attention" />}
        {r.name}
        {level !== 'room' && <ChevronRight className="size-3.5 text-slate-400" aria-hidden="true" />}
      </span>
    ) },
    { key: 'total', label: 'Total', align: 'right' },
    { key: 'open', label: 'Pending', align: 'right' },
    { key: 'resolved', label: 'Resolved', align: 'right' },
    { key: 'critical', label: 'Critical', align: 'right' },
    { key: 'overdue', label: 'Overdue', align: 'right' },
    { key: 'avg_response_hours', label: 'Avg response', align: 'right', render: (r) => fmtHours(r.avg_response_hours) },
    { key: 'avg_resolution_hours', label: 'Avg resolution', align: 'right', render: (r) => fmtHours(r.avg_resolution_hours) },
    { key: 'resolution_rate', label: 'Resolution %', align: 'right', render: (r) => fmtNum(r.resolution_rate, '%') },
    { key: 'satisfaction', label: 'Satisfaction', align: 'right', render: (r) => fmtNum(r.satisfaction, '/5') },
    { key: 'per_100_residents', label: 'Per 100 residents', align: 'right', render: (r) => fmtNum(r.per_100_residents) },
    { key: 'top_issue', label: 'Most common issue' },
  ];

  return (
    <ReportPage title="Hostel Performance" description="Hostel-wise complaint performance" reportType="hostels" report={report} period={data?.period}>
      <nav aria-label="Drill-down" className="flex flex-wrap items-center gap-1 text-sm">
        {crumbs.map((c, i) => (
          <span key={c} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="size-3.5 text-slate-400" aria-hidden="true" />}
            {i < crumbs.length - 1 ? (
              <button type="button" onClick={() => goTo(c)} className="text-brand-700 hover:underline">{LEVEL_LABEL[c]}s</button>
            ) : <span className="font-semibold text-slate-900">{LEVEL_LABEL[c]}s</span>}
          </span>
        ))}
      </nav>

      {flagged.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/60 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="size-4" aria-hidden="true" />Requires administrative attention</p>
          <ul className="mt-2 space-y-1 text-sm text-amber-900">
            {flagged.map((r) => <li key={r.id}><span className="font-medium">{r.name}:</span> {r.attention.join(' · ')}</li>)}
          </ul>
          <p className="mt-2 text-xs text-amber-800">
            Thresholds: resolution below {data.thresholds.minResolutionRate}%, {data.thresholds.maxOverdue}+ overdue, average resolution above {data.thresholds.maxAvgResolutionHours} h, satisfaction below {data.thresholds.minSatisfaction}. Admins can change them in Email Report Settings.
          </p>
        </Card>
      )}

      <ChartCard title={`${LEVEL_LABEL[level]} comparison`} info={level === 'room' ? 'Rooms with complaints' : `Click a ${level} to drill down`} loading={loading} error={error} onRetry={reload} empty={!rows.length}>
        <Bars data={rows.slice(0, 15)} onSelect={level === 'room' ? undefined : drill}
          series={[{ key: 'total', name: 'Total', color: SERIES[0] }, { key: 'resolved', name: 'Resolved', color: SERIES[5] }, { key: 'overdue', name: 'Overdue', color: SERIES[7] }]} />
      </ChartCard>

      <ChartCard title={`${LEVEL_LABEL[level]}-wise statistics`} loading={loading} error={error} onRetry={reload} empty={!rows.length}>
        <SimpleTable columns={columns} rows={rows} onRowClick={level === 'room' ? undefined : drill} rowClass={(r) => (r.attention.length ? 'bg-amber-50/40' : '')} />
        {rows.some((r) => r.attention.length) && <p className="mt-3 flex items-center gap-1 text-xs text-slate-500"><Badge tone="amber" size="sm">!</Badge> Highlighted rows crossed an attention threshold.</p>}
      </ChartCard>
    </ReportPage>
  );
}
