import { useNavigate } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { deanApi } from '@/api/outpass.api.js';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { TwoLines } from '../components/OutpassUI.jsx';
import { withQuery } from '../outpassMeta.js';

const COLUMNS = [
  { key: 'name', header: 'Department', primary: true, render: (row) => <span className="font-semibold text-slate-900"><TwoLines top={row.name} bottom={row.code} /></span> },
  { key: 'school', header: 'School' },
  { key: 'hod', header: 'Head of Department', render: (row) => row.hod ?? <span className="font-medium text-red-600">Not assigned</span> },
  ...[['students', 'Students'], ['total', 'Applications'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(([key, header]) => ({ key, header, className: 'tabular-nums' })),
];

/** Departments in the dean's schools, with their applications. */
export default function DeanDepartmentsPage() {
  useDocumentTitle('All departments');
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync((signal) => deanApi.departments({ signal }), []);
  return (
    <>
      <PageHeader title="All Departments" description="Departments in your academic scope and the applications that reached you." />
      <Card className="overflow-hidden">
        <DataTable columns={COLUMNS} data={data} loading={loading} error={error} onRetry={reload} onRowClick={(row) => navigate(withQuery('/dean/outpasses', { departmentId: row.id }))}
          empty={{ icon: Building2, title: 'No departments are assigned to you yet', description: 'The administrator links schools and departments to you.' }} />
      </Card>
    </>
  );
}
