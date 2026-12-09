import { Ban, Check, CircleDashed, Clock, FastForward, Info, Siren, SkipForward, TriangleAlert, X } from 'lucide-react';
import Badge from '@/components/ui/Badge.jsx';
import { cn } from '@/utils/cn.js';
import { APPROVAL_STATUS, DAY_TYPE, EMAIL_STATUS, NOTICE_STATUS, OUTPASS_STATUS, when } from '../outpassMeta.js';

export function OutpassStatus({ status, size }) {
  const meta = OUTPASS_STATUS[status] ?? { label: status, tone: 'gray' };
  return <Badge tone={meta.tone} size={size} dot>{meta.label}</Badge>;
}

/** Emergency and day-type markers shown next to a request. */
export function RequestKind({ outpass, size = 'sm' }) {
  const day = DAY_TYPE[outpass.dayType];
  return (
    <span className="inline-flex flex-wrap gap-1">
      {outpass.requestType === 'EMERGENCY' && <Badge tone="rose" size={size}><Siren className="mr-1 inline size-3" aria-hidden="true" />Emergency</Badge>}
      {day && <Badge tone={day.tone} size={size}>{day.label}</Badge>}
    </span>
  );
}

/** One approver's decision in a table cell. A stage that was never reached shows a dash. */
export function ApprovalCell({ approval }) {
  if (!approval || (!approval.receivedAt && approval.status === 'PENDING') || !APPROVAL_STATUS[approval.status]) return <span className="text-slate-400">—</span>;
  const meta = APPROVAL_STATUS[approval.status];
  return (
    <div title={`${approval.name}${approval.actionAt ? ` · ${when(approval.actionAt)}` : ''}`}>
      <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
      <p className="mt-0.5 max-w-36 truncate text-xs text-slate-500">{approval.name}</p>
    </div>
  );
}

/** Whether the warden was told, with the email's own delivery state kept apart. */
export function NoticeStatus({ notice }) {
  if (!notice) return <span className="text-slate-400">—</span>;
  const meta = NOTICE_STATUS[notice.status] ?? { label: notice.status, tone: 'gray' };
  return (
    <div>
      <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
      <p className="mt-0.5 text-xs text-slate-500">{EMAIL_STATUS[notice.emailStatus] ?? 'No email'}</p>
    </div>
  );
}

const STATES = {
  done: { icon: Check, ring: 'bg-emerald-500 text-white', text: 'Completed' },
  current: { icon: Clock, ring: 'bg-amber-100 text-amber-700 ring-4 ring-amber-50', text: 'In progress' },
  waiting: { icon: CircleDashed, ring: 'bg-slate-100 text-slate-400', text: 'Waiting' },
  rejected: { icon: X, ring: 'bg-red-500 text-white', text: 'Stopped here' },
  skipped: { icon: Ban, ring: 'bg-slate-100 text-slate-400', text: 'Not reached' },
  skipped_policy: { icon: SkipForward, ring: 'bg-slate-100 text-slate-500', text: 'Skipped by policy (not required on a holiday)' },
  bypassed: { icon: FastForward, ring: 'bg-rose-100 text-rose-600', text: 'Bypassed with emergency authorization' },
  failed: { icon: TriangleAlert, ring: 'bg-red-100 text-red-600', text: 'Needs attention' },
};

/** Submitted → the request's own stages (skipped / bypassed shown as such) → Outpass generated. */
export function OutpassTimeline({ steps = [], emailStatus }) {
  return (
    <ol aria-label="Approval progress">
      {steps.map((step, index) => {
        const state = STATES[step.state] ?? STATES.waiting;
        const Icon = step.informational && step.state === 'done' ? Info : state.icon;
        return (
          <li key={step.key} className="relative flex gap-3.5 pb-6 last:pb-0" aria-current={step.state === 'current' ? 'step' : undefined}>
            {index < steps.length - 1 && <span className={cn('absolute left-4 top-8 h-[calc(100%-2rem)] w-px', step.state === 'done' ? 'bg-emerald-300' : 'bg-slate-200')} aria-hidden="true" />}
            <span className={cn('relative grid size-8 shrink-0 place-items-center rounded-full', step.informational && step.state === 'done' ? 'bg-sky-500 text-white' : state.ring)}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className={cn('text-sm font-semibold', ['waiting', 'skipped', 'skipped_policy'].includes(step.state) ? 'text-slate-500' : 'text-slate-900')}>
                {step.label}
                <span className="sr-only">: {state.text}</span>
              </p>
              {step.informational && <p className="text-xs text-slate-500">Information only</p>}
              <p className="mt-0.5 text-xs text-slate-500">
                {[step.name, step.at ? when(step.at) : state.text].filter(Boolean).join(' · ')}
              </p>
              {step.key === 'warden' && step.state === 'done' && (
                <p className="mt-0.5 text-xs text-slate-500">
                  {[EMAIL_STATUS[emailStatus], step.acknowledgedAt && `Acknowledged ${when(step.acknowledgedAt)}`].filter(Boolean).join(' · ')}
                </p>
              )}
              {step.key === 'warden' && step.state === 'failed' && <p className="mt-0.5 text-xs text-red-600">No active warden covers this hostel. The administrator has been told. The outpass is still valid.</p>}
              {step.state === 'bypassed' && <p className="mt-0.5 text-xs text-rose-700">Authorized by {step.bypassedBy ?? 'an emergency approver'}{step.bypassReason ? `: ${step.bypassReason}` : ''}</p>}
              {step.remarks && <p className="mt-1.5 whitespace-pre-wrap break-words rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{step.remarks}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function StudentCell({ student }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-slate-900">{student.name}</p>
      <p className="truncate font-mono text-xs text-slate-500">{student.registerNumber}</p>
    </div>
  );
}

export function TwoLines({ top, bottom }) {
  return (
    <div className="min-w-0">
      <p className="truncate">{top ?? '—'}</p>
      {bottom && <p className="truncate text-xs text-slate-500">{bottom}</p>}
    </div>
  );
}
