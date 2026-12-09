import { useState } from 'react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import Select from '@/components/ui/Select.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useToast } from '@/hooks/useToast.js';
import { STAGES } from '../outpassMeta.js';

/** Hand an undecided stage to another approver. It never approves anything. */
function ReassignDialog({ outpass, onClose, onDone }) {
  const toast = useToast();
  const { data: faculty } = useAsync((signal) => outpassAdminApi.faculty({ signal }), []);
  const open = STAGES.filter((stage) => ['PENDING', 'WAITING'].includes(outpass.approvals.find((a) => a.role === stage.key)?.status));
  return (
    <EntityFormModal
      open
      onClose={onClose}
      title="Reassign an approval"
      description="The new approver still has to decide. Both people, the student and the audit history are informed."
      submitLabel="Reassign"
      initialValues={{ role: STAGES.find((stage) => stage.status === outpass.status)?.role ?? 'mentor', facultyId: '', reason: '' }}
      validate={(values) => ({ ...(!values.facultyId && { facultyId: 'Choose a person' }), ...(values.reason.trim().length < 5 && { reason: 'Please write at least 5 characters' }) })}
      onSubmit={async (values) => {
        const { data, message } = await outpassAdminApi.reassign(outpass.id, { role: values.role, facultyId: Number(values.facultyId), reason: values.reason.trim() });
        toast.success(message);
        onDone(data);
        onClose();
      }}
    >
      {({ values, set, errors }) => {
        const current = outpass.approvals.find((approval) => approval.role === values.role);
        return (
          <>
            <FormField label="Stage" htmlFor="ra-role" required error={errors.role} hint={current && `Now with ${current.name}`}>
              <Select id="ra-role" value={values.role} onChange={(event) => { set('role')(event); set('facultyId')(''); }} options={open.map((stage) => ({ value: stage.role, label: stage.label }))} />
            </FormField>
            <FormField label="New approver" htmlFor="ra-faculty" required error={errors.facultyId}>
              <Select id="ra-faculty" value={values.facultyId} onChange={set('facultyId')} placeholder="Choose a person"
                options={(faculty ?? []).filter((person) => person.role === values.role).map((person) => ({ value: String(person.id), label: `${person.name} (${person.code})` }))} />
            </FormField>
            <FormField label="Reason" htmlFor="ra-reason" required error={errors.reason}>
              <Textarea id="ra-reason" rows={3} maxLength={500} value={values.reason} onChange={set('reason')} />
            </FormField>
          </>
        );
      }}
    </EntityFormModal>
  );
}

export default function AdminActions({ outpass, onChanged }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  return (
    <>
      {outpass.can.reassign && <Button variant="secondary" onClick={() => setDialog('reassign')}>Reassign approval</Button>}
      {outpass.can.revoke && <Button variant="danger" onClick={() => setDialog('revoke')}>Revoke outpass</Button>}
      {dialog === 'reassign' && <ReassignDialog outpass={outpass} onClose={() => setDialog(null)} onDone={onChanged} />}
      <ReasonDialog
        open={dialog === 'revoke'}
        onClose={() => setDialog(null)}
        tone="danger"
        title="Revoke this approved outpass?"
        description="It stops being valid at once, and later copies of the document are marked as revoked. The student and the warden are told. This can't be undone."
        confirmLabel="Revoke outpass"
        onSubmit={async (reason) => {
          const { data, message } = await outpassAdminApi.revoke(outpass.id, reason);
          toast.success(message);
          onChanged(data);
        }}
      />
    </>
  );
}
