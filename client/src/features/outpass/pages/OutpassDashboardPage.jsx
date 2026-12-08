import {
  BadgeCheck, BellDot, Building2, CalendarClock, CircleCheckBig, CircleX, Clock, FileCheck2, Forward, GraduationCap, Hourglass, Plus, TicketCheck, Timer, UsersRound,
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

/** Cards per role: [label, value, icon, tone, address of the list it counts, hint]. */
const CARDS = {
  student: (d, list) => [
    ['Total applications', d.summary.total, TicketCheck, 'brand', withQuery(list, { view: 'submitted' })],
    ['Pending Mentor', d.summary.pendingMentor, Clock, 'amber', withQuery(list, { status: 'PENDING_MENTOR' })],
    ['Pending HOD', d.summary.pendingHod, Hourglass, 'orange', withQuery(list, { status: 'PENDING_HOD' })],
    ['Pending Dean', d.summary.pendingDean, Hourglass, 'violet', withQuery(list, { status: 'PENDING_DEAN' })],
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
  ],
  hod: (d, list, base) => [
    ['Department students', d.students, GraduationCap, 'brand', `${base}/students`],
    ['Pending HOD approvals', d.summary.pending, Clock, 'amber', `${list}/pending`],
    ['Approved', d.summary.approved, CircleCheckBig, 'green', `${list}/approved`],
    ['Rejected', d.summary.rejected, CircleX, 'red', `${list}/rejected`],
    ['Forwarded to Dean', d.summary.forwarded, Forward, 'violet', `${list}/forwarded`, 'Approved by you, waiting for the Dean'],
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
  ],
  warden: (d, list) => [
    ['Assigned hostel students', d.students, UsersRound, 'brand', `${list}/students`],
    ['Newly approved', d.newlyApproved, BadgeCheck, 'green', withQuery(list, { approvedFrom: d.newSince }), 'In the last 7 days'],
    ['Total approved', d.summary.approved, CircleCheckBig, 'green', list],
    ['Unread notifications', d.unread, BellDot, 'amber', withQuery(list, { wardenStatus: 'UNREAD' })],
    ['Acknowledged notifications', d.acknowledged, TicketCheck, 'teal', withQuery(list, { wardenStatus: 'ACKNOWLEDGED' })],
    ['Upcoming authorized outpasses', d.upcoming, CalendarClock, 'violet', withQuery(list, { view: 'upcoming' })],
  ],
};
const INTRO = {
  student: 'Apply for an outpass and follow it from your Mentor to the Dean.',
  mentor: 'Outpass applications of the students assigned to you.',
  hod: 'Applications your department’s mentors have approved.',
  dean: 'Applications approved by the Mentor and the HOD, waiting for your final decision.',
  warden: 'Approved outpasses of the students in your hostels. These are for your information; nothing waits for you.',
};
const RECENT = { student: ['Recent applications', ''], warden: ['Latest approved outpasses', ''] };

/** Outpass overview of the student, mentor, HOD, dean and warden portals. Each card opens the list it counts. */
export default function OutpassDashboardPage() {
  const { user, role, api, base, stage } = useOutpassPortal();
  useDocumentTitle(stage ? `${stage.label} dashboard` : 'Outpass dashboard');
  const { data, loading, error, reload } = useAsync((signal) => api.dashboard({ signal }), [api]);
  const charts = useAsync((signal) => (role === 'dean' ? api.analytics({}, { signal }) : Promise.resolve(null)), [api]);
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
        </div>
      )}
    </>
  );
}
