import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheckBig, ClipboardList, Clock, Download, RotateCcw, Siren, Star, Timer, TimerOff, TriangleAlert } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import BarList from '@/components/charts/BarList.jsx';
import TrendChart from '@/components/charts/TrendChart.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { PRIORITY } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { downloadCsv } from '@/utils/csv.js';
import { formatDate, formatRelative } from '@/utils/format.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';

const isoDay = (date) => date.toISOString().slice(0, 10);
const daysAgo = (days) => isoDay(new Date(Date.now() - days * 86_400_000));
const PRESETS = [
  { value: '30', label: 'Last 30 days', from: () => daysAgo(30) },
  { value: '90', label: 'Last 90 days', from: () => daysAgo(90) },
  { value: 'year', label: 'This year', from: () => `${new Date().getFullYear()}-01-01` },
  { value: 'all', label: 'All time', from: () => '' },
];
const hours = (value) => (value == null ? '—' : value >= 48 ? `${(value / 24).toFixed(1)} days` : `${value} h`);

const groupColumns = (label) => [
  { key: 'name', header: label, primary: true, render: (row) => <span className="font-medium text-slate-900">{row.name}</span> },
  { key: 'total', header: 'Total' },
  { key: 'open', header: 'Open' },
  { key: 'resolved', header: 'Resolved' },
  { key: 'overdue', header: 'Overdue', render: (row) => (row.overdue ? <span className="font-semibold text-red-600">{row.overdue}</span> : 0) },
  { key: 'avg', header: 'Avg. resolution', render: (row) => hours(row.avgResolutionHours) },
];

const groupCsv = (label) => [
  { header: label, value: (row) => row.name },
  { header: 'Total', value: (row) => row.total },
  { header: 'Open', value: (row) => row.open },
  { header: 'Resolved', value: (row) => row.resolved },
  { header: 'Overdue', value: (row) => row.overdue },
  { header: 'Average resolution (hours)', value: (row) => row.avgResolutionHours ?? '' },
];

function Section({ title, description, onExport, children, className }) {
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        description={description}
        action={
          onExport && (
            <Button size="sm" variant="ghost" leftIcon={Download} onClick={onExport}>
              CSV
            </Button>
          )
        }
      />
      <CardBody>{children}</CardBody>
    </Card>
  );
}

export default function ReportsPage() {
  useDocumentTitle('Reports');
  const { filters, update, queryKey } = useFilters(['preset', 'from', 'to', 'hostelId', 'view']);
  const lookups = useLookups();
  const preset = filters.preset || (filters.from || filters.to ? 'custom' : '90');
  const range = useMemo(() => {
    if (preset === 'custom') return { from: filters.from, to: filters.to };
    return { from: PRESETS.find((option) => option.value === preset)?.from() ?? '', to: '' };
  }, [preset, filters.from, filters.to]);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.reports({ ...range, hostelId: filters.hostelId }, { signal }), [queryKey, range.from, range.to]);
  const view = filters.view || 'location';
  const stamp = isoDay(new Date());
  const s = data?.summary;

  return (
    <>
      <PageHeader
        title="Reports & analytics"
        description="Complaint volumes, resolution times, staff performance and student satisfaction for the period you choose."
      />
      <Card className="mb-6 p-4">
        <FilterBar>
          <Tabs
            value={preset}
            onChange={(value) => update({ preset: value, from: '', to: '' })}
            tabs={[...PRESETS.map(({ value, label }) => ({ value, label })), { value: 'custom', label: 'Custom' }]}
            ariaLabel="Report period"
          />
          {preset === 'custom' && (
            <>
              <DateInput label="From" value={filters.from} onChange={(from) => update({ from, preset: 'custom' })} />
              <DateInput label="To" value={filters.to} onChange={(to) => update({ to, preset: 'custom' })} />
            </>
          )}
          <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId })} options={toOptions(lookups.data?.hostels)} />
        </FilterBar>
      </Card>

      {error ? (
        <ErrorState onRetry={reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Total complaints" value={s?.total} icon={ClipboardList} loading={loading} hint={s ? `${s.open} open · ${s.resolved} resolved` : undefined} />
            <StatCard label="Pending" value={s?.pending} icon={Clock} tone="blue" loading={loading} hint="Waiting for review or assignment" />
            <StatCard label="Overdue (open)" value={s?.overdue} icon={TimerOff} tone="red" loading={loading} to="/admin/complaints?overdue=true&sort=due" />
            <StatCard label="Average resolution" value={hours(s?.avgResolutionHours)} icon={Timer} tone="teal" loading={loading} hint="Raised → resolved" />
            <StatCard label="High priority" value={s?.highTotal} icon={TriangleAlert} tone="orange" loading={loading} hint={s ? `${s.highOpen} still open` : undefined} />
            <StatCard label="Emergency" value={s?.emergencyTotal} icon={Siren} tone="red" loading={loading} hint={s ? `${s.emergencyOpen} still open` : undefined} />
            <StatCard label="Reopened" value={s?.reopened} icon={RotateCcw} tone="violet" loading={loading} hint="Complaints reopened at least once" />
            <StatCard label="Satisfaction" value={s?.avgRating ? `${s.avgRating} ★` : '—'} icon={Star} tone="amber" loading={loading} hint={s ? `${s.feedbackCount} rating(s)` : undefined} />
          </div>

          {loading ? (
            <Skeleton className="mt-6 h-96 w-full rounded-2xl" />
          ) : (
            <>
              <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
                <Section
                  className="xl:col-span-2"
                  title="Monthly complaint trends"
                  onExport={() =>
                    downloadCsv(`monthly-trends-${stamp}.csv`, [
                      { header: 'Month', value: (row) => row.month },
                      { header: 'Raised', value: (row) => row.submitted },
                      { header: 'Resolved', value: (row) => row.resolved },
                    ], data.monthly)
                  }
                >
                  <TrendChart data={data.monthly} />
                </Section>
                <Section title="Complaints by category" onExport={() => downloadCsv(`by-category-${stamp}.csv`, groupCsv('Category'), data.byCategory)}>
                  <BarList data={data.byCategory} />
                </Section>
              </div>

              <Tabs
                className="mt-8"
                value={view}
                onChange={(next) => update({ view: next })}
                tabs={[
                  { value: 'location', label: 'By location' },
                  { value: 'staff', label: 'Staff performance' },
                  { value: 'attention', label: 'Overdue & reopened' },
                  { value: 'feedback', label: 'Feedback' },
                ]}
                ariaLabel="Report sections"
              />

              {view === 'location' && (
                <div className="mt-4 grid items-start gap-6 lg:grid-cols-2">
                  <Section title="Complaints by hostel" onExport={() => downloadCsv(`by-hostel-${stamp}.csv`, groupCsv('Hostel'), data.byHostel)}>
                    <DataTable columns={groupColumns('Hostel')} data={data.byHostel} empty={{ title: 'No complaints in this period' }} />
                  </Section>
                  <Section title="Complaints by block" onExport={() => downloadCsv(`by-block-${stamp}.csv`, groupCsv('Block'), data.byBlock)}>
                    <DataTable columns={groupColumns('Block')} data={data.byBlock} empty={{ title: 'No complaints in this period' }} />
                  </Section>
                  <Section title="Rooms with the most complaints" description="Top 15." onExport={() => downloadCsv(`by-room-${stamp}.csv`, groupCsv('Room'), data.byRoom)}>
                    <BarList data={data.byRoom} labelWidth={170} />
                  </Section>
                  <Section title="By priority">
                    <DataTable
                      columns={groupColumns('Priority').map((column) => (column.key === 'name' ? { ...column, render: (row) => <PriorityBadge priority={row.id} /> } : column))}
                      data={[...data.byPriority].sort((a, b) => Object.keys(PRIORITY).indexOf(b.id) - Object.keys(PRIORITY).indexOf(a.id))}
                      empty={{ title: 'No complaints in this period' }}
                    />
                  </Section>
                </div>
              )}

              {view === 'staff' && (
                <Section
                  className="mt-4"
                  title="Staff workload & completed work"
                  description="Open work right now; completed work and resolution time for complaints raised in this period."
                  onExport={() =>
                    downloadCsv(`staff-performance-${stamp}.csv`, [
                      { header: 'Staff', value: (row) => row.name },
                      { header: 'Staff ID', value: (row) => row.staffCode },
                      { header: 'Category', value: (row) => row.category ?? '' },
                      { header: 'Open', value: (row) => row.open },
                      { header: 'In progress', value: (row) => row.inProgress },
                      { header: 'Completed', value: (row) => row.completed },
                      { header: 'Approved', value: (row) => row.resolved },
                      { header: 'Average resolution (hours)', value: (row) => row.avgResolutionHours ?? '' },
                      { header: 'Average rating', value: (row) => row.avgRating ?? '' },
                    ], data.staff)
                  }
                >
                  <DataTable
                    columns={[
                      { key: 'name', header: 'Staff member', primary: true, render: (row) => <Link className="font-medium text-slate-900 hover:text-brand-700" to={`/admin/staff/${row.id}`}>{row.name}</Link> },
                      { key: 'category', header: 'Category', render: (row) => row.category ?? 'General' },
                      { key: 'open', header: 'Open' },
                      { key: 'inProgress', header: 'In progress' },
                      { key: 'completed', header: 'Completed' },
                      { key: 'resolved', header: 'Approved' },
                      { key: 'avg', header: 'Avg. resolution', render: (row) => hours(row.avgResolutionHours) },
                      { key: 'rating', header: 'Rating', render: (row) => (row.avgRating ? <Stars value={row.avgRating} /> : '—') },
                    ]}
                    data={data.staff}
                    empty={{ title: 'No staff yet' }}
                  />
                </Section>
              )}

              {view === 'attention' && (
                <div className="mt-4 grid items-start gap-6 lg:grid-cols-2">
                  <Section
                    title="Overdue complaints"
                    description="Open complaints past their target resolution time."
                    onExport={() =>
                      downloadCsv(`overdue-${stamp}.csv`, [
                        { header: 'Ticket', value: (row) => row.ticketId },
                        { header: 'Problem', value: (row) => row.title },
                        { header: 'Priority', value: (row) => row.priority },
                        { header: 'Status', value: (row) => row.status },
                        { header: 'Location', value: (row) => row.location },
                        { header: 'Staff', value: (row) => row.staffName ?? '' },
                        { header: 'Due', value: (row) => row.dueAt },
                      ], data.overdue)
                    }
                  >
                    <ReportComplaintList items={data.overdue} meta={(row) => `due ${formatRelative(row.dueAt)}${row.staffName ? ` · ${row.staffName}` : ' · unassigned'}`} empty="Nothing overdue" />
                  </Section>
                  <Section title="Reopened complaints" description="Students reported the problem wasn't fixed.">
                    <ReportComplaintList items={data.reopened} meta={(row) => `reopened ×${row.reopenCount} · raised ${formatDate(row.createdAt)}`} empty="No reopened complaints" />
                  </Section>
                </div>
              )}

              {view === 'feedback' && (
                <div className="mt-4 grid items-start gap-6 lg:grid-cols-3">
                  <Section title="Ratings">
                    <BarList data={[5, 4, 3, 2, 1].map((rating) => ({ name: `${rating} ★`, total: data.feedback.ratings[rating] }))} seriesName="Ratings" labelWidth={44} />
                  </Section>
                  <Section className="lg:col-span-2" title="Recent comments">
                    {data.feedback.recent.length ? (
                      <ul className="space-y-4">
                        {data.feedback.recent.map((item) => (
                          <li key={item.id} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <Stars value={item.rating} />
                              <span className="text-xs text-slate-400">{formatDate(item.createdAt)}</span>
                            </div>
                            <p className="mt-1.5 text-sm text-slate-700">“{item.comments}”</p>
                            <p className="mt-1 text-xs text-slate-500">
                              {item.studentName}
                              {item.staffName ? ` about ${item.staffName}` : ''} ·{' '}
                              <Link className="font-mono text-brand-700" to={`/admin/complaints/${item.complaint.id}`}>
                                {item.complaint.ticketId}
                              </Link>
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">No comments in this period.</p>
                    )}
                  </Section>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

function ReportComplaintList({ items, meta, empty }) {
  if (!items.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <CircleCheckBig className="size-4 text-emerald-500" aria-hidden="true" /> {empty}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((row) => (
        <li key={row.id} className="py-2.5">
          <Link to={`/admin/complaints/${row.id}`} className="flex flex-wrap items-center justify-between gap-2 hover:text-brand-700">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-900">{row.title}</span>
              <span className="block text-xs text-slate-500">
                <span className="font-mono">{row.ticketId}</span> · {row.location} · {meta(row)}
              </span>
            </span>
            <span className="flex gap-1.5">
              <PriorityBadge priority={row.priority} size="sm" />
              <StatusBadge status={row.status} size="sm" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

