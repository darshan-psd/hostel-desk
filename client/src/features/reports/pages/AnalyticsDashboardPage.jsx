import { useNavigate } from 'react-router-dom';
import {
  AlarmClock, CircleCheckBig, ClipboardList, Clock3, Gauge as GaugeIcon, GraduationCap, HardHat, Hourglass, Inbox, Percent,
  RotateCcw, Siren, Smile, TrendingUp, UserCheck, Wrench,
} from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { getErrorMessage } from '@/utils/errors.js';
import { Bars, Donut, Gauge, Heatmap, TimeLines, VolumeArea } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, KpiCard } from '../components/ReportUI.jsx';
import { useReportsBase } from '../useReportFilters.js';
import { SERIES, SEVERITY, fmtHours, groupStatuses, useReport } from '../reportUtils.js';

const ICONS = {
  total: ClipboardList, new: Inbox, pending: Hourglass, assigned: UserCheck, in_progress: Wrench, resolved: CircleCheckBig,
  reopened: RotateCcw, escalated: Siren, overdue: AlarmClock, students: GraduationCap, staff: HardHat,
  avg_response_hours: Clock3, avg_resolution_hours: TrendingUp, resolution_rate: Percent, satisfaction: Smile,
};
const PRIORITY_LABEL = { emergency: 'Emergency', high: 'High', medium: 'Medium', low: 'Low' };

export default function AnalyticsDashboardPage() {
  const navigate = useNavigate();
  const { home } = useReportsBase();
  const report = useReport((filters, { signal, fresh }) => reportsApi.dashboard({ ...filters, fresh: fresh ? 1 : undefined }, { signal }));
  const { data, loading, error, filters, apply, reload } = report;

  // KPI → complaint list, limited to the same period.
  const complaintsLink = (drill) => {
    if (!drill || !data) return undefined;
    const q = new URLSearchParams({ from: data.period.start, to: data.period.end, ...drill });
    if (filters.hostelId) q.set('hostelId', filters.hostelId);
    if (filters.categoryId) q.set('categoryId', filters.categoryId);
    return `${home}/complaints?${q}`;
  };
  const kpis = data?.kpis ?? Array.from({ length: 15 }, (_, i) => ({ key: `k${i}`, label: '…' }));
  const chart = { loading, error, onRetry: reload };
  const statusGroups = groupStatuses(data?.status);
  const trend = data?.trend.points ?? [];
  const noComplaints = !loading && data && data.summary.total === 0;

  return (
    <ReportPage title="Analytics Dashboard" description="Live complaint and maintenance analytics" reportType="dashboard" report={report} period={data?.period}>
      {error && !data ? (
        <ErrorState message={getErrorMessage(error)} onRetry={reload} />
      ) : (
        <>
          <section aria-label="Key indicators" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {kpis.map((kpi) => (
              <KpiCard key={kpi.key} kpi={kpi} icon={ICONS[kpi.key]} loading={loading} to={complaintsLink(kpi.drill)} />
            ))}
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard className="lg:col-span-2" title="Complaint trend" info={`Raised vs resolved per ${data?.trend.granularity ?? 'day'}`} {...chart}
              empty={noComplaints && trend.every((p) => !p.resolved)}
              table={{ columns: [{ key: 'bucket', label: 'Period' }, { key: 'submitted', label: 'Raised', align: 'right' }, { key: 'resolved', label: 'Resolved', align: 'right' }], rows: trend, rowKey: (r) => r.bucket }}>
              <TimeLines data={trend} granularity={data?.trend.granularity}
                series={[{ key: 'submitted', name: 'Raised', color: SERIES[0] }, { key: 'resolved', name: 'Resolved', color: SERIES[5] }]} />
            </ChartCard>
            <ChartCard title="Resolution rate" info="Resolved ÷ eligible complaints raised in the period" {...chart} empty={noComplaints}>
              <div className="flex h-full flex-col justify-center gap-4">
                <Gauge value={data?.summary.resolution_rate} />
                <dl className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">SLA compliance</dt><dd className="text-base font-semibold text-slate-900">{data?.summary.sla_compliance ?? '—'}{data?.summary.sla_compliance !== null && '%'}</dd></div>
                  <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">Critical</dt><dd className="text-base font-semibold text-slate-900">{data?.summary.critical ?? 0}</dd></div>
                </dl>
              </div>
            </ChartCard>

            <ChartCard title="Status distribution" info="Current status · click a slice to open those complaints" {...chart} empty={noComplaints}
              table={{ columns: [{ key: 'label', label: 'Status' }, { key: 'value', label: 'Complaints', align: 'right' }], rows: statusGroups, rowKey: (r) => r.key }}>
              <Donut items={statusGroups} onSelect={(g) => navigate(`${home}/complaints?${new URLSearchParams({ from: data.period.start, to: data.period.end, status: g.statuses.join(',') })}`)} />
            </ChartCard>
            <ChartCard title="Priority distribution" {...chart} empty={noComplaints}
              table={{ columns: [{ key: 'label', label: 'Priority' }, { key: 'value', label: 'Complaints', align: 'right' }], rows: (data?.priority ?? []).map((p) => ({ ...p, label: PRIORITY_LABEL[p.key] })), rowKey: (r) => r.key }}>
              <Donut inner={0} items={(data?.priority ?? []).map((p) => ({ key: p.key, label: PRIORITY_LABEL[p.key], value: p.value, color: SEVERITY[p.key] }))}
                onSelect={(p) => apply({ ...filters, priority: [p.key] })} />
            </ChartCard>
            <ChartCard title="Complaint volume" info="Complaints raised over time" {...chart} empty={noComplaints}>
              <VolumeArea data={trend} granularity={data?.trend.granularity} />
            </ChartCard>

            <ChartCard className="lg:col-span-2" title="Hostel-wise comparison" info="Click a hostel to filter by it" {...chart} empty={!data?.hostels.length}
              table={{ columns: [{ key: 'name', label: 'Hostel' }, { key: 'total', label: 'Raised', align: 'right' }, { key: 'resolved', label: 'Resolved', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }, { key: 'overdue', label: 'Overdue', align: 'right' }], rows: data?.hostels ?? [] }}>
              <Bars data={data?.hostels ?? []} onSelect={(h) => apply({ ...filters, hostelId: String(h.id) })}
                series={[{ key: 'total', name: 'Raised', color: SERIES[0] }, { key: 'overdue', name: 'Overdue', color: SERIES[7] }]} />
            </ChartCard>
            <ChartCard title="Resolved vs pending" info="Per hostel, stacked" {...chart} empty={!data?.hostels.length}>
              <Bars data={data?.hostels ?? []} horizontal
                series={[{ key: 'resolved', name: 'Resolved', color: SERIES[5], stackId: 's' }, { key: 'pending', name: 'Pending', color: SERIES[1], stackId: 's' }]} />
            </ChartCard>

            <ChartCard title="Categories" info="Click a category to filter by it" {...chart} empty={!data?.categories.length}
              table={{ columns: [{ key: 'name', label: 'Category' }, { key: 'total', label: 'Raised', align: 'right' }, { key: 'resolved', label: 'Resolved', align: 'right' }], rows: data?.categories ?? [] }}>
              <Bars data={data?.categories ?? []} horizontal onSelect={(c) => apply({ ...filters, categoryId: String(c.id) })}
                series={[{ key: 'total', name: 'Complaints', color: SERIES[0] }]} />
            </ChartCard>
            <ChartCard className="lg:col-span-2" title="When complaints are raised" info="Day of week × hour (institution time)" {...chart} empty={noComplaints}>
              <Heatmap cells={data?.heatmap ?? []} />
            </ChartCard>

            <ChartCard className="lg:col-span-2" title="Maintenance staff performance" info="Assignments made in the period (top 10)" {...chart} empty={!data?.staff.length}
              table={{ columns: [{ key: 'name', label: 'Staff' }, { key: 'assigned', label: 'Assigned', align: 'right' }, { key: 'completed', label: 'Completed', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }], rows: data?.staff ?? [] }}>
              <Bars data={data?.staff ?? []}
                series={[{ key: 'assigned', name: 'Assigned', color: SERIES[0] }, { key: 'completed', name: 'Completed', color: SERIES[5] }, { key: 'pending', name: 'Pending', color: SERIES[1] }]} />
            </ChartCard>
            <ChartCard title="Student satisfaction" info={`Average ${data?.summary.satisfaction ?? '—'} / 5 from ${data?.summary.ratings ?? 0} rating(s)`} {...chart}
              empty={!data?.summary.ratings}>
              <Bars horizontal nameKey="label" data={(data?.ratings ?? []).map((r) => ({ ...r, label: `${r.rating} star${r.rating > 1 ? 's' : ''}` }))}
                series={[{ key: 'value', name: 'Ratings', color: SERIES[3] }]} />
            </ChartCard>

            <ChartCard className="lg:col-span-3" title="Average resolution time" info="Complaints resolved in each period, hours from submission" {...chart}
              empty={trend.every((p) => p.avg_resolution_hours === null)}>
              <TimeLines data={trend} granularity={data?.trend.granularity} valueFormatter={fmtHours}
                series={[{ key: 'avg_resolution_hours', name: 'Avg resolution (h)', color: SERIES[6] }]} height={220} />
            </ChartCard>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <GaugeIcon className="size-3.5" aria-hidden="true" />
            Figures are for complaints raised in the selected period (current status). Percentage change compares with the previous period of equal length.
          </p>
        </>
      )}
    </ReportPage>
  );
}
