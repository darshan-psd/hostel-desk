import { useNavigate } from 'react-router-dom';
import { Download, Inbox, TimerOff } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { COMPLAINT_STATUS, PRIORITY, PRIORITY_SELECT, STATUS_FILTER_OPTIONS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { downloadCsv } from '@/utils/csv.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';

const PAGE_SIZE = 20;
const KEYS = ['search', 'group', 'status', 'priority', 'categoryId', 'problemId', 'staffId', 'hostelId', 'blockId', 'roomId', 'from', 'to', 'overdue', 'unassigned', 'sort'];

const SORT_OPTIONS = [
  { value: 'priority', label: 'Most urgent first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'due', label: 'Due soonest' },
  { value: 'updated', label: 'Recently updated' },
];

const columns = [
  {
    key: 'ticket',
    header: 'Complaint',
    primary: true,
    render: (row) => (
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">
          <CategoryIcon icon={row.categoryIcon} className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="max-w-64 truncate font-medium text-slate-900">{row.title}</p>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="font-mono">{row.ticketId}</span>
            {row.isOverdue && (
              <Badge tone="red" size="sm">
                <TimerOff className="size-3" aria-hidden="true" /> Overdue
              </Badge>
            )}
          </p>
        </div>
      </div>
    ),
  },
  {
    key: 'student',
    header: 'Student',
    render: (row) => (
      <div className="min-w-0">
        <p className="truncate text-sm text-slate-800">{row.student.fullName}</p>
        <p className="font-mono text-xs text-slate-500">{row.student.registerNumber}</p>
      </div>
    ),
  },
  {
    key: 'location',
    header: 'Location',
    render: (row) => (
      <span className="whitespace-nowrap text-sm">
        {row.location.hostel.code} · {row.location.block.name} · {row.location.roomNumber}
      </span>
    ),
  },
  { key: 'priority', header: 'Priority', render: (row) => <PriorityBadge priority={row.priority} /> },
  { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} /> },
  { key: 'staff', header: 'Staff', render: (row) => row.staff?.fullName ?? <span className="text-slate-400">Unassigned</span> },
  {
    key: 'createdAt',
    header: 'Raised',
    hideOnMobile: true,
    render: (row) => (
      <time className="whitespace-nowrap text-sm text-slate-500" dateTime={row.createdAt} title={formatDateTime(row.createdAt)}>
        {formatRelative(row.createdAt)}
      </time>
    ),
  },
];

export default function AdminComplaintsPage() {
  useDocumentTitle('Complaints');
  const navigate = useNavigate();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(KEYS);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync(
    (signal) => adminApi.complaints.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }),
    [queryKey],
  );

  const categories = lookups.data?.categories ?? [];
  const hostels = lookups.data?.hostels ?? [];
  const problems = categories.find((category) => String(category.id) === filters.categoryId)?.problems ?? [];
  const blocks = hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];
  const statusValue = filters.group ? `group:${filters.group}` : filters.status && !filters.status.includes(',') ? `status:${filters.status}` : '';

  const exportCsv = async () => {
    // Fetch every matching page (up to 5,000 rows) so the export isn't silently truncated.
    const rows = [];
    for (let next = 1; next <= 50; next += 1) {
      const result = await adminApi.complaints.list({ ...filters, page: next, pageSize: 100 });
      rows.push(...result.items);
      if (next >= result.meta.totalPages) break;
    }
    const all = { items: rows };
    downloadCsv(
      `complaints-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { header: 'Ticket', value: (row) => row.ticketId },
        { header: 'Problem', value: (row) => row.title },
        { header: 'Category', value: (row) => row.categoryName },
        { header: 'Priority', value: (row) => PRIORITY[row.priority]?.label },
        { header: 'Status', value: (row) => COMPLAINT_STATUS[row.status]?.label },
        { header: 'Student', value: (row) => row.student.fullName },
        { header: 'Register number', value: (row) => row.student.registerNumber },
        { header: 'Hostel', value: (row) => row.location.hostel.name },
        { header: 'Block', value: (row) => row.location.block.name },
        { header: 'Room', value: (row) => row.location.roomNumber },
        { header: 'Staff', value: (row) => row.staff?.fullName ?? '' },
        { header: 'Raised', value: (row) => formatDateTime(row.createdAt) },
        { header: 'Overdue', value: (row) => (row.isOverdue ? 'Yes' : 'No') },
      ],
      all.items,
    );
  };

  return (
    <>
      <PageHeader
        title="Complaints"
        description="Search, filter and manage every complaint across all hostels."
        actions={
          <Button variant="secondary" leftIcon={Download} onClick={exportCsv} disabled={!data?.items.length}>
            Export CSV
          </Button>
        }
      />

      <Card className="mb-4 p-4">
        <FilterBar onClear={clear} activeCount={activeCount}>
          <SearchBar
            className="lg:w-80"
            value={filters.search}
            onSearch={(search) => update({ search })}
            placeholder="Ticket, student, register no., hostel, block, room…"
            label="Search complaints"
          />
          <FilterSelect
            label="Status"
            allLabel="All statuses"
            value={statusValue}
            onChange={(value) => {
              const [kind, key] = value.split(':');
              update({ group: kind === 'group' ? key : '', status: kind === 'status' ? key : '' });
            }}
            options={STATUS_FILTER_OPTIONS}
          />
          <FilterSelect label="Priority" value={filters.priority} onChange={(priority) => update({ priority })} options={PRIORITY_SELECT} />
          <FilterSelect label="Category" value={filters.categoryId} onChange={(categoryId) => update({ categoryId, problemId: '' })} options={toOptions(categories)} />
          <FilterSelect label="Problem" value={filters.problemId} onChange={(problemId) => update({ problemId })} options={toOptions(problems, (p) => p.title)} disabled={!filters.categoryId} />
          <FilterSelect label="Staff" value={filters.staffId} onChange={(staffId) => update({ staffId, unassigned: '' })} options={toOptions(lookups.data?.staff, (s) => s.fullName)} />
          <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '', roomId: '' })} options={toOptions(hostels)} />
          <FilterSelect label="Block" value={filters.blockId} onChange={(blockId) => update({ blockId, roomId: '' })} options={toOptions(blocks)} disabled={!filters.hostelId} />
          <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
          <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
          <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={filters.overdue === 'true'} onChange={(event) => update({ overdue: event.target.checked ? 'true' : '' })} />
            Overdue only
          </label>
          <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={filters.unassigned === 'true'} onChange={(event) => update({ unassigned: event.target.checked ? 'true' : '', staffId: '' })} />
            Unassigned
          </label>
          <FilterSelect label="Sort" allLabel="Newest first" value={filters.sort} onChange={(sort) => update({ sort })} options={SORT_OPTIONS} />
        </FilterBar>
        {filters.roomId && (
          <p className="mt-3 text-sm text-slate-600">
            Showing one room only.{' '}
            <button type="button" className="font-semibold text-brand-700" onClick={() => update({ roomId: '' })}>
              Show all rooms
            </button>
          </p>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 text-sm text-slate-500">
          <span>{data?.meta ? `${data.meta.total} complaint${data.meta.total === 1 ? '' : 's'}` : ' '}</span>
        </div>
        <DataTable
          columns={columns}
          data={data?.items}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(row) => navigate(`/admin/complaints/${row.id}`)}
          rowClassName={(row) => (row.priority === 'emergency' && !['resolved', 'rejected', 'cancelled'].includes(row.status) ? 'bg-red-50/60 hover:bg-red-50' : '')}
          caption="Complaints"
          empty={{ icon: Inbox, title: activeCount ? 'No complaints match these filters' : 'No complaints yet', description: activeCount ? 'Try changing or clearing the filters.' : undefined }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
