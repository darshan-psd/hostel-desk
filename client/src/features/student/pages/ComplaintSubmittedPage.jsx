import { useParams } from 'react-router-dom';
import { CircleCheckBig, FileSearch, Plus, Route } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import PhotoGrid from '@/components/complaints/PhotoGrid.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardFooter } from '@/components/ui/Card.jsx';
import CopyButton from '@/components/ui/CopyButton.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { formatDateTime } from '@/utils/format.js';

/** Confirmation shown right after a complaint is submitted. */
export default function ComplaintSubmittedPage() {
  useDocumentTitle('Complaint submitted');
  const { id } = useParams();
  const { data: complaint, loading, error, reload } = useAsync((signal) => studentApi.getComplaint(id, { signal }), [id]);

  if (loading) return <PageLoader label="Loading your complaint…" />;
  if (error) {
    return (
      <Card className="mx-auto max-w-2xl">
        {error.response?.status === 404 ? (
          <EmptyState
            icon={FileSearch}
            title="Complaint not found"
            description="It may belong to another account."
            action={<Button to="/student">Back to dashboard</Button>}
          />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </Card>
    );
  }

  const { location } = complaint;

  return (
    <div className="mx-auto max-w-3xl">
      <Card className="overflow-hidden">
        <div className="bg-linear-to-b from-emerald-50 to-white px-6 pb-7 pt-9 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50">
            <CircleCheckBig className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">Complaint submitted successfully</h1>
          <p className="mx-auto mt-2 max-w-md text-[15px] text-slate-500">
            Your complaint token is <span className="font-mono font-semibold text-slate-800">{complaint.ticketId}</span>. The hostel office has been notified.
            Use this token to track the complaint; it stays the same even if the complaint is reopened.
          </p>
          <div className="mt-5 inline-flex items-center gap-3 rounded-xl border border-slate-200 bg-white py-2 pl-4 pr-2 shadow-xs">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Token</span>
            <span className="font-mono text-lg font-bold tracking-tight text-slate-900">{complaint.ticketId}</span>
            <CopyButton text={complaint.ticketId} />
          </div>
        </div>

        <CardBody className="border-t border-slate-100">
          <div className="mb-5 flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
              <CategoryIcon icon={complaint.category.icon} className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">{complaint.title}</p>
              <p className="text-sm text-slate-500">{complaint.category.name}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              <StatusBadge status={complaint.status} />
              <PriorityBadge priority={complaint.priority} />
            </div>
          </div>

          <DescriptionList
            items={[
              { label: 'Submitted', value: formatDateTime(complaint.createdAt) },
              {
                label: 'Location',
                value: `Room ${location.roomNumber}, ${location.block.name}, ${location.hostel.name}`,
              },
              ...(complaint.description ? [{ label: 'Details', value: complaint.description, span: 2 }] : []),
            ]}
          />

          <div className="mt-6">
            <p className="mb-2.5 text-xs font-medium uppercase tracking-wide text-slate-400">Photos</p>
            <PhotoGrid images={complaint.images.complaint} />
          </div>
        </CardBody>

        <CardFooter>
          <Button variant="secondary" to="/student/complaints/new" leftIcon={Plus}>
            Raise another
          </Button>
          <Button to={`/student/complaints/${complaint.id}`} leftIcon={Route}>
            Track complaint
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
