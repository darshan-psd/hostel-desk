import { useState } from 'react';
import { CalendarRange, Download, Eye, FileBarChart, Mail, Plus, RotateCw, Trash2, UserRoundPlus } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Select from '@/components/ui/Select.jsx';
import Switch from '@/components/ui/Switch.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { downloadBlob } from '@/utils/csv.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { formatDateTime } from '@/utils/format.js';
import EntityFormModal from '../components/EntityFormModal.jsx';
import ReportView from '../components/ReportView.jsx';
import { useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const STATUS_TONES = { ready: 'green', generating: 'blue', failed: 'red', pending: 'amber', sent: 'green', skipped: 'gray' };

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function lastMonth() {
  const now = new Date();
  return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
}

function useDownload() {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const download = async (id, format) => {
    setBusy(`${id}:${format}`);
    try {
      const { blob, filename } = await adminApi.monthlyReports.download(id, format);
      downloadBlob(blob, filename);
    } catch (err) {
      toast.error(getErrorMessage(err, 'The download failed. Please try again.'));
    } finally {
      setBusy(null);
    }
  };
  return { busy, download };
}

/**
 * Monthly reports: generated automatically on the 1st (Asia/Kolkata) for the
 * previous month and emailed once to admins and the configured recipients;
 * admins can also preview or generate any range and download PDF / CSV.
 */
export default function MonthlyReportsPage() {
  useDocumentTitle('Monthly reports');
  const toast = useToast();
  const lookups = useLookups();
  const [tab, setTab] = useState('reports');
  const [page, setPage] = useState(1);
  const reports = useAsync((signal) => adminApi.monthlyReports.list({ page, pageSize: PAGE_SIZE }, { signal }), [page]);
  const recipients = useAsync((signal) => adminApi.monthlyReports.recipients.list({ signal }), []);
  const [range, setRange] = useState(() => ({ ...lastMonth(), hostelId: '', sendEmail: false }));
  const [rangeErrors, setRangeErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [working, setWorking] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [dialog, setDialog] = useState(null);
  const { busy: downloading, download } = useDownload();

  const body = () => ({ from: range.from, to: range.to, hostelId: range.hostelId ? Number(range.hostelId) : undefined });
  const run = async (kind) => {
    setWorking(kind);
    setRangeErrors({});
    try {
      if (kind === 'preview') {
        setPreview(await adminApi.monthlyReports.preview(body()));
      } else {
        const report = await adminApi.monthlyReports.generate({ ...body(), sendEmail: range.sendEmail });
        toast.success(`Report for ${report.periodLabel} generated${range.sendEmail ? ' and queued for email' : ''}.`);
        setPreview(null);
        setPage(1);
        reports.reload();
        setOpenId(report.id);
      }
    } catch (err) {
      setRangeErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setWorking(null);
    }
  };

  const columns = [
    {
      key: 'period',
      header: 'Period',
      primary: true,
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">{row.periodLabel}</p>
          <p className="text-xs text-slate-500">{row.hostel ? row.hostel.name : 'All hostels'}</p>
        </div>
      ),
    },
    { key: 'trigger', header: 'Source', render: (row) => (row.trigger === 'scheduled' ? <Badge tone="indigo">Scheduled</Badge> : <Badge>Manual · {row.generatedBy ?? '—'}</Badge>) },
    { key: 'status', header: 'Status', render: (row) => <Badge tone={STATUS_TONES[row.status] ?? 'gray'}>{row.status}</Badge> },
    {
      key: 'summary',
      header: 'New · resolved · open at end',
      hideOnMobile: true,
      render: (row) => (row.summary ? `${row.summary.newComplaints} · ${row.summary.resolved} · ${row.summary.openAtEnd}` : '—'),
    },
    {
      key: 'email',
      header: 'Email',
      hideOnMobile: true,
      render: (row) =>
        row.deliveries && (row.deliveries.sent || row.deliveries.pending || row.deliveries.failed) ? (
          <span className="text-sm">
            {row.deliveries.sent} sent
            {row.deliveries.pending > 0 && `, ${row.deliveries.pending} pending`}
            {row.deliveries.failed > 0 && <span className="text-red-600">, {row.deliveries.failed} failed</span>}
          </span>
        ) : (
          <span className="text-slate-400">Not emailed</span>
        ),
    },
    { key: 'generatedAt', header: 'Generated', hideOnMobile: true, render: (row) => formatDateTime(row.generatedAt) },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        row.status === 'ready' && (
          <div className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button size="sm" variant="ghost" leftIcon={Download} loading={downloading === `${row.id}:pdf`} onClick={() => download(row.id, 'pdf')}>
              PDF
            </Button>
            <Button size="sm" variant="ghost" leftIcon={Download} loading={downloading === `${row.id}:csv`} onClick={() => download(row.id, 'csv')}>
              CSV
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Monthly reports"
        description="Generated automatically on the 1st of every month for the previous month and emailed to the admins and management recipients. You can also preview or generate any range."
      />

      <Tabs
        className="mb-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'reports', label: 'Reports' },
          { value: 'recipients', label: 'Email recipients', count: recipients.data?.length },
        ]}
      />

      {tab === 'reports' && (
        <>
          <Card className="mb-6">
            <CardHeader title="Preview or generate" description="Defaults to last month. A manual report never replaces the scheduled one." icon={CalendarRange} />
            <CardBody>
              <div className="grid items-start gap-4 sm:grid-cols-3">
                <FormField label="From" htmlFor="mr-from" error={rangeErrors.from}>
                  <Input id="mr-from" type="date" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} />
                </FormField>
                <FormField label="To" htmlFor="mr-to" error={rangeErrors.to}>
                  <Input id="mr-to" type="date" value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} />
                </FormField>
                <FormField label="Hostel" htmlFor="mr-hostel">
                  <Select
                    id="mr-hostel"
                    value={range.hostelId}
                    onChange={(event) => setRange({ ...range, hostelId: event.target.value })}
                    placeholder="All hostels"
                    options={(lookups.data?.hostels ?? []).map((hostel) => ({ value: String(hostel.id), label: hostel.name }))}
                  />
                </FormField>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <label className="flex h-10 items-center gap-2 text-sm text-slate-700">
                  <Switch checked={range.sendEmail} onChange={(sendEmail) => setRange({ ...range, sendEmail })} label="Email after generating" size="sm" />
                  Email after generating
                </label>
                <div className="flex gap-2">
                  <Button variant="secondary" leftIcon={Eye} loading={working === 'preview'} disabled={Boolean(working)} onClick={() => run('preview')}>
                    Preview
                  </Button>
                  <Button leftIcon={Plus} loading={working === 'generate'} disabled={Boolean(working)} onClick={() => run('generate')}>
                    Generate
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>

          {preview && (
            <Card className="mb-6">
              <CardHeader
                title={`Preview: ${preview.period.start} to ${preview.period.end}`}
                description="Not saved. Generate the report to store, download or email it."
                action={
                  <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
                    Close preview
                  </Button>
                }
              />
              <CardBody>
                <ReportView report={preview} />
              </CardBody>
            </Card>
          )}

          <Card className="overflow-hidden">
            <DataTable
              columns={columns}
              data={reports.data?.items}
              loading={reports.loading}
              error={reports.error}
              onRetry={reports.reload}
              onRowClick={(row) => setOpenId(row.id)}
              empty={{ icon: FileBarChart, title: 'No reports yet', description: 'The first scheduled report is generated on the 1st of next month, or generate one above.' }}
            />
          </Card>
          {reports.data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={reports.data.meta.total} onPageChange={setPage} />}
        </>
      )}

      {tab === 'recipients' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Management recipients"
            description="Reports go to every active admin plus these addresses. Each recipient receives a report once per send."
            action={
              <Button size="sm" leftIcon={UserRoundPlus} onClick={() => setDialog({ type: 'recipient' })}>
                Add recipient
              </Button>
            }
          />
          <DataTable
            columns={[
              {
                key: 'name',
                header: 'Recipient',
                primary: true,
                render: (row) => (
                  <div>
                    <p className="font-semibold text-slate-900">{row.fullName}</p>
                    <p className="text-xs text-slate-500">{row.email}</p>
                  </div>
                ),
              },
              { key: 'designation', header: 'Designation', render: (row) => row.designation ?? '—' },
              { key: 'status', header: 'Status', render: (row) => <Badge tone={row.isActive ? 'green' : 'gray'}>{row.isActive ? 'Active' : 'Paused'}</Badge> },
              {
                key: 'actions',
                header: '',
                render: (row) => (
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setDialog({ type: 'recipient', item: row })}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" leftIcon={Trash2} aria-label={`Remove ${row.fullName}`} onClick={() => setDialog({ type: 'removeRecipient', item: row })} />
                  </div>
                ),
              },
            ]}
            data={recipients.data}
            loading={recipients.loading}
            error={recipients.error}
            onRetry={recipients.reload}
            empty={{ icon: Mail, title: 'No extra recipients', description: 'Active admins always receive the report.' }}
          />
        </Card>
      )}

      {openId && <ReportDialog id={openId} onClose={() => setOpenId(null)} onChanged={reports.reload} download={download} downloading={downloading} />}

      {dialog?.type === 'recipient' && (
        <EntityFormModal
          open
          onClose={() => setDialog(null)}
          title={dialog.item ? 'Edit recipient' : 'Add recipient'}
          initialValues={{ fullName: dialog.item?.fullName ?? '', email: dialog.item?.email ?? '', designation: dialog.item?.designation ?? '', isActive: dialog.item?.isActive ?? true }}
          validate={(values) => {
            const errors = {};
            if (values.fullName.trim().length < 2) errors.fullName = 'Enter the name';
            if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) errors.email = 'Enter a valid email address';
            return errors;
          }}
          onSubmit={async (values) => {
            const payload = { fullName: values.fullName.trim(), email: values.email.trim(), designation: values.designation.trim() || (dialog.item ? null : undefined), isActive: values.isActive };
            if (dialog.item) await adminApi.monthlyReports.recipients.update(dialog.item.id, payload);
            else await adminApi.monthlyReports.recipients.create(payload);
            toast.success(dialog.item ? 'Recipient updated.' : 'Recipient added.');
            setDialog(null);
            recipients.reload();
          }}
        >
          {({ values, set, errors }) => (
            <div className="space-y-4">
              <FormField label="Name" htmlFor="rc-name" required error={errors.fullName}>
                <Input id="rc-name" value={values.fullName} onChange={set('fullName')} />
              </FormField>
              <FormField label="Email" htmlFor="rc-email" required error={errors.email}>
                <Input id="rc-email" type="email" value={values.email} onChange={set('email')} />
              </FormField>
              <FormField label="Designation" htmlFor="rc-designation" error={errors.designation}>
                <Input id="rc-designation" value={values.designation} onChange={set('designation')} placeholder="e.g. Dean of Students" />
              </FormField>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>Receives reports</span>
                <Switch checked={values.isActive} onChange={set('isActive')} label="Receives reports" />
              </div>
            </div>
          )}
        </EntityFormModal>
      )}
      {dialog?.type === 'removeRecipient' && (
        <ConfirmDialog
          open
          title={`Remove ${dialog.item.fullName}?`}
          message="They will no longer receive monthly reports. Past delivery history is kept."
          confirmLabel="Remove"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            try {
              await adminApi.monthlyReports.recipients.remove(dialog.item.id);
              toast.success('Recipient removed.');
              setDialog(null);
              recipients.reload();
            } catch (err) {
              toast.error(getErrorMessage(err));
            }
          }}
        />
      )}
    </>
  );
}

function ReportDialog({ id, onClose, onChanged, download, downloading }) {
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.monthlyReports.get(id, { signal }), [id]);
  const [sending, setSending] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);

  const email = async () => {
    setSending(true);
    try {
      const result = await adminApi.monthlyReports.email(id);
      toast.success(`Report queued for ${result.queued} recipient(s).`);
      setConfirmEmail(false);
      reload();
      onChanged();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };
  const retry = async (deliveryId) => {
    try {
      await adminApi.monthlyReports.retryDelivery(id, deliveryId);
      toast.success('Delivery queued for another attempt.');
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal open onClose={onClose} size="xl" title={data ? `Monthly report · ${data.periodLabel}` : 'Monthly report'} description={data ? `${data.hostel?.name ?? 'All hostels'} · ${data.trigger === 'scheduled' ? 'Scheduled' : `Generated by ${data.generatedBy ?? '—'}`} · ${formatDateTime(data.generatedAt)}` : undefined}>
      {loading && !data ? (
        <PageLoader label="Loading report…" />
      ) : error ? (
        <Alert tone="error">{getErrorMessage(error)}</Alert>
      ) : (
        <div className="space-y-6">
          {data.status === 'failed' && (
            <Alert tone="error" title="Generation failed">
              {data.error ?? 'Unknown error.'} The scheduled job retries automatically; you can also generate the range manually.
            </Alert>
          )}
          {data.status === 'ready' && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" leftIcon={Download} loading={downloading === `${id}:pdf`} onClick={() => download(id, 'pdf')}>
                Download PDF
              </Button>
              <Button variant="secondary" leftIcon={Download} loading={downloading === `${id}:csv`} onClick={() => download(id, 'csv')}>
                Download CSV
              </Button>
              <Button leftIcon={Mail} onClick={() => setConfirmEmail(true)}>
                {data.deliveryHistory.length ? 'Email again' : 'Email report'}
              </Button>
            </div>
          )}

          {data.data && <ReportView report={data.data} />}

          <Card>
            <CardHeader title="Email delivery" description="Each send is a separate batch; a recipient never receives the same batch twice." />
            <CardBody>
              {data.deliveryHistory.length ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {data.deliveryHistory.map((delivery) => (
                    <li key={delivery.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800">
                          {delivery.recipient.name ?? delivery.recipient.email} <span className="text-xs font-normal text-slate-500">{delivery.recipient.email}</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          Batch {delivery.batch} · requested by {delivery.requestedBy} · {formatDateTime(delivery.sentAt ?? delivery.createdAt)} · {delivery.attempts} attempt(s)
                        </p>
                        {delivery.lastError && <p className="text-xs text-red-600">{delivery.lastError}</p>}
                      </div>
                      <span className="flex items-center gap-2">
                        <Badge tone={STATUS_TONES[delivery.status] ?? 'gray'}>{delivery.status}</Badge>
                        {delivery.status === 'failed' && (
                          <Button size="sm" variant="ghost" leftIcon={RotateCw} onClick={() => retry(delivery.id)}>
                            Retry
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">Not emailed yet.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Download history" />
            <CardBody>
              {data.downloadHistory.length ? (
                <ul className="space-y-1 text-sm text-slate-600">
                  {data.downloadHistory.map((entry) => (
                    <li key={entry.id}>
                      {entry.format.toUpperCase()} · {entry.by ?? 'Unknown'} · {formatDateTime(entry.at)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">Not downloaded yet.</p>
              )}
            </CardBody>
          </Card>
        </div>
      )}
      {confirmEmail && (
        <ConfirmDialog
          open
          tone="primary"
          title="Email this report?"
          message="The PDF and CSV are sent to every active admin and management recipient as a new batch."
          confirmLabel="Send"
          loading={sending}
          onClose={() => setConfirmEmail(false)}
          onConfirm={email}
        />
      )}
    </Modal>
  );
}
