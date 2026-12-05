import { useState } from 'react';
import { Image, ShieldCheck, Timer, Users } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { PRIORITY } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import PolicySettings from '../components/PolicySettings.jsx';
import { useLookups } from '../hooks/useLookups.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';

const ORDER = ['emergency', 'high', 'medium', 'low'];

function SettingsForm({ initial, onSaved }) {
  const toast = useToast();
  const [sla, setSla] = useState(Object.fromEntries(ORDER.map((key) => [key, String(initial.slaHours[key])])));
  const [maxImages, setMaxImages] = useState(String(initial.maxImages));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const saved = await adminApi.settings.update({
        slaHours: Object.fromEntries(ORDER.map((key) => [key, Number(sla[key])])),
        maxImages: Number(maxImages),
      });
      toast.success('Settings saved.');
      onSaved(saved);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <Card>
        <CardHeader title="Target resolution times" description="Complaints still open after this many hours are flagged as overdue and admins are alerted." icon={Timer} />
        <CardBody className="grid gap-4 sm:grid-cols-4">
          {ORDER.map((key) => (
            <FormField key={key} label={PRIORITY[key].label} htmlFor={`sla-${key}`} error={errors[`slaHours.${key}`]} hint="hours">
              <Input id={`sla-${key}`} type="number" min={1} max={2160} value={sla[key]} onChange={(event) => setSla((current) => ({ ...current, [key]: event.target.value }))} error={errors[`slaHours.${key}`]} />
            </FormField>
          ))}
        </CardBody>
        <CardHeader className="border-t" title="Complaint photos" icon={Image} />
        <CardBody>
          <FormField label="Maximum photos per complaint" htmlFor="max-images" error={errors.maxImages} hint="0 turns photo uploads off. Applies to students and completion photos." className="sm:w-72">
            <Input id="max-images" type="number" min={0} max={10} value={maxImages} onChange={(event) => setMaxImages(event.target.value)} error={errors.maxImages} />
          </FormField>
        </CardBody>
        <CardFooter>
          <p className="mr-auto text-xs text-slate-500">New targets apply to complaints raised from now on, and to complaints whose priority is changed.</p>
          <Button type="submit" loading={saving}>
            Save settings
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

export default function SettingsPage() {
  useDocumentTitle('Settings');
  const { user } = useAuth();
  const settings = useAsync((signal) => adminApi.settings.get({ signal }), []);
  const admins = useAsync((signal) => adminApi.listAdmins({ signal }), []);
  const lookups = useLookups();
  const [savedAt, setSavedAt] = useState(0);

  if (settings.loading && !settings.data) return <PageLoader />;
  if (settings.error) return <ErrorState onRetry={settings.reload} />;

  return (
    <>
      <PageHeader title="Settings" description="System settings shared by every administrator. Changes are recorded in the audit log." />
      <div className="space-y-6">
        <SettingsForm key={savedAt} initial={settings.data} onSaved={() => setSavedAt(Date.now())} />

        {settings.data.complaintLimits && <PolicySettings initial={settings.data} hostels={lookups.data?.hostels} />}

        <Card className="overflow-hidden">
          <CardHeader
            title="Administrator team"
            description="Each admin signs in with their own account, so every action is attributed to the person who performed it."
            icon={Users}
            action={<Badge>{admins.data?.length ?? '…'} admins</Badge>}
          />
          <DataTable
            data={admins.data}
            loading={admins.loading}
            error={admins.error}
            onRetry={admins.reload}
            skeletonRows={3}
            columns={[
              {
                key: 'name',
                header: 'Administrator',
                primary: true,
                render: (admin) => (
                  <div className="flex items-center gap-3">
                    <Avatar name={admin.fullName} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate font-semibold text-slate-900">
                        {admin.fullName}
                        {admin.id === user.id && (
                          <Badge tone="brand" size="sm">
                            You
                          </Badge>
                        )}
                      </p>
                      <p className="truncate text-xs text-slate-500">{admin.email}</p>
                    </div>
                  </div>
                ),
              },
              { key: 'adminCode', header: 'Admin ID', render: (admin) => <span className="font-mono text-[13px]">{admin.adminCode}</span> },
              { key: 'designation', header: 'Designation', render: (admin) => admin.designation ?? '—' },
              {
                key: 'lastLoginAt',
                header: 'Last sign-in',
                render: (admin) => (admin.lastLoginAt ? <span title={formatDateTime(admin.lastLoginAt)}>{formatRelative(admin.lastLoginAt)}</span> : <span className="text-slate-400">Never</span>),
              },
            ]}
          />
        </Card>

        <Card>
          <CardBody className="flex gap-3 text-sm text-slate-600">
            <ShieldCheck className="size-5 shrink-0 text-brand-600" aria-hidden="true" />
            Maintenance staff permissions are enforced on the server: staff can only see and act on complaints assigned to them, and can't open any admin page or API.
          </CardBody>
        </Card>
      </div>
    </>
  );
}
