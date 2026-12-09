import {
  BadgeCheck, Building2, CalendarClock, CircleCheckBig, CircleX, ClipboardCheck, ClipboardList, Clock, DoorOpen, FileCheck2, Forward, GraduationCap, Hourglass, Plus, Siren, Sun, Briefcase, TicketCheck, Timer, UsersRound,
} from 'lucide-react';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardHeader } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { fmtHours } from '@/features/reports/reportUtils.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { greeting } from '@/utils/format.js';
import OutpassCharts from '../components/OutpassCharts.jsx';
import OutpassTable from '../components/OutpassTable.jsx';
import { useOutpassPortal, withQuery } from '../outpassMeta.js';

/** Request mix of what reached the viewer: emergencies first, then holiday and working-day requests. */
const kinds = (d, list) => [
  ['Emergency requests', d.summary.emergency, Siren, 'red', withQuery(list, { view: 'emergency' }), 'High priority'],
  ['Holiday requests', d.summary.holiday, Sun, 'orange', withQuery(list, { view: 'holiday' })],
  ['Working-day requests', d.summary.working, Briefcase, 'blue', withQuery(list, { view: 'working' })],
];

/** Cards per role: [label, value, icon, tone, address of the list it counts, hint]. */
const CARDS = {
  student: (d, list) => [
    ['Total applications', d.summary.total, TicketCheck, 'brand', withQuery(list, { view: 'submitted' })],
    ['Pending Mentor', d.summary.pendingMentor, Clock, 'amber', withQuery(list, { status: 'PENDING_MENTOR' })],
    ['Pending HOD', d.summary.pendingHod, Hourglass, 'orange', withQuery(list, { status: 'PENDING_HOD' })],
    ['Pending AD', d.summary.pendingAd, Hourglass, 'violet', withQuery(list, { status: 'PENDING_AD' })],
    ['Pending Dean', d.summary.pendingDean, Hourglass, 'violet', withQuery(list, { status: 'PENDING_DEAN' })],
    ['Pending emergency', d.summary.pendingEmergency, Siren, 'red', withQuery(list, { status: 'PENDING_EMERGENCY_APPROVAL' })],
    ['Pending Warden', d.summary.pendingWarden, Hourglass, 'blue', withQuery(list, { status: 'PENDING_WARDEN' })],
    ['Approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', withQuery(list, { view: 'rejected' })],
    ['Generated', d.summary.generated, FileCheck2, 'teal', withQuery(list, { documentStatus: 'GENERATED' })],
  ],
  mentor: (d, list, base) => [
    ['Assigned students', d.students, GraduationCap, 'brand', `${base}/students`],
    ['Pending approvals', d.summary.pending, Clock, 'amber', `${list}/pending`],
    ['Approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', `${list}/rejected`],
    ['Forwarded to HOD', d.summary.forwarded, Forward, 'violet', `${list}/forwarded`, 'Approved by you, still in approval'],
    ...kinds(d, list),
  ],
  hod: (d, list, base) => [
    ['Department students', d.students, GraduationCap, 'brand', `${base}/students`],
    ['Pending HOD approvals', d.summary.pending, Clock, 'amber', `${list}/pending`],
    ['Approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', `${list}/rejected`],
    ['Forwarded to AD', d.summary.forwarded, Forward, 'violet', `${list}/forwarded`, 'Approved by you, still in approval'],
    ...kinds(d, list),
  ],
  ad: (d, list, base) => [
    ['School students', d.students, GraduationCap, 'brand', `${base}/students`],
    ['Pending AD approvals', d.summary.pending, Clock, 'amber', `${list}/pending`],
    ['Approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', `${list}/rejected`],
    ['Forwarded', d.summary.forwarded, Forward, 'violet', `${list}/forwarded`, 'To the Dean (working day) or the Warden (holiday)'],
    ...kinds(d, list),
  ],
  dean: (d, list, base) => [
    ['Total students', d.students, GraduationCap, 'brand', `${base}/students`],
    ['Total departments', d.departments, Building2, 'blue', `${base}/departments`],
    ['Pending Dean approvals', d.summary.pending, Clock, 'amber', `${list}/pending`],
    ['Approved today', d.approvedToday, BadgeCheck, 'green', withQuery(`${list}/approved`, { approvedFrom: d.today, approvedTo: d.today })],
    ['Total approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', `${list}/rejected`],
    ['Average approval time', fmtHours(d.summary.avgHours), Timer, 'violet', undefined, 'Submission to final approval'],
    ['Total applications', d.summary.total, TicketCheck, 'brand', list, 'That reached you'],
    ...kinds(d, list),
  ],
  warden: (d, list, base) => [
    ['Hostel students', d.students, UsersRound, 'brand', `${list}/students`],
    ['Pending approvals', d.summary.pending, Clock, 'amber', `${list}/pending`, 'Approved earlier in the route, waiting for you'],
    ['Approved outpasses', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected outpasses', d.summary.rejected, CircleX, 'red', `${list}/rejected`, 'Rejected by you'],
    ['Currently valid', d.validNow, DoorOpen, 'teal', `${list}/valid`, 'Approved, return time not yet passed'],
    ['Upcoming exits', d.upcoming, CalendarClock, 'violet', withQuery(`${list}/approved`, { view: 'upcoming' })],
    ['Pending complaints', d.complaints?.pending, ClipboardList, 'orange', withQuery(`${base}/complaints`, { group: 'open' })],
    ['Resolved complaints', d.complaints?.resolved, ClipboardCheck, 'green', withQuery(`${base}/complaints`, { group: 'resolved' })],
    ...kinds(d, list),
  ],
};
const INTRO = {
  student: 'Apply for an outpass and follow it through its approval route to your Hostel Warden.',
  mentor: 'Outpass applications of the students assigned to you.',
  hod: 'Applications your department’s mentors have approved.',
  ad: 'Applications approved by the Mentor and the HOD, and emergencies you are authorized to approve.',
  dean: 'Working-day applications approved by the Mentor, HOD and AD, and emergencies you are authorized to approve.',
  warden: 'Give the final approval to applications that completed their route, and oversee your hostels’ outpasses and complaints.',
};
const RECENT = { student: ['Recent applications', ''] };

/** Outpass overview of the student, mentor, HOD, dean and warden portals. Each card opens the list it counts. */
export default function OutpassDashboardPage() {
  const { user, role, api, base, stage } = useOutpassPortal();
  useDocumentTitle(stage ? `${stage.label} dashboard` : 'Outpass dashboard');
  const { data, loading, error, reload } = useAsync((signal) => api.dashboard({ signal }), [api]);
  const charts = useAsync((signal) => (['dean', 'warden'].includes(role) ? api.analytics({}, { signal }) : Promise.resolve(null)), [api]);
  const list = `${base}/outpasses`;
  const cards = CARDS[role](data ?? { summary: {} }, list, base);
  const [title, path] = RECENT[role] ?? ['Waiting for your decision', '/pending'];

  return (
    <>
      <PageHeader
        eyebrow={greeting()}
        title={stage ? `Welcome, ${user.fullName}` : 'DSU GatePass'}
        description={INTRO[role]}
        actions={role === 'student' ? <Button to={`${list}/new`} leftIcon={Plus}>Apply Outpass</Button> : null}
      />
      {error ? (
        <Card><ErrorState message="We couldn't load your outpass dashboard. Please try again." onRetry={reload} /></Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map(([label, value, icon, tone, to, hint]) => <StatCard key={label} label={label} value={value ?? 0} icon={icon} tone={tone} to={to} hint={hint} loading={loading && !data} />)}
          </div>
          <Card className="overflow-hidden">
            <CardHeader title={title} icon={TicketCheck} action={<Button size="sm" variant="ghost" to={`${list}${path}`}>View all</Button>} />
            <OutpassTable compact={role !== 'dean'} data={data?.recent} loading={loading && !data} onChanged={reload}
              empty={{ icon: TicketCheck, title: stage ? 'Nothing is waiting for you' : role === 'student' ? 'You have not applied for an outpass yet' : 'No approved outpasses yet',
                action: role === 'student' ? <Button to={`${list}/new`} leftIcon={Plus}>Apply Outpass</Button> : undefined }} />
          </Card>
          {role === 'dean' && <OutpassCharts {...charts} onRetry={charts.reload} show={['departments', 'decisions', 'monthly']} />}
          {role === 'warden' && <OutpassCharts {...charts} onRetry={charts.reload} show={['hostels', 'decisions', 'monthly']} />}
        </div>
      )}
    </>
  );
}
