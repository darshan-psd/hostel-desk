import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, Mail, RotateCw, Trash2 } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import Modal from '@/components/ui/Modal.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import RecipientPicker from '../components/RecipientPicker.jsx';
import { SimpleTable } from '../components/ReportUI.jsx';
import { useReportsBase } from '../useReportFilters.js';
import { fmtPeriod } from '../reportUtils.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const REPORT_STATUS = {
  queued: { label: 'Queued', tone: 'gray' }, generating: { label: 'Generating', tone: 'blue' }, generated: { label: 'Generated', tone: 'indigo' },
  sending: { label: 'Sending', tone: 'amber' }, sent: { label: 'Sent', tone: 'green' }, failed: { label: 'Failed', tone: 'red' },
};
const DELIVERY = { pending: ['Pending', 'amber'], accepted: ['Accepted by mail server', 'green'], skipped: ['Skipped (placeholder address)', 'gray'], failed: ['Failed', 'red'] };
const TYPE_LABEL = { dashboard: 'Dashboard', complaints: 'Complaints', hostels: 'Hostel performance', maintenance: 'Maintenance', staff: 'Staff performance', feedback: 'Feedback', students: 'Students', management: 'Management' };
const size = (b) => (b ? (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`) : '—');
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const StatusPill = ({ status }) => <Badge tone={REPORT_STATUS[status]?.tone} dot pulse={['queued', 'generating', 'sending'].includes(status)}>{REPORT_STATUS[status]?.label ?? status}</Badge>;

export default function ReportHistoryPage() {
  useDocumentTitle('Report History');
  const toast = useToast();
  const { isAdmin } = useReportsBase();
  const [params, setParams] = useSearchParams();
  const tab = isAdmin && params.get('tab') === 'deliveries' ? 'deliveries' : 'reports';
  const [filter, setFilter] = useState({ status: '', reportType: '', method: '' });
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const { data, loading, error, reload } = useAsync((signal) => reportsApi.history({ ...filter, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [filter, page, tick]);
  const [view, setView] = useState(null);
  const [resend, setResend] = useState(null);
  const [remove, setRemove] = useState(null);
  const [busy, setBusy] = useState(null);

  // Keep refreshing while anything is still in flight.
  const active = data?.items.some((r) => ['queued', 'generating', 'sending'].includes(r.status));
  useEffect(() => {
    if (!active) return undefined;
    const t = setTimeout(() => setTick((n) => n + 1), 5000);
    return () => clearTimeout(t);
  }, [active, data]);

  const act = async (id, fn, success) => {
    setBusy(id);
    try {
      await fn();
      if (success) toast.success(success);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports & Analytics" title="Report History" description="Generated reports, automated runs and email delivery." />
      {isAdmin && (
        <Tabs value={tab} onChange={(v) => setParams(v === 'deliveries' ? { tab: v } : {})}
          tabs={[{ value: 'reports', label: 'Reports' }, { value: 'deliveries', label: 'Email delivery logs' }]} />
      )}
      {tab === 'deliveries' ? <DeliveryLogs /> : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
            <Select className="w-40" aria-label="Status" placeholder="All statuses" value={filter.status} onChange={(e) => { setPage(1); setFilter((f) => ({ ...f, status: e.target.value })); }}
              options={Object.entries(REPORT_STATUS).map(([value, m]) => ({ value, label: m.label }))} />
            <Select className="w-48" aria-label="Report type" placeholder="All report types" value={filter.reportType} onChange={(e) => { setPage(1); setFilter((f) => ({ ...f, reportType: e.target.value })); }}
              options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
            <Select className="w-40" aria-label="Generation method" placeholder="Any method" value={filter.method} onChange={(e) => { setPage(1); setFilter((f) => ({ ...f, method: e.target.value })); }}
              options={[{ value: 'scheduled', label: 'Scheduled' }, { value: 'manual', label: 'Manual' }]} />
          </div>
          {error ? <ErrorState compact message={getErrorMessage(error)} onRetry={reload} />
            : loading && !data ? <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
              : !data?.items.length ? <EmptyState compact title="No reports yet" description="Use Export PDF on any report page, or enable a schedule in Email Report Settings." />
                : (
                  <SimpleTable rows={data.items} columns={[
                    { key: 'id', label: 'ID', render: (r) => <span className="tabular-nums text-slate-500">#{r.id}</span> },
                    { key: 'name', label: 'Report', render: (r) => <span><span className="font-medium text-slate-900">{r.name}</span><span className="block text-xs text-slate-500">{TYPE_LABEL[r.reportType]} · {r.frequency === 'custom' ? 'Custom period' : r.frequency}</span></span> },
                    { key: 'period', label: 'Reporting period', render: (r) => fmtPeriod(r.period) },
                    { key: 'generatedAt', label: 'Generated', render: (r) => <span className="text-xs">{when(r.generatedAt ?? r.createdAt)}<span className="block text-slate-500">{r.generatedBy ?? '—'} · {r.method}</span></span> },
                    { key: 'fileSize', label: 'Size', align: 'right', render: (r) => size(r.fileSize) },
                    { key: 'status', label: 'Status', render: (r) => <span><StatusPill status={r.status} />{r.error && <span className="mt-0.5 block max-w-52 truncate text-xs text-red-600" title={r.error}>{r.error}</span>}</span> },
                    { key: 'delivery', label: 'Email', render: (r) => (r.delivery?.total ? <span className="text-xs text-slate-600">{r.delivery.accepted}/{r.delivery.total} accepted{r.delivery.failed ? ` · ${r.delivery.failed} failed` : ''}{r.delivery.pending ? ` · ${r.delivery.pending} pending` : ''}</span> : <span className="text-xs text-slate-400">Not emailed</span>) },
                    { key: 'actions', label: 'Actions', render: (r) => (
                      <div className="flex gap-1">
                        <IconBtn icon={Eye} label="View report details" onClick={() => setView(r.id)} />
                        <IconBtn icon={Download} label="Download PDF" disabled={!r.fileName || busy === r.id}
                          onClick={() => act(r.id, () => reportsApi.download(r.id), 'Report download started.')} />
                        {isAdmin && <IconBtn icon={Mail} label="Resend email" disabled={!r.fileName} onClick={() => setResend(r)} />}
                        {isAdmin && r.status === 'failed' && <IconBtn icon={RotateCw} label="Retry failed job" disabled={busy === r.id} onClick={() => act(r.id, () => reportsApi.retry(r.id), 'Retry queued.')} />}
                        {isAdmin && <IconBtn icon={Trash2} label="Delete report" disabled={['generating', 'sending'].includes(r.status)} onClick={() => setRemove(r)} />}
                      </div>
                    ) },
                  ]} />
                )}
          {data?.meta?.total > 0 && <div className="border-t border-slate-100 p-4"><Pagination page={data.meta.page} pageSize={data.meta.pageSize} total={data.meta.total} onPageChange={setPage} /></div>}
        </Card>
      )}

      {view && <ReportDetails id={view} onClose={() => setView(null)} isAdmin={isAdmin} />}
      {resend && <ResendDialog report={resend} onClose={() => setResend(null)} onDone={reload} />}
      <ConfirmDialog open={Boolean(remove)} onClose={() => setRemove(null)} title="Delete report?" confirmLabel="Delete" loading={busy === remove?.id}
        message={`“${remove?.name}” and its PDF will be permanently deleted. Delivery logs for it are removed too; the audit trail is kept.`}
        onConfirm={() => act(remove.id, async () => { await reportsApi.remove(remove.id); setRemove(null); }, 'Report deleted.')} />
    </div>
  );
}

function IconBtn({ icon: Icon, label, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent" {...props}>
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

function ReportDetails({ id, onClose, isAdmin }) {
  const { data, loading, error } = useAsync((signal) => reportsApi.get(id, { signal }), [id]);
  const s = data?.summary;
  return (
    <Modal open onClose={onClose} size="lg" title={data ? `#${data.id} · ${data.name}` : 'Report'} description={data ? fmtPeriod(data.period) : undefined}>
      {loading ? <Skeleton className="h-40" /> : error ? <ErrorState compact message={getErrorMessage(error)} /> : (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Status', <StatusPill key="s" status={data.status} />], ['Method', data.method], ['Generated by', data.generatedBy ?? '—'], ['File', data.fileName ?? '—'],
              ['Total complaints', s?.total ?? '—'], ['Resolved', s?.resolved ?? '—'], ['Overdue', s?.overdue ?? '—'], ['Resolution rate', s?.resolution_rate != null ? `${s.resolution_rate}%` : '—']]
              .map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v}</dd></div>)}
          </dl>
          {data.error && <p className="rounded-lg bg-red-50 p-3 text-red-700"><span className="font-semibold">Error details: </span>{data.error}</p>}
          {s?.findings?.length > 0 && <div><p className="mb-1 font-semibold text-slate-900">Key findings</p><ul className="list-disc space-y-0.5 pl-5 text-slate-700">{s.findings.map((f) => <li key={f}>{f}</li>)}</ul></div>}
          {isAdmin && (
            <div>
              <p className="mb-1 font-semibold text-slate-900">Email deliveries</p>
              <SimpleTable rows={data.deliveries} empty="This report has not been emailed." columns={[
                { key: 'batch', label: 'Batch', align: 'right' }, { key: 'recipient', label: 'Recipient', render: (d) => `${d.recipient} (${d.recipientType})` },
                { key: 'status', label: 'Status', render: (d) => <Badge tone={DELIVERY[d.status][1]}>{DELIVERY[d.status][0]}</Badge> },
                { key: 'attempts', label: 'Attempts', align: 'right' }, { key: 'lastAttemptAt', label: 'Last attempt', render: (d) => when(d.lastAttemptAt) },
                { key: 'error', label: 'Failure reason', render: (d) => <span className="text-xs text-red-700">{d.error ?? ''}</span> },
              ]} />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function ResendDialog({ report, onClose, onDone }) {
  const toast = useToast();
  const { data } = useAsync((signal) => reportsApi.settings({ signal }), []);
  const [recipients, setRecipients] = useState({ to: report.recipients?.to ?? [], cc: report.recipients?.cc ?? [], bcc: report.recipients?.bcc ?? [] });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await reportsApi.send(report.id, recipients);
      toast.success('Report submitted for email delivery.');
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Email sending failed. Please retry.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} size="lg" title="Send report by email" description={`${report.name} · ${fmtPeriod(report.period)}`}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button leftIcon={Mail} onClick={send} loading={busy} disabled={!Object.values(recipients).flat().length}>Send</Button></>}>
      <RecipientPicker value={recipients} onChange={setRecipients} allowed={data?.allowedRecipients ?? []} />
    </Modal>
  );
}

function DeliveryLogs() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useAsync((signal) => reportsApi.deliveryLogs({ status, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [status, page]);
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 p-4">
        <Select className="w-56" aria-label="Delivery status" placeholder="All delivery statuses" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}
          options={Object.entries(DELIVERY).map(([value, [label]]) => ({ value, label }))} />
      </div>
      {error ? <ErrorState compact message={getErrorMessage(error)} onRetry={reload} /> : loading && !data ? <Skeleton className="m-4 h-40" /> : (
        <SimpleTable rows={data?.items ?? []} empty="No email deliveries yet." columns={[
          { key: 'reportName', label: 'Report', render: (d) => `#${d.reportId} · ${d.reportName}` },
          { key: 'recipient', label: 'Recipient', render: (d) => `${d.recipient} (${d.recipientType})` },
          { key: 'status', label: 'Status', render: (d) => <Badge tone={DELIVERY[d.status][1]}>{DELIVERY[d.status][0]}</Badge> },
          { key: 'attempts', label: 'Attempts', align: 'right' },
          { key: 'lastAttemptAt', label: 'Last attempt', render: (d) => when(d.lastAttemptAt) },
          { key: 'providerMessageId', label: 'Provider message ID', render: (d) => <span className="font-mono text-xs">{d.providerMessageId ?? '—'}</span> },
          { key: 'error', label: 'Failure reason', render: (d) => <span className="text-xs text-red-700">{d.error ?? ''}</span> },
        ]} />
      )}
      {data?.meta?.total > 0 && <div className="border-t border-slate-100 p-4"><Pagination page={data.meta.page} pageSize={data.meta.pageSize} total={data.meta.total} onPageChange={setPage} /></div>}
      <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">“Accepted by mail server” means the SMTP server took the message; it does not confirm inbox delivery.</p>
    </Card>
  );
}
