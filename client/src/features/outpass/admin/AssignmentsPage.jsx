import { useState } from 'react';
import { PencilLine, Plus, UserCog, UserMinus } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Select from '@/components/ui/Select.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { SwitchRow } from '@/features/reports/components/ReportUI.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { YEARS, when, toOptions } from '../outpassMeta.js';
import Schools from './Schools.jsx';

const TABS = [{ value: 'mentor', label: 'Mentors' }, { value: 'hod', label: 'Heads of Department' }, { value: 'ad', label: 'ADs' }, { value: 'dean', label: 'Deans' }, { value: 'schools', label: 'Schools' }];
const WHO = { mentor: 'Mentor', hod: 'Head of Department', ad: 'AD', dean: 'Dean' };
/** ADs and deans cover a school or the whole university. */
const bySchool = (role) => role === 'dean' || role === 'ad';
const HINT = {
  mentor: 'A mentor looks after a class, or single students. A single student’s own mentor comes before the class mentor, and a section before the whole year.',
  hod: 'One Head of Department for each academic department.',
  ad: 'One AD for each school. A university-wide AD covers departments whose school has none.',
  dean: 'One Dean for each school. A university-wide Dean covers departments whose school has none.',
};

function AssignmentDialog({ role, assignment, faculty, schools, onClose, onSaved }) {
  const toast = useToast();
  const api = outpassAdminApi.assignments[role];
  const editing = Boolean(assignment);
  return (
    <EntityFormModal
      open
      onClose={onClose}
      title={editing ? `Change the ${WHO[role]}` : `Assign a ${WHO[role]}`}
      description={editing ? assignment.target : HINT[role]}
      submitLabel="Save"
      initialValues={{ facultyId: '', scope: bySchool(role) ? 'school' : 'class', departmentId: '', academicYear: '', section: '', schoolId: '', registerNumber: '', transferPending: true }}
      validate={(values) => {
        const errors = {};
        if (!values.facultyId) errors.facultyId = 'Choose a person';
        if (editing) return errors;
        if (bySchool(role) && values.scope === 'school' && !values.schoolId) errors.schoolId = 'Choose a school';
        if (role === 'hod' && !values.departmentId) errors.departmentId = 'Choose a department';
        if (role === 'mentor' && values.scope === 'student' && !values.registerNumber.trim()) errors.registerNumber = 'Enter the roll number';
        if (role === 'mentor' && values.scope === 'class' && !values.departmentId) errors.departmentId = 'Choose a department';
        if (role === 'mentor' && values.scope === 'class' && !values.academicYear) errors.academicYear = 'Choose a year';
        return errors;
      }}
      onSubmit={async (values) => {
        const base = { facultyId: Number(values.facultyId), transferPending: values.transferPending };
        const target = bySchool(role) ? (values.scope === 'school' ? { schoolId: Number(values.schoolId) } : {})
          : role === 'hod' ? { departmentId: Number(values.departmentId) }
            : values.scope === 'student' ? { registerNumber: values.registerNumber.trim() }
              : { departmentId: Number(values.departmentId), academicYear: Number(values.academicYear), section: values.section.trim() || null };
        const { message } = editing ? await api.update(assignment.id, base) : await api.create({ ...base, ...target });
        toast.success(message);
        onSaved();
      }}
    >
      {({ values, set, errors }) => (
        <>
          <FormField label={WHO[role]} htmlFor="as-faculty" required error={errors.facultyId} hint={faculty && !faculty.some((person) => person.role === role) ? `Create a ${WHO[role]} account under Faculty first.` : undefined}>
            <Select id="as-faculty" value={values.facultyId} onChange={set('facultyId')} placeholder="Choose a person"
              options={(faculty ?? []).filter((person) => person.role === role && person.id !== assignment?.faculty.id).map((person) => ({ value: String(person.id), label: `${person.name} (${person.code})` }))} />
          </FormField>
          {!editing && role !== 'hod' && (
            <FormField label="Responsible for" htmlFor="as-scope">
              <Select id="as-scope" value={values.scope} onChange={set('scope')}
                options={bySchool(role) ? [{ value: 'school', label: 'One school' }, { value: 'university', label: 'The whole university' }] : [{ value: 'class', label: 'A class' }, { value: 'student', label: 'One student' }]} />
            </FormField>
          )}
          {!editing && bySchool(role) && values.scope === 'school' && (
            <FormField label="School" htmlFor="as-school" required error={errors.schoolId}><Select id="as-school" value={values.schoolId} onChange={set('schoolId')} placeholder="Choose a school" options={toOptions(schools?.schools)} /></FormField>
          )}
          {!editing && (role === 'hod' || (role === 'mentor' && values.scope === 'class')) && (
            <FormField label="Department" htmlFor="as-department" required error={errors.departmentId}><Select id="as-department" value={values.departmentId} onChange={set('departmentId')} placeholder="Choose a department" options={toOptions(schools?.departments)} /></FormField>
          )}
          {!editing && role === 'mentor' && values.scope === 'class' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Year" htmlFor="as-year" required error={errors.academicYear}><Select id="as-year" value={values.academicYear} onChange={set('academicYear')} placeholder="Choose a year" options={YEARS} /></FormField>
              <FormField label="Section" htmlFor="as-section" error={errors.section} hint="Leave empty for all sections."><Input id="as-section" value={values.section} onChange={set('section')} maxLength={10} className="uppercase" /></FormField>
            </div>
          )}
          {!editing && role === 'mentor' && values.scope === 'student' && (
            <FormField label="Roll number" htmlFor="as-roll" required error={errors.registerNumber}><Input id="as-roll" value={values.registerNumber} onChange={set('registerNumber')} maxLength={30} className="uppercase" /></FormField>
          )}
          <SwitchRow label="Move undecided applications to this person" checked={values.transferPending} onChange={set('transferPending')} />
        </>
      )}
    </EntityFormModal>
  );
}

function AssignmentList({ role, state }) {
  const toast = useToast();
  const api = outpassAdminApi.assignments[role];
  const { filters, page, update, setPage, activeCount, queryKey } = state;
  const { data, loading, error, reload } = useAsync((signal) => api.list({ search: filters.search, facultyId: filters.facultyId, ended: filters.ended, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [role, queryKey]);
  const faculty = useAsync((signal) => outpassAdminApi.faculty({ signal }), []);
  const schools = useAsync((signal) => outpassAdminApi.schools.list({ signal }), []);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const ended = filters.ended === 'true';
  const end = async () => {
    setBusy(true);
    try {
      const { message } = await api.remove(dialog.assignment.id);
      toast.success(message);
      setDialog(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const columns = [
    { key: 'target', header: 'Responsible for', primary: true, render: (row) => <span className="font-semibold text-slate-900">{row.target}</span> },
    { key: 'faculty', header: WHO[role], render: (row) => <div>{row.faculty.name} <span className="font-mono text-xs text-slate-500">{row.faculty.employeeCode}</span>{!row.faculty.isActive && <Badge tone="red" size="sm">Inactive account</Badge>}</div> },
    { key: 'createdAt', header: 'Since', render: (row) => when(row.createdAt) },
    ended ? { key: 'endedAt', header: 'Ended', render: (row) => when(row.endedAt) } : {
      key: 'actions', header: '', render: (row) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Change who covers ${row.target}`} onClick={() => setDialog({ type: 'edit', assignment: row })}>Change</Button>
          <Button size="sm" variant="ghost" leftIcon={UserMinus} aria-label={`End the assignment for ${row.target}`} onClick={() => setDialog({ type: 'end', assignment: row })}>End</Button>
        </div>
      ),
    },
  ];
  return (
    <>
      <p className="mb-4 max-w-3xl text-sm text-slate-600">{HINT[role]}</p>
      <FilterBar className="mb-4" onClear={() => update({ search: '', facultyId: '', ended: '' })} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name, class, department…" />
        <FilterSelect label={WHO[role]} allLabel="Everyone" value={filters.facultyId} onChange={(facultyId) => update({ facultyId })} options={toOptions(faculty.data?.filter((person) => person.role === role))} />
        <FilterSelect label="State" allLabel="Current assignments" value={filters.ended} onChange={(value) => update({ ended: value })} options={[{ value: 'true', label: 'Ended assignments' }]} />
        <Button leftIcon={Plus} className="lg:ml-auto" onClick={() => setDialog({ type: 'create' })}>Assign a {WHO[role]}</Button>
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} empty={{ icon: UserCog, title: activeCount ? 'No assignments match' : `No ${WHO[role]} is assigned yet`, description: activeCount ? undefined : 'Students can’t submit outpasses until all approvers are assigned.' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={DEFAULT_PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <AssignmentDialog role={role} assignment={dialog.assignment} faculty={faculty.data} schools={schools.data} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />
      )}
      <ConfirmDialog open={dialog?.type === 'end'} onClose={() => setDialog(null)} onConfirm={end} loading={busy} title="End this assignment?" confirmLabel="End assignment"
        message={dialog?.type === 'end' ? `${dialog.assignment.faculty.name} no longer covers ${dialog.assignment.target}. Undecided applications move to whoever covers them instead, if anyone does. Past decisions stay.` : ''} />
    </>
  );
}

/** Who approves for whom: mentors, HODs, deans, and the schools that deans cover. */
export default function AssignmentsPage() {
  useDocumentTitle('Faculty assignments');
  const state = useFilters(['search', 'facultyId', 'ended']);
  const { filters: { tab } } = useFilters(['tab']);
  const current = TABS.some((item) => item.value === tab) ? tab : 'mentor';
  return (
    <>
      <PageHeader title="Faculty Assignments" description="Every student needs a Mentor, a Head of Department, an AD, a Dean and a Hostel Warden. Wardens are assigned to hostels under Hostel Wardens." actions={<Button variant="secondary" to="/admin/outpass-students">Students with missing approvers</Button>} />
      <Tabs className="mb-6" tabs={TABS} value={current} onChange={(value) => state.update({ tab: value, search: '', facultyId: '', ended: '' })} ariaLabel="Assignments" />
      {current === 'schools' ? <Schools /> : <AssignmentList key={current} role={current} state={state} />}
    </>
  );
}
