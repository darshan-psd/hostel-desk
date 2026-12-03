import { CircleCheckBig, Hammer, Inbox } from 'lucide-react';
import { staffApi } from '@/api/staff.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { PRIORITY_SELECT } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';

const VIEWS = {
  assigned: {
    title: 'My assigned complaints',
    description: 'Accept a complaint to let the student know you have it, then start work.',
    icon: Inbox,
    empty: 'Nothing waiting for you',
  },
  in_progress: {
    title: 'In progress',
    description: "Work you've started. Mark it completed when done; the hostel office will review it.",
    icon: Hammer,
    empty: 'No work in progress',
  },
  completed: {
    title: 'Completed work',
    description: "Complaints you've completed, including those approved by the hostel office.",
    icon: CircleCheckBig,
    empty: 'No completed work yet',
  },
};

const PAGE_SIZE = 10;

export default function StaffComplaintsPage({ view }) {
  const meta = VIEWS[view];
  useDocumentTitle(meta.title);
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['search', 'priority']);
  const { data, loading, error, reload } = useAsync(
    (signal) => staffApi.listComplaints({ ...filters, view, page, pageSize: PAGE_SIZE }, { signal }),
    [queryKey, view],
  );

  return (
    <>
      <PageHeader title={meta.title} description={meta.description} />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar
          className="lg:w-72"
          value={filters.search}
          onSearch={(search) => update({ search })}
          placeholder="Search ticket, room or problem…"
        />
        <FilterSelect label="Priority" value={filters.priority} onChange={(priority) => update({ priority })} options={PRIORITY_SELECT} />
      </FilterBar>
      <Card className="overflow-hidden">
        {error ? (
          <ErrorState compact onRetry={reload} />
        ) : (
          <ComplaintCardList
            items={data?.items}
            loading={loading}
            showStaff={false}
            showStudent
            linkTo={(item) => `/staff/complaints/${item.id}`}
            dateField={view === 'completed' ? 'myCompletedAt' : 'assignedAt'}
            dateLabel={view === 'completed' ? 'Completed' : 'Assigned'}
            empty={{ icon: meta.icon, title: activeCount ? 'No complaints match these filters' : meta.empty }}
          />
        )}
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
