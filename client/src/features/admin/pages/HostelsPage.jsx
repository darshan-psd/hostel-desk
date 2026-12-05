import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, ChevronRight, Plus } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import HostelFormModal from '../components/HostelFormModal.jsx';
import OccupancyMeter from '../components/OccupancyMeter.jsx';

const TYPE_LABEL = { boys: 'Boys', girls: 'Girls', co_ed: 'Co-ed' };

export default function HostelsPage() {
  useDocumentTitle('Hostels');
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.hostels.list({ signal }), []);
  const [creating, setCreating] = useState(false);

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState onRetry={reload} />;

  return (
    <>
      <PageHeader
        title="Hostels"
        description="Hostels, their blocks, floors and rooms. Open a hostel to manage its structure."
        actions={
          <Button leftIcon={Plus} onClick={() => setCreating(true)}>
            Add hostel
          </Button>
        }
      />
      {data.length === 0 ? (
        <Card>
          <EmptyState icon={Building2} title="No hostels yet" action={<Button onClick={() => setCreating(true)}>Add a hostel</Button>} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((hostel) => (
            <Link key={hostel.id} to={`/admin/hostels/${hostel.id}`} className="group outline-none">
              <Card className="h-full p-5 transition group-hover:-translate-y-0.5 group-hover:border-brand-200 group-hover:shadow-card group-focus-visible:ring-4 group-focus-visible:ring-brand-500/25">
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                    <Building2 className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900 group-hover:text-brand-700">{hostel.name}</p>
                    <p className="text-sm text-slate-500">
                      {hostel.code} · {TYPE_LABEL[hostel.hostelType]}
                    </p>
                  </div>
                  {!hostel.isActive && <Badge>Inactive</Badge>}
                  <ChevronRight className="size-4 text-slate-300 group-hover:text-brand-500" aria-hidden="true" />
                </div>
                <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
                  {[
                    ['Blocks', hostel.stats.blocks],
                    ['Rooms', hostel.stats.rooms],
                    ['Open issues', hostel.stats.openComplaints],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-slate-50 py-2.5">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
                      <dd className="text-lg font-bold text-slate-900">{value}</dd>
                    </div>
                  ))}
                </dl>
                <OccupancyMeter className="mt-4" occupied={hostel.stats.occupied} capacity={hostel.stats.capacity} />
              </Card>
            </Link>
          ))}
        </div>
      )}

      {creating && (
        <HostelFormModal
          onClose={() => setCreating(false)}
          onSubmit={async (body) => {
            const hostel = await adminApi.hostels.create(body);
            setCreating(false);
            toast.success(`${hostel.name} created. Add its blocks next.`);
            reload();
          }}
        />
      )}
    </>
  );
}
