import { useState } from 'react';
import { PencilLine, Plus, Save, ScrollText, Tags } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { SwitchRow } from '@/features/reports/components/ReportUI.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { when } from '../outpassMeta.js';

const NUMBERS = [
  ['maxDurationHours', 'Longest outpass', 'hours', 1, 8760],
  ['minNoticeHours', 'Apply at least', 'hours before the exit', 0, 720],
  ['maxAdvanceDays', 'Apply at most', 'days before the exit', 1, 365],
  ['maxPendingRequests', 'Open applications per student', 'at the same time', 1, 20],
  ['maxAttachments', 'Supporting documents', 'files per application', 0, 10],
];

const EMERGENCY_ROLES = [['mentor', 'Mentor'], ['hod', 'HOD'], ['ad', 'AD'], ['dean', 'Dean']];

function PolicyForm({ initial, onSaved }) {
  const toast = useToast();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    for (const [key, , , min, max] of NUMBERS) {
      const value = Number(values[key]);
      if (values[key] === '' || !Number.isInteger(value) || value < min || value > max) found[key] = `Enter a whole number from ${min} to ${max}`;
    }
    if (values.declaration.trim().length < 10) found.declaration = 'Please write at least 10 characters';
    if (!values.emergencyApproverRoles?.length) found.emergencyApproverRoles = 'Choose at least one';
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const { message } = await outpassAdminApi.policy.save({
        ...Object.fromEntries(NUMBERS.map(([key]) => [key, Number(values[key])])), notifyWardenOnGeneration: values.notifyWardenOnGeneration, declaration: values.declaration.trim(), emergencyApproverRoles: values.emergencyApproverRoles ?? [],
      });
      toast.success(message);
      onSaved();
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setFormError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader title="Policy" icon={ScrollText} description={`Version ${initial.version}, saved ${when(initial.updatedAt)}. Applications keep the version they were submitted under.`} />
        <CardBody>
          {formError && <Alert tone="error" className="mb-4">{formError}</Alert>}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {NUMBERS.map(([key, label, hint, min, max]) => (
              <FormField key={key} label={label} hint={hint} htmlFor={`po-${key}`} error={errors[key]}><Input id={`po-${key}`} type="number" min={min} max={max} value={String(values[key])} onChange={set(key)} error={errors[key]} /></FormField>
            ))}
          </div>
          <FormField className="mt-5" label="Declaration the student confirms" htmlFor="po-declaration" error={errors.declaration}><Textarea id="po-declaration" rows={3} maxLength={1000} value={values.declaration} onChange={set('declaration')} error={errors.declaration} /></FormField>
          <div className="mt-5 max-w-lg"><SwitchRow label="Also tell the warden when the student generates the document" checked={values.notifyWardenOnGeneration} onChange={(notifyWardenOnGeneration) => setValues((current) => ({ ...current, notifyWardenOnGeneration }))} /></div>
          <fieldset className="mt-5 max-w-lg">
            <legend className="text-sm font-medium text-slate-800">Who may authorize an emergency outpass</legend>
            <p className="text-xs text-slate-500">Any one of them can approve; the other stages are then bypassed with their recorded reason. The Hostel Warden always gives the final approval.</p>
            {EMERGENCY_ROLES.map(([role, label]) => (
              <SwitchRow key={role} label={label} checked={(values.emergencyApproverRoles ?? []).includes(role)}
                onChange={(on) => setValues((current) => ({ ...current, emergencyApproverRoles: on ? [...(current.emergencyApproverRoles ?? []), role] : (current.emergencyApproverRoles ?? []).filter((r) => r !== role) }))} />
            ))}
            {!values.emergencyApproverRoles?.length && <p className="mt-1 text-xs text-red-600">Choose at least one.</p>}
          </fieldset>
        </CardBody>
        <CardFooter><Button type="submit" leftIcon={Save} loading={saving}>Save policy</Button></CardFooter>
      </Card>
    </form>
  );
}

const text = (value) => (value === null || value === undefined ? '' : String(value));
function TypeDialog({ type, onClose, onSaved }) {
  const toast = useToast();
  const numberOrNull = (value) => (value === '' ? null : Number(value));
  return (
    <EntityFormModal open onClose={onClose} title={type ? `Edit ${type.name}` : 'Add outpass type'} description="Empty limits use the policy above."
      initialValues={{ code: type?.code ?? '', name: type?.name ?? '', description: type?.description ?? '', requiresAttachment: type?.requiresAttachment ?? false, requiresEmergencyContact: type?.requiresEmergencyContact ?? false, maxDurationHours: text(type?.maxDurationHours), minNoticeHours: text(type?.minNoticeHours), displayOrder: text(type?.displayOrder ?? 100), isActive: type?.isActive ?? true }}
      validate={(values) => ({ ...(values.name.trim().length < 2 && { name: 'Enter a name' }), ...(!type && !/^[A-Za-z_]{2,30}$/.test(values.code.trim()) && { code: 'Use 2–30 letters or underscores' }) })}
      onSubmit={async ({ code, ...values }) => {
        const body = { ...values, name: values.name.trim(), description: values.description.trim() || null, maxDurationHours: numberOrNull(values.maxDurationHours), minNoticeHours: numberOrNull(values.minNoticeHours), displayOrder: Number(values.displayOrder) || 0 };
        const { message } = type ? await outpassAdminApi.types.update(type.id, body) : await outpassAdminApi.types.create({ ...body, description: body.description ?? undefined, code: code.trim() });
        toast.success(message);
        onSaved();
      }}>
      {({ values, set, errors }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" htmlFor="ot-name" required error={errors.name}><Input id="ot-name" value={values.name} onChange={set('name')} maxLength={60} /></FormField>
            <FormField label="Code" htmlFor="ot-code" required error={errors.code} hint={type ? 'Can’t be changed.' : 'e.g. MEDICAL'}><Input id="ot-code" value={values.code} onChange={set('code')} disabled={Boolean(type)} maxLength={30} className="uppercase" /></FormField>
            <FormField label="Longest outpass" hint="hours" htmlFor="ot-max" error={errors.maxDurationHours}><Input id="ot-max" type="number" min={1} max={8760} value={values.maxDurationHours} onChange={set('maxDurationHours')} /></FormField>
            <FormField label="Apply at least" hint="hours before the exit" htmlFor="ot-notice" error={errors.minNoticeHours}><Input id="ot-notice" type="number" min={0} max={720} value={values.minNoticeHours} onChange={set('minNoticeHours')} /></FormField>
            <FormField label="Position in the list" htmlFor="ot-order" error={errors.displayOrder}><Input id="ot-order" type="number" min={0} max={10000} value={values.displayOrder} onChange={set('displayOrder')} /></FormField>
          </div>
          <FormField label="Description" htmlFor="ot-description" error={errors.description} hint="Shown to the student."><Textarea id="ot-description" rows={2} maxLength={300} value={values.description} onChange={set('description')} /></FormField>
          <SwitchRow label="Needs a supporting document" checked={values.requiresAttachment} onChange={set('requiresAttachment')} />
          <SwitchRow label="Needs an emergency contact" checked={values.requiresEmergencyContact} onChange={set('requiresEmergencyContact')} />
          <SwitchRow label="Students can choose it" checked={values.isActive} onChange={set('isActive')} />
        </>
      )}
    </EntityFormModal>
  );
}

/** Limits, the declaration, and the kinds of outpass students can choose. */
export default function OutpassPoliciesPage() {
  useDocumentTitle('Outpass policies');
  const policy = useAsync((signal) => outpassAdminApi.policy.get({ signal }), []);
  const types = useAsync((signal) => outpassAdminApi.types.list({ signal }), []);
  const [editing, setEditing] = useState(null);
  const columns = [
    { key: 'name', header: 'Type', primary: true, render: (row) => <span className="font-semibold text-slate-900">{row.name} <span className="ml-1 font-mono text-xs font-normal text-slate-500">{row.code}</span></span> },
    { key: 'needs', header: 'Needs', render: (row) => [row.requiresAttachment && 'document', row.requiresEmergencyContact && 'emergency contact'].filter(Boolean).join(', ') || '—' },
    { key: 'max', header: 'Longest', render: (row) => (row.maxDurationHours ? `${row.maxDurationHours} h` : 'Policy') },
    { key: 'notice', header: 'Notice', render: (row) => (row.minNoticeHours === null ? 'Policy' : `${row.minNoticeHours} h`) },
    { key: 'active', header: 'Status', render: (row) => <Badge tone={row.isActive ? 'green' : 'gray'}>{row.isActive ? 'Active' : 'Off'}</Badge> },
    { key: 'actions', header: '', render: (row) => <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.name}`} onClick={() => setEditing({ type: row })} /> },
  ];
  return (
    <>
      <PageHeader title="Outpass Policies" description="Working days: Mentor → HOD → AD → Dean → Warden. Holidays (University Calendar): the Dean is skipped. Emergencies: one authorized approver, then the Warden." />
      <div className="space-y-6">
        {policy.error ? <Card><ErrorState onRetry={policy.reload} /></Card> : !policy.data ? <Skeleton className="h-72 w-full" /> : <PolicyForm key={policy.data.version} initial={policy.data} onSaved={policy.reload} />}
        <Card className="overflow-hidden">
          <CardHeader title="Outpass types" icon={Tags} action={<Button size="sm" leftIcon={Plus} onClick={() => setEditing({})}>Add type</Button>} />
          <DataTable columns={columns} data={types.data} loading={types.loading} error={types.error} onRetry={types.reload} empty={{ icon: Tags, title: 'No outpass types yet' }} />
        </Card>
      </div>
      {editing && <TypeDialog type={editing.type} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); types.reload(); }} />}
    </>
  );
}
