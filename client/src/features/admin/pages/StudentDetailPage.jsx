import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRightLeft, ClipboardList, DoorOpen, History, LogOut, Pencil } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import ComplaintCardList from '@/components/complaints/ComplaintCardList.jsx';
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
import { formatAcademicYear, formatDate, formatDateTime } from '@/utils/format.js';
import RoomPickerDialog from '../components/RoomPickerDialog.jsx';
import StudentFormModal from '../components/StudentFormModal.jsx';
import StudentLifecycleCard from '../components/StudentLifecycleCard.jsx';
import { STUDENT_SOURCE } from '../students/studentMeta.js';

const SOURCE_LABEL = { qr_registration: 'QR registration', admin_assignment: 'Assigned by admin', transfer: 'Transfer' };

export default function StudentDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const { api, base, isAdmin } = useConsole();
  const { data, loading, error, reload } = useAsync((signal) => api.students.get(id, { signal }), [id, api]);
  const [student, setStudent] = useState(null);
  const [modal, setModal] = useState(null);
  const current = student?.id === Number(id) ? student : data;
  useDocumentTitle(current?.fullName ?? 'Student');

  if (loading && !current) return <PageLoader />;
  if (error && !current) return <ErrorState onRetry={reload} />;

  return (
    <>
      <Button to={`${base}/students`} variant="ghost" size="sm" leftIcon={ArrowLeft} className="-ml-3 mb-3">
        All students
      </Button>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar name={current.fullName} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{current.fullName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-mono">{current.registerNumber}</span>
            {current.verifiedAt && <Badge tone="green">Verified ({current.verificationMethod === 'registry_otp' ? 'roster + email code' : 'by admin'})</Badge>}
            {!current.isActive && <Badge>Inactive</Badge>}
            {current.complaintRestricted && <Badge tone="red">Complaints restricted</Badge>}
            {STUDENT_SOURCE[current.source] && current.source !== 'qr' && <Badge tone={STUDENT_SOURCE[current.source].tone}>Added via {STUDENT_SOURCE[current.source].label}</Badge>}
          </p>
        </div>
        {isAdmin && <Button variant="secondary" leftIcon={Pencil} onClick={() => setModal('edit')}>Edit details</Button>}
      </div>
      {current.complaintStats && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Total complaints', current.complaintStats.total], ['Pending', current.complaintStats.pending], ['Resolved', current.complaintStats.resolved], ['Reopened', current.complaintStats.reopened]].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
              <p className="text-[13px] font-medium text-slate-500">{label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value ?? 0}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader title="Complaints" description={`${current.complaintCount} complaint(s), newest first.`} icon={ClipboardList} />
            <ComplaintCardList items={current.complaints} loading={false} linkTo={(item) => `${base}/complaints/${item.id}`} empty={{ title: 'No complaints raised' }} />
          </Card>
          <Card>
            <CardHeader title="Room history" icon={History} />
            <CardBody>
              {current.roomHistory.length ? (
                <ul className="space-y-2.5 text-sm">
                  {current.roomHistory.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {isAdmin ? (
                          <Link to={`/admin/rooms/${entry.room.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                            {entry.room.label}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-800">{entry.room.label}</span>
                        )}{' '}
                        <span className="text-slate-500">({SOURCE_LABEL[entry.source]})</span>
                      </span>
                      <span className="text-slate-500">
                        {formatDate(entry.assignedAt)} → {entry.vacatedAt ? formatDate(entry.vacatedAt) : <span className="font-medium text-emerald-700">present</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No room assignments yet.</p>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Current room" icon={DoorOpen} />
            <CardBody>
              {current.room ? (
                <div className="space-y-4">
                  <div>
                    {isAdmin ? (
                      <Link to={`/admin/rooms/${current.room.id}`} className="text-lg font-bold text-slate-900 hover:text-brand-700">
                        Room {current.room.roomNumber}
                      </Link>
                    ) : (
                      <p className="text-lg font-bold text-slate-900">Room {current.room.roomNumber}</p>
                    )}
                    <p className="text-sm text-slate-500">
                      {current.room.hostel.name} · {current.room.block.name} · since {formatDate(current.room.assignedAt)}
                    </p>
                  </div>
                  {isAdmin && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" leftIcon={ArrowRightLeft} onClick={() => setModal('transfer')}>
                      Transfer
                    </Button>
                    <Button size="sm" variant="ghost" leftIcon={LogOut} onClick={() => setModal('vacate')}>
                      Vacate
                    </Button>
                  </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  {isAdmin
                    ? "No room. Assign one from a room's page (Rooms → open a room → Assign student), or the student can scan the hostel QR code and choose their room."
                    : 'No room assigned.'}
                </p>
              )}
            </CardBody>
          </Card>
          <StudentLifecycleCard student={current} onChanged={() => { setStudent(null); reload(); }} />
          <Card>
            <CardHeader title="Profile" />
            <CardBody>
              <DescriptionList
                columns={1}
                items={[
                  { label: 'Department', value: current.department },
                  { label: 'Course', value: current.course },
                  { label: 'Academic year', value: formatAcademicYear(current.academicYear) },
                  { label: 'Batch', value: current.batch },
                  { label: 'Admission date', value: current.admissionDate ? formatDate(current.admissionDate) : null },
                  { label: 'Expected graduation', value: current.expectedGraduationDate ? formatDate(current.expectedGraduationDate) : null },
                  { label: 'Email', value: current.email },
                  { label: 'Mobile', value: current.mobile ?? '—' },
                  { label: 'Alternate mobile', value: current.alternateMobile },
                  { label: 'Bed', value: current.bedNumber },
                  { label: 'Registered', value: formatDate(current.createdAt) },
                  { label: 'Last sign-in', value: formatDateTime(current.lastLoginAt) },
                ]}
              />
            </CardBody>
          </Card>
        </div>
      </div>

      {modal === 'edit' && (
        <StudentFormModal open mode="account" student={current} onClose={() => setModal(null)} onSaved={() => { setStudent(null); reload(); }} />
      )}
      {modal === 'transfer' && (
        <RoomPickerDialog
          student={current}
          onClose={() => setModal(null)}
          onTransferred={(updated) => {
            setStudent(updated);
            setModal(null);
            toast.success('Student transferred.');
          }}
        />
      )}
      {modal === 'vacate' && (
        <ReasonDialog
          open
          onClose={() => setModal(null)}
          title={`Vacate ${current.fullName}'s room?`}
          description="They won't be able to raise complaints until they have a room again."
          label="Note"
          required={false}
          fieldName="notes"
          tone="danger"
          confirmLabel="Vacate room"
          onSubmit={async (notes) => {
            setStudent(await adminApi.students.vacate(current.id, notes));
            toast.success('Room vacated.');
          }}
        />
      )}
    </>
  );
}
