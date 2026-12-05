import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardPlus } from 'lucide-react';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import Button from '@/components/ui/Button.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { formatDateTime, formatRelative } from '@/utils/format.js';

export default function RecentComplaints({ complaints, loading, canRaise }) {
  if (loading) {
    return (
      <ul className="divide-y divide-slate-100">
        {Array.from({ length: 3 }, (_, index) => (
          <li key={index} className="flex items-center gap-4 px-5 py-4 sm:px-6">
            <Skeleton className="size-10 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-5 w-20 rounded-full" />
          </li>
        ))}
      </ul>
    );
  }

  if (!complaints?.length) {
    return (
      <EmptyState
        compact
        icon={ClipboardPlus}
        title="No complaints yet"
        description="When something in your room needs fixing, raise a complaint and follow its progress here."
        action={canRaise ? <Button to="/student/complaints/new">Raise a complaint</Button> : null}
      />
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {complaints.map((complaint) => (
        <li key={complaint.id}>
          <Link
            to={`/student/complaints/${complaint.id}`}
            className="group flex items-start gap-4 px-5 py-4 outline-none transition hover:bg-slate-50 focus-visible:bg-brand-25 sm:px-6"
          >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600">
            <CategoryIcon icon={complaint.categoryIcon} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-slate-900 group-hover:text-brand-700">{complaint.title}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <span className="font-mono">{complaint.ticketId}</span>
              <span aria-hidden="true">·</span>
              <span>{complaint.categoryName}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={complaint.createdAt} title={formatDateTime(complaint.createdAt)}>
                {formatRelative(complaint.createdAt)}
              </time>
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StatusBadge status={complaint.status} />
            {['high', 'emergency'].includes(complaint.priority) && <PriorityBadge priority={complaint.priority} size="sm" />}
          </div>
          <ChevronRight className="mt-2 hidden size-4 shrink-0 text-slate-300 group-hover:text-brand-500 sm:block" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
