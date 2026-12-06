import { reportsApi } from '@/api/reports.api.js';
import { Card } from '@/components/ui/Card.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Bars } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, SimpleTable } from '../components/ReportUI.jsx';
import { useReportsBase } from '../useReportFilters.js';
import { SERIES, fmtHours, fmtNum, useReport } from '../reportUtils.js';

export default function StaffPerformancePage() {
  const { isStaff } = useReportsBase();
  const report = useReport((filters, { signal }) => reportsApi.staff(filters, { signal }));
  const { data, loading, error, reload } = report;
  const rows = data?.items ?? [];
  const team = data?.team;
  const chart = { loading, error, onRetry: reload };

  return (
    <ReportPage title={isStaff ? 'My Performance' : 'Staff Performance'} description="Assignments made in the period"
      reportType={isStaff ? undefined : 'staff'} report={report} period={data?.period} hide={isStaff ? ['hostel', 'staff'] : []}>
      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Team summary">
        {[['Assigned', team?.assigned], ['Completed', team?.completed], ['Pending', team?.pending], ['Overdue', team?.overdue],
          ['Completion', fmtNum(team?.completion_rate, '%')], ['Current workload', team?.workload]].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{loading && !data ? <Skeleton className="h-7 w-12" /> : value ?? 0}</p>
          </Card>
        ))}
      </section>

      {!isStaff && (
        <div className="grid gap-4 lg:grid-cols-3">
          <ChartCard className="lg:col-span-2" title="Staff comparison" {...chart} empty={!rows.length}>
            <Bars data={rows.slice(0, 15)} series={[
              { key: 'assigned', name: 'Assigned', color: SERIES[0] }, { key: 'completed', name: 'Completed', color: SERIES[5] },
              { key: 'pending', name: 'Pending', color: SERIES[1] }, { key: 'overdue', name: 'Overdue', color: SERIES[7] },
            ]} />
          </ChartCard>
          <ChartCard title="Workload distribution" info="Open assignments right now" {...chart} empty={!rows.length}>
            <Bars horizontal data={[...rows].sort((a, b) => b.workload - a.workload).slice(0, 12)} series={[{ key: 'workload', name: 'Open assignments', color: SERIES[6] }]} />
          </ChartCard>
        </div>
      )}

      <ChartCard title={isStaff ? 'My work' : 'Individual performance'}
        info="Completion % excludes work re-assigned to someone else. SLA = completed by the complaint’s due time." {...chart} empty={!rows.length}
        emptyText="No assignments in this period.">
        <SimpleTable rows={rows} columns={[
          { key: 'name', label: 'Staff', render: (r) => <span className="whitespace-nowrap"><span className="font-medium text-slate-900">{r.name}</span><span className="block text-xs text-slate-500">{r.staff_code}{r.department ? ` · ${r.department}` : ''}</span></span> },
          { key: 'assigned', label: 'Assigned', align: 'right' },
          { key: 'completed', label: 'Completed', align: 'right' },
          { key: 'pending', label: 'Pending', align: 'right' },
          { key: 'overdue', label: 'Overdue', align: 'right' },
          { key: 'avg_response_hours', label: 'Avg response', align: 'right', render: (r) => fmtHours(r.avg_response_hours) },
          { key: 'avg_resolution_hours', label: 'Avg resolution', align: 'right', render: (r) => fmtHours(r.avg_resolution_hours) },
          { key: 'completion_rate', label: 'Completion', align: 'right', render: (r) => fmtNum(r.completion_rate, '%') },
          { key: 'sla_compliance', label: 'SLA', align: 'right', render: (r) => fmtNum(r.sla_compliance, '%') },
          { key: 'reopened', label: 'Reopened', align: 'right' },
          { key: 'satisfaction', label: 'Rating', align: 'right', render: (r) => fmtNum(r.satisfaction, '/5') },
          { key: 'workload', label: 'Workload', align: 'right' },
        ]} />
      </ChartCard>
    </ReportPage>
  );
}
