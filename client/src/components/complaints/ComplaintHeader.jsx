import { CalendarDays, Clock, MapPin, Siren, TimerOff } from 'lucide-react';
import Badge from '@/components/ui/Badge.jsx';
import CopyButton from '@/components/ui/CopyButton.jsx';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import CategoryIcon from './CategoryIcon.jsx';
import PriorityBadge from './PriorityBadge.jsx';
import StatusBadge from './StatusBadge.jsx';

/** Top of every complaint detail page. */
export default function ComplaintHeader({ complaint, actions }) {
  const { location } = complaint;
  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-600">
          <CategoryIcon icon={complaint.category.icon} className="size-6" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-slate-500">{complaint.ticketId}</span>
            <CopyButton text={complaint.ticketId} className="-ml-1" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{complaint.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={complaint.status} />
            <PriorityBadge priority={complaint.priority} />
            {complaint.isOverdue && (
              <Badge tone="red">
                <TimerOff className="size-3" aria-hidden="true" /> Overdue
              </Badge>
            )}
            {complaint.reopenCount > 0 && <Badge tone="rose">Reopened ×{complaint.reopenCount}</Badge>}
            {complaint.escalationLevel > 0 && (
              <Badge tone="orange">
                <Siren className="size-3" aria-hidden="true" /> Escalated · level {complaint.escalationLevel}
              </Badge>
            )}
          </div>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden="true" />
              Room {location.roomNumber} · {location.block.name} · {location.hostel.name}
            </span>
            <span className="flex items-center gap-1.5" title={formatDateTime(complaint.createdAt)}>
              <CalendarDays className="size-4" aria-hidden="true" />
              Raised {formatRelative(complaint.createdAt)}
            </span>
            {complaint.dueAt && !['resolved', 'verified', 'closed', 'rejected', 'cancelled'].includes(complaint.status) && (
              <span className="flex items-center gap-1.5" title={formatDateTime(complaint.dueAt)}>
                <Clock className="size-4" aria-hidden="true" />
                Target {formatRelative(complaint.dueAt)}
              </span>
            )}
          </p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2 lg:justify-end">{actions}</div>}
    </div>
  );
}
