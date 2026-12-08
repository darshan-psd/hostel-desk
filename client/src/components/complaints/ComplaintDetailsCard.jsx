import { FileText } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import { formatAcademicYear, formatDateTime } from '@/utils/format.js';
import PhotoGrid from './PhotoGrid.jsx';

/** Problem details, location, (optionally) student details and photos. */
export default function ComplaintDetailsCard({ complaint, showStudent = false, showContact = false }) {
  const { location, student } = complaint;
  const items = [
    { label: 'Category', value: complaint.category.name },
    { label: 'Problem', value: complaint.problem.isOther ? `Other: ${complaint.customProblem}` : complaint.problem.title },
    ...(complaint.stateClassification ? [{ label: 'State / menu section', value: complaint.stateClassification.name }] : []),
    ...(complaint.department ? [{ label: 'Handled by', value: complaint.department.name }] : []),
    ...(complaint.supervisor ? [{ label: 'Supervisor', value: `${complaint.supervisor.fullName}${showContact && complaint.supervisor.isActive === false ? ' (deactivated)' : ''}` }] : []),
    { label: 'Location', value: `Room ${location.roomNumber}, ${location.floor.label ?? `Floor ${location.floor.number}`}, ${location.block.name}, ${location.hostel.name}` },
    { label: 'Submitted', value: formatDateTime(complaint.createdAt) },
  ];
  if (showStudent) {
    items.push({ label: 'Student', value: `${student.fullName} (${student.registerNumber})` });
    items.push({ label: 'Department', value: `${student.department}, ${formatAcademicYear(student.academicYear)}` });
    if (showContact) {
      items.push({ label: 'Mobile', value: student.mobile ?? '—' });
      items.push({ label: 'Email', value: student.email });
    }
  }

  return (
    <Card>
      <CardHeader title="Complaint details" icon={FileText} />
      <CardBody className="space-y-6">
        <DescriptionList items={items} />
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Description</p>
          <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">{complaint.description || 'No additional details.'}</p>
        </div>
        <div>
          <p className="mb-2.5 text-xs font-medium uppercase tracking-wide text-slate-400">Photos from the student</p>
          <PhotoGrid images={complaint.images.complaint} />
        </div>
        {complaint.resolutionNotes && (
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Resolution notes</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">{complaint.resolutionNotes}</p>
          </div>
        )}
        {complaint.images.completion.length > 0 && (
          <div>
            <p className="mb-2.5 text-xs font-medium uppercase tracking-wide text-slate-400">Completion photos</p>
            <PhotoGrid images={complaint.images.completion} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}
