import { reportsApi } from '@/api/reports.api.js';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import { Card } from '@/components/ui/Card.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Bars, TimeLines } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, SimpleTable } from '../components/ReportUI.jsx';
import { SERIES, fmtDate, fmtHours, fmtNum, useReport } from '../reportUtils.js';

export default function MaintenanceReportsPage() {
  const report = useReport((filters, { signal }) => reportsApi.maintenance(filters, { signal }));
  const { data, loading, error, reload, filters, apply } = report;
  const cats = data?.categories ?? [];
  const chart = { loading, error, onRetry: reload };

  return (
    <ReportPage title="Maintenance Reports" description="Category-wise maintenance requests" reportType="maintenance" report={report} period={data?.period}>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Totals">
        {[['Total requests', data?.totals.total], ['Completed', data?.totals.resolved], ['Pending', data?.totals.open], ['Recurring reports', data?.totals.recurring]].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{loading && !data ? <Skeleton className="h-8 w-14" /> : value ?? 0}</p>
          </Card>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Requests by category" info="Completed vs pending · click to filter" {...chart} empty={!cats.length}>
          <Bars data={cats} horizontal onSelect={(c) => apply({ ...filters, categoryId: String(c.id) })}
            series={[{ key: 'resolved', name: 'Completed', color: SERIES[5], stackId: 'c' }, { key: 'open', name: 'Pending', color: SERIES[1], stackId: 'c' }]} />
        </ChartCard>
        <ChartCard title="Monthly maintenance trend" info="12 months ending with the selected period" {...chart} empty={!data?.monthly.some((m) => m.submitted || m.completed)}
          table={{ columns: [{ key: 'month', label: 'Month' }, { key: 'submitted', label: 'Requests', align: 'right' }, { key: 'completed', label: 'Completed', align: 'right' }], rows: data?.monthly ?? [], rowKey: (r) => r.month }}>
          <TimeLines data={data?.monthly ?? []} xKey="month" granularity="month"
            series={[{ key: 'submitted', name: 'Requests', color: SERIES[0] }, { key: 'completed', name: 'Completed', color: SERIES[5] }]} />
        </ChartCard>
      </div>

      <ChartCard title="Category-wise statistics" {...chart} empty={!cats.length}>
        <SimpleTable rows={cats} columns={[
          { key: 'name', label: 'Category' },
          { key: 'total', label: 'Requests', align: 'right' },
          { key: 'resolved', label: 'Completed', align: 'right' },
          { key: 'open', label: 'Pending', align: 'right' },
          { key: 'high_priority', label: 'High / emergency', align: 'right' },
          { key: 'recurring_locations', label: 'Recurring locations', align: 'right' },
          { key: 'avg_resolution_hours', label: 'Avg completion', align: 'right', render: (r) => fmtHours(r.avg_resolution_hours) },
          { key: 'resolution_rate', label: 'Completion %', align: 'right', render: (r) => fmtNum(r.resolution_rate, '%') },
        ]} />
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Recurring issues"
          info={data ? `Same category reported ${data.criteria.recurring.minCount}+ times at one ${data.criteria.recurring.level} in the period` : undefined}
          {...chart} empty={!data?.recurring.length} emptyText="No recurring issues in this period.">
          <SimpleTable rows={data?.recurring ?? []} rowKey={(r) => `${r.location}-${r.category}`} columns={[
            { key: 'location', label: 'Location' }, { key: 'category', label: 'Category' },
            { key: 'total', label: 'Reports', align: 'right' }, { key: 'open', label: 'Open', align: 'right' },
            { key: 'last_reported', label: 'Last reported', render: (r) => fmtDate(r.last_reported) },
          ]} />
        </ChartCard>
        <ChartCard title="Frequently reported locations" info="Top 10 rooms" {...chart} empty={!data?.locations.length}>
          <SimpleTable rows={data?.locations ?? []} rowKey={(r) => r.location} columns={[
            { key: 'location', label: 'Room' }, { key: 'total', label: 'Complaints', align: 'right' }, { key: 'top_issue', label: 'Most common issue' },
          ]} />
        </ChartCard>
      </div>

      <ChartCard title="Open high-priority issues" info="High and emergency complaints still open" {...chart} empty={!data?.highPriority.length} emptyText="No open high-priority issues.">
        <SimpleTable rows={data?.highPriority ?? []} columns={[
          { key: 'ticket_id', label: 'Ticket' }, { key: 'category_name', label: 'Category' }, { key: 'location', label: 'Location' },
          { key: 'priority', label: 'Priority', render: (r) => <PriorityBadge priority={r.priority} size="sm" /> },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} size="sm" /> },
          { key: 'created_at', label: 'Raised', render: (r) => fmtDate(r.created_at) },
          { key: 'is_overdue', label: 'Overdue', render: (r) => (r.is_overdue ? <span className="font-medium text-red-700">Yes</span> : 'No') },
        ]} />
      </ChartCard>
    </ReportPage>
  );
}
