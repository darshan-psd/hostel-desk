import crypto from 'node:crypto';
import { pool, withTransaction } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { todayIso } from '../../utils/time.js';
import { studentScopeSql } from '../access/scope.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { revokeUserSessions } from '../auth/auth.repository.js';
import { notifyAdmins } from '../notifications/notifications.service.js';
import { getStudentLifecycleSettings } from '../settings/settings.service.js';

/**
 * Student account lifecycle.
 *
 *   active → (graduation / departure confirmed) → admin approval → deactivated
 *          → login refused and every session revoked → records retained
 *
 * Student rows, complaints and feedback are never deleted, so reports stay
 * accurate. Every change is written to student_account_history (append-only)
 * and the audit log. Wardens can only recommend; admins decide.
 */

export const ACADEMIC_STATUSES = ['active', 'graduated', 'discontinued', 'transferred', 'hostel_vacated'];
export const ACCOUNT_STATUSES = ['active', 'inactive', 'suspended', 'deactivated'];
const MAX_BULK = 500;

async function lockStudent(studentId, db) {
  const { rows } = await db.query(
    `SELECT s.user_id, s.register_number, s.account_status, s.academic_status, s.actual_graduation_date,
            u.full_name, u.is_active
       FROM students s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = $1 AND u.deleted_at IS NULL
        FOR UPDATE OF s, u`,
    [studentId],
  );
  if (!rows[0]) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
  return rows[0];
}

const label = (student) => `${student.full_name} (${student.register_number})`;

async function history(db, studentId, entry) {
  await db.query(
    `INSERT INTO student_account_history
       (student_id, action, from_account_status, to_account_status, from_academic_status, to_academic_status,
        reason, performed_by, performed_by_role, batch_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      studentId,
      entry.action,
      entry.fromAccount ?? null,
      entry.toAccount ?? null,
      entry.fromAcademic ?? null,
      entry.toAcademic ?? null,
      entry.reason ?? null,
      entry.actorId ?? null,
      entry.actorRole,
      entry.batchId ?? null,
    ],
  );
}

/** Deactivate one locked student inside a transaction. Returns false if already deactivated. */
async function deactivateLocked(db, actor, student, { reason, academicStatus, actualGraduationDate, batchId }) {
  if (student.account_status === 'deactivated') return false;
  const nextAcademic = academicStatus ?? student.academic_status;
  await db.query(
    `UPDATE students
        SET account_status = 'deactivated', account_status_changed_at = now(), deactivated_at = now(),
            deactivation_reason = $2, deactivated_by = $3, academic_status = $4,
            actual_graduation_date = COALESCE($5::date, actual_graduation_date,
                                              CASE WHEN $4 = 'graduated' THEN $6::date END)
      WHERE user_id = $1`,
    [student.user_id, reason, actor?.id ?? null, nextAcademic, actualGraduationDate ?? null, todayIso()],
  );
  await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [student.user_id]);
  // The bed becomes free for someone else; the assignment stays in the room history.
  const vacated = await db.query(
    `UPDATE room_assignments ra SET vacated_at = now(), vacated_by = $2
       FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE ra.student_id = $1 AND ra.vacated_at IS NULL AND r.id = ra.room_id
      RETURNING h.code || ' · ' || b.name || ' · Room ' || r.room_number AS room`,
    [student.user_id, actor?.id ?? null],
  );
  const vacatedRoom = vacated.rows[0]?.room;
  // Sessions and refresh tokens stop working immediately.
  await revokeUserSessions(student.user_id, { reason: 'account_deactivated' }, db);
  await history(db, student.user_id, {
    action: 'deactivated',
    fromAccount: student.account_status,
    toAccount: 'deactivated',
    fromAcademic: student.academic_status,
    toAcademic: nextAcademic,
    reason,
    actorId: actor?.id,
    actorRole: actor?.role ?? 'system',
    batchId,
  });
  // A pending warden recommendation is fulfilled by this decision.
  await db.query(
    `UPDATE student_deactivation_requests
        SET status = 'approved', decided_by = $2, decided_at = now(), decision_note = COALESCE(decision_note, 'Account deactivated')
      WHERE student_id = $1 AND status = 'pending'`,
    [student.user_id, actor?.id ?? null],
  );
  if (actor?.id) {
    await recordAdminAction(db, actor, {
      action: 'student.deactivated',
      entityType: 'student',
      entityId: student.user_id,
      entityLabel: label(student),
      previous: { accountStatus: student.account_status, academicStatus: student.academic_status, ...(vacatedRoom ? { room: vacatedRoom } : {}) },
      next: { accountStatus: 'deactivated', academicStatus: nextAcademic, reason, ...(vacatedRoom ? { room: null } : {}), ...(batchId ? { batchId } : {}) },
    });
  }
  return true;
}

export async function deactivateStudent(actor, studentId, input) {
  await withTransaction(async (db) => {
    const student = await lockStudent(studentId, db);
    const changed = await deactivateLocked(db, actor, student, input);
    if (!changed) throw ApiError.conflict('This account is already deactivated.', 'ALREADY_DEACTIVATED');
  });
  return getLifecycle(studentId);
}

export async function reactivateStudent(actor, studentId, { reason, academicStatus }) {
  await withTransaction(async (db) => {
    const student = await lockStudent(studentId, db);
    if (student.account_status === 'active' && student.is_active) {
      throw ApiError.conflict('This account is already active.', 'ALREADY_ACTIVE');
    }
    const nextAcademic = academicStatus ?? (student.academic_status === 'graduated' ? student.academic_status : 'active');
    await db.query(
      `UPDATE students
          SET account_status = 'active', account_status_changed_at = now(), deactivated_at = NULL,
              deactivation_reason = NULL, deactivated_by = NULL, academic_status = $2
        WHERE user_id = $1`,
      [studentId, nextAcademic],
    );
    await db.query('UPDATE users SET is_active = TRUE, failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [studentId]);
    await history(db, studentId, {
      action: 'reactivated',
      fromAccount: student.account_status,
      toAccount: 'active',
      fromAcademic: student.academic_status,
      toAcademic: nextAcademic,
      reason,
      actorId: actor.id,
      actorRole: actor.role,
    });
    await recordAdminAction(db, actor, {
      action: 'student.reactivated',
      entityType: 'student',
      entityId: studentId,
      entityLabel: label(student),
      previous: { accountStatus: student.account_status },
      next: { accountStatus: 'active', academicStatus: nextAcademic, reason },
    });
  });
  return getLifecycle(studentId);
}

/** Suspend (temporary, disciplinary) or mark inactive; both block sign-in like deactivation. */
export async function setAccountStatus(actor, studentId, { status, reason }) {
  if (status === 'deactivated') return deactivateStudent(actor, studentId, { reason });
  if (status === 'active') return reactivateStudent(actor, studentId, { reason });
  await withTransaction(async (db) => {
    const student = await lockStudent(studentId, db);
    if (student.account_status === status) throw ApiError.conflict(`This account is already ${status}.`, 'NO_CHANGE');
    await db.query(
      `UPDATE students SET account_status = $2, account_status_changed_at = now() WHERE user_id = $1`,
      [studentId, status],
    );
    await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [studentId]);
    await revokeUserSessions(studentId, { reason: `account_${status}` }, db);
    await history(db, studentId, {
      action: status,
      fromAccount: student.account_status,
      toAccount: status,
      reason,
      actorId: actor.id,
      actorRole: actor.role,
    });
    await recordAdminAction(db, actor, {
      action: `student.${status}`,
      entityType: 'student',
      entityId: studentId,
      entityLabel: label(student),
      previous: { accountStatus: student.account_status },
      next: { accountStatus: status, reason },
    });
  });
  return getLifecycle(studentId);
}

export async function updateAcademicRecord(actor, studentId, input) {
  await withTransaction(async (db) => {
    const before = (
      await db.query(
        `SELECT s.*, u.full_name FROM students s JOIN users u ON u.id = s.user_id WHERE s.user_id = $1 FOR UPDATE OF s`,
        [studentId],
      )
    ).rows[0];
    if (!before) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
    const next = {
      course: input.course === undefined ? before.course : input.course,
      admission_year: input.admissionYear === undefined ? before.admission_year : input.admissionYear,
      expected_graduation_date: input.expectedGraduationDate === undefined ? before.expected_graduation_date : input.expectedGraduationDate,
      actual_graduation_date: input.actualGraduationDate === undefined ? before.actual_graduation_date : input.actualGraduationDate,
      academic_status: input.academicStatus ?? before.academic_status,
      department: input.department ?? before.department,
      academic_year: input.academicYear ?? before.academic_year,
    };
    await db.query(
      `UPDATE students
          SET course = $2, admission_year = $3, expected_graduation_date = $4, actual_graduation_date = $5,
              academic_status = $6, department = $7, academic_year = $8,
              graduation_alerted_at = CASE WHEN $4::date IS DISTINCT FROM expected_graduation_date THEN NULL ELSE graduation_alerted_at END
        WHERE user_id = $1`,
      [studentId, next.course, next.admission_year, next.expected_graduation_date, next.actual_graduation_date, next.academic_status, next.department, next.academic_year],
    );
    const previous = {};
    const changed = {};
    for (const key of Object.keys(next)) {
      if (String(before[key] ?? '') !== String(next[key] ?? '')) {
        previous[key] = before[key] ?? null;
        changed[key] = next[key] ?? null;
      }
    }
    if (!Object.keys(changed).length) return;
    if (changed.academic_status) {
      await history(db, studentId, {
        action: 'academic_status_changed',
        fromAcademic: before.academic_status,
        toAcademic: next.academic_status,
        reason: input.reason ?? null,
        actorId: actor.id,
        actorRole: actor.role,
      });
    }
    await recordAdminAction(db, actor, {
      action: 'student.academic_updated',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${before.full_name} (${before.register_number})`,
      previous,
      next: changed,
    });
  });
  return getLifecycle(studentId);
}

// ─── Bulk deactivation (graduating batches) ────────────────────────────────

function bulkWhere(input, add) {
  const where = ['u.deleted_at IS NULL'];
  if (input.studentIds?.length) where.push(`s.user_id = ANY(${add(input.studentIds)}::int[])`);
  if (input.graduationBefore) where.push(`COALESCE(s.actual_graduation_date, s.expected_graduation_date) <= ${add(input.graduationBefore)}::date`);
  if (input.admissionYear) where.push(`s.admission_year = ${add(input.admissionYear)}`);
  if (input.academicYear) where.push(`s.academic_year = ${add(input.academicYear)}`);
  if (input.academicStatusFilter) where.push(`s.academic_status = ${add(input.academicStatusFilter)}`);
  if (input.hostelId) where.push(`h.id = ${add(input.hostelId)}`);
  if (!input.studentIds?.length && !input.graduationBefore && !input.admissionYear && !input.academicYear && !input.academicStatusFilter) {
    throw ApiError.validation('Choose students or a filter.', { studentIds: 'Select students, or filter by graduation date, admission year, year or status' });
  }
  return where;
}

/** Who a bulk deactivation would affect — shown for confirmation before anything changes. */
export async function previewBulkDeactivation(input) {
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const where = bulkWhere(input, add);
  const { rows } = await pool.query(
    `SELECT s.user_id, u.full_name, s.register_number, s.department, s.course, s.admission_year, s.academic_year,
            s.expected_graduation_date, s.actual_graduation_date, s.academic_status, s.account_status,
            h.code AS hostel_code, b.name AS block_name, r.room_number,
            (SELECT count(*) FROM complaints c WHERE c.student_id = s.user_id AND c.deleted_at IS NULL
               AND c.status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled')) AS open_complaints
       FROM students s JOIN users u ON u.id = s.user_id
       LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN blocks b ON b.id = r.block_id
       LEFT JOIN hostels h ON h.id = b.hostel_id
      WHERE ${where.join(' AND ')}
      ORDER BY u.full_name
      LIMIT ${MAX_BULK + 1}`,
    params,
  );
  const items = rows.slice(0, MAX_BULK).map((row) => ({
    id: row.user_id,
    fullName: row.full_name,
    registerNumber: row.register_number,
    department: row.department,
    course: row.course,
    admissionYear: row.admission_year,
    academicYear: row.academic_year,
    expectedGraduationDate: row.expected_graduation_date,
    actualGraduationDate: row.actual_graduation_date,
    academicStatus: row.academic_status,
    accountStatus: row.account_status,
    location: row.hostel_code ? `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}` : null,
    openComplaints: row.open_complaints,
    eligible: row.account_status !== 'deactivated',
  }));
  return {
    items,
    truncated: rows.length > MAX_BULK,
    eligibleCount: items.filter((item) => item.eligible).length,
    alreadyDeactivated: items.filter((item) => !item.eligible).length,
    withOpenComplaints: items.filter((item) => item.eligible && item.openComplaints > 0).length,
  };
}

/** Deactivate the previewed students in one transaction (all or nothing). */
export async function bulkDeactivate(actor, { studentIds, reason, academicStatus }) {
  if (!studentIds?.length) throw ApiError.validation('Select students to deactivate.', { studentIds: 'Select at least one student' });
  if (studentIds.length > MAX_BULK) throw ApiError.validation(`At most ${MAX_BULK} students at a time.`, { studentIds: `At most ${MAX_BULK}` });
  const batchId = crypto.randomUUID();
  const result = await withTransaction(async (db) => {
    let deactivated = 0;
    let skipped = 0;
    for (const id of [...new Set(studentIds)].sort((a, b) => a - b)) {
      const student = await lockStudent(id, db);
      if (await deactivateLocked(db, actor, student, { reason, academicStatus, batchId })) deactivated += 1;
      else skipped += 1;
    }
    await recordAdminAction(db, actor, {
      action: 'student.bulk_deactivated',
      entityType: 'student',
      entityLabel: `${deactivated} student(s)`,
      next: { batchId, deactivated, skipped, reason, academicStatus: academicStatus ?? null },
    });
    return { batchId, deactivated, skipped };
  });
  return result;
}

// ─── Warden recommendations ─────────────────────────────────────────────────

export async function recommendDeactivation(actor, scope, studentId, { reason, academicStatus }) {
  return withTransaction(async (db) => {
    const params = [studentId];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    const scopeSql = studentScopeSql(scope, add);
    const { rows } = await db.query(
      `SELECT s.user_id, s.register_number, s.account_status, u.full_name
         FROM students s JOIN users u ON u.id = s.user_id
         LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
         LEFT JOIN rooms r ON r.id = ra.room_id
         LEFT JOIN blocks b ON b.id = r.block_id
         LEFT JOIN hostels h ON h.id = b.hostel_id
        WHERE s.user_id = $1 AND u.deleted_at IS NULL ${scopeSql ? `AND ${scopeSql}` : ''}`,
      params,
    );
    const student = rows[0];
    if (!student) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
    if (student.account_status === 'deactivated') throw ApiError.conflict('This account is already deactivated.', 'ALREADY_DEACTIVATED');
    try {
      await db.query(
        `INSERT INTO student_deactivation_requests (student_id, requested_by, reason, academic_status) VALUES ($1, $2, $3, $4)`,
        [studentId, actor.id, reason, academicStatus ?? null],
      );
    } catch (err) {
      if (err.code === '23505') throw ApiError.conflict('A recommendation for this student is already waiting for an admin.', 'ALREADY_REQUESTED');
      throw err;
    }
    await history(db, studentId, { action: 'deactivation_recommended', reason, actorId: actor.id, actorRole: actor.role });
    await recordAdminAction(db, actor, {
      action: 'student.deactivation_recommended',
      entityType: 'student',
      entityId: studentId,
      entityLabel: label(student),
      next: { reason, academicStatus: academicStatus ?? null },
    });
    await notifyAdmins(db, {
      type: 'student.deactivation_recommended',
      title: `Deactivation recommended: ${student.full_name}`,
      message: `${actor.fullName} recommends deactivating ${label(student)}. Reason: ${reason}`,
      link: `/admin/students/${studentId}`,
    });
    return { studentId, status: 'pending' };
  });
}

export async function listDeactivationRequests(query) {
  const page = pagination(query, 20);
  const status = query.status ?? 'pending';
  const { rows } = await pool.query(
    `SELECT r.id, r.student_id, r.reason, r.academic_status, r.status, r.created_at, r.decided_at, r.decision_note,
            su.full_name AS student_name, s.register_number, ru.full_name AS requested_by_name, du.full_name AS decided_by_name,
            count(*) OVER () AS total_count
       FROM student_deactivation_requests r
       JOIN students s ON s.user_id = r.student_id
       JOIN users su ON su.id = r.student_id
       JOIN users ru ON ru.id = r.requested_by
       LEFT JOIN users du ON du.id = r.decided_by
      WHERE ($1 = 'all' OR r.status = $1)
      ORDER BY r.created_at DESC
      LIMIT $2 OFFSET $3`,
    [status, page.pageSize, page.offset],
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      student: { id: row.student_id, fullName: row.student_name, registerNumber: row.register_number },
      reason: row.reason,
      academicStatus: row.academic_status,
      status: row.status,
      requestedBy: row.requested_by_name,
      createdAt: row.created_at,
      decidedBy: row.decided_by_name,
      decidedAt: row.decided_at,
      decisionNote: row.decision_note,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}

export async function decideDeactivationRequest(actor, requestId, { decision, note }) {
  await withTransaction(async (db) => {
    const { rows } = await db.query('SELECT * FROM student_deactivation_requests WHERE id = $1 FOR UPDATE', [requestId]);
    const request = rows[0];
    if (!request) throw ApiError.notFound('Request not found.', 'REQUEST_NOT_FOUND');
    if (request.status !== 'pending') throw ApiError.conflict('This request has already been decided.', 'ALREADY_DECIDED');
    if (decision === 'approve') {
      const student = await lockStudent(request.student_id, db);
      await db.query(`UPDATE student_deactivation_requests SET decision_note = $2 WHERE id = $1`, [requestId, note ?? null]);
      await deactivateLocked(db, actor, student, {
        reason: note ? `${request.reason} — ${note}` : request.reason,
        academicStatus: request.academic_status ?? undefined,
      });
    } else {
      await db.query(
        `UPDATE student_deactivation_requests SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1`,
        [requestId, actor.id, note ?? null],
      );
      await recordAdminAction(db, actor, {
        action: 'student.deactivation_request_rejected',
        entityType: 'student',
        entityId: request.student_id,
        next: { requestId, note: note ?? null },
      });
    }
  });
  return { id: requestId, decision };
}

// ─── Read ───────────────────────────────────────────────────────────────────

export async function getLifecycle(studentId) {
  const [student, events, requests] = await Promise.all([
    pool.query(
      `SELECT s.course, s.admission_year, s.expected_graduation_date, s.actual_graduation_date, s.academic_status,
              s.account_status, s.account_status_changed_at, s.deactivated_at, s.deactivation_reason,
              du.full_name AS deactivated_by_name
         FROM students s LEFT JOIN users du ON du.id = s.deactivated_by WHERE s.user_id = $1`,
      [studentId],
    ),
    pool.query(
      `SELECT h.id, h.action, h.from_account_status, h.to_account_status, h.from_academic_status, h.to_academic_status,
              h.reason, h.performed_by_role, h.batch_id, h.created_at, u.full_name AS performed_by_name
         FROM student_account_history h LEFT JOIN users u ON u.id = h.performed_by
        WHERE h.student_id = $1 ORDER BY h.created_at DESC, h.id DESC LIMIT 50`,
      [studentId],
    ),
    pool.query(
      `SELECT r.id, r.reason, r.status, r.created_at, u.full_name AS requested_by_name
         FROM student_deactivation_requests r JOIN users u ON u.id = r.requested_by
        WHERE r.student_id = $1 AND r.status = 'pending'`,
      [studentId],
    ),
  ]);
  const row = student.rows[0];
  if (!row) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
  return {
    course: row.course,
    admissionYear: row.admission_year,
    expectedGraduationDate: row.expected_graduation_date,
    actualGraduationDate: row.actual_graduation_date,
    academicStatus: row.academic_status,
    accountStatus: row.account_status,
    accountStatusChangedAt: row.account_status_changed_at,
    deactivatedAt: row.deactivated_at,
    deactivationReason: row.deactivation_reason,
    deactivatedBy: row.deactivated_by_name,
    pendingRecommendation: requests.rows[0]
      ? { id: requests.rows[0].id, reason: requests.rows[0].reason, requestedBy: requests.rows[0].requested_by_name, createdAt: requests.rows[0].created_at }
      : null,
    history: events.rows.map((event) => ({
      id: event.id,
      action: event.action,
      fromAccountStatus: event.from_account_status,
      toAccountStatus: event.to_account_status,
      fromAcademicStatus: event.from_academic_status,
      toAcademicStatus: event.to_academic_status,
      reason: event.reason,
      performedBy: event.performed_by_name ?? (event.performed_by_role === 'system' ? 'System' : null),
      performedByRole: event.performed_by_role,
      batchId: event.batch_id,
      createdAt: event.created_at,
    })),
  };
}

// ─── Scheduled graduation check ─────────────────────────────────────────────

/**
 * Daily check: alert admins about students approaching or past their expected
 * graduation date (once per student). Accounts are only deactivated
 * automatically if the institution has enabled that policy.
 */
export async function runGraduationCheck() {
  const settings = await getStudentLifecycleSettings();
  const today = todayIso();
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT s.user_id, s.register_number, s.expected_graduation_date, u.full_name
         FROM students s JOIN users u ON u.id = s.user_id
        WHERE s.account_status = 'active' AND u.deleted_at IS NULL AND s.graduation_alerted_at IS NULL
          AND s.expected_graduation_date IS NOT NULL
          AND s.expected_graduation_date <= $1::date + make_interval(days => $2::int)
        ORDER BY s.expected_graduation_date
        LIMIT 500
        FOR UPDATE OF s SKIP LOCKED`,
      [today, settings.graduationAlertDays],
    );
    if (rows.length) {
      await db.query('UPDATE students SET graduation_alerted_at = now() WHERE user_id = ANY($1::int[])', [rows.map((row) => row.user_id)]);
      const past = rows.filter((row) => row.expected_graduation_date <= today).length;
      await notifyAdmins(db, {
        type: 'student.graduation_due',
        title: `${rows.length} student(s) approaching or past graduation`,
        message: `${rows.length} active student account(s) reach their expected graduation date within ${settings.graduationAlertDays} days (${past} already past). Review them under Students → Lifecycle and deactivate confirmed graduates.`,
        link: '/admin/students?lifecycle=graduating',
        dedupeKey: `graduation_due:${today}`,
      });
    }

    let autoDeactivated = 0;
    if (settings.autoDeactivateAfterGraduation) {
      const due = await db.query(
        `SELECT s.user_id, s.register_number, s.account_status, s.academic_status, s.actual_graduation_date, u.full_name, u.is_active
           FROM students s JOIN users u ON u.id = s.user_id
          WHERE s.account_status = 'active' AND u.deleted_at IS NULL
            AND COALESCE(s.actual_graduation_date, s.expected_graduation_date) + make_interval(days => $2::int) < $1::date
          LIMIT 500
          FOR UPDATE OF s, u SKIP LOCKED`,
        [today, settings.autoDeactivateGraceDays],
      );
      for (const student of due.rows) {
        if (
          await deactivateLocked(db, null, student, {
            reason: `Automatically deactivated ${settings.autoDeactivateGraceDays} days after graduation (institution policy)`,
            academicStatus: 'graduated',
          })
        ) {
          autoDeactivated += 1;
        }
      }
    }
    return { alerted: rows.length, autoDeactivated };
  });
}

export { MAX_BULK };
