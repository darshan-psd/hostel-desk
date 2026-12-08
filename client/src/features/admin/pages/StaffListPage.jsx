import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HardHat, UserPlus } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import StaffFormModal from '../components/StaffFormModal.jsx';
import TempPasswordDialog from '../components/TempPasswordDialog.jsx';
import { toOptions, useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;

const columns = [
  {
    key: 'name',
    header: 'Staff member',
    primary: true,
    render: (row) => (
      <div className="flex items-center gap-3">
        <Avatar name={row.fullName} />
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{row.fullName}</p>
          <p className="font-mono text-xs text-slate-500">{row.staffCode}</p>
        </div>
      </div>
    ),
  },
  { key: 'category', header: 'Category', render: (row) => row.category?.name ?? 'General' },
  { key: 'department', header: 'Department', render: (row) => row.department ?? <span className="text-slate-400">None</span> },
  { key: 'hostel', header: 'Hostel', render: (row) => (row.hostel ? `${row.hostel.name}${row.block ? ` · ${row.block.name}` : ''}` : 'All hostels') },
  {
    key: 'availability',
    header: 'Availability',
    render: (row) => (
      <Badge tone={STAFF_AVAILABILITY[row.availability]?.tone} dot>
        {STAFF_AVAILABILITY[row.availability]?.label}
      </Badge>
    ),
  },
  {
    key: 'workload',
    header: 'Workload',
    render: (row) => (
      <span className="text-sm">
        <span className="font-semibold text-slate-900">{row.workload.open}</span> open · {row.workload.completed} done
      </span>
    ),
  },
  {
    key: 'rating',
    header: 'Rating',
    render: (row) => (row.workload.avgRating ? <Stars value={row.workload.avgRating} /> : <span className="text-slate-400">No ratings</span>),
  },
  {
    key: 'status',
    header: 'Account',
    render: (row) =>
      row.isActive ? (
        <Badge tone="green" dot>
          Active
        </Badge>
      ) : (
        <Badge dot>Inactive</Badge>
      ),
  },
];

export default function StaffListPage() {
  useDocumentTitle('Maintenance staff');
  const navigate = useNavigate();
  const toast = useToast();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'categoryId', 'departmentId', 'hostelId', 'status', 'availability']);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.staff.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);

  return (
    <>
      <PageHeader
        title="Maintenance staff"
        description="Staff accounts are created here. There is no self-registration for staff."
        actions={
          <Button leftIcon={UserPlus} onClick={() => setCreating(true)}>
            Add staff
          </Button>
        }
      />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, staff ID, email or mobile…" />
        <FilterSelect label="Category" value={filters.categoryId} onChange={(categoryId) => update({ categoryId })} options={toOptions(lookups.data?.categories)} />
        <FilterSelect label="Department" value={filters.departmentId} onChange={(departmentId) => update({ departmentId })} options={toOptions(lookups.data?.departments)} />
        <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId })} options={toOptions(lookups.data?.hostels)} />
        <FilterSelect
          label="Availability"
          value={filters.availability}
          onChange={(availability) => update({ availability })}
          options={Object.entries(STAFF_AVAILABILITY).map(([value, meta]) => ({ value, label: meta.label }))}
        />
        <FilterSelect
          label="Account status"
          allLabel="Active & inactive"
          value={filters.status}
          onChange={(status) => update({ status })}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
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
          onRowClick={(row) => navigate(`/admin/staff/${row.id}`)}
          rowClassName={(row) => (row.isActive ? '' : 'opacity-60')}
          empty={{ icon: HardHat, title: activeCount ? 'No staff match these filters' : 'No staff yet', action: !activeCount && <Button onClick={() => setCreating(true)}>Add staff</Button> }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}

      {creating && (
        <StaffFormModal
          lookups={lookups.data}
          onClose={() => setCreating(false)}
          onSubmit={async (body) => {
            const result = await adminApi.staff.create(body);
            setCreating(false);
            setCreated(result);
            toast.success(`${result.staff.fullName}'s account has been created.`);
            reload();
          }}
        />
      )}
      <TempPasswordDialog
        open={Boolean(created)}
        onClose={() => setCreated(null)}
        name={created?.staff.fullName}
        loginId={created?.staff.staffCode}
        password={created?.temporaryPassword}
      />
    </>
  );
}
