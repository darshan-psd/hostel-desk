import { Building2, DoorOpen, IdCard, Lightbulb, UserRound } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import Alert from '@/components/ui/Alert.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import ComplaintForm from '../components/ComplaintForm.jsx';

function FormSkeleton() {
  return (
    <Card className="space-y-6 p-6">
      <Skeleton className="h-5 w-56" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-24 rounded-xl" />
    </Card>
  );
}

const TIPS = [
  'One complaint per problem makes it faster to assign.',
  'Say exactly where: near the window, the second tap, the left socket…',
  'Use Emergency only for safety risks such as sparks, flooding or no water.',
];

export default function RaiseComplaintPage() {
  useDocumentTitle('Raise a complaint');
  const { user } = useAuth();
  const room = user.student?.room;
  const options = useAsync((signal) => studentApi.complaintOptions({ signal }), []);

  if (!room) {
    return (
      <>
        <PageHeader title="Raise a complaint" />
        <Card>
          <EmptyState
            icon={DoorOpen}
            title="Link your room first"
            description="Complaints are filed against your room. Scan your hostel's QR code and choose your room, or ask the hostel office to assign it."
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Raise a complaint"
        description="Tell us what needs fixing. Your room and contact details are added automatically."
      />

      {options.data?.restriction?.restricted && (
        <Alert tone="warning" title="New complaints are restricted for your account" className="mb-6">
          {options.data.restriction.reason && <>{options.data.restriction.reason} </>}
          Only emergencies can be reported now: choose Emergency priority, or contact the hostel office directly.
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {options.loading ? (
            <FormSkeleton />
          ) : options.error ? (
            <Card>
              <ErrorState message="We couldn't load the complaint form. Please try again." onRetry={options.reload} />
            </Card>
          ) : (
            <ComplaintForm options={options.data} />
          )}
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24">
          <Card>
            <CardHeader title="Filed for" description="Taken from your profile." icon={UserRound} />
            <CardBody>
              <DescriptionList
                columns={1}
                items={[
                  { label: 'Room', value: `${room.roomNumber} · ${room.floor.label ?? `Floor ${room.floor.number}`}`, icon: DoorOpen },
                  { label: 'Hostel & block', value: `${room.hostel.name} · ${room.block.name}`, icon: Building2 },
                  { label: 'Student', value: `${user.fullName} (${user.student.registerNumber})`, icon: IdCard },
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Tips for a faster fix" icon={Lightbulb} />
            <CardBody>
              <ul className="space-y-2.5 text-sm leading-relaxed text-slate-600">
                {TIPS.map((tip) => (
                  <li key={tip} className="flex gap-2.5">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                    {tip}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </aside>
      </div>
    </>
  );
}
