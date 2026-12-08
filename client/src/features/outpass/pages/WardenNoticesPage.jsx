import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import { wardenNoticeApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { FilterBar } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import { NoticeStatus } from '../components/OutpassUI.jsx';
import { when } from '../outpassMeta.js';

const TABS = [{ value: '', label: 'All' }, { value: 'UNREAD', label: 'Unread' }, { value: 'READ', label: 'Read' }, { value: 'ACKNOWLEDGED', label: 'Acknowledged' }];

/** The warden's outpass notifications. Acknowledging only records that the warden has seen it. */
export default function WardenNoticesPage() {
  useDocumentTitle('Outpass notifications');
  const toast = useToast();
  const { filters, page, update, setPage, clear, queryKey } = useFilters(['search', 'wardenStatus']);
  const { data, loading, error, reload } = useAsync((signal) => wardenNoticeApi.list({ ...filters, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [queryKey]);
  const [busy, setBusy] = useState(null);
  const mark = async (id, action) => {
    setBusy(`${action}${id}`);
    try {
      const { message } = await wardenNoticeApi[action](id);
      toast.success(message);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <PageHeader title="Outpass Notifications" description="You are told when the Dean approves an outpass for a student in your hostels. No approval is needed from you." />
      <FilterBar className="mb-4">
        <Tabs tabs={TABS} value={filters.wardenStatus} onChange={(wardenStatus) => update({ wardenStatus })} ariaLabel="Notification status" />
        <SearchBar className="lg:w-72" value={filters.search} onSearch={(search) => update({ search })} placeholder="Student or outpass no.…" />
      </FilterBar>
      <Card className="overflow-hidden">
        {error ? <ErrorState compact onRetry={reload} /> : loading && !data ? <div className="space-y-3 p-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
          : !data.items.length ? <EmptyState compact icon={BellRing} title={queryKey ? 'No notifications match' : 'No outpass notifications yet'} action={queryKey ? <Button size="sm" variant="secondary" onClick={clear}>Show all</Button> : undefined} /> : (
            <ul className="divide-y divide-slate-100">
              {data.items.map((notice) => (
                <li key={notice.id} className={cn('flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center', !notice.readAt && 'bg-brand-25')}>
                  <div className="min-w-0 flex-1">
                    <Link to={`/warden/outpasses/${notice.outpassId}`} className="text-sm font-semibold text-slate-900 hover:text-brand-700 hover:underline">{notice.title}</Link>
                    <p className="mt-0.5 text-sm text-slate-600">{notice.message}</p>
                    <p className="mt-1 text-xs text-slate-500"><span className="font-mono">{notice.outpassNumber}</span> · {when(notice.createdAt)}{notice.acknowledgedAt && ` · Acknowledged ${when(notice.acknowledgedAt)}`}</p>
                  </div>
                  <NoticeStatus notice={notice} />
                  <div className="flex gap-2">
                    {!notice.readAt && <Button size="sm" variant="secondary" loading={busy === `markRead${notice.id}`} onClick={() => mark(notice.id, 'markRead')}>Mark as read</Button>}
                    {notice.canAcknowledge && <Button size="sm" loading={busy === `acknowledge${notice.id}`} onClick={() => mark(notice.id, 'acknowledge')}>Acknowledge</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={DEFAULT_PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
