import { useSearchParams } from 'react-router-dom';
import { Plus, Route } from 'lucide-react';
import { outpassApiFor } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import DocumentActions from '../components/DocumentActions.jsx';
import { OutpassStatus, OutpassTimeline } from '../components/OutpassUI.jsx';
import { OUTPASS_STATUS, when } from '../outpassMeta.js';

const api = outpassApiFor('student');

/** Where each recent application stands. Opens on the newest one still in approval. */
export default function TrackOutpassPage() {
  useDocumentTitle('Approval tracking');
  const [params, setParams] = useSearchParams();
  const list = useAsync((signal) => api.list({ view: 'submitted', pageSize: DEFAULT_PAGE_SIZE }, { signal }), []);
  const items = list.data?.items ?? [];
  const id = params.get('id') ?? (items.find((item) => item.status.startsWith('PENDING_')) ?? items[0])?.id;
  const detail = useAsync((signal) => (id ? api.get(id, { signal }) : Promise.resolve(null)), [id]);
  const outpass = detail.data;

  return (
    <>
      <PageHeader title="Approval Tracking" description="Follow an application from your Mentor to the Dean." />
      {list.error || detail.error ? (
        <Card><ErrorState onRetry={list.error ? list.reload : detail.reload} /></Card>
      ) : !list.loading && !items.length ? (
        <Card><EmptyState icon={Route} title="Nothing to track yet" description="Submitted applications appear here." action={<Button to="/student/outpasses/new" leftIcon={Plus}>Apply Outpass</Button>} /></Card>
      ) : (
        <>
          <FormField label="Application" htmlFor="track-id" className="mb-6 max-w-xl">
            <Select id="track-id" value={id ?? ''} onChange={(event) => setParams({ id: event.target.value }, { replace: true })}
              options={items.map((item) => ({ value: item.id, label: `${item.outpassNumber} · ${item.type.name} · ${OUTPASS_STATUS[item.status].label}` }))} />
          </FormField>
          {!outpass ? <Skeleton className="h-96 w-full" /> : (
            <Card>
              <CardHeader title={outpass.outpassNumber} description={`${outpass.destination} · ${when(outpass.exitAt)} to ${when(outpass.returnAt)}`} action={<OutpassStatus status={outpass.status} />} />
              <CardBody>
                <OutpassTimeline steps={outpass.timeline} emailStatus={outpass.wardenNotification?.emailStatus} />
                <div className="mt-6 flex flex-wrap items-start gap-2 border-t border-slate-100 pt-5">
                  <DocumentActions outpass={outpass} onChanged={detail.reload} />
                  <Button variant="secondary" to={`/student/outpasses/${outpass.id}`}>View details</Button>
                </div>
              </CardBody>
            </Card>
          )}
        </>
      )}
    </>
  );
}
