import { Link } from 'react-router-dom';
import { MessageSquareHeart } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import BarList from '@/components/charts/BarList.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Stars } from '@/components/ui/StarRating.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatDate } from '@/utils/format.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;

export default function AdminFeedbackPage() {
  useDocumentTitle('Feedback');
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['rating', 'staffId', 'hostelId', 'from', 'to']);
  const lookups = useLookups();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.feedback({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);

  return (
    <>
      <PageHeader title="Student feedback" description="Ratings and comments students leave after their complaints are resolved." />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <FilterSelect label="Rating" allLabel="All ratings" value={filters.rating} onChange={(rating) => update({ rating })} options={[5, 4, 3, 2, 1].map((value) => ({ value, label: `${value} star${value > 1 ? 's' : ''}` }))} />
        <FilterSelect label="Staff" allLabel="All staff" value={filters.staffId} onChange={(staffId) => update({ staffId })} options={toOptions(lookups.data?.staff, (s) => s.fullName)} />
        <FilterSelect label="Hostel" value={filters.hostelId} onChange={(hostelId) => update({ hostelId })} options={toOptions(lookups.data?.hostels)} />
        <DateInput label="From" value={filters.from} onChange={(from) => update({ from })} />
        <DateInput label="To" value={filters.to} onChange={(to) => update({ to })} />
      </FilterBar>

      {error ? (
        <ErrorState onRetry={reload} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader title="Summary" />
            <CardBody>
              {loading ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <>
                  <p className="text-4xl font-bold tracking-tight text-slate-900">{data.summary.average ?? '—'}</p>
                  {data.summary.average && <Stars value={data.summary.average} size="size-5" className="mt-1" />}
                  <p className="mt-1 text-sm text-slate-500">{data.summary.count} rating(s)</p>
                  <div className="mt-5">
                    <BarList data={[5, 4, 3, 2, 1].map((rating) => ({ name: `${rating} ★`, total: data.summary.ratings[rating] }))} seriesName="Ratings" labelWidth={44} />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
          <Card className="overflow-hidden lg:col-span-2">
            <CardHeader title="All feedback" />
            {loading ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 4 }, (_, index) => (
                  <Skeleton key={index} className="h-16 w-full" />
                ))}
              </div>
            ) : data.items.length ? (
              <ul className="divide-y divide-slate-100">
                {data.items.map((item) => (
                  <li key={item.id} className="px-5 py-4 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link to={`/admin/complaints/${item.complaint.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                          {item.complaint.title}
                        </Link>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono">{item.complaint.ticketId}</span> · {item.complaint.location} · {item.student.name}
                          {item.staff ? ` · handled by ${item.staff.name}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <Stars value={item.rating} />
                        <p className="text-xs text-slate-400">{formatDate(item.updatedAt)}</p>
                      </div>
                    </div>
                    {item.comments && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">“{item.comments}”</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact icon={MessageSquareHeart} title={activeCount ? 'No feedback matches these filters' : 'No feedback yet'} />
            )}
          </Card>
        </div>
      )}
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
