import { CircleCheckBig, ClipboardList, Clock, DoorOpen, Hammer, Plus, UserRound } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import StatusOverview from '@/components/complaints/StatusOverview.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { firstName, greeting } from '@/utils/format.js';
import RecentComplaints from '../components/RecentComplaints.jsx';

export default function StudentDashboard() {
  useDocumentTitle('Dashboard');
  const { user } = useAuth();
  const room = user.student?.room;
  const { data, loading, error, reload } = useAsync((signal) => studentApi.dashboard({ signal }), []);
  const counts = data?.counts;

  const cards = [
    { label: 'Total complaints', value: counts?.total, icon: ClipboardList, tone: 'brand' },
    { label: 'Pending', value: counts?.pending, icon: Clock, tone: 'blue', hint: 'Waiting for work to start' },
    { label: 'In progress', value: counts?.inProgress, icon: Hammer, tone: 'amber', hint: 'Being fixed or under review' },
    { label: 'Resolved', value: counts?.resolved, icon: CircleCheckBig, tone: 'green' },
  ];

  return (
    <>
      <PageHeader
        eyebrow={greeting()}
        title={`Welcome, ${firstName(user.fullName)}`}
        description="Report hostel maintenance issues and follow them through to resolution."
        actions={
          room ? (
            <Button to="/student/complaints/new" leftIcon={Plus}>
              Raise complaint
            </Button>
          ) : null
        }
      />

      {!room && (
        <Alert tone="warning" title="No room linked to your account" className="mb-6">
          Complaints are filed against your room. Scan your hostel&apos;s QR code and choose your room, or ask the hostel office to assign it.
        </Alert>
      )}

      {data?.account?.complaintRestricted && (
        <Alert tone="warning" title="New complaints are restricted for your account" className="mb-6">
          {data.account.restrictionReason && <>{data.account.restrictionReason} </>}
          Emergencies can still be reported with Emergency priority. Contact the hostel office if you have questions.
        </Alert>
      )}

      {error ? (
        <Card>
          <ErrorState message="We couldn't load your dashboard. Please try again." onRetry={reload} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card) => (
              <StatCard key={card.label} {...card} loading={loading} />
            ))}
          </div>

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Recent complaints"
                description="Your five most recent complaints."
                icon={ClipboardList}
                action={
                  <Button to="/student/complaints" variant="ghost" size="sm">
                    View all
                  </Button>
                }
              />
              <RecentComplaints complaints={data?.recent} loading={loading} canRaise={Boolean(room)} />
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader title="Quick actions" />
                <CardBody className="space-y-3">
                  {room && (
                    <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                      <DoorOpen className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                      <span className="truncate">
                        Room {room.roomNumber} · {room.block.name} · {room.hostel.name}
                      </span>
                    </p>
                  )}
                  <Button to="/student/complaints/new" leftIcon={Plus} fullWidth disabled={!room}>
                    Raise a complaint
                  </Button>
                  <Button to="/student/profile" variant="secondary" leftIcon={UserRound} fullWidth>
                    My profile
                  </Button>
                </CardBody>
              </Card>

              <Card>
                <CardHeader title="Complaint status" description="All your complaints by stage." />
                <CardBody>
                  {loading ? (
                    <div className="space-y-4">
                      <Skeleton className="h-2.5 w-full" />
                      {Array.from({ length: 4 }, (_, index) => (
                        <Skeleton key={index} className="h-8 w-full" />
                      ))}
                    </div>
                  ) : (
                    <StatusOverview counts={counts} />
                  )}
                </CardBody>
              </Card>
            </div>
          </div>
        </>
      )}
    </>
  );
}
