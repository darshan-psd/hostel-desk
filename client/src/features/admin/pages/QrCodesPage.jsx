import { useState } from 'react';
import { Building2, Printer } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import QrPrintSheet from '@/components/qr/QrPrintSheet.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { cn } from '@/utils/cn.js';
import { hostelQrPoster } from '@/utils/qr.js';
import QrCard from '../components/QrCard.jsx';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * One registration QR code per hostel. Students scan it, choose their floor
 * and room, and register. (Rooms still have their own codes on the room page.)
 */
export default function QrCodesPage() {
  useDocumentTitle('QR codes');
  const { data: hostels, loading, error, reload } = useAsync((signal) => adminApi.hostelQrCodes.list({ signal }), []);
  const [printing, setPrinting] = useState(false);
  const active = (hostels ?? []).filter((hostel) => hostel.qr?.status === 'active');

  return (
    <>
      <PageHeader
        title="QR codes"
        description="One QR code per hostel. Put it up at the entrance: students scan it, choose their floor and room, and register. The code holds only an unguessable link, no personal data."
        actions={
          active.length > 1 && (
            <Button leftIcon={Printer} onClick={() => setPrinting(true)}>
              Print all ({active.length})
            </Button>
          )
        }
      />

      {error ? (
        <ErrorState onRetry={reload} />
      ) : loading && !hostels ? (
        <div className="grid max-w-4xl gap-6 md:grid-cols-2">
          <Skeleton className="h-[26rem] rounded-2xl" />
        </div>
      ) : hostels.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title="No hostels yet"
            description="Each hostel gets its QR code as soon as you add it."
            action={<Button to="/admin/hostels">Go to hostels</Button>}
          />
        </Card>
      ) : (
        <div className={cn('grid gap-6', hostels.length === 1 ? 'max-w-md' : 'max-w-4xl md:grid-cols-2')}>
          {hostels.map((hostel) => (
            <QrCard
              key={hostel.id}
              title={hostel.name}
              subtitle={`${hostel.code} · ${plural(hostel.stats.floors, 'floor')} · ${plural(hostel.stats.rooms, 'room')}${hostel.isActive ? '' : ' · hostel inactive'}`}
              qr={hostel.qr}
              poster={hostel.qr ? hostelQrPoster(hostel) : null}
              name={hostel.name}
              printedAt="at the hostel"
              size={220}
              onRegenerate={() => adminApi.hostelQrCodes.regenerate(hostel.id)}
              onSetStatus={(status) => adminApi.hostelQrCodes.setStatus(hostel.id, status)}
              onChanged={reload}
            />
          ))}
        </div>
      )}

      {printing && <QrPrintSheet posters={active.map(hostelQrPoster)} onDone={() => setPrinting(false)} />}
    </>
  );
}
