import { useState } from 'react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Select from '@/components/ui/Select.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { STUDENT_REPORT_TYPES } from '../students/studentMeta.js';

const FORMATS = [{ value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'csv', label: 'CSV' }, { value: 'pdf', label: 'PDF' }];
const DATED = ['registrations', 'imports', 'complaints'];

/** Export the filtered student directory, or a student report, as Excel, CSV or PDF. Exports are audited. */
export default function StudentExportDialog({ open, onClose, filters }) {
  const toast = useToast();
  const [report, setReport] = useState('students');
  const [format, setFormat] = useState('xlsx');
  const [range, setRange] = useState({ from: '', to: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      await adminApi.students.export({ ...filters, ...(DATED.includes(report) ? range : {}), report, format });
      toast.success('Export downloaded.');
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title="Export students"
      description="Exports use the filters currently applied to the student list. Personal details are included only in student-level reports."
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={run} loading={busy}>Download</Button></>}>
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <FormField label="Report" htmlFor="ex-report"><Select id="ex-report" value={report} onChange={(e) => setReport(e.target.value)} options={STUDENT_REPORT_TYPES} /></FormField>
        <FormField label="Format" htmlFor="ex-format"><Select id="ex-format" value={format} onChange={(e) => setFormat(e.target.value)} options={FORMATS} /></FormField>
        {DATED.includes(report) && (
          <div className="grid grid-cols-2 gap-3">
            <FormField label="From" htmlFor="ex-from"><Input id="ex-from" type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></FormField>
            <FormField label="To" htmlFor="ex-to"><Input id="ex-to" type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></FormField>
          </div>
        )}
      </div>
    </Modal>
  );
}
