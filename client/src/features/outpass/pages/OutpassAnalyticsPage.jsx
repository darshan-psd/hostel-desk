import PageHeader from '@/components/ui/PageHeader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import OutpassCharts from '../components/OutpassCharts.jsx';
import OutpassFilters from '../components/OutpassFilters.jsx';
import { RECORD_FILTERS, useOutpassPortal } from '../outpassMeta.js';

/** The dean's charts for any filter. */
export default function OutpassAnalyticsPage() {
  useDocumentTitle('Outpass analytics');
  const { api } = useOutpassPortal();
  const state = useFilters(RECORD_FILTERS);
  const { data, loading, error, reload } = useAsync((signal) => api.analytics(state.filters, { signal }), [api, state.queryKey]);
  return (
    <>
      <PageHeader title="Analytics" description="Applications that reached you. Dates are submission dates." />
      <OutpassFilters state={state} listOnly={false} />
      <OutpassCharts data={data} loading={loading} error={error} onRetry={reload} show={['departments', 'decisions', 'monthly', 'types', 'rates', 'times', 'stages']} />
    </>
  );
}
