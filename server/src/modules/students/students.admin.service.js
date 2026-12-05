import { pool } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { todayIso } from '../../utils/time.js';
import { studentScopeSql } from '../access/scope.js';
import { listComplaints } from '../complaints/complaints.query.js';
import { toListItem } from '../complaints/complaints.mapper.js';
import { getLifecycle } from './students.lifecycle.service.js';

const STUDENT_SELECT = `
  SELECT u.id, u.full_name, u.email, u.mobile, u.is_active, u.last_login_at, u.created_at,
         s.register_number, s.department, s.academic_year, s.verification_method, s.verified_at,
         s.course, s.admission_year, s.expected_graduation_date, s.actual_graduation_date, s.academic_status,
         s.account_status, s.deactivated_at, s.complaint_restricted,
         r.id AS room_id, r.room_number, b.id AS block_id, b.name AS block_name, h.id AS hostel_id, h.name AS hostel_name,
         h.code AS hostel_code, ra.assigned_at,
         (SELECT count(*) FROM complaints c WHERE c.student_id = u.id AND c.deleted_at IS NULL) AS complaint_count
    FROM students s
    JOIN users u ON u.id = s.user_id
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

/** Students directory. `scope` limits wardens to their hostels/blocks. */
export async function listStudents(query, scope = { all: true }) {
  const page = pagination(query, 25);
  const where = ['u.deleted_at IS NULL'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(u.full_name ILIKE ${p} OR s.register_number ILIKE ${p} OR u.email ILIKE ${p} OR u.mobile ILIKE ${p})`);
  }
  if (query.hostelId) where.push(`h.id = ${add(query.hostelId)}`);
  if (query.blockId) where.push(`b.id = ${add(query.blockId)}`);
  if (query.roomStatus === 'assigned') where.push('ra.id IS NOT NULL');
  if (query.roomStatus === 'unassigned') where.push('ra.id IS NULL');
  if (query.accountStatus) where.push(`s.account_status = ${add(query.accountStatus)}`);
  if (query.academicStatus) where.push(`s.academic_status = ${add(query.academicStatus)}`);
  if (query.admissionYear) where.push(`s.admission_year = ${add(query.admissionYear)}`);
  if (query.restricted) where.push('s.complaint_restricted');
  if (query.lifecycle === 'graduating') {
    where.push(`s.account_status = 'active' AND s.expected_graduation_date <= ${add(todayIso())}::date + 60`);
  }
  const scopeSql = studentScopeSql(scope, add);
  if (scopeSql) where.push(scopeSql);

  const { rows } = await pool.query(
    `${STUDENT_SELECT.replace('SELECT u.id', 'SELECT count(*) OVER () AS total_count, u.id')}
      WHERE ${where.join(' AND ')}
      ORDER BY u.full_name
      LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return { items: rows.map(toStudentDto), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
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
  const [history, complaints, lifecycle] = await Promise.all([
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
    lifecycle,
  };
}
