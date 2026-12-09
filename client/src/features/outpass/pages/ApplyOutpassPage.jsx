import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FileCheck2, Route, Save, Send, Trash2, UserRound } from 'lucide-react';
import { outpassApi, outpassApiFor, workflowPreview } from '@/api/outpass.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorCode, getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { formatAcademicYear } from '@/utils/format.js';
import AttachmentPicker from '../components/AttachmentPicker.jsx';
import { APPROVAL_STATUS, DAY_TYPE, toOptions, wallTime } from '../outpassMeta.js';

const api = outpassApiFor('student');

/** Checks that need no server. The policy (notice, duration, overlaps) is checked there. */
function check(values, type, fileCount, submitting) {
  const errors = {};
  if (!values.typeId) errors.typeId = 'Choose an outpass type';
  if (values.reason.trim().length < 5) errors.reason = 'Please write at least 5 characters';
  if (values.destination.trim().length < 2) errors.destination = 'Enter the destination';
  if (!values.exitAt) errors.exitAt = 'Choose the exit date and time';
  if (!values.returnAt) errors.returnAt = 'Choose the return date and time';
  else if (values.exitAt && values.returnAt <= values.exitAt) errors.returnAt = 'The return must be after the exit';
  if (submitting && (type?.requiresEmergencyContact || values.requestType === 'EMERGENCY') && !values.emergencyContact.trim()) errors.emergencyContact = 'An emergency contact is required for this request';
  if (submitting && values.requestType === 'EMERGENCY' && values.emergencyReason.trim().length < 5) errors.emergencyReason = 'Explain the emergency (at least 5 characters)';
  if (submitting && type?.requiresAttachment && !fileCount) errors.attachments = 'This outpass type needs a supporting document';
  if (submitting && !values.declaration) errors.declaration = 'Please confirm the declaration';
  return errors;
}

/** The approval route the server will apply to this date and request type (the calendar decides working day vs holiday). */
function RoutePreview({ date, requestType }) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => {
    if (!date) { setState({ data: null, error: '' }); return undefined; }
    const controller = new AbortController();
    workflowPreview(date, requestType, { signal: controller.signal })
      .then((data) => setState({ data, error: '' }))
      .catch((error) => { if (!controller.signal.aborted) setState({ data: null, error: getErrorMessage(error) }); });
    return () => controller.abort();
  }, [date, requestType]);
  const { data, error } = state;
  return (
    <div className="rounded-lg border border-gray-200 p-3 text-sm sm:col-span-1" aria-live="polite">
      <p className="mb-2 flex items-center gap-1.5 font-medium text-gray-700"><Route className="size-4" aria-hidden="true" />Approval route</p>
      {error ? <p className="text-red-600">{error}</p> : !data ? <p className="text-gray-500">Choose the exit date to see who must approve.</p> : (
        <>
          <p className="mb-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={DAY_TYPE[data.dayType]?.tone}>{data.dayTypeLabel}</Badge><span className="text-gray-500">{data.rule?.name}</span>
          </p>
          <ol className="flex flex-wrap gap-1.5">{data.stages.map((s) => (
            <li key={s.key}><Badge tone={s.state === 'SKIPPED_BY_POLICY' ? 'slate' : s.emergencyApprover ? 'rose' : 'gray'}>
              {s.label}{s.state === 'SKIPPED_BY_POLICY' ? ` · ${APPROVAL_STATUS.SKIPPED_BY_POLICY.label}` : s.emergencyApprover ? ' · may authorize' : ''}
            </Badge></li>
          ))}</ol>
        </>
      )}
    </div>
  );
}

function ApplicationForm({ options, source, draftId, previousId, onSaved }) {
  const { profile, authorities, problems, policy } = options;
  const navigate = useNavigate();
  const toast = useToast();
  const form = useRef(null);
  const [values, setValues] = useState({
    typeId: source ? String(source.type.id) : '', reason: source?.reason ?? '', destination: source?.destination ?? '',
    exitAt: draftId ? wallTime(source.exitAt) : '', returnAt: draftId ? wallTime(source.returnAt) : '', emergencyContact: source?.emergencyContact ?? '', declaration: false,
    requestType: source?.requestType ?? 'NORMAL', emergencyReason: source?.emergencyReason ?? '',
  });
  const [files, setFiles] = useState([]);
  const [removed, setRemoved] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const existing = (draftId ? source.attachments : []).filter((file) => !removed.includes(file.id));
  const { types } = options;
  const type = types.find((item) => String(item.id) === values.typeId);
  const maxHours = type?.maxDurationHours ?? policy.maxDurationHours;
  const notice = type?.minNoticeHours ?? policy.minNoticeHours;

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const showErrors = (found) => {
    setErrors(found);
    // Take the keyboard to the first problem.
    requestAnimationFrame(() => form.current?.querySelector('[aria-invalid="true"], #op-attachments[data-invalid]')?.focus());
  };

  const save = async (submit) => {
    const found = check(values, type, files.length + existing.length, submit);
    setFormError('');
    if (Object.keys(found).length) return showErrors(found);
    setBusy(submit ? 'submit' : 'draft');
    try {
      const { data, message } = await outpassApi.save(draftId, {
        ...values, reason: values.reason.trim(), destination: values.destination.trim(), emergencyContact: values.emergencyContact.trim(), emergencyReason: values.requestType === 'EMERGENCY' ? values.emergencyReason.trim() : '', submit, previousOutpassId: previousId, removeAttachmentIds: removed.join(','),
      }, files);
      toast.success(message);
      navigate(`/student/outpasses/${data.id}${submit ? '' : '/edit'}`, { replace: true });
      if (!submit) {
        // The saved files come back as part of the draft.
        setFiles([]);
        setBusy(null);
        onSaved();
      }
    } catch (err) {
      const fields = getFieldErrors(err);
      showErrors(fields);
      const missing = getErrorCode(err) === 'OUTPASS_ASSIGNMENT_MISSING';
      if (missing || !Object.keys(fields).length) setFormError(getErrorMessage(err));
      setBusy(null);
    }
    return undefined;
  };
  const remove = async () => {
    setBusy('delete');
    try {
      const { message } = await outpassApi.deleteDraft(draftId);
      toast.success(message);
      navigate('/student/outpasses', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(null);
      setDeleting(false);
    }
  };
  const field = (key) => ({ id: `op-${key}`, value: values[key], onChange: set(key), error: errors[key], 'aria-describedby': `op-${key}-message`, disabled: Boolean(busy) });

  return (
    <form ref={form} noValidate onSubmit={(event) => { event.preventDefault(); save(true); }} className="space-y-6">
      {problems.length > 0 && (
        <Alert tone="warning" title="You can't submit yet">
          <ul className="list-disc pl-4">{problems.map((problem) => <li key={problem.key}>{problem.message}</li>)}</ul>
          You can save a draft meanwhile. The hostel office can complete these details.
        </Alert>
      )}
      {formError && <Alert tone="error">{formError}</Alert>}

      <Card>
        <CardHeader title="Your details" description="Filled in from your student record. Ask the hostel office to correct anything that is wrong." icon={UserRound} />
        <CardBody>
          <DescriptionList columns={3} items={[
            { label: 'Name', value: profile.name }, { label: 'Roll number', value: profile.registerNumber }, { label: 'Department', value: profile.department },
            { label: 'Year', value: formatAcademicYear(profile.academicYear) }, { label: 'Section', value: profile.section }, { label: 'Hostel', value: profile.hostel },
            { label: 'Room', value: profile.room }, { label: 'Email', value: profile.email }, { label: 'Phone', value: profile.mobile },
            { label: 'Mentor', value: authorities.mentor }, { label: 'Head of Department', value: authorities.hod }, { label: 'AD', value: authorities.ad }, { label: 'Dean', value: authorities.dean }, { label: 'Hostel Warden', value: authorities.warden },
          ]} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Outpass request" icon={FileCheck2} />
        <CardBody>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label="Request type" htmlFor="op-requestType" required hint={values.requestType === 'EMERGENCY' ? 'One authorized approver, then the Warden. Misuse is recorded.' : 'Follows the working-day or holiday approval route.'}>
              <Select {...field('requestType')} options={[{ value: 'NORMAL', label: 'Normal' }, { value: 'EMERGENCY', label: 'Emergency (high priority)' }]} />
            </FormField>
            <RoutePreview date={values.exitAt.slice(0, 10)} requestType={values.requestType} />
            {values.requestType === 'EMERGENCY' && (
              <FormField className="sm:col-span-2" label="Emergency reason" htmlFor="op-emergencyReason" required error={errors.emergencyReason} hint="Shown to the approver who authorizes the emergency route.">
                <Textarea rows={3} {...field('emergencyReason')} maxLength={1000} />
              </FormField>
            )}
            <FormField label="Outpass type" htmlFor="op-typeId" required error={errors.typeId} hint={type?.description}>
              <Select {...field('typeId')} placeholder="Choose a type" options={toOptions(types)} />
            </FormField>
            <FormField label="Destination" htmlFor="op-destination" required error={errors.destination}>
              <Input {...field('destination')} maxLength={200} placeholder="Where are you going?" />
            </FormField>
            <FormField label="Exit date and time" htmlFor="op-exitAt" required error={errors.exitAt}
              hint={`${notice ? `Apply at least ${notice} hour(s) before. ` : ''}Up to ${policy.maxAdvanceDays} days ahead.`}>
              <Input type="datetime-local" {...field('exitAt')} min={wallTime(new Date())} />
            </FormField>
            <FormField label="Return date and time" htmlFor="op-returnAt" required error={errors.returnAt} hint={`At most ${maxHours % 24 ? `${maxHours} hours` : `${maxHours / 24} day(s)`} after the exit.`}>
              <Input type="datetime-local" {...field('returnAt')} min={values.exitAt || wallTime(new Date())} />
            </FormField>
            <FormField label="Emergency contact" htmlFor="op-emergencyContact" required={Boolean(type?.requiresEmergencyContact) || values.requestType === 'EMERGENCY'} error={errors.emergencyContact} hint="Mobile number of a parent or guardian.">
              <Input type="tel" inputMode="tel" {...field('emergencyContact')} maxLength={15} placeholder="10-digit mobile" />
            </FormField>
            <FormField className="sm:col-span-2" label="Reason" htmlFor="op-reason" required error={errors.reason} hint={`${values.reason.length} of 1000 characters`}>
              <Textarea rows={4} {...field('reason')} maxLength={1000} />
            </FormField>
            {policy.maxAttachments > 0 && (
              <FormField className="sm:col-span-2" label="Supporting documents" htmlFor="op-attachments" required={Boolean(type?.requiresAttachment)} error={errors.attachments} hint={`PDF, JPG, PNG or WebP, up to ${policy.maxAttachments} files of ${policy.maxFileMb} MB each.`}>
                <AttachmentPicker id="op-attachments" files={files} existing={existing} maxFiles={policy.maxAttachments} maxSizeMb={policy.maxFileMb} invalid={Boolean(errors.attachments)} disabled={Boolean(busy)}
                  onChange={(next) => { setFiles(next); setErrors((current) => ({ ...current, attachments: undefined })); }} onRemoveExisting={(id) => setRemoved((current) => [...current, id])} />
              </FormField>
            )}
            <FormField className="sm:col-span-2" error={errors.declaration} htmlFor="op-declaration">
              <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
                <input id="op-declaration" type="checkbox" checked={values.declaration} onChange={set('declaration')} disabled={Boolean(busy)} aria-invalid={errors.declaration ? true : undefined} aria-describedby="op-declaration-message" className="mt-0.5 size-4 shrink-0 accent-brand-600" />
                <span>{policy.declaration}</span>
              </label>
            </FormField>
          </div>
        </CardBody>
        <CardFooter className="flex flex-wrap justify-end gap-2">
          {draftId && <Button variant="ghost" leftIcon={Trash2} className="mr-auto" disabled={Boolean(busy)} onClick={() => setDeleting(true)}>Delete draft</Button>}
          <Button variant="secondary" leftIcon={Save} loading={busy === 'draft'} disabled={Boolean(busy)} onClick={() => save(false)}>Save draft</Button>
          <Button type="submit" leftIcon={Send} loading={busy === 'submit'} disabled={Boolean(busy) || problems.length > 0}>Submit application</Button>
        </CardFooter>
      </Card>
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={remove} loading={busy === 'delete'} title="Delete this draft?" message="The draft and its documents are removed." confirmLabel="Delete draft" />
    </form>
  );
}

/** New application, a saved draft (`:id/edit`), or a new one based on a rejected one (`?from=`). */
export default function ApplyOutpassPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const from = id ? null : params.get('from');
  useDocumentTitle(id ? 'Edit draft' : 'Apply outpass');
  const { data, error, reload } = useAsync(
    async (signal) => {
      const [options, source] = await Promise.all([outpassApi.options({ signal }), id || from ? api.get(id ?? from, { signal }) : null]);
      return { options, source, key: id ?? from ?? 'new' };
    },
    [id, from],
  );
  const current = data?.key === (id ?? from ?? 'new') ? data : null;
  return (
    <>
      <PageHeader title={id ? 'Edit Draft' : 'Apply Outpass'} description="Working days: Mentor → HOD → AD → Dean → Warden. Holidays: Mentor → HOD → AD → Warden. Emergencies: one authorized approver → Warden. Generate the outpass after the Warden approves." />
      {error ? (
        <Card><ErrorState message={getErrorMessage(error)} onRetry={reload} /></Card>
      ) : !current ? (
        <div className="space-y-6"><Skeleton className="h-56 w-full" /><Skeleton className="h-96 w-full" /></div>
      ) : id && !current.source.can.edit ? (
        <Alert tone="info" action={<Button size="sm" to={`/student/outpasses/${id}`}>View application</Button>}>This application was already submitted, so it can&apos;t be edited.</Alert>
      ) : (
        <ApplicationForm key={current.key} options={current.options} source={current.source} draftId={id} previousId={from ?? undefined} onSaved={reload} />
      )}
    </>
  );
}
