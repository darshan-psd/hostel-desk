import { Fragment, useState } from 'react';
import { ChevronDown, ScrollText } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { cn } from '@/utils/cn.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const humanize = (text) => text.replace(/[._]/g, ' ').replace(/^\w/, (char) => char.toUpperCase());

function ValueTable({ previous, next }) {
  const keys = [...new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})])];
  if (!keys.length) return <p className="text-sm text-slate-500">No field changes recorded.</p>;
  const show = (value) => (value === null || value === undefined ? <span className="text-slate-400">—</span> : typeof value === 'object' ? JSON.stringify(value) : String(value));
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="text-xs uppercase tracking-wide text-slate-400">
          <th className="py-1 pr-4 font-medium">Field</th>
          <th className="py-1 pr-4 font-medium">Previous</th>
          <th className="py-1 font-medium">New</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => (
          <tr key={key} className="border-t border-slate-100 align-top">
            <td className="py-1.5 pr-4 font-medium text-slate-700">{humanize(key)}</td>
            <td className="break-all py-1.5 pr-4 text-slate-500">{show(previous?.[key])}</td>
            <td className="break-all py-1.5 text-slate-900">{show(next?.[key])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Who did what: every important admin action, with before/after values. */
export default function AuditLogsPage() {
  useDocumentTitle('Audit log');
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'adminId', 'action', 'entityType', 'from', 'to']);
  const options = useAsync((signal) => adminApi.auditFilters({ signal }), []);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.auditLogs({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);
  const [open, setOpen] = useState(null);

  return (
    <>
      <PageHeader title="Audit log" description="A permanent record of important actions by each administrator. Entries can't be edited or deleted." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-64" value={filters.search} onSearch={(search) => update({ search })} placeholder="Ticket, name, record…" />
        <FilterSelect label="Admin" allLabel="All admins" value={filters.adminId} onChange={(adminId) => update({ adminId })} options={(options.data?.admins ?? []).map((admin) => ({ value: admin.id, label: admin.fullName }))} />
        <FilterSelect label="Action" allLabel="All actions" value={filters.action} onChange={(action) => update({ action })} options={(options.data?.actions ?? []).map((action) => ({ value: action, label: humanize(action) }))} />
        <FilterSelect label="Record type" allLabel="All records" value={filters.entityType} onChange={(entityType) => update({ entityType })} options={(options.data?.entityTypes ?? []).map((type) => ({ value: type, label: humanize(type) }))} />
        <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
        <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
      </FilterBar>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState compact onRetry={reload} />
        ) : loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : data.items.length ? (
          <ul className="divide-y divide-slate-100">
            {data.items.map((entry) => {
              const expanded = open === entry.id;
              const hasValues = entry.previousValue || entry.newValue;
              return (
                <Fragment key={entry.id}>
                  <li>
                    <button
                      type="button"
                      onClick={() => setOpen(expanded ? null : entry.id)}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50 sm:px-6"
                      aria-expanded={expanded}
                      disabled={!hasValues}
                    >
                      <Avatar name={entry.admin.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-800">
                          <span className="font-semibold">{entry.admin.name}</span> · <span className="font-medium">{humanize(entry.action)}</span>
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          <Badge size="sm" className="mr-1.5">
                            {humanize(entry.entityType)}
                          </Badge>
                          {entry.entityLabel ?? (entry.entityId ? `#${entry.entityId}` : '')}
                        </p>
                      </div>
                      <time className="shrink-0 text-xs text-slate-400" dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                        {formatRelative(entry.createdAt)}
                      </time>
                      {hasValues && <ChevronDown className={cn('size-4 shrink-0 text-slate-400 transition', expanded && 'rotate-180')} aria-hidden="true" />}
                    </button>
                    {expanded && (
                      <div className="bg-slate-50/70 px-5 pb-4 pt-1 sm:px-6 sm:pl-[4.25rem]">
                        <ValueTable previous={entry.previousValue} next={entry.newValue} />
                        <p className="mt-2 text-xs text-slate-400">
                          {formatDateTime(entry.createdAt)}
                          {entry.ipAddress ? ` · IP ${entry.ipAddress}` : ''}
                        </p>
                      </div>
                    )}
                  </li>
                </Fragment>
              );
            })}
          </ul>
        ) : (
          <EmptyState compact icon={ScrollText} title={activeCount ? 'No entries match these filters' : 'No admin actions recorded yet'} />
        )}
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
