import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { audit } from './outpass.audit.js';
import { LEVELS, PENDING_STATUSES, STATUS_LABELS, levelForRole } from './outpass.constants.js';
import * as notify from './outpass.notify.js';

/**
 * The outpass state machine after submission. Every function locks the request
 * row first, so concurrent decisions are serialised and only one can win, and
 * writes the change, notifications and audit entry in one transaction.
 */
export const notFound = () => ApiError.notFound('Outpass not found.', 'OUTPASS_NOT_FOUND');

export async function lockOutpass(db, id) {
  const { rows } = await db.query('SELECT * FROM outpass_requests WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0] || rows[0].status === 'DRAFT') throw notFound();
  return rows[0];
}

const approvalsOf = async (db, id) => (await db.query('SELECT * FROM outpass_approvals WHERE outpass_id = $1 ORDER BY approval_level', [id])).rows;

/**
 * The approver must still hold the assignment for this student, unless an
 * administrator explicitly gave them this application.
 */
async function assertStillAssigned(db, outpass, level, approval, actor) {
  if (approval.reassigned_by) return;
  const { rows } = await db.query(`SELECT ${level.column} AS id FROM student_outpass_authorities WHERE student_id = $1`, [outpass.student_id]);
  if (rows[0]?.id !== actor.id) {
    throw ApiError.forbidden(`You are no longer the assigned ${level.label} for this student. Ask the administrator to reassign the application.`, 'ASSIGNMENT_ENDED');
  }
}

/** Mentor, HOD or Dean decision. */
export async function decide(actor, id, { decision, remarks }) {
  const level = levelForRole(actor.role);
  if (!level) throw ApiError.forbidden('Only the assigned Mentor, HOD or Dean can decide an outpass.', 'ACTION_NOT_ALLOWED');
  return withTransaction(async (db) => {
    const outpass = await lockOutpass(db, id);
    const approvals = await approvalsOf(db, id);
    const mine = approvals[level.level - 1];
    if (mine?.approver_id !== actor.id) throw notFound();
    if (outpass.status !== level.pending || mine.status !== 'PENDING') {
      const waitingFor = mine.status === 'WAITING' ? LEVELS.find((l) => l.pending === outpass.status) : null;
      throw ApiError.conflict(
        waitingFor ? `The ${waitingFor.label} has not approved this application yet.` : `This application is already "${STATUS_LABELS[outpass.status]}".`,
        'INVALID_TRANSITION',
      );
    }
    if (approvals.slice(0, level.level - 1).some((a) => a.status !== 'APPROVED')) {
      throw ApiError.conflict('An earlier approval is missing.', 'INVALID_TRANSITION');
    }
    await assertStillAssigned(db, outpass, level, mine, actor);

    const approve = decision === 'approve';
    if (approve && new Date(outpass.requested_return_at) <= new Date()) {
      throw ApiError.conflict('The requested return time has already passed, so this application can only be rejected.', 'PERIOD_PASSED');
    }
    await db.query('UPDATE outpass_approvals SET status = $2, remarks = $3, action_at = now(), approver_name = $4 WHERE id = $1', [
      mine.id, approve ? 'APPROVED' : 'REJECTED', remarks ?? null, actor.fullName,
    ]);

    let result = {};
    if (!approve) {
      await db.query("UPDATE outpass_approvals SET status = 'CLOSED' WHERE outpass_id = $1 AND status = 'WAITING'", [id]);
      await db.query('UPDATE outpass_requests SET status = $2, current_approval_level = NULL, rejected_at = now() WHERE id = $1', [id, level.rejected]);
      await notify.rejected(db, outpass, level, remarks);
    } else if (level.level < LEVELS.length) {
      const next = LEVELS[level.level];
      await db.query("UPDATE outpass_approvals SET status = 'PENDING', received_at = now() WHERE outpass_id = $1 AND approval_level = $2", [id, next.level]);
      await db.query('UPDATE outpass_requests SET status = $2, current_approval_level = $3 WHERE id = $1', [id, next.pending, next.level]);
      await notify.awaitingApproval(db, outpass, next, approvals[next.level - 1].approver_id);
      await notify.stageApproved(db, outpass, level);
    } else {
      await db.query(
        "UPDATE outpass_requests SET status = 'APPROVED', current_approval_level = NULL, final_approved_at = now(), final_approved_by = $2 WHERE id = $1",
        [id, actor.id],
      );
      result = await notify.finallyApproved(db, outpass);
      await audit(db, actor, 'warden.notified', { outpassId: id, wardens: result.wardensInformed });
    }
    await audit(db, actor, `${level.role}.${approve ? 'approved' : 'rejected'}`, { outpassId: id, from: outpass.status, to: approve ? level.approved : level.rejected, remarks: remarks ?? null });
    return { status: approve ? level.approved : level.rejected, ...result };
  });
}

/** The student withdraws an undecided application. */
export async function cancel(actor, id, { reason }) {
  await withTransaction(async (db) => {
    const outpass = await lockOutpass(db, id);
    if (outpass.student_id !== actor.id) throw notFound();
    if (!PENDING_STATUSES.includes(outpass.status)) {
      throw ApiError.conflict(
        outpass.status === 'APPROVED' ? 'An approved outpass cannot be cancelled. Ask the hostel office to revoke it.' : `This application is already "${STATUS_LABELS[outpass.status]}".`,
        'INVALID_TRANSITION',
      );
    }
    const level = LEVELS[outpass.current_approval_level - 1];
    await db.query("UPDATE outpass_approvals SET status = 'CLOSED' WHERE outpass_id = $1 AND status IN ('WAITING', 'PENDING')", [id]);
    await db.query("UPDATE outpass_requests SET status = 'CANCELLED', current_approval_level = NULL, cancelled_at = now(), cancel_reason = $2 WHERE id = $1", [id, reason ?? null]);
    await notify.cancelled(db, outpass, level, outpass[level.column]);
    await audit(db, actor, 'outpass.cancelled', { outpassId: id, from: outpass.status, reason: reason ?? null });
  });
}

/** An administrator withdraws an approved outpass. This is not a way around the approval order. */
export async function revoke(actor, id, { reason }) {
  await withTransaction(async (db) => {
    const outpass = await lockOutpass(db, id);
    if (outpass.status !== 'APPROVED') throw ApiError.conflict('Only an approved outpass can be revoked.', 'INVALID_TRANSITION');
    await db.query("UPDATE outpass_requests SET status = 'REVOKED', revoked_at = now(), revoked_by = $2, revoke_reason = $3 WHERE id = $1", [id, actor.id, reason]);
    await notify.revoked(db, outpass, reason);
    await audit(db, actor, 'outpass.revoked', { outpassId: id, reason });
  });
}

/** Move one undecided stage to another approver (caller holds the request lock). */
async function moveStage(db, actor, outpass, level, approval, faculty, { explicit, reason }) {
  await db.query(
    `UPDATE outpass_approvals SET approver_id = $2, approver_name = $3, reassigned_by = $4, reassigned_at = CASE WHEN $4::int IS NULL THEN NULL ELSE now() END,
            received_at = CASE WHEN status = 'PENDING' THEN now() ELSE received_at END WHERE id = $1`,
    [approval.id, faculty.id, faculty.full_name, explicit ? actor.id : null],
  );
  await db.query(`UPDATE outpass_requests SET ${level.column} = $2, snapshot = snapshot || jsonb_build_object($3::text, $4::text) WHERE id = $1`, [
    outpass.id, faculty.id, level.nameKey, faculty.full_name,
  ]);
  if (approval.status === 'PENDING') await notify.awaitingApproval(db, outpass, level, faculty.id);
  await audit(db, actor, 'outpass.reassigned', { outpassId: outpass.id, level: level.key, from: approval.approver_name, to: faculty.full_name, reason });
}

/** Active faculty account with the role of `level`, or a validation error. */
export async function requireFaculty(db, userId, role, label, field = 'facultyId') {
  const { rows } = await db.query('SELECT id, full_name FROM users WHERE id = $1 AND role = $2 AND is_active AND deleted_at IS NULL', [userId, role]);
  if (!rows[0]) throw ApiError.validation(`Choose an active ${label}.`, { [field]: `Choose an active ${label} account` });
  return rows[0];
}

/** Administrator: give one application's undecided stage to another approver. */
export async function reassign(actor, id, { role, facultyId, reason }) {
  await withTransaction(async (db) => {
    const outpass = await lockOutpass(db, id);
    const level = levelForRole(role);
    const approval = (await approvalsOf(db, id))[level.level - 1];
    if (!['PENDING', 'WAITING'].includes(approval.status)) throw ApiError.conflict(`The ${level.label} stage is already decided or closed.`, 'INVALID_TRANSITION');
    const faculty = await requireFaculty(db, facultyId, role, level.label);
    if (faculty.id === approval.approver_id && approval.reassigned_by) throw ApiError.conflict(`${faculty.full_name} already has this application.`, 'NO_CHANGE');
    await moveStage(db, actor, outpass, level, approval, faculty, { explicit: true, reason });
  });
}

/**
 * After a mapping change: move undecided applications to whoever the students
 * now resolve to (only those of `previousId`, when given). Returns how many moved.
 */
export async function transferPending(db, actor, level, previousId = null) {
  const { rows } = await db.query(
    `SELECT o.id, a.approver_id, v.${level.column} AS next_id FROM outpass_requests o
       JOIN outpass_approvals a ON a.outpass_id = o.id AND a.approval_level = $1 AND ($2::int IS NULL OR a.approver_id = $2)
            AND a.status IN ('WAITING', 'PENDING') AND a.reassigned_by IS NULL
       JOIN student_outpass_authorities v ON v.student_id = o.student_id
       JOIN users u ON u.id = v.${level.column} AND u.is_active AND u.deleted_at IS NULL
      WHERE v.${level.column} <> a.approver_id ORDER BY o.id`,
    [level.level, previousId],
  );
  let moved = 0;
  for (const row of rows) {
    const outpass = await lockOutpass(db, row.id);
    const approval = (await approvalsOf(db, row.id))[level.level - 1];
    if (approval.approver_id !== row.approver_id || !['WAITING', 'PENDING'].includes(approval.status)) continue;
    const faculty = await requireFaculty(db, row.next_id, level.role, level.label);
    await moveStage(db, actor, outpass, level, approval, faculty, { explicit: false, reason: 'Assignment changed' });
    moved += 1;
  }
  return moved;
}

/** Scheduler: approved outpasses whose return time has passed are no longer valid. */
export async function expireOutpasses({ limit = 500 } = {}) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `UPDATE outpass_requests SET status = 'EXPIRED', expired_at = now()
        WHERE id IN (SELECT id FROM outpass_requests WHERE status = 'APPROVED' AND requested_return_at <= now()
                      ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING id`,
      [limit],
    );
    for (const row of rows) await audit(db, null, 'outpass.expired', { outpassId: row.id });
    return rows.length;
  });
}

/**
 * Undecided applications whose current approver can no longer act (inactive
 * account, or the mapping moved on). Shown to the administrator.
 */
export async function blockedApplications(db = pool) {
  const { rows } = await db.query(
    `SELECT o.id, o.outpass_number, o.snapshot->>'studentName' AS student_name, a.approver_role, a.approver_name,
            NOT (u.is_active AND u.deleted_at IS NULL) AS inactive
       FROM outpass_requests o
       JOIN outpass_approvals a ON a.outpass_id = o.id AND a.status = 'PENDING'
       JOIN users u ON u.id = a.approver_id
       JOIN student_outpass_authorities v ON v.student_id = o.student_id
      WHERE NOT (u.is_active AND u.deleted_at IS NULL)
         OR (a.reassigned_by IS NULL
             AND a.approver_id IS DISTINCT FROM CASE a.approval_level WHEN 1 THEN v.mentor_id WHEN 2 THEN v.hod_id ELSE v.dean_id END)
      ORDER BY o.id LIMIT 100`,
  );
  return rows.map((row) => ({
    id: row.id, outpassNumber: row.outpass_number, studentName: row.student_name, level: row.approver_role, approver: row.approver_name,
    reason: row.inactive ? 'The account is inactive' : 'No longer assigned to this student',
  }));
}
