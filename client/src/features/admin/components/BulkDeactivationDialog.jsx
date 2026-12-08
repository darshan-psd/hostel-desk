import { useState } from 'react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Select from '@/components/ui/Select.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { ACADEMIC_STATUS, ACCOUNT_STATUS } from '@/constants/complaints.js';
import { usePagedRows } from '@/hooks/usePagedRows.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDate } from '@/utils/format.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

const academicOptions = Object.entries(ACADEMIC_STATUS).map(([value, meta]) => ({ value, label: meta.label }));

/**
 * Bulk deactivation in three explicit steps: choose a filter, review exactly
 * who would be affected (and untick anyone), then confirm with a reason.
 * Nothing changes until the final confirmation; the server applies it in one
 * transaction and records a batch id in each student's history.
 */
export default function BulkDeactivationDialog({ open, hostels = [], onClose, onDone }) {
  const toast = useToast();
  const [filters, setFilters] = useState({ graduationBefore: '', admissionYear: '', academicStatusFilter: '', hostelId: '' });
  const [preview, setPreview] = useState(null);
  const paged = usePagedRows(preview?.items ?? []);
  const [selected, setSelected] = useState(new Set());
  const [reason, setReason] = useState('');
  const [academicStatus, setAcademicStatus] = useState('graduated');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const setFilter = (key) => (event) => {
    setFilters((current) => ({ ...current, [key]: event.target.value }));
    setPreview(null);
  };

  const loadPreview = async () => {
    setBusy(true);
    setFormError('');
    setErrors({});
    try {
      const body = {
        graduationBefore: filters.graduationBefore || undefined,
        admissionYear: filters.admissionYear ? Number(filters.admissionYear) : undefined,
        academicStatusFilter: filters.academicStatusFilter || undefined,
        hostelId: filters.hostelId ? Number(filters.hostelId) : undefined,
      };
      const result = await adminApi.students.bulkPreview(body);
      setPreview(result);
      setSelected(new Set(result.items.filter((item) => item.eligible).map((item) => item.id)));
      setConfirmed(false);
    } catch (error) {
      setErrors(getFieldErrors(error));
      setFormError(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (reason.trim().length < 5) {
      setErrors({ reason: 'Enter a reason (at least 5 characters)' });
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const result = await adminApi.students.bulkDeactivate({ studentIds: [...selected], reason: reason.trim(), academicStatus: academicStatus || undefined });
      toast.success(`${result.deactivated} student account(s) deactivated successfully${result.skipped ? ` (${result.skipped} skipped)` : ''}. Previous complaint records have been preserved.`);
      onDone?.(result);
      onClose();
    } catch (error) {
      setErrors(getFieldErrors(error));
      setFormError(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      size="xl"
      title="Bulk deactivation"
      description="Deactivate graduated or departed students together. Their complaint history is kept and their beds are freed; they can no longer sign in or raise complaints."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {preview ? (
            <Button variant="danger" onClick={submit} loading={busy} disabled={!confirmed || selected.size === 0}>
              Deactivate {selected.size} student{selected.size === 1 ? '' : 's'}
            </Button>
          ) : (
            <Button onClick={loadPreview} loading={busy}>
              Preview affected students
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {formError && <Alert tone="error">{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Graduation on or before" htmlFor="bulk-grad" hint="Uses the actual date, or the expected date if not graduated yet." error={errors.graduationBefore}>
            <Input id="bulk-grad" type="date" value={filters.graduationBefore} onChange={setFilter('graduationBefore')} />
          </FormField>
          <FormField label="Admission year" htmlFor="bulk-admission" error={errors.admissionYear}>
            <Input id="bulk-admission" type="number" min="2000" max="2100" value={filters.admissionYear} onChange={setFilter('admissionYear')} placeholder="e.g. 2022" />
          </FormField>
          <FormField label="Academic status" htmlFor="bulk-academic">
            <Select id="bulk-academic" value={filters.academicStatusFilter} onChange={setFilter('academicStatusFilter')} placeholder="Any" options={academicOptions} />
          </FormField>
          <FormField label="Hostel" htmlFor="bulk-hostel">
            <Select id="bulk-hostel" value={filters.hostelId} onChange={setFilter('hostelId')} placeholder="All hostels" options={hostels.map((h) => ({ value: String(h.id), label: h.name }))} />
          </FormField>
        </div>
        {errors.studentIds && <Alert tone="warning">{errors.studentIds}</Alert>}

        {preview && (
          <>
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone="indigo">{preview.items.length} matched</Badge>
              <Badge tone="green">{preview.eligibleCount} can be deactivated</Badge>
              {preview.alreadyDeactivated > 0 && <Badge tone="gray">{preview.alreadyDeactivated} already deactivated</Badge>}
              {preview.withOpenComplaints > 0 && <Badge tone="amber">{preview.withOpenComplaints} with open complaints</Badge>}
              {preview.truncated && <Badge tone="red">Showing the first 500 — narrow the filter</Badge>}
            </div>
            {preview.items.length ? (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-2">
                        <span className="sr-only">Select</span>
                      </th>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Room</th>
                      <th className="px-3 py-2">Graduation</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paged.visible.map((item) => (
                      <tr key={item.id} className={item.eligible ? '' : 'opacity-50'}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            className="size-4 rounded border-slate-300"
                            aria-label={`Include ${item.fullName}`}
                            checked={selected.has(item.id)}
                            disabled={!item.eligible}
                            onChange={() => toggle(item.id)}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-800">{item.fullName}</p>
                          <p className="font-mono text-xs text-slate-500">{item.registerNumber}</p>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{item.location ?? '—'}</td>
                        <td className="px-3 py-2 text-slate-600">{formatDate(item.actualGraduationDate ?? item.expectedGraduationDate) || '—'}</td>
                        <td className="px-3 py-2">
                          <Badge tone={ACCOUNT_STATUS[item.accountStatus]?.tone ?? 'gray'}>{ACCOUNT_STATUS[item.accountStatus]?.label ?? item.accountStatus}</Badge>
                          {item.openComplaints > 0 && <span className="ml-1 text-xs text-amber-700">{item.openComplaints} open</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {paged.active && <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} />}
            {preview.items.length ? null : (
              <Alert tone="info">No students match these filters.</Alert>
            )}

            {preview.eligibleCount > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Reason" htmlFor="bulk-reason" required error={errors.reason} className="sm:col-span-2">
                  <Textarea id="bulk-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Batch of 2022 graduated in May 2026" />
                </FormField>
                <FormField label="Set academic status to" htmlFor="bulk-set-academic">
                  <Select id="bulk-set-academic" value={academicStatus} onChange={(event) => setAcademicStatus(event.target.value)} placeholder="Leave unchanged" options={academicOptions} />
                </FormField>
                <label className="flex items-start gap-2 self-end text-sm text-slate-700 sm:col-span-2">
                  <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
                  I have reviewed the list and want to deactivate the {selected.size} selected account{selected.size === 1 ? '' : 's'}.
                </label>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
