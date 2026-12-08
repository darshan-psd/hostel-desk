import { Plus, TicketCheck } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import OutpassFilters from '../components/OutpassFilters.jsx';
import OutpassTable from '../components/OutpassTable.jsx';
import { LIST_FILTERS, useOutpassPortal } from '../outpassMeta.js';

/**
 * Every outpass list. `fixed` holds the filters that define the page, e.g.
 * `{ view: 'pending' }`; the rest come from the filter bar (in the URL).
 */
export default function OutpassListPage({ title, description, fixed, empty }) {
  useDocumentTitle(title);
  const { api, role } = useOutpassPortal();
  const state = useFilters(LIST_FILTERS);
  const { filters, page, setPage, activeCount, queryKey } = state;
  const { data, loading, error, reload } = useAsync((signal) => api.list({ ...filters, ...fixed, page, pageSize: DEFAULT_PAGE_SIZE }, { signal }), [api, queryKey, JSON.stringify(fixed)]);
  const apply = role === 'student' && <Button to="/student/outpasses/new" leftIcon={Plus}>Apply Outpass</Button>;

  return (
    <>
      <PageHeader title={title} description={description} actions={apply || null} />
      <OutpassFilters state={state} fixed={fixed} />
      <Card className="overflow-hidden">
        <OutpassTable
          data={data?.items}
          loading={loading}
          error={error}
          onRetry={reload}
          onChanged={reload}
          empty={activeCount ? { icon: TicketCheck, title: 'No outpasses match these filters' } : { icon: TicketCheck, title: empty ?? 'No outpasses here yet' }}
        />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={DEFAULT_PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
