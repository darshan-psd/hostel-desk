import { withTransaction } from '../../config/db.js';
import { PRIORITY_LABELS } from '../../constants/complaints.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAdminAction } from '../audit/audit.service.js';
import * as notifications from '../notifications/notifications.service.js';
import { getMaxComplaintImages, getSlaHours } from '../settings/settings.service.js';
import { findActiveStaffMember } from '../staff/staff.repository.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { discardImages, inspectImages, storeImages } from './complaintImages.js';
import * as complaintsRepository from './complaints.repository.js';
import { assertTransition, changeStatus, isTerminal } from './workflow.js';

/**
 * Every complaint action runs in one transaction with the complaint row locked,
 * so two people acting at once can't both move it. Status history, remarks,
 * notifications and audit entries are written in the same transaction.
 */

const notFound = () => ApiError.notFound('Complaint not found.', 'COMPLAINT_NOT_FOUND');

async function withComplaint(complaintId, work) {
  return withTransaction(async (db) => {
    const complaint = await complaintsRepository.lockComplaint(complaintId, db);
    if (!complaint) throw notFound();
    complaint.title = complaint.custom_problem || complaint.problem_title;
    const open = await complaintsRepository.findOpenAssignment(complaintId, db);
    const context = await complaintsRepository.findNotificationContext(complaintId, db);
    return work(db, complaint, open, context);
  });
}

const forEvent = (complaint) => ({
  id: complaint.id,
  ticketId: complaint.ticket_id,
  title: complaint.title,
  studentId: complaint.student_id,
  priority: complaint.priority,
});

const audit = (db, actor, complaint, action, previous, next) =>
  recordAdminAction(db, actor, {
    action,
    entityType: 'complaint',
    entityId: complaint.id,
    entityLabel: complaint.ticket_id,
    previous,
    next,
  });

async function endAssignment(db, assignmentId, actorId, reason) {
  await db.query(
    'UPDATE complaint_assignments SET ended_at = now(), ended_by = $2, end_reason = $3 WHERE id = $1 AND ended_at IS NULL',
    [assignmentId, actorId, reason],
  );
}

const detailFor = (actor, complaintId) => loadComplaintDetail(complaintId, actor);

// ═══════════════════════════════════════════════════════════════════════════
// Admin
// ═══════════════════════════════════════════════════════════════════════════

export async function review(actor, complaintId, { note }) {
  await withComplaint(complaintId, async (db, complaint) => {
    assertTransition('review', 'admin', complaint.status);
    const from = complaint.status;
    await changeStatus(db, complaint, 'reviewed', { actorId: actor.id, actorRole: 'admin', note });
    await notifications.complaintEvent(db, 'reviewed', { complaint: forEvent(complaint), note });
    await audit(db, actor, complaint, 'complaint.reviewed', { status: from }, { status: 'reviewed' });
  });
  return detailFor(actor, complaintId);
}

export async function assign(actor, complaintId, { staffId, note }) {
  await withComplaint(complaintId, async (db, complaint, open, context) => {
    assertTransition('assign', 'admin', complaint.status);
    const staff = await findActiveStaffMember(staffId, db);
    if (!staff) {
      throw ApiError.validation('Choose an active staff member.', { staffId: 'Choose an active maintenance staff member' });
    }
    if (open && open.staff_id === staffId && ['assigned', 'accepted', 'in_progress'].includes(complaint.status)) {
      throw ApiError.conflict(`This complaint is already assigned to ${staff.full_name}.`, 'ALREADY_ASSIGNED');
    }

    const reassigning = Boolean(open);
    if (open) await endAssignment(db, open.id, actor.id, 'reassigned');
    await db.query(
      'INSERT INTO complaint_assignments (complaint_id, staff_id, assigned_by, note) VALUES ($1, $2, $3, $4)',
      [complaint.id, staffId, actor.id, note],
    );

    const from = complaint.status;
    await changeStatus(db, complaint, 'assigned', {
      actorId: actor.id,
      actorRole: 'admin',
      note: `${reassigning ? 'Reassigned' : 'Assigned'} to ${staff.full_name}${note ? `. ${note}` : ''}`,
    });
    await notifications.complaintEvent(db, reassigning ? 'reassigned' : 'assigned', {
      complaint: forEvent(complaint),
      actor,
      staffId,
      staffName: staff.full_name,
      previousStaffId: open?.staff_id,
      note,
      location: context.location,
      studentName: context.studentName,
      category: complaint.category_name,
      description: complaint.description,
    });
    await audit(
      db,
      actor,
      complaint,
      reassigning ? 'complaint.reassigned' : 'complaint.assigned',
      { status: from, staff: open?.staff_name ?? null },
      { status: 'assigned', staff: staff.full_name },
    );
  });
  return detailFor(actor, complaintId);
}

export async function changePriority(actor, complaintId, { priority, note }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    if (isTerminal(complaint.status)) {
      throw ApiError.conflict("Priority can't be changed on a closed complaint.", 'INVALID_TRANSITION');
    }
    if (complaint.priority === priority) {
      throw ApiError.conflict(`Priority is already ${PRIORITY_LABELS[priority]}.`, 'NO_CHANGE');
    }
    const previous = complaint.priority;
    const slaHours = (await getSlaHours())[priority];
    const dueAt = new Date(new Date(complaint.created_at).getTime() + slaHours * 3600_000);
    await db.query(
      `UPDATE complaints
          SET priority = $2, due_at = $3,
              overdue_notified_at = CASE WHEN $3 > now() THEN NULL ELSE overdue_notified_at END
        WHERE id = $1`,
      [complaint.id, priority, dueAt],
    );
    complaint.priority = priority;
    await complaintsRepository.insertRemark(
      {
        complaintId: complaint.id,
        authorId: actor.id,
        authorRole: 'admin',
        body: `Priority changed from ${PRIORITY_LABELS[previous]} to ${PRIORITY_LABELS[priority]}.${note ? ` ${note}` : ''}`,
      },
      db,
    );
    await notifications.complaintEvent(db, 'priority_changed', {
      complaint: forEvent(complaint),
      staffId: open?.staff_id,
      previousPriority: previous,
    });
    await audit(db, actor, complaint, 'complaint.priority_changed', { priority: previous }, { priority });
  });
  return detailFor(actor, complaintId);
}

export async function addAdminRemark(actor, complaintId, { body, visibility, isImportant }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    const important = visibility === 'all' && Boolean(isImportant);
    const remark = await complaintsRepository.insertRemark(
      { complaintId: complaint.id, authorId: actor.id, authorRole: 'admin', body, visibility, isImportant: important },
      db,
    );
    await notifications.complaintEvent(db, 'remark', {
      complaint: forEvent(complaint),
      actor,
      staffId: open?.staff_id,
      note: body,
      remark: { visibility, isImportant: important },
    });
    await audit(db, actor, complaint, 'complaint.remark_added', null, { remarkId: remark.id, visibility, isImportant: important });
  });
  return detailFor(actor, complaintId);
}

export async function approve(actor, complaintId, { note }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    assertTransition('approve', 'admin', complaint.status);
    await changeStatus(db, complaint, 'resolved', { actorId: actor.id, actorRole: 'admin', note: note ?? 'Work approved' });
    await notifications.complaintEvent(db, 'resolved', { complaint: forEvent(complaint), staffId: open?.staff_id });
    await audit(db, actor, complaint, 'complaint.resolved', { status: 'admin_review' }, { status: 'resolved' });
  });
  return detailFor(actor, complaintId);
}

export async function requestRework(actor, complaintId, { note }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    assertTransition('rework', 'admin', complaint.status);
    if (open) await db.query('UPDATE complaint_assignments SET completed_at = NULL WHERE id = $1', [open.id]);
    await changeStatus(db, complaint, 'in_progress', { actorId: actor.id, actorRole: 'admin', note: `Rework requested: ${note}` });
    await notifications.complaintEvent(db, 'rework', { complaint: forEvent(complaint), staffId: open?.staff_id, note });
    await audit(db, actor, complaint, 'complaint.rework_requested', { status: 'admin_review' }, { status: 'in_progress', note });
  });
  return detailFor(actor, complaintId);
}

async function close(actor, complaintId, action, toStatus, reason) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    assertTransition(action, 'admin', complaint.status);
    const from = complaint.status;
    if (open) await endAssignment(db, open.id, actor.id, toStatus);
    await changeStatus(db, complaint, toStatus, { actorId: actor.id, actorRole: 'admin', note: reason });
    await notifications.complaintEvent(db, toStatus, { complaint: forEvent(complaint), staffId: open?.staff_id, note: reason });
    await audit(db, actor, complaint, `complaint.${toStatus}`, { status: from }, { status: toStatus, reason });
  });
  return detailFor(actor, complaintId);
}

export const reject = (actor, complaintId, { reason }) => close(actor, complaintId, 'reject', 'rejected', reason);
export const cancel = (actor, complaintId, { reason }) => close(actor, complaintId, 'cancel', 'cancelled', reason);

export async function reopenByAdmin(actor, complaintId, { reason }) {
  await withComplaint(complaintId, async (db, complaint, open, context) => {
    assertTransition('reopen', 'admin', complaint.status);
    const from = complaint.status;
    await changeStatus(db, complaint, 'reopened', { actorId: actor.id, actorRole: 'admin', note: reason });
    await notifications.complaintEvent(db, 'reopened', {
      complaint: forEvent(complaint),
      actor,
      staffId: open?.staff_id,
      studentName: context.studentName,
      note: reason,
    });
    await audit(db, actor, complaint, 'complaint.reopened', { status: from }, { status: 'reopened', reason });
  });
  return detailFor(actor, complaintId);
}

// ═══════════════════════════════════════════════════════════════════════════
// Maintenance staff — only on complaints currently assigned to them
// ═══════════════════════════════════════════════════════════════════════════

function requireMine(open, actor) {
  if (!open || open.staff_id !== actor.id) throw notFound();
}

export async function accept(actor, complaintId) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    requireMine(open, actor);
    assertTransition('accept', 'staff', complaint.status);
    await db.query(
      'UPDATE complaint_assignments SET acknowledged_at = COALESCE(acknowledged_at, now()), accepted_at = now() WHERE id = $1',
      [open.id],
    );
    await changeStatus(db, complaint, 'accepted', { actorId: actor.id, actorRole: 'staff' });
    await notifications.complaintEvent(db, 'accepted', { complaint: forEvent(complaint), staffName: actor.fullName });
  });
  return detailFor(actor, complaintId);
}

export async function start(actor, complaintId) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    requireMine(open, actor);
    assertTransition('start', 'staff', complaint.status);
    await db.query('UPDATE complaint_assignments SET started_at = COALESCE(started_at, now()) WHERE id = $1', [open.id]);
    await changeStatus(db, complaint, 'in_progress', { actorId: actor.id, actorRole: 'staff' });
    await notifications.complaintEvent(db, 'started', { complaint: forEvent(complaint), staffName: actor.fullName });
  });
  return detailFor(actor, complaintId);
}

export async function addStaffRemark(actor, complaintId, { body }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    requireMine(open, actor);
    if (isTerminal(complaint.status)) throw ApiError.conflict('This complaint is closed.', 'INVALID_TRANSITION');
    await complaintsRepository.insertRemark({ complaintId: complaint.id, authorId: actor.id, authorRole: 'staff', body }, db);
  });
  return detailFor(actor, complaintId);
}

/** Inspect + store completion photos before taking the row lock; undo on failure. */
async function withCompletionPhotos(complaintId, files, work) {
  if (!files.length) return withComplaint(complaintId, (db, complaint, open, context) => work(db, complaint, open, context, []));
  const remaining = (await getMaxComplaintImages()) - (await complaintsRepository.countImages(complaintId, 'completion'));
  const saved = await storeImages(inspectImages(files, remaining));
  try {
    return await withComplaint(complaintId, (db, complaint, open, context) => work(db, complaint, open, context, saved));
  } catch (err) {
    await discardImages(saved);
    throw err;
  }
}

const insertCompletionPhotos = (db, complaintId, actor, saved) =>
  complaintsRepository.insertImages(
    saved.map((image) => ({ ...image, complaintId, uploadedBy: actor.id, kind: 'completion' })),
    db,
  );

export async function uploadCompletionPhotos(actor, complaintId, files) {
  if (!files.length) throw ApiError.validation('Add at least one photo.', { images: 'Add at least one photo' });
  await withCompletionPhotos(complaintId, files, async (db, complaint, open, _context, saved) => {
    requireMine(open, actor);
    if (!['accepted', 'in_progress'].includes(complaint.status)) {
      throw ApiError.conflict('Completion photos can be added while the work is accepted or in progress.', 'INVALID_TRANSITION');
    }
    await insertCompletionPhotos(db, complaint.id, actor, saved);
  });
  return detailFor(actor, complaintId);
}

export async function complete(actor, complaintId, { note }, files = []) {
  await withCompletionPhotos(complaintId, files, async (db, complaint, open, _context, saved) => {
    requireMine(open, actor);
    assertTransition('complete', 'staff', complaint.status);
    await db.query('UPDATE complaint_assignments SET completed_at = now() WHERE id = $1', [open.id]);
    await insertCompletionPhotos(db, complaint.id, actor, saved);
    if (note) {
      await complaintsRepository.insertRemark({ complaintId: complaint.id, authorId: actor.id, authorRole: 'staff', body: note }, db);
    }
    await changeStatus(db, complaint, 'completed', { actorId: actor.id, actorRole: 'staff', note });
    // Completed work always goes to an admin for sign-off before it can be resolved.
    await changeStatus(db, complaint, 'admin_review', { actorRole: 'system', note: 'Awaiting admin review' });
    await notifications.complaintEvent(db, 'completed', { complaint: forEvent(complaint), staffName: actor.fullName, note });
  });
  return detailFor(actor, complaintId);
}

// ═══════════════════════════════════════════════════════════════════════════
// Students — only on their own complaints
// ═══════════════════════════════════════════════════════════════════════════

export async function reopenByStudent(actor, complaintId, { reason }) {
  await withComplaint(complaintId, async (db, complaint, open, context) => {
    if (complaint.student_id !== actor.id) throw notFound();
    assertTransition('reopen', 'student', complaint.status);
    await changeStatus(db, complaint, 'reopened', { actorId: actor.id, actorRole: 'student', note: reason });
    await notifications.complaintEvent(db, 'reopened', {
      complaint: forEvent(complaint),
      actor,
      staffId: open?.staff_id,
      studentName: context.studentName,
      note: reason,
    });
  });
  return detailFor(actor, complaintId);
}

export async function submitFeedback(actor, complaintId, { rating, comments }) {
  await withComplaint(complaintId, async (db, complaint, open) => {
    if (complaint.student_id !== actor.id) throw notFound();
    if (complaint.status !== 'resolved') {
      throw ApiError.conflict('You can rate the service once the complaint has been resolved.', 'NOT_RESOLVED');
    }
    await complaintsRepository.upsertFeedback(
      { complaintId: complaint.id, studentId: actor.id, staffId: open?.staff_id ?? null, rating, comments },
      db,
    );
  });
  return detailFor(actor, complaintId);
}
