import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, UserMinus, X } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { ACADEMIC_STATUS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDateTime } from '@/utils/format.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const STATUS_TONES = { pending: 'amber', approved: 'green', rejected: 'gray' };

/** Wardens recommend deactivating a student; the admin approves (account deactivated) or rejects. */
export default function DeactivationRequestsPage() {
  useDocumentTitle('Deactivation requests');
  const toast = useToast();
  const { filters, page, update, setPage, queryKey } = useFilters(['status']);
  const status = filters.status || 'pending';
  const { data, loading, error, reload } = useAsync((signal) => adminApi.deactivationRequests.list({ status, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const [dialog, setDialog] = useState(null);

  const columns = [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      render: (row) => (
        <div>
          <Link to={`/admin/students/${row.student.id}`} className="font-semibold text-slate-900 hover:text-brand-700">
            {row.student.fullName}
          </Link>
          <p className="font-mono text-xs text-slate-500">{row.student.registerNumber}</p>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => (
        <div className="max-w-md">
          <p className="text-sm text-slate-700">{row.reason}</p>
          {row.academicStatus && <p className="text-xs text-slate-500">Proposed status: {ACADEMIC_STATUS[row.academicStatus]?.label ?? row.academicStatus}</p>}
        </div>
      ),
    },
    {
      key: 'requested',
      header: 'Recommended by',
      render: (row) => (
        <div className="text-sm">
          {row.requestedBy}
          <p className="text-xs text-slate-500">{formatDateTime(row.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div>
          <Badge tone={STATUS_TONES[row.status] ?? 'gray'}>{row.status}</Badge>
          {row.decidedBy && (
            <p className="mt-0.5 text-xs text-slate-500">
              {row.decidedBy} · {formatDateTime(row.decidedAt)}
            </p>
          )}
          {row.decisionNote && <p className="text-xs text-slate-500">“{row.decisionNote}”</p>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        row.status === 'pending' && (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="success" leftIcon={Check} onClick={() => setDialog({ decision: 'approve', row })}>
              Approve
            </Button>
            <Button size="sm" variant="ghost" leftIcon={X} onClick={() => setDialog({ decision: 'reject', row })}>
              Reject
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Deactivation requests" description="Recommendations from wardens. Approving deactivates the student's account; their records are kept." />
      <Tabs
        className="mb-4"
        value={status}
        onChange={(value) => update({ status: value === 'pending' ? '' : value })}
        tabs={[
          { value: 'pending', label: 'Pending' },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'all', label: 'All' },
        ]}
      />
      <Card className="overflow-hidden">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} empty={{ icon: UserMinus, title: status === 'pending' ? 'No pending requests' : 'No requests' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {dialog && (
        <ReasonDialog
          open
          onClose={() => setDialog(null)}
          title={dialog.decision === 'approve' ? `Deactivate ${dialog.row.student.fullName}?` : 'Reject this recommendation?'}
          description={dialog.decision === 'approve' ? 'The account is deactivated now and the bed is freed. It can be reactivated later from the student page.' : 'The student stays active. The warden sees your note.'}
          label="Note"
          required={false}
          fieldName="note"
          tone={dialog.decision === 'approve' ? 'danger' : 'primary'}
          confirmLabel={dialog.decision === 'approve' ? 'Approve & deactivate' : 'Reject'}
          onSubmit={async (note) => {
            await adminApi.deactivationRequests.decide(dialog.row.id, { decision: dialog.decision, note: note || undefined });
            toast.success(dialog.decision === 'approve' ? 'Student account deactivated successfully. Previous complaint records have been preserved.' : 'Request rejected.');
            setDialog(null);
            reload();
          }}
        />
      )}
    </>
  );
}
