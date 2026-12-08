import { useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, DoorOpen, FileSpreadsheet, Pencil, Power, QrCode, UserCheck } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatAcademicYear, formatDate, formatDateTime } from '@/utils/format.js';
import StudentFormModal from '../components/StudentFormModal.jsx';
import { STUDENT_ACCOUNT_STATUS, STUDENT_SOURCE, roomLabel } from '../students/studentMeta.js';

/**
 * A roster entry (added manually or by Excel import) that has not registered
 * yet. It has no account or password; the student activates it by scanning
 * the hostel QR code and verifying their email with a one-time code.
 */
export default function RosterStudentPage() {
  const { id } = useParams();
  const toast = useToast();
  const { base } = useConsole();
  const { data, loading, error, reload } = useAsync((signal) => adminApi.students.getRoster(id, { signal }), [id]);
  const [modal, setModal] = useState(null);
  useDocumentTitle(data?.fullName ?? 'Student');

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState onRetry={reload} message={getErrorMessage(error)} />;
  if (data?.registeredAs) return <Navigate to={`${base}/students/${data.registeredAs}`} replace />;

  const s = data;
  async function setActive(active, reason) {
    try {
      await adminApi.students.setRosterStatus(s.id, { active, reason });
      toast.success(active ? 'Student re-activated.' : 'Student deactivated. The entry is kept.');
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
      throw err;
    }
  }

  return (
    <>
      <Button to={`${base}/students`} variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">All students</Button>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar name={s.fullName} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{s.fullName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-mono">{s.registerNumber}</span>
            <Badge tone={STUDENT_ACCOUNT_STATUS[s.accountStatus]?.tone}>{STUDENT_ACCOUNT_STATUS[s.accountStatus]?.label}</Badge>
            <Badge tone={STUDENT_SOURCE[s.source]?.tone}>{STUDENT_SOURCE[s.source]?.label}</Badge>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" leftIcon={Pencil} onClick={() => setModal('edit')}>Edit</Button>
          {s.isActive
            ? <Button variant="ghost" leftIcon={Power} onClick={() => setModal('deactivate')}>Deactivate</Button>
            : <Button variant="secondary" leftIcon={UserCheck} onClick={() => setActive(true).catch(() => {})}>Re-activate</Button>}
        </div>
      </div>

      <Alert tone={s.isActive ? 'info' : 'warning'} className="mb-6" title={s.isActive ? 'Awaiting QR registration' : 'Deactivated'}>
        {s.isActive
          ? 'This student has no account yet. They register by scanning the hostel QR code and verifying their email with a one-time code; no password has been created and no email has been sent.'
          : `Deactivated ${formatDateTime(s.deactivatedAt)}${s.deactivationReason ? `: ${s.deactivationReason}` : ''}. The student cannot register until re-activated.`}
      </Alert>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Details" icon={QrCode} />
          <CardBody>
            <DescriptionList items={[
              { label: 'Department', value: s.department },
              { label: 'Course', value: s.course },
              { label: 'Academic year', value: formatAcademicYear(s.academicYear) },
              { label: 'Section', value: s.section },
              { label: 'Batch', value: s.batch },
              { label: 'Email', value: s.email },
              { label: 'Mobile', value: s.mobile },
              { label: 'Alternate mobile', value: s.alternateMobile },
              { label: 'Admission date', value: s.admissionDate ? formatDate(s.admissionDate) : null },
              { label: 'Expected graduation', value: s.expectedGraduationDate ? formatDate(s.expectedGraduationDate) : null },
              { label: 'Added', value: `${formatDateTime(s.createdAt)}${s.createdBy ? ` by ${s.createdBy}` : ''}` },
              { label: 'Last updated', value: s.updatedAt ? `${formatDateTime(s.updatedAt)}${s.updatedBy ? ` by ${s.updatedBy}` : ''}` : null },
            ]} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Reserved room" icon={DoorOpen} />
            <CardBody>
              {s.room
                ? <p className="text-sm"><span className="text-lg font-bold text-slate-900">{roomLabel(s.room)}</span>{s.bedNumber && <span className="block text-slate-500">Bed {s.bedNumber}</span>}
                  <span className="mt-2 block text-slate-500">The bed is held for this student; QR registration places them only in this room.</span></p>
                : <p className="text-sm text-slate-500">No room reserved. The student chooses a room when registering, or you can set one with Edit.</p>}
            </CardBody>
          </Card>
          {s.importSessionId && (
            <Card>
              <CardHeader title="Imported from Excel" icon={FileSpreadsheet} />
              <CardBody><Button to={`${base}/students/imports/${s.importSessionId}`} variant="link">Open the import session</Button></CardBody>
            </Card>
          )}
        </div>
      </div>

      {modal === 'edit' && <StudentFormModal open mode="roster" student={s} onClose={() => setModal(null)} onSaved={reload} />}
      {modal === 'deactivate' && (
        <ReasonDialog open title={`Deactivate ${s.fullName}?`} tone="danger" confirmLabel="Deactivate"
          description="The entry is kept, not deleted. A reserved bed stops counting against the room while the entry is inactive."
          onClose={() => setModal(null)} onSubmit={(reason) => setActive(false, reason)} />
      )}
    </>
  );
}
