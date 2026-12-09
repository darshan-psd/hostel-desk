import { Link } from 'react-router-dom';
import { Ban, BellRing, CircleCheckBig, CircleX, Clock, FileCheck2, Hourglass, TicketCheck, TimerOff, Undo2 } from 'lucide-react';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import OutpassCharts from '../components/OutpassCharts.jsx';
import OutpassFilters from '../components/OutpassFilters.jsx';
import { RECORD_FILTERS, figureLink, useOutpassPortal } from '../outpassMeta.js';

const LIST = '/admin/outpasses';
// [label, figure, icon, tone, list page, the filter that defines the figure]
const CARDS = [
  ['Total applications', 'total', TicketCheck, 'brand', LIST],
  ['Pending Mentor', 'pendingMentor', Clock, 'amber', LIST, { status: 'PENDING_MENTOR' }],
  ['Pending HOD', 'pendingHod', Hourglass, 'orange', LIST, { status: 'PENDING_HOD' }],
  ['Pending Dean', 'pendingDean', Hourglass, 'violet', LIST, { status: 'PENDING_DEAN' }],
  ['Pending Warden', 'pendingWarden', Hourglass, 'blue', LIST, { status: 'PENDING_WARDEN' }],
  ['Final approved', 'approved', CircleCheckBig, 'green', `${LIST}/approved`],
  ['Rejected', 'rejected', CircleX, 'red', `${LIST}/rejected`],
  ['Outpasses generated', 'generated', FileCheck2, 'teal', LIST, { documentStatus: 'GENERATED' }],
  ['Warden informed (before warden approval)', 'wardenNotified', BellRing, 'blue', LIST, { wardenStatus: 'ANY' }],
  ['Cancelled', 'cancelled', Ban, 'gray', LIST, { status: 'CANCELLED' }],
  ['Expired', 'expired', TimerOff, 'gray', LIST, { status: 'EXPIRED' }],
  ['Revoked', 'revoked', Undo2, 'red', LIST, { status: 'REVOKED' }],
];
const CHARTS = ['departments', 'schools', 'hostels', 'types', 'monthly', 'statuses', 'stages', 'approvers', 'notices', 'documents'];

/** University-wide figures, problems that need the administrator, and charts, all for the same filters. */
export default function OutpassAdminDashboard() {
  useDocumentTitle('Outpass dashboard');
  const { api } = useOutpassPortal();
  const state = useFilters(RECORD_FILTERS);
  const { filters, queryKey } = state;
  const head = useAsync((signal) => api.dashboard({ signal, params: filters }), [api, queryKey]);
  const charts = useAsync((signal) => api.analytics(filters, { signal }), [api, queryKey]);
  const { blocked = [], incompleteStudents = 0, summary } = head.data ?? {};

  return (
    <>
      <PageHeader title="Outpass Dashboard" description="Student, Mentor, HOD, Dean, then the Warden is informed. Administrators configure and monitor; they do not approve." />
      <OutpassFilters state={state} listOnly={false} />
      <div className="space-y-6">
        {incompleteStudents > 0 && (
          <Alert tone="warning" title={`${incompleteStudents} student(s) can't apply yet`} action={<Button size="sm" variant="secondary" to="/admin/outpass-students">Show students</Button>}>
            A department, room, Mentor, HOD, Dean or Warden is missing.
          </Alert>
        )}
        {blocked.length > 0 && (
          <Card>
            <CardHeader title="Applications that are stuck" description="The approver can no longer decide. Reassign these." />
            <CardBody>
              <ul className="divide-y divide-slate-100">
                {blocked.map((item) => (
                  <li key={item.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                    <Link to={`${LIST}/${item.id}`} className="font-semibold text-brand-700 hover:underline">{item.outpassNumber}</Link> {item.studentName}
                    <p className="text-xs text-slate-500">{item.level}: {item.approver}. {item.reason}</p>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}
        {head.error ? <Card><ErrorState onRetry={head.reload} /></Card> : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {CARDS.map(([label, key, icon, tone, path, own]) => <StatCard key={key} label={label} value={summary?.[key] ?? 0} icon={icon} tone={tone} loading={!summary} to={figureLink(path, filters, own)} />)}
          </div>
        )}
        <OutpassCharts {...charts} onRetry={charts.reload} show={CHARTS} />
      </div>
    </>
  );
}
