import { useState } from 'react';
import { useConsole } from '@/hooks/useConsole.js';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Select from '@/components/ui/Select.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { REMARK_VISIBILITY } from '@/constants/complaints.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

export default function AdminRemarkForm({ complaintId, onAdded }) {
  const { api } = useConsole();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState('all');
  const [important, setImportant] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!body.trim()) {
      setError('Write a remark first');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.complaints.remark(complaintId, { body: body.trim(), visibility, isImportant: visibility === 'all' && important });
      setBody('');
      setImportant(false);
      toast.success('Remark added.');
      onAdded(updated);
    } catch (err) {
      setError(getFieldErrors(err).body ?? getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3 border-t border-slate-100 pt-5">
      <FormField label="Add a remark" htmlFor="admin-remark" error={error}>
        <Textarea
          id="admin-remark"
          rows={2}
          maxLength={2000}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setError('');
          }}
          error={error}
          placeholder="Write an update or instruction…"
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <span>Visible to</span>
          <Select
            className="h-9 w-44"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value)}
            options={Object.entries(REMARK_VISIBILITY).map(([value, meta]) => ({ value, label: meta.label }))}
            aria-label="Remark visibility"
          />
        </label>
        {visibility === 'all' && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={important} onChange={(event) => setImportant(event.target.checked)} />
            Important (notify the student)
          </label>
        )}
        <Button type="submit" size="sm" variant="secondary" loading={saving} className="ml-auto">
          Add remark
        </Button>
      </div>
    </form>
  );
}
