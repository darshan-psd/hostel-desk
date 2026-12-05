import { cn } from '@/utils/cn.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import { notificationStyle } from './notificationStyle.js';

export default function NotificationItem({ notification, onOpen, compact = false }) {
  const { icon: Icon, classes } = notificationStyle(notification.type);
  return (
    <button
      type="button"
      onClick={() => onOpen(notification)}
      className={cn(
        'flex w-full items-start gap-3 text-left outline-none transition hover:bg-slate-50 focus-visible:bg-brand-25',
        compact ? 'px-4 py-3' : 'px-5 py-4 sm:px-6',
        !notification.isRead && 'bg-brand-25/60',
      )}
    >
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', classes)}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn('text-sm text-slate-900', notification.isRead ? 'font-medium' : 'font-semibold')}>{notification.title}</span>
          {!notification.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
        </span>
        <span className={cn('mt-0.5 block text-sm text-slate-600', compact && 'line-clamp-2')}>{notification.message}</span>
        <time className="mt-1 block text-xs text-slate-400" dateTime={notification.createdAt} title={formatDateTime(notification.createdAt)}>
          {formatRelative(notification.createdAt)}
        </time>
      </span>
    </button>
  );
}
