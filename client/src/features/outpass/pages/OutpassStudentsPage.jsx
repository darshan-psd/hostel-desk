import { useNavigate } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatAcademicYear } from '@/utils/format.js';
import { StudentCell, TwoLines } from '../components/OutpassUI.jsx';
import { YEARS, useOutpassPortal, when, withQuery } from '../outpassMeta.js';

const missing = <span className="font-medium text-red-600">Not assigned</span>;

/** Students the signed-in person is responsible for. A row opens that student's outpasses. */
export default function OutpassStudentsPage({ title, description, incomplete = false }) {
  useDocumentTitle(title);
  const { api, role, base } = useOutpassPortal();
  const navigate = useNavigate();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'departmentId', 'academicYear', 'section']);
  const { data, loading, error, reload } = useAsync((signal) => api.students({ ...filters, incomplete: incomplete || undefined, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [api, queryKey, incomplete]);
  const people = ['admin', 'dean', 'hod'].includes(role);
  const history = (row) => withQuery(`${base}/outpasses`, { studentId: row.id });

  const columns = [
    { key: 'name', header: 'Student', primary: true, render: (row) => <StudentCell student={row} /> },
    { key: 'department', header: 'Department', render: (row) => <TwoLines top={row.department} bottom={[row.academicYear && formatAcademicYear(row.academicYear), row.section && `Section ${row.section}`].filter(Boolean).join(' · ')} /> },
    { key: 'hostel', header: 'Hostel & room', render: (row) => <TwoLines top={row.hostel} bottom={row.room && `Room ${row.room}`} /> },
    ...(people ? [{ key: 'mentor', header: 'Mentor', render: (row) => row.mentor ?? missing }] : []),
    ...(role === 'admin'
      ? ['hod', 'dean', 'warden'].map((key) => ({ key, header: { hod: 'HOD', dean: 'Dean', warden: 'Warden' }[key], render: (row) => row[key] ?? missing }))
      : [
          ...(role === 'warden' ? [] : [{ key: 'applications', header: 'Applications', className: 'tabular-nums' }]),
          { key: 'approvedOutpasses', header: 'Approved', className: 'tabular-nums' },
          { key: 'last', header: 'Last authorized exit', hideOnMobile: true, render: (row) => when(row.lastAuthorizedExit) },
        ]),
    { key: 'actions', header: '', render: (row) => (role === 'warden' || role === 'admin' ? <Button size="sm" variant="ghost" to={`${base}/students/${row.id}`} onClick={(event) => event.stopPropagation()}>Student details</Button> : null) },
  ];

  return (
    <>
      <PageHeader title={title} description={description} />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, roll number, room…" />
        <FilterSelect label="Year" value={filters.academicYear} onChange={(academicYear) => update({ academicYear })} options={YEARS} />
        <div className="lg:w-36">
          <Input key={filters.section} aria-label="Section" placeholder="Section" maxLength={10} defaultValue={filters.section}
            onBlur={(event) => event.target.value.trim() !== filters.section && update({ section: event.target.value.trim().toUpperCase() })}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
        </div>
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} onRowClick={(row) => navigate(incomplete ? `${base}/students/${row.id}` : history(row))}
          empty={{ icon: GraduationCap, title: activeCount ? 'No students match these filters' : incomplete ? 'Every student has all approvers assigned' : 'No students are assigned to you yet' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={DEFAULT_PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
