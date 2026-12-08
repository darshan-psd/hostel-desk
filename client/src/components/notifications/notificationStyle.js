import {
  Bell,
  BellRing,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Hammer,
  MessageSquare,
  Route,
  RotateCcw,
  Siren,
  TimerOff,
  TriangleAlert,
  UserCheck,
} from 'lucide-react';

/** Icon + colour for a notification type (e.g. "complaint.resolved"). */
export function notificationStyle(type = '') {
  const kind = type.split('.').pop();
  const map = {
    emergency: { icon: Siren, classes: 'bg-red-50 text-red-600' },
    high_priority: { icon: TriangleAlert, classes: 'bg-orange-50 text-orange-600' },
    overdue: { icon: TimerOff, classes: 'bg-red-50 text-red-600' },
    resolved: { icon: CircleCheck, classes: 'bg-emerald-50 text-emerald-600' },
    approved: { icon: CircleCheck, classes: 'bg-emerald-50 text-emerald-600' },
    rejected: { icon: CircleX, classes: 'bg-red-50 text-red-600' },
    cancelled: { icon: CircleX, classes: 'bg-slate-100 text-slate-600' },
    assigned: { icon: UserCheck, classes: 'bg-violet-50 text-violet-600' },
    assigned_to_you: { icon: UserCheck, classes: 'bg-violet-50 text-violet-600' },
    reassigned_to_you: { icon: UserCheck, classes: 'bg-violet-50 text-violet-600' },
    reassigned_away: { icon: RotateCcw, classes: 'bg-slate-100 text-slate-600' },
    reopened: { icon: RotateCcw, classes: 'bg-rose-50 text-rose-600' },
    rework: { icon: RotateCcw, classes: 'bg-orange-50 text-orange-600' },
    completed: { icon: ClipboardCheck, classes: 'bg-teal-50 text-teal-600' },
    awaiting_review: { icon: ClipboardCheck, classes: 'bg-teal-50 text-teal-600' },
    started: { icon: Hammer, classes: 'bg-amber-50 text-amber-600' },
    accepted: { icon: UserCheck, classes: 'bg-cyan-50 text-cyan-600' },
    admin_remark: { icon: MessageSquare, classes: 'bg-brand-50 text-brand-600' },
    awaiting_approval: { icon: Clock, classes: 'bg-amber-50 text-amber-600' },
    progress: { icon: Route, classes: 'bg-brand-50 text-brand-600' },
    warden_informed: { icon: BellRing, classes: 'bg-sky-50 text-sky-600' },
    generated: { icon: FileCheck2, classes: 'bg-teal-50 text-teal-600' },
    revoked: { icon: CircleX, classes: 'bg-red-50 text-red-600' },
    missing_assignment: { icon: TriangleAlert, classes: 'bg-orange-50 text-orange-600' },
    important_remark: { icon: MessageSquare, classes: 'bg-amber-50 text-amber-600' },
  };
  return map[kind] ?? { icon: Bell, classes: 'bg-brand-50 text-brand-600' };
}
