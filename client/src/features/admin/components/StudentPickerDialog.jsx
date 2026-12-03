import { useState } from 'react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Avatar from '@/components/ui/Avatar.jsx';
import Button from '@/components/ui/Button.jsx';
import Modal from '@/components/ui/Modal.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Spinner from '@/components/ui/Spinner.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';

/** Choose a registered student who has no room, and assign them. */
export default function StudentPickerDialog({ room, onClose, onAssigned }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const students = useAsync((signal) => adminApi.students.list({ search, roomStatus: 'unassigned', pageSize: 20 }, { signal }), [search]);

  const submit = async () => {
    if (!selected) {
      setError('Choose a student');
      return;
    }
    setSaving(true);
    try {
      onAssigned(await adminApi.rooms.assignStudent(room.id, { studentId: selected }));
    } catch (err) {
      setError(getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={`Assign a student to room ${room.roomNumber}`}
      description="Only registered students without a room are listed. To move a student from another room, use Transfer on their profile."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            Assign
          </Button>
        </>
      }
    >
      <div className="space-y-3 pb-2">
        {error && <Alert tone="error">{error}</Alert>}
        <SearchBar value={search} onSearch={setSearch} placeholder="Search name or register number…" />
        <div className="max-h-72 space-y-1.5 overflow-y-auto" role="radiogroup" aria-label="Student">
          {students.loading ? (
            <div className="grid place-items-center py-8 text-brand-600">
              <Spinner />
            </div>
          ) : students.data?.items.length ? (
            students.data.items.map((student) => (
              <label
                key={student.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 transition has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
                  selected === student.id ? 'border-brand-500 bg-brand-25' : 'border-slate-200 hover:border-slate-300',
                )}
              >
                <input type="radio" name="student" className="sr-only" checked={selected === student.id} onChange={() => setSelected(student.id)} />
                <Avatar name={student.fullName} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{student.fullName}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {student.registerNumber} · {student.department}
                  </span>
                </span>
              </label>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">No unassigned students found.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
