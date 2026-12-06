import BarList from '@/components/charts/BarList.jsx';
import TrendChart from '@/components/charts/TrendChart.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import { LIMIT_STATUS } from '@/constants/complaints.js';
import Badge from '@/components/ui/Badge.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { usePagedRows } from '@/hooks/usePagedRows.js';

const fmt = (value, digits = 1) => (value === null || value === undefined ? '—' : Number.isInteger(value) ? value : Number(value).toFixed(digits));

const TILES = [
  { key: 'newComplaints', label: 'New complaints' },
  { key: 'carriedOver', label: 'Carried over' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
  { key: 'reopenEvents', label: 'Reopen events' },
  { key: 'openAtEnd', label: 'Open at period end' },
  { key: 'overdueAtEnd', label: 'Overdue at end', lowerIsBetter: true },
  { key: 'resolutionRate', label: 'Resolution rate', suffix: '%' },
  { key: 'avgResolutionHours', label: 'Avg resolution (h)', lowerIsBetter: true },
  { key: 'avgRating', label: 'Avg rating', suffix: ' / 5' },
  { key: 'escalated', label: 'Escalated' },
  { key: 'studentsOverLimit', label: 'Students at/over limit' },
];
const LOWER_IS_BETTER = new Set(['reopenEvents', 'openAtEnd', 'overdueAtEnd', 'avgResolutionHours']);

function Delta({ metric, name }) {
  if (!metric || metric.change === null || metric.change === 0) return null;
  const up = metric.change > 0;
  const good = LOWER_IS_BETTER.has(name) ? !up : up;
  return (
    <span className={good ? 'text-emerald-700' : 'text-red-700'}>
      {up ? '▲' : '▼'} {Math.abs(metric.change)}
      {metric.percent !== null && ` (${Math.abs(metric.percent)}%)`}
    </span>
  );
}

function Table({ columns, rows, empty = 'No data for this period.' }) {
  const paged = usePagedRows(rows);
  if (!rows?.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {columns.map((column) => (
              <th key={column.key} className="px-2 py-2 font-medium">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {paged.visible.map((row, index) => (
            <tr key={row.id ?? row.name ?? index}>
              {columns.map((column) => (
                <td key={column.key} className="px-2 py-2 tabular-nums text-slate-700">
                  {column.render ? column.render(row) : (row[column.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {paged.active && <Pagination className="mt-3" page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} />}
    </div>
  );
}

const breakdownColumns = (label) => [
  { key: 'name', header: label },
  { key: 'total', header: 'New' },
  { key: 'resolved', header: 'Resolved' },
  { key: 'reopened', header: 'Reopened' },
  { key: 'avgResolutionHours', header: 'Avg hours', render: (row) => fmt(row.avg_resolution_hours ?? row.avgResolutionHours) },
];

/** Renders a computed monthly report (preview or stored). */
export default function ReportView({ report }) {
  const s = report.summary;
  const comparison = report.comparison?.metrics ?? {};
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {TILES.map((tile) => (
          <div key={tile.key} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{tile.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
              {fmt(s[tile.key])}
              {s[tile.key] !== null && s[tile.key] !== undefined && tile.suffix && <span className="text-sm font-medium text-slate-500">{tile.suffix}</span>}
            </p>
            {comparison[tile.key] && (
              <p className="mt-0.5 text-xs text-slate-500">
                vs {fmt(comparison[tile.key].previous)} before <Delta metric={comparison[tile.key]} name={tile.key} />
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Six-month trend" description="Raised and resolved per month." />
          <CardBody>
            <TrendChart data={report.trend} height={220} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Status at period end" description="Complaints still in each stage when the period ended." />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[
                ['Pending review / assignment', s.pendingAtEnd],
                ['Assigned', s.assignedAtEnd],
                ['In progress', s.inProgressAtEnd],
                ['Awaiting verification', s.awaitingVerificationAtEnd],
                ['Verified by students', s.verified],
                ['Rejected / cancelled', s.rejectedCancelled],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums text-slate-900">{fmt(value)}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By category" />
          <CardBody>
            <BarList data={report.byCategory} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By department" />
          <CardBody>
            <BarList data={report.byDepartment} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Hostels" />
        <CardBody>
          <Table columns={breakdownColumns('Hostel')} rows={report.byHostel} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Blocks" />
        <CardBody>
          <Table columns={breakdownColumns('Block')} rows={report.byBlock} />
        </CardBody>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Food by state / menu section" />
          <CardBody>
            <Table columns={[{ key: 'name', header: 'Section' }, { key: 'total', header: 'Complaints' }, { key: 'resolved', header: 'Resolved' }]} rows={report.food} empty="No food complaints." />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Laundry by problem" />
          <CardBody>
            <Table columns={[{ key: 'name', header: 'Problem' }, { key: 'total', header: 'Complaints' }, { key: 'resolved', header: 'Resolved' }]} rows={report.laundry} empty="No laundry complaints." />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Staff performance" />
        <CardBody>
          <Table
            columns={[
              { key: 'name', header: 'Staff' },
              { key: 'department', header: 'Department' },
              { key: 'assigned', header: 'Assigned' },
              { key: 'completed', header: 'Completed' },
              { key: 'rework', header: 'Rework' },
              { key: 'avgCompletionHours', header: 'Avg hours', render: (row) => fmt(row.avgCompletionHours) },
              { key: 'avgRating', header: 'Rating', render: (row) => fmt(row.avgRating, 2) },
            ]}
            rows={report.staff}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Supervisor performance" />
        <CardBody>
          <Table
            columns={[
              { key: 'name', header: 'Supervisor' },
              { key: 'assignmentsMade', header: 'Assignments' },
              { key: 'verifiedWork', header: 'Verified' },
              { key: 'reworkRequested', header: 'Rework requested' },
              { key: 'closed', header: 'Closed' },
            ]}
            rows={report.supervisors}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Students at or over the complaint limit" description="For follow-up only; no student is blocked automatically." />
        <CardBody>
          <Table
            columns={[
              { key: 'name', header: 'Student' },
              { key: 'registerNumber', header: 'Register no.' },
              { key: 'hostel', header: 'Hostel' },
              { key: 'count', header: 'Complaints', render: (row) => `${row.count} / ${row.limit ?? '—'}` },
              { key: 'status', header: 'Status', render: (row) => <Badge tone={LIMIT_STATUS[row.status]?.tone}>{LIMIT_STATUS[row.status]?.label ?? row.status}</Badge> },
            ]}
            rows={report.complaintLimits?.students}
            empty="No students at or over the limit."
          />
        </CardBody>
      </Card>
    </div>
  );
}
