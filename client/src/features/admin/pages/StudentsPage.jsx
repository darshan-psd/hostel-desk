import { useNavigate } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatAcademicYear, formatRelative } from '@/utils/format.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';

const PAGE_SIZE = 25;

const columns = [
  {
    key: 'name',
    header: 'Student',
    primary: true,
    render: (row) => (
      <div className="flex items-center gap-3">
        <Avatar name={row.fullName} />
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{row.fullName}</p>
          <p className="font-mono text-xs text-slate-500">{row.registerNumber}</p>
        </div>
      </div>
    ),
  },
  { key: 'department', header: 'Department', render: (row) => `${row.department} · ${formatAcademicYear(row.academicYear)}` },
  {
    key: 'room',
    header: 'Room',
    render: (row) => (row.room ? `${row.room.hostel.code} · ${row.room.block.name} · ${row.room.roomNumber}` : <Badge tone="amber">No room</Badge>),
  },
  { key: 'complaints', header: 'Complaints', render: (row) => row.complaintCount },
  { key: 'lastLogin', header: 'Last sign-in', hideOnMobile: true, render: (row) => (row.lastLoginAt ? formatRelative(row.lastLoginAt) : <span className="text-slate-400">Never</span>) },
];

export default function StudentsPage() {
  useDocumentTitle('Students');
  const navigate = useNavigate();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'hostelId', 'blockId', 'roomStatus']);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.students.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const blocks = lookups.data?.hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];

  return (
    <>
      <PageHeader title="Students" description="Registered students, their rooms and complaints. Students register themselves by scanning the hostel QR code and choosing their room." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, register no., email, mobile…" />
        <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '' })} options={toOptions(lookups.data?.hostels)} />
        <FilterSelect label="Block" value={filters.blockId} onChange={(blockId) => update({ blockId })} options={toOptions(blocks)} disabled={!filters.hostelId} />
        <FilterSelect
          label="Room status"
          allLabel="With or without room"
          value={filters.roomStatus}
          onChange={(roomStatus) => update({ roomStatus })}
          options={[
            { value: 'assigned', label: 'Has a room' },
            { value: 'unassigned', label: 'No room' },
          ]}
        />
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={data?.items}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(row) => navigate(`/admin/students/${row.id}`)}
          empty={{ icon: GraduationCap, title: activeCount ? 'No students match these filters' : 'No students registered yet' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
