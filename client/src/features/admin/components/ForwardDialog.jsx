import { useState } from 'react';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Select from '@/components/ui/Select.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useConsole } from '@/hooks/useConsole.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/**
 * Forward a complaint to another department and/or supervisor. Choosing a
 * department pre-selects its default supervisor; supervisors are filtered
 * to those covering the chosen department.
 */
export default function ForwardDialog({ open, complaint, departments = [], supervisors = [], onClose, onForwarded }) {
  const { api } = useConsole();
  const [departmentId, setDepartmentId] = useState(complaint.department?.id ? String(complaint.department.id) : '');
  const [supervisorId, setSupervisorId] = useState(complaint.supervisor?.id ? String(complaint.supervisor.id) : '');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const activeDepartments = departments.filter((d) => d.isActive || d.id === complaint.department?.id);
  const covers = (supervisor, department) =>
    !department || !supervisor.departments?.length || supervisor.departments.some((d) => String(d.id) === department);
  const eligibleSupervisors = supervisors.filter((s) => covers(s, departmentId));

  const chooseDepartment = (value) => {
    setDepartmentId(value);
    setErrors({});
    const department = departments.find((d) => String(d.id) === value);
    if (department?.defaultSupervisorId) {
      setSupervisorId(String(department.defaultSupervisorId));
      return;
    }
    // No default: keep the chosen supervisor only if they also cover this department.
    const chosen = supervisors.find((s) => String(s.id) === supervisorId);
    if (!chosen || !covers(chosen, value)) setSupervisorId('');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!departmentId && !supervisorId) {
      setErrors({ departmentId: 'Choose a department or a supervisor' });
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const next = await api.complaints.forward(complaint.id, {
        departmentId: departmentId ? Number(departmentId) : undefined,
        supervisorId: supervisorId ? Number(supervisorId) : undefined,
        note: note.trim() || undefined,
      });
      onForwarded(next);
    } catch (error) {
      setErrors(getFieldErrors(error));
      setFormError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => {} : onClose}
      title="Forward complaint"
      description="Send this complaint to the department and supervisor who should handle it."
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}
        <FormField label="Department" htmlFor="forward-department" error={errors.departmentId}>
          <Select
            id="forward-department"
            value={departmentId}
            onChange={(event) => chooseDepartment(event.target.value)}
            placeholder="Keep current department"
            options={activeDepartments.map((d) => ({ value: String(d.id), label: d.name }))}
            error={errors.departmentId}
          />
        </FormField>
        <FormField label="Supervisor" htmlFor="forward-supervisor" error={errors.supervisorId} hint="Defaults to the department's supervisor.">
          <Select
            id="forward-supervisor"
            value={supervisorId}
            onChange={(event) => setSupervisorId(event.target.value)}
            placeholder="No supervisor"
            options={eligibleSupervisors.map((s) => ({
              value: String(s.id),
              label: `${s.fullName}${s.employeeCode ? ` (${s.employeeCode})` : ''}${Number(s.openSupervised) ? ` · ${s.openSupervised} open` : ''}`,
            }))}
            error={errors.supervisorId}
          />
        </FormField>
        <FormField label="Note" htmlFor="forward-note" error={errors.note}>
          <Textarea id="forward-note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional context for the new handler" />
        </FormField>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Forward
          </Button>
        </div>
      </form>
    </Modal>
  );
}
