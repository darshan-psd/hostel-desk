import { useState } from 'react';
import { PencilLine, Plus, School, Trash2 } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';

/** Schools group academic departments under a Dean. */
export default function Schools() {
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => outpassAdminApi.schools.list({ signal }), []);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const school = dialog?.school;
  const remove = async () => {
    setBusy(true);
    try {
      const { message } = await outpassAdminApi.schools.remove(school.id);
      toast.success(message);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };
  const columns = [
    { key: 'name', header: 'School', primary: true, render: (row) => <span className="font-semibold text-slate-900">{row.name} <span className="ml-1 font-mono text-xs font-normal text-slate-500">{row.code}</span></span> },
    { key: 'departments', header: 'Departments', render: (row) => row.departments.map((department) => department.name).join(', ') || <span className="text-slate-400">None yet</span> },
    {
      key: 'actions', header: '', render: (row) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.name}`} onClick={() => setDialog({ type: 'form', school: row })} />
          <Button size="sm" variant="ghost" leftIcon={Trash2} aria-label={`Delete ${row.name}`} onClick={() => setDialog({ type: 'delete', school: row })} />
        </div>
      ),
    },
  ];
  return (
    <>
      <div className="mb-4 flex justify-end"><Button leftIcon={Plus} onClick={() => setDialog({ type: 'form' })}>Add school</Button></div>
      <Card className="overflow-hidden"><DataTable columns={columns} data={data?.schools} loading={loading} error={error} onRetry={reload} empty={{ icon: School, title: 'No schools yet', description: 'Add one to give its departments a Dean, or assign a university-wide Dean.' }} /></Card>
      {dialog?.type === 'form' && (
        <EntityFormModal open onClose={() => setDialog(null)} title={school ? `Edit ${school.name}` : 'Add school'} description="A department belongs to one school. Choosing it here moves it."
          initialValues={{ name: school?.name ?? '', code: school?.code ?? '', departmentIds: school?.departments.map((department) => department.id) ?? [] }}
          validate={(values) => ({ ...(values.name.trim().length < 2 && { name: 'Enter a name' }), ...(!values.code.trim() && { code: 'Enter a code' }) })}
          onSubmit={async (values) => {
            const body = { name: values.name.trim(), code: values.code.trim(), departmentIds: values.departmentIds };
            const { message } = school ? await outpassAdminApi.schools.update(school.id, body) : await outpassAdminApi.schools.create(body);
            toast.success(message);
            setDialog(null);
            reload();
          }}>
          {({ values, set, errors }) => (
            <>
              <FormField label="Name" htmlFor="sc-name" required error={errors.name}><Input id="sc-name" value={values.name} onChange={set('name')} maxLength={120} /></FormField>
              <FormField label="Code" htmlFor="sc-code" required error={errors.code}><Input id="sc-code" value={values.code} onChange={set('code')} maxLength={20} className="uppercase" /></FormField>
              <FormField label="Departments" error={errors.departmentIds}>
                <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
                  {data.departments.map((department) => {
                    const checked = values.departmentIds.includes(department.id);
                    const other = department.schoolId && department.schoolId !== school?.id && data.schools.find((item) => item.id === department.schoolId);
                    return (
                      <label key={department.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                        <input type="checkbox" className="size-4 accent-brand-600" checked={checked} onChange={() => set('departmentIds')(checked ? values.departmentIds.filter((id) => id !== department.id) : [...values.departmentIds, department.id])} />
                        <span>{department.name}{other && <span className="block text-xs text-slate-500">Now in {other.name}</span>}</span>
                      </label>
                    );
                  })}
                </div>
              </FormField>
            </>
          )}
        </EntityFormModal>
      )}
      <ConfirmDialog open={dialog?.type === 'delete'} onClose={() => setDialog(null)} onConfirm={remove} loading={busy} title={`Delete ${school?.name}?`} message="Only possible once it has no departments and no Dean. Past outpasses keep the school's name." confirmLabel="Delete school" />
    </>
  );
}
