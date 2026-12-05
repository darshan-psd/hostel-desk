import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  CircleCheckBig,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Hammer,
  RotateCcw,
  Siren,
  TimerOff,
  TrendingUp,
  UserCheck,
  UserRoundSearch,
} from 'lucide-react';
import BarList from '@/components/charts/BarList.jsx';
import TrendChart from '@/components/charts/TrendChart.jsx';
import WorkloadChart from '@/components/charts/WorkloadChart.jsx';
import PriorityBadge from '@/components/complaints/PriorityBadge.jsx';
import StatusBadge from '@/components/complaints/StatusBadge.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { COMPLAINT_STATUS, LIMIT_STATUS, PRIORITY } from '@/constants/complaints.js';
import { ROLE_META } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { formatRelative, greeting } from '@/utils/format.js';

const STATUS_ORDER = ['submitted', 'reviewed', 'assigned', 'accepted', 'in_progress', 'completed', 'admin_review', 'resolved', 'verified', 'closed', 'reopened', 'rejected', 'cancelled'];

const INTRO = {
  warden: 'Complaints from the hostels and blocks you manage, and students approaching their complaint limit.',
  estate_manager: 'Maintenance across the campus: department performance, escalations and team workload.',
  supervisor: 'Complaints routed to you: assign your department’s staff, then verify the completed work.',
};

function ChartCard({ title, description, children, className, loading }) {
  return (
    <Card className={className}>
      <CardHeader title={title} description={description} />
      <CardBody>{loading ? <Skeleton className="h-48 w-full" /> : children}</CardBody>
    </Card>
  );
}

function ComplaintList({ items, base, empty }) {
  if (!items?.length) return <EmptyState compact icon={CircleCheckBig} title={empty} />;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => (
        <li key={item.id}>
          <Link to={`${base}/complaints/${item.id}`} className="block px-5 py-3 transition hover:bg-slate-50">
            <div className="flex items-start justify-between gap-2">
              <p className="truncate text-sm font-medium text-slate-900">{item.title}</p>
              <PriorityBadge priority={item.priority} size="sm" />
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <span className="font-mono">{item.ticketId}</span>· {item.location} · {formatRelative(item.createdAt)}
              {item.isOverdue && <span className="font-semibold text-red-600">· Overdue</span>}
              {item.escalationLevel > 0 && <span className="font-semibold text-orange-600">· Escalated L{item.escalationLevel}</span>}
            </p>
            <div className="mt-1.5">
              <StatusBadge status={item.status} size="sm" />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Dashboard for wardens, estate managers and supervisors (scoped on the server). */
export default function ManageDashboard() {
  const { user } = useAuth();
  const { api, base, role } = useConsole();
  useDocumentTitle(`${ROLE_META[role]?.short ?? 'Manager'} dashboard`);
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync((signal) => api.dashboard({ signal }), [api]);
  const cards = data?.cards;
  const charts = data?.charts;
  const list = `${base}/complaints`;
  const go = (query) => navigate(`${list}?${new URLSearchParams(query)}`);

  const statCards = [
    { label: 'Open complaints', value: cards?.open, icon: ClipboardList, tone: 'brand', to: `${list}?group=open` },
    { label: 'Raised today', value: cards?.today, icon: TrendingUp, tone: 'blue', to: list },
    { label: 'Awaiting assignment', value: cards?.unassigned, icon: Clock, tone: 'blue', to: `${list}?group=awaitingAssignment` },
    { label: 'Assigned', value: cards?.assigned, icon: UserCheck, tone: 'violet', to: `${list}?group=assigned` },
    { label: 'In progress', value: cards?.inProgress, icon: Hammer, tone: 'amber', to: `${list}?status=in_progress` },
    {
      label: 'Pending verification',
      value: cards?.awaitingVerification,
      icon: ClipboardCheck,
      tone: 'teal',
      to: `${list}?group=awaitingReview`,
      hint: role === 'supervisor' ? 'Needs your check' : 'Supervisor checking',
      highlight: role === 'supervisor' && cards?.awaitingVerification > 0,
    },
    { label: 'Reopened', value: cards?.reopened, icon: RotateCcw, tone: 'orange', to: `${list}?reopened=true` },
    { label: 'Emergency', value: cards?.emergency, icon: Siren, tone: 'red', to: `${list}?group=open&priority=emergency`, hint: 'Open', highlight: cards?.emergency > 0 },
  ];

  return (
    <>
      <PageHeader
        eyebrow={greeting()}
        title={`Welcome, ${user.fullName}`}
        description={INTRO[role]}
        actions={<Button to={list}>View complaints</Button>}
      />

      {error ? (
        <Card>
          <ErrorState onRetry={reload} />
        </Card>
      ) : (
        <>
          {data?.scope && (
            <p className="-mt-4 mb-6 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span className="font-medium text-slate-500">Your scope:</span>
              <Badge tone="indigo">{data.scope.label}</Badge>
            </p>
          )}
          {role === 'warden' && data?.scope && !data.scope.hostels.length && (
            <Alert tone="warning" className="mb-6" title="No hostel assigned yet">
              Ask the admin to assign your hostel or blocks. Until then no complaints are shown.
            </Alert>
          )}
          {cards?.overdue > 0 && (
            <Alert
              tone="warning"
              className="mb-6"
              title={`${cards.overdue} complaint${cards.overdue > 1 ? 's are' : ' is'} past the target resolution time`}
              action={
                <Button size="sm" variant="secondary" to={`${list}?overdue=true&sort=due`} leftIcon={TimerOff}>
                  View overdue
                </Button>
              }
            />
          )}
          {cards?.escalated > 0 && (
            <Alert
              tone="info"
              className="mb-6"
              title={`${cards.escalated} open complaint${cards.escalated > 1 ? 's have' : ' has'} been escalated`}
              action={
                <Button size="sm" variant="secondary" to={`${list}?escalated=true`} leftIcon={ArrowUpRight}>
                  View escalated
                </Button>
              }
            />
          )}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {statCards.map((card) => (
              <StatCard key={card.label} {...card} loading={loading} />
            ))}
          </div>

          <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
            <ChartCard title="Monthly trend" description="Raised and resolved over the last 6 months." className="xl:col-span-2" loading={loading}>
              <TrendChart data={charts?.monthly} />
              {cards?.avgResolutionHours != null && (
                <p className="mt-3 text-xs text-slate-500">Average resolution time: {Number(cards.avgResolutionHours).toFixed(1)} hours</p>
              )}
            </ChartCard>
            <Card className="overflow-hidden">
              <CardHeader title="Needs attention" description="Emergency, high priority, escalated and overdue." />
              {loading ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-12 w-full" />
                  ))}
                </div>
              ) : (
                <ComplaintList items={data.urgent} base={base} empty="Nothing urgent" />
              )}
            </Card>
          </div>

          {role === 'warden' && data?.complaintLimits && (
            <Card className="mt-6 overflow-hidden">
              <CardHeader
                title="Complaint limits"
                description="Students approaching or over the complaint limit this period. These are alerts only; nobody is blocked automatically."
                icon={UserRoundSearch}
                action={
                  <Button size="sm" variant="secondary" to={`${base}/complaint-limits`}>
                    Open monitoring
                  </Button>
                }
              />
              <CardBody>
                <div className="mb-4 flex flex-wrap gap-2">
                  {['near_limit', 'at_limit', 'exceeded'].map((status) => (
                    <Badge key={status} tone={LIMIT_STATUS[status].tone}>
                      {LIMIT_STATUS[status].label}: {data.complaintLimits.summary?.[status === 'near_limit' ? 'nearLimit' : status === 'at_limit' ? 'atLimit' : 'exceeded'] ?? 0}
                    </Badge>
                  ))}
                </div>
                {data.complaintLimits.top.length ? (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {data.complaintLimits.top.map((item) => (
                      <li key={item.student.id} className="flex items-center justify-between gap-2 py-2">
                        <Link to={`${base}/students/${item.student.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                          {item.student.fullName} <span className="font-mono text-xs text-slate-500">{item.student.registerNumber}</span>
                        </Link>
                        <span className="flex items-center gap-2">
                          <span className="tabular-nums text-slate-600">
                            {item.count}/{item.limit}
                          </span>
                          <Badge tone={LIMIT_STATUS[item.status]?.tone}>{LIMIT_STATUS[item.status]?.label}</Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500">No students near their limit.</p>
                )}
              </CardBody>
            </Card>
          )}

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
            <ChartCard title="By status" loading={loading}>
              <BarList
                data={STATUS_ORDER.map((status) => ({ status, name: COMPLAINT_STATUS[status]?.label ?? status, total: charts?.byStatus[status] ?? 0 }))}
                onSelect={(row) => go({ status: row.status })}
              />
            </ChartCard>
            <ChartCard title="By department" description="Total complaints routed to each department." loading={loading}>
              <BarList data={charts?.byDepartment} onSelect={(row) => go({ departmentId: row.id })} />
            </ChartCard>
            <ChartCard title="By category" loading={loading}>
              <BarList data={charts?.byCategory} onSelect={(row) => go({ categoryId: row.id })} />
            </ChartCard>
            <ChartCard title="By hostel" loading={loading}>
              <BarList data={charts?.byHostel} onSelect={(row) => go({ hostelId: row.id })} />
            </ChartCard>
            {data?.teamWorkload && (
              <ChartCard title="Team workload" description="Open assignments per staff member." loading={loading}>
                <WorkloadChart data={data.teamWorkload} />
              </ChartCard>
            )}
            <ChartCard title="By priority" loading={loading}>
              <BarList
                data={Object.keys(PRIORITY).map((priority) => ({ priority, name: PRIORITY[priority].label, total: charts?.byPriority[priority] ?? 0 }))}
                onSelect={(row) => go({ priority: row.priority })}
                labelWidth={90}
              />
            </ChartCard>
          </div>

          <Card className="mt-6 overflow-hidden">
            <CardHeader title="Oldest open complaints" description="The longest-waiting complaints in your scope." />
            {loading ? <Skeleton className="m-5 h-24" /> : <ComplaintList items={data.oldestOpen} base={base} empty="No open complaints" />}
          </Card>
        </>
      )}
    </>
  );
}
