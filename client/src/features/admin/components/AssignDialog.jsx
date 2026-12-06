import { useMemo, useState } from 'react';
import { UserCheck } from 'lucide-react';
import { useConsole } from '@/hooks/useConsole.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { STAFF_AVAILABILITY } from '@/constants/roles.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/** Pick a staff member (matching category first) and assign / reassign. */
export default function AssignDialog({ open, onClose, complaint, staff = [], onAssigned }) {
  const { api } = useConsole();
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const currentId = complaint.assignment?.staff.id;

  const departmentId = complaint.department?.id;
  const matches = useMemo(
    () => (member) => (departmentId ? member.department?.id === departmentId : false) || member.category?.id === complaint.category.id,
    [departmentId, complaint.category.id],
  );
  const groupName = complaint.department?.name ?? complaint.category.name;

  const candidates = useMemo(() => {
    const sorted = [...staff].sort((a, b) => {
      const aMatch = matches(a) ? 0 : 1;
      const bMatch = matches(b) ? 0 : 1;
      const aAway = ['on_leave', 'off_duty'].includes(a.availability) ? 1 : 0;
      const bAway = ['on_leave', 'off_duty'].includes(b.availability) ? 1 : 0;
      return aMatch - bMatch || aAway - bAway || a.openAssignments - b.openAssignments || a.fullName.localeCompare(b.fullName);
    });
    return showAll ? sorted : sorted.filter((member) => matches(member) || (!member.category && !member.department));
  }, [staff, matches, showAll]);

  const submit = async () => {
    if (!selected) {
      setError('Choose a staff member');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.complaints.assign(complaint.id, { staffId: selected, note: note.trim() || null });
      onAssigned(updated);
    } catch (err) {
      setError(getFieldErrors(err).staffId ?? getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      size="lg"
      title={currentId ? 'Reassign complaint' : 'Assign maintenance staff'}
      description={`${complaint.ticketId} · ${groupName}. Staff in this department are listed first; the least busy at the top.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button leftIcon={UserCheck} onClick={submit} loading={saving}>
            {currentId ? 'Reassign' : 'Assign'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        {error && <Alert tone="error">{error}</Alert>}
        <div role="radiogroup" aria-label="Staff member" className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {candidates.length === 0 && <p className="text-sm text-slate-500">No staff in this department. Show all staff instead.</p>}
          {candidates.map((member) => {
            const availability = STAFF_AVAILABILITY[member.availability];
            const isCurrent = member.id === currentId;
            return (
              <label
                key={member.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
                  selected === member.id ? 'border-brand-500 bg-brand-25 ring-4 ring-brand-500/15' : 'border-slate-200 hover:border-slate-300',
                )}
              >
                <input type="radio" name="staff" className="sr-only" checked={selected === member.id} onChange={() => setSelected(member.id)} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    {member.fullName}
                    {isCurrent && <Badge tone="brand" size="sm">Current</Badge>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {member.staffCode} · {member.department?.name ?? member.category?.name ?? 'General'}
                    {member.specialization ? ` · ${member.specialization}` : ''} · {member.hostel?.name ?? 'All hostels'}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge tone={availability?.tone} dot size="sm">
                    {availability?.label}
                  </Badge>
                  <span className="text-xs text-slate-500">{member.openAssignments} open</span>
                </div>
              </label>
            );
          })}
        </div>
        <button type="button" onClick={() => setShowAll((value) => !value)} className="text-sm font-semibold text-brand-700">
          {showAll ? `Show only ${groupName} staff` : 'Show all staff'}
        </button>
        <FormField label="Note for the staff member (optional)" htmlFor="assign-note">
          <Textarea id="assign-note" rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Student available after 4 pm." />
        </FormField>
      </div>
    </Modal>
  );
}
