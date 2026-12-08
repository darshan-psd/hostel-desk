import { Link } from 'react-router-dom';
import { ScrollText } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { ROLE_META } from '@/constants/roles.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { TwoLines } from '../components/OutpassUI.jsx';
import { when } from '../outpassMeta.js';

const words = (value) => value.replace(/[._]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const humanize = (value) => words(value).replace(/^\w/, (char) => char.toUpperCase()).replace(/\bhod\b/i, 'HOD');
const plain = (value) => (Array.isArray(value) ? value.map(plain).join(', ') : typeof value === 'object' ? details(value) : String(value));
/** "from: PENDING_HOD; to: PENDING_DEAN" */
function details(metadata) {
  return Object.entries(metadata ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== '').map(([key, value]) => `${humanize(key)}: ${plain(value)}`).join('; ');
}

/** Every outpass event. The database does not allow changing or deleting entries. */
export default function OutpassAuditPage() {
  useDocumentTitle('Outpass audit history');
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'action', 'role', 'from', 'to', 'outpassId']);
  const { data, loading, error, reload } = useAsync((signal) => outpassAdminApi.audit({ ...filters, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [queryKey]);
  const columns = [
    { key: 'action', header: 'Event', primary: true, render: (row) => <span className="font-semibold text-slate-900">{humanize(row.action)}</span> },
    { key: 'outpass', header: 'Outpass', render: (row) => (row.outpassId ? <Link to={`/admin/outpasses/${row.outpassId}`} className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline">{row.outpassNumber ?? 'Draft'}</Link> : '—') },
    { key: 'actor', header: 'By', render: (row) => <TwoLines top={row.actor.name} bottom={ROLE_META[row.actor.role]?.short ?? 'Automatic'} /> },
    { key: 'details', header: 'Details', hideOnMobile: true, render: (row) => <p className="line-clamp-3 max-w-md break-words text-xs text-slate-600" title={details(row.metadata)}>{details(row.metadata) || '—'}</p> },
    { key: 'ip', header: 'IP address', hideOnMobile: true, render: (row) => row.ipAddress ?? '—' },
    { key: 'at', header: 'When', render: (row) => <span className="whitespace-nowrap">{when(row.createdAt)}</span> },
  ];
  return (
    <>
      <PageHeader title="Audit History" description="Submissions, decisions, notifications, documents, assignments and exports. Entries can't be changed or deleted." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Person, student, outpass no.…" />
        <FilterSelect label="Event" value={filters.action} onChange={(action) => update({ action })} options={(data?.meta.actions ?? []).map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect label="Role" value={filters.role} onChange={(role) => update({ role })} options={['student', 'mentor', 'hod', 'dean', 'warden', 'admin', 'system'].map((value) => ({ value, label: ROLE_META[value]?.short ?? 'Automatic' }))} />
        <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
        <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
      </FilterBar>
      <Card className="overflow-hidden"><DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload} empty={{ icon: ScrollText, title: activeCount ? 'No events match these filters' : 'No events yet' }} /></Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={DEFAULT_PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
