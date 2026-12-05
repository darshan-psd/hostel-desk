import { Link } from 'react-router-dom';
import { MessageSquareHeart, Star } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { formatDate } from '@/utils/format.js';
import FeedbackForm from '../components/FeedbackForm.jsx';

export default function StudentFeedbackPage() {
  useDocumentTitle('Feedback');
  const { data, loading, error, reload } = useAsync((signal) => studentApi.feedbackOverview({ signal }), []);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState onRetry={reload} />;

  return (
    <>
      <PageHeader title="Feedback" description="Rate the maintenance service for your resolved complaints. It helps the hostel office improve." />

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Waiting for your rating ({data.pending.length})</h2>
        {data.pending.length ? (
          <div className="grid gap-4 md:grid-cols-2">
            {data.pending.map((complaint) => (
              <Card key={complaint.id}>
                <CardHeader
                  title={
                    <Link to={`/student/complaints/${complaint.id}`} className="hover:text-brand-700">
                      {complaint.title}
                    </Link>
                  }
                  description={`${complaint.ticketId} · resolved ${formatDate(complaint.resolvedAt)}`}
                  icon={() => <CategoryIcon icon={complaint.categoryIcon} className="size-[18px]" />}
                />
                <CardBody>
                  <FeedbackForm complaintId={complaint.id} onSaved={reload} />
                </CardBody>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState compact icon={Star} title="Nothing to rate right now" description="When a complaint is resolved, you can rate the service here." />
          </Card>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Feedback you've given ({data.given.length})</h2>
        <Card className="overflow-hidden">
          {data.given.length ? (
            <ul className="divide-y divide-slate-100">
              {data.given.map((item) => (
                <li key={item.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:gap-4 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <Link to={`/student/complaints/${item.complaint.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                      {item.complaint.title}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {item.complaint.ticketId}
                      {item.staffName ? ` · handled by ${item.staffName}` : ''} · {formatDate(item.updatedAt)}
                    </p>
                    {item.comments && <p className="mt-1.5 text-sm text-slate-700">“{item.comments}”</p>}
                  </div>
                  <Stars value={item.rating} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={MessageSquareHeart} title="No feedback yet" />
          )}
        </Card>
      </section>
    </>
  );
}
