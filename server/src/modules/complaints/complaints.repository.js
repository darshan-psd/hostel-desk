import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';

// ─── Writes ─────────────────────────────────────────────────────────────────

/** Atomically reserve the next ticket sequence number for `year`. */
export async function nextTicketNumber(year, db) {
  const { rows } = await db.query(
    `INSERT INTO ticket_counters (year, last_value) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_value = ticket_counters.last_value + 1
     RETURNING last_value`,
    [year],
  );
  return rows[0].last_value;
}

export async function insertComplaint(complaint, db) {
  const { rows } = await db.query(
    `INSERT INTO complaints
       (ticket_id, student_id, room_id, category_id, problem_id, category_name, problem_title,
        custom_problem, description, priority, status, due_at,
        department_id, state_classification_id, state_classification_name, supervisor_id, supervisor_assigned_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'submitted', $11, $12, $13, $14, $15,
             CASE WHEN $15::int IS NULL THEN NULL ELSE now() END)
     RETURNING id, ticket_id, status, priority, created_at`,
    [
      complaint.ticketId,
      complaint.studentId,
      complaint.roomId,
      complaint.categoryId,
      complaint.problemId,
      complaint.categoryName,
      complaint.problemTitle,
      complaint.customProblem,
      complaint.description,
      complaint.priority,
      complaint.dueAt,
      complaint.departmentId ?? null,
      complaint.stateClassificationId ?? null,
      complaint.stateClassificationName ?? null,
      complaint.supervisorId ?? null,
    ],
  );
  return rows[0];
}

export async function insertStatusHistory(
  { complaintId, fromStatus = null, toStatus, changedBy, actorRole, note = null, event = 'status_changed', metadata = {} },
  db,
) {
  await db.query(
    `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, actor_role, note, event, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [complaintId, fromStatus, toStatus, changedBy, actorRole, note, event, JSON.stringify(metadata)],
  );
}

export async function insertImages(images, db) {
  for (const image of images) {
    await db.query(
      `INSERT INTO complaint_images (complaint_id, uploaded_by, kind, storage_key, original_name, mime_type, size_bytes, reopen_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        image.complaintId,
        image.uploadedBy,
        image.kind,
        image.storageKey,
        image.originalName,
        image.mimeType,
        image.sizeBytes,
        image.reopenId ?? null,
      ],
    );
  }
}

export async function insertRemark({ complaintId, authorId, authorRole, body, visibility = 'all', isImportant = false }, db) {
  const { rows } = await db.query(
    `INSERT INTO complaint_remarks (complaint_id, author_id, author_role, body, visibility, is_important)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [complaintId, authorId, authorRole, body, visibility, isImportant],
  );
  return rows[0];
}

// ─── Single complaint ───────────────────────────────────────────────────────

const DETAIL_SELECT = `
  SELECT c.id, c.ticket_id, c.student_id, c.room_id, c.category_id, c.problem_id, c.category_name, c.problem_title,
         c.custom_problem, c.description, c.priority, c.status, c.status_changed_at, c.due_at, c.resolved_at,
         c.reopen_count, c.overdue_notified_at, c.created_at, c.updated_at,
         c.verified_at, c.closed_at, c.last_reopened_at, c.last_activity_at, c.resolution_notes,
         c.escalation_level, c.escalated_at, c.supervisor_id, c.supervisor_assigned_at,
         c.department_id, d.name AS department_name, d.kind AS department_kind, d.is_maintenance AS department_is_maintenance,
         c.state_classification_id, c.state_classification_name,
         spu.full_name AS supervisor_name, spu.email AS supervisor_email, spu.is_active AS supervisor_active,
         (c.due_at < now() AND ${SQL.OPEN('c')}) AS is_overdue,
         p.is_other, cc.icon AS category_icon,
         su.full_name AS student_name, su.email AS student_email, su.mobile AS student_mobile,
         s.register_number, s.department AS student_department, s.academic_year,
         r.room_number, f.floor_number, f.label AS floor_label,
         b.id AS block_id, b.name AS block_name, b.code AS block_code,
         h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code
    FROM complaints c
    JOIN predefined_problems p   ON p.id = c.problem_id
    JOIN complaint_categories cc ON cc.id = c.category_id
    JOIN students s ON s.user_id = c.student_id
    JOIN users su   ON su.id = c.student_id
    JOIN rooms r    ON r.id = c.room_id
    JOIN floors f   ON f.id = r.floor_id
    JOIN blocks b   ON b.id = r.block_id
    JOIN hostels h  ON h.id = b.hostel_id
    LEFT JOIN departments d ON d.id = c.department_id
    LEFT JOIN users spu ON spu.id = c.supervisor_id`;

export async function findComplaint(complaintId, db = pool) {
  const { rows } = await db.query(`${DETAIL_SELECT} WHERE c.id = $1 AND c.deleted_at IS NULL`, [complaintId]);
  return rows[0] ?? null;
}

/** A complaint, only if it belongs to `studentId`. */
export async function findStudentComplaint(complaintId, studentId, db = pool) {
  const { rows } = await db.query(
    `${DETAIL_SELECT} WHERE c.id = $1 AND c.student_id = $2 AND c.deleted_at IS NULL`,
    [complaintId, studentId],
  );
  return rows[0] ?? null;
}

/** Lock the complaint row for the rest of the transaction (serialises actions on it). */
export async function lockComplaint(complaintId, db) {
  const { rows } = await db.query(
    `SELECT c.id, c.ticket_id, c.student_id, c.status, c.priority, c.created_at, c.custom_problem, c.problem_title,
            c.category_id, c.category_name, c.description, c.department_id, c.supervisor_id, c.escalation_level,
            c.resolved_at, c.verified_at, c.closed_at, c.reopen_count, c.state_classification_name,
            b.id AS block_id, b.hostel_id
       FROM complaints c
       JOIN rooms r ON r.id = c.room_id
       JOIN blocks b ON b.id = r.block_id
      WHERE c.id = $1 AND c.deleted_at IS NULL
        FOR UPDATE OF c`,
    [complaintId],
  );
  return rows[0] ?? null;
}

export async function findTicketForStudent(ticketId, studentId) {
  const { rows } = await pool.query(
    'SELECT id FROM complaints WHERE upper(ticket_id) = upper($1) AND student_id = $2 AND deleted_at IS NULL',
    [ticketId, studentId],
  );
  return rows[0] ?? null;
}

export async function listImages(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, kind, mime_type, size_bytes, original_name, uploaded_by, reopen_id, created_at
       FROM complaint_images WHERE complaint_id = $1 AND deleted_at IS NULL ORDER BY id`,
    [complaintId],
  );
  return rows;
}

/**
 * Completion photos added in the current round of work. A round starts when the
 * complaint is assigned (also after a reopen) or sent back for rework.
 */
export async function countCompletionImagesThisRound(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT count(*) AS total
       FROM complaint_images i
      WHERE i.complaint_id = $1 AND i.kind = 'completion' AND i.deleted_at IS NULL
        AND i.created_at >= COALESCE(
              GREATEST(
                (SELECT max(a.assigned_at) FROM complaint_assignments a WHERE a.complaint_id = $1),
                (SELECT max(h.created_at) FROM complaint_status_history h WHERE h.complaint_id = $1 AND h.event = 'rework_requested')
              ), '-infinity')`,
    [complaintId],
  );
  return rows[0].total;
}

export async function findImage(imageId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, complaint_id, storage_key, mime_type, size_bytes FROM complaint_images WHERE id = $1 AND deleted_at IS NULL',
    [imageId],
  );
  return rows[0] ?? null;
}

export async function listHistory(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT h.id, h.from_status, h.to_status, h.actor_role, h.note, h.event, h.metadata, h.created_at, u.full_name AS actor_name
       FROM complaint_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.complaint_id = $1
      ORDER BY h.created_at, h.id`,
    [complaintId],
  );
  return rows;
}

export async function listRemarks(complaintId, visibilities, db = pool) {
  const { rows } = await db.query(
    `SELECT r.id, r.author_role, r.body, r.visibility, r.is_important, r.created_at, u.full_name AS author_name
       FROM complaint_remarks r
       LEFT JOIN users u ON u.id = r.author_id
      WHERE r.complaint_id = $1 AND r.deleted_at IS NULL AND r.visibility = ANY($2::text[])
      ORDER BY r.created_at, r.id`,
    [complaintId, visibilities],
  );
  return rows;
}

export async function listAssignments(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT a.id, a.staff_id, a.assigned_by, a.assigned_by_role, a.assigned_at, a.note, a.acknowledged_at, a.accepted_at, a.started_at,
            a.completed_at, a.ended_at, a.end_reason,
            su.full_name AS staff_name, su.mobile AS staff_mobile, su.email AS staff_email,
            ms.staff_code, ms.availability, ms.specialization, sc.name AS staff_category,
            au.full_name AS assigned_by_name
       FROM complaint_assignments a
       JOIN users su ON su.id = a.staff_id
       JOIN maintenance_staff ms ON ms.user_id = a.staff_id
       LEFT JOIN complaint_categories sc ON sc.id = ms.category_id
       LEFT JOIN users au ON au.id = a.assigned_by
      WHERE a.complaint_id = $1
      ORDER BY a.assigned_at, a.id`,
    [complaintId],
  );
  return rows;
}

export async function findOpenAssignment(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT a.*, u.full_name AS staff_name FROM complaint_assignments a JOIN users u ON u.id = a.staff_id
      WHERE a.complaint_id = $1 AND a.ended_at IS NULL`,
    [complaintId],
  );
  return rows[0] ?? null;
}

export async function findFeedback(complaintId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, rating, comments, staff_id, created_at, updated_at FROM feedback WHERE complaint_id = $1',
    [complaintId],
  );
  return rows[0] ?? null;
}

/** Everything notifications and emails need about a complaint: location, student and routing. */
export async function findNotificationContext(complaintId, db) {
  const { rows } = await db.query(
    `SELECT su.full_name AS student_name, s.register_number, h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code,
            b.id AS block_id, b.name AS block_name, f.label AS floor_label, f.floor_number, r.room_number,
            c.department_id, d.name AS department_name, spu.id AS supervisor_id, c.state_classification_name, c.created_at
       FROM complaints c
       JOIN users su ON su.id = c.student_id
       JOIN students s ON s.user_id = c.student_id
       JOIN rooms r ON r.id = c.room_id
       JOIN floors f ON f.id = r.floor_id
       JOIN blocks b ON b.id = r.block_id
       JOIN hostels h ON h.id = b.hostel_id
       LEFT JOIN departments d ON d.id = c.department_id
       -- A deactivated supervisor can't act, so whoever covers for them is told instead.
       LEFT JOIN users spu ON spu.id = c.supervisor_id AND spu.is_active AND spu.deleted_at IS NULL
      WHERE c.id = $1`,
    [complaintId],
  );
  const row = rows[0];
  if (!row) return {};
  return {
    studentName: row.student_name,
    registerNumber: row.register_number,
    location: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`,
    hostelId: row.hostel_id,
    hostelName: row.hostel_name,
    blockId: row.block_id,
    blockName: row.block_name,
    floor: row.floor_label ?? `Floor ${row.floor_number}`,
    roomNumber: row.room_number,
    departmentId: row.department_id,
    departmentName: row.department_name,
    supervisorId: row.supervisor_id,
    stateClassification: row.state_classification_name,
    submittedAt: row.created_at,
  };
}

/** Every reopening cycle of a complaint, oldest first. */
export async function listReopens(complaintId, db = pool) {
  const { rows } = await db.query(
    `SELECT r.id, r.reopen_number, r.reason, r.previous_status, r.previous_resolved_at, r.previous_verified_at,
            r.previous_closed_at, r.reopened_by_role, r.reopened_at, u.full_name AS reopened_by_name
       FROM complaint_reopens r LEFT JOIN users u ON u.id = r.reopened_by
      WHERE r.complaint_id = $1
      ORDER BY r.reopen_number`,
    [complaintId],
  );
  return rows;
}

export async function insertReopen(
  { complaintId, reopenNumber, reason, previousStatus, previousResolvedAt, previousVerifiedAt, previousClosedAt, reopenedBy, reopenedByRole },
  db,
) {
  const { rows } = await db.query(
    `INSERT INTO complaint_reopens
       (complaint_id, reopen_number, reason, previous_status, previous_resolved_at, previous_verified_at,
        previous_closed_at, reopened_by, reopened_by_role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, reopened_at`,
    [complaintId, reopenNumber, reason, previousStatus, previousResolvedAt, previousVerifiedAt, previousClosedAt, reopenedBy, reopenedByRole],
  );
  return rows[0];
}

// ─── Student summaries ──────────────────────────────────────────────────────

export async function countByStatusForStudent(studentId, db = pool) {
  const { rows } = await db.query(
    `SELECT status, count(*) AS total FROM complaints
      WHERE student_id = $1 AND deleted_at IS NULL GROUP BY status`,
    [studentId],
  );
  return rows;
}

export async function listRecentForStudent(studentId, limit, db = pool) {
  const { rows } = await db.query(
    `SELECT c.id, c.ticket_id, c.category_name, cc.icon AS category_icon, c.problem_title, c.custom_problem,
            c.priority, c.status, c.created_at, c.status_changed_at
       FROM complaints c
       JOIN complaint_categories cc ON cc.id = c.category_id
      WHERE c.student_id = $1 AND c.deleted_at IS NULL
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT $2`,
    [studentId, limit],
  );
  return rows;
}

/** Resolved complaints awaiting feedback, and feedback already given. */
export async function listStudentFeedback(studentId) {
  const [pending, given] = await Promise.all([
    pool.query(
      `SELECT c.id, c.ticket_id, c.category_name, cc.icon AS category_icon, c.problem_title, c.custom_problem,
              c.priority, c.status, c.created_at, c.resolved_at, c.status_changed_at
         FROM complaints c
         JOIN complaint_categories cc ON cc.id = c.category_id
         LEFT JOIN feedback fb ON fb.complaint_id = c.id
        WHERE c.student_id = $1 AND c.status IN ${SQL.DONE} AND fb.id IS NULL AND c.deleted_at IS NULL
        ORDER BY c.resolved_at DESC NULLS LAST`,
      [studentId],
    ),
    pool.query(
      `SELECT fb.id, fb.rating, fb.comments, fb.created_at, fb.updated_at,
              c.id AS complaint_id, c.ticket_id, c.problem_title, c.custom_problem, c.category_name, cc.icon AS category_icon,
              su.full_name AS staff_name
         FROM feedback fb
         JOIN complaints c ON c.id = fb.complaint_id
         JOIN complaint_categories cc ON cc.id = c.category_id
         LEFT JOIN users su ON su.id = fb.staff_id
        WHERE fb.student_id = $1
        ORDER BY fb.created_at DESC`,
      [studentId],
    ),
  ]);
  return { pending: pending.rows, given: given.rows };
}

export async function upsertFeedback({ complaintId, studentId, staffId, rating, comments }, db) {
  const { rows } = await db.query(
    `INSERT INTO feedback (complaint_id, student_id, staff_id, rating, comments)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (complaint_id) DO UPDATE SET rating = EXCLUDED.rating, comments = EXCLUDED.comments, staff_id = EXCLUDED.staff_id
     RETURNING id, (xmax = 0) AS created`,
    [complaintId, studentId, staffId, rating, comments],
  );
  return rows[0];
}
