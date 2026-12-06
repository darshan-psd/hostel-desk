import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, FileSpreadsheet, Search } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import Input from '@/components/ui/Input.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useDebounce } from '@/hooks/useDebounce.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import ReportPage from '../components/ReportPage.jsx';

import { useReportsBase } from '../useReportFilters.js';
import { fmtDate, fmtHours, fmtNum, useReport } from '../reportUtils.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const SORTS = [
  { value: 'created', label: 'Created date' }, { value: 'priority', label: 'Priority' }, { value: 'status', label: 'Status' },
  { value: 'hostel', label: 'Hostel' }, { value: 'category', label: 'Category' }, { value: 'resolution', label: 'Resolution time' },
  { value: 'response', label: 'Response time' }, { value: 'ticket', label: 'Ticket' },
];
const dt = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export default function ComplaintReportsPage() {
  const toast = useToast();
  const { home } = useReportsBase();
  const [search, setSearch] = useState('');
  const term = useDebounce(search.trim(), 400);
  const [sort, setSort] = useState('created');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const [exporting, setExporting] = useState(false);
  const report = useReport((filters, { signal }) => reportsApi.complaints({ ...filters, search: term, sort, order, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [term, sort, order, page]);
  const { data, loading, error, reload, filters, key } = report;
  useEffect(() => setPage(1), [term, sort, order, key]);
  const s = data?.summary;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await reportsApi.exportComplaintsCsv({ ...filters, search: term, sort, order });
      toast.success('Report download started.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'The export failed.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <ReportPage title="Complaint Reports" description="Every complaint raised in the period" reportType="complaints" report={report} period={data?.period}
      actions={<Button variant="secondary" leftIcon={FileSpreadsheet} onClick={exportCsv} loading={exporting}>Export CSV</Button>}>
      <section aria-label="Period summary" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Raised', s?.total], ['Open', s?.open], ['Resolved', s?.resolved], ['Overdue', s?.overdue],
          ['Avg response', fmtHours(s?.avg_response_hours)], ['Resolution rate', fmtNum(s?.resolution_rate, '%')],
        ].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{loading && !data ? <Skeleton className="h-7 w-12" /> : value ?? 0}</p>
          </Card>
        ))}
      </section>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <Input className="w-72" leftIcon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search ticket, student, room, category…" aria-label="Search complaints" />
          <div className="ml-auto flex items-center gap-2">
            <Select value={sort} onChange={(e) => setSort(e.target.value)} options={SORTS} aria-label="Sort by" className="w-44" />
            <Select value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Sort order" className="w-32"
              options={[{ value: 'desc', label: 'Descending' }, { value: 'asc', label: 'Ascending' }]} />
          </div>
        </div>
        {error ? (
          <ErrorState compact message={getErrorMessage(error)} onRetry={reload} />
        ) : loading && !data ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : !data?.items.length ? (
          <EmptyState compact title="No records found for the selected period." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="w-8 px-3 py-2"><span className="sr-only">Expand</span></th>
                  {['Ticket', 'Student', 'Location', 'Category', 'Priority', 'Status', 'Assigned staff', 'Created', 'Resolution'].map((h) => (
                    <th key={h} scope="col" className="whitespace-nowrap px-3 py-2">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className={loading ? 'opacity-60' : undefined}>
                {data.items.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <button type="button" aria-expanded={expanded === r.id} aria-label={`Details for ${r.ticket_id}`} onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                          {expanded === r.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium"><Link to={`${home}/complaints/${r.id}`} className="text-brand-700 hover:underline">{r.ticket_id}</Link></td>
                      <td className="px-3 py-2 text-slate-700">{r.student_name}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.hostel_name} · {r.block_name} · {r.room_number}</td>
                      <td className="px-3 py-2 text-slate-700">{r.category_name}</td>
                      <td className="px-3 py-2"><PriorityBadge priority={r.priority} /></td>
                      <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                      <td className="px-3 py-2 text-slate-700">{r.staff_name ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">{fmtDate(r.created_at)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{fmtHours(r.resolution_hours)}{r.is_overdue && <span className="ml-1 rounded bg-red-50 px-1.5 text-xs font-medium text-red-700">Overdue</span>}</td>
                    </tr>
                    {expanded === r.id && (
                      <tr className="border-b border-slate-100 bg-slate-50/60">
                        <td />
                        <td colSpan={9} className="px-3 py-3">
                          <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                            {[
                              ['Problem', r.problem], ['Floor', r.floor_number], ['Created', dt(r.created_at)], ['First response', dt(r.first_response_at)],
                              ['Resolved', dt(r.resolved_at)], ['Response time', fmtHours(r.response_hours)], ['Due', dt(r.due_at)],
                              ['Escalation', r.escalation_level ? `Level ${r.escalation_level}` : 'Not escalated'], ['Reopened', `${r.reopen_count} time(s)`],
                              ['Student feedback', r.rating ? `${r.rating}/5${r.feedback_comment ? ` — “${r.feedback_comment}”` : ''}` : 'None'],
                            ].map(([label, value]) => (
                              <div key={label}><dt className="text-slate-500">{label}</dt><dd className="font-medium text-slate-800">{value ?? '—'}</dd></div>
                            ))}
                            {r.description && <div className="sm:col-span-2 lg:col-span-4"><dt className="text-slate-500">Description</dt><dd className="text-slate-800">{r.description}</dd></div>}
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.meta && data.meta.total > 0 && (
          <div className="border-t border-slate-100 p-4">
            <Pagination page={data.meta.page} pageSize={data.meta.pageSize} total={data.meta.total} onPageChange={setPage} />
          </div>
        )}
      </Card>
    </ReportPage>
  );
}
