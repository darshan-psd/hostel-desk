import { Ban, Check, RotateCcw, X } from 'lucide-react';
import { COMPLAINT_STATUS, LIFECYCLE_STEPS } from '@/constants/complaints.js';
import { cn } from '@/utils/cn.js';

const CLOSED = {
  rejected: { icon: X, text: 'This complaint was rejected by the hostel office.', classes: 'border-red-200 bg-red-50 text-red-800' },
  cancelled: { icon: Ban, text: 'This complaint was cancelled.', classes: 'border-slate-200 bg-slate-50 text-slate-700' },
  reopened: { icon: RotateCcw, text: 'Reopened: it goes back to the supervisor to be fixed again.', classes: 'border-rose-200 bg-rose-50 text-rose-800' },
};

/** Horizontal stepper of the main lifecycle; side states shown as a banner. */
export default function ComplaintProgress({ status, timeline = [] }) {
  const reached = new Set(timeline.map((entry) => entry.toStatus));
  const currentIndex = LIFECYCLE_STEPS.findIndex((step) => step.status === status);
  // A reopened complaint starts a new cycle: Submitted is done and it is back under review.
  // Other side states (rejected, cancelled) show progress up to the furthest main step reached.
  const furthest =
    currentIndex >= 0
      ? currentIndex
      : status === 'reopened'
        ? 1
        : Math.max(...LIFECYCLE_STEPS.map((step, i) => (reached.has(step.status) ? i : -1)));
  const side = CLOSED[status];

  return (
    <div>
      {side && (
        <p className={cn('mb-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium', side.classes)}>
          <side.icon className="size-4 shrink-0" aria-hidden="true" />
          {side.text}
        </p>
      )}
      <ol className="flex items-start" aria-label={`Progress: ${COMPLAINT_STATUS[status]?.label ?? status}`}>
        {LIFECYCLE_STEPS.map((step, index) => {
          const done = index < furthest || (index === furthest && status === 'closed');
          const current = index === furthest && !done;
          return (
            <li key={step.status} className="relative flex flex-1 flex-col items-center">
              {index > 0 && (
                <span
                  className={cn('absolute right-1/2 top-3 h-0.5 w-full', index <= furthest ? 'bg-brand-500' : 'bg-slate-200')}
                  aria-hidden="true"
                />
              )}
              <span
                className={cn(
                  'relative z-10 grid size-6 place-items-center rounded-full text-[11px] font-bold ring-4 ring-white',
                  done && 'bg-brand-600 text-white',
                  current && 'bg-white text-brand-700 ring-brand-100 outline-2 outline-brand-600',
                  !done && !current && 'bg-slate-200 text-slate-500',
                )}
                aria-current={current ? 'step' : undefined}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : index + 1}
              </span>
              <span
                className={cn(
                  'mt-2 hidden text-center text-[11px] font-medium leading-tight sm:block',
                  current ? 'text-brand-700' : done ? 'text-slate-700' : 'text-slate-400',
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-center text-sm font-medium text-slate-700 sm:hidden">
        Step {Math.max(1, furthest + 1)} of {LIFECYCLE_STEPS.length}: {COMPLAINT_STATUS[status]?.label}
      </p>
    </div>
  );
}
