import { pool } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { studentScopeSql } from '../access/scope.js';
import { listComplaints } from '../complaints/complaints.query.js';
import { toListItem } from '../complaints/complaints.mapper.js';
import { getLifecycle } from './students.lifecycle.service.js';
import { listDirectory } from './students.directory.service.js';

const STUDENT_SELECT = `
  SELECT u.id, u.full_name, u.email, u.mobile, u.is_active, u.last_login_at, u.created_at,
         s.register_number, s.department, s.academic_year, s.verification_method, s.verified_at,
         s.course, s.admission_year, s.expected_graduation_date, s.actual_graduation_date, s.academic_status,
         s.account_status, s.deactivated_at, s.complaint_restricted, s.alternate_mobile, s.batch, s.admission_date, s.bed_number,
         COALESCE(s.registry_id, sr.id) AS registry_id, CASE WHEN sr.source IN ('manual', 'excel') THEN sr.source ELSE 'qr' END AS source,
         sr.import_session_id,
         r.id AS room_id, r.room_number, b.id AS block_id, b.name AS block_name, h.id AS hostel_id, h.name AS hostel_name,
         h.code AS hostel_code, ra.assigned_at,
         (SELECT count(*) FROM complaints c WHERE c.student_id = u.id AND c.deleted_at IS NULL) AS complaint_count
    FROM students s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN student_registry sr ON sr.id = s.registry_id OR (s.registry_id IS NULL AND sr.register_number = s.register_number)
    LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
    LEFT JOIN rooms r ON r.id = ra.room_id
    LEFT JOIN blocks b ON b.id = r.block_id
    LEFT JOIN hostels h ON h.id = b.hostel_id`;

function toStudentDto(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    registerNumber: row.register_number,
    department: row.department,
    academicYear: row.academic_year,
    verificationMethod: row.verification_method,
    verifiedAt: row.verified_at,
    complaintCount: row.complaint_count,
    course: row.course,
    admissionYear: row.admission_year,
    expectedGraduationDate: row.expected_graduation_date,
    actualGraduationDate: row.actual_graduation_date,
    academicStatus: row.academic_status,
    accountStatus: row.account_status,
    deactivatedAt: row.deactivated_at,
    complaintRestricted: row.complaint_restricted,
    alternateMobile: row.alternate_mobile,
    batch: row.batch,
    admissionDate: row.admission_date,
    bedNumber: row.bed_number,
    registryId: row.registry_id,
    source: row.source,
    importSessionId: row.import_session_id,
    room: row.room_id
      ? {
          id: row.room_id,
          roomNumber: row.room_number,
          block: { id: row.block_id, name: row.block_name },
          hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
          assignedAt: row.assigned_at,
        }
      : null,
  };
}

/**
 * Students directory. `scope` limits wardens to their hostels/blocks.
 * `registration`: registered (default, accounts only) | pending (roster entries
 * awaiting QR registration) | all.
 */
export async function listStudents(query, scope = { all: true }) {
  return listDirectory(query, scope);
}

export async function getStudent(studentId, scope = { all: true }) {
  const params = [studentId];
  const scopeSql = studentScopeSql(scope, (value) => {
    params.push(value);
    return `$${params.length}`;
  });
  const { rows } = await pool.query(
    `${STUDENT_SELECT} WHERE u.id = $1 AND u.deleted_at IS NULL ${scopeSql ? `AND ${scopeSql}` : ''}`,
    params,
  );
  if (!rows[0]) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
  const [history, complaints, lifecycle, stats] = await Promise.all([
    pool.query(
      `SELECT ra.id, ra.assigned_at, ra.vacated_at, ra.source, ra.notes, r.id AS room_id, r.room_number,
              b.name AS block_name, h.code AS hostel_code
         FROM room_assignments ra
         JOIN rooms r ON r.id = ra.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
        WHERE ra.student_id = $1 ORDER BY ra.assigned_at DESC`,
      [studentId],
    ),
    listComplaints({ scope: { studentId }, sort: 'newest', limit: 25, offset: 0 }),
    getLifecycle(studentId),
    pool.query(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled')) AS pending,
              count(*) FILTER (WHERE status IN ('resolved', 'verified', 'closed')) AS resolved,
              count(*) FILTER (WHERE reopen_count > 0) AS reopened
         FROM complaints WHERE student_id = $1 AND deleted_at IS NULL`,
      [studentId],
    ),
  ]);
  return {
    ...toStudentDto(rows[0]),
    roomHistory: history.rows.map((row) => ({
      id: row.id,
      room: { id: row.room_id, label: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}` },
      assignedAt: row.assigned_at,
      vacatedAt: row.vacated_at,
      source: row.source,
      notes: row.notes,
    })),
    complaints: complaints.rows.map(toListItem),
    complaintStats: Object.fromEntries(Object.entries(stats.rows[0]).map(([k, v]) => [k, Number(v)])),
    lifecycle,
  };
}
