import { useState } from 'react';
import { Building2, PencilLine, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import Switch from '@/components/ui/Switch.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { DEPARTMENT_KINDS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import EntityFormModal from '../components/EntityFormModal.jsx';

const kindOptions = Object.entries(DEPARTMENT_KINDS).map(([value, label]) => ({ value, label }));

/**
 * Departments that handle complaints (each category routes to one, and each
 * department's default supervisor receives new complaints), plus the state /
 * menu sections used to classify Food complaints.
 */
export default function DepartmentsPage() {
  useDocumentTitle('Departments');
  const toast = useToast();
  const departments = useAsync((signal) => adminApi.departments.list({ signal }), []);
  const states = useAsync((signal) => adminApi.stateClassifications.list({ signal }), []);
  const supervisors = useAsync((signal) => adminApi.complaints.lookups({ signal }).then((data) => data.supervisors ?? []), []);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);

  const departmentColumns = [
    {
      key: 'name',
      header: 'Department',
      primary: true,
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">
            {row.name} <span className="font-mono text-xs font-normal text-slate-500">{row.code}</span>
          </p>
          {row.description && <p className="text-xs text-slate-500">{row.description}</p>}
        </div>
      ),
    },
    { key: 'kind', header: 'Type', render: (row) => DEPARTMENT_KINDS[row.kind] ?? row.kind },
    { key: 'supervisor', header: 'Default supervisor', render: (row) => (row.defaultSupervisor ? <>{row.defaultSupervisor.fullName} {row.defaultSupervisor.isActive === false && <Badge tone="amber">Deactivated</Badge>}</> : <Badge tone="amber">None</Badge>) },
    {
      key: 'categories',
      header: 'Categories',
      hideOnMobile: true,
      render: (row) => (row.categories.length ? row.categories.map((category) => category.name).join(', ') : <span className="text-slate-400">—</span>),
    },
    { key: 'staff', header: 'Staff', render: (row) => row.staffCount },
    { key: 'open', header: 'Open', render: (row) => row.openComplaints },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.isActive ? 'green' : 'gray'}>{row.isActive ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.name}`} onClick={() => setDialog({ type: 'department', item: row })} />
          <Button size="sm" variant="ghost" leftIcon={Trash2} aria-label={`Delete ${row.name}`} onClick={() => setDialog({ type: 'delete', item: row })} />
        </div>
      ),
    },
  ];

  const stateColumns = [
    {
      key: 'name',
      header: 'Section',
      primary: true,
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">
            {row.name} <span className="font-mono text-xs font-normal text-slate-500">{row.code}</span>
          </p>
          {row.description && <p className="text-xs text-slate-500">{row.description}</p>}
        </div>
      ),
    },
    { key: 'order', header: 'Order', render: (row) => row.displayOrder },
    { key: 'complaints', header: 'Complaints', render: (row) => row.complaintCount },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={row.isActive ? 'green' : 'gray'}>{row.isActive ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.name}`} onClick={() => setDialog({ type: 'state', item: row })} />
        </div>
      ),
    },
  ];

  const saved = (message, which) => {
    toast.success(message);
    setDialog(null);
    which.reload();
  };

  const supervisorOptions = (supervisors.data ?? []).map((s) => ({ value: String(s.id), label: `${s.fullName}${s.employeeCode ? ` (${s.employeeCode})` : ''}` }));

  return (
    <>
      <PageHeader
        title="Departments & food sections"
        description="Each complaint category is handled by a department. New complaints go to the department's default supervisor."
      />

      <Card className="overflow-hidden">
        <CardHeader
          title="Departments"
          icon={Building2}
          action={
            <Button size="sm" leftIcon={Plus} onClick={() => setDialog({ type: 'department' })}>
              Add department
            </Button>
          }
        />
        <DataTable
          columns={departmentColumns}
          data={departments.data}
          loading={departments.loading}
          error={departments.error}
          onRetry={departments.reload}
          empty={{ icon: Building2, title: 'No departments yet' }}
        />
      </Card>

      <Card className="mt-6 overflow-hidden">
        <CardHeader
          title="Food state / menu sections"
          description="Students choose one of these when raising a Food complaint (for example Tamil Nadu, Andhra Pradesh, Kerala)."
          icon={UtensilsCrossed}
          action={
            <Button size="sm" leftIcon={Plus} onClick={() => setDialog({ type: 'state' })}>
              Add section
            </Button>
          }
        />
        <DataTable
          columns={stateColumns}
          data={states.data}
          loading={states.loading}
          error={states.error}
          onRetry={states.reload}
          empty={{ icon: UtensilsCrossed, title: 'No sections yet' }}
        />
      </Card>

      {dialog?.type === 'department' && (
        <EntityFormModal
          open
          onClose={() => setDialog(null)}
          title={dialog.item ? `Edit ${dialog.item.name}` : 'Add department'}
          initialValues={{
            name: dialog.item?.name ?? '',
            code: dialog.item?.code ?? '',
            kind: dialog.item?.kind ?? 'maintenance',
            isMaintenance: dialog.item?.isMaintenance ?? true,
            description: dialog.item?.description ?? '',
            defaultSupervisorId: dialog.item?.defaultSupervisor ? String(dialog.item.defaultSupervisor.id) : '',
            isActive: dialog.item?.isActive ?? true,
          }}
          validate={(values) => {
            const errors = {};
            if (values.name.trim().length < 2) errors.name = 'Enter a name';
            if (!/^[A-Za-z0-9_-]{2,20}$/.test(values.code.trim())) errors.code = 'Use 2–20 letters, digits, dashes or underscores';
            return errors;
          }}
          onSubmit={async (values) => {
            const body = {
              name: values.name.trim(),
              code: values.code.trim(),
              kind: values.kind,
              isMaintenance: values.isMaintenance,
              description: values.description.trim() || (dialog.item ? null : undefined),
              defaultSupervisorId: values.defaultSupervisorId ? Number(values.defaultSupervisorId) : null,
              isActive: values.isActive,
            };
            if (dialog.item) await adminApi.departments.update(dialog.item.id, body);
            else await adminApi.departments.create(body);
            saved(dialog.item ? 'Department updated.' : 'Department added.', departments);
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Name" htmlFor="dept-name" required error={errors.name}>
                <Input id="dept-name" value={values.name} onChange={set('name')} />
              </FormField>
              <FormField label="Code" htmlFor="dept-code" required error={errors.code}>
                <Input id="dept-code" value={values.code} onChange={set('code')} className="uppercase" placeholder="e.g. ELEC" />
              </FormField>
              <FormField label="Type" htmlFor="dept-kind" error={errors.kind}>
                <Select id="dept-kind" value={values.kind} onChange={set('kind')} options={kindOptions} />
              </FormField>
              <FormField label="Default supervisor" htmlFor="dept-sup" error={errors.defaultSupervisorId} hint="Receives new complaints for this department.">
                <Select id="dept-sup" value={values.defaultSupervisorId} onChange={set('defaultSupervisorId')} placeholder="None" options={supervisorOptions} />
              </FormField>
              <FormField label="Description" htmlFor="dept-desc" error={errors.description} className="sm:col-span-2">
                <Textarea id="dept-desc" rows={2} value={values.description} onChange={set('description')} />
              </FormField>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>Maintenance work (counts in the maintenance staff pool)</span>
                <Switch checked={values.isMaintenance} onChange={set('isMaintenance')} label="Maintenance work" />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>Active</span>
                <Switch checked={values.isActive} onChange={set('isActive')} label="Active" />
              </div>
            </div>
          )}
        </EntityFormModal>
      )}

      {dialog?.type === 'state' && (
        <EntityFormModal
          open
          onClose={() => setDialog(null)}
          title={dialog.item ? `Edit ${dialog.item.name}` : 'Add food section'}
          initialValues={{
            code: dialog.item?.code ?? '',
            name: dialog.item?.name ?? '',
            description: dialog.item?.description ?? '',
            displayOrder: dialog.item?.displayOrder ?? 0,
            isActive: dialog.item?.isActive ?? true,
          }}
          validate={(values) => {
            const errors = {};
            if (!/^[A-Za-z]{2,5}$/.test(values.code.trim())) errors.code = 'Use 2–5 letters, e.g. TN';
            if (values.name.trim().length < 2) errors.name = 'Enter a name';
            return errors;
          }}
          onSubmit={async (values) => {
            const body = { code: values.code.trim(), name: values.name.trim(), description: values.description.trim() || (dialog.item ? null : undefined), isActive: values.isActive };
            if (dialog.item) await adminApi.stateClassifications.update(dialog.item.id, { ...body, displayOrder: Number(values.displayOrder) || 0 });
            else await adminApi.stateClassifications.create(body);
            saved(dialog.item ? 'Section updated.' : 'Section added.', states);
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Code" htmlFor="state-code" required error={errors.code}>
                <Input id="state-code" value={values.code} onChange={set('code')} className="uppercase" placeholder="TN" />
              </FormField>
              <FormField label="Name" htmlFor="state-name" required error={errors.name}>
                <Input id="state-name" value={values.name} onChange={set('name')} placeholder="Tamil Nadu" />
              </FormField>
              <FormField label="Description" htmlFor="state-desc" error={errors.description} className="sm:col-span-2">
                <Input id="state-desc" value={values.description} onChange={set('description')} placeholder="e.g. Tamil Nadu menu counter" />
              </FormField>
              {dialog.item && (
                <FormField label="Display order" htmlFor="state-order" error={errors.displayOrder}>
                  <Input id="state-order" type="number" min="0" value={values.displayOrder} onChange={set('displayOrder')} />
                </FormField>
              )}
              <div className="flex items-center justify-between gap-3 self-end rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>Active</span>
                <Switch checked={values.isActive} onChange={set('isActive')} label="Active" />
              </div>
            </div>
          )}
        </EntityFormModal>
      )}

      {dialog?.type === 'delete' && (
        <ConfirmDialog
          open
          title={`Delete ${dialog.item.name}?`}
          message="Departments with complaints can't be deleted; deactivate them instead. Categories using it will need another department."
          confirmLabel="Delete department"
          loading={busy}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await adminApi.departments.remove(dialog.item.id);
              saved('Department deleted.', departments);
            } catch (err) {
              toast.error(getErrorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </>
  );
}
