import { TicketCheck } from 'lucide-react';
import { outpassApiFor } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import DocumentActions from '../components/DocumentActions.jsx';
import { OutpassStatus } from '../components/OutpassUI.jsx';
import { when } from '../outpassMeta.js';

const api = outpassApiFor('student');

function Outpass({ outpass, onChanged }) {
  return (
    <Card>
      <CardHeader title={outpass.type.name} description={outpass.outpassNumber} action={<OutpassStatus status={outpass.status} size="sm" />} />
      <CardBody>
        <p className="text-sm font-medium text-slate-900">{outpass.destination}</p>
        <p className="mt-1 text-sm text-slate-500">{when(outpass.exitAt)} to {when(outpass.returnAt)}</p>
        <div className="mt-4 flex flex-wrap items-start gap-2">
          <DocumentActions outpass={outpass} onChanged={onChanged} />
          <Button variant="ghost" to={`/student/outpasses/${outpass.id}`}>Details</Button>
        </div>
      </CardBody>
    </Card>
  );
}

/** Approved outpasses that are still valid, and the ones that still need the Dean. */
export default function GenerateOutpassPage() {
  useDocumentTitle('Generate outpass');
  const { data, error, reload } = useAsync(async (signal) => {
    const [valid, pending] = await Promise.all(['valid', 'pending'].map((view) => api.list({ view, pageSize: 50 }, { signal })));
    return { valid: valid.items, pending: pending.items };
  }, []);
  const grid = (items) => <div className="grid gap-4 md:grid-cols-2">{items.map((item) => <Outpass key={item.id} outpass={item} onChanged={reload} />)}</div>;

  return (
    <>
      <PageHeader title="Generate Outpass" description="Generate the official document once the Dean has approved, then download or print it." />
      {error ? <Card><ErrorState onRetry={reload} /></Card> : !data ? <Skeleton className="h-56 w-full" /> : (
        <div className="space-y-8">
          {data.valid.length ? grid(data.valid) : <Card><EmptyState compact icon={TicketCheck} title="No approved outpass to generate" description="An outpass appears here after the Hostel Warden's final approval." /></Card>}
          {data.pending.length > 0 && <section><h2 className="mb-3 text-sm font-semibold text-slate-700">Still in approval</h2>{grid(data.pending)}</section>}
        </div>
      )}
    </>
  );
}
