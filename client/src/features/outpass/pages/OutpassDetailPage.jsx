import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, CalendarClock, Check, Eye, FileText, GraduationCap, History, Paperclip, PencilLine, RotateCcw, Route, X } from 'lucide-react';
import { outpassApi, wardenNoticeApi } from '@/api/outpass.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatBytes } from '@/utils/files.js';
import { formatAcademicYear } from '@/utils/format.js';
import AdminActions from '../components/AdminActions.jsx';
import DecisionDialog from '../components/DecisionDialog.jsx';
import DocumentActions from '../components/DocumentActions.jsx';
import { OutpassStatus, OutpassTimeline, RequestKind } from '../components/OutpassUI.jsx';
import { DAY_TYPE, approveLabel, useOutpassPortal, when } from '../outpassMeta.js';

const NOTES = {
  APPROVED: ['success', 'Approved by the Mentor, HOD, Dean and Hostel Warden.'],
  EXPIRED: ['info', 'The authorised period has ended.'],
  CANCELLED: ['info', 'The student cancelled this application.'],
  REVOKED: ['error', 'This outpass was revoked and is no longer valid.'],
};

/** One application: the request, the progress, and the actions the signed-in role has. */
export default function OutpassDetailPage() {
  const { id } = useParams();
  const { api, base, role } = useOutpassPortal();
  const toast = useToast();
  const loaded = useAsync((signal) => api.get(id, { signal }), [api, id]);
  const [changed, setChanged] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(null);
  // Actions answer with the updated application.
  const outpass = changed?.id === loaded.data?.id ? (changed ?? loaded.data) : loaded.data;
  useDocumentTitle(outpass?.outpassNumber ?? 'Outpass');

  if (loaded.error) return <Card><ErrorState title={loaded.error.response?.status === 404 ? 'Outpass not found' : undefined} message={getErrorMessage(loaded.error)} onRetry={loaded.reload} /></Card>;
  if (!outpass || String(outpass.id) !== id) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64 w-full" /><Skeleton className="h-48 w-full" /></div>;

  const { student, can, wardenNotification: notice } = outpass;
  const isStudent = role === 'student';
  const note = NOTES[outpass.status];
  const rejected = outpass.approvals.find((approval) => approval.status === 'REJECTED');
  const run = async (key, action) => {
    setBusy(key);
    try {
      const result = await action();
      if (result?.message) toast.success(result.message);
      if (result) {
        setChanged(null);
        loaded.reload();
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Link to={`${base}/outpasses`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden="true" /> {isStudent ? 'My applications' : 'All outpasses'}
      </Link>
      <PageHeader
        eyebrow={outpass.type.name}
        title={outpass.outpassNumber ?? 'Draft application'}
        description={<span className="inline-flex flex-wrap items-center gap-2"><OutpassStatus status={outpass.status} /> {outpass.submittedAt ? `Submitted ${when(outpass.submittedAt)}` : 'Not submitted yet'}</span>}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {can.decide && (
              <>
                <Button variant="success" leftIcon={Check} onClick={() => setDialog('approve')}>{approveLabel(outpass)}</Button>
                <Button variant="danger" leftIcon={X} onClick={() => setDialog('reject')}>Reject Application</Button>
              </>
            )}
            <DocumentActions outpass={outpass} onChanged={setChanged} />
            {can.edit && <Button to={`${base}/outpasses/${id}/edit`} leftIcon={PencilLine}>Edit draft</Button>}
            {can.cancel && <Button variant="secondary" leftIcon={X} onClick={() => setDialog('cancel')}>Cancel application</Button>}
            {isStudent && rejected && <Button to={`/student/outpasses/new?from=${id}`} leftIcon={RotateCcw}>Apply again</Button>}
            {role === 'warden' && notice && !notice.readAt && <Button variant="secondary" leftIcon={Eye} loading={busy === 'read'} onClick={() => run('read', () => wardenNoticeApi.markRead(notice.id))}>Mark as read</Button>}
            {can.acknowledge && <Button leftIcon={BadgeCheck} loading={busy === 'ack'} onClick={() => run('ack', () => wardenNoticeApi.acknowledge(notice.id))}>Acknowledge</Button>}
            {role === 'admin' && <AdminActions outpass={outpass} onChanged={setChanged} />}
          </div>
        }
      />

      {note && <Alert tone={note[0]} className="mb-6">{note[1]}{outpass.cancelReason && ` Reason: ${outpass.cancelReason}`}{outpass.revokeReason && ` Reason: ${outpass.revokeReason}`}</Alert>}
      {rejected && <Alert tone="error" title={`Rejected by ${rejected.name}`} className="mb-6">{rejected.remarks}</Alert>}
      {isStudent && outpass.documentStatus === 'FAILED' && <Alert tone="warning" className="mb-6">The document could not be generated last time. Your approval is safe; please try again.</Alert>}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Request" icon={CalendarClock} />
            <CardBody>
              <DescriptionList items={[
                { label: 'Exit', value: when(outpass.exitAt) },
                { label: 'Return', value: when(outpass.returnAt) },
                { label: 'Destination', value: outpass.destination },
                { label: 'Emergency contact', value: outpass.emergencyContact },
                { label: 'Reason', value: <span className="whitespace-pre-wrap">{outpass.reason}</span>, span: 2 },
                { label: 'Request type', value: <RequestKind outpass={outpass} /> },
                { label: 'Calendar rule', value: outpass.dayType ? `${DAY_TYPE[outpass.dayType]?.label} · ${outpass.calendarRule?.name ?? 'Default'}` : null },
                ...(outpass.emergencyReason ? [{ label: 'Emergency reason', value: <span className="whitespace-pre-wrap">{outpass.emergencyReason}</span>, span: 2 }] : []),
                ...(outpass.emergencyContacts?.length ? [{ label: 'Contact the emergency approvers', span: 2, value: (
                  <ul className="space-y-1">{outpass.emergencyContacts.map((c) => (
                    <li key={c.role}>{c.label}: {c.name}{c.mobile && <> · <a className="text-brand-600 underline" href={`tel:${c.mobile}`}>{c.mobile}</a></>}{c.email && <> · <a className="text-brand-600 underline" href={`mailto:${c.email}`}>{c.email}</a></>}</li>
                  ))}</ul>) }] : []),
              ]} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Student" icon={GraduationCap}
              action={['admin', 'warden'].includes(role) && <Button size="sm" variant="ghost" to={`${base}/students/${student.id}`}>Student details</Button>} />
            <CardBody>
              <DescriptionList columns={3} items={[
                { label: 'Name', value: student.name },
                { label: 'Roll number', value: student.registerNumber },
                { label: 'Department', value: student.department },
                { label: 'Year & section', value: [formatAcademicYear(student.academicYear), student.section && `Section ${student.section}`].filter(Boolean).join(' · ') || null },
                { label: 'Hostel', value: student.hostel },
                { label: 'Room', value: [student.block, student.room].filter(Boolean).join(' · ') || null },
                { label: 'Email', value: student.email },
                { label: 'Phone', value: student.mobile },
                { label: 'Hostel Warden', value: outpass.warden },
              ]} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Supporting documents" icon={Paperclip} />
            <CardBody>
              {outpass.attachments.length ? (
                <ul className="space-y-2">
                  {outpass.attachments.map((file) => (
                    <li key={file.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
                      <FileText className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{file.name}</span>
                      <span className="text-xs text-slate-500">{formatBytes(file.size)}</span>
                      <Button size="sm" variant="ghost" loading={busy === `f${file.id}`} aria-label={`Download ${file.name}`} onClick={() => run(`f${file.id}`, () => outpassApi.attachment(outpass.id, file))}>Download</Button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-500">No documents were attached.</p>}
            </CardBody>
          </Card>

          {!isStudent && (
            <Card>
              <CardHeader title="Previous outpasses" description="This student's ten most recent other applications." icon={History} />
              <CardBody>
                {outpass.history.length ? (
                  <ul className="divide-y divide-slate-100">
                    {outpass.history.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{item.type} <span className="ml-1 font-mono text-xs font-normal text-slate-500">{item.outpassNumber}</span></p>
                          <p className="text-xs text-slate-500">{when(item.exitAt)} to {when(item.returnAt)}</p>
                        </div>
                        <OutpassStatus status={item.status} size="sm" />
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-slate-500">No earlier outpasses.</p>}
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title={isStudent ? 'Approval progress' : 'Approval history'} icon={Route} />
            <CardBody><OutpassTimeline steps={outpass.timeline} emailStatus={notice?.emailStatus} /></CardBody>
          </Card>
          {outpass.document && (
            <Card>
              <CardHeader title="Official document" icon={BadgeCheck} />
              <CardBody>
                <DescriptionList columns={1} items={[
                  { label: 'Reference', value: <span className="font-mono">{outpass.document.reference}</span> },
                  { label: 'Generated', value: when(outpass.document.generatedAt) },
                  { label: 'Version', value: outpass.document.version },
                ]} />
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {(dialog === 'approve' || dialog === 'reject') && <DecisionDialog outpass={outpass} decision={dialog} onClose={() => setDialog(null)} onDone={setChanged} />}
      <ReasonDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        tone="danger"
        title="Cancel this application?"
        description="It can't be reopened. You can apply again afterwards."
        label="Reason (optional)"
        confirmLabel="Cancel application"
        required={false}
        onSubmit={async (reason) => {
          const { data, message } = await outpassApi.cancel(outpass.id, reason);
          toast.success(message);
          setChanged(data);
        }}
      />
    </>
  );
}
