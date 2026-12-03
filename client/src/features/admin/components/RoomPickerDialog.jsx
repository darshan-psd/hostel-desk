import { useState } from 'react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Select from '@/components/ui/Select.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';
import { toOptions, useLookups } from '../hooks/useLookups.js';

/** Transfer a student to another room with free beds. */
export default function RoomPickerDialog({ student, onClose, onTransferred }) {
  const lookups = useLookups();
  const [hostelId, setHostelId] = useState(student.room?.hostel.id ? String(student.room.hostel.id) : '');
  const [blockId, setBlockId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const rooms = useAsync(
    (signal) => (blockId ? adminApi.rooms.list({ blockId, occupancy: 'available', status: 'active', pageSize: 100 }, { signal }) : Promise.resolve({ items: [] })),
    [blockId],
  );
  const blocks = lookups.data?.hostels.find((hostel) => String(hostel.id) === hostelId)?.blocks ?? [];

  const submit = async () => {
    if (!roomId) {
      setError('Choose a room');
      return;
    }
    setSaving(true);
    try {
      onTransferred(await adminApi.students.transfer(student.id, { roomId: Number(roomId), notes: notes.trim() || null }));
    } catch (err) {
      setError(getFieldErrors(err).roomId ?? getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={`Transfer ${student.fullName}`}
      description={student.room ? `Currently in room ${student.room.roomNumber}, ${student.room.block.name}, ${student.room.hostel.name}.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            Transfer
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Hostel" htmlFor="transfer-hostel">
            <Select
              id="transfer-hostel"
              placeholder="Choose hostel"
              options={toOptions(lookups.data?.hostels)}
              value={hostelId}
              onChange={(event) => {
                setHostelId(event.target.value);
                setBlockId('');
                setRoomId('');
              }}
            />
          </FormField>
          <FormField label="Block" htmlFor="transfer-block">
            <Select
              id="transfer-block"
              placeholder="Choose block"
              options={toOptions(blocks)}
              value={blockId}
              disabled={!hostelId}
              onChange={(event) => {
                setBlockId(event.target.value);
                setRoomId('');
              }}
            />
          </FormField>
        </div>
        <FormField label="Room (only rooms with free beds)" htmlFor="transfer-room">
          <Select
            id="transfer-room"
            placeholder={blockId ? (rooms.loading ? 'Loading…' : rooms.data?.items.length ? 'Choose room' : 'No free rooms in this block') : 'Choose a block first'}
            options={(rooms.data?.items ?? [])
              .filter((room) => room.id !== student.room?.id)
              .map((room) => ({ value: room.id, label: `${room.roomNumber} (${room.location.floor.label ?? `Floor ${room.location.floor.number}`}) · ${room.available} free` }))}
            value={roomId}
            disabled={!blockId}
            onChange={(event) => setRoomId(event.target.value)}
          />
        </FormField>
        <FormField label="Note (optional)" htmlFor="transfer-note">
          <Input id="transfer-note" maxLength={300} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="e.g. Requested a quieter floor." />
        </FormField>
      </div>
    </Modal>
  );
}
