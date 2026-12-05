import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, UserMinus } from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { ACADEMIC_STATUS, ACCOUNT_STATUS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatAcademicYear, formatDate, formatRelative } from '@/utils/format.js';
import BulkDeactivationDialog from '../components/BulkDeactivationDialog.jsx';
import { toOptions, useLookups } from '../hooks/useLookups.js';

const PAGE_SIZE = 25;
const statusOptions = (map) => Object.entries(map).map(([value, meta]) => ({ value, label: meta.label }));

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
  {
    key: 'status',
    header: 'Status',
    render: (row) => (
      <div className="flex flex-wrap gap-1">
        <Badge tone={ACCOUNT_STATUS[row.accountStatus]?.tone ?? 'gray'}>{ACCOUNT_STATUS[row.accountStatus]?.label ?? row.accountStatus}</Badge>
        {row.academicStatus && row.academicStatus !== 'active' && (
          <Badge tone={ACADEMIC_STATUS[row.academicStatus]?.tone ?? 'gray'}>{ACADEMIC_STATUS[row.academicStatus]?.label}</Badge>
        )}
        {row.complaintRestricted && <Badge tone="red">Restricted</Badge>}
      </div>
    ),
  },
  {
    key: 'graduation',
    header: 'Expected graduation',
    hideOnMobile: true,
    render: (row) => (row.expectedGraduationDate ? formatDate(row.expectedGraduationDate) : <span className="text-slate-400">—</span>),
  },
  { key: 'complaints', header: 'Complaints', render: (row) => row.complaintCount },
  { key: 'lastLogin', header: 'Last sign-in', hideOnMobile: true, render: (row) => (row.lastLoginAt ? formatRelative(row.lastLoginAt) : <span className="text-slate-400">Never</span>) },
];

/** Student directory: admins see every student, wardens the students in their hostels/blocks. */
export default function StudentsPage() {
  useDocumentTitle('Students');
  const navigate = useNavigate();
  const { api, base, isAdmin } = useConsole();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters([
    'search',
    'hostelId',
    'blockId',
    'roomStatus',
    'accountStatus',
    'academicStatus',
    'lifecycle',
    'restricted',
  ]);
  const lookups = useLookups();
  const [bulkOpen, setBulkOpen] = useState(false);
  const { data, loading, error, reload } = useAsync((signal) => api.students.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey, api]);
  const blocks = lookups.data?.hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];

  return (
    <>
      <PageHeader
        title="Students"
        description={
          isAdmin
            ? 'Registered students, their rooms, complaints and account lifecycle. Students register by scanning the hostel QR code.'
            : 'Students living in the hostels and blocks you manage.'
        }
        actions={
          isAdmin && (
            <Button variant="secondary" leftIcon={UserMinus} onClick={() => setBulkOpen(true)}>
              Bulk deactivation
            </Button>
          )
        }
      />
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
        <FilterSelect label="Account" allLabel="Any account status" value={filters.accountStatus} onChange={(accountStatus) => update({ accountStatus })} options={statusOptions(ACCOUNT_STATUS)} />
        <FilterSelect label="Academic" allLabel="Any academic status" value={filters.academicStatus} onChange={(academicStatus) => update({ academicStatus })} options={statusOptions(ACADEMIC_STATUS)} />
        <FilterSelect
          label="Lifecycle"
          allLabel="All students"
          value={filters.lifecycle}
          onChange={(lifecycle) => update({ lifecycle })}
          options={[{ value: 'graduating', label: 'Graduation due / passed' }]}
        />
        <FilterSelect
          label="Complaints"
          allLabel="Restricted or not"
          value={filters.restricted}
          onChange={(restricted) => update({ restricted })}
          options={[{ value: 'true', label: 'Complaint-restricted' }]}
        />
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={data?.items}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(row) => navigate(`${base}/students/${row.id}`)}
          empty={{ icon: GraduationCap, title: activeCount ? 'No students match these filters' : 'No students registered yet' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {bulkOpen && <BulkDeactivationDialog open hostels={lookups.data?.hostels} onClose={() => setBulkOpen(false)} onDone={() => reload()} />}
    </>
  );
}
