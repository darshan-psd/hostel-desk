import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

const EMPTY = { id: null, name: '', code: '', aliases: '', isActive: true };

/**
 * Academic departments used by the student form and by import resolution.
 * Aliases ("CS", "Comp Sci") let spreadsheets use local spellings; a
 * department already used by students cannot be renamed.
 */
export default function AcademicDepartmentsDialog({ open, onClose }) {
  const toast = useToast();
  const { data, loading, reload } = useAsync((signal) => adminApi.academicDepartments.list({ signal }), []);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    const body = { name: form.name.trim(), code: form.code.trim() || null, aliases: form.aliases.split(',').map((a) => a.trim()).filter(Boolean), isActive: form.isActive };
    try {
      if (form.id) await adminApi.academicDepartments.update(form.id, body);
      else await adminApi.academicDepartments.create(body);
      toast.success('Department saved.');
      setForm(null);
      reload();
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Academic departments" size="lg"
      description="Departments offered in the student form and matched during Excel import (by name, code or alias).">
      {form ? (
        <form onSubmit={save} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <FormField label="Name" htmlFor="ad-name" required error={errors.name}><Input id="ad-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormField>
          <FormField label="Code" htmlFor="ad-code" error={errors.code}><Input id="ad-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="uppercase" /></FormField>
          <FormField label="Aliases" htmlFor="ad-aliases" hint="Comma-separated spellings used in spreadsheets" error={errors.aliases}>
            <Input id="ad-aliases" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
          </FormField>
          <Switch checked={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} label="Active" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)} disabled={saving}>Back</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end"><Button size="sm" leftIcon={Plus} onClick={() => { setErrors({}); setError(''); setForm(EMPTY); }}>Add department</Button></div>
          {loading ? <p className="text-sm text-slate-500">Loading…</p> : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {(data ?? []).map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{d.name} {d.code && <span className="font-mono text-xs text-slate-500">({d.code})</span>}</p>
                    {d.aliases?.length > 0 && <p className="truncate text-xs text-slate-500">Also: {d.aliases.join(', ')}</p>}
                  </div>
                  {!d.isActive && <Badge tone="gray">Inactive</Badge>}
                  <Button size="icon-sm" variant="ghost" aria-label={`Edit ${d.name}`}
                    onClick={() => { setErrors({}); setError(''); setForm({ id: d.id, name: d.name, code: d.code ?? '', aliases: (d.aliases ?? []).join(', '), isActive: d.isActive }); }}>
                    <Pencil className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
