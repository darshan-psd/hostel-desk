import { Link } from 'react-router-dom';
import { ChevronRight, TimerOff } from 'lucide-react';
import Badge from '@/components/ui/Badge.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { cn } from '@/utils/cn.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import CategoryIcon from './CategoryIcon.jsx';
import PriorityBadge from './PriorityBadge.jsx';
import StatusBadge from './StatusBadge.jsx';

/**
 * Card-style complaint list (student and staff portals).
 * @param {{ items: any[], loading: boolean, linkTo: (item) => string, showStudent?: boolean, showStaff?: boolean,
 *           dateField?: 'createdAt'|'myCompletedAt'|'statusChangedAt', empty: object }} props
 */
export default function ComplaintCardList({ items, loading, linkTo, showStudent = false, showStaff = true, dateField = 'createdAt', dateLabel = 'Raised', empty }) {
  if (loading) {
    return (
      <ul className="divide-y divide-slate-100">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index} className="flex items-center gap-4 px-5 py-4">
            <Skeleton className="size-10 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  if (!items?.length) return <EmptyState compact {...empty} />;

  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            to={linkTo(item)}
            className={cn(
              'group flex items-start gap-4 px-5 py-4 outline-none transition hover:bg-slate-50 focus-visible:bg-brand-25 sm:px-6',
              item.priority === 'emergency' && !['resolved', 'rejected', 'cancelled'].includes(item.status) && 'bg-red-50/40',
            )}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600">
              <CategoryIcon icon={item.categoryIcon} className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="truncate font-medium text-slate-900 group-hover:text-brand-700">{item.title}</p>
                {item.isOverdue && (
                  <Badge tone="red" size="sm">
                    <TimerOff className="size-3" aria-hidden="true" /> Overdue
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className="font-mono">{item.ticketId}</span>
                <span aria-hidden="true">·</span>
                <span>Room {item.location.roomNumber}, {item.location.block.name}, {item.location.hostel.code}</span>
                {showStudent && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.student.fullName}</span>
                  </>
                )}
                {showStaff && item.staff && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.staff.fullName}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <time dateTime={item[dateField]} title={formatDateTime(item[dateField])}>
                  {dateLabel} {formatRelative(item[dateField])}
                </time>
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <StatusBadge status={item.status} />
              {item.priority !== 'medium' && item.priority !== 'low' && <PriorityBadge priority={item.priority} size="sm" />}
            </div>
            <ChevronRight className="mt-2 hidden size-4 shrink-0 text-slate-300 group-hover:text-brand-500 sm:block" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
