import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ShieldBan, ShieldCheck, UserRoundSearch } from 'lucide-react';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import FormField from '@/components/ui/FormField.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Select from '@/components/ui/Select.jsx';
import StatCard from '@/components/dashboard/StatCard.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { LIMIT_STATUS } from '@/constants/complaints.js';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { toOptions, useLookups } from '@/features/admin/hooks/useLookups.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { downloadBlob } from '@/utils/csv.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDate, formatRelative } from '@/utils/format.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const REVIEW_STATUS = {
  reviewed: 'Reviewed',
  no_action: 'No action needed',
  follow_up: 'Follow-up required',
  genuine_issue: 'Genuine recurring issue',
};
const PERIODS = [
  { value: 'daily', label: 'Today' },
  { value: 'weekly', label: 'This week' },
  { value: 'monthly', label: 'This month' },
  { value: 'custom', label: 'Custom range' },
];

/**
 * Complaint-limit monitoring for admins and wardens (wardens see their own
 * hostels only). Alerts and reviews only: restricting a student is a separate,
 * admin-only action that works only when the restriction policy is enabled.
 */
export default function ComplaintLimitsPage() {
  useDocumentTitle('Complaint limits');
  const toast = useToast();
  const { api, base, isAdmin } = useConsole();
  const lookups = useLookups();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['period', 'from', 'to', 'hostelId', 'blockId', 'categoryId', 'search', 'status', 'sort']);
  const ready = filters.period !== 'custom' || (filters.from && filters.to);
  const { data, loading, error, reload } = useAsync(
    (signal) => (ready ? api.limits.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }) : Promise.resolve(null)),
    [queryKey, api, ready],
  );
  const [dialog, setDialog] = useState(null);
  const [exporting, setExporting] = useState(false);
  const blocks = lookups.data?.hostels.find((hostel) => String(hostel.id) === filters.hostelId)?.blocks ?? [];
  const summary = data?.summary;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const blob = await api.limits.exportCsv(filters);
      downloadBlob(blob, `complaint-limits-${data?.period.start ?? 'export'}-to-${data?.period.end ?? ''}.csv`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      render: (row) => (
        <div className="min-w-0">
          <Link to={`${base}/students/${row.student.id}`} className="font-semibold text-slate-900 hover:text-brand-700" onClick={(event) => event.stopPropagation()}>
            {row.student.fullName}
          </Link>
          <p className="font-mono text-xs text-slate-500">{row.student.registerNumber}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Room',
      render: (row) => (row.location ? `${row.location.hostel.code} · ${row.location.block.name} · ${row.location.roomNumber}` : '—'),
    },
    {
      key: 'count',
      header: 'Complaints / limit',
      render: (row) => (
        <span className="tabular-nums">
          <span className="font-semibold text-slate-900">{row.count}</span>
          <span className="text-slate-500"> / {row.limit ?? '—'}</span>
          {row.excess > 0 && <span className="ml-1 text-xs font-semibold text-red-600">+{row.excess}</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={LIMIT_STATUS[row.status]?.tone ?? 'gray'}>{LIMIT_STATUS[row.status]?.label ?? row.status}</Badge>
          {row.student.complaintRestricted && <Badge tone="red">Restricted</Badge>}
        </div>
      ),
    },
    {
      key: 'breakdown',
      header: 'Open · done · reopened · duplicates',
      hideOnMobile: true,
      render: (row) => (
        <span className="tabular-nums text-slate-600">
          {row.openComplaints} · {row.resolvedComplaints} · {row.reopenedComplaints} · {row.duplicateComplaints}
        </span>
      ),
    },
    { key: 'latest', header: 'Latest', hideOnMobile: true, render: (row) => formatRelative(row.latestComplaintAt) },
    {
      key: 'review',
      header: 'Review',
      render: (row) =>
        row.review ? (
          <span className="text-sm" title={row.review.notes ?? ''}>
            {REVIEW_STATUS[row.review.status] ?? row.review.status}
            <span className="block text-xs text-slate-500">{row.review.reviewedBy}</span>
          </span>
        ) : (
          <span className="text-slate-400">Not reviewed</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="flex flex-wrap justify-end gap-1" onClick={(event) => event.stopPropagation()}>
          <Button size="sm" variant="secondary" onClick={() => setDialog({ type: 'review', row })}>
            Review
          </Button>
          {isAdmin &&
            (row.student.complaintRestricted ? (
              <Button size="sm" variant="ghost" leftIcon={ShieldCheck} onClick={() => setDialog({ type: 'unrestrict', row })}>
                Lift
              </Button>
            ) : (
              data?.settings.enforcementEnabled &&
              row.status === 'exceeded' && (
                <Button size="sm" variant="ghost" leftIcon={ShieldBan} onClick={() => setDialog({ type: 'restrict', row })}>
                  Restrict
                </Button>
              )
            ))}
        </div>
      ),
    },
  ];

  const finish = (message) => {
    setDialog(null);
    toast.success(message);
    reload();
  };

  return (
    <>
      <PageHeader
        title="Complaint limits"
        description="Students with many complaints in a period. These alerts help you follow up; students are never blocked automatically."
        actions={
          <Button variant="secondary" leftIcon={Download} onClick={exportCsv} loading={exporting} disabled={!data}>
            Export CSV
          </Button>
        }
      />

      {data && !data.settings.monitoringEnabled && (
        <Alert tone="info" className="mb-4" title="Monitoring is turned off">
          {isAdmin ? 'Turn it on under Settings → Complaint limits.' : 'Ask the admin to turn it on.'} Counts are still shown for reference.
        </Alert>
      )}
      {data && (
        <p className="mb-4 text-sm text-slate-600">
          Period: <span className="font-medium text-slate-800">{formatDate(data.period.start)} – {formatDate(data.period.end)}</span>
          {data.settings.limit ? ` · default ${data.period.limitPeriod} limit ${data.settings.limit}` : ''}
          {data.settings.countReopened ? ' · reopens count' : ''}
          {data.settings.includeClosed ? '' : ' · open complaints only'}
          {isAdmin && (data.settings.enforcementEnabled ? ' · restriction policy enabled' : ' · restriction policy off')}
        </p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Students with complaints" value={summary?.students} icon={UserRoundSearch} tone="brand" loading={loading} />
        <StatCard label="Near limit" value={summary?.nearLimit} icon={UserRoundSearch} tone="amber" loading={loading} />
        <StatCard label="At limit" value={summary?.atLimit} icon={UserRoundSearch} tone="orange" loading={loading} />
        <StatCard label="Exceeded" value={summary?.exceeded} icon={UserRoundSearch} tone="red" loading={loading} highlight={summary?.exceeded > 0} />
      </div>

      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-64" value={filters.search} onSearch={(search) => update({ search })} placeholder="Name or register no.…" />
        <FilterSelect label="Period" allLabel="Default period" value={filters.period} onChange={(period) => update({ period })} options={PERIODS} />
        {filters.period === 'custom' && (
          <>
            <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
            <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
          </>
        )}
        <FilterSelect
          label="Status"
          allLabel="Any status"
          value={filters.status}
          onChange={(status) => update({ status })}
          options={Object.entries(LIMIT_STATUS).map(([value, meta]) => ({ value, label: meta.label }))}
        />
        <FilterSelect label="Hostel" allLabel="All hostels" value={filters.hostelId} onChange={(hostelId) => update({ hostelId, blockId: '' })} options={toOptions(lookups.data?.hostels)} />
        <FilterSelect label="Block" allLabel="All blocks" value={filters.blockId} onChange={(blockId) => update({ blockId })} options={toOptions(blocks)} disabled={!filters.hostelId} />
        <FilterSelect label="Category" allLabel="All categories" value={filters.categoryId} onChange={(categoryId) => update({ categoryId })} options={toOptions(lookups.data?.categories)} />
        <FilterSelect
          label="Sort"
          allLabel="Most complaints"
          value={filters.sort}
          onChange={(sort) => update({ sort })}
          options={[
            { value: 'excess', label: 'Most over limit' },
            { value: 'count_asc', label: 'Fewest complaints' },
            { value: 'latest', label: 'Latest complaint' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </FilterBar>

      {!ready && <Alert tone="info" className="mb-4">Choose both dates for a custom range.</Alert>}

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={data?.items}
          rowKey={(row) => row.student.id}
          loading={loading}
          error={error}
          onRetry={reload}
          empty={{ icon: UserRoundSearch, title: activeCount ? 'No students match these filters' : 'No complaints in this period' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}

      {dialog?.type === 'review' && (
        <EntityFormModal
          open
          onClose={() => setDialog(null)}
          title={`Review ${dialog.row.student.fullName}`}
          description={`${dialog.row.count} complaint(s) against a limit of ${dialog.row.limit ?? '—'} for ${formatDate(data.period.start)} – ${formatDate(data.period.end)}.`}
          initialValues={{ status: dialog.row.review?.status ?? 'reviewed', notes: dialog.row.review?.notes ?? '' }}
          submitLabel="Save review"
          onSubmit={async (values) => {
            await api.limits.review(dialog.row.student.id, {
              periodStart: data.period.start,
              periodEnd: data.period.end,
              count: dialog.row.count,
              limit: dialog.row.limit ?? data.settings.limit ?? 1,
              status: values.status,
              notes: values.notes || undefined,
            });
            finish('Review saved.');
          }}
        >
          {({ values, set, errors }) => (
            <div className="space-y-4">
              <FormField label="Outcome" htmlFor="limit-review-status" error={errors.status}>
                <Select id="limit-review-status" value={values.status} onChange={set('status')} options={Object.entries(REVIEW_STATUS).map(([value, label]) => ({ value, label }))} />
              </FormField>
              <FormField label="Notes" htmlFor="limit-review-notes" error={errors.notes}>
                <Textarea id="limit-review-notes" rows={3} value={values.notes} onChange={set('notes')} placeholder="What you found, and any follow-up" />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}
      {dialog?.type === 'restrict' && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={`Restrict ${dialog.row.student.fullName}?`}
          description="Under the approved policy, the student cannot raise new non-emergency complaints until the restriction is lifted. Emergency complaints are always accepted."
          tone="danger"
          confirmLabel="Restrict"
          onSubmit={async (reason) => {
            await api.limits.restrict(dialog.row.student.id, reason);
            finish('Complaint submission restricted.');
          }}
        />
      )}
      {dialog?.type === 'unrestrict' && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={`Lift the restriction for ${dialog.row.student.fullName}?`}
          confirmLabel="Lift restriction"
          onSubmit={async (reason) => {
            await api.limits.unrestrict(dialog.row.student.id, reason);
            finish('Restriction lifted.');
          }}
        />
      )}
    </>
  );
}
