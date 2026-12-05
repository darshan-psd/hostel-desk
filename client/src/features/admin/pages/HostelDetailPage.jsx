import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Layers, ListPlus, Pencil, Plus, Power, Trash2, Users } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import Select from '@/components/ui/Select.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import EntityFormModal from '../components/EntityFormModal.jsx';
import HostelFormModal from '../components/HostelFormModal.jsx';
import OccupancyMeter from '../components/OccupancyMeter.jsx';

const TYPE_LABEL = { boys: 'Boys', girls: 'Girls', co_ed: 'Co-ed' };

function RoomTile({ room }) {
  const full = room.occupied >= room.capacity;
  return (
    <Link
      to={`/admin/rooms/${room.id}`}
      className={cn(
        'flex flex-col rounded-xl border p-2.5 text-left outline-none transition hover:border-brand-300 hover:bg-brand-25 focus-visible:ring-4 focus-visible:ring-brand-500/25',
        !room.isActive ? 'border-dashed border-slate-300 bg-slate-50 opacity-60' : 'border-slate-200 bg-white',
      )}
      title={`Room ${room.roomNumber}: ${room.occupied}/${room.capacity} beds${room.openComplaints ? `, ${room.openComplaints} open complaint(s)` : ''}`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="text-sm font-semibold text-slate-900">{room.roomNumber}</span>
        {room.openComplaints > 0 && <span className="grid size-4 place-items-center rounded-full bg-red-500 text-[10px] font-bold text-white">{room.openComplaints}</span>}
      </span>
      <span className={cn('text-xs', full ? 'font-medium text-slate-700' : 'text-slate-500')}>
        {room.occupied}/{room.capacity} {full ? '· full' : ''}
      </span>
    </Link>
  );
}

export default function HostelDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data: hostel, loading, error, reload } = useAsync((signal) => adminApi.hostels.get(id, { signal }), [id]);
  const [modal, setModal] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  useDocumentTitle(hostel?.name ?? 'Hostel');

  if (loading && !hostel) return <PageLoader />;
  if (error && !hostel) return <ErrorState onRetry={reload} />;

  const done = (message) => {
    setModal(null);
    toast.success(message);
    reload();
  };

  const runConfirm = async () => {
    setBusy(true);
    try {
      await confirm.run();
      toast.success(confirm.success);
      setConfirm(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button to="/admin/hostels" variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        All hostels
      </Button>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            {hostel.name}
            {!hostel.isActive && <Badge>Inactive</Badge>}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {hostel.code} · {TYPE_LABEL[hostel.hostelType]} hostel · {hostel.stats.blocks} block(s) · {hostel.stats.rooms} room(s)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leftIcon={Pencil} onClick={() => setModal({ type: 'hostel' })}>
            Edit
          </Button>
          <Button
            variant="secondary"
            leftIcon={Power}
            onClick={() =>
              setConfirm({
                title: hostel.isActive ? `Deactivate ${hostel.name}?` : `Activate ${hostel.name}?`,
                message: hostel.isActive ? 'Its QR codes stop accepting new registrations. Existing students and complaints are unaffected.' : 'Its rooms become available again.',
                tone: hostel.isActive ? 'danger' : 'primary',
                label: hostel.isActive ? 'Deactivate' : 'Activate',
                run: () => adminApi.hostels.setStatus(hostel.id, !hostel.isActive),
                success: hostel.isActive ? 'Hostel deactivated.' : 'Hostel activated.',
              })
            }
          >
            {hostel.isActive ? 'Deactivate' : 'Activate'}
          </Button>
          <Button leftIcon={Plus} onClick={() => setModal({ type: 'block' })}>
            Add block
          </Button>
        </div>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody>
            <DescriptionList
              columns={3}
              items={[
                { label: 'Warden', value: hostel.wardenName ?? '—' },
                { label: 'Warden phone', value: hostel.wardenPhone ?? '—' },
                { label: 'Address', value: hostel.address ?? '—' },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-3">
            <OccupancyMeter occupied={hostel.stats.occupied} capacity={hostel.stats.capacity} />
            <p className="text-sm text-slate-500">
              <span className="font-semibold text-slate-900">{hostel.stats.openComplaints}</span> open complaint(s) ·{' '}
              <Link className="font-medium text-brand-700" to={`/admin/complaints?hostelId=${hostel.id}&group=open`}>
                View
              </Link>
            </p>
          </CardBody>
        </Card>
      </div>

      {hostel.blocks.length === 0 ? (
        <Card>
          <EmptyState icon={Layers} title="No blocks yet" description="Add a block, then its floors and rooms." action={<Button onClick={() => setModal({ type: 'block' })}>Add block</Button>} />
        </Card>
      ) : (
        <div className="space-y-6">
          {hostel.blocks.map((block) => (
            <Card key={block.id} className={cn(!block.isActive && 'opacity-75')}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    {block.name} <span className="font-mono text-xs font-normal text-slate-400">{block.code}</span>
                    {!block.isActive && <Badge size="sm">Inactive</Badge>}
                  </span>
                }
                description={`${block.stats.rooms} room(s) · ${block.stats.occupied}/${block.stats.capacity} beds occupied`}
                icon={Layers}
                action={
                  <>
                    <Button size="sm" variant="secondary" leftIcon={ListPlus} onClick={() => setModal({ type: 'bulk', block })} disabled={!block.floors.length}>
                      Add rooms
                    </Button>
                    <Dropdown triggerLabel={`Options for ${block.name}`} trigger={<span className="grid h-8 place-items-center rounded-lg border border-slate-300 px-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">More</span>}>
                      <DropdownItem icon={Plus} onClick={() => setModal({ type: 'floor', block })}>
                        Add floor
                      </DropdownItem>
                      <DropdownItem icon={Plus} onClick={() => setModal({ type: 'room', block })}>
                        Add a single room
                      </DropdownItem>
                      <DropdownItem icon={Users} to={`/admin/students?hostelId=${hostel.id}&blockId=${block.id}`}>
                        View students
                      </DropdownItem>
                      <DropdownItem icon={Pencil} onClick={() => setModal({ type: 'block', block })}>
                        Edit block
                      </DropdownItem>
                      <DropdownItem
                        icon={Power}
                        onClick={() => adminApi.hostels.updateBlock(block.id, { isActive: !block.isActive }).then(() => done(block.isActive ? 'Block deactivated.' : 'Block activated.')).catch((err) => toast.error(getErrorMessage(err)))}
                      >
                        {block.isActive ? 'Deactivate block' : 'Activate block'}
                      </DropdownItem>
                      <DropdownItem
                        icon={Trash2}
                        tone="danger"
                        onClick={() =>
                          setConfirm({
                            title: `Delete ${block.name}?`,
                            message: block.stats.rooms ? 'Blocks that still have rooms cannot be deleted.' : 'This block and its empty floors will be removed.',
                            tone: 'danger',
                            label: 'Delete block',
                            run: () => adminApi.hostels.removeBlock(block.id),
                            success: 'Block deleted.',
                          })
                        }
                      >
                        Delete block
                      </DropdownItem>
                    </Dropdown>
                  </>
                }
              />
              <CardBody className="space-y-5">
                {block.floors.length === 0 && (
                  <p className="text-sm text-slate-500">
                    No floors yet.{' '}
                    <button type="button" className="font-semibold text-brand-700" onClick={() => setModal({ type: 'floor', block })}>
                      Add a floor
                    </button>
                  </p>
                )}
                {block.floors.map((floor) => (
                  <div key={floor.id}>
                    <div className="mb-2 flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-700">{floor.label ?? `Floor ${floor.floorNumber}`}</p>
                      <span className="text-xs text-slate-400">{floor.rooms.length} room(s)</span>
                      <button type="button" className="text-xs font-medium text-slate-400 hover:text-brand-700" onClick={() => setModal({ type: 'floor', block, floor })}>
                        Edit
                      </button>
                      {floor.rooms.length === 0 && (
                        <button
                          type="button"
                          className="text-xs font-medium text-slate-400 hover:text-red-600"
                          onClick={() =>
                            setConfirm({
                              title: `Delete ${floor.label ?? `floor ${floor.floorNumber}`}?`,
                              message: 'This empty floor will be removed.',
                              tone: 'danger',
                              label: 'Delete floor',
                              run: () => adminApi.hostels.removeFloor(floor.id),
                              success: 'Floor deleted.',
                            })
                          }
                        >
                          Delete
                        </button>
                      )}
                    </div>
                    {floor.rooms.length ? (
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
                        {floor.rooms.map((room) => (
                          <RoomTile key={room.id} room={room} />
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">No rooms on this floor yet.</p>
                    )}
                  </div>
                ))}
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {modal?.type === 'hostel' && (
        <HostelFormModal
          hostel={hostel}
          onClose={() => setModal(null)}
          onSubmit={async (body) => {
            await adminApi.hostels.update(hostel.id, body);
            done('Hostel updated.');
          }}
        />
      )}

      {modal?.type === 'block' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={modal.block ? `Edit ${modal.block.name}` : 'Add block'}
          initialValues={{ name: modal.block?.name ?? '', code: modal.block?.code ?? '' }}
          validate={(values) => ({
            ...(values.name.trim() ? {} : { name: 'Enter the block name' }),
            ...(/^[A-Za-z0-9-]{1,20}$/.test(values.code.trim()) ? {} : { code: 'Up to 20 letters, numbers or dashes' }),
          })}
          onSubmit={async (values) => {
            const body = { name: values.name.trim(), code: values.code.trim() };
            if (modal.block) await adminApi.hostels.updateBlock(modal.block.id, body);
            else await adminApi.hostels.createBlock(hostel.id, body);
            done(modal.block ? 'Block updated.' : 'Block added.');
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Block name" htmlFor="block-name" error={errors.name} required>
                <Input id="block-name" placeholder="Block C" value={values.name} onChange={set('name')} error={errors.name} autoFocus />
              </FormField>
              <FormField label="Code" htmlFor="block-code" error={errors.code} required>
                <Input id="block-code" placeholder="C" className="uppercase" value={values.code} onChange={set('code')} error={errors.code} />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}

      {modal?.type === 'floor' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={modal.floor ? 'Edit floor' : `Add floor to ${modal.block.name}`}
          initialValues={{ floorNumber: modal.floor?.floorNumber ?? '', label: modal.floor?.label ?? '' }}
          validate={(values) => (values.floorNumber === '' || Number.isNaN(Number(values.floorNumber)) ? { floorNumber: 'Enter the floor number (0 for ground)' } : {})}
          onSubmit={async (values) => {
            const body = { floorNumber: Number(values.floorNumber), label: values.label.trim() || null };
            if (modal.floor) await adminApi.hostels.updateFloor(modal.floor.id, body);
            else await adminApi.hostels.createFloor(modal.block.id, body);
            done(modal.floor ? 'Floor updated.' : 'Floor added.');
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Floor number" htmlFor="floor-number" error={errors.floorNumber} required hint="0 = ground floor">
                <Input id="floor-number" type="number" value={values.floorNumber} onChange={set('floorNumber')} error={errors.floorNumber} autoFocus />
              </FormField>
              <FormField label="Label" htmlFor="floor-label">
                <Input id="floor-label" placeholder="Third Floor" value={values.label} onChange={set('label')} />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}

      {modal?.type === 'room' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={`Add room to ${modal.block.name}`}
          description="Students can choose this room after scanning the hostel's QR code."
          initialValues={{ floorId: modal.block.floors[0]?.id ?? '', roomNumber: '', capacity: '2' }}
          validate={(values) => ({
            ...(values.floorId ? {} : { floorId: 'Choose a floor' }),
            ...(/^[A-Za-z0-9-]{1,20}$/.test(values.roomNumber.trim()) ? {} : { roomNumber: 'Enter a room number' }),
            ...(Number(values.capacity) >= 1 ? {} : { capacity: 'At least 1 bed' }),
          })}
          onSubmit={async (values) => {
            await adminApi.rooms.create({ floorId: Number(values.floorId), roomNumber: values.roomNumber.trim(), capacity: Number(values.capacity) });
            done(`Room ${values.roomNumber.trim().toUpperCase()} created.`);
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Floor" htmlFor="room-floor" error={errors.floorId} required>
                <Select id="room-floor" options={modal.block.floors.map((floor) => ({ value: floor.id, label: floor.label ?? `Floor ${floor.floorNumber}` }))} value={values.floorId} onChange={set('floorId')} />
              </FormField>
              <FormField label="Room number" htmlFor="room-number" error={errors.roomNumber} required>
                <Input id="room-number" className="uppercase" value={values.roomNumber} onChange={set('roomNumber')} error={errors.roomNumber} autoFocus />
              </FormField>
              <FormField label="Beds" htmlFor="room-capacity" error={errors.capacity} required>
                <Input id="room-capacity" type="number" min={1} max={50} value={values.capacity} onChange={set('capacity')} error={errors.capacity} />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}

      {modal?.type === 'bulk' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={`Add rooms to ${modal.block.name}`}
          description="Creates a numbered run of rooms (e.g. 301 to 310), each with its own QR code. Numbers that already exist are skipped."
          initialValues={{ floorId: modal.block.floors[0]?.id ?? '', prefix: '', from: '', to: '', capacity: '2' }}
          validate={(values) => ({
            ...(values.floorId ? {} : { floorId: 'Choose a floor' }),
            ...(values.from !== '' ? {} : { from: 'Enter the first number' }),
            ...(values.to !== '' && Number(values.to) >= Number(values.from) ? {} : { to: 'Must be ≥ the first number' }),
            ...(Number(values.capacity) >= 1 ? {} : { capacity: 'At least 1 bed' }),
          })}
          onSubmit={async (values) => {
            const result = await adminApi.rooms.bulkCreate({
              floorId: Number(values.floorId),
              prefix: values.prefix.trim(),
              from: Number(values.from),
              to: Number(values.to),
              capacity: Number(values.capacity),
            });
            done(`${result.created.length} room(s) created${result.skipped.length ? `, ${result.skipped.length} skipped (already existed)` : ''}.`);
          }}
        >
          {({ values, set, errors }) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Floor" htmlFor="bulk-floor" error={errors.floorId} required className="sm:col-span-2">
                <Select id="bulk-floor" options={modal.block.floors.map((floor) => ({ value: floor.id, label: floor.label ?? `Floor ${floor.floorNumber}` }))} value={values.floorId} onChange={set('floorId')} />
              </FormField>
              <FormField label="Prefix (optional)" htmlFor="bulk-prefix" hint='e.g. "B-" gives B-301'>
                <Input id="bulk-prefix" className="uppercase" value={values.prefix} onChange={set('prefix')} />
              </FormField>
              <FormField label="Beds per room" htmlFor="bulk-capacity" error={errors.capacity} required>
                <Input id="bulk-capacity" type="number" min={1} max={50} value={values.capacity} onChange={set('capacity')} error={errors.capacity} />
              </FormField>
              <FormField label="From number" htmlFor="bulk-from" error={errors.from} required>
                <Input id="bulk-from" type="number" value={values.from} onChange={set('from')} error={errors.from} />
              </FormField>
              <FormField label="To number" htmlFor="bulk-to" error={errors.to} required>
                <Input id="bulk-to" type="number" value={values.to} onChange={set('to')} error={errors.to} />
              </FormField>
            </div>
          )}
        </EntityFormModal>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        loading={busy}
        tone={confirm?.tone}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.label}
        onConfirm={runConfirm}
      />
    </>
  );
}
