import { useState } from 'react';
import { GraduationCap, PencilLine, ShieldCheck, UserCheck, UserMinus, UserRoundX } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import Select from '@/components/ui/Select.jsx';
import { ACADEMIC_STATUS, ACCOUNT_STATUS } from '@/constants/complaints.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDate, formatDateTime } from '@/utils/format.js';
import EntityFormModal from './EntityFormModal.jsx';

const academicOptions = Object.entries(ACADEMIC_STATUS).map(([value, meta]) => ({ value, label: meta.label }));
const ACTION_LABELS = {
  deactivated: 'Deactivated',
  reactivated: 'Reactivated',
  active: 'Account set to active',
  inactive: 'Account set to inactive',
  suspended: 'Account suspended',
  academic_status_changed: 'Academic record updated',
  deactivation_recommended: 'Deactivation recommended',
  complaint_restricted: 'Complaints restricted',
  restriction_removed: 'Complaint restriction lifted',
};

/**
 * Account and academic lifecycle for one student. Admins can deactivate,
 * reactivate, suspend and edit the academic record; wardens can recommend a
 * deactivation for the admin to decide. History is append-only.
 */
export default function StudentLifecycleCard({ student, onChanged }) {
  const { isAdmin, role, api } = useConsole();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const lifecycle = student.lifecycle ?? {};
  const account = lifecycle.accountStatus ?? student.accountStatus;
  const deactivated = account === 'deactivated';
  const done = (message) => {
    setDialog(null);
    toast.success(message);
    onChanged?.();
  };

  return (
    <Card>
      <CardHeader title="Account lifecycle" icon={GraduationCap} />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={ACCOUNT_STATUS[account]?.tone ?? 'gray'}>{ACCOUNT_STATUS[account]?.label ?? account}</Badge>
          {lifecycle.academicStatus && <Badge tone={ACADEMIC_STATUS[lifecycle.academicStatus]?.tone ?? 'gray'}>{ACADEMIC_STATUS[lifecycle.academicStatus]?.label}</Badge>}
          {lifecycle.complaintRestricted && <Badge tone="red">Complaints restricted</Badge>}
        </div>

        {deactivated && lifecycle.deactivationReason && (
          <Alert tone="warning" title={`Deactivated ${formatDate(lifecycle.deactivatedAt)}${lifecycle.deactivatedBy ? ` by ${lifecycle.deactivatedBy}` : ''}`}>
            {lifecycle.deactivationReason}
          </Alert>
        )}
        {lifecycle.complaintRestricted && lifecycle.complaintRestrictionReason && (
          <Alert tone="warning" title="Complaint submission restricted">
            {lifecycle.complaintRestrictionReason} Emergency complaints are still accepted.
          </Alert>
        )}
        {lifecycle.pendingRecommendation && (
          <Alert tone="info" title={`Deactivation recommended by ${lifecycle.pendingRecommendation.requestedBy}`}>
            {lifecycle.pendingRecommendation.reason}
            {isAdmin && ' Decide it under Students → Deactivation requests.'}
          </Alert>
        )}

        <DescriptionList
          columns={1}
          items={[
            { label: 'Course', value: lifecycle.course ?? '—' },
            { label: 'Admission year', value: lifecycle.admissionYear ?? '—' },
            { label: 'Expected graduation', value: formatDate(lifecycle.expectedGraduationDate) },
            { label: 'Actual graduation', value: formatDate(lifecycle.actualGraduationDate) },
          ]}
        />

        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <>
              <Button size="sm" variant="secondary" leftIcon={PencilLine} onClick={() => setDialog('academic')}>
                Edit academic record
              </Button>
              {deactivated ? (
                <Button size="sm" variant="success" leftIcon={UserCheck} onClick={() => setDialog('reactivate')}>
                  Reactivate
                </Button>
              ) : (
                <>
                  {account !== 'suspended' && (
                    <Button size="sm" variant="ghost" leftIcon={UserRoundX} onClick={() => setDialog('suspend')}>
                      Suspend
                    </Button>
                  )}
                  {account === 'suspended' && (
                    <Button size="sm" variant="ghost" leftIcon={ShieldCheck} onClick={() => setDialog('activate')}>
                      Lift suspension
                    </Button>
                  )}
                  <Button size="sm" variant="danger" leftIcon={UserMinus} onClick={() => setDialog('deactivate')}>
                    Deactivate
                  </Button>
                </>
              )}
            </>
          )}
          {role === 'warden' && !deactivated && !lifecycle.pendingRecommendation && (
            <Button size="sm" variant="secondary" leftIcon={UserMinus} onClick={() => setDialog('recommend')}>
              Recommend deactivation
            </Button>
          )}
        </div>

        {lifecycle.history?.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">History</p>
            <ul className="space-y-2.5 text-sm">
              {lifecycle.history.map((event) => (
                <li key={event.id}>
                  <p className="font-medium text-slate-800">
                    {ACTION_LABELS[event.action] ?? event.action}
                    {event.toAccountStatus && event.toAccountStatus !== event.fromAccountStatus && (
                      <span className="font-normal text-slate-500"> → {ACCOUNT_STATUS[event.toAccountStatus]?.label ?? event.toAccountStatus}</span>
                    )}
                  </p>
                  {event.reason && <p className="text-slate-600">{event.reason}</p>}
                  <p className="text-xs text-slate-500">
                    {formatDateTime(event.createdAt)}
                    {event.performedBy && ` · ${event.performedBy}`}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>

      {dialog === 'deactivate' && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={`Deactivate ${student.fullName}?`}
          description="They can no longer sign in or raise complaints. Their records and complaint history are kept, and the account can be reactivated."
          tone="danger"
          confirmLabel="Deactivate account"
          onSubmit={async (reason) => {
            await adminApi.students.deactivate(student.id, { reason });
            done('Student account deactivated successfully. Previous complaint records have been preserved.');
          }}
        />
      )}
      {dialog === 'reactivate' && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={`Reactivate ${student.fullName}?`}
          description="They can sign in and raise complaints again."
          confirmLabel="Reactivate"
          onSubmit={async (reason) => {
            await adminApi.students.reactivate(student.id, { reason, academicStatus: 'active' });
            done('Student account reactivated.');
          }}
        />
      )}
      {(dialog === 'suspend' || dialog === 'activate') && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={dialog === 'suspend' ? 'Suspend this account?' : 'Lift the suspension?'}
          description={dialog === 'suspend' ? 'The student cannot sign in while suspended.' : 'The student can sign in again.'}
          tone={dialog === 'suspend' ? 'danger' : 'primary'}
          confirmLabel={dialog === 'suspend' ? 'Suspend' : 'Lift suspension'}
          onSubmit={async (reason) => {
            await adminApi.students.setStatus(student.id, { status: dialog === 'suspend' ? 'suspended' : 'active', reason });
            done('Account status updated.');
          }}
        />
      )}
      {dialog === 'recommend' && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title="Recommend deactivation"
          description="The admin reviews your recommendation and decides. Nothing changes until then."
          confirmLabel="Send recommendation"
          onSubmit={async (reason) => {
            await api.students.recommendDeactivation(student.id, { reason });
            done('Recommendation sent to the admin.');
          }}
        />
      )}
      {dialog === 'academic' && (
        <EntityFormModal
          open
          onClose={() => setDialog(null)}
          title="Academic record"
          description="Changes are recorded in the student's lifecycle history."
          initialValues={{
            course: lifecycle.course ?? '',
            admissionYear: lifecycle.admissionYear ?? '',
            expectedGraduationDate: lifecycle.expectedGraduationDate?.slice(0, 10) ?? '',
            actualGraduationDate: lifecycle.actualGraduationDate?.slice(0, 10) ?? '',
            academicStatus: lifecycle.academicStatus ?? 'active',
            reason: '',
          }}
          onSubmit={async (values) => {
            await adminApi.students.updateAcademic(student.id, {
              course: values.course,
              admissionYear: values.admissionYear ? Number(values.admissionYear) : null,
              expectedGraduationDate: values.expectedGraduationDate || null,
              actualGraduationDate: values.actualGraduationDate || null,
              academicStatus: values.academicStatus,
              reason: values.reason || undefined,
            });
            done('Academic record updated.');
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Course" htmlFor="ac-course" error={errors.course}>
                <Input id="ac-course" value={values.course} onChange={set('course')} placeholder="e.g. B.E. Computer Science" />
              </FormField>
              <FormField label="Admission year" htmlFor="ac-admission" error={errors.admissionYear}>
                <Input id="ac-admission" type="number" value={values.admissionYear} onChange={set('admissionYear')} />
              </FormField>
              <FormField label="Expected graduation" htmlFor="ac-expected" error={errors.expectedGraduationDate}>
                <Input id="ac-expected" type="date" value={values.expectedGraduationDate} onChange={set('expectedGraduationDate')} />
              </FormField>
              <FormField label="Actual graduation" htmlFor="ac-actual" error={errors.actualGraduationDate}>
                <Input id="ac-actual" type="date" value={values.actualGraduationDate} onChange={set('actualGraduationDate')} />
              </FormField>
              <FormField label="Academic status" htmlFor="ac-status" error={errors.academicStatus}>
                <Select id="ac-status" value={values.academicStatus} onChange={set('academicStatus')} options={academicOptions} />
              </FormField>
              <FormField label="Reason for change" htmlFor="ac-reason" error={errors.reason}>
                <Input id="ac-reason" value={values.reason} onChange={set('reason')} placeholder="Optional" />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}
    </Card>
  );
}
