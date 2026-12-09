import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Download, Eye, TicketCheck, X } from 'lucide-react';
import { outpassApi, wardenNoticeApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { useOutpassPortal, when } from '../outpassMeta.js';
import DecisionDialog from './DecisionDialog.jsx';
import { ApprovalCell, NoticeStatus, OutpassStatus, StudentCell, TwoLines } from './OutpassUI.jsx';

const yearSection = (student) => [student.academicYear && `Year ${student.academicYear}`, student.section && `Section ${student.section}`].filter(Boolean).join(' · ');
const approval = (level, header) => ({ key: `approval-${level}`, header, render: (row) => <ApprovalCell approval={row.approvals[level - 1]} /> });

const COLUMNS = {
  reference: { key: 'reference', header: 'Outpass no.', primary: true, render: (row) => <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">{row.outpassNumber ?? 'Draft'}</span> },
  student: { key: 'student', header: 'Student', render: (row) => <StudentCell student={row.student} /> },
  department: { key: 'department', header: 'Department', render: (row) => <TwoLines top={row.student.department} bottom={yearSection(row.student)} /> },
  hostel: { key: 'hostel', header: 'Hostel & room', render: (row) => <TwoLines top={row.student.hostel} bottom={row.student.room && `Room ${row.student.room}`} /> },
  type: { key: 'type', header: 'Type', render: (row) => row.type.name },
  destination: { key: 'destination', header: 'Destination', render: (row) => <span className="line-clamp-2 min-w-28">{row.destination}</span> },
  exit: { key: 'exit', header: 'Exit', render: (row) => <span className="whitespace-nowrap">{when(row.exitAt)}</span> },
  return: { key: 'return', header: 'Return', render: (row) => <span className="whitespace-nowrap">{when(row.returnAt)}</span> },
  submitted: { key: 'submitted', header: 'Submitted', hideOnMobile: true, render: (row) => <span className="whitespace-nowrap">{when(row.submittedAt)}</span> },
  mentor: approval(1, 'Mentor'),
  hod: approval(2, 'HOD'),
  dean: approval(3, 'Dean'),
  wardenStage: approval(4, 'Warden'),
  notice: { key: 'notice', header: 'Warden notified', render: (row) => <NoticeStatus notice={row.wardenNotification} /> },
  status: { key: 'status', header: 'Status', render: (row) => <OutpassStatus status={row.status} size="sm" /> },
};
const BY_ROLE = {
  student: ['reference', 'type', 'destination', 'exit', 'return', 'submitted', 'status'],
  mentor: ['reference', 'student', 'department', 'type', 'destination', 'exit', 'return', 'submitted', 'status'],
  hod: ['reference', 'student', 'department', 'type', 'mentor', 'exit', 'return', 'submitted', 'status'],
  dean: ['reference', 'student', 'department', 'hostel', 'type', 'mentor', 'hod', 'submitted', 'exit', 'return', 'status'],
  warden: ['reference', 'student', 'department', 'hostel', 'type', 'destination', 'exit', 'return', 'mentor', 'hod', 'dean', 'status'],
  admin: ['reference', 'student', 'department', 'hostel', 'type', 'mentor', 'hod', 'dean', 'wardenStage', 'exit', 'return', 'status'],
};

/** Outpasses with the columns and actions of the signed-in role. Rows open the details. */
export default function OutpassTable({ onChanged, compact = false, ...table }) {
  const { role, base, stage } = useOutpassPortal();
  const navigate = useNavigate();
  const toast = useToast();
  const [deciding, setDeciding] = useState(null);
  const [busy, setBusy] = useState(null);
  const open = (row) => navigate(row.can.edit ? `${base}/outpasses/${row.id}/edit` : `${base}/outpasses/${row.id}`);

  const run = async (key, action) => {
    setBusy(key);
    try {
      const result = await action();
      if (result?.message) toast.success(result.message);
      if (result) onChanged?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const actions = {
    key: 'actions',
    header: 'Actions',
    // Wide tables scroll sideways; the actions stay in view.
    className: 'sticky right-0 bg-white shadow-[-8px_0_8px_-8px_rgb(15_23_42/0.15)]',
    headerClassName: 'sticky right-0 bg-slate-50 shadow-[-8px_0_8px_-8px_rgb(15_23_42/0.15)]',
    render: (row) => (
      // Clicks here belong to the buttons, not to the row.
      <div className="flex flex-wrap items-center gap-1 md:flex-nowrap" onClick={(event) => event.stopPropagation()}>
        {row.can.decide && (
          <>
            <Button size="sm" variant="success" leftIcon={Check} title={stage.next ? `Approve & Forward to ${stage.next}` : 'Final Approve'} aria-label={`Approve ${row.outpassNumber}`} onClick={() => setDeciding({ outpass: row, decision: 'approve' })}>Approve</Button>
            <Button size="sm" variant="secondary" leftIcon={X} aria-label={`Reject ${row.outpassNumber}`} onClick={() => setDeciding({ outpass: row, decision: 'reject' })}>Reject</Button>
          </>
        )}
        {row.can.generate && <Button size="sm" leftIcon={TicketCheck} loading={busy === `g${row.id}`} onClick={() => run(`g${row.id}`, () => outpassApi.generate(row.id))}>Generate</Button>}
        {row.can.acknowledge && (
          <Button size="sm" variant="soft" loading={busy === `a${row.id}`} aria-label={`Acknowledge ${row.outpassNumber}`} onClick={() => run(`a${row.id}`, () => wardenNoticeApi.acknowledge(row.wardenNotification.id))}>Acknowledge</Button>
        )}
        {row.can.download && (
          <Button size="sm" variant="ghost" leftIcon={Download} title="Download outpass" aria-label={`Download ${row.outpassNumber}`} loading={busy === `d${row.id}`} onClick={() => run(`d${row.id}`, () => outpassApi.download(row, role === 'student'))} />
        )}
        <Button size="sm" variant="ghost" leftIcon={Eye} title="View details" aria-label={`View ${row.outpassNumber ?? 'draft'}`} onClick={() => open(row)} />
      </div>
    ),
  };
  const keys = compact ? BY_ROLE[role].filter((key) => !['hostel', 'department', 'submitted', 'notice', 'mentor', 'hod', 'dean', 'wardenStage', 'destination'].includes(key)) : BY_ROLE[role];

  return (
    <>
      <DataTable {...table} columns={[...keys.map((key) => COLUMNS[key]), actions]} onRowClick={open} rowClassName={(row) => (row.wardenNotification && !row.wardenNotification.readAt && role === 'warden' ? 'bg-brand-25' : undefined)} />
      {deciding && <DecisionDialog {...deciding} onClose={() => setDeciding(null)} onDone={() => onChanged?.()} />}
    </>
  );
}
