import { reportsApi } from '@/api/reports.api.js';
import { Card } from '@/components/ui/Card.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Bars } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, SimpleTable } from '../components/ReportUI.jsx';
import { SERIES, fmtDate, fmtNum, useReport } from '../reportUtils.js';

const groupColumns = (label) => [
  { key: 'name', label },
  { key: 'total', label: 'Responses', align: 'right' },
  { key: 'avg_rating', label: 'Avg rating', align: 'right', render: (r) => fmtNum(r.avg_rating, '/5') },
  { key: 'positive', label: 'Positive', align: 'right' },
  { key: 'negative', label: 'Negative', align: 'right' },
];

export default function FeedbackReportsPage() {
  const report = useReport((filters, { signal }) => reportsApi.feedback(filters, { signal }));
  const { data, loading, error, reload } = report;
  const s = data?.summary;
  const chart = { loading, error, onRetry: reload };

  return (
    <ReportPage title="Student Feedback" description="Feedback submitted in the period (student identities are not shown)" reportType="feedback" report={report} period={data?.period}>
      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Feedback summary">
        {[['Average rating', fmtNum(s?.avg_rating, '/5')], ['Feedback received', s?.total], ['Positive (4–5★)', s?.positive], ['Neutral (3★)', s?.neutral],
          ['Negative (1–2★)', s?.negative], ['Response rate', fmtNum(s?.response_rate, '%')]].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{loading && !data ? <Skeleton className="h-7 w-12" /> : value ?? 0}</p>
          </Card>
        ))}
      </section>
      {s && <p className="-mt-3 text-xs text-slate-500">Response rate: {s.with_feedback} of {s.resolved} complaint(s) resolved in the period received feedback.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Rating distribution" {...chart} empty={!s?.total}>
          <Bars horizontal nameKey="label" data={(data?.ratings ?? []).map((r) => ({ ...r, label: `${r.rating} star${r.rating > 1 ? 's' : ''}` }))}
            series={[{ key: 'value', name: 'Responses', color: SERIES[3] }]} />
        </ChartCard>
        <ChartCard title="Hostel-wise satisfaction" {...chart} empty={!data?.byHostel.length}>
          <SimpleTable rows={data?.byHostel ?? []} columns={groupColumns('Hostel')} />
        </ChartCard>
        <ChartCard title="Staff-wise satisfaction" {...chart} empty={!data?.byStaff.length}>
          <SimpleTable rows={data?.byStaff ?? []} rowKey={(r, i) => r.id ?? `u${i}`} columns={groupColumns('Staff')} />
        </ChartCard>
        <ChartCard title="Category satisfaction" {...chart} empty={!data?.byCategory.length}>
          <SimpleTable rows={data?.byCategory ?? []} rowKey={(r) => r.name} columns={groupColumns('Category')} />
        </ChartCard>
      </div>

      <ChartCard title="Recent comments" info="Latest 25 written comments" {...chart} empty={!data?.comments.length} emptyText="No written comments in this period.">
        <SimpleTable rows={data?.comments ?? []} rowKey={(r) => `${r.ticket_id}-${r.created_at}`} columns={[
          { key: 'ticket_id', label: 'Ticket' }, { key: 'hostel_name', label: 'Hostel' }, { key: 'category_name', label: 'Category' },
          { key: 'rating', label: 'Rating', align: 'right', render: (r) => `${r.rating}/5` },
          { key: 'comments', label: 'Comment', render: (r) => <span className="line-clamp-2 max-w-md">{r.comments}</span> },
          { key: 'created_at', label: 'Date', render: (r) => fmtDate(r.created_at) },
        ]} />
      </ChartCard>
    </ReportPage>
  );
}
