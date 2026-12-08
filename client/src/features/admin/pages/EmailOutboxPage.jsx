import { useState } from 'react';
import { MailCheck, MailWarning, MailX, Mails, RotateCw } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { ROLE_META } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDateTime } from '@/utils/format.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  sent: { label: 'Sent', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  skipped: { label: 'Skipped', tone: 'gray' },
};
const TYPES = [
  { value: 'complaint.new', label: 'New complaint' },
  { value: 'complaint.emergency', label: 'Emergency complaint' },
  { value: 'complaint.high_priority', label: 'High-priority complaint' },
  { value: 'complaint.supervisor_assigned', label: 'Routed to supervisor' },
  { value: 'complaint.assigned_to_you', label: 'Assigned to staff' },
  { value: 'complaint.awaiting_review', label: 'Pending verification' },
  { value: 'complaint.resolved', label: 'Resolved' },
  { value: 'complaint.reopened', label: 'Reopened' },
  { value: 'complaint.escalated', label: 'Escalated' },
  { value: 'complaint.overdue', label: 'Overdue' },
  { value: 'complaint.closed', label: 'Closed' },
  { value: 'outpass.awaiting_approval', label: 'Outpass: approval needed' },
  { value: 'outpass.progress', label: 'Outpass: stage approved' },
  { value: 'outpass.approved', label: 'Outpass: finally approved' },
  { value: 'outpass.rejected', label: 'Outpass: rejected' },
  { value: 'outpass.warden_informed', label: 'Outpass: warden informed' },
  { value: 'outpass.generated', label: 'Outpass: generated' },
  { value: 'outpass.cancelled', label: 'Outpass: cancelled' },
  { value: 'outpass.revoked', label: 'Outpass: revoked' },
];

/**
 * Notification email outbox: every queued email with status, attempts and the
 * last error. Message bodies and SMTP settings are never shown here.
 */
export default function EmailOutboxPage() {
  useDocumentTitle('Email outbox');
  const toast = useToast();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['status', 'type', 'search', 'from', 'to']);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.emailDeliveries.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(null);
  const summary = data?.summary;

  const retry = async (id) => {
    setBusy(id);
    try {
      await adminApi.emailDeliveries.retry(id);
      toast.success('Email queued for another attempt.');
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const retryAll = async () => {
    setBusy('all');
    try {
      const result = await adminApi.emailDeliveries.retryFailed();
      toast.success(`${result?.requeued ?? 0} failed email(s) queued again.`);
      setConfirmAll(false);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const columns = [
    {
      key: 'recipient',
      header: 'Recipient',
      primary: true,
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{row.recipient.fullName}</p>
          <p className="truncate text-xs text-slate-500">
            {row.recipient.email} · {ROLE_META[row.recipient.role]?.short ?? row.recipient.role}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'Notification',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-sm text-slate-800">{row.subject}</p>
          <p className="text-xs text-slate-500">
            {row.type}
            {row.ticketId && <span className="font-mono"> · {row.ticketId}</span>}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div>
          <Badge tone={STATUS[row.status]?.tone ?? 'gray'}>{STATUS[row.status]?.label ?? row.status}</Badge>
          {row.lastError && (
            <p className="mt-0.5 max-w-xs truncate text-xs text-red-600" title={row.lastError}>
              {row.lastError}
            </p>
          )}
        </div>
      ),
    },
    { key: 'attempts', header: 'Attempts', hideOnMobile: true, render: (row) => row.attempts },
    { key: 'when', header: 'Queued / sent', hideOnMobile: true, render: (row) => formatDateTime(row.sentAt ?? row.createdAt) },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        (row.status === 'failed' || row.status === 'skipped') && (
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" leftIcon={RotateCw} loading={busy === row.id} onClick={() => retry(row.id)}>
              Retry
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Email outbox"
        description="Delivery status of notification emails. Failed emails retry automatically with back-off; you can also retry them here."
        actions={
          <Button variant="secondary" leftIcon={RotateCw} disabled={!summary?.failed} onClick={() => setConfirmAll(true)}>
            Retry all failed
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Sent" value={summary?.sent} icon={MailCheck} tone="green" loading={loading} to="?status=sent" />
        <StatCard label="Pending" value={summary?.pending} icon={Mails} tone="amber" loading={loading} to="?status=pending" />
        <StatCard label="Failed" value={summary?.failed} icon={MailX} tone="red" loading={loading} to="?status=failed" highlight={summary?.failed > 0} />
        <StatCard label="Skipped" value={summary?.skipped} icon={MailWarning} tone="gray" loading={loading} to="?status=skipped" hint="No address or test domain" />
      </div>
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-64" value={filters.search} onSearch={(search) => update({ search })} placeholder="Recipient, email, subject…" />
        <FilterSelect label="Status" allLabel="Any status" value={filters.status} onChange={(status) => update({ status })} options={Object.entries(STATUS).map(([value, meta]) => ({ value, label: meta.label }))} />
        <FilterSelect label="Type" allLabel="Any type" value={filters.type} onChange={(type) => update({ type })} options={TYPES} />
        <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
        <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} empty={{ icon: Mails, title: activeCount ? 'No emails match these filters' : 'No emails queued yet' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {confirmAll && (
        <ConfirmDialog
          open
          tone="primary"
          title="Retry all failed emails?"
          message={`${summary?.failed ?? 0} failed email(s) go back into the queue. Each is still sent at most once.`}
          confirmLabel="Retry all"
          loading={busy === 'all'}
          onClose={() => setConfirmAll(false)}
          onConfirm={retryAll}
        />
      )}
    </>
  );
}
