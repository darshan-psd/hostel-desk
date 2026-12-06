import { ShieldCheck } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { ROLE_META } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatDateTime } from '@/utils/format.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const REASONS = {
  success: 'Signed in',
  bad_password: 'Wrong password',
  unknown_identifier: 'Unknown ID',
  locked: 'Account locked',
  inactive: 'Account inactive',
};

/** Sign-in attempts (successful and failed) for security review. Passwords are never recorded. */
export default function LoginActivityPage() {
  useDocumentTitle('Login activity');
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'success', 'from', 'to']);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.loginAttempts({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);

  const columns = [
    { key: 'when', header: 'When', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'who',
      header: 'Account',
      primary: true,
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.user?.fullName ?? <span className="text-slate-500">No matching account</span>}</p>
          <p className="truncate font-mono text-xs text-slate-500">
            {row.identifier}
            {row.user && ` · ${ROLE_META[row.user.role]?.short ?? row.user.role}`}
          </p>
        </div>
      ),
    },
    { key: 'result', header: 'Result', render: (row) => <Badge tone={row.success ? 'green' : 'red'}>{REASONS[row.reason] ?? row.reason ?? (row.success ? 'Signed in' : 'Failed')}</Badge> },
    { key: 'ip', header: 'IP address', hideOnMobile: true, render: (row) => <span className="font-mono text-xs">{row.ip ?? '—'}</span> },
    {
      key: 'agent',
      header: 'Device',
      hideOnMobile: true,
      render: (row) => (
        <span className="block max-w-xs truncate text-xs text-slate-500" title={row.userAgent ?? ''}>
          {row.userAgent ?? '—'}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Login activity" description="Every sign-in attempt by any user, newest first. Repeated failures lock an account temporarily." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-64" value={filters.search} onSearch={(search) => update({ search })} placeholder="ID, email or name…" />
        <FilterSelect
          label="Result"
          allLabel="All attempts"
          value={filters.success}
          onChange={(success) => update({ success })}
          options={[
            { value: 'true', label: 'Successful' },
            { value: 'false', label: 'Failed' },
          ]}
        />
        <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
        <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
      </FilterBar>
      <Card className="overflow-hidden">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} empty={{ icon: ShieldCheck, title: 'No sign-in attempts recorded' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
