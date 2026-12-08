import { Link, useNavigate } from 'react-router-dom';
import {
  CircleCheckBig,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Hammer,
  Siren,
  TimerOff,
  TriangleAlert,
  UserCheck,
} from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import { consoleApi } from '@/api/console.api.js';
import BarList from '@/components/charts/BarList.jsx';
import TrendChart from '@/components/charts/TrendChart.jsx';
import WorkloadChart from '@/components/charts/WorkloadChart.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { COMPLAINT_STATUS, LIFECYCLE_STEPS, PRIORITY } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { formatRelative, greeting } from '@/utils/format.js';

const STATUS_ORDER = [...LIFECYCLE_STEPS.map((step) => step.status), 'reopened', 'rejected', 'cancelled'];

function ChartCard({ title, description, children, className, loading }) {
  return (
    <Card className={className}>
      <CardHeader title={title} description={description} />
      <CardBody>{loading ? <Skeleton className="h-48 w-full" /> : children}</CardBody>
    </Card>
  );
}

export default function AdminDashboard() {
  useDocumentTitle('Admin dashboard');
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.dashboard({ signal }), []);
  // Workflow extras (escalations, failed emails, lifecycle) from the shared console dashboard.
  const extra = useAsync((signal) => consoleApi('admin').dashboard({ signal }), []);
  const attention = extra.data?.attention;
  const extraCards = extra.data?.cards;
  const cards = data?.cards;
  const charts = data?.charts;
  const go = (query) => navigate(`/admin/complaints?${new URLSearchParams(query)}`);

  const statCards = [
    { label: 'Total complaints', value: cards?.total, icon: ClipboardList, tone: 'brand', to: '/admin/complaints' },
    { label: 'Submitted / Pending', value: cards?.pending, icon: Clock, tone: 'blue', to: '/admin/complaints?group=awaitingAssignment', hint: 'Waiting for review or assignment' },
    { label: 'Assigned', value: cards?.assigned, icon: UserCheck, tone: 'violet', to: '/admin/complaints?group=assigned' },
    { label: 'In progress', value: cards?.inProgress, icon: Hammer, tone: 'amber', to: '/admin/complaints?status=in_progress' },
    { label: 'Pending verification', value: cards?.completed, icon: ClipboardCheck, tone: 'teal', to: '/admin/complaints?group=awaitingReview', hint: 'Supervisor checking the work' },
    { label: 'Resolved', value: cards?.resolved, icon: CircleCheckBig, tone: 'green', to: '/admin/complaints?group=resolved' },
    { label: 'High priority', value: cards?.highPriority, icon: TriangleAlert, tone: 'orange', to: '/admin/complaints?group=open&priority=high', hint: 'Open' },
    { label: 'Emergency', value: cards?.emergency, icon: Siren, tone: 'red', to: '/admin/complaints?group=open&priority=emergency', hint: 'Open', highlight: cards?.emergency > 0 },
  ];

  return (
    <>
      <PageHeader
        eyebrow={greeting()}
        title={`Welcome, ${user.fullName}`}
        description="Admin Portal: every complaint across all hostels, shared by the whole admin team."
        actions={<Button to="/admin/complaints">Manage complaints</Button>}
      />

      {error ? (
        <Card>
          <ErrorState onRetry={reload} />
        </Card>
      ) : (
        <>
          {cards?.overdue > 0 && (
            <Alert
              tone="warning"
              className="mb-6"
              title={`${cards.overdue} complaint${cards.overdue > 1 ? 's are' : ' is'} past the target resolution time`}
              action={
                <Button size="sm" variant="secondary" to="/admin/complaints?overdue=true&sort=due" leftIcon={TimerOff}>
                  View overdue
                </Button>
              }
            />
          )}

          {(attention?.failedEmails > 0 || attention?.pendingDeactivations > 0 || attention?.graduationDue > 0 || extraCards?.escalated > 0 || extraCards?.noSupervisor > 0) && (
            <Card className="mb-6">
              <CardBody className="flex flex-wrap gap-2">
                {extraCards?.escalated > 0 && (
                  <Button size="sm" variant="secondary" to="/admin/complaints?group=open&escalated=true">
                    {extraCards.escalated} escalated
                  </Button>
                )}
                {extraCards?.noSupervisor > 0 && (
                  <Button size="sm" variant="secondary" to="/admin/complaints?noSupervisor=true&group=open">
                    {extraCards.noSupervisor} open without a supervisor
                  </Button>
                )}
                {attention?.failedEmails > 0 && (
                  <Button size="sm" variant="secondary" to="/admin/email-outbox?status=failed">
                    {attention.failedEmails} failed email(s)
                  </Button>
                )}
                {attention?.pendingDeactivations > 0 && (
                  <Button size="sm" variant="secondary" to="/admin/deactivation-requests">
                    {attention.pendingDeactivations} deactivation request(s)
                  </Button>
                )}
                {attention?.graduationDue > 0 && (
                  <Button size="sm" variant="secondary" to="/admin/students?lifecycle=graduating&accountStatus=active">
                    {attention.graduationDue} student(s) past expected graduation
                  </Button>
                )}
              </CardBody>
            </Card>
          )}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {statCards.map((card) => (
              <StatCard key={card.label} {...card} loading={loading} />
            ))}
          </div>

          <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
            <ChartCard title="Monthly complaint trends" description="Complaints raised and resolved over the last 12 months." className="xl:col-span-2" loading={loading}>
              <TrendChart data={charts?.monthly} />
            </ChartCard>

            <Card className="overflow-hidden">
              <CardHeader title="Needs attention" description="Emergency, high priority and overdue." />
              {loading ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-12 w-full" />
                  ))}
                </div>
              ) : data.urgent.length ? (
                <ul className="divide-y divide-slate-100">
                  {data.urgent.map((item) => (
                    <li key={item.id}>
                      <Link to={`/admin/complaints/${item.id}`} className="block px-5 py-3 transition hover:bg-slate-50">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-medium text-slate-900">{item.title}</p>
                          <PriorityBadge priority={item.priority} size="sm" />
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          <span className="font-mono">{item.ticketId}</span>· {item.location} · {formatRelative(item.createdAt)}
                          {item.isOverdue && <span className="font-semibold text-red-600">· Overdue</span>}
                        </p>
                        <div className="mt-1.5">
                          <StatusBadge status={item.status} size="sm" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact icon={CircleCheckBig} title="Nothing urgent" description="No emergency, high-priority or overdue complaints." />
              )}
            </Card>
          </div>

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
            <ChartCard title="Complaints by category" description="Click a bar to see those complaints." loading={loading}>
              <BarList data={charts?.byCategory} onSelect={(row) => go({ categoryId: row.id })} />
            </ChartCard>
            <ChartCard title="Complaints by status" loading={loading}>
              <BarList
                data={STATUS_ORDER.map((status) => ({ status, name: COMPLAINT_STATUS[status].label, total: charts?.byStatus[status] ?? 0 }))}
                onSelect={(row) => go({ status: row.status })}
              />
            </ChartCard>
            <ChartCard title="Complaints by hostel" loading={loading}>
              <BarList data={charts?.byHostel} onSelect={(row) => go({ hostelId: row.id })} />
            </ChartCard>
            <ChartCard title="Complaints by block" description="Top 10 blocks." loading={loading}>
              <BarList data={charts?.byBlock} onSelect={(row) => go({ hostelId: row.hostelId, blockId: row.id })} />
            </ChartCard>
            <ChartCard title="Staff workload" description="Open assignments per staff member." loading={loading}>
              <WorkloadChart data={charts?.staffWorkload} />
            </ChartCard>
            <ChartCard title="Priority distribution" description="All complaints, by priority." loading={loading}>
              <BarList
                data={Object.keys(PRIORITY).map((priority) => ({ priority, name: PRIORITY[priority].label, total: charts?.byPriority[priority] ?? 0 }))}
                onSelect={(row) => go({ priority: row.priority })}
                labelWidth={90}
              />
            </ChartCard>
          </div>
        </>
      )}
    </>
  );
}
