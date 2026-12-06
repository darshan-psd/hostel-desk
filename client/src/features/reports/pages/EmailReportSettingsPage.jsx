import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Download, Eye, History, Save, Send, SendHorizontal, ShieldCheck } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import RecipientPicker from '../components/RecipientPicker.jsx';
import { SwitchRow } from '../components/ReportUI.jsx';
import { useReportsBase } from '../useReportFilters.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((label, i) => ({ value: String(i + 1), label }));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((label, i) => ({ value: String(i + 1), label }));
const DATES = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
const TIMEZONES = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London'].map((v) => ({ value: v, label: v }));
const INCLUDES = [['includeCharts', 'Graphical analytics'], ['includeDetails', 'Detailed complaint records'], ['includeStaff', 'Staff performance'], ['includeFeedback', 'Student feedback']];
const PERIOD_TEXT = { weekly: 'previous Monday–Sunday week', monthly: 'previous calendar month (with comparison to the month before)', yearly: 'previous calendar year (with month-wise trends)' };
const pad = (n) => String(n ?? 0).padStart(2, '0');

export default function EmailReportSettingsPage() {
  useDocumentTitle('Email Report Settings');
  const { base } = useReportsBase();
  const schedules = useAsync((signal) => reportsApi.schedules({ signal }), []);
  const settings = useAsync((signal) => reportsApi.settings({ signal }), []);
  const options = useAsync((signal) => reportsApi.options({ signal }), []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports & Analytics" title="Email Report Settings"
        description="Automated weekly, monthly and yearly management reports. Schedules stay off until you add recipients and enable them."
        actions={<Button variant="secondary" leftIcon={History} to={`${base}/history?tab=deliveries`}>View delivery history</Button>} />
      <Card className="flex items-start gap-3 border-brand-100 bg-brand-50/50 p-4 text-sm text-slate-700">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden="true" />
        <p>
          Reports go out through the server’s existing email configuration{settings.data ? ` (${settings.data.emailTransport} transport)` : ''}; SMTP credentials are never shown here.
          Only active management users and approved report recipients (Admin → Monthly Reports → Recipients) can receive reports.
        </p>
      </Card>
      {schedules.error ? <ErrorState message={getErrorMessage(schedules.error)} onRetry={schedules.reload} /> : schedules.loading ? (
        <div className="grid gap-4 xl:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-[560px]" />)}</div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          {schedules.data.map((s) => (
            <ScheduleCard key={s.id} schedule={s} allowed={settings.data?.allowedRecipients ?? []} hostels={options.data?.hostels ?? []}
              reportTypes={settings.data?.reportTypes ?? {}} onSaved={schedules.reload} />
          ))}
        </div>
      )}
      {settings.data && <GeneralSettings initial={settings.data.settings} onSaved={settings.reload} />}
    </div>
  );
}

function ScheduleCard({ schedule, allowed, hostels, reportTypes, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(schedule));
  const [busy, setBusy] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  useEffect(() => setForm(toForm(schedule)), [schedule]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setCfg = (patch) => setForm((f) => ({ ...f, config: { ...f.config, ...patch } }));
  const setOpt = (patch) => setForm((f) => ({ ...f, options: { ...f.options, ...patch } }));
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(schedule));

  const run = async (name, fn, success) => {
    setBusy(name);
    try {
      await fn();
      if (success) toast.success(success);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setBusy('');
    }
  };
  const save = () => run('save', async () => {
    await reportsApi.updateSchedule(schedule.id, {
      ...form, config: Object.fromEntries(Object.entries(form.config).map(([k, v]) => [k, Number(v)])),
      filters: form.hostelId ? { hostelId: Number(form.hostelId) } : {}, hostelId: undefined,
    });
    onSaved();
  }, 'Email settings updated successfully.');
  const [hh, mm] = [form.config.hour, form.config.minute];

  return (
    <Card className="flex flex-col p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold capitalize text-slate-900"><CalendarClock className="size-5 text-brand-600" aria-hidden="true" />{schedule.frequency} report</h2>
          <p className="mt-0.5 text-xs text-slate-500">Covers the {PERIOD_TEXT[schedule.frequency]}.</p>
        </div>
        <Badge tone={schedule.enabled ? 'green' : 'gray'} dot>{schedule.enabled ? 'Enabled' : 'Disabled'}</Badge>
      </div>
      <div className="space-y-4">
        <SwitchRow checked={form.enabled} onChange={(enabled) => set({ enabled })} label="Send this report automatically" />
        <div className="grid grid-cols-2 gap-3">
          {schedule.frequency === 'weekly' && <Labeled label="Delivery day"><Select value={String(form.config.dayOfWeek ?? 1)} onChange={(e) => setCfg({ dayOfWeek: e.target.value })} options={DAYS} /></Labeled>}
          {schedule.frequency === 'yearly' && <Labeled label="Month"><Select value={String(form.config.month ?? 1)} onChange={(e) => setCfg({ month: e.target.value })} options={MONTHS} /></Labeled>}
          {schedule.frequency !== 'weekly' && <Labeled label="Day of month"><Select value={String(form.config.dayOfMonth ?? 1)} onChange={(e) => setCfg({ dayOfMonth: e.target.value })} options={DATES} /></Labeled>}
          <Labeled label="Delivery time">
            <Input type="time" value={`${pad(hh)}:${pad(mm)}`} onChange={(e) => { const [h, m] = e.target.value.split(':'); setCfg({ hour: Number(h), minute: Number(m) }); }} />
          </Labeled>
          <Labeled label="Timezone"><Select value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} options={TIMEZONES} /></Labeled>
          <Labeled label="Report type"><Select value={form.reportType} onChange={(e) => set({ reportType: e.target.value })} options={Object.entries(reportTypes).map(([value, label]) => ({ value, label: label.replace(/ Report$/, '').replace('Complete Management', 'Management (complete)') }))} /></Labeled>
          <Labeled label="Hostel scope"><Select value={form.hostelId} placeholder="All hostels" onChange={(e) => set({ hostelId: e.target.value })} options={hostels.map((h) => ({ value: String(h.id), label: h.name }))} /></Labeled>
        </div>
        {form.reportType === 'management' && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-slate-600">Include in the PDF</legend>
            {INCLUDES.map(([key, label]) => <SwitchRow key={key} checked={form.options[key] !== false} onChange={(v) => setOpt({ [key]: v })} label={label} />)}
          </fieldset>
        )}
        <RecipientPicker value={form.recipients} onChange={(recipients) => set({ recipients })} allowed={allowed} />
        <Labeled label="Email subject" hint="Use {report} and {period}. Leave empty for the standard subject.">
          <Input value={form.options.subject ?? ''} maxLength={200} placeholder="DSU Hostel Help Desk | {report} | {period}" onChange={(e) => setOpt({ subject: e.target.value })} />
        </Labeled>
        <Labeled label="Email message" hint="Replaces the opening paragraph. The summary figures are always included.">
          <Textarea rows={3} maxLength={2000} value={form.options.message ?? ''} onChange={(e) => setOpt({ message: e.target.value })}
            placeholder="Please find attached the hostel maintenance and complaint management report for the specified reporting period." />
        </Labeled>
        <p className="text-xs text-slate-500">
          Next run: {schedule.nextRunAt ? new Date(schedule.nextRunAt).toLocaleString('en-IN', { timeZone: schedule.timezone, dateStyle: 'medium', timeStyle: 'short' }) : 'not scheduled'}
          {schedule.lastRunAt && ` · Last run: ${new Date(schedule.lastRunAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`}
        </p>
      </div>
      <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        <Button leftIcon={Save} onClick={save} loading={busy === 'save'} disabled={!dirty}>Save settings</Button>
        <Button variant="secondary" leftIcon={Eye} loading={busy === 'preview'} onClick={() => run('preview', () => reportsApi.previewSchedule(schedule.id))}>Preview report</Button>
        <Button variant="secondary" leftIcon={Download} loading={busy === 'sample'} onClick={() => run('sample', () => reportsApi.previewSchedule(schedule.id, { download: true }), 'Report download started.')}>Download sample</Button>
        <Button variant="ghost" leftIcon={Send} onClick={() => setTestOpen(true)}>Send test email</Button>
        <Button variant="ghost" leftIcon={SendHorizontal} disabled={dirty || !schedule.recipients.to.length} title={dirty ? 'Save your changes first' : undefined} onClick={() => setConfirmSend(true)}>Send report now</Button>
      </div>
      <ConfirmDialog open={confirmSend} onClose={() => setConfirmSend(false)} tone="primary" confirmLabel="Send now" loading={busy === 'now'}
        title={`Send the ${schedule.frequency} report now?`}
        message={`The report for the ${PERIOD_TEXT[schedule.frequency]} will be generated and emailed to ${Object.values(schedule.recipients).flat().length} saved recipient(s).`}
        onConfirm={async () => { if (await run('now', () => reportsApi.runSchedule(schedule.id), 'Report submitted for email delivery.')) setConfirmSend(false); }} />
      {testOpen && <TestEmailDialog scheduleId={schedule.id} allowed={allowed} onClose={() => setTestOpen(false)} />}
    </Card>
  );
}

function toForm(s) {
  return {
    name: s.name, enabled: s.enabled, config: { hour: 8, minute: 0, ...s.config }, timezone: s.timezone, reportType: s.reportType,
    hostelId: s.filters?.hostelId ? String(s.filters.hostelId) : '', recipients: { to: [], cc: [], bcc: [], ...s.recipients },
    options: { subject: '', message: '', ...s.options },
  };
}

function TestEmailDialog({ scheduleId, allowed, onClose }) {
  const toast = useToast();
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const res = await reportsApi.testEmail({ to, scheduleId });
      toast.success(res.status === 'skipped' ? 'Test email skipped: placeholder address (see the server log).' : 'Test email submitted successfully.');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Email sending failed. Please retry.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title="Send test email" description="Sends the email template with live summary figures (no PDF attached) to one authorised address."
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button leftIcon={Send} onClick={send} loading={busy} disabled={!to}>Send test</Button></>}>
      <Select value={to} placeholder="Choose a recipient" onChange={(e) => setTo(e.target.value)} aria-label="Test recipient"
        options={allowed.map((a) => ({ value: a.email, label: `${a.name} — ${a.email}` }))} />
    </Modal>
  );
}

function GeneralSettings({ initial, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(initial), [initial]);
  const num = (path, value) => {
    const [a, b] = path.split('.');
    setForm((f) => (b ? { ...f, [a]: { ...f[a], [b]: value === '' ? '' : Number(value) } } : { ...f, [a]: value === '' ? '' : Number(value) }));
  };
  const save = async () => {
    setBusy(true);
    try {
      await reportsApi.saveSettings(form);
      toast.success('Report settings updated successfully.');
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (label, path, props = {}) => {
    const [a, b] = path.split('.');
    return <Labeled label={label}><Input type="number" value={b ? form[a][b] : form[a]} onChange={(e) => num(path, e.target.value)} {...props} /></Labeled>;
  };
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold text-slate-900">Report rules</h2>
      <p className="mt-0.5 text-xs text-slate-500">Retention of generated PDFs, “needs attention” thresholds for hostels, and recurring-issue criteria.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {field('Keep generated reports (days)', 'retentionDays', { min: 7, max: 3650 })}
        {field('Retry attempts', 'maxAttempts', { min: 1, max: 10 })}
        {field('Job timeout (minutes)', 'jobTimeoutMinutes', { min: 1, max: 60 })}
        {field('Recurring: same issue at least (times)', 'recurring.minCount', { min: 2, max: 50 })}
        {field('Attention: resolution rate below (%)', 'attention.minResolutionRate', { min: 0, max: 100 })}
        {field('Attention: overdue complaints at least', 'attention.maxOverdue', { min: 1 })}
        {field('Attention: avg resolution above (hours)', 'attention.maxAvgResolutionHours', { min: 1 })}
        {field('Attention: satisfaction below (1–5)', 'attention.minSatisfaction', { min: 1, max: 5, step: 0.1 })}
        <Labeled label="Recurring: location level">
          <Select value={form.recurring.level} onChange={(e) => setForm((f) => ({ ...f, recurring: { ...f.recurring, level: e.target.value } }))}
            options={[{ value: 'room', label: 'Same room' }, { value: 'block', label: 'Same block' }]} />
        </Labeled>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button leftIcon={Save} onClick={save} loading={busy}>Save rules</Button>
        <Link to="../history" relative="path" className="text-sm text-brand-700 hover:underline">Report History</Link>
      </div>
    </Card>
  );
}

function Labeled({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}
