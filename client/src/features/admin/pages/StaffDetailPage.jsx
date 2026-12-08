import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, CircleCheckBig, Clock, Hammer, Inbox, KeyRound, Pencil, Power, RotateCcw, Star, Timer } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDate, formatDateTime } from '@/utils/format.js';
import StaffFormModal from '../components/StaffFormModal.jsx';
import TempPasswordDialog from '../components/TempPasswordDialog.jsx';
import { useLookups } from '../hooks/useLookups.js';

export default function StaffDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data: staff, loading, error, reload } = useAsync((signal) => adminApi.staff.get(id, { signal }), [id]);
  const lookups = useLookups();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'status' | 'reset'
  const [busy, setBusy] = useState(false);
  const [tempPassword, setTempPassword] = useState(null);
  useDocumentTitle(staff?.fullName ?? 'Staff');

  if (loading && !staff) return <PageLoader />;
  if (error && !staff) return <ErrorState onRetry={reload} />;

  const availability = STAFF_AVAILABILITY[staff.availability];
  const perf = staff.performance;

  const confirmAction = async () => {
    setBusy(true);
    try {
      if (confirm === 'status') {
        await adminApi.staff.setStatus(staff.id, !staff.isActive);
        toast.success(staff.isActive ? 'Account deactivated and signed out.' : 'Account activated.');
      } else {
        const result = await adminApi.staff.resetPassword(staff.id);
        setTempPassword(result.temporaryPassword);
      }
      setConfirm(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button to="/admin/staff" variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        All staff
      </Button>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Avatar name={staff.fullName} size="xl" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{staff.fullName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="font-mono">{staff.staffCode}</span>
              <Badge tone={availability?.tone} dot>
                {availability?.label}
              </Badge>
              {staff.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}
              {staff.mustChangePassword && <Badge tone="amber">Password change pending</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leftIcon={Pencil} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="secondary" leftIcon={KeyRound} onClick={() => setConfirm('reset')}>
            Reset password
          </Button>
          <Button variant={staff.isActive ? 'danger' : 'success'} leftIcon={Power} onClick={() => setConfirm('status')}>
            {staff.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Open assignments" value={staff.workload.open} icon={Inbox} tone="blue" />
        <StatCard label="In progress" value={staff.workload.inProgress} icon={Hammer} tone="amber" />
        <StatCard label="Completed (all time)" value={staff.workload.completed} icon={CircleCheckBig} tone="green" hint={`${perf.completedLast30Days} in the last 30 days`} />
        <StatCard label="Average rating" value={staff.workload.avgRating ? `${staff.workload.avgRating} ★` : '—'} icon={Star} tone="orange" hint={`${staff.workload.feedbackCount} rating(s)`} />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader title="Current assignments" description="Open complaints assigned to this staff member." icon={Inbox} />
            <ComplaintCardList
              items={staff.currentComplaints}
              loading={false}
              showStaff={false}
              showStudent
              linkTo={(item) => `/admin/complaints/${item.id}`}
              dateField="assignedAt"
              dateLabel="Assigned"
              empty={{ title: 'Nothing assigned right now' }}
            />
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Completed work" description="Most recent first." icon={CircleCheckBig} />
            <ComplaintCardList
              items={staff.completedComplaints}
              loading={false}
              showStaff={false}
              showStudent
              linkTo={(item) => `/admin/complaints/${item.id}`}
              dateField="myCompletedAt"
              dateLabel="Completed"
              empty={{ title: 'No completed work yet' }}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Profile" />
            <CardBody>
              <DescriptionList
                columns={1}
                items={[
                  { label: 'Category', value: staff.category?.name ?? 'General' },
                  { label: 'Department', value: staff.department ?? 'None' },
                  { label: 'Specialization', value: staff.specialization },
                  { label: 'Assigned hostel', value: staff.hostel?.name ?? 'All hostels' },
                  { label: 'Assigned block', value: staff.block?.name ?? 'All blocks' },
                  { label: 'Email', value: staff.email },
                  { label: 'Mobile', value: staff.mobile },
                  { label: 'Last sign-in', value: formatDateTime(staff.lastLoginAt) },
                  { label: 'Account created', value: formatDate(staff.createdAt) },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Performance" />
            <CardBody className="space-y-3 text-sm">
              <p className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-500">
                  <Timer className="size-4" aria-hidden="true" /> Avg. time to resolve
                </span>
                <span className="font-semibold text-slate-900">{perf.avgResolutionHours != null ? `${perf.avgResolutionHours} h` : '—'}</span>
              </p>
              <p className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-500">
                  <CircleCheckBig className="size-4" aria-hidden="true" /> Approved by admin
                </span>
                <span className="font-semibold text-slate-900">{perf.resolvedCount}</span>
              </p>
              <p className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-500">
                  <RotateCcw className="size-4" aria-hidden="true" /> Later reopened
                </span>
                <span className="font-semibold text-slate-900">{perf.reopenedCount}</span>
              </p>
              <p className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-500">
                  <Clock className="size-4" aria-hidden="true" /> Completed in last 30 days
                </span>
                <span className="font-semibold text-slate-900">{perf.completedLast30Days}</span>
              </p>
            </CardBody>
          </Card>
        </div>
      </div>

      {editing && (
        <StaffFormModal
          staff={staff}
          lookups={lookups.data}
          onClose={() => setEditing(false)}
          onSubmit={async (body) => {
            await adminApi.staff.update(staff.id, body);
            setEditing(false);
            toast.success('Staff details updated.');
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        loading={busy}
        tone={confirm === 'status' && staff.isActive ? 'danger' : 'primary'}
        title={confirm === 'reset' ? 'Reset password?' : staff.isActive ? `Deactivate ${staff.fullName}?` : `Activate ${staff.fullName}?`}
        message={
          confirm === 'reset'
            ? 'A new temporary password will be generated and they will be signed out everywhere.'
            : staff.isActive
              ? `They will be signed out and unable to sign in.${staff.workload.open ? ` They still have ${staff.workload.open} open assignment(s); reassign them from each complaint.` : ''}`
              : 'They will be able to sign in again.'
        }
        confirmLabel={confirm === 'reset' ? 'Reset password' : staff.isActive ? 'Deactivate' : 'Activate'}
        onConfirm={confirmAction}
      />
      <TempPasswordDialog open={Boolean(tempPassword)} onClose={() => setTempPassword(null)} name={staff.fullName} loginId={staff.staffCode} password={tempPassword} />
    </>
  );
}
