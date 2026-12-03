import { HardHat } from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { formatDateTime } from '@/utils/format.js';

function Step({ label, at }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className={at ? 'font-medium text-slate-800' : 'text-slate-400'}>{at ? formatDateTime(at) : '—'}</span>
    </div>
  );
}

/** Who is handling the complaint and how far they've got. */
export default function AssignmentCard({ assignment, emptyText = 'No maintenance staff assigned yet.', showContact = false }) {
  return (
    <Card>
      <CardHeader title="Assigned staff" icon={HardHat} />
      <CardBody>
        {!assignment ? (
          <p className="text-sm text-slate-500">{emptyText}</p>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar name={assignment.staff.fullName} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-900">{assignment.staff.fullName}</p>
                <p className="truncate text-xs text-slate-500">
                  {assignment.staff.category ?? 'Maintenance'}
                  {assignment.staff.staffCode ? ` · ${assignment.staff.staffCode}` : ''}
                </p>
              </div>
              {showContact && assignment.staff.availability && (
                <Badge tone={STAFF_AVAILABILITY[assignment.staff.availability]?.tone} dot size="sm">
                  {STAFF_AVAILABILITY[assignment.staff.availability]?.label}
                </Badge>
              )}
            </div>
            {showContact && assignment.staff.mobile && <p className="text-sm text-slate-600">Mobile: {assignment.staff.mobile}</p>}
            {assignment.note && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">“{assignment.note}”</p>}
            <div className="space-y-1.5 border-t border-slate-100 pt-3">
              <Step label="Assigned" at={assignment.assignedAt} />
              <Step label="Accepted" at={assignment.acceptedAt} />
              <Step label="Work started" at={assignment.startedAt} />
              <Step label="Completed" at={assignment.completedAt} />
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
