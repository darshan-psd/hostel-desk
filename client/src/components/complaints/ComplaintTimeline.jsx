import { COMPLAINT_STATUS, ROLE_LABELS } from '@/constants/complaints.js';
import { cn } from '@/utils/cn.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';

// Full class strings so Tailwind keeps them.
const DOT = {
  blue: 'bg-sky-500 ring-sky-100',
  indigo: 'bg-indigo-500 ring-indigo-100',
  violet: 'bg-violet-500 ring-violet-100',
  cyan: 'bg-cyan-500 ring-cyan-100',
  amber: 'bg-amber-500 ring-amber-100',
  teal: 'bg-teal-500 ring-teal-100',
  orange: 'bg-orange-500 ring-orange-100',
  green: 'bg-emerald-500 ring-emerald-100',
  red: 'bg-red-500 ring-red-100',
  rose: 'bg-rose-500 ring-rose-100',
  gray: 'bg-slate-400 ring-slate-100',
  emerald: 'bg-green-600 ring-green-100',
  slate: 'bg-slate-600 ring-slate-200',
};

/** Events that are not status changes (forwarding, escalation, supervisor routing) keep the status colour but show their own label. */
const EVENT_TONES = { escalated: 'orange', forwarded: 'indigo', supervisor_assigned: 'indigo', reopened: 'rose' };

/** Every status change and event (forwarding, escalation, reopening…), oldest first, with who and any note. */
export default function ComplaintTimeline({ entries }) {
  return (
    <ol className="relative space-y-5">
      {entries.map((entry, index) => {
        const status = COMPLAINT_STATUS[entry.toStatus] ?? { label: entry.toStatus, tone: 'gray' };
        const isEvent = entry.fromStatus === entry.toStatus && entry.event && entry.event !== 'status_changed';
        const meta = {
          label: entry.eventLabel && (isEvent || ['reopened', 'auto_closed', 'student_confirmed', 'work_verified'].includes(entry.event)) ? entry.eventLabel : status.label,
          tone: EVENT_TONES[entry.event] ?? status.tone,
        };
        const reopenNumber = entry.event === 'reopened' ? entry.metadata?.reopenNumber : null;
        const last = index === entries.length - 1;
        return (
          <li key={entry.id} className="relative flex gap-3.5">
            {!last && <span className="absolute left-[5px] top-4 h-[calc(100%+0.5rem)] w-px bg-slate-200" aria-hidden="true" />}
            <span className={cn('relative mt-1.5 size-[11px] shrink-0 rounded-full ring-4', DOT[meta.tone] ?? DOT.gray)} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className={cn('text-sm font-semibold', last ? 'text-slate-900' : 'text-slate-700')}>
                  {meta.label}
                  {reopenNumber ? ` (#${reopenNumber})` : ''}
                  {entry.event === 'escalated' && entry.metadata?.level ? ` · level ${entry.metadata.level}` : ''}
                </p>
                <time className="text-xs text-slate-400" dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                  {formatRelative(entry.createdAt)}
                </time>
              </div>
              <p className="text-xs text-slate-500">
                {entry.actor.name ? `${entry.actor.name} · ` : ''}
                {ROLE_LABELS[entry.actor.role] ?? entry.actor.role}
              </p>
              {entry.note && (
                <p className="mt-1.5 whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-600">
                  {entry.note}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
