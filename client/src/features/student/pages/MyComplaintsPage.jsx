import { ClipboardList, Plus } from 'lucide-react';
import { studentApi } from '@/api/student.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { PRIORITY_SELECT, STUDENT_STATUS_FILTERS } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';

const PAGE_SIZE = 10;
const FILTER_KEYS = ['search', 'group', 'priority', 'categoryId'];

/** All of the student's complaints (also used for "Complaint History" with a fixed group). */
export default function MyComplaintsPage({ history = false }) {
  useDocumentTitle(history ? 'Complaint history' : 'My complaints');
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(FILTER_KEYS);
  const options = useAsync((signal) => studentApi.complaintOptions({ signal }), []);
  const { data, loading, error, reload } = useAsync(
    (signal) =>
      studentApi.listComplaints({ ...filters, group: history ? filters.group || 'history' : filters.group, page, pageSize: PAGE_SIZE }, { signal }),
    [queryKey, history],
  );

  const groupOptions = history
    ? [
        { value: 'resolved', label: 'Resolved' },
        { value: 'closed', label: 'Rejected / cancelled' },
      ]
    : STUDENT_STATUS_FILTERS;

  return (
    <>
      <PageHeader
        title={history ? 'Complaint history' : 'My complaints'}
        description={
          history
            ? 'Complaints that have been resolved, rejected or cancelled.'
            : 'Every complaint you have raised. Open one to see its full progress.'
        }
        actions={
          !history && (
            <Button to="/student/complaints/new" leftIcon={Plus}>
              Raise complaint
            </Button>
          )
        }
      />

      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <SearchBar
          className="lg:w-72"
          value={filters.search}
          onSearch={(search) => update({ search })}
          placeholder="Search ticket or problem…"
          label="Search complaints"
        />
        <FilterSelect label="Status" value={filters.group} onChange={(group) => update({ group })} options={groupOptions} />
        <FilterSelect
          label="Category"
          value={filters.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          options={(options.data?.categories ?? []).map((category) => ({ value: category.id, label: category.name }))}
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
            linkTo={(item) => `/student/complaints/${item.id}`}
            empty={{
              icon: ClipboardList,
              title: activeCount ? 'No complaints match these filters' : history ? 'No closed complaints yet' : 'No complaints yet',
              description: activeCount ? 'Try clearing the filters.' : history ? 'Resolved complaints will appear here.' : 'Raise a complaint when something needs fixing.',
            }}
          />
        )}
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
