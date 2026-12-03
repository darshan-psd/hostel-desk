import { ApiError } from '../../utils/ApiError.js';
import * as complaintsRepository from './complaints.repository.js';
import { toComplaintDetail } from './complaints.mapper.js';
import { availableActions } from './workflow.js';

const REMARK_VISIBILITY_BY_ROLE = {
  admin: ['all', 'staff_admin', 'admin_only'],
  staff: ['all', 'staff_admin'],
  student: ['all'],
};

const notFound = () => ApiError.notFound('Complaint not found.', 'COMPLAINT_NOT_FOUND');

/**
 * Load a complaint for `viewer`, enforcing access:
 *  - students: only their own complaints;
 *  - staff: only complaints currently assigned to them, or that they completed;
 *  - admins: everything.
 * 404 (not 403) on denial so ids can't be probed.
 */
export async function loadComplaintDetail(complaintId, viewer) {
  const row = await complaintsRepository.findComplaint(complaintId);
  if (!row) throw notFound();
  if (viewer.role === 'student' && row.student_id !== viewer.id) throw notFound();

  const assignments = await complaintsRepository.listAssignments(complaintId);
  const openAssignment = assignments.find((assignment) => !assignment.ended_at) ?? null;
  const mine = assignments.filter((assignment) => assignment.staff_id === viewer.id);

  if (viewer.role === 'staff') {
    const hasAccess = mine.some((assignment) => !assignment.ended_at || assignment.completed_at);
    if (!hasAccess) throw notFound();
  }

  const visibleAssignments = {
    admin: assignments,
    // Staff see only their own assignment rows (never who took over from them).
    staff: mine.slice(-1),
    student: openAssignment ? [openAssignment] : [],
  }[viewer.role];

  const [images, history, remarks, feedback] = await Promise.all([
    complaintsRepository.listImages(complaintId),
    complaintsRepository.listHistory(complaintId),
    complaintsRepository.listRemarks(complaintId, REMARK_VISIBILITY_BY_ROLE[viewer.role]),
    complaintsRepository.findFeedback(complaintId),
  ]);

  return toComplaintDetail({
    row,
    images,
    history,
    remarks,
    assignments: visibleAssignments,
    feedback: viewer.role === 'staff' ? null : feedback,
    actions: availableActions(viewer, row, { openAssignment }),
    viewerRole: viewer.role,
  });
}
