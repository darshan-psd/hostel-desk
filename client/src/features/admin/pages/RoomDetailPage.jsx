import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRightLeft, ClipboardList, DoorOpen, History, LogOut, Pencil, UserPlus, Users } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDate } from '@/utils/format.js';
import { qrPosterFor } from '@/utils/qr.js';
import EntityFormModal from '../components/EntityFormModal.jsx';
import OccupancyMeter from '../components/OccupancyMeter.jsx';
import QrCard from '../components/QrCard.jsx';
import RoomPickerDialog from '../components/RoomPickerDialog.jsx';
import StudentPickerDialog from '../components/StudentPickerDialog.jsx';

const SOURCE_LABEL = { qr_registration: 'QR registration', admin_assignment: 'Assigned by admin', transfer: 'Transfer' };

export default function RoomDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.rooms.get(id, { signal }), [id]);
  const [room, setRoom] = useState(null);
  const [modal, setModal] = useState(null);
  const current = room?.id === Number(id) ? room : data;
  useDocumentTitle(current ? `Room ${current.roomNumber}` : 'Room');

  if (loading && !current) return <PageLoader />;
  if (error && !current) return <ErrorState onRetry={reload} />;

  const refresh = async (message) => {
    setModal(null);
    if (message) toast.success(message);
    setRoom(await adminApi.rooms.get(current.id));
  };
  const { location } = current;

  return (
    <>
      <Button to="/admin/rooms" variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        All rooms
      </Button>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            Room {current.roomNumber}
            {!current.isActive && <Badge>Inactive</Badge>}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            <Link to={`/admin/hostels/${location.hostel.id}`} className="hover:text-brand-700">
              {location.hostel.name}
            </Link>{' '}
            · {location.block.name} · {location.floor.label ?? `Floor ${location.floor.number}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leftIcon={Pencil} onClick={() => setModal({ type: 'edit' })}>
            Edit room
          </Button>
          <Button leftIcon={UserPlus} onClick={() => setModal({ type: 'assign' })} disabled={current.occupied >= current.capacity || !current.isActive}>
            Assign student
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Occupants" description={`${current.occupied} of ${current.capacity} beds taken`} icon={Users} />
            <CardBody className="space-y-4">
              <OccupancyMeter occupied={current.occupied} capacity={current.capacity} />
              {current.occupants.length ? (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {current.occupants.map((student) => (
                    <li key={student.id} className="flex flex-wrap items-center gap-3 p-3">
                      <Avatar name={student.fullName} />
                      <div className="min-w-0 flex-1">
                        <Link to={`/admin/students/${student.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-700">
                          {student.fullName}
                        </Link>
                        <p className="truncate text-xs text-slate-500">
                          {student.registerNumber} · {student.department} · since {formatDate(student.assignedAt)} ({SOURCE_LABEL[student.source]})
                        </p>
                      </div>
                      <Button size="sm" variant="secondary" leftIcon={ArrowRightLeft} onClick={() => setModal({ type: 'transfer', student })}>
                        Transfer
                      </Button>
                      <Button size="sm" variant="ghost" leftIcon={LogOut} onClick={() => setModal({ type: 'vacate', student })}>
                        Vacate
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">Nobody lives here yet. Students are linked automatically when they register with the hostel QR code and choose this room.</p>
              )}
            </CardBody>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="Complaint history"
              description={`${current.totalComplaints} complaint(s) from this room, newest first.`}
              icon={ClipboardList}
              action={
                current.totalComplaints > 25 && (
                  <Button size="sm" variant="ghost" to={`/admin/complaints?roomId=${current.id}`}>
                    View all
                  </Button>
                )
              }
            />
            <ComplaintCardList items={current.complaints} loading={false} showStudent linkTo={(item) => `/admin/complaints/${item.id}`} empty={{ title: 'No complaints from this room' }} />
          </Card>

          <Card>
            <CardHeader title="Room assignment history" icon={History} />
            <CardBody>
              {current.history.length ? (
                <ul className="space-y-2.5 text-sm">
                  {current.history.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <Link to={`/admin/students/${entry.student.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                          {entry.student.fullName}
                        </Link>{' '}
                        <span className="text-slate-500">({SOURCE_LABEL[entry.source]})</span>
                      </span>
                      <span className="text-slate-500">
                        {formatDate(entry.assignedAt)} → {entry.vacatedAt ? formatDate(entry.vacatedAt) : <span className="font-medium text-emerald-700">present</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No one has been assigned to this room yet.</p>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <QrCard
            title="Room QR code"
            subtitle="Optional. Students normally register with the hostel's QR code."
            qr={current.qr}
            poster={current.qr ? qrPosterFor(current) : null}
            name={`room ${current.roomNumber}`}
            printedAt="on the door"
            onRegenerate={() => adminApi.rooms.regenerateQr(current.id)}
            onSetStatus={(status) => adminApi.rooms.setQrStatus(current.id, status)}
            onChanged={() => refresh()}
          />
          <Card>
            <CardHeader title="Details" icon={DoorOpen} />
            <CardBody className="space-y-2 text-sm text-slate-600">
              <p>
                Capacity: <span className="font-semibold text-slate-900">{current.capacity} bed(s)</span>
              </p>
              <p>Notes: {current.notes ?? '—'}</p>
              <p>Open complaints: {current.openComplaints}</p>
            </CardBody>
          </Card>
        </div>
      </div>

      {modal?.type === 'edit' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={`Edit room ${current.roomNumber}`}
          initialValues={{ roomNumber: current.roomNumber, capacity: String(current.capacity), notes: current.notes ?? '', isActive: current.isActive }}
          validate={(values) => ({
            ...(/^[A-Za-z0-9-]{1,20}$/.test(values.roomNumber.trim()) ? {} : { roomNumber: 'Enter a room number' }),
            ...(Number(values.capacity) >= Math.max(1, current.occupied) ? {} : { capacity: `At least ${Math.max(1, current.occupied)} (current occupants)` }),
          })}
          onSubmit={async (values) => {
            setRoom(
              await adminApi.rooms.update(current.id, {
                roomNumber: values.roomNumber.trim(),
                capacity: Number(values.capacity),
                notes: values.notes.trim() || null,
                isActive: values.isActive,
              }),
            );
            setModal(null);
            toast.success('Room updated.');
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Room number" htmlFor="edit-room-number" error={errors.roomNumber} required>
                <Input id="edit-room-number" className="uppercase" value={values.roomNumber} onChange={set('roomNumber')} error={errors.roomNumber} />
              </FormField>
              <FormField label="Beds" htmlFor="edit-room-capacity" error={errors.capacity} required>
                <Input id="edit-room-capacity" type="number" min={1} max={50} value={values.capacity} onChange={set('capacity')} error={errors.capacity} />
              </FormField>
              <FormField label="Notes" htmlFor="edit-room-notes" className="sm:col-span-2">
                <Input id="edit-room-notes" maxLength={300} value={values.notes} onChange={set('notes')} />
              </FormField>
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={values.isActive} onChange={set('isActive')} />
                Room is active (inactive rooms can't take new students)
              </label>
            </div>
          )}
        </EntityFormModal>
      )}
      {modal?.type === 'assign' && <StudentPickerDialog room={current} onClose={() => setModal(null)} onAssigned={(updated) => { setRoom(updated); setModal(null); toast.success('Student assigned.'); }} />}
      {modal?.type === 'transfer' && (
        <RoomPickerDialog
          student={{ ...modal.student, room: { id: current.id, roomNumber: current.roomNumber, block: location.block, hostel: location.hostel } }}
          onClose={() => setModal(null)}
          onTransferred={() => refresh(`${modal.student.fullName} transferred.`)}
        />
      )}
      {modal?.type === 'vacate' && (
        <ReasonDialog
          open
          onClose={() => setModal(null)}
          title={`Vacate ${modal.student.fullName}?`}
          description="They will no longer be linked to this room and can't raise complaints until they get a room again."
          label="Note"
          required={false}
          fieldName="notes"
          confirmLabel="Vacate"
          tone="danger"
          onSubmit={async (notes) => {
            await adminApi.students.vacate(modal.student.id, notes);
            await refresh('Room vacated.');
          }}
        />
      )}
    </>
  );
}
