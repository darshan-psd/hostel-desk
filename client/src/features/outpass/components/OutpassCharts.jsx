import { SERIES, fmtHours } from '@/features/reports/reportUtils.js';
import { ChartCard, SimpleTable } from '@/features/reports/components/ReportUI.jsx';
import { Bars, Donut, TimeLines } from '@/features/reports/components/charts.jsx';
import { DOCUMENT_STATUS, NOTICE_STATUS } from '../outpassMeta.js';

// One colour per outcome on every chart. Pending sits between the other two, so green and red never touch.
const OUTCOME = { approved: SERIES[5], pending: SERIES[0], rejected: SERIES[7] };
const OUTCOME_SERIES = [
  { key: 'approved', name: 'Approved', color: OUTCOME.approved, stackId: 'outcome' },
  { key: 'pending', name: 'Pending', color: OUTCOME.pending, stackId: 'outcome' },
  { key: 'rejected', name: 'Rejected', color: OUTCOME.rejected, stackId: 'outcome' },
];
const one = (key, name) => [{ key, name, color: SERIES[0] }];
const percent = (value) => `${value}%`;
const number = (key, label, render) => ({ key, label, align: 'right', render });
const TALLY = [
  { key: 'name', label: 'Name' }, number('total', 'Applications'), number('approved', 'Approved'), number('pending', 'Pending'), number('rejected', 'Rejected'),
  number('approvalRate', 'Approval rate', (row) => (row.approvalRate === null ? '—' : percent(row.approvalRate))), number('avgHours', 'Average time', (row) => fmtHours(row.avgHours)),
];
const named = (rows = []) => rows.map((row) => ({ ...row, name: row.name ?? 'Not recorded' }));
const monthName = (month) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const top = (rows) => rows.slice(0, 12);

/** Outpass charts. `show` picks them by key, in order. Each has a table view of the same numbers. */
export default function OutpassCharts({ data, loading, error, onRetry, show }) {
  const state = { loading: loading && !data, error, onRetry };
  const outcomes = (key, title) => {
    const rows = named(data?.[key]);
    return <ChartCard key={key} {...state} title={title} info={rows.length > 12 ? 'The 12 with most applications. The table lists all.' : undefined} empty={!rows.length} table={{ columns: TALLY, rows }}>
      <Bars horizontal data={top(rows)} series={OUTCOME_SERIES} />
    </ChartCard>;
  };
  const counts = (key, title, rows) => (
    <ChartCard key={key} {...state} title={title} empty={!rows.length} table={{ columns: [{ key: 'name', label: 'State' }, number('total', 'Count')], rows }}>
      <Bars horizontal data={rows} series={one('total', 'Count')} />
    </ChartCard>
  );
  const s = data?.summary;
  const charts = {
    departments: () => outcomes('byDepartment', 'Applications by department'),
    schools: () => outcomes('bySchool', 'Applications by school'),
    hostels: () => outcomes('byHostel', 'Applications by hostel'),
    types: () => outcomes('byType', 'Applications by type'),
    decisions: () => {
      const items = [{ key: 'approved', label: 'Approved', value: s?.approved ?? 0, color: OUTCOME.approved }, { key: 'rejected', label: 'Rejected', value: s?.rejected ?? 0, color: OUTCOME.rejected }];
      return <ChartCard key="decisions" {...state} title="Approved and rejected" empty={!items.some((item) => item.value)}><Donut items={items} centerLabel="decided" /></ChartCard>;
    },
    monthly: () => (
      <ChartCard key="monthly" {...state} className="lg:col-span-2" title="Monthly trend" info="By month of submission" empty={!data?.monthly.length} table={{ columns: TALLY, rows: (data?.monthly ?? []).map((row) => ({ ...row, name: monthName(row.name) })) }}>
        {data?.monthly.length === 1
          ? <Bars data={data.monthly.map((row) => ({ ...row, name: monthName(row.name) }))} series={OUTCOME_SERIES.map(({ stackId: _stack, ...series }) => series)} />
          : <TimeLines xKey="name" data={data?.monthly} granularity="month" series={[{ key: 'total', name: 'Applications', color: SERIES[0] }, { key: 'approved', name: 'Approved', color: OUTCOME.approved }, { key: 'rejected', name: 'Rejected', color: OUTCOME.rejected }]} />}
      </ChartCard>
    ),
    rates: () => {
      const rows = named(data?.byDepartment).filter((row) => row.approvalRate !== null);
      return <ChartCard key="rates" {...state} title="Approval rate by department" info="Approved as a share of decided applications" empty={!rows.length} table={{ columns: TALLY, rows }}><Bars horizontal data={top(rows)} series={one('approvalRate', 'Approval rate')} valueFormatter={percent} /></ChartCard>;
    },
    times: () => {
      const rows = named(data?.byDepartment).filter((row) => row.avgHours !== null);
      return <ChartCard key="times" {...state} title="Average processing time by department" info="Hours from submission to final approval" empty={!rows.length} table={{ columns: TALLY, rows }}><Bars horizontal data={top(rows)} series={one('avgHours', 'Average time')} valueFormatter={fmtHours} /></ChartCard>;
    },
    stages: () => {
      const rows = data?.stages ?? [];
      return <ChartCard key="stages" {...state} title="Average time per approval stage" info="Hours from receiving an application to deciding it" empty={!rows.some((row) => row.avgHours !== null)}
        table={{ columns: [{ key: 'level', label: 'Stage' }, number('decided', 'Decided'), number('pending', 'Pending'), number('avgHours', 'Average time', (row) => fmtHours(row.avgHours))], rows }}>
        <Bars horizontal data={rows} nameKey="level" series={one('avgHours', 'Average time')} valueFormatter={fmtHours} />
      </ChartCard>;
    },
    statuses: () => counts('statuses', 'Applications by status', (data?.statuses ?? []).map((row) => ({ id: row.status, name: row.label, total: row.total }))),
    notices: () => counts('notices', 'Warden notifications', (data?.wardenNotifications ?? []).map((row) => ({ id: row.status, name: NOTICE_STATUS[row.status]?.label ?? row.status, total: row.total }))),
    documents: () => counts('documents', 'Documents of approved outpasses', (data?.documents ?? []).map((row) => ({ id: row.status, name: DOCUMENT_STATUS[row.status], total: row.total }))),
    approvers: () => (
      <ChartCard key="approvers" {...state} className="lg:col-span-2" title="Mentor, HOD and Dean performance" info="Applications each approver has received" empty={!data?.approvers.length}>
        <SimpleTable rowKey={(row) => `${row.level}-${row.id}`} columns={[{ key: 'level', label: 'Stage' }, ...TALLY]} rows={data?.approvers} />
      </ChartCard>
    ),
  };
  return <div className="grid gap-6 lg:grid-cols-2">{show.map((key) => charts[key]())}</div>;
}
