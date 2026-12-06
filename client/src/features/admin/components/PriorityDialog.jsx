import { useState } from 'react';
import { useConsole } from '@/hooks/useConsole.js';
import PriorityPicker from '@/components/complaints/PriorityPicker.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import { getErrorMessage } from '@/utils/errors.js';

export default function PriorityDialog({ open, onClose, complaint, onChanged }) {
  const { api } = useConsole();
  const [priority, setPriority] = useState(complaint.priority);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (priority === complaint.priority) {
      onClose();
      return;
    }
    setSaving(true);
    setError('');
    try {
      onChanged(await api.complaints.priority(complaint.id, { priority, note: note.trim() || null }));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      size="lg"
      title="Change priority"
      description="The target resolution time is recalculated, and the assigned staff member is notified."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            Save priority
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        {error && <Alert tone="error">{error}</Alert>}
        <PriorityPicker value={priority} onChange={setPriority} name="admin-priority" />
        <FormField label="Reason (optional, visible to the student)" htmlFor="priority-note">
          <Input id="priority-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Affects the whole floor." />
        </FormField>
      </div>
    </Modal>
  );
}
