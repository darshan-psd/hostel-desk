import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Mails, PencilLine, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import { ROLE_META } from '@/constants/roles.js';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { SwitchRow } from '@/features/reports/components/ReportUI.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDate } from '@/utils/format.js';
import { when } from '../outpassMeta.js';

const FREQUENCIES = [['daily', 'Every day, for the day before'], ['weekly', 'Every week, for the week before'], ['monthly', 'Every month, for the month before'], ['yearly', 'Every year, for the year before']].map(([value, label]) => ({ value, label }));
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((label, i) => ({ value: String(i + 1), label }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(2026, i, 1).toLocaleDateString('en-IN', { month: 'long' }) }));
const FORMATS = [{ value: 'pdf', label: 'PDF' }, { value: 'xlsx', label: 'Excel' }, { value: 'csv', label: 'CSV' }];
const STATUS_TONES = { sent: 'green', pending: 'amber', failed: 'red', skipped: 'gray' };
const pad = (value) => String(value ?? 0).padStart(2, '0');

function ScheduleDialog({ schedule, data, onClose, onSaved }) {
  const toast = useToast();
  const config = schedule?.config ?? {};
  return (
    <EntityFormModal open onClose={onClose} size="lg" title={schedule ? `Edit ${schedule.name}` : 'Add scheduled report'} description="Mentors, HODs, deans and wardens receive only their own records. Times are India time."
      initialValues={{
        name: schedule?.name ?? '', frequency: schedule?.frequency ?? 'weekly', time: `${pad(config.hour ?? 8)}:${pad(config.minute)}`, dayOfWeek: String(config.dayOfWeek ?? 1), dayOfMonth: String(config.dayOfMonth ?? 1), month: String(config.month ?? 1),
        reportType: schedule?.reportType ?? 'weekly', format: schedule?.format ?? 'pdf', recipients: schedule?.recipients ?? [], enabled: schedule?.enabled ?? false,
      }}
      validate={(values) => ({ ...(values.name.trim().length < 2 && { name: 'Enter a name' }), ...(!values.time && { time: 'Choose a time' }), ...(values.enabled && !values.recipients.length && { recipients: 'Choose at least one recipient' }) })}
      onSubmit={async ({ time, dayOfWeek, dayOfMonth, month, ...values }) => {
        const [hour, minute] = time.split(':').map(Number);
        const body = {
          ...values, name: values.name.trim(),
          config: { hour, minute, ...(values.frequency === 'weekly' && { dayOfWeek: Number(dayOfWeek) }), ...(['monthly', 'yearly'].includes(values.frequency) && { dayOfMonth: Number(dayOfMonth) }), ...(values.frequency === 'yearly' && { month: Number(month) }) },
        };
        const { message } = schedule ? await outpassAdminApi.schedules.update(schedule.id, body) : await outpassAdminApi.schedules.create(body);
        toast.success(message);
        onSaved();
      }}>
      {({ values, set, errors }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" htmlFor="rs-name" required error={errors.name}><Input id="rs-name" value={values.name} onChange={set('name')} maxLength={120} /></FormField>
            <FormField label="Report" htmlFor="rs-type" required error={errors.reportType}><Select id="rs-type" value={values.reportType} onChange={set('reportType')} options={data.reportTypes.map((item) => ({ value: item.type, label: item.title }))} /></FormField>
            <FormField label="Sent" htmlFor="rs-frequency"><Select id="rs-frequency" value={values.frequency} onChange={set('frequency')} options={FREQUENCIES} /></FormField>
            <FormField label="Time" htmlFor="rs-time" error={errors.time}><Input id="rs-time" type="time" value={values.time} onChange={set('time')} /></FormField>
            {values.frequency === 'weekly' && <FormField label="Day" htmlFor="rs-day"><Select id="rs-day" value={values.dayOfWeek} onChange={set('dayOfWeek')} options={DAYS} /></FormField>}
            {values.frequency === 'yearly' && <FormField label="Month" htmlFor="rs-month"><Select id="rs-month" value={values.month} onChange={set('month')} options={MONTHS} /></FormField>}
            {['monthly', 'yearly'].includes(values.frequency) && <FormField label="Day of the month" htmlFor="rs-date"><Select id="rs-date" value={values.dayOfMonth} onChange={set('dayOfMonth')} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} /></FormField>}
            <FormField label="File" htmlFor="rs-format"><Select id="rs-format" value={values.format} onChange={set('format')} options={FORMATS} /></FormField>
          </div>
          <FormField label="Recipients" error={errors.recipients}>
            <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {data.recipientOptions.map((person) => {
                const checked = values.recipients.includes(person.email);
                return (
                  <label key={person.email} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={checked} onChange={() => set('recipients')(checked ? values.recipients.filter((email) => email !== person.email) : [...values.recipients, person.email])} />
                    <span className="min-w-0"><span className="block truncate">{person.name}</span><span className="block truncate text-xs text-slate-500">{ROLE_META[person.role]?.short ?? 'Report recipient'} · {person.email}</span></span>
                  </label>
                );
              })}
            </div>
          </FormField>
          <SwitchRow label="Send automatically" checked={values.enabled} onChange={set('enabled')} />
        </>
      )}
    </EntityFormModal>
  );
}

/** Outpass reports sent by email, and what happened to each one. */
export default function OutpassSchedulesPage() {
  useDocumentTitle('Scheduled outpass reports');
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => outpassAdminApi.schedules.list({ signal }), []);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(null);
  const run = async (key, action) => {
    setBusy(key);
    try {
      const { message } = await action();
      toast.success(message);
      setDialog(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const title = (type) => data?.reportTypes.find((item) => item.type === type)?.title ?? type;
  const schedules = [
    { key: 'name', header: 'Schedule', primary: true, render: (row) => <div><p className="font-semibold text-slate-900">{row.name}</p><p className="text-xs text-slate-500">{title(row.reportType)} · {row.format.toUpperCase()}</p></div> },
    { key: 'frequency', header: 'Sent', render: (row) => <span className="capitalize">{row.frequency}</span> },
    { key: 'recipients', header: 'Recipients', render: (row) => row.recipients.length || <span className="text-slate-400">None yet</span> },
    { key: 'next', header: 'Next', render: (row) => when(row.nextRunAt) },
    { key: 'enabled', header: 'Status', render: (row) => <Badge tone={row.enabled ? 'green' : 'gray'}>{row.enabled ? 'On' : 'Off'}</Badge> },
    {
      key: 'actions', header: '', render: (row) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${row.name}`} onClick={() => setDialog({ type: 'form', schedule: row })} />
          <Button size="sm" variant="ghost" leftIcon={Trash2} aria-label={`Delete ${row.name}`} onClick={() => setDialog({ type: 'delete', schedule: row })} />
        </div>
      ),
    },
  ];
  const deliveries = [
    { key: 'schedule', header: 'Report', primary: true, render: (row) => <div><p className="font-semibold text-slate-900">{row.schedule}</p><p className="text-xs text-slate-500">{formatDate(row.periodStart)} to {formatDate(row.periodEnd)}</p></div> },
    { key: 'recipient', header: 'Recipient' },
    { key: 'status', header: 'Status', render: (row) => <div><Badge tone={STATUS_TONES[row.status]}>{row.status}</Badge>{row.error && <p className="mt-0.5 max-w-xs text-xs text-slate-500">{row.error}</p>}</div> },
    { key: 'sentAt', header: 'Sent', render: (row) => when(row.sentAt) },
    { key: 'actions', header: '', render: (row) => (row.status === 'failed' ? <Button size="sm" variant="secondary" leftIcon={RefreshCw} loading={busy === `r${row.id}`} onClick={() => run(`r${row.id}`, () => outpassAdminApi.retryDelivery(row.id))}>Try again</Button> : null) },
  ];
  return (
    <>
      <Link to="/admin/outpass-reports" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"><ArrowLeft className="size-4" aria-hidden="true" /> Outpass reports</Link>
      <PageHeader title="Scheduled Reports" description="Send outpass reports by email. A period is never sent twice to the same person." actions={<Button leftIcon={Plus} disabled={!data} onClick={() => setDialog({ type: 'form' })}>Add schedule</Button>} />
      <div className="space-y-6">
        <Card className="overflow-hidden"><DataTable columns={schedules} data={data?.schedules} loading={loading && !data} error={error} onRetry={reload} empty={{ icon: CalendarClock, title: 'No scheduled reports' }} /></Card>
        <Card className="overflow-hidden">
          <CardHeader title="Delivery history" description="The last 50 emails." icon={Mails} />
          <DataTable columns={deliveries} data={data?.deliveries} loading={loading && !data} error={error} onRetry={reload} empty={{ icon: Mails, title: 'Nothing has been sent yet' }} />
        </Card>
      </div>
      {dialog?.type === 'form' && <ScheduleDialog schedule={dialog.schedule} data={data} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />}
      <ConfirmDialog open={dialog?.type === 'delete'} onClose={() => setDialog(null)} loading={busy === 'delete'} onConfirm={() => run('delete', () => outpassAdminApi.schedules.remove(dialog.schedule.id))} title={`Delete ${dialog?.schedule?.name}?`} message="No more emails are sent. The delivery history stays." confirmLabel="Delete schedule" />
    </>
  );
}
