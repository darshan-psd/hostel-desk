import { useNavigate } from 'react-router-dom';
import { Download, Inbox, Siren, TimerOff } from 'lucide-react';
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
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { downloadCsv } from '@/utils/csv.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const KEYS = ['search', 'group', 'status', 'priority', 'categoryId', 'problemId', 'staffId', 'hostelId', 'blockId', 'floorId', 'roomId', 'workedById', 'from', 'to', 'overdue', 'unassigned', 'sort', 'departmentId', 'supervisorId', 'stateClassificationId', 'escalated', 'reopened', 'noSupervisor'];
const FINISHED = ['resolved', 'verified', 'closed', 'rejected', 'cancelled'];

const DESCRIPTIONS = {
  admin: 'Search, filter and manage every complaint across all hostels.',
  warden: 'Complaints from the hostels and blocks you look after.',
  estate_manager: 'Complaints in the departments you oversee.',
  supervisor: 'Complaints routed to you for assignment and verification.',
};

/** Reports link here with several values at once; show them as one extra option instead of an empty box. */
const withCurrent = (options, value, label) => (value && !options.some((option) => option.value === value) ? [{ value, label }, ...options] : options);
const labels = (csv, meta) => csv.split(',').map((key) => meta[key]?.label ?? key).join(', ');

const SORT_OPTIONS = [
  { value: 'priority', label: 'Most urgent first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'due', label: 'Due soonest' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'activity', label: 'Latest activity' },
  { value: 'escalation', label: 'Most escalated' },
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
            {row.escalationLevel > 0 && (
              <Badge tone="orange" size="sm">
                <Siren className="size-3" aria-hidden="true" /> L{row.escalationLevel}
              </Badge>
            )}
            {row.reopenCount > 0 && (
              <Badge tone="rose" size="sm">
                Reopened ×{row.reopenCount}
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
  {
    key: 'department',
    header: 'Department',
    hideOnMobile: true,
    render: (row) => (
      <div className="min-w-0 text-sm">
        <p className="truncate text-slate-800">{row.department?.name ?? <span className="text-slate-400">—</span>}</p>
        <p className="truncate text-xs text-slate-500">{row.supervisor ? `${row.supervisor.fullName}${row.supervisor.isActive === false ? ' (deactivated)' : ''}` : 'No supervisor'}</p>
      </div>
    ),
  },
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
  const { api, base, role } = useConsole();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(KEYS);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync(
    (signal) => api.complaints.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }),
    [queryKey, role],
  );

  const categories = lookups.data?.categories ?? [];
  const hostels = lookups.data?.hostels ?? [];
  const problems = categories.find((category) => String(category.id) === filters.categoryId)?.problems ?? [];
  const blocks = hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];
  const statusValue = filters.group ? `group:${filters.group}` : filters.status ? `status:${filters.status}` : '';
  // Filters that only arrive through a link and have no control of their own.
  const linkedFilters = [
    ['roomId', 'Showing one room only.', 'Show all rooms'],
    ['floorId', 'Showing one floor only.', 'Show all floors'],
    ['workedById', 'Showing complaints one staff member was assigned to at any time.', 'Show all staff'],
  ].filter(([key]) => filters[key]);

  const exportCsv = async () => {
    // Fetch every matching page (up to 5,000 rows) so the export isn't silently truncated.
    const rows = [];
    for (let next = 1; next <= 50; next += 1) {
      const result = await api.complaints.list({ ...filters, page: next, pageSize: 100 });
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
        { header: 'Department', value: (row) => row.department?.name ?? '' },
        { header: 'Supervisor', value: (row) => row.supervisor?.fullName ?? '' },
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
        { header: 'Reopened', value: (row) => row.reopenCount ?? 0 },
        { header: 'Escalation level', value: (row) => row.escalationLevel ?? 0 },
      ],
      all.items,
    );
  };

  return (
    <>
      <PageHeader
        title="Complaints"
        description={DESCRIPTIONS[role] ?? DESCRIPTIONS.admin}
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
            options={withCurrent(STATUS_FILTER_OPTIONS, statusValue, labels(filters.status, COMPLAINT_STATUS))}
          />
          <FilterSelect label="Priority" value={filters.priority} onChange={(priority) => update({ priority })} options={withCurrent(PRIORITY_SELECT, filters.priority, labels(filters.priority, PRIORITY))} />
          <FilterSelect label="Category" value={filters.categoryId} onChange={(categoryId) => update({ categoryId, problemId: '' })} options={toOptions(categories)} />
          <FilterSelect label="Problem" value={filters.problemId} onChange={(problemId) => update({ problemId })} options={toOptions(problems, (p) => p.title)} disabled={!filters.categoryId} />
          <FilterSelect label="Staff" allLabel="All staff" value={filters.staffId} onChange={(staffId) => update({ staffId, unassigned: '' })} options={toOptions(lookups.data?.staff, (s) => s.fullName)} />
          <FilterSelect label="Department" value={filters.departmentId} onChange={(departmentId) => update({ departmentId })} options={toOptions(lookups.data?.departments)} />
          {role !== 'supervisor' && (
            <FilterSelect label="Supervisor" value={filters.supervisorId} onChange={(supervisorId) => update({ supervisorId, noSupervisor: '' })} options={toOptions(lookups.data?.supervisors, (s) => s.fullName)} />
          )}
          <FilterSelect label="Food section" value={filters.stateClassificationId} onChange={(stateClassificationId) => update({ stateClassificationId })} options={toOptions(lookups.data?.stateClassifications)} />
          <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '', floorId: '', roomId: '' })} options={toOptions(hostels)} />
          <FilterSelect label="Block" value={filters.blockId} onChange={(blockId) => update({ blockId, floorId: '', roomId: '' })} options={toOptions(blocks)} disabled={!filters.hostelId} />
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
          <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={filters.escalated === 'true'} onChange={(event) => update({ escalated: event.target.checked ? 'true' : '' })} />
            Escalated
          </label>
          <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={filters.reopened === 'true'} onChange={(event) => update({ reopened: event.target.checked ? 'true' : '' })} />
            Reopened
          </label>
          {role !== 'supervisor' && (
            <label className="flex h-10 items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={filters.noSupervisor === 'true'} onChange={(event) => update({ noSupervisor: event.target.checked ? 'true' : '', supervisorId: '' })} />
              No supervisor
            </label>
          )}
          <FilterSelect label="Sort" allLabel="Newest first" value={filters.sort} onChange={(sort) => update({ sort })} options={SORT_OPTIONS} />
        </FilterBar>
        {linkedFilters.map(([key, text, clearLabel]) => (
          <p key={key} className="mt-3 text-sm text-slate-600">
            {text}{' '}
            <button type="button" className="font-semibold text-brand-700" onClick={() => update({ [key]: '' })}>
              {clearLabel}
            </button>
          </p>
        ))}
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
          onRowClick={(row) => navigate(`${base}/complaints/${row.id}`)}
          rowClassName={(row) => (row.priority === 'emergency' && !FINISHED.includes(row.status) ? 'bg-red-50/60 hover:bg-red-50' : '')}
          caption="Complaints"
          empty={{ icon: Inbox, title: activeCount ? 'No complaints match these filters' : 'No complaints yet', description: activeCount ? 'Try changing or clearing the filters.' : undefined }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
