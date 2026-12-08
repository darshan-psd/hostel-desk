import { withTransaction } from '../../config/db.js';
import { PRIORITY_LABELS } from '../../constants/complaints.js';
import { CONSOLE_ROLES, ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { assertComplaintInScope, complaintInScope, loadScope } from '../access/scope.js';
import { recordAdminAction } from '../audit/audit.service.js';
import * as notifications from '../notifications/notifications.service.js';
import { getMaxComplaintImages, getReopenWindowDays, getSlaHours } from '../settings/settings.service.js';
import { findActiveStaffMember } from '../staff/staff.repository.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { discardImages, inspectImages, storeImages } from './complaintImages.js';
import * as complaintsRepository from './complaints.repository.js';
import * as routing from './routing.js';
import { assertEvent, assertTransition, changeStatus, isTerminal, recordEvent } from './workflow.js';

/**
 * Every complaint action runs in one transaction with the complaint row locked,
 * so two people acting at once can't both move it. The actor's role is checked
 * against the workflow table and their scope (hostel / department / supervisor)
 * against the complaint, then status history, remarks, notifications (+ queued
 * emails) and the audit entry are written in the same transaction.
 */

const notFound = () => ApiError.notFound('Complaint not found.', 'COMPLAINT_NOT_FOUND');
const isManager = (role) => CONSOLE_ROLES.includes(role);

async function withComplaint(actor, complaintId, work) {
  return withTransaction(async (db) => {
    const complaint = await complaintsRepository.lockComplaint(complaintId, db);
    if (!complaint) throw notFound();
    if (isManager(actor.role)) assertComplaintInScope(await loadScope(actor, db), complaint);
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
  category: complaint.category_name,
  description: complaint.description,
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

/** After their assignment ends, staff can still open a complaint only if they completed work on it. */
async function staffKeepsAccess(db, complaintId, staffId) {
  if (!staffId) return false;
  const { rowCount } = await db.query(
    'SELECT 1 FROM complaint_assignments WHERE complaint_id = $1 AND staff_id = $2 AND completed_at IS NOT NULL LIMIT 1',
    [complaintId, staffId],
  );
  return rowCount > 0;
}

const detailFor = (actor, complaintId) => loadComplaintDetail(complaintId, actor);

// ═══════════════════════════════════════════════════════════════════════════
// Management: admin, warden, estate manager, supervisor (role + scope checked)
// ═══════════════════════════════════════════════════════════════════════════

export async function review(actor, complaintId, { note }) {
  await withComplaint(actor, complaintId, async (db, complaint) => {
    assertTransition('review', actor.role, complaint.status);
    const from = complaint.status;
    await changeStatus(db, complaint, 'reviewed', { actorId: actor.id, actorRole: actor.role, note });
    await notifications.complaintEvent(db, 'reviewed', { complaint: forEvent(complaint), note });
    await audit(db, actor, complaint, 'complaint.reviewed', { status: from }, { status: 'reviewed' });
  });
  return detailFor(actor, complaintId);
}

/**
 * Route the complaint to a department and/or supervisor (Warden: "forward to the
 * appropriate department"; Estate Manager / Admin: "assign to a supervisor").
 *
 * When the department changes without an explicit supervisor, the department's
 * default takes over. If it has none, the current supervisor stays only if they
 * cover the new department; otherwise the complaint has no supervisor and shows
 * up as such for management.
 *
 * A manager limited to some departments may forward a complaint out of their own
 * scope. They can't read it afterwards, so they get a short summary with
 * `leftScope: true` instead of the full detail.
 */
export async function forward(actor, complaintId, { departmentId, supervisorId, note }) {
  const summaryIfLeftScope = await withComplaint(actor, complaintId, async (db, complaint, _open, context) => {
    assertEvent('forward', actor.role, complaint.status);
    const department = departmentId ? await routing.requireActiveDepartment(departmentId, db) : null;
    const targetDepartmentId = department?.id ?? complaint.department_id;

    const departmentChanged = Boolean(department) && department.id !== complaint.department_id;

    let supervisor = null;
    let nextSupervisorId = complaint.supervisor_id;
    if (supervisorId) {
      supervisor = await routing.requireSupervisorFor(supervisorId, targetDepartmentId, db);
      nextSupervisorId = supervisor.id;
    } else if (departmentChanged) {
      supervisor =
        (await routing.defaultSupervisorFor(department, db)) ?? (await routing.currentSupervisorFor(complaint, targetDepartmentId, db));
      nextSupervisorId = supervisor?.id ?? null;
    }
    const supervisorChanged = nextSupervisorId !== complaint.supervisor_id;
    const newSupervisor = supervisorChanged ? supervisor : null;
    if (!supervisorChanged && !departmentChanged) {
      throw ApiError.conflict('The complaint is already with that department and supervisor.', 'NO_CHANGE');
    }

    await db.query(
      `UPDATE complaints
          SET department_id = $2,
              supervisor_id = $3::int,
              supervisor_assigned_at = CASE WHEN $3::int IS NULL THEN NULL
                                            WHEN supervisor_id IS DISTINCT FROM $3::int THEN now()
                                            ELSE supervisor_assigned_at END
        WHERE id = $1`,
      [complaint.id, targetDepartmentId, nextSupervisorId],
    );
    const departmentName = department?.name ?? context.departmentName ?? null;
    const metadata = {
      departmentId: targetDepartmentId,
      departmentName,
      supervisorId: nextSupervisorId,
      supervisorName: newSupervisor?.full_name ?? null,
    };
    const summary = [
      departmentChanged && `Forwarded to ${department.name}`,
      newSupervisor && `Supervisor: ${newSupervisor.full_name}`,
    ]
      .filter(Boolean)
      .join(' · ');
    const timelineNote = note ? `${summary}. ${note}` : summary;
    const from = complaint.status;
    if (['submitted', 'reopened'].includes(complaint.status)) {
      await changeStatus(db, complaint, 'reviewed', { actorId: actor.id, actorRole: actor.role, note: timelineNote, event: 'forwarded', metadata });
    } else {
      await recordEvent(db, complaint, 'forwarded', { actorId: actor.id, actorRole: actor.role, note: timelineNote, metadata });
    }
    await notifications.complaintEvent(db, 'forwarded', {
      complaint: forEvent(complaint),
      actor,
      context: { ...context, supervisorId: metadata.supervisorId, departmentId: targetDepartmentId },
      supervisorId: newSupervisor?.id ?? null,
      departmentName,
      note,
    });
    await audit(
      db,
      actor,
      complaint,
      'complaint.forwarded',
      { status: from, departmentId: complaint.department_id, supervisorId: complaint.supervisor_id },
      { status: complaint.status, departmentId: targetDepartmentId, supervisorId: metadata.supervisorId },
    );

    const moved = { ...complaint, department_id: targetDepartmentId, supervisor_id: nextSupervisorId };
    if (complaintInScope(await loadScope(actor, db), moved)) return null;
    return {
      id: complaint.id,
      ticketId: complaint.ticket_id,
      leftScope: true,
      department: departmentName ? { id: targetDepartmentId, name: departmentName } : null,
      supervisor: supervisor ? { id: supervisor.id, fullName: supervisor.full_name } : null,
    };
  });
  return summaryIfLeftScope ?? detailFor(actor, complaintId);
}

export async function assign(actor, complaintId, { staffId, note }) {
  await withComplaint(actor, complaintId, async (db, complaint, open, context) => {
    assertTransition('assign', actor.role, complaint.status);
    const staff = await findActiveStaffMember(staffId, db);
    if (!staff) {
      throw ApiError.validation('Choose an active staff member.', { staffId: 'Choose an active staff member' });
    }
    // Department-level access: supervisors assign within the complaint's department.
    if (actor.role === ROLES.SUPERVISOR && complaint.department_id && staff.department_id && staff.department_id !== complaint.department_id) {
      throw ApiError.validation('That staff member works in another department.', {
        staffId: 'Choose a staff member from this complaint’s department',
      });
    }
    if (open && open.staff_id === staffId && ['assigned', 'accepted', 'in_progress'].includes(complaint.status)) {
      throw ApiError.conflict(`This complaint is already assigned to ${staff.full_name}.`, 'ALREADY_ASSIGNED');
    }

    const reassigning = Boolean(open) || complaint.status === 'reopened';
    if (open) await endAssignment(db, open.id, actor.id, 'reassigned');
    // After a reopen the previous assignment was closed by the reopen itself; that staff member is the "previous" one.
    const previousStaffId =
      open?.staff_id ??
      (complaint.status === 'reopened'
        ? (
            await db.query(
              `SELECT staff_id FROM complaint_assignments WHERE complaint_id = $1 AND end_reason = 'reopened' ORDER BY ended_at DESC LIMIT 1`,
              [complaint.id],
            )
          ).rows[0]?.staff_id
        : undefined);
    await db.query(
      'INSERT INTO complaint_assignments (complaint_id, staff_id, assigned_by, assigned_by_role, note) VALUES ($1, $2, $3, $4, $5)',
      [complaint.id, staffId, actor.id, actor.role, note],
    );

    const from = complaint.status;
    await changeStatus(db, complaint, 'assigned', {
      actorId: actor.id,
      actorRole: actor.role,
      note: `${reassigning ? 'Reassigned' : 'Assigned'} to ${staff.full_name}${note ? `. ${note}` : ''}`,
      event: reassigning ? 'staff_reassigned' : 'staff_assigned',
      metadata: { staffId, staffName: staff.full_name },
    });
    await notifications.complaintEvent(db, reassigning ? 'reassigned' : 'assigned', {
      complaint: forEvent(complaint),
      actor,
      staffId,
      staffName: staff.full_name,
      previousStaffId,
      previousStaffKeepsAccess: await staffKeepsAccess(db, complaint.id, previousStaffId),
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
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    assertEvent('priority', actor.role, complaint.status);
    if (complaint.priority === priority) {
      throw ApiError.conflict(`Priority is already ${PRIORITY_LABELS[priority]}.`, 'NO_CHANGE');
    }
    const previous = complaint.priority;
    const slaHours = (await getSlaHours())[priority];
    const dueAt = new Date(new Date(complaint.created_at).getTime() + slaHours * 3600_000);
    await db.query(
      `UPDATE complaints
          SET priority = $2, due_at = $3, last_activity_at = now(),
              overdue_notified_at = CASE WHEN $3 > now() THEN NULL ELSE overdue_notified_at END
        WHERE id = $1`,
      [complaint.id, priority, dueAt],
    );
    complaint.priority = priority;
    await complaintsRepository.insertRemark(
      {
        complaintId: complaint.id,
        authorId: actor.id,
        authorRole: actor.role,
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

export async function addManagerRemark(actor, complaintId, { body, visibility, isImportant }) {
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    const important = visibility === 'all' && Boolean(isImportant);
    const remark = await complaintsRepository.insertRemark(
      { complaintId: complaint.id, authorId: actor.id, authorRole: actor.role, body, visibility, isImportant: important },
      db,
    );
    await db.query('UPDATE complaints SET last_activity_at = now() WHERE id = $1', [complaint.id]);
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
/** @deprecated name kept for existing imports */
export const addAdminRemark = addManagerRemark;

/** Supervisor (or estate manager / admin) verifies completed work → Resolved, and forwards it to the student. */
export async function approve(actor, complaintId, { note }) {
  await withComplaint(actor, complaintId, async (db, complaint, open, context) => {
    assertTransition('approve', actor.role, complaint.status);
    if (note) await db.query('UPDATE complaints SET resolution_notes = $2 WHERE id = $1', [complaint.id, note]);
    await changeStatus(db, complaint, 'resolved', {
      actorId: actor.id,
      actorRole: actor.role,
      note: note ?? 'Work verified',
      event: 'work_verified',
    });
    await notifications.complaintEvent(db, 'resolved', { complaint: forEvent(complaint), staffId: open?.staff_id, context, note });
    await audit(db, actor, complaint, 'complaint.resolved', { status: 'admin_review' }, { status: 'resolved' });
  });
  return detailFor(actor, complaintId);
}

export async function requestRework(actor, complaintId, { note }) {
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    assertTransition('rework', actor.role, complaint.status);
    if (open) await db.query('UPDATE complaint_assignments SET completed_at = NULL WHERE id = $1', [open.id]);
    await changeStatus(db, complaint, 'in_progress', {
      actorId: actor.id,
      actorRole: actor.role,
      note: `Rework requested: ${note}`,
      event: 'rework_requested',
    });
    await notifications.complaintEvent(db, 'rework', { complaint: forEvent(complaint), staffId: open?.staff_id, actor, note });
    await audit(db, actor, complaint, 'complaint.rework_requested', { status: 'admin_review' }, { status: 'in_progress', note });
  });
  return detailFor(actor, complaintId);
}

export async function closeComplaint(actor, complaintId, { note }) {
  await withComplaint(actor, complaintId, async (db, complaint, _open, context) => {
    assertTransition('close', actor.role, complaint.status);
    const from = complaint.status;
    await changeStatus(db, complaint, 'closed', { actorId: actor.id, actorRole: actor.role, note: note ?? 'Complaint closed', event: 'closed' });
    await notifications.complaintEvent(db, 'closed', { complaint: forEvent(complaint), context, note });
    await audit(db, actor, complaint, 'complaint.closed', { status: from }, { status: 'closed' });
  });
  return detailFor(actor, complaintId);
}

/** Used by the auto-close job; runs inside the job's transaction on an already-locked row. */
export async function closeBySystem(db, complaint, note) {
  if (!['resolved', 'verified'].includes(complaint.status)) return false;
  complaint.title = complaint.custom_problem || complaint.problem_title;
  const context = await complaintsRepository.findNotificationContext(complaint.id, db);
  await changeStatus(db, complaint, 'closed', { actorRole: 'system', note, event: 'auto_closed' });
  await notifications.complaintEvent(db, 'closed', { complaint: forEvent(complaint), context, note });
  return true;
}

async function closeNegative(actor, complaintId, action, toStatus, reason) {
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    assertTransition(action, actor.role, complaint.status);
    const from = complaint.status;
    if (open) await endAssignment(db, open.id, actor.id, toStatus);
    await changeStatus(db, complaint, toStatus, { actorId: actor.id, actorRole: actor.role, note: reason, event: toStatus });
    await notifications.complaintEvent(db, toStatus, {
      complaint: forEvent(complaint),
      staffId: open?.staff_id,
      staffKeepsAccess: await staffKeepsAccess(db, complaint.id, open?.staff_id),
      note: reason,
    });
    await audit(db, actor, complaint, `complaint.${toStatus}`, { status: from }, { status: toStatus, reason });
  });
  return detailFor(actor, complaintId);
}

export const reject = (actor, complaintId, { reason }) => closeNegative(actor, complaintId, 'reject', 'rejected', reason);
export const cancel = (actor, complaintId, { reason }) => closeNegative(actor, complaintId, 'cancel', 'cancelled', reason);

/** Escalate an unresolved complaint to senior management (admins, estate managers, wardens). */
export async function escalate(actor, complaintId, { reason }) {
  await withComplaint(actor, complaintId, async (db, complaint, _open, context) => {
    assertEvent('escalate', actor.role, complaint.status);
    const level = complaint.escalation_level + 1;
    if (level > 10) throw ApiError.conflict('This complaint has reached the highest escalation level.', 'MAX_ESCALATION');
    await db.query('UPDATE complaints SET escalation_level = $2, escalated_at = now() WHERE id = $1', [complaint.id, level]);
    await recordEvent(db, complaint, 'escalated', {
      actorId: actor.id,
      actorRole: actor.role,
      note: `Escalated to level ${level}: ${reason}`,
      metadata: { level },
    });
    await notifications.complaintEvent(db, 'escalated', { complaint: forEvent(complaint), actor, context, note: reason, escalationLevel: level });
    await audit(db, actor, complaint, 'complaint.escalated', { escalationLevel: complaint.escalation_level }, { escalationLevel: level, reason });
  });
  return detailFor(actor, complaintId);
}

// ─── Reopening (same complaint id, same ticket, full history kept) ──────────

async function reopen(db, actor, complaint, open, context, reason, savedImages = []) {
  const reopenNumber = complaint.reopen_count + 1;
  const cycle = await complaintsRepository.insertReopen(
    {
      complaintId: complaint.id,
      reopenNumber,
      reason,
      previousStatus: complaint.status,
      previousResolvedAt: complaint.resolved_at,
      previousVerifiedAt: complaint.verified_at,
      previousClosedAt: complaint.closed_at,
      reopenedBy: actor.id,
      reopenedByRole: actor.role,
    },
    db,
  );
  if (savedImages.length) {
    await complaintsRepository.insertImages(
      savedImages.map((image) => ({ ...image, complaintId: complaint.id, uploadedBy: actor.id, kind: 'reopen', reopenId: cycle.id })),
      db,
    );
  }
  // The previous staff assignment ends; the complaint is reassigned under department rules.
  if (open) await endAssignment(db, open.id, actor.id, 'reopened');
  const supervisorId = await routing.supervisorForReopen(complaint, db);
  if (supervisorId !== complaint.supervisor_id) {
    await db.query('UPDATE complaints SET supervisor_id = $2, supervisor_assigned_at = now() WHERE id = $1', [complaint.id, supervisorId]);
  }
  const from = complaint.status;
  await changeStatus(db, complaint, 'reopened', {
    actorId: actor.id,
    actorRole: actor.role,
    note: reason,
    event: 'reopened',
    metadata: {
      reopenNumber,
      previousStatus: from,
      previousResolvedAt: complaint.resolved_at,
      previousClosedAt: complaint.closed_at,
      attachments: savedImages.length,
    },
  });
  await notifications.complaintEvent(db, 'reopened', {
    complaint: forEvent(complaint),
    actor,
    staffId: open?.staff_id,
    context: { ...context, supervisorId },
    studentName: context.studentName,
    note: reason,
    reopenNumber,
  });
  return { from, reopenNumber };
}

export async function reopenByAdmin(actor, complaintId, { reason }) {
  await withComplaint(actor, complaintId, async (db, complaint, open, context) => {
    assertTransition('reopen', actor.role, complaint.status);
    const { from, reopenNumber } = await reopen(db, actor, complaint, open, context, reason);
    await audit(db, actor, complaint, 'complaint.reopened', { status: from }, { status: 'reopened', reason, reopenNumber });
  });
  return detailFor(actor, complaintId);
}

// ═══════════════════════════════════════════════════════════════════════════
// Staff — only on complaints currently assigned to them
// ═══════════════════════════════════════════════════════════════════════════

function requireMine(open, actor) {
  if (!open || open.staff_id !== actor.id) throw notFound();
}

export async function accept(actor, complaintId) {
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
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
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    requireMine(open, actor);
    assertTransition('start', 'staff', complaint.status);
    await db.query('UPDATE complaint_assignments SET started_at = COALESCE(started_at, now()) WHERE id = $1', [open.id]);
    await changeStatus(db, complaint, 'in_progress', { actorId: actor.id, actorRole: 'staff' });
    await notifications.complaintEvent(db, 'started', { complaint: forEvent(complaint), staffName: actor.fullName });
  });
  return detailFor(actor, complaintId);
}

export async function addStaffRemark(actor, complaintId, { body }) {
  await withComplaint(actor, complaintId, async (db, complaint, open) => {
    requireMine(open, actor);
    if (isTerminal(complaint.status)) throw ApiError.conflict('This complaint is closed.', 'INVALID_TRANSITION');
    await complaintsRepository.insertRemark({ complaintId: complaint.id, authorId: actor.id, authorRole: 'staff', body }, db);
    await db.query('UPDATE complaints SET last_activity_at = now() WHERE id = $1', [complaint.id]);
  });
  return detailFor(actor, complaintId);
}

/** Inspect + store photos before taking the row lock; undo on failure. */
async function withPhotos(actor, complaintId, files, kind, work) {
  if (!files.length) return withComplaint(actor, complaintId, (db, complaint, open, context) => work(db, complaint, open, context, []));
  // The limit applies to each round of work (and each reopen), not to the complaint's whole life.
  const used = kind === 'completion' ? await complaintsRepository.countCompletionImagesThisRound(complaintId) : 0;
  const remaining = (await getMaxComplaintImages()) - used;
  const saved = await storeImages(inspectImages(files, Math.max(0, remaining)));
  try {
    return await withComplaint(actor, complaintId, (db, complaint, open, context) => work(db, complaint, open, context, saved));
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
  await withPhotos(actor, complaintId, files, 'completion', async (db, complaint, open, _context, saved) => {
    requireMine(open, actor);
    if (!['accepted', 'in_progress'].includes(complaint.status)) {
      throw ApiError.conflict('Completion photos can be added while the work is accepted or in progress.', 'INVALID_TRANSITION');
    }
    await insertCompletionPhotos(db, complaint.id, actor, saved);
  });
  return detailFor(actor, complaintId);
}

/** Staff record the completed work; it goes to the supervisor for verification. */
export async function complete(actor, complaintId, { note }, files = []) {
  await withPhotos(actor, complaintId, files, 'completion', async (db, complaint, open, context, saved) => {
    requireMine(open, actor);
    assertTransition('complete', 'staff', complaint.status);
    await db.query('UPDATE complaint_assignments SET completed_at = now() WHERE id = $1', [open.id]);
    await insertCompletionPhotos(db, complaint.id, actor, saved);
    if (note) {
      await complaintsRepository.insertRemark({ complaintId: complaint.id, authorId: actor.id, authorRole: 'staff', body: note }, db);
      await db.query('UPDATE complaints SET resolution_notes = $2 WHERE id = $1', [complaint.id, note]);
    }
    await changeStatus(db, complaint, 'completed', { actorId: actor.id, actorRole: 'staff', note, event: 'work_completed' });
    // Completed work always goes for verification before it can be resolved.
    await changeStatus(db, complaint, 'admin_review', { actorRole: 'system', note: 'Awaiting supervisor verification' });
    await notifications.complaintEvent(db, 'completed', { complaint: forEvent(complaint), staffName: actor.fullName, note, context });
  });
  return detailFor(actor, complaintId);
}

// ═══════════════════════════════════════════════════════════════════════════
// Students — only on their own complaints
// ═══════════════════════════════════════════════════════════════════════════

function requireOwn(complaint, actor) {
  if (complaint.student_id !== actor.id) throw notFound();
}

/** Reopening is allowed within the configured window after the fix (0 = no limit). */
export async function assertReopenWindow(complaint) {
  const days = await getReopenWindowDays();
  if (!days) return;
  const fixedAt = complaint.closed_at ?? complaint.verified_at ?? complaint.resolved_at;
  if (fixedAt && Date.now() - new Date(fixedAt).getTime() > days * 86_400_000) {
    throw ApiError.conflict(
      `This complaint was resolved more than ${days} days ago and can no longer be reopened. Please raise a new complaint.`,
      'REOPEN_WINDOW_PASSED',
    );
  }
}

export async function reopenByStudent(actor, complaintId, { reason }, files = []) {
  await withPhotos(actor, complaintId, files, 'reopen', async (db, complaint, open, context, saved) => {
    requireOwn(complaint, actor);
    assertTransition('reopen', 'student', complaint.status);
    await assertReopenWindow(complaint);
    await reopen(db, actor, complaint, open, context, reason, saved);
  });
  return detailFor(actor, complaintId);
}

/** The student confirms the fix: Resolved → Verified. */
export async function confirmResolution(actor, complaintId, { comments }) {
  await withComplaint(actor, complaintId, async (db, complaint, _open, context) => {
    requireOwn(complaint, actor);
    assertTransition('confirm', 'student', complaint.status);
    await changeStatus(db, complaint, 'verified', {
      actorId: actor.id,
      actorRole: 'student',
      note: comments ?? 'Student confirmed the problem is fixed',
      event: 'student_confirmed',
    });
    await notifications.complaintEvent(db, 'verified', { complaint: forEvent(complaint), actor, context, note: comments });
  });
  return detailFor(actor, complaintId);
}

export async function submitFeedback(actor, complaintId, { rating, comments }) {
  await withComplaint(actor, complaintId, async (db, complaint) => {
    requireOwn(complaint, actor);
    if (!['resolved', 'verified', 'closed'].includes(complaint.status)) {
      throw ApiError.conflict('You can rate the service once the complaint has been resolved.', 'NOT_RESOLVED');
    }
    // Rate the staff member who did the (latest) completed work.
    const { rows } = await db.query(
      `SELECT staff_id FROM complaint_assignments WHERE complaint_id = $1 AND completed_at IS NOT NULL
        ORDER BY completed_at DESC LIMIT 1`,
      [complaint.id],
    );
    await complaintsRepository.upsertFeedback(
      { complaintId: complaint.id, studentId: actor.id, staffId: rows[0]?.staff_id ?? null, rating, comments },
      db,
    );
  });
  return detailFor(actor, complaintId);
}
