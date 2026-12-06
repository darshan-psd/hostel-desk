import { useNavigate } from 'react-router-dom';
import { DoorOpen } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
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
import { toOptions, useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;

const columns = [
  {
    key: 'room',
    header: 'Room',
    primary: true,
    render: (row) => (
      <div>
        <p className="font-semibold text-slate-900">Room {row.roomNumber}</p>
        <p className="text-xs text-slate-500">
          {row.location.hostel.code} · {row.location.block.name} · {row.location.floor.label ?? `Floor ${row.location.floor.number}`}
        </p>
      </div>
    ),
  },
  {
    key: 'beds',
    header: 'Beds',
    render: (row) => (
      <span className="text-sm tabular-nums">
        <span className="font-semibold text-slate-900">{row.occupied}</span> / {row.capacity}
        {row.occupied >= row.capacity && <span className="ml-1.5 text-xs text-slate-500">full</span>}
      </span>
    ),
  },
  { key: 'open', header: 'Open complaints', render: (row) => (row.openComplaints ? <Badge tone="orange">{row.openComplaints}</Badge> : <span className="text-slate-400">0</span>) },
  { key: 'total', header: 'All complaints', hideOnMobile: true, render: (row) => row.totalComplaints },
  {
    key: 'qr',
    header: 'QR code',
    render: (row) =>
      row.qr ? (
        <Badge tone={row.qr.status === 'active' ? 'green' : 'gray'} dot>
          {row.qr.status === 'active' ? 'Active' : 'Inactive'}
        </Badge>
      ) : (
        <Badge tone="amber">Missing</Badge>
      ),
  },
  { key: 'status', header: 'Room', render: (row) => (row.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>) },
];

export default function RoomsPage() {
  useDocumentTitle('Rooms');
  const navigate = useNavigate();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'hostelId', 'blockId', 'occupancy', 'status']);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.rooms.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const blocks = lookups.data?.hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];

  return (
    <>
      <PageHeader title="Rooms" description="Occupancy, QR codes and complaint history for every room. Add rooms from a hostel's page." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-64" value={filters.search} onSearch={(search) => update({ search })} placeholder="Room number…" />
        <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '' })} options={toOptions(lookups.data?.hostels)} />
        <FilterSelect label="Block" value={filters.blockId} onChange={(blockId) => update({ blockId })} options={toOptions(blocks)} disabled={!filters.hostelId} />
        <FilterSelect
          label="Occupancy"
          allLabel="Any occupancy"
          value={filters.occupancy}
          onChange={(occupancy) => update({ occupancy })}
          options={[
            { value: 'empty', label: 'Empty' },
            { value: 'available', label: 'Has free beds' },
            { value: 'full', label: 'Full' },
          ]}
        />
        <FilterSelect
          label="Status"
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
          onRowClick={(row) => navigate(`/admin/rooms/${row.id}`)}
          empty={{ icon: DoorOpen, title: 'No rooms found' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
