import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CircleCheckBig,
  CircleSlash,
  ClipboardCheck,
  Eye,
  FileSearch,
  Forward,
  Gauge,
  History,
  MessageSquare,
  RotateCcw,
  Star,
  TriangleAlert,
  Undo2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import ReopenHistoryCard from '@/components/complaints/ReopenHistoryCard.jsx';
import AssignmentCard from '@/components/complaints/AssignmentCard.jsx';
import ComplaintDetailsCard from '@/components/complaints/ComplaintDetailsCard.jsx';
import ComplaintHeader from '@/components/complaints/ComplaintHeader.jsx';
import ComplaintTimeline from '@/components/complaints/ComplaintTimeline.jsx';
import RemarksList from '@/components/complaints/RemarksList.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDateTime } from '@/utils/format.js';
import AdminRemarkForm from '../components/AdminRemarkForm.jsx';
import AssignDialog from '../components/AssignDialog.jsx';
import ForwardDialog from '../components/ForwardDialog.jsx';
import PriorityDialog from '../components/PriorityDialog.jsx';
import { useLookups } from '../hooks/useLookups.js';

const REASON_DIALOGS = {
  review: {
    title: 'Mark as under review',
    description: 'Lets the student know the hostel office has looked at the complaint.',
    label: 'Note',
    required: false,
    fieldName: 'note',
    confirmLabel: 'Mark under review',
    call: (api, id, text) => api.complaints.review(id, text),
    message: 'Marked as under review.',
  },
  approve: {
    title: 'Verify the work and resolve?',
    description: 'The complaint will be marked Resolved and the student asked to confirm and give feedback.',
    label: 'Note',
    required: false,
    fieldName: 'note',
    confirmLabel: 'Verify & resolve',
    tone: 'success',
    call: (api, id, text) => api.complaints.approve(id, text),
    message: 'Work verified. The complaint is resolved.',
  },
  rework: {
    title: 'Send back for more work',
    description: 'The staff member is notified and the complaint returns to In Progress.',
    label: 'What needs to be redone?',
    fieldName: 'note',
    confirmLabel: 'Send back',
    call: (api, id, text) => api.complaints.rework(id, text),
    message: 'Sent back to the staff member.',
  },
  close: {
    title: 'Close this complaint?',
    description: 'Closing is final. The student can still reopen it within the reopen window.',
    label: 'Closing note',
    required: false,
    fieldName: 'note',
    confirmLabel: 'Close complaint',
    call: (api, id, text) => api.complaints.close(id, text),
    message: 'Complaint closed.',
  },
  escalate: {
    title: 'Escalate this complaint?',
    description: 'Raises the escalation level and notifies the next level of management.',
    confirmLabel: 'Escalate',
    tone: 'danger',
    call: (api, id, text) => api.complaints.escalate(id, text),
    message: 'Complaint escalated.',
  },
  reject: {
    title: 'Reject this complaint?',
    description: 'The student will see your reason.',
    confirmLabel: 'Reject complaint',
    tone: 'danger',
    call: (api, id, text) => api.complaints.reject(id, text),
    message: 'Complaint rejected.',
  },
  cancel: {
    title: 'Cancel this complaint?',
    description: 'Any assigned staff member is released and notified. The student will see your reason.',
    confirmLabel: 'Cancel complaint',
    tone: 'danger',
    call: (api, id, text) => api.complaints.cancel(id, text),
    message: 'Complaint cancelled.',
  },
  reopen: {
    title: 'Reopen this complaint?',
    description: 'It keeps the same token and returns to the queue so it can be reviewed and reassigned.',
    confirmLabel: 'Reopen',
    call: (api, id, text) => api.complaints.reopen(id, text),
    message: 'Complaint reopened successfully. The original complaint token has been retained.',
  },
};

const REVIEW_ALERT = {
  admin: 'Check the completion photos and remarks, then verify the work or send it back. The supervisor normally does this.',
  supervisor: 'Check the completion photos and remarks, then verify the work or send it back.',
  warden: 'The supervisor is checking the completed work.',
  estate_manager: 'Check the completion photos and remarks, then verify the work or send it back. The supervisor normally does this.',
};

export default function AdminComplaintDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { api, base, role, isAdmin } = useConsole();
  const { data, loading, error, reload } = useAsync((signal) => api.complaints.get(id, { signal }), [id, api]);
  const lookups = useLookups();
  const [complaint, setComplaint] = useState(null);
  const [dialog, setDialog] = useState(null);
  const current = complaint?.id === Number(id) ? complaint : data;
  useDocumentTitle(current ? current.ticketId : 'Complaint');

  if (loading && !current) return <PageLoader label="Loading complaint…" />;
  if (error && !current) {
    return (
      <Card>
        {error.response?.status === 404 ? (
          <EmptyState icon={FileSearch} title="Complaint not found" action={<Button to={`${base}/complaints`}>All complaints</Button>} />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </Card>
    );
  }

  const can = (action) => current.actions.includes(action);
  const updated = (next, message) => {
    setComplaint(next);
    setDialog(null);
    if (message) toast.success(message);
  };
  const forwarded = (next) => {
    if (!next.leftScope) {
      updated(next, 'Complaint forwarded.');
      return;
    }
    // Forwarded to a department this manager doesn't cover: they can't open it any more.
    toast.success(`${next.ticketId} forwarded${next.department ? ` to ${next.department.name}` : ''}. It is no longer in your list.`);
    navigate(`${base}/complaints`, { replace: true });
  };
  const reasonConfig = REASON_DIALOGS[dialog];

  const actionButtons = [
    can('review') && { key: 'review', label: 'Mark under review', icon: Eye, variant: 'secondary' },
    can('forward') && { key: 'forward', label: 'Forward', icon: Forward, variant: 'secondary' },
    can('assign') && { key: 'assign', label: current.assignment ? 'Reassign' : 'Assign staff', icon: UserCheck, variant: current.assignment ? 'secondary' : 'primary' },
    can('approve') && { key: 'approve', label: 'Verify work', icon: CircleCheckBig, variant: 'success' },
    can('rework') && { key: 'rework', label: 'Request rework', icon: Undo2, variant: 'secondary' },
    can('close') && { key: 'close', label: 'Close complaint', icon: CircleSlash, variant: 'secondary' },
    can('priority') && { key: 'priority', label: 'Change priority', icon: Gauge, variant: 'secondary' },
    can('escalate') && { key: 'escalate', label: 'Escalate', icon: TriangleAlert, variant: 'secondary' },
    can('reopen') && { key: 'reopen', label: 'Reopen', icon: RotateCcw, variant: 'secondary' },
    can('reject') && { key: 'reject', label: 'Reject', icon: X, variant: 'ghost' },
    can('cancel') && { key: 'cancel', label: 'Cancel complaint', icon: Ban, variant: 'ghost' },
  ].filter(Boolean);

  return (
    <>
      <Button to={`${base}/complaints`} variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        All complaints
      </Button>
      <ComplaintHeader complaint={current} />

      {current.status === 'admin_review' && (
        <Alert tone="info" className="mb-6" title="Work completed: pending verification">
          {REVIEW_ALERT[role] ?? REVIEW_ALERT.supervisor}
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ComplaintDetailsCard complaint={current} showStudent showContact />

          <Card>
            <CardHeader title="Remarks" description="Choose who can see each remark." icon={MessageSquare} />
            <CardBody className="space-y-5">
              <RemarksList remarks={current.remarks} showVisibility />
              <AdminRemarkForm complaintId={current.id} onAdded={(next) => updated(next)} />
            </CardBody>
          </Card>

          <ReopenHistoryCard complaint={current} />

          {current.feedback && (
            <Card>
              <CardHeader title="Student feedback" description={`Submitted ${formatDateTime(current.feedback.updatedAt)}`} icon={Star} />
              <CardBody>
                <Stars value={current.feedback.rating} size="size-5" />
                {current.feedback.comments && <p className="mt-2 text-sm text-slate-700">“{current.feedback.comments}”</p>}
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Actions" icon={ClipboardCheck} />
            <CardBody className="space-y-2">
              {actionButtons.length ? (
                actionButtons.map((action) => (
                  <Button key={action.key} variant={action.variant} leftIcon={action.icon} fullWidth onClick={() => setDialog(action.key)} className="justify-start">
                    {action.label}
                  </Button>
                ))
              ) : (
                <p className="text-sm text-slate-500">No actions available for this status.</p>
              )}
            </CardBody>
          </Card>

          <AssignmentCard assignment={current.assignment} showContact />

          {current.assignments?.length > 1 && (
            <Card>
              <CardHeader title="Assignment history" icon={Users} />
              <CardBody>
                <ul className="space-y-3 text-sm">
                  {current.assignments.map((assignment) => (
                    <li key={assignment.id} className="flex items-start justify-between gap-2">
                      <div>
                        {isAdmin ? (
                          <Link to={`/admin/staff/${assignment.staff.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                            {assignment.staff.fullName}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-800">{assignment.staff.fullName}</span>
                        )}
                        <p className="text-xs text-slate-500">
                          {formatDateTime(assignment.assignedAt)} by {assignment.assignedBy ?? '—'}
                        </p>
                      </div>
                      <span className="text-xs text-slate-500">{assignment.endedAt ? assignment.endReason : 'Current'}</span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title="Status history" icon={History} />
            <CardBody>
              <ComplaintTimeline entries={current.timeline} />
            </CardBody>
          </Card>

          {(isAdmin || role === 'warden') && (
            <Card>
              <CardBody className="space-y-2 text-sm">
                <Link className="block font-medium text-brand-700 hover:text-brand-800" to={`${base}/students/${current.student.id}`}>
                  View student profile →
                </Link>
                {isAdmin && (
                  <Link className="block font-medium text-brand-700 hover:text-brand-800" to={`/admin/rooms/${current.location.roomId}`}>
                    View room & its complaint history →
                  </Link>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {dialog === 'assign' && (
        <AssignDialog open complaint={current} staff={lookups.data?.staff} onClose={() => setDialog(null)} onAssigned={(next) => updated(next, `Assigned to ${next.assignment?.staff.fullName}.`)} />
      )}
      {dialog === 'forward' && (
        <ForwardDialog
          open
          complaint={current}
          departments={lookups.data?.departments}
          supervisors={lookups.data?.supervisors}
          onClose={() => setDialog(null)}
          onForwarded={forwarded}
        />
      )}
      {dialog === 'priority' && <PriorityDialog open complaint={current} onClose={() => setDialog(null)} onChanged={(next) => updated(next, 'Priority updated.')} />}
      {reasonConfig && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={reasonConfig.title}
          description={reasonConfig.description}
          label={reasonConfig.label ?? 'Reason'}
          required={reasonConfig.required ?? true}
          fieldName={reasonConfig.fieldName ?? 'reason'}
          confirmLabel={reasonConfig.confirmLabel}
          tone={reasonConfig.tone}
          onSubmit={async (text) => updated(await reasonConfig.call(api, current.id, text), reasonConfig.message)}
        />
      )}
    </>
  );
}
