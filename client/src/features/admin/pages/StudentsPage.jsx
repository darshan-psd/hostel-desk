import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDown, ArrowUp, ArrowUpDown, BedDouble, Building2, Columns3, Download, Eye, FileSpreadsheet, GraduationCap, History, Library, MoreHorizontal,
  Pencil, Plus, Power, QrCode, ShieldAlert, UserCheck, UserMinus, UserRoundX, Users,
} from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/Dropdown.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import { ACADEMIC_STATUS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatAcademicYear, formatDate, formatRelative } from '@/utils/format.js';
import AcademicDepartmentsDialog from '../components/AcademicDepartmentsDialog.jsx';
import BulkDeactivationDialog from '../components/BulkDeactivationDialog.jsx';
import StudentExportDialog from '../components/StudentExportDialog.jsx';
import StudentFormModal from '../components/StudentFormModal.jsx';
import { toOptions, useLookups } from '../hooks/useLookups.js';
import { STUDENT_ACCOUNT_STATUS, STUDENT_SOURCE, roomLabel, statusOptions } from '../students/studentMeta.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const FILTER_KEYS = [
  'search', 'registration', 'hostelId', 'blockId', 'floorId', 'roomId', 'roomStatus', 'department', 'academicYear', 'batch',
  'accountStatus', 'academicStatus', 'source', 'lifecycle', 'restricted', 'sort', 'order',
];
const OPTIONAL_COLUMNS = [
  { key: 'contact', label: 'Contact' },
  { key: 'department', label: 'Department' },
  { key: 'room', label: 'Room' },
  { key: 'source', label: 'Source' },
  { key: 'graduation', label: 'Expected graduation' },
  { key: 'complaints', label: 'Complaints' },
  { key: 'lastLogin', label: 'Last sign-in' },
  { key: 'created', label: 'Added' },
];
const DEFAULT_HIDDEN = ['contact', 'created', 'graduation'];
const COLUMNS_KEY = 'students.hiddenColumns';
const dash = <span className="text-slate-400">—</span>;

function readHidden() {
  try {
    return JSON.parse(localStorage.getItem(COLUMNS_KEY)) ?? DEFAULT_HIDDEN;
  } catch {
    return DEFAULT_HIDDEN;
  }
}

/**
 * Student directory. Admins see registered accounts and roster entries (added
 * manually or by Excel import) that are awaiting QR registration; wardens see
 * the students in their hostels and blocks.
 */
export default function StudentsPage() {
  useDocumentTitle('Students');
  const navigate = useNavigate();
  const toast = useToast();
  const { api, base, isAdmin } = useConsole();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(FILTER_KEYS);
  const lookups = useLookups();
  const options = useAsync((signal) => (isAdmin ? adminApi.students.formOptions({ signal }) : Promise.resolve(null)), [isAdmin]);
  const roomChoices = useAsync(
    (signal) => (isAdmin && filters.blockId ? adminApi.students.roomOptions({ blockId: filters.blockId, floorId: filters.floorId }, { signal }) : Promise.resolve([])),
    [isAdmin, filters.blockId, filters.floorId],
  );
  const [dialog, setDialog] = useState(null);
  const [hidden, setHidden] = useState(readHidden);
  const query = { ...filters, registration: filters.registration || 'all', page, pageSize: PAGE_SIZE };
  const { data, loading, error, reload } = useAsync((signal) => api.students.list(query, { signal }), [queryKey, api]);
  const summary = useAsync((signal) => api.students.summary({}, { signal }), [api, dialog === null]);

  const hostels = options.data?.hostels ?? lookups.data?.hostels ?? [];
  const blocks = hostels.find((h) => String(h.id) === filters.hostelId)?.blocks ?? [];
  const floors = blocks.find((b) => String(b.id) === filters.blockId)?.floors ?? [];
  const filterCount = activeCount - (filters.sort ? 1 : 0) - (filters.order ? 1 : 0);
  const refresh = () => {
    reload();
    summary.reload();
  };

  const toggleColumn = (key) => {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    setHidden(next);
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
  };
  const sortBy = (key) => update({ sort: key, order: filters.sort === key && filters.order !== 'desc' ? 'desc' : 'asc' }, { resetPage: false });
  const open = (row) => {
    if (row.kind === 'account') navigate(`${base}/students/${row.id}`);
    else if (isAdmin) navigate(`${base}/students/roster/${row.id}`);
  };

  async function setRosterActive(row, active, reason) {
    try {
      await adminApi.students.setRosterStatus(row.id, { active, reason });
      toast.success(active ? 'Student re-activated.' : 'Student deactivated. Their roster entry is kept.');
      refresh();
    } catch (err) {
      toast.error(getErrorMessage(err));
      throw err;
    }
  }

  const columns = useMemo(() => {
    const header = (label, key) => {
      const active = filters.sort === key;
      const Icon = !active ? ArrowUpDown : filters.order === 'desc' ? ArrowDown : ArrowUp;
      return (
        <button type="button" onClick={(e) => { e.stopPropagation(); sortBy(key); }} className="inline-flex items-center gap-1 hover:text-slate-900"
          aria-label={`Sort by ${label}`}>
          {label}<Icon className={active ? 'size-3.5 text-brand-600' : 'size-3.5 text-slate-300'} aria-hidden="true" />
        </button>
      );
    };
    const all = [
      {
        key: 'name',
        header: header('Student', 'name'),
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
      { key: 'contact', header: 'Contact', hideOnMobile: true, render: (row) => <div className="text-xs"><p>{row.email}</p><p className="text-slate-500">{row.mobile}</p></div> },
      {
        key: 'department',
        header: header('Department', 'department'),
        render: (row) => <span>{row.department} · {formatAcademicYear(row.academicYear)}{row.batch && <span className="block text-xs text-slate-500">Batch {row.batch}</span>}</span>,
      },
      {
        key: 'room',
        header: header('Room', 'room'),
        render: (row) => (row.room
          ? <span>{roomLabel(row.room)}{row.bedNumber && <span className="text-xs text-slate-500"> · Bed {row.bedNumber}</span>}{!row.registered && <span className="block text-xs text-amber-700">Reserved</span>}</span>
          : <Badge tone="amber">No room</Badge>),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => (
          <div className="flex flex-wrap gap-1">
            <Badge tone={STUDENT_ACCOUNT_STATUS[row.accountStatus]?.tone ?? 'gray'}>{STUDENT_ACCOUNT_STATUS[row.accountStatus]?.label ?? row.accountStatus}</Badge>
            {row.academicStatus && row.academicStatus !== 'active' && <Badge tone={ACADEMIC_STATUS[row.academicStatus]?.tone ?? 'gray'}>{ACADEMIC_STATUS[row.academicStatus]?.label}</Badge>}
            {row.complaintRestricted && <Badge tone="red">Restricted</Badge>}
          </div>
        ),
      },
      { key: 'source', header: 'Source', hideOnMobile: true, render: (row) => <Badge tone={STUDENT_SOURCE[row.source]?.tone ?? 'gray'}>{STUDENT_SOURCE[row.source]?.label ?? row.source}</Badge> },
      { key: 'graduation', header: header('Expected graduation', 'graduation'), hideOnMobile: true, render: (row) => (row.expectedGraduationDate ? formatDate(row.expectedGraduationDate) : dash) },
      { key: 'complaints', header: header('Complaints', 'complaints'), render: (row) => (row.registered ? row.complaintCount : dash) },
      { key: 'lastLogin', header: header('Last sign-in', 'lastLogin'), hideOnMobile: true, render: (row) => (row.lastLoginAt ? formatRelative(row.lastLoginAt) : <span className="text-slate-400">{row.registered ? 'Never' : 'Not registered'}</span>) },
      { key: 'created', header: header('Added', 'created'), hideOnMobile: true, render: (row) => formatDate(row.createdAt) },
      {
        key: 'actions',
        header: <span className="sr-only">Actions</span>,
        render: (row) => (row.kind === 'roster' && !isAdmin ? null : (
          <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
            <Dropdown triggerLabel={`Actions for ${row.fullName}`} trigger={<MoreHorizontal className="size-4" />}>
              <DropdownItem icon={Eye} onClick={() => open(row)}>View details</DropdownItem>
              {isAdmin && <DropdownItem icon={Pencil} onClick={() => setDialog({ type: 'edit', row })}>Edit</DropdownItem>}
              {row.kind === 'account' && (
                <>
                  <DropdownItem icon={BedDouble} to={`${base}/students/${row.id}`}>{row.room ? 'Change room' : 'Assign room'}</DropdownItem>
                  <DropdownItem icon={History} to={`${base}/complaints?search=${encodeURIComponent(row.registerNumber)}`}>View complaints</DropdownItem>
                  <DropdownItem icon={ShieldAlert} to={`${base}/complaint-limits?search=${encodeURIComponent(row.registerNumber)}`}>Complaint restrictions</DropdownItem>
                </>
              )}
              {isAdmin && row.kind === 'roster' && (
                <>
                  <DropdownSeparator />
                  {row.accountStatus === 'inactive'
                    ? <DropdownItem icon={UserCheck} onClick={() => setRosterActive(row, true).catch(() => {})}>Re-activate</DropdownItem>
                    : <DropdownItem icon={Power} tone="danger" onClick={() => setDialog({ type: 'deactivate', row })}>Deactivate</DropdownItem>}
                </>
              )}
            </Dropdown>
          </div>
        )),
      },
    ];
    return all.filter((c) => !hidden.includes(c.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, filters.sort, filters.order, isAdmin, base]);

  const s = summary.data;
  const card = (props) => <StatCard loading={summary.loading} {...props} />;
  const link = (q) => `${base}/students?${new URLSearchParams(q)}`;

  return (
    <>
      <PageHeader
        title="Students"
        description={
          isAdmin
            ? `${s ? `${s.registered} registered · ${s.awaiting} awaiting QR registration. ` : ''}Students activate their accounts by scanning the hostel QR code.`
            : 'Students living in the hostels and blocks you manage.'
        }
        actions={isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button leftIcon={Plus} onClick={() => setDialog({ type: 'create' })}>Add student</Button>
            <Button variant="secondary" leftIcon={FileSpreadsheet} onClick={() => navigate(`${base}/students/import`)}>Bulk import</Button>
            <Button variant="secondary" leftIcon={Download} onClick={() => setDialog({ type: 'export' })}>Export</Button>
            <Dropdown triggerLabel="More student actions" trigger={<span className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700"><MoreHorizontal className="size-4" />More</span>}>
              <DropdownItem icon={History} to={`${base}/students/imports`}>Import history</DropdownItem>
              <DropdownItem icon={Library} onClick={() => setDialog({ type: 'departments' })}>Academic departments</DropdownItem>
              <DropdownItem icon={UserMinus} onClick={() => setDialog({ type: 'bulk' })}>Bulk deactivation</DropdownItem>
            </Dropdown>
          </div>
        )}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {card({ label: 'Total students', value: s?.total, icon: Users, to: link({ registration: 'all' }) })}
        {card({ label: 'Registered', value: s?.registered, icon: UserCheck, tone: 'green', to: link({ registration: 'registered' }) })}
        {card({ label: 'Awaiting registration', value: s?.awaiting, icon: QrCode, tone: 'amber', to: link({ accountStatus: 'awaiting_registration' }) })}
        {card({ label: 'Inactive', value: s?.inactive, icon: UserRoundX, tone: 'gray', to: link({ accountStatus: 'inactive' }) })}
        {card({ label: 'With room', value: s?.with_room, icon: Building2, tone: 'blue', to: link({ roomStatus: 'assigned' }) })}
        {card({ label: 'Without room', value: s?.without_room, icon: BedDouble, tone: 'orange', to: link({ roomStatus: 'unassigned' }) })}
        {card({ label: 'Excel-imported', value: s?.excel, icon: FileSpreadsheet, tone: 'teal', to: link({ source: 'excel' }) })}
        {card({ label: 'Restricted', value: s?.restricted, icon: ShieldAlert, tone: 'red', to: link({ restricted: 'true' }) })}
      </div>

      <FilterBar className="mb-4" onClear={clear} activeCount={filterCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, register no., email, mobile…" />
        <FilterSelect label="Registration" allLabel="Registered and awaiting" value={filters.registration === 'all' ? '' : filters.registration} onChange={(registration) => update({ registration })}
          options={[{ value: 'registered', label: 'Registered (QR)' }, { value: 'pending', label: 'Awaiting registration' }]} />
        <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '', floorId: '', roomId: '' })} options={toOptions(hostels)} />
        <FilterSelect label="Block" value={filters.blockId} onChange={(blockId) => update({ blockId, floorId: '', roomId: '' })} options={toOptions(blocks)} disabled={!filters.hostelId} />
        {isAdmin && (
          <>
            <FilterSelect label="Floor" value={filters.floorId} onChange={(floorId) => update({ floorId, roomId: '' })} options={floors.map((f) => ({ value: f.id, label: f.label || `Floor ${f.number}` }))} disabled={!filters.blockId} />
            <FilterSelect label="Room" value={filters.roomId} onChange={(roomId) => update({ roomId })} options={(roomChoices.data ?? []).map((r) => ({ value: r.id, label: r.roomNumber }))} disabled={!filters.blockId} />
          </>
        )}
        <FilterSelect label="Room status" allLabel="With or without room" value={filters.roomStatus} onChange={(roomStatus) => update({ roomStatus })}
          options={[{ value: 'assigned', label: 'Has a room' }, { value: 'unassigned', label: 'No room' }]} />
        {isAdmin && (
          <FilterSelect label="Department" value={filters.department} onChange={(department) => update({ department })} options={(options.data?.departments ?? []).map((d) => ({ value: d.name, label: d.name }))} />
        )}
        <FilterSelect label="Year" allLabel="Any year" value={filters.academicYear} onChange={(academicYear) => update({ academicYear })} options={[1, 2, 3, 4, 5, 6].map((y) => ({ value: y, label: formatAcademicYear(y) }))} />
        <Input className="h-10 w-32" aria-label="Batch" placeholder="Batch" defaultValue={filters.batch} key={`batch-${filters.batch}`}
          onKeyDown={(e) => e.key === 'Enter' && update({ batch: e.currentTarget.value.trim() })} onBlur={(e) => e.currentTarget.value.trim() !== filters.batch && update({ batch: e.currentTarget.value.trim() })} />
        <FilterSelect label="Account" allLabel="Any account status" value={filters.accountStatus} onChange={(accountStatus) => update({ accountStatus })} options={statusOptions(STUDENT_ACCOUNT_STATUS)} />
        <FilterSelect label="Academic" allLabel="Any academic status" value={filters.academicStatus} onChange={(academicStatus) => update({ academicStatus })} options={statusOptions(ACADEMIC_STATUS)} />
        <FilterSelect label="Source" allLabel="Any source" value={filters.source} onChange={(source) => update({ source })} options={statusOptions(STUDENT_SOURCE)} />
        <FilterSelect label="Lifecycle" allLabel="All students" value={filters.lifecycle} onChange={(lifecycle) => update({ lifecycle })} options={[{ value: 'graduating', label: 'Graduation due / passed' }]} />
        <FilterSelect label="Complaints" allLabel="Restricted or not" value={filters.restricted} onChange={(restricted) => update({ restricted })} options={[{ value: 'true', label: 'Complaint-restricted' }]} />
      </FilterBar>

      <div className="mb-2 flex items-center justify-between gap-2 text-sm text-slate-500">
        <span>{data?.meta ? `${data.meta.total} student${data.meta.total === 1 ? '' : 's'}` : ''}</span>
        <Dropdown triggerLabel="Choose columns" trigger={<span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600"><Columns3 className="size-4" />Columns</span>}>
          <DropdownLabel>Show columns</DropdownLabel>
          {OPTIONAL_COLUMNS.map((c) => (
            <DropdownItem key={c.key} onClick={() => toggleColumn(c.key)}>
              <span className="flex items-center gap-2"><input type="checkbox" readOnly checked={!hidden.includes(c.key)} tabIndex={-1} aria-hidden="true" />{c.label}</span>
            </DropdownItem>
          ))}
        </Dropdown>
      </div>
      <Card className="overflow-x-auto">
        <DataTable
          columns={columns}
          data={data?.items}
          rowKey="key"
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(row) => (row.kind === 'account' || isAdmin) && open(row)}
          empty={{
            icon: GraduationCap,
            title: filterCount ? 'No students match these filters' : 'No students yet',
            description: isAdmin && !filterCount ? 'Add students one by one or import a spreadsheet; they then register by scanning the hostel QR code.' : undefined,
          }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {isAdmin && !filterCount && data?.meta?.total === 0 && (
        <p className="mt-3 text-center text-sm"><Link className="text-brand-700 hover:underline" to={`${base}/students/import`}>Import students from Excel</Link></p>
      )}

      {dialog?.type === 'create' && <StudentFormModal open mode="create" onClose={() => setDialog(null)} onSaved={refresh} />}
      {dialog?.type === 'edit' && (
        <StudentFormModal open mode={dialog.row.kind === 'account' ? 'account' : 'roster'} student={dialog.row} onClose={() => setDialog(null)} onSaved={refresh} />
      )}
      {dialog?.type === 'export' && <StudentExportDialog open filters={query} onClose={() => setDialog(null)} />}
      {dialog?.type === 'departments' && <AcademicDepartmentsDialog open onClose={() => setDialog(null)} />}
      {dialog?.type === 'bulk' && <BulkDeactivationDialog open hostels={lookups.data?.hostels} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog?.type === 'deactivate' && (
        <ReasonDialog open title={`Deactivate ${dialog.row.fullName}?`} tone="danger" confirmLabel="Deactivate"
          description="The roster entry is kept (never deleted) and any reserved bed is released. The student cannot register until re-activated."
          onClose={() => setDialog(null)} onSubmit={(reason) => setRosterActive(dialog.row, false, reason)} />
      )}
    </>
  );
}
