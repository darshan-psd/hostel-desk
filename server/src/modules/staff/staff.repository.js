import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';
import { likePattern } from '../../utils/request.js';

/** An active staff account (for assignment). */
export async function findActiveStaffMember(staffId, db = pool) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, ms.staff_code, ms.availability, ms.department_id
       FROM users u JOIN maintenance_staff ms ON ms.user_id = u.id
      WHERE u.id = $1 AND u.is_active AND u.deleted_at IS NULL`,
    [staffId],
  );
  return rows[0] ?? null;
}

const STAFF_SELECT = `
  SELECT u.id, u.full_name, u.email, u.mobile, u.is_active, u.must_change_password, u.last_login_at, u.created_at,
         ms.staff_code, COALESCE(d.name, ms.department) AS department, ms.department_id, ms.availability, ms.specialization,
         ms.category_id, sc.name AS category_name,
         ms.hostel_id, h.name AS hostel_name, ms.block_id, b.name AS block_name,
         (SELECT count(*) FROM complaint_assignments a JOIN complaints c ON c.id = a.complaint_id
           WHERE a.staff_id = u.id AND a.ended_at IS NULL AND c.status IN ('assigned', 'accepted', 'in_progress')) AS open_count,
         (SELECT count(*) FROM complaint_assignments a JOIN complaints c ON c.id = a.complaint_id
           WHERE a.staff_id = u.id AND a.ended_at IS NULL AND c.status = 'in_progress') AS in_progress_count,
         (SELECT count(DISTINCT a.complaint_id) FROM complaint_assignments a
           WHERE a.staff_id = u.id AND a.completed_at IS NOT NULL) AS completed_count,
         (SELECT round(avg(f.rating)::numeric, 2) FROM feedback f WHERE f.staff_id = u.id) AS avg_rating,
         (SELECT count(*) FROM feedback f WHERE f.staff_id = u.id) AS feedback_count
    FROM maintenance_staff ms
    JOIN users u ON u.id = ms.user_id
    LEFT JOIN complaint_categories sc ON sc.id = ms.category_id
    LEFT JOIN departments d ON d.id = ms.department_id
    LEFT JOIN hostels h ON h.id = ms.hostel_id
    LEFT JOIN blocks b ON b.id = ms.block_id`;

export async function listStaff({ search, categoryId, departmentId, hostelId, status, availability, limit, offset }) {
  const where = ['u.deleted_at IS NULL'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (search) {
    const p = add(likePattern(search));
    where.push(`(u.full_name ILIKE ${p} OR ms.staff_code ILIKE ${p} OR u.email ILIKE ${p} OR u.mobile ILIKE ${p})`);
  }
  if (categoryId) where.push(`ms.category_id = ${add(categoryId)}`);
  if (departmentId) where.push(`ms.department_id = ${add(departmentId)}`);
  if (hostelId) where.push(`ms.hostel_id = ${add(hostelId)}`);
  if (status) where.push(`u.is_active = ${add(status === 'active')}`);
  if (availability) where.push(`ms.availability = ${add(availability)}`);
  const { rows } = await pool.query(
    `SELECT * , count(*) OVER () AS total_count FROM (${STAFF_SELECT} WHERE ${where.join(' AND ')}) staff
      ORDER BY is_active DESC, full_name
      LIMIT ${add(limit)} OFFSET ${add(offset)}`,
    params,
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export async function findStaff(staffId, db = pool) {
  const { rows } = await db.query(`${STAFF_SELECT} WHERE u.id = $1 AND u.deleted_at IS NULL`, [staffId]);
  return rows[0] ?? null;
}

export async function staffPerformance(staffId) {
  const { rows } = await pool.query(
    `SELECT round(avg(extract(epoch FROM (c.resolved_at - a.assigned_at)) / 3600)::numeric, 1) AS avg_resolution_hours,
            count(DISTINCT c.id) FILTER (WHERE a.completed_at > now() - interval '30 days') AS completed_last_30_days,
            count(DISTINCT c.id) FILTER (WHERE c.status IN ${SQL.DONE}) AS resolved_count,
            count(DISTINCT c.id) FILTER (WHERE c.reopen_count > 0) AS reopened_count
       FROM complaint_assignments a
       JOIN complaints c ON c.id = a.complaint_id
      WHERE a.staff_id = $1 AND a.completed_at IS NOT NULL`,
    [staffId],
  );
  return rows[0];
}

export async function insertStaff({ userId, staffCode, categoryId, departmentId, department, hostelId, blockId, availability, specialization }, db) {
  await db.query(
    `INSERT INTO maintenance_staff (user_id, staff_code, category_id, department, hostel_id, block_id, availability, department_id, specialization)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [userId, staffCode, categoryId, department, hostelId, blockId, availability, departmentId, specialization || null],
  );
}

export async function updateStaff(staffId, fields, db) {
  await db.query(
    `UPDATE users SET full_name = $2, email = lower($3), mobile = $4 WHERE id = $1`,
    [staffId, fields.fullName, fields.email, fields.mobile],
  );
  await db.query(
    `UPDATE maintenance_staff
        SET staff_code = $2, category_id = $3, department = $4, hostel_id = $5, block_id = $6, availability = $7, department_id = $8,
            specialization = CASE WHEN $10 THEN $9 ELSE specialization END
      WHERE user_id = $1`,
    [
      staffId,
      fields.staffCode,
      fields.categoryId,
      fields.department,
      fields.hostelId,
      fields.blockId,
      fields.availability,
      fields.departmentId,
      fields.specialization || null,
      fields.specialization !== undefined, // not sent → unchanged
    ],
  );
}

/** Departments staff can belong to: `id` if it is active, and the one responsible for `categoryId`. */
export async function findActiveDepartment(id, db = pool) {
  const { rows } = await db.query('SELECT id, name FROM departments WHERE id = $1 AND is_active AND deleted_at IS NULL', [id]);
  return rows[0] ?? null;
}

export async function findCategoryDepartment(categoryId, db = pool) {
  const { rows } = await db.query(
    `SELECT d.id, d.name FROM complaint_categories c JOIN departments d ON d.id = c.department_id
      WHERE c.id = $1 AND d.is_active AND d.deleted_at IS NULL`,
    [categoryId],
  );
  return rows[0] ?? null;
}

export async function setActive(userId, isActive, db) {
  await db.query('UPDATE users SET is_active = $2 WHERE id = $1', [userId, isActive]);
}

export async function blockBelongsToHostel(blockId, hostelId, db = pool) {
  const { rowCount } = await db.query('SELECT 1 FROM blocks WHERE id = $1 AND hostel_id = $2 AND deleted_at IS NULL', [blockId, hostelId]);
  return rowCount > 0;
}
