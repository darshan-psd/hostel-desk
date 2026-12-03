import { CircleCheckBig, ClipboardCheck, Hammer, Inbox } from 'lucide-react';
import { staffApi } from '@/api/staff.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { firstName, greeting } from '@/utils/format.js';

export default function StaffDashboard() {
  useDocumentTitle('Dashboard');
  const { user } = useAuth();
  const { staff } = user;
  const availability = STAFF_AVAILABILITY[staff.availability] ?? { label: staff.availability, tone: 'gray' };
  const { data, loading, error, reload } = useAsync((signal) => staffApi.dashboard({ signal }), []);
  const counts = data?.counts;

  return (
    <>
      <PageHeader eyebrow={greeting()} title={`Welcome, ${firstName(user.fullName)}`} description="Complaints assigned to you, most urgent first." />

      {error ? (
        <Card>
          <ErrorState onRetry={reload} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Assigned tasks" value={counts?.assigned} icon={Inbox} tone="blue" hint="Waiting to be accepted or started" to="/staff/assigned" loading={loading} />
            <StatCard label="In progress" value={counts?.inProgress} icon={Hammer} tone="amber" to="/staff/in-progress" loading={loading} />
            <StatCard label="Awaiting review" value={counts?.awaitingReview} icon={ClipboardCheck} tone="violet" hint="Completed, waiting for admin approval" loading={loading} />
            <StatCard label="Completed tasks" value={counts?.completed} icon={CircleCheckBig} tone="green" to="/staff/completed" loading={loading} />
          </div>

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
            <Card className="overflow-hidden lg:col-span-2">
              <CardHeader
                title="Your active complaints"
                description="Emergency and high priority first."
                action={
                  <Button to="/staff/assigned" variant="ghost" size="sm">
                    View all
                  </Button>
                }
              />
              <ComplaintCardList
                items={data?.active}
                loading={loading}
                showStaff={false}
                linkTo={(item) => `/staff/complaints/${item.id}`}
                dateField="assignedAt"
                dateLabel="Assigned"
                empty={{ icon: Inbox, title: 'Nothing assigned right now', description: 'New assignments will appear here and in your notifications.' }}
              />
            </Card>

            <Card>
              <CardHeader
                title="Your work assignment"
                action={
                  <Badge tone={availability.tone} dot>
                    {availability.label}
                  </Badge>
                }
              />
              <CardBody>
                <DescriptionList
                  columns={1}
                  items={[
                    { label: 'Staff ID', value: staff.staffCode },
                    { label: 'Maintenance category', value: staff.category?.name ?? 'General' },
                    { label: 'Hostel', value: staff.hostel?.name ?? 'All hostels' },
                    { label: 'Block', value: staff.block?.name ?? 'All blocks' },
                  ]}
                />
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
