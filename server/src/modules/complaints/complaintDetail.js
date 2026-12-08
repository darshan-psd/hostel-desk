import { CONSOLE_ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { assertComplaintInScope, loadScope } from '../access/scope.js';
import { getMaxComplaintImages, getReopenWindowDays } from '../settings/settings.service.js';
import * as complaintsRepository from './complaints.repository.js';
import { toComplaintDetail } from './complaints.mapper.js';
import { availableActions } from './workflow.js';

/** admin_only remarks are "management only": visible to every management role. */
const MANAGEMENT_REMARKS = ['all', 'staff_admin', 'admin_only'];
const REMARK_VISIBILITY_BY_ROLE = {
  admin: MANAGEMENT_REMARKS,
  warden: MANAGEMENT_REMARKS,
  estate_manager: MANAGEMENT_REMARKS,
  supervisor: MANAGEMENT_REMARKS,
  staff: ['all', 'staff_admin'],
  student: ['all'],
};

const notFound = () => ApiError.notFound('Complaint not found.', 'COMPLAINT_NOT_FOUND');

async function studentMayReopen(row) {
  const days = await getReopenWindowDays();
  if (!days) return true;
  const fixedAt = row.closed_at ?? row.verified_at ?? row.resolved_at;
  return !fixedAt || Date.now() - new Date(fixedAt).getTime() <= days * 86_400_000;
}

/**
 * Load a complaint for `viewer`, enforcing access:
 *  - students: only their own complaints;
 *  - staff: only complaints currently assigned to them, or that they completed;
 *  - wardens / estate managers / supervisors: only complaints in their scope;
 *  - admins: everything.
 * 404 (not 403) on denial so ids can't be probed.
 */
export async function loadComplaintDetail(complaintId, viewer) {
  const row = await complaintsRepository.findComplaint(complaintId);
  if (!row) throw notFound();
  if (viewer.role === 'student' && row.student_id !== viewer.id) throw notFound();
  const isManager = CONSOLE_ROLES.includes(viewer.role);
  if (isManager) assertComplaintInScope(await loadScope(viewer), row);

  const assignments = await complaintsRepository.listAssignments(complaintId);
  const openAssignment = assignments.find((assignment) => !assignment.ended_at) ?? null;
  const mine = assignments.filter((assignment) => assignment.staff_id === viewer.id);

  if (viewer.role === 'staff') {
    const hasAccess = mine.some((assignment) => !assignment.ended_at || assignment.completed_at);
    if (!hasAccess) throw notFound();
  }
  if (!isManager && !['staff', 'student'].includes(viewer.role)) throw notFound();

  const visibleAssignments = isManager
    ? assignments
    : {
        // Staff see only their own assignment rows (never who took over from them).
        staff: mine.slice(-1),
        student: openAssignment ? [openAssignment] : [],
      }[viewer.role];

  const [images, history, remarks, feedback, reopens, reopenAllowed] = await Promise.all([
    complaintsRepository.listImages(complaintId),
    complaintsRepository.listHistory(complaintId),
    complaintsRepository.listRemarks(complaintId, REMARK_VISIBILITY_BY_ROLE[viewer.role]),
    complaintsRepository.findFeedback(complaintId),
    complaintsRepository.listReopens(complaintId),
    viewer.role === 'student' ? studentMayReopen(row) : true,
  ]);

  const detail = toComplaintDetail({
    row,
    images,
    history,
    remarks,
    reopens,
    assignments: visibleAssignments,
    feedback: viewer.role === 'staff' ? null : feedback,
    actions: availableActions(viewer, row, { openAssignment, reopenAllowed }),
    viewerRole: viewer.role,
  });
  if (viewer.role === 'staff') {
    const used = await complaintsRepository.countCompletionImagesThisRound(complaintId);
    detail.completionPhotosRemaining = Math.max(0, (await getMaxComplaintImages()) - used);
  }
  return detail;
}
