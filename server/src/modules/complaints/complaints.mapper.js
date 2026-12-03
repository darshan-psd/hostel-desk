import { signFileUrl } from '../../utils/signedUrl.js';

/** What everyone sees as the complaint's headline. */
export const complaintTitle = (row) => row.custom_problem || row.problem_title;

export function toImageDto(image) {
  return {
    id: image.id,
    kind: image.kind,
    url: signFileUrl('complaint-images', image.id),
    mimeType: image.mime_type,
    sizeBytes: image.size_bytes,
    originalName: image.original_name,
    createdAt: image.created_at,
  };
}

/** Compact shape used on dashboards (student recent list). */
export function toComplaintSummary(row) {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    title: complaintTitle(row),
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    problemTitle: row.problem_title,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    statusChangedAt: row.status_changed_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

/** Row from complaints.query#listComplaints. */
export function toListItem(row) {
  return {
    ...toComplaintSummary(row),
    dueAt: row.due_at,
    isOverdue: row.is_overdue,
    reopenCount: row.reopen_count,
    student: { id: row.student_id, fullName: row.student_name, registerNumber: row.register_number },
    location: {
      hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
      block: { id: row.block_id, name: row.block_name, code: row.block_code },
      roomId: row.room_id,
      roomNumber: row.room_number,
    },
    staff: row.staff_id ? { id: row.staff_id, fullName: row.staff_name } : null,
    assignedAt: row.assigned_at ?? null,
    ...(row.my_completed_at !== undefined ? { myCompletedAt: row.my_completed_at } : {}),
  };
}

function toAssignmentDto(row, { includeContact }) {
  return {
    id: row.id,
    staff: {
      id: row.staff_id,
      fullName: row.staff_name,
      staffCode: row.staff_code,
      category: row.staff_category,
      ...(includeContact ? { mobile: row.staff_mobile, email: row.staff_email, availability: row.availability } : {}),
    },
    assignedAt: row.assigned_at,
    assignedBy: row.assigned_by_name,
    note: row.note,
    acceptedAt: row.accepted_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    endedAt: row.ended_at,
    endReason: row.end_reason,
  };
}

/**
 * Full complaint detail, shaped for the viewer's role:
 *  - students see their own complaint, public remarks and who is assigned;
 *  - staff see what they need to do the work (no student contact details);
 *  - admins see everything, including contact details and assignment history.
 */
export function toComplaintDetail({ row, images, history, remarks, assignments, feedback, actions, viewerRole }) {
  const isAdmin = viewerRole === 'admin';
  const open = assignments.find((assignment) => !assignment.ended_at);
  return {
    id: row.id,
    ticketId: row.ticket_id,
    title: complaintTitle(row),
    category: { id: row.category_id, name: row.category_name, icon: row.category_icon },
    problem: { id: row.problem_id, title: row.problem_title, isOther: row.is_other },
    customProblem: row.custom_problem,
    description: row.description,
    priority: row.priority,
    status: row.status,
    statusChangedAt: row.status_changed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dueAt: row.due_at,
    isOverdue: row.is_overdue,
    resolvedAt: row.resolved_at,
    reopenCount: row.reopen_count,
    location: {
      hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
      block: { id: row.block_id, name: row.block_name, code: row.block_code },
      floor: { number: row.floor_number, label: row.floor_label },
      roomId: row.room_id,
      roomNumber: row.room_number,
    },
    student: {
      id: row.student_id,
      fullName: row.student_name,
      registerNumber: row.register_number,
      department: row.student_department,
      academicYear: row.academic_year,
      ...(isAdmin ? { email: row.student_email, mobile: row.student_mobile } : {}),
    },
    assignment: open ? toAssignmentDto(open, { includeContact: isAdmin }) : null,
    ...(isAdmin ? { assignments: assignments.map((a) => toAssignmentDto(a, { includeContact: true })) } : {}),
    images: {
      complaint: images.filter((image) => image.kind === 'complaint').map(toImageDto),
      completion: images.filter((image) => image.kind === 'completion').map(toImageDto),
    },
    timeline: history.map((entry) => ({
      id: entry.id,
      fromStatus: entry.from_status,
      toStatus: entry.to_status,
      note: entry.note,
      actor: { name: entry.actor_name ?? (entry.actor_role === 'system' ? 'System' : null), role: entry.actor_role },
      createdAt: entry.created_at,
    })),
    remarks: remarks.map((remark) => ({
      id: remark.id,
      body: remark.body,
      visibility: remark.visibility,
      isImportant: remark.is_important,
      author: { name: remark.author_name, role: remark.author_role },
      createdAt: remark.created_at,
    })),
    feedback: feedback
      ? { rating: feedback.rating, comments: feedback.comments, createdAt: feedback.created_at, updatedAt: feedback.updated_at }
      : null,
    actions,
  };
}
