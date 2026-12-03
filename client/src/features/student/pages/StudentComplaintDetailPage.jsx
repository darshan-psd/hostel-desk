import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, FileSearch, History, MessageSquare, RotateCcw, Route, Star } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import AssignmentCard from '@/components/complaints/AssignmentCard.jsx';
import ComplaintDetailsCard from '@/components/complaints/ComplaintDetailsCard.jsx';
import ComplaintHeader from '@/components/complaints/ComplaintHeader.jsx';
import ComplaintProgress from '@/components/complaints/ComplaintProgress.jsx';
import ComplaintTimeline from '@/components/complaints/ComplaintTimeline.jsx';
import RemarksList from '@/components/complaints/RemarksList.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDateTime } from '@/utils/format.js';
import FeedbackForm from '../components/FeedbackForm.jsx';

/** Track Complaint: full progress, timeline, remarks, photos; reopen and feedback. */
export default function StudentComplaintDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => studentApi.getComplaint(id, { signal }), [id]);
  const [complaint, setComplaint] = useState(null);
  const [reopening, setReopening] = useState(false);
  const [editingFeedback, setEditingFeedback] = useState(false);
  const current = complaint?.id === Number(id) ? complaint : data;
  useDocumentTitle(current ? current.ticketId : 'Complaint');

  if (loading && !current) return <PageLoader label="Loading complaint…" />;
  if (error && !current) {
    return (
      <Card>
        {error.response?.status === 404 ? (
          <EmptyState icon={FileSearch} title="Complaint not found" description="It may belong to another account." action={<Button to="/student/complaints">My complaints</Button>} />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </Card>
    );
  }

  const canReopen = current.actions.includes('reopen');
  const canRate = current.actions.includes('feedback');

  return (
    <>
      <Button to="/student/complaints" variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        My complaints
      </Button>
      <ComplaintHeader
        complaint={current}
        actions={
          canReopen && (
            <Button variant="secondary" leftIcon={RotateCcw} onClick={() => setReopening(true)}>
              Not fixed? Reopen
            </Button>
          )
        }
      />

      <Card className="mb-6">
        <CardHeader title="Progress" icon={Route} />
        <CardBody>
          <ComplaintProgress status={current.status} timeline={current.timeline} />
        </CardBody>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {canRate && (
            <Card className="border-amber-200">
              <CardHeader
                title={current.feedback && !editingFeedback ? 'Your feedback' : 'How did we do?'}
                description={current.feedback && !editingFeedback ? `Submitted ${formatDateTime(current.feedback.updatedAt)}` : 'Rate the maintenance service for this complaint.'}
                icon={Star}
                action={
                  current.feedback && !editingFeedback ? (
                    <Button size="sm" variant="secondary" onClick={() => setEditingFeedback(true)}>
                      Edit
                    </Button>
                  ) : null
                }
              />
              <CardBody>
                {current.feedback && !editingFeedback ? (
                  <div>
                    <Stars value={current.feedback.rating} size="size-5" />
                    {current.feedback.comments && <p className="mt-2 text-sm text-slate-700">“{current.feedback.comments}”</p>}
                  </div>
                ) : (
                  <FeedbackForm
                    complaintId={current.id}
                    existing={current.feedback}
                    onSaved={(updated) => {
                      setComplaint(updated);
                      setEditingFeedback(false);
                    }}
                  />
                )}
              </CardBody>
            </Card>
          )}

          <ComplaintDetailsCard complaint={current} />

          <Card>
            <CardHeader title="Remarks" description="Updates from the hostel office and maintenance staff." icon={MessageSquare} />
            <CardBody>
              <RemarksList remarks={current.remarks} />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <AssignmentCard assignment={current.assignment} emptyText="The hostel office will assign a staff member soon." />
          <Card>
            <CardHeader title="Status history" icon={History} />
            <CardBody>
              <ComplaintTimeline entries={current.timeline} />
            </CardBody>
          </Card>
        </div>
      </div>

      <ReasonDialog
        open={reopening}
        onClose={() => setReopening(false)}
        title="Reopen this complaint?"
        description="Tell the hostel office what's still wrong. They'll review it and may send someone again."
        label="What's still not fixed?"
        placeholder="e.g. The fan stopped working again the next day."
        confirmLabel="Reopen complaint"
        onSubmit={async (reason) => {
          const updated = await studentApi.reopen(current.id, reason);
          setComplaint(updated);
          toast.success('Complaint reopened. The hostel office has been notified.');
        }}
      />
    </>
  );
}
