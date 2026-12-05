import { RotateCcw } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import { COMPLAINT_STATUS, ROLE_LABELS } from '@/constants/complaints.js';
import { formatDateTime } from '@/utils/format.js';
import PhotoGrid from './PhotoGrid.jsx';

/** Every reopen cycle of a complaint (same ticket), with the dates that were superseded. */
export default function ReopenHistoryCard({ complaint }) {
  if (!complaint.reopens?.length) return null;
  const photos = complaint.images.reopen ?? [];
  return (
    <Card>
      <CardHeader
        title="Reopen history"
        description={`Same token ${complaint.ticketId} · originally submitted ${formatDateTime(complaint.createdAt)}`}
        icon={RotateCcw}
      />
      <CardBody>
        <ol className="space-y-4">
          {[...complaint.reopens].sort((a, b) => b.reopenNumber - a.reopenNumber).map((cycle) => {
            const cyclePhotos = photos.filter((photo) => photo.reopenId === cycle.id);
            return (
              <li key={cycle.id} className="rounded-xl border border-rose-100 bg-rose-50/40 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">Reopen #{cycle.reopenNumber}</p>
                  <time className="text-xs text-slate-500" dateTime={cycle.reopenedAt}>
                    {formatDateTime(cycle.reopenedAt)}
                  </time>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  By {cycle.reopenedBy.name ?? ROLE_LABELS[cycle.reopenedBy.role] ?? cycle.reopenedBy.role} · was{' '}
                  {COMPLAINT_STATUS[cycle.previousStatus]?.label ?? cycle.previousStatus}
                  {cycle.previousResolvedAt ? ` · previously resolved ${formatDateTime(cycle.previousResolvedAt)}` : ''}
                  {cycle.previousClosedAt ? ` · closed ${formatDateTime(cycle.previousClosedAt)}` : ''}
                </p>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{cycle.reason}</p>
                {cyclePhotos.length > 0 && (
                  <div className="mt-3">
                    <PhotoGrid images={cyclePhotos} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </CardBody>
    </Card>
  );
}
